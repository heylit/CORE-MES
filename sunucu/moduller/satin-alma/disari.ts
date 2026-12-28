import { randomUUID } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import { VARSAYILAN_ONAY_LIMITLERI } from './kurallar.ts';
import { kartAyrintisiSemasi, type KartAyrintisi } from '#paylasilan/sozlesme/satin-alma.ts';
import * as servis from './servis.ts';
import * as sorgu from './sorgular.ts';
import { fasonSiparisTarihiSec, kabulSiniriMetni, onayliTalepGelisi, tedarikAsamasi } from './kurallar.ts';
import type { FasonSiparisTarihi, TedarikAsamasi } from './kurallar.ts';
// 1237: Ctrl K genel aramasının talep ve sipariş kaynakları; çekirdek ad kuralıyla bulur (1233).
export { kayitAramaKaynaklari } from './arama/kaynaklar.ts';
// Stok modülünün mal kabul belgesi teslim bekleyen sipariş satırlarını buradan okur (fiyatsız; SAT-37).
export { siparisSatirlari, siparisVerilisleri } from './servis.ts';
export type { SiparisSatiriOkuma as SiparisSatiri } from './sorgular.ts';
// SH1 a: stok mal kabul işleminin içinde teslimi yazar, mal kabul düzeltilince geri alır. Çağıranın işlemini kullanır, yetki
// denetlemez (stok ucunda); hata UygulamaHatasi'dır (422 geçersiz, 409 aynı mal kabul satırı ikinci kez), stok işlemi geri sarar.
export { siparisNetTeslimleri, teslimDuzeltmesiniBitir, teslimIsle, teslimleriGeriAl, type TeslimDuzeltmesi } from './servis.ts';
// 4839: yanlış birimle yazılmış eski fason teslimleri (stok, Eski kayıtlar).
export { siparisTeslimleriniKilitle, teslimKayitlari, teslimleriDuzelt } from './servis.ts';
export type { TeslimKaydi } from './sorgular.ts';
// 4829: Kalite Merkezi'nin Red kararı iade edilen lotun siparişteki karşılığını okur ve eksi teslimi yazar.
export { iadeBeklentileri, iadeHazirla, type IadeYazimi } from './servis.ts';
// 4827: siparişten fazla gelen satırlar, fazlayı oluşturan teslimler ve "Fazla doğru" kaydı.
export { ayniBildirimler, onaylananFazlalariYaz, siparisFazlalari, siparisFazlasiniKabulEt, type SiparisFazlasi } from './fazla.ts';
export { FAZLA_DEGISTI, FAZLA_YOK } from './fazla-kurallar.ts';
// Stok değeri: malzemenin en son teslim alınan satın alma fiyatı (teklif birim fiyatı, para birimi, TRY karşılığı ve teslim zamanı).
export { ortalamaAlisFiyatlari, siparisBirimFiyatlari, sonAlisFiyatlari, type SiparisBirimFiyati } from './servis.ts';
// Plan motoru: açık satın alma siparişinde gelecek malzemenin kalan miktarı ve beklenen gelişi (termin sırasıyla, tarihsiz en sonda).
// Yetki denetlemez; fiyat yok. Tedarikçi adını ve sipariş numarasını gösteren çağıran kendi okuma yetkisini denetler.
export { malzemeGelisTarihleri } from './servis.ts';
export type { MalzemeGelisi } from './servis.ts';
// 3256-2: onaylanmış, siparişi verilmemiş talep kalemleri plana gelecek malzeme olarak girer (malzemeGelisTarihleri ile aynı biçim; numara
// talep numarasıdır). Geliş bugün + kararın teklifindeki termin günü, termin günü yoksa boş (onayliTalepGelisi). Yetki denetlemez; fiyat yok.
export async function onayliTalepGelisleri(db: Db, malzemeNolar: readonly number[], bugun: string): Promise<Map<number, servis.MalzemeGelisi[]>> {
  const m = new Map<number, servis.MalzemeGelisi[]>();
  const tekil = [...new Set(malzemeNolar)];
  if (tekil.length === 0) return m;
  for (const x of await sorgu.onayliTalepKalemleriOku(db, tekil)) {
    m.set(x.malzemeNo, [...(m.get(x.malzemeNo) ?? []), { tarih: onayliTalepGelisi(bugun, x.terminGun), miktar: servis.sade(x.miktar), birim: x.birim, siparisNo: x.talepNo, satirId: x.satirId, tedarikciAdi: x.tedarikciAdi }]);
  }
  return m;
}
export type { OrtalamaAlisFiyati, SonAlisFiyati } from './servis.ts';
// 533 a: malzemenin tedarik termini (sahibi satın alma). Plan termini okur; satırı olmayan malzeme haritada yoktur (termin
// bekliyor). Plan "olması gereken" tarihi tam liste olarak yazar (listede olmayanın gereken tarihi boşalır, sürüm artmaz).
// Yetki denetlemez; çağıranın işlemini kullanır. Termin girişi uçtandır (POST /satin-alma-tedarik-terminleri/kaydet).
export { tedarikIhtiyaclariniYaz, tedarikTerminleri } from './servis.ts';
// 898 a, 902 a: plan canlıya alınınca malzeme eksiğini tam liste olarak yazar (listede olmayan silinir); satın alma okurken açık sipariş ve
// açık talebi düşer, kalanı "Plan ihtiyacı" ön talebidir. Yetki denetlemez; çağıranın işlemini kullanır.
export { planIhtiyaclariniYaz } from './servis.ts';
export type { TedarikTermini } from '#paylasilan/sozlesme/satin-alma.ts';
// SAT-77: malzemenin uygulanan kg fiyatı ve stok biriminin birim fiyatı (TRY karşılığıyla); fiyatı ya da birim ağırlığı olmayan değer null. Yetki denetlemez.
export { degerlemeKgFiyatlari, malKabulFiyatlari, malzemeBirimFiyatlari, malzemeKgFiyatlari, type DegerlemeKgFiyati } from './servis.ts';
export type { MalzemeKgFiyati } from './servis.ts';
// 2891-1: stok biriminin bir birimi kaç kg (kg 1; uzunluk ve alan stoklu kartta null; öteki birimde parça ağırlığı). Saf.
export { stokBirimiBasinaKg } from './kurallar.ts';
// #205 karar 1: Logo bağlantısı siparişi, düzenlemesini, kapatmasını ve iptalini buradan alır, sonucu buraya yazar. Yetki denetlemez, çağıranın işlemini kullanır.
export {
  logoyaBekletmeGidecekSiparisler, logoyaGidecekSiparisler, logoyaGuncellemeGidecekSiparisler, logoyaIptalGidecekSiparisler, logoyaKapatmaGidecekSiparisler,
  siparisLogoBekletmeSonucu, siparisLogoGuncellemeSonucu, siparisLogoIptalSonucu, siparisLogoKapatmaSonucu, siparisLogoSonucu,
} from './servis.ts';
export type { LogoyaBekletmeGidecekSiparis, LogoyaGidecekSiparis, LogoyaGuncellemeGidecekSiparis, LogoyaKapatmaGidecekSiparis } from './servis.ts';
// #205 S3 b (kart #790): Logo bağlantısı onaylı talep fişini ve sipariş satırının karşılamasını buradan alır, sonucu buraya yazar.
export { karsilamaLogoSonucu, logoyaGidecekKarsilamalar, logoyaGidecekTalepler, talepLogoSonucu, talepLogoyaGonderilmeyecek } from './servis.ts';
export type { LogoyaGidecekKarsilama, LogoyaGidecekTalep } from './servis.ts';
// Stok mal kabulü: sipariş satırına bağlı sertifika ve raporlar (satır kimliği başına); belgesi olmayan satır haritada yoktur.
export { siparisSatiriBelgeleri } from './servis.ts';
export type { SiparisBelgesi } from '#paylasilan/sozlesme/satin-alma.ts';

