import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';
import { aileYuvarlamaFazlasi, ailedenKisilan, birimiKesirli } from './kurallar.ts';
import { yuvarlamadanKapanan } from './verilen-kurallar.ts';

// 5038: birimi dört haneli malzemede (0,3333 kg) dokuz parça 3,000 kg'dır; iş 5+4 bölününce de öyle. T numaraları kabul maddeleridir.
const KESIR = { birAdet: '0.3333', stok: '3' };
const kg = (m: number): number => Math.round(m * 1000) / 1000;

describe('5038 aile yuvarlaması: kural', () => {
  test('kesirli birim: 0,001 kg\'a sığmayan', () => {
    assert.deepEqual([['0.3333'], ['0.333'], ['5'], ['1', 3], ['3', 3]].map(([miktar, bolen]) => birimiKesirli({ miktar: miktar as string, ...(bolen === undefined ? {} : { bolen: bolen as number }) })), [true, false, false, true, false]);
  });
  test('fazla: ayrı yuvarlananların toplamı eksi toplamın yuvarlanmışı; birimleri farklı olan da (T19)', () => {
    const f = (...u: [number, string][]) => aileYuvarlamaFazlasi(u.map(([adet, miktar]) => ({ adet: BigInt(adet) * 1000n, miktar })));
    assert.deepEqual([f([5, '0.3333'], [4, '0.3333']), f([9, '0.3333']), f([4, '0.3333'], [3, '0.3333'], [2, '0.3333']), f([1, '0.0001'], [1, '0.0001'], [1, '0.0001']), f([5, '2'], [4, '2'])], [1n, 0n, 1n, 2n, 0n]);
    // 0,6666 + 0,3334 = 1,000 kg; ayrı ayrı 0,667 + 0,334.
    assert.equal(f([2, '0.3333'], [1, '0.3334']), 1n);
  });
  test('kısılan istenenin üstüne çıkmaz, zaten kısılmış olan düşer, fazla çekmiş iş ötekinin payını büyütmez', () => {
    assert.equal(ailedenKisilan({ istenen: 1n, fazla: 3n, kisiklar: [] }), 1n);
    assert.equal(ailedenKisilan({ istenen: 334n, fazla: 1n, kisiklar: [1n, 0n] }), 0n);
    assert.equal(ailedenKisilan({ istenen: 334n, fazla: 1n, kisiklar: [-1n, 0n] }), 1n);
  });
  test('kalan ihtiyaç: malzemesi verilmiş işin küsuratı kapanır; verilmemiş işin ve fazladan büyük eksiğin ihtiyacı durur', () => {
    const f = (fazla: bigint, ...u: [bigint, bigint][]) => [...yuvarlamadanKapanan(u.map(([verilen, eksik], id) => ({ id, verilen, eksik })), fazla)];
    assert.deepEqual(f(1n, [1667n, 0n], [1333n, 1n]), [[1, 1n]]);
    assert.deepEqual(f(1n, [1333n, 2n], [0n, 1n]), []);
    assert.deepEqual(f(1n, [1333n, 1n], [1333n, 1n]), [[0, 1n]]);
  });
});

