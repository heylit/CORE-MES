import type { RolParcasi } from './tur.ts';

// Belge Merkezi (`belge-merkezi`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
// 4886 D4a (Soru Merkezi, 24.12): prosedür ve talimatı formları okuyan herkes okur, müdürler ve kalite hazırlar, yalnız Genel Müdür Yardımcısı yayımlar.
export const BELGE_MERKEZI: RolParcasi = {
  bakim: ['belge-merkezi.yonetim-oku'],
  cam: ['belge-merkezi.oku', 'belge-merkezi.yaz', 'sayfa.cizimler', 'belge-merkezi.yonetim-oku'],
  depo: ['belge-merkezi.yonetim-oku'],
  genel_mudur: ['belge-merkezi.oku', 'sayfa.cizimler', 'belge-merkezi.yonetim-oku', 'belge-merkezi.yonetim-yaz'],
  genel_mudur_yardimcisi: ['belge-merkezi.oku', 'sayfa.cizimler', 'belge-merkezi.yonetim-oku', 'belge-merkezi.yonetim-yaz', 'belge-merkezi.yonetim-yayimla'],
  guvenlik_gorevlisi: ['belge-merkezi.yonetim-oku'],
  idari_isler: ['belge-merkezi.yonetim-oku'],
  insan_kaynaklari: ['belge-merkezi.yonetim-oku'],
  kalite: ['belge-merkezi.oku', 'belge-merkezi.yayinla', 'sayfa.cizimler', 'belge-merkezi.yonetim-oku', 'belge-merkezi.yonetim-yaz'],
  markalama_gorevlisi: ['belge-merkezi.yonetim-oku'],
  mudur: ['belge-merkezi.oku', 'sayfa.cizimler', 'belge-merkezi.yonetim-oku', 'belge-merkezi.yonetim-yaz'],
  muhasebe_finans: ['belge-merkezi.yonetim-oku'],
  operator: ['belge-merkezi.yonetim-oku'],
  planlama_muduru: ['belge-merkezi.oku', 'belge-merkezi.yayinla', 'belge-merkezi.yaz', 'sayfa.cizimler', 'belge-merkezi.yonetim-oku', 'belge-merkezi.yonetim-yaz'],
  planlama_proje: ['belge-merkezi.oku', 'belge-merkezi.yayinla', 'belge-merkezi.yaz', 'sayfa.cizimler', 'belge-merkezi.yonetim-oku'],
  proses_muhendisi: ['belge-merkezi.oku', 'sayfa.cizimler', 'belge-merkezi.yonetim-oku'],
  // 4184-2 madde 2 a: satın alma örtü katmanı için çizimi görür (3571 a daraldı).
  satin_alma: ['belge-merkezi.oku', 'sayfa.cizimler', 'belge-merkezi.yonetim-oku'],
  satin_alma_muduru: ['belge-merkezi.oku', 'sayfa.cizimler', 'belge-merkezi.yonetim-oku', 'belge-merkezi.yonetim-yaz'],
  satis: ['belge-merkezi.yonetim-oku'],
  sevkiyat: ['belge-merkezi.yonetim-oku'],
  takimhane_operatoru: ['belge-merkezi.yonetim-oku'],
  uretim_muduru: ['belge-merkezi.yonetim-oku', 'belge-merkezi.yonetim-yaz'],
  vardiya_sorumlusu: ['belge-merkezi.yonetim-oku'],
};
