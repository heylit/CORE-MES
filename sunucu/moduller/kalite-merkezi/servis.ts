import { randomUUID } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi, bulunamadi, cakisma, dogrulama, eskiSurum, onayGerekli, yetkiYok } from '#cekirdek/hata.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { DenetimSecimi, IkiliCevap } from '#cekirdek/uc.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { adetBirimiMi } from '#paylasilan/fazla-miktari.ts';
import { denetimDofuEksikleri, denetimDofuMu } from '#paylasilan/denetim-dofu.ts';
import { tesisGunu, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import type { Durum as AletDurumu } from '#paylasilan/sozlesme/kalibrasyon.ts';
import type { KurulKipi } from '#paylasilan/sozlesme/hatali-kurul-sabitleri.ts';
import type { HataliKarari, HataliKaydiOzeti, KaliteKarari, KapanisMaddeBilgisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { KM_GECMIS_SINIRI, KM_GIRIS_KAYIT_SINIRI, kmGkkKontrolu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import type { KmGkkTalepBilgisi, KmGirisAyrintisi, KmGirisBekleyenCevabi, KmGirisCevabi, KmGirisKayitlariCevabi, KmGirisGkkIstegi, KmGirisKaydi, KmGirisKararIstegi, KmFormOlcumu, KmHataliBekleyenCevabi, KmHataliIncelemeCevabi, KmHataliIncelemeYazisi, KmHataliKararCevabi, KmHataliKararYazisi, KmTedarikciDurumu, KmTedarikciFirmalariCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KmLotYenidenBaslatCevabi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KmDofKapatGovdesi, KmEmirKaynagi, KmGirisKarari, KmEmirKaynaklariCevabi, KmEslesmeSayimiCevabi, KmParcaKaynaklariCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { siparisListesiSorgusu } from '#paylasilan/sozlesme/siparisler.ts';
import type { Siparis } from '#paylasilan/sozlesme/siparisler.ts';
import type { KmDegisiklikCevabi, KmOlcuAletleriCevabi, KmDosyaCevabi, KmGecmisCevabi, KmIlkParcaBekleyenCevabi, KmIlkParcaCevabi, KmKarantinaPartileriCevabi, KmKirmiziKalanlarCevabi, KmKarantinaSorusu, KmKimlikCevabi, KmOnaylaCevabi, KmOnaylaGovdesi, KmOzetCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { numaraAl, sistemAyariOku } from '../ayarlar/disari.ts';
import { denetimSatiri, dosyaTutamagi } from '../dosya/disari.ts';
import { aletlerVeKayitlari } from '../kalibrasyon/disari.ts';
import { hurdaNedenleriniListele } from '../durus-nedenleri/disari.ts';
import { kayitIzleri, kisiAdlari, kisiBayrakliMi, kisileriListele } from '../kisiler/disari.ts';
import { malzemeAra, malzemeMaliyetBilgileri, malzemeNoKoddan, malzemeOlculeri, malzemeOperasyonlari, malzemeOzetleri, malzemeResimAnahtarlari, malzemeSatinAlmaAyrintilari } from '../malzemeler/disari.ts';
import { firmaAdlari, firmaOzeti, karneOlayiYaz, tumFirmalar } from '../musteri-tedarikci/disari.ts';
import * as tdKaliteBilgisi from './td-kalite-bilgisi/servis.ts';
import { KURUL_AYARLARI } from './hatali-kurul/kurallar.ts';
import { dofGorevleri, dofVerildiBildir, kapaliDofEkiMi } from './dof-gorevi.ts';
import { uretimParcalari } from './uretimdeki-parca.ts';
import { dofKapaninca, hataliKararininNcrsiMi, hataliNcrDenetle } from './hatali-kurul/ncr-kapisi.ts';
import { ilkKurulZamanlari } from './hatali-kurul/sorgular.ts';
import { gkkKarariBildir, gkkYapildiBildir } from './gkk-bildirimi.ts';
import { fasonGkkBekleyenleri, fasonGkkYapilanlar, kaynaktaMuayeneBekleyenleri } from './fason-giris.ts';
import { BOS_KUNYE, gelenParcaNo, isKunyeleri, parcaKunyesi } from './giris-kunyesi.ts';
import { gkkTalepBilgileri, iadeBeklentileri, iadeHazirla, siparisSatirlari, type GkkTalepBilgisi } from '../satin-alma/disari.ts';
import { projeKodAdlari } from '../projeler/disari.ts';
import { reworkSecenekleri } from '../rota/disari.ts';
import { siparisAyrintisi, siparisinSatirOzetleri, siparisListesi, siparisSatiriOzetleri } from '../siparisler/disari.ts';
import {
  type KapanisEnCok, ayrilanBekleyenPartiMi, kapanisUyarilariAl, birakilacakHaller, firmadakiniRedYap, firmadakiRediBirak, serbestKalanAdet, fasonAcikKaldi, fasonDonusunuIsle, GIRIS_KONTROLU, partilerinFasonAdimlari, gkkBelgesi, girisKontroluSatirlari, girisKontroluUygula, hareketPartileri, hataliSaglamLotu, karantinadanBirak, karantinaDisiKonumlar, kirmizisiDuranLotlar, lotlarinGkkSatirlari, lotlarinRedPaylari, type LotunRedi, type RedPayi, partiGirisZamanlari, partiKaliteDurumuYap, partiKimlikleri, partileriBul, partilerinMalzemeleri, iadeSatirlari, partilerinIadeSatirlari, uygunsuzlukLotlariniKilitle, uygunsuzluktanBirak,
  benzerLotNo, birakilanUrunuAyir, hataliParcaLotuMu, karariBekleyenHataliLotlar, kirmizidanYapilanLotlar, lotlardaKalan, lottanDoganlar, lottanYapilanlar, sonStokHareketi, urunuBekleyenIsler, ustIstekiKirmizilar, uygunsuzlukAdaylari, uygunsuzlukAyirmalari, yenidenGirisMetinleri,
} from '../stok/disari.ts';
import {
  type FirmadaRetIslemi, muayeneninFasonAdimi, muayeneRetiSerbest,
  acikEmirler, acikMuayeneListesi, kararBekleyenBitmisEmirler, adimKararSayaclari, ayniParcaRevizyonuMu, emirIdleri, emirlerinBirlesmisKollari, emirlerinParcaRevizyonlari, emirNolari, hataliIncelemeKaydi, hataliKaydi, hataliKaydininOnerileri, hataliIncelemeyeKilitle, hataliKarariVer, hataliKayitlari, isEmriOzeti, kararBekleyenAdimlariKilitle, kararliSayimiSonuclandir, uretimEmriOzeti, uretimEmriOzetleri, fasonEmriniKilitle,
} from '../uretim-emirleri/disari.ts';
import {
  CIHAZ_KOLEKSIYONU, GECERSIZ_CIHAZ_ALANI, ILETILER, KM_DOSYA_SINIRI, KM_MODULU, ONAY_ALANI_HATASI, UYGUNSUZLUK_KAPALI, UYGUNSUZLUK_KOLEKSIYONU, ilkParcaBekleyenleri, izReddi, kaliteResmiUyarisi,
  HATALI_NCR_KAYNAGI, binde, bindeMetni, ayrilacakMiktar, ncrKarantinaMiktari, HATALI_NCR_TANIM_ONEKI, kaynakEmirBagi, ncrAcikMi, ncrKapanisMaddesi, olcumKapanisMaddesi, onayAlaniVarMi, onayDegeriGecerliMi, onayDegisiklikleri, onayiGeriAlinmis, onayliFormMu, onayliFormReddi, pinsiz, sunucuOnayi,
  OLCU_ALETI_KAYIT_ADEDI, TEDARIKCI_KOLEKSIYONU, tedarikciOnayiDegisiyor, cihazGecerliMi, kalibrasyonAletKimligi, kalibrasyonCihazi, olcuAletleriListesi, kapanmisDenetimDofuMu, kapanmisKayitMi, serbestBirakanMrb, serbestBirakanNcrMi, serbestBirakmaIstegi, arsivDegisiyor, kaynakKoleksiyonuMu, onaylaSilinirMi, karantinaIstegi, yalnizArsivDegisiyor, yeniOlcumCihazlari, yoneticiKoleksiyonuMu, yoneticiyeOkunurMu, degisiklikleriSuz, izGosterilir, kayitIziHami,
} from './kurallar.ts';
import { DEGISIKLIK_NCR_KAYNAGI } from './degisiklik-uygunsuzlugu-kurallar.ts';
import { type AyirmaIletisi, ayirmaIletisi, ayirmaSoylenir, bosDoganlarsiz, type EslesmemeNedeni, yerindeOlanlar } from './ayirma-iletisi-kurallar.ts';
import { etkilenenAdaylar, etkilenenSecimi, etkilenenSorusu, kaydaSayilir, sayilanaEkle, sayilaniKapat, sayilaniYaz, sayilanKirmizilar, siraylaSecim, type EtkilenenCevabi, type SayilanKirmizi, type SecilenParca } from './etkilenen-parca-kurallar.ts';
import { type KapanisPayi, type SayanMiktar, dogrudanSahipler, paySahipKimlikleri, sayanEngeli, type SayaninKapsami, sayanKayitlar, sayilaniAyir, tasinanSayilan } from './sayilan-kirmizi-kurallar.ts';
import { adetSorusu, baskasindanBirakilabilen, birakmaAciklamasi, birakmaDagilimi, enCokBirakilir, enCokDokumu, kapanisUyarilari, type KapanisLotu, lotAdi, lotCumleleri, payCumleleri, sorulacakLotlar, type UygunsuzlukAdi } from './karantina-kurallar.ts';
import {
  adediYazilir, ayrilmisCumlesi, BIRAKMA_YOLU, birakmaEngeli, type Engel, kalanCumlesi, kaynakCumlesi, KONTROL_YOLU, kontrolBekler, malzemesindenYapilmis, type PaySahipleri, sahipHali, toplamCumlesi, uygunsuzlugunMu, yapilmisKalanCumlesi, yapilmisKaldi, yenidenIsleMi,
} from './yapilmis-parca-kurallar.ts';
import { TEDARIKCI_FIRMA_ALANI, denetimDofuKapaniyor, dofKaynagiDegisiyor, musteriFirmalari, tedarikciFirmaKimligi, tedarikciFirmalari, tedarikciFirmasiMi } from './kurallar.ts';
import { muayeneGeriAlmaGerekcesi, muayeneNcrGovdesi, muayeneNcrKarari, muayeneNcrKimligi } from './kurallar.ts';
import { ayrilanNcrGovdesi, type AyrilanNcrGirdisi, HATALI_MRB, HAZIR_OLCU_SINIRI, hataliIncelemeEngeli, hataliNcrGovdesi, hazirOlculer, numuneNcrGovdesi, numuneNcrKimligi, type GirisDurumu } from './kurallar.ts';
import { aqlKurallari, gosterilenRevizyonlar, isEmriAqlKurallari, numuneKarari } from './studyo.ts';
import type { KmNumune, KmNumuneKarari } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { GIRIS_KARNE_ANAHTARI, girisKarneSatiri, girisGkkEngeli, girisKarneKarari, girisNcrGovdesi, gkkKartFoyu, gkkKontrolEngeli, gkkNoBicimi } from './kurallar.ts';
import { girisSonucu, iadeKararMetni, iadeKararOzeti, iadeKarariDurumu } from './iade-karari-kurallar.ts';
import { balonOlcumleri } from '#paylasilan/olcum-gecerliligi.ts';
import { GKK_NO_TURU, gkkSablonDenetle, gkkSablonlari, gkkTuruKarttan as gkkTuru } from '#paylasilan/gkk-sablonlari.ts';
import { DOF_KOLEKSIYONU, acikDofTerminleri, dofDurumu, dofGovdesi, dofIstegiReddi, dofKimligi, kararBekleyenUygunsuzluklar, tarihsizAcikKayitlar as tarihsizAyikla } from './kurallar.ts';
import type { AcikDof, DofAcIstegi, DofDurumu, DofKaynagi } from './kurallar.ts';
import { AQL_DURDURULDU, AQL_SIKI, LOT_KOLEKSIYONU, lotAnahtari, lotGovdesi, lotIstegiReddi, lotKarari, lotKimligi, lotNumunesi, lotSikiligi, lotunAqlAyari, sonrakiKardeslerDisinda, muayenePlani, numuneBasamaklari, musteriAqlAyarlari, siradakiLotNo, varsayilanAqlAyari, yenidenBaslatmaGovdesi } from './kurallar.ts';
import type { AqlSiddeti, GecerliAqlAyari, LotKarariIstegi, MuayeneAqlAyari, MuayenePlani, NumuneBasamagi } from './kurallar.ts';
import {
  EMIR_KOLEKSIYONU, EMIR_TIPI, PARCA_KOLEKSIYONU, satinAlmaKaynagi, PARCA_TURLERI, emirBaglari, emirKaynakSirasi, emirKimligi, eskiEmirNo, eskiEmirTipi, parcaKartiMalzemeNo, parcaKartiNo, sayiMetni,
} from './kurallar.ts';
import { hataliAramaSonuclari, ncrAramaSonucu } from './kurallar.ts';
import { FAI_PAKETI_IZI, IZ_KOLEKSIYONU, type IzKisisi, durumEtiketiReddi, icerikReddi, istemciLotReddi, izGovdesi, izRolu, izSatiri, kapananFormReddi, lotSikilikReddi, muayeneciReddi, numaraDenetlenirMi, yeniMuayeneEmri, parcaDenetlenirMi } from './kurallar.ts';
import { PERIYODIK_BEKLIYOR, PERIYODIK_SONRA, RET_GEREKCESI, gerekceGerekliMi, ilkParcaOlculeriBirlesik } from './ilk-parca-olcusu/kurallar.ts';
import { adimKapilari, emrinSonOlcumu, ilkParcaOlculeri, olcusuzOnayKipi, onayaIzin } from './ilk-parca-olcusu/servis.ts';
import { ilkParcaNumuneleriniKapat, ilkParcaNumuneleriniKilitle } from './olcum-isleri/servis.ts';
import { IS_BITTI, OLCUMLER_DEGISTI, goruntuEskiMi } from './olcum-isleri/kurallar.ts';
import * as sorgular from './sorgular.ts';
import { birakmayiBildir, deftereYaz, kapanisiYaz } from './tutan-defteri.ts';
import { eskiTipDurumlar } from './tedarikci-degerlendirmesi/servis.ts';

const dosyaTutamak = dosyaTutamagi(KM_MODULU);

type DenetimEki = (satirlar: readonly DenetimSecimi[]) => void;
type Govde = Record<string, unknown>;
type SerbestMiktarlar = NonNullable<KmOnaylaGovdesi['serbestMiktarlar']>;

export async function degisiklikler(db: Db, sonra: number, yonetici: boolean): Promise<KmDegisiklikCevabi> {
  const satirlar = await sorgular.degisiklikler(db, sonra);
  const surum = satirlar.length === 0 ? Math.max(sonra, await sorgular.sonSurum(db)) : satirlar[satirlar.length - 1]!.surum;
  // İz kullanıcı kayıtları süzüldükten sonra eklenir: yönetici olmayana kullanıcı kaydının açanı da gitmez.
  const gorunen = degisiklikleriSuz(satirlar, yonetici);
  const izliler = gorunen.filter(izGosterilir);
  const izler = new Map((await kayitIzleri(db, izliler.map(kayitIziHami))).map((iz, i) => [izliler[i]!.surum, iz]));
  return {
    surum,
    degisiklikler: gorunen.map(({ yazanId: _y, ilkYazanId: _i, ilkYazildi: _z, ...d }) => {
      const iz = izler.get(d.surum);
      return iz === undefined ? d : { ...d, iz };
    }),
  };
}
export async function kisiDegisiklikleri(db: Db, kullanici: Kullanici, sonra: number): Promise<KmDegisiklikCevabi> {
  return degisiklikler(db, sonra, await kisiBayrakliMi(db, kullanici.id));
}

// Uygulamanın girişi TMI oturumudur: kişi ve yönetici olup olmadığı. Rol verilecek kişilerin listesi yalnız yöneticiye gider
// (uygulamada kullanıcı ve rol kaydını yalnız o yazar).
export async function kimlik(db: Db, kullanici: Kullanici): Promise<KmKimlikCevabi> {
  const yonetici = await kisiBayrakliMi(db, kullanici.id);
  const kisiler = yonetici ? (await kisileriListele(db)).filter((k) => k.aktif).map(({ id, ad }) => ({ id, ad })) : [];
  return { kisi: { id: kullanici.id, ad: kullanici.ad }, yonetici, kisiler, onaylayabilir: islemVarMi(kullanici, 'kalite-merkezi.onayla') };
}

async function yoneticiKoleksiyonunuDenetle(db: Db, kullanici: Kullanici, koleksiyon: string): Promise<void> {
  if (yoneticiKoleksiyonuMu(koleksiyon) && !(await kisiBayrakliMi(db, kullanici.id))) throw yetkiYok(ILETILER.yalnizYonetici);
}

export async function ozet(db: Db): Promise<KmOzetCevabi> {
  return { acikUygunsuzluk: await sorgular.acikKayitSayisi(db, UYGUNSUZLUK_KOLEKSIYONU, UYGUNSUZLUK_KAPALI) };
}

// 236 a, 4513 D6: istenen firmaların onay durumu eski dört değerle. Kaynak değerlendirme durumudur (eski kayıt geçişte kopyalandı, onay
// alanı salt okunur); durumu olmayan firma haritada yoktur.
export async function tedarikciOnayDurumlari(db: Db, firmaIdler: readonly number[]): Promise<Map<number, KmTedarikciDurumu>> {
  if (firmaIdler.length === 0) return new Map();
  return eskiTipDurumlar(db, firmaIdler);
}

export async function tedarikciFirmaSecenekleri(db: Db): Promise<KmTedarikciFirmalariCevabi['firmalar']> {
  return tedarikciFirmalari(await tumFirmalar(db));
}
export async function musteriFirmaSecenekleri(db: Db): Promise<KmTedarikciFirmalariCevabi['firmalar']> {
  return musteriFirmalari(await tumFirmalar(db));
}

// 236 a: tedarikçi kaydının firması değiştiyse firma Müşteri-Tedarikçi'de aktif tedarikçi olmalıdır. Değişmeyen bağ (firma sonradan
// pasifleşse de) kaydın öteki alanlarının yazılmasını engellemez.
async function tedarikciFirmasiniDenetle(db: Db, koleksiyon: string, onceki: Govde | null, govde: Govde): Promise<void> {
  if (koleksiyon !== TEDARIKCI_KOLEKSIYONU) return;
  const yeni = tedarikciFirmaKimligi(govde);
  if (yeni === 'gecersiz') throw dogrulama(ILETILER.tedarikciFirmasi, TEDARIKCI_FIRMA_ALANI);
  if (yeni === null || yeni === tedarikciFirmaKimligi(onceki)) return;
  const f = await firmaOzeti(db, yeni);
  if (f === null || !tedarikciFirmasiMi(f)) throw dogrulama(ILETILER.tedarikciFirmasi, TEDARIKCI_FIRMA_ALANI);
}

// Kaydı formdan kişi yazar: hangi parçaların etkilendiği belirsizse sorulur (5385); cevap, sorulana verdiğidir. Giriş kontrolü, iade ve numune gibi
// kendi işinin içinden uygunsuzluk yazan yer vermez: o ekranlarda soracak yer yoktur.
type Sorulan = { cevap: readonly EtkilenenCevabi[] | undefined };

// Beklenen sürüm null ise kayıt yok sayılır: dolu kayıt varsa 409. Sayıysa dolu kaydın sürümü o olmalıdır; arada yazılmış ya
// da silinmişse 409, hiç olmayan kayıtsa 404. Kilit yazanları sıraya dizdiği için denetim ile yazma arasında başkası giremez.
// Genel yazma onay ve kapanış alanlarını değiştiremez; reddin alanı köprüye onay ucunu gösterir.
export async function yaz(
  db: Db, kullanici: Kullanici, koleksiyon: string, kimlik: string, govde: Govde, beklenen: number | null, sorulan?: Sorulan,
): Promise<KmOnaylaCevabi> {
  if (koleksiyon === IZ_KOLEKSIYONU) {
    // Eski sekmenin yolladığı izin aslını sunucu yazmıştır: cevap döner, ikinci satır açılmaz.
    if (govde.islem !== FAI_PAKETI_IZI) return { surum: await sorgular.sonSurum(db) };
    const sonuc = izGovdesi(govde, await izKisisi(db, kullanici));
    if ('ret' in sonuc) throw dogrulama(ILETILER[sonuc.ret.ileti], sonuc.ret.alan);
    govde = sonuc.govde;
  }
  return kayitYaz(db, kullanici, koleksiyon, kimlik, govde, beklenen, false, null, [], null, true, sorulan);
}

// Onay ucu: kayıt yazmanın onay ve kapanış alanlarını da değiştirebilen biçimi. Kaydın içeriğini de yazdığı için kayıt yazma
// işlemini de ister. Form onayının kişisi ve günü sunucudan gelir.
// Kapanan NCR karantinadaki partiyi serbest bırakıyorsa ve partinin karantinadan önceki konumu bilinmiyorsa hedef konum burada gelir.
export async function onayla(
  db: Db, kullanici: Kullanici, koleksiyon: string, kimlik: string, govde: Govde, beklenen: number | null, karantinaHedefKonumId?: number | null,
  serbestMiktarlar?: SerbestMiktarlar, kaynakEmirId: number | null = null, sorulan?: Sorulan,
): Promise<KmOnaylaCevabi> {
  if (!islemVarMi(kullanici, 'kalite-merkezi.yaz')) throw yetkiYok();
  if (!onayAlaniVarMi(koleksiyon)) throw dogrulama(ILETILER.onayDegeri, 'koleksiyon');
  if (!onayDegeriGecerliMi(koleksiyon, govde)) throw dogrulama(ILETILER.onayDegeri, 'govde');
  if (koleksiyon === TEDARIKCI_KOLEKSIYONU && tedarikciOnayiDegisiyor(await sorgular.kayitGovdesi(db, koleksiyon, kimlik), govde)) {
    throw dogrulama(ILETILER.tedarikciOnayiTasindi, 'onay');
  }
  return kayitYaz(db, kullanici, koleksiyon, kimlik, govde, beklenen, true, karantinaHedefKonumId ?? null, serbestMiktarlar ?? [], kaynakEmirId, true, sorulan);
}

const onayKisisi = (kullanici: Kullanici): { ad: string; gun: string; saat: string } => {
  const an = Date.now();
  return { ad: kullanici.ad, gun: tesisGunu(an), saat: tesisSaati(an) };
};

// 4881: denetim bulgusunun DÖF'ü gövdesiz kapanır; kapanan, saklı kaydın kapatanın gördüğü sürümüdür.
export async function denetimDofunuKapat(db: Db, kullanici: Kullanici, kimlik: string, g: KmDofKapatGovdesi): Promise<{ surum: number }> {
  await sorgular.yazmaKilidi(db);
  const govde = await sorgular.kayitGovdesi(db, DOF_KOLEKSIYONU, kimlik);
  if (govde === null) throw bulunamadi(ILETILER.dofYok);
  if (!denetimDofuMu(govde)) throw cakisma(ILETILER.dofDenetimdenDegil);
  const eksikler = kapanmisKayitMi(DOF_KOLEKSIYONU, govde) ? [] : denetimDofuEksikleri(govde, (await sorgular.bagliBelgeAdlari(db, DOF_KOLEKSIYONU, kimlik)).length > 0);
  if (eksikler.length > 0) throw cakisma(`Kapatmadan önce tamamlanacak: ${eksikler.join(', ')}.`, { neden: 'dof-eksik', eksikler });
  const kapali = { ...govde, durum: 'Kapalı', kapanis: tesisGunu(Date.now()), kapatan: kullanici.ad, kapanisNotu: g.not };
  return kayitYaz(db, kullanici, DOF_KOLEKSIYONU, kimlik, kapali, g.surum, true, null, [], null, 'dof-kapanisi');
}

// Onaylı formun onayını geri alır: form taslağa döner, geri alan ve saati sunucudan yazılır. Beklenen sürüm kuralı yazmayla aynıdır.
export async function onayGeriAl(db: Db, kullanici: Kullanici, kimlik: string, beklenen: number): Promise<{ surum: number }> {
  await sorgular.yazmaKilidi(db);
  const onceki = await sorgular.kayitGovdesi(db, 'frm', kimlik);
  if (onceki === null) throw bulunamadi(ILETILER.formYok);
  if (!onayliFormMu('frm', onceki)) throw cakisma(ILETILER.onayliDegil);
  const govde = sunucuOnayi('frm', onceki, onayiGeriAlinmis(onceki, new Date().toISOString()), onayKisisi(kullanici));
  const surum = await surumluGuncelle({
    guncelle: () => sorgular.surumluYaz(db, 'frm', kimlik, govde, kullanici.id, beklenen),
    varMi: () => sorgular.satirVarMi(db, 'frm', kimlik),
  });
  await iziYaz(db, kullanici, 'frm', kimlik, onceki, govde);
  return { surum };
}

// KM-K85, KM-K88: yeni ölçümün cihazı bugün kalibrasyon modülünde geçerli olmalıdır; geçersiz cihazlar ayrıntıda döner.
async function olcumCihazlariniDenetle(db: Db, koleksiyon: string, onceki: Govde | null, govde: Govde): Promise<void> {
  const ids = yeniOlcumCihazlari(koleksiyon, onceki, govde);
  if (ids.length === 0) return;
  const aletler = await aletlerVeKayitlari(db, 0);
  const durumlar = aletDurumlari(aletler);
  const gecersiz: string[] = [];
  for (const id of ids) {
    if (!cihazGecerliMi(await cihazKaydi(db, id, aletler), durumlar)) gecersiz.push(id);
  }
  if (gecersiz.length > 0) throw dogrulama(ILETILER.gecersizCihaz, GECERSIZ_CIHAZ_ALANI, { cihazlar: gecersiz });
}

const aletDurumlari = (aletler: readonly { no: string; durum: AletDurumu }[]): Map<string, AletDurumu> => new Map(aletler.map((a) => [a.no, a.durum]));

// 329 a: `kal-<alet>` kimlikli cihazın kaydı yoktur, Kalibrasyondaki aletten kurulur; öteki kimlikler uygulamanın eski `dev` kaydıdır.
async function cihazKaydi(db: Db, kimlik: string, aletler: readonly { id: number; no: string }[]): Promise<Govde | null> {
  const aletId = kalibrasyonAletKimligi(kimlik);
  return aletId === null ? sorgular.kayitGovdesi(db, CIHAZ_KOLEKSIYONU, kimlik) : kalibrasyonCihazi(aletler, aletId);
}

// 329 a: uygulamanın cihaz listesi. Ölçü aletlerinin tek kaynağı Kalibrasyondur; eski `dev` kayıtları silinmez (kimlikleri ölçümlerde durur).
export async function olcuAletleri(db: Db): Promise<KmOlcuAletleriCevabi> {
  const aletler = await aletlerVeKayitlari(db, OLCU_ALETI_KAYIT_ADEDI);
  return { cihazlar: olcuAletleriListesi(aletler, await sorgular.koleksiyonKayitlari(db, CIHAZ_KOLEKSIYONU)) };
}

// KM-3 (K2 a), 5364: değişiklik izinin kişisi, rolü ve zamanı oturumdan ve sunucu saatinden yazılır.
async function izKisisi(db: Db, kullanici: Kullanici): Promise<IzKisisi> {
  return {
    ad: kullanici.ad, zaman: new Date().toISOString(),
    rol: izRolu({ yonetici: await kisiBayrakliMi(db, kullanici.id), onayla: islemVarMi(kullanici, 'kalite-merkezi.onayla'), yaz: islemVarMi(kullanici, 'kalite-merkezi.yaz') }),
  };
}
async function iziYaz(db: Db, kullanici: Kullanici, koleksiyon: string, kimlik: string, once: Govde | null, sonra: Govde | null): Promise<void> {
  if (koleksiyon === IZ_KOLEKSIYONU) return;
  const satir = izSatiri(koleksiyon, kimlik, once, sonra, await izKisisi(db, kullanici));
  if (satir !== null) await sorgular.yeniYaz(db, IZ_KOLEKSIYONU, `iz-${randomUUID()}`, satir, kullanici.id);
}

// KM-1, KM-2, KM-4 (K2 a): kalite kararları ve kapanış koşulları sunucuda yeniden denetlenir (kurallar.ts `icerikReddi`); numara tekliği,
// parçanın Malzemeler'de olması, muayenecinin oturumdaki kişi olması ve lot sıkılığı veritabanıyla denetlenir.
async function icerigiDenetle(db: Db, kullanici: Kullanici, koleksiyon: string, kimlik: string, onceki: Govde | null, govde: Govde): Promise<void> {
  if (istemciLotReddi(koleksiyon, onceki, govde)) throw cakisma(ILETILER.lotElleYazilmaz);
  const ret = icerikReddi(koleksiyon, onceki, govde, tesisGunu(Date.now()));
  if (ret !== null) throw dogrulama(ILETILER[ret.ileti], ret.alan);
  if (muayeneciReddi(koleksiyon, onceki, govde, kullanici.ad, false) && !(await kisiBayrakliMi(db, kullanici.id))) {
    throw dogrulama(ILETILER.muayeneci, 'muayeneci');
  }
  if (parcaDenetlenirMi(koleksiyon, onceki, govde) && (await malzemeNoKoddan(db, String(govde.parcaNo))) === null) {
    throw dogrulama(ILETILER.parcaYok, 'parcaNo');
  }
  const muayeneEmri = yeniMuayeneEmri(koleksiyon, onceki, govde);
  if (muayeneEmri !== null && (await emirIdleri(db, [muayeneEmri])).size > 0) throw cakisma(ILETILER.emirliMuayene);
  const kapanan = kapananFormReddi(koleksiyon, onceki, govde);
  if (kapanan !== null) throw cakisma(kapanan);
  if (durumEtiketiReddi(koleksiyon, onceki, govde)) throw cakisma('Eski ürün durum etiketinin içeriği değişmez. Kayıt olduğu gibi onaya gönderilir ya da silinir.');
  if (numaraDenetlenirMi(koleksiyon, onceki, govde)) {
    const no = String(govde.no).trim();
    const kayitlar = await sorgular.koleksiyonKayitlari(db, koleksiyon);
    if (kayitlar.some((k) => k.kimlik !== kimlik && String(k.govde.no ?? '').trim() === no)) throw dogrulama(ILETILER.ciftNumara, 'no');
  }
  if (koleksiyon === LOT_KOLEKSIYONU && onceki?.karar !== govde.karar) {
    const lotlar = (await sorgular.koleksiyonKayitlari(db, LOT_KOLEKSIYONU)).filter((l) => l.kimlik !== kimlik).map((l) => l.govde);
    const sikilik = lotSikilikReddi(govde, lotSikiligi(lotlar, lotAnahtari(govde.parcaNo, govde.tedarikci)));
    if (sikilik === 'lotDurduruldu') throw cakisma(ILETILER.lotDurduruldu);
    if (sikilik !== null) throw dogrulama(ILETILER[sikilik], 'siddet');
  }
}

async function kayitYaz(
  db: Db, kullanici: Kullanici, koleksiyon: string, kimlik: string, govde: Govde, beklenen: number | null, onay: boolean,
  karantinaHedefKonumId: number | null = null, serbestMiktarlar: SerbestMiktarlar = [], kaynakEmirId: number | null = null,
  // Sunucunun kendi kurduğu gövde (Arkon lot kararı, denetim hazırlığının DÖF'ü) istemci içeriği değildir; içerik denetimi istemciden gelene.
  // Denetim bulgusunun DÖF'ünü kapatan uç da istemciden içerik almaz ama kapanış koşulları koşar.
  yazan: boolean | 'dof-kapanisi' = true,
  sorulan?: Sorulan,
): Promise<KmOnaylaCevabi> {
  await yoneticiKoleksiyonunuDenetle(db, kullanici, koleksiyon);
  if (kaynakKoleksiyonuMu(koleksiyon) && !islemVarMi(kullanici, 'kalite-merkezi.onayla')) throw yetkiYok(ILETILER.kaynakOnay);
  govde = pinsiz(koleksiyon, govde);
  await sorgular.yazmaKilidi(db);
  const onceki = await sorgular.kayitGovdesi(db, koleksiyon, kimlik);
  govde = kaynakEmirBagi(koleksiyon, onceki, govde, kaynakEmirId);
  const ret = izReddi(koleksiyon, 'yaz', onceki !== null);
  if (ret !== null) throw cakisma(ILETILER[ret]);
  if (arsivDegisiyor(onceki, govde) && !(await kisiBayrakliMi(db, kullanici.id))) throw yetkiYok(ILETILER.arsivYonetici);
  // 228 a: arşivleme kilitli içeriği değiştirmez.
  const kilitliArsiv = (onayliFormMu(koleksiyon, onceki) || kapanmisKayitMi(koleksiyon, onceki)) && yalnizArsivDegisiyor(onceki, govde);
  if (!kilitliArsiv && onayliFormReddi(koleksiyon, onceki, govde)) throw cakisma(ILETILER.onayliForm);
  if (!kilitliArsiv && kapanmisKayitMi(koleksiyon, onceki)) throw cakisma(koleksiyon === LOT_KOLEKSIYONU ? ILETILER.kararliLot : ILETILER.kapanmisKayit);
  if (await kapaliDofEkiMi(db, koleksiyon, onceki)) throw cakisma(ILETILER.dofEkiKapali);
  if (koleksiyon === UYGUNSUZLUK_KOLEKSIYONU) await hataliNcrDenetle(db, kimlik, onceki, govde);
  if (koleksiyon === UYGUNSUZLUK_KOLEKSIYONU && !kapanmisKayitMi(koleksiyon, onceki) && kapanmisKayitMi(koleksiyon, govde)) await iadeKarariniDenetle(db, kimlik);
  const istemciden = yazan !== false;
  if (istemciden && dofKaynagiDegisiyor(koleksiyon, onceki, govde)) throw cakisma(ILETILER.dofKaynakDegismez);
  if (yazan !== 'dof-kapanisi' && denetimDofuKapaniyor(koleksiyon, onceki, govde)) throw yetkiYok(ILETILER.dofKapatmaIzni);
  const degisen = onayDegisiklikleri(koleksiyon, onceki, govde);
  if (!onay && degisen.length > 0) {
    throw new UygulamaHatasi('YETKI_YOK', ILETILER.onayUcu, { alan: ONAY_ALANI_HATASI, ayrinti: { alanlar: degisen } });
  }
  if (istemciden) await icerigiDenetle(db, kullanici, koleksiyon, kimlik, onceki, govde);
  if (onay && degisen.length > 0) govde = sunucuOnayi(koleksiyon, onceki, govde, onayKisisi(kullanici));
  await olcumCihazlariniDenetle(db, koleksiyon, onceki, govde);
  await tedarikciFirmasiniDenetle(db, koleksiyon, onceki, govde);
  if (koleksiyon === TEDARIKCI_KOLEKSIYONU) await tdKaliteBilgisi.eskiKaydiDenetle(db, kimlik, onceki, govde);
  // Hangi parçanın ayrılacağı kayıttan önce belirlenir: sorulacaksa hiçbir şey yazılmaz, sayılan kırmızı kayıtla birlikte yazılır. Kaydı bu arada
  // başkası değiştirdiyse sorulmaz, yazma zaten reddedilir.
  const istek = karantinaIstegi(koleksiyon, onceki, govde);
  const plan = istek === null || (await sorgular.kayitSurumu(db, koleksiyon, kimlik)) !== beklenen ? null
    : await ayirmaPlani(db, kimlik, onceki, govde, istek, sorulan);
  govde = sayilaniYaz(koleksiyon, onceki, govde, plan?.sayilan ?? null);
  if (koleksiyon === UYGUNSUZLUK_KOLEKSIYONU && kapanmisKayitMi(koleksiyon, govde) && !kapanmisKayitMi(koleksiyon, onceki) && sayilanKirmizilar(govde).length > 0) govde = sayilaniKapat(govde, await sonStokHareketi(db));
  let surum: number;
  if (beklenen === null) {
    const yeni = await sorgular.yeniYaz(db, koleksiyon, kimlik, govde, kullanici.id);
    if (yeni === null) throw eskiSurum();
    surum = yeni;
  } else {
    const yazilan = govde;
    surum = await surumluGuncelle({
      guncelle: () => sorgular.surumluYaz(db, koleksiyon, kimlik, yazilan, kullanici.id, beklenen),
      varMi: () => sorgular.satirVarMi(db, koleksiyon, kimlik),
    });
  }
  await iziYaz(db, kullanici, koleksiyon, kimlik, onceki, govde);
  if (koleksiyon === TEDARIKCI_KOLEKSIYONU) await tdKaliteBilgisi.eskiKaydiBagla(db, kimlik, govde, kullanici.id);
  await dofKapaninca(db, koleksiyon, onceki, govde);
  await dofGorevleri(db, kullanici, koleksiyon, kimlik, onceki, govde);
  const ayrilanlar = plan === null ? [] : await karantinayaAl(db, kullanici.id, kimlik, govde, plan);
  const kapandi = koleksiyon === UYGUNSUZLUK_KOLEKSIYONU && kapanmisKayitMi(koleksiyon, govde) && !kapanmisKayitMi(koleksiyon, onceki);
  const birakma = kapandi && (serbestBirakmaIstegi(koleksiyon, onceki, govde) || (istemciden && await yenidenIsleneniSorarMi(db, kimlik, govde)))
    ? await karantinadanSerbestBirak(db, kullanici.id, kimlik, govde, karantinaHedefKonumId, serbestMiktarlar)
    : null;
  const uyari = birakma !== null ? birakma.uyari : kapandi ? await birakilmamisUyarisi(db, kimlik, govde) : null;
  // Bırakma hareketlerinden sonra yazılır: kapanış deftere, bıraktığı parçanın ardından girer.
  if (kapandi) await kapanisiYaz(db, kimlik, govde, kullanici.id, birakma?.enCok ?? null);
  if (uyari !== null) return { surum, uyari };
  const soylenir = istemciden && koleksiyon === UYGUNSUZLUK_KOLEKSIYONU ? ayirmaSoylenir(onceki, govde) : null;
  return { surum, ...(soylenir === null ? null : await ayirmaIletisiOku(db, kimlik, govde, soylenir === 'ilk', ayrilanlar)) };
}


// NCR'nin lotu ya da emrinin stoktaki partileri. Bulunamayan emir numarası yok sayılır (lot varsa lotla aranır). KM-11 a (kart 1848):
// NCR'nin parça nosu Malzemeler'de bir karta denk geliyorsa yalnız o malzemenin partileri; parça no boş ya da kartsızsa süzülmez.
export type NcrAnahtari = { lotNo: string | null; emirNo: string | null; parcaNo?: string | null };
export async function ncrPartileri(db: Db, anahtar: NcrAnahtari): Promise<{ partiler: number[]; uretimEmriId: number | null }> {
  const uretimEmriId = anahtar.emirNo === null ? undefined : (await emirIdleri(db, [anahtar.emirNo])).get(anahtar.emirNo);
  const lotNo = anahtar.lotNo ?? undefined;
  if (uretimEmriId === undefined && lotNo === undefined) return { partiler: [], uretimEmriId: null };
  const bulunan = await partileriBul(db, { lotNo, uretimEmriId });
  const malzemeNo = anahtar.parcaNo ? await malzemeNoKoddan(db, anahtar.parcaNo) : null;
  if (malzemeNo === null || bulunan.length === 0) return { partiler: bulunan, uretimEmriId: uretimEmriId ?? null };
  const malzemeler = await partilerinMalzemeleri(db, bulunan);
  return { partiler: bulunan.filter((p) => malzemeler.get(p) === malzemeNo), uretimEmriId: uretimEmriId ?? null };
}

// 5504: kaydın ayıracağı lotlar: ncrPartileri ile yazılı lottan doğmuş üretim lotları; iş emri de yazılıysa yalnız o işin (ve katılmış kollarının) lotları.
// Sevk engeli ve kapanış bunu okumaz: kapanışın lotları defterdedir. doganlar: yazılı lottan doğmuş bütün lotlar, parça no ve iş emri süzülmeden.
// Mühendislik değişikliği lot başına ayrı kayıt açar, kararı öteki lota geçmez.
export interface KaydinLotlari { partiler: number[]; uretimEmriId: number | null; doganlar: number[] }
export async function kaydinPartileri(db: Db, anahtar: NcrAnahtari, kaynak: string | null): Promise<KaydinLotlari> {
  const { partiler, uretimEmriId } = await ncrPartileri(db, anahtar);
  const yazilan = anahtar.lotNo === null || kaynak === DEGISIKLIK_NCR_KAYNAGI ? [] : await partileriBul(db, { lotNo: anahtar.lotNo });
  const soyu = await lottanDoganlar(db, yazilan);
  if (soyu.length === 0) return { partiler, uretimEmriId, doganlar: [] };
  const kokler = anahtar.emirNo === null ? partiler : (await ncrPartileri(db, { ...anahtar, emirNo: null })).partiler;
  const isler = uretimEmriId === null ? null : [uretimEmriId, ...(await emirlerinBirlesmisKollari(db, [uretimEmriId])).get(uretimEmriId) ?? []];
  const kaydin = soyu.filter((d) => kokler.includes(d.sorulan) && (isler === null || (d.uretimEmriId !== null && isler.includes(d.uretimEmriId))));
  return { partiler: [...new Set([...partiler, ...kaydin.map((d) => d.partiId)])].sort((x, y) => x - y), uretimEmriId, doganlar: [...new Set(soyu.map((d) => d.partiId))] };
}

// 1222 a: verilen partilerden açık NCR'nin lotuna ya da emrine uyanlar; stok bunları sevk etmez (bağ kablolama.ts'de).
// Karantinaya alma ile aynı eşleme: kapanana kadar parti, bugünkü kalitesi ne olursa olsun NCR'nin altındadır.
export async function acikNcrPartileri(db: Db, partiIdler: readonly number[], haricKimlik = ''): Promise<ReadonlySet<number>> {
  const sorulan = new Set(partiIdler), acik = new Set<number>();
  if (sorulan.size === 0) return acik;
  for (const a of await sorgular.acikNcrAnahtarlari(db, haricKimlik, UYGUNSUZLUK_KAPALI)) {
    for (const p of (await ncrPartileri(db, a)).partiler) if (sorulan.has(p)) acik.add(p);
  }
  return acik;
}
// 5385: başka açık kaydın ayırdığı ya da kırmızı saydığı parçanın durduğu lotlar, lot numarası bugün o kayda uymasa da.
// tasinan: parçası bu lota sonradan geçmiş kayıt lotun hepsini tutmaz; kapanış onu pay pay ayırır (5398). Malzemesi açık kayıtta olan ürünün lotu da bu yüzden
// tutulmaz: o lotun kendi lot reddi kalkabilmelidir. bosalan (5572): kaydın saydığı kırmızısı ürüne sarf edilmiş lotlar; kırmızısı kalmasa da söylenir.
export async function acikKaydinKirmizisi(
  db: Db, partiIdler: readonly number[], haricKimlik = '', tasinan: (sahip: string, partiId: number) => boolean = () => false, bosalan: readonly number[] = [],
): Promise<ReadonlySet<number>> {
  const redler = await lotlarinRedPaylari(db, partiIdler);
  const sayanlar = (await sorgular.lotlardanSayanlar(db, partiIdler)).filter((k) => k.kimlik !== haricKimlik && !kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, k.govde));
  const sayilan = new Set(sayanlar.flatMap((k) => sayilanKirmizilar(k.govde).map((x) => x.partiId)));
  const { govdeler } = await payUygunsuzluklari(db, redler);
  const acik = (sahip: string): boolean => { const g = sahip === haricKimlik ? undefined : govdeler.get(sahip); return g !== undefined && !kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, g); };
  const tutar = (partiId: number, p: KapanisPayi): boolean => dogrudanSahipler(p).some((s) => acik(s) && !tasinan(s, partiId));
  return new Set([...bosalan.filter((p) => sayilan.has(p)), ...[...redler].filter(([partiId, { paylar }]) => paylar.length > 0 && (sayilan.has(partiId) || paylar.some((p) => tutar(partiId, p)))).map(([partiId]) => partiId)]);
}
// Kapanışta parçası bırakılmayan lotlar. Sevk engeli yalnız acikNcrPartileri'dir.
const acikUygunsuzlukTutar = async (db: Db, partiIdler: readonly number[], haricKimlik: string, tasinan?: (sahip: string, partiId: number) => boolean): Promise<ReadonlySet<number>> =>
  new Set([...await acikNcrPartileri(db, partiIdler, haricKimlik), ...await acikKaydinKirmizisi(db, partiIdler, haricKimlik, tasinan)]);

// 5565: sayildi, parça sayıldığı andaki son stok hareketidir; sonra çıkan, kayıt daha kapanmamışken çıksa da tutulmaz (sayilaniAyir gibi). sahip:
// parça sayılırken onu tutan öteki uygunsuzluk; lot reddi parçayı sonra ondan çekmiş olabilir.
const birakmazMi = (kimlik: string, govde: Record<string, unknown> | null): boolean => !serbestBirakanNcrMi(kimlik, govde, '') && (govde === null || !yenidenIsleMi(govde));
export async function kapaliKaydinSaydigi(db: Db, partiIdler: readonly number[]): Promise<{ partiId: number; konumId: number; statuId: number | null; miktar: bigint; sayildi: number; sahip: string | null }[]> {
  const kayitlar = (await sorgular.lotlardanSayanlar(db, partiIdler)).filter((k) => kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, k.govde) && birakmazMi(k.kimlik, k.govde));
  return kayitlar.flatMap((k) => sayilanKirmizilar(k.govde)).filter((x) => (x.neden === 'lot_reddi' || x.sahip !== null) && partiIdler.includes(x.partiId))
    .map((x) => ({ partiId: x.partiId, konumId: x.konumId, statuId: x.statuId, miktar: x.miktar, sayildi: x.sayildi ?? 0, sahip: x.sahip }));
}
// "Yeniden işle" ile kapanan da bırakabilir: Hurda gibi sayılırsa aynı lotun açık kaydının parçasını üstüne alır.
export const karantinaSahipleri = async (db: Db, stokHareketIdleri: readonly number[]): Promise<ReadonlyMap<number, { kimlik: string; birakmaz: boolean; acik: boolean }>> =>
  new Map((await sorgular.karantinaSahipleri(db, stokHareketIdleri)).map((x) => [x.hareketId, { kimlik: x.ncrKimlik, birakmaz: birakmazMi(x.ncrKimlik, x.govde), acik: x.govde !== null && !kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, x.govde) }]));
export async function lotUygunsuzluklari(db: Db): Promise<{ no: string; lot: string; birakti: boolean; hareketler: number[] }[]> {
  const kayitlar = (await sorgular.lotluUygunsuzluklar(db)).map(({ durum, mrb, ...k }) => ({ ...k, birakti: durum === UYGUNSUZLUK_KAPALI && serbestBirakanMrb({ mrb }) !== null }));
  const defter = await sorgular.karantinaDefterleri(db, kayitlar.filter((k) => k.birakti).map((k) => k.kimlik));
  return kayitlar.map(({ kimlik, ...k }) => ({ ...k, hareketler: defter.filter((d) => d.ncrKimlik === kimlik).map((d) => d.hareketId) }));
}
export const karantinaDefterineYaz = (db: Db, ncrKimlik: string, stokHareketiId: number, kisiId: number, olay: 'cek' | 'tut' | 'kaliteden' = 'kaliteden'): Promise<void> =>
  deftereYaz(db, ncrKimlik, stokHareketiId, kisiId, olay);

// Kilit numaradan önce alınır: NCR formundan o anda elle yazılan numara da görülür ve atlanır.
export async function yeniNcrNo(db: Db): Promise<string> {
  await sorgular.yazmaKilidi(db);
  return numaraAl(db, 'kalite-merkezi.ncr-no', { varMi: (n) => sorgular.noVarMi(db, UYGUNSUZLUK_KOLEKSIYONU, n) });
}

export const ncrNo = (kimlik: string, govde: Govde): string => (typeof govde.no === 'string' && govde.no.trim() !== '' ? govde.no.trim() : kimlik);
export const uygunsuzlukDurumlari = async (db: Db, kimlikler: readonly string[]): Promise<{ no: string; acik: boolean }[]> =>
  (await sorgular.kayitGovdeleri(db, UYGUNSUZLUK_KOLEKSIYONU, kimlikler)).map(({ kimlik, govde }) => ({ no: ncrNo(kimlik, govde), acik: !kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, govde) }));

