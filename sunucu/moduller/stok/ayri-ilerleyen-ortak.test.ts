import assert from 'node:assert/strict';
import { acikAdimKalanlari, bitmisAdimHedefleri, emirlerinMalzemeIhtiyaci } from '../uretim-emirleri/disari.ts';
import type { DalAdimi, Dizi, ellePayiOrtami } from './elle-payi-ortak.test.ts';

// 5532: "Ayrı ilerler" denen parti. İş 9 parçadır (parça başına 5 kg ham, B dalında 2 kg ikinci malzeme). Her operasyon programın gösterdiği
// hedef kadar sayılır; sonda stokta yalnız 9 ürün kalır. Veriler uydurmadır.
export const ONCULLU: DalAdimi[] = [10, 20, 30, 40].map((op, i) => ({ op, oncul: i === 0 ? [] : [op - 10], ...(i === 0 ? { ham: '5' } : {}) }));
// B dalı 27'dedir, dallar 30'da birleşir.
export const DALLI: DalAdimi[] = [
  { op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 25, dal: 'A', oncul: [20] }, { op: 27, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [25, 27] },
];
// B dalı iki adımlıdır.
export const IKI_ADIMLI: DalAdimi[] = [
  ...DALLI.slice(0, 4), { op: 28, dal: 'B', oncul: [27] }, { op: 30, oncul: [25, 28] },
];
// B dalı sırada öndedir. son: birleşme ve sonrasının dal adı; a: malzemenin yürüdüğü dalın adı.
export const bOnde = (son: string | null, a: string | null = 'A'): DalAdimi[] => {
  const dal = (d: string | null): { dal?: string } => (d === null ? {} : { dal: d });
  return [
    { op: 10, dal: 'B', oncul: [], ikinci: '2' }, { op: 12, dal: 'B', oncul: [10] }, { op: 15, ...dal(a), oncul: [], ham: '5' }, { op: 20, ...dal(a), oncul: [15] },
    { op: 30, ...dal(son), oncul: [12, 20] }, { op: 40, ...dal(son), oncul: [30] },
  ];
};
export const BEKLER = /operasyonu bitmeden başlamaz/;
export function ayriIlerleyenOrtami<T extends ReturnType<typeof ellePayiOrtami>>(t: T) {
  const s = () => t.o().sahip;
  const isAc = async (adimlar: DalAdimi[], kanal: 'terminal' | 'ret' = 'terminal'): Promise<Dizi> => { const k = await t.kur({ adet: 9, stok: '45', adimlar }); t.kanalSec(kanal); return k; };
  const plan = async (kol: number, birlesmeOpNo: number | null = null): Promise<void> => {
    const c = await t.istek<object>('planlama', 'POST', `/adimli-emirler/${String(kol)}/birlesme-plani`, { birlesmeOpNo, surum: await t.surum(kol) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.makineVer(kol);
  };
  // op: bölünmenin başladığı operasyon; katil: önce katılmak üzere seçilen operasyon.
  const ayir = async (e: number, op: number, adet: number, katil: number): Promise<number> => {
    const sira = (await s().tek<{ s: number }>('SELECT sira AS s FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!.s;
    return t.kolAyir(e, sira, adet, katil);
  };
  const adimlari = (e: number) => s().sorgu<{ id: number; op: number; durum: string; tur: string }>('SELECT id, op_no AS op, durum, tur FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e]);
  // Bitmiş operasyonun hedefi, açık operasyonun daha sayılacak adedi (sayılmamışsa hedefin kendisi).
  const hedefleri = async (e: number): Promise<Record<number, number>> => {
    const [acik, bitmis] = await t.tx(async (db) => [await acikAdimKalanlari(db, [e]), await bitmisAdimHedefleri(db, [e])] as const);
    return Object.fromEntries((await adimlari(e)).map((a) => [a.op, bitmis.get(a.id) ?? acik.get(a.id)?.kalan ?? 0]));
  };
  const bekleyeni = async (e: number): Promise<number | null> => (await adimlari(e)).find((a) => a.durum === 'bekliyor')?.op ?? null;
  // İşin kalan her operasyonu hedefi kadar sayılır.
  const hepsi = async (e: number): Promise<void> => {
    for (let op = await bekleyeni(e); op !== null; op = await bekleyeni(e)) await t.say(e, (await hedefleri(e))[op]!, 0, op);
  };
  const say = async (e: number, adet: number, ...oplar: number[]): Promise<void> => { for (const op of oplar) await t.say(e, adet, 0, op); };
  const ihtiyac = async (isler: number[], malzeme: number): Promise<number[]> => {
    const m = await t.tx((db) => emirlerinMalzemeIhtiyaci(db, isler));
    return isler.map((e) => (m.get(e) ?? []).filter((x) => x.malzemeNo === malzeme).reduce((n, x) => n + Number(x.brut), 0));
  };
  const stokta = async (k: Dizi): Promise<Record<string, number>> => Object.fromEntries((await s().sorgu<{ k: string; m: number }>(
    `SELECT CASE WHEN b.malzeme_id = $1 THEN '' WHEN b.malzeme_id = $2 THEN 'ikinci ' ELSE 'ürün' END || COALESCE('OP' || right(r.kaynak_adim, 2), CASE WHEN b.malzeme_id IN ($1, $2) THEN 'ham' ELSE '' END)
            || CASE WHEN b.kalite_durumu = 'serbest' THEN '' ELSE ' ' || b.kalite_durumu END || CASE WHEN b.miktar < 0 THEN ' eksi' ELSE '' END AS k,
            (sum(b.miktar) / CASE WHEN b.malzeme_id = $1 THEN 5 WHEN b.malzeme_id = $2 THEN 2 ELSE 1 END)::float8 AS m
       FROM stok_bakiye b LEFT JOIN recete_rota_statu r ON r.id = b.statu_id
      WHERE b.miktar <> 0 AND b.malzeme_id IN ($1, $2, (SELECT malzeme_no FROM uretim_emri WHERE id = $3)) GROUP BY b.malzeme_id, r.kaynak_adim, b.kalite_durumu, b.miktar < 0`, [k.ham, k.ikinci, k.id]))
    .map((x) => [x.k, x.m]));
  const temiz = async (k: Dizi, urun = 9): Promise<void> => { assert.deepEqual(await stokta(k), { ürün: urun }); };
  // Araya giren operasyonların hedefleri.
  const ekleri = async (e: number): Promise<number[]> => { const h = await hedefleri(e); return (await adimlari(e)).filter((a) => a.tur !== 'rota').map((a) => h[a.op]!); };
  // 9'u sayılmış işten 4 parçalık parti ayrılır.
  const partili = async (rota: DalAdimi[], op: number, katil: number): Promise<{ k: Dizi; kol: number }> => {
    const k = await isAc(rota);
    await say(k.id, 9, 10);
    return { k, kol: await ayir(k.id, op, 4, katil) };
  };
  return { ...t, isAc, plan, ayir, adimlari, hedefleri, hepsi, say, ihtiyac, stokta, temiz, ekleri, partili };
}
