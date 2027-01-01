import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { hareketlerSorgusu } from '#paylasilan/sozlesme/stok.ts';
import type { KapanisMaddeBilgisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type {
  Hareket,
  KaliteDurumu,
  MalzemeIstegiAcGirdisi,
  MalzemeIstegiDurumu,
  RefakatPartisi,
} from '#paylasilan/sozlesme/stok.ts';
import { calisilanLotEngeli, hurdaLotuMu, karantinaLotuMu } from './uretim-lotu-kurallar.ts';
import {
  type StokDurumu,
  binde,
  bindenMetin,
  planaSayilirMi,
  revizyonUyusmuyor,
  statuKirilimi,
  stokDurumu,
  stoklanirMi,
  FASON_ICIN_TASINDI,
} from './kurallar.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import {
  type KartDagilimi,
  emirlerinBirlesmisKollari,
  emirlerinKatildigi,
  isEmriOzeti,
  isEmriPlanBilgileri,
  refakatKartiSayimlari,
} from '../uretim-emirleri/disari.ts';
import { sayimdanSonraHurdayiDus } from './servis/hurda-takasi.ts';
import { donenAyrilansiz, fazlayiKabuldenDus, gelenAyrilaniniIndir, reworkHurdalariniYerlestir } from './servis/rework-hurdasi.ts';
import * as servis from './servis.ts';
import { kollarinLotlari } from './servis/kol-emri.ts';
import * as sorgular from './sorgular.ts';
import { uretimGirdiKaynaklariToplu } from './servis/girdi-kaynaklari.ts';
import * as malzemeFisi from './malzeme-fisi.ts';
import * as devreyeFisi from './devreye-fisi.ts';
import * as kapanis from './kapanis.ts';
import * as etiket from './sorgular/etiket/sorgular.ts';
import * as akis from './uretim-akisi.ts';
import { uretimLotuKunyesi, type UretimLotuKunyesi } from './servis/uretim-lotu.ts';
import { malzemelerinAyrilanlari, type EtiketAyrilani } from './servis/etiket-baglari.ts';
import { akistan, yururluktekiRevizyonlar } from './servis/ortak.ts';
import { partiPaylariniAyir } from './servis/bolunen-lot.ts';
import { ailedeEksileriKapat, kardesEksisiniKapat } from './servis/kardes-kapanisi.ts';
import { partilerinKirmizisiniGeriKoy } from './servis/parti-kirmizisi.ts';
import { hurdalariYenidenYaz } from './servis/hurda-yansimasi.ts';
import { cozumKapsamiKaydet, cozumKapsaminda, type CozumKapsami, emirOzetiniTazele } from './servis/adim-okumasi.ts';

// Malzeme başına stok: toplam, kullanılabilir (raf, kabul, depo zemini) ve üretim çıkış alanında bekleyen. Miktarlar numeric metin.
// Stoğu olmayan malzeme haritada yoktur (sıfır uydurulmaz).
export async function stokMiktarlari(db: Db, malzemeIdler: number[]): Promise<Map<number, { toplam: string; kullanilabilir: string; uretimde: string }>> {
  if (malzemeIdler.length === 0) return new Map();
  const satirlar = await sorgular.stokMiktarlari(db, [...new Set(malzemeIdler)]);
  return new Map(satirlar.map(({ malzemeId, ...m }) => [malzemeId, m]));
}
// Bütün konumlardaki toplamı sıfırdan büyük malzemeler; listeyi "stoğu olan önce" sıralayan ekranlar için.
export const stoguOlanMalzemeler = (db: Db): Promise<number[]> => sorgular.stoguOlanMalzemeler(db);

// 3201: Logo ambarıyla eşli depolarda malzemenin miktarı (malzeme kartının "Logo'da" bölümü karşılaştırır); yetki denetlemez.
export type { LogoEsliDepoMiktari } from './sorgular.ts';
export const logoEsliDepoMiktarlari = (db: Db, malzemeId: number) => sorgular.logoEsliDepoMiktarlari(db, malzemeId);

// Stok değeri kırılımı (228 a): malzeme ve değer grubu başına bakiye toplamı (numeric metin). Gruplar kullanilabilir (raf, kabul,
// zemin; statüsüz; serbest ya da şartlı, stokMiktarlari.kullanilabilir ile aynı), kalite (karantina, red, karar bekliyor), hurda, fason,
// yolda (sevkiyat dahil) ve diger (üretimde, ara alan, statülü yarı ürün). Fiyatı çağıran uygular; yetki denetlemez.
export type { DegerGrubu } from './kurallar.ts';
// malzemeIdler verilirse yalnız o kartların satırları döner (tek kartı soran ekran bütün stoğu okumasın).
// 5459: malzeme kartının sahibi değişmeden önce malzemeler sorar (bağ kablolamada).
import { sayimMaliUyarisi } from './servis/musteri-mali.ts';
export { kartSahibiEngeli, musterisiDegisirken } from './servis/musteri-mali.ts';
export { kartinLotlarinaSahipYaz } from './sorgular.ts';
const maliyla = (sonuc: { uyari: string | null }, mal: string | null): { uyari: string | null } => (mal === null ? sonuc : { uyari: [sonuc.uyari, mal].filter(Boolean).join(' ') });
// Değerlenen miktar: müşterinin lotları yok (5459).
export const bizimDegerGruplari = async (db: Db) => (await sorgular.degerlenecekToplamlar(db)).filter((x) => !x.sahipli);
export const degerGrubuToplamlari = (db: Db, malzemeIdler: readonly number[] | null = null) => sorgular.degerGrubuMalzemeToplamlari(db, malzemeIdler);
// 2623 a, 2594 b: finansın genel gider çözücüsü (stokCikisiCozucusu). Ayın emre bağlı olmayan genel kullanım çıkışları (diğer, numune,
// emirsiz fire) ve sayım eksikleri (2709 c) x çıkış anındaki son alış fiyatı, TL kuruşlu; çıkış yoksa 0. 2710 b: son alışı bilinmeyen
// çıkış tutara girmez, `eksik` listesinde bildirilir (finans 2714 imzası).
export const emirsizCikisTutari = (db: Db, ay: string): Promise<{ tutar: number; eksik: string[] }> => servis.emirsizCikisTutari(db, ay);
// Kalite Merkezi (229 a): lot numarası ya da üretim emriyle parti kimlikleri; ve partinin bütün bakiyesini hedef kaliteye geçiren karar
// (yoldaki teslime ayrılan miktar hariç; değişen satırlar döner). Çağıranın transaction'ında yürür; yetkiyi çağıran korur.
export const partileriBul = (db: Db, a: { lotNo?: string; uretimEmriId?: number }) => sorgular.partileriBul(db, a);
// 5504: lottan doğmuş ve lotun geldiği üretim lotları. Salt okur.
export { lotlarinGeldigi, lottanDoganlar } from './servis/lot-soyu.ts';
// 5838: reddedilen lottan yapılmış ürün, işi ve lotlarıyla; taşınmadan sayıldığı için lotta duruyor görünen parça. Salt okur.
export { type LottanYapilanlar, lottanYapilanlar, type YapilanUrun } from './servis/lottan-yapilan.ts';
// Müşteriye giden belgenin lotları: karar bekleyen, hurda ya da red lotu girmez; kabul edilen hatalı lotu girer. Yetkiyi çağıran korur.
export const emirlerinGecerliLotlari = async (db: Db, emirIdler: readonly number[]): Promise<string[]> =>
  (await sorgular.emirPartiLotlari(db, emirIdler)).filter((l) => calisilanLotEngeli(l.lotNo, l.kaliteKarari) === null).map((l) => l.lotNo);
// Sevkiyat adres araması (2106 a): lot numarasının üretim emri (büyük küçük harf duyarsız); lot yoksa ya da emre bağlı değilse null.
// Bağı `sunucu/kablolama.ts` kurar; yetkiyi çağıran korur.
export const lotunEmri = async (db: Db, lotNo: string): Promise<number | null> => (await sorgular.lotNoylaParti(db, lotNo))?.uretimEmriId ?? null;
// Satır verilirse (320 a) yalnız o bakiyeler çevrilir; `enCok` verilirse (KM-11 a) bakiyeler sırayla o toplama kadar; `karantinadanBirak` sonucunun `hedefKonumId`, `statuId`, `kaliteDurumu`, `miktar` alanları verilir.
// araAdim: aynı parçanın kalitesi hemen ardından yine değişir; istasyondaki eksi onunla kapatılmaz.
export const partiKaliteDurumuYap = (db: Db, kisiId: number, { araAdim, ...g }: Parameters<typeof servis.partiKaliteDurumuYap>[2] & { araAdim?: boolean }) =>
  servis.kaliteAkisinda(db, kisiId, async () => {
    // Lota verilen karar da, parçasını beklerken almış üst işe geçer (5834).
    const isi = g.hedef === 'karar_bekliyor' ? null : await servis.partininIsi(db, g.partiId), ust = isi === null ? null : await servis.ustIsiHazirla(db, isi);
    const sonuc = await servis.partiKaliteDurumuYap(db, kisiId, g);
    if (ust !== null && sonuc.some((x) => x.kaynak === 'karar_bekliyor' && x.statuId === null)) servis.kapanisUyarisiEkle(db, await ust.isle(kisiId));
    return sonuc;
  }, { araAdim });
// Denetim #15: karantinadaki partiyi serbest bırakma yalnız Kalite Merkezi'nin kararıyla; yetkiyi çağıran korur.
// KM-11 a (kart 1848): NCR'nin parça nosu partinin malzemesiyle eşlenir; yetki denetlemez.
export const partilerinMalzemeleri = (db: Db, partiIdler: readonly number[]): Promise<Map<number, number>> => servis.partilerinMalzemeleri(db, partiIdler);
export const karantinadanBirak = (db: Db, kisiId: number, g: Parameters<typeof servis.karantinadanBirak>[2]) => servis.kaliteAkisinda(db, kisiId, () => servis.karantinadanBirak(db, kisiId, g));
// 5383: lotların kırmızı parçası, nereden geldiğiyle (hangi uygunsuzluk aldı, öncesinde neydi, yoksa hangi karar); kapanan uygunsuzluğun bırakabileceği
// payların döneceği hâl; o hâle çevrilmesi. İlk ikisi salt okur. Dönen hareketleri Kalite Merkezi karantina defterine yazar; yetkiyi çağıran korur.
export type { BirakilacakPay, BirakmaPayi, LotunRedi } from './servis.ts';
export type { RedPayi } from './red-paylari-kurallar.ts';
// 5385: yazılmış son stok hareketi; kırmızı sayılan parçanın sonradan çıkıp çıkmadığı bununla bilinir. Salt okur.
export const sonStokHareketi = (db: Db): Promise<number> => servis.sonStokHareketi(db);
export const lotlarinRedPaylari = (db: Db, partiIdler: readonly number[]): Promise<Map<number, servis.LotunRedi>> => servis.lotlarinRedPaylari(db, partiIdler);
// 5398: lotların kırmızı parçasından yapılmış ya da onu almış lotlar.
export { birakilanUrunuAyir, kirmizidanYapilanLotlar, urunuBekleyenIsler } from './servis/kirmizi-soyu.ts';
export const birakilacakHaller = (...g: Parameters<typeof servis.birakilacakHaller>): ReturnType<typeof servis.birakilacakHaller> => servis.birakilacakHaller(...g);
// 5754: kabulle kapanan eksinin şartı yazılamayan ürünü; karar bütün yazmalarından sonra bir kez okunur.
export const kapanisUyarilariAl = (db: Db): string[] => servis.kapanisUyarilariAl(db);
const uyariyla = (db: Db, uyari: string | null): string | null => [uyari, ...kapanisUyarilariAl(db)].filter((u) => u !== null).join(' ') || null;
export const uygunsuzluktanBirak = (...g: Parameters<typeof servis.uygunsuzluktanBirak>): ReturnType<typeof servis.uygunsuzluktanBirak> =>
  akistan(g[0], 'kalite', () => servis.uygunsuzluktanBirak(...g));
// 5399: defterdeki hareketlerinden uygunsuzluğun kendi ayırdığı (kapanışta bırakılan eksi); lotlarda ayrılmadan kalan; yazılışı farklı aynı lot no.
// 5629: bu işlemde kırmızıya alınıp üst işin yanında duran ürün, kişiye söylenecek cümleyle.
export const ustIstekiKirmizilar = (db: Db): Promise<string[]> => servis.ustIstekiKirmizilar(db);
export const uygunsuzlukAyirmalari = (db: Db, hareketIdler: readonly number[]): Promise<servis.UygunsuzlukAyirmasi[]> => servis.uygunsuzlukAyirmalari(db, hareketIdler);
export const kirmizisiDuranLotlar = async (db: Db, partiIdler: readonly number[]): Promise<number[]> => [...new Set((await sorgular.partilerinRedBakiyeleri(db, partiIdler)).map((b) => b.partiId))];
export const lotlardaKalan = (db: Db, partiIdler: readonly number[]): Promise<servis.LottaKalan[]> => servis.lotlardaKalan(db, partiIdler);
// 5385: uygunsuzluğun etkileyebileceği satırlar; lotlar önce uygunsuzlukLotlariniKilitle ile kilitlenir.
export type { UygunsuzlukAdayi } from './servis.ts';
export const karariBekleyenHataliLotlar = (db: Db, partiIdler: readonly number[]): Promise<ReadonlySet<number>> => servis.karariBekleyenHataliLotlar(db, partiIdler);
export const uygunsuzlukAdaylari = (db: Db, partiIdler: readonly number[]): Promise<servis.UygunsuzlukAdayi[]> => servis.uygunsuzlukAdaylari(db, partiIdler);
// Emirlerin hammadde lotunda duran işlenmiş parçaları, emrin payı kadar; lotlardaki parçayı işleyen emirler.
export type { UretimdekiAday } from './servis.ts';
export const uretimdekiAdaylar = (db: Db, emirIdler: readonly number[]): Promise<servis.UretimdekiAday[]> => servis.uretimdekiAdaylar(db, emirIdler);
export const lotlardanIsleyenEmirler = (db: Db, partiIdler: readonly number[]): Promise<number[]> => sorgular.lotlardanIsleyenEmirler(db, partiIdler);
export const benzerLotNo = async (db: Db, lotNo: string): Promise<string | null> => (await sorgular.lotNoylaParti(db, lotNo))?.lotNo ?? null;
// Uygunsuzluğun açılışı ve kapanışı lotları okumadan önce emirleriyle birlikte kilitler; uretimEmriId: açılışın hareketine yazılacak emir.
export const uygunsuzlukLotlariniKilitle = (db: Db, partiIdler: readonly number[], ekEmirler: readonly number[] = []): Promise<void> =>
  servis.uygunsuzlukLotlariniKilitle(db, partiIdler, ekEmirler);
