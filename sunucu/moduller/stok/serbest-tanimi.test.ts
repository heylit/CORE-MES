// 4889, 5002: "serbest" tek tanımdır; yalnız depodaki ve istasyondaki yerler sayılır (SERBEST_YERLER). Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu, KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import type { SevkIsDurumu } from '../sevkiyat/disari.ts';
import { dusukStokSayisi, malzemeStokDurumlari, parcaRevizyonuCozucusu, serbestRevizyonlari, urunSevkiYansit } from './disari.ts';
import * as sorgular from './sorgular.ts';
import { kullanilabilirStatu } from './servis/uretim.ts';
import { kararEksisiOrtami } from './karar-eksisi-ortak.test.ts';

describe('serbest stok tanımı (4889; gerçek PostgreSQL)', () => {
  const { ekle, emirAc, istek, istasyon, kart, kisiler, o, olur, statu, tx, yeniFreze } = kararEksisiOrtami('stok_serbest_tanimi');
  let sira = 0;
  const firmaAc = () => ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN firma ${sira += 1}`, kisiler.get('yonetici')]);
  const konum = async (tur: KonumTuru, firmaId: number | null = null): Promise<number> => {
    if (tur === 'istasyon') return (await istasyon('talasli')).konum;
    return ekle(
      `INSERT INTO stok_konum (depo_id, kod, tur, firma_id, kisi_id, bolme_no, kat_no)
       SELECT id, $1, $2, $3, CASE WHEN $2 = 'kisi' THEN (SELECT min(p.id) FROM kisi p WHERE NOT EXISTS (SELECT 1 FROM stok_konum x WHERE x.kisi_id = p.id)) END,
              CASE WHEN $2 = 'raf_gozu' THEN 1 END, CASE WHEN $2 = 'raf_gozu' THEN 1 END FROM stok_depo WHERE kod = 'ANA' RETURNING id`, [`ORN-ST${sira += 1}`, tur, firmaId]);
  };
  const parti = (malzemeId: number, g: { emir?: number; revizyon?: string } = {}) => ekle(
    'INSERT INTO stok_parti (malzeme_id, tedarikci_parti_no, lot_no, acan_kisi_id, uretim_emri_id, parca_revizyonu) VALUES ($1, CASE WHEN $4::int IS NULL THEN $2 END, $2, $3, $4, $5) RETURNING id::int AS id',
    [malzemeId, `ORN-ST-${sira += 1}`, kisiler.get('yonetici'), g.emir ?? null, g.revizyon ?? null]);
  interface Yazim { parti?: number | null; kalite?: KaliteDurumu; statu?: number | null }
  const bakiye = (malzemeId: number, konumId: number, miktar: number, g: Yazim = {}) => o().sahip.sorgu(
    'INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, $6, now())',
    [malzemeId, konumId, g.parti ?? null, g.statu ?? null, g.kalite ?? 'serbest', miktar]);
  const kritik = (malzemeId: number, seviye: number) => o().sahip.sorgu(
    'INSERT INTO stok_malzeme_ayari (malzeme_id, kritik_seviye) VALUES ($1, $2) ON CONFLICT (malzeme_id) DO UPDATE SET kritik_seviye = $2', [malzemeId, seviye]);
  const tasi = (malzemeId: number, kaynakKonumId: number, hedefKonumId: number, miktar: number, partiId?: number) =>
    olur(istek('yonetici', 'POST', '/stok/tasima', { malzemeId, kaynakKonumId, hedefKonumId, miktar: String(miktar), ...(partiId === undefined ? {} : { partiId }) }));
  // Stok ekranı, kart ayrıntısı, dışa açık okuma, revizyon kırılımı ve Malzeme 360: hepsi tek sayı.
  const serbest = async (malzemeId: number): Promise<number> => {
    const { satir } = await olur(istek<{ satir: { serbest: string } }>('yonetici', 'GET', `/stok/malzemeler/${String(malzemeId)}`));
    const hepsi = await sorgular.malzemeStoklari(o().vt, {}, { sirala: 'malzeme', yon: 'artan' }, { sinir: 1000, atla: 0 });
    const iz = await olur(istek<{ stok: { serbest: string } | null }>('yonetici', 'GET', `/malzeme-izi/malzemeler/${String(malzemeId)}`));
    const revizyon = (await serbestRevizyonlari(o().vt, [malzemeId])).get(malzemeId);
    const sayilar = {
      dis: (await malzemeStokDurumlari(o().vt, [malzemeId])).get(malzemeId)?.serbest,
      ayrinti: satir.serbest, liste: hepsi.find((x) => x.malzemeId === malzemeId)?.serbest, kart: (await sorgular.kartStoklari(o().vt, [malzemeId]))[0]?.serbest,
      iz: iz.stok?.serbest, revizyon: revizyon === undefined ? '0' : String(Number(revizyon.ayni) + Number(revizyon.farkli) + Number(revizyon.bilinmiyor)),
    };
    const n = Number(sayilar.dis);
    for (const [ad, x] of Object.entries(sayilar)) assert.equal(Number(x), n, `${ad}: ${JSON.stringify(sayilar)}`);
    return n;
  };
  const toplam = async (malzemeId: number): Promise<number> => Number((await malzemeStokDurumlari(o().vt, [malzemeId])).get(malzemeId)!.toplam);
  // Kritik sayısını veren dört yer ve kritik liste.
  const kritikler = async () => {
    const panel = await olur(istek<{ kritik: number; kritikListe: { malzemeId: number; toplam: string }[] }>('yonetici', 'GET', '/stok/panel'));
    const kutu = await olur(istek<{ kritik: number }>('yonetici', 'GET', '/stok/is-kutusu'));
    const suzgec = await olur(istek<{ toplam: number }>('yonetici', 'GET', '/stok/malzemeler?durum=kritik'));
    const n = await dusukStokSayisi(o().vt);
    assert.deepEqual([panel.kritik, kutu.kritik, suzgec.toplam], [n, n, n]);
    return { sayi: n, liste: new Map(panel.kritikListe.map((x) => [x.malzemeId, Number(x.toplam)])) };
  };

  test('K1, K11a, K12, K13: hurdadaki 230 sayılmaz, kart kritik; hurdaya taşınınca düşer, dönünce geri gelir; toplam değişmez', async () => {
    const [hm, raf, hurda] = [await kart('hammadde'), await konum('raf_gozu'), await konum('hurda')];
    const once = await kritikler();
    assert.equal((await malzemeStokDurumlari(o().vt, [hm])).has(hm), false, 'kaydı olmayan karta sıfır uydurulmaz');
    assert.equal((await olur(istek<{ stok: unknown }>('yonetici', 'GET', `/malzeme-izi/malzemeler/${String(hm)}`))).stok, null);
    await bakiye(hm, hurda, 230);
    assert.deepEqual([await serbest(hm), await toplam(hm)], [0, 230], 'bütün stoğu hurdada olan kart 0 yazar, boş değildir');
    await bakiye(hm, raf, 50);
    await kritik(hm, 100);
    assert.deepEqual([await serbest(hm), await toplam(hm)], [50, 280]);
    const sonra = await kritikler();
    assert.deepEqual([sonra.sayi - once.sayi, sonra.liste.get(hm)], [1, 50]);
    assert.equal((await malzemeStokDurumlari(o().vt, [hm])).get(hm)!.durum, 'kritik');
    await kritik(hm, 49);
    assert.equal((await kritikler()).sayi, once.sayi);
    await tasi(hm, raf, hurda, 20);
    assert.deepEqual([await serbest(hm), await toplam(hm), (await kritikler()).sayi - once.sayi], [30, 280, 1]);
    await tasi(hm, hurda, raf, 20);
    assert.deepEqual([await serbest(hm), (await kritikler()).sayi], [50, once.sayi]);
    const bos = await kart('hammadde');
    await kritik(bos, 5);
    const son = await kritikler();
    assert.deepEqual([son.sayi, son.liste.get(bos)], [once.sayi + 1, 0], 'seviyesi olup hiç bakiyesi olmayan kart da kritiktir');
  });

  test('K3, K6-K10: hangi konum ve kalite sayılır', async () => {
    const durumlar: [KonumTuru, KaliteDurumu, boolean][] = [
      ['karantina', 'serbest', false], ['karantina', 'karar_bekliyor', false], ['hurda', 'serbest', false], ['hurda', 'sartli', false], ['sevkiyat', 'serbest', false],
      ['raf_gozu', 'red', false], ['raf_gozu', 'karar_bekliyor', false], ['raf_gozu', 'sartli', true], ['raf_gozu', 'serbest', true], ['istasyon', 'serbest', true],
      ['ara_alan', 'serbest', true], ['fason', 'serbest', false], ['yolda', 'serbest', false], ['fason', 'sartli', false], ['uretim_cikisi', 'serbest', true], ['depo_zemini', 'serbest', true], ['kabul', 'serbest', true],
      ['oda', 'serbest', true], ['cam_oda', 'serbest', true], ['bolge', 'serbest', true], ['palet', 'serbest', true], ['kisi', 'serbest', true],
    ];
    for (const [tur, kalite, sayilir] of durumlar) {
      const hm = await kart('hammadde');
      await bakiye(hm, await konum(tur, tur === 'yolda' || tur === 'fason' ? await firmaAc() : null), 7, { kalite });
      assert.deepEqual([await serbest(hm), await toplam(hm)], [sayilir ? 7 : 0, 7], `${tur} ${kalite}`);
      // Fasondaki ve yoldaki malzeme serbest değildir ama işine ayrılmış kalabilir.
      const ayrilabilir = sayilir || tur === 'fason' || tur === 'yolda';
      assert.equal(Number(await tx((db) => sorgular.statuToplami(db, hm, null))), ayrilabilir ? 7 : 0, `emre ayırma: ${tur} ${kalite}`);
    }
    const hm = await kart('hammadde');
    await bakiye(hm, await konum('raf_gozu'), 10);
    await bakiye(hm, await konum('istasyon'), -4);
    await bakiye(hm, await konum('raf_gozu'), 3, { statu: statu.get(10)! });
    assert.equal(await serbest(hm), 6, 'eksi düşülür, hâl almış parça sayılmaz');
  });

  test('K11, K11b: ayrılan düşülmez; ayrılanın bir kısmı hurdaya gidince ayrılabilir 0 olur, eksi olmaz', async () => {
    await yeniFreze();
    const e = await emirAc(10);
    const [hm, raf, hurda] = [await kart('hammadde'), await konum('raf_gozu'), await konum('hurda')];
    await bakiye(hm, raf, 50);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 40)', [hm, e.id]);
    const bos = () => tx((db) => kullanilabilirStatu(db, hm, null, null, 50_000n));
    assert.deepEqual([await serbest(hm), await bos()], [50, 10_000n]);
    await tasi(hm, raf, hurda, 20);
    assert.deepEqual([await serbest(hm), await bos(), await toplam(hm)], [30, 0n, 50]);
    assert.equal(Number((await o().vt.tek<{ m: string }>('SELECT miktar::text AS m FROM stok_rezerve WHERE malzeme_id = $1', [hm]))!.m), 40);
    const oneri = await olur(istek<{ yeterli: boolean; mevcut: string }>('yonetici', 'GET', `/stok/malzemeler/${String(hm)}/cikis-onerisi?miktar=31`));
    assert.deepEqual([oneri.yeterli, Number(oneri.mevcut)], [false, 30]);
  });

  test('F4: sevk kutusundaki ve müşteriye yola çıkan ürün serbest değildir; toplamda teslim edilene dek durur', async () => {
    await yeniFreze();
    const e = await emirAc(10);
    const urun = (await o().vt.tek<{ no: number }>('SELECT malzeme_no AS no FROM uretim_emri WHERE id = $1', [e.id]))!.no;
    const firmaId = await firmaAc();
    await bakiye(urun, await konum('sevkiyat'), 10, { parti: await parti(urun, { emir: e.id }) });
    await bakiye(urun, await konum('raf_gozu'), 1);
    assert.deepEqual([await serbest(urun), await toplam(urun)], [1, 11]);
    const sevk = { isId: 990_001, uretimEmriId: e.id, adet: '10', firmaId };
    const gecis = (onceki: SevkIsDurumu, yeni: SevkIsDurumu) => tx((db) => urunSevkiYansit(db, { satirlar: [sevk], onceki, yeni, kisiId: kisiler.get('yonetici')! }));
    await gecis('planlandi', 'yolda');
    assert.deepEqual([await serbest(urun), await toplam(urun)], [1, 11]);
    await gecis('yolda', 'tamamlandi');
    assert.deepEqual([await serbest(urun), await toplam(urun)], [1, 1]);
  });

  test('K14: revizyon kırılımı serbeste eşit; yalnız hurdada olan revizyon kırılımda yok', async () => {
    const [m, raf, hurda] = [await kart('mamul'), await konum('raf_gozu'), await konum('hurda')];
    await bakiye(m, raf, 5, { parti: await parti(m, { revizyon: 'C' }) });
    await bakiye(m, hurda, 9, { parti: await parti(m, { revizyon: 'B' }) });
    parcaRevizyonuCozucusu(async (_db, idler) => new Map(idler.map((id) => [id, 'C'])));
    try {
      const r = (await serbestRevizyonlari(o().vt, [m])).get(m)!;
      assert.deepEqual([Number(r.ayni), Number(r.farkli), r.farkliRevizyonlar, Number(r.bilinmiyor)], [5, 0, [], 0]);
      assert.equal(await serbest(m), 5);
    } finally { parcaRevizyonuCozucusu(async () => new Map()); }
  });

  test('K16, K17: rastgele bakiyelerde bütün ekranlar aynı sayıyı verir ve hesapla eşittir; 360 dağılımı toplama eşit', async () => {
    let t = 4889;
    const sec = <T>(l: readonly T[]): T => { t = (t * 1_103_515_245 + 12_345) % 2_147_483_648; return l[Math.floor((t / 2_147_483_648) * l.length)]!; };
    const firmaId = await firmaAc();
    const turler: KonumTuru[] = ['raf_gozu', 'kabul', 'hurda', 'karantina', 'sevkiyat', 'ara_alan', 'uretim_cikisi', 'depo_zemini', 'fason', 'yolda', 'istasyon'];
    const konumlar = await Promise.all(turler.map(async (tur) => [tur, await konum(tur, tur === 'fason' || tur === 'yolda' ? firmaId : null)] as const));
    for (let tur = 0; tur < 12; tur += 1) {
      const m = await kart('mamul');
      let [beklenen, hepsi] = [0, 0];
      for (let i = 0; i < 8; i += 1) {
        const [konumTuru, konumId] = sec(konumlar);
        const kalite = sec(['serbest', 'serbest', 'sartli', 'red', 'karar_bekliyor'] as const);
        const hal = sec([null, null, statu.get(10)!]);
        const miktar = sec([1, 2.5, 7, 12]);
        await bakiye(m, konumId, miktar, { parti: await parti(m), kalite, statu: hal });
        hepsi += miktar;
        if (hal === null && (kalite === 'serbest' || kalite === 'sartli') && !['hurda', 'karantina', 'sevkiyat', 'fason', 'yolda'].includes(konumTuru)) beklenen += miktar;
      }
      assert.equal(await serbest(m), beklenen);
      const once = (await kritikler()).sayi;
      await kritik(m, beklenen);
      assert.equal((await kritikler()).sayi, once + 1);
      if (beklenen > 0) { await kritik(m, beklenen - 0.5); assert.equal((await kritikler()).sayi, once); }
      const iz = (await olur(istek<{ stok: { toplam: string; gruplar: { miktar: string }[] } }>('yonetici', 'GET', `/malzeme-izi/malzemeler/${String(m)}`))).stok;
      assert.deepEqual([Number(iz.toplam), iz.gruplar.reduce((x, g) => x + Number(g.miktar), 0)], [hepsi, hepsi]);
    }
  });
});
