import type { Db } from '#cekirdek/db.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import { kayitIzleri } from '../kisiler/disari.ts';
import * as sorgular from './sorgular.ts';

// Listenin "Açan / düzenleyen" sütunu (5047): kaydın kimliğinden izine. Yalnız listede vardır, tekil cevap taşımaz.
export async function prosesListeIzleri(db: Db, liste: sorgular.IzliProsesListesi): Promise<Map<number, KayitIzi | undefined>> {
  const ham = await sorgular.prosesIzleri(db, liste);
  const izler = await kayitIzleri(db, ham);
  return new Map(ham.map((h, i) => [h.kimlik, izler[i]]));
}
