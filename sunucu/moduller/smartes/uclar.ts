import { cakisma } from '#cekirdek/hata.ts';
import { uc } from '#cekirdek/uc.ts';
import { ikinciMenuSayacSemasi } from '#paylasilan/ikinci-menu.ts';
import {
  alarmlarCevabi, alarmlarSorgusu, ambarHareketleriSorgusu, duruslarSorgusu, fireHareketleriSorgusu, isEmriDurumlariSorgusu, kaliteOlcumleriSorgusu, canliMakineAyrintisiCevabi, canliMakineParametresi, canliMakinelerCevabi, durumCevabi, duruslarCevabi, eslemeAtaGovdesi, eslemeCevabi,
  eslemeKaldirGovdesi, eslemelerCevabi, eksikEmirAlCevabi, eksikEmirAlGovdesi, eksikGrubuKartaBaglaCevabi, eksikGrubuKartaBaglaGovdesi, eksikGrubuKarariCevabi, eksikProjeSecenekleriCevabi, eksikGrubuYokSayGovdesi, eksikEmirAlParametresi, eksikEmirlerCevabi, eksikEmirlerSorgusu, gidenEmirleriCevabi, eslemeSorgusu, gidenCevabi, smartesEmirDurumlariCevabi, smartesEmirDurumlariSorgusu, smartesGidenIzlemeCevabi, smartesYenidenGonderCevabi, smartesYenidenGonderGovdesi, smartesNumaraOnizlemesiCevabi, smartesNumaraCevirGovdesi, smartesNumaraCevirCevabi, isEmriDurumlariCevabi, makineBulgulariCevabi, sayfaSorgusu, smartesHazirlikCevabi,
  smartesKontrolCevabi, gelenAdEsleGovdesi, gelenAdKaldirGovdesi, gelenAdlarCevabi, gelenAdOnerileriOnaylaGovdesi, gelenAdSorgusu, listeOkuCevabi, gelenAdAktarimCevabi, gelenAdAktarGovdesi, gelenAdAktarSonucu,
  onerileriOnaylaCevabi, onerileriOnaylaGovdesi, ambarHareketleriCevabi, fireHareketleriCevabi, gelenlerCevabi, hamKayitCevabi, hamKayitParametresi,
  kaliteOlcumleriCevabi, hesaplarCevabi, adetKarariCevabi, adetOnaylaGovdesi, adetOnaylariCevabi, adetOnaySorgusu, adetReddetGovdesi,
  gecisCevabi, gecisDegistirCevabi, gecisDegistirGovdesi, hareketYenidenDeneCevabi, sayimYenidenDeneCevabi,
  surenIslerCevabi,
} from '#paylasilan/sozlesme/smartes.ts';
import { ortamIstemcisi, ortamOzeti } from './baglanti.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import {
  devreyeGeriAlGovdesi, devreyeGeriAlmaOnizlemesi, devreyeIstekParametresi, devreyeKayitlariCevabi, devreyeListeCevabi, devreyeListeSorgusu, devreyeOnayGovdesi, devreyeOnizlemesi as devreyeOnizlemesiCevabi, devreyeParametresi, devreyeRetGovdesi, devreyeSayimCevabi, devreyeSorgusu, devreyeYazCevabi, devreyeYazGovdesi,
} from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { devreyeGeriAl, devreyeGeriAlmaOnizle, devreyeIstegiBirak, devreyeIstegiGonder, devreyeIstegiOnayla, devreyeIzi, devreyeListesi, devreyeOnizlemesi, devreyeSayimlariDene, devreyeYaz } from './devreye-alma.ts';
import { devral, devralmaOnizle, sayimiDegistir, yonetimKayitlari } from './devralma.ts';
import { kopar, kopmaOnizle } from './kopma.ts';
import { koparCevabi, koparGovdesi, kopmaOnizlemesi, devralGovdesi, devralmaCevabi, devralmaOnizlemesi, devralmaParametresi, sayimDegistirGovdesi, yonetimKayitlariCevabi } from '#paylasilan/sozlesme/smartes-devralma.ts';
import { smartesGonderCevabi, smartesGonderGovdesi, smartesGonderimOnizlemesi, smartesGonderimParametresi } from '#paylasilan/sozlesme/smartes-elle-gonderim.ts';
import { gonderimIste, gonderimOnizle } from './elle-gonderim/servis.ts';
import * as servis from './servis.ts';
import { smartesSayilarCevabi, smartesSayilariAlCevabi, smartesSayilariAlGovdesi, smartesSayilarParametresi } from '#paylasilan/sozlesme/smartes-elle-sayim.ts';
import { sayilariAl, sayilariGoster } from './elle-sayim/servis.ts';
import {
  smartesAdayParametresi, smartesAdaylariCevabi, smartesAdaySorgusu, smartesBagCevabi, smartesBagKoparCevabi, smartesBagKoparGovdesi, smartesEsleCevabi, smartesEsleGovdesi,
} from '#paylasilan/sozlesme/smartes-elle-esleme.ts';
import { bagiKopar, bagOku, esle, eslemeAdaylari } from './elle-esleme/servis.ts';
import { gonderimiTetikle } from './isler.ts';
import { smartesKapatmaCevabi, smartesKapatmaDurumu, smartesKapatmaOnizlemesi, smartesKapatmaParametresi, smartesPasifGovdesi, smartesSilGovdesi } from '#paylasilan/sozlesme/smartes-kapatma.ts';
import { kapatmaDurumu, kapatmaIste, kapatmaOnizle } from './kapatma/servis.ts';
import { smartesEskiAcikCevabi, smartesEskiAcikKapatCevabi, smartesEskiAcikKapatGovdesi } from '#paylasilan/sozlesme/smartes-eski-acik.ts';
import { eskiAcikKapat, eskiAcikListesi } from './eski-acik/servis.ts';
import { surenIsler } from './suren-isler.ts';
import { entegrasyonAkisParametresi, entegrasyonGunlukCevabi, entegrasyonGunlukSorgusu, entegrasyonKomutCevabi, entegrasyonYonetimiCevabi } from '#paylasilan/sozlesme/entegrasyon.ts';
import { aynayiBastanOku, baglantiTesti, gunlukListesi, simdiOku, yonetimOzeti } from './yonetim.ts';

