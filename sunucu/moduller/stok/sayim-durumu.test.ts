import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { GOZ_DEGISTI_NEDENI } from '#paylasilan/sayim-yigini.ts';
import { konumAyrintiCevabi, sayimFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { KaliteDurumu, KonumAyrintiCevabi, SayimCevabi, SayimFarklariCevabi, SonDuzeltmelerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { lotlarinRedPaylari } from './disari.ts';
import { kaliteDegistir, karantinaSahibiCozucusuKaydet, statuTasi, teslimGonder } from './servis.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 4997: sayım işlem görmüş (statülü) ve kalitesi serbest olmayan stoğu da kendi durumunda sayar. Veriler uydurmadır.
describe('stok: statülü ve serbest olmayan stoğun sayımı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const id = await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      const yonetici = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    });
    kisiler.set(ad, id);
    await girisYap(ad);
  }
  async function girisYap(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  const ekle = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, [...p]))!.id;
  let kartSira = 0;
  async function kart(): Promise<number> {
    kartSira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['SS-DNG-']);
    const r = await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'sarf', 'SS-DNG-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ss-dng-${kartSira}`, kartSira, JSON.stringify({ id: `ss-dng-${kartSira}`, com: { ad: `Deneme sarf ${kartSira}` } }), kisiler.get('yonetici')],
    );
    return r!.no;
  }
  async function malKabul(malzemeId: number, miktar: string): Promise<number> {
    const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().vt.tek<{ id: number }>('SELECT id FROM stok_parti WHERE malzeme_id = $1', [malzemeId]))!.id;
  }
  const esikYaz = async (yuzde: string): Promise<void> => { await o().sahip.sorgu("UPDATE stok_depo SET sayim_esik_yuzde = $1 WHERE kod = 'ANA'", [yuzde]); };
  type Satir = [malzemeId: number, partiId: number | null, sayilan: string, statuId?: number | null, kalite?: KaliteDurumu];
  type SayimYaniti = Cevap<SayimCevabi & { mesaj?: string }>;
  const gozOku = async (konumId: number): Promise<KonumAyrintiCevabi> => {
    const c = await istek('depo', 'GET', `/stok/konumlar/${konumId}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return konumAyrintiCevabi.parse(c.govde);
  };
  // Ekranın gönderdiği gövde: göz okunur, her satır okunan miktarla gider.
  const govdeKur = (g: KonumAyrintiCevabi, l: readonly Satir[]) => ({
    konumId: g.konum.id, okunanHareketId: g.sonHareketId, satirlar: l.map(([malzemeId, partiId, sayilanMiktar, statuId = null, kaliteDurumu = 'serbest']) => {
      const b = g.bakiyeler.find((x) => x.malzemeId === malzemeId && x.partiId === partiId && x.statuId === statuId && x.kaliteDurumu === kaliteDurumu);
      return { malzemeId, partiId, statuId, kaliteDurumu, sayilanMiktar, beklenenMiktar: b?.miktar ?? '0', beklenenYolda: b?.yolda ?? '0' };
    }),
  });
  const yolla = (kim: string, govde: object): Promise<SayimYaniti> => istek(kim, 'POST', '/stok/sayim', govde);
  const say = async (kim: string, konumId: number, ...l: Satir[]): Promise<SayimYaniti> => yolla(kim, govdeKur(await gozOku(konumId), l));
  const goz = async (ad: string): Promise<number> => ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, $1, 'oda' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [ad]);
  const satirlar = async (malzemeId: number, konumId?: number): Promise<string[]> => (await o().vt.sorgu<{ s: number | null; q: string; m: string }>(
    `SELECT statu_id AS s, kalite_durumu AS q, trim_scale(sum(miktar))::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND ($2::int IS NULL OR konum_id = $2) AND miktar <> 0
      GROUP BY 1, 2 ORDER BY statu_id NULLS FIRST, 2 DESC`, [malzemeId, konumId ?? null])).map((x) => `${x.s === null ? '' : 'st '}${x.q} ${x.m}`);
  const farklar = async (kim = 'mudur'): Promise<SayimFarklariCevabi> => {
    const c = await istek<SayimFarklariCevabi>(kim, 'GET', '/stok/sayim-farklari');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return sayimFarklariCevabi.parse(c.govde);
  };
  const bekleyenler = async (malzemeId: number) => (await farklar()).farklar.filter((f) => f.malzemeId === malzemeId && f.durum === 'bekliyor');
  const bekleyen = async (malzemeId: number) => (await bekleyenler(malzemeId))[0]!;

  before(async () => {
    ortam = await testVeritabaniKur('stok_sayim_durumu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await girisYap('yonetici');
    for (const [ad, rol] of [['depo', 'depo'], ['mudur', 'mudur'], ['mudur2', 'mudur'], ['operator', 'operator']] as const) await kisiEkle(ad, rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  let statuSira = 0;
  const statuAc = (): Promise<number> => { statuSira += 1; return ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-1', 'OP 20', $1, '#2F6FDE', 'YM') RETURNING id", [`ss-${statuSira}`]); };
  // Serbest satırın `adet` kadarını aynı gözde başka duruma geçirir (hareketi yazan akışlar ayrıca denenir).
  const durumaGecir = async (malzemeId: number, adet: string, statuId: number | null, kalite = 'serbest'): Promise<void> => {
    await o().sahip.sorgu(
      `INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris)
       SELECT malzeme_id, konum_id, parti_id, $3, $4, $2, ilk_giris FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL AND kalite_durumu = 'serbest'`, [malzemeId, adet, statuId, kalite]);
    await o().sahip.sorgu("DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL AND kalite_durumu = 'serbest' AND miktar = $2", [malzemeId, adet]);
    await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = miktar - $2 WHERE malzeme_id = $1 AND statu_id IS NULL AND kalite_durumu = 'serbest'", [malzemeId, adet]);
  };
  const onayla = (id: number, surum = 1) => istek<{ mesaj?: string }>('mudur', 'POST', `/stok/sayim-farklari/${id}/onayla`, { surum });

  const dortGoz = async (acik: boolean): Promise<void> => {
    await o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.sayim-dort-goz', $1::jsonb, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`,
      [JSON.stringify(acik), kisiler.get('yonetici')]);
  };
  const sayildiMi = async (konumId: number): Promise<boolean> => (await o().vt.tek<{ v: boolean }>('SELECT son_sayim IS NOT NULL AS v FROM stok_konum WHERE id = $1', [konumId]))!.v;
  const kaliteYap = (k: number, z: number, p: number, kaynak: KaliteDurumu, hedef: KaliteDurumu, adet: bigint, statuId: number | null = null) => o().vt.tx((db) => kaliteDegistir(db, kisiler.get('depo')!, {
    malzemeId: k, konumId: z, partiId: p, statuId, kaynak, hedef, miktar: adet * 1000n, uretimEmriId: null, aciklama: 'ORN deneme' }));
  const tasi = (k: number, p: number, st: number, kaynakKonumId: number, hedefKonumId: number, adet: bigint) => o().vt.tx((db) => statuTasi(db, kisiler.get('depo')!, {
    kaynakKonumId, hedefKonumId, miktar: adet * 1000n, aciklama: 'ORN deneme', malzemeId: k, partiId: p, kaynakStatuId: st, hedefStatuId: st }));
  const gonder = (k: number, p: number, statuId: number | null, kaynak: number, hedef: number, miktar: string) => o().vt.tx(async (db) => teslimGonder(db, (await kullaniciYukle(db, kisiler.get('depo')!))!, {
    malzemeId: k, partiId: p, statuId, kaynak: { konumId: kaynak }, hedef: { konumId: hedef }, emirsiz: true, kaynakKimligi: randomUUID(), miktar }));
  // Kendi gözünde `adet` parça; hepsi serbest girer, istenirse bir kısmı başka duruma geçer.
  let gozSira = 0;
  async function stoklu(adet: string, ...durumlar: [adet: string, statuId: number | null, kalite?: KaliteDurumu][]): Promise<{ k: number; p: number; z: number }> {
    gozSira += 1;
    const k = await kart(), p = await malKabul(k, adet), z = await goz(`ORN-SY-${gozSira}`);
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1', [k, z]);
    for (const [a, st, q] of durumlar) await durumaGecir(k, a, st, q);
    return { k, p, z };
  }

  test('K1, K2, K24: işlem görmüş parçanın eksiği eşik açıkken de onaya gider, onayda aynı statüden düşer; geri alınınca aynı statüye döner', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('10', ['10', st]);
    await esikYaz('100');
    const c = await say('depo', z, [k, p, '9', st]);
    await esikYaz('0');
    assert.deepEqual([c.durum, c.govde.onayaGiden, c.govde.hareketIdler], [200, 1, []], JSON.stringify(c.govde));
    assert.equal(await sayildiMi(z), true);
    const f = await bekleyen(k);
    assert.deepEqual([f.statuId, f.kaliteDurumu, f.sistemMiktar, f.guncelMiktar, f.fark, f.yalnizRet], [st, 'serbest', '10.000', '10.000', '-1', false]);
    const ikinci = await say('depo', z, [k, p, '8', st]);
    assert.deepEqual([ikinci.durum, /"OP 20" parçanın onay bekleyen sayım farkı var/.test(ikinci.govde.mesaj ?? ''), (ikinci.govde as { ayrinti?: { neden?: string } }).ayrinti?.neden], [409, true, undefined]);
    assert.equal((await onayla(f.id)).durum, 200);
    assert.deepEqual(await satirlar(k), ['st serbest 9']);
    const h = (await farklar()).farklar.find((x) => x.id === f.id)!.hareketId!;
    const son = await istek<SonDuzeltmelerCevabi>('mudur', 'GET', `/stok/sayim-duzeltmeleri?malzemeId=${k}`);
    assert.deepEqual(son.govde.satirlar.map((x) => [x.hareketId, x.statuId, x.kaliteDurumu, x.fark]), [[h, st, 'serbest', '-1']]);
    assert.equal((await istek('mudur', 'POST', '/stok/hareketler/geri-al', { hareketIdler: [h] })).durum, 200);
    assert.deepEqual(await satirlar(k), ['st serbest 10']);
  });

  test('K3: karar bekleyen, şartlı ve red parçanın eksiği ve fazlası kendi kalitesinde yazılır', async () => {
    for (const q of ['karar_bekliyor', 'sartli', 'red'] as const) {
      const { k, p, z } = await stoklu('6', ['6', null, q]);
      for (const [sayilan, sonuc] of [['5', '5'], ['7', '7']] as const) {
        assert.equal((await say('depo', z, [k, p, sayilan, null, q])).govde.onayaGiden, 1, q);
        assert.equal((await onayla((await bekleyen(k)).id)).durum, 200, q);
        assert.deepEqual(await satirlar(k), [`${q} ${sonuc}`]);
      }
    }
  });

  test('K5, K6, E14: gözden gönderilmiş parça sayılmaz; eksik ve fazla ona göre çıkar, parça teslim alındıktan sonraki onay da doğru yazar', async () => {
    const st = await statuAc(), hedef = await goz('ORN-SY-HEDEF');
    for (const s of [st, null]) {
      const { k, p, z } = await stoklu('10', ...(s === null ? [] : [['10', s] as [string, number]]));
      const t = await gonder(k, p, s, z, hedef, '4');
      const g = await gozOku(z);
      assert.equal(g.bakiyeler[0]!.yolda, '4.000');
      const tam = await say('depo', z, [k, p, '6', s]);
      assert.deepEqual([tam.durum, tam.govde.onayaGiden], [200, 0], JSON.stringify(tam.govde));
      assert.equal(await sayildiMi(z), true);
      assert.equal((await say('depo', z, [k, p, '10', s])).govde.onayaGiden, 1);
      const fazla = await bekleyen(k);
      assert.deepEqual([fazla.sistemMiktar, fazla.guncelMiktar, fazla.fark], ['6.000', '6.000', '4']);
      assert.ok(fazla.notlar.includes('Gözden 4 parça gönderildi, alınmadı.'), fazla.notlar.join('|'));
      assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${fazla.id}/reddet`, { surum: 1, neden: 'ORN yoldaki' })).durum, 200);
      // Yoldakini okumamış (eski) ekranın sayımı yazılmaz.
      const eski = await yolla('depo', { konumId: z, satirlar: [{ malzemeId: k, partiId: p, statuId: s, beklenenMiktar: '10', sayilanMiktar: '10' }] });
      assert.equal(eski.durum, 409);
      assert.equal((await say('depo', z, [k, p, '5', s])).govde.onayaGiden, 1);
      const eksik = await bekleyen(k);
      const al = await istek('yonetici', 'POST', `/stok/teslimler/${t.teslim.id}/teslim-al`, { surum: t.teslim.surum, alinan: '4' });
      assert.equal(al.durum, 200, JSON.stringify(al.govde));
      assert.equal((await onayla(eksik.id)).durum, 200);
      assert.deepEqual(await satirlar(k, z), [`${s === null ? '' : 'st '}serbest 5`]);
    }
    const { k, p, z } = await stoklu('4', ['4', st]);
    await gonder(k, p, st, z, hedef, '4');
    const c = await say('depo', z, [k, p, '0', st]);
    assert.deepEqual([c.durum, c.govde.onayaGiden, await sayildiMi(z)], [200, 0, true]);
  });

  test('sayarken parça gönderilir ya da gönderimi iptal edilirse sayım yazılmaz, göz yeniden açılır', async () => {
    const { k, p, z } = await stoklu('10'), hedef = await goz('ORN-SY-HEDEF-2');
    const once = await gozOku(z);
    const t = await gonder(k, p, null, z, hedef, '4');
    await esikYaz('100');
    const degisti = await yolla('depo', govdeKur(once, [[k, p, '10']]));
    assert.deepEqual([degisti.durum, (degisti.govde as { ayrinti?: { neden?: string } }).ayrinti?.neden], [409, GOZ_DEGISTI_NEDENI]);
    const sonra = await gozOku(z);
    assert.equal((await istek('depo', 'POST', `/stok/teslimler/${t.teslim.id}/iptal-et`, { surum: t.teslim.surum })).durum, 200);
    assert.equal((await yolla('depo', govdeKur(sonra, [[k, p, '6']]))).durum, 409);
    await esikYaz('0');
    assert.deepEqual(await satirlar(k), ['serbest 10']);
  });

  test('K7, K8, K23, K34: aynı lotun bütün durumları aynı kayıtta sayılır; eksik satır adıyla söylenir, miktar söylenmez, hiçbir şey yazılmaz', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('10', ['5', st]);
    for (const l of [[[k, p, '10']], [[k, p, '5', st]]] as Satir[][]) {
      const c = await say('depo', z, ...l);
      assert.equal(c.durum, 409);
      assert.match(c.govde.mesaj ?? '', l[0]![3] === undefined ? /"OP 20" parçası da var; ikisini aynı kayıtta sayın/ : /"Serbest" parçası da var/);
      assert.doesNotMatch(JSON.stringify(c.govde), /10|\b5\b(?!,"partiId)/);
    }
    assert.equal(await bekleyen(k), undefined);
    const c = await say('depo', z, [k, p, '5'], [k, p, '5', st]);
    assert.deepEqual([c.durum, c.govde.onayaGiden, await sayildiMi(z)], [200, 0, true]);
    // Başka lotun işlem görmüş parçası serbest sayımı durdurmaz, ama göz tam sayılmış olmaz.
    const { k: k2, z: z2 } = await stoklu('3', ['3', st]);
    const p2 = await ekle("INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, 'ORN-LOT-B', $2) RETURNING id", [k2, kisiler.get('depo')]);
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) SELECT malzeme_id, konum_id, $2, 4, ilk_giris FROM stok_bakiye WHERE malzeme_id = $1', [k2, p2]);
    assert.equal((await say('depo', z2, [k2, p2, '4'])).durum, 200);
    assert.equal(await sayildiMi(z2), false);
  });

  test('K9, E6: durumlar arasında kayan ve toplamı tutan sayım yazılır, farkları yalnız reddedilir; sayana söylenmez, öteki lot etkilenmez', async () => {
    const st = await statuAc();
    const { k, p, z } = await stoklu('10', ['3', null, 'karar_bekliyor'], ['2', st]);
    const k2 = await kart(), p2 = await malKabul(k2, '8');
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1', [k2, z]);
    await esikYaz('100');
    const c = await say('depo', z, [k, p, '6'], [k, p, '3', null, 'karar_bekliyor'], [k, p, '1', st], [k2, p2, '7']);
    await esikYaz('0');
    assert.deepEqual([c.durum, c.govde.onayaGiden, c.govde.farkSayisi], [200, 2, 1], JSON.stringify(c.govde));
    assert.doesNotMatch(JSON.stringify(c.govde), /toplam/i);
    assert.deepEqual(await satirlar(k2), ['serbest 7']);
    const l = await bekleyenler(k);
    assert.deepEqual(l.map((f) => [f.statuId, f.fark, f.yalnizRet]), [[null, '1', true], [st, '-1', true]]);
    for (const f of l) {
      assert.match(f.notlar[0] ?? '', /Toplam aynı, parça başka durumda/);
      const r = await onayla(f.id);
      assert.deepEqual([r.durum, /kalite kararı ya da statü değişikliği gerekir/.test(r.govde.mesaj ?? '')], [409, true]);
      assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${f.id}/reddet`, { surum: 1, neden: 'ORN yeniden say' })).durum, 200);
    }
    assert.deepEqual(await satirlar(k), ['serbest 5', 'karar_bekliyor 3', 'st serbest 2']);
    assert.equal((await say('depo', z, [k, p, '5'], [k, p, '3', null, 'karar_bekliyor'], [k, p, '2', st])).govde.onayaGiden, 0);
  });

  test('K10: durumlar arasında ters yönlü ve toplamı tutmayan farklar eşik açıkken de onaya gider, onaylayan ötekini görür', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('10', ['5', st]);
    await esikYaz('100');
    const c = await say('depo', z, [k, p, '7'], [k, p, '4', st]);
    await esikYaz('0');
    assert.equal(c.govde.onayaGiden, 2);
    const [serbest, islenmis] = await bekleyenler(k);
    assert.equal(serbest!.yalnizRet, false);
    assert.match(serbest!.notlar.join('|'), /ters fark: ORN-SY-\d+, OP 20, 1 eksik \(onay bekliyor\)/);
    assert.match(islenmis!.notlar.join('|'), /ters fark: ORN-SY-\d+, Serbest, 2 fazla/);
    for (const f of [serbest!, islenmis!]) assert.equal((await onayla(f.id)).durum, 200);
    assert.deepEqual(await satirlar(k), ['serbest 7', 'st serbest 4']);
  });

  test('K38, K39: onaylayan lotun başka gözdeki ve önceki sayımındaki ters farkını, serbest fazlada başka yerdeki red parçasını görür', async () => {
    const { k, p, z } = await stoklu('10', ['5', null, 'red']);
    assert.equal((await say('depo', z, [k, p, '4', null, 'red'], [k, p, '5'])).govde.onayaGiden, 1);
    assert.equal((await onayla((await bekleyen(k)).id)).durum, 200);
    const b = await goz('ORN-SY-KOMSU');
    await o().sahip.sorgu("UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1 AND kalite_durumu = 'serbest'", [k, b]);
    assert.equal((await say('depo', b, [k, p, '6'])).govde.onayaGiden, 1);
    const metin = (await bekleyen(k)).notlar.join('|');
    assert.match(metin, /ters fark: ORN-SY-\d+, Red, 1 eksik \(\d\d\.\d\d\.\d{4}\)/);
    assert.match(metin, /gözünde 4 "Red" parçası var; sayılan parça o olabilir/);
  });

  test('K11, K14, E5: işe ayrılmış parça eksik çıkınca onaylayan ayıran emirleri ve yetmediğini görür; onay stoğu bir kez düşürür, ayırma değişmez', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('10', ['10', st]);
    const im = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('ORN-SY', 'Deneme Merkezi') RETURNING id");
    const ist = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ORN-SYI', 'Deneme İstasyonu', $1) RETURNING id", [im]);
    const emirler: number[] = [];
    for (const adet of ['6', '4']) {
      const e = await ekle("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-SY', 'Deneme', 10, $1, $2) RETURNING id", [ist, kisiler.get('yonetici')]);
      await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, $4)', [k, st, e, adet]);
      emirler.push(e);
    }
    assert.equal((await say('depo', z, [k, p, '9', st])).govde.onayaGiden, 1);
    const f = await bekleyen(k);
    assert.deepEqual(f.ayiranlar.map((a) => a.miktar), ['6.000', '4.000']);
    assert.equal(new Set(f.ayiranlar.map((a) => a.emirNo)).size, emirler.length);
    assert.match(f.notlar.join('|'), /emirlere ayrılana yetmez.*reddedip üretimde hurda yazın/);
    assert.equal((await onayla(f.id)).durum, 200);
    assert.deepEqual(await satirlar(k), ['st serbest 9']);
    assert.equal((await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_rezerve WHERE malzeme_id = $1', [k]))!.m, '10.000');
    // E4: parça bulununca yeniden sayılır; fazlada ayıran emir gösterilmez.
    assert.equal((await say('depo', z, [k, p, '10', st])).govde.onayaGiden, 1);
    const bulunan = await bekleyen(k);
    assert.deepEqual(bulunan.ayiranlar, []);
    assert.equal((await onayla(bulunan.id)).durum, 200);
    assert.deepEqual(await satirlar(k), ['st serbest 10']);
  });

  test('K15: göz açıkken kalite kararı verilirse ya da işlem görmüş parça çıkarsa sayım yazılmaz; boş bırakılan satır ve onay eşiği de bunu açmaz', async () => {
    await esikYaz('100');
    const { k, p, z } = await stoklu('10', ['10', null, 'karar_bekliyor']);
    const once = await gozOku(z);
    await kaliteYap(k, z, p, 'karar_bekliyor', 'serbest', 6n);
    assert.equal((await yolla('depo', govdeKur(once, [[k, p, '10', null, 'karar_bekliyor']]))).durum, 409);
    assert.deepEqual(await satirlar(k), ['serbest 6', 'karar_bekliyor 4']);
    // Karar bekleyen satır kaydederken boşalmış: kişi yalnız serbesti (4) yazmış, sistem 10 olmuş.
    const { k: k2, p: p2, z: z2 } = await stoklu('10', ['6', null, 'karar_bekliyor']);
    const once2 = await gozOku(z2);
    await kaliteYap(k2, z2, p2, 'karar_bekliyor', 'serbest', 6n);
    const kor = govdeKur(once2, [[k2, p2, '4']]);
    for (const govde of [kor, { ...kor, satirlar: kor.satirlar.map(({ beklenenMiktar: _, ...x }) => x) }]) assert.equal((await yolla('depo', govde)).durum, 409);
    // İşlem görmüş parça kaydetmeden çıkmış: kişi onu da serbeste katmış; gözü yeniden açıp sayan beklemez.
    const st = await statuAc(), { k: k3, p: p3, z: z3 } = await stoklu('15', ['5', st]), hedef = await goz('ORN-SY-K15');
    const once3 = await gozOku(z3);
    await tasi(k3, p3, st, z3, hedef, 5n);
    const kor3 = { ...govdeKur(once3, [[k3, p3, '15']]), okunanHareketId: once3.sonHareketId };
    assert.equal((await yolla('depo', kor3)).durum, 409);
    assert.equal((await say('depo', z3, [k3, p3, '11'])).govde.farkSayisi, 1);
    await esikYaz('0');
    assert.deepEqual([await satirlar(k2), await satirlar(k3, z3)], [['serbest 10'], ['serbest 11']]);
  });

  test('K16, K17: fark beklerken satırın kalite kararı değişirse onay 409; toplu onayda ötekiler yazılır', async () => {
    const a = await stoklu('10', ['10', null, 'karar_bekliyor']), b = await stoklu('10'), c = await stoklu('5');
    await say('depo', a.z, [a.k, a.p, '9', null, 'karar_bekliyor']);
    await say('depo', b.z, [b.k, b.p, '8']);
    await say('depo', c.z, [c.k, c.p, '4']);
    await kaliteYap(a.k, a.z, a.p, 'karar_bekliyor', 'serbest', 10n);
    await kaliteYap(b.k, b.z, b.p, 'serbest', 'red', 3n);
    const l = await Promise.all([a, b, c].map((x) => bekleyen(x.k)));
    assert.match((await onayla(l[0]!.id)).govde.mesaj ?? '', /kalite kararı değişti/);
    const t = await istek<{ sonuclar: { tamam: boolean }[] }>('mudur', 'POST', '/stok/sayim-farklari/toplu-onayla', { farklar: l.map((f) => ({ id: f.id, surum: 1 })) });
    assert.deepEqual(t.govde.sonuclar.map((x) => x.tamam), [false, false, true]);
    assert.deepEqual([await satirlar(a.k), await satirlar(b.k), await satirlar(c.k)], [['serbest 10'], ['serbest 7', 'red 3'], ['serbest 4']]);
  });

  test('E8: sayımdan önce başlayıp sonra biten kalite kararı da bulunur (saat değil hareket kimliği); sayımdan önce biten karar onayı durdurmaz', async () => {
    const { k, p, z } = await stoklu('10', ['10', null, 'karar_bekliyor']);
    await say('depo', z, [k, p, '9', null, 'karar_bekliyor']);
    await kaliteYap(k, z, p, 'karar_bekliyor', 'serbest', 2n);
    // Hareketin zamanı işlemin başıdır: karar saatçe sayımdan önce görünür.
    await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE stok_hareketi SET zaman = zaman - interval '1 hour' WHERE malzeme_id = $1", [k]);
    await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
    assert.equal((await onayla((await bekleyen(k)).id)).durum, 409);
    const y = await stoklu('10', ['10', null, 'karar_bekliyor']);
    await kaliteYap(y.k, y.z, y.p, 'karar_bekliyor', 'serbest', 2n);
    await say('depo', y.z, [y.k, y.p, '2'], [y.k, y.p, '7', null, 'karar_bekliyor']);
    assert.equal((await onayla((await bekleyen(y.k)).id)).durum, 200);
    assert.deepEqual(await satirlar(y.k), ['serbest 2', 'karar_bekliyor 7']);
  });

  test('K18, K19, E7: fark beklerken parça gözden çıkarsa eksik satırı eksiye indirmez; yetiyorsa yalnız fark yazılır', async () => {
    const st = await statuAc(), hedef = await goz('ORN-SY-K18');
    for (const [cikan, durum, kalan] of [[10n, 409, []], [7n, 200, ['st serbest 2']]] as const) {
      const { k, p, z } = await stoklu('10', ['10', st]);
      await say('depo', z, [k, p, '9', st]);
      await tasi(k, p, st, z, hedef, cikan);
      const c = await onayla((await bekleyen(k)).id);
      assert.equal(c.durum, durum, JSON.stringify(c.govde));
      assert.deepEqual(await satirlar(k, z), kalan);
    }
    const { k, p, z } = await stoklu('10', ['10', st]);
    await say('depo', z, [k, p, '9', st]);
    await gonder(k, p, st, z, hedef, '10');
    assert.equal((await onayla((await bekleyen(k)).id)).durum, 409);
    assert.deepEqual(await satirlar(k), ['st serbest 10']);
  });

  test('K20, E12: bekleyen fark satır başına tektir; işlem görmüş satırın farkı serbest satırı ve kartı sıfırlamayı durdurmaz', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('10', ['5', st]);
    assert.equal((await say('depo', z, [k, p, '5'], [k, p, '4', st])).govde.onayaGiden, 1);
    assert.equal((await say('depo', z, [k, p, '4'], [k, p, '5', st])).govde.onayaGiden, 1);
    assert.equal((await say('depo', z, [k, p, '5'], [k, p, '3', st])).durum, 409);
    assert.deepEqual((await bekleyenler(k)).map((f) => [f.statuId, f.fark]), [[st, '-1'], [null, '-1']]);
    const serbest = (await bekleyenler(k)).find((f) => f.statuId === null)!;
    assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${serbest.id}/reddet`, { surum: 1, neden: 'ORN' })).durum, 200);
    const s = await istek<{ mesaj?: string }>('depo', 'POST', '/stok/sifirla', { malzemeId: k, neden: 'kayip', aciklama: 'ORN deneme', satirlar: [{ konumId: z, partiId: p, beklenenMiktar: '5' }] });
    assert.equal(s.durum, 200, JSON.stringify(s.govde));
    assert.deepEqual((await bekleyenler(k)).map((f) => [f.kaynak, f.statuId, f.fark]), [['sayim', st, '-1'], ['sifirlama', null, '-5']]);
  });

  test('K21, E1, E2: teslimi bekleyen eksi işlem görmüş satır sayılmaz ve istenmez; öteki satırlar tek başına sayılır, göz sayılmış olur', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('5', ['-3', st]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 5 WHERE malzeme_id = $1 AND statu_id IS NULL', [k]);
    const onceki = await goz('ORN-SY-ONCEKI');
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 'serbest', 3, now())", [k, onceki, p, st]);
    await gonder(k, p, st, onceki, z, '3');
    const c = await say('depo', z, [k, p, '5'], [k, p, '0', st]);
    assert.deepEqual([c.durum, /teslim alınmamış parça var/.test(c.govde.mesaj ?? '')], [409, true]);
    assert.equal((await say('depo', z, [k, p, '5'])).govde.onayaGiden, 0);
    assert.equal(await sayildiMi(z), true);
    assert.equal((await say('depo', z, [k, p, '6'])).govde.onayaGiden, 1);
    assert.equal((await onayla((await bekleyen(k)).id)).durum, 200);
    assert.deepEqual(await satirlar(k, z), ['serbest 6', 'st serbest -3']);
  });

  test('5013 K5, K12: işi olmayan (elle hareketle) eksi satır teslim beklemiyorsa sayılır ve lotun öteki satırlarıyla birlikte istenir', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('5', ['-3', st]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 5 WHERE malzeme_id = $1 AND statu_id IS NULL', [k]);
    assert.equal((await gozOku(z)).bakiyeler.find((b) => b.statuId === st)!.sayilmazNedeni, null);
    const c = await say('depo', z, [k, p, '5']);
    assert.deepEqual([c.durum, /"OP 20" parçası da var; ikisini aynı kayıtta sayın/.test(c.govde.mesaj ?? '')], [409, true], JSON.stringify(c.govde));
    assert.equal((await say('depo', z, [k, p, '5'], [k, p, '0', st])).govde.onayaGiden, 1);
    assert.equal(await sayildiMi(z), true);
    assert.equal((await onayla((await bekleyen(k)).id)).durum, 200);
    assert.deepEqual(await satirlar(k), ['serbest 5']);
  });

  test('5013 K13: dört göz açıkken eksi satırın sayımını da sayan kendisi onaylayamaz', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('5', ['-3', st]);
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL', [k]);
    await dortGoz(true);
    try {
      assert.equal((await say('mudur', z, [k, p, '0', st])).govde.onayaGiden, 1);
      const f = await bekleyen(k);
      assert.equal((await onayla(f.id)).durum, 403);
      assert.equal((await istek('mudur2', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum })).durum, 200);
    } finally { await dortGoz(false); }
    assert.deepEqual(await satirlar(k), []);
  });

  test('eksiye düşmüş serbest satır işlem görmüş parçayla birlikte sayılıp 0 ile kapatılır', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('7', ['7', st]);
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) SELECT malzeme_id, konum_id, parti_id, -2, ilk_giris FROM stok_bakiye WHERE malzeme_id = $1', [k]);
    assert.equal((await say('depo', z, [k, p, '0'], [k, p, '7', st])).govde.onayaGiden, 1);
    assert.equal((await onayla((await bekleyen(k)).id)).durum, 200);
    assert.deepEqual(await satirlar(k), ['st serbest 7']);
  });

  test('gönderilmiş ama gözde duran işlem görmüş parça serbeste katılırsa fazla, eşik açıkken de onaya gider; yolda parça yoksa ya da eksikse gitmez', async () => {
    const st = await statuAc(), hedef = await goz('ORN-SY-KATILAN');
    await esikYaz('100');
    for (const adet of ['5', '3']) {
      const { k, p, z } = await stoklu('10', ['5', st]);
      await gonder(k, p, st, z, hedef, adet);
      const kalan = String(5 - Number(adet));
      const c = await say('depo', z, [k, p, String(5 + Number(adet))], ...(kalan === '0' ? [] : [[k, p, kalan, st] as Satir]));
      assert.deepEqual([c.durum, c.govde.onayaGiden, c.govde.hareketIdler], [200, 1, []], JSON.stringify(c.govde));
      const f = await bekleyen(k);
      assert.deepEqual([f.statuId, f.fark, f.notlar.includes(`Gözden ${adet} parça gönderildi, alınmadı.`)], [null, adet, true], f.notlar.join('|'));
    }
    const eksik = await stoklu('10', ['5', st]);
    await gonder(eksik.k, eksik.p, st, eksik.z, hedef, '5');
    const e = await say('depo', eksik.z, [eksik.k, eksik.p, '4']);
    const yolsuz = await stoklu('10', ['5', st]);
    const y = await say('depo', yolsuz.z, [yolsuz.k, yolsuz.p, '6'], [yolsuz.k, yolsuz.p, '5', st]);
    await esikYaz('0');
    assert.deepEqual([e, y].map((x) => [x.durum, x.govde.onayaGiden, x.govde.hareketIdler.length]), [[200, 0, 1], [200, 0, 1]]);
  });

  test('K22: fason ve yoldaki işlem görmüş parça sayılmaz, serbesti bugünkü gibi sayılır', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('6', ['2', st]);
    await o().sahip.sorgu("UPDATE stok_konum SET tur = 'fason' WHERE id = $1", [z]);
    const c = await say('depo', z, [k, p, '4'], [k, p, '2', st]);
    assert.deepEqual([c.durum, /gidiş ve dönüş fişleri/.test(c.govde.mesaj ?? '')], [422, true], JSON.stringify(c.govde));
    const katilmis = await say('depo', z, [k, p, '6']);
    assert.deepEqual([katilmis.durum, /onu katmadan sayın/.test(katilmis.govde.mesaj ?? '')], [409, true], 'işlem görmüş parça serbeste katılmış olabilir');
    assert.deepEqual([await sayildiMi(z), (await bekleyenler(k)).length], [false, 0]);
    assert.equal((await say('depo', z, [k, p, '4'])).durum, 200, 'serbest satır tek başına sayılır');
    assert.equal(await sayildiMi(z), true, 'sayılmayan parça gözü sayım vadesinde tutmaz');
    assert.equal((await say('depo', z, [k, p, '3'])).govde.onayaGiden, 1);
  });

  test('K28: dört göz açıkken onay yetkilinin işlem görmüş parça sayımını kendisi onaylayamaz', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('10', ['10', st]);
    await dortGoz(true);
    assert.equal((await say('mudur', z, [k, p, '9', st])).govde.onayaGiden, 1);
    const f = await bekleyen(k);
    const kendi = (await onayla(f.id)).durum;
    const oteki = await istek('mudur2', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: 1 });
    await dortGoz(false);
    assert.deepEqual([kendi, oteki.durum], [403, 200]);
  });

  test('K29, K31, E13: çift satır, gözde olmayan durum ve başka kartın statüsü reddedilir; durumu bilmeyen eski gövde yalnız serbest gözde yazılır', async () => {
    const st = await statuAc(), baska = await statuAc(), { k, p, z } = await stoklu('10', ['5', st]), y = await stoklu('4');
    assert.equal((await say('depo', z, [k, p, '5', st], [k, p, '4', st], [k, p, '5'])).durum, 400);
    for (const s of [baska, 2_000_000]) assert.equal((await say('depo', z, [k, p, '5'], [k, p, '5', st], [k, p, '1', s])).durum, 409);
    assert.equal((await yolla('depo', { konumId: z, satirlar: [{ malzemeId: k, partiId: p, sayilanMiktar: '10' }] })).durum, 409);
    // Durumları yazan ama okuduğu miktarı göndermeyen gövde de yazılmaz.
    assert.equal((await yolla('depo', { konumId: z, satirlar: [{ malzemeId: k, partiId: p, sayilanMiktar: '5' }, { malzemeId: k, partiId: p, statuId: st, sayilanMiktar: '5' }] })).durum, 409);
    assert.equal(await bekleyen(k), undefined);
    assert.equal((await yolla('depo', { konumId: y.z, satirlar: [{ malzemeId: y.k, partiId: y.p, sayilanMiktar: '3' }] })).govde.onayaGiden, 1);
  });

  test('E9: gözde olmayan lotsuz parça eklenince malzemenin bütün satırları istenir; ters farkı onaylayan görür', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('5', ['5', st]);
    assert.equal((await say('depo', z, [k, null, '2'])).durum, 409);
    assert.equal((await say('depo', z, [k, null, '1'], [k, p, '4', st])).govde.onayaGiden, 2);
    assert.deepEqual((await bekleyenler(k)).map((f) => f.yalnizRet), [true, true]);
    assert.deepEqual(await satirlar(k), ['st serbest 5']);
  });

  test('K30: aynı satırı iki kişi birlikte sayarsa biri yazılır; sayım ile kalite kararı aynı anda gelirse ya karar önce biter (409) ya onay durur', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('10', ['10', st]);
    const g = await gozOku(z);
    const c = await Promise.all(['depo', 'mudur'].map((kim) => yolla(kim, govdeKur(g, [[k, p, '9', st]]))));
    assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409]);
    for (let i = 0; i < 6; i += 1) {
      const y = await stoklu('10', ['10', null, 'karar_bekliyor']);
      const govde = govdeKur(await gozOku(y.z), [[y.k, y.p, '9', null, 'karar_bekliyor']]);
      const [s] = await Promise.all([yolla('depo', govde), kaliteYap(y.k, y.z, y.p, 'karar_bekliyor', 'serbest', 10n)]);
      if (s.durum === 200) assert.equal((await onayla((await bekleyen(y.k)).id)).durum, 409);
      else assert.equal(s.durum, 409, JSON.stringify(s.govde));
      assert.deepEqual(await satirlar(y.k), ['serbest 10']);
    }
  });

  test('K25, K26, K40, K41: sayım red kararı vermez; fazla, eksik ve geri alınmış sayım redin sahibini değiştirmez, sayımda bulunan miktar ayrıca okunur', async (t) => {
    const { k, p, z } = await stoklu('5');
    const giris = await kaliteYap(k, z, p, 'serbest', 'red', 5n);
    karantinaSahibiCozucusuKaydet(async (_db, idler) => new Map(idler.filter((id) => id === giris).map((id) => [id, { kimlik: 'ORN-U', birakmaz: false }])));
    t.after(() => { karantinaSahibiCozucusuKaydet(null); });
    const oku = async () => (await o().vt.tx((db) => lotlarinRedPaylari(db, [p]))).get(p)!.paylar.map((x) => [x.tur, x.sahip, x.miktar]);
    const saydir = async (sayilan: string): Promise<number> => {
      assert.equal((await say('depo', z, [k, p, sayilan, null, 'red'])).govde.onayaGiden, 1);
      const f = await bekleyen(k);
      assert.equal((await onayla(f.id)).durum, 200);
      return (await farklar()).farklar.find((x) => x.id === f.id)!.hareketId!;
    };
    const geriAl = async (h: number) => assert.equal((await istek('mudur', 'POST', '/stok/hareketler/geri-al', { hareketIdler: [h] })).durum, 200);
    assert.deepEqual(await oku(), [['uygunsuzluk', 'ORN-U', 5000n]]);
    await saydir('4');
    assert.deepEqual(await oku(), [['uygunsuzluk', 'ORN-U', 4000n]]);
    const fazla = await saydir('7');
    assert.deepEqual(await oku(), [['uygunsuzluk', 'ORN-U', 4000n], ['sayim', null, 3000n]]);
    await geriAl(fazla);
    const bitti = await saydir('0');
    assert.deepEqual(await oku(), []);
    await geriAl(bitti);
    assert.deepEqual(await oku(), [['uygunsuzluk', 'ORN-U', 4000n]], 'geri alınan sayım redi başlatmaz');
    await saydir('0');
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'red', 1, now()) ON CONFLICT DO NOTHING", [k, z, p]);
    await saydir('3');
    assert.deepEqual(await oku(), [['sayim', null, 2000n], ['baska', null, 1000n]], 'kararı olmayan red hiçbir uygunsuzluğun değildir');
  });

  test('sayarken göze girip çıkan işlem görmüş parça da bulunur; gerçek serbest adet yazılır', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('10', ['5', st]), b = await goz('ORN-SY-GIREN');
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1 AND statu_id IS NULL', [k, b]);
    const once = await gozOku(b);
    await tasi(k, p, st, z, b, 5n);
    assert.equal((await yolla('depo', govdeKur(once, [[k, p, '10']]))).durum, 409, 'parça hâlâ gözde');
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1 AND statu_id IS NOT NULL', [k, z]);
    assert.equal((await yolla('depo', govdeKur(once, [[k, p, '10']]))).durum, 409, 'parça girdi, satırı artık başka gözde');
    assert.equal((await yolla('depo', govdeKur(once, [[k, p, '5']]))).durum, 200);
  });

  test('fark beklerken satıra kalite kararıyla parça girerse onay 409', async () => {
    const { k, p, z } = await stoklu('10', ['4', null, 'karar_bekliyor']);
    assert.equal((await say('depo', z, [k, p, '7'], [k, p, '4', null, 'karar_bekliyor'])).govde.onayaGiden, 1);
    await kaliteYap(k, z, p, 'karar_bekliyor', 'serbest', 4n);
    assert.equal((await onayla((await bekleyen(k)).id)).durum, 409);
    assert.deepEqual(await satirlar(k), ['serbest 10']);
  });

  test('eksiye düşmüş serbest satır, işlem görmüş parça az önce çıkmış olsa da 0 ile kapatılır', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('5', ['5', st]), b = await goz('ORN-SY-KAPATAN');
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) SELECT malzeme_id, konum_id, parti_id, -2, ilk_giris FROM stok_bakiye WHERE malzeme_id = $1', [k]);
    await tasi(k, p, st, z, b, 5n);
    assert.equal((await yolla('depo', { konumId: z, satirlar: [{ malzemeId: k, partiId: p, sayilanMiktar: '1' }] })).durum, 409);
    assert.equal((await yolla('depo', { konumId: z, satirlar: [{ malzemeId: k, partiId: p, sayilanMiktar: '0' }] })).durum, 200);
  });

  test('göç: eski fark satırı serbesttir; onaylanmış fark "yalnız reddedilir" olamaz, sıfırlama başka durum taşımaz', async () => {
    const st = await statuAc(), { k, p, z } = await stoklu('5');
    const yaz = (ek: string, deger: string) => o().sahip.sorgu(
      `INSERT INTO stok_sayim_farki (konum_id, malzeme_id, parti_id, sistem_miktar, sayilan_miktar, sayan_kisi_id${ek}) VALUES ($1, $2, $3, 5, 4, $4${deger})`, [z, k, p, kisiler.get('depo')]);
    await yaz('', '');
    const f = await bekleyen(k);
    assert.deepEqual([f.statuId, f.kaliteDurumu, f.yalnizRet], [null, 'serbest', false]);
    await assert.rejects(yaz('', ''), /bekleyen_tek/);
    await assert.rejects(yaz(', kalite_durumu', ", 'olmayan'"), /kalite_degeri/);
    await assert.rejects(yaz(', statu_id', ', 2000000'), /statu_var/);
    await assert.rejects(o().sahip.sorgu("UPDATE stok_sayim_farki SET yalniz_ret = true, durum = 'onaylandi', karar_kisi_id = $2, karar_zamani = now() WHERE id = $1", [f.id, kisiler.get('mudur')]));
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO stok_sayim_farki (konum_id, malzeme_id, parti_id, sistem_miktar, sayilan_miktar, sayan_kisi_id, kaynak, neden, aciklama, statu_id) VALUES ($1, $2, $3, 5, 0, $4, 'sifirlama', 'kayip', 'ORN', $5)`,
      [z, k, p, kisiler.get('depo'), st]), /sifirlama_serbest/);
  });
});
