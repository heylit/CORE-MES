// 5642: ölçümle ayrılıp hatalı çıkan parça önceki adımda kararını bekler; ret dışındaki karar onu bırakır, sağlam parça beklemeye alınmaz.
// Rota OP 10, 20, 30. Adetler [serbest, bekleyen, red, şartlı]. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import type { HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';
import { hataliPayiniAyir } from './servis/kaliteye-teslim.ts';
import { dilimleriGuncelle, tutanlarTamam } from './tutan-olcum-ortak.test.ts';
import type { Emir, Kayit } from './karar-eksisi-ortak.test.ts';

describe('5642 ölçümle ayrılan hatalı parçanın kararı (gerçek PostgreSQL)', { timeout: 380_000 }, () => {
  const t = basOperasyonOrtami('stok_olcum_karari');
  const { ac, denge, dogru, halde, istek, o, olc, olur, yurut } = t;
  // 5563: bekletilen parçayı hatalı kaydı tutar, karar onu bırakır; her denemenin sonunda kayıt stokla aynıdır.
  afterEach(() => tutanlarTamam(o()));
  const isEmri = async (id: number, op: number): Promise<{ id: number; makine: number }> => (await o().vt.tek<{ id: number; makine: number }>(
    'SELECT id::int AS id, makine_id::int AS makine FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2 ORDER BY sira DESC LIMIT 1', [id, op]))!;
  const urun = async (e: Emir): Promise<number[]> => {
    const l = await o().vt.sorgu<{ q: string; m: number }>(
      `SELECT b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN uretim_emri u ON u.malzeme_no = b.malzeme_id
        WHERE u.id = $1 AND b.statu_id IS NULL AND b.parti_id IN (SELECT COALESCE(h.hedef_parti_id, h.parti_id) FROM stok_hareketi h WHERE h.uretim_emri_id = $1) GROUP BY 1`, [e.id]);
    return ['serbest', 'karar_bekliyor', 'red', 'sartli'].map((q) => l.find((x) => x.q === q)?.m ?? 0);
  };
  // Ölçüm sınır dışı çıkar, son uygun ölçümden beri sayılanın `hatali` kadarı hatalı bulunur; sonraki ölçüm uygundur.
  const ayrilan = async (e: Emir, op: number, hatali: number): Promise<Kayit> => {
    const { makine } = await isEmri(e.id, op), { id } = await dogru(await olc(e, false, { op, makine }));
    await olur(t.karar(id, { karar: 'hatali', adet: hatali, hurdaNedeniKodu: 'ORN-HN' }));
    await olc(e, true, { op, makine });
    return (await o().vt.tek<Kayit>('SELECT id::int AS kayit, hedef_emir_id::int AS kol FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1', [e.id]))!;
  };
  const kararVer = async (k: Kayit, karar: HataliKarari, kismi?: { adet: number; beklenenAdet: number }): Promise<void> => {
    const kisi = await t.kisi('yonetici');
    await t.tx((db) => hataliKarariVer(db, kisi, k.kayit, { karar, not: 'ORN not', ncrKimlik: null, ...kismi }));
  };
  // Hatalı kol yeniden işlenir, OP 20'de sayılır, işe katılır.
  const yenidenIsle = async (k: Kayit, adet: number): Promise<void> => {
    await t.reworkYap(k, adet);
    await t.basla(k.kol);
    await t.say(k.kol, adet);
    await t.bitir(k.kol);
  };
  const hatali = async (e: Emir, k: Kayit, ne: HataliKarari): Promise<void> => (ne === 'rework' ? yenidenIsle(k, 3) : kararVer(k, ne));

  for (const [akis, lotlu] of [['lot akışı kapalı', {}], ['lot akışı açık', { lotlu: true }]] as const) {
    const yeni = () => ac({ es: true, baslat: 10, ...lotlu });
    // OP 10'da 9, OP 20'de 3 sayılır; üçü ölçümle ayrılır, hatalı çıkar.
    const kur = async (): Promise<{ e: Emir; k: Kayit }> => {
      const e = await yeni();
      await yurut(e, '10+9');
      await t.adimaBasla(e, 20);
      await yurut(e, '20+3');
      const k = await ayrilan(e, 20, 3);
      await tutanlarTamam(o(), 'hatalı kararından sonra');
      return { e, k };
    };
    // Reddedilen kırmızıdır: lot akışında hatalı lotunda, lotsuz işte önceki operasyonda (5717).
    const reddedilen = [6, 0, 3, 0];
    // Payı parça parça karara bağlanır: reddedilen kadarı kırmızıdır, bekleyen kalan sonraki kararını kendi parçasıyla alır.
    for (const [ilk, son, red] of [['red', 'kabul', 1], ['kabul', 'red', 2]] as const) test(`${akis}: üç parçanın biri ${ilk}, ikisi ${son}`, async () => {
      const { e, k } = await kur();
      await kararVer(k, ilk, { adet: 1, beklenenAdet: 3 });
      assert.deepEqual([(await halde(10)).slice(0, 2), (await halde(10))[2]], [[6, 2], ilk === 'red' ? 1 : 0]);
      await kararVer(k, son, { adet: 2, beklenenAdet: 2 });
      assert.deepEqual([await halde(10), await halde(20)], [[6, 0, red, 0], [3 - red, 0, 0, 0]]);
      // 5563: kırmızıyı, bekleyenin bölündüğü kayıt değil reddedilen kayıt tutar.
      const redli = (await o().vt.tek<{ id: string }>("SELECT id::text AS id FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1 AND karar = 'red'", [e.id]))!.id;
      await dilimleriGuncelle(o());
      assert.deepEqual(await o().vt.sorgu("SELECT DISTINCT x->>'kayit' AS id FROM stok_tutan_dilim d, jsonb_array_elements(d.tutanlar) x WHERE d.kalite_durumu = 'red' AND x->>'tur' = 'hatali' AND d.malzeme_id = (SELECT max(malzeme_id) FROM stok_hareketi WHERE uretim_emri_id = $1 AND kaynak_kalite_durumu = 'karar_bekliyor')", [e.id]), [{ id: redli }]);
      // Reddedilen, işin ayrılanında kalmaz (135).
      if (!('lotlu' in lotlu)) assert.equal((await o().vt.tek<{ m: number }>('SELECT sum(miktar)::int AS m FROM stok_rezerve WHERE uretim_emri_id = $1', [e.id]))!.m, 9 - red);
    });
    for (const [ne, op10, op20, sonra, sayilan, biten] of [
      ['rework', [6, 0, 0, 0], [3, 0, 0, 0], [9, 0, 0, 0], 9, [9, 0, 0, 0]],
      ['kabul', [6, 0, 0, 0], [3, 0, 0, 0], [9, 0, 0, 0], 9, [9, 0, 0, 0]],
      ['sartli_kabul', [6, 0, 0, 0], [0, 0, 0, 3], [6, 0, 0, 3], 9, [6, 0, 0, 3]],
      ['hurda', [6, 0, 0, 0], [0, 0, 0, 0], [6, 0, 0, 0], 6, [6, 0, 0, 0]],
      ['red', reddedilen, [0, 0, 0, 0], [6, 0, 0, 0], 6, [6, 0, 0, 0]],
    ] as [HataliKarari, number[], number[], number[], number, number[]][]) {
      test(`${akis}: ${ne}; öteki parçalar sağlam ilerler`, async () => {
        const { e, k } = await kur();
        assert.deepEqual([await halde(10), await halde(20)], [[6, 3, 0, 0], [0, 0, 0, 0]], 'yalnız ayrılan üçü bekler');
        const once = Number((await denge()).toplam);
        if (ne === 'rework') await t.bitir(e.id, (await isEmri(e.id, 10)).id);
        await hatali(e, k, ne);
        assert.deepEqual([await halde(10), await halde(20)], [op10, op20]);
        assert.equal(Number((await denge()).toplam), once - (ne === 'hurda' ? 3 : 0));
        await yurut(e, '20+6');
        assert.deepEqual(await halde(20), sonra);
        await t.adimaBasla(e, 30);
        await yurut(e, `30+${String(sayilan)}`);
        assert.deepEqual(await urun(e), biten);
      });
    }
    test(`${akis}: iki kez ayrılır; reddedilen, sonraki kararla serbest kalmaz`, async () => {
      const { e, k } = await kur();
      await kararVer(k, 'red');
      await yurut(e, '20+3');
      const ikinci = await ayrilan(e, 20, 3);
      assert.deepEqual(await halde(10), [3, 3, 3, 0]);
      await kararVer(ikinci, 'kabul');
      assert.deepEqual([await halde(10), await halde(20)], [[3, 0, 3, 0], [3, 0, 0, 0]]);
    });
    test(`${akis}: kararın bir bölümü verilir; kalan bekler`, async () => {
      const { e, k } = await kur();
      await kararVer(k, 'kabul', { adet: 1, beklenenAdet: 3 });
      assert.deepEqual([await halde(10), await halde(20)], [[6, 2, 0, 0], [1, 0, 0, 0]]);
      await kararVer(k, 'hurda', { adet: 2, beklenenAdet: 2 });
      assert.deepEqual([await halde(10), await halde(20)], [[6, 0, 0, 0], [1, 0, 0, 0]]);
      await yurut(e, '20+6');
      assert.deepEqual(await halde(20), [7, 0, 0, 0]);
    });
    test(`${akis}: önceki operasyonun kararını bekleyen parça bırakılmaz`, async () => {
      const e = await yeni();
      await yurut(e, '10+7');
      await t.adimaBasla(e, 20);
      await yurut(e, '20+3 10?2');
      const k = await ayrilan(e, 20, 3);
      assert.deepEqual(await halde(10), [4, 5, 0, 0]);
      await kararVer(k, 'kabul');
      assert.deepEqual([await halde(10), await halde(20)], [[4, 2, 0, 0], [3, 0, 0, 0]]);
    });
    test(`${akis}: ayrılan kararını beklerken önceki operasyonun ilk parçası reddedilir; kabul reddedileni bırakmaz`, async () => {
      const e = await yeni();
      await yurut(e, '10+4');
      await t.adimaBasla(e, 20);
      await yurut(e, '20+2');
      const { makine } = await isEmri(e.id, 20), { id } = await dogru(await olc(e, false, { op: 20, makine }));
      await yurut(e, '10?2 10ret');
      await olur(t.karar(id, { karar: 'hatali', adet: 2, hurdaNedeniKodu: 'ORN-HN' }));
      await olc(e, true, { op: 20, makine });
      assert.deepEqual(await halde(10), [2, 2, 2, 0]);
      await kararVer((await o().vt.tek<Kayit>('SELECT id::int AS kayit, hedef_emir_id::int AS kol FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [e.id]))!, 'kabul');
      assert.deepEqual([await halde(10), await halde(20)], [[2, 0, 2, 0], [2, 0, 0, 0]]);
    });
    test(`${akis}: aynı karar iki kez ve iki kaydın kararı aynı anda; reddedilen kalır, kabul edilen bir kez bırakılır`, async () => {
      const { e, k } = await kur();
      await yurut(e, '20+3');
      const ikinci = await ayrilan(e, 20, 3);
      const sonuc = await Promise.allSettled([kararVer(k, 'red'), kararVer(ikinci, 'kabul'), kararVer(ikinci, 'kabul')]);
      assert.deepEqual(sonuc.map((x) => x.status).sort(), ['fulfilled', 'fulfilled', 'rejected']);
      assert.deepEqual([await halde(10), await halde(20)], [[3, 0, 3, 0], [3, 0, 0, 0]]);
    });
    test(`${akis}: karardan sonra sayım azaltılır; bırakılan yeniden beklemez`, async () => {
      const { e, k } = await kur();
      await kararVer(k, 'kabul');
      await yurut(e, '20+4 20-2 10-2');
      assert.deepEqual([await halde(10), await halde(20)], [[2, 0, 0, 0], [5, 0, 0, 0]]);
    });
    test(`${akis}: şartlı parça ölçümle ayrılmaz`, async () => {
      const e = await yeni();
      await t.hamHali(e, 'sartli');
      await yurut(e, '10+9');
      await t.adimaBasla(e, 20);
      await yurut(e, '20+3');
      assert.equal((await dogru(await olc(e, false, { op: 20, makine: (await isEmri(e.id, 20)).makine }))).ayrilacak, 0);
      assert.deepEqual([await halde(10), await halde(20)], [[0, 0, 0, 6], [0, 0, 0, 3]]);
    });
    test(`${akis}: son operasyonda ayrılan`, async () => {
      const e = await yeni();
      await yurut(e, '10+9');
      await t.adimaBasla(e, 20);
      await yurut(e, '20+9');
      await t.adimaBasla(e, 30);
      await yurut(e, '30+3');
      const k = await ayrilan(e, 30, 3);
      await kararVer(k, 'hurda');
      await yurut(e, '30+6');
      assert.deepEqual([await halde(20), await urun(e)], [[0, 0, 0, 0], [6, 0, 0, 0]]);
    });
    test(`${akis}: operatörün hatalı ayırdığı parçanın yolu değişmez`, async () => {
      const e = await yeni();
      await yurut(e, '10+9');
      await t.adimaBasla(e, 20);
      await yurut(e, '20+3');
      const c = await olur(istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 3, saglamdan: true, isEmriId: (await isEmri(e.id, 20)).id }));
      assert.deepEqual(await halde(10), 'lotlu' in lotlu ? [6, 3, 0, 0] : [9, 0, 0, 0]);
      await t.bitir(e.id, (await isEmri(e.id, 10)).id);
      await yenidenIsle({ kayit: c.kayitId, kol: c.hedefEmir.id }, 3);
      await yurut(e, '20+6');
      assert.deepEqual(await halde(20), [9, 0, 0, 0]);
    });
  }
  // Kalite durumu bekleyen ya da serbest olan parça, lotuyla: [operasyon, lot, kalite, adet].
  const lotlar = async (op: number): Promise<[number, string, number][]> => (await o().vt.sorgu<{ p: number; q: string; m: number }>(
    'SELECT parti_id::int AS p, kalite_durumu AS q, miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar <> 0 ORDER BY 1, 2', [t.yer.hm, t.statu.get(op)])).map((r) => [r.p, r.q, r.m]);
  test('lot akışı kapalı, iki hammadde lotu: ilki reddedilen, ikincisi kabul edilen kayıt yalnız kendi lotundaki parçayı bırakır', async () => {
    const e = await ac({ es: true, baslat: 10 });
    await t.hamKalsin(e, 4);
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: t.yer.hm, miktar: '40', konumId: t.yer.freze.konum }] }));
    await yurut(e, '10+9');
    await t.adimaBasla(e, 20);
    await yurut(e, '20+3');
    const ilk = await ayrilan(e, 20, 3), bekleyen = (await lotlar(10)).filter(([, q]) => q === 'karar_bekliyor');
    await yurut(e, '20+3');
    const ikinci = await ayrilan(e, 20, 3);
    assert.ok(new Set((await lotlar(10)).map(([p]) => p)).size > 1, 'iki lot');
    await kararVer(ilk, 'red');
    await kararVer(ikinci, 'kabul');
    assert.deepEqual((await lotlar(10)).filter(([, q]) => q === 'red'), bekleyen.map(([p, , m]) => [p, 'red', m]), 'reddedilen kendi lotunda kırmızıdır');
    assert.deepEqual([await halde(10), await halde(20)], [[3, 0, 3, 0], [3, 0, 0, 0]]);
  });
  test('lot akışı açık: karar beklerken kalan parça sayılır, bekleyen onunla ilerlemez', async () => {
    const e = await ac({ es: true, baslat: 10, lotlu: true });
    await yurut(e, '10+9');
    await t.adimaBasla(e, 20);
    await yurut(e, '20+3');
    const k = await ayrilan(e, 20, 3);
    await yurut(e, '20+6');
    await t.adimaBasla(e, 30);
    await yurut(e, '30+6');
    assert.deepEqual([await halde(10), await urun(e)], [[0, 3, 0, 0], [6, 0, 0, 0]]);
    await kararVer(k, 'kabul');
    await yurut(e, '30+3');
    assert.deepEqual([await halde(20), await urun(e)], [[0, 0, 0, 0], [9, 0, 0, 0]]);
  });
  // Lotundaki ikinci malzemesi yetmeyen işin hatalı lotu paysız doğar: ayrılan parça lotun yeni numarasında, yerinde bekler.
  for (const ilkKarar of ['kabul', 'red', null] as const) test(`lot akışı açık, hatalı lotu paysız: ${ilkKarar ?? 'pay kararsız ayrılınca'} yalnız kendi parçasını bulur`, async () => {
    const e = await ac({ es: true, baslat: 10, lotlu: true });
    await yurut(e, '10+9');
    await t.adimaBasla(e, 20);
    await yurut(e, '20+3');
    const is = await isEmri(e.id, 20), eksik = (await o().vt.tek<{ m: number }>('SELECT malzeme_no::int AS m FROM uretim_emri WHERE id = $1', [e.id]))!.m;
    await o().sahip.sorgu("INSERT INTO stok_parti (malzeme_id, lot_no, refakat_partisi_id, acan_kisi_id, uretim_emri_id) SELECT $1, 'ORN-BOS-' || id, refakat_partisi_id, acan_kisi_id, uretim_emri_id FROM stok_parti WHERE id = $2", [eksik, e.parti]);
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) VALUES ($1, $2, 1)', [is.id, eksik]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) SELECT p.malzeme_id, b.konum_id, p.id, 'serbest', 1, b.ilk_giris FROM stok_parti p, stok_bakiye b WHERE p.lot_no = 'ORN-BOS-' || $1::int AND b.parti_id = $1 AND b.miktar > 0 LIMIT 1", [e.parti]);
    const ilk = await ayrilan(e, 20, 3);
    await o().sahip.sorgu("DELETE FROM stok_bakiye b USING stok_parti p WHERE p.id = b.parti_id AND p.lot_no = 'ORN-BOS-' || $1::int", [e.parti]);
    await o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri_bileseni WHERE is_emri_id = $1 AND malzeme_no = $2', [is.id, eksik]);
    assert.equal(new Set((await lotlar(10)).map(([p]) => p)).size, 1, 'parça hatalı lotuna geçmedi');
    assert.deepEqual(await halde(10), [6, 3, 0, 0]);
    if (ilkKarar === null) {
      const yonetici = await t.kisi('yonetici');
      await t.tx((db) => hataliPayiniAyir(db, yonetici, ilk.kayit));
      assert.equal(new Set((await lotlar(10)).map(([p]) => p)).size, 2, 'parça hatalı lotunda');
      assert.deepEqual(await halde(10), [6, 3, 0, 0], 'sağlam 6 serbest kalır');
      return;
    }
    if (ilkKarar === 'kabul') {
      await kararVer(ilk, 'kabul');
      assert.deepEqual([(await halde(10))[1], (await halde(20))[1]], [0, 0]);
      return;
    }
    await kararVer(ilk, 'red');
    await yurut(e, '20+3');
    await kararVer(await ayrilan(e, 20, 3), 'kabul');
    assert.deepEqual([await halde(10), await halde(20)], [[3, 0, 3, 0], [3, 0, 0, 0]]);
  });
});
