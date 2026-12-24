import { kutuphaneKalemiSemasi, type EmirTakimDurumu, type KonumDagilimi, type KutuphaneKalemi, type TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';

// Saf iş kuralları (3613). Veritabanı ve zaman bilmez.
export type StokDurumu = 'sifir' | 'kritik' | 'yeterli' | 'esiksiz';

// Sipariş noktası girilmemişse (null) durum uydurulmaz: yalnız sıfır bilinir, gerisi "esiksiz" (tanımsız) sayılır.
// Eşik raftan hemen alınabilecek adetle karşılaştırılır (4872 madde 14): tezgâhtaki takım başka işe verilemez.
export function stokDurumu(t: Pick<TakimSatiri, 'saglam' | 'kullanilabilir' | 'kritikSeviye'>): StokDurumu {
  if (t.saglam <= 0) return 'sifir';
  if (t.kritikSeviye === null) return 'esiksiz';
  return t.kullanilabilir <= t.kritikSeviye ? 'kritik' : 'yeterli';
}

// Stok konum türü -> takımhane konum grubu (eski kayıtta bilemede = fason). Başka türler (yolda, hurda...) gruba girmez.
export function konumGrubu(tur: string): keyof KonumDagilimi | null {
  switch (tur) {
    case 'raf_gozu': return 'raf';
    case 'istasyon': return 'tezgah';
    case 'kisi': return 'kisi';
    case 'bileme_bekler': return 'bekler';
    case 'bilemede': case 'fason': return 'bileme';
    case 'ara_alan': return 'ara';
    default: return null;
  }
}

export const bosDagilim = (): KonumDagilimi => ({ raf: null, tezgah: null, kisi: null, bekler: null, bileme: null, ara: null });

export function dagilimaEkle(d: KonumDagilimi, grup: keyof KonumDagilimi, adet: number): void {
  d[grup] = (d[grup] ?? 0) + adet;
}

// Toplam, konumların toplamıdır; hurda dahil değildir (hurda konum grubu yok).
export const dagilimToplami = (d: KonumDagilimi): number => (d.raf ?? 0) + (d.tezgah ?? 0) + (d.kisi ?? 0) + (d.bekler ?? 0) + (d.bileme ?? 0) + (d.ara ?? 0);

export const kritikMi = (t: Parameters<typeof stokDurumu>[0]): boolean => stokDurumu(t) === 'kritik';

// Taşıma yerinin Stok'taki konum türü (iki yönlü).
export const TASIMA_KONUMU = { bekler: 'bileme_bekler', bileme: 'bilemede', raf: 'raf_gozu', hurda: 'hurda' } as const;

// Takım kartı: katalog kartının stok kodu TKM ile başlar (varsayım; kategori bu işte tanımlanmaz).
export const takimKoduMu = (kod: string): boolean => /^TKM/i.test(kod.trim());

// 3762: takım kartı = CNC kütüphanesine bağlı sarf ya da demirbaş kartı; kütüphaneye bağlanmamış eski TKM kartları da takımdır.
export const takimKartiMi = (k: { kod: string; kutuphaneKimligi: string | null }): boolean => k.kutuphaneKimligi !== null || takimKoduMu(k.kod);

// CNC kaydındaki atölye kalemleri (`custom`): geçersiz kalem düşer, kaydın geri kalanı okunmaz.
export function ozelKalemler(deger: unknown): KutuphaneKalemi[] {
  const d = typeof deger === 'string' ? (() => { try { return JSON.parse(deger) as unknown; } catch { return null; } })() : deger;
  const liste = d !== null && typeof d === 'object' && Array.isArray((d as { custom?: unknown }).custom) ? (d as { custom: unknown[] }).custom : [];
  return liste.flatMap((k) => { const r = kutuphaneKalemiSemasi.safeParse(k); return r.success ? [r.data] : []; });
}

// ---- Aparat ayırma (kart 3651): yazılmaz, canlı plan penceresinden türetilir ------------------------------------------------------
export type AparatDurumu = 'plan-bekliyor' | 'ayrildi' | 'yolda' | 'tezgahta' | 'kisi' | 'eksik';

export interface AparatIstegi {
  emirId: number; kartId: number; adet: number;
  // Canlı planın penceresi (ms); plan yerleştirmediyse null. Pencere ayrık adımların en erken başlangıcı ile en geç bitişidir (konservatif).
  baslangic: number | null; bitis: number | null;
  disarida: number; yolda: number; disaridaYeri: 'istasyon' | 'kisi' | null;
}
export interface AparatAyirmasi { emirId: number; kartId: number; kalan: number; ayrilan: number; eksik: number; durum: AparatDurumu }

const ortusur = (a: AparatIstegi, b: AparatIstegi): boolean =>
  a.baslangic !== null && a.bitis !== null && b.baslangic !== null && b.bitis !== null && a.baslangic < b.bitis && b.baslangic < a.bitis;

// Kart başına rafta duran adet `raf`. Penceresi örtüşen ve daha erken başlayan istekler rafı önce alır; zamanda ayrık istekler aynı adedi
// yeniden kullanır (aparat döner). Çıkmış adet raftan düşmüştür, tekrar sayılmaz. Plan yerleştirmemiş istek ayırma sayılmaz ("plan bekliyor").
export function aparatAyirmalari(istekler: readonly AparatIstegi[], rafAdetleri: ReadonlyMap<number, number>): AparatAyirmasi[] {
  const sirali = [...istekler].sort((a, b) => (a.baslangic ?? Infinity) - (b.baslangic ?? Infinity) || a.emirId - b.emirId);
  const sonuc = new Map<AparatIstegi, AparatAyirmasi>();
  const kalanOf = (i: AparatIstegi): number => Math.max(0, i.adet - i.disarida);
  for (const i of sirali) {
    const kalan = kalanOf(i);
    const durumBos = { emirId: i.emirId, kartId: i.kartId, kalan, ayrilan: 0, eksik: 0 };
    if (kalan === 0) { sonuc.set(i, { ...durumBos, durum: i.disaridaYeri === 'kisi' ? 'kisi' : 'tezgahta' }); continue; }
    if (i.baslangic === null) { sonuc.set(i, { ...durumBos, durum: 'plan-bekliyor' }); continue; }
    let onceki = 0;
    for (const j of sirali) { if (j === i) break; if (j.kartId === i.kartId && ortusur(i, j)) onceki += sonuc.get(j)!.ayrilan; }
    const bos = Math.max(0, (rafAdetleri.get(i.kartId) ?? 0) - onceki);
    const ayrilan = Math.min(kalan, bos);
    const eksik = kalan - ayrilan;
    sonuc.set(i, { ...durumBos, ayrilan, eksik, durum: eksik > 0 ? 'eksik' : i.yolda >= kalan ? 'yolda' : 'ayrildi' });
  }
  return istekler.map((i) => sonuc.get(i)!);
}

// Planın aparat kapasitesi ile fiziksel stok yan yana. Karar vermez, yalnız işaretler (plan etkilenmez).
export type AparatUyumu = 'uyumlu' | 'plan-fazla' | 'bakimda';
export function aparatUyumu(planKapasitesi: number, stokta: number, bakimda: number): AparatUyumu {
  if (planKapasitesi > stokta) return 'plan-fazla';
  return bakimda > 0 ? 'bakimda' : 'uyumlu';
}

// Aparat plan saatinden bu kadar önce çıkmışsa plan sonradan kaymış sayılır (plan geçmişi tutulmaz; çıkış zamanıyla pencere başı karşılaştırılır).
export const PLAN_KAYMA_ESIGI_MS = 24 * 3_600_000;
export const planKaydiMi = (cikisMs: number | null, baslangicMs: number | null): boolean =>
  cikisMs !== null && baslangicMs !== null && baslangicMs - cikisMs > PLAN_KAYMA_ESIGI_MS;

// 4090 Yerleşim: konumda duran adedin hangi emirlerden kaldığı. Teslimler alındıkları sırayla oynatılır: giren adet sıraya eklenir; dönen adet
// önce kendi emrinin (iade emirliyse) en eski biriminden, kalanı en eski birimden düşer (ilk giren ilk döner). Defter bakiyesi teslimden azsa
// (CNC tüketimi gibi teslim dışı çıkış) en eski birimler düşer. Kalan birimlerin emirleri kimlik sırasıyla döner; emirsiz birim emir yazmaz.
export function konumdakiEmirler(olaylar: readonly { emirId: number | null; adet: number }[], bakiye: number): number[] {
  const sira: { emirId: number | null; adet: number }[] = [];
  const dus = (adet: number, uyan: (b: { emirId: number | null }) => boolean): number => {
    let kalan = adet;
    for (const b of sira) {
      if (kalan <= 0) break;
      if (!uyan(b) || b.adet <= 0) continue;
      const al = Math.min(b.adet, kalan);
      b.adet -= al;
      kalan -= al;
    }
    return kalan;
  };
  for (const o of olaylar) {
    if (o.adet > 0) { sira.push({ emirId: o.emirId, adet: o.adet }); continue; }
    const kalan = o.emirId === null ? -o.adet : dus(-o.adet, (b) => b.emirId === o.emirId);
    dus(kalan, () => true);
  }
  const toplam = sira.reduce((a, b) => a + b.adet, 0);
  dus(Math.max(0, toplam - Math.max(0, bakiye)), () => true);
  return [...new Set(sira.flatMap((b) => (b.adet > 0 && b.emirId !== null ? [b.emirId] : [])))].sort((a, b) => a - b);
}

// 4090-5 Hazırla: emrin takım listesi raftan hangi gözden kaç adet toplanır. Gözler kart başına en doludan boşa sıralı gelir; aynı kart
// iki cepte geçerse ikinci satır ilkinin aldığından kalanı alır. Önce emrin istasyonunda duran, sonra o istasyona verilip henüz alınmamış
// adet sayılır; yalnız kalanı raftan toplanır. Yetmeyen adet eksik olarak döner.
export interface ToplamaGozu { konumId: number; kod: string; adet: number }
export interface ToplamaIstegi { kartNo: number; adet: number }
export interface IstasyondakiAdet { tezgahta: number; yolda: number }
// Emrin istasyonunda duran ve oraya yolda olan adet, kart başına. İstasyondan yola çıkan adet düşülür: alınana kadar bakiye kaynakta
// durur, sayılırsa aynı takım iki istasyonda birden hazır görünür. Başka emir için yolda olan sayılmaz: o takım o emrindir.
// Serbest olmayan teslim ne düşülür ne sayılır: duran adet de yalnız serbest olandır.
export interface YoldakiAdet { malzemeId: number; kaynakIstasyonId: number | null; hedefIstasyonId: number | null; emirId: number | null; serbest: boolean; adet: number }
export function istasyondakiAdetler(
  duran: readonly { malzemeId: number; istasyonId: number; adet: number }[], yolda: readonly YoldakiAdet[], istasyonId: number, emirId: number,
): Map<number, IstasyondakiAdet> {
  const sonuc = new Map<number, IstasyondakiAdet>();
  const al = (kart: number): IstasyondakiAdet => { const v = sonuc.get(kart) ?? { tezgahta: 0, yolda: 0 }; sonuc.set(kart, v); return v; };
  for (const d of duran) if (d.istasyonId === istasyonId) al(d.malzemeId).tezgahta += d.adet;
  for (const y of yolda) {
    if (!y.serbest) continue;
    if (y.kaynakIstasyonId === istasyonId) { const v = al(y.malzemeId); v.tezgahta = Math.max(0, v.tezgahta - y.adet); }
    if (y.hedefIstasyonId === istasyonId && (y.emirId === null || y.emirId === emirId)) al(y.malzemeId).yolda += y.adet;
  }
  return sonuc;
}
export interface ToplamaSonucu { gozler: ToplamaGozu[]; eksik: number; durum: 'rafta' | 'yolda' | 'tezgahta' | 'eksik' }
export function toplamaPlani(
  satirlar: readonly ToplamaIstegi[], gozler: ReadonlyMap<number, readonly ToplamaGozu[]>, istasyonda: ReadonlyMap<number, IstasyondakiAdet>,
): ToplamaSonucu[] {
  const kalan = new Map([...gozler].map(([kart, l]) => [kart, l.map((g) => ({ ...g }))]));
  const buradaki = new Map([...istasyonda].map(([kart, x]) => [kart, { ...x }]));
  return satirlar.map((s) => {
    const b = buradaki.get(s.kartNo) ?? { tezgahta: 0, yolda: 0 };
    const tezgahtan = Math.min(s.adet, b.tezgahta), yoldan = Math.min(s.adet - tezgahtan, b.yolda);
    b.tezgahta -= tezgahtan;
    b.yolda -= yoldan;
    let istenen = s.adet - tezgahtan - yoldan;
    const secim: ToplamaGozu[] = [];
    for (const g of kalan.get(s.kartNo) ?? []) {
      if (istenen === 0) break;
      const al = Math.min(istenen, g.adet);
      if (al <= 0) continue;
      secim.push({ konumId: g.konumId, kod: g.kod, adet: al });
      g.adet -= al;
      istenen -= al;
    }
    const durum = istenen > 0 ? 'eksik' : secim.length > 0 ? 'rafta' : yoldan > 0 ? 'yolda' : 'tezgahta';
    return { gozler: secim, eksik: istenen, durum };
  });
}

// Emir listesindeki tek durum: en çok iş isteyen satır belirler.
export function emirTakimDurumu(satirlar: readonly Pick<ToplamaSonucu, 'gozler' | 'eksik' | 'durum'>[], hazirlandi: boolean): EmirTakimDurumu {
  if (satirlar.length === 0) return 'liste-yok';
  if (satirlar.some((s) => s.eksik > 0)) return 'eksik';
  if (satirlar.some((s) => s.gozler.length > 0)) return hazirlandi ? 'hazirlandi' : 'toplanacak';
  return satirlar.some((s) => s.durum === 'yolda') ? 'yolda' : 'tezgahta';
}

// Tezgâha gönderim: aynı kart aynı gözden tek çıkışla gider (iki cepteki aynı takım iki teslim kaydı açmaz).
export function gonderimKalemleri(satirlar: readonly { kartNo: number; gozler: readonly ToplamaGozu[] }[]): { kartNo: number; konumId: number; adet: number }[] {
  const toplam = new Map<string, { kartNo: number; konumId: number; adet: number }>();
  for (const s of satirlar) {
    for (const g of s.gozler) {
      const a = `${String(s.kartNo)}|${String(g.konumId)}`;
      const v = toplam.get(a);
      if (v === undefined) toplam.set(a, { kartNo: s.kartNo, konumId: g.konumId, adet: g.adet }); else v.adet += g.adet;
    }
  }
  return [...toplam.values()];
}
