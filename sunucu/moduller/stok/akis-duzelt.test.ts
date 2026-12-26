import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { KAPANIS_KILITLI, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { tasimaYap } from './servis.ts';
import { FASONA_ELLE_KAPALI } from './kurallar.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { AKIS_DUZELT_AKISTA_DEGIL, AKIS_DUZELT_AYNI_YER, AKIS_DUZELT_CIKTIGI_YER, AKIS_DUZELT_YER_YOK } from './servis/akis-duzelt.ts';
import * as sorgular from './sorgular.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4500 D1 (T1): üretim akışından stok düzeltmesinin uçları ve yetkileri kayıtlı. Yetkisiz kişi önce 403 alır; yetkili olmayan kayıtta 404.
const PAROLA = 'dogru-parola-1';
interface Cevap { durum: number; govde: { kod?: string; mesaj?: string } }

describe('stok: akıştan düzeltme uçları (4500 D1, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  async function istek(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<Cevap> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap['govde'] };
  }
  async function giris(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }

  before(async () => {
    ortam = await testVeritabaniKur('stok_akis_duzelt');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    // Yetkisiz: hiçbir işlemi olmayan rol (yönetici rolü alınır).
    await ortam.sahip.sorgu("INSERT INTO rol (kod, ad) VALUES ('orn_bos', 'ORN yetkisiz') ON CONFLICT DO NOTHING");
    const rol = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'orn_bos'"))!.id;
    const yonetici = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    await ortam.vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: 'ORN yetkisiz', kullaniciAdi: 'yetkisiz', parola: PAROLA });
      await rolAta(db, yoneticiId, y, rol);
      await rolAl(db, yoneticiId, y, yonetici);
    });
    await giris('yetkisiz');
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  const govde = { eylem: 'geri_al', neden: 'ORN deneme' };
  const uclar: readonly [string, 'GET' | 'POST', string, object | undefined][] = [
    ['yer listesi', 'GET', '/stok/akis-duzelt/yerler?tur=hareket&id=1&eylem=nereye', undefined],
    ['hareket düzeltmesi', 'POST', '/stok/hareketler/1/akis-duzelt', govde],
    ['teslim düzeltmesi', 'POST', '/stok/teslimler/1/akis-duzelt', { eylem: 'geri_cek', neden: 'ORN deneme' }],
  ];
  for (const [ad, yontem, yol, g] of uclar) {
    test(`${ad}: yetkisiz 403, yetkili olmayan kayıtta 404`, async () => {
      const y = await istek('yetkisiz', yontem, yol, g);
      assert.equal(y.durum, 403, JSON.stringify(y.govde));
      const v = await istek('yonetici', yontem, yol.replace('/1', '/987654').replace('id=1', 'id=987654'), g);
      assert.equal(v.durum, 404, JSON.stringify(v.govde));
    });
  }
  test('gövde şeması: neden boş ve tanımsız eylem 400', async () => {
    assert.equal((await istek('yonetici', 'POST', '/stok/hareketler/1/akis-duzelt', { eylem: 'geri_al', neden: ' ' })).durum, 400);
    assert.equal((await istek('yonetici', 'POST', '/stok/hareketler/1/akis-duzelt', { eylem: 'sil', neden: 'x' })).durum, 400);
  });
});