// 229 a, KM-11 a (kart 1848), 5385: açık NCR'nin lotu ya da emri (ve parça nosu) stokta partiye uyarsa etkilenen miktar kadarı kırmızı olmalıdır;
// miktar yoksa lotun hepsi. Zaten kırmızı olan bu sayıya girer, stok hareketi yazmaz. Hangi parça olduğu belirsizse kişiye sorulur (409), cevapla aynı
// kayıt yeniden gelir. Kaydın uyan partilerden daha önce ayırdığı ve saydığı düşülür (5399). Hiç parti uymazsa stok değişmez. Kararı bekleyen müşteri
// iadesi zaten karantinadadır; onu yalnız giriş kararı çevirir (4892). Satırlar kilitten sonra okunur. sorulan yoksa sorulmaz,
// miktarı yazılıysa kırmızı olmayandan stok sırasıyla ayrılır.
interface AyirmaPlani { uretimEmriId: number | null; fasonAdimlari: number[]; secilen: SecilenParca[]; sayilan: SayilanKirmizi[] }
async function ayirmaPlani(
  db: Db, kimlik: string, onceki: Govde | null, govde: Govde, istek: { lotNo: string | null; emirNo: string | null }, sorulan: Sorulan | undefined,
): Promise<AyirmaPlani> {
  const anahtar = { ...istek, parcaNo: metinAlani(govde.parcaNo) };
  const ayirmalariOku = async () => uygunsuzlukAyirmalari(db, await sorgular.karantinaHareketleri(db, kimlik));
  // Üretimdeki parça yalnız kişinin yazdığı kayıtta aranır.
  const uretimiOku = async ({ partiler, uretimEmriId, doganlar }: KaydinLotlari, ayirmalar: readonly { partiId: number; uretimEmriId: number | null }[]) =>
    (sorulan === undefined ? { lotlar: [], emirler: [], satirlar: [] } : uretimParcalari(db, anahtar, uretimEmriId, partiler, [...ayirmalar, ...sayilanKirmizilar(onceki)], doganlar));
  const kapsamiOku = async () => {
    const lotlar = await kaydinPartileri(db, anahtar, metinAlani(govde.kaynak)), uretimdeki = await uretimiOku(lotlar, sorulan === undefined ? [] : await ayirmalariOku());
    return { lotlar, uretimdeki, partiler: [...lotlar.partiler, ...uretimdeki.lotlar] };
  };
  // Kilitten önceki okuma kilitlenecek lotları söyler. Arada bu lottan yeni lot doğmuş olabilir: yenisi çıkmayana dek yinelenir; satırları tutulan lottan
  // lot doğamaz.
  const fasonAdimlari: number[] = [], kilitli = new Set<number>();
  let kapsam = await kapsamiOku();
  do {
    for (const id of await fasonAdimlariniKilitle(db, kapsam.partiler)) if (!fasonAdimlari.includes(id)) fasonAdimlari.push(id);
    await uygunsuzlukLotlariniKilitle(db, kapsam.partiler, [...(kapsam.lotlar.uretimEmriId === null ? [] : [kapsam.lotlar.uretimEmriId]), ...kapsam.uretimdeki.satirlar.map((s) => s.uretimEmriId)]);
    for (const p of kapsam.partiler) kilitli.add(p);
    kapsam = await kapsamiOku();
  } while (kapsam.partiler.some((p) => !kilitli.has(p)));
  const { lotlar: { partiler: lotun, uretimEmriId, doganlar }, uretimdeki, partiler } = kapsam;
  const sayilir = (x: { partiId: number; uretimEmriId?: number | null }): boolean => kaydaSayilir(x, { lotun, emirler: uretimdeki.emirler });
  const sayilan = (await lotundaSayilan(db, sayilanKirmizilar(onceki), partiler, istek.lotNo, doganlar)).filter(sayilir);
  // Defter stokla aynı anda okunur: kilitten önce okunsa arada yazılan karar yalnız birinde görünürdü.
  const ayirmalar = await ayirmalariOku();
  const ayrilan = ayirmalar.filter((a) => partiler.includes(a.partiId) && sayilir(a)).reduce((t, a) => t + a.miktar, 0n);
  const yapilan = ayrilan + sayilan.filter((x) => partiler.includes(x.partiId)).reduce((t, x) => t + x.miktar, 0n);
  // Silinip aynı kimlikle yeniden açılan kayıtta defter doludur ama boş miktar yine "lotun hepsi" demektir (5411).
  const istenen = onceki === null && ncrKarantinaMiktari(govde.miktar) === null ? null : ayrilacakMiktar(govde.miktar, yapilan);
  const bos = { uretimEmriId, fasonAdimlari, secilen: [], sayilan };
  if (partiler.length === 0 || (istenen !== null && istenen <= 0n)) return bos;
  const iadeler = await iadeKarariBekleyenPartiler(db, partiler), aranan = lotun.filter((p) => !iadeler.has(p));
  // Miktarı boş kayıt lotun hepsidir; üretimdeki parçada miktar istenir, yoksa emrin bütün parçası dururdu.
  const uretimden = istenen === null || uretimdeki.lotlar.length === 0 ? [] : (await uretimiOku(kapsam.lotlar, ayirmalar)).satirlar.filter((s) => partiler.includes(s.partiId) && !iadeler.has(s.partiId));
  const satirlar = [...await uygunsuzlukAdaylari(db, aranan), ...uretimden];
  const sirayla = sorulan === undefined && istenen !== null;
  const redler = await lotlarinRedPaylari(db, sirayla ? [] : satirlar.filter((s) => s.kalite === 'red').map((s) => s.partiId));
  const adaylar = etkilenenAdaylar(satirlar, redler, sayilan, kimlik);
  const sonuc = sirayla ? { secilen: siraylaSecim(adaylar, istenen) } : etkilenenSecimi(adaylar, istenen, sorulan?.cevap);
  if ('soru' in sonuc) {
    const { adi } = await payUygunsuzluklari(db, redler), malzemeler = new Map(satirlar.map((s) => [s.partiId, s.malzemeId]));
    const ozetler = await malzemeOzetleri(db, [...new Set(malzemeler.values())]), emirler = await emirNolari(db, [...new Set(uretimden.map((s) => s.uretimEmriId))]);
    const lotlar = new Map((await lotBasliklari(db, [...malzemeler.keys()])).map((l) => [l.partiId, { lotNo: lotAdi(l), birim: l.birim, kod: ozetler.get(malzemeler.get(l.partiId)!)?.kod ?? '' }]));
    throw onayGerekli(ILETILER[sonuc.soru], etkilenenSorusu(adaylar, istenen ?? 0n, yapilan, lotlar, (k) => adi(k)?.no ?? null, (e) => emirler.get(e) ?? null));
  }
  return { ...bos, secilen: sonuc.secilen, sayilan: sayilanaEkle(sayilan, sonuc.secilen, await sonStokHareketi(db)) };
}
// Kaydın lotu değişince eski lotta saydığı düşer. Kayıtta hâlâ o lot yazıyorsa parça no uymasa da durur: kırmızı parça sahibinin kapanışında bırakılmamalıdır.
export async function lotundaSayilan(db: Db, sayilan: readonly SayilanKirmizi[], partiler: readonly number[], lotNo: string | null, doganlar: readonly number[]): Promise<SayilanKirmizi[]> {
  const disarida = [...new Set(sayilan.map((x) => x.partiId))].filter((p) => !partiler.includes(p));
  const lotlar = disarida.length === 0 || lotNo === null ? [] : [...await partileriBul(db, { lotNo }), ...doganlar];
  return sayilan.filter((x) => partiler.includes(x.partiId) || lotlar.includes(x.partiId));
}
// Parça yerinde kalır (135); her hareket defterde NCR'ye bağlanır. Zaten kırmızı olan için hareket yoktur.
async function karantinayaAl(db: Db, kisiId: number, kimlik: string, govde: Govde, { secilen, uretimEmriId, fasonAdimlari }: AyirmaPlani): Promise<number[]> {
  const ayrilacak = secilen.filter(({ aday }) => aday.kirmizi === null), yazilan: number[] = [];
  const paylar = new Map(ayrilacak.map(({ aday: { partiId, uretimEmriId: emir } }) => [`${partiId}|${emir ?? ''}`, { partiId, emir }]));
  for (const { partiId, emir } of paylar.values()) {
    const degisen = await partiKaliteDurumuYap(db, kisiId, {
      partiId, hedef: 'red', aciklama: `Uygunsuzluk ${ncrNo(kimlik, govde)} karantinası`, uretimEmriId: emir ?? uretimEmriId,
      satirlar: ayrilacak.filter(({ aday }) => aday.partiId === partiId && aday.uretimEmriId === emir).map(({ aday, miktar }) => ({ konumId: aday.konumId, statuId: aday.statuId, kaliteDurumu: aday.kalite, miktar: bindeMetni(miktar) })),
    });
    for (const d of degisen) {
      await deftereYaz(db, kimlik, d.hareketId, kisiId);
      yazilan.push(d.hareketId);
    }
  }
  for (const id of fasonAdimlari) await fasonDonusunuIsle(db, kisiId, id);
  return yazilan;
}

