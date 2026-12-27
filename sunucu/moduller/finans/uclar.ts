import { uc } from '#cekirdek/uc.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { firmaCevabi, firmaDurumGovdesi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { kimlikParametresi, type BelgeCevabi, tedarikciAlacagiCevabi, tedarikciAlacagiDurumGovdesi, tedarikciAlacaklariCevabi } from '#paylasilan/sozlesme/finans.ts';
import * as genelGider from './genel-gider/servis.ts';
import * as servis from './servis.ts';
import { maliyetKaldir } from './maliyet-kaldir/servis.ts';
import { malzemeMaliyetleri } from './malzeme-maliyet/servis.ts';
import { saatlikMaliyetler } from './saatlik-maliyet/servis.ts';
import * as yilButcesi from './yil-butcesi/servis.ts';
import { butceRaporu, raporKapsamiOku, sapmaNotuYaz, yilButcesiGorunumu } from './butce-raporu/servis.ts';
import { butceBirimleriCevabi, butceRaporuCevabi, butceRaporuKapsamiCevabi, butceRaporuSorgusu, gecerliButceCevabi, sapmaNotuGovdesi, sapmaNotuYazmaCevabi, yilButcesiAcGovdesi, yilButcesiAktarGovdesi, yilButcesiCevabi, yilButcesiDegisiklikGovdesi, yilButcesiDurumGovdesi, yilButcesiGeriGonderGovdesi, yilButcesiGonderGovdesi, yilButcesiHucreleriGovdesi, yilButcesiOnaylaGovdesi, yilButcesiParametresi, yilButcesiSorgusu, yilButcesiYazmaCevabi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { z as zod } from 'zod';
import { ikinciMenuSayacSemasi } from '#paylasilan/ikinci-menu.ts';
import {
  satisSevkleriCevabi, satisSevkleriSorgusu, satisSiparisleriCevabi, satisSiparisleriSorgusu, ayarCevabi, ayarGuncelleGovdesi, belgeCevabi, belgeDuzeltGovdesi, belgeEkleGovdesi, belgeListesiCevabi, butceGovdesi, 
  cekCevabi, cekDuzeltGovdesi, cekEkleGovdesi, cekListesiCevabi, cekSonucGovdesi, ciroGovdesi, dagilimListesiCevabi, dagitGovdesi,
  duzenliOdemeGovdesi, duzenliOdemeGuncelleGovdesi, duzenliOdemeListesiCevabi, duzenliOdemeSemasi, duzenliOdendiGovdesi, esitleGovdesi,
  aylikSeriCevabi, aylikSeriSorgusu, beklenenOdemelerCevabi, beklenenTahsilatlarCevabi, esitlemeListesiCevabi, finansListeSorgusu, iptalliListeSorgusu, finansOzetiCevabi, hesapCevabi, hesapEkleGovdesi, hesapGuncelleGovdesi, hesapListesiCevabi, donemAcGovdesi, donemKilidiDurumuCevabi, donemKilitleGovdesi, donemKilitleriCevabi, iptalGovdesi, kapanisGovdesi, onayAyariCevabi, onayAyariGovdesi, onayKararGovdesi, onayRedGovdesi, onayTalepGovdesi, onayTalepleriCevabi, onayTalepleriSorgusu, onayTalebiCevabi, onayUygulaGovdesi, onayVazgecGovdesi, onayliBosGovdesi, onayliSurumGovdesi,
  kapanisListesiCevabi, faizEkleGovdesi, faizListesiCevabi, genelGiderOraniEkleGovdesi, genelGiderOraniListesiCevabi, genelGiderOnerisiSorgusu, genelGiderOnerisiCevabi, genelGiderBelgedenEkleGovdesi, kdvOraniEkleGovdesi, kdvOraniKapatGovdesi, kdvOraniListesiCevabi, kurFaizAraligiCevabi, kurFaizAraligiSorgusu, kurFaizOzetiCevabi, kurFaizTopluCevabi, kurFaizTopluGovdesi, kurListesiCevabi, kurCiftiGovdesi, kurCiftiGuncelleGovdesi, kurCiftiListesiCevabi, oranAraligiCevabi, oranEkleGovdesi, oranListesiCevabi, oranOzetiCevabi, oranTopluCevabi, oranTopluGovdesi,
  mahsupCevabi, mahsupEkleGovdesi, mahsupListesiCevabi, odemeCevabi, odemeEkleGovdesi, odemeListesiCevabi, oneriDurumuGovdesi, oneriListesiCevabi,
  maliyetCevabi, maliyetKaldirCevabi, maliyetKaldirGovdesi, maliyetKaldirParametresi, maliyetListesiCevabi, saatlikMaliyetListesiCevabi, saatlikMaliyetTuruParametresi, malzemeMaliyetListesiCevabi, maliyetTuruParametresi, maliyetYazGovdesi, amortismanCevabi, sabitKiymetCevabi, sabitKiymetEkleGovdesi, sabitKiymetGuncelleGovdesi, sabitKiymetListesiCevabi, sabitKiymetPasifGovdesi, makineIdParametresi, makineSabitKiymetleriCevabi,
  skorListesiCevabi, vergiBeyaniGovdesi, vergiBeyaniSorgusu, vergiBeyanlariCevabi, topluAktarCevabi, topluAktarGovdesi, virmanEkleGovdesi, virmanListesiCevabi, virmanSemasi,
} from '#paylasilan/sozlesme/finans.ts';
import { butceninTamaminiGorurMu, personelBirimiGizle } from './kurallar.ts';
import type { ListeAdi } from './sorgular.ts';

// Firma kartı musteri-tedarikci modülündedir (kart #1164). Aktiflik geçişi burada kalır: pasife almayı finansın açık kayıtları
// engeller (FNS-60) ve akışı üstteki modül başlatır (ADR 0006). Yetki kartı yazma yetkisidir.
const firmaUclari = [
  uc({
    yontem: 'POST',
    yol: '/finans/firmalar/:id/pasif',
    yetki: 'musteri-tedarikci.yaz',
    parametre: kimlikParametresi,
    govde: firmaDurumGovdesi,
    cevap: firmaCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({
      firma: await servis.firmaDurumuDegistir(db, kullanici, parametre.id, govde.surum, 'pasif'),
    }),
  }),
  uc({
    yontem: 'POST',
    yol: '/finans/firmalar/:id/aktif',
    yetki: 'musteri-tedarikci.yaz',
    parametre: kimlikParametresi,
    govde: firmaDurumGovdesi,
    cevap: firmaCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({
      firma: await servis.firmaDurumuDegistir(db, kullanici, parametre.id, govde.surum, 'aktif'),
    }),
  }),
];


// =====================================================================
// Para kayıtları uçları. Okuma finans.oku; günlük kayıt finans.yaz; iptal, geri alma, tanım ve ayar kendi eylemiyle (3165 a: finans.yonet sekiz eyleme bölündü).
// =====================================================================

const oku = (yol: string, ad: ListeAdi, cevap: zod.ZodTypeAny) => uc({
  yontem: 'GET', yol, yetki: 'finans.oku', sorgu: finansListeSorgusu, cevap,
  isle: ({ db, sorgu }) => servis.listele(db, ad, sorgu),
});
type Okuyan = { islemler: readonly string[] };
const gizle = <T extends Parameters<typeof personelBirimiGizle>[1]>(k: Okuyan, b: T): T => personelBirimiGizle(butceninTamaminiGorurMu(k.islemler), b);
const satirlariGizle = <T extends Parameters<typeof personelBirimiGizle>[1], L extends { satirlar: T[] }>(k: Okuyan, l: L & { satirlar: T[] }): L => ({ ...l, satirlar: l.satirlar.map((b) => gizle(k, b)) });
const surumGovdesi = zod.object({ surum: zod.number().int().min(1) });
const anahtarCevap = zod.object({}).passthrough();

export const paraUclari = [
  // Personel kaleminin birimi yalnız bütün bütçeyi görene gider (4947 madde 22).
  uc({ yontem: 'GET', yol: '/finans/belgeler', yetki: 'finans.oku', sorgu: iptalliListeSorgusu, cevap: belgeListesiCevabi,
    isle: async ({ db, kullanici, sorgu }) => satirlariGizle(kullanici, await servis.listele<BelgeCevabi['belge']>(db, 'belge', sorgu)) }),
  uc({ yontem: 'GET', yol: '/finans/odemeler', yetki: 'finans.oku', sorgu: iptalliListeSorgusu, cevap: odemeListesiCevabi, isle: ({ db, sorgu }) => servis.listele(db, 'odeme', sorgu) }),
  oku('/finans/dagitimlar', 'dagilim', dagilimListesiCevabi),
  oku('/finans/mahsuplar', 'mahsup', mahsupListesiCevabi),
  oku('/finans/cekler', 'cek', cekListesiCevabi),
  oku('/finans/hesaplar', 'hesap', hesapListesiCevabi),
  oku('/finans/virmanlar', 'virman', virmanListesiCevabi),
  oku('/finans/kurlar', 'kur', kurListesiCevabi),
  oku('/finans/kdv-oranlari', 'kdv', kdvOraniListesiCevabi),
  oku('/finans/faizler', 'faiz', faizListesiCevabi),
  oku('/finans/kur-ciftleri', 'kurCifti', kurCiftiListesiCevabi),
  oku('/finans/oranlar', 'oran', oranListesiCevabi),
  uc({ yontem: 'GET', yol: '/finans/duzenli-odemeler', yetki: 'finans.oku', sorgu: finansListeSorgusu, cevap: duzenliOdemeListesiCevabi,
    isle: async ({ db, kullanici, sorgu }) => satirlariGizle(kullanici, await servis.listele<zod.output<typeof duzenliOdemeSemasi>>(db, 'duzenli', sorgu)) }),
  oku('/finans/bakiye-esitlemeleri', 'esitleme', esitlemeListesiCevabi),
  oku('/finans/oneri-durumlari', 'oneri', oneriListesiCevabi),
  oku('/finans/kapanis', 'kapanis', kapanisListesiCevabi),
  oku('/finans/skorlar', 'skor', skorListesiCevabi),
  uc({ yontem: 'GET', yol: '/finans/sabit-kiymetler', yetki: 'finans.oku', sorgu: finansListeSorgusu, cevap: sabitKiymetListesiCevabi,
    isle: ({ db, sorgu }) => servis.sabitKiymetleriListele(db, sorgu) }),
  // Malzemeler demirbaş kartı (1596, 1599 a): fiyat ve amortisman yalnız finansı okuyana.
  uc({ yontem: 'GET', yol: '/finans/sabit-kiymetler/makine/:makineId', yetki: 'finans.oku', parametre: makineIdParametresi, cevap: makineSabitKiymetleriCevabi,
    isle: async ({ db, parametre }) => ({ sabitKiymetler: await servis.makineSabitKiymetleri(db, parametre.makineId) }) }),
  uc({ yontem: 'GET', yol: '/finans/amortisman', yetki: 'finans.oku', cevap: amortismanCevabi, isle: ({ db }) => servis.amortismanAylari(db) }),
  // 952 a: ortak kur ve faiz şeridi her sayfadadır; giriş yapan herkes okur (yalnız kur, faiz ve giren kişi; finans rakamı yok).
  uc({ yontem: 'GET', yol: '/finans/kur-ozeti', yetki: 'oturum', sahiplik: 'yok', cevap: kurFaizOzetiCevabi, isle: ({ db }) => servis.kurFaizOzeti(db, tesisGunu(new Date())) }),
  // 1089 a: şeridin kur grafiği ve toplu yükleme önizlemesi; şerit gibi giriş yapan herkes okur (yalnız kur ve faiz).
  uc({ yontem: 'GET', yol: '/finans/kur-faiz-araligi', yetki: 'oturum', sahiplik: 'yok', sorgu: kurFaizAraligiSorgusu, cevap: kurFaizAraligiCevabi,
    isle: ({ db, sorgu }) => servis.kurFaizAraligi(db, sorgu.baslangic, sorgu.bitis) }),
  // Kart 2238: kur ve faiz matrisi; şerit gibi giriş yapan herkes okur (952 a).
  uc({ yontem: 'GET', yol: '/finans/oran-ozeti', yetki: 'oturum', sahiplik: 'yok', cevap: oranOzetiCevabi, isle: ({ db }) => servis.oranOzeti(db, tesisGunu(new Date())) }),
  uc({ yontem: 'GET', yol: '/finans/oran-araligi', yetki: 'oturum', sahiplik: 'yok', sorgu: kurFaizAraligiSorgusu, cevap: oranAraligiCevabi,
    isle: ({ db, sorgu }) => servis.oranAraligi(db, sorgu.baslangic, sorgu.bitis) }),
  uc({ yontem: 'GET', yol: '/finans/ayar', yetki: 'finans.oku', cevap: ayarCevabi, isle: async ({ db }) => ({ ayar: await servis.ayarOku(db) as zod.output<typeof ayarCevabi>['ayar'] }) }),
  uc({ yontem: 'GET', yol: '/finans/aylik-seri', yetki: 'finans.oku', sorgu: aylikSeriSorgusu, cevap: aylikSeriCevabi,
    isle: ({ db, sorgu }) => servis.aylikSeri(db, tesisGunu(new Date()), sorgu.ay) }),
  uc({ yontem: 'GET', yol: '/finans/ozet', yetki: 'finans.oku', cevap: finansOzetiCevabi, isle: ({ db }) => servis.panoOzeti(db) }),
  // Kart #1124: faturası gelmemiş satın alma siparişlerinin ödeme planı, vadeye göre.
  uc({ yontem: 'GET', yol: '/finans/beklenen-odemeler', yetki: 'finans.oku', cevap: beklenenOdemelerCevabi, isle: ({ db }) => servis.beklenenOdemeler(db) }),
  // 2540: kalanı kapatılmış siparişte aşan avansın tedarikçi alacağı; okuma finans.oku, durum finans.yaz (tekrar korumalı, sürümlü, tam denetim).
  uc({ yontem: 'GET', yol: '/finans/tedarikci-alacaklari', yetki: 'finans.oku', cevap: tedarikciAlacaklariCevabi, isle: ({ db }) => servis.tedarikciAlacaklari(db) }),
  uc({ yontem: 'POST', yol: '/finans/tedarikci-alacaklari/:id/durum', yetki: 'finans.yaz', tekrarKorumali: true, parametre: kimlikParametresi, govde: tedarikciAlacagiDurumGovdesi,
    cevap: tedarikciAlacagiCevabi, isle: ({ db, kullanici, parametre, govde }) => servis.tedarikciAlacagiDurumYaz(db, kullanici, parametre.id, govde) }),
  // 2132c: onaylı satış siparişlerinin faturalanmamış kalanı, vadeye göre.
  uc({ yontem: 'GET', yol: '/finans/beklenen-tahsilatlar', yetki: 'finans.oku', cevap: beklenenTahsilatlarCevabi, isle: ({ db }) => servis.beklenenTahsilatlar(db) }),
  // Sayaç oturumla açılır; finans.oku yoksa sayılar null döner (rakam sızmaz).
  uc({
    yontem: 'GET', yol: '/finans/menu-sayaclari', yetki: 'oturum', sahiplik: 'yok', cevap: ikinciMenuSayacSemasi,
    isle: async ({ db, kullanici }) => {
      if (!kullanici.islemler.includes('finans.oku')) return { firmalar: null, cekler: null };
      return servis.menuSayaclari(db);
    },
  }),

  // ---- belge ----
  uc({ yontem: 'POST', yol: '/finans/belgeler/ekle', yetki: 'finans.yaz', tekrarKorumali: true, govde: belgeEkleGovdesi, cevap: belgeCevabi,
    isle: async ({ db, kullanici, govde }) => ({ belge: gizle(kullanici, await servis.belgeEkle(db, kullanici, govde)) }) }),
  uc({ yontem: 'POST', yol: '/finans/belgeler/:id/duzelt', yetki: 'finans.yaz', parametre: kimlikParametresi, govde: belgeDuzeltGovdesi, cevap: belgeCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ belge: gizle(kullanici, await servis.belgeDuzelt(db, kullanici, parametre.id, govde, denetimEki)) }) }),
  uc({ yontem: 'POST', yol: '/finans/belgeler/:id/iptal', yetki: 'finans.iptal', parametre: kimlikParametresi, govde: iptalGovdesi, cevap: belgeCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ belge: gizle(kullanici, await servis.belgeIptal(db, kullanici, parametre.id, govde, denetimEki)) }) }),

  // ---- ödeme, dağıtım, mahsup ----
  uc({ yontem: 'POST', yol: '/finans/odemeler/ekle', yetki: 'finans.yaz', tekrarKorumali: true, govde: odemeEkleGovdesi, cevap: odemeCevabi,
    isle: async ({ db, kullanici, govde }) => ({ odeme: await servis.odemeEkle(db, kullanici, govde) }) }),
  uc({ yontem: 'POST', yol: '/finans/odemeler/:id/dagit', yetki: 'finans.yaz', tekrarKorumali: true, parametre: kimlikParametresi, govde: dagitGovdesi, cevap: odemeCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ odeme: await servis.odemeDagit(db, kullanici, parametre.id, govde) }) }),
  uc({ yontem: 'POST', yol: '/finans/odemeler/:id/iptal', yetki: 'finans.iptal', parametre: kimlikParametresi, govde: iptalGovdesi, cevap: odemeCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ odeme: await servis.odemeIptal(db, kullanici, parametre.id, govde, denetimEki) }) }),
  uc({ yontem: 'POST', yol: '/finans/dagitimlar/:id/iptal', yetki: 'finans.iptal', parametre: kimlikParametresi, govde: onayliBosGovdesi, cevap: zod.object({ belge: belgeCevabi.shape.belge, odeme: odemeCevabi.shape.odeme }),
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => {
      const sonuc = await servis.dagilimIptalEt(db, kullanici, parametre.id, govde, denetimEki);
      return { ...sonuc, belge: gizle(kullanici, sonuc.belge) };
    } }),
  uc({ yontem: 'POST', yol: '/finans/mahsuplar/ekle', yetki: 'finans.yaz', tekrarKorumali: true, govde: mahsupEkleGovdesi, cevap: mahsupCevabi,
    isle: async ({ db, kullanici, govde }) => ({ mahsup: await servis.mahsupEkle(db, kullanici, govde) as zod.output<typeof mahsupCevabi>['mahsup'] }) }),
  uc({ yontem: 'POST', yol: '/finans/mahsuplar/:id/iptal', yetki: 'finans.iptal', parametre: kimlikParametresi, govde: onayliSurumGovdesi, cevap: mahsupCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ mahsup: await servis.mahsupIptalEt(db, kullanici, parametre.id, govde, denetimEki) as zod.output<typeof mahsupCevabi>['mahsup'] }) }),

  // ---- çek ve senet ----
  uc({ yontem: 'POST', yol: '/finans/cekler/ekle', yetki: 'finans.yaz', tekrarKorumali: true, govde: cekEkleGovdesi, cevap: cekCevabi,
    isle: async ({ db, kullanici, govde }) => ({ cek: await servis.cekEkle(db, kullanici, govde) }) }),
  uc({ yontem: 'POST', yol: '/finans/cekler/:id/duzelt', yetki: 'finans.yaz', parametre: kimlikParametresi, govde: cekDuzeltGovdesi, cevap: cekCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ cek: await servis.cekDuzelt(db, kullanici, parametre.id, govde, denetimEki) }) }),
  uc({ yontem: 'POST', yol: '/finans/cekler/:id/tahsile-ver', yetki: 'finans.yaz', parametre: kimlikParametresi, govde: surumGovdesi, cevap: cekCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ cek: await servis.cekKomutu(db, kullanici, parametre.id, 'tahsile-ver', govde, denetimEki) }) }),
  uc({ yontem: 'POST', yol: '/finans/cekler/:id/tahsil', yetki: 'finans.yaz', parametre: kimlikParametresi, govde: cekSonucGovdesi, cevap: cekCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ cek: await servis.cekKomutu(db, kullanici, parametre.id, 'tahsil', govde, denetimEki) }) }),
  uc({ yontem: 'POST', yol: '/finans/cekler/:id/odendi', yetki: 'finans.yaz', parametre: kimlikParametresi, govde: cekSonucGovdesi, cevap: cekCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ cek: await servis.cekKomutu(db, kullanici, parametre.id, 'odendi', govde, denetimEki) }) }),
  uc({ yontem: 'POST', yol: '/finans/cekler/:id/ciro', yetki: 'finans.yaz', tekrarKorumali: true, parametre: kimlikParametresi, govde: ciroGovdesi, cevap: cekCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ cek: await servis.cekKomutu(db, kullanici, parametre.id, 'ciro', govde, denetimEki) }) }),
  uc({ yontem: 'POST', yol: '/finans/cekler/:id/karsiliksiz', yetki: 'finans.cek-yonet', parametre: kimlikParametresi, govde: servis.karsiliksizGovdesi, cevap: cekCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ cek: await servis.cekKomutu(db, kullanici, parametre.id, 'karsiliksiz', govde, denetimEki) }) }),
  uc({ yontem: 'POST', yol: '/finans/cekler/:id/geri-al', yetki: 'finans.cek-yonet', parametre: kimlikParametresi, govde: onayliSurumGovdesi, cevap: cekCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ cek: await servis.cekKomutu(db, kullanici, parametre.id, 'geri-al', govde, denetimEki) }) }),
  uc({ yontem: 'POST', yol: '/finans/cekler/:id/iptal', yetki: 'finans.cek-yonet', parametre: kimlikParametresi, govde: onayliSurumGovdesi, cevap: cekCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ cek: await servis.cekKomutu(db, kullanici, parametre.id, 'iptal', govde, denetimEki) }) }),

  // ---- hesap, virman ----
  uc({ yontem: 'POST', yol: '/finans/hesaplar/ekle', yetki: 'finans.hesap-yonet', govde: hesapEkleGovdesi, cevap: hesapCevabi,
    isle: async ({ db, kullanici, govde }) => ({ hesap: await servis.hesapEkle(db, kullanici, govde) as zod.output<typeof hesapCevabi>['hesap'] }) }),
  uc({ yontem: 'POST', yol: '/finans/hesaplar/:id/guncelle', yetki: 'finans.hesap-yonet', parametre: kimlikParametresi, govde: hesapGuncelleGovdesi, cevap: hesapCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ hesap: await servis.hesapGuncelle(db, kullanici, parametre.id, govde, denetimEki) as zod.output<typeof hesapCevabi>['hesap'] }) }),
  uc({ yontem: 'POST', yol: '/finans/hesaplar/:id/pasif', yetki: 'finans.hesap-yonet', parametre: kimlikParametresi, govde: surumGovdesi, cevap: hesapCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ hesap: await servis.hesapDurumu(db, kullanici, parametre.id, govde.surum, false) as zod.output<typeof hesapCevabi>['hesap'] }) }),
  uc({ yontem: 'POST', yol: '/finans/hesaplar/:id/aktif', yetki: 'finans.hesap-yonet', parametre: kimlikParametresi, govde: surumGovdesi, cevap: hesapCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ hesap: await servis.hesapDurumu(db, kullanici, parametre.id, govde.surum, true) as zod.output<typeof hesapCevabi>['hesap'] }) }),
  uc({ yontem: 'POST', yol: '/finans/hesaplar/:id/esitle', yetki: 'finans.hesap-yonet', tekrarKorumali: true, parametre: kimlikParametresi, govde: esitleGovdesi, cevap: hesapCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ hesap: await servis.hesapEsitle(db, kullanici, parametre.id, govde, denetimEki) as zod.output<typeof hesapCevabi>['hesap'] }) }),
  uc({ yontem: 'POST', yol: '/finans/virmanlar/ekle', yetki: 'finans.yaz', tekrarKorumali: true, govde: virmanEkleGovdesi, cevap: zod.object({ virman: virmanSemasi }),
    isle: async ({ db, kullanici, govde }) => ({ virman: await servis.virmanEkle(db, kullanici, govde) as zod.output<typeof virmanSemasi> }) }),
  uc({ yontem: 'POST', yol: '/finans/virmanlar/:id/iptal', yetki: 'finans.iptal', parametre: kimlikParametresi, govde: onayliSurumGovdesi, cevap: zod.object({ virman: virmanSemasi }),
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ virman: await servis.virmanIptal(db, kullanici, parametre.id, govde, denetimEki) as zod.output<typeof virmanSemasi> }) }),

  // ---- tanımlar ve ayar ----
  uc({ yontem: 'POST', yol: '/finans/faizler/ekle', yetki: 'finans.kur-yaz', tekrarKorumali: true, govde: faizEkleGovdesi, cevap: anahtarCevap, isle: ({ db, kullanici, govde }) => servis.faizEkle(db, kullanici, govde) }),
  // 1087 a: toplu yükleme tek tek girişle aynı işlemdir (muhasebe ve satın alma).
  uc({ yontem: 'POST', yol: '/finans/kur-ciftleri/ekle', yetki: 'finans.kur-yaz', tekrarKorumali: true, govde: kurCiftiGovdesi, cevap: anahtarCevap, isle: ({ db, kullanici, govde }) => servis.kurCiftiEkle(db, kullanici, govde) }),
  uc({ yontem: 'POST', yol: '/finans/kur-ciftleri/guncelle', yetki: 'finans.kur-yaz', tekrarKorumali: true, govde: kurCiftiGuncelleGovdesi, cevap: anahtarCevap,
    isle: ({ db, kullanici, govde, denetimEki }) => servis.kurCiftiGuncelle(db, kullanici, govde, denetimEki) }),
  uc({ yontem: 'POST', yol: '/finans/oranlar/ekle', yetki: 'finans.kur-yaz', tekrarKorumali: true, govde: oranEkleGovdesi, cevap: anahtarCevap, isle: ({ db, kullanici, govde }) => servis.oranEkle(db, kullanici, govde) }),
  uc({ yontem: 'POST', yol: '/finans/oranlar/toplu-yukle', yetki: 'finans.kur-yaz', tekrarKorumali: true, govde: oranTopluGovdesi, cevap: oranTopluCevabi,
    isle: ({ db, kullanici, govde }) => servis.oranTopluYukle(db, kullanici, govde) }),
  uc({ yontem: 'POST', yol: '/finans/kur-faiz/toplu-yukle', yetki: 'finans.kur-yaz', tekrarKorumali: true, govde: kurFaizTopluGovdesi, cevap: kurFaizTopluCevabi,
    isle: ({ db, kullanici, govde }) => servis.kurFaizTopluYukle(db, kullanici, govde) }),
  // 260 a: satış formundaki sipariş seçimi; fatura yazanın yetkisiyle (sipariş no ve durumu, tutar yok).
  uc({ yontem: 'GET', yol: '/finans/satis-siparisleri', yetki: 'finans.yaz', sorgu: satisSiparisleriSorgusu, cevap: satisSiparisleriCevabi,
    isle: ({ db, sorgu }) => servis.satisSiparisleri(db, sorgu.firmaId) }),
  uc({ yontem: 'GET', yol: '/finans/satis-sevkleri', yetki: 'finans.yaz', sorgu: satisSevkleriSorgusu, cevap: satisSevkleriCevabi,
    isle: ({ db, sorgu }) => servis.satisSevkleriOku(db, sorgu.siparisId) }),
  // Genel gider oranı maliyet tanımıdır: birim maliyetlerle aynı yetkiler (okuma finans.maliyet-oku, yazma finans.oran-yaz).
  uc({ yontem: 'GET', yol: '/finans/genel-gider-oranlari', yetki: 'finans.maliyet-oku', sorgu: finansListeSorgusu, cevap: genelGiderOraniListesiCevabi,
    isle: ({ db, sorgu }) => servis.listele(db, 'genelGider', sorgu) }),
  uc({ yontem: 'POST', yol: '/finans/genel-gider-oranlari/ekle', yetki: 'finans.oran-yaz', tekrarKorumali: true, govde: genelGiderOraniEkleGovdesi, cevap: anahtarCevap,
    isle: ({ db, kullanici, govde }) => servis.genelGiderOraniEkle(db, kullanici, govde) }),
  // 2594 b: belgelerden bileşenli öneri ve kayıt; tutarlar sunucuda hesaplanır.
  uc({ yontem: 'GET', yol: '/finans/genel-gider-oranlari/oneri', yetki: 'finans.maliyet-oku', sorgu: genelGiderOnerisiSorgusu, cevap: genelGiderOnerisiCevabi,
    isle: ({ db, sorgu }) => genelGider.genelGiderOnerisi(db, sorgu.ay) }),
  uc({ yontem: 'POST', yol: '/finans/genel-gider-oranlari/belgeden-ekle', yetki: 'finans.oran-yaz', tekrarKorumali: true, govde: genelGiderBelgedenEkleGovdesi, cevap: anahtarCevap,
    isle: ({ db, kullanici, govde }) => genelGider.belgeSatiriKaydet(db, kullanici, govde) }),
  uc({ yontem: 'POST', yol: '/finans/sabit-kiymetler/ekle', yetki: 'finans.sabit-kiymet', tekrarKorumali: true, govde: sabitKiymetEkleGovdesi, cevap: sabitKiymetCevabi,
    isle: async ({ db, kullanici, govde }) => ({ sabitKiymet: await servis.sabitKiymetEkle(db, kullanici, govde) }) }),
  uc({ yontem: 'POST', yol: '/finans/sabit-kiymetler/:id/guncelle', yetki: 'finans.sabit-kiymet', parametre: kimlikParametresi, govde: sabitKiymetGuncelleGovdesi, cevap: sabitKiymetCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ sabitKiymet: await servis.sabitKiymetGuncelle(db, kullanici, parametre.id, govde, denetimEki) }) }),
  uc({ yontem: 'POST', yol: '/finans/sabit-kiymetler/:id/pasif', yetki: 'finans.sabit-kiymet', parametre: kimlikParametresi, govde: sabitKiymetPasifGovdesi, cevap: sabitKiymetCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ sabitKiymet: await servis.sabitKiymetPasif(db, kullanici, parametre.id, govde, denetimEki) }) }),
  uc({ yontem: 'GET', yol: '/finans/maliyetler/:tur', yetki: 'finans.maliyet-oku', parametre: maliyetTuruParametresi, sorgu: finansListeSorgusu, cevap: maliyetListesiCevabi,
    isle: ({ db, parametre, sorgu }) => servis.maliyetleriListele(db, parametre.tur, sorgu) }),
  uc({ yontem: 'POST', yol: '/finans/maliyetler/:tur/yaz', yetki: 'finans.maliyet-yaz', parametre: maliyetTuruParametresi, govde: maliyetYazGovdesi, cevap: maliyetCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ maliyet: await servis.maliyetYaz(db, kullanici, parametre.tur, govde) }) }),
  // 2593 (2589 b): istasyon saatlik maliyeti Finans sayfasında; kaynak listesi adlarıyla, maliyeti yoksa null. Kişi türü yok (2598 c).
  uc({ yontem: 'GET', yol: '/finans/saatlik-maliyetler/:tur', yetki: 'finans.maliyet-oku', parametre: saatlikMaliyetTuruParametresi, cevap: saatlikMaliyetListesiCevabi,
    isle: async ({ db, parametre }) => ({ satirlar: await saatlikMaliyetler(db, parametre.tur) }) }),
  // 4106 (a): satın alınan malzemenin birim maliyeti Finans sayfasında; rotalı kart listede yok. Yazma ve kaldırma /finans/maliyetler/malzeme uçlarıdır.
  uc({ yontem: 'GET', yol: '/finans/malzeme-maliyetleri', yetki: 'finans.maliyet-oku', cevap: malzemeMaliyetListesiCevabi,
    isle: ({ db }) => malzemeMaliyetleri(db) }),
  // 2574: kaldırılan maliyet yeniden bilinmiyordur; yetki yazmayla aynı. Silinen değer denetim ekindedir.
  uc({ yontem: 'POST', yol: '/finans/maliyetler/:tur/:anahtar/kaldir', yetki: 'finans.maliyet-yaz', tekrarKorumali: true, parametre: maliyetKaldirParametresi, govde: maliyetKaldirGovdesi, cevap: maliyetKaldirCevabi,
    isle: async ({ db, parametre, govde, denetimEki }) => ({ kaldirilan: await maliyetKaldir(db, parametre.tur, parametre.anahtar, govde.surum, denetimEki) }) }),
  uc({ yontem: 'POST', yol: '/finans/kdv-oranlari/ekle', yetki: 'finans.oran-yaz', govde: kdvOraniEkleGovdesi, cevap: anahtarCevap, isle: ({ db, kullanici, govde }) => servis.kdvOraniEkle(db, kullanici, govde) }),
  uc({ yontem: 'POST', yol: '/finans/kdv-oranlari/kapat', yetki: 'finans.oran-yaz', govde: kdvOraniKapatGovdesi, cevap: anahtarCevap, isle: ({ db, kullanici, govde }) => servis.kdvOraniKapat(db, kullanici, govde) }),
  uc({ yontem: 'POST', yol: '/finans/duzenli-odemeler/ekle', yetki: 'finans.duzenli-odeme', tekrarKorumali: true, govde: duzenliOdemeGovdesi, cevap: zod.object({ duzenli: duzenliOdemeSemasi }),
    isle: async ({ db, kullanici, govde }) => ({ duzenli: gizle(kullanici, await servis.duzenliEkle(db, kullanici, govde) as zod.output<typeof duzenliOdemeSemasi>) }) }),
  uc({ yontem: 'POST', yol: '/finans/duzenli-odemeler/:id/guncelle', yetki: 'finans.duzenli-odeme', parametre: kimlikParametresi, govde: duzenliOdemeGuncelleGovdesi, cevap: zod.object({ duzenli: duzenliOdemeSemasi }),
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ duzenli: gizle(kullanici, await servis.duzenliGuncelle(db, kullanici, parametre.id, govde, denetimEki) as zod.output<typeof duzenliOdemeSemasi>) }) }),
  uc({ yontem: 'POST', yol: '/finans/duzenli-odemeler/:id/odendi', yetki: 'finans.yaz', tekrarKorumali: true, parametre: kimlikParametresi, govde: duzenliOdendiGovdesi, cevap: belgeCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ belge: gizle(kullanici, await servis.duzenliOdendi(db, kullanici, parametre.id, govde, denetimEki)) }) }),
  uc({ yontem: 'POST', yol: '/finans/butce/belirle', yetki: 'finans.ayar', govde: butceGovdesi, cevap: anahtarCevap, isle: ({ db, kullanici, govde }) => servis.butceBelirle(db, kullanici, govde) }),
  uc({ yontem: 'POST', yol: '/finans/ayar/guncelle', yetki: 'finans.ayar', govde: ayarGuncelleGovdesi, cevap: ayarCevabi,
    isle: async ({ db, kullanici, govde, denetimEki }) => ({ ayar: await servis.ayarGuncelle(db, kullanici, govde, denetimEki) as zod.output<typeof ayarCevabi>['ayar'] }) }),
  uc({ yontem: 'POST', yol: '/finans/toplu-ice-aktar', yetki: 'finans.ayar', tekrarKorumali: true, denetim: 'govdesiz', govde: topluAktarGovdesi, cevap: topluAktarCevabi,
    isle: ({ db, kullanici, govde }) => servis.topluAktar(db, kullanici, govde) }),

  // ---- danışman ve süreç ----
  uc({ yontem: 'POST', yol: '/finans/oneriler/durum', yetki: 'finans.yaz', govde: oneriDurumuGovdesi, cevap: anahtarCevap, isle: ({ db, kullanici, govde }) => servis.oneriDurumu(db, kullanici, govde) }),
  // Vergi beyanı (1846): okuma finans.oku, işaret ayrı işlem; zaman ve kişi sunucudan.
  uc({ yontem: 'GET', yol: '/finans/vergi-beyanlari', yetki: 'finans.oku', sorgu: vergiBeyaniSorgusu, cevap: vergiBeyanlariCevabi,
    isle: ({ db, sorgu }) => servis.vergiBeyanlari(db, sorgu.baslangic, sorgu.bitis, tesisGunu(new Date())) }),
  uc({ yontem: 'POST', yol: '/finans/vergi-beyani/isaretle', yetki: 'finans.beyan-yaz', tekrarKorumali: true, govde: vergiBeyaniGovdesi, cevap: vergiBeyaniGovdesi,
    isle: ({ db, kullanici, govde }) => servis.vergiBeyaniIsaretle(db, kullanici, govde, tesisGunu(new Date())) }),
  // 3673: ikinci kişi onayı. Eşik yazma finans.onay-ayar (yalnız yönetici); talep açma ve kullanma komutun kendi yetkisiyle; karar finans.onay (Müdür, Genel Müdür ve yönetici).
  uc({ yontem: 'GET', yol: '/finans/onay-ayari', yetki: 'finans.oku', cevap: onayAyariCevabi, isle: async ({ db }) => ({ ayar: await servis.onayAyariOku(db) }) }),
  uc({ yontem: 'POST', yol: '/finans/onay-ayari', yetki: 'finans.onay-ayar', tekrarKorumali: true, govde: onayAyariGovdesi, cevap: onayAyariCevabi,
    isle: async ({ db, kullanici, govde, denetimEki }) => ({ ayar: await servis.onayAyariYaz(db, kullanici, govde, denetimEki) }) }),
  uc({ yontem: 'GET', yol: '/finans/onay-talepleri', yetki: 'finans.oku', sorgu: onayTalepleriSorgusu, cevap: onayTalepleriCevabi,
    isle: async ({ db, sorgu }) => ({ talepler: await servis.onayTalepleri(db, sorgu.durum ?? null) }) }),
  uc({ yontem: 'POST', yol: '/finans/onay-talepleri/ac', yetki: 'finans.yaz', tekrarKorumali: true, govde: onayTalepGovdesi, cevap: onayTalebiCevabi,
    isle: async ({ db, kullanici, govde, gunluk }) => ({ talep: await servis.onayTalepAc(db, kullanici, govde, gunluk) }) }),
  uc({ yontem: 'POST', yol: '/finans/onay-talepleri/:id/onayla', yetki: 'finans.onay', tekrarKorumali: true, parametre: kimlikParametresi, govde: onayKararGovdesi, cevap: onayTalebiCevabi,
    isle: async ({ db, kullanici, parametre, govde, gunluk }) => ({ talep: await servis.onayKararVer(db, kullanici, parametre.id, govde.surum, 'onaylandi', govde.not, gunluk) }) }),
  uc({ yontem: 'POST', yol: '/finans/onay-talepleri/:id/reddet', yetki: 'finans.onay', tekrarKorumali: true, parametre: kimlikParametresi, govde: onayRedGovdesi, cevap: onayTalebiCevabi,
    isle: async ({ db, kullanici, parametre, govde, gunluk }) => ({ talep: await servis.onayKararVer(db, kullanici, parametre.id, govde.surum, 'reddedildi', govde.not, gunluk) }) }),
  // 3971: onaylanan komutu talep eden kişi kayıtlı gövdeyle uygular; komutun kendi yetkisi serviste denetlenir.
  uc({ yontem: 'POST', yol: '/finans/onay-talepleri/:id/uygula', yetki: 'finans.yaz', tekrarKorumali: true, parametre: kimlikParametresi, govde: onayUygulaGovdesi, cevap: onayTalebiCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => ({ talep: await servis.onayUygula(db, kullanici, parametre.id, govde.surum, denetimEki, govde.onaylananUyarilar) }) }),
  uc({ yontem: 'POST', yol: '/finans/onay-talepleri/:id/vazgec', yetki: 'finans.yaz', tekrarKorumali: true, parametre: kimlikParametresi, govde: onayVazgecGovdesi, cevap: onayTalebiCevabi,
    isle: async ({ db, kullanici, parametre, govde, gunluk }) => ({ talep: await servis.onayTalepVazgec(db, kullanici, parametre.id, govde.surum, gunluk) }) }),

  // 3672: dönem kilidi. Kilit finans.yaz; açma yalnız yönetici (finans.donem-ac, hiçbir role verilmez) ve gerekçeli.
  uc({ yontem: 'GET', yol: '/finans/donem-kilitleri', yetki: 'finans.oku', cevap: donemKilitleriCevabi, isle: ({ db }) => servis.donemKilitleri(db, tesisGunu(new Date())) }),
  uc({ yontem: 'POST', yol: '/finans/donem-kilitle', yetki: 'finans.yaz', tekrarKorumali: true, kilitlenmedeYinele: true, govde: donemKilitleGovdesi, cevap: donemKilidiDurumuCevabi,
    isle: ({ db, kullanici, govde, denetimEki }) => servis.donemKilitle(db, kullanici, govde, tesisGunu(new Date()), denetimEki) }),
  uc({ yontem: 'POST', yol: '/finans/donem-ac', yetki: 'finans.donem-ac', tekrarKorumali: true, kilitlenmedeYinele: true, govde: donemAcGovdesi, cevap: donemKilidiDurumuCevabi,
    isle: ({ db, kullanici, govde, denetimEki }) => servis.donemAc(db, kullanici, govde, denetimEki) }),
  uc({ yontem: 'POST', yol: '/finans/kapanis/isaretle', yetki: 'finans.yaz', govde: kapanisGovdesi, cevap: anahtarCevap, isle: ({ db, kullanici, govde }) => servis.kapanisIsaretle(db, kullanici, govde) }),
];

