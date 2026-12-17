import type { AyarTanimi } from '../ayar-tanimi.ts';

const ACIKLAMA = 'Yeni kaydın numarası; var olan numaralar değişmez. Sayaç ay ya da yıl kalıpta varsa o dönemde sıfırlanır.';

export const STOK_AYARLARI = {
  'stok.mal-kabul-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'MK-{SAYAC:6}', alanlar: [], baslik: 'Mal kabul numarası', aciklama: ACIKLAMA,
  },
  'stok.fis-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'TF-{SAYAC:6}', alanlar: [], baslik: 'Transfer fişi numarası', aciklama: ACIKLAMA,
  },
  'stok.toplama-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'TL-{SAYAC:6}', alanlar: [], baslik: 'Toplama numarası', aciklama: ACIKLAMA,
  },
  'stok.malzeme-istegi-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'MI-{SAYAC:6}', alanlar: [], baslik: 'Malzeme isteği numarası', aciklama: ACIKLAMA,
  },
  'stok.teslim-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'TS-{SAYAC:6}', alanlar: [], baslik: 'Teslim numarası', aciklama: ACIKLAMA,
  },
  'stok.uretim-etiketi-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'ET-{SAYAC:6}', alanlar: [], baslik: 'Üretim etiketi numarası', aciklama: `${ACIKLAMA} Teslimsiz basılan üretim etiketine verilir (4570).`,
  },
  'stok.lot-no': {
    modul: 'stok', tur: 'numara', varsayilan: 'LT-{SAYAC:6}', alanlar: [], baslik: 'Lot numarası', aciklama: `${ACIKLAMA} Mal kabulde ve üretim girişinde her yeni partiye verilir.`,
  },
  // 4348 A1: emre verilen lotun malzemesi emrin reçetesinde (onaylı ikame dahil) yoksa. Varsayılan Uyarır (engel varsayılanı 08.12).
  'stok.recete-disi-lot': {
    modul: 'stok', tur: 'secim', varsayilan: 'gec', secenekler: [{ deger: 'durdur', etiket: 'Durdurur' }, { deger: 'gec', etiket: 'Uyarır' }],
    baslik: 'Refakat kartı: reçetede olmayan malzemenin lotu',
    aciklama: 'Uyarır: kart açılırken uyarı çıkar, Okut\'ta "Yine de aç" ister; teslimde kart açılır, uyarı söylenir; her geçiş denetim kaydına yazılır. Durdurur: kart açılmaz, teslim reddedilir. Sayımda açılan kart hiç durmaz, yalnız iz yazılır. Reçetesiz emirde denetim yoktur.',
  },
  // 4596 M10: açılış sayımında etiket ne zaman basılır. Varsayılan her paletin kaydında; "göz bitince" gözün paletleri tek seferde.
  'stok.acilis-sayimi-baski': {
    modul: 'stok', tur: 'secim', varsayilan: 'hemen', secenekler: [{ deger: 'hemen', etiket: 'Her palette hemen bas' }, { deger: 'goz', etiket: 'Göz bitince toplu bas' }],
    baslik: 'Açılış sayımı: etiket basımı',
    aciklama: 'Her palette hemen bas: palet kaydedilince etiketi basılır. Göz bitince toplu bas: kayıt yalnız kaydeder; sayan "Gözü bitir" ile o gözün basılmamış etiketlerini tek seferde basar. Basılmamış etiket sayısı Bitir penceresinde görünür.',
  },
  'stok.yolda-suresi-dk': {
    modul: 'stok', tur: 'sayi', varsayilan: null, enAz: 1, enCok: 10080, ondalik: 0, baslik: 'Yolda süresi (dakika)',
    aciklama: 'Gönderilip bu süre içinde alınmayan teslim "süre doldu" notuyla iptal olur, stok kaynakta kalır, istek yeniden açılır. Boşsa teslim kendiliğinden düşmez.',
  },
} as const satisfies Record<string, AyarTanimi>;
