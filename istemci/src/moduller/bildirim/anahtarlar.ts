import type { Siralama } from '../../ortak/veri/liste-durumu.ts';

export const anahtarlar = {
  kok: ['bildirim'] as const,
  sayac: ['bildirim', 'sayac'] as const,
  liste: (durum: string, sayfa: number) => ['bildirim', 'liste', durum, sayfa] as const,
  ortada: ['bildirim', 'ortada'] as const,
  yayinlar: (sayfa: number, siralama: Siralama | null) => ['bildirim', 'yayinlar', sayfa, siralama] as const,
  alicilar: (id: number) => ['bildirim', 'yayinlar', 'alicilar', id] as const,
  hedefler: ['bildirim', 'yayinlar', 'hedefler'] as const,
  kademeKaynaklari: ['bildirim', 'kademe', 'kaynaklar'] as const,
  gecikenlerim: ['bildirim', 'kademe', 'gecikenlerim'] as const,
  acikTakipler: ['bildirim', 'kademe', 'acik-takipler'] as const,
  seridim: ['bildirim', 'kademe', 'seridim'] as const,
  gecikme: (kaynak: string, kayit: string) => ['bildirim', 'kademe', 'gecikme', kaynak, kayit] as const,
};

// Oturumun cihazı (kişisel ya da ortak); kademe şeridi ve zil çekmecesi aynı okumayı paylaşır.
export const CIHAZ_ANAHTARI = ['bildirim', 'bu-cihaz'] as const;
