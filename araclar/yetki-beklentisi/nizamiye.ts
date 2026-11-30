import type { RolParcasi } from './tur.ts';

// Güvenlik ve karşılama (`nizamiye`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const NIZAMIYE: RolParcasi = {
  genel_mudur: ['nizamiye.kart-yonet', 'nizamiye.oku', 'sayfa.nizamiye'],
  genel_mudur_yardimcisi: ['nizamiye.kart-yonet', 'nizamiye.oku', 'sayfa.nizamiye'],
  guvenlik_gorevlisi: ['nizamiye.oku', 'nizamiye.yaz', 'sayfa.nizamiye'],
  idari_isler: ['nizamiye.kart-yonet', 'nizamiye.oku', 'nizamiye.yaz', 'sayfa.nizamiye'],
  insan_kaynaklari: ['nizamiye.pdks-aktar'],
  mudur: ['nizamiye.kart-yonet', 'nizamiye.oku', 'sayfa.nizamiye'],
};
