import assert from 'node:assert/strict';
import type { DalAdimi, Dizi, OrtamSecenegi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5470: malzemesi başta olmayan iş, malzemesi ilk operasyonunda olan eşiyle aynı stoğu bırakır. Eş, aynı rotanın öndeki malzemesiz operasyonları
// olmayan hâlidir; iki işe aynı adımlar uygulanır, hâl hâl stok karşılaştırılır. Veriler uydurmadır.
export interface Rota { ad: string; adimlar: DalAdimi[]; ek?: number; malzemesiz: number[] }
export const ROTALAR: Rota[] = [
  { ad: 'başa ek operasyon', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }], ek: 5, malzemesiz: [5] },
  { ad: 'malzeme ikinci operasyonda', adimlar: [{ op: 10 }, { op: 20, ham: '5' }, { op: 30 }], malzemesiz: [10] },
  { ad: 'malzeme son operasyonda', adimlar: [{ op: 10 }, { op: 20 }, { op: 30, ham: '5' }], malzemesiz: [10, 20] },
];
// 5483: aynı kural öncüllü rotada.
export const ONCULLU: Rota = { ad: 'öncüllü, malzeme ikinci operasyonda', malzemesiz: [10], adimlar: [{ op: 10, oncul: [] }, { op: 20, ham: '5', oncul: [10] }, { op: 30, oncul: [20] }] };
export const IKI_DAL: Rota = {
  ad: 'iki dal', malzemesiz: [10],
  adimlar: [{ op: 10, dal: 'A', oncul: [] }, { op: 20, dal: 'A', ham: '5', oncul: [10] }, { op: 30, dal: 'B', ikinci: '2', oncul: [] }, { op: 40, oncul: [20, 30] }],
};
export type Is = Dizi & { rota: Rota; es: boolean };
// İşin başına, planlamanın ekranındaki uçtan, malzemesiz ek operasyon koyar.
export const ekKoyucu = ({ o, istek, surum }: Pick<ReturnType<typeof hataliElleOrtami>, 'o' | 'istek' | 'surum'>) => async (id: number, opNo = 5, oncekiOpNo: number | null = null): Promise<void> => {
  const m = (await o().sahip.tek<{ m: number; t: number }>('SELECT makine_id AS m, operasyon_tipi_id AS t FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND makine_id IS NOT NULL LIMIT 1', [id]))!;
  const c = await istek('yonetici', 'POST', `/adimli-emirler/${String(id)}/ek-adim`, {
    oncekiOpNo, opNo, tur: 'ek', ad: 'Hazırlık', operasyonTipiId: m.t, kaynak: { tur: 'makine', id: m.m }, ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, aciklama: null, surum: await surum(id),
  });
  assert.equal(c.durum, 200, JSON.stringify(c.govde));
};
export function malzemesizIlkAdimOrtami(ad: string, secenek: OrtamSecenegi = {}) {
  const t = hataliElleOrtami(ad, secenek);
  const { o, istek } = t;
  const ekKoy = ekKoyucu(t);
  const isAc = async (rota: Rota, stok: string, es: boolean, ekSonra = false): Promise<Is> => {
    const esAdimlari = (): DalAdimi[] => rota.adimlar.filter((a) => !rota.malzemesiz.includes(a.op)).map((a) => (a.oncul === undefined ? a : { ...a, oncul: a.oncul.filter((p) => !rota.malzemesiz.includes(p)) }));
    const x = await t.kur({ adimlar: es ? esAdimlari() : rota.adimlar, stok });
    if (!es && !ekSonra && rota.ek !== undefined) await ekKoy(x.id, rota.ek);
    return { ...x, rota, es };
  };
  // Hâl başına ham malzeme ve ürün; hâl, parçayı bırakan operasyonun numarasıdır.
  const durum = async (x: Is): Promise<unknown> => o().sahip.sorgu(
    `SELECT CASE b.malzeme_id WHEN $1 THEN 'ham' WHEN $2 THEN 'ikinci' ELSE 'ürün' END AS kart, right(s.kaynak_adim, 2) AS hal, b.kalite_durumu AS kalite, sum(b.miktar)::float8 AS m
       FROM stok_bakiye b LEFT JOIN recete_rota_statu s ON s.id = b.statu_id
      WHERE b.malzeme_id IN ($1, $2, (SELECT malzeme_no FROM uretim_emri WHERE id = $3)) GROUP BY 1, 2, 3 HAVING sum(b.miktar) <> 0 OR bool_or(b.miktar <> 0) ORDER BY 1, 2 NULLS FIRST, 3`, [x.ham, x.ikinci, x.id]);
  // Ayrılan: işin kendisinde ve kollarında ayrı ayrı.
  const ayrilan = async (x: Is): Promise<unknown> => o().sahip.sorgu(
    `SELECT CASE r.malzeme_id WHEN $1 THEN 'ham' WHEN $2 THEN 'ikinci' ELSE 'ürün' END AS kart, right(s.kaynak_adim, 2) AS hal, r.uretim_emri_id = $3 AS kendi, sum(r.miktar)::float8 AS m
       FROM stok_rezerve r LEFT JOIN recete_rota_statu s ON s.id = r.statu_id
      WHERE r.malzeme_id IN ($1, $2, (SELECT malzeme_no FROM uretim_emri WHERE id = $3)) GROUP BY 1, 2, 3 HAVING sum(r.miktar) <> 0 ORDER BY 1, 2 NULLS FIRST, 3`, [x.ham, x.ikinci, x.id]);
  const var_ = (x: Is, op: number): boolean => !x.es || !x.rota.malzemesiz.includes(op);
  // Parça parça sayım: ilk parça başlatmada, sonra verilen adetler.
  const say = async (x: Is, op: number, adetler: number[], hurda = 0, emir = x.id): Promise<void> => {
    if (!var_(x, op)) return;
    await t.basla(emir, op);
    for (const [i, n] of adetler.entries()) if (n - (i === 0 ? 1 : 0) > 0) await t.sayimYaz(emir, n - (i === 0 ? 1 : 0));
    if (hurda > 0) await t.sayimYaz(emir, hurda, 'hurda');
    await t.bitir(emir);
  };
  const duzelt = async (x: Is, op: number, fark: number, emir = x.id): Promise<void> => {
    if (!var_(x, op)) return;
    const k = (await o().sahip.tek<{ id: number; adet: number }>(
      `SELECT k.id, k.adet FROM uretim_sayimi k JOIN uretim_emirleri_is_emri i ON i.id = k.is_emri_id
        WHERE i.uretim_emri_id = $1 AND i.op_no = $2 AND k.tur = 'saglam' AND k.adet > 0 ORDER BY k.adet DESC LIMIT 1`, [emir, op]))!;
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${String(emir)}/elle-duzeltme`, { sayimId: k.id, adet: k.adet + fark, hurdaNedeniId: null, neden: 'ORN düzeltme' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const oplar = (r: Rota): number[] => [...(r.ek === undefined ? [] : [r.ek]), ...r.adimlar.map((a) => a.op)];
  // İki işe aynı adımları uygular; her adımdan sonra stoklar ve yazılan uyarılar aynıdır, hiçbir satır eksiye düşmez.
  const eslesir = async (rota: Rota, stok: string, adimlar: ((x: Is) => Promise<void>)[], g: { ekSonra?: boolean; eksi?: boolean } = {}): Promise<[Is, Is]> => {
    const [x, es] = [await isAc(rota, stok, false, g.ekSonra), await isAc(rota, stok, true)];
    for (const [i, a] of adimlar.entries()) {
      t.uyarilar.splice(0);
      await a(es);
      const beklenen = t.uyarilar.splice(0);
      await a(x);
      const yazilan = t.uyarilar.splice(0);
      assert.deepEqual([await durum(x), await ayrilan(x)], [await durum(es), await ayrilan(es)], `${rota.ad}, ${String(i + 1)}. adım`);
      assert.equal(yazilan.length, beklenen.length, JSON.stringify([yazilan, beklenen]));
      if (g.eksi !== true) assert.deepEqual(yazilan, []);
    }
    return [x, es];
  };
  return { ...t, ekKoy, isAc, durum, sayAdim: say, duzelt, oplar, eslesir, var_ };
}
