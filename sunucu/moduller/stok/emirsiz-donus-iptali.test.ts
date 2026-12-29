import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { EmirsizFasonCevabi, KaliteDurumu, MalKabulCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { lotlarinRedPaylari } from './disari.ts';
import { bakiyeDegistir, hareket, kaliteDegistir, karantinaSahibiCozucusuKaydet } from './servis.ts';
import { hareketYaz } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';
const ACILIS = 'ORN başlangıç';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string; kod?: string } }
interface Gonderim { malzemeId: number; partiId: number | null; konumId: number; kalemId: number; donusId: number; fasonKonumId: number }
type Ucu = 'kabul' | 'karantina' | 'raf' | 'firma';

// 5474: emirsiz fasondan kendi lotuna dönen parçanın kabulü kalkınca karar almış parça kararıyla firmaya döner. Depo ile firmanın toplamı hep aynıdır.
describe('emirsiz fason dönüşünün iptali ve düzeltmesi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0, depoId = 0, sayac = 0, cerez = '', kabulYeri = 0, karantina = 0, raf = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  async function istek<T = unknown>(yol: string, govde: object = {}): Promise<Cevap<T>> {
    const c = await app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: govde });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap<T>['govde'] };
  }
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const konum = async (tur: string): Promise<number> => { sayac += 1; return tek('INSERT INTO stok_konum (depo_id, kod, tur) VALUES ($1, $2, $3) RETURNING id', [depoId, `ORN-DI-${String(sayac)}`, tur]); };

  // Kart, lot ve firmaya emirsiz gönderilmiş parça. girissiz: lot bölünmeyle açılmış gibidir, kendi girişi yoktur.
  const giden = async (miktar = 6, ek: { lotsuz?: boolean; girissiz?: boolean } = {}): Promise<Gonderim> => {
    sayac += 1;
    const s = o().sahip, no = String(sayac);
    const malzemeId = (await s.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id) VALUES ($1, $5, 'ORN-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`orndi-${no}`, sayac, JSON.stringify({ id: `orndi-${no}`, com: { ad: `ORN parça ${no}`, birim: 'adet' } }), yoneticiId, ek.lotsuz === true ? 'demirbas' : 'ticari_mal']))!.no;
    const firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`ORN Fason ${no}`, yoneticiId]);
    await s.sorgu("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2)", [`ORN Nokta ${no}`, firmaId]);
    const partiId = ek.lotsuz === true ? null : await tek("INSERT INTO stok_parti (malzeme_id, tedarikci_parti_no, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id", [malzemeId, `ORN-P${no}`, yoneticiId, `ORN-L${no}`]);
    const konumId = await konum('depo_zemini');
    await o().vt.tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'sayim_fazla', malzemeId, partiId, partiSecimi: partiId === null ? null : 'kisi', hedefKonumId: konumId, miktar: String(miktar), kisiId: yoneticiId, aciklama: ACILIS }));
      await bakiyeDegistir(db, { malzemeId, partiId, konumId, fark: BigInt(miktar) * 1000n });
    });
    const c = tamam(await istek<EmirsizFasonCevabi>('/stok/emirsiz-fason', { malzemeId, partiId, konumId, firmaId, miktar: String(miktar), islem: 'ORN kaplama', tasima: 'firma' }));
    if (ek.girissiz === true) await s.tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
      await db.sorgu('UPDATE stok_hareketi SET parti_id = NULL, parti_secimi = NULL WHERE malzeme_id = $1 AND aciklama = $2', [malzemeId, ACILIS]);
      await db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
    });
    return { malzemeId, partiId, konumId, kalemId: c.kalemId, donusId: c.donusKalemId, fasonKonumId: await tek("SELECT id FROM stok_konum WHERE firma_id = $1 AND tur = 'fason'", [firmaId]) };
  };
  const satir = (g: Gonderim, m: number, ek: object = {}) => ({ malzemeId: g.malzemeId, miktar: String(m), fason: { malzemeId: g.malzemeId, konumId: g.fasonKonumId, partiId: g.partiId }, ...(g.partiId === null ? {} : { partiId: g.partiId }), ...ek });
  const kabul = async (g: Gonderim, m: number, ek: object = {}): Promise<number> => tamam(await istek<MalKabulCevabi>('/stok/mal-kabul', { tur: 'satin_alma', satirlar: [satir(g, m, ek)] })).belge.id;
  const duzelt = (belge: number, satirlar: object[] = [], ek: object = {}) => istek<MalKabulCevabi>(`/stok/mal-kabuller/${String(belge)}/duzelt`, { satirlar, ...ek });
  const yer = (g: Gonderim, u: Ucu): number => ({ kabul: kabulYeri, karantina, raf, firma: g.fasonKonumId })[u];
  const karar = (g: Gonderim, kaynak: KaliteDurumu, hedef: KaliteDurumu, m: number, u: Ucu = 'kabul') => o().vt.tx((db) => kaliteDegistir(db, yoneticiId, { malzemeId: g.malzemeId, konumId: yer(g, u), partiId: g.partiId, statuId: null, kaynak, hedef, miktar: BigInt(m) * 1000n, uretimEmriId: null, aciklama: 'ORN karar' }));
  const tasi = (g: Gonderim, kalite: KaliteDurumu, m: number, kaynak: Ucu, hedef: Ucu) => o().vt.tx(async (db) => {
    const a = { malzemeId: g.malzemeId, partiId: g.partiId, kaliteDurumu: kalite };
    await hareketYaz(db, hareket({ tur: 'transfer', malzemeId: g.malzemeId, partiId: g.partiId, partiSecimi: g.partiId === null ? null : 'kisi', miktar: String(m), kisiId: yoneticiId, kaynakKonumId: yer(g, kaynak), hedefKonumId: yer(g, hedef), kaynakKaliteDurumu: kalite, hedefKaliteDurumu: kalite }));
    await bakiyeDegistir(db, { ...a, konumId: yer(g, kaynak), fark: -BigInt(m) * 1000n });
    await bakiyeDegistir(db, { ...a, konumId: yer(g, hedef), fark: BigInt(m) * 1000n });
  });
  // "kabul red 1 | firma serbest 5" biçiminde bütün döküm; sıra sabittir.
  const stok = async (g: Gonderim): Promise<string> => (await o().sahip.sorgu<{ y: number; k: string; m: number }>(
    `SELECT konum_id AS y, kalite_durumu AS k, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 GROUP BY 1, 2 HAVING sum(miktar) <> 0
      ORDER BY array_position($2::int[], konum_id::int), array_position(ARRAY['red', 'karar_bekliyor', 'sartli', 'serbest'], kalite_durumu)`, [g.malzemeId, [kabulYeri, karantina, raf, g.fasonKonumId]]))
    .map((x) => `${({ [kabulYeri]: 'kabul', [karantina]: 'karantina', [raf]: 'raf', [g.fasonKonumId]: 'firma' })[x.y] ?? 'çıktığı yer'} ${x.k} ${String(x.m)}`).join(' | ');
  const kabulAdedi = async (g: Gonderim): Promise<number> => Number((await o().sahip.tek<{ m: string }>('SELECT COALESCE(kabul_adet, 0)::text AS m FROM sevkiyat_bekleyen WHERE id = $1', [g.donusId]))!.m);
  const lotSayisi = async (g: Gonderim): Promise<number> => (await o().sahip.tek<{ n: number }>('SELECT count(DISTINCT parti_id)::int AS n FROM stok_bakiye WHERE malzeme_id = $1', [g.malzemeId]))!.n;
  const yetersiz = async (g: Gonderim, belge: number, satirlar: object[] = []): Promise<void> => {
    const once = await stok(g), c = await duzelt(belge, satirlar);
    assert.deepEqual([c.durum, c.govde.kod], [409, 'ONAY_GEREKLI'], JSON.stringify(c.govde));
    assert.equal(await stok(g), once, 'reddedilen düzeltme hiçbir şey yazmaz');
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_emirsiz_donus_iptali');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    ({ id: kabulYeri, depoId } = (await ortam.sahip.tek<{ id: number; depoId: number }>("SELECT id, depo_id AS \"depoId\" FROM stok_konum WHERE kod = 'KABUL'"))!);
    await malKabulAlaniCiz(ortam.vt);
    [karantina, raf] = [await konum('karantina'), await konum('depo_zemini')];
  });
  after(async () => { await ortam?.kaldir(); });

  for (const [ad, ek] of [['lotlu', {}], ['girişi olmayan lot', { girissiz: true }], ['lotsuz', { lotsuz: true }]] as const) {
    test(`${ad}: iptalde karar almış parça kararıyla firmaya döner, soru çıkmaz; yeniden kabulde aynı durumla girer`, async () => {
      for (const q of ['red', 'karar_bekliyor', 'sartli'] as const) {
        const g = await giden(6, ek), belge = await kabul(g, 2);
        await karar(g, 'serbest', q, 1);
        const c = tamam(await duzelt(belge));
        assert.deepEqual([await stok(g), await kabulAdedi(g)], [`firma ${q} 1 | firma serbest 5`, 0], q);
        assert.match(c.uyarilar?.join() ?? '', new RegExp(`^ORN parça \\d+: 1 adet ${{ red: 'red', karar_bekliyor: 'karar bekliyor', sartli: 'şartlı' }[q]} olarak firmaya döndü; yeniden kabulde aynı durumla girer\\.$`), q);
        await kabul(g, 2);
        assert.deepEqual([await stok(g), await lotSayisi(g)], [`kabul ${q} 1 | kabul serbest 1 | firma serbest 4`, g.partiId === null ? 0 : 1], q);
      }
    });
    test(`${ad}: adet düzeltmesi`, async () => {
      for (const [red, dogru, beklenen] of [
        [2, 1, 'kabul red 1 | firma red 1 | firma serbest 4'], [1, 1, 'kabul red 1 | firma serbest 5'], [1, 2, 'kabul red 1 | kabul serbest 1 | firma serbest 4'],
        [1, 3, 'kabul red 1 | kabul serbest 2 | firma serbest 3'], [2, 2, 'kabul red 2 | firma serbest 4'], [2, 0, 'firma red 2 | firma serbest 4'],
      ] as const) {
        const g = await giden(6, ek), belge = await kabul(g, 2);
        await karar(g, 'serbest', 'red', red);
        const c = await duzelt(belge, [satir(g, dogru)]);
        tamam(c);
        assert.equal(await stok(g), beklenen, `${String(red)} red, 2 → ${String(dogru)}`);
        assert.equal((c.govde.uyarilar ?? []).filter((u) => u.includes('firmaya döndü')).length, beklenen.includes('firma red') ? 1 : 0, JSON.stringify(c.govde.uyarilar));
        if (dogru === 0) assert.equal(c.govde.uyarilar?.length, 1, 'aynı lota yazılan satır yok');
      }
    });
  }

  test('yanlış azaltılıp geri artırılan adet: firmaya kararıyla dönen parça sağlam olarak girmez', async () => {
    for (const q of ['red', 'karar_bekliyor', 'sartli'] as const) {
      for (const [ilk, orta] of [[3, 1], [2, 1]] as const) {
        const g = await giden(), belge = await kabul(g, ilk);
        await karar(g, 'serbest', q, ilk);
        const c = tamam(await duzelt(belge, [satir(g, orta)])), once = await stok(g);
        const d = await duzelt(c.belge.id, [satir(g, ilk)]);
        const son = await stok(g), dogru = `kabul ${q} ${String(ilk)} | firma serbest ${String(6 - ilk)}`;
        if (d.durum === 200) assert.equal(son, dogru, `${q} ${String(ilk)} → ${String(orta)} → ${String(ilk)}`);
        else {
          assert.equal(son, once, 'reddedilen düzeltme hiçbir şey yazmaz');
          tamam(await duzelt(c.belge.id));
          await kabul(g, ilk);
          assert.equal(await stok(g), dogru, 'iptal edip yeniden kabul çıkış yoludur');
        }
      }
    }
  });
  test('üç karar birlikteyken ve firmada parça kalmamışken iptal', async () => {
    const g = await giden(4), belge = await kabul(g, 4);
    for (const q of ['red', 'karar_bekliyor', 'sartli'] as const) await karar(g, 'serbest', q, 1);
    const c = tamam(await duzelt(belge));
    assert.equal(await stok(g), 'firma red 1 | firma karar_bekliyor 1 | firma sartli 1 | firma serbest 1');
    assert.match(c.uyarilar?.join() ?? '', /: 1 adet red, 1 adet karar bekliyor, 1 adet şartlı olarak firmaya döndü/);
    const h = await giden(3), tumu = await kabul(h, 3);
    await karar(h, 'serbest', 'red', 3);
    tamam(await duzelt(tumu));
    assert.equal(await stok(h), 'firma red 3');
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1 AND onayli_eksi', [h.malzemeId]))!.n, 0);
  });
  test('eksi onayıyla gönderilen iptal de aynı sonucu verir', async () => {
    const g = await giden(), belge = await kabul(g, 2);
    await karar(g, 'serbest', 'red', 1);
    tamam(await duzelt(belge, [], { eksiOnay: true }));
    assert.equal(await stok(g), 'firma red 1 | firma serbest 5');
  });

  test('başka dönüşün reddi firmaya gitmez: önceki red kabul yerinde ya da karantinadayken iptal sorar', async () => {
    for (const nerede of ['kabul', 'karantina'] as const) {
      const g = await giden();
      await kabul(g, 2);
      await karar(g, 'serbest', 'red', 2);
      if (nerede === 'karantina') await tasi(g, 'red', 2, 'kabul', 'karantina');
      const belge = await kabul(g, 2);
      await tasi(g, 'serbest', 2, 'kabul', 'raf');
      await yetersiz(g, belge);
      // Sağlam geri gelince iptal yazılır, red yerinde kalır.
      await tasi(g, 'serbest', 2, 'raf', 'kabul');
      tamam(await duzelt(belge));
      assert.equal(await stok(g), `${nerede} red 2 | firma serbest 4`);
    }
  });
  test('sonradan kararıyla giren dönüş ve firmada karar alan parça bu girişten sayılmaz', async () => {
    const g = await giden(), belge = await kabul(g, 2);
    await tasi(g, 'serbest', 2, 'kabul', 'raf');
    await karar(g, 'serbest', 'red', 2, 'firma');
    await kabul(g, 2);
    assert.equal(await stok(g), 'kabul red 2 | raf serbest 2 | firma serbest 2');
    await yetersiz(g, belge);
  });
  test('aynı yerde iki dönüş: sağlam yetiyorsa red depoda kalır, karar ikisinden sonraysa yetmeyen kadarı döner', async () => {
    const g = await giden();
    await kabul(g, 2);
    const belge = await kabul(g, 2);
    await karar(g, 'serbest', 'red', 1);
    tamam(await duzelt(belge));
    assert.equal(await stok(g), 'kabul red 1 | kabul serbest 1 | firma serbest 4');
    const h = await giden();
    await kabul(h, 2);
    const b2 = await kabul(h, 2);
    await karar(h, 'serbest', 'red', 3);
    tamam(await duzelt(b2));
    assert.equal(await stok(h), 'kabul red 2 | firma red 1 | firma serbest 3');
  });
  test('karantinaya taşınmış red oradan döner; stoktan çıkmış ya da başka yere gitmiş parçada iptal sorar', async () => {
    const g = await giden(), belge = await kabul(g, 2);
    await karar(g, 'serbest', 'red', 1);
    await tasi(g, 'red', 1, 'kabul', 'karantina');
    tamam(await duzelt(belge));
    assert.equal(await stok(g), 'firma red 1 | firma serbest 5');
    const h = await giden(), b2 = await kabul(h, 2);
    await karar(h, 'serbest', 'red', 1);
    await tasi(h, 'red', 1, 'kabul', 'raf');
    await yetersiz(h, b2);
    // Onaylanırsa yalnız yerinde olmayan eksiye yazılır; başka yerdeki parça gelince kapanır.
    tamam(await duzelt(b2, [], { eksiOnay: true }));
    assert.equal(await stok(h), 'kabul serbest -1 | raf red 1 | firma serbest 6');
    const i = await giden(), b3 = await kabul(i, 2);
    await karar(i, 'serbest', 'red', 1);
    tamam(await istek('/stok/cikis', { malzemeId: i.malzemeId, konumId: kabulYeri, partiId: i.partiId, kaliteDurumu: 'red', cikisNedeni: 'fire', miktar: '1', aciklama: null }));
    await yetersiz(i, b3);
  });
  test('red ya da serbest dönüp karantinaya taşınan parça oradan döner; başka dönüşünki dönmez', async () => {
    for (const q of ['red', 'serbest'] as const) {
      const g = await giden();
      if (q === 'red') await karar(g, 'serbest', 'red', 6, 'firma');
      const ilk = await kabul(g, 2);
      await tasi(g, q, 2, 'kabul', 'karantina');
      const belge = await kabul(g, 2);
      await tasi(g, q, 2, 'kabul', 'raf');
      await yetersiz(g, belge);
      const c = tamam(await duzelt(ilk));
      assert.deepEqual([await stok(g), c.uyarilar], [`raf ${q} 2 | firma ${q} 4`, undefined]);
    }
  });
  test('yoldaki teslime ayrılmış red alınmaz, onayla da', async () => {
    const g = await giden(), belge = await kabul(g, 2);
    await karar(g, 'serbest', 'red', 1);
    await o().sahip.sorgu("INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, kalite_durumu) VALUES ($1, $1, $2, 1, $3, $4, $5, $6, 'red')",
      [`ORN-T-${String(g.malzemeId)}`, g.malzemeId, g.partiId, kabulYeri, raf, yoneticiId]);
    for (const eksiOnay of [false, true]) {
      const c = await duzelt(belge, [], { eksiOnay });
      assert.equal(c.durum, 409);
      assert.match(c.govde.mesaj ?? '', /yoldaki teslime ayrılmış/);
    }
    assert.equal(await stok(g), 'kabul red 1 | kabul serbest 1 | firma serbest 4');
  });

  test('red dönüp serbest bırakılan ve şartlı dönüp reddedilen parça bugünkü durumuyla firmaya döner', async () => {
    const g = await giden();
    await karar(g, 'serbest', 'red', 1, 'firma');
    const belge = await kabul(g, 1);
    await karar(g, 'red', 'serbest', 1);
    const c = tamam(await duzelt(belge));
    assert.equal(await stok(g), 'firma serbest 6');
    assert.match(c.uyarilar?.join() ?? '', /1 adet serbest olarak firmaya döndü/);
    for (const [dogru, beklenen] of [[null, 'firma red 1 | firma sartli 5'], [1, 'kabul red 1 | firma sartli 5']] as const) {
      const h = await giden();
      await karar(h, 'serbest', 'sartli', 6, 'firma');
      const b = await kabul(h, 2);
      await karar(h, 'sartli', 'red', 1);
      tamam(await duzelt(b, dogru === null ? [] : [satir(h, dogru)]));
      assert.equal(await stok(h), beklenen);
    }
    // Artırılan adet firmada kalandan çoktur: kalitesi karışık parça tek satırla girmez, var olan ileti söylenir.
    const i = await giden(4);
    await karar(i, 'serbest', 'sartli', 4, 'firma');
    const b = await kabul(i, 2);
    await karar(i, 'sartli', 'red', 1);
    tamam(await duzelt(b, [satir(i, 4)]));
    assert.equal(await stok(i), 'kabul red 1 | kabul sartli 3');
  });
  test('iki satırlı dönüş (biri red, biri serbest): serbest satırın parçası da reddedilince iptal ve düzeltme', async () => {
    for (const sonradan of [false, true]) {
      for (const [dogru, beklenen] of [
        [null, ['firma red 1 | firma serbest 5', 'firma red 2 | firma serbest 4']], [[1, 0], ['kabul red 1 | firma serbest 5', 'kabul red 1 | firma red 1 | firma serbest 4']],
        [[0, 1], ['kabul red 1 | firma serbest 5', 'kabul red 1 | firma red 1 | firma serbest 4']], [[1, 2], ['kabul red 1 | kabul serbest 2 | firma serbest 3', 'kabul red 2 | kabul serbest 1 | firma serbest 3']],
      ] as const) {
        const g = await giden();
        await karar(g, 'serbest', 'red', 1, 'firma');
        const belge = await kabul(g, 2);
        if (sonradan) await karar(g, 'serbest', 'red', 1);
        tamam(await duzelt(belge, dogru === null ? [] : dogru.map((m) => satir(g, m))));
        assert.equal(await stok(g), beklenen[sonradan ? 1 : 0], `${JSON.stringify(dogru)} ${String(sonradan)}`);
      }
    }
  });
  test('düzeltilmiş belgenin iptali: karar ilk yazılıştan beri sayılır', async () => {
    const g = await giden(), belge = await kabul(g, 2);
    await karar(g, 'serbest', 'red', 1);
    const c = tamam(await duzelt(belge, [satir(g, 3)]));
    const d = tamam(await duzelt(c.belge.id, [satir(g, 1)]));
    assert.equal(await stok(g), 'kabul red 1 | firma serbest 5');
    tamam(await duzelt(d.belge.id));
    assert.equal(await stok(g), 'firma red 1 | firma serbest 5');
  });
  test('yeni lota yazılmış dönüşün iptalinde karar kalkar, parça firmaya serbest döner', async () => {
    const g = await giden(), belge = await kabul(g, 2, { partiId: undefined, parti: { tedarikciPartiNo: 'ORN-YENI' } });
    const yeni = await tek('SELECT parti_id AS id FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1', [belge]);
    assert.notEqual(yeni, g.partiId);
    await karar({ ...g, partiId: yeni }, 'serbest', 'red', 1);
    const c = tamam(await duzelt(belge));
    assert.equal(await stok(g), 'firma serbest 6');
    assert.match(c.uyarilar?.join() ?? '', /Kabul kalkınca bu parça da stoktan çıktı; yeniden girilen kabulde Kalite Merkezi'nde yeniden karar verin/);
  });

  test('kararın sahibi değişmez, firmadan vazgeçilince parça kararıyla depoya döner; taşımalar elle geri alınmaz', async (t) => {
    const g = await giden(), belge = await kabul(g, 2), id = await karar(g, 'serbest', 'red', 1);
    karantinaSahibiCozucusuKaydet(async (_db, idler) => new Map(idler.filter((x) => x === id).map((x) => [x, { kimlik: 'ORN-U', birakmaz: false }])));
    t.after(() => { karantinaSahibiCozucusuKaydet(null); });
    const sahip = async (ne: string): Promise<void> => {
      const { paylar, belirsiz } = (await o().vt.tx((db) => lotlarinRedPaylari(db, [g.partiId!]))).get(g.partiId!)!;
      assert.deepEqual([paylar.map((p) => [p.sahip, p.miktar]), belirsiz], [[['ORN-U', 1000n]], 0n], ne);
    };
    await sahip('karar');
    tamam(await duzelt(belge));
    await sahip('iptal');
    const tasimalar = await o().sahip.sorgu<{ id: number }>("SELECT id FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'transfer' AND aciklama LIKE 'Düzeltme: %' ORDER BY id", [g.malzemeId]);
    assert.equal(tasimalar.length, 2);
    for (const h of tasimalar) assert.equal((await istek(`/stok/hareketler/${String(h.id)}/geri-al`)).durum, 409);
    tamam(await istek(`/stok/depo-sevk/${String(g.kalemId)}/geri-al`));
    assert.equal(await stok(g), 'çıktığı yer red 1 | çıktığı yer serbest 5');
    await sahip('gönderimden vazgeçildi');
  });
  test('kalan parça firmada hurdaya ayrılmışken iptal: dönüş yeniden bekler', async () => {
    const g = await giden(), belge = await kabul(g, 2);
    await karar(g, 'serbest', 'red', 1);
    tamam(await istek(`/stok/depo-sevk/${String(g.donusId)}/hurda`, { miktar: '4', neden: 'ORN kırıldı' }));
    tamam(await duzelt(belge));
    assert.equal(await stok(g), 'firma red 1 | firma serbest 1');
    await kabul(g, 2);
    assert.equal(await stok(g), 'kabul red 1 | kabul serbest 1');
  });

  // İstekler kalemin kilidinde buluşur, sonra gerçekten yarışırlar.
  const yarisan = async (g: Gonderim, isler: readonly (() => Promise<Cevap>)[]): Promise<number[]> => {
    let bekleyen: Promise<Cevap[]> | undefined;
    await o().sahip.tx(async (db) => {
      const { pid } = (await db.sorgu<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM stok_bakiye WHERE malzeme_id = $1 ORDER BY id FOR UPDATE', [g.malzemeId]))[0]!;
      bekleyen = Promise.all(isler.map((i) => i()));
      await kilitteBekleyenler(o().sahip, pid, isler.length);
    });
    return (await bekleyen!).map((x) => x.durum).sort();
  };
  test('aynı anda iki iptal ya da iptal ile karar: parça kaybolmaz, çoğalmaz', async () => {
    const g = await giden(), belge = await kabul(g, 2);
    await karar(g, 'serbest', 'red', 1);
    assert.deepEqual(await yarisan(g, [() => duzelt(belge), () => duzelt(belge)]), [200, 409]);
    assert.equal(await stok(g), 'firma red 1 | firma serbest 5');
    const h = await giden(), b2 = await kabul(h, 2);
    const durum = await yarisan(h, [() => duzelt(b2), () => karar(h, 'serbest', 'red', 1).then(() => ({ durum: 200, govde: {} }), () => ({ durum: 400, govde: {} }))]);
    const son = await stok(h);
    assert.ok((durum[1] === 400 && son === 'firma serbest 6') || (durum[1] === 200 && son === 'firma red 1 | firma serbest 5'), `${durum.join()} ${son}`);
  });

  test('iptal, süren kalite kararını bekler ve onun açtığı satırı görür', async () => {
    for (const [ek, q] of [[{}, 'serbest'], [{}, 'sartli'], [{ lotsuz: true }, 'serbest']] as const) {
      const g = await giden(6, ek);
      if (q !== 'serbest') await karar(g, 'serbest', q, 6, 'firma');
      const belge = await kabul(g, 2);
      let iptal: Promise<Cevap> | undefined;
      await o().vt.tx(async (db) => {
        await kaliteDegistir(db, yoneticiId, { malzemeId: g.malzemeId, konumId: kabulYeri, partiId: g.partiId, statuId: null, kaynak: q, hedef: 'red', miktar: 1000n, uretimEmriId: null, aciklama: 'ORN karar' });
        const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
        iptal = duzelt(belge);
        await kilitteBekleyenler(o().sahip, pid, 1);
      });
      tamam(await iptal!);
      assert.equal(await stok(g), `firma red 1 | firma ${q} 5`);
    }
  });

  // Beklenen, denemenin kendi sayaçlarıdır: toplam değişmez, kusurlu yalnız kararla değişir, soru sorulmadan hiçbir satır eksiye inmez.
  test('rastgele sıra', async () => {
    let tohum = 5474;
    const rast = (n: number): number => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return Math.floor((tohum / 2147483648) * n); };
    const KUSURLU = ['red', 'karar_bekliyor', 'sartli'] as const, gorulen = { iptal: 0, duzeltme: 0, soru: 0, kusurluDonen: 0 };
    for (let dizi = 0; dizi < 12; dizi += 1) {
      const g = await giden(12), say = { red: 0, karar_bekliyor: 0, sartli: 0 }, belgeler: number[] = [];
      const satirlar = () => o().sahip.sorgu<{ k: number; q: KaliteDurumu; m: number }>('SELECT konum_id::int AS k, kalite_durumu AS q, miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 ORDER BY id', [g.malzemeId]);
      const ucu = (k: number): Ucu => (k === kabulYeri ? 'kabul' : k === karantina ? 'karantina' : k === raf ? 'raf' : 'firma');
      for (let adim = 0; adim < 14; adim += 1) {
        const l = await satirlar(), x = l[rast(l.length)]!, is = rast(8), iz = `${String(dizi)}.${String(adim)}`;
        if (is <= 1) {
          const c = await istek<MalKabulCevabi>('/stok/mal-kabul', { tur: 'satin_alma', satirlar: [satir(g, 1 + rast(4))] });
          if (c.durum === 200) belgeler.push(c.govde.belge.id);
        } else if (is <= 4 && belgeler.length > 0) {
          const i = rast(belgeler.length), iptal = rast(2) === 0, firmada = l.filter((y) => ucu(y.k) === 'firma' && y.q !== 'serbest').reduce((t, y) => t + y.m, 0);
          const c = await duzelt(belgeler[i]!, iptal ? [] : [satir(g, 1 + rast(4))]);
          if (c.durum === 200) {
            belgeler.splice(i, 1, ...(iptal ? [] : [c.govde.belge.id]));
            gorulen[iptal ? 'iptal' : 'duzeltme'] += 1;
            if ((await satirlar()).filter((y) => ucu(y.k) === 'firma' && y.q !== 'serbest').reduce((t, y) => t + y.m, 0) > firmada) gorulen.kusurluDonen += 1;
          } else gorulen.soru += 1;
        } else if (is <= 6) {
          const n = 1 + rast(x.m), hedef = x.q === 'serbest' ? KUSURLU[rast(3)]! : 'serbest';
          await karar(g, x.q, hedef, n, ucu(x.k));
          if (x.q !== 'serbest') say[x.q] -= n;
          if (hedef !== 'serbest') say[hedef] += n;
        } else if (ucu(x.k) === 'kabul') await tasi(g, x.q, 1 + rast(x.m), 'kabul', x.q === 'serbest' ? 'raf' : 'karantina');
        const son = await satirlar(), m = (q: string): number => son.filter((y) => y.q === q).reduce((t, y) => t + y.m, 0);
        assert.deepEqual([m('red'), m('karar_bekliyor'), m('sartli'), son.reduce((t, y) => t + y.m, 0), son.filter((y) => y.m < 0)], [say.red, say.karar_bekliyor, say.sartli, 12, []], iz);
      }
    }
    assert.ok(gorulen.iptal > 5 && gorulen.duzeltme > 3 && gorulen.soru > 1 && gorulen.kusurluDonen > 3, JSON.stringify(gorulen));
  });
});