// Kart #1310, 959 b: teslim yöntemi seçilmiş talebin siparişleri; sevkiyattaki alım kalemlerini ve taşımalarını eşitler.
export { alimDinle } from './alim-olayi.ts';
export async function talepNolari(db: Db, idler: readonly string[]): Promise<Map<string, string>> {
  if (idler.length === 0) return new Map();
  return new Map((await sorgu.talepNolari(db, [...new Set(idler)])).map((t) => [t.id, t.no]));
}
// 4769: sevkiyatın alım kalemi, siparişin satırlarına yazılan teslimle kapanır; teslim kalemden de sipariş satırından da yazılabilir.
export const alimSatirKalanlari = (db: Db, talepIdler: readonly string[]): Promise<sorgu.AlimSatirKalani[]> =>
  (talepIdler.length === 0 ? Promise.resolve([]) : sorgu.alimSatirKalanlari(db, [...new Set(talepIdler)]));
export type { AlimSatirKalani } from './sorgular.ts';
// 3626: Logo giden kutusundaki talep belge numarasından (sayı kimliği) talep numarası; Logo'da kontrol bu numarayla aranır.
export const talepNoSayiKimligiyle = (db: Db, sayiId: number): Promise<string | null> => sorgu.talepNoSayiKimligiyle(db, sayiId);
export type { AlimDinleyicisi, AlimOlayi, AlimTasimasi } from './alim-olayi.ts';
// 3256-1: açık siparişin gelişi ya da elle tedarik termini değişti (plan canlı planı eskidi işaretler).
export { terminDinle } from './termin-olayi.ts';
export { emirIptalYansit, emirleKapatilabilirTalepler, emirleTalepleriKapat, talepleriEmirIcinKilitle } from './servis.ts';
export type { TerminDinleyicisi, TerminOlayi } from './termin-olayi.ts';
// D7 (2986 a): Logo'da düzeltilmek istenen sipariş CORE MES'in kendi siparişi mi; yalnız evet/hayır döner, sipariş verisi çıkmaz (G3).
export const coreSiparisiMi = (db: Db, no: string, logoKayitNo: number): Promise<boolean> => sorgu.coreSiparisiMi(db, no.trim(), String(logoKayitNo));
// Stok mal kabulü: sipariş satırı kimliğinden talebin üretim emri; emre bağlı olmayan satır haritada yoktur (hata değil).
export async function siparisSatirlarininEmri(db: Db, siparisSatirIdler: number[]): Promise<Map<number, number>> {
  const tekil = [...new Set(siparisSatirIdler)];
  if (tekil.length === 0) return new Map();
  return new Map((await sorgu.siparisSatirlarininEmri(db, tekil)).map((r) => [r.id, r.uretimEmriId]));
}
// 4680: gelen malzemeyi emirlere ayıran mal kabul için satırın emri ve talepteki "Emre rezerve et" işareti; emirsiz satır haritada yoktur.
export async function siparisSatirlarininRezerveSecimi(db: Db, siparisSatirIdler: readonly number[]): Promise<Map<number, { uretimEmriId: number; emreRezerve: boolean }>> {
  const tekil = [...new Set(siparisSatirIdler)];
  if (tekil.length === 0) return new Map();
  return new Map((await sorgu.siparisSatirlarininEmri(db, tekil)).map((r) => [r.id, { uretimEmriId: r.uretimEmriId, emreRezerve: r.emreRezerve }]));
}