// 5399: açık uygunsuzluk kaydedilince stoktan ne ayrıldığı. Stok yazıldıktan sonra aynı işlemde okunur, hiçbir şey yazmaz.
// ayrilanlar: bu kayıtta yazılan hareketler.
async function ayirmaIletisiOku(db: Db, kimlik: string, govde: Govde, ilk: boolean, ayrilanlar: readonly number[]): Promise<AyirmaIletisi | null> {
  const anahtar = { lotNo: metinAlani(govde.lot), emirNo: metinAlani(govde.emir), parcaNo: metinAlani(govde.parcaNo) };
  const { partiler: uyanlar, uretimEmriId, doganlar } = await kaydinPartileri(db, anahtar, metinAlani(govde.kaynak));
  const ayirmalar = await uygunsuzlukAyirmalari(db, await sorgular.karantinaHareketleri(db, kimlik));
  const sayilanlar = sayilanKirmizilar(govde), miktarBos = ncrKarantinaMiktari(govde.miktar) === null;
  const uretimdeki = await uretimParcalari(db, anahtar, uretimEmriId, uyanlar, [...ayirmalar, ...sayilanlar], doganlar);
  // Miktarı boş kayıt üretimdeki parçayı ayırmaz; lot, kaydın orada parçası varsa kaydındır.
  const uretimLotlari = uretimdeki.lotlar.filter((p) => !miktarBos || ayirmalar.some((a) => a.partiId === p) || sayilanlar.some((x) => x.partiId === p));
  const hepsi = [...new Set([...uyanlar, ...uretimdeki.lotlar, ...ayirmalar.map((a) => a.partiId)])].sort((x, y) => x - y);
  const basliklar = new Map((await lotBasliklari(db, hepsi)).map((b) => [b.partiId, { lotNo: b.lotNo ?? '', birim: b.birim }]));
  const topla = (l: readonly { miktar: bigint }[]): bigint => l.reduce((t, x) => t + x.miktar, 0n);
  // Kayıtta yazan lottan ayrılmış parça duruyorsa parça no sonradan ürünün numarasına çevrilse de lot kaydındır; hepsi bırakıldıysa değildir.
  const ayrilmis = (partiId: number): boolean => topla(ayirmalar.filter((a) => a.partiId === partiId)) > 0n;
  const partiler = hepsi.filter((p) => uyanlar.includes(p) || uretimLotlari.includes(p) || (anahtar.lotNo !== null && (basliklar.get(p)?.lotNo === anahtar.lotNo || doganlar.includes(p)) && ayrilmis(p)));
  const uyan = partiler.length > 0;
  const redler = await lotlarinRedPaylari(db, hepsi), kalanlar = await lotlardaKalan(db, partiler.filter((p) => !uretimLotlari.includes(p))), iadeler = await iadeKarariBekleyenPartiler(db, partiler), hatalilar = await karariBekleyenHataliLotlar(db, partiler);
  const sayilir = (x: { partiId: number; uretimEmriId?: number | null }): boolean => kaydaSayilir(x, { lotun: uyanlar, emirler: uretimdeki.emirler });
  const kirmizi = (partiId: number, kendi: boolean, uyar = (_x: { partiId: number; uretimEmriId: number | null }): boolean => true): bigint =>
    topla((redler.get(partiId)?.paylar ?? []).filter((p) => (p.sahip === kimlik) === kendi && uyar({ partiId, uretimEmriId: p.uretimEmriId })));
  const sayilani = (partiId: number): bigint => topla(sayilanlar.filter((x) => x.partiId === partiId));
  // Üretimdeki parçada yalnız emrin payına bakılır.
  const pay = (partiId: number) => uretimdeki.satirlar.filter((s) => s.partiId === partiId);
  const baskaKirmizi = (partiId: number): bigint => (uretimLotlari.includes(partiId) ? topla(pay(partiId).filter((s) => s.kalite === 'red')) - kirmizi(partiId, true, sayilir) : kirmizi(partiId, false));
  const sayilmayan = (partiId: number): bigint => { const m = baskaKirmizi(partiId) - sayilani(partiId); return m > 0n ? m : 0n; };
  const kalani = (partiId: number) => (uretimLotlari.includes(partiId) ? pay(partiId).filter((s) => s.kalite !== 'red').map((s) => ({ partiId, parca: s.statuAdi, miktar: s.miktar - s.yolda, yolda: s.yolda }))
    : kalanlar.filter((k) => k.partiId === partiId));
  // Ürünün lotuna bakan kayıt varsa söylenecek iş kalmamıştır; bu kaydın kendi lotu da öyle.
  const { urunler, yerindeOlmayan, aradakiler } = await lottanYapilanlar(db, partiler), acik = urunler.length === 0 ? new Set<number>() : await acikNcrPartileri(db, urunler.flatMap((u) => u.partiler));
  const ayrilmayan = miktarBos ? uretimdeki.satirlar.filter((s) => s.kalite !== 'red') : [], ayrilmayanBirimi = basliklar.get(ayrilmayan[0]?.partiId ?? 0)?.birim ?? '';
  return ayirmaIletisi({
    ilk, ...anahtar, miktar: govde.miktar, aradakiler: aradakiler.map((a) => ({ emirNo: a.emirNo, miktar: a.miktar, birim: basliklar.get(a.partiId)?.birim ?? '', enCok: a.enCok })), yapilanlar: urunler.filter((u) => !u.partiler.every((p) => acik.has(p) || partiler.includes(p))), ustIstekiler: ayrilanlar.length === 0 ? [] : await ustIstekiKirmizilar(db), uretimde: ayrilmayan.length === 0 ? null : { miktar: topla(ayrilmayan), birim: ayrilmayanBirimi },
    neden: uyan || (anahtar.lotNo === null && anahtar.emirNo === null) ? null : ayrilmayan.length > 0 ? { tur: 'miktar_bos' } : await eslesmemeNedeni(db, anahtar, uretimEmriId),
    emirTaninmadi: uyan && anahtar.emirNo !== null && uretimEmriId === null,
    parcaTaninmadi: uyan && anahtar.parcaNo !== null && (await malzemeNoKoddan(db, anahtar.parcaNo)) === null,
    lotlar: bosDoganlarsiz(partiler.map((partiId) => {
      const lotun = ayirmalar.filter((a) => a.partiId === partiId && sayilir(a)), kalan = kalani(partiId);
      return yerindeOlanlar({
        ...basliklar.get(partiId)!, iade: iadeler.has(partiId), hatali: hatalilar.has(partiId) && topla(lotun) === 0n, uretimde: uretimLotlari.includes(partiId), ayrilan: topla(lotun), simdi: lotun.filter((a) => ayrilanlar.includes(a.hareketId)),
        kalan: kalan.filter((k) => k.miktar > 0n), yolda: kalan.reduce((t, k) => t + k.yolda, 0n), sayilan: sayilani(partiId), baskaKirmizi: sayilmayan(partiId),
      }, yerindeOlmayan.get(partiId) ?? 0n);
    }), partiler.map((p) => doganlar.includes(p))),
    eskiler: hepsi.map((partiId) => ({ ...basliklar.get(partiId)!, ayrilan: kirmizi(partiId, true, (x) => !partiler.includes(partiId) || !sayilir(x)) })).filter((e) => e.ayrilan > 0n),
  });
}
// Yazılı lota ya da iş emrine stokta uyan parti yok (ncrPartileri boş döndü).
async function eslesmemeNedeni(db: Db, { lotNo, emirNo, parcaNo }: NcrAnahtari, uretimEmriId: number | null): Promise<EslesmemeNedeni> {
  if (lotNo === null && uretimEmriId === null) return { tur: 'emir_yok' };
  const bulunan = await partileriBul(db, lotNo === null ? { uretimEmriId: uretimEmriId ?? undefined } : { lotNo });
  if (bulunan.length === 0) return lotNo === null ? { tur: 'emrin_lotu_yok' } : { tur: 'lot_yok', benzer: await benzerLotNo(db, lotNo) };
  const malzemeNo = parcaNo ? await malzemeNoKoddan(db, parcaNo) : null, lotun = [...(await partilerinMalzemeleri(db, bulunan)).values()];
  const malzeme = malzemeNo === null || lotun.includes(malzemeNo) ? null : (await malzemeOzetleri(db, [lotun[0]!])).get(lotun[0]!)?.kod ?? null;
  if (lotNo === null) return { tur: 'emrin_malzemesi_baska', malzeme: malzeme ?? '' };
  const emrinDegil = uretimEmriId !== null && (await partileriBul(db, { lotNo, uretimEmriId })).length === 0;
  return emrinDegil ? { tur: 'lot_uymuyor', emrinDegil, malzeme } : { tur: 'lot_uymuyor', emrinDegil, malzeme: malzeme ?? '' };
}
// 4825: fasondan dönmüş partinin kalitesi değişince fason adımının hesabı da değişir (karar bekleyen kalmayabilir). Emir stoktan önce
// kilitlenir: dönüş ve GKK kararı da bu sırayla kilitler.
async function fasonAdimlariniKilitle(db: Db, partiler: readonly number[]): Promise<number[]> {
  const adimlar = await partilerinFasonAdimlari(db, partiler);
  for (const id of adimlar) await fasonEmriniKilitle(db, id);
  return adimlar;
}

// KM-K90, KM-K91 (5383): kapanan uygunsuzluk lotta kendisinin, bırakan kararla kapanmış ya da açık duran başka uygunsuzluğun aldığı ve sayımda bulunan
// kırmızı parçayı bırakır, parça uygunsuzluktan önceki hâline döner. Başka kararla kırmızı olan kendi adedi kadar kalır; başka açık uygunsuzluğun
// lotuna ya da emrine uyan lottan parça bırakılmaz. Nedeni kapanışın uyarısındadır. Karantina konumundaki önce oradan çıkar (hedef verilmezse
// önceki konumuna; o bilinmiyorsa stok reddeder ve kapanış da yazılmaz).
// 5380: bırakılabilecek her lotun adedi bildirilmelidir. Bildirilmemişse ya da pencere açıkken değiştiyse kapanış da geri alınır, sorulacak lotlar
// hatanın ayrıntısında döner.
async function karantinadanSerbestBirak(
  db: Db, kisiId: number, kimlik: string, govde: Govde, hedefKonumId: number | null, serbestMiktarlar: SerbestMiktarlar,
): Promise<{ uyari: string | null; enCok: KapanisEnCok }> {
  // Emirler ve satırlar tek aşamada kilitlenir: lotlar önce kilitsiz okunur, kilitten sonra yeni bir ürün lotu çıktıysa yeniden sorulur.
  const kapsam = await kapanisKapsami(db, kimlik, govde);
  const hepsi = [...kapsam.kendi, ...kapsam.yapilan];
  const fasonAdimlari = await fasonAdimlariniKilitle(db, hepsi);
  const urunuBekleyenler = await urunuBekleyenIsler(db, hepsi);
  await uygunsuzlukLotlariniKilitle(db, hepsi, urunuBekleyenler.kilitlenecek);
  const { lotlar, uyarilar, adi, kapsamDegisti, acikta } = await kapanisiOku(db, kimlik, govde, kapsam);
  const istenen = new Map(serbestMiktarlar.map((m) => [m.partiId, binde(m.miktar)]));
  const soru = kapsamDegisti ? 'serbestMiktarDegisti' : adetSorusu(lotlar, istenen);
  if (soru !== null) throw onayGerekli(ILETILER[soru], { karantinaPartileri: sorulacakLotlar(lotlar, adi) } satisfies KmKarantinaSorusu);
  if (yenidenIsleMi(govde) && metinAlani(govde.mrbGerekce) === null && [...istenen.values()].some((m) => m > 0n)) throw dogrulama(ILETILER.kontrolNotu, 'mrbGerekce');
  const karar = `Uygunsuzluk ${ncrNo(kimlik, govde)} MRB kararı: ${metinAlani(govde.mrb) ?? ''}`;
  const hepsiBirakilan: ReturnType<typeof birakmaDagilimi> = [], enCok: KapanisEnCok = { lotlar: enCokDokumu(lotlar), acikta, hareketler: [] };
  for (const lot of lotlar) {
    const { partiId } = lot;
    const birakilan = birakmaDagilimi(lot, istenen.get(partiId) ?? 0n, kimlik);
    const yazilan = await uygunsuzluktanBirak(db, kisiId, hedefKonumId, birakilan.map((b) => ({ ...b, aciklama: birakmaAciklamasi(karar, lot, birakilan, b) })));
    for (const y of yazilan) await deftereYaz(db, y.sahip ?? kimlik, y.hareketId, kisiId);
    enCok.hareketler.push(...yazilan.map((y) => y.hareketId));
    hepsiBirakilan.push(...birakilan);
    for (const u of kapanisUyarilari(lot, adi, birakilan)) uyarilar.add(u);
    if (lot.birakilan.length === 0) continue;
    // Lotla birlikte karantina konumuna taşınmış serbest ve şartlı parça kalitesi değişmeden çıkar: depo onu oradan yalnız hurdaya ya da
    // fireye çıkarabilir. Karar bekleyen yerinde kalır, giriş kontrolü onu orada arar.
    for (const kaliteDurumu of ['serbest', 'sartli'] as const) await karantinadanBirak(db, kisiId, { partiId, hedefKonumId, aciklama: karar, kaliteDurumu });
    // 4997: hangi parçanın sayımda bulunduğu bilinmez; bırakılan sağlam sayılmaz.
    if (birakilan.some(({ pay }) => pay.tur === 'sayim')) uyarilar.add(ILETILER.sayimdaBulunanBirakildi);
    if (birakilan.some(({ pay }) => pay.fason)) uyarilar.add(ILETILER.fasonKontrolYerine);
    // Ölçümle ayrılmış bekleyenin kararı uygunsuzluğun değildir; Kalite işleri'nde ayrıca verilir.
    if (!birakilan.some(({ pay }) => pay.karar === 'olcum') && await ayrilanBekleyenPartiMi(db, partiId)) uyarilar.add(ILETILER.ayrilanBeklemede);
  }
  await birakilanUrunuAyir(db, kisiId, urunuBekleyenler, hepsiBirakilan);
  const lotsuz = await muayeneRetleriniYansit(db, kisiId, kimlik, govde, hepsiBirakilan);
  enCok.hareketler.push(...lotsuz.hareketler);
  if (lotsuz.uyari !== null) uyarilar.add(lotsuz.uyari);
  for (const id of fasonAdimlari) {
    const acikKaldi = await fasonDonusunuIsle(db, kisiId, id);
    if (acikKaldi !== null) uyarilar.add(fasonAcikKaldi(acikKaldi));
  }
  for (const u of kapanisUyarilariAl(db)) uyarilar.add(u);
  return { uyari: uyarilar.size === 0 ? null : [...uyarilar].join(' '), enCok };
}

// Uygunsuzluğun lotları: defterindekiler ile lotunun ya da emrinin partileri.
async function uygunsuzlugunPartileri(db: Db, kimlik: string, govde: Govde): Promise<number[]> {
  const defterindeki = (await hareketPartileri(db, await sorgular.karantinaHareketleri(db, kimlik))).values();
  const anahtar = { lotNo: metinAlani(govde.lot), emirNo: metinAlani(govde.emir), parcaNo: metinAlani(govde.parcaNo) };
  const sayilan = sayilanKirmizilar(govde).map((x) => x.partiId);
  return [...new Set([...defterindeki, ...sayilan, ...(await ncrPartileri(db, anahtar)).partiler])].sort((x, y) => x - y);
}

// 5385: lotların kırmızısı, bırakmayan kararla kapanmış başka kaydın saydığı pay ayrılmış olarak.
interface AyrilmisRed extends LotunRedi { paylar: KapanisPayi[]; yenidenIslenen: SayanMiktar[] }
async function sayilanlariAyir(db: Db, redler: ReadonlyMap<number, LotunRedi>): Promise<Map<number, AyrilmisRed>> {
  const kayitlar = sayanKayitlar(redler.size === 0 ? [] : await sorgular.lotlardanSayanlar(db, [...redler.keys()]));
  return new Map([...redler].map(([partiId, red]) => {
    const { paylar, yenidenIslenen, supheli } = sayilaniAyir(partiId, red.paylar, kayitlar, red.gidenler);
    return [partiId, { ...red, paylar, yenidenIslenen, belirsiz: red.belirsiz + supheli }];
  }));
}

