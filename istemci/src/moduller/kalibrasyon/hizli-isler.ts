import type { HizliIs } from '../../ortak/rota/hizli-isler.ts';
import { ALETLER_YOLU } from './yollar.ts';

export const hizliIsler: readonly HizliIs[] = [
  { anahtar: 'kalibrasyon-alet', sira: 10, baslik: 'Ölçü aleti kalibrasyondan döndü', aciklama: 'Kalite Merkezi, Ölçü aletleri: kalibrasyon tarihini ve sonucunu girin.', simge: 'ruler', yol: ALETLER_YOLU, islem: 'kalibrasyon.yaz' },
];
