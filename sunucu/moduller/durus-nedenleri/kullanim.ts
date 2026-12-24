import type { Db } from '#cekirdek/db.ts';
import { NEDEN_KULLANIM_GUNU } from '#paylasilan/sozlesme/durus-nedenleri-sabitleri.ts';
import type { NedenKullanimiCevabi } from '#paylasilan/sozlesme/durus-nedenleri.ts';

// Üretim emirleri bu modülü ithal eder; ters yöndeki okuma kablolamadan gelir.
export type NedenKullanimOkuyucusu = (db: Db, gun: number) => Promise<NedenKullanimiCevabi>;
let okuyucu: NedenKullanimOkuyucusu | null = null;
export const nedenKullanimOkuyucusuKaydet = (o: NedenKullanimOkuyucusu | null): void => { okuyucu = o; };

export async function nedenKullanimi(db: Db): Promise<NedenKullanimiCevabi> {
  if (okuyucu === null) throw new Error('Neden kullanım okuyucusu bağlı değil (kablolama).');
  return okuyucu(db, NEDEN_KULLANIM_GUNU);
}
