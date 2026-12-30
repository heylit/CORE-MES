// 5383: adımın lotla izlenen parçası kararını beklerken uygunsuzluğa girerse: ölçümle ayrılan parça, aynı lottaki iki iş, emrin iki lotu, yoldaki teslim,
// kesirli birim. Tek adımlı emrin durumları kalite-merkezi/uygunsuzluk-onceki-hal.test.ts'te. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { lotuBagla } from './karar-eksisi-ortak.test.ts';
import { ilkParcaKararIzleri } from './karar-izi.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

describe('kararını bekleyen adım parçası uygunsuzluktayken ve kapandıktan sonra (5383; gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = uygunsuzlukKarariOrtami('uygunsuzluk_karari');
  const { ac, adimaBasla, adimaSay, alindi, ayrinti, basla, baslayan, bekler, bitir, denge, dogru, dus, emirAc, gonder, ham, ilkParca, isEmriNo, istek, kalite, kapat, kisi, kolAyir, lotun, makineEkle, malKabul, o, olc, olur, op10, ret, say, sayim, sorulan, statu, tamir, tx, yeniFreze, yer } = t;

  // D13: ölçümle ayrılıp uygunsuzluğa giren parçaya "hatalı" kararı verilebilmeli; parça yerindedir, "ilerlemiş" değildir.
  const HATALI = { karar: 'hatali', adet: 3, hurdaNedeniKodu: 'ORN-HN' } as const;
  for (const bitmis of [false, true]) describe(`ölçümle ayrılan 8 parça uygunsuzlukta, adım ${bitmis ? 'bitmiş' : 'sürüyor'}`, () => {
    const ek = bitmis ? 'b' : 's';
    const ayrilan = async (kimlik: string) => {
      await yeniFreze();
      const e = await baslayan();
      await say(e.id, 8);
      const a = await dogru(await olc(e, false));
      if (bitmis) await bitir(e.id);
      await ac(kimlik, e.parti);
      assert.deepEqual([await kalite(), await sayim(e)], [[0, 0, 8], [0, 0, 8, 0, 0]]);
      return { e, a };
    };
    test('T28 açıkken "hatalı" yazılmaz, neden söylenir; kapanınca parça yeniden bekler ve "hatalı" yazılır', async () => {
      const k = `orn-t28a${ek}`, { e, a } = await ayrilan(k);
      const once = await denge();
      await ret(t.karar(a.id, HATALI), 409, new RegExp(`^Parça uygunsuzlukta \\(${k}\\); önce uygunsuzluk kapatılmalı\\.$`));
      assert.deepEqual([await kalite(), await sayim(e), (await ayrinti(a.id)).acik, await denge()], [[0, 0, 8], [0, 0, 8, 0, 0], 8, once]);
      assert.deepEqual((await sorulan(k)).map((p) => [p.redMiktar, p.onerilen, p.notlar]), [['40', undefined, ['8 adet ölçüm kararını bekliyordu, yeniden bekler.']]]);
      assert.match(await tamir(k), /8 adet ölçüm kararını yeniden bekliyor\./);
      assert.deepEqual([await kalite(), (await ayrinti(a.id)).acik], [[0, 8, 0], 8]);
      assert.equal((await olur(t.karar(a.id, HATALI))).acik, 5);
      assert.equal((await olur(t.karar(a.id, { karar: 'saglam', adet: 5 }))).acik, 0);
      const [saglam, bekleyen, , red] = await sayim(e);
      assert.deepEqual([saglam, bekleyen, red], [5, 0, bitmis ? 3 : 0]);
      await denge();
    });
    test('T28 açıkken "sağlam": parça kapanışa kadar kırmızı kalır, kapanınca serbest olur', async () => {
      const k = `orn-t28b${ek}`, { e, a } = await ayrilan(k);
      assert.equal((await olur(t.karar(a.id, { karar: 'saglam', adet: 8 }))).acik, 0);
      assert.deepEqual([await kalite(), await sayim(e)], [[0, 0, 8], [8, 0, 0, 0, 0]]);
      assert.equal(await tamir(k), '');
      assert.deepEqual(await kalite(), [8, 0, 0]);
      await denge();
    });
    test('T28 ayrılan 8 parçanın 3 tanesi uygunsuzluktan önce sayımda eksik çıkmış, "sağlam" 3: uygunsuzluktaki 5 parça kararını beklemeyi sürdürür', async () => {
      await yeniFreze();
      const e = await baslayan(), k = `orn-t28d${ek}`;
      await say(e.id, 8);
      const a = await dogru(await olc(e, false));
      if (bitmis) await bitir(e.id);
      const satir = (statuId: number | null, kaliteDurumu: string, beklenenMiktar: string, sayilanMiktar: string) => ({ malzemeId: yer.hm, partiId: e.parti, statuId, kaliteDurumu, beklenenMiktar, sayilanMiktar });
      await olur(istek('yonetici', 'POST', '/stok/sayim', { konumId: e.ist.konum, satirlar: [satir(null, 'serbest', '32', '32'), satir(statu.get(10)!, 'karar_bekliyor', '8', '5')] }));
      const fark = (await o().vt.tek<{ id: number }>("SELECT id::int AS id FROM stok_sayim_farki WHERE malzeme_id = $1 AND durum = 'bekliyor'", [yer.hm]))!.id;
      await olur(istek('yonetici', 'POST', `/stok/sayim-farklari/${fark}/onayla`, { surum: 1 }));
      await ac(k, e.parti);
      assert.deepEqual(await kalite(), [0, 0, 5]);
      assert.equal((await olur(t.karar(a.id, { karar: 'saglam', adet: 3 }))).acik, 5);
      assert.match(await tamir(k), /5 adet ölçüm kararını yeniden bekliyor\./);
      assert.deepEqual(await kalite(), [0, 5, 0]);
      assert.equal((await olur(t.karar(a.id, { ...HATALI, adet: 5 }))).acik, 0);
      await denge();
    });
    test('T28 kapanışta bırakılmayan parçaya "hatalı" yazılmaz, yol gösterilir', async () => {
      const k = `orn-t28c${ek}`, { a } = await ayrilan(k);
      assert.match(await tamir(k, 0), /40 adet bırakılmadı, kırmızı kaldı\./);
      await ret(t.karar(a.id, HATALI), 409, new RegExp(`^Parça kapanmış uygunsuzlukta \\(${k}\\) kırmızı kaldı; önce yeni uygunsuzlukla bırakılmalı\\.$`));
      await ac(`${k}2`, (await o().vt.tek<{ p: number }>('SELECT parti_id AS p FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar > 0', [yer.hm, statu.get(10)]))!.p);
      await tamir(`${k}2`);
      assert.equal((await olur(t.karar(a.id, HATALI))).acik, 5);
    });
  });

  test('T9 aynı lotta iki iş bekliyor, birine ret: yalnız onun parçası kırmızı kalır, ötekininki yeniden bekler ve kararını alır', async () => {
    await yeniFreze();
    const e = await baslayan();
    const f = await baslayan({ parti: e.parti, ist: { ...e.ist, makine: await makineEkle(e.ist.id) } });
    await bekler(e, 3);
    await bekler(f, 2);
    await ac('orn-t9a', e.parti);
    assert.deepEqual(await lotun(e.parti), [0, 0, 5]);
    assert.equal((await ilkParca(e, 'ret')).adet, 3);
    assert.deepEqual((await sorulan('orn-t9a')).map((p) => [p.redMiktar, p.notlar]), [['37', ['3 adet ilk parçada reddedildi, kırmızı kalır.', '2 adet ilk parça kararını bekliyordu, yeniden bekler.']]]);
    await tamir('orn-t9a');
    assert.deepEqual([await lotun(e.parti), await sayim(e), await sayim(f)], [[0, 2, 3], [0, 0, 0, 3, 0], [0, 2, 0, 0, 0]]);
    assert.equal((await ilkParca(f, 'onay')).adet, 2);
    assert.deepEqual(await lotun(e.parti), [2, 0, 3]);
    await denge();
  });

  test('T9 aynı lotta iki iş, bekleyen 5 parçanın 3\'ü uygunsuzlukta: kapanınca iki iş de kendi bekleyenini bulur', async () => {
    await yeniFreze();
    const e = await emirAc(35, { parti: 0 }), lot = await malKabul(e, '5');
    const f = await emirAc(35, { parti: lot, ist: { ...e.ist, makine: await makineEkle(e.ist.id) } });
    for (const [x, adet] of [[e, 3], [f, 2]] as const) { await basla(x.id); await bekler(x, adet); }
    await ac('orn-t9b', lot, 3);
    assert.deepEqual(await lotun(lot), [0, 2, 3]);
    await tamir('orn-t9b');
    assert.deepEqual(await lotun(lot), [0, 5, 0]);
    assert.equal((await ilkParca(f, 'ret')).adet, 2);
    assert.deepEqual(await lotun(lot), [0, 3, 2]);
    assert.equal((await ilkParca(e, 'onay')).adet, 3);
    assert.deepEqual(await lotun(lot), [3, 0, 2]);
    await denge();
  });

  test('T37 aynı lotta iki iş ve iki uygunsuzluk: ret, öteki işin adıyla açılmış uygunsuzluğun parçasına işlenmez', async () => {
    await yeniFreze();
    const e = await emirAc(35, { parti: 0 }), lot = await malKabul(e, '5');
    const f = await emirAc(35, { parti: lot, ist: { ...e.ist, makine: await makineEkle(e.ist.id) } });
    for (const [x, adet] of [[e, 3], [f, 2]] as const) { await basla(x.id); await bekler(x, adet); }
    await lotuBagla(o().sahip, lot, e.id);
    await ac('orn-t37a', lot, 3, e);
    await ac('orn-t37b', lot, 2);
    assert.deepEqual(await lotun(lot), [0, 0, 5]);
    assert.equal((await ilkParca(f, 'ret')).adet, 2);
    await kapat('orn-t37a', 'Hurda');
    assert.deepEqual(await sorulan('orn-t37b'), [], 'reddedilen 2 parça da hurda kararı verilen 3 parça da bırakılamaz');
    assert.match(await tamir('orn-t37b'), /2 adet ilk parçada reddedildi, kırmızı kaldı\./);
    assert.deepEqual(await lotun(lot), [0, 0, 5]);
    await denge();
  });

  test('T9 emrin iki lotunda iki uygunsuzluk: birincinin parçası onaylandı, ikincininki bekliyor; kapanınca biri serbest olur, öteki bekler', async () => {
    await yeniFreze();
    const e = await emirAc(35, { parti: 0 });
    const [birinci, ikinci] = [await malKabul(e, '3'), await malKabul(e, '10')];
    await basla(e.id);
    await bekler(e, 3);
    assert.deepEqual(await lotun(birinci), [0, 3, 0]);
    await ac('orn-t9c', birinci);
    assert.match((await ilkParca(e, 'onay')).uyari ?? '', /3 adet .*uygunsuzluk/);
    await bekler(e, 2);
    await ac('orn-t9d', ikinci);
    assert.deepEqual([await lotun(birinci), await lotun(ikinci)], [[0, 0, 3], [0, 0, 2]]);
    assert.equal(await tamir('orn-t9c'), '');
    assert.match(await tamir('orn-t9d'), /2 adet ilk parça kararını yeniden bekliyor\./);
    assert.deepEqual([await lotun(birinci), await lotun(ikinci)], [[3, 0, 0], [0, 2, 0]]);
    assert.equal((await ilkParca(e, 'ret')).adet, 2);
    assert.deepEqual([await lotun(birinci), await lotun(ikinci)], [[3, 0, 0], [0, 0, 2]]);
    await denge();
  });

  for (const once of ['karar', 'kapanis'] as const) {
    test(`T11 bekleyen 5 parçanın 2'si yolda: uygunsuzluk yerindeki 3'ü alır; ${once === 'karar' ? 'ret açıkken gelir' : 'ret kapanıştan sonra gelir'}, 5'i de reddedilir`, async () => {
      await yeniFreze();
      const e = await baslayan(), k = `orn-t11-${once}`;
      await bekler(e, 5);
      await gonder(e, 2, { kaliteDurumu: 'karar_bekliyor' });
      await ac(k, e.parti);
      assert.deepEqual(await lotun(e.parti), [0, 2, 3]);
      if (once === 'kapanis') { await tamir(k); assert.deepEqual(await lotun(e.parti), [0, 5, 0]); }
      assert.equal((await ilkParca(e, 'ret')).adet, 5);
      assert.deepEqual([await lotun(e.parti), await sayim(e)], [[0, 0, 5], [0, 0, 0, 5, 0]]);
      if (once === 'karar') { assert.deepEqual((await sorulan(k)).map((p) => p.redMiktar), ['35']); await tamir(k); assert.deepEqual(await lotun(e.parti), [0, 0, 5]); }
      await denge();
    });
  }

  // Parça sayıyla, stok malzemenin biriminde tutulur; karar iki sayımın toplamınadır.
  for (const [birim, stokta] of [['0.5', 1.5], ['0.3333', 1]] as const) {
    test(`T12 parça başına ${birim} birim: uygunsuzluk, kapanış ve karar stokta artık bırakmaz, ileti parça sayısını söyler`, async () => {
      await yeniFreze();
      const e = await baslayan({ birim }), k = `orn-t12-${birim.replace('.', '')}`;
      await bekler(e, 2);
      await bekler(e, 1);
      const bekleyen = (await lotun(e.parti))[1]!;
      assert.ok(Math.abs(bekleyen - stokta) <= 0.001, `stokta ${String(bekleyen)}`);
      await ac(k, e.parti);
      assert.deepEqual(await lotun(e.parti), [0, 0, bekleyen]);
      await tamir(k);
      assert.deepEqual(await lotun(e.parti), [0, bekleyen, 0]);
      await ac(`${k}2`, e.parti);
      assert.match((await ilkParca(e, 'onay')).uyari ?? '', /^3 adet uygunsuzlukta/);
      assert.deepEqual([await lotun(e.parti), await sayim(e)], [[0, 0, bekleyen], [3, 0, 0, 0, 0]]);
      assert.equal(await tamir(`${k}2`), '');
      assert.deepEqual(await lotun(e.parti), [bekleyen, 0, 0]);
      await denge();
    });
  }

  test('T11 yerinden alınıp frezeye geçen parça: kapanışta adımın bekleyeni yalnız yerindeki kadar döner', async () => {
    await yeniFreze();
    const e = await baslayan();
    await say(e.id, 4);
    await bekler(e, 3);
    await alindi(await gonder(e, 4), 4);
    await ac('orn-t11-gecen', e.parti);
    assert.deepEqual(await lotun(e.parti), [0, 0, 7]);
    await tamir('orn-t11-gecen');
    assert.deepEqual(await lotun(e.parti), [4, 3, 0]);
    assert.equal((await ilkParca(e, 'ret')).adet, 3);
    assert.deepEqual(await lotun(e.parti), [4, 0, 3]);
    await denge();
  });

  // Sayı azaltılınca parça istasyonda işlenmemiş malzemeye döner; uygunsuzluktayken bu hareket kırmızıdan kırmızıyadır.
  for (const once of ['karar', 'açılış'] as const) test(`T33 sağlam 5, bekleyen 3, ${once} önce, "ret" ve sayı 3 azaltıldı: kapanışta 3 reddedilen adımda kırmızı kalır, azalan 3 serbest malzemedir`, async () => {
    await yeniFreze();
    const e = await baslayan(), k = `orn-t33-${once === 'karar' ? 'k' : 'a'}`;
    await say(e.id, 5);
    await bekler(e, 3);
    if (once === 'karar') await ilkParca(e, 'ret');
    await ac(k, e.parti);
    if (once === 'açılış') await ilkParca(e, 'ret');
    await dus(e.id, 3);
    assert.deepEqual([await sayim(e), await lotun(e.parti), await ham(e.parti)], [[2, 0, 0, 3, 0], [0, 0, 5], [0, 0, 35]]);
    assert.deepEqual((await sorulan(k)).map((p) => [p.redMiktar, p.notlar]), [['37', ['3 adet ilk parçada reddedildi, kırmızı kalır.']]]);
    await tamir(k);
    assert.deepEqual([await lotun(e.parti), await ham(e.parti)], [[2, 0, 3], [35, 0, 0]]);
    await denge();
  });

  test('T33 uygunsuzluk açıkken sağlam ve bekleyen sayı azaltıldı: kapanışta adımda sayılanlar kendi hâline, azalan işlenmemiş malzemeye serbest döner', async () => {
    await yeniFreze();
    const e = await baslayan();
    await say(e.id, 5);
    await bekler(e, 3);
    await ac('orn-t33-b', e.parti);
    await dus(e.id, 2);
    await bekler(e, -1);
    assert.deepEqual([await sayim(e), await lotun(e.parti), await ham(e.parti)], [[3, 2, 0, 0, 0], [0, 0, 5], [0, 0, 35]]);
    await tamir('orn-t33-b');
    assert.deepEqual([await lotun(e.parti), await ham(e.parti)], [[3, 2, 0], [35, 0, 0]]);
    assert.equal((await ilkParca(e, 'ret')).adet, 2);
    assert.deepEqual(await lotun(e.parti), [3, 0, 2]);
    await denge();
  });

  test('T33 OP 20 parçayı önceki istasyondan alıp saymışken sayı azaltıldı: reddedilen 3 adımda kırmızı kalır, azalan önceki adımın sağlam parçasıdır', async () => {
    await yeniFreze();
    const e = await emirAc(35, { oncekiIstasyondan: true });
    for (const adet of [8, 5]) { await basla(e.id); await say(e.id, adet); if (adet === 8) await bitir(e.id); }
    await bekler(e, 3);
    await ac('orn-t33-o', e.parti);
    assert.equal((await ilkParca(e, 'ret', await isEmriNo(e.id, 20))).adet, 3);
    await dus(e.id, 3);
    assert.deepEqual([await sayim(e, 20), await lotun(e.parti), await lotun(e.parti, 20)], [[2, 0, 0, 3, 0], [0, 0, 3], [0, 0, 5]]);
    await tamir('orn-t33-o');
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20), await ham(e.parti)], [[3, 0, 0], [2, 0, 3], [32, 0, 0]]);
    await denge();
  });

  test('T33 OP 20\'nin bekleyen sayısı uygunsuzluk açıkken azaltıldı: azalan, önceki adımın sağlam parçasıdır; serbest döner, OP 20\'nin kararını beklemez', async () => {
    await yeniFreze();
    const e = await emirAc(35, { oncekiIstasyondan: true });
    for (const adet of [8, 5]) { await basla(e.id); await say(e.id, adet); if (adet === 8) await bitir(e.id); }
    await bekler(e, 3);
    await ac('orn-t33-p', e.parti);
    await bekler(e, -1);
    assert.match(await tamir('orn-t33-p'), /2 adet ilk parça kararını yeniden bekliyor\./);
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20), await sayim(e, 20)], [[1, 0, 0], [5, 2, 0], [5, 2, 0, 0, 0]]);
    await denge();
  });

  test('T33 eski kararın izi: uygunsuzluk sürerken verilen onay parçayı geri verirken elle düzeltme yapmış sayılmaz, satır listede kalır', async () => {
    await yeniFreze();
    const b = await emirAc(35, { parti: 0 }), lot = await malKabul(b, '7');
    const c = await emirAc(35, { parti: lot, ist: { ...b.ist, makine: await makineEkle(b.ist.id) } }), a = await baslayan();
    for (const [x, adet] of [[b, 4], [c, 3]] as const) { await basla(x.id); await bekler(x, adet); }
    await bekler(a, 8);
    // Eski kod A'nın onayının yarısını B'nin parçasına yazmıştı.
    const y = await kisi('yonetici');
    for (const [e, partiId] of [[b, lot], [a, a.parti]] as const) {
      await tx((db) => kaliteDegistir(db, y.id, {
        malzemeId: yer.hm, konumId: e.ist.konum, partiId, statuId: statu.get(10)!, kaynak: 'karar_bekliyor', hedef: 'serbest', miktar: 4000n, uretimEmriId: a.id, aciklama: 'Kalite kararı: onay · emir ORN',
      }));
    }
    const izler = async () => (await tx((db) => ilkParcaKararIzleri(db))).filter((i) => i.malzemeId === yer.hm).map((i) => [i.tur, i.emirId, i.karar, i.konumId, Number(i.miktar)]);
    const iz = [['karisan', a.id, 'onay', b.ist.konum, 4]];
    assert.deepEqual(await izler(), iz);
    await ac('orn-t33-iz', lot, 3, undefined, (s) => [{ anahtar: s.satirlar.find((x) => x.hal === 'karar_bekliyor')!.anahtar, miktar: '3' }]);
    assert.deepEqual(await lotun(lot), [4, 0, 3]);
    assert.match((await ilkParca(c, 'onay')).uyari ?? '', /^3 adet uygunsuzlukta; onaylandı/);
    assert.deepEqual(await izler(), iz);
  });

  // Uygunsuzluk lotun işlenmemiş malzemesini de kırmızı yapar; üretim uyarıyla sürer ve sayılan parça da kırmızı girer.
  for (const karar of ['ret', 'onay'] as const) for (const once of ['karar', 'kapanış'] as const) {
    test(`T38 uygunsuzluktaki malzemeden sayılan 3 bekleyen, "${karar}" ${once === 'karar' ? 'açıkken' : 'kapanıştan sonra'}: parça uygunsuzluktan önce sayılmış gibi kararını bulur`, async () => {
      await yeniFreze();
      const e = await baslayan(), k = `orn-t38-${karar}-${once === 'karar' ? 'a' : 'k'}`, son = karar === 'ret' ? [0, 0, 3] : [3, 0, 0];
      await ac(k, e.parti);
      await bekler(e, 3);
      assert.deepEqual([await lotun(e.parti), await ham(e.parti)], [[0, 0, 3], [0, 0, 37]]);
      if (once === 'karar') {
        assert.match((await ilkParca(e, karar)).uyari ?? '', karar === 'ret' ? /^3 adet uygunsuzlukta; reddedildi/ : /^3 adet uygunsuzlukta; onaylandı/);
        await tamir(k);
      } else {
        assert.match(await tamir(k), /3 adet ilk parça kararını yeniden bekliyor\./);
        assert.deepEqual(await lotun(e.parti), [0, 3, 0]);
        assert.equal((await ilkParca(e, karar)).adet, 3);
      }
      assert.deepEqual([await lotun(e.parti), await ham(e.parti), await sayim(e)], [son, [37, 0, 0], karar === 'ret' ? [0, 0, 0, 3, 0] : [3, 0, 0, 0, 0]]);
      await denge();
    });
  }

  // OP 20'nin parçası önceki istasyondan alınmıştı; sayısı azaltılınca parça OP 20'nin yerinde kalır ve oradan yeniden sayılır.
  for (const karar of ['ret', 'onay'] as const) for (const once of ['karar', 'kapanış'] as const) {
    test(`T38 OP 20'de azaltılan 3 parça uygunsuzluktayken bekleyen olarak yeniden sayıldı, "${karar}" ${once === 'karar' ? 'açıkken' : 'kapanıştan sonra'}: kararını bulur`, async () => {
      await yeniFreze();
      const e = await emirAc(35, { oncekiIstasyondan: true }), k = `orn-t38-y-${karar}-${once === 'karar' ? 'a' : 'k'}`;
      for (const adet of [8, 5]) { await basla(e.id); await say(e.id, adet); if (adet === 8) await bitir(e.id); }
      await dus(e.id, 3);
      await ac(k, e.parti);
      await bekler(e, 3);
      const karari = async () => (await ilkParca(e, karar, await isEmriNo(e.id, 20))).adet;
      if (once === 'karar') assert.equal(await karari(), 3);
      assert.match(await tamir(k), once === 'kapanış' ? /3 adet ilk parça kararını yeniden bekliyor\./ : karar === 'ret' ? /3 adet ilk parçada reddedildi, kırmızı kaldı\./ : /^$/);
      if (once === 'kapanış') { assert.deepEqual(await lotun(e.parti, 20), [2, 3, 0]); assert.equal(await karari(), 3); }
      assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20), await ham(e.parti)], [[3, 0, 0], karar === 'ret' ? [2, 0, 3] : [5, 0, 0], [32, 0, 0]]);
      await denge();
    });
  }

  // OP 10 sürerken OP 20 başlamış: OP 10'un bekleyen 4 parçası teslim edilmiş, 3'ü OP 20'de sayılmış. Kararı OP 10'un sayımındadır.
  const ACILIS = { sayilmadan: 'OP 20 saymadan', sayilinca: 'OP 20 saydıktan sonra', karardan: 'karardan sonra' } as const;
  for (const karar of ['ret', 'onay', null] as const) for (const acilis of ['sayilmadan', 'sayilinca', 'karardan'] as const) {
    if (karar === null && acilis === 'karardan') continue;
    test(`T40 bekleyen parça sonraki adıma geçmiş, uygunsuzluk ${ACILIS[acilis]} açılmış, ${karar === null ? 'karar yok: yeniden bekler' : karar === 'ret' ? 'OP 10 reddedildi: kırmızı kalır' : 'OP 10 onaylandı: serbest olur'}`, async () => {
      await yeniFreze();
      const e = await baslayan(), k = `orn-t40-${karar ?? 'yok'}-${acilis}`, is10 = await isEmriNo(e.id, 10);
      await bekler(e, 4);
      await alindi(await gonder(e, 4, { kaliteDurumu: 'karar_bekliyor' }), 4);
      await adimaBasla(e, 20);
      if (acilis === 'sayilmadan') await ac(k, e.parti);
      await adimaSay(e, 20, 3);
      if (acilis === 'sayilinca') await ac(k, e.parti);
      if (karar !== null) assert.equal((await ilkParca(e, karar, is10)).adet, 4);
      if (acilis === 'karardan') await ac(k, e.parti);
      const [soru] = await sorulan(k), uyari = await tamir(k);
      if (karar === 'ret') {
        assert.equal(soru!.redMiktar, '36', 'sorulan yalnız işlenmemiş malzemedir');
        assert.match(soru!.notlar!.join(' '), /4 adet ilk parçada reddedildi, kırmızı kalır\./);
        assert.match(uyari, /4 adet ilk parçada reddedildi, kırmızı kaldı\./);
      } else assert.match(uyari, karar === null ? /4 adet ilk parça kararını yeniden bekliyor\./ : /^$/);
      const son = karar === 'ret' ? [[0, 0, 1], [0, 0, 3]] : karar === 'onay' ? [[1, 0, 0], [3, 0, 0]] : [[0, 1, 0], [0, 3, 0]];
      assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20), await ham(e.parti)], [...son, [36, 0, 0]]);
      await denge();
    });
  }

  // Aynı alış lotundan iki işin parçası OP 20'nin önünde birlikte uygunsuzluğa girer, sayım kırmızıdan yazılır: karar ötekinin parçasını çekmemelidir.
  for (const [ilkSayan, saglamA, sayilanA, kA, kB] of [['A', 0, 3, 'ret', null], ['B', 0, 3, 'ret', 'onay'], ['B', 0, 3, 'onay', 'ret'], ['A', 0, 3, null, 'ret'], ['yalnız A', 3, 5, 'ret', 'onay']] as const) {
    const soz = (k: 'ret' | 'onay' | null): string => (k === null ? 'kararsız' : k === 'ret' ? 'reddedildi' : 'onaylandı');
    test(`T40 aynı alış lotundan iki iş, bekleyenleri OP 20'nin önünde uygunsuzlukta; ${ilkSayan} ${ilkSayan === 'yalnız A' ? '' : 'önce '}saydı, A ${soz(kA)}, B ${soz(kB)}: parça kendi işinin kararını alır`, async () => {
      await yeniFreze();
      const a = await baslayan(), b = await baslayan({ ist: { ...a.ist, makine: await makineEkle(a.ist.id) }, parti: a.parti }), k = `orn-t40-iki-${saglamA}-${kA ?? 'yok'}-${kB ?? 'yok'}`;
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 20', [b.id, await makineEkle(yer.freze.id)]);
      if (saglamA > 0) { await say(a.id, saglamA); await alindi(await gonder(a, saglamA), saglamA); }
      await bekler(a, 4);
      await bekler(b, 5);
      await alindi(await gonder(a, 4, { kaliteDurumu: 'karar_bekliyor' }), 4);
      await alindi(await gonder(b, 5, { kaliteDurumu: 'karar_bekliyor' }), 5);
      await ac(k, a.parti);
      const sayilanB = ilkSayan === 'yalnız A' ? 0 : 4, sayimlar = [[a, sayilanA], [b, sayilanB]] as const;
      for (const [e, adet] of ilkSayan === 'B' ? sayimlar.toReversed() : sayimlar) if (adet > 0) { await adimaBasla(e, 20); await adimaSay(e, 20, adet); }
      for (const [e, karar] of [[a, kA], [b, kB]] as const) if (karar !== null) await ilkParca(e, karar, await isEmriNo(e.id, 10));
      await tamir(k);
      const pay = (karar: 'ret' | 'onay' | null, adet: number): number[] => (karar === 'onay' ? [adet, 0, 0] : karar === 'ret' ? [0, 0, adet] : [0, adet, 0]);
      const topla = (...p: number[][]): number[] => p.reduce((x, y) => x.map((m, i) => m + y[i]!));
      const gecenA = sayilanA - saglamA;
      assert.deepEqual([await lotun(a.parti), await lotun(a.parti, 20)], [topla(pay(kA, 4 - gecenA), pay(kB, 5 - sayilanB)), topla([saglamA, 0, 0], pay(kA, gecenA), pay(kB, sayilanB))]);
      await denge();
    });
  }

  test('T40 OP 20\'de 2 sağlam, 2 bekleyen sayılmış; uygunsuzluk açıkken 3\'ü azaltıldı, OP 10 reddedildi: bekleyen 4\'ü de kırmızı kalır, sağlam 2 serbesttir', async () => {
    await yeniFreze();
    const e = await baslayan();
    await say(e.id, 2);
    await alindi(await gonder(e, 2), 2);
    await bekler(e, 4);
    await alindi(await gonder(e, 2, { kaliteDurumu: 'karar_bekliyor' }), 2);
    await adimaBasla(e, 20);
    await adimaSay(e, 20, 4);
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20)], [[0, 2, 0], [2, 2, 0]]);
    await ac('orn-t40-azalt', e.parti);
    await adimaSay(e, 20, -3);
    assert.equal((await ilkParca(e, 'ret', await isEmriNo(e.id, 10))).adet, 4);
    await tamir('orn-t40-azalt');
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20), await ham(e.parti)], [[2, 0, 3], [0, 0, 1], [34, 0, 0]]);
    await denge();
  });

  test('T40 retten sonra uygunsuzluk açılıp OP 20\'nin sayısı azaltıldı: OP 10\'a dönen parça reddini bulur', async () => {
    await yeniFreze();
    const e = await baslayan();
    await bekler(e, 4);
    await alindi(await gonder(e, 4, { kaliteDurumu: 'karar_bekliyor' }), 4);
    await adimaBasla(e, 20);
    await adimaSay(e, 20, 2);
    assert.equal((await ilkParca(e, 'ret', await isEmriNo(e.id, 10))).adet, 4);
    await ac('orn-t40-don', e.parti);
    await adimaSay(e, 20, -1);
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20)], [[0, 0, 3], [0, 0, 1]]);
    assert.match(await tamir('orn-t40-don'), /4 adet ilk parçada reddedildi, kırmızı kaldı\./);
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20), await ham(e.parti)], [[0, 0, 3], [0, 0, 1], [36, 0, 0]]);
    await denge();
  });

  test('T40 üç adım aynı anda: OP 30 saymışken OP 20 reddedildi; OP 30\'daki parça da kırmızı kalır, sayısı azaltılıp OP 10\'a dönmüş parça OP 20\'nin reddini almaz', async () => {
    await yeniFreze();
    const e = await emirAc(35, { adimlar: 4, op30: { ...yer.freze, makine: await makineEkle(yer.freze.id) } });
    await basla(e.id);
    await bekler(e, 5);
    await alindi(await gonder(e, 5, { kaliteDurumu: 'karar_bekliyor' }), 5);
    await adimaBasla(e, 20);
    await adimaSay(e, 20, 4, true);
    await adimaSay(e, 20, 1);
    await adimaBasla(e, 30);
    await adimaSay(e, 30, 2);
    await ac('orn-t40-uc', e.parti);
    assert.equal((await ilkParca(e, 'onay', await isEmriNo(e.id, 10))).adet, 5);
    await adimaSay(e, 20, -1);
    assert.equal((await ilkParca(e, 'ret', await isEmriNo(e.id, 20))).adet, 4);
    assert.match(await tamir('orn-t40-uc'), /: 4 adet ilk parçada reddedildi, kırmızı kaldı\.$/);
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20), await lotun(e.parti, 30), await ham(e.parti)], [[1, 0, 0], [0, 0, 2], [0, 0, 2], [35, 0, 0]]);
    await denge();
  });

  test('T40 OP 10 reddedildi, bekleyen parçası OP 20\'den geçip OP 30\'da da sayılmıştı: üç adımda duranı da kırmızı kalır', async () => {
    await yeniFreze();
    const e = await emirAc(35, { adimlar: 4, op30: { ...yer.freze, makine: await makineEkle(yer.freze.id) } });
    await basla(e.id);
    await bekler(e, 5);
    await alindi(await gonder(e, 4, { kaliteDurumu: 'karar_bekliyor' }), 4);
    await adimaBasla(e, 20);
    await adimaSay(e, 20, 4);
    await adimaBasla(e, 30);
    await adimaSay(e, 30, 2);
    await ac('orn-t40-iki', e.parti);
    assert.equal((await ilkParca(e, 'ret', await isEmriNo(e.id, 10))).adet, 5);
    assert.match(await tamir('orn-t40-iki'), /5 adet ilk parçada reddedildi, kırmızı kaldı\./);
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20), await lotun(e.parti, 30), await ham(e.parti)], [[0, 0, 1], [0, 0, 2], [0, 0, 2], [35, 0, 0]]);
    await denge();
  });

  test('T40 önceki ret OP 10\'da işlenmişti: sonra bekleyip OP 20\'de sayılan ve onaylanan parça o ret için kırmızı kalmaz', async () => {
    await yeniFreze();
    const e = await baslayan(), is10 = await isEmriNo(e.id, 10);
    await bekler(e, 3);
    assert.equal((await ilkParca(e, 'ret', is10)).adet, 3);
    await bekler(e, 4);
    await alindi(await gonder(e, 4, { kaliteDurumu: 'karar_bekliyor' }), 4);
    await adimaBasla(e, 20);
    await adimaSay(e, 20, 4);
    await ac('orn-t40-islenmis', e.parti);
    assert.equal((await ilkParca(e, 'onay', is10)).adet, 4);
    await tamir('orn-t40-islenmis');
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20), await ham(e.parti)], [[0, 0, 3], [4, 0, 0], [33, 0, 0]]);
    await denge();
  });

  test('T40 OP 10\'un kararı verilmeden emir iki onayla kapandı: sonraki adıma geçmiş parça da kararı verilemeyenler arasında söylenir', async () => {
    await yeniFreze();
    const e = await baslayan();
    await bekler(e, 4);
    await alindi(await gonder(e, 4, { kaliteDurumu: 'karar_bekliyor' }), 4);
    await adimaBasla(e, 20);
    await adimaSay(e, 20, 3);
    await ac('orn-t40-kapali', e.parti);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now())", [e.id]);
    assert.match(await tamir('orn-t40-kapali'), /4 adet kararını bekliyordu; iş emri kapandığı için karar verilemez, serbest bırakıldı\./);
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20)], [[1, 0, 0], [3, 0, 0]]);
    await denge();
  });

  // Karar beklerken bitirme engeli ayarla kapatılınca iki adımın parçası aynı lotta, aynı anda karar bekler.
  for (const [ilk, op10] of [['ret', [2, 0, 4]], ['onay', [6, 0, 0]]] as const) {
    test(`T9 aynı lotta iki adım: uygunsuzluk sürerken OP 10'a "${ilk}" verildi; OP 20'nin parçası kapanışta kendi kararını bekler`, async () => {
      await o().sahip.sorgu(
        `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.terminal-ilk-parca-bitirme', to_jsonb('gec'::text), $1)
         ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [(await kisi('yonetici')).id]);
      await yeniFreze();
      const e = await baslayan();
      await say(e.id, 5);
      await bekler(e, 4);
      await alindi(await gonder(e, 5), 5);
      await bitir(e.id);
      await basla(e.id);
      await bekler(e, 3);
      const adimlar = async () => [await lotun(e.parti), await lotun(e.parti, 20)];
      assert.deepEqual(await adimlar(), [[2, 4, 0], [0, 3, 0]]);
      const k = `orn-t9-adim-${ilk}`;
      await ac(k, e.parti);
      assert.equal((await ilkParca(e, ilk, await isEmriNo(e.id, 10))).adet, 4);
      assert.deepEqual(await adimlar(), [[0, 0, 6], [0, 0, 3]]);
      const bekleyen = '3 adet ilk parça kararını';
      assert.deepEqual((await sorulan(k)).map((p) => p.notlar), [[...(ilk === 'ret' ? ['4 adet ilk parçada reddedildi, kırmızı kalır.'] : []), `${bekleyen} bekliyordu, yeniden bekler.`]]);
      assert.match(await tamir(k), new RegExp(`${bekleyen} yeniden bekliyor`));
      assert.deepEqual(await adimlar(), [op10, [0, 3, 0]]);
      assert.equal((await ilkParca(e, 'ret', await isEmriNo(e.id, 20))).adet, 3);
      assert.deepEqual(await adimlar(), [op10, [0, 0, 3]]);
      await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.terminal-ilk-parca-bitirme'");
      await denge();
    });
  }
  test('T39 ana emre katılmış kolun bekleyen 3 parçası kapanıştan sonra yine kararını bekler; kolun kararı onu bulur (5386)', async (c) => {
    await yeniFreze();
    const e = await emirAc(20);
    await op10(e, 20);
    await alindi(await gonder(e, 20), 20);
    const kol = await kolAyir(e.id, 8);
    await basla(kol);
    await bekler({ ...e, id: kol }, 3);
    await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.terminal-ilk-parca-bitirme', '"gec"', min(id) FROM kisi`);
    c.after(() => o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.terminal-ilk-parca-bitirme'"));
    await bitir(kol);
    assert.equal((await o().vt.tek<{ k: number | null }>('SELECT birlestigi_emir_id AS k FROM uretim_emri WHERE id = $1', [kol]))!.k, e.id);
    await ac('orn-t39', e.parti);
    assert.deepEqual((await sorulan('orn-t39')).map((p) => [p.redMiktar, p.onerilen, p.notlar]),
      [['40', undefined, ['3 adet ilk parça kararını bekliyordu, yeniden bekler.']]]);
    assert.match(await tamir('orn-t39'), /3 adet ilk parça kararını yeniden bekliyor/);
    assert.deepEqual([await lotun(e.parti, 10), await lotun(e.parti, 20), await ham(e.parti)], [[17, 0, 0], [0, 3, 0], [20, 0, 0]]);
    assert.equal((await ilkParca({ ...e, id: kol }, 'ret', await isEmriNo(kol, 20))).adet, 3);
    assert.deepEqual([await lotun(e.parti, 10), await lotun(e.parti, 20), await ham(e.parti)], [[17, 0, 0], [0, 0, 3], [20, 0, 0]]);
    await denge();
  });
});
