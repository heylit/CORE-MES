// 5383: uygunsuzluğun açılışı ve kapanışı, aynı parçaya aynı anda verilen kararla, fireyle ve sayım düzeltmesiyle çakışırsa: biri ötekini bekler, son hâl
// işlerin ardışık yapılmasıyla aynıdır. Kapanışın adedi bu arada değiştiyse kapanış yazılmaz, yeniden sorar.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type OrnEmir, TAMIR, uygunsuzlukOrtami } from './uygunsuzluk-ortak.test.ts';

const TUR = 5;

describe('Uygunsuzluk ile karar aynı anda', { timeout: 300_000 }, () => {
  const { ac, bekleyenEmir, denk, durumu, fire, kapanisi, karar, kilitteBulustur, liste, say, sayac, stok, tamir, tx } = uygunsuzlukOrtami('km_uygunsuzluk_yaris');
  // Pencerede görülen adetlerin tamamıyla kapanış; istek, yarış başlamadan hazırlanır.
  const kapatan = async (k: string): Promise<() => Promise<unknown>> => {
    const istek = kapanisi(k, TAMIR, (await liste(k)).map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })));
    return () => tx(istek);
  };
  const turlar = async (tur: (n: number) => Promise<void>): Promise<void> => { for (let n = 1; n <= TUR; n += 1) await tur(n); };

  for (const [ne, son, sayi] of [['ret', { red: 3 }, [0, 0, 3]], ['onay', { serbest: 3 }, [3, 0, 0]]] as const) {
    test(`T23, T24 kapanış ve ${ne}: hangisi önce bitse de son hâl aynı`, async () => {
      await turlar(async (n) => {
        for (const once of ['kapanis', 'karar'] as const) {
          const e = await bekleyenEmir(3), k = `orn-t23-${ne}-${once}-${n}`;
          await ac(k, e);
          const [kapanis, karari] = [await kapatan(k), () => karar(e, ne)];
          const sonuc = await kilitteBulustur(...(once === 'kapanis' ? [kapanis, karari] : [karari, kapanis]));
          // Ret önce bittiyse bırakılacak parça kalmamıştır: kapanış eski adetle yazılmaz.
          const yenidenSorar = once === 'karar' && ne === 'ret';
          assert.deepEqual([sonuc, await durumu(k)], [['tamam', yenidenSorar ? 'ONAY_GEREKLI' : 'tamam'], yenidenSorar ? 'Açık' : 'Kapalı'], k);
          assert.deepEqual([await stok(e), await sayac(e)], [son, sayi], k);
          await denk(e);
        }
      });
    });
    test(`T31 açılış ve ${ne}: hangisi önce bitse de kapanınca son hâl aynı`, async () => {
      await turlar(async (n) => {
        for (const once of ['acilis', 'karar'] as const) {
          const e = await bekleyenEmir(3), k = `orn-t31-${ne}-${once}-${n}`;
          const [acilis, karari] = [() => ac(k, e), () => karar(e, ne)];
          assert.deepEqual(await kilitteBulustur(...(once === 'acilis' ? [acilis, karari] : [karari, acilis])), ['tamam', 'tamam'], k);
          assert.deepEqual([await stok(e), (await liste(k)).map((p) => p.redMiktar)], [{ red: 3 }, ne === 'ret' ? [] : ['3']], k);
          await tamir(k);
          assert.deepEqual([await stok(e), await sayac(e)], [son, sayi], k);
          await denk(e);
        }
      });
    });
  }

  for (const [ad, is] of [['fire', (e: OrnEmir) => fire(e, 2)], ['sayım düzeltmesi', (e: OrnEmir) => say(e, -2)]] as const) {
    test(`T25 kapanış ve ${ad}: 5 parçanın hiçbiri iki kez kullanılmaz`, async () => {
      await turlar(async (n) => {
        for (const once of ['kapanis', 'oteki'] as const) {
          const e = await bekleyenEmir(0, 5), k = `orn-t25-${ad === 'fire' ? 'f' : 's'}-${once}-${n}`;
          await ac(k, e);
          const [kapanis, oteki] = [await kapatan(k), () => is(e)];
          const [birinci, ikinci] = await kilitteBulustur(...(once === 'kapanis' ? [kapanis, oteki] : [oteki, kapanis]));
          assert.equal(birinci, 'tamam', k);
          if (once === 'oteki') assert.deepEqual([ikinci, await stok(e), await durumu(k)], ['ONAY_GEREKLI', { red: 3 }, 'Açık'], k);
          // Kapanış kırmızıyı boşalttıysa fire kırmızı parça bulamaz; sayım düzeltmesi serbestten düşer.
          else assert.deepEqual([ikinci === 'tamam', await stok(e)], ad === 'fire' ? [false, { serbest: 5 }] : [true, { serbest: 3 }], `${k}: ${String(ikinci)}`);
          await denk(e);
        }
      });
    });
  }

  test('T26 iki lotta iki kapanış ve bir karar: kilitlenme yok, her lot kendi hâline döner', async () => {
    await turlar(async (n) => {
      for (const sira of [[0, 1, 2], [2, 0, 1], [1, 2, 0]] as const) {
        const [e, f] = [await bekleyenEmir(3), await bekleyenEmir(2)], [a, b] = [`orn-t26a-${sira.join('')}-${n}`, `orn-t26b-${sira.join('')}-${n}`];
        await ac(a, e);
        await ac(b, f);
        const isler = [await kapatan(a), await kapatan(b), () => karar(e, 'ret')];
        const sonuc = await kilitteBulustur(...sira.map((i) => isler[i]!));
        assert.deepEqual(sonuc.filter((x) => x !== 'tamam' && x !== 'ONAY_GEREKLI'), [], sonuc.join());
        assert.deepEqual([sonuc[sira.indexOf(1)], await stok(f), await stok(e), await sayac(e)], ['tamam', { karar_bekliyor: 2 }, { red: 3 }, [0, 0, 3]], sira.join());
        await denk(e);
        await denk(f);
      }
    });
  });
});
