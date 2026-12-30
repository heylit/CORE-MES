import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { elleFasonOrtami } from './bolunen-lot-elle-fason-ortak.test.ts';

// 5607: gidiş ile dönüşün öteki yolları. Her dizide kardeş partinin satırları yerinde kalır. Veriler uydurmadır.
describe('elle malzeme verilip bölünen işin fasonu: düzeltme, aktarım, hasar, ret, karışık kaynak ve yarış (lot akışı açık)', () => {
  const t = elleFasonOrtami('stok_bolunen_elle_yol');
  const kapali = elleFasonOrtami('stok_bolunen_elle_kapali', { lotlu: false });
  const { o, istek, gidis, donusYazildi, say, lotlar, eskiGibi, kurIki: kur, bitirIki: bitir, denge } = t;

  test('eski gidiş sıfıra düzeltilir, yeniden gönderilir: parça taşınır, kardeşinki yerinde kalır', async () => {
    const g = await kur();
    await eskiGibi(g.x, async () => { await gidis(g.xa, 5); await gidis(g.xb, 4); });
    const c = await t.gidisDuzelt(g.xa, 0);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await lotlar(g.x), [[g.x.k.id, 'firma', 'serbest', 20], [g.a, 'istasyon', 'serbest', 25]]);
    assert.equal(await gidis(g.xa, 5), 0);
    await denge(g.x, 45);
    await donusYazildi(g.xa, 5); await donusYazildi(g.xb, 4);
    await bitir(g);
  });
  test('bir gidiş düzeltmeden önce, biri sonra, ikisi dönmüş; son gidiş düzeltilir: parça onay sorulmadan geri gelir', async () => {
    const g = await kur();
    await gidis(g.xb, 4);
    await eskiGibi(g.x, () => gidis(g.xa, 2));
    await gidis(g.xa, 3);
    await donusYazildi(g.xa, 2);
    const c = await t.gidisDuzelt(g.xa, 0);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await lotlar(g.x), [[g.a, 'giris', 'serbest', 10], [g.a, 'istasyon', 'serbest', 15], [g.b, 'firma', 'serbest', 20]]);
    assert.equal(await gidis(g.xa, 3), 0);
    await donusYazildi(g.xa, 3); await donusYazildi(g.xb, 4);
    await bitir(g);
  });
  test('eski gidiş, araya kardeşin dönüşü giren iki kısmi dönüş: ikisi aynı lota girer', async () => {
    const g = await kur();
    await eskiGibi(g.x, async () => { await gidis(g.xa, 5); await gidis(g.xb, 4); });
    await donusYazildi(g.xa, 2);
    assert.deepEqual(await lotlar(g.x), [[g.x.k.id, 'firma', 'serbest', 35], [g.a, 'giris', 'serbest', 10]]);
    await donusYazildi(g.xb, 4);
    await donusYazildi(g.xa, 3);
    assert.deepEqual(await lotlar(g.x), [[g.a, 'giris', 'serbest', 25], [g.b, 'giris', 'serbest', 20]]);
    assert.deepEqual([await t.kartlar(g.a), await t.kartlar(g.b)], [[5], [4]]);
    await bitir(g);
  });
  test('partinin bir gidişi düzeltmeden önce, biri sonra: dönüş ikisini de bulur', async () => {
    const g = await kur();
    await eskiGibi(g.x, () => gidis(g.xa, 3));
    await gidis(g.xa, 2); await gidis(g.xb, 4);
    assert.deepEqual(await lotlar(g.x), [[g.x.k.id, 'firma', 'serbest', 15], [g.a, 'firma', 'serbest', 10], [g.b, 'firma', 'serbest', 20]]);
    await donusYazildi(g.xa, 5); await donusYazildi(g.xb, 4);
    assert.deepEqual(await lotlar(g.x), [[g.a, 'giris', 'serbest', 25], [g.b, 'giris', 'serbest', 20]]);
    await bitir(g);
  });
  test('firmadakinden çok dönüş reddedilir: devir de geri alınır; aynı istek iki kez tek devirdir', async () => {
    const g = await kur();
    await eskiGibi(g.x, async () => { await gidis(g.xa, 5); await gidis(g.xb, 4); });
    const once = await lotlar(g.x), iz = () => o().sahip.tek('SELECT (SELECT count(*) FROM stok_hareketi)::int AS h, (SELECT count(*) FROM stok_refakat_partisi)::int AS r');
    const onceIz = await iz();
    assert.equal((await t.donus(g.xa, 6)).durum, 409);
    assert.deepEqual([await lotlar(g.x), await iz()], [once, onceIz]);
    const govde = { tur: 'satin_alma', satirlar: [{ malzemeId: g.x.k.ham, miktar: '5', fasonIsi: { isEmriId: g.xa.isEmriId }, siparisSatirId: await t.hizmetSiparisi(g.x.firma) }] }, kimlik = randomUUID();
    for (let i = 0; i < 2; i += 1) { const c = await istek('yonetici', 'POST', '/stok/mal-kabul', govde, kimlik); assert.equal(c.durum, 200, JSON.stringify(c.govde)); }
    assert.deepEqual(await lotlar(g.x), [[g.x.k.id, 'firma', 'serbest', 20], [g.a, 'giris', 'serbest', 25]]);
    await donusYazildi(g.xb, 4);
    await bitir(g);
  });
  for (const eski of [false, true]) test(`kaynağında muayeneli dönüşte hasar bir, ${eski ? 'eski' : 'yeni'} gidiş: hasarlı düşer, kardeşinki yerinde`, async () => {
    const g = await kur('45', true, { kontrol: 'eski', fasonEk: { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 1 } });
    const gonder = async (): Promise<void> => { await gidis(g.xa, 5); await gidis(g.xb, 4); };
    if (eski) await eskiGibi(g.x, gonder); else await gonder();
    await t.muayeneOnayla(g.xa, 4, 1);
    await donusYazildi(g.xa, 4, { fasonIsi: { isEmriId: g.xa.isEmriId, hasarAdet: 1 } });
    assert.deepEqual((await lotlar(g.x)).map((r) => [r[0], r[1], r[3]]), [...eski ? [[g.x.k.id, 'firma', 20]] : [], [g.a, 'giris', 20], ...eski ? [] : [[g.b, 'firma', 20]]]);
  });
  for (const eski of [false, true]) test(`firmadan firmaya aktarım, ${eski ? 'eski' : 'yeni'} gidiş: parça ikinci firmaya partinin lotunda geçer, kardeşinki yerinde`, async () => {
    const sonFason = await t.fasonFirmasi();
    const g = await kur('45', true, { kontrol: 'eski', fasonEk: { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 1 }, sonFason });
    const gonder = async (): Promise<void> => { await gidis(g.xa, 5); await gidis(g.xb, 4); };
    if (eski) await eskiGibi(g.x, gonder); else await gonder();
    const c = await istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: g.xa.isEmriId, saglamAdet: 5, hurdaAdet: 0 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await t.firmada(g.x), await t.firmada({ ...g.x, firma: sonFason })], [[[10, 20]], [[10, 25]]]);
    assert.deepEqual(await t.satiri(g.x, g.a), [[g.a, 'firma', 'serbest', 25]]);
  });
  test('partiler ayrı firmada, eski gidiş: yalnız dönen firmadaki parça devredilir', async () => {
    const g = await kur(), ikinci = await t.fasonFirmasi();
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2 WHERE id = $1', [g.xb.isEmriId, ikinci]);
    const xb = { ...g.xb, firma: ikinci };
    await eskiGibi(g.x, async () => { await gidis(g.xa, 5); await gidis(xb, 4); });
    await donusYazildi(g.xa, 5);
    assert.deepEqual([await t.firmada(g.x), await t.firmada(xb), await lotlar(g.x)], [[], [[10, 20]], [[g.x.k.id, 'firma', 'serbest', 20], [g.a, 'giris', 'serbest', 25]]]);
    await donusYazildi(xb, 4);
    await bitir({ ...g, xb });
  });
  test('karışık kaynak: 10 kg elle, 35 kg lottan; yalnız elle verilen pay sonradan geçer, lottaki iki kez sayılmaz', async () => {
    const g = await kur('10');
    const once = await lotlar(g.x), payi = (e: number): number => once.filter((r) => r[0] === e).reduce((n, r) => n + Number(r[3]), 0);
    assert.ok(Math.abs(payi(g.a) + payi(g.b) + payi(g.x.k.id) - 35) < 0.0005, JSON.stringify(once));
    const kardes = await t.satiri(g.x, g.b);
    assert.equal(await gidis(g.xa, 5), 0);
    assert.deepEqual([(await t.satiri(g.x, g.a)), await t.satiri(g.x, g.b)], [[[g.a, 'firma', 'serbest', 25]], kardes]);
    await denge(g.x, 45);
    assert.equal(await gidis(g.xb, 4), 0);
    assert.deepEqual(await lotlar(g.x), [[g.a, 'firma', 'serbest', 25], [g.b, 'firma', 'serbest', 20]]);
    await donusYazildi(g.xa, 5); await donusYazildi(g.xb, 4);
    await denge(g.x, 45);
    await bitir(g);
  });
  test('kesirli ağırlık: 9 parçada 10 kg; yuvarlama kırıntısı üst lotta kalmaz', async () => {
    const g = await kur('9.999', true, { birAdet: '1.111', stok: '9.999' });
    assert.deepEqual([await gidis(g.xa, 5), await gidis(g.xb, 4)], [0, 0]);
    await donusYazildi(g.xa, 5); await donusYazildi(g.xb, 4);
    assert.deepEqual(await t.satiri(g.x, g.x.k.id), []);
    await bitir(g);
  });
  test('iki malzemeli iş: biri elle verilmiş, öteki lottan', async () => {
    const g = await kur('45', true, { ikinciOp: 30 });
    await gidis(g.xa, 5); await gidis(g.xb, 4);
    await donusYazildi(g.xa, 5); await donusYazildi(g.xb, 4);
    await bitir(g);
    assert.equal(await t.toplam(g.x.k.ikinci), 0);
  });
  test('ilk operasyonun dördü sayılmışken kalan beş partilere dağıtılır: gidiş ve dönüş partinin lotunda, sayılanınki yerinde', async () => {
    const x = await t.isKur();
    await t.verildi(x.k, '45');
    await t.basla(x.k.id); await t.sayimYaz(x.k.id, 3);
    const [a, b] = await t.dagit(x.k.id, [3, 2]) as [number, number];
    await say(a, 3); await say(b, 2);
    const xa = await t.kolIsi(x, a), xb = await t.kolIsi(x, b);
    assert.deepEqual([await gidis(xa, 3), await gidis(xb, 2)], [0, 0]);
    assert.deepEqual([await t.satiri(x, a), await t.satiri(x, b)], [[[a, 'firma', 'serbest', 15]], [[b, 'firma', 'serbest', 10]]]);
    await donusYazildi(xa, 3); await donusYazildi(xb, 2);
    assert.deepEqual([await t.satiri(x, a), await t.satiri(x, b)], [[[a, 'giris', 'serbest', 15]], [[b, 'giris', 'serbest', 10]]]);
    await denge(x, 45);
  });
  test('elle verilen eksik: 45 yerine 30 kg; ilk giden kardeşin payını bitirmez, sonuç lot akışı kapalıyken çıkanla aynı', async () => {
    const olc = async (ort: typeof t) => {
      const x = await ort.isKur({ stok: '30' });
      await ort.verildi(x.k, '30');
      const [a, b] = await ort.dagit(x.k.id, [5, 4]) as [number, number], xa = await ort.kolIsi(x, a), xb = await ort.kolIsi(x, b);
      ort.kanalSec('terminal');
      try { await ort.say(a, 5); await ort.say(b, 4); } finally { ort.kanalSec('ret'); }
      const uyari = ort.uyarilar.splice(0).map((u) => u.replace(/\(.*?\)/u, ''));
      const eksi = [await ort.gidis(xa, 5), await ort.gidis(xb, 4)], firma = await ort.firmada(x), elle = await ort.elleKalan(x);
      await ort.donusYazildi(xa, 5); await ort.donusYazildi(xb, 4);
      return [eksi, firma, elle, uyari, await ort.toplam(x.k.ham), await ort.pay(a, x.k.ham), await ort.pay(b, x.k.ham)];
    };
    const acik = await olc(t);
    assert.deepEqual(acik.slice(0, 3), [[0, 0], [[10, 45]], 0]);
    assert.deepEqual(acik, await olc(kapali));
  });
  for (const eski of [false, true]) test(`dönüş belgesinin düzeltilmesi reddedilir, hiçbir satır değişmez; ${eski ? 'eski' : 'yeni'} gidiş`, async () => {
    const g = await kur();
    const gonder = async (): Promise<void> => { await gidis(g.xa, 5); await gidis(g.xb, 4); };
    if (eski) await eskiGibi(g.x, gonder); else await gonder();
    const siparisSatirId = await t.hizmetSiparisi(g.x.firma), satir = (miktar: string) => ({ malzemeId: g.x.k.ham, miktar, fasonIsi: { isEmriId: g.xa.isEmriId }, siparisSatirId });
    const k = await istek<{ belge: { id: number } }>('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [satir('5')] });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    const once = await lotlar(g.x);
    assert.equal((await istek('yonetici', 'POST', `/stok/mal-kabuller/${k.govde.belge.id}/duzelt`, { satirlar: [satir('3')] })).durum, 409);
    assert.deepEqual(await lotlar(g.x), once);
    await donusYazildi(g.xb, 4);
    await bitir(g);
  });
  test('gidişten sonra elle verilen geri alınamaz ya da lot akışı kapalıyken çıkanla aynı sonucu verir', async () => {
    const olc = async (ort: typeof t) => {
      const x = await ort.isKur(), h = await ort.verildi(x.k, '45');
      const [a, b] = await ort.dagit(x.k.id, [5, 4]) as [number, number];
      await ort.say(a, 5); await ort.say(b, 4);
      await ort.gidis(await ort.kolIsi(x, a), 5);
      const c = await ort.istek<{ kod?: string }>('yonetici', 'POST', `/stok/hareketler/${h}/geri-al`, { gerekce: 'Deneme geri alma' });
      return [c.durum, c.govde.kod ?? null, await ort.firmada(x), await ort.toplam(x.k.ham)];
    };
    assert.deepEqual(await olc(t), await olc(kapali));
  });
  // Sıra bölmedekiyle aynıdır: elle verilen havuzu, üst işin lotu, bakiye. Lot dışarıda tutulurken bekleyen istek bakiye satırı tutmamalı.
  for (const yol of ['gidiş', 'eski gidişin dönüşü'] as const) test(`${yol}: üst işin lotunu beklerken bakiye satırı kilitli değildir`, async () => {
    const g = await kur(yol === 'gidiş' ? '10' : '45');
    if (yol !== 'gidiş') await eskiGibi(g.x, () => gidis(g.xa, 5));
    const siparis = await t.hizmetSiparisi(g.x.firma);
    let istekSozu: Promise<{ durum: number; govde: unknown }> | null = null, bekleyen = 0, toplamSatir = -1, bos = -2;
    await o().sahip.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 FOR UPDATE', [g.x.k.id]);
      istekSozu = yol === 'gidiş' ? t.gidisYaz(g.xa, 5) : istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: g.x.k.ham, miktar: '5', fasonIsi: { isEmriId: g.xa.isEmriId }, siparisSatirId: siparis }] });
      for (let i = 0; i < 100 && bekleyen === 0; i += 1) {
        await new Promise((c) => setTimeout(c, 50));
        bekleyen = (await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0"))!.n;
      }
      toplamSatir = (await o().sahip.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1', [g.x.k.ham])).length;
      bos = await o().sahip.tx(async (b) => (await b.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE SKIP LOCKED', [g.x.k.ham])).length);
    });
    const c = await istekSozu!;
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([bekleyen, bos], [1, toplamSatir]);
    assert.ok(toplamSatir > 0);
  });
  test('gidiş ile ana işin yeniden bölünmesi aynı anda, yirmi tur: ikisi de yazılır, toplam değişmez', async () => {
    for (let i = 0; i < 20; i += 1) {
      const x = await t.isKur();
      await t.verildi(x.k, '10');
      await say(x.k.id, 9);
      const kol = await t.kolIsi(x, await t.kolAyir(x.k.id, 2, 4)), surum = await t.surum(x.k.id);
      const [g, b] = await Promise.all([t.gidisYaz(kol, 4), istek('planlama', 'POST', `/adimli-emirler/${x.k.id}/bol`, { adimSira: 2, adet: 2, birlesmeOpNo: 30, surum })]);
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      assert.ok(b.durum === 200 || b.durum === 409, JSON.stringify(b.govde));
      assert.equal((await t.firmada(x))[0]?.[1], 20);
      await denge(x, 45);
    }
  });
});
