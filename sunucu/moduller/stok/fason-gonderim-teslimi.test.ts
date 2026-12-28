import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { DepoGonderimBilgisi, FasonTasimaCevabi, FasonTasiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { rolAl, rolAta } from '../kisiler/disari.ts';
import { type Cevap, type Emir, sartliFasonOrtami } from './sartli-fason-ortak.test.ts';
import { stokAkisKayitlari } from './disari.ts';

// 5415 D8.7: teslim alınmamış parça gönderilirken depo onu aynı kayıtta teslim alır. Veriler uydurmadır (ORN-).
describe('teslim alıp gönderme (gerçek PostgreSQL)', () => {
  const { o, ekle, istek, kisiler, uretilen, cevir, firma, istasyonda, yerde, denge, oda, rafaKoy } = sartliFasonOrtami('stok_fason_gonderim_teslimi');
  let n = 0;
  let salon: number | null = null;
  const alanAc = async (): Promise<number> => {
    salon ??= await ekle("INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ('ORN-FT', 'ORN Salon', 20, 20, 2, $1) RETURNING id", [kisiler.get('yonetici')!]);
    const alanId = await ekle("INSERT INTO atolye_alan (salon_id, tur, ad, x, z, donus, genislik, derinlik) VALUES ($1, 'sevkiyat', 'Sevkiyat alanı', 3, 3, 0, 4, 2) RETURNING id", [salon]);
    return ekle("INSERT INTO stok_konum (depo_id, kod, tur, atolye_alan_id) SELECT id, 'ORN-FT-' || $1::int, 'sevkiyat', $2 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [n += 1, alanId]);
  };
  const tamam = <T>(c: Cevap<T>): Cevap<T>['govde'] => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const parca = (e: Emir, adet: number, gorulenKalan: number) => ({ kaynakKonumId: e.ist.konum, malzemeId: e.malzeme, statuId: e.statu, adet, gorulenKalan, kaynakKimligi: randomUUID() });
  const birak = async (e: Emir, adet: number, gorulenKalan: number) => tamam(await istek<FasonTasiCevabi>('operator', 'POST', `/stok/fason-adimlari/${String(e.op20)}/birak`, parca(e, adet, gorulenKalan)));
  const alanaAl = async (e: Emir, hedefKonumId: number, adet: number, gorulenKalan: number) =>
    tamam(await istek<FasonTasiCevabi>('yonetici', 'POST', `/stok/fason-adimlari/${String(e.op20)}/alana-tasi`, { ...parca(e, adet, gorulenKalan), hedefKonumId }));
  const ozet = async (e: Emir) => {
    const c = tamam(await istek<FasonTasimaCevabi>('yonetici', 'GET', `/stok/fason-adimlari/${String(e.op20)}/tasima`));
    return { kalan: c.kaynaklar.map((k) => k.kalan), bosta: c.kaynaklar.map((k) => k.birakilabilir), acik: c.birakmalar.map((b) => b.adet), alanda: c.alanda };
  };
  const bilgi = async (e: Emir, kim = 'yonetici') => tamam(await istek<DepoGonderimBilgisi>(kim, 'GET', `/stok/depo-gonderim?birak=${encodeURIComponent(`fason:${String(e.op20)}`)}`)).teslim;
  // Pencerenin bildiği sıra: gidişin parçayı alacağı yer ve adet.
  const sirasi = (t: DepoGonderimBilgisi['teslim']) => (t?.siralar[0] ?? []).map((x) => [x.istasyonda ? 'istasyon' : 'depo', x.adet]);
  const depodan = (e: Emir, adet: number, kim = 'yonetici') => istek<{ kalemId: number }>(kim, 'POST', '/stok/depo-gonderim', { birak: `fason:${String(e.op20)}`, tasima: 'firma', eylem: 'gonder', adet });
  const akistan = (e: Emir, adet: number, kim = 'yonetici') => istek<{ tasinamayan: number | null }>(kim, 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.op20)}/fason-gidis`, { adet });
  // Teslim almanın kaydı: adet, kim, kendi bırakmasız kaydı mı.
  const alinanlar = async (e: Emir): Promise<unknown[]> => (await o().vt.sorgu<{ m: number; kisi: string; birakmasiz: boolean }>(
    `SELECT y.miktar::float8 AS m, k.kullanici_adi AS kisi, y.islem_kimligi = f.islem_kimligi AS birakmasiz FROM stok_fason_devri_olayi y JOIN stok_fason_devri f ON f.id = y.devir_id JOIN kisi k ON k.id = y.kisi_id
      WHERE f.uretim_emri_id = $1 AND y.tur = 'alindi' ORDER BY y.id`, [e.id])).map((x) => [x.m / e.birim, x.kisi, x.birakmasiz]);
  const CIKISCI = ['stok.cikis', 'uretim-emirleri.fason', 'uretim-emirleri.oku', 'sevkiyat.is-yaz'];
  const rolsuz = (ad: string, rol: string) => o().vt.tx(async (db) => { await rolAl(db, kisiler.get('yonetici')!, kisiler.get(ad)!, (await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]))!.id); });
  const roluyle = async (ad: string, rol: string, islemler: readonly string[]): Promise<void> => {
    const [r, kisi] = [await ekle('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [rol]), kisiler.get(ad)!];
    for (const i of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [r, i]);
    await o().vt.tx(async (db) => { await rolAta(db, kisiler.get('yonetici')!, kisi, r); });
  };

  for (const rota of ['girdili', 'girdisiz'] as const) {
    test(`plan 41 (${rota}): hiç bırakılmamış 7 parça depodan gönderilir: kimin aldığı yazar, stok bir kez oynar`, async () => {
      const f = await firma();
      const e = await uretilen({ firma: f, rota }, 7, 0);
      const t = await bilgi(e);
      assert.deepEqual([t!.alir, sirasi(t), t!.yerler.map((y) => [y.adet, y.birakan])], [true, [['istasyon', 7]], [[7, null]]]);
      tamam(await depodan(e, 7, 'alan'));
      assert.deepEqual([await alinanlar(e), await istasyonda(e), await yerde(e, { firma: f })], [[[7, 'alan', true]], {}, { serbest: 7 * e.birim }]);
      const kayitlar = (await o().vt.tx((db) => stokAkisKayitlari(db, { bas: null, bit: null, imlec: null, sinir: 500 }))).filter((x) => x.emirId === e.id && (x.tur === 'fason_birakildi' || x.tur === 'fason_devri'));
      assert.deepEqual(kayitlar.map((k) => k.durum), ['alindi_birakmasiz'], 'bırakma satırı çıkmaz');
      await denge();
    });
  }
  test('plan 40: 4 alanda, 3 bırakılmış: 4 gönderilince bırakmaya dokunulmaz; 5 gönderilince yalnız 1 adet istasyondan alınır', async () => {
    for (const [adet, acik, alinan] of [[4, [3], []], [5, [2], [[1, 'yonetici', false]]]] as const) {
      const alan = await alanAc();
      const e = await uretilen({ firma: await firma() }, 7, 0);
      await alanaAl(e, alan, 4, 7);
      const once = (await alinanlar(e)).length;
      await birak(e, 3, 3);
      const t = await bilgi(e);
      assert.deepEqual([sirasi(t), t!.yerler], [[['depo', 4], ['istasyon', 3]], [{ yer: t!.yerler[0]!.yer, adet: 3, birakan: 'Deneme operator' }]]);
      assert.match(t!.yerler[0]!.yer, /^Çıkış alanı: /);
      tamam(await depodan(e, adet));
      assert.deepEqual([(await ozet(e)).acik, (await alinanlar(e)).slice(once)], [acik, alinan], String(adet));
      await denge();
    }
  });
  test('önce bırakılmış parça gider: 4 bırakılmış, 3 bırakılmamıştan 5 gönderilir, 4 bırakmadan ve 1 bırakılmadan alınır; kalan 2 bırakılmamıştır', async () => {
    const e = await uretilen({ firma: await firma() }, 7, 0);
    await birak(e, 4, 7);
    tamam(await depodan(e, 5));
    assert.deepEqual([await alinanlar(e), await ozet(e)], [[[4, 'yonetici', false], [1, 'yonetici', true]], { kalan: [2], bosta: [2], acik: [], alanda: 0 }]);
    await birak(e, 2, 2);
    assert.deepEqual((await ozet(e)).acik, [2], 'sonraki bırakma eski kayıtla karışmaz');
    await denge();
  });
  test('plan 26, 42: depo işlemi olmayan kişi istasyondaki parçayı gönderemez, hiçbir şey yazılmaz; alandakini gönderir; olan kişide Üretim akışı da teslimi yazar', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    await birak(e, 5, 7);
    const RET = 'Bu 6 parçayı önce depo teslim almalı.';
    await roluyle('kalite', 'orn_ft_cikis', CIKISCI);
    assert.equal((await bilgi(e, 'kalite'))!.alir, false);
    for (const c of [await akistan(e, 6, 'planlama_proje'), await depodan(e, 6, 'kalite')]) assert.deepEqual([c.durum, c.govde.mesaj], [409, RET]);
    assert.deepEqual([await ozet(e), await istasyonda(e), await alinanlar(e)], [{ kalan: [7], bosta: [2], acik: [5], alanda: 0 }, { serbest: 7 * e.birim }, []]);
    assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1", [e.op20]))!.n, 0);
    await alanaAl(e, alan, 2, 2);
    assert.equal((await akistan(e, 3, 'planlama_proje')).govde.mesaj, 'Bu 1 parçayı önce depo teslim almalı.', 'yalnız istasyondan gidecek adet yazar');
    tamam(await akistan(e, 2, 'planlama_proje'));
    assert.deepEqual((await ozet(e)).acik, [5]);
    const once = (await alinanlar(e)).length;
    tamam(await akistan(e, 5));
    assert.deepEqual([(await ozet(e)).acik, (await alinanlar(e)).slice(once)], [[], [[5, 'yonetici', false]]]);
    await rolsuz('kalite', 'orn_ft_cikis');
    await denge();
  });
  test('deponun almış olduğu parça depo işlemi olmayan kişiyle de gider: rafta ya da alanda şartlı duran, istasyondaki sağlamdan önce; istasyondaki bırakma durur', async () => {
    await roluyle('kalite', 'orn_ft_raf', CIKISCI);
    for (const yer of ['raf', 'alan'] as const) {
      const kur = async () => {
        const e = await uretilen({ firma: await firma() }, 7, 0);
        if (yer === 'raf') await rafaKoy(e, await oda(), 4, 'serbest');
        else { const alan = await alanAc(); await alanaAl(e, alan, 4, 7); await cevir(e, alan, 'serbest', 'sartli', 4); }
        await birak(e, 3, 3);
        return { e, once: (await alinanlar(e)).length };
      };
      const { e, once } = await kur();
      assert.deepEqual([sirasi(await bilgi(e, 'kalite')), sirasi(await bilgi(e))], [[['depo', 4], ['istasyon', 3]], [['istasyon', 3], ['depo', 4]]], yer);
      for (const c of [await depodan(e, 5, 'kalite'), await akistan(e, 5, 'planlama_proje')]) assert.deepEqual([c.durum, c.govde.mesaj], [409, 'Bu 1 parçayı önce depo teslim almalı.'], yer);
      tamam(await depodan(e, 4, 'kalite'));
      assert.deepEqual([(await ozet(e)).acik, await istasyonda(e), (await alinanlar(e)).slice(once)], [[3], { serbest: 3 * e.birim }, []], yer);
      const d = await kur();
      tamam(await depodan(d.e, 4, 'alan'));
      assert.deepEqual([(await ozet(d.e)).acik, (await alinanlar(d.e)).slice(d.once)], [[], [[3, 'alan', false]]], 'depocuda sağlam parça önce gider, alınmış yazılır; pencere de bunu söyler');
      await denge();
    }
    await rolsuz('kalite', 'orn_ft_raf');
  });
  test('araç planına bırakmak teslim almaz; bırakılmış kalemin penceresi istasyondakini yine söyler, çıkışı alır; gidişi yazılmış kalemde sorulmaz', async () => {
    const e = await uretilen({ firma: await firma() }, 7, 0);
    await birak(e, 7, 7);
    const { kalemId } = tamam(await istek<{ kalemId: number }>('yonetici', 'POST', '/stok/depo-gonderim', { birak: `fason:${String(e.op20)}`, tasima: 'biz', eylem: 'plana-birak' }));
    assert.deepEqual([(await ozet(e)).acik, await alinanlar(e)], [[7], []]);
    const kalemBilgisi = async () => tamam(await istek<DepoGonderimBilgisi>('yonetici', 'GET', `/stok/depo-gonderim?kalemId=${String(kalemId)}`)).teslim;
    assert.deepEqual(sirasi(await kalemBilgisi()), [['istasyon', 7]]);
    tamam(await istek('yonetici', 'POST', '/stok/depo-gonderim', { kalemId, tasima: 'firma', eylem: 'gonder', adet: 7 }));
    assert.deepEqual([(await ozet(e)).acik, await alinanlar(e)], [[], [[7, 'yonetici', false]]]);
    tamam(await istek('yonetici', 'POST', `/stok/depo-sevk/${String(kalemId)}/geri-al`));
    assert.equal(await kalemBilgisi(), null);
    await denge();
  });
  test('iki lot ve şartlı parça: her satır kendi lotuyla alınır, toplam gidenle aynıdır', async () => {
    const e = await uretilen({ firma: await firma(), ikiLot: true }, 5, 0);
    await birak(e, 4, 5);
    tamam(await depodan(e, 5));
    assert.equal((await alinanlar(e)).reduce<number>((t, x) => t + (x as [number])[0], 0), 5);
    assert.deepEqual(await ozet(e), { kalan: [], bosta: [], acik: [], alanda: 0 });
    const s = await uretilen({ firma: await firma() }, 2, 3);
    await birak(s, 5, 5);
    tamam(await depodan(s, 4));
    assert.deepEqual([(await alinanlar(s)).map((x) => (x as [number])[0]), (await ozet(s)).acik], [[4], [1]]);
    await denge();
  });
  test('ortak lotta komşu işin bırakması gönderimden etkilenmez; karantinadaki bırakılmış parça alınmış sayılmaz', async () => {
    const a = await uretilen({ firma: await firma() }, 5, 0);
    const b = await uretilen({ firma: await firma(), parti: a.parti, ist: a.ist }, 5, 0);
    await birak(a, 5, 5);
    await birak(b, 5, 5);
    await cevir(a, a.ist.konum, 'serbest', 'karar_bekliyor', 2);
    tamam(await depodan(a, 3));
    assert.deepEqual([await alinanlar(a), await alinanlar(b), (await ozet(b)).acik], [[[3, 'yonetici', false]], [], [5]]);
    await cevir(a, a.ist.konum, 'karar_bekliyor', 'serbest', 2);
    assert.deepEqual((await ozet(a)).acik, [2], 'kararı çıkan 2 parça hâlâ bırakılmıştır');
    await denge();
  });
  // Onaylı eksi satır bırakır; defter denetimi yapan denemelerden sonra koşar.
  test('sayılmadan gönderilen parça teslim alınmış sayılmaz: 5 sayılmışken onayla 7 gider, 5 adet alınır; ret de 5 der', async () => {
    const e = await uretilen({ firma: await firma() }, 5, 0);
    const fazla = (kim: string) => istek<{ tasinamayan: number | null }>(kim, 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.op20)}/fason-gidis`, { adet: 7, engelOnayi: true });
    assert.equal((await fazla('planlama_proje')).govde.mesaj, 'Bu 5 parçayı önce depo teslim almalı.');
    tamam(await fazla('yonetici'));
    assert.deepEqual([await alinanlar(e), await istasyonda(e)], [[[5, 'yonetici', true]], { serbest: -2 * e.birim }]);
  });
});
