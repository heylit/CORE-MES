import type { AyarTanimi } from '../ayar-tanimi.ts';

// 4612 a: proje kodu kendiliğinden verilir. Önek müşteri projesinde (PRJ) müşterinin kısaltması (Müşteri ve Tedarikçiler kartı),
// öteki kategorilerde kategori kodudur; sayaç her önek için ayrı yürür. Kod açılışta donar (PRJ-03), kalıp değişse de eski kod kalır.
export const PROJELER_AYARLARI = {
  'projeler.proje-kodu': {
    modul: 'projeler',
    tur: 'numara',
    varsayilan: '{YY}-{ONEK}-{SAYAC:3}',
    alanlar: ['ONEK'],
    ayriSayacAlani: 'ONEK',
    enUzun: 24,
    baslik: 'Proje kodu',
    aciklama: 'Teklif, sipariş ya da Projeler\'den açılan yeni projenin kodu. Önek müşteri projesinde müşterinin kısaltması (Müşteri ve Tedarikçiler kartı), öteki kategorilerde kategori kodudur (ARG, IDR gibi); her önekin sırası ayrıdır. Var olan proje kodları değişmez.',
  },
} as const satisfies Record<string, AyarTanimi>;