// Lotlardaki kırmızı parçayı almış uygunsuzluklar, bugünkü gövdeleriyle; silinmişi yoktur.
async function payUygunsuzluklari(
  db: Db, redler: ReadonlyMap<number, { paylar: readonly KapanisPayi[]; yenidenIslenen?: readonly SayanMiktar[] }>, sayanlar: readonly string[] = [],
): Promise<{ govdeler: ReadonlyMap<string, Govde>; adi: UygunsuzlukAdi }> {
  const sahipler = new Set([...sayanlar, ...[...redler.values()].flatMap((r) => [
    ...r.paylar.flatMap((p) => [...(p.sahip === null ? [] : [p.sahip]), ...(p.turetilen ?? []).map((s) => s.sahip), ...(p.sayan === undefined ? [] : [p.sayan])]), ...(r.yenidenIslenen ?? []).map((x) => x.sayan),
  ])]);
  const govdeler = new Map((await sorgular.kayitGovdeleri(db, UYGUNSUZLUK_KOLEKSIYONU, [...sahipler])).map((k) => [k.kimlik, k.govde]));
  return {
    govdeler,
    adi: (kimlik) => {
      const govde = govdeler.get(kimlik);
      return govde === undefined ? null : { no: ncrNo(kimlik, govde), mrb: metinAlani(govde.mrb) ?? '' };
    },
  };
}

// 5398: kapanışın lotları. yapilan: kendi lotlarının kırmızı parçasından yapılmış ya da onu almış lotlar; parça no süzgeci onlara uygulanmaz.
interface KapanisKapsami { kendi: number[]; yapilan: number[] }
async function kapanisKapsami(db: Db, kimlik: string, govde: Govde): Promise<KapanisKapsami> {
  const kendi = await uygunsuzlugunPartileri(db, kimlik, govde);
  return { kendi, yapilan: kendi.length === 0 ? [] : await kirmizidanYapilanLotlar(db, kendi) };
}
// 5471: başka lota geçmiş parça, onu aynı lottan başka kayıt ayırmış olsa da bu kapanışındır: lotun malzemesinden yapılan ya da sonradan taşınan.
async function lotundanGelen(
  db: Db, kimlik: string, { kendi, yapilan }: KapanisKapsami, redler: ReadonlyMap<number, LotunRedi>,
): Promise<(p: RedPayi) => boolean> {
  const adaylar = new Set(yapilan.flatMap((l) => redler.get(l)?.paylar.flatMap(dogrudanSahipler) ?? []));
  adaylar.delete(kimlik);
  const defterler = await sorgular.karantinaDefterleri(db, [...adaylar]), partiler = await hareketPartileri(db, defterler.map((d) => d.hareketId));
  const ayiranlar = new Set(defterler.filter((d) => kendi.includes(partiler.get(d.hareketId) ?? 0)).map((d) => d.ncrKimlik));
  return (p) => malzemesindenYapilmis(p, kendi) || dogrudanSahipler(p).some((s) => ayiranlar.has(s));
}
// 5414: "Yeniden işle" ile kapanışta kontrolü geçen adet sorulur. Hatalı parçanın kararı kendi kaydında, müşteri iadesininki giriş kontrolündedir.
async function yenidenIsleneniSorarMi(db: Db, kimlik: string, govde: Govde): Promise<boolean> {
  return yenidenIsleMi(govde) && !(await hataliKararininNcrsiMi(db, kimlik, govde)) && (await sorgular.ncrninIadeSatirlari(db, kimlik)).length === 0;
}
// Bu payları ayıranların parçasını saymış, bırakmayan öteki kayıtlar ve saydıkları lotlardan taşınan ya da yapılan parçanın lotları.
async function sayaninKapsamlari(db: Db, paylar: readonly KapanisPayi[], kapanan: string): Promise<SayaninKapsami[]> {
  const sonuc: SayaninKapsami[] = [], sahipler = [...new Set(paylar.flatMap(paySahipKimlikleri))];
  for (const { kimlik, govde } of sahipler.length === 0 ? [] : await sorgular.ayrilaniSayanlar(db, sahipler)) {
    const acik = !kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, govde), sayilan = sayilanKirmizilar(govde).filter((x) => x.sahip !== null);
    if (kimlik === kapanan || sayilan.length === 0 || (!acik && serbestBirakanMrb(govde) !== null)) continue;
    sonuc.push({
      kimlik, acik, yenidenIsle: !acik && yenidenIsleMi(govde), miktar: sayilan.reduce((t, x) => t + x.miktar, 0n),
      sahipler: new Set(sayilan.map((x) => x.sahip!)), lotlar: await kirmizidanYapilanLotlar(db, [...new Set(sayilan.map((x) => x.partiId))]),
    });
  }
  return sonuc;
}
// Payların uygunsuzlukları, kapanan kaydın gözünden.
async function paySahipleri(
  db: Db, kapanan: string, redler: ReadonlyMap<number, AyrilmisRed>, sayanlar: readonly string[] = [],
): Promise<{ sahipleri: PaySahipleri; adi: UygunsuzlukAdi; govdeler: ReadonlyMap<string, Govde> }> {
  const { govdeler, adi } = await payUygunsuzluklari(db, redler, sayanlar);
  const hatalilar = new Set<string>();
  for (const [kimlik, govde] of govdeler) if (kimlik !== kapanan && await hataliKararininNcrsiMi(db, kimlik, govde)) hatalilar.add(kimlik);
  const sahipler = new Map([...govdeler].map(([kimlik, govde]) => [kimlik, { hal: sahipHali(kimlik, govde, kapanan, hatalilar.has(kimlik)), no: ncrNo(kimlik, govde), mrb: metinAlani(govde.mrb) ?? '' }]));
  const birakmayan = [...sahipler].filter(([, u]) => u.hal === 'birakmayan').map(([kimlik]) => kimlik);
  const anlar = new Map(birakmayan.length === 0 ? [] : (await sorgular.kapanisAnlari(db, birakmayan, UYGUNSUZLUK_KAPALI)).map((a) => [a.kimlik, BigInt(a.an)]));
  return {
    adi, govdeler,
    sahipleri: (kimlik) => {
      const u = sahipler.get(kimlik);
      return u === undefined ? { hal: sahipHali(kimlik, null, kapanan, false), no: '', mrb: '', kapandi: null } : { ...u, kapandi: anlar.get(kimlik) ?? null };
    },
  };
}

// Kapanışın lotları: ne kadarı bırakılır, hangi hâle döner, ne kalır. uyarilar: bütünüyle kalan lotların nedeni. kapsamDegisti: okunana kadar
// malzemeden yeni bir lota parça yapılmış.
async function kapanisiOku(
  db: Db, kimlik: string, govde: Govde, okunan: KapanisKapsami | null = null,
): Promise<{ lotlar: KapanisLotu[]; uyarilar: Set<string>; adi: UygunsuzlukAdi; kapsamDegisti: boolean; acikta: number[] }> {
  const { kendi, yapilan } = await kapanisKapsami(db, kimlik, govde);
  const kapsamDegisti = okunan !== null && [...kendi, ...yapilan].some((p) => !okunan.kendi.includes(p) && !okunan.yapilan.includes(p));
  const saydigi = new Set(sayilanKirmizilar(govde).flatMap((x) => x.sahip ?? []));
  const okunanRedler = await lotlarinRedPaylari(db, [...kendi, ...yapilan]), lotundan = await lotundanGelen(db, kimlik, { kendi, yapilan }, okunanRedler);
  const redler = await sayilanlariAyir(db, new Map([...okunanRedler].filter(([partiId, r]) => r.paylar.length > 0 && (kendi.includes(partiId)
    || r.paylar.some((p) => uygunsuzlugunMu(p, kimlik) || lotundan(p) || paySahipKimlikleri(p).some((s) => saydigi.has(s)))))));
  const sayanlar = await sayaninKapsamlari(db, [...redler.values()].flatMap((r) => r.paylar), kimlik);
  const { sahipleri, adi, govdeler } = await paySahipleri(db, kimlik, redler, sayanlar.map((x) => x.kimlik));
  // Numarası değişen lotu hâlâ açık olan uygunsuzluğu da bulur: parça o kapanırken sorulur.
  const acikKapsami = new Map<string, readonly number[]>();
  for (const [sahip, g] of govdeler) if (sahipleri(sahip).hal === 'acik') acikKapsami.set(sahip, (await kapanisKapsami(db, sahip, g)).yapilan);
  const tasinan = (sahip: string, partiId: number): boolean => acikKapsami.get(sahip)?.includes(partiId) === true;
  const basliklar = await lotBasliklari(db, [...redler.keys()]);
  // Hatalı ayrılmış parça bırakılmaz: kararını kendi kaydı verir, ret de orada yazılır.
  const hatalilar = new Set(basliklar.filter((b) => hataliParcaLotuMu(b.lotNo)).map((b) => b.partiId));
  const engeli = (p: KapanisPayi, partiId: number): Engel | null => {
    if (hatalilar.has(partiId) && p.sahip !== null) return { sahip: p.sahip, neden: 'hatali' };
    const acik = paySahipKimlikleri(p).find((s) => tasinan(s, partiId));
    if (acik !== undefined) return { sahip: acik, neden: 'acik' };
    return birakmaEngeli(p, kendi.includes(partiId), sahipleri) ?? sayanEngeli(p, partiId, kendi.includes(partiId), sayanlar);
  };
  const uygunsuzluktan = (p: KapanisPayi, partiId: number): boolean => p.tur === 'uygunsuzluk' && p.sayan === undefined && engeli(p, partiId) === null;
  const uyarilar = new Set<string>(), acikta: number[] = [];
  const tutulan = await acikUygunsuzlukTutar(db, [...redler.keys()], kimlik, tasinan);
  const birakilabilen = new Set<number>();
  for (const [partiId, { paylar }] of redler) {
    const yalnizSayim = paylar.every((p) => p.tur === 'sayim');
    if (!yalnizSayim && tutulan.has(partiId)) { uyarilar.add(ILETILER.karantinadaAcikNcr); redler.delete(partiId); acikta.push(partiId); continue; }
    if (paylar.some((p) => uygunsuzluktan(p, partiId))) birakilabilen.add(partiId);
    // 4997: sayımda bulunan parça hiçbir uygunsuzluğun değildir, yalnız uygunsuzluğun bıraktığı parçayla birlikte çıkar.
    else if (paylar.some((p) => p.tur === 'sayim')) uyarilar.add(ILETILER.karantinadaSayim);
  }
  const birakilir = (p: KapanisPayi, partiId: number): boolean => birakilabilen.has(partiId) && p.sayan === undefined && (p.tur === 'sayim' || uygunsuzluktan(p, partiId));
  for (const [id, r] of redler) r.yenidenIslenen.push(...tasinanSayilan(id, r.paylar.filter((p) => birakilir(p, id)), sayanlar, r.yenidenIslenen));
  const birakilanlar = [...redler].flatMap(([id, r]) => r.paylar.filter((p) => birakilir(p, id)).map((p) => ({ ...p, partiId: id })));
  const kontroller = await girisKontrolleri(db, [...new Set(birakilanlar.flatMap((p) => [
    ...(p.onceki === 'karar_bekliyor' && p.statuId === null ? [p.partiId] : []), ...(p.bekleyenKaynaklar ?? []).flatMap((k) => (k.statuId === null ? [k.partiId] : [])),
  ]))]);
  const haller = await birakilacakHaller(db, redler, birakilir, new Map([...kontroller].map(([id, k]) => [id, k.verildi ? 'verildi' : 'bekliyor'])));
  const kaynakLotlari = [...new Set(birakilanlar.flatMap((p) => (p.turetilen ?? []).flatMap((s) => s.partiId ?? [])))];
  const kaynakBasliklari = [...basliklar, ...await lotBasliklari(db, kaynakLotlari.filter((p) => basliklar.every((b) => b.partiId !== p)))];
  const lotNo = (partiId: number): string => kaynakBasliklari.find((b) => b.partiId === partiId)?.lotNo ?? String(partiId);
  const yapilanLotNolari = [...new Set(birakilanlar.filter((p) => p.turetilen !== undefined).map((p) => lotNo(p.partiId)))];
  const kapanmislar = yapilanLotNolari.length === 0 ? [] : (await sorgular.lotlarinKapanmisNcrleri(db, yapilanLotNolari, UYGUNSUZLUK_KAPALI)).filter((n) => n.kimlik !== kimlik && serbestBirakanMrb(n.govde) === null);
  return {
    uyarilar, adi, kapsamDegisti, acikta,
    lotlar: basliklar.filter((lot) => redler.has(lot.partiId)).map((lot) => {
      const red = redler.get(lot.partiId)!;
      const kalan = red.paylar.filter((p) => !birakilir(p, lot.partiId)), birakilan = haller.filter((h) => h.partiId === lot.partiId);
      const birakilacak = birakilan.filter((p) => p.hal !== 'reddedilmis');
      // Öteki kaydın parçası buraya lottan mı taşındı, burada mı ayrıldı bilinmez: adedi hazır yazılmaz.
      const tasinanlar = kendi.includes(lot.partiId) ? [] : birakilacak.filter((p) => p.turetilen === undefined && p.sahip !== kimlik && lotundan(p));
      const sonuc: KapanisLotu = {
        ...red, ...lot, birakilan, kalan, kontrolHatali: kontroller.get(lot.partiId)?.hatali === true,
        adetYazilir: yenidenIsleMi(govde) || red.yenidenIslenen.length > 0 || tasinanlar.length > 0 || birakilacak.some((p) => adediYazilir(p, sahipleri)),
        kalanCumlesi: (p, son) => kalanCumlesi(p, engeli(p, lot.partiId), sahipleri, son),
        kalaninYolu: yenidenIsleMi(govde) || red.yenidenIslenen.length > 0 || birakilacak.some((p) => p.sahip !== null && sahipleri(p.sahip).hal === 'yeniden_isle') ? KONTROL_YOLU : BIRAKMA_YOLU,
      };
      const toplam = toplamCumlesi(birakilacak, sahipleri, enCokBirakilir(sonuc), bindeMetni, red.yenidenIslenen.reduce((t, x) => (x.urun === true ? t : t + x.miktar), 0n)), kendiKarari = kapanmislar.filter((n) => n.lotNo === lot.lotNo).at(-1);
      return {
        ...sonuc,
        kaynakNotlari: [
          ...payCumleleri(lot.birim, birakilacak, (p) => kaynakCumlesi(p, sahipleri, lotNo)),
          ...payCumleleri(lot.birim, tasinanlar, (p) => ayrilmisCumlesi(sahipleri(p.sahip!))),
          ...(kendiKarari === undefined || birakilacak.every((p) => p.turetilen === undefined) ? [] : [`Bu lot ${ncrNo(kendiKarari.kimlik, kendiKarari.govde)} kaydında ${metinAlani(kendiKarari.govde.mrb) ?? ''} ile kapandı.`]),
          ...(toplam === null ? [] : [toplam]),
        ],
      };
    }),
  };
}
async function lotBasliklari(db: Db, partiler: number[]): Promise<{ partiId: number; lotNo: string | null; birim: string }[]> {
  const girisler = await partiGirisZamanlari(db, partiler), malzemeler = await partilerinMalzemeleri(db, partiler);
  const ozetler = await malzemeOzetleri(db, [...new Set(malzemeler.values())]);
  return partiler.map((partiId) => ({ partiId, lotNo: girisler.get(partiId)?.lotNo ?? null, birim: ozetler.get(malzemeler.get(partiId) ?? 0)?.birim ?? 'adet' }));
}

// Giriş kontrolü isteyen lotların kontrolü: bütün satırlarında verilmiş mi, hatalı parça çıkmış mı.
async function girisKontrolleri(db: Db, partiler: readonly number[]): Promise<Map<number, { verildi: boolean; hatali: boolean }>> {
  const satirlar = await lotlarinGkkSatirlari(db, partiler);
  const kontroller = new Map((await sorgular.girisKararlari(db, satirlar.map((s) => s.satirId))).filter((k) => k.asama === 'gkk').map((k) => [k.malKabulSatirId, k]));
  return new Map([...new Set(satirlar.map((s) => s.partiId))].map((partiId) => {
    const lotun = satirlar.filter((s) => s.partiId === partiId).map((s) => kontroller.get(s.satirId));
    return [partiId, { verildi: lotun.every((k) => k !== undefined), hatali: lotun.some((k) => binde(k?.hataliMiktar ?? '0') > 0n) }];
  }));
}

// Serbest bırakmayan bir kararla kapanışta lotun kırmızı parçası durur. İçinde bırakan kararla kapanmış başka uygunsuzluğun, kontrolünü bekleyen
// ya da bu malzemeden yapılmış parça varsa söylenir; kendiliğinden bırakılmaz, o kapanışta kaçının bırakıldığı kişinin kararıydı.
async function birakilmamisUyarisi(db: Db, kimlik: string, govde: Govde): Promise<string | null> {
  const { kendi, yapilan } = await kapanisKapsami(db, kimlik, govde);
  const partiler = [...kendi, ...yapilan];
  const tutulan = await acikUygunsuzlukTutar(db, partiler, kimlik);
  const okunanRedler = await lotlarinRedPaylari(db, partiler), lotundan = await lotundanGelen(db, kimlik, { kendi, yapilan }, okunanRedler);
  const redler = await sayilanlariAyir(db, new Map([...okunanRedler].filter(([partiId]) => !tutulan.has(partiId))));
  const { sahipleri, adi } = await paySahipleri(db, kimlik, redler);
  const birakan = (sahip: string): boolean => sahipleri(sahip).hal === 'birakan';
  const basliklar = await lotBasliklari(db, [...okunanRedler.keys()]);
  const uyarilar = basliklar.filter((lot) => redler.has(lot.partiId)).flatMap((lot) => {
    if (hataliParcaLotuMu(lot.lotNo)) return [];
    const paylar = redler.get(lot.partiId)!.paylar.filter((p) => p.sayan === undefined), onun = kendi.includes(lot.partiId);
    const dogrudan = paylar.filter((p) => p.turetilen === undefined && p.sahip !== null);
    return [
      ...baskasindanBirakilabilen({ ...lot, paylar: onun ? dogrudan : dogrudan.filter(lotundan) }, adi, birakan),
      ...lotCumleleri(lot, paylar, (p) => (p.turetilen !== undefined && uygunsuzlugunMu(p, kimlik) ? yapilmisKaldi
        : p.turetilen !== undefined && malzemesindenYapilmis(p, kendi) ? yapilmisKalanCumlesi(p, sahipleri)
        : (onun || lotundan(p)) && p.turetilen === undefined && p.sahip !== null && sahipleri(p.sahip).hal === 'yeniden_isle' ? kontrolBekler(sahipleri(p.sahip)) : null)),
    ];
  });
  // Kendi açık uygunsuzluğu olan ürün lotu.
  if (basliklar.some((lot) => yapilan.includes(lot.partiId) && tutulan.has(lot.partiId) && !hataliParcaLotuMu(lot.lotNo)
    && okunanRedler.get(lot.partiId)!.paylar.some((p) => uygunsuzlugunMu(p, kimlik) || lotundan(p)))) uyarilar.push(ILETILER.karantinadaAcikNcr);
  return uyarilar.length === 0 ? null : uyarilar.join(' ');
}

// 320 a: kayıtlı uygunsuzluğun bugün bırakabileceği lotlar ve adetleri.
export async function karantinaPartileri(db: Db, kimlik: string): Promise<KmKarantinaPartileriCevabi> {
  const govde = await sorgular.kayitGovdesi(db, UYGUNSUZLUK_KOLEKSIYONU, kimlik);
  if (govde === null) return { partiler: [] };
  const { lotlar, adi, uyarilar } = await kapanisiOku(db, kimlik, govde);
  const kapandi = kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, govde) && (serbestBirakanMrb(govde) !== null || yenidenIsleMi(govde));
  return { partiler: sorulacakLotlar(lotlar, adi), ...(kapandi ? { kalan: [...uyarilar, ...lotlar.flatMap((lot) => kapanisUyarilari(lot, adi, []))] } : {}) };
}
// Kapanan kayıt işin bittiğini söyler; bırakılmayan parçası olan listede görünsün diye.
export async function kirmiziKalanlar(db: Db): Promise<KmKirmiziKalanlarCevabi> {
  const kapananlar = (await sorgular.kapaliNcrler(db, UYGUNSUZLUK_KAPALI)).filter((n) => serbestBirakanMrb(n.govde) !== null || yenidenIsleMi(n.govde));
  const defterler = await sorgular.karantinaDefterleri(db, kapananlar.map((n) => n.kimlik));
  const lotlar = await kirmizisiDuranLotlar(db, [...new Set((await hareketPartileri(db, defterler.map((d) => d.hareketId))).values())]);
  const kalan = new Map(kapananlar.map((n) => [n.kimlik, 0n]));
  for (const { paylar } of (await lotlarinRedPaylari(db, lotlar)).values()) {
    for (const p of paylar) if (p.tur === 'uygunsuzluk' && p.sahip !== null && kalan.has(p.sahip)) kalan.set(p.sahip, kalan.get(p.sahip)! + p.miktar);
  }
  return { kalanlar: [...kalan].filter(([, m]) => m > 0n).map(([kimlik, m]) => ({ kimlik, miktar: bindeMetni(m) })) };
}

export const metinAlani = (d: unknown): string | null => (typeof d === 'string' && d.trim() !== '' ? d.trim() : null);

// Beklenen sürüm null ise silinecek kayıt yok sayılır: kayıt doluysa (başkası arada açtıysa) 409, değilse akış değişmez.
export async function sil(
  db: Db, kullanici: Kullanici, koleksiyon: string, kimlik: string, beklenen: number | null,
): Promise<{ surum: number }> {
  const ret = izReddi(koleksiyon, 'sil', false);
  if (ret !== null) throw yetkiYok(ILETILER[ret]);
  // 229 a: silme yöneticinindir (kullanıcı ve ayar kayıtları dahil); 260 a: belge, bayrak ve şablon onay işlemiyle de silinir.
  const onaylaSiler = onaylaSilinirMi(koleksiyon) && islemVarMi(kullanici, 'kalite-merkezi.onayla');
  if (!onaylaSiler && !(await kisiBayrakliMi(db, kullanici.id))) throw yetkiYok(ILETILER.silmeYonetici);
  await sorgular.yazmaKilidi(db);
  const onceki = await sorgular.kayitGovdesi(db, koleksiyon, kimlik);
  if (onayliFormReddi(koleksiyon, onceki, null)) throw cakisma(ILETILER.onayliForm);
  if (kapanmisKayitMi(koleksiyon, onceki)) throw cakisma(koleksiyon === LOT_KOLEKSIYONU ? ILETILER.kararliLot : ILETILER.kapanmisKayit);
  if (await kapaliDofEkiMi(db, koleksiyon, onceki)) throw cakisma(ILETILER.dofEkiKapali);
  if (koleksiyon === UYGUNSUZLUK_KOLEKSIYONU) {
    if (onceki !== null && await sorgular.ncrBagliMi(db, kimlik)) throw cakisma(ILETILER.ncrBagliSilinmez);
    await iadeKarariniDenetle(db, kimlik);
    await hataliNcrDenetle(db, kimlik, onceki, null);
  }
  if (beklenen === null) {
    if (await sorgular.doluMu(db, koleksiyon, kimlik)) throw eskiSurum();
    return { surum: await sorgular.sonSurum(db) };
  }
  const surum = await surumluGuncelle({
    guncelle: () => sorgular.sil(db, koleksiyon, kimlik, kullanici.id, beklenen),
    varMi: () => sorgular.satirVarMi(db, koleksiyon, kimlik),
  });
  await iziYaz(db, kullanici, koleksiyon, kimlik, onceki, null);
  await dofGorevleri(db, kullanici, koleksiyon, kimlik, onceki, null);
  return { surum };
}

// Kapanışla aynı kilit: dosya kaldırılırken DÖF kapanmaz.
async function dosyaDegisirMi(db: Db, kimlik: string): Promise<void> {
  await sorgular.yazmaKilidi(db);
  if ((await sorgular.dosyaninDofleri(db, kimlik)).some(kapanmisDenetimDofuMu)) throw cakisma(ILETILER.dofEkiKapali);
}

// Uygulamanın dosya kimliği tek dosyaya bağlıdır: aynı kimlikle yeniden yükleme eski bağı kaldırır.
export async function dosyaBagi(
  db: Db, kullanici: Kullanici, kimlik: string, ozet: string, ad: string, denetimEki: DenetimEki,
): Promise<KmDosyaCevabi> {
  await dosyaDegisirMi(db, kimlik);
  const kaldirilan = await dosyaTutamak.bagKaldir(db, kimlik, null);
  const bag = await dosyaTutamak.dosyaBagla(db, kullanici, { ozet, kayit: kimlik, ad, belgeTuru: null }, KM_DOSYA_SINIRI);
  denetimEki([...kaldirilan.map((d) => denetimSatiri('kaldir', d)), denetimSatiri('bagla', bag)]);
  return { kimlik, ozet: bag.ozet, boyut: bag.boyut, tur: bag.tur };
}

