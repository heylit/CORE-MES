import type { SayfaTanimi } from '../sayfa-tanimi.ts';

// Malzeme 360'ın içeriği malzeme kartındadır; adres eski yer imleri için kartın sayfasına yönlenir. İşlem kartta beklenen siparişleri,
// son partileri ve gideceği işleri açar; fiyat ayrıca finans.oku ister. Alan roller `kurulum/yetki-matrisi.md`'dedir.
export const MALZEME_IZI_SAYFALARI = [
  { yol: '/malzeme-izi', islem: 'sayfa.malzeme-izi', baslik: 'Malzeme kartı: gelecek ve partiler', simge: 'pallet', grup: 'Stok', sira: 30, menudeGizli: true },
] as const satisfies readonly SayfaTanimi[];
