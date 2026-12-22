import { uc } from '#cekirdek/uc.ts';
import { IMZA_DUZENLEME_ISLEMI } from '#paylasilan/imza-yetkisi-sabitleri.ts';
import {
  imzaBelgesiGovdesi, imzaIsEkleCevabi, imzaIsiEkleGovdesi, imzaIsiParametresi, imzaIsiYazGovdesi, imzaRevizyonlariCevabi, imzaTaslakBirakCevabi, imzaTaslakCevabi, imzaTaslakGovdesi, imzaYayimGovdesi,
  imzaYetkileriCevabi,
} from '#paylasilan/sozlesme/imza-yetkileri.ts';
import {
  imzaRevizyonlari, imzaYetkileri, taslagaIsEkle, taslagiBirak, taslagiYayinaAl, taslakBelgesiniYaz, taslakIsiniGuncelle, taslakIsiniSil, taslakOlustur,
} from './servis.ts';

// 4674 a: herkese açık bilgi. Taslak ve karar no'suz yayın yalnız düzenleyene (`kisiler.rol-yonet`) gider; süzme serviste.
const GORME = { biri: ['sayfa.imza-yetkileri'] } as const;

export const uclar = [
  uc({ yontem: 'GET', yol: '/imza-yetkileri', yetki: GORME, cevap: imzaYetkileriCevabi, isle: ({ db, kullanici }) => imzaYetkileri(db, kullanici) }),
  uc({
    yontem: 'GET', yol: '/imza-yetkileri/revizyonlar', yetki: GORME, cevap: imzaRevizyonlariCevabi,
    isle: ({ db, kullanici }) => imzaRevizyonlari(db, kullanici),
  }),
  uc({
    yontem: 'POST', yol: '/imza-yetkileri/taslak', yetki: IMZA_DUZENLEME_ISLEMI, cevap: imzaTaslakCevabi,
    isle: ({ db, kullanici }) => taslakOlustur(db, kullanici.id),
  }),
  uc({
    yontem: 'POST', yol: '/imza-yetkileri/taslak/isler', yetki: IMZA_DUZENLEME_ISLEMI, govde: imzaIsiEkleGovdesi, cevap: imzaIsEkleCevabi,
    isle: ({ db, govde }) => taslagaIsEkle(db, govde, govde.is, govde.oncekiIsId),
  }),
  uc({
    yontem: 'POST', yol: '/imza-yetkileri/taslak/isler/:id/guncelle', yetki: IMZA_DUZENLEME_ISLEMI, parametre: imzaIsiParametresi, govde: imzaIsiYazGovdesi, cevap: imzaTaslakCevabi,
    isle: ({ db, parametre, govde }) => taslakIsiniGuncelle(db, govde, parametre.id, govde.is),
  }),
  uc({
    yontem: 'POST', yol: '/imza-yetkileri/taslak/isler/:id/sil', yetki: IMZA_DUZENLEME_ISLEMI, parametre: imzaIsiParametresi, govde: imzaTaslakGovdesi, cevap: imzaTaslakCevabi,
    isle: ({ db, parametre, govde }) => taslakIsiniSil(db, govde, parametre.id),
  }),
  uc({
    yontem: 'POST', yol: '/imza-yetkileri/taslak/belge', yetki: IMZA_DUZENLEME_ISLEMI, govde: imzaBelgesiGovdesi, cevap: imzaTaslakCevabi,
    isle: ({ db, govde }) => taslakBelgesiniYaz(db, govde, govde),
  }),
  uc({
    yontem: 'POST', yol: '/imza-yetkileri/taslak/birak', yetki: IMZA_DUZENLEME_ISLEMI, govde: imzaTaslakGovdesi, cevap: imzaTaslakBirakCevabi,
    isle: ({ db, govde }) => taslagiBirak(db, govde),
  }),
  uc({
    yontem: 'POST', yol: '/imza-yetkileri/taslak/yayimla', yetki: IMZA_DUZENLEME_ISLEMI, tekrarKorumali: true, govde: imzaYayimGovdesi, cevap: imzaTaslakCevabi,
    isle: ({ db, kullanici, govde }) => taslagiYayinaAl(db, kullanici.id, govde),
  }),
];
