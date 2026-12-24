import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

export const BELGE_MERKEZI_SAYFALARI = [
  { yol: '/cizimler', islem: 'sayfa.cizimler', baslik: 'Çizim Merkezi', simge: 'fit', grup: 'Tanımlar', sira: 50 },
] as const satisfies readonly SayfaTanimi[];

// Başlıksız grup tektir (kabuk grubu başlığıyla anahtarlar). Bölümler belge türüdür; hepsi sayfayı gören herkese açıktır, yazma ayrıca `belge-merkezi.yaz` ister. Sayaç belge sayısıdır.
export const BELGE_MERKEZI_IKINCI_MENU = {
  kok: '/cizimler',
  baslik: 'Çizim Merkezi',
  simge: 'fit',
  sayacUcu: '/cizimler/menu-sayaclari',
  gruplar: [
    { maddeler: [
      { anahtar: 'tumu', baslik: 'Tüm belgeler', yol: '/cizimler', simge: 'list', islem: 'sayfa.cizimler' },
      // CNC Kurulum Motoru'nun makineleri burada istasyonla eşleştirilir (ekranı cnc-kurulum modülündedir); eşleştirme yazmadır.
      { anahtar: 'cnc-makineleri', baslik: 'CNC makineleri', yol: '/cizimler/cnc-makineleri', simge: 'rotate', islem: 'belge-merkezi.yaz' },
    ] },
    { baslik: 'Türler', maddeler: [
      { anahtar: 'teknik-resim', baslik: 'Teknik resimler', yol: '/cizimler/teknik-resim', simge: 'ruler', islem: 'sayfa.cizimler' },
      { anahtar: 'model-3b', baslik: '3B modeller', yol: '/cizimler/3b-model', simge: 'cube', islem: 'sayfa.cizimler' },
      { anahtar: 'fotograf', baslik: 'Fotoğraflar', yol: '/cizimler/fotograf', simge: 'camera', islem: 'sayfa.cizimler' },
      // Az kullanılan türler tek maddededir; ekranda türe göre sekmelidir. İrsaliye mal kabulden eklenir ve kaldırılır (3055 a+b), burada listelenir ve aranır.
      { anahtar: 'digerleri', baslik: 'Diğer belgeler', yol: '/cizimler/digerleri', simge: 'layers', islem: 'sayfa.cizimler' },
    ] },
    // En az açılan madde sondadır: dar ikinci menüde kesilen o olur.
    { baslik: 'Arşiv', maddeler: [{ anahtar: 'arsiv', baslik: 'Arşiv', yol: '/cizimler/arsiv', simge: 'lock', islem: 'sayfa.cizimler' }] },
  ],
} as const satisfies IkinciMenuTanimi;
