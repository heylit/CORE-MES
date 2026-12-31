import * as arkon from '../moduller/arkon/disari.ts';
import * as cncKurulum from '../moduller/cnc-kurulum/disari.ts';
import { musteriOnayiBekleyenRevizyonlar, uretimEmirlerininKararlari } from '../moduller/degisiklik-yonetimi/disari.ts';
import * as etiketMerkezi from '../moduller/etiket-merkezi/disari.ts';
import * as kaliteMerkezi from '../moduller/kalite-merkezi/disari.ts';
import { isEmriTakimHazirlaDurumlari, bayatAdimBittiYansit, bayatEmirBittiYansit, bayatEmirIptalYansit, bayatFasonHareketiYansit, bayatFasonGidisiDuzeltildiYansit, bayatIsEmirleriDegistiYansit, canliKaynaklar, emirPlanBitisleri, canliMakineAyrimlari, canliPaylar, canliPlan } from '../moduller/plan/disari.ts';
import { hataliMarkaHurdalari } from '../moduller/markalama/disari.ts';
import * as projeler from '../moduller/projeler/disari.ts';
import { altParcaAgaci as rotaAltParcaAgaci, rotasiYazilanlar as rotaRotasiYazilanlar, ekAdimSartnameleriSabitle as rotaEkAdimSartnameleri, emreKopyala as rotaEmreKopyala, siparisAcilisiRotasi as rotaSiparisAcilisiRotasi, revizyonunRotasi as rotaRevizyonunRotasi, emreGelenSablonOzetleri, emreGelenSablonaAdimEkle, emirBittiYansit as rotaEmirBittiYansit, adimBittiYansit as rotaAdimBittiYansit, emirRotaHazirliklari, isEmriAparatHazirliklari, isEmriOperasyonKodlari, isEmriKopyalandiYansit, isEmriOlcuAletiHazirliklari, revizyonYururlukleri as rotaRevizyonYururlukleri, emirRotaKunyeleri as rotaEmirRotaKunyeleri, isEmriSartnameleri as rotaIsEmriSartnameleri, talimatOkumaDurumlari as rotaTalimatOkumaDurumlari, talimatOkunduYaz as rotaTalimatOkunduYaz, type TalimatKunyesi as RotaTalimatKunyesi } from '../moduller/rota/disari.ts';
import { emirIptalYansit as satinAlmaEmirIptalYansit, emirleKapatilabilirTalepler, emirleTalepleriKapat, emirSiparisSatirlari, talepleriEmirIcinKilitle, emirTedarikDurumlari, emrinAlternatifSiparisleri, fasonSiparisTedarikcileri } from '../moduller/satin-alma/disari.ts';
import * as sevkiyat from '../moduller/sevkiyat/disari.ts';
import { acikIsMakineleri as smartesAcikIsMakineleri, gonderimTetigiDinleyicisi as smartesGonderimTetigi, kapanisDurumu as smartesKapanisDurumu } from '../moduller/smartes/disari.ts';
import * as stok from '../moduller/stok/disari.ts';
import * as uretimEmirleri from '../moduller/uretim-emirleri/disari.ts';
import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// 3272-3 a: emri siparişe kilitleyen bağ: satın alma siparişi aşamasındaki tedarik ya da stok fişi. Talep kilitlemez, uyarır (3272-2).
const siparisEmirBaglari = async (db: Db, idler: readonly number[]) => {
  const durumlar = await emirTedarikDurumlari(db, idler, []);
  const tedarik = new Set(durumlar.flatMap((x) => (x.asama === 'siparis' && x.uretimEmriId !== null ? [x.uretimEmriId] : [])));
  const talep = new Set(durumlar.flatMap((x) => (x.asama === 'talep' && x.uretimEmriId !== null ? [x.uretimEmriId] : [])));
  const fisler = await stok.emirMalzemeFisleri(db, idler);
  const istasyon = new Set<number>();
  for (const id of idler) if (await stok.emreMalzemeCiktiMi(db, id, [], false)) istasyon.add(id);
  return { tedarik, talep, istasyon, stok: new Set([...fisler].flatMap(([id, f]) => (f.sarf.length + f.giris.length + f.hurda.length > 0 ? [id] : []))) };
};

// 4850: bağı koparılacak emre bağlı açık sipariş ve sevk; yeni emre taşınmaz, önce kişi kapatır.
const kopmaEngelleri = async (db: Db, g: { uretimEmriId: number; isEmriIdleri: readonly number[] }): Promise<{ metin: string; yer: 'satin-alma' | 'sevkiyat' | 'fason' }[]> => {
  const siparisler = [...new Set((await emirSiparisSatirlari(db, [g.uretimEmriId], g.isEmriIdleri)).flatMap((x) => (!x.kapali && Number(x.teslim) < Number(x.miktar) ? [x.siparisNo ?? 'numarasız sipariş'] : [])))];
  const sevk = (await sevkiyat.emirlerinSevkDurumu(db, [g.uretimEmriId])).get(g.uretimEmriId);
  return [
    ...(siparisler.length > 0 ? [{ metin: `Emre bağlı açık satın alma ya da fason siparişi var (${siparisler.join(', ')}); önce kapatın ya da bağını kaldırın.`, yer: 'satin-alma' as const }] : []),
    ...(await sevkiyat.acikFasonGidisiVarMi(db, g.uretimEmriId) ? [{ metin: 'Fasona gidecek parça sevkiyatta bekliyor; önce sevk edin ya da kaldırın.', yer: 'fason' as const }] : []),
    ...((await sevkiyat.acikUrunSevkliEmirler(db, [g.uretimEmriId])).has(g.uretimEmriId) || (sevk !== undefined && sevk.isId !== null && !sevk.isIptalEdildi)
      ? [{ metin: 'Emrin ürünü sevkiyatta ya da sevk edilmiş; bağı koparılamaz.', yer: 'sevkiyat' as const }] : []),
  ];
};

