import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliLotOrtami, type Karar, type Kurulum, type Lot } from './hatali-lot-ortak.test.ts';

// 5349 dilim 1: hatalı parçanın payı -H'deyken verilen her karar, pay hiç ayrılmamış gibi (eski kayıt) bir kez düşer.
describe('stok: hatalı lotun payı kararda (gerçek PostgreSQL)', () => {
  const { basla, bitir, bugunku, defterTutar, dusen, ekle, eskiKayitYap, hatali, karar, kaynakYaz, kur, lotStogu, o, say, stok, tasi } = hataliLotOrtami('stok_hatali_karar');

  // 10 parçanın 3'ü sağlam sayıldı, 1'i hatalı: OP10'da ya da OP20'de.
  async function hataliIs(statulu: boolean, op: 10 | 20, eski: boolean, adim = 3) {
    const x = await kur({ statulu, adim });
    if (op === 20) {
      await basla(x.e, x.lot.id);
      await say(x.e, 10, x.lot.id);
      await bitir(x.e);
      await tasi(x, x.lot, 10, x.ist[0]!, x.ist[1]!, x.statu(10));
    }
    await basla(x.e, x.lot.id);
    await say(x.e, 3, x.lot.id);
    const h = await hatali(x.e, 1, x.lot);
    if (eski) await eskiKayitYap(x, h);
    return { x, h };
  }
  // İşin sonu: kalan sağlamlar sayılır, reworkte kol da yapılır.
  async function sonunaKadar(x: Kurulum, h: { kol: number; lot: Lot }, op: number, k: Karar): Promise<void> {
    await say(x.e, 6, (await bugunku(h.lot.id)).id);
    await bitir(x.e);
    if (k !== 'rework') return;
    await kaynakYaz(h.kol, x.ist[op / 10 - 1]!.makine);
    for (let n = 0; n < 2; n += 1) { await basla(h.kol, null); await bitir(h.kol, 1); }
  }
  const lotlar = (x: Kurulum) => o().vt.sorgu<Lot>('SELECT id, lot_no AS "lotNo" FROM stok_refakat_partisi WHERE hatali_kaydi_id IS NOT NULL AND uretim_emri_id = $1', [x.e]);

  for (const statulu of [false, true]) {
    for (const op of [10, 20] as const) {
      for (const sonAdim of [false, true]) for (const k of ['hurda', 'kabul', 'sartli_kabul', 'rework'] as const) {
        test(`H11-H13, H17 ${statulu ? 'hâl veren' : 'hâl vermeyen'} rota, OP${op}${sonAdim ? ' son adım' : ''}, ${k}: stok ve düşen, payı ayrılmamış eski kayıtla aynı; -H'de pay kalmaz`, async () => {
          const adim = sonAdim ? op / 10 : 3;
          const yeni = await hataliIs(statulu, op, false, adim);
          const eski = await hataliIs(statulu, op, true, adim);
          await karar(yeni.h.kayit, k);
          await karar(eski.h.kayit, k);
          assert.equal(await lotStogu(yeni.x, yeni.h.hLot!), '');
          assert.equal(await stok(yeni.x), await stok(eski.x), 'karar anında');
          assert.deepEqual(await dusen(yeni.x), await dusen(eski.x));
          for (const { x, h } of [yeni, eski]) await sonunaKadar(x, h, op, k);
          assert.equal(await stok(yeni.x), await stok(eski.x), 'iş bitince');
          assert.deepEqual(await dusen(yeni.x), await dusen(eski.x));
          assert.equal((await stok(yeni.x)).includes('=-'), false, 'eksi kalmaz');
          await defterTutar(yeni.x);
        });
      }
      test(`H14 ${statulu ? 'hâl veren' : 'hâl vermeyen'} rota, OP${op}, red: pay -H'de red kalır, düşmez; kalanların sayımı ona dokunmaz`, async () => {
        const { x, h } = await hataliIs(statulu, op, false);
        const once = await dusen(x);
        await karar(h.kayit, 'red');
        const hal = op === 10 || !statulu ? '-' : '10';
        const beklenen = `${op === 10 ? 'A' : 'B'}/hm1/${hal}/red=1`;
        assert.equal(await lotStogu(x, h.hLot!), beklenen);
        assert.deepEqual(await dusen(x), once);
        await sonunaKadar(x, h, op, 'red');
        assert.equal(await lotStogu(x, h.hLot!), beklenen);
        assert.equal((await stok(x)).includes('=-'), false);
        await defterTutar(x);
      });
    }
  }

  test('R1 hâl vermeyen rota: kalan parçalar sonraki istasyona gitti, sonra rework; -W\'nin payı -H\'nin yerinden doğar', async () => {
    const { x, h } = await hataliIs(false, 10, false);
    await say(x.e, 6, h.lot.id);
    await bitir(x.e);
    await tasi(x, h.lot, 9, x.ist[0]!, x.ist[1]!, null);
    await karar(h.kayit, 'rework');
    const w = (await o().vt.tek<Lot>("SELECT id, lot_no AS \"lotNo\" FROM stok_refakat_partisi WHERE lot_no = $1", [`${x.lot.lotNo}-W1`]))!;
    assert.equal(await lotStogu(x, w), 'A/hm1/-/serbest=1');
    assert.equal(await stok(x), 'A/hm1/-/serbest=1 B/hm1/-/serbest=9');
    await defterTutar(x);
  });

  test('H16 kalanlar tükendi, numara değişti, emir bitti: hurda payı yine bir kez düşer', async () => {
    const { x, h } = await hataliIs(true, 10, false);
    await say(x.e, 6, h.lot.id);
    await bitir(x.e);
    assert.equal(await stok(x), 'A/hm1/-/karar_bekliyor=1 A/hm1/10/serbest=9');
    await karar(h.kayit, 'hurda');
    assert.equal(await stok(x), 'A/hm1/10/serbest=9');
    assert.deepEqual(await dusen(x), { hm1: 1 });
    await defterTutar(x);
  });

  test('H15 üçte birine karar: pay ikiye bölünür, kalan ikisi karar bekler; toplam aynı', async () => {
    for (const k of ['hurda', 'rework', 'red'] as const) {
      const x = await kur({ statulu: true });
      await basla(x.e, x.lot.id);
      await say(x.e, 3, x.lot.id);
      const h = await hatali(x.e, 3, x.lot);
      assert.equal(await lotStogu(x, h.hLot!), 'A/hm1/-/karar_bekliyor=3');
      await karar(h.kayit, k, { adet: 1, beklenenAdet: 3 });
      const bekleyen = (await Promise.all((await lotlar(x)).map((l) => lotStogu(x, l)))).filter((s) => s !== '').sort();
      assert.deepEqual(bekleyen, k === 'red' ? ['A/hm1/-/karar_bekliyor=2', 'A/hm1/-/red=1'] : ['A/hm1/-/karar_bekliyor=2'], k);
      await karar(h.kayit, 'hurda', { beklenenAdet: 2 });
      assert.deepEqual(await dusen(x), { hm1: k === 'hurda' ? 3 : 2 });
      await defterTutar(x);
    }
  });

  // Onaylı eksi: parçanın payı yerinde dururken bulunamamış demektir; sonradan başka lotun parçasıyla kapanır.
  const eksiler = (x: Kurulum) => ekle('SELECT count(*)::int AS id FROM stok_hareketi WHERE onayli_eksi AND malzeme_id = ANY($1::int[])', [x.hmler]);

  for (const sayildi of [false, true]) test(`iki hatalı birden beklerken birine hurda, sağlamlar ${sayildi ? 'sayılmış' : 'sayılmamış'}: parça kendi lotundan düşer, öteki lotun sağlamına dokunulmaz`, async () => {
    const x = await kur({ statulu: true, adim: 3 });
    await basla(x.e, x.lot.id);
    await say(x.e, 10, x.lot.id);
    await bitir(x.e);
    // Beş parça önce gitti: OP20'de iki lot var.
    await tasi(x, x.lot, 5, x.ist[0]!, x.ist[1]!, x.statu(10));
    const kalan = (await o().vt.sorgu<Lot>("SELECT r.id, r.lot_no AS \"lotNo\" FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE b.konum_id = $1 AND b.miktar > 0", [x.ist[0]!.konum]))[0]!;
    await tasi(x, kalan, 5, x.ist[0]!, x.ist[1]!, x.statu(10));
    await basla(x.e, kalan.id);
    const h1 = await hatali(x.e, 2, kalan);
    const h2 = await hatali(x.e, 2, h1.lot);
    if (sayildi) await say(x.e, 6, h2.lot.id);
    const oteki = async (): Promise<string[]> => (await o().vt.sorgu<{ s: string }>(
      `SELECT r.lot_no || '=' || sum(b.miktar)::float8 AS s FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
        WHERE b.malzeme_id = $1 AND b.miktar > 0 AND r.hatali_kaydi_id IS NULL GROUP BY r.lot_no ORDER BY 1`, [x.hm])).map((r) => r.s);
    const once = await oteki();
    await karar(h1.kayit, 'hurda');
    assert.deepEqual(await oteki(), once);
    assert.equal(await eksiler(x), 0);
    assert.equal(await lotStogu(x, h2.hLot!), 'B/hm1/10/karar_bekliyor=2');
    assert.deepEqual(await dusen(x), { hm1: 2 });
    await defterTutar(x);
  });

  test('payı ayrılamayan hatalının parçası iki lotta: kabul ikisinden de alır', async () => {
    const x = await kur({ statulu: true, adim: 3 });
    await basla(x.e, x.lot.id);
    await say(x.e, 10, x.lot.id);
    await bitir(x.e);
    await tasi(x, x.lot, 5, x.ist[0]!, x.ist[1]!, x.statu(10));
    const kalan = (await o().vt.sorgu<Lot>("SELECT r.id, r.lot_no AS \"lotNo\" FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE b.konum_id = $1 AND b.miktar > 0", [x.ist[0]!.konum]))[0]!;
    await tasi(x, kalan, 5, x.ist[0]!, x.ist[1]!, x.statu(10));
    await basla(x.e, kalan.id);
    const h = await hatali(x.e, 7, kalan);
    assert.equal(await lotStogu(x, h.hLot!), '', 'kartın lotunda beş parça var');
    await karar(h.kayit, 'kabul');
    assert.equal(await eksiler(x), 0);
    assert.equal(await stok(x), 'B/hm1/10/serbest=3 B/hm1/20/serbest=7');
    await defterTutar(x);
  });

  test('H12 ikinci kez hatalı: rework parçası yine hatalıysa -H, -W\'den payıyla ayrılır ve hurda bir kez düşer', async () => {
    const { x, h } = await hataliIs(true, 10, false);
    await say(x.e, 6, h.lot.id);
    await bitir(x.e);
    await karar(h.kayit, 'rework');
    const w = (await o().vt.tek<Lot>('SELECT id, lot_no AS "lotNo" FROM stok_refakat_partisi WHERE lot_no = $1', [`${x.lot.lotNo}-W1`]))!;
    assert.equal(await lotStogu(x, w), 'A/hm1/-/serbest=1');
    await kaynakYaz(h.kol, x.ist[0]!.makine);
    await basla(h.kol, w.id);
    await bitir(h.kol, 1);
    await basla(h.kol, w.id);
    const h2 = await hatali(h.kol, 1, w);
    assert.equal(await lotStogu(x, h2.hLot!), 'A/hm1/-/karar_bekliyor=1');
    assert.equal(await lotStogu(x, w), '');
    await karar(h2.kayit, 'hurda');
    assert.deepEqual(await dusen(x), { hm1: 1 });
    await defterTutar(x);
  });

  // Yeniden hatalı parça ayrı kola bölünür; ayrıldığı lot kardeş kolundur ve karar onu ancak iç yoldan okur.
  for (const katilmis of [false, true]) for (const [k, sonuc] of [
    ['hurda', ''], ['kabul', 'A/hm1/10/serbest=1'], ['sartli_kabul', 'A/hm1/10/sartli=1'], ['rework', 'A/hm1/-/serbest=1'], ['red', 'A/hm1/-/red=1'],
  ] as const) {
    test(`5408 reworkteki iki parçadan biri yine hatalı, kol ${katilmis ? 'katılmış' : 'sürüyor'}, ${k}`, async () => {
      const x = await kur({ statulu: true });
      await basla(x.e, x.lot.id);
      const h = await hatali(x.e, 2, x.lot);
      await say(x.e, 8, h.lot.id);
      await bitir(x.e);
      await karar(h.kayit, 'rework');
      const w = (await o().vt.tek<Lot>('SELECT id, lot_no AS "lotNo" FROM stok_refakat_partisi WHERE lot_no = $1', [`${x.lot.lotNo}-W1`]))!;
      await kaynakYaz(h.kol, x.ist[0]!.makine);
      await basla(h.kol, w.id);
      await bitir(h.kol, 2);
      await basla(h.kol, w.id);
      const h2 = await hatali(h.kol, 1, w);
      if (katilmis) await bitir(h.kol, 1);
      assert.notEqual(h2.kol, h.kol);
      const topla = (metin: string): Record<string, number> => { const t: Record<string, number> = {}; for (const y of metin.split(' ').filter((q) => q !== '')) { const [a, m] = y.split('='); t[a!] = (t[a!] ?? 0) + Number(m); } return t; };
      await karar(h2.kayit, k);
      if (k === 'rework' && katilmis) {
        // Kardeş kolun kartı yalnız kararda okunur; terminalde okutulamaz.
        await kaynakYaz(h2.kol, x.ist[0]!.makine);
        await basla(h2.kol, null);
        await assert.rejects(say(h2.kol, 1, h2.lot.id), /başka bir emrin/);
      }
      // 8 sağlam ana emirde; koldaki sağlam parça katıldıysa işlenmiştir, yoksa istasyondadır.
      assert.deepEqual(topla(await stok(x)), topla(`A/hm1/10/serbest=8 ${katilmis ? 'A/hm1/10/serbest=1' : 'A/hm1/-/serbest=1'} ${sonuc}`));
      await defterTutar(x);
    });
  }
});
