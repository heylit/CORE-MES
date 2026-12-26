import { isHatasiDinle, sayiUyusmazligiDinle, sunucuHatasiDinle } from '../cekirdek/sorun-bildirimi.ts';
import { acilisKancasiKaydet, kapanisKancasiKaydet } from '../cekirdek/surec.ts';
import { isHatasiniKuyrugaEkle, kapanmaAcilisKancasi, sayiUyusmazliginiKuyrugaEkle, sorunKapanisKancasi, sunucuHatasiniKuyrugaEkle } from '../moduller/saglik/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `cekirdek` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function cekirdekBaglari(): Bag[] {
  return [
    bag('sağlık kapanma kaydı -> sunucu açılış kancası', acilisKancasiKaydet, kapanmaAcilisKancasi),
    bag('sorun kaydı kuyruğu -> sunucu kapanış kancası', kapanisKancasiKaydet, sorunKapanisKancasi),
    bag('sunucu hatası -> sorun kaydı', sunucuHatasiDinle, sunucuHatasiniKuyrugaEkle),
    bag('düşen zamanlanmış iş -> sorun kaydı', isHatasiDinle, isHatasiniKuyrugaEkle),
    bag('tutmayan stok sayısı -> sorun kaydı', sayiUyusmazligiDinle, sayiUyusmazliginiKuyrugaEkle),
  ];
}
