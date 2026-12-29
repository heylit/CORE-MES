// 4886 D4a: yönetim belgelerinin saf kuralları; veritabanı ve saat yok.

export type SurumDurumu = 'taslak' | 'onay-bekliyor' | 'yayinda' | 'eski';
export type BelgeDurumu = 'taslak' | 'yayinda' | 'kaldirildi';

export const ILETILER = {
  belgeYok: 'Belge bulunamadı.',
  surumYok: 'Sürüm bulunamadı.',
  bolumYok: 'Bölüm bulunamadı.',
  numaraDolu: 'Bu numara başka bir belgede kullanılıyor.',
  numaraFormda: 'Bu numara bir formda kullanılıyor.',
  numaraDegismez: 'Bir kez yayımlanan belgenin numarası değişmez; yeni numara için yeni belge açın.',
  revDolu: 'Bu revizyon numarası bu belgede zaten var.',
  ayniDosya: 'Bu dosya bu belgenin başka bir sürümünde var.',
  acikTaslak: 'Belgenin açık bir taslağı var; önce o yayımlanır ya da silinir.',
  taslakYok: 'Belgede açık taslak yok.',
  onayda: 'Taslak onay bekliyor; değiştirmek için önce geri çekin.',
  onaydaDegil: 'Taslak onay beklemiyor; sayfayı yenileyin.',
  kaldirildi: 'Belge yürürlükten kaldırıldı; değiştirilmez.',
  yayimlanmamis: 'Hiç yayımlanmamış belge yürürlükten kaldırılmaz; taslağı silin.',
  yayimlayamaz: 'Prosedür ve talimatı yalnız Genel Müdür Yardımcısı ya da vekili yayımlar.',
  genisletme: 'Yayımlanmış belgeyi daha çok kişinin okumasını yalnız yönetici açar; seçim eski sürümleri de açar.',
  rolYok: 'Seçilen rol bulunamadı; sayfayı yenileyip yeniden seçin.',
  revNoEksik: 'Revizyon numarası girin.',
  revTarihiEksik: 'Revizyon tarihi girin.',
  revTarihiGelecek: 'Revizyon tarihi bugünden sonra olamaz.',
  neDegistiEksik: 'Ne değiştiğini yazın.',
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

const sayi = (rev: string): number | null => (/^\d+$/.test(rev) ? Number(rev) : null);
// Sayısal numarada "0" ile "00" aynıdır ve sonraki numara büyüktür. Harfli numaranın sırası bilinmez, denetlenmez.
export function revSirasiReddi(yeni: string, onceki: string | null): string | null {
  const a = sayi(yeni);
  const b = onceki === null ? null : sayi(onceki);
  return a !== null && b !== null && a <= b ? `Revizyon numarası yayındaki ${onceki ?? ''} numarasından büyük olmalı.` : null;
}

export interface GonderilecekTaslak { revNo: string | null; revTarihi: string | null; neDegisti: string | null }
// Yayındaki sürüm varsa bu sonraki sürümdür. İlk sürümde, kâğıtta 03 olsa da, ne değiştiği sorulmaz.
export function gonderimReddi(t: GonderilecekTaslak, yayindakiRevNo: string | null, bugun: string): { ileti: string; alan: 'revNo' | 'revTarihi' | 'neDegisti' } | null {
  if (t.revNo === null) return { ileti: ILETILER.revNoEksik, alan: 'revNo' };
  const sira = revSirasiReddi(t.revNo, yayindakiRevNo);
  if (sira !== null) return { ileti: sira, alan: 'revNo' };
  if (t.revTarihi === null) return { ileti: ILETILER.revTarihiEksik, alan: 'revTarihi' };
  if (t.revTarihi > bugun) return { ileti: ILETILER.revTarihiGelecek, alan: 'revTarihi' };
  return yayindakiRevNo !== null && t.neDegisti === null ? { ileti: ILETILER.neDegistiEksik, alan: 'neDegisti' } : null;
}

export const gozdenGecirmeGecti = (tarih: string | null, durum: BelgeDurumu, bugun: string): boolean => tarih !== null && durum === 'yayinda' && tarih < bugun;

// Toplu alma: numarayla duran belgeye ne yapılacağı. Var olan taslağın ve belgenin bilgisinin üstüne yazılmaz.
export interface DuranBelge { durum: BelgeDurumu; acikVar: boolean; dosyaVar: boolean }
export function almaKarari(formda: boolean, duran: DuranBelge | null): { yap: 'ac' | 'surum-ekle' } | { yap: 'vardi' } | { yap: 'alma'; neden: string } {
  if (duran === null) return formda ? { yap: 'alma', neden: ILETILER.numaraFormda } : { yap: 'ac' };
  if (duran.dosyaVar) return { yap: 'vardi' };
  if (duran.durum === 'kaldirildi') return { yap: 'alma', neden: 'Bu numaralı belge yürürlükten kaldırıldı.' };
  return duran.acikVar ? { yap: 'alma', neden: ILETILER.acikTaslak } : { yap: 'surum-ekle' };
}

