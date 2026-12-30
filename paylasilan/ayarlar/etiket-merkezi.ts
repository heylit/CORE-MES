import type { AyarTanimi } from '../ayar-tanimi.ts';

// Doğrudan baskı varsayılan kapalıdır (98 evet); açıkken de yalnız TMIV2_ETIKET_YAZICI_AGI aralığındaki adrese gider.
export const ETIKET_MERKEZI_AYARLARI = {
  'etiket-merkezi.dogrudan-baski': {
    modul: 'etiket-merkezi',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'Etiket yazıcısına doğrudan baskı',
    aciklama: 'Açıkken Etiket Merkezi, ağdaki etiket yazıcısına sunucudan doğrudan basar (TCP 9100). Yalnız bilgi işlemin sunucuya yazdığı kurum içi adres aralığındaki yazıcılara gider. Kapalıyken etiket komut dosyası indirilir.',
  },
  // Kart 2954 (ADR 0014 eki): sistem genelinde kapalı başlar; açıkken de yalnız bu tarayıcıda USB yazıcıyı eşleştiren bilgisayar basar.
  'etiket-merkezi.usb-baski': {
    modul: 'etiket-merkezi',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'USB etiket yazıcısına tarayıcıdan baskı',
    aciklama: 'Açıkken dosya türündeki yazıcı için "USB yazıcıya bas" düğmesi görünür: sunucu komutu üretip deftere yazar, tarayıcı komutu o bilgisayara USB ile bağlı yazıcıya aktarır. Yalnız HTTPS ve Chrome/Edge ile, yalnız yazıcıyı tarayıcıda eşleştirmiş bilgisayarda çalışır. Kapalıyken komut dosyası indirilir.',
  },
  // 4595 a: sahada malzeme etiketi dolaşır; refakat kaydı depo teslimiyle sessiz açılır. Kâğıt isteğe bağlıdır: emrin ayrıntısından basılır,
  // bu ayar açıksa ilk depo teslimiyle açılan kart Basılacaklar'a da düşer. Varsayılan kapalı.
  'etiket-merkezi.ilk-teslimde-refakat-karti': {
    modul: 'etiket-merkezi',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'İlk depo tesliminde refakat kartı bas',
    aciklama: 'Açıkken depo bir lotu emre ilk teslim ettiğinde açılan refakat kartı Basılacaklar\'a düşer ve oradan basılır. Kapalıyken kart kâğıdı istenince emrin ayrıntısındaki Malzeme refakat kartları bölümünden basılır; sahada malzeme etiketi yeter.',
  },
} as const satisfies Record<string, AyarTanimi>;
