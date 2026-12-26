import assert from 'node:assert/strict';
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';

// 5181: dallı işte önce başka bir adımın (ya da aynı adımın) hatalı parçası ayrılmışken sonraki kaydın bir kısmına karar verilir. Ölçü, operatörün
// aynı parçaları baştan ayrı ayrı girmiş olmasıdır: referans test içinde koşar. İş her dizide sonuna kadar yürür. describe içinde bir kez çağrılır.
export type Karar = 'kabul' | 'sartli_kabul' | 'rework' | 'hurda' | 'red';
export interface Kayit { id: number; op: number; adet: number; hedef: number }
export interface Adim { id: number; op: number; tur: string; durum: string; asil: number; adet: number | null; tekrar: boolean; onculler: number[]; carpan: number | null }
export const DALLI: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [10, 30] }];
export const IC_ICE: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 40, dal: 'A', oncul: [10] }, { op: 50, oncul: [40, 30] }];
export const DERIN: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [20, 30] }, { op: 60, oncul: [50] }];
export const DUZ: DalAdimi[] = [{ op: 10, ham: '5' }, { op: 30, ikinci: '2' }, { op: 50 }];

export function kismiKararOrtami(ad: string) {
  const t = fasonOrtami(ad);
  const sorgu = <T>(sql: string, p: unknown[]): Promise<T[]> => t.o().sahip.sorgu(sql, p) as Promise<T[]>;
  const adimlar = (e: number): Promise<Adim[]> => sorgu<Adim>(
    `SELECT i.id, i.op_no AS op, i.tur, i.durum, COALESCE(h.op, i.op_no) AS asil, h.adet, COALESCE(h.tekrar, false) AS tekrar, d.adet_carpani AS carpan,
        ARRAY(SELECT p.op_no FROM uretim_emirleri_is_emri_onculu o JOIN uretim_emirleri_is_emri p ON p.id = o.oncul_is_emri_id WHERE o.is_emri_id = i.id ORDER BY 1) AS onculler
       FROM uretim_emirleri_is_emri i LEFT JOIN uretim_emirleri_is_emri_dali d ON d.is_emri_id = i.id
       LEFT JOIN LATERAL (SELECT k.adet, k.tekrar_is_emri_id = i.id AS tekrar, a.op_no AS op FROM uretim_emirleri_hatali_kaydi k JOIN uretim_emirleri_is_emri a ON a.id = k.is_emri_id
         WHERE k.hedef_emir_id = i.uretim_emri_id AND i.id IN (k.kalite_is_emri_id, k.rework_is_emri_id, k.tekrar_is_emri_id) LIMIT 1) h ON true
      WHERE i.uretim_emri_id = $1 ORDER BY i.sira`, [e]);
  const emir = async (id: number) => (await sorgu<{ durum: string; adet: number; birlesme: number | null }>('SELECT durum, adet, birlesme_op_no AS birlesme FROM uretim_emri WHERE id = $1', [id]))[0]!;
  const say = async (e: number, isEmriId: number, adet: number): Promise<void> => {
    await t.makineVer(e, true);
    if ((await sorgu<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))[0]!.d === 'bekliyor') {
      await t.tx((db) => emirBaslat(db, t.kim('operator'), e, undefined, undefined, isEmriId));
    }
    const yaz = async (n: number): Promise<void> => { const c = await t.tx((db) => emirSayim(db, t.kim('operator'), e, { tur: 'saglam', adet: n }, { isEmriId })); if (c.uyari !== null) t.uyarilar.push(c.uyari); };
    if (adet > 0) {
      await yaz(1);
      await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), e, 'onay', isEmriId));
      if (adet > 1) await yaz(adet - 1);
    }
    const b = await t.tx((db) => emirBitir(db, t.kim('operator'), e, undefined, undefined, isEmriId));
    if (b.uyari !== null) t.uyarilar.push(b.uyari);
  };
  const adimi = async (e: number, sec: number | 'tekrar'): Promise<Adim> => {
    const a = (await adimlar(e)).filter((x) => x.durum !== 'tamam' && (sec === 'tekrar' ? x.tekrar : x.op === sec)).at(-1);
    if (a === undefined) throw new Error(`adım yok: ${String(sec)}`);
    return a;
  };
  const ayir = async (e: number, sec: number | 'tekrar', adet: number, ek: object = {}): Promise<Kayit> => {
    const a = await adimi(e, sec);
    await t.makineVer(e, true);
    if (a.durum === 'bekliyor') await t.tx((db) => emirBaslat(db, t.kim('operator'), e, undefined, undefined, a.id));
    const c = await t.istek<{ kayitId: number; hedefEmir: { id: number }; uyari: string | null }>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'EP-H', adet, isEmriId: a.id, ...ek });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return { id: c.govde.kayitId, op: a.op, adet, hedef: c.govde.hedefEmir.id };
  };
  const karar = async (h: Kayit, k: Karar, adet?: number): Promise<Kayit> => {
    const c = await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.id, { karar: k, not: 'ORN not', ncrKimlik: null, ...(adet === undefined ? {} : { adet }), beklenenAdet: h.adet }));
    if (c.uyari !== null && !/Emir durdu: bütün parça/.test(c.uyari)) t.uyarilar.push(c.uyari);
    if (adet === undefined) return h;
    const y = (await sorgu<{ id: number; hedef: number }>('SELECT id, hedef_emir_id AS hedef FROM uretim_emirleri_hatali_kaydi WHERE bolunen_kayit_id = $1 ORDER BY id DESC LIMIT 1', [h.id]))[0]!;
    h.adet -= adet;
    return { ...h, id: y.id, hedef: y.hedef, adet };
  };
  // Kendi kaydının rework ve tekrar adımları kayıttaki adetle, rota adımları o adıma gelen parçayla sayılır; kollar önce yürür.
  const reworkuYurut = async (e: number, dur: 'rework' | 'tekrar' = 'tekrar'): Promise<void> => {
    for (const a of await adimlar(e)) if (a.adet !== null && a.durum !== 'tamam' && (dur === 'tekrar' || !a.tekrar)) await say(e, a.id, a.adet);
  };
  const kollar = (e: number): Promise<{ id: number; adet: number; op: number; birlesme: number | null; durum: string }[]> => sorgu(
    `SELECT DISTINCT e.id, k.adet, COALESCE(z.op, a.op_no) AS op, e.birlesme_op_no AS birlesme, e.durum FROM uretim_emri e JOIN uretim_emirleri_hatali_kaydi k ON k.hedef_emir_id = e.id
       JOIN uretim_emirleri_is_emri a ON a.id = k.is_emri_id
       LEFT JOIN LATERAL (WITH RECURSIVE y(id) AS (SELECT a.id UNION SELECT q.is_emri_id FROM uretim_emirleri_hatali_kaydi q JOIN y ON y.id = q.tekrar_is_emri_id)
         SELECT min(i.op_no) AS op FROM y JOIN uretim_emirleri_is_emri i ON i.id = y.id) z ON true
      WHERE e.ust_emir_id = $1 ORDER BY e.id`, [e]);
  const yurut = async (x: Dizi, rota: readonly DalAdimi[], adet: number, kayip: { op: number; adet: number } | null = null): Promise<void> => {
    const ardil = (op: number): number | null => rota.find((a, i) => (a.oncul === undefined ? rota[i - 1]?.op === op : a.oncul.includes(op)))?.op ?? null;
    for (const k of await kollar(x.id)) for (const a of await adimlar(k.id)) if (a.durum !== 'tamam' && (await emir(k.id)).durum !== 'iptal') await say(k.id, a.id, (await emir(k.id)).adet);
    for (let n = 0; n < 30; n += 1) {
      const a = (await adimlar(x.id)).find((y) => y.durum !== 'tamam');
      if (a === undefined) break;
      if (a.adet !== null) { await say(x.id, a.id, a.adet); continue; }
      let kayipli = false;
      for (let op = kayip === null ? null : ardil(kayip.op); op !== null; op = ardil(op)) kayipli ||= op === a.op;
      const kolda = (await kollar(x.id)).filter((k) => { for (let op: number | null = k.op; op !== null && op !== k.birlesme; op = ardil(op)) if (op === a.op) return true; return false; });
      await say(x.id, a.id, adet * (rota.find((y) => y.op === a.op)?.carpan ?? 1) - kolda.reduce((m, k) => m + k.adet, 0) - (kayipli ? kayip!.adet : 0));
    }
  };
  const urun = async (x: Dizi): Promise<number> => (await sorgu<{ m: number }>(
    'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b WHERE b.malzeme_id = (SELECT malzeme_no FROM uretim_emri WHERE id = $1)', [x.id]))[0]!.m;
  // Kolun yapısı: ek adımların numarası sırasına bağlıdır, türleriyle karşılaştırılır.
  const yapi = async (kol: number) => {
    const l = await adimlar(kol);
    const ad = (op: number): string => { const a = l.find((y) => y.op === op)!; return a.tur === 'rota' || a.op % 10 === 0 ? String(a.op) : a.tur; };
    return { birlesme: (await emir(kol)).birlesme, adet: (await emir(kol)).adet, adimlar: l.map((a) => [ad(a.op), a.onculler.map(ad), a.carpan]) };
  };
  const sonuc = async (x: Dizi) => {
    const denk = async (m: number) => ({ stok: await t.toplam(m), eksi: (await sorgu<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [m]))[0]!.n, ayrilan: await sorgu('SELECT miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1', [m]) });
    return { durum: (await emir(x.id)).durum, urun: await urun(x), ham: await denk(x.ham), ikinci: await denk(x.ikinci), uyarilar: t.uyarilar.splice(0) };
  };
  // Emrin kalan bütün parçası adımda hatalı ayrılır ve karara bağlanır; rework adımı da sayılır, tekrar adımı açık kalır.
  const hepsi = async (e: number, sec: number | 'tekrar', k: Karar, adet = 4): Promise<Kayit> => {
    const h = await karar(await ayir(e, sec, adet), k);
    if (k === 'rework') await reworkuYurut(e, 'rework');
    return h;
  };
  return { ...t, sorgu, adimlar, adimi, emir, adimiSay: say, ayir, karar, hepsi, reworkuYurut, yurut, yapi, sonuc, urun };
}

