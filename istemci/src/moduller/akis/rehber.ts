import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/akis',
    ozet: 'Bir emrin mal kabulden sevke kadar her adımda ne kadar beklediğini ve işlendiğini gösterir.',
    nasil: [
      'Liste başlamış ve biten emirlerle açılır; "Hepsi" planlı, taslak ve iptal emirleri de gösterir.',
      '"Emir ya da ürün ara" kutusuna yazıp emri seçin.',
      'Üstteki kartları okuyun: Uçtan uca, Hammadde bekleme, Üretim akış süresi, Sevk bekleme, Akış verimi.',
      'Listede her emrin uçtan uca süresi, akış verimi ve "Süre nereye gitti" çubuğu görünür.',
      'Emre girince "Süre nereye gitti" bileşimine ve "Adımlar" çubuklarına bakın; kırmızı çerçeveli adım en uzun beklemedir, satıra basınca adımın sayıları açılır.',
      '"Zaman şeridi", "Statüde kalış" ve "Hammadde" tabloları ayrıntıyı verir.',
    ],
    sinirlar: [
      'Yalnız okur; burada kayıt değişmez.',
      'İşleme süresi makine çalışma kaydından okunur (OEE ile aynı); saat yazılmadan girilen üretimin süresi bilinmez, boş kalır.',
      'Süreler takvim saatiyle hesaplanır (gece ve hafta sonu dahil); soluk bölüm hâlâ sürüyor demektir.',
      'Taşıma süresi ayrı ölçülmez; adımlar arası beklemenin içindedir.',
      'Listedeki ölçü sütunları sıralanmaz; sayfada en çok 50 emir görünür.',
    ],
    sozcukler: ['lead time', 'cycle time', 'bekleme', 'süre', 'yolculuk'],
  },
];
