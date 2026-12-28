import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, test } from 'node:test';
import type { KaliteDurumu, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kaliteDegistir } from './servis.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import * as sorgular from './sorgular.ts';
import { yoldakiLotsuzOrtami } from './yoldaki-lotsuz-ortak.test.ts';

// Eksi onayı kalite kararını aşmaz: serbest olmayan satır eksiye düşmez, reddedilen parça geri almayla sağlam olarak dönmez. Veriler uydurmadır.
describe('stok: eksi onayı ve kalite (gerçek PostgreSQL)', { timeout: 480_000 }, () => {
  const { al, emirAc, gonder, isEmriNo, istek, o, olur, op10, statu, yer, yeniFreze } = yoldakiLotsuzOrtami('stok_eksi_kalite');
  interface C { mesaj?: string; kod?: string; uyari?: string; hareketIdler?: number[] }
  let sira = 0;
  beforeEach(async () => {
    await yeniFreze();
    await o().sahip.sorgu('UPDATE recete_rota_statu SET malzeme_no = (SELECT stok_kodu FROM malzeme_katalog_karti WHERE no = $1) WHERE id = $2', [yer.hm, statu.get(10)]);
  });
  const neden = 'ORN yanlış';
  const yap = (yol: string, govde: object = {}) => istek<C>('yonetici', 'POST', `/stok${yol}`, govde);
  const gecer = async (yol: string, govde: object = {}): Promise<C> => olur(yap(yol, govde));
  const yerAc = async (tur = 'ara_alan'): Promise<number> => (await o().sahip.tek<{ id: number }>(
    "INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'EK-' || $1::int, $2 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [sira += 1, tur]))!.id;
  const girsin = async (konumId: number, miktar: number) => {
    const belge = (await olur(istek<{ belge: { id: number } }>('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: String(miktar), konumId }] }))).belge.id;
    return { belge, parti: (await o().sahip.tek<{ p: number }>('SELECT parti_id AS p FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1', [belge]))!.p };
  };
  const tasi = async (kaynakKonumId: number, hedefKonumId: number, partiId: number, miktar: number): Promise<number> =>
    (await gecer('/tasima', { malzemeId: yer.hm, kaynakKonumId, hedefKonumId, partiId, miktar: String(miktar), aciklama: null })).hareketIdler!.at(-1)!;
  const cevir = async (konumId: number, partiId: number | null, kaynak: KaliteDurumu, hedef: KaliteDurumu, miktar: number, statuId: number | null = null): Promise<void> => {
    const kisi = (await o().vt.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'yonetici'"))!.id;
    await o().vt.tx((db) => kaliteDegistir(db, kisi, { malzemeId: yer.hm, konumId, partiId, statuId, kaynak, hedef, miktar: BigInt(miktar) * 1000n, uretimEmriId: null, aciklama: 'ORN kalite' }));
  };
  // Lotun yerlerdeki stoğu: "serbest 3, red 2".
  const stok = async (konumId: number, partiId: number): Promise<string> => (await o().sahip.sorgu<{ q: string; m: number }>(
    'SELECT kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3 GROUP BY 1 ORDER BY 1 DESC', [yer.hm, konumId, partiId]))
    .map((x) => `${x.q} ${String(x.m)}`).join(', ');
  const defter = async (): Promise<number> => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [yer.hm]))!.n;
  const tutar = async (): Promise<void> => { assert.deepEqual((await o().vt.tx((db) => sorgular.bakiyeDefterFarki(db))).filter((f) => f.malzemeId === yer.hm), []); };
  // Onay sorulmadan da onayla da reddedilir ve hiçbir şey yazılmaz.
  const reddedilir = async (yol: string, govde: object, mesaj: RegExp): Promise<void> => {
    const once = await defter();
    for (const g of [govde, { ...govde, eksiOnay: true }]) {
      const r = await yap(yol, g);
      assert.equal(r.durum, 422, JSON.stringify(r.govde));
      assert.match(r.govde.mesaj!, mesaj);
    }
    assert.equal(await defter(), once);
  };
  const cikis = (konumId: number, partiId: number, kaliteDurumu: KaliteDurumu, cikisNedeni: string, miktar: number, ek: object = {}) =>
    ({ malzemeId: yer.hm, konumId, partiId, kaliteDurumu, cikisNedeni, miktar: String(miktar), aciklama: null, ...ek });
  // A'daki 10'luk lottan 5'i B'ye taşınır, orada bir kısmı kalite kararı alır.
  const tasinan = async (hedef: KaliteDurumu, n: number) => {
    const [a, b] = [await yerAc(), await yerAc()];
    const { parti } = await girsin(a, 10);
    const h = await tasi(a, b, parti, 5);
    await cevir(b, parti, 'serbest', hedef, n);
    return { a, b, parti, h };
  };
  // Ekrandan doğrudan yazılamayan taşıma: lotsuz stok ve lot devri.
  const elleTasi = async (kaynakKonumId: number | null, hedefKonumId: number, partiId: number | null, miktar: number, hedefPartiId: number | null = null): Promise<number> => {
    const kisiId = (await o().vt.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'yonetici'"))!.id;
    return o().vt.tx(async (db) => {
      const id = await sorgular.hareketYaz(db, hareket({ tur: kaynakKonumId === null ? 'giris' : 'transfer', malzemeId: yer.hm, miktar: String(miktar), kisiId, partiId, partiSecimi: partiId === null ? null : 'kisi', hedefPartiId,
        kaynakKonumId, hedefKonumId, ...(kaynakKonumId === null ? { girisKaynagi: 'mal_kabul' } : {}), aciklama: 'ORN' }));
      if (kaynakKonumId !== null) await bakiyeDegistir(db, { malzemeId: yer.hm, konumId: kaynakKonumId, partiId, fark: BigInt(-miktar) * 1000n });
      await bakiyeDegistir(db, { malzemeId: yer.hm, konumId: hedefKonumId, partiId: hedefPartiId ?? partiId, fark: BigInt(miktar) * 1000n });
      return id;
    });
  };
  const geriAl = (h: number): string => `/hareketler/${String(h)}/geri-al`;
  const duzelt = (h: number): string => `/hareketler/${String(h)}/akis-duzelt`;
  const KARAR = /Eksi onayı kalite kararını aşmaz/;

  for (const [kalite, sebep, ad] of [['red', 'fire', 'red'], ['karar_bekliyor', 'numune', 'kalite kararı bekleyen'], ['sartli', 'sevk', 'şartlı kabul']] as const) {
    test(`çıkış, ${kalite}: satırdakinden fazlası onay sorulmadan reddedilir, onay da açmaz; kadarı çıkar`, async () => {
      const a = await yerAc();
      const { parti } = await girsin(a, 6);
      await cevir(a, parti, 'serbest', kalite, 2);
      await reddedilir('/cikis', cikis(a, parti, kalite, sebep, 5), new RegExp(`2 adet ${ad} stok var, 5 adet çıkarılamaz`));
      await gecer('/cikis', cikis(a, parti, kalite, sebep, 2));
      assert.equal(await stok(a, parti), 'serbest 4');
      await reddedilir('/cikis', cikis(a, parti, kalite, sebep, 1), new RegExp(`0 adet ${ad} stok var, 1 adet çıkarılamaz`));
      await tutar();
    });
  }
  test('çıkış, hâlli red parça: fire aynı kurala uyar', async () => {
    const a = await yerAc(), statuId = statu.get(10)!;
    const { parti } = await girsin(a, 6);
    await gecer('/statu-degistir', { malzemeId: yer.hm, konumId: a, partiId: parti, kaynakStatuId: null, hedefStatuId: statuId, miktar: '6' });
    await cevir(a, parti, 'serbest', 'red', 2, statuId);
    await reddedilir('/cikis', cikis(a, parti, 'red', 'fire', 3, { statuId }), /2 adet red stok var, 3 adet çıkarılamaz/);
    await gecer('/cikis', cikis(a, parti, 'red', 'fire', 2, { statuId }));
    assert.equal(await stok(a, parti), 'serbest 4');
  });
  test('çıkış, red parça yeterken bugünkü gibi: sevk, numune, diğer ve emre sarf (147 b, 135); sarfta da eksiye düşmez', async () => {
    const a = await yerAc();
    const { parti } = await girsin(a, 6);
    await cevir(a, parti, 'serbest', 'red', 5);
    for (const n of ['sevk', 'numune', 'diger']) assert.match((await gecer('/cikis', cikis(a, parti, 'red', n, 1))).uyari!, /^Red parça/);
    const uretimEmriId = (await emirAc(5, { hamYeri: yer.depo })).id;
    await reddedilir('/cikis', cikis(a, parti, 'red', 'uretime_sarf', 3, { uretimEmriId }), /2 adet red stok var, 3 adet çıkarılamaz/);
    await gecer('/cikis', cikis(a, parti, 'red', 'uretime_sarf', 1, { uretimEmriId }));
    assert.equal(await stok(a, parti), 'serbest 1, red 1');
  });
  test('kalite kararı bekleyen parça yokken eksi onayı çıkışta ve geri almada bugünkü gibi çalışır', async () => {
    const [a, b] = [await yerAc(), await yerAc()];
    const { parti } = await girsin(a, 10);
    const h = await tasi(a, b, parti, 5);
    await gecer('/cikis', cikis(b, parti, 'serbest', 'numune', 2));
    const r = await yap(geriAl(h));
    assert.deepEqual([r.durum, r.govde.kod], [409, 'ONAY_GEREKLI']);
    await gecer(geriAl(h), { eksiOnay: true });
    assert.deepEqual([await stok(a, parti), await stok(b, parti)], ['serbest 10', 'serbest -2']);
    await gecer('/cikis', cikis(b, parti, 'serbest', 'fire', 1, { eksiOnay: true }));
    assert.equal(await stok(b, parti), 'serbest -3');
  });

  for (const [kalite, n] of [['red', 5], ['red', 2], ['karar_bekliyor', 5], ['karar_bekliyor', 1]] as const) {
    test(`geri alma: taşınan 5'in ${String(n)}'i ${kalite}: hiçbir yoldan geri alınmaz, serbest bırakılınca alınır`, async () => {
      const { a, b, parti, h } = await tasinan(kalite, n);
      const saglam = await tasinan('red', 1);
      await cevir(saglam.b, saglam.parti, 'red', 'serbest', 1);
      const c = await yerAc();
      await reddedilir(geriAl(h), {}, KARAR);
      await reddedilir('/hareketler/geri-al', { hareketIdler: [saglam.h, h] }, KARAR);
      await reddedilir(duzelt(h), { eylem: 'geri_al', neden }, KARAR);
      await reddedilir(duzelt(h), { eylem: 'nereye', konumId: c, neden }, KARAR);
      assert.deepEqual([await stok(a, parti), await stok(saglam.b, saglam.parti)], ['serbest 5', 'serbest 5']);
      await cevir(b, parti, kalite, 'serbest', n);
      await gecer('/hareketler/geri-al', { hareketIdler: [saglam.h, h] });
      assert.deepEqual([await stok(a, parti), await stok(b, parti)], ['serbest 10', '']);
      await tutar();
    });
  }
  test('geri alma: şartlı kabul parça da serbest sayılmaz', async () => {
    const { a, parti, h } = await tasinan('sartli', 5);
    await reddedilir(geriAl(h), {}, /şartlı/);
    assert.equal(await stok(a, parti), 'serbest 5');
  });
  test('akış düzeltmesi: sonucu eksiye düşürmeyen geçer, düşüren geçmez', async () => {
    const { a, b, parti, h } = await tasinan('red', 1);
    await reddedilir(duzelt(h), { eylem: 'miktar', miktar: '0.5', neden }, KARAR);
    const y = await gecer(duzelt(h), { eylem: 'miktar', miktar: '4', neden, eksiOnay: true });
    assert.deepEqual([await stok(a, parti), await stok(b, parti)], ['serbest 6', 'serbest 3, red 1']);
    // Yalnız nereden geldiği düzeltilir: B'deki stok değişmez.
    const c = await yerAc();
    await tasi(a, c, parti, 6);
    await gecer(duzelt(y.hareketIdler!.at(-1)!), { eylem: 'nereden', konumId: c, neden, eksiOnay: true });
    assert.deepEqual([await stok(a, parti), await stok(b, parti), await stok(c, parti)], ['serbest 4', 'serbest 3, red 1', 'serbest 2']);
    await tutar();
  });
  test('önceden eksi satır: onu daha eksiye düşürmeyen geri alma geçer', async () => {
    const [a, b] = [await yerAc(), await yerAc()];
    const { parti } = await girsin(a, 10);
    const gelen = await tasi(a, b, parti, 5);
    const giden = await tasi(b, a, parti, 2);
    await cevir(b, parti, 'serbest', 'red', 1);
    await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = -1 WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3 AND kalite_durumu = 'serbest'", [yer.hm, b, parti]);
    await reddedilir(geriAl(gelen), {}, KARAR);
    await gecer(geriAl(giden));
    assert.equal(await stok(b, parti), 'serbest 1, red 1');
  });
  test('teslim alınan parça reddedilince teslim başka yere taşınmaz', async () => {
    const e = await emirAc(10);
    await op10(e, 10);
    const t = await gonder(e, 10, { akis: { isEmriId: await isEmriNo(e.id, 10) } });
    assert.equal((await al(t, 10)).durum, 200);
    const h = (await o().sahip.tek<{ h: number; p: number; s: number | null; k: number }>('SELECT hareket_id AS h, parti_id AS p, statu_id AS s, hedef_konum_id AS k FROM stok_teslim WHERE id = $1', [t.id]))!;
    await cevir(h.k, h.p, 'serbest', 'red', 4, h.s);
    const hedef = await yerAc();
    await reddedilir(`/hareketler/${String(h.h)}/baska-yere`, { hedef: { konumId: hedef }, kaynakKimligi: randomUUID() }, KARAR);
    await reddedilir(geriAl(h.h), {}, KARAR);
    await cevir(h.k, h.p, 'red', 'serbest', 4, h.s);
    await olur(istek<TeslimCevabi>('yonetici', 'POST', `/stok/hareketler/${String(h.h)}/baska-yere`, { hedef: { konumId: hedef }, kaynakKimligi: randomUUID(), gerekce: 'ORN rota dışı' }));
    assert.equal(await stok(hedef, h.p), 'serbest 10');
  });
  test('red kararı ve onaylı geri alma aynı anda: sağlam stok çoğalmaz', async () => {
    for (let i = 0; i < 6; i += 1) {
      const [a, b] = [await yerAc(), await yerAc()];
      const { parti } = await girsin(a, 5);
      const h = await tasi(a, b, parti, 5);
      const [k, g] = await Promise.allSettled([cevir(b, parti, 'serbest', 'red', 5), yap(geriAl(h), { eksiOnay: true })]);
      const geldi = g.status === 'fulfilled' && g.value.durum === 200;
      assert.notEqual(k.status === 'fulfilled', geldi, 'yalnız biri yazılır');
      assert.deepEqual([await stok(a, parti), await stok(b, parti)], geldi ? ['serbest 5', ''] : ['', 'red 5']);
    }
    await tutar();
  });
  // Bilinen açık: reddedilen parça yeni lotta sağlam görünür. Ret, reddedilenli kabulün her düzeltmesini durdururdu; sayılar değişirse görülsün.
  test('mal kabul düzeltmesi reddedilenli lotta bugünkü gibi yazılır: eski lot eksi, yeni lot sağlam', async () => {
    const a = await yerAc();
    const { belge, parti } = await girsin(a, 10);
    await cevir(a, parti, 'serbest', 'red', 3);
    await gecer(`/mal-kabuller/${String(belge)}/duzelt`, { satirlar: [{ malzemeId: yer.hm, miktar: '8', konumId: a }], eksiOnay: true });
    const yeni = (await o().sahip.tek<{ p: number }>('SELECT max(parti_id) AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [yer.hm, a]))!.p;
    assert.deepEqual([await stok(a, parti), await stok(a, yeni)], ['serbest -3, red 3', 'serbest 8']);
  });
  test('miktar iki adımda azaltılınca da reddedilen parça sağlam dönmez', async () => {
    const [a, b, c] = [await yerAc(), await yerAc(), await yerAc()];
    const { parti } = await girsin(a, 10);
    const h = await tasi(a, b, parti, 5);
    await tasi(b, c, parti, 3);
    await cevir(c, parti, 'serbest', 'red', 3);
    const y = await gecer(duzelt(h), { eylem: 'miktar', miktar: '3', neden, eksiOnay: true });
    assert.deepEqual([await stok(a, parti), await stok(b, parti), await stok(c, parti)], ['serbest 7', '', 'red 3']);
    await reddedilir(duzelt(y.hareketIdler!.at(-1)!), { eylem: 'miktar', miktar: '1', neden }, KARAR);
    await reddedilir(geriAl(y.hareketIdler!.at(-1)!), {}, KARAR);
    assert.deepEqual([await stok(a, parti), await stok(b, parti), await stok(c, parti)], ['serbest 7', '', 'red 3']);
    await tutar();
  });
  test('zincir taşıma: son yerde reddedilen parça ilk taşımanın geri alınmasıyla da dönmez; ikisi birlikte de', async () => {
    const [a, b, c] = [await yerAc(), await yerAc(), await yerAc()];
    const { parti } = await girsin(a, 5);
    const ilk = await tasi(a, b, parti, 5), son = await tasi(b, c, parti, 5);
    await cevir(c, parti, 'serbest', 'red', 5);
    await reddedilir(geriAl(ilk), {}, KARAR);
    await reddedilir('/hareketler/geri-al', { hareketIdler: [ilk, son] }, KARAR);
    await cevir(c, parti, 'red', 'serbest', 5);
    await gecer('/hareketler/geri-al', { hareketIdler: [ilk, son] });
    assert.equal(await stok(a, parti), 'serbest 5');
  });
  test('reddedilen parça fire ile çıktıktan sonra taşıma geri alınmaz; fire geri alınıp serbest bırakılınca alınır', async () => {
    const { a, b, parti, h } = await tasinan('red', 5);
    const fire = (await gecer('/cikis', cikis(b, parti, 'red', 'fire', 5))).hareketIdler!.at(-1)!;
    await reddedilir(geriAl(h), {}, /5 adet reddedildi, karar bekliyor ya da şartlı/);
    await gecer(geriAl(fire));
    await cevir(b, parti, 'red', 'serbest', 5);
    await gecer(geriAl(h));
    assert.equal(await stok(a, parti), 'serbest 10');
  });
  test('statü değişiminin geri alınması: yeni statüde reddedilen parça eski statüye sağlam dönmez', async () => {
    const a = await yerAc(), statuId = statu.get(10)!;
    const { parti } = await girsin(a, 5);
    const h = (await gecer('/statu-degistir', { malzemeId: yer.hm, konumId: a, partiId: parti, kaynakStatuId: null, hedefStatuId: statuId, miktar: '5' })).hareketIdler!.at(-1)!;
    await cevir(a, parti, 'serbest', 'red', 5, statuId);
    await reddedilir(geriAl(h), {}, KARAR);
    assert.equal(await stok(a, parti), 'red 5');
  });
  test('kararı kalkan parça sonra kullanıldıysa geri alma bugünkü gibi onayla geçer; taşımadan önceki red de durdurmaz', async () => {
    const { a, b, parti, h } = await tasinan('red', 2);
    await cevir(b, parti, 'red', 'serbest', 2);
    await gecer('/cikis', cikis(b, parti, 'serbest', 'numune', 2));
    assert.equal((await yap(geriAl(h))).govde.kod, 'ONAY_GEREKLI');
    await gecer(geriAl(h), { eksiOnay: true });
    assert.deepEqual([await stok(a, parti), await stok(b, parti)], ['serbest 10', 'serbest -2']);
    const x = await tasinan('red', 5);
    const h2 = await tasi(x.a, x.b, x.parti, 5);
    await gecer('/cikis', cikis(x.b, x.parti, 'serbest', 'numune', 2));
    await gecer(geriAl(h2), { eksiOnay: true });
    assert.deepEqual([await stok(x.a, x.parti), await stok(x.b, x.parti)], ['serbest 5', 'serbest -2, red 5']);
  });
  test('Nereden düzeltmesi: yeni kaynakta duran red parça sağlam sayılmaz', async () => {
    const { a, b, parti } = await tasinan('red', 4);
    const h = await tasi(a, await yerAc(), parti, 5);
    await reddedilir(duzelt(h), { eylem: 'nereden', konumId: b, neden }, /4 red \(karantinada\)/);
    assert.equal(await stok(b, parti), 'serbest 1, red 4');
  });
  test('eksiye düşmüş red satırı düzelten geri alma geçer', async () => {
    const a = await yerAc();
    const { parti } = await girsin(a, 6);
    await cevir(a, parti, 'serbest', 'red', 3);
    const h = (await gecer('/cikis', cikis(a, parti, 'red', 'fire', 3))).hareketIdler!.at(-1)!;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, kalite_durumu, ilk_giris) VALUES ($1, $2, $3, -3, 'red', now())", [yer.hm, a, parti]);
    await gecer(geriAl(h));
    assert.equal(await stok(a, parti), 'serbest 3');
  });
  test('kilogramla tutulan kartta ileti birimi ve virgülü yazar', async () => {
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit::jsonb, '{com,birim}', '"kg"') WHERE no = $1`, [yer.hm]);
    try {
      const a = await yerAc();
      const { parti } = await girsin(a, 6);
      await cevir(a, parti, 'serbest', 'red', 3);
      await gecer('/cikis', { ...cikis(a, parti, 'red', 'fire', 0), miktar: '0.5' });
      await reddedilir('/cikis', cikis(a, parti, 'red', 'fire', 3), /2,5 kg red stok var, 3 kg çıkarılamaz/);
    } finally {
      await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kayit = (kayit::jsonb #- '{com,birim}') WHERE no = $1`, [yer.hm]);
    }
  });
  test('toplama listesi: sonradan reddedilen ya da karar bekleyen parça toplanmaz, listenin öteki adımı toplanır', async () => {
    for (const [kalite, hedefli] of [['red', true], ['red', false], ['karar_bekliyor', true], ['karar_bekliyor', false]] as const) {
      const [a, b, hedef] = [await yerAc('depo_zemini'), await yerAc('depo_zemini'), await yerAc()];
      const x = await girsin(a, 5), y = await girsin(b, 5);
      // Liste en eski girişten önerir: hepsi istenirse iki yer de listeye girer.
      const hepsi = (await o().sahip.tek<{ m: string }>(`SELECT sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
        WHERE b.malzeme_id = $1 AND b.kalite_durumu = 'serbest' AND b.statu_id IS NULL AND b.miktar > 0 AND k.tur IN ('raf_gozu', 'kabul', 'depo_zemini')`, [yer.hm]))!.m;
      const t = await olur(istek<{ toplama: { id: number; surum: number }; adimlar: { id: number; konumId: number }[] }>('yonetici', 'POST', '/stok/toplamalar',
        { ad: 'ORN liste', kalemler: [{ malzemeId: yer.hm, miktar: hepsi }], ...(hedefli ? { hedef: { konumId: hedef } } : {}) }));
      await cevir(a, x.parti, 'serbest', kalite, 5);
      const yol = (konumId: number): string => `/toplamalar/${String(t.toplama.id)}/adimlar/${String(t.adimlar.find((s) => s.konumId === konumId)!.id)}/topla`;
      await reddedilir(yol(a), { surum: t.toplama.surum }, KARAR);
      await gecer(yol(b), { surum: t.toplama.surum });
      assert.deepEqual([await stok(a, x.parti), await stok(b, y.parti), await stok(hedef, y.parti)], [`${kalite} 5`, '', hedefli ? 'serbest 5' : '']);
      if (hedefli) await gecer('/cikis', cikis(hedef, y.parti, 'serbest', 'fire', 5));
    }
  });
  test('geri alınmış taşımanın kendi nedeni söylenir', async () => {
    const [a, b] = [await yerAc(), await yerAc()];
    const { parti } = await girsin(a, 5);
    const h = await tasi(a, b, parti, 5);
    await gecer(geriAl(h));
    await cevir(a, parti, 'serbest', 'red', 3);
    const r = await yap(geriAl(h));
    assert.deepEqual([r.durum, r.govde.kod], [409, 'CAKISMA'], r.govde.mesaj);
  });
  test('aynı yere iki taşıma birlikte geri alınırken red ikisinin arasında yazılmışsa da ret verir', async () => {
    const { a, b, parti, h } = await tasinan('red', 5);
    const ikinci = await tasi(a, b, parti, 5);
    await reddedilir('/hareketler/geri-al', { hareketIdler: [h, ikinci] }, /5 adet reddedildi/);
    assert.equal(await stok(b, parti), 'serbest 5, red 5');
  });
  test('şartlı parçanın taşıması, bir kısmı çıktıktan sonra eksi onayıyla geri alınmaz', async () => {
    const [a, b] = [await yerAc(), await yerAc()];
    const { parti } = await girsin(a, 5);
    await cevir(a, parti, 'serbest', 'sartli', 5);
    const t = (await olur(istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: yer.hm, partiId: parti, statuId: null, kaliteDurumu: 'sartli', miktar: '5', not: null, kaynakKimligi: randomUUID(),
      kaynak: { konumId: a }, hedef: { konumId: b }, birak: true }))).teslim;
    const h = (await o().sahip.tek<{ h: number }>('SELECT hareket_id AS h FROM stok_teslim WHERE id = $1', [t.id]))!.h;
    await gecer('/cikis', cikis(b, parti, 'sartli', 'numune', 3));
    await reddedilir(geriAl(h), {}, /2 adet şartlı kabul stok var, 5 adet geri alınamaz/);
    assert.equal(await stok(b, parti), 'sartli 2');
  });
  test('lot devri: hedef lotta reddedilen parça eski lota sağlam dönmez; taşımadan sonra ayrılan lotta reddedilen de', async () => {
    const [a, b, c] = [await yerAc(), await yerAc(), await yerAc()];
    const { parti } = await girsin(a, 5), yeniLot = (await girsin(c, 1)).parti;
    const h = await elleTasi(a, b, parti, 5), devir = await elleTasi(b, b, parti, 5, yeniLot);
    await cevir(b, yeniLot, 'serbest', 'red', 5);
    await reddedilir(geriAl(devir), {}, /5 adet reddedildi/);
    await reddedilir(geriAl(h), {}, /5 adet reddedildi/);
    assert.deepEqual([await stok(a, parti), await stok(b, yeniLot)], ['', 'red 5']);
  });
  test('lotsuz stok: yalnız taşındığı yerdeki karar sayılır, başka yerdeki lotsuz red durdurmaz', async () => {
    const [a, b, c] = [await yerAc(), await yerAc(), await yerAc()];
    await elleTasi(null, a, null, 10);
    const h = await elleTasi(a, b, null, 5), h2 = await elleTasi(a, c, null, 5);
    await cevir(c, null, 'serbest', 'red', 5);
    await reddedilir(geriAl(h2), {}, /5 adet reddedildi/);
    await gecer('/cikis', { malzemeId: yer.hm, konumId: b, partiId: null, miktar: '2', cikisNedeni: 'numune', aciklama: null });
    await gecer(geriAl(h), { eksiOnay: true });
  });
});
