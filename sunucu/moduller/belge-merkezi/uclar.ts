import { ikiliCevap, uc } from '#cekirdek/uc.ts';
import { ikinciMenuSayacSemasi } from '#paylasilan/ikinci-menu.ts';
import {
  bagGovdesi, belgeAyrintisi, belgeGuncelleGovdesi, belgeSilmeCevabi, belgeListesiCevabi, belgeOlusturGovdesi, idParametresi, kucukResimKareParametresi,
  kucukResimlerCevabi, kucukResimSorgusu, bagEkleGovdesi, malzemeBelgeEkleGovdesi, malzemeBelgeleriCevabi, malzemeBelgeParametresi, malzemeBelgeSurumGovdesi,
  malzemeParametresi, malzemeRevizyonEkleGovdesi, malzemeRevizyonParametresi, oneriBaglaGovdesi, yayinlaGovdesi, malzemeSecimiCevabi, malzemeSecimiSorgusu, onizlemeGovdesi,
  onizlemeKareParametresi, revizyonEkleGovdesi, revizyonParametresi, surumGovdesi, turevBagGovdesi, yayinEtkisiCevabi,
} from '#paylasilan/sozlesme/belge-merkezi.ts';
import { belgelerSorgusu, grupSayilariCevabi, grupSayilariSorgusu, suzgecDegerleriCevabi, suzgecDegerleriSorgusu } from '#paylasilan/sozlesme/belge-listesi.ts';
import { ayniDosyaCevabi, ayniDosyaSorgusu } from '#paylasilan/sozlesme/dosya.ts';
import { AYNI_DOSYA_YETKISI, ayniDosyaYerleri } from './ayni-dosya.ts';
import { disKaynakUclari } from './dis-kaynak/uclar.ts';
import { katmanUclari } from './katman/uclar.ts';
import { grupSayilari, suzgecDegerleri } from './liste/servis.ts';
import * as servis from './servis.ts';
import { yonetimUclari } from './yonetim/uclar.ts';

// Sayfası olan rol okur; `belge-merkezi.oku` sayfasız okuma için ayrı verilebilir (başka ekranda belge gösteren rol).
const OKUMA = { biri: ['sayfa.cizimler', 'belge-merkezi.oku'] } as const;
const OKUYAN_ISLEMLER: readonly string[] = OKUMA.biri;
// Malzeme kartından yazma (688 a): merkezde yazan ya da malzeme kartını yazan rol; kapsam yalnız o kartın belgeleridir.
const MALZEME_YAZMA = { biri: ['belge-merkezi.yaz', 'malzemeler.yaz'] } as const;
const MALZEME_OKUMA = { biri: ['sayfa.cizimler', 'belge-merkezi.oku', 'malzemeler.yaz'] } as const;