// Sipariş onay limitleri (sırayla; azamiTutar null = limitsiz son basamak, tutar "kadar" kuralıyla bu basamağa düşer). Portal onay eşiklerini buradan alır.
// Tablo boşsa (ayar hiç kaydedilmemiş) ekranın gösterdiği varsayılan döner. Yetki denetlemez; çağıranın okuma görüntüsünü kullanır.
export async function onayLimitleri(db: Db): Promise<{ azamiTutar: string | null; seviye: string }[]> {
  const kayitli = await sorgu.onayLimitleri(db);
  return kayitli.length > 0 ? kayitli : VARSAYILAN_ONAY_LIMITLERI.map((l) => ({ ...l }));
}

// Proje maliyeti (197 a): iş emri başına fason tutarı, para birimi başına bir satır (sırası para birimi kodu); bağlı satırı olmayan
// iş emri haritada yoktur. Yetki denetlemez (çağıran uç korur), yalnız okur.
export async function isEmriFasonTutarlari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, { tutar: string; paraBirimi: string }[]>> {
  const tekil = [...new Set(isEmriIdleri)];
  const harita = new Map<number, { tutar: string; paraBirimi: string }[]>();
  if (tekil.length === 0) return harita;
  for (const r of await sorgu.isEmriFasonTutarlari(db, tekil)) {
    const liste = harita.get(r.isEmriId) ?? [];
    liste.push({ tutar: r.tutar, paraBirimi: r.paraBirimi });
    harita.set(r.isEmriId, liste);
  }
  return harita;
}

// 2611 a, Maliyet C1: proje maliyeti emre bağlı olmayan projeli talebin alım değerini buradan alır: proje başına, para birimi başına
// (sırası para birimi kodu), KDV hariç; yalnız stoğa girmeyen satırlar (hizmet kartlı teslim değeriyle, kartsız sipariş tutarıyla) ve
// onların masraf payı. Değeri olmayan proje haritada yoktur. Yetki denetlemez, yalnız okur.
export { projeSatinAlmaTutarlari } from './servis.ts';
// 2638 (Maliyet K1): üretim emri başına, para birimi başına emre yazılan hizmet ve kartsız alım (yalnız projesi olan emir; projesiz emrin
// satırı genel gidere gider). Fiyattır: çağıran yalnız maliyet yetkisiyle gösterir (Güvenlik N1). Yetki denetlemez, yalnız okur.
export { emirHizmetTutarlari } from './servis.ts';
// 2637 a, Mimar K1: siparişin genel gidere giren oranı; Finans kablolamadaki genelGiderOraniCozucusu ile toplu çeker (anahtar 'talepId:teklifId',
// 0-1, malı olmayan siparişte null, bilinmeyen sipariş haritada yok). Yetki denetlemez, yalnız okur.
export { siparisGenelGiderOranlari } from './servis.ts';
// 2642 b, 2646 a, Mimar: Finans genelGiderOraniCozucusu'nun kaynağı (kablolama); belge başına { oran, esleme }. Eşlemesi olmayan belgede sipariş
// oranı; bayat eşleme sayılmaz (Veri 1). Bulunmayan, siparişsiz ve iptal belge haritada yok. Yetki denetlemez, yalnız okur.
export { belgeGenelGiderOranlari } from './servis.ts';
// 2614 1/2 a: İdari İşler talebi satın alma talebine çevrilir (kalemsiz taslak; açan çeviren, talep eden idari talebi açan). Yetkiyi kendi
// içinde denetler (satin-alma.talep-ac ya da yaz; 403); ikinci çevirme 409. Çağıranın işlemini kullanır. İdari ekran bağı ikinci işlevle okur.
export { idariTalepSatinAlmalari, idariTaleptenTalepAc } from './servis.ts';
// 4268: Logo'dan talep alma (logo modülü çağırır).
export { LOGODAN_TALEP_ILETILERI, logodanTalepAc, logoKaydinaBagliTalepler, logoTalepKartReddleri } from './servis.ts';
export { logodanAlinanTalepSatirlari, logodanTalepIptal, logodanTalepKalemiEkle, talebiLogoKaydinaBagla, talepNoAyir } from './servis.ts';
export const logoBagsizTalepler = sorgu.logoBagsizTalepler;
export type { LogoTalepBagi } from './servis.ts';
export type { LogodanTalep } from './servis.ts';
// 4419 S1: Logo'dan otomatik alma (logo modülü tür kaydı) satın alma siparişini bu işlevle açar; bağlı ve CORE numaralı fişi bu okumalarla ayırır.
export { LOGODAN_SIPARIS_ILETILERI, logodanSiparisAc, logodanSiparisSatiriEkle, siparisNoAyir } from './servis.ts';
// 4763 S5: açılmış siparişin Logo'daki değişikliğe, iptale ve silinmeye eşlenmesi; çift sayım şüphesinde var olan siparişe bağlama.
export { logodanAlinanSatirlar, logodanSiparisIptal, logodanSiparisTerminDoldur, logoKaydinaBagla } from './servis.ts';
export const logoBagsizSiparisler = sorgu.logoBagsizSiparisler;
export type { LogodanSiparis } from './servis.ts';
export const logoKaydinaBagliSiparisler = (db: Db, logoKayitNolari: readonly number[]): Promise<sorgu.LogoBagi[]> =>
  sorgu.logoKaydinaBagliSiparisler(db, logoKayitNolari.map(String));
