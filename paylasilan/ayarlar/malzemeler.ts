import type { AyarTanimi } from '../ayar-tanimi.ts';

export const MALZEMELER_AYARLARI = {
  'malzemeler.dort-goz': {
    modul: 'malzemeler',
    tur: 'boolean',
    // 4663 (kullanıcı 21.12, a): varsayılan kapalı, satın almadaki gibi; kaydedilmiş değer değişmez.
    varsayilan: false,
    baslik: 'Malzeme kartlarında dört göz kuralı',
    aciklama: 'Açıkken malzeme kartlarının onayında dört göz kısıtları uygulanır (gönderen, açan, düzenleyenler); aktif kartın değişiklik talebini son gönderen de onaylayamaz. Onay yetkisi olan, kartı talep göndermeden doğrudan da değiştirebilir. Kapalıyken bu kısıtların hepsi kalkar.',
  },
} as const satisfies Record<string, AyarTanimi>;