// Lotların giriş kontrolü (GKK) isteyen mal kabul satırları.
export const lotlarinGkkSatirlari = (db: Db, partiIdler: readonly number[]): Promise<{ partiId: number; satirId: number }[]> => sorgular.lotlarinGkkSatirlari(db, partiIdler);
// 1246 giriş kontrolü: karantinada karar bekleyen satın alma lotları (kimlik verilirse o satırlar) ve kararın stok yansıması (kabul ve
// şartlı kabul mal kabul alanına, hatalı karantinada red, kalitenin reddi tedarikçiye iade; 1252, 1253 a). Çağıranın transaction'ında
// yürür; yetkiyi çağıran korur.
export const girisKontroluSatirlari = (db: Db, idler: readonly number[] | null) => servis.girisKontroluSatirlari(db, idler);
export type { GirisKontroluSatiri, GirisKontroluSonucu } from './servis.ts';
// 5472: reddedilip kabulü kalkmış ve yeniden girilmiş satırların (kimliği) önceki kabul bilgisi; öbür satır haritada yoktur.
export { yenidenGirisMetinleri } from './servis/yeniden-giris.ts';
// 4892: müşteri iadesinin müşterisi, nedeni ve geldiği sevk (giriş kontrolü gösterir); kabul ve düzeltme olayını Kalite Merkezi dinler.
export const iadeSatirlari = (db: Db, satirIdler: readonly number[]) => servis.iadeSatirlari(db, satirIdler);
// 5818: verilen kartların müşteri iadeleri, geldikleri sevkin sipariş kalemiyle; yetkiyi çağıran korur.
export { siparisIadeleri } from './servis/iade-siparisi.ts';
export const musteriIadesiDinle = (d: servis.MusteriIadesiDinleyicisi | null): void => servis.musteriIadesiDinleyicisiKaydet(d);
export const partilerinIadeSatirlari = (db: Db, partiIdler: readonly number[]) => servis.partilerinIadeSatirlari(db, partiIdler);
// Kararı bitmemiş iade lotları; karantinadan elle çıkış onları almaz.
export const iadeKarariBekleyenCozucusu = (c: servis.IadeKarariBekleyenCozucusu | null): void => servis.iadeKarariBekleyenCozucusuKaydet(c);
// Müşterinin açık şikâyetleri ve iadenin bağlandığı şikâyet Kalite Merkezi'ndendir.
export const acikSikayetCozucusu = (c: servis.AcikSikayetCozucusu | null): void => servis.acikSikayetCozucusuKaydet(c);
export const iadeSikayetBagiCozucusu = (c: servis.IadeSikayetBagiCozucusu | null): void => servis.iadeSikayetBagiCozucusuKaydet(c);
export type { IadeSatiri, IadeUygunsuzlugu, MusteriIadesiOlayi } from './servis.ts';
// 4890: satın alınıp gelmiş, girişte kalite kararı bekleyen miktar (kart -> numeric metin); bekleyeni olmayan kart haritada yoktur. İade
// gelişi satın alınan mal değildir, sayılmaz. Yetkiyi çağıran korur.
export { girisKontroluBekleyenleri } from './servis/disaridaki.ts';
// 4686: kontrol satırının mal kabul belgesi ve kontrol satırları; belge kilitlenir (belge, sonra lot). Yetkiyi çağıran korur.
export { gkkBelgesi } from './servis/gkk-bildirimi.ts';
// 3809: fason dönüşünün GKK'sı (karantinada karar bekleyen, fason adımı başına) ve Kalite Merkezi'nin adet kararı (serbest ve şartlı
// mal kabul alanına, red karantinada red). Çağıranın transaction'ında yürür; yetkiyi çağıran korur.
export const fasonGkkSatirlari = (db: Db, a: Parameters<typeof servis.fasonGkkSatirlari>[1] = {}) => servis.fasonGkkSatirlari(db, a);
export const fasonGkkDurumu = (db: Db, isEmriId: number) => servis.fasonGkkDurumu(db, isEmriId);
// 4825: uygunsuzluk fasondan dönmüş partiye dokununca hesabı açık fason adımları (kilit sırası için önceden okunur) ve hesabın yeniden okunması.
export const partilerinFasonAdimlari = (db: Db, partiIdler: readonly number[]): Promise<number[]> => servis.partilerinFasonAdimlari(db, partiIdler);
export const fasonAcikKaldi = servis.fasonAcikKaldi;
export const fasonDonusunuIsle = (db: Db, kisiId: number, isEmriId: number): Promise<string | null> => servis.fasonDonusunuIsle(db, kisiId, isEmriId);
export const fasonGidisiDuzeltilinceBitir = (db: Db, olay: Parameters<typeof servis.fasonGidisiDuzeltilinceBitir>[1]): Promise<void> =>
  akistan(db, 'fason', () => servis.fasonGidisiDuzeltilinceBitir(db, olay));
export const fasonGkkOzeti = (db: Db, isEmriId: number) => servis.fasonGkkOzeti(db, isEmriId);
export type { FasonGkkSatiri, FasonGkkSonucu } from './servis.ts';
export const fasonGkkKararHareketleri = (db: Db, a: { baslangic: string; bitis: string; sinir: number }) => servis.fasonGkkKararHareketleri(db, a);
export const fasonGkkKarari = (db: Db, kisiId: number, g: Parameters<typeof servis.fasonGkkKarari>[2]) =>
  cozumKapsaminda(db, () => servis.kaliteAkisinda(db, kisiId, async () => {
    const isi = await isEmriOzeti(db, g.isEmriId), ust = isi === null ? null : await servis.ustIsiHazirla(db, isi.uretimEmriId), sonuc = await servis.fasonGkkKarari(db, kisiId, g);
    if (ust !== null) servis.kapanisUyarisiEkle(db, await ust.isle(kisiId));
    return sonuc;
  }));
export const girisKontroluUygula = (db: Db, kisiId: number, g: Parameters<typeof servis.girisKontroluUygula>[2]) => servis.kaliteAkisinda(db, kisiId, () => servis.girisKontroluUygula(db, kisiId, g));
// Kalite Merkezi'nin serbest bırakma seçimi için konumlar ve karantina defterindeki hareketten partiye geçiş.
export const karantinaDisiKonumlar = (db: Db) => sorgular.karantinaDisiKonumlar(db);
export const hareketPartileri = (db: Db, hareketIdler: readonly number[]): Promise<Map<number, number>> => sorgular.hareketPartileri(db, hareketIdler);
// Etiket Merkezi: partinin ya da mal kabul belgesinin lot etiketleri (LotEtiketleriCevabi.etiketler biçimi); olmayan kayıt boş dizi.
export type { LotEtiketi } from '#paylasilan/sozlesme/stok.ts';
export const etiketteMusteriMali = (db: Db, okuyan: Kullanici | null, satirlar: readonly { partiId: number; malzemeId: number }[]) => servis.etiketteMusteriMali(db, okuyan, satirlar);
export const lotEtiketleri = (db: Db, a: { partiId: number } | { malKabulId: number }) => servis.lotEtiketleri(db, a);
// Kalite durum etiketi (kart 1525, Etiket Merkezi okur): kimlik bakiye satırıdır; durum satırdan okunur, elle seçilmez (1286 a).
export type { KaliteEtiketi } from './servis.ts';
export const kaliteEtiketleri = (db: Db, bakiyeIdler: readonly number[]) => servis.kaliteEtiketleri(db, bakiyeIdler);
// Malzeme etiketi (3124 a, Etiket Merkezi okur): bakiye başına satır (lot, konum, kalite durumu, ilk mal kabul); fiyat taşımaz. Yetkiyi çağıran korur.
export type { MalzemeEtiketi } from './servis.ts';
export const malzemeEtiketleri = (db: Db, a: { partiId: number } | { malKabulId: number } | { bakiyeIdler: readonly number[] }) => servis.malzemeEtiketleri(db, a);
// Etiket Merkezi'nin bekleyen listesi (2223-1 a): aralıktaki mal kabuller ve kalite durumunu değiştiren hareketler.
export type { EtiketKaliteDegisimi, EtiketMalKabulu } from './sorgular/etiket/sorgular.ts';
export const etiketMalKabulleri = (db: Db, baslangic: string) => etiket.etiketMalKabulleri(db, baslangic);
export const etiketKaliteDegisimleri = (db: Db, baslangic: string) => etiket.etiketKaliteDegisimleri(db, baslangic);
// 5678: karar yazan işlemin içinde okunur; kararın değiştirdiği satırlar. Yetkiyi çağıran korur.
export const islemdeKalitesiDegisenler = (db: Db) => etiket.islemdeKalitesiDegisenler(db);
export const kararHareketlerininSatirlari = (db: Db, hareketIdler: readonly number[]) => etiket.kararHareketlerininSatirlari(db, hareketIdler);
export const reddiBozulanKayitlar = (db: Db, kayitIdler: readonly number[]) => etiket.reddiBozulanKayitlar(db, kayitIdler);
export const etiketRefakatVerilisleri = (db: Db, baslangic: string) => etiket.etiketRefakatVerilisleri(db, baslangic);
// 4871: Etiket Merkezi'nin arama kutusu; numarası metne uyan ya da verilen emirlerin etiketi basılabilen kayıtları. Yetkiyi çağıran korur.
export type { EtiketAdayi } from './sorgular/etiket/sorgular.ts';
export { etiketAdaylari, partininKarti } from './sorgular/etiket/sorgular.ts';
// 5353: Etiket Merkezi'nin seçerek basma listeleri: yerler, istasyon yerleri, depoda duran lotlar. Yetkiyi çağıran korur.
export {
  etiketIstasyonYerleri, etiketLotlari, etiketLotMalzemeleri, etiketUretimLotlari, etiketUretimLotuKaynaklari, etiketUretimLotuYerleri, etiketYerleri,
} from './sorgular/etiket/sorgular.ts';
// İstasyonun stok konumu (kimlik ve basılı kod); konumu açılmamış istasyon haritada yoktur. Boş dizide sorgu atılmaz.
export async function istasyonKonumlari(db: Db, istasyonIdler: readonly number[]): Promise<Map<number, { konumId: number; kod: string }>> {
  if (istasyonIdler.length === 0) return new Map();
  return new Map((await sorgular.istasyonKonumlari(db, istasyonIdler)).map((r) => [r.istasyonId, { konumId: r.konumId, kod: r.kod }]));
}
// Üretim emrine sarf olarak çıkan partiler (net: geri alınan düşülür). Parti izi emirden partiye okunur (DEP-25).
export const emrinPartileri = (db: Db, uretimEmriId: number) => sorgular.emrinPartileri(db, uretimEmriId);
// Markalama takip listesi: emirlerin üretim lotları ve net sarfın hammadde lotları. Yetki denetlemez.
type HammaddeLotu = Omit<Awaited<ReturnType<typeof sorgular.emirlerinHammaddeLotlari>>[number], 'emirId'>;
export async function emirlerinTakipLotlari(db: Db, emirIdler: readonly number[]): Promise<Map<number, { uretim: string[]; hammadde: HammaddeLotu[] }>> {
  const m = new Map(emirIdler.map((id) => [id, { uretim: [] as string[], hammadde: [] as HammaddeLotu[] }]));
  for (const x of await sorgular.emirlerinUretimLotNolari(db, emirIdler)) m.get(x.emirId)?.uretim.push(x.lotNo);
  for (const { emirId, ...x } of await sorgular.emirlerinHammaddeLotlari(db, emirIdler)) m.get(emirId)?.hammadde.push(x);
  return m;
}
// Proje maliyeti: emirlere verilmiş net sarf, emir ve malzeme başına (geri alınan düşülür) ve ilk sarf zamanı (ISO; sarf çıkışı yoksa null). Yetki denetlemez.
// 335: Logo'ya gidecek emir başına sarf ve üretimden giriş fişinin satırları (malzeme, stok kodu, birim, net miktar; düzeltme düşülmüş).
// Sarf, emre bağlı üretime sarf ve fire çıkışıdır (elle yollar dahil); hurda, sarfın içindeki fire payıdır (girdi biriminde). Salt okur.
export type { EmirFisSatiri } from './servis.ts';
export const emirMalzemeFisleri = (db: Db, emirIdler: readonly number[]) => servis.emirMalzemeFisleri(db, emirIdler);
export const emirlerinNetSarfi = (db: Db, emirIdler: readonly number[]) => sorgular.emirlerinNetSarfi(db, emirIdler);
// 5010: emre verilen, planlama gözüyle: net sarf ve elle verilenin bölmede geçen payı. Maliyet emirlerinNetSarfi okur.
export const emirlereVerilen = (db: Db, emirIdler: readonly number[]) => servis.emirlereVerilen(db, emirIdler);
// 5023: ihtiyaçtan düşülecek verilen: sarf ile işlenmiş hâlde emre ayrılan; bölünmüş işte ham malzemeyi çeken emre yazılır. Okuma yetkisini
// çağıran korur.
export const ihtiyacaVerilen = (db: Db, emirIdler: readonly number[]) => servis.ihtiyacaVerilen(db, emirIdler);
export const emirdeKullanilan = (db: Db, emirId: number, malzemeId: number) => servis.emirdeKullanilan(db, emirId, malzemeId);
// 2727-1 (2613-3 a): proje maliyetinin siparişsiz sarfı. emirlerinNetSarfi ile aynı çift ve miktar; tutar geri alınmamış her çıkışın
// miktarı x çıkış anındaki son alış (TL kuruşlu metin, emirsizCikisTutari ile aynı hesap); çiftte son alışı bilinmeyen çıkış varsa null.
// ilkZaman (2739-2): çiftin geri alınmamış ilk sarf ya da fire çıkışının anı; yoksa null.
export const emirSarfSonAlisTutarlari = (db: Db, emirIdler: readonly number[]): Promise<servis.EmirSarfTutari[]> =>
  servis.emirSarfSonAlisTutarlari(db, emirIdler);
