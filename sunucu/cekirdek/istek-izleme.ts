// Sağlık izlemesi (3668-1): süren istekler, tekrar eden yazma denemeleri ve ana hattın takılma anları. Yalnız bellekte tutulur;
// kalıcı kayıt sağlık modülündedir (çekirdek modül ithal etmez): modül buradan okur ve tamponları boşaltır.
// Sorgu dizgesi hiçbir kayda girmez: adres sorgusuzdur.

export interface IzlemeAyari {
  // Aynı kişi + yöntem + adres bu pencerede en az `tekrarEsik` kez gelirse seri sayılır.
  tekrarPencereMs: number;
  tekrarEsik: number;
  takilmaEsikMs: number;
}

export const VARSAYILAN_IZLEME_AYARI: Readonly<IzlemeAyari> = { tekrarPencereMs: 120_000, tekrarEsik: 3, takilmaEsikMs: 200 };

let ayar: IzlemeAyari = { ...VARSAYILAN_IZLEME_AYARI };

// Ekrandan değiştirilen eşikleri sağlık modülü yükler; verilmeyen alan değişmez.
export function izlemeAyariniKur(yeni: Partial<IzlemeAyari>): void {
  ayar = { ...ayar, ...yeni };
}

export const izlemeAyari = (): Readonly<IzlemeAyari> => ayar;

// Yalnız yazma yöntemleri tekrar sayılır: GET'in otomatik yenilemesi tekrar denemesi değildir.
const YAZMA_YONTEMLERI = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const AZAMI_SUREN_YAS_MS = 600_000;
const AZAMI_SERI = 200;
const AZAMI_ANAHTAR = 5000;
const AZAMI_TAKILMA = 50;
export const HATA_ILETISI_AZAMI = 200;

export interface SurenIstek {
  yontem: string;
  adres: string;
  kisiId: number | null;
  sureMs: number;
}

interface Suren { yontem: string; adres: string; kisi: () => number | null; basla: number; kalip: string | null }

const suren = new Map<number, Suren>();
let sonKimlik = 0;

export function istekBasladi(yontem: string, adres: string, kisi: () => number | null, simdi: number = Date.now(), kalip: string | null = null): number {
  sonKimlik += 1;
  suren.set(sonKimlik, { yontem, adres, kisi, basla: simdi, kalip });
  return sonKimlik;
}

export interface BitenIstek {
  yontem: string;
  adres: string;
  kisiId: number | null;
  durum: number;
  sureMs: number;
  hata: string | null;
  // Uç tanımındaki yol kalıbı (kimliksiz); eşleşen uç yoksa verilmez.
  kalip?: string | null;
}

let sonBiten: (BitenIstek & { an: number }) | null = null;
// Takılma anında birlikte bitenler; yalnız suçluyu bulmak için, en çok bu kadar.
const AZAMI_SON_BITEN = 50;
const sonBitenler: { yontem: string; kalip: string | null; sureMs: number; an: number }[] = [];

export function istekBitti(kimlik: number, biten: BitenIstek, simdi: number = Date.now()): void {
  suren.delete(kimlik);
  sonBiten = { ...biten, an: simdi };
  sonBitenler.push({ yontem: biten.yontem, kalip: biten.kalip ?? null, sureMs: biten.sureMs, an: simdi });
  if (sonBitenler.length > AZAMI_SON_BITEN) sonBitenler.shift();
  if (biten.kisiId !== null && YAZMA_YONTEMLERI.has(biten.yontem)) tekrarKaydet(biten, simdi);
  if (biten.kisiId !== null) adimEkle(biten.kisiId, { an: simdi, yontem: biten.yontem, uc: biten.kalip ?? null, durum: biten.durum, sureMs: biten.sureMs, kez: 1 });
}

// Kişinin son istekleri: hata kaydına "önceki adımlar" olarak girer. Yalnız uç kalıbı, durum kodu ve süre; adres, sorgu ve gövde yoktur.
export interface IstekAdimi {
  an: number;
  yontem: string;
  uc: string | null;
  durum: number;
  sureMs: number;
  // Ekranın kendiliğinden yenilediği okuma tek adımdır; kaç kez geldiği burada sayılır.
  kez: number;
}

export const ADIM_EN_COK = 20;
export const ADIM_PENCERESI_MS = 600_000;
const AZAMI_ADIM_KISISI = 500;
const adimlar = new Map<number, IstekAdimi[]>();

function adimEkle(kisiId: number, adim: IstekAdimi): void {
  const onceki = adimlar.get(kisiId) ?? [];
  // Aynı okumanın yinelenmesi asıl adımları listeden itmesin: son yazma adımından beri gelen aynı okumayla birleşir.
  const sonYazma = onceki.findLastIndex((a) => a.yontem !== 'GET');
  const ayni = adim.yontem === 'GET' ? onceki.findIndex((a, i) => i > sonYazma && a.yontem === 'GET' && a.uc === adim.uc && a.durum === adim.durum) : -1;
  const kez = ayni === -1 ? 1 : (onceki[ayni]?.kez ?? 0) + 1;
  // Yeniden eklenen kişi sona geçer; sınır aşılınca en uzun süredir istek göndermeyen kişi düşer.
  adimlar.delete(kisiId);
  adimlar.set(kisiId, [...onceki.filter((_, i) => i !== ayni), { ...adim, kez }].slice(-ADIM_EN_COK));
  if (adimlar.size <= AZAMI_ADIM_KISISI) return;
  const enEski = adimlar.keys().next();
  if (enEski.done !== true) adimlar.delete(enEski.value);
}

