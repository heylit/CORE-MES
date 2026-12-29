import type { EpostaSimgesi } from '#paylasilan/sozlesme/eposta-sabitleri.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';

export const ANAHTAR = {
  durum: ['ayarlar', 'eposta', 'durum'] as const,
  tetikleyiciler: ['ayarlar', 'eposta', 'tetikleyiciler'] as const,
  sablonlar: ['ayarlar', 'eposta', 'sablonlar'] as const,
  olayOnizleme: (olay: string) => ['ayarlar', 'eposta', 'olay-onizleme', olay] as const,
  defter: (sayfa: number, sonuc: string, siralama: Siralama | null) => ['ayarlar', 'eposta', 'defter', sayfa, sonuc, siralama] as const,
};

export const BELGE_ANAHTARI = {
  hesaplar: ['ayarlar', 'eposta', 'belge', 'hesaplar'] as const,
  sablonlar: ['ayarlar', 'eposta', 'belge', 'sablonlar'] as const,
};

// E-posta simgeleri ortak simge setinin adlarıdır; ekranda aynı çizim görünür.
export const SIMGE: Record<EpostaSimgesi, SimgeAdi> = {
  cart: 'cart', 'clipboard-check': 'clipboard-check', tag: 'tag', calendar: 'calendar', route: 'route', clock: 'clock', bell: 'bell', alert: 'alert',
};
