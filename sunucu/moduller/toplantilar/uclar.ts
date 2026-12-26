import { uc } from '#cekirdek/uc.ts';
import {
  cakismaCevabi, cakismaSorgusu, aksiyonDurumGovdesi, aksiyonEkleGovdesi, aksiyonGorevGovdesi, aksiyonParametresi, girdilerCevabi, kararEkleGovdesi, katilimGovdesi, konuAramaCevabi,
  konuAramaSorgusu, gundemParametresi, notDegistirGovdesi, rfqMaddeleriCevabi, rfqMaddeSorgusu, rfqMaddeYazGovdesi, notEkleGovdesi, notParametresi, notSilGovdesi, toplantiAcGovdesi, toplantiDegistirGovdesi, toplantiIptalGovdesi, toplantiListeSorgusu, toplantiListesiCevabi, toplantiParametresi,
  toplantiSemasi, toplantiYapildiGovdesi, cizimEkleGovdesi, cizimParametresi, cizimSeciciCevabi, cizimSeciciSorgusu, toplantiCizimleriCevabi,
  isaretParametresi, isaretEkleGovdesi, isaretDegistirGovdesi, isaretSilGovdesi, toplantiIsaretleriCevabi, cizimKopyasiGovdesi, cizimKopyasiCevabi,
} from '#paylasilan/sozlesme/toplantilar.ts';
import { cizimBagla, cizimKaldir, cizimSecicisi, toplantiCizimleri } from './cizim-servis.ts';
import { isaretiDegistir, isaretiSil, isaretKoy, toplantiIsaretleri } from './isaret-servis.ts';
import { cizimKopyasiYaz } from './kopya-servis.ts';
import { CIZIM_GOREN_ISLEMLER, GIRDI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/toplanti-sabitleri.ts';
import {
  aksiyonDurumuYaz, aksiyonuGorevYap, aksiyonYaz, gundemRfqYaz, kararYaz, rfqGundemMaddeleri, katilimYaz, konuAra, notDegistir, notuSil, notYaz, toplantiAc, toplantiAyrintisi,
  toplantiCakismalari, toplantiDegistir, toplantiGirdileri, toplantiIptalEt, toplantiListesi, toplantiYapildiIsaretle,
} from './servis.ts';

// Okuma (3448-2 a): her oturum kendi toplantısını (düzenlediği ya da katıldığı) görür; `toplantilar.oku` hepsini. Süzme serviste.
// Yazma `toplantilar.yaz`: açma, değiştirme, iptal, yapıldı (tutanağı kapat), not, katılım, karar, aksiyon ve göreve çevirme.
// RFQ alanını toplantıdan yazma ayrıca maddenin RFQ işlemini ister (serviste).
export const uclar = [
  uc({
    yontem: 'GET', yol: '/toplantilar', yetki: 'oturum', sahiplik: 'kendi', sorgu: toplantiListeSorgusu, cevap: toplantiListesiCevabi,
    isle: ({ db, kullanici, sorgu }) => toplantiListesi(db, kullanici, sorgu.kapsam),
  }),
  uc({
    yontem: 'GET', yol: '/toplantilar/konu-ara', yetki: 'toplantilar.yaz', sorgu: konuAramaSorgusu, cevap: konuAramaCevabi,
    isle: ({ db, kullanici, sorgu }) => konuAra(db, kullanici, sorgu.tur, sorgu.q, sorgu.id),
  }),
  uc({
    yontem: 'GET', yol: '/toplantilar/rfq-maddeleri', yetki: 'toplantilar.yaz', sorgu: rfqMaddeSorgusu, cevap: rfqMaddeleriCevabi,
    isle: ({ db, kullanici, sorgu }) => rfqGundemMaddeleri(db, kullanici, sorgu.rfq, sorgu.madde),
  }),
  // TOP-30: uyarıdır, kaydetmeyi durdurmaz.
  uc({
    yontem: 'GET', yol: '/toplantilar/cakismalar', yetki: 'toplantilar.yaz', sorgu: cakismaSorgusu, cevap: cakismaCevabi,
    isle: ({ db, kullanici, sorgu }) => toplantiCakismalari(db, kullanici, sorgu),
  }),
  uc({
    yontem: 'GET', yol: '/toplantilar/:id', yetki: 'oturum', sahiplik: 'kendi', parametre: toplantiParametresi, cevap: toplantiSemasi,
    isle: ({ db, kullanici, parametre }) => toplantiAyrintisi(db, kullanici, parametre.id),
  }),
  // 3842 a: sistemden girdiler; blok başına kaynak işlemi serviste denetlenir (TOP-14).
  uc({
    yontem: 'GET', yol: '/toplantilar/:id/girdiler', yetki: { biri: GIRDI_OKUMA_ISLEMLERI }, parametre: toplantiParametresi, cevap: girdilerCevabi,
    isle: ({ db, kullanici, parametre }) => toplantiGirdileri(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar', yetki: 'toplantilar.yaz', tekrarKorumali: true, govde: toplantiAcGovdesi, cevap: toplantiSemasi,
    isle: ({ db, kullanici, govde }) => toplantiAc(db, kullanici, govde),
  }),
  uc({
    yontem: 'PUT', yol: '/toplantilar/:id', yetki: 'toplantilar.yaz', parametre: toplantiParametresi, govde: toplantiDegistirGovdesi, cevap: toplantiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => toplantiDegistir(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/iptal', yetki: 'toplantilar.yaz', parametre: toplantiParametresi, govde: toplantiIptalGovdesi, cevap: toplantiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => toplantiIptalEt(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/yapildi', yetki: 'toplantilar.yaz', parametre: toplantiParametresi, govde: toplantiYapildiGovdesi, cevap: toplantiSemasi,
    isle: ({ db, kullanici, parametre, govde }) => toplantiYapildiIsaretle(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/kararlar', yetki: 'toplantilar.yaz', tekrarKorumali: true, parametre: toplantiParametresi, govde: kararEkleGovdesi,
    cevap: toplantiSemasi, isle: ({ db, kullanici, parametre, govde }) => kararYaz(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/notlar', yetki: 'toplantilar.yaz', tekrarKorumali: true, parametre: toplantiParametresi, govde: notEkleGovdesi,
    cevap: toplantiSemasi, isle: ({ db, kullanici, parametre, govde }) => notYaz(db, kullanici, parametre.id, govde),
  }),
  // 4057 a: gündem maddesinin bağlı RFQ alanı; maddenin RFQ yazma işlemi serviste denetlenir (TOP-21).
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/gundem/:sira/rfq-yaz', yetki: 'toplantilar.yaz', parametre: gundemParametresi, govde: rfqMaddeYazGovdesi,
    cevap: toplantiSemasi, isle: ({ db, kullanici, parametre, govde }) => gundemRfqYaz(db, kullanici, parametre.id, parametre.sira, govde),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/notlar/:notId/degistir', yetki: 'toplantilar.yaz', parametre: notParametresi, govde: notDegistirGovdesi,
    cevap: toplantiSemasi, isle: ({ db, kullanici, parametre, govde }) => notDegistir(db, kullanici, parametre.id, parametre.notId, govde),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/notlar/:notId/sil', yetki: 'toplantilar.yaz', parametre: notParametresi, govde: notSilGovdesi,
    cevap: toplantiSemasi, isle: ({ db, kullanici, parametre, govde }) => notuSil(db, kullanici, parametre.id, parametre.notId, govde),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/katilim', yetki: 'toplantilar.yaz', parametre: toplantiParametresi, govde: katilimGovdesi,
    cevap: toplantiSemasi, isle: ({ db, kullanici, parametre, govde }) => katilimYaz(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/aksiyonlar', yetki: 'toplantilar.yaz', tekrarKorumali: true, parametre: toplantiParametresi, govde: aksiyonEkleGovdesi,
    cevap: toplantiSemasi, isle: ({ db, kullanici, parametre, govde }) => aksiyonYaz(db, kullanici, parametre.id, govde),
  }),
  // TOP-33: sorumlu kendi aksiyonunu işlemsiz bitirir; öteki her durum toplantilar.yaz ister (serviste).
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/aksiyonlar/:aksiyonId/durum', yetki: 'oturum', sahiplik: 'kendi', parametre: aksiyonParametresi, govde: aksiyonDurumGovdesi,
    cevap: toplantiSemasi, isle: ({ db, kullanici, parametre, govde }) => aksiyonDurumuYaz(db, kullanici, parametre.id, parametre.aksiyonId, govde),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/aksiyonlar/:aksiyonId/gorev', yetki: 'toplantilar.yaz', parametre: aksiyonParametresi, govde: aksiyonGorevGovdesi,
    cevap: toplantiSemasi, isle: ({ db, kullanici, parametre, govde }) => aksiyonuGorevYap(db, kullanici, parametre.id, parametre.aksiyonId, govde),
  }),
  // 4129-2 (TOP-22): çizim listesi ve dosya Çizim Merkezi okuma işlemini ister (serviste; yoksa "yetkisiz"); bağlama toplantilar.yaz.
  uc({
    yontem: 'GET', yol: '/toplantilar/:id/cizimler', yetki: { biri: CIZIM_GOREN_ISLEMLER }, parametre: toplantiParametresi, cevap: toplantiCizimleriCevabi,
    isle: ({ db, kullanici, parametre }) => toplantiCizimleri(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'GET', yol: '/toplantilar/:id/cizim-secici', yetki: 'toplantilar.yaz', parametre: toplantiParametresi, sorgu: cizimSeciciSorgusu, cevap: cizimSeciciCevabi,
    isle: ({ db, kullanici, parametre, sorgu }) => cizimSecicisi(db, kullanici, parametre.id, sorgu.ara),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/cizimler', yetki: 'toplantilar.yaz', tekrarKorumali: true, parametre: toplantiParametresi, govde: cizimEkleGovdesi,
    cevap: toplantiCizimleriCevabi, isle: ({ db, kullanici, parametre, govde }) => cizimBagla(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/cizimler/:cizimId/kaldir', yetki: 'toplantilar.yaz', parametre: cizimParametresi,
    cevap: toplantiCizimleriCevabi, isle: ({ db, kullanici, parametre }) => cizimKaldir(db, kullanici, parametre.id, parametre.cizimId),
  }),
  // 4129-3 (TOP-23): çizim üzerine işaret ve not.
  uc({
    yontem: 'GET', yol: '/toplantilar/:id/cizimler/:cizimId/isaretler', yetki: { biri: CIZIM_GOREN_ISLEMLER }, parametre: cizimParametresi,
    cevap: toplantiIsaretleriCevabi, isle: ({ db, kullanici, parametre }) => toplantiIsaretleri(db, kullanici, parametre.id, parametre.cizimId),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/cizimler/:cizimId/isaretler', yetki: 'toplantilar.yaz', tekrarKorumali: true, parametre: cizimParametresi,
    govde: isaretEkleGovdesi, cevap: toplantiIsaretleriCevabi,
    isle: ({ db, kullanici, parametre, govde }) => isaretKoy(db, kullanici, parametre.id, parametre.cizimId, govde),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/cizimler/:cizimId/isaretler/:isaretId/degistir', yetki: 'toplantilar.yaz', parametre: isaretParametresi,
    govde: isaretDegistirGovdesi, cevap: toplantiIsaretleriCevabi,
    isle: ({ db, kullanici, parametre, govde }) => isaretiDegistir(db, kullanici, parametre.id, parametre.cizimId, parametre.isaretId, govde),
  }),
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/cizimler/:cizimId/isaretler/:isaretId/sil', yetki: 'toplantilar.yaz', parametre: isaretParametresi,
    govde: isaretSilGovdesi, cevap: toplantiIsaretleriCevabi,
    isle: ({ db, kullanici, parametre, govde }) => isaretiSil(db, kullanici, parametre.id, parametre.cizimId, parametre.isaretId, govde),
  }),
  // 4129-5 (TOP-34): yapılmış toplantıda işaretli kopya Ortak Dosyalar'a; yinelenen istek ikinci sürüm açmasın.
  uc({
    yontem: 'POST', yol: '/toplantilar/:id/cizimler/:cizimId/kopya', yetki: 'toplantilar.yaz', tekrarKorumali: true, parametre: cizimParametresi,
    govde: cizimKopyasiGovdesi, cevap: cizimKopyasiCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => cizimKopyasiYaz(db, kullanici, parametre.id, parametre.cizimId, govde.ozet, denetimEki),
  }),
];
