import { uc } from '#cekirdek/uc.ts';
import { bekleyenIslerCevabi, telafiGerekmiyorCevabi, telafiGerekmiyorGovdesi } from '#paylasilan/sozlesme/bekleyen-isler.ts';
import { emirParametresi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirYazilariEkle } from '../adim-durumu.ts';
import { emirSatirlari } from '../servis.ts';
import { telafiGerekmiyor } from '../telafi.ts';
import { bekleyenIsler } from './servis.ts';

export const bekleyenIslerUclari = [
  uc({
    yontem: 'GET', yol: '/adimli-emirler/bekleyen-isler', yetki: { biri: ['uretim-emirleri.adim-yaz', 'uretim-emirleri.emir-ac'] }, cevap: bekleyenIslerCevabi,
    isle: async ({ db, kullanici }) => {
      const isler = await bekleyenIsler(db, kullanici);
      return { isler, emirler: await emirYazilariEkle(db, kullanici, await emirSatirlari(db, [...new Set(isler.map((i) => i.emir.id))])) };
    },
  }),
  uc({
    yontem: 'POST', yol: '/adimli-emirler/:id/telafi-gerekmiyor', yetki: 'uretim-emirleri.emir-ac', tekrarKorumali: true, parametre: emirParametresi,
    govde: telafiGerekmiyorGovdesi, cevap: telafiGerekmiyorCevabi, isle: ({ db, kullanici, parametre, govde }) => telafiGerekmiyor(db, kullanici.id, parametre.id, govde),
  }),
];
