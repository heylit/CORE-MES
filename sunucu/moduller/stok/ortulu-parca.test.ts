import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { ortuluPay } from './kurallar.ts';
import { ortakLotsuzOrtami } from './ortak-lotsuz-satir-ortak.test.ts';
import { eksiYerleriniKilitle } from './servis/eksi-kapat.ts';
import { ortuluParcalar } from './servis/lotsuz-eksi.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { uretimGirdiUyarisi, uretimHazirligi } from './servis.ts';
import * as sorgular from './sorgular.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';

// 4919 D2: A'nın eksisi satırın bakiyesini azaltır; C'nin orada duran kendi parçası yine C'nindir. C onu sayarken "yetmiyor" uyarısı almaz,
// eksi yazılmaz; başka iş o parçayı alamaz. Veriler uydurmadır (ORN-).
test('4919 ortuluPay: işin yola çıkmamış kendi parçası, satırda gerçekten duran kadar', () => {
  const pay = (kendi: number, bakiye: number, otekiEksi: number, gorunen = 0, [kendiYolda, yolda] = [0, 0]) =>
    Number(ortuluPay({ kendi: BigInt(kendi), bakiye: BigInt(bakiye), otekiEksi: BigInt(otekiEksi), kendiYolda: BigInt(kendiYolda), yolda: BigInt(yolda) }, BigInt(gorunen)));
  assert.equal(pay(3, 1, 2, 1), 2, 'L3');
  assert.equal(pay(3, 0, 3), 3, 'L4');
  assert.equal(pay(2, -1, 3), 2, 'C birini saymış');
  assert.equal(pay(3, 2, 2, 2), 1, 'emirsiz 1 de var');
  assert.equal(pay(3, 0, 2), 2, 'C nin birini emirsiz çıkış almış');
  assert.equal(pay(5, 3, 2, 0, [3, 3]), 2, 'üçü yolda');
  assert.equal(pay(5, 7, 2, 0, [3, 3]), 2, 'öteki işin parçası yoldakinin yerine geçmez');
  assert.equal(pay(-2, 1, 0), 0);
});

