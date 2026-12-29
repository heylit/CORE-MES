import { tesisGunu } from './tesis-zamani.ts';

// 5526: kaynağında muayene adımının tanımı. Bizde olan istasyonda yapılır; firmada olan parçayı işleyen fasonun yanında yapılır, parça
// taşınmaz. Rotada boş kalan alan Eksikler'e düşer; emre yalnız yeri ve yapanı seçilmiş tanım kopyalanır, boş adım eski düzende yürür.
// Zod taşımaz: istemci değer olarak ithal eder (eslint.config.js `ZODSUZ`); şema `sozlesme/muayene-tanimi.ts`tedir.
export const MUAYENE_YERLERI = ['bizde', 'firmada'] as const;
export type MuayeneYeri = (typeof MUAYENE_YERLERI)[number];
export const MUAYENE_YERI_ADLARI: Readonly<Record<MuayeneYeri, string>> = { bizde: 'Bizde', firmada: 'Firmada' };
export const MUAYENE_YAPANLAR = ['musteri', 'kurulus', 'kalite'] as const;
export type MuayeneYapan = (typeof MUAYENE_YAPANLAR)[number];
export const MUAYENE_YAPAN_ADLARI: Readonly<Record<MuayeneYapan, string>> = { musteri: 'Müşteri', kurulus: 'Kontrol kuruluşu', kalite: 'Bizim kalite' };
// Hazır belge adları; tipin zorunlu belgeleri başka ad da taşıyabilir.
export const MUAYENE_BELGE_ADLARI = ['Muayene raporu', 'İmzalı serbest bırakma belgesi', 'Fotoğraf'] as const;
export const MUAYENE_HABER_EN_COK_GUN = 60;
export const MUAYENE_BELGE_EN_COK = 10;

export interface MuayeneTanimi { yer: MuayeneYeri | null; yapan: MuayeneYapan | null; haberGun: number | null; belgeler: string[] }
export const MUAYENE_TANIMI_YOK: MuayeneTanimi = { yer: null, yapan: null, haberGun: null, belgeler: [] };
export type TamMuayeneTanimi = MuayeneTanimi & { yer: MuayeneYeri; yapan: MuayeneYapan };

export const muayeneTanimiTam = (t: MuayeneTanimi | null | undefined): t is TamMuayeneTanimi => t != null && t.yer !== null && t.yapan !== null;
export const muayeneTanimiBos = (t: MuayeneTanimi | null | undefined): boolean => t == null || (t.yer === null && t.yapan === null && t.haberGun === null && t.belgeler.length === 0);
export const ayniMuayeneTanimi = (a: MuayeneTanimi | null | undefined, b: MuayeneTanimi | null | undefined): boolean =>
  (muayeneTanimiBos(a) && muayeneTanimiBos(b))
  || (a != null && b != null && a.yer === b.yer && a.yapan === b.yapan && a.haberGun === b.haberGun
    && a.belgeler.length === b.belgeler.length && a.belgeler.every((x) => b.belgeler.includes(x)));
// Müşteri ve kuruluş kendi kişisini getirir: plan bizden yetkili kişi aramaz.
export const muayeneDisaridanMi = (t: MuayeneTanimi | null | undefined): boolean => muayeneTanimiTam(t) && t.yapan !== 'kalite';

export const muayeneTanimiMetni = (t: MuayeneTanimi | null | undefined): string | null => (muayeneTanimiBos(t) || t == null ? null : [
  t.yer === null ? null : MUAYENE_YERI_ADLARI[t.yer], t.yapan === null ? null : MUAYENE_YAPAN_ADLARI[t.yapan],
  t.haberGun === null ? null : `${String(t.haberGun)} gün önce haber`, t.belgeler.length === 0 ? null : t.belgeler.join(', '),
].filter((x) => x !== null).join(', '));