// 4430: Logo dönem devrinde çift sayım kalkanı için Logo'ya bağlı açık sipariş ve talepler.
export type { LogoBagliAcikKayit } from './sorgular.ts';
export const logoBagliAcikSiparisler = (db: Db, firmaId: number | null): Promise<sorgu.LogoBagliAcikKayit[]> => sorgu.logoBagliAcikSiparisler(db, firmaId);
export const logoBagliAcikTalepler = (db: Db): Promise<sorgu.LogoBagliAcikKayit[]> => sorgu.logoBagliAcikTalepler(db);
// 4431 D2: devir fişi eski CORE kaydına bağlanır (numara, damga, satır numaraları, hareket).
export { siparisLogoDevriniBagla, talepLogoDevriniBagla } from './servis.ts';
export type { LogoDevirBagi, LogoDevirEslemesi, LogoDevirSonucu } from './servis.ts';
export { LOGO_DEVIR_BOSALAN } from './servis.ts';
export const siparisNumarasiCoredaMi = (db: Db, nolar: readonly string[]): Promise<boolean> =>
  sorgu.siparisNumarasiCoredaMi(db, [...new Set(nolar.map((n) => n.trim().toUpperCase()).filter((n) => n !== ''))]);
export const siparisVeGrupFirmalari = (db: Db, siparisIdleri: readonly number[], grupSayiIdleri: readonly number[]): Promise<number[]> =>
  sorgu.siparisVeGrupFirmalari(db, siparisIdleri, grupSayiIdleri);
export const siparissizAcikTalepKalemleri = (db: Db, malzemeNolari: readonly number[]) => sorgu.siparissizAcikTalepKalemleri(db, malzemeNolari);
// 4419 S3: Logo talep fişinin numarası CORE talep numarasıysa otomatik alma bekler.
export const talepNumarasiCoredaMi = (db: Db, nolar: readonly string[]): Promise<boolean> =>
  sorgu.talepNumarasiCoredaMi(db, [...new Set(nolar.map((n) => n.trim().toUpperCase()).filter((n) => n !== ''))]);
export type { IdaridenTalep } from './servis.ts';

// Plan: fason süresi tahmini (sorgularla aynı sırada, takvim günü); veri yoksa null. Yetki denetlemez, yalnız okur.
export { fasonSuresiTahminleri } from './servis.ts';