describe('stok: başka işin eksisi altında duran kendi parçası (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, basla, eksili, lotsuzGetir, emirAc, gonder, hareketSayisi, istasyon, kisiler, istek, makineEkle, net, olur, tx, yeniFreze, o, op10, ayriMakine, ortak, satir, say, statu, ACIK, KAPALI, YERINDE } = ortakLotsuzOrtami('stokortuluparca');
  const SAYILDI = (n: number) => ({ op10: [0, 0], op20: [0, n], ham: -n });
  // İşin frezedeki OP 10'dan çevirdikleri, eskiden yeniye: [miktar, onaylı eksi mi].
  const cevrilenler = async (e: Emir): Promise<[number, boolean][]> => (await o().vt.sorgu<{ m: string; e: boolean }>(
    `SELECT miktar::text AS m, onayli_eksi AS e FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'transfer' AND kaynak_konum_id = $2 AND kaynak_statu_id = $3 AND hedef_statu_id = $4 ORDER BY id`,
    [e.id, yer.freze.konum, statu.get(10), statu.get(20)])).map((x) => [Number(x.m), x.e]);
  const ortulu = async (e: Emir): Promise<number> => Number((await ortuluParcalar(o().vt, [yer.hm]))({ malzemeId: yer.hm, konumId: yer.freze.konum, statuId: statu.get(10)! }, [e.id], 0n)) / 1000;
  const durdurarak = async (f: () => Promise<void>): Promise<void> => {
    const ayar = (d: string) => o().sahip.sorgu(`UPDATE ayar SET deger = to_jsonb($1::text) WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'`, [d]);
    await ayar('durdur');
    try { await f(); } finally { await ayar('gec'); }
  };

  test('L3, L4: C kendi 3 parçasını sayar; malzeme yokken durdurulsa da geçer, eksi yazılmaz, A nın eksisi durur ve lotuyla kapanır', async () => {
    for (const a of [2, 3, 5]) {
      const x = await ortak(a, 3);
      assert.equal(await ortulu(x.c.e), 3);
      await basla(x.c.e.id);
      await durdurarak(() => say(x.c.e.id, 3));
      assert.deepEqual([await cevrilenler(x.c.e), await net(x.c.e), await net(x.a.e), await satir()], [[[3, false]], SAYILDI(3), ACIK(a), -a]);
      await alindi(x.a.t, a);
      assert.deepEqual([await net(x.a.e), await net(x.c.e), await satir()], [KAPALI(a), SAYILDI(3), null]);
    }
  });
  test('C parça parça sayar, fazlası eksidir; sayımını geri alınca parçası yine kendisinindir', async () => {
    const x = await ortak(2, 3);
    await basla(x.c.e.id);
    await say(x.c.e.id, 1);
    await say(x.c.e.id, 1);
    assert.deepEqual([await cevrilenler(x.c.e), await satir(), await ortulu(x.c.e)], [[[1, false], [1, false]], -1, 1]);
    await say(x.c.e.id, -2);
    assert.deepEqual([await net(x.c.e), await net(x.a.e), await satir(), await ortulu(x.c.e)], [YERINDE(3), ACIK(2), 1, 3]);
    await say(x.c.e.id, 3);
    await alindi(x.a.t, 2);
    assert.deepEqual([await net(x.a.e), await net(x.c.e), await satir()], [KAPALI(2), SAYILDI(3), null]);
  });
  test('C nin hurdası da kendi parçasındandır', async () => {
    const x = await ortak(3, 3);
    await basla(x.c.e.id);
    await durdurarak(() => say(x.c.e.id, 1, 'hurda'));
    assert.deepEqual([(await net(x.c.e)).op10, await net(x.a.e), await satir()], [[0, 2], ACIK(3), -1]);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1 AND onayli_eksi AND kaynak_statu_id IS NOT NULL', [x.c.e.id]))!.n, 0);
  });
  test('üçüncü iş C nin örtülü parçasını alamaz: durdurulacaksa yazılmaz, geçilecekse kendi adına eksiye düşer', async () => {
    const x = await ortak(2, 3);
    const d = await emirAc(1);
    await op10(d, 1);
    const t = await gonder(d, 1);
    await ayriMakine(d.id);
    await basla(d.id);
    assert.equal(await ortulu(d), 0);
    const onceki = await hareketSayisi();
    await durdurarak(() => assert.rejects(say(d.id, 1), /istasyon/u));
    assert.equal(await hareketSayisi(), onceki);
    await say(d.id, 1);
    assert.deepEqual([await cevrilenler(d), await satir(), await ortulu(x.c.e)], [[[1, true]], null, 3]);
    await basla(x.c.e.id);
    await say(x.c.e.id, 3);
    assert.deepEqual([await cevrilenler(x.c.e), await satir()], [[[3, false]], -3]);
    await alindi(t, 1);
    assert.deepEqual([await net(d), await net(x.a.e)], [KAPALI(1), ACIK(2)]);
    await alindi(x.a.t, 2);
    assert.deepEqual([await net(x.a.e), await net(x.c.e), await satir()], [KAPALI(2), SAYILDI(3), null]);
  });
  test('C nin yola çıkmış parçası sayılamaz', async () => {
    const x = await ortak(2, 5);
    await gonder({ ...x.c.e, ist: yer.freze }, 3, { partiId: null, hedef: { istasyonId: yer.depo.id } });
    assert.equal(await ortulu(x.c.e), 2);
    await basla(x.c.e.id);
    await durdurarak(() => assert.rejects(say(x.c.e.id, 3), /istasyon/u));
    await durdurarak(() => say(x.c.e.id, 2));
    assert.deepEqual([await cevrilenler(x.c.e), await satir()], [[[2, false]], 1]);
    // Satıra başka işin 4 parçası gelse de C'nin yoldaki 3'ü örtülü sayılmaz.
    const d = await emirAc(4);
    await tx(async (db) => {
      await sorgular.hareketYaz(db, hareket({ tur: 'giris', girisKaynagi: 'uretim', malzemeId: yer.hm, miktar: '4', kisiId: kisiler.get('yonetici')!, uretimEmriId: d.id, hedefKonumId: yer.freze.konum, hedefStatuId: statu.get(10)! }));
      await bakiyeDegistir(db, { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: null, statuId: statu.get(10)!, fark: 4000n });
    });
    assert.equal(await ortulu(x.c.e), 0);
  });
  test('örtülü parçanın sorgu sayısı satırdaki iş sayısıyla artmaz', async () => {
    const olc = () => tx(async (db) => {
      let n = 0;
      await ortuluParcalar(new Proxy(db, { get: (h, ad) => {
        const d = Reflect.get(h, ad) as unknown;
        return typeof d !== 'function' ? d : (...p: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, p); };
      } }), [yer.hm]);
      return n;
    });
    const x = await ortak(2, 3);
    const bir = await olc();
    for (let i = 0; i < 3; i += 1) {
      const d = await emirAc(1);
      await op10(d, 1);
      await gonder(d, 1);
      await ayriMakine(d.id);
      await basla(d.id);
      await say(d.id, 1);
    }
    assert.deepEqual([await olc(), await ortulu(x.c.e)], [bir, 3]);
  });
  test('A nın parçası stokta hiç yokken de C kendi 3 ünü sayar', async () => {
    const x = await ortak(2, 3);
    // A'nın yoldaki lotu depodan çıkmış gibi: statünün toplamı C'nin örtülü parçası kadar eksik kalır.
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_bakiye DISABLE TRIGGER stok_bakiye_defter_topla, DISABLE TRIGGER stok_bakiye_degisiklik, DISABLE TRIGGER stok_bakiye_defter_esit');
      await db.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND parti_id = $3', [yer.hm, statu.get(10), x.a.e.parti]);
      await db.sorgu('ALTER TABLE stok_bakiye ENABLE TRIGGER stok_bakiye_defter_topla, ENABLE TRIGGER stok_bakiye_degisiklik, ENABLE TRIGGER stok_bakiye_defter_esit');
    });
    await basla(x.c.e.id);
    await durdurarak(() => say(x.c.e.id, 3));
    assert.deepEqual(await cevrilenler(x.c.e), [[3, false]]);
  });
  test('operatörün iş malzemesi listesi C nin duran parçasını tam gösterir', async () => {
    for (const a of [2, 3]) {
      const x = await ortak(a, 3);
      const liste = (await olur(istek<IsMalzemeleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(yer.freze.id)}`))).isler;
      const parca = liste.find((i) => i.uretimEmriId === x.c.e.id)?.malzemeler.find((m) => m.tasinan);
      assert.deepEqual([Number(parca?.istasyonda), parca?.eksik], [3, false]);
    }
  });
  test('başlatmada C nin örtülü parçası için "teslim edilmedi" denmez; parçası hiç yokken denir', async () => {
    for (const a of [2, 3, 5]) for (const gelen of [3, 0]) {
      await yeniFreze();
      await eksili(a);
      const c = await emirAc(4, { hamYeri: yer.depo });
      await gonder(c, 4, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: c.ist.id } });
      await op10(c, 4);
      if (gelen > 0) await lotsuzGetir(c, gelen);
      await ayriMakine(c.id);
      const op = (await tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
      const eksikler = (await tx((db) => uretimHazirligi(db, op, { uretimEmriId: c.id, istasyonId: yer.freze.id }))).eksikler;
      const isEmriId = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [c.id]))!.id;
      const uyari = await tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: c.id, isEmriId, istasyonId: yer.freze.id }));
      assert.deepEqual([eksikler.length, (uyari ?? '').includes('bu istasyona teslim edilmedi')], gelen > 0 ? [0, false] : [1, true], `${String(a)} ${String(gelen)}`);
    }
  });
  test('hammadde: C nin istasyondaki lotsuz hammaddesi A nın eksisi altındayken C onu sayar; A geri alınca yalnız kendi eksisi azalır', async () => {
    for (const a of [2, 3]) {
      await yeniFreze();
      const ist = await istasyon('talasli');
      const [ea, ec] = [await emirAc(a, { ist, hamYeri: yer.depo }), await emirAc(3, { ist, hamYeri: yer.depo })];
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 10', [ec.id, await makineEkle(ist.id)]);
      const t = await gonder(ea, a, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: ist.id } });
      await tx(async (db) => {
        await sorgular.hareketYaz(db, hareket({ tur: 'giris', girisKaynagi: 'uretim', malzemeId: yer.hm, miktar: '3', kisiId: kisiler.get('yonetici')!, uretimEmriId: ec.id, hedefKonumId: ist.konum }));
        await bakiyeDegistir(db, { malzemeId: yer.hm, konumId: ist.konum, partiId: null, statuId: null, fark: 3000n });
      });
      await basla(ea.id);
      await say(ea.id, a);
      await basla(ec.id);
      await durdurarak(() => say(ec.id, 3));
      assert.deepEqual([(await net(ea)).ham, (await net(ec)).ham], [-a, 0]);
      assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1 AND onayli_eksi', [ec.id]))!.n, 0);
      await say(ea.id, -1);
      await say(ea.id, 1);
      await alindi(t, a);
      assert.deepEqual([(await net(ea)).ham, (await net(ec)).ham], [0, 0]);
    }
  });
  test('C nin sayımı, satır yokken de o yerin eksisini kapatan kaydı bekler', async () => {
    const x = await ortak(3, 3);
    await basla(x.c.e.id);
    assert.equal(await satir(), null);
    let bitti = false;
    let sayim = Promise.resolve();
    await tx(async (db) => {
      await eksiYerleriniKilitle(db, yer.hm, [{ konumId: yer.freze.konum, statuId: statu.get(10)! }]);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      sayim = say(x.c.e.id, 3).then(() => { bitti = true; });
      // Yalnız bu işlemin yer kilidinde bekleyenler: aynı veritabanını paylaşan öteki test dosyalarının kurulum ve temizlik kilitleri sayılmaz.
      const bekleyen = async () => (await o().sahip.tek<{ l: string[] }>(`SELECT COALESCE(array_agg(locktype), '{}') AS l FROM (SELECT DISTINCT pid, locktype FROM pg_locks WHERE NOT granted) b WHERE $1 = ANY(pg_blocking_pids(b.pid))`, [pid]))!.l;
      for (let i = 0; i < 100 && !bitti && (await bekleyen()).length === 0; i += 1) await new Promise((r) => { setTimeout(r, 50); });
      assert.deepEqual([bitti, await bekleyen()], [false, ['advisory']]);
    });
    await sayim;
    assert.deepEqual([await cevrilenler(x.c.e), await net(x.a.e)], [[[3, false]], ACIK(3)]);
  });
  test('aynı anda: C nin sayımı ile A nın teslimi, C nin sayımı ile üçüncü işinki; parça bir kez kullanılır', async () => {
    for (const once of ['c', 'a', 'd'] as const) {
      const x = await ortak(3, 3);
      const d = await emirAc(1);
      await op10(d, 1);
      await gonder(d, 1);
      await ayriMakine(d.id);
      await basla(d.id);
      await basla(x.c.e.id);
      // Kilitten önce okunan satır o arada değiştiyse bugünkü "yeniden sayın" döner, hiçbir şey yazılmaz; kişi yeniden sayar.
      const tekrarla = async (f: () => Promise<void>) => { try { await f(); } catch (h) { if (!(h instanceof UygulamaHatasi) || h.kod !== 'CAKISMA') throw h; await f(); } };
      // `alindi` ayrılanı önce ve sonra karşılaştırır; aynı anda biten sayım ayrılanı değiştirdiği için burada yalnız teslim alınır.
      const al = () => olur(istek('alan', 'POST', `/stok/teslimler/${String(x.a.t.id)}/teslim-al`, { surum: x.a.t.surum, alinan: '3' }));
      const isler = { c: () => tekrarla(() => say(x.c.e.id, 3)), a: al, d: () => tekrarla(() => say(d.id, 1)) };
      const sira = once === 'a' ? [isler.a, isler.c, isler.d] : once === 'd' ? [isler.d, isler.c, isler.a] : [isler.c, isler.a, isler.d];
      await Promise.all(sira.map((f) => f()));
      assert.deepEqual([await net(x.a.e), await net(x.c.e), await cevrilenler(d), await satir()], [KAPALI(3), SAYILDI(3), [[1, true]], -1], once);
    }
  });
});
