import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/malzemeler',
    ozet: 'Her malzeme ve hizmet için tek kart tutar; kartlar aranır, açılır, onaylanır ve etiketlenir.',
    nasil: [
      '"Katalog"da malzemeyi yazdığınız gibi arayın; kart varsa onu kullanın. Aynı arama Logo\'ya da bakar; "Logo\'da aranmadı" yazıyorsa ayar kapalıdır, yöneticiye "Logo bağlantısı" ile "Logo: malzeme araması"nı açtırın.',
      'Logo\'da bulunan kartı "CORE\'a al" ile taslak açın; sonra kartta "Tamamla"ya basıp eksiklerini doldurun.',
      'Kart açılınca üstteki sayılar stoğu, işlere ayrılanı ve geleni gösterir; sayıya basınca ayrıntısı açılır.',
      '"Stok ve ihtiyaç" sekmesindeki "Gidecek", malzemenin verileceği açık işleri ve toplam eksiği gösterir.',
      'Kart hiçbir yerde yoksa "Yeni malzeme"ye basın; bilgileri kontrol edip kaydedin, kart onaya gider. Onay ayarı kapalıysa onaya gitmeden aktif olur.',
      'Mamulde teknik resim no, revizyon, müşteri parça no ve yerlilik oranını yazın; 3B modeli (STEP, IGES) ve PDF\'i "Çizimler"den ekleyin. Dosya eklenemezse kart yine kaydedilir, dosyayı sonra karttan eklersiniz.',
      'Çok malzeme için "Toplu ekle"yi açın, Excel satırlarını tabloya yapıştırın; "Taslağa kaydet", sonra "Onaya gönder".',
      'Değişiklik için "Düzenle"; tekrar açılmış kart için "Birleştir", kullanılmayan kart için üç nokta menüsünden "Pasife al".',
      'Ayrıntılı anlatım "Ayarlar"daki "Kılavuz" sekmesindedir.',
    ],
    sinirlar: [
      'Kart açmak ve onaylamak ayrı yetkilerdir; dört göz ayarı açıkken gönderen kendi kartını onaylayamaz.',
      'Kart silinmez, pasife alınır; kod hiç değişmez.',
      'Alış fiyatları finans yetkisiyle, işlerin ihtiyacı ve eksik Planlama yetkisiyle görünür.',
    ],
    sozcukler: ['malzeme', 'hizmet', 'kart', 'katalog', 'hammadde', 'kod', '360', 'stok', 'lot', 'sipariş', 'fiyat'],
  },
];