// Kart #435: stok yok istekleri satın alma iş kutusunda görünür; kaynak stoktan gelir (stok satın almayı ithal eder, bu yüzden ters yön
// ADR 0006 gibi kablolamada kurulur: sunucu/kablolama.ts).
// 1647: değişiklik yönetimi sipariş satırının parça revizyonunu verir; bağı kablolama.ts kurar.
export type { IsEmriSartnamesiCozucusu, ParcaRevizyonuCozucusu } from './servis.ts';
export const parcaRevizyonuCozucusu = (cozucu: servis.ParcaRevizyonuCozucusu): void => servis.parcaRevizyonuCozucusuKaydet(cozucu);
// 5314: tedarikçi belgesinde fason kalemin şartnamesi (kablolama rota/disari isEmriSartnameleri ile bağlar).
export const isEmriSartnamesiCozucusu = (cozucu: servis.IsEmriSartnamesiCozucusu): void => servis.isEmriSartnamesiCozucusuKaydet(cozucu);
export const stokYokCozucusu = (cozucu: servis.StokYokCozucusu): void => servis.stokYokCozucusuKaydet(cozucu);
// SAT-77: kg fiyatları sayfasındaki hammadde stok değeri için stok miktarı (kablolama stok/disari stokMiktarlari ile bağlar).
export const stokMiktariCozucusu = (cozucu: servis.StokMiktariCozucusu): void => servis.stokMiktariCozucusuKaydet(cozucu);
// 3437-3b-3b: emrin bir kartından net sarf ve ayırma (kablolama stok/disari emirlerinNetSarfi ve emrinRezerveleri ile bağlar).
export const emirKartKullanimiCozucusu = (cozucu: servis.EmirKartKullanimiCozucusu): void => servis.emirKartKullanimiCozucusuKaydet(cozucu);
// 2151: satın alma analizinin tüketim tahmini için stok tüketim serisi (kablolama stok/disari tuketimSerisi ile bağlar).
export { tuketimSerisiCozucusuKaydet as tuketimSerisiCozucusu } from './analiz.ts';
// E-13, 236 a: Kalite Merkezi'nin tedarikçi onay durumu, firma kimliğiyle (kablolama kalite-merkezi/disari tedarikciOnayDurumlari ile bağlar).
export const kaliteDurumuCozucusu = (cozucu: servis.KaliteDurumuCozucusu): void => servis.kaliteDurumuCozucusuKaydet(cozucu);
// 4513 madde 7 b: sipariş reddi tedarikçi değerlendirme durumundan (kablolama kalite-merkezi/disari tedarikciDegerlendirmeDurumlari).
export const degerlendirmeDurumuCozucusu = (cozucu: servis.DegerlendirmeDurumuCozucusu): void => servis.degerlendirmeDurumuCozucusuKaydet(cozucu);
// 3876: teslim sekmesinin Kalite sütunu için mal kabul satırının GKK kararı (kablolama kalite-merkezi/disari girisOzetleri ile bağlar).
export const gkkKarariCozucusu = (cozucu: servis.GkkKarariCozucusu | null): void => servis.gkkKarariCozucusuKaydet(cozucu);
// 4046: teslim sekmesinde GKK bekleyen mal kabul satırları (kablolama kalite-merkezi/disari girisDurumlari ile bağlar).
export const gkkDurumuCozucusu = (cozucu: servis.GkkDurumuCozucusu | null): void => servis.gkkDurumuCozucusuKaydet(cozucu);
export type { GkkKarariCozucusu } from './servis.ts';
// 3279 a: onaylı tedarikçi listesinin Kalite parçası (kablolama kalite-merkezi/disari onayliListe ile bağlar).
export const onayliListeCozucusu = (cozucu: servis.OnayliListeCozucusu): void => servis.onayliListeCozucusuKaydet(cozucu);
// 2424: dış operasyonlarda planlanan gidiş canlı plandan (plan satın almayı okuduğu için bağ kablolamada).
export const fasonKonumuCozucusu = (cozucu: servis.FasonKonumuCozucusu): void => servis.fasonKonumuCozucusuKaydet(cozucu);
// 4708: siparişin fason sekmesi: gidişin depodan çıkışı ve belgesi (sevkiyat), dönüşün mal kabul numarası (stok).
export { fasonCikisCozucusuKaydet as fasonCikisCozucusu, fasonKabulCozucusuKaydet as fasonKabulCozucusu } from './siparis-fason.ts';
// 5442: talepte emir seçilince önerilen malzeme: emirlerin ihtiyacı Reçete ve Rota'da, girişte karar bekleyen mal stoktadır; ikisi de satın almayı ithal eder.
export { emirIhtiyaciCozucusuKaydet as emirIhtiyaciCozucusu, giristeBekleyenCozucusuKaydet as giristeBekleyenCozucusu } from './emir-onerileri.ts';
// 4763: siparişin Logo'da kalmış satır sayısı (Logo tarafı; satın alma logoyu ithal etmez).
export { logodaKalanSatirOkuyucuKaydet } from './belge-pdf.ts';
export const planlananGidisCozucusu = (cozucu: servis.PlanlananGidisCozucusu): void => servis.planlananGidisCozucusuKaydet(cozucu);
// 4890: planın malzeme eksiği okunduğu anda (kablolama plan/disari canliPlanIhtiyaclari ile bağlar).
export const planIhtiyaciCozucusu = (cozucu: servis.PlanIhtiyaciCozucusu | null): void => servis.planIhtiyaciCozucusuKaydet(cozucu);
export const fasonDonenKartCozucusu = (cozucu: servis.FasonDonenKartCozucusu): void => servis.fasonDonenKartCozucusuKaydet(cozucu);
// 4658 D2: fason parçası tedarikçiye gönderilmiş siparişin iş emirleri (Düzenlemeye aç durur).
export const fasonGidisiCozucusu = (cozucu: servis.FasonGidisiCozucusu): void => servis.fasonGidisiCozucusuKaydet(cozucu);
// 3429-3 F3: satış siparişinin "Satın al" kalemleri ön talep kaynağıdır; bağlı kalemler siparişte kilitlidir ve açık talep iptali durdurur
// (siparişler satın almayı ithal etmez; bağlar kablolamada).
export type { SatisSiparisiKalemi, SatisSiparisiKalemCozucusu } from './servis.ts';
export const satisSiparisiKalemCozucusu = (cozucu: servis.SatisSiparisiKalemCozucusu | null): void => servis.satisSiparisiKalemCozucusuKaydet(cozucu);
export { satisSatiriAcikTalepleriKilitle, satisSatiriAcikTalepNolari, satisSatiriBagliKalemler } from './servis.ts';
// Takvim (891): beklenen teslim günündeki siparişler. Yetki denetlemez; çağıran satin-alma.oku'yu denetler.
export { takvimKayitlari } from './servis.ts';
export { malzemeKartiIzleri } from './sorgular.ts';
// 4359: silinemeyen kartın kullanıldığı talepler ve siparişler (malzemeler kablolamadan okur; yetkiyi malzemeler süzer).
export { malzemeKartiKullanimi } from './kart-kullanimi.ts';

