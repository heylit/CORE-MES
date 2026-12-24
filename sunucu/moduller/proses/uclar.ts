import { uc } from '#cekirdek/uc.ts';
import {
  ncKutuphaneCevabi, ncProgramCevabi, ncProgramEkleGovdesi, ncProgramOnRotaBaglaGovdesi, ncProgramOperasyonGovdesi, ncProgramKaydetGovdesi, ncProgramOnaylaGovdesi, ncProgramParametresi, ncProgramYazmaCevabi, pfmeaApCevabi, pfmeaApGovdesi, pfmeaCevabi, pfmeaKaydetGovdesi,
  pfmeaOperasyonTasiGovdesi, pfmeaParametresi, pfmeaPlanlamaGovdesi, pfmeaSorgusu, pfmeaYapiGovdesi, pfmeaYazmaCevabi, prosesPanoCevabi, prosesPanoHalkalariCevabi, prosesParcaCevabi, prosesParcaSorgusu,
  pfmeaYayinCevabi, pfmeaYayinlaCevabi, pfmeaYayinlaGovdesi, pfmeaYayinSorgusu,
} from '#paylasilan/sozlesme/proses.ts';
import {
  onRotaAktarCevabi, onRotaAktarGovdesi, onRotaAktarimCevabi, onRotaCevabi, onRotaEkleGovdesi, onRotaKaydetGovdesi, onRotaListeCevabi, onRotaMaddeleriCevabi, onRotaMaddeleriKaydetGovdesi, onRotaOnaylaGovdesi, onRotaParametresi,
  onRotaSecenekleriCevabi, onRotaYazmaCevabi,
} from '#paylasilan/sozlesme/proses-on-rota.ts';
import { kisiSecimCevabi, kisiSecimSorgusu } from '#paylasilan/sozlesme/kisiler.ts';
import { benzerParcalarCevabi, benzerParcalarSorgusu } from '#paylasilan/sozlesme/proses-benzer.ts';
import { sureOnerileriCevabi, sureOnerileriSorgusu } from '#paylasilan/sozlesme/proses-sure-onerisi.ts';
import { takimOnerileriCevabi, takimOnerileriSorgusu } from '#paylasilan/sozlesme/proses-takim-onerisi.ts';
import { parcaSopCevabi, parcaSopSorgusu } from '#paylasilan/sozlesme/proses-sop.ts';
import {
  operasyonKuraliEkleGovdesi, operasyonKuraliKaydetGovdesi, operasyonKuraliParametresi, operasyonKuraliYazmaCevabi, operasyonKurallariCevabi,
  operasyonOnerileriCevabi, operasyonOnerileriSorgusu,
} from '#paylasilan/sozlesme/proses-kural.ts';
import {
  kesmeDegeriEkleGovdesi, kesmeDegeriKaydetGovdesi, kesmeDegeriParametresi, kesmeDegeriYazmaCevabi, kesmeDegerleriCevabi,
} from '#paylasilan/sozlesme/proses-kesme.ts';
import { kisiSecimAra } from '../kisiler/disari.ts';
import { benzerParcalar } from './benzer.ts';
import { kesmeDegeriEkle, kesmeDegeriKaydet, kesmeDegerleriListesi } from './kesme.ts';
import { operasyonKuraliEkle, operasyonKuraliKaydet, operasyonKurallariListesi } from './kural.ts';
import { operasyonOnerileri } from './oneri.ts';
import { parcaSop } from './sop.ts';
import { sureOnerileri } from './sure-onerisi.ts';
import { takimOnerileri } from './takim-onerisi.ts';
import { apKurallariKaydet, ncKutuphanesi, ncProgramEkle, ncProgramGetir, ncProgramKaydet, ncProgramOnayla, ncProgramOnRotaBagla, ncProgramOperasyonaBagla, parcaDosyasi, pfmeaGetir, pfmeaKaydet, pfmeaOperasyonTasi, pfmeaPlanlamaKaydet, pfmeaYapiKaydet, pfmeaYayinGetir, pfmeaYayinla, prosesPanoHalkalari, prosesPanosu,
  onRotaAktar, onRotaAktarimOnizlemesi, onRotaEkle, onRotaGetir, onRotaKaydet, onRotaListesi, onRotaMaddeleriGetir, onRotaMaddeleriKaydet, onRotaOnayla, onRotaSecenekleri } from './servis.ts';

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
  // Benzer parçadan ön rota (4405): kartın 3B modeline benzeyen, rotası yürürlükte kartlar; yalnız okuma. Rota bilgisi
  // recete-rota.oku ister, işleyici yetkisi olmayana rota alanlarını boş döner (uç tanımı iki işlemi birden isteyemez).
  uc({
    yontem: 'GET',
    yol: '/proses/benzer-parcalar',
    yetki: 'proses.oku',
    sorgu: benzerParcalarSorgusu,
    cevap: benzerParcalarCevabi,
    isle: ({ db, kullanici, sorgu }) => benzerParcalar(db, kullanici, sorgu.malzemeNo),
  }),
  // Süre önerisi (4407, CAPP K3): ön rotanın iç operasyonlarına benzer parçaların ölçülmüş süresi; yalnız okuma, kaydedilmez. Ölçüm
  // recete-rota.oku, tahmin geometri.oku ister; işleyici yetkisi olmayana o alanları boş döner.
  uc({
    yontem: 'GET',
    yol: '/proses/sure-onerileri',
    yetki: 'proses.oku',
    sorgu: sureOnerileriSorgusu,
    cevap: sureOnerileriCevabi,
    isle: ({ db, kullanici, sorgu }) => sureOnerileri(db, kullanici, sorgu.malzemeNo, sorgu.tip === undefined ? [] : Array.isArray(sorgu.tip) ? sorgu.tip : [sorgu.tip]),
  }),
  // Takım önerisi (4409, CAPP K5): modeldeki delik ve iç köşeye uyan takımlar. Takımhane'yi göremeyen rol de okur; cevap takımın yalnız
  // kodunu, adını, çapını ve raftaki adedini taşır.
  uc({
    yontem: 'GET',
    yol: '/proses/takim-onerileri',
    yetki: 'proses.oku',
    sorgu: takimOnerileriSorgusu,
    cevap: takimOnerileriCevabi,
    isle: ({ db, sorgu }) => takimOnerileri(db, sorgu.malzemeNo, sorgu.malzemeGrubu ?? null),
  }),
  // Operasyon kuralları (4406, CAPP K2): atölyenin özellikten operasyon kural tablosu. Okuma proses.oku; yazma ön rotayı yazanın işidir
  // (kural ön rota formuna öneri getirir), yeni işlem açılmaz.
  uc({
    yontem: 'GET',
    yol: '/proses/operasyon-kurallari',
    yetki: 'proses.oku',
    cevap: operasyonKurallariCevabi,
    isle: ({ db }) => operasyonKurallariListesi(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/proses/operasyon-kurallari/ekle',
    yetki: 'proses.on-rota-yaz',
    tekrarKorumali: true,
    govde: operasyonKuraliEkleGovdesi,
    cevap: operasyonKuraliYazmaCevabi,
    isle: ({ db, kullanici, govde }) => operasyonKuraliEkle(db, kullanici.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/proses/operasyon-kurallari/:id/kaydet',
    yetki: 'proses.on-rota-yaz',
    tekrarKorumali: true,
    parametre: operasyonKuraliParametresi,
    govde: operasyonKuraliKaydetGovdesi,
    cevap: operasyonKuraliYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => operasyonKuraliKaydet(db, kullanici.id, parametre.id, govde),
  }),
  // Öneri (4406 madde 4): formdaki kaydedilmemiş metin ve sertifikalar sorguda gelir; hiçbir şey yazılmaz. Okuma işlemiyle (düğme yalnız
  // ön rota formunda, yani yazanda görünür; uç okuyana da açıktır, sonuç saklanmaz).
  uc({
    yontem: 'GET',
    yol: '/proses/operasyon-onerileri',
    yetki: 'proses.oku',
    sorgu: operasyonOnerileriSorgusu,
    cevap: operasyonOnerileriCevabi,
    isle: ({ db, sorgu }) => operasyonOnerileri(db, sorgu),
  }),
  // Kesme değerleri (4409, CAPP K5): atölyenin kaynağıyla yazdığı tablo; yazma operasyon kurallarıyla aynı işlem.
  uc({
    yontem: 'GET',
    yol: '/proses/kesme-degerleri',
    yetki: 'proses.oku',
    cevap: kesmeDegerleriCevabi,
    isle: ({ db }) => kesmeDegerleriListesi(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/proses/kesme-degerleri/ekle',
    yetki: 'proses.on-rota-yaz',
    tekrarKorumali: true,
    govde: kesmeDegeriEkleGovdesi,
    cevap: kesmeDegeriYazmaCevabi,
    isle: ({ db, kullanici, govde }) => kesmeDegeriEkle(db, kullanici.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/proses/kesme-degerleri/:id/kaydet',
    yetki: 'proses.on-rota-yaz',
    tekrarKorumali: true,
    parametre: kesmeDegeriParametresi,
    govde: kesmeDegeriKaydetGovdesi,
    cevap: kesmeDegeriYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => kesmeDegeriKaydet(db, kullanici.id, parametre.id, govde),
  }),
  // Parça SOP'si (3957 1 b): operasyonlar ve operatöre gidecek talimat adımları; yalnız okuma (talimat rota modülünde yazılır).
  uc({
    yontem: 'GET',
    yol: '/proses/sop',
    yetki: 'proses.oku',
    sorgu: parcaSopSorgusu,
    cevap: parcaSopCevabi,
    isle: ({ db, sorgu }) => parcaSop(db, sorgu.malzemeNo),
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
  // Ön rota operasyonunda seçim (4077 a): programı yazan bağlar; ön rota düzenlemez.
  uc({
    yontem: 'POST',
    yol: '/proses/nc-programlari/:id/on-rota-bagla',
    yetki: 'proses.nc-yaz',
    tekrarKorumali: true,
    parametre: ncProgramParametresi,
    govde: ncProgramOnRotaBaglaGovdesi,
    cevap: ncProgramYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => ncProgramOnRotaBagla(db, kullanici.id, parametre.id, govde),
  }),
  // Rota operasyonu bağı (4996): programı yazan bağlar, onay düşer; onay yine üretim müdüründedir.
  uc({
    yontem: 'POST',
    yol: '/proses/nc-programlari/:id/operasyon',
    yetki: 'proses.nc-yaz',
    tekrarKorumali: true,
    parametre: ncProgramParametresi,
    govde: ncProgramOperasyonGovdesi,
    cevap: ncProgramYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => ncProgramOperasyonaBagla(db, kullanici.id, parametre.id, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/proses/nc-programlari/:id',
    yetki: 'proses.oku',
    parametre: ncProgramParametresi,
    cevap: ncProgramCevabi,
    isle: ({ db, parametre }) => ncProgramGetir(db, parametre.id),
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
  // Aksiyonun sorumlusunu yalnız PFMEA yazan seçer; kişi listesi yetkisi olmadığı için ad araması buradan verilir (sicil no dönmez).
  uc({
    yontem: 'GET',
    yol: '/proses/pfmea/kisi-ara',
    yetki: 'proses.pfmea-yaz',
    sorgu: kisiSecimSorgusu,
    cevap: kisiSecimCevabi,
    isle: async ({ db, sorgu }) => {
      const c = await kisiSecimAra(db, { ...sorgu, pasifler: false });
      return { ...c, sonuclar: c.sonuclar.map((k) => ({ ...k, kod: '' })) };
    },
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
  uc({
    yontem: 'POST',
    yol: '/proses/pfmea/:malzemeNo/operasyon-tasi',
    yetki: 'proses.pfmea-yaz',
    tekrarKorumali: true,
    parametre: pfmeaParametresi,
    govde: pfmeaOperasyonTasiGovdesi,
    cevap: pfmeaYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => pfmeaOperasyonTasi(db, kullanici.id, parametre.malzemeNo, govde),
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
    isle: ({ db, kullanici, parametre, govde }) => pfmeaYayinla(db, kullanici.id, parametre.malzemeNo, govde),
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
  // Ön rota (3958): proses dosyasını okuyan okur; proses mühendisi ve planlama yazar ve onaylar (3958-3 a). Gerçek rotayı yazmaz (3958-2 a).
  uc({
    yontem: 'GET',
    yol: '/proses/on-rotalar',
    yetki: 'proses.oku',
    cevap: onRotaListeCevabi,
    isle: ({ db }) => onRotaListesi(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/proses/on-rota-secenekleri',
    yetki: 'proses.oku',
    cevap: onRotaSecenekleriCevabi,
    isle: ({ db }) => onRotaSecenekleri(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/proses/on-rotalar/:id',
    yetki: 'proses.oku',
    parametre: onRotaParametresi,
    cevap: onRotaCevabi,
    isle: ({ db, parametre }) => onRotaGetir(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/proses/on-rotalar/ekle',
    yetki: 'proses.on-rota-yaz',
    tekrarKorumali: true,
    govde: onRotaEkleGovdesi,
    cevap: onRotaYazmaCevabi,
    isle: ({ db, kullanici, govde }) => onRotaEkle(db, kullanici.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/proses/on-rotalar/:id/kaydet',
    yetki: 'proses.on-rota-yaz',
    tekrarKorumali: true,
    parametre: onRotaParametresi,
    govde: onRotaKaydetGovdesi,
    cevap: onRotaYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => onRotaKaydet(db, kullanici.id, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/proses/on-rotalar/:id/onayla',
    yetki: 'proses.on-rota-yaz',
    tekrarKorumali: true,
    parametre: onRotaParametresi,
    govde: onRotaOnaylaGovdesi,
    cevap: onRotaYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => onRotaOnayla(db, kullanici.id, parametre.id, govde.surum),
  }),
  // eBOM madde listesi (4187 a): ön rotayı okuyan okur, yazan yazar; ayrı yetki yoktur.
  uc({
    yontem: 'GET',
    yol: '/proses/on-rotalar/:id/maddeler',
    yetki: 'proses.oku',
    parametre: onRotaParametresi,
    cevap: onRotaMaddeleriCevabi,
    isle: ({ db, parametre }) => onRotaMaddeleriGetir(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/proses/on-rotalar/:id/maddeler/kaydet',
    yetki: 'proses.on-rota-yaz',
    tekrarKorumali: true,
    parametre: onRotaParametresi,
    govde: onRotaMaddeleriKaydetGovdesi,
    cevap: onRotaYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => onRotaMaddeleriKaydet(db, kullanici.id, parametre.id, govde),
  }),
  // Rotaya aktarım (3958-6 b): ön rota yazan önizler ve aktarır; rota taslağını açma yetkisini (rota.taslak-ac) Reçete ve Rota ayrıca ister.
  uc({
    yontem: 'GET',
    yol: '/proses/on-rotalar/:id/aktarim',
    yetki: 'proses.on-rota-yaz',
    parametre: onRotaParametresi,
    cevap: onRotaAktarimCevabi,
    isle: ({ db, parametre }) => onRotaAktarimOnizlemesi(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/proses/on-rotalar/:id/aktar',
    yetki: 'proses.on-rota-yaz',
    tekrarKorumali: true,
    parametre: onRotaParametresi,
    govde: onRotaAktarGovdesi,
    cevap: onRotaAktarCevabi,
    isle: ({ db, kullanici, parametre, govde }) => onRotaAktar(db, kullanici, parametre.id, govde.surum),
  }),
];
