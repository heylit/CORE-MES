import { ikiliCevap, uc } from '#cekirdek/uc.ts';
import type { Uc } from '#cekirdek/uc.ts';
import {
  kmBelgeParametresi, kmDegisiklikCevabi, kmDegisiklikSorgusu, kmDosyaBaglaGovdesi, kmDosyaCevabi, kmDofKapatGovdesi, kmDosyaParametresi,
  kmEmirKaynaklariCevabi, kmEslesmeSayimiCevabi, kmParcaKaynaklariCevabi, kmParcaKaynaklariSorgusu,
  kmHataliBekleyenCevabi, kmHataliIncelemeCevabi, kmHataliIncelemeGovdesi, kmHataliKararCevabi, kmHataliKararGovdesi, kmHataliParametresi,
  kmGirisBekleyenCevabi, kmFasonParametresi, kmFasonGkkKararGovdesi, kmFasonGkkKararCevabi, kmFasonGkkOzetiCevabi, kmKaynaktaMuayeneOnayGovdesi, kmKaynaktaMuayeneOnayCevabi, kmGirisKayitlariCevabi, kmKararOzetleriCevabi, kmTedarikciHataliParcaCevabi, kmGirisKayitlariSorgusu, kmGirisCevabi, kmGirisGkkGovdesi, kmGirisKararGovdesi, kmIadeKarariGovdesi, kmIadeYenidenKontrolGovdesi, kmGirisParametresi, kmGirisPdfSorgusu, kmGkkBosFormParametresi,
  kmGecmisCevabi, kmIlkParcaBekleyenCevabi, kmIlkParcaCevabi, kmIlkParcaGovdesi, kmIlkParcaParametresi, kmKarantinaKonumlariCevabi, kmKarantinaPartileriCevabi, kmKirmiziKalanlarCevabi, kmUygunsuzlukEtiketleriCevabi, kmKimlikCevabi, kmOlcuAletleriCevabi, kmOnayGeriAlGovdesi, kmOnaylaCevabi, kmOnaylaGovdesi, kmOzetCevabi, kmSilGovdesi, kmSurumCevabi, kmTamamCevabi, kmTedarikciFirmalariCevabi, kmYazGovdesi,
} from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { kmIlkParcaOlculeriCevabi, kmIlkParcaOlculeriParametresi, kmIlkParcaOlculeriSorgusu, kmOlcumIsiCevabi, kmOlcumIsiParametresi, kmOlcumIsleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import { kmAletEtkileriCevabi, kmAletEtkisiCevabi, kmAletEtkisiKapatGovdesi, kmAletEtkisiParametresi } from '#paylasilan/sozlesme/kalite-merkezi-alet-etkisi.ts';
import {
  kmAyirmaAyrintisi, kmAyirmaKarariCevabi, kmAyirmaKarariGovdesi, kmAyirmalarCevabi, kmAyirmaOnizlemeSorgusu, kmAyirmaOnizlemesi, kmAyirmaParametresi, kmYenidenAyirGovdesi,
} from '#paylasilan/sozlesme/kalite-merkezi-ayirma.ts';
import { kmCevapBekleyenlerCevabi, kmOlcumCevabiGovdesi, kmOlcumCevabiParametresi, kmOlcumCevabiSonucu } from '#paylasilan/sozlesme/kalite-merkezi-olcum-cevabi.ts';
import {
  kmEmirKaliteListesi, kmEmirKaliteParametresi, kmEmirKaliteSorgusu, kmEmirKalitesi, kmParcaOlcumleriCevabi, kmEmirPlani, kmEmirPlaniGovdesi, kmLotYenidenBaslatCevabi, kmLotYenidenBaslatGovdesi, kmParcaOlcumleriParametresi, kmParcaOlcumleriSorgusu,
} from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import * as aletEtkisi from './alet-etkisi/servis.ts';
import { emirKaliteListesi, emirKalitesi, parcaninOlcumleri } from './emir-kalitesi/servis.ts';
import { emirPlaniOku, emirPlaniYaz } from './emir-plani/servis.ts';
import * as faiBelgesi from './belge-kaydi/fai.ts';
import * as belgeKaydi from './belge-kaydi/servis.ts';
import * as uygunlukBelgesi from './belge-kaydi/uygunluk.ts';
import { kmBelgeCikarCevabi, kmBelgeCikarGovdesi, kmBelgeEmriParametresi, kmCikanBelgeParametresi, kmFaiCevabi, kmFaiCikarGovdesi, kmFaiSorgusu, kmOlcumRaporuCevabi, kmUygunlukCevabi, kmUygunlukCikarGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { ayirmaKarari } from './ayirma/karar.ts';
import { etiketleriyle, girisEtiketiyle, uygunsuzlukEtiketleri } from './karar-etiketi/servis.ts';
import * as ayirma from './ayirma/servis.ts';
import * as olcumCevabi from './olcum-cevabi/servis.ts';
import { kararOzetleri } from './karar-ozetleri/servis.ts';
import { tedarikciHataliParcalari } from '../musteri-tedarikci/disari.ts';
import * as olcumIsleri from './olcum-isleri/servis.ts';
import * as servis from './servis.ts';
import * as fasonGiris from './fason-giris.ts';
import * as iadeKarari from './iade-karari.ts';
import { gkkBosFormDosyasi, gkkFormuDosyasi } from './gkk-formu-pdf.ts';
import { hataliFormuDosyasi } from './hatali-formu-pdf.ts';
import * as hataliKurul from './hatali-kurul/servis.ts';
import { kmHataliKurulu, kmKurulDosyasiParametresi, kmKurulGerekceGovdesi, kmKurulImzaCevabi, kmKurulImzaGovdesi, kmKurullarCevabi, kmKurullarSorgusu, kmKurulParametresi, kmKurulTamamCevabi } from '#paylasilan/sozlesme/kalite-merkezi-kurul.ts';
import { gkkOrtakDosyayaYazmayiDene } from './gkk-ortak-dosya.ts';
import {
  kmBalonlarGovdesi, kmGruplarGovdesi, kmKarakteristiklerGovdesi, kmKontrolTablosuGovdesi, kmMerkezBelgeleriCevabi, kmMerkezBelgeSorgusu, kmIlkParcaKaynagiCevabi, kmNumuneCevabi, kmNumunePlaniGecmisiCevabi, kmNumuneIsteGovdesi, kmNumuneKarariGovdesi, kmNumunePlaniCevabi, kmNumunePlaniGovdesi, kmNumunelerCevabi,
  kmOlcumGovdesi, kmOlcumlerCevabi, kmResimCevabi, kmResimEkleGovdesi, kmStudyoEmirParametresi, kmStudyoNumuneParametresi, kmStudyoOzetleriCevabi, kmStudyoParcaCevabi, kmPfmeaCevabi, kmKontrolPlaniYayinlaGovdesi, kmStudyoEsitlemeCevabi, kmPlanKopyalaGovdesi,
  kmStudyoParcaParametresi, kmStudyoPlanParametresi, kmStudyoResimParametresi, kmSurumGovdesi, kmBalonCevabi, kmBalonYeriGovdesi, kmStudyoBalonParametresi,
} from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import * as studyo from './studyo.ts';
import { ROTA_OKUMA_ISLEMLERI } from '../rota/disari.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kmCmmOnizlemeCevabi, kmCmmOnizleGovdesi, kmCmmPlaniCevabi, kmCmmYazCevabi, kmCmmYazGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-cmm.ts';
import * as cmm from './cmm.ts';
import {
  kmKategoriKarariCevabi, kmKategoriKarariGovdesi, kmKategoriOnaylariCevabi, kmKategoriOnayiSorgusu, kmTedarikciOnayiCevabi, kmTedarikciOnayiGovdesi,
  kmTedarikciOnaylariCevabi,
} from '#paylasilan/sozlesme/kalite-merkezi-kategori-onayi.ts';
import * as kategoriOnayi from './kategori-onayi/servis.ts';
import * as tdKaliteBilgisi from './td-kalite-bilgisi/servis.ts';
import { kmKaliteBilgisiCevabi, kmKaliteBilgisiGovdesi, kmKaliteBilgisiParametresi } from '#paylasilan/sozlesme/kalite-merkezi-td-kalite-bilgisi.ts';
import {
  tdAcCevabi, tdAyrintiCevabi, tdBelgeCevabi, tdBelgeGovdesi, tdBelgeParametresi, tdCevapCevabi, tdCevapGovdesi, tdDegerlendirmeParametresi,
  tdElleDurumGovdesi, tdFirmaBelgeParametresi, tdFirmaParametresi, tdGeriGonderGovdesi, tdListeCevabi, tdMuafiyetGovdesi, tdMuafiyetKarariGovdesi,
  tdMuafiyetParametresi, tdSurumCevabi, tdSurumGovdesi,
} from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import * as tedarikciDegerlendirmesi from './tedarikci-degerlendirmesi/servis.ts';
import {
  kmMsaCalismaCevabi, kmMsaCevabi, kmMsaGovdesi, kmMsaKaldirCevabi, kmMsaKaldirGovdesi, kmMsaParametresi, kmMsaSorgusu,
} from '#paylasilan/sozlesme/kalite-merkezi-msa.ts';
import * as msa from './msa/servis.ts';
import { kmYeterlilikCevabi, kmYeterlilikSorgusu } from '#paylasilan/sozlesme/kalite-merkezi-yeterlilik.ts';
import { kmIzSuzgecleriCevabi, kmIzlerCevabi, kmIzlerSorgusu } from '#paylasilan/sozlesme/kalite-merkezi-izler.ts';
import * as izler from './izler/servis.ts';
import * as yeterlilik from './yeterlilik/servis.ts';
import {
  ppapAcGovdesi, ppapAdayCevabi, ppapDosyaCevabi, ppapDosyaParametresi, ppapIcerikCevabi, ppapListeCevabi, ppapListeSorgusu, ppapOgeGovdesi, ppapOgeParametresi,
  ppapEkGovdesi, ppapEkKaldirGovdesi, ppapEkParametresi, ppapPswGovdesi, ppapSecimGovdesi, ppapSeviyeGovdesi,
  ppapPaketCevabi, ppapPaketEkParametresi, ppapPaketGovdesi, ppapPaketPdfGovdesi, ppapPaketListesiCevabi, ppapPaketParametresi,
  ppapMusteriCevabi, ppapMusteriSorgusu, ppapPaketOnayGovdesi, ppapPswAlanlariGovdesi, ppapGonderGovdesi, ppapMusteriKarariGovdesi,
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
    yol: '/kalite-merkezi/izler',
    yetki: 'kalite-merkezi.oku',
    sorgu: kmIzlerSorgusu,
    cevap: kmIzlerCevabi,
    isle: ({ db, kullanici, sorgu }) => izler.izler(db, kullanici, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/izler/suzgecler',
    yetki: 'kalite-merkezi.oku',
    cevap: kmIzSuzgecleriCevabi,
    isle: ({ db, kullanici }) => izler.izSuzgecleri(db, kullanici),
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
    kilitlenmedeYinele: true,
    yol: '/kalite-merkezi/kayitlar/:koleksiyon/:kimlik/yaz',
    yetki: 'kalite-merkezi.yaz',
    parametre: kmBelgeParametresi,
    govde: kmYazGovdesi,
    cevap: kmOnaylaCevabi,
    // Kaydın içeriği (fotoğraflar dahil) deftere kopyalanmaz; kayıt adresle, beklenen sürüm seçimle kalır (kullanıcı kararı 16.10.2026).
    denetim: 'govdesiz',
    denetimOzeti: (g) => ({ surum: g.surum }),
    isle: ({ db, kullanici, parametre, govde }) => etiketleriyle(db, servis.yaz(db, kullanici, parametre.koleksiyon, parametre.kimlik, govde.govde, govde.surum, { cevap: govde.etkilenenParcalar })),
  }),
  uc({
    yontem: 'POST',
    kilitlenmedeYinele: true,
    yol: '/kalite-merkezi/kayitlar/:koleksiyon/:kimlik/onayla',
    yetki: 'kalite-merkezi.onayla',
    parametre: kmBelgeParametresi,
    govde: kmOnaylaGovdesi,
    cevap: kmOnaylaCevabi,
    // Onaylanan içerik deftere tam girer: neyin onaylandığı ve kapandığı izlenir (kayıt yazmanın gövdesiz kararı onay ucunu kapsamaz).
    isle: ({ db, kullanici, parametre, govde }) =>
      etiketleriyle(db, servis.onayla(db, kullanici, parametre.koleksiyon, parametre.kimlik, govde.govde, govde.surum, govde.karantinaHedefKonumId, govde.serbestMiktarlar, null, { cevap: govde.etkilenenParcalar })),
  }),
  uc({
    yontem: 'POST', yol: '/kalite-merkezi/dof/:kimlik/kapat', yetki: 'kalite-merkezi.denetim-dofu-kapat', tekrarKorumali: true, kilitlenmedeYinele: true,
    parametre: kmDosyaParametresi, govde: kmDofKapatGovdesi, cevap: kmSurumCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.denetimDofunuKapat(db, kullanici, parametre.kimlik, govde),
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
    yontem: 'GET', yol: '/kalite-merkezi/kirmizi-kalanlar', yetki: 'kalite-merkezi.onayla', cevap: kmKirmiziKalanlarCevabi,
    isle: ({ db }) => servis.kirmiziKalanlar(db),
  }),
  uc({
    yontem: 'GET', yol: '/kalite-merkezi/uygunsuzluk-etiketleri', yetki: 'kalite-merkezi.oku', cevap: kmUygunsuzlukEtiketleriCevabi,
    isle: ({ db }) => uygunsuzlukEtiketleri(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/tedarikci-firmalari',
    // 236 a: tedarikçi kaydının firma seçicisi. Tedarikçi kaydını onay yetkisi olan yazar; liste de onunla açılır.
    yetki: 'kalite-merkezi.onayla',
    cevap: kmTedarikciFirmalariCevabi,
    isle: async ({ db }) => ({ firmalar: await servis.tedarikciFirmaSecenekleri(db) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/musteri-firmalari',
    // 4367 D5: Ayarlar'daki müşteriye göre AQL listesinin firma seçicisi. Ayarları yazan yönetici açar; liste onay yetkisiyle okunur.
    yetki: 'kalite-merkezi.onayla',
    cevap: kmTedarikciFirmalariCevabi,
    isle: async ({ db }) => ({ firmalar: await servis.musteriFirmaSecenekleri(db) }),
  }),
  // 2466 (2461-2 a): tedarikçinin kategori başına Kalite kararı. Tedarikçi kaydını yazan onay yetkisi kararı da verir; ekranı da o açar.
  // 4513: tedarikçi değerlendirme listesi (Satın alma > Tedarikçiler > Değerlendirme).
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri',
    yetki: 'kalite-merkezi.tedarikci-gor',
    cevap: tdListeCevabi,
    isle: ({ db }) => tedarikciDegerlendirmesi.liste(db),
  }),
  uc({
    yontem: 'GET', yol: '/kalite-merkezi/tedarikci-hatali-parca', yetki: 'kalite-merkezi.oku', cevap: kmTedarikciHataliParcaCevabi,
    isle: async ({ db }) => ({ firmalar: await tedarikciHataliParcalari(db) }),
  }),
  // 4524 D3 (karar 1 a): tedarikçinin kalite bilgisi firma kartında. Okuma Kalite Merkezi okuyanın; yazma bugünkü tedarikçi kaydı yetkisiyle.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/firmalar/:firmaId/kalite-bilgisi',
    yetki: 'kalite-merkezi.oku',
    parametre: kmKaliteBilgisiParametresi,
    cevap: kmKaliteBilgisiCevabi,
    isle: ({ db, kullanici, parametre }) => tdKaliteBilgisi.oku(db, kullanici, parametre.firmaId),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/firmalar/:firmaId/kalite-bilgisi/kaydet',
    yetki: 'kalite-merkezi.onayla',
    parametre: kmKaliteBilgisiParametresi,
    govde: kmKaliteBilgisiGovdesi,
    cevap: kmKaliteBilgisiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tdKaliteBilgisi.kaydet(db, kullanici, parametre.firmaId, govde),
  }),
  // 4513 D2: sicil kartı ve ilk değerlendirme formu. Görme .tedarikci-gor; form satın almada (.tedarikci-degerlendir).
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/firma/:firmaId',
    yetki: 'kalite-merkezi.tedarikci-gor',
    parametre: tdFirmaParametresi,
    cevap: tdAyrintiCevabi,
    isle: ({ db, kullanici, parametre }) => tedarikciDegerlendirmesi.ayrinti(db, kullanici, parametre.firmaId),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/firma/:firmaId/ac',
    yetki: 'kalite-merkezi.tedarikci-degerlendir',
    parametre: tdFirmaParametresi,
    cevap: tdAcCevabi,
    isle: ({ db, kullanici, parametre }) => tedarikciDegerlendirmesi.ac(db, kullanici, parametre.firmaId),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/:id/cevaplar',
    yetki: 'kalite-merkezi.tedarikci-degerlendir',
    parametre: tdDegerlendirmeParametresi,
    govde: tdCevapGovdesi,
    cevap: tdCevapCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tedarikciDegerlendirmesi.cevapKaydet(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/:id/belgeler',
    yetki: 'kalite-merkezi.tedarikci-degerlendir',
    parametre: tdDegerlendirmeParametresi,
    govde: tdBelgeGovdesi,
    cevap: tdBelgeCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tedarikciDegerlendirmesi.belgeBagla(db, kullanici, parametre.id, govde.ozet, govde.ad),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/:id/belgeler/:ozet',
    yetki: 'kalite-merkezi.tedarikci-gor',
    parametre: tdBelgeParametresi,
    cevap: ikiliCevap,
    isle: ({ db, parametre }) => tedarikciDegerlendirmesi.belgeOku(db, parametre.id, parametre.ozet),
  }),
  // D3: onaya gönderme satın almada; onay ve geri gönderme Kalite'de (.tedarikci-onayla). Dört göz rolden bağımsız sunucuda.
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/:id/gonder',
    yetki: 'kalite-merkezi.tedarikci-degerlendir',
    parametre: tdDegerlendirmeParametresi,
    govde: tdSurumGovdesi,
    cevap: tdSurumCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tedarikciDegerlendirmesi.gonder(db, kullanici, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/:id/onayla',
    yetki: 'kalite-merkezi.tedarikci-onayla',
    parametre: tdDegerlendirmeParametresi,
    govde: tdSurumGovdesi,
    cevap: tdSurumCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tedarikciDegerlendirmesi.onayla(db, kullanici, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/:id/geri-gonder',
    yetki: 'kalite-merkezi.tedarikci-onayla',
    parametre: tdDegerlendirmeParametresi,
    govde: tdGeriGonderGovdesi,
    cevap: tdSurumCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tedarikciDegerlendirmesi.geriGonder(db, kullanici, parametre.id, govde.surum, govde.gerekce),
  }),
  // D4: muafiyet (satın alma önerir, Kalite karar verir; öneren karar veremez) ve elle durum (Kalite askıya alır, listeden çıkarır;
  // yalnız yönetici yeniden açar). Silme ucu yok.
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/firma/:firmaId/muafiyet-belgeleri',
    yetki: 'kalite-merkezi.tedarikci-degerlendir',
    parametre: tdFirmaParametresi,
    govde: tdBelgeGovdesi,
    cevap: tdBelgeCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tedarikciDegerlendirmesi.muafiyetBelgesiBagla(db, kullanici, parametre.firmaId, govde.ozet, govde.ad),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/firma/:firmaId/muafiyet-belgeleri/:ozet',
    yetki: 'kalite-merkezi.tedarikci-gor',
    parametre: tdFirmaBelgeParametresi,
    cevap: ikiliCevap,
    isle: ({ db, parametre }) => tedarikciDegerlendirmesi.muafiyetBelgesiOku(db, parametre.firmaId, parametre.ozet),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/firma/:firmaId/muafiyet',
    yetki: 'kalite-merkezi.tedarikci-degerlendir',
    parametre: tdFirmaParametresi,
    govde: tdMuafiyetGovdesi,
    cevap: tdAcCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tedarikciDegerlendirmesi.muafiyetOner(db, kullanici, parametre.firmaId, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/muafiyetler/:id/karar',
    yetki: 'kalite-merkezi.tedarikci-onayla',
    parametre: tdMuafiyetParametresi,
    govde: tdMuafiyetKarariGovdesi,
    cevap: tdSurumCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tedarikciDegerlendirmesi.muafiyetKarari(db, kullanici, parametre.id, govde.surum, govde.karar),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/firma/:firmaId/askiya-al',
    yetki: 'kalite-merkezi.tedarikci-onayla',
    parametre: tdFirmaParametresi,
    govde: tdElleDurumGovdesi,
    cevap: tdSurumCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tedarikciDegerlendirmesi.elleDurum(db, kullanici, parametre.firmaId, 'askiya_al', govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/firma/:firmaId/listeden-cikar',
    yetki: 'kalite-merkezi.tedarikci-onayla',
    parametre: tdFirmaParametresi,
    govde: tdElleDurumGovdesi,
    cevap: tdSurumCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tedarikciDegerlendirmesi.elleDurum(db, kullanici, parametre.firmaId, 'listeden_cikar', govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/tedarikci-degerlendirmeleri/firma/:firmaId/yeniden-ac',
    yetki: 'kalite-merkezi.tedarikci-yeniden-ac',
    parametre: tdFirmaParametresi,
    govde: tdElleDurumGovdesi,
    cevap: tdSurumCevabi,
    isle: ({ db, kullanici, parametre, govde }) => tedarikciDegerlendirmesi.elleDurum(db, kullanici, parametre.firmaId, 'yeniden_ac', govde),
  }),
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
  // 4877: ölçü işini okuyan herkes görür, karar düğmesi onay yetkisindedir; ilk parçanın ölçüleri bekleyen listesiyle aynı yetkidedir.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/olcum-isleri',
    yetki: 'kalite-merkezi.oku',
    cevap: kmOlcumIsleriCevabi,
    isle: ({ db }) => olcumIsleri.olcumIsleri(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/olcum-isleri/:numuneId',
    yetki: 'kalite-merkezi.oku',
    parametre: kmOlcumIsiParametresi,
    cevap: kmOlcumIsiCevabi,
    isle: ({ db, kullanici, parametre }) => olcumIsleri.olcumIsi(db, kullanici, parametre.numuneId),
  }),
  // 4877 D3b: sınır dışı ölçüme ölçen kişi ya da kalite cevap verir; kimin neye cevap vereceğini servis denetler.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/olcum-cevaplari',
    yetki: 'kalite-merkezi.oku',
    cevap: kmCevapBekleyenlerCevabi,
    isle: ({ db, kullanici }) => olcumCevabi.cevapBekleyenler(db, kullanici),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/olcum-cevaplari/:olcumId',
    yetki: { biri: ['kalite-merkezi.yaz', 'kalite-merkezi.onayla'] },
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: kmOlcumCevabiParametresi,
    govde: kmOlcumCevabiGovdesi,
    cevap: kmOlcumCevabiSonucu,
    isle: ({ db, kullanici, parametre, govde, gunluk }) => olcumCevabi.olcumuCevapla(db, kullanici, parametre.olcumId, govde, gunluk),
  }),
  // 4877 D3c: "doğru" denmeden önce kaç parçanın ayrılacağı, sonra ayrılanın kararı.
  uc({
    yontem: 'GET', yol: '/kalite-merkezi/olcum-cevaplari/:olcumId/ayirma', yetki: 'kalite-merkezi.oku', parametre: kmOlcumCevabiParametresi, cevap: kmAyirmaOnizlemesi,
    isle: ({ db, parametre }) => ayirma.olcumAyirmaOnizlemesi(db, parametre.olcumId),
  }),
  uc({ yontem: 'GET', yol: '/kalite-merkezi/ayirmalar', yetki: 'kalite-merkezi.oku', cevap: kmAyirmalarCevabi, isle: ({ db }) => ayirma.ayirmalar(db) }),
  uc({
    yontem: 'GET', yol: '/kalite-merkezi/ayirmalar/:ayirmaId', yetki: 'kalite-merkezi.oku', parametre: kmAyirmaParametresi, cevap: kmAyirmaAyrintisi,
    isle: ({ db, parametre }) => ayirma.ayirmaAyrintisi(db, parametre.ayirmaId),
  }),
  uc({
    yontem: 'GET', yol: '/kalite-merkezi/ayirmalar/:ayirmaId/onizleme', yetki: 'kalite-merkezi.oku', parametre: kmAyirmaParametresi, sorgu: kmAyirmaOnizlemeSorgusu, cevap: kmAyirmaOnizlemesi,
    isle: ({ db, parametre, sorgu }) => ayirma.yenidenOnizle(db, parametre.ayirmaId, sorgu),
  }),
  uc({
    yontem: 'POST', yol: '/kalite-merkezi/ayirmalar/:ayirmaId/yeniden-ayir', yetki: 'kalite-merkezi.onayla', tekrarKorumali: true, kilitlenmedeYinele: true,
    parametre: kmAyirmaParametresi, govde: kmYenidenAyirGovdesi, cevap: kmAyirmaOnizlemesi,
    isle: ({ db, kullanici, parametre, govde, gunluk }) => ayirma.yenidenAyir(db, kullanici.id, parametre.ayirmaId, govde, gunluk),
  }),
  uc({
    yontem: 'POST', yol: '/kalite-merkezi/ayirmalar/:ayirmaId/karar', yetki: 'kalite-merkezi.onayla', tekrarKorumali: true, kilitlenmedeYinele: true,
    parametre: kmAyirmaParametresi, govde: kmAyirmaKarariGovdesi, cevap: kmAyirmaKarariCevabi,
    isle: ({ db, kullanici, parametre, govde }) => etiketleriyle(db, ayirmaKarari(db, kullanici, parametre.ayirmaId, govde)),
  }),
  // 4877 D4a: ölçüm raporu kayıttan; çıkarılan belge içeriği ve PDF'iyle saklanır.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/belge-kaydi/olcum-raporu/:uretimEmriId',
    yetki: 'kalite-merkezi.oku',
    parametre: kmBelgeEmriParametresi,
    cevap: kmOlcumRaporuCevabi,
    isle: ({ db, parametre }) => belgeKaydi.olcumRaporu(db, parametre.uretimEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/belge-kaydi/olcum-raporu/:uretimEmriId',
    yetki: { biri: ['kalite-merkezi.yaz', 'kalite-merkezi.onayla'] },
    tekrarKorumali: true,
    parametre: kmBelgeEmriParametresi,
    govde: kmBelgeCikarGovdesi,
    cevap: kmBelgeCikarCevabi,
    isle: ({ db, kullanici, parametre, govde }) => belgeKaydi.olcumRaporuCikar(db, kullanici, parametre.uretimEmriId, { damga: govde.damga, neden: govde.neden ?? null }),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/belge-kaydi/fai/:uretimEmriId',
    yetki: 'kalite-merkezi.oku',
    parametre: kmBelgeEmriParametresi,
    sorgu: kmFaiSorgusu,
    cevap: kmFaiCevabi,
    isle: ({ db, parametre, sorgu }) => faiBelgesi.fai(db, parametre.uretimEmriId, sorgu.faiNedeni),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/belge-kaydi/fai/:uretimEmriId',
    yetki: { biri: ['kalite-merkezi.yaz', 'kalite-merkezi.onayla'] },
    tekrarKorumali: true,
    parametre: kmBelgeEmriParametresi,
    govde: kmFaiCikarGovdesi,
    cevap: kmBelgeCikarCevabi,
    isle: ({ db, kullanici, parametre, govde }) => faiBelgesi.faiCikar(db, kullanici, parametre.uretimEmriId, { ...govde, neden: govde.neden ?? null }),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/belge-kaydi/uygunluk/:uretimEmriId',
    yetki: 'kalite-merkezi.oku',
    parametre: kmBelgeEmriParametresi,
    cevap: kmUygunlukCevabi,
    isle: ({ db, parametre }) => uygunlukBelgesi.uygunluk(db, parametre.uretimEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/belge-kaydi/uygunluk/:uretimEmriId',
    yetki: { biri: ['kalite-merkezi.yaz', 'kalite-merkezi.onayla'] },
    tekrarKorumali: true,
    parametre: kmBelgeEmriParametresi,
    govde: kmUygunlukCikarGovdesi,
    cevap: kmBelgeCikarCevabi,
    isle: ({ db, kullanici, parametre, govde }) => uygunlukBelgesi.uygunlukCikar(db, kullanici, parametre.uretimEmriId, { damga: govde.damga, kalemId: govde.kalemId, neden: govde.neden ?? null }),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/belge-kaydi/:belgeId/pdf',
    yetki: 'kalite-merkezi.oku',
    parametre: kmCikanBelgeParametresi,
    cevap: ikiliCevap,
    isle: ({ db, parametre }) => belgeKaydi.belgePdf(db, parametre.belgeId),
  }),
  // 4877 D3a: uygunsuz çıkan aletin ölçümleri; okuyan görür, kapatmak kalite kararıdır.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/alet-etkileri',
    yetki: 'kalite-merkezi.oku',
    cevap: kmAletEtkileriCevabi,
    isle: ({ db }) => aletEtkisi.aletEtkileri(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/alet-etkileri/:kayitId',
    yetki: 'kalite-merkezi.oku',
    parametre: kmAletEtkisiParametresi,
    cevap: kmAletEtkisiCevabi,
    isle: ({ db, parametre }) => aletEtkisi.aletEtkisi(db, parametre.kayitId),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/alet-etkileri/:kayitId/kapat',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmAletEtkisiParametresi,
    govde: kmAletEtkisiKapatGovdesi,
    cevap: kmTamamCevabi,
    isle: ({ db, kullanici, parametre, govde }) => aletEtkisi.aletEtkisiniKapat(db, kullanici.id, parametre.kayitId, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ilk-parca/:uretimEmriId/olculer',
    yetki: 'kalite-merkezi.onayla',
    parametre: kmIlkParcaOlculeriParametresi,
    sorgu: kmIlkParcaOlculeriSorgusu,
    cevap: kmIlkParcaOlculeriCevabi,
    isle: ({ db, kullanici, parametre, sorgu }) => olcumIsleri.ilkParcaninOlculeri(db, kullanici, parametre.uretimEmriId, sorgu.isEmriId),
  }),
  // Hatalı parça (1034, 1038 a): terminalde ayrılan parçanın kararı ilk parça kararıyla aynı yetkidedir; bekleyenleri kararı veren görür.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/hatali/bekleyenler',
    yetki: 'kalite-merkezi.onayla',
    cevap: kmHataliBekleyenCevabi,
    isle: ({ db }) => servis.hataliBekleyenListesi(db),
  }),
  // 4694: inceleme sayfası karar ucuyla aynı yetkidedir. Karar verilenler ayrı listedir; tek kayıt inceleme formunu açar.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/hatali/kararlilar',
    yetki: 'kalite-merkezi.onayla',
    cevap: kmHataliBekleyenCevabi,
    isle: ({ db }) => servis.hataliKararliListesi(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/hatali/:kayitId',
    yetki: 'kalite-merkezi.onayla',
    parametre: kmHataliParametresi,
    cevap: kmHataliIncelemeCevabi,
    isle: ({ db, parametre }) => servis.hataliIncelemeOku(db, parametre.kayitId),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/hatali/:kayitId/pdf',
    yetki: 'kalite-merkezi.onayla',
    parametre: kmHataliParametresi,
    cevap: ikiliCevap,
    isle: ({ db, parametre }) => hataliFormuDosyasi(db, parametre.kayitId),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/hatali/:kayitId/inceleme',
    yetki: 'kalite-merkezi.onayla',
    // Cevabı kaybolan kaydedişin yinelemesi "başka ekrandan kaydedildi" demesin, ilk cevabı alsın.
    tekrarKorumali: true,
    parametre: kmHataliParametresi,
    govde: kmHataliIncelemeGovdesi,
    cevap: kmHataliIncelemeCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.hataliIncele(db, kullanici.id, parametre.kayitId, govde),
  }),
  uc({
    yontem: 'POST',
    kilitlenmedeYinele: true,
    yol: '/kalite-merkezi/hatali/:kayitId/karar',
    yetki: 'kalite-merkezi.onayla',
    // Karar bir kezdir; cevabı kaybolan isteğin yinelemesi çakışma yerine ilk cevabı alsın.
    tekrarKorumali: true,
    parametre: kmHataliParametresi,
    govde: kmHataliKararGovdesi,
    cevap: kmHataliKararCevabi,
    isle: ({ db, kullanici, parametre, govde }) => hataliKurul.kararVer(db, kullanici, parametre.kayitId, govde),
  }),
  // 4877: majör ve kritik hatalı parça kararının kurulu. Kalite Merkezi'ni görmeyen imzacı yalnız kendi kurulunu görür (servis süzer).
  uc({
    yontem: 'GET', yol: '/kalite-merkezi/kurullar', yetki: { biri: hataliKurul.KURUL_OKUYANLAR }, sorgu: kmKurullarSorgusu, cevap: kmKurullarCevabi,
    isle: ({ db, kullanici, sorgu }) => hataliKurul.kurullar(db, kullanici, sorgu.hataliId),
  }),
  uc({
    yontem: 'GET', yol: '/kalite-merkezi/kurullar/:kurulId', yetki: { biri: hataliKurul.KURUL_OKUYANLAR }, parametre: kmKurulParametresi, cevap: kmHataliKurulu,
    isle: ({ db, kullanici, parametre }) => hataliKurul.kurulOku(db, kullanici, parametre.kurulId),
  }),
  uc({
    yontem: 'GET', yol: '/kalite-merkezi/kurullar/:kurulId/dosyalar/:kimlik', yetki: { biri: hataliKurul.KURUL_OKUYANLAR }, parametre: kmKurulDosyasiParametresi, cevap: ikiliCevap,
    isle: ({ db, kullanici, parametre }) => hataliKurul.kurulDosyasi(db, kullanici, parametre.kurulId, parametre.kimlik),
  }),
  uc({
    yontem: 'POST', yol: '/kalite-merkezi/kurullar/:kurulId/imza', yetki: { biri: hataliKurul.KURUL_IMZACILARI }, tekrarKorumali: true, kilitlenmedeYinele: true, parametre: kmKurulParametresi,
    govde: kmKurulImzaGovdesi, cevap: kmKurulImzaCevabi, isle: ({ db, kullanici, parametre, govde }) => hataliKurul.imzala(db, kullanici, parametre.kurulId, govde),
  }),
  uc({
    yontem: 'POST', yol: '/kalite-merkezi/kurullar/:kurulId/geri-cek', yetki: 'kalite-merkezi.onayla', tekrarKorumali: true, parametre: kmKurulParametresi,
    govde: kmKurulGerekceGovdesi, cevap: kmKurulTamamCevabi, isle: ({ db, kullanici, parametre, govde }) => hataliKurul.geriCek(db, kullanici, parametre.kurulId, govde.gerekce),
  }),
  uc({
    yontem: 'POST', yol: '/kalite-merkezi/kurullar/:kurulId/ret-kabul', yetki: { biri: hataliKurul.KURUL_IMZACILARI }, tekrarKorumali: true, parametre: kmKurulParametresi,
    govde: kmKurulGerekceGovdesi, cevap: kmKurulTamamCevabi, isle: ({ db, kullanici, parametre, govde }) => hataliKurul.reddiKabulEt(db, kullanici, parametre.kurulId, govde.gerekce),
  }),
  // Giriş kontrolü (1246; 1251 a, 1252, 1253 a): satın alma lotunun GKK'sı ve hatalının kalite kararı hatalı parça kararıyla aynı yetkidedir.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/giris/bekleyenler',
    yetki: 'kalite-merkezi.onayla',
    cevap: kmGirisBekleyenCevabi,
    isle: ({ db, kullanici }) => servis.girisBekleyenListesi(db, kullanici.id),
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
  uc({
    yontem: 'GET', yol: '/kalite-merkezi/karar-ozetleri', yetki: 'kalite-merkezi.onayla', cevap: kmKararOzetleriCevabi,
    isle: ({ db }) => kararOzetleri(db),
  }),
  // 3809: fason dönüşünün GKK'sı (adet bazında, parça parça) ve kaynağında muayene onayı; giriş kontrolüyle aynı yetki.
  uc({
    yontem: 'POST',
    kilitlenmedeYinele: true,
    yol: '/kalite-merkezi/giris/fason/:isEmriId/karar',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmFasonParametresi,
    govde: kmFasonGkkKararGovdesi,
    cevap: kmFasonGkkKararCevabi,
    isle: ({ db, kullanici, parametre, govde }) => etiketleriyle(db, fasonGiris.fasonGkkKarariVer(db, kullanici, parametre.isEmriId, govde)),
  }),
  // 4477: emir sayfasında fason adımının GKK özeti; emri okuyan da görür (yalnız adet, kişi ve zaman).
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/giris/fason/:isEmriId/ozet',
    yetki: { biri: ['kalite-merkezi.oku', ...ADIMLI_OKUMA_ISLEMLERI] },
    parametre: kmFasonParametresi,
    cevap: kmFasonGkkOzetiCevabi,
    isle: ({ db, parametre }) => fasonGiris.fasonGkkOzetiOku(db, parametre.isEmriId),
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
  // 4588: GKK formu PDF'i (ortak form bandı); formu açanla aynı yetki. GET yazmaz.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/giris/:malKabulSatirId/pdf',
    yetki: 'kalite-merkezi.onayla',
    parametre: kmGirisParametresi,
    sorgu: kmGirisPdfSorgusu,
    cevap: ikiliCevap,
    isle: ({ db, parametre, sorgu }) => gkkFormuDosyasi(db, parametre.malKabulSatirId, sorgu.bos === '1'),
  }),
  // 5677: türün boş formu; kayıt verisi taşımadığı için Formlar'ı açabilen basar.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/giris/bos-form/:sablon',
    yetki: 'kalite-merkezi.oku',
    parametre: kmGkkBosFormParametresi,
    cevap: ikiliCevap,
    isle: ({ db, parametre }) => gkkBosFormDosyasi(db, parametre.sablon),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/giris/:malKabulSatirId/gkk',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmGirisParametresi,
    govde: kmGirisGkkGovdesi,
    cevap: kmGirisCevabi,
    // 4589 b: dolu GKK formu Ortak Dosyalar'a; yazılamazsa GKK sürer, açılamayan listesine düşer.
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => {
      const cevap = await girisEtiketiyle(db, servis.girisGkk(db, kullanici, parametre.malKabulSatirId, govde));
      await gkkOrtakDosyayaYazmayiDene(db, kullanici, parametre.malKabulSatirId, denetimEki);
      return cevap;
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/giris/:malKabulSatirId/karar',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmGirisParametresi,
    govde: kmGirisKararGovdesi,
    cevap: kmGirisCevabi,
    // 4589 b: dolu GKK formu Ortak Dosyalar'a; yazılamazsa GKK sürer, açılamayan listesine düşer.
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => {
      const cevap = await girisEtiketiyle(db, servis.girisKarari(db, kullanici, parametre.malKabulSatirId, govde));
      await gkkOrtakDosyayaYazmayiDene(db, kullanici, parametre.malKabulSatirId, denetimEki);
      return cevap;
    },
  }),
  // 4892: müşteri iadesinin hatalı adedine adetli karar ve yeniden işlenenin yeniden kontrolü; giriş kararıyla aynı yetki.
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/giris/:malKabulSatirId/iade-karari',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmGirisParametresi,
    govde: kmIadeKarariGovdesi,
    cevap: kmGirisCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => {
      const cevap = await girisEtiketiyle(db, iadeKarari.iadeKarariVer(db, kullanici, parametre.malKabulSatirId, govde));
      await gkkOrtakDosyayaYazmayiDene(db, kullanici, parametre.malKabulSatirId, denetimEki);
      return cevap;
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/giris/:malKabulSatirId/yeniden-kontrol',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmGirisParametresi,
    govde: kmIadeYenidenKontrolGovdesi,
    cevap: kmGirisCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => {
      const cevap = await girisEtiketiyle(db, iadeKarari.iadeYenidenKontrol(db, kullanici, parametre.malKabulSatirId, govde));
      await gkkOrtakDosyayaYazmayiDene(db, kullanici, parametre.malKabulSatirId, denetimEki);
      return cevap;
    },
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
    // Karar teslimi, teslim alma bakiyeyi önce tutabilir; çakışan karar yeniden koşar.
    kilitlenmedeYinele: true,
    parametre: kmIlkParcaParametresi,
    govde: kmIlkParcaGovdesi,
    cevap: kmIlkParcaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => etiketleriyle(db, servis.ilkParcaKarari(db, kullanici.id, parametre.uretimEmriId, govde.karar, govde.isEmriId ?? null, govde.gerekce ?? null, govde.sonOlcumId)),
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
      ({ plan: await studyo.numunePlaniYaz(db, kullanici.id, parametre.malzemeNo, parametre.opNo, govde.surum, govde.kurallar, govde.operasyonId) }),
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
  // 5682: üretim emrinin kalite sayfası.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/uretim-emirleri',
    yetki: 'kalite-merkezi.oku',
    sorgu: kmEmirKaliteSorgusu,
    cevap: kmEmirKaliteListesi,
    isle: ({ db, sorgu }) => emirKaliteListesi(db, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/uretim-emirleri/:uretimEmriId',
    yetki: 'kalite-merkezi.oku',
    parametre: kmEmirKaliteParametresi,
    cevap: kmEmirKalitesi,
    isle: ({ db, parametre }) => emirKalitesi(db, parametre.uretimEmriId),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/uretim-emirleri/:uretimEmriId/adimlar/:isEmriId/olcumler',
    yetki: 'kalite-merkezi.oku',
    parametre: kmParcaOlcumleriParametresi,
    sorgu: kmParcaOlcumleriSorgusu,
    cevap: kmParcaOlcumleriCevabi,
    isle: async ({ db, parametre, sorgu }) => ({ olcumler: await parcaninOlcumleri(db, { ...parametre, sira: sorgu.sira, parti: sorgu.parti ?? null, yeniden: sorgu.yeniden === '1' }) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/uretim-emirleri/:uretimEmriId/adimlar/:isEmriId/numune-plani',
    yetki: 'kalite-merkezi.oku',
    parametre: kmParcaOlcumleriParametresi,
    cevap: kmEmirPlani,
    isle: ({ db, parametre }) => emirPlaniOku(db, parametre.uretimEmriId, parametre.isEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/uretim-emirleri/:uretimEmriId/adimlar/:isEmriId/numune-plani',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: kmParcaOlcumleriParametresi,
    govde: kmEmirPlaniGovdesi,
    cevap: kmEmirPlani,
    isle: ({ db, kullanici, parametre, govde }) => emirPlaniYaz(db, kullanici.id, parametre.uretimEmriId, parametre.isEmriId, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/lotlar/yeniden-baslat',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    govde: kmLotYenidenBaslatGovdesi,
    cevap: kmLotYenidenBaslatCevabi,
    isle: ({ db, kullanici, govde }) => servis.lotuYenidenBaslat(db, kullanici, govde.parcaNo),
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
      ({ numune: (await servis.numuneKarariVer(db, kullanici, parametre.numuneId, govde.karar, govde.not ?? null, govde.sonOlcumId)).numune }),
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
    isle: ({ db, kullanici, parametre }) => ppap.ogeIcerigiOku(db, kullanici, parametre.id, parametre.oge),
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
  // 4206 D3a: paket (donmuş sürüm) hazırlama ve okuma.
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ppap/:id/paketler',
    yetki: 'kalite-merkezi.oku',
    parametre: ppapDosyaParametresi,
    cevap: ppapPaketListesiCevabi,
    isle: ({ db, parametre }) => ppap.paketListesi(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/ppap/:id/paketler',
    yetki: 'kalite-merkezi.yaz',
    tekrarKorumali: true,
    parametre: ppapDosyaParametresi,
    govde: ppapPaketGovdesi,
    cevap: ppapPaketListesiCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => ppap.paketHazirla(db, kullanici, parametre.id, govde.surum, denetimEki),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ppap/:id/paketler/:no',
    yetki: 'kalite-merkezi.oku',
    parametre: ppapPaketParametresi,
    cevap: ppapPaketCevabi,
    isle: ({ db, kullanici, parametre }) => ppap.paketOku(db, kullanici, parametre.id, parametre.no),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ppap/:id/paketler/:no/ekler/:oge/:ozet',
    yetki: 'kalite-merkezi.oku',
    parametre: ppapPaketEkParametresi,
    cevap: ikiliCevap,
    isle: ({ db, parametre }) => ppap.paketEkOku(db, parametre.id, parametre.no, parametre.oge, parametre.ozet),
  }),
  // 4206 D4 (KURGU 22): PSW alanları, müşteri araması (yalnız yazana, Risk 22.1) ve paketin elektronik onayı (karar 11).
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/ppap/:id/psw-alanlari',
    yetki: 'kalite-merkezi.yaz',
    tekrarKorumali: true,
    parametre: ppapDosyaParametresi,
    govde: ppapPswAlanlariGovdesi,
    cevap: ppapDosyaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => ppap.pswAlanlariYaz(db, kullanici.id, parametre.id, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ppap/musteriler',
    yetki: 'kalite-merkezi.yaz',
    sorgu: ppapMusteriSorgusu,
    cevap: ppapMusteriCevabi,
    isle: ({ db, sorgu }) => ppap.musteriAra(db, sorgu.ara),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/ppap/:id/paketler/:no/onayla',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: ppapPaketParametresi,
    govde: ppapPaketOnayGovdesi,
    cevap: ppapPaketListesiCevabi,
    isle: ({ db, kullanici, parametre }) => ppap.paketOnayla(db, kullanici, parametre.id, parametre.no),
  }),
  // 4206 D3c: paketin PDF'i (istemcide üretilir; özet bir kez yazılır).
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/ppap/:id/paketler/:no/pdf',
    yetki: 'kalite-merkezi.yaz',
    tekrarKorumali: true,
    parametre: ppapPaketParametresi,
    govde: ppapPaketPdfGovdesi,
    cevap: ppapPaketListesiCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => ppap.paketPdfYaz(db, kullanici, parametre.id, parametre.no, govde.ozet, denetimEki),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ppap/:id/paketler/:no/pdf',
    yetki: 'kalite-merkezi.oku',
    parametre: ppapPaketParametresi,
    cevap: ikiliCevap,
    isle: ({ db, kullanici, parametre }) => ppap.paketPdfOku(db, kullanici, parametre.id, parametre.no),
  }),
  // 4206 D5 (KURGU 23): gönderim kapısı ve müşteri kararı (karar 11: Gönderildi'ye geçiren onay yetkisidir); imzalı PSW okumaya açık.
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/ppap/:id/gonder',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: ppapDosyaParametresi,
    govde: ppapGonderGovdesi,
    cevap: ppapDosyaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => ppap.gonder(db, kullanici.id, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/kalite-merkezi/ppap/:id/musteri-karari',
    yetki: 'kalite-merkezi.onayla',
    tekrarKorumali: true,
    parametre: ppapDosyaParametresi,
    govde: ppapMusteriKarariGovdesi,
    cevap: ppapDosyaCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => ppap.musteriKarari(db, kullanici, parametre.id, govde, denetimEki),
  }),
  uc({
    yontem: 'GET',
    yol: '/kalite-merkezi/ppap/:id/paketler/:no/musteri-psw',
    yetki: 'kalite-merkezi.oku',
    parametre: ppapPaketParametresi,
    cevap: ikiliCevap,
    isle: ({ db, parametre }) => ppap.musteriPswOku(db, parametre.id, parametre.no),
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
