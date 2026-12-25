import type { HizliIs } from '../../ortak/rota/hizli-isler.ts';

export const hizliIsler: readonly HizliIs[] = [
  { anahtar: 'arkon-is-baslat', sira: 5, baslik: 'İşe başlıyorum', aciklama: 'Üretim Terminali: işi başlatın, sayın, bitirin.', simge: 'play', yol: '/uretim-terminali', islem: 'sayfa.uretim-terminali' },
  { anahtar: 'arkon-plan', sira: 10, baslik: 'Emirleri istasyonlara göndereceğim', aciklama: 'Plan kuyruğu: emirleri sıraya koyup istasyona verin.', simge: 'gantt', yol: '/arkon/uretim', islem: 'arkon.planlama', veya: ['arkon.hazirlik', 'arkon.amir', 'arkon.yonetici'] },
  { anahtar: 'arkon-hazirlik', sira: 20, baslik: 'Hazırlık bekleyen işler', aciklama: 'Üretim tablosunun hazırlık sütunları: çizim, takım ve program.', simge: 'layers', yol: '/arkon/uretim?bolum=tablo&sutunlar=hazirlik', islem: 'arkon.hazirlik', veya: ['arkon.planlama', 'arkon.yonetici'] },
  { anahtar: 'arkon-kalite', sira: 30, baslik: 'Kalite kontrolü yapacağım', aciklama: 'Kalite Merkezi: numune ölçümü ve ilk parça kararı.', simge: 'target', yol: '/kalite-merkezi', islem: 'sayfa.kalite-merkezi' },
  { anahtar: 'arkon-bakim', sira: 40, baslik: 'Makine arızalandı ya da bakım zamanı', aciklama: 'Bakım: arıza ve bakım kaydı.', simge: 'wrench', yol: '/arkon/uretim', islem: 'arkon.bakim', veya: ['arkon.amir', 'arkon.yonetici'] },
];
