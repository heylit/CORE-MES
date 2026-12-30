// 5630: ölçümle ayrılıp hatalı çıkan parça işten bir kez çıkar. Yoksa sonraki partinin beklemesi ve reddi ürüne az yansır, reddedilen serbest kalır.
// Adetler [serbest, bekleyen, red]. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('5630 hatalı çıkan parçadan sonra ret (gerçek PostgreSQL)', { timeout: 380_000 }, () => {
  const t = urunHesabiOrtami('stok_hesap_hatali');
  const { ac, denge, dogru, elleVer, hataliKarari, karar, o, olc, olur, urunu, yurut } = t;
  const kayit = async (e: Emir): Promise<{ kayit: number; kol: number }> => (await o().vt.tek<{ kayit: number; kol: number }>(
    'SELECT id::int AS kayit, hedef_emir_id::int AS kol FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1', [e.id]))!;
  // yurut'un olayları ve: M30 OP 30'un ölçümü sınır dışı, parçaları ayrılır; H3 ayrılanın 3'ü hatalı, S1 1'i sağlam; Dhurda hatalı parçanın kararı; F10 OP 10 biter;
  // W3 hatalı kolun 3 parçası yeniden işlenir, A1 o sırada 1'i yeniden hatalı ayrılır; K3 kol ayrıldığı operasyonu da bitirip işe katılır; B20 OP 20 başlar.
  // Döner: ürün ve ekrana yazılanlar.
  const kos = async (e: Emir, olaylar: string): Promise<{ urun: number[]; ileti: string }> => {
    let ayirma = 0, ileti = '';
    for (const olay of olaylar.split(' ')) {
      const m = /^([MHSDFWAKB])(.+)$/.exec(olay), n = Number(m?.[2]);
      if (m === null) ileti = (await yurut(e, olay)).join(' ');
      else if (m[1] === 'M') {
        const makine = (await o().vt.tek<{ m: number }>('SELECT makine_id::int AS m FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e.id, n]))!.m;
        ayirma = (await dogru(await olc(e, false, { op: n, makine }))).id;
        await olc(e, true, { op: n, makine });
      } else if (m[1] === 'H') await olur(karar(ayirma, { karar: 'hatali', adet: n, hurdaNedeniKodu: 'ORN-HN' }));
      else if (m[1] === 'S') await olur(karar(ayirma, { karar: 'saglam', adet: n }));
      else if (m[1] === 'D') await hataliKarari(await kayit(e), m[2] as 'hurda');
      else if (m[1] === 'B') await t.adimaBasla(e, n);
      else if (m[1] === 'F') await t.bitir(e.id, await t.isEmriNo(e.id, n));
      else {
        const k = await kayit(e);
        if (m[1] === 'A') { await t.ayir(k.kol, n); continue; }
        await t.reworkYap(k, n);
        await t.basla(k.kol);
        if (m[1] === 'K') { await t.say(k.kol, n); await t.bitir(k.kol); }
      }
    }
    return { urun: await urunu(e), ileti };
  };
  const GECTI = '2 adet sonraki adıma geçmişti; orada kırmızıya alındı.';
  const BAS = '10+7 20+3 30+3 M30 20?4 30+4 20ret', SON = '10?2 20+2 30+2 10ret';

  for (const lotlu of [false, true]) for (const elle of [true, false]) {
    test(`sonraki partinin reddi ürüne tam yansır (ham madde ${elle ? 'elle verilen' : 'depodan'}, ${lotlu ? 'yeni' : 'eski'} lot akışı)`, async () => {
      for (const [olaylar, urun, ileti] of [
        [`${BAS} H3 10?2 20+2 30+2`, [0, 2, 4]], [`${BAS} H3 ${SON}`, [0, 0, 6], GECTI], [`${BAS} ${SON} H3`, [0, 0, 6]],
        [`${BAS.replace('20ret', '20onay')} H3 ${SON}`, [4, 0, 2], GECTI], [`${BAS} H3 30+2 20+2 10?2 10ret`, [0, 0, 6]],
        [`${BAS} H2 S1 ${SON}`, [1, 0, 6], GECTI], [`${BAS} H2 H1 ${SON}`, [0, 0, 6], GECTI], ['10+7 20+7 30+7 M30 H3 10+2 20?2 30+2 20ret', [0, 4, 2], GECTI],
        [`${BAS} H3 ${SON} 30-2`, [0, 0, 4]],
      ] as const) {
        const e = await ac(lotlu ? { lotlu: true } : {});
        if (elle) await elleVer(e, 35);
        const s = await kos(e, olaylar);
        assert.deepEqual(s.urun, urun, olaylar);
        if (ileti !== undefined) assert.ok(s.ileti.startsWith(ileti), `${olaylar}: ${s.ileti}`);
      }
      await denge();
    });
  }
  test('hatalı parçanın kararı ne olursa olsun sonuç aynı', async () => {
    for (const k of ['kabul', 'hurda', 'red']) {
      const e = await ac();
      await elleVer(e, 35);
      assert.deepEqual((await kos(e, `${BAS} H3 D${k} ${SON}`)).urun, [0, 0, 6], k);
    }
    await denge();
  });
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
});
