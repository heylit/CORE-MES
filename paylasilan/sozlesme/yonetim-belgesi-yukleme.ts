// 5680: yükleme tablosunun satırına ne yapılacağı. Kararı kaydetme anında sunucu verir; ekrandaki "Kontrol" sütunu aynı kuralı elindeki listeyle sorar.
import { dogrudanYururluk, kagittanAlinir, type YonetimBelgesiTuru, type YonetimDosyaTuru } from './yonetim-belgesi-sabitleri.ts';

export type BelgeDurumu = 'taslak' | 'yayinda' | 'kaldirildi';

export const YUKLEME_ILETILERI = {
  ayniBelgede: 'Bu dosyalardan biri belgenin yayımlanmış bir sürümünde var; ek dosyayı sonraki revizyonla birlikte yükleyin.',
  dosyaEksik: 'Dosyasını ekleyin.',
  dosyaGerekli: 'Bu kod kayıtlı. Yeni revizyon için dosyasını ekleyin.',
  numaraKaldirildi: 'Bu numaralı belge yürürlükten kaldırıldı.',
  acikTaslak: 'Belgenin açık bir taslağı var; önce o yayımlanır ya da silinir.',
  taslakYok: 'Belgede açık taslak yok.',
  onayda: 'Taslak onay bekliyor; değiştirmek için önce geri çekin.',
  revNoEksik: 'Revizyon numarası girin.',
  revTarihiEksik: 'Revizyon tarihi girin.',
  revTarihiGelecek: 'Revizyon tarihi bugünden sonra olamaz.',
  turDegismez: 'Yürürlüğe girmiş form başka türe, başka türden belge forma çevrilmez; onay yolları ayrıdır.',
  turGeriCevrildi: 'Genel Müdür Yardımcısı\'nın geri çevirdiği taslak forma çevrilmez; yürürlüğe onaydan geçerek girer.',
  turKagittan: 'Kâğıttan alınan belge, sonraki revizyonu onaydan geçene kadar yalnız prosedür ya da talimat olur.',
  kodGeriCevrildi: 'Bu kod daha önce onaydan geri çevrildi; kâğıttan beyanıyla girmez.',
  neDegistiEksik: 'Ne değiştiğini yazın.',
} as const;

const sayi = (rev: string): number | null => (/^\d+$/.test(rev) ? Number(rev) : null);
// Sayısal numarada "0" ile "00" aynıdır ve sonraki numara büyüktür. Harfli numaranın sırası bilinmez, denetlenmez.
export function revSirasiReddi(yeni: string, onceki: string | null): string | null {
  const a = sayi(yeni);
  const b = onceki === null ? null : sayi(onceki);
  return a !== null && b !== null && a <= b ? `Revizyon numarası yayındaki ${onceki ?? ''} numarasından büyük olmalı.` : null;
}

// `ozet` verilmezse dosya sorulmaz; null dosyasız taslaktır.
export interface GonderilecekTaslak { revNo: string | null; revTarihi: string | null; neDegisti: string | null; ozet?: string | null }
export interface GonderimReddi { ileti: string; alan: 'revNo' | 'revTarihi' | 'neDegisti' | 'ozet' }
// Yayındaki sürüm varsa bu sonraki sürümdür. İlk sürümde, kâğıtta 03 olsa da, ne değiştiği sorulmaz.
export function gonderimReddi(t: GonderilecekTaslak, yayindakiRevNo: string | null, bugun: string): GonderimReddi | null {
  if (t.ozet === null) return { ileti: YUKLEME_ILETILERI.dosyaEksik, alan: 'ozet' };
  if (t.revNo === null) return { ileti: YUKLEME_ILETILERI.revNoEksik, alan: 'revNo' };
  const sira = revSirasiReddi(t.revNo, yayindakiRevNo);
  if (sira !== null) return { ileti: sira, alan: 'revNo' };
  if (t.revTarihi === null) return { ileti: YUKLEME_ILETILERI.revTarihiEksik, alan: 'revTarihi' };
  if (t.revTarihi > bugun) return { ileti: YUKLEME_ILETILERI.revTarihiGelecek, alan: 'revTarihi' };
  return yayindakiRevNo !== null && t.neDegisti === null ? { ileti: YUKLEME_ILETILERI.neDegistiEksik, alan: 'neDegisti' } : null;
}

