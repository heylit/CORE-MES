import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { istasyonLotKarari } from './disari.ts';
import { type Adim, yuvarlamaOrtami } from './hatali-yuvarlama-ortak.test.ts';

// 5728, 5735, 5753: aynı ölçü yeniden işleme, takılan malzeme, bölünmüş iş ve rastgele dizilerle.
describe('5728: yuvarlamanın öteki yolları', { timeout: 280_000 }, () => {
  const { t, ayir, eksiler, eksikler, ihtiyac, ikiYonde, kos, partisi, uygula } = yuvarlamaOrtami('stok_hatali_yuvarlama_y');
  test('yeniden işlemeye giden parça', async () => {
    const son: Adim[] = [{ ayir: 1 }, { ayir: 1 }, { karar: 'rework', kacinci: 0 }, { say: 5 }, { ayir: 1 }];
    assert.equal((await kos('1.3333', 9, 0, son)).uyari.length, 0, 'son hatalı kalan malzemeyi alır (5753)');
    assert.ok((await kos('1.3333', 9, 1, son)).uyari.length > 0, '1 gram azken uyarır');
    assert.equal((await kos('1.3333', 9, 0, son.map((a) => ('karar' in a ? { ...a, karar: 'kabul' as const } : a)))).uyari.length, 0);
    // Bilinen sınır (5728/KOD.md): yeniden işlenen parça sayılana kadar bu hesapta yarımdır, 1 gram eksik söylenmez. Bugünkü değer.
    const az: Adim[] = [{ ayir: 1 }, { ayir: 2 }, { say: 1 }, { say: 2 }, { karar: 'rework', kacinci: 1 }, { karar: 'kabul', kacinci: 0 }, { say: 1 }];
    assert.deepEqual([(await kos('1.3333', 8, 1, az)).uyari.length, (await kos('1.3333', 8, 2, az)).uyari.length > 0], [0, true]);
  });
  // Adıma takılan malzeme (13 parça, her birine 1,3846 kg; verilen 18 kg): en sonda ayrılana kalan verilir, artık ve eksik kalmaz.
  test('takılan malzemede en son hatalı', async () => {
    t.kanalSec('ret');
    const x = await t.kur({ adet: 13, stok: '13', adimlar: [{ op: 10, ham: '1', ikinci: '1.3846' }, { op: 20 }, { op: 30 }] });
    const s = await uygula(x.id, x.ikinci, [{ ayir: 1 }, { ayir: 1 }, { say: 9 }, { ayir: 1 }]);
    const duran = await t.o().sahip.sorgu<{ k: string; n: number }>('SELECT kalite_durumu AS k, count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 GROUP BY 1', [x.ikinci]);
    assert.deepEqual([s, duran], [{ uyari: [], eksi: 0 }, [{ k: 'karar_bekliyor', n: 3 }]]);
  });

  // Lotu reddedilip bölünen işte hatalı parça kırmızıdan ayrılır (5625): kalan da kırmızıda aranır, 5,333 kg kalan dört parçanın 5,334 kg'ını karşılar.
  test('reddedilip bölünen işte en son ayrılan, kırmızıda kalanı alır', async () => {
    t.kanalSec('ret');
    const x = await t.kur({ birAdet: '1.3333', adet: 9, stok: '12.000' });
    await t.basla(x.id);
    await t.sayimYaz(x.id, 8);
    await t.bitir(x.id);
    const a = (await t.o().sahip.tek<{ id: number; sira: number; surum: number; ist: number }>(
      `SELECT a.id, a.sira, e.surum, k.istasyon_id AS ist FROM uretim_emri e JOIN uretim_emirleri_is_emri a ON a.uretim_emri_id = e.id AND a.op_no = 20, stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
        WHERE e.id = $1 AND b.malzeme_id = $2 AND b.miktar > 0`, [x.id, x.ham]))!;
    await t.tx((db) => istasyonLotKarari(db, { uretimEmriId: x.id, isEmriId: a.id, istasyonId: a.ist, kisiId: t.yonetici(), adet: '9', karar: 'ret', lotNo: 'ORN-RET', redler: [] }));
    const c = await t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(x.id)}/bol`, { adimSira: a.sira, adet: 4, surum: a.surum, birlesmeOpNo: 30 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.hataliylaKolsuz(x.id, 5);
    await t.hataliylaKolsuz(c.govde.altEmirId, 4);
    assert.deepEqual(await t.o().sahip.sorgu("SELECT kalite_durumu AS k, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 ORDER BY id", [x.ham]), [{ k: 'karar_bekliyor', m: '6.667' }, { k: 'karar_bekliyor', m: '5.333' }]);
  });

  // 5735: reddedilen parça stoktan çıksa da payı bu işten ayrılmıştır.
  test('kırmızı parça stoktan çıktıktan sonra kalan sayılır', async () => {
    for (const az of [0, 1]) {
      t.kanalSec('ret');
      const x = await t.kur({ birAdet: '1.3333', adet: 9, stok: ((12_000 - az) / 1000).toFixed(3) });
      await uygula(x.id, x.ham, [{ ayir: 1 }, { ayir: 1 }, { karar: 'red', kacinci: 0 }]);
      const s = (await t.o().sahip.tek<{ konum: number; parti: number; miktar: string }>("SELECT konum_id AS konum, parti_id::int AS parti, miktar FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red' AND miktar > 0", [x.ham]))!;
      const c = await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.ham, konumId: s.konum, partiId: s.parti, kaliteDurumu: 'red', miktar: s.miktar, cikisNedeni: 'fire', aciklama: 'ORN' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await t.sayimYaz(x.id, 6);
      assert.equal(eksikler().length, az, `${String(az)} binde az`);
    }
  });

  let z = 5728;
  const zar = (n: number): number => { z = (Math.imul(z, 1664525) + 1013904223) >>> 0; return Math.floor((z / 2 ** 32) * n); };
  for (let n = 0; n < 20; n += 1) {
    const birim = (['0.0175', '1.3333', '2.1234', '12.3456'] as const)[zar(4)]!, adet = 3 + zar(10), adimlar: Adim[] = [], acik: number[] = [];
    let kalan = adet - 1, ayirma = 0;
    while (kalan > 0) {
      const m = zar(4);
      if (m === 0 && ayirma < 4) { const a = 1 + zar(Math.min(2, kalan)); adimlar.push({ ayir: a }); acik.push(ayirma); ayirma += 1; kalan -= a; }
      else if (m === 1 && acik.length > 0) adimlar.push({ karar: (['kabul', 'hurda', 'red'] as const)[zar(3)]!, kacinci: acik.splice(zar(acik.length), 1)[0]! });
      else { const a = 1 + zar(Math.min(3, kalan)); adimlar.push({ say: a }); kalan -= a; }
    }
    test(`rastgele ${String(n)}: ${birim} kg, ${String(adet)} adet`, () => ikiYonde(birim, adet, adimlar, JSON.stringify(adimlar)));
  }

  for (const az of [0, 1]) test(`terminal dışında sayım ${az === 0 ? 'yazılır' : 'durur'}`, async () => {
    t.kanalSec('ret');
    const x = await t.kur({ birAdet: '1.3333', adet: 9, stok: az === 0 ? '12' : '11.999' });
    await t.basla(x.id);
    await ayir(x.id, 1); await ayir(x.id, 1);
    if (az === 0) await t.sayimYaz(x.id, 6); else await assert.rejects(t.sayimYaz(x.id, 6), t.eksikDer('eksik'));
    assert.equal(await eksiler(x.ham), 0);
    if (az !== 0) return;
    // Sayım geri alınıp yeniden yazılınca sonuç aynıdır.
    const once = await t.stok(x.ham);
    await t.sayimYaz(x.id, -6); await t.sayimYaz(x.id, 6);
    assert.deepEqual([await t.stok(x.ham), t.uyarilar.splice(0)], [once, []]);
  });

  test('sonda yazılan hurda stoğu eksiye düşürmez', async () => {
    t.kanalSec('ret');
    const x = await t.kur({ birAdet: '1.3333', adet: 9, stok: '12' });
    t.kanalSec('terminal');
    await t.basla(x.id);
    await ayir(x.id, 1); await ayir(x.id, 1);
    await t.sayimYaz(x.id, 5);
    await t.sayimYaz(x.id, 1, 'hurda');
    assert.deepEqual([eksikler(), await eksiler(x.ham)], [[], 0]);
  });

  test('yeniden işlemede ikinci kez ayrılan parça', async () => {
    for (const az of [0, 1]) {
      t.kanalSec('ret');
      const x = await t.kur({ birAdet: '1.3333', adet: 9, stok: az === 0 ? '12' : '11.999' });
      t.kanalSec('terminal');
      await t.basla(x.id);
      const { h } = await ayir(x.id, 1); await ayir(x.id, 1);
      await t.karar(h, 'rework');
      await t.hataliylaKolsuz(h.kol, 1);
      await t.sayimYaz(x.id, 6);
      assert.equal(eksikler().length > 0, az === 1, String(az));
    }
  });

  // Takılan malzemenin kesri asıl malzemeninkinden farklıdır.
  for (const [a, b] of [['5', '0.0175'], ['1.3333', '1'], ['1.3333', '0.7077']] as const) test(`takılan malzeme: ${a} ve ${b} kg`, async () => {
    for (const az of [0, 1]) {
      t.kanalSec('ret');
      const x = await t.kur({ adet: 9, stok: (ihtiyac(9, a) / 1000).toFixed(3), adimlar: [{ op: 10, ham: a }, { op: 20, ikinci: b }, { op: 30 }] });
      const duran = Math.round(await t.toplam(x.ikinci) * 1000);
      const c = await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.ikinci, konumId: x.konum, partiId: await partisi(x.ikinci), miktar: ((duran - ihtiyac(9, b) + az) / 1000).toFixed(3), cikisNedeni: 'diger', aciklama: 'ORN', uretimEmriId: x.id });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await t.say(x.id, 9);
      const r = await uygula(x.id, x.ikinci, [{ ayir: 1 }, { ayir: 1 }, { say: 6 }]);
      assert.equal(r.uyari.length > 0, az === 1, JSON.stringify([az, r]));
    }
  });

  // Partilere aşağı yuvarlanarak bölünür: bir binde kardeşte fazla durabilir.
  for (const elle of [null, '4']) for (const karar of elle === null ? [null, 'red', 'rework', 'hurda'] as const : [null, 'rework', 'hurda'] as const) for (const once of [0, 1]) test(`bölünmüş iş, ${elle === null ? '' : 'bir kısmı elle verilmiş, '}${karar ?? 'kararsız'}, ${once === 0 ? 'ilk' : 'son'} parti`, async () => {
    for (const az of [0, 2]) {
      t.kanalSec('ret');
      const x = await t.kur({ birAdet: '1.3333', adet: 9, stok: az === 0 ? '12' : '11.998' });
      if (elle !== null) await t.verildi(x, elle);
      const [p, q] = await t.dagit(x.id, [5, 4]) as [number, number];
      const adimlar: Adim[] = [{ ayir: 1 }, { ayir: 1 }, ...(karar === null ? [] : [{ karar, kacinci: 0 }]), { say: 2 }], uyari: string[] = [];
      let eksi = 0;
      for (const e of once === 0 ? [p, q] : [q, p]) { const r = await uygula(e, x.ham, e === p ? adimlar : [{ say: 3 }]); uyari.push(...r.uyari); eksi = Math.min(eksi, r.eksi); }
      if (az === 0) assert.deepEqual([uyari, eksi], [[], 0]); else assert.ok(uyari.length > 0, 'azken uyarmalı');
    }
  });

  test('hepsi hatalı ayrılır: malzeme ayrılan paylarda durur', async () => {
    t.kanalSec('ret');
    const x = await t.kur({ birAdet: '1.3333', adet: 3, stok: '4' });
    const r = await uygula(x.id, x.ham, [{ ayir: 1 }, { ayir: 1 }]);
    assert.deepEqual([r, await t.toplam(x.ham), await eksiler(x.ham)], [{ uyari: [], eksi: 0 }, 4, 0]);
  });
});
