import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, test } from 'node:test';
import type { OkutCozCevabi, SepetCevabi, SepetTeslimEtCevabi } from '#paylasilan/sozlesme/stok.ts';
import { LOT_YOLDA } from './kurallar.ts';
import { type Cevap, type Emir, sartliFasonOrtami } from './sartli-fason-ortak.test.ts';

// 5418, 5419: işlem görmüş parçanın karttaki sıradaki adımı ve depo sepeti. Rota OP 10 istasyon, OP 20 fason, OP 30 istasyon. Veriler uydurmadır (ORN-).
describe('işlem görmüş parça: karttaki sıradaki adım ve depo sepeti (gerçek PostgreSQL)', () => {
  const { o, ekle, istek, kisiler, emir, uretilen, firma, statu, oda, rafaKoy, denge, istasyon } = sartliFasonOrtami('stok_islenmis_sepet');
  let n = 0;
  const FASONA = /^Bu parça işlem gördü; .* Sırada OP 20 Adım 2 \(fason\): Depo işleri'nden gönderin\. Elinizdeki parça işlenmemişse .*$/;
  const alanAc = (): Promise<number> => ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-ISP-' || $1::int, 'sevkiyat' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [n += 1]);
  const koy = (e: Emir, konum: number, miktar: number, statu: number | null, parti = e.parti) => o().sahip.sorgu(
    "INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 'serbest', $5, now())", [e.malzeme, konum, parti, statu, miktar]);
  // Emrin numaralı lotu ve kendi partisi; stoğunu test koyar.
  const lotAc = async (): Promise<{ e: Emir; lot: number }> => {
    const e = await emir({ firma: await firma() });
    const lot = await ekle('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, 1, $2, $3, $4, 7) RETURNING id', [e.id, e.malzeme, kisiler.get('yonetici'), `ORN-UL-${String(n += 1)}`]);
    const parti = await ekle('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id, uretim_emri_id, refakat_partisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id::int', [e.malzeme, `ORN-LOT-${String(n)}`, kisiler.get('yonetici'), e.id, lot]);
    return { e: { ...e, parti }, lot };
  };
  // OP 10'u biten 7 parça (17,5 birim) rafta; istasyonda hammadde kalmaz.
  const raftaki = async (yer?: number): Promise<{ e: Emir; raf: number }> => {
    const [e, raf] = [await uretilen({ firma: await firma(), lotAdedi: 7 }, 7, 0), yer ?? await oda()];
    await rafaKoy(e, raf, 7, 'serbest');
    return { e, raf };
  };
  const at = (e: Pick<Emir, 'malzeme' | 'parti'>, konum: number, miktar: string, ek: object = {}): Promise<Cevap<SepetCevabi>> =>
    istek('yonetici', 'POST', '/stok/sepet/satir-ekle', { malzemeId: e.malzeme, miktar, kaynakKonumId: konum, partiId: e.parti, ...ek });
  const sepetim = async () => (await istek<SepetCevabi>('yonetici', 'GET', '/stok/sepet')).govde.satirlar;
  const birak = (satirlar: { satirId: number; hedef: object }[]) => istek<SepetTeslimEtCevabi>('yonetici', 'POST', '/stok/sepet/gonder', { satirlar, kaynakKimligi: randomUUID() });
  beforeEach(async () => { await o().sahip.sorgu('DELETE FROM stok_sepet_satiri'); });
  // Düzeltmeden önce sepete girmiş satır.
  const eskiSatir = (e: Emir, konum: number, miktar: string): Promise<number> =>
    ekle('INSERT INTO stok_sepet_satiri (kisi_id, malzeme_id, kaynak_konum_id, parti_id, miktar) VALUES ($1, $2, $3, $4, $5) RETURNING id', [kisiler.get('yonetici'), e.malzeme, konum, e.parti, miktar]);
  const bakiyeler = (malzeme: number) => o().vt.sorgu('SELECT konum_id, statu_id, miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 ORDER BY 1, 2', [malzeme]);

  for (const yer of ['raf', 'sevkiyat alanı'] as const) {
    test(`5419 kabul 1: OP 10'u biten parça (${yer}) sepete girmez, neden sıradaki adımı söyler`, async () => {
      const [{ e, lot }, konum] = [await lotAc(), await (yer === 'raf' ? oda() : alanAc())];
      await koy(e, konum, 17.5, e.statu);
      for (const ek of [{}, { refakatPartisiId: lot }]) {
        const c = await at(e, konum, '5', ek);
        assert.equal(c.durum, 400, JSON.stringify(c.govde));
        assert.match(c.govde.mesaj ?? '', FASONA);
      }
      assert.deepEqual(await sepetim(), []);
    });
  }

  test('5419 kabul 2: fasonu biten parçada sıradaki istasyon adımı ve Teslim et', async () => {
    const [{ e }, raf] = [await lotAc(), await oda()];
    await koy(e, raf, 17.5, statu.get(20)!);
    const c = await at(e, raf, '5');
    assert.equal(c.durum, 400, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /Sırada OP 30 Adım 3: kartını okutup Teslim et ile gönderin\. Elinizdeki parça işlenmemişse .*$/);
  });

  test('5419 kabul 3: emri bilinmeyen lotta adım uydurulmaz', async () => {
    const { e, raf } = await raftaki();
    const c = await at(e, raf, '5');
    assert.equal(c.durum, 400);
    assert.match(c.govde.mesaj ?? '', /^Bu parça işlem gördü; [^:]*İşlem görmüş parçanın kartını okutup Teslim et ile gönderin\. Elinizdeki parça işlenmemişse .*$/);
  });

  test('5419 kabul 4 ve 6: karışık gözde yalnız işlenmemiş kadarı girer ve gider; takılı satır ötekini durdurmaz', async () => {
    const { e, raf } = await raftaki();
    await koy(e, raf, 10, null);
    const c = await at(e, raf, '20');
    assert.deepEqual([c.durum, c.govde.satirlar?.map((s) => Number(s.miktar))], [200, [10]], JSON.stringify(c.govde));
    const { e: b } = await lotAc();
    await koy(b, raf, 17.5, b.statu);
    const eski = await eskiSatir(b, raf, '5');
    const ist = await istasyon('talasli');
    const g = await birak([{ satirId: eski, hedef: { istasyonId: ist.id } }, { satirId: c.govde.satirlar[0]!.id, hedef: { istasyonId: ist.id } }]);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual([g.govde.teslimler.map((t) => t.satirId), g.govde.kalanlar.map((k) => k.satirId)], [[c.govde.satirlar[0]!.id], [eski]]);
    assert.match(g.govde.kalanlar[0]!.neden, /^Bu parça işlem gördü;/);
    assert.deepEqual((await sepetim()).map((s) => s.id), [eski]);
  });

  test('5419 kabul 5: eksi onayı işlem görmüş parçayı işlenmemiş yazmaz (sepetten Taşı ve Stoktan düş, tek satır taşıma ve çıkış)', async () => {
    const [{ e, raf }, hedef] = [await raftaki(), await oda()];
    const once = await bakiyeler(e.malzeme);
    await eskiSatir(e, raf, '5');
    const ortak = { malzemeId: e.malzeme, partiId: e.parti, miktar: '5' };
    for (const eksiOnay of [false, true]) {
      for (const [yol, govde] of [
        ['/stok/sepet/teslim-et', { hedefKonumId: hedef }], ['/stok/sepet/stoktan-dus', { cikisNedeni: 'diger' }],
        ['/stok/tasima', { ...ortak, kaynakKonumId: raf, hedefKonumId: hedef }], ['/stok/cikis', { ...ortak, konumId: raf, cikisNedeni: 'diger', aciklama: 'ORN' }],
      ] as const) {
        const c = await istek('yonetici', 'POST', yol, { ...govde, eksiOnay });
        assert.deepEqual([yol, c.durum], [yol, 400], JSON.stringify(c.govde));
        assert.match(c.govde.mesaj ?? '', /^Bu parça işlem gördü;/);
        assert.equal(/gönderin/.test(c.govde.mesaj ?? ''), !/cikis|dus/.test(yol), 'çıkışta gönderme yolu yazılmaz');
      }
    }
    assert.deepEqual(await bakiyeler(e.malzeme), once);
    await denge();
  });

  test('5419 G1: işlenmemişi az olan yerde de eksi onayı işlem görmüş parçayı işlenmemiş yazmaz', async () => {
    const [{ e, raf }, hedef] = [await raftaki(), await oda()];
    // 5 işlenmemiş, 17,5 işlem görmüş; sepet satırı 7.
    await koy(e, raf, 5, null);
    const once = await bakiyeler(e.malzeme);
    await eskiSatir(e, raf, '7');
    const ortak = { malzemeId: e.malzeme, partiId: e.parti, miktar: '7', eksiOnay: true };
    for (const [yol, govde] of [
      ['/stok/sepet/teslim-et', { hedefKonumId: hedef, eksiOnay: true }], ['/stok/tasima', { ...ortak, kaynakKonumId: raf, hedefKonumId: hedef }],
      ['/stok/cikis', { ...ortak, konumId: raf, cikisNedeni: 'diger', aciklama: 'ORN' }],
    ] as const) {
      const c = await istek('yonetici', 'POST', yol, govde);
      assert.deepEqual([yol, c.durum], [yol, 400], JSON.stringify(c.govde));
      assert.match(c.govde.mesaj ?? '', /^Burada 5 işlenmemiş var, gerisi işlem gördü; miktarı azaltın\./);
    }
    assert.deepEqual(await bakiyeler(e.malzeme), once);
    const azi = await istek('yonetici', 'POST', '/stok/tasima', { ...ortak, miktar: '5', eksiOnay: false, kaynakKonumId: raf, hedefKonumId: hedef });
    assert.equal(azi.durum, 200, JSON.stringify(azi.govde));
  });

  test('5419 G2: yeri seçilmemiş satır, depoda işlem görmüş parça dururken eksiye yazılmaz', async () => {
    const { e, raf } = await raftaki();
    const hedef = await oda();
    const once = await bakiyeler(e.malzeme);
    assert.equal((await istek('yonetici', 'POST', '/stok/sepet/satir-ekle', { malzemeId: e.malzeme, miktar: '5' })).durum, 200);
    const kod = (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [raf]))!.kod;
    for (const [yol, govde] of [['/stok/sepet/teslim-et', { hedefKonumId: hedef }], ['/stok/sepet/stoktan-dus', { cikisNedeni: 'diger' }]] as const) {
      const c = await istek('yonetici', 'POST', yol, { ...govde, eksiOnay: true });
      assert.equal(c.durum, 400, JSON.stringify(c.govde));
      assert.ok(c.govde.mesaj?.includes(`${kod} yerindeki parça işlem gördü`), c.govde.mesaj);
    }
    assert.deepEqual(await bakiyeler(e.malzeme), once);
    await denge();
  });

  test('5419 G2: istasyondaki işlem görmüş parça yeri seçilmemiş satırın eksi onayını engellemez', async () => {
    const hedef = await oda();
    const b = await emir({ firma: await firma() });
    // Emirlerin hammaddesi ortaktır: önceki denemelerin raftaki parçası kalkar.
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [b.malzeme]);
    await koy(b, b.ist.konum, 17.5, b.statu, await ekle('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id::int', [b.malzeme, `ORN-LOT-${String(n += 1)}`, kisiler.get('yonetici')]));
    assert.equal((await istek('yonetici', 'POST', '/stok/sepet/satir-ekle', { malzemeId: b.malzeme, miktar: '5' })).durum, 200);
    const t = await istek('yonetici', 'POST', '/stok/sepet/teslim-et', { hedefKonumId: hedef, eksiOnay: true });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
  });

  test('5419 Ş1: istasyonda eksi onayı partisiz stokta bugünkü gibi sürer, partili stokta işlem görmüş parça reddedilir', async () => {
    const [b, hedef] = [await emir({ firma: await firma() }), await oda()];
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [b.malzeme]);
    const tasi = (partiId: number | null) => istek('yonetici', 'POST', '/stok/tasima', { malzemeId: b.malzeme, partiId, miktar: '5', kaynakKonumId: b.ist.konum, hedefKonumId: hedef, eksiOnay: true });
    const parti = await ekle('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id::int', [b.malzeme, `ORN-LOT-${String(n += 1)}`, kisiler.get('yonetici')]);
    await koy(b, b.ist.konum, 17.5, b.statu, parti);
    const partili = await tasi(parti);
    assert.equal(partili.durum, 400, JSON.stringify(partili.govde));
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, NULL, $3, 'serbest', 17.5, now())", [b.malzeme, b.ist.konum, b.statu]);
    const partisiz = await tasi(null);
    assert.equal(partisiz.durum, 200, JSON.stringify(partisiz.govde));
  });

  test('5419 E1: işlenmemişin tamamı yoldaysa neden yoldaki lottur, işlem görmüş parça değil', async () => {
    const { e, raf } = await raftaki();
    await koy(e, raf, 5, null);
    const g = await istek('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.malzeme, miktar: '5', statuId: null, partiId: e.parti, kaynak: { konumId: raf }, hedef: { konumId: await oda() }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const c = await at(e, raf, '5');
    assert.deepEqual([c.durum, c.govde.mesaj], [400, LOT_YOLDA]);
  });

  test('5418/5419 E2: emre katılmış kolun lotunda okutma ve sepet katıldığı emrin aynı adımını söyler', async () => {
    const [{ e, lot }, ana, yer] = [await lotAc(), await emir({ firma: await firma() }), await oda()];
    // Kolda sıradaki OP 20; katıldığı emirde OP 20 yok, sıradaki OP 30.
    await o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [ana.id]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [e.id, ana.id]);
    await koy(e, yer, 17.5, e.statu);
    const s = await at(e, yer, '5');
    assert.equal(s.durum, 400);
    assert.match(s.govde.mesaj ?? '', /Sırada OP 30 Adım 3: kartını okutup/);
    const c = await istek<OkutCozCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(`RP:${String(lot)}`)}`);
    const ist = (await o().vt.tek<{ ad: string }>('SELECT s.ad FROM uretim_emirleri_is_emri i JOIN makine m ON m.id = i.makine_id JOIN istasyon s ON s.id = m.istasyon_id WHERE i.id = $1', [ana.op30]))!.ad;
    assert.equal(c.govde.tur === 'malzeme' ? c.govde.lotSecenekleri?.teslimEt.metin : JSON.stringify(c.govde), `Sıradaki: ${ist}`);
  });

  test('5419 E3: işlem görmüş parça yalnız başka yerde ya da başka lottayken eksi onayı bugünkü gibi geçer', async () => {
    const [{ e }, bos, hedef] = [await raftaki(), await oda(), await oda()];
    const parti = await ekle('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id::int', [e.malzeme, `ORN-LOT-${String(n += 1)}`, kisiler.get('yonetici')]);
    await koy(e, bos, 3, null);
    await koy(e, bos, 4, e.statu, parti);
    const c = await istek('yonetici', 'POST', '/stok/tasima', { malzemeId: e.malzeme, partiId: e.parti, miktar: '5', kaynakKonumId: bos, hedefKonumId: hedef, eksiOnay: true });
    assert.deepEqual([c.durum, (c.govde as { onayliEksi?: boolean }).onayliEksi], [200, true], JSON.stringify(c.govde));
  });

  test('5418 kabul 7: okutulan lotta sıradaki, parçanın bitirdiği adımdan sonraki adımdır', async () => {
    const teslimEt = async (stok: (e: Emir) => Promise<unknown>): Promise<string | undefined> => {
      const { e, lot } = await lotAc();
      await stok(e);
      const c = await istek<OkutCozCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(`RP:${String(lot)}`)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const s = c.govde.tur === 'malzeme' ? c.govde.lotSecenekleri?.teslimEt : undefined;
      assert.equal(s?.acik, true);
      return s?.metin;
    };
    const adi = async (id: number) => (await o().vt.tek<{ ad: string }>('SELECT ad FROM istasyon WHERE id = $1', [id]))!.ad;
    const op30 = async (e: Emir) => (await o().vt.tek<{ istasyon: number; konum: number }>(
      `SELECT m.istasyon_id AS istasyon, k.id::int AS konum FROM uretim_emirleri_is_emri i JOIN makine m ON m.id = i.makine_id JOIN stok_konum k ON k.istasyon_id = m.istasyon_id WHERE i.id = $1`, [e.op30]))!;
    const FASON = "Sıradaki: OP 20 Adım 2 (fason), Depo işleri'nden gönderilir";
    const NEREYE = 'Nereye: istasyon ya da yer okut.';
    let ist = 0;
    assert.equal(await teslimEt(async (e) => koy(e, await oda(), 17.5, e.statu)), FASON);
    assert.equal(await teslimEt(async (e) => { ist = (await op30(e)).istasyon; await koy(e, await oda(), 17.5, statu.get(20)!); }), `Sıradaki: ${await adi(ist)}`);
    assert.equal(await teslimEt(async (e) => { ist = e.ist.id; await koy(e, await oda(), 25, null); }), `Sıradaki: ${await adi(ist)}`, 'işlenmemiş hammadde ilk adıma gider');
    assert.equal(await teslimEt(async (e) => { await koy(e, await oda(), 10, null); await koy(e, await oda(), 5, e.statu); }), NEREYE, 'iki ayrı adım bekleyen lotta sistem seçmez');
    assert.equal(await teslimEt(async (e) => { await koy(e, await oda(), 10, e.statu); await koy(e, await alanAc(), 5, e.statu); }), FASON, 'iki yer aynı adımı bekler');
    assert.equal(await teslimEt(async (e) => koy(e, (await op30(e)).konum, 5, statu.get(20)!)), NEREYE, 'parça işleneceği istasyonda');
  });
});
