import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { parcaHaliMetni } from '#paylasilan/fason-parca-metni.ts';
import type { FasonParcaHali } from '#paylasilan/sozlesme/fason-parca-hali.ts';
import { fasonDonusuKaydet, fasonParcaHalleri } from '../uretim-emirleri/disari.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';

// 5455: hizmete giden parça ham malzeme kartıyla izlenir; ekranlar parçanın hangi operasyondan çıktığını ve nerede olduğunu buradan yazar.
// Veriler uydurmadır.
const UC: DalAdimi[] = [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }];
const DALLI: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '4' }, { op: 20, dal: 'B', oncul: [], ham: '1' }, { op: 30, oncul: [10, 20] }];
type Satir = { isEmriId?: number | null; fasonIsEmriId?: number; anahtar?: string; emir?: { id: number } | null; parcaHali?: FasonParcaHali };

describe('5455 fasona giden parçanın statüsü ve durumu (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = fasonOrtami('stok_fason_parca_hali');
  const { o, istek, say, basla, sayimYaz, gidis, donusYazildi, gidisDuzelt, isKur, adimi, dagit, kolAyir } = t;
  before(() => t.karantinaAc());
  const hal = async (isEmriId: number): Promise<string | null> => {
    const h = (await t.tx((db) => fasonParcaHalleri(db, [isEmriId]))).get(isEmriId);
    return h === undefined ? null : parcaHaliMetni(h);
  };
  // Stoktaki hâlin adımı: ekranda yazan ile stok aynı operasyonu söylemeli.
  const stokAdimlari = async (x: FasonIsi) => [...new Set((await t.stokOzeti(x)).filter((s) => s[3] > 0).map((s) => s[1]))];

  const ISLER = '/sevkiyat/tum-isler?baslangic=2000-01-01&bitis=2099-12-31';
  const okuyan = (x: FasonIsi) => async (yol: string): Promise<string[]> => {
    const c = await istek<Record<string, Satir[]>>('yonetici', 'GET', yol);
    assert.equal(c.durum, 200, JSON.stringify(c.govde).slice(0, 300));
    const satirlar = Object.values(c.govde).filter(Array.isArray).flat() as Satir[];
    // Depo işleri satırı adımı değil emri taşır.
    const bunun = (s: Satir): boolean => (s.anahtar?.startsWith('sevk:') === true ? s.emir?.id === x.k.id : (s.fasonIsEmriId ?? s.isEmriId) === x.isEmriId);
    return [...new Set(satirlar.filter(bunun).map((s) => (s.parcaHali === undefined ? 'yok' : parcaHaliMetni(s.parcaHali))))];
  };

  for (const kontrol of ['rota', 'karantina'] as const) test(`OP 10'dan çıkan parça gider ve döner; stoktaki hâl ile yazılan aynı (${kontrol})`, async () => {
    const x = await isKur({ kontrol, adimlar: UC });
    assert.equal(await hal(x.isEmriId), 'OP 10 Adım 1 sonrası · Gidecek');
    await say(x.k.id, 9, 0, 10);
    assert.equal(await hal(x.isEmriId), 'OP 10 ✓ Adım 1 bitti · Gidecek');
    await gidis(x, 9);
    assert.equal(await hal(x.isEmriId), 'OP 10 ✓ Adım 1 bitti · Fasonda 9 adet');
    assert.deepEqual(await stokAdimlari(x), [10]);
    await donusYazildi(x, 4);
    assert.equal(await hal(x.isEmriId), 'OP 10 ✓ Adım 1 bitti · Fasonda 5 adet', 'kısmi dönüşte kalan firmadadır');
    await donusYazildi(x, 5);
    assert.equal(await hal(x.isEmriId), 'OP 20 ✓ Adım 2 bitti · Döndü');
    assert.deepEqual(await stokAdimlari(x), [20]);
  });

  test('önceki operasyon sürerken bir kısmı gider: giden parça ondan çıkmıştır', async () => {
    const x = await isKur({ adimlar: UC });
    await basla(x.k.id, 10); await sayimYaz(x.k.id, 3);
    assert.equal(await hal(x.isEmriId), 'OP 10 Adım 1 sonrası · Gidecek');
    await gidis(x, 4);
    assert.equal(await hal(x.isEmriId), 'OP 10 ✓ Adım 1 bitti · Fasonda 4 adet');
  });

  test('gidiş geri alınınca (doğru adet 0) yeniden gidecek', async () => {
    const x = await isKur({ adimlar: UC });
    await say(x.k.id, 9, 0, 10);
    await gidis(x, 9);
    const c = await gidisDuzelt(x, 0);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await hal(x.isEmriId), 'OP 10 ✓ Adım 1 bitti · Gidecek');
  });

  test('ilk operasyon fasonda: ham malzeme gider, firmada olduğu yine yazar', async () => {
    const x = await isKur({ adimlar: UC, fasonOp: 10 });
    assert.equal(await hal(x.isEmriId), 'Operasyon görmedi · Gidecek');
    await gidis(x, 9);
    assert.equal(await hal(x.isEmriId), 'Operasyon görmedi · Fasonda 9 adet');
  });

  test('dalların birleştiği fason: iki dalın operasyonu da yazar', async () => {
    const x = await isKur({ adimlar: DALLI, fasonOp: 30 });
    await say(x.k.id, 9, 0, 10); await say(x.k.id, 9, 0, 20);
    assert.equal(await hal(x.isEmriId), 'OP 10 ✓ Adım 1 bitti + OP 20 ✓ Adım 2 bitti · Gidecek');
  });

  test('partilere bölünmüş iş: durum partinindir, üst işte yazılmaz', async () => {
    const x = await isKur({ adimlar: UC });
    await say(x.k.id, 9, 0, 10);
    const [a, b] = await dagit(x.k.id, [5, 4]) as [number, number];
    const [ia, ib] = [await adimi(a, 20), await adimi(b, 20)];
    await gidis({ ...x, isEmriId: ia }, 5);
    assert.deepEqual([await hal(ia), await hal(ib)], ['OP 10 ✓ Adım 1 bitti · Fasonda 5 adet', 'OP 10 ✓ Adım 1 bitti · Gidecek']);
    assert.equal(await hal(x.isEmriId), 'OP 10 ✓ Adım 1 bitti');
  });

  test('fason olmayan ve iptal edilen operasyon hâl taşımaz; iptal edilen önceki operasyon atlanır', async () => {
    const x = await isKur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }], fasonOp: 30 });
    await say(x.k.id, 9, 0, 10);
    assert.equal(await hal(await adimi(x.k.id, 10)), null);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE uretim_emri_id = $1 AND op_no = 20", [x.k.id]);
    assert.equal(await hal(x.isEmriId), 'OP 10 ✓ Adım 1 bitti · Gidecek');
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE id = $1", [x.isEmriId]);
    assert.equal(await hal(x.isEmriId), null);
  });

  test('firmada hurda olan ve depodan henüz çıkmamış adet firmada sayılmaz', async () => {
    const x = await isKur({ adimlar: UC });
    await say(x.k.id, 9, 0, 10);
    await gidis(x, 9);
    const depoda = async (n: number) => parcaHaliMetni((await t.tx((db) => fasonParcaHalleri(db, [x.isEmriId], new Map([[x.isEmriId, n]])))).get(x.isEmriId)!);
    assert.deepEqual([await depoda(9), await depoda(4)], ['OP 10 ✓ Adım 1 bitti · Gidecek', 'OP 10 ✓ Adım 1 bitti · Fasonda 5 adet']);
    await t.tx((db) => fasonDonusuKaydet(db, t.yonetici(), x.k.id, x.isEmriId, 3, 2));
    assert.equal(await hal(x.isEmriId), 'OP 10 ✓ Adım 1 bitti · Fasonda 4 adet', '9 gitti, 3 sağlam 2 hurda döndü');
  });

  test('ayrılan iş: ilk adımı fason olan kol, parçanın üst işte gördüğü operasyonu yazar', async () => {
    const x = await isKur({ adimlar: UC });
    await say(x.k.id, 9, 0, 10);
    const kol = await kolAyir(x.k.id, 2, 4);
    assert.equal(await hal(await adimi(kol, 20)), 'OP 10 ✓ Adım 1 bitti · Gidecek');
  });

  test('sorgu sayısı iş sayısıyla artmaz', async () => {
    const kurulan = [await isKur({ adimlar: UC }), await isKur({ adimlar: UC }), await isKur({ adimlar: UC })];
    const isler = kurulan.map((x) => x.isEmriId);
    const sorguSayisi = (idler: number[]) => t.tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, { get: (h, ad) => {
        const d: unknown = Reflect.get(h, ad);
        return typeof d !== 'function' ? d : (...a: unknown[]): unknown => { if (ad === 'sorgu' || ad === 'tek') n += 1; return Reflect.apply(d, h, a); };
      } });
      assert.equal((await fasonParcaHalleri(sayan, idler)).size, idler.length);
      return n;
    });
    const artmaz = async () => {
      const tek = await sorguSayisi(isler.slice(0, 1));
      assert.ok(tek > 0);
      assert.equal(await sorguSayisi(isler), tek);
    };
    await artmaz();
    // Bir kısmı gidip dönen işte içerideki kalan ayrıca okunur.
    for (const x of kurulan) { await say(x.k.id, 9, 0, 10); await gidis(x, 4); await donusYazildi(x, 4); }
    await artmaz();
  });

  test('depo işleri, sevkiyat işleri, dış operasyonlar ve giriş kontrolü aynı hâli taşır', async () => {
    const x = await isKur({ kontrol: 'karantina', adimlar: UC });
    await say(x.k.id, 9, 0, 10);
    const oku = okuyan(x);
    const GIDECEK = 'OP 10 ✓ Adım 1 bitti · Gidecek';
    assert.deepEqual(await oku('/satin-alma-dis-operasyonlar'), [GIDECEK]);
    assert.deepEqual(await oku(ISLER), [GIDECEK]);
    const birak = await istek<{ kalemIdleri: number[] }>('yonetici', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`fason:${String(x.isEmriId)}`], tasima: 'firma' });
    assert.equal(birak.durum, 200, JSON.stringify(birak.govde));
    assert.deepEqual([await oku('/stok/isler'), await oku('/stok/depo-sevk')], [[GIDECEK], [GIDECEK]]);
    const cikis = await istek('yonetici', 'POST', `/stok/depo-sevk/${String(birak.govde.kalemIdleri[0])}/cikis`);
    assert.equal(cikis.durum, 200, JSON.stringify(cikis.govde));
    await donusYazildi(x, 4);
    const YARIM = 'OP 10 ✓ Adım 1 bitti · Fasonda 5 adet';
    assert.deepEqual([await oku(ISLER), await oku('/stok/isler')], [[YARIM], [YARIM]]);
    assert.deepEqual(await oku('/kalite-merkezi/giris/bekleyenler'), ['OP 20 ✓ Adım 2 bitti · Döndü'], 'kararı beklenen parça dönmüştür, kalanı firmada olsa da');
  });

  test('parça parça gidiş: 4 parça gidip döndü, içeride bekleyen 5 parçaya döndü denmez', async () => {
    const x = await isKur({ kontrol: 'karantina', adimlar: UC });
    const oku = okuyan(x);
    const ONCEKI = 'OP 10 ✓ Adım 1 bitti';
    const cikar = async (adet: number) => {
      const birak = await istek<{ kalemIdleri: number[] }>('yonetici', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`fason:${String(x.isEmriId)}`], tasima: 'firma' });
      assert.equal(birak.durum, 200, JSON.stringify(birak.govde));
      const bekleyen = [await oku('/stok/isler'), await oku('/stok/depo-sevk')];
      const c = await istek('yonetici', 'POST', `/stok/depo-sevk/${String(birak.govde.kalemIdleri[0])}/cikis`, { adet });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return bekleyen;
    };
    await say(x.k.id, 9, 0, 10);
    await cikar(4);
    await donusYazildi(x, 4);
    assert.equal(await hal(x.isEmriId), `${ONCEKI} · Gidecek`);
    assert.deepEqual(await oku('/satin-alma-dis-operasyonlar'), [`${ONCEKI} · Gidecek`]);
    assert.deepEqual(await oku('/kalite-merkezi/giris/bekleyenler'), ['OP 20 ✓ Adım 2 bitti · Döndü'], 'dönen 4 parça');
    assert.ok((await oku(ISLER)).includes(`${ONCEKI} · Gidecek`));
    assert.deepEqual(await cikar(5), [[`${ONCEKI} · Gidecek`], [`${ONCEKI} · Gidecek`]]);
    assert.equal(await hal(x.isEmriId), `${ONCEKI} · Fasonda 5 adet`);
    await donusYazildi(x, 5);
    assert.equal(await hal(x.isEmriId), 'OP 20 ✓ Adım 2 bitti · Döndü', '9 parçanın 9u iki seferde gidip döndü');
    assert.deepEqual((await oku(ISLER)).toSorted(), ['OP 10 ✓ Adım 1 bitti', 'OP 20 ✓ Adım 2 bitti · Döndü'], 'gidiş satırı giden parçayı, geliş satırı dönen parçayı anlatır');
  });

  test('önceki operasyon sürerken gidenlerin hepsi dönse de iş dönmüş sayılmaz', async () => {
    const x = await isKur({ adimlar: UC });
    await basla(x.k.id, 10); await sayimYaz(x.k.id, 4);
    await gidis(x, 4); await donusYazildi(x, 4);
    assert.equal(await hal(x.isEmriId), 'OP 10 Adım 1 sonrası · Gidecek');
  });

  test('hepsi firmada hurda olan iş hizmetten çıkmış sayılmaz', async () => {
    const x = await isKur({ adimlar: UC });
    await say(x.k.id, 9, 0, 10); await gidis(x, 9);
    await t.tx((db) => fasonDonusuKaydet(db, t.yonetici(), x.k.id, x.isEmriId, 0, 9));
    assert.equal(await hal(x.isEmriId), 'OP 10 ✓ Adım 1 bitti · Firmada hurda');
  });
});