export async function dosyaOku(db: Db, kimlik: string): Promise<IkiliCevap> {
  const [bag] = await dosyaTutamak.bagliDosyalar(db, kimlik);
  const akis = bag === undefined ? null : await dosyaTutamak.dosyaAkisi(db, kimlik, bag.ozet);
  if (akis === null) throw bulunamadi(ILETILER.dosyaYok);
  return akis;
}

export async function dosyaSil(db: Db, kimlik: string, denetimEki: DenetimEki): Promise<{ tamam: true }> {
  await dosyaDegisirMi(db, kimlik);
  const kaldirilan = await dosyaTutamak.bagKaldir(db, kimlik, null);
  if (kaldirilan.length === 0) throw bulunamadi(ILETILER.dosyaYok);
  denetimEki(kaldirilan.map((d) => denetimSatiri('kaldir', d)));
  return { tamam: true };
}

// İlk parça (FAI) kararı Kalite Merkezi'nden çıkar (229 a): emrin karar bekleyen sayımı onayda sağlama, retde redde geçer; stok
// aynı işlemde üretim emirlerinin kalite olayıyla partinin karar bekleyen bakiyesini serbest ya da red yapar. Kalite yetkisini
// ve emrin kapsamını çağıran denetler (Arkon numune kararı).
// 744 a: karar adımındır; isEmriId verilince yalnız o adımın karar bekleyeni kapanır ve karar o adıma yazılır. Verilmezse (iş emirsiz
// emir) emrin bütün bekleyeni kapanır, karar hiçbir adıma sayılmaz. Başka emrin iş emri reddedilir.
export async function ilkParcaKarari(
  db: Db, kisiId: number, uretimEmriId: number, karar: KaliteKarari, isEmriId: number | null = null, gerekce: string | null = null, gorulenOlcumId?: number | null,
): Promise<KmIlkParcaCevabi> {
  const adim = isEmriId === null ? null : await isEmriOzeti(db, isEmriId);
  if (isEmriId !== null && adim?.uretimEmriId !== uretimEmriId) throw dogrulama(ILETILER.ilkParcaAdimi, 'isEmriId');
  if (karar === 'ret' && gerekce === null) throw dogrulama(RET_GEREKCESI, 'gerekce');
  // Numune, emirden önce kilitlenir: numuneye ölçü yazan işlem de önce numuneyi, sonra emri kilitler.
  const numuneler = await ilkParcaNumuneleriniKilitle(db, uretimEmriId, adim?.opNo ?? null);
  // 4901: ölçü ve kapılar emir kilidinden sonra okunur. Bekleyen yoksa (karar az önce verildi) ölçü sorulmaz ve dönem başlamaz.
  const bekleyen = await kararBekleyenAdimlariKilitle(db, uretimEmriId, isEmriId);
  if (bekleyen.length === 0) {
    // Bekleyen parçayı listede görüp karar veren kişiden önce başkası bitirdi; ikinci karar yazılmaz.
    if (gorulenOlcumId !== undefined) throw cakisma(IS_BITTI);
    const { adet } = await kararliSayimiSonuclandir(db, kisiId, uretimEmriId, karar, isEmriId);
    await sorgular.ilkParcaKarariYaz(db, { uretimEmriId, karar, adet, kisiId, isEmriId, gerekce, olcu: null });
    await ilkParcaNumuneleriniKapat(db, { numuneler, karar, gerekce, kisiId });
    return { adet };
  }
  const kapilar = await adimKapilari(db, bekleyen.map((a) => ({ uretimEmriId, isEmriId: a.isEmriId })));
  if (kapilar.some((k) => k.periyodikRet && !k.ilkParca)) throw cakisma(PERIYODIK_BEKLIYOR);
  const malzemeNo = (await uretimEmriOzeti(db, uretimEmriId))?.malzemeNo ?? null;
  const olcu = ilkParcaOlculeriBirlesik(await ilkParcaOlculeri(db, bekleyen.map((a) => ({ uretimEmriId, isEmriId: a.isEmriId, opNo: a.opNo, malzemeNo }))));
  // Ret de geri alınamaz: iki karar da yalnız görülen ölçülerle yazılır.
  if (goruntuEskiMi(gorulenOlcumId, olcu.sonOlcumId)) throw cakisma(OLCUMLER_DEGISTI);
  if (karar === 'onay') await onayaIzin(db, olcu, gerekce);
  // Periyodik ret, parçaların iyi olmadığını söyler: ilk parça onayı onu geçersiz kılmaz, sayımı periyodik karar kapatır.
  const bekler = karar === 'onay' && kapilar.some((k) => k.periyodikRet);
  const { adet, uyari } = bekler ? { adet: 0, uyari: PERIYODIK_SONRA } : await kararliSayimiSonuclandir(db, kisiId, uretimEmriId, karar, isEmriId);
  await sorgular.ilkParcaKarariYaz(db, {
    uretimEmriId, karar, adet, kisiId, isEmriId, gerekce,
    olcu: { durum: olcu.durum, eksik: olcu.beklenen - olcu.girilen, sinirDisi: olcu.sinirDisi, sonOlcumId: await emrinSonOlcumu(db, uretimEmriId) },
  });
  // Sınır dışı ölçüyle verilen onay numunede sapmadır; numune kararının kuralı da böyledir.
  await ilkParcaNumuneleriniKapat(db, { numuneler, karar: karar === 'onay' && olcu.sinirDisi > 0 ? 'sapma' : karar, gerekce, kisiId });
  return { adet, ...(uyari === undefined ? {} : { uyari }) };
}

// 1034, 1038 a: hatalı parçanın kalite kararı ve uygunsuzluk kaydı aynı işlemde. Karar üretim emrine döner (kalite adımı kapanır,
// rework planlamayı bekler, hurda ve red kolu kapatır); NCR onay yoluyla yazılır (MRB kararı onay alanıdır, 195 a). NCR hatalı parçanın
// emrine karantinasız bağlanır (1074 a-netleştirme).
// 4877: ncrAcik: Geç kipinde imzalar arkadan toplanır; hurdanın kaydı da son imzaya dek açık kalır.
export async function hataliKarari(db: Db, kullanici: Kullanici, kayitId: number, g: KmHataliKararYazisi, ncrAcik = false): Promise<Omit<KmHataliKararCevabi, 'ncrNo'> & { ncrNo: string }> {
  const sonuc = await hataliKarariVer(db, kullanici, kayitId, { karar: g.karar, not: g.not ?? null, ncrKimlik: g.ncrKimlik, adet: g.adet, beklenenAdet: g.beklenenAdet });
  if (!islemVarMi(kullanici, 'kalite-merkezi.yaz')) throw yetkiYok();
  const no = await hataliNcrYaz(db, kullanici, sonuc.kayit, { karar: g.karar, ciddiyet: g.ciddiyet, not: g.not ?? null, ncrNo: g.ncrNo ?? null, ncrKimlik: g.ncrKimlik, acikKalsin: ncrAcik });
  // 4694: karar kaydı kilitli tutar; formdaki inceleme aynı işlemde yazılır, sırası tutmazsa karar ve NCR de geri alınır.
  if (g.inceleme !== undefined) await hataliIncelemeEkle(db, kullanici.id, kayitId, g.inceleme);
  return { ...sonuc, ncrNo: no, kurul: null };
}

// Hatalı parça kararının uygunsuzluk kaydı; yetkiyi çağıran arar (kurul son imzada kararı yazan adına yazar).
export async function hataliNcrYaz(
  db: Db, yazan: Kullanici, kayit: HataliKaydiOzeti,
  g: { karar: HataliKarari; ciddiyet: string; not: string | null; ncrNo: string | null; ncrKimlik: string; acikKalsin: boolean },
): Promise<string> {
  const no = g.ncrNo ?? await yeniNcrNo(db);
  const govde = hataliNcrGovdesi(kayit, { karar: g.karar, ncrNo: no, ciddiyet: g.ciddiyet, not: g.not }, yazan.ad, tesisGunu(Date.now()));
  await kayitYaz(db, yazan, UYGUNSUZLUK_KOLEKSIYONU, g.ncrKimlik, g.acikKalsin ? { ...govde, durum: 'Açık' } : govde, null, true, null, [], kayit.uretimEmri.id);
  return no;
}
// Geç kipinde açık bırakılan hurda kaydını kurulun onayı kapatır; o arada silinmiş, kapanmış ya da MRB kararı değişmiş kayda dokunulmaz.
export async function hurdaNcrsiniKapat(db: Db, yazan: Kullanici, kimlik: string): Promise<void> {
  await sorgular.yazmaKilidi(db);
  const ncr = (await sorgular.kayitlar(db, UYGUNSUZLUK_KOLEKSIYONU, [kimlik]))[0];
  if (ncr === undefined || kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, ncr.govde) || ncr.govde.mrb !== HATALI_MRB.hurda) return;
  await kayitYaz(db, yazan, UYGUNSUZLUK_KOLEKSIYONU, kimlik, { ...ncr.govde, durum: UYGUNSUZLUK_KAPALI }, ncr.surum, true, null, [], null, false);
}

export async function hataliIncelemeEkle(db: Db, kisiId: number, kayitId: number, g: KmHataliIncelemeYazisi): Promise<void> {
  const engel = hataliIncelemeEngeli(g);
  if (engel !== null) throw dogrulama(engel, 'inceleme');
  // Kayıt çağıranın kilidi altındadır.
  const kaynak = await incelemeKaynagi(db, (await hataliKaydi(db, kayitId))!);
  if (!(await sorgular.hataliIncelemeYaz(db, { ...g, kaynak, kisiId }))) throw cakisma('Bu inceleme az önce başka bir ekrandan kaydedildi; formu yenileyin.');
}

// 4694: hatalı parçanın incelemesi karardan önce, istenildiği kadar kaydedilir; stok, emir ve NCR değişmez.
export async function hataliIncele(db: Db, kisiId: number, kayitId: number, g: KmHataliIncelemeYazisi): Promise<KmHataliIncelemeCevabi> {
  await hataliIncelemeyeKilitle(db, kayitId);
  await hataliIncelemeEkle(db, kisiId, kayitId, g);
  return hataliIncelemeOku(db, kayitId);
}

// 4877: kısmi kararla ayrılan kayıt, geldiği kaydın incelemesini ayrılma anına dek gösterir: o ana dek yazılan bütün parti içindir, sonrası kalan
// parçanındır ve ayrılanın formunu değiştirmez. Ayrılma anı kararıdır; karar imza beklediyse kurula gittiği andır.
export async function incelemeKaynaklari(db: Db, kayitlar: readonly HataliKaydiOzeti[]): Promise<sorgular.IncelemeKaynagi[]> {
  const kurula = await ilkKurulZamanlari(db, kayitlar.filter((k) => k.bolunenKayitId != null).map((k) => k.id));
  return kayitlar.map((k) => ({ kayitId: k.id, ust: k.bolunenKayitId == null ? null : { kayitId: k.bolunenKayitId, kadar: kurula.get(k.id) ?? k.kararZamani } }));
}
const incelemeKaynagi = async (db: Db, k: HataliKaydiOzeti): Promise<sorgular.IncelemeKaynagi> => (await incelemeKaynaklari(db, [k]))[0]!;

export async function hataliIncelemeOku(db: Db, kayitId: number): Promise<KmHataliIncelemeCevabi> {
  const { kayit, malzemeNo, benzer } = await hataliIncelemeKaydi(db, kayitId);
  const incelemeler = await sorgular.hataliIncelemeleri(db, await incelemeKaynagi(db, kayit));
  const adlar = await kisiAdlari(db, [...new Set(incelemeler.map((x) => x.kisiId))]);
  const ncr = kayit.ncrKimlik === null ? null : await sorgular.kayitGovdesi(db, UYGUNSUZLUK_KOLEKSIYONU, kayit.ncrKimlik);
  return {
    kayit, benzer, saglam: await hataliSaglamLotu(db, kayitId),
    hazirOlculer: malzemeNo === null ? [] : hazirOlculer(
      (await malzemeOlculeri(db, [malzemeNo])).get(malzemeNo) ?? [], await sorgular.parcaninOlculecekleri(db, malzemeNo, HAZIR_OLCU_SINIRI)),
    incelemeler: incelemeler.map(({ kisiId, olcumler, ...x }) => ({ ...x, olcumler: olcumler as KmFormOlcumu[], kisiAd: adlar.get(kisiId) ?? null })),
    ncrNo: typeof ncr?.no === 'string' ? ncr.no : null, kurulKipleri: await kurulKipleri(db),
    oneriler: await hataliKaydininOnerileri(db, kayitId), reworkSecenekleri: kayit.karar === null ? await reworkSecenekleri(db) : null,
  };
}

async function kurulKipleri(db: Db): Promise<KmHataliIncelemeCevabi['kurulKipleri']> {
  const kip = (karar: HataliKarari) => sistemAyariOku(db, KURUL_AYARLARI[karar]) as Promise<KurulKipi>;
  return { rework: await kip('rework'), kabul: await kip('kabul'), sartli_kabul: await kip('sartli_kabul'), hurda: await kip('hurda'), red: await kip('red') };
}

// Kapanış maddeleri (1074 a): Üretim Emirleri'nin kapanış çözücüleri; var olmayan emir haritada yoktur, tek emirde null (madde 'bilinmiyor').
// Yetki denetlemez; okuyan Üretim Emirleri'nin ucudur.
export async function kapanisOlcumDurumu(db: Db, uretimEmriId: number): Promise<KapanisMaddeBilgisi | null> {
  return (await kapanisOlcumDurumlari(db, [uretimEmriId])).get(uretimEmriId) ?? null;
}

export async function kapanisNcrDurumu(db: Db, uretimEmriId: number): Promise<KapanisMaddeBilgisi | null> {
  return (await kapanisNcrDurumlari(db, [uretimEmriId])).get(uretimEmriId) ?? null;
}

export async function kapanisOlcumDurumlari(db: Db, uretimEmriIdleri: readonly number[]): Promise<Map<number, KapanisMaddeBilgisi>> {
  const nolar = await emirNolari(db, uretimEmriIdleri);
  const idler = [...nolar.keys()];
  if (idler.length === 0) return new Map();
  const sayaclar = new Map((await sorgular.emirOlcumSayaclari(db, idler)).map((r) => [r.uretimEmriId, r]));
  // Numunesi ve ölçümü olmayan emirde parçanın numune planına bakılır; emrin parçası emrin sahibinden okunur.
  const parcalar = new Map([...(await uretimEmriOzetleri(db, idler.filter((i) => !sayaclar.has(i))))].map(([id, e]) => [id, e.malzemeNo]));
  const planli = await sorgular.numunePlaniOlanParcalar(db, [...new Set([...parcalar.values()].filter((m) => m !== null))]);
  const bos = { numune: 0, kararsiz: 0, ret: 0, olcum: 0, uygunsuzOlcum: 0 };
  return new Map(idler.map((id) => {
    const m = parcalar.get(id) ?? null;
    return [id, olcumKapanisMaddesi(sayaclar.get(id) ?? bos, m !== null && planli.has(m))];
  }));
}

export async function kapanisNcrDurumlari(db: Db, uretimEmriIdleri: readonly number[]): Promise<Map<number, KapanisMaddeBilgisi>> {
  const nolar = await emirNolari(db, uretimEmriIdleri);
  if (nolar.size === 0) return new Map();
  const idNodan = new Map([...nolar].map(([id, no]) => [no.trim(), id]));
  const emirBasina = new Map([...nolar.keys()].map((id) => [id, { ncrler: [] as { no: string; durum: string }[], bagsizAcikEski: 0 }]));
  const idOf = (no: string | null): number | null => (no === null ? null : (idNodan.get(no) ?? null));
  const ncrler = await sorgular.emreBagliNcrler(db, [...nolar.keys()], [...idNodan.keys()], { kaynak: HATALI_NCR_KAYNAGI, onek: HATALI_NCR_TANIM_ONEKI });
  for (const n of ncrler) {
    const bagli = new Set([n.kaynakEmirId, idOf(n.emirNo)].filter((i) => i !== null));
    for (const id of bagli) emirBasina.get(id)?.ncrler.push({ no: n.no, durum: n.durum });
    const eski = idOf(n.eskiEmirNo);
    if (eski !== null && !bagli.has(eski) && ncrAcikMi(n.durum)) emirBasina.get(eski)!.bagsizAcikEski += 1;
  }
  const sonuc = new Map<number, KapanisMaddeBilgisi>();
  for (const [id, e] of emirBasina) {
    const m = ncrKapanisMaddesi(e.ncrler, e.bagsizAcikEski);
    if (m !== null) sonuc.set(id, m);
  }
  return sonuc;
}

export async function hataliBekleyenListesi(db: Db): Promise<KmHataliBekleyenCevabi> {
  return { kayitlar: await incelemeIsaretli(db, await hataliKayitlari(db, { acik: true, emirId: null })) };
}

// 4694: kararı verilmiş hatalı parçalar, yeniden eskiye (en çok 500).
export async function hataliKararliListesi(db: Db): Promise<KmHataliBekleyenCevabi> {
  return { kayitlar: await incelemeIsaretli(db, await hataliKayitlari(db, { acik: false, emirId: null, kararli: true })) };
}

async function incelemeIsaretli(db: Db, kayitlar: readonly HataliKaydiOzeti[]): Promise<KmHataliBekleyenCevabi['kayitlar']> {
  const incelenen = await sorgular.incelenenHatalilar(db, await incelemeKaynaklari(db, kayitlar));
  return kayitlar.map((k, i) => ({ ...k, inceleniyor: incelenen[i] === true }));
}

// ---- Giriş kontrolü (1246; 1251 a, 1252, 1253 a) ---------------------------------------------------------------------------------
// Kartı GKK isteyen satın alma ve "diğer" lotu ile her müşteri iadesi (4892) karantinaya karar bekliyor girer. Liste: GKK'sı verilmemiş lotlar ve hatalı miktarı kalite kararını
// bekleyenler. Emre bağlı lotun GKK'sı terminalde verilecek (1251 a, D5); o gelene kadar bu listede durur.
export async function girisBekleyenListesi(db: Db, kisiId: number): Promise<KmGirisBekleyenCevabi> {
  const idler = [...new Set([...(await girisKontroluSatirlari(db, null)).map((s) => s.malKabulSatirId), ...(await sorgular.kararBekleyenGirisler(db))])];
  return {
    kayitlar: (await girisKayitlari(db, idler, true)).filter((k) => k.durum !== 'kapandi'),
    fason: await fasonGkkBekleyenleri(db), kaynakta: await kaynaktaMuayeneBekleyenleri(db), muayeneler: await acikMuayeneListesi(db, kisiId),
  };
}

// 3117: Yapılan listesi kapanan GKK'lardır; hatalısı kararını bekleyen Bekleyenler'de kalır.
export async function girisKayitlariListesi(db: Db, a: { baslangic: string; bitis: string }): Promise<KmGirisKayitlariCevabi> {
  const idler = await sorgular.gkkVerilenGirisler(db, { ...a, sinir: KM_GIRIS_KAYIT_SINIRI });
  const kayitlar = await girisKayitlari(db, idler, true);
  const sira = new Map(idler.map((id, i) => [id, i]));
  return {
    kayitlar: kayitlar.filter((k) => k.durum === 'kapandi').sort((x, y) => (sira.get(x.malKabulSatirId) ?? 0) - (sira.get(y.malKabulSatirId) ?? 0)),
    fason: await fasonGkkYapilanlar(db, { ...a, sinir: KM_GIRIS_KAYIT_SINIRI }),
    sinirda: idler.length >= KM_GIRIS_KAYIT_SINIRI,
  };
}

// 3117: GKK formu tek satırı açar; kapanmış satır da okunur (salt okunur görünüm).
export async function girisKaydiOku(db: Db, id: number): Promise<KmGirisCevabi> {
  return girisCevabi(db, id);
}

export async function girisCevabi(db: Db, id: number): Promise<KmGirisCevabi> {
  const kayit = await girisKaydi(db, id, true);
  return { kayit, ayrinti: await girisAyrintisi(db, kayit) };
}

// 3118: malzeme kartının ve lotun GKK'da görünen ayrıntısı; kayıtlı kontrol listesi şemadan geçmezse (elle bozulmuş) yok sayılır.
async function girisAyrintisi(db: Db, k: KmGirisKaydi): Promise<KmGirisAyrintisi> {
  const no = k.malzemeId;
  const satinAlma = await malzemeSatinAlmaAyrintilari(db, [no]);
  const ozet = await malzemeOzetleri(db, [no]);
  const maliyet = await malzemeMaliyetBilgileri(db, [no]);
  const resim = await malzemeResimAnahtarlari(db, [no]);
  const olculer = await malzemeOlculeri(db, [no]);
  const parti = await partiKimlikleri(db, [k.partiId]);
  const kararlar = await sorgular.girisKararlari(db, [k.malKabulSatirId]);
  const sa = satinAlma.get(no);
  const oz = ozet.get(no);
  const r = resim.get(no);
  const p = parti.get(k.partiId);
  const islemler = ((await malzemeOperasyonlari(db, no)) ?? []).map((o) => `OP${String(o.no)} ${o.ad ?? o.kod}`);
  const [yil, ay] = tesisGunu(Date.now()).split('-').map(Number);
  const bicim = gkkNoBicimi(await sistemAyariOku(db, 'kalite-merkezi.gkk-no'), { yil: yil ?? 0, ay: ay ?? 0, tur: GKK_NO_TURU[k.gkkTuru] });
  const kayitli = kmGkkKontrolu.safeParse(kararlar.find((x) => x.asama === 'gkk')?.kontrol ?? null);
  const [s] = await girisKontroluSatirlari(db, [k.malKabulSatirId]);
  const ham = s?.siparisSatirId == null ? undefined : (await gkkTalepBilgileri(db, [s.siparisSatirId])).get(s.siparisSatirId);
  const talep = ham === undefined ? null : (await gkkTalepleri(db, [ham])).get(ham.siparisSatirId) ?? null;
  // 4590: siparişin kart kopyası varsa tedarikçinin taahhüt ettiği değerler ondandır (1105 a); yoksa kartın bugünkü hâli.
  const f = ham?.kartKopyasi ?? sa;
  const kart = gkkKartFoyu({
    kod: oz?.kod ?? null, ad: oz?.ad ?? null, tur: KART_TURU_ADI[oz?.tur ?? ''] ?? oz?.tur ?? null, cinsi: oz?.kategoriAdi ?? maliyet.get(no)?.aile ?? null, birim: oz?.birim ?? null,
    kalite: f?.kaliteAdi ?? null, form: f?.formAdi ?? null, olcu: f?.olcu ?? null, olculer: olculer.get(no) ?? [], durum: f?.durum ?? null, yuzey: f?.yuzey ?? null,
    islem: f?.islem ?? null, standartlar: f?.standartlar ?? [], tolerans: f?.tolerans ?? null, sertifikalar: f?.sertifikalar ?? [], mensei: f?.mensei ?? null,
    gtip: f?.gtip ?? null, ureticiUrunKodu: f?.ureticiUrunKodu ?? null, resimNo: r?.resimNo ?? null, revizyon: r?.revizyon ?? null, aciklamalar: f?.aciklamalar ?? [], not: f?.not ?? null,
  });
  return {
    talep, kart, kartSiparistenSonraDegisti: ham?.kartSurumu != null && sa !== undefined && sa.surum !== ham.kartSurumu,
    kartTuru: KART_TURU_ADI[oz?.tur ?? ''] ?? oz?.tur ?? null, kartTuruKodu: oz?.tur ?? null, gkkNoBicimi: bicim, cinsi: oz?.kategoriAdi ?? maliyet.get(no)?.aile ?? null,
    kalite: sa?.kaliteAdi ?? null, form: sa?.formAdi ?? null, durum: sa?.durum ?? null, yuzey: sa?.yuzey ?? null,
    standartlar: sa?.standartlar ?? [], tolerans: sa?.tolerans ?? null, istenenSertifikalar: sa?.sertifikalar ?? [], mensei: sa?.mensei ?? null,
    olculer: olculer.get(no) ?? [], resimNo: r?.resimNo ?? null, revizyon: r?.revizyon ?? null, islemler,
    dokumNo: p?.dokumNo ?? null, tedarikciPartiNo: p?.tedarikciPartiNo ?? null, sertifikaNo: p?.sertifikaNo ?? null,
    kontrol: kayitli.success ? kayitli.data : null,
    kunye: await parcaKunyesi(db, { malzemeId: no, kartTuru: oz?.tur ?? null, uretimEmriId: ham?.uretimEmriId ?? null, irsaliyeTarihi: s?.irsaliyeTarihi ?? null }),
    sonSinirlar: k.durum === 'gkk_bekliyor' ? await sonSinirlar(db, no, sa) : null,
  };
}
// Sınır aynı kartın aynı kalite ve standardındandır: kalitesi değişmiş kartta eskisinin sınırı yeni malzemeyi uygun gösterebilir.
const dogrulamaKarti = (id: number, k: { kaliteAdi: string | null; standartlar: readonly string[] } | undefined) =>
  ({ id, kalite: k?.kaliteAdi ?? null, standart: k?.standartlar.join(', ') || null });
