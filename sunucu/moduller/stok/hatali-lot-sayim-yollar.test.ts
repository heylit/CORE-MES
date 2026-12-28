import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliLotOrtami, kaliteOrtami, type Lot } from './hatali-lot-ortak.test.ts';
import { KARARLAR, sayimOrtami } from './hatali-lot-sayim-ortak.test.ts';
import { lotaDevret } from './servis/uretim-lotu.ts';

// 5395: stoktan çıkarılan, kolda yeniden bulunan, geri alınan ya da aynı anda karar verilen parça ikinci kez düşmez. Veriler uydurmadır.
describe('5395 kararı bekleyen parçanın çıkışı, kolu ve geri alınması (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const ortam = hataliLotOrtami('stok_hatali_sayim_yol');
  const { basla, bitir, defterTutar, hatali, karar, kayitIptal, kaynakYaz, o, say, stok, tamam } = ortam;
  const kalite = kaliteOrtami(ortam);
  const { al, hataliKur, kaliteye } = kalite;
  const { satirlari, sayGonder, bekleyenler, onayla, sayVeOnayla, cikar, geriAl, sonHareket, eksiYok, beklenen } = sayimOrtami(ortam, kalite);

  test('A6: hatalı kaydı geri alınınca sayımın 0 yazdığı parça sağlam lota döner', async () => {
    for (const [saglam, m] of [[null, '0'], ['10', '0'], [null, '2']] as const) {
      const { x, h } = await hataliKur();
      await sayVeOnayla(x, x.ist[0]!.konum, [...(saglam === null ? [] : [[h.lot, saglam] as const]), [h.hLot!, m]]);
      await tamam(kayitIptal(x.e, h.kayit));
      assert.equal(await stok(x), 'A/hm1/-/serbest=10', `${String(saglam)} ${m}`);
      await defterTutar(x);
    }
  });
  test('A7: çıkış yazılmış parçada hurda bir kez düşer; öteki kararlar, bölme ve kaydın geri alınması durur, çıkış geri alınınca geçer', async () => {
    for (const hataliAdet of [1, 3]) {
      const h1 = await hataliKur({ hataliAdet });
      await cikar(h1.x, h1.h.hLot!, '1');
      const r = await karar(h1.h.kayit, 'hurda');
      assert.equal(await stok(h1.x), await beklenen('hurda', { hataliAdet }));
      assert.match(r.uyari ?? '', /1 adet karardan önce stoktan çıkarılmıştı; hurdayla birleştirildi\./);
      await defterTutar(h1.x);
      for (const k of ['kabul', 'sartli_kabul', 'rework'] as const) {
        const { x, h } = await hataliKur({ hataliAdet });
        const c = await cikar(x, h.hLot!, '1');
        const once = await stok(x);
        assert.match((await ortam.ileti(karar(h.kayit, k))) ?? '', /1 adet \d\d\.\d\d\.\d{4} tarihinde stoktan çıkarılmış\. Stok Merkezi, Hareketler/);
        assert.match((await kayitIptal(x.e, h.kayit)).govde.mesaj, /stoktan çıkarılmış/);
        if (hataliAdet === 3) assert.match((await ortam.ileti(karar(h.kayit, 'hurda', { adet: 1, beklenenAdet: 3 }))) ?? '', /stoktan çıkarılmış/);
        assert.equal(await stok(x), once);
        assert.equal((await geriAl(c)).durum, 200);
        await karar(h.kayit, k);
        assert.equal(await stok(x), await beklenen(k, { hataliAdet }));
      }
    }
    const { x, h } = await hataliKur();
    const c = await cikar(x, h.hLot!, '1');
    assert.equal((await geriAl(c)).durum, 200);
    await tamam(kayitIptal(x.e, h.kayit));
    assert.equal(await stok(x), 'A/hm1/-/serbest=10');
  });
  test('A7: çıkış yazılmış parçaya red: stok değişmez, söylenir', async () => {
    const { x, h } = await hataliKur();
    await cikar(x, h.hLot!, '1');
    const once = await stok(x);
    assert.match((await karar(h.kayit, 'red')).uyari ?? '', /stoktan çıkarılmış; stok değişmedi/);
    assert.equal(await stok(x), once);
  });
  // Rework parçası kolda yeniden hatalı bulundu; katılmış kolda öteki parça bitmiş ve emre dönmüştür.
  for (const katilmis of [false, true]) {
    for (const k of KARARLAR) {
      test(`A8: ${katilmis ? 'katılmış kolun' : 'kolun'} hatalı parçası 0 sayıldı, sonra ${k}`, async () => {
        const sonuc = [];
        for (const sayilan of [[], ['0'], ['0', '1']] as const) {
          const { x, h } = await hataliKur({ hataliAdet: 2 });
          await say(x.e, 8, h.lot.id);
          await bitir(x.e);
          await karar(h.kayit, 'rework');
          const w = (await o().vt.tek<Lot>('SELECT id, lot_no AS "lotNo" FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND durum = \'acik\' ORDER BY id DESC LIMIT 1', [h.kol]))!;
          await kaynakYaz(h.kol, x.ist[0]!.makine);
          await basla(h.kol, w.id);
          await bitir(h.kol, 2);
          await basla(h.kol, w.id);
          const h2 = await hatali(h.kol, 1, w);
          if (katilmis) await bitir(h.kol, 1);
          assert.equal((await o().vt.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [h.kol]))!.durum, katilmis ? 'iptal' : 'basladi');
          // Sayılacak sağlam parça yalnız kolun lotundadır; katılan kolda o parça işlenmiştir.
          for (const m of sayilan) await sayVeOnayla(x, x.ist[0]!.konum, [[h2.hLot!, m]]);
          await karar(h2.kayit, k);
          sonuc.push(await stok(x));
          await defterTutar(x);
          await eksiYok(x);
        }
        assert.deepEqual(sonuc, [sonuc[0], sonuc[0], sonuc[0]]);
      });
    }
  }
  for (const k of KARARLAR) {
    test(`A8: iki girdili adımda bir girdi ya da ikisi 0 sayıldı, sonra ${k}`, async () => {
      const girdiler = ['1', '2'];
      const sayimsiz = await beklenen(k, { girdiler });
      for (const eksikler of [[0], [1], [0, 1]]) {
        const { x, h } = await hataliKur({ girdiler });
        for (const n of eksikler) {
          await sayGonder(x, x.ist[0]!.konum, [[h.hLot!, '0']], x.hmler[n]);
          for (const c of await onayla(x.ist[0]!.konum)) assert.equal(c.durum, 200, c.mesaj);
        }
        await karar(h.kayit, k);
        assert.equal(await stok(x), sayimsiz, `eksik sayılan ${eksikler.join()}`);
        await defterTutar(x);
        await eksiYok(x);
      }
    });
  }
  // Karşılık yalnız aynı sayımın ters farkıdır: başka sayımda üst lotta bulunan parça hatalının eksiğini kapatmaz.
  for (const once of [true, false]) {
    test(`sağlamda bulunan fazla ${once ? 'önceki' : 'sonraki'} sayımdadır, -H 0 ayrı sayıldı: karar sağlama dokunmaz`, async () => {
      for (const k of ['hurda', 'kabul'] as const) {
        const { x, h } = await hataliKur();
        const saglam = async () => sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, '10']]), eksik = async () => sayVeOnayla(x, x.ist[0]!.konum, [[h.hLot!, '0']]);
        await (once ? saglam() : eksik());
        await (once ? eksik() : saglam());
        await karar(h.kayit, k);
        const c = await hataliKur();
        await sayVeOnayla(c.x, c.x.ist[0]!.konum, [[c.h.lot, '10']]);
        await karar(c.h.kayit, k);
        assert.equal(await stok(x), await stok(c.x), k);
        await defterTutar(x);
      }
    });
  }
  test('A9: payı ayrılmamış eski kayıtta sonuç değişmez', async () => {
    for (const k of ['hurda', 'kabul', 'rework'] as const) {
      const { x, h } = await hataliKur();
      await ortam.eskiKayitYap(x, h);
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, '9']]);
      const r = await karar(h.kayit, k);
      assert.doesNotMatch(r.uyari ?? '', /düzeltildi/);
      await defterTutar(x);
    }
  });
  test('A14: kararın kapattığı sayım ve karşılığı Stok Merkezi\'nden geri alınmaz; karardan önce alınır (A25)', async () => {
    for (const k of KARARLAR) {
      const { x, h } = await hataliKur();
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, '10'], [h.hLot!, '0']]);
      const [saglam, hataliH] = [await sonHareket(h.lot, 'sayim_fazla'), await sonHareket(h.hLot!, 'sayim_eksik')];
      await karar(h.kayit, k);
      const once = await stok(x);
      for (const id of [saglam, hataliH]) { const c = await geriAl(id); assert.equal(c.durum, 409, k); assert.match(c.govde.mesaj!, /kalite kararıyla düzeltildi/); }
      assert.equal(await stok(x), once);
      const y = await hataliKur();
      await sayVeOnayla(y.x, y.x.ist[0]!.konum, [[y.h.hLot!, '0']]);
      assert.equal((await geriAl(await sonHareket(y.h.hLot!, 'sayim_eksik'))).durum, 200);
      assert.doesNotMatch((await karar(y.h.kayit, k)).uyari ?? '', /düzeltildi/);
      assert.equal(await stok(y.x), await beklenen(k));
    }
  });
  test('A15 A21: bir sayımın iki farkından yalnız biri onaylandı, karar verildi, öteki onaylanmaz', async () => {
    for (const k of KARARLAR) for (const once of ['hatali', 'saglam'] as const) {
      const { x, h } = await hataliKur();
      const konum = x.ist[0]!.konum;
      await sayGonder(x, konum, [[h.lot, '10'], [h.hLot!, '0']]);
      const [ilk, sonra] = once === 'hatali' ? [h.hLot!, h.lot] : [h.lot, h.hLot!];
      const hepsi = await bekleyenler(konum);
      if (hepsi.length < 2) continue;
      assert.deepEqual((await onayla(konum, ilk)).map((c) => c.durum), [200]);
      await karar(h.kayit, k);
      const c = await onayla(konum, sonra);
      assert.deepEqual(c.map((r) => r.durum), [409], `${k} ${once}`);
      assert.match(c[0]!.mesaj!, /gözü yeniden saydırın/);
      if (once === 'hatali') assert.equal(await stok(x), await beklenen(k));
      await defterTutar(x);
    }
  });
  test('A18: üst lotun farkı eşik altında kalıp doğrudan yazılsa da karşılık bulunur', async () => {
    await o().sahip.sorgu('UPDATE stok_depo SET sayim_esik_yuzde = 50');
    try {
      for (const k of KARARLAR) {
        const { x, h } = await hataliKur();
        await sayGonder(x, x.ist[0]!.konum, [[h.lot, '10'], [h.hLot!, '0']]);
        const l = await onayla(x.ist[0]!.konum);
        assert.deepEqual(l.map((c) => c.durum), [200], 'yalnız hatalının farkı onaya gitti');
        await karar(h.kayit, k);
        assert.equal(await stok(x), await beklenen(k));
      }
    } finally { await o().sahip.sorgu('UPDATE stok_depo SET sayim_esik_yuzde = DEFAULT'); }
  });
  test('A19: çıkıştan sonra sayımla geri gelen parça çıkışı kapatır; sayılmayan ayrıca eksiktir', async () => {
    const a = await hataliKur({ hataliAdet: 3 });
    await cikar(a.x, a.h.hLot!, '1');
    await sayVeOnayla(a.x, a.x.ist[0]!.konum, [[a.h.hLot!, '3']]);
    await karar(a.h.kayit, 'kabul');
    assert.equal(await stok(a.x), await beklenen('kabul', { hataliAdet: 3 }));
    const b = await hataliKur({ hataliAdet: 3 });
    await cikar(b.x, b.h.hLot!, '1');
    await sayVeOnayla(b.x, b.x.ist[0]!.konum, [[b.h.hLot!, '1']]);
    assert.match((await ortam.ileti(karar(b.h.kayit, 'kabul'))) ?? '', /1 adet .* stoktan çıkarılmış/);
    await karar(b.h.kayit, 'hurda');
    assert.equal(await stok(b.x), await beklenen('hurda', { hataliAdet: 3 }));
    await defterTutar(b.x);
  });
  test('A22: fazla istasyondaki satırdan düşer, kalitenin elindeki parça kalır', async () => {
    for (const k of ['red', 'kabul', 'hurda'] as const) {
      const { x, h } = await hataliKur();
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.hLot!, '2']]);
      // Kalite, istasyondaki iki parçadan yalnız kararı bekleyeni almıştır.
      const p = (await satirlari(x)).find((r) => r.lot === h.hLot!.id)!;
      const alan = await ortam.ekle("SELECT id FROM stok_konum WHERE tur = 'karantina' AND aktif ORDER BY id DESC LIMIT 1");
      await o().vt.tx((db) => lotaDevret(db, ortam.kisiler.get('yonetici')!, { malzemeId: x.hm, konumId: p.konum, hedefKonumId: alan, kaynakParti: p.parti!, hedefParti: p.parti!, miktar: '1', uretimEmriId: x.e, lotNo: h.hLot!.lotNo, statuId: null, kalite: 'karar_bekliyor' }));
      await karar(h.kayit, k);
      const sonuc = await stok(x);
      const c = await hataliKur();
      for (const y of (await kaliteye(c.h.kayit)).teslimler) await al(y);
      await karar(c.h.kayit, k);
      assert.equal(sonuc, await stok(c.x), k);
      await defterTutar(x);
    }
  });
  test('A23: kiloyla tüketilen girdide fark kiloyla kapanır, ileti adet demez', async () => {
    const g = { girdiler: ['2.5'] };
    for (const k of ['hurda', 'kabul', 'rework'] as const) {
      const { x, h } = await hataliKur(g);
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.hLot!, '2.3']]);
      const r = await karar(h.kayit, k);
      assert.equal(await stok(x), await beklenen(k, g));
      assert.match(r.uyari ?? '', /sayımda 0,2( \S+)? eksik yazılmıştı/);
    }
  });
  test('A24: kısmi karardan sonra kalanı 0 sayıldı, ona da karar; sayım bölmeden önce', async () => {
    const [a, b] = [await hataliKur({ hataliAdet: 3 }), await hataliKur({ hataliAdet: 3 })];
    for (const { h } of [a, b]) await karar(h.kayit, 'kabul', { adet: 1, beklenenAdet: 3 });
    const kalan = (await o().vt.tek<Lot>('SELECT id, lot_no AS "lotNo" FROM stok_refakat_partisi WHERE hatali_kaydi_id = $1', [a.h.kayit]))!;
    await sayVeOnayla(a.x, a.x.ist[0]!.konum, [[kalan, '0']]);
    for (const { h } of [a, b]) await karar(h.kayit, 'hurda', { adet: 2, beklenenAdet: 2 });
    assert.equal(await stok(a.x), await stok(b.x));
    await defterTutar(a.x);
  });
  test('A10: iki hatalının kararı ve sayımın onayı aynı anda: karşılık bir kez kullanılır, eksi yok', async () => {
    const { x, h } = await hataliKur();
    const h2 = await hatali(x.e, 1, h.lot);
    await sayVeOnayla(x, x.ist[0]!.konum, [[h2.lot, '9'], [h.hLot!, '0'], [h2.hLot!, '0']]);
    const s = await Promise.allSettled([karar(h.kayit, 'hurda'), karar(h2.kayit, 'hurda')]);
    for (const [i, r] of s.entries()) if (r.status === 'rejected') await karar([h, h2][i]!.kayit, 'hurda');
    assert.equal(await stok(x), 'A/hm1/-/serbest=8');
    await defterTutar(x);
    const y = await hataliKur();
    await sayGonder(y.x, y.x.ist[0]!.konum, [[y.h.hLot!, '0']]);
    const [c] = await Promise.all([onayla(y.x.ist[0]!.konum), karar(y.h.kayit, 'hurda')]);
    assert.ok([200, 409].includes(c[0]!.durum));
    assert.equal(await stok(y.x), await beklenen('hurda'));
    await defterTutar(y.x);
  });
});
