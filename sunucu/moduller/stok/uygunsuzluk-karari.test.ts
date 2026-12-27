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
  const { ac, alindi, ayrinti, basla, baslayan, bekler, bitir, denge, dogru, dus, emirAc, gonder, ham, ilkParca, isEmriNo, kalite, kapat, kisi, kolAyir, lotun, makineEkle, malKabul, o, olc, olur, op10, ret, say, sayim, sorulan, statu, tamir, tx, yeniFreze, yer } = t;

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
    await ac('orn-t33-iz', lot, 3);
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
  test('T39 ana emre katılmış kolun bekleyen 3 parçasına karar yazılamaz: kapanış bunu söyler, parça bekleyene dönüp sahipsiz kalmaz', async (c) => {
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
      [['40', undefined, ['3 adet kararını bekliyordu; iş emri kapandığı için karar verilemez, serbest kalır.']]]);
    assert.match(await tamir('orn-t39'), /3 adet kararını bekliyordu; iş emri kapandığı için karar verilemez, serbest bırakıldı\./);
    assert.deepEqual([await lotun(e.parti, 10), await lotun(e.parti, 20), await ham(e.parti)], [[17, 0, 0], [3, 0, 0], [20, 0, 0]]);
    await denge();
  });
});
