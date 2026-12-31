import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5701: fasona gitmiş parça iş bölününce partilere yeniden dağıtılmaz; giden ana işte kalır, yalnız gitmemiş adet bölünür. Her denemede gidiş
// kayıtlarının toplamı, firmadaki stok ve işlerin adedi birlikte ölçülür. Veriler uydurmadır; parça başına 5 kg.
for (const lotlu of [false, true]) describe(`fasona giden parça bölünmez (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, { timeout: 280_000 }, () => {
  const t = fasonOrtami(`stok_giden_bolunmez_${lotlu ? 'acik' : 'kapali'}`, { lotlu });
  const kolu = async (x: FasonIsi, id: number): Promise<FasonIsi> => ({ ...x, k: { ...x.k, id }, isEmriId: await t.adimi(id, 20) });
  // OP10 bitmiş 9 adetlik iş; istenen kadarı fasona gider.
  const giden = async (n: number, g: Parameters<typeof t.isKur>[0] = {}): Promise<FasonIsi> => {
    const x = await t.isKur(g);
    await t.say(x.k.id, 9);
    if (n > 0) assert.equal(await t.gidis(x, n), 0);
    return x;
  };
  const dagitilir = async (x: FasonIsi, adetler: readonly number[]): Promise<FasonIsi[]> => Promise.all((await t.dagit(x.k.id, [...adetler])).map((id) => kolu(x, id)));
  const surum = async (id: number): Promise<number> => (await t.o().sahip.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [id]))!.s;
  const dagitDene = async (x: FasonIsi, adetler: readonly number[]) => t.istek<{ mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${x.k.id}/partilere-dagit`, { surum: await surum(x.k.id), partiler: adetler.map((adet) => ({ adet })) });
  const kolDene = async (x: FasonIsi, adet: number) => t.istek<{ mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${x.k.id}/bol`, { adimSira: 2, adet, birlesmeOpNo: 30, surum: await surum(x.k.id) });
  const reddi = (c: { durum: number; govde: { mesaj?: string } }, metin: string): void => { assert.equal(c.govde.mesaj, metin); assert.ok(c.durum === 400 || c.durum === 409, String(c.durum)); };
  // Daha kaç adet gider: teker teker, reddedilene kadar.
  const dahaGider = async (x: FasonIsi): Promise<number> => {
    for (let n = 0; ; n += 1) { const c = await t.gidisYaz(x, 1); if (c.durum !== 200) return n; assert.equal(c.govde.tasinamayan ?? 0, 0, 'giden parça stokta da gider'); }
  };
  // [gidiş kaydı net toplamı, firmadaki adet, işlerin adet toplamı]
  const olcu = async (x: FasonIsi, isler: readonly FasonIsi[]): Promise<number[]> => {
    const say = async (sql: string, d: unknown[]): Promise<number> => (await t.o().sahip.tek<{ n: number }>(sql, d))!.n;
    return [
      await say("SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_emirleri_fason_hareketi WHERE yon = 'gidis' AND is_emri_id = ANY($1)", [isler.map((i) => i.isEmriId)]),
      (await t.firmada(x)).reduce((n, [, m]) => n + Number(m), 0) / 5 + (await yolda(x)),
      await say('SELECT sum(adet)::int AS n FROM uretim_emri WHERE id = ANY($1)', [isler.map((i) => i.k.id)]),
    ];
  };
  const yolda = async (x: FasonIsi): Promise<number> => (await t.o().sahip.tek<{ n: number }>("SELECT COALESCE(sum(b.miktar), 0)::float8 / 5 AS n FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.tur = 'yolda' AND k.firma_id IS NULL", [x.k.ham]))!.n;

  test('4 gitmiş işte yalnız 5 dağıtılır; ana iş 4 adetle açık kalır, toplam 9 gider, hepsi döner ve ana iş biter', async () => {
    const x = await giden(4);
    reddi(await dagitDene(x, [5, 4]), '4 adet fasona gönderildi, ana işte kalır; partilerin toplamı 5 olmalı.');
    const p = await dagitilir(x, [3, 2]), hepsi = [x, ...p];
    const ana = await t.o().sahip.tek<{ adet: number; ust: boolean }>('SELECT adet, ust_kayit AS ust FROM uretim_emri WHERE id = $1', [x.k.id]);
    assert.deepEqual({ ...ana }, { adet: 4, ust: false });
    const firmalar = await t.o().sahip.sorgu<{ f: number }>('SELECT fason_firma_id AS f FROM uretim_emirleri_is_emri WHERE id = ANY($1)', [p.map((i) => i.isEmriId)]);
    assert.deepEqual(firmalar.map((f) => f.f), [x.firma, x.firma], 'partinin fason firması korunur');
    assert.deepEqual([await dahaGider(x), await dahaGider(p[0]!), await dahaGider(p[1]!)], [0, 3, 2]);
    assert.deepEqual(await olcu(x, hepsi), [9, 9, 9]);
    for (const [i, n] of [[p[0]!, 3], [x, 4], [p[1]!, 2]] as const) await t.donusYazildi(i, n);
    assert.deepEqual((await t.stokOzeti(x)).map(([, s, q, m]) => [s, q, m]).reduce((n, [, , m]) => n + Number(m), 0), 45);
    assert.equal((await t.stokOzeti(x)).every((s) => s[3] > 0 && s[1] === 20), true, JSON.stringify(await t.stokOzeti(x)));
    await t.istasyonaAl(x);
    for (const [i, n] of [[x, 4], [p[0]!, 3], [p[1]!, 2]] as const) {
      if ((await t.o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = $1', [i.isEmriId]))!.d !== 'tamam') assert.equal(await t.tamamla(i), 200);
      await t.say(i.k.id, n);
    }
    await t.denkMi(x.k);
  });
  test('kalan 1 ya da 0 ise neden dağıtılamadığı yazılır; kalan 1 kol olarak ayrılır', async () => {
    const x = await giden(8), y = await giden(9);
    reddi(await dagitDene(x, [1, 1]), '8 adet fasona gönderildi, ana işte kalır; kalan 1 adet iki partiye dağıtılamaz.');
    reddi(await dagitDene(y, [5, 4]), '9 adet fasona gönderildi, ana işte kalır; dağıtılacak adet kalmadı.');
    reddi(await kolDene(y, 1), '9 adet fasona gönderildi, ana işte kalır; bölünecek adet kalmadı.');
    const kol = await kolu(x, await t.kolAyir(x.k.id, 2, 1));
    assert.deepEqual([await dahaGider(x), await olcu(x, [x, kol])], [0, [8, 8, 9]]);
  });
  test('dönen, gidenin içindedir: 2 dönse de hepsi dönse de 5 bölünür', async () => {
    for (const don of [2, 4]) {
      const x = await giden(4);
      await t.donusYazildi(x, don);
      const c = await dagitDene(x, [4, 3]);
      assert.equal(c.durum, 400);
      assert.match(c.govde.mesaj!, /artilerin toplamı 5 olmalı/);
      const p = await dagitilir(x, [3, 2]);
      assert.deepEqual([await dahaGider(x), await dahaGider(p[0]!), await dahaGider(p[1]!), (await olcu(x, [x, ...p]))[0]], [0, 3, 2, 9]);
    }
  });
  test('kol: gitmemiş adet kadar ayrılır, fazlası nedeniyle reddedilir', async () => {
    const x = await giden(7);
    reddi(await kolDene(x, 4), '7 adet fasona gönderildi, ana işte kalır; en çok 2 adet bölünebilir.');
    const kol = await kolu(x, await t.kolAyir(x.k.id, 2, 2));
    assert.deepEqual([await dahaGider(x), await olcu(x, [x, kol])], [0, [7, 7, 9]]);
    assert.equal(await dahaGider(kol), 2);
    assert.deepEqual(await olcu(x, [x, kol]), [9, 9, 9]);
  });
  test('OP10 sürerken: dağıtım reddedilir, OP20 kolu gitmemiş adetle sınırlıdır', async () => {
    const x = await t.isKur();
    await t.basla(x.k.id);
    await t.sayimYaz(x.k.id, 5);
    assert.equal(await t.gidis(x, 4), 0);
    assert.notEqual((await dagitDene(x, [3, 2])).durum, 200);
    reddi(await kolDene(x, 6), '4 adet fasona gönderildi, ana işte kalır; en çok 5 adet bölünebilir.');
    await t.kolAyir(x.k.id, 2, 5);
    assert.equal((await t.o().sahip.tek<{ a: number }>('SELECT adet AS a FROM uretim_emri WHERE id = $1', [x.k.id]))!.a, 4);
    assert.equal(await dahaGider(x), 0);
  });
  test('OP10 hurdası: 8 sağlamın 4 ü gitmişse 4 dağıtılır, ana iş daha göndermez', async () => {
    const x = await t.isKur();
    await t.say(x.k.id, 8, 1);
    assert.equal(await t.gidis(x, 4), 0);
    const p = await dagitilir(x, [2, 2]);
    assert.deepEqual([await dahaGider(x), await dahaGider(p[0]!), await dahaGider(p[1]!)], [0, 2, 2]);
    assert.deepEqual((await olcu(x, [x, ...p])).slice(0, 2), [8, 8]);
  });
  test('art arda bölme: ayrılan kol ile giden ayrı ayrı bir kez düşülür; parti de aynı kurala uyar', async () => {
    const x = await giden(0), kol = await kolu(x, await t.kolAyir(x.k.id, 2, 4));
    assert.equal(await t.gidis(x, 3), 0);
    reddi(await kolDene(x, 3), '3 adet fasona gönderildi, ana işte kalır; en çok 2 adet bölünebilir.');
    const ikinci = await kolu(x, await t.kolAyir(x.k.id, 2, 2));
    assert.deepEqual([await dahaGider(x), await dahaGider(kol), await dahaGider(ikinci)], [0, 4, 2]);
    assert.deepEqual(await olcu(x, [x, kol, ikinci]), [9, 9, 9]);
    const y = await giden(4), [p1, p2] = await dagitilir(y, [3, 2]) as [FasonIsi, FasonIsi];
    assert.equal(await t.gidis(p1, 1), 0);
    const alt = await dagitilir(p1, [1, 1]);
    const isler = [y, p1, p2, ...alt];
    for (const i of isler) await dahaGider(i);
    assert.deepEqual(await olcu(y, isler), [9, 9, 9]);
  });
  test('gidiş düzeltilince: sıfırda 9, ikide 7 dağıtılır; bölmeden sonra ana iş yalnız kendi payını yeniden gönderir', async () => {
    for (const [dogru, adetler] of [[0, [5, 4]], [2, [4, 3]]] as const) {
      const x = await giden(4);
      assert.equal((await t.gidisDuzelt(x, dogru)).durum, 200);
      const p = await dagitilir(x, adetler);
      for (const i of p) await dahaGider(i);
      assert.deepEqual((await olcu(x, [x, ...p])), [9, 9, 9]);
    }
    const x = await giden(4), p = await dagitilir(x, [3, 2]);
    assert.notEqual((await t.gidisDuzelt(x, 5)).durum, 200);
    assert.equal((await t.gidisDuzelt(x, 2)).durum, 200);
    assert.equal(await dahaGider(x), 2);
    for (const i of p) await dahaGider(i);
    assert.deepEqual(await olcu(x, [x, ...p]), [9, 9, 9]);
  });
  test('aynı anda gidiş ve bölme, dönüş ve bölme: toplam 9 u aşmaz', async () => {
    for (const once of ['gidis', 'bolme'] as const) {
      const x = await giden(4);
      const v = await surum(x.k.id);
      const bol = () => t.istek<{ altEmirIdleri: number[] }>('planlama', 'POST', `/adimli-emirler/${x.k.id}/partilere-dagit`, { surum: v, partiler: [{ adet: 3 }, { adet: 2 }] });
      const git = () => t.gidisYaz(x, 5);
      const [a, b] = once === 'gidis' ? await Promise.all([git(), bol()]) : (await Promise.all([bol(), git()])).reverse() as [Awaited<ReturnType<typeof git>>, Awaited<ReturnType<typeof bol>>];
      assert.equal([a.durum, b.durum].filter((d) => d === 200).length, 1, `${String(a.durum)} ${String(b.durum)}`);
      const p = b.durum === 200 ? await Promise.all(b.govde.altEmirIdleri.map((id) => kolu(x, id))) : [];
      for (const i of [x, ...p]) await dahaGider(i);
      assert.deepEqual(await olcu(x, [x, ...p]), [9, 9, 9]);
    }
    const x = await giden(4), v = await surum(x.k.id);
    const [d, b] = await Promise.all([t.donus(x, 4), t.istek<{ altEmirIdleri: number[] }>('planlama', 'POST', `/adimli-emirler/${x.k.id}/partilere-dagit`, { surum: v, partiler: [{ adet: 3 }, { adet: 2 }] })]);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    const p = b.durum === 200 ? await Promise.all(b.govde.altEmirIdleri.map((id) => kolu(x, id))) : await dagitilir(x, [3, 2]);
    for (const i of [x, ...p]) await dahaGider(i);
    assert.equal((await olcu(x, [x, ...p]))[0], 9);
  });
  test('gitmemiş işte bölme değişmez: 5 ve 4', async () => {
    const x = await giden(0), p = await dagitilir(x, [5, 4]);
    for (const i of p) await dahaGider(i);
    assert.deepEqual(await olcu(x, [x, ...p]), [9, 9, 9]);
  });
});
