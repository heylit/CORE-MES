import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/sevkiyat',
    ozet: 'Sevkiyat satın almayla aynı sırayla ilerler: Sevkiyat işleri (harita, araçlar ve bütün işler; araca ver, onayla), Yükleme (depo), Teslim (sürücü). Hafta, günleri ve günün planını gösterir.',
    nasil: [
      '"Sevkiyat işleri"nde işin yanındaki "Araca ver" ile aracı seçin ya da "Araçlara dağıt" ile bekleyenlerin hepsini araçlara yerleştirin; aracın durakları haritanın yanında açılır.',
      'Siparişsiz iş (malzeme alma, evrak, araç bakımı) için "Yeni iş"i açın; kayıtlı olmayan adres de yazılabilir.',
      'Araca şoför seçin, "Bu aracı onayla" deyin; araç çıkınca "Yola çıktı", dönünce "Döndü, sonucu gir" ile bütün sonuçları tek pencerede yazın.',
      '"Hafta"da günleri görün; güne basınca o günün planı açılır.',
      'Depo, onaylı planı "Yükleme"de durak durak yükler; terminaldeki Yükle sekmesi aynı listedir.',
      'Noktalar, araçlar, kontrol listesi ve tek seferlik güzergâh için rota hesabı "Diğer" menüsündedir.',
      'İl dışındaki yere fabrikadan km ve süreyi "Noktalar"da bir kez yazın; haritada "Türkiye" bütün ülkeyi gösterir.',
    ],
    sinirlar: [
      'İş girme, planlama, onaylama ve tanım düzenleme ayrı yetkilerdir.',
      'Onaylı araca iş eklenmez; yoldaki ya da tamamlanmış iş değiştirilemez.',
      '"Yapılamadı" seçilen iş ertesi günün havuzuna geçer.',
    ],
    sozcukler: ['sevk', 'sevk talebi', 'yükleme', 'araç', 'şoför', 'teslimat', 'güzergah', 'rota'],
  },
];
