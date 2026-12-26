import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5206: parti hatalı ayırıp işe katılır, karar sonra gelir. Parça katıldığı işin adına durur; karar onu orada bulur.
const ROTALAR: Record<'dallı' | 'öncüllü' | 'öncülsüz', readonly DalAdimi[]> = {
  dallı: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 25, dal: 'A', oncul: [20] }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [25, 30] }],
  öncüllü: [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10] }, { op: 25, oncul: [20] }, { op: 50, oncul: [25] }],
  öncülsüz: [{ op: 10, ham: '5' }, { op: 20 }, { op: 25 }, { op: 50 }],
};
type Rota = keyof typeof ROTALAR;
const KARARLAR = ['kabul', 'hurda', 'rework'] as const;
type Karar = (typeof KARARLAR)[number];

describe('5206 katılan partinin hatalısı (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = hataliElleOrtami('stok_katilan_hatali');
  type Is = Awaited<ReturnType<typeof t.kur>>;
  const ADET = 6;
  // Parti OP 20'yi sayar, OP 25'te hatalısını ayırır; son adımı bitince ana işe katılır. Ara adımda ayrılan, partinin sonraki adımından önce döner; katılmayı bekletir.
  async function katilan(rota: Rota, parti: number, hatalilar: readonly number[], elle?: string): Promise<{ x: Is; parti: number; h: Ayrilan[] }> {
    const x = await t.kur({ adet: ADET, stok: '30', adimlar: [...ROTALAR[rota]] });
    if (elle !== undefined) await t.verildi(x, elle);
    await t.say(x.id, ADET, 0, 10);
    const k = await t.kolAyir(x.id, 2, parti, 50);
    await t.say(k, parti);
    const h = await t.hataliylaBitir(k, parti - hatalilar.reduce((a, n) => a + n, 0), ...hatalilar);
    await t.kalaniSay(k, parti - hatalilar.reduce((a, n) => a + n, 0));
    return { x, parti: k, h };
  }
  const ayrilan = async (x: Is): Promise<{ e: number; m: number }[]> =>
    t.o().sahip.sorgu('SELECT uretim_emri_id AS e, sum(miktar)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 GROUP BY 1 HAVING sum(miktar) <> 0 ORDER BY 1', [x.ham]);
  const anaAdimlar = async (x: Is, rota: Rota, adet: number): Promise<void> => {
    for (const op of [20, 25]) await t.say(x.id, adet, 0, op);
    if (rota === 'dallı') await t.say(x.id, ADET, 0, 30);
  };
  const temiz = async (x: Is): Promise<void> => {
    assert.deepEqual(await t.stok(x.ham), {});
    assert.deepEqual(await ayrilan(x), []);
    assert.deepEqual(t.uyarilar.splice(0), []);
  };
  const kararVer = async (h: Ayrilan, k: Karar, adet: number): Promise<void> => {
    assert.equal((await t.karar(h, k)).uyari ?? null, null);
    if (k === 'rework') await t.kalaniSay(h.kol, adet);
  };

  for (const rota of ['dallı', 'öncüllü', 'öncülsüz'] as const) for (const k of KARARLAR) for (const n of [1, 2]) {
    test(`${rota}: parti katıldıktan sonra ${String(n)} hatalıya ${k}; iş durmadan biter`, async () => {
      t.uyarilar.splice(0);
      const { x, h } = await katilan(rota, 3, [n]);
      await kararVer(h[0]!, k, n);
      await anaAdimlar(x, rota, 3);
      await t.say(x.id, ADET - (k === 'hurda' ? n : 0));
      await temiz(x);
    });
  }

  // Kabulle hurda ayrı kararlardır: ikisi de katılmadan sonra ya da biri katılmadan önce.
  for (const once of [false, true]) test(`iki hatalı, biri kabul biri hurda; ${once ? 'kabul katılmadan önce' : 'ikisi de katıldıktan sonra'}`, async () => {
    const x = await t.kur({ adet: ADET, stok: '30', adimlar: [...ROTALAR.öncüllü] });
    await t.say(x.id, ADET, 0, 10);
    const k = await t.kolAyir(x.id, 2, 3, 50);
    await t.say(k, 3);
    const [a, b] = await t.hataliylaBitir(k, 1, 1, 1);
    if (once) await kararVer(a!, 'kabul', 1);
    await t.kalaniSay(k, once ? 2 : 1);
    if (!once) await kararVer(a!, 'kabul', 1);
    await kararVer(b!, 'hurda', 1);
    await anaAdimlar(x, 'öncüllü', 3);
    await t.say(x.id, ADET - 1);
    await temiz(x);
  });
  for (const k of KARARLAR) {
    test(`karar ana işin son sayımından sonra: ${k}; önceki adımda parça kalmaz`, async () => {
      const { x, h } = await katilan('öncüllü', 3, [1]);
      await anaAdimlar(x, 'öncüllü', 3);
      await t.basla(x.id);
      await t.sayimYaz(x.id, ADET - 2);
      await kararVer(h[0]!, k, 1);
      if (k !== 'hurda') await t.sayimYaz(x.id, 1);
      await t.bitir(x.id);
      await temiz(x);
    });
    test(`ana iş kendi parçasını saymışken karar: ${k}; ana işin ve başka işin ayrılanı eksilmez`, async () => {
      const baska = await t.kur({ adet: 2, stok: '10', adimlar: [...ROTALAR.öncüllü] });
      await t.say(baska.id, 2, 0, 10);
      const { x, h } = await katilan('öncüllü', 3, [1]);
      const baskaOnce = await ayrilan(baska);
      await t.basla(x.id, 20);
      await t.sayimYaz(x.id, 1);
      const once = await ayrilan(x);
      const kendi = (l: { e: number; m: number }[]): number => l.filter((r) => r.e === x.id).reduce((a, r) => a + r.m, 0);
      await kararVer(h[0]!, k, 1);
      // Kabulde ve rework'te hatalının parçası (5 kg) ana işe eklenir, hurdada tükenir; ana işin kendi 25 kg'ı durur.
      assert.equal(kendi(once), 25);
      assert.equal(kendi(await ayrilan(x)), k === 'hurda' ? 25 : 30);
      assert.deepEqual(await ayrilan(baska), baskaOnce);
      await t.sayimYaz(x.id, 1);
      await t.bitir(x.id);
      await t.say(x.id, 3, 0, 25);
      await t.say(x.id, ADET - (k === 'hurda' ? 1 : 0));
      await temiz(x);
    });
    test(`terminalde ve elle verilen malzemeyle: ${k}`, async () => {
      t.kanalSec('terminal');
      try {
        for (const elle of [undefined, '10', '30']) {
          const { x, h } = await katilan('öncüllü', 3, [1], elle);
          await kararVer(h[0]!, k, 1);
          await anaAdimlar(x, 'öncüllü', 3);
          await t.say(x.id, ADET - (k === 'hurda' ? 1 : 0));
          await temiz(x);
        }
      } finally { t.kanalSec('ret'); }
    });
  }
  // Arşive alınan parti işe katılmamıştır; durumu katılanınkiyle aynıdır, sonuç bugünkü gibi kalır.
  for (const k of ['kabul', 'hurda'] as const) test(`parti hatalısı beklerken arşive alınır, sonra ${k}: ana işin adından yalnız o parça çıkar`, async () => {
    const x = await t.kur({ adet: ADET, stok: '30', adimlar: [...ROTALAR.öncüllü] });
    await t.say(x.id, ADET, 0, 10);
    const p = await t.kolAyir(x.id, 2, 3, 50);
    const [h] = await t.hataliylaBitir(p, 2, 1);
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(p)}/arsive-al`, { surum: await t.surum(p), onay: true });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await ayrilan(x), [{ e: x.id, m: 25 }]);
    await assert.rejects(t.karar(h!, 'rework'), /Arşivdeki emirde rework/u);
    await t.karar(h!, k);
    assert.deepEqual((await ayrilan(x)).filter((r) => r.e === x.id), [{ e: x.id, m: 20 }]);
    assert.ok(Object.values(await t.stok(x.ham)).every((m) => m >= 0), JSON.stringify(await t.stok(x.ham)));
    t.uyarilar.splice(0);
  });
  test('karar ile ana işin sayımı aynı anda: kilitlenmez, parça bir kez düşer', async () => {
    for (let i = 0; i < 4; i += 1) for (const k of ['kabul', 'hurda'] as const) {
      const { x, h } = await katilan('öncüllü', 3, [1]);
      await t.basla(x.id, 20);
      const s = await Promise.allSettled([t.karar(h[0]!, k), t.sayimYaz(x.id, 1)]);
      for (const r of s) if (r.status === 'rejected') throw r.reason;
      await t.sayimYaz(x.id, 1);
      await t.bitir(x.id);
      await t.say(x.id, 3, 0, 25);
      await t.say(x.id, ADET - (k === 'hurda' ? 1 : 0));
      await temiz(x);
    }
  });
});

describe('5206 katılan partinin hatalısı, ana işin parçası fasondayken (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = fasonOrtami('stok_katilan_hatali_fason');
  for (const k of ['kabul', 'hurda'] as const) test(`karar ${k}: fasondaki parça yerinde kalır, iş durmadan biter`, async () => {
    const x = await t.isKur({ adet: 6, stok: '30', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }], fasonOp: 30 });
    await t.say(x.k.id, 6);
    const p = await t.kolAyir(x.k.id, 2, 3, 30);
    await t.basla(p);
    await t.sayimYaz(p, 1);
    const h = await t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${p}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1 });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await t.bitir(p);
    await t.say(x.k.id, 3);
    assert.equal(await t.gidis(x, 5), 0, 'karar beklemeyen bütün parça gider');
    const giden = await t.firmada(x);
    const sonuc = await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.govde.kayitId, { karar: k, not: 'ORN not', ncrKimlik: null }));
    assert.equal(sonuc.uyari, null);
    assert.deepEqual(await t.firmada(x), giden);
    if (k === 'kabul') assert.equal(await t.gidis(x, 1), 0, 'kabul edilen de gider');
    const biten = k === 'kabul' ? 6 : 5;
    await t.donusYazildi(x, biten);
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    await t.say(x.k.id, biten);
    assert.deepEqual(await t.stok(x.k.ham), {});
    assert.deepEqual(t.uyarilar.splice(0), []);
  });
});
