import { uc } from '#cekirdek/uc.ts';
import { bekleyenIslerCevabi, telafiGerekmiyorCevabi, telafiGerekmiyorGovdesi } from '#paylasilan/sozlesme/bekleyen-isler.ts';
import { emirParametresi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { telafiGerekmiyor } from '../telafi.ts';
import { bekleyenIsler } from './servis.ts';

export const bekleyenIslerUclari = [
  uc({
    yontem: 'GET', yol: '/adimli-emirler/bekleyen-isler', yetki: { biri: ['uretim-emirleri.adim-yaz', 'uretim-emirleri.emir-ac'] }, cevap: bekleyenIslerCevabi,
    isle: async ({ db, kullanici }) => ({ isler: await bekleyenIsler(db, kullanici) }),
  }),
  uc({
    yontem: 'POST', yol: '/adimli-emirler/:id/telafi-gerekmiyor', yetki: 'uretim-emirleri.emir-ac', tekrarKorumali: true, parametre: emirParametresi,
    govde: telafiGerekmiyorGovdesi, cevap: telafiGerekmiyorCevabi, isle: ({ db, kullanici, parametre, govde }) => telafiGerekmiyor(db, kullanici.id, parametre.id, govde),
  }),
];
