// 4886 D4a: yönetim belgelerinin saf kuralları; veritabanı ve saat yok.
import { aramaSade } from '#paylasilan/kayit-aramasi.ts';
import { SISTEM_FORMLARI } from '#paylasilan/sistem-formlari.ts';
import { dogrudanYururluk, kagittanAlinir, type YonetimBelgesiTuru, type YonetimDosyaTuru } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';

export type SurumDurumu = 'taslak' | 'onay-bekliyor' | 'yayinda' | 'eski';
export type BelgeDurumu = 'taslak' | 'yayinda' | 'kaldirildi';

export const ILETILER = {
  belgeYok: 'Belge bulunamadı.',
  surumYok: 'Sürüm bulunamadı.',
  bolumYok: 'Bölüm bulunamadı.',
  numaraDolu: 'Bu numara başka bir belgede kullanılıyor.',
  numaraFormda: 'Bu numara bir formda kullanılıyor.',
  numaraSistemde: 'Bu kod sistemde doldurulan bir formun kodu; dosyayı kendi koduyla ekleyip o forma bağlayın.',
  numaraDegismez: 'Bir kez yayımlanan belgenin numarası değişmez; yeni numara için yeni belge açın.',
  revDolu: 'Bu revizyon numarası bu belgede zaten var.',
  ayniDosya: 'Bu dosya bu belgenin başka bir sürümünde var.',
  ayniBelgede: 'Bu dosyalardan biri belgenin yayımlanmış bir sürümünde var; ek dosyayı sonraki revizyonla birlikte yükleyin.',
  uzanti: 'Dosyanın adındaki uzantı içeriğine uymuyor.',
  ikiAyni: 'Bir sürümde en çok bir PDF ve bir düzenlenebilir dosya durur.',
  sistemDolu: 'Bu sistem formuna başka bir belge bağlı.',
  dosyaEksik: 'Dosyasını ekleyin.',
  dosyaGerekli: 'Bu kod kayıtlı. Yeni revizyon için dosyasını ekleyin.',
  turDegismez: 'Yürürlüğe girmiş form başka türe, başka türden belge forma çevrilmez; onay yolları ayrıdır.',
  formOnaysiz: 'Form onaya gönderilmez; hazırlayan yürürlüğe alır.',
  formDegil: 'Yalnız formu hazırlayan yürürlükten kaldırır; öteki belgeleri Genel Müdür Yardımcısı kaldırır.',
  geriCevrilmis: 'Genel Müdür Yardımcısı bu taslağı geri çevirdi; yürürlüğe onaydan geçerek girer.',
  numaraKaldirildi: 'Bu numaralı belge yürürlükten kaldırıldı.',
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

// `ozet` verilmezse dosya sorulmaz; null dosyasız taslaktır.
export interface GonderilecekTaslak { revNo: string | null; revTarihi: string | null; neDegisti: string | null; ozet?: string | null }
// Yayındaki sürüm varsa bu sonraki sürümdür. İlk sürümde, kâğıtta 03 olsa da, ne değiştiği sorulmaz.
export function gonderimReddi(t: GonderilecekTaslak, yayindakiRevNo: string | null, bugun: string): { ileti: string; alan: 'revNo' | 'revTarihi' | 'neDegisti' | 'ozet' } | null {
  if (t.ozet === null) return { ileti: ILETILER.dosyaEksik, alan: 'ozet' };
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
  if (duran.durum === 'kaldirildi') return { yap: 'alma', neden: ILETILER.numaraKaldirildi };
  return duran.acikVar ? { yap: 'alma', neden: ILETILER.acikTaslak } : { yap: 'surum-ekle' };
}


/* ---------------- 5680: Formlar Merkezi ---------------- */

const sadeNumara = (n: string): string => aramaSade(n).replaceAll(' ', '');
const SISTEM_KODLARI: ReadonlySet<string> = new Set(SISTEM_FORMLARI.flatMap((f) => (f.kod === null ? [] : [sadeNumara(f.kod)])));
export const sistemKoduMu = (numara: string): boolean => SISTEM_KODLARI.has(sadeNumara(numara));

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

// Açık taslağı onaysız yürürlüğe almanın yolu: form her zaman, prosedür ve talimat yalnız ilk sürümde ve kâğıttan beyanıyla.
export function onaysizYol(tur: YonetimBelgesiTuru, yayindaVar: boolean): 'form' | 'kagittan' | null {
  if (dogrudanYururluk(tur)) return 'form';
  return !yayindaVar && kagittanAlinir(tur) ? 'kagittan' : null;
}

// Kendiliğinden yürürlük yalnız sırası bilinen revizyondadır: harfli numarada ya da daha eski tarihte hazırlayan bakıp kendisi yürürlüğe alır.
export function siraBelirsizligi(yeni: { revNo: string; revTarihi: string }, yayinda: { revNo: string; revTarihi: string | null }): string | null {
  if (sayi(yeni.revNo) === null || sayi(yayinda.revNo) === null) return `Rev ${yayinda.revNo} ile sırası bilinmiyor; belge sayfasında bakıp yürürlüğe alın.`;
  return yayinda.revTarihi !== null && yeni.revTarihi < yayinda.revTarihi ? 'Revizyon tarihi yürürlüktekinden eski; belge sayfasında bakıp yürürlüğe alın.' : null;
}

export interface YuklenenSatir { tur: YonetimBelgesiTuru; revNo: string | null; revTarihi: string | null; neDegisti: string | null; ozetler: readonly string[]; pdfVar: boolean; ofisVar: boolean }
export interface KayitliBelge {
  tur: YonetimBelgesiTuru; durum: BelgeDurumu; yayinda: { revNo: string; revTarihi: string | null; turler: readonly YonetimDosyaTuru[] } | null;
  acik: { durum: 'taslak' | 'onay-bekliyor'; dosyaVar: boolean } | null;
  // Yayımlanmış sürümlerin ve açık taslağın bütün dosyaları.
  yayimlanmisOzetler: readonly string[]; acikOzetler: readonly string[];
}
export type YuklemeSonucu = 'yururluk' | 'kagittan' | 'onay' | 'taslak';
export type YuklemeKarari =
  | { yap: 'yazma'; neden: string } | { yap: 'vardi' }
  // tamamla: listesi önce girilmiş dosyasız taslağın dosyası geldi.
  | { yap: 'ac' | 'surum' | 'tamamla'; sonuc: YuklemeSonucu; not: string | null };

function ilkSurumSonucu(tur: YonetimBelgesiTuru, g: Pick<YuklenenSatir, 'revNo' | 'revTarihi'>, dosyaVar: boolean): { sonuc: YuklemeSonucu; not: string | null } {
  const eksik = g.revNo === null ? 'Revizyonu yazılmadan yürürlüğe girmez.' : g.revTarihi === null ? 'Revizyon tarihi yazılmadan yürürlüğe girmez.' : dosyaVar ? null : 'Dosyası eklenmeden yürürlüğe girmez.';
  if (eksik !== null) return { sonuc: 'taslak', not: eksik };
  const yol = onaysizYol(tur, false);
  return { sonuc: yol === 'form' ? 'yururluk' : yol === 'kagittan' ? 'kagittan' : 'onay', not: null };
}

// Yükleme tablosunun satırına ne yapılacağı; karar kaydetme anında kilit altında verilir. Türü ve öteki bilgileri kayıtlı belgede olan geçerlidir.
export function yuklemeKarari(g: YuklenenSatir, k: KayitliBelge | null, bugun: string): YuklemeKarari {
  const yazma = (neden: string): YuklemeKarari => ({ yap: 'yazma', neden });
  if (g.revTarihi !== null && g.revTarihi > bugun) return yazma(ILETILER.revTarihiGelecek);
  if (k === null) return { yap: 'ac', ...ilkSurumSonucu(g.tur, g, g.ozetler.length > 0) };
  if (k.durum === 'kaldirildi') return yazma(ILETILER.numaraKaldirildi);
  if (g.ozetler.length === 0) return yazma(ILETILER.dosyaGerekli);
  const hepsi = [...k.yayimlanmisOzetler, ...k.acikOzetler];
  if (g.ozetler.every((o) => hepsi.includes(o))) return { yap: 'vardi' };
  if (k.acik?.durum === 'onay-bekliyor') return yazma(ILETILER.onayda);
  if (k.acik !== null) return k.acik.dosyaVar || k.yayinda !== null ? yazma(ILETILER.acikTaslak) : { yap: 'tamamla', ...ilkSurumSonucu(k.tur, g, true) };
  if (g.ozetler.some((o) => k.yayimlanmisOzetler.includes(o))) return yazma(ILETILER.ayniBelgede);
  const y = k.yayinda;
  if (y === null) return yazma(ILETILER.taslakYok);
  if (g.revNo === null) return yazma(`Yürürlükte Rev ${y.revNo} var; yeni dosyanın revizyonunu yazın.`);
  const [a, b] = [sayi(g.revNo), sayi(y.revNo)];
  if (a !== null && a === b && !(g.pdfVar && y.turler.includes('pdf')) && !(g.ofisVar && y.turler.some((t) => t !== 'pdf'))) {
    return yazma(`Rev ${y.revNo} yürürlükte ve değişmez; bu dosyayı sonraki revizyonla birlikte yükleyin.`);
  }
  const ret = gonderimReddi(g, y.revNo, bugun);
  if (ret !== null || g.revTarihi === null) return yazma(ret?.ileti ?? ILETILER.revTarihiEksik);
  if (!dogrudanYururluk(k.tur)) return { yap: 'surum', sonuc: 'onay', not: null };
  const belirsiz = siraBelirsizligi({ revNo: g.revNo, revTarihi: g.revTarihi }, y);
  return { yap: 'surum', sonuc: belirsiz === null ? 'yururluk' : 'taslak', not: belirsiz };
}
