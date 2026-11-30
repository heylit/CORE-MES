import type { RolParcasi } from './tur.ts';

// Sevkiyat (`sevkiyat`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const SEVKIYAT: RolParcasi = {
  cam: ['sayfa.sevkiyat', 'sevkiyat.oku'],
  depo: ['sayfa.sevkiyat', 'sevkiyat.is-yaz', 'sevkiyat.oku', 'sevkiyat.onayla', 'sevkiyat.plan-yaz', 'sevkiyat.tanim-yaz'],
  genel_mudur: ['sayfa.sevkiyat', 'sevkiyat.oku'],
  genel_mudur_yardimcisi: ['sayfa.sevkiyat', 'sevkiyat.oku'],
  idari_isler: ['sayfa.sevkiyat', 'sevkiyat.oku'],
  insan_kaynaklari: ['sayfa.sevkiyat', 'sevkiyat.oku'],
  kalite: ['sayfa.sevkiyat', 'sevkiyat.oku'],
  mudur: ['sayfa.sevkiyat', 'sevkiyat.oku'],
  muhasebe_finans: ['sayfa.sevkiyat', 'sevkiyat.oku'],
  planlama_muduru: ['sayfa.sevkiyat', 'sevkiyat.is-yaz', 'sevkiyat.oku', 'sevkiyat.plan-yaz'],
  planlama_proje: ['sayfa.sevkiyat', 'sevkiyat.is-yaz', 'sevkiyat.oku', 'sevkiyat.plan-yaz'],
  satin_alma: ['sayfa.sevkiyat', 'sevkiyat.oku'],
  satin_alma_muduru: ['sayfa.sevkiyat', 'sevkiyat.oku'],
  satis: ['sevkiyat.oku'],
  sevkiyat: ['sayfa.sevkiyat', 'sevkiyat.is-yaz', 'sevkiyat.oku', 'sevkiyat.onayla', 'sevkiyat.plan-yaz', 'sevkiyat.tanim-yaz'],
};
