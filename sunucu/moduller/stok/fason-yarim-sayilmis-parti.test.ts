import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5626: önceki operasyonu yarım sayılmış parti onayla fasona gider ve döner. Dönüş sayım bitmeden de yazılır, kardeşin payı değişmez, kalan
// sayım eksiyi kapatır. Veriler uydurmadır.
// Lot akışı açıkken bölünen işin lotu 5500 ile ayrılır; o girince `true` da koşar.
for (const lotlu of [false]) describe(`yarım sayılmış partinin fason dönüşü (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, { timeout: 280_000 }, () => {
  const t = fasonOrtami(`stok_yarim_parti_${lotlu ? 'acik' : 'kapali'}`, { lotlu });
  const kur = async (elle = '0', is: Parameters<typeof t.isKur>[0] = {}) => {
    const x = await t.isKur(is);
    if (elle !== '0') await t.verildi(x.k, elle);
    const [a, b] = await t.dagit(x.k.id, [5, 4]) as [number, number];
    const isi = async (id: number): Promise<FasonIsi> => ({ ...x, k: { ...x.k, id }, isEmriId: await t.adimi(id, 20) });
    return { x, a, b, xa: await isi(a), xb: await isi(b) };
  };
  // Yer ve hâl başına toplam (lotlar toplanır), sıfırlar gelmez.
  const stok = async (x: FasonIsi): Promise<[string, number | null, number][]> => (await t.o().sahip.sorgu<{ y: string; op: number | null; m: number }>(
    `SELECT k.tur AS y, (SELECT split_part(s.kaynak_adim, '-o', 2)::int FROM recete_rota_statu s WHERE s.id = b.statu_id) AS op, sum(b.miktar)::float8 AS m
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 GROUP BY 1, 2 HAVING sum(b.miktar) <> 0 ORDER BY 1, 2`, [x.k.ham])).map((r) => [r.y, r.op, r.m]);

  for (const elle of ['0', '10', '45']) for (const sayilan of [1, 3]) test(`${sayilan} sayılmış, 5 gider ve döner, kalanı sonra sayılır; elle verilen ${elle} kg`, async () => {
    const g = await kur(elle);
    await t.basla(g.a);
    if (sayilan > 1) await t.sayimYaz(g.a, sayilan - 1);
    await t.gidis(g.xa, 5, { engelOnayi: true });
    await t.donusYazildi(g.xa, 5);
    assert.deepEqual((await stok(g.x)).filter((s) => s[1] !== null), [['istasyon', 10, 5 * sayilan - 25], ['kabul', 20, 25]]);
    await t.sayimYaz(g.a, 5 - sayilan);
    assert.deepEqual((await stok(g.x)).filter((s) => s[1] !== null), [['kabul', 20, 25]]);
    await t.say(g.b, 4);
    // Kardeşin elle verilenden saydığı stokta görünmez; ikisi birlikte dört parçadır.
    const son = await stok(g.x), kardesin = son.find((s) => s[0] === 'istasyon' && s[1] === 10)?.[2] ?? 0;
    assert.ok(Math.abs(kardesin + await t.elleKalan(g.x) - 20) < 0.002, JSON.stringify(son));
    assert.deepEqual(son.filter((s) => s[1] !== 10), [['kabul', 20, 25]]);
  });
  test('kısmi dönüş 2 + 3; kardeşin sayılmış parçası yerinde kalır ve kendi fasonuna gider', async () => {
    const g = await kur();
    await t.say(g.b, 4);
    await t.basla(g.a);
    await t.gidis(g.xa, 5, { engelOnayi: true });
    await t.donusYazildi(g.xa, 2);
    await t.donusYazildi(g.xa, 3);
    await t.gidis(g.xb, 4);
    await t.donusYazildi(g.xb, 4);
    await t.sayimYaz(g.a, 4);
    assert.deepEqual(await stok(g.x), [['kabul', 20, 45]]);
  });
  test('girişte karantinaya giren dönüş: 2 sayılmışken 5 döner, karar bekler; kalan sayım eksiyi kapatır', async () => {
    await t.o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'EP-KRN', 'karantina' FROM stok_depo ORDER BY id LIMIT 1");
    const g = await kur('0', { kontrol: 'eski', fasonEk: { kontrolTuru: 'gkk' } });
    await t.basla(g.a);
    await t.sayimYaz(g.a, 1);
    await t.gidis(g.xa, 5, { engelOnayi: true });
    await t.donusYazildi(g.xa, 5);
    await t.sayimYaz(g.a, 3);
    assert.deepEqual((await stok(g.x)).filter((s) => s[1] !== null), [['karantina', 20, 25]]);
  });
  test('firmadakinden çok dönüş yine reddedilir', async () => {
    const g = await kur();
    await t.basla(g.a);
    await t.gidis(g.xa, 3, { engelOnayi: true });
    const once = await stok(g.x);
    assert.equal((await t.donus(g.xa, 4)).durum, 409);
    assert.deepEqual(await stok(g.x), once);
  });
});
