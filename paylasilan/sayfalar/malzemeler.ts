import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

export const MALZEMELER_SAYFALARI = [
  { yol: '/malzemeler', islem: 'sayfa.malzemeler', baslik: 'Malzeme Kataloğu', simge: 'tag', grup: 'Stok', sira: 20 },
] as const satisfies readonly SayfaTanimi[];

// Maddeler modülün bölümleridir; anahtar prototipin görünüm adıdır (`setView`). Kök katalogdur: salt okuyan da açar. Madde işlemi yalnız
// görünürlüktür; yeni kartı yalnız yazabilen görür.
export const MALZEMELER_IKINCI_MENU = {
  kok: '/malzemeler',
  baslik: 'Malzeme Kataloğu',
  simge: 'tag',
  cerceveli: true,
  gruplar: [
    // 4520 a: şeritte Katalog, İkame ve alternatifler, Ayarlar. Yeni kart katalogdaki "Yeni malzeme" düğmesiyle açılır; madde yolu, yetkisi ve
    // hızlı işteki yeri için kalır (gizli). Silinen kartlar, Logo gönderimi ve Kılavuz Ayarlar sayfasının bölümleridir.
    { maddeler: [
      { anahtar: 'new', baslik: 'Yeni kart', yol: '/malzemeler/yeni', simge: 'plus', islem: 'malzemeler.yaz', gizli: true },
      { anahtar: 'toplu', baslik: 'Toplu ekle', yol: '/malzemeler/toplu', simge: 'grid', islem: 'malzemeler.yaz', gizli: true,
        okur: ['/malzeme-katalogu-ayarlari', '/malzeme-katalogu-kartlari'] },
      { anahtar: 'cat', baslik: 'Katalog', yol: '/malzemeler', simge: 'list', islem: 'sayfa.malzemeler',
        okur: ['/malzeme-katalogu-ayarlari', '/malzeme-katalogu-kartlari', '/stok/malzeme-kart-bilgileri'] },
      { anahtar: 'alternatif', baslik: 'İkame ve alternatifler', yol: '/malzemeler/alternatifler', simge: 'layers', islem: 'sayfa.malzemeler',
        okur: ['/malzeme-alternatifleri'] },
      { anahtar: 'mayar', baslik: 'Ayarlar', yol: '/malzemeler/ayarlar', simge: 'gear', islem: 'sayfa.malzemeler', okur: ['/malzeme-arsivi'] },
    ] },
    // Eski adresler: açılınca Ayarlar'ın bölümüne (Şablonlar kataloğa) yönlenir; yer imleri ve hızlı işler kırılmaz.
    { baslik: 'Eski adresler', maddeler: [
      { anahtar: 'tpl', baslik: 'Şablonlar', yol: '/malzemeler/sablonlar', simge: 'grid', islem: 'sayfa.malzemeler', gizli: true },
      { anahtar: 'arsiv', baslik: 'Silinen kartlar', yol: '/malzemeler/arsiv', simge: 'box', islem: 'sayfa.malzemeler', okur: ['/malzeme-arsivi'], gizli: true },
      { anahtar: 'logo', baslik: 'Logo gönderimi', yol: '/malzemeler/logo', simge: 'upload', islem: 'sayfa.malzemeler', gizli: true },
      { anahtar: 'kilavuz', baslik: 'Kılavuz', yol: '/malzemeler/kilavuz', simge: 'eye', islem: 'sayfa.malzemeler', gizli: true },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
