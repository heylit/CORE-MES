import type { Komut } from '../../ortak/rota/komutlar.ts';

// Ctrl K ve widget paneli komutları (kart 5371): kayıt açılan sayfadadır; işlem o kaydın ucununkidir.
export const komutlar: readonly Komut[] = [
  { anahtar: 'vardiya-fazla-mesai-yaz', sira: 10, baslik: 'Fazla mesai yaz', aciklama: 'Gün, vardiya ve kişileri seçin.', sozcukler: ['mesai'], simge: 'clock', yol: '/vardiya/fazla-mesai', islem: 'vardiya.yaz', kisa: 'Fazla mesai' },
  { anahtar: 'vardiya-planli-durus-yaz', sira: 20, baslik: 'Planlı duruş yaz', aciklama: 'Bakım, tatil ya da toplantı; kapasiteden düşer.', sozcukler: ['bakım', 'tatil'], simge: 'pause', yol: '/vardiya/planli-duruslar', islem: 'vardiya.durus-yaz', kisa: 'Planlı duruş' },
];
