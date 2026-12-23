import type { Db } from '#cekirdek/db.ts';
import type { Dilim } from '#cekirdek/liste.ts';
import type { BilgiSuzgeci } from '#paylasilan/sozlesme/bildirim-is.ts';
import { SECIM, ZIL_SATIRI, type BildirimSatiri } from '../sorgular.ts';

// Geri çekilen yayın artık onay istemez; haber olarak kalır.
const ONAY_BEKLER = `(onay_istenir AND onaylandi IS NULL
  AND NOT EXISTS (SELECT 1 FROM bildirim_yayini y WHERE y.id = yayin_id AND y.geri_cekildi IS NOT NULL))`;
const ACIK_IS = `arsivlendi IS NULL AND ((sinif <> 'bilgi' AND yapildi IS NULL) OR ${ONAY_BEKLER})`;
const BILGI = `arsivlendi IS NULL AND sinif = 'bilgi' AND NOT ${ONAY_BEKLER}`;

const SUZGEC: Record<BilgiSuzgeci, string> = {
  okunmamis: 'okundu IS NULL', onemli: "onem <> 'bilgi'", duyuru: 'yayin_id IS NOT NULL', bilgi: "onem = 'bilgi' AND yayin_id IS NULL",
};
const bilgiKosulu = (goster: BilgiSuzgeci | undefined): string => `${ZIL_SATIRI} AND ${BILGI}${goster === undefined ? '' : ` AND ${SUZGEC[goster]}`}`;

export type AcikIsSatiri = BildirimSatiri & { tekilAnahtar: string | null; onayBekler: boolean };

export function acikIsBildirimleri(db: Db, kisiId: number): Promise<AcikIsSatiri[]> {
  return db.sorgu<AcikIsSatiri>(
    `SELECT ${SECIM}, tekil_anahtar AS "tekilAnahtar", ${ONAY_BEKLER} AS "onayBekler"
       FROM bildirim_kaydi WHERE ${ZIL_SATIRI} AND ${ACIK_IS} ORDER BY olusturuldu DESC, id DESC`,
    [kisiId],
  );
}

export async function bilgiSayisi(db: Db, kisiId: number, goster: BilgiSuzgeci | undefined): Promise<number> {
  return (await db.tek<{ n: number }>(`SELECT count(*)::int AS n FROM bildirim_kaydi WHERE ${bilgiKosulu(goster)}`, [kisiId]))?.n ?? 0;
}

export function bilgiler(db: Db, kisiId: number, goster: BilgiSuzgeci | undefined, dilim: Dilim): Promise<BildirimSatiri[]> {
  return db.sorgu<BildirimSatiri>(
    `SELECT ${SECIM} FROM bildirim_kaydi WHERE ${bilgiKosulu(goster)} ORDER BY olusturuldu DESC, id DESC LIMIT $2 OFFSET $3`,
    [kisiId, dilim.sinir, dilim.atla],
  );
}

export async function okunmamisBilgi(db: Db, kisiId: number): Promise<{ sayi: number; acilVar: boolean }> {
  return await db.tek<{ sayi: number; acilVar: boolean }>(
    `SELECT count(*)::int AS sayi, coalesce(bool_or(onem = 'acil'), false) AS "acilVar" FROM bildirim_kaydi WHERE ${bilgiKosulu('okunmamis')}`, [kisiId],
  ) ?? { sayi: 0, acilVar: false };
}

export async function bilgileriOkunduIsaretle(db: Db, kisiId: number): Promise<number> {
  return (await db.sorgu(`UPDATE bildirim_kaydi SET okundu = now() WHERE ${bilgiKosulu('okunmamis')} RETURNING id`, [kisiId])).length;
}