// `uretim-emirleri` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function uretimEmirleriBaglari(): Bag[] {
  return [
    bag('işe ayrılmış müşteri malı -> emrin müşterisi', uretimEmirleri.musteriDegisimiKorumasiKaydet, stok.musterisiDegisirken),
    bag('emir açıldı -> stok', uretimEmirleri.emirAcildiDinle, stok.emirAcildiYansit),
    bag('sağlam sayım -> stok', uretimEmirleri.saglamSayimDinle, stok.uretimSayimiYansitUyarili),
    bag('hatalı markalama hurdası -> üretim emirleri sayım düzeltmesi', uretimEmirleri.hurdaTabaniCozucusuKaydet, hataliMarkaHurdalari),
    bag('hurda sayım -> stok', uretimEmirleri.hurdaSayimDinle, stok.hurdaSayimiYansitUyarili),
    // 4514 b: önceki adımın sayımı değişince sonraki adımın stoğa yansıyanı (sayımsız; takım ömrü dinlemez).
    bag('stok yansıması -> stok', uretimEmirleri.stokYansimasiDinle, stok.uretimSayimiYansitUyarili),
    // 4531 D3c2: SmartES emrinin açılıştan önce üretilip ardılına geçmemiş parçası stoğa devir girişi olarak.
    bag('SmartES açılış devri -> stok', uretimEmirleri.smartesAcilisDevriCozucusu, stok.smartesAcilisDevri),
    // 4679: alımda fason önünde bekleyen parça.
    bag('SmartES fason önü devri yazma -> stok', uretimEmirleri.smartesFasonOnuYazicisi, stok.smartesFasonOnuYaz),
    // 4760: devreye almanın hammadde, ara parça ve bitmiş parça hesabı, yazımı ve geri alması.
    bag('SmartES devreye alma hesabı -> stok', uretimEmirleri.devreyeStokCozucusu, stok.devreyeStokHesabi),
    bag('SmartES devreye alma kilidi -> stok', uretimEmirleri.devreyeStokKilidi, stok.devreyeStokKilidi),
    bag('SmartES devreye alma yazımı -> stok', uretimEmirleri.devreyeStokYazicisi, stok.devreyeStokYaz),
    bag('SmartES devreye alma geri alma hesabı -> stok', uretimEmirleri.devreyeStokGeriAlmaCozucusu, stok.devreyeStokGeriAlmaHesabi),
    bag('SmartES devreye alma geri alması -> stok', uretimEmirleri.devreyeStokGeriAlicisi, stok.devreyeStokGeriAl),
    bag('sağlam sayım -> takım ömrü', uretimEmirleri.saglamSayimDinle, cncKurulum.takimSayimiYansit),
    bag('hurda sayım -> takım ömrü', uretimEmirleri.hurdaSayimDinle, cncKurulum.takimSayimiYansit),
    bag('kalite kararı -> stok', uretimEmirleri.kaliteKarariDinle, stok.kaliteKarariYansit),
    // 4877: stoktan sonra durur; onayla serbest kalan parçanın şüphelisi hemen karar bekleyene döner.
    bag('ilk parça onayı -> kalite merkezi sınır dışı ölçüm ayırması', uretimEmirleri.kaliteKarariDinle, kaliteMerkezi.ilkParcaOnayiniAyir),
    bag('sayılan parça sınır dışı ölçüm aralığında mı -> kalite merkezi', uretimEmirleri.olcumAyirmasiCozucusuKaydet, kaliteMerkezi.sayimiTutanAyirma),
    bag('hatalı kaydını ayrılan parçanın kararı mı açtı -> kalite merkezi', uretimEmirleri.ayirmaKaydiCozucusuKaydet, kaliteMerkezi.kaydiActiMi),
    // 5526: firmadaki muayenenin reti firmadaki stokta kırmızı olur ve uygunsuzluğu açılır.
    bag('firmadaki muayenenin reti -> kalite merkezi', uretimEmirleri.firmadaRetCozucusuKaydet, kaliteMerkezi.firmadaMuayeneReti),
    // 4620 D5c: yeni akışta hatalı parça -K lotuyla ayrılır (hatalı kaydıyla aynı işlemde).
    bag('hatalı parça -> stok -K lotu', uretimEmirleri.karantinaCozucusuKaydet, stok.karantinaAyir),
    bag('kalite kararı -> stok -K lotu (-H, -W)', uretimEmirleri.karantinaKarariCozucusuKaydet, stok.karantinaKarari),
    bag('kısmi kalite kararı -> stok -K lotu bölünür', uretimEmirleri.karantinaBolmeCozucusuKaydet, stok.karantinaBol),
    bag('hatalı kaydı iptali -> stok -K lotu iptal', uretimEmirleri.karantinaIptalCozucusuKaydet, stok.karantinaIptal),
    // 5349: kaliteye giden teslim stoktadır; satırı emirden önce kilitlenir (teslim almayla aynı sıra).
    bag('hatalı parçanın teslim kilidi -> stok', uretimEmirleri.hataliTeslimKilidiKaydet, stok.hataliTeslimleriniKilitle),
    bag('hatalı kaydı geri alma engeli -> stok', uretimEmirleri.hataliIptalEngeliKaydet, stok.hataliIptalEngeli),
    bag('hatalı parçanın yeri -> stok', uretimEmirleri.hataliYerleriCozucusuKaydet, stok.hataliYerleri),
    bag('kararı verilmiş hatalı parçanın sonraki yeri -> stok', uretimEmirleri.hataliSonrakiCozucusuKaydet, stok.hataliSonrakiYerleri),
    // 4923: fason dönüşünün GKK'sında reddedilen parça sayıma girmez, kararı stok defterindedir (salt okunur).
    bag('telafi hesabı -> fason GKK reddi', uretimEmirleri.fasonGkkReddiCozucusuKaydet, async (db: Db, isEmriId: number) => (await stok.fasonGkkOzeti(db, isEmriId)).red ?? 0),
    // 5453: biten emrin eksiği, siparişi hâlâ tamamlanmamışsa planlamanın bekleyen işidir (salt okunur).
    bag('sipariş satırının sevk edilen adedi -> üretim emirleri bekleyen işler', uretimEmirleri.sevkEdilenCozucusuKaydet, (async (db, satirIdleri) =>
      new Map([...await sevkiyat.satirlarinSayilanSevkleri(db, satirIdleri)].map(([id, l]) => [id, l.reduce((t, x) => t + x.adet, 0)]))) satisfies uretimEmirleri.SevkEdilenCozucusu),
    // 4620 D8: Kalite Merkezi listesinde hatalı kaydının lot numaraları (salt okunur).
    bag('hatalı kaydı lotları -> stok', uretimEmirleri.hataliLotlariCozucusuKaydet, stok.hataliKayitLotlari),
    // 4620 D5c2: üretim lotunda hurda sayımı kural geçişidir; lotu stok bilir (salt okunur).
    // 4695 D5: ilk adıma giren parça (net teslim alınan hammadde), salt okunur.
    bag('ilk adıma giren hammadde -> stok', uretimEmirleri.ilkGirenCozucusu, stok.ilkAdimGireni),
    bag('sayım üretim lotunda mı -> stok', uretimEmirleri.lotluSayimCozucusuKaydet, stok.lotluSayimMi),
    // 4620 D7a: kartsız sayımın lotunu stok seçer (sayım satırı ve stok yansıması aynı lot).
    bag('sayım emri lotlu mu -> stok', uretimEmirleri.sayimEmriCozucusuKaydet, stok.sayimEmri),
    bag('sayımın lotu -> stok', uretimEmirleri.sayimLotuCozucusuKaydet, stok.sayimLotu),
    // Eksi sayım seçilen lotun elindekini aşamaz; lotun soyunu stok bilir (salt okunur).
    bag('eksi sayımın lot soyu -> stok', uretimEmirleri.lotSoyuCozucusuKaydet, stok.sayimLotuSoyu),
    bag('numarası değişen lotun bugünkü kartı -> stok', uretimEmirleri.kartNumaralariCozucusuKaydet, stok.bugunkuKartlar),
    bag('emir bitti -> stok', uretimEmirleri.emirBittiDinle, stok.emirBittiYansit),
    bag('biten emir yeniden açıldı -> stok ayırmayı geri verir', uretimEmirleri.ayirmayiGeriVerenKaydet, stok.ayirmayiGeriVer),
    // 5526: kaynağında muayenenin açık randevusu işle birlikte taşınır ya da kapanır.
    bag('emir iptal -> muayene randevusu', uretimEmirleri.emirIptalDinle, uretimEmirleri.iptalleRandevu),
    bag('emir birleşti -> muayene randevusu', uretimEmirleri.emirBirlestiDinle, uretimEmirleri.birlesmeyleRandevu),
    bag('emir bölündü -> muayene randevusu', uretimEmirleri.emirBolunduDinle, uretimEmirleri.bolunmeyleRandevu),
    bag('emir partilere dağıtıldı -> muayene randevusu', uretimEmirleri.emirDagitildiDinle, uretimEmirleri.dagitimlaRandevu),
    bag('emir iptal -> stok', uretimEmirleri.emirIptalDinle, stok.emirIptalYansit),
    bag('emir birleşti -> stok', uretimEmirleri.emirBirlestiDinle, stok.emirBirlestiYansit),
    // 4641 D2 (Risk D2 koşul 2): kolun ilk adımının payı bölmeyle aynı işlemde üstün ayrılanından kola geçer.
    bag('emir bölündü -> stok', uretimEmirleri.emirBolunduDinle, stok.emirBolunduYansit),
    bag('emir bölündü -> kalite merkezi emre özel numune planı', uretimEmirleri.emirBolunduDinle, kaliteMerkezi.emirBolunduPlani),
    bag('kolun kalan adımları değişti -> stok', uretimEmirleri.kolAdimlariDegistiDinle, stok.kolAdimlariDegistiYansit),
    bag('kolun kalan adımları değişti -> kalite merkezi emre özel numune planı', uretimEmirleri.kolAdimlariDegistiDinle, kaliteMerkezi.kolAdimlariPlani),
    bag('hatalı kol geri alındı -> stok', uretimEmirleri.kolGeriAlindiDinle, stok.kolGeriAlindiYansit),
    // 4282 (Risk p6): dağıtılan emrin ayrılanı partilere aynı işlemde geçer.
    bag('emir partilere dağıtıldı -> stok', uretimEmirleri.emirDagitildiDinle, stok.emirDagitildiYansit),
    bag('emir partilere dağıtıldı -> kalite merkezi emre özel numune planı', uretimEmirleri.emirDagitildiDinle, kaliteMerkezi.emirDagitildiPlani),
    // 4391: üst kaydın açık hazırlık görevleri partilere aynı işlemde geçer (eşleme OP numarasıyla).
    bag('emir partilere dağıtıldı -> projeler hazırlık görevleri', uretimEmirleri.emirDagitildiDinle, async (db: Db, o: { uretimEmriId: number; ustKayit: boolean; partiler: readonly { emirId: number }[]; kisiId: number }) => {
      if (!o.ustKayit) return;
      const idler = o.partiler.map((p) => p.emirId);
      const esler = await uretimEmirleri.partiAdimEsleri(db, o.uretimEmriId, idler);
      const nolar = await uretimEmirleri.emirNolari(db, idler);
      await projeler.dagitimHazirlikTasi(db, {
        ustEmirId: o.uretimEmriId, kisiId: o.kisiId, partiler: idler.map((id) => ({ emirId: id, emirNo: nolar.get(id) ?? String(id), adimEsi: esler.get(id) ?? new Map() })),
      });
    }),
    // 4280 D4: emirde elle alternatif seçimi ve geri alma önce emirdeki kullanımı (net sarf + ayrılan) sorar.
    bag('stok emir kart kullanımı -> emirde alternatif seçimi', uretimEmirleri.ikameKullanimCozucusu, async (db: Db, emirId: number, malzemeNo: number) =>
      Number(await stok.emirdeKullanilan(db, emirId, malzemeNo)) + Number((await stok.emrinRezerveleri(db, emirId)).get(malzemeNo) ?? '0')),
    // 4280 D6a: emirde alternatif seçiminde PPAP uyarısı (kalite merkezi) ve koşula uymayan alternatif siparişi (satın alma, Risk r5).
    bag('kalite merkezi PPAP durumu -> emirde alternatif seçimi', uretimEmirleri.ppapDurumuCozucusu, kaliteMerkezi.parcaninOnayliPpapDurumu),
    bag('satın alma alternatif siparişleri -> emirde alternatif seçimi', uretimEmirleri.emirAlternatifSiparisleriCozucusu, emrinAlternatifSiparisleri),
    bag('fason hareketi -> stok', uretimEmirleri.fasonHareketiDinle, stok.fasonHareketiYansit),
    bag('fason tamamlandı -> kalite merkezi GKK adımı', uretimEmirleri.fasonTamamlandiDinle, kaliteMerkezi.fasonTamamlandiYansit),
    bag('rota operasyon kodu -> plan iş emri satırı', uretimEmirleri.operasyonKoduCozucusu, isEmriOperasyonKodlari),
    bag('plan canlı kaynak -> üretim emrinde planlanan makine/kişi', uretimEmirleri.planlananKaynakCozucusu, canliKaynaklar),
    bag('emir bitti -> sevkiyat', uretimEmirleri.emirBittiDinle, sevkiyat.emirBittiYansit),
    // 4389: dağıtılan emrin serbest bırakılmış ürün kalemi partilere aynı işlemde geçer (stok dinleyicisinden bağımsız).
    bag('emir partilere dağıtıldı -> sevkiyat', uretimEmirleri.emirDagitildiDinle, sevkiyat.emirDagitildiYansit),
    // 4474: adet azalınca fazla ayırma aynı işlemde çözülür; koşul ve uyarılar üst modüllerden tek çözücüyle.
    bag('emir adedi değişti -> stok', uretimEmirleri.emirAdediDegistiDinle, stok.emirAdediDegistiYansit),
    bag('arkon, stok, satın alma, sevkiyat -> adet değişimi', (yayin: typeof arkon.isEmriYayinDurumlari) => uretimEmirleri.adetCozuculeriKaydet({
      terminaldekiAdimlar: async (db: Db, idler: readonly number[]) => new Set([...await yayin(db, idler)].flatMap(([id, d]) => (d.durum === 'tamam' ? [id] : []))),
      malzemeCiktiMi: stok.emreMalzemeCiktiMi,
      ayrilanlar: stok.emrinRezerveleri,
      refakatKartlari: async (db: Db, emirId: number) => (await stok.emrinRefakatKartlari(db, emirId, null)).map((k) => ({ no: k.etiket, adet: k.adet })),
      tedarikler: async (db: Db, emirId: number, isEmriIdleri: readonly number[]) => (await emirTedarikDurumlari(db, [emirId], isEmriIdleri))
        .map((t) => ({ asama: t.asama, talepNo: t.talepNo, siparisNo: t.siparisNo })),
      acikSevkVar: async (db: Db, emirId: number) => (await sevkiyat.acikUrunSevkliEmirler(db, [emirId])).has(emirId),
    }), [stok.emreMalzemeCiktiMi, stok.emrinRezerveleri, stok.emrinRefakatKartlari, emirTedarikDurumlari, sevkiyat.acikUrunSevkliEmirler]
      .every((f) => typeof f === 'function') ? arkon.isEmriYayinDurumlari : undefined),
    // 4673: üst emrine dönen partiye bağlı fason siparişi, gidiş kalemi ve üretim lotu kapanan emirde sahipsiz kalmasın.
    bag('satın alma, sevkiyat, stok -> partinin üst emre dönüşü', (tedarik: typeof emirTedarikDurumlari) => uretimEmirleri.ustDonusCozuculeriKaydet({
      tedarikler: (db, isEmriIdleri) => tedarik(db, [], isEmriIdleri),
      acikGidisVar: sevkiyat.acikFasonGidisiVarMi, uretimLotuVar: stok.emrinHazirlananLotuVar,
      talepleriKilitle: async (db, isEmriIdleri) => talepleriEmirIcinKilitle(db, [...new Set((await tedarik(db, [], isEmriIdleri)).map((t) => t.talepId))]),
    }), [sevkiyat.acikFasonGidisiVarMi, stok.emrinHazirlananLotuVar].every((f) => typeof f === 'function') ? emirTedarikDurumlari : undefined),
    bag('satın alma, sevkiyat, stok -> SmartES bağını koparma', (engeller: typeof kopmaEngelleri) => uretimEmirleri.kopmaCozuculeri({
      engeller, kaybolanlar: stok.kopmadaKaybolanlar, araParca: stok.kopmaAraParcalari, araParcaCikar: stok.kopmaAraParcaCikar,
    }), [emirSiparisSatirlari, sevkiyat.acikFasonGidisiVarMi, sevkiyat.acikUrunSevkliEmirler, sevkiyat.emirlerinSevkDurumu, stok.kopmadaKaybolanlar, stok.kopmaAraParcalari, stok.kopmaAraParcaCikar]
      .every((f) => typeof f === 'function') ? kopmaEngelleri : undefined),
    bag('emir bitti -> rota gerçekleşen süre önerisi', uretimEmirleri.emirBittiDinle, rotaEmirBittiYansit),
    // Dinleyicilerin ilki: parçası ayrılan partinin planı ve terminal iletisi yeni lotla kurulur.
    bag('adım bitti -> stok, partilerin lot payı', uretimEmirleri.adimBittiDinle, stok.adimBittiYansit),
    bag('fason tamamlandı -> stok, partilerin lot payı', uretimEmirleri.fasonTamamlandiDinle, stok.adimBittiYansit),
    bag('adım bitti -> rota gerçekleşen süre önerisi', uretimEmirleri.adimBittiDinle, rotaAdimBittiYansit),
    bag('iş emri kopyalandı -> rota şartname sabiti', uretimEmirleri.isEmriKopyalandiDinle, isEmriKopyalandiYansit),
    bag('fason hareketi -> sevkiyat', uretimEmirleri.fasonHareketiDinle, sevkiyat.fasonHareketiYansit),
    bag('fason tamamlandı -> sevkiyat kalemleri', uretimEmirleri.fasonTamamlandiDinle, sevkiyat.fasonTamamlandiYansit),
    bag('plan makine ayrımı -> üretim emirleri', uretimEmirleri.planAyrimiCozucusu, canliMakineAyrimlari),
    // 4623 B (Risk k4): SmartES'te açık, CORE'a yazılmamış iş terminal başlatmasında Uyarır.
    bag('SmartES açık iş -> üretim emirleri başlatma', uretimEmirleri.smartesAcikIsCozucusu, smartesAcikIsMakineleri),
    // 4677: SmartES emrinin iptal ve arşiv kapısı (satırlar SmartES'te kapalı mı, yazılmamış sayım var mı).
    bag('SmartES satır durumu -> SmartES emrinin iptal ve arşivi', uretimEmirleri.smartesKapanisCozucusu, smartesKapanisDurumu),
    // 4081: izleme listesinin planlanan başlangıç ve bitişi canlı plandan.
    bag('canlı plan -> üretim emirleri listesinin planlanan zamanı', uretimEmirleri.planZamaniCozucusu, canliPlan),
    // 5657: emrin planlanan bitişi Kokpit'in hesabıyla.
    bag('plan -> üretim emrinin planlanan bitişi', uretimEmirleri.planBitisiCozucusu, emirPlanBitisleri),
    // 3784 dilim 2: Hazırlık'ın parça ataması planın payını ezer (sayım ve makine ekleme atanana bakar).
    bag('plan payları -> üretim emirleri terminali', uretimEmirleri.planPaylariCozucusu, async (db: Db, isEmriIdleri: readonly number[]) => arkon.sahaliPaylar(db, await canliPaylar(db, isEmriIdleri))),
    bag('kontrol lotlarının sayımı ve kararı -> üretim emirleri', uretimEmirleri.kontrolLotuDurumuCozucusuKaydet, arkon.kontrolLotuKayitlari),
    bag('arkon saha ataması -> üretim emirleri başlatma', uretimEmirleri.sahaAtamasiCozucusu, arkon.sahaAtamasiHedefi),
    bag('arkon haftalık hedef -> haftalık rapor', uretimEmirleri.haftalikHedefCozucusu, arkon.haftalikHedef),
    bag('arkon ilk parça isteği -> üretim akışı elle giriş', uretimEmirleri.elleIlkParcaCozucusu, arkon.adimIlkParcaIstegi),
    bag('stok hammadde girişi -> üretim akışı elle giriş', uretimEmirleri.hammaddeGirisiCozucusu, stok.hammaddeGirisiIzle),
    bag('rota, satın alma ve stok -> sipariş açılışı', (emirBaglari: typeof siparisEmirBaglari) => uretimEmirleri.siparisAcilisiCozuculeriKaydet({
      turunRotasi: rotaSiparisAcilisiRotasi, revizyonunRotasi: rotaRevizyonunRotasi, emreKopyala: rotaEmreKopyala, emirBaglari,
      rezervesiVar: async (db, emirId) => (await stok.emrinRezerveleri(db, emirId)).size > 0,
      altParca: { rotalilar: rotaRotasiYazilanlar, agac: rotaAltParcaAgaci, serbest: stok.yeniIseSerbest, bekledigi: stok.emirlerinBekledigi },
    }), [uretimEmirleri.siparisAcilisiCozuculeriKaydet, rotaSiparisAcilisiRotasi, rotaRevizyonunRotasi, rotaEmreKopyala, rotaAltParcaAgaci, emirTedarikDurumlari, stok.emirMalzemeFisleri, stok.emreMalzemeCiktiMi, stok.emrinRezerveleri, stok.yeniIseSerbest, stok.emirlerinBekledigi]
      .every((f) => typeof f === 'function') ? siparisEmirBaglari : undefined),
    // 3576: iptal olayı aynı işlemde emrin açık hazırlık görevlerini kapatır; 15 dakikalık iş yedek kalır.
    // 4877: majör ve kritikte hatalı parçanın kararı kurul imzası bekler; bekleyen kayda ikinci karar yazılmaz.
    bag('hatalı kaydı kurul imzasında mı -> kalite merkezi', uretimEmirleri.hataliKurulCozucusuKaydet, kaliteMerkezi.kurulBeklemeleri),
    bag('hatalı kaydın kurulu onaylandı mı -> kalite merkezi', uretimEmirleri.onayliKurulCozucusuKaydet, kaliteMerkezi.onayliKurulKarari),
    bag('hatalı kaydı kurul reddetti mi -> kalite merkezi', uretimEmirleri.kurulReddiCozucusuKaydet, kaliteMerkezi.kurulReddi),
    // 5453: planlamanın onayladığı rework aynı işlemde uygunsuzluk kaydını, Geç kipindeki kurulu ve adımın şartnamesini yazar.
    bag('rework önerisi uygulandı -> kalite merkezi', uretimEmirleri.reworkUygulandiCozucusuKaydet, kaliteMerkezi.reworkUygulandi),
    bag('rework adımının şartnamesi -> rota', uretimEmirleri.reworkSartnamesiCozucusuKaydet, rotaEkAdimSartnameleri),
    bag('emir iptal -> kalite kurul imzası görevleri', uretimEmirleri.emirIptalDinle, kaliteMerkezi.emirIptalKurulGorevleri),
    bag('emir iptal -> projeler hazırlık görevleri', uretimEmirleri.emirIptalDinle, projeler.emirIptalHazirlikKapat),
    // 2319 (2311 S7, S10): saha olayı canlı planı bayat işaretler (plan değişmez); Arkon periyodik bakımı plan girdisine duruş olarak girer.
    bag('emir bitti -> plan bayat işareti', uretimEmirleri.emirBittiDinle, bayatEmirBittiYansit),
    bag('fason hareketi -> plan bayat işareti', uretimEmirleri.fasonHareketiDinle, bayatFasonHareketiYansit),
    // 4410: fason gidişi düzeltmesi fasonHareketiBildir'i çağırmaz; dinleyicileri tek liste: stok, sevkiyat, plan (Risk k1).
    bag('fason gidişi düzeltildi -> stok', uretimEmirleri.fasonGidisiDuzeltildiDinle, stok.fasonGidisiDuzeltildiYansit),
    bag('fason firması sonradan seçildi -> stok', uretimEmirleri.fasonFirmasiSecildiDinle, stok.fasonFirmasiSecildiYansit),
    bag('fason gidişi düzeltildi -> sevkiyat kalemi', uretimEmirleri.fasonGidisiDuzeltildiDinle, sevkiyat.fasonGidisiDuzeltildiYansit),
    bag('fason gidişi düzeltildi -> plan bayat işareti', uretimEmirleri.fasonGidisiDuzeltildiDinle, bayatFasonGidisiDuzeltildiYansit),
    // Son durur: adımın bitişi sevkiyatın ve stoğun düzeltilmiş hâlini görür.
    bag('fason gidişi düzeltildi -> kararı verilmiş adım biter', uretimEmirleri.fasonGidisiDuzeltildiDinle, stok.fasonGidisiDuzeltilinceBitir),
    bag('adım bitti -> plan bayat işareti', uretimEmirleri.adimBittiDinle, bayatAdimBittiYansit),
    // 4695: eksik bitirilmiş adım yeniden açıldı.
    bag('adım yeniden açıldı -> stok, sonraki operasyonun hurdası', uretimEmirleri.adimYenidenAcildiDinle, stok.adimYenidenAcildiYansit),
    bag('adım yeniden açıldı -> arkon sonuç belgesi açılır', uretimEmirleri.adimYenidenAcildiDinle, arkon.adimYenidenAcildiSonucunuAc),
    bag('sayılmış parça hatalıya ayrıldı -> terminal sayımı düşer', uretimEmirleri.sayilmisAyrildiDinle, arkon.sayilmisAyrildiSayimdanDus),
    bag('adım yeniden açıldı -> plan bayat işareti', uretimEmirleri.adimYenidenAcildiDinle, bayatIsEmirleriDegistiYansit),
    bag('adım yeniden açıldı -> SmartES gönderim tetiği', uretimEmirleri.adimYenidenAcildiDinle, smartesGonderimTetigi),
    bag('iş emirleri değişti -> plan bayat işareti', uretimEmirleri.isEmirleriDegistiDinle, bayatIsEmirleriDegistiYansit),
    // 4693 D3: emrin makinesi değişince açık terminal işi yeni makinesinde kendiliğinden gösterir.
    bag('iş emirleri değişti -> terminal paket iletisi', uretimEmirleri.isEmirleriDegistiDinle, arkon.isEmirleriPaketIletisiGonder),
    // 4732: sonraki adımların hedefi önceki adımın kaybıyla, bölünmeyle ve kolun katılmasıyla değişir; açık terminal eski hedefi göstermesin.
    bag('adım bitti -> terminal paket iletisi', uretimEmirleri.adimBittiDinle, arkon.isEmirleriPaketIletisiGonder),
    bag('fason tamamlandı -> terminal paket iletisi', uretimEmirleri.fasonTamamlandiDinle, arkon.isEmirleriPaketIletisiGonder),
    bag('emir bölündü -> terminal paket iletisi', uretimEmirleri.emirBolunduDinle, arkon.isEmirleriPaketIletisiGonder),
    bag('emir birleşti -> terminal paket iletisi', uretimEmirleri.emirBirlestiDinle, async (db: Db, o: { hedefEmirId: number }) => arkon.isEmirleriPaketIletisiGonder(db, { uretimEmriId: o.hedefEmirId })),
    bag('emir iptal -> plan bayat işareti', uretimEmirleri.emirIptalDinle, bayatEmirIptalYansit),
    // 4898: işin iptali bağlı satın alma talebini kapatmaz; satın almaya haber verir.
    // 4898: iptal penceresinde seçilen talep emirle birlikte kapanır.
    bag('emirle kapatılabilir talepler -> satın alma', uretimEmirleri.kapatilabilirTalepCozucusu, emirleKapatilabilirTalepler),
    bag('emirle kapanacak talebin kilidi -> satın alma', uretimEmirleri.talepKilitleyicisi, talepleriEmirIcinKilitle),
    bag('emirle kapanan talep -> satın alma', uretimEmirleri.talepKapaticisi, emirleTalepleriKapat),
    bag('emir iptal -> satın alma bildirimi', uretimEmirleri.emirIptalDinle, satinAlmaEmirIptalYansit),
    bag('emir iptal -> arkon sonuç belgesi kapanır', uretimEmirleri.emirIptalDinle, arkon.emirIptalSonuclariniKapat),
    // 4531: adımı değiştiren olaylar SmartES iş emri gönderimini beklemeden tetikler (yalnız bellek işareti; 5 dk tur yedek).
    bag('iş emirleri değişti -> SmartES gönderim tetiği', uretimEmirleri.isEmirleriDegistiDinle, smartesGonderimTetigi),
    bag('emir açıldı -> SmartES gönderim tetiği', uretimEmirleri.emirAcildiDinle, smartesGonderimTetigi),
    bag('emir iptal -> bekleyen hatalı parça sonuçlandı bildirimi', uretimEmirleri.emirIptalDinle, uretimEmirleri.iptalleSonuclandi),
    bag('emir birleşti -> bekleyen hatalı parça sonuçlandı bildirimi', uretimEmirleri.emirBirlestiDinle, uretimEmirleri.birlesmeyleSonuclandi),
    bag('emir iptal -> SmartES gönderim tetiği', uretimEmirleri.emirIptalDinle, smartesGonderimTetigi),
    bag('emir bitti -> SmartES gönderim tetiği', uretimEmirleri.emirBittiDinle, smartesGonderimTetigi),
    bag('adım bitti -> SmartES gönderim tetiği', uretimEmirleri.adimBittiDinle, smartesGonderimTetigi),
    bag('emir bekletmesi değişti -> SmartES gönderim tetiği', uretimEmirleri.emirBekletmesiDegistiDinle, smartesGonderimTetigi),
    // Hazırlık durdurucuları (120-122 a, denetim #14): sahipler üretim emirlerini okur, durumları ters yönde bağlanır.
    bag('CNC kurulumu (iş emri) -> başlatma hazırlığı', uretimEmirleri.cncHazirlikCozucusu, cncKurulum.isEmriHazirlikDurumlari),
    bag('çizim revizyonu -> başlatma hazırlığı', uretimEmirleri.cizimHazirlikCozucusu, arkon.emirCizimDurumlari),
    bag('paket yayını -> hazırlık matrisi', uretimEmirleri.yayinHazirlikCozucusu, arkon.isEmriYayinMaddeleri),
    bag('terminal kapısı -> hazırlık listesinde gönderildi bilgisi (5363)', uretimEmirleri.terminalHalleriCozucusu, arkon.isEmriTerminalHalleri),
    // 3249-2 a: "Şablona da ekle" rota şablonuna yazar. 3494-3 a: ek madde emrin listesindedir, ayrı bağı yoktur.
    bag('emre gelen şablon -> adım durumu', uretimEmirleri.sablonOzetleyiciKaydet, emreGelenSablonOzetleri),
    bag('şablona da ekle -> rota şablonu', uretimEmirleri.sablonaEkleyiciKaydet, emreGelenSablonaAdimEkle),
    bag('rota revizyonu -> hazırlık uyarısı', uretimEmirleri.rotaHazirlikCozucusu, emirRotaHazirliklari),
    // 3968 a: "Okudum, anladım" kaydı Reçete ve Rota'nın okuma defterindedir; madde hâli ve terminal onayı oradan okunur ve yazılır.
    bag('talimat okuma defteri -> talimat okundu maddesi', uretimEmirleri.talimatOkumaOkuyucusuKaydet, rotaTalimatOkumaDurumlari),
    bag('terminal onayı -> talimat okuma defteri', uretimEmirleri.talimatOkumaYazicisiKaydet, (db: Db, k: Kullanici, g: { isEmriId: number; talimat: RotaTalimatKunyesi }) => rotaTalimatOkunduYaz(db, k.id, g)),
    bag('emre sabitlenen şartname -> terminal şartname kartı', uretimEmirleri.sartnameOkuyucusuKaydet, rotaIsEmriSartnameleri),
    // 3755: rotanın yürürlüğe alındığı andaki çizim; emir açılışında parça revizyonu farkı uyarısı.
    bag('rota yürürlük anı -> parça revizyonu uyarısı', uretimEmirleri.rotaYururlukCozucusuKaydet, rotaRevizyonYururlukleri),
    // 4484: emrin açıldığı rota ve revizyonu (liste sütunu, Emir bilgileri).
    bag('rota künyesi -> emir listesi ve Emir bilgileri', uretimEmirleri.rotaKunyeCozucusuKaydet, rotaEmirRotaKunyeleri),
    bag('aparat (rota adımı, stok) -> hazırlık uyarısı', uretimEmirleri.aparatHazirlikCozucusu, (db: Db, idler: readonly number[]) => isEmriAparatHazirliklari(db, idler, stok.malzemeStokDurumlari)),
    bag('açık tedarik (satın alma) -> adım durumu', uretimEmirleri.adimTedarikCozucusu, emirTedarikDurumlari),
    bag('malzeme kartı basımı (Etiket Merkezi) -> hazırlık listesi (4711)', uretimEmirleri.emirMalzemeKartiCozucusu, etiketMerkezi.emirlerinMalzemeKartlari),
    bag('fason sipariş tedarikçisi (satın alma) -> Üretim akışı', uretimEmirleri.fasonSiparisCozucusu, fasonSiparisTedarikcileri),
    bag('istasyonda parça (stok) -> rota uygulama, dış kontrol', uretimEmirleri.istasyondaParcaOkuyucusu, stok.istasyondaParcaOlanAdimlar),
    bag('verilmiş artan parça (stok) -> rota uygulama', uretimEmirleri.verilmisParcaOkuyucusu, stok.verilmisParcaliAdimlar),
    bag('rota uygulandı -> artan parça onay isteği (stok)', uretimEmirleri.rotaUygulandiDinleyicisi, stok.rotasiUygulananIsinIstekleri),
    bag('ölçü aleti (rota adımı, kalibrasyon) -> hazırlık uyarısı', uretimEmirleri.olcuAletiHazirlikCozucusu, isEmriOlcuAletiHazirliklari),
    bag('girdi stoğu -> hazırlık uyarısı', uretimEmirleri.malzemeHazirlikCozucusu, stok.isEmriMalzemeHazirliklari),
    bag('takım ömrü -> hazırlık uyarısı', uretimEmirleri.takimHazirlikCozucusu, cncKurulum.isEmriTakimHazirliklari),
    bag('plandaki takım değişimi -> hazırlık uyarısı', uretimEmirleri.takimHazirlaCozucusu, (db: Db, idler: readonly number[]) => isEmriTakimHazirlaDurumlari(db, idler)),
    bag('değişiklik emri kararı -> emir beklemesi', uretimEmirleri.degisiklikKarariCozucusuKaydet, uretimEmirlerininKararlari),
    // 4952: müşteri onayı bekleyen revizyon -> emir sayfasının bilgi satırı.
    bag('müşteri onayı bekleyen revizyon -> emir sayfası', uretimEmirleri.musteriOnayiCozucusuKaydet, musteriOnayiBekleyenRevizyonlar),
    bag('ölçüm -> kapanış', uretimEmirleri.olcumKapanisCozucusu, kaliteMerkezi.kapanisOlcumDurumlari),
    bag('NCR -> kapanış', uretimEmirleri.ncrKapanisCozucusu, kaliteMerkezi.kapanisNcrDurumlari),
    bag('izlenebilirlik -> kapanış', uretimEmirleri.izlenebilirlikKapanisCozucusu, stok.kapanisIzlenebilirlikDurumlari),
    bag('stok -> kapanış', uretimEmirleri.stokKapanisCozucusu, stok.kapanisStokDurumlari),
    bag('fason -> kapanış', uretimEmirleri.fasonKapanisCozucusu, stok.kapanisFasonDurumlari),
    bag('sevkiyat -> kapanış', uretimEmirleri.sevkiyatKapanisCozucusu, sevkiyat.kapanisSevkiyatDurumlari),
  ];
}