// Açık taslağı onaysız yürürlüğe almanın yolu: form her zaman, prosedür ve talimat yalnız ilk sürümde ve kâğıttan beyanıyla.
export function onaysizYol(tur: YonetimBelgesiTuru, yayindaVar: boolean): 'form' | 'kagittan' | null {
  if (dogrudanYururluk(tur)) return 'form';
  return !yayindaVar && kagittanAlinir(tur) ? 'kagittan' : null;
}

// Onaysız yürürlüğe giren (form, kâğıttan alınan prosedür ve talimat) sonradan onaylı türe çevrilirse onay delinirdi. Geri çevrilen taslak da
// forma çevrilerek onaydan kaçamaz. Kâğıttan izi, sonraki sürüm onaydan geçip yürürlüğe girince kalkar.
export function turGecisiReddi(b: { durum: BelgeDurumu; tur: YonetimBelgesiTuru; kagittan: boolean; geriCevrildi: boolean }, yeni: YonetimBelgesiTuru): string | null {
  if (yeni === b.tur) return null;
  const onayYoluDegisir = dogrudanYururluk(b.tur) !== dogrudanYururluk(yeni);
  if (b.durum !== 'taslak' && onayYoluDegisir) return YUKLEME_ILETILERI.turDegismez;
  if (b.geriCevrildi && onayYoluDegisir) return YUKLEME_ILETILERI.turGeriCevrildi;
  return b.kagittan && !kagittanAlinir(yeni) ? YUKLEME_ILETILERI.turKagittan : null;
}

// Kendiliğinden yürürlük yalnız sırası bilinen revizyondadır: harfli numarada ya da daha eski tarihte hazırlayan bakıp kendisi yürürlüğe alır.
export function siraBelirsizligi(yeni: { revNo: string; revTarihi: string }, yayinda: { revNo: string; revTarihi: string | null }): string | null {
  if (sayi(yeni.revNo) === null || sayi(yayinda.revNo) === null) return `Rev ${yayinda.revNo} ile sırası bilinmiyor; belge sayfasında bakıp yürürlüğe alın.`;
  return yayinda.revTarihi !== null && yeni.revTarihi < yayinda.revTarihi ? 'Revizyon tarihi yürürlüktekinden eski; belge sayfasında bakıp yürürlüğe alın.' : null;
}

// `geriCevrilmis`: kodu ya da açık taslağı onaydan geri çevrilmiş belge.
export interface YuklenenSatir { tur: YonetimBelgesiTuru; revNo: string | null; revTarihi: string | null; neDegisti: string | null; ozetler: readonly string[]; pdfVar: boolean; ofisVar: boolean; geriCevrilmis: boolean }
export interface KayitliBelge {
  tur: YonetimBelgesiTuru; durum: BelgeDurumu; yayinda: { revNo: string; revTarihi: string | null; turler: readonly YonetimDosyaTuru[] } | null;
  acik: { durum: 'taslak' | 'onay-bekliyor'; dosyaVar: boolean } | null;
  // Yayımlanmış sürümlerin ve açık taslağın bütün dosyaları.
  yayimlanmisOzetler: readonly string[]; acikOzetler: readonly string[];
}
export type YuklemeSonucu = 'yururluk' | 'kagittan' | 'onay' | 'taslak';
export type YuklemeAlani = 'numara' | 'revNo' | 'revTarihi' | 'neDegisti';
// `kisa` tablodaki Kontrol hücresinin yazısıdır.
export interface YuklemeReddi { yap: 'yazma'; kisa: string; neden: string; alan: YuklemeAlani }
export type YuklemeKarari =
  | YuklemeReddi | { yap: 'vardi' }
  // tamamla: listesi önce girilmiş dosyasız taslağın dosyası geldi.
  | { yap: 'ac' | 'surum' | 'tamamla'; sonuc: YuklemeSonucu; not: string | null };

// İlk sürümün nereye varacağı; revizyonu, tarihi ya da dosyası eksikse taslak kalır.
export function ilkSurumSonucu(tur: YonetimBelgesiTuru, g: Pick<YuklenenSatir, 'revNo' | 'revTarihi' | 'geriCevrilmis'>, dosyaVar: boolean): { sonuc: YuklemeSonucu; not: string | null } {
  const eksik = g.revNo === null ? 'Revizyonu yazılmadan yürürlüğe girmez.' : g.revTarihi === null ? 'Revizyon tarihi yazılmadan yürürlüğe girmez.' : dosyaVar ? null : 'Dosyası eklenmeden yürürlüğe girmez.';
  if (eksik !== null) return { sonuc: 'taslak', not: eksik };
  const yol = onaysizYol(tur, false);
  if (yol === 'kagittan' && g.geriCevrilmis) return { sonuc: 'onay', not: YUKLEME_ILETILERI.kodGeriCevrildi };
  return { sonuc: yol === 'form' ? 'yururluk' : yol === 'kagittan' ? 'kagittan' : 'onay', not: null };
}

