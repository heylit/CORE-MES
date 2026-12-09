import { uc } from '#cekirdek/uc.ts';
import { ADIMLI_OKUMA_ISLEMLERI, emirParametresi, isEmriParametresi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import {
  DERS_ONAY_ISLEMLERI, DERS_TERMINAL_ISLEMI, DERS_YAZMA_ISLEMLERI, dersOnaylaGovdesi, dersParametresi, dersSeridiCevabi, dersYazGovdesi, parcaOgrenilenleriCevabi,
  parcaOgrenilenleriSorgusu,
} from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import { dersKaldirKomutu, dersOnayla, dersSeridi, dersYaz, parcaOgrenilenleri, terminalDersOnayla, terminalDersSeridi } from './servis.ts';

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
  // D3: emrin şeridi (okuma emri okuyan herkes) ve "Okudum" onayı (emir açan, düzenleyen ya da kalite).
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/:id/ders-seridi',
    yetki: { biri: [...ADIMLI_OKUMA_ISLEMLERI] },
    parametre: emirParametresi,
    cevap: dersSeridiCevabi,
    isle: ({ db, kullanici, parametre }) => dersSeridi(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/ders-onayla',
    yetki: { biri: [...DERS_ONAY_ISLEMLERI] },
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: dersOnaylaGovdesi,
    cevap: dersSeridiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => dersOnayla(db, kullanici, parametre.id, govde),
  }),
  // D4: Üretim Terminali'nde iş emrinin OP'sine ait notlar (ve OP'siz notlar). Okuma emri okuyan ya da üreten; onay yalnız üreten.
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/:id/is-emirleri/:isEmriId/ders-seridi',
    yetki: { biri: [...ADIMLI_OKUMA_ISLEMLERI, DERS_TERMINAL_ISLEMI] },
    parametre: isEmriParametresi,
    cevap: dersSeridiCevabi,
    isle: ({ db, kullanici, parametre }) => terminalDersSeridi(db, kullanici, parametre.id, parametre.isEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/is-emirleri/:isEmriId/ders-onayla',
    yetki: DERS_TERMINAL_ISLEMI,
    tekrarKorumali: true,
    parametre: isEmriParametresi,
    govde: dersOnaylaGovdesi,
    cevap: dersSeridiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => terminalDersOnayla(db, kullanici, parametre.id, parametre.isEmriId, govde),
  }),
];
