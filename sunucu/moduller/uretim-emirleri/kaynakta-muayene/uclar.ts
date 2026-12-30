import { ikiliCevap, uc } from '#cekirdek/uc.ts';
import {
  emrinMuayeneBelgesiParametresi, emrinMuayeneleriCevabi, emrinMuayeneleriParametresi, muayeneAdimParametresi, muayeneAyrintisiCevabi, muayeneGeriAlGovdesi, muayeneKararBelgesiGovdesi, muayeneKararBelgesiParametresi, muayeneKarariCevabi, muayeneKarariGovdesi,
  muayeneKararParametresi, muayeneRandevuGovdesi, muayeneRandevuIptalGovdesi, muayeneYapilanCevabi, muayeneYapilanSorgusu,
} from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import { ADIM_DURUMU_OKUMA_ISLEMLERI } from '../kurallar.ts';
import { belgeBagla, belgeDosyasi, belgeKaldir, emrinMuayeneBelgesi, emrinMuayeneleri, muayeneAyrintisi, muayeneKarariniGeriAl, muayeneKarariVer, randevuIptal, randevuVer, yapilanMuayeneler } from './servis.ts';

const YETKI = 'kalite-merkezi.onayla';
// Emrin adımlarını okuyan herkes; eski düzenin muayene belgeleriyle aynı yetki.
const OKUMA = { biri: ADIM_DURUMU_OKUMA_ISLEMLERI } as const;
export const kaynaktaMuayeneUclari = [
  uc({
    yontem: 'GET', yol: '/adimli-emirler/:id/kaynakta-muayeneler', yetki: OKUMA, parametre: emrinMuayeneleriParametresi, cevap: emrinMuayeneleriCevabi,
    isle: ({ db, kullanici, parametre }) => emrinMuayeneleri(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'GET', yol: '/adimli-emirler/:id/kaynakta-muayeneler/:isEmriId/:kararNo/:ozet/dosya', yetki: OKUMA, parametre: emrinMuayeneBelgesiParametresi, cevap: ikiliCevap,
    isle: ({ db, kullanici, parametre }) => emrinMuayeneBelgesi(db, kullanici, parametre),
  }),
  uc({
    yontem: 'GET', yol: '/kaynakta-muayeneler/yapilan', yetki: YETKI, sorgu: muayeneYapilanSorgusu, cevap: muayeneYapilanCevabi,
    isle: async ({ db, kullanici, sorgu }) => ({ satirlar: await yapilanMuayeneler(db, kullanici, sorgu) }),
  }),
  uc({
    yontem: 'GET', yol: '/kaynakta-muayeneler/:isEmriId', yetki: YETKI, parametre: muayeneAdimParametresi, cevap: muayeneAyrintisiCevabi,
    isle: ({ db, kullanici, parametre }) => muayeneAyrintisi(db, kullanici, parametre.isEmriId),
  }),
  uc({
    yontem: 'POST', yol: '/kaynakta-muayeneler/:isEmriId/karar', yetki: YETKI, tekrarKorumali: true, kilitlenmedeYinele: true, parametre: muayeneAdimParametresi, govde: muayeneKarariGovdesi,
    cevap: muayeneKarariCevabi, isle: ({ db, kullanici, parametre, govde }) => muayeneKarariVer(db, kullanici, parametre.isEmriId, govde),
  }),
  uc({
    yontem: 'POST', yol: '/kaynakta-muayeneler/:isEmriId/kararlar/:kararNo/geri-al', yetki: YETKI, tekrarKorumali: true, kilitlenmedeYinele: true, parametre: muayeneKararParametresi,
    govde: muayeneGeriAlGovdesi, cevap: muayeneKarariCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => muayeneKarariniGeriAl(db, kullanici, parametre.isEmriId, parametre.kararNo, govde.neden, denetimEki),
  }),
  uc({
    yontem: 'POST', yol: '/kaynakta-muayeneler/:isEmriId/randevu', yetki: YETKI, tekrarKorumali: true, parametre: muayeneAdimParametresi, govde: muayeneRandevuGovdesi, cevap: muayeneAyrintisiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => randevuVer(db, kullanici, parametre.isEmriId, govde),
  }),
  uc({
    yontem: 'POST', yol: '/kaynakta-muayeneler/:isEmriId/randevu/iptal', yetki: YETKI, tekrarKorumali: true, parametre: muayeneAdimParametresi, govde: muayeneRandevuIptalGovdesi, cevap: muayeneAyrintisiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => randevuIptal(db, kullanici, parametre.isEmriId, govde),
  }),
  uc({
    yontem: 'POST', yol: '/kaynakta-muayeneler/:isEmriId/kararlar/:kararNo/belgeler', yetki: YETKI, tekrarKorumali: true, parametre: muayeneKararParametresi, govde: muayeneKararBelgesiGovdesi, cevap: muayeneAyrintisiCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => belgeBagla(db, kullanici, parametre.isEmriId, parametre.kararNo, govde, denetimEki),
  }),
  uc({
    yontem: 'POST', yol: '/kaynakta-muayeneler/:isEmriId/kararlar/:kararNo/belgeler/:ozet/kaldir', yetki: YETKI, tekrarKorumali: true, parametre: muayeneKararBelgesiParametresi, cevap: muayeneAyrintisiCevabi,
    isle: ({ db, kullanici, parametre, denetimEki }) => belgeKaldir(db, kullanici, parametre.isEmriId, parametre.kararNo, parametre.ozet, denetimEki),
  }),
  uc({
    yontem: 'GET', yol: '/kaynakta-muayeneler/:isEmriId/kararlar/:kararNo/belgeler/:ozet/dosya', yetki: YETKI, parametre: muayeneKararBelgesiParametresi, cevap: ikiliCevap,
    isle: ({ db, kullanici, parametre }) => belgeDosyasi(db, kullanici, parametre.isEmriId, parametre.kararNo, parametre.ozet),
  }),
];
