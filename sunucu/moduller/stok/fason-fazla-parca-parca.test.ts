import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5665: lot akışında 4 adetlik parti, onayla adedinden fazlasını fasona gönderir. Dönüş nasıl bölünürse bölünsün hepsi yazılır ve stok tek dönüşle
// aynı olur; kardeşin 5 parçası yerinde kalır ve kendi fasonuna gidip döner. Veriler uydurmadır.
describe('lot akışında adedinden fazla giden partinin parça parça dönüşü (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = fasonOrtami('stok_fason_fazla_parca', { lotlu: true });
  // [yer, op, parti, miktar]; ad: lot kardeşin, partinin ya da lotsuz.
  const stok = async (x: FasonIsi, a: number, b: number): Promise<string[]> => (await t.o().sahip.sorgu<{ y: string; op: number | null; e: number | null; m: number }>(
    `SELECT CASE WHEN k.firma_yeri THEN 'firma' ELSE k.tur END AS y, (SELECT split_part(s.kaynak_adim, '-o', 2)::int FROM recete_rota_statu s WHERE s.id = b.statu_id) AS op, p.uretim_emri_id AS e, sum(b.miktar)::float8 AS m
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2, 3`, [x.k.ham]))
    .map((r) => `${r.y} ${String(r.op)} ${r.e === a ? 'kardeş' : r.e === b ? 'parti' : 'lotsuz'} ${String(r.m)}`).sort();
  const kur = async (kontrol: 'rota' | 'karantina', sayilan: number) => {
    const x = await t.isKur({ kontrol });
    const [a, b] = await t.dagit(x.k.id, [5, 4]) as [number, number];
    const isi = async (id: number): Promise<FasonIsi> => ({ ...x, k: { ...x.k, id }, isEmriId: await t.adimi(id, 20) });
    await t.say(a, 5);
    if (sayilan === 4) await t.say(b, 4);
    else { await t.basla(b); await t.sayimYaz(b, sayilan - 1); }
    return { x, a, b, xa: await isi(a), xb: await isi(b) };
  };

  for (const kontrol of ['rota', 'karantina'] as const) test(`6 gider; 3+3, 5+1, 1+5, 2+2+2 ve 4+2 dönüş tek dönüşle aynı stoğu bırakır (${kontrol})`, async () => {
    if (kontrol === 'karantina') await t.karantinaAc();
    const yer = kontrol === 'rota' ? 'kabul' : 'karantina';
    for (const donusler of [[6], [3, 3], [5, 1], [1, 5], [2, 2, 2], [4, 2]]) {
      const g = await kur(kontrol, 4);
      await t.gidis(g.xb, 6, { engelOnayi: true });
      for (const n of donusler) await t.donusYazildi(g.xb, n);
      assert.deepEqual(await stok(g.x, g.a, g.b), ['istasyon 10 kardeş 25', 'istasyon 10 lotsuz -10', `${yer} 20 lotsuz 10`, `${yer} 20 parti 20`], donusler.join('+'));
      assert.equal(await t.gidis(g.xa, 5), 0);
      await t.donusYazildi(g.xa, 5);
      assert.deepEqual(await stok(g.x, g.a, g.b), ['istasyon 10 lotsuz -10', `${yer} 20 kardeş 25`, `${yer} 20 lotsuz 10`, `${yer} 20 parti 20`], donusler.join('+'));
    }
  });
  test('9 gider: partinin kendisinden çok fazlası da tek ve parça parça döner', async () => {
    for (const donusler of [[9], [4, 5], [5, 4], [3, 3, 3]]) {
      const g = await kur('rota', 4);
      await t.gidis(g.xb, 9, { engelOnayi: true });
      for (const n of donusler) await t.donusYazildi(g.xb, n);
      assert.deepEqual(await stok(g.x, g.a, g.b), ['istasyon 10 kardeş 25', 'istasyon 10 lotsuz -25', 'kabul 20 lotsuz 25', 'kabul 20 parti 20'], donusler.join('+'));
    }
  });
  test('önceki operasyonu 2 sayılmışken 6 gider, 3+3 döner; kalan sayım eksiyi yalnız kendi adedi kadar kapatır', async () => {
    const g = await kur('rota', 2);
    await t.gidis(g.xb, 6, { engelOnayi: true });
    await t.donusYazildi(g.xb, 3);
    await t.donusYazildi(g.xb, 3);
    await t.sayimYaz(g.b, 2);
    const son = await stok(g.x, g.a, g.b);
    assert.ok(son.includes('istasyon 10 kardeş 25') && son.includes('istasyon 10 lotsuz -10'), son.join(', '));
    assert.equal(son.filter((s) => s.startsWith('kabul 20')).reduce((n, s) => n + Number(s.split(' ')[3]), 0), 30);
  });
});
