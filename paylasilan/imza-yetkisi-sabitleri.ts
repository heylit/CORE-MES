// İmza yetkileri sabitleri (4674): sözleşme, ekran ve hesap aynı kodları kullanır; istemci zod taşımadan buradan alır.
// Rol ve vekil belgedeki görevlerdir, uygulama rollerine bağlı değildir. Rollerin sırası onay kademesidir.
export const IMZA_ROLLERI = ['birim-sefi', 'birim-muduru', 'finans-muduru', 'genel-mudur-yardimcisi', 'genel-mudur', 'yonetim-kurulu'] as const;
export type ImzaRolu = (typeof IMZA_ROLLERI)[number];
export const IMZA_EYLEMLERI = ['hazirlar', 'gorus', 'onaylar', 'birinci-imza', 'metin'] as const;
export const IMZA_VEKILLERI = ['diger-sef', 'birim-sefi', 'diger-mudur', 'muhasebe-muduru', 'genel-mudur-yardimcisi', 'genel-mudur', 'yok'] as const;
export const IMZA_OLCULERI = ['yok', 'tl', 'yuzde'] as const;
export const IMZA_IS_TURLERI = ['standart', 'cift-sabit', 'kisiye-gore', 'metin'] as const;

export const IMZA_DUZENLEME_ISLEMI = 'kisiler.rol-yonet';
