import type { Yontem } from './uc.ts';

// Toplu silme ve dosya indirme (4119 a kural 5, eki 4). Karar ve kip Güvenlik Merkezi'nindir; çekirdek yalnız kişi başına başarılı silme
// komutlarını sayar, aşımı tampona yazar ve kip "engelle" ise kişinin sonraki silme komutlarını durdurur. Sayım bellektedir:
// silme sayısı her istekte veritabanına gitseydi silmenin kendisinden pahalı olurdu. Süreç yeniden başlayınca sayım sıfırdan
// başlar (VARSAYIM: yeniden başlatma seyrek; uzun pencere o gün için eksik sayar). Yazılmış engel veritabanındadır, kalır.

export type TopluIslemKipi = 'kapali' | 'kaydet' | 'engelle';

// Kısa pencere engeller; uzun pencereler (eki 4) yalnız kaydeder. Eşikler kurgunun 15 dakikada 50'si ve onun 3 ve 6 katı.
export const TOPLU_SILME = {
  kisa: { pencereMs: 15 * 60_000, esik: 50 },
  uzun: [
    { pencereMs: 24 * 3_600_000, esik: 150 },
    { pencereMs: 7 * 24 * 3_600_000, esik: 300 },
  ],
  // Engel yönetici kaldırana kadar, en çok bu süre sürer.
  engelMs: 24 * 3_600_000,
} as const;

const PENCERELER = [TOPLU_SILME.kisa, ...TOPLU_SILME.uzun] as const;
// Kişi başına tutulan en çok zaman damgası: en büyük eşiği aştığını görmeye yeter, bellek kişi başına sınırlı kalır.
const AZAMI_DAMGA = Math.max(...PENCERELER.map((p) => p.esik)) + 1;

// Dosya indirme (4119 dilim 4 kararı A, 02.12): kişi başına 15 dakikada 100'den çok dosya yalnız kaydedilir, hiçbir kipte
// durdurulmaz (eşik ölçümle ayarlanır). Liste ve tablo dışa aktarımı istemcide üretilir, sunucu onu göremez; yalnız dosya sayılır.
export const TOPLU_INDIRME = { pencereMs: 15 * 60_000, esik: 100 } as const;

// Ekranın kendiliğinden yüklediği dosya, ön izleme karesi, küçük resim ve logo kişinin indirdiği dosya değildir.
export function indirmeSayilirMi(yol: string, kendiligindenYuklenir: boolean): boolean {
  if (kendiligindenYuklenir) return false;
  return !yol.split('/').some((p) => p.includes('onizleme') || p.includes('kucuk-resim') || p.includes('logo') || p === 'gorsel');
}

// Silme komutu yolun son parçasından tanınır: DELETE ya da son parçası "sil" olan ya da "-sil" ile biten komut.
export function silmeKomutuMu(yontem: Yontem, yol: string): boolean {
  if (yontem === 'DELETE') return true;
  if (yontem !== 'POST') return false;
  const son = yol.slice(yol.lastIndexOf('/') + 1);
  return son === 'sil' || son.endsWith('-sil');
}

export interface TopluIslemAsimi {
  tur: 'silme' | 'indirme';
  kip: 'kaydet' | 'engelle';
  kisiId: number;
  sayi: number;
  pencereMs: number;
}

// tamponda: aşımı henüz taramaya verilmedi (engel satırı yok); liste kurulurken düşmez.
interface Durdurma { bitisMs: number; kod: string | null; tamponda: boolean }

interface Durum {
  kip: TopluIslemKipi;
  // Son etkin yönetici (4119 eki 2): kendini dışarıda bırakmasın diye durdurulmaz; aşımı yine kaydedilir.
  muafKisi: number | null;
  damgalar: Map<number, number[]>;
  indirmeler: Map<number, number[]>;
  // Kişi ve pencere → son aşımın zamanı: bir pencere dolmadan aynı kişi için ikinci aşım yazılmaz.
  sonAsim: Map<string, number>;
  durdurulan: Map<number, Durdurma>;
  asimlar: TopluIslemAsimi[];
}

const yeniDurum = (): Durum => ({ kip: 'kapali', muafKisi: null, damgalar: new Map(), indirmeler: new Map(), sonAsim: new Map(), durdurulan: new Map(), asimlar: [] });
let durum: Durum = yeniDurum();

export function topluIslemiKur(kip: TopluIslemKipi, muafKisi: number | null): void {
  durum.kip = kip;
  durum.muafKisi = muafKisi;
  if (kip === 'kapali') {
    durum.damgalar.clear();
    durum.indirmeler.clear();
    durum.sonAsim.clear();
  }
}

export function topluIslemiSifirla(): void {
  durum = yeniDurum();
}

