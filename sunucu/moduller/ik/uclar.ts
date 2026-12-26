import { uc } from '#cekirdek/uc.ts';
import type { Uc } from '#cekirdek/uc.ts';
import { ikinciMenuSayacSemasi } from '#paylasilan/ikinci-menu.ts';
import {
  IK_ALAN_ADLARI, ikAyarCevabi, ikAyarKaydetGovdesi, ikBenCevabi, ikBordroGordumGovdesi, ikDevamOnayGovdesi, ikDonemParametresi, ikIletisimGovdesi, ikIptalGovdesi, ikKararGovdesi,
  ikKaydetGovdesi, ikIzinGunuCevabi, ikKisiVardiyasiCevabi, ikKisiVardiyasiSorgusu, ikIzinGunuSorgusu, ikKesinlestirGovdesi, ikKimlikParametresi, ikOnayGovdesi, ikOzetiCevabi, ikPuantajCevabi, ikPuantajSorgusu, ikPuantajYazCevabi, ikPuantajYazGovdesi,
  ikTopluCevabi, ikTopluGovde, ikVeriCevabi, ikYazCevabi,
  girisKartiCevabi, girisKartiKaldirGovdesi, girisKartiParametresi, girisKartiVerGovdesi, ikDepartmanButceleriCevabi, ikGirisKartlariCevabi, ikHesapRolleriCevabi, ikIseAlCevabi, ikIseAlGovdesi, ikIstasyonUyumsuzluklariCevabi,
} from '#paylasilan/sozlesme/ik.ts';
import { ikBesCevabi, ikBesHareketGirdisi, ikBesIptalGovdesi, ikBesIptalParametresi, ikBesYazCevabi } from '#paylasilan/sozlesme/ik-bes.ts';
import { IK_ALANLARI } from './kurallar.ts';
import * as servis from './servis.ts';

// Okuma tek uçtan, kişiye göre süzülerek (IK-21). Yazma alan başına üç uç; her biri alanın kendi işlemini ister (IK-0).
const alanUclari: Uc[] = IK_ALAN_ADLARI.flatMap((alan) => {
  const { islem } = IK_ALANLARI[alan];
  return [
    uc({
      yontem: 'POST', yol: `/ik/${alan}/:kimlik/kaydet`, yetki: islem, parametre: ikKimlikParametresi, govde: ikKaydetGovdesi, cevap: ikYazCevabi,
      isle: ({ db, kullanici, parametre, govde }) => servis.kaydet(db, kullanici, alan, parametre.kimlik, govde.govde, govde.surum),
    }),
    uc({
      yontem: 'POST', yol: `/ik/${alan}/:kimlik/iptal`, yetki: islem, parametre: ikKimlikParametresi, govde: ikIptalGovdesi, cevap: ikYazCevabi,
      isle: ({ db, kullanici, parametre, govde }) => servis.iptalEt(db, kullanici, alan, parametre.kimlik, govde.surum),
    }),
    uc({
      yontem: 'POST', yol: `/ik/${alan}/toplu-kaydet`, yetki: islem, govde: ikTopluGovde, cevap: ikTopluCevabi,
      isle: ({ db, kullanici, govde }) => servis.topluKaydet(db, kullanici, alan, govde.kayitlar),
    }),
  ];
});

