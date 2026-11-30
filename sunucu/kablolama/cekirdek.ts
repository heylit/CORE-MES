import { acilisKancasiKaydet } from '../cekirdek/surec.ts';
import { kapanmaAcilisKancasi } from '../moduller/saglik/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `cekirdek` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function cekirdekBaglari(): Bag[] {
  return [
    bag('sağlık kapanma kaydı -> sunucu açılış kancası', acilisKancasiKaydet, kapanmaAcilisKancasi),
  ];
}