export function silmeSay(kisiId: number, simdiMs: number = Date.now()): void {
  if (durum.kip === 'kapali') return;
  const damgalar = (durum.damgalar.get(kisiId) ?? []).filter((d) => simdiMs - d < TOPLU_SILME.uzun[1].pencereMs);
  damgalar.push(simdiMs);
  if (damgalar.length > AZAMI_DAMGA) damgalar.splice(0, damgalar.length - AZAMI_DAMGA);
  durum.damgalar.set(kisiId, damgalar);
  for (const p of PENCERELER) {
    const sayi = damgalar.filter((d) => simdiMs - d < p.pencereMs).length;
    if (sayi <= p.esik) continue;
    const anahtar = `${String(kisiId)}:${String(p.pencereMs)}`;
    const son = durum.sonAsim.get(anahtar);
    if (son !== undefined && simdiMs - son < p.pencereMs) continue;
    durum.sonAsim.set(anahtar, simdiMs);
    const kisa = p === TOPLU_SILME.kisa;
    const kip = kisa && durum.kip === 'engelle' && kisiId !== durum.muafKisi ? 'engelle' : 'kaydet';
    durum.asimlar.push({ tur: 'silme', kip, kisiId, sayi, pencereMs: p.pencereMs });
    if (kip === 'engelle') durum.durdurulan.set(kisiId, { bitisMs: simdiMs + TOPLU_SILME.engelMs, kod: null, tamponda: true });
  }
}

export function indirmeSay(kisiId: number, simdiMs: number = Date.now()): void {
  if (durum.kip === 'kapali') return;
  const damgalar = (durum.indirmeler.get(kisiId) ?? []).filter((d) => simdiMs - d < TOPLU_INDIRME.pencereMs);
  damgalar.push(simdiMs);
  if (damgalar.length > TOPLU_INDIRME.esik + 1) damgalar.splice(0, damgalar.length - TOPLU_INDIRME.esik - 1);
  durum.indirmeler.set(kisiId, damgalar);
  if (damgalar.length <= TOPLU_INDIRME.esik) return;
  const anahtar = `i:${String(kisiId)}`;
  const son = durum.sonAsim.get(anahtar);
  if (son !== undefined && simdiMs - son < TOPLU_INDIRME.pencereMs) return;
  durum.sonAsim.set(anahtar, simdiMs);
  durum.asimlar.push({ tur: 'indirme', kip: 'kaydet', kisiId, sayi: damgalar.length, pencereMs: TOPLU_INDIRME.pencereMs });
}

// Durdurulmuş kişinin durdurması (yoksa null). Kod tarama engeli yazınca gelir; o ana kadar ileti kodsuzdur.
export function topluIslemDurdurmasi(kisiId: number, simdiMs: number = Date.now()): { kod: string | null } | null {
  const d = durum.durdurulan.get(kisiId);
  if (d === undefined) return null;
  if (d.bitisMs > simdiMs) return { kod: d.kod };
  durum.durdurulan.delete(kisiId);
  return null;
}

export function topluIslemAsimlariniBosalt(): TopluIslemAsimi[] {
  const asimlar = durum.asimlar;
  durum.asimlar = [];
  for (const d of durum.durdurulan.values()) d.tamponda = false;
  return asimlar;
}

// Tarama turu düşünce boşaltılan aşımlar tamponun başına döner; durdurması süren kişi yeniden "tamponda" sayılır (liste kurulurken
// düşmez).
export function topluIslemAsimlariniGeriKoy(asimlar: readonly TopluIslemAsimi[]): void {
  durum.asimlar = [...asimlar, ...durum.asimlar];
  for (const a of asimlar) {
    const d = durum.durdurulan.get(a.kisiId);
    if (d !== undefined) d.tamponda = true;
  }
}

// Tarama veritabanındaki uygulanan engelleri verir (süreç yeniden başlasa da engel sürer). Tampondan henüz çıkmamış durdurma
// korunur: liste kurulurken gelen aşım bir sonraki taramaya kadar düşmez.
export function topluIslemEngelleriniKur(engeller: readonly { kisiId: number; bitisMs: number; kod: string }[]): void {
  const yeni = new Map<number, Durdurma>();
  for (const [kisiId, d] of durum.durdurulan) if (d.tamponda) yeni.set(kisiId, d);
  for (const e of engeller) {
    const onceki = yeni.get(e.kisiId);
    if (onceki === undefined) yeni.set(e.kisiId, { bitisMs: e.bitisMs, kod: e.kod, tamponda: false });
  }
  durum.durdurulan = yeni;
}

// Yöneticinin kaldırdığı durdurma süresini ya da taramayı beklemez.
export function topluIslemDurdurmasiniKaldir(kisiId: number): void {
  durum.durdurulan.delete(kisiId);
}
