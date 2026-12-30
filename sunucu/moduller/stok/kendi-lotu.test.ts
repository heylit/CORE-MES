import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { kendiLotuYollari } from './kendi-lotu-ortak.test.ts';
import { ayirmadanDus, korunanMiktar } from './kurallar.ts';
import { ayirmayiGeriVer } from './servis/emir-kapanisi.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { bekleyenlereDagit, emirAcildiYansit, rezerveyiAsmasin } from './servis/rezerve.ts';
import { hareketYaz } from './sorgular.ts';

// 5594: işin kendi kartındaki ham maddesi başka işe söz verilmez ve o işe her zaman verilir. Y numaraları kabul maddeleridir. Veriler uydurmadır.

describe('stok: işin kendi lotunun korunması, saf kural', () => {
  test('korunan, hâlâ gereken kadardır (Y5, Y7)', () => {
    const k = (lotta: bigint, gereken: bigint, ayrilan = 0n, firmada = 0n): bigint => korunanMiktar({ lotta, gereken, ayrilan, firmada });
    assert.deepEqual([k(45n, 45n), k(50n, 45n), k(20n, 45n), k(45n, 0n), k(45n, 45n, 45n), k(45n, 45n, 15n), k(45n, 45n, 0n, 45n), k(45n, 45n, 60n)], [45n, 45n, 20n, 0n, 0n, 30n, 0n, 0n]);
  });
  test('karşılıksız ayırma sondan düşer', () => {
    const l = [{ id: 1, miktar: 10n }, { id: 2, miktar: 0n }, { id: 3, miktar: 5n }];
    assert.deepEqual(ayirmadanDus(l, 7n), [{ id: 3, miktar: 5n }, { id: 1, miktar: 2n }]);
    assert.deepEqual([ayirmadanDus(l, 0n), ayirmadanDus(l, 99n).length], [[], 2]);
  });
});

