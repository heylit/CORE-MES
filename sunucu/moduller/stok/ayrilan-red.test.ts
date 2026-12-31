import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { bolunenKararOrtami } from './bolunen-karar-ortak.test.ts';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';
import type { IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { emirBaslat, emirSayim, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { tutanlarTamam } from './tutan-olcum-ortak.test.ts';
import type { Is } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5717: kendi lotuna ayrılamayan malzemede "red" denen parça serbest kalmaz. Parça başına 5 birim, iş 9 parça. Veriler uydurmadır.
describe('stok: lotsuz işte reddedilen ayrılmış parça (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = bolunenKararOrtami('ayrilan_red', false);
  // 5563: kırmızıya alınan parçayı reddedilen hatalı kaydı tutar; her denemenin sonunda kayıt stokla aynıdır.
  afterEach(() => tutanlarTamam(t.o()));
  const uyariOf = async (is: Promise<{ uyari: string | null }>): Promise<string> => (await is).uyari ?? '';
  const redler = async (x: Is): Promise<number> => (await t.o().sahip.tek<{ m: number }>(
    "SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red'", [x.ham]))!.m;
  const ac = async (kanal: 'ret' | 'terminal', stok = '45', rota = DUZ): Promise<Is> => { t.kanalSec('ret'); const x = await t.miktarlaAc(rota, stok); t.kanalSec(kanal); return x; };
  const eksisiz = async (x: Is): Promise<void> => assert.deepEqual(await t.o().sahip.sorgu('SELECT konum_id, statu_id, miktar FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [x.ham]), []);

  for (const rota of [DUZ, ONCULLU]) for (const kanal of ['ret', 'terminal'] as const) for (const op of [10, 20] as const) for (const k of ['red', 'hurda'] as const) {
    test(`${rota.ad} rota, ${kanal === 'ret' ? 'terminal dışı' : 'terminal'}, OP ${String(op)}: ${k}`, async () => {
      const x = await ac(kanal, '45', rota);
      if (op === 20) await t.say(x.id, 10, 9);
      const [h] = await t.hataliylaBitir(x.id, 7, 2);
      const hal = op === 10 ? 'ham' : 'OP10', sonrasi = op === 10 ? 'OP10' : 'OP20';
      assert.deepEqual(await t.parcalar(x), { [`${hal} serbest`]: 2, [`${sonrasi} serbest`]: 7 }, 'karar beklerken serbest görünür');
      await t.kararVer(h!, k);
      assert.deepEqual(await t.parcalar(x), { ...(k === 'red' ? { [`${hal} red`]: 2 } : {}), [`${sonrasi} serbest`]: 7 });
      await t.kalaniSay(x.id, 7);
      assert.deepEqual(await t.parcalar(x), { ...(k === 'red' ? { [`${hal} red`]: 2 } : {}), 'ürün serbest': 7 });
      await eksisiz(x);
      assert.deepEqual(t.uyarilar.splice(0), []);
    });
  }

  test('kısmi karar: 2 parçanın 1i red, 1i kabul; iki sırada da yalnız reddedilen kırmızı', async () => {
    for (const [ilk, ikinci] of [['red', 'kabul'], ['kabul', 'red']] as const) {
      const x = await ac('ret');
      await t.say(x.id, 10, 9);
      const [h] = await t.hataliylaBitir(x.id, 7, 2);
      await t.kararVer(h!, ilk, { adet: 1, beklenenAdet: 2 });
      const kalan = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1 AND karar IS NULL AND iptal_zamani IS NULL', [x.id]))!.id;
      await t.kararVer({ ...h!, kayit: kalan }, ikinci, { adet: 1, beklenenAdet: 1 });
      assert.equal(await redler(x), 5, `${ilk}, ${ikinci}`);
      assert.deepEqual(await t.parcalar(x), { 'OP10 red': 1, 'OP20 serbest': 8 });
    }
  });

  test('art arda iki kayıt kendi payını kırmızıya alır', async () => {
    const x = await ac('ret');
    await t.say(x.id, 10, 9);
    const [a, b] = await t.hataliylaBitir(x.id, 6, 1, 2);
    await t.kararVer(a!, 'red');
    assert.equal(await redler(x), 5);
    await t.kararVer(b!, 'red');
    assert.equal(await redler(x), 15);
    await t.kalaniSay(x.id, 6);
    assert.deepEqual(await t.parcalar(x), { 'OP10 red': 3, 'ürün serbest': 6 });
  });

  test('istasyonda payın yarısı varken red: olan kadarı kırmızı, bulunamayan söylenir; gelince kalanı kırmızı olur', async () => {
    const x = await ac('ret', '35');
    await t.basla(x.id); await t.sayimYaz(x.id, 5);
    const h = await t.hatali(x.id, 2);
    await t.bitir(x.id);
    const uyari = await uyariOf(t.kararVer(h, 'red'));
    assert.equal(await redler(x), 5);
    assert.match(uyari, /5/);
    await t.lotluVer(x.id, x.ham, '20');
    assert.equal(await redler(x), 10, 'gelen malzemeden kalan pay');
    await t.lotluVer(x.id, x.ham, '10');
    assert.equal(await redler(x), 10, 'bir kez');
  });

  for (const sira of ['malzeme redden önce', 'malzeme redden sonra'] as const) test(`malzemesi gelmeden sayılıp biten iş: ${sira}`, async () => {
    const x = await ac('terminal', '0');
    await t.basla(x.id); await t.sayimYaz(x.id, 6);
    const h = await t.hatali(x.id, 2);
    await t.bitir(x.id);
    let uyari = '';
    if (sira === 'malzeme redden sonra') { uyari = await uyariOf(t.kararVer(h, 'red')); assert.match(uyari, /10/); }
    await t.lotluVer(x.id, x.ham, '45');
    if (sira === 'malzeme redden önce') assert.equal(await uyariOf(t.kararVer(h, 'red')), '');
    assert.deepEqual(await t.parcalar(x), { 'ham red': 2, 'OP10 serbest': 7 });
    await t.kalaniSay(x.id, 7);
    assert.deepEqual(await t.parcalar(x), { 'ham red': 2, 'ürün serbest': 7 });
    await eksisiz(x);
  });

  test('ham maddesi elle verilmiş işte hareket ve uyarı yok; yarısı elle verilmişse yalnız istasyondan gelen kadarı', async () => {
    const x = await ac('ret');
    await t.verildi(x, '45');
    let [h] = await t.hataliylaBitir(x.id, 7, 2);
    assert.equal(await uyariOf(t.kararVer(h!, 'red')), '');
    assert.equal(await redler(x), 0);
    const y = await ac('ret');
    await t.verildi(y, '5');
    [h] = await t.hataliylaBitir(y.id, 7, 2);
    const once = await t.parcalar(y);
    await t.kararVer(h!, 'red');
    assert.deepEqual([once, await t.parcalar(y)], [{ 'ham serbest': 1, 'OP10 serbest': 7 }, { 'ham red': 1, 'OP10 serbest': 7 }]);
  });

  test('bölünmüş işin partisinde ayrılan: partinin payı kırmızı olur, öteki partinin parçası değişmez', async () => {
    const { x, parti, oteki, h } = await t.dagitilmis(2);
    await t.kararVer(h[0]!, 'red');
    assert.deepEqual(await t.parcalar(x), { 'OP10 red': 2, 'OP10 serbest': 4, 'OP20 serbest': 3 });
    await t.kalaniSay(parti, 3);
    await t.kalaniSay(oteki, 4);
    assert.deepEqual(await t.parcalar(x), { 'OP10 red': 2, 'ürün serbest': 7 });
    await eksisiz(x);
  });

  test('parti önceki operasyondan önce ayrılmış, parça ana işe yazılmışken: reddedilen pay ana işin ayrılanından kırmızı olur', async () => {
    for (const rota of [DUZ, ONCULLU]) {
      const x = await ac('ret', '45', rota), parti = await t.kolAyir(x.id, 2, 5, 40);
      await t.say(x.id, 10, 9);
      const [h] = await t.hataliylaBitir(parti, 3, 2);
      assert.equal(await uyariOf(t.kararVer(h!, 'red')), '');
      assert.deepEqual(await t.parcalar(x), { 'OP10 red': 2, 'OP10 serbest': 4, 'OP20 serbest': 3 }, rota.ad);
    }
  });

  test('kuraldan önce reddedilmiş kayıt: parçası serbest dururken gelen malzeme kırmızı olmaz; parça elle çıktıktan sonra gelen de olmaz', async () => {
    for (const cikti of [false, true]) {
      const x = await ac('ret');
      const [h] = await t.hataliylaBitir(x.id, 7, 2);
      await t.o().sahip.sorgu("UPDATE uretim_emirleri_hatali_kaydi SET karar = 'red', rework_is_emri_id = NULL, tekrar_is_emri_id = NULL, karar_zamani = now(), karar_kisi_id = $2 WHERE id = $1", [h!.kayit, t.kim('yonetici').id]);
      if (cikti) {
        const c = await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.ham, konumId: x.konum, miktar: '10', cikisNedeni: 'fire', uretimEmriId: x.id });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
      }
      await t.lotluVer(x.id, x.ham, '45');
      assert.equal(await redler(x), 0, cikti ? 'parça çıkmış' : 'parça duruyor');
    }
  });

  test('redden sonra sayım azaltılıp yeniden yazılınca kırmızı aynı kalır', async () => {
    const x = await ac('ret');
    await t.say(x.id, 10, 9);
    await t.basla(x.id); await t.sayimYaz(x.id, 6);
    const h = await t.hatali(x.id, 2);
    await t.kararVer(h, 'red');
    await t.sayimYaz(x.id, -3);
    assert.equal(await redler(x), 10);
    await t.sayimYaz(x.id, 3);
    assert.deepEqual(await t.parcalar(x), { 'OP10 red': 2, 'OP20 serbest': 7 });
  });

  test('karar iki kez aynı anda verilince parça bir kez kırmızı olur; aynı andaki sayım da biter', async () => {
    const x = await ac('ret');
    await t.say(x.id, 10, 9);
    await t.basla(x.id); await t.sayimYaz(x.id, 4);
    const h = await t.hatali(x.id, 2);
    const sonuc = await Promise.allSettled([t.kararVer(h, 'red'), t.kararVer(h, 'red'), t.sayimYaz(x.id, 2)]);
    assert.deepEqual(sonuc.map((s) => s.status).sort(), ['fulfilled', 'fulfilled', 'rejected'], JSON.stringify(sonuc));
    assert.deepEqual(await t.parcalar(x), { 'OP10 red': 2, 'OP20 serbest': 7 });
    await eksisiz(x);
  });

  test('kırmızıya alınan parçayı ne kendi işi ne başka iş kullanır', async () => {
    const x = await ac('ret');
    await t.say(x.id, 10, 9);
    const [h] = await t.hataliylaBitir(x.id, 7, 2);
    await t.kararVer(h!, 'red');
    await assert.rejects(t.say(x.id, 30, 9), /yetmiyor; 10 eksik/);
    assert.equal(await redler(x), 10);
    assert.equal((await t.parcalar(x))['ürün serbest'], undefined);
  });

  for (const biri of ['lotsuz', 'tedarikçi lotlu'] as const) test(`parça başına iki malzeme, biri lotsuz öteki ${biri}: ikisinin de payı kırmızı olur`, async () => {
    const x = await ac('ret', biri === 'lotsuz' ? '45' : '0', { ad: 'iki malzemeli', malzemesiz: [], adimlar: [{ op: 10, ham: '5', ikinci: '2' }, { op: 20 }] });
    if (biri !== 'lotsuz') await t.lotluVer(x.id, x.ham, '45');
    const [h] = await t.hataliylaBitir(x.id, 7, 2);
    assert.equal(await uyariOf(t.kararVer(h!, 'red')), '');
    assert.deepEqual(await t.o().sahip.sorgu("SELECT malzeme_id AS k, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id IN ($1, $2) AND kalite_durumu = 'red' GROUP BY 1 ORDER BY 1", [x.ham, x.ikinci]),
      [{ k: x.ham, m: 10 }, { k: x.ikinci, m: 4 }]);
  });

  test('bir çubuktan 57 parça: kesirli pay sayımın düşeceğiyle aynı yuvarlanır, artık kalmaz', async () => {
    for (const hataliAdet of [1, 2, 3]) {
      t.kanalSec('ret');
      const k = await t.kur({ adet: 57, birAdet: '0.0175', stok: '0.998', birim: 'adet' });
      const [h] = await t.hataliylaBitir(k.id, 57 - hataliAdet, hataliAdet);
      assert.equal(await uyariOf(t.kararVer(h!, 'red')), '');
      const satirlar = await t.o().sahip.sorgu<{ s: number | null; q: string; m: number }>('SELECT statu_id AS s, kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 GROUP BY 1, 2 HAVING sum(miktar) <> 0', [k.ham]);
      assert.deepEqual(satirlar.filter((r) => r.s === null).map((r) => r.q), ['red'], JSON.stringify(satirlar));
      await t.kalaniSay(k.id, 57 - hataliAdet);
      assert.deepEqual((await t.o().sahip.sorgu<{ q: string }>('SELECT kalite_durumu AS q FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0', [k.ham])).map((r) => r.q), ['red']);
    }
  });

  test('ilk parça kararı beklerken hatalı reddedilir, sonra ilk parça da reddedilir: iki kırmızı toplanır', async () => {
    const x = await ac('ret');
    await t.makineVer(x.id);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), x.id));
    await t.yolla((db) => emirSayim(db, t.kim('operator'), x.id, { tur: 'saglam', adet: 1 }));
    const h = await t.hatali(x.id, 2);
    await t.kararVer(h, 'red');
    assert.deepEqual(await t.parcalar(x), { 'OP10 karar_bekliyor': 1, 'ham red': 2, 'ham serbest': 6 });
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.id, 'ret'));
    assert.deepEqual(await t.parcalar(x), { 'OP10 red': 1, 'ham red': 2, 'ham serbest': 6 });
  });

  test('işin gördüğü malzeme ayırınca da redden sonra da aynıdır', async () => {
    const x = await ac('ret');
    await t.basla(x.id); await t.sayimYaz(x.id, 2);
    const gorulen = async (): Promise<unknown> => {
      const c = await t.istek<IsMalzemeleriCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(t.istasyon())}`);
      return c.govde.isler.filter((i) => i.uretimEmriId === x.id && i.opNo === 10).map((i) => i.malzemeler.map((m) => [m.gereken, m.istasyonda, m.eksik]));
    };
    const h = await t.hatali(x.id, 2);
    const beklerken = await gorulen();
    await t.kararVer(h, 'red');
    assert.deepEqual([beklerken, await gorulen()], [[[['20', '20', false]]], [[['20', '20', false]]]]);
  });

  test('iş bitmiş, parça depoya dönmüşken red: depodaki malzeme kırmızı olmaz, bulunamayan söylenir', async () => {
    const x = await ac('ret');
    const [h] = await t.hataliylaBitir(x.id, 7, 2);
    await t.kalaniSay(x.id, 7);
    const c = await t.istek('yonetici', 'POST', '/stok/tasima', { malzemeId: x.ham, kaynakKonumId: x.konum, hedefKonumId: await t.depoGozu(), miktar: '10', aciklama: null });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.match(await uyariOf(t.kararVer(h!, 'red')), /10 kg kadarı .* bulunamadı/);
    assert.equal(await redler(x), 0);
  });

  test('karar ile teslim aynı anda: ikisi de biter, parça bir kez kırmızı olur', async () => {
    for (let i = 0; i < 4; i += 1) {
      const x = await ac('ret', '35');
      await t.basla(x.id); await t.sayimYaz(x.id, 5);
      const h = await t.hatali(x.id, 2);
      await t.bitir(x.id);
      await Promise.all([t.kararVer(h, 'red'), t.lotluVer(x.id, x.ham, '20')]);
      assert.equal(await redler(x), 10);
      await eksisiz(x);
    }
  });
});
