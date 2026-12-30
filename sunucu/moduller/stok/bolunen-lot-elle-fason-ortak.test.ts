import assert from 'node:assert/strict';
import type { OrtamSecenegi } from './elle-payi-ortak.test.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5607: elle malzeme verilip bölünen işin partisi fasona gider. Lot başına ölçü ve düzeltmeden önceki gidiş; describe içinde bir kez çağrılır.
export interface IkiParti { x: FasonIsi; a: number; b: number; xa: FasonIsi; xb: FasonIsi }
export function elleFasonOrtami(ad: string, secenek: OrtamSecenegi = { lotlu: true }) {
  const t = fasonOrtami(ad, secenek);
  const { o, dagit, say, tamamla } = t;
  const kolIsi = async (x: FasonIsi, emir: number): Promise<FasonIsi> => ({ ...x, isEmriId: await t.adimi(emir, 20) });
  // [lotun işi, yer, kalite, kg]
  const lotlar = (x: FasonIsi) => o().sahip.sorgu<{ e: number; y: string; q: string; m: number }>(
    `SELECT p.uretim_emri_id AS e, CASE WHEN k.firma_yeri THEN 'firma' WHEN k.tur = 'istasyon' THEN 'istasyon' ELSE 'giris' END AS y, b.kalite_durumu AS q, sum(b.miktar)::float8 AS m
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, [x.k.ham]).then((l) => l.map((r) => [r.e, r.y, r.q, r.m]));
  const kartlar = (emir: number) => o().sahip.sorgu<{ adet: number }>("SELECT adet FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND durum = 'acik' ORDER BY id", [emir]).then((l) => l.map((r) => r.adet));
  // Düzeltmeden önce yazılmış gidiş gibi: parça firmaya ana işin lotunda geçer.
  const eskiGibi = async (x: FasonIsi, is: () => Promise<unknown>): Promise<void> => {
    await o().sahip.sorgu('ALTER TABLE stok_uretim_lotu_emri DISABLE TRIGGER USER');
    const sil = await o().sahip.sorgu<{ kisi_id: number }>('DELETE FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1 RETURNING kisi_id', [x.k.id]);
    assert.equal(sil.length, 1);
    await is();
    await o().sahip.sorgu('INSERT INTO stok_uretim_lotu_emri (uretim_emri_id, kisi_id) VALUES ($1, $2)', [x.k.id, sil[0]!.kisi_id]);
    await o().sahip.sorgu('ALTER TABLE stok_uretim_lotu_emri ENABLE TRIGGER USER');
  };
  const kur = async (elle = '45', once = true, is: Parameters<typeof t.isKur>[0] = {}): Promise<IkiParti> => {
    const x = await t.isKur(is);
    await t.verildi(x.k, elle);
    if (!once) await say(x.k.id, 9);
    const [a, b] = await dagit(x.k.id, [5, 4]) as [number, number];
    if (once) { await say(a, 5); await say(b, 4); }
    return { x, a, b, xa: await kolIsi(x, a), xb: await kolIsi(x, b) };
  };
  const bitir = async (g: IkiParti): Promise<void> => {
    assert.deepEqual([await tamamla(g.xa), await tamamla(g.xb), await t.firmada(g.x)], [200, 200, []]);
    await t.istasyonaAl(g.x);
    await say(g.a, 5); await say(g.b, 4);
    await t.denkMi(g.x.k);
  };
  // Sayılıp tüketilene kadar stoktaki ile stoğa dönmemiş elle verilenin toplamı değişmez.
  const denge = async (x: FasonIsi, toplam: number): Promise<void> => { assert.ok(Math.abs(await t.toplam(x.k.ham) + await t.elleKalan(x) - toplam) < 0.0005, JSON.stringify(await lotlar(x))); };
  const satiri = async (x: FasonIsi, emir: number): Promise<unknown[]> => (await lotlar(x)).filter((r) => r[0] === emir);
  return { ...t, kolIsi, lotlar, kartlar, eskiGibi, kurIki: kur, bitirIki: bitir, denge, satiri };
}
