// 5383, 5565: uygunsuzluk ile kalitenin lot ya da numune reddi aynı parçada. Reddedilen parça uygunsuzluk kapanınca serbest kalmaz; "Hurda" gibi
// bırakmayan kararla kapanan kaydın parçası, reddedilen lot yeniden sunulup kabul edilince de serbest kalmaz. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import type { EtkilenenSecim, EtkilenenSoru } from './etkilenen-cevap-ortak.test.ts';
import { numuneKarariYansit, numuneTeslimi } from './servis.ts';
import { LOT_REDDI_HURDA_LOT, LOT_REDDI_NCR_LOT } from './servis/lot-reddi.ts';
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
        assert.deepEqual(await kabul(x, 8), { serbest: '0', uyari: LOT_REDDI_NCR_LOT }, `${ad}: kayıt açıkken`);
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
  // Ölçü, parçaları sayan küçük bir modeldir; ürünün hesabı kullanılmaz. serbest; kayitta: açık kaydın tuttuğu; retli; ikisi: hem retli hem açık kayıtta;
  // hurda: "Hurda" ile kapanmış kaydın parçası; ret onu da sayabilir, kabul serbest bırakmaz.
  test('rastgele sıra: kayıt aç, kapat, lotu reddet, yeniden kabul et; iki ayarda da serbest adet modeldeki gibi', async () => {
    const TOHUMLAR = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
    for (const tohum of TOHUMLAR) for (const lotlu of IKI_AYAR) {
      let z = tohum * 7919;
      const sec = (n: number): number => { z = (z * 48271) % 2147483647; return z % n; };
      const x = await kur(lotlu), m = { serbest: 8, kayitta: 0, retli: 0, ikisi: 0, hurda: 0 }, redler: string[] = [], olaylar: string[] = [];
      let acik: { k: string; g: { lot: string; miktar?: number }; surum: number } | null = null;
      for (let i = 0; i < 9; i += 1) {
        const olay = sec(4), n = 1 + sec(8);
        if (olay === 0 && acik === null) {
          const az = m.serbest >= 3 && sec(2) === 0, k = kimlik(), g = az ? { lot: x.lt.no, miktar: 3 } : { lot: x.lt.no };
          olaylar.push(az ? 'aç 3' : 'aç');
          acik = { k, g, surum: (await ac(k, g, az ? { sec: t.isli(3) } : {})).surum };
          const giren = az ? 3 : m.serbest;
          m.serbest -= giren; m.kayitta += giren;
          if (!az) { m.ikisi += m.retli; m.retli = 0; }
        } else if (olay === 1 && acik !== null) {
          const mrb = [BIRAK, YENIDEN, HURDA][sec(3)]!;
          olaylar.push(`kapat ${mrb}`);
          await kapandi(acik.k, acik.g, acik.surum, mrb);
          if (mrb === HURDA) m.hurda += m.kayitta + m.ikisi; else { m.serbest += m.kayitta; m.retli += m.ikisi; }
          acik = null; m.kayitta = 0; m.ikisi = 0;
        } else if (olay === 2) {
          olaylar.push(`ret ${String(n)}`);
          redler.push(`ORN-R${String(i)}`);
          const serbestten = Math.min(n, m.serbest), kayittan = Math.min(n - serbestten, m.kayitta);
          const reddedilen = Number(await ret(x, n, redler.at(-1))), fazla = reddedilen - serbestten - kayittan;
          assert.ok(fazla >= 0 && fazla <= m.hurda, `${String(tohum)} ${String(lotlu)}: ${olaylar.join(', ')}; reddedilen ${String(reddedilen)}`);
          m.serbest -= serbestten; m.retli += serbestten; m.kayitta -= kayittan; m.ikisi += kayittan;
        } else if (olay === 3 && redler.length > 0) {
          olaylar.push(`kabul ${String(n)}`);
          // Açık kaydın parçası lotta dururken lotun reddi kalkmaz.
          const donen = m.kayitta + m.ikisi > 0 ? 0 : Math.min(n, m.retli);
          assert.equal(Number((await kabul(x, n, redler)).serbest), donen, `${String(tohum)} ${String(lotlu)}: ${olaylar.join(', ')}`);
          m.retli -= donen; m.serbest += donen;
        }
        assert.deepEqual(await islenen(x), [m.serbest, 0, 8 - m.serbest], `${String(tohum)} ${String(lotlu)}: ${olaylar.join(', ')}`);
      }
    }
  });
});
