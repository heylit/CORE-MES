import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimEksisiOrtami } from './sayim-eksi-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 5013: eksiyi yazan bölünmüş işte bakılan aile (Risk koşul 1, A3) ve kapanışın yarışları (K15, H4). Veriler uydurmadır.
describe('5013 bölünmüş işin eksi satırı ve yarışlar (gerçek PostgreSQL)', () => {
  const t = sayimEksisiOrtami('stok_sayim_eksi_aile');
  const { alindi, ayrilan, basla, bekleyenler, bitir, denge, durumYaz, ekranda, eksili, emirAc, emirNo, frezede, gonder, isEmriNo, istek, kapali, kisi, kolAyir, makineEkle, o, olur, onayla, op10, op10Surer, say, saydir, sayVeOnayla, statu, surumu, tx, uyar, yeniFreze, yer } = t;
  const tornayiBosalt = (konum: number) => o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [yer.hm, konum, statu.get(10)]);
  const makineVer = async (id: number): Promise<void> => {
    for (const op of [10, 20, 30]) await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND op_no = $4', [id, await makineEkle(yer.freze.id), yer.freze.id, op]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [id, yer.freze.id]);
    await o().sahip.sorgu(`INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) SELECT id, $2::int, NULL FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ON CONFLICT DO NOTHING`, [id, yer.freze.konum]);
  };

  test('K2, A3: kolun eksisi, katıldığı üst iş OP 10 sayabildiği ya da parçası önceki yerde durduğu sürece sayılmaz; üst iş kapanınca sayılır', async () => {
    const e = await emirAc(5);
    await op10(e, 5);
    const kol = await kolAyir(e.id, 2);
    const no = await emirNo(e.id);
    await basla(kol); await say(kol, 2);
    assert.match(await ekranda(), new RegExp(`^${no} işinin parçası`), 'kol daha katılmamış');
    await bitir(kol);
    assert.deepEqual((await frezede())[0], [10, 'lotsuz', -2]);
    assert.match(await ekranda(), new RegExp(`^${no} işinin parçası`));
    await tornayiBosalt(e.ist.konum);
    assert.equal(await ekranda(), 'sayilir', 'OP 10 bitmiş, parça başka yerde değil: kendiliğinden kapanmaz');
    await op10Surer(e.id, 9);
    assert.match(await ekranda(), new RegExp(`^${no} açık; OP 10 sayımı`));
    await durumYaz(e.id, 'bitti');
    await sayVeOnayla([10, null, '0'], [20, null, '0']);
    assert.deepEqual(await frezede(), []);
  });

  test('A3: bütünüyle dağıtılmış ana iş ve OP 10\'u sayılmamış kardeş parti, bitmiş partinin eksisini sayıma kapatmaz', async () => {
    const e = await emirAc(5);
    const { altEmirIdleri: [a, b] } = await olur(istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await surumu(e.id), partiler: [{ adet: 3 }, { adet: 2 }] }));
    await makineVer(a!); await makineVer(b!);
    // Parti hammaddeyi frezede bulamadan sayar: OP 10 hâli yazılır, sonraki adım onu kullanır.
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', 3, now())", [yer.hm, yer.freze.konum]);
    await op10({ id: a!, ist: e.ist, parti: e.parti }, 3);
    await tornayiBosalt(yer.freze.konum);
    await basla(a!); await say(a!, 3);
    assert.match(await ekranda(), /^sayilir$/);
    await durumYaz(a!, 'bitti');
    const acik = await o().sahip.sorgu<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = ANY($1::int[])', [[e.id, b]]);
    assert.ok(acik.every((x) => x.d !== 'bitti' && x.d !== 'iptal'));
    assert.equal(await ekranda(), 'sayilir');
    await sayVeOnayla([10, null, '0'], [20, null, '3']);
    assert.deepEqual((await frezede()).filter(([op]) => op === 10), []);
  });

  test('Risk koşul 4: artı satırın ayrılanı iş bitince kalkmıştır, sayım onu geride bırakmaz', async () => {
    const e = await eksili(3);
    assert.equal(await ayrilan(e.id, 20), 3);
    await bitir(e.id); await basla(e.id); await say(e.id, 1); await bitir(e.id);
    assert.equal(await ayrilan(e.id, 20), 0);
    await sayVeOnayla([10, null, '0'], [20, null, '0']);
    assert.equal((await denge()).ayrilan, null);
  });

  test('H4: bitişi geri alınan OP 10 kaydı sürerken onay bekler, sonra reddedilir; önce onay biterse satır kapanır, geri alma sürer', async () => {
    for (const onceGeriAl of [true, false]) {
      await t.yeniFreze();
      const e = await emirAc(5);
      await op10(e, 4);
      await basla(e.id); await say(e.id, 3);
      await tornayiBosalt(e.ist.konum);
      await olur(saydir([10, null, '0'], [20, null, '3']));
      const [f] = await bekleyenler();
      const geriAl = `/adimli-emirler/${String(e.id)}/is-emirleri/${String(await isEmriNo(e.id, 10))}/bitisi-geri-al`;
      if (onceGeriAl) {
        let onay: ReturnType<typeof onayla> | undefined;
        await o().sahip.tx(async (db) => {
          await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [e.id]);
          await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', bitis = NULL, saglam_adet = NULL WHERE uretim_emri_id = $1 AND op_no = 10", [e.id]);
          onay = onayla(f!);
          assert.equal(await Promise.race([onay.then(() => 'bitti'), new Promise((r) => setTimeout(() => r('bekliyor'), 400))]), 'bekliyor');
        });
        uyar(await onay!, 409, /OP 10 sayımı bu satırı kapatır/);
        assert.deepEqual((await frezede())[0], [10, 'lotsuz', -3]);
      } else {
        const [x, y] = await Promise.all([onayla(f!), istek('yonetici', 'POST', geriAl, {})]);
        assert.ok([200, 409].includes(x.durum) && y.durum < 500, JSON.stringify([x, y]));
        assert.deepEqual((await frezede()).filter(([op]) => op === 10), x.durum === 200 ? [] : [[10, 'lotsuz', -3]]);
      }
    }
  });

  test('K15, H4: sayım ve onay teslim alma ile aynı anda: satır bir kez kapanır', async () => {
    for (let i = 0; i < 4; i += 1) {
      await t.yeniFreze();
      const e = await kapali();
      await olur(saydir([10, null, '0'], [20, null, '3']));
      const [f] = await bekleyenler();
      const g = await gonder(e, 3);
      const al = istek('alan', 'POST', `/stok/teslimler/${String(g.id)}/teslim-al`, { surum: g.surum, alinan: '3' });
      const [a, x, s] = await Promise.all([al, onayla(f!), saydir([10, null, '0'], [20, null, '3'])]);
      assert.deepEqual([a.durum, x.durum, s.durum], [200, 409, 409], JSON.stringify([a, x, s]));
      assert.deepEqual([await ekranda(), (await denge()).toplam], ['yok', '40.000']);
    }
    // Gönderim ile onay aynı anda: teslim yalnız yer değiştirir, iki sırada da toplam aynıdır.
    await t.yeniFreze();
    const e = await kapali();
    await olur(saydir([10, null, '0'], [20, null, '3']));
    const [f] = await bekleyenler();
    const [x, y] = await Promise.all([onayla(f!), istek('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: yer.hm, miktar: '3', statuId: statu.get(10), partiId: e.parti, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: yer.freze.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: 'orn-yaris-gonder-1' })]);
    assert.ok([200, 409].includes(x.durum) && y.durum < 500, JSON.stringify([x, y]));
    assert.equal((await denge()).toplam, x.durum === 200 ? '43.000' : '40.000');
    void alindi;
  });

  test('B1: satırı önceden sayımla kapatılmış iş, sonraki açık işin eksisini örtmez; o iş bitince sayılır', async () => {
    await yeniFreze();
    const say = () => sayVeOnayla([10, null, '0'], [20, null, '3']);
    await kapali(3); await say();
    const b = await eksili(2);
    assert.match(await ekranda(), new RegExp(`^${await emirNo(b.id)} işinin parçası`));
    uyar(await saydir([10, null, '0'], [20, null, '5']), 409, /sayılmaz/);
    await alindi(await gonder(b, 2), 2);
    assert.deepEqual(await frezede(), [[20, 'lotsuz', 3], [20, 'lotlu', 2]], 'gelen parça eksiyi kapatır, fazla parça kalmaz');
    // Tersi: teslim gelmeden iş biter.
    await yeniFreze();
    await kapali(3); await say();
    const c = await eksili(2);
    await durumYaz(c.id, 'bitti');
    assert.equal(await ekranda(), 'sayilir');
    await sayVeOnayla([10, null, '0'], [20, null, '5']);
    assert.deepEqual(await frezede(), [[20, 'lotsuz', 5]]);
  });

  test('B2: açık işin parçası başka yerde kalite kararı bekliyorsa ya da şartlıysa sayılmaz; reddedildiyse sayılır', async () => {
    for (const hedef of ['karar_bekliyor', 'sartli', 'red'] as const) {
      await yeniFreze();
      const e = await eksili(3);
      await tx(async (db) => kaliteDegistir(db, (await kisi('yonetici')).id, {
        malzemeId: yer.hm, konumId: e.ist.konum, partiId: e.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef, miktar: 3000n, uretimEmriId: e.id, aciklama: 'ORN karar',
      }));
      if (hedef === 'red') assert.equal(await ekranda(), 'sayilir');
      else assert.match(await ekranda(), new RegExp(`^${await emirNo(e.id)} işinin parçası`), hedef);
    }
  });
});
