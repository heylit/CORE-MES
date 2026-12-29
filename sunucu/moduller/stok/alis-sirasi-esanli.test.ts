// 5511 S29: girdisi birden çok satırdan alınan sayım ve hurda, alış sırası ne olursa olsun satırları kimlik sırasıyla kilitler: kalite kararı da öyle kilitler.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { alisSirasiOrtami } from './alis-sirasi-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

describe('5511 girdinin sırası, aynı anda gelen işler (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = alisSirasiOrtami('stok_alis_sirasi_esanli');
  const { adimaBasla, adimaSay, baslat, halde, hamdanSay, hamsizAc, hurdaSay, lotGetir, yurut } = t;
  const satirlari = async (malzemeId: number, op: number | null): Promise<number[]> => (await t.o().vt.sorgu<{ id: number }>(
    'SELECT id::int AS id FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT DISTINCT FROM $2 AND miktar > 0 ORDER BY id', [malzemeId, op === null ? null : t.statu.get(op)!])).map((x) => x.id);
  // En küçük kimlikli satır tutulurken başlayan iş onu bekler; o sırada sonraki satırları kilitlememiş olmalıdır.
  const sirayla = async (satirlar: readonly number[], is: () => Promise<unknown>): Promise<void> => {
    assert.ok(satirlar.length > 1);
    let baslayan: Promise<unknown> = Promise.resolve();
    try {
      await t.o().sahip.tx(async (db) => {
        await db.sorgu('SELECT id FROM stok_bakiye WHERE id = $1 FOR UPDATE', [satirlar[0]]);
        const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
        baslayan = is();
        baslayan.catch(() => undefined);
        await kilitteBekleyenler(t.o().sahip, pid, 1);
        const bos = await t.o().sahip.tx((b) => b.sorgu<{ id: number }>('SELECT id::int AS id FROM stok_bakiye WHERE id = ANY($1) ORDER BY id FOR UPDATE SKIP LOCKED', [satirlar.slice(1)]));
        assert.deepEqual(bos.map((x) => x.id), satirlar.slice(1), 'sonraki satır daha önce kilitlenmiş');
      });
    } finally { await baslayan; }
  };
  // İstasyonda eski lot kırmızı, yenisi sağlam: on ikilik iş ikisinden de alır, önce sağlamdan.
  const hamKalan = async (malzemeId: number): Promise<number[]> => (await t.o().vt.sorgu<{ m: number }>(
    'SELECT miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL AND miktar > 0 ORDER BY id', [malzemeId])).map((x) => x.m);

  for (const hurda of [false, true]) test(`S29: ham maddesini iki lottan alan ${hurda ? 'hurda' : 'sayım'}`, async () => {
    const e = await hamsizAc(false);
    await lotGetir(5, { hal: 'red' });
    await lotGetir(10);
    await baslat(e, null, false);
    await sirayla(await satirlari(t.yer.hm, null), () => hamdanSay(e, 12, hurda ? { hurda: true } : {}));
    assert.deepEqual([await hamKalan(t.yer.hm), await halde(10)], [[3], hurda ? [0, 0, 0, 0] : [10, 0, 2, 0]]);
  });
  test('S29: ikinci malzemesini iki lottan alan sayım', async () => {
    const yan = await t.kart('hammadde'), e = await t.ac({ es: true });
    await t.o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id, yan]);
    await lotGetir(5, { malzemeId: yan, hal: 'red' });
    await lotGetir(10, { malzemeId: yan });
    await yurut(e, '10+20');
    await sirayla(await satirlari(yan, null), () => adimaSay(e, 20, 12));
    assert.deepEqual([await hamKalan(yan), await halde(20)], [[3], [0, 0, 12, 0]]);
  });
  for (const [ne, is] of Object.entries({ sayım: (e: Emir) => adimaSay(e, 20, 18), hurda: (e: Emir) => hurdaSay(e, 20, 18) })) test(`S29: önceki operasyonun kırmızı ve sağlam parçasını alan ${ne}`, async () => {
    const e = await t.ac({ es: true });
    await yurut(e, '10?4 10ret 10+16');
    await sirayla(await satirlari(t.yer.hm, 10), () => is(e));
    assert.deepEqual([await halde(10), await halde(20)], [[0, 0, 2, 0], ne === 'hurda' ? [0, 0, 0, 0] : [16, 0, 2, 0]]);
  });

  // Ham maddesi aynı lottan iki iş: birinin kararı, sayımı ya da hurdası ötekinin sayımıyla aynı satırlara dokunur. Kilitlenme yinelenmez, hata olurdu.
  test('S29: iki işin kararı, sayımı ve hurdası on kez aynı anda; kilitlenme ve eksi yoktur', async () => {
    for (let n = 0; n < 10; n += 1) {
      const a = await t.ac({ es: true, baslat: 10 }), b = await t.ac({ es: true, baslat: 10, ortak: a });
      await yurut(a, '10?4 10+6');
      await yurut(b, '10?4 10+6');
      for (const e of [a, b]) await adimaBasla(e, 20);
      const beklenen = [
        { isler: [() => yurut(a, '10ret'), () => adimaSay(b, 20, 8)], op10: [6, 2, 4, 0], op20: [6, 2, 0, 0] },
        { isler: [() => adimaSay(a, 20, 8), () => adimaSay(b, 20, 8)], op10: [0, 4, 0, 0], op20: [12, 4, 0, 0] },
        { isler: [() => yurut(a, '10onay'), () => hurdaSay(b, 20, 8)], op10: [10, 2, 0, 0], op20: [0, 0, 0, 0] },
      ][n % 3]!;
      await Promise.all((n % 2 === 0 ? beklenen.isler : beklenen.isler.toReversed()).map((is) => is()));
      assert.deepEqual([await halde(10), await halde(20)], [beklenen.op10, beklenen.op20], String(n));
    }
    await t.defter();
  });
});
