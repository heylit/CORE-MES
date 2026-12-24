import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { TelafiKipi, ToplamTuru } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import type { AcikTelafi, TelafiPayi } from '../../telafi-kurallar.ts';

// Eskiden yeniye; satırlar işlem bitene kadar kilitlidir. Emrin kilidini çağıran önceden almış olmalıdır.
export function acikTelafileriKilitle(db: Db, isEmriId: number, tur: ToplamTuru): Promise<AcikTelafi[]> {
  return db.sorgu<AcikTelafi>(
    `SELECT id, adet, kapanan, kip, isaret_onay_id IS NOT NULL AS isaretli FROM smartes_telafi
      WHERE is_emri_id = $1 AND tur = $2 AND kapanan <> adet ORDER BY id FOR UPDATE`, [isEmriId, tur]);
}

export async function telafiEkle(db: Db, t: { isEmriId: number; tur: ToplamTuru; adet: number; kip: TelafiKipi; neden: string; kisiId: number }): Promise<void> {
  await db.sorgu('INSERT INTO smartes_telafi (is_emri_id, tur, adet, kip, neden, yazan_kisi_id) VALUES ($1, $2, $3, $4, $5, $6)', [t.isEmriId, t.tur, t.adet, t.kip, t.neden, t.kisiId]);
}

export async function telafiKapanislariYaz(db: Db, paylar: readonly TelafiPayi[], onayId: number | null): Promise<void> {
  if (paylar.length === 0) return;
  await db.sorgu(
    `WITH p AS (SELECT * FROM unnest($1::int[], $2::int[]) AS x (telafi_id, adet)),
          iz AS (INSERT INTO smartes_telafi_kapanisi (telafi_id, onay_id, adet) SELECT telafi_id, $3, adet FROM p)
     UPDATE smartes_telafi t SET kapanan = t.kapanan + p.adet FROM p WHERE t.id = p.telafi_id`, [paylar.map((p) => p.telafiId), paylar.map((p) => p.adet), onayId]);
}

export async function telafiIsaretle(db: Db, idler: readonly number[], onayId: number): Promise<void> {
  if (idler.length > 0) await db.sorgu('UPDATE smartes_telafi SET isaret_onay_id = $2 WHERE id = ANY($1::int[])', [[...idler], onayId]);
}

// Adım başına CORE'un SmartES'ten farkı olarak duran net adet (iki kip) ve bunun SmartES'e girilmesi beklenen payı.
export interface TelafiNeti { net: Record<ToplamTuru, number>; beklenen: Record<ToplamTuru, number> }
export async function telafiNetleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, TelafiNeti>> {
  if (isEmriIdleri.length === 0) return new Map();
  const r = await db.sorgu<{ id: number; tur: ToplamTuru; net: number; beklenen: number }>(
    `SELECT is_emri_id AS id, tur, sum(adet - kapanan)::int AS net, COALESCE(sum(adet - kapanan) FILTER (WHERE kip = 'gelecek'), 0)::int AS beklenen
       FROM smartes_telafi WHERE is_emri_id = ANY($1::int[]) AND kapanan <> adet GROUP BY 1, 2`, [[...isEmriIdleri]]);
  const m = new Map<number, TelafiNeti>();
  for (const x of r) {
    const n = m.get(x.id) ?? { net: { saglam: 0, hurda: 0 }, beklenen: { saglam: 0, hurda: 0 } };
    n.net[x.tur] = x.net;
    n.beklenen[x.tur] = x.beklenen;
    m.set(x.id, n);
  }
  return m;
}

export interface TelafiKaydi {
  id: number; tur: ToplamTuru; adet: number; kapanan: number; kip: TelafiKipi; neden: string; kisiId: number; zaman: string;
  kapanislar: { adet: number; sayim: number | null; zaman: string }[];
}
export async function telafiKayitlari(db: Db, isEmriId: number): Promise<TelafiKaydi[]> {
  const l = await db.sorgu<Omit<TelafiKaydi, 'kapanislar'>>(
    `SELECT id, tur, adet, kapanan, kip, neden, yazan_kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman FROM smartes_telafi WHERE is_emri_id = $1 ORDER BY id DESC`, [isEmriId]);
  if (l.length === 0) return [];
  const k = await db.sorgu<{ telafiId: number; adet: number; sayim: number | null; zaman: string }>(
    `SELECT k.telafi_id AS "telafiId", k.adet, o.adet AS sayim, ${zamanMetni('k.zaman')} AS zaman
       FROM smartes_telafi_kapanisi k LEFT JOIN smartes_adet_onayi o ON o.id = k.onay_id WHERE k.telafi_id = ANY($1::int[]) ORDER BY k.id`, [l.map((x) => x.id)]);
  return l.map((t) => ({ ...t, kapanislar: k.filter((x) => x.telafiId === t.id).map(({ telafiId: _, ...x }) => x) }));
}
