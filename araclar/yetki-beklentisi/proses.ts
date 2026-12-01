import type { RolParcasi } from './tur.ts';

// Proses (`proses`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const PROSES: RolParcasi = {
  // 4099 a: Şartname ve talimatlar Proses menüsünde; sayfayı gören üç rol Proses'i salt okur.
  cam: ['proses.oku', 'sayfa.proses'],
  genel_mudur: ['proses.oku', 'sayfa.proses'],
  genel_mudur_yardimcisi: ['proses.oku', 'sayfa.proses'],
  // 3957-3 a: varsayılan SOP yazımı.
  kalite: ['proses.oku', 'proses.pfmea-yaz', 'proses.sop-yaz', 'sayfa.proses'],
  mudur: ['proses.oku', 'sayfa.proses'],
  // 3958-3 a: ön rota; 3993 a: planlama müdürü ön rotayı görmek için proses okuması alır.
  planlama_muduru: ['proses.oku', 'proses.on-rota-yaz', 'sayfa.proses'],
  planlama_proje: ['proses.oku', 'proses.on-rota-yaz', 'sayfa.proses'],
  proses_muhendisi: ['proses.oku', 'proses.nc-yaz', 'proses.on-rota-yaz', 'proses.pfmea-yaz', 'proses.sop-yaz', 'sayfa.proses'],
  uretim_muduru: ['proses.oku', 'proses.pfmea-yaz', 'proses.nc-yaz', 'proses.nc-onayla', 'proses.sop-onayla', 'sayfa.proses'],
};
