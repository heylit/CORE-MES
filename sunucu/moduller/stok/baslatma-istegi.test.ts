import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { isMalzemeleriCevabi, type UretimHazirligiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { adimKalanIhtiyaci, baslatmaEksikleri, havuzAkisi, havuzGeriPayi, havuzPayi, istasyondanBeklenen, tasinanMahsubu } from './kurallar.ts';
import { adimStatusuCozucusuKaydet, elleVerilenleriOku, hurdaSayimiYansit, istasyonKonumuBul, uretimGirdiUyarisi, uretimSayimiYansit } from './servis.ts';
import { isEmriMalzemeHazirliklari } from './disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 2522 a: elle sarf edilen taşınan statü zincirinin dışında kalır.
// B-2501-3 (2493-10): adım başlarken açılan depo isteği emrin kalan ihtiyacıdır: kopyanın fire payı eklenir, emre verilmiş sarf düşülür.
// Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama'], operator: ['stok.istek'] };

describe('adım kalan ihtiyacı (saf, B-2501-3)', () => {
  test('brüt kopyadan; verilen önce önceki adımın brütüne, artanı bu adıma düşülür; eksiye inmez; binde yukarı yuvarlanır', () => {
    const ihtiyac = [{ malzemeNo: 1, opNo: 10, brut: '102.0000' }, { malzemeNo: 2, opNo: 10, brut: '0.0005' }, { malzemeNo: 1, opNo: 20, brut: '50.0000' }];
    assert.deepEqual([...adimKalanIhtiyaci(ihtiyac, 10, new Map([[1, 40000n]]))], [[1, 62000n], [2, 1n]]);
    assert.deepEqual([...adimKalanIhtiyaci(ihtiyac, 20, new Map([[1, 120000n]]))], [[1, 32000n]], '102 OP 10a, 18 OP 20ye');
    assert.deepEqual([...adimKalanIhtiyaci(ihtiyac, 20, new Map([[1, 200000n]]))], [[1, 0n]]);
    assert.deepEqual([...adimKalanIhtiyaci(ihtiyac, 30, new Map())], []);
  });
  test('kalan verilince istek ondan açılır; kalanı olmayan malzemede adet x miktar; bir adetlik varsa istek yok', () => {
    const girdiler = [{ malzemeNo: 1, miktar: '1' }, { malzemeNo: 2, miktar: '2' }];
    assert.deepEqual(baslatmaEksikleri(girdiler, new Map(), 100000n, new Map([[1, 62000n]])).map((e) => [e.malzemeId, e.istenecek]), [[1, 62000n], [2, 200000n]]);
    assert.deepEqual(baslatmaEksikleri(girdiler, new Map([[1, 1000n], [2, 2000n]]), 100000n, new Map([[1, 62000n]])), []);
  });
  test('2522 a: taşınan mahsubu: tek sayımda elle verilen kadar; parça parça sayımda elle verilen sona sayılır; elle yoksa ya da ihtiyaç bilinmiyorsa yok', () => {
    const m = (istenen: bigint, elle: bigint, oncekiTasinan: bigint, ihtiyac: bigint | null = 6000n) => tasinanMahsubu({ istenen, elle, oncekiTasinan, ihtiyac });
    assert.deepEqual([m(6000n, 4000n, 0n), m(6000n, 6000n, 0n), m(3000n, 4000n, 0n), m(3000n, 4000n, 3000n)], [4000n, 6000n, 1000n, 3000n]);
    assert.deepEqual([m(6000n, 0n, 0n), m(6000n, 4000n, 0n, null)], [0n, 0n]);
  });
});

describe('4235 elle sarf havuzu (saf)', () => {
  const k = 1000n;
  test('ileri: önce kota, sonra elle verilen, artan gerçek stoktan; sayım sırası toplamı değiştirmez', () => {
    const p = (q: bigint, cekilen: bigint, sayilanOnce: bigint, kota = 6n * k, elleGecen = 4n * k) => havuzPayi({ q, kota, cekilen, elleGecen, sayilanOnce });
    // Hurda önce (2), sonra sağlam 8: 2 al; 4 al + 4 mahsup. Sağlam önce 8, sonra hurda 2: 6 al + 2 mahsup; 2 mahsup.
    assert.deepEqual([p(2n * k, 0n, 0n), p(8n * k, 2n * k, 2n * k)], [0n, 4n * k]);
    assert.deepEqual([p(8n * k, 0n, 0n), p(2n * k, 6n * k, 8n * k)], [2n * k, 2n * k]);
    assert.equal(p(10n * k, 2n * k, 2n * k), 4n * k, 'ihtiyaç üstü: 4 al + 4 mahsup + 2 fazla (reddedilmez)');
    assert.equal(p(2n * k, 6n * k, 10n * k), 0n, 'elle verilen bitti: mahsup yok');
    assert.equal(p(3n * k, 0n, 0n, 6n * k, 0n), 0n, 'elle verilen yoksa mahsup yok');
  });
  test('geri: önce fazla, sonra mahsup, sonra kota payı', () => {
    const g = (q: bigint, cekilen: bigint, sayilanOnce: bigint) => havuzGeriPayi({ q, kota: 6n * k, cekilen, sayilanOnce });
    assert.equal(g(2n * k, 8n * k, 12n * k), 0n, 'çekilen kotayı 2 aşmış: 2 fazla geri verilir');
    assert.equal(g(2n * k, 6n * k, 8n * k), 2n * k, '6 al + 2 mahsup: son 2 mahsuptur, hammadde dönmez');
    assert.equal(g(6n * k, 6n * k, 6n * k), 0n, 'mahsup kalmadı: 6 geri verilir');
  });
  test('havuz akışı: üst havuzdan gelen giren, öteki yönler çekilen; elle ayrı', () => {
    const a = (tur: 'transfer' | 'cikis', kaynakStatuId: number | null, hedefStatuId: number | null, miktar: bigint, elle = false) => ({ tur, kaynakStatuId, hedefStatuId, elle, miktar });
    const akis = [a('cikis', null, null, 4n, true), a('cikis', null, null, 2n), a('transfer', null, 10, 6n), a('transfer', 10, null, 1n), a('transfer', 10, 20, 3n), a('cikis', 10, null, 1n)];
    assert.deepEqual(havuzAkisi(akis, null), { giren: 0n, cekilen: 7n, elle: 4n });
    assert.deepEqual(havuzAkisi(akis, 10, null), { giren: 5n, cekilen: 4n, elle: 4n });
  });
});

describe('stok: adım başı depo isteğinin miktarı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let projeId = 0;
  let sira = 0;
  // Emrin kaynak rotası gerçek bir revizyondur; ürün başına bir kez, iptal durumunda açılır.
  const revizyonlar = new Map<number, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function giris(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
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
    await giris(ad);
  }
  async function kart(tur: 'hammadde' | 'yarimamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['BIS-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'BIS-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`bis-dnm-${sira}`, tur, sira, JSON.stringify({ id: `bis-dnm-${sira}`, com: { ad: `İstek deneme ${sira}`, birim: 'kg' } }), kisiler.get('yonetici')],
    ))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`BIM${sira}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`BIS${sira}`, `Deneme istasyon ${sira}`, im!.id]);
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist!.id]);
    const makine = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`BM-${ist!.id}`, 'Tezgah', ist!.id]);
    return { id: ist!.id, makine: makine!.id };
  }
  // İki adımlı emir; OP 10'un bileşeni adet başına 1 kg, kopyada fire payıyla.
  async function emir(ym: number, hm: number, a: number, b: number, adet: number, fireYuzde: string, ek: { op10?: number; op20?: number } = {}): Promise<number> {
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`BIS${String(++sira)}`]))!.id;
    const adim = (s: number, makine: number, bilesenler: { malzemeNo: number; miktar: string; fireYuzde?: string }[]): IsEmriGirdisi => ({
      sira: s, opNo: s * 10, ad: `Adım ${s}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    const rev = revizyonlar.get(ym) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       SELECT $1, 'yarimamul', 'ZZ', 'iptal', p.id, p.id, now() FROM (SELECT min(id) AS id FROM kisi) p RETURNING id`, [ym]))!.id;
    revizyonlar.set(ym, rev);
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    return (await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: ym, adet, teslim: null, kaynakRotaRevizyonId: rev,
      isEmirleri: [
        adim(1, a, [{ malzemeNo: hm, miktar: '1', fireYuzde }, ...(ek.op10 === undefined ? [] : [{ malzemeNo: ek.op10, miktar: '1' }])]),
        adim(2, b, ek.op20 === undefined ? [] : [{ malzemeNo: ek.op20, miktar: '1' }]),
      ],
    }))).uretimEmriId;
  }
  const sayim = (e: number, isEmriId: number, istasyonId: number, fark: string) =>
    o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId, kisiId: kisiler.get('operator')!, fark }));
  const hareketToplami = async (e: number, malzemeId: number, tur: string): Promise<number> => Number((await o().vt.tek<{ m: string }>(
    'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND tur = $3', [e, malzemeId, tur]))!.m);
  // Sayım satırı olaydan önce yazılır (uretim-emirleri); stok adımın önceki adedini oradan okur.
  const sayici = async (e: number, istasyonId: number) => {
    const operator = kisiler.get('operator')!;
    const hurdaNedeni = (await o().sahip.tek<{ id: number }>('SELECT id FROM hurda_nedeni ORDER BY id LIMIT 1'))!.id;
    return {
      satir: (ie: number, tur: 'saglam' | 'hurda', adet: number) => o().sahip.sorgu(
        'INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme, is_emri_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
        [e, operator, istasyonId, tur, adet, tur === 'hurda' ? hurdaNedeni : null, adet < 0, ie]),
      hurda: (ie: number, fark: string) => o().vt.tx((db) => hurdaSayimiYansit(db, { uretimEmriId: e, isEmriId: ie, istasyonId, kisiId: operator, hurdaNedeniId: hurdaNedeni, fark })),
    };
  };
  const statuBakiyesi = async (malzemeId: number, statuId: number): Promise<number> => Number((await o().vt.tek<{ m: string }>(
    'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2', [malzemeId, statuId]))!.m);
  const kabulKonumu = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  const malKabul = async (malzemeId: number, miktar: string): Promise<void> => {
    const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  // 3340: sayım girdiyi yalnız istasyondan düşer, eksiye yazmaz; hammadde önce istasyona taşınır.
  const istasyonaTasi = async (malzemeId: number, istasyonId: number, miktar: string): Promise<void> => {
    const hedefKonumId = await o().vt.tx((db) => istasyonKonumuBul(db, istasyonId, 'istasyonId'));
    const t = await istek('depo', 'POST', '/stok/tasima', { malzemeId, kaynakKonumId: await kabulKonumu(), hedefKonumId, miktar });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
  };
  const istekMiktari = async (e: number, malzemeId: number): Promise<number | null> => {
    const r = await o().vt.tek<{ m: string }>('SELECT miktar::text AS m FROM stok_malzeme_istegi WHERE uretim_emri_id = $1 AND malzeme_id = $2 ORDER BY id DESC LIMIT 1', [e, malzemeId]);
    return r === null ? null : Number(r.m);
  };
  const hazirlik = async (e: number, istasyonId: number) => {
    const h = await istek<UretimHazirligiCevabi>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: e, istasyonId });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    return h.govde;
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_bis');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici');
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.BIS', 'Deneme proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { adimStatusuCozucusuKaydet(async () => null); await ortam?.kaldir(); });

  test('B-2501-3: 100 adet x 1 kg, fire %2: istek 102 kg; emre 40 kg sarf verilmişse 62 kg', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const ilk = await emir(ym, hm, a.makine, b.makine, 100, '2');
    const h = await hazirlik(ilk, a.id);
    assert.equal(h.hazir, false);
    assert.equal(await istekMiktari(ilk, hm), 102, 'kopyanın fire payı istekte');

    const ikinci = await emir(ym, hm, a.makine, b.makine, 100, '2');
    await malKabul(hm, '40');
    const sarf = await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: hm, konumId: await kabulKonumu(), miktar: '40', cikisNedeni: 'uretime_sarf', uretimEmriId: ikinci });
    assert.equal(sarf.durum, 200, JSON.stringify(sarf.govde));
    await hazirlik(ikinci, a.id);
    assert.equal(await istekMiktari(ikinci, hm), 62, 'verilen sarf düşülür');
  });

  test('4876: başlatmadan önce okunan eksik, Başlat cevabıyla aynı girdileri sayar; okuma istek açmaz; sırası gelmemiş adımda ikisi de eksik söylemez', async () => {
    const [ym, hm, op20] = [await kart('yarimamul'), await kart('hammadde'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const e = await emir(ym, hm, a.makine, b.makine, 10, '0', { op20 });
    const onceden = async (istasyonId: number) => {
      const c = await istek('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(istasyonId)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return isMalzemeleriCevabi.parse(c.govde).isler.filter((x) => x.uretimEmriId === e && x.siradaki === true)
        .flatMap((x) => x.malzemeler).filter((m) => m.eksik && !(m.tasinan && m.yerler.length === 0)).map((m) => m.malzemeId);
    };
    assert.deepEqual([await onceden(a.id), await onceden(b.id)], [[hm], []]);
    assert.equal(await istekMiktari(e, hm), null, 'okuma istek açmaz');
    assert.deepEqual([(await hazirlik(e, a.id)).eksikler.map((x) => x.malzemeId), (await hazirlik(e, b.id)).eksikler], [[hm], []]);
    assert.deepEqual(await onceden(a.id), [hm], 'istek açıldı, malzeme gelmedi');
    await malKabul(hm, '1');
    await istasyonaTasi(hm, a.id, '1');
    assert.deepEqual([await onceden(a.id), (await hazirlik(e, a.id)).eksikler], [[], []], 'bir adetlik geldi');
  });

  test('4706 D2: üretim lotu akışında işin malzemesi başka istasyondan alınınca lot doğar ve onunla gelir', async () => {
    const ayar = (acik: boolean) => o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', $1::jsonb, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`,
      [JSON.stringify(acik), kisiler.get('yonetici')]);
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const e = await emir(ym, hm, a.makine, b.makine, 4, '0');
    await malKabul(hm, '10');
    await istasyonaTasi(hm, b.id, '10');
    const [ka, kb] = await o().vt.tx(async (db) => [await istasyonKonumuBul(db, a.id, 'istasyonId'), await istasyonKonumuBul(db, b.id, 'istasyonId')]);
    await ayar(true);
    try {
      const c = await istek<{ acilanKartlar?: { etiket: string }[] }>('operator', 'POST', '/stok/teslim-kutusu/is-malzemeleri/iste',
        { istasyonId: a.id, uretimEmriId: e, opNo: 10, malzemeId: hm, kaynakKonumId: kb, buEmrin: null, kaynakKimligi: randomUUID() });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const lot = await o().vt.sorgu<{ lotNo: string; konumId: number; miktar: number }>(
        `SELECT r.lot_no AS "lotNo", b.konum_id AS "konumId", b.miktar::float8 AS miktar FROM stok_refakat_partisi r
           JOIN stok_parti p ON p.refakat_partisi_id = r.id JOIN stok_bakiye b ON b.parti_id = p.id AND b.miktar <> 0 WHERE r.uretim_emri_id = $1`, [e]);
      assert.deepEqual(lot.map((x) => [x.konumId, x.miktar]), [[ka, 4]]);
      assert.deepEqual(c.govde.acilanKartlar?.map((x) => x.etiket), [lot[0]!.lotNo]);
    } finally {
      await ayar(false);
    }
  });

  test('firesiz ve sarfsız emirde istek adet x miktardır (önceki davranış)', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const e = await emir(ym, hm, a.makine, b.makine, 10, '0');
    await hazirlik(e, a.id);
    assert.equal(await istekMiktari(e, hm), 10);
  });

  test('2522 a: OP 10 hammaddeyi statüye çevirirken elle sarf edilen kısım zincir dışında kalır: hammadde bir kez düşer, statüde eksi kalmaz', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const e = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`zincir-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '10');
    const sarf = await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: hm, konumId: await kabulKonumu(), miktar: '4', cikisNedeni: 'uretime_sarf', uretimEmriId: e });
    assert.equal(sarf.durum, 200, JSON.stringify(sarf.govde));
    await istasyonaTasi(hm, a.id, '6');
    // 10 adet x 1 kg: 4 kg elle verildi; zincire 6 kg girer. Sayım satırı olaydan önce yazılır (uretim-emirleri); havuz payı oradan okunur.
    const { satir } = await sayici(e, a.id);
    await satir(op10!, 'saglam', 10);
    await sayim(e, op10!, a.id, '10');
    assert.equal(await statuBakiyesi(hm, s10), 6, 'OP 10 statüsüne elle verilmeyen 6 kg çevrildi');
    await satir(op20!, 'saglam', 10);
    await sayim(e, op20!, a.id, '10');
    assert.equal(await hareketToplami(e, hm, 'cikis'), 10, 'hammadde bir kez düşer: 4 elle + 6 zincirden');
    assert.equal(await statuBakiyesi(hm, s10), 0, 'statüde eksi ya da artık kalmaz');
    const toplam = Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [hm]))!.m);
    assert.equal(toplam, 0, '10 kg kabul, 10 kg düştü');
  });
  // 4231: hurda da bir sayımdır; elle sarf edilen hammaddenin hurdaya giden payı istasyonda yeniden aranmaz (önceden "2 eksik" reddiydi).
  test('4231 (2522 a): elle sarf edilen emirde 8 sağlam + 2 hurda kabul edilir, iki adımda da; hammadde bir kez düşer', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const e = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    await malKabul(hm, '10');
    const sarf = await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: hm, konumId: await kabulKonumu(), miktar: '10', cikisNedeni: 'uretime_sarf', uretimEmriId: e });
    assert.equal(sarf.durum, 200, JSON.stringify(sarf.govde));
    const operator = kisiler.get('operator')!;
    const hurdaNedeni = (await o().sahip.tek<{ id: number }>('SELECT id FROM hurda_nedeni ORDER BY id LIMIT 1'))!.id;
    // Sayım satırı olaydan önce yazılır (uretim-emirleri); stok adımın önceki adedini oradan okur.
    const satir = (ie: number, tur: 'saglam' | 'hurda', adet: number) => o().sahip.sorgu(
      'INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme, is_emri_id) VALUES ($1, $2, $3, $4, $5, $6, false, $7)',
      [e, operator, a.id, tur, adet, tur === 'hurda' ? hurdaNedeni : null, ie]);
    const hurda = (ie: number) => o().vt.tx((db) => hurdaSayimiYansit(db, { uretimEmriId: e, isEmriId: ie, istasyonId: a.id, kisiId: operator, hurdaNedeniId: hurdaNedeni, fark: '2' }));
    await satir(op10!, 'saglam', 8);
    await sayim(e, op10!, a.id, '8');
    await satir(op10!, 'hurda', 2);
    await hurda(op10!);
    await satir(op20!, 'saglam', 6);
    await sayim(e, op20!, a.id, '6');
    await satir(op20!, 'hurda', 2);
    await hurda(op20!);
    assert.equal(await hareketToplami(e, hm, 'cikis'), 10, 'yalnız elle sarf: hurda ve sağlam hammaddeyi yeniden düşmez');
    const eksi = Number((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [hm]))!.n);
    assert.equal(eksi, 0, 'eksi bakiye yok');
  });

  test('4231: statülü rotada da (OP 10 statüye çevirir) elle sarf edilen emrin hurdası kabul edilir; statüde eksi kalmaz', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const e = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id) as [number, number];
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`hurda-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '10');
    assert.equal((await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: hm, konumId: await kabulKonumu(), miktar: '10', cikisNedeni: 'uretime_sarf', uretimEmriId: e })).durum, 200);
    const operator = kisiler.get('operator')!;
    const hurdaNedeni = (await o().sahip.tek<{ id: number }>('SELECT id FROM hurda_nedeni ORDER BY id LIMIT 1'))!.id;
    const satir = (ie: number, tur: 'saglam' | 'hurda', adet: number) => o().sahip.sorgu(
      'INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme, is_emri_id) VALUES ($1, $2, $3, $4, $5, $6, false, $7)',
      [e, operator, a.id, tur, adet, tur === 'hurda' ? hurdaNedeni : null, ie]);
    const hurda = (ie: number) => o().vt.tx((db) => hurdaSayimiYansit(db, { uretimEmriId: e, isEmriId: ie, istasyonId: a.id, kisiId: operator, hurdaNedeniId: hurdaNedeni, fark: '2' }));
    await satir(op10, 'saglam', 8);
    await sayim(e, op10, a.id, '8');
    await satir(op10, 'hurda', 2);
    await hurda(op10);
    await satir(op20, 'saglam', 6);
    await sayim(e, op20, a.id, '6');
    await satir(op20, 'hurda', 2);
    await hurda(op20);
    assert.equal(await hareketToplami(e, hm, 'cikis'), 10, 'yalnız elle sarf');
    assert.equal(await statuBakiyesi(hm, s10), 0, 'statüde eksi ya da artık kalmaz');
  });

  test('4231: kısmi elle sarfta hurda payı elle verilenden karşılanır; toplam düşüm ihtiyacı aşmaz', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const e = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id) as [number, number];
    await malKabul(hm, '10');
    assert.equal((await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: hm, konumId: await kabulKonumu(), miktar: '4', cikisNedeni: 'uretime_sarf', uretimEmriId: e })).durum, 200);
    await istasyonaTasi(hm, a.id, '6');
    const operator = kisiler.get('operator')!;
    const hurdaNedeni = (await o().sahip.tek<{ id: number }>('SELECT id FROM hurda_nedeni ORDER BY id LIMIT 1'))!.id;
    await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id) VALUES ($1, $2, $3, 'saglam', 8, false, $4)", [e, operator, a.id, op10]);
    await sayim(e, op10, a.id, '8');
    await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme, is_emri_id) VALUES ($1, $2, $3, 'hurda', 2, $4, false, $5)", [e, operator, a.id, hurdaNedeni, op10]);
    await o().vt.tx((db) => hurdaSayimiYansit(db, { uretimEmriId: e, isEmriId: op10, istasyonId: a.id, kisiId: operator, hurdaNedeniId: hurdaNedeni, fark: '2' }));
    // Statüsüz rotada hammadde son adımda düşer: 8 parçanın payından elle verilen mahsup edilir, kalan istasyondan.
    await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id) VALUES ($1, $2, $3, 'saglam', 8, false, $4)", [e, operator, a.id, op20]);
    await sayim(e, op20, a.id, '8');
    assert.equal(await hareketToplami(e, hm, 'cikis'), 10, '4 elle + 6 istasyondan; hurda ikinci kez düşmez, son adım eksik kalmaz');
  });
  // 4231 (Test bakışı): aynı adımda eşiği geçen art arda iki hurda; hurda birikimi mahsuba girmezse elle verilen iki kez sayılır.
  test('4231: aynı adımda art arda iki hurda eşiği geçince hammadde ihtiyacı aşmaz', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const e = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id) as [number, number];
    await malKabul(hm, '12');
    assert.equal((await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: hm, konumId: await kabulKonumu(), miktar: '3', cikisNedeni: 'uretime_sarf', uretimEmriId: e })).durum, 200);
    await istasyonaTasi(hm, a.id, '9');
    const { satir, hurda } = await sayici(e, a.id);
    await satir(op10, 'saglam', 6);
    await sayim(e, op10, a.id, '6');
    for (let n = 0; n < 2; n += 1) { await satir(op10, 'hurda', 1); await hurda(op10, '1'); }
    await satir(op20, 'saglam', 6);
    await sayim(e, op20, a.id, '6');
    assert.equal(await hareketToplami(e, hm, 'cikis'), 10, '3 elle + 7 istasyondan; 11 değil');
  });

  // 4231 (Risk bakışı), 4235: mahsup edilen hurda geri alınınca istasyona hayali hammadde dönmez; başka adımın fire çıkışı geri alınmaz.
  // 4235: elle verilen emrin sonuna sayılır: hurda kota (ihtiyaç - elle) dolana kadar istasyondan, sonra elle verilenden, artan gerçek stoktan.
  // Geri alma tersidir: önce fazla, sonra mahsup, sonra kota payı.
  test('4231: mahsuplu hurdanın geri alınması istasyon bakiyesini değiştirmez ve başka adımın hurdasına dokunmaz', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const e = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id) as [number, number];
    await malKabul(hm, '11');
    assert.equal((await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: hm, konumId: await kabulKonumu(), miktar: '2', cikisNedeni: 'uretime_sarf', uretimEmriId: e })).durum, 200);
    await istasyonaTasi(hm, a.id, '9');
    const konum = await o().vt.tx((db) => istasyonKonumuBul(db, a.id, 'istasyonId'));
    const istasyonda = async (): Promise<number> => Number((await o().vt.tek<{ m: string }>(
      'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [hm, konum]))!.m);
    const { satir, hurda } = await sayici(e, a.id);
    for (let n = 0; n < 4; n += 1) { await satir(op10, 'hurda', 2); await hurda(op10, '2'); }
    assert.equal(await istasyonda(), 1, 'kota 8 kg (10 - 2 elle) istasyondan fire');
    await satir(op10, 'hurda', 2);
    await hurda(op10, '2');
    assert.equal(await istasyonda(), 1, 'kota dolunca hurda elle verilenden mahsup edilir');
    await satir(op20, 'hurda', 1);
    await hurda(op20, '1');
    assert.equal(await istasyonda(), 0, 'elle verilen de bitince ihtiyaç üstü hurda gerçek stoktan düşer, reddedilmez');
    await satir(op10, 'hurda', -2);
    await hurda(op10, '-2');
    assert.equal(await istasyonda(), 1, 'geri almada önce fazla (1 kg) geri döner; mahsup edilen 1 kg hammadde vermez');
    await satir(op10, 'hurda', -2);
    await hurda(op10, '-2');
    assert.equal(await istasyonda(), 2, 'kalan 1 kg mahsup geri alınır, 1 kg kota payı geri döner');
    const op20Geri = Number((await o().vt.tek<{ n: string }>(
      `SELECT count(*)::text AS n FROM stok_hareketi g JOIN stok_hareketi h ON h.id = g.geri_alinan_id
        WHERE h.uretim_emri_id = $1 AND h.is_emri_id = $2 AND h.cikis_nedeni = 'fire'`, [e, op20]))!.n);
    assert.equal(op20Geri, 0, 'OP 10 hurdasının geri alınması OP 20 fire çıkışını geri almaz');
  });
  // 4235 (2522 a): kısmi elle sarfta statülü rota. Elle verilen emrin sonuna sayılır; mahsup havuzun gerçek hareketinden okunur, sıra sonucu
  // değiştirmez. OP 10 hammaddeyi s10'a çevirir, OP 20 tüketir; 10 adet x 1 kg.
  async function statuluElleEmri(elle: number, istasyonaKg: number) {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const e = await emir(ym, hm, a.makine, a.makine, 10, '0');
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id) as [number, number];
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`havuz-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, String(elle + istasyonaKg));
    assert.equal((await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: hm, konumId: await kabulKonumu(), miktar: String(elle), cikisNedeni: 'uretime_sarf', uretimEmriId: e })).durum, 200);
    await istasyonaTasi(hm, a.id, String(istasyonaKg));
    const konum = await o().vt.tx((db) => istasyonKonumuBul(db, a.id, 'istasyonId'));
    const { satir, hurda } = await sayici(e, a.id);
    const saglam = async (ie: number, adet: number) => { await satir(ie, 'saglam', adet); await sayim(e, ie, a.id, String(adet)); };
    const hurdaSay = async (ie: number, adet: number) => { await satir(ie, 'hurda', adet); await hurda(ie, String(adet)); };
    // Karar bekleyen sayım (ilk parça kararı): stok parçayı karar bekliyor diye çevirir; havuz payında sağlam gibi sayılır.
    const kararBekliyor = async (ie: number, adet: number) => {
      await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id) VALUES ($1, $2, $3, 'karar_bekliyor', $4, false, $5)",
        [e, kisiler.get('operator'), a.id, adet, ie]);
      await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: ie, istasyonId: a.id, kisiId: kisiler.get('operator')!, fark: String(adet), kaliteDurumu: 'karar_bekliyor' }));
    };
    const durum = async () => ({
      cikis: await hareketToplami(e, hm, 'cikis') - await hareketToplami(e, hm, 'geri_alma'),
      s10: await statuBakiyesi(hm, s10),
      istasyon: Number((await o().vt.tek<{ m: string }>(
        'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL', [hm, konum]))!.m),
      eksi: Number((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [hm]))!.n),
    });
    return { op10, op20, saglam, hurdaSay, kararBekliyor, durum };
  }

  for (const [ad, sira] of [
    ['hurda önce', ['h10:2', 's10:8', 's20:8']], ['sağlam önce', ['s10:8', 'h10:2', 's20:8']], ['karışık', ['s10:4', 'h10:2', 's10:4', 's20:8']],
  ] as const) {
    test(`4235: kısmi elle sarf (4 elle + 8 istasyon), ${ad}: hammadde 10 kg düşer, s10 boşalır, istasyonda 2 kg kalır`, async () => {
      const x = await statuluElleEmri(4, 8);
      for (const adim of sira) {
        const [tur, adet] = adim.split(':') as [string, string];
        const ie = tur.endsWith('10') ? x.op10 : x.op20;
        if (tur.startsWith('h')) await x.hurdaSay(ie, Number(adet)); else await x.saglam(ie, Number(adet));
      }
      assert.deepEqual(await x.durum(), { cikis: 10, s10: 0, istasyon: 2, eksi: 0 });
    });
  }

  test('4235 (Risk 2): OP 20 yazıldıktan sonra OP 10 hurdası girip OP 20 geri alınırsa stok OP 10 sonrasına döner', async () => {
    const x = await statuluElleEmri(4, 8);
    await x.saglam(x.op10, 8);
    await x.saglam(x.op20, 8);
    await x.hurdaSay(x.op10, 2);
    assert.deepEqual(await x.durum(), { cikis: 10, s10: 0, istasyon: 2, eksi: 0 });
    await x.saglam(x.op20, -8);
    assert.deepEqual(await x.durum(), { cikis: 4, s10: 6, istasyon: 2, eksi: 0 }, 'OP 20 sarfı (6) geri döner; mahsup edilen 2 hammadde vermez');
  });

  test('4235: mahsuplu sağlamın geri alınması önce mahsubu geri alır, sonra gerçek çevirmeyi', async () => {
    const x = await statuluElleEmri(4, 8);
    await x.saglam(x.op10, 8);
    assert.deepEqual(await x.durum(), { cikis: 4, s10: 6, istasyon: 2, eksi: 0 }, '6 al + 2 mahsup');
    await x.saglam(x.op10, -2);
    assert.deepEqual(await x.durum(), { cikis: 4, s10: 6, istasyon: 2, eksi: 0 }, 'geri alınan 2 mahsup edilmişti');
    await x.saglam(x.op10, -6);
    assert.deepEqual(await x.durum(), { cikis: 4, s10: 0, istasyon: 8, eksi: 0 });
  });

  test('4235 (Risk 1): ihtiyaç üstü sayım reddedilmez (2 hurda + 10 sağlam, 12 kg); geri almada önce fazla döner', async () => {
    const x = await statuluElleEmri(4, 8);
    await x.hurdaSay(x.op10, 2);
    await x.saglam(x.op10, 10);
    assert.deepEqual(await x.durum(), { cikis: 6, s10: 6, istasyon: 0, eksi: 0 }, '2 fire + 4 al + 4 mahsup + 2 fazla');
    await x.saglam(x.op10, -2);
    assert.deepEqual(await x.durum(), { cikis: 6, s10: 4, istasyon: 2, eksi: 0 }, 'fazla 2 geri çevrilir');
    await x.saglam(x.op20, 8);
    assert.deepEqual(await x.durum(), { cikis: 10, s10: 0, istasyon: 2, eksi: 0 });
  });

  test('4235 (Risk 2): elle sarflı emirde hurda yalnız adımın havuzundan çeker; havuzda yoksa statüsüz hammaddeye düşmez', async () => {
    const x = await statuluElleEmri(4, 8);
    await x.saglam(x.op10, 4);
    await x.saglam(x.op20, 4);
    assert.deepEqual(await x.durum(), { cikis: 8, s10: 0, istasyon: 4, eksi: 0 });
    await assert.rejects(x.hurdaSay(x.op20, 2), /eksik/i);
    assert.deepEqual(await x.durum(), { cikis: 8, s10: 0, istasyon: 4, eksi: 0 }, 'istasyondaki statüsüz hammadde OP 20 hurdasına gitmez');
  });
  // Test bakışı: karar bekleyen adet havuz payında sayılır; sayılmazsa OP 10'da mahsup edilen 2 kg yeniden mahsup edilir (hurda fire yazmaz).
  test('4235: karar bekleyen sayımın payı havuzda sayılır (11 parça için 11 kg: 4 elle + 6 çevirme + 1 fire)', async () => {
    const x = await statuluElleEmri(4, 8);
    await x.kararBekliyor(x.op10, 8);
    assert.deepEqual(await x.durum(), { cikis: 4, s10: 6, istasyon: 2, eksi: 0 }, '6 al + 2 mahsup');
    await x.hurdaSay(x.op10, 3);
    assert.deepEqual(await x.durum(), { cikis: 5, s10: 6, istasyon: 1, eksi: 0 }, 'elle verilenin kalanı 2: 3 hurdanın 1i istasyondan fire');
  });

  // Test bakışı: zincirde bir statü iki kez beslenirse (OP 20 statüsüzdür, parça s10'dan statüsüze döner) havuzlar ayrılamaz; eski yol geçerlidir.
  test('4235: statüsüz havuzu ikinci kez besleyen rotada havuz hesabı yapılmaz, eski mahsup geçerlidir', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`BIS${String(++sira)}`]))!.id;
    const adim = (n: number, bilesenler: { malzemeNo: number; miktar: string }[]): IsEmriGirdisi => ({
      sira: n, opNo: n * 10, ad: `Adım ${n}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: a.makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    const rev = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       SELECT $1, 'yarimamul', 'ZZ', 'iptal', p.id, p.id, now() FROM (SELECT min(id) AS id FROM kisi) p RETURNING id`, [ym]))!.id;
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const e = (await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: [adim(1, [{ malzemeNo: hm, miktar: '1' }]), adim(2, []), adim(3, [])],
    }))).uretimEmriId;
    const ops = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((r) => r.id) as [number, number, number];
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`cift-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '12');
    assert.equal((await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: hm, konumId: await kabulKonumu(), miktar: '4', cikisNedeni: 'uretime_sarf', uretimEmriId: e })).durum, 200);
    await istasyonaTasi(hm, a.id, '8');
    const { satir } = await sayici(e, a.id);
    for (const ie of ops) { await satir(ie, 'saglam', 8); await sayim(e, ie, a.id, '8'); }
    const cikis = await hareketToplami(e, hm, 'cikis') - await hareketToplami(e, hm, 'geri_alma');
    assert.deepEqual([cikis, await statuBakiyesi(hm, s10)], [10, 0], 'eski yol: 4 elle + 6 son adımdan; havuz hesabı statüsüz havuzu iki tüketiciyle sayıp 12 düşerdi');
  });

  // 4675: üretime sarfla emre elle verilen malzeme istasyondan çıkmıştır; başlatma denetimi, istek, iş malzemeleri, hazırlık ve uyarı onu
  // sayımla aynı payla görür.
  describe('4675 emre elle verilen malzeme', () => {
    const elleVer = async (e: number, malzemeId: number, miktar: string): Promise<void> => {
      const r = await istek('yonetici', 'POST', '/stok/cikis', { malzemeId, konumId: await kabulKonumu(), miktar, cikisNedeni: 'uretime_sarf', uretimEmriId: e });
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
    };
    // Statülü iki adımlı emir: OP 10 hammaddeyi s10'a çevirir, OP 20 son adımdır. 
    const kur = async (adet: number, statulu = true, tekIstasyon = false, ek: { op10?: number; op20?: number } = {}) => {
      const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
      const a = await istasyon();
      const b = tekIstasyon ? a : await istasyon();
      const e = await emir(ym, hm, a.makine, b.makine, adet, '0', ek);
      const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id) as [number, number];
      const s10 = statulu ? (await o().sahip.tek<{ id: number }>(
        "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`elle-${randomBytes(4).toString('hex')}`]))!.id : null;
      adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
      const { satir, hurda } = await sayici(e, a.id);
      const hurdaSay = async (ie: number, n: number): Promise<void> => { await satir(ie, 'hurda', n); await hurda(ie, String(n)); };
      const kalite = (ie: number, tur: 'karar_bekliyor' | 'red', n: number) => o().sahip.sorgu(
        'INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [e, kisiler.get('operator'), a.id, tur, n, n < 0, ie]);
      const kararBekliyor = async (ie: number, n: number): Promise<void> => {
        await kalite(ie, 'karar_bekliyor', n);
        await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: ie, istasyonId: a.id, kisiId: kisiler.get('operator')!, fark: String(n), kaliteDurumu: 'karar_bekliyor' }));
      };
      const say = async (ie: number, istasyonId: number, n: number): Promise<void> => { await satir(ie, 'saglam', n); await sayim(e, ie, istasyonId, String(n)); };
      // OP 10 bitince sıra OP 20'nindir; bitmeden OP 20'nin girdisi aranmaz (622).
      const op10Bitir = () => o().sahip.sorgu(
        "UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = '2026-01-05T08:00Z', bitis = '2026-01-05T09:00Z', saglam_adet = $2 WHERE id = $1", [op10, adet]);
      return { ym, hm, a, b, e, op10, op20, say, hurdaSay, kalite, kararBekliyor, op10Bitir };
    };
    const isMalzemesi = async (e: number, istasyonId: number, malzemeId?: number) => {
      const c = await istek('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${istasyonId}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const m = isMalzemeleriCevabi.parse(c.govde).isler.find((x) => x.uretimEmriId === e)?.malzemeler.find((x) => malzemeId === undefined || x.malzemeId === malzemeId);
      return m && { gereken: m.gereken, istasyonda: m.istasyonda, emreVerilen: m.emreVerilen, eksik: m.eksik };
    };
    const istasyondaki = async (malzemeId: number, istasyonId: number): Promise<string | null> => {
      const konumId = await o().vt.tx((db) => istasyonKonumuBul(db, istasyonId, 'istasyonId'));
      return (await o().vt.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL', [malzemeId, konumId]))!.m;
    };
    const iste = (e: number, hm: number, istasyonId: number) => istek<{ mesaj?: string }>('operator', 'POST', '/stok/teslim-kutusu/is-malzemeleri/iste',
      { istasyonId, uretimEmriId: e, opNo: 10, malzemeId: hm, kaynakKonumId: null, buEmrin: null, kaynakKimligi: `elle-${randomBytes(4).toString('hex')}` });
    const maddesi = async (ie: number) => (await o().vt.okumaTx((db) => isEmriMalzemeHazirliklari(db, [ie]))).get(ie)?.durum;
    const uyari = (e: number, isEmriId: number, istasyonId: number) => o().vt.tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: e, isEmriId, istasyonId, stokYok: true }));

    // 4672: girdi uyarıları kurulumda kapalıdır; elle verilenin onları da susturduğu açıkken görülür.
    before(async () => {
      await o().sahip.sorgu(
        "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.uyari-' || u, 'true'::jsonb, $2 FROM unnest($1::text[]) u ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger",
        [['girdi-stokta-yok', 'girdi-teslim', 'parca-teslim'], kisiler.get('yonetici')]);
    });

    test('104/104 elle verildi, istasyon boş: iş başlar, istek açılmaz; 104 sayılınca istasyon değişmez, toplam düşüm elle verilen kadardır', async () => {
      const { hm, a, b, e, op10, op20, say, op10Bitir } = await kur(104);
      assert.notEqual(await uyari(e, op10, a.id), null, 'verilmeden önce uyarı var');
      await malKabul(hm, '104');
      assert.deepEqual([await isMalzemesi(e, a.id), await maddesi(op10)], [{ gereken: '104', istasyonda: '0', emreVerilen: undefined, eksik: true }, 'yok']);
      await elleVer(e, hm, '104');
      assert.deepEqual(await hazirlik(e, a.id), { hazir: true, eksikler: [] });
      assert.equal(await istekMiktari(e, hm), null, 'depodan ikinci kez istenmez');
      assert.deepEqual(await isMalzemesi(e, a.id), { gereken: '104', istasyonda: '0', emreVerilen: '104', eksik: false });
      assert.deepEqual([await maddesi(op10), await uyari(e, op10, a.id)], ['tamam', null], 'hazırlık maddesi ve başlatma uyarısı');
      const red = await iste(e, hm, a.id);
      assert.equal(red.durum, 400);
      assert.match(JSON.stringify(red.govde), /emre verilmiş/);
      await say(op10, a.id, 104);
      await op10Bitir();
      assert.equal((await hazirlik(e, b.id)).hazir, true, 'OP 20 de çevrilmeyen parçayı istasyonda aramaz');
      await say(op20, b.id, 104);
      assert.deepEqual([await istasyondaki(hm, a.id), await hareketToplami(e, hm, 'cikis')], [null, 104]);
    });

    test('50/104 elle verildi: iş başlamaz, yalnız 54 istenir; 54 gelince başlar ve bütün iş sayılır', async () => {
      const { hm, a, e, op10, op20, say } = await kur(104, true, true);
      await malKabul(hm, '104');
      await elleVer(e, hm, '50');
      assert.equal((await hazirlik(e, a.id)).hazir, false);
      assert.equal(await istekMiktari(e, hm), 54);
      assert.deepEqual(await isMalzemesi(e, a.id), { gereken: '104', istasyonda: '0', emreVerilen: '50', eksik: true });
      await istasyonaTasi(hm, a.id, '54');
      assert.equal((await hazirlik(e, a.id)).hazir, true);
      assert.equal((await iste(e, hm, a.id)).durum, 400, '54 istasyonda, 50 emirde: istek gerekmez');
      await say(op10, a.id, 60);
      assert.deepEqual(await isMalzemesi(e, a.id), { gereken: '44', istasyonda: '0', emreVerilen: '44', eksik: false }, 'istasyondaki bitti, elle verilenden 6 sayıldı: kalan iş 44, kalanı 44');
      assert.equal((await hazirlik(e, a.id)).hazir, true);
      await say(op10, a.id, 44);
      await say(op20, a.id, 104);
      assert.deepEqual([Number(await istasyondaki(hm, a.id)), await hareketToplami(e, hm, 'cikis')], [0, 104], '50 elle + 54 istasyondan');
    });

    test('elle istekte de yalnız elle verilmeyen istenir', async () => {
      const { hm, a, e } = await kur(104);
      await malKabul(hm, '50');
      await elleVer(e, hm, '50');
      const r = await iste(e, hm, a.id);
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      assert.equal(await istekMiktari(e, hm), 54);
    });

    test('elle verme geri alınınca verilen payı düşer, iş yine eksiktir', async () => {
      const { hm, a, e } = await kur(10);
      await malKabul(hm, '10');
      await elleVer(e, hm, '4');
      await elleVer(e, hm, '6');
      assert.equal((await hazirlik(e, a.id)).hazir, true);
      const h = await o().vt.tek<{ id: string }>("SELECT id::text FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND tur = 'cikis' AND miktar = 6", [e, hm]);
      const g = await istek('yonetici', 'POST', `/stok/hareketler/${h!.id}/geri-al`, {});
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      assert.deepEqual(await isMalzemesi(e, a.id), { gereken: '10', istasyonda: '0', emreVerilen: '4', eksik: true });
      assert.equal((await hazirlik(e, a.id)).hazir, false);
      assert.equal(await istekMiktari(e, hm), 6);
    });

    // Statüsüz rotada son adımın parçası hammaddenin kendisidir; depodaki aynı malzeme "önceki adımın parçası teslim edilmedi" sanılmaz.
    test('sonraki adım da elle verileni istasyonunda aramaz; önceki adımın gerçekte çıkardığı parçayı ise bekler', async () => {
      const x = await kur(10, false);
      await malKabul(x.hm, '20');
      await x.say(x.op10, x.a.id, 10);
      await x.op10Bitir();
      assert.deepEqual([(await hazirlik(x.e, x.b.id)).hazir, (await uyari(x.e, x.op20, x.b.id)) === null], [false, false], 'verilmeden önce eksik ve uyarılı');
      await elleVer(x.e, x.hm, '10');
      assert.deepEqual([(await hazirlik(x.e, x.b.id)).hazir, await uyari(x.e, x.op20, x.b.id)], [true, null]);
      assert.deepEqual(await isMalzemesi(x.e, x.b.id), { gereken: '10', istasyonda: '0', emreVerilen: '10', eksik: false });
      await x.say(x.op20, x.b.id, 10);
      assert.equal(await hareketToplami(x.e, x.hm, 'cikis'), 10);

      const y = await kur(10);
      await malKabul(y.hm, '20');
      await istasyonaTasi(y.hm, y.a.id, '10');
      await y.say(y.op10, y.a.id, 10);
      await y.op10Bitir();
      await elleVer(y.e, y.hm, '10');
      assert.deepEqual(await isMalzemesi(y.e, y.b.id), { gereken: '10', istasyonda: '0', emreVerilen: undefined, eksik: true }, 'on parça önceki istasyonda duruyor');
      await y.say(y.op20, y.b.id, 1);
      const s10 = (await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL', [y.hm]))!.m;
      assert.equal(Number(s10), 9, 'sayım da duran parçadan düşer, elle verilenden değil');
    });

    // Denetim sayımdan ayrı bir hesap olsaydı terminal başlattığı işi sayamaz ya da sayılabilen işi başlatmazdı.
    test('başlatma denetimi sayımla aynı sonucu verir: hazır olan işte ilk parça sayılır, olmayanda reddedilir', async () => {
      for (const statulu of [true, false]) for (const [elle, tasinan] of [[0, 0], [4, 0], [4, 6], [10, 0], [10, 3], [12, 0]] as const) {
        const { hm, a, e, op10, say } = await kur(10, statulu);
        await malKabul(hm, '20');
        if (elle > 0) await elleVer(e, hm, String(elle));
        if (tasinan > 0) await istasyonaTasi(hm, a.id, String(tasinan));
        const { hazir } = await hazirlik(e, a.id);
        const sayildi = await say(op10, a.id, 1).then(() => true, () => false);
        // Statüsüz rotada ara adım stoktan düşmez; denetim o adımda yalnız başlatmayı korur.
        assert.deepEqual([hazir, !statulu || sayildi === hazir], [elle >= 10 || tasinan > 0, true], `statülü ${String(statulu)}, elle ${elle}, istasyonda ${tasinan}: hazır ${String(hazir)}, sayıldı ${String(sayildi)}`);
      }
    });

    // Hurda, karar bekleyen ve redli adet de elle verileni tüketir; sayılmasaydı terminal malzemesi bitmiş işi başlatırdı.
    for (const [ad, tuket] of [
      ['hurda', async (x: Awaited<ReturnType<typeof kur>>, n: number) => { await x.say(x.op10, x.a.id, 6); await x.hurdaSay(x.op10, n - 6); }],
      ['karar bekleyen', async (x: Awaited<ReturnType<typeof kur>>, n: number) => { await x.kararBekliyor(x.op10, n); }],
      ['redli', async (x: Awaited<ReturnType<typeof kur>>, n: number) => {
        await x.kararBekliyor(x.op10, n);
        await x.kalite(x.op10, 'karar_bekliyor', -n);
        await x.kalite(x.op10, 'red', n);
      }],
    ] as const) {
      test(`${ad} parça da elle verileni tüketir: 9 parçadan sonra bir parça daha başlar ve sayılır, 10 parçadan sonra başlamaz ve sayılmaz`, async () => {
        for (const [n, kalan] of [[9, '1'], [10, undefined]] as const) {
          const x = await kur(10);
          await malKabul(x.hm, '10');
          await elleVer(x.e, x.hm, '10');
          await tuket(x, n);
          assert.equal((await isMalzemesi(x.e, x.a.id))?.emreVerilen, kalan, `${n} parçadan sonra elle verilenden kalan`);
          const { hazir } = await hazirlik(x.e, x.a.id);
          const sayildi = await x.say(x.op10, x.a.id, 1).then(() => true, () => false);
          assert.deepEqual([hazir, sayildi], [n < 10, n < 10], `${n} parçadan sonra`);
        }
      });
    }

    test('hurda yalnız parçanın kendisini tüketir: aynı adımın öteki girdisi ve sonraki adımın girdisi hurdayla azalmaz', async () => {
      const [ek10, ek20] = [await kart('hammadde'), await kart('hammadde')];
      const x = await kur(10, true, false, { op10: ek10, op20: ek20 });
      for (const m of [x.hm, ek10, ek20]) { await malKabul(m, '10'); await elleVer(x.e, m, '10'); }
      await x.say(x.op10, x.a.id, 7);
      await x.hurdaSay(x.op10, 2);
      // Ekran yalnız kalan işin payını yazar; elle verilenin tamamının kalanı kuraldan okunur.
      const elleKalan = (m: number) => o().vt.tx(async (db) => 10_000n - istasyondanBeklenen(10_000n, (await elleVerilenleriOku(db, [x.e])).girdi(x.e, m)));
      assert.equal((await isMalzemesi(x.e, x.a.id, ek10))?.emreVerilen, '1', 'kalan iş 1 parça');
      assert.deepEqual([await elleKalan(x.hm), await elleKalan(ek10)], [1000n, 3000n], '9 parça hammaddeden, 7 sağlam öteki girdiden');
      await x.op10Bitir();
      await x.say(x.op20, x.b.id, 5);
      await x.hurdaSay(x.op20, 2);
      assert.equal(await elleKalan(ek20), 5000n, 'sonraki adımın hurdası girdisini tüketmez');
    });
  });
});
