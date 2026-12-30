// 5504: lotun uygunsuzluğu açıkken hatalı ayrılmış parça. Karar beklerken alınmaz; kararla ya da kaydı geri alınınca lotuna dönünce açık kayda katılır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { lotaDevret } from './servis/uretim-lotu.ts';
import { BIRAK, soyOrtami, type SoyIsi } from './uygunsuzluk-soy-ortak.test.ts';

describe('5504 uygunsuzluk ve hatalı ayrılan parça (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = soyOrtami('stok_uyg_soy_hatali');
  const { ac, ayir, kapandi, kur, lotlari, stok, toplam } = t;
  type Karar = 'kabul' | 'rework' | 'hurda' | 'red';
  const KARARLAR: readonly Karar[] = ['kabul', 'rework', 'hurda', 'red'];
  // Karar uygunsuzluk sayfasındaki yoldan verilir; döner: ekrana yazılan.
  const karar = async (k: { kayit: number; kol: number }, ne: Karar): Promise<string> => {
    // Sayfada yeniden işleme önce kurula öneri olur; burada kurulun kararı doğrudan yazılır.
    if (ne === 'rework') { await t.hataliKarari(k, ne); return ''; }
    const c = await t.olur(t.istek<{ uyari?: string | null; uyarilar?: string[] }>('yonetici', 'POST', `/kalite-merkezi/hatali/${String(k.kayit)}/karar`, { karar: ne, ncrKimlik: `h-${String(k.kayit)}`, ciddiyet: 'Minör', not: 'ORN' }));
    return JSON.stringify(c);
  };
  // A'da 14 sayıldı, 2'si hatalı ayrıldı.
  const hazir = async (lotlu: boolean, b = 10): Promise<SoyIsi & { k: { kayit: number; kol: number } }> => { const x = await kur(lotlu, { sayilan: 14, b }); return { ...x, k: await ayir(x.a.id, 2) }; };

  for (const lotlu of [true, false]) {
    const akis = lotlu ? 'lot akışı açık' : 'lot akışı kapalı', on = lotlu ? 'a' : 'k';
    for (const ne of KARARLAR) test(`K14, K32: alış lotunun kaydı açıkken hatalı parçaya "${ne}": işten serbest parça kalmaz (${akis})`, async () => {
      const x = await hazir(lotlu);
      await ac(`${on}-${ne}`, { lot: x.lt.no });
      const once = await toplam(x);
      assert.equal(once[0], 0);
      await karar(x.k, ne);
      const [serbest, bekleyen, red] = await toplam(x);
      assert.deepEqual([serbest, bekleyen, red], [0, 0, ne === 'hurda' ? 38 : 40]);
    });
  }
  test('K14: kararı bekleyen hatalı parça alınmaz ve söylenir', async () => {
    const x = await hazir(true), c = await ac('k14', { lot: x.lt.no }), h = (await lotlari(x)).get('-H')!;
    assert.deepEqual((await toplam(x, h))[2], 0);
    assert.match(c.metin, /hatalı/);
  });
  test('K32: dönen parça kaydın defterindedir, ekran adedi ve kaydı söyler, kapanışta ötekilerle bırakılır', async () => {
    const x = await hazir(true), g = { lot: x.lt.no }, c = await ac('k32', g), metin = await karar(x.k, 'kabul');
    assert.match(metin, /kararı verilen 2 adet \S+ uygunsuzluğuna katıldı, kırmızı girdi/);
    assert.doesNotMatch(metin, /ayırt edilemedi/);
    assert.deepEqual(await toplam(x), [0, 0, 40]);
    await kapandi('k32', g, c.surum, BIRAK);
    assert.deepEqual(await toplam(x), [40, 0, 0]);
  });
  test('K32: kayıt işin ilk üretim lotuna yazılmışsa ondan ayrılıp dönen parça da katılır, öteki işe taşmaz', async () => {
    for (const ne of ['kabul', 'rework'] as const) {
      const x = await hazir(true);
      await ac(`k32ul-${ne}`, { lot: x.ul.no });
      await karar(x.k, ne);
      assert.deepEqual([await toplam(x), await toplam(x, x.ulB)], [[20, 0, 20], [10, 0, 0]], ne);
    }
  });
  test('K32: yeniden işlenecek parça kendi lotuna kırmızı geçer; kalan lotun parçası ona yazılmaz', async () => {
    const x = await hazir(true);
    await ac('k32w', { lot: x.lt.no });
    const once = await lotlari(x);
    await karar(x.k, 'rework');
    const l = await lotlari(x), w = l.get('-W1')!;
    assert.deepEqual([await toplam(x, w), await toplam(x, l.get('-A')!)], [[0, 0, 2], await toplam(x, once.get('-A')!)]);
  });
  test('K32: hatalı kaydı geri alınınca dönen parça da katılır', async () => {
    const x = await hazir(true);
    await ac('k32i', { lot: x.lt.no });
    await t.olur(t.istek('operator', 'POST', `/uretim-emirleri/${String(x.a.id)}/hatali-kayitlari/${String(x.k.kayit)}/iptal`, {}));
    assert.deepEqual(await toplam(x), [0, 0, 40]);
  });
  test('K32: miktarı yazılmış ve dolmuş kayda dönen parça katılmaz', async () => {
    for (const lotlu of [true, false]) {
      const x = await hazir(lotlu);
      await ac(`k32m-${String(lotlu)}`, { lot: x.lt.no, miktar: 5 });
      await karar(x.k, 'kabul');
      assert.deepEqual(await toplam(x), [35, 0, 5], String(lotlu));
    }
  });
  test('K33: kayıt karardan önce kapanırsa hatalı parça sorulmaz; karar bugünkü gibi işler', async () => {
    for (const ne of KARARLAR) {
      const x = await hazir(true), g = { lot: x.lt.no }, k = `k33-${ne}`, c = await ac(k, g), s = await kapandi(k, g, c.surum, BIRAK);
      assert.ok(!(s.soru ?? []).some((y) => y.lotNo.endsWith('-H')), JSON.stringify(s.soru));
      assert.deepEqual((await toplam(x))[2], 0);
      await karar(x.k, ne);
      assert.deepEqual((await toplam(x))[2], ne === 'red' ? 2 : 0, ne);
    }
  });
  test('K33: "Hurda" ile kapanmış kayıttan sonra kabul edilen parça serbest girer ve kaydın kararı söylenir', async () => {
    const x = await hazir(true), g = { lot: x.lt.no }, c = await ac('k33h', g);
    await kapandi('k33h', g, c.surum, 'Hurda');
    const metin = await karar(x.k, 'kabul');
    assert.deepEqual(await toplam(x), [2, 0, 38]);
    assert.match(metin, /Hurda/);
  });
  test('K32: kayıttan sonra işin lotuna geçen başka malzeme, kararla dönenle birlikte katılmaz', async () => {
    const x = await hazir(true), a = (await lotlari(x)).get('-A')!, konumId = x.a.ist.konum;
    await ac('k32y', { lot: x.lt.no });
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: x.hm, miktar: '3', konumId }] }));
    const lt2 = await t.ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [x.hm]), kisi = await t.ekle('SELECT acan_kisi_id AS id FROM stok_refakat_partisi WHERE id = $1', [a.kart]);
    await t.o().vt.tx((db) => lotaDevret(db, kisi, { aciklama: 'ORN devir', malzemeId: x.hm, konumId, kaynakParti: lt2, hedefParti: a.parti, miktar: '3', uretimEmriId: x.a.id }));
    await karar(x.k, 'kabul');
    assert.deepEqual(await toplam(x), [3, 0, 40]);
  });
  test('K15: alış lotunun kaydı yeniden işlenmiş parçanın lotunu da kapsar; hatalı lotun kendi numarası ona uzanmaz', async () => {
    for (const kim of ['lt', 'h'] as const) {
      const x = await hazir(true);
      await karar(x.k, 'rework');
      const l = await lotlari(x);
      await ac(`k15-${kim}`, { lot: kim === 'lt' ? x.lt.no : l.get('-H')!.no });
      assert.deepEqual(await toplam(x, l.get('-W1')!), kim === 'lt' ? [0, 0, 2] : [2, 0, 0], kim);
    }
  });
  test('K5: yeniden işlenip işe katılan parçanın lotu da işin kaydındadır; ayrı ilerlerken değildir', async () => {
    for (const katildi of [true, false]) {
      const x = await hazir(true);
      await t.reworkYap(x.k, 2);
      if (katildi) { await t.basla(x.k.kol); await t.say(x.k.kol, 2); await t.bitir(x.k.kol); }
      await ac(`k5-${String(katildi)}`, { lot: x.lt.no, emir: x.aNo });
      assert.deepEqual([await toplam(x), await toplam(x, (await lotlari(x)).get('-W1')!)], katildi ? [[20, 0, 20], [0, 0, 2]] : [[22, 0, 18], [2, 0, 0]]);
    }
  });
  test('K7, K10: kararı bekleyen hatalı parça, ürünün parça no\'suyla da seçilebilir gelmez', async () => {
    for (const [i, alanlar] of [(x: SoyIsi) => ({ emir: x.aNo }), (x: SoyIsi) => ({ lot: x.lt.no, emir: x.aNo })].entries()) {
      const x = await hazir(true), h = (await lotlari(x)).get('-H')!, c = await ac(`k7-${String(i)}`, { ...alanlar(x), parcaNo: x.urun, miktar: 5 });
      assert.ok(!(c.soru?.satirlar ?? []).some((s) => s.anahtar.startsWith(`${String(h.parti)}|`)), JSON.stringify(c.soru));
      assert.deepEqual([(await stok(x)).islenen[2], (await toplam(x, h))[2]], [5, 0]);
    }
  });
  test('defter ve parça geçişi tutar', () => t.tutarli(false));
});
