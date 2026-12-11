import type { Db } from '#cekirdek/db.ts';
import type { MakineSeridiCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { makineler } from '../istasyonlar/disari.ts';
import { makineninEslemesi } from './sorgular.ts';

const BOS = { durum: null, program: null, alarm: null, tezgah: null, terminal: null, fark: null } as const;

// 4399 D1 (iskelet): terminalin makine kodu onaylı eşlemeyle tezgâha bağlanır. Bilinmeyen ya da pasif makine eşlenmemiş sayılır;
// terminal o makinede şerit çizmez, hata da göstermez.
export async function makineSeridi(db: Db, makineKodu: string): Promise<MakineSeridiCevabi> {
  const m = (await makineler(db, { pasiflerDahil: false })).find((x) => x.kod === makineKodu);
  const cihazAdi = m === undefined ? null : await makineninEslemesi(db, m.id);
  return { esli: cihazAdi !== null, cihazAdi, ...BOS };
}
