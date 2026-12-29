import type { Komut } from '../../ortak/rota/komutlar.ts';

// Ctrl K ve widget paneli komutları (kart 5371): Planlama'nın ekranını açar; plan o ekranda değişir. İşlem menü maddesininkidir.
export const komutlar: readonly Komut[] = [
  { anahtar: 'plan-sirasi', sira: 10, baslik: 'Plan sırasını aç', aciklama: 'Planlama Kokpiti: işlerin tezgâhlardaki sırası.', sozcukler: ['kokpit', 'çizelge'], simge: 'gantt', yol: '/plan', islem: 'plan.planlama-oku', kisa: 'Plan sırası' },
  { anahtar: 'plan-siparisler', sira: 20, baslik: 'Planlanacak satış siparişleri', aciklama: 'Satış siparişlerini plan durumlarıyla açar.', sozcukler: ['termin'], simge: 'list', yol: '/plan/siparisler', islem: 'plan.planlama-oku', kisa: 'Siparişler' },
  { anahtar: 'plan-malzeme', sira: 30, baslik: 'Malzemesi eksik işler', aciklama: 'Planın malzeme ihtiyacını ve fasondaki işleri açar.', sozcukler: ['malzeme ihtiyacı', 'fason'], simge: 'box', yol: '/plan/malzeme', islem: 'plan.planlama-oku', kisa: 'Eksik malzeme', sayac: { kaynak: 'stok-eksik-emir-is', kalem: 'eksik-emir' } },
  { anahtar: 'plan-kapasite', sira: 40, baslik: 'Kapasiteyi aç', aciklama: 'Tezgâh doluluğunu ve ek mesaiyi açar.', sozcukler: ['doluluk', 'ek mesai'], simge: 'gauge', yol: '/plan/kapasite', islem: 'plan.planlama-oku', kisa: 'Kapasite' },
  { anahtar: 'plan-urun-kapasitesi', sira: 50, baslik: 'Ürün kapasite planını aç', aciklama: 'Ürünün bütün rotası on iki ay yetişiyor mu.', sozcukler: ['darboğaz', 'aylık kapasite', 'yetişir mi'], simge: 'chart', yol: '/plan/urun-kapasitesi', islem: 'plan.planlama-oku', kisa: 'Ürün planı' },
];
