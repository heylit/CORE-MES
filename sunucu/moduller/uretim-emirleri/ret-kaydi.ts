import type { Db } from '#cekirdek/db.ts';
import type { RetGirdisi } from '#cekirdek/uc.ts';
import { RET_KAYDI_MODULLERI, retKaydiSatiri } from './ret-kaydi-kurallar.ts';
import { retKaydiEkle } from './sorgular/ret-kaydi/sorgular.ts';

// Çekirdeğin ret kancası (4218): sunucunun kablolaması yalnız listedeki modüllerin uçlarına bağlar.
export const retKancasi = {
  moduller: RET_KAYDI_MODULLERI,
  yaz: async (db: Db, girdi: RetGirdisi): Promise<void> => {
    const satir = retKaydiSatiri(girdi);
    if (satir !== null) await retKaydiEkle(db, satir);
  },
};