// 3175: emre ayrılmış miktar, malzeme başına (malzeme no -> ondalık metin); rezervesi olmayan malzeme haritada yoktur (sıfır uydurulmaz).
// Okuma yetkisini çağıran korur (stok okuma).
export async function emrinRezerveleri(db: Db, emirId: number): Promise<Map<number, string>> {
  return new Map((await sorgular.emrinRezerveToplamlari(db, emirId)).map((r) => [r.malzemeId, r.miktar]));
}
// Malzemenin açık işlere ayrılmış, henüz işlenmemiş (statüsüz) miktarı, iş iş (servis/etiket-baglari.ts). Okuma yetkisini çağıran korur.
export const malzemeninAyrilanlari = async (db: Db, malzemeId: number): Promise<EtiketAyrilani[]> => (await malzemelerinAyrilanlari(db, [malzemeId])).get(malzemeId) ?? [];
// B-2482-8: emrin statü zincirinde duran hammaddesi (ilk adımın çevirmesi, statüden sarf düşülmüş). İhtiyaçtan düşülen
// verilen `ihtiyacaVerilen`dir. Okuma yetkisini çağıran korur.
export const emirlerinZincirdekiMiktari = (db: Db, emirIdler: readonly number[]) => sorgular.emirlerinZincirdekiMiktari(db, emirIdler);
// 2547 a (B-2482-12): statüde durup açık hiçbir emre ayrılmamış stok; plan aynı ürün ve OP'nin emrine kullanılabilir sayar. Yalnız
// kullanılabilir kalite (serbest, şartlı) döner; karar bekleyen ve red plana stok sayılmaz. Okuma yetkisini çağıran korur.
export const sahipsizStatuluStoklar = async (db: Db): Promise<{ malzemeId: number; statuId: number; kaliteDurumu: KaliteDurumu; sahipsiz: string }[]> =>
  (await servis.sahipsizStatuluStoklar(db)).satirlar.filter((s) => planaSayilirMi(s.kaliteDurumu))
    .map((s) => ({ malzemeId: s.malzemeId, statuId: s.statuId, kaliteDurumu: s.kaliteDurumu, sahipsiz: s.sahipsiz }));

// 2610 a: istenen malzeme ve statü çiftlerinin statüdeki stoğu (2547'nin statuluStoklar sorgusu; konum toplamı eksi bakiyeyi düşer).
// toplam bütün kalite durumları, planaSayilan yalnız plana sayılan kalite (planaSayilirMi). Bakiyesi olmayan çift satırsız döner (sıfır uydurulmaz).
// Okuma yetkisini çağıran korur.
export async function statuStoklari(
  db: Db, ciftler: readonly { malzemeId: number; statuId: number }[],
): Promise<{ malzemeId: number; statuId: number; toplam: string; planaSayilan: string }[]> {
  if (ciftler.length === 0) return [];
  const istenen = new Set(ciftler.map((c) => `${String(c.malzemeId)}:${String(c.statuId)}`));
  const toplam = new Map<string, { malzemeId: number; statuId: number; toplam: bigint; planaSayilan: bigint }>();
  for (const s of await sorgular.statuluStoklar(db, [...new Set(ciftler.map((c) => c.malzemeId))])) {
    const k = `${String(s.malzemeId)}:${String(s.statuId)}`;
    if (!istenen.has(k)) continue;
    const t = toplam.get(k) ?? { malzemeId: s.malzemeId, statuId: s.statuId, toplam: 0n, planaSayilan: 0n };
    t.toplam += binde(s.miktar);
    if (planaSayilirMi(s.kaliteDurumu)) t.planaSayilan += binde(s.miktar);
    toplam.set(k, t);
  }
  return [...toplam.values()].map((t) => ({ malzemeId: t.malzemeId, statuId: t.statuId, toplam: bindenMetin(t.toplam), planaSayilan: bindenMetin(t.planaSayilan) }));
}

// Akış süresi için emrin stok hareketleri (kart #1338): emrin kendi hareketleri, emrin partisinin hareketleri (statü çevirme,
// sevk çıkışı) ve emrin teslimlerinin hareketleri; zamana göre, tekrarsız. Okuma yetkisini çağıran korur.
export type { AkisHareketi } from './sorgular.ts';
export const emrinAkisHareketleri = (db: Db, uretimEmriId: number): Promise<sorgular.AkisHareketi[]> => sorgular.emrinAkisHareketleri(db, uretimEmriId);
// Refakat kartının kapsamı (kart #708): Akış Süresi kartın akışını bu partilerin hareketleri, kartla sayılanlar ve bu teslimlerle
// ölçer. Kart yoksa null. Okuma yetkisini çağıran korur.
export type { KartTeslimi } from './sorgular.ts';
export interface RefakatKartiKapsami {
  refakat: RefakatPartisi;
  // Kartın lotu (istisna kartında bağlanana kadar yok) ve kartla sayılan üretim partileri.
  partiIdler: number[];
  teslimler: sorgular.KartTeslimi[];
}
export async function refakatKartiKapsami(db: Db, id: number): Promise<RefakatKartiKapsami | null> {
  if ((await sorgular.refakatPartisiBul(db, id)) === null) return null;
  const { refakat } = await servis.refakatPartisiOku(db, id);
  const partiIdler = [...(refakat.partiId === null ? [] : [refakat.partiId]), ...await sorgular.refakatCiktiPartiIdleri(db, id)];
  return { refakat, partiIdler, teslimler: partiIdler.length === 0 ? [] : await sorgular.kartTeslimleri(db, refakat.uretimEmriId, partiIdler) };
}
// Üretim anomalisi (kart 764, geç teslim): emirlere ya da iş emirlerine bağlı teslimler ve emirlere bağlı istekler, zamanlarıyla.
// İstekte iş emri bağı yoktur, yalnız emir. Bağı boş teslim ve istek gelmez. Kapanmamış kayıtta kapanış null. Okuma yetkisini çağıran korur.
export type {
  EmirIstekSatiri as EmirIstegi,
  EmirTeslimSatiri as IsEmriTeslimi,
} from './sorgular.ts';
export async function isEmriTeslimleri(
  db: Db, g: { isEmriIdleri?: readonly number[]; uretimEmriIdleri?: readonly number[] },
): Promise<{ teslimler: sorgular.EmirTeslimSatiri[]; istekler: sorgular.EmirIstekSatiri[] }> {
  const isEmirleri = [...new Set(g.isEmriIdleri ?? [])];
  const emirler = [...new Set(g.uretimEmriIdleri ?? [])];
  if (isEmirleri.length === 0 && emirler.length === 0) return { teslimler: [], istekler: [] };
  return {
    teslimler: await sorgular.emirTeslimleri(db, emirler, isEmirleri),
    istekler: emirler.length === 0 ? [] : await sorgular.emirIstekleri(db, emirler),
  };
}
// Partinin lot numarası ve ilk mal kabul zamanı (mal kabulle girmediyse null). Olmayan parti haritada yoktur.
export async function partiGirisZamanlari(db: Db, partiIdler: number[]): Promise<Map<number, { lotNo: string; malKabulZamani: string | null }>> {
  if (partiIdler.length === 0) return new Map();
  return new Map((await sorgular.partiGirisZamanlari(db, [...new Set(partiIdler)])).map(({ partiId, ...p }) => [partiId, p]));
}

// Üretim lotunun partisinin mal kabulle gelen kaynak partileri (akış süresi). Kaynağı olmayan parti haritada yoktur.
export async function partiKaynaklari(db: Db, partiIdler: number[]): Promise<Map<number, number[]>> {
  const kaynaklar = new Map<number, number[]>();
  if (partiIdler.length === 0) return kaynaklar;
  for (const k of await sorgular.partiKaynaklari(db, [...new Set(partiIdler)])) kaynaklar.set(k.partiId, [...(kaynaklar.get(k.partiId) ?? []), k.kaynakId]);
  return kaynaklar;
}

// 4924 D3: elle üretim girişinin hammadde sorusu. Girişten önce çağrılır; dönen okuma, girişin yazdığı çıkışların partisini ayırır.
export type { EmirHammaddesi } from './sorgular.ts';
export async function hammaddeGirisiIzle(db: Db): Promise<(uretimEmriId: number, urunId: number) => Promise<sorgular.EmirHammaddesi[]>> {
  const son = await sorgular.sonHareketId(db);
  return (uretimEmriId, urunId) => sorgular.emrinHammaddeGirisleri(db, uretimEmriId, urunId, son);
}

// 3118: partinin tedarikçi parti no, döküm no ve sertifika no'su (Kalite Merkezi GKK formu). Olmayan parti haritada yoktur; yetki denetlemez.
export interface PartiKimligi { tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null }
export async function partiKimlikleri(db: Db, partiIdler: readonly number[]): Promise<Map<number, PartiKimligi>> {
  if (partiIdler.length === 0) return new Map();
  return new Map((await sorgular.partiKimlikleri(db, [...new Set(partiIdler)])).map(({ partiId, ...p }) => [partiId, p]));
}

// Malzemenin son tedarikçi partileri ve partiye bağlı sertifika belgeleri (Satın Alma > Malzemeler); parti yoksa boş dizi.
// Tarih partinin ilk kaydıdır. Belge Çizimler'de tutulur; dosyası Çizimler'in okuma ucundan verilir.
export const sonPartiler = (db: Db, malzemeId: number, sinir = 10) => servis.sonPartiler(db, malzemeId, Math.min(Math.max(1, sinir), 50));

// CNC takım stoğu (153 a, 164 b): CNC kurulumu takım değişimini ve uç seti kullanımını kartın serbest bakiyesinden düşer
// (ilk giren önce, eksiye inmez; yetmezse hiç düşmez). Çağıranın transaction'ında yürür; yetkiyi çağıran korur.
export type { CncTakimCikisiSonucu } from './servis.ts';
export const cncTakimCikisi = (db: Db, kisiId: number, g: { malzemeId: number; miktar: string; aciklama: string; istasyonId?: number | null }): Promise<servis.CncTakimCikisiSonucu> =>
  akistan(db, 'cnc', () => servis.cncTakimCikisi(db, kisiId, g));
// 4248 R: rota adımının yer seçicisi (Reçete ve Rota durumu); türleri rota verir. Yetki denetlemez.
export const turdekiAktifKonumlar = (db: Db, turler: readonly string[]) => sorgular.turdekiAktifKonumlar(db, turler);
// 4248 R: rotanın adım yeri seçimini denetlemek için konumun kodu, türü ve kullanımda olup olmadığı. Bağı kablolama.ts kurar; yetki denetlemez.
export async function konumOzetleri(db: Db, idler: number[]): Promise<Map<number, { kod: string; tur: string; aktif: boolean }>> {
  return new Map((await sorgular.teslimUclari(db, [...new Set(idler)])).map((k) => [k.konumId, { kod: k.kod, tur: k.tur, aktif: k.aktif }]));
}
// Kalıp: kisiAdlari. Boş dizide sorgu atılmaz; olmayan kimlik haritada yoktur; pasif konum da koduyla döner.
export async function konumAdlari(db: Db, idler: number[]): Promise<Map<number, string>> {
  if (idler.length === 0) return new Map();
  return new Map((await sorgular.konumKodlari(db, [...new Set(idler)])).map((k) => [k.id, k.kod]));
}

// Kartın toplamı, serbest (statüsüz) miktarı, kritik seviyesi (ilk sistemdeki "minimum") ve serbest miktara göre durumu: eksi, kritik,
// yeterli ya da seviye tanımsız. Statülü miktar üretimdeki yarı parçadır; kullanılabilir stok değildir.
// Bakiyesi ve ayarı olmayan kart haritada yoktur (sıfır uydurulmaz).
export async function malzemeStokDurumlari(db: Db, malzemeIdler: number[]): Promise<Map<number, { toplam: string; serbest: string; kritikSeviye: string | null; durum: StokDurumu }>> {
  if (malzemeIdler.length === 0) return new Map();
  const satirlar = await sorgular.malzemeToplamlari(db, [...new Set(malzemeIdler)]);
  return new Map(satirlar.map((x) => [x.malzemeId, { toplam: x.toplam, serbest: x.serbest, kritikSeviye: x.kritikSeviye, durum: stokDurumu(x.serbest, x.kritikSeviye) }]));
}
// 4889: serbestte sayılmayan ama açık bir işin adıyla dışarıda duran malzeme (fason, fasona yolda, dönüşte karantina), kart başına. Yalnız ihtiyaç
// hesapları serbestin yanında arz olarak okur; ekranda serbest diye gösterilmez.
export { islerinDisaridakiMalzemesi, musteriArzlari, type MusteriArzi } from './servis/disaridaki.ts';
// 5221: emrin serbest stoğa çıktısı (net), üretimden giren ve fasona giden parçası, emir ve kart başına. Yetki denetlemez.
export interface EmirSerbestHareketi { emirId: number; malzemeId: number; net: number; uretim: number; fasona: number }
export const emirlerinSerbestHareketleri = async (db: Db, emirIdler: readonly number[], malzemeIdler: readonly number[]): Promise<EmirSerbestHareketi[]> =>
  emirIdler.length === 0 ? [] : (await sorgular.emirlerinSerbestHareketleri(db, [...new Set(emirIdler)], malzemeIdler)).map((x) => ({ ...x, net: Number(x.net), uretim: Number(x.uretim), fasona: Number(x.fasona) }));
// Toplamı kritik seviyesinde ya da altında olan kart sayısı (stok paneliyle aynı sayı).
export const dusukStokSayisi = (db: Db): Promise<number> => sorgular.dusukStokSayisi(db);

// Üretimden (Arkon) malzeme isteği: çağıranın transaction'ında açılır. İşlemi (emri başlatan üretim işlemi) ve istasyon
// kapsamını stok denetler; ret UygulamaHatasi olarak çıkar. Aynı kaynak kimliğiyle ikinci çağrı ilk kaydı döner.
export const malzemeIstegiAc = (db: Db, kullanici: Kullanici, girdi: MalzemeIstegiAcGirdisi): Promise<{ id: number; no: string; durum: MalzemeIstegiDurumu }> =>
  servis.malzemeIstegiAc(db, kullanici, girdi);
// Kaynak kimliğine göre isteğin durumu ve karşılanan miktar (teslimden önce null). Bilinmeyen kimlik haritada yoktur.
// "Stok yok" çağırana açık görünür (kart #1208): istek depoda bekler; Arkon bu durumu bağlamada ayrıca gösterir.
export const malzemeIstekleri = async (db: Db, kaynakKimlikleri: string[]): Promise<Map<string, { id: number; no: string; durum: Exclude<MalzemeIstegiDurumu, 'stok_yok' | 'hazirlandi'>; miktar: string; karsilanan: string | null; guncelleme: string }>> =>
  new Map([...(await servis.malzemeIstekleriniOku(db, kaynakKimlikleri))].map(([k, i]) => [k, { ...i, durum: i.durum === 'stok_yok' ? 'acik' : i.durum === 'hazirlandi' ? 'hazirlaniyor' : i.durum }]));

