import { uc } from '#cekirdek/uc.ts';
import { imzaRevizyonlariCevabi, imzaYetkileriCevabi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { imzaRevizyonlari, imzaYetkileri } from './servis.ts';

// 4674 a: herkese açık bilgi. Taslak ve karar no'suz yayın yalnız düzenleyene (`kisiler.rol-yonet`) gider; süzme serviste.
const GORME = { biri: ['sayfa.imza-yetkileri'] } as const;

export const uclar = [
  uc({ yontem: 'GET', yol: '/imza-yetkileri', yetki: GORME, cevap: imzaYetkileriCevabi, isle: ({ db, kullanici }) => imzaYetkileri(db, kullanici) }),
  uc({
    yontem: 'GET', yol: '/imza-yetkileri/revizyonlar', yetki: GORME, cevap: imzaRevizyonlariCevabi,
    isle: ({ db, kullanici }) => imzaRevizyonlari(db, kullanici),
  }),
];
