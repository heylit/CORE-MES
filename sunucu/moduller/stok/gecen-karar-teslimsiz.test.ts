import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import { geriAl } from './servis.ts';

// 5401: OP 20 kendi yerinden alır (giriş yeri seçili), parça ona teslim alınmadan sayılır. Adetler [serbest, bekleyen, red]; serbest, eksiyle netleşmiştir.
describe('5401 teslim alınmadan sayılan bekleyen parça (gerçek PostgreSQL)', () => {
  const { ac, adimaSay, alindi, ayarla, denge, ekle, gecir, gonder, isEmriNo, istasyon, kararVer, kisi, o, statu, tx, urunu, yer } = gecenKararOrtami('stok_gecen_karar_teslimsiz');
  // Adımın hâlindeki parça, bütün yerlerde ve lotsuzuyla.
  const hali = async (op: number): Promise<number[]> => {
    const s = await o().vt.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 GROUP BY 1', [yer.hm, statu.get(op)]);
    return ['serbest', 'karar_bekliyor', 'red'].map((q) => s.find((x) => x.q === q)?.m ?? 0);
  };
  const halleri = async (): Promise<number[][]> => [await hali(10), await hali(20)];
  const eksi = async (): Promise<number> => (await o().vt.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [yer.hm]))!.m;
  // OP 10'da 4 parça karar bekler; OP 20 üçünü teslim almadan sayar.
  const ucuSayilmis = async (g: Parameters<typeof ac>[0] = {}): Promise<Emir> => {
    const e = await ac(g);
    await adimaSay(e, 10, 4, true);
    await adimaSay(e, 20, 3);
    return e;
  };

  test('G32: teslimsiz sayılan bekleyen parça durduğu yerden alınır, eksi doğmaz; OP 10 kararı onu OP 20 de bulur', async () => {
    for (const [ne, sonuc] of [['ret', [[0, 0, 1], [0, 0, 3]]], ['onay', [[1, 0, 0], [3, 0, 0]]]] as const) {
      const e = await ucuSayilmis();
      assert.deepEqual([await halleri(), await eksi()], [[[0, 1, 0], [0, 3, 0]], 0]);
      await kararVer(e, 10, ne);
      assert.deepEqual(await halleri(), sonuc, ne);
      await denge();
    }
  });
  test('G33: iki adımlı işte ürün de karar bekler', async () => {
    for (const [ne, op10, urun] of [['ret', [0, 0, 1], [0, 0, 3]], ['onay', [1, 0, 0], [3, 0, 0]]] as const) {
      const e = await ucuSayilmis({ adimlar: 2 });
      assert.deepEqual([await hali(10), await urunu(e), await eksi()], [[0, 1, 0], [0, 3, 0], 0]);
      await kararVer(e, 10, ne);
      assert.deepEqual([await hali(10), await urunu(e)], [op10, urun], ne);
      await denge();
    }
  });
  test('G34: önce onaylı parça sayılır; bekleyen var diye onaylı parça bekletilmez', async () => {
    for (const adimlar of [undefined, 2] as const) for (const sayimlar of [[5], [7], [5, 2]]) {
      const e = await ac(adimlar === undefined ? {} : { adimlar });
      await adimaSay(e, 10, 5);
      await adimaSay(e, 10, 4, true);
      for (const n of sayimlar) await adimaSay(e, 20, n);
      const hepsi = sayimlar.reduce((a, b) => a + b, 0), sonrasi = () => (adimlar === 2 ? urunu(e) : hali(20));
      assert.deepEqual([await hali(10), await sonrasi()], hepsi === 5 ? [[0, 4, 0], [5, 0, 0]] : [[0, 2, 0], [5, 2, 0]], `${sayimlar.join('+')} adet`);
      await kararVer(e, 10, 'ret');
      assert.deepEqual([await hali(10), await sonrasi()], hepsi === 5 ? [[0, 0, 4], [5, 0, 0]] : [[0, 0, 2], [5, 0, 2]], `${sayimlar.join('+')} adet, ret`);
      await denge();
    }
  });
  test('G35: sonradan girilen teslim OP 20 yi ikinci kez artırmaz, serbest bırakmaz', async () => {
    const e = await ucuSayilmis();
    await gecir(e, 1, 'karar_bekliyor');
    assert.deepEqual([await halleri(), await eksi()], [[[0, 1, 0], [0, 3, 0]], 0]);
    await kararVer(e, 10, 'ret');
    assert.deepEqual(await halleri(), [[0, 0, 1], [0, 0, 3]]);
    await denge();
  });
  test('G36: reddin ardından sayılan ve teslim alınan sağlam parça serbesttir, OP 20 deki kırmızı kalır', async () => {
    const e = await ucuSayilmis();
    await kararVer(e, 10, 'ret');
    await adimaSay(e, 10, 5);
    await gecir(e, 5);
    assert.deepEqual([await halleri(), await eksi()], [[[5, 0, 1], [0, 0, 3]], 0]);
    await denge();
  });
  test('reddedilmiş parça teslimsiz sayılırsa kırmızı ilerler', async () => {
    for (const adimlar of [undefined, 2] as const) {
      const e = await ac(adimlar === undefined ? {} : { adimlar });
      await adimaSay(e, 10, 4, true);
      await kararVer(e, 10, 'ret');
      await adimaSay(e, 20, 3);
      assert.deepEqual([await hali(10), adimlar === 2 ? await urunu(e) : await hali(20), await eksi()], [[0, 0, 1], [0, 0, 3], 0]);
      await denge();
    }
  });
  test('G38: önceki adımın sayımı sonradan girilirse onun kararına bağlanır', async () => {
    const e = await ac();
    await adimaSay(e, 20, 3);
    await adimaSay(e, 10, 4, true);
    assert.deepEqual(await hali(20), [3, 0, 0]);
    await kararVer(e, 10, 'ret');
    const [op10, op20] = await halleri();
    assert.deepEqual([op10!.reduce((a, b) => a + b), op20], [1, [0, 0, 3]]);
    await denge();
  });
  test('parça yoldayken sayılırsa OP 20 de karar bekler; teslim alınınca sayılmış kadarı eksiyi kapatır, karar gerçekte duranı bulur', async () => {
    for (const adimlar of [undefined, 2] as const) for (const [ne, op10, sonraki] of [['ret', [0, 0, 1], [0, 0, 3]], ['onay', [1, 0, 0], [3, 0, 0]]] as const) {
      const e = await ac(adimlar === undefined ? {} : { adimlar }), sonrasi = () => (adimlar === 2 ? urunu(e) : hali(20));
      await adimaSay(e, 10, 4, true);
      const t = await gonder(e, 3, { kaliteDurumu: 'karar_bekliyor' });
      await adimaSay(e, 20, 3);
      // Yerinde duran biri alındı, yoldaki ikisi için eksiye düşüldü.
      assert.deepEqual([await hali(10), await sonrasi(), await eksi()], [[-2, 3, 0], [0, 3, 0], -2]);
      await alindi(t, 3);
      assert.deepEqual([await hali(10), await sonrasi(), await eksi()], [[0, 1, 0], [0, 3, 0], 0]);
      await kararVer(e, 10, ne);
      assert.deepEqual([await hali(10), await sonrasi(), await eksi()], [op10, sonraki, 0], ne);
      await denge();
    }
  });
  test('yoldayken sayılmış parçanın teslimi ve eksisini kapatan hareketler elle geri alınmaz', async () => {
    const e = await ac(), { id: yonetici } = await kisi('yonetici');
    await adimaSay(e, 10, 4, true);
    const t = await gonder(e, 3, { kaliteDurumu: 'karar_bekliyor' });
    await adimaSay(e, 20, 3);
    const son = await ekle('SELECT max(id)::int AS id FROM stok_hareketi', []);
    await alindi(t, 3);
    const yazilan = await o().vt.sorgu<{ id: number }>('SELECT id::int FROM stok_hareketi WHERE id > $1 ORDER BY id', [son]), once = await halleri();
    assert.equal(yazilan.length, 4);
    for (const { id } of yazilan) await assert.rejects(tx((db) => geriAl(db, yonetici, id, { eksiOnay: true })), /geri alınmaz|geri alınır|geri alınamaz/);
    assert.deepEqual([await halleri(), await eksi()], [once, 0]);
  });
  test('karar parça yoldayken verilirse OP 20 deki parçaya hemen işler; teslim alınınca eksi kapanır', async () => {
    for (const [ne, op10, op20] of [['ret', [0, 1, 0], [0, 0, 3]], ['onay', [1, 0, 0], [3, 0, 0]]] as const) {
      const e = await ac();
      await adimaSay(e, 10, 4, true);
      const t = await gonder(e, 3, { kaliteDurumu: 'karar_bekliyor' });
      await adimaSay(e, 20, 3);
      const uyari = await kararVer(e, 10, ne);
      assert.deepEqual(await hali(20), op20, ne);
      // Teslim ikiye ayrılmaz: reddin ona düşen payı alana söylenir.
      if (ne === 'ret') assert.match(uyari, /Karar yoldaki 1 parçaya işlenmedi/);
      // Karar bütün teslime işlemişse teslimin sürümü ilerlemiştir.
      await alindi({ ...t, surum: await ekle('SELECT surum AS id FROM stok_teslim WHERE id = $1', [t.id]) }, 3);
      assert.deepEqual([await hali(10), await hali(20), await eksi()], [op10, op20, 0], ne);
      await denge();
    }
  });
  test('istasyonda bekleyen onaylı parçanın eksisi, sonradan gelen bekleyen teslimle kapanmaz', async () => {
    const e = await ac();
    await adimaSay(e, 10, 5);
    await adimaSay(e, 10, 4, true);
    const t = await gonder(e, 4, { kaliteDurumu: 'karar_bekliyor' });
    await adimaSay(e, 20, 5);
    await alindi(t, 4);
    assert.deepEqual([await halleri(), await eksi()], [[[0, 4, 0], [5, 0, 0]], -5]);
    await gecir(e, 5);
    assert.deepEqual([await halleri(), await eksi()], [[[0, 4, 0], [5, 0, 0]], 0]);
    await denge();
  });

  test('sayım azaltılınca teslimsiz alınan parça durduğu yere, bugünkü kararıyla döner; eksi doğmaz', async () => {
    for (const adimlar of [undefined, 2] as const) for (const [ne, op10] of [[null, [0, 4, 0]], ['onay', [4, 0, 0]], ['ret', [0, 0, 4]]] as const) {
      const e = await ucuSayilmis(adimlar === undefined ? {} : { adimlar });
      if (ne !== null) await kararVer(e, 10, ne);
      await adimaSay(e, 20, -3);
      assert.deepEqual([await hali(10), adimlar === 2 ? await urunu(e) : await hali(20), await eksi()], [op10, [0, 0, 0], 0], String(ne));
      await denge();
    }
  });
  test('onaylı ve bekleyen parça birlikte teslimsiz sayılıp azaltılınca: önce serbest düşer, hepsi azaltılınca başa döner', async () => {
    for (const adimlar of [undefined, 2] as const) {
      const e = await ac(adimlar === undefined ? {} : { adimlar }), sonrasi = () => (adimlar === 2 ? urunu(e) : hali(20));
      await adimaSay(e, 10, 5);
      await adimaSay(e, 10, 4, true);
      await adimaSay(e, 20, 7);
      await adimaSay(e, 20, -2);
      assert.deepEqual([await hali(10), await sonrasi(), await eksi()], [[2, 2, 0], [3, 2, 0], -3]);
      await adimaSay(e, 20, -5);
      assert.deepEqual([await hali(10), await sonrasi(), await eksi()], [[5, 4, 0], [0, 0, 0], 0]);
      await kararVer(e, 10, 'ret');
      assert.deepEqual([await hali(10), await sonrasi()], [[5, 0, 4], [0, 0, 0]]);
      await denge();
    }
  });
  test('yoldayken sayılıp azaltılan parça karar bekler, teslim alınınca eksi kalmaz', async () => {
    const e = await ac();
    await adimaSay(e, 10, 4, true);
    const t = await gonder(e, 3, { kaliteDurumu: 'karar_bekliyor' });
    await adimaSay(e, 20, 3);
    await adimaSay(e, 20, -3);
    assert.deepEqual([await halleri(), await eksi()], [[[0, 4, 0], [0, 0, 0]], 0]);
    await alindi(t, 3);
    await kararVer(e, 10, 'ret');
    assert.deepEqual([await halleri(), await eksi()], [[[0, 0, 4], [0, 0, 0]], 0]);
    await denge();
  });
  test('stok girişi önceki adımla sınırlıyken önceki adım sayılınca ilerleyen parça da kararını bekler', async () => {
    await ayarla('uretim-emirleri.fazla-sayim-stogu', 'sinirla');
    try {
      for (const adimlar of [undefined, 2] as const) {
        const e = await ac(adimlar === undefined ? {} : { adimlar }), sonrasi = () => (adimlar === 2 ? urunu(e) : hali(20));
        await adimaSay(e, 20, 3);
        assert.deepEqual(await sonrasi(), [0, 0, 0]);
        await adimaSay(e, 10, 4, true);
        assert.deepEqual([await hali(10), await sonrasi(), await eksi()], [[0, 1, 0], [0, 3, 0], 0]);
        await kararVer(e, 10, 'ret');
        assert.deepEqual([await hali(10), await sonrasi()], [[0, 0, 1], [0, 0, 3]]);
        await denge();
      }
    } finally { await ayarla('uretim-emirleri.fazla-sayim-stogu', null); }
  });
  test('teslimsiz sayılmış parçanın eksisi, reddedilmiş başka parçalar geri dönerken kapanmaz', async () => {
    const e = await ac({ op30: await istasyon('talasli'), opler: [10, 20, 30] });
    await adimaSay(e, 10, 3);
    await adimaSay(e, 20, 1);
    await adimaSay(e, 30, 1, true);
    await kararVer(e, 30, 'ret');
    await adimaSay(e, 20, 2, true);
    await adimaSay(e, 30, 2);
    await kararVer(e, 20, 'ret');
    assert.deepEqual([await hali(20), await urunu(e)], [[0, 0, 0], [0, 0, 3]]);
    await adimaSay(e, 30, -2);
    assert.deepEqual([await hali(20), await urunu(e)], [[0, 0, 2], [0, 0, 1]], 'dönen iki parçayı da OP 20 reddetmiştir');
    await denge();
  });
  test('ara adımda da: eksiyle sayılmış ve reddedilmiş parça varken önceki adımın reddettikleri kırmızı döner', async () => {
    const e = await ac();
    await adimaSay(e, 10, 1);
    await adimaSay(e, 20, 1, true);
    await kararVer(e, 20, 'ret');
    await adimaSay(e, 10, 2, true);
    await adimaSay(e, 20, 2);
    await kararVer(e, 10, 'ret');
    assert.deepEqual(await halleri(), [[0, 0, 0], [0, 0, 3]]);
    await adimaSay(e, 20, -2);
    assert.deepEqual(await halleri(), [[0, 0, 2], [0, 0, 1]]);
    await denge();
  });
  test('operatöre teslim alınmadığı ve nereden düşüldüğü söylenir; ayar Durdurur ise sayım bugünkü gibi yazılmaz', async () => {
    const say = async (e: Emir, adet: number): Promise<string | null> => {
      const op = await kisi('operator'), isEmriId = await isEmriNo(e.id, 20);
      return (await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez', isEmriId })))).uyari ?? null;
    };
    const e = await ac();
    await adimaSay(e, 10, 2);
    await adimaSay(e, 10, 4, true);
    assert.match((await say(e, 2))!, /istasyonda 2 eksik; eksiye düştü, stok düzeltecek\./);
    assert.match((await say(e, 3))!, /istasyonda 3 eksik; teslim alınmamış, durduğu yerden düşüldü\./);
    const k = await ac();
    await adimaSay(k, 10, 2);
    await adimaSay(k, 10, 4, true);
    assert.match((await say(k, 5))!, /istasyonda 5 eksik; 3 teslim alınmamış, durduğu yerden düşüldü; 2 eksiye düştü, stok düzeltecek\./);
    const d = await ac();
    await adimaSay(d, 10, 4, true);
    await ayarla('uretim-emirleri.terminal-malzeme-yok', 'durdur');
    try {
      await assert.rejects(say(d, 3), /3 eksik/);
    } finally { await ayarla('uretim-emirleri.terminal-malzeme-yok', 'gec'); }
    assert.deepEqual([await halleri(), await eksi()], [[[0, 4, 0], [0, 0, 0]], 0]);
    await denge();
  });
});
