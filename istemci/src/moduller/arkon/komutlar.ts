import type { Komut } from '../../ortak/rota/komutlar.ts';

// Ctrl K ve widget paneli komutları (kart 5371). "Makineye ver" işi değiştiren ucun işlemini ister: sayfayı yalnız okuyana çizilmez.
export const komutlar: readonly Komut[] = [
  { anahtar: 'arkon-uretim', sira: 10, baslik: 'Üretimi aç', aciklama: 'Makinelerin ve işlerin durumunu açar.', sozcukler: ['atölye', 'makineler'], simge: 'cpu', yol: '/arkon/uretim', islem: 'arkon.planlama', veya: ['arkon.hazirlik', 'arkon.kalite', 'arkon.amir', 'arkon.bakim', 'arkon.yonetici', 'sayfa.kuyruk'], kisa: 'Üretim' },
  { anahtar: 'arkon-makineye-ver', sira: 20, baslik: 'İşi makineye ver', aciklama: 'Üretim kuyruğunda işi başka makineye ya da kişiye verin.', sozcukler: ['kuyruk', 'istasyon', 'atama'], simge: 'gantt', yol: '/arkon/uretim', islem: 'arkon.kuyruk-ata', kisa: 'Makineye ver' },
  { anahtar: 'arkon-hazirlik-bekleyen', sira: 30, baslik: 'Hazırlık bekleyen işler', aciklama: 'Çizim, takım ve program hazırlığı bekleyen işleri açar.', sozcukler: ['ayar', 'takım', 'program'], simge: 'layers', yol: '/arkon/uretim?bolum=tablo&sutunlar=hazirlik', islem: 'arkon.hazirlik', veya: ['arkon.amir', 'arkon.yonetici'], kisa: 'Hazırlık' },
];
