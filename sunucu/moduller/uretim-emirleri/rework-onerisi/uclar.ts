import { uc } from '#cekirdek/uc.ts';
import {
  reworkOnerisiCevabi, reworkOnerisiDuzeltGovdesi, reworkOnerisiGeriCekGovdesi, reworkOnerisiGeriVerGovdesi, reworkOnerisiParametresi,
} from '#paylasilan/sozlesme/rework-onerisi.ts';
import { reworkOnerisiOnaylaCevabi, reworkOnerisiOnaylaGovdesi } from '#paylasilan/sozlesme/rework-onerisi-onayi.ts';
import * as servis from './servis.ts';

const YAZMA = { tekrarKorumali: true, kilitlenmedeYinele: true, parametre: reworkOnerisiParametresi } as const;

// Kalitenin rework önerisi: kalite düzeltir ve geri çeker, planlama onaylar ya da nedeniyle geri verir.
export const reworkOnerisiUclari = [
  uc({
    yontem: 'GET', yol: '/rework-onerileri/:oneriId', yetki: { biri: ['uretim-emirleri.adim-yaz', 'kalite-merkezi.onayla'] }, parametre: reworkOnerisiParametresi, cevap: reworkOnerisiCevabi,
    isle: async ({ db, parametre }) => ({ oneri: await servis.oneriOku(db, parametre.oneriId) }),
  }),
  uc({
    ...YAZMA, yontem: 'POST', yol: '/rework-onerileri/:oneriId/duzelt', yetki: 'kalite-merkezi.onayla', govde: reworkOnerisiDuzeltGovdesi, cevap: reworkOnerisiCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ oneri: await servis.oneriDuzelt(db, kullanici, parametre.oneriId, govde) }),
  }),
  uc({
    ...YAZMA, yontem: 'POST', yol: '/rework-onerileri/:oneriId/geri-cek', yetki: 'kalite-merkezi.onayla', govde: reworkOnerisiGeriCekGovdesi, cevap: reworkOnerisiCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ oneri: await servis.oneriGeriCek(db, kullanici, parametre.oneriId, govde) }),
  }),
  uc({
    ...YAZMA, yontem: 'POST', yol: '/rework-onerileri/:oneriId/geri-ver', yetki: 'uretim-emirleri.adim-yaz', govde: reworkOnerisiGeriVerGovdesi, cevap: reworkOnerisiCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => ({ oneri: await servis.oneriGeriVer(db, kullanici, parametre.oneriId, govde) }),
  }),
  uc({
    ...YAZMA, yontem: 'POST', yol: '/rework-onerileri/:oneriId/onayla', yetki: 'uretim-emirleri.adim-yaz', govde: reworkOnerisiOnaylaGovdesi, cevap: reworkOnerisiOnaylaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.oneriOnayla(db, kullanici, parametre.oneriId, govde),
  }),
];
