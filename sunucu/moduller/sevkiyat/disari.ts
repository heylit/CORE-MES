import type { Db } from '#cekirdek/db.ts';
import type { KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { sevkAramaKaynagi } from './kayit-aramasi.ts';
import { emirSiparisleri } from './urun-musterisi.ts';
import * as sorgu from './sorgular.ts';

export { uretimAkisiSevkleri, type SevkAkisSatiri, type SevkAkisTuru } from './uretim-akisi/sorgular.ts';

export type EmirSevkDurumu = Omit<sorgu.SevkDurumuSatiri, 'uretimEmriId'>;

// Biten emrin sevkiyattaki yeri (kart #1338, Akış Süresi okur): bekleme listesine düştüğü an, kaldırıldıysa ne zaman,
// işe çevrildiyse işin durumu ve son durum zamanı. Bekleme listesine hiç düşmemiş emir haritada yoktur.
export async function emirlerinSevkDurumu(db: Db, emirIdleri: readonly number[]): Promise<Map<number, EmirSevkDurumu>> {
  if (emirIdleri.length === 0) return new Map();
  const satirlar = await sorgu.emirlerinSevkDurumu(db, emirIdleri);
  return new Map(satirlar.map(({ uretimEmriId, ...durum }) => [uretimEmriId, durum]));
}

// 3429-3 F4b (Risk K1): satış kaleminin depo çıkışı bu emirlerin partisine dokunmaz; parça kendi müşterisine gidecek.
export async function acikUrunSevkliEmirler(db: Db, emirIdleri: readonly number[]): Promise<ReadonlySet<number>> {
  return new Set(emirIdleri.length === 0 ? [] : await sorgu.acikUrunSevkliEmirler(db, emirIdleri));
}

// Aynı stoğu bekleyen sevkler birlikte görülsün diye (koli etiketinin lotu, 5313).
export const emirlerinSevkKalemleri = (db: Db, emirIdleri: readonly number[]): Promise<sorgu.EmrinSevkKalemi[]> =>
  (emirIdleri.length === 0 ? Promise.resolve([]) : sorgu.emirlerinSevkKalemleri(db, emirIdleri));

// 4673: üst emrine dönen partide (Kolu geri al) kapanan emre gidiş kalmasın.
export const acikFasonGidisiVarMi = (db: Db, emirId: number): Promise<boolean> => sorgu.acikFasonGidisiVarMi(db, emirId);

// 4655: ürünü sevkiyatta tamamlanmamış emirler (biten emir de); Üretim emri işleri açık emirlere ekler.
export const sevkiTamamlanmamisUrunEmirleri = (db: Db): Promise<number[]> => sorgu.sevkiTamamlanmamisUrunEmirleri(db);

export type EmirSevki = Omit<sorgu.EmirSevkiSatiri, 'uretimEmriId'> & { firmaAdi: string | null };

// İleri izlenebilirlik (E-12): lot -> emir (stok) -> sevk -> müşteri. Emrin ürününü taşıyan iptal edilmemiş işler; müşteri işin bırakış
// noktasının firmasıdır, firmanın depodan aldığı üründe (isId null, 4720) siparişin müşterisidir. Sevke hiç çıkmamış emir haritada yoktur.
export async function emirlerinSevkleri(db: Db, emirIdleri: readonly number[]): Promise<Map<number, EmirSevki[]>> {
  if (emirIdleri.length === 0) return new Map();
  const okunan = await sorgu.emirlerinSevkleri(db, emirIdleri);
  const musteriler = await emirSiparisleri(db, okunan.flatMap((s) => (s.isId === null && s.firmaId === null ? [s.uretimEmriId] : [])));
  const satirlar = okunan.map((s) => (s.isId === null && s.firmaId === null ? { ...s, firmaId: musteriler.get(s.uretimEmriId)?.firmaId ?? null } : s));
  const adlar = await firmaAdlari(db, satirlar.flatMap((s) => (s.firmaId === null ? [] : [s.firmaId])));
  const sonuc = new Map<number, EmirSevki[]>();
  for (const { uretimEmriId, ...s } of satirlar) {
    const liste = sonuc.get(uretimEmriId) ?? [];
    liste.push({ ...s, firmaAdi: s.firmaId === null ? null : adlar.get(s.firmaId) ?? null });
    sonuc.set(uretimEmriId, liste);
  }
  return sonuc;
}

// Fasona giden işin teslimi (kart #1310): stok parçayı firmanın Yolda konumundan fason konumuna taşır.
export { fasonSevkiDinle } from './sevk-olaylari.ts';
export type { FasonSevkiDinleyicisi, FasonSevkiOlayi } from './sevk-olaylari.ts';

// Biten emrin ürününü taşıyan işin durum değişimi (E-12): stok çıkışı ve ileri izlenebilirlik buna bağlanır.
export { urunSevkiDinle } from './sevk-olaylari.ts';
export type { SevkIsDurumu, UrunSevkiDinleyicisi, UrunSevkiOlayi, UrunSevkSatiri } from './sevk-olaylari.ts';

// uretim-emirleri ve satın alma sevkiyatı ithal edemez; bağı sunucu/kablolama.ts kurar. Olay komutla aynı işlemde gelir; sevkiyatın reddi
// komutu da geri alır.
export { alimYansit, emirBittiYansit, fasonHareketiYansit, fasonTamamlandiYansit, fasonGidisiDuzeltildiYansit } from './servis.ts';
// 4389: dağıtılan emrin serbest bırakılmış ürün kalemi partilere geçer.
export { emirDagitildiYansit } from './dagitim.ts';
// 2133-1 b ve 2133-4 a: firma kaydedilince firmanın, fabrika ayarı değişince fabrikanın noktası açılır ya da eşitlenir; bağ sunucu/kablolama.ts'te.
export { ayarDegistiYansit, firmaDegistiYansit } from './servis.ts';

// Kalemin müşterisi: kalemin ya da varış noktasının firması, ikisi de yoksa emrin siparişindeki müşteri (araca konmamış sevkin varış
// noktası yoktur). Müşteri sipariş no emrin siparişinden gelir. Bilinmeyen null kalır.
async function musterisiyle<T extends { firmaId: number | null; uretimEmriId: number | null }>(db: Db, okunan: readonly T[]): Promise<(T & { firmaAdi: string | null; musteriSiparisNo: string | null })[]> {
  const siparisler = await emirSiparisleri(db, okunan.flatMap((s) => (s.uretimEmriId === null ? [] : [s.uretimEmriId])));
  const satirlar = okunan.map((s) => {
    const siparis = s.uretimEmriId === null ? undefined : siparisler.get(s.uretimEmriId);
    return { ...s, firmaId: s.firmaId ?? siparis?.firmaId ?? null, musteriSiparisNo: siparis?.musteriSiparisNo ?? null };
  });
  const adlar = await firmaAdlari(db, [...new Set(satirlar.flatMap((s) => (s.firmaId === null ? [] : [s.firmaId])))]);
  return satirlar.map((s) => ({ ...s, firmaAdi: s.firmaId === null ? null : adlar.get(s.firmaId) ?? null }));
}
// Koli etiketi (kart 1525, Etiket Merkezi okur): müşteriye giden kalemin işi, belge no, tarih ve firması; kimlik sırası korunmaz.
export type KoliKalemi = sorgu.KoliKalemiSatiri & { firmaAdi: string | null; musteriSiparisNo: string | null };
export async function koliKalemleri(db: Db, kalemIdler: readonly number[]): Promise<KoliKalemi[]> {
  return kalemIdler.length === 0 ? [] : musterisiyle(db, await sorgu.koliKalemleri(db, kalemIdler));
}

// 5353: Etiket Merkezi'nin koli listesi. Emir ve malzeme adı sahiplerinden okunur, burada yalnız kimlikleri vardır.
export type EtiketKolisi = Awaited<ReturnType<typeof sorgu.etiketKolileri>>[number] & { firmaAdi: string | null };
export const etiketKolileri = async (db: Db): Promise<EtiketKolisi[]> => musterisiyle(db, await sorgu.etiketKolileri(db));

// Satış faturası sevke bağlanırken (260 a, Finans): iş yoksa null; firma ve sipariş bilinmiyorsa null.
export { sevkIsiOzeti } from './servis.ts';
export type { SevkIsiOzeti } from './servis.ts';
export { cikanAdetCozucusuKaydet } from './servis.ts';
// 5681: sevk formundaki lotlar (stok; kablolama.ts).
export { partiLotuCozucusuKaydet, sevkLotuCozucusuKaydet } from './sevk-formu.ts';
// 4720: firmanın depodan aldığı kalem için aynı özet; kalemi kilitler.
export { firmaSevkiOzeti } from './servis.ts';
// 4935: çıkışı geri alınan işle aynı irsaliyedeki işin faturası (stok uyarısı).
export { ortakIrsaliyeUyarisi } from './servis.ts';

// Satış faturasına sevk seçimi (302 a, Finans): siparişin emirlerini taşıyan işler ve firmanın aldıkları; iptal edilenler `iptal: true` ile döner.
export { siparisinSevkleri } from './servis.ts';
// 4929: aynı okuma, satış satırları kilitlenerek (sipariş iptali).
export { siparisinSevkleriniKilitle } from './servis.ts';
// 4895: satış satırlarının sevke alınmış kalemleri (depodan çıkmış ve çıkmamış); yeni sipariş adedi bununla karşılaştırılır.
export { satirlarinSayilanSevkleri } from './fazla-sevk.ts';
// 3429-3 F4: emirsiz satış kalemi (sipariş kaynağı): sipariş değişince işe girmemiş kalem kaldırılır; işe girmiş kalem siparişte kilitlidir.
export { sevkeBagliSiparisSatirlari, siparisDegistiYansit } from './servis.ts';
export type { SiparisSevki } from './servis.ts';

// Depo son çıkışı ve kabulü (960, 962 a): stok listeyi okur, komutunu kendi işlemiyle aynı transaction'da yazar.
// 4819: çıkış satış satırını kalemden önce kilitler (kilit sırası: emir, satış satırı, kalem, stok).
export { kalemlerinSatirlariniKilitle, satisSatirlariniKilitle } from './fazla-sevk.ts';
export { alimKabulDenetimi, alimKabulleriniOku, satirlarinKabulleri } from './tum-isler.ts';
export { depoBekleyenleri, depoCikisiniGeriAl, depoCikisiYaz, depoKabuluYaz, depoKalemiAl, hareketsizFasonAdimi, siparisKalemininMalzemesi, urunKalemininEmri } from './tum-isler.ts';
// 4726: emir bitmeden çıkıp bütün adediyle yazılmış eski ürün kalemleri (stok, Eski kayıtlar) okunur ve çıkan adede indirilir.
export { cikmisKalemleriDuzelt, cikmisUrunKalemleri, urunKalemleriniKilitle } from './tum-isler.ts';
export type { EmirUrunKalemi } from './sorgular.ts';
export { kalanSevk } from './kurallar.ts';
// 4746: biten ürünün bırakılacak kalemleri (anahtar Tüm işler serbest bırakma komutunundur).
export { sevkKalemiGonderenleri, urunSevkBekleyenleri, type UrunSevkBekleyeni } from './tum-isler.ts';
// 4699: fasona gidecek, giden ve firmadaki adet (Depo işleri ve Üretim emri işleri).
export { fasonGidisDurumlari, type FasonGidisDurumu } from './tum-isler.ts';
// 4708: siparişin fason sekmesi (kablolama); yazılmış gidişlerin depoda bekleyen adedi ve belge numarası.
export { fasonGidisCikislari, geriAlinanGidisAdedi, type FasonGidisCikisi } from './tum-isler.ts';
// Mal kabul düzeltmesi (B-4, 1405 a): düzeltilen satırların kabulü kalemden düşer; stok kendi işlemiyle aynı transaction'da çağırır.
export { depoKabulunuGeriAl } from './tum-isler.ts';
export type { DepoKalemi } from './tum-isler.ts';
// 5416: depodan gönderimin sevkiyat yarısı; stok kendi işleminde, stok yazısından önce çağırır.
export type { Yazan as SevkYazan } from './tum-isler.ts';
export { etkinMaddeler as kontrolListesiMaddeleri } from './sorgular/kontrol-listesi/sorgular.ts';
export { cikisAraciniYaz, getirenAraciDenetle, gonderimBilgisi, gonderimiHazirla, gonderimIsiniKilitle, type GonderimHedefi, type GonderimIstegi } from './depo-gonderimi.ts';
export { almaIsleriniKapat, almaIsleriniKilitle, type AlmaKilidi, type AlmaSuzgeci } from './alma-isi.ts';
export { araciHazirla, araclaKilitle, araclaYukleriHazirla, type AraclaIstegi } from './aracla-gonderim.ts';
// 5416: mal kabul belgesindeki aracın adı ve plakası.
export const aracKunyesi = async (db: Db, id: number): Promise<{ id: number; ad: string; plaka: string | null } | null> => {
  const a = await sorgu.aracGetir(db, id);
  return a === null ? null : { id: a.id, ad: a.ad, plaka: a.plaka };
};
export { haritaKaynagi } from './harita-kaynagi.ts';
export type { HaritaKaynagi } from './servis.ts';
export { fazlaSevkIletisi } from './kurallar.ts';

// 4731: üretim emri olmayan fason gönderimi; kayıt sevkiyatta, stok hareketi ve komutları stoktadır.
export {
  emirsizDonusAdaylari, emirsizDonusuAl, emirsizDonusuDus, emirsizDonusVarMi, emirsizFasonAc, emirsizFasonKalani, emirsizHurdaKaydiYaz, emirsizHurdayiGeriAl,
  emirsizKabulKalemleri, emirsizKabulKaydiYaz, siparisKarsiligiCozucusuKaydet, bekleyenEmirsizDonusler, gonderimleKapsanan,
} from './emirsiz-fason.ts';
export type { BekleyenEmirsizDonus, EmirsizDonus } from './emirsiz-fason.ts';
export { alimdanKalan, emirsizDonusSec, FASONDA_KAYITLI_GONDERIM } from './kurallar.ts';

// Satın almanın teslim yöntemi kalemin taşımasını yazar (959 b): yer 'satin-alma', son yazan izi kalır.
export { tasimaDegistir } from './tum-isler.ts';

// Onaylı kapanış (1075 a): 'sevkiyat' maddesinin çözücüsü (sözleşmedeki KapanisMaddeBilgisi); Üretim Emirleri'ne kaydı
// `sunucu/kablolama.ts` yapar. Tanınmayan ya da bitmemiş emirde null.
export { kapanisSevkiyatDurumlari, kapanisSevkiyatDurumu } from './servis.ts';

// Adres araması (2106 a): lot numarasından emre çözücü; stoktaki karşılığını `sunucu/kablolama.ts` bağlar.
export { lotEmriCozucusuKaydet } from './servis.ts';
export type { LotEmriCozucusu } from './servis.ts';

// Takvim (891): günü aralıktaki sevkiyat işleri; yetkiyi çağıran denetler (sevkiyat.oku).
export { takvimKayitlari } from './servis.ts';

// Ctrl K tek arama ucunun sevkiyat kaynağı (1233 sözleşmesi, 1239): emir no ile sevk kalemleri, irsaliye no ile sevk işi.
export const kayitAramaKaynaklari: readonly KayitAramaKaynagi<Db>[] = [sevkAramaKaynagi];
export { malzemeKartiIzleri } from './sorgular.ts';

// 3345 a: Logo satış irsaliyesinin CORE karşılığı; belge numarası -> sevk işi. Boş dizide sorgu atılmaz.
export async function belgeNoluSevkIsleri(db: Db, belgeNolar: readonly string[]): Promise<Map<string, { id: number; tarih: string }>> {
  if (belgeNolar.length === 0) return new Map();
  return new Map((await sorgu.belgeNoluIsler(db, belgeNolar)).map(({ belgeNo, ...x }) => [belgeNo, x]));
}
// 4324 D1: satış satırlarının (emirsiz kalem) ve emirlerin (ürün) depo çıkışları; teslim performansı fiili sevk gününü buradan okur.
export const siparisDepoCikislari = (db: Db, satisSatirIdleri: readonly number[], emirIdleri: readonly number[]): Promise<sorgu.DepoCikisiSatiri[]> =>
  sorgu.depoCikislari(db, satisSatirIdleri, emirIdleri);

// 4892: yapılmış sevkin müşterisi, irsaliyesi ve siparişi (stok müşteri iadesini geldiği sevke bağlar).
export { type SevkIzi, type SevkIziIstegi, sevkIzleri } from './sevk-izi.ts';

// 4707: fabrikanın haritadaki yeri; stok, dışarıda işi olan firmalarla birlikte döner.
export { fabrikaKonumu } from './servis.ts';
// 4827: satış satırının siparişten fazla sevke alınan özeti (sipariş akışı) ve fazlası olan siparişler (sipariş listesinin süzgeci, kablolama).
export { fazlaliSiparisler, satisFazlaOzetleri } from './fazla.ts';
// 5276: İdari İşler'deki aracın onaylı ve bitmemiş seferi olan günleri (iki uç dahil, bugünden önce değil); firma, şoför ve iş dışarı çıkmaz.
export const idariAracinSevkiyatGunleri = (db: Db, idariAracId: number, baslangic: string, bitis: string): Promise<string[]> =>
  sorgu.idariAracinOnayliGunleri(db, idariAracId, baslangic, bitis);
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';
