import { uc } from '#cekirdek/uc.ts';
import { yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import {
  adetDenemesiCevabi, adetDenemesiSorgusu, atolyeTaslaklariCevabi, denemeTaslagiGovdesi, idParametresi, kapatGovdesi, planTaslaklariCevabi, terminDenemesiCevabi, terminDenemesiSorgusu, terminOnayGovdesi, iskontoOnayGovdesi, malzemeSecenekSorgusu, malzemeSecenekleriCevabi, birimSecenekleriCevabi, iptalGovdesi, siparisArsivGovdesi, kartBaglaGovdesi, teklifProjeGovdesi, teklifProjeSecenekleriCevabi, teklifProjeSecenekleriSorgusu, onayGeriAlGovdesi, onayGovdesi, siparisAyrintiSemasi, siparisDonusumCevabi, siparisDonusumGovdesi, teklifSiparisUygulaGovdesi,
  siparisEkleGovdesi, siparisGuncelleGovdesi, siparisListesiCevabi, siparisRevizyonGovdesi, siparisRevizyonlariCevabi, siparisListesiSorgusu, siparisOzetiCevabi, teklifAyrintiCevabi, terminDagilimiCevabi, teklifEkleGovdesi,
  teklifGuncelleGovdesi, teklifKabulGovdesi, teklifListesiCevabi, teklifListesiSorgusu, teklifNotGovdesi, teklifSatirParametresi,
  teklifDuzenleGovdesi, teklifSurumuGovdesi, teklifArsivGovdesi, teklifOnaySiniriCevabi, teklifSilGovdesi, teklifSilmeCevabi, teklifFormuCevabi, teklifFormuKurumKaydetGovdesi, teklifFormuMetniGovdesi, siparisFormuMetniCevabi, teklifFormuSorgusu, teklifFormuVerisiCevabi, teklifFormuSablonKaydetGovdesi,
  teklifFormuSablonKopyalaGovdesi, teklifFormuVarsayilanGovdesi,
  topluSiparisDenetleCevabi, topluSiparisDenetleGovdesi, topluSiparisYukleCevabi, topluSiparisYukleGovdesi,
  siparisBirimleriCevabi, siparisBirimiEkleGovdesi, siparisBirimiGuncelleGovdesi,
  odemeSecenegiEkleGovdesi, odemeSecenegiGuncelleGovdesi, odemeSecenekleriCevabi,
} from '#paylasilan/sozlesme/siparisler.ts';
import {
  rfqAyrintiSemasi, rfqBekletGovdesi, rfqBelgeEtiketGovdesi, rfqBelgeleriCevabi, teklifBelgeleriCevabi, rfqDegerlendirmeGovdesi, rfqEkleGovdesi, rfqOnTeknikYazGovdesi, rfqGuncelleGovdesi, rfqIptalGovdesi, rfqKararGovdesi, rfqListesiCevabi,
  rfqListesiSorgusu, rfqSurumGovdesi, rfqToplantilariCevabi, rfqYenidenDegerlendirGovdesi,
} from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { AdetDenemesiCevabi, AtolyeTaslagi, PlanTaslagi, SiparisAyrintisi, TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { siparisIadeKarariGovdesi, siparisIadeleriCevabi } from '#paylasilan/sozlesme/siparis-iadesi.ts';
import { iadeKarariVer, siparisIadeleri } from './iade/servis.ts';
import { FIYAT_YETKISI_YOK, denemeSuzgeci, siparisAyrintisiFiyatsiz, siparisListeSatiriFiyatsiz, teklifFiyatsiz } from './kurallar.ts';
import * as servis from './servis.ts';
import { kokNedenYazIsle, teslimPerformansi } from './teslim-performansi.ts';
import { kokNedenYazCevabi, kokNedenYazGovdesi, teslimPerformansiCevabi, teslimPerformansiSorgusu } from '#paylasilan/sozlesme/teslim-performansi.ts';
import { birlesikSiparisCevabi, birlesikSiparisSorgusu, birlesikTeklifCevabi, birlesikTeklifSorgusu } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import * as birimler from './birim-servis.ts';
import * as odeme from './odeme/servis.ts';
import * as toplu from './toplu-yukleme.ts';
import * as deneme from './teklif-deneme.ts';
import * as form from './teklif-formu.ts';
import * as teklifEpostasi from './teklif-epostasi.ts';
import { teklifEpostasiGecmisiCevabi, teklifEpostasiGovdesi, teklifEpostasiHazirligiCevabi, teklifEpostasiSorgusu, teklifEpostasiTaslagiCevabi } from '#paylasilan/sozlesme/siparisler-teklif-epostasi.ts';
import * as teklif from './teklif-servis.ts';
import * as rfq from './rfq-servis.ts';
import * as belgeler from './rfq-belgeleri.ts';
import * as formlar from './rfq-formlari.ts';
import * as toplantilar from './rfq-toplantilari.ts';
import { formSablonKaydetGovdesi, formSablonlariCevabi, formYazGovdesi, rfqFormTuruSemasi, type FormYazVerisi, type RfqFormTuru } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { RfqAyrintisi, RfqOnTeknikYazVerisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { Db } from '#cekirdek/db.ts';
import { z } from 'zod';

// 180: fiyatı ve maliyeti yalnız `siparisler.fiyat-oku` olan görür; bütün cevaplar buradan geçer, servis ve disari dolu kalır.
const FIYAT_ISLEMI = 'siparisler.fiyat-oku';
const RFQ_OKUMA = { biri: ['siparisler.oku', 'siparisler.rfq-degerlendir'] } as const;
// 3902: form yazımının cevabı RFQ ayrıntısıdır (formlar dahil).
const formYazVeOku = async (db: Db, k: Kullanici, id: number, tur: RfqFormTuru, g: FormYazVerisi): Promise<RfqAyrintisi> => {
  await formlar.rfqFormYaz(db, k, id, tur, g);
  return rfq.rfqAyrintisi(db, id);
};
// 4001-2 a: ön teknik kartı değerlendirmeyi ve ön teknik formunu tek kayıtta yazar; uç tek işlemdir, form reddedilirse değerlendirme de geri alınır.
const onTeknikYazVeOku = async (db: Db, k: Kullanici, id: number, g: RfqOnTeknikYazVerisi): Promise<RfqAyrintisi> => {
  const d = await rfq.rfqDegerlendirmeYaz(db, k, id, { ...g.degerlendirme, surum: g.surum });
  return formYazVeOku(db, k, id, 'on-teknik', { cevaplar: g.cevaplar, surum: d.surum });
};
const fiyatGorur = (k: Kullanici): boolean => islemVarMi(k, FIYAT_ISLEMI);
const siparisCevabi = (k: Kullanici) => async (s: Promise<SiparisAyrintisi>) => (fiyatGorur(k) ? s : siparisAyrintisiFiyatsiz(await s));
const teklifCevabi = (k: Kullanici) => async (t: Promise<TeklifAyrintisi>) => (fiyatGorur(k) ? t : teklifFiyatsiz(await t));
// 3401-1 a: maliyet toplamı, birim maliyet ve kâr oranı yalnız `finans.maliyet-oku` ile görünür (satış fiyatı görmek maliyeti açmaz, kârdan
// maliyet çıkarılabilir); dökümü `siparisler.maliyet-oku` ile görünür.
const TERMIN_ISLEMI = 'siparisler.termin-dene';
const MALIYET_ISLEMI = 'siparisler.maliyet-oku';
const FINANS_MALIYET_ISLEMI = 'finans.maliyet-oku';
const TERMIN_YETKISI_YOK = 'Plan taslağıyla sürüm yalnız termin deneme yetkisiyle verilir; termini elle girin.';
const maliyetGorusu = (k: Kullanici) => ({ toplam: islemVarMi(k, FINANS_MALIYET_ISLEMI), dokum: islemVarMi(k, MALIYET_ISLEMI) });
const taslakCevabi = (k: Kullanici) => async (l: Promise<PlanTaslagi[]>) => {
  const toplam = maliyetGorusu(k).toplam;
  return { taslaklar: (await l).map((t) => (toplam ? t : { ...t, karOrani: null, maliyetToplami: null })) };
};
// Adet tablosunda maliyet denemedeki görünüşle aynıdır: toplamı görmeyene birim ve toplam maliyet gitmez.
const adetCevabi = (k: Kullanici) => async (c: Promise<AdetDenemesiCevabi>): Promise<AdetDenemesiCevabi> => {
  const a = await c;
  if (maliyetGorusu(k).toplam) return a;
  return { ...a, satirlar: a.satirlar.map((s) => ({ ...s, maliyetToplami: null, kalemler: s.kalemler.map((m) => ({ ...m, birimMaliyet: null })) })) };
};
const atolyeCevabi = (k: Kullanici) => async (l: Promise<AtolyeTaslagi[]>) => {
  const tutarGorur = fiyatGorur(k);
  const karGorur = maliyetGorusu(k).toplam;
  return { taslaklar: (await l).map((t) => ({ ...t, karOrani: karGorur ? t.karOrani : null, tutar: tutarGorur ? t.tutar : null })) };
};

// Taslağı `siparisler.yaz` açar ve düzenler; onay, kapatma ve iptal `siparisler.onayla` ister (onaylı kayıt onaysız değişmez).
export const uclar = [
  uc({
    yontem: 'GET',
    yol: '/siparisler',
    yetki: 'siparisler.oku',
    sorgu: siparisListesiSorgusu,
    cevap: siparisListesiCevabi,
    isle: async ({ db, kullanici, sorgu }) => {
      const liste = await servis.siparisListesiKalemli(db, sorgu, kullanici);
      return fiyatGorur(kullanici) ? liste : { ...liste, satirlar: liste.satirlar.map(siparisListeSatiriFiyatsiz) };
    },
  }),
  // 4763 S2: siparişler ile henüz sipariş olmamış (eksiği olan, öneri, çift sayım şüphesi) Logo belgeleri tek listede.
  uc({
    yontem: 'GET',
    yol: '/siparisler/birlesik',
    yetki: 'siparisler.oku',
    sorgu: birlesikSiparisSorgusu,
    cevap: birlesikSiparisCevabi,
    isle: ({ db, kullanici, sorgu }) => servis.birlesikSiparisListesi(db, sorgu, fiyatGorur(kullanici), kullanici),
  }),
  // 4324 a (D1): teslim performansı (OTD, In-Full, OTIF) satırları ve dönem özeti; fiyat taşımaz.
  uc({
    yontem: 'GET',
    yol: '/siparisler/teslim-performansi',
    yetki: 'siparisler.oku',
    sorgu: teslimPerformansiSorgusu,
    cevap: teslimPerformansiCevabi,
    isle: ({ db, sorgu }) => teslimPerformansi(db, sorgu),
  }),
  // 4324 D4: "Hayır" satırın kök nedeni (4319 listesi); kod boş kaydı kaldırır.
  uc({
    yontem: 'POST',
    yol: '/siparisler/teslim-performansi/kok-neden',
    yetki: 'siparisler.yaz',
    govde: kokNedenYazGovdesi,
    cevap: kokNedenYazCevabi,
    isle: ({ db, kullanici, govde }) => kokNedenYazIsle(db, kullanici, govde),
  }),
  // Ana sayfa özeti (76 a): yalnız sayı, fiyat taşımaz; listeyi okuyan görür.
  uc({
    yontem: 'GET',
    yol: '/siparisler/ozet',
    yetki: 'siparisler.oku',
    cevap: siparisOzetiCevabi,
    isle: ({ db }) => servis.siparisOzeti(db),
  }),
  // Yönetim panosu (kart 1773): özet gibi yalnız sayı, fiyat taşımaz; listeyi okuyan görür.
  uc({
    yontem: 'GET',
    yol: '/siparisler/termin-dagilimi',
    yetki: 'siparisler.oku',
    cevap: terminDagilimiCevabi,
    isle: ({ db }) => servis.terminDagilimi(db),
  }),
  // Kart seçimi yalnız sipariş ve teklif yazanın işidir.
  uc({
    yontem: 'GET',
    yol: '/siparisler/malzeme-secenekleri',
    yetki: 'siparisler.yaz',
    sorgu: malzemeSecenekSorgusu,
    cevap: malzemeSecenekleriCevabi,
    isle: ({ db, sorgu }) => servis.malzemeSecenekleri(db, sorgu),
  }),
  // 3400-2: teklif kaleminin birim listesi; teklif yazanın işidir.
  uc({
    yontem: 'GET',
    yol: '/siparisler/birim-secenekleri',
    yetki: 'siparisler.yaz',
    cevap: birimSecenekleriCevabi,
    isle: ({ db }) => servis.birimSecenekleri(db),
  }),
  // 3996 a: sipariş birimleri. Kalem yazan seçer, ayarı yalnız yönetici (ayarlar.yaz) yazar; ayar ekranı da okur.
  uc({
    yontem: 'GET',
    yol: '/siparisler/siparis-birimleri',
    yetki: { biri: ['siparisler.oku', 'ayarlar.yaz'] },
    cevap: siparisBirimleriCevabi,
    isle: ({ db }) => birimler.siparisBirimleri(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/siparis-birimleri/ekle',
    yetki: 'ayarlar.yaz',
    govde: siparisBirimiEkleGovdesi,
    cevap: siparisBirimleriCevabi,
    isle: ({ db, kullanici, govde }) => birimler.siparisBirimiEkle(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/siparis-birimleri/:id/guncelle',
    yetki: 'ayarlar.yaz',
    parametre: idParametresi,
    govde: siparisBirimiGuncelleGovdesi,
    cevap: siparisBirimleriCevabi,
    isle: ({ db, kullanici, parametre, govde }) => birimler.siparisBirimiGuncelle(db, kullanici, parametre.id, govde),
  }),
  // 4341: ödeme çeşitleri ve yöntemleri. Teklif ve sipariş formu okur, yalnız yönetici (ayarlar.yaz) yazar; ayar ekranı da okur.
  uc({
    yontem: 'GET',
    yol: '/siparisler/odeme-secenekleri',
    yetki: { biri: ['siparisler.oku', 'ayarlar.yaz'] },
    cevap: odemeSecenekleriCevabi,
    isle: ({ db }) => odeme.odemeSecenekleri(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/odeme-secenekleri/ekle',
    yetki: 'ayarlar.yaz',
    govde: odemeSecenegiEkleGovdesi,
    cevap: odemeSecenekleriCevabi,
    isle: ({ db, kullanici, govde }) => odeme.odemeSecenegiEkle(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/odeme-secenekleri/:id/guncelle',
    yetki: 'ayarlar.yaz',
    parametre: idParametresi,
    govde: odemeSecenegiGuncelleGovdesi,
    cevap: odemeSecenekleriCevabi,
    isle: ({ db, kullanici, parametre, govde }) => odeme.odemeSecenegiGuncelle(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/siparisler/:id',
    yetki: 'siparisler.oku',
    parametre: idParametresi,
    cevap: siparisAyrintiSemasi,
    isle: ({ db, kullanici, parametre }) => siparisCevabi(kullanici)(servis.siparisAyrintisi(db, parametre.id)),
  }),
  // 5818: müşteriden dönen parça ve yerine yenisinin gönderilip gönderilmeyeceği.
  uc({
    yontem: 'GET',
    yol: '/siparisler/:id/iadeler',
    yetki: 'siparisler.oku',
    parametre: idParametresi,
    cevap: siparisIadeleriCevabi,
    isle: ({ db, kullanici, parametre }) => siparisIadeleri(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/:id/iade-karari',
    yetki: 'siparisler.yaz',
    tekrarKorumali: true,
    // Karar emir, satış satırı ve stok ayırması kilitlerini birlikte alır.
    kilitlenmedeYinele: true,
    parametre: idParametresi,
    govde: siparisIadeKarariGovdesi,
    cevap: siparisIadeleriCevabi,
    isle: ({ db, kullanici, parametre, govde }) => iadeKarariVer(db, kullanici, parametre.id, govde),
  }),
  // 3455-3: Excel'den toplu satış siparişi; yalnız yönetici (3455-S2 a). Denetle yazmaz; yükle hepsini ya da hiçbirini taslak açar.
  uc({
    yontem: 'POST',
    yol: '/siparisler/toplu-yukleme/denetle',
    yetki: 'siparisler.toplu-yukle',
    tekrarKorumali: true,
    govde: topluSiparisDenetleGovdesi,
    cevap: topluSiparisDenetleCevabi,
    isle: ({ db, govde }) => toplu.topluSiparisDenetle(db, govde.satirlar),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/toplu-yukleme',
    yetki: 'siparisler.toplu-yukle',
    tekrarKorumali: true,
    govde: topluSiparisYukleGovdesi,
    cevap: topluSiparisYukleCevabi,
    isle: ({ db, kullanici, govde }) => toplu.topluSiparisYukle(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/ekle',
    yetki: 'siparisler.yaz',
    tekrarKorumali: true,
    govde: siparisEkleGovdesi,
    cevap: siparisAyrintiSemasi,
    isle: ({ db, kullanici, govde }) => siparisCevabi(kullanici)(servis.siparisEkle(db, kullanici, govde, fiyatGorur(kullanici))),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/:id/guncelle',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    govde: siparisGuncelleGovdesi,
    cevap: siparisAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => siparisCevabi(kullanici)(servis.siparisGuncelle(db, kullanici, parametre.id, govde, fiyatGorur(kullanici))),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/:id/onayla',
    yetki: 'siparisler.onayla',
    // Yeniden onay emir ve malzeme kilitlerini birlikte alır.
    kilitlenmedeYinele: true,
    parametre: idParametresi,
    govde: onayGovdesi,
    cevap: siparisAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => siparisCevabi(kullanici)(servis.durumDegistir(db, kullanici, parametre.id, 'onayla', govde)),
  }),
  // SIP-19 (3254 a): onaylı siparişin onayı gerekçeyle geri alınır; sipariş taslağa döner, emre bağlı kalemler kilitli kalır.
  // Yeniden onayda bağlı proje bitişi ve başlamamış emir teslimi yeni termine kayar (3244 b). İşlem onayla aynıdır; yeni rol yok.
  uc({
    yontem: 'POST',
    yol: '/siparisler/:id/onay-geri-al',
    yetki: 'siparisler.onayla',
    parametre: idParametresi,
    govde: onayGeriAlGovdesi,
    cevap: siparisAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => siparisCevabi(kullanici)(servis.durumDegistir(db, kullanici, parametre.id, 'geri-al', govde)),
  }),
  // SIP-40 (3427-4 a): onaylı sipariş gerekçeyle yeni sürüm alır. Onaylı siparişi değiştirmek onayı geri almakla aynı yetkidir
  // (siparisler.onayla; yeni rol yok). Sürüm geçmişini siparişi okuyan görür; fiyat değişikliğinin değeri yalnız fiyat görene.
  uc({
    yontem: 'POST',
    yol: '/siparisler/:id/yeni-surum',
    yetki: 'siparisler.onayla',
    // 4895: adet değişikliği emir, satış satırı ve malzeme kilitlerini birlikte alır.
    kilitlenmedeYinele: true,
    parametre: idParametresi,
    govde: siparisRevizyonGovdesi,
    cevap: siparisAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => siparisCevabi(kullanici)(servis.siparisRevizeEt(db, kullanici, parametre.id, govde, fiyatGorur(kullanici))),
  }),
  uc({
    yontem: 'GET',
    yol: '/siparisler/:id/surumler',
    yetki: 'siparisler.oku',
    parametre: idParametresi,
    cevap: siparisRevizyonlariCevabi,
    isle: ({ db, kullanici, parametre }) => servis.siparisRevizyonlari(db, parametre.id, fiyatGorur(kullanici)),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/:id/kapat',
    yetki: 'siparisler.onayla',
    // Kapanış başlamamış emirleri de iptal eder: emir, malzeme ve sevk kilitlerini birlikte alır.
    kilitlenmedeYinele: true,
    parametre: idParametresi,
    govde: kapatGovdesi,
    cevap: siparisAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => siparisCevabi(kullanici)(servis.durumDegistir(db, kullanici, parametre.id, 'kapat', govde)),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/:id/iptal',
    yetki: 'siparisler.onayla',
    // İptal başlamamış emirleri de iptal eder: emir, malzeme ve sevk kilitlerini birlikte alır.
    kilitlenmedeYinele: true,
    parametre: idParametresi,
    govde: iptalGovdesi,
    cevap: siparisAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => siparisCevabi(kullanici)(servis.durumDegistir(db, kullanici, parametre.id, 'iptal', govde)),
  }),
  // 3425 a: iptal edilmiş sipariş arşive kalkar (kayıt silinmez); arşivden çıkarma aynı yetkiyle.
  uc({
    yontem: 'POST',
    yol: '/siparisler/:id/arsivle',
    yetki: 'siparisler.onayla',
    parametre: idParametresi,
    govde: siparisArsivGovdesi,
    cevap: siparisAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => siparisCevabi(kullanici)(servis.siparisArsivle(db, kullanici, parametre.id, govde, true)),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/:id/arsivden-cikar',
    yetki: 'siparisler.onayla',
    parametre: idParametresi,
    govde: siparisArsivGovdesi,
    cevap: siparisAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => siparisCevabi(kullanici)(servis.siparisArsivle(db, kullanici, parametre.id, govde, false)),
  }),
  // Satış teklifi (soru 148): bütün teklif yazmaları `siparisler.yaz`; tekliften açılan sipariş taslaktır, onayı ayrıca `siparisler.onayla` ister.
  uc({
    yontem: 'GET',
    yol: '/siparisler/teklifler',
    yetki: 'siparisler.oku',
    sorgu: teklifListesiSorgusu,
    cevap: teklifListesiCevabi,
    isle: ({ db, kullanici, sorgu }) => teklif.teklifListesi(db, sorgu, kullanici),
  }),
  // 4763 S6: teklifler ile henüz teklif olmamış (eksiği olan, çift sayım şüphesi) Logo teklifleri tek listede.
  uc({
    yontem: 'GET',
    yol: '/siparisler/teklifler/birlesik',
    yetki: 'siparisler.oku',
    sorgu: birlesikTeklifSorgusu,
    cevap: birlesikTeklifCevabi,
    isle: ({ db, kullanici, sorgu }) => teklif.birlesikTeklifListesi(db, sorgu, fiyatGorur(kullanici), kullanici),
  }),
  // 3829: satış RFQ. Okuma siparisler.oku ya da rfq-degerlendir (CAM siparişleri okumaz, RFQ'yu değerlendirir); açma, düzenleme ve
  // iptal rfq-yaz; değerlendirme, bekletme rfq-degerlendir; GO / NO-GO ve yeniden değerlendirme rfq-karar (Soru Merkezi A, 29.11);
  // GO'dan teklif hazırlama teklif açmanın işlemi siparisler.yaz.
  uc({
    yontem: 'GET',
    yol: '/siparisler/rfq',
    yetki: RFQ_OKUMA,
    sorgu: rfqListesiSorgusu,
    cevap: rfqListesiCevabi,
    isle: ({ db, sorgu }) => rfq.rfqListesi(db, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/siparisler/rfq/:id',
    yetki: RFQ_OKUMA,
    parametre: idParametresi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, parametre }) => rfq.rfqAyrintisi(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/ekle',
    yetki: 'siparisler.rfq-yaz',
    tekrarKorumali: true,
    govde: rfqEkleGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, govde }) => rfq.rfqEkle(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/guncelle',
    yetki: 'siparisler.rfq-yaz',
    parametre: idParametresi,
    govde: rfqGuncelleGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => rfq.rfqGuncelle(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/iptal',
    yetki: 'siparisler.rfq-yaz',
    parametre: idParametresi,
    govde: rfqIptalGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => rfq.rfqIptal(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/degerlendirmeye-gonder',
    yetki: 'siparisler.rfq-yaz',
    parametre: idParametresi,
    govde: rfqSurumGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => rfq.rfqDegerlendirmeyeGonder(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/degerlendirme-yaz',
    yetki: 'siparisler.rfq-degerlendir',
    parametre: idParametresi,
    govde: rfqDegerlendirmeGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => rfq.rfqDegerlendirmeYaz(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/on-teknik-yaz',
    yetki: 'siparisler.rfq-degerlendir',
    parametre: idParametresi,
    govde: rfqOnTeknikYazGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => onTeknikYazVeOku(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/degerlendirmeyi-bitir',
    yetki: 'siparisler.rfq-degerlendir',
    parametre: idParametresi,
    govde: rfqSurumGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => rfq.rfqDegerlendirmeyiBitir(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/beklet',
    yetki: 'siparisler.rfq-degerlendir',
    parametre: idParametresi,
    govde: rfqBekletGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => rfq.rfqBeklet(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/devam-et',
    yetki: 'siparisler.rfq-degerlendir',
    parametre: idParametresi,
    govde: rfqSurumGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => rfq.rfqDevamEt(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/karar',
    yetki: 'siparisler.rfq-karar',
    parametre: idParametresi,
    govde: rfqKararGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => rfq.rfqKararVer(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/yeniden-degerlendir',
    yetki: 'siparisler.rfq-karar',
    parametre: idParametresi,
    govde: rfqYenidenDegerlendirGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => rfq.rfqYenidenDegerlendir(db, kullanici, parametre.id, govde),
  }),
  // 3829 dilim 4a: GO verilmiş RFQ'dan teklif açılır. Teklif açmanın işlemi siparisler.yaz'dır (yetki matrisinde siparisler.yaz olan
  // her rol: satış, müdür, genel müdür ve yardımcısı, planlama müdürü, planlama ve proje, muhasebe ve finans); yeni yetki doğmaz.
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/teklif-hazirla',
    yetki: 'siparisler.yaz',
    tekrarKorumali: true,
    parametre: idParametresi,
    govde: rfqSurumGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => rfq.rfqTeklifHazirla(db, kullanici, parametre.id, govde),
  }),
  // 3829 dilim 4b: RFQ belgeleri Ortak Dosyalar'daki RFQ klasöründen kişinin kendi düzeyiyle okunur (Ortak Dosyalar sayfası olmayana
  // belgeler null); etiketi RFQ'yu açan yazar (rfq-yaz). Teklifin dayandığı belgeler teklifi okuyana aynı süzgeçle gider.
  uc({
    yontem: 'GET',
    yol: '/siparisler/rfq/:id/belgeler',
    yetki: RFQ_OKUMA,
    parametre: idParametresi,
    cevap: rfqBelgeleriCevabi,
    isle: ({ db, kullanici, parametre }) => belgeler.rfqBelgeleri(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'GET',
    yol: '/siparisler/rfq/:id/toplantilar',
    yetki: RFQ_OKUMA,
    parametre: idParametresi,
    cevap: rfqToplantilariCevabi,
    isle: ({ db, kullanici, parametre }) => toplantilar.rfqToplantilari(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/belge-etiketle',
    yetki: 'siparisler.rfq-yaz',
    parametre: idParametresi,
    govde: rfqBelgeEtiketGovdesi,
    cevap: rfqBelgeleriCevabi,
    isle: ({ db, kullanici, parametre, govde }) => belgeler.rfqBelgeEtiketle(db, kullanici, parametre.id, govde),
  }),
  // 3902: RFQ form şablonları (Sistem Ayarları > Formlar; yazma yalnız yönetici, madde 3 a) ve aşama başına form.
  uc({
    yontem: 'GET',
    yol: '/siparisler/rfq-form-sablonlari',
    yetki: { biri: ['siparisler.oku', 'siparisler.rfq-degerlendir', 'ayarlar.yaz'] },
    cevap: formSablonlariCevabi,
    isle: ({ db }) => formlar.rfqFormSablonlari(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq-form-sablonlari/:tur/kaydet',
    yetki: 'ayarlar.yaz',
    parametre: z.object({ tur: rfqFormTuruSemasi }),
    govde: formSablonKaydetGovdesi,
    cevap: formSablonlariCevabi,
    isle: ({ db, kullanici, parametre, govde }) => formlar.rfqFormSablonuKaydet(db, kullanici, parametre.tur, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/rfq-formu-yaz',
    yetki: 'siparisler.rfq-yaz',
    parametre: idParametresi,
    govde: formYazGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => formYazVeOku(db, kullanici, parametre.id, 'rfq', govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/on-teknik-formu-yaz',
    yetki: 'siparisler.rfq-degerlendir',
    parametre: idParametresi,
    govde: formYazGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => formYazVeOku(db, kullanici, parametre.id, 'on-teknik', govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/rfq/:id/go-no-go-formu-yaz',
    yetki: 'siparisler.rfq-karar',
    parametre: idParametresi,
    govde: formYazGovdesi,
    cevap: rfqAyrintiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => formYazVeOku(db, kullanici, parametre.id, 'go-no-go', govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/siparisler/teklifler/:id/belgeler',
    yetki: 'siparisler.oku',
    parametre: idParametresi,
    cevap: teklifBelgeleriCevabi,
    isle: ({ db, kullanici, parametre }) => belgeler.teklifBelgeleri(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'GET',
    yol: '/siparisler/teklifler/:id',
    yetki: 'siparisler.oku',
    parametre: idParametresi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, parametre }) => teklifCevabi(kullanici)(teklif.teklifAyrintisi(db, parametre.id)),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/ekle',
    yetki: 'siparisler.yaz',
    tekrarKorumali: true,
    govde: teklifEkleGovdesi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, govde }) => teklifCevabi(kullanici)(teklif.teklifEkle(db, kullanici, govde)),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/guncelle',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    govde: teklifGuncelleGovdesi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => teklifCevabi(kullanici)(teklif.teklifGuncelle(db, kullanici, parametre.id, govde)),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/surum-ver',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    govde: teklifSurumuGovdesi,
    cevap: teklifAyrintiCevabi,
    // 201 a: teklif sürümü fiyattır; yalnız fiyatı gören verir. Satış taslağı (49) termin deneme yetkisi ister.
    isle: ({ db, kullanici, parametre, govde }) => {
      if (!fiyatGorur(kullanici)) throw yetkiYok(FIYAT_YETKISI_YOK);
      if (govde.planTaslagi !== null && !islemVarMi(kullanici, TERMIN_ISLEMI)) throw yetkiYok(TERMIN_YETKISI_YOK);
      return teklifCevabi(kullanici)(teklif.surumVer(db, kullanici, parametre.id, govde));
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/duzenle',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    tekrarKorumali: true,
    govde: teklifDuzenleGovdesi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => {
      if (!fiyatGorur(kullanici)) throw yetkiYok(FIYAT_YETKISI_YOK);
      return teklifCevabi(kullanici)(teklif.teklifDuzenle(db, kullanici, parametre.id, govde));
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/revizyon-iste',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    govde: teklifNotGovdesi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => teklifCevabi(kullanici)(teklif.notluGecis(db, kullanici, parametre.id, 'revizyon', govde)),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/reddet',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    govde: teklifNotGovdesi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => teklifCevabi(kullanici)(teklif.notluGecis(db, kullanici, parametre.id, 'red', govde)),
  }),
  // 3419 a: fiyatı verilmemiş teklif kalıcı silinir (açan ya da siparisler.onayla, servis denetler); fiyatlı teklif arşivlenir, geri alınır.
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/sil',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    govde: teklifSilGovdesi,
    cevap: teklifSilmeCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => teklif.teklifSil(db, kullanici, parametre.id, govde.surum, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/arsivle',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    govde: teklifArsivGovdesi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => teklifCevabi(kullanici)(teklif.teklifArsivle(db, kullanici, parametre.id, govde)),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/arsivden-cikar',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    govde: teklifSilGovdesi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => teklifCevabi(kullanici)(teklif.teklifArsivdenCikar(db, kullanici, parametre.id, govde)),
  }),
  // 4935: sürüm verirken hangi tutarın onaya gideceği yazılır; tutar sınırı fiyat bilgisidir.
  uc({
    yontem: 'GET',
    yol: '/siparisler/teklif-onay-siniri',
    yetki: 'siparisler.fiyat-oku',
    cevap: teklifOnaySiniriCevabi,
    isle: ({ db }) => teklif.teklifOnaySiniri(db),
  }),
  // 291 a: iskontosu, fiyat indirimi ya da tutarı yüzünden bekleyen sürümü yalnız müdür onaylar; yazma işlemi tek başına yetmez.
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/iskonto-onayla',
    yetki: 'siparisler.iskonto-onayla',
    parametre: idParametresi,
    govde: iskontoOnayGovdesi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => teklifCevabi(kullanici)(teklif.iskontoOnayla(db, kullanici, parametre.id, govde)),
  }),
  // 63 b: istenen termini başka siparişi geciktiren satış taslağını onaylar; 237 ve 871: plan.yaz değil, kendi işlemi.
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/termin-onayla',
    yetki: 'siparisler.termin-onayla',
    parametre: idParametresi,
    govde: terminOnayGovdesi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => teklifCevabi(kullanici)(teklif.terminOnayla(db, kullanici, parametre.id, govde)),
  }),
  // 44: teklif planın arkasına denenir; termin herkese, maliyet yetkiye göre.
  uc({
    yontem: 'GET',
    yol: '/siparisler/teklifler/:id/termin-denemesi',
    yetki: TERMIN_ISLEMI,
    parametre: idParametresi,
    sorgu: terminDenemesiSorgusu,
    cevap: terminDenemesiCevabi,
    isle: async ({ db, kullanici, parametre, sorgu }) => denemeSuzgeci(await deneme.terminDenemesi(db, kullanici, parametre.id, sorgu), maliyetGorusu(kullanici)),
  }),
  uc({
    yontem: 'GET',
    yol: '/siparisler/teklifler/:id/adet-denemesi',
    yetki: TERMIN_ISLEMI,
    parametre: idParametresi,
    sorgu: adetDenemesiSorgusu,
    cevap: adetDenemesiCevabi,
    isle: ({ db, kullanici, parametre, sorgu }) => adetCevabi(kullanici)(deneme.adetDenemesi(db, kullanici, parametre.id, sorgu)),
  }),
  uc({
    yontem: 'GET',
    yol: '/siparisler/satis-taslaklari',
    yetki: 'siparisler.oku',
    cevap: atolyeTaslaklariCevabi,
    isle: ({ db, kullanici }) => atolyeCevabi(kullanici)(deneme.atolyeTaslaklari(db)),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/deneme-taslagi',
    yetki: TERMIN_ISLEMI,
    tekrarKorumali: true,
    parametre: idParametresi,
    govde: denemeTaslagiGovdesi,
    cevap: planTaslaklariCevabi,
    isle: ({ db, kullanici, parametre, govde }) => taslakCevabi(kullanici)(deneme.denemeTaslagiAc(db, kullanici, parametre.id, govde)),
  }),
  uc({
    yontem: 'GET',
    yol: '/siparisler/teklifler/:id/plan-taslaklari',
    yetki: 'siparisler.oku',
    parametre: idParametresi,
    cevap: planTaslaklariCevabi,
    isle: ({ db, kullanici, parametre }) => taslakCevabi(kullanici)(deneme.planTaslaklari(db, parametre.id)),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/kabul',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    govde: teklifKabulGovdesi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => teklifCevabi(kullanici)(teklif.kabulEt(db, kullanici, parametre.id, govde)),
  }),
  // 4576 a: kabulü kaydeden yetki (siparisler.yaz) gerekçeyle geri alır; yeni rol yok.
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/kabul-geri-al',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    govde: teklifNotGovdesi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => teklifCevabi(kullanici)(teklif.kabulGeriAl(db, kullanici, parametre.id, govde)),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/satirlar/:satirId/kart-bagla',
    yetki: 'siparisler.yaz',
    parametre: teklifSatirParametresi,
    govde: kartBaglaGovdesi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => teklifCevabi(kullanici)(teklif.kartBagla(db, kullanici, parametre.id, parametre.satirId, govde)),
  }),
  // 4612 a: teklifin müşteri projesi. Seçenekler müşterinin açık müşteri projeleridir; değiştirme ve ad yazma teklif yazarınındır (projeler.yaz istemez).
  uc({
    yontem: 'GET',
    yol: '/siparisler/teklifler/proje-secenekleri',
    yetki: 'siparisler.oku',
    sorgu: teklifProjeSecenekleriSorgusu,
    cevap: teklifProjeSecenekleriCevabi,
    isle: ({ db, sorgu }) => teklif.teklifProjeSecenekleri(db, sorgu.firmaId),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/proje',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    govde: teklifProjeGovdesi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => teklifCevabi(kullanici)(teklif.teklifProjesiniDegistir(db, kullanici, parametre.id, govde)),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/siparise-donustur',
    yetki: 'siparisler.yaz',
    tekrarKorumali: true,
    parametre: idParametresi,
    govde: siparisDonusumGovdesi,
    cevap: siparisDonusumCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      const sonuc = await teklif.siparisDonustur(db, kullanici, parametre.id, govde);
      return fiyatGorur(kullanici) ? sonuc : { ...sonuc, teklif: teklifFiyatsiz(sonuc.teklif) };
    },
  }),
  // 3637: kabul edilen teklif sürümünü siparişe uygular. Onaylı siparişi değiştirmek siparisler.onayla yetkisidir (siparisler/:id/yeni-surum ile
  // aynı); sürüm fiyattır, yalnız fiyatı gören uygular.
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/siparise-uygula',
    yetki: 'siparisler.onayla',
    tekrarKorumali: true,
    parametre: idParametresi,
    govde: teklifSiparisUygulaGovdesi,
    cevap: siparisDonusumCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      if (!fiyatGorur(kullanici)) throw yetkiYok(FIYAT_YETKISI_YOK);
      return teklif.siparisUygula(db, kullanici, parametre.id, govde);
    },
  }),
  // 3245 d: teklif formu şablonları. Basan (fiyat gören) ve düzenleyen (Sistem Ayarları) okur; yalnız ayar yetkisi yazar.
  uc({
    yontem: 'GET',
    yol: '/siparisler/teklif-formu',
    yetki: { biri: ['siparisler.fiyat-oku', 'ayarlar.yaz'] },
    cevap: teklifFormuCevabi,
    isle: ({ db }) => form.teklifFormu(db),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklif-formu/sablonlar/:id/kaydet',
    yetki: 'ayarlar.yaz',
    parametre: idParametresi,
    govde: teklifFormuSablonKaydetGovdesi,
    cevap: teklifFormuCevabi,
    isle: ({ db, kullanici, parametre, govde }) => form.sablonKaydet(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklif-formu/sablonlar/:id/kopyala',
    yetki: 'ayarlar.yaz',
    parametre: idParametresi,
    govde: teklifFormuSablonKopyalaGovdesi,
    cevap: teklifFormuCevabi,
    isle: ({ db, kullanici, parametre, govde }) => form.sablonKopyala(db, kullanici, parametre.id, govde.ad),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklif-formu/sablonlar/:id/varsayilan-yap',
    yetki: 'ayarlar.yaz',
    parametre: idParametresi,
    govde: teklifFormuVarsayilanGovdesi,
    cevap: teklifFormuCevabi,
    isle: ({ db, kullanici, parametre, govde }) => form.varsayilanYap(db, kullanici, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklif-formu/kurum/kaydet',
    yetki: 'ayarlar.yaz',
    govde: teklifFormuKurumKaydetGovdesi,
    cevap: teklifFormuCevabi,
    isle: ({ db, kullanici, govde }) => form.kurumKaydet(db, kullanici, govde.kurum, govde.surum),
  }),
  // 4516 a (M2): sipariş formu şablonları; teklif formuyla aynı antet, ayrı şablon listesi. Şablon komutları yukarıdaki uçlardır.
  uc({
    yontem: 'GET',
    yol: '/siparisler/siparis-formu',
    yetki: { biri: ['siparisler.fiyat-oku', 'ayarlar.yaz'] },
    cevap: teklifFormuCevabi,
    isle: ({ db }) => form.teklifFormu(db, 'siparis'),
  }),
  // Siparişe özel form metni; fiyat taşımaz, siparişi gören okur, yazan kaydeder (iptalde 422). metin null: şablona döner.
  uc({
    yontem: 'GET',
    yol: '/siparisler/:id/form-metni',
    yetki: 'siparisler.oku',
    parametre: idParametresi,
    cevap: siparisFormuMetniCevabi,
    isle: ({ db, parametre }) => form.siparisFormMetni(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/:id/form-metni-kaydet',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    govde: teklifFormuMetniGovdesi,
    cevap: siparisFormuMetniCevabi,
    isle: ({ db, kullanici, parametre, govde }) => form.siparisFormMetniKaydet(db, kullanici, parametre.id, govde),
  }),
  // 3328: teklife özel form metni; teklifi yazan kaydeder (fiyat değişmez; kabul, red ve siparişte 422). metin null: şablona döner.
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/form-metni-kaydet',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    govde: teklifFormuMetniGovdesi,
    cevap: teklifAyrintiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => teklifCevabi(kullanici)(teklif.formMetniKaydet(db, kullanici, parametre.id, govde)),
  }),
  // Formun müşteri kutusu ve toplamları; form fiyat taşıdığından yalnız fiyat gören basar.
  uc({
    yontem: 'GET',
    yol: '/siparisler/teklifler/:id/form',
    yetki: 'siparisler.fiyat-oku',
    parametre: idParametresi,
    sorgu: teklifFormuSorgusu,
    cevap: teklifFormuVerisiCevabi,
    isle: ({ db, parametre, sorgu }) => form.teklifFormuVerisi(db, parametre.id, sorgu),
  }),
  // 4516 a: teklif e-postası. PDF fiyatlıdır: yalnız satış fiyatını gören hazırlar. Taslak (.eml) okuma gibidir, kayıt değiştirmez
  // (yüklenen dosyanın geçici bağı dışında).
  uc({
    yontem: 'GET',
    yol: '/siparisler/teklifler/:id/eposta',
    yetki: 'siparisler.fiyat-oku',
    parametre: idParametresi,
    sorgu: teklifEpostasiSorgusu,
    cevap: teklifEpostasiHazirligiCevabi,
    isle: ({ db, kullanici, parametre, sorgu }) => teklifEpostasi.teklifEpostasiHazirlik(db, kullanici, parametre.id, sorgu.surumNo),
  }),
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/eposta/taslak',
    yetki: 'siparisler.fiyat-oku',
    parametre: idParametresi,
    govde: teklifEpostasiGovdesi,
    cevap: teklifEpostasiTaslagiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => teklifEpostasi.teklifEpostasiTaslagi(db, kullanici, parametre.id, govde),
  }),
  // 4516 a (D2): gönderen satışta yazan kişidir ve fiyatı görür (formu o çizdi); kendi e-posta hesabıyla kuyruğa girer.
  uc({
    yontem: 'POST',
    yol: '/siparisler/teklifler/:id/eposta/gonder',
    yetki: 'siparisler.yaz',
    parametre: idParametresi,
    govde: teklifEpostasiGovdesi,
    cevap: teklifEpostasiGecmisiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => teklifEpostasi.teklifEpostasiGonder(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/siparisler/teklifler/:id/eposta/gecmis',
    yetki: 'siparisler.fiyat-oku',
    parametre: idParametresi,
    cevap: teklifEpostasiGecmisiCevabi,
    isle: ({ db, parametre }) => teklifEpostasi.teklifEpostasiGecmisi(db, parametre.id),
  }),
];
