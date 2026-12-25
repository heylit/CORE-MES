import type { Siralama } from '../../ortak/veri/liste-durumu.ts';

export const anahtarlar = {
  kok: ['guvenlik'] as const,
  ozet: ['guvenlik', 'ozet'] as const,
  alarmlar: (gorunum: string, sayfa: number, siralama: Siralama | null = null) => ['guvenlik', 'alarmlar', gorunum, sayfa, siralama] as const,
  girisler: (sayfa: number, sonuc: string, ara: string, siralama: Siralama | null) => ['guvenlik', 'girisler', sayfa, sonuc, ara, siralama] as const,
  oturumlar: ['guvenlik', 'oturumlar'] as const,
  oturumListesi: (sayfa: number, ara: string, siralama: Siralama | null) => ['guvenlik', 'oturumlar', sayfa, ara, siralama] as const,
  reddedilen: (sayfa: number, neden: string, ara: string, siralama: Siralama | null) => ['guvenlik', 'reddedilen', sayfa, neden, ara, siralama] as const,
  kilitler: (sayfa: number) => ['guvenlik', 'kilitler', sayfa] as const,
  engeller: (gorunum: string, sayfa: number, siralama: Siralama | null) => ['guvenlik', 'engeller', gorunum, sayfa, siralama] as const,
  koruma: ['guvenlik', 'koruma'] as const,
  kurallar: ['guvenlik', 'kurallar'] as const,
  sunucuDurumu: ['guvenlik', 'sunucu-durumu'] as const,
  ayarDenetimi: ['guvenlik', 'ayar-denetimi'] as const,
  izleme: ['guvenlik', 'izleme'] as const,
  izlemeLogo: ['guvenlik', 'izleme', 'logo'] as const,
  izlemeSmartes: ['guvenlik', 'izleme', 'smartes'] as const,
  izlemeLogoHazirlik: ['guvenlik', 'izleme', 'logo-hazirlik'] as const,
  izlemeSmartesHazirlik: ['guvenlik', 'izleme', 'smartes-hazirlik'] as const,
};