export const uclar = [
  uc({
    // 3468-1: yüklemeden önce aynı içerikli dosyanın yerleri (çizimler ve Ortak Dosyalar); yalnız kişinin gördüğü yerler.
    yontem: 'GET',
    yol: '/cizimler/ayni-dosya',
    yetki: { biri: AYNI_DOSYA_YETKISI },
    sorgu: ayniDosyaSorgusu, cevap: ayniDosyaCevabi,
    isle: async ({ db, kullanici, sorgu }) => ({ yerler: await ayniDosyaYerleri(db, kullanici, sorgu.ozet) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/cizimler/menu-sayaclari',
    yetki: 'oturum', sahiplik: 'yok',
    cevap: ikinciMenuSayacSemasi,
    // Okuyamayan kişiye sayı verilmez: kabuk eksik anahtarda sayı göstermez.
    isle: async ({ db, kullanici }) => (kullanici.islemler.some((i) => OKUYAN_ISLEMLER.includes(i)) ? servis.menuSayaclari(db) : {}),
  }),
  uc({
    yontem: 'GET',
    yol: '/cizimler',
    yetki: OKUMA,
    sorgu: belgelerSorgusu,
    cevap: belgeListesiCevabi,
    isle: ({ db, sorgu }) => servis.belgeListesi(db, sorgu),
  }),
  uc({
    // 5361: tek listenin süzgeç çiplerindeki sayılar.
    yontem: 'GET',
    yol: '/cizimler/grup-sayilari',
    yetki: OKUMA,
    sorgu: grupSayilariSorgusu,
    cevap: grupSayilariCevabi,
    isle: ({ db, sorgu }) => grupSayilari(db, sorgu),
  }),
  uc({
    // 5361: sütun süzgecinin değer listesi; menü açılınca istenir.
    yontem: 'GET',
    yol: '/cizimler/suzgec-degerleri',
    yetki: OKUMA,
    sorgu: suzgecDegerleriSorgusu,
    cevap: suzgecDegerleriCevabi,
    isle: ({ db, sorgu }) => suzgecDegerleri(db, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/cizimler/malzeme-secimi',
    // Bağ kuran rol malzeme sayfasını görmeyebilir: seçici yalnız bağ kurma işlemiyle açılır.
    yetki: 'belge-merkezi.yaz',
    sorgu: malzemeSecimiSorgusu,
    cevap: malzemeSecimiCevabi,
    isle: async ({ db, sorgu }) => ({ malzemeler: await servis.malzemeSecimi(db, sorgu.ara) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/cizimler/:id',
    yetki: OKUMA,
    parametre: idParametresi,
    cevap: belgeAyrintisi,
    isle: ({ db, parametre }) => servis.belgeAyrintisi(db, parametre.id),
  }),
  uc({
    yontem: 'GET',
    yol: '/cizimler/:id/revizyonlar/:revizyonId/dosya',
    yetki: OKUMA,
    parametre: revizyonParametresi,
    cevap: ikiliCevap,
    isle: ({ db, kullanici, parametre }) => servis.revizyonDosyasiIndir(db, kullanici, parametre.id, parametre.revizyonId),
  }),
  uc({
    yontem: 'GET',
    yol: '/cizimler/:id/revizyonlar/:revizyonId/onizleme/:kare',
    yetki: OKUMA,
    parametre: onizlemeKareParametresi,
    cevap: ikiliCevap,
    isle: ({ db, parametre }) => servis.onizlemeKaresi(db, parametre.id, parametre.revizyonId, parametre.kare),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler',
    yetki: 'belge-merkezi.yaz',
    // Belge açar: cevabı yitirilip yeniden gönderilen istek ikinci belge açmamalı.
    tekrarKorumali: true,
    govde: belgeOlusturGovdesi,
    cevap: belgeAyrintisi,
    isle: ({ db, kullanici, govde, denetimEki }) => servis.belgeOlustur(db, kullanici, govde, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/guncelle',
    yetki: 'belge-merkezi.yaz',
    parametre: idParametresi,
    govde: belgeGuncelleGovdesi,
    cevap: belgeAyrintisi,
    isle: ({ db, parametre, govde }) => servis.belgeGuncelle(db, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/arsivle',
    yetki: 'belge-merkezi.yaz',
    parametre: idParametresi,
    govde: surumGovdesi,
    cevap: belgeAyrintisi,
    isle: ({ db, parametre, govde }) => servis.belgeArsivi(db, parametre.id, govde.surum, false),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/arsivden-cikar',
    yetki: 'belge-merkezi.yaz',
    parametre: idParametresi,
    govde: surumGovdesi,
    cevap: belgeAyrintisi,
    isle: ({ db, parametre, govde }) => servis.belgeArsivi(db, parametre.id, govde.surum, true),
  }),
  // 3324 a: yalnız hiç yayına girmemiş belge; yetki arşivlemeyle aynı.
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/sil',
    yetki: 'belge-merkezi.yaz',
    parametre: idParametresi,
    govde: surumGovdesi,
    cevap: belgeSilmeCevabi,
    isle: ({ db, parametre, govde, denetimEki }) => servis.belgeSil(db, parametre.id, govde.surum, denetimEki),
  }),
  // 3468-2: türev bağı; yetki belge düzenlemeyle aynı (yeni yetki işlemi yok, 3468 a).
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/turev-bagla',
    yetki: 'belge-merkezi.yaz',
    parametre: idParametresi,
    govde: turevBagGovdesi,
    cevap: belgeAyrintisi,
    isle: ({ db, parametre, govde }) => servis.turevBagla(db, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/turev-bagini-kaldir',
    yetki: 'belge-merkezi.yaz',
    parametre: idParametresi,
    govde: surumGovdesi,
    cevap: belgeAyrintisi,
    isle: ({ db, parametre, govde }) => servis.turevBaginiKaldir(db, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/revizyon-ekle',
    yetki: 'belge-merkezi.yaz',
    parametre: idParametresi,
    govde: revizyonEkleGovdesi,
    cevap: belgeAyrintisi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.revizyonEkle(db, kullanici, parametre.id, govde, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/revizyonlar/:revizyonId/yayinla',
    yetki: 'belge-merkezi.yayinla',
    parametre: revizyonParametresi,
    govde: yayinlaGovdesi,
    cevap: belgeAyrintisi,
    isle: ({ db, kullanici, parametre, govde }) => servis.revizyonYayinla(db, kullanici, parametre.id, parametre.revizyonId, govde.surum, govde.emirsizOnay),
  }),
  // 4951: yayın penceresinin okuması; yalnız yayınlayabilen görür, emir numarası ve revizyonundan fazlasını taşımaz.
  uc({
    yontem: 'GET',
    yol: '/cizimler/:id/revizyonlar/:revizyonId/yayin-etkisi',
    yetki: 'belge-merkezi.yayinla',
    parametre: revizyonParametresi,
    cevap: yayinEtkisiCevabi,
    isle: ({ db, parametre }) => servis.yayinEtkisiGetir(db, parametre.id, parametre.revizyonId),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/revizyonlar/:revizyonId/onizleme',
    yetki: 'belge-merkezi.yayinla',
    parametre: revizyonParametresi,
    govde: onizlemeGovdesi,
    cevap: belgeAyrintisi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.onizlemeYaz(db, kullanici, parametre.id, parametre.revizyonId, govde, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/revizyonlar/:revizyonId/sil',
    yetki: 'belge-merkezi.yaz',
    parametre: revizyonParametresi,
    govde: surumGovdesi,
    cevap: belgeAyrintisi,
    isle: ({ db, parametre, govde, denetimEki }) => servis.revizyonSil(db, parametre.id, parametre.revizyonId, govde.surum, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/bag-ekle',
    yetki: 'belge-merkezi.yaz',
    parametre: idParametresi,
    govde: bagEkleGovdesi,
    cevap: belgeAyrintisi,
    isle: ({ db, kullanici, parametre, govde }) => servis.bagEkle(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/bag-kaldir',
    yetki: 'belge-merkezi.yaz',
    parametre: idParametresi,
    govde: bagGovdesi,
    cevap: belgeAyrintisi,
    isle: ({ db, parametre, govde }) => servis.bagKaldir(db, parametre.id, govde),
  }),
  // Küçük resim (688 a): oturum açmış herkes, yalnız bir kayda bağlı ve yayına girmiş revizyonun karesini okur.
  uc({
    yontem: 'GET',
    yol: '/cizimler/kucuk-resimler',
    yetki: 'oturum', sahiplik: 'yok',
    sorgu: kucukResimSorgusu,
    cevap: kucukResimlerCevabi,
    isle: async ({ db, sorgu }) => ({ resimler: [...(await servis.kayitlarinKucukResimleri(db, sorgu.hedefModul, sorgu.idler)).values()] }),
  }),
  uc({
    yontem: 'GET',
    yol: '/cizimler/kucuk-resim/:revizyonId/:kare',
    yetki: 'oturum', sahiplik: 'yok',
    parametre: kucukResimKareParametresi,
    cevap: ikiliCevap,
    isle: ({ db, parametre }) => servis.kucukResimKaresi(db, parametre.revizyonId, parametre.kare),
  }),
  uc({
    yontem: 'GET',
    yol: '/cizimler/malzemeler/:no/belgeler',
    yetki: MALZEME_OKUMA,
    parametre: malzemeParametresi,
    cevap: malzemeBelgeleriCevabi,
    isle: ({ db, parametre }) => servis.malzemeBelgeleri(db, parametre.no),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/malzemeler/:no/belge-ekle',
    yetki: MALZEME_YAZMA,
    tekrarKorumali: true,
    parametre: malzemeParametresi,
    govde: malzemeBelgeEkleGovdesi,
    cevap: malzemeBelgeleriCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.malzemeBelgeEkle(db, kullanici, parametre.no, govde, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/malzemeler/:no/belgeler/:id/revizyon-ekle',
    yetki: MALZEME_YAZMA,
    tekrarKorumali: true,
    parametre: malzemeBelgeParametresi,
    govde: malzemeRevizyonEkleGovdesi,
    cevap: malzemeBelgeleriCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.malzemeRevizyonEkle(db, kullanici, parametre.no, parametre.id, govde, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/malzemeler/:no/belgeler/:id/kapak',
    yetki: MALZEME_YAZMA,
    parametre: malzemeBelgeParametresi,
    govde: malzemeBelgeSurumGovdesi,
    cevap: malzemeBelgeleriCevabi,
    isle: ({ db, parametre, govde }) => servis.malzemeKapagi(db, parametre.no, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/malzemeler/:no/belgeler/:id/bagla',
    yetki: MALZEME_YAZMA,
    parametre: malzemeBelgeParametresi,
    govde: oneriBaglaGovdesi,
    cevap: malzemeBelgeleriCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.malzemeyeOneriBagla(db, kullanici, parametre.no, parametre.id, govde.surum, govde.emirsizOnay),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/malzemeler/:no/belgeler/:id/revizyonlar/:revizyonId/onizleme',
    yetki: { biri: ['belge-merkezi.yayinla', 'malzemeler.yaz'] },
    parametre: malzemeRevizyonParametresi,
    govde: onizlemeGovdesi,
    cevap: malzemeBelgeleriCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) =>
      servis.malzemeOnizlemesiYaz(db, kullanici, parametre.no, parametre.id, parametre.revizyonId, govde, denetimEki),
  }),
  // 4184: kök revizyonun katmanları.
  ...katmanUclari,
  ...yonetimUclari,
  ...disKaynakUclari,
];
