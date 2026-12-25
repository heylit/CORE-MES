import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/sevkiyat',
    ozet: 'Sevkiyat satın almayla aynı sırayla ilerler: Sevkiyat işleri (bütün gidenler ve gelenler, kim istedi), Sevk planı (araca ver, onayla), Yükleme (depo), Teslim (sürücü).',
    nasil: [
      '"Sevkiyat işleri"nde işin yanındaki "Araca ver" ile aracı seçin ya da "Araçlara dağıt" ile bekleyenlerin hepsini araçlara yerleştirin; aracın durakları haritanın yanında açılır.',
      '"Sevk planı"nda günü seçin, gerekirse "Yeni iş" ile iş ekleyin.',
      '"Otomatik dağıt" ile işleri araçlara yerleştirin, sonra "Planı onayla".',
      'Yoldaki işi "Tamamlandı olarak kapat" ya da "Yapılamadı" ile kapatın.',
      'Depo, onaylı planı "Yükleme"de durak durak yükler; terminaldeki Yükle sekmesi aynı listedir.',
      'Tek seferlik güzergâh için "Rota hesapla"; nokta ve araçlar "Tanımlar"da.',
    ],
    sinirlar: [
      'İş girme, planlama, onaylama ve tanım düzenleme ayrı yetkilerdir.',
      'Onaylı planda yeni iş ve dağıtım kapalıdır; yoldaki ya da tamamlanmış iş değiştirilemez.',
      '"Yapılamadı" seçilen iş ertesi günün havuzuna geçer.',
    ],
    sozcukler: ['sevk', 'sevk talebi', 'yükleme', 'araç', 'şoför', 'teslimat', 'güzergah', 'rota'],
  },
];
