import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DALLI, DUZ as DORT, gecKararOrtami, ONCULLU as DORT_ONCULLU } from './gec-karar-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5602: yeniden işlenen partinin bütün parçaları rework adımında yine hatalı ayrılıp hurda ya da red olunca parti kapanır; ana iş onu beklemez.
// Veriler uydurmadır; her dosya kendi veritabanıyla koşar.
const uc = (r: Rota): Rota => ({ ...r, adimlar: r.adimlar.slice(0, 3) });
// Araya giren adımlara yer kalsın diye operasyon numaraları seyrek.
const SEYREK: Rota = { ...uc(DORT), adimlar: DORT.adimlar.map((a, i) => ({ ...a, op: [100, 300, 600, 900][i]! })) };
const SEYREK_ONCULLU: Rota = { ...SEYREK, ad: 'öncüllü', adimlar: SEYREK.adimlar.map((a, i) => ({ ...a, oncul: i === 0 ? [] : [[100, 300, 600][i - 1]!] })) };
const DUZ = uc(DORT), ONCULLU = uc(DORT_ONCULLU);
export function kararlaKapanisDenemeleri(sema: string, lotlu: boolean): void {
  const t = gecKararOrtami(sema, lotlu);
  const durum = async (id: number): Promise<string> => (await t.o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [id]))!.d;
  const bekleyen = async (id: number): Promise<number> => (await t.o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum <> 'tamam'", [id]))!.n;
  // 9 parçanın 2'si hatalı ayrılır, partisi yeniden işlenmeye gider.
  const reworkte = async (x: Is): Promise<number> => {
    if (x.rota !== DALLI) await t.say(x.id, 10, 9);
    const [h] = await t.hataliylaBitir(x.id, 7, 2);
    await t.karar(h!, 'rework');
    return h!.kol;
  };
  for (const kanal of ['ret', 'terminal'] as const) for (const r of [DUZ, ONCULLU, DALLI]) for (const k of ['hurda', 'red'] as const) {
    test(`${r.ad}, ${kanal === 'ret' ? 'terminal dışı' : 'terminal'}: rework'te hepsi yine hatalı, ${k}; parti kapanır, iş 7 parçayla biter`, async () => {
      const x = await t.isAc(r, kanal);
      const kol = await reworkte(x);
      await t.karar(await t.hataliylaKolsuz(kol, 2), k);
      assert.deepEqual([await durum(kol), await bekleyen(kol)], ['iptal', 0]);
      await t.kalaniSay(x.id, 7);
      assert.equal(await durum(x.id), 'bitti');
      if (k === 'hurda') await (r === DALLI ? t.urun(x, { serbest: 7 }) : t.bitti(x, { serbest: 7 })); else await t.urun(x, { serbest: 7 });
      if (r === DALLI) assert.equal(await t.toplam(x.ikinci), 4);
    });
  }
  // Dallıda ana iş partiyi bekler, karardan önce bitemez. Katılacağı iş bitmişse parti sağlamsız biter.
  for (const r of [DUZ, ONCULLU]) for (const k of ['hurda', 'red'] as const) test(`${r.ad}: ${k} kararı iş bittikten sonra; parti kapanır, bitmiş iş değişmez`, async () => {
    const x = await t.isAc(r, 'ret');
    const kol = await reworkte(x);
    const c = await t.hataliylaKolsuz(kol, 2);
    await t.kalaniSay(x.id, 7);
    await t.karar(c, k);
    assert.deepEqual([await durum(x.id), await durum(kol), await bekleyen(kol)], ['bitti', 'bitti', 0]);
    await t.urun(x, { serbest: 7 });
  });
  for (const r of [DUZ, ONCULLU]) for (const k of ['kabul', 'sartli_kabul', 'rework'] as const) test(`${r.ad}: karar ${k}; parti kapanmaz, parçası ilerler`, async () => {
    const x = await t.isAc(r, 'ret');
    const kol = await reworkte(x);
    await t.karar(await t.hataliylaKolsuz(kol, 2), k);
    assert.equal(await durum(kol), 'planli');
    await t.kalaniSay(kol, 2);
    await t.kalaniSay(x.id, 9);
    await t.urun(x, lotlu && k === 'sartli_kabul' ? { serbest: 7, sartli: 2 } : { serbest: 9 });
  });
  test('tekrar operasyonunda iki parçadan biri yine hatalı, hurda: öteki parça işe döner', async () => {
    const x = await t.isAc(ONCULLU, 'ret');
    const kol = await reworkte(x);
    await t.say(kol, undefined, 2);
    const [c] = await t.hataliylaBitir(kol, 1, 1);
    await t.karar(c!, 'hurda');
    await t.kalaniSay(x.id, 8);
    await t.bitti(x, { serbest: 8 });
  });
  for (const k of ['kabul', 'hurda', 'red'] as const) test(`tekrar operasyonunda iki parça ayrı ayrı yine hatalı, biri hurda, öteki ${k}: iki parti kapanır`, async () => {
    const x = await t.isAc(ONCULLU, 'ret');
    const kol = await reworkte(x);
    await t.say(kol, undefined, 2);
    const ayri = await t.hataliylaKolsuz(kol, 1), kalan = await t.hatali(kol, 1);
    await t.karar(kalan, 'hurda');
    await t.karar(ayri, k);
    assert.deepEqual([await durum(kol), await bekleyen(kol)], ['iptal', 0]);
    const son = k === 'kabul' ? 8 : 7;
    await t.kalaniSay(x.id, son);
    assert.equal(await durum(x.id), 'bitti');
    await t.urun(x, { serbest: son });
  });
  test("işin bütün parçaları kendi içinde rework'ten sonra hurda olursa iş durur, kapanmaz", async () => {
    const x = await t.isAc(SEYREK, 'ret');
    await t.say(x.id, 100, 9);
    await t.karar(await t.hataliylaKolsuz(x.id, 9), 'rework');
    await t.say(x.id, undefined, 9);
    await t.karar(await t.hataliylaKolsuz(x.id, 9), 'hurda');
    assert.ok(await bekleyen(x.id) > 0);
    await assert.rejects(t.say(x.id, undefined, 9), /Emir durdu/);
  });
  test('kapanan partinin adımı geri açılmaz', async () => {
    const x = await t.isAc(DUZ, 'ret');
    const kol = await reworkte(x);
    await t.karar(await t.hataliylaKolsuz(kol, 2), 'red');
    const son = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira DESC LIMIT 1', [kol]))!.id;
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(kol)}/is-emirleri/${String(son)}/bitisi-geri-al`);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.equal(await durum(kol), 'iptal');
  });
  test('kapanan partinin ayrılmış malzemesi kalmaz; aynı karar ikinci kez verilemez, kayıt iptal edilemez', async () => {
    const x = await t.isAc(ONCULLU, 'ret');
    const kol = await reworkte(x);
    const c = await t.hataliylaKolsuz(kol, 2);
    await t.karar(c, 'hurda');
    assert.deepEqual(await t.o().sahip.sorgu('SELECT malzeme_id, miktar FROM stok_rezerve WHERE uretim_emri_id = $1 AND miktar <> 0', [kol]), []);
    const once = await t.durum(x);
    await assert.rejects(t.karar(c, 'hurda'), /kalite kararı verilmiş/);
    const iptal = await t.istek('operator', 'POST', `/uretim-emirleri/${String(kol)}/hatali-kayitlari/${String(c.kayit)}/iptal`, {});
    assert.equal(iptal.durum, 409, JSON.stringify(iptal.govde));
    assert.deepEqual([await t.durum(x), await durum(kol)], [once, 'iptal']);
  });
  test("yan yana iki parti: birinin hepsi hurda olunca yalnız o kapanır", async () => {
    const x = await t.isAc(ONCULLU, 'ret');
    await t.say(x.id, 10, 9);
    const [a, b] = await t.hataliylaBitir(x.id, 5, 2, 2);
    await t.karar(a!, 'rework'); await t.karar(b!, 'rework');
    const once = await bekleyen(b!.kol);
    await t.karar(await t.hataliylaKolsuz(a!.kol, 2), 'hurda');
    assert.deepEqual([await durum(a!.kol), await durum(b!.kol), await bekleyen(b!.kol)], ['iptal', 'planli', once]);
    await t.kalaniSay(b!.kol, 2);
    await t.kalaniSay(x.id, 7);
    await t.bitti(x, { serbest: 7 });
  });
  // İş bitmiş, partinin (3 parça) içinden 2'si yeniden ayrılmıştır; iç parti dıştakine birleşecektir.
  const icIce = async (r: Rota): Promise<{ x: Is; dis: number; ic: Awaited<ReturnType<typeof t.hatali>> }> => {
    const x = await t.isAc(r, 'ret');
    await t.say(x.id, 100, 9);
    const [h] = await t.hataliylaBitir(x.id, 6, 3);
    await t.kalaniSay(x.id, 6);
    await t.karar(h!, 'rework');
    await t.say(h!.kol, undefined, 3);
    await t.basla(h!.kol);
    return { x, dis: h!.kol, ic: await t.hatali(h!.kol, 2) };
  };
  for (const r of [SEYREK, SEYREK_ONCULLU]) {
    for (const yol of ['doğrudan', 'yeniden işlenirken'] as const) test(`${r.ad}: partinin kendi parçası hurda sayılmış, içindeki parti ${yol} hurda olur; ikisi de kapanır`, async () => {
      const { x, dis, ic } = await icIce(r);
      await t.sayimYaz(dis, -1); await t.sayimYaz(dis, 1, 'hurda'); await t.bitir(dis);
      assert.ok(await bekleyen(dis) > 0, 'içine parça gelecek parti açık kalır');
      if (yol === 'doğrudan') await t.karar(ic, 'hurda');
      else { await t.karar(ic, 'rework'); await t.karar(await t.hataliylaKolsuz(ic.kol, 2), 'hurda'); }
      assert.deepEqual([await durum(ic.kol), await bekleyen(ic.kol), await durum(dis), await bekleyen(dis)], ['iptal', 0, 'bitti', 0]);
      // Terminal dışından yazılan hurda, lot akışı açıkken lot ayrılmadığını söyler; eksi değildir.
      const uyarilar = t.uyarilar.splice(0);
      assert.ok(uyarilar.every((u) => /-H lotuna ayrılır/.test(u)), JSON.stringify(uyarilar));
      await t.bitti(x, { serbest: 6 });
    });
    test(`${r.ad}: içindeki parti hurda olur, dıştakinin kendi parçası sürer`, async () => {
      const { x, dis, ic } = await icIce(r);
      await t.bitir(dis);
      await t.karar(ic, 'rework');
      await t.karar(await t.hataliylaKolsuz(ic.kol, 2), 'hurda');
      assert.deepEqual([await durum(ic.kol), await durum(dis)], ['iptal', 'planli']);
      await t.kalaniSay(dis, 1);
      await t.bitti(x, { serbest: 7 });
    });
    test(`${r.ad}: dıştakinin kalan parçası da sonradan hurda kararı alır, son karar içtekinindir`, async () => {
      const { x, dis, ic } = await icIce(r);
      await t.bitir(dis);
      await t.karar(await t.hataliylaKolsuz(dis, 1), 'hurda');
      assert.ok(await bekleyen(dis) > 0, 'içine parça gelecek parti açık kalır');
      await t.karar(ic, 'hurda');
      assert.deepEqual([await durum(ic.kol), await durum(dis), await bekleyen(dis)], ['iptal', 'bitti', 0]);
      await t.bitti(x, { serbest: 6 });
    });
  }
  // Akış açıkken dağıtılan partinin lotu ana işte kalır (5500).
  if (!lotlu) for (const hepsi of [false, true]) test(`4 ve 5'e dağıtılmış iş: 5'liğin ${hepsi ? "hepsi hurda olur, parti durur" : "2'si hurda olur, hatalı partisi kapanır"}`, async () => {
    const x = await t.isAc(SEYREK, 'ret');
    const [a, b] = await t.dagit(x.id, [4, 5]) as [number, number];
    await t.say(b, 100, 5); await t.say(a, 100, 4);
    if (hepsi) {
      await t.karar(await t.hataliylaKolsuz(b, 5), 'rework');
      await t.say(b, undefined, 5);
      await t.karar(await t.hataliylaKolsuz(b, 5), 'hurda');
      assert.notEqual(await durum(b), 'iptal');
      assert.ok(await bekleyen(b) > 0);
      return;
    }
    const [h] = await t.hataliylaBitir(b, 3, 2);
    await t.karar(h!, 'rework');
    await t.karar(await t.hataliylaKolsuz(h!.kol, 2), 'hurda');
    assert.equal(await durum(h!.kol), 'iptal');
    await t.kalaniSay(b, 3); await t.kalaniSay(a, 4);
    await t.bitti(x, { serbest: 7 });
  });
}
// Aynı anda iki partinin kararı, bir kararın ikinci isteği ve ana işin başlatılması.
export function esanliKararDenemesi(sema: string, lotlu: boolean): void {
  const t = gecKararOrtami(sema, lotlu);
  test('10 tur: kilitlenme yok, iki parti kapanır, iş 5 parçayla biter', async () => {
    for (let tur = 0; tur < 10; tur += 1) {
      const x = await t.isAc(ONCULLU, 'ret');
      await t.say(x.id, 10, 9);
      const [a, b] = await t.hataliylaBitir(x.id, 5, 2, 2);
      const ic = [];
      for (const h of [a!, b!]) { await t.karar(h, 'rework'); ic.push(await t.hataliylaKolsuz(h.kol, 2)); }
      const s = await Promise.allSettled([t.karar(ic[0]!, 'hurda'), t.karar(ic[1]!, 'hurda'), t.karar(ic[0]!, 'hurda'), t.basla(x.id)]);
      assert.equal(s[1].status, 'fulfilled');
      assert.deepEqual([s[0].status, s[2].status].sort(), ['fulfilled', 'rejected']);
      const red = [s[0], s[2]].find((y) => y.status === 'rejected');
      assert.match(String((red as PromiseRejectedResult).reason), /kalite kararı verilmiş/);
      assert.equal(s[3].status, 'fulfilled');
      await t.sayimYaz(x.id, 4); await t.bitir(x.id);
      await t.kalaniSay(x.id, 5);
      await t.bitti(x, { serbest: 5 });
    }
  });
}
