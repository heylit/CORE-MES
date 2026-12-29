import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { OneriDurumu, ReworkIsi } from '#paylasilan/sozlesme/rework-onerisi.ts';

export interface OneriSatiri extends ReworkIsi {
  id: number; hataliKaydiId: number; ciddiyet: string; not: string | null; ncrKimlik: string; ncrNo: string | null; kurulSonra: boolean;
  onerenKisiId: number; onerildi: string; onayaDustu: string | null; surum: number; durum: OneriDurumu; kapandi: string | null; kapatanKisiId: number | null; kapanisNedeni: string | null;
}
const SECIM = `SELECT id, hatali_kaydi_id AS "hataliKaydiId", ciddiyet, karar_notu AS "not", ncr_kimlik AS "ncrKimlik", ncr_no AS "ncrNo", kurul_sonra AS "kurulSonra",
    sartname_id AS "sartnameId", operasyon_tipi_id AS "operasyonTipiId", aciklama, oneren_kisi_id AS "onerenKisiId", ${zamanMetni('onerildi')} AS onerildi, ${zamanMetni('onaya_dustu')} AS "onayaDustu", surum, durum,
    ${zamanMetni('kapandi')} AS kapandi, kapatan_kisi_id AS "kapatanKisiId", kapanis_nedeni AS "kapanisNedeni"
  FROM uretim_emirleri_rework_onerisi`;

export const oneriBul = (db: Db, id: number): Promise<OneriSatiri | null> => db.tek<OneriSatiri>(`${SECIM} WHERE id = $1`, [id]);
// Emirler ve hatalı kayıt kilitlendikten sonra çağrılır; öneriyi değiştiren her yol önce onları kilitler.
export const oneriKilitle = (db: Db, id: number): Promise<OneriSatiri | null> => db.tek<OneriSatiri>(`${SECIM} WHERE id = $1 FOR UPDATE`, [id]);
export const kayitlarinOnerileri = (db: Db, hataliKaydiIdleri: readonly number[]): Promise<OneriSatiri[]> => (hataliKaydiIdleri.length === 0 ? Promise.resolve([])
  : db.sorgu<OneriSatiri>(`${SECIM} WHERE hatali_kaydi_id = ANY($1::int[]) ORDER BY id`, [[...hataliKaydiIdleri]]));

export async function bekleyenler(db: Db, hataliKaydiIdleri: readonly number[]): Promise<Set<number>> {
  if (hataliKaydiIdleri.length === 0) return new Set();
  return new Set((await db.sorgu<{ id: number }>(
    "SELECT hatali_kaydi_id AS id FROM uretim_emirleri_rework_onerisi WHERE hatali_kaydi_id = ANY($1::int[]) AND durum = 'bekliyor'", [[...hataliKaydiIdleri]])).map((x) => x.id));
}

export async function oneriEkle(
  db: Db, o: ReworkIsi & Pick<OneriSatiri, 'hataliKaydiId' | 'ciddiyet' | 'not' | 'ncrKimlik' | 'ncrNo' | 'kurulSonra' | 'onerenKisiId'> & { durum: 'imzada' | 'bekliyor' },
): Promise<number> {
  return (await db.tek<{ id: number }>(
    `INSERT INTO uretim_emirleri_rework_onerisi (hatali_kaydi_id, ciddiyet, karar_notu, ncr_kimlik, ncr_no, kurul_sonra, sartname_id, operasyon_tipi_id, aciklama, oneren_kisi_id, durum, onaya_dustu)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CASE WHEN $11 = 'bekliyor' THEN now() END) RETURNING id`,
    [o.hataliKaydiId, o.ciddiyet, o.not, o.ncrKimlik, o.ncrNo, o.kurulSonra, o.sartnameId, o.operasyonTipiId, o.aciklama, o.onerenKisiId, o.durum]))!.id;
}
export async function oneriOnayaDusur(db: Db, id: number): Promise<void> {
  await db.sorgu("UPDATE uretim_emirleri_rework_onerisi SET durum = 'bekliyor', onaya_dustu = now() WHERE id = $1", [id]);
}
export async function oneriDuzelt(db: Db, id: number, i: ReworkIsi): Promise<void> {
  await db.sorgu('UPDATE uretim_emirleri_rework_onerisi SET sartname_id = $2, operasyon_tipi_id = $3, aciklama = $4, surum = surum + 1 WHERE id = $1',
    [id, i.sartnameId, i.operasyonTipiId, i.aciklama]);
}
export async function oneriKapat(db: Db, id: number, k: { durum: Exclude<OneriDurumu, 'imzada' | 'bekliyor'>; kisiId: number; neden: string | null }): Promise<void> {
  await db.sorgu('UPDATE uretim_emirleri_rework_onerisi SET durum = $2, kapandi = now(), kapatan_kisi_id = $3, kapanis_nedeni = $4 WHERE id = $1', [id, k.durum, k.kisiId, k.neden]);
}

// Durdurulan emirlerin bekleyen önerileri: uygulanacak yeri kalmaz, parça kalite kararına döner. Kapananların kimlikleri döner.
export async function emirlerinOnerileriniKapat(db: Db, hedefEmirIdleri: readonly number[], kisiId: number, neden: string): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(
    `UPDATE uretim_emirleri_rework_onerisi o SET durum = 'dustu', kapandi = now(), kapatan_kisi_id = $2, kapanis_nedeni = $3
       FROM uretim_emirleri_hatali_kaydi h
      WHERE h.id = o.hatali_kaydi_id AND o.durum IN ('imzada', 'bekliyor') AND h.hedef_emir_id = ANY($1::int[]) RETURNING o.id`, [[...hedefEmirIdleri], kisiId, neden])).map((o) => o.id);
}
export async function bekleyenOneriSayisi(db: Db, hedefEmirIdleri: readonly number[]): Promise<number> {
  return (await db.tek<{ n: number }>(
    `SELECT count(*)::int AS n FROM uretim_emirleri_rework_onerisi o JOIN uretim_emirleri_hatali_kaydi h ON h.id = o.hatali_kaydi_id
      WHERE o.durum = 'bekliyor' AND h.hedef_emir_id = ANY($1::int[])`, [[...hedefEmirIdleri]]))!.n;
}

// Önerinin bildirimde adı geçen parçası: hatanın görüldüğü emir ve operasyon.
export const oneriKonusu = (db: Db, id: number): Promise<{ adet: number; emirNo: string; parcaNo: string; parcaAd: string; opNo: number; hataliKaydiId: number; onerenKisiId: number } | null> =>
  db.tek(
    `SELECT h.adet, e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd", i.op_no AS "opNo", h.id AS "hataliKaydiId", o.oneren_kisi_id AS "onerenKisiId"
       FROM uretim_emirleri_rework_onerisi o JOIN uretim_emirleri_hatali_kaydi h ON h.id = o.hatali_kaydi_id
       JOIN uretim_emri e ON e.id = h.uretim_emri_id JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
      WHERE o.id = $1`, [id]);
