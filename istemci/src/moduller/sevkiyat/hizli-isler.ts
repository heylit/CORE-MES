import type { HizliIs } from '../../ortak/rota/hizli-isler.ts';

export const hizliIsler: readonly HizliIs[] = [
  { anahtar: 'sevkiyat-gunluk', sira: 10, baslik: 'Sevke hazır ürün var', aciklama: 'Sevkiyat işleri: bekleyenleri araca verin ya da araçlara dağıtın.', simge: 'truck', yol: '/sevkiyat', islem: 'sevkiyat.plan-yaz' },
];
