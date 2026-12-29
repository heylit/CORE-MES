import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { malzemeIstegiCevabi, teslimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { AcilanKart, MalzemeIstegiCevabi, RefakatPartisiCevabi, SepetCevabi, SepetTeslimEtCevabi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { DEFTER_FARKI_SECIMI } from './sorgular/ortak/sorgular.ts';
import { binde } from './kurallar.ts';
import { bakiyeDegistir } from './servis/ortak.ts';
import { istasyonKonumuBul, okutarakAl } from './servis/teslim.ts';
import { teslimGonder } from './servis/uretim.ts';
import { LOT_AKISI_ESKI_YOL } from './uretim-lotu-kurallar.ts';

// 4706 D2 (KURGU F1-F16): emre bağlı hammadde hangi yoldan verilirse verilsin üretim lotu verişle aynı işlemde doğar ve teslim lotun
// partisiyle gider. Ayar kapalıyken ve eski kartlı emirde numarasız kart yolu değişmez.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama', 'stok.geri-al', 'etiket-merkezi.oku'],
  operator: ['stok.istek'],
};
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }
type Teslimli = TeslimCevabi & Hata;

describe('stok: üretim lotu verişte doğar (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let kabulYeri = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(ad: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [ad]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    kisiler.set(ad, await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kart(tur: 'hammadde' | 'yarimamul' | 'sarf'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['ULV-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ULV-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ulv-dnm-${sira}`, tur, sira, JSON.stringify({ id: `ulv-dnm-${sira}`, com: { ad: `ORN veris ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<number> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`UVM${sira}`, 'ORN merkez']);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`UVS${sira}`, `ORN istasyon ${sira}`, im!.id]))!.id;
  }
  const emir = async (istasyonId: number): Promise<number> =>
    (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-P1', 'ORN parca', 10, $1, $2) RETURNING id", [istasyonId, kisiler.get('yonetici')]))!.id;
  const malKabul = async (malzemeId: number, miktar = '10'): Promise<{ partiId: number; lotNo: string }> => {
    const c = await istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const p = (await o().vt.tek<{ id: number; lot_no: string }>('SELECT id::int, lot_no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [malzemeId]))!;
    return { partiId: p.id, lotNo: p.lot_no };
  };
  const akis = (acik: boolean) => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', $1::jsonb, min(id) FROM kisi
     ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(acik)]);
  const istekAc = async (malzemeId: number, istasyonId: number, uretimEmriId: number | null, miktar: string) => {
    const c = await istek<Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId, miktar, istasyonId, uretimEmriId, not: null, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return malzemeIstegiCevabi.parse(c.govde).istek;
  };
  const istekOku = async (id: number) => malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${id}`)).govde).istek;

  const bakiye = async (malzemeId: number, konumId: number, partiId: number | null): Promise<number> =>
    Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id IS NOT DISTINCT FROM $3',
      [malzemeId, konumId, partiId]))!.m);
  const istasyonKonumu = async (istasyonId: number): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_konum WHERE istasyon_id = $1', [istasyonId]))!.id;
  interface Kart { id: number; lotNo: string | null; partiId: number | null; lotPartisi: number | null }
  const kartlar = (e: number): Promise<Kart[]> => o().vt.sorgu(
    `SELECT r.id::int, r.lot_no AS "lotNo", r.parti_id::int AS "partiId", (SELECT p.id::int FROM stok_parti p WHERE p.refakat_partisi_id = r.id) AS "lotPartisi"
       FROM stok_refakat_partisi r WHERE r.uretim_emri_id = $1 ORDER BY r.id`, [e]);
  const teslimler = (e: number): Promise<{ partiId: number | null; miktar: string; durum: string }[]> =>
    o().vt.sorgu('SELECT parti_id::int AS "partiId", miktar::float8::text AS miktar, durum FROM stok_teslim WHERE uretim_emri_id = $1 ORDER BY id', [e]);
  const emirLotlu = async (id: number): Promise<boolean> =>
    (await o().vt.tek<{ v: boolean }>('SELECT EXISTS (SELECT 1 FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1) AS v', [id]))!.v;
  const defterTutar = async (malzemeId: number): Promise<void> => {
    assert.deepEqual(await o().vt.sorgu(`SELECT * FROM (${DEFTER_FARKI_SECIMI}) f WHERE f.malzeme_id = $1`, [malzemeId]), [], 'defter bakiyeyle aynı');
  };
  async function sahne(miktar = '10') {
    const h = await kart('hammadde');
    const lt = await malKabul(h, miktar);
    const a = await istasyon();
    return { h, lt, a, e: await emir(a) };
  }
  type Sahne = Awaited<ReturnType<typeof sahne>>;
  const gonder = (s: Sahne, miktar: string, ek: Record<string, unknown> = {}) => istek<Teslimli>('depo', 'POST', '/stok/teslimler/gonder', {
    malzemeId: s.h, miktar, statuId: null, kaynak: { konumId: kabulYeri }, hedef: { istasyonId: s.a }, uretimEmriId: s.e, kaynakKimligi: randomUUID(), ...ek,
  });
  const al = (t: TeslimCevabi['teslim'], alinan: string) => istek<Teslimli>('operator', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan });
  // Beklenen: tek numaralı lot doğdu, kaynak LT'den onun partisine geçti, teslim lotun partisiyle yazıldı, gönderene lot no söylendi.
  async function tekLotDogdu(e: number, lt: number, acilan: readonly AcilanKart[] | undefined, durum: string): Promise<Kart> {
    const k = await kartlar(e);
    assert.equal(k.length, 1, JSON.stringify(k));
    assert.match(k[0]!.lotNo ?? '', /^UL-\d{7}$/);
    assert.equal(k[0]!.partiId, lt, 'kaynak lot');
    assert.deepEqual((acilan ?? []).map((x) => [x.id, x.etiket]), [[k[0]!.id, k[0]!.lotNo]]);
    assert.deepEqual((await teslimler(e)).map((t) => [t.partiId, t.durum]), [[k[0]!.lotPartisi, durum]]);
    return k[0]!;
  }
  // Eşzamanlı testler: kilidi tutan bağlantıyı (doğrudan ya da onu bekleyen istek üzerinden) bekleyen oturumlar sayılır. Test şemaları aynı
  // veritabanında olduğundan CI'da öteki dosyaların kilit beklemesi sayılmasın (Windows D6 h kırığı). Tur sınırı yalnız takılmayı keser;
  // koşul gelmezse test düşer (sessizce sırasız koşmaz).
  async function kilitBekleyenler(tutan: Db, en: number): Promise<void> {
    const pid = (await tutan.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
    for (let tur = 0; tur < 6000; tur += 1) {
      const n = Number((await o().vt.tek<{ n: string }>(
        `WITH RECURSIVE b(pid) AS (SELECT $1::int UNION SELECT a.pid FROM pg_stat_activity a JOIN b ON b.pid = ANY(pg_blocking_pids(a.pid)))
         SELECT (count(*) - 1)::text AS n FROM b`, [pid]))!.n);
      if (n >= en) return;
      await new Promise((r) => { setTimeout(r, 10); });
    }
    assert.fail(`${String(en)} işlem kilitte beklemedi.`);
  }


  before(async () => {
    ortam = await testVeritabaniKur('stok_ulot_veris');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator']) await kisiEkle(rol);
    await malKabulAlaniCiz(ortam.vt);
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'KRN-ULV', 'karantina' FROM stok_konum WHERE kod = 'KABUL'");
    kabulYeri = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    await akis(true);
  });
  after(async () => { await ortam?.kaldir(); });

  test('F1, F2, F16: depodan emre verilen hammadde lotla gider; ikinci veriş de lot doğurur, reddedilmez', async () => {
    const s = await sahne();
    const c = await gonder(s, '4');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const ul = await tekLotDogdu(s.e, s.lt.partiId, c.govde.acilanKartlar, 'yolda');
    assert.equal(await emirLotlu(s.e), true, 'emir ilk verişte akışa girer');
    assert.deepEqual([await bakiye(s.h, kabulYeri, s.lt.partiId), await bakiye(s.h, kabulYeri, ul.lotPartisi)], [6, 4]);
    assert.equal((await al(c.govde.teslim, '4')).durum, 200);
    assert.equal(await bakiye(s.h, await istasyonKonumu(s.a), ul.lotPartisi), 4, 'istasyonda lotun partisi');
    const iki = await gonder(s, '3');
    assert.equal(iki.durum, 200, JSON.stringify(iki.govde));
    const k = await kartlar(s.e);
    assert.equal(k.length, 2);
    assert.ok(k.every((x) => x.lotNo !== null) && k[0]!.lotNo !== k[1]!.lotNo, 'ayrı numaralı iki lot');
    await defterTutar(s.h);
  });

  test('F3, F15: istek karşılama; istek alınınca kapanır, hazırlandı durumunda kalmaz', async () => {
    const s = await sahne();
    const i = await istekAc(s.h, s.a, s.e, '4');
    const c = await istek<Teslimli>('depo', 'POST', `/stok/malzeme-istekleri/${i.id}/lotlarla-gonder`, {
      parcalar: [{ konumId: kabulYeri, partiId: s.lt.partiId, miktar: '4', okutuldu: true }], kaynakKimligi: randomUUID(),
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await tekLotDogdu(s.e, s.lt.partiId, c.govde.acilanKartlar, 'yolda');
    assert.notEqual((await istekOku(i.id)).durum, 'hazirlandi');
    assert.equal((await al(c.govde.teslim, '4')).durum, 200);
    const son = await istekOku(i.id);
    assert.deepEqual([son.durum, son.karsilanan], ['teslim', '4.000']);
    await defterTutar(s.h);
  });

  test('F3: istasyonsuz isteğin kişiye teslimi lotla; sonraki kısmi veriş lotu böler', async () => {
    const s = await sahne();
    const ac = await istek<Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: s.h, miktar: '4', istasyonId: null, uretimEmriId: s.e, not: null, kaynakKimligi: randomUUID() });
    assert.equal(ac.durum, 200, JSON.stringify(ac.govde));
    const i = malzemeIstegiCevabi.parse(ac.govde).istek;
    const c = await istek<MalzemeIstegiCevabi & Hata>('depo', 'POST', `/stok/malzeme-istekleri/${i.id}/teslim-et`, {
      surum: i.surum, karsilanan: '4', kaynakKonumId: kabulYeri, partiId: s.lt.partiId, istasyonId: s.a,
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const k = await kartlar(s.e);
    assert.deepEqual([k.length, k[0]!.partiId, (c.govde.acilanKartlar ?? []).map((x) => x.etiket)], [1, s.lt.partiId, [k[0]!.lotNo]]);
    assert.equal(await bakiye(s.h, await istasyonKonumu(s.a), k[0]!.lotPartisi), 4);
    await defterTutar(s.h);
  });

  test('F3: istasyondaki emirsiz hammadde okutarak alınınca ve istasyon isteği kabul edilince lotla gelir', async () => {
    const s = await sahne();
    const emirsiz = await gonder(s, '8', { uretimEmriId: null, birak: true });
    assert.equal(emirsiz.durum, 200, JSON.stringify(emirsiz.govde));
    assert.deepEqual([await emirLotlu(s.e), (await kartlar(s.e)).length], [false, 0], 'emirsiz veriş lot doğurmaz');
    const b = await istasyon();
    const kaynak = await istasyonKonumu(s.a);
    const yerKodu = (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [kaynak]))!.kod;
    const govde = { kod: String(s.h), yerKodu, istasyonId: b, partiId: s.lt.partiId, statuId: null, miktar: '3', uretimEmriId: s.e, kaynakKimligi: randomUUID() };
    const c = await istek<Teslimli>('operator', 'POST', '/stok/teslim-kutusu/okutarak-al', govde);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const ul = await tekLotDogdu(s.e, s.lt.partiId, c.govde.acilanKartlar, 'teslim');
    assert.deepEqual([await bakiye(s.h, kaynak, s.lt.partiId), await bakiye(s.h, await istasyonKonumu(b), ul.lotPartisi)], [5, 3]);

    const e2 = await emir(b);
    const ac = await istek<Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: s.h, miktar: '2', istasyonId: b, uretimEmriId: e2, kaynakIstasyonId: s.a, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(ac.durum, 200, JSON.stringify(ac.govde));
    const i = malzemeIstegiCevabi.parse(ac.govde).istek;
    const kabul = await istek<MalzemeIstegiCevabi & Hata>('depo', 'POST', `/stok/malzeme-istekleri/${i.id}/kabul-et`, {
      surum: i.surum, miktar: '2', partiId: s.lt.partiId, kaynakKimligi: randomUUID(),
    });
    assert.equal(kabul.durum, 200, JSON.stringify(kabul.govde));
    await tekLotDogdu(e2, s.lt.partiId, kabul.govde.acilanKartlar, 'yolda');
    await defterTutar(s.h);
  });

  test('F3, F6: sepette aynı gözden iki emrin lotu iki ayrı satırdır ve ikisi de gider', async () => {
    const s = await sahne();
    const e2 = await emir(s.a);
    const satirIdler: number[] = [];
    for (const [e, miktar] of [[s.e, '3'], [e2, '4']] as const) {
      const ekle = await istek<SepetCevabi & Hata>('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: s.h, miktar, kaynakKonumId: kabulYeri, partiId: s.lt.partiId, hedef: { istasyonId: s.a } });
      assert.equal(ekle.durum, 200, JSON.stringify(ekle.govde));
      const satir = ekle.govde.satirlar.find((x) => x.partiId === s.lt.partiId)!;
      satirIdler.push(satir.id);
      const d = await istek<RefakatPartisiCevabi & Hata>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, sepetSatirId: satir.id });
      assert.equal(d.durum, 200, JSON.stringify(d.govde));
    }
    assert.equal(new Set(satirIdler).size, 2, 'ikinci emir birincinin satırına eklenmez');
    const c = await istek<SepetTeslimEtCevabi & Hata>('depo', 'POST', '/stok/sepet/gonder', { satirlar: satirIdler.map((satirId) => ({ satirId })), kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.teslimler.length, c.govde.kalanlar], [2, []]);
    for (const [e, miktar] of [[s.e, '3'], [e2, '4']] as const) {
      const k = await kartlar(e);
      assert.equal(k.length, 1, 'emrin tek lotu');
      assert.deepEqual((await teslimler(e)).map((t) => [t.partiId, t.miktar]), [[k[0]!.lotPartisi, miktar]]);
    }
    assert.equal(await bakiye(s.h, kabulYeri, s.lt.partiId), 3);
    await defterTutar(s.h);
  });

  test('5459: müşterinin malı müşterisi olmayan işin lotuna ayrılmaz; bizim malımız ayrılır', async () => {
    const s = await sahne();
    const ekle = await istek<SepetCevabi & Hata>('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: s.h, miktar: '3', kaynakKonumId: kabulYeri, partiId: s.lt.partiId, hedef: { istasyonId: s.a } });
    assert.equal(ekle.durum, 200, JSON.stringify(ekle.govde));
    const sepetSatirId = ekle.govde.satirlar.find((x) => x.partiId === s.lt.partiId)!.id;
    const ayir = () => istek<RefakatPartisiCevabi & Hata>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: s.e, sepetSatirId });
    const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) SELECT 'ORN Müşteri 5459', 'musteri', min(id) FROM kisi RETURNING id"))!.id;
    const sahibi = (f: number | null) => o().sahip.sorgu(
      `UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', '{"tedarik": ["Müşteri malzemesi"]}') WHERE no = $1`, [s.h, f]);
    await sahibi(firma);
    const ret = await ayir();
    assert.deepEqual([ret.durum, /işinin müşterisi yok/.test(ret.govde.mesaj)], [409, true], JSON.stringify(ret.govde));
    assert.deepEqual(await kartlar(s.e), []);
    await sahibi(null);
    assert.equal((await ayir()).durum, 200);
  });

  test('F6: sepetten emre ayırma yalnız serbest ve başka emre ayrılmamış stoktan yapılır', async () => {
    const sepette = async (s: Sahne) => {
      const ekle = await istek<SepetCevabi & Hata>('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: s.h, miktar: '5', kaynakKonumId: kabulYeri, partiId: s.lt.partiId, hedef: { istasyonId: s.a } });
      assert.equal(ekle.durum, 200, JSON.stringify(ekle.govde));
      return ekle.govde.satirlar.find((x) => x.partiId === s.lt.partiId)!.id;
    };
    const ayir = (s: Sahne, sepetSatirId: number) => istek<RefakatPartisiCevabi & Hata>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: s.e, sepetSatirId });
    const yolda = await sahne();
    const satir1 = await sepette(yolda);
    assert.equal((await gonder(yolda, '7', { uretimEmriId: null })).durum, 200, 'emirsiz 7 yolda');
    const c1 = await ayir(yolda, satir1);
    assert.equal(c1.durum, 400, JSON.stringify(c1.govde));
    assert.match(c1.govde.mesaj, /ayrılamaz/);
    const ayrilmis = await sahne();
    const satir2 = await sepette(ayrilmis);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 8)', [ayrilmis.h, await emir(ayrilmis.a)]);
    const c2 = await ayir(ayrilmis, satir2);
    assert.equal(c2.durum, 400, JSON.stringify(c2.govde));
    assert.match(c2.govde.mesaj, /başka emirlere ayrılmamış 2 var/);
    for (const s of [yolda, ayrilmis]) assert.deepEqual([(await kartlar(s.e)).length, await bakiye(s.h, kabulYeri, s.lt.partiId)], [0, 10], 'lot doğmaz, stok yerinde');
  });

  test('F5, F11: rafta kalan lotun bütünü kişiye bölünmeden gider; istekle bölünen gönderimde emrin kendi lotu önce verilir', async () => {
    const reddedilen = async (s: Sahne, miktar: string): Promise<Kart> => {
      const c = await gonder(s, miktar);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal((await istek('operator', 'POST', `/stok/teslimler/${c.govde.teslim.id}/reddet`, { surum: c.govde.teslim.surum, neden: 'ORN' })).durum, 200);
      return (await kartlar(s.e))[0]!;
    };
    const s = await sahne();
    const ul = await reddedilen(s, '4');
    const ac = await istek<Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: s.h, miktar: '4', istasyonId: null, uretimEmriId: s.e, not: null, kaynakKimligi: randomUUID() });
    const i = malzemeIstegiCevabi.parse(ac.govde).istek;
    const c = await istek<MalzemeIstegiCevabi & Hata>('depo', 'POST', `/stok/malzeme-istekleri/${i.id}/teslim-et`, { surum: i.surum, karsilanan: '4', kaynakKonumId: kabulYeri, partiId: ul.lotPartisi, istasyonId: s.a });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([(await kartlar(s.e)).map((k) => k.id), c.govde.acilanKartlar], [[ul.id], undefined], 'yeni lot doğmaz');
    assert.equal(await bakiye(s.h, await istasyonKonumu(s.a), ul.lotPartisi), 4);
    await defterTutar(s.h);

    const s2 = await sahne('4');
    const kendi = await reddedilen(s2, '2');
    const lt2 = await malKabul(s2.h, '5');
    const i2 = await istekAc(s2.h, s2.a, s2.e, '5');
    const g = await gonder(s2, '5', { uretimEmriId: undefined, istekId: i2.id });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const k = await kartlar(s2.e);
    assert.deepEqual(k.map((x) => x.partiId), [s2.lt.partiId, s2.lt.partiId, lt2.partiId]);
    assert.deepEqual((await teslimler(s2.e)).filter((t) => t.durum === 'yolda').map((t) => [t.partiId, t.miktar]), [[kendi.lotPartisi, '2'], [k[1]!.lotPartisi, '2'], [k[2]!.lotPartisi, '1']]);
    await defterTutar(s2.h);
  });

  test('F12 eşzamanlı: aynı okutma iki kez gelirse ikincisi birincinin teslimini döner; tek lot, tek teslim', async () => {
    const s = await sahne();
    assert.equal((await gonder(s, '8', { uretimEmriId: null, birak: true })).durum, 200);
    const b = await istasyon();
    await o().vt.tx((d) => istasyonKonumuBul(d, b, 'hedef'));
    const kaynak = await istasyonKonumu(s.a);
    const yerKodu = (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [kaynak]))!.kod;
    const govde = { kod: String(s.h), yerKodu, istasyonId: b, partiId: s.lt.partiId, statuId: null, miktar: '3', uretimEmriId: s.e, kaynakKimligi: randomUUID() };
    const operator: Kullanici = { id: kisiler.get('operator')!, ad: 'Deneme operator', islemler: ROL_ISLEMLERI.operator as Kullanici['islemler'] };
    let ikinci: Promise<Cevap<Teslimli>> | undefined;
    const ilk = await o().vt.tx(async (d) => {
      const c = await okutarakAl(d, operator, govde);
      ikinci = istek<Teslimli>('operator', 'POST', '/stok/teslim-kutusu/okutarak-al', govde);
      await kilitBekleyenler(d, 1);
      return c.teslim;
    });
    const c = await ikinci!;
    assert.deepEqual([c.durum, c.govde.teslim.id], [200, ilk.id], JSON.stringify(c.govde));
    assert.deepEqual([(await kartlar(s.e)).length, (await teslimler(s.e)).length, await bakiye(s.h, kaynak, s.lt.partiId)], [1, 1, 5]);
    await defterTutar(s.h);
  });

  test('F4: miktar iki partiye bölününce her parti kendi lotunu doğurur; başka emrin hazırlanmış lotu dağıtıma girmez', async () => {
    const s = await sahne('4');
    const lt2 = await malKabul(s.h, '5');
    const oteki = await emir(s.a);
    const red = await gonder({ ...s, e: oteki }, '2', { partiId: s.lt.partiId });
    assert.equal(red.durum, 200, JSON.stringify(red.govde));
    const [baskasi] = await kartlar(oteki);
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${red.govde.teslim.id}/reddet`, { surum: red.govde.teslim.surum, neden: 'ORN' })).durum, 200);
    const c = await gonder(s, '7');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const k = await kartlar(s.e);
    assert.deepEqual(k.map((x) => x.partiId), [s.lt.partiId, lt2.partiId]);
    assert.deepEqual((await teslimler(s.e)).map((t) => [t.partiId, t.miktar]), [[k[0]!.lotPartisi, '2'], [k[1]!.lotPartisi, '5']]);
    assert.equal(await bakiye(s.h, kabulYeri, baskasi!.lotPartisi), 2, 'öteki emrin lotu yerinde');
    assert.equal((await gonder(s, '1')).durum, 400, 'kalan yalnız öteki emrin lotu');
    await defterTutar(s.h);
  });

  test('F5, F11: reddedilen verişin lotu rafta emrin kalır; pencere yalnız o emre önerir, kartsız seçilince aynı lotla gider, bir kısmı bölünür', async () => {
    const s = await sahne();
    const ilk = await gonder(s, '4');
    const ul = (await kartlar(s.e))[0]!;
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${ilk.govde.teslim.id}/reddet`, { surum: ilk.govde.teslim.surum, neden: 'ORN' })).durum, 200);
    assert.equal(await bakiye(s.h, kabulYeri, ul.lotPartisi), 4);
    const oneri = async (e?: number) => teslimLotlariCevabi.parse(
      (await istek('depo', 'GET', `/stok/malzemeler/${s.h}/teslim-lotlari?miktar=2${e === undefined ? '' : `&uretimEmriId=${e}`}`)).govde).lotlar.map((x) => x.partiId);
    const baska = await emir(s.a);
    assert.ok((await oneri(s.e)).includes(ul.lotPartisi));
    assert.deepEqual([await oneri(baska), await oneri()], [[s.lt.partiId], [s.lt.partiId]]);
    const sorulan = await gonder({ ...s, e: baska }, '1', { partiId: ul.lotPartisi });
    assert.deepEqual([sorulan.durum, (sorulan.govde as { kod?: string }).kod], [409, 'ONAY_GEREKLI'], 'başka emre sorulmadan gönderilmez');
    const parca = await gonder(s, '1', { partiId: ul.lotPartisi });
    assert.equal(parca.durum, 200, JSON.stringify(parca.govde));
    const bolunmus = await kartlar(s.e);
    assert.deepEqual(bolunmus.map((x) => x.lotNo), [ul.lotNo, `${ul.lotNo}-A`]);
    const kalan = await gonder(s, '3', { partiId: ul.lotPartisi });
    assert.equal(kalan.durum, 200, JSON.stringify(kalan.govde));
    assert.equal((await kartlar(s.e)).length, 2, 'bütün giden lot yeni lot doğurmaz');
    assert.deepEqual((await teslimler(s.e)).map((t) => t.partiId), [ul.lotPartisi, bolunmus[1]!.lotPartisi, ul.lotPartisi]);
    await defterTutar(s.h);
  });

  test('F7, F8: ayar kapalıyken ve eski kartlı emirde numarasız kart; akıştaki emir ayar kapansa da lotlu kalır', async () => {
    const lotlu = await sahne();
    assert.equal((await gonder(lotlu, '2')).durum, 200);
    const eski = await sahne();
    await akis(false);
    try {
      assert.equal((await gonder(eski, '2')).durum, 200);
      assert.deepEqual((await kartlar(eski.e)).map((k) => k.lotNo), [null]);
      assert.equal((await gonder(lotlu, '2')).durum, 200);
      assert.ok((await kartlar(lotlu.e)).every((k) => k.lotNo !== null));
      assert.equal((await kartlar(lotlu.e)).length, 2);
    } finally {
      await akis(true);
    }
    assert.equal((await gonder(eski, '2')).durum, 200);
    assert.deepEqual([(await kartlar(eski.e)).map((k) => k.lotNo), await emirLotlu(eski.e)], [[null], false], 'eski kartlı emir eski akışla biter');
  });

  test('F9: sarf malzemesi kartsız gider ve emri eski akışta bırakmaz; karar bekleyen hammadde lotlu emre verilmez', async () => {
    const s = await sahne();
    const sarf = await kart('sarf');
    await malKabul(sarf, '5');
    const c = await gonder({ ...s, h: sarf }, '1');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([(await kartlar(s.e)).length, await emirLotlu(s.e)], [0, false]);
    assert.equal((await gonder(s, '2')).durum, 200);
    assert.equal(await emirLotlu(s.e), true, 'sonraki hammadde lotla');
    assert.equal((await gonder({ ...s, h: sarf }, '1')).durum, 200, 'lotlu emre sarf verilir');
    assert.equal((await kartlar(s.e)).length, 1);
    const kart2 = await istek<Hata>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: s.e, partiId: s.lt.partiId });
    assert.deepEqual([kart2.durum, kart2.govde.mesaj], [400, LOT_AKISI_ESKI_YOL], 'numarasız kart elle de açılmaz');

    // Giriş kalite kontrolü süren hammadde karar bekler: lotu doğamaz, eski kartla da gitmez.
    await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = true WHERE no = $1', [s.h]);
    const bekleyen = await malKabul(s.h, '6');
    const yer = (await o().vt.tek<{ konumId: number; kalite: string }>('SELECT konum_id::int AS "konumId", kalite_durumu AS kalite FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0', [bekleyen.partiId]))!;
    assert.equal(yer.kalite, 'karar_bekliyor');
    const once = await teslimler(s.e);
    const c2 = await gonder(s, '2', { partiId: bekleyen.partiId, kaynak: { konumId: yer.konumId }, kaliteDurumu: 'karar_bekliyor' });
    assert.deepEqual([c2.durum, c2.govde.mesaj], [400, 'Kararı bekleyen malzeme bu işe verilemez; önce kalite kararı verilsin.'], JSON.stringify(c2.govde));
    assert.deepEqual([(await kartlar(s.e)).length, await teslimler(s.e), await bakiye(s.h, yer.konumId, bekleyen.partiId)], [1, once, 6]);
  });

  // Mal kabul dışı stok (lotsuz, statülü ya da bir emrin çıktısı): hareketi ve bakiyesiyle birlikte yazılır, defter tutar.
  const stokKoy = (g: { malzemeId: number; partiId: number | null; statuId: number | null; miktar: string }) => o().vt.tx(async (db) => {
    await db.sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $3) RETURNING id),
         g AS (INSERT INTO stok_hareketi (tur, malzeme_id, hedef_konum_id, miktar, kisi_id, giris_kaynagi, parti_id, parti_secimi, hedef_statu_id)
               VALUES ('giris', $1, $2, $4, $3, 'mal_kabul', $5, CASE WHEN $5::bigint IS NULL THEN NULL ELSE 'kisi' END, $6) RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT g.id, f.id FROM g, f`, [g.malzemeId, kabulYeri, kisiler.get('yonetici'), g.miktar, g.partiId, g.statuId]);
    await bakiyeDegistir(db, { malzemeId: g.malzemeId, konumId: kabulYeri, partiId: g.partiId, statuId: g.statuId, kaliteDurumu: 'serbest', fark: binde(g.miktar), ilkGiris: '2026-12-01T08:00:00.000Z' });
  });

  test('F9: kapanmış emre hammadde verilmez; başka emrin çıktısı ve lotsuz adım çıktısı lot doğurmadan, kartsız gider', async () => {
    for (const durum of ["durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 10", "durum = 'iptal', iptal = now()"]) {
      const s = await sahne();
      await o().sahip.sorgu(`UPDATE uretim_emri SET ${durum} WHERE id = $1`, [s.e]);
      const c = await gonder(s, '2');
      assert.equal(c.durum, 400, `${durum}: ${JSON.stringify(c.govde)}`);
      assert.deepEqual([(await kartlar(s.e)).length, await emirLotlu(s.e), await teslimler(s.e)], [0, false, []], durum);
      const ym = await kart('yarimamul');
      const lt = await malKabul(ym);
      const c2 = await gonder({ ...s, h: ym }, '2', { partiId: lt.partiId });
      assert.equal(c2.durum, 200, `${durum}: ${JSON.stringify(c2.govde)}`);
      assert.deepEqual([(await kartlar(s.e)).length, await emirLotlu(s.e), (await teslimler(s.e)).map((t) => t.partiId)], [0, false, [lt.partiId]], `${durum}: yarı mamul lot doğurmadan gider`);
    }

    const s = await sahne();
    assert.equal((await gonder(s, '2')).durum, 200);
    const [ul] = await kartlar(s.e);
    const ym = await kart('yarimamul');
    const altEmir = await emir(s.a);
    const cikti = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no, uretim_emri_id) VALUES ($1, $2, 'ORN-CIKTI-1', $3) RETURNING id::int", [ym, kisiler.get('depo'), altEmir]))!.id;
    await stokKoy({ malzemeId: ym, partiId: cikti, statuId: null, miktar: '3' });
    const alt = await gonder({ ...s, h: ym }, '3', { partiId: cikti });
    assert.equal(alt.durum, 200, JSON.stringify(alt.govde));

    const statu = (await o().sahip.tek<{ id: number }>("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', 'ulv-1', '#2F6FDE', 'HM') RETURNING id", []))!.id;
    await stokKoy({ malzemeId: s.h, partiId: null, statuId: statu, miktar: '1' });
    const parca = await gonder(s, '1', { partiId: null, statuId: statu });
    assert.equal(parca.durum, 200, JSON.stringify(parca.govde));
    assert.deepEqual([(await kartlar(s.e)).map((k) => k.id), alt.govde.acilanKartlar, parca.govde.acilanKartlar], [[ul!.id], undefined, undefined]);
    assert.deepEqual((await teslimler(s.e)).map((t) => t.partiId), [ul!.lotPartisi, cikti, null]);
    await defterTutar(s.h);
  });

  test('F10: lotsuz bakiyeden verişte lot doğar, malzeme lotsuz gider; kaynak uydurulmaz', async () => {
    const h = await kart('hammadde');
    await stokKoy({ malzemeId: h, partiId: null, statuId: null, miktar: '5' });
    const a = await istasyon();
    const e = await emir(a);
    const c = await gonder({ h, a, e, lt: { partiId: 0, lotNo: '' } }, '3');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const k = await kartlar(e);
    assert.deepEqual([k.length, k[0]!.lotNo !== null, k[0]!.partiId, k[0]!.lotPartisi], [1, true, null, null]);
    assert.deepEqual((await teslimler(e)).map((t) => t.partiId), [null]);
    await defterTutar(h);
  });

  // Emir akışa ilk kez bu verişle giriyorsa işaret satırı da sıralar; işaretli emirde sırayı yalnız emir kilidi tutar.
  for (const isaretli of [false, true]) test(`F12 eşzamanlı (emir akışta: ${isaretli ? 'evet' : 'hayır'}): aynı gönderim iki kez gelir ya da iki kişi aynı partiyi verir; tek lot, yetim lot yok`, async () => {
    const s = await sahne('4');
    if (isaretli) await o().sahip.sorgu('INSERT INTO stok_uretim_lotu_emri (uretim_emri_id, kisi_id) VALUES ($1, $2)', [s.e, kisiler.get('depo')]);
    await o().vt.tx((d) => istasyonKonumuBul(d, s.a, 'hedef'));
    const depocu: Kullanici = { id: kisiler.get('depo')!, ad: 'Deneme depo', islemler: ROL_ISLEMLERI.depo as Kullanici['islemler'] };
    const g = { malzemeId: s.h, miktar: '4', statuId: null, kaynak: { konumId: kabulYeri }, hedef: { istasyonId: s.a }, uretimEmriId: s.e, kaynakKimligi: randomUUID() };
    let ayni: Promise<Cevap<Teslimli>> | undefined, oteki: Promise<Cevap<Teslimli>> | undefined;
    const ilk = await o().vt.tx(async (d) => {
      const c = await teslimGonder(d, depocu, g);
      ayni = istek<Teslimli>('depo', 'POST', '/stok/teslimler/gonder', g);
      oteki = gonder(s, '4');
      await kilitBekleyenler(d, 2);
      return c.teslim;
    });
    const a = await ayni!, b = await oteki!;
    assert.deepEqual([a.durum, a.govde.teslim.id], [200, ilk.id], JSON.stringify(a.govde));
    assert.equal(b.durum, 400, JSON.stringify(b.govde));
    assert.equal((await kartlar(s.e)).length, 1);
    assert.equal((await teslimler(s.e)).length, 1);
    await defterTutar(s.h);
  });

  test('F13: teslim yazılamazsa lot, devir ve emrin akış işareti birlikte geri döner', async () => {
    const s = await sahne();
    await o().sahip.sorgu(`CREATE FUNCTION orn_teslim_red() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ORN teslim yazılamadı'; END $$`);
    await o().sahip.sorgu('CREATE TRIGGER orn_teslim_red BEFORE INSERT ON stok_teslim FOR EACH ROW EXECUTE FUNCTION orn_teslim_red()');
    try {
      assert.equal((await gonder(s, '4')).durum, 500);
    } finally {
      await o().sahip.sorgu('DROP TRIGGER orn_teslim_red ON stok_teslim');
      await o().sahip.sorgu('DROP FUNCTION orn_teslim_red()');
    }
    assert.deepEqual([(await kartlar(s.e)).length, await emirLotlu(s.e), await bakiye(s.h, kabulYeri, s.lt.partiId)], [0, false, 10]);
    await defterTutar(s.h);
  });

  test('F14: emrin rezervesi verişte ve teslim alınınca değişmez (5568)', async () => {
    const s = await sahne();
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 6)', [s.h, s.e]);
    const rezerve = async () => Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2', [s.h, s.e]))!.m);
    const c = await gonder(s, '4');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await rezerve(), 6);
    assert.equal((await al(c.govde.teslim, '4')).durum, 200);
    assert.equal(await rezerve(), 6);
  });
});
