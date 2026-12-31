import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';

// Yedi süzgeç: kişi iş türünü değil, yapacağı işi seçer. Sıra çiplerin sırasıdır.
export const GRUP_ADI = { olcum: 'Ölçüm', giris: 'Giriş kontrolü', hatali: 'Hatalı parça', karar: 'Karar', dof: 'DÖF ve kapanış', belge: 'Belge ve alet' } as const;
export type IsGrubu = keyof typeof GRUP_ADI;
export type Suzgec = 'tumu' | IsGrubu | 'geciken';
export const SUZGECLER: readonly Suzgec[] = ['tumu', ...(Object.keys(GRUP_ADI) as IsGrubu[]), 'geciken'];
export const suzgecAdi = (s: Suzgec): string => (s === 'tumu' ? 'Tümü' : s === 'geciken' ? 'Geciken' : GRUP_ADI[s]);
export const suzgecOku = (ham: string | null): Suzgec => SUZGECLER.find((s) => s === ham) ?? 'tumu';

export const KATEGORILER = {
  olcum: { ad: 'Ölçüm', grup: 'olcum', ton: 'bilgi' },
  gkk: { ad: 'Giriş kontrolü', grup: 'giris', ton: 'bilgi' },
  'kontrol-lotu': { ad: 'Kontrol lotu', grup: 'karar', ton: 'uyari' },
  ayrilan: { ad: 'Ayrılan parça', grup: 'hatali', ton: 'uyari' },
  hatali: { ad: 'Hatalı parça', grup: 'hatali', ton: 'uyari' },
  'ilk-parca': { ad: 'İlk parça', grup: 'karar', ton: 'bilgi' },
  kurul: { ad: 'Kurul imzası', grup: 'karar', ton: 'uyari' },
  'urun-karari': { ad: 'Ürün kararı', grup: 'karar', ton: 'uyari' },
  dof: { ad: 'DÖF', grup: 'dof', ton: 'bilgi' },
  kapanis: { ad: 'Kapanış', grup: 'dof', ton: 'bilgi' },
  form: { ad: 'Form onayı', grup: 'belge', ton: 'pasif' },
  belge: { ad: 'Belge', grup: 'belge', ton: 'pasif' },
  kalibrasyon: { ad: 'Ölçü aleti', grup: 'belge', ton: 'pasif' },
  hazirlik: { ad: 'Resim hazırlığı', grup: 'belge', ton: 'pasif' },
} as const satisfies Record<string, { ad: string; grup: IsGrubu; ton: RozetTonu }>;
export type KategoriAnahtari = keyof typeof KATEGORILER;

const GUN_MS = 86_400_000;
export interface SiralananIs { kategori: KategoriAnahtari; durduran: boolean; termin: string | null; beklemeMs: number | null }
// Son günü olan iş o gün geçince, olmayan bir gün bekleyince gecikir.
export const gecikti = (i: Pick<SiralananIs, 'termin' | 'beklemeMs'>, bugun: string): boolean => (i.termin === null ? i.beklemeMs !== null && i.beklemeMs >= GUN_MS : i.termin < bugun);
export const suzgeceUyar = (i: SiralananIs, s: Suzgec, bugun: string): boolean => s === 'tumu' || (s === 'geciken' ? gecikti(i, bugun) : KATEGORILER[i.kategori].grup === s);
// Üretimi durduran, geciken, en çok bekleyen. Bekleme süresi bilinmeyen işte son gününden beri geçen süre sayılır.
export function sirala<T extends SiralananIs>(l: readonly T[], bugun: string): T[] {
  const puan = (i: T) => (i.durduran ? 0 : gecikti(i, bugun) ? 1 : 2);
  const sure = (i: T) => i.beklemeMs ?? (i.termin !== null && i.termin < bugun ? Date.parse(bugun) - Date.parse(i.termin) : -1);
  return [...l].sort((a, b) => puan(a) - puan(b) || sure(b) - sure(a));
}
