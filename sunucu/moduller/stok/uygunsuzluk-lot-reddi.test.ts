// 5383, 5565: uygunsuzluk ile kalitenin lot ya da numune reddi aynı parçada. Reddedilen parça uygunsuzluk kapanınca serbest kalmaz; "Hurda" gibi
// bırakmayan kararla kapanan kaydın parçası, reddedilen lot yeniden sunulup kabul edilince de serbest kalmaz. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import type { EtkilenenSecim, EtkilenenSoru } from './etkilenen-cevap-ortak.test.ts';
import { numuneKarariYansit, numuneTeslimi } from './servis.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { LOT_REDDI_HURDA, LOT_REDDI_HURDA_LOT, LOT_REDDI_NCR, LOT_REDDI_NCR_LOT } from './servis/lot-reddi.ts';
import { BIRAK, type SoyIsi, soyOrtami } from './uygunsuzluk-soy-ortak.test.ts';

const HURDA = 'Hurda', TAMIR = 'Tamir', YENIDEN = 'Yeniden işle', IADE = 'İade';
describe('uygunsuzluk ile lot ve numune reddi (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = soyOrtami('stok_uyg_lot_reddi');
  const { ac, kapandi, stok } = t;
  // İşe verilen 8'in hepsi OP 10'da sayılmıştır; 32 ham (b verilirse 10'u öteki işte) kalır.
  const kur = (lotlu: boolean, b = 0): Promise<SoyIsi> => t.kur(lotlu, { a: 8, sayilan: 8, b });
  const kisiId = async (): Promise<number> => (await t.kisi('yonetici')).id;
  // Kalite, işin OP 10'u bitmiş parçasını durduğu istasyonda OP 20'de reddeder ya da yeniden sunulanı kabul eder.
  const lotun = async (x: SoyIsi, adet: number) => ({ uretimEmriId: x.a.id, isEmriId: await t.isEmriNo(x.a.id, 20), istasyonId: x.a.ist.id, kisiId: await kisiId(), adet: String(adet) });
  const ret = async (x: SoyIsi, adet: number, lotNo = 'ORN-RET'): Promise<string> => { const l = await lotun(x, adet); return t.tx((db) => istasyonLotKarari(db, { ...l, karar: 'ret', lotNo })); };
  const kabul = async (x: SoyIsi, adet: number, redler = ['ORN-RET']) => { const l = await lotun(x, adet); return t.tx((db) => yenidenSunulanLotuKabulEt(db, { ...l, lotNo: 'ORN-YENI', redler })); };
  const islenen = async (x: SoyIsi): Promise<number[]> => (await stok(x)).islenen;
  let no = 0;
  const kimlik = (): string => `lr-${String(no += 1)}`;

  const cik = async (x: SoyIsi, miktar: number): Promise<void> => {
    await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', {
      cikisNedeni: 'fire', aciklama: 'ORN', malzemeId: x.hm, konumId: x.a.ist.konum, partiId: x.ul.parti, statuId: t.statu.get(10), kaliteDurumu: 'red', miktar: String(miktar) }));
  };
  // Zaten kırmızı olan işlenmiş parçadan seçer.
  const kirmizidan = (adet: number) => (s: EtkilenenSoru): EtkilenenSecim => {
    const x = s.satirlar.find((y) => y.hal === 'kirmizi' && y.parca.endsWith(' bitmiş'));
    assert.ok(x, JSON.stringify(s));
    return [{ anahtar: x.anahtar, miktar: String(adet) }];
  };
  const IKI_AYAR = [true, false], BIRAKMAYAN = [HURDA, IADE];

  for (const once of ['uygunsuzluk', 'lot reddi']) {
    test(`önce ${once}: reddedilen parça kapanışta kırmızı kalır ve söylenir; lot yeniden kabul edilince yalnız bırakan kararda serbesttir`, async () => {
      for (const lotlu of IKI_AYAR) for (const mrb of [BIRAK, TAMIR, YENIDEN, HURDA, IADE]) {
        const x = await kur(lotlu), k = kimlik(), g = { lot: x.lt.no }, ad = `${String(lotlu)} ${mrb}`;
        let surum = once === 'uygunsuzluk' ? (await ac(k, g)).surum : 0;
        assert.equal(await ret(x, 8), '8', ad);
        if (surum === 0) surum = (await ac(k, g)).surum;
        assert.deepEqual(await stok(x), { ham: [0, 0, 32], islenen: [0, 0, 8] }, ad);
        const birakmaz = BIRAKMAYAN.includes(mrb), son = await kapandi(k, g, surum, mrb);
        if (!birakmaz) assert.match(son.metin, /8 adet lot reddiyle ayrıldı, kırmızı kaldı/, ad);
        assert.deepEqual(await islenen(x), [0, 0, 8], `${ad}: kapanınca`);
        assert.deepEqual(await kabul(x, 8), birakmaz ? { serbest: '0', uyari: LOT_REDDI_HURDA_LOT } : { serbest: '8', uyari: null }, ad);
        assert.deepEqual(await islenen(x), birakmaz ? [0, 0, 8] : [8, 0, 0], ad);
      }
    });
    test(`önce ${once}: kayıt 3 parçayla "Hurda" kapanınca lotun öteki 5'i kabulle döner; hurdalar stoktan çıkınca kalanı tutmaz`, async () => {
      for (const lotlu of IKI_AYAR) for (const cikis of ['kabulden sonra', 'kabulden önce']) {
        const x = await kur(lotlu), k = kimlik(), g = { lot: x.lt.no, miktar: 3 }, ad = `${String(lotlu)} ${cikis}`;
        let surum = once === 'uygunsuzluk' ? (await ac(k, g, { sec: t.isli(3) })).surum : 0;
        assert.equal(await ret(x, 8), '8', ad);
        if (surum === 0) surum = (await ac(k, g, { sec: kirmizidan(3) })).surum;
        await kapandi(k, g, surum, HURDA);
        if (cikis === 'kabulden önce') await cik(x, 3);
        const cikti = cikis === 'kabulden önce';
        assert.deepEqual(await kabul(x, cikti ? 5 : 8), { serbest: '5', uyari: cikti ? null : LOT_REDDI_HURDA_LOT }, ad);
        assert.deepEqual(await islenen(x), [5, 0, cikti ? 0 : 3], ad);
        if (!cikti) await cik(x, 3);
        assert.equal(await ret(x, 5, 'ORN-RET-2'), '5', ad);
        assert.deepEqual(await kabul(x, 5, ['ORN-RET', 'ORN-RET-2']), { serbest: '5', uyari: null }, `${ad}: ikinci sunuş`);
      }
    });
  }
  test('reddedilmişken sayılan parça, kaydı "Hurda" ile kapanmadan da kapandıktan sonra da stoktan çıkarsa kabul geri kalanın hepsini bırakır', async () => {
    for (const lotlu of IKI_AYAR) for (const once of [true, false]) {
      const x = await kur(lotlu), k = kimlik(), g = { lot: x.lt.no, miktar: 3 }, ad = `${String(lotlu)} ${String(once)}`;
      await ret(x, 8);
      const { surum } = await ac(k, g, { sec: kirmizidan(3) });
      if (once) await cik(x, 3);
      await kapandi(k, g, surum, HURDA);
      if (!once) await cik(x, 3);
      assert.deepEqual(await kabul(x, 5), { serbest: '5', uyari: null }, ad);
      assert.deepEqual(await islenen(x), [5, 0, 0], ad);
    }
  });
  test('"Hurda" parçasının stoktan çıkışı geri alınırsa kabulde yeniden tutulur', async () => {
    for (const lotlu of IKI_AYAR) {
      const x = await kur(lotlu), k = kimlik(), g = { lot: x.lt.no, miktar: 3 }, { surum } = await ac(k, g, { sec: t.isli(3) });
      await ret(x, 8);
      await kapandi(k, g, surum, HURDA);
      await cik(x, 3);
      const h = (await t.o().vt.tek<{ id: number }>("SELECT max(id)::int AS id FROM stok_hareketi WHERE tur = 'cikis' AND malzeme_id = $1", [x.hm]))!.id;
      await t.olur(t.istek('yonetici', 'POST', `/stok/hareketler/${String(h)}/geri-al`, {}));
      assert.deepEqual(await kabul(x, 8), { serbest: '5', uyari: LOT_REDDI_HURDA_LOT }, String(lotlu));
      assert.deepEqual(await islenen(x), [5, 0, 3], String(lotlu));
    }
  });
  test('kayıt açıkken kabul: reddedilirken kayıttan alınan parça kayda döner, kapanış bırakabilir; reddedilmişken kayda giren kabulle dönmez', async () => {
    for (const lotlu of IKI_AYAR) for (const mrb of [BIRAK, HURDA]) {
      const x = await kur(lotlu), k = kimlik(), g = { lot: x.lt.no }, ad = `${String(lotlu)} ${mrb}`, { surum } = await ac(k, g);
      assert.equal(await ret(x, 8), '8', ad);
      assert.deepEqual(await kabul(x, 5), { serbest: '0', uyari: LOT_REDDI_NCR_LOT }, ad);
      assert.equal(await ret(x, 2, 'ORN-RET-2'), '2', `${ad}: dönen yeniden reddedilir`);
      assert.deepEqual(await stok(x), { ham: [0, 0, 32], islenen: [0, 0, 8] }, ad);
      await kapandi(k, g, surum, mrb);
      assert.deepEqual(await islenen(x), mrb === BIRAK ? [3, 0, 5] : [0, 0, 8], `${ad}: kalan 3 ve yeni 2 redde`);
      assert.deepEqual(await kabul(x, 8, ['ORN-RET', 'ORN-RET-2']), mrb === BIRAK ? { serbest: '5', uyari: null } : { serbest: '0', uyari: LOT_REDDI_HURDA_LOT }, ad);
      const y = await kur(lotlu), l = kimlik(), h = { lot: y.lt.no };
      assert.equal(await ret(y, 8), '8', ad);
      const { surum: s2 } = await ac(l, h);
      assert.deepEqual(await kabul(y, 8), { serbest: '0', uyari: LOT_REDDI_NCR_LOT }, ad);
      await kapandi(l, h, s2, mrb);
      assert.deepEqual(await islenen(y), [0, 0, 8], ad);
    }
  });
  test('iki açık kayıt: biri ayırır, öteki sayar, lot reddedilir; biri "Hurda" ise yeniden kabul serbest bırakmaz', async () => {
    for (const lotlu of IKI_AYAR) for (const [a, b] of [[BIRAK, HURDA], [HURDA, BIRAK], [BIRAK, BIRAK], [HURDA, HURDA]] as const) for (const once of ['a', 'b']) {
      const x = await kur(lotlu), ka = kimlik(), kb = kimlik(), g = { lot: x.lt.no }, ad = `${String(lotlu)} ${a} ${b} önce ${once}`;
      const sa = (await ac(ka, g)).surum, sb = (await ac(kb, g)).surum;
      assert.equal(await ret(x, 8), '8', ad);
      const kapa = [() => kapandi(ka, g, sa, a), () => kapandi(kb, g, sb, b)];
      for (const f of once === 'a' ? kapa : kapa.reverse()) await f();
      assert.deepEqual(await islenen(x), [0, 0, 8], ad);
      const serbest = a === BIRAK && b === BIRAK;
      assert.deepEqual(await kabul(x, 8), serbest ? { serbest: '8', uyari: null } : { serbest: '0', uyari: LOT_REDDI_HURDA_LOT }, ad);
      assert.deepEqual(await islenen(x), serbest ? [8, 0, 0] : [0, 0, 8], ad);
    }
  });
  test('reddedilen adet, serbest parça ile uygunsuzluğun tuttuğu birlikte sayılır; fazlası yazılmaz, işlenmemişe ve öteki işin parçasına dokunulmaz', async () => {
    for (const lotlu of IKI_AYAR) {
      const x = await kur(lotlu, 10), k = kimlik(), g = { lot: x.lt.no, miktar: 3 }, { surum } = await ac(k, g, { sec: t.isli(3) });
      const once = await t.toplam(x, x.ulB);
      assert.equal(await ret(x, 6), '6');
      assert.deepEqual(await stok(x), { ham: [32, 0, 0], islenen: [0, 0, 8] });
      if (lotlu) assert.deepEqual(await t.toplam(x, x.ulB), once);
      await kapandi(k, g, surum, BIRAK);
      // Önce serbest duran reddedilir: 5 serbestin hepsi, uygunsuzluktan 1. Kaydın kalan 2'si döner.
      assert.deepEqual(await stok(x), { ham: [32, 0, 0], islenen: [2, 0, 6] });
    }
  });
  test('kayıt 3 parça tutarken kabul: yalnız o 3 kayda döner, lotun geri kalanı kırmızı bekler; ikinci açık kaydın saymış olması dönmeyi durdurmaz', async () => {
    for (const lotlu of IKI_AYAR) for (const ikinci of [false, true]) {
      const ad = `${String(lotlu)} ${String(ikinci)}`, x = await kur(lotlu), k = kimlik(), g = { lot: x.lt.no, miktar: 3 }, { surum } = await ac(k, g, { sec: t.isli(3) });
      await ret(x, 8);
      const k2 = kimlik(), g2 = { lot: x.lt.no }, s2 = ikinci ? (await ac(k2, g2)).surum : 0;
      assert.deepEqual(await kabul(x, 8), { serbest: '0', uyari: LOT_REDDI_NCR_LOT }, ad);
      assert.deepEqual(await islenen(x), [0, 0, 8], ad);
      await kapandi(k, g, surum, BIRAK);
      if (ikinci) { assert.deepEqual(await islenen(x), [0, 0, 8], ad); await kapandi(k2, g2, s2, BIRAK); }
      assert.deepEqual(await islenen(x), [3, 0, 5], ad);
    }
  });
  test('iki kayıttan da çekilen lot bölüm bölüm kabul edilir: her kayda kendi parçası, bir kez döner', async () => {
    for (const lotlu of IKI_AYAR) {
      const x = await kur(lotlu), ka = kimlik(), kb = kimlik(), ga = { lot: x.lt.no, miktar: 3 }, gb = { lot: x.lt.no };
      const sa = (await ac(ka, ga, { sec: t.isli(3) })).surum, sb = (await ac(kb, gb)).surum;
      assert.equal(await ret(x, 8), '8', String(lotlu));
      for (const n of [3, 3, 2]) assert.deepEqual(await kabul(x, n), { serbest: '0', uyari: LOT_REDDI_NCR_LOT }, String(lotlu));
      await kapandi(ka, ga, sa, HURDA);
      await kapandi(kb, gb, sb, BIRAK);
      assert.deepEqual(await islenen(x), [5, 0, 3], String(lotlu));
    }
  });
  test('iki kaydın tuttuğu parçanın 3\'ü "Hurda", bir bölümü redde: hurdalar kapanışta tutulan paydadır, yeniden kabul reddedilenin hepsini bırakır', async () => {
    for (const lotlu of IKI_AYAR) for (const adet of [3, 5]) for (const sira of ['ret b a', 'b ret a', 'b a ret', 'ret a b']) {
      const x = await kur(lotlu), ka = kimlik(), kb = kimlik(), ga = { lot: x.lt.no }, gb = { lot: x.lt.no, miktar: 3 }, ad = `${String(lotlu)} ${String(adet)} ${sira}`;
      const sa = (await ac(ka, ga)).surum, sb = (await ac(kb, gb, { sec: kirmizidan(3) })).surum;
      for (const o of sira.split(' ')) {
        if (o === 'ret') assert.equal(await ret(x, adet), String(adet), ad); else if (o === 'a') await kapandi(ka, ga, sa, BIRAK); else await kapandi(kb, gb, sb, HURDA);
      }
      // Sayan kayıt sürerken ötekinin kapanışı bir şey bırakmaz (5385).
      const serbest = sira === 'ret a b' ? 0 : 5 - adet;
      assert.deepEqual(await islenen(x), [serbest, 0, 8 - serbest], ad);
      assert.deepEqual(await kabul(x, adet), { serbest: String(adet), uyari: null }, ad);
      assert.deepEqual(await islenen(x), [serbest + adet, 0, 8 - serbest - adet], ad);
    }
  });
  test('ayıran kayıt açıkken kabul, sayan "Hurda" ile kapansa da çekilenin hepsini ayıran kayda verir; kapanış yalnız hurdaları tutar', async () => {
    for (const lotlu of IKI_AYAR) {
      const x = await kur(lotlu), ka = kimlik(), kb = kimlik(), ga = { lot: x.lt.no }, gb = { lot: x.lt.no, miktar: 3 };
      const sa = (await ac(ka, ga)).surum, sb = (await ac(kb, gb, { sec: kirmizidan(3) })).surum;
      assert.equal(await ret(x, 8), '8', String(lotlu));
      await kapandi(kb, gb, sb, HURDA);
      assert.deepEqual(await kabul(x, 8), { serbest: '0', uyari: LOT_REDDI_NCR_LOT }, String(lotlu));
      await kapandi(ka, ga, sa, BIRAK);
      assert.deepEqual(await islenen(x), [5, 0, 3], String(lotlu));
    }
  });
  test('kabul yalnız kendi retlerinin çektiğini kayda geri verir; öteki retle çekilen kapanışta kırmızı kalır', async () => {
    for (const lotlu of IKI_AYAR) {
      const x = await kur(lotlu), k = kimlik(), g = { lot: x.lt.no }, { surum } = await ac(k, g);
      assert.deepEqual([await ret(x, 3), await ret(x, 5, 'ORN-RET-2')], ['3', '5'], String(lotlu));
      await kabul(x, 8);
      await kapandi(k, g, surum, BIRAK);
      assert.deepEqual(await islenen(x), [3, 0, 5], String(lotlu));
    }
  });
  test('lot akışı kapalı, ortak lot: "Hurda" parçasının işi yazılı olmadığından ret öteki işin 3\'ünü de alabilir; yeniden kabul onları bırakır', async () => {
    const x = await kur(false, 10), k = kimlik(), g = { lot: x.lt.no, miktar: 3 }, k2 = kimlik(), g2 = { lot: x.lt.no };
    await t.adimaBasla(x.b, 10);
    await t.adimaSay(x.b, 10, 5);
    await kapandi(k, g, (await ac(k, g, { sec: t.isli(3) })).surum, HURDA);
    const { surum } = await ac(k2, g2);
    assert.equal(await ret(x, 8), '8');
    await kapandi(k2, g2, surum, BIRAK);
    assert.deepEqual(await islenen(x), [2, 0, 11]);
    assert.deepEqual(await kabul(x, 3), { serbest: '3', uyari: null });
    assert.deepEqual(await islenen(x), [5, 0, 8]);
  });
  test('"Hurda" kaydı başka nedenle kırmızı parçayı saydıysa lotun kabulü eksilmez', async () => {
    for (const lotlu of IKI_AYAR) {
      const x = await kur(lotlu), k = kimlik(), g = { lot: x.lt.no, miktar: 3 }, kisi = await kisiId();
      await t.tx((db) => kaliteDegistir(db, kisi, { malzemeId: x.hm, konumId: x.a.ist.konum, partiId: x.ul.parti, statuId: t.statu.get(10)!, kaynak: 'serbest', hedef: 'red', miktar: 3000n, uretimEmriId: null, aciklama: 'ORN' }));
      const { surum } = await ac(k, g, { sec: kirmizidan(3) });
      await kapandi(k, g, surum, HURDA);
      assert.equal(await ret(x, 8), '5', String(lotlu));
      assert.deepEqual(await kabul(x, 5), { serbest: '5', uyari: null }, String(lotlu));
      assert.deepEqual(await islenen(x), [5, 0, 3], String(lotlu));
    }
  });
  // Lot akışı kapalıyken ortak lotta "Hurda" parçasının hangi işten ayrıldığı yazılı değildir; öteki iş yalnız akış açıkken denenir.
  test('"Hurda" ile kapanmış kaydın parçası dururken ret yalnız açık kayıttaki sağlam parçayı sayar ve alır', async () => {
    for (const lotlu of IKI_AYAR) for (const adet of [2, 3, 5, 8]) for (const oteki of lotlu ? [0, 5] : [0]) {
      const x = await kur(lotlu, oteki === 0 ? 0 : 10), k = kimlik(), g = { lot: x.lt.no, miktar: 3 }, k2 = kimlik(), g2 = { lot: x.lt.no }, ad = `${String(lotlu)} ${String(adet)} ${String(oteki)}`;
      if (oteki > 0) { await t.adimaBasla(x.b, 10); await t.adimaSay(x.b, 10, oteki); }
      await kapandi(k, g, (await ac(k, g, { sec: t.isli(3) })).surum, HURDA);
      const { surum } = await ac(k2, g2);
      const serbest = Math.max(0, 5 - adet);
      assert.equal(await ret(x, adet), String(5 - serbest), ad);
      await kapandi(k2, g2, surum, BIRAK);
      assert.deepEqual(await islenen(x), [serbest + oteki, 0, 8 - serbest], ad);
    }
  });
  test('kayda geri dönen parça "Hurda" ile kapanınca yalnız o kadar tutulur', async () => {
    for (const lotlu of IKI_AYAR) {
      const x = await kur(lotlu), k = kimlik(), g = { lot: x.lt.no, miktar: 3 }, { surum } = await ac(k, g, { sec: t.isli(3) });
      await ret(x, 8);
      assert.deepEqual(await kabul(x, 3), { serbest: '0', uyari: LOT_REDDI_NCR_LOT }, String(lotlu));
      await kapandi(k, g, surum, HURDA);
      assert.deepEqual(await islenen(x), [0, 0, 8], String(lotlu));
      assert.equal((await kabul(x, 5)).serbest, '5', String(lotlu));
      assert.deepEqual(await islenen(x), [5, 0, 3], String(lotlu));
    }
  });
  test('uygunsuzluğun tuttuğu parçadan yalnız serbest ayrılan ve yolda olmayan, yalnız bu işin parçası reddedilir', async () => {
    for (const lotlu of IKI_AYAR) for (const hal of ['bekleyen', 'yolda', 'öteki iş']) {
      const ad = `${String(lotlu)} ${hal}`, x = await kur(lotlu, hal === 'öteki iş' ? 10 : 0), g = { lot: x.lt.no };
      if (hal === 'öteki iş') { await t.adimaBasla(x.b, 10); await t.adimaSay(x.b, 10, 5); }
      if (hal === 'bekleyen') {
        const kisi = await kisiId();
        await t.tx((db) => kaliteDegistir(db, kisi, { malzemeId: x.hm, konumId: x.a.ist.konum, partiId: x.ul.parti, statuId: t.statu.get(10)!, kaynak: 'serbest', hedef: 'karar_bekliyor', miktar: 3000n, uretimEmriId: null, aciklama: 'ORN' }));
      }
      await ac(kimlik(), g);
      if (hal === 'yolda') {
        await t.olur(t.istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: x.hm, miktar: '3', statuId: t.statu.get(10), partiId: x.ul.parti, kaliteDurumu: 'red', kaynak: { konumId: x.a.ist.konum }, hedef: { istasyonId: t.yer.depo.id }, uretimEmriId: x.a.id, not: null, kaynakKimligi: `ORN-${ad}` }));
      }
      assert.equal(await ret(x, 13), hal === 'öteki iş' ? '8' : '5', ad);
    }
  });
  test('"Hurda" ile kapanan kaydın parçasını hatalı parça kararı da serbest bırakmaz, nedeni söylenir', async () => {
    for (const lotlu of IKI_AYAR) {
      const x = await kur(lotlu), k = kimlik(), g = { lot: x.lt.no }, { surum } = await ac(k, g), y = await t.kisi('yonetici');
      await ret(x, 8);
      await kapandi(k, g, surum, HURDA);
      await t.adimaBasla(x.a, 20);
      const { kayitId } = await t.olur(t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(x.a.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 3, isEmriId: await t.isEmriNo(x.a.id, 20) }));
      const sonuc = await t.tx((db) => hataliKarariVer(db, y, kayitId, { karar: 'kabul', not: 'ORN not', ncrKimlik: null }));
      // Lot akışında ayrılan parça kendi lotuna geçer; orada kararın kendi iletisi çıkar.
      if (lotlu) assert.match(sonuc.uyari ?? '', /ayırt edilemedi/); else assert.equal(sonuc.uyari, LOT_REDDI_HURDA);
      assert.equal((await islenen(x))[0], 0, String(lotlu));
    }
  });
  // Lot akışı açıkken ayrılan parça kendi lotuna geçer ve kararın kendi iletisiyle kırmızı kalır; dönüş yalnız kapalıyken görülür.
  test('kayıt açıkken reddedilen parça hatalı ayrılıp şartlı kabul edilirse kayda şartlı döner; "Kullan" onu şartlı bırakır, serbest değil', async () => {
    const x = await kur(false), k = kimlik(), g = { lot: x.lt.no }, { surum } = await ac(k, g), y = await t.kisi('yonetici');
    assert.equal(await ret(x, 8), '8');
    await t.adimaBasla(x.a, 20);
    const { kayitId } = await t.olur(t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(x.a.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 3, isEmriId: await t.isEmriNo(x.a.id, 20) }));
    assert.equal((await t.tx((db) => hataliKarariVer(db, y, kayitId, { karar: 'sartli_kabul', not: 'ORN not', ncrKimlik: null }))).uyari, LOT_REDDI_NCR);
    assert.deepEqual(await islenen(x), [0, 0, 8], 'kayıt sürerken kırmızı');
    await kapandi(k, g, surum, BIRAK);
    assert.deepEqual(await islenen(x), [0, 0, 5]);
    assert.equal((await t.o().vt.tek<{ m: number }>("SELECT sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'sartli'", [x.hm]))!.m, 3);
  });
  test('numune reddi: parçası uygunsuzluktayken de yazılır, kapanışta kırmızı kalır; yoldaki numune bugünkü gibi reddedilir', async () => {
    for (const lotlu of IKI_AYAR) for (const yolda of [false, true]) {
      const x = await kur(lotlu), k = kimlik(), g = { lot: x.lt.no }, kaynakKimligi = `ORN-${k}`, kisi = await kisiId(), isEmriId = await t.isEmriNo(x.a.id, 10), ad = `${String(lotlu)} ${String(yolda)}`;
      const n = await t.tx((db) => numuneTeslimi(db, { uretimEmriId: x.a.id, isEmriId, istasyonId: x.a.ist.id, kisiId: kisi, adet: 1, kaynakKimligi, hedefIstasyonId: t.yer.depo.id }));
      assert.ok('teslim' in n, JSON.stringify(n));
      const teslim = (await t.o().vt.tek<{ id: number; surum: number }>('SELECT id::int, surum FROM stok_teslim WHERE id = $1', [n.teslim.id]))!;
      if (!yolda) await t.teslimAl(teslim, 1);
      const { surum } = await ac(k, g), reddet = () => t.tx((db) => numuneKarariYansit(db, { kaynakKimligi, karar: 'ret', kisiId: kisi }));
      assert.deepEqual(await reddet(), { red: '1' }, ad);
      assert.deepEqual(await reddet(), { red: '0' }, `${ad}: ikinci kez yazılmaz`);
      assert.deepEqual(await islenen(x), [0, 0, 8], ad);
      await kapandi(k, g, surum, BIRAK);
      assert.deepEqual(await islenen(x), [7, 0, 1], ad);
    }
  });
  test('numune reddi, aynı yerdeki öteki işin uygunsuzluktaki numunesini almaz', async () => {
    const x = await kur(false, 10), k = kimlik(), g = { emir: await t.emirNo(x.b.id), miktar: 5 }, kisi = await kisiId();
    await t.adimaBasla(x.b, 10);
    await t.adimaSay(x.b, 10, 5);
    for (const e of [x.a, x.b]) {
      const n = await t.tx(async (db) => numuneTeslimi(db, { uretimEmriId: e.id, isEmriId: await t.isEmriNo(e.id, 10), istasyonId: e.ist.id, kisiId: kisi, adet: 1, kaynakKimligi: `ORN-${k}-${String(e.id)}`, hedefIstasyonId: t.yer.depo.id }));
      assert.ok('teslim' in n, JSON.stringify(n));
      await t.teslimAl((await t.o().vt.tek<{ id: number; surum: number }>('SELECT id::int, surum FROM stok_teslim WHERE id = $1', [n.teslim.id]))!, 1);
    }
    await ac(k, g, { sec: (s) => s.satirlar.filter((y) => y.hal === 'serbest' && y.parca.endsWith(' bitmiş')).map((y) => ({ anahtar: y.anahtar, miktar: y.enCok })) });
    await t.olur(t.istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: x.hm, miktar: '1', statuId: t.statu.get(10), partiId: x.ul.parti, kaliteDurumu: 'serbest', kaynak: { konumId: t.yer.depo.konum }, hedef: { istasyonId: x.a.ist.id }, uretimEmriId: x.a.id, not: null, kaynakKimligi: `ORN-${k}-geri` }));
    assert.deepEqual(await t.tx((db) => numuneKarariYansit(db, { kaynakKimligi: `ORN-${k}-${String(x.a.id)}`, karar: 'ret', kisiId: kisi })), { atlandi: 'Numunenin parçası teslim edildiği yerde serbest değil; ret stoğa yazılmadı.' });
    assert.deepEqual(await islenen(x), [8, 0, 5]);
  });
  test('numune reddi, serbest duran parçaya yettiyse uygunsuzluğun tuttuğuna uzanmaz', async () => {
    const x = await kur(false), k = kimlik(), g = { lot: x.lt.no, miktar: 1 }, kisi = await kisiId(), isEmriId = await t.isEmriNo(x.a.id, 10);
    for (const no of [1, 2]) {
      const n = await t.tx((db) => numuneTeslimi(db, { uretimEmriId: x.a.id, isEmriId, istasyonId: x.a.ist.id, kisiId: kisi, adet: 1, kaynakKimligi: `ORN-${k}-${String(no)}`, hedefIstasyonId: t.yer.depo.id }));
      assert.ok('teslim' in n, JSON.stringify(n));
      await t.teslimAl((await t.o().vt.tek<{ id: number; surum: number }>('SELECT id::int, surum FROM stok_teslim WHERE id = $1', [n.teslim.id]))!, 1);
    }
    const depoda = () => t.o().vt.sorgu('SELECT kalite_durumu AS k, miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT NULL AND miktar > 0 ORDER BY 1', [x.hm, t.yer.depo.konum]);
    const { surum } = await ac(k, g, { sec: (s) => s.satirlar.filter((y) => y.anahtar.startsWith(`${String(x.ul.parti)}|${String(t.yer.depo.konum)}|${String(t.statu.get(10))}|`)).map((y) => ({ anahtar: y.anahtar, miktar: '1' })) });
    assert.deepEqual(await depoda(), [{ k: 'red', m: 1 }, { k: 'serbest', m: 1 }]);
    assert.deepEqual(await t.tx((db) => numuneKarariYansit(db, { kaynakKimligi: `ORN-${k}-1`, karar: 'ret', kisiId: kisi })), { red: '1' });
    await kapandi(k, g, surum, BIRAK);
    assert.deepEqual(await depoda(), [{ k: 'red', m: 1 }, { k: 'serbest', m: 1 }]);
  });
  // Ölçü, parçaları tek tek tutan küçük bir modeldir; ürünün hesabı kullanılmaz. Parça retli mi, retli olurken hangi kayıttan çekildi (cekili), hangi açık
  // kayıtlarda ve "Hurda" ile kapanmış bir kayıtta mı. Miktarsız kayıt lotun hepsini, 3'lük kayıt serbest üçünü alır.
  interface Parca { retli: boolean; cekili: string | null; kayitlar: Set<string>; hurda: boolean }
  const serbestMi = (p: Parca): boolean => !p.retli && !p.hurda && p.kayitlar.size === 0;
  for (const enCok of [1, 2]) {
    test(`rastgele sıra, en çok ${String(enCok)} açık kayıt: aç, kapat, lotu reddet, yeniden kabul et; iki ayarda da serbest adet modeldeki gibi`, async () => {
      for (let tohum = 1; tohum <= 12; tohum += 1) for (const lotlu of IKI_AYAR) {
        let z = tohum * 7919 + enCok;
        const sec = (n: number): number => { z = (z * 48271) % 2147483647; return z % n; };
        const x = await kur(lotlu), redler: string[] = [], olaylar: string[] = [];
        const parcalar = Array.from({ length: 8 }, (): Parca => ({ retli: false, cekili: null, kayitlar: new Set(), hurda: false }));
        const aciklar: { k: string; g: { lot: string; miktar?: number }; surum: number }[] = [];
        const say = (f: (p: Parca) => boolean): number => parcalar.filter(f).length;
        const ad = (): string => `${String(tohum)} ${String(lotlu)}: ${olaylar.join(', ')}`;
        for (let i = 0; i < 9; i += 1) {
          const olay = sec(4), n = 1 + sec(8);
          if (olay === 0 && aciklar.length < enCok && aciklar.every((a) => a.g.miktar === undefined)) {
            const az = aciklar.length === 0 && say(serbestMi) >= 3 && sec(2) === 0, k = kimlik(), g = az ? { lot: x.lt.no, miktar: 3 } : { lot: x.lt.no };
            olaylar.push(az ? 'aç 3' : 'aç');
            aciklar.push({ k, g, surum: (await ac(k, g, az ? { sec: t.isli(3) } : {})).surum });
            for (const p of az ? parcalar.filter(serbestMi).slice(0, 3) : parcalar) p.kayitlar.add(k);
          } else if (olay === 1 && aciklar.length > 0) {
            const [a] = aciklar.splice(sec(aciklar.length), 1), mrb = [BIRAK, YENIDEN, HURDA][sec(3)]!;
            olaylar.push(`kapat ${a!.k} ${mrb}`);
            await kapandi(a!.k, a!.g, a!.surum, mrb);
            for (const p of parcalar.filter((q) => q.kayitlar.has(a!.k))) { p.kayitlar.delete(a!.k); p.hurda ||= mrb === HURDA; }
          } else if (olay === 2) {
            olaylar.push(`ret ${String(n)}`);
            redler.push(`ORN-R${String(i)}`);
            const alinan = [...parcalar.filter(serbestMi), ...parcalar.filter((p) => !p.retli && !p.hurda && p.kayitlar.size > 0)].slice(0, n);
            // Ayırdığı parçayı ikinci kayıt "Hurda" ile kapattıysa ilk kaydın payı redde sayılabilir; o parça zaten kırmızı kalır.
            const reddedilen = Number(await ret(x, n, redler.at(-1))), fazla = reddedilen - alinan.length;
            assert.ok(fazla >= 0 && fazla <= (enCok === 1 ? 0 : say((p) => p.hurda)), `${ad()}; reddedilen ${String(reddedilen)}`);
            for (const p of alinan) { p.retli = true; p.cekili = [...p.kayitlar][0] ?? null; }
          } else if (olay === 3 && redler.length > 0) {
            olaylar.push(`kabul ${String(n)}`);
            // Açık kaydın parçası lotta dururken lotun reddi kalkmaz; yalnız kayıttayken reddedilenin reddi kalkar, o da kayda döner.
            const tutar = say((p) => p.kayitlar.size > 0) > 0, donen = parcalar.filter((p) => p.retli && !p.hurda && (!tutar || (p.cekili !== null && p.kayitlar.has(p.cekili)))).slice(0, n);
            for (const p of donen) { p.retli = false; p.cekili = null; }
            assert.equal(Number((await kabul(x, n, redler)).serbest), tutar ? 0 : donen.length, ad());
          }
          assert.deepEqual(await islenen(x), [say(serbestMi), 0, 8 - say(serbestMi)], ad());
        }
      }
    });
  }
});