// 3175: emrin ihtiyaç tablosunun satın alma sütunu (malzeme başına en ileri aşama: sipariş, talep, ön talep); numara ve termin, fiyat ve
// tedarikçi yok. Yetki denetlemez; çağıran satın alma ya da açık sipariş okumasını denetler.
export { emrinSatinAlmaDurumlari } from './servis.ts';
export type { EmirSatinAlmaAsamasi, EmirSatinAlmaDurumu } from './kurallar.ts';
// 2893 D2: Adım Durumu'nun okuduğu açık tedarik: emre ya da fason iş emrine bağlı, beklenen (talep ya da sipariş aşamasındaki) kalemler.
// Yalnız numara, aşama ve beklenen teslim döner; fiyat ve tedarikçi dönmez (operatör terminali de okur, 2893-3 b).
export interface EmirTedariki {
  uretimEmriId: number | null; isEmriId: number | null; malzemeNo: number | null; asama: TedarikAsamasi; talepId: string; talepNo: string; siparisNo: string | null; termin: string | null;
  // 4638 D4: talebin durumu (depo işlerindeki emir satırı "Teklif isteniyor" gibi gösterir).
  talepDurumu: string;
  // 3355: siparişin firması; yalnız sipariş aşamasında, yoksa null.
  firmaId: number | null;
}
export async function emirTedarikDurumlari(db: Db, uretimEmriIdleri: readonly number[], isEmriIdleri: readonly number[]): Promise<EmirTedariki[]> {
  if (uretimEmriIdleri.length === 0 && isEmriIdleri.length === 0) return [];
  return (await sorgu.emirTedarikDurumlariOku(db, uretimEmriIdleri, isEmriIdleri)).flatMap((s) => {
    const asama = tedarikAsamasi(s);
    return asama === null ? [] : [{
      uretimEmriId: s.uretimEmriId, isEmriId: s.isEmriId, malzemeNo: s.malzemeNo, asama, talepId: s.talepId, talepNo: s.talepNo, talepDurumu: s.talepDurumu, siparisNo: asama === 'siparis' ? s.siparisNo : null,
      termin: asama === 'siparis' ? s.beklenenTeslim : null, firmaId: asama === 'siparis' ? s.firmaId : null,
    }];
  });
}
// 4746: emre ve fason adımlarına verilmiş siparişler (tamamlanan ve kapatılan dahil): sipariş edilen, teslim alınan, termin, firma. Fiyat
// dönmez. Yetki denetlemez.
export interface EmirSiparisSatiri {
  satirId: number; uretimEmriId: number | null; isEmriId: number | null; malzemeNo: number | null; kalemAdi: string | null; siparisNo: string | null;
  firmaId: number | null; tedarikciAdi: string | null; birim: string | null; miktar: string; teslim: string; kapali: boolean; termin: string | null;
}
export async function emirSiparisSatirlari(db: Db, uretimEmriIdleri: readonly number[], isEmriIdleri: readonly number[]): Promise<EmirSiparisSatiri[]> {
  if (uretimEmriIdleri.length === 0 && isEmriIdleri.length === 0) return [];
  return (await sorgu.emirTedarikDurumlariOku(db, uretimEmriIdleri, isEmriIdleri)).flatMap((s) => (s.satirId === null || s.miktar === null ? [] : [{
    satirId: s.satirId, uretimEmriId: s.uretimEmriId, isEmriId: s.isEmriId, malzemeNo: s.malzemeNo, kalemAdi: s.kalemAdi, siparisNo: s.siparisNo, firmaId: s.firmaId,
    tedarikciAdi: s.tedarikciAdi, birim: s.birim, miktar: s.miktar, teslim: s.teslim, kapali: s.kapali, termin: s.beklenenTeslim,
  }]));
}
// Fason iş emrinin firmadan dönüş günü: açık siparişindeki teslim tarihi (en geç olan) ve o siparişin numarası. Siparişi ya da tarihi olmayan
// iş emri haritada yoktur. Plan ve reçete-rota aynı kuralı buradan okur.
export type { FasonSiparisTarihi } from './kurallar.ts';
export async function fasonSiparisTarihleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, FasonSiparisTarihi>> {
  return fasonSiparisTarihiSec(await emirTedarikDurumlari(db, [], isEmriIdleri));
}