const KISA: Readonly<Record<GonderimReddi['alan'], string>> = { ozet: 'Dosya eksik', revNo: 'Rev büyümemiş', revTarihi: 'Rev tarihi', neDegisti: 'Ne değişti yaz' };

// Yürürlükteki belgenin yeni revizyonu; türü kayıtlı belgenindir.
export function yeniRevizyonSonucu(
  tur: YonetimBelgesiTuru, g: Pick<YuklenenSatir, 'revNo' | 'revTarihi' | 'neDegisti'>, y: { revNo: string; revTarihi: string | null }, bugun: string,
): YuklemeReddi | { yap: 'surum'; sonuc: YuklemeSonucu; not: string | null } {
  const ret = gonderimReddi(g, y.revNo, bugun);
  if (ret !== null || g.revNo === null || g.revTarihi === null) {
    const r = ret ?? { ileti: YUKLEME_ILETILERI.revTarihiEksik, alan: 'revTarihi' as const };
    return { yap: 'yazma', kisa: KISA[r.alan], neden: r.ileti, alan: r.alan === 'ozet' ? 'numara' : r.alan };
  }
  if (!dogrudanYururluk(tur)) return { yap: 'surum', sonuc: 'onay', not: null };
  const belirsiz = siraBelirsizligi({ revNo: g.revNo, revTarihi: g.revTarihi }, y);
  return { yap: 'surum', sonuc: belirsiz === null ? 'yururluk' : 'taslak', not: belirsiz };
}

// Türü ve öteki bilgileri kayıtlı belgede olan geçerlidir; var olan taslağın üstüne yazılmaz.
export function yuklemeKarari(g: YuklenenSatir, k: KayitliBelge | null, bugun: string): YuklemeKarari {
  const yazma = (kisa: string, neden: string, alan: YuklemeAlani = 'numara'): YuklemeReddi => ({ yap: 'yazma', kisa, neden, alan });
  if (g.revTarihi !== null && g.revTarihi > bugun) return yazma('Tarih ileride', YUKLEME_ILETILERI.revTarihiGelecek, 'revTarihi');
  if (k === null) return { yap: 'ac', ...ilkSurumSonucu(g.tur, g, g.ozetler.length > 0) };
  if (k.durum === 'kaldirildi') return yazma('Kaldırılmış kod', YUKLEME_ILETILERI.numaraKaldirildi);
  if (g.ozetler.length === 0) return yazma('Kod kayıtlı', YUKLEME_ILETILERI.dosyaGerekli);
  const hepsi = [...k.yayimlanmisOzetler, ...k.acikOzetler];
  if (g.ozetler.every((o) => hepsi.includes(o))) return { yap: 'vardi' };
  if (k.acik?.durum === 'onay-bekliyor') return yazma('Onay bekliyor', YUKLEME_ILETILERI.onayda);
  if (k.acik !== null) return k.acik.dosyaVar || k.yayinda !== null ? yazma('Açık taslak var', YUKLEME_ILETILERI.acikTaslak) : { yap: 'tamamla', ...ilkSurumSonucu(k.tur, g, true) };
  if (g.ozetler.some((o) => k.yayimlanmisOzetler.includes(o))) return yazma('Dosya kayıtlı', YUKLEME_ILETILERI.ayniBelgede);
  const y = k.yayinda;
  if (y === null) return yazma('Taslak yok', YUKLEME_ILETILERI.taslakYok);
  if (g.revNo === null) return yazma('Rev eksik', `Yürürlükte Rev ${y.revNo} var; yeni dosyanın revizyonunu yazın.`, 'revNo');
  const [a, b] = [sayi(g.revNo), sayi(y.revNo)];
  if (a !== null && a === b && !(g.pdfVar && y.turler.includes('pdf')) && !(g.ofisVar && y.turler.some((t) => t !== 'pdf'))) {
    return yazma('Rev yürürlükte', `Rev ${y.revNo} yürürlükte ve değişmez; bu dosyayı sonraki revizyonla birlikte yükleyin.`, 'revNo');
  }
  return yeniRevizyonSonucu(k.tur, g, y, bugun);
}
