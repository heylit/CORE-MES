import { KURAL_GECISI_GEREKCE_EN_AZ } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';

// Başlatmadan önce sorulanlar, sorulduğu sırayla. Birden çoğu birlikte bekliyorsa tek sayfada sorulur; biri kendi penceresinde.
export const BASLATMA_SORULARI = ['makine', 'talimat', 'madde', 'uyari', 'kart'] as const;
export type BaslatmaSorusu = (typeof BASLATMA_SORULARI)[number];
export type KartSecimiAlani = { kart: number } | { kartsizGerekce: string } | { kartsizIzinId: number };

// Açık sayfanın yazdıkları; Başlat'a basılana kadar hiçbiri kaydedilmez.
export interface BaslatmaTaslagi {
  is: string; durum: string; bolumler: readonly BaslatmaSorusu[]; gerekce: string; okunanUyarilar: readonly string[]; kart: KartSecimiAlani | null;
  // Açılışta başlatılamayan makine; başkası seçilince nedeni sayfada kalır.
  kilitliMakine: string | null;
  // Kişi kartı kuralı "Uyarır" iken sayfa açılırken yazılan geçiş izinin anı.
  izAni: number | null;
  // Cevaplandığı hâlde değiştirilmek için açılan bölüm.
  acilan: BaslatmaSorusu | null;
  hata: string | null; yaziliyor: boolean;
}
// kalan: aynı işin talimatlara dönülürken bırakılan sayfası; yazılanlar geri gelir.
export const yeniTaslak = (is: string, durum: string, acik: ReadonlySet<BaslatmaSorusu>, kilitliMakine: string | null = null, izAni: number | null = null, kalan: BaslatmaTaslagi | null = null): BaslatmaTaslagi => {
  const k = kalan?.is === is ? kalan : null;
  return { is, durum, bolumler: bolumleriBirlestir([], acik), gerekce: k?.gerekce ?? '', okunanUyarilar: k?.okunanUyarilar ?? [], kart: k?.kart ?? null, kilitliMakine, izAni, acilan: null, hata: null, yaziliyor: false };
};

export interface SoruHali {
  // Açık: cevabı hâlâ bekleyen sorular (bölüm açılınca listede kalır, cevaplanınca buradan düşer).
  acik: ReadonlySet<BaslatmaSorusu>;
  maddeKipi: 'durdur' | 'gerekce' | 'gec'; gerekce: string; kart: KartSecimiAlani | null;
  // Bütün sayfayı kapatan neden (iş bekletildi, başka yerde başladı).
  engel: string | null;
}
// Sorunun cevabı verildi mi: bölümün işareti ve Başlat aynı ölçüye bakar.
export function bolumTamam(b: BaslatmaSorusu, s: SoruHali): boolean {
  if (!s.acik.has(b)) return true;
  if (b === 'madde') return s.maddeKipi === 'gec' || (s.maddeKipi === 'gerekce' && s.gerekce.trim().length >= KURAL_GECISI_GEREKCE_EN_AZ);
  return b === 'kart' && s.kart !== null;
}
// Başlat'tan önce cevap bekleyen ilk soru; yoksa null.
export const ilkEksik = (s: SoruHali): BaslatmaSorusu | null => BASLATMA_SORULARI.find((x) => !bolumTamam(x, s)) ?? null;
export const eksikMetni = (b: BaslatmaSorusu, s: SoruHali): string => (
  { makine: 'Makine seç', talimat: 'Talimatı oku', madde: s.maddeKipi === 'durdur' ? 'Zorunlu maddeleri işaretle' : 'Gerekçe yaz', uyari: 'Uyarıyı oku', kart: 'Malzemeyi seç' }[b]);
// Sayfa açıkken yeni soru doğarsa (makine değişince talimat gibi) bölümü eklenir; cevaplanan bölüm yerinde kalır.
export const bolumleriBirlestir = (once: readonly BaslatmaSorusu[], acik: ReadonlySet<BaslatmaSorusu>): BaslatmaSorusu[] =>
  BASLATMA_SORULARI.filter((x) => once.includes(x) || acik.has(x));
export const secilenKartMetni = (k: KartSecimiAlani, kartlar: readonly { id: number; etiket: string }[]): string =>
  'kart' in k ? `Seçilen kart: ${kartlar.find((x) => x.id === k.kart)?.etiket ?? `RP ${String(k.kart)}`}`
    : 'kartsizGerekce' in k ? `Kartsız başlayacak: ${k.kartsizGerekce}` : 'Yetkili kartsız başlatmaya izin verdi.';
