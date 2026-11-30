import type { AyarTanimi } from '../ayar-tanimi.ts';

export const FORMLAR_AYARLARI = {
  'formlar.kayit-no': {
    modul: 'formlar', tur: 'numara', varsayilan: 'FK-{YYYY}-{SAYAC:4}', alanlar: [], baslik: 'Form kaydı numarası',
    aciklama: 'Doldurulan her formun numarası; var olan numaralar değişmez. Sayaç ay ya da yıl kalıpta varsa o dönemde sıfırlanır.',
  },
} as const satisfies Record<string, AyarTanimi>;
