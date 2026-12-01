import type { HizliIs } from '../../ortak/rota/hizli-isler.ts';

export const hizliIsler: readonly HizliIs[] = [
  { anahtar: 'sevkiyat-gunluk', sira: 10, baslik: 'Sevke hazır ürün var', aciklama: 'Sevk planı: bekleyenleri araca ve rotaya yerleştirin.', simge: 'truck', yol: '/sevkiyat', islem: 'sevkiyat.plan-yaz' },
];
