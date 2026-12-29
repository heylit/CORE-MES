import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import type { Cevap } from './elle-payi-ortak.test.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5529: parça fasona kısım kısım gider; kaynağında muayene her kısım için ayrı onaylanır. Her yol üretim lotu akışı kapalı ve açık koşar.
interface Satir { muayeneIsEmriId: number; gonderilen: number; bekleyen: number }
type Ileti = { mesaj?: string };
for (const lotlu of [false, true]) describe(`stok: kısım kısım gönderilen parçada kaynağında muayene, üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'} (5529; gerçek PostgreSQL)`, { timeout: 300_000 }, () => {
  const t = fasonOrtami(`stok_kisim_muayene_${lotlu ? 'lot' : 'lotsuz'}`);
  const { o, istek } = t;
  let kym = 0;
  let depo = 0;
  before(async () => {
    await t.karantinaAc();
    await t.kisiEkle('kalite', 'kalite');
    kym = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'KYM'"))!.id;
    depo = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), 'KM-DEPO', 'Deneme depo', 'depo_zemini' FROM stok_depo RETURNING id"))!.id;
    if (lotlu) await o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', 'true'::jsonb, min(id) FROM kisi
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
  });
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const ret = (c: Cevap<Ileti>, durum: number, mesaj: string | RegExp): void => {
    assert.equal(c.durum, durum, JSON.stringify(c.govde));
    if (typeof mesaj === 'string') assert.equal(c.govde.mesaj, mesaj); else assert.match(c.govde.mesaj ?? '', mesaj);
  };
  const disMuayene = () => ({ kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: 2, kontrolDisi: true, operasyonTipiId: kym });

  // Lot açıkken malzeme depodan işe verilir (lot verişte doğar); kapalıyken istasyonda durur.
  async function malzemeVer(x: FasonIsi, miktar: string): Promise<void> {
    if (!lotlu) {
      await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', $3, now())", [x.k.ham, x.k.konum, miktar]);
      return;
    }
    tamam(await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: x.k.ham, miktar, konumId: depo }] }));
    const parti = (await o().sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [x.k.ham]))!.id;
    const { teslim } = tamam(await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: x.k.ham, miktar, statuId: null, partiId: parti, kaynak: { konumId: depo }, hedef: { istasyonId: t.istasyon() }, uretimEmriId: x.k.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    }));
    tamam(await istek('operator', 'POST', `/stok/teslimler/${teslim.id}/teslim-al`, { surum: teslim.surum, alinan: miktar }));
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL', [x.k.id]))!.n, 1, 'iş lotla yürür');
  }
  // 13 adetlik iş: OP10 bitti, OP20 fason, OP30 kaynağında muayene; sonda OP40 (sonsuz: muayene son adımdır).
  async function hazirla(g: { son?: boolean; ikinciFason?: number } = {}): Promise<{ x: FasonIsi; m: number }> {
    const opEk: Record<number, Partial<IsEmriGirdisi>> = { 30: disMuayene() };
    if (g.ikinciFason !== undefined) opEk[40] = { kaynak: { tur: 'fason', id: g.ikinciFason }, ayarSuresiDk: null, birimSureDk: null, terminGun: 3 };
    const x = await t.isKur({
      kontrol: 'karantina', adet: 13, stok: '0', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, ...(g.son === true ? [] : [{ op: 40 }])],
      opEk,
    });
    await malzemeVer(x, '65');
    await t.say(x.k.id, 13, 0, 10);
    return { x, m: await t.adimi(x.k.id, 30) };
  }
  const onay = (m: number, saglam: number, red: number, ek: { bekleyen?: number } = {}, kim = 'yonetici', kimlik: string = randomUUID()): Promise<Cevap<Ileti>> =>
    istek<Ileti>(kim, 'POST', `/kalite-merkezi/kaynakta-muayene/${m}/onay`, { saglam, red, ...ek }, kimlik);
  const bekleyen = async (m: number): Promise<Satir | undefined> =>
    tamam(await istek<{ kaynakta: Satir[] }>('yonetici', 'GET', '/kalite-merkezi/giris/bekleyenler')).kaynakta.find((k) => k.muayeneIsEmriId === m);
  const kisa = async (m: number): Promise<[number, number] | null> => { const s = await bekleyen(m); return s === undefined ? null : [s.gonderilen, s.bekleyen]; };
  const satirlar = async (m: number): Promise<[number, number][]> =>
    (await o().sahip.sorgu<{ s: number; r: number }>('SELECT saglam AS s, red AS r FROM uretim_emirleri_muayene_onayi WHERE is_emri_id = $1 ORDER BY id', [m])).map((s) => [s.s, s.r]);
  const adim = async (id: number): Promise<[string, number | null]> => {
    const a = (await o().sahip.tek<{ d: string; s: number | null }>('SELECT durum AS d, saglam_adet AS s FROM uretim_emirleri_is_emri WHERE id = $1', [id]))!;
    return [a.d, a.s];
  };
  const emir = async (x: FasonIsi): Promise<[string, number | null]> => {
    const e = (await o().sahip.tek<{ d: string; s: number | null }>('SELECT durum AS d, saglam_adet AS s FROM uretim_emri WHERE id = $1', [x.k.id]))!;
    return [e.d, e.s];
  };
  // Kalite kişisinin bu muayenedeki açık görevi ve kapanan görevlerin sonucu.
  const gorevler = async (m: number): Promise<{ acik: number; sonuclar: (string | null)[] }> => {
    const r = await o().sahip.sorgu<{ a: boolean; s: string | null }>(
      `SELECT yapildi IS NULL AS a, karar_sonucu AS s FROM bildirim_kaydi WHERE tekil_anahtar = 'uretim-emirleri.kaynakta-muayene-bekliyor:muayene:' || $1 AND kisi_id = (SELECT id FROM kisi WHERE kullanici_adi = 'kalite') ORDER BY id`, [String(m)]);
    return { acik: r.filter((x) => x.a).length, sonuclar: r.filter((x) => !x.a).map((x) => x.s) };
  };
  const donus = (x: FasonIsi, adet: number, hasar = 0, ek: object = {}): Promise<Cevap<Ileti>> =>
    t.donus(x, adet, { fasonIsi: { isEmriId: x.isEmriId, ...(hasar > 0 ? { hasarAdet: hasar } : {}), ...ek } });

  test('her kısım kendi onayını alır; onaylanmayan dönmez, aşan ve eski ekrandan gelen onay yazılmaz, iş 12 ile biter (K1, K2, K3, K4, K5, K8, K13)', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 5);
    assert.deepEqual([await kisa(m), (await gorevler(m)).acik], [[5, 5], 1]);
    tamam(await onay(m, 5, 0, { bekleyen: 5 }));
    assert.deepEqual([await kisa(m), await gorevler(m), await adim(m)], [null, { acik: 0, sonuclar: ['onaylandi'] }, ['tamam', 5]]);
    ret(await onay(m, 1, 0), 409, 'Bu muayene onaylanmış.');
    tamam(await donus(x, 5));
    await t.istasyonaAl(x);
    await t.basla(x.k.id, 40);
    await t.sayimYaz(x.k.id, 4);
    // OP40 ilk kısımla bitirilemez: fason sürer.
    await assert.rejects(t.bitir(x.k.id), /bitmeden/);

    await t.gidis(x, 8);
    assert.deepEqual([await kisa(m), (await gorevler(m)).acik], [[13, 8], 1], 'ikinci gidiş listeye ve göreve yeniden düşer');
    ret(await donus(x, 8), 409, /muayenenin onayladığı sağlam adedi aşamaz/);
    ret(await onay(m, 8, 1), 400, /muayene bekleyen 8 adedi aşıyor/);
    tamam(await onay(m, 5, 0, { bekleyen: 8 }));
    assert.deepEqual([await kisa(m), (await gorevler(m)).acik], [[13, 3], 1], 'bekleyen parça kaldıkça görev açık');
    ret(await onay(m, 3, 0, { bekleyen: 8 }), 409, /şimdi 3 adet bekliyor\. Onay yazılmadı/);
    assert.deepEqual(await satirlar(m), [[5, 0], [5, 0]], 'reddedilen onay iz bırakmaz');
    tamam(await onay(m, 2, 1, { bekleyen: 3 }));
    assert.deepEqual([await kisa(m), await gorevler(m), await satirlar(m), await adim(m)],
      [null, { acik: 0, sonuclar: ['onaylandi', 'kapandi'] }, [[5, 0], [5, 0], [2, 1]], ['tamam', 12]]);

    tamam(await donus(x, 7, 1));
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    await t.sayimYaz(x.k.id, 7);
    await t.bitir(x.k.id);
    assert.deepEqual(await emir(x), ['bitti', 12]);
    await t.denkMi(x.k);
  });

  test('onaylanan parça dönüşte hasarlanırsa sonraki kısmın hepsi yine muayene bekler; muayene son adımken emir dönenle biter (K9, K12)', async () => {
    const { x, m } = await hazirla({ son: true });
    await t.gidis(x, 5);
    tamam(await onay(m, 5, 0));
    tamam(await donus(x, 4, 1));
    assert.notEqual((await emir(x))[0], 'bitti');
    await t.gidis(x, 8);
    assert.deepEqual(await kisa(m), [13, 8]);
    tamam(await onay(m, 8, 0));
    tamam(await donus(x, 8));
    assert.equal(await t.tamamla(x), 200);
    assert.deepEqual([await adim(m), await emir(x)], [['tamam', 13], ['bitti', 12]]);
  });

  test('onaylanmadan hasar yazılan parça da, geri alınan gidiş de görevi açık bırakmaz (K13)', async () => {
    const a = await hazirla();
    await t.gidis(a.x, 13);
    tamam(await onay(a.m, 10, 0));
    assert.deepEqual([await kisa(a.m), (await gorevler(a.m)).acik], [[13, 3], 1]);
    tamam(await donus(a.x, 10, 3));
    assert.deepEqual([await kisa(a.m), await gorevler(a.m)], [null, { acik: 0, sonuclar: [null] }]);
    assert.equal(await t.tamamla(a.x), 200);

    const b = await hazirla();
    await t.gidis(b.x, 5);
    tamam(await onay(b.m, 5, 0));
    await t.gidis(b.x, 8);
    assert.equal((await gorevler(b.m)).acik, 1);
    tamam(await t.gidisDuzelt(b.x, 3));
    assert.deepEqual([await kisa(b.m), (await gorevler(b.m)).acik], [[8, 3], 1], 'kısmi düzeltmede kalan bekler');
    tamam(await onay(b.m, 3, 0));
    await t.gidis(b.x, 5);
    tamam(await t.gidisDuzelt(b.x, 0));
    assert.deepEqual([await kisa(b.m), (await gorevler(b.m)).acik], [null, 0]);
  });

  test('onaydan sonra gidiş azaltılıp yeniden gönderilirse eski onay yeni gidenin yerine sayılır (K15)', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    tamam(await onay(m, 13, 0));
    tamam(await t.gidisDuzelt(x, 10));
    await t.gidis(x, 3);
    assert.equal(await kisa(m), null);
    for (const adet of [10, 3]) tamam(await donus(x, adet));
  });

  for (const onayli of [false, true]) test(`bütün gidiş 0'a düzeltilince fason başlamamış olur, ${onayli ? 'eski onay yeni gidenin yerine sayılır' : 'muayene görevi notuyla açık kalır'}; yeniden giden onaylanır, iş biter (K16, 5464 ile)`, async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 5);
    if (onayli) tamam(await onay(m, 5, 0));
    tamam(await t.gidisDuzelt(x, 0));
    assert.deepEqual([(await adim(x.isEmriId))[0], await kisa(m), (await gorevler(m)).acik], ['bekliyor', null, onayli ? 0 : 1]);
    // Fason içeri alınamaz: arkasında kaynağında muayene var.
    const s = (await o().sahip.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [x.k.id]))!.s;
    const ic = await istek<Ileti>('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/uretim-yeri`, { surum: s, opNo: 20, yer: 'ic', firmaId: null, terminGun: null });
    ret(ic, 409, /Ardında dış kontrol adımı olan fason adımı içeri alınmaz/);
    await t.gidis(x, 13);
    assert.deepEqual([(await adim(x.isEmriId))[0], await kisa(m), (await gorevler(m)).acik], ['calisiyor', [13, onayli ? 8 : 13], 1]);
    ret(await donus(x, 13), 409, /muayenenin onayladığı sağlam adedi aşamaz|muayene/i);
    tamam(await onay(m, onayli ? 8 : 13, 0));
    assert.deepEqual([await kisa(m), (await gorevler(m)).acik, await adim(m)], [null, 0, ['tamam', 13]]);
    for (const adet of [10, 3]) tamam(await donus(x, adet));
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    await t.say(x.k.id, 13, 0, 40);
    assert.deepEqual(await emir(x), ['bitti', 13]);
    await t.denkMi(x.k);
  });

  // Kuruluştan önceki onayın satırı tabloda yoktur: adım bitmiş, sağlamı yazılı.
  const eskiOnay = (m: number, saglam: number) =>
    o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = $2 WHERE id = $1", [m, saglam]);
  test('kuruluştan önce takılmış iş açılır; yazılmamış red bir kez girilince listeden çıkar (K6, K7)', async () => {
    const a = await hazirla();
    await t.gidis(a.x, 5);
    await eskiOnay(a.m, 5);
    tamam(await donus(a.x, 5));
    await t.gidis(a.x, 8);
    assert.deepEqual(await kisa(a.m), [13, 8]);
    tamam(await onay(a.m, 8, 0));
    tamam(await donus(a.x, 8));
    assert.equal(await t.tamamla(a.x), 200);
    await t.istasyonaAl(a.x);
    await t.say(a.x.k.id, 13, 0, 40);
    assert.deepEqual(await emir(a.x), ['bitti', 13]);
    await t.denkMi(a.x.k);

    const b = await hazirla();
    await t.gidis(b.x, 13);
    await eskiOnay(b.m, 12);
    assert.deepEqual(await kisa(b.m), [13, 1]);
    tamam(await onay(b.m, 0, 1));
    assert.deepEqual([await kisa(b.m), await adim(b.m)], [null, ['tamam', 12]]);

    const c = await hazirla();
    await t.gidis(c.x, 13);
    await eskiOnay(c.m, 12);
    tamam(await donus(c.x, 6));
    tamam(await donus(c.x, 6, 1));
    assert.equal(await kisa(c.m), null, 'hasarla hesabı kapanan listeye düşmez');
  });

  test('aynı anda iki onaydan biri yazılır; aynı istek yinelenirse tek satır kalır; yetkisiz onaylayamaz (K8, K14)', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 5);
    tamam(await onay(m, 5, 0));
    await t.gidis(x, 8);
    const ikisi = await Promise.all([onay(m, 3, 0, { bekleyen: 8 }), onay(m, 3, 0, { bekleyen: 8 }, 'kalite')]);
    assert.deepEqual(ikisi.map((c) => c.durum).sort(), [200, 409]);
    const kimlik = randomUUID();
    for (let i = 0; i < 2; i += 1) tamam(await onay(m, 2, 0, { bekleyen: 5 }, 'yonetici', kimlik));
    assert.deepEqual([await satirlar(m), await adim(m), await kisa(m)], [[[5, 0], [3, 0], [2, 0]], ['tamam', 10], [13, 3]]);
    assert.equal((await onay(m, 3, 0, {}, 'operator')).durum, 403);
  });

  for (const dogrudan of [true, false]) test(`sonraki adım da fason: her kısım kendi onayı kadar ilerler, ${dogrudan ? 'doğrudan sevk' : 'atölyeden'} (K10)`, async () => {
    const firma = await t.firmaAc();
    const { x, m } = await hazirla({ ikinciFason: firma });
    const x2: FasonIsi = { ...x, firma, isEmriId: await t.adimi(x.k.id, 40) };
    const don = async (adet: number, hasar = 0): Promise<void> => { tamam(await donus(x, adet, hasar, dogrudan ? { dogrudanSevk: true } : {})); };
    await t.gidis(x, 5);
    tamam(await onay(m, 5, 0));
    await don(5);
    // Doğrudan sevk ikinci gidişi kendisi yazar.
    assert.equal((await t.gidisYaz(x2, dogrudan ? 1 : 6)).durum, 409);
    if (!dogrudan) await t.gidis(x2, 5);
    await t.gidis(x, 8);
    tamam(await onay(m, 7, 1));
    await don(7, 1);
    if (!dogrudan) await t.gidis(x2, 7);
    assert.equal(await t.tamamla(x), 200);
    const giden = (await o().sahip.tek<{ n: number }>("SELECT sum(adet)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis'", [x2.isEmriId]))!.n;
    assert.deepEqual([await t.donen(x), giden], [12, 12]);
  });

  if (!lotlu) test('eski düzendeki işte firmadan firmaya aktarım her onayda yalnız o kısım kadar yazılır (K11)', async () => {
    const firma = await t.firmaAc();
    const x = await t.isKur({ kontrol: 'eski', fasonEk: { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 1 }, sonFason: firma });
    await t.say(x.k.id, 9, 0, 10);
    const aktarimlar = async (): Promise<[number, number][]> =>
      (await o().sahip.sorgu<{ s: number; h: number }>('SELECT saglam_adet AS s, hurda_adet AS h FROM uretim_emirleri_fason_aktarimi WHERE is_emri_id = $1 ORDER BY id', [x.isEmriId])).map((a) => [a.s, a.h]);
    await t.gidis(x, 4);
    await t.muayeneOnayla(x, 4, 0);
    assert.deepEqual(await aktarimlar(), [[4, 0]]);
    await t.gidis(x, 5);
    await t.muayeneOnayla(x, 4, 1);
    assert.deepEqual(await aktarimlar(), [[4, 0], [4, 1]]);
    assert.equal(await t.tamamla(x), 200);
  });
});
