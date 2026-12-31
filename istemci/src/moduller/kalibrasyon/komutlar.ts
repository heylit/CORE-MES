import type { Komut } from '../../ortak/rota/komutlar.ts';
import { ALETLER_YOLU, TURLER_YOLU } from './yollar.ts';

// Ctrl K komutları (kart #1243): komut ekranın formunu açar, kaydı form yazar (1230 a). Aletin kalibrasyon formu genel
// aramada aletin numarası tam yazılınca ilk satırdır (sunucu `arama/servis.ts`).
export const komutlar: readonly Komut[] = [
  {
    anahtar: 'kalibrasyon-yeni-alet', sira: 10, baslik: 'Yeni ölçü aleti', aciklama: 'Kalite Merkezi, Ölçü aletleri: alet ekleme formunu açar.',
    sozcukler: ['kalibrasyon', 'alet ekle', 'mikrometre', 'kumpas'], simge: 'plus', yol: `${ALETLER_YOLU}?yeni=1`, islem: 'kalibrasyon.yaz',
  },
  {
    anahtar: 'kalibrasyon-yeni-tur', sira: 20, baslik: 'Yeni ölçü aleti türü', aciklama: 'Kalite Merkezi, Ölçü aletleri: tür ekleme formunu açar.',
    sozcukler: ['kalibrasyon', 'tür ekle'], simge: 'list', yol: `${TURLER_YOLU}?yeni=1`, islem: 'kalibrasyon.yaz',
  },
  {
    anahtar: 'kalibrasyon-kaydet', sira: 30, baslik: 'Kalibrasyon kaydet', aciklama: 'Kalite Merkezi, Ölçü aletleri: aleti seçin, kalibrasyon sonucunu girin.',
    sozcukler: ['kalibrasyondan döndü', 'sertifika'], simge: 'ruler', yol: ALETLER_YOLU, islem: 'kalibrasyon.yaz',
  },
];
