// 4886 D4a: yönetim belgelerinin saf kuralları; veritabanı ve saat yok.
import { YUKLEME_ILETILERI, type BelgeDurumu } from '#paylasilan/sozlesme/yonetim-belgesi-yukleme.ts';
import { dogrudanYururluk, type YonetimBelgesiTuru, type YonetimDosyaTuru } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';

export type SurumDurumu = 'taslak' | 'onay-bekliyor' | 'yayinda' | 'eski';

export const ILETILER = {
  ...YUKLEME_ILETILERI,
  belgeYok: 'Belge bulunamadı.',
  surumYok: 'Sürüm bulunamadı.',
  bolumYok: 'Bölüm bulunamadı.',
  numaraDolu: 'Bu numara başka bir belgede kullanılıyor.',
  numaraFormda: 'Bu numara bir formda kullanılıyor.',
  numaraSistemde: 'Bu kod sistemde doldurulan bir formun kodu; dosyayı kendi koduyla ekleyip o forma bağlayın.',
  numaraDegismez: 'Bir kez yayımlanan belgenin numarası değişmez; yeni numara için yeni belge açın.',
  revDolu: 'Bu revizyon numarası bu belgede zaten var.',
  ayniDosya: 'Bu dosya bu belgenin başka bir sürümünde var.',
  uzanti: 'Dosyanın adındaki uzantı içeriğine uymuyor.',
  ikiAyni: 'Bir sürümde en çok bir PDF ve bir düzenlenebilir dosya durur.',
  sistemDolu: 'Bu sistem formuna başka bir belge bağlı.',
  turDegismez: 'Yürürlüğe girmiş form başka türe, başka türden belge forma çevrilmez; onay yolları ayrıdır.',
  formOnaysiz: 'Form onaya gönderilmez; hazırlayan yürürlüğe alır.',
  formDegil: 'Yalnız formu hazırlayan yürürlükten kaldırır; öteki belgeleri Genel Müdür Yardımcısı kaldırır.',
  geriCevrilmis: 'Genel Müdür Yardımcısı bu taslağı geri çevirdi; yürürlüğe onaydan geçerek girer.',
  onaydaDegil: 'Taslak onay beklemiyor; sayfayı yenileyin.',
  kaldirildi: 'Belge yürürlükten kaldırıldı; değiştirilmez.',
  yayimlanmamis: 'Hiç yayımlanmamış belge yürürlükten kaldırılmaz; taslağı silin.',
  yayimlayamaz: 'Prosedür ve talimatı yalnız Genel Müdür Yardımcısı ya da vekili yayımlar.',
  genisletme: 'Yayımlanmış belgeyi daha çok kişinin okumasını yalnız yönetici açar; seçim eski sürümleri de açar.',
  rolYok: 'Seçilen rol bulunamadı; sayfayı yenileyip yeniden seçin.',
} as const;

export interface BelgeOkuru { roller: readonly number[]; hazirlar: boolean; yayimlar: boolean }
export interface Gorunurluk { kisitli: boolean; gorenRoller: readonly number[] }

// Taslağı hazırlayabilen ve yayımlayabilen (vekil dahil) görür; kısıtlı belgeyi de listede olmasalar bile onlar görür.
export const hazirlikGorur = (o: BelgeOkuru): boolean => o.hazirlar || o.yayimlar;
export function belgeGorur(o: BelgeOkuru, b: Gorunurluk & { durum: BelgeDurumu }): boolean {
  if (hazirlikGorur(o)) return true;
  return b.durum !== 'taslak' && (!b.kisitli || o.roller.some((r) => b.gorenRoller.includes(r)));
}
export const surumGorur = (o: BelgeOkuru, durum: SurumDurumu): boolean => hazirlikGorur(o) || durum === 'yayinda' || durum === 'eski';

// Seçim eski sürümlere de işler; rol listesi yalnız kısıtlı belgede anlamlıdır.
export function okuyanGenisler(eski: Gorunurluk, yeni: Gorunurluk): boolean {
  if (!eski.kisitli) return false;
  return !yeni.kisitli || yeni.gorenRoller.some((r) => !eski.gorenRoller.includes(r));
}

// Kısıtlı olmayan belgede rol listesi tutulmaz; yinelenen rol bir kez yazılır.
export const kitleSadesi = (g: Gorunurluk): { kisitli: boolean; gorenRoller: number[] } => ({ kisitli: g.kisitli, gorenRoller: g.kisitli ? [...new Set(g.gorenRoller)] : [] });
export const ayniKitle = (a: Gorunurluk, b: Gorunurluk): boolean =>
  a.kisitli === b.kisitli && (!a.kisitli || (a.gorenRoller.length === b.gorenRoller.length && a.gorenRoller.every((r) => b.gorenRoller.includes(r))));

export function hazirlamaReddi(durum: BelgeDurumu, acik: SurumDurumu | null): string | null {
  if (durum === 'kaldirildi') return ILETILER.kaldirildi;
  return acik === 'onay-bekliyor' ? ILETILER.onayda : null;
}

export const gozdenGecirmeGecti = (tarih: string | null, durum: BelgeDurumu, bugun: string): boolean => tarih !== null && durum === 'yayinda' && tarih < bugun;

/* ---------------- 5680: Formlar Merkezi ---------------- */

// Yayımlanmış belgede onaysız (form) ve onaylı türler arasında geçiş onayı delerdi; hiç yayımlanmamış taslakta tür serbesttir.
export const turGecisiReddi = (durum: BelgeDurumu, eski: YonetimBelgesiTuru, yeni: YonetimBelgesiTuru): string | null =>
  (durum !== 'taslak' && dogrudanYururluk(eski) !== dogrudanYururluk(yeni) ? ILETILER.turDegismez : null);

// Sürümün dosyaları tek düzende durur: PDF varsa o görünür, Word, Excel ya da PowerPoint onun düzenlenebilir hâlidir; PDF yoksa kendisi görünür.
export interface SurumDosyasi { ozet: string; tur: YonetimDosyaTuru }
export interface SurumDosyalari { dosya: SurumDosyasi | null; asil: SurumDosyasi | null }
export function dosyalariYerlestir(var_: SurumDosyalari, gelen: readonly SurumDosyasi[]): SurumDosyalari | null {
  const eski = [var_.dosya, var_.asil].filter((d) => d !== null);
  const pdfMi = (d: SurumDosyasi) => d.tur === 'pdf';
  if (gelen.filter(pdfMi).length > 1 || gelen.filter((d) => !pdfMi(d)).length > 1) return null;
  const pdf = gelen.find(pdfMi) ?? eski.find(pdfMi) ?? null;
  const ofis = gelen.find((d) => !pdfMi(d)) ?? eski.find((d) => !pdfMi(d)) ?? null;
  return pdf === null ? { dosya: ofis, asil: null } : { dosya: pdf, asil: ofis };
}

export const uzantiUyar = (dosyaAdi: string, tur: string): boolean => dosyaAdi.toLowerCase().endsWith(`.${tur}`);