export const kisininAdimlari = (kisiId: number, simdi: number = Date.now()): IstekAdimi[] =>
  (adimlar.get(kisiId) ?? []).filter((a) => simdi - a.an <= ADIM_PENCERESI_MS).map((a) => ({ ...a }));

// Yaşı sınırı aşan kayıt (kapanmamış, bırakılmış bağlantı) listeden düşer: harita sızmasın.
export function surenIstekler(simdi: number = Date.now()): SurenIstek[] {
  const liste: SurenIstek[] = [];
  for (const [k, s] of suren) {
    if (simdi - s.basla > AZAMI_SUREN_YAS_MS) { suren.delete(k); continue; }
    liste.push({ yontem: s.yontem, adres: s.adres, kisiId: s.kisi(), sureMs: Math.max(0, simdi - s.basla) });
  }
  return liste.sort((a, b) => b.sureMs - a.sureMs);
}

export interface TekrarSerisi {
  kisiId: number;
  yontem: string;
  adres: string;
  sayi: number;
  hatali: number;
  // 409 (çakışma) yanıtı sayısı; çakışma serileri bununla süzülür.
  cakisma: number;
  sonDurum: number;
  sonHata: string | null;
  ilkAn: number;
  sonAn: number;
}

interface Deneme { an: number; durum: number }
const denemeler = new Map<string, Deneme[]>();
const seriler = new Map<string, TekrarSerisi>();

function tekrarKaydet(b: BitenIstek, an: number): void {
  if (b.kisiId === null) return;
  const anahtar = `${String(b.kisiId)}|${b.yontem}|${b.adres}`;
  const liste = (denemeler.get(anahtar) ?? []).filter((d) => an - d.an <= ayar.tekrarPencereMs);
  liste.push({ an, durum: b.durum });
  denemeler.set(anahtar, liste);
  if (denemeler.size > AZAMI_ANAHTAR) {
    for (const [k, l] of denemeler) if (an - (l[l.length - 1]?.an ?? 0) > ayar.tekrarPencereMs) denemeler.delete(k);
  }
  if (liste.length < ayar.tekrarEsik) return;
  const ilk = liste[0];
  if (ilk === undefined) return;
  const seri: TekrarSerisi = {
    kisiId: b.kisiId, yontem: b.yontem, adres: b.adres, sayi: liste.length,
    hatali: liste.filter((d) => d.durum >= 400).length, cakisma: liste.filter((d) => d.durum === 409).length,
    sonDurum: b.durum, sonHata: b.hata, ilkAn: ilk.an, sonAn: an,
  };
  // Aynı pencere tek kayıttır: seri büyüdükçe yeni satır açılmaz, mevcut güncellenir.
  seriler.set(anahtar, seri);
  if (seriler.size > AZAMI_SERI) {
    const en = seriler.keys().next();
    if (en.done !== true) seriler.delete(en.value);
  }
}

// Serileri verir ve tamponu boşaltır: modül kalıcı kaydı yazar. Yeniden başlatmada boşaltılmamış seriler kaybolur.
export function tekrarSerileriniAl(): TekrarSerisi[] {
  const liste = [...seriler.values()];
  seriler.clear();
  return liste;
}

export interface TakilmaAni {
  an: number;
  takilmaMs: number;
  // Takılma anında süren istekler ve en son biten istek: takılmanın suçlusu bunlardan biridir.
  suren: SurenIstek[];
  sonBiten: (BitenIstek & { an: number }) | null;
  // Takılmanın bağlanabildiği tek uç; birden çok aday varsa null (tahmin edilmez).
  suphe: { yontem: string; kalip: string } | null;
}

interface Aday { yontem: string; kalip: string | null; sureMs: number }

// Ana hattı tutan istek takılmanın en az yarısı kadar sürmüştür. Takılma bitince sırada bekleyenler de aynı anda cevaplanır ama
// onlar yeni başlamıştır. Önce o sırada bitenlere, biten yoksa sürenlere bakılır; tek uç kalmıyorsa söylenmez.
export function takilmaSuphesi(takilmaMs: number, bitenler: readonly Aday[], surenler: readonly Aday[]): TakilmaAni['suphe'] {
  const uclar = (adaylar: readonly Aday[]): Map<string, Aday> =>
    new Map(adaylar.filter((a) => a.sureMs >= takilmaMs / 2).map((a) => [`${a.yontem} ${a.kalip ?? ''}`, a]));
  const biten = uclar(bitenler);
  const adaylar = biten.size > 0 ? biten : uclar(surenler);
  const [tek] = adaylar.values();
  return adaylar.size === 1 && tek !== undefined && tek.kalip !== null ? { yontem: tek.yontem, kalip: tek.kalip } : null;
}