// 3345 a: Logo irsaliyeleri sayfasının eşleşmesi (Logo sipariş satır kaydı -> CORE sipariş satırı ve net teslim). Boş dizide sorgu atılmaz.
export async function logoSatirliSiparisSatirlari(db: Db, logoSatirRefleri: readonly string[]): Promise<Map<string, { siparisSatiriId: number; siparisNo: string | null; birim: string; teslim: string }>> {
  if (logoSatirRefleri.length === 0) return new Map();
  return new Map((await sorgu.logoSatirliSiparisSatirlari(db, logoSatirRefleri)).map(({ logoSatirRef, ...x }) => [logoSatirRef, x]));
}
// 3384 a: logo modülü siparişin Logo irsaliye ve fatura özetini kurarken siparişin satırlarını buradan okur; yetki denetlemez, fiyat yok.
export { logoSiparisKalemleri, type LogoSiparisKalemiOkuma as LogoSiparisKalemi } from './sorgular.ts';
// 3398-2: Stok kontrol sayfası teklif istenmeden önceki (taslak) talep kalemlerini buradan okur; yetki denetlemez, fiyat yok.
export { stokKontroluKalemleriOku as stokKontroluKalemleri, type StokKontroluKalemiOkuma as StokKontroluKalemi } from './sorgular.ts';
// 3398-2 a: stok modülü "stoktan karşıla" ve iptalinde kendi işleminin içinde çağırır; yetkiyi stok ucu denetler. Yalnız taslak talepte,
// yalın (Logo'ya gitmemiş, iş emrine ya da kalıba bağlı olmayan, teklif almamış) kalemde.
export async function kalemiStoktanKarsila(db: Db, talepId: string, kalemId: string, miktar: string, kisiId: number): Promise<{ satir: unknown; birim: string; malzemeNo: number; uretimEmriId: number | null }> {
  const k = await sorgu.stoktanKalemKilitle(db, talepId, kalemId);
  if (k === null) throw bulunamadi('Talep kalemi bulunamadı.');
  if (k.durum !== 'taslak') throw gecersiz('Teklif istenmiş talepte stoktan karşılanamaz.');
  if (k.engel !== null) throw gecersiz('Bu kalem Logo, iş emri, kalıp, satış siparişi ya da teklife bağlı; stoktan karşılanamaz.');
  if (k.malzemeNo === null || k.miktar === null) throw gecersiz('Kalemin malzeme kartı ya da miktarı yok.');
  if (Number(miktar) > Number(k.miktar) + 1e-9) throw dogrulama(`Kalemde ${servis.sade(k.miktar)} ${k.birim} var; daha fazlası karşılanamaz.`, 'miktar');
  const satir = await sorgu.stoktanKalemAzalt(db, talepId, kalemId, miktar);
  await sorgu.hareketEkle(db, talepId, randomUUID(), `Stoktan karşılandı: ${k.ad} ${servis.sade(miktar)} ${k.birim}${satir === null ? '' : ' (kalem talepten çıktı)'}; depoya ayırma isteği açıldı.`, kisiId);
  return { satir, birim: k.birim, malzemeNo: k.malzemeNo, uretimEmriId: k.uretimEmriId };
}
// Geri ekleyemezse (talep yok, teklif aşamasına geçti ya da kalem çıkarıldı) false döner; istek yine iptal edilir.
export async function kalemiStoktanGeriAl(db: Db, talepId: string, kalemId: string, miktar: string, satir: unknown, kisiId: number): Promise<boolean> {
  const t = await sorgu.stoktanTalepKilitle(db, talepId);
  if (t === null) return false;
  const eklendi = t.durum === 'taslak' && await sorgu.stoktanKalemGeriAl(db, talepId, kalemId, miktar, satir);
  await sorgu.hareketEkle(db, talepId, randomUUID(), eklendi
    ? `Stoktan karşılama iptal edildi: ${servis.sade(miktar)} talebe geri eklendi.`
    : `Stoktan karşılama iptal edildi: ${servis.sade(miktar)} geri eklenemedi (talep ilerledi ya da kalem çıkarıldı).`, kisiId);
  return eklendi;
}

// 3401-1 a: satın almada fiyat gören işlemler; logo modülü Logo belge aramasında alış tutarını bunlarla açar.
// 4707: haritadaki fason gecikmesi Dış operasyonlarla aynı kuraldan (fiyat taşımaz, saf).
export { fasonKalani, sonDonusGecikmesi } from './kurallar.ts';
export { FIYAT_GOREN_ISLEMLER } from './kurallar.ts';

// 3405-1 a: kademeli uyarı kaynakları (onay bekleyen, siparişi verilmeyen, cevapsız teklif, teslim); bağ kablolamadadır.
export { satinAlmaKademeOkuyucusu } from './servis.ts';
export type { SatinAlmaKademeKaynagi } from './servis.ts';
// 4217 D2b: sipariş grubunun tek Logo fişi (kuyruk ve sonuç; yalnız logo modülü çağırır) ve grup kurarken Logo giden izi (kablolama).
export { logoyaGidecekSiparisGruplari, siparisGrubuLogoSonucu } from './servis.ts';
// 4217 D2b-2: Logo'daki grubun ayrılması (fiş iptali kuyruğu ve sonucu; yalnız logo modülü çağırır).
export { logoyaIptalGidecekSiparisGruplari, siparisGrubuLogoIptalSonucu } from './servis.ts';
export const siparisLogoIzCozucusu = (cozucu: servis.SiparisLogoIzCozucusu): void => servis.siparisLogoIzCozucusuKaydet(cozucu);

// 4280 D6a (Risk r5): emre bağlı, alternatifle sipariş verilmiş satırlar; emirde koşula uymayıp bağlanmayan alternatifi göstermek için
// (kablolama bağlar). Yetki denetlemez.
export const emrinAlternatifSiparisleri = (db: Db, emirId: number): Promise<{ talepNo: string; anaNo: number; alternatifNo: number }[]> =>
  sorgu.emrinAlternatifSiparisleri(db, emirId);

// 4425 E5: e-postaya eklenen satın alma belgesi sunucuda üretilir (Teklif Talep Formu, Sipariş Emri); sürüm ve fiyat kuralı içeride.
export { satinAlmaBelgesi, BELGE_ILETILERI as SATIN_ALMA_BELGE_ILETILERI } from './belge-pdf.ts';
export type { SatinAlmaBelgesi, SatinAlmaBelgesiIstegi, SatinAlmaBelgeTuru } from './belge-pdf.ts';
// 4509: tedarikçinin son 12 aydaki sipariş değerlendirmelerinin ham ortalaması (4513 tedarikçi değerlendirmesi okur); değerlendirme yoksa null.
export { siparisAnlikPuanlari } from './servis.ts';
// 4540 (6): talep listesinin Logo rozeti.
export { talepLogoKayitNolari } from './servis.ts';

