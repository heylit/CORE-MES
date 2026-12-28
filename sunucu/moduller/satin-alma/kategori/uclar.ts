import { uc } from '#cekirdek/uc.ts';
import { eskiKategoriKalemiGovdesi, kategoriAyarlariCevabi, kategoriEkleGovdesi, kategoriKaydetGovdesi, kategoriParametresi } from '#paylasilan/sozlesme/satin-alma-kategori.ts';
import { eskiKategoriKalemiYaz, kategoriAyarlari, kategoriEkle, kategoriKaydet } from './servis.ts';

export const kategoriUclari = [
  uc({ yontem: 'GET', yol: '/satin-alma-kategorileri', yetki: 'satin-alma.ayar', cevap: kategoriAyarlariCevabi, isle: ({ db }) => kategoriAyarlari(db) }),
  uc({
    yontem: 'POST', yol: '/satin-alma-kategorileri/ekle', yetki: 'satin-alma.ayar', tekrarKorumali: true, govde: kategoriEkleGovdesi, cevap: kategoriAyarlariCevabi,
    isle: ({ db, govde }) => kategoriEkle(db, govde),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-kategorileri/eski-ad', yetki: 'satin-alma.ayar', govde: eskiKategoriKalemiGovdesi, cevap: kategoriAyarlariCevabi,
    isle: ({ db, govde }) => eskiKategoriKalemiYaz(db, govde.ad, govde.butceKalemi),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-kategorileri/:onKod/kaydet', yetki: 'satin-alma.ayar', parametre: kategoriParametresi, govde: kategoriKaydetGovdesi, cevap: kategoriAyarlariCevabi,
    isle: ({ db, parametre, govde }) => kategoriKaydet(db, parametre.onKod, govde),
  }),
];
