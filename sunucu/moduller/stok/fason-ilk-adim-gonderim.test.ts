import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkAdimOrtami } from './fason-ilk-adim-ortak.test.ts';
import { kullanilabilirStatu } from './servis/rezerve.ts';

// 5464 ikinci adım: ilk operasyonu fason olan işin malzemesi gönderimle firmaya geçer, dönüşte oradan düşer.
describe('ilk operasyonu fason iş: malzeme gönderimle firmaya geçer', () => {
  const t = ilkAdimOrtami('stok_fason_ilk_adim_gonderim');
  type Is = Awaited<ReturnType<typeof t.isKur>>;
  const depoluIs = async (g: Parameters<typeof t.isKur>[0] = {}, miktar = '45') => {
    const x = await t.isKur({ fasonOp: 10, stok: '0', ...g });
    const kod = `EP-RAF-${String(Math.random()).slice(2, 8)}`;
    const raf = await t.konumAc(kod, 'raf_gozu');
    if (miktar !== '0') await t.koy(x.k.ham, raf, miktar);
    return { x, raf, kod };
  };
  const firmada = async (x: Is, malzemeId = x.k.ham): Promise<number> => (await t.o().sahip.tek<{ m: number }>(
    'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.firma_id = $2', [malzemeId, x.firma]))!.m;
  const gonder = async (x: Is, adet: number): Promise<string | undefined> => {
    const c = await t.gidisYaz(x, adet) as { durum: number; govde: { uyari?: string } };
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.uyari;
  };
  const duzelt = async (x: Is, dogruAdet: number, ek: object = {}) => {
    const h = (await t.o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis' AND ters_hareket_id IS NULL ORDER BY id DESC LIMIT 1", [x.isEmriId]))!.id;
    return await t.istek('yonetici', 'POST', `/adimli-emirler/${x.k.id}/is-emirleri/${x.isEmriId}/fason-gidis/${h}/duzelt`, { dogruAdet, gerekce: 'Deneme düzeltme', ...ek }) as { durum: number; govde: { uyarilar?: string[]; mesaj?: string } };
  };
  const biter = async (x: Is, adet = 9, kalan = 0): Promise<void> => {
    assert.equal(await t.tamamla(x), 200);
    await t.bitirKalani(x, adet);
    await t.denkMi(x.k, kalan);
    assert.equal(await t.urunAdedi(x), adet);
  };

  test('gönder 9: depoda 0, firmada 45; dönüşte sorulmaz, firmadan düşer', async () => {
    const { x } = await depoluIs();
    assert.equal(await gonder(x, 9), undefined);
    assert.equal(await firmada(x), 45);
    assert.equal(await t.toplam(x.k.ham), 45);
    assert.equal(await t.ayrilan(x), 45);
    assert.deepEqual(await t.don(x, 9), []);
    assert.equal(await firmada(x), 0);
    assert.equal(await t.dusulmemis(x), 0);
    await biter(x);
  });

  for (const [birim, stok] of [['5', '45'], ['0.333', '2.997'], ['0.3333', '3']] as const) test(`gönder 4 ve 5, dönüş 3 ve 6, parça başı ${birim}: firmadaki giden eksi dönendir`, async () => {
    const { x } = await depoluIs({ birAdet: birim }, stok);
    const miktar = (n: number): number => Math.ceil(Number((n * Number(birim) * 1000).toFixed(4))) / 1000;
    const yakin = async (beklenen: number): Promise<void> => { assert.ok(Math.abs(await firmada(x) - beklenen) < 0.0005, `${String(await firmada(x))} ${String(beklenen)}`); };
    await gonder(x, 4);
    await yakin(miktar(4));
    await t.don(x, 3);
    await yakin(miktar(4) - miktar(3));
    await gonder(x, 5);
    await yakin(miktar(9) - miktar(3));
    await t.don(x, 6);
    await yakin(0);
    await biter(x);
  });

  // Depoda 40 bizim, 45 A'nın; x ve a2 A'nın işi, bi B'nin.
  let kurulan = 0;
  const musteriliKur = async (): Promise<{ x: Is; a2: Is; bi: Is; raf: number; anin: number }> => {
    const { x, raf } = await depoluIs({}, '0');
    const [a2, bi] = [(await depoluIs({}, '0')).x, (await depoluIs({}, '0')).x];
    const { sahip } = t.o();
    const kisi = (await sahip.tek<{ id: number }>('SELECT min(id)::int AS id FROM kisi'))!.id;
    const firma = async (no: string, isler: readonly Is[]): Promise<number> => {
      const f = (await sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Müşteri ' || $1::text, 'musteri', $2) RETURNING id", [no, kisi]))!.id;
      const p = (await sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ('ORN.FM' || $1::text, 'ORN', $2, $3) RETURNING id", [no, f, kisi]))!.id;
      await sahip.sorgu('UPDATE uretim_emri SET proje_id = $2, siparis_satiri_id = NULL WHERE id = ANY($1::int[])', [isler.map((e) => e.k.id), p]);
      return f;
    };
    kurulan += 2;
    const a = await firma(String(kurulan), [x, a2]);
    await firma(String(kurulan + 1), [bi]);
    const lot = async (miktar: string, f: number | null): Promise<number> => {
      const p = (await sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, tedarikci_parti_no, lot_no, acan_kisi_id) VALUES ($1, $2, $2, $3) RETURNING id::int AS id', [x.k.ham, `ORN-L${miktar}-${String(kurulan)}`, kisi]))!.id;
      if (f !== null) await sahip.sorgu('INSERT INTO stok_parti_sahibi (parti_id, sahip_firma_id, kisi_id) VALUES ($1, $2, $3)', [p, f, kisi]);
      await t.koy(x.k.ham, raf, miktar, { partiId: p });
      return p;
    };
    await lot('40', null);
    return { x, a2, bi, raf, anin: await lot('45', a) };
  };
  const raftaki = async (x: Is, raf: number): Promise<number[]> => (await t.o().sahip.sorgu<{ m: number }>(
    'SELECT miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar <> 0 ORDER BY 1', [x.k.ham, raf])).map((r) => r.m);
  test("5459: müşterinin firmadaki malzemesi ne onun öteki işine ne başkasına sayılır; depodaki bizimki kalır", async () => {
    const { x, a2, bi, raf } = await musteriliKur();
    await gonder(x, 9);
    assert.equal(await firmada(x), 45);
    const hak = (e: Is): Promise<number> => t.o().vt.tx(async (db) => Number(await kullanilabilirStatu(db, x.k.ham, null, e.k.id, 1_000_000n)) / 1000);
    assert.deepEqual([await hak(bi), await hak(a2)], [40, 40]);
    assert.deepEqual(await raftaki(x, raf), [40], 'müşterinin lotu gitti');
  });
  test("5459: müşterinin lotunun süresi geçmişse onun işine bizimkinden, başka işe ayrılan miktar gitmez", async () => {
    const { x, bi, raf, anin } = await musteriliKur();
    await t.o().sahip.sorgu("INSERT INTO stok_parti_son_kullanma (parti_id, son_kullanma, kisi_id) SELECT $1, '2020-01-01', min(id) FROM kisi", [anin]);
    await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 30)', [x.k.ham, bi.k.id]);
    await gonder(x, 9);
    assert.equal(await firmada(x), 10);
    assert.deepEqual(await raftaki(x, raf), [30, 45]);
  });

  test('145 kg stokta ikinci iş 100 alabilir; gidiş azalınca ayrılan geri gelir', async () => {
    const { x, raf } = await depoluIs({}, '145');
    await gonder(x, 9);
    assert.equal(await t.ayrilan(x), 45);
    const bosta = async (): Promise<number> => {
      const c = await t.istek('yonetici', 'GET', `/stok/malzeme-miktarlari?idler=${String(x.k.ham)}`) as { govde: { satirlar: { elde: { serbest: string; ayrilan: string } }[] } };
      const { elde } = c.govde.satirlar[0]!;
      return Number(elde.serbest) - Number(elde.ayrilan);
    };
    assert.equal(await bosta(), 100, 'firmadaki ayırma depodakini düşürmez');
    const c = await duzelt(x, 5);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.match((c.govde.uyarilar ?? []).join(' '), /Geldiği yere dönen malzeme: .* 20 kg \(EP-RAF/);
    assert.equal(await firmada(x), 25);
    assert.equal(await t.ayrilan(x), 25);
    assert.equal((await t.o().sahip.tek<{ m: number }>('SELECT miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [x.k.ham, raf]))!.m, 120);
    assert.equal(await bosta(), 120);
    assert.equal((await duzelt(x, 0)).durum, 200);
    assert.equal(await firmada(x), 0);
    assert.equal(await t.ayrilan(x), 0);
  });

  test('önceden ayrılmış iş: gidiş ayrılanı değiştirmez, düzeltme de', async () => {
    const { x } = await depoluIs({}, '145');
    await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 45)', [x.k.ham, x.k.id]);
    await gonder(x, 4);
    assert.equal(await t.ayrilan(x), 45);
    await duzelt(x, 1);
    assert.equal(await t.ayrilan(x), 45);
    assert.equal(await firmada(x), 5);
  });

  test('stok 30: 6 adetlik gider, eksik söylenir; dönüşte kalan 3 adedinki sorulur', async () => {
    const { x, raf, kod } = await depoluIs({}, '30');
    assert.match(await gonder(x, 9) ?? '', /3 adedin malzemesi boşta yok \(.*15 kg\)/);
    assert.equal(await firmada(x), 30);
    await t.koy(x.k.ham, raf, '20', { partiId: await t.partiAc(x) });
    assert.deepEqual(t.kisaca(await t.sorulur(x, 9)), [['15', '0', [[kod, 'serbest', '15']]]]);
    await t.don(x, 9, 'dussun');
    await biter(x, 9, 5);
  });

  test('gönderim penceresi gidecek malzemeyi ve yerini önceden yazar; elle verilen başta', async () => {
    const { x, raf, kod } = await depoluIs({}, '20');
    const oku = async () => (await t.istek('yonetici', 'GET', `/stok/depo-gonderim?birak=fason:${String(x.isEmriId)}`) as { govde: { teslim: unknown; malzemeler?: { adet: number; miktar: string; yerler: object[] }[] } }).govde;
    const kisa = async () => { const g = await oku(); assert.equal(g.teslim, null); return (g.malzemeler ?? []).map((m) => [m.adet, m.miktar, m.yerler]); };
    assert.deepEqual(await kisa(), [[9, '45', [{ yer: kod, parti: null, miktar: '20' }]]]);
    await t.koy(x.k.ham, raf, '40', { partiId: await t.partiAc(x) });
    await t.koy(x.k.ham, x.k.konum, '10');
    await t.verildi(x.k, '10');
    const [[adet, miktar, yerler]] = await kisa() as [[number, string, { yer: string | null; miktar: string }[]]];
    assert.deepEqual([adet, miktar, yerler[0], yerler.reduce((n, y) => n + Number(y.miktar), 0)], [9, '45', { yer: null, parti: null, miktar: '10' }, 45]);
    await gonder(x, 4);
    assert.deepEqual((await kisa()).map((m) => m.slice(0, 2)), [[5, '25']]);
    await gonder(x, 5);
    assert.deepEqual(await kisa(), []);
  });

  test('malzeme yok: gönderim yazılır, eksik söylenir; dönüş yazılır', async () => {
    const { x } = await depoluIs({}, '0');
    assert.match(await gonder(x, 9) ?? '', /9 adedin malzemesi boşta yok/);
    assert.equal(await firmada(x), 0);
    await t.don(x, 9);
    await biter(x);
  });

  test('kırmızı ve kararını bekleyen gitmez; gönderilebilecek adet söylenir', async () => {
    const { x, raf } = await depoluIs({}, '30');
    await t.koy(x.k.ham, raf, '10', { kalite: 'red', partiId: await t.partiAc(x) });
    await t.koy(x.k.ham, raf, '3', { kalite: 'karar_bekliyor', partiId: await t.partiAc(x) });
    // Pencere, sunucunun reddini önceden bilir; bir adede (5 kg) yetmeyen bekleyen malzeme sayılmaz.
    const p = (await t.istek('yonetici', 'GET', `/stok/depo-gonderim?birak=fason:${String(x.isEmriId)}`) as { govde: { malzemeler: { yeten: number; kirmizi: string; bekleyen: string }[] } }).govde.malzemeler;
    assert.deepEqual(p.map((m) => [m.yeten, Number(m.kirmizi), Number(m.bekleyen)]), [[6, 10, 0]]);
    const c = await t.gidisYaz(x, 9);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /6 adet gönderilebilir.*2 adetlik malzeme kırmızı, 1 adetlik malzeme boşta yok/);
    assert.deepEqual(c.govde.ayrinti, { hazirAdet: 6 });
    assert.equal(await firmada(x), 0);
    assert.equal(await gonder(x, 6), undefined);
    assert.equal(await firmada(x), 30);
  });

  test('başka işe ayrılmış gitmez', async () => {
    const { x } = await depoluIs({}, '60');
    const y = await t.isKur({ stok: '0' });
    await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 40)', [x.k.ham, y.k.id]);
    assert.match(await gonder(x, 9) ?? '', /5 adedin malzemesi boşta yok/);
    assert.equal(await firmada(x), 20);
  });

  test('şartlı kabul edilmiş malzeme en son gider', async () => {
    const { x, raf } = await depoluIs({}, '30');
    await t.koy(x.k.ham, raf, '30', { kalite: 'sartli', partiId: await t.partiAc(x) });
    const kalan = () => t.o().sahip.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar <> 0 ORDER BY 1', [x.k.ham, raf]).then((l) => l.map((r) => [r.q, r.m]));
    await gonder(x, 4);
    assert.deepEqual(await kalan(), [['sartli', 30], ['serbest', 10]]);
    await gonder(x, 5);
    assert.deepEqual(await kalan(), [['sartli', 15]]);
    assert.deepEqual(await t.don(x, 9), []);
    assert.equal(await firmada(x), 0);
  });

  for (const elle of ['45', '10', '0.5']) test(`elle verilen ${elle} kg iki kez düşmez`, async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.verildi(x.k, elle);
    assert.equal(await gonder(x, 9), undefined);
    assert.equal(await firmada(x), 45);
    assert.deepEqual(await t.don(x, 9), []);
    await biter(x);
  });

  test('iki malzemeli ilk adım: ikisi de gider, az yeten adedi belirler', async () => {
    const x = await t.isKur({ fasonOp: 10, ikinciOp: 10 });
    await t.o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 10 WHERE malzeme_id = $1', [x.k.ikinci]);
    assert.match(await gonder(x, 9) ?? '', /4 adedin malzemesi boşta yok \([^;]*8 /);
    assert.deepEqual([await firmada(x), await firmada(x, x.k.ikinci)], [25, 10]);
    await t.don(x, 5);
    assert.deepEqual([await firmada(x), await firmada(x, x.k.ikinci)], [0, 0]);
    await t.don(x, 4, 'dussun');
    await biter(x);
    assert.equal(await t.toplam(x.k.ikinci), 0);
  });

  // Artı gidiş, eksi dönüş; elle: ikinci malzemenin (adet başı 2) önceden elle verileni, giderken en sona kalır.
  for (const { sira, elle } of [{ sira: [4, -4, 5, -5], elle: 0 }, { sira: [4, -3, 5, -6], elle: 0 }, { sira: [3, -3, 3, -3, 3, -3], elle: 0 }, { sira: [4, 5, -3, -6], elle: 4 }, { sira: [4, -3, 5, -6], elle: 4 }, { sira: [8, -8, 1, -1], elle: 4 }]) {
    test(`iki malzeme, sıra ${sira.join(', ')}, elle verilen ${String(elle)}: ikinci malzeme de adedi kadar gider, bir kez düşer`, async () => {
      const x = await t.isKur({ fasonOp: 10, ikinciOp: 10, stok: '100' });
      if (elle > 0) await t.verildi(x.k, String(elle), x.k.id, x.k.ikinci);
      let giden = 0, donen = 0;
      const stoktan = (n: number): number => Math.min(n * 2, 18 - elle);
      for (const n of sira) {
        if (n > 0) { assert.equal(await gonder(x, n), undefined); giden += n; }
        else { assert.deepEqual(await t.don(x, -n), []); donen -= n; }
        assert.deepEqual([await firmada(x), await firmada(x, x.k.ikinci)], [(giden - donen) * 5, stoktan(giden) - stoktan(donen)], `adım ${String(n)}`);
      }
      assert.equal(await t.toplam(x.k.ikinci), 0);
    });
  }
  test('eksik gitmiş gidiş azaltılınca yalnız fazlası döner; ileti dönen miktarı yazar', async () => {
    const { x } = await depoluIs({}, '30');
    await gonder(x, 9);
    const b = await duzelt(x, 7);
    assert.deepEqual([b.durum, (b.govde.uyarilar ?? []).filter((u) => u.includes('dönen malzeme')), await firmada(x)], [200, [], 30], JSON.stringify(b.govde));
    const c = await duzelt(x, 4);
    assert.match((c.govde.uyarilar ?? []).join(' '), /Geldiği yere dönen malzeme: .* 10 kg \(EP-RAF/);
    assert.equal(await firmada(x), 20);
  });

  test('hasarlı dönen: malzemelerin hepsi firmadan düşer', async () => {
    const x = await t.isKur({ fasonOp: 10, ikinciOp: 10 });
    await gonder(x, 9);
    await t.don(x, 7, undefined, { hasarAdet: 2 });
    assert.deepEqual([await firmada(x), await firmada(x, x.k.ikinci)], [0, 0]);
  });

  test('eksik dönüş: gelmeyen adedin malzemesi firmada kalır', async () => {
    const x = await t.isKur({ fasonOp: 10, ikinciOp: 10 });
    await gonder(x, 9);
    await t.don(x, 7);
    assert.deepEqual([await firmada(x), await firmada(x, x.k.ikinci)], [10, 4]);
  });

  test('kaynak konumu kapandıysa yer sorulur; seçilen yere döner', async () => {
    const { x, raf } = await depoluIs();
    await gonder(x, 9);
    await t.o().sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [raf]);
    const c = await duzelt(x, 5);
    assert.equal(c.durum, 400, JSON.stringify(c.govde));
    assert.equal(await firmada(x), 45);
    const yer = await t.konumAc(`EP-RAF-${String(Math.random()).slice(2, 8)}`, 'raf_gozu');
    const d = await duzelt(x, 5, { hedefKonumId: yer });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal(await firmada(x), 25);
    assert.equal(await t.ayrilan(x), 25);
  });

  test('ayrılanın firmadaki kısmı kaldırılamaz', async () => {
    const { x } = await depoluIs();
    await gonder(x, 5);
    const c = await t.istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: x.k.ham, statuId: null, uretimEmriId: x.k.id, neden: 'Deneme' }) as { durum: number; govde: { mesaj?: string } };
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /25 kadarı fason firmasında/);
  });
});