// Stokta karşılanamayan (`stok_yok`) açık istekler, en eski önce (Satın Alma, kart #435); sınır 1-500. `malzemeIstekleri` bunları yine `acik` gösterir.
// Birim kartın birimidir (kart yoksa null); miktar numeric metin. Okuma yetkisini çağıran korur.
export const stokYokIstekleri = (db: Db, sinir = 100) => servis.stokYokIstekleri(db, sinir);

// 2151 (Satın alma analizi): kart ve ay başına net tüketim (numeric metin, 'GGGG-AA'), sıfır ay dönmez; aralık en çok 60 aydır. tarihler:
// kartın ilk hareketi ve son tüketimi; hareketi olmayan kart yoktur (geçmiş bilinmez, sıfır uydurulmaz). Okuma yetkisini çağıran korur.
const AY_BICIMI = /^\d{4}-(0[1-9]|1[0-2])$/;
export async function tuketimSerisi(db: Db, a: { basAy: string; bitAy: string; malzemeIdler?: readonly number[] | null }): Promise<{
  aylar: { malzemeId: number; ay: string; miktar: string }[];
  tarihler: { malzemeId: number; ilkHareket: string; sonTuketim: string | null }[];
}> {
  if (!AY_BICIMI.test(a.basAy) || !AY_BICIMI.test(a.bitAy) || a.basAy > a.bitAy) throw new RangeError('Ay aralığı GGGG-AA biçiminde ve sıralı olmalı.');
  const [by, ba] = a.basAy.split('-').map(Number) as [number, number];
  const [sy, sa] = a.bitAy.split('-').map(Number) as [number, number];
  if ((sy - by) * 12 + (sa - ba) >= 60) throw new RangeError('Ay aralığı en çok 60 ay olabilir.');
  const idler = a.malzemeIdler == null ? null : [...new Set(a.malzemeIdler)];
  if (idler !== null && idler.length === 0) return { aylar: [], tarihler: [] };
  return { aylar: await sorgular.aylikTuketim(db, a.basAy, a.bitAy, idler), tarihler: await sorgular.tuketimTarihleri(db, idler) };
}

// En yeni stok hareketleri (en çok 200), yeniden eskiye; Reçete ve Rota bağlı durumu için (kart #1186). Okuma yetkisini çağıran korur.
export async function sonHareketler(db: Db, sinir = 100): Promise<Hareket[]> {
  const sayfaBoyu = Math.min(Math.max(1, Math.trunc(sinir)), 200);
  return (await servis.hareketListesi(db, hareketlerSorgusu.parse({ sayfa: 1, sayfaBoyu }))).satirlar;
}

// Üretim sayımının stoğa yansıması (kart #1289). Sağlam sayım yazılınca aynı transaction'da çağrılır: artış parçayı istasyonun
// konumuna sokar (önceki adımdan gelen parça adımın statüsüne geçer), azalış teslim edilen sayının altına inemez (UygulamaHatasi,
// alan saglamAdet). Yetki denetlemez.
export type { AdimStatusuCozucusu, AdimStatusuOkuyucusu, UretimSayimiYansimasi } from './servis.ts';
export const uretimGirdiUyarisi = (db: Db, g: Parameters<typeof servis.uretimGirdiUyarisi>[1]): Promise<string | null> =>
  cozumKapsaminda(db, () => servis.uretimGirdiUyarisi(db, g));
export const uretimSayimiYansit = async (db: Db, g: servis.UretimSayimiYansimasi): Promise<void> => { await uretimSayimiYansitUyarili(db, g); };
// Aynısı, sayım cevabına giden uyarıyla (kart #157): dinleyici dönüş alınca kablolama buna geçer; o zamana kadar uyarı yalnız harekette.
export const uretimSayimiYansitUyarili = (db: Db, g: servis.UretimSayimiYansimasi): Promise<{ uyari: string | null }> =>
  cozumKapsaminda(db, () => akistan(db, 'terminal', async () => {
    await emirOzetiniTazele(db, g.uretimEmriId);
    const usteIsle = await servis.sonradanSayilaniHazirla(db, g);
    const dusulen = await reworkHurdalariniYerlestir(db, g.kisiId, g.uretimEmriId);
    const sonuc = await donenAyrilansiz(db, dusulen, () => servis.uretimSayimiYansit(db, g));
    await sayimdanSonraHurdayiDus(db, g.kisiId, g.uretimEmriId);
    const ustten = await usteIsle?.() ?? [];
    return maliyla(ustten.length === 0 ? sonuc : { uyari: [...(sonuc.uyari === null ? [] : [sonuc.uyari]), ...ustten].join(' ') }, await sayimMaliUyarisi(db, g, 'saglam'));
  }));
// 4531 D3c2: SmartES emrinin açılış devri (uretim-emirleri çözücüsü; kablolama bağlar).
export const smartesAcilisDevri = (db: Db, g: Parameters<typeof servis.smartesAcilisDevri>[1]): Promise<boolean> => akistan(db, 'terminal', () => servis.smartesAcilisDevri(db, g));
// 4679: aynı emrin fason önünde bekleyen parçası (uretim-emirleri çözücüsü; kablolama bağlar). Akış adı konmaz: giriş Stok Merkezi'nden
// geri alınabilir. Yetki denetlemez.
export const smartesFasonOnuYaz = (db: Db, g: Parameters<typeof servis.smartesFasonOnuYaz>[1]) => servis.smartesFasonOnuYaz(db, g);
// 4760: SmartES'te ilerlemiş emrin devreye alınması: girdi, ara parça ve bitmiş parça hesabı (salt okunur), onaylanan satırların yazımı ve
// yazılanın bütün olarak geri alması.
export const devreyeStokHesabi = (db: Db, g: Parameters<typeof servis.devreyeStokHesabi>[1]) => servis.devreyeStokHesabi(db, g);
export { girmeyenBitmisCozucusuKaydet as girmeyenBitmisCozucusu } from './devreye-girmeyen.ts';
export const devreyeStokKilidi = (db: Db, uretimEmriId: number): Promise<void> => servis.devreyeStokKilidi(db, uretimEmriId);
export const devreyeStokYaz = (db: Db, g: Parameters<typeof servis.devreyeStokYaz>[1]) => akistan(db, 'emir', () => servis.devreyeStokYaz(db, g));
export const devreyeStokGeriAlmaHesabi = (db: Db, g: Parameters<typeof servis.devreyeStokGeriAlmaHesabi>[1]) => servis.devreyeStokGeriAlmaHesabi(db, g);
export const devreyeStokGeriAl = (db: Db, g: Parameters<typeof servis.devreyeStokGeriAl>[1]) => akistan(db, 'emir', () => servis.devreyeStokGeriAl(db, g));
// 4850: SmartES bağı koparılan emrin ara parçası ve kapanınca kalkanlar; uretim-emirleri çözücüsü, kablolama bağlar.
export const kopmaAraParcalari = (db: Db, g: Parameters<typeof servis.kopmaAraParcalari>[1]): ReturnType<typeof servis.kopmaAraParcalari> => servis.kopmaAraParcalari(db, g);
export const kopmaAraParcaCikar = (db: Db, g: Parameters<typeof servis.kopmaAraParcaCikar>[1]): Promise<void> => akistan(db, 'emir', () => servis.kopmaAraParcaCikar(db, g));
export const kopmadaKaybolanlar = (db: Db, uretimEmriId: number): Promise<string[]> => servis.kopmadaKaybolanlar(db, uretimEmriId);
// 4695 D5: emrin ilk adımına giren parça (net teslim alınan hammadde); uretim-emirleri çözücüsü, kablolama bağlar. Yalnız okur.
export const ilkAdimGireni = (db: Db, g: servis.IlkGirenIstegi): ReturnType<typeof servis.ilkAdimGireni> => servis.ilkAdimGireni(db, g);
export const lotluSayimMi = (db: Db, g: Parameters<typeof servis.lotluSayimMi>[1]): Promise<boolean> => servis.lotluSayimMi(db, g);
// 4620 D7a: kartsız sayımın lotu (tek aday kendiliğinden; operatörde birden çok aday 400); uretim-emirleri çözücüsü, kablolama bağlar.
export const sayimLotu = (db: Db, g: servis.SayimLotuIstegi): ReturnType<typeof servis.sayimLotu> => servis.sayimLotu(db, g);
export const bugunkuKartlar = (db: Db, kartlar: readonly number[]): Promise<Map<number, number>> => sorgular.bugunkuKartlar(db, kartlar);
export const sayimLotuSoyu = (db: Db, g: servis.SayimLotuSoyuIstegi): ReturnType<typeof servis.sayimLotuSoyu> => servis.sayimLotuSoyu(db, g);
export const sayimEmri = (db: Db, uretimEmriId: number, katilan: readonly number[]): Promise<servis.SayimEmri> => servis.sayimEmri(db, uretimEmriId, katilan);
// 4620 D8: Kalite Merkezi listesinde hatalı kaydının -K ve doğan lot numarası (salt okunur, tek sorgu).
// 4694: emir lot akışında mı (Etiket Merkezi: lotu ayrılmamış hatalı kaydı etikette açıkça yazılır).
export const emirLotAkisinda = (db: Db, uretimEmriId: number): Promise<boolean> => sorgular.emirLotAkisinda(db, uretimEmriId);
export const hataliSaglamLotu = (db: Db, kayitId: number): ReturnType<typeof servis.hataliSaglamLotu> => servis.hataliSaglamLotu(db, kayitId);
export const hataliKayitLotlari = (db: Db, idler: readonly number[]): ReturnType<typeof servis.hataliKayitLotlari> => servis.hataliKayitLotlari(db, idler);
// 5349: hatalı parçanın kaliteye teslimi; uretim-emirleri kilidini, geri alma engelini ve kaydın yerini buradan alır.
export const hataliTeslimleriniKilitle = (db: Db, kayitId: number): Promise<void> => servis.hataliTeslimleriniKilitle(db, kayitId);
export const hataliIptalEngeli = (db: Db, kayitId: number): Promise<string | null> => servis.hataliIptalEngeli(db, kayitId);
export const hataliYerleri = (db: Db, idler: readonly number[]): ReturnType<typeof servis.hataliYerleri> => servis.hataliYerleri(db, idler);
export const hataliSonrakiYerleri = (db: Db, kayitlar: Parameters<typeof servis.hataliSonrakiYerleri>[1]): ReturnType<typeof servis.hataliSonrakiYerleri> => servis.hataliSonrakiYerleri(db, kayitlar);
export const karantinaAyir = (db: Db, g: servis.KarantinaIstegi): ReturnType<typeof servis.karantinaAyir> => akistan(db, 'terminal', () => servis.karantinaAyir(db, g));
// 4637 D6: hatalı kaydı iptali -K lotunu iptal eder ; adıma geri dönen parça kadar fazla hurda yerine konur (5334). Çağıranın işleminde.
export const karantinaIptal = (db: Db, g: { hataliKaydiId: number; kisiId: number; uretimEmriId: number }): ReturnType<typeof servis.karantinaIptal> => akistan(db, 'terminal', async () => {
  const sonuc = await servis.karantinaIptal(db, g);
  await gelenAyrilaniniIndir(db, await reworkHurdalariniYerlestir(db, g.kisiId, g.uretimEmriId));
  return sonuc;
});
// 4877: kısmi kararda hatalı lotu ikiye bölünür (stok yazılmaz); çağıranın işleminde.
export const karantinaBol = (db: Db, g: Parameters<typeof servis.karantinaBol>[1]): Promise<string | null> => servis.kaliteAkisinda(db, g.kisiId, () => servis.karantinaBol(db, g));
// 4620 D5d: Kalite Merkezi kararı -K lotunu kapatır, hurdada -H, reworkte -W doğurur; çağıranın işleminde, kalite sayımından önce.
export async function karantinaKarari(db: Db, g: servis.KarantinaKarariIstegi): ReturnType<typeof servis.karantinaKarariVeIlerleme> {
  const { ilerlet, ...sonuc } = await cozumKapsaminda(db, () => akistan(db, 'kalite', () => servis.karantinaKarariVeIlerleme(db, g)));
  // Partilerin payı, kararı verilen parça yerine konup yola çıktıktan sonra ayrılır: iki adım parçayı kaynak lotta arar.
  if (ilerlet === null) return servis.kaliteAkisinda(db, g.kisiId, () => Promise.resolve({ ...sonuc, ilerlet }));
  return {
    ...sonuc,
    ilerlet: {
      yerineKoy: (d) => akistan(d, 'kalite', () => ilerlet.yerineKoy(d)), yolla: (d, y) => servis.kaliteAkisinda(d, g.kisiId, () => ilerlet.yolla(d, y)).then((s) => [s, ...kapanisUyarilariAl(d)].filter((x) => x !== null).join(' · ') || null),
      hurdaya: async (d) => {
        await akistan(d, 'kalite', () => ailedeEksileriKapat(d, g.kisiId, [g.uretimEmriId]));
        return ilerlet.hurdaya(d);
      },
    },
  };
}
// İlk parça kararı (131 b): emrin karar bekleyen parçası serbest ya da red olur.
export const kaliteKarariYansit = (db: Db, g: servis.KaliteKarariYansimasi): Promise<{ uyari: string | null }> => servis.kaliteAkisinda(db, g.kisiId, async () => {
  const ust = await servis.ustIsiHazirla(db, g.uretimEmriId, g.gecis), sonuc = await servis.kaliteKarariYansit(db, { ...g, usteGecen: ust.gecen });
  if (g.karar === 'ret') await partilerinKirmizisiniGeriKoy(db, { uretimEmriId: g.uretimEmriId, isEmriId: null, kisiId: g.kisiId });
  const iletiler = [...(sonuc.uyari === null ? [] : [sonuc.uyari]), ...await ust.isle(g.kisiId)];
  return { uyari: iletiler.length === 0 ? null : iletiler.join(' ') };
});
// 4877 D3c: sınır dışı ölçümde emrin ayrılabilir parçası (salt okunur) ve yerinde kalite değişimi; sayımın eşi Kalite Merkezi'nde, aynı işlemdedir.
export type { AyrilabilirParca } from './servis.ts';
export const ayrilanBekleyenPartiMi = (db: Db, partiId: number): Promise<boolean> => servis.ayrilanBekleyenPartiMi(db, partiId);
export const ayrilabilirParca = (db: Db, g: servis.OlcumAyirmasiIstegi, kalite?: KaliteDurumu): ReturnType<typeof servis.ayrilabilirParca> => servis.ayrilabilirParca(db, g, kalite);
export const parcaKalitesiniCevir = (db: Db, g: servis.ParcaKalitesiIstegi): ReturnType<typeof servis.parcaKalitesiniCevir> => servis.kaliteAkisinda(db, g.kisiId, () => servis.parcaKalitesiniCevir(db, g));
export const ayrilanOnayiniYansit = (db: Db, g: servis.AyrilanOnayi): ReturnType<typeof servis.ayrilanOnayiniYansit> => servis.kaliteAkisinda(db, g.kisiId, async () => {
  const ust = await servis.ustIsiHazirla(db, g.uretimEmriId), sonuc = await servis.ayrilanOnayiniYansit(db, g);
  servis.kapanisUyarisiEkle(db, await ust.isle(g.kisiId));
  return sonuc;
}).then((s) => ({ ...s, uyari: uyariyla(db, s.uyari) }));
// 5383: adımın kararını bekleyen parçasını tutan uygunsuzluklar (kimlik); salt okur.
export const bekleyeniTutanUygunsuzluklar = (db: Db, uretimEmriId: number, isEmriId: number): Promise<string[]> => servis.bekleyeniTutanUygunsuzluklar(db, uretimEmriId, isEmriId);
// Kalite Merkezi'nin yazdığı kararın başlıkları; kırmızı parçanın nedeni açıklamanın bu başlığından tanınır.
export { GIRIS_KONTROLU, OLCUM_KARARI } from './red-paylari-kurallar.ts';
// Hurda sayımının girdisi: hurdaya ayrılan parçanın HM'si istasyondaki emrin stoğundan fire çıkışıyla düşer; eksi fark geri alır. Yetki denetlemez.
export type { HurdaSayimiYansimasi } from './servis.ts';
export const hurdaSayimiYansit = async (db: Db, g: servis.HurdaSayimiYansimasi): Promise<void> => { await hurdaSayimiYansitUyarili(db, g); };
// Aynısı, sayım cevabına giden uyarıyla (601 a): önceki adımın parçası istasyonda yoksa eksiye düşüldüğü söylenir (sağlam sayımdaki gibi).
export const hurdaSayimiYansitUyarili = (db: Db, g: servis.HurdaSayimiYansimasi): Promise<{ uyari: string | null }> =>
  cozumKapsaminda(db, () => akistan(db, 'terminal', async () => {
    if (g.isEmriId !== null) await emirOzetiniTazele(db, g.uretimEmriId);
    const sonuc = await servis.hurdaSayimiYansit(db, { ...g, fazlasi: fazlayiKabuldenDus });
    // Adımsız hurda stokta hareket yazmaz; yeri değişecek hurda da yoktur.
    if (g.isEmriId === null) return sonuc;
    await gelenAyrilaniniIndir(db, await reworkHurdalariniYerlestir(db, g.kisiId, g.uretimEmriId));
    await sayimdanSonraHurdayiDus(db, g.kisiId, g.uretimEmriId);
    return maliyla(sonuc, await sayimMaliUyarisi(db, g, 'hurda'));
  }));
