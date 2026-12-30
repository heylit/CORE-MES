import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu, KonumAyrintiCevabi, SayimFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kolKarariOrtami } from './gecen-karar-kol-ortak.test.ts';
import { type Emir, isizCikar } from './karar-eksisi-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { hareketYaz } from './sorgular.ts';

// 5405: stok sayımı, işi yazmayan bekleyen parça bırakabilir; sonra işin sayımı azaltılınca o parça işin adıyla geri alınır ve karar kendi parçasını işin
// payında bulamaz. Karar o kadarını sahipsiz bekleyenden çevirir, onu da bulamazsa söyler. Adetler [serbest, bekleyen, kırmızı].
describe('5405 kararın stoktaki payda bulunamayan parçası (gerçek PostgreSQL)', () => {
  const {
    alindi, denge, elleDus, emirAc, fasondanDondu, fasonFirma, gecir, gonder, halleri, istek, kararVer, kisi, kismiFason, kolu, lotun, makineEkle, o, olur, op10Bitmis, ortakLot, sayimi, statu, tx, yanYana, yer, yerdeki, yurut,
  } = kolKarariOrtami('stok_gecen_sahipsiz');
  // OP 10'un gözünde malzemenin bütün satırları tek sayım fişine yazılır, farkları onaylanır; işlenmiş parçanın iki hâli verilen sayıyla sayılır.
  const fis = async (e: Emir, serbest: number, bekleyen: number): Promise<void> => {
    const g = await olur(istek<KonumAyrintiCevabi>('yonetici', 'GET', `/stok/konumlar/${String(e.ist.konum)}`)), sayilan: Partial<Record<KaliteDurumu, number>> = { serbest, karar_bekliyor: bekleyen };
    const satirlar = g.bakiyeler.filter((b) => b.malzemeId === yer.hm).map(({ malzemeId, partiId, statuId, kaliteDurumu, miktar, yolda }) => ({
      malzemeId, partiId, statuId, kaliteDurumu, beklenenMiktar: miktar, beklenenYolda: yolda ?? '0', sayilanMiktar: statuId === statu.get(10) ? String(sayilan[kaliteDurumu!]) : miktar,
    }));
    await olur(istek('yonetici', 'POST', '/stok/sayim', { konumId: e.ist.konum, okunanHareketId: g.sonHareketId, satirlar }));
    for (const f of (await olur(istek<SayimFarklariCevabi>('yonetici', 'GET', '/stok/sayim-farklari'))).farklar.filter((x) => x.durum === 'bekliyor' && x.malzemeId === yer.hm)) {
      await olur(istek('yonetici', 'POST', `/stok/sayim-farklari/${String(f.id)}/onayla`, { surum: f.surum }));
    }
  };
  // İki iş aynı gözde aynı lottan 6'şar sayar, b'nin 1'i bekler. İki yanlış fiş 12 serbestin 11'ini bekler yazar. Sonra sıra yürür; a'nın 3'ü bekler.
  const kaymis = async (sira: string): Promise<{ a: Emir; b: Emir }> => {
    const kim = await ortakLot();
    await yurut(kim, 'a10+6 b10+6 b10?+1');
    await fis(kim.a, 1, 1);
    await fis(kim.a, 1, 12);
    await yurut(kim, sira);
    return kim;
  };
  const SIRALAR = [
    ['A', 'a10?+3 a10-2', [1, 10], [3, 10]], ['B', 'b10?-1 a10?+3', [1, 11], [3, 11]], ['C', 'b10?-1 a10?+3 a10-2', [1, 9], [3, 9]], ['D', 'b10?-1 b10-4 a10-4 a10?+3 a10-2', [0, 2], [2, 2]],
  ] as const;

  test('K22: ret, sayımdaki 3 redde karşılık stokta 3 kırmızı bırakır; onay 3 parça serbest bırakır', async () => {
    for (const [ad, sira, [serbest, bekleyen]] of SIRALAR) for (const ne of ['ret', 'onay'] as const) {
      const { a } = await kaymis(sira);
      assert.equal(await kararVer(a, 10, ne), '');
      assert.deepEqual([await lotun(a.parti), (await sayimi(a, 10)).slice(1)], ne === 'ret' ? [[serbest, bekleyen, 3], [0, 3]] : [[serbest + 3, bekleyen, 0], [0, 0]], `${ad} ${ne}`);
      await denge();
    }
  });
  test("K22: bekleyenin 1'i OP 20'ye geçmişken de: kalan 2'si OP 10'da bulunur", async () => {
    for (const [ad, sira, , [serbest, bekleyen]] of SIRALAR) for (const ne of ['ret', 'onay'] as const) {
      const { a } = await kaymis(sira);
      await gecir(a, 1, 'karar_bekliyor');
      await yurut({ a }, 'a20+1');
      assert.equal(await kararVer(a, 10, ne), ne === 'ret' ? '1 adet sonraki adıma geçmişti; orada kırmızıya alındı.' : '');
      assert.deepEqual([await lotun(a.parti), await lotun(a.parti, 20)], ne === 'ret' ? [[serbest - 2, bekleyen, 2], [0, 0, 1]] : [[serbest, bekleyen, 0], [1, 0, 0]], `${ad} ${ne}`);
      await denge();
    }
  });
  test('K22b: sahipsiz bekleyen de yoksa karar bulduğuna işler, bulunamayanı söyler', async () => {
    for (const [ne, hal, ileti] of [['ret', [0, 0, 1], /2 adet stokta bulunamadı: sevk edilmiş/], ['onay', [1, 0, 0], /^$/]] as const) {
      const { a } = await ortakLot();
      await yurut({ a }, 'a10?+3');
      await elleDus(a, 2, 'karar_bekliyor');
      assert.equal(await kararVer(a, 10, ne), '2 adet stokta bulunamadı; karar o parçalara işlenmedi.');
      assert.deepEqual(await lotun(a.parti), hal);
      // 1'i sonraki adıma geçmişse ret yine söyler; onayda bulunamayan parçanın yapılacağı yoktur.
      const { a: x } = await ortakLot();
      await yurut({ x }, 'x10?+4');
      await gecir(x, 1, 'karar_bekliyor');
      await yurut({ x }, 'x20+1');
      await elleDus(x, 2, 'karar_bekliyor');
      assert.match(await kararVer(x, 10, ne), ileti);
      assert.deepEqual([await lotun(x.parti), await lotun(x.parti, 20)], [hal, hal]);
      await denge();
    }
  });
  test('K22c: aynı gözde başka işin bekleyeni bulunamayanın yerine çevrilmez; o işin kararı kendi parçasını bulur', async () => {
    for (const [ne, once, sonra] of [['ret', [1, 1, 2], [1, 0, 3]], ['onay', [3, 1, 0], [4, 0, 0]]] as const) {
      const { a, b } = await kaymis(SIRALAR[0][1]);
      // Sahipsiz 11 parçanın 10'u gider: a'nın 1'i, b'nin 1'i ve sahipsiz 1 kalır.
      await elleDus(a, 10, 'karar_bekliyor');
      assert.match(await kararVer(a, 10, ne), /^1 adet stokta bulunamadı/);
      assert.deepEqual(await lotun(a.parti), once);
      assert.equal(await kararVer(b, 10, ne), '');
      assert.deepEqual(await lotun(a.parti), sonra);
      await denge();
    }
  });
  test('K22g: başka işin işi yazılmadan bu göze taşınmış 3 bekleyeni serbest kalmaz; kendi kararı onu burada bulur', async () => {
    const { a } = await kaymis(SIRALAR[0][1]), c = await emirAc(35, { parti: a.parti });
    await elleDus(a, 11, 'karar_bekliyor');
    await olur(istek('yonetici', 'POST', '/stok/tasima', { malzemeId: yer.hm, kaynakKonumId: a.ist.konum, hedefKonumId: c.ist.konum, partiId: a.parti, miktar: '5' }));
    await yurut({ c }, 'c10bas c10?+3');
    await alindi(await gonder(c, 3, { kaliteDurumu: 'karar_bekliyor', uretimEmriId: null, hedef: { istasyonId: a.ist.id } }), 3);
    assert.match(await kararVer(a, 10, 'onay'), /^2 adet stokta bulunamadı/);
    assert.deepEqual(await yerdeki([a.ist.konum], 10), [2, 4, 0]);
    assert.equal(await kararVer(c, 10, 'ret'), '');
    assert.deepEqual(await yerdeki([a.ist.konum], 10), [2, 1, 3]);
    await denge();
  });
  // Ana işin 3 (birini OP 30'da saydıysa 4) parçası ilk parça bekler; fasona ayrılan 4'ü dönmüş, karantinada giriş kontrolünü bekler.
  for (const gecen of [0, 1]) test(`K22f: karar, fasondan dönüp giriş kontrolünü bekleyen parçaya işlemez; elle aynı karantinaya konmuş kendi bekleyenini bulur${gecen > 0 ? ' (1 parça OP 30 da)' : ''}`, async () => {
    for (const ne of ['onay', 'ret'] as const) for (const konmus of ['yok', 'adıyla', 'adsız'] as const) {
      const e = await op10Bitmis({ adimlar: 4 }), firma = await fasonFirma();
      await yurut({ e }, `e20bas e20?+${String(3 + gecen)}`);
      assert.equal((await fasondanDondu(await kismiFason(e.id, 4, firma), 4)).durum, 200);
      if (gecen > 0) {
        await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1, makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 30", [e.id, await makineEkle(yer.freze.id)]);
        await yurut({ e }, 'e30bas e30+1');
      }
      const [karantina] = (await o().vt.sorgu<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'karantina'")).map((k) => k.id), satir = { malzemeId: yer.hm, partiId: e.parti, statuId: statu.get(20)! };
      assert.deepEqual([await yerdeki([karantina!], 20), await yerdeki([yer.freze.konum], 20)], [[0, 4, 0], [0, 3, 0]]);
      if (konmus === 'yok') await isizCikar(o().vt, { ...satir, konumId: yer.freze.konum }, 3, (await kisi('yonetici')).id, 'karar_bekliyor');
      else {
        await alindi(await gonder(e, 3, {
          statuId: satir.statuId, kaliteDurumu: 'karar_bekliyor', kaynak: { istasyonId: yer.freze.id }, hedef: { konumId: karantina! }, ...(konmus === 'adsız' ? { uretimEmriId: null } : {}),
        }), 3);
      }
      const ileti = await kararVer(e, 20, ne), islenen = konmus === 'yok' ? 0 : 3;
      assert.deepEqual([await yerdeki([karantina!], 20), await lotun(e.parti, 30)], ne === 'ret' ? [[0, 4, islenen], [0, 0, gecen]] : [[islenen, 4, 0], [gecen, 0, 0]], `${ne} ${konmus}`);
      const gecti = gecen > 0 && ne === 'ret' ? '1 adet sonraki adıma geçmişti; orada kırmızıya alındı.' : '';
      if (konmus !== 'yok' || (gecen > 0 && ne === 'onay')) assert.equal(ileti, gecti);
      else assert.match(ileti, gecen > 0 ? /^1 adet sonraki adıma geçmişti; orada kırmızıya alındı\. 3 adet stokta bulunamadı: / : /^3 adet stokta bulunamadı; karar o parçalara işlenmedi\.$/);
      await denge();
    }
  });
  // Sayılanın hepsi karar beklerken hurdaya ayrılan, kararını beklerken stoktan düşmüştür: aranmaz.
  test('K22h: kararını beklerken hurdaya ayrılan parça bulunamadı diye söylenmez', async () => {
    for (const [kol, sira, op, serbest, bekleyen] of [
      [0, 'e20?+20 e20!2', 'e', 0, 18], [8, 'k20?+8 k20!2', 'k', 0, 6], [8, 'e20+12 k20?+8 k20!2', 'k', 12, 6], [5, 'k20!1 e20+4 e20+6 k20?+4 k20!1', 'k', 10, 3],
    ] as const) for (const ne of ['onay', 'ret'] as const) {
      const e = await op10Bitmis({ adimlar: 4 }), kim: Record<string, Emir> = { e };
      if (kol > 0) kim.k = await kolu(e, kol, 40);
      for (const x of Object.values(kim)) await yanYana(x, 20);
      await yurut(kim, sira);
      assert.deepEqual((await halleri(e))[0], [serbest, bekleyen, 0], sira);
      assert.equal(await kararVer(kim[op]!, 20, ne), '', `${sira} ${ne}`);
      assert.deepEqual((await halleri(e))[0], ne === 'onay' ? [serbest + bekleyen, 0, 0] : [serbest, 0, bekleyen], `${sira} ${ne}`);
      await denge();
    }
  });
  test('K22i: hurdası olan işte yalnız gerçekten kayıp parça söylenir; sahipsiz bekleyenden de o kadarı çevrilir', async () => {
    const { id: kisiId } = await kisi('yonetici');
    for (const [kayip, sahipsiz, cevrilen] of [[3, 0, 0], [3, 2, 2], [3, 10, 3]] as const) for (const ne of ['onay', 'ret'] as const) {
      const e = await op10Bitmis({ adimlar: 4 }), satir = { malzemeId: yer.hm, partiId: e.parti, konumId: yer.freze.konum, statuId: statu.get(20)! };
      await yanYana(e, 20);
      await yurut({ e }, 'e20?+20 e20!2');
      const kaliteDurumu = 'karar_bekliyor', ortak = { malzemeId: satir.malzemeId, partiId: satir.partiId, partiSecimi: 'kisi', kisiId, aciklama: 'ORN' } as const;
      await tx(async (db) => {
        await hareketYaz(db, hareket({ ...ortak, tur: 'cikis', cikisNedeni: 'diger', miktar: String(kayip), uretimEmriId: e.id, kaynakKonumId: satir.konumId, kaynakStatuId: satir.statuId, kaynakKaliteDurumu: kaliteDurumu }));
        if (sahipsiz > 0) await hareketYaz(db, hareket({ ...ortak, tur: 'giris', girisKaynagi: 'mal_kabul', miktar: String(sahipsiz), hedefKonumId: satir.konumId, hedefStatuId: satir.statuId, hedefKaliteDurumu: kaliteDurumu }));
        await bakiyeDegistir(db, { ...satir, kaliteDurumu, fark: BigInt(sahipsiz - kayip) * 1000n });
      });
      const ileti = await kararVer(e, 20, ne), bulunan = 18 - kayip + cevrilen;
      assert.equal(ileti, kayip === cevrilen ? '' : `${String(kayip - cevrilen)} adet stokta bulunamadı; karar o parçalara işlenmedi.`, `${ne} ${String(sahipsiz)}`);
      assert.deepEqual((await halleri(e))[0], ne === 'onay' ? [bulunan, sahipsiz - cevrilen, 0] : [0, sahipsiz - cevrilen, bulunan], `${ne} ${String(sahipsiz)}`);
      await denge();
    }
  });
  test('K22j: hurdaya ayrılanın yerine öteki partinin bekleyen parçası karara bağlanmaz', async () => {
    for (const sira of ['e20?+12 k20?+8 e20!2 k20!1', 'e20?+12 k20?+8 e20!2 k20!1 e30+1']) for (const [ilk, son] of [['k20onay', 'e20ret'], ['k20ret', 'e20onay'], ['e20onay', 'k20ret'], ['e20ret', 'k20onay']] as const) {
      const e = await op10Bitmis({ adimlar: 4 }), k = await kolu(e, 8, 40);
      for (const x of [e, k]) await yanYana(x, 20, 30);
      await yurut({ e, k }, sira);
      // Karardan çıkan [serbest, bekleyen, kırmızı]: iki adımın toplamı.
      const toplami = async (): Promise<number[]> => {
        const l = [await yerdeki([yer.freze.konum], 20), await yerdeki([yer.freze.konum], 30)];
        return [0, 1, 2].map((i) => l[0]![i]! + l[1]![i]!);
      };
      const kolda = ilk.startsWith('k'), sayisi = kolda ? 7 : 10, ileti = (await yurut({ e, k }, ilk)).join('');
      assert.deepEqual(await toplami(), ilk.endsWith('onay') ? [sayisi, 17 - sayisi, 0] : [0, 17 - sayisi, sayisi], `${sira} ${ilk}`);
      assert.doesNotMatch(ileti + (await yurut({ e, k }, son)).join(''), /bulunamadı/);
      const kirmizi = son.endsWith('ret') ? 17 - sayisi : sayisi;
      assert.deepEqual(await toplami(), [17 - kirmizi, 0, kirmizi], `${sira} ${ilk} ${son}`);
      await denge();
    }
  });
});
