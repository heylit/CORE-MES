// 5736'nın kenar durumları: partiler, dört operasyon, ayrı istasyon, parça başına kesirli miktar, aynı anda sayım, karışık diziler. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitlenmedeYinele } from '#cekirdek/kilitlenme.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { atlananOrtami } from './ayrilan-red-atlanan-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

const BOS = [0, 0, 0, 0];
describe('5736 kenar durumlar (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = atlananOrtami('ayrilan_red_atlanan_kenar'), { atlananBasla: basla, ayrili, eksiYok, halde, sira, urunToplami } = t;
  for (const lotlu of [false, true]) {
    const ad = lotlu ? 'akış açık' : 'akış kapalı';
    test(`${ad}, K3: dağıtılmış iş, ret bir ya da iki partide (Risk E2)`, async () => {
      for (const [olaylar, red] of [
        ['a30A1 a1R a20+15 b20+20 a30+14 b30+20', 1], ['a30A1 b30A1 b20+20 a20+9 a1R a20+6 b30+19 b1R a30+14', 2], ['a30A2 b30A1 a20+9 a1R a20+4 a20+2 b20+20 a30+9 b30+19 b1R a30+4', 3],
      ] as const) {
        const { p } = await basla(lotlu, [15, 20]);
        await sira(p, olaylar);
        assert.deepEqual([await halde(20), await urunToplami(p), await ayrili(p, 20)], [[0, 0, red, 0], [35 - red, 0, 0, 0], 0], olaylar);
        await eksiYok();
      }
    });
    test(`${ad}, K18, K19: dört operasyon`, async () => {
      const { p } = await basla(lotlu, [], { adimlar: 4 });
      await sira(p, 'a40A1 a1R a20+35 a30+35');
      assert.deepEqual([await halde(20), await halde(30)], [BOS, [34, 0, 1, 0]]);
      const { p: q } = await basla(lotlu, [], { adimlar: 4 });
      await sira(q, 'a30A1 a40A1 a1R a2R a20+35');
      assert.deepEqual(await halde(20), [34, 0, 1, 0]);
      await sira(q, 'a30+34');
      assert.deepEqual([await halde(20), await halde(30)], [[0, 0, 1, 0], [33, 0, 1, 0]]);
      await sira(q, 'a40+33');
      assert.deepEqual([await halde(20), await halde(30), await urunToplami(q)], [[0, 0, 1, 0], [0, 0, 1, 0], [33, 0, 0, 0]]);
    });
    test(`${ad}, K20: parti iptal edilir`, async () => {
      const { p } = await basla(lotlu, [15, 20]);
      await sira(p, 'a30A1 a1R');
      await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(p[1]!.id)}/iptal`, { surum: await t.surumu(p[1]!.id) }));
      await sira(p, 'a20+15');
      assert.deepEqual([await halde(10), await halde(20)], [[20, 0, 0, 0], [14, 0, 1, 0]]);
    });
    test(`${ad}, K11: parça başına kesirli ve 1’den büyük miktar`, async () => {
      for (const birim of ['0.3333', '1.1333']) {
        const { p } = await basla(lotlu, [], { birim });
        await sira(p, 'a30A1 a30A2 a1R a20+20 a30+18 a20+15 a2R a30+14');
        const [serbest, bekleyen, red] = await halde(20);
        assert.deepEqual([serbest, bekleyen], [0, 0], birim);
        assert.ok(Math.abs(red! - 3 * Number(birim)) < 0.002, `${birim}: ${String(red)}`);
        await eksiYok();
      }
    });
    test(`${ad}, K10: OP 20'nin çıktısı başka istasyonda`, async () => {
      const { p } = await basla(lotlu, [], { ayri: true });
      await sira(p, 'a30A1 a1R');
      await t.adimaBasla(p[0]!, 20);
      const iletiler = [await t.adimaSay(p[0]!, 20, 35) ?? '', await t.adimaSay(p[0]!, 30, 34) ?? ''];
      // Bilinen sınır (5717): parçanın hangi numaralı lottan ayrıldığı yazılmamışsa lotun sağlamı kırmızı yapılmaz; karar verene söylenir.
      assert.deepEqual([await halde(20), await urunToplami(p)], [lotlu ? [1, 0, 0, 0] : [0, 0, 1, 0], [34, 0, 0, 0]]);
      // Ret sayımdan önce de sonra da gelse aynı söz söylenir; sonraki operasyonun sayımı yinelemez.
      assert.deepEqual(iletiler.map((x) => /hangi lottan ayrıldığı yazılmadığı/.test(x)), [lotlu, false]);
      if (lotlu) assert.match((await sira((await basla(lotlu, [], { ayri: true })).p, 'a30A1 a20+35 a1R')).join(), /hangi lottan ayrıldığı yazılmadığı/);
    });
    test(`${ad}, K14: iki partinin sayımı aynı anda`, async () => {
      const { p } = await basla(lotlu, [15, 20]);
      await sira(p, 'a30A1 b30A2 a1R b1R');
      for (const x of p) await t.adimaBasla(x, 20);
      const sayimi = async (x: Emir, adet: number): Promise<unknown> => {
        const operator = await t.kisi('operator'), isEmriId = await t.isEmriNo(x.id, 20);
        return kilitlenmedeYinele(t.o().vt, (db) => operatorTerminaliyle(db, () => emirSayim(db, operator, x.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez', isEmriId })));
      };
      await Promise.all([sayimi(p[0]!, 15), sayimi(p[1]!, 20)]);
      assert.deepEqual(await halde(20), [32, 0, 3, 0]);
      await t.adimaSay(p[0]!, 30, 14);
      await t.adimaSay(p[1]!, 30, 18);
      assert.deepEqual([await halde(20), await urunToplami(p)], [[0, 0, 3, 0], [32, 0, 0, 0]]);
      await eksiYok();
    });
    test(`${ad}: karışık diziler`, async () => {
      for (const tohum of [119, 140, 7, 23]) {
        let x = tohum * 7919;
        const zar = (n: number): number => { x = (x * 48271) % 2147483647; return x % n; };
        const { p } = await basla(lotlu, zar(2) === 0 ? [] : [15, 20]), tam = p.length === 1 ? [35] : [15, 20], red = p.map(() => 0), s20 = p.map(() => 0), s30 = p.map(() => 0), olaylar: string[] = [], bekleyen: string[] = [];
        for (const [j] of p.entries()) { const n = 1 + zar(2); olaylar.push(`${'ab'[j]!}30A${String(n)}`); red[j]! += n; bekleyen.push(`${'ab'[j]!}1R`); }
        for (;;) {
          const l = p.flatMap((_, j) => { const n30 = Math.min(s20[j]!, tam[j]! - red[j]!) - s30[j]!; return [...(s20[j]! < tam[j]! ? [[j, 20, tam[j]! - s20[j]!] as const] : []), ...(n30 > 0 ? [[j, 30, n30] as const] : [])]; });
          if (l.length === 0) break;
          const [j, op, enCok] = l[zar(l.length)]!, n = zar(2) === 0 ? enCok : 1 + zar(enCok);
          (op === 20 ? s20 : s30)[j]! += n;
          olaylar.push(`${'ab'[j]!}${String(op)}+${String(n)}`);
          if (bekleyen.length > 0 && zar(3) === 0) olaylar.push(bekleyen.shift()!);
        }
        olaylar.push(...bekleyen);
        await sira(p, olaylar.join(' '));
        const r = red.reduce((a, b) => a + b, 0);
        assert.deepEqual([await halde(10), await halde(20), await urunToplami(p), await ayrili(p, 20)], [BOS, [0, 0, r, 0], [35 - r, 0, 0, 0], 0], `${String(tohum)}: ${olaylar.join(' ')}`);
        await eksiYok();
      }
    });
  }
});
