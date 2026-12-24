import type { RolParcasi } from './tur.ts';

// Stok (`stok`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const STOK: RolParcasi = {
  bakim: ['sayfa.stok', 'stok.istek'],
  cam: ['stok.istek'],
  depo: [
    'sayfa.stok', 'stok.cikis', 'stok.giris', 'stok.istek', 'stok.malzeme-fisi-gonder', 'stok.sayim', 'stok.statu-degistir', 'stok.tanim',
    'stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz', 'stok.malzeme-ayari', 'stok.toplama', 'stok.transfer',
  ],
  genel_mudur: [
    'sayfa.stok', 'stok.cikis', 'stok.eksi-onayla', 'stok.geri-al', 'stok.giris', 'stok.istek', 'stok.sayim', 'stok.sayim-onayla', 'stok.skt-onayla',
    'stok.statu-degistir', 'stok.tanim', 'stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz', 'stok.malzeme-ayari', 'stok.toplama', 'stok.transfer',
    'stok.artan-ver',
  ],
  genel_mudur_yardimcisi: [
    'sayfa.stok', 'stok.cikis', 'stok.eksi-onayla', 'stok.geri-al', 'stok.giris', 'stok.istek', 'stok.sayim', 'stok.sayim-onayla', 'stok.skt-onayla',
    'stok.statu-degistir', 'stok.tanim', 'stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz', 'stok.malzeme-ayari', 'stok.toplama', 'stok.transfer',
    'stok.artan-ver',
  ],
  idari_isler: ['stok.istek'],
  insan_kaynaklari: ['stok.istek'],
  kalite: ['sayfa.stok', 'stok.istek'],
  markalama_gorevlisi: ['stok.istek'],
  mudur: [
    'sayfa.stok', 'stok.cikis', 'stok.eksi-onayla', 'stok.geri-al', 'stok.giris', 'stok.istek', 'stok.sayim', 'stok.sayim-onayla', 'stok.skt-onayla',
    'stok.statu-degistir', 'stok.tanim', 'stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz', 'stok.malzeme-ayari', 'stok.toplama', 'stok.transfer',
    'stok.artan-ver',
  ],
  muhasebe_finans: ['sayfa.stok', 'stok.istek'],
  operator: ['stok.istek'],
  planlama_muduru: ['sayfa.stok', 'stok.istek', 'stok.toplama', 'stok.fason-donus', 'stok.artan-ver'],
  planlama_proje: ['sayfa.stok', 'stok.istek', 'stok.toplama', 'stok.fason-donus', 'stok.artan-ver'],
  proses_muhendisi: ['stok.istek'],
  satin_alma: ['sayfa.stok', 'stok.istek'],
  satin_alma_muduru: ['sayfa.stok', 'stok.istek'],
  satis: ['stok.istek'],
  sevkiyat: ['sayfa.stok', 'stok.cikis', 'stok.istek'],
  takimhane_operatoru: ['sayfa.stok'],
  uretim_muduru: ['sayfa.stok', 'stok.istek', 'stok.fason-donus', 'stok.artan-ver'],
  vardiya_sorumlusu: ['stok.istek'],
};