describe('stok: işin kendi lotu, lot akışı açık (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = hataliElleOrtami('stok_kendi_lotu', { lotlu: true });
  const { s, goz, gonder, kabul, bekle, bekleyenIs, dagit, ayrilan, yanlisAyir, partisi, oldu, iade, alir, teslimAl, depoda, neden, eksi } = kendiLotuYollari(t);
  before(() => t.kisiEkle('depocu', 'depo'));

  test('Y1: iş için hazırlanan malzeme bekleyen başka işe ayrılmaz, iş onu alır', async () => {
    const a = await t.kur({ stok: '0' });
    await t.lotluVer(a.id, a.ham, '45');
    const b = await bekleyenIs(a.ham);
    // Hazırlık listesi doğurduğu lotu toplama yerinde bırakır; lot aynı lottur, yeri değiştirilir.
    await s().sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1', [a.ham, (await s().tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'kabul' LIMIT 1"))!.id]);
    await dagit(a.ham);
    assert.deepEqual(await ayrilan(a.ham, a.id, b.id), [0, 0]);
    const kabulYeri = (await s().tek<{ k: number }>('SELECT konum_id AS k FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [a.ham]))!.k;
    await teslimAl(await gonder(a, { kaynak: kabulYeri, hedef: a.konum, miktar: '45', lotSahibi: a.id }), '45');
    assert.deepEqual([await ayrilan(a.ham, b.id), await t.toplam(a.ham)], [[0], 45]);
  });
  test('Y4, Y2: depoya dönen lot korunur; yeni gelen iki işe de öncelik ne olursa olsun yeter', async () => {
    for (const oncelikA of [1, 4]) {
      const a = await depoda();
      const b = await bekleyenIs(a.ham);
      await dagit(a.ham);
      assert.deepEqual(await ayrilan(a.ham, b.id), [0]);
      await bekle(a.id, oncelikA);
      await kabul(a.ham, '45');
      assert.deepEqual(await ayrilan(a.ham, b.id), [45], `öncelik ${oncelikA}`);
      assert.ok((await ayrilan(a.ham, a.id))[0]! + 45 <= 90);
      oldu(await alir(a, '45'));
      assert.deepEqual(await ayrilan(a.ham, b.id), [45]);
    }
  });
  test('Y3, Y3b: önceden yanlış ayrılmış lotu işi alır; karşılığı kalmayan ayırma düşer, o iş yeniden bekler', async () => {
    const a = await depoda();
    const b = await bekleyenIs(a.ham);
    await yanlisAyir(a.ham, b.id, 45);
    await teslimAl(await alir(a, '45'), '45');
    assert.deepEqual(await ayrilan(a.ham, b.id), [0]);
    const no = (await s().tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [a.id]))!.n;
    assert.deepEqual(await neden(a.ham, b.id), [{ tur: 'kaldir', m: 45, neden: `Malzeme ${no} için hazırlanmıştı` }]);
    for (let n = 0; n < 3; n += 1) await t.say(a.id, 9);
    await kabul(a.ham, '45');
    assert.deepEqual(await ayrilan(a.ham, b.id), [45]);
    assert.equal(await eksi(a.ham), 0);
  });
  test('Y3: parça parça alınırken ayırma da parça parça düşer; karşılığı olan kısım kalır', async () => {
    const a = await depoda();
    const b = await bekleyenIs(a.ham);
    await yanlisAyir(a.ham, b.id, 45);
    for (const [miktar, kalan] of [['20', 25], ['20', 5], ['5', 0]] as const) {
      await teslimAl(await alir(a, miktar), miktar);
      assert.deepEqual(await ayrilan(a.ham, b.id), [kalan], miktar);
    }
    for (let n = 0; n < 3; n += 1) await t.say(a.id, 9);
    assert.deepEqual([await ayrilan(a.ham, b.id), await eksi(a.ham)], [[0], 0]);
    const c = await depoda();
    const d = await bekleyenIs(c.ham);
    await kabul(c.ham, '30');
    await s().sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [c.ham]);
    await yanlisAyir(c.ham, d.id, 45);
    oldu(await alir(c, '45'));
    assert.deepEqual(await ayrilan(c.ham, d.id), [30]);
  });
  test('Y3: iki iş lotunu aynı anda alınca üçüncünün karşılıksız ayrılanı bütünüyle düşer', async () => {
    for (let tur = 0; tur < 10; tur += 1) {
      const a = await depoda();
      const c = await bekleyenIs(a.ham);
      await t.lotluVer(c.id, a.ham, '45');
      const b = await bekleyenIs(a.ham, 10);
      await yanlisAyir(a.ham, b.id, 90);
      await s().sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1 AND miktar > 0', [a.ham, await goz()]);
      for (const x of await Promise.all([alir(a, '45'), alir(c, '45'), ...(tur % 2 === 0 ? [] : [dagit(a.ham)])])) if (x) oldu(x);
      assert.deepEqual([await ayrilan(a.ham, b.id), await eksi(a.ham)], [[0], 0], `tur ${tur}`);
    }
  });
  test('Y3: kendi lotunun karşıladığı ayrılan düşmez; yalnız fazlası düşer, bölünmüş işte de', async () => {
    for (const bolunmus of [false, true]) {
      const a = await depoda();
      const [b, d] = [await bekleyenIs(a.ham, 10), await bekleyenIs(a.ham)];
      for (const x of [b, d]) await t.lotluVer(x.id, a.ham, '45');
      // Bölünmüş işin 45'inin 25'i ana işin, 20'si kolun lotundadır; ayrılanın hepsi kolun adınadır.
      const dKolu = bolunmus ? await t.kolAyir(d.id, 1, 4) : d.id;
      await s().sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1 AND miktar > 0', [a.ham, await goz()]);
      await s().sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [a.ham]);
      for (const [e, m] of [[a.id, 45], [b.id, 90], [dKolu, 45]] as const) await yanlisAyir(a.ham, e, m);
      const alinan: [Dizi, string][] = [[a, '45'], [b, '45'], ...(bolunmus ? [[d, '25'], [{ ...d, id: dKolu }, '20']] as [Dizi, string][] : [[d, '45']] as [Dizi, string][])];
      for (const [x, m] of alinan) {
        oldu(await alir(x, m));
        assert.deepEqual(await ayrilan(a.ham, a.id, b.id, dKolu), [45, 45, 45], `bölünmüş: ${bolunmus}`);
      }
    }
  });
  test('S3: birden çok işte önce en son ayrılacak olanınki düşer; kapanmış işe dokunulmaz', async () => {
    const a = await depoda();
    const [acil, sonraki, kapali] = [await bekleyenIs(a.ham, 5, 1), await bekleyenIs(a.ham, 5, 3), await bekleyenIs(a.ham, 5, 4)];
    for (const [e, m] of [[acil, 25], [sonraki, 20], [kapali, 10]] as const) await yanlisAyir(a.ham, e.id, m);
    await s().sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [kapali.id]);
    oldu(await alir(a, '30'));
    assert.deepEqual(await ayrilan(a.ham, acil.id, sonraki.id, kapali.id), [15, 0, 10]);
  });
  test('Y3c: ayrılanı sevkiyat alanındaki parçası karşılıyorsa düşmez', async () => {
    const a = await depoda();
    const b = await bekleyenIs(a.ham, 5, 4), oteki = await bekleyenIs(a.ham, 5, 1);
    await t.lotluVer(b.id, a.ham, '45');
    const alan = (await s().tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), $1, 'ORN', 'sevkiyat' FROM stok_depo RETURNING id", [`KL-${randomUUID().slice(0, 6).toUpperCase()}`]))!.id;
    await s().sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE miktar > 0 AND parti_id IN (SELECT id FROM stok_parti WHERE malzeme_id = $1 AND uretim_emri_id = $3)', [a.ham, alan, b.id]);
    await s().sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [a.ham]);
    await yanlisAyir(a.ham, b.id, 45);
    await yanlisAyir(a.ham, oteki.id, 10);
    oldu(await alir(a, '45'));
    assert.deepEqual(await ayrilan(a.ham, b.id, oteki.id), [45, 0]);
  });
  test('Y3c: ayrılanı firmadaki malzemesi karşılıyorsa düşmez, yanlış ayrılan düşer', async () => {
    const a = await depoda();
    const oteki = await bekleyenIs(a.ham, 5, 1), b = await bekleyenIs(a.ham, 5, 4);
    await t.lotluVer(b.id, a.ham, '45');
    const firmada = (await s().tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, ad, tur, firmasiz_fason) SELECT min(id), $1, 'ORN', 'fason', true FROM stok_depo RETURNING id", [`KF-${randomUUID().slice(0, 6).toUpperCase()}`]))!.id;
    const partiId = (await partisi(a.ham, b.konum, b.id))!;
    await t.tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'transfer', malzemeId: a.ham, miktar: '45', kisiId: t.yonetici(), partiId, partiSecimi: 'kisi', kaynakKonumId: b.konum, hedefKonumId: firmada, uretimEmriId: b.id, aciklama: 'ORN' }));
      for (const [konumId, fark] of [[b.konum, -45_000n], [firmada, 45_000n]] as const) await bakiyeDegistir(db, { malzemeId: a.ham, konumId, partiId, statuId: null, kaliteDurumu: 'serbest', fark });
    });
    await s().sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [a.ham]);
    await yanlisAyir(a.ham, b.id, 45);
    await yanlisAyir(a.ham, oteki.id, 10);
    oldu(await alir(a, '45'));
    assert.deepEqual(await ayrilan(a.ham, b.id, oteki.id), [45, 0]);
  });
  test('Y3d: istasyondaki eksi toplamı düşürse de serbest miktar yetiyorsa karşılığı duran ayırma düşmez', async () => {
    const a = await depoda();
    const b = await bekleyenIs(a.ham);
    await kabul(a.ham, '45');
    assert.deepEqual(await ayrilan(a.ham, b.id), [45]);
    await s().sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', -10, now())", [a.ham, (await t.kur({ stok: '0' })).konum]);
    oldu(await alir(a, '20'));
    assert.deepEqual(await ayrilan(a.ham, b.id), [45]);
  });
  test('Y3d: başka işin eksisi toplamı düşürse de düşen, taşınandan çok değildir', async () => {
    const a = await depoda();
    const b = await bekleyenIs(a.ham, 10);
    await yanlisAyir(a.ham, b.id, 90);
    await s().sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', -30, now())", [a.ham, b.konum]);
    oldu(await alir(a, '20'));
    assert.deepEqual(await ayrilan(a.ham, b.id), [70]);
  });
  test('Y3e: iş lotunu alırken öteki işin ayırması yeniden dağıtılır; 20 turda kilitlenme ve eksi yok', async () => {
    for (let tur = 0; tur < 20; tur += 1) {
      const a = await depoda();
      const b = await bekleyenIs(a.ham);
      await yanlisAyir(a.ham, b.id, 45);
      const [x] = await Promise.all([alir(a, '45'), kabul(a.ham, '45'), dagit(a.ham)]);
      oldu(x);
      await dagit(a.ham);
      assert.deepEqual([await ayrilan(a.ham, b.id), await eksi(a.ham)], [[45], 0], `tur ${tur}`);
    }
  });
  test('Y3e: iş lotunu alırken ayırması düşen iş sayar; 20 turda veritabanı hiç kilitlenmez', async () => {
    const kilitlenme = async (): Promise<number> => (await s().tek<{ n: number }>('SELECT deadlocks::int AS n FROM pg_stat_database WHERE datname = current_database()'))!.n;
    const once = await kilitlenme();
    for (let tur = 0; tur < 20; tur += 1) {
      const a = await depoda();
      const b = await bekleyenIs(a.ham);
      await s().sorgu('DELETE FROM uretim_emirleri_is_emri_bileseni WHERE malzeme_no <> $2 AND is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [b.id, a.ham]);
      await t.lotluVer(b.id, a.ham, '45');
      await t.basla(b.id);
      await s().sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [a.ham]);
      await yanlisAyir(a.ham, b.id, 45);
      const [x] = await Promise.all([alir(a, '45'), t.sayimYaz(b.id, 3), dagit(a.ham)]);
      oldu(x);
      assert.equal(await eksi(a.ham), 0, `tur ${tur}`);
    }
    await new Promise((bitti) => { setTimeout(bitti, 1500); });
    assert.equal(await kilitlenme(), once);
  });
  test('Y5: ihtiyaçtan artan dönen kısım başka işe ayrılabilir', async () => {
    const a = await t.kur({ stok: '50' });
    await iade(a, '50');
    const b = await bekleyenIs(a.ham);
    await dagit(a.ham);
    assert.deepEqual(await ayrilan(a.ham, b.id), [5]);
  });
  test('Y6, Y21: iptal olan işin lotu ayrılabilir; durdurulan iş açıktır; adet değişince koruma da değişir', async () => {
    const durumlu = async (sql: string): Promise<number> => {
      const a = await depoda();
      const b = await bekleyenIs(a.ham);
      await s().sorgu(sql, [a.id]);
      await dagit(a.ham);
      return (await ayrilan(a.ham, b.id))[0]!;
    };
    assert.equal(await durumlu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1"), 45);
    // Durdurulan iş kayıtta başlamış durur.
    assert.equal(await durumlu("UPDATE uretim_emri SET durum = 'basladi', baslama = now() WHERE id = $1"), 0);
    assert.equal(await durumlu('UPDATE uretim_emri SET adet = 5 WHERE id = $1'), 20);
    assert.equal(await durumlu('UPDATE uretim_emri SET adet = 12 WHERE id = $1'), 0);
  });
  test('Y7, Y22: işin ayrılanı ve bütün lotları birlikte ihtiyacı kadar korunur', async () => {
    const a = await depoda('30');
    await t.lotluVer(a.id, a.ham, '30');
    const b = await bekleyenIs(a.ham);
    await dagit(a.ham);
    assert.deepEqual(await ayrilan(a.ham, b.id), [15]);
    const c = await depoda();
    await yanlisAyir(c.ham, c.id, 25);
    const d = await bekleyenIs(c.ham);
    await dagit(c.ham);
    // 45'in 25'i ayrılan, 20'si lotla korunur; başkasına kalan yok.
    assert.deepEqual(await ayrilan(c.ham, c.id, d.id), [25, 0]);
    await kabul(c.ham, '45');
    assert.deepEqual(await ayrilan(c.ham, c.id, d.id), [25, 45]);
  });
  test('Y8: lot işin istasyonundayken de başka işe ayrılmaz', async () => {
    const a = await t.kur({ stok: '45' });
    const b = await bekleyenIs(a.ham);
    await dagit(a.ham);
    assert.deepEqual(await ayrilan(a.ham, b.id), [0]);
  });
  test('Y9: bölünen işte ana işin ve kolun lotu ihtiyaçları kadar korunur', async () => {
    const a = await depoda();
    const kol: Dizi = { ...a, id: await t.kolAyir(a.id, 1, 4) };
    const b = await bekleyenIs(a.ham);
    await dagit(a.ham);
    assert.deepEqual(await ayrilan(a.ham, b.id), [0]);
    await yanlisAyir(a.ham, b.id, 45);
    oldu(await alir(a, '25'));
    assert.deepEqual(await ayrilan(a.ham, b.id), [20]);
    oldu(await alir(kol, '20'));
    assert.deepEqual(await ayrilan(a.ham, b.id), [0]);
  });
  test('Y10: sayım ile ayırma aynı anda, 20 tur: eksi ve karşılıksız ayırma yok', async () => {
    for (let tur = 0; tur < 20; tur += 1) {
      const a = await t.kur({ stok: '45' });
      const b = await bekleyenIs(a.ham);
      await t.basla(a.id);
      await Promise.all(tur % 2 === 0 ? [t.sayimYaz(a.id, 8), dagit(a.ham)] : [dagit(a.ham), t.sayimYaz(a.id, 8)]);
      assert.deepEqual([await ayrilan(a.ham, b.id), await eksi(a.ham)], [[0], 0], `tur ${tur}`);
    }
  });
  test('Y11b, Y25: başka iş adına sarf onayla, işi yazılmadan çıkış sorulmadan geçer', async () => {
    const a = await depoda();
    const b = await bekleyenIs(a.ham);
    const cikis = async (is: number | null, miktar: string) => t.istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/cikis', {
      malzemeId: a.ham, konumId: await goz(), partiId: await partisi(a.ham, await goz()), miktar, cikisNedeni: is === null ? 'diger' : 'uretime_sarf', ...(is === null ? { aciklama: 'ORN' } : { uretimEmriId: is, baskaIsOnayi: [{ uretimEmriId: a.id, miktar: '10' }] }) });
    const c = await cikis(b.id, '10');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const d = await cikis(null, '5');
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal(await t.toplam(a.ham), 30);
  });
  test('Kural 1 yalnız yer değiştirmededir: stoktan çıkışta başka işin ayrılanı durdurur, ayırma düşmez', async () => {
    const a = await depoda();
    const b = await bekleyenIs(a.ham);
    await yanlisAyir(a.ham, b.id, 45);
    const c = await t.istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/cikis', { malzemeId: a.ham, konumId: await goz(), partiId: await partisi(a.ham, await goz()), miktar: '45', cikisNedeni: 'uretime_sarf', uretimEmriId: a.id });
    assert.deepEqual([c.durum, /ayrılmamış 0 var/u.test(c.govde.mesaj ?? ''), await ayrilan(a.ham, b.id)], [400, true, [45]], JSON.stringify(c.govde));
  });
  test('Y20: açılışta stoktan ayırma, talepte seçilen iş ve bitişi geri alma da başka işin lotunu almaz', async () => {
    const a = await depoda();
    const b = await bekleyenIs(a.ham);
    await s().sorgu('DELETE FROM stok_emir_rezerve_istegi WHERE uretim_emri_id = $1', [b.id]);
    await t.tx((db) => emirAcildiYansit(db, { uretimEmriId: b.id, kisiId: t.yonetici(), stoktanRezerve: true }));
    assert.deepEqual(await ayrilan(a.ham, b.id), [0]);
    await t.tx((db) => bekleyenlereDagit(db, t.yonetici(), [a.ham], { onde: new Map([[a.ham, new Set([b.id])]]), haric: new Map() }));
    assert.deepEqual(await ayrilan(a.ham, b.id), [0]);
    await s().sorgu("INSERT INTO stok_rezerve_kaydi (malzeme_id, statu_id, uretim_emri_id, tur, miktar, neden, kisi_id) VALUES ($1, NULL, $2, 'kaldir', 45, 'Emir bitti', $3)", [a.ham, b.id, t.yonetici()]);
    assert.equal(await t.tx((db) => ayirmayiGeriVer(db, { uretimEmriId: b.id, kisiId: t.yonetici() })), 'eksik');
    assert.deepEqual(await ayrilan(a.ham, b.id), [0]);
  });
  test('Y23: sayılan kısım ihtiyaçtan düşer, kalan lot kesirli de olsa tam korunur', async () => {
    const a = await t.kur({ stok: '22.473', birAdet: '2.497' });
    await t.basla(a.id);
    await t.sayimYaz(a.id, 3);
    const kalan = (await s().tek<{ m: string }>('SELECT miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL AND miktar > 0', [a.ham]))!.m;
    assert.equal(kalan, '12.485');
    // Lotun işlenmiş kısmı istasyonda durur; ham kısmı depoya alınır.
    await s().sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1 AND statu_id IS NULL AND miktar > 0', [a.ham, await goz()]);
    const b = await bekleyenIs(a.ham);
    await dagit(a.ham);
    assert.deepEqual(await ayrilan(a.ham, b.id), [0]);
    await kabul(a.ham, '1');
    assert.deepEqual(await ayrilan(a.ham, b.id), [1]);
  });
  test('Y24: kırmızı ya da karar bekleyen lot ne korunur ne ayrılır; şartlı lot korunur', async () => {
    for (const hedef of ['karar_bekliyor', 'red', 'sartli'] as const) {
      const a = await depoda();
      const [konumId, b] = [await goz(), await bekleyenIs(a.ham)];
      const partiId = await partisi(a.ham, konumId);
      await t.tx((db) => kaliteDegistir(db, t.yonetici(), { malzemeId: a.ham, konumId, partiId, statuId: null, kaynak: 'serbest', hedef, miktar: 45_000n, uretimEmriId: a.id, aciklama: 'ORN karar' }));
      await kabul(a.ham, '20');
      assert.deepEqual(await ayrilan(a.ham, b.id), [20], hedef);
    }
  });
  test('Alt parça işinin ürettiği malzeme onun ham maddesi değildir: korunmaz, ayrılanı olan iş kaybetmez', async () => {
    const a = await t.kur({ stok: '0' });
    const ureten = await t.kur({ stok: '0' });
    await s().sorgu('UPDATE uretim_emri SET malzeme_no = $2 WHERE id = $1', [ureten.id, a.ham]);
    const lot = (await s().tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id) VALUES ($1, $2, $3, $4) RETURNING id::int', [a.ham, `ORN-${randomUUID().slice(0, 6)}`, ureten.id, t.yonetici()]))!.id;
    await s().sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', 45, now())", [a.ham, await goz(), lot]);
    const b = await bekleyenIs(a.ham);
    await dagit(a.ham);
    assert.deepEqual(await ayrilan(a.ham, b.id), [45]);
    const tasi = t.tx((db) => rezerveyiAsmasin(db, a.ham, null, ureten.id, 45_000n, { yerDegistirir: { konumId: ureten.konum, partiId: lot, kalite: 'serbest', hedefKonumId: a.konum, kisiId: t.yonetici() } }));
    await assert.rejects(tasi, /ayrılmamış 0 var/u);
    assert.deepEqual(await ayrilan(a.ham, b.id), [45]);
  });
  test('Değişmez: 40 rastgele dizide ayrılan serbest toplamı, başkasının ayrılanı işin lotu dışında kalanı aşmaz, her iş kendi lotunu alır', async () => {
    let tohum = 5594;
    const rast = (n: number): number => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return tohum % n; };
    for (let d = 0; d < 40; d += 1) {
      const lot = 5 + rast(60), yeni = rast(3) === 0 ? 0 : 1 + rast(70);
      const a = await depoda(String(lot));
      const isler = [a, await bekleyenIs(a.ham, 1 + rast(6), 1 + rast(4)), await bekleyenIs(a.ham, 1 + rast(6), 1 + rast(4))];
      if (rast(2) === 0) await bekle(a.id, 1 + rast(4));
      for (let n = 0; n < 2; n += 1) { if (rast(2) === 0) await dagit(a.ham); for (let k = n === 0 ? yeni : 0; k > 0; k -= lot) await kabul(a.ham, String(Math.min(k, lot))); }
      await dagit(a.ham);
      const [benim, x, y] = await ayrilan(a.ham, ...isler.map((e) => e.id)) as [number, number, number];
      const ne = JSON.stringify({ d, lot, yeni, benim, x, y });
      assert.ok(benim + x + y <= lot + yeni && x + y <= lot + yeni - Math.min(lot, 45), ne);
      oldu(await alir(a, String(Math.min(lot, 45))));
      assert.deepEqual(await ayrilan(a.ham, isler[1]!.id, isler[2]!.id), [x, y], ne);
    }
  });
});

describe('stok: işin kendi lotu, lot akışı kapalı (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = hataliElleOrtami('stok_kendi_lotu_kapali');
  const { bekleyenIs, dagit, ayrilan } = kendiLotuYollari(t);
  test('Y11: lotsuz malzemede bugünkü sonuç: istasyonda duran da ayrılır', async () => {
    const a = await t.kur({ stok: '45' });
    const b = await bekleyenIs(a.ham);
    await dagit(a.ham);
    assert.deepEqual(await ayrilan(a.ham, b.id), [45]);
  });
});
