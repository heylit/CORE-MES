// 4877 D3c: ayırmanın iş türlerinde (iki lot, bölünmüş iş, dal, stokta izlenmeyen parça, SmartES) ve kapanışta davranışı. Veriler uydurmadır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { istekBoyutlari } from '#cekirdek/istek-olcumu.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kilitteBekleyenler, oturumlariTazele } from '../../test-ortak.ts';
import { emirBaslat, emirBitir, emirSayim, olcumAyirmasiIcinKilitle, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { olcumAyirmasiOrtami } from './olcum-ayirmasi-ortak.test.ts';

describe('iş türlerinde sınır dışı ölçüm ayırması (4877 D3c; gerçek PostgreSQL)', () => {
  const {
    alindi, ayrinti, basla, bitir, denge, dogru, dus, ekle, emirAc, gonder, isEmriNo, istek, kalite, karar, kisi, kolAyir, liste, o, olc, olur, onizle, ret, say, sayim, tx, yer, yeniFreze,
  } = olcumAyirmasiOrtami('olcum_ayirma_isler');
  const acilan = async (adet = 35): Promise<Emir> => { await yeniFreze(); return emirAc(adet); };
  const acilanIki = async (adet: number): Promise<Emir> => { await yeniFreze(); return emirAc(adet, { adimlar: 2 }); };
  const sayilan = async (adet: number): Promise<Emir> => { const e = await acilan(); await basla(e.id); await say(e.id, adet); return e; };
  const kartAc = async (e: Emir, parti: number): Promise<number> => (await olur(istek<{ refakat: { id: number } }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e.id, partiId: parti }))).refakat.id;
  const lotaSay = async (e: Emir, adet: number, kart: number): Promise<void> => {
    const op = await kisi('operator');
    await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId: kart }), { ilkParca: 'gerekmez' })));
  };
  // Lotun sayımı [sağlam, ayrılan, red] ve stoktaki [serbest, karar bekleyen, red].
  const lotu = async (e: Emir, kart: number): Promise<number[]> => {
    const s = (await o().vt.tek<Record<'s' | 'a' | 'r', number>>(
      `SELECT COALESCE(sum(adet) FILTER (WHERE tur = 'saglam'), 0)::int AS s, COALESCE(sum(adet) FILTER (WHERE tur = 'karar_bekliyor' AND ayirma_id IS NOT NULL), 0)::int AS a, COALESCE(sum(adet) FILTER (WHERE tur = 'red'), 0)::int AS r
         FROM uretim_sayimi WHERE emir_id = $1 AND refakat_partisi_id = $2`, [e.id, kart]))!;
    const b = (await o().vt.tek<Record<'s' | 'b' | 'r', number>>(
      `SELECT COALESCE(sum(b.miktar) FILTER (WHERE b.kalite_durumu = 'serbest'), 0)::float AS s, COALESCE(sum(b.miktar) FILTER (WHERE b.kalite_durumu = 'karar_bekliyor'), 0)::float AS b, COALESCE(sum(b.miktar) FILTER (WHERE b.kalite_durumu = 'red'), 0)::float AS r
         FROM stok_bakiye b JOIN stok_refakat_partisi r ON r.parti_id = b.parti_id WHERE r.id = $1 AND b.statu_id IS NOT NULL`, [kart]))!;
    return [s.s, s.a, s.r, b.s, b.b, b.r];
  };

  test('K40, K18: iki lotlu işte her lotun sayımı ve stoku kendi içinde değişir; karar lotuyla yazılır', async () => {
    const e = await acilan();
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: '10', konumId: e.ist.konum }] }));
    const ikinci = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]);
    const [A, B] = [await kartAc(e, e.parti), await kartAc(e, ikinci)];
    await basla(e.id);
    await lotaSay(e, 6, A);
    await olc(e, true);
    await lotaSay(e, 4, B);
    await lotaSay(e, 3, A);
    const a = await dogru(await olc(e, false));
    assert.equal(a.ayrilacak, 7);
    assert.deepEqual([await lotu(e, A), await lotu(e, B)], [[6, 3, 0, 6, 3, 0], [0, 4, 0, 0, 4, 0]]);
    assert.deepEqual((await ayrinti(a.id)).lotlar.map((l) => [l.refakatPartisiId, l.adet]).sort(), [[A, 3], [B, 4]].sort());
    await ret(karar(a.id, { karar: 'saglam', adet: 4 }), 400, /lot/i);
    await olur(karar(a.id, { karar: 'saglam', adet: 4, refakatPartisiId: B }));
    assert.deepEqual([await lotu(e, A), await lotu(e, B)], [[6, 3, 0, 6, 3, 0], [4, 0, 0, 4, 0, 0]]);
    await ret(karar(a.id, { karar: 'saglam', adet: 1, refakatPartisiId: B }), 409, /./);
    const hatali = (adet: number) => istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet, saglamdan: true, refakatPartisiId: A });
    await ret(hatali(11), 409, /3 parça kalite kararı bekliyor/);
    await olur(hatali(1));
    assert.deepEqual([(await lotu(e, A)).slice(0, 3), (await lotu(e, B)).slice(0, 3)], [[5, 3, 0], [4, 0, 0]], 'operatör ayrılana ve öteki lota dokunmaz');
    await bitir(e.id);
    await olur(karar(a.id, { karar: 'hatali', adet: 2, hurdaNedeniKodu: 'ORN-HN', refakatPartisiId: A }));
    assert.deepEqual([(await lotu(e, A)).slice(0, 3), await lotu(e, B)], [[5, 1, 2], [4, 0, 0, 4, 0, 0]]);
    await denge();
  });

  test('K17: iş bölününce ayrılan adımında kalır; kolun işlediği parça ilerlemiş sayılır', async () => {
    const e = await sayilan(20);
    await olc(e, true);
    await say(e.id, 8);
    const a = await dogru(await olc(e, false));
    assert.equal(a.ayrilacak, 8);
    await bitir(e.id);
    await alindi(await gonder(e, 10), 10);
    const kol = await kolAyir(e.id, 5);
    assert.deepEqual([await sayim(e), (await liste(e)).map((x) => x.acik)], [[20, 0, 8, 0, 0], [8]]);
    await basla(kol);
    await say(kol, 5);
    const b = await dogru(await olc(e, false, { balon: 2 }));
    assert.deepEqual([b.ayrilacak, b.kalan], [15, [{ yer: 'sonraki-adim', adet: 5 }]]);
    assert.deepEqual(await sayim(e), [5, 0, 23, 0, 0]);
    await denge();
  });

  test('K23: dallı rotada öteki dalın sayımı bu dalın parçasını ilerlemiş göstermez', async () => {
    const e = await acilan();
    const [bir, iki, uc] = [await isEmriNo(e.id, 10), await isEmriNo(e.id, 20), await isEmriNo(e.id, 30)];
    const sh = o().sahip;
    await sh.sorgu("INSERT INTO uretim_emirleri_is_emri_dali (is_emri_id, dal, adet_carpani) VALUES ($1, 'A', NULL), ($2, 'B', NULL), ($3, NULL, NULL) ON CONFLICT DO NOTHING", [bir, iki, uc]);
    await sh.sorgu("INSERT INTO uretim_emirleri_is_emri_onculu (is_emri_id, oncul_is_emri_id, tur, devir_adedi) VALUES ($1, $2, 'bekleyen', NULL), ($1, $3, 'bekleyen', NULL) ON CONFLICT DO NOTHING", [uc, bir, iki]);
    const op = await kisi('operator');
    await tx((db) => emirBaslat(db, op, e.id, undefined, undefined, bir));
    await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: 8 }), { ilkParca: 'gerekmez', isEmriId: bir })));
    await tx((db) => emirBaslat(db, op, e.id, undefined, undefined, iki));
    await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: 5 }), { ilkParca: 'gerekmez', isEmriId: iki })));
    const a = await dogru(await olc(e, false));
    assert.deepEqual([a.ayrilacak, a.kalan, await sayim(e), await sayim(e, 20)], [8, [], [0, 0, 8, 0, 0], [5, 0, 0, 0, 0]]);
  });

  test('K23: stokta izlenmeyen parçada yalnız sayım ayrılır ve kararı verilir', async () => {
    const e = await acilan();
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_is_emri_bileseni DISABLE TRIGGER USER');
    await o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri_bileseni WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [e.id]);
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_is_emri_bileseni ENABLE TRIGGER USER');
    await basla(e.id);
    await say(e.id, 8);
    const a = await dogru(await olc(e, false));
    assert.deepEqual([a.ayrilacak, a.yerler, await sayim(e), await kalite()], [8, [], [0, 0, 8, 0, 0], [0, 0, 0]]);
    await olur(karar(a.id, { karar: 'saglam', adet: 5 }));
    await bitir(e.id);
    await olur(karar(a.id, { karar: 'hatali', adet: 3, hurdaNedeniKodu: 'ORN-HN' }));
    assert.deepEqual([await sayim(e), await liste(e)], [[5, 0, 0, 3, 0], []]);
  });

  test("K22: SmartES'in yönettiği emrin sayımı ayrılır, kararı verilir; hatalı kolu açılmaz", async () => {
    const e = await sayilan(8);
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
      await db.sorgu("UPDATE uretim_emri SET acilis_kaynagi = 'smartes', smartes_no = 'ORN-SM' WHERE id = $1", [e.id]);
      await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    });
    const a = await dogru(await olc(e, false));
    assert.deepEqual([a.ayrilacak, await sayim(e), (await ayrinti(a.id)).hataliYolu], [8, [0, 0, 8, 0, 0], 'red']);
    await olur(karar(a.id, { karar: 'hatali', adet: 1, hurdaNedeniKodu: 'ORN-HN' }));
    await olur(karar(a.id, { karar: 'saglam', adet: 7 }));
    assert.deepEqual([await sayim(e), await kalite()], [[7, 0, 0, 1, 0], [7, 0, 1]]);
    await denge();
  });

  test('K24, K37: ayrılan parça uyarıyla ilerler; sağlam kararı ilerleyeni de açar, hatalı kararı yalnız yerinde duranı reddeder', async () => {
    for (const ne of ['saglam', 'hatali'] as const) {
      const e = await sayilan(8);
      const a = await dogru(await olc(e, false));
      await bitir(e.id);
      await alindi(await gonder(e, 3, { kaliteDurumu: 'karar_bekliyor' }), 3);
      await basla(e.id);
      await say(e.id, 3);
      const d = await ayrinti(a.id);
      assert.deepEqual([d.acik, d.yerinde], [8, 5]);
      if (ne === 'saglam') {
        await olur(karar(a.id, { karar: 'saglam', adet: 8 }));
        assert.deepEqual([await sayim(e), await kalite(e.ist.konum)], [[8, 0, 0, 0, 0], [5, 0, 0]]);
      } else {
        await ret(karar(a.id, { karar: 'hatali', adet: 8, hurdaNedeniKodu: 'ORN-HN' }), 409, /5/);
        await olur(karar(a.id, { karar: 'hatali', adet: 5, hurdaNedeniKodu: 'ORN-HN' }));
        assert.deepEqual([await sayim(e), await kalite(e.ist.konum)], [[0, 0, 3, 5, 0], [0, 0, 5]]);
      }
      await denge();
    }
  });

  test('K37: adım sürerken de hatalı kararı yalnız yerinde duran parçaya verilir', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false));
    await gonder(e, 3, { kaliteDurumu: 'karar_bekliyor' });
    const d = await ayrinti(a.id);
    assert.deepEqual([d.acik, d.yerinde, d.hataliYolu], [8, 5, 'hatali']);
    await ret(karar(a.id, { karar: 'hatali', adet: 6, hurdaNedeniKodu: 'ORN-HN' }), 409, /Yerinde 5 parça var/);
    assert.deepEqual(await sayim(e), [0, 0, 8, 0, 0]);
    await denge();
  });

  test('K37: yoldaki parçaya sağlam denmez, kararı teslim alınınca verilir', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false));
    const giden = await gonder(e, 3, { kaliteDurumu: 'karar_bekliyor' });
    const d = await ayrinti(a.id);
    assert.deepEqual([d.acik, d.yerinde, d.yolda], [8, 5, 3]);
    await ret(karar(a.id, { karar: 'saglam', adet: 6 }), 409, /3 parça yolda/);
    await olur(karar(a.id, { karar: 'saglam', adet: 5 }));
    await ret(karar(a.id, { karar: 'saglam', adet: 3 }), 409, /3 parça yolda/);
    await alindi(giden, 3);
    await olur(karar(a.id, { karar: 'saglam', adet: 3 }));
    assert.deepEqual([await sayim(e), await kalite(), await liste(e)], [[8, 0, 0, 0, 0], [8, 0, 0], []]);
    await denge();
  });

  test('K37: yolda parça varken sonraki adımın kullandığına ve yerinde durana sağlam denir', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false));
    await bitir(e.id);
    await alindi(await gonder(e, 4, { kaliteDurumu: 'karar_bekliyor' }), 4);
    await basla(e.id);
    await say(e.id, 4);
    await gonder(e, 1, { kaliteDurumu: 'karar_bekliyor' });
    const d = await ayrinti(a.id);
    assert.deepEqual([d.acik, d.yerinde, d.yolda], [8, 3, 1]);
    await ret(karar(a.id, { karar: 'saglam', adet: 8 }), 409, /1 parça yolda/);
    await olur(karar(a.id, { karar: 'saglam', adet: 7 }));
    assert.deepEqual([await sayim(e), (await ayrinti(a.id)).acik], [[7, 0, 1, 0, 0], 1]);
  });

  test('K37: başka ayırmanın yoldaki parçası yerinde duranın kararını bekletmez', async () => {
    const e = await sayilan(3);
    await dogru(await olc(e, false));
    await gonder(e, 3, { kaliteDurumu: 'karar_bekliyor' });
    await olc(e, true);
    await say(e.id, 5);
    const b = await dogru(await olc(e, false, { balon: 2 }));
    assert.equal(b.ayrilacak, 5);
    await olur(karar(b.id, { karar: 'saglam', adet: 5 }));
    assert.deepEqual([await sayim(e), await kalite(e.ist.konum)], [[5, 0, 3, 0, 0], [5, 3, 0]]);
    await denge();
  });

  test('K42: sınır dışı aralık açıkken adetle bitirilen adımda eklenen parça kapanış adedine bir kez girer', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false));
    const op = await kisi('operator');
    await tx((db) => emirBitir(db, op, e.id, 5));
    await olur(karar(a.id, { karar: 'saglam', adet: 13 }));
    const kapanis = await o().vt.tek<{ n: number }>('SELECT saglam_adet AS n FROM uretim_emirleri_is_emri WHERE id = $1', [await isEmriNo(e.id, 10)]);
    assert.deepEqual([await sayim(e), kapanis!.n], [[13, 0, 0, 0, 0], 13]);
  });

  test('K9: kolun ayırması önce ana işi kilitler; ana işi değiştiren işlemle birbirini beklemez', { timeout: 60_000 }, async () => {
    const e = await sayilan(20);
    await bitir(e.id);
    await alindi(await gonder(e, 10), 10);
    const kol = await kolAyir(e.id, 5);
    let bekleyen: Promise<unknown> = Promise.resolve();
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [e.id]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      bekleyen = tx((d) => olcumAyirmasiIcinKilitle(d, kol));
      bekleyen.catch(() => undefined);
      await kilitteBekleyenler(o().sahip, pid, 1);
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE NOWAIT', [kol]);
    });
    await bekleyen;
  });

  test('K38: numune için kaliteye götürülmüş parça ayrılmaz, kalanda "numunede" görünür', async () => {
    const e = await sayilan(8);
    const t = await gonder(e, 1, { hedef: { istasyonId: yer.kalite.id } });
    await alindi(t, 1);
    await o().sahip.sorgu("UPDATE stok_teslim SET kaynak_kimligi = 'numune:1' WHERE id = $1", [t.id]);
    const a = await dogru(await olc(e, false));
    assert.deepEqual([a.ayrilacak, a.kalan, await sayim(e), await kalite()], [7, [{ yer: 'numunede', adet: 1 }], [1, 0, 7, 0, 0], [1, 7, 0]]);
  });

  test('K39: ayırmadan sonra önceki adımın sayımı değişince sonraki giriş serbest kalır, ayrılan değişmez', async () => {
    const e = await sayilan(20);
    await bitir(e.id);
    await alindi(await gonder(e, 20), 20);
    await basla(e.id);
    await say(e.id, 8);
    const makine = (await o().vt.tek<{ id: number }>("SELECT makine_id::int AS id FROM uretim_sayimi WHERE is_emri_id = $1 LIMIT 1", [await isEmriNo(e.id, 20)]))!.id;
    const a = await dogru(await olc(e, false, { op: 20, makine }));
    assert.deepEqual([a.ayrilacak, await sayim(e, 20)], [8, [0, 0, 8, 0, 0]]);
    await olc(e, true, { op: 20, makine });
    await say(e.id, 4);
    await dus(e.id, 2);
    assert.deepEqual([await sayim(e), await sayim(e, 20)], [[20, 0, 0, 0, 0], [2, 0, 8, 0, 0]]);
    await denge();
  });

  test('K36: açık ayrılan varken kapanış maddesi eksiktir; muafiyet kapatır, satır listeden düşer', async () => {
    const e = await acilanIki(8);
    await basla(e.id);
    await say(e.id, 8);
    await bitir(e.id);
    await alindi(await gonder(e, 8), 8);
    await basla(e.id);
    await say(e.id, 8);
    const a = await dogru(await olc(e, false, { op: 20, makine: yer.freze.makine }));
    await bitir(e.id);
    const yol = `/adimli-emirler/${String(e.id)}/kapanis`;
    interface Kapanis { surum: number; durum: string; maddeler: { madde: string; durum: string; ayrinti: string | null }[] }
    const kapanis = () => olur(istek<Kapanis>('yonetici', 'GET', yol));
    const madde = async () => (await kapanis()).maddeler.find((m) => m.madde === 'ilk-parca');
    assert.deepEqual([(await madde())?.durum, (await madde())?.ayrinti], ['eksik', '8 parça kalite kararı bekliyor']);
    await olur(karar(a.id, { karar: 'saglam', adet: 3 }));
    assert.equal((await madde())?.ayrinti, '5 parça kalite kararı bekliyor');
    assert.equal((await liste(e)).length, 1);
    for (const { madde: m, durum } of (await kapanis()).maddeler) if (durum === 'eksik') await olur(istek('yonetici', 'POST', `${yol}/muaf`, { madde: m, gerekce: 'ORN gerekçe', surum: (await kapanis()).surum }));
    assert.equal((await liste(e)).length, 1, 'iki onaya kadar karar verilebilir');
    await olur(istek('yonetici', 'POST', `${yol}/kalite-onay`, { surum: (await kapanis()).surum }));
    await olur(istek('alan', 'POST', `${yol}/mudur-onay`, { surum: (await kapanis()).surum }));
    assert.deepEqual(await liste(e), []);
    await ret(karar(a.id, { karar: 'saglam', adet: 5 }), 409, /./);
    const gec = await dogru(await olc(e, false, { op: 20, makine: yer.freze.makine, balon: 2 }));
    assert.deepEqual([gec.ayrilacak, gec.neden, (await liste(e)).map((x) => [x.acik, x.neden])], [0, 'emirKapandi', [[0, 'emirKapandi']]], 'K11: kapanmış emirde parça ayrılmaz, nedeni görünür');
  });

  test('K28: üç ölçüm ve nitel "geçmez" ayrı ayrı cevaplanır, parça bir kez ayrılır', async () => {
    const e = await sayilan(8);
    const l = [await olc(e, false), await olc(e, false), await olc(e, false, { balon: 2 })];
    await o().sahip.sorgu("ALTER TABLE kalite_merkezi_olcum DISABLE TRIGGER USER");
    await o().sahip.sorgu("UPDATE kalite_merkezi_olcum SET deger = NULL, nitel = 'gecmez' WHERE id = $1", [l[2]]);
    await o().sahip.sorgu("ALTER TABLE kalite_merkezi_olcum ENABLE TRIGGER USER");
    const adetler = [];
    for (const x of l) adetler.push((await dogru(x)).ayrilacak);
    assert.deepEqual([adetler, await sayim(e), (await liste(e)).length], [[8, 0, 0], [0, 0, 8, 0, 0], 3]);
  });

  test('K30: listenin sorgu sayısı açık ayırma sayısıyla artmaz', async () => {
    const toplam = () => istekBoyutlari().find((b) => b.yontem === 'GET' && b.yol === '/api/kalite-merkezi/ayirmalar')?.toplamSorgu ?? 0;
    const okuma = async (): Promise<number> => { await oturumlariTazele(o().sahip); const once = toplam(); await liste({ id: 0 }); return toplam() - once; };
    const once = await okuma();
    const e = await sayilan(4);
    for (const balon of [1, 2] as const) for (let i = 0; i < 3; i += 1) await dogru(await olc(e, false, { balon }));
    assert.ok(once > 0);
    assert.equal(await okuma(), once);
    assert.equal((await onizle(await olc(e, false))).ayrilacak, 0);
  });
});