export const MUAYENE_YERI_BOS = 'Kaynağında muayenenin nerede yapılacağı seçilmedi.';
export const MUAYENE_YAPAN_BOS = 'Muayeneyi kimin yapacağı seçilmedi.';
export const BIZDE_MUAYENE_ISTASYONSUZ = 'Bizdeki muayenenin istasyonu seçilmedi.';
// Rota tablosunda, Excel'de ve patlamış görünümde firmadaki muayenenin yeri.
export const FIRMADA_MUAYENE_ADI = 'Firmada muayene';
export const FIRMADA_MUAYENE_YERI = 'Firmada muayene yalnız fason adımının hemen ardına konur.';
export const MUAYENE_TIPI_DEGIL = 'Muayene tanımı yalnız kaynağında muayene işaretli operasyonda girilir.';
export const MUAYENE_YERI_UYUMSUZ = 'Bizdeki muayenenin yeri istasyondur; firmadaki muayenede istasyon ve fason firma seçilmez.';
export const BIZDE_MUAYENE_TERMINALDE = 'Kaynağında muayene, karar Kalite Merkezi\'nde verilir; terminalden başlatılmaz, sayılmaz ve bitirilmez.';

// Muayenenin listedeki durumu; Kalite Merkezi listesi, Kalite işleri ve Ana sayfa sayacı aynı işlevi okur.
export const MUAYENE_DURUM_ADLARI = {
  'karar-verildi': 'Karar verildi', 'karar-bekliyor': 'Karar bekliyor', 'randevu-yok': 'Randevu alınmadı', 'haber-geldi': 'Haber günü geldi',
  randevulu: 'Randevulu', 'randevu-gecti': 'Randevu geçti', kismen: 'Kısmen karar verildi', 'parca-bekleniyor': 'Parça bekleniyor',
} as const;
export type MuayeneDurumu = keyof typeof MUAYENE_DURUM_ADLARI;
export interface MuayeneDurumGirdisi { bitti: boolean; bekleyen: number; yapan: MuayeneYapan; kararVar: boolean; haberTarihi: string | null; randevuGunu: string | null }
export function muayeneDurumu(m: MuayeneDurumGirdisi, bugun: string): MuayeneDurumu {
  if (m.bitti) return 'karar-verildi';
  if (m.randevuGunu !== null) return m.randevuGunu < bugun ? 'randevu-gecti' : 'randevulu';
  if (m.yapan === 'kalite') return m.bekleyen > 0 ? 'karar-bekliyor' : 'parca-bekleniyor';
  if (m.haberTarihi !== null && m.haberTarihi <= bugun) return 'haber-geldi';
  return m.kararVar ? 'kismen' : 'randevu-yok';
}
// Bugün iş isteyen satır: haber günü gelen, randevusu bugün ya da geçmiş olan, bizim kalitenin kararını bekleyen.
export function muayeneIsiGeldi(m: MuayeneDurumGirdisi, bugun: string): boolean {
  const d = muayeneDurumu(m, bugun);
  return d === 'haber-geldi' || d === 'karar-bekliyor' || d === 'randevu-gecti' || (d === 'randevulu' && m.randevuGunu === bugun);
}
// Listenin satırından durum girdisi. Bekletilen emrin muayenesi listede durur, iş sayılmaz.
type DurumSatiri = Pick<MuayeneDurumGirdisi, 'bitti' | 'bekleyen' | 'yapan' | 'haberTarihi'> & { kararSayisi: number; bekletildi: boolean; randevu: { an: string | null } | null };
const durumGirdisi = (s: DurumSatiri): MuayeneDurumGirdisi => ({ ...s, kararVar: s.kararSayisi > 0, randevuGunu: s.randevu?.an ? tesisGunu(Date.parse(s.randevu.an)) : null });
export const satirinDurumu = (s: DurumSatiri, bugun: string): MuayeneDurumu => muayeneDurumu(durumGirdisi(s), bugun);
export const satirIsMi = (s: DurumSatiri, bugun: string): boolean => !s.bekletildi && muayeneIsiGeldi(durumGirdisi(s), bugun);
// En geç haber günü: planlanan başlangıç eksi haber günü. Planda yeri olmayan adımın günü uydurulmaz.
export const haberTarihi = (planlanan: string | null, haberGun: number | null): string | null =>
  (planlanan === null || haberGun === null ? null : new Date(Date.parse(`${planlanan}T00:00:00Z`) - haberGun * 86_400_000).toISOString().slice(0, 10));
