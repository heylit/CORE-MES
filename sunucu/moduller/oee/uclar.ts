import { uc } from '#cekirdek/uc.ts';
import { ARKON_SEKME_KAPILARI } from '#paylasilan/arkon-sekmeleri.ts';
import { oeeCevabi, oeeSorgusu } from '#paylasilan/sozlesme/oee.ts';
import { raporCevabi, raporSorgusu } from '#paylasilan/sozlesme/rapor.ts';
import { rapor } from './rapor.ts';
import { oee } from './servis.ts';

// Raporlar sekmesini gören, OEE sayfasını görmese de raporun oranlarını okur; maliyet ve kişi dönmez.
const RAPORLAR = { biri: [ARKON_SEKME_KAPILARI.raporlar.islem, ...ARKON_SEKME_KAPILARI.raporlar.veya] } as const;

export const uclar = [
  // Makine, istasyon ve iş merkezi OEE'si (kart #1330); tutarlar yalnız finans.maliyet-oku olana dolu.
  uc({
    yontem: 'GET',
    yol: '/oee',
    yetki: 'oee.oku',
    sorgu: oeeSorgusu,
    cevap: oeeCevabi,
    isle: ({ db, kullanici, sorgu }) => oee(db, kullanici, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/oee/rapor',
    yetki: RAPORLAR,
    sorgu: raporSorgusu,
    cevap: raporCevabi,
    isle: ({ db, kullanici, sorgu }) => rapor(db, kullanici, sorgu),
  }),
];
