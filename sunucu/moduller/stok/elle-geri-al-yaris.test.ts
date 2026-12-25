import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setTimeout as sonra } from 'node:timers/promises';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';

// 5024 yarışları: elle verilenin geri alınması ile sayım ve iki geri alma aynı anda. Veriler uydurmadır.
describe('5024 elle verilenin geri alınması, eşanlı (gerçek PostgreSQL)', () => {
  const { basla, dagit, istek, kur, say, sayimYaz, stok, toplam, ver, verildi } = ellePayiOrtami('stok_elle_geri_al_yaris');
  const geriAl = (id: number) => istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/hareketler/${String(id)}/geri-al`, {});
  const eksiVar = async (malzemeId: number): Promise<boolean> => Object.values(await stok(malzemeId)).some((m) => m < 0);

  // Taşınan hammadde (zincir hesabı) ve ikinci adımın malzemesi (doğrusal ve dallı rota); ikincide havuz kilidi değil emir kilidi sıraya sokar.
  for (const [ad, g, ikinci] of [['taşınan hammadde', {}, false], ['ikinci malzeme', { ikinciOp: 10 }, true], ['dallı rota', { ikinciOp: 10, dalli: true }, true]] as const) {
    test(`K13: ${ad}; geri alma ile sayım aynı anda, fazla stok kalmaz`, async () => {
      const [malzeme, hepsi] = ikinci ? ['ikinci', '18'] as const : ['ham', '45'] as const;
      for (let i = 0; i < 20; i += 1) {
        const k: Dizi = await kur(g);
        const m = k[malzeme];
        // Sayım her turda biraz daha geç başlar: iki sıra da denenmiş olur.
        const h = await verildi(k, hepsi, k.id, m);
        if (ikinci) await verildi(k, '45');
        await basla(k.id);
        // İlk parça sayılı; geri alma ancak sayılmamış kadarı bırakırsa geçer. Tamamı her sırada kullanılmıştır, sayım geçer.
        await sayimYaz(k.id, -1);
        const [g1, s] = await Promise.allSettled([geriAl(h), sonra(i * 4).then(() => sayimYaz(k.id, 9))]);
        assert.equal(g1.status, 'fulfilled');
        const durum = (g1 as PromiseFulfilledResult<{ durum: number }>).value.durum;
        assert.ok(durum === 200 || durum === 409, String(durum));
        assert.equal(s.status, 'fulfilled', String((s as PromiseRejectedResult).reason));
        // Dokuz parça tüketildi: hammadde hâlinde kalan yok, eksi yok.
        assert.equal((await stok(m)).null ?? 0, 0, `${String(durum)}: ${JSON.stringify(await stok(m))}`);
        assert.equal(await eksiVar(m), false);
      }
    });
  }

  test('K15: iki kişi iki ayrı çıkışı aynı anda geri alır; yalnız biri geçer', async () => {
    for (let i = 0; i < 20; i += 1) {
      const k = await kur();
      const otuz = await verildi(k, '30'), onBes = await verildi(k, '15');
      await basla(k.id); await sayimYaz(k.id, 2);
      const c = await Promise.all([geriAl(otuz), geriAl(onBes)]);
      assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409], JSON.stringify(c.map((x) => x.govde)));
      assert.equal(await toplam(k.ham), c[0].durum === 200 ? 30 : 15);
    }
  });

  test('5070 K22: dağıtılmış işte iki geri alma ve partiye verme aynı anda; karşılığı olan kadar geçer', async () => {
    for (let i = 0; i < 12; i += 1) {
      const k = await kur({ stok: '90' });
      const h25 = await verildi(k, '25'), h20 = await verildi(k, '20');
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      await verildi(k, '25', a);
      const c = await Promise.all([geriAl(h25), geriAl(h20)]);
      assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409], JSON.stringify(c.map((x) => x.govde)));
      // Verme önce yazılırsa bütün pay karşılanmıştır, geri alma geçer; sonra yazılırsa reddedilir.
      const [v, g] = await Promise.all([ver(k, '20', b), sonra(i * 3).then(() => geriAl(c[0].durum === 200 ? h20 : h25))]);
      assert.equal(v.durum, 200, JSON.stringify(v.govde));
      assert.ok(g.durum === 200 || g.durum === 409, JSON.stringify(g.govde));
      assert.equal(await eksiVar(k.ham), false);
      for (let op = 20; op <= 30; op += 10) { await say(a, 5); await say(b, 4); }
      assert.equal(await eksiVar(k.ham), false);
    }
  });
});
