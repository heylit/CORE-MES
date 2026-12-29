import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// 5398 U26, U27: uygunsuzluğun kapanışı ile aynı malzemeden ürün sayan, sayımı azaltan, karar veren iş aynı anda. Sıra kilitle kurulur: işler
// lotun frezedeki satırında beklerken kilit bırakılır, önce gelen önce biter. Gösterim [serbest, bekleyen, kırmızı].
describe('Uygunsuz malzemenin kapanışı ile ürünün işleri aynı anda (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = uygunsuzlukKarariOrtami('kirmizi_yaris');
  const { ac, alindi, basla, bekler, denge, ekle, emirAc, gonder, ilkParca, isEmriNo, kapatmayiDene, kart, kisi, makineEkle, o, op10, say, sorulan, tx, yeniFreze, yer } = t;
  const TAMIR = 'Tamir (müşteri onaylı)';
  let sira = 0;
  const kalite = async (parti: number): Promise<number[]> => {
    const l = await o().vt.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE parti_id = $1 GROUP BY 1', [parti]);
    return ['serbest', 'karar_bekliyor', 'red'].map((q) => l.find((x) => x.q === q)?.m ?? 0);
  };
  const urunu = (e: Emir): Promise<number> => ekle('SELECT max(id)::int AS id FROM stok_parti WHERE uretim_emri_id = $1 AND id <> $2', [e.id, e.parti]);
  // Uygunsuz malzemeden `adet` ürün sayılmış iş; 40'lık lotun 20'si istasyondadır.
  const is = async (adet: number, sayan: (e: Emir, n: number) => Promise<unknown> = (e, n) => say(e.id, n)) => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 2 }), a = `orn-ky-${String(++sira)}`;
    await op10(e, 20); await alindi(await gonder(e, 20), 20); await basla(e.id);
    await ac(a, e.parti);
    if (adet > 0) await sayan(e, adet);
    return { e, a };
  };
  // Pencerede görülen adetlerin tamamıyla kapanış; istek yarış başlamadan hazırlanır.
  const kapatan = async (a: string): Promise<() => Promise<unknown>> => {
    const l = (await sorulan(a)).map((p) => ({ partiId: p.partiId, miktar: p.redMiktar }));
    return async () => (await kapatmayiDene(a, TAMIR, l)).durum;
  };
  const yarisir = async (parti: number, ...isler: (() => Promise<unknown>)[]): Promise<unknown[]> => {
    const baslayan: Promise<unknown>[] = [];
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE parti_id = $1 AND konum_id = $2 AND miktar > 0 FOR UPDATE', [parti, yer.freze.konum]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      for (const [n, yap] of isler.entries()) {
        const p = yap();
        p.catch(() => undefined);
        baslayan.push(p);
        await kilitteBekleyenler(o().sahip, pid, n + 1);
      }
    });
    return (await Promise.allSettled(baslayan)).map((x) => (x.status === 'fulfilled' ? x.value ?? 'tamam' : x.reason instanceof UygulamaHatasi ? x.reason.kod : String(x.reason)));
  };
  const bitince = async (e: Emir, a: string): Promise<void> => {
    // Kapanış yazılmadıysa pencere yeni adetleri gösterir ve kapanır.
    if ((await sorulan(a)).length > 0) assert.equal(await (await kapatan(a))(), 200);
    assert.equal((await kalite(e.parti))[2], 0);
    await denge();
  };

  for (const once of ['kapanis', 'oteki'] as const) {
    const sirala = <T>(kapanis: T, oteki: T): T[] => (once === 'kapanis' ? [kapanis, oteki] : [oteki, kapanis]);
    const adi = once === 'kapanis' ? 'kapanış önce' : 'öteki önce';

    test(`U26 ilk ürün sayılırken, ${adi}: sorulmamış ürün lotu bırakılmaz, sonda ürün serbesttir`, async () => {
      const { e, a } = await is(0);
      const sonuc = await yarisir(e.parti, ...sirala(await kapatan(a), () => say(e.id, 5)));
      // Sayım kırmızı malzemeyi seçmişti; kapanış önce bittiyse o malzeme kalmamıştır, sayım yazılmaz ve operatöre yeniden saydırır.
      assert.deepEqual(sonuc, once === 'kapanis' ? [200, 'CAKISMA'] : ['tamam', 409]);
      if (once === 'kapanis') await say(e.id, 5);
      else assert.deepEqual(await kalite(await urunu(e)), [0, 0, 5]);
      await bitince(e, a);
      assert.deepEqual([await kalite(e.parti), await kalite(await urunu(e))], [[35, 0, 0], [5, 0, 0]]);
    });

    test(`U27 sayım artarken ve azalırken, ${adi}: değişen adetle kapanmaz`, async () => {
      for (const fark of [3, -2]) {
        const { e, a } = await is(5), urun = await urunu(e);
        const sonuc = await yarisir(e.parti, ...sirala(await kapatan(a), () => say(e.id, fark)));
        assert.deepEqual(sonuc, once === 'kapanis' ? [200, 'tamam'] : ['tamam', 409], String(fark));
        // Kapanıştan sonra azaltılan sayımın malzemesi alındığı gibi, kırmızı döner (U17).
        const donen = once === 'kapanis' && fark < 0 ? -fark : 0;
        if (donen === 0) await bitince(e, a);
        assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[35 - fark - donen, 0, donen], [5 + fark, 0, 0]], String(fark));
      }
    });

    test(`U27 ilk parça kararı verilirken, ${adi}: son hâl ardışık yapılmasıyla aynıdır`, async () => {
      for (const karar of ['onay', 'ret'] as const) {
        const { e, a } = await is(5, bekler), urun = await urunu(e), adim = await isEmriNo(e.id, 20);
        const sonuc = await yarisir(urun, ...sirala(await kapatan(a), () => ilkParca(e, karar, adim)));
        // Ret önce bittiyse ürünün bırakılacak parçası kalmamıştır.
        assert.equal(sonuc[once === 'kapanis' ? 0 : 1], once === 'oteki' && karar === 'ret' ? 409 : 200, karar);
        await bitince(e, a);
        assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[35, 0, 0], karar === 'onay' ? [5, 0, 0] : [0, 0, 5]], karar);
      }
    });

    test(`U27 malzemenin ve ürünün uygunsuzluğu birlikte kapanırken, ${adi}: kilitlenme yok, ürün bir kez bırakılır`, async () => {
      const { e, a } = await is(5), urun = await urunu(e), b = `${a}-b`;
      await ac(b, urun);
      const urununki = async () => (await kapatmayiDene(b, TAMIR, [{ partiId: urun, miktar: '5' }])).durum;
      // Ürünün uygunsuzluğu, malzemeninki açıkken ürünü bırakamaz: önce gelirse yeniden sorar.
      assert.deepEqual(await yarisir(urun, ...sirala(await kapatan(a), urununki)), once === 'kapanis' ? [200, 200] : [409, 200]);
      if (once === 'oteki') assert.equal(await urununki(), 200);
      assert.deepEqual([await kalite(e.parti), await kalite(urun)], [[35, 0, 0], [5, 0, 0]]);
      await denge();
    });
  }

  test('U26: malzemeye yazılan adet hâlâ geçerli olsa da o arada sayılan ilk ürün sorulmadan kapanmaz', async () => {
    const { e, a } = await is(0);
    const kapanis = async () => (await kapatmayiDene(a, TAMIR, [{ partiId: e.parti, miktar: '30' }])).durum;
    assert.deepEqual(await yarisir(e.parti, () => say(e.id, 5), kapanis), ['tamam', 409]);
    assert.deepEqual([await kalite(e.parti), await kalite(await urunu(e))], [[0, 0, 35], [0, 0, 5]]);
    await bitince(e, a);
  });

  // Bırakılan ürün üst işe ayrılır: üst iş de ürünün satırları gibi baştan kilitlenir.
  test('U22, U27: üst iş değişirken kapanış onu bekler, ürün üst işe ayrılır', async () => {
    const { e, a } = await is(5), urun = await urunu(e), mamul = await kart('mamul'), planlamaci = await kisi('planlama_proje');
    const urunKarti = await ekle('SELECT malzeme_no AS id FROM uretim_emri WHERE id = $1', [e.id]);
    const rota = await ekle(`INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [mamul, planlamaci.id]);
    const [makine, projeId, tip] = [await makineEkle(yer.freze.id), await ekle('SELECT min(id) AS id FROM projeler_proje'), await ekle("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'KE-TIP'")];
    const { uretimEmriId: ust } = await tx((db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: mamul, adet: 5, teslim: null, kaynakRotaRevizyonId: rota,
      isEmirleri: [{ sira: 1, opNo: 10, ad: 'Adım 10', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, bilesenler: [{ malzemeNo: urunKarti, miktar: '1' }], ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [] }],
    }));
    await o().sahip.sorgu("UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = '0.1' WHERE id = $1", [e.id, ust]);
    const kapanis = await kapatan(a);
    let baslayan: Promise<unknown> = Promise.resolve();
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [ust]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      baslayan = kapanis();
      await kilitteBekleyenler(o().sahip, pid, 1);
      // Kapanış üst işi beklerken hiçbir stok satırını tutmaz: aynı satırı isteyen iş onu beklemeden yürür.
      assert.equal((await db.sorgu('SELECT id FROM stok_bakiye WHERE parti_id = ANY($1::int[]) FOR UPDATE NOWAIT', [[e.parti, urun]])).length > 0, true);
    });
    assert.equal(await baslayan, 200);
    assert.deepEqual(await kalite(urun), [5, 0, 0]);
    assert.equal((await o().vt.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_rezerve WHERE uretim_emri_id = $1', [ust]))!.m, '5.000');
  });
});
