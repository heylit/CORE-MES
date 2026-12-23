import { uc } from '#cekirdek/uc.ts';
import {
  soruListeleriCevabi, soruListesiAcGovdesi, soruListesiCevabi, soruListesiDuzenleGovdesi, soruListesiParametresi, soruListesiYayimlaGovdesi, soruTaslagiGovdesi,
} from '#paylasilan/sozlesme/denetim-sorulari.ts';
import { soruListeleri, soruListesi, soruListesiAc, soruListesiDuzenle, soruListesiYayimla, soruTaslagiKaydet } from './servis.ts';

const OKUMA = { biri: ['denetim-hazirlik.oku', 'denetim-hazirlik.yaz'] } as const;
const YAZMA = 'denetim-hazirlik.yaz';

export const soruUclari = [
  uc({ yontem: 'GET', yol: '/denetim-hazirlik/soru-listeleri', yetki: OKUMA, cevap: soruListeleriCevabi, isle: ({ db }) => soruListeleri(db) }),
  uc({
    yontem: 'GET', yol: '/denetim-hazirlik/soru-listeleri/:id', yetki: OKUMA, parametre: soruListesiParametresi, cevap: soruListesiCevabi,
    isle: ({ db, parametre }) => soruListesi(db, parametre.id),
  }),
  uc({
    yontem: 'POST', yol: '/denetim-hazirlik/soru-listeleri', yetki: YAZMA, tekrarKorumali: true, govde: soruListesiAcGovdesi, cevap: soruListesiCevabi,
    isle: ({ db, kullanici, govde }) => soruListesiAc(db, kullanici.id, govde),
  }),
  uc({
    yontem: 'POST', yol: '/denetim-hazirlik/soru-listeleri/:id/duzenle', yetki: YAZMA, parametre: soruListesiParametresi, govde: soruListesiDuzenleGovdesi,
    cevap: soruListesiCevabi, isle: ({ db, parametre, govde }) => soruListesiDuzenle(db, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: '/denetim-hazirlik/soru-listeleri/:id/taslak', yetki: YAZMA, parametre: soruListesiParametresi, govde: soruTaslagiGovdesi,
    cevap: soruListesiCevabi, isle: ({ db, parametre, govde }) => soruTaslagiKaydet(db, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: '/denetim-hazirlik/soru-listeleri/:id/yayimla', yetki: YAZMA, parametre: soruListesiParametresi, govde: soruListesiYayimlaGovdesi,
    cevap: soruListesiCevabi, isle: ({ db, kullanici, parametre, govde }) => soruListesiYayimla(db, kullanici.id, parametre.id, govde.surum),
  }),
];
