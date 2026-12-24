import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';
import { verilenOrtami } from './verilen-ortak.test.ts';

// 5023: ilk adımı sayılan malzeme ihtiyaçta yeniden "alınacak" görünmez; iş bölününce de. Ölçü [brüt, verilen, stoktan, alınacak]; 9 adet x 5 kg.
// K numaraları kabul maddeleridir. Veriler uydurmadır.
describe('5023 emre verilen: Reçete ve Rota ile MRP (gerçek PostgreSQL)', () => {
  const t = verilenOrtami(ellePayiOrtami('verilen'));
  const { kur, say, basla, sayimYaz, bitir, dagit, kolAyir, verildi, istek, o, tx, kim, surum, satirlar, olcu, denkMi } = t;
  const TAMAM = [45, 45, 0, 0] as const;

  test('K1: ilk adım kısmen ve bütünüyle sayılır, son adıma kadar alınacak 0', async () => {
    const k = await kur();
    await olcu(k, [45, 0, 45, 0]);
    await basla(k.id); await sayimYaz(k.id, 3);
    await olcu(k, [45, 20, 25, 0]);
    await sayimYaz(k.id, 5); await bitir(k.id);
    await olcu(k, [...TAMAM]);
    await say(k.id, 9);
    await olcu(k, [...TAMAM]);
    await basla(k.id); await sayimYaz(k.id, 3);
    await olcu(k, [...TAMAM]);
    await sayimYaz(k.id, 5);
    await olcu(k, [...TAMAM]);
  });

  test('K2: gerçek eksik görünür', async () => {
    const k = await kur({ stok: '35' });
    await basla(k.id); await sayimYaz(k.id, 3);
    await olcu(k, [45, 20, 15, 10]);
  });

  test('K3: hurda da verilendir', async () => {
    const k = await kur();
    await say(k.id, 7, 2);
    await olcu(k, [...TAMAM]);
    await basla(k.id); await sayimYaz(k.id, 4); await sayimYaz(k.id, 1, 'hurda');
    await olcu(k, [...TAMAM]);
  });

  test('K4, K5: elle verilen bir kez sayılır; sayım azalınca ve bitiş geri alınınca döner', async () => {
    const k = await kur();
    await verildi(k, '10');
    await olcu(k, [45, 10, 35, 0]);
    await basla(k.id); await sayimYaz(k.id, 3);
    await olcu(k, [45, 30, 15, 0]);
    await sayimYaz(k.id, 5);
    await olcu(k, [...TAMAM]);
    await sayimYaz(k.id, -3);
    await olcu(k, [45, 40, 5, 0]);
    await bitir(k.id);
    const ie = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [k.id]))!.id;
    const g = await istek('yonetici', 'POST', `/adimli-emirler/${k.id}/is-emirleri/${ie}/bitisi-geri-al`);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await olcu(k, [45, 40, 5, 0]);
    await sayimYaz(k.id, 3);
    await olcu(k, [...TAMAM]);
  });

  test('K6, K7: kol ayrılır, hurdasıyla biter, katılır; önce kol ya da önce ana iş', async () => {
    for (const onceKol of [true, false]) {
      const k = await kur();
      await say(k.id, 9);
      const kol = await kolAyir(k.id, 2, 3);
      const bak = async (ne: string): Promise<void> => { assert.deepEqual(await satirlar(k.ham, [k.id, kol]), { [k.id]: [...TAMAM] }, ne); };
      await bak('kol ayrıldı');
      if (!onceKol) { await say(k.id, 6); await bak('ana iş bitirdi'); }
      await say(kol, 2, 1);
      await bak('kol bitti');
      if (onceKol) { await say(k.id, 6); await bak('ana iş bitirdi'); }
      await say(k.id, 8);
      await denkMi(k);
    }
  });

  test('K8: adım sürerken partilere dağıtılır, partiler biter, ana iş açık kalır', async () => {
    const k = await kur();
    await say(k.id, 9);
    await basla(k.id); await sayimYaz(k.id, 2);
    const [a, b] = await dagit(k.id, [4, 2]) as [number, number];
    const bak = async (): Promise<void> => { assert.deepEqual(await satirlar(k.ham, [k.id, a, b]), { [k.id]: [...TAMAM] }); };
    await bak();
    for (const [e, n] of [[a, 4], [a, 4], [b, 2], [b, 2]] as const) await say(e, n);
    await bak();
  });

  test('K9, K11: ilk adımdan sonra dağıtılır, parti yeniden dağıtılır, partiden kol ayrılır', async () => {
    const k = await kur();
    await say(k.id, 9);
    const [a, b] = await dagit(k.id, [6, 3]) as [number, number];
    const [c, d] = await dagit(a, [4, 2]) as [number, number];
    const kol = await kolAyir(c, 2, 1);
    const bak = async (): Promise<void> => { assert.deepEqual(await satirlar(k.ham, [k.id, a, b, c, d, kol]), { [k.id]: [...TAMAM] }); };
    await bak();
    await say(d, 2); await say(d, 2);
    await bak();
  });

  test('K10: ham maddede dağıtılan partiler kendi ihtiyacını sayar; elle verilenin payı da partidedir', async () => {
    const k = await kur();
    const [a, b] = await dagit(k.id, [6, 3]) as [number, number];
    assert.deepEqual(await satirlar(k.ham, [k.id, a, b]), { [a]: [30, 0, 30, 0], [b]: [15, 0, 15, 0] });
    await say(a, 6);
    assert.deepEqual(await satirlar(k.ham, [k.id, a, b]), { [a]: [30, 30, 0, 0], [b]: [15, 0, 15, 0] });
    const e = await kur();
    await verildi(e, '10');
    const [c, d] = await dagit(e.id, [5, 4]) as [number, number];
    assert.deepEqual(await satirlar(e.ham, [e.id, c, d]), { [c]: [25, 5.556, 19.444, 0], [d]: [20, 4.444, 15.556, 0] });
    await say(c, 5);
    assert.deepEqual(await satirlar(e.ham, [e.id, c, d]), { [c]: [25, 25, 0, 0], [d]: [20, 4.444, 15.556, 0] });
  });

  test('K12a: kola elle verilen, ana işin sayılmamış adımının eksiğini gizlemez', async () => {
    const k = await kur({ stok: '55' });
    const kol = await kolAyir(k.id, 2, 3);
    await verildi(k, '20', kol);
    assert.deepEqual(await satirlar(k.ham, [k.id, kol]), { [k.id]: [45, 0, 35, 10] });
  });

  test('K12b: ana işe elle verilen, kol ayrıldıktan sonra da ana işindir', async () => {
    const k = await kur();
    await verildi(k, '10');
    await say(k.id, 9);
    const kol = await kolAyir(k.id, 2, 3);
    assert.deepEqual(await satirlar(k.ham, [k.id, kol]), { [k.id]: [...TAMAM] });
    await say(kol, 3);
    assert.deepEqual(await satirlar(k.ham, [k.id, kol]), { [k.id]: [...TAMAM] });
    await say(k.id, 6); await say(k.id, 9);
    await denkMi(k);
  });

  test('K13: başlamamış kol iptal edilince ihtiyaç kalan adettir, verilen onu aşmaz', async () => {
    const k = await kur();
    await say(k.id, 9);
    const kol = await kolAyir(k.id, 2, 3);
    const c = await istek('planlama', 'POST', `/adimli-emirler/${kol}/iptal`, { surum: await surum(kol) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await satirlar(k.ham, [k.id, kol]), { [k.id]: [30, 30, 0, 0] });
  });

  test('K14: ikinci malzeme ve aynı malzemenin ikinci adımı, adımı yapan işin ihtiyacıdır', async () => {
    const k = await kur({ ikinciOp: 20 });
    await say(k.id, 9);
    const kol = await kolAyir(k.id, 2, 3);
    assert.deepEqual(await satirlar(k.ikinci, [k.id, kol]), { [k.id]: [12, 0, 12, 0], [kol]: [6, 0, 6, 0] });
    const e = await kur({ stok: '63' });
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 2 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id, e.ham]);
    await say(e.id, 9);
    const kol2 = await kolAyir(e.id, 2, 3);
    assert.deepEqual(await satirlar(e.ham, [e.id, kol2]), { [e.id]: [57, 45, 12, 0], [kol2]: [6, 0, 6, 0] });
    await say(kol2, 3);
    assert.deepEqual(await satirlar(e.ham, [e.id, kol2]), { [e.id]: [63, 51, 12, 0] }, 'katılan kolun çektiği ana işindir');
  });

  test('K17: küsuratlı kg ve adet birimi yuvarlamadan eksik doğurmaz', async () => {
    const k = await kur({ birAdet: '0.3333', stok: '3' });
    await say(k.id, 9);
    const partiler = await dagit(k.id, [4, 4, 1]);
    assert.equal((await satirlar(k.ham, [k.id, ...partiler]))[k.id]![3], 0);
    const e = await kur({ birim: 'adet' });
    await say(e.id, 9);
    await dagit(e.id, [5, 4]);
    await olcu(e, [...TAMAM]);
  });

  test('K18: dallı rotada yalnız sayılan dalın malzemesi verilendir', async () => {
    const k = await kur({ dalli: true, ikinciOp: 20 });
    await say(k.id, 9);
    await olcu(k, [...TAMAM]);
    assert.deepEqual(await satirlar(k.ikinci, [k.id]), { [k.id]: [18, 0, 18, 0] });
  });

  test('K26: ayrılanı kaldırılan işlenmiş parça verilenden düşer', async () => {
    const k = await kur();
    await say(k.id, 9);
    await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = 30 WHERE malzeme_id = $1', [k.ham]);
    await olcu(k, [45, 30, 0, 15]);
  });

  test('K28: hatalı parça kolu ikinci adımda ihtiyaç doğurmaz, ilk adımda kendi parçasını ister', async () => {
    const hataliKol = async (e: number): Promise<number> => {
      const h = await istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1 });
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      await tx((db) => hataliKarariVer(db, kim('yonetici'), h.govde.kayitId, { karar: 'rework', not: null, ncrKimlik: null }));
      return h.govde.hedefEmir.id;
    };
    const k = await kur();
    await say(k.id, 9);
    await basla(k.id); await sayimYaz(k.id, 2);
    const kol = await hataliKol(k.id);
    assert.deepEqual(await satirlar(k.ham, [k.id, kol]), { [k.id]: [...TAMAM] });
    const e = await kur();
    await basla(e.id); await sayimYaz(e.id, 2);
    const kol2 = await hataliKol(e.id);
    assert.deepEqual(await satirlar(e.ham, [e.id, kol2]), { [e.id]: [40, 15, 25, 0], [kol2]: [5, 0, 5, 0] });
  });

  test('K29: eskiden dağıtılmış, katılacak kolun malzemesi iki kez sayılmaz', async () => {
    const k = await kur();
    await say(k.id, 9);
    const kol = await kolAyir(k.id, 2, 5);
    await o().sahip.sorgu('UPDATE uretim_emri SET birlesme_op_no = NULL WHERE id = $1', [kol]);
    const partiler = await dagit(kol, [3, 2]);
    await o().sahip.sorgu('UPDATE uretim_emri SET birlesme_op_no = 30 WHERE id = $1', [kol]);
    assert.deepEqual(await satirlar(k.ham, [k.id, kol, ...partiler]), { [k.id]: [...TAMAM] });
  });
});