async function sonSinirlar(db: Db, malzemeId: number, kart: Parameters<typeof dogrulamaKarti>[1]): Promise<KmGirisAyrintisi['sonSinirlar']> {
  const son = await sorgular.sonKabulEdilenDogrulama(db, dogrulamaKarti(malzemeId, kart));
  const d = kmGkkKontrolu.safeParse(son?.kontrol ?? null).data?.dogrulama;
  if (son === null || d === undefined || d === null) return null;
  const sinir = (x: typeof d.sertlik) => (x === null ? null : { birim: x.birim, alt: x.alt, ust: x.ust });
  return { gkkNo: son.gkkNo, kimya: (d.kimya?.elementler ?? []).map((e) => ({ ad: e.ad, alt: e.alt, ust: e.ust })), sertlik: sinir(d.sertlik), iletkenlik: sinir(d.iletkenlik) };
}
const KART_TURU_ADI: Record<string, string> = { hammadde: 'Hammadde', yarimamul: 'Yarı mamul', mamul: 'Mamul', sarf: 'Sarf', demirbas: 'Demirbaş', hizmet: 'Hizmet' };

// 4590: satın almanın talep satırı GKK'nın göreceği metne çevrilir (kişi, proje ve emir sahibinden). Fiyat ve tedarikçi tercihi gelmez.
async function gkkTalepleri(db: Db, satirlar: readonly GkkTalepBilgisi[]): Promise<Map<number, KmGkkTalepBilgisi>> {
  if (satirlar.length === 0) return new Map();
  const kisiler = await kisiAdlari(db, satirlar.flatMap((t) => (t.talepEdenKisiId === null ? [] : [t.talepEdenKisiId])));
  const projeler = await projeKodAdlari(db, satirlar.flatMap((t) => (t.projeId === null ? [] : [t.projeId])));
  const emirler = await emirNolari(db, satirlar.flatMap((t) => (t.uretimEmriId === null ? [] : [t.uretimEmriId])));
  return new Map(satirlar.map((t) => {
    const proje = t.projeId === null ? null : projeler.get(t.projeId)?.kod ?? null;
    const emir = t.uretimEmriId === null ? null : emirler.get(t.uretimEmriId) ?? null;
    return [t.siparisSatirId, {
      talepId: t.talepId, talepNo: t.talepNo, baslik: t.baslik, talepEden: t.talepEdenKisiId === null ? null : kisiler.get(t.talepEdenKisiId) ?? null,
      birim: t.birim, oncelik: t.oncelik, ihtiyacTarihi: t.ihtiyacTarihi, projeEmir: [proje, emir].filter((x) => x !== null).join(' · ') || null, talepNotu: t.talepNotu,
      kalemAd: t.kalemAd, kalemOzellik: t.kalemOzellik, kalemKategori: t.kalemKategori, kalemAciklama: t.kalemAciklama, talepMiktari: t.talepMiktari, talepBirimi: t.talepBirimi,
      kabulSiniri: t.kabulSiniri, siparisNo: t.siparisNo, siparisTarihi: t.siparisTarihi, beklenenTeslim: t.beklenenTeslim, siparisMiktari: t.siparisMiktari,
      parcaRevizyonu: t.parcaRevizyonu, siparisNotu: t.siparisNotu,
    }];
  }));
}

// 4892: kalitecinin gördüğü iade bilgisi; asıl lotun depoda kalanı yalnız gösterilir, karar ona dokunmaz.
async function girisIadeBilgileri(db: Db, satirIdler: readonly number[]): Promise<Map<number, NonNullable<KmGirisKaydi['iadeBilgisi']>>> {
  if (satirIdler.length === 0) return new Map();
  const iadeler = await iadeSatirlari(db, satirIdler);
  const baglar = await sorgular.iadeBaglari(db, satirIdler);
  const ncrler = new Map((await sorgular.kayitlar(db, UYGUNSUZLUK_KOLEKSIYONU, baglar.map((b) => b.ncrKimlik))).map((k) => [k.kimlik, ncrNo(k.kimlik, k.govde)]));
  return new Map([...iadeler].map(([id, i]) => {
    const bag = baglar.find((b) => b.malKabulSatirId === id);
    return [id, {
      musteriAdi: i.musteriAdi, neden: i.neden, aciklama: i.aciklama, sevkZamani: i.sevk?.zaman ?? null, irsaliyeNo: i.sevk?.irsaliyeNo ?? null, siparisNo: i.sevk?.siparisNo ?? null,
      emirNo: i.sevk?.emirNo ?? null, asilLot: i.sevk?.partiEtiketi ?? null, asilLotEldeki: i.asilLotEldeki, ncrNo: bag === undefined ? null : ncrler.get(bag.ncrKimlik) ?? null,
    }];
  }));
}

// `liste`: işin künyesi (iş emri, parça, proje, müşteri) yalnız listede ve GKK formunda okunur; durum soran çağrılar bu sorguları ödemez.
async function girisKayitlari(db: Db, idler: readonly number[], liste = false): Promise<KmGirisKaydi[]> {
  if (idler.length === 0) return [];
  const satirlar = await girisKontroluSatirlari(db, idler);
  const kararlar = await sorgular.girisKararlari(db, satirlar.map((s) => s.malKabulSatirId));
  const malzemeler = await malzemeOzetleri(db, satirlar.map((s) => s.malzemeId));
  const siparisler = new Map((await siparisSatirlari(db, satirlar.flatMap((s) => (s.siparisSatirId === null ? [] : [s.siparisSatirId])))).map((r) => [r.id, r]));
  const kisiler = await kisiAdlari(db, kararlar.map((k) => k.kisiId));
  const siparisIdleri = satirlar.flatMap((s) => (s.siparisSatirId === null ? [] : [s.siparisSatirId]));
  const hamTalepler = [...(await gkkTalepBilgileri(db, siparisIdleri)).values()];
  const talepler = await gkkTalepleri(db, hamTalepler);
  const kunyeler = liste ? await isKunyeleri(db, hamTalepler.map((x) => ({ anahtar: x.siparisSatirId, uretimEmriId: x.uretimEmriId, projeId: x.projeId }))) : null;
  const kartlar = await malzemeSatinAlmaAyrintilari(db, satirlar.map((s) => s.malzemeId));
  const iadeIdler = satirlar.flatMap((s) => (s.malKabulTuru === 'iade' ? [s.malKabulSatirId] : []));
  const iadeler = await girisIadeBilgileri(db, iadeIdler);
  const iadeKararlari = await sorgular.iadeKararlari(db, iadeIdler);
  const kararVerenler = await kisiAdlari(db, iadeKararlari.map((k) => k.kisiId));
  const kararsizlar = satirlar.map((s) => s.malKabulSatirId).filter((x) => !kararlar.some((k) => k.malKabulSatirId === x && k.asama === 'karar'));
  const beklentiler = await iadeBeklentileri(db, kararsizlar);
  const yenidenGirenler = await yenidenGirisMetinleri(db, satirlar.map((s) => s.malKabulSatirId).filter((x) => !kararlar.some((k) => k.malKabulSatirId === x && k.asama === 'gkk')));
  return satirlar.map((s) => {
    const gkk = kararlar.find((k) => k.malKabulSatirId === s.malKabulSatirId && k.asama === 'gkk') ?? null;
    const tekKarar = kararlar.find((k) => k.malKabulSatirId === s.malKabulSatirId && k.asama === 'karar') ?? null;
    const adetli = iadeKararlari.filter((k) => k.malKabulSatirId === s.malKabulSatirId);
    const { durum, iadeDurumu, adetliKarar } = girisSonucu(s.malKabulTuru === 'iade', gkk, tekKarar, adetli);
    const son = adetli.at(-1);
    const karar = tekKarar ?? (adetliKarar === null ? null : { karar: adetliKarar.ozet.karar, ncrNo: adetliKarar.son.ncrNo, kisiId: adetliKarar.son.kisiId, zaman: adetliKarar.son.zaman, aciklama: adetliKarar.ozet.not, yenisiBeklenir: null });
    const m = malzemeler.get(s.malzemeId);
    const sp = s.siparisSatirId === null ? undefined : siparisler.get(s.siparisSatirId);
    const t = s.siparisSatirId === null ? undefined : talepler.get(s.siparisSatirId);
    const kunye = (s.siparisSatirId === null ? undefined : kunyeler?.get(s.siparisSatirId)) ?? BOS_KUNYE;
    const iade = iadeler.get(s.malKabulSatirId);
    return {
      malKabulSatirId: s.malKabulSatirId, gkkNo: gkk?.gkkNo ?? null, gkkTuru: gkkTuru(m?.tur ?? null), malKabulNo: s.malKabulNo, iade: s.malKabulTuru === 'iade', iadeBilgisi: iadeler.get(s.malKabulSatirId) ?? null, zaman: s.zaman, malzemeId: s.malzemeId, malzemeKod: m?.kod ?? null, malzemeAd: m?.ad ?? null,
      birim: m?.birim ?? null, partiId: s.partiId, partiEtiketi: s.partiEtiketi, sertifikaVar: s.sertifikaVar, yenidenGiris: yenidenGirenler.get(s.malKabulSatirId) ?? null, tedarikciAdi: sp?.tedarikciAdi ?? null,
      siparisNo: sp?.siparisNo ?? null, miktar: s.miktar, durum,
      iadeKarari: iadeDurumu === null ? null : {
        bekleyen: iadeDurumu.bekleyen, yenidenIslenen: iadeDurumu.yenidenIslenen, ozet: iadeKararMetni(adetli, m?.birim ?? null) || null,
        satirlar: adetli.map((x) => ({
          id: x.id, asama: x.asama, karar: x.karar, miktar: x.miktar, saglam: x.saglam, hatali: x.hatali, irsaliyeNo: x.irsaliyeNo, not: x.not, kisiAd: kararVerenler.get(x.kisiId) ?? null, zaman: x.zaman,
        })),
      },
      kabulMiktar: gkk?.kabulMiktar ?? null, hataliMiktar: gkk?.hataliMiktar ?? null,
      gkkKisiAd: gkk === null ? null : (kisiler.get(gkk.kisiId) ?? null), gkkZaman: gkk?.zaman ?? null,
      karar: karar?.karar ?? null, ncrNo: karar?.ncrNo ?? son?.ncrNo ?? null,
      kararKisiAd: karar === null ? null : (kisiler.get(karar.kisiId) ?? kararVerenler.get(karar.kisiId) ?? null), kararZaman: karar?.zaman ?? null,
      not: karar?.aciklama ?? gkk?.aciklama ?? null,
      iadeLotu: beklentiler.get(s.malKabulSatirId) ?? null, yenisiBeklenir: karar?.yenisiBeklenir ?? null,
      talepNo: t?.talepNo ?? null, talepEden: t?.talepEden ?? null, projeEmir: t?.projeEmir ?? null,
      kartTuru: KART_TURU_ADI[m?.tur ?? ''] ?? m?.tur ?? null, istenenSertifikalar: kartlar.get(s.malzemeId)?.sertifikalar ?? [],
      ...(liste ? {
        irsaliyeNo: s.irsaliyeNo, olcu: kartlar.get(s.malzemeId)?.olcu ?? null, parcaNo: gelenParcaNo({ tur: m?.tur ?? null, kod: m?.kod ?? null }, kunye),
        emirNo: iade?.emirNo ?? kunye.emirNo, projeKodu: kunye.projeKodu, musteriAdi: iade?.musteriAdi ?? kunye.musteriAdi,
      } : {}),
      sablonKodu: kmGkkKontrolu.safeParse(gkk?.kontrol ?? null).data?.sablon.kod ?? null,
    };
  });
}

// 4046: mal kabul satırının giriş kontrolü durumu; kontrole girmeyen (karantinaya karar bekliyor yazılmamış) satır haritada yoktur.
// Yetki denetlemez: çağıran modül kendi ucunda denetler.
export async function girisDurumlari(db: Db, malKabulSatirIdleri: readonly number[]): Promise<Map<number, GirisDurumu>> {
  const benzersiz = [...new Set(malKabulSatirIdleri)];
  if (benzersiz.length === 0) return new Map();
  return new Map((await girisKayitlari(db, benzersiz)).map((k) => [k.malKabulSatirId, k.durum]));
}

// 3148: mal kabul satırının GKK özeti (3120 malzeme etiketi, 3124). GKK'sı olmayan satır haritada yoktur; kararı henüz verilmemiş ya da
// hatalısız GKK'da karar null. Not, ekrandaki gibi kararın notu, yoksa GKK'nın. Yetki denetlemez: çağıran modül kendi ucunda denetler.
export interface GirisOzeti {
  gkkNo: string | null; gkkZaman: string; kabulMiktar: string | null; hataliMiktar: string | null; karar: KmGirisKarari | null; ncrNo: string | null; not: string | null;
}
export async function girisOzetleri(db: Db, malKabulSatirIdleri: readonly number[]): Promise<Map<number, GirisOzeti>> {
  const benzersiz = [...new Set(malKabulSatirIdleri)];
  if (benzersiz.length === 0) return new Map();
  const kararlar = await sorgular.girisKararlari(db, benzersiz);
  const adetliler = await sorgular.iadeKararlari(db, benzersiz);
  return new Map(kararlar.filter((g) => g.asama === 'gkk').map((g) => {
    const karar = kararlar.find((k) => k.malKabulSatirId === g.malKabulSatirId && k.asama === 'karar') ?? null;
    const adetli = adetliler.filter((k) => k.malKabulSatirId === g.malKabulSatirId);
    const iade = adetli.length > 0 && iadeKarariDurumu(g.hataliMiktar, adetli).bitti ? iadeKararOzeti(adetli) : null;
    if (adetli.length > 0) {
      return [g.malKabulSatirId, {
        gkkNo: g.gkkNo, gkkZaman: g.zaman, kabulMiktar: g.kabulMiktar, hataliMiktar: iade?.miktar ?? g.hataliMiktar, karar: iade?.karar ?? null, ncrNo: adetli.at(-1)?.ncrNo ?? null, not: iade?.not ?? null,
      }];
    }
    return [g.malKabulSatirId, {
      gkkNo: g.gkkNo, gkkZaman: g.zaman, kabulMiktar: g.kabulMiktar, hataliMiktar: g.hataliMiktar,
      karar: karar?.karar ?? null, ncrNo: karar?.ncrNo ?? null, not: karar?.aciklama ?? g.aciklama ?? null,
    }];
  }));
}

export async function girisKaydi(db: Db, id: number, kunyeli = false): Promise<KmGirisKaydi> {
  const [k] = await girisKayitlari(db, [id], kunyeli);
  if (k === undefined) throw bulunamadi('Giriş kontrolü bekleyen mal kabul satırı bulunamadı.');
  return k;
}

// ---- Müşteri iadesinin uygunsuzluğu (4892) -------------------------------------------------------------------------------------------
// Stoğu yalnız giriş kararı değiştirir: bağlı iadenin kararı bitmeden kayıt kapanmaz ve silinmez. Düzeltilen belgenin satırı beklemez.
async function iadeKarariniDenetle(db: Db, ncrKimlik: string): Promise<void> {
  const satirlar = await sorgular.ncrninIadeSatirlari(db, ncrKimlik);
  if (satirlar.length > 0 && [...(await girisDurumlari(db, satirlar)).values()].some((d) => d !== 'kapandi')) throw cakisma(ILETILER.iadeKarariBekliyor);
}
// Karantinadaki iadeyi depocu elle hurdaya ayıramaz, kaliteci uygunsuzluk sayfasından çeviremez; ikisi de kararı boşa düşürürdü.
export async function iadeKarariBekleyenPartiler(db: Db, partiIdler: readonly number[]): Promise<ReadonlySet<number>> {
  const satirlar = await partilerinIadeSatirlari(db, partiIdler);
  const durumlar = await girisDurumlari(db, [...satirlar.keys()]);
  return new Set([...satirlar].flatMap(([satir, parti]) => ((durumlar.get(satir) ?? 'kapandi') === 'kapandi' ? [] : [parti])));
}
// Uygunsuzluğu sistem yazar (iadenin kabulü, düzeltmesi, kararı): metni sunucu kurar, kabul eden depocunun kalite yetkisi aranmaz.
export const sistemNcrYaz = (db: Db, kullanici: Kullanici, k: { kimlik: string; govde: Govde; surum: number | null }): Promise<KmOnaylaCevabi> =>
  kayitYaz(db, kullanici, UYGUNSUZLUK_KOLEKSIYONU, k.kimlik, k.govde, k.surum, k.surum !== null, null, [], null, false);
// Satırın açık uygunsuzluğu; bağı olmayan ya da kaydı artık durmayan satırda null (karar kendi kaydını açar).
export async function iadeninAcikNcrsi(db: Db, malKabulSatirId: number): Promise<{ kimlik: string; govde: Govde; surum: number } | null> {
  const adaylar = [...(await sorgular.iadeBaglari(db, [malKabulSatirId])).map((b) => b.ncrKimlik), ...(await sorgular.iadeKararlari(db, [malKabulSatirId])).map((k) => k.ncrKimlik)];
  if (adaylar.length === 0) return null;
  await sorgular.yazmaKilidi(db);
  return (await sorgular.kayitlar(db, UYGUNSUZLUK_KOLEKSIYONU, adaylar)).find((k) => !kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, k.govde)) ?? null;
}

// Kart 2406: lotu kapatan aşama tedarikçi karnesine lot olayı iter (1259 c); kararla aynı işlemdedir, biri yazılmazsa öteki de geri
// alınır. Firması olmayan sipariş satırının (ya da siparişsiz kabulün) olayı yoktur.
async function girisKarnesiniYaz(db: Db, id: number, siparisSatirId: number | null): Promise<void> {
  if (siparisSatirId === null) return;
  const [sp] = await siparisSatirlari(db, [siparisSatirId]);
  if (sp === undefined || sp.firmaId === null) return;
  const kararlar = await sorgular.girisKararlari(db, [id]);
  const lot = girisKarneKarari(kararlar.find((k) => k.asama === 'gkk') ?? null, kararlar.find((k) => k.asama === 'karar') ?? null);
  if (lot === null) return;
  await karneOlayiYaz(db, { kaynak: 'kalite-merkezi', anahtar: GIRIS_KARNE_ANAHTARI(id), firmaId: sp.firmaId, zaman: lot.zaman, tur: 'lot', karar: lot.karar });
}

// 5579: karne lot olaylarının gelen ve hatalı adedi; yalnız adetle sayılan malzemede (kilo ve metrede parça oranı anlamsızdır). Anahtarı
// tanınmayan ya da giriş kontrolü bulunmayan lot haritada yoktur. Yetki denetlemez: çağıran modül kendi ucunda denetler.
export async function girisLotAdetleri(db: Db, anahtarlar: readonly string[]): Promise<Map<string, { gelen: number; hatali: number }>> {
  const idler = [...new Set(anahtarlar.flatMap((a) => girisKarneSatiri(a) ?? []))];
  if (idler.length === 0) return new Map();
  const malzemeNo = new Map((await girisKontroluSatirlari(db, idler)).map((s) => [s.malKabulSatirId, s.malzemeId]));
  const malzemeler = await malzemeOzetleri(db, [...new Set(malzemeNo.values())]);
  return new Map((await sorgular.girisKararlari(db, idler)).flatMap((g) => {
    const birim = malzemeler.get(malzemeNo.get(g.malKabulSatirId) ?? -1)?.birim ?? null;
    if (g.asama !== 'gkk' || birim === null || !adetBirimiMi(birim)) return [];
    const hatali = Number(g.hataliMiktar ?? '0');
    return [[GIRIS_KARNE_ANAHTARI(g.malKabulSatirId), { gelen: Number(g.kabulMiktar ?? '0') + hatali, hatali }] as const];
  }));
}

export const girisAciklamasi = (k: KmGirisKaydi, ek: string, not: string | null): string => `${ek}: ${k.malKabulNo}${not === null ? '' : `. ${not}`}`;

// 1252: GKK kabul ve hatalı verir; ikisi de karar bekleyeni kapatır. Kabul serbest olur ve mal kabul alanına geçer, hatalı karantinada
// red kalır ve kalite kararını bekler. Kararın ikinci kez verilmesi çakışmadır. 3118: GKK numarayı (kalite-merkezi.gkk-no) ve kontrol
// listesini aynı satırda alır; hatalının kararı verildiyse (Kısmi kabul, Şartlı kabul, Ret) aynı işlemde yazılır, biri olmazsa hiçbiri olmaz.
export async function girisGkk(db: Db, kullanici: Kullanici, id: number, g: KmGirisGkkIstegi): Promise<KmGirisCevabi> {
  const belge = await gkkBelgesi(db, id);
  await sorgular.girisKilidi(db, id);
  if ((await sorgular.girisKararlari(db, [id])).some((k) => k.asama === 'gkk')) throw cakisma('Bu lotun giriş kontrolü verilmiş.');
  const [s] = await girisKontroluSatirlari(db, [id]);
  if (s === undefined) throw bulunamadi('Giriş kontrolü bekleyen mal kabul satırı bulunamadı.');
  const engel = girisGkkEngeli(s.bekleyen, g.kabul, g.hatali);
  if (engel) throw dogrulama(engel, 'kabul');
  const k = await girisKaydi(db, id);
  if (g.kontrol !== null) {
    const kontrolEngeli = gkkKontrolEngeli(g.kontrol);
    if (kontrolEngeli) throw dogrulama(kontrolEngeli, 'kontrol');
    // 3118 v3: kayıt şablonun şimdiki haliyle yazılır; açıkken şablonu değişen form yeniden açılır, "*" alan sunucuda da istenir.
    const kod = g.kontrol.sablon.kod;
    const sablon = gkkSablonlari(await sorgular.sablonKayitlari(db)).find((x) => x.kod === kod);
    if (sablon === undefined) throw cakisma('GKK formu bulunamadı; formu yeniden açın.');
    const denetim = gkkSablonDenetle(sablon, g.kontrol);
    if (denetim?.tur === 'degisti') throw cakisma(`${kod} formu değişti; GKK'yı yeniden açın.`);
    if (denetim?.tur === 'eksik') throw dogrulama(denetim.metin, 'kontrol');
  }
  if (g.karar !== null && k.iade === true) throw cakisma(ILETILER.iadeAdetliKarar);
  if (g.karar !== null && Number(g.hatali) <= 0) throw dogrulama('Hatalı miktar yokken kalite kararı verilmez.', 'karar');
  const aciklama = girisAciklamasi(k, GIRIS_KONTROLU, g.not);
  if (Number(g.kabul) > 0) await girisKontroluUygula(db, kullanici.id, { malKabulSatirId: id, partiId: s.partiId, kaynak: 'karar_bekliyor', miktar: g.kabul, sonuc: 'serbest', aciklama });
  if (Number(g.hatali) > 0) await girisKontroluUygula(db, kullanici.id, { malKabulSatirId: id, partiId: s.partiId, kaynak: 'karar_bekliyor', miktar: g.hatali, sonuc: 'red', aciklama });
  const gkkNo = await numaraAl(db, 'kalite-merkezi.gkk-no', { alanlar: { TUR: GKK_NO_TURU[k.gkkTuru] }, varMi: (n) => sorgular.gkkNoVarMi(db, n) });
  await sorgular.girisKarariYaz(db, {
    malKabulSatirId: id, asama: 'gkk', kabulMiktar: g.kabul, hataliMiktar: g.hatali, karar: null, ncrKimlik: null, ncrNo: null, aciklama: g.not, kisiId: kullanici.id,
    gkkNo, kontrol: g.kontrol?.dogrulama ? { ...g.kontrol, dogrulama: { ...g.kontrol.dogrulama, kart: dogrulamaKarti(k.malzemeId, (await malzemeSatinAlmaAyrintilari(db, [k.malzemeId])).get(k.malzemeId)) } } : g.kontrol,
  });
  // 4686: aynı işlemde kararı da verilen lotun hatalı haberi gitmez, karar haberi gider; belgenin bitişi iki yolda da burada duyurulur.
  const cevap = g.karar !== null ? await girisKarari(db, kullanici, id, g.karar) : null;
  if (belge !== null) await gkkYapildiBildir(db, kullanici, belge, await girisKayitlari(db, belge.satirIdler), id);
  if (cevap !== null) return cevap;
  await girisKarnesiniYaz(db, id, s.siparisSatirId);
  return girisCevabi(db, id);
}

