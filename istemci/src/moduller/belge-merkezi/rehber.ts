import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/cizimler',
    ozet: 'Teknik resim, 3B model, sertifika ve raporları revizyonlarıyla saklar; belgeler malzemeye ve makineye bağlanır.',
    nasil: [
      'Üstteki düğmeyle türe bakın: Teknik resim, 3B model, Fotoğraf, Diğer, Arşiv. "Diğer" seçilince belge türü de seçilir.',
      'Aramaya stok kodu, malzeme adı, belge adı ya da resim no yazın; parçanın bütün belgeleri gelir.',
      'Sütun başlığındaki süzgeçten malzeme, kişi, revizyon ya da tür seçin; kişi açanı, düzenleyeni ve son dosyayı yükleyeni bulur.',
      '"Yeni belge" ile tür, belge adı ve dosyayı seçip "Yükle"ye basın.',
      'Belgeyi açın: "Yeni revizyon", "Arşivle"; revizyon satırında "Görüntüle", "İndir", "Yayınla".',
      '"Bağlı kayıtlar" bölümünde "Malzemeye bağla"; 3B modelde "Makineyle eşleştir".',
      'STEP ya da IGES modelde "Ölç"e basıp bir yere tıklayın: çap, boy; ikinci yere tıklayınca aradaki ölçü.',
    ],
    sinirlar: [
      'Yükleme çizim yazma, yayınlama ayrı yayın yetkisi ister.',
      'Yalnız taslak revizyon silinir; arşivdeki belge değişmez.',
      'Teknik resimde pdf ya da görsel, 3B modelde step, stl, iges, glb, gltf yüklenir.',
    ],
    sozcukler: ['çizim', 'resim', 'teknik resim', 'model', 'revizyon', 'sertifika', 'pdf'],
  },
];
