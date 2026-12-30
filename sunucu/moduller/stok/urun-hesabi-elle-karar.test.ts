// 5610: üründe elle kırmızıya alınan parçanın yerini, ondan sonraki ilk karar söyler; çevrilecek parça kalmadığı için hareket yazmayan karar da karardır.
// Adetler [serbest, bekleyen, red]. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('5610 elle kırmızı ve sonraki karar (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { ac, denge, dogru, elleVer, karar, o, olc, olur, urunu, urunuCevir, yurut } = urunHesabiOrtami('urun_hesabi_elle_karar');
  // yurut'un olayları ve üründe elle karar: R3 bekleyen 3 parçayı kırmızıya, K3 serbeste alır; A3 kırmızının 3'ünü kabul eder.
  const kos = async (e: Emir, olaylar: string): Promise<number[]> => {
    for (const olay of olaylar.split(' ')) {
      const m = /^([RKA])(\d+)$/.exec(olay);
      if (m === null) await yurut(e, olay);
      else await urunuCevir(e, m[1] === 'R' ? 'red' : 'serbest', m[1] === 'A' ? 'red' : 'karar_bekliyor', Number(m[2]));
    }
    return urunu(e);
  };
  // Ham maddesi elle verilen işte yedi ürün, üçü OP 20'nin kararını bekler.
  const YEDI = '10+7 20?3 20+4 30+7';
  const elleVerilen = async (): Promise<Emir> => { const e = await ac(); await elleVer(e, 35); return e; };
  const dene = async (satirlar: readonly (readonly [string, readonly number[]])[]): Promise<void> => {
    for (const [olaylar, urun] of satirlar) assert.deepEqual(await kos(await elleVerilen(), olaylar), urun, olaylar);
    await denge();
  };

  test('K1-K3: hareketsiz onaydan önceki elle kırmızı, sonraki partinin reddi yerine geçmez', () => dene([
    [`${YEDI} R3 20onay 10+3 20?3 20ret 30+3`, [4, 0, 6]],
    [`${YEDI} R3 20onay 10+3 20?3 30+3 20ret`, [4, 0, 6]],
    [`${YEDI} R3 20onay 10+3 20?3 30+3`, [4, 3, 3]],
  ]));
  test('K4: sırasız sayılan işte de öyledir', async () => {
    for (const elle of [false, true]) assert.deepEqual(await kos(elle ? await elleVerilen() : await ac(), '20?3 30+3 10+7 R3 20onay 20?3 20ret 30+3 20+1 30+1'), [1, 0, 6], String(elle));
    await denge();
  });
  test('K6: kararı ret olmuş elle kırmızı o rettir; sonraki onay onu silmez, sonraki ret ona eklenir', () => dene([
    [`${YEDI} R3 20ret 10+3 20?3 20ret 30+3`, [4, 0, 6]],
    [`${YEDI} R3 20ret 10+3 20?3 30+3 R3 20onay 10+1 20+1 30+1`, [5, 0, 6]],
    [`${YEDI} R3 20ret 10+1 20?1 20onay 30+1`, [5, 0, 3]],
    [`${YEDI} R2 20ret 10+1 20?1 30+1 20onay 10+1 20+1 30+1`, [6, 0, 3]],
  ]));
  test('K7, K8: bir bölümü elle çevrilmişse kalanını karar çevirir', () => dene([
    [`${YEDI} K3 20ret`, [4, 0, 3]],
    [`${YEDI} R2 20onay 10+1 20+1 30+1`, [6, 0, 2]],
    [`${YEDI} R2 20onay 10+3 20?3 20ret 30+3`, [5, 0, 5]],
  ]));
  test('elle kırmızının sonradan kabul edileni yeniden kırmızı olmaz, yeni reddin yerine de geçmez', () => dene([
    [`${YEDI} R3 A3 20onay 10+3 20?3 20ret 30+3`, [7, 0, 3]],
    [`${YEDI} R3 20onay A3 10+3 20?3 20ret 30+3`, [7, 0, 3]],
    [`${YEDI} R3 20ret A3 10+1 20+1 30+1`, [8, 0, 0]],
  ]));
  test('K5: iki operasyon beklerken ötekinin hareketsiz kararı sınır sayılmaz, son bekleyeni bitiren sayılır', () => dene([
    ['10+5 10?2 20?3 20+4 30+7 R5 10onay 20ret', [2, 0, 5]],
    ['10+5 10?2 20?3 20+4 30+7 R5 10onay 20onay 10?2 20+2 30+2 10ret', [2, 0, 7]],
  ]));
  test('bekleyen sayım azaltılarak bitmişse karar verilmiş sayılmaz: yeniden sayılanın reddi elle kırmızıdır', () => dene([
    [`${YEDI} R3 30-3 20x3 20?3 30+3 20ret`, [4, 0, 3]],
    [`${YEDI} R3 20x3 10+3 20?6 30+3 20ret`, [4, 0, 6]],
  ]));
  // Düzgün sıralı, ham maddesi depodan gelen iş ürün hesabının dışındadır; ret orada stoktaki kırmızıdan düşer.
  test('5635: onaylanmış partinin elle kırmızısı, sonraki partinin reddi yerine geçmez', async () => {
    for (const lotlu of [false, true]) for (const [olaylar, urun] of [
      ['10+1 20?1 30+1 R1 20onay 10+2 20?2 30+2 K2 20ret', [0, 0, 3]],
      ['10?1 20+1 30+1 R1 10onay 10+2 20?2 30+2 K2 20ret', [0, 0, 3]],
      ['10+2 20?2 30+2 R2 20onay 10+2 20?2 30+2 K1 20ret', [0, 0, 4]],
      ['10+3 20?3 30+3 R1 20onay 10+2 20?2 30+2 K2 20ret 10+1 20+1 30+1', [3, 0, 3]],
      ['10+2 20?2 30+2 R1 20ret 10+2 20?2 30+2 K2 20ret', [0, 0, 4]],
      ['10+2 20?2 30+2 R2 20onay A1 10+2 20?2 30+2 K2 20ret', [1, 0, 3]],
      ['10+2 20?2 30+2 R2 20onay 10+2 20?2 30+2 K2 20onay', [2, 0, 2]],
      ['10+3 20?3 30+3 R1 20onay A1 10+3 20?3 30+3 R3 20ret', [3, 0, 3]],
      ['10+3 20?3 30+3 R2 20onay A1 10+3 20?3 30+3 R1 20ret', [2, 0, 4]],
    ] as const) for (const elle of [false, true]) {
      const e = await ac(lotlu ? { lotlu } : {});
      if (elle) await elleVer(e, 35);
      assert.deepEqual(await kos(e, olaylar), urun, `${olaylar}${lotlu ? ', lot akışı' : ''}${elle ? ', elle verilen' : ''}`);
    }
    await denge();
  });
  test('5684: reddedilip kabul edilmiş ürün, sonraki partinin elle kırmızısını eski reddin yerine saydırmaz', async () => {
    for (const lotlu of [false, true]) for (const [olaylar, urun] of [
      ['10+3 20?3 30+3 20ret A3 10+3 20?3 30+3 R1 20ret', [3, 0, 3]],
      ['10+3 20?3 30+3 20ret A3 10+3 20?3 30+3 R3 20ret', [3, 0, 3]],
      ['10+3 20?3 30+3 20ret A3 10+3 20?3 30+3 20ret', [3, 0, 3]],
      ['10+3 20?3 30+3 20ret A1 10+3 20?3 30+3 R1 20ret', [1, 0, 5]],
      ['10+3 20?3 30+3 R1 20ret A2 10+3 20?3 30+3 R2 20ret', [2, 0, 4]],
      ['10+3 20?3 30+3 20ret A3 10+3 20?3 30+3 R1 20onay', [5, 0, 1]],
      ['10+3 20?3 30+3 20ret A3 10+3 20?3 30+3 K1 20ret', [3, 0, 3]],
      ['10+3 20?3 30+3 20ret A3 10+3 20?3 30+3 R1 20onay 10+3 20?3 30+3 R1 20ret', [5, 0, 4]],
      ['10+2 20?2 30+2 20ret A2 10+2 20?2 30+2 R2 20onay 10+2 20?2 30+2 R2 20ret', [2, 0, 4]],
      ['10+3 20?3 30+3 20ret A3 10+3 20?3 30+3 20ret A1 10+2 20?2 30+2 R1 20ret', [4, 0, 4]],
    ] as const) for (const elle of [false, true]) {
      const e = await ac(lotlu ? { lotlu } : {});
      if (elle) await elleVer(e, 35);
      assert.deepEqual(await kos(e, olaylar), urun, `${olaylar}${lotlu ? ', lot akışı' : ''}${elle ? ', elle verilen' : ''}`);
    }
    await denge();
  });
  test('K10: ölçümle ayrılmış parça beklerken verilen karar sınır sayılmaz, son bekleyen çözülünce sayılır', async () => {
    for (const [ilk, elle, urun] of [['onay', 4, [3, 0, 6]], ['ret', 4, [3, 0, 6]], ['onay', 7, [0, 0, 9]], ['ret', 7, [0, 0, 9]], ['ret', 0, [3, 0, 6]], ['onay', 0, [7, 0, 2]]] as const) {
      const e = await elleVerilen();
      await yurut(e, '10+7 20+3 30+3');
      const { makine } = (await o().vt.tek<{ makine: number }>('SELECT makine_id::int AS makine FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [e.id]))!;
      const { id, ayrilacak } = await dogru(await olc(e, false, { op: 30, makine }));
      await olc(e, true, { op: 30, makine });
      assert.deepEqual([ayrilacak, await kos(e, '20?4 30+4')], [3, [0, 7, 0]]);
      await kos(e, `${elle === 0 ? '' : `R${String(elle)} `}20${ilk}`);
      await olur(karar(id, { karar: 'saglam', adet: 3 }));
      assert.deepEqual(await kos(e, '10?2 20+2 30+2 10ret'), urun, `${ilk} ${String(elle)}`);
    }
    await denge();
  });
});
