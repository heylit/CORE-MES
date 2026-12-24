import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami, type Cevap } from './elle-payi-ortak.test.ts';

// 5010: aynı anda iki kişi. Kurulum ve ölçü elle-payi-ortak.test.ts dosyasındadır; K numaraları kabul maddeleridir.
describe('5010 elle verilen malzemenin payı: aynı anda iki kişi (gerçek PostgreSQL)', () => {
  const { kanalSec, o, kim, istek, surum, kur, ver, verildi, makineVer, dagit, yolla, uyarilar, sayimYaz, basla, bitir, say, pay, denkMi } = ellePayiOrtami('stok_elle_payi_esanli');

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('K20: iki kişi aynı anda; sayım, dağıtma, çıkış ve geri alma birbirini bekler', async () => {
      const bekle = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
      // İki parti birer birer aynı anda sayar.
      const k = await kur();
      await verildi(k, '10');
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      await basla(a); await basla(b);
      for (let i = 0; i < 3; i += 1) await Promise.all([sayimYaz(a, 1), sayimYaz(b, 1)]);
      await sayimYaz(a, 1); await Promise.all([bitir(a), bitir(b)]);
      await say(a, 5); await say(b, 4);
      await denkMi(k);
      // Stokta 2 eksikken ana işte kalan elle verilen ikisine birden yetmez: ikinci sayım birinciyi bekler, onun aldığını bir daha almaz.
      const n = await kur({ stok: '45' });
      await verildi(n, '10');
      await say(n.id, 9);
      for (const tablo of ['stok_bakiye', 'stok_rezerve']) await o().sahip.sorgu(`UPDATE ${tablo} SET miktar = miktar - 2 WHERE malzeme_id = $1`, [n.ham]);
      const [n1, n2] = await dagit(n.id, [5, 4]) as [number, number];
      await basla(n1); await sayimYaz(n1, 3);
      await basla(n2); await sayimYaz(n2, 2);
      let ikinci: Promise<unknown> | undefined;
      await yolla(async (db) => {
        await emirSayim(db, kim('operator'), n1, { tur: 'saglam', adet: 1 });
        ikinci = sayimYaz(n2, 1).then(() => null, (h: unknown) => (h as Error).message);
        await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
      });
      const cevap = await ikinci;
      assert.match(String(kanal === 'ret' ? cevap : uyarilar.splice(0)[0]), /2 eksik/);
      assert.equal(await pay(n1, n.ham) + await pay(n2, n.ham), kanal === 'ret' ? 7 : 10);
      for (const once of ['dagitma', 'oteki'] as const) {
        const birlikte = async <T, U>(dagitma: () => Promise<T>, oteki: () => Promise<U>): Promise<[T, U]> => Promise.all([
          bekle(once === 'dagitma' ? 0 : 15).then(dagitma), bekle(once === 'dagitma' ? 15 : 0).then(oteki)]);
        const dagitDene = (id: number, s: number, adetler: number[]) => istek<{ altEmirIdleri: number[] }>('planlama', 'POST', `/adimli-emirler/${id}/partilere-dagit`, { surum: s, partiler: adetler.map((adet) => ({ adet })) });
        const partileri = async (c: Cevap<{ altEmirIdleri: number[] }>, id: number, adetler: number[]): Promise<number[]> => {
          if (c.durum !== 200) { assert.ok(c.durum === 409 || c.durum === 400, JSON.stringify(c.govde)); return dagit(id, adetler); }
          for (const e of c.govde.altEmirIdleri) await makineVer(e, true);
          return c.govde.altEmirIdleri;
        };
        // Çalışan adımda ana işin sayımının azaltılması ile dağıtma.
        const m = await kur();
        await verildi(m, '10');
        await say(m.id, 9);
        await basla(m.id); await sayimYaz(m.id, 1);
        const s1 = await surum(m.id);
        const [c1] = await birlikte(() => dagitDene(m.id, s1, [4, 3]), () => sayimYaz(m.id, -1));
        await sayimYaz(m.id, 1);
        const [p, r] = await partileri(c1, m.id, [4, 3]) as [number, number];
        await bitir(m.id); await say(m.id, 2);
        for (let i = 0; i < 2; i += 1) { await say(p, 4); await say(r, 3); }
        await denkMi(m);
        // Malzeme verme ile dağıtma: dağıtma ya verileni görür ya da verme dağıtılmış emri.
        const v = await kur();
        const s2 = await surum(v.id);
        const [c2, c3] = await birlikte(() => dagitDene(v.id, s2, [5, 4]), () => ver(v, '10'));
        assert.ok(c3.durum === 200 || c3.durum === 409, JSON.stringify(c3.govde));
        const [x, y] = await partileri(c2, v.id, [5, 4]) as [number, number];
        assert.deepEqual([await pay(x, v.ham), await pay(y, v.ham)], c3.durum === 200 ? [5.556, 4.444] : [0, 0]);
        for (let i = 0; i < 3; i += 1) { await say(x, 5); await say(y, 4); }
        await denkMi(v);
        // Geri alma ile dağıtma: geri alınanın payı partide kalmaz.
        const g = await kur();
        const h = await verildi(g, '10');
        const s3 = await surum(g.id);
        const [c4, c5] = await birlikte(() => dagitDene(g.id, s3, [5, 4]), () => istek('yonetici', 'POST', `/stok/hareketler/${h}/geri-al`, {}));
        assert.equal(c5.durum, 200, JSON.stringify(c5.govde));
        const [q, w] = await partileri(c4, g.id, [5, 4]) as [number, number];
        assert.deepEqual([await pay(q, g.ham), await pay(w, g.ham)], [0, 0]);
        for (let i = 0; i < 3; i += 1) { await say(q, 5); await say(w, 4); }
        await denkMi(g);
      }
    });
  });
});
