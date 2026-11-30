import { ayniDosyaKaynagiKaydet as cizimAyniDosyaKaynagiKaydet, ecoKapisiKaydet as cizimEcoKapisi } from '../moduller/belge-merkezi/disari.ts';
import { ecoKapisi as degisiklikEcoKapisi } from '../moduller/degisiklik-yonetimi/disari.ts';
import * as ortakDosyalar from '../moduller/ortak-dosyalar/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `belge-merkezi` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function belgeMerkeziBaglari(): Bag[] {
  return [
    bag('değişiklik ECO kapısı -> parça çizimi yayını', cizimEcoKapisi, degisiklikEcoKapisi),
    // 3468-1: aynı dosya uyarısı iki yönde; her kaynak yalnız kişinin gördüğü yeri verir.
    bag('ortak dosyalar kopyaları -> çizim merkezi aynı dosya uyarısı', cizimAyniDosyaKaynagiKaydet, ortakDosyalar.klasordekiYerler),
  ];
}