// 1252, 1253 a: hatalının kalite kararı NCR açar (üretimdeki hatalı parça gibi). Kabul serbest, şartlı kabul şartlı olarak mal kabul
// alanına geçer; red tedarikçiye iade çıkışı yazar. NCR ve stok aynı işlemdedir.
export async function girisKarari(db: Db, kullanici: Kullanici, id: number, g: KmGirisKararIstegi): Promise<KmGirisCevabi> {
  const belge = await gkkBelgesi(db, id);
  await sorgular.girisKilidi(db, id);
  const kararlar = await sorgular.girisKararlari(db, [id]);
  const gkk = kararlar.find((k) => k.asama === 'gkk');
  if (gkk === undefined) throw cakisma('Önce giriş kontrolü (kabul ve hatalı miktar) verilir.');
  if (kararlar.some((k) => k.asama === 'karar')) throw cakisma('Bu lotun kalite kararı verilmiş.');
  if (gkk.hataliMiktar === null || Number(gkk.hataliMiktar) <= 0) throw cakisma('Bu lotta hatalı miktar yok; kalite kararı gerekmez.');
  if (g.karar === 'sartli_kabul' && g.not === null) throw dogrulama('Şartlı kabulde şart yazılır.', 'not');
  const k = await girisKaydi(db, id);
  if (k.iade === true) throw cakisma(ILETILER.iadeAdetliKarar);
  const no = g.ncrNo ?? await yeniNcrNo(db);
  const ncr = girisNcrGovdesi(
    { malKabulNo: k.malKabulNo, iade: false, malzemeKod: k.malzemeKod, malzemeAd: k.malzemeAd, partiEtiketi: k.partiEtiketi, tedarikciAdi: k.tedarikciAdi, siparisNo: k.siparisNo, hataliMiktar: gkk.hataliMiktar, gkkNot: gkk.aciklama },
    { karar: g.karar, ncrNo: no, ciddiyet: g.ciddiyet, not: g.not }, kullanici.ad, tesisGunu(Date.now()),
  );
  await onayla(db, kullanici, UYGUNSUZLUK_KOLEKSIYONU, g.ncrKimlik, ncr, null, null, [], null);
  const aciklama = girisAciklamasi(k, `Kalite kararı ${no}`, g.not);
  const sonuc = g.karar === 'kabul' ? 'serbest' : g.karar === 'sartli_kabul' ? 'sartli' : 'iade';
  await girisKontroluUygula(db, kullanici.id, { malKabulSatirId: id, partiId: k.partiId, kaynak: 'red', miktar: gkk.hataliMiktar, sonuc, aciklama });
  // Mal kabuldeki sırayla kilitlenir: önce stok bakiyesi, sonra sipariş.
  const iade = g.karar === 'red' ? await iadeHazirla(db, kullanici, { malKabulSatirId: id, hatali: gkk.hataliMiktar, yenisiBeklenir: g.yenisiBeklenir ?? null }) : null;
  await sorgular.girisKarariYaz(db, {
    malKabulSatirId: id, asama: 'karar', kabulMiktar: null, hataliMiktar: null, karar: g.karar, ncrKimlik: g.ncrKimlik, ncrNo: no, aciklama: g.not, kisiId: kullanici.id,
    yenisiBeklenir: iade?.secim ?? null,
  });
  await iade?.yaz?.();
  await girisKarnesiniYaz(db, id, (await girisKontroluSatirlari(db, [id]))[0]?.siparisSatirId ?? null);
  if (belge !== null) await gkkKarariBildir(db, kullanici, belge, await girisKaydi(db, id));
  return girisCevabi(db, id);
}

// Ctrl K kayıt kaynakları (1238): NCR `kalite-merkezi.oku` ile, karar bekleyen hatalı parça karar yetkisiyle (`kalite-merkezi.onayla`,
// bekleyenler ucuyla aynı). Yetkiyi çekirdek kaynağı çağırmadan denetler (paylasilan/kayit-aramasi.ts).
export const kayitAramaKaynaklari: readonly KayitAramaKaynagi<Db>[] = [
  { tur: 'ncr', yetki: ['kalite-merkezi.oku'], ara: async (db, istek) => (await sorgular.ncrAra(db, istek)).map(ncrAramaSonucu) },
  {
    tur: 'hatali',
    yetki: ['kalite-merkezi.onayla'],
    ara: async (db, istek) => hataliAramaSonuclari(await hataliKayitlari(db, { acik: true, emirId: null }), istek.q, istek.sinir),
  },
];

export async function ilkParcaBekleyenListesi(db: Db): Promise<KmIlkParcaBekleyenCevabi> {
  // 4471 D3 (Risk U1): Uyarır'la son adımı biten emrin bekleyeni de listede kalır; karar bitmiş emirde verilir.
  const emirler = [...await acikEmirler(db), ...await kararBekleyenBitmisEmirler(db)];
  const satirlar = ilkParcaBekleyenleri(emirler, await adimKararSayaclari(db, emirler.map((e) => e.id)));
  // 3755: emrin "Rev"i ve kalitedeki etkin resimlerin revizyonu; yalnız listede çıkan emirler için okunur.
  const revler = await emirlerinParcaRevizyonlari(db, [...new Set(satirlar.map((x) => x.uretimEmriId))]);
  const malzemesi = new Map(emirler.map((e) => [e.id, e.malzemeNo ?? null]));
  const resimRevleri = new Map<number, (string | null)[]>();
  for (const no of new Set(satirlar.flatMap((x) => { const n = malzemesi.get(x.uretimEmriId); return n == null ? [] : [n]; }))) {
    const resimler = (await sorgular.parcaResimleri(db, no)).filter((r) => r.tur === 'resim');
    const kodlar = await gosterilenRevizyonlar(db, resimler);
    resimRevleri.set(no, resimler.map((r) => kodlar.get(r.id) ?? null));
  }
  const olculer = await ilkParcaOlculeri(db, satirlar.map((x) => ({ uretimEmriId: x.uretimEmriId, isEmriId: x.isEmriId, opNo: x.opNo, malzemeNo: malzemesi.get(x.uretimEmriId) ?? null })));
  const kapilar = await adimKapilari(db, satirlar);
  const kip = await olcusuzOnayKipi(db);
  const olcenAdlari = await kisiAdlari(db, [...new Set(olculer.flatMap((o) => o.olcenler))]);
  return {
    emirler: satirlar.map((x, i) => {
      const { olcenler, ...olcu } = olculer[i]!;
      const rev = revler.get(x.uretimEmriId) ?? null;
      const no = malzemesi.get(x.uretimEmriId) ?? null;
      return {
        ...x, parcaRevizyonu: rev?.kod ?? null, parcaCizimBelgeId: rev?.belgeId ?? null,
        resimUyarisi: no === null ? null : kaliteResmiUyarisi(rev?.kod ?? null, resimRevleri.get(no) ?? [], ayniParcaRevizyonuMu),
        olcu: { ...olcu, gerekceGerekli: gerekceGerekliMi(olcu, kip), olcen: olcenler.map((id) => olcenAdlari.get(id)).filter(Boolean).join(', ') || null },
        bekledigi: kapilar[i]!.periyodikRet && !kapilar[i]!.ilkParca ? 'periyodik' as const : 'ilk_parca' as const,
      };
    }),
  };
}

export async function kayitGecmisi(db: Db, kullanici: Kullanici, koleksiyon: string, kimlik: string): Promise<KmGecmisCevabi> {
  if (yoneticiyeOkunurMu(koleksiyon) && !(await kisiBayrakliMi(db, kullanici.id))) throw yetkiYok(ILETILER.yalnizYoneticiOkur);
  const satirlar = await sorgular.kayitGecmisi(db, koleksiyon, kimlik, KM_GECMIS_SINIRI);
  const adlar = await kisiAdlari(db, satirlar.flatMap((s) => (s.degistirenId === null ? [s.yazanId] : [s.yazanId, s.degistirenId])));
  return {
    surumler: satirlar.map((s) => ({
      surum: s.surum, yazan: adlar.get(s.yazanId) ?? null, yazildi: s.yazildi,
      degistiren: s.degistirenId === null ? null : (adlar.get(s.degistirenId) ?? null), degisti: s.degisti, govde: s.govde,
    })),
  };
}

// 744 a: Arkon'un kapısı adımın son kararını okur; kararsız adım haritada yoktur.
export async function adimIlkParcaKararlari(
  db: Db, isEmriIdler: readonly number[],
): Promise<Map<number, { karar: KaliteKarari; zaman: string; kisiId: number | null }>> {
  if (isEmriIdler.length === 0) return new Map();
  return new Map((await sorgular.adimIlkParcaSonKararlari(db, [...new Set(isEmriIdler)])).map(({ isEmriId, ...k }) => [isEmriId, k]));
}

export async function ilkParcaKararlari(
  db: Db, uretimEmriIdler: readonly number[],
): Promise<Map<number, { karar: KaliteKarari; zaman: string; kisiId: number | null }>> {
  if (uretimEmriIdler.length === 0) return new Map();
  return new Map((await sorgular.ilkParcaSonKararlari(db, [...new Set(uretimEmriIdler)])).map(({ uretimEmriId, ...k }) => [uretimEmriId, k]));
}

// Serbest bırakılacak konum seçimi (önceki konum bilinmediğinde): karantina, hurda, fason ve yolda dışındaki aktif konumlar.
export async function karantinaHedefKonumlari(db: Db): Promise<{ id: number; kod: string; ad: string | null }[]> {
  return (await karantinaDisiKonumlar(db)).map((k) => ({ id: k.id, kod: k.kod, ad: k.ad }));
}

// T4 (155 a): başka modülün bulgusundan DÖF açar; aynı kaynak anahtarı ikinci kez gelirse var olan DÖF döner (yeni false). Kayıt
// genel yazmanın bütün kurallarından geçer (sürüm, geçmiş, kilit); numara Sistem Ayarları'ndaki kalıptan, dolu numara atlanır.
// Çağıranın işleminde yazar; açan kişi kayıtta yazan olur. Yetkiyi çağıranın ucu denetler.
export async function dofAc(
  db: Db, kullanici: Kullanici, istek: DofAcIstegi,
): Promise<{ kimlik: string; no: string; durum: DofDurumu['durum']; yeni: boolean }> {
  const ret = dofIstegiReddi(istek);
  if (ret !== null) throw dogrulama(ILETILER[ret]);
  const kimlik = dofKimligi(istek.kaynak, istek.kaynakAnahtari);
  await sorgular.yazmaKilidi(db);
  const onceki = await sorgular.kayitGovdesi(db, DOF_KOLEKSIYONU, kimlik);
  if (onceki !== null) {
    // Kimlik özettir ve genel yazma onu elle de açabilir: kaynağı tutmayan kayıt bu bulgunun DÖF'ü sayılmaz.
    if (onceki.kaynak !== istek.kaynak || onceki.kaynakAnahtari !== istek.kaynakAnahtari) throw cakisma(ILETILER.dofBaskaKaynak);
    const d = dofDurumu(kimlik, onceki);
    return { kimlik, no: d.no, durum: d.durum, yeni: false };
  }
  const no = await numaraAl(db, 'kalite-merkezi.dof-no', { varMi: (n) => sorgular.noVarMi(db, DOF_KOLEKSIYONU, n) });
  const govde = dofGovdesi(istek, no, tesisGunu(Date.now()));
  await kayitYaz(db, kullanici, DOF_KOLEKSIYONU, kimlik, govde, null, false, null, [], null, false);
  if (istek.sorumlu !== undefined) await dofVerildiBildir(db, kullanici.id, { kimlik, no, baslik: String(govde.baslik), termin: istek.termin ?? '', sorumluId: istek.sorumlu.id });
  return { kimlik, no, durum: 'Açık', yeni: true };
}

// 2131-2 a: numune kararı Kalite Merkezi ucunun ve Arkon'un tek yoludur. Ret aynı işlemde NCR açar (numara Sistem Ayarları'ndan); NCR
// numunenin emrine kaynak bağıyla bağlanır, emir kapanışının NCR maddesi onu bekler. Karar tektir (ikinci karar 409), NCR de numune başına
// tektir. Yetkiyi çağıran korur.
export async function numuneKarariVer(
  db: Db, kullanici: Kullanici, numuneId: number, karar: KmNumuneKarari, not: string | null, gorulenOlcumId?: number | null,
): Promise<{ numune: KmNumune; ncr: { kimlik: string; no: string } | null }> {
  const numune = await numuneKarari(db, kullanici.id, numuneId, karar, not, gorulenOlcumId);
  if (karar !== 'ret') return { numune, ncr: null };
  const kimlik = numuneNcrKimligi(numune.id);
  await sorgular.yazmaKilidi(db);
  const onceki = await sorgular.kayitGovdesi(db, UYGUNSUZLUK_KOLEKSIYONU, kimlik);
  if (onceki !== null) return { numune, ncr: { kimlik, no: ncrNo(kimlik, onceki) } };
  const emir = await uretimEmriOzeti(db, numune.uretimEmriId);
  const parca = emir?.malzemeNo == null ? undefined : (await malzemeOzetleri(db, [emir.malzemeNo])).get(emir.malzemeNo);
  const uygunsuz = new Set([...balonOlcumleri(numune.olcumler).values()].filter((o) => !o.uygun).map((o) => o.balonId));
  const balonNolari = (await sorgular.etkinBalonlar(db, [...uygunsuz])).map((b) => b.no).sort((a, b) => a - b);
  const no = await yeniNcrNo(db);
  const govde = numuneNcrGovdesi({
    numuneId: numune.id, opNo: numune.opNo, kritik: numune.kritik, neden: numune.neden, parcaSayisi: numune.parcaSayisi, not,
    emir: emir === null ? null : { emirNo: emir.emirNo, parcaNo: parca?.kod ?? '', parcaAd: parca?.ad ?? '' }, uygunsuzBalonlar: balonNolari,
  }, no, kullanici.ad, tesisGunu(Date.now()));
  await kayitYaz(db, kullanici, UYGUNSUZLUK_KOLEKSIYONU, kimlik, govde, null, false, null, [], numune.uretimEmriId, false);
  return { numune, ncr: { kimlik, no } };
}

// 4877: ayrılmış parçanın reddi; kalite hareketleri kaydın karantina defterine yazılır ki kapanan kayıt aynı parçayı serbest bırakabilsin.
export const ayrilanNcrAc = (
  db: Db, kullanici: Kullanici, g: Omit<AyrilanNcrGirdisi, 'emir'> & { kimlik: string; uretimEmriId: number; hareketIdler: readonly number[] },
): Promise<{ kimlik: string; no: string }> => stoktanNcrAc(db, kullanici, g, (emir, no, sorumlu, gun) => ayrilanNcrGovdesi({ ...g, emir }, no, sorumlu, gun));
async function stoktanNcrAc(
  db: Db, kullanici: Kullanici, g: { kimlik: string; uretimEmriId: number; hareketIdler: readonly number[] },
  govdesi: (emir: AyrilanNcrGirdisi['emir'], no: string, sorumlu: string, gun: string) => Govde,
): Promise<{ kimlik: string; no: string }> {
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  const parca = emir?.malzemeNo == null ? undefined : (await malzemeOzetleri(db, [emir.malzemeNo])).get(emir.malzemeNo);
  const no = await yeniNcrNo(db);
  const govde = govdesi(emir === null ? null : { emirNo: emir.emirNo, parcaNo: parca?.kod ?? '', parcaAd: parca?.ad ?? '' }, no, kullanici.ad, tesisGunu(Date.now()));
  await kayitYaz(db, kullanici, UYGUNSUZLUK_KOLEKSIYONU, g.kimlik, govde, null, false, null, [], g.uretimEmriId, false);
  for (const id of g.hareketIdler) await deftereYaz(db, g.kimlik, id, kullanici.id);
  return { kimlik: g.kimlik, no };
}

// 5526: firmadaki muayenenin reti: parça firmada kırmızı olur, karar satırı başına bir uygunsuzluk açılır. Kararın geri alınması kararsız
// uygunsuzluğu kapatır, parçayı ret öncesi hâline döndürür.
export async function firmadaMuayeneReti(db: Db, kullanici: Kullanici, g: FirmadaRetIslemi): Promise<void> {
  if (g.islem === 'kilitle') { await sorgular.yazmaKilidi(db); return; }
  const kimlik = muayeneNcrKimligi(g.muayeneIsEmriId, g.kararNo);
  if (g.islem === 'ret') {
    const neden = (await hurdaNedenleriniListele(db, { yalnizAktif: true })).find((n) => n.kod === g.hurdaNedeniKodu);
    if (neden === undefined) throw dogrulama('Ret nedeni bulunamadı.', 'hurdaNedeniKodu');
    const fason = await isEmriOzeti(db, g.fasonIsEmriId);
    const firmaId = fason?.kaynak?.tur === 'fason' ? fason.kaynak.id : null;
    const firma = firmaId === null ? null : (await firmaAdlari(db, [firmaId])).get(firmaId) ?? null;
    const hareketIdler = await firmadakiniRedYap(db, kullanici.id, { isEmriId: g.fasonIsEmriId, adet: g.adet, aciklama: `Kaynağında muayenede ret · emir ${fason?.emirNo ?? ''} · OP ${String(g.opNo)}` });
    await stoktanNcrAc(db, kullanici, { kimlik, uretimEmriId: g.uretimEmriId, hareketIdler },
      (emir, no, sorumlu, gun) => muayeneNcrGovdesi({ opNo: g.opNo, adet: g.adet, neden: neden.ad, not: g.aciklama, firma, emir }, no, sorumlu, gun));
    return;
  }
  const govde = await sorgular.kayitGovdesi(db, UYGUNSUZLUK_KOLEKSIYONU, kimlik);
  if (govde === null) return;
  if (kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, govde) || metinAlani(govde.mrb) !== 'Karar bekliyor') throw cakisma(ILETILER.muayeneRetiKararli);
  const mrbGerekce = muayeneGeriAlmaGerekcesi(g.neden);
  const fasonIsEmriId = await muayeneninFasonAdimi(db, g.muayeneIsEmriId);
  const { birakilan, kalan } = fasonIsEmriId === null ? { birakilan: [], kalan: 0n }
    : await firmadakiRediBirak(db, kullanici.id, { isEmriId: fasonIsEmriId, hareketIdler: await sorgular.karantinaHareketleri(db, kimlik), yalnizLotsuz: false, aciklama: mrbGerekce.slice(0, 200) });
  if (kalan > 0n) throw cakisma(ILETILER.muayeneRetiFirmadaYok);
  // Deftere yazılmazsa bırakılan parça aynı lottaki başka uygunsuzluğunki sayılır.
  for (const b of birakilan) await deftereYaz(db, kimlik, b.hareketId, kullanici.id);
  // Bu kayıt açık olduğu için bekleyen, kararı verilmiş başka ret de şimdi serbest kalır; adedini kişinin yazması gereken parça muayene ekranından sorulamaz.
  const { partiler } = await karantinaPartileri(db, kimlik);
  if (partiler.some((p) => p.onerilen !== undefined || p.sayimdaBulunan !== null)) throw cakisma(ILETILER.muayeneRetiSorulur);
  await kayitYaz(db, kullanici, UYGUNSUZLUK_KOLEKSIYONU, kimlik, { ...govde, durum: 'Kapalı', mrb: 'Olduğu gibi kullan', mrbGerekce },
    await sorgular.kayitSurumu(db, UYGUNSUZLUK_KOLEKSIYONU, kimlik), true, null, partiler.map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })), null, false);
}
// Firmadaki muayenede ret edilmiş parçanın kapanışta serbest kalan miktarı muayeneye yazılır. Lotsuz parçayı lotla bırakan yol görmez: firmadaki bütünü
// bırakılır, içeri girmiş olanı uyarı olur.
async function muayeneRetleriniYansit(db: Db, kisiId: number, kimlik: string, govde: Govde, birakilan: ReturnType<typeof birakmaDagilimi>): Promise<{ uyari: string | null; hareketler: number[] }> {
  const hareketler: number[] = [];
  const l = new Map<string, { konumId: number; miktar: bigint }[]>();
  for (const { pay, miktar } of birakilan) { const k = pay.sahip ?? kimlik; l.set(k, [...(l.get(k) ?? []), { konumId: pay.konumId, miktar }]); }
  const kendi = muayeneNcrKarari(kimlik);
  const fason = kendi === null ? null : await muayeneninFasonAdimi(db, kendi.muayeneIsEmriId, kendi.kararNo);
  let kalan = 0n;
  if (fason !== null && (serbestBirakanMrb(govde) !== null || yenidenIsleMi(govde))) {
    const lotsuz = await firmadakiRediBirak(db, kisiId, {
      isEmriId: fason, hareketIdler: await sorgular.karantinaHareketleri(db, kimlik), yalnizLotsuz: true, aciklama: `Uygunsuzluk ${ncrNo(kimlik, govde)} MRB kararı: ${metinAlani(govde.mrb) ?? ''}`.slice(0, 200),
    });
    for (const b of lotsuz.birakilan) { await birakmayiBildir(db, kimlik, b.hareketId, kisiId); hareketler.push(b.hareketId); }
    if (lotsuz.birakilan.length > 0) l.set(kimlik, [...(l.get(kimlik) ?? []), ...lotsuz.birakilan]);
    kalan = lotsuz.kalan;
  }
  for (const [k, satirlar] of l) {
    const karar = muayeneNcrKarari(k);
    const fasonIsEmriId = karar === null ? null : await muayeneninFasonAdimi(db, karar.muayeneIsEmriId);
    if (karar === null || fasonIsEmriId === null) continue;
    // Lotta başka uygunsuzluğun payı da bu kapanışla bırakılır; parça kendi uygunsuzluğunun kararıyla serbest kalır.
    const sahibi = k === kimlik ? govde : await sorgular.kayitGovdesi(db, UYGUNSUZLUK_KOLEKSIYONU, k) ?? govde;
    await muayeneRetiSerbest(db, kisiId, { ...karar, ...await serbestKalanAdet(db, fasonIsEmriId, satirlar), yenidenIslendi: yenidenIsleMi(sahibi) });
  }
  return { uyari: kalan > 0n ? ILETILER.lotsuzRetIceride : null, hareketler };
}

// Kaynak anahtarı başına DÖF'ün durumu; DÖF'ü açılmamış ya da silinmiş anahtar haritada yoktur. Yetki denetlemez.
export async function dofDurumlari(db: Db, kaynak: DofKaynagi, anahtarlar: readonly string[]): Promise<Map<string, DofDurumu>> {
  const kimlikler = new Map(anahtarlar.map((a) => [dofKimligi(kaynak, a), a]));
  const satirlar = await sorgular.doluKayitlar(db, DOF_KOLEKSIYONU, [...kimlikler.keys()]);
  return new Map(satirlar.flatMap((s) => {
    const anahtar = kimlikler.get(s.kimlik);
    if (anahtar === undefined || s.govde.kaynak !== kaynak || s.govde.kaynakAnahtari !== anahtar) return [];
    return [[anahtar, dofDurumu(s.kimlik, s.govde)] as const];
  }));
}

// 3478: kademeli uyarı kaynakları (kalite-merkezi.dof, kalite-merkezi.hatali-parca); yetki denetlemez.
export async function acikDofler(db: Db): Promise<AcikDof[]> {
  return acikDofTerminleri(await sorgular.koleksiyonKayitlari(db, DOF_KOLEKSIYONU));
}
export async function kararBekleyenNcrler(db: Db): Promise<{ kimlik: string; no: string; tarih: string }[]> {
  return kararBekleyenUygunsuzluklar(await sorgular.koleksiyonKayitlari(db, UYGUNSUZLUK_KOLEKSIYONU));
}
export async function tarihsizAcikKayitlar(db: Db): Promise<ReturnType<typeof tarihsizAyikla>> {
  return tarihsizAyikla(await sorgular.koleksiyonKayitlari(db, DOF_KOLEKSIYONU), await sorgular.koleksiyonKayitlari(db, UYGUNSUZLUK_KOLEKSIYONU));
}

