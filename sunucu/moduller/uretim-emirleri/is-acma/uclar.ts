import { uc } from '#cekirdek/uc.ts';
import { isAcmaAramaCevabi, isAcmaAramaSorgusu, isAcmaCevabi } from '#paylasilan/sozlesme/is-acma.ts';
import { ADIMLI_OKUMA_ISLEMLERI, emirParametresi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { elleSiparisOkurMu } from '../elle-hareket.ts';
import { isAcmaDurumu, isAcmaEmirAra } from './servis.ts';

const OKUMA = { biri: ADIMLI_OKUMA_ISLEMLERI } as const;

// Emir seçerek yeniden işleme, telafi ve ek adım açma penceresinin okumaları; açan komutlar her işin kendi ucundadır.
export const isAcmaUclari = [
  uc({
    yontem: 'GET', yol: '/adimli-emirler/is-acma', yetki: OKUMA, sorgu: isAcmaAramaSorgusu, cevap: isAcmaAramaCevabi,
    isle: ({ db, kullanici, sorgu }) => isAcmaEmirAra(db, sorgu.ara, elleSiparisOkurMu(kullanici)),
  }),
  uc({
    yontem: 'GET', yol: '/adimli-emirler/:id/is-acma', yetki: OKUMA, parametre: emirParametresi, cevap: isAcmaCevabi,
    isle: ({ db, kullanici, parametre }) => isAcmaDurumu(db, parametre.id, elleSiparisOkurMu(kullanici)),
  }),
];
