import { uc } from '#cekirdek/uc.ts';
import { denetimPlanlariCevabi, planOnaylaGovdesi, planParametresi } from '#paylasilan/sozlesme/denetim-plani.ts';
import { denetimPlanlari, planOnayla } from './servis.ts';

const YOL = '/denetim-hazirlik/denetim-planlari';

export const denetimPlaniUclari = [
  uc({ yontem: 'GET', yol: YOL, yetki: { biri: ['denetim-hazirlik.oku', 'denetim-hazirlik.yaz', 'denetim-hazirlik.plan-onayla'] }, cevap: denetimPlanlariCevabi, isle: ({ db }) => denetimPlanlari(db) }),
  uc({
    yontem: 'POST', yol: `${YOL}/:yil/onayla`, yetki: 'denetim-hazirlik.plan-onayla', parametre: planParametresi, govde: planOnaylaGovdesi, cevap: denetimPlanlariCevabi,
    isle: ({ db, kullanici, parametre, govde }) => planOnayla(db, kullanici, parametre.yil, govde.ozet),
  }),
];
