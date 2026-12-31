// 5630, 5646: hatalı ayrılırken yanında duran bekleyen ya da reddedilen parça hatalı diye alınmaz; ret de ölçüm kararını bekleyenden alınmaz.
// Hatalı parçanın ayrıldığı kol sürerken ve işe katılınca da aynıdır.
// Adetler [serbest, bekleyen, red]. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { BAS, hataliUrunOrtami, SON } from './urun-hesabi-hatali-ortak.test.ts';

describe('5630 hatalı parçanın kolu ve yanındaki bekleyen, reddedilen (gerçek PostgreSQL)', { timeout: 380_000 }, () => {
  const t = hataliUrunOrtami('stok_hesap_hatali_yani');
  const { ac, denge, elleVer, karar, kos, o, olur, urunu, yurut } = t;
  test('hatalı kol yeniden işlenirken, kendisi de hatalı parça ayırırken ürünün kırmızısı değişmez', async () => {
    const e = await ac();
    await elleVer(e, 35);
    for (const olay of [`${BAS} H3 ${SON}`, 'F10 F20', 'W3', 'A1']) assert.deepEqual((await kos(e, olay)).urun, [0, 0, 6], olay);
    // Kolun kolu da işi hesabın dışına çıkarmaz: OP 20'de reddedilen, ondan sonra sayılınca kırmızı girer.
    const b = await ac();
    await elleVer(b, 35);
    assert.deepEqual((await kos(b, '10+7 20+3 30+3 M30 H3 20?4 20ret F10 F20 W3 A1 30+4')).urun, [0, 0, 4]);
    await denge();
  });
  test('kol işe katıldıktan sonra gelen ret de ürüne tam yansır', async () => {
    for (const lotlu of [false, true]) for (const olaylar of ['20?4 30+4 20ret 20+2 30+5', '30+5 20?4 30+4 20ret 20+2']) {
      const e = await ac({ baslat: 10, ...(lotlu ? { lotlu } : {}) }), { urun } = await kos(e, `10+9 B20 20+3 M20 H3 F10 K3 B30 ${olaylar}`);
      assert.deepEqual([urun.reduce((a, b) => a + b), urun[2]], [9, 4], olaylar);
    }
    await denge();
  });
  test('bölünmüş işte de ret tam yansır', async () => {
    const e = await ac({ baslat: 10 });
    await yurut(e, '10+10');
    await t.bitir(e.id);
    const kol = await t.kolAyir(e.id, 2, 30, 2, e.ist);
    await t.basla(kol); await t.say(kol, 2); await t.bitir(kol);
    await t.adimaBasla(e, 20);
    await yurut(e, '20+3');
    await t.adimaBasla(e, 30);
    assert.deepEqual((await kos(e, '30+5 M30 H5 20?5 30+5 20ret')).urun, [0, 0, 5]);
    await denge();
  });
  test('hatalı parça ayrılırken yanında duran reddedilen ya da bekleyen, hatalı diye alınmaz', async () => {
    for (const lotlu of [false, true]) for (const [olaylar, urun] of [
      ['10+4 20+2 30+2 M30 20?2 20ret H2 10+5 20+5 30+7', [5, 0, 2]], ['10+8 20+5 30+5 M30 20?3 20ret H3 S1 S1 10+1 20+1 30+4', [3, 0, 3]],
      ['10+4 20+2 30+2 M30 20?2 10?5 10ret 20ret H2 20+5 30+7', [0, 0, 7]], ['10+8 20+5 30+5 M30 20?3 H3 20ret S1 10+1 20+1 30+4', [2, 1, 3]],
      ['10+4 20+4 30+4 M30 10?5 20+3 20+2 H3 10ret 30+4 30+1', [0, 1, 5]],
      // Ayrılan geri gelirken iki kaliteye dağılır; eski akışta biri fazladan bekler ya da kırmızı kalır.
      ['10+8 20+5 30+5 M30 20?3 30+1 10?1 20ret H4 20+1 30+3 10ret', lotlu ? [0, 1, 4] : [0, 2, 3]],
      ['10+7 20+4 30+4 M30 20?2 30+1 10?2 30+1 H1 H2 20+1 20ret S1 10ret 20?1 30+2 20ret 20?1 20ret', lotlu ? [2, 0, 3] : [1, 0, 4]],
    ] as const) {
      const e = await ac(lotlu ? { lotlu: true } : {});
      assert.deepEqual((await kos(e, olaylar)).urun, urun, `${olaylar} ${lotlu ? 'yeni' : 'eski'}`);
    }
    await denge();
  });
  test('hatalı ayrılınca lotun numarası değişse de önce ve sonra sayılan parçalar karışmaz', async () => {
    for (const lotlu of [false, true]) for (const [elle, olaylar, urun] of [
      [false, '10+6 20+3 30+3 M30 H3 10?3 20?3 20ret 20+1 20+2 30+6 10ret', [0, 0, 6]], [true, '10+7 20+5 30+5 M30 H4 S1 10?2 10ret 20?2 20ret 20+2 30+4', [1, 0, 4]],
    ] as const) {
      const e = await ac(lotlu ? { lotlu: true } : {});
      if (elle) await elleVer(e, 35);
      assert.deepEqual((await kos(e, olaylar)).urun, urun, `${olaylar} ${lotlu ? 'yeni' : 'eski'}`);
    }
    await denge();
  });
  test('5646: sonraki partinin reddi ölçüm kararını bekleyen üründen alınmaz; ölçüm kararı verilince o kadarı serbest kalır', async () => {
    for (const lotlu of [false, true]) for (const [olaylar, urun, saglam] of [
      ['10+4 20+4 30+4 M30 10?4 20+4 30+4 10onay H1 30+1 20+1 10?1 10ret', [4, 3, 1], [7, 0, 1]], ['30+4 20?4 10+4 20ret 10+4 20+4 30+4 M30 H1 30+3 20+3 10?3 10ret', [0, 3, 7], [3, 0, 7]],
      ['10+4 20+4 30+4 M30 H1 30+1 20+1 10?1 10ret', [0, 3, 1], [3, 0, 1]], ['10+4 20+4 30+4 M30 H1 30+1 20+1 10?1 10onay', [1, 3, 0], [4, 0, 0]],
    ] as const) {
      const e = await ac(lotlu ? { lotlu: true } : {});
      assert.deepEqual((await kos(e, olaylar)).urun, urun, olaylar);
      const { id } = (await o().vt.tek<{ id: number }>("SELECT max(ayirma_id)::int AS id FROM uretim_sayimi WHERE emir_id = $1", [e.id]))!;
      await olur(karar(id, { karar: 'saglam', adet: 3 }));
      assert.deepEqual(await urunu(e), saglam, `${olaylar} S3`);
    }
    await denge();
  });
});
