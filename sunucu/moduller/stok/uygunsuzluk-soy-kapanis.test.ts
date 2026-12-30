// 5504: alış lotunun kaydı işlere verilmiş lotları da ayırınca kapanışları. Ölçü, "Üretim lotu akışı" kapalıyken aynı sıranın sonucudur.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { BIRAK, soyOrtami } from './uygunsuzluk-soy-ortak.test.ts';

const HURDA = 'Hurda';
describe('5504 uygunsuzluk kapanışı ve lotun soyu (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = soyOrtami('stok_uyg_soy_kapanis');
  const { ac, isli, kapandi, kur, lotlari, lotuBol, stok, toplam } = t;

  test('K19: bırakan kararda bütün lotların parçası döner, bırakmayanda kırmızı kalır', async () => {
    for (const [i, [mrb, serbest]] of ([[BIRAK, true], ['Tamir', true], ['Yeniden işle', null], [HURDA, false], ['İade', false]] as const).entries()) {
      const son: number[][] = [];
      for (const lotlu of [true, false]) {
        const x = await kur(lotlu), k = `k19-${String(i)}-${String(lotlu)}`, g = { lot: x.lt.no }, c = await ac(k, g);
        assert.deepEqual(await toplam(x), [0, 0, 40]);
        await kapandi(k, g, c.surum, mrb);
        son.push([...(await stok(x)).ham, ...(await stok(x)).islenen]);
      }
      assert.deepEqual(son[0], son[1], mrb);
      if (serbest !== null) assert.deepEqual(son[0], serbest ? [32, 0, 0, 8, 0, 0] : [0, 0, 32, 0, 0, 8], mrb);
    }
  });

  // İki kayıt birlikte açık; ikincisi akış açıkken işin lotuna, kapalıyken alış lotuna yazılır. isliden: iki kayıt da OP 10 parçasını alır.
  const sirala = async (lotlu: boolean, ad: string, g: { miktar: number | ''; isliden?: boolean; acilis: string; kapanis: string; karar: Record<string, string> }): Promise<{ son: number[]; metin: string }> => {
    const x = await kur(lotlu), surum: Record<string, number> = {}, metin: string[] = [];
    const alan = (k: string) => ({ lot: k === 'LT' ? x.lt.no : x.ul.no, miktar: g.miktar });
    for (const k of g.acilis.split('-')) surum[k] = (await ac(`${ad}-${k}`, alan(k), g.isliden === true ? { sec: isli(Number(g.miktar)) } : {})).surum;
    for (const k of g.kapanis.split('-')) metin.push((await kapandi(`${ad}-${k}`, alan(k), surum[k]!, g.karar[k]!)).metin);
    return { son: await toplam(x), metin: metin.join(' | ') };
  };
  const SIRALAR = ['LT-UL', 'UL-LT'], KARARLAR = [[BIRAK, HURDA], [HURDA, BIRAK], [BIRAK, BIRAK], [HURDA, HURDA]] as const;
  test('K20: birlikte açık iki kayıtta bırakmayanın parçası hiçbir sırada serbest kalmaz, bırakanınki kalır', async () => {
    let i = 0;
    for (const miktar of ['', 5] as const) for (const acilis of SIRALAR) for (const kapanis of SIRALAR) for (const [LT, UL] of KARARLAR) {
      i += 1;
      const { son } = await sirala(true, `k20-${String(i)}`, { miktar, acilis, kapanis, karar: { LT, UL } });
      // Miktarsız alış lotu kaydı 40'ı, işin lotununki 20'yi tutar; miktarlı kayıtlar ayrı lotlardan beşer alır.
      const red = miktar === '' ? (LT === HURDA ? 40 : UL === HURDA ? 20 : 0) : (LT === HURDA ? 5 : 0) + (UL === HURDA ? 5 : 0);
      assert.deepEqual(son, [40 - red, 0, red], `${String(miktar)} ${acilis} ${kapanis} ${LT} ${UL}`);
    }
  });
  test('K20d: iki kayıt aynı lotun parçasını tutunca sonuç akış kapalıykenkiyle aynıdır', async () => {
    let i = 0;
    for (const acilis of SIRALAR) for (const kapanis of SIRALAR) for (const [LT, UL] of KARARLAR) {
      i += 1;
      const g = { miktar: 3, isliden: true, acilis, kapanis, karar: { LT, UL } }, acik = await sirala(true, `k20d-${String(i)}a`, g), kapali = await sirala(false, `k20d-${String(i)}k`, g);
      assert.deepEqual(acik.son, kapali.son, `${acilis} ${kapanis} ${LT} ${UL}`);
      // Bırakan önce kapandıysa parçası kırmızı kalır; adedi ve kaydı söylenir.
      if (LT !== UL && acik.son[2] === 6) assert.match(acik.metin, /3 adet \S+ \(Olduğu gibi kullan .*\) ile serbest bırakılabilir, kırmızı kaldı/);
    }
  });
  test('K20: kırmızı kalmış bırakılan parça, aynı lota açılıp "olduğu gibi kullan" ile kapatılan yeni kayıtla serbest kalır', async () => {
    for (const lotlu of [true, false]) {
      const x = await kur(lotlu), k = `k20s-${String(lotlu)}`, g = { lot: x.lt.no, miktar: 3 }, h = { lot: x.ul.no, miktar: 3 }, son = { lot: x.ul.no };
      const s1 = (await ac(`${k}-1`, g, { sec: isli(3) })).surum, s2 = (await ac(`${k}-2`, h, { sec: isli(3) })).surum;
      await kapandi(`${k}-1`, g, s1, BIRAK);
      await kapandi(`${k}-2`, h, s2, HURDA);
      assert.deepEqual(await toplam(x), [34, 0, 6]);
      await kapandi(`${k}-3`, son, (await ac(`${k}-3`, son)).surum, BIRAK);
      assert.deepEqual(await toplam(x), [37, 0, 3], String(lotlu));
    }
  });
  test('ikinci kayıt doğmuş lottaki kırmızıyı sayar; parça no ürününkine çevrilse de ilki kapanınca bırakılmaz', async () => {
    const x = await kur(true), g = { lot: x.lt.no }, ilk = await ac('sayan-1', g), ikinci = await ac('sayan-2', g);
    await ac('sayan-2', { ...g, parcaNo: x.urun }, { surum: ikinci.surum });
    await kapandi('sayan-1', g, ilk.surum, BIRAK);
    assert.deepEqual(await toplam(x), [0, 0, 40]);
  });
  test('K37: payı olmayan üretim lotu kapanışta sorulmaz ve "başka açık" denmez', async () => {
    const x = await kur(true), g = { lot: x.lt.no, miktar: 5 };
    const c = await ac('k37', g, { sec: (s) => [{ anahtar: s.satirlar.find((y) => y.aciklama.includes(x.lt.no) || y.anahtar.startsWith(`${String(x.lt.parti)}|`))!.anahtar, miktar: '5' }] });
    assert.deepEqual((await toplam(x, x.lt))[2], 5);
    await ac('k37-ul', { lot: x.ul.no });
    const s = await kapandi('k37', g, c.surum, BIRAK);
    assert.deepEqual([await toplam(x, x.lt), await toplam(x, x.ul)], [[10, 0, 0], [0, 0, 20]]);
    assert.ok(!(s.soru ?? []).some((y) => y.partiId === x.ul.parti), JSON.stringify(s.soru));
    assert.doesNotMatch(s.metin, /başka açık/);
  });
  test('K13, K34: bölünmüş lotun kaydı kardeşine taşmaz; bütünün kaydı ikisini de kapsar', async () => {
    for (const kim of ['ayrilan', 'butun'] as const) {
      const x = await kur(true, { sayilan: 0 }), ayrilan = await lotuBol(x.ul, 5), g = { lot: kim === 'butun' ? x.ul.no : ayrilan.no };
      const c = await ac(`k34-${kim}`, g);
      assert.deepEqual(await toplam(x), kim === 'butun' ? [20, 0, 20] : [35, 0, 5]);
      await kapandi(`k34-${kim}`, g, c.surum, BIRAK);
      assert.deepEqual(await toplam(x), [40, 0, 0]);
      for (const l of (await lotlari(x)).values()) assert.equal((await toplam(x, l))[2], 0);
    }
  });
  test('kayıt açıldıktan sonra bölünen lot kapanışta unutulmaz', async () => {
    const x = await kur(true, { sayilan: 0 }), g = { lot: x.lt.no }, c = await ac('bol-sonra', g);
    await lotuBol(x.ul, 5);
    await kapandi('bol-sonra', g, c.surum, BIRAK);
    assert.deepEqual(await toplam(x), [40, 0, 0]);
  });
  test('defter ve parça geçişi tutar', () => t.tutarli(false));
});
