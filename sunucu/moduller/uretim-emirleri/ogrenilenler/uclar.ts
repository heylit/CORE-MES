import { uc } from '#cekirdek/uc.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import {
  DERS_YAZMA_ISLEMLERI, dersParametresi, dersYazGovdesi, parcaOgrenilenleriCevabi, parcaOgrenilenleriSorgusu,
} from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import { dersKaldirKomutu, dersYaz, parcaOgrenilenleri } from './servis.ts';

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
  // Yazma: emir düzenleme ya da kalite kaydı girme (yeni işlem yok).
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/parca-ogrenilenleri',
    yetki: { biri: [...DERS_YAZMA_ISLEMLERI] },
    tekrarKorumali: true,
    govde: dersYazGovdesi,
    cevap: parcaOgrenilenleriCevabi,
    isle: ({ db, kullanici, govde }) => dersYaz(db, kullanici, govde),
  }),
  // Kaldırma: aynı işlemlerden biri ve ayrıca notu yazan ya da yönetici olmak (serviste).
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/parca-ogrenilenleri/:id/kaldir',
    yetki: { biri: [...DERS_YAZMA_ISLEMLERI] },
    tekrarKorumali: true,
    parametre: dersParametresi,
    cevap: parcaOgrenilenleriCevabi,
    isle: ({ db, kullanici, parametre }) => dersKaldirKomutu(db, kullanici, parametre.id),
  }),
];
