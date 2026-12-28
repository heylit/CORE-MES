import { KATEGORISIZ_ON_KOD, type KategoriTuru, type KategoriYazimi } from '#paylasilan/sozlesme/satin-alma-kategori.ts';
import type { ProjeKategorisi } from '#paylasilan/sozlesme/proje-kategorileri.ts';
import type { TalepTuru } from '#paylasilan/sozlesme/satin-alma.ts';
import { ISLEM, kendiYetkisi } from '../kurallar.ts';

export interface KategoriKurali {
  onKod: string; ad: string; eskiAdlar: readonly string[]; aciklama: string; tur: KategoriTuru; kapali: boolean; planlamaOnayi: boolean;
  sorumluKisiId: number | null; yedekKisiId: number | null; rolIdleri: readonly number[]; surum: number;
}
export interface TalepAcan { hepsiniAcar: boolean; rolIdleri: ReadonlySet<number> }

export const KATEGORI_ILETILERI = {
  zorunlu: 'Kategori seçin.',
  hicYok: 'Rolünüze açık talep kategorisi yok; Satın alma ayarlarından açılır.',
  bilinmeyen: (ad: string) => `"${ad}" kategorisi yeni talepte seçilemez; sayfayı yenileyip listeden seçin.`,
  acamaz: (ad: string) => `Bu kategoride talep açamazsınız: ${ad}.`,
  tur: (ad: string, tur: KategoriTuru) => `${ad} kategorisi yalnız ${tur === 'ikisi' ? 'malzeme ya da hizmet' : tur} talebi içindir.`,
  yok: 'Kategori bulunamadı.',
  adVar: (ad: string) => `"${ad}" adı başka bir kategoride kullanılıyor ya da kullanılmış.`,
  onKodVar: (kod: string) => `${kod} ön kodu kullanılıyor.`,
  sorumluYetkisiz: (ad: string) => `${ad} satın alma işleyemiyor; sorumlu ya da yedek olamaz.`,
  yedekSorumlusuz: 'Yedek yazmak için önce sorumlu seçin.',
  yedekAyni: 'Yedek, sorumludan başka biri olmalı.',
  rolYok: 'Seçilen rol bulunamadı.',
} as const;

// Satın alma ve talebi kendi yetkisiyle onaylayanlar her kategoriyi açar; vekaleten gelen onay yetkisi açma hakkı vermez.
export const hepsiniAcarMi = (k: { islemler: readonly string[]; vekaletIslemleri?: readonly string[] | undefined }): boolean =>
  kendiYetkisi(k, ISLEM.yaz) || kendiYetkisi(k, ISLEM.onayla);

// Projesi olmayan alım kategorileri ve yazıldıkları yıllık genel projenin kategorisi; öteki kategorilerde proje elle seçilir.
const GENEL_PROJESI: Readonly<Record<string, ProjeKategorisi>> = { SRF: 'URT', TKM: 'URT', KLT: 'URT', IDR: 'IDR' };
export const genelProjeKategorisi = (kodu: string): ProjeKategorisi | null => GENEL_PROJESI[kodu] ?? null;

// Eski talep adı değişmiş kategoriyi eski adıyla taşır.
export const kategoriBul = (kurallar: readonly KategoriKurali[], ad: string | null | undefined): KategoriKurali | null =>
  (ad == null ? null : kurallar.find((k) => k.ad === ad) ?? kurallar.find((k) => k.eskiAdlar.includes(ad)) ?? null);

export const onKodu = (kurallar: readonly KategoriKurali[], ad: string | null | undefined): string => kategoriBul(kurallar, ad)?.onKod ?? KATEGORISIZ_ON_KOD;

export const acabilirMi = (k: KategoriKurali, kisi: TalepAcan): boolean => !k.kapali && (kisi.hepsiniAcar || k.rolIdleri.some((r) => kisi.rolIdleri.has(r)));

export type KategoriReddi = { tur: 'yetki' | 'dogrulama'; ileti: string } | null;

// Seçilen ad bugünkü adıyla ve açık bir kategoride olmalı. rolSorma: ihtiyacı sistemin çıkardığı (fason, plan, satış) talepte açanın rolü aranmaz.
export function kategoriSecimiReddi(kurallar: readonly KategoriKurali[], ad: string | null, kisi: TalepAcan, rolSorma = false): KategoriReddi {
  if (ad === null) return { tur: 'dogrulama', ileti: kurallar.some((k) => acabilirMi(k, kisi)) ? KATEGORI_ILETILERI.zorunlu : KATEGORI_ILETILERI.hicYok };
  const k = kurallar.find((x) => x.ad === ad);
  if (k === undefined || k.kapali) return { tur: 'dogrulama', ileti: KATEGORI_ILETILERI.bilinmeyen(ad) };
  return rolSorma || acabilirMi(k, kisi) ? null : { tur: 'yetki', ileti: KATEGORI_ILETILERI.acamaz(k.ad) };
}

// Fason talep hizmettir.
export function kategoriTuruReddi(k: Pick<KategoriKurali, 'ad' | 'tur'> | null, tur: TalepTuru): string | null {
  if (k === null || k.tur === 'ikisi') return null;
  return (tur === 'malzeme') === (k.tur === 'malzeme') ? null : KATEGORI_ILETILERI.tur(k.ad, k.tur);
}

// Görev sorumluya, o işleyemiyorsa (izinli, hesabı kapalı ya da yetkisi alınmış) yedeğe düşer; ikisi de yoksa bütün satın almaya (null).
export function gorevHedefi(k: Pick<KategoriKurali, 'sorumluKisiId' | 'yedekKisiId'> | null, isleyebilir: (kisiId: number) => boolean): number | null {
  if (k === null) return null;
  return [k.sorumluKisiId, k.yedekKisiId].find((x): x is number => x !== null && isleyebilir(x)) ?? null;
}

export function kategoriYazimiReddi(g: KategoriYazimi, otekiler: readonly KategoriKurali[]): { ileti: string; alan: string } | null {
  if (otekiler.some((k) => k.ad === g.ad || k.eskiAdlar.includes(g.ad))) return { ileti: KATEGORI_ILETILERI.adVar(g.ad), alan: 'ad' };
  if (g.yedekKisiId !== null && g.sorumluKisiId === null) return { ileti: KATEGORI_ILETILERI.yedekSorumlusuz, alan: 'yedekKisiId' };
  if (g.yedekKisiId !== null && g.yedekKisiId === g.sorumluKisiId) return { ileti: KATEGORI_ILETILERI.yedekAyni, alan: 'yedekKisiId' };
  return null;
}

export function yeniEskiAdlar(eski: Pick<KategoriKurali, 'ad' | 'eskiAdlar'>, yeniAd: string): string[] {
  return eski.ad === yeniAd ? [...eski.eskiAdlar] : [...new Set([...eski.eskiAdlar, eski.ad])].filter((x) => x !== yeniAd);
}
