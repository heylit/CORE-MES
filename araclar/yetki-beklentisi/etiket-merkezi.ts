import type { RolParcasi } from './tur.ts';

// Etiket merkezi (`etiket-merkezi`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const ETIKET_MERKEZI: RolParcasi = {
  depo: ['etiket-merkezi.bas', 'etiket-merkezi.oku', 'sayfa.etiket-merkezi'],
  genel_mudur: ['etiket-merkezi.bas', 'etiket-merkezi.oku', 'etiket-merkezi.sablon-yaz', 'etiket-merkezi.yazici-yaz', 'sayfa.etiket-merkezi'],
  genel_mudur_yardimcisi: [
    'etiket-merkezi.bas', 'etiket-merkezi.oku', 'etiket-merkezi.sablon-yaz', 'etiket-merkezi.yazici-yaz', 'sayfa.etiket-merkezi',
  ],
  kalite: ['etiket-merkezi.bas', 'etiket-merkezi.oku', 'sayfa.etiket-merkezi'],
  mudur: ['etiket-merkezi.bas', 'etiket-merkezi.oku', 'etiket-merkezi.sablon-yaz', 'etiket-merkezi.yazici-yaz', 'sayfa.etiket-merkezi'],
  // 4404 tur 3 a: operatör teslimde malzeme etiketini basar; sayfa ve okuma yok.
  operator: ['etiket-merkezi.bas'],
  planlama_muduru: ['etiket-merkezi.bas', 'etiket-merkezi.oku', 'sayfa.etiket-merkezi'],
  planlama_proje: ['etiket-merkezi.bas', 'etiket-merkezi.oku', 'sayfa.etiket-merkezi'],
  uretim_muduru: ['etiket-merkezi.bas', 'etiket-merkezi.oku', 'sayfa.etiket-merkezi'],
  vardiya_sorumlusu: ['etiket-merkezi.bas', 'etiket-merkezi.oku', 'sayfa.etiket-merkezi'],
};