// Emrin istasyondan teslim edilen miktarı (yoldaki ve alınan); istasyondan hiç teslim olmadıysa null.
// Arkon'dan operatörün gönderdiği numune (karar 115 a, 125 a): teslim kaydı; engel değildir, yazılamazsa neden döner.
export type { NumuneTeslimi, NumuneTeslimSonucu } from './servis.ts';
export const numuneTeslimi = (db: Db, g: servis.NumuneTeslimi): Promise<servis.NumuneTeslimSonucu> => akistan(db, 'terminal', () => servis.numuneTeslimi(db, g));
// 2131-3 a: numunenin kalite kararı parçasına yansır (onayda hatta dönüş teslimi, retde red). Engel değildir: yazılamazsa neden döner.
// Çağıranın transaction'ında yürür; kararı ve yetkiyi çağıran yazar.
export type { NumuneKarariSonucu, NumuneKarariYansimasi } from './servis.ts';
export const numuneKarariYansit = (db: Db, g: servis.NumuneKarariYansimasi): Promise<servis.NumuneKarariSonucu> => servis.kaliteAkisinda(db, g.kisiId, () => servis.numuneKarariYansit(db, g));
// 564 6 a: kalite istasyonunun lot reddi emrin istasyondaki serbest parçasını red kalitesine geçirir (kabul değiştirmez); geçen miktar döner.
// Çağıranın transaction'ında yürür; yetkiyi ve Kalite Merkezi lot kaydını çağıran yazar.
export type { IstasyonLotKarari } from './servis.ts';
export const istasyonLotKarari = (db: Db, g: servis.IstasyonLotKarari): Promise<string> => servis.kaliteAkisinda(db, g.kisiId, () => servis.istasyonLotKarari(db, g));
// Lotun parçası stokta izleniyor mu; redde geçmeyen parçanın söylenmesi için (5293). Yalnız okur.
export const lotStoktaIzleniyorMu = (db: Db, g: Parameters<typeof servis.lotStoktaIzleniyorMu>[1]): Promise<boolean> => servis.lotStoktaIzleniyorMu(db, g);
export const lotunDurani = (db: Db, g: Parameters<typeof servis.lotunDurani>[1]): Promise<number | null> => servis.lotunDurani(db, g);
export const yenidenSunulanLotuKabulEt = (db: Db, g: servis.YenidenKabul): Promise<{ serbest: string; uyari: string | null }> =>
  servis.kaliteAkisinda(db, g.kisiId, () => servis.yenidenSunulanLotuKabulEt(db, g), { kabul: (s) => ({ uretimEmriId: g.uretimEmriId, kalkan: s.kalkan }) }).then(({ serbest, uyari }) => ({ serbest, uyari: uyariyla(db, uyari) }));
// 5572: kabul edilmiş ama parçası kırmızı kalmış lotun bugün yeniden kabulle kalkacak parçası. Yalnız okur.
export const yenidenKabulDurumu = (db: Db, g: Parameters<typeof servis.yenidenKabulDurumu>[1]): Promise<{ kalkacak: number; engel: string | null }> => servis.yenidenKabulDurumu(db, g);
export const istasyondanTeslimEdilen = (db: Db, g: { uretimEmriId: number; istasyonId: number }): Promise<string | null> => servis.istasyondanTeslimEdilen(db, g);
// Reçete ve Rota başlangıçta adımın statüsünü çözen işlevi kaydeder (stok onu ithal edemez). Son ve statüsüz adımda null döner.
export const adimStatusuCozucusu = (cozucu: servis.AdimStatusuOkuyucusu): void => servis.adimStatusuCozucusuKaydet(cozucu);
// Reçete ve Rota, çok emrin statüsü ve çıktısı sorulmadan önce o emirleri tek seferde okuyan işlevi kaydeder.
export const adimCozumuHazirlayicisi = (hazirlayici: servis.AdimCozumuHazirlayici): void => servis.adimCozumuHazirlayiciKaydet(hazirlayici);
// Reçete ve Rota, sayımın yansıması süresince aynı adımın rotasını bir kez okuyan kapsamı kaydeder.
export const adimCozumuKapsami = (kapsam: CozumKapsami): void => cozumKapsamiKaydet(kapsam);
// Reçete ve Rota adımın çıktı kartını (ara adımda parçanın dönüştüğü kart) çözen işlevi kaydeder; çıktısız adımda null döner.
export const adimCiktisiCozucusu = (cozucu: servis.AdimStatusuCozucusu): void => servis.adimCiktisiCozucusuKaydet(cozucu);
// Kartların statülü stoğu, kart ve statü başına (malzeme ayrıntısının statü kırılımıyla aynı toplam; statüsüz satır dönmez). Reçete ve
// Rota'nın emir malzeme ihtiyacı ara adım stoğunu buradan okur (2493, 461 b). Salt okur; yetkiyi çağıran korur.
export async function statuluStoklar(db: Db, malzemeIdler: readonly number[]): Promise<{ malzemeId: number; statuId: number; miktar: string }[]> {
  const sonuc: { malzemeId: number; statuId: number; miktar: string }[] = [];
  for (const id of new Set(malzemeIdler)) {
    for (const k of statuKirilimi(await sorgular.malzemeBakiyeleri(db, id))) if (k.statuId !== null) sonuc.push({ malzemeId: id, statuId: k.statuId, miktar: k.miktar });
  }
  return sonuc;
}
// Reçete ve Rota statü listesini veren işlevi kaydeder; stok bunu `GET /stok/statuler` ucundan stok okuyanlara sunar.
export const statuListesiCozucusu = (cozucu: servis.StatuListesiCozucusu): void => servis.statuListesiCozucusuKaydet(cozucu);
// 4967 RT-1: süreçteki malzemeyi ve statülerin rota adımını veren işlevi kaydeder; bağı kablolama kurar.
export { surecKaynagiCozucusu } from './statulu-karsilastirma.ts';
// 1222 a: Kalite Merkezi verilen partilerden açık uygunsuzluğu (NCR) olanları veren işlevi kaydeder; ürün sevki ve depo çıkışı onları almaz.
// 1647: değişiklik yönetimi partinin parça revizyonunu verir; bağı kablolama.ts kurar.
export type { ParcaRevizyonuCozucusu } from './servis.ts';
export const parcaRevizyonuCozucusu = (cozucu: servis.ParcaRevizyonuCozucusu): void => servis.parcaRevizyonuCozucusuKaydet(cozucu);
// 1647: değişiklik etkisi için malzemenin parti başına pozitif bakiyesi ve partinin revizyonu; yetki denetlemez.
export type { PartiBakiyesi } from './sorgular.ts';
export async function malzemePartiBakiyeleri(db: Db, malzemeIdler: readonly number[]): Promise<sorgular.PartiBakiyesi[]> {
  const tekil = [...new Set(malzemeIdler)];
  return tekil.length === 0 ? [] : sorgular.malzemePartiBakiyeleri(db, tekil);
}
// 5515: lot numarasıyla yazılmış uygunsuzluklar; bakılacak işlerin gece hesabı okur.
export { lotUygunsuzluklariCozucusuKaydet as lotUygunsuzluklariCozucusu } from './bakilacak-isler.ts';
export { yazilamayanSayimCozucusuKaydet as yazilamayanSayimCozucusu } from './lot-sayaclari.ts';
export const acikNcrPartiCozucusu = (cozucu: servis.AcikNcrPartiCozucusu): void => servis.acikNcrPartiCozucusuKaydet(cozucu);
export const kapaliKaydinSaydigiCozucusu = (c: servis.KapaliKaydinSaydigiCozucusu | null): void => servis.kapaliKaydinSaydigiCozucusuKaydet(c);
export const acikKaydinKirmizisiCozucusu = (c: servis.AcikKaydinKirmizisiCozucusu | null): void => servis.acikKaydinKirmizisiCozucusuKaydet(c);
// 5383: karantina defteri Kalite Merkezi'nindir; kırmızı parçayı hangi uygunsuzluğun aldığı oradan okunur, uygunsuzluk sürerken verilen kararın
// hareketleri oraya yazılır. Bağı kablolama kurar.
export const karantinaSahibiCozucusu = (c: servis.KarantinaSahibiCozucusu | null): void => servis.karantinaSahibiCozucusuKaydet(c);
export const karantinaDefteriYazicisi = (y: servis.KarantinaDefteriYazicisi | null): void => servis.karantinaDefteriYazicisiKaydet(y);
// 5488: elle geri alınan çıkışla dönen malzeme, lotunun açık uygunsuzluğuna burada katılır (bağ kablolamada).
export const geriDonenAyiricisi = (a: servis.GeriDonenAyirici | null): void => servis.geriDonenAyiriciKaydet(a);
export { donenMetni, gelisi, girdigiHal, type GeriDonen, type GeriDonenNotu } from './geri-donen-kurallar.ts';
// 4592: Depo işleri "Rafa yerleştir" satırının GKK açıklaması Kalite Merkezi'nin özetinden (kablolamadaki bağ).
export const rafaGkkOzetiCozucusu = (cozucu: servis.RafaGkkOzetiCozucusu | null): void => servis.rafaGkkOzetiCozucusuKaydet(cozucu);
// Ters yöndeki haberlerin karşılığı: uretim-emirleri ve sevkiyat stoğu ithal edemez; bağı sunucu/kablolama.ts kurar. Olay komutla
// aynı işlemde gelir; stoğun reddi komutu da geri alır.
type Ilk<F> = F extends (db: Db, olay: infer O) => unknown ? O : never;
export const emirAcildiYansit = (db: Db, olay: Ilk<typeof servis.emirAcildiYansit>): Promise<void> => akistan(db, 'emir', () => servis.emirAcildiYansit(db, olay));
export const emirBirlestiYansit = (db: Db, olay: Ilk<typeof servis.emirBirlestiYansit>): Promise<void> => akistan(db, 'emir', async () => {
  await servis.emirBirlestiYansit(db, olay);
  await gelenAyrilaniniIndir(db, await reworkHurdalariniYerlestir(db, olay.kisiId, olay.hedefEmirId));
});
export const kolGeriAlindiYansit = (db: Db, olay: Ilk<typeof servis.kolGeriAlindiYansit>): Promise<void> => akistan(db, 'emir', () => servis.kolGeriAlindiYansit(db, olay));
export const emirBolunduYansit = (db: Db, olay: Ilk<typeof servis.emirBolunduYansit>): Promise<void> => akistan(db, 'emir', async () => {
  await servis.emirBolunduYansit(db, olay);
  await gelenAyrilaniniIndir(db, await reworkHurdalariniYerlestir(db, olay.kisiId, olay.uretimEmriId));
});
export const kolAdimlariDegistiYansit = (db: Db, olay: Ilk<typeof servis.kolAdimlariDegistiYansit>): Promise<void> => akistan(db, 'emir', () => servis.kolAdimlariDegistiYansit(db, olay));
// Ana iş operasyonu bitirdi: o operasyonun çıktısından partilerin payı lotlarına geçer.
export const adimBittiYansit = (db: Db, olay: { uretimEmriId: number; isEmriId: number; kisiId: number }): Promise<void> => akistan(db, 'emir', async () => {
  await kardesEksisiniKapat(db, olay);
  await hurdalariYenidenYaz(db, olay, 'bitti');
  await partilerinKirmizisiniGeriKoy(db, olay);
  await partiPaylariniAyir(db, { uretimEmriId: olay.uretimEmriId, kisiId: olay.kisiId });
});
// 5790: bitişi geri alınan operasyon parçasını yeniden sayacaktır.
export const adimYenidenAcildiYansit = (db: Db, olay: { uretimEmriId: number; isEmriId: number; kisiId: number }): Promise<void> =>
  akistan(db, 'emir', () => hurdalariYenidenYaz(db, olay, 'acildi'));
