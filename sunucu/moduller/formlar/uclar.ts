import { uc } from '#cekirdek/uc.ts';
import {
  idParametresi, sablonArsivleGovdesi, sablonEkleGovdesi, sablonKaydetGovdesi, sablonListesiCevabi, sablonTasarimCevabi, sablonYayinlaGovdesi,
  yayinlanmisSablonCevabi,
} from '#paylasilan/sozlesme/formlar.ts';
import * as servis from './servis.ts';

// Doldurma tarafı yalnız yayındaki şablonu görür; tasarım tarafı (Sistem Ayarları > Formlar) taslak ve arşiv dahil hepsini.
export const uclar = [
  uc({
    yontem: 'GET',
    yol: '/formlar/sablonlar',
    yetki: 'formlar.oku',
    cevap: sablonListesiCevabi,
    isle: ({ db }) => servis.sablonListesi(db, true),
  }),
  uc({
    yontem: 'GET',
    yol: '/formlar/sablonlar/:id',
    yetki: 'formlar.oku',
    parametre: idParametresi,
    cevap: yayinlanmisSablonCevabi,
    isle: ({ db, parametre }) => servis.yayinlanmisSablon(db, parametre.id),
  }),
  uc({
    yontem: 'GET',
    yol: '/formlar/tasarim',
    yetki: 'formlar.sablon-yaz',
    cevap: sablonListesiCevabi,
    isle: ({ db }) => servis.sablonListesi(db, false),
  }),
  uc({
    yontem: 'GET',
    yol: '/formlar/tasarim/:id',
    yetki: 'formlar.sablon-yaz',
    parametre: idParametresi,
    cevap: sablonTasarimCevabi,
    isle: ({ db, parametre }) => servis.sablonTasarimi(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/formlar/tasarim/ekle',
    yetki: 'formlar.sablon-yaz',
    tekrarKorumali: true,
    govde: sablonEkleGovdesi,
    cevap: sablonTasarimCevabi,
    isle: ({ db, kullanici, govde }) => servis.sablonEkle(db, kullanici, govde.bilgi),
  }),
  uc({
    yontem: 'POST',
    yol: '/formlar/tasarim/:id/kaydet',
    yetki: 'formlar.sablon-yaz',
    parametre: idParametresi,
    govde: sablonKaydetGovdesi,
    cevap: sablonTasarimCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.sablonKaydet(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/formlar/tasarim/:id/yayinla',
    yetki: 'formlar.sablon-yaz',
    parametre: idParametresi,
    govde: sablonYayinlaGovdesi,
    cevap: sablonTasarimCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.sablonYayinla(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/formlar/tasarim/:id/arsivle',
    yetki: 'formlar.sablon-yaz',
    parametre: idParametresi,
    govde: sablonArsivleGovdesi,
    cevap: sablonTasarimCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.sablonArsivle(db, kullanici, parametre.id, govde.surum),
  }),
];
