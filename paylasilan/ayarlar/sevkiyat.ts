import type { AyarTanimi } from '../ayar-tanimi.ts';

// Fabrikanın konumu sevkiyat rotalarının başlangıç noktasıdır; boşken sevkiyat konumsuz çalışır.
export const SEVKIYAT_AYARLARI = {
  'sevkiyat.fabrika-enlem': {
    modul: 'sevkiyat', tur: 'sayi', varsayilan: null, enAz: -90, enCok: 90, ondalik: 6,
    baslik: 'Fabrika enlemi', aciklama: 'Ondalık derece (ör. 40,123456). Boş bırakılabilir.',
  },
  'sevkiyat.fabrika-boylam': {
    modul: 'sevkiyat', tur: 'sayi', varsayilan: null, enAz: -180, enCok: 180, ondalik: 6,
    baslik: 'Fabrika boylamı', aciklama: 'Ondalık derece (ör. 29,123456). Boş bırakılabilir.',
  },
  // 2133-4 a: fabrika noktasının adresi; konum doluysa fabrika noktası bu adresle kendiliğinden açılır.
  'sevkiyat.fabrika-adres': {
    modul: 'sevkiyat', tur: 'metin', varsayilan: '', enUzun: 400, bosOlabilir: true,
    baslik: 'Fabrika adresi', aciklama: 'Sevkiyat noktalarında ve sürücü rotasında görünen açık adres. Boş bırakılabilir.',
  },
  // 5681: sevk formu PDF'inin bandı (öteki formlarla aynı düzen). Boş ayar bantta boş hücredir.
  'sevkiyat.sevk-formu-dok-no': {
    modul: 'sevkiyat', tur: 'metin', varsayilan: '', enUzun: 40, bosOlabilir: true, baslik: 'Sevk formu: doküman no',
    aciklama: 'Sevk Formu ve Fason Sevk Formu PDF\'inin bandındaki doküman numarası.',
  },
  'sevkiyat.sevk-formu-rev-no': {
    modul: 'sevkiyat', tur: 'metin', varsayilan: '', enUzun: 10, bosOlabilir: true, baslik: 'Sevk formu: revizyon no',
    aciklama: 'Sevk Formu ve Fason Sevk Formu PDF\'inin bandındaki revizyon numarası.',
  },
  'sevkiyat.sevk-formu-rev-tarihi': {
    modul: 'sevkiyat', tur: 'metin', varsayilan: '', enUzun: 20, bosOlabilir: true, baslik: 'Sevk formu: revizyon tarihi',
    aciklama: 'Sevk Formu ve Fason Sevk Formu PDF\'inin bandındaki revizyon tarihi (yazıldığı gibi basılır).',
  },
  'sevkiyat.sevk-formu-gizlilik': {
    modul: 'sevkiyat', tur: 'metin', varsayilan: '', enUzun: 60, bosOlabilir: true, baslik: 'Sevk formu: gizlilik',
    aciklama: 'Sevk Formu ve Fason Sevk Formu PDF\'inin altındaki gizlilik sınıfı.',
  },
  'sevkiyat.sevk-formu-uyari': {
    modul: 'sevkiyat', tur: 'metin', varsayilan: '', enUzun: 200, bosOlabilir: true, baslik: 'Sevk formu: alt uyarı',
    aciklama: 'Sevk Formu ve Fason Sevk Formu PDF\'inin altındaki uyarı satırı.',
  },
} as const satisfies Record<string, AyarTanimi>;
