import { uc } from '#cekirdek/uc.ts';
import {
  durusNedeniGuncelleGovdesi, durusNedeniOlusturGovdesi, durusNedeniSemasi, durusNedenleriCevabi,
  hurdaNedeniGuncelleGovdesi, hurdaNedeniOlusturGovdesi, hurdaNedeniSemasi, hurdaNedenleriCevabi,
  nedenKullanimiCevabi, nedenParametresi, nedenSorgusu, nedenTasiGovdesi,
} from '#paylasilan/sozlesme/durus-nedenleri.ts';
import { nedenKullanimi } from './kullanim.ts';
import {
  durusNedeniGuncelle, durusNedeniOlustur, durusNedeniTasi, durusNedenleriCevabi as durusListesi,
  hurdaNedeniGuncelle, hurdaNedeniOlustur, hurdaNedeniTasi, hurdaNedenleriCevabi as hurdaListesi,
} from './servis.ts';

// Nedenleri kendi sayfası, terminal (duruş ve hurda seçimi) ve Vardiya'nın planlı duruş ekranı (195 a) okur. Arkon ve üretim emirleri
// `disari.ts` ile okur; o yol uçtan geçmez.
const OKUMA = { biri: ['sayfa.durus-nedenleri', 'sayfa.terminal', 'sayfa.vardiya'] } as const;
// Markalama terminali hatalı markalamada hurda nedeni sorar.
const HURDA_OKUMA = { biri: [...OKUMA.biri, 'sayfa.markalama'] } as const;

export const uclar = [
  uc({
    yontem: 'GET',
    yol: '/neden-kullanimi',
    yetki: { biri: ['sayfa.durus-nedenleri'] },
    cevap: nedenKullanimiCevabi,
    isle: ({ db }) => nedenKullanimi(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/durus-nedenleri',
    yetki: OKUMA,
    sorgu: nedenSorgusu,
    cevap: durusNedenleriCevabi,
    isle: ({ db, kullanici, sorgu }) => durusListesi(db, sorgu.yalnizAktif, kullanici.islemler.includes('sayfa.durus-nedenleri')),
  }),
  uc({
    yontem: 'POST',
    yol: '/durus-nedenleri',
    yetki: 'durus-nedenleri.yaz',
    govde: durusNedeniOlusturGovdesi,
    cevap: durusNedeniSemasi,
    isle: ({ db, govde }) => durusNedeniOlustur(db, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/durus-nedenleri/:id/guncelle',
    yetki: 'durus-nedenleri.yaz',
    parametre: nedenParametresi,
    govde: durusNedeniGuncelleGovdesi,
    cevap: durusNedeniSemasi,
    isle: ({ db, parametre, govde }) => durusNedeniGuncelle(db, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/durus-nedenleri/:id/tasi',
    yetki: 'durus-nedenleri.yaz',
    parametre: nedenParametresi,
    govde: nedenTasiGovdesi,
    cevap: durusNedenleriCevabi,
    isle: ({ db, parametre, govde }) => durusNedeniTasi(db, parametre.id, govde.yon),
  }),
  uc({
    yontem: 'GET',
    yol: '/hurda-nedenleri',
    yetki: HURDA_OKUMA,
    sorgu: nedenSorgusu,
    cevap: hurdaNedenleriCevabi,
    isle: ({ db, sorgu }) => hurdaListesi(db, sorgu.yalnizAktif),
  }),
  uc({
    yontem: 'POST',
    yol: '/hurda-nedenleri',
    yetki: 'durus-nedenleri.yaz',
    govde: hurdaNedeniOlusturGovdesi,
    cevap: hurdaNedeniSemasi,
    isle: ({ db, govde }) => hurdaNedeniOlustur(db, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/hurda-nedenleri/:id/guncelle',
    yetki: 'durus-nedenleri.yaz',
    parametre: nedenParametresi,
    govde: hurdaNedeniGuncelleGovdesi,
    cevap: hurdaNedeniSemasi,
    isle: ({ db, parametre, govde }) => hurdaNedeniGuncelle(db, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/hurda-nedenleri/:id/tasi',
    yetki: 'durus-nedenleri.yaz',
    parametre: nedenParametresi,
    govde: nedenTasiGovdesi,
    cevap: hurdaNedenleriCevabi,
    isle: ({ db, parametre, govde }) => hurdaNedeniTasi(db, parametre.id, govde.yon),
  }),
];