// 4500 D3 (T11-T25): akıştan konum, miktar ve geri alma düzeltmesi; yoldaki teslimin hedefi. Eski hareket ters, doğrusu yeni hareket,
// tek işlemde; bağlar (emir, adım, parti, statü, kalite) aynen; eş zamanlı ve yinelenen istek ikinci ters yazmaz.
describe('stok: akıştan düzeltme işlemi (4500 D3, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let malzeme = 0;
  let istasyonId = 0;
  const yer = { kabul: 0, depo: 0, depo2: 0, istasyon: 0, ara: 0 };
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  interface C<T> { durum: number; govde: T & { kod?: string; mesaj?: string } }
  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object, kimlik: string = randomUUID()): Promise<C<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as C<T>['govde'] };
  }
  async function kisiEkle(ad: string, islemler: readonly string[]): Promise<void> {
    const rol = (await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`orn_${ad}`]))!.id;
    for (const i of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    const yonetici = (await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    const id = await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici);
      return y;
    });
    kisiler.set(ad, id);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  const miktar = async (konumId: number): Promise<string | null> =>
    (await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [malzeme, konumId]))?.m ?? null;
  const tasi = async (kaynakKonumId: number, hedefKonumId: number, m: string): Promise<number> => {
    const c = await istek<{ hareketIdler: number[] }>('yonetici', 'POST', '/stok/tasima', { malzemeId: malzeme, kaynakKonumId, hedefKonumId, miktar: m, aciklama: null });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.hareketIdler[0]!;
  };
  const duzelt = (kim: string, id: number, g: object, kimlik?: string) =>
    istek<{ hareketIdler: number[]; onayliEksi: boolean }>(kim, 'POST', `/stok/hareketler/${String(id)}/akis-duzelt`, { neden: 'ORN yanlış', ...g }, kimlik);
  const ters = async (id: number) => (await o().vt.sorgu<{ id: number }>('SELECT id FROM stok_hareketi WHERE geri_alinan_id = $1', [id])).length;
  const hareketOku = (id: number) => o().vt.tek<{ tur: string; miktar: string; kaynak: number | null; hedef: number | null; emir: number | null; adim: number | null; parti: number | null; statu: number | null; kalite: string | null }>(
    `SELECT tur, miktar::text, kaynak_konum_id AS kaynak, hedef_konum_id AS hedef, uretim_emri_id AS emir, is_emri_id AS adim, parti_id AS parti,
            hedef_statu_id AS statu, hedef_kalite_durumu AS kalite FROM stok_hareketi WHERE id = $1`, [id]);

  // Sarf emirsiz yazılmaz: tek adımlı emir (istasyonun makinesinde) bir kez açılır.
  let acilanEmir = 0;
  async function emirKur(): Promise<number> {
    if (acilanEmir !== 0) return acilanEmir;
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('OAD-T', 'ORN tip', 'TAL') RETURNING id"))!.id;
    const mamul = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-adz-2', 'mamul', 'ORN-ADZ-', 2, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'orn-adz-2', com: { ad: 'ORN mamul' } }), kisiler.get('yonetici')]))!.no;
    const proje = (await o().sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.ADZ', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    const revizyon = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [mamul, kisiler.get('yonetici')]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('OADK', 'ORN tezgah', $1) RETURNING id", [istasyonId]))!.id;
    const yonetici = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('yonetici')!)))!;
    const { uretimEmriId } = await o().vt.tx((db) => uretimEmriAc(db, yonetici, {
      malzemeNo: mamul, adet: 5, teslim: null, kaynakRotaRevizyonId: revizyon, projeId: proje,
      isEmirleri: [{ sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [] }],
    }));
    acilanEmir = uretimEmriId;
    return uretimEmriId;
  }

  before(async () => {
    ortam = await testVeritabaniKur('stok_akis_duzelt_islem');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await malKabulAlaniCiz(ortam.vt);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerezler.set('yonetici', String(g.headers['set-cookie']).split(';')[0] ?? '');
    await kisiEkle('transfersiz', ['stok.geri-al']);
    await kisiEkle('gerialsiz', ['stok.transfer']);
    await kisiEkle('eksisiz', ['stok.geri-al', 'stok.transfer']);
    await kisiEkle('alici', ['stok.istek']);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-ADZ-', 0) ON CONFLICT (onek) DO NOTHING");
    malzeme = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-adz-1', 'hammadde', 'ORN-ADZ-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'orn-adz-1', com: { ad: 'ORN düzelt' } }), kisiler.get('yonetici')]))!.no;
    const im = (await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('OADM', 'ORN merkez') RETURNING id"))!.id;
    istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('OADI', 'ORN istasyon', $1, true) RETURNING id", [im]))!.id;
    await ortam.sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'alici'", [istasyonId]);
    yer.kabul = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const konumAc = async (kod: string, tur: string) => (await ortam!.sahip.tek<{ id: number }>(
      'INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT depo_id, $1, $2, $1 FROM stok_konum WHERE id = $3 RETURNING id', [kod, tur, yer.kabul]))!.id;
    yer.depo = await konumAc('ORN-ZEMIN-D1', 'depo_zemini');
    yer.depo2 = await konumAc('ORN-ZEMIN-D2', 'depo_zemini');
    yer.ara = await konumAc('ORN-ARA-D', 'ara_alan');
    assert.equal((await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: malzeme, miktar: '200' }] })).durum, 200);
    await tasi(yer.kabul, yer.depo, '150');
    // İstasyon konumu ilk teslimle açılır.
    const t = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder',
      { malzemeId: malzeme, miktar: '20', statuId: null, not: null, kaynakKimligi: randomUUID(), kaynak: { konumId: yer.depo }, hedef: { istasyonId } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.equal((await istek('alici', 'POST', `/stok/teslimler/${String(t.govde.teslim.id)}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '20' })).durum, 200);
    yer.istasyon = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE istasyon_id = $1 AND tur = 'istasyon'", [istasyonId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('T11: taşıma yanlış yere: Konumu düzelt eski taşımayı ters çevirir, aynı miktar doğru hedefe; ikisi tek işlemde', async () => {
    const [depoOnce, istasyonOnce] = [await miktar(yer.depo), await miktar(yer.istasyon)];
    const h = await tasi(yer.depo, yer.ara, '4');
    const c = await duzelt('yonetici', h, { eylem: 'nereye', konumId: yer.istasyon });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.hareketIdler.length, 2);
    assert.equal(await ters(h), 1);
    const yeni = await hareketOku(c.govde.hareketIdler[1]!);
    assert.deepEqual([yeni?.tur, Number(yeni?.miktar), yeni?.kaynak, yeni?.hedef], ['transfer', 4, yer.depo, yer.istasyon]);
    assert.equal(await miktar(yer.ara), null, 'yanlış yerde kalmaz');
    assert.equal(Number(await miktar(yer.depo)), Number(depoOnce) - 4);
    assert.equal(Number(await miktar(yer.istasyon)), Number(istasyonOnce) + 4);
    // Nereden düzeltmesi: aynı taşıma başka depodan çıkmış olmalıydı.
    await tasi(yer.depo, yer.depo2, '10');
    const n = await duzelt('yonetici', c.govde.hareketIdler[1]!, { eylem: 'nereden', konumId: yer.depo2 });
    assert.equal(n.durum, 200, JSON.stringify(n.govde));
    assert.deepEqual([(await hareketOku(n.govde.hareketIdler[1]!))?.kaynak, Number(await miktar(yer.depo2))], [yer.depo2, 6]);
  });

  test('T12/T13: sarf yanlış yerden: Nereden düzelt stoğu eski yere döndürür, doğru yerden düşer; miktar düzelt; emir ve adım aynı; Nereye 400', async () => {
    const s = await istek<{ hareketIdler: number[] }>('yonetici', 'POST', '/stok/cikis',
      { malzemeId: malzeme, konumId: yer.istasyon, miktar: '3', cikisNedeni: 'uretime_sarf', uretimEmriId: await emirKur(), aciklama: null });
    assert.equal(s.durum, 200, JSON.stringify(s.govde));
    const sarf = s.govde.hareketIdler[0]!;
    await tasi(yer.depo, yer.ara, '5');
    const [istasyonOnce, araOnce] = [Number(await miktar(yer.istasyon)), Number(await miktar(yer.ara))];
    assert.equal((await duzelt('yonetici', sarf, { eylem: 'nereye', konumId: yer.ara })).durum, 400);
    const c = await duzelt('yonetici', sarf, { eylem: 'nereden', konumId: yer.ara });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([Number(await miktar(yer.istasyon)), Number(await miktar(yer.ara))], [istasyonOnce + 3, araOnce - 3]);
    const yeni = (await hareketOku(c.govde.hareketIdler[1]!))!;
    const eski = (await hareketOku(sarf))!;
    assert.deepEqual([yeni.tur, yeni.emir, yeni.adim, yeni.parti], ['cikis', eski.emir, eski.adim, eski.parti]);
    // T13: miktar düzelt; sıfır ve aynı miktar 400.
    assert.equal((await duzelt('yonetici', c.govde.hareketIdler[1]!, { eylem: 'miktar', miktar: '0' })).durum, 400);
    assert.equal((await duzelt('yonetici', c.govde.hareketIdler[1]!, { eylem: 'miktar', miktar: '3' })).durum, 400);
    const m = await duzelt('yonetici', c.govde.hareketIdler[1]!, { eylem: 'miktar', miktar: '2' });
    assert.equal(m.durum, 200, JSON.stringify(m.govde));
    assert.equal(Number(await miktar(yer.ara)), araOnce - 2);
    const t = await tasi(yer.depo, yer.istasyon, '6');
    const tm = await duzelt('yonetici', t, { eylem: 'miktar', miktar: '1.5' });
    assert.equal(tm.durum, 200, JSON.stringify(tm.govde));
    assert.equal(Number((await hareketOku(tm.govde.hareketIdler[1]!))?.miktar), 1.5);
  });

  test('T14: statülü parça statüsüyle taşınır; teslimin taşıması düzeltilince statü ve parti aynı kalır', async () => {
    const statu = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) SELECT stok_kodu, 'OP 10', 'orn-adz-statu', '#2F6FDE', 'HM' FROM malzeme_katalog_karti WHERE no = $1 RETURNING id",
      [malzeme]))!.id;
    const parti = (await o().vt.tek<{ p: string | null }>('SELECT parti_id::text AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND miktar >= 2 LIMIT 1', [malzeme, yer.depo]))?.p ?? null;
    const sd = await istek('yonetici', 'POST', '/stok/statu-degistir', { malzemeId: malzeme, konumId: yer.depo, partiId: parti === null ? null : Number(parti), kaynakStatuId: null, hedefStatuId: statu, miktar: '2', aciklama: null });
    assert.equal(sd.durum, 200, JSON.stringify(sd.govde));
    const t = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder',
      { malzemeId: malzeme, miktar: '2', partiId: parti === null ? null : Number(parti), statuId: statu, not: null, kaynakKimligi: randomUUID(), kaynak: { konumId: yer.depo }, hedef: { istasyonId } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.equal((await istek('alici', 'POST', `/stok/teslimler/${String(t.govde.teslim.id)}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '2' })).durum, 200);
    const h = (await o().vt.tek<{ id: number }>('SELECT hareket_id AS id FROM stok_teslim WHERE id = $1', [t.govde.teslim.id]))!.id;
    const c = await duzelt('yonetici', h, { eylem: 'nereye', konumId: yer.ara });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const yeni = (await hareketOku(c.govde.hareketIdler[1]!))!;
    const eski = (await hareketOku(h))!;
    assert.deepEqual([yeni.hedef, yeni.statu, yeni.parti, yeni.kalite], [yer.ara, statu, eski.parti, eski.kalite]);
    assert.equal((await o().vt.tek<{ d: string }>('SELECT durum AS d FROM stok_teslim WHERE id = $1', [t.govde.teslim.id]))?.d, 'iptal');
  });

  test('T15/T25: düzeltmenin düzeltmesi geçer, ters hareketi 409; akışın yazdığı taşıma akıştan geri alınır, Stok Merkezi\'nden alınmaz', async () => {
    const h = await tasi(yer.depo, yer.ara, '2');
    const c = await duzelt('yonetici', h, { eylem: 'nereye', konumId: yer.istasyon });
    assert.equal(c.durum, 200);
    const [tersId, yeni] = c.govde.hareketIdler as [number, number];
    assert.equal((await duzelt('yonetici', tersId, { eylem: 'geri_al' })).durum, 409);
    assert.equal((await duzelt('yonetici', yeni, { eylem: 'nereye', konumId: yer.ara })).durum, 200);
    const akisHareketi = await o().vt.tx(async (db) => {
      await sorgular.akisAyarla(db, 'terminal');
      const r = await tasimaYap(db, kisiler.get('yonetici')!, { malzemeId: malzeme, kaynakKonumId: yer.depo, hedefKonumId: yer.istasyon, miktar: '1', aciklama: null } as never);
      await sorgular.akisAyarla(db, '');
      return r.hareketIdler[0]!;
    });
    assert.equal((await istek('yonetici', 'POST', `/stok/hareketler/${String(akisHareketi)}/geri-al`, { aciklama: 'ORN' })).durum, 409);
    const g = await duzelt('yonetici', akisHareketi, { eylem: 'geri_al' });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(await ters(akisHareketi), 1);
  });

  test('T16: ters eksiye düşerse onay ister; eksi onayı yetkisiz 403, yetkili geçer ve iz kalır', async () => {
    const h = await tasi(yer.depo, yer.ara, '2');
    const s = await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: malzeme, konumId: yer.ara, miktar: (await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL', [malzeme, yer.ara]))!.m, cikisNedeni: 'fire', aciklama: null });
    assert.equal(s.durum, 200, JSON.stringify(s.govde));
    const c = await duzelt('yonetici', h, { eylem: 'nereye', konumId: yer.istasyon });
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.equal(c.govde.kod, 'ONAY_GEREKLI');
    assert.equal((await duzelt('eksisiz', h, { eylem: 'nereye', konumId: yer.istasyon, eksiOnay: true })).durum, 403);
    const e = await duzelt('yonetici', h, { eylem: 'nereye', konumId: yer.istasyon, eksiOnay: true });
    assert.equal(e.durum, 200, JSON.stringify(e.govde));
    assert.equal(e.govde.onayliEksi, true);
    // Doğru yerde yetmeyen parti: Nereden düzeltmesi yeni kaynakta da onay ister (parti orada vardır, az).
    const depo2 = Number((await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL', [malzeme, yer.depo2]))!.m);
    const h2 = await tasi(yer.depo, yer.istasyon, String(depo2 + 1));
    const n = await duzelt('yonetici', h2, { eylem: 'nereden', konumId: yer.depo2 });
    assert.deepEqual([n.durum, n.govde.kod], [409, 'ONAY_GEREKLI']);
    assert.equal(await ters(h2), 0, 'onaysız düzeltme ters de yazmaz');
    const n2 = await duzelt('yonetici', h2, { eylem: 'nereden', konumId: yer.depo2, eksiOnay: true });
    assert.deepEqual([n2.durum, n2.govde.onayliEksi], [200, true]);
  });

  test('T17/T18: yoldaki teslimin hedefi düzeltilir (iptal + yeni gönderim); alıcı önce aldıysa 409, ters yazılmaz', async () => {
    const gonder = async () => (await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder',
      { malzemeId: malzeme, miktar: '1', statuId: null, not: null, kaynakKimligi: randomUUID(), kaynak: { konumId: yer.depo }, hedef: { istasyonId } })).govde.teslim;
    const t = await gonder();
    const c = await istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/akis-duzelt`, { eylem: 'nereye', konumId: yer.ara, neden: 'ORN yanlış' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const teslimler = await o().vt.sorgu<{ durum: string; hedef: number }>(
      "SELECT durum, hedef_konum_id AS hedef FROM stok_teslim WHERE kaynak_kimligi LIKE '%akis-duzelt-teslim:' || $1::text OR id = $1::int ORDER BY id", [t.id]);
    assert.deepEqual(teslimler.map((x) => x.durum), ['iptal', teslimler[1]?.durum === 'teslim' ? 'teslim' : 'yolda']);
    assert.deepEqual(teslimler.map((x) => x.hedef), [yer.istasyon, yer.ara]);
    const t2 = await gonder();
    assert.equal((await istek('yonetici', 'POST', `/stok/teslimler/${String(t2.id)}/akis-duzelt`, { eylem: 'geri_cek', neden: 'ORN' })).durum, 200);
    assert.equal((await o().vt.tek<{ d: string }>('SELECT durum AS d FROM stok_teslim WHERE id = $1', [t2.id]))?.d, 'iptal');
    const t3 = await gonder();
    assert.equal((await istek('alici', 'POST', `/stok/teslimler/${String(t3.id)}/teslim-al`, { surum: t3.surum, alinan: '1' })).durum, 200);
    const gec = await istek('yonetici', 'POST', `/stok/teslimler/${String(t3.id)}/akis-duzelt`, { eylem: 'nereye', konumId: yer.depo2, neden: 'ORN' });
    assert.equal(gec.durum, 409, JSON.stringify(gec.govde));
  });

  test('T19/T20: aynı hareketi iki istek aynı anda düzeltirse biri 409, tek ters; aynı istek kimliği aynı cevap', async () => {
    const h = await tasi(yer.depo, yer.istasyon, '1');
    const [a, b] = await Promise.all([duzelt('yonetici', h, { eylem: 'nereye', konumId: yer.ara }), duzelt('yonetici', h, { eylem: 'nereye', konumId: yer.depo2 })]);
    assert.deepEqual([a.durum, b.durum].sort(), [200, 409]);
    assert.equal(await ters(h), 1);
    const h2 = await tasi(yer.depo, yer.istasyon, '1');
    const kimlik = randomUUID();
    const ilk = await duzelt('yonetici', h2, { eylem: 'nereye', konumId: yer.depo2 }, kimlik);
    const ikinci = await duzelt('yonetici', h2, { eylem: 'nereye', konumId: yer.depo2 }, kimlik);
    assert.deepEqual([ilk.durum, ikinci.durum], [200, 200]);
    assert.deepEqual(ikinci.govde.hareketIdler, ilk.govde.hareketIdler);
    assert.equal(await ters(h2), 1);
    assert.equal((await o().vt.sorgu('SELECT 1 FROM stok_hareketi WHERE id > $1', [ilk.govde.hareketIdler[1]])).length, 0, 'ikinci gönderim yeni hareket yazmaz');
  });

  test('T21: stok.geri-al ya da stok.transfer eksikse 403; teslimin taşımasında stok.istek eksikse 403', async () => {
    // Önceki testin yarışında hangi istek kazanırsa kazansın ara alanda düzeltilecek parça bulunsun.
    await tasi(yer.depo, yer.ara, '1');
    const h = await tasi(yer.depo, yer.ara, '1');
    assert.equal((await duzelt('transfersiz', h, { eylem: 'nereye', konumId: yer.istasyon })).durum, 403);
    assert.equal((await duzelt('gerialsiz', h, { eylem: 'nereye', konumId: yer.istasyon })).durum, 403);
    // Uç başına işlem: yalnız stok.istek'li kişi hareket ucunda 403, teslim ucunda yetkiden geçer (olmayan teslim 404).
    assert.equal((await duzelt('alici', h, { eylem: 'nereye', konumId: yer.istasyon })).durum, 403);
    assert.equal((await istek('alici', 'POST', '/stok/teslimler/987654/akis-duzelt', { eylem: 'geri_cek', neden: 'ORN' })).durum, 404);
    assert.equal((await duzelt('eksisiz', h, { eylem: 'nereye', konumId: yer.istasyon })).durum, 200);
    // Risk B3: alınmış teslimin taşıması akıştan gönderimdir: stok.istek ister (stok.transfer yetmez).
    const t = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder',
      { malzemeId: malzeme, miktar: '1', statuId: null, not: null, kaynakKimligi: randomUUID(), kaynak: { konumId: yer.depo }, hedef: { istasyonId } });
    assert.equal((await istek('alici', 'POST', `/stok/teslimler/${String(t.govde.teslim.id)}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '1' })).durum, 200);
    const th = (await o().vt.tek<{ id: number }>('SELECT hareket_id AS id FROM stok_teslim WHERE id = $1', [t.govde.teslim.id]))!.id;
    assert.equal((await duzelt('eksisiz', th, { eylem: 'nereye', konumId: yer.ara })).durum, 403);
    assert.equal((await duzelt('yonetici', th, { eylem: 'nereye', konumId: yer.ara })).durum, 200);
  });

  test('T23: neden boş 400; aynı yer "Zaten bu yerde"; geri alma ve akış dışı hareket 409; yer listesi bugünkü yeri pasif verir', async () => {
    const h = await tasi(yer.depo, yer.ara, '1');
    assert.equal((await duzelt('yonetici', h, { eylem: 'nereye', konumId: yer.istasyon, neden: '  ' })).durum, 400);
    const ayni = await duzelt('yonetici', h, { eylem: 'nereye', konumId: yer.ara });
    assert.deepEqual([ayni.durum, ayni.govde.mesaj], [400, 'Zaten bu yerde.']);
    const yerler = await istek<{ yerler: { konumId: number; pasif: string | null }[] }>('yonetici', 'GET', `/stok/akis-duzelt/yerler?tur=hareket&id=${String(h)}&eylem=nereye`);
    assert.equal(yerler.durum, 200, JSON.stringify(yerler.govde));
    assert.equal(yerler.govde.yerler.find((y) => y.konumId === yer.ara)?.pasif, 'Zaten bu yerde.');
    assert.equal(yerler.govde.yerler.find((y) => y.konumId === yer.istasyon)?.pasif, null);
    const depoIci = await tasi(yer.depo, yer.depo2, '1');
    assert.equal((await duzelt('yonetici', depoIci, { eylem: 'nereye', konumId: yer.istasyon })).durum, 409);
  });

  // Test bakışı D3 eksikleri (bakis-test.md V maddeleri).
  const yoldaGonder = async (g: object = {}) => {
    const t = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder',
      { malzemeId: malzeme, miktar: '1', statuId: null, not: null, kaynakKimligi: randomUUID(), kaynak: { konumId: yer.depo }, hedef: { istasyonId }, ...g });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    return t.govde.teslim;
  };
  const teslimDuzelt = (id: number, g: object, kimlik?: string) =>
    istek<{ hareketIdler: number[] }>('yonetici', 'POST', `/stok/teslimler/${String(id)}/akis-duzelt`, { neden: 'ORN yanlış', ...g }, kimlik);
  // Emre giden lotlu malzeme kartla gider (3337): depodaki partinin lotuyla emre bir kart açılır.
  let kart = 0;
  const emirKarti = async (): Promise<{ refakatPartisiId: number }> => {
    if (kart === 0) {
      const lot = (await o().vt.tek<{ l: string }>(
        'SELECT p.lot_no AS l FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND b.statu_id IS NULL AND b.miktar >= 5 ORDER BY p.id LIMIT 1',
        [malzeme, yer.depo]))!.l;
      const c = await istek<{ refakat: { id: number } }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: await emirKur(), lotKodu: `LOT:${lot}` });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      kart = c.govde.refakat.id;
    }
    return { refakatPartisiId: kart };
  };
  const pasifKonum = async (kod: string) => (await o().sahip.tek<{ id: number }>(
    'INSERT INTO stok_konum (depo_id, kod, tur, ad, aktif) SELECT depo_id, $1, $2, $1, false FROM stok_konum WHERE id = $3 RETURNING id', [kod, 'ara_alan', yer.kabul]))!.id;

  const fasonYeri = async (kod: string) => (await o().sahip.tek<{ id: number }>(
    "INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, $1, 'fason' FROM stok_konum WHERE id = $2 RETURNING id", [`ORN-FSN-${kod}`, yer.kabul]))!.id;

  test('V1 (T21): sarf satırını stok.cikis olmadan düzeltemez; stok.cikis eklenince geçer', async () => {
    const s = await istek<{ hareketIdler: number[] }>('yonetici', 'POST', '/stok/cikis',
      { malzemeId: malzeme, konumId: yer.istasyon, miktar: '1', cikisNedeni: 'uretime_sarf', uretimEmriId: await emirKur(), aciklama: null });
    assert.equal(s.durum, 200, JSON.stringify(s.govde));
    const h = s.govde.hareketIdler[0]!;
    assert.equal((await duzelt('eksisiz', h, { eylem: 'miktar', miktar: '0.5' })).durum, 403);
    await kisiEkle('sarfci', ['stok.geri-al', 'stok.cikis']);
    const c = await duzelt('sarfci', h, { eylem: 'miktar', miktar: '0.5' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  });

  test('V5: teslim ucu aynı istek kimliğiyle aynı cevabı verir; ikinci iptal ve gönderim yazılmaz', async () => {
    const t = await yoldaGonder();
    const kimlik = randomUUID();
    const [a, b] = [await teslimDuzelt(t.id, { eylem: 'nereye', konumId: yer.ara }, kimlik), await teslimDuzelt(t.id, { eylem: 'nereye', konumId: yer.ara }, kimlik)];
    assert.deepEqual([a.durum, b.durum], [200, 200], JSON.stringify(b.govde));
    assert.deepEqual(a.govde, b.govde);
    const yeni = await o().vt.sorgu("SELECT id FROM stok_teslim WHERE kaynak_kimligi LIKE '%akis-duzelt-teslim:' || $1::text", [t.id]);
    assert.equal(yeni.length, 1);
  });

  test('V7 (T22): kapanışı tamamlanan emrin yoldaki teslimi Geri çek ve Hedefi düzelt 409', async () => {
    const emir = await emirKur();
    const t = await yoldaGonder(await emirKarti());
    await o().sahip.sorgu(`INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now())
      ON CONFLICT (uretim_emri_id) DO UPDATE SET durum = 'tamam', eski = true, tamamlanma = now()`, [emir]);
    try {
      for (const g of [{ eylem: 'geri_cek' }, { eylem: 'nereye', konumId: yer.ara }]) {
        const c = await teslimDuzelt(t.id, g);
        assert.deepEqual([c.durum, c.govde.mesaj], [409, KAPANIS_KILITLI]);
      }
    } finally {
      await o().sahip.sorgu("UPDATE uretim_emirleri_kapanis SET durum = 'acik', eski = false, tamamlanma = NULL WHERE uretim_emri_id = $1", [emir]);
    }
    assert.equal((await teslimDuzelt(t.id, { eylem: 'geri_cek' })).durum, 200);
  });

  test('V9: akışta olmayan (emirsiz depo -> depo) teslim 409', async () => {
    const t = await yoldaGonder({ hedef: { konumId: yer.depo2 } });
    const c = await teslimDuzelt(t.id, { eylem: 'geri_cek' });
    assert.deepEqual([c.durum, c.govde.mesaj], [409, AKIS_DUZELT_AKISTA_DEGIL]);
  });

  test('V10-V12: Hedefi düzelt aynı hedef, teslimin kaynağı ve listede olmayan yer 400', async () => {
    const t = await yoldaGonder();
    const pasif = await pasifKonum('ORN-PASIF-T');
    for (const [konumId, mesaj] of [[yer.istasyon, AKIS_DUZELT_AYNI_YER], [yer.depo, 'Bu yer teslimin çıktığı yer; Geri çek yeter.'], [pasif, AKIS_DUZELT_YER_YOK], [await fasonYeri('T'), FASONA_ELLE_KAPALI]] as const) {
      const c = await teslimDuzelt(t.id, { eylem: 'nereye', konumId });
      assert.deepEqual([c.durum, c.govde.mesaj], [400, mesaj], String(konumId));
    }
    assert.equal((await o().vt.tek<{ d: string }>('SELECT durum AS d FROM stok_teslim WHERE id = $1', [t.id]))?.d, 'yolda');
    assert.equal((await teslimDuzelt(t.id, { eylem: 'geri_cek' })).durum, 200);
  });

  test('V15-V18: hareket Nereye = kaynak, Nereden = kaynak, Nereden = hedef ve listede olmayan yer 400', async () => {
    const h = await tasi(yer.depo, yer.ara, '1');
    const pasif = await pasifKonum('ORN-PASIF-H');
    for (const [eylem, konumId, mesaj] of [['nereye', yer.depo, AKIS_DUZELT_CIKTIGI_YER], ['nereden', yer.depo, AKIS_DUZELT_AYNI_YER],
      ['nereden', yer.ara, AKIS_DUZELT_CIKTIGI_YER], ['nereye', pasif, AKIS_DUZELT_YER_YOK], ['nereye', await fasonYeri('H'), FASONA_ELLE_KAPALI]] as const) {
      const c = await duzelt('yonetici', h, { eylem, konumId });
      assert.deepEqual([c.durum, c.govde.mesaj], [400, mesaj], `${eylem} ${String(konumId)}`);
    }
    assert.equal(await ters(h), 0);
  });

  test('V19/V27 (U2): statülü ve adımlı taşımanın Nereye düzeltmesi adımı ve hedef statüsünü taşır', async () => {
    const emir = await emirKur();
    const isEmri = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1', [emir]))!.id;
    const statu = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) SELECT stok_kodu, 'OP 20', 'orn-adz-statu-2', '#2F6FDE', 'HM' FROM malzeme_katalog_karti WHERE no = $1 RETURNING id",
      [malzeme]))!.id;
    const parti = (await o().vt.tek<{ p: string | null }>('SELECT parti_id::text AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND miktar >= 1 LIMIT 1', [malzeme, yer.depo]))?.p ?? null;
    const partiId = parti === null ? null : Number(parti);
    assert.equal((await istek('yonetici', 'POST', '/stok/statu-degistir',
      { malzemeId: malzeme, konumId: yer.depo, partiId, kaynakStatuId: null, hedefStatuId: statu, miktar: '1', aciklama: null })).durum, 200);
    const h = await o().vt.tx(async (db) => {
      const id = await sorgular.hareketYaz(db, hareket({
        tur: 'transfer', malzemeId: malzeme, miktar: '1.000', kisiId: kisiler.get('yonetici')!, partiId, partiSecimi: partiId === null ? null : 'kisi',
        kaynakKonumId: yer.depo, hedefKonumId: yer.ara, kaynakStatuId: statu, hedefStatuId: statu, kaynakKaliteDurumu: 'serbest', hedefKaliteDurumu: 'serbest',
        uretimEmriId: emir, isEmriId: isEmri,
      }));
      await bakiyeDegistir(db, { malzemeId: malzeme, konumId: yer.depo, partiId, statuId: statu, kaliteDurumu: 'serbest', fark: -1000n });
      await bakiyeDegistir(db, { malzemeId: malzeme, konumId: yer.ara, partiId, statuId: statu, kaliteDurumu: 'serbest', fark: 1000n });
      return id;
    });
    const c = await duzelt('yonetici', h, { eylem: 'nereye', konumId: yer.istasyon });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const yeni = (await hareketOku(c.govde.hareketIdler[1]!))!;
    assert.deepEqual([yeni.adim, yeni.emir, yeni.statu, yeni.hedef], [isEmri, emir, statu, yer.istasyon]);
    const b = await o().vt.tek<{ m: string }>('SELECT miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [malzeme, yer.istasyon, statu]);
    assert.equal(Number(b?.m), 1);
  });

  test('V25/V26 (U2): emirli teslimin düzeltmesinde yeni teslim emre bağlı kalır (alınmış ve yoldaki)', async () => {
    const emir = await emirKur();
    const alinan = await yoldaGonder(await emirKarti());
    assert.equal((await istek('alici', 'POST', `/stok/teslimler/${String(alinan.id)}/teslim-al`, { surum: alinan.surum, alinan: '1' })).durum, 200);
    const h = (await o().vt.tek<{ id: number }>('SELECT hareket_id AS id FROM stok_teslim WHERE id = $1', [alinan.id]))!.id;
    assert.equal((await duzelt('yonetici', h, { eylem: 'nereye', konumId: yer.ara })).durum, 200);
    const emirOku = async (desen: string) => (await o().vt.sorgu<{ e: number | null }>(
      'SELECT uretim_emri_id AS e FROM stok_teslim WHERE kaynak_kimligi LIKE $1', [desen])).map((x) => x.e);
    assert.deepEqual(await emirOku(`%akis-duzelt:${String(h)}`), [emir]);
    const yolda = await yoldaGonder(await emirKarti());
    assert.equal((await teslimDuzelt(yolda.id, { eylem: 'nereye', konumId: yer.ara })).durum, 200);
    assert.deepEqual(await emirOku(`%akis-duzelt-teslim:${String(yolda.id)}`), [emir]);
  });

  test('V24/V28: Nereden listesi yalnız partinin satırı olan yerler; ters ve doğru hareket "Akıştan düzeltildi: <neden>"', async () => {
    const h = await tasi(yer.depo, yer.ara, '1');
    const bos = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT depo_id, 'ORN-BOS-D', 'depo_zemini', 'ORN boş' FROM stok_konum WHERE id = $1 RETURNING id", [yer.kabul]))!.id;
    const liste = async (eylem: string) => (await istek<{ yerler: { konumId: number }[] }>('yonetici', 'GET', `/stok/akis-duzelt/yerler?tur=hareket&id=${String(h)}&eylem=${eylem}`)).govde.yerler.map((y) => y.konumId);
    const nereden = await liste('nereden');
    const parti = (await o().vt.tek<{ p: string | null }>('SELECT parti_id::text AS p FROM stok_hareketi WHERE id = $1', [h]))?.p ?? null;
    const satirli = new Set((await o().vt.sorgu<{ k: number }>(
      'SELECT konum_id AS k FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NOT DISTINCT FROM $2::bigint AND statu_id IS NULL', [malzeme, parti])).map((x) => x.k));
    assert.ok(nereden.length > 0 && nereden.every((k) => satirli.has(k)), 'nereden yalnız partinin satırı olan yer');
    assert.ok(!nereden.includes(bos));
    assert.ok((await liste('nereye')).includes(bos), 'nereye listesinde boş yer de var');
    const c = await duzelt('yonetici', h, { eylem: 'nereye', konumId: yer.istasyon });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const aciklamalar = await o().vt.sorgu<{ a: string | null }>('SELECT aciklama AS a FROM stok_hareketi WHERE id = ANY($1::bigint[]) ORDER BY id', [c.govde.hareketIdler]);
    assert.deepEqual(aciklamalar.map((x) => x.a), ['Akıştan düzeltildi: ORN yanlış', 'Akıştan düzeltildi: ORN yanlış']);
  });

  test('T22: kapanışı tamamlanan emrin hareketi 409; emirsiz aynı hareket geçer', async () => {
    const emir = await emirKur();
    const s = await istek<{ hareketIdler: number[] }>('yonetici', 'POST', '/stok/cikis',
      { malzemeId: malzeme, konumId: yer.istasyon, miktar: '1', cikisNedeni: 'uretime_sarf', uretimEmriId: emir, aciklama: null });
    assert.equal(s.durum, 200, JSON.stringify(s.govde));
    await o().sahip.sorgu(`INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now())
      ON CONFLICT (uretim_emri_id) DO UPDATE SET durum = 'tamam', eski = true, tamamlanma = now()`, [emir]);
    const k = await duzelt('yonetici', s.govde.hareketIdler[0]!, { eylem: 'miktar', miktar: '0.5' });
    assert.deepEqual([k.durum, k.govde.mesaj], [409, KAPANIS_KILITLI]);
    const emirsiz = await tasi(yer.depo, yer.istasyon, '1');
    assert.equal((await duzelt('yonetici', emirsiz, { eylem: 'miktar', miktar: '0.5' })).durum, 200, 'emirsiz satırda kapanış kilidi yok');
  });
  test('T31 (Risk U4): istekli teslimin düzeltmesi isteği karşılanmış bırakır; malzeme başka yere gittiyse istek açık kalır', async () => {
    const istekAc = async () => {
      const c = await istek<{ istek: { id: number } }>('yonetici', 'POST', '/stok/malzeme-istekleri/ac',
        { malzemeId: malzeme, miktar: '2', istasyonId, uretimEmriId: null, not: null, kaynakKimligi: randomUUID() });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.istek.id;
    };
    const gonder = async (istekId: number) => {
      const t = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder',
        { malzemeId: malzeme, miktar: '2', statuId: null, not: null, kaynakKimligi: randomUUID(), istekId, kaynak: { konumId: yer.depo }, hedef: { istasyonId } });
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      return t.govde.teslim;
    };
    const al = async (t: { id: number; surum: number }) => {
      assert.equal((await istek('alici', 'POST', `/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: '2' })).durum, 200);
      return (await o().vt.tek<{ id: number }>('SELECT hareket_id AS id FROM stok_teslim WHERE id = $1', [t.id]))!.id;
    };
    const durum = async (id: number) => (await o().vt.tek<{ d: string }>('SELECT durum AS d FROM stok_malzeme_istegi WHERE id = $1', [id]))?.d;
    const bagli = async (id: number) => (await o().vt.sorgu<{ d: string }>('SELECT durum AS d FROM stok_teslim WHERE istek_id = $1 ORDER BY id', [id])).map((x) => x.d);

    // Alınmış teslimin miktarı düzeltilir: malzeme istasyonda, istek kapalı kalır; yeni teslim isteğe bağlı.
    const i1 = await istekAc();
    const h1 = await al(await gonder(i1));
    assert.equal(await durum(i1), 'teslim');
    const c1 = await duzelt('yonetici', h1, { eylem: 'miktar', miktar: '2.5' });
    assert.equal(c1.durum, 200, JSON.stringify(c1.govde));
    assert.equal(await durum(i1), 'teslim', 'düzeltme sonrası istek açık değil');
    assert.deepEqual(await bagli(i1), ['iptal', 'teslim']);

    // Taşıma başka yere düzeltilir: istenen istasyona malzeme gitmedi, istek bilerek yeniden açılır.
    const i2 = await istekAc();
    const h2 = await al(await gonder(i2));
    assert.equal((await duzelt('yonetici', h2, { eylem: 'nereye', konumId: yer.ara })).durum, 200);
    assert.equal(await durum(i2), 'acik');
    assert.deepEqual(await bagli(i2), ['iptal']);

    // Yoldaki istekli teslimin hedefi başka yere düzeltilir: istek açık, yolda teslimi yok (depo istasyona yeniden gönderir).
    const i3 = await istekAc();
    const t3 = await gonder(i3);
    assert.equal((await istek('yonetici', 'POST', `/stok/teslimler/${String(t3.id)}/akis-duzelt`, { eylem: 'nereye', konumId: yer.ara, neden: 'ORN yanlış' })).durum, 200);
    assert.equal(await durum(i3), 'acik');
    assert.deepEqual(await bagli(i3), ['iptal']);
  });
});