// 4590: GKK formunun talep ve sipariş bilgisi (fiyatsız, tedarikçi tercihi yok), sipariş satırı başına. Talep eden kişi, proje ve emir
// kimliktir. Kabul sınırı metindir (daraltma yoksa null). Kart kopyası siparişteki kart ayrıntısıdır (şemadan geçmeyen eski kopya null). Yetki denetlemez: GKK ucu (kalite-merkezi.onayla) korur (Risk notu, 4588 madde 2).
// Kalite tedarikçi tercihini ve en az siparişi görmez: kopya modül sınırında daraltılır (4590 Risk notu 2).
const kopyaGkkIcin = (k: KartAyrintisi | null): Omit<KartAyrintisi, 'tercihTedarikci' | 'enAzSiparis'> | null => {
  if (k === null) return null;
  const { tercihTedarikci: _t, enAzSiparis: _e, ...kalan } = k;
  return kalan;
};
export interface GkkTalepBilgisi extends Omit<sorgu.GkkTalepSatiri, 'yalnizAyni' | 'sartliKabul' | 'kaliteler' | 'durumlar' | 'payMm' | 'kartKopyasi'> {
  kabulSiniri: string | null; kartKopyasi: Omit<KartAyrintisi, 'tercihTedarikci' | 'enAzSiparis'> | null;
}
export async function gkkTalepBilgileri(db: Db, siparisSatirIdleri: readonly number[]): Promise<Map<number, GkkTalepBilgisi>> {
  const tekil = [...new Set(siparisSatirIdleri)];
  if (tekil.length === 0) return new Map();
  return new Map((await sorgu.gkkTalepSatirlari(db, tekil)).map(({ yalnizAyni, sartliKabul, kaliteler, durumlar, payMm, kartKopyasi, ...r }) => [
    r.siparisSatirId, { ...r, talepMiktari: servis.sade(r.talepMiktari), siparisMiktari: servis.sade(r.siparisMiktari), kabulSiniri: kabulSiniriMetni({ yalnizAyni, sartliKabul, kaliteler, durumlar, payMm }),
      kartKopyasi: kopyaGkkIcin(kartAyrintisiSemasi.safeParse(kartKopyasi).data ?? null) },
  ]));
}

// 4612 a: projeye bağlı satın alma kaydı var mı (silinen teklifin projesinin arşiv kararı); yetki denetlemez.
export { projeyeBagliSatinAlmaVarMi } from './sorgular.ts';

// 4668: fason iş emirlerinin verilmiş siparişi ve tedarikçisi (kayıtsızda firma boş, ad teklifte); yetki denetlemez. Boş dizide sorgu atılmaz.
export type { FasonSiparisTedarikcisi } from './sorgular.ts';
export async function fasonSiparisTedarikcileri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, sorgu.FasonSiparisTedarikcisi>> {
  if (isEmriIdleri.length === 0) return new Map();
  return new Map((await sorgu.fasonSiparisTedarikcileriOku(db, isEmriIdleri)).map((x) => [x.isEmriId, x]));
}
// 4699: fason iş emirlerinin verilmiş bütün siparişleri (Depo işleri ve Üretim emri işleri; fiyatsız); yetki denetlemez.
export type { FasonIsEmriSiparisi } from './sorgular.ts';
export const fasonIsEmriSiparisleri = (db: Db, isEmriIdleri: readonly number[]): Promise<sorgu.FasonIsEmriSiparisi[]> =>
  isEmriIdleri.length === 0 ? Promise.resolve([]) : sorgu.fasonIsEmriSiparisleriOku(db, isEmriIdleri);

// 4947: Logo'ya gitmeyen belgenin numarası, firması, günü ve ekrandaki yeri; yetki ve fiyat çağıranda (tutar hiç okunmaz).
export type { LogoBelgeBasligiTuru } from './sorgular.ts';
export async function logoBelgeBasliklari(
  db: Db, tur: sorgu.LogoBelgeBasligiTuru, idler: readonly number[],
): Promise<Map<number, { no: string; tarih: string | null; firmaId: number | null; yol: string | null }>> {
  if (idler.length === 0) return new Map();
  return new Map((await sorgu.logoBelgeBasliklari(db, tur, idler)).flatMap((b) => (b.no === null ? [] : [[b.id, {
    no: b.no, tarih: b.tarih, firmaId: b.firmaId,
    yol: b.talepId === null ? null : b.teklifId === null ? `/satin-alma/talepler?talep=${b.talepId}` : `/satin-alma/siparisler?talep=${b.talepId}&siparis=${b.teklifId}`,
  }] as const])));
}

// 4970: Denetim Kaydı'nda kaydın görünen numarası; yetki denetlemez, çağıran uç denetler.
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';

// 4947: yıl bütçesi onaylanınca birimlerin eski tutarı önceki yılın kaydı olur (kablolamada finansın onayına bağlanır).
export const butceKaydiAl = (db: Db, onaylananYil: number, bugun: string): Promise<void> => servis.butceKaydiAl(db, onaylananYil, bugun);
export { alimButceDagilimi } from './butce-dagilimi.ts';