export const emirDagitildiYansit = (db: Db, olay: Ilk<typeof servis.emirDagitildiYansit>): Promise<void> => akistan(db, 'emir', () => servis.emirDagitildiYansit(db, olay));
// 4474: emir adedi azalınca yeni ihtiyacı aşan ayırma çözülür (aynı işlemde).
export const emirAdediDegistiYansit = (db: Db, olay: Ilk<typeof servis.emirAdediDegistiYansit>): Promise<void> => akistan(db, 'emir', () => servis.emirAdediDegistiYansit(db, olay));
// 4474: adet değişiminin koşulu. Emre yolda ya da teslim edilmiş malzeme ya da net sarf varsa true (reddedilen ve iptal teslim sayılmaz).
// kilit: malzemelerin ayırma kilidi artan sırayla önce alınır; aynı kilidi alan ayırma ve kaldırma ile sıraya girer. Yetkiyi çağıran korur.
export async function emreMalzemeCiktiMi(db: Db, emirId: number, malzemeIdleri: readonly number[], kilit: boolean): Promise<boolean> {
  if (kilit) for (const m of [...new Set(malzemeIdleri)].sort((a, b) => a - b)) await sorgular.rezerveKilidi(db, m);
  if ((await sorgular.emirTeslimleri(db, [emirId], [])).some((t) => t.durum !== 'iptal' && t.durum !== 'red')) return true;
  return (await sorgular.emirlerinNetSarfi(db, [emirId])).some((x) => Number(x.miktar) > 0);
}
// 5666: siparişten açılacak emrin alt parçasına kalan stok; yetkiyi çağıran korur.
export { emirlerinBekledigi, yeniIseSerbest, type YeniIsSerbesti, type StoktanKalem } from './servis/yeni-is-serbesti.ts';
export const emirBittiYansit = (db: Db, olay: Ilk<typeof servis.emirBittiYansit>): Promise<void> => akistan(db, 'emir', () => servis.emirBittiYansit(db, olay));
export const ayirmayiGeriVer = (db: Db, olay: Ilk<typeof servis.ayirmayiGeriVer>): ReturnType<typeof servis.ayirmayiGeriVer> => akistan(db, 'emir', () => servis.ayirmayiGeriVer(db, olay));
export const emirIptalYansit = (db: Db, olay: Ilk<typeof servis.emirIptalYansit>): Promise<void> => akistan(db, 'emir', () => servis.emirIptalYansit(db, olay));
export const fasonHareketiYansit = (db: Db, olay: Ilk<typeof servis.fasonHareketiYansit>): Promise<void> => akistan(db, 'fason', () => servis.fasonHareketiniTeslimleYansit(db, olay));
export const fasonSevkiYansit = (db: Db, olay: Ilk<typeof servis.fasonSevkiYansit>): Promise<void> => akistan(db, 'fason', () => servis.fasonSevkiYansit(db, olay));
// 4410: gidiş düzeltmesinin stok reddi iletileri (düzelten modülün testleri ve ekranı aynı metni bekler).
// 4708: siparişin fason sekmesi (kablolama): dönüş kaydının mal kabul numarası; yetki denetlemez.
export { fasonDonusBelgeleri } from './servis/fason-gidis.ts';
export { kalemdenCikanAdet } from './servis/dis-akis.ts';
// 5526: firmada ret edilen parça ve uygunsuzluğu kapanınca serbest kalan adet.
export { firmadakiniRedYap, firmadakiRediBirak, serbestKalanAdet } from './servis/dis-akis.ts';
// Sevk kolisi etiketi (Etiket Merkezi): sevkin kendi lotları; yetkiyi çağıran korur.
export { sevkKalemlerininLotlari } from './servis/sevk-lotlari.ts';
export { gonderiminSiparisKarsiligi } from './servis/giris.ts';
export {
  FASON_TERS_HEDEF_FIRMA,
  FASON_TERS_HEDEF_YOK,
  FASON_TERS_LOT_YOK,
} from './servis/dis-akis.ts';
export const fasonFirmasiSecildiYansit = (db: Db, olay: Ilk<typeof servis.fasonFirmasiSecildiYansit>): Promise<void> =>
  akistan(db, 'fason', () => servis.fasonFirmasiSecildiYansit(db, olay));
export const fasonGidisiDuzeltildiYansit = (db: Db, olay: Ilk<typeof servis.fasonGidisiDuzeltildiYansit>): Promise<void> =>
  akistan(db, 'fason', () => servis.fasonGidisiDuzeltildiYansit(db, olay));
export const urunSevkiYansit = (db: Db, olay: Ilk<typeof servis.urunSevkiYansit>): Promise<string[]> => akistan(db, 'sevk', () => servis.urunSevkiYansit(db, olay));
// Refakat partisi (kart #123): Arkon kart QR'ından (`RP:<id>`) emri ve partiyi okur. Yoksa null; yetki denetlemez, çağıran korur.
// Birleşmiş kolun kartı birleştiği kartı döndürür (kart #126).
export interface RefakatPartisiOzeti {
  id: number; uretimEmriId: number; etiket: string; qr: string; durum: 'acik' | 'iptal';
  // Depodan verilen lot (Etiket Merkezi kartın lot satırını basar, kart #127).
  lotNo: string | null; tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null;
  // 4348 A2: kartın adedi (3337-3 a; eski kartta null; üretim lotunda bölünen ve kaliteye ayrılan düşer, 4694) ve hammaddenin adı, basılı kartta görünür.
  adet: number | null; malzemeAd: string | null;
  // 5702: kartın ham madde lotu; lotsuz kartta partiId null.
  malzemeId: number; partiId: number | null;
  // 4620 D2b: üretim lotu numarası ve doğarken donan MM ve rota revizyonu; eski kartta null. Lotsuz hammaddeden doğan lotta lotNo null.
  uretimLot: UretimLotuKunyesi | null;
}
// Emrin kartları (Arkon kart listesi, kart #156): açık ve birleşmemiş kartlar sırayla; istisna kartı lotsuz gelir. istasyondaSatirVar,
// kartın malzemesi verilen istasyonda duruyor mu. sayilan ve sinir (Soru 132) üretim emirlerinin hesabıdır; null'da sınır gösterilmez.
export interface RefakatKartiOzeti {
  id: number; etiket: string; qr: string; durum: 'acik' | 'iptal'; lotNo: string | null;
  // malzemeNo: kartın malzemesinin katalog numarası (iş emri girdileri bununla tutulur). verilenNet: kart sınırının girdisi (Soru 136 a); verilen ile aynıdır (Soru 137 a), alan Arkon ve üretim emirleri okuduğu için kalır.
  malzemeNo: number; malzemeKod: string | null; malzemeAd: string | null; birim: string | null; verilen: string; verilenNet: string;
  istasyondaSatirVar: boolean; sayilan: number | null; sinir: number | null;
  // 3337-3 a: kartın sabit adedi ve bu adımdaki dağılımı; eski (adetsiz) kartta null.
  adet: number | null; dagilim: KartDagilimi | null;
  uretimLotu: boolean;
}
export async function emrinRefakatKartlari(db: Db, uretimEmriId: number, istasyonId: number | null): Promise<RefakatKartiOzeti[]> {
  const { partiler } = await servis.emrinRefakatPartileri(db, uretimEmriId);
  // 4753: katılmış kolun lotu (rework'ten dönen -W) emrin kartları arasındadır; kolda geçtiği adımlarda yeniden sayılmaz.
  const kolLotlari = await kollarinLotlari(db, uretimEmriId);
  const katildigi = await emirlerinKatildigi(db, kolLotlari.map((l) => l.kolEmriId));
  const katildigiOp = new Map(kolLotlari.map((l) => [l.id, katildigi.get(l.kolEmriId)?.opNo ?? null]));
  const acik = [...partiler.filter((r) => r.durum === 'acik' && r.birlestigi === null), ...await servis.refakatPartileriCevir(db, kolLotlari)];
  // Sınır üretim emirlerinin hesabıdır (Soru 136 a); haritada olmayan kartta (adımsız emir) sayılan ve sınır null kalır.
  const kolda = acik.length === 0 ? new Map<number, number>() : await sorgular.kollardakiAdetler(db, acik.map((r) => r.id));
  // 4736: üretim lotu kendi partisiyle gider; mal kabul lotundan okunan `verilen` onu göstermez, sınır yalnız adedinden gelir.
  const ham = await sorgular.refakatPartileriBul(db, acik.map((r) => r.id));
  const lotlar = new Set(ham.filter((r) => r.uretimLotNo !== null).map((r) => r.id));
  // 4752: hatalı ve hurda lotu stok taşımaz; mal kabul lotu istasyonda olsa da çalışılacak kart sayılmaz (sunucunun lot seçimiyle aynı).
  const calisilan = ham.filter((r) => !karantinaLotuMu(r.uretimLotNo) && !hurdaLotuMu(r.uretimLotNo)).map((r) => r.id);
  const burada = istasyonId === null ? new Set<number>() : await sorgular.istasyondaSatiriOlanKartlar(db, calisilan, istasyonId);
  const sayim = acik.length === 0 ? new Map<number, { sayilan: number; sinir: number | null; dagilim: KartDagilimi | null }>()
    : await refakatKartiSayimlari(db, uretimEmriId, istasyonId, acik.map((r) => ({
      id: r.id, malzemeNo: r.malzemeId, verilen: lotlar.has(r.id) ? null : r.verilen, adet: r.adet, kolda: kolda.get(r.id) ?? 0, katildigiOpNo: katildigiOp.get(r.id) ?? null,
    })));
  return acik.map((r) => ({
    id: r.id, etiket: r.etiket, qr: r.qr, durum: r.durum, lotNo: r.lotNo, malzemeNo: r.malzemeId, malzemeKod: r.malzemeKod, malzemeAd: r.malzemeAd, birim: r.birim, verilen: r.verilen,
    verilenNet: r.verilen,
    istasyondaSatirVar: burada.has(r.id), sayilan: sayim.get(r.id)?.sayilan ?? null, sinir: sayim.get(r.id)?.sinir ?? null,
    adet: r.adet, dagilim: sayim.get(r.id)?.dagilim ?? null, uretimLotu: lotlar.has(r.id),
  }));
}
// Lot bekleyen (istisna) kart da null döner (üretim lotu hariç: lotsuz kaynakla da basılır, 4620 D2b): lotsuz kartla iş açılmaz ve lot satırı basılmaz (Soru 129; Etiket Merkezi isteği BASKA-MODUL-ISTEKLERI'nde).
export async function refakatPartisi(db: Db, id: number): Promise<RefakatPartisiOzeti | null> {
  const r = await sorgular.etkinRefakatPartisiBul(db, id);
  if (r === null) return null;
  const { refakat } = await servis.refakatPartisiOku(db, r.id);
  const uretimLot = await uretimLotuKunyesi(db, refakat.id);
  if (refakat.lotNo === null && uretimLot === null) return null;
  return {
    id: refakat.id, uretimEmriId: refakat.uretimEmriId, etiket: refakat.etiket, qr: refakat.qr, durum: refakat.durum,
    lotNo: refakat.lotNo, tedarikciPartiNo: refakat.tedarikciPartiNo, dokumNo: refakat.dokumNo, sertifikaNo: refakat.sertifikaNo,
    adet: refakat.adet, malzemeAd: refakat.malzemeAd, malzemeId: refakat.malzemeId, partiId: refakat.partiId, uretimLot,
  };
}

// Malzeme fişi (kart #492): Logo modülü değişen fişleri ve satırlarını buradan okur, durumunu çözücüyle verir (bağ `sunucu/kablolama.ts`).
export type {
  FisDegisikligi,
  LogoDurumuSorusu,
  LogoIcinFis,
  MalzemeFisiLogoCozucusu,
} from './malzeme-fisi.ts';
export const malzemeFisiDegisiklikleri = (db: Db, a: { zaman: string | null; id: number; sinir: number }) => malzemeFisi.malzemeFisiDegisiklikleri(db, a);
export const logoIcinMalzemeFisleri = (db: Db, idler: readonly number[]) => malzemeFisi.logoIcinFisler(db, idler);
export const malzemeFisiBasliklari = (db: Db, idler: readonly number[]) => malzemeFisi.fisBasliklari(db, idler);
export const emirlerinMalzemeFisleri = (db: Db, emirIdler: readonly number[]) => malzemeFisi.emirlerinFisKimlikleri(db, emirIdler);
// 4760 D4: devreye alma fişinin Logo durumu ve bekleyen gönderimin kapatılması.
export const devreyeLogoCozucusu = (c: devreyeFisi.DevreyeLogoCozucusu): void => devreyeFisi.devreyeLogoCozucusuKaydet(c);
export const devreyeLogoVazgecici = (c: devreyeFisi.DevreyeLogoVazgecici): void => devreyeFisi.devreyeLogoVazgeciciKaydet(c);
export const malzemeFisiLogoCozucusu = (cozucu: malzemeFisi.MalzemeFisiLogoCozucusu): void => malzemeFisi.malzemeFisiLogoCozucusuKaydet(cozucu);

// Depo çıkışında fason gidiş kaydını üretim emri yazar; bağ sunucu/kablolama.ts'de kurulur.
export { fasonGidisYaziciKaydet } from './servis.ts';
export type { FasonGidisYazici } from './servis.ts';

// Onaylı kapanış (1074 a, 3982): 'izlenebilirlik', 'stok' ve 'fason' maddelerinin çözücüleri (sözleşmedeki KapanisMaddeBilgisi); Üretim Emirleri'ne
// kaydı `sunucu/kablolama.ts` yapar. Tanınmayan emir haritada yoktur (tek emirde null).
export const kapanisIzlenebilirlikDurumlari = kapanis.izlenebilirlikDurumlari;
export const kapanisIzlenebilirlikDurumu = async (db: Db, uretimEmriId: number): Promise<KapanisMaddeBilgisi | null> => (await kapanis.izlenebilirlikDurumlari(db, [uretimEmriId])).get(uretimEmriId) ?? null;
export const kapanisStokDurumlari = kapanis.stokDurumlari;
export const kapanisStokDurumu = async (db: Db, uretimEmriId: number): Promise<KapanisMaddeBilgisi | null> => (await kapanis.stokDurumlari(db, [uretimEmriId])).get(uretimEmriId) ?? null;
export const kapanisFasonDurumlari = kapanis.fasonDurumlari;

// Genel arama (Ctrl K, kart 1234): parti/lot ve depo konumu kaynakları; çekirdek bu adla bulur.
export { kayitAramaKaynaklari } from './kayit-aramasi.ts';

// Markalı kimlik pilotu (ADR 0025 kural 8, 1580): çağıran modül malzeme kimliğini bu dönüştürücüyle markalar.
export type { MalzemeKimligi } from '#paylasilan/sozlesme/kimlikler.ts';
export { malzemeKimligi } from '#paylasilan/sozlesme/kimlikler.ts';
export { malzemeKartiIzleri } from './sorgular.ts';
// 4359: silinemeyen kartın stok hareketi sayısı (malzemeler kablolamadan okur; yetkiyi malzemeler süzer).
export { malzemeKartiKullanimi } from './kart-kullanimi.ts';

