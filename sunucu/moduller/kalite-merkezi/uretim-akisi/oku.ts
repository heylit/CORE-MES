import type { Db } from '#cekirdek/db.ts';
import type { UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { emirIdleri } from '../../uretim-emirleri/disari.ts';
import { MRB_KARARI_BEKLIYOR, UYGUNSUZLUK_KAPALI } from '../kurallar.ts';
import * as sorgular from './sorgular.ts';

// Emir alanındaki numarayla bağlı uygunsuzluğun emri burada bulunur; CORE'da olmayan numarada emirId null kalır (akış satırı göstermez).
export type UygunsuzlukAkisSatiri = Omit<sorgular.UygunsuzlukAkisSatiri, 'emirNo'>;
export async function uretimAkisiUygunsuzluklari(db: Db, p: UretimAkisiPenceresi, emirNo: string | null): Promise<UygunsuzlukAkisSatiri[]> {
  const satirlar = await sorgular.uygunsuzlukAkisKayitlari(db, p, { emirNo, kapali: UYGUNSUZLUK_KAPALI, kararsiz: MRB_KARARI_BEKLIYOR });
  const idler = await emirIdleri(db, satirlar.flatMap((x) => (x.emirId === null && x.emirNo !== null ? [x.emirNo] : [])));
  return satirlar.map(({ emirNo: no, ...x }) => ({ ...x, emirId: x.emirId ?? (no === null ? null : idler.get(no) ?? null) }));
}
