import { ikiliCevap, uc } from '#cekirdek/uc.ts';
import {
  cevapGovdesi, fotografEkleGovdesi, fotografKaldirGovdesi, icDenetimCevabi, icDenetimDuzenleGovdesi, icDenetimFotografParametresi, icDenetimIptalGovdesi,
  icDenetimlerCevabi, icDenetimParametresi, icDenetimPlanlaGovdesi, icDenetimSurumGovdesi,
} from '#paylasilan/sozlesme/ic-denetimler.ts';
import {
  icDenetim, icDenetimBaslat, icDenetimBitir, icDenetimCevapla, icDenetimDuzenle, icDenetimFotografEkle, icDenetimFotografi, icDenetimFotografKaldir, icDenetimIptal,
  icDenetimler, icDenetimPlanla,
} from './servis.ts';

const OKUMA = { biri: ['denetim-hazirlik.oku', 'denetim-hazirlik.yaz'] } as const;
const YAZMA = 'denetim-hazirlik.yaz';
const YOL = '/denetim-hazirlik/ic-denetimler';

export const icDenetimUclari = [
  uc({ yontem: 'GET', yol: YOL, yetki: OKUMA, cevap: icDenetimlerCevabi, isle: ({ db }) => icDenetimler(db) }),
  uc({
    yontem: 'GET', yol: `${YOL}/:id`, yetki: OKUMA, parametre: icDenetimParametresi, cevap: icDenetimCevabi,
    isle: ({ db, kullanici, parametre }) => icDenetim(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'GET', yol: `${YOL}/:id/fotograf/:soruId/:ozet`, yetki: OKUMA, parametre: icDenetimFotografParametresi, cevap: ikiliCevap,
    isle: ({ db, parametre }) => icDenetimFotografi(db, parametre.id, parametre.soruId, parametre.ozet),
  }),
  uc({
    yontem: 'POST', yol: YOL, yetki: YAZMA, tekrarKorumali: true, govde: icDenetimPlanlaGovdesi, cevap: icDenetimCevabi,
    isle: ({ db, kullanici, govde }) => icDenetimPlanla(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: `${YOL}/:id/duzenle`, yetki: YAZMA, parametre: icDenetimParametresi, govde: icDenetimDuzenleGovdesi, cevap: icDenetimCevabi,
    isle: ({ db, kullanici, parametre, govde }) => icDenetimDuzenle(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${YOL}/:id/baslat`, yetki: YAZMA, parametre: icDenetimParametresi, govde: icDenetimSurumGovdesi, cevap: icDenetimCevabi,
    isle: ({ db, kullanici, parametre, govde }) => icDenetimBaslat(db, kullanici, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: `${YOL}/:id/cevapla`, yetki: YAZMA, tekrarKorumali: true, parametre: icDenetimParametresi, govde: cevapGovdesi, cevap: icDenetimCevabi,
    isle: ({ db, kullanici, parametre, govde }) => icDenetimCevapla(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${YOL}/:id/bitir`, yetki: YAZMA, kilitlenmedeYinele: true, parametre: icDenetimParametresi, cevap: icDenetimCevabi,
    isle: ({ db, kullanici, parametre }) => icDenetimBitir(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'POST', yol: `${YOL}/:id/iptal`, yetki: YAZMA, parametre: icDenetimParametresi, govde: icDenetimIptalGovdesi, cevap: icDenetimCevabi,
    isle: ({ db, kullanici, parametre, govde }) => icDenetimIptal(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${YOL}/:id/fotograf`, yetki: YAZMA, tekrarKorumali: true, parametre: icDenetimParametresi, govde: fotografEkleGovdesi, cevap: icDenetimCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => icDenetimFotografEkle(db, kullanici, parametre.id, govde, denetimEki),
  }),
  uc({
    yontem: 'POST', yol: `${YOL}/:id/fotograf/kaldir`, yetki: YAZMA, parametre: icDenetimParametresi, govde: fotografKaldirGovdesi, cevap: icDenetimCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => icDenetimFotografKaldir(db, kullanici, parametre.id, govde, denetimEki),
  }),
];