// Hazırlık matrisinin malzeme maddesi (2146-1 a, yalnız uyarır): iş emrinin stoklanan her girdisinin serbest stoğu var mı (miktar değil
// varlık). Girdisi olmayan adımda madde gerekmez. 3764 a: yalnız iş emrinin istasyonundaki stok sayılır; sayım da yalnız oradan düşer
// (kart 3340), depodaki stok "Tamam" gösterilirken sayım reddediliyordu. İstasyonu belli olmayan iş emrinde madde eksik kalır.
// Bağı kablolama.ts kurar; yetki denetlemez.
export async function isEmriMalzemeHazirliklari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, { durum: 'yok' | 'tamam'; secildi: boolean }>> {
  const planlar = await isEmriPlanBilgileri(db, isEmriIdleri);
  const bilgiler = await servis.adimBilgileri(db, [...planlar.keys()]);
  const kartlar = await malzemeOzetleri(db, [...new Set([...bilgiler.values()].flatMap((b) => b.girdiler.map((g) => g.malzemeNo)))]);
  const konumlar = new Map((await sorgular.istasyonKonumlari(db, [...new Set([...planlar.values()].flatMap((p) => (p.istasyonId === null ? [] : [p.istasyonId])))])).map((k) => [k.istasyonId, k.konumId]));
  // 4337: üste birleşmiş kolun partisi üstün girdisidir (4335 D2); hazırlık onu da sayar.
  const kollar = await emirlerinBirlesmisKollari(db, [...planlar.values()].map((p) => p.uretimEmriId));
  const elle = await servis.elleVerilenleriOku(db, [...new Set([...planlar.values()].map((p) => p.uretimEmriId))]);
  const sonuc = new Map<number, { durum: 'yok' | 'tamam'; secildi: boolean }>();
  const anahtarlar: (sorgular.GirdiKaynagiAnahtari & { isEmriId: number; uretimEmriId: number })[] = [];
  for (const [id, p] of planlar) {
    const girdiler = [...new Set((bilgiler.get(id)?.girdiler ?? []).map((g) => g.malzemeNo))].filter((m) => stoklanirMi(kartlar.get(m)?.tur ?? ''));
    if (girdiler.length === 0) { sonuc.set(id, { durum: 'yok', secildi: false }); continue; }
    const konumId = p.istasyonId === null ? undefined : konumlar.get(p.istasyonId);
    const beklenen = girdiler.filter((m) => !servis.birAdetElleVerildi(bilgiler.get(id)!, m, elle.girdi(p.uretimEmriId, m)));
    sonuc.set(id, { durum: konumId === undefined && beklenen.length > 0 ? 'yok' : 'tamam', secildi: true });
    if (konumId === undefined) continue;
    for (const malzemeId of beklenen) anahtarlar.push({ isEmriId: id, malzemeId, statuId: null, uretimEmriId: p.uretimEmriId, kollar: kollar.get(p.uretimEmriId) ?? [], istasyonKonumId: konumId });
  }
  const satirlar = await uretimGirdiKaynaklariToplu(db, anahtarlar, 0, false, true);
  // 4866: başka emir için getirilen hammadde bu emri hazır göstermez.
  const istasyonda = await servis.emreDusenHammadde(db, anahtarlar.map((a, n) => ({ malzemeId: a.malzemeId, emirler: [a.uretimEmriId, ...(a.kollar ?? [])], kaynaklar: satirlar[n]! })));
  for (const [n, a] of anahtarlar.entries()) if (istasyonda[n]!.every((k) => binde(k.serbest) <= 0n)) sonuc.set(a.isEmriId, { durum: 'yok', secildi: true });
  return sonuc;
}

// 2426: satın almanın dış operasyon listesi mal kabul formunu doldurur: firmanın fason kutusu. Salt okur, konum açmaz;
// açılmamış firma haritada yoktur. Boş dizide sorgu atılmaz.
export async function firmaFasonKonumlari(db: Db, firmaIdler: readonly number[]): Promise<Map<number, number>> {
  const m = new Map<number, number>();
  for (const f of new Set(firmaIdler)) {
    const id = await sorgular.firmaKonumu(db, f, 'fason');
    if (id !== null) m.set(f, id);
  }
  return m;
}