export const uclar: Uc[] = [
  uc({ yontem: 'GET', yol: '/ik/ben', yetki: 'oturum', sahiplik: 'kendi', cevap: ikBenCevabi, isle: ({ db, kullanici }) => servis.benGetir(db, kullanici) }),
  uc({ yontem: 'GET', yol: '/ik/veri', yetki: 'oturum', sahiplik: 'kendi', cevap: ikVeriCevabi, isle: ({ db, kullanici }) => servis.veriGetir(db, kullanici) }),
  uc({ yontem: 'GET', yol: '/ik/ozet', yetki: 'ik.oku', cevap: ikOzetiCevabi, isle: ({ db, kullanici }) => servis.panoOzeti(db, kullanici) }),
  uc({ yontem: 'GET', yol: '/ik/menu-sayaclari', yetki: 'oturum', sahiplik: 'yok', cevap: ikinciMenuSayacSemasi, isle: ({ db, kullanici }) => servis.menuSayaclari(db, kullanici) }),
  ...alanUclari,
  // BES takibi (kart 1939, 1940 a): okuma İK kapsamına göre süzülür; hareket ve iptal ayrı komutlar, ücret yetkisiyle (BES kesintisi bordroya girer).
  uc({ yontem: 'GET', yol: '/ik/bes', yetki: 'ik.oku', cevap: ikBesCevabi, isle: ({ db, kullanici }) => servis.besGetir(db, kullanici) }),
  uc({
    yontem: 'POST', yol: '/ik/bes/hareket', yetki: 'ik.ucret-yaz', govde: ikBesHareketGirdisi, cevap: ikBesYazCevabi,
    isle: ({ db, kullanici, govde }) => servis.besHareketEkle(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/ik/bes/hareket/:id/iptal', yetki: 'ik.ucret-yaz', parametre: ikBesIptalParametresi, govde: ikBesIptalGovdesi, cevap: ikBesYazCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.besHareketIptal(db, kullanici, parametre.id, govde.surum),
  }),
  // Çalışanın kendi izin talebi (IK-9) ve onaycının kararı (IK-7, IK-8).
  uc({
    yontem: 'POST', yol: '/ik/izinler/:kimlik/talep', yetki: 'ik.izin-talep', parametre: ikKimlikParametresi, govde: ikKaydetGovdesi, cevap: ikYazCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.kaydet(db, kullanici, 'izinler', parametre.kimlik, govde.govde, govde.surum, 'talep'),
  }),
  uc({
    yontem: 'POST', yol: '/ik/izinler/:kimlik/karar', yetki: 'ik.izin-onay', parametre: ikKimlikParametresi, govde: ikKararGovdesi, cevap: ikYazCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.izinKarar(db, kullanici, parametre.kimlik, govde.durum, govde.surum, govde.basamak ?? null),
  }),
  // Devam kaydının onayı ayrı işlemdir (IK-77, IK-78); onaycının devam yazma işlemi olmayabilir.
  uc({
    yontem: 'POST', yol: '/ik/devam/:kimlik/onay', yetki: 'ik.devam-onay', parametre: ikKimlikParametresi, govde: ikDevamOnayGovdesi, cevap: ikYazCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.devamOnayla(db, kullanici, parametre.kimlik, govde.durum, govde.surum),
  }),
  // Kadro talebini onaylamak (pozisyonu açmak) onay işlemidir; onaycının pozisyon yazma işlemi olmayabilir (IK-10).
  uc({
    yontem: 'POST', yol: '/ik/pozisyonlar/:kimlik/onayla', yetki: 'ik.pozisyon-onay', parametre: ikKimlikParametresi, govde: ikOnayGovdesi, cevap: ikYazCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.pozisyonOnayla(db, kullanici, parametre.kimlik, govde.surum),
  }),
  // Kişinin kendi kaydı: işlem istemez, kural kaydın kendisine ait olmasını ister (IK-14).
  uc({
    yontem: 'POST', yol: '/ik/personel/:kimlik/iletisim', yetki: 'oturum', sahiplik: 'kendi', parametre: ikKimlikParametresi, govde: ikIletisimGovdesi, cevap: ikYazCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.iletisimGuncelle(db, kullanici, parametre.kimlik, govde.alanlar, govde.surum),
  }),
  // Ağ kopup yeniden gönderilen kesinleştirme kilidi yeniden denemez: aynı istek kimliği ilk cevabı alır (borç 170).
  uc({
    yontem: 'POST', yol: '/ik/bordro/:donem/kesinlestir', tekrarKorumali: true, yetki: 'ik.bordro-kesinlestir', parametre: ikDonemParametresi, govde: ikKesinlestirGovdesi, cevap: ikTopluCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.bordroKesinlestir(db, kullanici, parametre.donem, govde.girdiler),
  }),
  // Çalışanın kendi kesinleşmiş bordrosunu onaylaması (IK-40..IK-46); kural kaydın kişinin kendisine ait olmasını ister.
  uc({
    yontem: 'POST', yol: '/ik/bordrolar/:kimlik/gordum', yetki: 'ik.bordro-gordum', parametre: ikKimlikParametresi, govde: ikBordroGordumGovdesi, cevap: ikYazCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.bordroGordum(db, kullanici, parametre.kimlik, govde.surum),
  }),
  // Puantaj (kart #1571): kişi sayfası ve toplu matris aynı uçtan okur; okuma kişiye göre süzülür (IK-67), yazma devam yetkisiyle (IK-0).
  // Soru 74: izin ekranının gün önerisi; görünürlük puantajla aynıdır (İK kapsamı, çalışan kendisi).
  uc({
    yontem: 'GET', yol: '/ik/izin-gunu', yetki: 'oturum', sahiplik: 'kendi', sorgu: ikIzinGunuSorgusu, cevap: ikIzinGunuCevabi,
    isle: ({ db, kullanici, sorgu }) => servis.izinGunuGetir(db, kullanici, sorgu.personel, sorgu.baslangic, sorgu.bitis),
  }),
  // Soru 75: kişi sayfasının salt okunur Vardiya bölümü; görünürlük puantajla aynıdır. Vardiya yazma Vardiya ekranında kalır.
  uc({
    yontem: 'GET', yol: '/ik/kisi-vardiyasi', yetki: 'oturum', sahiplik: 'kendi', sorgu: ikKisiVardiyasiSorgusu, cevap: ikKisiVardiyasiCevabi,
    isle: ({ db, kullanici, sorgu }) => servis.kisiVardiyasiGetir(db, kullanici, sorgu.personel),
  }),
  uc({
    yontem: 'GET', yol: '/ik/puantaj', yetki: 'oturum', sahiplik: 'kendi', sorgu: ikPuantajSorgusu, cevap: ikPuantajCevabi,
    isle: ({ db, kullanici, sorgu }) => servis.puantajGetir(db, kullanici, sorgu.ay, sorgu.personel),
  }),
  uc({
    yontem: 'POST', yol: '/ik/puantaj/yaz', yetki: 'ik.devam-yaz', govde: ikPuantajYazGovdesi, cevap: ikPuantajYazCevabi,
    isle: ({ db, kullanici, govde }) => servis.puantajYaz(db, kullanici, govde.gunler),
  }),
  uc({
    yontem: 'POST', yol: '/ik/ayarlar/kaydet', yetki: 'ik.ayar-yaz', govde: ikAyarKaydetGovdesi, cevap: ikAyarCevabi,
    isle: ({ db, kullanici, govde }) => servis.ayarKaydet(db, kullanici, govde.govde, govde.surum),
  }),
  // 1925 a: yeni personelin tek adımda işe alınması (kart, kişi, PIN'li hesap, giriş kartı). Rol sınırı Kişiler'de, sunucuda.
  uc({
    yontem: 'POST', yol: '/ik/personel/:kimlik/ise-al', yetki: 'ik.hesap-ac', parametre: ikKimlikParametresi, govde: ikIseAlGovdesi, cevap: ikIseAlCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.iseAl(db, kullanici, parametre.kimlik, govde.govde, govde.rolId, govde.kartNo),
  }),
  uc({ yontem: 'GET', yol: '/ik/hesap-rolleri', yetki: 'ik.hesap-ac', cevap: ikHesapRolleriCevabi, isle: ({ db }) => servis.hesapRolleri(db) }),
  uc({ yontem: 'GET', yol: '/ik/departman-butceleri', yetki: 'ik.oku', cevap: ikDepartmanButceleriCevabi, isle: ({ db }) => servis.departmanButceleri(db) }),
  uc({
    yontem: 'GET', yol: '/ik/istasyon-uyumsuzluklari', yetki: 'ik.oku', cevap: ikIstasyonUyumsuzluklariCevabi,
    isle: ({ db, kullanici }) => servis.istasyonUyumsuzluklari(db, kullanici),
  }),
  uc({
    yontem: 'GET', yol: '/ik/giris-kartlari', yetki: 'ik.personel-yaz', cevap: ikGirisKartlariCevabi,
    isle: ({ db, kullanici }) => servis.girisKartlari(db, kullanici),
  }),
  // Personel giriş kartı (1902 b, 1903 b): yalnız İK personel yazan eşleştirir, verir ve kaldırır; Nizamiye'de bu yol yoktur.
  uc({
    yontem: 'GET', yol: '/ik/giris-karti/:kisiId', yetki: 'ik.personel-yaz', parametre: girisKartiParametresi, cevap: girisKartiCevabi,
    isle: ({ db, kullanici, parametre }) => servis.girisKarti(db, kullanici, parametre.kisiId),
  }),
  uc({
    yontem: 'POST', yol: '/ik/giris-karti/:kisiId', yetki: 'ik.personel-yaz', parametre: girisKartiParametresi, govde: girisKartiVerGovdesi,
    cevap: girisKartiCevabi, isle: ({ db, kullanici, parametre, govde }) => servis.girisKartiVer(db, kullanici, parametre.kisiId, govde.kartNo),
  }),
  uc({
    yontem: 'POST', yol: '/ik/giris-karti/:kisiId/kaldir', yetki: 'ik.personel-yaz', parametre: girisKartiParametresi, govde: girisKartiKaldirGovdesi,
    cevap: girisKartiCevabi, isle: ({ db, kullanici, parametre, govde }) => servis.girisKartiKaldir(db, kullanici, parametre.kisiId, govde.surum),
  }),
];