// uyarili: baştan ayrı girişte de çıkan uyarı dizinin konusu değildir, yalnız eşitliğe bakılır.
export interface Dizilis {
  ad: string; rota: DalAdimi[]; once: (t: KismiKararOrtami, e: number) => Promise<unknown>; op: number | 'tekrar'; kayitOp: number; birlesme: number | null; adet?: number; ilkAdet?: number; uyarili?: boolean; urun?: number;
  sonra?: (t: KismiKararOrtami, x: Dizi) => Promise<unknown>;
}
export type KismiKararOrtami = ReturnType<typeof kismiKararOrtami>;
// Dört parçanın biri ayrı karar alır: kısmi kararla ve baştan ayrı kayıtla koşulur, kolun yapısı ve işin sonu karşılaştırılır.
export async function karsilastir(t: KismiKararOrtami, d: Dizilis, bir: Karar, kalan: Karar): Promise<void> {
  const adet = d.adet ?? 4, n = d.ilkAdet ?? 1, kaybolur = (k: Karar): boolean => k === 'hurda' || k === 'red';
  const kos = async (ayri: boolean) => {
    const x = await t.kur({ adet: 4, stok: '20', adimlar: d.rota });
    await d.once(t, x.id);
    let ilk: Kayit, oteki: Kayit;
    if (ayri) { ilk = await t.ayir(x.id, d.op, n); oteki = await t.ayir(x.id, d.op, adet - n); await t.karar(ilk, bir); } else { oteki = await t.ayir(x.id, d.op, adet); ilk = await t.karar(oteki, bir, n); }
    const kol = await t.yapi(ilk.hedef);
    if (!kaybolur(bir)) assert.equal(kol.birlesme, d.birlesme);
    await t.karar(oteki, kalan);
    await d.sonra?.(t, x);
    await t.yurut(x, d.rota, 4, kaybolur(bir) ? { op: d.kayitOp, adet: n } : kaybolur(kalan) ? { op: d.kayitOp, adet: adet - n } : d.urun === undefined ? null : { op: d.rota[0]!.op, adet: 4 - d.urun });
    return { kol, sonuc: await t.sonuc(x) };
  };
  const kismi = await kos(false);
  assert.deepEqual(kismi, await kos(true));
  assert.deepEqual([kismi.sonuc.durum, d.uyarili === true ? [] : kismi.sonuc.uyarilar, kismi.sonuc.ham.eksi, kismi.sonuc.ikinci.eksi], ['bitti', [], 0, 0]);
  if (!kaybolur(bir) && !kaybolur(kalan)) assert.equal(kismi.sonuc.urun, d.urun ?? 4);
}
