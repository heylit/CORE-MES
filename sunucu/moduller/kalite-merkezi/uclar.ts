import { ikiliCevap, uc } from '#cekirdek/uc.ts';
import type { Uc } from '#cekirdek/uc.ts';
import {
  kmBelgeParametresi, kmDegisiklikCevabi, kmDegisiklikSorgusu, kmDosyaBaglaGovdesi, kmDosyaCevabi, kmDosyaParametresi,
  kmEmirKaynaklariCevabi, kmEslesmeSayimiCevabi, kmParcaKaynaklariCevabi, kmParcaKaynaklariSorgusu,
  kmHataliBekleyenCevabi, kmHataliKararCevabi, kmHataliKararGovdesi, kmHataliParametresi,
  kmGirisBekleyenCevabi, kmFasonParametresi, kmFasonGkkKararGovdesi, kmFasonGkkKararCevabi, kmKaynaktaMuayeneOnayGovdesi, kmKaynaktaMuayeneOnayCevabi, kmGirisKayitlariCevabi, kmGirisKayitlariSorgusu, kmGirisCevabi, kmGirisGkkGovdesi, kmGirisKararGovdesi, kmGirisParametresi,
  kmGeriYukleCevabi, kmGeriYukleGovdesi, kmGecmisCevabi, kmIlkParcaBekleyenCevabi, kmIlkParcaCevabi, kmIlkParcaGovdesi, kmIlkParcaParametresi, kmKarantinaKonumlariCevabi, kmKarantinaPartileriCevabi, kmKimlikCevabi, kmOlcuAletleriCevabi, kmOnayGeriAlGovdesi, kmOnaylaCevabi, kmOnaylaGovdesi, kmOzetCevabi, kmSilGovdesi, kmSurumCevabi, kmTamamCevabi, kmTedarikciFirmalariCevabi, kmYazGovdesi,
} from '#paylasilan/sozlesme/kalite-merkezi.ts';
import * as servis from './servis.ts';
import * as fasonGiris from './fason-giris.ts';
import {
  kmBalonlarGovdesi, kmGruplarGovdesi, kmKarakteristiklerGovdesi, kmKontrolTablosuGovdesi, kmMerkezBelgeleriCevabi, kmMerkezBelgeSorgusu, kmIlkParcaKaynagiCevabi, kmNumuneCevabi, kmNumunePlaniGecmisiCevabi, kmNumuneIsteGovdesi, kmNumuneKarariGovdesi, kmNumunePlaniCevabi, kmNumunePlaniGovdesi, kmNumunelerCevabi,
  kmOlcumGovdesi, kmOlcumlerCevabi, kmResimCevabi, kmResimEkleGovdesi, kmStudyoEmirParametresi, kmStudyoNumuneParametresi, kmStudyoOzetleriCevabi, kmStudyoParcaCevabi, kmPfmeaCevabi, kmKontrolPlaniYayinlaGovdesi, kmStudyoEsitlemeCevabi, kmPlanKopyalaGovdesi,
  kmStudyoParcaParametresi, kmStudyoPlanParametresi, kmStudyoResimParametresi, kmSurumGovdesi, kmBalonCevabi, kmBalonYeriGovdesi, kmStudyoBalonParametresi,
} from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import * as studyo from './studyo.ts';
import { ROTA_OKUMA_ISLEMLERI } from '../rota/disari.ts';
import { kmCmmOnizlemeCevabi, kmCmmOnizleGovdesi, kmCmmPlaniCevabi, kmCmmYazCevabi, kmCmmYazGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-cmm.ts';
import * as cmm from './cmm.ts';
import {
  kmKategoriKarariCevabi, kmKategoriKarariGovdesi, kmKategoriOnaylariCevabi, kmKategoriOnayiSorgusu, kmTedarikciOnayiCevabi, kmTedarikciOnayiGovdesi,
  kmTedarikciOnaylariCevabi,
} from '#paylasilan/sozlesme/kalite-merkezi-kategori-onayi.ts';
import * as kategoriOnayi from './kategori-onayi/servis.ts';
import {
  kmMsaCalismaCevabi, kmMsaCevabi, kmMsaGovdesi, kmMsaKaldirCevabi, kmMsaKaldirGovdesi, kmMsaParametresi, kmMsaSorgusu,
} from '#paylasilan/sozlesme/kalite-merkezi-msa.ts';
import * as msa from './msa/servis.ts';
import { kmYeterlilikCevabi, kmYeterlilikSorgusu } from '#paylasilan/sozlesme/kalite-merkezi-yeterlilik.ts';
import * as yeterlilik from './yeterlilik/servis.ts';
import {
  ppapAcGovdesi, ppapAdayCevabi, ppapDosyaCevabi, ppapDosyaParametresi, ppapIcerikCevabi, ppapListeCevabi, ppapListeSorgusu, ppapOgeGovdesi, ppapOgeParametresi,
  ppapEkGovdesi, ppapEkKaldirGovdesi, ppapEkParametresi, ppapPswGovdesi, ppapSecimGovdesi, ppapSeviyeGovdesi,
} from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import * as ppap from './ppap/servis.ts';

// Uygulamanın yerel sunucu sözleşmesinin (sunucu.py: sync, doc, files, restore) TMI karşılığı. Okuma tek akıştan, yazma
// kayıt başına; kural sunucudadır (değişiklik izi yalnız eklenir), kaydın içeriği uygulamanındır.
// Hazırlık'ı açan Arkon işlemleri (arkon uclar.ts HAZIRLIK_MADDESI_OKUMA ile aynı; istemcide kalite-merkezi/disari.ts KM_PARCA_OKUMA).
const KM_PARCA_HAZIRLIK_ISLEMLERI = ['arkon.hazirlik', 'arkon.planlama', 'arkon.yonetici'] as const;

export const uclar: Uc[] = [
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/degisiklikler',
    yetki: 'kalite-merkezi.oku',
    sorgu: kmDegisiklikSorgusu,
    cevap: kmDegisiklikCevabi,
    isle: ({ db, kullanici, sorgu }) => servis.kisiDegisiklikleri(db, kullanici, sorgu.sonra),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/olcu-aletleri',
    // 329 a: cihaz listesinin kaynağı Kalibrasyondur; uygulamanın okuma işlemiyle açılır, yazma ucu yoktur.
    yetki: 'kalite-merkezi.oku',
    cevap: kmOlcuAletleriCevabi,
    isle: ({ db }) => servis.olcuAletleri(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/kimlik',
    yetki: 'kalite-merkezi.oku',
    cevap: kmKimlikCevabi,
    isle: ({ db, kullanici }) => servis.kimlik(db, kullanici),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ozet',
    yetki: 'kalite-merkezi.oku',
    cevap: kmOzetCevabi,
    isle: ({ db }) => servis.ozet(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/kayitlar/:koleksiyon/:kimlik/yaz',
    yetki: 'kalite-merkezi.yaz',
    parametre: kmBelgeParametresi,
    govde: kmYazGovdesi,
    cevap: kmSurumCevabi,
    // Kaydın içeriği (fotoğraflar dahil) deftere kopyalanmaz; kayıt adresle, beklenen sürüm seçimle kalır (kullanıcı kararı 16.10.2026).
    denetim: 'govdesiz',
    denetimOzeti: (g) => ({ surum: g.surum }),
    isle: ({ db, kullanici, parametre, govde }) => servis.yaz(db, kullanici, parametre.koleksiyon, parametre.kimlik, govde.govde, govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/kayitlar/:koleksiyon/:kimlik/onayla',
    yetki: 'kalite-merkezi.onayla',
    parametre: kmBelgeParametresi,
    govde: kmOnaylaGovdesi,
    cevap: kmOnaylaCevabi,
    // Onaylanan içerik deftere tam girer: neyin onaylandığı ve kapandığı izlenir (kayıt yazmanın gövdesiz kararı onay ucunu kapsamaz).
    isle: ({ db, kullanici, parametre, govde }) =>
      servis.onayla(db, kullanici, parametre.koleksiyon, parametre.kimlik, govde.govde, govde.surum, govde.karantinaHedefKonumId, govde.serbestMiktarlar),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ncr/:kimlik/karantina-partileri',
    // Miktarı kapanışı yapan seçer (320 a); liste onay yetkisiyle açılır.
    yetki: 'kalite-merkezi.onayla',
    parametre: kmDosyaParametresi,
    cevap: kmKarantinaPartileriCevabi,
    isle: ({ db, parametre }) => servis.karantinaPartileri(db, parametre.kimlik),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/tedarikci-firmalari',
    // 236 a: tedarikçi kaydının firma seçicisi. Tedarikçi kaydını onay yetkisi olan yazar; liste de onunla açılır.
    yetki: 'kalite-merkezi.onayla',
    cevap: kmTedarikciFirmalariCevabi,
    isle: async ({ db }) => ({ firmalar: await servis.tedarikciFirmaSecenekleri(db) }),
  }),
  // 2466 (2461-2 a): tedarikçinin kategori başına Kalite kararı. Tedarikçi kaydını yazan onay yetkisi kararı da verir; ekranı da o açar.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/kategori-onaylari',
    yetki: 'kalite-merkezi.onayla',
    sorgu: kmKategoriOnayiSorgusu,
    cevap: kmKategoriOnaylariCevabi,
    isle: ({ db, sorgu }) => kategoriOnayi.ekran(db, sorgu.firmaId),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/kategori-onaylari/karar',
    yetki: 'kalite-merkezi.onayla',
    govde: kmKategoriKarariGovdesi,
    cevap: kmKategoriKarariCevabi,
    isle: ({ db, kullanici, govde }) => kategoriOnayi.kararVer(db, kullanici, govde),
  }),
  // 3279-2 a: şirket dışı onaylar (müşteri, diğer); yazan ve okuyan kategori kararıyla aynı onay yetkisi (yeni işlem yok).
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/tedarikci-onaylari',
    yetki: 'kalite-merkezi.onayla',
    sorgu: kmKategoriOnayiSorgusu,
    cevap: kmTedarikciOnaylariCevabi,
    isle: ({ db, sorgu }) => kategoriOnayi.digerOnaylariEkran(db, sorgu.firmaId),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/tedarikci-onaylari/kaydet',
    yetki: 'kalite-merkezi.onayla',
    govde: kmTedarikciOnayiGovdesi,
    cevap: kmTedarikciOnayiCevabi,
    isle: ({ db, kullanici, govde }) => kategoriOnayi.digerOnayKaydet(db, kullanici, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/emir-kaynaklari',
    // 592 B1 c: iş emri ve siparişler sahiplerinden okunur; kaydı gören herkes görür (eski kendi listesi gibi).
    yetki: 'kalite-merkezi.oku',
    cevap: kmEmirKaynaklariCevabi,
    isle: ({ db }) => servis.emirKaynaklari(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/parca-kaynaklari',
    // 592 B2 a: parça numarası ve adı Malzemeler'den; kartın kalite alanlarını yazmayan da adı görür.
    yetki: 'kalite-merkezi.oku',
    sorgu: kmParcaKaynaklariSorgusu,
    cevap: kmParcaKaynaklariCevabi,
    isle: ({ db, sorgu }) => servis.parcaKaynaklari(db, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/eslesme-sayimi',
    // 592 B3 c: eşleşmeyen eski kayıtların listesi silme kararına girdidir; onay yetkisiyle açılır.
    yetki: 'kalite-merkezi.onayla',
    cevap: kmEslesmeSayimiCevabi,
    isle: ({ db }) => servis.eslesmeSayimi(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/karantina-konumlari',
    // Seçimi NCR'yi kapatan yapar; liste onay yetkisiyle açılır.
    yetki: 'kalite-merkezi.onayla',
    cevap: kmKarantinaKonumlariCevabi,
    isle: async ({ db }) => ({ konumlar: await servis.karantinaHedefKonumlari(db) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ilk-parca/bekleyenler',
    // Karar ucuyla aynı yetki: kararı verebilen kişi bekleyenleri görür (325 a).
    yetki: 'kalite-merkezi.onayla',
    cevap: kmIlkParcaBekleyenCevabi,
    isle: ({ db }) => servis.ilkParcaBekleyenListesi(db),
  }),
  // Hatalı parça (1034, 1038 a): terminalde ayrılan parçanın kararı ilk parça kararıyla aynı yetkidedir; bekleyenleri kararı veren görür.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/hatali/bekleyenler',
    yetki: 'kalite-merkezi.onayla',
    cevap: kmHataliBekleyenCevabi,
    isle: ({ db }) => servis.hataliBekleyenListesi(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/hatali/:kayitId/karar',
    yetki: 'kalite-merkezi.onayla',
    // Karar bir kezdir; cevabı kaybolan isteğin yinelemesi çakışma yerine ilk cevabı alsın.
    tekrarKorumali: true,
    parametre: kmHataliParametresi,
    govde: kmHataliKararGovdesi,
    cevap: kmHataliKararCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.hataliKarari(db, kullanici, parametre.kayitId, govde),
  }),
  // Giriş kontrolü (1246; 1251 a, 1252, 1253 a): satın alma lotunun GKK'sı ve hatalının kalite kararı hatalı parça kararıyla aynı yetkidedir.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/giris/bekleyenler',
    yetki: 'kalite-merkezi.onayla',
    cevap: kmGirisBekleyenCevabi,
    isle: ({ db }) => servis.girisBekleyenListesi(db),
  }),
  // 3117: GKK listesinin Yapılan sekmesi ve GKK formu; bekleyenlerle aynı yetki (GKK'yı veren kişi).
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/giris/kayitlar',
    yetki: 'kalite-merkezi.onayla',
    sorgu: kmGirisKayitlariSorgusu,
    cevap: kmGirisKayitlariCevabi,
    isle: ({ db, sorgu }) => servis.girisKayitlariListesi(db, sorgu),
  }),
  // 3809: fason dönüşünün GKK'sı (adet bazında, parça parça) ve kaynağında muayene onayı; giriş kontrolüyle aynı yetki.
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/giris/fason/:isEmriId/karar',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmFasonParametresi,
    govde: kmFasonGkkKararGovdesi,
    cevap: kmFasonGkkKararCevabi,
    isle: ({ db, kullanici, parametre, govde }) => fasonGiris.fasonGkkKarariVer(db, kullanici, parametre.isEmriId, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/kaynakta-muayene/:isEmriId/onay',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmFasonParametresi,
    govde: kmKaynaktaMuayeneOnayGovdesi,
    cevap: kmKaynaktaMuayeneOnayCevabi,
    isle: ({ db, kullanici, parametre, govde }) => fasonGiris.kaynaktaMuayeneOnayVer(db, kullanici, parametre.isEmriId, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/giris/:malKabulSatirId',
    yetki: 'kalite-merkezi.onayla',
    parametre: kmGirisParametresi,
    cevap: kmGirisCevabi,
    isle: ({ db, parametre }) => servis.girisKaydiOku(db, parametre.malKabulSatirId),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/giris/:malKabulSatirId/gkk',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmGirisParametresi,
    govde: kmGirisGkkGovdesi,
    cevap: kmGirisCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.girisGkk(db, kullanici, parametre.malKabulSatirId, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/giris/:malKabulSatirId/karar',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmGirisParametresi,
    govde: kmGirisKararGovdesi,
    cevap: kmGirisCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.girisKarari(db, kullanici, parametre.malKabulSatirId, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/kayitlar/:koleksiyon/:kimlik/gecmis',
    yetki: 'kalite-merkezi.oku',
    parametre: kmBelgeParametresi,
    cevap: kmGecmisCevabi,
    isle: ({ db, kullanici, parametre }) => servis.kayitGecmisi(db, kullanici, parametre.koleksiyon, parametre.kimlik),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/ilk-parca/:uretimEmriId/karar',
    // İlk parça kararı kalite onayıdır (denetim #12): operatörün sayımı karar vermez, onay yetkisi olan verir.
    yetki: 'kalite-merkezi.onayla',
    // Her çağrı deftere karar satırı yazar: cevabı kaybolan kararın yinelemesi ikinci satır açmasın.
    tekrarKorumali: true,
    parametre: kmIlkParcaParametresi,
    govde: kmIlkParcaGovdesi,
    cevap: kmIlkParcaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.ilkParcaKarari(db, kullanici.id, parametre.uretimEmriId, govde.karar, govde.isEmriId ?? null),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/formlar/:kimlik/onay-geri-al',
    yetki: 'kalite-merkezi.onayla',
    parametre: kmDosyaParametresi,
    govde: kmOnayGeriAlGovdesi,
    cevap: kmSurumCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.onayGeriAl(db, kullanici, parametre.kimlik, govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/kayitlar/:koleksiyon/:kimlik/sil',
    yetki: 'kalite-merkezi.yaz',
    parametre: kmBelgeParametresi,
    govde: kmSilGovdesi,
    cevap: kmSurumCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.sil(db, kullanici, parametre.koleksiyon, parametre.kimlik, govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/geri-yukle',
    yetki: 'kalite-merkezi.geri-yukle',
    govde: kmGeriYukleGovdesi,
    cevap: kmGeriYukleCevabi,
    denetim: 'govdesiz',
    denetimOzeti: (g) => ({ baslangic: g.baslangic, son: g.son, belge: g.belgeler.length }),
    isle: ({ db, kullanici, govde }) => servis.geriYukle(db, kullanici, govde.baslangic, govde.son, govde.belgeler),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/dosyalar/:kimlik/bagla',
    yetki: 'kalite-merkezi.yaz',
    parametre: kmDosyaParametresi,
    govde: kmDosyaBaglaGovdesi,
    cevap: kmDosyaCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) =>
      servis.dosyaBagi(db, kullanici, parametre.kimlik, govde.ozet, govde.ad, denetimEki),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/dosyalar/:kimlik',
    yetki: 'kalite-merkezi.oku',
    parametre: kmDosyaParametresi,
    cevap: ikiliCevap,
    isle: ({ db, parametre }) => servis.dosyaOku(db, parametre.kimlik),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/dosyalar/:kimlik/sil',
    yetki: 'kalite-merkezi.yaz',
    parametre: kmDosyaParametresi,
    cevap: kmTamamCevabi,
    isle: ({ db, parametre, denetimEki }) => servis.dosyaSil(db, parametre.kimlik, denetimEki),
  }),
  // Stüdyo (595 1 b, 597 a, 600 a): resim, balon ve numune planı okunur; numune ve ölçüm Kalite Merkezi'nde yazılır. Resim alma,
  // kontrol planı ve numune planı kalite onayıdır (603 a: kalite-merkezi.onayla).
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/studyo/parcalar',
    yetki: 'kalite-merkezi.oku',
    cevap: kmStudyoOzetleriCevabi,
    isle: async ({ db }) => ({ parcalar: await studyo.studyoOzetleri(db) }),
  }),
  // 3970 a: kontrol planının PFMEA sütunu parçanın PFMEA zincirlerini canlı okur; yalnız Kalite Merkezi okuyanı (dar yol açılmaz).
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/studyo/parcalar/:malzemeNo/pfmea',
    yetki: 'kalite-merkezi.oku',
    parametre: kmStudyoParcaParametresi,
    cevap: kmPfmeaCevabi,
    isle: ({ db, parametre }) => studyo.parcaPfmeasi(db, parametre.malzemeNo),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/studyo/parcalar/:malzemeNo',
    // 3895 a (dar yol): son kontrol paketini Hazırlık'ta hazırlayan parçanın planını okur; Kalite Merkezi'nin geri kalanı açılmaz.
    yetki: { biri: ['kalite-merkezi.oku', ...KM_PARCA_HAZIRLIK_ISLEMLERI] },
    parametre: kmStudyoParcaParametresi,
    cevap: kmStudyoParcaCevabi,
    isle: ({ db, parametre }) => studyo.studyoParcasi(db, parametre.malzemeNo),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/studyo/resimler/:resimId/dosya',
    yetki: 'kalite-merkezi.oku',
    parametre: kmStudyoResimParametresi,
    cevap: ikiliCevap,
    isle: ({ db, parametre }) => studyo.resimDosyasi(db, parametre.resimId),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/studyo/numuneler',
    yetki: 'kalite-merkezi.oku',
    cevap: kmNumunelerCevabi,
    isle: async ({ db }) => ({ numuneler: await studyo.acikNumuneler(db) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/studyo/numuneler/:numuneId',
    yetki: 'kalite-merkezi.oku',
    parametre: kmStudyoNumuneParametresi,
    cevap: kmNumuneCevabi,
    isle: async ({ db, parametre }) => ({ numune: await studyo.numuneOku(db, parametre.numuneId) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/studyo/emirler/:uretimEmriId/numuneler',
    yetki: 'kalite-merkezi.oku',
    parametre: kmStudyoEmirParametresi,
    cevap: kmNumunelerCevabi,
    isle: async ({ db, parametre }) => ({ numuneler: await studyo.emirNumuneleri(db, parametre.uretimEmriId) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/studyo/emirler/:uretimEmriId/olcumler',
    yetki: 'kalite-merkezi.oku',
    parametre: kmStudyoEmirParametresi,
    cevap: kmOlcumlerCevabi,
    isle: async ({ db, parametre }) => ({ olcumler: await studyo.emirOlcumleri(db, parametre.uretimEmriId) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/studyo/merkez-belgeleri',
    // Seçici resim almanın parçasıdır: alma ile aynı yetki (603 a).
    yetki: 'kalite-merkezi.onayla',
    sorgu: kmMerkezBelgeSorgusu,
    cevap: kmMerkezBelgeleriCevabi,
    isle: async ({ db, sorgu }) => ({
      belgeler: await studyo.merkezBelgeleri(db, sorgu.ara === undefined || sorgu.ara === '' ? null : sorgu.ara, sorgu.malzemeNo ?? null),
    }),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/resimler/:resimId/plani-kopyala',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmStudyoResimParametresi,
    govde: kmPlanKopyalaGovdesi,
    cevap: kmResimCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ resim: await studyo.planKopyala(db, kullanici.id, parametre.resimId, govde) }),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/parcalar/:malzemeNo/esitle',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmStudyoParcaParametresi,
    cevap: kmStudyoEsitlemeCevabi,
    isle: ({ db, kullanici, parametre }) => studyo.merkezdenEsitle(db, kullanici.id, parametre.malzemeNo),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/resimler/al',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    govde: kmResimEkleGovdesi,
    cevap: kmResimCevabi,
    isle: async ({ db, kullanici, govde }) => ({ resim: await studyo.resimMerkezdenEkle(db, kullanici.id, govde) }),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/resimler/:resimId/kaldir',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmStudyoResimParametresi,
    govde: kmSurumGovdesi,
    cevap: kmResimCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ resim: await studyo.resimKaldir(db, kullanici.id, parametre.resimId, govde.surum) }),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/resimler/:resimId/balonlar',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmStudyoResimParametresi,
    govde: kmBalonlarGovdesi,
    cevap: kmResimCevabi,
    isle: async ({ db, kullanici, parametre, govde }) =>
      ({ resim: await studyo.balonPlaniYaz(db, kullanici.id, parametre.resimId, govde.surum, govde.balonlar) }),
  }),
  // 3693: balon grupları ve operasyon ataması; planı yazan işlemle aynı yetki.
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/resimler/:resimId/gruplar',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmStudyoResimParametresi,
    govde: kmGruplarGovdesi,
    cevap: kmResimCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ resim: await studyo.gruplariYaz(db, kullanici.id, parametre.resimId, govde) }),
  }),
  // 3848-1: karakteristik matrisi (sınıf ve oluşturan operasyon); planı yazan işlemle aynı yetki.
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/resimler/:resimId/karakteristikler',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmStudyoResimParametresi,
    govde: kmKarakteristiklerGovdesi,
    cevap: kmResimCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ resim: await studyo.karakteristikleriYaz(db, kullanici.id, parametre.resimId, govde) }),
  }),
  // 3848-5: proses yeterliliği tablosu için resmin balon başına sayısal ölçümleri; hesap istemcide (SPC kuralı), yazma yok.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/yeterlilik',
    yetki: 'kalite-merkezi.oku',
    sorgu: kmYeterlilikSorgusu,
    cevap: kmYeterlilikCevabi,
    isle: ({ db, sorgu }) => yeterlilik.resimYeterliligi(db, sorgu.resimId),
  }),
  // 3848-4: MSA (GRR) çalışmaları resim başına okunur; kontrol planını yazan onay yetkisi yazar (yeni işlem yok).
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/msa',
    yetki: 'kalite-merkezi.oku',
    sorgu: kmMsaSorgusu,
    cevap: kmMsaCevabi,
    isle: ({ db, sorgu }) => msa.resimCalismalari(db, sorgu.resimId),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/msa/calismalar',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    govde: kmMsaGovdesi,
    cevap: kmMsaCalismaCevabi,
    isle: async ({ db, kullanici, govde }) => ({ calisma: await msa.calismaKaydet(db, kullanici.id, govde, null) }),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/msa/calismalar/:calismaId/kaydet',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmMsaParametresi,
    govde: kmMsaGovdesi,
    cevap: kmMsaCalismaCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ calisma: await msa.calismaKaydet(db, kullanici.id, govde, parametre.calismaId) }),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/msa/calismalar/:calismaId/kaldir',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmMsaParametresi,
    govde: kmMsaKaldirGovdesi,
    cevap: kmMsaKaldirCevabi,
    isle: ({ db, kullanici, parametre, govde }) => msa.calismaKaldir(db, kullanici.id, parametre.calismaId, govde.surum),
  }),
  // 3848-3: kontrol planı tablosunun aşaması ve tepki planı; planı yazan işlemle aynı yetki.
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/resimler/:resimId/kontrol-tablosu',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmStudyoResimParametresi,
    govde: kmKontrolTablosuGovdesi,
    cevap: kmResimCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ resim: await studyo.kontrolTablosunuYaz(db, kullanici.id, parametre.resimId, govde) }),
  }),
  // 3998-4: kontrol planı yayını (donmuş revizyon); tabloyu yazan işlemle aynı yetki.
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/resimler/:resimId/kontrol-plani/yayinla',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmStudyoResimParametresi,
    govde: kmKontrolPlaniYayinlaGovdesi,
    cevap: kmResimCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ resim: await studyo.kontrolPlaniniYayinla(db, kullanici.id, parametre.resimId, govde) }),
  }),
  // Balonun yeri planı yeniden yazmadan değişir (913 a); planı yazan işlemle aynı yetki.
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/balonlar/:balonId/yer',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmStudyoBalonParametresi,
    govde: kmBalonYeriGovdesi,
    cevap: kmBalonCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ balon: await studyo.balonYeriYaz(db, kullanici.id, parametre.balonId, govde) }),
  }),
  // 3689-2: rota ekranı ilk parçanın kaynağını gösterir; rotayı okuyan da görür (yalnız op başına açık/kapalı ve sürüm).
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ilk-parca/:malzemeNo',
    yetki: { biri: ['kalite-merkezi.oku', ...ROTA_OKUMA_ISLEMLERI] },
    parametre: kmStudyoParcaParametresi,
    cevap: kmIlkParcaKaynagiCevabi,
    isle: async ({ db, parametre }) => studyo.ilkParcaOzeti(db, parametre.malzemeNo),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/studyo/parcalar/:malzemeNo/numune-planlari/:opNo/gecmis',
    yetki: 'kalite-merkezi.oku',
    parametre: kmStudyoPlanParametresi,
    cevap: kmNumunePlaniGecmisiCevabi,
    isle: async ({ db, parametre }) => studyo.numunePlaniGecmisi(db, parametre.malzemeNo, parametre.opNo),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/parcalar/:malzemeNo/numune-planlari/:opNo',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmStudyoPlanParametresi,
    govde: kmNumunePlaniGovdesi,
    cevap: kmNumunePlaniCevabi,
    isle: async ({ db, kullanici, parametre, govde }) =>
      ({ plan: await studyo.numunePlaniYaz(db, kullanici.id, parametre.malzemeNo, parametre.opNo, govde.surum, govde.kurallar) }),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/numuneler/iste',
    yetki: 'kalite-merkezi.yaz',
    // Her çağrı yeni numune açar: cevabı kaybolan isteğin yinelemesi ikinci numune açmasın.
    tekrarKorumali: true,
    govde: kmNumuneIsteGovdesi,
    cevap: kmNumuneCevabi,
    isle: async ({ db, kullanici, govde }) => ({ numune: await studyo.numuneIste(db, kullanici.id, govde) }),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/olcumler/yaz',
    yetki: 'kalite-merkezi.yaz',
    tekrarKorumali: true,
    govde: kmOlcumGovdesi,
    cevap: kmOlcumlerCevabi,
    isle: async ({ db, kullanici, govde }) => ({ olcumler: await studyo.olcumYaz(db, kullanici.id, 'kalite', govde) }),
  }),
  // CMM sonuç dönüşü (1439 a): önizleme yazmaz (okuma yetkisi); yazma elle ölçüm girişiyle aynı işlemdir, kaynak `cmm`.
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/olcumler/cmm-onizle',
    yetki: 'kalite-merkezi.oku',
    // 1450 a: dosya metni deftere girmez.
    denetim: 'govdesiz',
    denetimOzeti: (g) => ({ uretimEmriId: g.uretimEmriId, resimId: g.resimId }),
    govde: kmCmmOnizleGovdesi,
    cevap: kmCmmOnizlemeCevabi,
    isle: ({ db, govde }) => cmm.cmmOnizle(db, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/olcumler/cmm-yaz',
    yetki: 'kalite-merkezi.yaz',
    tekrarKorumali: true,
    denetim: 'govdesiz',
    denetimOzeti: (g) => ({ uretimEmriId: g.uretimEmriId, resimId: g.resimId, resimSurumu: g.resimSurumu, numuneId: g.numuneId ?? null, onaylanan: g.onaylananlar.length }),
    govde: kmCmmYazGovdesi,
    cevap: kmCmmYazCevabi,
    isle: ({ db, kullanici, govde }) => cmm.cmmYaz(db, kullanici.id, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/studyo/resimler/:resimId/cmm-plani',
    yetki: 'kalite-merkezi.oku',
    parametre: kmStudyoResimParametresi,
    cevap: kmCmmPlaniCevabi,
    isle: ({ db, parametre }) => cmm.cmmPlani(db, parametre.resimId),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/studyo/numuneler/:numuneId/karar',
    // Numune kararı kalite onayıdır (600 a): ilk parça kararıyla aynı yetki.
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmStudyoNumuneParametresi,
    govde: kmNumuneKarariGovdesi,
    cevap: kmNumuneCevabi,
    isle: async ({ db, kullanici, parametre, govde }) =>
      ({ numune: (await servis.numuneKarariVer(db, kullanici, parametre.numuneId, govde.karar, govde.not ?? null)).numune }),
  }),
  // 3975-1: PPAP dosyası. Okuma herkese; açma, seviye ve öğe işareti kalite kaydı yazanın; PSW durumu kalite onayında.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ppap',
    yetki: 'kalite-merkezi.oku',
    sorgu: ppapListeSorgusu,
    cevap: ppapListeCevabi,
    isle: ({ db, sorgu }) => ppap.liste(db, sorgu.malzemeNo ?? null),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ppap/adaylar',
    yetki: 'kalite-merkezi.oku',
    cevap: ppapAdayCevabi,
    isle: ({ db }) => ppap.adaylar(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ppap/:id',
    yetki: 'kalite-merkezi.oku',
    parametre: ppapDosyaParametresi,
    cevap: ppapDosyaCevabi,
    isle: ({ db, parametre }) => ppap.dosyaOku(db, parametre.id),
  }),
  // 4206 D1a: öğe ayrıntısında o adımın gerçek verisi; dosyayı okuyan okur.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ppap/:id/ogeler/:oge/icerik',
    yetki: 'kalite-merkezi.oku',
    parametre: ppapOgeParametresi,
    cevap: ppapIcerikCevabi,
    isle: ({ db, parametre }) => ppap.ogeIcerigi(db, parametre.id, parametre.oge),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/ppap',
    yetki: 'kalite-merkezi.yaz',
    tekrarKorumali: true,
    govde: ppapAcGovdesi,
    cevap: ppapDosyaCevabi,
    isle: ({ db, kullanici, govde }) => ppap.dosyaAc(db, kullanici.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/ppap/:id/seviye',
    yetki: 'kalite-merkezi.yaz',
    tekrarKorumali: true,
    parametre: ppapDosyaParametresi,
    govde: ppapSeviyeGovdesi,
    cevap: ppapDosyaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => ppap.seviyeYaz(db, kullanici.id, parametre.id, govde.seviye, govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/ppap/:id/ogeler/:oge',
    yetki: 'kalite-merkezi.yaz',
    tekrarKorumali: true,
    parametre: ppapOgeParametresi,
    govde: ppapOgeGovdesi,
    cevap: ppapDosyaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => ppap.ogeYaz(db, kullanici.id, parametre.id, parametre.oge, govde),
  }),
  // 4206 D1b: pakete girecek kaynak (7 yayın, 9 numuneler); seçim dosyanın içeriğidir, öğe işareti gibi yazılır.
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/ppap/:id/ogeler/:oge/secim',
    yetki: 'kalite-merkezi.yaz',
    tekrarKorumali: true,
    parametre: ppapOgeParametresi,
    govde: ppapSecimGovdesi,
    cevap: ppapIcerikCevabi,
    isle: ({ db, kullanici, parametre, govde }) => ppap.secimYaz(db, kullanici.id, parametre.id, parametre.oge, govde),
  }),
  // 4206 D2c: ek öğelerinin kanıt dosyaları. İçerik önce çekirdek dosya şeridiyle yüklenir; bağ yalnız bu uçtan kurulur ve kaldırılır.
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/ppap/:id/ogeler/:oge/ekler',
    yetki: 'kalite-merkezi.yaz',
    tekrarKorumali: true,
    parametre: ppapOgeParametresi,
    govde: ppapEkGovdesi,
    cevap: ppapIcerikCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => ppap.ekBagla(db, kullanici, parametre.id, parametre.oge, govde, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/ppap/:id/ogeler/:oge/ekler/:ozet/kaldir',
    yetki: 'kalite-merkezi.yaz',
    tekrarKorumali: true,
    parametre: ppapEkParametresi,
    govde: ppapEkKaldirGovdesi,
    cevap: ppapIcerikCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) =>
      ppap.ekKaldir(db, kullanici.id, parametre.id, parametre.oge, parametre.ozet, govde.surum, denetimEki),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ppap/:id/ogeler/:oge/ekler/:ozet',
    yetki: 'kalite-merkezi.oku',
    parametre: ppapEkParametresi,
    cevap: ikiliCevap,
    isle: ({ db, parametre }) => ppap.ekOku(db, parametre.id, parametre.oge, parametre.ozet),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/ppap/:id/psw',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: ppapDosyaParametresi,
    govde: ppapPswGovdesi,
    cevap: ppapDosyaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => ppap.pswYaz(db, kullanici.id, parametre.id, govde.durum, govde.surum),
  }),
];