// Okuma uçları SmartES sayfasını görene açıktır; eşleme yazmak `smartes.esleme-yaz` ister (Aşama 1: yalnız yönetici).
export const uclar = [
  // 3445 a: SmartES bağlantı ve akış yönetimi. Görmek sayfa işlemiyle; "Şimdi oku" ve bağlantı testi ayarlar.yaz ister.
  uc({
    yontem: 'GET',
    yol: '/smartes/yonetim',
    yetki: { biri: ['sayfa.smartes'] },
    cevap: entegrasyonYonetimiCevabi,
    isle: ({ db }) => yonetimOzeti(db, new Date()),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/yonetim/gunluk',
    yetki: { biri: ['sayfa.smartes'] },
    sorgu: entegrasyonGunlukSorgusu,
    cevap: entegrasyonGunlukCevabi,
    isle: ({ db, sorgu }) => gunlukListesi(db, sorgu),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/yonetim/akislar/:anahtar/simdi-oku',
    yetki: 'ayarlar.yaz',
    parametre: entegrasyonAkisParametresi,
    cevap: entegrasyonKomutCevabi,
    isle: ({ db, parametre }) => simdiOku(db, parametre.anahtar),
  }),
  // 4599: iş emri aynasını baştan okur (Sistem Ayarları yazma yetkisi; yeni yetki yok). Yalnız okuma durumunu sıfırlar, SmartES'e yazmaz.
  uc({
    yontem: 'POST',
    yol: '/smartes/yonetim/ayna/bastan-oku',
    yetki: 'ayarlar.yaz',
    cevap: entegrasyonKomutCevabi,
    isle: ({ db }) => aynayiBastanOku(db),
  }),
  // Servis cevabını beklerken transaction açık tutulmaz.
  uc({
    yontem: 'GET',
    yol: '/smartes/yonetim/baglanti-testi',
    yetki: 'ayarlar.yaz',
    txDisi: true,
    cevap: entegrasyonKomutCevabi,
    isle: ({ db }) => baglantiTesti({ tx: (f) => f(db) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/menu-sayaclari',
    yetki: 'oturum', sahiplik: 'yok',
    cevap: ikinciMenuSayacSemasi,
    // Sayfayı göremeyene sayı verilmez: kabuk eksik anahtarda sayı göstermez.
    isle: async ({ db, kullanici }) => (kullanici.islemler.includes('sayfa.smartes') ? servis.menuSayaclari(db) : {}),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/durum',
    yetki: { biri: ['sayfa.smartes'] },
    cevap: durumCevabi,
    isle: ({ db }) => servis.durum(db, ortamIstemcisi),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/eslemeler',
    yetki: { biri: ['sayfa.smartes'] },
    sorgu: eslemeSorgusu,
    cevap: eslemelerCevabi,
    isle: ({ db, sorgu }) => servis.eslemeleriGetir(db, sorgu.tur),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/eslemeler/ata',
    yetki: 'smartes.esleme-yaz',
    govde: eslemeAtaGovdesi,
    cevap: eslemeCevabi,
    isle: ({ db, kullanici, govde }) => servis.eslemeAta(db, kullanici.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/eslemeler/kaldir',
    yetki: 'smartes.esleme-yaz',
    govde: eslemeKaldirGovdesi,
    cevap: eslemeCevabi,
    isle: ({ db, govde }) => servis.eslemeKaldir(db, govde),
  }),
  // Öneri kişi onaylamadan yazılmaz: tek "Kabul" de toplu onay da bu uçtan geçer.
  uc({
    yontem: 'POST',
    yol: '/smartes/eslemeler/onerileri-onayla',
    yetki: 'smartes.esleme-yaz',
    govde: onerileriOnaylaGovdesi,
    cevap: onerileriOnaylaCevabi,
    isle: ({ db, kullanici, govde }) => servis.onerileriOnayla(db, kullanici.id, govde),
  }),
  // SmartES'in tanım listelerini yeniden okur ("Şimdi oku"). SmartES'e yalnız okuma gider; istek sürerken transaction açık kalmasın diye
  // transaction dışında koşar (yalnız GET koşabilir) ve yalnız bu modülün liste tablolarına yazar.
  uc({
    yontem: 'GET',
    yol: '/smartes/listeler/oku',
    yetki: 'smartes.esleme-yaz',
    txDisi: true,
    cevap: listeOkuCevabi,
    isle: async ({ db }) => {
      const r = await servis.listeTuru({ tx: (is) => is(db) }, { istemci: ortamIstemcisi, saat: () => new Date() }, { zorla: true });
      if (r.tur !== 'islendi') throw cakisma(servis.BEKLEME_NEDENLERI[r.tur]);
      return { okunan: r.okunan, hatali: r.hatali };
    },
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/gelen-adlar',
    yetki: { biri: ['sayfa.smartes'] },
    sorgu: gelenAdSorgusu,
    cevap: gelenAdlarCevabi,
    isle: ({ db, sorgu }) => servis.gelenAdlar(db, sorgu.tur),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/gelen-adlar/esle',
    yetki: 'smartes.esleme-yaz',
    govde: gelenAdEsleGovdesi,
    cevap: gelenAdlarCevabi,
    isle: ({ db, kullanici, govde }) => servis.gelenAdEsle(db, kullanici.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/gelen-adlar/kaldir',
    yetki: 'smartes.esleme-yaz',
    govde: gelenAdKaldirGovdesi,
    cevap: gelenAdlarCevabi,
    isle: ({ db, govde }) => servis.gelenAdKaldir(db, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/gelen-adlar/onerileri-onayla',
    yetki: 'smartes.esleme-yaz',
    govde: gelenAdOnerileriOnaylaGovdesi,
    cevap: onerileriOnaylaCevabi,
    isle: ({ db, kullanici, govde }) => servis.gelenAdOnerileriniOnayla(db, kullanici.id, govde),
  }),
  // 3655 B: SmartES duruş ve fire listesini CORE'a aktarma. Önizleme yazmaz; aktarım tek transaction'da ekler ve eşler.
  uc({
    yontem: 'GET',
    yol: '/smartes/gelen-adlar/aktarim',
    yetki: 'smartes.esleme-yaz',
    sorgu: gelenAdSorgusu,
    cevap: gelenAdAktarimCevabi,
    isle: ({ db, sorgu }) => servis.gelenAdAktarimOnizleme(db, sorgu.tur),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/gelen-adlar/aktar',
    yetki: 'smartes.esleme-yaz',
    govde: gelenAdAktarGovdesi,
    cevap: gelenAdAktarSonucu,
    isle: ({ db, kullanici, govde, denetimEki }) => servis.gelenAdAktar(db, kullanici.id, govde.tur, denetimEki),
  }),
  // 3193 a: listeyi sayfayı gören görür; onay ve red `smartes.adet-onayla` ister. Onay üretim emrine ve stoğa yazar (ADR 0013 eki).
  uc({
    yontem: 'GET',
    yol: '/smartes/adet-onaylari',
    yetki: { biri: ['sayfa.smartes'] },
    sorgu: adetOnaySorgusu,
    cevap: adetOnaylariCevabi,
    isle: ({ db, sorgu }) => servis.adetOnaylari(db, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/suren-isler',
    yetki: { biri: ['sayfa.smartes'] },
    cevap: surenIslerCevabi,
    isle: ({ db }) => surenIsler(db, new Date()),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/adet-onaylari/onayla',
    yetki: 'smartes.adet-onayla',
    govde: adetOnaylaGovdesi,
    cevap: adetKarariCevabi,
    isle: ({ db, kullanici, govde }) => servis.adetOnayla(db, kullanici.id, govde.idler, govde.turler),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/adet-onaylari/reddet',
    yetki: 'smartes.adet-onayla',
    govde: adetReddetGovdesi,
    cevap: adetKarariCevabi,
    isle: ({ db, kullanici, govde }) => servis.adetReddet(db, kullanici.id, govde.idler, govde.neden),
  }),
  // 4277: doğrudan kipte yazılamayan adetler beklemeden yeniden denenir; kişi kararı değildir ama adetin kaderini belirler, onay yetkisi ister.
  uc({
    yontem: 'POST',
    yol: '/smartes/adet-onaylari/yeniden-dene',
    yetki: 'smartes.adet-onayla',
    cevap: sayimYenidenDeneCevabi,
    isle: ({ db }) => servis.sayimlariYaz(db, new Date(), { yeniden: true }),
  }),
  // 3760: Geçiş tablosu. Kaynak değiştirmek istasyon ve makine verisini değiştirir; Aşama 1'de yalnız yönetici (ayarlar.yaz).
  uc({
    yontem: 'GET',
    yol: '/smartes/gecis',
    yetki: { biri: ['sayfa.smartes'] },
    cevap: gecisCevabi,
    isle: ({ db }) => servis.gecis(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/gecis/degistir',
    yetki: 'ayarlar.yaz',
    govde: gecisDegistirGovdesi,
    cevap: gecisDegistirCevabi,
    isle: ({ db, govde }) => servis.gecisDegistir(db, govde),
  }),
  // CORE'un reddettiği hareketler (ör. adım başka makinede çalışıyordu) sebep giderilince yeniden denenir.
  uc({
    yontem: 'POST',
    yol: '/smartes/hareketler/yeniden-dene',
    yetki: 'ayarlar.yaz',
    cevap: hareketYenidenDeneCevabi,
    isle: ({ db }) => servis.hareketleriYaz(db, new Date(), { yeniden: true }),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/is-emri-durumlari',
    yetki: { biri: ['sayfa.smartes'] },
    sorgu: isEmriDurumlariSorgusu,
    cevap: isEmriDurumlariCevabi,
    isle: ({ db, sorgu }) => servis.isEmriDurumlari(db, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/duruslar',
    yetki: { biri: ['sayfa.smartes'] },
    sorgu: duruslarSorgusu,
    cevap: duruslarCevabi,
    isle: ({ db, sorgu }) => servis.duruslar(db, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/alarmlar',
    yetki: { biri: ['sayfa.smartes'] },
    sorgu: alarmlarSorgusu,
    cevap: alarmlarCevabi,
    isle: ({ db, sorgu }) => servis.alarmlar(db, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/fire',
    yetki: { biri: ['sayfa.smartes'] },
    sorgu: fireHareketleriSorgusu,
    cevap: fireHareketleriCevabi,
    isle: ({ db, sorgu }) => servis.fireHareketleri(db, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/ambar',
    yetki: { biri: ['sayfa.smartes'] },
    sorgu: ambarHareketleriSorgusu,
    cevap: ambarHareketleriCevabi,
    isle: ({ db, sorgu }) => servis.ambarHareketleri(db, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/kalite',
    yetki: { biri: ['sayfa.smartes'] },
    sorgu: kaliteOlcumleriSorgusu,
    cevap: kaliteOlcumleriCevabi,
    isle: ({ db, sorgu }) => servis.kaliteOlcumleri(db, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/gelenler',
    yetki: { biri: ['sayfa.smartes'] },
    cevap: gelenlerCevabi,
    isle: ({ db }) => servis.gelenler(db, ortamIstemcisi),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/hesaplar',
    yetki: { biri: ['sayfa.smartes'] },
    cevap: hesaplarCevabi,
    isle: ({ db, kullanici }) => servis.hesaplar(db, kullanici),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/ham/:tur/:id',
    yetki: { biri: ['sayfa.smartes'] },
    parametre: hamKayitParametresi,
    cevap: hamKayitCevabi,
    isle: ({ db, parametre }) => servis.hamKayit(db, parametre.tur, parametre.id),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/giden',
    yetki: { biri: ['sayfa.smartes'] },
    sorgu: sayfaSorgusu,
    cevap: gidenCevabi,
    isle: ({ db, sorgu }) => servis.giden(db, sorgu),
  }),
  // 3313: bağlantı izleme; Sistem durumu ayrıntısıyla aynı yetki.
  uc({
    yontem: 'GET',
    yol: '/smartes/giden/sorunlar',
    yetki: 'saglik.ayrinti-oku',
    cevap: smartesGidenIzlemeCevabi,
    isle: ({ db, kullanici }) => servis.gidenIzleme(db, kullanici.islemler),
  }),
  // Duran ya da yeniden denenecek iş emrini yeniden gönderme (4651); Logo'daki gibi Sistem Ayarları'nın yazma yetkisiyle (yeni yetki yok), denetim kaydında.
  uc({
    yontem: 'POST',
    yol: '/smartes/giden/yeniden-gonder',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    govde: smartesYenidenGonderGovdesi,
    cevap: smartesYenidenGonderCevabi,
    isle: async ({ db, kullanici, govde }) => {
      const r = await servis.duranlariYenidenGonder(db, kullanici.id, govde.isEmirleri);
      // 4651: sıraya giren adım 5 dk yedek turu beklemez (işaret yalnız bayraktır; tur commit'ten sonraki tikte).
      if (r.sirada > 0) gonderimiTetikle();
      return r;
    },
  }),
  // 5099: iş emri SmartES'e kişi isteyince gider. Emri açabilen gönderir; önizlemeyi emri okuyan görür.
  uc({
    yontem: 'GET',
    yol: '/smartes/gonderim/:emirId',
    yetki: { biri: ADIMLI_OKUMA_ISLEMLERI },
    parametre: smartesGonderimParametresi,
    cevap: smartesGonderimOnizlemesi,
    isle: ({ db, parametre }) => gonderimOnizle(db, parametre.emirId, ortamIstemcisi),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/gonder',
    yetki: 'uretim-emirleri.emir-ac',
    tekrarKorumali: true,
    govde: smartesGonderGovdesi,
    cevap: smartesGonderCevabi,
    isle: async ({ db, kullanici, govde }) => {
      const r = await gonderimIste(db, kullanici.id, govde.isEmirleri, ortamIstemcisi);
      gonderimiTetikle();
      return r;
    },
  }),
  // 5099: emrin SmartES üretim sayıları. Göster yalnız okur; istek sürerken transaction açık kalmasın diye dışında koşar. Al, adet onaylayanın yetkisidir.
  uc({
    yontem: 'GET',
    yol: '/smartes/sayilar/:emirId',
    yetki: { biri: ADIMLI_OKUMA_ISLEMLERI },
    txDisi: true,
    parametre: smartesSayilarParametresi,
    cevap: smartesSayilarCevabi,
    isle: ({ db, parametre }) => sayilariGoster(db, parametre.emirId, ortamIstemcisi),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/sayilari-al',
    yetki: 'smartes.adet-onayla',
    tekrarKorumali: true,
    govde: smartesSayilariAlGovdesi,
    cevap: smartesSayilariAlCevabi,
    isle: ({ db, govde }) => sayilariAl(db, { emirId: govde.emirId, devam: govde.devam === null ? null : new Date(govde.devam) }, ortamIstemcisi),
  }),
  // 5099: SmartES'te var olan kayda eşleme ve bağı koparma. Adaylar yalnız okunur, istek sürerken transaction açık kalmasın diye dışında koşar.
  uc({
    yontem: 'GET',
    yol: '/smartes/esleme-adaylari/:isEmriId',
    yetki: 'uretim-emirleri.emir-ac',
    txDisi: true,
    parametre: smartesAdayParametresi,
    sorgu: smartesAdaySorgusu,
    cevap: smartesAdaylariCevabi,
    isle: ({ db, parametre, sorgu }) => eslemeAdaylari(db, parametre.isEmriId, sorgu.ara, ortamIstemcisi),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/esle',
    yetki: 'uretim-emirleri.emir-ac',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    govde: smartesEsleGovdesi,
    cevap: smartesEsleCevabi,
    isle: async ({ db, kullanici, govde, denetimEki }) => {
      const r = await esle(db, kullanici.id, govde, ortamIstemcisi);
      denetimEki([{ olay: 'SmartES kaydına eşlendi', emirNo: r.emirNo, opNo: r.opNo, smartesNo: r.smartesNo, smartesId: govde.smartesId, oncekiAdet: r.bekleyen }]);
      return r;
    },
  }),
  // 5099: işi SmartES'te pasife alma ve silme. Komutlar yalnız istek yazar; önizleme SmartES'ten okur, işlem dışında koşar.
  uc({
    yontem: 'GET',
    yol: '/smartes/kapatma/:emirId',
    yetki: 'uretim-emirleri.emir-ac',
    txDisi: true,
    parametre: smartesKapatmaParametresi,
    cevap: smartesKapatmaOnizlemesi,
    isle: ({ db, parametre }) => kapatmaOnizle(db, parametre.emirId, ortamIstemcisi),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/kapatma-durumu/:emirId',
    yetki: 'uretim-emirleri.emir-ac',
    parametre: smartesKapatmaParametresi,
    cevap: smartesKapatmaDurumu,
    isle: ({ db, parametre }) => kapatmaDurumu(db, parametre.emirId),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/pasife-al',
    yetki: 'uretim-emirleri.emir-ac',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    govde: smartesPasifGovdesi,
    cevap: smartesKapatmaCevabi,
    isle: async ({ db, kullanici, govde, denetimEki }) => {
      const { satirlar, istenen } = await kapatmaIste(db, kullanici.id, { islem: 'pasif', adimlar: govde.adimlar, gerekce: null }, ortamIstemcisi);
      denetimEki(satirlar.map((x) => ({ olay: 'SmartES\'te pasife alma istendi', ...x })));
      gonderimiTetikle();
      return { istenen };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/sil',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    govde: smartesSilGovdesi,
    cevap: smartesKapatmaCevabi,
    isle: async ({ db, kullanici, govde, denetimEki }) => {
      const { satirlar, istenen } = await kapatmaIste(db, kullanici.id, { islem: 'sil', ...govde }, ortamIstemcisi);
      denetimEki(satirlar.map((x) => ({ olay: 'SmartES\'ten silme istendi', ...x, gerekce: govde.gerekce })));
      gonderimiTetikle();
      return { istenen };
    },
  }),
  // 5424: sürüm kurulurken birikmiş kapanışlar kişi seçince gider.
  uc({
    yontem: 'GET',
    yol: '/smartes/eski-acik',
    yetki: { biri: ['sayfa.smartes'] },
    cevap: smartesEskiAcikCevabi,
    isle: ({ db }) => eskiAcikListesi(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/eski-acik/kapat',
    yetki: 'uretim-emirleri.emir-ac',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    govde: smartesEskiAcikKapatGovdesi,
    cevap: smartesEskiAcikKapatCevabi,
    isle: async ({ db, govde, denetimEki }) => {
      const { satirlar, istenen } = await eskiAcikKapat(db, govde.isEmirleri, ortamIstemcisi);
      denetimEki(satirlar.map((x) => ({ olay: 'SmartES\'te açık kalan eski işin kapatılması istendi', ...x })));
      gonderimiTetikle();
      return { istenen };
    },
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/bag/:isEmriId',
    yetki: 'ayarlar.yaz',
    parametre: smartesAdayParametresi,
    cevap: smartesBagCevabi,
    isle: ({ db, parametre }) => bagOku(db, parametre.isEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/bag-kopar',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    govde: smartesBagKoparGovdesi,
    cevap: smartesBagKoparCevabi,
    isle: async ({ db, kullanici, govde, denetimEki }) => {
      const r = await bagiKopar(db, kullanici.id, govde);
      denetimEki([{ olay: 'SmartES bağı koparıldı', ...r, gerekce: govde.gerekce }]);
      return r;
    },
  }),
  // 4529 D2: bir kerelik numara düzeltmesi. Önizleme SmartES'ten yalnız okur, istek sürerken transaction açık kalmasın diye dışında koşar.
  // Çevirme isteği sıraya alır (yeniden göndermeyle aynı yetki, denetim kaydında adım ve numaralar); çevirme gönderim işinde yürür.
  uc({
    yontem: 'GET',
    yol: '/smartes/numara-duzeltme',
    yetki: 'ayarlar.yaz',
    txDisi: true,
    cevap: smartesNumaraOnizlemesiCevabi,
    isle: ({ db }) => servis.numaraOnizlemesi(db, ortamIstemcisi),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/numara-duzeltme/cevir',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    govde: smartesNumaraCevirGovdesi,
    cevap: smartesNumaraCevirCevabi,
    isle: async ({ db, govde, denetimEki }) => {
      const r = await servis.numaraDuzeltmeIstegi(db, govde.adimlar);
      if (r.sirada === 0) throw cakisma('Seçilen adımların hiçbiri numara düzeltmesi beklemiyor.');
      denetimEki(r.adimlar.map((a) => ({ olay: 'SmartES numara düzeltmesi istendi', isEmriId: a.isEmriId, eskiNo: a.smartesNo, yeniNo: a.hedefNo, erpId: String(a.isEmriId), takipNo: a.takipNo })));
      return { sirada: r.sirada, atlanan: r.atlanan };
    },
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/devreye-alma',
    yetki: 'ayarlar.yaz',
    sorgu: devreyeListeSorgusu,
    cevap: devreyeListeCevabi,
    isle: ({ db, kullanici, sorgu }) => devreyeListesi(db, kullanici, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/devreye-alma/:uretimEmriId',
    yetki: 'ayarlar.yaz',
    parametre: devreyeParametresi,
    sorgu: devreyeSorgusu,
    cevap: devreyeOnizlemesiCevabi,
    isle: ({ db, kullanici, parametre, sorgu }) => devreyeOnizlemesi(db, kullanici, parametre.uretimEmriId, sorgu),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/devreye-alma/:uretimEmriId/yaz',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: devreyeParametresi,
    govde: devreyeYazGovdesi,
    cevap: devreyeYazCevabi,
    isle: async ({ db, govde, kullanici, parametre, denetimEki }) => {
      const r = await devreyeYaz(db, kullanici, parametre.uretimEmriId, govde);
      denetimEki([{ olay: 'SmartES emri devreye alındı', uretimEmriId: parametre.uretimEmriId, emirNo: r.emirNo, devreyeAlmaId: r.id, satirSayisi: r.satirSayisi }]);
      return { id: r.id };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/devreye-alma/:uretimEmriId/onaya-gonder',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    parametre: devreyeParametresi,
    govde: devreyeYazGovdesi,
    cevap: devreyeYazCevabi,
    isle: async ({ db, govde, kullanici, parametre, denetimEki }) => {
      const r = await devreyeIstegiGonder(db, kullanici, parametre.uretimEmriId, govde);
      denetimEki([{ olay: 'SmartES devreye alması onaya gönderildi', uretimEmriId: parametre.uretimEmriId, emirNo: r.emirNo, istekId: r.id, satirSayisi: r.satirSayisi }]);
      return { id: r.id };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/devreye-alma/:uretimEmriId/istekler/:istekId/onayla',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: devreyeIstekParametresi,
    govde: devreyeOnayGovdesi,
    cevap: devreyeYazCevabi,
    isle: async ({ db, govde, kullanici, parametre, denetimEki }) => {
      const r = await devreyeIstegiOnayla(db, kullanici, parametre.uretimEmriId, parametre.istekId, govde);
      denetimEki([{
        olay: 'SmartES emri ikinci kişi onayıyla devreye alındı', uretimEmriId: parametre.uretimEmriId, emirNo: r.emirNo, istekId: parametre.istekId, hazirlayanId: r.hazirlayanId, devreyeAlmaId: r.id,
        satirSayisi: r.satirSayisi,
      }]);
      return { id: r.id };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/devreye-alma/:uretimEmriId/istekler/:istekId/reddet',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    parametre: devreyeIstekParametresi,
    govde: devreyeRetGovdesi,
    cevap: devreyeYazCevabi,
    isle: async ({ db, govde, kullanici, parametre, denetimEki }) => {
      const r = await devreyeIstegiBirak(db, kullanici, parametre.uretimEmriId, parametre.istekId, govde.gerekce);
      denetimEki([{ olay: 'SmartES devreye alma isteği reddedildi', uretimEmriId: parametre.uretimEmriId, istekId: r.id, hazirlayanId: r.hazirlayanId }]);
      return { id: r.id };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/devreye-alma/:uretimEmriId/istekler/:istekId/geri-cek',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    parametre: devreyeIstekParametresi,
    cevap: devreyeYazCevabi,
    isle: async ({ db, kullanici, parametre, denetimEki }) => {
      const r = await devreyeIstegiBirak(db, kullanici, parametre.uretimEmriId, parametre.istekId, null);
      denetimEki([{ olay: 'SmartES devreye alma isteği geri çekildi', uretimEmriId: parametre.uretimEmriId, istekId: r.id }]);
      return { id: r.id };
    },
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/devreye-alma/:uretimEmriId/geri-alma',
    yetki: 'ayarlar.yaz',
    parametre: devreyeParametresi,
    cevap: devreyeGeriAlmaOnizlemesi,
    isle: ({ db, kullanici, parametre }) => devreyeGeriAlmaOnizle(db, kullanici, parametre.uretimEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/devreye-alma/:uretimEmriId/geri-al',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: devreyeParametresi,
    govde: devreyeGeriAlGovdesi,
    cevap: devreyeYazCevabi,
    isle: async ({ db, govde, kullanici, parametre, denetimEki }) => {
      const r = await devreyeGeriAl(db, kullanici, parametre.uretimEmriId, govde);
      denetimEki([{ olay: 'SmartES devreye alması geri alındı', uretimEmriId: parametre.uretimEmriId, emirNo: r.emirNo, devreyeAlmaId: r.id }]);
      return { id: r.id };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/devreye-alma/:uretimEmriId/sayimlari-dene',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    parametre: devreyeParametresi,
    cevap: devreyeSayimCevabi,
    isle: ({ db, kullanici, parametre }) => devreyeSayimlariDene(db, kullanici, parametre.uretimEmriId, new Date()),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/devreye-alma/:uretimEmriId/kayitlar',
    yetki: { biri: ADIMLI_OKUMA_ISLEMLERI },
    parametre: devreyeParametresi,
    cevap: devreyeKayitlariCevabi,
    isle: ({ db, parametre }) => devreyeIzi(db, parametre.uretimEmriId),
  }),
  // 4850: SmartES emrini CORE'a devralma; yalnız yönetici. İzini emri okuyan görür.
  uc({
    yontem: 'GET',
    yol: '/smartes/devralma/:uretimEmriId',
    yetki: 'ayarlar.yaz',
    parametre: devralmaParametresi,
    cevap: devralmaOnizlemesi,
    isle: ({ db, kullanici, parametre }) => devralmaOnizle(db, kullanici, parametre.uretimEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/devralma/:uretimEmriId/devral',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: devralmaParametresi,
    govde: devralGovdesi,
    cevap: devralmaCevabi,
    isle: async ({ db, govde, kullanici, parametre, denetimEki }) => {
      const r = await devral(db, kullanici, parametre.uretimEmriId, govde);
      denetimEki([{ olay: "SmartES emri CORE'a devralındı", uretimEmriId: parametre.uretimEmriId, emirNo: r.emirNo, sayim: govde.sayim, adet: govde.adet }]);
      return { uretimEmriId: parametre.uretimEmriId };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/devralma/:uretimEmriId/sayim',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: devralmaParametresi,
    govde: sayimDegistirGovdesi,
    cevap: devralmaCevabi,
    isle: async ({ db, govde, kullanici, parametre, denetimEki }) => {
      const r = await sayimiDegistir(db, kullanici, parametre.uretimEmriId, govde);
      denetimEki([{ olay: 'Devralınan emirde SmartES sayımı değişti', uretimEmriId: parametre.uretimEmriId, emirNo: r.emirNo, sayim: govde.sayim }]);
      return { uretimEmriId: parametre.uretimEmriId };
    },
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/devralma/:uretimEmriId/kopar',
    yetki: 'ayarlar.yaz',
    parametre: devralmaParametresi,
    cevap: kopmaOnizlemesi,
    isle: ({ db, kullanici, parametre }) => kopmaOnizle(db, kullanici, parametre.uretimEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/devralma/:uretimEmriId/kopar',
    yetki: 'ayarlar.yaz',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: devralmaParametresi,
    govde: koparGovdesi,
    cevap: koparCevabi,
    isle: async ({ db, govde, kullanici, parametre, denetimEki }) => {
      const { emirNo, ...yeni } = await kopar(db, kullanici, parametre.uretimEmriId, govde);
      denetimEki([{ olay: 'SmartES bağı koparıldı, iş baştan alındı', uretimEmriId: parametre.uretimEmriId, emirNo, ...yeni }]);
      return yeni;
    },
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/devralma/:uretimEmriId/kayitlar',
    yetki: { biri: ADIMLI_OKUMA_ISLEMLERI },
    parametre: devralmaParametresi,
    cevap: yonetimKayitlariCevabi,
    isle: ({ db, parametre }) => yonetimKayitlari(db, parametre.uretimEmriId),
  }),
  // 3346: üretim emrinde SmartES gönderim rozeti; emri okuyan görür (emir listesi ve ayrıntısıyla aynı yetki). SmartES'e istek atmaz.
  uc({
    yontem: 'GET',
    yol: '/smartes/emir-durumlari',
    yetki: { biri: ADIMLI_OKUMA_ISLEMLERI },
    sorgu: smartesEmirDurumlariSorgusu,
    cevap: smartesEmirDurumlariCevabi,
    isle: ({ db, sorgu }) => servis.emirDurumlari(db, sorgu.emir, ortamIstemcisi),
  }),
  // 4556: Üretim Emirleri "SmartES'te eksik" sekmesi; emirleri okuyan görür, yalnız CORE'daki aynayı okur (SmartES'e istek yok).
  uc({
    yontem: 'GET',
    yol: '/smartes/eksik-emirler',
    yetki: { biri: ADIMLI_OKUMA_ISLEMLERI },
    sorgu: eksikEmirlerSorgusu,
    cevap: eksikEmirlerCevabi,
    isle: ({ db, sorgu, kullanici }) => servis.eksikEmirler(db, sorgu, kullanici),
  }),
  // "Karta bağla": grubun SmartES stok kodu seçilen karta yazılır; kartın SmartES kodunu yazmakla aynı yetki.
  uc({
    yontem: 'POST',
    yol: '/smartes/eksik-emirler/:grup/karta-bagla',
    yetki: 'malzemeler.yaz',
    tekrarKorumali: true,
    parametre: eksikEmirAlParametresi,
    govde: eksikGrubuKartaBaglaGovdesi,
    cevap: eksikGrubuKartaBaglaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.eksikGrubuKartaBagla(db, kullanici.id, parametre.grup, govde.malzemeId),
  }),
  // 4584: "Yok say" (gerekçe zorunlu) ve geri alma; CORE'a al ile aynı yetki, denetim kaydında grup ve gerekçe.
  uc({
    yontem: 'POST',
    yol: '/smartes/eksik-emirler/:grup/yok-say',
    yetki: 'uretim-emirleri.emir-ac',
    tekrarKorumali: true,
    parametre: eksikEmirAlParametresi,
    govde: eksikGrubuYokSayGovdesi,
    cevap: eksikGrubuKarariCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => {
      await servis.eksikGrubuKarari(db, kullanici.id, parametre.grup, 'yok-say', govde.gerekce);
      denetimEki([{ olay: 'SmartES grubu yok sayıldı', grup: parametre.grup, gerekce: govde.gerekce }]);
      return { tur: 'yok-say' as const };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/smartes/eksik-emirler/:grup/geri-al',
    yetki: 'uretim-emirleri.emir-ac',
    tekrarKorumali: true,
    parametre: eksikEmirAlParametresi,
    cevap: eksikGrubuKarariCevabi,
    isle: async ({ db, kullanici, parametre, denetimEki }) => {
      await servis.eksikGrubuKarari(db, kullanici.id, parametre.grup, 'geri-al', null);
      denetimEki([{ olay: 'SmartES grubu yok sayma geri alındı', grup: parametre.grup }]);
      return { tur: 'geri-al' as const };
    },
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/eksik-emirler/proje-secenekleri',
    yetki: 'uretim-emirleri.emir-ac',
    cevap: eksikProjeSecenekleriCevabi,
    isle: ({ db }) => servis.eksikProjeSecenekleri(db),
  }),
  // "CORE'a al": grubu turla aynı kuralla hemen dener; emri açan düğmeye basandır. Elle bağ denetim kaydına yazılır.
  uc({
    yontem: 'POST',
    yol: '/smartes/eksik-emirler/:grup/al',
    yetki: 'uretim-emirleri.emir-ac',
    tekrarKorumali: true,
    parametre: eksikEmirAlParametresi,
    govde: eksikEmirAlGovdesi,
    cevap: eksikEmirAlCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => {
      const { denetim, ayriIs, ...r } = await servis.eksikEmriAl(db, kullanici, parametre.grup, govde.elle, govde.malzemeId, govde.projeId, govde.ayriIs);
      if (r.tur === 'acildi') {
        denetimEki([
          {
            olay: 'SmartES grubu CORE\'a alındı', grup: parametre.grup, emirNo: r.emir.no, elleKart: govde.malzemeId, elleProje: govde.projeId ?? null,
            elleBag: denetim.map((e) => `${String(e.smartesId)}->OP ${String(e.opNo)}`).join(', ') || null, uyarilar: r.uyarilar.join(' | ') || null,
          },
          // 4598: elle geçişin izi ayrı satırda (satır başına alan sınırı): engelleyen emirler ve gerekçe.
          ...(ayriIs === null ? [] : [{ olay: 'Aynı parçanın açık emrine rağmen açıldı', grup: parametre.grup, emirNo: r.emir.no, engelleyenEmirler: ayriIs.engelleyenler.join(', '), gerekce: ayriIs.gerekce }]),
        ]);
      }
      return r;
    },
  }),
  // 3658: iş emri gönderimi, üretim emri başına gruplu ve operasyon operasyon; yalnız CORE'daki izi okur.
  uc({
    yontem: 'GET',
    yol: '/smartes/giden/emirler',
    yetki: { biri: ['sayfa.smartes'] },
    sorgu: sayfaSorgusu,
    cevap: gidenEmirleriCevabi,
    isle: ({ db, sorgu }) => servis.gidenEmirleri(db, sorgu, ortamIstemcisi),
  }),
  // Canlı makine panosu: yalnız saklanan son okumayı verir; SmartES'e istek atmaz.
  // 3192: makine verisiyle çalışanın girdiği karşılaştırılır; yalnız okur, bir şey düzeltmez.
  uc({
    yontem: 'GET',
    yol: '/smartes/makine-bulgulari',
    yetki: { biri: ['sayfa.smartes'] },
    cevap: makineBulgulariCevabi,
    isle: ({ db }) => servis.makineBulgulari(db, ortamIstemcisi),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/makineler',
    yetki: { biri: ['sayfa.smartes'] },
    cevap: canliMakinelerCevabi,
    isle: ({ db }) => servis.canliMakineler(db, ortamIstemcisi),
  }),
  uc({
    yontem: 'GET',
    yol: '/smartes/makineler/:kod',
    yetki: { biri: ['sayfa.smartes'] },
    parametre: canliMakineParametresi,
    cevap: canliMakineAyrintisiCevabi,
    isle: ({ db, parametre }) => servis.canliMakineAyrintisi(db, parametre.kod),
  }),
  // Hazırlık ve canlı kontrol yalnız sistem ayrıntısını görene (yönetici): adres ve ayar durumu gösterilir.
  uc({
    yontem: 'GET',
    yol: '/smartes/hazirlik',
    yetki: 'saglik.ayrinti-oku',
    cevap: smartesHazirlikCevabi,
    isle: ({ db }) => servis.hazirlik(db, ortamIstemcisi, ortamOzeti),
  }),
  // SmartES'e yalnız okuma gider. Transaction dışında koşar: liste yeniden denemelerle dakikayı aşabilir, okuma transaction'ı açık kalmasın.
  uc({
    yontem: 'GET',
    yol: '/smartes/hazirlik/kontrol',
    yetki: 'saglik.ayrinti-oku',
    txDisi: true,
    cevap: smartesKontrolCevabi,
    isle: ({ db }) => servis.kontrol(db, ortamIstemcisi),
  }),
];
