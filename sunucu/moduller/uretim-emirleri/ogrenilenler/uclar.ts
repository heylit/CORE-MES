import { uc } from '#cekirdek/uc.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { parcaOgrenilenleriCevabi, parcaOgrenilenleriSorgusu } from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import { parcaOgrenilenleri } from './servis.ts';

// 4320 (B): parçaya bağlı öğrenilenler. Okuma emri okuyabilen herkes; yeni emir açılırken de (emir henüz yokken) malzeme numarasıyla okunur.
export const ogrenilenUclari = [
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/parca-ogrenilenleri',
    yetki: { biri: [...ADIMLI_OKUMA_ISLEMLERI] },
    sorgu: parcaOgrenilenleriSorgusu,
    cevap: parcaOgrenilenleriCevabi,
    isle: ({ db, kullanici, sorgu }) => parcaOgrenilenleri(db, kullanici, sorgu.malzemeNo),
  }),
];