const takilmalar: TakilmaAni[] = [];

export function takilmaAnlariniAl(): TakilmaAni[] {
  return takilmalar.splice(0, takilmalar.length);
}

export const TAKILMA_OLCUM_ARALIGI_MS = 50;

// Zamanlayıcı beklenenden geç çalışırsa ana hat o kadar bloklanmıştır. Süreç kapanırken zamanlayıcı tutulmaz.
// Açılışta modüller yüklenir, göç ve ilk işler koşar: ana hat o sırada normal olarak uzun meşguldür. Bu süre içindeki gecikme
// takılma sayılmaz (her yeniden başlatmada sahte "sunucu takıldı" olayı düşmesin).
export const TAKILMA_ISINMA_MS = 30_000;

export function takilmaIzleyiciBaslat(isinmaMs: number = TAKILMA_ISINMA_MS): () => void {
  const baslangic = Date.now();
  let beklenen = baslangic + TAKILMA_OLCUM_ARALIGI_MS;
  const zamanlayici = setInterval(() => {
    const simdi = Date.now();
    const gecikme = simdi - beklenen;
    beklenen = simdi + TAKILMA_OLCUM_ARALIGI_MS;
    if (gecikme < ayar.takilmaEsikMs || simdi - baslangic < isinmaMs) return;
    const surenler = surenIstekler(simdi);
    const suphe = takilmaSuphesi(
      gecikme, sonBitenler.filter((b) => b.an >= simdi - gecikme),
      [...suren.values()].map((s) => ({ yontem: s.yontem, kalip: s.kalip, sureMs: simdi - s.basla })),
    );
    takilmalar.push({ an: simdi, takilmaMs: gecikme, suren: surenler, sonBiten, suphe });
    if (takilmalar.length > AZAMI_TAKILMA) takilmalar.shift();
  }, TAKILMA_OLCUM_ARALIGI_MS);
  zamanlayici.unref();
  return () => { clearInterval(zamanlayici); };
}

export function izlemeyiSifirla(): void {
  suren.clear();
  ekranIstekleri.clear();
  denemeler.clear();
  seriler.clear();
  takilmalar.length = 0;
  sonBiten = null;
  sonBitenler.length = 0;
  adimlar.clear();
  ayar = { ...VARSAYILAN_IZLEME_AYARI };
}

// Ekran başına otomatik yenileme yükü (3668 B): istemci hangi ekranda olduğunu `x-tc-ekran` başlığıyla bildirirse sayılır; başlıksız
// istek "bilinmiyor"dur. Son bir dakikanın sayımı bellekte; sorgu dizgesi ve kimlik taşımaz (yalnız ilk yol parçası).
export const EKRAN_BILINMIYOR = 'bilinmiyor';
const EKRAN_PENCERESI_MS = 60_000;
const AZAMI_EKRAN = 100;
interface EkranIstegi { an: number; kisiId: number | null }
const ekranIstekleri = new Map<string, EkranIstegi[]>();

// Başlık değeri güvenilmez: yalnız küçük harf, rakam ve tire içeren, en çok 40 karakterlik tek yol parçası kabul edilir.
export function ekranAdiTemizle(deger: unknown): string {
  if (typeof deger !== 'string') return EKRAN_BILINMIYOR;
  const parca = deger.trim().replace(/^\/+/, '').split(/[/?#]/, 1)[0] ?? '';
  return /^[a-z0-9-]{1,40}$/.test(parca) ? parca : EKRAN_BILINMIYOR;
}

export function ekranIstegiSay(ekran: string, kisiId: number | null, simdi: number = Date.now()): void {
  let liste = ekranIstekleri.get(ekran);
  if (liste === undefined) {
    if (ekranIstekleri.size >= AZAMI_EKRAN) return;
    liste = [];
    ekranIstekleri.set(ekran, liste);
  }
  liste.push({ an: simdi, kisiId });
  // Pencerenin dışına düşenler, listeyi büyütmeden atılır.
  if (liste.length > 1 && simdi - (liste[0]?.an ?? simdi) > EKRAN_PENCERESI_MS) {
    const ilk = liste.findIndex((i) => simdi - i.an <= EKRAN_PENCERESI_MS);
    liste.splice(0, ilk === -1 ? liste.length : ilk);
  }
}

export interface EkranYuku { ekran: string; istekDk: number; kisiSayisi: number }

export function ekranYukunuAl(simdi: number = Date.now()): EkranYuku[] {
  const cikti: EkranYuku[] = [];
  for (const [ekran, liste] of ekranIstekleri) {
    const son = liste.filter((i) => simdi - i.an <= EKRAN_PENCERESI_MS);
    if (son.length === 0) { ekranIstekleri.delete(ekran); continue; }
    cikti.push({ ekran, istekDk: son.length, kisiSayisi: new Set(son.map((i) => i.kisiId).filter((k) => k !== null)).size });
  }
  return cikti.sort((a, b) => b.istekDk - a.istekDk);
}
