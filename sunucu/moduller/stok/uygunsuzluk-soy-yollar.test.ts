// 5504: alış lotunun kaydı, birleşmiş, devredilmiş, geri gönderilmiş, geri alınmış ve kg'lı malzemede ile aynı anda yapılan iki işlemde.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { lotaDevret } from './servis/uretim-lotu.ts';
import { BIRAK, soyOrtami, type SoyIsi } from './uygunsuzluk-soy-ortak.test.ts';

describe('5504 uygunsuzluk ve lotun soyu: yollar ve eşzamanlılık (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = soyOrtami('stok_uyg_soy_yollar');
  const { ac, ayir, kaydet, kapandi, kapat, kur, lot, lotuBol, toplam, ver } = t;

  test('K27: birleşmiş üretim lotu, geldiği alış lotunun ve birleştiği eski lotun kaydında bulunur', async () => {
    for (const kim of ['lt', 'ul'] as const) {
      const x = await kur(true, { sayilan: 0, b: 0 }), ul2 = await ver(x.a, x.lt.parti, 10);
      const { yeni } = await t.olur(t.istek<{ yeni: { id: number } }>('yonetici', 'POST', '/stok/uretim-lotlari/birlestir', { lotIdler: [x.ul.kart, ul2.kart] }));
      const birlesik = await lot(await t.ekle('SELECT id::int FROM stok_parti WHERE refakat_partisi_id = $1 AND malzeme_id = $2', [yeni.id, x.hm]));
      await ac(`k27-${kim}`, { lot: x[kim].no });
      assert.deepEqual([await toplam(x, x.lt), await toplam(x, birlesik)], [kim === 'lt' ? [0, 0, 10] : [10, 0, 0], [0, 0, 30]]);
    }
  });
  test('K27: işten depoya dönen parça bir kez sayılır, kapanışta hepsi bırakılır', async () => {
    const x = await kur(true, { sayilan: 0 });
    const { teslim } = await t.olur(t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: x.hm, miktar: '6', statuId: null, partiId: x.ul.parti, kaynak: { istasyonId: x.a.ist.id }, hedef: { konumId: t.yer.depo.konum }, uretimEmriId: null, kartOnayi: true, not: null, kaynakKimligi: crypto.randomUUID() }));
    await t.teslimAl(teslim, 6);
    const g = { lot: x.lt.no }, c = await ac('k27g', g);
    assert.deepEqual(await toplam(x), [0, 0, 40]);
    await kapandi('k27g', g, c.surum, BIRAK);
    assert.deepEqual(await toplam(x), [40, 0, 0]);
  });
  test('K23: kayıt açıkken işin lotundan elle çıkışın geri alınışı kayda katılır; kapandıktan sonra serbest döner', async () => {
    for (const kapali of [false, true]) {
      const x = await kur(true, { sayilan: 0 }), k = `k23-${String(kapali)}`, g = { lot: x.lt.no };
      const cikis = await t.olur(t.istek<{ hareketIdler: number[] }>('yonetici', 'POST', '/stok/cikis', { malzemeId: x.hm, konumId: x.a.ist.konum, partiId: x.ul.parti, miktar: '4', cikisNedeni: 'diger', aciklama: 'ORN çıkış' }));
      const c = await ac(k, g);
      assert.deepEqual(await toplam(x), [0, 0, 36]);
      if (kapali) await kapandi(k, g, c.surum, BIRAK);
      await t.olur(t.istek('yonetici', 'POST', `/stok/hareketler/${String(cikis.hareketIdler[0])}/geri-al`, {}));
      assert.deepEqual(await toplam(x), kapali ? [40, 0, 0] : [0, 0, 40]);
    }
  });
  test('K17: firmadaki ve fasondan dönüp giriş kontrolü bekleyen parça da ayrılır, dönüş kırmızı girer; lot akışı kapalıykenkiyle aynı', async () => {
    for (const lotlu of [true, false]) for (const dondu of [false, true]) {
      const x = await kur(lotlu, { sayilan: 35, a: 35, b: 10, adet: 55 }), k = `k17-${String(lotlu)}-${String(dondu)}`, g = { lot: x.lt.no };
      await t.bitir(x.a.id, await t.isEmriNo(x.a.id, 10));
      const kol = await t.kismiFason(x.a.id, 3, await t.fasonFirma());
      if (dondu) await t.dondu(kol, 3);
      const c = await ac(k, g);
      assert.deepEqual(await toplam(x), [0, 0, 55]);
      if (!dondu) { await t.dondu(kol, 3); assert.deepEqual(await toplam(x), [0, 0, 55]); }
      await kapandi(k, g, c.surum, BIRAK);
      assert.deepEqual(await toplam(x), [55, 0, 0]);
    }
  });
  test('elle verilen ikinci alış lotu işin lotuna geçmişse onun kaydı da işin lotunu kapsar; geçiş geri alınınca kapsamaz', async () => {
    for (const geri of [false, true]) {
      const x = await kur(true, { sayilan: 0, b: 0 });
      await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: x.hm, miktar: '6', konumId: x.a.ist.konum }] }));
      const lt2 = await lot(await t.ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [x.hm])), kisi = await t.ekle('SELECT acan_kisi_id AS id FROM stok_refakat_partisi WHERE id = $1', [x.ul.kart]);
      const id = await t.o().vt.tx((db) => lotaDevret(db, kisi, { aciklama: 'ORN devir', malzemeId: x.hm, konumId: x.a.ist.konum, kaynakParti: lt2.parti, hedefParti: x.ul.parti, miktar: '4', uretimEmriId: x.a.id }));
      if (geri) await t.olur(t.istek('yonetici', 'POST', `/stok/hareketler/${String(id)}/geri-al`, {}));
      await ac(`elle-${String(geri)}`, { lot: lt2.no });
      assert.deepEqual([await toplam(x, lt2), await toplam(x, x.ul), await toplam(x, x.lt)], geri ? [[0, 0, 6], [20, 0, 0], [20, 0, 0]] : [[0, 0, 2], [0, 0, 24], [20, 0, 0]]);
    }
  });
  test('K28: kesirli miktarla verilen malzemede kayıt lotun hepsini ayırır, yazılan kesirli miktar korunur', async () => {
    const x = await kur(true, { sayilan: 0, a: 12.345, b: 7.055, adet: 40.5 });
    await ac('k28', { lot: x.lt.no });
    assert.deepEqual((await toplam(x)).map((m) => Math.round(m * 1000)), [0, 0, 40500]);
    const y = await kur(true, { sayilan: 0, a: 12.345, b: 7.055, adet: 40.5 }), c = await ac('k28m', { lot: y.lt.no, miktar: '2,125' }, { sec: (s) => [{ anahtar: s.satirlar.find((r) => r.enCok === '12.345')!.anahtar, miktar: '2.125' }] });
    assert.equal(c.durum, 200);
    assert.deepEqual((await toplam(y, y.ul)).map((m) => Math.round(m * 1000)), [10220, 0, 2125]);
  });
  test('K29: altmış işe verilmiş alış lotunun kaydı iki saniyenin altında', async () => {
    const x = await kur(true, { sayilan: 0, a: 0, b: 0, adet: 200 });
    for (let i = 0; i < 30; i += 1) { await ver(x.a, x.lt.parti, 2); await ver(x.b, x.lt.parti, 2); }
    const bas = performance.now();
    await ac('k29', { lot: x.lt.no });
    const sure = performance.now() - bas;
    assert.deepEqual(await toplam(x), [0, 0, 200]);
    assert.ok(sure < 2000, `${String(Math.round(sure))} ms`);
  });

  // Aynı anda iki işlem, iki sırada ve üç arayla. Çakışan komut 409 ile dönebilir; 500 ve kilitlenme olmaz.
  const yarisi = async (ad: string, iki: (x: SoyIsi, k: string) => Promise<unknown>, son: (x: SoyIsi, k: string) => Promise<void>, g: Parameters<typeof kur>[1] = {}): Promise<void> => {
    let i = 0;
    for (const once of [true, false]) for (const ara of [0, 6, 15]) {
      i += 1;
      const x = await kur(true, g), k = `${ad}-${String(i)}`, bekle = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
      const kayit = async () => { if (!once) await bekle(ara); return kaydet(k, { lot: x.lt.no }); };
      const oteki = async () => { if (once) await bekle(ara); return iki(x, k); };
      const [c, d] = await Promise.allSettled([kayit(), oteki()]);
      assert.ok(c.status === 'fulfilled' && [200, 409].includes(c.value.durum), JSON.stringify(c));
      if (d.status === 'rejected') assert.match(String(d.reason), /409|CAKISMA|Burada 0 var|değişti|uygunsuz|karantina|kırmızı|reddedil/i);
      if (c.status === 'fulfilled' && c.value.durum === 409) await ac(k, { lot: x.lt.no });
      await son(x, k);
    }
  };
  const serbestYok = async (x: SoyIsi): Promise<void> => { assert.equal((await toplam(x))[0], 0); };
  test('K24: kayıt ile aynı anda sayım', () => yarisi('y1', (x) => t.adimaSay(x.a, 10, 3), serbestYok));
  test('K24: kayıt ile aynı anda işin lotunu bölme', () => yarisi('y2', (x) => lotuBol(x.ul, 5), serbestYok, { sayilan: 0 }));
  test('K24: kayıt ile aynı anda alış lotundan işe gönderme; yoldaki parça söylenen ayrı iştir', () => yarisi('y3', (x) => t.yolla(x.b, x.lt.parti, 4), async (x) => {
    const yolda = (await t.o().vt.tek<{ m: number }>("SELECT coalesce(sum(miktar), 0)::float AS m FROM stok_teslim WHERE malzeme_id = $1 AND durum = 'yolda'", [x.hm]))!.m;
    assert.ok((await toplam(x))[0]! <= yolda, `serbest ${String((await toplam(x))[0])}, yolda ${String(yolda)}`);
  }));
  test('K24: aynı alış lotuna aynı anda iki kayıt', () => yarisi('y4', (x, k) => ac(`${k}-iki`, { lot: x.lt.no }), async (x) => { assert.deepEqual(await toplam(x), [0, 0, 40]); }));
  test('K24: kayıt ile aynı anda hatalı parçanın kararı', async () => {
    const kayitlar = new Map<string, Awaited<ReturnType<typeof ayir>>>();
    let i = 0;
    for (const once of [true, false]) for (const ne of ['kabul', 'rework', 'red'] as const) {
      i += 1;
      const x = await kur(true, { sayilan: 14 }), h = await ayir(x.a.id, 2), k = `y5-${String(i)}`;
      kayitlar.set(k, h);
      const iki = [() => kaydet(k, { lot: x.lt.no }), () => t.hataliKarari(h, ne)];
      if (!once) iki.reverse();
      const s = await Promise.allSettled(iki.map((f) => f()));
      assert.deepEqual(s.filter((y) => y.status === 'rejected').map((y) => String((y as PromiseRejectedResult).reason)), []);
      assert.deepEqual(await toplam(x), [0, 0, 40], `${ne} ${String(once)}`);
    }
  });
  test('K24: kapanış ile aynı anda işin lotunu bölme ve hatalı ayırma; bırakılmamış lot kalmaz ya da yeniden sorulur', async () => {
    let i = 0;
    for (const once of [true, false]) for (const bol of [true, false]) {
      i += 1;
      const x = await kur(true, { sayilan: bol ? 0 : 14 }), k = `y6-${String(i)}`, g = { lot: x.lt.no }, c = await ac(k, g);
      const iki: (() => Promise<unknown>)[] = [() => kapat(k, g, c.surum, BIRAK), () => (bol ? lotuBol(x.ul, 5) : ayir(x.a.id, 2))];
      if (!once) iki.reverse();
      const s = await Promise.allSettled(iki.map((f) => f())), kapanis = s[once ? 0 : 1]!;
      assert.equal(kapanis.status, 'fulfilled');
      const { durum, metin } = (kapanis as PromiseFulfilledResult<Awaited<ReturnType<typeof kapat>>>).value;
      assert.ok([200, 409].includes(durum), metin);
      if (durum === 409) await kapandi(k, g, c.surum, BIRAK);
      assert.equal((await toplam(x))[2], 0, `${String(once)} ${String(bol)}`);
    }
  });
  test('defter ve parça geçişi tutar', () => t.tutarli(false));
});
