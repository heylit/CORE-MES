import type { BagModulu, BelgeTuru } from './belge-merkezi.ts';

// Tek listenin (5361) süzgeç değerleri; zod taşımaz, istemci de buradan okur.

export const BELGE_GRUPLARI = ['tumu', 'teknik-resim', '3b-model', 'fotograf', 'diger', 'arsiv'] as const;
export type BelgeGrubu = (typeof BELGE_GRUPLARI)[number];
// "Diğer" grubunda toplanan türler; ekrandaki sırasıyla.
export const DIGER_BELGE_TURLERI = ['makine', 'sertifika', 'irsaliye', 'rapor', 'kroki', 'diger'] as const satisfies readonly BelgeTuru[];
// 3B modelin bağı: makine, istasyona bağlı model; malzeme, geri kalanı (bağsız dahil).
export const MODEL_BAGLARI = ['malzeme', 'makine'] as const;
export type BelgeAltSecimi = (typeof DIGER_BELGE_TURLERI)[number] | (typeof MODEL_BAGLARI)[number];
// Alt seçim grubuna göredir: "makine" Diğer'de makine dokümanı, 3B'de makineye bağlı modeldir.
export const altSecimleri = (grup: BelgeGrubu): readonly BelgeAltSecimi[] => (grup === 'diger' ? DIGER_BELGE_TURLERI : grup === '3b-model' ? MODEL_BAGLARI : []);

export const REVIZYON_GORUNUMLERI = ['taslak', 'yayinda', 'yayinda-taslak'] as const;
export type RevizyonGorunumu = (typeof REVIZYON_GORUNUMLERI)[number];

// Listede ve süzgeçte bağın adı; malzeme kartında ad yerine stok kodu ve kart adı yazılır.
export const BAG_ADI: Record<BagModulu, string> = {
  malzemeler: 'Malzeme kartı',
  istasyonlar: 'Makine',
  atolye: 'Fabrika haritası',
  arkon: 'Üretim',
  kalibrasyon: 'Ölçü aleti',
  rota: 'Rota',
  'uretim-emirleri': 'Üretim emri',
  stok: 'Stok partisi',
  'satin-alma': 'Satın alma siparişi',
  'stok-mal-kabul': 'Mal kabul',
  'cnc-kurulum': 'CNC Kurulum',
};
export const BAGSIZ_ADI = 'Bağlı değil';
// Listede kendi adı yazılan bağlar kimliğiyle, ötekiler yalnız modülüyle süzülür.
export const ADLI_BAGLAR = ['malzemeler', 'istasyonlar'] as const satisfies readonly BagModulu[];
export const adliMi = (m: string): boolean => (ADLI_BAGLAR as readonly string[]).includes(m);

// Sütunda seçilen değerler: "a,b" yalnız bunlar; "degil:a,b" bunların dışındaki her değer (uzun değer listesinde bir işaret kalkınca
// görünmeyen değerler elenmesin); "hic" hiçbiri.
export interface SutunSecimi { haric: boolean; degerler: string[] }
export const SECIM_AZAMI = 200;
const HARIC = 'degil:';
const HICBIRI = 'hic';
export const secimMetni = (s: SutunSecimi): string => (s.degerler.length === 0 && !s.haric ? HICBIRI : `${s.haric ? HARIC : ''}${s.degerler.join(',')}`);
export function secimCoz(metin: string): SutunSecimi {
  const haric = metin.startsWith(HARIC);
  const govde = haric ? metin.slice(HARIC.length) : metin;
  return { haric, degerler: govde === HICBIRI ? [] : [...new Set(govde.split(','))] };
}

export const BAGSIZ = 'yok';

export const SUZGEC_SUTUNLARI = ['tur', 'malzeme', 'revizyon', 'kisi'] as const;
export type SuzgecSutunu = (typeof SUZGEC_SUTUNLARI)[number];
