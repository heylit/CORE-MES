// 5411: değişiklik kararı ile uygunsuzluğun birlikte yazılması: hata, yineleme ve aynı anda gelen işler. Sıra kilitle kurulur. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { stokKarariIsleyicisiKaydet } from '../degisiklik-yonetimi/disari.ts';
import { degisiklikKarariOrtami } from './degisiklik-karari-ortak.test.ts';

describe('Değişiklik kararı ve uygunsuzluk birlikte yazılır (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = degisiklikKarariOrtami('stok_degisiklik_karari_yaris');
  const { basla, istek, kaliteKapatir, karar, kararIste, kayitlari, lotEco, lotluEmir, lotta, o, satir, say, tx } = t;
  const sayilar = async () => (await o().vt.tek<Record<string, number>>(
    `SELECT (SELECT count(*)::int FROM kalite_merkezi_belge) AS kayit, (SELECT count(*)::int FROM kalite_merkezi_karantina) AS defter, (SELECT count(*)::int FROM stok_hareketi) AS hareket,
            (SELECT count(*)::int FROM degisiklik_yonetimi_gecmis) AS gecmis, (SELECT count(*)::int FROM degisiklik_yonetimi_olay) AS olay`))!;
  // `pid` işlemini bekleyen başka işlem olana kadar.
  const bekleyenOlsun = async (pid: number, bitti: () => boolean): Promise<void> => {
    for (let i = 0; i < 200; i += 1) {
      if (bitti()) throw new Error('Beklemesi gereken iş kilide takılmadan bitti.');
      if ((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid]))!.n > 0) return;
      await new Promise((r) => { setTimeout(r, 25); });
    }
    throw new Error('Kimse beklemedi.');
  };
  // `tutan` kendi işleminde kilidini alır; `gelen` ona takılınca `tutan` işini bitirir.
  const siraylaCakis = async <T>(tutan: (db: Db) => Promise<void>, gelen: () => Promise<T>, sonra: (db: Db) => Promise<void> = () => Promise.resolve()): Promise<T> => {
    let gelenin: Promise<T> | undefined, bitti = false;
    await tx(async (db) => {
      await tutan(db);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      gelenin = gelen().finally(() => { bitti = true; });
      gelenin.catch(() => undefined);
      await bekleyenOlsun(pid, () => bitti);
      await sonra(db);
    });
    return gelenin!;
  };

  test('uygunsuzluk yazılırken hata olursa karar, geçmiş, olay, numara ve stok birlikte geri alınır; bağ yoksa da karar yazılmaz', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti), once = await sayilar();
    const gercek = stokKarariIsleyicisiKaydet(null);
    assert.ok(gercek);
    try {
      assert.equal((await kararIste(d, 'hurda')).durum, 500);
      stokKarariIsleyicisiKaydet(async (...a) => { assert.ok(await gercek(...a)); throw new Error('ORN arıza'); });
      assert.equal((await kararIste(d, 'hurda')).durum, 500);
    } finally { stokKarariIsleyicisiKaydet(gercek); }
    assert.deepEqual([await sayilar(), await lotta(e.parti), (await satir(d)).verilenKod], [once, [40, 0, 0], null]);
    await karar(d, 'hurda');
    assert.deepEqual(await lotta(e.parti), [0, 0, 40]);
  });

  test('aynı istek ağ kopunca yinelenirse eski sürüm der (409); tek karar, tek uygunsuzluk', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti), istekKimligi = randomUUID();
    const ilk = await kararIste(d, 'hurda', { surum: 1, istekKimligi }), once = await sayilar();
    const yine = await kararIste(d, 'hurda', { surum: 1, istekKimligi });
    assert.deepEqual([ilk.durum, yine.durum], [200, 409]);
    assert.deepEqual([await sayilar(), (await kayitlari(d)).length], [once, 1]);
  });

  test('aynı karara aynı anda iki kişi: biri yazılır, öteki 409; tek uygunsuzluk', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti);
    const c = await Promise.all([kararIste(d, 'hurda', { surum: 1 }), kararIste(d, 'hurda', { surum: 1, kim: 'yonetici' })]);
    assert.deepEqual([c.map((x) => x.durum).sort(), (await kayitlari(d)).length, await lotta(e.parti)], [[200, 409], 1, [0, 0, 40]]);
  });

  test('Kalite bekletilen kaydı kapatırken karar gelir: kapanana not yazılmaz, lot yeni kayıtla yeniden ayrılır', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti);
    await karar(d, 'beklet');
    const kimlik = (await kayitlari(d))[0]!.kimlik;
    // Kapanış ve karar kalite kayıtlarının kilidinde sıraya girer; kapanış önce sıradadır.
    let kapanis: Promise<void> | undefined;
    const c = await siraylaCakis(
      async (db) => { await db.sorgu('LOCK TABLE kalite_merkezi_belge IN SHARE ROW EXCLUSIVE MODE'); },
      async () => { kapanis = kaliteKapatir(kimlik, 'Olduğu gibi kullan (müşteri onaylı)'); await new Promise((r) => { setTimeout(r, 400); }); return kararIste(d, 'hurda'); },
      async () => { await new Promise((r) => { setTimeout(r, 1200); }); });
    await kapanis;
    const l = await kayitlari(d);
    assert.deepEqual([c.durum, l.map((k) => k.govde?.durum), await lotta(e.parti)], [200, ['Kapalı', 'Açık'], [0, 0, 40]]);
    assert.ok(!String(l[0]!.govde!.tanim).includes('Hurdaya ayır'));
  });

  test('karar ile aynı lottan sayım aynı anda: ikisi de yazılır, kilitlenme yok, defter tutar', async () => {
    for (let i = 0; i < 6; i += 1) {
      const e = await lotluEmir(10), d = await lotEco(e.parti);
      await basla(e.id);
      const [c] = await Promise.all([kararIste(d, 'hurda'), say(e.id, 3)]);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const [serbest, bekler, kirmizi] = await lotta(e.parti), u = (await satir(d)).stokEtkisi!;
      assert.deepEqual([serbest, bekler, u.ayrilmayan], [0, 0, []]);
      assert.ok(kirmizi! > 0 && Number(u.uygunsuzluklar[0]!.ayrilan) >= kirmizi!);
    }
  });

  test('sayım stok satırını tutarken gelen karar bekler, kilitlenmeden biter', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti);
    const c = await siraylaCakis(
      async (db) => { await db.sorgu('SELECT 1 FROM uretim_emri WHERE id = $1 FOR UPDATE', [e.id]); await db.sorgu('SELECT 1 FROM stok_bakiye WHERE parti_id = $1 FOR UPDATE', [e.parti]); },
      () => kararIste(d, 'hurda'));
    assert.deepEqual([c.durum, await lotta(e.parti)], [200, [0, 0, 40]]);
  });

  test('karar stok satırında beklerken Kalite de kayıt yazar: sıra kalite, stok; kilitlenme yok', async () => {
    const e = await lotluEmir(), d = await lotEco(e.parti);
    let kalite: Promise<{ durum: number }> | undefined;
    const c = await siraylaCakis(
      async (db) => { await db.sorgu('SELECT 1 FROM stok_bakiye WHERE parti_id = $1 FOR UPDATE', [e.parti]); },
      () => kararIste(d, 'hurda'),
      async () => {
        kalite = istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/orn-yaris-${String(d.id)}/yaz`, { govde: { no: 'orn-yaris', durum: 'Açık', lot: await t.lotNo(e.parti) }, surum: null });
        await new Promise((r) => { setTimeout(r, 300); });
      });
    assert.deepEqual([c.durum, (await kalite!).durum, await lotta(e.parti), (await satir(d)).stokEtkisi!.uygunsuzluklar[0]?.ayrilan], [200, 200, [0, 0, 40], '40']);
  });
});