// 4367 D5: adımın geçerli AQL kuralı: opun kuralı (Kalite Merkezi numune planı), yoksa emrin müşterisinin kuralı (Ayarlar'daki
// müşteri AQL listesi). Müşteri emrin sipariş satırındandır; satırı verilmeyen emirde (ya da satırsız bölünmüş kolda üst emrinkinden)
// okunur. `isEmriId` verilen adımın kuralı iş emrinin operasyonundan bulunur (emir eski OP numarasını korur). Liste boşsa emir ve sipariş okunmaz. Kuralı olmayan adım haritada yoktur (genel ayar çağıranın). Yetki denetlemez.
// 5682: bunların önünde emre özel plan vardır; `taban` o plan olmasa geçecek kuraldır (`lotunAqlAyari`).
export type AqlKaynagi = 'emir' | 'op' | 'musteri';
export interface EtkinAqlKurali { ayar: GecerliAqlAyari; kaynak: AqlKaynagi }
export async function etkinAqlKurallari(
  db: Db, adimlar: readonly { anahtar: string; malzemeNo: number; opNo: number; isEmriId?: number | undefined; uretimEmriId?: number | null | undefined; siparisSatiriId?: number | null | undefined }[],
): Promise<Map<string, EtkinAqlKurali>> {
  const sonuc = new Map<string, EtkinAqlKurali>();
  if (adimlar.length === 0) return sonuc;
  const isEmriKurallari = await isEmriAqlKurallari(db, adimlar.flatMap((a) => (a.isEmriId === undefined ? [] : [{ ...a, isEmriId: a.isEmriId }])));
  const kurallar = await aqlKurallari(db, adimlar.flatMap((a) => (a.isEmriId === undefined ? [a.malzemeNo] : [])));
  const kalan = adimlar.filter((a) => {
    const adimin = a.isEmriId === undefined ? undefined : isEmriKurallari.get(a.isEmriId);
    const ayar = a.isEmriId === undefined ? kurallar.get(a.malzemeNo)?.get(a.opNo) : adimin?.parca;
    if (adimin?.emir !== undefined) sonuc.set(a.anahtar, { ayar: { ...adimin.emir, taban: ayar ?? null }, kaynak: 'emir' });
    else if (ayar !== undefined) sonuc.set(a.anahtar, { ayar, kaynak: 'op' });
    return ayar === undefined && (a.siparisSatiriId != null || a.uretimEmriId != null);
  });
  if (kalan.length === 0) return sonuc;
  const musteriler = musteriAqlAyarlari(await sorgular.kayitGovdesi(db, 'settings', 'genel'));
  if (musteriler.size === 0) return sonuc;
  const emirler = await uretimEmriOzetleri(db, [...new Set(kalan.flatMap((a) => (a.siparisSatiriId == null && a.uretimEmriId != null ? [a.uretimEmriId] : [])))]);
  const ustler = await uretimEmriOzetleri(db, [...new Set([...emirler.values()].flatMap((o) => (o.siparisSatiriId == null && o.ustEmirId != null ? [o.ustEmirId] : [])))]);
  const satiriBul = (emirId: number): number | null => {
    const o = emirler.get(emirId);
    return o?.siparisSatiriId ?? (o?.ustEmirId == null ? null : ustler.get(o.ustEmirId)?.siparisSatiriId ?? null);
  };
  const satirlar = new Map<string, number>();
  for (const a of kalan) {
    const satir = a.siparisSatiriId ?? (a.uretimEmriId == null ? null : satiriBul(a.uretimEmriId));
    if (satir !== null) satirlar.set(a.anahtar, satir);
  }
  const ozetler = await siparisSatiriOzetleri(db, [...new Set(satirlar.values())]);
  for (const [anahtar, satir] of satirlar) {
    const firmaId = ozetler.get(satir)?.firmaId;
    const ayar = firmaId === undefined ? undefined : musteriler.get(firmaId);
    if (ayar === undefined) continue;
    const emrinki = sonuc.get(anahtar);
    sonuc.set(anahtar, emrinki === undefined ? { ayar: { ...ayar }, kaynak: 'musteri' } : { ...emrinki, ayar: { ...emrinki.ayar, taban: { ...ayar } } });
  }
  return sonuc;
}

// 564 2 a, 4 a: kalite istasyonunun lot planı. Ayar verilmezse (Hazırlık değiştirmediyse) adımın geçerli AQL kuralı (4367; `op`
// verilince opun kuralı, yoksa `uretimEmriId` verilince emrin müşterisinin kuralı), o da yoksa uygulamanın varsayılan AQL ayarı; sıkılık
// aynı parçanın iç üretim lotlarından. Durdurulmuş sıkılıkta plan yoktur. `aqlKurali` önceden okunmuş geçerli kuraldır (çok adım okuyan
// çağıran tek seferde alır): verilirse yeniden okunmaz. Yetki denetlemez.
export type MuayenePlaniSonucu = { plan: MuayenePlani } | { durduruldu: true } | { gecersiz: true };
// Muayene planının okumaları. Tekil: her çağrı güncel kaydı okur (lot kararı). Toplu: ayar ve lotlar ilk istekte bir kez okunur; yalnız
// arada yazmayan, çok plan isteyen okuma (paket listesi) kullanır.
export interface MuayeneOkumasi { genelAyar: () => Promise<Record<string, unknown> | null>; lotlar: () => Promise<Record<string, unknown>[]>; olcumBasi: (isEmriId: number, no: number) => Promise<string | null> }
const tekilMuayeneOkumasi = (db: Db): MuayeneOkumasi => ({
  genelAyar: () => sorgular.kayitGovdesi(db, 'settings', 'genel'),
  lotlar: async () => (await sorgular.koleksiyonKayitlari(db, LOT_KOLEKSIYONU)).map((l) => l.govde),
  olcumBasi: (isEmriId, no) => sorgular.lotOlcumBasi(db, isEmriId, no),
});
export function topluMuayeneOkumasi(db: Db): MuayeneOkumasi {
  const tekil = tekilMuayeneOkumasi(db);
  let ayar: ReturnType<MuayeneOkumasi['genelAyar']> | undefined, lotlar: ReturnType<MuayeneOkumasi['lotlar']> | undefined;
  return { ...tekil, genelAyar: () => (ayar ??= tekil.genelAyar()), lotlar: () => (lotlar ??= tekil.lotlar()) };
}
export async function muayenePlaniOner(db: Db, g: {
  parcaNo: string; N: number; ayar: MuayeneAqlAyari | null; op?: { malzemeNo: number; opNo: number; isEmriId?: number }; uretimEmriId?: number; aqlKurali?: GecerliAqlAyari | null;
  yenidenSunum?: true; kontrolLotu?: { isEmriId: number; no: number };
}, okuma: MuayeneOkumasi = tekilMuayeneOkumasi(db)): Promise<MuayenePlaniSonucu> {
  const kural = g.ayar !== null ? null
    : g.aqlKurali !== undefined ? g.aqlKurali
      : g.op === undefined ? null
        : (await etkinAqlKurallari(db, [{ anahtar: '', ...g.op, uretimEmriId: g.uretimEmriId ?? null }])).get('')?.ayar ?? null;
  const lotlar = await okuma.lotlar(), bugunku = lotSikiligi(lotlar, lotAnahtari(g.parcaNo, ''));
  // Ölçümü başlamış kontrol lotunun numunesi, aynı operasyonun sonradan karara bağlanan lotuyla değişmez.
  const olcumBasi = g.kontrolLotu === undefined || bugunku === AQL_DURDURULDU ? null : await okuma.olcumBasi(g.kontrolLotu.isEmriId, g.kontrolLotu.no);
  const sikilik = olcumBasi === null ? bugunku : lotSikiligi(sonrakiKardeslerDisinda(lotlar, g.kontrolLotu!.isEmriId, olcumBasi), lotAnahtari(g.parcaNo, ''));
  // Durdurma yeni lotu keser; muayeneyi durduran lotun ayıklanan kalanı en sıkı planla karara girer, yoksa o parçanın çıkışı kalmaz (4816).
  const siddet = sikilik === AQL_DURDURULDU && g.yenidenSunum === true ? AQL_SIKI : sikilik;
  if (siddet === AQL_DURDURULDU) return { durduruldu: true };
  const secilen: GecerliAqlAyari = g.ayar ?? kural ?? varsayilanAqlAyari(await okuma.genelAyar());
  const ayar = secilen.taban === undefined ? secilen : lotunAqlAyari(g.N, secilen, siddet, varsayilanAqlAyari(await okuma.genelAyar()));
  const plan = muayenePlani(g.N, ayar, siddet as AqlSiddeti);
  return plan === null ? { gecersiz: true } : { plan };
}

// 4367 (D2, D5): plan süresi için kalite adımlarının lot numunesi. Yalnız geçerli AQL kuralı (opun ya da emrin müşterisinin) olan adım
// haritadadır (kuralsız adım bugünkü hesapta kalır, genel ayar plana etki etmez). N adımın işleyeceği adettir (önceki hurda düşülmüş,
// çağıranın). Sıkılık parçanın lot geçmişinden; durdurulmuşta ve tablonun planı olmayan küçük lotta (N < 2) numune N'dir, numune N'yi
// aşmaz. Yetki denetlemez.
// 4376 a: basamaklar adımın paylarının (bölünmüş adım) numunesidir: plan her payı terminal gibi kendi adediyle lot sayar.
export interface NumuneAdedi { n: number; N: number; siddet: AqlSiddeti | typeof AQL_DURDURULDU; ayar: MuayeneAqlAyari; kaynak: AqlKaynagi; basamaklar: NumuneBasamagi[] }
export async function numuneAdetleri(
  db: Db, adimlar: readonly { anahtar: string; malzemeNo: number; opNo: number; isEmriId?: number | undefined; parcaNo: string; N: number; uretimEmriId?: number | null | undefined; siparisSatiriId?: number | null | undefined }[],
): Promise<Map<string, NumuneAdedi>> {
  const sonuc = new Map<string, NumuneAdedi>();
  const kurallar = await etkinAqlKurallari(db, adimlar);
  const kurallilar = adimlar.flatMap((a) => { const k = kurallar.get(a.anahtar); return k === undefined ? [] : [{ ...a, ...k }]; });
  if (kurallilar.length === 0) return sonuc;
  const lotlar = (await sorgular.koleksiyonKayitlari(db, LOT_KOLEKSIYONU)).map((l) => l.govde);
  const genel = varsayilanAqlAyari(kurallilar.some((a) => a.ayar.taban === null) ? await sorgular.kayitGovdesi(db, 'settings', 'genel') : null);
  for (const a of kurallilar) {
    const N = Math.max(0, Math.floor(a.N));
    const siddet = lotSikiligi(lotlar, lotAnahtari(a.parcaNo, ''));
    const ayar = lotunAqlAyari(N, a.ayar, siddet, genel);
    sonuc.set(a.anahtar, { n: lotNumunesi(N, ayar, siddet), N, siddet, ayar, kaynak: a.kaynak, basamaklar: numuneBasamaklari(N, ayar, siddet) });
  }
  return sonuc;
}

// 564 6 a: istasyonun lot kararı lot kabul kaydı olur. Plan sunucuda yeniden hesaplanır, karar planla bulunandan çıkar (istemcinin
// kararı sayılmaz). Aynı kaynak anahtarı ikinci kaydı açmaz, var olan döner. Kayıt genel yazmanın kurallarından geçer; muayeneci
// yazan kişidir. Stoktaki parçanın serbest ya da red olması stoğun işidir (çağıran aynı işlemde yapar). Yetkiyi çağıranın ucu denetler.
// kilitliN: lot büyüklüğü yazma kilidinden sonra okunur (yeniden sunulan lotun kalanı o anda değişebilir); verilirse `N`'nin yerine geçer.
export async function lotKarariYaz(
  db: Db, kullanici: Kullanici, g: LotKarariIstegi, kilitliN?: () => Promise<number>,
): Promise<{ kimlik: string; no: string; karar: 'Kabul' | 'Ret'; plan: MuayenePlani; yeni: boolean }> {
  await sorgular.yazmaKilidi(db);
  const istek = kilitliN === undefined ? g : { ...g, N: await kilitliN() };
  const ret = lotIstegiReddi(istek);
  if (ret !== null) throw dogrulama(ILETILER[ret]);
  const kimlik = lotKimligi(istek.kaynak, istek.kaynakAnahtari);
  const sonuc = await muayenePlaniOner(db, { parcaNo: istek.parcaNo, N: istek.N, ayar: istek.ayar, uretimEmriId: istek.uretimEmriId, ...(istek.op === undefined ? {} : { op: istek.op }), ...(istek.emirLotu === undefined ? {} : { kontrolLotu: istek.emirLotu }), ...(istek.yenidenSunum ? { yenidenSunum: true } : {}) });
  if ('durduruldu' in sonuc) throw cakisma(ILETILER.lotDurduruldu);
  if ('gecersiz' in sonuc) throw dogrulama(ILETILER.lotBuyuklugu);
  const onceki = await sorgular.kayitGovdesi(db, LOT_KOLEKSIYONU, kimlik);
  if (onceki !== null) {
    const karar = onceki['karar'] === 'Ret' ? 'Ret' : 'Kabul';
    return { kimlik, no: typeof onceki['no'] === 'string' ? onceki['no'] : kimlik, karar, plan: sonuc.plan, yeni: false };
  }
  const karar = lotKarari(sonuc.plan, istek.bulunan)!;
  const gun = tesisGunu(Date.now());
  const lotlar = (await sorgular.koleksiyonKayitlari(db, LOT_KOLEKSIYONU)).map((l) => l.govde);
  const no = siradakiLotNo(lotlar, Number(gun.slice(0, 4)));
  const emirNo = (await emirNolari(db, [istek.uretimEmriId])).get(istek.uretimEmriId) ?? null;
  const govde = lotGovdesi(istek, { no, gun, kararAni: await sorgular.kilitliAn(db), emirNo, muayeneci: kullanici.ad, plan: sonuc.plan, karar });
  await kayitYaz(db, kullanici, LOT_KOLEKSIYONU, kimlik, govde, null, false, null, [], null, false);
  return { kimlik, no, karar, plan: sonuc.plan, yeni: true };
}

// Durdurulan parçanın kabul muayenesi sıkılaştırılmış olarak yeniden başlar. Durum kilit altında yeniden okunur: iki kişi aynı anda basarsa
// ikincisi durdurulmamış parça görür ve ikinci kayıt yazılmaz.
export async function lotuYenidenBaslat(db: Db, kullanici: Kullanici, parcaNo: string): Promise<KmLotYenidenBaslatCevabi> {
  await sorgular.yazmaKilidi(db);
  const lotlar = (await sorgular.koleksiyonKayitlari(db, LOT_KOLEKSIYONU)).map((l) => l.govde), anahtar = lotAnahtari(parcaNo, '');
  if (lotSikiligi(lotlar, anahtar) !== AQL_DURDURULDU) throw cakisma(ILETILER.lotDurdurulmamis);
  await kayitYaz(db, kullanici, LOT_KOLEKSIYONU, `lot-reset-${randomUUID()}`, yenidenBaslatmaGovdesi(lotlar, { parcaNo, anahtar, gun: tesisGunu(Date.now()), kisi: kullanici.ad }), null, false, null, [], null, false);
  return { siddet: AQL_SIKI };
}

/* ---------------- iş emri, sipariş ve parça kaynakları (592 B1 c, B2 a, B3 c; 594 a) ---------------- */

// Sorgular tek bağlantıda sırayla koşar (işlem içinde Promise.all yok).
async function parcaAdlari(db: Db, malzemeNolar: readonly (number | null)[]): Promise<Map<number, { kod: string; ad: string | null }>> {
  const idler = [...new Set(malzemeNolar.filter((n): n is number => n !== null))];
  return new Map([...(await malzemeOzetleri(db, idler))].map(([id, m]) => [id, { kod: m.kod, ad: m.ad }]));
}

// Müşteri siparişinde parça tek kalemli siparişte kalemin kartıdır; çok kalemlide boş (hangi kalem olduğu kayıtta yok).
async function musteriKaynagi(db: Db, s: Pick<Siparis, 'id' | 'no' | 'durum' | 'termin' | 'firmaId' | 'firmaAd'>): Promise<KmEmirKaynagi> {
  const kalemler = await siparisinSatirOzetleri(db, s.id);
  const tek = kalemler.length === 1 ? kalemler[0] : undefined;
  const p = tek ? (await parcaAdlari(db, [tek.malzemeNo])).get(tek.malzemeNo) : undefined;
  return {
    kimlik: emirKimligi('ms', s.id), no: s.no, tip: EMIR_TIPI.ms, acik: s.durum === 'onayli', malzemeNo: null, parcaNo: p?.kod ?? null, parcaAdi: p?.ad ?? null,
    miktar: tek ? sayiMetni(tek.miktar) : null, termin: s.termin, firmaId: s.firmaId, firmaAd: s.firmaAd,
  };
}

async function musteriSiparisleri(db: Db, g: { ara?: string; durum?: 'onayli' }): Promise<Siparis[]> {
  const hepsi: Siparis[] = [];
  for (let sayfa = 1; ; sayfa++) {
    const r = await siparisListesi(db, siparisListesiSorgusu.parse({ ...g, sayfa, sayfaBoyu: 200 }));
    hepsi.push(...r.satirlar);
    if (r.satirlar.length < r.sayfaBoyu) return hepsi;
  }
}

async function musteriSiparisiNodan(db: Db, no: string): Promise<Siparis | null> {
  return (await musteriSiparisleri(db, { ara: no })).find((x) => x.no === no) ?? null;
}

async function uretimKaynagi(db: Db, id: number): Promise<KmEmirKaynagi | null> {
  const e = await uretimEmriOzeti(db, id);
  if (e === null) return null;
  const p = e.malzemeNo === null ? undefined : (await parcaAdlari(db, [e.malzemeNo])).get(e.malzemeNo);
  return {
    kimlik: emirKimligi('ue', e.id), no: e.emirNo, tip: EMIR_TIPI.ue, acik: (ACIK_EMIR_DURUMLARI as readonly string[]).includes(e.durum),
    malzemeNo: e.malzemeNo, parcaNo: p?.kod ?? null, parcaAdi: p?.ad ?? null, miktar: e.adet, termin: e.teslim, firmaId: null, firmaAd: null,
  };
}

// Açık iş emirleri, açık satın alma sipariş satırları ve onaylı müşteri siparişleri; Kalite Merkezi kayıtlarının bağlı olduğu
// kapanmışlar da (belgenin kaynak kimliği, kaydın numarası). Kapanmış satın alma siparişi numarayla bulunamaz (yalnız kimlikle).
export async function emirKaynaklari(db: Db): Promise<KmEmirKaynaklariCevabi> {
  const liste = new Map<string, KmEmirKaynagi>();
  const ekle = (k: KmEmirKaynagi | null) => { if (k !== null && !liste.has(k.kimlik)) liste.set(k.kimlik, k); };
  for (const e of await acikEmirler(db)) {
    ekle({
      kimlik: emirKimligi('ue', e.id), no: e.emirNo, tip: EMIR_TIPI.ue, acik: true, malzemeNo: e.malzemeNo ?? null, parcaNo: e.parcaNo || null, parcaAdi: e.parcaAd || null,
      miktar: e.adet, termin: null, firmaId: null, firmaAd: null,
    });
  }
  const acikSatinAlma = await siparisSatirlari(db);
  const saParcalar = await parcaAdlari(db, acikSatinAlma.map((r) => r.malzemeNo));
  for (const r of acikSatinAlma) ekle(satinAlmaKaynagi(r, true, saParcalar));
  for (const s of await musteriSiparisleri(db, { durum: 'onayli' })) ekle(await musteriKaynagi(db, s));

  const bag = emirBaglari(await sorgular.koleksiyonlarinKayitlari(db, ['belge', 'lot', 'insp', 'ncr']));
  for (const id of bag.kimlikler.get('ue') ?? []) if (!liste.has(emirKimligi('ue', id))) ekle(await uretimKaynagi(db, id));
  const saEksik = (bag.kimlikler.get('sa') ?? []).filter((id) => !liste.has(emirKimligi('sa', id)));
  const saBagli = await siparisSatirlari(db, saEksik);
  const saBagliParcalar = await parcaAdlari(db, saBagli.map((r) => r.malzemeNo));
  for (const r of saBagli) ekle(satinAlmaKaynagi(r, false, saBagliParcalar));
  for (const id of bag.kimlikler.get('ms') ?? []) {
    if (liste.has(emirKimligi('ms', id))) continue;
    try {
      ekle(await musteriKaynagi(db, await siparisAyrintisi(db, id)));
    } catch (e) {
      if (!(e instanceof UygulamaHatasi && e.kod === 'BULUNAMADI')) throw e;
    }
  }
  const bilinen = new Set([...liste.values()].map((k) => k.no));
  const aranan = bag.numaralar.filter((no) => !bilinen.has(no));
  const ueIdleri = await emirIdleri(db, aranan);
  for (const id of ueIdleri.values()) ekle(await uretimKaynagi(db, id));
  for (const no of aranan.filter((n) => !ueIdleri.has(n))) {
    const s = await musteriSiparisiNodan(db, no);
    if (s !== null) ekle(await musteriKaynagi(db, s));
  }
  return { emirler: emirKaynakSirasi([...liste.values()]) };
}

// 1993 a: üretilen parça (mamul, yarı mamul) Kalite Merkezi'nde kaydı olmasa da listelenir. Ticari mal üretilmez, buraya girmez.
const URETILEN_TURLER = ['mamul', 'yarimamul'] as const satisfies readonly (typeof PARCA_TURLERI)[number][];
const URETILEN_SAYFA = 200;
const URETILEN_SINIRI = 5000;

export async function parcaKaynaklari(db: Db, g: { ara?: string; idler?: string; uretilen?: '1' }): Promise<KmParcaKaynaklariCevabi> {
  if (g.uretilen !== undefined && g.idler === undefined && g.ara === undefined) {
    const parcalar: KmParcaKaynaklariCevabi['parcalar'] = [];
    for (let sayfa = 1; parcalar.length < URETILEN_SINIRI; sayfa += 1) {
      const r = await malzemeAra(db, { metin: null, turler: URETILEN_TURLER, yalnizAktif: true, sayfa, sayfaBoyu: URETILEN_SAYFA });
      parcalar.push(...r.satirlar.map((m) => ({ malzemeNo: m.id, kod: m.kod, ad: m.ad, aktif: m.onayDurumu === 'aktif' })));
      if (r.satirlar.length < URETILEN_SAYFA || (r.toplam !== null && parcalar.length >= r.toplam)) break;
    }
    return { parcalar: parcalar.slice(0, URETILEN_SINIRI) };
  }
  if (g.idler !== undefined) {
    const ozet = await malzemeOzetleri(db, g.idler.split(',').map(Number));
    return { parcalar: [...ozet.values()].map((m) => ({ malzemeNo: m.id, kod: m.kod, ad: m.ad, aktif: m.onayDurumu === 'aktif' })) };
  }
  const r = await malzemeAra(db, { metin: g.ara ?? null, turler: PARCA_TURLERI, yalnizAktif: true, sayfa: 1, sayfaBoyu: 50 });
  return { parcalar: r.satirlar.map((m) => ({ malzemeNo: m.id, kod: m.kod, ad: m.ad, aktif: m.onayDurumu === 'aktif' })) };
}

// 592 B3 c: eski iş emri kaydı numarası sahibinde bulunuyorsa eşleşir; eski parça kartı malzeme kimliği ya da stok koduyla.
export async function eslesmeSayimi(db: Db): Promise<KmEslesmeSayimiCevabi> {
  const emirler = await sorgular.koleksiyonKayitlari(db, EMIR_KOLEKSIYONU);
  const nolar = [...new Set(emirler.map((e) => eskiEmirNo(e.govde)).filter((n): n is string => n !== null))];
  const ueIdleri = await emirIdleri(db, nolar);
  const saNolari = new Set((await siparisSatirlari(db)).map((r) => r.siparisNo));
  const bulunan = new Set<string>();
  for (const no of nolar) if (ueIdleri.has(no) || saNolari.has(no) || (await musteriSiparisiNodan(db, no)) !== null) bulunan.add(no);
  const emirEslesmeyen = emirler.filter((e) => { const no = eskiEmirNo(e.govde); return no === null || !bulunan.has(no); });

  const parcalar = await sorgular.koleksiyonKayitlari(db, PARCA_KOLEKSIYONU);
  const kartlar = await malzemeOzetleri(db, parcalar.map((p) => parcaKartiMalzemeNo(p.govde)).filter((n): n is number => n !== null));
  const parcaEslesmeyen: typeof parcalar = [];
  for (const p of parcalar) {
    const no = parcaKartiMalzemeNo(p.govde);
    const kod = parcaKartiNo(p.govde);
    const var_ = no !== null ? kartlar.has(no) : kod !== null && (await malzemeNoKoddan(db, kod)) !== null;
    if (!var_) parcaEslesmeyen.push(p);
  }
  return {
    emir: {
      eslesen: emirler.length - emirEslesmeyen.length,
      eslesmeyenler: emirEslesmeyen.map((e) => ({ kimlik: e.kimlik, no: eskiEmirNo(e.govde), tip: eskiEmirTipi(e.govde) })),
    },
    parca: {
      eslesen: parcalar.length - parcaEslesmeyen.length,
      eslesmeyenler: parcaEslesmeyen.map((p) => ({ kimlik: p.kimlik, parcaNo: parcaKartiNo(p.govde) })),
    },
  };
}
