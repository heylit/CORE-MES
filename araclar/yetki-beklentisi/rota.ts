import type { RolParcasi } from './tur.ts';

// Rota (`rota`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
// 3165 a: rota.yaz beş eyleme bölündü; eski işlem ayrı kartla kalkana dek satırda kalır.
export const ROTA: RolParcasi = {
  cam: ['rota.talimat-yaz', 'sayfa.emirler', 'sayfa.rota'],
  genel_mudur: ['rota.emre-kopyala', 'rota.onayla', 'sayfa.emirler', 'sayfa.rota'],
  genel_mudur_yardimcisi: ['rota.emre-kopyala', 'rota.onayla', 'sayfa.emirler', 'sayfa.rota'],
  kalite: ['rota.sartname-yayinla', 'rota.sartname-yaz', 'sayfa.emirler', 'sayfa.rota'],
  mudur: ['rota.emre-kopyala', 'rota.onayla', 'sayfa.emirler', 'sayfa.rota'],
  muhasebe_finans: ['sayfa.emirler'],
  planlama_muduru: [
    'rota.emre-kopyala', 'rota.onayla', 'rota.sartname-yayinla', 'rota.sartname-yaz', 'rota.talimat-yaz', 'rota.yaz', 'rota.revizyon-yaz',
    'rota.onaya-gonder', 'rota.sablon-yaz', 'rota.taslak-ac', 'rota.sure-kabul', 'sayfa.emirler', 'sayfa.rota',
  ],
  planlama_proje: [
    'rota.emre-kopyala', 'rota.sartname-yayinla', 'rota.sartname-yaz', 'rota.talimat-yaz', 'rota.yaz', 'rota.revizyon-yaz', 'rota.onaya-gonder',
    'rota.sablon-yaz', 'rota.taslak-ac', 'rota.sure-kabul', 'sayfa.emirler', 'sayfa.rota',
  ],
  proses_muhendisi: [
    'rota.onaya-gonder', 'rota.revizyon-yaz', 'rota.sablon-yaz', 'rota.sartname-yaz', 'rota.sure-kabul', 'rota.talimat-yaz', 'rota.taslak-ac',
    'sayfa.rota',
  ],
  uretim_muduru: ['rota.emre-kopyala', 'sayfa.emirler', 'sayfa.rota'],
};
