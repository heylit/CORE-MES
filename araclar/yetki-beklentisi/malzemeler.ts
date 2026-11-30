import type { RolParcasi } from './tur.ts';

// Malzeme kataloğu (`malzemeler`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const MALZEMELER: RolParcasi = {
  cam: ['malzemeler.yaz', 'sayfa.malzemeler'],
  depo: ['malzemeler.yaz', 'sayfa.malzemeler'],
  genel_mudur: ['malzemeler.onayla', 'malzemeler.tanim-yaz', 'malzemeler.yaz', 'sayfa.malzemeler'],
  genel_mudur_yardimcisi: ['malzemeler.onayla', 'malzemeler.tanim-yaz', 'malzemeler.yaz', 'sayfa.malzemeler'],
  kalite: ['malzemeler.onayla', 'malzemeler.yaz', 'sayfa.malzemeler'],
  mudur: ['malzemeler.onayla', 'malzemeler.tanim-yaz', 'malzemeler.yaz', 'sayfa.malzemeler'],
  planlama_muduru: ['malzemeler.tanim-yaz', 'malzemeler.yaz', 'sayfa.malzemeler'],
  planlama_proje: ['malzemeler.tanim-yaz', 'malzemeler.yaz', 'sayfa.malzemeler'],
  proses_muhendisi: ['sayfa.malzemeler'],
  satin_alma: ['malzemeler.yaz', 'sayfa.malzemeler'],
  satin_alma_muduru: ['malzemeler.yaz', 'sayfa.malzemeler'],
  uretim_muduru: ['sayfa.malzemeler'],
};
