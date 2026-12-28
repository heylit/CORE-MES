import type { Komut } from '../../ortak/rota/komutlar.ts';

// Ctrl K genel komutları (kart 1234, 1230 a): her biri stoğun mevcut ekranını açar; yazma ve onay o ekrandadır.
// İşlem ve yol ikinci menü maddesiyle aynıdır: maddeyi göremeyen komutu da görmez.
export const komutlar: readonly Komut[] = [
  { anahtar: 'stok-mal-kabul', sira: 10, baslik: 'Mal kabul yap', aciklama: 'Gelen malzemeyi sayarak stoğa alın.', sozcukler: ['giriş', 'irsaliye', 'teslim al'], simge: 'truck', yol: '/stok?pencere=mal-kabul', islem: 'stok.giris', kisa: 'Mal kabul', sayac: { kaynak: 'satin-alma-mal-kabul-is', kalem: 'mal-kabul' } },
  { anahtar: 'stok-tasi', sira: 20, baslik: 'Malzeme taşı', aciklama: 'Sepete ekleyip başka konuma ya da istasyona taşıyın.', sozcukler: ['sepet', 'transfer', 'teslim'], simge: 'box', yol: '/stok?pencere=transfer', islem: 'stok.transfer', kisa: 'Malzeme taşı' },
  { anahtar: 'stok-hazirlik', sira: 40, baslik: 'Malzeme isteklerini hazırla', aciklama: 'Bekleyen istekleri ve toplama listelerini açın.', sozcukler: ['toplama', 'istek', 'liste'], simge: 'list', yol: '/stok?pencere=istekler', islem: 'stok.transfer', veya: ['stok.toplama'], kisa: 'İstek hazırla', sayac: { kaynak: 'stok-istek-is', kalem: 'istek' } },
  { anahtar: 'stok-sayim', sira: 50, baslik: 'Sayım yap', aciklama: 'Süresi gelen konumları sayın.', sozcukler: ['stok sayımı', 'konum'], simge: 'target', yol: '/stok?pencere=sayim', islem: 'stok.sayim', kisa: 'Sayım', sayac: { kaynak: 'stok-sayim-is', kalem: 'sayim' } },
];
