import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/recete-rota',
    ozet: 'Ürün reçetelerini, rotaları, süreleri ve kaynakları tanımlar; üretim emirlerini açar ve planlar.',
    nasil: [
      'Rota açmak için üstteki kutudan ürünü seçin, operasyonu süresiyle yazıp Enter\'a basın: "TRN 30 6" (30 dk hazırlık, parça başına 6 dk). Dışarıda yapılan: "ISI fason 5" (5 gün); firma belli değilse boş kalır.',
      'İlk operasyonun kartında "+ Giren" ile ham maddeyi ekleyin, "Onaya gönder"e dokunun. Başka bir yetkili "Onayla" der; rota yürürlüğe girer.',
      '"Üretim emri oluştur" ile emir açın; "Plana al" ile planlayıp "Kanban"da izleyin.',
    ],
    sinirlar: [
      'Kaydetmek reçete ve rota yazma yetkisi ister; yetkisi olmayanın değişikliği kaydedilmez.',
      'Onaylanan revizyon yürürlüğe girer, önceki arşivlenir.',
      'Başkası aynı kaydı değiştirdiyse üstüne yazılmaz.',
    ],
    sozcukler: ['reçete', 'rota', 'operasyon', 'süre', 'üretim emri aç', 'plan', 'kanban', 'emir aç'],
  },
];