// 3980: fason adımından dönen kart (satın almanın fason ön talebi uygulanan parçayı buradan alır; bağ sunucu/kablolama.ts'te).
export const fasonDonenKartlari = (db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number>> => servis.fasonDonenKartlari(db, isEmriIdleri);

// 2902: Fabrika Haritası'nda yeni bölüm açıldı (bağ sunucu/kablolama.ts'te): açan kişide stok.harita-yaz varsa bölümün deposu açılır.
export const haritaKaydiYansit = (db: Db, _olay: { salonIdler: readonly number[]; kisiId: number }) => servis.haritaKaydiYansit(db);
export const bolumAcildiYansit = (db: Db, olay: { salonId: number; kod: string; islemler: readonly string[] }): Promise<void> => servis.bolumAcildiYansit(db, olay);
// 2902 (karar 2903 a): istasyon açıldı (bağ sunucu/kablolama.ts'te): aktif istasyonun stok konumu hemen açılır.
export const istasyonAcildiYansit = (db: Db, olay: { istasyonId: number; ad: string; aktif: boolean }): Promise<void> => servis.istasyonAcildiYansit(db, olay);
export const istasyonSilinecekYansit = (db: Db, olay: { istasyonId: number }): Promise<void> => servis.istasyonSilinecekYansit(db, olay);
// 3202 (Risk K2, K3): Fabrika Haritası'nın 3B model listesi için haritadaki bir göze bağlı aktif konumda sıfırdan büyük bakiyesi olan
// malzemelerin kimlikleri (idler null: hepsi; verilirse yalnız onların içinden); miktar ve yer dönmez. Yetki denetlemez; bağı kablolama.ts kurar.
export const haritaStokluMalzemeleri = (db: Db, idler: readonly number[] | null): Promise<number[]> => sorgular.haritaStokluMalzemeleri(db, idler);
// 3230 a (Risk K2, K5): Fabrika Haritası'nda silinecek rafın gözlerinde silmeyi durduran stok bağı: malzeme (sıfırdan büyük bakiye) ya da
// açık iş (bekleyen sayım farkı, süren toplama, yoldaki teslim, sepet). Yalnız engeli olan göz döner; malzeme adı ve miktarı dönmez.
// Bağlı konumları işlem sonuna kadar kilitler. Yetki denetlemez; bağı kablolama.ts kurar.
export const gozSilmeEngelleri = async (db: Db, gozIdler: readonly number[]): Promise<{ gozId: number; engel: 'malzeme' | 'acik-is' }[]> =>
  gozIdler.length === 0 ? [] : (await sorgular.gozSilmeEngelleri(db, gozIdler)).flatMap((e) => [
    ...(e.malzeme ? [{ gozId: e.gozId, engel: 'malzeme' as const }] : []),
    ...(e.acikIs ? [{ gozId: e.gozId, engel: 'acik-is' as const }] : []),
  ]);

// 3345 a: Logo satış iade irsaliyesinin CORE karşılığı; irsaliye numarası -> iade mal kabulü. Boş dizide sorgu atılmaz.
export async function iadeMalKabulleri(db: Db, irsaliyeNolar: readonly string[]): Promise<Map<string, { id: number; no: string }>> {
  if (irsaliyeNolar.length === 0) return new Map();
  return new Map((await sorgular.iadeMalKabulleri(db, irsaliyeNolar)).map(({ irsaliyeNo, ...x }) => [irsaliyeNo, x]));
}

// 3390: satın alma sipariş satırlarının irsaliye ve parti belgeleri (Ortak Dosyalar hazır listesi). Yetki denetlemez: çağıran,
// irsaliyeyi mal kabul irsaliye ucunun, parti belgesini parti belge ucunun okuma işlemiyle süzer (indirme o uçlardandır).
export interface SiparisIrsaliyesi { malKabulId: number; malKabulNo: string; belgeId: number; ad: string }
export interface SiparisPartiBelgesi { partiId: number; lotNo: string | null; belgeId: number; ad: string; revKodu: string | null }
export async function siparisSatirlarininBelgeleri(
  db: Db, satirIdler: readonly number[],
): Promise<{ irsaliyeler: SiparisIrsaliyesi[]; partiBelgeleri: SiparisPartiBelgesi[] }> {
  if (satirIdler.length === 0) return { irsaliyeler: [], partiBelgeleri: [] };
  const satirlar = await sorgular.siparisSatirKabulleri(db, satirIdler);
  const kabuller = new Map(satirlar.map((x) => [x.malKabulId, x.malKabulNo]));
  const partiler = new Map(satirlar.flatMap((x) => (x.partiId === null ? [] : [[x.partiId, x.lotNo] as const])));
  const irsaliye = await servis.malKabullerinIrsaliyeleri(db, [...kabuller.keys()]);
  const parti = await servis.partiBelgeleri(db, [...partiler.keys()]);
  return {
    irsaliyeler: [...kabuller].flatMap(([malKabulId, malKabulNo]) => (irsaliye.get(malKabulId) ?? []).map((b) => ({ malKabulId, malKabulNo, belgeId: b.id, ad: b.ad }))),
    partiBelgeleri: [...partiler].flatMap(([partiId, lotNo]) => (parti.get(partiId) ?? []).map((b) => ({ partiId, lotNo, belgeId: b.id, ad: b.ad, revKodu: b.revKodu ?? null }))),
  };
}

// 3390-2: emre sarf edilen partilerin belgeleri (Ortak Dosyalar hazır listesi). Yetki denetlemez; çağıran parti belge ucunun okuma
// işlemiyle süzer, indirme o uçtandır.
export async function emrinPartiBelgeleri(db: Db, emirId: number): Promise<SiparisPartiBelgesi[]> {
  const partiler = new Map((await sorgular.emrinPartileri(db, emirId)).flatMap((x) => (x.partiId === null ? [] : [[x.partiId, x.lotNo] as const])));
  if (partiler.size === 0) return [];
  const parti = await servis.partiBelgeleri(db, [...partiler.keys()]);
  return [...partiler].flatMap(([partiId, lotNo]) => (parti.get(partiId) ?? []).map((b) => ({ partiId, lotNo, belgeId: b.id, ad: b.ad, revKodu: b.revKodu ?? null })));
}
// 3429-3 F2: satış siparişinin "Stoktan" kalemleri için depoya ayırma isteği; onay, onay geri alma, iptal ve yeni sürümde çağrılır
// (kablolama.ts). Sipariş verisini çağıran verir; yetkiyi siparişin komutu korur.
export const siparisAyirmalariniEsitle = (db: Db, kisiId: number, g: servis.SiparisAyirmaGirdisi) => servis.siparisAyirmalariniEsitle(db, kisiId, g);
export type { SiparisAyirmaGirdisi } from './servis.ts';
// 4895: sipariş adedi penceresinin okuması; yazmaz.
export const siparisSatirininAyirmasi = (db: Db, siparisSatiriId: number) => servis.siparisSatirininAyirmasi(db, siparisSatiriId);

// ---- Takımhane (kart 3613) -----------------------------------------------------------------------------------------------------
// Takım bakiyesi Stok'tadır; Takımhane yalnız bu işlevlerle okur ve çıkış, iade yazar. Yetkiyi çağıran korur.
export type { KonumTurToplami, AlandakiTakim, EmirAparatCikisi } from './sorgular.ts';
export const konumlardakiMalzemeler = (db: Db) => sorgular.konumlardakiMalzemeler(db);
export const emirAparatCikislari = (db: Db, malzemeIdler: readonly number[]) => sorgular.emirAparatCikislari(db, malzemeIdler);
// 4090 Yerleşim: kişi ve tezgâh konumlarına giren ve dönen kapanmış teslimler, alındıkları sırayla (emirleriyle). Yetki denetlemez.
export type { AlanTeslimOlayi } from './sorgular.ts';
export const alanTeslimOlaylari = (db: Db, malzemeIdler: readonly number[]) => sorgular.alanTeslimOlaylari(db, malzemeIdler);
export const takimKonumTurToplamlari = (db: Db, malzemeIdler: readonly number[]) => sorgular.malzemeKonumTurToplamlari(db, malzemeIdler);
export const kullanilabilirRafAdetleri = (db: Db, malzemeIdler: readonly number[]) => sorgular.kullanilabilirRafAdetleri(db, malzemeIdler);
export const saglamTakimAdetleri = (db: Db, malzemeIdler: readonly number[]) => sorgular.saglamTakimAdetleri(db, malzemeIdler);
// Emir takım listesi (4958): raftan toplanabilecek adet, istasyonlarda duran ve henüz alınmamış adet.
export const toplanabilirGozler = (db: Db, malzemeIdler: readonly number[]) => sorgular.toplanabilirGozler(db, malzemeIdler);
export type { YoldakiTakim } from './sorgular.ts';
export const istasyonTakimlari = (db: Db, malzemeIdler: readonly number[]) => sorgular.istasyonTakimlari(db, malzemeIdler);
export const yoldakiTakimlar = (db: Db, malzemeIdler: readonly number[]) => sorgular.yoldakiTakimlar(db, malzemeIdler);
export const alandakiTakimlar = (db: Db, malzemeIdler: readonly number[]) => sorgular.alandakiTakimlar(db, malzemeIdler);
export const takimEsikleri = (db: Db, malzemeIdler: readonly number[]) => sorgular.takimEsikleri(db, malzemeIdler);
export type { TakimCikisi, TakimIadesi, TakimTasimasi, TakimYeri } from './servis/takim.ts';
export const takimCikisi = (db: Db, kullanici: Kullanici, g: servis.TakimCikisi) => servis.takimCikisi(db, kullanici, g);
export const takimIadesi = (db: Db, kullanici: Kullanici, g: servis.TakimIadesi) => servis.takimIadesi(db, kullanici, g);
// 4968: bileme bekleyen, bilemedeki ve hurdaya ayrılmış takımın yerleri ve taşınması. Yetkiyi uç ister, taşıma ayrıca doğrular.
export const tasinabilirTakimlar = (db: Db, malzemeIdler: readonly number[]) => servis.tasinabilirTakimlar(db, malzemeIdler);
export const takimTasi = (db: Db, kullanici: Kullanici, g: servis.TakimTasimasi) => servis.takimTasi(db, kullanici, g);
export const yazilmisKomut = (db: Db, kullanici: Kullanici, kaynakKimligi: string) => servis.yazilmisKomut(db, kullanici, kaynakKimligi);
// 3762: takımın raf gözleri, göz seçimi ve gözüne göre açılış ya da kör sayım. Yetki denetlemez; uç korur (açılış stok.giris, sayım stok.sayim).
export type { TakimGozu, RafGozu } from './sorgular.ts';
export type { GozTuru, TakimGirisi, TopluSatir, TopluSatirSonucu } from './servis/takim.ts';
export const takimGozleri = (db: Db, malzemeIdler: readonly number[]) => sorgular.takimGozleri(db, malzemeIdler);
export const aktifRafGozleri = (db: Db, metin: string | null, sinir = 300) => sorgular.aktifRafGozleri(db, metin, Math.min(Math.max(1, sinir), 1000));
export const takimGozTuru = (db: Db, malzemeId: number, konumId: number) => servis.gozTuru(db, malzemeId, konumId);
export const takimAcilisi = (db: Db, kullanici: Kullanici, g: servis.TakimGirisi) => servis.takimAcilisi(db, kullanici, g);
export const takimSayimi = (db: Db, kullanici: Kullanici, g: Omit<servis.TakimGirisi, 'istekKimligi'>) => servis.takimSayimi(db, kullanici, g);
export const takimTopluDenetle = (db: Db, satirlar: readonly servis.TopluSatir[]) => servis.takimTopluDenetle(db, satirlar);
// 4090 Geçmiş: kartın son hareketleri uçlarının ad ve türüyle (en çok 50). Yetki denetlemez.
export type { KartHareketi, KartHareketiUcu } from './servis/takim.ts';
export const kartHareketleri = (db: Db, malzemeId: number, sinir = 30) => servis.kartHareketleri(db, malzemeId, sinir);
export const takimTopluYaz = (db: Db, kullanici: Kullanici, g: Parameters<typeof servis.takimTopluYaz>[2]) => servis.takimTopluYaz(db, kullanici, g);
export type { IadeDurumu } from './kurallar.ts';
// 4248 G2: üretim akışı listesinin Malzeme ve Stok satırları (akış modülü birleştirir).
export {
  type AdimRotaYeri,
  adimGirdisi,
  adimNeredenYerleri,
  adimRotaYerleri,
  adimYerOzetleri,
  akisGonderilecek,
  akisHedefKonumlari,
  akisKartNolari,
  akisKonumlariOku,
  istasyonKonumuOku,
  kartAkisSatirlari,
  stokAkisKayitlari,
} from './uretim-akisi.ts';
export type {
  AdimAnahtari,
  AdimGirdisi,
  AdimYerOzeti,
  AkisDuzeltBilgisi,
  KartAkisSatiri,
  StokAkisKonumu,
  StokAkisSatiri,
  StokAkisTuru,
  StokAkisYeri,
} from './uretim-akisi.ts';
// 4298 (Risk n2): istasyonunda parçası olan adımlar: girdisi sarf edilmiş, istasyona istek teslim alınmış ya da girdi istasyonda serbest.
// Üretim emirleri bekleyen adımı dış kontrole (kaynaksız) çevirirken bunu sorar. Yetki denetlemez.
export async function istasyondaParcaOlanAdimlar(db: Db, adimlar: readonly akis.AdimAnahtari[]): Promise<Set<number>> {
  const ozet = await akis.adimYerOzetleri(db, adimlar);
  return new Set([...ozet].flatMap(([id, y]) => (
    y.giren?.miktar != null || y.neredenIstek?.durum === 'alindi' || (y.nereden !== null && y.nereden.id === y.istasyonKonumId) ? [id] : [])));
}
// 4404: teslimde basılan malzeme etiketinin değerleri (Etiket Merkezi basar). Olmayan kimlik sonuçta yoktur. Yetki denetlemez.
export {
  type TeslimEtiketi,
  type UretimEtiketi,
  teslimEtiketleri,
  uretimEtiketleri,
} from './servis/teslim-etiketi.ts';
// 5702: etikette yazan ham madde lotları (Etiket Merkezi basar). Yetki denetlemez.
export { etiketHammaddeleri, type EtiketParcasi } from './servis/etiket-hammadde.ts';
export { malzemelerinAyrilanlari };
export { iadelerinAsilLotlari, lotlarinIsleri } from './servis/etiket-baglari.ts';
export { hammaddeHali, uretimYeriMi, type EtiketHammaddesi, type HammaddeHali, type HammaddeLotu } from './etiket-hammadde-kurallar.ts';
export { hataliParcaLotuMu } from './malzeme-karti-kurallar.ts';
// 5346 D5: terminaldeki hatalı parçanın etiketi basıldı mı (Etiket Merkezi).
export { hataliEtiketHaliCozucusuKaydet as hataliEtiketHaliCozucusu, type HataliEtiketHaliCozucusu } from './servis/hatali-parcalar.ts';
// 4706: üretim lotunun malzeme kartı ve kâğıdının basıldığını söyleyen çözücü (Etiket Merkezi).
export {
  type MalzemeKarti,
  type MalzemeKartiBasimCozucusu,
  malzemeKartiBasimCozucusuKaydet as malzemeKartiBasimCozucusu,
  malzemeKartiEngelleri,
  malzemeKartiHalleri,
  uretimLotlarininEtiketleri,
  type MalzemeKartiEngeli,
  type MalzemeKartiHali,
  malzemeKartlari,
} from './servis/malzeme-karti.ts';
// 4404: etiketi Basılacaklar'da bekleyebilecek teslimler: istasyona ya da (4871) depoya giden, yoldaki, `baslangic`tan sonra gönderilen. Yetki denetlemez.
export const etiketTeslimleri = (db: Db, baslangic: string): Promise<sorgular.EtiketTeslimiHam[]> => sorgular.etiketTeslimleri(db, baslangic, FASON_ICIN_TASINDI);
// 4652 D2: etiketi Basılacaklar'da bekleyebilecek teslimsiz üretim etiketleri (`baslangic`tan sonra açılan). Yetki denetlemez.
export const etiketUretimEtiketleri = (db: Db, baslangic: string): Promise<sorgular.UretimEtiketiHam[]> => sorgular.etiketUretimEtiketleri(db, baslangic);
// 4596 D2: malzeme kartı onaylanınca açılış sayımının o karttaki bekleyen palet satırları stoğa girer (kart onayıyla aynı işlem; bağ
// kablolamada). Tutmayan satır nedeniyle bekler, onayı düşürmez. Yetki denetlemez (onay yetkisi malzemelerde).
export { acilisBekleyenleriYaz, acilisEtiketleri, type AcilisEtiketi } from './servis/acilis.ts';
// 4596 D4: açılış sayımı Logo farkı için ambar aynası (logo modülü kablolamada bağlar).
export { acilisLogoAynaCozucusuKaydet as acilisLogoAynaCozucusu } from './servis/acilis.ts';
// 4596 M10: açılış paletinin etiketi basıldı mı (Etiket Merkezi defteri), kablolamayla.
export {
  type AcilisBasimCozucusu,
  acilisBasimCozucusuKaydet as acilisBasimCozucusu,
} from './servis/acilis.ts';

// 4620 D7d2b: kartların yürürlükteki parça (MM) revizyonu, serbestRevizyonlari ile aynı çözücüden; çözücü bağlı değil ya da hata verirse
// boş harita (eşleşme yok). Yetki denetlemez.
export async function yururlukteParcaRevizyonlari(db: Db, malzemeIdler: readonly number[]): Promise<Map<number, string>> {
  const tekil = [...new Set(malzemeIdler)];
  if (tekil.length === 0) return new Map();
  try { return await yururluktekiRevizyonlar(db, tekil); } catch { return new Map(); }
}

// 4620 D7d1 (8 a): kartın serbest stoğu yürürlükteki parça revizyonuna göre: aynı, farklı ve revizyonu bilinmeyen (boş revizyonlu ya da
// partisiz). Üçünün toplamı malzemeStokDurumlari'nın serbestidir. Yürürlükteki revizyon değişiklik yönetiminin kayıtlı çözücüsünden bir kez
// okunur ve mal kabuldeki gibi boşluk ve büyük-küçük harf gözetmeden karşılaştırılır; çözücü bağlı değilse ya da hata verirse (Risk 2) yururlukte null ve bütün serbest "aynı" sayılır (bugünkü sayı). Serbest bakiyesi
// olmayan kart haritada yoktur. Yetki denetlemez; okuma yetkisini çağıran korur.
export interface SerbestRevizyonu { yururlukte: string | null; ayni: string; farkli: string; farkliRevizyonlar: string[]; bilinmiyor: string }
export async function serbestRevizyonlari(db: Db, malzemeIdler: readonly number[]): Promise<Map<number, SerbestRevizyonu>> {
  const tekil = [...new Set(malzemeIdler)];
  if (tekil.length === 0) return new Map();
  const satirlar = await sorgular.serbestRevizyonBakiyeleri(db, tekil);
  if (satirlar.length === 0) return new Map();
  let yururlukte: Map<number, string>;
  try { yururlukte = await yururluktekiRevizyonlar(db, [...new Set(satirlar.map((s) => s.malzemeId))]); } catch { yururlukte = new Map(); }
  const toplam = new Map<number, { ayni: bigint; farkli: bigint; farkliRevizyonlar: string[]; bilinmiyor: bigint }>();
  for (const s of satirlar) {
    const t = toplam.get(s.malzemeId) ?? { ayni: 0n, farkli: 0n, farkliRevizyonlar: [], bilinmiyor: 0n };
    const rev = yururlukte.get(s.malzemeId);
    const m = binde(s.miktar);
    if (rev === undefined) t.ayni += m;
    else {
      const uyusmuyor = revizyonUyusmuyor(s.revizyon, rev);
      if (uyusmuyor === null) t.bilinmiyor += m;
      else if (!uyusmuyor) t.ayni += m;
      else { t.farkli += m; if (m > 0n) t.farkliRevizyonlar.push(s.revizyon!); }
    }
    toplam.set(s.malzemeId, t);
  }
  return new Map([...toplam].map(([id, t]) => [id, {
    yururlukte: yururlukte.get(id) ?? null, ayni: bindenMetin(t.ayni), farkli: bindenMetin(t.farkli), farkliRevizyonlar: t.farkliRevizyonlar, bilinmiyor: bindenMetin(t.bilinmiyor),
  }]));
}

// 4620 D7d3: emri açık olmayan stoklu üretim lotları ve lota ait bağlama engeli (D7d2 MRP okur; hedef emre bağlı koşullar çağıranda).
export { emrinHazirlananLotuVar, sahipsizLotHalleri, sahipsizUretimLotlari } from './servis/uretim-lotu.ts';
// 4985: bitmiş işten artan, üretim lotunda olmayan parça; onay beklerken ihtiyaçtan düşer. Okuma yetkisini çağıran korur.
export { artanIhtiyacParcalari } from './servis/artan-ihtiyac.ts';
// 5459: işin harcadığı müşteri malının sahipleri (emir -> firmalar); müşteri malı harcamamış iş haritada yoktur.
export { uretimlerinSahipleri } from './servis/parti-sahibi.ts';
// 5546: rota uygulanırken başka işten verilmiş parçanın adımları ve karşılığı kalmayan onay isteği. Yetki denetlemez.
export { rotasiUygulananIsinIstekleri } from './servis/artan-istegi.ts';
export { artanlarinIsleri, artanlarinYeri, verilmisParcaliAdimlar } from './servis/beklenen-hal.ts';
export type { ArtanParca, UyanIs } from './servis/beklenen-hal.ts';

// 4705: operatörün iş panosu (Arkon). İstasyonların iş malzemeleri, onlara yoldaki teslimler ve emirlerin
// istasyonlardan çıkanı; sorgu sayısı emirle büyümez (taşınanın statü çözücüsü dışında). Yetki (stok.istek) ve iş merkezi kapsamı denetlenmez, çağıran korur.
export { istasyonlarinIsMalzemeleri, type IstasyonIsMalzemesi } from './servis/uretim.ts';
export type { IstasyondanCikanTeslim, IstasyonEmirTeslimi } from './sorgular.ts';
export const istasyonlaraYoldaki = (db: Db, istasyonIdleri: readonly number[]): Promise<sorgular.IstasyonEmirTeslimi[]> =>
  (istasyonIdleri.length === 0 ? Promise.resolve([]) : sorgular.istasyonlaraYoldaki(db, istasyonIdleri));
export const istasyonlardanEmirTeslimleri = (db: Db, emirIdleri: readonly number[]): Promise<sorgular.IstasyondanCikanTeslim[]> =>
  (emirIdleri.length === 0 ? Promise.resolve([]) : sorgular.istasyonlardanEmirTeslimleri(db, emirIdleri));
// 4698: işlenmiş parçanın stoktaki miktarından adedi (parcaBirimi: bir parça kaç birim).
export { emirlerinParcaBirimleri, parcaBirimi } from './servis/uretim.ts';
// 4961: üretim girişi tablosunun yazması; seri numarasıyla hurdaya ayrılan parça da bu yoldan yazılır. Uç yetkisini çağıran arar.
export { uretimGirisiniKaydet, uretimGirisiniKontrolEt } from './servis/uretim-girisi-yaz.ts';

// Sistem Merkezi (5110): stok uyuşmazlığının geliştirme paketi ve menüdeki sayısı. Yetki denetlemez, çağıran uç denetler.
export const defterFarkDokumu = (db: Db) => servis.defterFarkDokumu(db);
export const defterFarkiSayisi = async (db: Db): Promise<number> => (await sorgular.sonDefterKarsilastirmasi(db))?.farkSayisi ?? 0;

// 4970: Denetim Kaydı'nda kaydın görünen numarası; yetki denetlemez, çağıran uç denetler.
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';

export { parcaSahibiAyariDegisti } from './pay-gece.ts';
// 5415: deponun teslim almadığı bırakmalar; kademeli uyarı kablolamadan okur.
export type { TeslimBekleyenBirakma } from './servis.ts';
export const teslimBekleyenBirakmalar = (db: Db): Promise<servis.TeslimBekleyenBirakma[]> => servis.teslimBekleyenBirakmalar(db);
// 5563 (gölge): tutulan parçayı hangi kaydın tuttuğu. Yazımlar stok işlemini düşürmez; hiçbir sonuç bu kaydı okumaz.
export type { KapanisEnCok } from './tutan-gece-kurallar.ts';
export { tutmaHareketiniYaz, tutmaKapanisiniYaz, tutmaDonusumunuYaz, dilimleriIsle } from './servis/tutan.ts';
export type { HareketOlayi as TutmaHareketOlayi, Hukum as TutanHukmu, TutanTuru } from './tutan-kurallar.ts';
