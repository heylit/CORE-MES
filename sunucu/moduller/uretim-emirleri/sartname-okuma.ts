import type { Db } from '#cekirdek/db.ts';
import { terminalSartnamesi } from './kurallar.ts';
import type { SabitSartname, TerminalSartnameGorunumu } from './kurallar.ts';

// 3983: emre sabitlenen işlem şartnamesinin sahibi Reçete ve Rota'dır; rota bu modülü okuduğu için okuyucu kablolama.ts'te ters yönde bağlanır.
// Bağlı değilse terminal şartname görmez (boş liste); uydurulmaz.
export type SartnameOkuyucusu = (db: Db, isEmriIdleri: readonly number[]) => Promise<ReadonlyMap<number, readonly SabitSartname[]>>;

let okuyucu: SartnameOkuyucusu | null = null;

export function sartnameOkuyucusuKaydet(o: SartnameOkuyucusu | null): () => void {
  const onceki = okuyucu;
  okuyucu = o;
  return () => { okuyucu = onceki; };
}

export async function isEmriTerminalSartnameleri(db: Db, isEmriId: number): Promise<TerminalSartnameGorunumu[]> {
  if (okuyucu === null) return [];
  const l = (await okuyucu(db, [isEmriId])).get(isEmriId) ?? [];
  return [...l].sort((a, b) => a.sira - b.sira).map(terminalSartnamesi);
}