describe('5038 aile yuvarlaması (gerçek PostgreSQL)', () => {
  const t = ellePayiOrtami('aile_yuvarlama');
  const { kur, say, basla, sayimYaz, bitir, dagit, kolAyir, verildi, stok, toplam, denkMi, yolla, kim, o } = t;
  const ham = async (k: Dizi): Promise<number> => (await stok(k.ham))['null'] ?? 0;
  const iki = async (k: Dizi, adetler = [5, 4]): Promise<number[]> => dagit(k.id, adetler);
  const durur = (is: Promise<unknown>, eksik: string): Promise<void> => assert.rejects(is, new RegExp(`yetmiyor; ${eksik} eksik`));

  for (const [ad, adetler, sira] of [['5+4', [5, 4], [0, 1]], ['önce 4 (T14)', [5, 4], [1, 0]], ['4+3+2 (T2)', [4, 3, 2], [0, 1, 2]], ['dokuz tek', Array<number>(9).fill(1), [8, 1, 2, 3, 4, 5, 6, 7, 0]]] as const) {
    test(`T1: dağıtılmış ${ad}, son adıma kadar; stok 3,000 biter, ayrılan kalmaz (T21)`, async () => {
      const k = await kur(KESIR);
      const isler = await iki(k, [...adetler]);
      for (const i of sira) await say(isler[i]!, adetler[i]!);
      assert.equal(await ham(k), 0);
      if (adetler.length === 9) return;
      // Sonraki adımlar ters sırayla: kısılan küsurat başka işte aranmaz.
      for (const i of [...sira].reverse()) await say(isler[i]!, adetler[i]!);
      assert.equal(await toplam(k.ham), 3);
      for (const i of sira) await say(isler[i]!, adetler[i]!);
      await denkMi(k);
    });
  }
  for (const onceKol of [false, true]) test(`T9, T14: birleşen kol, ${onceKol ? 'önce kol' : 'önce üst'}`, async () => {
    const k = await kur(KESIR);
    const kol = await kolAyir(k.id, 1, 4);
    for (const adim of [1, 2]) for (const [e, n] of onceKol === (adim === 1) ? [[kol, 4], [k.id, 5]] as const : [[k.id, 5], [kol, 4]] as const) { await say(e, n); assert.ok(await ham(k) >= 0); }
    assert.equal(await ham(k), 0);
    await say(k.id, 9);
    await denkMi(k);
  });
  test('T13: kol ikinci adımdan ayrılır; ilk adımı üst iş dokuz adetle saymıştır', async () => {
    for (const onceKol of [false, true]) {
      const k = await kur(KESIR);
      await say(k.id, 9);
      const kol = await kolAyir(k.id, 2, 4);
      for (const [e, n] of onceKol ? [[kol, 4], [k.id, 5]] as const : [[k.id, 5], [kol, 4]] as const) await say(e, n);
      await say(k.id, 9);
      await denkMi(k);
    }
  });
  test('T3: tek tek sayım', async () => {
    const k = await kur(KESIR);
    const [a, b] = await iki(k) as [number, number];
    await basla(a); await basla(b);
    for (const e of [a, b, a, b, a, b, a]) await sayimYaz(e, 1);
    assert.equal(await ham(k), 0);
    await bitir(a); await bitir(b);
    for (let i = 0; i < 2; i++) { await say(b, 4); await say(a, 5); }
    await denkMi(k);
  });
  test('T4: gerçek eksik durdurur; bölünmüş işte de', async () => {
    const k = await kur({ ...KESIR, stok: '2.999' });
    const [a, b] = await iki(k) as [number, number];
    await say(a, 5);
    await durur(say(b, 4), '0.001');
    assert.equal(await ham(k), 0.999);
  });
  test('T5, T12: geri al, yeniden say; hepsi geri alınınca stok ilk hâlindedir', async () => {
    const k = await kur(KESIR);
    const [a, b] = await iki(k) as [number, number];
    await basla(a); await sayimYaz(a, 4);
    await basla(b); await sayimYaz(b, 3);
    assert.equal(await ham(k), 0);
    await sayimYaz(a, -1); await sayimYaz(a, 1);
    assert.equal(await ham(k), 0);
    // Eksik çektiği küsuratı geri vermez: elinde kalan üç parça 1,000 kg'dır.
    await sayimYaz(b, -1);
    assert.equal(await ham(k), 0.333);
    await sayimYaz(b, 1);
    assert.equal(await ham(k), 0);
    await sayimYaz(b, -4); await sayimYaz(b, 4);
    assert.equal(await ham(k), 0);
    await sayimYaz(b, -4); await sayimYaz(a, -5);
    assert.equal(await ham(k), 3);
    assert.equal(await toplam(k.ham), 3);
  });
  for (const birAdet of ['0.3333', '0.0001', '0.0007']) test(`T12: rastgele say ve azalt, ${birAdet} kg: aile payından en çok iş sayısı eksi bir küsurat sapar, eksi satır yoktur`, async () => {
    const k = await kur({ birAdet, stok: '8' });
    const isler = await iki(k, [3, 3, 3]);
    const sayilan = [1, 1, 1];
    for (const e of isler) await basla(e);
    let tohum = 5038;
    const zar = (n: number): number => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return Math.floor((tohum / 2147483648) * n); };
    for (let adim = 0; adim < 24; adim++) {
      const i = zar(3), hedef = zar(4);
      if (hedef === sayilan[i]) continue;
      await sayimYaz(isler[i]!, hedef - sayilan[i]!);
      sayilan[i] = hedef;
      const adet = sayilan.reduce((x, y) => x + y, 0);
      const pay = Math.ceil(adet * Number(birAdet) * 1000 - 1e-6) / 1000;
      assert.ok(Math.abs(kg(8 - await ham(k)) - pay) <= 0.002 + 1e-9, `${JSON.stringify(sayilan)}: çekilen ${String(kg(8 - await ham(k)))}, pay ${String(pay)}`);
      assert.ok(Object.values(await stok(k.ham)).every((m) => m >= 0), JSON.stringify(await stok(k.ham)));
    }
    for (const [i, e] of isler.entries()) if (sayilan[i]! > 0) await sayimYaz(e, -sayilan[i]!);
    assert.equal(await ham(k), 8);
  });
  test('T6: bir kilo elle verilmiş; elle verilen bir kez kullanılır', async () => {
    const k = await kur(KESIR);
    await verildi(k, '1');
    const [a, b] = await iki(k) as [number, number];
    for (let i = 0; i < 3; i++) { await say(a, 5); await say(b, 4); }
    await denkMi(k);
  });
  for (const torun of [false, true]) test(`T10: iki iş aynı anda sayılır${torun ? ' (iki kez bölünmüş)' : ''}`, async () => {
    const k = await kur({ birAdet: '0.3337', stok: '4' });
    const [bes, a] = await iki(k) as [number, number];
    const b = torun ? (await dagit(bes, [3, 2]))[0]! : bes;
    await basla(a); await basla(b);
    // Başlatma birer parça saymıştır. İkinci sayım, birincisi kaydedilmeden başlar; birincinin çektiğini görmeden kendi payını hesaplamamalıdır.
    let ikinci: Promise<unknown> | undefined;
    await yolla(async (db) => {
      await emirSayim(db, kim('operator'), a, { tur: 'saglam', adet: 1 });
      ikinci = sayimYaz(b, 1);
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
    });
    await ikinci;
    // 2 + 2 parça 1,335 kg'dır; ilk sayım görülmeseydi 1,336 çekilirdi.
    assert.equal(await ham(k), 2.665);
  });
  test('T11: tam bölünen birimde sonuç değişmez', async () => {
    const k = await kur();
    const [a, b] = await iki(k) as [number, number];
    await say(a, 5); await say(b, 4);
    assert.equal(await ham(k), 0);
  });
  test('T17: aynı istasyonda bölünmemiş ikinci işe kendi 3,000 kg\'ı kalır', async () => {
    const k = await kur({ ...KESIR, stok: '6' });
    const [a, b] = await iki(k) as [number, number];
    await say(a, 5); await say(b, 4);
    assert.equal(await ham(k), 3);
  });
  test('T18: hurda aile payını örtmez; bölünen iş bölünmemişle aynı çeker', async () => {
    const cek = async (bol: boolean): Promise<number> => {
      const k = await kur({ ...KESIR, stok: '4' });
      if (bol) { const [a, b] = await iki(k) as [number, number]; await say(a, 4, 1); await say(b, 4); } else await say(k.id, 8, 1);
      return kg(4 - await ham(k));
    };
    assert.equal(await cek(true), await cek(false));
  });
  test('T18: hurdası olan işin kısılmış küsuratı yeniden kısılmaz', async () => {
    const k = await kur({ ...KESIR, stok: '4' });
    const [a, b] = await iki(k) as [number, number];
    await basla(b); await sayimYaz(b, 3);
    await basla(a); await sayimYaz(a, 4); await sayimYaz(a, 1, 'hurda');
    await sayimYaz(b, -1); await sayimYaz(b, 1);
    assert.equal(await ham(k), 0.666);
  });
});
