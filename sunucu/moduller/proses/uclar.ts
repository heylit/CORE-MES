import { uc } from '#cekirdek/uc.ts';
import {
  ncKutuphaneCevabi, ncProgramEkleGovdesi, ncProgramKaydetGovdesi, ncProgramOnaylaGovdesi, ncProgramParametresi, ncProgramYazmaCevabi, pfmeaApCevabi, pfmeaApGovdesi, pfmeaCevabi, pfmeaKaydetGovdesi,
  pfmeaParametresi, pfmeaPlanlamaGovdesi, pfmeaSorgusu, pfmeaYapiGovdesi, pfmeaYazmaCevabi, prosesPanoCevabi, prosesPanoHalkalariCevabi, prosesParcaCevabi, prosesParcaSorgusu,
  pfmeaYayinCevabi, pfmeaYayinlaCevabi, pfmeaYayinlaGovdesi, pfmeaYayinSorgusu,
} from '#paylasilan/sozlesme/proses.ts';
import { apKurallariKaydet, ncKutuphanesi, ncProgramEkle, ncProgramKaydet, ncProgramOnayla, parcaDosyasi, pfmeaGetir, pfmeaKaydet, pfmeaPlanlamaKaydet, pfmeaYapiKaydet, pfmeaYayinGetir, pfmeaYayinla, prosesPanoHalkalari, prosesPanosu } from './servis.ts';

export const uclar = [
  // Proses panosu (3923-1): kaydı ya da açık emri olan her parçanın rota, PFMEA ve NC özeti; yalnız okuma.
  uc({
    yontem: 'GET',
    yol: '/proses/pano',
    yetki: 'proses.oku',
    cevap: prosesPanoCevabi,
    isle: ({ db }) => prosesPanosu(db),
  }),
  // Pano halkaları (3923-1 b): her parçanın parça dosyası hesabı; ağır olduğu için ayrı uç, ekran listeyi beklemeden çizer.
  uc({
    yontem: 'GET',
    yol: '/proses/pano/halkalar',
    yetki: 'proses.oku',
    cevap: prosesPanoHalkalariCevabi,
    isle: ({ db }) => prosesPanoHalkalari(db),
  }),
  // Parça proses dosyası (3290): çizimden ilk parçaya halkaların durumu, rotanın operasyonları ve seçili teknik resim revizyonunun
  // NC programları (3800); yalnız okuma.
  uc({
    yontem: 'GET',
    yol: '/proses/parca',
    yetki: 'proses.oku',
    sorgu: prosesParcaSorgusu,
    cevap: prosesParcaCevabi,
    isle: ({ db, sorgu }) => parcaDosyasi(db, sorgu.malzemeNo, sorgu.rev ?? null),
  }),
  // NC/CAM program kaydı (3800 A): program, takım listesi ve aparatlar tek komutla yazılır.
  uc({
    yontem: 'POST',
    yol: '/proses/nc-programlari/ekle',
    yetki: 'proses.nc-yaz',
    tekrarKorumali: true,
    govde: ncProgramEkleGovdesi,
    cevap: ncProgramYazmaCevabi,
    isle: ({ db, kullanici, govde }) => ncProgramEkle(db, kullanici.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/proses/nc-programlari/:id/kaydet',
    yetki: 'proses.nc-yaz',
    tekrarKorumali: true,
    parametre: ncProgramParametresi,
    govde: ncProgramKaydetGovdesi,
    cevap: ncProgramYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => ncProgramKaydet(db, kullanici.id, parametre.id, govde),
  }),
  // Onay (3923-5; 3923 a): yalnız üretim müdürü (yönetici bayrakla); onaylayan ve zaman saklanır.
  uc({
    yontem: 'POST',
    yol: '/proses/nc-programlari/:id/onayla',
    yetki: 'proses.nc-onayla',
    tekrarKorumali: true,
    parametre: ncProgramParametresi,
    govde: ncProgramOnaylaGovdesi,
    cevap: ncProgramYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => ncProgramOnayla(db, kullanici.id, parametre.id, govde.surum),
  }),
  // Program kütüphanesi (3923-5): proses dosyasını okuyan okur.
  uc({
    yontem: 'GET',
    yol: '/proses/nc-programlari',
    yetki: 'proses.oku',
    cevap: ncKutuphaneCevabi,
    isle: ({ db }) => ncKutuphanesi(db),
  }),
  // PFMEA (3848-2): proses dosyasını okuyan okur; proses mühendisi, kalite ve üretim müdürü yazar (3848-2 a).
  uc({
    yontem: 'GET',
    yol: '/proses/pfmea',
    yetki: 'proses.oku',
    sorgu: pfmeaSorgusu,
    cevap: pfmeaCevabi,
    isle: ({ db, sorgu }) => pfmeaGetir(db, sorgu.malzemeNo),
  }),
  uc({
    yontem: 'POST',
    yol: '/proses/pfmea/:malzemeNo/kaydet',
    yetki: 'proses.pfmea-yaz',
    tekrarKorumali: true,
    parametre: pfmeaParametresi,
    govde: pfmeaKaydetGovdesi,
    cevap: pfmeaYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => pfmeaKaydet(db, kullanici.id, parametre.malzemeNo, govde),
  }),
  // PFMEA adım 1 planlama ve adım 2-3 yapı ve işlev (3923-2): PFMEA'yı yazan roller.
  uc({
    yontem: 'POST',
    yol: '/proses/pfmea/:malzemeNo/planlama',
    yetki: 'proses.pfmea-yaz',
    tekrarKorumali: true,
    parametre: pfmeaParametresi,
    govde: pfmeaPlanlamaGovdesi,
    cevap: pfmeaYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => pfmeaPlanlamaKaydet(db, kullanici.id, parametre.malzemeNo, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/proses/pfmea/:malzemeNo/yapi',
    yetki: 'proses.pfmea-yaz',
    tekrarKorumali: true,
    parametre: pfmeaParametresi,
    govde: pfmeaYapiGovdesi,
    cevap: pfmeaYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => pfmeaYapiKaydet(db, kullanici.id, parametre.malzemeNo, govde),
  }),
  // Adım 7 sonuç (3923-4): okunan sürüm donmuş revizyon olarak yayınlanır; yetki PFMEA yazmayla aynı.
  uc({
    yontem: 'POST',
    yol: '/proses/pfmea/:malzemeNo/yayinla',
    yetki: 'proses.pfmea-yaz',
    tekrarKorumali: true,
    parametre: pfmeaParametresi,
    govde: pfmeaYayinlaGovdesi,
    cevap: pfmeaYayinlaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => pfmeaYayinla(db, kullanici.id, parametre.malzemeNo, govde.surum),
  }),
  uc({
    yontem: 'GET',
    yol: '/proses/pfmea/yayin',
    yetki: 'proses.oku',
    sorgu: pfmeaYayinSorgusu,
    cevap: pfmeaYayinCevabi,
    isle: ({ db, sorgu }) => pfmeaYayinGetir(db, sorgu.malzemeNo, sorgu.revizyon),
  }),
  // AP ayar tablosu yalnız yöneticide (3848-2 a): işlem hiçbir role verilmez, bayraklı rol alır.
  uc({
    yontem: 'POST',
    yol: '/proses/pfmea-ap/kaydet',
    yetki: 'proses.pfmea-ap-ayar',
    tekrarKorumali: true,
    govde: pfmeaApGovdesi,
    cevap: pfmeaApCevabi,
    isle: ({ db, kullanici, govde }) => apKurallariKaydet(db, kullanici.id, govde),
  }),
];
