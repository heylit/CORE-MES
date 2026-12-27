import {
  ayniDosyaKaynagiKaydet as cizimAyniDosyaKaynagiKaydet, cizimYururluguDinle, ecoKapisiKaydet as cizimEcoKapisi, emirCizimiCozucusuKaydet as cizimEmirCozucusu, katmanKaynagiKaydet as cizimKatmanKaynagi, yonetimNumaralari,
} from '../moduller/belge-merkezi/disari.ts';
import { cizimYururluguDegisti, ecoKapisi as degisiklikEcoKapisi } from '../moduller/degisiklik-yonetimi/disari.ts';
import { belgeNumaralariKaydet } from '../moduller/formlar/disari.ts';
import { cizimdekiBalonKatmanlari } from '../moduller/kalite-merkezi/disari.ts';
import * as ortakDosyalar from '../moduller/ortak-dosyalar/disari.ts';
import { cizimdekiToplantiKatmanlari } from '../moduller/toplantilar/disari.ts';
import { acikEmirlerinCizimleri } from '../moduller/uretim-emirleri/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `belge-merkezi` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function belgeMerkeziBaglari(): Bag[] {
  return [
    bag('değişiklik ECO kapısı -> parça çizimi yayını', cizimEcoKapisi, degisiklikEcoKapisi),
    bag('parça çiziminin yürürlüğü -> değişiklik yürürlük kaydı', cizimYururluguDinle, cizimYururluguDegisti),
    // 3468-1: aynı dosya uyarısı iki yönde; her kaynak yalnız kişinin gördüğü yeri verir.
    bag('ortak dosyalar kopyaları -> çizim merkezi aynı dosya uyarısı', cizimAyniDosyaKaynagiKaydet, ortakDosyalar.klasordekiYerler),
    bag('açık emirlerin çizimleri -> çizim merkezi yayın penceresi', cizimEmirCozucusu, acikEmirlerinCizimleri),
    // 4886: form ve prosedür aynı numarayı taşımaz.
    bag('prosedür ve talimat numaraları -> form numarası', belgeNumaralariKaydet, yonetimNumaralari),
    // 4184-3: kalite balonları ve toplantı işaretleri kök üstünde salt okunur katman.
    bag('kalite merkezi balonları -> çizim merkezi katmanları', cizimKatmanKaynagi, cizimdekiBalonKatmanlari),
    bag('toplantı işaretleri -> çizim merkezi katmanları', cizimKatmanKaynagi, cizimdekiToplantiKatmanlari),
  ];
}
