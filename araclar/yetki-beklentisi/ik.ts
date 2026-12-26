import type { RolParcasi } from './tur.ts';

// İnsan kaynakları (`ik`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const IK: RolParcasi = {
  bakim: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  cam: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  depo: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  genel_mudur: ['ik.bordro-gordum', 'ik.devam-onay', 'ik.izin-onay', 'ik.izin-talep', 'ik.pozisyon-onay', 'sayfa.ik-islemlerim'],
  genel_mudur_yardimcisi: ['ik.bordro-gordum', 'ik.devam-onay', 'ik.izin-onay', 'ik.izin-talep', 'ik.pozisyon-onay', 'sayfa.ik-islemlerim'],
  guvenlik_gorevlisi: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  idari_isler: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  insan_kaynaklari: [
    'ik.ayar-yaz', 'ik.bordro-gordum', 'ik.bordro-kesinlestir', 'ik.bordro-kilit-ac', 'ik.devam-onay', 'ik.devam-yaz', 'ik.egitim-yaz', 'ik.hesap-ac',
    'ik.ise-alim-yaz', 'ik.izin-onay', 'ik.izin-talep', 'ik.izin-yaz', 'ik.oku', 'ik.ozel-veri-oku', 'ik.performans-yaz', 'ik.personel-yaz',
    'ik.pozisyon-onay', 'ik.ucret-yaz', 'sayfa.ik', 'sayfa.ik-islemlerim',
  ],
  kalite: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  markalama_gorevlisi: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  mudur: ['ik.bordro-gordum', 'ik.devam-onay', 'ik.izin-onay', 'ik.izin-talep', 'ik.pozisyon-onay', 'sayfa.ik-islemlerim'],
  muhasebe_finans: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  operator: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  planlama_muduru: ['ik.bordro-gordum', 'ik.devam-onay', 'ik.izin-onay', 'ik.izin-talep', 'ik.pozisyon-onay', 'sayfa.ik-islemlerim'],
  planlama_proje: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  proses_muhendisi: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  satin_alma: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  satin_alma_muduru: ['ik.bordro-gordum', 'ik.devam-onay', 'ik.izin-onay', 'ik.izin-talep', 'ik.pozisyon-onay', 'sayfa.ik-islemlerim'],
  satis: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  sevkiyat: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  takimhane_operatoru: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  tasarim: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
  uretim_muduru: ['ik.bordro-gordum', 'ik.devam-onay', 'ik.izin-onay', 'ik.izin-talep', 'ik.pozisyon-onay', 'sayfa.ik-islemlerim'],
  vardiya_sorumlusu: ['ik.bordro-gordum', 'ik.izin-talep', 'sayfa.ik-islemlerim'],
};