// 4947 madde 22: yıllık bütçe. Taslağı yalnız giren ve onaylayan görür; hesaplar yalnız geçerli (onaylı) bütçeyi okur.
const BUTCE_OKUMA = { biri: ['finans.butce-yaz', 'finans.butce-onayla'] } as const;
const RAPOR_OKUMA = { biri: ['finans.butce-yaz', 'finans.butce-onayla', 'finans.oku'] } as const;
const yilButcesiUclari = [
  uc({ yontem: 'GET', yol: '/finans/butce-birimleri', yetki: 'finans.oku', cevap: butceBirimleriCevabi,
    isle: async ({ db }) => ({ birimler: (await yilButcesi.birimler(db)).map(({ no, ad }) => ({ no, ad })) }) }),
  uc({ yontem: 'GET', yol: '/finans/gecerli-butce', yetki: 'finans.oku', cevap: gecerliButceCevabi, isle: ({ db }) => yilButcesi.gecerliButce(db, tesisGunu(new Date())) }),
  uc({ yontem: 'GET', yol: '/finans/yil-butcesi', yetki: BUTCE_OKUMA, sorgu: yilButcesiSorgusu, cevap: yilButcesiCevabi, isle: ({ db, sorgu }) => yilButcesiGorunumu(db, sorgu.yil, sorgu.surumNo, tesisGunu(new Date())) }),
  // Birim müdürü finans.oku ile yalnız kendi birimini, personel hariç görür; kapsamı servis denetler.
  uc({ yontem: 'GET', yol: '/finans/butce-raporu', yetki: RAPOR_OKUMA, sorgu: butceRaporuSorgusu, cevap: butceRaporuCevabi,
    isle: ({ db, kullanici, sorgu }) => butceRaporu(db, kullanici, { yil: sorgu.yil, ay: sorgu.ay, birim: sorgu.birim, bugun: tesisGunu(new Date()) }) }),
  uc({ yontem: 'GET', yol: '/finans/butce-raporu/kapsam', yetki: RAPOR_OKUMA, cevap: butceRaporuKapsamiCevabi, isle: ({ db, kullanici }) => raporKapsamiOku(db, kullanici) }),
  uc({ yontem: 'POST', yol: '/finans/butce-raporu/sapma-notu', yetki: RAPOR_OKUMA, tekrarKorumali: true, govde: sapmaNotuGovdesi, cevap: sapmaNotuYazmaCevabi,
    isle: ({ db, kullanici, govde }) => sapmaNotuYaz(db, kullanici, { ...govde, bugun: tesisGunu(new Date()) }) }),
  uc({ yontem: 'POST', yol: '/finans/yil-butcesi/ac', yetki: 'finans.butce-yaz', tekrarKorumali: true, govde: yilButcesiAcGovdesi, cevap: yilButcesiYazmaCevabi,
    isle: ({ db, kullanici, govde }) => yilButcesi.yilButcesiAc(db, kullanici, govde.yil, tesisGunu(new Date())) }),
  uc({ yontem: 'POST', yol: '/finans/yil-butcesi/degisiklik', yetki: 'finans.butce-yaz', tekrarKorumali: true, govde: yilButcesiDegisiklikGovdesi, cevap: yilButcesiYazmaCevabi,
    isle: ({ db, kullanici, govde }) => yilButcesi.degisiklikAc(db, kullanici, govde, tesisGunu(new Date())) }),
  uc({ yontem: 'POST', yol: '/finans/yil-butcesi/:id/baslangic', yetki: 'finans.butce-yaz', tekrarKorumali: true, parametre: yilButcesiParametresi, govde: yilButcesiDurumGovdesi, cevap: yilButcesiYazmaCevabi,
    isle: ({ db, parametre, govde }) => yilButcesi.baslangiciIlerlet(db, parametre.id, govde.surum, tesisGunu(new Date())) }),
  uc({ yontem: 'POST', yol: '/finans/yil-butcesi/:id/aktar', yetki: 'finans.butce-yaz', tekrarKorumali: true, parametre: yilButcesiParametresi, govde: yilButcesiAktarGovdesi, cevap: yilButcesiYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => yilButcesi.aktar(db, kullanici, parametre.id, govde) }),
  uc({ yontem: 'POST', yol: '/finans/yil-butcesi/:id/vazgec', yetki: 'finans.butce-yaz', tekrarKorumali: true, parametre: yilButcesiParametresi, govde: yilButcesiDurumGovdesi, cevap: yilButcesiYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => yilButcesi.durumDegistir(db, kullanici, parametre.id, govde.surum, 'vazgec', null, tesisGunu(new Date())) }),
  uc({ yontem: 'POST', yol: '/finans/yil-butcesi/:id/tutarlar', yetki: 'finans.butce-yaz', tekrarKorumali: true, parametre: yilButcesiParametresi, govde: yilButcesiHucreleriGovdesi, cevap: yilButcesiYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => yilButcesi.hucreleriYaz(db, kullanici, parametre.id, govde) }),
  uc({ yontem: 'POST', yol: '/finans/yil-butcesi/:id/eskiden-doldur', yetki: 'finans.butce-yaz', tekrarKorumali: true, parametre: yilButcesiParametresi, govde: yilButcesiDurumGovdesi, cevap: yilButcesiYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => yilButcesi.eskidenDoldur(db, kullanici, parametre.id, govde.surum) }),
  uc({ yontem: 'POST', yol: '/finans/yil-butcesi/:id/gonder', yetki: 'finans.butce-yaz', tekrarKorumali: true, parametre: yilButcesiParametresi, govde: yilButcesiGonderGovdesi, cevap: yilButcesiYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => yilButcesi.durumDegistir(db, kullanici, parametre.id, govde.surum, 'gonder', govde.gerekce, tesisGunu(new Date())) }),
  uc({ yontem: 'POST', yol: '/finans/yil-butcesi/:id/geri-cek', yetki: 'finans.butce-yaz', tekrarKorumali: true, parametre: yilButcesiParametresi, govde: yilButcesiDurumGovdesi, cevap: yilButcesiYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => yilButcesi.durumDegistir(db, kullanici, parametre.id, govde.surum, 'geri_cek', null, tesisGunu(new Date())) }),
  uc({ yontem: 'POST', yol: '/finans/yil-butcesi/:id/geri-gonder', yetki: 'finans.butce-onayla', tekrarKorumali: true, parametre: yilButcesiParametresi, govde: yilButcesiGeriGonderGovdesi, cevap: yilButcesiYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => yilButcesi.durumDegistir(db, kullanici, parametre.id, govde.surum, 'geri_gonder', govde.neden, tesisGunu(new Date())) }),
  uc({ yontem: 'POST', yol: '/finans/yil-butcesi/:id/onayla', yetki: 'finans.butce-onayla', tekrarKorumali: true, parametre: yilButcesiParametresi, govde: yilButcesiOnaylaGovdesi, cevap: yilButcesiYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => yilButcesi.durumDegistir(db, kullanici, parametre.id, govde.surum, 'onayla', govde.not, tesisGunu(new Date())) }),
  uc({ yontem: 'POST', yol: '/finans/yil-butcesi/:id/onay-geri-al', yetki: 'finans.butce-onayla', tekrarKorumali: true, parametre: yilButcesiParametresi, govde: yilButcesiGeriGonderGovdesi, cevap: yilButcesiYazmaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => yilButcesi.durumDegistir(db, kullanici, parametre.id, govde.surum, 'onay_geri_al', govde.neden, tesisGunu(new Date())) }),
];

export const uclar = [...firmaUclari, ...paraUclari, ...yilButcesiUclari];
