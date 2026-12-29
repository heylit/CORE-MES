import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { acikAdimKalanlari, bitmisAdimHedefleri, planlanacakIsEmirleri } from '../uretim-emirleri/disari.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5069: bir mamul için birden çok parça işleyen dal adımında hatalı ayırma parçayla ölçülür. 9 mamul, mamul başına 3 parça (27); A dalı 5 kg
// hammadde, B dalı 2 kg ikinci malzeme, OP60 iki dalı birleştirir. Ölçü: kalan parça sayılır, iş biter, iki malzeme de artmaz ve eksiye düşmez.
export const rota = (bir: number, iki = bir, b = 1): DalAdimi[] => [
  { op: 10, dal: 'A', oncul: [], ham: '5', carpan: bir }, { op: 20, dal: 'A', oncul: [10], carpan: iki },
  { op: 40, dal: 'B', oncul: [], ikinci: '2', carpan: b }, { op: 60, oncul: [20, 40] },
];
export const HURDA = { kabul: false, sartli_kabul: false, rework: false, hurda: true } as const;
export type Karar = keyof typeof HURDA;
// Üçe bölünmeyen adette stokta duran fazla (kg).
export const FAZLA = 0.01;
export function carpanliHataliOrtami(ad: string) {
  const t = hataliElleOrtami(ad);
  const { kur, denkMi, karar, say, tx, o, stok } = t;
  type Is = Awaited<ReturnType<typeof kur>>;
  // Her iş kendi toplamını binde birine yukarı yuvarlar: üçe bölünmeyen adet kola ayrılınca kol başına bir binde kayar (çarpansız işte de öyle).
  // O durumlarda stokta 10 gram fazla vardır.
  const bitti = async (x: Is, fazla = 0): Promise<void> => {
    if (fazla === 0) await denkMi(x);
    else {
      const m = (await o().sahip.sorgu<{ m: number }>('SELECT miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1', [x.ham])).map((s) => s.m);
      assert.ok(m.every((n) => n >= 0) && Math.abs(m.reduce((a, n) => a + n, 0) - fazla) < 0.004, JSON.stringify(await stok(x.ham)));
    }
    await denkMi(x, 0, x.ikinci);
  };
  const adet = async (e: number): Promise<number> => (await o().sahip.tek<{ adet: number }>('SELECT adet FROM uretim_emri WHERE id = $1', [e]))!.adet;
  // Planın ve terminalin okuduğu hedef; biten adımda aynı kuralın sonucu.
  const adimi = async (e: number, op: number): Promise<number> =>
    (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!.id;
  const hedef = async (e: number, op: number): Promise<number | undefined> => {
    const ie = await adimi(e, op);
    return tx(async (db) => (await planlanacakIsEmirleri(db)).find((i) => i.id === ie)?.adimAdedi ?? (await bitmisAdimHedefleri(db, [e])).get(ie));
  };
  // Malzeme hesabının okuduğu kalan: plan ve terminalde görünmeyen adımı da bilir.
  const kalan = async (e: number, op: number): Promise<number | undefined> => {
    const ie = await adimi(e, op);
    return (await tx((db) => acikAdimKalanlari(db, [e]))).get(ie)?.kalan;
  };
  const hedefler = (e: number, ...oplar: number[]) => Promise.all(oplar.map((op) => hedef(e, op)));
  const reworkBitir = async (h: Ayrilan, n: number): Promise<void> => { await say(h.kol, n); await say(h.kol, n); };
  const kararVer = async (h: Ayrilan, k: Karar, n: number): Promise<void> => { await karar(h, k); if (k === 'rework') await reworkBitir(h, n); };
  return { ...t, bitti, adet, hedef, kalan, hedefler, reworkBitir, kararVer };
}

// Her karar kendi dosyasında koşar.
export function kararTestleri(k: Karar): void {
  describe(`5069 çarpanlı dal adımında hatalı parça, ${k} (gerçek PostgreSQL)`, () => {
    const t = carpanliHataliOrtami(`stok_carpanli_${k}`);
    const { kanalSec, kur, dagit, hataliylaBitir, karar, reworkBitir, kararVer, kalan, say, stok, toplam, bitti, adet, hedef, hedefler } = t;
    before(() => { kanalSec('ret'); });
    for (const n of [1, 3, 9, 10, 26]) test(`27 parçanın ${String(n)} tanesi hatalı, ${k}`, async () => {
      const x = await kur({ adimlar: rota(3), stok: n % 3 === 0 ? '45' : '45.01' });
      const [h] = await hataliylaBitir(x.id, 27 - n, n) as [Ayrilan];
      assert.equal(h.kolAcildi, true);
      assert.equal(await adet(x.id), 9);
      const sag = Math.floor((27 - n) / 3);
      assert.deepEqual(await hedefler(x.id, 10, 20, 40, 60), [27 - n, 27 - n, 9, sag], 'kararı bekleyen parça gelecek sayılmaz');
      assert.equal(await hedef(h.kol, 10), undefined, 'karar beklerken planda ve terminalde görünmez');
      assert.equal(await kalan(h.kol, 10), n, 'görünmezken de kolun hedefi parçadır');
      await karar(h, k);
      if (k === 'rework') {
        assert.equal(await hedef(h.kol, 10), n, 'onaylanınca hedefiyle görünür');
        await reworkBitir(h, n);
      }
      assert.equal(await adet(x.id), 9);
      const gelen = HURDA[k] ? 27 - n : 27, mamul = Math.floor(gelen / 3);
      assert.deepEqual(await hedefler(x.id, 10, 20, 40, 60), [27 - n, gelen, 9, mamul]);
      await say(x.id, gelen, 0, 20); await say(x.id, 9, 0, 40);
      assert.equal(await hedef(x.id, 60), mamul);
      if (mamul > 0) await say(x.id, mamul, 0, 60);
      // Hurdanın eksilttiği mamulün öteki parçaları işin elinde durur.
      if (HURDA[k]) assert.ok(Math.abs(await toplam(x.ham) - (n % 3 === 0 ? 0 : FAZLA) - (gelen - mamul * 3) * 5 / 3) < 0.004, JSON.stringify(await stok(x.ham)));
      else await bitti(x, n % 3 === 0 ? 0 : FAZLA);
    });
    test(`20 sağlamdan sonra kalan 7 parçanın tamamı, ${k}`, async () => {
      const x = await kur({ adimlar: rota(3), stok: '45.01' });
      const [h] = await hataliylaBitir(x.id, 20, 7) as [Ayrilan];
      await kararVer(h, k, 7);
      const gelen = HURDA[k] ? 20 : 27, mamul = Math.floor(gelen / 3);
      await say(x.id, gelen, 0, 20); await say(x.id, 9, 0, 40); await say(x.id, mamul, 0, 60);
      if (!HURDA[k]) await bitti(x, FAZLA);
    });
    test(`art arda 8 ve 8 parça, ${k}`, async () => {
      const x = await kur({ adimlar: rota(3), stok: '45.01' });
      const [a, b] = await hataliylaBitir(x.id, 11, 8, 8) as [Ayrilan, Ayrilan];
      assert.deepEqual(await hedefler(x.id, 10, 20, 60), [11, 11, 3]);
      await kararVer(a, k, 8); await kararVer(b, 'kabul', 8);
      const gelen = HURDA[k] ? 19 : 27;
      assert.deepEqual(await hedefler(x.id, 20, 60), [gelen, Math.floor(gelen / 3)]);
      await say(x.id, gelen, 0, 20); await say(x.id, 9, 0, 40); await say(x.id, Math.floor(gelen / 3), 0, 60);
      if (!HURDA[k]) await bitti(x, FAZLA);
    });
    test(`dalın ikinci adımında 9 parça, ${k}`, async () => {
      const x = await kur({ adimlar: rota(3) });
      await say(x.id, 27);
      const [h] = await hataliylaBitir(x.id, 18, 9) as [Ayrilan];
      assert.deepEqual(await hedefler(x.id, 20, 40, 60), [18, 9, 6]);
      await kararVer(h, k, 9);
      const mamul = HURDA[k] ? 6 : 9;
      await say(x.id, 9, 0, 40);
      assert.equal(await hedef(x.id, 60), mamul);
      await say(x.id, mamul, 0, 60);
      if (!HURDA[k]) await bitti(x);
    });
    test(`mamul başına 4 parçalık 1 mamulde 1 parça, ${k}`, async () => {
      const x = await kur({ adet: 1, adimlar: rota(4), stok: '5' });
      const [h] = await hataliylaBitir(x.id, 3, 1) as [Ayrilan];
      assert.deepEqual(await hedefler(x.id, 10, 20, 60), [3, 3, 0]);
      await kararVer(h, k, 1);
      assert.deepEqual(await hedefler(x.id, 20, 60), HURDA[k] ? [3, 0] : [4, 1]);
      await say(x.id, HURDA[k] ? 3 : 4, 0, 20);
    });
    test(`partinin içinde 5 parça, ${k}`, async () => {
      const x = await kur({ adimlar: rota(3), stok: '45.01' });
      const [a, b] = await dagit(x.id, [5, 4]) as [number, number];
      const [h] = await hataliylaBitir(a, 10, 5) as [Ayrilan];
      await kararVer(h, k, 5);
      const gelen = HURDA[k] ? 10 : 15;
      await say(a, gelen, 0, 20); await say(a, 5, 0, 40); await say(a, Math.floor(gelen / 3), 0, 60);
      await say(b, 12, 0, 10); await say(b, 12, 0, 20); await say(b, 4, 0, 40); await say(b, 4, 0, 60);
      if (!HURDA[k]) await bitti(x, FAZLA);
    });
  });
}
