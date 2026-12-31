import { createHash, randomUUID } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { kayitNoktasi, vtBaglantiDoldu, vtHataIzi, vtSureDoldu, vtUlasilamadi } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI, BEKLEME_NEDENI_ADLARI, kuralGecisiAyrintisi, makineDoluAyrintisi, sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { UygulamaHatasi, bulunamadi, cakisma, cokIstek, dogrulama, eskiSurum, gecersiz, kapsamDisi, mesgul, yetkiYok } from '#cekirdek/hata.ts';
import { kapsamSuzgeci, kapsamdaMi, kisininKapsami } from '#cekirdek/kapsam.ts';
import type { Kapsam } from '#cekirdek/kapsam.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import type { DenetimSecimi, IkiliCevap } from '#cekirdek/uc.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Istasyon } from '#paylasilan/sozlesme/istasyonlar.ts';
import type {
  ArkonDeposu, ArkonRefakatKarti, CalismaDevralGovdesi, CihazBagiGovdesi, KuralGecisiOnayGovdesi, KuralGecisiRedAyrintisi, CalismaDevralRedAyrintisi, ArkonKayitTuru, ArkonOzetiCevabi, ArkonKisi, ArkonRolu, BelgeYazCevabi, BitisEksigi, IletilerCevabi, IslerimCevabi, KayitEkleCevabi, MakineAyrimlariCevabi, MakineDevralGovdesi, MakineDoluRedAyrintisi, SayarakBitirCevabi, SayarakBitirGovdesi, YansimalarCevabi, YansimaYenidenCevabi, YansimaSonucu as ListeSonucu,
  MerkezBelgelerCevabi, MerkezEkleCevabi, MerkezKontrolCevabi, SonOlaylarCevabi, AnomaliCevabi, AnomaliIstasyonSatiri, AnomaliIstatistikCevabi, OperatorOzetiCevabi, OzetDonemi, AnomaliKisiSatiri, AnomaliMakineSatiri,
} from '#paylasilan/sozlesme/arkon.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { AZAMI_DOSYA, AZAMI_HAZIRLIK_MADDESI } from '#paylasilan/sozlesme/arkon.ts';
import type { HazirlikMaddeleriCevabi, HazirlikMaddesiOlayi, KuyrukSiralaGovdesi, SahaAtamasiGovdesi, SahaAtamasiCevabi } from '#paylasilan/sozlesme/arkon.ts';
import type { IlkParcaSecimi } from '#paylasilan/sozlesme/rota.ts';
import type { UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { durusNedenleriniListele, hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { aletKimlikleri, aletlerVeKayitlari, olcumAletiGecerliMi } from '../kalibrasyon/disari.ts';
import { kmNumuneDegisimiGecerli, kmNumuneDegisimiGerekli } from './km-numune-ceviri.ts';
import { emreOzelPlanli, paketinNumunePlani } from '#paylasilan/km-operasyon.ts';
import { lotParcasiGelmediIletisi } from '#paylasilan/kontrol-lotu-bolme.ts';
import { etkinAqlKurallari, isEmriIlkParcaPlanlari, studyoParcasi, taslakResimleri } from '../kalite-merkezi/disari.ts';
import { kmPlaniBagli, kmTaslakDoldur, sablonPlaniniAyikla } from './km-plan-ceviri.ts';
import { adimIlkParcaKararlari, ilkParcaKararlari, lotKarariYaz, muayenePlaniOner, topluMuayeneOkumasi, emirNumuneleri, numuneIste, numuneKarariVer, numuneOku, olcumYaz } from '../kalite-merkezi/disari.ts';
import type { KmOlcumKaynagi, KmOlcumVerisi } from '../kalite-merkezi/disari.ts';
import {
  ekipler, ekiplerinUyeleri, eskiKoddanKimlikCoz, isMerkezleri, istasyonGetir, istasyonKisiAtamalari, istasyonYetkinlikleri, makineGetir, istasyondakiMakineler, istasyonKisileri, istasyonlar, kisininIzinliIsMerkezleri, kisilerinIzinliIsMerkezleri, aktifMakineler, calisirMakineler,
  istasyonKapasitesi, kapasiteKaynaklari, makineKisiAtamalari, makineYetkinlikleri, planAyarlari, makineler, makineDurumlari, makineDurumuYaz, operasyonTipleri, uretimKaynaklari,
} from '../istasyonlar/disari.ts';
import { projeAdlari } from '../projeler/disari.ts';
import { kisiAdlari, kisiBayrakliMi, kisileriListele, kisilerinIslemleri, kisilerinRolIslemleri, kullaniciYukle } from '../kisiler/disari.ts';
import { malzemeAra, malzemeOzetleri } from '../malzemeler/disari.ts';
import { malzemeIstegiAc, malzemeIstekleri, numuneKarariYansit, numuneTeslimi, emrinRefakatKartlari, istasyonLotKarari, lotStoktaIzleniyorMu, uretimGirdiUyarisi, yenidenKabulDurumu, yenidenSunulanLotuKabulEt } from '../stok/disari.ts';
import { lotuAsanSayim, sunulanAdet } from './lot-adedi.ts';
import { yayiniOnayliIsler } from './terminal-hali.ts';
import { bekleyenSiralar, canliPaylar, canliSira, canliYerlerAraligi, kuyruguSirala, taslaktakiler } from '../plan/disari.ts';
import { adimEtkinSureleriToplu, adimIlkParcaSecimleri, gecerliTalimatlarToplu, girdisiEksikRevizyonlar, patlatmaDugumleri, revizyonKunyeleri, revizyonlarinOperasyonKimlikleri } from '../rota/disari.ts';
import { basladigiGunTakvimi, basladigiGunTakvimleri, calismaTakvimi, calismaTakvimleri, takvimGunleri, vardiyaMatrisi, vardiyaTanimlari } from '../vardiya/disari.ts';
import { genelIzinTuru, izinliKisiler, kisininFazlaMesaisi, kisininIzinleri, kisininKalanIzni } from '../ik/disari.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { cagriEkibindeMi, ekipCagrisiBildir } from '../bildirim/disari.ts';
import { kayitlaraBagliBelgeler, yayindakiBelgeDosyasi, yayindakiBelgeler, yayindaOzetMi } from '../belge-merkezi/disari.ts';
import { depoDolulugu, eksikDosyalar as kisininEksikDosyalari, modulDeposuTutamagi } from '../dosya/disari.ts';
import type { BagSiniri, SaklananTur } from '../dosya/disari.ts';
import { isEmriHazirlikDurumlari } from '../cnc-kurulum/disari.ts';
import {
  acikEmir, acikEmirler, bitisEksigi, emriUstleriyleKilitle, emirAyar, emirBaslat, emirBitir, emirDevam, emirDurdur, emirDuraklat, hazirlikDevam, hazirlikDurdur, hazirlikHali, hazirligiDuranAdimlar, emirDurumlari, emirOzeti, emirSayim, isEmriOzeti, isEmriOzetleri, katil, katilimAyril, katilimDuraklat, katilimlar, operatorTerminaliyle,
  adimAdetleriniOku, bitmisAdimHedefleri, calismaDevral, payBaslat, payBirak, payCalismasiDevral, payDurusunuBitir, payHalleri, payHatalilari, payinKolaAyrilani, type AdimPayHatalilari, emirlerinBaskiRevizyonlari, hataliAdimToplamlari, yeniBitenEmirler, makineDevral, partiKomutuReddi, planlamaKollari, planlanacakIsEmirleri, rotasizIsEmirleri, uretimEmriOzeti, aralikAdetleri, emriStoktanOnceKilitle, katilimSureleri, sonGirisler,
  bitenIsEmirleri, gunlukAralikAdetleri, isEmriPlanBilgileri, kisininGunlukIsEmirleri, kisininHurdaNedenleri, kisininIsEmirleri, komutOnbellegiyle, standartSureler,
  makineAyrimlari as emrinMakineAyrimlari, kisininAcikIsleri, emirlerinMalzemeIhtiyaci, adimliEmirAyrintisi, emirlerinProjeleri, isEmriDugumleri, kararBekleyenAdimlariKilitle, kararliSayimiSonuclandir, isEmriZamanlari,
  elleDurdurmaNedeni, adimOnculBilgileri, emirAdimlari, adimUretimBilgileri, adimSaglamlari, ayariYapilanAdimlar,
  elleOnayliMaddeler, gelenParcaAdimlari, elleMaddeBul, elleMaddeEkle, elleMaddeOlayiEkle, elleMaddeler, atamaIcinDuraklat, payIcinMakineyiBirak, isEmriAdayMakineleri, adimlarinCalisilanMakineleri, gondermeEtkileri, gondermeSablonlari, isEmriTalimatSayilari, yayinIcinUstEmriKilitle,
} from '../uretim-emirleri/disari.ts';
import type { Emir, Katilim } from '../uretim-emirleri/disari.ts';
import { adimCalismaSahipleri, KONTROL_LOTU_ILETILERI, kontrolLotlari, kontrolLotlariniSabitle, kontrolLotuNumarasiMi, operatorUyarisiAcik } from '../uretim-emirleri/disari.ts';
import { lotBelgesi, lotOlayi, lotlarinGelmeyeni, lotPaketiKapisi, otekiLotlar, paketinLotu, yenidenAcilacakLotlar } from './kontrol-lotlari.ts';
import { adimSmartesCalismalari } from '../smartes/disari.ts';
import { planliDuruslarinHepsi, planliDurusSilArkon, planliDurusYaz } from '../vardiya/disari.ts';
import type { ArkonDurusHedefi, PlanliDurusKaydi } from '../vardiya/disari.ts';
import {
  ILETILER, ILETI_YENIDEN_YUKLE, cagriBildirimi, cagriIletisi, cagriIletisiMi, belgedenDurusa, durusBelgeKimligi, durusBelgeKimligindenId, durustenBelgeye, iletiBasi, iletiKacirildi, KONUMLU_DEPOLAR, KONUMLU_KAYITLAR, KONUMSUZ, arkonRoluSec, belgeBicimiHatasi, belgeKonumu, kayitBicimiHatasi, durusNedenleriniCevir, cagriAmiriMi, cagriUstlenmesi,
  GERI_ALMA_NEDENI, yenidenAcilanSonuc, sayimiDusenSonuc,
  adimEmirDurumu, emirPaketKimligi, hazirlikEksigi, parcaPaketKimligi, paketParcasi, butunPaketSablonu, parcaYayini, parcaSayimReddi, payYolu, lotYolu, lotunHali, payinDurduguYer, payinHali, payinKisisi, paySayimMakineleri, PARCA_OTEKI_CALISIYOR, makineSecimi, type PayBaglami, type PayKaydi, type PayYolu, emirdenTaslakPaket, isEmriPaketKimligi, isEmrindenTaslakPaket, depoArdiliVar, paketTuru, paketinEmri, paketIsEmri, PAKET_ADIM_SIRASI, ROTALI_EMIR_PAKETI,
  ISTASYONSUZ_YAYIN, PLANSIZ, partiKomutu, planBaslatmaReddi, yayinDenetlenir, yayinKapali, cizimOnayiGecer, planDurumlari, planSiralayabilirMi, planSirasiReddi, planSirasiTasinacaklar, siraOnaylari, siraOnayiniYaz, kisiAdlariniYaz, kisiKaynaklari,
  KUYRUK_ILETILERI, SAHA_ATAMASI_ILETILERI, eksiAlaniniEkle, ayarAlaniniEkle, hazirlikDurusuAlaniniEkle, hataliAlaniniEkle, parcaHatalisiEkle, saglamAlaniniEkle, halAlaniniEkle, kuyrukAlanlariniEkle, kuyrukSirasiReddi, planSaatleri,
  plansizKaynak, rotaAnahtari, sablonPaket, devamAlaniniEkle, tabanCoz, tmiAlanlariniYaz, tmiBirlesikSurum, hurdaNedenleriniCevir, stokaBagliMi, stokDurumuyla, stokIstegiKaynagi, stokIstegiKarari, numuneTeslimGirdisi, numuneTesliminiKoru, numuneTeslimAlma, numuneTeslimAlindiDamgala, kaliteIstasyonuSec, tekKaliteIstasyonu, lotKarariGirdisi, oncekiLotKararlari, yenidenSunumNotu, yenidenSunumAlaniniEkle, type YenidenSunum, lotKarariKoru, lotSayildiIletisi, lotPaketi, lotKarariDamgala, KALITE_KARARI_ROLLERI,
  icerikSurumu, devirNotuIstasyonu, planYokDamgala, gonderimDamgala, eksikleReddi, gondermeDenetimi, yeniYayinMi, gondermeDurdurIletisi, gondermeIziniKoru, gondermeUyarisiDamgala, uyariBirlestir, baslatmaKaydiKarti, kayittakiKuralGecisi, KURAL_GECISI_ALANI, KURAL_GECISI_KAYDI_YOK, KURAL_GECISI_BASKASININ, KURAL_GECISI_COZULDU, guvensizCizimleriAyikla, hazirVeriyiAyikla, hazirVeriyiKoru, hazirVeriyiBol, hazirVeriyiDoldur, hazirIsaretKaynagi, gelenIsaretiAt, acikIstekMi, alanOku, istekKmPlani, istekKarari, kmKarariniAynala, periyodikNumuneler, periyodikRetAcik, numuneTeslimKaynagi, kmOlcumGruplari, kmUyarisiniYaz, KM_UYARILARI, ilkParcaGereksinimi, ilkParcaSecimiCoz, ilkParcaKuraliDegisti, ilkParcaKuraliOku, tmiAqlPlani, iletiKonumu, kapsamdaMiKisitli, konumBosMu, kayitKonumu, kayitSutunlari, konumKimlikleri, ikinciKontrolEksik, ilkParcaOlculeri, gizliYansimaTuru, gecikmeliSayimReddi, tmiRetIletisi, ilkParcaSayimiAsildi, kararBekleyenAdet, KARAR_BEKLIYOR_ALANI, yenidenIlkParcaAni, yenidenIlkParcaTabani, ILK_PARCA_ADEDI, ilkParcaYenidenSorulur, yenidenIlkParcaAcik, yenidenKarariDamgala, yenidenKarariDegisti, kodlarAyir, konumCoz, okuyabilirMi, paketEmri, paketIstasyonuReddi, paketKonumu, paketMakinesi, tesisHaritasiKur, baskasininKaydi, kayitGovdesi, kayitReddi, gunlukSatirlari, iptalKapanisi, iptalKapanisiniKoru, olcuIzleriniKoru, IPTAL_KAPANIS_NEDENI, silmeCakisiyorMu, sunucuIletisiMi, tesisKur, tmiAyariMi, yazimCakisiyorMu, arkonVardiyalari, arkonTatilleri, arkonAletleri, TMI_AYARLARI,
  BITMIS_BITIR, DOSYA_KOTASI, olcumAletleri, operatorAleti, islemImzasi, yoklamaDenetimiGecerli, katilimYolu, tmidekiDurum, ZATEN_CALISIYOR, GIZLI_YANSIMA_TURLERI, SAYIM_BEKLIYOR_UYARISI, ILETI_HIZI, ISTEK_KILIT_BUTCESI_MS, KILIT_BEKLEME_MS, KUYRUK_DEGISIKLIK_YOK, HAZIRLIK_BITTI, HAZIRLIK_DEGISIKLIK_YOK, arizaCagrisi, SAYIM_ERTELEME, yansimaNedeni, yansimaSirasi, YANSIYAN_KAYITLAR, yansimaKarari, yenidenDenemeReddi, YENIDEN_YALNIZ_HATALI, alanYetkisiReddi, belgeRoluReddi, eskiOnayiKoru, bekletmeAlaniniEkle, sayimKaynagiAlaniniEkle, smartesCalismaAlaniniEkle, type SmartesCalismaAlani, adayMakineleriAlaniniEkle, ayniIstasyonAdayKodlari, calisilanMakineKodlari, calisilanMakinelerAlaniniEkle, bitisYazilmadiAlaniniEkle, TEK_MAKINE, bitenEmirIsareti, bitmisIsReddi, hizSiniriAsildi, iletiReddi, kayitRoluReddi, kisiAlanlariniDoldur, yazmaReddi, yayinEksigi, yerelPaketReddi, yeniSurum, yetkiMatrisi, yuklemeKotasiHatasi,
  cizimRevizyonuReddi, malzemeCizimleri, merkezDosyaAdi, merkezDosyaTipi, merkezDurumu, paketMerkezDosyalari, merkezTuruMu, merkezdenAlabilirMi, merkezDurumunuOkuyabilirMi,
  HAZIRLIK_MADDESI_ILETILERI, hazirlikMaddesiOlayReddi, cihazBaglayabilir,
  KAYIT_YAZARLARI, KENDI_YENIDEN_EMIRSIZ, KENDI_YENIDEN_MESGUL, KENDI_YENIDEN_SONRADAN_SAYILDI, KENDI_YENIDEN_YALNIZ_RET, kendiSayimYenidenReddi,
  bakimAcikMi, hazirlikBekliyorMu, kaliteBekliyorMu, arizaMakineGecisi, acikArizaMi, ARIZA_ACIKLAMASI,
  adetEksikMi, araliklariBirlestir, araliklariKes, beklenenTopla, bitenIsBeklenen, girisYokAktifDakika, girisYokMu, isEmriBeklenenAdet, kaynakKarsilastir, kesinBeklenen, kisiBeklenen, makineIzinliMi, toplamOran, uretimOrani,
  donemAraligi, donemTopla, etkinGun, gunEkle, gunSiniri, isEmriBeklenenBirlestir, istasyonIsaretli, kalanAdet, kapanacakGunler, performansOrani, planliUretim,
  donemBaslangici, donemBasarisi, ekipOrtalamasi, fazlaMesaiSaati, mesaiGunleri, ozetOranlari, ozetRozetleri, tarihEkle,
  emekVerimi, mesaiSaniyesi,
} from './kurallar.ts';
import { GONDERME_EKSIGI_OLAYI, paketYayinGecisi, SAYIM_YAZILAMADI } from './kurallar.ts';
import { gondermeAdlari } from '#paylasilan/sozlesme/gonderme-kurallari.ts';
import { IS_DEGISIMI_KODU } from '#paylasilan/sozlesme/durus-nedenleri-sabitleri.ts';
import type { AdimGireni, DepoBaglami, AnomaliDonemi, YoklamaDenetimi, DonemSatiri, IsEmriPaketGirdisi, DonemToplami, RotaAnahtari, NetAralik, OzetGunu, SahaAtamasiIzi, TmiPlanDurumu } from './kurallar.ts';
import type { ArkonDurumu, BelgeEylemi, DurusKimlikleri, DurusKodlari, GunlukSatiri, KatilimDurumu, KatilimYolu, KayitSutunlari, Konum, KonumKimlikleri, NumuneTeslimGirdisi, PaketYayini, StokIstegiGirdisi, TmiAyari, YansimaKarari } from './kurallar.ts';
import { eksikRetUyarisi, paketKayitIletisi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

export const SURUM = '26';

// Arkon verisine yalnız Arkon rolü olan kişi ulaşır; rol kişinin TMI rolünden çözülür (arkonRoluSec).
export async function rolGerekli(db: Db, kullanici: Kullanici): Promise<ArkonRolu> {
  const rol = arkonRoluSec((await kisilerinRolIslemleri(db, kullanici.id)).get(kullanici.id) ?? [], kullanici.islemler);
  if (rol === null) throw yetkiYok(ILETILER.rolYok);
  return rol;
}

type MerkezListesi = Awaited<ReturnType<typeof isMerkezleri>>;

async function isMerkeziKodlari(db: Db, kisiId: number, merkezler?: MerkezListesi): Promise<string[]> {
  return izinliKodlar(await kisininIzinliIsMerkezleri(db, kisiId), merkezler ?? (await isMerkezleri(db, { pasiflerDahil: true })));
}

function izinliKodlar(izinli: readonly number[], merkezler: MerkezListesi): string[] {
  if (izinli.length === 0) return [];
  return merkezler.filter((m) => izinli.includes(m.id)).map((m) => m.kod);
}

// Makineye bakan kişi o makinenin istasyonunda çalışır (Kaynaklar'da operatör çoğu kez makineye atanır, istasyona değil).
// Kişi başına makine atamalarının istasyonları, yüzdesi büyük önce; pasif makine sayılmaz.
async function makineIstasyonlari(db: Db, kisiId: number | null, tarih?: string): Promise<Map<number, number[]>> {
  const makineIstasyonu = new Map((await aktifMakineler(db)).map((m) => [m.id, m.istasyonId]));
  const atamalar = (await makineKisiAtamalari(db, kisiId === null ? { tarih } : { kisiId, tarih })).sort((a, b) => Number(b.yuzde) - Number(a.yuzde));
  const sonuc = new Map<number, number[]>();
  for (const a of atamalar) {
    const istasyonId = makineIstasyonu.get(a.makineId);
    if (istasyonId !== undefined && istasyonId !== null) sonuc.set(a.kisiId, [...(sonuc.get(a.kisiId) ?? []), istasyonId]);
  }
  return sonuc;
}

// 2001 b: istasyona bağlı aktif ekibin bugünkü üyesi o istasyonda çalışır (ekipten atama terminale ulaşmıyordu). Kişi başına
// ekiplerinin istasyonları; pasif ekip ve istasyonsuz ekip sayılmaz.
async function ekipIstasyonlari(db: Db, kisiId: number | null): Promise<Map<number, number[]>> {
  const sonuc = new Map<number, number[]>();
  const istasyonlu = (await ekipler(db)).filter((e) => e.istasyonId !== null);
  const uyeler = await ekiplerinUyeleri(db, istasyonlu.map((e) => e.id));
  for (const ekip of istasyonlu) {
    if (ekip.istasyonId === null) continue;
    for (const u of uyeler.get(ekip.id) ?? []) {
      if (kisiId === null || u.kisiId === kisiId) sonuc.set(u.kisiId, [...(sonuc.get(u.kisiId) ?? []), ekip.istasyonId]);
    }
  }
  return sonuc;
}

// Kişi başına tek istasyon, Arkon'un istasyon kimliği olan kodla: en yüksek yüzdeli aktif istasyon ataması (istasyonlar
// `istasyonKisileri`); istasyon ataması yoksa en yüksek yüzdeli makine atamasının istasyonu, o da yoksa ekibinin istasyonu.
// Kişi verilirse yalnız onun ataması okunur: terminal açılışı (`ben`) bütün personelin atamasını taramasın.
async function kisiIstasyonlari(db: Db, yalnizKisi: number | null = null): Promise<Map<number, string>> {
  const kodlar = new Map((await istasyonlar(db, { pasiflerDahil: false })).map((i) => [i.id, i.kod]));
  const sonuc = new Map<number, string>();
  for (const [kisiId, [istasyonId]] of await ekipIstasyonlari(db, yalnizKisi)) {
    const kod = istasyonId === undefined ? undefined : kodlar.get(istasyonId);
    if (kod !== undefined) sonuc.set(kisiId, kod);
  }
  for (const [kisiId, [istasyonId]] of await makineIstasyonlari(db, yalnizKisi)) {
    const kod = istasyonId === undefined ? undefined : kodlar.get(istasyonId);
    if (kod !== undefined) sonuc.set(kisiId, kod);
  }
  for (const a of await istasyonKisileri(db)) {
    if (yalnizKisi !== null && a.kisiId !== yalnizKisi) continue;
    const kod = kodlar.get(a.istasyonId);
    if (kod !== undefined) sonuc.set(a.kisiId, kod);
  }
  return sonuc;
}

// Kişinin yetkili istasyonları: bugün geçerli istasyon atamaları ve yetkinlikler birlikte (tek kaynak istasyonlar modülüdür).
// Pasif istasyon listede yer almaz.
async function yetkiliIstasyonIdleri(db: Db, kisiId: number | null, tarih?: string): Promise<Map<number, Set<number>>> {
  const sonuc = new Map<number, Set<number>>();
  const ekle = (k: number, i: number) => {
    const kume = sonuc.get(k) ?? new Set<number>();
    kume.add(i);
    sonuc.set(k, kume);
  };
  for (const a of await istasyonKisiAtamalari(db, kisiId === null ? { tarih } : { kisiId, tarih })) ekle(a.kisiId, a.istasyonId);
  for (const y of await istasyonYetkinlikleri(db)) if (kisiId === null || y.kisiId === kisiId) ekle(y.kisiId, y.istasyonId);
  return sonuc;
}

// 4705: kişinin kendi istasyonları (iş panosu): bugünkü istasyon, makine ve ekip atamaları. Ataması olmayan kişide yetkin olduğu istasyonlar.
export async function kisininIstasyonlari(db: Db, kisiId: number): Promise<Set<number>> {
  const atamalar = [
    ...(await istasyonKisiAtamalari(db, { kisiId })).map((a) => a.istasyonId),
    ...((await makineIstasyonlari(db, kisiId)).get(kisiId) ?? []), ...((await ekipIstasyonlari(db, kisiId)).get(kisiId) ?? []),
  ];
  return new Set(atamalar.length > 0 ? atamalar : (await istasyonYetkinlikleri(db)).filter((y) => y.kisiId === kisiId).map((y) => y.istasyonId));
}

// Terminalin seçebileceği istasyonlar: yetkili istasyonlar, makine atamalarının istasyonları (makineye bakan kişi o istasyonda
// çalışır) ve ekiplerinin istasyonları. Operatör özetinde makine ataması ayrı listededir, bu yüzden yetkiliIstasyonIdleri'ne katılmaz.
async function yetkiliIstasyonKodlari(db: Db, kisiId: number | null): Promise<Map<number, string[]>> {
  const kodlar = new Map((await istasyonlar(db, { pasiflerDahil: false })).map((i) => [i.id, i.kod]));
  const sonuc = new Map<number, string[]>();
  const tum = await yetkiliIstasyonIdleri(db, kisiId);
  for (const [k, makinelerinkiler] of await makineIstasyonlari(db, kisiId)) tum.set(k, new Set([...(tum.get(k) ?? []), ...makinelerinkiler]));
  for (const [k, ekiptekiler] of await ekipIstasyonlari(db, kisiId)) tum.set(k, new Set([...(tum.get(k) ?? []), ...ekiptekiler]));
  for (const [k, idler] of tum) {
    sonuc.set(k, [...idler].flatMap((id) => { const kod = kodlar.get(id); return kod === undefined ? [] : [kod]; }).sort((a, b) => a.localeCompare(b)));
  }
  return sonuc;
}

// 2046 a: terminalin makine seçicisi kişinin çalışabildiği makineleri gösterir. Bugün geçerli makine yetkinliği kaydı olan makine
// yalnız kaydı olan kişiye açıktır; kaydı olmayan makine herkese açıktır (563 c). Kural uretim-emirleri başlatmasıyla aynıdır.
async function calisabildigiMakineler(db: Db): Promise<(kisiId: number) => string[]> {
  const aktif = await aktifMakineler(db);
  const kayitlar = await makineYetkinlikleri(db);
  const kayitli = new Set(kayitlar.map((k) => k.makineId));
  const acik = aktif.filter((m) => !kayitli.has(m.id)).map((m) => m.kod);
  const kod = new Map(aktif.map((m) => [m.id, m.kod]));
  const kisinin = new Map<number, string[]>();
  for (const k of kayitlar) {
    const c = kod.get(k.makineId);
    if (c !== undefined) kisinin.set(k.kisiId, [...(kisinin.get(k.kisiId) ?? []), c]);
  }
  return (kisiId) => [...acik, ...(kisinin.get(kisiId) ?? [])].sort((a, b) => a.localeCompare(b));
}

// 4471: Hazırlık ekranı gönderirken aynı kararı önceden gösterir; son söz yayın kapısınındır (belgeYaz).
export async function gondermeKurallari(db: Db, kullanici: Kullanici): Promise<Awaited<ReturnType<typeof gondermeEtkileri>>> {
  await rolGerekli(db, kullanici);
  return gondermeEtkileri(db);
}

export async function ben(db: Db, kullanici: Kullanici): Promise<ArkonKisi> {
  const rol = await rolGerekli(db, kullanici);
  return {
    kimlik: String(kullanici.id), ad: kullanici.ad, rol, ...(await cagriAmiri(db, kullanici) ? { cagriAmiri: true } : {}), isMerkezleri: await isMerkeziKodlari(db, kullanici.id),
    istasyon: (await kisiIstasyonlari(db, kullanici.id)).get(kullanici.id) ?? null,
    istasyonlar: (await yetkiliIstasyonKodlari(db, kullanici.id)).get(kullanici.id) ?? [],
    ...(await kisiBayrakliMi(db, kullanici.id) ? {} : { makineler: (await calisabildigiMakineler(db))(kullanici.id) }), aktif: true,
  };
}

// Arkon'un kişi listesi: Arkon rolü olan aktif TMI kişileri. Kişi ve rol TMI'de yönetilir. Bütün liste yalnız TMI kişi listesini
// okuyabilene (`kisiler.oku`) döner; öteki Arkon kullanıcısı yalnız kendi kaydını alır (ad, rol ve iş merkezi kişisel veridir).
export async function kisiler(db: Db, kullanici: Kullanici): Promise<ArkonKisi[]> {
  if (!islemVarMi(kullanici, 'kisiler.oku')) return [await ben(db, kullanici)];
  await rolGerekli(db, kullanici);
  const merkezler = await isMerkezleri(db, { pasiflerDahil: true });
  // Pasif ve girişsiz kişi işlem haritasında yoktur; listeye girmez.
  const islemler = await kisilerinIslemleri(db);
  const roldenIslemler = await kisilerinRolIslemleri(db);
  const atamalar = await kisiIstasyonlari(db);
  const yetkililer = await yetkiliIstasyonKodlari(db, null);
  const izinliler = await kisilerinIzinliIsMerkezleri(db);
  const sonuc: ArkonKisi[] = [];
  for (const kisi of await kisileriListele(db)) {
    const kisininIslemleri = islemler.get(kisi.id);
    const rol = kisininIslemleri === undefined ? null : arkonRoluSec(roldenIslemler.get(kisi.id) ?? [], kisininIslemleri);
    if (rol === null) continue;
    sonuc.push({ kimlik: String(kisi.id), ad: kisi.ad, rol, isMerkezleri: izinliKodlar(izinliler.get(kisi.id) ?? [], merkezler), istasyon: atamalar.get(kisi.id) ?? null,
      istasyonlar: yetkililer.get(kisi.id) ?? [], aktif: true });
  }
  return sonuc;
}

async function tmiAyari(db: Db, kimlik: TmiAyari): Promise<unknown> {
  // Yetkiler TMI'dedir (rol x işlem) ve sunucu tablolarından türer; kv/perms'e önceden yazılmış değer yok sayılır.
  if (kimlik === 'perms') return yetkiMatrisi();
  if (kimlik === 'shifts') return arkonVardiyalari(await vardiyaTanimlari(db), await vardiyaMatrisi(db));
  if (kimlik === 'holidays') return arkonTatilleri(await takvimGunleri(db));
  if (kimlik === 'plant') {
    return tesisKur(
      await isMerkezleri(db, { pasiflerDahil: true }),
      await istasyonlar(db, { pasiflerDahil: true }),
      await aktifMakineler(db),
    );
  }
  // Neden listesi TMI'de boşsa ayar yoktur; Arkon kendi varsayılanıyla açılır.
  if (kimlik === 'reasons') {
    const nedenler = await durusNedenleriniListele(db, { yalnizAktif: false });
    return nedenler.length === 0 ? null : durusNedenleriniCevir(nedenler);
  }
  const nedenler = await hurdaNedenleriniListele(db, { yalnizAktif: false });
  return nedenler.length === 0 ? null : hurdaNedenleriniCevir(nedenler);
}

// TMI'den türeyen belge Arkon'un kv biçimindedir ({ v }); sürümü içeriğinden gelir.
const kvBelgesi = (kimlik: string, deger: unknown) => {
  const govde = { v: deger };
  return { kimlik, surum: icerikSurumu(govde), govde };
};

// A7 (#518): ölçü aletleri Kalibrasyon modülündendir; Arkon'da kayıtlı `gauges` belgeleri okunmaz (ilk geçişte kopyalandı).
// Arkon en çok son 40 kalibrasyonu tutuyordu (bakim-raporlar.ts saveCal).
const ARKON_KAL_ADEDI = 40;
async function tmiAletleri(db: Db): Promise<{ kimlik: string; surum: number; govde: unknown }[]> {
  return arkonAletleri(await aletlerVeKayitlari(db, ARKON_KAL_ADEDI)).map((govde) => ({ kimlik: String(govde['id']), surum: icerikSurumu(govde), govde }));
}

interface KayitliPaket { kimlik: string; surum: number; govde: unknown }

// TMI'den türeyen taslaklar: rotasız açık emir başına `tmi-ue`, rotalı açık emrin iş emri başına `tmi-ie` (kurallar.ts `isEmrindenTaslakPaket`).
// `yeni` kayıtlı olmayanlardır; `isEmri` kayıtlı paketin TMI alanlarını yazmak için bütün iş emri taslaklarıdır. Kayıtlı `tmi-ue` paketi olan
// rotalı emir kapanana dek eski biçimde kalır: o emre iş emri paketi açılmaz.
async function tmiTaslaklari(db: Db, kayitli: readonly KayitliPaket[], acik?: readonly Emir[], yalniz?: number) {
  const istasyonlarById = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i]));
  const kayitliKimlik = new Set(kayitli.map((b) => b.kimlik));
  const emirler = acik ?? (await acikEmirler(db));
  // 664: terminal başlığında Proje; adlar tek okumadır, projesiz emirde boş metin.
  const emirProjesi = await emirlerinProjeleri(db, emirler.map((e) => e.id));
  const projeler = await projeAdlari(db, [...emirProjesi.values()]);
  const projeAdi = (e: Emir) => projeler.get(emirProjesi.get(e.id) ?? 0) ?? '';
  const yeni = yalniz !== undefined ? [] : emirler.flatMap((emir) => {
    const istasyon = istasyonlarById.get(emir.istasyon.id);
    if ((emir.malzemeNo ?? null) !== null || istasyon === undefined || kayitliKimlik.has(emirPaketKimligi(emir.id))) return [];
    const govde = emirdenTaslakPaket(emir, istasyon, projeAdi(emir));
    return [{ kimlik: govde.id, surum: icerikSurumu(govde), govde: govde as unknown }];
  });
  const isEmri = await isEmriTaslaklari(db, kayitli, kayitliKimlik, emirler, istasyonlarById, projeAdi, yalniz);
  // Bölünmüş işin bütün paketi taslak olarak açılmaz: operatöre parçaları düşer.
  for (const [kimlik, govde] of isEmri) {
    const tmi = govde['tmi'] as { bolunmus?: boolean } | undefined;
    if (!kayitliKimlik.has(kimlik) && tmi?.bolunmus !== true) yeni.push({ kimlik, surum: icerikSurumu(govde), govde });
  }
  return { yeni, isEmri };
}

// İş emirleri tek okumadır; istasyon makine kaynağından (aktif makineler tek okuma), kişi kaynağında, kaynaksızda ve bulunamayan makinede iş emrinin
// kendisinden okunur. Revizyon harfleri tek okumadır, talimat yalnız kayıtsız ve şablonsuz pakette (malzeme, operasyon) başına bir kez okunur. Plan
// durumu bütün açık rotalı iş emirleri için tek okumadır (tek paket okumasında da): sıra kaynaktaki öteki işlere göredir. Kart #1257: rotasız emrin
// adımları da pakettir (plan durumu yok); istasyonu bilinmeyen iş emri istasyonsuz paket olur, Hazırlık nedenini gösterir ve yayınlanamaz.
async function isEmriTaslaklari(
  db: Db, kayitli: readonly KayitliPaket[], kayitliKimlik: ReadonlySet<string>, acik: readonly Emir[], istasyonlarById: ReadonlyMap<number, Istasyon>, projeAdi: (e: Emir) => string, yalniz?: number,
): Promise<Map<string, Record<string, unknown>>> {
  const emirler = new Map(acik.map((e) => [e.id, e]));
  const rotali = (await planlanacakIsEmirleri(db)).filter((i) => emirler.has(i.uretimEmriId));
  const tumu = [...rotali, ...(await rotasizIsEmirleri(db)).filter((i) => emirler.has(i.uretimEmriId))];
  const isEmirleri = tumu.filter((i) => (yalniz === undefined || i.id === yalniz) && !kayitliKimlik.has(emirPaketKimligi(i.uretimEmriId)));
  const sonuc = new Map<string, Record<string, unknown>>();
  if (isEmirleri.length === 0) return sonuc;
  const zorunlu = await sistemAyariOku(db, 'arkon.yalniz-canli-plan');
  const { yerlesimler } = await canliSira(db, rotali.map((i) => i.id));
  const saatler = planSaatleri(yerlesimler);
  const kuyruk = new Map((await sorgular.kuyrukSiralari(db)).map((k) => [k.parcaNo === 0 ? isEmriPaketKimligi(k.isEmriId) : parcaPaketKimligi(k.isEmriId, k.parcaNo), k]));
  const parcaPlanlari = new Map<string, TmiPlanDurumu>();
  const planlar = planDurumlari(yerlesimler, new Map(rotali.map((i) => [i.id, i.kaynak])), zorunlu, parcaPlanlari);
  // 3784: saha ataması paketin yerini (makine) ve planın açıklığını ezer; plan durumu rozet için izi taşır.
  const sahalar = await sahaIzleri(db, isEmirleri.map((i) => i.id));
  siraOnayiniYaz(planlar, siraOnaylari(await bekleyenSiralar(db, [...planlar.keys()])));
  const planKisileri = kisiKaynaklari([...planlar.values(), ...parcaPlanlari.values()]);
  if (planKisileri.length) kisiAdlariniYaz([...planlar.values(), ...parcaPlanlari.values()], await kisiAdlari(db, planKisileri));
  const bolmeler = new Map(yerlesimler.flatMap((y) => (y.parcalar?.length ? [[y.isEmriId, y.parcalar] as const] : [])));
  const taslakta = await taslaktakiler(db, rotali.filter((i) => !planlar.has(i.id)).map((i) => i.id));
  const makineler = new Map((await aktifMakineler(db)).map((m) => [m.id, m]));
  // 3784: rozet planın yerini de söyler (iş emrinin makinesi ya da kişisi).
  const sahaPlanKisileri = await kisiAdlari(db, isEmirleri.flatMap((i) => (sahalar.has(sahaAnahtari(i.id)) && i.kaynak?.tur === 'kisi' ? [i.kaynak.id] : [])));
  for (const i of isEmirleri) {
    const sa = sahalar.get(sahaAnahtari(i.id));
    if (sa !== undefined && i.kaynak) sa.plan = (i.kaynak.tur === 'makine' ? makineler.get(i.kaynak.id)?.kod : sahaPlanKisileri.get(i.kaynak.id)) ?? null;
  }
  // 2011 a: kalite istasyonunun alt görünümü adımın operasyon tipi kodundan seçilir; pasif tip de adı geçen adımda kalır.
  // 2166-2 a: grubu paketin iş türünü seçer (`paketTuru`).
  const tipler = new Map((await operasyonTipleri(db, { pasiflerDahil: true })).map((t) => [t.id, t] as const));
  const anahtarlar = await rotaAnahtarlari(db, isEmirleri);
  const anahtar = (ie: { id: number; malzemeNo: number; opNo: number; kaynakRotaRevizyonId?: number | null }) => anahtarlar.get(ie.id) ?? rotaAnahtari(ie, undefined, new Map());
  const rotaEksik = await girdisiEksikRevizyonlar(db, [...anahtarlar.values()].flatMap((a) => (a.revizyonId === null ? [] : [a.revizyonId])));
  const rotaHarfleri = new Map((await revizyonKunyeleri(db, [...new Set([...anahtarlar.values()].flatMap((a) => (a.revizyonId === null ? [] : [a.revizyonId])))])).revizyonlar.map((r) => [r.id, r.harf]));
  // 3755: paketin "Rev"i emrin parça revizyonudur (rota harfi ayrı, rotaRev). Çok katmanlı emrin alt parça düğümünde emrin revizyonu o parçanın
  // değildir: orada boş kalır ("—").
  const parcaRevizyonlari = await emirlerinBaskiRevizyonlari(db, [...new Set(isEmirleri.map((ie) => ie.uretimEmriId))]);
  // Talimat adım başına ayrı okunmasın: listedeki bütün (malzeme, adım) anahtarlarının geçerli talimatı tek okumadır. Talimat yine yalnız
  // kayıtsız ve şablonsuz pakette o anahtar için açılır; açılan anahtar sonraki paketlerde de kullanılır.
  // Talimat iş emrinin operasyon kimliğiyle okunur (3250-2); anahtar ekrandaki (malzeme, OP) olarak kalır.
  const operasyonlar = await isEmriOperasyonKimlikleri(db, isEmirleri.map((ie) => ie.id));
  const talimatlar = new Map([...await gecerliTalimatlarToplu(db, isEmirleri.map((ie) => {
    const r = anahtar(ie);
    return { malzemeId: r.malzemeNo, opNo: r.opNo, operasyonId: operasyonlar.get(ie.id) ?? null };
  }))]
    .map(([k, t]) => [k, t.metin] as const));
  const acilanTalimatlar = new Set<string>();
  const govdeler = kayitli.map((b) => b.govde);
  const kayitliGovde = new Map(kayitli.map((b) => [b.kimlik, b.govde]));
  const girdiler: IsEmriPaketGirdisi[] = [];
  // Makinesiz iş emrinin istasyonu iş emri başına okunmaz: hepsi tek toplu okumayla.
  const oncul = await adimOnculBilgileri(db, isEmirleri);
  // 3991: yayını elle onaylı iş emri (2893-2 b) taslak paketiyle de operatöre düşer; elle onaylar tek okumadır.
  const yayiniOnayli = await yayiniOnayliIsler(db, isEmirleri.map((ie) => ie.id));
  const gelenler = new Map((await gelenParcaAdimlari(db, isEmirleri.map((ie) => ie.id))).map((g) => [g.isEmriId, g]));
  const gelenOncesi = await adimSaglamlari(db, [...new Set([...gelenler.values()].flatMap((g) => g.oncekiler))]);
  // 4471: gönderirken eksik bilgi maddesinin iş emri türündeki "gerekli mi" değeri pakete sunucudan yazılır (tmi.gonderme).
  const gondermeler = await gondermeSablonlari(db, isEmirleri.map((ie) => ie.id));
  const lotlar = await kontrolLotlari(db, isEmirleri.map((ie) => ie.id));
  const makinesizler = await isEmriOzetleri(db, isEmirleri.flatMap((ie) => (ie.kaynak?.tur === 'makine' && makineler.get(ie.kaynak.id)?.istasyonId != null ? [] : [ie.id])));
  for (const ie of isEmirleri) {
    const emir = emirler.get(ie.uretimEmriId);
    const saha = sahalar.get(sahaAnahtari(ie.id));
    const makine = saha?.tur === 'makine' ? makineler.get(saha.id) : ie.kaynak?.tur === 'makine' ? makineler.get(ie.kaynak.id) : undefined;
    const istasyonId = makine?.istasyonId ?? makinesizler.get(ie.id)?.istasyonId ?? null;
    const istasyon = istasyonId === null ? null : istasyonlarById.get(istasyonId);
    if (emir === undefined || istasyon === undefined) continue;
    const revizyonId = ie.kaynakRotaRevizyonId;
    const rota = anahtar(ie);
    const revizyon = rota.revizyonId === null ? null : rotaHarfleri.get(rota.revizyonId) ?? null;
    const kayitsiz = !kayitliKimlik.has(isEmriPaketKimligi(ie.id));
    const sablon = kayitsiz ? sablonPaket(govdeler, rota.malzemeNo, rota.opNo, revizyon) : null;
    const talimatAnahtari = `${rota.malzemeNo}:${rota.opNo}`;
    if (kayitsiz && sablon === null) acilanTalimatlar.add(talimatAnahtari);
    const girdi: IsEmriPaketGirdisi = {
      isEmri: ie, emir, proje: projeAdi(emir), istasyon, makineKodu: makine?.kod ?? null, revizyon,
      parcaRevizyonu: rota.malzemeNo === emir.malzemeNo ? parcaRevizyonlari.get(ie.uretimEmriId) ?? null : null, talimat: acilanTalimatlar.has(talimatAnahtari) ? talimatlar.get(talimatAnahtari) ?? null : null, sablon,
      plan: sahaliPlan(revizyonId === null ? null : planlar.get(ie.id) ?? { ...PLANSIZ, zorunlu: zorunlu && !gelenler.has(ie.id), ...(taslakta.has(ie.id) ? { taslakta: true as const } : {}) }, saha), ekAciklama: ie.ekAciklama ?? null,
      yer: saha ? { tur: saha.tur, id: saha.id } : ie.kaynak ? { tur: ie.kaynak.tur, id: ie.kaynak.id } : null,
      rotaEksik: revizyonId === null || rota.revizyonId === null ? null : rotaEksik.get(rota.revizyonId) ?? null,
      fasonDonusu: oncul.fasonDonusu.has(ie.id),
      oncullu: oncul.oncullu.has(ie.id),
      yayinElle: yayiniOnayli.has(ie.id),
      gonderme: gondermeler.get(ie.id) ?? {},
      operasyonId: operasyonlar.get(ie.id) ?? null,
      opTipi: ie.operasyonTipiId === undefined ? null : tipler.get(ie.operasyonTipiId)?.kod ?? null,
      opGrubu: ie.operasyonTipiId === undefined ? null : tipler.get(ie.operasyonTipiId)?.grup ?? null,
    };
    const parcalar = bolmeler.get(ie.id), lotluAdim = lotlar.get(ie.id);
    girdiler.push(parcalar === undefined && lotluAdim === undefined ? girdi : { ...girdi, bolunmus: true });
    // Parça kendi kaynağının istasyonundadır (kişi kaynağında iş emrininki). Bütün paket kayıtlı ve yayındaysa parça onun hazırlığıyla yayında
    // açılır: parça planın kararıdır, Hazırlık'ı yeniden istemez.
    const butun = kayitliGovde.get(isEmriPaketKimligi(ie.id));
    // Kontrol lotu operasyonun istasyonunda, onun sırasında ve planındadır; yalnız adedi, sayımı ve kararı kendisinindir.
    for (const l of lotluAdim?.lotlar ?? []) {
      girdiler.push({
        ...girdi, sablon: kayitliKimlik.has(parcaPaketKimligi(ie.id, l.no)) ? null : (butunPaketSablonu(butun) ?? sablon),
        parca: { no: l.no, adet: l.adet, toplam: l.toplam, lot: { sira: l.sira, toplam: l.toplam } },
      });
    }
    for (const p of parcalar ?? []) {
      const kimlik = parcaPaketKimligi(ie.id, p.no);
      // 3784: parçanın saha ataması parçanın yerini ezer; rozet parçanın plandaki yerini de söyler.
      const ps = sahalar.get(sahaAnahtari(ie.id, p.no));
      if (ps !== undefined) ps.plan = p.kaynak.tur === 'makine' ? makineler.get(p.kaynak.id)?.kod ?? null : (await kisiAdlari(db, [p.kaynak.id])).get(p.kaynak.id) ?? null;
      const parcaMakinesi = ps?.tur === 'makine' ? makineler.get(ps.id) : ps === undefined && p.kaynak.tur === 'makine' ? makineler.get(p.kaynak.id) : undefined;
      const parcaIstasyonu = parcaMakinesi?.istasyonId == null ? istasyon : istasyonlarById.get(parcaMakinesi.istasyonId) ?? istasyon;
      const parcaSablonu = kayitliKimlik.has(kimlik) ? null : (butunPaketSablonu(butun) ?? sablon);
      girdiler.push({
        ...girdi, istasyon: parcaIstasyonu, makineKodu: parcaMakinesi?.kod ?? (p.kaynak.tur === 'makine' ? null : girdi.makineKodu),
        sablon: parcaSablonu, parca: { no: p.no, adet: p.adet, toplam: parcalar!.length },
        plan: sahaliPlan(revizyonId === null ? null : parcaPlanlari.get(kimlik) ?? girdi.plan, ps),
        yer: ps ? { tur: ps.tur, id: ps.id } : { tur: p.kaynak.tur, id: p.kaynak.id },
      });
    }
  }
  // 4386: kişiye atanmış işin (iş emri ya da saha ataması) kişisinin adı Hazırlık'ın Kişi sütunu içindir; tek okuma.
  const yerKisileri = [...new Set(girdiler.flatMap((g) => (g.yer?.tur === 'kisi' ? [g.yer.id] : [])))];
  if (yerKisileri.length) {
    const adlar = await kisiAdlari(db, yerKisileri);
    for (const g of girdiler) { const ad = g.yer?.tur === 'kisi' ? adlar.get(g.yer.id) : undefined; if (g.yer && ad) g.yer = { ...g.yer, ad }; }
  }
  const hazirliklar = await isEmriHazirlikDurumlari(db, girdiler.flatMap((g) => (g.istasyon?.tip === 'talasli' ? [g.isEmri.id] : [])));
  // 744 a: ilk parça kararı ve seçimi adım başınadır. 3689-2: rotada ve planda bulunmayan adım (rotasız emir, ek adım) ilk parça istemez.
  const ilkParcalar = await adimIlkParcaKararlari(db, girdiler.map((g) => g.isEmri.id));
  const talimatSayilari = await isEmriTalimatSayilari(db, girdiler.map((g) => g.isEmri.id));
  const ilkParcaSecimleri = await adimIlkParcaSecimleri(db, [...new Set(girdiler.flatMap((g) => { const r = anahtar(g.isEmri).revizyonId; return r === null ? [] : [r]; }))]);
  // 3689-2: Kalite Merkezi planı rotadaki seçimin önündedir; plan yoksa ya da kapılı ilk parça taşımıyorsa rotadaki seçim, o da yoksa ilk parça yok.
  const kmIlkParcalar = await isEmriIlkParcaPlanlari(db, girdiler.map(({ isEmri: ie }) => ({ isEmriId: ie.id, malzemeNo: ie.malzemeNo, opNo: ie.opNo })));
  const ilkParcaSecimiBul = (ie: IsEmriPaketGirdisi['isEmri']): IlkParcaSecimi =>
    ilkParcaSecimiCoz(kmIlkParcalar.get(ie.id), ilkParcaSecimiOku(ilkParcaSecimleri, anahtar(ie)));
  const kayitsizlar = girdiler.filter((g) => !kayitliKimlik.has(g.parca ? parcaPaketKimligi(g.isEmri.id, g.parca.no) : isEmriPaketKimligi(g.isEmri.id)));
  const depolar = girdiler.filter((g) => paketTuru(g.opGrubu, g.istasyon) === 'depo');
  const girenler = await adimGirenleri(db, [...new Set([...kayitsizlar, ...depolar])]);
  const depoBaglamlari = await depoBaglamlariOku(db, depolar);
  // Karar 732 a: kayıtsız taslak malzemenin Çizimler'de yayındaki PDF ve 3B modelini önerir; Hazırlık açınca merkezden alır (bağ yazma ucundadır).
  // 3701: kontrol planı Kalite Merkezi'nin tek balonlu resminden taslakta kendiliğinden kurulur; kişinin Kalite Merkezi'ni okuma yetkisinden bağımsızdır.
  // 3795: şablonun planı bağsızsa Kalite Merkezi'ne bakılır (balonlu resim varsa eski plan alınmaz).
  const kmResimleri = await taslakResimleri(db, kayitsizlar.flatMap((g) => (g.sablon === null || !Array.isArray(g.sablon['plan']) || g.sablon['plan'].length === 0 || !kmPlaniBagli(g.sablon['plan']) ? [g.isEmri.malzemeNo] : [])));
  const malzemeBelgeleri = await kayitlaraBagliBelgeler(db, 'malzemeler', [...new Set(kayitsizlar.map((g) => g.isEmri.malzemeNo))]);
  // 564 2 a: kalite istasyonunun lot planı; parti paketin hedef adedidir (bölünmüş işte parçanınki), aynı parça ve adet bir kez hesaplanır.
  // 4367: adımın geçerli AQL kuralı (opun numune planı kuralı, yoksa emrin müşterisinin kuralı; D5) varsa plan ondan, yoksa genel
  // ayardan; anahtar parça, kural ve adettir.
  const aqlPlanlari = new Map<string, ReturnType<typeof tmiAqlPlani>>();
  const kaliteGirdileri = girdiler.filter((g) => paketTuru(g.opGrubu, g.istasyon) === 'kalite');
  const etkinKurallar = await etkinAqlKurallari(db, kaliteGirdileri.map((g) => ({
    anahtar: String(g.isEmri.id), isEmriId: g.isEmri.id, malzemeNo: g.isEmri.malzemeNo, opNo: g.isEmri.opNo, uretimEmriId: g.isEmri.uretimEmriId,
  })));
  const aqlKuraliBul = (g: IsEmriPaketGirdisi) => etkinKurallar.get(String(g.isEmri.id))?.ayar ?? null;
  const aqlAnahtari = (g: IsEmriPaketGirdisi) => `${g.emir.parcaNo}\n${JSON.stringify(aqlKuraliBul(g))}\n${String(g.parca?.adet ?? g.isEmri.adimAdedi ?? g.isEmri.adet)}`;
  const muayeneOkumasi = topluMuayeneOkumasi(db);
  for (const g of kaliteGirdileri) {
    const N = g.parca?.adet ?? g.isEmri.adimAdedi ?? g.isEmri.adet;
    const anahtar = aqlAnahtari(g);
    if (!aqlPlanlari.has(anahtar)) aqlPlanlari.set(anahtar, tmiAqlPlani(await muayenePlaniOner(db, { parcaNo: g.emir.parcaNo, N, ayar: null, aqlKurali: aqlKuraliBul(g) }, muayeneOkumasi)));
  }
  const acikAdimi = (ie: { id: number; uretimEmriId: number }) => emirler.get(ie.uretimEmriId)?.acikAdimlar?.find((a) => a.isEmriId === ie.id);
  const hatali = await hataliToplamlari(db, girdiler.flatMap((g) => (acikAdimi(g.isEmri)?.hataliAdet === undefined ? [g.isEmri.uretimEmriId] : [])));
  const payHatalisi = await payHatalilari(db, girdiler.flatMap((g) => (g.parca ? [g.isEmri.id] : [])));
  // 3894: bölünmüş işin parçası adımın sayımını paylaşır; parçanın kendi sayısı bilinmediğinden alan yazılmaz.
  const saglamlar = await adimSaglamlari(db, girdiler.flatMap((g) => (g.parca ? [] : [g.isEmri.id])));
  const hazirligiDuran = await hazirligiDuranAdimlar(db, girdiler.flatMap((g) => (g.parca ? [] : [g.isEmri.id])));
  const ayarlilar = await ayariYapilanAdimlar(db, girdiler.flatMap((g) => (g.parca ? [] : [g.isEmri.id])));
  // 4549 D3: aday makineler tek okuma; bölünmüş işin parçası kendi makinesindedir (aday yok). Yalnız birincille aynı istasyondakiler.
  const adaylar = await isEmriAdayMakineleri(db, girdiler.flatMap((g) => (g.parca ? [] : [g.isEmri.id])));
  const adayKodlari = (g: IsEmriPaketGirdisi): string[] =>
    (g.parca ? [] : ayniIstasyonAdayKodlari(adaylar.get(g.isEmri.id) ?? [], makineler, g.istasyon?.id ?? null, g.makineKodu));
  const paketKimligi = (g: IsEmriPaketGirdisi): string => (g.parca ? parcaPaketKimligi(g.isEmri.id, g.parca.no) : isEmriPaketKimligi(g.isEmri.id));
  // 4816: yalnız reddedilmiş (5572: ya da retten sonra kabul edilip parçası kırmızı kalmış) lotlar; çoğu listede hiç yoktur.
  const yenidenSunumlar = new Map<string, YenidenSunum>();
  const sonKararlar = await sorgular.yenidenSunulabilirLotlar(db, kaliteGirdileri.map(paketKimligi));
  const kollar = await planlamaKollari(db, kaliteGirdileri.flatMap((g) => (sonKararlar.get(paketKimligi(g))?.redler?.length === 0 ? [g.isEmri.uretimEmriId] : [])));
  for (const g of kaliteGirdileri) {
    const kimlik = paketKimligi(g), son = sonKararlar.get(kimlik);
    if (son === undefined || (son.redler?.length === 0 && !kollar.has(g.isEmri.uretimEmriId))) continue;
    const hedef = g.parca?.adet ?? g.isEmri.adimAdedi ?? g.isEmri.adet, payNo = g.parca?.no ?? null;
    const lottaki = payNo === null ? hedef : Math.max(0, hedef - await payinKolaAyrilani(db, g.isEmri.id, payNo));
    const N = await sunulanAdet(db, kimlik, g.isEmri.uretimEmriId, g.isEmri.id, payNo, lottaki);
    const kabulden = son.redler === null ? null : g.istasyon === null ? KALKACAK_YOK
      : await yenidenKabulDurumu(db, { ...await lotunStogu(db, kimlik, g.isEmri.uretimEmriId, g.isEmri.id, g.istasyon.id, payNo, lottaki), redler: [...son.redler, son.no], sunulan: N });
    if (kabulden !== null && kabulden.kalkacak === 0 && kabulden.engel === null) continue;
    const plan = await muayenePlaniOner(db, { parcaNo: g.emir.parcaNo, N, ayar: null, aqlKurali: aqlKuraliBul(g), yenidenSunum: true }, muayeneOkumasi);
    yenidenSunumlar.set(kimlik, { onceki: son.no, N, aql: tmiAqlPlani(plan), ...(kabulden === null ? {} : { kabulden }) });
  }
  const bitisiYazilmamis = await sorgular.bitisiYazilmamisPaketler(db, girdiler.flatMap((g) => (acikAdimi(g.isEmri) ? [paketKimligi(g)] : [])));
  const calisilanlar = await adimlarinCalisilanMakineleri(db, girdiler.flatMap((g) => (g.parca ? [] : [g.isEmri.id])));
  const yeriDegisen = await sorgular.sahaOlayliIsler(db, calisilanlar.flatMap((c) => (c.acik ? [] : [c.isEmriId])));
  const calisilanKodlari = (g: IsEmriPaketGirdisi): string[] =>
    (g.parca ? [] : calisilanMakineKodlari(calisilanlar.filter((c) => c.isEmriId === g.isEmri.id), makineler, yeriDegisen.has(g.isEmri.id)));
  const kaynaklar = (await sistemAyariOku(db, 'smartes.sayim-aktarimi')) ? await uretimKaynaklari(db) : null;
  const istasyonMakineleri = new Map<number, { id: number; kod: string }[]>();
  if (kaynaklar !== null) for (const m of makineler.values()) if (m.istasyonId !== null) istasyonMakineleri.set(m.istasyonId, [...(istasyonMakineleri.get(m.istasyonId) ?? []), { id: m.id, kod: m.kod }]);
  // 3760: işin makinesi (plan kaynağı) belliyse o makinenin, değilse istasyonun bütün makinelerinin etkin kaynağı.
  const smartesAlani = (istasyonId: number | null, makineKodu: string | null) => {
    if (kaynaklar === null || istasyonId === null) return { smartes: false, makineler: [] as string[] };
    const ist = istasyonMakineleri.get(istasyonId) ?? [];
    const kodlar = ist.filter((m) => kaynaklar.etkin(istasyonId, m.id).kaynak === 'smartes').map((m) => m.kod);
    const makine = makineKodu === null ? undefined : ist.find((m) => m.kod === makineKodu);
    return { smartes: kaynaklar.smartesUretirMi(istasyonId, makine === undefined ? [] : [makine.id]), makineler: kodlar };
  };
  // 4623 B3: Terminal + SmartES makinesindeki adımın SmartES çalışması ve CORE'daki çalışmanın sahibi.
  const ikisiMi = (istasyonId: number | null, makineKodu: string | null): boolean => {
    if (kaynaklar === null || istasyonId === null) return false;
    const makine = makineKodu === null ? undefined : (istasyonMakineleri.get(istasyonId) ?? []).find((m) => m.kod === makineKodu);
    return kaynaklar.etkin(istasyonId, makine?.id ?? null).kaynak === 'ikisi';
  };
  const ikisiAdimlari = girdiler.flatMap((g) => (!g.parca && ikisiMi(g.istasyon?.id ?? null, g.makineKodu) ? [g.isEmri.id] : []));
  const smartesCalismalari = await adimSmartesCalismalari(db, ikisiAdimlari, new Date());
  const sahipler = await adimCalismaSahipleri(db, ikisiAdimlari);
  const smartesSahipli = new Set(ikisiAdimlari.filter((id) => sahipler.get(id) === 'smartes'));
  const smartesCalismasi = (id: number): SmartesCalismaAlani | null => {
    const c = smartesCalismalari.get(id);
    const basladi = smartesSahipli.has(id);
    if (c === undefined) return basladi ? { an: null, makineKodu: null, kullanici: null, kisiBekliyor: false, eski: false, basladi } : null;
    return { ...c, basladi };
  };
  // Bölünmüş işin parçası adımın hâlini paylaşmaz. Taslaklar bitmemiş adımlardır, `acikAdimlar` yalnız başlamışları taşır: orada olmayan adım başlamamıştır.
  const BASLAMAMIS_ADIM = { durum: 'bekliyor', calisma: null };
  for (const g of girdiler) {
    const hazirlik = g.istasyon === null ? null : hazirlikEksigi(g.istasyon.tip, hazirliklar.get(g.isEmri.id)?.durum);
    const aql = paketTuru(g.opGrubu, g.istasyon) === 'kalite' ? aqlPlanlari.get(aqlAnahtari(g)) ?? null : null;
    const taslak = isEmrindenTaslakPaket({ ...g, hazirlik, aql, ilkParca: ilkParcalar.get(g.isEmri.id) ?? null, talimatSayisi: talimatSayilari.get(g.isEmri.id) ?? 0,
      ilkParcaSecimi: ilkParcaSecimiBul(g.isEmri), numunePlani: kmIlkParcalar.get(g.isEmri.id) ?? null,
      numuneOzeldi: emreOzelPlanli(kayitliGovde.get(g.parca ? parcaPaketKimligi(g.isEmri.id, g.parca.no) : isEmriPaketKimligi(g.isEmri.id))),
      ilkParcaGerekli: ilkParcaGereksinimi(ilkParcaSecimiBul(g.isEmri), g.istasyon?.tip ?? null) === 'gerekli',
      girenler: girenler.get(`${g.isEmri.uretimEmriId}:${g.isEmri.opNo}`), depoBaglami: depoBaglamlari.get(g.isEmri.id) });
    const butun = g.parca ? kayitliGovde.get(isEmriPaketKimligi(g.isEmri.id)) : undefined;
    const yayinli = g.sablon !== null && g.sablon === butun ? parcaYayini(taslak, butun) : taslak;
    const kimlik = String(yayinli['id']);
    const oneri = kayitliKimlik.has(kimlik) ? [] : malzemeCizimleri(yayinli['files'], malzemeBelgeleri.get(g.isEmri.malzemeNo) ?? []);
    const kmAyik = kayitliKimlik.has(kimlik) || g.sablon === null ? null : sablonPlaniniAyikla(yayinli, kmResimleri.get(g.isEmri.malzemeNo) ?? []);
    const kmDolu = kayitliKimlik.has(kimlik) || typeof g.isEmri.malzemeNo !== 'number' ? kmAyik : kmTaslakDoldur(kmAyik ?? yayinli, kmResimleri.get(g.isEmri.malzemeNo) ?? []) ?? kmAyik;
    const govde = oneri.length > 0 || kmDolu !== null ? { ...(kmDolu ?? yayinli), ...(oneri.length > 0 ? { malzemeCizimleri: oneri } : {}) } : yayinli;
    // Hazırlık sırası işin bugünkü istasyonundaysa geçerlidir: plan işi başka istasyona aldıysa iş orada sırasız (plan sırasıyla) durur.
    const sira = kuyruk.get(kimlik) ?? (g.parca?.lot === undefined ? undefined : kuyruk.get(isEmriPaketKimligi(g.isEmri.id)));
    const kuyrukSirasi = sira !== undefined && g.istasyon?.id === sira.istasyonId ? { sira: sira.sira, kisi: sira.kisi, zaman: sira.zaman } : null;
    const adim = acikAdimi(g.isEmri);
    const smartes = smartesAlani(g.istasyon?.id ?? null, g.makineKodu);
    const bekleyen = emirler.get(g.isEmri.uretimEmriId)?.bekletme;
    const bekletme = bekleyen ? bekleyen.ad ?? BEKLEME_NEDENI_ADLARI[bekleyen.neden] : null;
    const hataliYaz = (x: Record<string, unknown>) => (g.parca ? parcaHatalisiEkle(x, g.parca.no, payHatalisi.get(g.isEmri.id))
      : hataliAlaniniEkle(x, adim?.hataliAdet ?? hatali(g.isEmri.uretimEmriId, g.isEmri.id)));
    const paket = halAlaniniEkle(smartesCalismaAlaniniEkle(calisilanMakinelerAlaniniEkle(adayMakineleriAlaniniEkle(sayimKaynagiAlaniniEkle(bekletmeAlaniniEkle(saglamAlaniniEkle(hataliYaz(hazirlikDurusuAlaniniEkle(ayarAlaniniEkle(eksiAlaniniEkle(kuyrukAlanlariniEkle(govde, { kuyruk: kuyrukSirasi, planSaati: saatler.get(g.parca?.lot === undefined ? kimlik : isEmriPaketKimligi(g.isEmri.id)) ?? null }), adim?.eksik), g.parca ? null : ayarlilar.has(g.isEmri.id)), g.parca ? undefined : hazirligiDuran.get(g.isEmri.id))), g.parca ? null : saglamlar.get(g.isEmri.id)), bekletme), smartes.smartes, smartes.makineler), adayKodlari(g)), calisilanKodlari(g)), smartesCalismasi(g.isEmri.id)), g.parca ? null : adim ?? (emirler.get(g.isEmri.uretimEmriId)?.acikAdimlar === undefined ? null : BASLAMAMIS_ADIM));
    const gelen = gelenler.get(g.isEmri.id);
    const sonHali = devamAlaniniEkle(yenidenSunumAlaniniEkle(paket, yenidenSunumlar.get(kimlik)), gelen === undefined ? null
      : { anaEmirNo: gelen.anaEmirNo, onceki: gelen.oncekiler.reduce((t, id) => t + (gelenOncesi.get(id) ?? 0), 0) });
    sonuc.set(kimlik, bitisiYazilmamis.has(kimlik) ? bitisYazilmadiAlaniniEkle(sonHali, adim?.calisma) : sonHali);
  }
  return sonuc;
}

// 3702: depo adımının rota bağlamı. Öncül fason, 3703 kabul paneliyle aynı tanımdır (`fasonDonusu`: otomatik GKK atlanarak bitmemiş fason
// öncül; Risk R1). Ardıl dallı emirde adımın öncül listesinden (1348 a), eski emirde OP sırasıyla (`depoArdiliVar`); adım emrin adımları
// arasında bulunamazsa bağlam yazılmaz ve paket "Rotadan çıkarılamadı" der. Ürün adı ve birimi emrin malzeme kartındandır.
async function depoBaglamlariOku(db: Db, girdiler: readonly IsEmriPaketGirdisi[]): Promise<Map<number, DepoBaglami>> {
  const sonuc = new Map<number, DepoBaglami>();
  if (girdiler.length === 0) return sonuc;
  const adimlar = await emirAdimlari(db, [...new Set(girdiler.map((g) => g.isEmri.uretimEmriId))]);
  const bilgiler = await adimUretimBilgileri(db, [...new Set(girdiler.map((g) => g.isEmri.id))]);
  const kartlar = await malzemeOzetleri(db, [...new Set(girdiler.map((g) => g.isEmri.malzemeNo))]);
  for (const g of girdiler) {
    const emrin = adimlar.filter((a) => a.uretimEmriId === g.isEmri.uretimEmriId);
    const ardilVar = emrin.some((a) => a.isEmriId === g.isEmri.id)
      ? depoArdiliVar(emrin.map((a) => a.opNo), bilgiler.get(g.isEmri.id)?.emirAdimlari ?? [], g.isEmri.opNo) : null;
    if (ardilVar === null) continue;
    const kart = kartlar.get(g.isEmri.malzemeNo);
    sonuc.set(g.isEmri.id, { oncekiFason: g.fasonDonusu === true, ardilVar, urun: { kod: g.emir.parcaNo, ad: g.emir.parcaAd || null, birim: kart?.birim ?? null } });
  }
  return sonuc;
}

// 521 3 a: kayıtsız taslakların adım girenleri emir ve adım (op no) başına; malzeme adı ve birimi kartından. Kayıtlı paket için okunmaz.
async function adimGirenleri(db: Db, girdiler: readonly IsEmriPaketGirdisi[]): Promise<Map<string, AdimGireni[]>> {
  const sonuc = new Map<string, AdimGireni[]>();
  const emirIdleri = [...new Set(girdiler.map((g) => g.isEmri.uretimEmriId))];
  if (emirIdleri.length === 0) return sonuc;
  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, emirIdleri);
  const kartlar = await malzemeOzetleri(db, [...ihtiyaclar.values()].flatMap((l) => (l ?? []).map((m) => m.malzemeNo)));
  for (const [emirId, liste] of ihtiyaclar) {
    for (const m of liste ?? []) {
      const kart = kartlar.get(m.malzemeNo);
      const anahtar = `${emirId}:${m.opNo}`;
      sonuc.set(anahtar, [...(sonuc.get(anahtar) ?? []), { kod: kart?.kod ?? String(m.malzemeNo), ad: kart?.ad ?? null, miktar: m.brut, birim: kart?.birim ?? null }]);
    }
  }
  return sonuc;
}

// Biten emrin paketi (AR-BI-2): sürüm kayıtlı satırdan hesaplanır, yazımdaki taban çözümü (`tabanCoz`) okumadakiyle aynı sürümü bulur.
function bitenIsaretle(kayitli: KayitliPaket, birlesik: KayitliPaket, bitti: boolean): KayitliPaket {
  if (!bitti) return birlesik;
  const govde = bitenEmirIsareti(birlesik.govde);
  return govde === birlesik.govde ? birlesik : { ...birlesik, govde, surum: tmiBirlesikSurum(kayitli.surum, kayitli.govde, govde) };
}

async function paketEmriBitti(db: Db, paketId: string): Promise<boolean> {
  const isEmriId = paketIsEmri(paketId);
  const emirId = isEmriId === null ? paketEmri(paketId) : ((await isEmriOzeti(db, isEmriId))?.uretimEmriId ?? null);
  return emirId !== null && (await emirDurumlari(db, [emirId])).get(emirId) === 'bitti';
}

// 1853: adımın hatalı toplamı (1188) çalışan adımda acikAdimlar'dan gelir; bekleyen ve bitmiş adımda Arkon onu uretim-emirleri'nin hatalı
// kayıtlarından toplar (bütün emirler için tek okuma). Kaydı liste sınırına ulaşan emirde toplam bilinmez sayılır, alan yazılmaz.
type HataliToplami = (emirId: number | null, isEmriId: number) => number | undefined;
async function hataliToplamlari(db: Db, emirIdleri: Iterable<number | null>): Promise<HataliToplami> {
  const toplamlar = await hataliAdimToplamlari(db, [...emirIdleri].filter((id): id is number => id !== null));
  return (emirId, isEmriId) => { const t = emirId === null ? undefined : toplamlar.get(emirId); return t === undefined ? undefined : (t.get(isEmriId) ?? 0); };
}

// Biten iş terminalde vardiya sonuna kadar görünür; kapanmış emrin sayıları bu kadar gün daha okunur, sonra paketi kayıtlı hâliyle kalır.
const BITEN_EMIR_OKUMA_GUNU = 2;

// Taslağı olmayan (bitmiş adımın) kayıtlı iş emri paketlerinin hatalı toplamı ve hedefi. Kayıtlı hedef yayının anındaki adettir; hatalı
// ayrılınca ya da önceki adım eksik bitince düşen adedi bilmez ve tamamlanmış işi eksik gösterirdi (4732).
interface BitmisAdimSayilari { hatali: HataliToplami; hedef: ReadonlyMap<number, number>; pay: ReadonlyMap<number, AdimPayHatalilari> }
async function bitmisAdimSayilari(
  db: Db, paketler: readonly KayitliPaket[], isEmri: ReadonlyMap<string, unknown>, bilinen?: { acik: ReadonlySet<number>; durumlar: ReadonlyMap<number, string> },
): Promise<BitmisAdimSayilari> {
  const adaylar = [...new Set(paketler.flatMap((b) => {
    const emirId = paketIsEmri(b.kimlik) === null || isEmri.has(b.kimlik) ? null : paketinEmri(b.kimlik, b.govde);
    return emirId === null ? [] : [emirId];
  }))];
  const durumlar = bilinen?.durumlar ?? await emirDurumlari(db, adaylar);
  const acikMi = (id: number): boolean => bilinen?.acik.has(id) === true || durumlar.get(id) === 'planli' || durumlar.get(id) === 'basladi';
  const okunan = [...adaylar.filter(acikMi), ...await yeniBitenEmirler(db, adaylar.filter((id) => durumlar.get(id) === 'bitti'), BITEN_EMIR_OKUMA_GUNU)];
  const okunur = new Set(okunan);
  const parcalar = paketler.flatMap((b) => {
    const parca = isEmri.has(b.kimlik) ? null : paketParcasi(b.kimlik);
    return parca === null || parca.no === null || !okunur.has(paketinEmri(b.kimlik, b.govde) ?? -1) ? [] : [parca.isEmriId];
  });
  return { hatali: await hataliToplamlari(db, okunan), hedef: await bitmisAdimHedefleri(db, okunan), pay: await payHatalilari(db, parcalar) };
}

const nesneMi = (d: unknown): d is Record<string, unknown> => d !== null && typeof d === 'object' && !Array.isArray(d);

// Kayıtlı iş emri paketine TMI alanları yazılır; değiştiyse sürüm de değişir (kurallar.ts `tmiBirlesikSurum`).
function tmiIleBirlestir<T extends KayitliPaket>(b: T, isEmri: ReadonlyMap<string, Record<string, unknown>>, bitmis: BitmisAdimSayilari): T {
  const isEmriId = paketIsEmri(b.kimlik);
  if (isEmriId === null) return b;
  const kayitli = plansizKaynak(b.govde);
  // Bölünmüş işin parçasının hedefi plandaki kendi adedidir.
  const parcaNo = paketParcasi(b.kimlik)?.no ?? null;
  const bitmisHali = (g: Record<string, unknown>): Record<string, unknown> => {
    if (parcaNo !== null) return parcaHatalisiEkle(g, parcaNo, bitmis.pay.get(isEmriId));
    const hedef = bitmis.hedef.get(isEmriId);
    return hataliAlaniniEkle(hedef === undefined ? g : { ...g, target: hedef }, bitmis.hatali(paketinEmri(b.kimlik, b.govde), isEmriId));
  };
  const taslak = isEmri.get(b.kimlik) ?? (nesneMi(kayitli) ? bitmisHali(kayitli) : kayitli);
  const govde = tmiAlanlariniYaz(b.govde, taslak);
  return govde === b.govde ? b : { ...b, govde, surum: tmiBirlesikSurum(b.surum, b.govde, govde) };
}

// Tek paketin okuması: liste okumasıyla aynı TMI alanları ve sürüm (yazım ve silme tabanı buna göre denetlenir).
export async function tmiyleOku<T extends KayitliPaket>(db: Db, b: T, taslak: Record<string, unknown> | null): Promise<T> {
  const kaynak = new Map(taslak === null ? [] : [[b.kimlik, taslak]]);
  return tmiIleBirlestir(b, kaynak, await bitmisAdimSayilari(db, [b], kaynak));
}

// Rotasız işin plan durumu yoktur; saha ataması varsa yalnız izi taşıyan, zorunsuz durum olur (rozet için).
const sahaliPlan = (plan: TmiPlanDurumu | null, saha: SahaAtamasiIzi | undefined): TmiPlanDurumu | null =>
  (saha === undefined ? plan : { ...(plan ?? { ...PLANSIZ, zorunlu: false }), saha });

// Açık iş emri paketinin yeri (taslaktaki gibi: makine kaynağında makinenin istasyonu, kişi kaynağında iş emrininki). Kayıt ve ileti kapsamı
// kayıtlı satırın değil bunun üzerinden gider: plan iş emrini başka istasyona aldıysa kayıtlı makine eskidir. Bitmiş iş emrinde null (kayıtlı satır geçerli).
async function isEmriYeri(db: Db, isEmriId: number): Promise<{ machine: string; mc: string } | null> {
  const ie = await isEmriOzeti(db, isEmriId);
  if (ie === null || ie.durum === 'tamam' || ie.kaynak === null || ie.kaynak.tur === 'fason') return null;
  const saha = (await sorgular.sahaAtamalari(db, [isEmriId])).find((a) => a.parcaNo === 0);
  const kaynak = saha ?? ie.kaynak;
  const makine = kaynak.tur === 'makine' ? await makineGetir(db, kaynak.id) : null;
  const istasyonId = makine?.istasyonId ?? ie.istasyonId;
  const istasyon = istasyonId === null ? null : await istasyonGetir(db, istasyonId);
  return istasyon === null ? null : { machine: istasyon.kod, mc: makine?.kod ?? '' };
}

// Paketin yeri: parça paketi kendi kaynağındadır (plandaki parça), öteki iş emri paketi iş emrinin bugünkü yerindedir. Parça plandan kalkmışsa null.
async function paketYeri(db: Db, kimlik: string): Promise<{ machine: string; mc: string } | null> {
  const parca = paketParcasi(kimlik);
  if (parca === null) return null;
  if (parca.no === null) return isEmriYeri(db, parca.isEmriId);
  const taslak = await isEmriTaslagi(db, kimlik);
  return taslak === null || typeof taslak['machine'] !== 'string' ? null : { machine: taslak['machine'], mc: typeof taslak['mc'] === 'string' ? taslak['mc'] : '' };
}

// Tek iş emri paketinin (ya da parçasının) taslağı (kayıtlı olsa da); iş emri açık değilse ya da parça artık yoksa null.
export async function isEmriTaslagi(db: Db, kimlik: string): Promise<Record<string, unknown> | null> {
  const isEmriId = paketIsEmri(kimlik);
  return isEmriId === null ? null : (await adiminTaslaklari(db, isEmriId)).get(kimlik) ?? null;
}
// İş emrinin ve parçalarının taslakları, paket kimliğiyle.
export const adiminTaslaklari = async (db: Db, isEmriId: number): Promise<ReadonlyMap<string, Record<string, unknown>>> =>
  (await tmiTaslaklari(db, await sorgular.belgeler(db, 'pkgs'), undefined, isEmriId)).isEmri;

// Veri kapsamı: kişinin iş merkezi kısıtı (kart #91) Arkon belge ve kayıtlarına kodlar üzerinden uygulanır. Kısıtı olmayan
// kişide null döner ve hiçbir çözümleme yapılmaz; kısıtlı kişide kural kurallar.ts `kapsamdaMiKisitli`dir.
interface KapsamSiniri {
  // Kapsam dışı, konumsuz ya da tanımsız kodlu kayıt için 403 fırlatır.
  reddet(konum: Konum): Promise<void>;
  disinda(konum: Konum): Promise<boolean>;
  // İleti için: kod taşımayan ileti ve bulunamayan paket başvurusu (silinmiş paketin iletisi yalnız kimlik taşır) süzülmez.
  iletiDisinda(konum: Konum): Promise<boolean>;
  // Liste okuması için paket konumlarını tek sorguyla önbelleğe alır.
  paketleriOnYukle(): Promise<void>;
  // İleti süzgeci için: yalnız anılan paketlerin konumunu tek sorguyla önbelleğe alır (bulunamayanlar önbelleğe girmez).
  paketleriAnanlariOnYukle(kimlikler: readonly string[]): Promise<void>;
  yasak: Konum;
  izinli: Konum;
}

// Kapsamın TMI'den okunan tabanı; kısıtsız kişide null. Bağlantıya bağlı değildir: ileti yoklaması bunu kısa süre önbellekte tutar.
interface KapsamTemeli {
  kapsam: Awaited<ReturnType<typeof kisininKapsami>>;
  istasyonListesi: Awaited<ReturnType<typeof istasyonlar>>;
  merkezler: MerkezListesi;
  makineler: Awaited<ReturnType<typeof aktifMakineler>>;
}

async function kapsamTemeli(db: Db, kisiId: number): Promise<KapsamTemeli | null> {
  const kapsam = await kisininKapsami(db, kisiId, kisininIzinliIsMerkezleri);
  if (kapsamSuzgeci(kapsam) === null) return null;
  return { kapsam, istasyonListesi: await istasyonlar(db, { pasiflerDahil: true }), merkezler: await isMerkezleri(db, { pasiflerDahil: true }), makineler: await aktifMakineler(db) };
}

async function kapsamSiniri(db: Db, kullanici: Kullanici, hazirTemel?: KapsamTemeli | null): Promise<KapsamSiniri | null> {
  const temel = hazirTemel === undefined ? await kapsamTemeli(db, kullanici.id) : hazirTemel;
  if (temel === null) return null;
  const { kapsam, istasyonListesi } = temel;
  let tesis = tesisHaritasiKur(temel.merkezler, istasyonListesi, temel.makineler);
  let pasifYuklendi = false;
  const icinde = (id: number) => kapsamdaMi(kapsam, id);
  const paketOnbellek = new Map<string, Konum | null>();
  const noOnbellek = new Map<string, Konum[]>();
  let taslaklar: Map<string, Konum> | null = null;

  const taslakKonumu = async (kimlik: string): Promise<Konum | null> => {
    if (paketEmri(kimlik) === null) return null;
    taslaklar ??= new Map((await tmiTaslaklari(db, await sorgular.belgeler(db, 'pkgs'))).yeni.map((b) => [b.kimlik, belgeKonumu('pkgs', b.kimlik, b.govde)]));
    return taslaklar.get(kimlik) ?? null;
  };
  const paketBul = async (kimlik: string): Promise<Konum | null> => {
    if (paketOnbellek.has(kimlik)) return paketOnbellek.get(kimlik) ?? null;
    const isEmriId = paketIsEmri(kimlik);
    const yer = isEmriId === null ? null : await paketYeri(db, kimlik);
    const satir = yer === null ? await sorgular.paketKonumu(db, kimlik) : null;
    const konum = yer !== null ? paketKonumu(yer.machine, yer.mc) : satir === null ? await taslakKonumu(kimlik) : paketKonumu(satir.machine, satir.mc);
    paketOnbellek.set(kimlik, konum);
    return konum;
  };
  const noIleBul = async (no: string): Promise<Konum[]> => {
    const onceki = noOnbellek.get(no);
    if (onceki !== undefined) return onceki;
    const satirlar = await sorgular.paketKonumlariNoIle(db, no);
    const konumlar = satirlar.map((s) => paketKonumu(s.machine, s.mc));
    noOnbellek.set(no, konumlar);
    return konumlar;
  };
  // Pasif makine kodu da çözülür; pasif makineler yalnız aktif listede bulunamayan kod için bir kez okunur.
  const pasifMakineleriYukle = async (): Promise<void> => {
    if (pasifYuklendi) return;
    pasifYuklendi = true;
    const tumu = [...(await aktifMakineler(db))];
    for (const i of istasyonListesi) tumu.push(...(await istasyondakiMakineler(db, i.id, { pasiflerDahil: true })));
    tesis = tesisHaritasiKur(await isMerkezleri(db, { pasiflerDahil: true }), istasyonListesi, tumu);
  };

  const birlestir = async (konum: Konum): Promise<{ bilesik: Konum; tanimsizPaket: boolean }> => {
    const ekler: Konum[] = [];
    let tanimsizPaket = false;
    for (const kimlik of konum.paket) {
      const p = await paketBul(kimlik);
      if (p === null) tanimsizPaket = true; else ekler.push(p);
    }
    for (const no of konum.paketNo) {
      const ps = await noIleBul(no);
      if (ps.length === 0) tanimsizPaket = true; else ekler.push(...ps);
    }
    const hepsi = [konum, ...ekler];
    return {
      tanimsizPaket,
      bilesik: {
        ...KONUMSUZ,
        merkez: hepsi.flatMap((k) => k.merkez), istasyon: hepsi.flatMap((k) => k.istasyon), makine: hepsi.flatMap((k) => k.makine),
        gecersiz: hepsi.some((k) => k.gecersiz), tesisGeneli: konum.tesisGeneli,
      },
    };
  };
  const kapsamdaMiBilesik = async (bilesik: Konum): Promise<boolean> => {
    let cozum = konumCoz(bilesik, tesis);
    if (cozum.tanimsiz && !pasifYuklendi) {
      await pasifMakineleriYukle();
      cozum = konumCoz(bilesik, tesis);
    }
    return kapsamdaMiKisitli(bilesik, cozum, icinde);
  };
  const kabulMu = async (konum: Konum): Promise<boolean> => {
    const { bilesik, tanimsizPaket } = await birlestir(konum);
    return !tanimsizPaket && kapsamdaMiBilesik(bilesik);
  };
  const { yasak, izinli } = kodlarAyir(tesis, icinde);
  return {
    reddet: async (konum) => {
      if (!(await kabulMu(konum))) throw kapsamDisi();
    },
    disinda: async (konum) => !(await kabulMu(konum)),
    iletiDisinda: async (konum) => {
      const { bilesik } = await birlestir(konum);
      return !konumBosMu(bilesik) && !(await kapsamdaMiBilesik(bilesik));
    },
    paketleriOnYukle: async () => {
      for (const s of await sorgular.paketKonumlari(db)) if (paketIsEmri(s.kimlik) === null) paketOnbellek.set(s.kimlik, paketKonumu(s.machine, s.mc));
    },
    paketleriAnanlariOnYukle: async (kimlikler) => {
      const eksik = [...new Set(kimlikler)].filter((k) => !paketOnbellek.has(k));
      if (eksik.length === 0) return;
      for (const s of await sorgular.paketKonumlariKimlikle(db, eksik)) if (paketIsEmri(s.kimlik) === null) paketOnbellek.set(s.kimlik, paketKonumu(s.machine, s.mc));
    },
    yasak,
    izinli,
  };
}

// AR2: TMI'de iptal edilen emrin paketi Arkon'da görünmez, yazılmaz ve işine kayıt alınmaz (operatör iptal edilmiş işte çalışmasın).
// Tek paket için; liste `belgelerHam` içinde toplu okunur.
async function iptalEmriMi(db: Db, paketId: unknown): Promise<boolean> {
  const isEmriId = paketIsEmri(paketId);
  const emirId = isEmriId === null ? paketEmri(paketId) : ((await isEmriOzeti(db, isEmriId))?.uretimEmriId ?? null);
  return emirId !== null && (await emirOzeti(db, emirId))?.durum === 'iptal';
}

// Emirden ya da plandan çıkarılan adımın iş emri silinir; Hazırlık'ta kaydedilmiş paketi tabloda kalır (aynı malzeme ve adımın şablonudur)
// ama gösterilmez: Hazırlık'ta adımı olmayan iş görünmesin.
async function silinmisAdimPaketiMi(db: Db, paketId: string): Promise<boolean> {
  const isEmriId = paketIsEmri(paketId);
  return isEmriId !== null && (await isEmriOzeti(db, isEmriId)) === null;
}


async function belgelerHam(db: Db, depo: ArkonDeposu) {
  if (depo === 'gauges') return tmiAletleri(db);
  const kayitli = await sorgular.belgeler(db, depo);
  if (depo === 'pkgs') {
    const acik = await acikEmirler(db);
    const acikKimlikler = new Set(acik.map((e) => e.id));
    // Açık emir iptal değildir: yalnız ötekilerin durumu tek sorguda okunur (sıradaki adımı istasyonsuz açık emir `acikEmirler`de yoktur).
    const kapanmis = kayitli.map((b) => paketinEmri(b.kimlik, b.govde)).filter((id): id is number => id !== null && !acikKimlikler.has(id));
    const durumlar = await emirDurumlari(db, kapanmis);
    const varOlanAdimlar = await isEmriOzetleri(db, kayitli.flatMap((b) => { const id = paketIsEmri(b.kimlik); return id === null ? [] : [id]; }));
    const gorunen = kayitli.filter((b) => {
      const isEmriId = paketIsEmri(b.kimlik);
      if (isEmriId !== null && !varOlanAdimlar.has(isEmriId)) return false;
      const emirId = paketinEmri(b.kimlik, b.govde);
      return emirId === null || durumlar.get(emirId) !== 'iptal';
    });
    const { yeni, isEmri } = await tmiTaslaklari(db, kayitli, acik);
    const bitmis = await bitmisAdimSayilari(db, gorunen, isEmri, { acik: acikKimlikler, durumlar });
    return [...gorunen.map((b) => bitenIsaretle(b, tmiIleBirlestir(b, isEmri, bitmis), durumlar.get(paketinEmri(b.kimlik, b.govde) ?? -1) === 'bitti')), ...yeni];
  }
  if (depo === 'logi') return stokDurumlariyla(db, kayitli);
  if (depo === 'downs') return durusBelgeleri(db);
  if (depo !== 'kv') return kayitli;
  const tmiden = [];
  for (const kimlik of TMI_AYARLARI) {
    const deger = await tmiAyari(db, kimlik);
    if (deger !== null) tmiden.push(kvBelgesi(kimlik, deger));
  }
  return [...kayitli.filter((b) => !tmiAyariMi(b.kimlik)), ...tmiden];
}

// Stoka bağlı malzeme isteğinin durumu stoktan okunur; sürüm Arkon belgesininkidir (belge Arkon'dan yazılmaz, sürüm yalnız silmede kullanılır).
async function stokDurumlariyla<T extends { kimlik: string; govde: unknown }>(db: Db, belgeler: readonly T[]): Promise<T[]> {
  const bagli = belgeler.filter((b) => stokaBagliMi(b.govde)).map((b) => stokIstegiKaynagi(b.kimlik));
  if (bagli.length === 0) return [...belgeler];
  const durumlar = await malzemeIstekleri(db, bagli);
  return belgeler.map((b) => (stokaBagliMi(b.govde) ? { ...b, govde: stokDurumuyla(b.govde, durumlar.get(stokIstegiKaynagi(b.kimlik))) } : b));
}

// Okumada çizim denetimi her belge sürümü için bir kez yapılır: temiz bulunan sürüm yeniden ayrıştırılmaz (süreç belleğinde, sınırlı).
const temizSurumler = new Set<string>();
const TEMIZ_SURUM_SINIRI = 20_000;
// Hazır verisiz liste kopyası ayrı anahtarla tutulur: onun temiz bulunması aynı sürümün tam belgesini denetimden muaf tutmaz.
function cizimDenetle<T extends { surum: number; govde: unknown }>(depo: ArkonDeposu, kimlik: string, belge: T, hazirsiz = false): T {
  const anahtar = `${depo}\u0000${kimlik}\u0000${belge.surum}${hazirsiz ? '\u0000h' : ''}`;
  if (temizSurumler.has(anahtar)) return belge;
  const govde = guvensizCizimleriAyikla(belge.govde);
  if (govde !== belge.govde) return { ...belge, govde };
  if (temizSurumler.size >= TEMIZ_SURUM_SINIRI) temizSurumler.clear();
  temizSurumler.add(anahtar);
  return belge;
}

// 4232-4: istemciye giden paket gövdesinde hazır veri işareti satırlarla doldurulur (tek sorgu).
async function hazirVerisiyle<T extends { govde: unknown }>(db: Db, belgeler: readonly T[]): Promise<T[]> {
  const kaynaklar = belgeler.flatMap((b) => { const k = hazirIsaretKaynagi(b.govde); return k === null ? [] : [k]; });
  if (kaynaklar.length === 0) return [...belgeler];
  const satirlar = await sorgular.hazirVerileri(db, kaynaklar);
  return belgeler.map((b) => (hazirIsaretKaynagi(b.govde) === null ? b : { ...b, govde: hazirVeriyiDoldur(b.govde, satirlar) }));
}

async function okuyabilir(db: Db, kullanici: Kullanici, depo: ArkonDeposu): Promise<ArkonRolu> {
  const rol = await rolGerekli(db, kullanici);
  if (!okuyabilirMi(depo, rol)) throw yetkiYok(ILETILER.okumaRolu);
  return rol;
}

function operatorAletleri<T extends { surum: number; govde: unknown }>(aletler: readonly T[]): T[] {
  const simdi = Date.now();
  return aletler.flatMap((a) => {
    const govde = operatorAleti(a.govde, simdi);
    return govde === null ? [] : [{ ...a, surum: icerikSurumu(govde), govde }];
  });
}

export async function belgeler(db: Db, kullanici: Kullanici, depo: ArkonDeposu, secim: { hazirsiz?: boolean } = {}) {
  const rol = await okuyabilir(db, kullanici, depo);
  const hazirsiz = depo === 'pkgs' && secim.hazirsiz === true;
  const okunan = await belgelerHam(db, depo);
  const ham = depo === 'gauges' && rol === 'operator' ? operatorAletleri(okunan) : okunan;
  const dolu = depo === 'pkgs' && !hazirsiz ? await hazirVerisiyle(db, ham) : ham;
  const tumu = dolu
    .map((b) => (hazirsiz ? { ...b, govde: hazirVeriyiAyikla(b.govde) } : b))
    .map((b) => cizimDenetle(depo, b.kimlik, b, hazirsiz));
  const sinir = await kapsamSiniri(db, kullanici);
  if (sinir === null || !KONUMLU_DEPOLAR.has(depo)) return tumu;
  await sinir.paketleriOnYukle();
  const gorunen: typeof tumu = [];
  for (const b of tumu) if (!(await sinir.disinda(belgeKonumu(depo, b.kimlik, b.govde)))) gorunen.push(b);
  return gorunen;
}

// Var olan belge: kayıtlı satır, yoksa emirden türeyen taslak paket. Kapsam denetimi çağırana aittir.
async function belgeBul(db: Db, depo: ArkonDeposu, kimlik: string) {
  if (depo === 'kv' && tmiAyariMi(kimlik)) {
    const deger = await tmiAyari(db, kimlik);
    if (deger === null) return null;
    const { surum, govde } = kvBelgesi(kimlik, deger);
    return { surum, govde };
  }
  if (depo === 'downs') return (await durusBelgeleri(db)).find((b) => b.kimlik === kimlik) ?? null;
  if (depo === 'gauges') {
    const alet = (await tmiAletleri(db)).find((b) => b.kimlik === kimlik);
    return alet === undefined ? null : { surum: alet.surum, govde: alet.govde };
  }
  const satir = await sorgular.belge(db, depo, kimlik);
  if (satir !== null && depo === 'logi') return (await stokDurumlariyla(db, [satir]))[0]!;
  if (satir !== null) return { surum: satir.surum, govde: satir.govde };
  const isEmriId = depo === 'pkgs' ? paketIsEmri(kimlik) : null;
  if (isEmriId !== null) {
    const taslak = await isEmriTaslagi(db, kimlik);
    return taslak === null ? null : { surum: icerikSurumu(taslak), govde: taslak as unknown };
  }
  if (depo !== 'pkgs' || paketEmri(kimlik) === null) return null;
  return (await tmiTaslaklari(db, await sorgular.belgeler(db, 'pkgs'))).yeni.find((b) => b.kimlik === kimlik) ?? null;
}

export async function belge(db: Db, kullanici: Kullanici, depo: ArkonDeposu, kimlik: string) {
  const rol = await okuyabilir(db, kullanici, depo);
  let bulunan = await belgeBul(db, depo, kimlik);
  if (bulunan !== null && depo === 'gauges' && rol === 'operator') bulunan = operatorAletleri([bulunan])[0] ?? null;
  if (bulunan === null || (depo === 'pkgs' && ((await iptalEmriMi(db, kimlik)) || (await silinmisAdimPaketiMi(db, kimlik))))) return null;
  // Kayıtlı iş emri paketinin TMI alanları ekrana giden okumada yazılır; iç denetimler (ilk parça, istek) kayıtlı satırla yetinir.
  const isEmriId = depo === 'pkgs' ? paketIsEmri(kimlik) : null;
  const taslak = isEmriId === null ? null : await isEmriTaslagi(db, kimlik);
  if (isEmriId !== null) {
    const { surum, govde } = await tmiyleOku(db, { kimlik, surum: bulunan.surum, govde: bulunan.govde }, taslak);
    bulunan = { surum, govde };
  }
  if (depo === 'pkgs' && (await paketEmriBitti(db, kimlik))) {
    const kayitli = await sorgular.belge(db, depo, kimlik);
    if (kayitli !== null) bulunan = bitenIsaretle({ kimlik, surum: kayitli.surum, govde: kayitli.govde }, { kimlik, surum: bulunan.surum, govde: bulunan.govde }, true);
  }
  const sinir = KONUMLU_DEPOLAR.has(depo) ? await kapsamSiniri(db, kullanici) : null;
  if (sinir !== null && (await sinir.disinda(belgeKonumu(depo, kimlik, bulunan.govde)))) return null;
  return cizimDenetle(depo, kimlik, depo === 'pkgs' ? (await hazirVerisiyle(db, [bulunan]))[0]! : bulunan);
}

function yazabilirMi(depo: ArkonDeposu, kimlik: string, rol: ArkonRolu, eylem: BelgeEylemi): void {
  const ret = yazmaReddi(depo, kimlik, rol, eylem);
  if (ret !== null) throw yetkiYok(depo === 'gauges' ? ILETILER.aletTmide : kimlik === 'perms' && ret === 'tmiYonetir' ? ILETILER.yetkiTmide : ILETILER[ret]);
}

// Kapsam için yalnız konum gerekir: taslak paketin konumu emrinin istasyonudur, bütün açık emirlerden taslak kurulmaz.
// Taslak, `taslakPaketler` ile aynı koşulda vardır: kayıtlı satır yok, emir açık, istasyonu var.
async function konumGovdesi(db: Db, depo: ArkonDeposu, kimlik: string): Promise<unknown> {
  // Açık iş emri paketinin konumu iş emrinin bugünkü yeridir (kayıt kapsamıyla aynı); plan taşıdıysa kayıtlı makine eskidir.
  const isEmriId = depo === 'pkgs' ? paketIsEmri(kimlik) : null;
  const yer = isEmriId === null ? null : await paketYeri(db, kimlik);
  if (yer !== null) return yer;
  const emirId = depo === 'pkgs' ? paketEmri(kimlik) : null;
  if (emirId === null) return (await belgeBul(db, depo, kimlik))?.govde ?? null;
  const satir = await sorgular.belge(db, depo, kimlik);
  if (satir !== null) return satir.govde;
  const emir = await emirOzeti(db, emirId);
  if (emir === null || !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(emir.durum)) return null;
  const istasyon = await istasyonGetir(db, emir.istasyonId);
  return istasyon === null ? null : { machine: istasyon.kod };
}

// Yazma ve silme kilitten sonra, durum kurallarından önce: hem var olan belgenin hem yazılacak gövdenin iş merkezi kapsamda olmalı.
async function kapsaminda(db: Db, kullanici: Kullanici, depo: ArkonDeposu, kimlik: string, yeniGovde: unknown): Promise<void> {
  if (!KONUMLU_DEPOLAR.has(depo)) return;
  const sinir = await kapsamSiniri(db, kullanici);
  if (sinir === null) return;
  const eski = await konumGovdesi(db, depo, kimlik);
  if (eski !== null) await sinir.reddet(belgeKonumu(depo, kimlik, eski));
  if (yeniGovde !== undefined) await sinir.reddet(belgeKonumu(depo, kimlik, yeniGovde));
}

async function istasyonKapsamda(db: Db, kullanici: Kullanici, kod: string) {
  const istasyon = (await istasyonlar(db, { pasiflerDahil: false })).find((i) => i.kod === kod);
  if (istasyon === undefined) throw bulunamadi('İstasyon bulunamadı.');
  if (!kapsamdaMi(await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri), istasyon.isMerkeziId)) throw kapsamDisi();
  return istasyon;
}

export async function belgeYaz(
  db: Db, kullanici: Kullanici, depo: ArkonDeposu, kimlik: string,
  g: { taban: number | null; govde?: unknown; kaynak: string }, denetimEki?: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<BelgeYazCevabi> {
  const rol = await rolGerekli(db, kullanici);
  yazabilirMi(depo, kimlik, rol, 'yaz');
  if (depo === 'pkgs' && (await iptalEmriMi(db, kimlik))) throw yetkiYok(ILETILER.emirIptal);
  if (g.govde === undefined || g.govde === null) throw dogrulama('Belge gövdesi yok.', 'govde');
  const bicim = belgeBicimiHatasi(depo, g.govde, kimlik);
  if (bicim !== null) throw dogrulama(bicim.ileti, bicim.alan);
  const devirIstasyonu = depo === 'kv' ? devirNotuIstasyonu(kimlik) : null;
  if (devirIstasyonu !== null) await istasyonKapsamda(db, kullanici, devirIstasyonu);
  if (depo === 'downs') return durusBelgesiYaz(db, kullanici, kimlik, { ...g, govde: g.govde });
  // 4474 D3: yayına geçen iş emri paketi, belge kilidinden ÖNCE üst emri paylaşımlı kilitler (emir -> belge sırası, emri tutup paket yazan
  // yollarla aynı); adedi değişen emirle yayın sıraya girer. Geçiş kilitsiz okumayla bulunur, yarışan yazım sürüm denetiminde çakışır.
  const yayinaGecen = depo === 'pkgs' ? paketYayinGecisi(kimlik, (await sorgular.belge(db, depo, kimlik))?.govde, g.govde) : null;
  if (yayinaGecen?.yayinda === true) await yayinIcinUstEmriKilitle(db, yayinaGecen.isEmriId);
  if (depo === 'results') await lotunEmriniKilitle(db, kimlik, g.govde);
  if (depo === 'results') await lotPaketiKapisi(db, kimlik);
  const mevcut = await sorgular.surumKilitle(db, depo, kimlik);
  if (yerelPaketReddi(depo, kimlik, mevcut)) throw yetkiYok(ILETILER.yerelPaket);
  const guncel = mevcut === null ? null : await sorgular.belge(db, depo, kimlik);
  if (depo === 'requests' && mevcut === null) {
    const isEmriId = paketIsEmri(alanOku(g.govde, 'pkgId'));
    // Lota bölme emri kilitler: istenen numune ya bölmeden önce görülür ya da reddedilir.
    if (isEmriId !== null) await yayinIcinUstEmriKilitle(db, isEmriId);
    await lotPaketiKapisi(db, alanOku(g.govde, 'pkgId'));
  }
  // İş emri paketinde TMI alanları istemciden alınmaz: açık iş emrinden, iş emri kapanmışsa kayıtlı paketten yazılır.
  const isEmriId = depo === 'pkgs' ? paketIsEmri(kimlik) : null;
  const tmiKaynagi = isEmriId === null ? null : await isEmriTaslagi(db, kimlik);
  // 4214: liste kopyası hazır verisiz gelir; kayıtlı (ilk yazımda şablondan gelen) hazır veri, denetimlerden önce yerine konur.
  if (depo === 'pkgs') g = { ...g, govde: eskiOnayiKoru(hazirVeriyiKoru(gelenIsaretiAt(g.govde), guncel?.govde ?? tmiKaynagi), guncel?.govde) };
  if (isEmriId !== null && tmiKaynagi === null && guncel === null) throw dogrulama(ILETILER.isEmriYok, 'id');
  g = isEmriId === null ? g : { ...g, govde: tmiAlanlariniYaz(g.govde, tmiKaynagi ?? plansizKaynak(guncel?.govde)) };
  await kapsaminda(db, kullanici, depo, kimlik, g.govde);
  if (belgeRoluReddi(depo, g.govde, guncel?.govde, rol)) throw yetkiYok(ILETILER.kaliteKarari);
  // Bitişi CORE'a yazılmamış, adımı açık iş (tmi.bitisYazilmadi) terminalde sürer; sonucu yazılabilir. CORE'da başka yolla biten iş kapalıdır.
  if (bitmisIsReddi(depo, g.govde, guncel?.govde) && alanOku(alanOku(await isEmriTaslagi(db, kimlik), 'tmi'), 'bitisYazilmadi') === undefined) throw yetkiYok(ILETILER.bitmisIs);
  const birlesik = guncel === null || isEmriId === null ? guncel : await tmiyleOku(db, { kimlik, surum: guncel.surum, govde: guncel.govde }, tmiKaynagi);
  const okunan = guncel === null || birlesik === null || depo !== 'pkgs' ? birlesik
    : bitenIsaretle({ kimlik, surum: guncel.surum, govde: guncel.govde }, { kimlik, surum: birlesik.surum, govde: birlesik.govde }, await paketEmriBitti(db, kimlik));
  if (yazimCakisiyorMu(mevcut, tabanCoz(g.taban, guncel, okunan?.govde)) && okunan !== null) {
    const guncelBelge = { surum: okunan.surum, govde: okunan.govde };
    return { sonuc: 'cakisma', guncel: cizimDenetle(depo, kimlik, depo === 'pkgs' ? (await hazirVerisiyle(db, [guncelBelge]))[0]! : guncelBelge) };
  }
  // Çakışmadan sonra: eski sürüme dayanan yazım alan farkından değil çakışmadan döner, ekran güncel belgeyle yeniden dener.
  const yayinReddi = yayinEksigi(depo, g.govde, guncel?.govde);
  if (yayinReddi !== null) throw dogrulama(yayinReddi, yayinReddi === ISTASYONSUZ_YAYIN ? 'machine' : 'tmi');
  // 4471: eksik bilgi maddeleri Üretim kuralları satırının etkisiyle; şablon pakette sunucunun yazdığı tmi.gonderme'dir.
  // Ayar yalnız yeni yayında okunur (öteki paket yazımları sorgu eklemez).
  const etkiler = yeniYayinMi(depo, g.govde, guncel?.govde) ? await gondermeEtkileri(db) : null;
  const gonderme = etkiler === null ? null : gondermeDenetimi(depo, g.govde, guncel?.govde, (m) => etkiler[m]);
  if (gonderme !== null && gonderme.durdur.length > 0) throw dogrulama(gondermeDurdurIletisi(gondermeAdlari(gonderme.durdur)), 'gonderme');
  if (depo === 'pkgs' && (await tmiMakinesiDegisti(db, kimlik, g.govde, guncel?.govde))) throw dogrulama(ILETILER.tmiIstasyonu, 'machine');
  const alanReddi = alanYetkisiReddi(depo, g.govde, guncel?.govde, rol, islemVarMi(kullanici, 'terminal.uret'));
  if (alanReddi !== null) throw yetkiYok(ILETILER[alanReddi]);
  const eksikReddi = eksikleReddi(depo, g.govde, guncel?.govde, rol, gonderme === null ? null : gondermeAdlari(gonderme.sor));
  if (eksikReddi === 'eksikleGerekce' || eksikReddi === 'eksikleKapali') throw dogrulama(ILETILER[eksikReddi], 'history');
  if (eksikReddi !== null) throw yetkiYok(ILETILER[eksikReddi]);
  if (depo === 'pkgs' && kmNumuneDegisimiGerekli(g.govde, guncel?.govde) && !(await kmNumunePlaniGecerli(db, g.govde))) throw yetkiYok(ILETILER.kmNumune);
  // 3689-2: paketin ilk parça kuralı Kalite Merkezi'nden (geçişte rotadan) gelir; iş emri paketinde başka değere çekilemez.
  if (depo === 'pkgs' && ilkParcaKuraliDegisti(g.govde, guncel?.govde)) {
    const isEmriId = paketIsEmri(kimlik);
    if (isEmriId !== null && ilkParcaKuraliOku(g.govde) !== ((await adimIlkParcaSecimi(db, okumaOnbellegiKur(), isEmriId)) !== 'yok')) throw yetkiYok(ILETILER.ilkParcaKaynagi);
  }
  const olcumAleti = olcumAletleri(depo, g.govde, guncel?.govde);
  if (olcumAleti?.eksik === true) throw dogrulama(ILETILER.aletZorunlu, 'gid');
  for (const id of olcumAleti?.aletler ?? []) if (!(await olcumAletiGecerliMi(db, id))) throw dogrulama(ILETILER.aletGecersiz, 'gid');
  if (depo === 'requests' && ikinciKontrolEksik(g.govde, guncel?.govde, await istekPaketi(db, g.govde))) throw dogrulama(ILETILER.ikinciKontrol, 'c2');
  const stok = depo === 'logi' ? stokIstegiKarari(g.govde, guncel?.govde) : null;
  const numune = depo === 'requests' ? numuneTeslimGirdisi(kimlik, g.govde, guncel?.govde) : null;
  if (stok !== null && 'ret' in stok) throw stok.ret === 'stokIstegi' ? yetkiYok(ILETILER.stokIstegi) : dogrulama(ILETILER[stok.ret], stok.alan);
  const yeniKarar = depo === 'pkgs' && yenidenKarariDegisti(g.govde, guncel?.govde);
  const surum = yeniSurum(mevcut, Date.now());
  let govde = await arizayiAcanaBagla(db, depo, guncel?.govde, kisiAlanlariniDoldur(depo, kimlik, guncel?.govde, yenidenKarariDamgala(depo, gonderimDamgala(depo, planYokDamgala(depo, gondermeIziniKoru(depo, gondermeUyarisiDamgala(depo, stokBaginiAt(depo, g.govde), guncel?.govde, gondermeAdlari(gonderme?.gec ?? []), Date.now(), kullanici.ad), guncel?.govde), guncel?.govde, Date.now()), guncel?.govde, Date.now()), guncel?.govde, Date.now(), yeniKarar ? await sorgular.paketIstekleri(db, kimlik) : [], yeniKarar ? await sorgular.parcaSaglami(db, kimlik, null) : 0), kullanici.ad));
  if (stok !== null) govde = { ...(govde as object), stokIstek: await stoktaIstekAc(db, kullanici, kimlik, stok.girdi) };
  if (depo === 'requests') govde = numuneTesliminiKoru(govde, guncel?.govde);
  if (depo === 'requests') {
    const teslimAl = numuneTeslimAlma(g.govde, guncel?.govde, rol);
    if (teslimAl === 'numuneTeslimYetkisi') throw yetkiYok(ILETILER.numuneTeslimYetkisi);
    if (teslimAl === 'numuneTeslimGecersiz') throw dogrulama(ILETILER.numuneTeslimGecersiz, 'teslimAl');
    govde = numuneTeslimAlindiDamgala(govde, teslimAl, Date.now(), kullanici.ad);
  }
  if (numune !== null) {
    const teslim = await numuneyiTeslimEt(db, kullanici, numune);
    if (teslim.kaliteIstasyonu !== null) govde = { ...(govde as object), kaliteIstasyonu: teslim.kaliteIstasyonu };
    if (teslim.teslim !== null) govde = { ...(govde as object), numuneTeslim: teslim.teslim };
  }
  if (depo === 'results') govde = olcuIzleriniKoru(iptalKapanisiniKoru(govde, guncel?.govde), guncel?.govde);
  if (depo === 'results') govde = await lotKarariniYaz(db, kullanici, rol, kimlik, govde, guncel?.govde);
  if (depo === 'results') govde = await tezgahOlcumunuKmyeYaz(db, kullanici, rol, kimlik, govde, guncel?.govde);
  if (depo === 'requests') govde = await istegiKmyeBagla(db, kullanici, kimlik, govde, guncel?.govde);
  const hazir = depo === 'pkgs' ? hazirVeriyiBol(govde, kimlik, surum) : null;
  if (hazir !== null) govde = hazir.govde;
  await sorgular.belgeYaz(db, depo, kimlik, govde, surum, kullanici.id);
  if (hazir !== null) await sorgular.hazirVeriYaz(db, kimlik, hazir.islem);
  await sorgular.iletiEkle(db, g.kaynak, depo === 'pkgs' ? paketKayitIletisi(kimlik, [paketMakinesi(govde), paketMakinesi(guncel?.govde), paketMakinesi(tmiKaynagi)]) : { type: '$db', store: depo, id: kimlik });
  await arizayiMakineyeYansit(db, kullanici, depo, kimlik, govde, guncel?.govde);
  await gunlugeYaz(db, kullanici, g.kaynak, gunlukSatirlari(depo, kimlik, guncel?.govde, govde, mevcut !== null, false));
  // 4248 G4c: yayın durumu değiştiyse Üretim akışının Gönderim satırı denetim ekindedir (yalnız yazılan belgede; çakışma ve ret ek bırakmaz).
  const yayin = depo === 'pkgs' ? paketYayinGecisi(kimlik, guncel?.govde, govde) : null;
  // 4471 (Risk U1): eksikle ya da uyarıyla giden yayın denetim kaydına da yazılır (geçmiş kırpılsa da kalıcı iz); maddeler kodla, gerekçe geçmişte.
  const izler = gonderme === null ? [] : (['sor', 'gec'] as const).flatMap((kip) => (gonderme[kip].length === 0 ? [] : [{
    olay: GONDERME_EKSIGI_OLAYI, paket: kimlik, surum: typeof alanOku(govde, 'version') === 'number' ? alanOku(govde, 'version') as number : null, kip, maddeler: gonderme[kip].join(','),
  }]));
  if (yayin !== null || izler.length > 0) denetimEki?.([...(yayin === null ? [] : [yayin]), ...izler]);
  return { sonuc: 'yazildi', surum };
}

// 4479 D3: arşive alınan emrin terminal sonuç belgeleri sunucuda kapanır (cihazın sürümüne bağlı değil: kilitli okuma, yeni sürüm) ve
// her kapanan belge için tek durum kaydı yazılır (cid belgeye göre belirleyici; tekrar sessiz atlanır). Kayıt TMI'ye yansımaz: emir iptaldir.
export async function emirIptalSonuclariniKapat(db: Db, olay: { uretimEmriId: number; kisiId: number }): Promise<void> {
  const paketler = [emirPaketKimligi(olay.uretimEmriId), ...(await emirAdimlari(db, [olay.uretimEmriId])).map((a) => isEmriPaketKimligi(a.isEmriId))];
  const simdi = Date.now();
  for (const b of await sorgular.paketSonuclariKilitle(db, paketler)) {
    const kapali = iptalKapanisi(b.govde);
    if (kapali === null) continue;
    await sorgular.belgeYaz(db, 'results', b.kimlik, kapali, yeniSurum(b.surum, simdi), olay.kisiId);
    await sorgular.iletiEkle(db, SUNUCU_KAYNAGI, { type: '$db', store: 'results', id: b.kimlik });
    const satir = { cid: `iptal-${b.kimlik}`, at: simdi, orderNo: kapali['no'] ?? null, pkgId: b.kimlik, state: 'stopped', reason: IPTAL_KAPANIS_NEDENI, planned: null };
    const sutunlar = kayitSutunlari(satir, simdi);
    if (sutunlar !== null) await sorgular.kayitEkle(db, 'events', sutunlar, satir, olay.kisiId, { istasyonId: null, isMerkeziId: null });
  }
}

// 4693 D3: iş emri üretim emri ekranından değişince (makinesi, adayları, istasyonu, adımı) paket iletisi gider; açık terminal listesini
// kendisi yeniler. İş başka istasyona taşındıysa eski istasyonun terminali paketi elindeki listeden tanır. Biten ve fason adım terminalde yoktur.
export async function isEmirleriPaketIletisiGonder(db: Db, olay: { uretimEmriId: number }): Promise<void> {
  const adimlar = (await emirAdimlari(db, [olay.uretimEmriId])).filter((a) => a.durum !== 'tamam' && a.durum !== 'iptal' && !a.fason);
  const kodlar = new Map<number, string | null>();
  for (const { isEmriId, istasyonId } of adimlar) {
    if (istasyonId !== null && !kodlar.has(istasyonId)) kodlar.set(istasyonId, (await istasyonGetir(db, istasyonId))?.kod ?? null);
    await sorgular.iletiEkle(db, SUNUCU_KAYNAGI, paketKayitIletisi(isEmriPaketKimligi(isEmriId), [istasyonId === null ? null : kodlar.get(istasyonId)]));
  }
}

// 4695: yeniden açılan adımın terminal sonuç belgesi açılır (kilitli okuma, yeni sürüm) ve olay defterine tek satır düşer. Bölünmüş işte
// yalnız kendi adedini tamamlamamış parça açılır; tamamlayan parça bitmiş kalır. Bütün lotlar tamamsa son biten lot açılır.
export async function adimYenidenAcildiSonucunuAc(db: Db, olay: { isEmriId: number; kisiId: number }): Promise<void> {
  const simdi = Date.now();
  const parcalar = parcaOkuyucu(db);
  const belgeler = await sorgular.paketSonuclariKilitle(db, [isEmriPaketKimligi(olay.isEmriId)]);
  const bitenLotlar = belgeler.filter((b) => paketinLotu(b.kimlik) !== null && yenidenAcilanSonuc(b.govde, simdi) !== null).map((b) => b.kimlik);
  const acilanLotlar = await yenidenAcilacakLotlar(db, olay.isEmriId, bitenLotlar);
  for (const b of belgeler) {
    const acik = yenidenAcilanSonuc(b.govde, simdi);
    if (acik === null || (paketinLotu(b.kimlik) !== null && !acilanLotlar.includes(b.kimlik))) continue;
    if (paketParcasi(b.kimlik)?.no != null && paketinLotu(b.kimlik) === null) {
      const parca = await parcalar.bilgi(b.kimlik);
      if (parca !== null && await sorgular.parcaSaglami(db, b.kimlik, null) >= parca.adet) continue;
    }
    await sorgular.belgeYaz(db, 'results', b.kimlik, acik, yeniSurum(b.surum, simdi), olay.kisiId);
    await sorgular.iletiEkle(db, SUNUCU_KAYNAGI, { type: '$db', store: 'results', id: b.kimlik });
    const satir = { cid: `geri-al-${b.kimlik}-${simdi}`, at: simdi, orderNo: acik['no'] ?? null, pkgId: b.kimlik, state: 'paused', reason: GERI_ALMA_NEDENI, planned: null };
    const sutunlar = kayitSutunlari(satir, simdi);
    if (sutunlar !== null) await sorgular.kayitEkle(db, 'events', sutunlar, satir, olay.kisiId, { istasyonId: null, isMerkeziId: null });
  }
}

// 4870: sayılmış parça hatalıya ayrılınca sağlam CORE'da düştü; terminalin sayım defteri ve sonuç belgesi de düşer. Satır CORE'a yansımaz:
// düşme zaten yazıldı. Terminalde sayılmamış adet (elle giriş) defterden düşülmez.
export async function sayilmisAyrildiSayimdanDus(
  db: Db, olay: { isEmriId: number; uretimEmriId: number; payNo: number | null; adet: number; hataliKaydiId: number; kisiId: number },
): Promise<void> {
  const simdi = Date.now();
  const adimPaketi = olay.payNo === null ? isEmriPaketKimligi(olay.isEmriId) : parcaPaketKimligi(olay.isEmriId, olay.payNo);
  const emirPaketi = emirPaketKimligi(olay.uretimEmriId);
  const belgeler = await sorgular.paketSonuclariKilitle(db, [adimPaketi, emirPaketi]);
  // İş terminalde emir paketiyle yürüyorsa sayımı da onundur.
  const adimSayilani = await sorgular.parcaSaglami(db, adimPaketi, null);
  const emirSayilani = adimSayilani > 0 ? 0 : await sorgular.parcaSaglami(db, emirPaketi, null);
  const paketId = adimSayilani > 0 ? adimPaketi : emirSayilani > 0 ? emirPaketi
    : [adimPaketi, emirPaketi].find((p) => belgeler.some((b) => b.kimlik === p)) ?? adimPaketi;
  const adet = Math.min(olay.adet, Math.max(adimSayilani, emirSayilani));
  const son = adet > 0 ? await sorgular.sonSaglamKaydi(db, paketId) : null;
  if (son !== null) {
    const { machine = null, wc = null, mc = null, orderNo = null } = son.govde;
    const satir = { cid: `hatali-${String(olay.hataliKaydiId)}`, at: simdi, machine, wc, mc, orderNo, pkgId: paketId, kind: 'good', delta: -adet, cycleMs: null, hataliKaydiId: olay.hataliKaydiId };
    const sutunlar = kayitSutunlari(satir, simdi);
    if (sutunlar !== null) await sorgular.kayitEkle(db, 'counts', sutunlar, satir, olay.kisiId, { istasyonId: son.istasyonId, isMerkeziId: son.isMerkeziId });
    await sorgular.iletiEkle(db, SUNUCU_KAYNAGI, { type: '$log', kind: 'counts', ...(typeof machine === 'string' ? { machines: [machine] } : {}) });
  }
  const b = belgeler.find((x) => x.kimlik === paketId);
  const dusen = b === undefined ? null : sayimiDusenSonuc(b.govde, olay.adet);
  if (b === undefined || dusen === null) return;
  await sorgular.belgeYaz(db, 'results', b.kimlik, dusen, yeniSurum(b.surum, simdi), olay.kisiId);
  await sorgular.iletiEkle(db, SUNUCU_KAYNAGI, { type: '$db', store: 'results', id: b.kimlik });
}

// AR-15: arıza açılınca makine TMI'de arızalı, kapanınca çalışır olur (istasyonlar makine durumu; plan, Saat ve başlatma denetimi oradan okur).
// Durumu istasyonların kendi yetkisiyle yazar (`istasyonlar.makine-durumu`): yetkisi olmayan kişinin arıza kaydı yine yazılır, makine durumu
// değişmez (borç: UYUM-BORCU "Arıza yansıması"). Yetki denetimi disari.ts'te sorgudan öncedir; yakalanınca transaction bozulmaz.
async function arizayiMakineyeYansit(db: Db, kullanici: Kullanici, depo: ArkonDeposu, kimlik: string, govde: unknown, onceki: unknown): Promise<void> {
  const gecis = arizaMakineGecisi(depo, govde, onceki);
  if (gecis === null) return;
  const liste = await makineler(db, { pasiflerDahil: false });
  let makine = gecis.makine === null ? undefined : liste.find((m) => m.kod === gecis.makine);
  if (makine === undefined && gecis.makine === null && gecis.istasyon !== null) {
    const istasyon = (await istasyonlar(db, { pasiflerDahil: true })).find((i) => i.kod === gecis.istasyon);
    const tek = istasyon === undefined ? [] : liste.filter((m) => m.istasyonId === istasyon.id);
    if (tek.length === 1) makine = tek[0];
  }
  if (makine === undefined) return;
  const simdiki = (await makineDurumlari(db)).find((d) => d.makineId === makine.id);
  if (gecis.durum === 'ariza' && simdiki?.durum === 'ariza') return;
  if (gecis.durum === 'calisir') {
    if (simdiki?.durum !== 'ariza') return;
    const digerleri = (await sorgular.belgeler(db, 'maint')).filter((b) => b.kimlik !== kimlik && acikArizaMi(b.govde, makine.kod));
    if (digerleri.length > 0) return;
  }
  try {
    await makineDurumuYaz(db, kullanici, makine.id, { durum: gecis.durum, aciklama: gecis.durum === 'ariza' ? ARIZA_ACIKLAMASI(gecis.baslik) : null });
  } catch (hata) {
    if (!(hata instanceof UygulamaHatasi && hata.kod === 'YETKI_YOK')) throw hata;
  }
}

// Rotalı (malzeme kartlı) açık emrin şimdiki istasyon kodu; rotasız ya da açık olmayan emirde null: koruma uygulanmaz.
// Paketin makinesi emrin şimdiki istasyonu değilse ve emir rotalıysa (malzeme kartlı, açık) ret nedeni; rotasız emrin paketi taşınabilir.
// Rotalılık yalnız makine farklıyken okunur: emrin tam okuması her yansımada yapılmasın.
async function paketIstasyonDenetimi(db: Db, emirId: number, istasyonId: number, makine: unknown, onbellek?: OkumaOnbellegi): Promise<string | null> {
  const kod = (onbellek === undefined ? await istasyonGetir(db, istasyonId) : await onbellek.oku(`istasyon:${istasyonId}`, () => istasyonGetir(db, istasyonId)))?.kod;
  if (kod === undefined || makine === kod) return null;
  const emir = onbellek === undefined ? await acikEmir(db, emirId) : await acikEmirOku(db, onbellek, emirId);
  return emir === null || (emir.malzemeNo ?? null) === null ? null : paketIstasyonuReddi(makine, kod);
}

// Rotalı emrin paketinde makine TMI planından gelir: kayıtlı makinesi (kayıt yoksa taslağınki) kalır ya da emrin şimdiki istasyonu olur.
// Şimdiki istasyona taşıma serbesttir: emir sonraki adıma geçince paket o istasyonda yeniden kullanılabilir.
async function tmiMakinesiDegisti(db: Db, kimlik: string, yeni: unknown, onceki: unknown): Promise<boolean> {
  const emirId = paketEmri(kimlik);
  const makine = paketMakinesi(yeni);
  if (emirId === null || (onceki !== undefined && makine === paketMakinesi(onceki))) return false;
  const emir = await emirOzeti(db, emirId);
  if (emir === null || !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(emir.durum)) return false;
  return (await paketIstasyonDenetimi(db, emirId, emir.istasyonId, makine)) !== null;
}

// Stok bağını yalnız sunucu yazar: istemcinin gönderdiği `stokIstek` atılır.
function stokBaginiAt(depo: ArkonDeposu, govde: unknown): unknown {
  if (depo !== 'logi' || typeof govde !== 'object' || govde === null || !('stokIstek' in govde)) return govde;
  const { stokIstek: _atilan, ...gerisi } = govde as Record<string, unknown>;
  return gerisi;
}

async function stoktaIstekAc(db: Db, kullanici: Kullanici, kimlik: string, g: StokIstegiGirdisi): Promise<{ id: number; no: string }> {
  const istasyon = (await istasyonlar(db, { pasiflerDahil: false })).find((i) => i.kod === g.istasyonKodu);
  if (istasyon === undefined) throw dogrulama(ILETILER.stokIstasyonu, 'st');
  const { id, no } = await malzemeIstegiAc(db, kullanici, {
    malzemeId: g.malzemeId, miktar: g.miktar, istasyonId: istasyon.id, not: g.not, kaynakKimligi: stokIstegiKaynagi(kimlik),
    uretimEmriId: g.uretimEmriId ?? (g.isEmriId === null ? null : ((await isEmriOzeti(db, g.isEmriId))?.uretimEmriId ?? null)),
  });
  return { id, no };
}

// Teslim açılmazsa (stok atladı, istasyon bilinmiyor ya da paket iş emrine bağlı değil) numune isteği yine yazılır: numune stok yüzünden durmaz.
// Stok iş emrini ister; üretim emri paketinde (tmi-ue) iş emri bilinmediği için teslim açılmaz.
// 564 1 b: emrin sonraki kalite adımı varsa numune o istasyona yolda gider (kalite "Teslim al" ile alır) ve istek o istasyonla işaretlenir.
// 608 b: kalite adımı yoksa tek aktif kalite istasyonuna; o da yoksa ya da birden çoksa stok "Kalite numune" kutusuna.
async function numuneyiTeslimEt(db: Db, kullanici: Kullanici, g: NumuneTeslimGirdisi): Promise<{ teslim: { id: number; no: string } | null; kaliteIstasyonu: string | null }> {
  const yok = { teslim: null, kaliteIstasyonu: null };
  if (g.isEmriId === null) return yok;
  const hepsi = await istasyonlar(db, { pasiflerDahil: false });
  const istasyon = hepsi.find((i) => i.kod === g.istasyonKodu);
  const uretimEmriId = (await isEmriOzeti(db, g.isEmriId))?.uretimEmriId ?? null;
  if (istasyon === undefined || uretimEmriId === null) return yok;
  const kaliteKodu = (await emrinKaliteIstasyonu(db, uretimEmriId, g.isEmriId, hepsi)) ?? tekKaliteIstasyonu(hepsi, istasyon.kod);
  const hedef = kaliteKodu === null ? undefined : hepsi.find((i) => i.kod === kaliteKodu);
  const sonuc = await numuneTeslimi(db, {
    uretimEmriId, isEmriId: g.isEmriId, istasyonId: istasyon.id, kisiId: kullanici.id, adet: g.miktar, kaynakKimligi: g.kaynakKimligi,
    ...(hedef === undefined ? {} : { hedefIstasyonId: hedef.id }),
  });
  return { teslim: 'teslim' in sonuc ? sonuc.teslim : null, kaliteIstasyonu: kaliteKodu };
}
async function emrinKaliteIstasyonu(db: Db, uretimEmriId: number, isEmriId: number, hepsi: readonly { id: number; kod: string; tip: string }[]): Promise<string | null> {
  const emir = await adimliEmirAyrintisi(db, uretimEmriId).catch(() => null);
  if (emir === null) return null;
  const tipler = new Map(hepsi.map((i) => [i.id, i]));
  return kaliteIstasyonuSec(emir.isEmirleri.map((a) => {
    const ist = a.istasyon === null ? undefined : tipler.get(a.istasyon.id);
    return { id: a.id, sira: a.sira, istasyonKodu: ist?.kod ?? null, istasyonTipi: ist?.tip ?? null };
  }), isEmriId);
}

// 564 6 a, 600 a: kalite istasyonunun lot kararı Kalite Merkezi'nin lot kaydıdır (lotKarariYaz; kararı AQL planı ve bulunan sayılar verir,
// terminalin Kabul/Red'i onunla tutmazsa yazım durur). Ret, emrin istasyondaki parçasını stokta redde geçirir (stok.istasyonLotKarari).
// Lot büyüklüğü paketin hedefidir (TMI alanı); kayıt anahtarı paket ve terminalin karar anıdır, yeniden gönderim ikinci kayıt açmaz.
// Emir, sonuç belgesinden ve Kalite Merkezi'nden önce kilitlenir: sayım ve hatalı parça kararı da önce emri kilitler.
async function lotunEmriniKilitle(db: Db, kimlik: string, govde: unknown): Promise<void> {
  const isEmriId = paketIsEmri(kimlik);
  // Belge kilitsiz okunur: yalnız yeni karar emri kilitler, kararı taşıyan her sonuç yazımı değil.
  if (isEmriId === null || lotKarariGirdisi(govde, (await sorgular.belge(db, 'results', kimlik))?.govde) === null) return;
  const emirId = (await isEmriOzeti(db, isEmriId))?.uretimEmriId;
  if (emirId !== undefined) await emriUstleriyleKilitle(db, emirId);
}
async function lotKarariniYaz(db: Db, kullanici: Kullanici, rol: ArkonRolu, kimlik: string, govde: unknown, onceki: unknown): Promise<unknown> {
  const girdi = lotKarariGirdisi(govde, onceki);
  if (girdi === null) return lotKarariKoru(govde, onceki);
  if (girdi === 'lotKarariVar') throw yetkiYok(ILETILER.lotKarariVar);
  if (girdi === 'lotKarariGecersiz') throw dogrulama(ILETILER.lotKarariGecersiz, 'lotKarari');
  if (!KALITE_KARARI_ROLLERI.includes(rol)) throw yetkiYok(ILETILER.kaliteKarari);
  const belge = await lotBelgesi(db, kimlik);
  const lot = lotPaketi(belge?.govde);
  const isEmriId = paketIsEmri(kimlik);
  const emirId = paketEmri(kimlik) ?? (isEmriId === null ? null : (await isEmriOzeti(db, isEmriId))?.uretimEmriId ?? null);
  const istasyon = lot === null ? undefined : (await istasyonlar(db, { pasiflerDahil: false })).find((i) => i.kod === lot.istasyonKodu);
  if (lot === null || emirId === null || istasyon === undefined || istasyon.tip !== 'kalite') throw dogrulama(ILETILER.lotPaketi, 'lotKarari');
  const { yeniden } = girdi;
  // Bölünmüş işin parçaları aynı adımın ayrı lotlarıdır: sayılan adımdan değil lotun kendi paketinden okunur (4823).
  const payNo = paketParcasi(kimlik)?.no ?? null;
  const lottaki = () => lottakiAdet(db, kimlik, belge, isEmriId, payNo, lot.N);
  // Numune planı terminalin ve emir sayfasının gösterdiği bugünkü adedindir; yayından sonra emrin adedi değişmiş olabilir.
  const N = belge === null || isEmriId === null ? lot.N : await bugunkuHedef(db, kimlik, belge, lot.N);
  const redler = [...oncekiLotKararlari(onceki), alanOku(onceki, 'lotKarari')].map((k) => alanOku(alanOku(k, 'kayit'), 'no')).filter((no) => typeof no === 'string');
  const kontrolLotu = isEmriId === null || !kontrolLotuNumarasiMi(payNo) ? null : await kontrolLotuKararaHazir(db, { emirId, isEmriId, no: payNo, istasyonId: istasyon.id, redler, kisiId: kullanici.id });
  // Karar paketin yeniden sunum alanını değiştirir; terminal paketi yeniden okur.
  await sorgular.iletiEkle(db, SUNUCU_KAYNAGI, paketKayitIletisi(kimlik, [istasyon.kod]));
  const kayit = await lotKarariYaz(db, kullanici, {
    kaynak: 'arkon', kaynakAnahtari: `${kimlik}:${girdi.anahtar}`, uretimEmriId: emirId, parcaNo: lot.parcaNo, parcaAdi: lot.parcaAdi, N,
    ayar: null, bulunan: girdi.bulunan, not: yeniden === undefined ? girdi.not : yenidenSunumNotu(girdi.not, yeniden), ...(lot.op === null ? {} : { op: { ...lot.op, ...(isEmriId === null ? {} : { isEmriId }) } }),
    ...(yeniden === undefined ? {} : { yenidenSunum: true }), ...(kontrolLotu === null ? {} : { emirLotu: kontrolLotu }),
  }, yeniden === undefined ? undefined : async () => {
    // Kişinin baktığı numune o adedin planındandır: araya hatalı ayrılırsa ya da sayım girerse karar yeni adede yazılmaz.
    await emriStoktanOnceKilitle(db, emirId);
    if (isEmriId !== null && (await isEmriOzeti(db, isEmriId))?.durum === 'tamam') throw cakisma(ILETILER.isEmriYok);
    if (yeniden.kabulden) {
      const { kalkacak, engel } = await yenidenKabulDurumu(db, { ...await lotunStogu(db, kimlik, emirId, isEmriId, istasyon.id, payNo, await lottaki()), redler, sunulan: yeniden.N });
      if (kalkacak === 0) throw engel === null ? yetkiYok(ILETILER.lotKarariVar) : cakisma(engel);
    }
    if ((await sunulanAdet(db, kimlik, emirId, isEmriId, payNo, await lottaki())) !== yeniden.N) throw cakisma(ILETILER.yenidenLotAdedi);
    return yeniden.N;
  });
  if (kayit.karar !== girdi.istenen) throw dogrulama(ILETILER.lotKarariTutmadi, 'lotKarari');
  // Kolun parçası üst işin bölmeden önceki reddiyle kırmızı olabilir (5625); başka işte ilk kabul stoğa dokunmaz.
  const kol = (await planlamaKollari(db, [emirId])).has(emirId);
  if (!kayit.yeni || (kayit.karar === 'Kabul' && yeniden === undefined && !kol)) return lotKarariDamgala(govde, kullanici.ad, { no: kayit.no, karar: kayit.karar }, onceki);
  const adet = await lottaki();
  const stok = { ...await lotunStogu(db, kimlik, emirId, isEmriId, istasyon.id, payNo, adet), kisiId: kullanici.id, lotNo: kayit.no };
  if (kayit.karar === 'Ret') {
    const redde = await istasyonLotKarari(db, { ...stok, karar: 'ret', redler, ...(kontrolLotu === null ? {} : { ayriLot: true }) });
    const duran = await sunulanAdet(db, kimlik, emirId, isEmriId, payNo, adet);
    // Yeniden sunulan lotun parçası önceki retle, kolunki üst işin reddiyle zaten reddedir.
    const onceden = kol && yeniden === undefined ? await yenidenKabulDurumu(db, { ...stok, redler: [kayit.no], sunulan: duran }) : KALKACAK_YOK;
    const eksik = yeniden !== undefined || onceden.engel !== null || onceden.kalkacak >= duran ? null : eksikRetUyarisi(redde, duran);
    const uyari = eksik !== null && await lotStoktaIzleniyorMu(db, stok) ? eksik : null;
    return lotKarariDamgala(govde, kullanici.ad, { no: kayit.no, karar: 'Ret', redde, adet: duran, ...(uyari === null ? {} : { uyari }) }, onceki);
  }
  const { serbest, uyari } = await yenidenSunulanLotuKabulEt(db, { ...stok, redler, ...(yeniden?.kabulden ? { kabulden: true, sunulan: yeniden.N } : {}) });
  if (yeniden === undefined && Number(serbest) === 0 && uyari === null) return lotKarariDamgala(govde, kullanici.ad, { no: kayit.no, karar: 'Kabul' }, onceki);
  return lotKarariDamgala(govde, kullanici.ad, { no: kayit.no, karar: 'Kabul', serbest, ...(uyari === null ? {} : { uyari }) }, onceki);
}
// 5682: parçası gelmemiş lota karar yazılmaz; lotlar karardan önce sabitlenir.
async function kontrolLotuKararaHazir(db: Db, g: { emirId: number; isEmriId: number; no: number; istasyonId: number; redler: readonly string[]; kisiId: number }): Promise<{ isEmriId: number; no: number; sayi: number; sira: number }> {
  await emriStoktanOnceKilitle(db, g.emirId);
  await kontrolLotlariniSabitle(db, g.isEmriId, g.kisiId);
  const lotlar = (await kontrolLotlari(db, [g.isEmriId])).get(g.isEmriId)?.lotlar ?? [], lot = lotlar.find((l) => l.no === g.no);
  if (lot === undefined) throw cakisma(KONTROL_LOTU_ILETILERI.lotKapandi);
  const gelmeyen = (await lotlarinGelmeyeni(db, lotlar, new Map([[g.no, g.redler]]), { uretimEmriId: g.emirId, isEmriId: g.isEmriId, istasyonId: g.istasyonId })).get(g.no) ?? 0;
  if (gelmeyen > 0) throw cakisma(lotParcasiGelmediIletisi(gelmeyen));
  return { isEmriId: g.isEmriId, no: g.no, sayi: lotlar.length, sira: lot.sira };
}
const KALKACAK_YOK = { kalkacak: 0, engel: null } as const;
const lotunStogu = async (db: Db, kimlik: string, uretimEmriId: number, isEmriId: number | null, istasyonId: number, payNo: number | null, adet: number) => ({
  uretimEmriId, isEmriId, istasyonId, adet: String(adet), ...(payNo !== null ? { sayilan: await sorgular.paketSayilani(db, kimlik) } : {}),
});
// 4823: reddedilen adet, lotta bugün duran parçadır. Kayıtlı paketin hedefi yayının anındaki adettir; hatalı ayrılınca düşen adet terminalin
// gösterdiği hedeften, bölünmüş işte payın kola ayrılanından okunur.
async function lottakiAdet(db: Db, kimlik: string, belge: { surum: number; govde: unknown } | null, isEmriId: number | null, payNo: number | null, N: number): Promise<number> {
  if (belge === null || isEmriId === null) return N;
  const bugun = await bugunkuHedef(db, kimlik, belge, N);
  return payNo === null ? bugun : Math.max(0, bugun - await payinKolaAyrilani(db, isEmriId, payNo));
}
const bugunkuHedef = async (db: Db, kimlik: string, belge: { surum: number; govde: unknown }, N: number): Promise<number> =>
  lotPaketi((await tmiyleOku(db, { kimlik, surum: belge.surum, govde: belge.govde }, await isEmriTaslagi(db, kimlik))).govde)?.N ?? N;

// İstek formunun malzeme seçicisi: stoklanan, aktif kartlar (hizmet stoklanmaz).
export async function malzemeler(db: Db, kullanici: Kullanici, metin: string | null) {
  await rolGerekli(db, kullanici);
  const { satirlar } = await malzemeAra(db, { metin, turler: STOKLANAN_TURLER, yalnizAktif: true, sayfa: 1, sayfaBoyu: 20 });
  return satirlar.map((m) => ({ id: m.id, kod: m.kod, ad: m.ad, birim: m.birim }));
}
const STOKLANAN_TURLER = ['hammadde', 'yarimamul', 'mamul', 'sarf', 'demirbas'] as const;

// Değişiklik günlüğü (Arkon'un `audit` kaydı) sunucuda, yazan kişinin oturumuyla ve sunucu saatiyle üretilir.
async function gunlugeYaz(db: Db, kullanici: Kullanici, kaynak: string, satirlar: readonly GunlukSatiri[]): Promise<void> {
  for (const satir of satirlar) await gunlukSatiriYaz(db, kullanici, satir);
  if (satirlar.length > 0) await sorgular.iletiEkle(db, kaynak, { type: '$log', kind: 'audit' });
}

async function gunlukSatiriYaz(db: Db, kullanici: Kullanici, satir: GunlukSatiri): Promise<void> {
  const simdi = Date.now();
  const cid = randomUUID();
  const govde = { cid, at: simdi, userId: String(kullanici.id), userName: kullanici.ad, machine: null, ...satir };
  const sutunlar = { cid, zaman: new Date(simdi), makine: null, isMerkezi: null, emirNo: null, paketId: null, maddeId: null };
  await sorgular.kayitEkle(db, 'audit', sutunlar, govde, kullanici.id, { istasyonId: null, isMerkeziId: null });
}

async function arizayiAcanaBagla(db: Db, depo: ArkonDeposu, onceki: unknown, govde: unknown): Promise<unknown> {
  const cagri = arizaCagrisi(depo, govde, onceki);
  if (cagri === null || typeof govde !== 'object' || govde === null) return govde;
  const acan = await sorgular.cagriAcan(db, cagri);
  const ad = acan === null ? undefined : (await kisiAdlari(db, [acan])).get(acan);
  return ad === undefined ? govde : { ...govde, openedBy: ad };
}

export async function belgeSil(
  db: Db, kullanici: Kullanici, depo: ArkonDeposu, kimlik: string, g: { kaynak: string; taban?: number | undefined },
): Promise<void> {
  yazabilirMi(depo, kimlik, await rolGerekli(db, kullanici), 'sil');
  if (depo === 'downs') return durusBelgesiSil(db, kullanici, kimlik, g);
  const mevcut = await sorgular.surumKilitle(db, depo, kimlik);
  await kapsaminda(db, kullanici, depo, kimlik, undefined);
  if (g.taban === undefined) throw dogrulama(ILETILER.silmeSurumu, 'taban');
  const onceki = mevcut === null ? null : await sorgular.belge(db, depo, kimlik);
  const isEmriId = depo === 'pkgs' ? paketIsEmri(kimlik) : null;
  const tmiKaynagi = isEmriId === null || onceki === null ? null : await isEmriTaslagi(db, kimlik);
  const okunan = onceki === null || isEmriId === null ? onceki : await tmiyleOku(db, { kimlik, surum: onceki.surum, govde: onceki.govde }, tmiKaynagi);
  if (silmeCakisiyorMu(mevcut, tabanCoz(g.taban, onceki, okunan?.govde) ?? g.taban)) throw eskiSurum();
  if (depo === 'logi' && stokaBagliMi(onceki?.govde)) throw yetkiYok(ILETILER.stokIstegi);
  await sorgular.belgeSil(db, depo, kimlik);
  await sorgular.iletiEkle(db, g.kaynak, depo === 'pkgs' ? paketKayitIletisi(kimlik, [paketMakinesi(onceki?.govde)], true) : { type: '$db', store: depo, id: kimlik, del: true });
  if (mevcut !== null) await gunlugeYaz(db, kullanici, g.kaynak, gunlukSatirlari(depo, kimlik, onceki?.govde, undefined, true, true));
}

// Planlı duruş (kart #519): `downs` deposu Vardiya'nın planlı duruş kayıtlarıdır (kurallar.ts `durustenBelgeye`). Sürüm belgenin içeriğindendir;
// Arkon'un tabanı Vardiya kaydı kilitlendikten sonra denetlenir. Yazma ve silme Vardiya'nın yetkisi (`vardiya.durus-yaz`), kapsamı ve
// kurallarıyla yapılır; Arkon rolü ve belge kapsamı ayrıca aranır.
async function durusKodlari(db: Db) {
  const merkezler = await isMerkezleri(db, { pasiflerDahil: true });
  const istasyonListesi = await istasyonlar(db, { pasiflerDahil: true });
  const nedenler = await durusNedenleriniListele(db, { yalnizAktif: false });
  const kodlar: DurusKodlari = {
    merkez: new Map(merkezler.map((m) => [m.id, m.kod])), istasyon: new Map(istasyonListesi.map((i) => [i.id, i.kod])),
    neden: new Map(nedenler.map((n) => [n.id, n.kod])),
  };
  const kimlikler: DurusKimlikleri = {
    merkez: new Map(merkezler.map((m) => [m.kod, m.id])), istasyon: new Map(istasyonListesi.map((i) => [i.kod, i.id])),
    neden: new Map(nedenler.map((n) => [n.kod, n.id])),
  };
  return { kodlar, kimlikler };
}

const durusBelgesi = (d: PlanliDurusKaydi, kodlar: DurusKodlari) => {
  const govde = durustenBelgeye(d, kodlar);
  return { kimlik: durusBelgeKimligi(d), surum: icerikSurumu(govde), govde };
};

async function durusBelgeleri(db: Db) {
  const { kodlar } = await durusKodlari(db);
  return (await planliDuruslarinHepsi(db)).map((d) => durusBelgesi(d, kodlar));
}

function durusHedefi(kimlik: string, kodlar: DurusKodlari, cakisiyor: (mevcut: number | null) => boolean) {
  const onceki: { belge: ReturnType<typeof durusBelgesi> | null } = { belge: null };
  const hedef: ArkonDurusHedefi = {
    id: durusBelgeKimligindenId(kimlik), kaynakKimligi: kimlik,
    guncelMi: (k) => {
      onceki.belge = k === null ? null : durusBelgesi(k, kodlar);
      return !cakisiyor(onceki.belge?.surum ?? null);
    },
  };
  return { hedef, onceki };
}

async function durusBelgesiYaz(
  db: Db, kullanici: Kullanici, kimlik: string, g: { taban: number | null; govde: unknown; kaynak: string },
): Promise<BelgeYazCevabi> {
  await kapsaminda(db, kullanici, 'downs', kimlik, g.govde);
  const { kodlar, kimlikler } = await durusKodlari(db);
  // Kilitten önce okunan aktiflik araya giren yazımla eskirse kaydın sürümü de değişir ve yazım çakışma alır (`guncelMi`).
  const mevcut = (await planliDuruslarinHepsi(db)).find((d) => durusBelgeKimligi(d) === kimlik);
  const cevrim = belgedenDurusa(g.govde, kimlikler, mevcut?.aktif ?? null);
  if ('hata' in cevrim) throw dogrulama(cevrim.hata.ileti, cevrim.hata.alan);
  const { hedef, onceki } = durusHedefi(kimlik, kodlar, (mevcut) => yazimCakisiyorMu(mevcut, g.taban));
  const sonuc = await planliDurusYaz(db, kullanici, hedef, cevrim.girdi);
  if (sonuc.sonuc === 'cakisma' || sonuc.kayit === null) {
    if (onceki.belge === null) throw eskiSurum();
    return { sonuc: 'cakisma', guncel: { surum: onceki.belge.surum, govde: onceki.belge.govde } };
  }
  const yeni = durusBelgesi(sonuc.kayit, kodlar);
  await sorgular.iletiEkle(db, g.kaynak, { type: '$db', store: 'downs', id: kimlik });
  await gunlugeYaz(db, kullanici, g.kaynak, gunlukSatirlari('downs', kimlik, onceki.belge?.govde, yeni.govde, onceki.belge !== null, false));
  return { sonuc: 'yazildi', surum: yeni.surum };
}

async function durusBelgesiSil(db: Db, kullanici: Kullanici, kimlik: string, g: { kaynak: string; taban?: number | undefined }): Promise<void> {
  await kapsaminda(db, kullanici, 'downs', kimlik, undefined);
  const taban = g.taban;
  if (taban === undefined) throw dogrulama(ILETILER.silmeSurumu, 'taban');
  const { kodlar } = await durusKodlari(db);
  const { hedef, onceki } = durusHedefi(kimlik, kodlar, (mevcut) => silmeCakisiyorMu(mevcut, taban));
  const sonuc = await planliDurusSilArkon(db, kullanici, hedef);
  if (sonuc.sonuc === 'cakisma') throw eskiSurum();
  await sorgular.iletiEkle(db, g.kaynak, { type: '$db', store: 'downs', id: kimlik, del: true });
  if (onceki.belge !== null) await gunlugeYaz(db, kullanici, g.kaynak, gunlukSatirlari('downs', kimlik, onceki.belge.govde, undefined, true, true));
}

// Yeni yazılan üretim kaydı (olay, sayım) TMI üretim emri komutuna yansır (ADR 0006: üst modül alttakini çağırır). Arkon kaydı HER ZAMAN yazılır
// ve TMI'nin hatası onu geri alamaz: kayıt ve `bekliyor` yansıma satırı aynı işlemde yazılır, ardından bekleyenler işlenir. Her TMI komutu kayıt
// noktasında koşar; kural reddi (durum, yetki, kapsam, kısıt) "reddedildi" nedeniyle saklanır, geçici hata (süre aşımı, kilitlenme, beklenmeyen)
// satırı `bekliyor` bırakır (deneme sayısı ve son hata saklanır, aralık denemeyle uzar, kayıp olmaz). Sıra korunur: emrin öndeki bekleyeni sonuçlanmadan
// ardındaki işlenmez; emir başına kilit iki işleyicinin aynı satırı iki kez yazmasını önler. Yeniden deneme her kayıt isteğinde (o isteğin emirleri ve en eski
// bekleyen emirler) ve arka plan işinde (`isler.ts`) yapılır. TMI komutu ve satırın sonucu aynı işlemdedir: sonuç yazılamazsa komut da geri alınır, iz
// bırakmayan yazım olmaz. Komutu yapan kişi kayıt anındaki oturum kişisidir; yeniden denemede güncel yetkileriyle çözülür (pasif ya da yetkisiz ise
// "reddedildi: yetki"). Yinelenen kayıt (ON CONFLICT) buraya gelmez.
const NEDEN_SINIRI = 300;
const SUPURME_EMIR_SAYISI = 10;

// Kullanıcıya o istekte söylenecek ekler: yazılan komutun uyarısı (katılımda başkası çalışıyor) ve makine dolu retinde devralma ayrıntısı.
// Satıra yazılmaz (yazıldı satırı nedensiz olmalıdır, kısıt); yalnız istekte bekleyen kullanıcıya dönen cevaba girer.
// bitenEmirId: uyarı biten işin özetinde durur (sonucu beklenen parçası olan son adım).
interface YansimaEki { uyari?: string | null; bitenEmirId?: number; makineDolu?: MakineDoluRedAyrintisi; calismaDevral?: CalismaDevralRedAyrintisi; kuralGecisi?: KuralGecisiRedAyrintisi }
type EkToplayici = Map<string, YansimaEki>;
type YansimaSonucu =
  | ({ sonuc: 'yazildi' | 'reddedildi' | 'eslenemedi'; neden: string | null } & YansimaEki)
  | { sonuc: 'ertelendi'; neden: null }
  | null;

// İstek içi okuma önbelleği: aynı istekte aynı emir, kişi ya da istasyon için ikinci okuma yapılmaz. Yalnız başarılı okuma saklanır
// (fırlayan okuma her seferinde yeniden denenir). İki ömür vardır:
// - kalıcı anahtarlar (belge, kişi, istasyon, tanım listeleri) istek boyunca değişmez;
// - `durum:` anahtarları TMI emir durumunu okur ve emri değiştirebilecek bir komuttan sonra, ya da yazma evresinden okuma evresine
//   geçerken temizlenir (`durumuTemizle`). Sağlam ve hurda sayımı emir durumunu değiştirmez, bu yüzden arka arkaya sayımlar okumayı paylaşır.
const DURUM_ONEKI = 'durum:';
interface OkumaOnbellegi {
  bul<T>(anahtar: string): { deger: T } | undefined;
  koy<T>(anahtar: string, deger: T): void;
  oku<T>(anahtar: string, oku: () => Promise<T>): Promise<T>;
  durumuTemizle(): void;
}
function okumaOnbellegiKur(): OkumaOnbellegi {
  const harita = new Map<string, unknown>();
  const onbellek: OkumaOnbellegi = {
    bul: <T>(anahtar: string) => (harita.has(anahtar) ? { deger: harita.get(anahtar) as T } : undefined),
    koy: (anahtar, deger) => { harita.set(anahtar, deger); },
    oku: async <T>(anahtar: string, oku: () => Promise<T>) => {
      const kayitli = onbellek.bul<T>(anahtar);
      if (kayitli !== undefined) return kayitli.deger;
      const deger = await oku();
      harita.set(anahtar, deger);
      return deger;
    },
    durumuTemizle: () => { for (const anahtar of [...harita.keys()]) if (anahtar.startsWith(DURUM_ONEKI)) harita.delete(anahtar); },
  };
  return onbellek;
}

// Sayım komutları emrin durumunu, istasyonunu ve sıradaki iş emrini değiştirmez; başka her komut değiştirebilir.
const DURUMU_DEGISTIRMEYEN_KOMUTLAR: ReadonlySet<string> = new Set(['saglam', 'hurda']);
const emirOzetiAnahtari = (emirId: number): string => `${DURUM_ONEKI}emirOzeti:${emirId}`;
const emirOzetiOku = (db: Db, onbellek: OkumaOnbellegi, emirId: number) => onbellek.oku(emirOzetiAnahtari(emirId), () => emirOzeti(db, emirId));
const acikEmirOku = (db: Db, onbellek: OkumaOnbellegi, emirId: number) => onbellek.oku(`${DURUM_ONEKI}acikEmir:${emirId}`, () => acikEmir(db, emirId));
const uretimEmriOzetiOku = (db: Db, onbellek: OkumaOnbellegi, emirId: number) => onbellek.oku(`${DURUM_ONEKI}uretimEmriOzeti:${emirId}`, () => uretimEmriOzeti(db, emirId));
const isEmriOzetiOku = (db: Db, onbellek: OkumaOnbellegi, isEmriId: number) => onbellek.oku(`${DURUM_ONEKI}isEmriOzeti:${isEmriId}`, () => isEmriOzeti(db, isEmriId));

// 1476-E: iş emirlerinin rota adımı tek turda; düğüm ve patlatma yalnız çok katmanlı emrin iş emirleri için okunur (rotaAnahtari).
async function rotaAnahtarlari(
  db: Db, isEmirleri: readonly { id: number; malzemeNo: number; opNo: number; kaynakRotaRevizyonId?: number | null | undefined }[],
): Promise<Map<number, RotaAnahtari>> {
  const dugumler = await isEmriDugumleri(db, isEmirleri.map((i) => i.id));
  const patlatmalar = await patlatmaDugumleri(db, [...dugumler.values()].flatMap((d) => (d.patlatmaId === null ? [] : [d.patlatmaId])));
  const anahtarlar = new Map(isEmirleri.map((i) => [i.id, rotaAnahtari(i, dugumler.get(i.id), patlatmalar)]));
  // 3250 b: açık emir numarasını korur, revizyon yeniden dizilmiş olabilir. Anahtarın OP'si iş emrinin operasyonunun o revizyondaki
  // numarasıdır (ilk parça seçimi, etkin süre bu numarayla okunur); kimliksiz ya da revizyonda bulunmayan adımda emirdeki numara kalır.
  const kimlikler = await isEmriOperasyonKimlikleri(db, isEmirleri.map((i) => i.id));
  const kimlikli = [...anahtarlar].flatMap(([id, a]) => { const k = kimlikler.get(id) ?? null; return k === null || a.revizyonId === null ? [] : [{ id, a, k, revizyonId: a.revizyonId }]; });
  const revizyonNumaralari = new Map([...await revizyonlarinOperasyonKimlikleri(db, kimlikli.map((x) => x.revizyonId))]
    .map(([revizyonId, nolar]) => [revizyonId, new Map([...nolar].map(([no, op]) => [op, no]))]));
  for (const { id, a, k, revizyonId } of kimlikli) {
    const no = revizyonNumaralari.get(revizyonId)?.get(k);
    if (no !== undefined) anahtarlar.set(id, { ...a, opNo: no });
  }
  return anahtarlar;
}

const ilkParcaSecimiOku = (secimler: ReadonlyMap<string, IlkParcaSecimi>, rota: RotaAnahtari): IlkParcaSecimi | undefined =>
  rota.revizyonId === null ? undefined : secimler.get(`${rota.revizyonId}:${rota.opNo}`);

// 3689-2: ilk parça onayının tek kaynağı Kalite Merkezi numune planıdır. Kapılı ilk parça açar, kuralsız plan kapatır; plan yoksa ya da kapılı
// ilk parça taşımıyorsa geçiş kuralıyla emrin kaynak revizyonundaki aynı OP'li adımın seçimi (744 a) geçerlidir; rotasız emirde ve rotada
// bulunmayan adımda (ek adım) ilk parça istenmez. Onaylı revizyon değişmediği için seçimler revizyon başına bir kez okunur.
async function adimIlkParcaSecimi(db: Db, onbellek: OkumaOnbellegi, isEmriId: number): Promise<IlkParcaSecimi> {
  const adim = await isEmriOzetiOku(db, onbellek, isEmriId);
  const emir = adim === null ? null : await uretimEmriOzetiOku(db, onbellek, adim.uretimEmriId);
  if (adim === null || emir?.malzemeNo == null) return 'yok';
  const malzemeNo = emir.malzemeNo;
  const plan = (await onbellek.oku(`kmIlkParca:${isEmriId}`, () => isEmriIlkParcaPlanlari(db, [{ isEmriId, malzemeNo, opNo: adim.opNo }]))).get(isEmriId);
  // R1 geçiş: kapılı ilk parça taşımayan planda (`ilkParca` null) karar rotadaki seçime düşer.
  if ((plan !== undefined && plan.ilkParca !== null) || emir.kaynakRotaRevizyonId == null) return ilkParcaSecimiCoz(plan, undefined);
  const rota = (await rotaAnahtarlari(db, [{ id: isEmriId, malzemeNo, opNo: adim.opNo, kaynakRotaRevizyonId: emir.kaynakRotaRevizyonId }])).get(isEmriId);
  const revizyonId = rota?.revizyonId ?? null;
  if (rota === undefined || revizyonId === null) return 'yok';
  const secimler = await onbellek.oku(`ilkParcaSecimleri:${revizyonId}`, () => adimIlkParcaSecimleri(db, [revizyonId]));
  return ilkParcaSecimiCoz(plan, secimler.get(`${revizyonId}:${rota.opNo}`));
}

// Aynı kural, birçok iş emri için tek turda (üretim panosu, 4714): ilk parça onayı isteyen iş emirleri.
export async function ilkParcaIsteyenler(
  db: Db, isler: readonly { id: number; malzemeNo: number; opNo: number; kaynakRotaRevizyonId: number | null; istasyonTipi: Parameters<typeof ilkParcaGereksinimi>[1] }[],
): Promise<Set<number>> {
  const anahtarlar = await rotaAnahtarlari(db, isler);
  const planlar = await isEmriIlkParcaPlanlari(db, isler.map((i) => ({ isEmriId: i.id, malzemeNo: i.malzemeNo, opNo: i.opNo })));
  const secimler = await adimIlkParcaSecimleri(db, [...new Set([...anahtarlar.values()].flatMap((a) => (a.revizyonId === null ? [] : [a.revizyonId])))]);
  return new Set(isler.filter((i) => {
    const rota = anahtarlar.get(i.id);
    return ilkParcaGereksinimi(ilkParcaSecimiCoz(planlar.get(i.id), rota === undefined ? undefined : ilkParcaSecimiOku(secimler, rota)), i.istasyonTipi) === 'gerekli';
  }).map((i) => i.id));
}
async function adimIlkParcaGereksinimi(db: Db, onbellek: OkumaOnbellegi, isEmriId: number, istasyonId: number | null) {
  const istasyon = istasyonId === null ? null : await onbellek.oku(`istasyon:${istasyonId}`, () => istasyonGetir(db, istasyonId));
  return ilkParcaGereksinimi(await adimIlkParcaSecimi(db, onbellek, isEmriId), istasyon?.tip ?? null);
}
// 4248 E1: Üretim akışındaki elle giriş sağlamı terminaldeki kuralla sayar (kablolama.ts); okuma kendi önbelleğiyle, tek adım.
export const adimIlkParcaIstegi = (db: Db, isEmriId: number, istasyonId: number | null): Promise<'gerekli' | 'gerekmez'> =>
  adimIlkParcaGereksinimi(db, okumaOnbellegiKur(), isEmriId, istasyonId);
const paketBelgesiOku = (db: Db, onbellek: OkumaOnbellegi, kimlik: string) => onbellek.oku(`belge:pkgs:${kimlik}`, () => sorgular.belge(db, 'pkgs', kimlik));

// Makine kodları TMI makine kimliğine çevrilir; istasyona ait olup olmadığını ve çalışırlığını TMI başlatırken denetler.
async function makineKodlariniCoz(db: Db, kodlar: readonly string[], onbellek: OkumaOnbellegi): Promise<{ idler: number[] } | { neden: string }> {
  if (kodlar.length === 0) return { idler: [] };
  const harita = new Map((await onbellek.oku('aktifMakineler', () => aktifMakineler(db))).map((m) => [m.kod, m.id]));
  const idler: number[] = [];
  for (const kod of kodlar) {
    const id = harita.get(kod);
    if (id === undefined) return { neden: `Makine CORE'da yok ya da pasif: ${kod}.` };
    idler.push(id);
  }
  return { idler };
}

// Kişinin bu işteki son katılımı ve şu an çalışan öteki kişiler (uretim-emirleri katılım okuması). İş emri paketinde katılım ve çalışma
// hâli adım başınadır (639, 648 a): aynı emrin öteki adımındaki kişi bu adımda çalışıyor sayılmaz.
async function katilimDurumu(db: Db, kisiId: number, emirId: number, onbellek?: OkumaOnbellegi, isEmriId: number | null = null): Promise<KatilimDurumu> {
  const son = new Map<number, Katilim>();
  const katilim = onbellek === undefined ? await katilimlar(db, emirId) : await onbellek.oku(`${DURUM_ONEKI}katilimlar:${emirId}`, () => katilimlar(db, emirId));
  for (const k of katilim.katilimlar) if (isEmriId === null || k.isEmriId === isEmriId) son.set(k.kisi.id, k);
  const benim = son.get(kisiId);
  const acik = onbellek === undefined ? await acikEmir(db, emirId) : await acikEmirOku(db, onbellek, emirId);
  const adim = isEmriId === null ? undefined : acik?.acikAdimlar?.find((a) => a.isEmriId === isEmriId);
  return {
    benim: benim === undefined ? 'yok' : benim.cikis === null ? 'acik' : benim.kapanis === 'duraklat' ? 'duraklamis' : 'yok',
    digerleriAcik: [...son.values()].filter((k) => k.kisi.id !== kisiId && k.cikis === null).map((k) => k.kisi.ad),
    emirCalisiyor: (adim === undefined ? acik?.canli?.calisma : adim.calisma) === 'calisiyor',
  };
}

// Reddedilen durum kaydından sonra işin TMI'deki hâli (kişinin gözünden): ekran duraklamış, TMI çalışıyor kalmasın.
// Paralel adımda (639) hâl adımındır: emrin öteki adımı çalışırken duran ya da başlamamış adım çalışıyor görünmez.
async function tmidekiHal(db: Db, kisiId: number, emirId: number, isEmriId: number | null, payNo: number | null, onbellek: OkumaOnbellegi): Promise<ArkonDurumu | null> {
  const ozet = await emirOzetiOku(db, onbellek, emirId);
  if (ozet === null) return null;
  const adim = isEmriId === null ? null : await isEmriOzetiOku(db, onbellek, isEmriId);
  const durum = adimEmirDurumu(ozet.durum, adim?.durum ?? null);
  if (isEmriId !== null && kontrolLotuNumarasiMi(payNo)) {
    return lotunHali(await lotOlayi(db, isEmriId, payNo), await tmidekiHal(db, kisiId, emirId, isEmriId, null, onbellek));
  }
  if (durum !== 'basladi') return tmidekiDurum(durum, null, 'yok');
  if (payNo !== null && isEmriId !== null) return payinHali(await payBaglami(db, kisiId, emirId, isEmriId, payNo, onbellek));
  const calisma = emrinCalismasi(await acikEmirOku(db, onbellek, emirId), adim?.id ?? null);
  return tmidekiDurum(durum, calisma, calisma === 'calisiyor' ? (await katilimDurumu(db, kisiId, emirId, onbellek, adim?.id ?? null)).benim : 'yok');
}
const emrinCalismasi = (acik: Emir | null | undefined, isEmriId: number | null): string | null =>
  (isEmriId === null ? acik?.canli?.calisma : acik?.acikAdimlar?.find((a) => a.isEmriId === isEmriId)?.calisma) ?? null;

// 5438: bölünmüş işin payının bağlamı. Kayıt işlenirken okunur: emir kilidi altındaki hâl, kaydın yazıldığı andakinden yeni olabilir.
async function payBaglami(db: Db, kisiId: number, emirId: number, isEmriId: number, no: number, onbellek: OkumaOnbellegi): Promise<PayBaglami> {
  const { paylar, acik } = await payHalleri(db, isEmriId);
  const onek = `${isEmriPaketKimligi(isEmriId)}-p`;
  const paketler = paylar.length === 0 ? await sorgular.payPaketleri(db, onek) : [...new Set([...paylar.map((p) => p.no), no])].map((n) => `${onek}${String(n)}`);
  const kayitlar: PayKaydi[] = [];
  for (const k of await sorgular.payKayitlari(db, paketler)) {
    const payNo = paketParcasi(k.paketId)?.no ?? null;
    if (payNo === null) continue;
    // Kişiye verilen payda terminal öteki payın makinesini yollayabilir; yalnız seçilen makine sayılır.
    const kisiPayi = paylar.some((p) => p.no === payNo && p.makineId === null);
    const kod = k.secilen ?? (kisiPayi ? null : k.varsayilan);
    const makine = kod === null || kod === '' ? null : await makineKodlariniCoz(db, [kod], onbellek);
    kayitlar.push({ no: payNo, durum: k.durum, eskiBicim: k.neden === PARCA_OTEKI_CALISIYOR, makineId: makine !== null && 'idler' in makine ? makine.idler[0] ?? null : null });
  }
  const { benim, emirCalisiyor } = await katilimDurumu(db, kisiId, emirId, undefined, isEmriId);
  return { no, kisiId, adimCalisiyor: emirCalisiyor === true, paylar, acik, kayitlar, benim };
}

// Komutu yürütür. Kural reddi sonuç olarak döner; geçici hata fırlar (çağıran satırı bekliyor bırakır).
// Denetim #25: TMI satırları Arkon kaydının zamanıyla yazılır (çevrimdışı kuyruktan gelen kayıt sunucunun aldığı ana yığılmaz).
// Zaman emrin son anından eskiyse ya da sunucu saatinden ilerideyse sayım kaybolmasın diye sunucu saatiyle yazılır.
async function kayitAniyla<T>(db: Db, an: string, is: (an: string | undefined) => Promise<T>): Promise<T> {
  const ilk = await kayitNoktasi(db, () => is(an));
  if (ilk.tamam) return ilk.deger;
  if (ilk.hata instanceof UygulamaHatasi && ilk.hata.kod === 'DOGRULAMA' && ilk.hata.alan === 'an') return is(undefined);
  throw ilk.hata;
}

// 4649 Risk 3: iş değişiminin nedeni CORE'da yoksa ya da pasifse durdurma reddedilir ve operatör işi değiştiremezdi; o durumda eski
// nedensiz duraklatma yazılır.
async function isDegisimiDususu(db: Db, komut: NonNullable<YansimaKarari['komut']>, onbellek: OkumaOnbellegi): Promise<NonNullable<YansimaKarari['komut']>> {
  if (komut.komut !== 'durdur' || komut.nedenKodu !== IS_DEGISIMI_KODU) return komut;
  const neden = (await onbellek.oku('durusNedenleri', () => durusNedenleriniListele(db, { yalnizAktif: false }))).find((n) => n.kod === komut.nedenKodu);
  return neden?.aktif === true ? komut : { komut: 'duraklat' };
}

async function tmiKomutuYurut(db: Db, kullanici: Kullanici, karar: YansimaKarari, emirId: number, kayitAni: string, onbellek: OkumaOnbellegi): Promise<NonNullable<YansimaSonucu>> {
  if (karar.komut === null) return { sonuc: 'eslenemedi', neden: karar.neden ?? 'Karşılığı yok.' };
  const emirSatiri = await emirOzetiOku(db, onbellek, emirId);
  if (emirSatiri === null) return { sonuc: 'eslenemedi', neden: `CORE üretim emri bulunamadı: ${emirId}.` };
  // Paralel adım (639): iş emri paketinin komutu kendi adımına gider; kurallar emrin değil adımın durumuyla okunur.
  const adimKimligi = karar.isEmriId;
  const adim = adimKimligi === null ? null : await isEmriOzetiOku(db, onbellek, adimKimligi);
  const emir = { ...emirSatiri, durum: adimEmirDurumu(emirSatiri.durum, adim?.durum ?? null), istasyonId: adim?.istasyonId ?? emirSatiri.istasyonId };
  const adimli = adimKimligi ?? undefined;
  // Ertelemeden önce: başka adımın ya da istasyonun paketinden gelen sayım bekletilirse sonraki adım başlayınca ona yazılırdı.
  const ret = karar.isEmriId === null ? await emirPaketiReddi(db, emirId, emir.istasyonId, onbellek) : await adimSirasiReddi(db, karar.isEmriId, karar.komut, onbellek);
  if (ret !== null) return { sonuc: 'eslenemedi', neden: ret };
  let komut = await isDegisimiDususu(db, karar.komut, onbellek);
  const kontrolLotuNo = kontrolLotuNumarasiMi(karar.payNo) ? karar.payNo : null;
  const pay = karar.payNo === undefined || kontrolLotuNo !== null || adimKimligi === null ? null : await payBaglami(db, kullanici.id, emir.id, adimKimligi, karar.payNo, onbellek);
  if ((komut.komut === 'saglam' || komut.komut === 'hurda') && emir.durum === 'planli') return { sonuc: 'ertelendi', neden: null };
  if (komut.komut === 'durdur' && komut.hazirlik && emir.durum === 'basladi') return { sonuc: 'reddedildi', neden: HAZIRLIK_BITTI };
  // Aynı işte birden çok kişi: kişi yalnız kendi çalışmasını duraklatır ve bitirir; insanlı istasyonda çalışan işe başlatma katılımdır.
  let yol: KatilimYolu = { yol: 'emir' };
  let payAdimi: PayYolu = { yol: 'adim' };
  if (pay !== null && emir.durum !== 'bitti') {
    const secim = komut.komut === 'basla-ya-da-devam' ? await makineKodlariniCoz(db, komut.makineKodlari.slice(0, 1), onbellek) : { idler: [] };
    if ('neden' in secim) return { sonuc: 'reddedildi', neden: secim.neden };
    if (komut.komut === 'basla-ya-da-devam' && komut.makineKodlari.length > 1) return { sonuc: 'reddedildi', neden: TEK_MAKINE };
    payAdimi = payYolu(komut.komut, secim.idler[0] ?? null, pay);
    if (payAdimi.yol === 'ret') {
      const calismaDevral = payAdimi.devralinabilir === undefined ? undefined : { emirId: emir.id, isEmriId: adimKimligi, adlar: [...payAdimi.devralinabilir] };
      return { sonuc: 'reddedildi', neden: payAdimi.neden, ...(calismaDevral === undefined ? {} : { calismaDevral }) };
    }
    if (payAdimi.yol === 'degisiklik-yok') {
      // Duran pay bitirilince CORE'da adım değişmez ama payın duruşu biter.
      const durdugu = komut.komut === 'bitir' && adimKimligi !== null ? payinDurduguYer(pay) : null;
      if (durdugu !== null) await payDurusunuBitir(db, emir.id, adimKimligi!, durdugu, kayitAni);
      return { sonuc: 'eslenemedi', neden: payAdimi.neden };
    }
    if (payAdimi.yol === 'adim' && payAdimi.duraklat === true) komut = { komut: 'duraklat' };
  }
  if (kontrolLotuNo !== null && adimKimligi !== null && emir.durum !== 'bitti') {
    const { emirCalisiyor } = await katilimDurumu(db, kullanici.id, emir.id, undefined, adimKimligi);
    const lot = lotYolu(komut.komut, { adimCalisiyor: emirCalisiyor === true, kisiId: kullanici.id, otekiler: await otekiLotlar(db, adimKimligi, kontrolLotuNo) });
    if (lot.yol === 'degisiklik-yok') return { sonuc: 'eslenemedi', neden: lot.neden };
    if (lot.duraklat === true) komut = { komut: 'duraklat' };
  }
  if (payAdimi.yol === 'adim' && emir.durum === 'basladi' && (komut.komut === 'basla-ya-da-devam' || komut.komut === 'duraklat' || komut.komut === 'kuyruga-al' || komut.komut === 'durdur' || komut.komut === 'bitir')) {
    const kaynak = komut.komut === 'basla-ya-da-devam' ? ((await onbellek.oku(`istasyonKapasitesi:${emir.istasyonId}`, () => istasyonKapasitesi(db, emir.istasyonId)))?.kaynak ?? 'makine') : 'makine';
    yol = katilimYolu(komut.komut, emir.durum, kaynak, await katilimDurumu(db, kullanici.id, emir.id, undefined, adimKimligi));
    if (yol.yol === 'ret') {
      const calismaDevral = yol.devralinabilir === undefined ? undefined : { emirId: emir.id, isEmriId: adimKimligi, adlar: [...yol.devralinabilir] };
      return { sonuc: 'reddedildi', neden: yol.neden, ...(calismaDevral === undefined ? {} : { calismaDevral }) };
    }
    if (yol.yol === 'degisiklik-yok') return { sonuc: 'eslenemedi', neden: ZATEN_CALISIYOR };
  }
  const ek: YansimaEki = {};
  let is: () => Promise<unknown>;
  let hazirligaDonus = false;
  const payBirakma = payAdimi.yol === 'birak' ? payAdimi : null;
  let durus: { nedenId: number; payKisiId: number | null } | null = null;
  const payMakineleri = { kontrolLotuNo, ...(pay === null ? {} : { payMakineleri: paySayimMakineleri(pay.no, pay.paylar, pay.kayitlar) }) };
  switch (komut.komut) {
    // Planlı emir başlar; başlamış emir (duraklamış ya da durmuş) devam eder: çalışan emre devam TMI'de reddedilir.
    case 'basla-ya-da-devam': {
      if (payAdimi.yol === 'basla' && adimKimligi !== null) {
        const { makineId } = payAdimi, gecis = komut.kuralGecisi;
        is = () => kayitAniyla(db, kayitAni, (an) => payBaslat(db, kullanici, emir.id, adimKimligi, makineId, an, gecis));
        break;
      }
      if (yol.yol === 'katil' || payAdimi.yol === 'katil') {
        is = async () => { ek.uyari = (await kayitAniyla(db, kayitAni, (an) => katil(db, kullanici, emir.id, an, adimli))).uyari; };
        break;
      }
      if (komut.makineKodlari.length > 1) return { sonuc: 'reddedildi', neden: TEK_MAKINE };
      const secim = await makineKodlariniCoz(db, komut.makineKodlari, onbellek);
      if ('neden' in secim) return { sonuc: 'reddedildi', neden: secim.neden };
      const makineler = secim.idler.length > 0 ? secim.idler : payAdimi.yol === 'adim' ? payAdimi.makineler : undefined;
      // 626 a: sıra dışı başlatmanın uyarısı operatöre kaydın uyarısı olarak döner.
      is = async () => {
        const gecis = komut.kuralGecisi;
        if (emir.durum !== 'planli') return kayitAniyla(db, kayitAni, (an) => emirDevam(db, kullanici, emir.id, makineler, an, adimli, gecis));
        ek.uyari = uyariBirlestir(ek.uyari, (await kayitAniyla(db, kayitAni, (an) => emirBaslat(db, kullanici, emir.id, makineler, an, adimli, komut.kart, gecis))).uyari);
      };
      break;
    }
    // Başlamış işte (yeniden hazırlık) ya da ayarı zaten yazılmış işte TMI'de değişecek bir şey yoktur.
    case 'ayar':
      if (emir.durum !== 'planli') return { sonuc: 'eslenemedi', neden: HAZIRLIK_DEGISIKLIK_YOK };
      // Durmuş hazırlıkta gelen `setup` hazırlığa dönüştür; ikinci ayar yazılmaz.
      hazirligaDonus = (await hazirlikHali(db, emir.id, adimKimligi)) === 'durdu';
      is = hazirligaDonus ? () => kayitAniyla(db, kayitAni, (an) => hazirlikDevam(db, kullanici, emir.id, an, adimli))
        : () => kayitAniyla(db, kayitAni, (an) => emirAyar(db, kullanici, emir.id, an, adimli));
      break;
    case 'duraklat': case 'kuyruga-al': is = () => kayitAniyla<unknown>(db, kayitAni, (an) => (yol.yol === 'katilim-duraklat' ? katilimDuraklat(db, kullanici, emir.id, an, adimli) : emirDuraklat(db, kullanici, emir.id, an, adimli))); break;
    // 654 a: eksi bakiyeyle bitişin uyarısı operatöre döner; 649 a reddi TMI kuralıdır (önceki adım bitmeden bitmez).
    case 'bitir': is = async () => {
      if (yol.yol === 'katilim-ayril') return kayitAniyla(db, kayitAni, (an) => katilimAyril(db, kullanici, emir.id, an, adimli));
      const c = await kayitAniyla(db, kayitAni, (an) => emirBitir(db, kullanici, emir.id, undefined, an, adimli));
      ek.uyari = uyariBirlestir(ek.uyari, c.uyari);
      if (c.parcaBekliyor) ek.bitenEmirId = emir.id;
    }; break;
    case 'saglam': {
      // Karar bekleyen kısım (131 b) TMI'de ayrı satırdır; ikisi aynı kayıt noktasında yazılır, biri reddedilirse ikisi de yazılmaz.
      const kart = komut.refakatPartisiId === null ? {} : { refakatPartisiId: komut.refakatPartisiId };
      const saglam = sayimGovdesi.safeParse({ tur: 'saglam', adet: komut.adet - komut.kararBekliyor, ...kart });
      const bekleyen = sayimGovdesi.safeParse({ tur: 'saglam', adet: komut.kararBekliyor, ...kart });
      // Sayımın yönlendiren uyarısı (#157, örn. kartın malzemesi başka konumda) operatöre kaydın uyarısı olarak döner; sayımı durdurmaz.
      const uyariyla = async (c: Promise<{ uyari: string | null }>) => { ek.uyari = uyariBirlestir(ek.uyari, (await c).uyari); };
      // 744 a: iş emri paketinde TMI kilidi adımındır ve rotadaki seçimle; emir paketinde emrin ilk sağlamıdır (eski davranış).
      const ilkParca = adimKimligi === null ? undefined : await adimIlkParcaGereksinimi(db, onbellek, adimKimligi, adim?.istasyonId ?? null);
      const bulan = komut.kartSistemden === true ? { kartSistemden: true } : {};
      const secenek = { isEmriId: adimli, ...payMakineleri, ...bulan, ...(ilkParca === undefined ? {} : { ilkParca }) };
      if (komut.kararBekliyor === 0 || !bekleyen.success) {
        if (!saglam.success) return { sonuc: 'reddedildi', neden: saglam.error.issues[0]?.message ?? 'Sayım geçersiz.' };
        is = () => kayitAniyla(db, kayitAni, (an) => uyariyla(emirSayim(db, kullanici, emir.id, saglam.data, { an, ...secenek })));
        break;
      }
      is = () => kayitAniyla(db, kayitAni, async (an) => {
        if (saglam.success) await uyariyla(emirSayim(db, kullanici, emir.id, saglam.data, { an, ...secenek }));
        await uyariyla(emirSayim(db, kullanici, emir.id, bekleyen.data, { kararBekliyor: true, an, isEmriId: adimli, ...payMakineleri, ...bulan }));
      });
      break;
    }
    case 'durdur': {
      const neden = (await onbellek.oku('durusNedenleri', () => durusNedenleriniListele(db, { yalnizAktif: false }))).find((n) => n.kod === komut.nedenKodu);
      if (neden === undefined) return { sonuc: 'eslenemedi', neden: `Duruş nedeni CORE'da yok: ${komut.nedenKodu}.` };
      const payKisiId = pay === null ? null : payinKisisi(pay);
      durus = { nedenId: neden.id, payKisiId };
      // İş değişimi hazırlık duruşu açmaz: operatörün hazırlıktaki işten ayrılması işin durması değildir.
      if (emir.durum === 'planli' && komut.nedenKodu !== IS_DEGISIMI_KODU) {
        const makine = komut.makineKodu === null ? null : await makineKodlariniCoz(db, [komut.makineKodu], onbellek);
        const makineId = makine !== null && 'idler' in makine ? makine.idler[0] ?? null : null;
        is = () => kayitAniyla(db, kayitAni, (an) => hazirlikDurdur(db, kullanici, emir.id, neden.id, makineId, an, adimli));
        break;
      }
      is = () => kayitAniyla(db, kayitAni, (an) => emirDurdur(db, kullanici, emir.id, neden.id, an, adimli, payKisiId));
      break;
    }
    case 'hurda': {
      const neden = komut.nedenKodu === null ? null : (await onbellek.oku('hurdaNedenleri', () => hurdaNedenleriniListele(db, { yalnizAktif: false }))).find((n) => n.kod === komut.nedenKodu);
      if (neden === undefined) return { sonuc: 'eslenemedi', neden: `Hurda nedeni CORE'da yok: ${komut.nedenKodu}.` };
      const govde = sayimGovdesi.safeParse({
        tur: 'hurda', adet: komut.adet, ...(neden === null ? {} : { hurdaNedeniId: neden.id }), ...(komut.refakatPartisiId === null ? {} : { refakatPartisiId: komut.refakatPartisiId }),
      });
      if (!govde.success) return { sonuc: 'reddedildi', neden: govde.error.issues[0]?.message ?? 'Sayım geçersiz.' };
      // 647 a: adıma girenden fazla hurda sayımı da uyarır.
      is = async () => { ek.uyari = uyariBirlestir(ek.uyari, (await kayitAniyla(db, kayitAni, (an) => emirSayim(db, kullanici, emir.id, govde.data, { an, isEmriId: adimli, ...payMakineleri, ...(komut.kartSistemden === true ? { kartSistemden: true } : {}) }))).uyari); };
      break;
    }
  }
  if (payBirakma !== null && adimKimligi !== null) {
    is = () => kayitAniyla(db, kayitAni, (an) => payBirak(db, kullanici, emir.id, adimKimligi, payBirakma.makineId, payBirakma.kapanis, an, payBirakma.kisiKalir, durus));
  }
  // Duran pay başka makinede sürerse eski makinesindeki duruşu biter; aynı makinede sürerse makine açılırken bitmiştir.
  const eskiYer = pay !== null && komut.komut === 'basla-ya-da-devam' ? payinDurduguYer(pay) : null;
  if (eskiYer !== null && adimKimligi !== null) {
    const basla = is;
    is = async () => { await basla(); await kayitAniyla(db, kayitAni, (an) => payDurusunuBitir(db, emir.id, adimKimligi, eskiYer, an)); };
  }
  // Bitmiş emre yeniden gelen bitirme (Arkon ekranı sonucu yeniden gönderir): yapılacak değişiklik yoktur, ret değildir.
  if (komut.komut === 'bitir' && emir.durum === 'bitti') return { sonuc: 'eslenemedi', neden: BITMIS_BITIR };
  // 4390 (Risk k2): Üretim Terminali operatör kaynağıdır; "Malzeme istasyonda yok" Uyarır yalnız bu kaynakta geçer, uyarı operatöre döner.
  const sonuc = await kayitNoktasi(db, () => operatorTerminaliyle(db, is));
  if (sonuc.tamam) {
    // Sayım stoktan malzeme düşemeyecekse operatör başlatırken (girdisiz rota ya da stokta olmayan girdi) ve sayarken (stokta yok) görür.
    if (komut.komut === 'basla-ya-da-devam' || komut.komut === 'saglam') {
      const isEmriId = karar.isEmriId ?? (await (komut.komut === 'saglam' ? uretimEmriOzetiOku(db, onbellek, emirId) : uretimEmriOzeti(db, emirId)))?.siradakiIsEmriId ?? null;
      const girdi = await uretimGirdiUyarisi(db, { uretimEmriId: emirId, isEmriId, istasyonId: emir.istasyonId, stokYok: komut.komut === 'saglam' });
      ek.uyari = uyariBirlestir(ek.uyari, girdi);
    }
    return { sonuc: 'yazildi', neden: null, ...ek };
  }
  // Kuyruğa alınan emir zaten duraklamış, durmuş ya da başlamamışsa TMI durum kuralı (çakışma) reddeder: yapılacak değişiklik yoktur, ret değildir.
  // Durmuş hazırlığa dönüş ise gerçek bir değişikliktir: yazılamadıysa duruş sürer ve ekran "Hazırlık durdu"ya dönsün diye ret olarak söylenir.
  if (komut.komut === 'ayar' && sonuc.hata instanceof UygulamaHatasi && sonuc.hata.kod === 'CAKISMA' && !hazirligaDonus) {
    return { sonuc: 'eslenemedi', neden: `${HAZIRLIK_DEGISIKLIK_YOK} CORE: ${sonuc.hata.mesaj}` };
  }
  if (komut.komut === 'kuyruga-al' && sonuc.hata instanceof UygulamaHatasi && sonuc.hata.kod === 'CAKISMA') {
    return { sonuc: 'eslenemedi', neden: `${KUYRUK_DEGISIKLIK_YOK} CORE: ${sonuc.hata.mesaj}` };
  }
  // Makine başka işte doluysa kullanıcı o işi durdurup kendi işini başlatabilir; aynı işin aynı makinede yeniden başlatılması devralınamaz.
  const dolu = komut.komut === 'basla-ya-da-devam' && sonuc.hata instanceof UygulamaHatasi && sonuc.hata.kod === 'CAKISMA' ? makineDoluAyrintisi.safeParse(sonuc.hata.ayrinti) : null;
  const baskaIs = dolu?.success === true && (dolu.data.emir.id !== emir.id || (adimKimligi !== null && dolu.data.isEmriId != null && dolu.data.isEmriId !== adimKimligi));
  const makineDolu = dolu?.success && baskaIs ? { devralEmirId: emir.id, devralIsEmriId: adimKimligi, doluOlan: dolu.data } : undefined;
  // 4213-2: "Sorarak geç" engeli kalıcı rettir (yeniden denenmez); terminal gerekçeyle yeni başlatma kaydı yazar. Arkadaki sayımlar
  // emir başlamadığı için ertelenir ve gerekçeli başlatma yazılınca yazılır.
  const gecis = komut.komut === 'basla-ya-da-devam' && sonuc.hata instanceof UygulamaHatasi && sonuc.hata.kod === 'CAKISMA' ? kuralGecisiAyrintisi.safeParse(sonuc.hata.ayrinti) : null;
  const kuralGecisi = gecis?.success ? { emirId: emir.id, eylem: emir.durum === 'planli' ? 'baslat' as const : 'devam' as const, engeller: gecis.data.kuralGecisi } : undefined;
  return {
    sonuc: 'reddedildi', neden: sonuc.hata instanceof UygulamaHatasi ? sonuc.hata.mesaj : 'CORE kuralı reddetti.',
    ...(makineDolu === undefined ? {} : { makineDolu }), ...(kuralGecisi === undefined ? {} : { kuralGecisi }),
  };
}

// `tmi-ue` paketi: kayıtlıysa makinesi emrin şimdiki istasyonu olmalı (#501); kayıtsızsa emir rotasız olmalı (rotalı emrin taslağı iş emri başınadır).
async function emirPaketiReddi(db: Db, emirId: number, istasyonId: number, onbellek: OkumaOnbellegi): Promise<string | null> {
  const kayitliPaket = await paketBelgesiOku(db, onbellek, emirPaketKimligi(emirId));
  if (kayitliPaket !== null) return paketIstasyonDenetimi(db, emirId, istasyonId, paketMakinesi(kayitliPaket.govde), onbellek);
  return ((await acikEmirOku(db, onbellek, emirId))?.malzemeNo ?? null) === null ? null : ROTALI_EMIR_PAKETI;
}

// `tmi-ie` paketi: komut kendi adımına gider (639); sıra dışı başlatma TMI'de uyarıyla geçer (626 a). Yalnız bitmiş adımın kaydı eşlenmez;
// bitmiş adımın yeniden gelen bitirmesi ret değildir (BITMIS_BITIR gibi gizlenir).
async function adimSirasiReddi(db: Db, isEmriId: number, komut: YansimaKarari['komut'], onbellek: OkumaOnbellegi): Promise<string | null> {
  if ((await isEmriOzetiOku(db, onbellek, isEmriId))?.durum !== 'tamam') return null;
  return komut?.komut === 'bitir' ? BITMIS_BITIR : PAKET_ADIM_SIRASI;
}

// Kaydın emri: `tmi-ue` paketinde kimlikten, `tmi-ie` paketinde iş emrinden (istek başına iş emri başına bir okuma); bulunamayan iş emrinde null.
// Okuma kayıt noktasındadır: TMI okunamazsa Arkon kaydı yine yazılır, iş emri haritada olmaz ve yansıma "okunamadı" nedeniyle eşlenemez.
type IsEmriBagi = { emirId: number; emirNo: string; durum: string; kaynak: { tur: string; id: number } | null } | null;
async function isEmirlerininEmirleri(db: Db, satirlar: readonly Readonly<Record<string, unknown>>[], gunluk: Gunluk): Promise<Map<number, IsEmriBagi>> {
  const sonuc = new Map<number, IsEmriBagi>();
  for (const satir of satirlar) {
    const id = paketIsEmri(satir['pkgId']);
    if (id === null || sonuc.has(id)) continue;
    try {
      const okuma = await kayitNoktasi(db, () => isEmriOzeti(db, id));
      const d = okuma.tamam ? okuma.deger : null;
      if (okuma.tamam) sonuc.set(id, d === null ? null : { emirId: d.uretimEmriId, emirNo: d.emirNo, durum: d.durum, kaynak: d.kaynak });
      else gunluk.hata(`Arkon: CORE iş emri okunamadı (iş emri ${id}); kayıt eşlenmeden yazılır`, okuma.hata);
    } catch (hata) {
      gunluk.hata(`Arkon: CORE iş emri okunamadı (iş emri ${id}); kayıt eşlenmeden yazılır`, hata);
    }
  }
  return sonuc;
}

// Arkon Planlama'da TMI işinin sırası (A4, kullanıcı kararı "b"): plan modülünde kişinin taslağına yazılır, müdür canlıya alınca Arkon ve
// operatör yeni sırayı canlı plandan okur. Arkon rolünde `plan.edit`, TMI'de `plan.yaz` ister (ikincisini plan denetler); plan kuralları
// (başlamış, kilitli, dondurulmuş, başka kaynak, kapsam) plandadır.
// Planlama ekranı yüklenirken canlı plan sürümünü okur; sıralama isteği bu sürümü taşır (ekran açıkken kuyruğa giren yeni iş de yakalanır).
export async function planSiraSurumu(db: Db, kullanici: Kullanici): Promise<{ planSurumu: number }> {
  await rolGerekli(db, kullanici);
  return { planSurumu: (await canliSira(db, [])).planSurumu };
}

// Refakat kartları (kart #156): istasyon kişinin kapsamında olmalı; kart emir başına stoktan okunur, istasyonda satırı olup olmadığıyla.
export async function refakatKartlari(db: Db, kullanici: Kullanici, istasyonKodu: string, emirIdler: readonly number[]): Promise<{ kartlar: ArkonRefakatKarti[] }> {
  await rolGerekli(db, kullanici);
  const istasyon = await istasyonKapsamda(db, kullanici, istasyonKodu);
  const kartlar: ArkonRefakatKarti[] = [];
  for (const emirId of emirIdler) {
    for (const k of await emrinRefakatKartlari(db, emirId, istasyon.id)) {
      kartlar.push({
        id: k.id, uretimEmriId: emirId, etiket: k.etiket, lotNo: k.lotNo, malzemeKod: k.malzemeKod, malzemeAd: k.malzemeAd, birim: k.birim,
        verilen: k.verilen, istasyondaSatirVar: k.istasyondaSatirVar, sayilan: k.sayilan, sinir: k.sinir, adet: k.adet, dagilim: k.dagilim, uretimLotu: k.uretimLotu,
      });
    }
  }
  return { kartlar };
}
// 393 d sonrası makine seçicisi: işin istasyonundaki makinelerin ayrımı, başlatma denetimiyle aynı kuraldan (uretim-emirleri). Ayrım başka
// emrin numarasını ve saatini taşır: kapsam dışındaki istasyonun ayrımı okunmaz. İş, terminaldeki paketin operasyonudur: emir sonraki
// operasyona geçmiş ya da iki operasyon birlikte açık olabilir. Paket verilmemişse ya da bu emrin değilse emrin operasyonudur. Emir yoksa ya
// da iş istasyonsuzsa seçici ekrandaki paketin makinesiyle kalır.
export async function makineAyrimlari(db: Db, kullanici: Kullanici, { emirId, paket }: { emirId: number; paket?: string | undefined }): Promise<MakineAyrimlariCevabi> {
  await rolGerekli(db, kullanici);
  const bos: MakineAyrimlariCevabi = { planMakinesi: null, ayrimlar: [], bozuklar: [] };
  const parca = paketParcasi(paket);
  const ozet = parca === null ? null : await isEmriOzeti(db, parca.isEmriId);
  const is = ozet?.uretimEmriId === emirId ? ozet : null;
  // Emrin istasyonu yalnız iş bilinmiyorsa sorulur: sıradaki operasyon fasonsa emrin istasyonu yoktur, biten işinki vardır.
  const emir = is === null ? await emirOzeti(db, emirId) : null;
  if (is === null && emir === null) return bos;
  // Payın yeri plandaki parçadandır. Biten işin parçası okunamaz: plan makinesi boş kalır, ekran paketinkini yazar.
  const pay = is !== null && parca?.no != null;
  const payYeri = pay ? await paketYeri(db, paket!) : null;
  let istasyon: Awaited<ReturnType<typeof istasyonGetir>> = null;
  let kodlar = new Map<number, string>();
  const { atanan, ayrimlar } = await emrinMakineAyrimlari(db, emirId, async (atananId) => {
    if (payYeri !== null) istasyon = (await istasyonlar(db, { pasiflerDahil: false })).find((i) => i.kod === payYeri.machine) ?? null;
    else {
      const makine = is === null || atananId === null ? null : await makineGetir(db, atananId);
      const istasyonId = is === null ? emir!.istasyonId : makine?.istasyonId ?? is.istasyonId;
      istasyon = istasyonId === null ? null : await istasyonGetir(db, istasyonId);
    }
    if (istasyon === null) return [];
    if (!kapsamdaMi(await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri), istasyon.isMerkeziId)) throw kapsamDisi();
    kodlar = new Map((await istasyondakiMakineler(db, istasyon.id)).map((m) => [m.id, m.kod]));
    return [...kodlar.keys()];
  }, is?.id ?? null);
  const yer = istasyon as Awaited<ReturnType<typeof istasyonGetir>>;
  if (yer === null) return bos;
  return {
    planMakinesi: pay ? payYeri?.mc || null : atanan === null ? null : kodlar.get(atanan) ?? null,
    ayrimlar: ayrimlar.flatMap((a) => { const mc = kodlar.get(a.makineId); return mc === undefined ? [] : [{ mc, emirNo: a.emirNo, opNo: a.opNo, baslangic: a.baslangic }]; }),
    bozuklar: await isinBozukMakineleri(db, kullanici, yer.id),
  };
}

// Makine durumu operatöre yalnız işi başlatabildiği istasyonda açıktır: terminalin ona sunduğu istasyonlar (yetkiliIstasyonKodlari). Yönetici
// ve Fabrika Haritası'nı açabilen kişi durumu zaten okur. Durumu yazılmamış makine çalışır sayılır, listede yoktur.
async function isinBozukMakineleri(db: Db, kullanici: Kullanici, istasyonId: number): Promise<MakineAyrimlariCevabi['bozuklar']> {
  const durumlar = new Map((await makineDurumlari(db)).flatMap((d) => (d.durum === 'calisir' ? [] : [[d.makineId, { durum: d.durum, aciklama: d.aciklama }]])));
  if (durumlar.size === 0) return [];
  const bozuklar = (await istasyondakiMakineler(db, istasyonId)).flatMap((m) => {
    const d = durumlar.get(m.id);
    return d === undefined ? [] : [{ mc: m.kod, ...d }];
  });
  if (bozuklar.length === 0 || islemVarMi(kullanici, 'sayfa.atolye') || (await kisiBayrakliMi(db, kullanici.id))) return bozuklar;
  const kod = (await istasyonGetir(db, istasyonId))?.kod;
  return kod !== undefined && (await yetkiliIstasyonKodlari(db, kullanici.id)).get(kullanici.id)?.includes(kod) === true ? bozuklar : [];
}

// 2125-1 b: oturumdaki kişinin çalışan işleri, istasyon ve makine kodlarıyla. Kişi yalnız kendi işini okur; kapsam süzülmez, işe girmiş olmak
// yeterlidir. Pasif istasyon ya da makine de adıyla gelir (iş üzerindeyken pasife alınmış olabilir).
export async function islerim(db: Db, kullanici: Kullanici): Promise<IslerimCevabi> {
  await rolGerekli(db, kullanici);
  const satirlar = await kisininAcikIsleri(db, kullanici.id);
  if (satirlar.length === 0) return { isler: [] };
  const istasyonlarById = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i]));
  const makinelerById = new Map((satirlar.some((r) => r.makineId !== null) ? await makineler(db, { pasiflerDahil: true }) : []).map((m) => [m.id, m]));
  const hedefler = await adimAdetleriniOku(db, satirlar.flatMap((r) => (r.isEmriId === null ? [] : [r.emirId])));
  const adimIdleri = [...new Set(satirlar.flatMap((r) => r.isEmriId ?? []))];
  const [yapilanlar, paylar, lotlar] = [await adimSaglamlari(db, adimIdleri), await canliPaylar(db, adimIdleri), await kontrolLotlari(db, adimIdleri)];
  return {
    isler: satirlar.flatMap((r) => {
      const ist = istasyonlarById.get(r.istasyonId);
      if (ist === undefined) return [];
      const mak = r.makineId === null ? null : makinelerById.get(r.makineId) ?? null;
      return [{
        emirId: r.emirId, emirNo: r.emirNo, isEmriId: r.isEmriId, opNo: r.opNo, istasyon: ist.kod, istasyonAd: ist.ad,
        mc: mak?.kod ?? null, makineAd: mak?.ad ?? null, giris: r.giris,
        hedef: r.isEmriId === null ? null : hedefler.get(r.isEmriId) ?? null, yapilan: r.isEmriId === null ? null : yapilanlar.get(r.isEmriId) ?? null,
        bolunmus: r.isEmriId !== null && (paylar.has(r.isEmriId) || lotlar.has(r.isEmriId)),
      }];
    }),
  };
}

export async function planSirasiYaz(
  db: Db, kullanici: Kullanici,
  g: { kaynak: { tur: 'makine' | 'kisi'; id: number }; onceki: readonly number[]; yeni: readonly number[]; planSurumu: number },
): Promise<{ taslakId: number; taslakAcildi: boolean }> {
  if (!planSiralayabilirMi(await rolGerekli(db, kullanici))) throw yetkiYok(ILETILER.planSiraYetki);
  const { planSurumu, yerlesimler } = await canliSira(db, g.onceki);
  if (g.planSurumu !== planSurumu) throw cakisma(ILETILER.planSiraEski);
  const canli = yerlesimler.filter((y) => y.kaynak.tur === g.kaynak.tur && y.kaynak.id === g.kaynak.id).map((y) => y.isEmriId);
  const ret = planSirasiReddi(g.onceki, g.yeni, canli);
  if (ret === 'planSiraGecersiz') throw dogrulama(ILETILER.planSiraGecersiz, 'yeni');
  if (ret === 'planSiraEski') throw cakisma(ILETILER.planSiraEski);
  const durum = new Map((await planlanacakIsEmirleri(db, { taslakDahil: true })).map((i) => [i.id, i.durum]));
  const sabit = new Set(yerlesimler.filter((y) => y.kilitli || y.dondurulmus || !['planli', 'taslak', 'basladi'].includes(durum.get(y.isEmriId) ?? '')).map((y) => y.isEmriId));
  const tasinacak = planSirasiTasinacaklar(g.onceki, g.yeni, sabit);
  if (tasinacak === 'planSiraSabit') throw cakisma(ILETILER.planSiraSabit);
  if (tasinacak === 'planSiraDegismedi') throw dogrulama(ILETILER.planSiraDegismedi, 'yeni');
  return kuyruguSirala(db, kullanici, { kaynak: g.kaynak, isEmriIdleri: tasinacak, planSurumu });
}

// Üretim Hazırlık kuyruk sırası (kart 527, 519 1 c, 522): istasyonun TMI iş emri paketleri Hazırlık'ın sırasıyla dizilir, operatör onu izler;
// canlı plan değişmez. Uç `arkon.kuyruk-sirala` ister; Arkon rolü ve istasyonun iş merkezi kapsamı burada denetlenir. Kilitli ya da dondurulmuş
// iş (plan) yerinde kalır, başlamış iş taşınır (A4 ile aynı kural).
export async function kuyrukSirasiYaz(db: Db, kullanici: Kullanici, g: KuyrukSiralaGovdesi): Promise<{ surum: number }> {
  const istasyon = await kuyrukIstasyonu(db, kullanici, g.istasyon);
  if ([...g.onceki, ...g.yeni].some((k) => paketIsEmri(k) === null)) throw dogrulama(KUYRUK_ILETILERI.pakete, 'yeni');
  await sorgular.kuyrukKilitle(db, istasyon.id);
  const mevcut = [...(await tmiTaslaklari(db, await sorgular.belgeler(db, 'pkgs'))).isEmri.values()].filter((p) => {
    const tmi = p['tmi'] as { bolunmus?: boolean } | undefined;
    return p['machine'] === istasyon.kod && tmi?.bolunmus !== true;
  }).map((p) => ({ kimlik: String(p['id']), sira: (p['tmi'] as { kuyruk?: { sira: number } } | undefined)?.kuyruk?.sira ?? null }));
  const ret = kuyrukSirasiReddi(g.onceki, g.yeni, mevcut);
  if (ret === 'gecersiz') throw dogrulama(KUYRUK_ILETILERI.gecersiz, 'yeni');
  if (ret === 'eski') throw cakisma(KUYRUK_ILETILERI.eski);
  const { yerlesimler } = await canliSira(db, [...new Set(g.onceki.map((k) => paketIsEmri(k)!))]);
  const sabitIsler = new Set(yerlesimler.filter((y) => y.kilitli || y.dondurulmus).map((y) => y.isEmriId));
  const tasinacak = planSirasiTasinacaklar(g.onceki, g.yeni, new Set(g.onceki.filter((k) => sabitIsler.has(paketIsEmri(k)!))));
  if (tasinacak === 'planSiraSabit') throw cakisma(KUYRUK_ILETILERI.sabit);
  if (tasinacak === 'planSiraDegismedi') throw dogrulama(KUYRUK_ILETILERI.degismedi, 'yeni');
  const surum = Date.now();
  await sorgular.kuyrukSirasiYaz(db, istasyon.id, g.yeni.map((k) => {
    const p = paketParcasi(k)!;
    return { isEmriId: p.isEmriId, parcaNo: p.no ?? 0 };
  }), surum, kullanici.id);
  for (const kimlik of g.yeni) await sorgular.iletiEkle(db, g.kaynak, paketKayitIletisi(kimlik, [istasyon.kod]));
  await gunlugeYaz(db, kullanici, g.kaynak, [{ area: 'plan', action: 'kuyruk sırası', target: istasyon.kod, detail: `${g.yeni.length} iş` }]);
  return { surum };
}

// "Plan sırasına dön": istasyonun Hazırlık sırası kalkar, işler yeniden canlı plan sırasıyla dizilir.
export async function kuyrukPlanaDon(db: Db, kullanici: Kullanici, g: { istasyon: string; kaynak: string }): Promise<{ silinen: number }> {
  const istasyon = await kuyrukIstasyonu(db, kullanici, g.istasyon);
  await sorgular.kuyrukKilitle(db, istasyon.id);
  const silinen = await sorgular.kuyrukSirasiSil(db, istasyon.id);
  if (silinen.length === 0) throw cakisma(KUYRUK_ILETILERI.bos);
  for (const s of silinen) {
    await sorgular.iletiEkle(db, g.kaynak, paketKayitIletisi(s.parcaNo === 0 ? isEmriPaketKimligi(s.isEmriId) : parcaPaketKimligi(s.isEmriId, s.parcaNo), [istasyon.kod]));
  }
  await gunlugeYaz(db, kullanici, g.kaynak, [{ area: 'plan', action: 'kuyruk plan sırasına döndü', target: istasyon.kod, detail: `${silinen.length} iş` }]);
  return { silinen: silinen.length };
}

// Saha ataması (kart 3784, karar B): Hazırlık işi planı ezerek başka makineye (başka istasyondakine onayla) ya da (kişi kaynağında) başka
// kişiye verir. Plan değişmez; atama bağlayıcıdır (başlatma ve devam yalnız hedefte, uretim-emirleri). Çalışan iş aynı işlemde duraklatılır,
// duruştaki iş verilmez. Hedef türü işin kaynağıyla aynıdır. Bölünmüş işte parça verilir (dilim 2): yalnız aynı istasyona, başka parçanın
// yerine değil; parçanın makinesindeki çalışma kapanır, iş öteki parçalarda sürer (pay sayımı atanana geçer, uretim-emirleri payları).
export async function sahaAtamasiVer(db: Db, kullanici: Kullanici, g: SahaAtamasiGovdesi): Promise<SahaAtamasiCevabi> {
  const { ie, istasyon, parcaNo, parcalar } = await atanacakIs(db, kullanici, g.isEmriId, g.parcaNo);
  if (g.tur !== ie.kaynak.tur) throw dogrulama(SAHA_ATAMASI_ILETILERI.tur, 'tur');
  const hedefId = await sahaHedefKimligi(db, g.tur, g.hedef);
  if (hedefId === null) throw (g.tur === 'makine' ? cakisma(SAHA_ATAMASI_ILETILERI.makine) : dogrulama(SAHA_ATAMASI_ILETILERI.kisi, 'hedef'));
  if (g.tur === 'makine') await hedefIstasyonuDenetle(db, kullanici, istasyon.id, hedefId, g.onay === true, parcaNo > 0);
  await sorgular.sahaAtamasiKilitle(db, ie.id);
  const atamalar = await sorgular.sahaAtamalari(db, [ie.id]);
  const once = atamalar.find((a) => a.parcaNo === parcaNo) ?? null;
  const simdiki = once === null ? ie.kaynak : { tur: once.tur, id: once.id };
  if (simdiki.tur === g.tur && simdiki.id === hedefId) throw dogrulama(SAHA_ATAMASI_ILETILERI.ayni, 'hedef');
  // Risk D4: başka parçanın bugünkü ya da planındaki yeri hedef olamaz (iki pay aynı kaynağın sayımını sayardı).
  const otekiYerler = parcalar.filter((p) => p.no !== parcaNo).flatMap((p) => [p.kaynak, ...atamalar.filter((a) => a.parcaNo === p.no)]);
  if (otekiYerler.some((y) => y.tur === g.tur && y.id === hedefId)) throw cakisma(SAHA_ATAMASI_ILETILERI.payVar);
  if ((g.neden === 'diger') && g.aciklama === undefined) throw dogrulama(SAHA_ATAMASI_ILETILERI.aciklama, 'aciklama');
  const durum = await eskiYeriBirak(db, kullanici, ie.id, parcaNo, simdiki);
  const geri = g.tur === ie.kaynak.tur && hedefId === ie.kaynak.id;
  await sorgular.sahaAtamasiEkle(db, ie.id, parcaNo, kullanici.id, geri ? null : { tur: g.tur, id: hedefId, neden: g.neden, aciklama: g.aciklama ?? null });
  await sorgular.iletiEkle(db, g.kaynak, paketKayitIletisi(sahaPaketi(ie.id, parcaNo), [istasyon.kod, await sahaIstasyonKodu(db, simdiki), await sahaIstasyonKodu(db, { tur: g.tur, id: hedefId })]));
  const hedef = await sahaHedefAdi(db, g.tur, hedefId);
  await gunlugeYaz(db, kullanici, g.kaynak, [{ area: 'plan', action: geri ? 'saha ataması kalktı' : 'saha ataması', target: sahaHedefi(ie, parcaNo), detail: `${hedef}${durum === 'duraklatildi' ? ' · duraklatıldı' : ''}` }]);
  return { duraklatildi: durum === 'duraklatildi' };
}

// Atamanın yerinin istasyonu: makinede makinenin istasyonu; kişide iş istasyonundan çıkmaz (null, çağıran işin istasyonunu ayrıca koyar).
async function sahaIstasyonKodu(db: Db, yer: { tur: string; id: number }): Promise<string | null> {
  if (yer.tur !== 'makine') return null;
  const istasyonId = (await makineGetir(db, yer.id))?.istasyonId ?? null;
  return istasyonId === null ? null : (await istasyonGetir(db, istasyonId))?.kod ?? null;
}
const sahaPaketi = (isEmriId: number, parcaNo: number): string => (parcaNo === 0 ? isEmriPaketKimligi(isEmriId) : parcaPaketKimligi(isEmriId, parcaNo));
const sahaHedefi = (ie: { emirNo: string; opNo: number }, parcaNo: number): string => `${ie.emirNo} OP${ie.opNo}${parcaNo === 0 ? '' : ` parça ${parcaNo}`}`;
// Bütün iş duraklatılır; parçada yalnız parçanın makinesindeki çalışma kapanır (kişi parçasında çalışma kişinindir, dokunulmaz).
async function eskiYeriBirak(db: Db, kullanici: Kullanici, isEmriId: number, parcaNo: number, simdiki: { tur: string; id: number }) {
  if (parcaNo === 0) return atamaIcinDuraklat(db, kullanici, isEmriId);
  return simdiki.tur === 'makine' ? payIcinMakineyiBirak(db, kullanici, isEmriId, simdiki.id) : 'yok';
}

// "Plana dön": atama kalkar, iş iş emrinin (planın) yerine döner. Çalışan iş duraklatılır; ataması olmayan iş CAKISMA.
export async function sahaAtamasiPlanaDon(db: Db, kullanici: Kullanici, g: { isEmriId: number; parcaNo?: number | undefined; kaynak: string }): Promise<SahaAtamasiCevabi> {
  const { ie, istasyon, parcaNo } = await atanacakIs(db, kullanici, g.isEmriId, g.parcaNo);
  await sorgular.sahaAtamasiKilitle(db, ie.id);
  const once = (await sorgular.sahaAtamalari(db, [ie.id])).find((a) => a.parcaNo === parcaNo);
  if (once === undefined) throw cakisma(SAHA_ATAMASI_ILETILERI.yok);
  const durum = await eskiYeriBirak(db, kullanici, ie.id, parcaNo, once);
  await sorgular.sahaAtamasiEkle(db, ie.id, parcaNo, kullanici.id, null);
  await sorgular.iletiEkle(db, g.kaynak, paketKayitIletisi(sahaPaketi(ie.id, parcaNo), [istasyon.kod, await sahaIstasyonKodu(db, once)]));
  await gunlugeYaz(db, kullanici, g.kaynak, [{ area: 'plan', action: 'saha ataması kalktı', target: sahaHedefi(ie, parcaNo), detail: durum === 'duraklatildi' ? 'duraklatıldı' : '' }]);
  return { duraklatildi: durum === 'duraklatildi' };
}

// Verilecek iş ya da (bölünmüş işte) parça: kaynağı planınki (parçada parçanınki), istasyonu o kaynağın istasyonu. parcaNo 0 bütün iştir.
async function atanacakIs(db: Db, kullanici: Kullanici, isEmriId: number, paketNo?: number) {
  // Kontrol lotunun yeri operasyonunkidir: lotun kartından verilen atama bütün işindir.
  const istenenParca = kontrolLotuNumarasiMi(paketNo) ? undefined : paketNo;
  await rolGerekli(db, kullanici);
  const ie = await isEmriOzeti(db, isEmriId);
  if (ie === null) throw bulunamadi(SAHA_ATAMASI_ILETILERI.isYok);
  if (ie.durum === 'tamam') throw cakisma(SAHA_ATAMASI_ILETILERI.bitti);
  const { yerlesimler } = await canliSira(db, [ie.id]);
  const parcalar = (yerlesimler.find((y) => y.isEmriId === ie.id)?.parcalar ?? [])
    .flatMap((p) => (p.kaynak.tur === 'makine' || p.kaynak.tur === 'kisi' ? [{ no: p.no, kaynak: { tur: p.kaynak.tur, id: p.kaynak.id } }] : []));
  const bolunmus = (yerlesimler.find((y) => y.isEmriId === ie.id)?.parcalar?.length ?? 0) > 0;
  if (bolunmus && istenenParca === undefined) throw cakisma(SAHA_ATAMASI_ILETILERI.bolunmus);
  const parca = istenenParca === undefined ? null : parcalar.find((p) => p.no === istenenParca) ?? null;
  if (istenenParca !== undefined && parca === null) throw cakisma(SAHA_ATAMASI_ILETILERI.parcaYok);
  const kaynak = parca?.kaynak ?? ie.kaynak;
  if (kaynak === null || kaynak.tur === 'fason') throw cakisma(SAHA_ATAMASI_ILETILERI.kaynaksiz);
  const istasyonId = kaynak.tur === 'makine' ? (await makineGetir(db, kaynak.id))?.istasyonId ?? null : ie.istasyonId;
  const istasyon = istasyonId === null ? null : await istasyonGetir(db, istasyonId);
  if (istasyon === null) throw cakisma(SAHA_ATAMASI_ILETILERI.kaynaksiz);
  if (!kapsamdaMi(await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri), istasyon.isMerkeziId)) throw kapsamDisi();
  return { ie: { ...ie, kaynak: kaynak as { tur: 'makine' | 'kisi'; id: number } }, istasyon, parcaNo: parca?.no ?? 0, parcalar };
}

// Hedef makine çalışır durumda olmalı; başka istasyondaysa ekranda onaylanmış olmalı ve o istasyon da kişinin kapsamında olmalı.
// Bölünmüş işin parçası başka istasyona verilmez: payların komutları adımın istasyonundadır (dilim 2 varsayımı).
async function hedefIstasyonuDenetle(db: Db, kullanici: Kullanici, istasyonId: number, makineId: number, onay: boolean, parca: boolean): Promise<void> {
  const hedefIstasyon = (await makineGetir(db, makineId))?.istasyonId ?? null;
  if (hedefIstasyon === null || !(await calisirMakineler(db, hedefIstasyon)).includes(makineId)) throw cakisma(SAHA_ATAMASI_ILETILERI.makine);
  if (hedefIstasyon === istasyonId) return;
  if (parca) throw cakisma(SAHA_ATAMASI_ILETILERI.parcaIstasyon);
  if (!onay) throw cakisma(SAHA_ATAMASI_ILETILERI.baskaIstasyon);
  const ist = await istasyonGetir(db, hedefIstasyon);
  if (ist === null) throw cakisma(SAHA_ATAMASI_ILETILERI.makine);
  if (!kapsamdaMi(await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri), ist.isMerkeziId)) throw kapsamDisi();
}

// İşlerin saha ataması izleri (rozet ve plan açıklığı için), anahtar "işEmri:parça" (bütün iş 0); hedef adları tek okumadır.
const sahaAnahtari = (isEmriId: number, parcaNo = 0): string => `${isEmriId}:${parcaNo}`;
async function sahaIzleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<string, SahaAtamasiIzi>> {
  if (isEmriIdleri.length === 0) return new Map();
  const satirlar = await sorgular.sahaAtamalari(db, isEmriIdleri);
  if (satirlar.length === 0) return new Map();
  const makineKodlari = new Map((await aktifMakineler(db)).map((m) => [m.id, m.kod]));
  const kisiler = await kisiAdlari(db, satirlar.filter((a) => a.tur === 'kisi').map((a) => a.id));
  return new Map(satirlar.map((a) => [sahaAnahtari(a.isEmriId, a.parcaNo), {
    tur: a.tur, id: a.id, hedef: (a.tur === 'makine' ? makineKodlari.get(a.id) : kisiler.get(a.id)) ?? `#${a.id}`,
    neden: a.neden, aciklama: a.aciklama, kisi: a.kisi, zaman: a.zaman,
  }]));
}

// Ekranın verdiği hedef: makinede aktif makinenin kodu, kişide kişi kimliği; bulunamazsa null.
async function sahaHedefKimligi(db: Db, tur: 'makine' | 'kisi', hedef: string): Promise<number | null> {
  if (tur === 'makine') return (await aktifMakineler(db)).find((m) => m.kod === hedef)?.id ?? null;
  const id = /^[1-9][0-9]{0,9}$/.test(hedef) ? Number(hedef) : null;
  return id !== null && (await kisiAdlari(db, [id])).has(id) ? id : null;
}

async function sahaHedefAdi(db: Db, tur: 'makine' | 'kisi', id: number): Promise<string> {
  return tur === 'makine' ? (await makineGetir(db, id))?.kod ?? `#${id}` : (await kisiAdlari(db, [id])).get(id) ?? `#${id}`;
}


async function kuyrukIstasyonu(db: Db, kullanici: Kullanici, kod: string): Promise<Istasyon> {
  await rolGerekli(db, kullanici);
  const istasyon = (await istasyonlar(db, { pasiflerDahil: false })).find((i) => i.kod === kod);
  if (istasyon === undefined) throw bulunamadi('İstasyon bulunamadı.');
  if (!kapsamdaMi(await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri), istasyon.isMerkeziId)) throw kapsamDisi();
  return istasyon;
}

// Bekleyen iş emrini başlatan olayların plan durumu; başlatma yoksa plan okunmaz. Okunamayan iş emri burada değil yansımada eşlenmez.
// Ayar (`arkon.yalniz-canli-plan`, kart #1257) kapalıyken plan okunmaz. Açıkken rotasız emrin adımı plana girmediği için serbesttir.
async function baslatilacaklarinPlani(
  db: Db, tur: ArkonKayitTuru, satirlar: readonly Readonly<Record<string, unknown>>[], isEmriEmirleri: ReadonlyMap<number, IsEmriBagi>,
): Promise<{ zorunlu: boolean; planlar: Map<number, TmiPlanDurumu>; parcaPlanlari: Map<string, TmiPlanDurumu> }> {
  const kaynaklar = new Map<number, { tur: string; id: number } | null>();
  for (const satir of satirlar) {
    const id = paketIsEmri(satir['pkgId']);
    const bag = id === null ? undefined : isEmriEmirleri.get(id);
    if (id !== null && bag && planBaslatmaReddi(tur, satir, bag.durum, undefined)) kaynaklar.set(id, bag.kaynak);
  }
  const parcaPlanlari = new Map<string, TmiPlanDurumu>();
  if (kaynaklar.size === 0 || !(await sistemAyariOku(db, 'arkon.yalniz-canli-plan'))) return { zorunlu: false, planlar: new Map(), parcaPlanlari };
  const rotali = new Set((await planlanacakIsEmirleri(db)).map((i) => i.id));
  const planlar = planDurumlari((await canliSira(db, [...kaynaklar.keys()])).yerlesimler, kaynaklar, true, parcaPlanlari);
  // Biten operasyona sonradan gelen parçanın adımı planda yoktur; operasyon plana göre başlamıştı.
  const gelenler = new Set((await gelenParcaAdimlari(db, [...kaynaklar.keys()])).map((g) => g.isEmriId));
  for (const id of kaynaklar.keys()) if (!rotali.has(id) || (gelenler.has(id) && !planlar.has(id))) planlar.set(id, { ...PLANSIZ, zorunlu: false });
  // 3784: saha ataması plan yerine geçer; hedef dışındaki başlatmayı uretim-emirleri reddeder.
  for (const [anahtar, saha] of await sahaIzleri(db, [...kaynaklar.keys()])) {
    const [id, no] = anahtar.split(':').map(Number) as [number, number];
    if (no === 0) planlar.set(id, { ...(planlar.get(id) ?? PLANSIZ), saha });
    else parcaPlanlari.set(parcaPaketKimligi(id, no), { ...(parcaPlanlari.get(parcaPaketKimligi(id, no)) ?? PLANSIZ), saha });
  }
  return { zorunlu: true, planlar, parcaPlanlari };
}

// Yansıma satırını Arkon kaydıyla birlikte yazar: karşılığı olmayan kayıt hemen "eslenemedi", yansıtılabilir kayıt "bekliyor".
async function tmiyeKuyrugaAl(
  db: Db, kullanici: Kullanici, kayitId: number, karar: YansimaKarari, emirNo: number | null, isEmriOkunamadi: boolean, gunluk: Gunluk, onbellek: OkumaOnbellegi,
): Promise<void> {
  const eslenemedi = (neden: string) => sorgular.yansimaYaz(db, kayitId, null, kullanici.id, 'eslenemedi', neden.slice(0, NEDEN_SINIRI));
  if (karar.komut !== null && isEmriOkunamadi) {
    await eslenemedi(`CORE iş emri okunamadı: ${karar.isEmriId}; kayıt CORE'a işlenmedi.`);
    return;
  }
  // Emrin okuması noktanın içindedir: TMI tablosu okunamazsa (süre aşımı) Arkon kaydı düşmez, satır karar.emirId ile bekliyor yazılır;
  // emrin yokluğunu yeniden denemede tmiKomutuYurut "eslenemedi" yapar. AR2: iptal edilmiş emre kayıt alınmaz (karşılığı olmayan
  // kurulum kaydı da); ret işlemi geri alır, Arkon kaydı da yazılmaz. Okunamazsa TMI komutu yansımada reddedilir.
  let emirYok = false;
  let iptalEdildi = false;
  if (emirNo !== null) {
    try {
      // Önbellekteki okuma aynı istekte daha önce başarıyla yapılmıştır; kayıt noktası yalnız ilk okumada açılır.
      const onceki = onbellek.bul<Awaited<ReturnType<typeof emirOzeti>>>(emirOzetiAnahtari(emirNo));
      const okuma = onceki !== undefined ? { tamam: true as const, deger: onceki.deger } : await kayitNoktasi(db, () => emirOzeti(db, emirNo));
      if (okuma.tamam && onceki === undefined) onbellek.koy(emirOzetiAnahtari(emirNo), okuma.deger);
      emirYok = okuma.tamam && okuma.deger === null;
      iptalEdildi = okuma.tamam && okuma.deger?.durum === 'iptal';
    } catch (hata) {
      gunluk.hata(`Arkon: CORE emri okunamadı (emir ${emirNo}); kayıt bekliyor yazıldı`, hata);
      emirYok = false;
    }
  }
  if (iptalEdildi) throw yetkiYok(ILETILER.emirIptal);
  if (karar.komut !== null && emirNo === null && karar.isEmriId !== null) {
    await eslenemedi(`CORE iş emri bulunamadı: ${karar.isEmriId}.`);
    return;
  }
  if (karar.komut === null || emirNo === null) {
    await eslenemedi(karar.neden ?? 'Karşılığı yok.');
    return;
  }
  if (emirYok) {
    await eslenemedi(`CORE üretim emri bulunamadı: ${emirNo}.`);
    return;
  }
  await sorgular.yansimaYaz(db, kayitId, emirNo, kullanici.id, 'bekliyor', null);
}

// Geçici hata: kilit ya da süre aşımı, kilitlenme, serileştirme, bağlantı, sunucu hatası sınıfı. Çekirdekte süre aşımı ve bağlantı için yardımcı
// vardır (vtSureDoldu, vtUlasilamadi, vtBaglantiDoldu); kilitlenme ve serileştirme SQLSTATE'i (40P01, 40001) için yoktur ve burada listelenir. Satır bekliyor kalır,
// sınırsız yeniden denenir. Başka her hata (P0001, sınıf 22 ve 42, TypeError) beklemekle geçmez: HATALI_DENEME denemeden sonra "hatali" olur.
const GECICI_SQLSTATE: ReadonlySet<string> = new Set(['40001', '40P01']);
const HATALI_DENEME = 5;

export function geciciHataMi(hata: unknown): boolean {
  if (vtSureDoldu(hata) || vtUlasilamadi(hata) || vtBaglantiDoldu(hata)) return true;
  if (hata instanceof UygulamaHatasi) return hata.durum >= 500;
  const kod = vtHataIzi(hata)?.code;
  return kod !== undefined && GECICI_SQLSTATE.has(kod);
}

// Saklanan hata özeti: SQLSTATE, kısıt ya da tablo adı ve çekirdeğin günlükte kullandığı ayıklanmış ileti (sınıf 22'de reddedilen değer ileti yerine sabit
// metindir). PostgreSQL dışı hatada yalnız tür adı: iletisi değer taşıyabilir.
function hataOzeti(hata: unknown): string {
  const izi = vtHataIzi(hata);
  if (izi === null) return `${hata instanceof Error ? hata.name : 'Hata'}: beklenmeyen hata`.slice(0, NEDEN_SINIRI);
  const yer = izi.constraint ?? izi.table;
  return `${izi.code ?? '?'}${yer === undefined ? '' : ` ${yer}`}: ${izi.message}`.slice(0, NEDEN_SINIRI);
}

// Emir başına işleme kilidi işlem sonuna kadar tutulur; sorgu bekletmez: kilit yoklanır (en çok KILIT_BEKLEME_MS), alınamazsa false döner.
// Kilit alma hatası isteği düşürmez (alınamamış sayılır).
export async function emirKilidiniDene(db: Db, emirId: number, beklemeMs: number, gunluk: Gunluk): Promise<boolean> {
  const bitis = Date.now() + beklemeMs;
  for (;;) {
    try {
      const s = await kayitNoktasi(db, () => sorgular.emirKilidiniDene(db, emirId));
      if (s.tamam && s.deger) return true;
      if (Date.now() >= bitis) return false;
      await kayitNoktasi(db, () => sorgular.kisaBekle(db));
    } catch (hata) {
      gunluk.hata(`Arkon: emir kilidi denenemedi (emir ${emirId}); alınamamış sayıldı`, hata);
      return false;
    }
  }
}

// İsteğin dokunduğu emirlerin kilitleri Arkon kaydı ve yansıma satırı yazılmadan ÖNCE, emir kimliğine göre ARTAN sırada alınır (iki istek ters sırada
// istese de çevrim oluşmaz). Alınamayan emrin satırları yine yazılır ve bekliyor kalır. Toplam bekleme ISTEK_KILIT_BUTCESI_MS ile sınırlıdır.
async function emirKilitleriniAl(db: Db, emirler: readonly number[], gunluk: Gunluk): Promise<Set<number>> {
  const alinan = new Set<number>();
  const bitis = Date.now() + ISTEK_KILIT_BUTCESI_MS;
  for (const id of [...new Set(emirler)].sort((a, b) => a - b)) {
    if (await emirKilidiniDene(db, id, Math.max(0, Math.min(KILIT_BEKLEME_MS, bitis - Date.now())), gunluk)) alinan.add(id);
  }
  return alinan;
}

// Emrin bekleyenlerini kayıt sırasıyla işler (emir kilidi çağıranda tutulur). Öndeki geçici hatayla ya da aralığı dolmadan kalırsa ardındakilere dokunulmaz;
// öndeki geçici olmayan hatadan "hatali" olunca ardındakilere geçilir. Başlamamış emre sayım bekler ama ardındaki olayları tıkamaz: olaylar sırayla işlenir,
// başlama yazılınca bekleyen sayımlar ardındakilerden önce yazılır. Satır işi kayıt noktasındadır: okuma ve komut hatası işlemi bozmaz.
async function emrinBekleyenleriniIsle(db: Db, emirId: number, onbellek: OkumaOnbellegi, ekler?: EkToplayici, buIstek?: ReadonlySet<number>): Promise<void> {
  const satirlar = await sorgular.bekleyenYansimalar(db, emirId);
  const sira = yansimaSirasi(satirlar.map((y) => ({ ertelendi: y.son_hata === SAYIM_ERTELEME, komut: yansimaKarari(y.tur, y.govde).komut?.komut ?? null })));
  const ertelenen: sorgular.BekleyenYansima[] = [];
  let basladi: boolean | null = null;
  for (const i of sira) {
    const y = satirlar[i];
    if (y === undefined) return;
    if (y.son_hata === SAYIM_ERTELEME) {
      basladi ??= await emirBasladiMi(db, emirId);
      if (!basladi) {
        ertelenen.push(y);
        continue;
      }
    } else if (!y.uygun) {
      return;
    }
    const adim = await bekleyeniIsle(db, y, emirId, onbellek, ekler, buIstek);
    if (adim === 'dur') return;
    if (adim === 'ertelendi') {
      ertelenen.push(y);
      continue;
    }
    if (adim === 'basladi') {
      basladi = true;
      for (const e of ertelenen.splice(0)) if ((await bekleyeniIsle(db, e, emirId, onbellek, ekler, buIstek)) === 'dur') return;
    }
  }
}

// Tek bekleyen satırın denemesi. 'dur': emrin ardındakilere geçilmez; 'basladi': başlama ya da devam yazıldı.
async function bekleyeniIsle(
  db: Db, y: sorgular.BekleyenYansima, emirId: number, onbellek: OkumaOnbellegi, ekler?: EkToplayici, buIstek?: ReadonlySet<number>,
): Promise<'devam' | 'dur' | 'ertelendi' | 'basladi'> {
  try {
    return await bekleyeniDene(db, y, emirId, onbellek, ekler, buIstek);
  } finally {
    // Emri değiştirebilecek komuttan sonra durum okumaları eskir; sayım komutundan sonra eskimez.
    if (!DURUMU_DEGISTIRMEYEN_KOMUTLAR.has(yansimaKarari(y.tur, y.govde).komut?.komut ?? '')) onbellek.durumuTemizle();
  }
}

async function bekleyeniDene(
  db: Db, y: sorgular.BekleyenYansima, emirId: number, onbellek: OkumaOnbellegi, ekler?: EkToplayici, buIstek?: ReadonlySet<number>,
): Promise<'devam' | 'dur' | 'ertelendi' | 'basladi'> {
  const karar = yansimaKarari(y.tur, y.govde);
  // Aynı istekte başlama gelip bekletilen sayım yazılırsa "bekliyor" uyarısı artık doğru değildir.
  if (ekler?.get(y.cid)?.uyari === SAYIM_BEKLIYOR_UYARISI) ekler.delete(y.cid);
  let sonuc: NonNullable<YansimaSonucu>;
  try {
    const s = await kayitNoktasi(db, async (): Promise<NonNullable<YansimaSonucu>> => {
      const kisi = await onbellek.oku(`kisi:${y.kisi_id}`, () => kullaniciYukle(db, y.kisi_id));
      if (kisi === null) return { sonuc: 'reddedildi', neden: 'Yetki yok: kişi pasif ya da kullanıcı değil.' };
      return tmiKomutuYurut(db, kisi, karar, emirId, y.zaman, onbellek);
    });
    sonuc = s.tamam ? s.deger : { sonuc: 'reddedildi', neden: s.hata instanceof UygulamaHatasi ? s.hata.mesaj : 'CORE kuralı reddetti.' };
  } catch (hata) {
    if (geciciHataMi(hata)) {
      await sorgular.yansimaGecici(db, y.id, hataOzeti(hata));
      return 'dur';
    }
    if ((await sorgular.yansimaGeciciOlmayan(db, y.id, hataOzeti(hata), HATALI_DENEME)) !== 'hatali') return 'dur';
    await gecikmeliRetBildir(db, y, 'hatali', null, buIstek);
    return 'devam';
  }
  if (sonuc.sonuc === 'ertelendi') {
    await sorgular.yansimaGecici(db, y.id, SAYIM_ERTELEME);
    if (ekler && await operatorUyarisiAcik(db, 'sayim-bekliyor')) ekler.set(y.cid, { uyari: SAYIM_BEKLIYOR_UYARISI });
    return 'ertelendi';
  }
  await sorgular.yansimaSonuclandir(db, y.id, sonuc.sonuc, sonuc.neden === null ? null : sonuc.neden.slice(0, NEDEN_SINIRI));
  await gecikmeliRetBildir(db, y, sonuc.sonuc, sonuc.neden, buIstek);
  if (ekler !== undefined && (sonuc.uyari != null || sonuc.makineDolu !== undefined || sonuc.calismaDevral !== undefined || sonuc.kuralGecisi !== undefined)) {
    ekler.set(y.cid, {
      uyari: sonuc.uyari ?? null, ...(sonuc.bitenEmirId === undefined ? {} : { bitenEmirId: sonuc.bitenEmirId }),
      ...(sonuc.makineDolu === undefined ? {} : { makineDolu: sonuc.makineDolu }),
      ...(sonuc.calismaDevral === undefined ? {} : { calismaDevral: sonuc.calismaDevral }),
      ...(sonuc.kuralGecisi === undefined ? {} : { kuralGecisi: sonuc.kuralGecisi }),
    });
  }
  return sonuc.sonuc === 'yazildi' && karar.komut?.komut === 'basla-ya-da-devam' ? 'basladi' : 'devam';
}

async function gecikmeliRetBildir(db: Db, y: sorgular.BekleyenYansima, sonuc: string, neden: string | null, buIstek?: ReadonlySet<number>): Promise<void> {
  const ileti = gecikmeliSayimReddi(y.tur, sonuc, neden, buIstek?.has(y.kayit_id) === true);
  if (ileti !== null) await sorgular.iletiEkle(db, SUNUCU_KAYNAGI, tmiRetIletisi(y, ileti));
}

async function emirBasladiMi(db: Db, emirId: number): Promise<boolean> {
  const okuma = await kayitNoktasi(db, () => emirOzeti(db, emirId));
  return okuma.tamam && okuma.deger !== null && okuma.deger.durum !== 'planli';
}

// Emrin tüm işlemesi her hatayı yakalayan sargıdadır: kilit sonrası ne olursa olsun Arkon kaydı ve bekliyor satırı düşmez.
// Geri alınan işlemenin nedeni bekleyen satırlara yazılır, yoksa satır nedensiz bekler ve yansıma listesinde kimse göremez.
// Kalan sınır: kayıt noktası geri alınamazsa (bağlantı koptu) işlem ölür; neden de yazılamaz.
async function korumaliIsle(
  db: Db, emirId: number, ekler?: EkToplayici, onbellek: OkumaOnbellegi = okumaOnbellegiKur(), buIstek?: ReadonlySet<number>,
): Promise<void> {
  let hata: unknown = null;
  try {
    const s = await kayitNoktasi(db, () => emrinBekleyenleriniIsle(db, emirId, onbellek, ekler, buIstek));
    if (!s.tamam) hata = s.hata;
  } catch (e) {
    hata = e;
  }
  if (hata === null) return;
  try {
    await kayitNoktasi(db, () => sorgular.bekleyenlereNedenYaz(db, emirId, hataOzeti(hata), SAYIM_ERTELEME));
  } catch {
    // işlem kullanılamaz: yazılacak yer yok
  }
}

// Arka plan işinin turu: aralığı dolmuş bekleyeni olan en eski emirler; kilidi başkası tutuyorsa atlanır (beklenmez).
// İstek başka emirlerin birikmişini işlemez (operatörün isteği onları beklemesin); bu tur işler. Dış hata zamanlayıcının kaydına düşer.
export async function bekleyenleriYinele(db: Db, gunluk: Gunluk): Promise<void> {
  const adaylar = await kayitNoktasi(db, () => sorgular.bekleyenEmirler(db, SUPURME_EMIR_SAYISI));
  if (!adaylar.tamam) throw adaylar.hata;
  for (const id of adaylar.deger) {
    if (!(await emirKilidiniDene(db, id, 0, gunluk))) continue;
    await korumaliIsle(db, id);
  }
}

// 3689-2: iş emri paketinde ilk parça kapısı paketin firstPiece alanından değil adımın kaynağından (Kalite Merkezi planı, yoksa rota) okunur.
async function paketIlkParcaKaynagi(db: Db, onbellek: OkumaOnbellegi, paketId: unknown): Promise<boolean | undefined> {
  const isEmriId = typeof paketId === 'string' ? paketIsEmri(paketId) : null;
  return isEmriId === null ? undefined : (await adimIlkParcaSecimi(db, onbellek, isEmriId)) !== 'yok';
}

async function istekPaketi(db: Db, istek: unknown): Promise<unknown> {
  const paketId = istek !== null && typeof istek === 'object' ? (istek as Record<string, unknown>)['pkgId'] : undefined;
  return typeof paketId === 'string' && paketId !== '' ? (await belgeBul(db, 'pkgs', paketId))?.govde : undefined;
}

// 798: numune isteği Kalite Merkezi'nin numunesidir. Yeni (açık) istekte numune aynı işlemde açılır, bağı (`kmNumune`) ve ilk parça damgası
// isteğe yazılır; açılamazsa (bağsız plan, emir yok, Kalite Merkezi reddi) istek yine yazılır, nedeni `kmUyari`'dadır (796 a). Karar:
// ilk parça numunesinde Arkon kararı reddedilir (789-2a, karar Kalite Merkezi'nin ilk parça kararıdır); öteki numunede karar Kalite
// Merkezi'ne yazılır, onun reddi (ikinci karar, ölçümsüz ret) yazımı durdurur. Kararı vereni belgeRoluReddi kalite ve yöneticiyle sınırlar.
// 2131: karar Kalite Merkezi'nde retde NCR açar (numuneKarariVer), parçaya ve periyodik ret kapısındaki sayıma yansır (numuneKarariniYansit).
async function istegiKmyeBagla(db: Db, kullanici: Kullanici, kimlik: string, istek: unknown, onceki: unknown): Promise<unknown> {
  if (onceki === undefined) {
    const plan = istekKmPlani(istek, await istekPaketi(db, istek), await paketIlkParcaKaynagi(db, okumaOnbellegiKur(), (istek as Record<string, unknown> | null)?.['pkgId']));
    if (plan.ilkParca && istekKarari(istek, undefined) !== null) throw yetkiYok(ILETILER.ilkParcaKmde);
    let govde: unknown = plan.ilkParca ? { ...(istek as object), ilkParca: true } : istek;
    // Kararlı açılan istek (eski kayıt biçimi) Kalite Merkezi numunesi açmaz.
    if (plan.km === null || !acikIstekMi(istek)) return kmUyarisiniYaz(govde, onceki, plan.km === null ? plan.uyari : null);
    const emirId = await paketinUretimEmri(db, (istek as Record<string, unknown>)['pkgId']);
    if (emirId === null) return kmUyarisiniYaz(govde, onceki, KM_UYARILARI.numuneAcilmadi);
    const km = plan.km;
    const acilan = await kayitNoktasi(db, () => numuneIste(db, kullanici.id, {
      uretimEmriId: emirId, opNo: km.opNo, balonlar: km.balonlar, neden: km.neden, ...(km.parcaSayisi === null ? {} : { parcaSayisi: km.parcaSayisi }),
    }));
    if (!acilan.tamam) return kmUyarisiniYaz(govde, onceki, `${KM_UYARILARI.numuneAcilmadi} ${acilan.hata.message}`);
    govde = { ...(govde as object), kmNumune: acilan.deger.id, kmOlculen: 0 };
    return kmUyarisiniYaz(govde, onceki, plan.uyari);
  }
  const karar = istekKarari(istek, onceki);
  if (karar === null) return istek;
  if (alanOku(onceki, 'ilkParca') === true) throw yetkiYok(ILETILER.ilkParcaKmde);
  const kmNumune = alanOku(onceki, 'kmNumune');
  if (typeof kmNumune !== 'number') return istek;
  const not = alanOku(istek, 'note');
  await numuneKarariVer(db, kullanici, kmNumune, karar, typeof not === 'string' && not.trim() !== '' ? not.trim() : null);
  const uyari = await numuneKarariniYansit(db, kullanici.id, kimlik, alanOku(onceki, 'pkgId'), karar, kmNumune);
  return uyari === null ? istek : kmUyarisiniYaz(istek, onceki, uyari);
}

// 2131-3 a: kararı verilen fiziksel numune stokta hatta döner ya da redde geçer; teslimi olmayan numunede stok neden döner, karar durmaz.
// 2131-2 a: periyodik ret kapısı açıksa (bu numuneden önceki son periyodik karar ret) bu karar karar bekleyen sayımı kapatır. İlk parça
// numunesinin (kmNumune null) sayımı ilk parça kararınındır. Kapanmış emirde sayım yazılamaz; karar yine yazılır (kayıt noktası).
async function numuneKarariniYansit(db: Db, kisiId: number, kimlik: string, paketId: unknown, karar: 'onay' | 'ret' | 'sapma', kmNumune: number | null): Promise<string | null> {
  await kayitNoktasi(db, () => numuneKarariYansit(db, { kaynakKimligi: numuneTeslimKaynagi(kimlik), karar, kisiId }));
  if (kmNumune === null || typeof paketId !== 'string' || paketId === '') return null;
  const emirId = await periyodikRetKapisi(db, paketId, kmNumune);
  if (emirId === null) return null;
  const isEmriId = paketIsEmri(paketId);
  const s = await kayitNoktasi(db, async () => {
    // 4901: ilk parça kapısı da açıksa bekleyen, ilk parça kararınındır. Kapı emir kilidinden sonra okunur: aynı anda verilen ilk parça
    // kararıyla ikisi de ötekini bekleyip parçayı ortada bırakmaz.
    const bekleyen = await kararBekleyenAdimlariKilitle(db, emirId, isEmriId);
    if (karar !== 'ret' && bekleyen.length > 0 && (await acikIlkParcaKapisi(db, paketId, okumaOnbellegiKur())) !== null) return KM_UYARILARI.ilkParcaBekliyor;
    return (await kararliSayimiSonuclandir(db, kisiId, emirId, karar === 'ret' ? 'ret' : 'onay', isEmriId)).uyari ?? null;
  });
  return s.tamam ? s.deger : null;
}

// İlk parça raporu için: adımların yeniden ilk parça istenme anı, verilen sırayla.
export async function yenidenIlkParcaAnlari(db: Db, isEmriIdler: readonly number[]): Promise<(string | null)[]> {
  const anlar: (string | null)[] = [];
  for (const id of isEmriIdler) {
    const an = yenidenIlkParcaAni((await sorgular.belge(db, 'pkgs', isEmriPaketKimligi(id)))?.govde);
    anlar.push(an === null ? null : new Date(an).toISOString());
  }
  return anlar;
}

// Karar bekleyen adımların kapıları (Kalite Merkezi ilk parça kararı ve bekleyenler listesi). İlk parça kapısı yalnız periyodik ret açıkken
// okunur; değilse bekleyen zaten ilk parça kararınındır.
export async function adimKapilari(db: Db, adimlar: readonly { uretimEmriId: number; isEmriId: number | null }[]): Promise<{ periyodikRet: boolean; ilkParca: boolean }[]> {
  const kimlik = (a: { uretimEmriId: number; isEmriId: number | null }) => (a.isEmriId === null ? emirPaketKimligi(a.uretimEmriId) : isEmriPaketKimligi(a.isEmriId));
  const paketler = await sorgular.numuneliAdimPaketleri(db, [...new Set(adimlar.map(kimlik))]);
  const onbellek = okumaOnbellegiKur();
  const sonuc: { periyodikRet: boolean; ilkParca: boolean }[] = [];
  for (const a of adimlar) {
    const retli: string[] = [];
    for (const p of paketler) if (p.adimPaketi === kimlik(a) && (await periyodikRetKapisi(db, p.paketId, null)) !== null) retli.push(p.paketId);
    let ilkParca = retli.length === 0;
    for (const p of retli) ilkParca ||= (await acikIlkParcaKapisi(db, p, onbellek)) !== null;
    sonuc.push({ periyodikRet: retli.length > 0, ilkParca });
  }
  return sonuc;
}

// Kapı açıksa paketin emri döner. Kalite Merkezi emrin son numunelerini verir (sınırlı); son periyodik karar onların içindedir.
async function periyodikRetKapisi(db: Db, paketId: string, haric: number | null): Promise<number | null> {
  const periyodik = periyodikNumuneler(await sorgular.paketIstekleri(db, paketId));
  if (periyodik.size === 0) return null;
  const emirId = await paketinUretimEmri(db, paketId);
  if (emirId === null) return null;
  return periyodikRetAcik(periyodik, await emirNumuneleri(db, emirId), haric) ? emirId : null;
}

// 798, 796 a: tezgah ölçümü Kalite Merkezi'nin ölçüm kaydına operatörün (kalite ve yöneticide kalitenin) ölçümü olarak yazılır. Bağsız
// ölçü ya da Kalite Merkezi reddi sonucu durdurmaz: ölçü Arkon'da kalır, nedeni `kmUyari`'dadır.
async function tezgahOlcumunuKmyeYaz(db: Db, kullanici: Kullanici, rol: ArkonRolu, kimlik: string, govde: unknown, onceki: unknown): Promise<unknown> {
  const paket = await belgeBul(db, 'pkgs', kimlik);
  const { gruplar, bagsiz } = kmOlcumGruplari(paket?.govde, alanOku(govde, 'meas'), alanOku(onceki, 'meas'));
  if (gruplar.length === 0 && bagsiz === 0) return kmUyarisiniYaz(govde, onceki, undefined);
  const emirId = gruplar.length === 0 ? null : await paketinUretimEmri(db, kimlik);
  if (gruplar.length > 0 && emirId === null) return kmUyarisiniYaz(govde, onceki, KM_UYARILARI.olcumYazilmadi('üretim emri yok'));
  const kaynak = olcumKaynagi(rol);
  const makineId = gruplar.length === 0 ? null : await paketinMakinesi(db, kimlik);
  // Silinmiş aletin kimliği yazılamaz: ölçü aletsiz yazılır, kaybolmaz.
  const aletler = gruplar.some((x) => x.olcumler.some((o) => o.aletId !== undefined)) ? new Set((await aletKimlikleri(db)).map((a) => a.id)) : new Set<number>();
  for (const grup of gruplar) {
    const yazilan = await kayitNoktasi(db, () => olcumYaz(db, kullanici.id, kaynak, {
      uretimEmriId: emirId!, ...paketAdimi(kimlik), olcumler: grup.olcumler.map(({ aletId, ...o }) => (aletId !== undefined && aletler.has(aletId) ? { ...o, aletId } : o)), ...(grup.parcaSayisi === null ? {} : { parcaSayisi: grup.parcaSayisi }),
    }, { makineId, aletDenetimsiz: true }));
    if (!yazilan.tamam) return kmUyarisiniYaz(govde, onceki, KM_UYARILARI.olcumYazilmadi(yazilan.hata.message));
  }
  return kmUyarisiniYaz(govde, onceki, bagsiz > 0 ? KM_UYARILARI.bagsizOlcu(bagsiz) : null);
}

const olcumKaynagi = (rol: ArkonRolu): KmOlcumKaynagi => (KALITE_KARARI_ROLLERI.includes(rol) ? 'kalite' : 'operator');

// 798: terminalin ortak kalite formu numunenin ölçüsünü buradan yazar; ölçüm Kalite Merkezi'nin kaydıdır (olcumYaz, numuneyle).
// Yazabilen, numune isteğini yazabilen roldür (operatör de ölçer; kaynak rolden). İstek ölçülüyor olur ve ölçülen balon sayısını taşır.
export async function numuneOlcumuYaz(
  db: Db, kullanici: Kullanici, kimlik: string, g: { olcumler: KmOlcumVerisi['olcumler']; parcaSayisi?: number | undefined; kaynak: string },
): Promise<{ tamam: true }> {
  const rol = await rolGerekli(db, kullanici);
  yazabilirMi('requests', kimlik, rol, 'yaz');
  const mevcut = await sorgular.surumKilitle(db, 'requests', kimlik);
  const guncel = mevcut === null ? null : await sorgular.belge(db, 'requests', kimlik);
  if (guncel === null) throw bulunamadi(ILETILER.numuneYok);
  await kapsaminda(db, kullanici, 'requests', kimlik, undefined);
  const kmNumune = alanOku(guncel.govde, 'kmNumune');
  if (typeof kmNumune !== 'number') throw dogrulama(ILETILER.kmNumuneYok, 'kimlik');
  const paketId = alanOku(guncel.govde, 'pkgId');
  const emirId = await paketinUretimEmri(db, paketId);
  if (emirId === null) throw dogrulama(ILETILER.kmNumuneYok, 'kimlik');
  await olcumYaz(db, kullanici.id, olcumKaynagi(rol), {
    uretimEmriId: emirId, numuneId: kmNumune, ...paketAdimi(paketId), olcumler: g.olcumler, ...(g.parcaSayisi === undefined ? {} : { parcaSayisi: g.parcaSayisi }),
  }, { makineId: await paketinMakinesi(db, paketId) });
  const numune = await numuneOku(db, kmNumune);
  const govde = kmKarariniAynala(guncel.govde, { numune: { karar: null, olculen: new Set(numune.olcumler.map((o) => o.balonId)).size }, ilkParcaKarari: null });
  if (govde === null) return { tamam: true };
  await sorgular.belgeYaz(db, 'requests', kimlik, govde, yeniSurum(mevcut, Date.now()), kullanici.id);
  await sorgular.iletiEkle(db, g.kaynak, { type: '$db', store: 'requests', id: kimlik });
  await gunlugeYaz(db, kullanici, g.kaynak, gunlukSatirlari('requests', kimlik, guncel.govde, govde, true, false));
  return { tamam: true };
}

// 798: Kalite Merkezi'nde verilen karar (numune kararı; ilk parça numunesinde ilk parça kararı) ve orada girilen ölçü açık Arkon isteğine
// aynalanır; terminal bekleyen numunesini kapatır ve operatöre sonuç gider ('sample-result'). Kayıt, kararı yazan kişi bilinmediği için
// isteği son değiştirenle yazılır; kararı vereni `decidedBy` taşır.
const AYNA_SINIRI = 100;
export async function kmKararlariniAynala(db: Db): Promise<void> {
  const adaylar = await sorgular.kmAcikIstekler(db, AYNA_SINIRI);
  if (adaylar.length === 0) return;
  const isEmirleri = adaylar.flatMap((a) => (alanOku(a.govde, 'ilkParca') === true ? [paketIsEmri(alanOku(a.govde, 'pkgId'))] : [])).filter((id): id is number => id !== null);
  const emirler = adaylar.flatMap((a) => (alanOku(a.govde, 'ilkParca') === true && paketIsEmri(alanOku(a.govde, 'pkgId')) === null ? [paketEmri(alanOku(a.govde, 'pkgId'))] : [])).filter((id): id is number => id !== null);
  const adimKararlari = await adimIlkParcaKararlari(db, isEmirleri);
  const emirKararlari = await ilkParcaKararlari(db, emirler);
  for (const aday of adaylar) {
    const guncel = aday;
    const kmNumune = alanOku(guncel.govde, 'kmNumune');
    const okunan = typeof kmNumune === 'number' ? await kayitNoktasi(db, () => numuneOku(db, kmNumune)) : null;
    const numune = okunan?.tamam === true ? okunan.deger : null;
    const paketId = alanOku(guncel.govde, 'pkgId');
    const isEmriId = paketIsEmri(paketId);
    const emirId = paketEmri(paketId);
    const fai = isEmriId !== null ? adimKararlari.get(isEmriId) : emirId !== null ? emirKararlari.get(emirId) : undefined;
    let govde = kmKarariniAynala(guncel.govde, {
      numune: numune === null ? null : { karar: numune.karar, olculen: new Set(numune.olcumler.map((o) => o.balonId)).size },
      ilkParcaKarari: fai === undefined || (fai.karar !== 'onay' && fai.karar !== 'ret') ? null : { karar: fai.karar, zaman: fai.zaman },
    });
    if (govde === null) continue;
    const karar = istekKarari(govde, guncel.govde);
    if (karar !== null) {
      const uyari = await numuneKarariniYansit(db, aday.degistirenId, aday.kimlik, paketId, karar, alanOku(guncel.govde, 'ilkParca') === true || typeof kmNumune !== 'number' ? null : kmNumune);
      if (uyari !== null) govde = kmUyarisiniYaz(govde, guncel.govde, uyari) as typeof govde;
    }
    await sorgular.belgeYaz(db, 'requests', aday.kimlik, govde, yeniSurum(aday.surum, Date.now()), aday.degistirenId);
    await sorgular.iletiEkle(db, SUNUCU_KAYNAGI, { type: '$db', store: 'requests', id: aday.kimlik });
    if (!acikIstekMi(govde)) {
      await sorgular.iletiEkle(db, SUNUCU_KAYNAGI, { type: 'sample-result', reqId: aday.kimlik, id: paketId, no: govde['no'], status: govde['status'], machine: govde['machine'] });
    }
  }
}

const paketAdimi = (paketId: unknown): { isEmriId?: number; parti?: number } => {
  const p = paketParcasi(paketId);
  return p === null ? {} : { isEmriId: p.isEmriId, ...(p.no === null ? {} : { parti: p.no }) };
};

// Paketin makinesi; paket yalnız istasyonu söylüyorsa istasyonun tek makinesi, yoksa boş.
async function paketinMakinesi(db: Db, paketId: unknown): Promise<number | null> {
  const konum = typeof paketId === 'string' ? await sorgular.paketKonumu(db, paketId) : null;
  if (konum === null) return null;
  const makineler = await aktifMakineler(db);
  if (konum.mc !== null && konum.mc !== '') return makineler.find((m) => m.kod === konum.mc)?.id ?? null;
  const istasyon = (await istasyonlar(db, { pasiflerDahil: true })).find((i) => i.kod === konum.machine);
  const adaylar = istasyon === undefined ? [] : makineler.filter((m) => m.istasyonId === istasyon.id);
  return adaylar.length === 1 ? adaylar[0]!.id : null;
}

async function paketinUretimEmri(db: Db, paketId: unknown): Promise<number | null> {
  const isEmriId = paketIsEmri(paketId);
  return isEmriId === null ? paketEmri(paketId) : ((await isEmriOzeti(db, isEmriId))?.uretimEmriId ?? null);
}

// B-006 (kullanıcı kararları 129, 131 b): Başlat serbesttir; ilk parça normal sayılır, kalite kararına kadar ondan sonraki sağlam sayım
// karar bekleyen sayılır (dönen adet). Karar Kalite Merkezi'nindir (229 a, denetim #12: emrin son kararı onay değilse bekler; ret sonrası
// da bekler, 136 a); Arkon'daki kalite Kabul/Red'i bu kararı yazar (564 5 a, ilkParcaKarariniYaz), tezgah ölçümü kapıyı kapatmaz. Kural `kurallar.ts kararBekleyenAdet`; yeniden ilk parça (hazırlık kararı)
// beklenirken sayım reddedilir (VARSAYIM: 131 b ilk ilk parçanın kararıdır), tabanı hazırlık kararının damgasıdır, kapanışı kararın ardından
// gelen Kalite Merkezi onayıdır (`yenidenIlkParcaAcik`).
async function sayimKapisi(db: Db, satir: Readonly<Record<string, unknown>>, onbellek: OkumaOnbellegi): Promise<number> {
  const ilk = await ilkParcaKapisi(db, satir, onbellek);
  return ilk > 0 ? ilk : periyodikNumuneKapisi(db, satir, onbellek);
}

// 2131-2 a: periyodik numunenin son kararı ret ise sağlam sayımın tamamı karar bekler (ilk parça payı yoktur); emri olmayan pakette kapı yok.
async function periyodikNumuneKapisi(db: Db, satir: Readonly<Record<string, unknown>>, onbellek: OkumaOnbellegi): Promise<number> {
  const paketId = satir['pkgId'], delta = satir['delta'];
  if (typeof paketId !== 'string' || paketId === '' || satir['kind'] !== 'good' || typeof delta !== 'number' || delta <= 0) return 0;
  return (await onbellek.oku(`periyodik-ret:${paketId}`, () => periyodikRetKapisi(db, paketId, null))) === null ? 0 : delta;
}

// Paketin ilk parça kapısı ve son kararı; kapısı olmayan pakette null.
async function paketinIlkParcaKapisi(db: Db, paketId: string, onbellek: OkumaOnbellegi) {
  // Yalnız kayıtlı paket: tablet taslak paketi göstermez (arkon/web/src/data/tmi-plan.ts operatoreAcik), TMI'den taslak kurmak emri okurdu.
  const paket = await onbellek.oku(`belge:pkgs:${paketId}`, () => sorgular.belge(db, 'pkgs', paketId));
  const olculer = ilkParcaOlculeri(paket?.govde, await paketIlkParcaKaynagi(db, onbellek, paketId));
  if (olculer.length === 0) return null;
  const emirId = await paketinUretimEmri(db, paketId);
  // Emri olmayan paketin sayımı TMI'ye yansımaz ve Kalite Merkezi kararı olamaz: iki kapı da yoktur.
  if (emirId === null) return null;
  // 744 a: iş emri paketinde karar ve seçim adımındır (rotada "yok" ise kapı yoktur); emir paketinde emrin kararıdır.
  const isEmriId = paketIsEmri(paketId);
  if (isEmriId !== null && (await adimIlkParcaSecimi(db, onbellek, isEmriId)) === 'yok') return null;
  const karar = isEmriId === null ? (await ilkParcaKararlari(db, [emirId])).get(emirId) : (await adimIlkParcaKararlari(db, [isEmriId])).get(isEmriId);
  return { paket, karar };
}
async function acikIlkParcaKapisi(db: Db, paketId: string, onbellek: OkumaOnbellegi) {
  const kapi = await paketinIlkParcaKapisi(db, paketId, onbellek);
  return kapi !== null && kapi.karar?.karar !== 'onay' ? kapi : null;
}

async function ilkParcaKapisi(db: Db, satir: Readonly<Record<string, unknown>>, onbellek: OkumaOnbellegi): Promise<number> {
  const paketId = satir['pkgId'];
  if (typeof paketId !== 'string' || paketId === '' || !ilkParcaSayimiAsildi(satir, ILK_PARCA_ADEDI)) return 0;
  const kapi = await paketinIlkParcaKapisi(db, paketId, onbellek);
  if (kapi === null) return 0;
  const { paket, karar } = kapi;
  const cid = typeof satir['cid'] === 'string' ? satir['cid'] : null;
  const sayilan = await sorgular.parcaSaglami(db, paketId, cid);
  if (karar?.karar !== 'onay') return kararBekleyenAdet(satir, sayilan);
  const sorulur = ilkParcaYenidenSorulur((await onbellek.oku('belge:kv:policy', () => sorgular.belge(db, 'kv', 'policy')))?.govde);
  if (sorulur && yenidenIlkParcaAcik(paket?.govde, karar) && ilkParcaSayimiAsildi(satir, sayilan - yenidenIlkParcaTabani(paket?.govde))) {
    throw cakisma(ILETILER.ilkParcaYeniden);
  }
  return 0;
}

// Denetim #34: pakette kayıtlı merkez çizimi yayında yeni revizyona geçtiyse ya da yayından kalktıysa iş başlatılmaz ve sürdürülmez;
// duraklatma, durdurma ve bitirme serbesttir (yarım işi kapatmak kayıp üretir). Yerel dosya merkeze bağlı olmadığından sorulmaz.
// Elle onay (2893-2 b, onay: onaylanan sürüm; onay yoksa undefined) başlatmayı ve sürdürmeyi açar; onaydan sonra yeni revizyon
// yayınlanırsa geçmez (Atölye, 2893). Onay kaldırılınca sonraki sürdürme reddedilir; çalışan iş kesilmez (kapı yalnız 'running'te).
async function cizimRevizyonuKapisi(db: Db, satir: Readonly<Record<string, unknown>>, onbellek: OkumaOnbellegi, onay?: string | null): Promise<void> {
  const paketId = satir['pkgId'];
  if (satir['state'] !== 'running' || typeof paketId !== 'string' || paketId === '') return;
  const paket = await onbellek.oku(`belge:pkgs:${paketId}`, () => sorgular.belge(db, 'pkgs', paketId));
  const dosyalar = paketMerkezDosyalari(paket?.govde);
  if (dosyalar.length === 0) return;
  const yayinda = new Map<number, string | null>();
  for (const { belgeId } of dosyalar) {
    if (!yayinda.has(belgeId)) yayinda.set(belgeId, (await yayindakiBelgeDosyasi(db, belgeId))?.ozet ?? null);
  }
  if (onay !== undefined && cizimOnayiGecer(onay, dosyalar, yayinda)) return;
  const ret = cizimRevizyonuReddi(dosyalar, yayinda);
  if (ret !== null) throw cakisma(ret);
}

// Kod, kaydın zamanındaki sahibine çözülür: tablet çevrimdışıyken kod değişse de kayıt eski kodun istasyonuna bağlanır (kırpma, büyük harf
// ve kod geçmişi istasyonlar modülündedir). Aynı zamanlı satırlar tek çağrıdadır ve bir zaman ilk gerektiğinde çözülür: reddedilen satırdan
// sonrakiler için okuma yapılmaz. Kodsuz satır okuma yapmaz.
function konumKimlikCozucu(db: Db, sutunlar: readonly (KayitSutunlari | null)[]): (s: KayitSutunlari) => Promise<KonumKimlikleri> {
  const gruplar = new Map<number, { istasyon: Set<string>; merkez: Set<string> }>();
  for (const s of sutunlar) {
    if (s === null || (s.makine === null && s.isMerkezi === null)) continue;
    const g = gruplar.get(s.zaman.getTime()) ?? { istasyon: new Set<string>(), merkez: new Set<string>() };
    if (s.makine !== null) g.istasyon.add(s.makine);
    if (s.isMerkezi !== null) g.merkez.add(s.isMerkezi);
    gruplar.set(s.zaman.getTime(), g);
  }
  const cozulen = new Map<number, [Map<string, number>, Map<string, number>]>();
  return async (s) => {
    const an = s.zaman.getTime();
    const g = gruplar.get(an);
    if (g === undefined) return { istasyonId: null, isMerkeziId: null };
    let haritalar = cozulen.get(an);
    if (haritalar === undefined) {
      const zaman = new Date(an);
      haritalar = [await eskiKoddanKimlikCoz(db, 'istasyon', [...g.istasyon], zaman), await eskiKoddanKimlikCoz(db, 'is_merkezi', [...g.merkez], zaman)];
      cozulen.set(an, haritalar);
    }
    return konumKimlikleri(s, ...haritalar);
  };
}

// Parça paketinin adedi ve parça sayısı plandaki parçadandır (istek başına paket başına bir okuma); parça plandan kalktıysa null.
// Başlatmada paketin yayın durumu da buradan okunur.
function parcaOkuyucu(db: Db) {
  const paketler = new Map<string, Record<string, unknown> | null>();
  const paket = async (kimlik: string) => {
    if (!paketler.has(kimlik)) paketler.set(kimlik, await isEmriTaslagi(db, kimlik));
    return paketler.get(kimlik) ?? null;
  };
  return {
    bilgi: async (kimlik: string) => ((await paket(kimlik))?.['tmi'] as { parca?: { no: number; adet: number; toplam: number; lot?: { sira: number; toplam: number } } } | undefined)?.parca ?? null,
    // Paketin Hazırlık durumu (draft, review, published…): kayıtlı paketinki; kaydı yoksa TMI taslağınınki (bölünmüş işin parçası
    // bütünün yayınıyla açılır, `parcaYayini`).
    durum: async (kimlik: string): Promise<PaketYayini> => {
      const kayitli = await sorgular.belge(db, 'pkgs', kimlik);
      if (kayitli !== null) return { status: alanOku(kayitli.govde, 'status'), version: alanOku(kayitli.govde, 'version'), publishedAt: alanOku(kayitli.govde, 'publishedAt') };
      const taslak = await paket(kimlik);
      return { status: taslak?.['status'], version: taslak?.['version'], publishedAt: taslak?.['publishedAt'] };
    },
  };
}

// Bildirim ve bant aynı alıcı kuralını kullanır; ileti kayıtla aynı işlemde yazılır, kayıt reddedilirse ikisi de gitmez. Kimseye
// ulaşmayan ileti yazılmaz: terminal onu gönderilmiş gösteremez.
async function cagriIletisiGonder(
  db: Db, kullanici: Kullanici, govde: Record<string, unknown>, sinir: KapsamSiniri | null, kaynak: string, alan: string,
): Promise<void> {
  const cagriNo = govde['callId'];
  const simdi = Date.now();
  const c = cagriIletisi(govde, typeof cagriNo === 'string' ? await sorgular.cagriAsamalari(db, cagriNo) : [], simdi);
  if ('ret' in c) {
    // Kapanışın notu gönderilemese de çağrı kapanır.
    if (govde['phase'] === 'done') return;
    throw c.ret === 'cagriIletisiMetni' ? dogrulama(ILETILER[c.ret], alan) : cakisma(ILETILER[c.ret]);
  }
  if (sinir !== null) await sinir.reddet(kayitKonumu(c.acilis));
  const bildir = (kisiler?: readonly number[]): Promise<number> => ekipCagrisiBildir(db, {
    ...c.cagri, not: c.metin, cagriKimligi: `${c.cagri.cagriKimligi}:${String(govde['cid'])}`, haric: kullanici.id, ...(kisiler === undefined ? {} : { kisiler }),
  });
  // Üstlenen artık giriş yapamıyorsa ya da iletiyi yazan kendisiyse ileti ekibe düşer.
  const ustleneneGitti = c.ustlenenler.length > 0 && await bildir(c.ustlenenler) > 0;
  if (!ustleneneGitti && c.bildirilir && await bildir() === 0 && !c.kapandi) throw cakisma(ILETILER.cagriAlicisiYok);
  const { machine = null, mc = null, wc = null } = c.acilis;
  // Bağlantı gelince giden ileti yazıldığı saatle görünür; ileri saatli cihazın iletisi şimdidir.
  await sorgular.iletiEkle(db, kaynak, {
    type: 'call-msg', t0: Number(c.cagri.cagriKimligi), k: c.cagri.ekip, machine, mc, wc, by: kullanici.ad, text: c.metin, at: typeof govde['at'] === 'number' ? Math.min(simdi, govde['at']) : simdi,
    alici: ustleneneGitti ? c.ustlenenler.map(String) : [], ...(c.kapandi ? { kapandi: true } : {}),
  });
}

// "Çağrıyı aldı" iletisini yalnız sunucu, üstlenme kaydıyla aynı işlemde yayar: terminal reddedilen üstlenmeyi görmez, ad oturumdandır.
const cagriAmiri = async (db: Db, kullanici: Kullanici): Promise<boolean> =>
  cagriAmiriMi((await kisilerinRolIslemleri(db, kullanici.id)).get(kullanici.id) ?? [], kullanici.islemler);
async function cagriUstlen(db: Db, kullanici: Kullanici, govde: Record<string, unknown>, sinir: KapsamSiniri | null, kaynak: string): Promise<void> {
  const cagriNo = govde['callId'];
  const u = cagriUstlenmesi(govde, typeof cagriNo === 'string' ? await sorgular.cagriAsamalari(db, cagriNo) : [], await cagriAmiri(db, kullanici));
  if ('ret' in u) throw cakisma(ILETILER[u.ret]);
  if (u.ekipSorulur && (u.ekip === null || !await cagriEkibindeMi(db, u.ekip, kullanici.id))) throw yetkiYok(ILETILER.cagriEkibiDegil);
  if (sinir !== null) await sinir.reddet(kayitKonumu(u.acilis));
  await sorgular.iletiEkle(db, kaynak, { type: 'call-ack', machine: u.acilis['machine'] ?? null, t0: Number(cagriNo), who: kullanici.ad });
}

export async function kayitEkle(
  db: Db, kullanici: Kullanici, tur: ArkonKayitTuru, satirlar: readonly Record<string, unknown>[], kaynak: string, gunluk: Gunluk,
): Promise<KayitEkleCevabi> {
  const rol = await rolGerekli(db, kullanici);
  const sinir = KONUMLU_KAYITLAR.has(tur) ? await kapsamSiniri(db, kullanici) : null;
  // Kilitler kayıt yazılmadan önce alınır (kimlik sırasıyla); alınamayan emrin satırları bekliyor kalır.
  const kararlar = YANSIYAN_KAYITLAR.has(tur) ? satirlar.map((s) => yansimaKarari(tur, s)) : [];
  const isEmriEmirleri = await isEmirlerininEmirleri(db, satirlar, gunluk);
  const kararinEmri = (k: YansimaKarari): number | null => k.emirId ?? (k.isEmriId === null ? null : isEmriEmirleri.get(k.isEmriId)?.emirId ?? null);
  const okunamadi = (k: YansimaKarari): boolean => k.isEmriId !== null && !isEmriEmirleri.has(k.isEmriId);
  const { zorunlu: planZorunlu, planlar, parcaPlanlari } = await baslatilacaklarinPlani(db, tur, satirlar, isEmriEmirleri);
  const parcalar = parcaOkuyucu(db);
  const onbellek = okumaOnbellegiKur();
  const kilitli = await emirKilitleriniAl(db, kararlar.flatMap((k) => kararinEmri(k) ?? []), gunluk);
  let eklenen = 0;
  const yazilanlar: number[] = [];
  const yazilanCidler = new Set<string>();
  // Yazılan kayıtların istasyonları iletiyle gider ki terminal yalnız kendi istasyonunun kaydında yeniden okusun (1747);
  // istasyonsuz kayıt varsa liste gönderilmez, herkes okur.
  const makineler = new Set<string>();
  let makinesiz = false;
  const ekler: EkToplayici = new Map();
  const simdi = Date.now();
  const tumSutunlar = satirlar.map((s) => kayitSutunlari(s, simdi));
  const kimlikCoz = konumKimlikCozucu(db, tumSutunlar);
  for (const [sira, satir] of satirlar.entries()) {
    const ret = kayitReddi(tur, satir);
    if (ret !== null) throw dogrulama(ILETILER[ret], ret === 'gunlukSunucu' ? 'tur' : `satirlar.${sira}.${ret === 'hazirliktaSayim' ? 'state' : 'src'}`);
    if (baskasininKaydi(satir, kullanici.id)) throw yetkiYok(ILETILER.kayitSahibi);
    const rolRet = kayitRoluReddi(tur, satir, rol);
    if (rolRet === 'rolYetmez') throw yetkiYok(ILETILER.kayitRolYetmez);
    if (rolRet !== null) throw dogrulama(ILETILER.olcumKaynagi, `satirlar.${sira}.src`);
    const bicim = kayitBicimiHatasi(satir);
    if (bicim !== null) throw dogrulama(bicim.ileti, `satirlar.${sira}.${bicim.alan}`);
    // İş emri paketinin kaydında emir numarası kapsamda aranmaz (kurallar.ts `paketNoKonumu`): numara iş emrininki olmalı.
    const isEmriId = paketIsEmri(satir['pkgId']);
    const no = satir['orderNo'];
    const bag = isEmriId === null ? undefined : isEmriEmirleri.get(isEmriId);
    if (typeof no === 'string' && no !== '' && bag !== undefined && bag?.emirNo !== no) throw dogrulama(ILETILER.isEmriNo, `satirlar.${sira}.orderNo`);
    const parca = paketParcasi(satir['pkgId']);
    const plan = parca?.no == null ? planlar.get(isEmriId ?? -1) : parcaPlanlari.get(String(satir['pkgId'])) ?? planlar.get(parca.isEmriId);
    if (isEmriId !== null && planBaslatmaReddi(tur, satir, bag?.durum ?? null, plan, planZorunlu)) throw dogrulama(ILETILER.planCanliDegil, `satirlar.${sira}.state`);
    // 2893-2 b: iş emrinin elle onaylı maddeleri (madde -> onaylanan sürüm) yayın ve çizim kapısını açar; iş emri başına bir okuma.
    const elleOnay = isEmriId === null ? undefined : await onbellek.oku(`elle-onay:${isEmriId}`, async () => (await elleOnayliMaddeler(db, [isEmriId])).get(isEmriId));
    // 3322 (Risk K1, K2): elle "hazır değil" yalnız ilk başlatmayı durdurur; çalışan ya da duraklamış iş etkilenmez.
    if (isEmriId !== null && yayinDenetlenir(tur, satir, bag?.durum ?? null)) {
      const elle = await onbellek.oku(`elle-eksik:${isEmriId}`, () => elleDurdurmaNedeni(db, isEmriId));
      if (elle !== null) throw cakisma(elle);
    }
    if (isEmriId !== null && yayinDenetlenir(tur, satir, bag?.durum ?? null) && yayinKapali(await parcalar.durum(String(satir['pkgId'])), (await onbellek.oku(`yayin-onayi:${isEmriId}`, () => yayiniOnayliIsler(db, [isEmriId]))).has(isEmriId))) {
      throw dogrulama(ILETILER.paketYayinlanmadi, `satirlar.${sira}.state`);
    }
    if (tur === 'events' || tur === 'counts' || tur === 'meas') await lotPaketiKapisi(db, satir['pkgId']);
    const parcaBilgisi = parca?.no == null ? null : await parcalar.bilgi(String(satir['pkgId']));
    if (tur === 'counts' && parca?.no != null) {
      const cid = typeof satir['cid'] === 'string' ? satir['cid'] : null;
      const ret = parcaSayimReddi(satir, parcaBilgisi, await sorgular.parcaSaglami(db, String(satir['pkgId']), cid));
      if (ret !== null) throw cakisma(ret);
    }
    const lottaSayilacak = tur === 'counts' ? await lotuAsanSayim(db, satir) : null;
    if (lottaSayilacak !== null) throw cakisma(lotSayildiIletisi(lottaSayilacak));
    // Parti kuralı (kol önceki adım bitmeden, birleşme adımı kol gelmeden) kayıttan önce sorulur: kayıt yazılmaz, operatör nedeni hemen görür.
    const parti = isEmriId === null ? null : partiKomutu(tur, satir);
    const partiRet = parti === null || isEmriId === null ? null : await partiKomutuReddi(db, isEmriId, parti);
    if (partiRet !== null) throw cakisma(partiRet);
    if (sinir !== null) await sinir.reddet(kayitKonumu(satir));
    if (tur === 'events') await cizimRevizyonuKapisi(db, satir, onbellek, elleOnay?.get('cizim'));
    const kararBekleyen = tur === 'counts' ? await sayimKapisi(db, satir, onbellek) : 0;
    const sutunlar = tumSutunlar[sira] ?? null;
    if (sutunlar === null) throw dogrulama('Kayıt kimliği (cid) yok.', `satirlar.${sira}.cid`);
    const temel = kayitGovdesi(satir, kullanici, simdi);
    const govde = kararBekleyen > 0 ? { ...temel, [KARAR_BEKLIYOR_ALANI]: kararBekleyen } : temel;
    const kayitId = await sorgular.kayitEkle(db, tur, sutunlar, govde, kullanici.id, await kimlikCoz(sutunlar));
    if (kayitId === null) continue;
    eklenen++;
    if (sutunlar.makine === null) makinesiz = true;
    else makineler.add(sutunlar.makine);
    yazilanlar.push(kayitId);
    yazilanCidler.add(sutunlar.cid);
    const cagri = tur === 'calls' ? cagriBildirimi(govde) : null;
    if (tur === 'calls' && govde['phase'] === 'ack') await cagriUstlen(db, kullanici, govde, sinir, kaynak);
    if (tur === 'calls' && cagriIletisiMi(govde)) await cagriIletisiGonder(db, kullanici, govde, sinir, kaynak, `satirlar.${sira}.note`);
    if (cagri !== null && await ekipCagrisiBildir(db, { ...cagri, haric: kullanici.id }) === 0) ekler.set(sutunlar.cid, { ...ekler.get(sutunlar.cid), uyari: ILETILER.cagriAlicisiYok });
    // Sayımın kararı kaydedilen gövdeden yeniden kurulur: karar bekleyen kısmı yalnız sunucu yazar (istemcinin alanı `kayitGovdesi`nde atılır).
    const karar = kararlar[sira] !== undefined && tur === 'counts' ? yansimaKarari(tur, govde) : kararlar[sira];
    if (karar !== undefined) await tmiyeKuyrugaAl(db, kullanici, kayitId, karar, kararinEmri(karar), okunamadi(karar), gunluk, onbellek);
  }
  if (eklenen > 0) await sorgular.iletiEkle(db, kaynak, { type: '$log', kind: tur, ...(makinesiz ? {} : { machines: [...makineler].sort() }) });
  // Art arda TMI komutları kişi kapsamını ve ad tablolarını bir kez okusun (uretim-emirleri komut önbelleği); Arkon bu kapsamda yalnız kendi tablolarına yazar.
  const buIstek = new Set(yazilanlar);
  await komutOnbellegiyle(db, async () => { for (const id of [...kilitli].sort((a, b) => a - b)) await korumaliIsle(db, id, ekler, onbellek, buIstek); });
  // Yansıma kayıtla aynı istekte işlenir; ret operatörün ekranına dönsün diye sonuç cevaba konur (sessiz kalırsa iş başlamadı sanılır).
  // İşleme emirleri değiştirmiş olabilir: ret sonrası hâl yeni durumdan okunur.
  onbellek.durumuTemizle();
  const reddedilen = [];
  const hazirliklar = new Map<string, Awaited<ReturnType<typeof hazirlikHali>>>();
  for (const r of await sorgular.reddedilenYansimalar(db, yazilanlar)) {
    // Eşlenemeyen sayımın adedi TMI'ye girmedi: ekran onu geri çevirsin diye ret olarak döner; sıfır sayım gibi beklenenler dönmez.
    if (r.sonuc === 'eslenemedi' && gizliYansimaTuru(r.sonuc, r.neden) !== null) continue;
    const { makineDolu, calismaDevral, kuralGecisi } = ekler.get(r.cid) ?? {};
    const tmiDurum = r.tur === 'events' && r.emirId !== null ? await tmidekiHal(db, kullanici.id, r.emirId, paketIsEmri(r.paket), paketParcasi(r.paket)?.no ?? null, onbellek) : null;
    const isEmriId = paketIsEmri(r.paket), adim = `${String(r.emirId)}|${String(isEmriId)}`;
    if (tmiDurum === 'queued' && r.emirId !== null && !hazirliklar.has(adim)) hazirliklar.set(adim, await hazirlikHali(db, r.emirId, isEmriId));
    const tmiHazirlik = tmiDurum === 'queued' ? hazirliklar.get(adim) ?? 'yok' : 'yok';
    reddedilen.push({
      cid: r.cid, ileti: r.neden, ...(makineDolu === undefined ? {} : { makineDolu }), ...(calismaDevral === undefined ? {} : { calismaDevral }),
      ...(kuralGecisi === undefined ? {} : { kuralGecisi }),
      ...(tmiDurum === null ? {} : { tmiDurum }), ...(tmiHazirlik === 'yok' ? {} : { tmiHazirlik }),
    });
  }
  const uyarilar = [...ekler].flatMap(([cid, e]) => (yazilanCidler.has(cid) && typeof e.uyari === 'string' ? [{ cid, ileti: e.uyari, ...(e.bitenEmirId === undefined ? {} : { bitenEmirId: e.bitenEmirId }) }] : []));
  return { eklenen, reddedilen, uyarilar };
}

// 5479: Bitir'in soracağı eksik. Yalnız operasyonu gerçekten kapatacak bitişte sorulur: payını ya da kendi çalışmasını bitiren kişide
// operasyon sürer, orada yazılan adet her basışta yeniden sayılırdı. Bağlam (pay, katılım) bitirme komutunun okuduğudur.
export async function bitisEksigiOku(db: Db, kullanici: Kullanici, paketId: string): Promise<BitisEksigi | null> {
  await rolGerekli(db, kullanici);
  const isEmriId = paketIsEmri(paketId);
  const adim = isEmriId === null ? null : await isEmriOzeti(db, isEmriId);
  if (isEmriId === null || adim === null) return null;
  const emirId = adim.uretimEmriId, no = paketParcasi(paketId)?.no ?? null;
  if (kontrolLotuNumarasiMi(no)) {
    const { emirCalisiyor } = await katilimDurumu(db, kullanici.id, emirId, undefined, isEmriId);
    const yol = lotYolu('bitir', { adimCalisiyor: emirCalisiyor === true, kisiId: kullanici.id, otekiler: await otekiLotlar(db, isEmriId, no) });
    if (yol.yol !== 'adim' || yol.duraklat === true) return null;
  } else if (no !== null) {
    const yol = payYolu('bitir', null, await payBaglami(db, kullanici.id, emirId, isEmriId, no, okumaOnbellegiKur()));
    if (yol.yol !== 'adim' || yol.duraklat === true) return null;
  }
  if (katilimYolu('bitir', 'basladi', 'makine', await katilimDurumu(db, kullanici.id, emirId, undefined, isEmriId)).yol !== 'emir') return null;
  return bitisEksigi(db, emirId, isEmriId);
}

// 5479: eksik adet sayılır ve operasyon biter; tek işlem, kural reddinde ikisi de yazılmaz. Kayıtlar terminalin kendi sayım ve bitiş
// kayıtlarıdır: ilk parça, numune, hedef ve lot kuralları olduğu gibi işler. Adet kilitten sonra yeniden hesaplanır.
export async function sayarakBitir(db: Db, kullanici: Kullanici, g: SayarakBitirGovdesi, gunluk: Gunluk): Promise<SayarakBitirCevabi> {
  const paketId = String(g.bitis['pkgId'] ?? ''), isEmriId = paketIsEmri(paketId);
  if (g.sayim['pkgId'] !== paketId || g.sayim['kind'] !== 'good' || g.sayim['delta'] !== g.adet || g.bitis['state'] !== 'done' || isEmriId === null) {
    throw dogrulama(ILETILER.sayarakBitirKaydi, 'sayim');
  }
  const emirId = (await isEmriOzeti(db, isEmriId))?.uretimEmriId;
  if (emirId === undefined) throw bulunamadi(ILETILER.sayarakBitirKaydi);
  await emriUstleriyleKilitle(db, emirId);
  // Yinelenen gönderim (çift dokunma, cevabı gelmeyen istek) ilkinin bitmesini kilitte bekler.
  const cid = g.bitis['cid'];
  if (typeof cid === 'string' && await sorgular.kayitYazildiMi(db, 'events', cid)) return { sonuc: 'yazildi', uyari: null };
  const eksik = await bitisEksigiOku(db, kullanici, paketId);
  if (eksik?.adet !== g.adet) return { sonuc: 'degisti', eksik };
  let uyari: string | null = null;
  let bitenEmirId: number | undefined;
  for (const [tur, satir] of [['counts', g.sayim], ['events', g.bitis]] as const) {
    const c = await kayitEkle(db, kullanici, tur, [satir], g.kaynak, gunluk);
    if (c.reddedilen[0] !== undefined) throw cakisma(c.reddedilen[0].ileti);
    for (const u of c.uyarilar) uyari = uyariBirlestir(uyari, u.ileti);
    bitenEmirId ??= c.uyarilar.find((u) => u.bitenEmirId !== undefined)?.bitenEmirId;
  }
  // Bekletilen kayıt ret değildir ama operasyonu bitirmemiştir.
  if ((await isEmriOzeti(db, isEmriId))?.durum !== 'tamam') throw cakisma(ILETILER.sayarakBitmedi);
  return { sonuc: 'yazildi', uyari, ...(bitenEmirId === undefined ? {} : { bitenEmirId }) };
}

// Makine dolu retinden sonra kullanıcının onayı: TMI o işi durdurup kullanıcının işini orada başlatır (tek işlemde). Yazma yetkisi, kapsam ve durum
// kuralı TMI komutundadır; burada yalnız kayıt yazabilen Arkon rolü aranır. Reddedilmiş başlatma kaydının yansıması çözülmüş sayılır.
export async function makineDevralOnayla(db: Db, kullanici: Kullanici, g: MakineDevralGovdesi): Promise<void> {
  if (kayitRoluReddi('events', {}, await rolGerekli(db, kullanici)) !== null) throw yetkiYok(ILETILER.kayitRolYetmez);
  // 3337-2 a: devralma işi başlatırsa kart, devralmayı doğuran başlatma kaydındakidir; gövdede verilen önce gelir.
  const kayit = g.cid === undefined ? null : await sorgular.reddedilenBaslatmaGovdesi(db, g.cid, kullanici.id, g.emirId);
  const kayittaki: ReturnType<typeof baslatmaKaydiKarti> = kayit === null ? { refakatPartisiId: null, gerekce: null } : baslatmaKaydiKarti(kayit);
  const izinId = g.kartsizIzinId ?? kayittaki.izinId;
  // 4213-2: devralma da "Sorarak geç" engeline takılabilir; gerekçe gövdede ya da devralmayı doğuran kayıtta gelir.
  const kuralGecisi = g.kuralGecisi ?? (kayit === null ? null : kayittakiKuralGecisi(kayit)) ?? undefined;
  await operatorTerminaliyle(db, () => makineDevral(db, kullanici, g.emirId, g.kullanimId, undefined, g.isEmriId, {
    refakatPartisiId: g.refakatPartisiId ?? kayittaki.refakatPartisiId, gerekce: g.kartsizGerekce ?? kayittaki.gerekce, ...(izinId === undefined ? {} : { izinId }),
    ...(g.refakatPartisiId === undefined && kayittaki.sistemden === true ? { sistemden: true } : {}),
  }, kuralGecisi, kayit !== null && paketParcasi(kayit['pkgId'])?.no != null));
  if (g.cid !== undefined) await sorgular.yansimaDevralindi(db, g.cid, kullanici.id, g.emirId);
  await devralmaHaliniYay(db, { emirId: g.emirId, isEmriId: g.isEmriId ?? null },
    g.durdurulanEmirId === undefined ? null : { emirId: g.durdurulanEmirId, isEmriId: g.durdurulanIsEmriId ?? null });
}

// 4213-2: "Sorarak geç" engeline takılan başlatmadan sonra operatörün gerekçeli onayı. Rol ve yansıma çözümü makine devralmadaki gibidir;
// komut reddedilen kaydın kendisiyle (makine seçimi, kart) ve gerekçeyle yeniden yürür. Yine reddedilirse (kip arada Durdur'a döndü, yeni
// engel) ret aynı ayrıntıyla döner ve yansıma reddedilmiş kalır. Yazılınca işin hâli istasyonun tabletlerine yayılır.
export async function kuralGecisiOnayla(db: Db, kullanici: Kullanici, g: KuralGecisiOnayGovdesi): Promise<void> {
  if (kayitRoluReddi('events', {}, await rolGerekli(db, kullanici)) !== null) throw yetkiYok(ILETILER.kayitRolYetmez);
  const hal = await sorgular.baslatmaYansimasiHali(db, g.cid, g.emirId);
  if (hal === null) throw bulunamadi(KURAL_GECISI_KAYDI_YOK);
  if (hal.kisiId !== kullanici.id) throw yetkiYok(KURAL_GECISI_BASKASININ);
  if (hal.sonuc !== 'reddedildi') throw cakisma(KURAL_GECISI_COZULDU);
  const kayit = await sorgular.reddedilenBaslatmaGovdesi(db, g.cid, kullanici.id, g.emirId);
  if (kayit === null) throw bulunamadi(KURAL_GECISI_KAYDI_YOK);
  const karar = yansimaKarari('events', { ...kayit, [KURAL_GECISI_ALANI]: g.kuralGecisi });
  if (karar.komut?.komut !== 'basla-ya-da-devam') throw bulunamadi(KURAL_GECISI_KAYDI_YOK);
  const sonuc = await tmiKomutuYurut(db, kullanici, karar, g.emirId, new Date().toISOString(), okumaOnbellegiKur());
  if (sonuc.sonuc !== 'yazildi') {
    const engeller = sonuc.sonuc === 'ertelendi' ? undefined : sonuc.kuralGecisi?.engeller;
    throw cakisma(sonuc.neden ?? 'CORE kuralı reddetti.', engeller === undefined ? undefined : { kuralGecisi: engeller });
  }
  await sorgular.yansimaDevralindi(db, g.cid, kullanici.id, g.emirId);
  await devralmaHaliniYay(db, { emirId: g.emirId, isEmriId: karar.isEmriId }, null);
}

// Payın başkasında açık olan makinesi: reddi doğuran kuralla (payYolu) aynı sıradan; açık değilse null.
async function payinDevralinacakMakinesi(db: Db, pay: PayBaglami, kayit: Readonly<Record<string, unknown>>): Promise<number | null> {
  const secim = await makineKodlariniCoz(db, (makineSecimi(kayit['mcs']) ?? []).slice(0, 1), okumaOnbellegiKur());
  const planda = pay.paylar.find((p) => p.no === pay.no)?.makineId ?? null;
  const adaylar = [...paySayimMakineleri(pay.no, pay.paylar, pay.kayitlar), ...('idler' in secim ? secim.idler : []), planda];
  return adaylar.find((m) => pay.acik.some((a) => a.makineId === m && a.kisiId !== pay.kisiId)) ?? null;
}

// ARK-5 b: aynı iş başkasının açık çalışmasıyla sürerken reddedilen başlatmadan sonra kullanıcının onayı. Rol ve yansıma çözümü makine
// devralmadaki gibidir; kapsam ve durum kuralı TMI komutundadır. İşin hâli değişmez (çalışıyor kalır), bu yüzden `$durum` yayılmaz.
export async function calismaDevralOnayla(db: Db, kullanici: Kullanici, g: CalismaDevralGovdesi): Promise<void> {
  if (kayitRoluReddi('events', {}, await rolGerekli(db, kullanici)) !== null) throw yetkiYok(ILETILER.kayitRolYetmez);
  // 5438: bölünmüş işte yalnız reddedilen başlatmanın payı devralınır.
  const kayit = g.cid === undefined ? null : await sorgular.reddedilenBaslatmaGovdesi(db, g.cid, kullanici.id, g.emirId);
  const parca = kayit === null ? null : paketParcasi(kayit['pkgId']);
  const pay = parca?.no == null ? null : await payBaglami(db, kullanici.id, g.emirId, parca.isEmriId, parca.no, okumaOnbellegiKur());
  const makineId = pay === null || kayit === null ? null : await payinDevralinacakMakinesi(db, pay, kayit);
  if (parca !== null && makineId !== null) await payCalismasiDevral(db, kullanici, g.emirId, parca.isEmriId, makineId);
  else await calismaDevral(db, kullanici, g.emirId, undefined, g.isEmriId);
  if (g.cid !== undefined) await sorgular.yansimaDevralindi(db, g.cid, kullanici.id, g.emirId);
}

// Devralma iki işin hâlini TMI'de değiştirir; istasyonun tabletleri (durdurulan işin tableti dahil) kendiliğinden eşitlensin diye hâl
// `$durum` iletisiyle yayılır. Durdurulan emir aynı istasyonda değilse yayılmaz (gövdedeki kimlik başka emrin hâlini duyurmasın).
const SUNUCU_KAYNAGI = 'tmi';
interface HalIsi { emirId: number; isEmriId: number | null }
async function devralmaHaliniYay(db: Db, devralinan: HalIsi, durdurulan: HalIsi | null): Promise<void> {
  const oku = async (is: HalIsi) => {
    const ozet = await emirOzeti(db, is.emirId);
    if (ozet === null) return null;
    const adim = is.isEmriId === null ? null : await isEmriOzeti(db, is.isEmriId);
    if (is.isEmriId !== null && adim?.uretimEmriId !== is.emirId) return null;
    const durum = adimEmirDurumu(ozet.durum, adim?.durum ?? null);
    const calisma = durum === 'basladi' ? emrinCalismasi(await acikEmir(db, is.emirId), is.isEmriId) : null;
    return { emirNo: ozet.emirNo, istasyonId: adim?.istasyonId ?? ozet.istasyonId, isEmriId: is.isEmriId, state: tmidekiDurum(durum, calisma, 'yok') };
  };
  const ilk = await oku(devralinan);
  if (ilk === null) return;
  const kod = (await istasyonlar(db, { pasiflerDahil: true })).find((i) => i.id === ilk.istasyonId)?.kod;
  if (kod === undefined) return;
  const ayniIs = durdurulan !== null && durdurulan.emirId === devralinan.emirId && durdurulan.isEmriId === devralinan.isEmriId;
  for (const h of [ilk, durdurulan === null || ayniIs ? null : await oku(durdurulan)]) {
    if (h === null || h.istasyonId !== ilk.istasyonId || h.state === null) continue;
    await sorgular.iletiEkle(db, SUNUCU_KAYNAGI, {
      type: '$durum', machine: kod, orderNo: h.emirNo, state: h.state, ...(h.isEmriId === null ? {} : { pkgId: isEmriPaketKimligi(h.isEmriId) }),
    });
  }
}

export interface KayitIstegi {
  makine?: string | undefined;
  isMerkezi?: string | undefined;
  baslangic?: number | undefined;
  bitis?: number | undefined;
  emirNo?: string | undefined;
  paketId?: string | undefined;
  madde?: number | undefined;
  sinir?: number | undefined;
  varisSonra?: number | undefined;
}

export const VARSAYILAN_KAYIT_SINIRI = 5000;
export async function kayitlar(db: Db, kullanici: Kullanici, tur: ArkonKayitTuru, f: KayitIstegi) {
  const rol = await rolGerekli(db, kullanici);
  // Matristeki `adm.audit` yalnız yöneticidedir (yetkiMatrisi); değişiklik günlüğünü başkası okumaz.
  if (tur === 'audit' && rol !== 'admin') throw yetkiYok(ILETILER.gunlukOkuma);
  const sinir = KONUMLU_KAYITLAR.has(tur) ? await kapsamSiniri(db, kullanici) : null;
  const satirlar = await sorgular.kayitlar(db, tur, {
    makine: f.makine ?? null,
    isMerkezi: f.isMerkezi ?? null,
    baslangic: f.baslangic === undefined ? null : new Date(f.baslangic),
    bitis: f.bitis === undefined ? null : new Date(f.bitis),
    emirNo: f.emirNo ?? null,
    // Paket ve madde süzgeci her türde uygulanır (sütunlar her kayıtta dolar): terminal iş süresini işin kendi durum kaydından okur,
    // süzgeç atılırsa atölyedeki başka işin kaydı gelir.
    paketId: f.paketId ?? null,
    madde: f.madde ?? null,
    sinir: f.sinir ?? VARSAYILAN_KAYIT_SINIRI,
    varisSonra: f.varisSonra === undefined ? null : new Date(f.varisSonra),
    yasak: sinir?.yasak ?? KONUMSUZ,
    izinli: sinir?.izinli ?? null,
  });
  return satirlar.map((s) => ({ ...s.govde, at: s.zaman.getTime() }));
}

// Arkon dosyaları ortak depodadır (kart #732, ADR 0009): Arkon'un bütün dosyaları tek kayda ('depo') bağlıdır; okuma kuralı Arkon'un
// kendisidir (aşağıda `dosya`). Yükleme şeridi ve kotası Arkon'da kalır; tamamlanan içerik ortak depoya yazılır.
const DOSYALAR = modulDeposuTutamagi('arkon');
const DEPO_KAYDI = 'depo';
const DEPO_SINIRI: BagSiniri<SaklananTur> = {
  turler: ['pdf', 'png', 'jpeg', 'webp', 'step', 'stl', 'iges', 'glb', 'gltf', 'dxf', 'ikili'], azamiBayt: AZAMI_DOSYA,
};
const depodaOlanlar = (db: Db, ozetler: readonly string[]): Promise<string[]> => DOSYALAR.bagliOlanlar(db, DEPO_KAYDI, ozetler);
const depodaMi = async (db: Db, ozet: string): Promise<boolean> => (await depodaOlanlar(db, [ozet])).length > 0;
const depoBayti = async (db: Db): Promise<number> => (await depoDolulugu(db)) + (await sorgular.acikParcaBayti(db));

// 4214 ortak çizim: anahtar dosya içeriğinin özeti ve okuma ayarından türer; aynı anahtarın kaydı hangi pakette olursa olsun aynıdır.
// Kayıt okumadaki gibi çizim denetiminden geçer: güvensiz girdi dönmez, yayın onu yeniden işler.
export async function hazirVeriBul(db: Db, kullanici: Kullanici, anahtarlar: readonly string[]): Promise<Record<string, unknown>> {
  await okuyabilir(db, kullanici, 'pkgs');
  const bulunan = await sorgular.hazirVeriAnahtarla(db, anahtarlar);
  // Ayıklama aynı biçimi döner; güvensiz girdi `derived` içinden bütünüyle silinir.
  return (guvensizCizimleriAyikla({ derived: Object.fromEntries(bulunan) }) as { derived: Record<string, unknown> }).derived;
}

export async function eksikDosyalar(db: Db, kullanici: Kullanici, ozetler: readonly string[]): Promise<string[]> {
  await rolGerekli(db, kullanici);
  const olan = new Set(await depodaOlanlar(db, ozetler));
  return [...new Set(ozetler)].filter((o) => !olan.has(o));
}

// Yükleme parçaları KİŞİ BAŞINA şerittir (anahtar: özet + kişi + sıra): kimse başkasının aynı özetli yüklemesini engelleyemez. Tutarsız ya da
// özeti tutmayan yüklemede kişinin kendi şeridi atılır ve atma, hata cevabında bile kalıcıdır (yazilarKalir). Tamamlanan dosya özetle tekildir:
// ilk tamamlayan yazar, sonrakiler "zaten var" alır ve kendi şeridi silinir.
async function yuklemeyiReddet(db: Db, ozet: string, sahipId: number, ileti: string, alan: string): Promise<never> {
  await sorgular.yuklemeyiAt(db, ozet, sahipId);
  throw new UygulamaHatasi('DOGRULAMA', ileti, { alan, yazilarKalir: true });
}

export async function dosyaParcasi(
  db: Db, kullanici: Kullanici, ozet: string, g: { sira: number; toplam: number; veri: string },
  // Sınırlar testte küçük verilebilsin diye enjekte edilir; uç varsayılanı kullanır.
  sinir: Readonly<Record<keyof typeof DOSYA_KOTASI, number>> = DOSYA_KOTASI,
): Promise<boolean> {
  await rolGerekli(db, kullanici);
  // Kilit sırası tek yönlüdür: önce kişi (şerit ve kota), depo yalnız toplam okunurken, özet kilidi yalnız tamamlama anında. Kişi başka kişinin satırını silmez.
  await sorgular.kisiKilitle(db, kullanici.id);
  if (await depodaMi(db, ozet)) {
    await sorgular.yuklemeyiAt(db, ozet, kullanici.id);
    return true;
  }
  await sorgular.eskiParcalariSil(db);
  const parca = Buffer.from(g.veri, 'base64');
  const seritVar = (await sorgular.seritParcaSayisi(db, ozet, kullanici.id)) > 0;
  const ekleyecegi = parca.length - (seritVar ? await sorgular.parcaBoyutu(db, ozet, g.sira, kullanici.id) : 0);
  // Sınır aşılınca yeni parça açık bir hatayla (429) reddedilir; hiçbir yükleme kendiliğinden silinmez.
  const acik = await sorgular.kisiAcikYuklemeleri(db, kullanici.id);
  await sorgular.depoKilitle(db);
  const kota = yuklemeKotasiHatasi({ kisiAdet: seritVar ? 0 : acik.adet, kisiBayt: acik.bayt, depoBayt: await depoBayti(db), yeniBayt: ekleyecegi }, sinir);
  if (kota !== null) throw cokIstek(ILETILER[kota]);
  await sorgular.parcaYaz(db, ozet, g.sira, g.toplam, parca, kullanici.id);
  const parcalar = await sorgular.parcalar(db, ozet, kullanici.id);
  if (parcalar.some((p) => p.toplam !== g.toplam)) return yuklemeyiReddet(db, ozet, kullanici.id, ILETILER.parcaUyusmuyor, 'toplam');
  if (parcalar.length < g.toplam) return false;
  const icerik = Buffer.concat(parcalar.map((p) => p.icerik));
  if (createHash('sha256').update(icerik).digest('hex') !== ozet) return yuklemeyiReddet(db, ozet, kullanici.id, ILETILER.ozetTutmuyor, 'ozet');
  // Tamamlama: ortak depo özet kilidiyle sıraya koyar; ikinci tamamlayan dosyayı hazır bulur ve yalnız yükleyen olur. Kişi yükleyen
  // olduğu için kendi adıyla bağlar (DSb a).
  await DOSYALAR.icerikYaz(db, kullanici.id, ozet, icerik);
  await DOSYALAR.dosyaBagla(db, kullanici, { ozet, kayit: DEPO_KAYDI, ad: ozet, belgeTuru: null }, DEPO_SINIRI);
  await sorgular.yuklemeyiAt(db, ozet, kullanici.id);
  return true;
}

// Özeti bilmek okumaya yetmez: kişi dosyayı ya kendisi yüklemiştir ya da onu anan bir belgeyi okuyabilir (rol ve iş merkezi kapsamı
// belge okumasıyla aynı). Okuyamadığı dosya "yok" döner, varlığı da söylenmez. Yükleyen kuralı, belge yazılmadan önce yüklenen
// dosyanın yazana geri okunabilmesi içindir. Merkezden alma rolü olan kişi Çizim Merkezi'nde yayındaki dosyayı da okur: seçicide zaten
// görür ve pakete ekler; eklenen dosya paket kaydedilmeden önce ona geri okunabilmelidir (2520-3; bağ kişisizdir, 732 a).
export async function dosya(db: Db, kullanici: Kullanici, ozet: string): Promise<IkiliCevap> {
  const rol = await rolGerekli(db, kullanici);
  const cevap = await DOSYALAR.dosyaAkisi(db, DEPO_KAYDI, ozet);
  if (cevap === null || !(await dosyayiOkuyabilir(db, kullanici, rol, ozet))) throw bulunamadi(ILETILER.dosyaYok);
  return cevap;
}

async function dosyayiOkuyabilir(db: Db, kullanici: Kullanici, rol: ArkonRolu, ozet: string): Promise<boolean> {
  if ((await kisininEksikDosyalari(db, kullanici, [ozet])).length === 0) return true;
  if (merkezdenAlabilirMi(rol) && (await yayindaOzetMi(db, ozet))) return true;
  for (const { depo, kimlik } of await sorgular.dosyayiAnanBelgeler(db, ozet)) {
    try {
      if ((await belge(db, kullanici, depo, kimlik)) !== null) return true;
    } catch (hata) {
      if (!(hata instanceof UygulamaHatasi && hata.kod === 'YETKI_YOK')) throw hata;
    }
  }
  return false;
}

async function merkezRoluGerekli(db: Db, kullanici: Kullanici): Promise<void> {
  if (!merkezdenAlabilirMi(await rolGerekli(db, kullanici))) throw yetkiYok(ILETILER.merkezRolu);
}

// Yalnız yayındaki ve Arkon'un okuyabildiği türdeki (PDF, 3B model) belgeler listelenir; taslak ve arşiv merkezde zaten dışarıdadır.
// Malzeme verilirse satır o malzemeye bağlı mı diye işaretlenir: Hazırlık başka parçanın resmini eklemeden önce sorar.
export async function merkezBelgeleri(db: Db, kullanici: Kullanici, ara: string | null, malzemeNo: number | null = null): Promise<MerkezBelgelerCevabi> {
  await merkezRoluGerekli(db, kullanici);
  const belgeler = await yayindakiBelgeler(db, ara === null ? {} : { ara });
  const bagli = malzemeNo === null ? null : new Set((await kayitlaraBagliBelgeler(db, 'malzemeler', [malzemeNo])).get(malzemeNo)?.map((b) => b.id) ?? []);
  return {
    belgeler: belgeler.flatMap((b) => {
      const tip = merkezDosyaTipi(b.dosyaTuru);
      if (tip === null || !merkezTuruMu(b.dosyaTuru)) return [];
      return [{ id: b.id, ad: b.ad, tur: b.tur, harf: b.harf, revKodu: b.revKodu, tip, dosyaAdi: merkezDosyaAdi(b.ad, b.dosyaTuru), ozet: b.ozet, ...(bagli === null ? {} : { malzemeninMi: bagli.has(b.id) }) }];
    }),
  };
}

// Merkezdeki yayındaki dosya Arkon deposuna bağlanır; içerik ortak depoda zaten vardır, kopyalanmaz (kart #732). Özet kişiden değil
// merkezin sunucu kodundan gelir: kişisiz bağlama budur (karar 732 a, DSb istisnası). Paketin dosya kaydını ekran bu cevapla kurar.
export async function merkezdenDosyaEkle(db: Db, kullanici: Kullanici, belgeId: number): Promise<MerkezEkleCevabi> {
  await merkezRoluGerekli(db, kullanici);
  const kaynak = await yayindakiBelgeDosyasi(db, belgeId);
  if (kaynak === null) throw bulunamadi(ILETILER.merkezYok);
  const tip = merkezDosyaTipi(kaynak.dosyaTuru);
  if (tip === null || !merkezTuruMu(kaynak.dosyaTuru)) throw gecersiz(ILETILER.merkezTur);
  if (kaynak.dosya.boyut > AZAMI_DOSYA) throw gecersiz(ILETILER.merkezBuyuk);
  const bag = await DOSYALAR.kaynaktanBagla(db, { ozet: kaynak.ozet, kayit: DEPO_KAYDI, ad: kaynak.ozet, belgeTuru: null }, kullanici.id, DEPO_SINIRI);
  return {
    ozet: kaynak.ozet,
    boyut: bag.boyut,
    kayit: { kind: tip, name: merkezDosyaAdi(kaynak.ad, kaynak.dosyaTuru), merkez: belgeId, merkezOzet: kaynak.ozet },
  };
}

// Pakette kayıtlı merkez dosyalarının merkezdeki yayındaki özetle karşılaştırması ("Yeni revizyon var", terminalde eski revizyon rozeti). Salt okuma.
export async function merkezKontrol(
  db: Db, kullanici: Kullanici, dosyalar: readonly { belgeId: number; ozet: string }[],
): Promise<MerkezKontrolCevabi> {
  if (!merkezDurumunuOkuyabilirMi(await rolGerekli(db, kullanici))) throw yetkiYok(ILETILER.okumaRolu);
  const yayinda = new Map<number, string | null>();
  for (const { belgeId } of dosyalar) {
    if (!yayinda.has(belgeId)) yayinda.set(belgeId, (await yayindakiBelgeDosyasi(db, belgeId))?.ozet ?? null);
  }
  return {
    durumlar: dosyalar.map(({ belgeId, ozet }) => {
      const guncel = yayinda.get(belgeId) ?? null;
      return { belgeId, durum: merkezDurumu(ozet, guncel), ozet: guncel };
    }),
  };
}

// Kullanıcı kararı 118 a: ileti yoklaması (cihaz başına 2 sn'de bir) Arkon rolünü ve kapsamın tabanını kişi başına kısa süre önbellekten
// okur; yazma uçları her istekte denetler. Oturumun işlemleri değişince önbellek geçmez. Rolü olmayan kişi önbelleğe girmez. Kapsam tabanı
// yalnız yeni ileti gelince okunur: boş yoklama tesise dokunmaz.
interface YoklamaGirisi { temel?: KapsamTemeli | null }
const yoklamaDenetimleri = new Map<number, YoklamaDenetimi<YoklamaGirisi>>();
async function yoklamaDenetimi(db: Db, kullanici: Kullanici): Promise<YoklamaGirisi> {
  const simdi = Date.now();
  const imza = islemImzasi(kullanici.islemler);
  for (const [kisi, d] of yoklamaDenetimleri) if (!yoklamaDenetimiGecerli(d, simdi, d.imza)) yoklamaDenetimleri.delete(kisi);
  const onceki = yoklamaDenetimleri.get(kullanici.id);
  if (onceki !== undefined && yoklamaDenetimiGecerli(onceki, simdi, imza)) return onceki.deger;
  await rolGerekli(db, kullanici);
  const deger: YoklamaGirisi = {};
  yoklamaDenetimleri.set(kullanici.id, { an: simdi, imza, deger });
  return deger;
}

// 4214 D2b: Planlama'da canlıya alma iş emirlerinin makinesini ve sırasını değiştirir; plan modülü Arkon'a ileti yazamaz (bağımlılık
// yönü arkon -> plan). Cihaz (kaynak) başına son görülen plan sürümü tutulur; sürüm değişince o cihazın okumasına istasyonsuz bir paket
// kaydı iletisi eklenir, terminal paketleri yeniden okur. Süreç belleğinde (tek sunucu); yeniden başlatmada ilk okuma yalnız kaydeder.
const gorulenPlanSurumleri = new Map<string, number>();
const AZAMI_PLAN_IZLEYEN = 2000;
async function planDegistiMi(db: Db, kaynak: string | undefined): Promise<boolean> {
  if (kaynak === undefined) return false;
  const { planSurumu } = await canliSira(db, []);
  const onceki = gorulenPlanSurumleri.get(kaynak);
  if (onceki === undefined && gorulenPlanSurumleri.size >= AZAMI_PLAN_IZLEYEN) gorulenPlanSurumleri.delete(gorulenPlanSurumleri.keys().next().value!);
  gorulenPlanSurumleri.set(kaynak, planSurumu);
  return onceki !== undefined && onceki !== planSurumu;
}
const PLAN_DEGISTI_ILETISI = { type: '$db', store: 'pkgs', id: '', plan: true } as const;

export async function iletiler(db: Db, kullanici: Kullanici, son: number | undefined, kaynak: string | undefined): Promise<IletilerCevabi> {
  const giris = await yoklamaDenetimi(db, kullanici);
  const aralik = await sorgular.iletiAraligi(db);
  const bas = iletiBasi(aralik);
  const plan = await planDegistiMi(db, kaynak);
  const ek = plan ? [PLAN_DEGISTI_ILETISI] : [];
  // İlk okumada geçmiş iletiler verilmez: cihaz bundan sonrasını dinler.
  if (son === undefined || son > bas) return { son: bas, iletiler: [] };
  if (iletiKacirildi(son, aralik)) return { son: bas, iletiler: [ILETI_YENIDEN_YUKLE] };
  // İmleç yoldaki iletiyi geçmez: önce kimlik alıp sonra kesinleşen ileti bir sonraki okumada verilir.
  const bekleyen = son < bas ? await sorgular.bekleyenIleti(db, son, bas) : null;
  const tavan = bekleyen === null ? bas : bekleyen - 1;
  const satirlar = await sorgular.iletiler(db, son, tavan, kaynak ?? null);
  if (satirlar.length === 0) return { son: tavan, iletiler: ek };
  const yarim = satirlar.length === sorgular.AZAMI_ILETI;
  // Kısıtlı kişi yalnız kapsamındaki ve kod taşımayan iletileri alır (kayıt listesinin kuralı).
  if (giris.temel === undefined) giris.temel = await kapsamTemeli(db, kullanici.id);
  const sinir = await kapsamSiniri(db, kullanici, giris.temel);
  let gorunen = satirlar;
  if (sinir !== null) {
    const konumlar = satirlar.map((s) => iletiKonumu(s.govde));
    await sinir.paketleriAnanlariOnYukle(konumlar.flatMap((k) => k.paket));
    gorunen = [];
    for (const [i, s] of satirlar.entries()) if (!(await sinir.iletiDisinda(konumlar[i]!))) gorunen.push(s);
  }
  return { son: yarim ? (satirlar.at(-1)?.id ?? tavan) : tavan, iletiler: [...gorunen.map((s) => s.govde), ...ek] };
}

// Kişi başına ileti hızı süreç belleğinde tutulur (tek sunucu; yeniden başlatma sayacı sıfırlar). Reddedilen istek de sayılır.
const iletiZamanlari = new Map<number, number[]>();
function iletiHiziniDenetle(kisiId: number): void {
  const simdi = Date.now();
  const son = (iletiZamanlari.get(kisiId) ?? []).filter((t) => simdi - t < ILETI_HIZI.pencereMs);
  const asildi = hizSiniriAsildi(son, simdi);
  son.push(simdi);
  iletiZamanlari.set(kisiId, son);
  if (asildi) throw cokIstek(ILETILER.iletiHizi);
}

export async function iletiGonder(db: Db, kullanici: Kullanici, ileti: Record<string, unknown>, kaynak: string): Promise<void> {
  const rol = await rolGerekli(db, kullanici);
  iletiHiziniDenetle(kullanici.id);
  if (sunucuIletisiMi(ileti)) throw dogrulama(ILETILER.sunucuIletisi, 'ileti.type');
  // Güncellemeden önce açık kalan sekme "çağrıyı aldı" iletisini kendisi de yollar; hata görmesin diye kabul edilir, yayılmaz (cagriUstlen yayar).
  if (ileti['type'] === 'call-ack') return;
  const ret = iletiReddi(ileti, rol);
  if (ret === 'iletiRolu') throw yetkiYok(ILETILER.iletiRolu);
  if (ret !== null) throw dogrulama(ILETILER[ret], 'ileti.type');
  const sinir = await kapsamSiniri(db, kullanici);
  if (sinir !== null && (await sinir.iletiDisinda(iletiKonumu(ileti)))) throw kapsamDisi();
  await sorgular.iletiEkle(db, kaynak, ileti);
}

// TMI yansımaları listesinin ve Üretim akışının (4248 G4) ortak süzgeci: kişinin veri kapsamı ve beklenen eşlenemezler (gizli türler).
async function yansimaSuzgeciKur(db: Db, kullanici: Kullanici, sonuc: string | null, gizlileriGoster: boolean): Promise<sorgular.YansimaSuzgeci> {
  const sinir = await kapsamSiniri(db, kullanici);
  return {
    sonuc, yasak: sinir?.yasak ?? KONUMSUZ, izinli: sinir?.izinli ?? null,
    gizli: GIZLI_YANSIMA_TURLERI.flatMap((t) => t.kurallar.map((k) => ({ kod: t.kod, ...k }))), gizlileriGoster,
  };
}

// TMI'ye yazılamayan Arkon kayıtları (#243). Yetki uçtadır (arkon.yansima-oku); Arkon rolü aranmaz. Veri kapsamı kayıt listesinin kuralıdır
// (Arkon kaydının iş merkezi, istasyon ya da makine kodu); kayıt gövdesi, kişi ve iç hata özeti dönmez.
export async function yansimaListesi(
  db: Db, kullanici: Kullanici, sorgu: { sayfa: number; sayfaBoyu?: number | undefined; sonuc?: ListeSonucu | undefined; gizlenenler?: boolean | undefined },
): Promise<YansimalarCevabi> {
  const suzgec = await yansimaSuzgeciKur(db, kullanici, sorgu.sonuc ?? null, sorgu.gizlenenler ?? false);
  const adlar = new Map(GIZLI_YANSIMA_TURLERI.map((t) => [t.kod, t.ad]));
  const sayilar = await sorgular.gizliYansimaSayilari(db, suzgec);
  const liste = await sayfaliListe(sorgu, {
    say: () => sorgular.yansimaSay(db, suzgec),
    satirlar: async (dilim) => (await sorgular.yansimalar(db, suzgec, dilim)).map((s) => ({
      id: s.id, sonuc: s.sonuc as ListeSonucu, neden: yansimaNedeni(s.sonuc, s.neden, s.son_hata), deneme: s.deneme, zaman: s.zaman, sonDeneme: s.son_deneme,
      emirId: s.emir_id,
      kayit: { tur: s.tur as ArkonKayitTuru, cid: s.cid, zaman: s.kayit_zamani, paketId: s.paket_id, emirNo: s.emir_no },
      gizliTur: s.gizli_tur === null ? null : adlar.get(s.gizli_tur) ?? s.gizli_tur,
    })),
  });
  return { ...liste, gizlenenler: GIZLI_YANSIMA_TURLERI.map((t) => ({ kod: t.kod, ad: t.ad, adet: sayilar.get(t.kod) ?? 0 })) };
}

// 4248 G4: Üretim akışının terminal satırları (CORE'a yazılamayan, bekleyen ya da eşlenemeyen kayıtlar). Yetki akışın ucundadır
// (arkon.yansima-oku olmayana çağrılmaz); veri kapsamı ve gizli türler TMI yansımaları listesiyle aynıdır. Neden ekrandaki metindir;
// "hatali"nın nedeni ayıklanmış iç hata özetidir (SQLSTATE, kısıt adı): akışta tabletin gösterdiği sabit metin (Risk G4 d).
// Arkon'un `machine` alanı istasyon kodudur (kayıtta çözülmüş istasyon kimliğiyle); CORE makine kodu gövdenin `mc` alanıdır.
export async function uretimAkisiYansimalari(db: Db, kullanici: Kullanici, p: UretimAkisiPenceresi): Promise<UretimAkisiYansimasi[]> {
  const suzgec = await yansimaSuzgeciKur(db, kullanici, null, false);
  return (await sorgular.yansimaPenceresi(db, suzgec, p)).map((s) => ({
    id: s.id, tur: s.tur, sonuc: s.sonuc as UretimAkisiYansimasi['sonuc'], neden: s.sonuc === 'hatali' ? SAYIM_YAZILAMADI : yansimaNedeni(s.sonuc, s.neden, s.son_hata),
    emirId: s.emir_id, emirNo: s.emir_no, istasyonId: s.istasyon_id, istasyonKodu: s.istasyon_kodu, makineKodu: s.makine_kodu, kisiId: s.kisi_id, zaman: s.zaman,
    imlecAni: s.imlec_ani, imlecId: s.imlec_id,
  }));
}
export interface UretimAkisiYansimasi {
  id: number; tur: string; sonuc: 'bekliyor' | 'reddedildi' | 'eslenemedi' | 'hatali'; neden: string | null;
  emirId: number | null; emirNo: string | null; istasyonId: number | null; istasyonKodu: string | null; makineKodu: string | null;
  kisiId: number; zaman: string; imlecAni: string; imlecId: string;
}

// "hatali" yansımayı yeniden kuyruğa alır ve aynı istekte emrin bekleyenlerini işler (#243). Yetki uçtadır (arkon.yansima-yeniden); Arkon rolü aranmaz.
// Aynı sayım iki kez yazılamaz: TMI komutu yansıma sonucuyla aynı veritabanı işleminde, kayıt noktasında yürür; "hatali" olan denemenin TMI yazımı
// kayıt noktasıyla geri alınmıştır (yazıldı ama cevap alınamadı durumu oluşmaz). Satır FOR UPDATE ile kilitlenir ve yalnız "hatali" iken alınır:
// eşzamanlı ikinci istek ilkinin sonucunu görür ve 409 alır. İşleme emir kilidi altındadır (kayıt isteklerindeki işleyiciyle aynı).
// Komutu yapan kişi kayıt anındaki kişidir; yeniden kuyruğa alan kişi uç denetiminde kalır.
export async function yansimaYenidenDene(db: Db, kullanici: Kullanici, id: number, gunluk: Gunluk): Promise<YansimaYenidenCevabi> {
  const sinir = await kapsamSiniri(db, kullanici);
  const satir = await sorgular.yansimaKilitle(db, id, sinir?.yasak ?? KONUMSUZ, sinir?.izinli ?? null);
  if (satir === null) throw bulunamadi('Yansıma bulunamadı.');
  const sonraki = satir.tur === 'events' && satir.emir_id !== null && (await sorgular.sonrakiDurumYazildi(db, satir.emir_id, satir.kayit_id));
  const ret = yenidenDenemeReddi(satir.sonuc, satir.tur, sonraki);
  if (ret !== null) throw cakisma(ret);
  if (satir.emir_id === null) throw cakisma('Yansımanın emri yok.');
  const kilitli = await emirKilidiniDene(db, satir.emir_id, KILIT_BEKLEME_MS, gunluk);
  if (!(await sorgular.yansimaYenidenKuyruga(db, id))) throw cakisma(YENIDEN_YALNIZ_HATALI);
  // Kilit alınamazsa satır bekliyor kalır; kilidi tutan ya da sonraki kayıt isteği işler.
  if (kilitli) await korumaliIsle(db, satir.emir_id);
  const yeni = await sorgular.yansimaSonucu(db, id);
  if (yeni === null) throw bulunamadi('Yansıma bulunamadı.');
  return { sonuc: yeni.sonuc as YansimaYenidenCevabi['sonuc'], neden: yansimaNedeni(yeni.sonuc, yeni.neden, yeni.son_hata) };
}

// Kişinin kendi reddedilen sayımını yeniden denemesi (3167 b). Kapılar kayıt yazmayla aynıdır: Arkon rolü sayım yazabilmeli (KAYIT_YAZARLARI) ve kayıt
// kişinin bugünkü kapsamında olmalı; kayıt yalnız kendi kişisinin (başkasının kaydı yok sayılır, 404). arkon.yansima-yeniden gerekmez ve verilmez.
// Emir kilidi alınamazsa satır kuyruğa alınmaz (409): sonuç her zaman bu cevaptadır, gecikmeli ret iletisi yayılmaz (tablet sayıyı iki kez geri almasın).
export async function kendiSayiminiYenidenDene(db: Db, kullanici: Kullanici, cid: string, gunluk: Gunluk): Promise<YansimaYenidenCevabi> {
  const rol = await rolGerekli(db, kullanici);
  if (!KAYIT_YAZARLARI.counts.includes(rol)) throw yetkiYok(ILETILER.kayitRolYetmez);
  const sinir = await kapsamSiniri(db, kullanici);
  const satir = await sorgular.kendiSayimiKilitle(db, cid, kullanici.id, sinir?.yasak ?? KONUMSUZ, sinir?.izinli ?? null);
  if (satir === null) throw bulunamadi('Sayım bulunamadı.');
  const ozet = { tur: satir.tur, sonuc: satir.sonuc, emirId: satir.emir_id, zaman: satir.zaman.getTime() };
  const ret = kendiSayimYenidenReddi(ozet, false, Date.now());
  if (ret !== null || satir.emir_id === null) throw cakisma(ret ?? KENDI_YENIDEN_EMIRSIZ);
  // Meşgul (503): istemci sonucu bilinmeyen sayar, yeniden deneme hakkı yanmaz.
  if (!(await emirKilidiniDene(db, satir.emir_id, KILIT_BEKLEME_MS, gunluk))) throw mesgul(KENDI_YENIDEN_MESGUL);
  // Sonradan sayım emir kilidi altında sorulur: kilit beklenirken aynı emre yazılan sayım da görülür.
  if (await sorgular.sonradanSayildi(db, satir.emir_id, satir.kayit_id, satir.paket_id, satir.tur_kodu)) throw cakisma(KENDI_YENIDEN_SONRADAN_SAYILDI);
  if (!(await sorgular.reddedilenSayimiKuyruga(db, satir.id))) throw cakisma(KENDI_YENIDEN_YALNIZ_RET);
  await korumaliIsle(db, satir.emir_id, undefined, okumaOnbellegiKur(), new Set([satir.kayit_id]));
  const yeni = await sorgular.yansimaSonucu(db, satir.id);
  if (yeni === null) throw bulunamadi('Sayım bulunamadı.');
  return { sonuc: yeni.sonuc as YansimaYenidenCevabi['sonuc'], neden: yansimaNedeni(yeni.sonuc, yeni.neden, yeni.son_hata) };
}

// Rol panosu (kart #489): sayı, kartı gösteren işlem ve depoyu okuyan Arkon rolüyle verilir; Arkon listesiyle aynı okuma (iş emri taslakları ve
// kişinin kapsamı dahil). Atölye ölçeğinde liste küçüktür; ayrı sayım sorgusu yazılmadı.
export async function arkonOzeti(db: Db, kullanici: Kullanici): Promise<ArkonOzetiCevabi> {
  const rol = await rolGerekli(db, kullanici);
  const say = async (islem: Islem, depo: ArkonDeposu, uyar: (govde: unknown) => boolean): Promise<number | null> =>
    islemVarMi(kullanici, islem) && okuyabilirMi(depo, rol) ? (await belgeler(db, kullanici, depo)).filter((b) => uyar(b.govde)).length : null;
  return {
    hazirlikBekleyen: await say('arkon.hazirlik', 'pkgs', hazirlikBekliyorMu),
    kaliteBekleyen: await say('arkon.kalite', 'requests', kaliteBekliyorMu),
    bakimAcik: await say('arkon.bakim', 'maint', bakimAcikMi),
  };
}

// Okuma yetkisi uçtadır; burada yalnız veri kapsamı uygulanır: kişi yalnız izinli iş merkezlerinin olaylarını görür.
export async function sonOlaylar(db: Db, kullanici: Kullanici, sonraId: number | null, sayi: number): Promise<SonOlaylarCevabi> {
  const kapsam = await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri);
  const satirlar = await sorgular.sonOlaylar(db, null, sonraId, sayi, kapsamSuzgeci(kapsam));
  const adlar = await kisiAdlari(db, satirlar.map((s) => s.kisi_id));
  return {
    olaylar: satirlar.map((s) => ({
      id: s.id, tur: s.tur as SonOlaylarCevabi['olaylar'][number]['tur'], zaman: s.zaman.toISOString(), istasyonKodu: s.istasyon_kodu, istasyonId: s.istasyon_id, emirNo: s.emir_no,
      kisi: { id: s.kisi_id, ad: adlar.get(s.kisi_id) ?? null },
    })),
  };
}

/* ---------------- Üretim anomalisi (kart #1149) ---------------- */

export interface AnomaliEsikleri {
  // AR-AN-1: bu kadar net aktif dakika giriş yoksa işaret; null: kural kapalı.
  girisYokDk: number | null;
  // AR-AN-2: plandaki adedin bu yüzdesi kadar eksik üretim hoşgörülür; null: kural kapalı.
  adetToleransYuzde: number | null;
}

// Eşikler Ayarlar'dadır (paylasilan/ayarlar/arkon.ts); boş eşik kuralı kapatır.
export const anomaliEsikleri = async (db: Db): Promise<AnomaliEsikleri> => ({
  girisYokDk: await sistemAyariOku(db, 'arkon.anomali-giris-yok-dk'),
  adetToleransYuzde: await sistemAyariOku(db, 'arkon.anomali-adet-tolerans-yuzde'),
});

const yuvarla = (x: number): number => Math.round(x * 100) / 100;
const yuvarlaVeyaBos = (x: number | null): number | null => (x === null ? null : yuvarla(x));
const kesinToplam = (parcalar: readonly (number | null)[]): number | null => kesinBeklenen(beklenenTopla(parcalar));
const aralikMs = (a: { baslangic: string; bitis: string }): NetAralik => ({ bas: Date.parse(a.baslangic), bit: Date.parse(a.bitis) });

type GunKaynagi = { tur: 'makine' | 'kisi'; id: number };
interface GunTakvimi { araliklar: NetAralik[]; bitis: number | null }

// Terminal kural 5/5 (kullanıcı kararı): anomali ve emek verimi gün kaydında gece yarısını geçen vardiya başladığı güne yazılır. Kaynağın o
// gün başlayan vardiyaları Vardiya'dan okunur; bir hesap boyunca aynı okuma tekrarlanmaz. Çok gün ya da çok kaynak okuyan, önce `onYukle` ile
// tek turda alır.
function gunTakvimleri(db: Db) {
  const okunan = new Map<string, GunTakvimi | null>();
  const cevir = (t: { araliklar: { baslangic: string; bitis: string }[]; bitis: string | null }): GunTakvimi =>
    ({ araliklar: t.araliklar.map(aralikMs), bitis: t.bitis === null ? null : Date.parse(t.bitis) });
  const oku = async (k: GunKaynagi, tarih: string): Promise<GunTakvimi | null> => {
    const anahtar = `${k.tur}:${k.id}:${tarih}`;
    if (!okunan.has(anahtar)) {
      const t = await basladigiGunTakvimi(db, k, tarih);
      okunan.set(anahtar, t === null ? null : cevir(t));
    }
    return okunan.get(anahtar) ?? null;
  };
  return {
    onYukle: async (kaynaklar: readonly GunKaynagi[], bas: string, bit: string): Promise<void> => {
      if (kaynaklar.length === 0 || bit < bas) return;
      const toplu = await basladigiGunTakvimleri(db, kaynaklar, { baslangic: bas, bitis: bit });
      for (const k of kaynaklar) {
        const gunler = toplu.get(`${k.tur}:${k.id}`);
        for (let t = bas; t <= bit; t = gunEkle(t, 1)) {
          const g = gunler?.get(t);
          okunan.set(`${k.tur}:${k.id}:${t}`, gunler === null || gunler === undefined ? null : g === undefined ? { araliklar: [], bitis: null } : cevir(g));
        }
      }
    },
    araliklar: async (k: GunKaynagi, tarih: string): Promise<NetAralik[] | null> => (await oku(k, tarih))?.araliklar ?? null,
    // Kaynakların o günkü kaydının bittiği an: o gün başlayan en geç vardiya bitişi, yoksa ertesi gün başı.
    sinir: async (kaynaklar: readonly GunKaynagi[], tarih: string): Promise<number> => {
      const bitisler: (number | null)[] = [];
      for (const k of kaynaklar) bitisler.push((await oku(k, tarih))?.bitis ?? null);
      return gunSiniri(tesisGunBasi(gunEkle(tarih, 1)), bitisler);
    },
  };
}
type GunTakvimleri = ReturnType<typeof gunTakvimleri>;

// Gün sınırı tesis geneli tektir (istasyon sayımı kaynaklara bölünmez): canlı plandaki kaynakların gece vardiyası bütün günü uzatır.
const planKaynaklari = (isler: readonly { kaynak: { tur: string; id: number } | null }[]): GunKaynagi[] => [
  ...new Map(isler.flatMap((i) => (i.kaynak !== null && (i.kaynak.tur === 'makine' || i.kaynak.tur === 'kisi')
    ? [[`${i.kaynak.tur}:${i.kaynak.id}`, { tur: i.kaynak.tur, id: i.kaynak.id } as GunKaynagi] as const] : []))).values(),
];

async function etkinTesisGunu(gt: GunTakvimleri, kaynaklar: readonly GunKaynagi[], simdi: number): Promise<string> {
  const takvimGunu = tesisGunu(simdi);
  return etkinGun(takvimGunu, simdi, await gt.sinir(kaynaklar, gunEkle(takvimGunu, -1)));
}

interface IsEmriAnomalisi {
  isEmriId: number;
  kaynak: { tur: 'makine' | 'kisi'; id: number };
  istasyonId: number;
  beklenen: number | null;
  // Planlı pencerenin net aktif aralıkları (AR-AN-1); null: vardiya bilinmiyor. Kayıttan gelen (biten) iş emrinde boştur.
  planli: NetAralik[] | null;
  // Günün net sağlamı (AR-AN-10); sayımı yoksa 0.
  uretilen: number;
}

interface AnomaliHesabi {
  cevap: AnomaliCevabi & { kisiler: AnomaliKisiSatiri[] };
  // Yalnız günün planındaki işler; gün kaydına yazılır.
  isEmirleri: IsEmriAnomalisi[];
  kisiIstasyonlari: Map<number, number | null>;
  kisiOlcumleri: Map<number, { standartSn: number | null; calisilanSn: number | null }>;
  istasyonIsaretleri: Map<number, boolean | null>;
  // İstasyonun plan dışı dahil bütün sayımı; gün kaydına yazılır, plan dışı istatistikte iş emri satırlarından çıkarılır.
  istasyonToplamlari: Map<number, number>;
}

// Hesap Arkon'dadır (ADR 0006: Arkon plan, rota, vardiya, istasyonlar, uretim-emirleri ve ik'yi `disari.ts` ile okur). Beklenen adet, canlı plandaki her iş
// emri için gün başından şu ana kadarki net aktif sürenin yerleşimle kesişimi / etkin birim süre x istasyon verimidir. Gün içinde biten iş emri canlı
// listeden düşer; o güne kadar kaydedilen beklenen adedi gün kaydından gelir (kart #1306). İstasyon ve kişinin üretileni günün net sayımıdır
// (`aralikAdetleri`; kaydı olmayan kimlik için 0, çünkü gün boyu giriş yoktur). Makinenin sayımı, sayım anında emrin o makinedeki açık kullanımından bulunur.
// İstasyon verisi verilen kapsamla süzülür.
// `dar` (Operatör Özetim): yalnız bu kişilerin beklenen ve üretilen adedi gerekir; kişilerin kendi işleri ve tezgahlarındaki işler dışındakine
// bakılmaz, makine, istasyon, performans ve emek verimi satırları hesaplanmaz (boş kalır). Verilen kişilerin `kisiler` satırları dar olmayan
// hesapla aynıdır; gün sınırı yine bütün canlı plandaki kaynaklara göre bulunur.
async function anomaliHesapla(
  db: Db, kapsam: Kapsam, esikler: AnomaliEsikleri, simdi: number, gun?: { tarih: string; gt: GunTakvimleri }, dar?: ReadonlySet<number>,
): Promise<AnomaliHesabi> {
  const gt = gun?.gt ?? gunTakvimleri(db);
  const isEmirleri = (await planlanacakIsEmirleri(db)).filter((i) => i.kaynak !== null);
  const kaynaklar = planKaynaklari(isEmirleri);
  if (gun === undefined) { const t = tesisGunu(simdi); await gt.onYukle(kaynaklar, gunEkle(t, -2), t); }
  const tarih = gun?.tarih ?? await etkinTesisGunu(gt, kaynaklar, simdi);
  const gunBasi = tesisGunBasi(tarih);
  const istasyonById = new Map((await istasyonlar(db, { pasiflerDahil: false })).filter((i) => kapsamdaMi(kapsam, i.isMerkeziId)).map((i) => [i.id, i]));
  const makineById = new Map((await aktifMakineler(db)).map((m) => [m.id, m]));
  const kisiIstasyonu = new Map((await istasyonKisileri(db)).map((k) => [k.kisiId, k.istasyonId]));
  const verim = new Map((await planAyarlari(db)).map((a) => [a.istasyonId, Number(a.verimYuzde)]));

  const atamalar = await makineKisiAtamalari(db, { tarih });
  const darMakineler = dar === undefined ? null : new Set(atamalar.filter((a) => dar.has(a.kisiId)).map((a) => a.makineId));
  const kaynakIlgili = (tur: string, id: number): boolean => darMakineler === null || dar === undefined || (tur === 'kisi' ? dar.has(id) : tur === 'makine' && darMakineler.has(id));
  const ilgiliIsler = darMakineler === null ? isEmirleri : isEmirleri.filter((i) => i.kaynak !== null && kaynakIlgili(i.kaynak.tur, i.kaynak.id));

  const canli = new Map((await canliSira(db, isEmirleri.map((i) => i.id))).yerlesimler.map((y) => [y.isEmriId, y]));

  const araliklar = (tur: 'makine' | 'kisi', id: number): Promise<NetAralik[] | null> => gt.araliklar({ tur, id }, tarih);
  // Etkin süreler bütün işler için tek turda okunur: iş başına okuma istasyon sayısıyla büyüyordu (yük raporu).
  const sureAnahtari = (revizyonId: number, makineId: number | null): string => `${revizyonId}:${makineId ?? ''}`;
  const sureIstekleri = new Map<string, { revizyonId: number; makineId: number | null }>();
  const rotalar = await rotaAnahtarlari(db, ilgiliIsler.filter((i) => i.kaynak !== null && canli.has(i.id)));
  for (const i of ilgiliIsler) {
    const revizyonId = rotalar.get(i.id)?.revizyonId ?? null;
    if (i.kaynak === null || !canli.has(i.id) || revizyonId === null) continue;
    const makineId = i.kaynak.tur === 'makine' ? i.kaynak.id : null;
    sureIstekleri.set(sureAnahtari(revizyonId, makineId), { revizyonId, makineId });
  }
  const okunanSureler = await adimEtkinSureleriToplu(db, [...sureIstekleri.values()]);
  const sureler = new Map([...sureIstekleri.keys()].map((k, n) => [k, okunanSureler[n]]));
  const rotaSuresi = (i: (typeof isEmirleri)[number], makineId: number | null) => {
    const r = rotalar.get(i.id);
    return r === undefined || r.revizyonId === null ? undefined : sureler.get(sureAnahtari(r.revizyonId, makineId))?.get(r.opNo);
  };
  const birimSure = (i: (typeof isEmirleri)[number], makineId: number | null): number | null =>
    rotaSuresi(i, makineId)?.birimSureDk ?? (i.birimSureDk === null ? null : Number(i.birimSureDk));
  const ayarSure = (i: (typeof isEmirleri)[number], makineId: number | null): number =>
    rotaSuresi(i, makineId)?.ayarSuresiDk ?? (i.ayarSuresiDk === null ? 0 : Number(i.ayarSuresiDk));

  // Sayım penceresi dün başlayan son vardiyanın bitişinden bugün başlayan son vardiyanın bitişinedir (gece vardiyası yoksa takvim günü;
  // şimdiye kadar yazılmış her sayım dahil); kaydı olmayan kimlik haritada yoktur: o gün giriş yok = 0.
  const gunSonu = new Date(await gt.sinir(kaynaklar, tarih)).toISOString();
  const gunBasiMetni = new Date(await gt.sinir(kaynaklar, gunEkle(tarih, -1))).toISOString();
  // AR-AN-9: tavan kalan adettir; önceki günlerin sağlamı iş emri sayımından.
  const oncekiSaglam = await aralikAdetleri(db, 'is_emri', ilgiliIsler.map((i) => i.id), '-infinity', gunBasiMetni);

  const hesaplanan: Omit<IsEmriAnomalisi, 'uretilen'>[] = [];
  let atlanan = 0;
  for (const i of ilgiliIsler) {
    const y = canli.get(i.id);
    if (y === undefined || i.kaynak === null) continue;
    const kaynak = i.kaynak;
    const makine = kaynak.tur === 'makine' ? makineById.get(kaynak.id) : undefined;
    // Kişiye yerleşen işte istasyon önce iş emrinindir; kişinin kayıtlı istasyonu yalnız iş emrinde istasyon yoksa kullanılır (kart #1306).
    const istasyonId = kaynak.tur === 'makine' ? makine?.istasyonId ?? null : (await isEmriOzeti(db, i.id))?.istasyonId ?? kisiIstasyonu.get(kaynak.id) ?? null;
    if (istasyonId === null) { atlanan += 1; continue; }
    if (!istasyonById.has(istasyonId)) continue;
    const net = await araliklar(kaynak.tur, kaynak.id);
    const sure = birimSure(i, kaynak.tur === 'makine' ? kaynak.id : null);
    // Kart 783: ilk ayar yalnız yerleşim bugün başladıysa ve iş emrinin önceki günlerde sağlamı yoksa düşülür; bilinmeyen ayar 0 sayılır.
    const onceki = oncekiSaglam.get(i.id)?.saglam ?? 0;
    const ayarKalanDk = y.baslangic.getTime() >= gunBasi && onceki === 0 ? ayarSure(i, kaynak.tur === 'makine' ? kaynak.id : null) : 0;
    hesaplanan.push({
      isEmriId: i.id, kaynak, istasyonId,
      beklenen: net === null ? null : isEmriBeklenenAdet({
        adet: kalanAdet(i.adimAdedi ?? i.adet, onceki), birimSureDk: sure, verimYuzde: verim.get(istasyonId) ?? 100,
        baslangic: y.baslangic.getTime(), bitis: y.bitis.getTime(), araliklar: net, gunBasi, simdi, ayarKalanDk,
      }),
      planli: net === null ? null : araliklariKes(net, Math.max(y.baslangic.getTime(), gunBasi), Math.min(y.bitis.getTime(), simdi)),
    });
  }
  // Gün kaydındaki iş emri bugünkü hesapta yoksa (gün içinde bitti ya da plandan çıktı) kaydedilen beklenen kalır.
  const gunKaydi = await sorgular.anomaliSatirlari(db, tarih, tarih, ['is_emri']);
  // Günün planındaki bütün iş emirleri, Günlük hedef'in kuralıyla (4978): o gün plan yeri olan ya da gün başı planında veya gün kaydında olan.
  // Başka güne planlı iş bugün üretilirse bugünün açığını kapatmaz. Gün, gece vardiyası sürdükçe uzar. Kapsamdan ve `dar`dan bağımsızdır, yoksa
  // başka istasyonda planlı iş kişide plan dışı görünürdü (4962).
  const planSonu = Math.max(tesisGunBasi(gunEkle(tarih, 1)), Date.parse(gunSonu));
  const plandakiler = [...new Set([
    ...(await canliYerlerAraligi(db, new Date(gunBasi), new Date(planSonu))).map((y) => y.isEmriId),
    ...(await sorgular.gunlukHedefKayitlari(db, tarih)).filter((k) => k.tur === 'planlanan').map((k) => k.isEmriId),
    ...gunKaydi.map((r) => r.kimlik),
  ])];
  const planda = new Set(plandakiler);
  const kayitli = gunKaydi
    .filter((r) => r.kaynakTur !== null && r.kaynakId !== null && r.istasyonId !== null && istasyonById.has(r.istasyonId) && kaynakIlgili(r.kaynakTur, r.kaynakId));
  const kayitliById = new Map(kayitli.map((r) => [r.kimlik, r]));
  const birlesik = isEmriBeklenenBirlestir(new Map(hesaplanan.map((h) => [h.isEmriId, h.beklenen])), new Map(kayitli.map((r) => [r.kimlik, r.beklenen])));
  const isler: Omit<IsEmriAnomalisi, 'uretilen'>[] = [...hesaplanan];
  for (const [isEmriId, b] of birlesik) {
    const r = kayitliById.get(isEmriId);
    if (!b.kayittan || r === undefined || r.kaynakTur === null || r.kaynakId === null || r.istasyonId === null) continue;
    isler.push({ isEmriId, kaynak: { tur: r.kaynakTur, id: r.kaynakId }, istasyonId: r.istasyonId, beklenen: b.beklenen, planli: [] });
  }
  const isEmriUretimi = await aralikAdetleri(db, 'is_emri', isler.map((s) => s.isEmriId), gunBasiMetni, gunSonu);
  const bugunBitenler = new Set((await bitenIsEmirleri(db, gunBasiMetni, gunSonu, [...istasyonById.keys()])).map((b) => b.isEmriId));
  const hesaplananlar = new Set(hesaplanan.map((h) => h.isEmriId));
  const tumIsler: IsEmriAnomalisi[] = isler.map((s) => {
    const uretilen = isEmriUretimi.get(s.isEmriId)?.saglam ?? 0;
    const kayittan = !hesaplananlar.has(s.isEmriId);
    return { ...s, uretilen, ...(kayittan && bugunBitenler.has(s.isEmriId) ? { beklenen: bitenIsBeklenen(s.beklenen, uretilen) } : {}) };
  });

  const makineIsleri = new Map<number, IsEmriAnomalisi[]>();
  const kisiIsleri = new Map<number, IsEmriAnomalisi[]>();
  const istasyonIsleri = new Map<number, IsEmriAnomalisi[]>();
  const kisiKaynakIstasyonu = new Map<number, number>();
  for (const s of tumIsler) {
    const hedef = s.kaynak.tur === 'makine' ? makineIsleri : kisiIsleri;
    hedef.set(s.kaynak.id, [...(hedef.get(s.kaynak.id) ?? []), s]);
    istasyonIsleri.set(s.istasyonId, [...(istasyonIsleri.get(s.istasyonId) ?? []), s]);
    if (s.kaynak.tur === 'kisi') kisiKaynakIstasyonu.set(s.kaynak.id, s.istasyonId);
  }
  // Makinenin istasyonu: canlı makine kaydı, yoksa (pasif ya da kaldırılmış) iş emrinin kaydedilen istasyonu.
  const makineIstasyonu = (m: number): number | null => makineById.get(m)?.istasyonId ?? makineIsleri.get(m)?.[0]?.istasyonId ?? null;

  const izinli = new Set(await izinliKisiler(db, tarih));
  const makinedekiler = new Map<number, number[]>();
  const makineYuzdesi = new Map<number, number>();
  const kisininMakineleri = new Map<number, { makineId: number; yuzde: number }[]>();
  for (const a of atamalar) {
    makinedekiler.set(a.makineId, [...(makinedekiler.get(a.makineId) ?? []), a.kisiId]);
    makineYuzdesi.set(a.makineId, (makineYuzdesi.get(a.makineId) ?? 0) + Number(a.yuzde));
    if (makineIsleri.has(a.makineId)) kisininMakineleri.set(a.kisiId, [...(kisininMakineleri.get(a.kisiId) ?? []), { makineId: a.makineId, yuzde: Number(a.yuzde) }]);
  }
  const toplamlar = (isler: readonly IsEmriAnomalisi[]) => ({ beklenen: kesinToplam(isler.map((s) => s.beklenen)) });

  const makineHamlari = new Map([...makineIsleri].map(([id, isler]) => [id, toplamlar(isler)]));
  const kisiHamlari = new Map([...kisiIsleri].map(([id, isler]) => [id, toplamlar(isler)]));
  const makineUretimi = dar === undefined ? await aralikAdetleri(db, 'makine', [...makineHamlari.keys()], gunBasiMetni, gunSonu) : new Map<number, { saglam: number; hurda: number }>();
  const makinePlanli = dar === undefined ? await aralikAdetleri(db, 'makine', [...makineHamlari.keys()], gunBasiMetni, gunSonu, plandakiler) : new Map<number, { saglam: number }>();
  const makineler: AnomaliMakineSatiri[] = [...(dar === undefined ? makineHamlari : [])].flatMap(([makineId, ham]) => {
    const makine = makineById.get(makineId);
    const istasyonId = makineIstasyonu(makineId);
    if (istasyonId === null) return [];
    const { uretilen, planDisi } = planliUretim(makineUretimi.get(makineId)?.saglam ?? 0, makinePlanli.get(makineId)?.saglam ?? 0);
    const k = kaynakKarsilastir({
      beklenen: ham.beklenen, uretilen,
      izinli: makineIzinliMi(makinedekiler.get(makineId) ?? [], izinli), toleransYuzde: esikler.adetToleransYuzde,
    });
    return [{
      makineId, kod: makine?.kod ?? `#${makineId}`, ad: makine?.ad ?? '', istasyonId, beklenen: yuvarlaVeyaBos(k.beklenen), uretilen: k.uretilen,
      hurda: makineUretimi.get(makineId)?.hurda ?? 0, planDisi, fark: yuvarlaVeyaBos(k.fark), durum: k.durum,
    }];
  }).sort((a, b) => a.kod.localeCompare(b.kod));

  const kisiKimlikleri = new Set([...kisiHamlari.keys(), ...kisininMakineleri.keys()]);
  const adlar = dar === undefined ? await kisiAdlari(db, [...kisiKimlikleri]) : new Map<number, string>();
  const kisiUretimi = await aralikAdetleri(db, 'kisi', [...kisiKimlikleri], gunBasiMetni, gunSonu);
  const kisiPlanli = await aralikAdetleri(db, 'kisi', [...kisiKimlikleri], gunBasiMetni, gunSonu, plandakiler);
  const standart = dar === undefined ? await standartSureler(db, [...kisiKimlikleri], gunBasiMetni, gunSonu) : new Map<number, { standartSaniye: number }>();
  const katilim = dar === undefined ? await katilimSureleri(db, [...kisiKimlikleri], gunBasiMetni, gunSonu) : new Map<number, number>();
  const kisiOlcumleri = new Map([...kisiKimlikleri].map((k) => [k, {
    // Sağlam girişi yoksa standart süre sıfırdır (çalışıp üretmeyen kişi); çalışma kaydı yoksa çalışılan süre bilinmez.
    standartSn: katilim.has(k) ? standart.get(k)?.standartSaniye ?? 0 : null,
    calisilanSn: katilim.get(k) ?? null,
  }]));
  // Planı olmayan ama sayımı olan istasyon da satır alır: bütün sayımı plan dışıdır (AR-AN-10).
  const istasyonUretimi = dar === undefined ? await aralikAdetleri(db, 'istasyon', [...istasyonById.keys()], gunBasiMetni, gunSonu) : new Map<number, { saglam: number; hurda: number }>();
  // Plan dışı farkı istasyon toplamıyla aynı kaynaktan: kabul edilen hatalı parça planlı iş emrinindir, plan dışı değildir (4830).
  const islenenIsEmirleri = dar === undefined ? await aralikAdetleri(db, 'is_emri_islenen', tumIsler.map((s) => s.isEmriId), gunBasiMetni, gunSonu) : new Map<number, { saglam: number }>();
  const satirIstasyonlari = dar === undefined ? [...new Set([...istasyonIsleri.keys(), ...istasyonUretimi.keys()])] : [];
  const sonGirisMetinleri = dar === undefined ? await sonGirisler(db, 'istasyon_girisi', satirIstasyonlari) : new Map<number, string>();
  const emek = dar === undefined ? await emekVerimleri(db, [...kisiKimlikleri], tarih, tarih, simdi, gt) : new Map<number, EmekVerimi>();
  const kisiler: AnomaliKisiSatiri[] = [...kisiKimlikleri].map((kisiId) => {
    const makineSirasi = kisininMakineleri.get(kisiId) ?? [];
    const kendi = kisiHamlari.get(kisiId);
    const beklenen = kisiBeklenen(
      makineSirasi.map((m) => ({ beklenen: makineHamlari.get(m.makineId)?.beklenen ?? null, yuzde: m.yuzde, makineToplamYuzde: makineYuzdesi.get(m.makineId) ?? 0 })),
      kendi ? [kendi.beklenen] : [],
    );
    const { uretilen, planDisi } = planliUretim(kisiUretimi.get(kisiId)?.saglam ?? 0, kisiPlanli.get(kisiId)?.saglam ?? 0);
    const k = kaynakKarsilastir({ beklenen, uretilen, izinli: izinli.has(kisiId), toleransYuzde: esikler.adetToleransYuzde });
    const olcum = kisiOlcumleri.get(kisiId);
    return {
      kisiId, ad: adlar.get(kisiId) ?? `Kişi ${kisiId}`, beklenen: yuvarlaVeyaBos(k.beklenen), uretilen: k.uretilen, hurda: kisiUretimi.get(kisiId)?.hurda ?? 0, planDisi,
      fark: yuvarlaVeyaBos(k.fark), durum: k.durum, performans: yuvarlaVeyaBos(performansOrani(olcum?.standartSn ?? null, olcum?.calisilanSn ?? null)),
      emekVerimi: yuvarlaVeyaBos(emek.get(kisiId)?.oran ?? null),
    };
  }).sort((a, b) => a.ad.localeCompare(b.ad));

  // İstasyon beklenenine izinli kişi girmez: atananların hepsi izinli makine ve izinli kişinin kendi yerleşimleri düşer; üretilen olduğu gibi kalır.
  const istasyonlarSatiri: AnomaliIstasyonSatiri[] = [];
  const istasyonIsaretleri = new Map<number, boolean | null>();
  const istasyonToplamlari = new Map<number, number>();
  const kapasiteKaynaklariHaritasi = await kapasiteKaynaklari(db, [...satirIstasyonlari]);
  for (const istasyonId of satirIstasyonlari) {
    const istasyon = istasyonById.get(istasyonId);
    if (istasyon === undefined) continue;
    const haricMakineler = new Set([...makineIsleri.keys()].filter((m) => makineIstasyonu(m) === istasyonId && makineIzinliMi(makinedekiler.get(m) ?? [], izinli)));
    const haricKisiler = new Set([...kisiIsleri.keys()].filter((k) => kisiKaynakIstasyonu.get(k) === istasyonId && izinli.has(k)));
    const katkilar = [
      ...[...makineIsleri].filter(([m]) => !haricMakineler.has(m)).flatMap(([, s]) => s).filter((s) => s.istasyonId === istasyonId),
      ...[...kisiIsleri].filter(([k]) => !haricKisiler.has(k)).flatMap(([, s]) => s).filter((s) => s.istasyonId === istasyonId),
    ];
    const beklenen = kesinToplam(katkilar.map((x) => x.beklenen));
    // AR-AN-10: üretilen plandaki iş emirlerinin (izinli kaynaktakiler dahil) sayımıdır; geri kalan sayım plan dışıdır.
    const istasyonToplami = istasyonUretimi.get(istasyonId)?.saglam ?? 0;
    istasyonToplamlari.set(istasyonId, istasyonToplami);
    const { uretilen, planDisi } = planliUretim(istasyonToplami, (istasyonIsleri.get(istasyonId) ?? []).filter((s) => planda.has(s.isEmriId)).reduce((t, s) => t + (islenenIsEmirleri.get(s.isEmriId)?.saglam ?? 0), 0));
    // AR-AN-1: son girişten (yoksa gün başından) beri yalnız planlı pencerelerin net aktif dakikası; kaynaklardan birinin vardiyası bilinmiyorsa süre bilinmez.
    const planli = katkilar.map((x) => x.planli);
    const sonGirisMetni = sonGirisMetinleri.get(istasyonId);
    const girisYokAktifDk: number | null = planli.some((p) => p === null) ? null
      : girisYokAktifDakika(araliklariBirlestir(planli.flatMap((p) => p ?? [])), sonGirisMetni === undefined ? null : Date.parse(sonGirisMetni), gunBasi, simdi);
    const girisYok = girisYokMu({ girisYokAktifDk, esikDk: esikler.girisYokDk, beklenen });
    const adetEksik = adetEksikMi({ uretilen, beklenen, toleransYuzde: esikler.adetToleransYuzde });
    istasyonIsaretleri.set(istasyonId, istasyonIsaretli(girisYok, adetEksik));
    istasyonlarSatiri.push({
      istasyonId, kod: istasyon.kod, ad: istasyon.ad,
      kapasiteKaynagi: kapasiteKaynaklariHaritasi.get(istasyonId) ?? 'makine',
      beklenen: yuvarlaVeyaBos(beklenen), uretilen,
      oran: yuvarlaVeyaBos(uretimOrani(uretilen, beklenen)),
      girisYokDk: girisYokAktifDk, girisYok, adetEksik,
      hurda: istasyonUretimi.get(istasyonId)?.hurda ?? 0, planDisi,
    });
  }
  istasyonlarSatiri.sort((a, b) => a.kod.localeCompare(b.kod));
  const toplam = toplamOran(istasyonlarSatiri);
  const performans = donemTopla([...kisiOlcumleri.values()].map((o) => ({ beklenen: null, uretilen: null, hurda: null, isaret: null, ...o }))).performans;

  return {
    cevap: {
      tarih, hesaplama: new Date(simdi).toISOString(), esikler,
      toplam: {
        beklenen: yuvarla(toplam.beklenen), uretilen: toplam.uretilen, oran: yuvarlaVeyaBos(toplam.oran),
        hurda: istasyonlarSatiri.reduce((t, i) => t + (i.hurda ?? 0), 0), performans: yuvarlaVeyaBos(performans),
        planDisi: istasyonlarSatiri.reduce((t, i) => t + (i.planDisi ?? 0), 0),
      },
      istasyonlar: istasyonlarSatiri, makineler, kisiler, atlanan,
    },
    isEmirleri: tumIsler.filter((s) => planda.has(s.isEmriId)),
    kisiIstasyonlari: new Map([...kisiKimlikleri].map((k) => [k, kisiKaynakIstasyonu.get(k) ?? kisiIstasyonu.get(k) ?? null])),
    kisiOlcumleri,
    istasyonIsaretleri,
    istasyonToplamlari,
  };
}

const KISI_KIRILIMI: Islem = 'arkon.anomali-kisi';

export interface EmekVerimi {
  // Kişinin girdiği sağlamın standart süresi (saniye); sağlamı yoksa 0.
  standartSn: number;
  // Vardiya mesaisi, izinli gün hariç (saniye); takvimi bilinmiyorsa null.
  mesaiSn: number | null;
  // AR-AN-12; mesai yoksa null.
  oran: number | null;
}

// Emek verimi (kart #1324): [bas, bit] tesis günlerinde (ikisi dahil, şimdiye kadar) kişinin girdiği sağlamın standart süresi / vardiya mesaisi.
// Mesai vardiya takvimi ile İK'nın onaylı fazla mesaisidir (fazla mesai, hafta tatili ve resmi tatil çalışması); izin İK'dan okunur; katılım
// süresi kullanılmaz. Vardiya'da planlı fazla mesaisi olan gün (takvim `fazlaMesaiDakika`) İK saati eklenmez. Anomali kişi
// kırılımı ve Operatör Özetim aynı hesabı okur. Yetki ve kapsam çağıranındır.
// Gece vardiyası başladığı güne sayılır (Terminal kural 5/5): günün mesaisi o gün başlayan vardiyalardır, sağlam kişinin dönem penceresinden
// (dönemden önceki gün başlayan vardiyanın bitişinden dönemin son günü başlayan vardiyanın bitişine) okunur.
export async function emekVerimleri(
  db: Db, kisiIdleri: readonly number[], bas: string, bit: string, simdi: number = Date.now(), verilen?: GunTakvimleri,
): Promise<Map<number, EmekVerimi>> {
  const kisiler = [...new Set(kisiIdleri)];
  if (kisiler.length === 0 || bit < bas) return new Map();
  const gt = verilen ?? gunTakvimleri(db);
  await gt.onYukle(kisiler.map((id) => ({ tur: 'kisi' as const, id })), tarihEkle(bas, -1), bit);
  const takvimler = await calismaTakvimleri(db, kisiler.map((id) => ({ tur: 'kisi' as const, id })), { baslangic: bas, bitis: bit });
  const gunler: { tarih: string; bas: number; izinli: Set<number> }[] = [];
  for (let t = bas; t <= bit; t = tarihEkle(t, 1)) {
    const gunBasi = tesisGunBasi(t);
    if (gunBasi > simdi) break;
    gunler.push({ tarih: t, bas: gunBasi, izinli: new Set(await izinliKisiler(db, t)) });
  }
  const standart = new Map<number, { standartSaniye: number }>();
  for (const id of kisiler) {
    const k = { tur: 'kisi' as const, id };
    const pencere = [await gt.sinir([k], tarihEkle(bas, -1)), await gt.sinir([k], bit)].map((an) => new Date(an).toISOString()) as [string, string];
    const s = (await standartSureler(db, [id], ...pencere)).get(id);
    if (s !== undefined) standart.set(id, s);
  }
  // Onaylı fazla mesai, kişi ve gün başına saniye; saati bilinmeyen ya da onaylanmamış satır sayılmaz. Bugün şimdiye kadar değil, kayıttaki saat sayılır.
  const fazla = new Map<number, Map<string, number>>();
  for (const id of kisiler) {
    const gunluk = new Map<string, number>();
    for (const r of (await kisininFazlaMesaisi(db, id, bas, bit))?.satirlar ?? []) {
      if (r.onay !== 'Onaylandı' || r.saat === null || !(r.saat > 0)) continue;
      gunluk.set(r.tarih, (gunluk.get(r.tarih) ?? 0) + r.saat * 3600);
    }
    fazla.set(id, gunluk);
  }
  const sonuc = new Map<number, EmekVerimi>();
  for (const id of kisiler) {
    const k = { tur: 'kisi' as const, id };
    const takvim = takvimler.get(`kisi:${id}`);
    // Planlı fazla mesai takvimin aralıklarındadır; o gün İK saati ayrıca sayılmaz (çift sayım olmasın: plan esastır).
    const planliFazla = new Set((takvim?.gunler ?? []).filter((g) => (g.fazlaMesaiDakika ?? 0) > 0).map((g) => g.tarih));
    const gunluk = [];
    for (const g of gunler) {
      gunluk.push({
        bas: g.bas, bit: await gt.sinir([k], g.tarih), araliklar: await gt.araliklar(k, g.tarih), izinli: g.izinli.has(id),
        fazlaMesaiSn: planliFazla.has(g.tarih) ? 0 : fazla.get(id)?.get(g.tarih) ?? 0,
      });
    }
    const mesaiSn = mesaiSaniyesi({ araliklar: takvim ? [] : null, simdi, gunler: gunluk });
    const standartSn = standart.get(id)?.standartSaniye ?? 0;
    sonuc.set(id, { standartSn, mesaiSn, oran: emekVerimi(standartSn, mesaiSn) });
  }
  return sonuc;
}

// Kişi kırılımını yalnız arkon.anomali-kisi gören okur (kart #1306: yalnız yönetici); öbürüne null.
export async function anomaliler(
  db: Db, kullanici: Kullanici, verilenEsikler?: AnomaliEsikleri, simdi: number = Date.now(),
): Promise<AnomaliCevabi> {
  const esikler = verilenEsikler ?? await anomaliEsikleri(db);
  const kapsam = await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri);
  const { cevap } = await anomaliHesapla(db, kapsam, esikler, simdi);
  return { ...cevap, kisiler: islemVarMi(kullanici, KISI_KIRILIMI) ? cevap.kisiler : null };
}

/* ---------------- Üretim anomalisi gün kaydı (kart #1306) ---------------- */

// İş kişisizdir: kayıt bütün istasyonlar için tutulur, okuma kişinin kapsamıyla süzülür. Kaynağın boş listesi "kısıt yok" demektir.
const kisitsiz = async (): Promise<readonly number[]> => [];

function kayitSatirlari(tarih: string, h: AnomaliHesabi): sorgular.AnomaliKayitSatiri[] {
  const bos = { kaynakTur: null, kaynakId: null, standartSn: null, calisilanSn: null } as const;
  return [
    ...h.cevap.istasyonlar.map((i) => ({
      ...bos, tarih, kirilim: 'istasyon' as const, kimlik: i.istasyonId, istasyonId: i.istasyonId,
      beklenen: i.beklenen, uretilen: h.istasyonToplamlari.get(i.istasyonId) ?? i.uretilen, hurda: i.hurda, isaret: h.istasyonIsaretleri.get(i.istasyonId) ?? null,
    })),
    ...h.cevap.makineler.map((m) => ({
      ...bos, tarih, kirilim: 'makine' as const, kimlik: m.makineId, istasyonId: m.istasyonId,
      beklenen: m.beklenen, uretilen: m.uretilen, hurda: m.hurda, isaret: m.durum === 'isaret' ? true : m.durum === 'normal' ? false : null,
    })),
    ...h.cevap.kisiler.map((k) => ({
      ...bos, tarih, kirilim: 'kisi' as const, kimlik: k.kisiId, istasyonId: h.kisiIstasyonlari.get(k.kisiId) ?? null,
      beklenen: k.beklenen, uretilen: k.uretilen, hurda: k.hurda, isaret: k.durum === 'isaret' ? true : k.durum === 'normal' ? false : null,
      standartSn: h.kisiOlcumleri.get(k.kisiId)?.standartSn ?? null, calisilanSn: h.kisiOlcumleri.get(k.kisiId)?.calisilanSn ?? null,
    })),
    ...h.isEmirleri.map((s) => ({
      ...bos, tarih, kirilim: 'is_emri' as const, kimlik: s.isEmriId, istasyonId: s.istasyonId, kaynakTur: s.kaynak.tur, kaynakId: s.kaynak.id,
      beklenen: s.beklenen, uretilen: s.uretilen, hurda: null, isaret: null,
    })),
  ];
}

async function gunuYaz(db: Db, kapsam: Kapsam, esikler: AnomaliEsikleri, tarih: string, simdi: number, gt: GunTakvimleri): Promise<void> {
  if (!(await sorgular.anomaliGunuAc(db, { tarih, hesaplama: new Date(simdi).toISOString(), ...esikler }))) return;
  await sorgular.anomaliSatirlariYenile(db, tarih, kayitSatirlari(tarih, await anomaliHesapla(db, kapsam, esikler, simdi, { tarih, gt })));
}

// Zamanlayıcı işi: etkin açık gün yenilenir (gece vardiyası sürerken dün); kapanış anı gelmiş açık gün, o gün başlayan son vardiyanın
// bitişiyle bir kez daha hesaplanır ve kesinleşir (AR-AN-7, Terminal kural 5/5). Kesin gün yeniden yazılmaz.
export async function anomaliGunuKaydet(db: Db, simdi: number = Date.now()): Promise<void> {
  const kapsam = await kisininKapsami(db, 0, kisitsiz);
  const esikler = await anomaliEsikleri(db);
  const gt = gunTakvimleri(db);
  const kaynaklar = planKaynaklari(await planlanacakIsEmirleri(db));
  await gt.onYukle(kaynaklar, gunEkle(tesisGunu(simdi), -2), tesisGunu(simdi));
  const bugun = await etkinTesisGunu(gt, kaynaklar, simdi);
  const aciklar = (await sorgular.anomaliGunleri(db, gunEkle(bugun, -366), gunEkle(bugun, -1))).filter((g) => g.durum === 'acik').map((g) => g.tarih);
  const kapanislar = new Map<string, number>();
  for (const t of aciklar) kapanislar.set(t, await gt.sinir(kaynaklar, t));
  for (const tarih of kapanacakGunler({ aciklar, simdi, kapanis: (t) => kapanislar.get(t) ?? tesisGunBasi(gunEkle(t, 1)) })) {
    await gunuYaz(db, kapsam, esikler, tarih, (kapanislar.get(tarih) ?? tesisGunBasi(gunEkle(tarih, 1))) - 1, gt);
    await sorgular.anomaliGunuKesinlestir(db, tarih);
  }
  await gunuYaz(db, kapsam, esikler, bugun, simdi, gt);
}

const donemOlcusu = (t: DonemToplami) => ({
  beklenen: yuvarla(t.beklenen), uretilen: t.uretilen, hurda: t.hurda, oran: yuvarlaVeyaBos(t.oran), performans: yuvarlaVeyaBos(t.performans),
});

// Gün, hafta, ay istatistiği kaydedilmiş günlerden okunur (AR-AN-5, AR-AN-8). Kişi kırılımı yalnız arkon.anomali-kisi ile; satırlar kapsamla süzülür.
export async function anomaliIstatistigi(db: Db, kullanici: Kullanici, sorgu: { donem: AnomaliDonemi; tarih: string }): Promise<AnomaliIstatistikCevabi> {
  const { bas, bit } = donemAraligi(sorgu.donem, sorgu.tarih);
  const kapsam = await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri);
  const istasyonById = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i]));
  const kapsamda = (istasyonId: number | null): boolean => kapsamdaMi(kapsam, istasyonId === null ? null : istasyonById.get(istasyonId)?.isMerkeziId ?? null);
  const kayitliGunler = new Map((await sorgular.anomaliGunleri(db, bas, bit)).map((g) => [g.tarih, g.durum]));
  const kayitlar = (await sorgular.anomaliSatirlari(db, bas, bit, ['istasyon', 'makine', 'kisi', 'is_emri'])).filter((r) => kapsamda(r.istasyonId));
  // AR-AN-10: istasyon satırı günün bütün sayımını tutar; üretilen plandaki iş emirlerinin sayımıdır, geri kalanı plan dışı. İş emri
  // satırlarının hiçbirinde sayım olmayan gün eski kayıttır: plan dışı bilinmez.
  const planlilar = new Map<string, number>();
  const eskiGunler = new Set<string>();
  for (const r of kayitlar.filter((x) => x.kirilim === 'is_emri')) {
    if (r.uretilen === null) { eskiGunler.add(r.tarih); continue; }
    const anahtar = `${r.tarih}:${r.istasyonId ?? ''}`;
    planlilar.set(anahtar, (planlilar.get(anahtar) ?? 0) + r.uretilen);
  }
  for (const r of kayitlar) if (r.kirilim === 'is_emri' && r.uretilen !== null) eskiGunler.delete(r.tarih);
  const planDisilari = new Map<sorgular.AnomaliKayitSatiri, number | null>();
  const satirlar = kayitlar.filter((r) => r.kirilim !== 'is_emri').map((r) => {
    if (r.kirilim !== 'istasyon' || r.uretilen === null) return r;
    const p = planliUretim(r.uretilen, eskiGunler.has(r.tarih) ? null : planlilar.get(`${r.tarih}:${r.istasyonId ?? ''}`) ?? 0);
    const yeni = { ...r, uretilen: p.uretilen };
    planDisilari.set(yeni, p.planDisi);
    return yeni;
  });
  const planDisiToplami = (rs: readonly sorgular.AnomaliKayitSatiri[]): number => rs.reduce((t, r) => t + (planDisilari.get(r) ?? 0), 0);
  const planDisiBilinir = (rs: readonly sorgular.AnomaliKayitSatiri[]): boolean => rs.some((r) => planDisilari.get(r) != null);
  const olcu = (r: sorgular.AnomaliKayitSatiri): DonemSatiri => r;
  const kirilim = (k: sorgular.AnomaliKirilimi) => satirlar.filter((r) => r.kirilim === k);
  const kume = (k: sorgular.AnomaliKirilimi): Map<number, sorgular.AnomaliKayitSatiri[]> => {
    const m = new Map<number, sorgular.AnomaliKayitSatiri[]>();
    for (const r of kirilim(k)) m.set(r.kimlik, [...(m.get(r.kimlik) ?? []), r]);
    return m;
  };
  const performans = (rs: readonly sorgular.AnomaliKayitSatiri[]): number | null => donemTopla(rs.map(olcu)).performans;

  const gunler: AnomaliIstatistikCevabi['gunler'] = [];
  for (let t = bas; t <= bit; t = gunEkle(t, 1)) {
    const durum = kayitliGunler.get(t) ?? null;
    if (durum === null) {
      gunler.push({ tarih: t, durum, beklenen: null, uretilen: null, hurda: null, oran: null, performans: null, planDisi: null, isaretliIstasyon: null });
      continue;
    }
    const ist = kirilim('istasyon').filter((r) => r.tarih === t);
    const d = donemTopla(ist.map(olcu));
    gunler.push({
      tarih: t, durum, ...donemOlcusu(d), performans: yuvarlaVeyaBos(performans(kirilim('kisi').filter((r) => r.tarih === t))),
      planDisi: planDisiBilinir(ist) ? planDisiToplami(ist) : null, isaretliIstasyon: d.isaretliGun,
    });
  }
  const toplam = donemTopla(kirilim('istasyon').map(olcu));
  const donemKirilimi = (rs: readonly sorgular.AnomaliKayitSatiri[]) => {
    const d = donemTopla(rs.map(olcu));
    return { ...donemOlcusu(d), isaretliGun: d.isaretliGun, gun: d.gun };
  };

  const makineIdleri = [...kume('makine').keys()];
  const makineById = new Map((await aktifMakineler(db)).map((m) => [m.id, m]));
  for (const id of makineIdleri) {
    if (makineById.has(id)) continue;
    const m = await makineGetir(db, id);
    if (m !== null) makineById.set(id, m);
  }
  const kisiGorur = islemVarMi(kullanici, KISI_KIRILIMI);
  const kisiKumesi = kume('kisi');
  const adlar = kisiGorur ? await kisiAdlari(db, [...kisiKumesi.keys()]) : new Map<number, string>();
  // Emek verimi kayda yazılmaz, okuma anında dönemin mesaisiyle hesaplanır (kart #1324: kayıt tablosu değişmez). Gelecek günler sayılmaz.
  const emekBit = [bit, tesisGunu(Date.now())].sort()[0] ?? bit;
  const emek = kisiGorur ? await emekVerimleri(db, [...kisiKumesi.keys()], bas, emekBit) : new Map<number, EmekVerimi>();

  return {
    donem: sorgu.donem, bas, bit, gunler,
    toplam: { ...donemOlcusu(toplam), performans: yuvarlaVeyaBos(performans(kirilim('kisi'))), planDisi: planDisiToplami(kirilim('istasyon')), kayitliGun: kayitliGunler.size },
    istasyonlar: [...kume('istasyon')].map(([id, rs]) => ({
      istasyonId: id, kod: istasyonById.get(id)?.kod ?? `#${id}`, ad: istasyonById.get(id)?.ad ?? '', ...donemKirilimi(rs), planDisi: planDisiToplami(rs),
    })).sort((a, b) => a.kod.localeCompare(b.kod)),
    makineler: [...kume('makine')].map(([id, rs]) => ({
      makineId: id, kod: makineById.get(id)?.kod ?? `#${id}`, ad: makineById.get(id)?.ad ?? '', istasyonId: rs[rs.length - 1]?.istasyonId ?? null, ...donemKirilimi(rs),
    })).sort((a, b) => a.kod.localeCompare(b.kod)),
    kisiler: kisiGorur
      ? [...kisiKumesi].map(([id, rs]) => ({
        kisiId: id, ad: adlar.get(id) ?? `Kişi ${id}`, ...donemKirilimi(rs), emekVerimi: yuvarlaVeyaBos(emek.get(id)?.oran ?? null),
      })).sort((a, b) => a.ad.localeCompare(b.ad))
      : null,
  };
}

/* ── Operatör Özetim (kart #1295) ── */

// Kişinin iş merkezleri, istasyon ve makine atamasından (istasyonun iş merkezi). Ekip ve amir kapsamı bu eşlemeyle çözülür.
async function kisiIsMerkezleri(db: Db, tarih: string): Promise<Map<number, Set<number>>> {
  const merkez = new Map((await istasyonlar(db, { pasiflerDahil: false })).map((i) => [i.id, i.isMerkeziId]));
  const makineIstasyonu = new Map((await aktifMakineler(db)).map((m) => [m.id, m.istasyonId]));
  const sonuc = new Map<number, Set<number>>();
  const ekle = (kisiId: number, istasyonId: number | null | undefined): void => {
    const m = istasyonId === null || istasyonId === undefined ? null : merkez.get(istasyonId) ?? null;
    if (m === null) return;
    sonuc.set(kisiId, (sonuc.get(kisiId) ?? new Set()).add(m));
  };
  for (const a of await istasyonKisileri(db)) ekle(a.kisiId, a.istasyonId);
  for (const a of await makineKisiAtamalari(db, { tarih })) ekle(a.kisiId, makineIstasyonu.get(a.makineId));
  return sonuc;
}

const ozetYuvarla = (o: { kalite: number | null; saatlikSaglam: number | null }) => ({
  kalite: o.kalite === null ? null : Math.round(o.kalite * 1000) / 1000,
  saatlikSaglam: yuvarlaVeyaBos(o.saatlikSaglam),
});

const kesisirMi = (a: ReadonlySet<number> | undefined, b: ReadonlySet<number> | undefined): boolean =>
  a !== undefined && b !== undefined && [...a].some((x) => b.has(x));

// Kişi kendi özetini görür. Amir kendi iş merkezi kapsamındaki (atandığı istasyon ya da makine kapsamda) kişileri salt okur;
// kapsamsız kişi amire de açılmaz. Duruş kişiye yazılmaz, özette yoktur. Başarı ve ekip ortalaması bugünün plan hesabıdır.
export async function operatorOzeti(
  db: Db, kullanici: Kullanici, sorgu: { donem: OzetDonemi; kisiId?: number | undefined }, simdi: number = Date.now(),
): Promise<OperatorOzetiCevabi> {
  const amir = islemVarMi(kullanici, 'arkon.amir');
  if (!amir && !islemVarMi(kullanici, 'arkon.operator')) throw yetkiYok(ILETILER.ozetRolYok);
  const bugun = tesisGunu(simdi);
  const merkezleri = await kisiIsMerkezleri(db, bugun);
  let ekip: { id: number; ad: string }[] = [];
  if (amir) {
    const kapsam = await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri);
    const idler = [...merkezleri].filter(([, m]) => [...m].some((x) => kapsamdaMi(kapsam, x))).map(([id]) => id);
    const adlar = await kisiAdlari(db, idler);
    ekip = idler.map((id) => ({ id, ad: adlar.get(id) ?? `Kişi ${id}` })).sort((a, b) => a.ad.localeCompare(b.ad));
  }
  const kisiId = sorgu.kisiId ?? kullanici.id;
  if (kisiId !== kullanici.id && !ekip.some((k) => k.id === kisiId)) throw yetkiYok(ILETILER.ozetKapsamDisi);
  const ad = (await kisiAdlari(db, [kisiId])).get(kisiId);
  if (ad === undefined) throw bulunamadi();

  const gunAraligi = (tarih: string): [string, string] => [new Date(tesisGunBasi(tarih)).toISOString(), new Date(tesisGunBasi(tarihEkle(tarih, 1))).toISOString()];
  const baslangic = donemBaslangici(bugun, sorgu.donem);
  const [bas] = gunAraligi(baslangic);
  const [, bit] = gunAraligi(bugun);
  const adet = (await aralikAdetleri(db, 'kisi', [kisiId], bas, bit)).get(kisiId);
  const calismaSn = (await katilimSureleri(db, [kisiId], bas, bit)).get(kisiId) ?? null;
  const saglam = adet?.saglam ?? null;
  const hurda = adet?.hurda ?? null;

  // Kişi kırılımı ekranı yalnız arkon.anomali-kisi görür; Özetim yalnız kişinin kendi oranını ve adsız ekip ortalamasını verir, hesabı doğrudan okur.
  const kapsam = await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri);
  const ekibim = merkezleri.get(kisiId);
  const hesapKisileri = new Set([...merkezleri.keys()].filter((k) => k === kisiId || kesisirMi(merkezleri.get(k), ekibim)));
  hesapKisileri.add(kisiId);
  const { cevap: anomali } = await anomaliHesapla(db, kapsam, await anomaliEsikleri(db), simdi, undefined, hesapKisileri);
  const oran = (k: AnomaliKisiSatiri): number | null => (k.beklenen === null || k.beklenen <= 0 || k.uretilen === null ? null : k.uretilen / k.beklenen);
  const kendi = anomali.kisiler.find((k) => k.kisiId === kisiId);
  const ekipOranlari = anomali.kisiler.filter((k) => k.kisiId === kisiId || kesisirMi(merkezleri.get(k.kisiId), ekibim)).map(oran).filter((o): o is number => o !== null);

  // Son 7 gün, dönem ve rozet için bu ay: kayıtsız gün boş kalır.
  const ilkGun = [tarihEkle(bugun, -6), baslangic, donemBaslangici(bugun, 'ay')].sort()[0] ?? bugun;
  const verimler = new Map((await planAyarlari(db)).map((a) => [a.istasyonId, Number(a.verimYuzde)]));
  const takvimler = gunTakvimleri(db);
  const gecmisGunleri: string[] = [];
  for (let t = ilkGun; t < bugun; t = tarihEkle(t, 1)) if (t >= baslangic || t >= tarihEkle(bugun, -6)) gecmisGunleri.push(t);
  const gecmisPlan = await gecmisBeklenenler(db, kisiId, gecmisGunleri, verimler, takvimler);
  const gunler: (OzetGunu & { beklenen: number | null; standartla: number })[] = [];
  const gunListesi: string[] = [];
  for (let t = ilkGun; t <= bugun; t = tarihEkle(t, 1)) gunListesi.push(t);
  // Günler ardışıktır: günün sonu ertesi günün başıdır; bütün günlerin sayımı tek sorguda.
  const gunAdetleri = await gunlukAralikAdetleri(db, 'kisi', [kisiId], [...gunListesi.map((t) => gunAraligi(t)[0]), gunAraligi(bugun)[1]]);
  for (const [n, t] of gunListesi.entries()) {
    const g = gunAdetleri[n]?.get(kisiId);
    const plan = t === bugun ? { beklenen: kendi?.beklenen ?? null, standartla: 0 } : gecmisPlan.get(t) ?? { beklenen: null, standartla: 0 };
    gunler.push({ tarih: t, saglam: g?.saglam ?? null, hurda: g?.hurda ?? null, ...plan });
  }
  const yediGun = tarihEkle(bugun, -6);
  // Bugünün beklenen adedi plandan geldiği için üretileni de plandaki işlerdendir (4962); geçmiş günün beklenen adedi zaten çalıştığı işlerdendir.
  const basari = donemBasarisi(gunler.filter((g) => g.tarih >= baslangic)
    .map((g) => (g.tarih === bugun && g.saglam !== null && kendi ? { ...g, saglam: kendi.uretilen } : g)));

  const standart = (await standartSureler(db, [kisiId], bas, bit)).get(kisiId);
  const isler = (await kisininIsEmirleri(db, kisiId, bas, bit)).map((i) => ({
    isEmriId: i.isEmriId, emirNo: i.emirNo, parca: [i.urun.parcaNo, i.urun.parcaAd].filter(Boolean).join(' · '), opNo: i.opNo, adimAdi: i.adimAdi,
    durum: i.durum, saglam: i.saglam, hurda: i.hurda, saniye: i.saniye,
  }));

  return {
    kisi: { id: kisiId, ad }, donem: sorgu.donem, baslangic, bitis: bugun, hesaplama: new Date(simdi).toISOString(),
    saglam, hurda, calismaSn, ...ozetYuvarla(ozetOranlari(saglam, hurda, calismaSn)),
    basari: basari === null ? null : { ...basari, oran: yuvarla(basari.oran), beklenen: yuvarla(basari.beklenen) },
    verim: standart === undefined || calismaSn === null || calismaSn <= 0 ? null : { oran: yuvarla(standart.standartSaniye / calismaSn), suresizSaglam: standart.suresizSaglam },
    isler,
    hurdaNedenleri: (await kisininHurdaNedenleri(db, kisiId, bas, bit)).map(({ kod, ad: nedenAdi, adet: n }) => ({ kod, ad: nedenAdi, adet: n })),
    ekipOrtalamasi: sorgu.donem !== 'gun' ? null : yuvarlaVeyaBos(ekipOrtalamasi(ekipOranlari)),
    gunler: gunler.filter((g) => g.tarih >= yediGun).map(({ tarih, saglam: s, hurda: h, beklenen }) => ({ tarih, saglam: s, hurda: h, beklenen: yuvarlaVeyaBos(beklenen) })),
    rozetler: ozetRozetleri(gunler, bugun),
    emekVerimi: emekOzeti((await emekVerimleri(db, [kisiId], baslangic, bugun, simdi)).get(kisiId)),
    yetkiler: await kisininYetkileri(db, kisiId, bugun),
    ...(await kisininMesaiVeIzni(db, kisiId, bugun, kisiId === kullanici.id || islemVarMi(kullanici, 'ik.oku'))),
    ekip,
  };
}

// Mesai Vardiya takviminden (plan), fazla mesai ve izin İK'dan. Ortak terminal ayrımı yok (kullanıcı kararı): kişi kendi oturumunda, amir
// kapsamındaki kişide görür; yetki operatorOzeti'nin başındadır. Fazla mesai yılı takvim yılıdır. Rapor izninin türünü yalnız kişi ve İK görür (IK-90).
async function kisininMesaiVeIzni(
  db: Db, kisiId: number, bugun: string, turuGorur: boolean,
): Promise<Pick<OperatorOzetiCevabi, 'mesailer' | 'fazlaMesai' | 'izinler'>> {
  // Dün de okunur: dün başlayan gece vardiyasının bugüne taşan parçası düne yazılsın, sonra dün atılır.
  const takvim = await calismaTakvimi(db, { tur: 'kisi', id: kisiId }, { baslangic: tarihEkle(bugun, -1), bitis: tarihEkle(bugun, 6) });
  const ay = await kisininFazlaMesaisi(db, kisiId, donemBaslangici(bugun, 'ay'), bugun);
  const yil = ay === null ? null : await kisininFazlaMesaisi(db, kisiId, `${bugun.slice(0, 4)}-01-01`, bugun);
  const kalan = await kisininKalanIzni(db, kisiId, bugun);
  const izinler = kalan === null ? null : await kisininIzinleri(db, kisiId, bugun, tarihEkle(bugun, 180));
  return {
    mesailer: takvim === null ? null : mesaiGunleri(takvim.gunler, takvim.araliklar).slice(1),
    fazlaMesai: ay === null || yil === null ? null : {
      aySaat: fazlaMesaiSaati(ay.satirlar),
      yilSaat: fazlaMesaiSaati(yil.satirlar),
      bekleyenSaat: fazlaMesaiSaati(yil.satirlar.filter((r) => r.onay === 'Beklemede')),
      yillikSinirSaat: yil.yillikSinirSaat,
      satirlar: [...ay.satirlar].reverse(),
    },
    izinler: kalan === null ? null : {
      ...kalan,
      yaklasan: (izinler ?? []).flatMap((i) => (i.durum === 'Beklemede' || i.durum === 'Onaylandı' ? [{ ...i, tur: turuGorur ? i.tur : genelIzinTuru(i.tur), durum: i.durum }] : [])),
    },
  };
}

const emekOzeti = (e: EmekVerimi | undefined): OperatorOzetiCevabi['emekVerimi'] => ({
  oran: yuvarlaVeyaBos(e?.oran ?? null), standartSn: Math.round(e?.standartSn ?? 0), mesaiSn: e?.mesaiSn == null ? null : Math.round(e.mesaiSn),
});

// Kişinin bugünkü istasyon ve makine atamaları (istasyonlar modülü); pasif istasyon ve makine düşer.
async function kisininYetkileri(db: Db, kisiId: number, tarih: string): Promise<OperatorOzetiCevabi['yetkiler']> {
  const istasyonById = new Map((await istasyonlar(db, { pasiflerDahil: false })).map((i) => [i.id, i]));
  const makineById = new Map((await aktifMakineler(db)).map((m) => [m.id, m]));
  const istasyonIdleri = (await yetkiliIstasyonIdleri(db, kisiId, tarih)).get(kisiId) ?? new Set<number>();
  const makineIdleri = new Set((await makineKisiAtamalari(db, { kisiId, tarih })).map((a) => a.makineId));
  const sira = <T extends { kod: string }>(a: T, b: T): number => a.kod.localeCompare(b.kod);
  return {
    istasyonlar: [...istasyonIdleri].flatMap((id) => { const i = istasyonById.get(id); return i ? [{ id, kod: i.kod, ad: i.ad }] : []; }).sort(sira),
    makineler: [...makineIdleri].flatMap((id) => {
      const m = makineById.get(id);
      return m ? [{ id, kod: m.kod, ad: m.ad, istasyonKodu: m.istasyonId === null ? null : istasyonById.get(m.istasyonId)?.kod ?? null }] : [];
    }).sort(sira),
  };
}

// Geçmiş günlerin beklenen adedi: kişinin o gün çalıştığı (sayımı ya da katılımı olan) iş emirlerinin plan yerleşimi, kaynağın o günkü
// net çalışma aralıklarıyla kesişir (Anomali'nin hesabı, gün sonuna kadar). Yerleşimi olmayan iş emrinde katılım süresi / birim süre
// (`standartla` sayılır). Parçalardan biri bilinmiyorsa gün bilinmez; o gün iş yoksa null. Günün işleri günlük okunur; plan, iş emri bilgisi ve
// vardiya takvimi bütün günler için tek turda alınır (gün ve iş sayısıyla sorgu büyümesin diye).
async function gecmisBeklenenler(
  db: Db, kisiId: number, tarihler: readonly string[], verimler: ReadonlyMap<number, number>, takvimler: GunTakvimleri,
): Promise<Map<string, { beklenen: number | null; standartla: number }>> {
  const sonuc = new Map<string, { beklenen: number | null; standartla: number }>();
  const gunIsleri = new Map<string, Awaited<ReturnType<typeof kisininIsEmirleri>>>();
  // İlk günden son güne ardışık günlerin işleri tek sorguda; istenmeyen ara günler okunur ama kullanılmaz.
  const sirali = [...tarihler].sort();
  const aralik: string[] = [];
  if (sirali.length > 0) for (let t = sirali[0] as string; t <= (sirali.at(-1) as string); t = tarihEkle(t, 1)) aralik.push(t);
  const gunSirasi = new Map(aralik.map((t, n) => [t, n]));
  const gunlukIsler = aralik.length === 0 ? [] : await kisininGunlukIsEmirleri(db, kisiId, [...aralik, tarihEkle(aralik.at(-1) as string, 1)].map((t) => new Date(tesisGunBasi(t)).toISOString()));
  for (const tarih of tarihler) {
    const isler = (gunlukIsler[gunSirasi.get(tarih) ?? -1] ?? []).filter((i) => i.isEmriId !== null);
    if (isler.length === 0) sonuc.set(tarih, { beklenen: null, standartla: 0 });
    else gunIsleri.set(tarih, isler);
  }
  const hepsi = [...new Set([...gunIsleri.values()].flatMap((isler) => isler.map((i) => i.isEmriId as number)))];
  if (hepsi.length === 0) return sonuc;
  const yerlesim = new Map((await canliSira(db, hepsi)).yerlesimler.map((y) => [y.isEmriId, y]));
  const bilgi = await isEmriPlanBilgileri(db, hepsi);
  const kaynaklar = planKaynaklari([...yerlesim.values()].map((y) => ({ kaynak: y.kaynak })));
  if (kaynaklar.length > 0) await takvimler.onYukle(kaynaklar, [...gunIsleri.keys()].sort()[0] as string, [...gunIsleri.keys()].sort().at(-1) as string);
  for (const [tarih, isler] of gunIsleri) {
    const gunBasi = tesisGunBasi(tarih);
    const parcalar: (number | null)[] = [];
    let standartla = 0;
    for (const i of isler) {
      const b = bilgi.get(i.isEmriId as number);
      const birimSureDk = b?.birimSureDk === null || b === undefined ? null : Number(b.birimSureDk);
      const y = yerlesim.get(i.isEmriId as number);
      if (b === undefined || birimSureDk === null || !(birimSureDk > 0)) { parcalar.push(null); continue; }
      if (y === undefined) {
        standartla += 1;
        parcalar.push(i.saniye === null ? null : Math.min(b.adet, i.saniye / 60 / birimSureDk));
        continue;
      }
      // Gece vardiyası başladığı güne sayılır (Terminal kural 5/5): o gün başlayan vardiyalar, son vardiyanın bitişine kadar.
      const net = await takvimler.araliklar(y.kaynak, tarih);
      parcalar.push(net === null ? null : isEmriBeklenenAdet({
        adet: b.adet, birimSureDk, verimYuzde: (b.istasyonId === null ? undefined : verimler.get(b.istasyonId)) ?? 100,
        baslangic: y.baslangic.getTime(), bitis: y.bitis.getTime(), araliklar: net, gunBasi, simdi: await takvimler.sinir([y.kaynak], tarih),
      }));
    }
    sonuc.set(tarih, { beklenen: kesinToplam(parcalar), standartla });
  }
  return sonuc;
}

// 2227-1 b: iş emrine özel hazırlık maddesi. Yetki uçta (arkon.hazirlik ya da arkon.yonetici yazar; planlama da okur); kişi ve zaman
// sunucudan. İş emri uretim-emirleri disari.ts ile okunur: olmayan 404, bitmiş iş emrinde yazma 409.
export async function hazirlikMaddeleriListesi(db: Db, isEmriId: number): Promise<HazirlikMaddeleriCevabi> {
  const ie = (await isEmriZamanlari(db, [isEmriId])).get(isEmriId);
  if (ie === undefined) throw bulunamadi(HAZIRLIK_MADDESI_ILETILERI.isEmriYok);
  const satirlar = await elleMaddeler(db, [isEmriId]);
  const adlar = await kisiAdlari(db, [...new Set(satirlar.flatMap((s) => (s.tamamlayanId === null ? [s.kisiId] : [s.kisiId, s.tamamlayanId])))]);
  return {
    isEmriId, kapali: ie.durum === 'tamam',
    maddeler: satirlar.map((s) => ({
      id: s.id, ad: s.ad, ekleyenAdi: adlar.get(s.kisiId) ?? null, eklenme: s.zaman, tamam: s.tamam,
      tamamlayanAdi: s.tamamlayanId === null ? null : (adlar.get(s.tamamlayanId) ?? null), tamamlanma: s.tamamlanma,
    })),
  };
}

async function hazirlikMaddesiYazilir(db: Db, isEmriId: number): Promise<void> {
  await sorgular.hazirlikMaddesiKilitle(db, isEmriId);
  const ie = (await isEmriZamanlari(db, [isEmriId])).get(isEmriId);
  if (ie === undefined) throw bulunamadi(HAZIRLIK_MADDESI_ILETILERI.isEmriYok);
  if (ie.durum === 'tamam') throw cakisma(HAZIRLIK_MADDESI_ILETILERI.kapali);
}

export async function hazirlikMaddesiEkle(db: Db, kullanici: Kullanici, g: { isEmriId: number; ad: string }): Promise<HazirlikMaddeleriCevabi> {
  await hazirlikMaddesiYazilir(db, g.isEmriId);
  if ((await elleMaddeler(db, [g.isEmriId])).length >= AZAMI_HAZIRLIK_MADDESI) throw cakisma(HAZIRLIK_MADDESI_ILETILERI.dolu);
  if (!(await elleMaddeEkle(db, g.isEmriId, g.ad, kullanici.id))) throw bulunamadi(HAZIRLIK_MADDESI_ILETILERI.isEmriYok);
  return hazirlikMaddeleriListesi(db, g.isEmriId);
}

export async function hazirlikMaddesiIsaretle(db: Db, kullanici: Kullanici, id: number, olay: HazirlikMaddesiOlayi): Promise<HazirlikMaddeleriCevabi> {
  const madde = await elleMaddeBul(db, id);
  if (madde === null) throw bulunamadi(HAZIRLIK_MADDESI_ILETILERI.maddeYok);
  await hazirlikMaddesiYazilir(db, madde.isEmriId);
  const ret = hazirlikMaddesiOlayReddi((await elleMaddeBul(db, id))?.sonOlay ?? null, olay);
  if (ret === 'maddeYok') throw bulunamadi(HAZIRLIK_MADDESI_ILETILERI.maddeYok);
  if (ret === 'zaten') throw cakisma(HAZIRLIK_MADDESI_ILETILERI.zaten);
  await elleMaddeOlayiEkle(db, id, olay, kullanici.id);
  return hazirlikMaddeleriListesi(db, madde.isEmriId);
}

// Terminalin 3B montaj sahnesi (3209 a; 3213: model yalnız işin rota adımına bağlı talimattan açılır, liste yok). İş, terminalde görünen
// paketiyle denetlenir (Arkon rolü, kapsam, iptal ve silinmiş adım; `belge`); sahne emir açılırken sabitlenen talimat sürümünündür
// (adımların talimat künyesiyle aynı kaynak). Model dosyası yalnız bu sahnenin modelidir ve ürünün yayındaki modeli olmalıdır (Risk R2).
import type { IsEmriSahnesiCevabi } from '#paylasilan/sozlesme/rota.ts';
import { modelDosyasi, malzemeModelRevizyonlari } from '../geometri/disari.ts';
import { talimatSahnesi } from '../rota/disari.ts';
import { isEmriOperasyonKimlikleri, isEmriTalimatKunyesi } from '../uretim-emirleri/disari.ts';
const SAHNE_ISI_YOK = 'İş bu terminalde görünmüyor.';
const SAHNE_MODELI_YOK = 'Bu işin talimatında 3B sahne yok.';
async function isinSahnesi(db: Db, kullanici: Kullanici, isEmriId: number) {
  if ((await belge(db, kullanici, 'pkgs', isEmriPaketKimligi(isEmriId))) === null) throw bulunamadi(SAHNE_ISI_YOK);
  const kunye = await isEmriTalimatKunyesi(db, isEmriId);
  const sahne = kunye === null ? null : await talimatSahnesi(db, kunye.malzemeNo, kunye.opNo, kunye.surum, kunye.operasyonId);
  return { kunye, sahne };
}
export async function isEmriSahnesi(db: Db, kullanici: Kullanici, isEmriId: number): Promise<IsEmriSahnesiCevabi> {
  return { sahne: (await isinSahnesi(db, kullanici, isEmriId)).sahne };
}
export async function isEmriSahneModeli(db: Db, kullanici: Kullanici, isEmriId: number): Promise<IkiliCevap> {
  const { kunye, sahne } = await isinSahnesi(db, kullanici, isEmriId);
  if (kunye === null || sahne === null || !(await malzemeModelRevizyonlari(db, kunye.malzemeNo)).includes(sahne.modelRevizyonId)) throw bulunamadi(SAHNE_MODELI_YOK);
  return modelDosyasi(db, sahne.modelRevizyonId);
}

// 4633: terminalde talimat maddesinin resim ve videosu. İş, 3B sahnedeki gibi terminalde görünen paketiyle denetlenir; liste emir açılırken
// sabitlenen talimat sürümündendir. Dosya yalnız bu listede olan özetle okunur: başka ürünün ya da sürümün dosyası bu uçtan açılmaz.
import type { IsEmriTalimatMedyasiCevabi } from '#paylasilan/sozlesme/rota.ts';
import { talimatMedyasi, talimatSurumuAdimlari } from '../rota/disari.ts';
import { isEmriMaddeleri } from '../uretim-emirleri/disari.ts';
import { maddeMedyasiEsle } from './kurallar.ts';
const MEDYA_YOK = 'Bu dosya işin talimatında yok.';
export async function isEmriTalimatMedyasi(db: Db, kullanici: Kullanici, isEmriId: number): Promise<IsEmriTalimatMedyasiCevabi> {
  if ((await belge(db, kullanici, 'pkgs', isEmriPaketKimligi(isEmriId))) === null) throw bulunamadi(SAHNE_ISI_YOK);
  const kunye = await isEmriTalimatKunyesi(db, isEmriId);
  if (kunye === null) return { adimlar: [] };
  const adimlar = await talimatSurumuAdimlari(db, kunye.malzemeNo, kunye.opNo, kunye.surum, kunye.operasyonId);
  if (adimlar === null) return { adimlar: [] };
  return { adimlar: maddeMedyasiEsle(await isEmriMaddeleri(db, isEmriId), adimlar) };
}
export async function isEmriTalimatMedyaDosyasi(db: Db, kullanici: Kullanici, isEmriId: number, ozet: string): Promise<IkiliCevap> {
  const { adimlar } = await isEmriTalimatMedyasi(db, kullanici, isEmriId);
  if (!adimlar.some((a) => a.medya.some((m) => m.ozet === ozet))) throw bulunamadi(MEDYA_YOK);
  return talimatMedyasi(db, ozet);
}

// 3392 a madde 11: cihaz bağının izi. Bağ cihazda saklanır ve oradan okunur; sunucu yalnız kimin ne zaman hangi yere bağladığını tutar.
export async function cihazBagiYaz(db: Db, kullanici: Kullanici, g: CihazBagiGovdesi): Promise<{ tamam: true }> {
  const rol = await rolGerekli(db, kullanici);
  if (!cihazBaglayabilir(rol)) throw yetkiYok(ILETILER.cihazBagiYetkisi);
  const istasyon = (await istasyonlar(db, { pasiflerDahil: false })).find((i) => i.kod === g.istasyon) ?? null;
  if (istasyon === null) throw gecersiz(ILETILER.cihazIstasyonuYok);
  if (!kapsamdaMi(await kisininKapsami(db, kullanici.id, kisininIzinliIsMerkezleri), istasyon.isMerkeziId)) throw kapsamDisi();
  let makineId: number | null = null;
  if (g.makine !== null) {
    const makine = (await istasyondakiMakineler(db, istasyon.id)).find((m) => m.kod === g.makine) ?? null;
    if (makine === null) throw gecersiz(ILETILER.cihazMakinesiYok);
    makineId = makine.id;
  }
  await sorgular.cihazBagiEkle(db, g.cihaz, istasyon.id, makineId, kullanici.id);
  return { tamam: true };
}

// 3689: numune planı Kalite Merkezi'ndedir; pakete yalnız oradaki planın çevirisiyle ve sürümüyle girer (istemci denetimi tek başına yetmez).
async function kmNumunePlaniGecerliOku(db: Db, govde: unknown): Promise<boolean> {
  const g = govde !== null && typeof govde === 'object' ? govde as Record<string, unknown> : {};
  const malzemeNo = g['malzemeNo'];
  const tmi = g['tmi'] !== null && typeof g['tmi'] === 'object' ? g['tmi'] as Record<string, unknown> : {};
  const opNo = tmi['opNo'];
  if (typeof malzemeNo !== 'number' || typeof opNo !== 'number') return false;
  const parca = await studyoParcasi(db, malzemeNo);
  const isEmriId = tmi['isEmriId'];
  if (typeof isEmriId === 'number') {
    const ozel = (await isEmriIlkParcaPlanlari(db, [{ isEmriId, malzemeNo, opNo }])).get(isEmriId);
    if (ozel?.emreOzel === true) return kmNumuneDegisimiGecerli(govde, ozel);
  }
  const operasyonId = typeof isEmriId === 'number' ? (await isEmriOperasyonKimlikleri(db, [isEmriId])).get(isEmriId) ?? null : null;
  const plan = paketinNumunePlani(parca, { opNo, ...(operasyonId === null ? {} : { operasyonId }) });
  return kmNumuneDegisimiGecerli(govde, plan === null ? null : { ...plan, emreOzel: false });
}
const kmNumunePlaniGecerli = kmNumunePlaniGecerliOku;

// 4272 (karar 07.12 madde 1, 2; Risk 1-4): operatör hazırlığı. Okuma bütün açık maddeleri ve istenen işlerin işaretlerini (son olay) döner;
// listeyi paketin türü seçer. Yazma terminaldeki işe yapılır (paket görünür olmalı, kapsam ve rol `belge`'de): madde açık ve işin türünün
// ya da genel listenin olmalı (değilse 400). Hâl zaten istenen ise yazılmaz (aynı isteğin yeniden gönderimi); ekranın gördüğü son olay
// değiştiyse başka cihaz yazmıştır, 409. Kişi oturumdandır.
import type { OperatorHazirligiCevabi, OperatorHazirlikIsaretleCevabi, OperatorHazirlikIsaretleGovdesi, OperatorHazirlikIsareti } from '#paylasilan/sozlesme/arkon.ts';
import { OPERATOR_HAZIRLIK_TURLERI, operatorHazirlikListesi } from '#paylasilan/operator-hazirligi.ts';
export const OPERATOR_HAZIRLIK_ILETILERI = {
  isYok: 'İş bu terminalde görünmüyor.',
  maddeYok: 'Bu hazırlık maddesi bu işin listesinde yok.',
  degisti: 'Başka cihazda değişti · liste yenilendi.',
} as const;
async function operatorHazirlikIsaretleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, OperatorHazirlikIsareti[]>> {
  const olaylar = await sorgular.operatorHazirlikSonOlaylari(db, isEmriIdleri);
  const adlar = await kisiAdlari(db, [...new Set(olaylar.map((o) => o.kisiId))]);
  const sonuc = new Map<number, OperatorHazirlikIsareti[]>(isEmriIdleri.map((i) => [i, []]));
  for (const o of olaylar) {
    sonuc.get(o.isEmriId)?.push({ maddeId: o.maddeId, isaretli: o.olay === 'isaretle', sonOlay: o.id, kisi: adlar.get(o.kisiId) ?? null, zaman: o.zaman });
  }
  return sonuc;
}
const turMu = (t: string | null): t is (typeof OPERATOR_HAZIRLIK_TURLERI)[number] => (OPERATOR_HAZIRLIK_TURLERI as readonly (string | null)[]).includes(t);
export async function operatorHazirligi(db: Db, kullanici: Kullanici, isEmriIdleri: readonly number[]): Promise<OperatorHazirligiCevabi> {
  await okuyabilir(db, kullanici, 'pkgs');
  const maddeler = (await sorgular.operatorHazirlikMaddeleri(db)).filter((m) => m.acik).map((m) => ({ ...m, tur: turMu(m.tur) ? m.tur : null }));
  const isaretler = await operatorHazirlikIsaretleri(db, isEmriIdleri);
  return { maddeler, isler: [...isaretler].map(([isEmriId, x]) => ({ isEmriId, isaretler: x })) };
}
export async function operatorHazirlikIsaretle(db: Db, kullanici: Kullanici, isEmriId: number, g: OperatorHazirlikIsaretleGovdesi): Promise<OperatorHazirlikIsaretleCevabi> {
  const paket = await belge(db, kullanici, 'pkgs', isEmriPaketKimligi(isEmriId));
  if (paket === null) throw bulunamadi(OPERATOR_HAZIRLIK_ILETILERI.isYok);
  const tur = (paket.govde as { opType?: unknown }).opType;
  const liste = operatorHazirlikListesi(await sorgular.operatorHazirlikMaddeleri(db), typeof tur === 'string' ? tur : null);
  if (!liste.some((m) => m.id === g.maddeId)) throw dogrulama(OPERATOR_HAZIRLIK_ILETILERI.maddeYok, 'maddeId');
  await sorgular.operatorHazirlikKilitle(db, isEmriId);
  const simdiki = (await operatorHazirlikIsaretleri(db, [isEmriId])).get(isEmriId)!.find((x) => x.maddeId === g.maddeId) ?? null;
  if ((simdiki?.isaretli ?? false) !== g.isaretli) {
    if ((simdiki?.sonOlay ?? null) !== g.beklenen) throw cakisma(OPERATOR_HAZIRLIK_ILETILERI.degisti);
    await sorgular.operatorHazirlikOlayiEkle(db, isEmriId, g.maddeId, g.isaretli ? 'isaretle' : 'kaldir', kullanici.id);
  }
  return { isEmriId, isaretler: (await operatorHazirlikIsaretleri(db, [isEmriId])).get(isEmriId)! };
}
