import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kmEtkilenenSorusu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { ilkSatirlar } from './etkilenen-cevap-ortak.test.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';
import { reworkuOnayla } from '../../test-ortak.ts';

// 5414: "Yeniden işle" ile kapanan uygunsuzluğun parçası. Y numaraları kabul satırlarıdır. Lot 40 adettir; gösterim [serbest, bekleyen, kırmızı].
describe('5414: yeniden işlenen parça (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = uygunsuzlukKarariOrtami('yeniden_isle');
  const { ac, alindi, ayir, basla, bekler, emirAc, gonder, ilkParca, istek, kapanisSorusu, kapat, kapatmayiDene, lotNo, o, olur, op10, say, yeniFreze } = t;
  const YENIDEN = 'Yeniden işle', TAMIR = 'Tamir (müşteri onaylı)', YOL = 'Kontrolü geçince bu lota yeni uygunsuzluk açıp "Yeniden işle" ile kapatın.';
  let sira = 0;
  const kimlik = (): string => `orn-yi-${String(++sira)}`;
  const kalite = async (parti: number): Promise<number[]> => {
    const l = await o().vt.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE parti_id = $1 GROUP BY 1', [parti]);
    return ['serbest', 'karar_bekliyor', 'red'].map((q) => l.find((x) => x.q === q)?.m ?? 0);
  };
  const lot = async (): Promise<number> => { await yeniFreze(); return (await emirAc(20)).parti; };
  const adetle = (k: string, mrb: string, parti: number, adet: number): Promise<string> => kapat(k, mrb, [{ partiId: parti, miktar: String(adet) }]);
  // 5414'ten önce kapanmış kayıt: adedi hiç sorulmamış, parçası kırmızı kalmıştır.
  const eskidenKapanmis = async (parti: number, adet: number): Promise<string> => { const a = kimlik(); await ac(a, parti, adet); await adetle(a, YENIDEN, parti, 0); return a; };

  test('Y1: kapanış kontrolü geçen adedi sorar, boş gelir; yazılan serbest kalır, kalanın yolu söylenir', async () => {
    for (const [adet, beklenen] of [[4, [40, 0, 0]], [3, [39, 0, 1]], [0, [36, 0, 4]]] as const) {
      const parti = await lot(), a = kimlik();
      await ac(a, parti, 4);
      const sorulan = await kapanisSorusu(a, YENIDEN);
      assert.deepEqual(sorulan.map((p) => [p.partiId, p.redMiktar, p.onerilen]), [[parti, '4', '']]);
      assert.deepEqual(await kalite(parti), [36, 0, 4], 'adedi yazılmadan kapanmaz');
      if (adet > 0) {
        const c = await kapatmayiDene(a, YENIDEN, [{ partiId: parti, miktar: String(adet) }], '');
        assert.equal(c.durum, 400);
        assert.match(c.govde.mesaj ?? '', /ne ile kontrol edildiğini/);
        assert.deepEqual(await kalite(parti), [36, 0, 4]);
      }
      const c = await kapatmayiDene(a, YENIDEN, [{ partiId: parti, miktar: String(adet) }], adet > 0 ? 'ORN-VIR-1' : '');
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(c.govde.uyari ?? '', adet === 4 ? '' : `Lot ${await lotNo(parti)}: ${String(4 - adet)} adet bırakılmadı, kırmızı kaldı. ${YOL}`);
      assert.deepEqual(await kalite(parti), beklenen);
    }
  });

  test('Y2: eskiden kapanmış kaydın parçasını lota açılan yeni kayıt, adedi boş, "Yeniden işle"de de "Tamir"de de sorar', async () => {
    for (const mrb of [YENIDEN, TAMIR]) {
      const parti = await lot(), a = await eskidenKapanmis(parti, 4), b = kimlik();
      await ac(b, parti, 1);
      const [s] = await kapanisSorusu(b, mrb);
      assert.deepEqual([s?.redMiktar, s?.onerilen], ['5', '']);
      assert.ok(s?.notlar?.includes(`4 adet ${a} (${YENIDEN}) ile ayrılmış; kontrolü geçtiyse yazın.`), JSON.stringify(s));
      await adetle(b, mrb, parti, 5);
      assert.deepEqual(await kalite(parti), [40, 0, 0]);
    }
  });

  test('Y3: ikinci kaydın sağlamı da kilitlediği lotta en çok 40 yazılır; toplam ipucunda, kalan uyarıda', async () => {
    for (const adet of [40, 36, 4]) {
      const parti = await lot(), b = kimlik();
      await eskidenKapanmis(parti, 4);
      await ac(b, parti);
      assert.deepEqual(await kalite(parti), [0, 0, 40]);
      const [s] = await kapanisSorusu(b, TAMIR);
      assert.deepEqual([s?.redMiktar, s?.onerilen], ['40', '']);
      assert.ok(s?.notlar?.some((n) => n.includes('36 sağlam + kontrolü geçeni yazın; hepsi geçtiyse 40.')), JSON.stringify(s));
      const uyari = await adetle(b, TAMIR, parti, adet);
      assert.deepEqual(await kalite(parti), [adet, 0, 40 - adet]);
      assert.equal(uyari.includes(`${String(40 - adet)} adet bırakılmadı, kırmızı kaldı.`), adet !== 40, uyari);
    }
  });

  test('Y4: karardan önce ve sonra bu malzemeden sayılan ürün, adedi boş, ikisi de bırakılabilir', async () => {
    await yeniFreze();
    const e = await emirAc(20), a = kimlik(), b = kimlik();
    await ac(a, e.parti);
    await basla(e.id);
    await say(e.id, 5);
    await adetle(a, YENIDEN, e.parti, 0);
    await say(e.id, 2);
    assert.deepEqual(await kalite(e.parti), [0, 0, 40]);
    await ac(b, e.parti);
    assert.deepEqual((await kapanisSorusu(b, YENIDEN)).map((p) => [p.redMiktar, p.onerilen]), [['40', '']]);
    await adetle(b, YENIDEN, e.parti, 40);
    assert.deepEqual(await kalite(e.parti), [40, 0, 0]);
  });

  test('Y5: ilk parçada reddedilmiş parça "Yeniden işle" ile de bırakılmaz', async () => {
    await yeniFreze();
    const e = await emirAc(20), b = kimlik();
    await basla(e.id);
    await bekler(e, 2);
    await ilkParca(e, 'ret');
    assert.deepEqual(await kalite(e.parti), [38, 0, 2]);
    await ac(b, e.parti);
    assert.deepEqual((await kapanisSorusu(b, YENIDEN)).map((p) => p.redMiktar), ['38']);
    const uyari = await adetle(b, YENIDEN, e.parti, 38);
    assert.match(uyari, /2 adet .*kırmızı kaldı/);
    assert.deepEqual(await kalite(e.parti), [38, 0, 2]);
  });

  test('Y6: kararını bekleyen 2 yeniden bekler; sonra gelen ret onu kırmızı yapar, yeni kayıt onu sormaz', async () => {
    await yeniFreze();
    const e = await emirAc(20), a = kimlik(), b = kimlik();
    await basla(e.id);
    await bekler(e, 2);
    await ac(a, e.parti);
    assert.deepEqual(await kalite(e.parti), [0, 0, 40]);
    await adetle(a, YENIDEN, e.parti, 40);
    assert.deepEqual(await kalite(e.parti), [38, 2, 0]);
    await ilkParca(e, 'ret');
    assert.deepEqual(await kalite(e.parti), [38, 0, 2]);
    await ac(b, e.parti);
    assert.deepEqual((await kapanisSorusu(b, YENIDEN)).map((p) => p.redMiktar), ['38']);
  });

  test('Y8, Y11: Hurda ve İade sormaz; onların parçasını yeni kayıt da bırakmaz', async () => {
    for (const mrb of ['Hurda', 'Tedarikçiye iade']) {
      const parti = await lot(), a = kimlik(), b = kimlik(), c = kimlik();
      await ac(a, parti, 4);
      await adetle(a, YENIDEN, parti, 3);
      await ac(b, parti, 1);
      // Kalan 1 ile sağlamdan 1: ikinci kayıt yalnız kendi aldığını hurdaya ayırır.
      assert.deepEqual(await kapanisSorusu(b, mrb), []);
      assert.deepEqual(await kalite(parti), [38, 0, 2]);
      await ac(c, parti, 1);
      assert.deepEqual((await kapanisSorusu(c, TAMIR)).map((p) => [p.redMiktar, p.onerilen]), [['2', '']], 'A\'nın kalanı ile C\'nin parçası; B\'ninki sorulmaz');
    }
  });

  test('Y9: başka açık kayıt lotu tutuyorsa "Yeniden işle" adet sormaz; adedi o kapanırken sorulur, o "Hurda" ile kapanırsa parça kırmızı kalır', async () => {
    for (const mrb of [TAMIR, 'Hurda']) {
      const parti = await lot(), a = kimlik(), b = kimlik(), c = kimlik();
      await ac(a, parti, 4);
      await ac(b, parti);
      assert.match(await kapat(a, YENIDEN), new RegExp(`başka açık NCR tutuyor, adedi o kapanırken sorulur`));
      if (mrb === TAMIR) {
        assert.deepEqual((await kapanisSorusu(b, mrb)).map((p) => [p.redMiktar, p.onerilen]), [['40', '']]);
        await adetle(b, mrb, parti, 40);
        assert.deepEqual(await kalite(parti), [40, 0, 0]);
        continue;
      }
      // Miktarı boş kayıt lotun hepsini saydı: a'nın 4 parçası da hurdadır (5385).
      assert.equal(await kapat(b, mrb), '');
      await ac(c, parti);
      assert.deepEqual(await kapanisSorusu(c, YENIDEN), []);
      assert.deepEqual(await kalite(parti), [0, 0, 40]);
    }
  });

  test('Y7: hatalı parçanın kaydına kişi lot yazmış da olsa "Yeniden işle" adet sormaz; kararı kendi kaydındadır', async () => {
    await yeniFreze();
    const e = await emirAc(20), a = kimlik();
    await op10(e, 20); await alindi(await gonder(e, 20), 20); await basla(e.id);
    await say(e.id, 5);
    const { kayit } = await ayir(e.id, 2);
    await olur(istek('yonetici', 'POST', `/kalite-merkezi/hatali/${String(kayit)}/karar`, { karar: 'rework', ncrKimlik: a, ncrNo: a, ciddiyet: 'Minör', not: 'ORN not' }));
    await olur(reworkuOnayla(o().vt, Number(kayit), (yol, govde) => istek('yonetici', 'POST', yol, govde)));
    const kaydi = async () => (await o().vt.tek<{ govde: Record<string, unknown>; surum: number }>("SELECT govde, surum FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [a]))!;
    const once = await kaydi();
    assert.deepEqual([once.govde.mrb, once.govde.durum], [YENIDEN, 'Açık']);
    const yazilan = { govde: { ...once.govde, parcaNo: '', lot: await lotNo(e.parti) }, surum: once.surum };
    const soru = kmEtkilenenSorusu.parse((await istek<{ ayrinti: unknown }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${a}/yaz`, yazilan)).govde.ayrinti);
    await olur(istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${a}/yaz`, { ...yazilan, etkilenenParcalar: ilkSatirlar(soru.etkilenenParcalar) }));
    const ayrilan = await kalite(e.parti), { govde, surum } = await kaydi();
    assert.ok(ayrilan[2]! > 0, JSON.stringify(ayrilan));
    await olur(istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${a}/onayla`, { govde: { ...govde, durum: 'Kapalı' }, surum }));
    assert.deepEqual([await kalite(e.parti), (await kaydi()).govde.durum], [ayrilan, 'Kapalı']);
  });

  test('Y10: "Yeniden işle" ile bırakılan parça uygunluk belgesine sapma yazmaz, "Tamir" yazar', async () => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 2 });
    await op10(e, 20); await alindi(await gonder(e, 20), 20); await basla(e.id);
    await say(e.id, 5);
    const urun = (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE uretim_emri_id = $1 AND id <> $2', [e.id, e.parti]))!.id;
    const sapmalar = async (): Promise<string[]> =>
      (await olur(istek<{ icerik: { sapmalar: string[] } }>('yonetici', 'GET', `/kalite-merkezi/belge-kaydi/uygunluk/${String(e.id)}`))).icerik.sapmalar;
    for (const [mrb, beklenen] of [[YENIDEN, 0], [TAMIR, 1]] as const) {
      const a = kimlik();
      await ac(a, urun, 3, e);
      assert.deepEqual(await kalite(urun), [2, 0, 3]);
      await adetle(a, mrb, urun, 3);
      assert.deepEqual([await kalite(urun), (await sapmalar()).filter((x) => x.includes(a)).length], [[5, 0, 0], beklenen], mrb);
    }
  });
});
