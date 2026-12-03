import type { RolParcasi } from './tur.ts';

// Belge Merkezi (`belge-merkezi`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const BELGE_MERKEZI: RolParcasi = {
  cam: ['belge-merkezi.oku', 'belge-merkezi.yaz', 'sayfa.cizimler'],
  genel_mudur: ['belge-merkezi.oku', 'sayfa.cizimler'],
  genel_mudur_yardimcisi: ['belge-merkezi.oku', 'sayfa.cizimler'],
  kalite: ['belge-merkezi.oku', 'belge-merkezi.yayinla', 'sayfa.cizimler'],
  mudur: ['belge-merkezi.oku', 'sayfa.cizimler'],
  planlama_muduru: ['belge-merkezi.oku', 'belge-merkezi.yayinla', 'belge-merkezi.yaz', 'sayfa.cizimler'],
  planlama_proje: ['belge-merkezi.oku', 'belge-merkezi.yayinla', 'belge-merkezi.yaz', 'sayfa.cizimler'],
  proses_muhendisi: ['belge-merkezi.oku', 'sayfa.cizimler'],
  // 4184-2 madde 2 a: satın alma örtü katmanı için çizimi görür (3571 a daraldı).
  satin_alma: ['belge-merkezi.oku', 'sayfa.cizimler'],
  satin_alma_muduru: ['belge-merkezi.oku', 'sayfa.cizimler'],
};
