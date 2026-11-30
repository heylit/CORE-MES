import type { RolParcasi } from './tur.ts';

// CNC kurulum motoru (`cnc-kurulum`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const CNC_KURULUM: RolParcasi = {
  bakim: ['cnc-kurulum.oku', 'cnc-kurulum.takim-degistir', 'sayfa.cnc-kurulum'],
  cam: ['cnc-kurulum.oku', 'cnc-kurulum.takim-degistir', 'cnc-kurulum.yaz', 'sayfa.cnc-kurulum'],
  genel_mudur: ['cnc-kurulum.oku', 'cnc-kurulum.takim-degistir', 'cnc-kurulum.yaz', 'sayfa.cnc-kurulum'],
  genel_mudur_yardimcisi: ['cnc-kurulum.oku', 'cnc-kurulum.takim-degistir', 'cnc-kurulum.yaz', 'sayfa.cnc-kurulum'],
  kalite: ['cnc-kurulum.oku', 'sayfa.cnc-kurulum'],
  mudur: ['cnc-kurulum.oku', 'cnc-kurulum.takim-degistir', 'cnc-kurulum.yaz', 'sayfa.cnc-kurulum'],
  planlama_muduru: ['cnc-kurulum.oku', 'cnc-kurulum.yaz', 'sayfa.cnc-kurulum'],
  planlama_proje: ['cnc-kurulum.oku', 'cnc-kurulum.yaz', 'sayfa.cnc-kurulum'],
  proses_muhendisi: ['cnc-kurulum.oku', 'cnc-kurulum.yaz', 'sayfa.cnc-kurulum'],
  uretim_muduru: ['cnc-kurulum.hazirlik-onayla', 'cnc-kurulum.oku', 'cnc-kurulum.takim-degistir', 'cnc-kurulum.yaz', 'sayfa.cnc-kurulum'],
  vardiya_sorumlusu: ['cnc-kurulum.hazirlik-onayla', 'cnc-kurulum.oku', 'cnc-kurulum.takim-degistir', 'sayfa.cnc-kurulum'],
};
