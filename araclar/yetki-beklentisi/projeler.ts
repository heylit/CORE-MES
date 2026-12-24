import type { RolParcasi } from './tur.ts';

// Projeler (`projeler`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
// 3845 dilim 3 a: APQP (Soru Merkezi, 29.11). 4947 madde 25 a: harcama yüzdesi planlamaya (Soru Merkezi, 24.12).
export const PROJELER: RolParcasi = {
  bakim: ['projeler.gorev-isle', 'sayfa.proje-gorevlerim'],
  cam: ['projeler.oku', 'sayfa.projeler', 'projeler.gorev-isle', 'sayfa.proje-gorevlerim'],
  depo: ['projeler.oku', 'sayfa.projeler', 'projeler.gorev-isle', 'sayfa.proje-gorevlerim'],
  genel_mudur: [
    'projeler.gorev-yaz', 'projeler.oku', 'projeler.statu-ayar', 'projeler.statu-yaz', 'projeler.yaz', 'sayfa.projeler', 'projeler.gorev-isle',
    'sayfa.proje-gorevlerim', 'projeler.gorev-kontrol',
  ],
  genel_mudur_yardimcisi: [
    'projeler.gorev-yaz', 'projeler.oku', 'projeler.statu-ayar', 'projeler.statu-yaz', 'projeler.yaz', 'sayfa.projeler', 'projeler.gorev-isle',
    'sayfa.proje-gorevlerim', 'projeler.gorev-kontrol',
  ],
  idari_isler: ['projeler.gorev-isle', 'sayfa.proje-gorevlerim'],
  insan_kaynaklari: ['projeler.gorev-isle', 'sayfa.proje-gorevlerim'],
  kalite: [
    'projeler.oku', 'sayfa.projeler', 'projeler.gorev-isle', 'sayfa.proje-gorevlerim', 'projeler.gorev-kontrol', 'projeler.apqp-yaz',
    'projeler.apqp-kapi',
  ],
  markalama_gorevlisi: ['projeler.gorev-isle', 'sayfa.proje-gorevlerim'],
  mudur: [
    'projeler.gorev-yaz', 'projeler.oku', 'projeler.statu-ayar', 'projeler.statu-yaz', 'projeler.yaz', 'sayfa.projeler', 'projeler.gorev-isle',
    'sayfa.proje-gorevlerim', 'projeler.gorev-kontrol', 'projeler.sablon-yaz', 'projeler.apqp-yaz', 'projeler.apqp-kapi',
  ],
  muhasebe_finans: ['projeler.oku', 'sayfa.projeler', 'projeler.gorev-isle', 'sayfa.proje-gorevlerim'],
  operator: ['projeler.gorev-isle', 'sayfa.proje-gorevlerim', 'projeler.gorev-kontrol'],
  planlama_muduru: [
    'projeler.gorev-yaz', 'projeler.oku', 'projeler.statu-yaz', 'projeler.yaz', 'sayfa.projeler', 'projeler.gorev-isle', 'sayfa.proje-gorevlerim',
    'projeler.gorev-kontrol', 'projeler.sablon-yaz', 'projeler.hazirlik-dagit', 'projeler.maliyet-yuzdesi-oku',
  ],
  planlama_proje: [
    'projeler.gorev-yaz', 'projeler.oku', 'projeler.statu-yaz', 'projeler.yaz', 'sayfa.projeler', 'projeler.gorev-isle', 'sayfa.proje-gorevlerim',
    'projeler.gorev-kontrol', 'projeler.sablon-yaz', 'projeler.hazirlik-dagit', 'projeler.apqp-yaz',
    'projeler.maliyet-yuzdesi-oku',
  ],
  proses_muhendisi: [
    'projeler.gorev-isle', 'projeler.gorev-kontrol', 'sayfa.proje-gorevlerim', 'projeler.hazirlik-dagit', 'projeler.oku', 'sayfa.projeler',
    'projeler.apqp-yaz',
  ],
  satin_alma: ['projeler.oku', 'sayfa.projeler', 'projeler.gorev-isle', 'sayfa.proje-gorevlerim'],
  satin_alma_muduru: ['projeler.oku', 'sayfa.projeler', 'projeler.gorev-isle', 'sayfa.proje-gorevlerim', 'projeler.gorev-kontrol'],
  satis: ['projeler.oku', 'projeler.gorev-isle', 'sayfa.proje-gorevlerim'],
  sevkiyat: ['projeler.oku', 'projeler.gorev-isle', 'sayfa.proje-gorevlerim'],
  uretim_muduru: [
    'projeler.gorev-isle', 'sayfa.proje-gorevlerim', 'projeler.gorev-kontrol', 'projeler.sablon-yaz', 'projeler.hazirlik-dagit', 'projeler.oku',
    'sayfa.projeler',
  ],
  vardiya_sorumlusu: ['projeler.gorev-isle', 'sayfa.proje-gorevlerim', 'projeler.gorev-kontrol'],
};
