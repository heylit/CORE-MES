import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { okutCozCevabi, refakatPartisiCevabi, type OkutCozCevabi, type TeslimCevabi, type TeslimGonderGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, uretimEmriAc } from '../uretim-emirleri/disari.ts';

// 4704: okutma cevabı kartın emrini, adımlarını ve okutanın yapacağı adımı taşır; yalnız emrin bir adımı okutanın istasyonundaysa.
// Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }

describe('stok: okutulan kartın emri (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let projeId = 0;
  let tip = 0;
  let kabul = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, [...p]))!.id;

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap<T>['govde'] };
  }
  const tamam = <T>(c: Cevap<T>): T & { mesaj?: string } => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  async function giris(ad: string, rol: string | null): Promise<void> {
    if (rol !== null) {
      const [r, yon] = [await ekle('SELECT id FROM rol WHERE kod = $1', [rol]), await ekle("SELECT id FROM rol WHERE kod = 'yonetici'")];
      kisiler.set(ad, await o().vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, kisiler.get('yonetici')!, k, r);
        await rolAl(db, kisiler.get('yonetici')!, k, yon);
        return k;
      }));
    }
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  const kisi = async (ad: string) => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(ad)!)))!;
  const kart = async (tur: 'hammadde' | 'mamul'): Promise<number> => {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-KE-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-ke-${sira}`, tur, sira, JSON.stringify({ id: `orn-ke-${sira}`, com: { ad: `ORN ${tur} ${sira}`, birim: 'adet' } }), kisiler.get('yonetici')]))!.no;
  };
  interface Istasyon { id: number; konum: number; makine: number }
  async function istasyon(): Promise<Istasyon> {
    sira += 1;
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KPM${sira}`, 'ORN merkez']);
    const id = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, 'talasli') RETURNING id", [`KPS${sira}`, `ORN istasyon ${sira}`, im]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    const konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [id]);
    return { id, konum, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KPT${sira}`, 'Tezgah', id]) };
  }
  // Ürün, hammadde, iki istasyon ve mal kabul alanında `miktar` kadar lot.
  interface Kurulum { urun: number; hm: number; a: Istasyon; b: Istasyon; lot: number; lotNo: string }
  async function kurulum(miktar: string): Promise<Kurulum> {
    const [urun, hm] = [await kart('mamul'), await kart('hammadde')];
    await o().sahip.sorgu("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now())", [urun, kisiler.get('yonetici')]);
    const lot = await malKabul(hm, miktar);
    return { urun, hm, a: await istasyon(), b: await istasyon(), lot, lotNo: (await o().vt.tek<{ n: string }>('SELECT lot_no AS n FROM stok_parti WHERE id = $1', [lot]))!.n };
  }
  async function malKabul(hm: number, miktar: string): Promise<number> {
    tamam(await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar }] }));
    return (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [hm]))!.id;
  }
  async function emir(k: Kurulum, g: { bagimsiz?: boolean } = {}): Promise<number> {
    const planlamaci = await kisi('planlama_proje');
    const adim = (n: number, makine: number, bilesenler: { malzemeNo: number; miktar: string }[]) => ({
      sira: n, opNo: n * 10, ad: `Adım ${n}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: g.bagimsiz ? 'bagimsiz' as const : 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    return (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: k.urun, adet: 10, teslim: null, kaynakRotaRevizyonId: await ekle('SELECT id FROM rota_revizyonu WHERE malzeme_id = $1', [k.urun]),
      isEmirleri: [adim(1, k.a.makine, [{ malzemeNo: k.hm, miktar: '1' }]), adim(2, k.b.makine, [])],
    }))).uretimEmriId;
  }
  const kartAc = async (e: number, lotNo: string) =>
    refakatPartisiCevabi.parse(tamam(await istek('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, lotKodu: `LOT:${lotNo}` }))).refakat;
  const coz = async (kim: string, kod: string): Promise<OkutCozCevabi> =>
    okutCozCevabi.parse(tamam(await istek(kim, 'GET', `/stok/teslim-kutusu/kod-coz?kod=${kod}`)));
  const kartEmri = async (kim: string, kod: string) => {
    const c = await coz(kim, kod);
    return c.tur === 'malzeme' || c.tur === 'teslim' ? c.kartEmri : undefined;
  };
  const gonder = async (k: Kurulum, kartId: number, miktar: string, hedef: TeslimGonderGovdesi['hedef']): Promise<TeslimCevabi['teslim']> =>
    tamam(await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', { malzemeId: k.hm, miktar, statuId: null, partiId: k.lot, kaynak: { konumId: kabul }, hedef, kaynakKimligi: randomUUID(), refakatPartisiId: kartId })).teslim;
  const al = async (t: TeslimCevabi['teslim']): Promise<void> => { tamam(await istek('operator', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: t.miktar })); };
  // Kapsam: iş merkezi verilen kişi yalnız o merkezin ve yetkin olduğu istasyonların işini görür.
  async function kisitli(...istasyonlar: Istasyon[]): Promise<string> {
    sira += 1;
    const ad = `operator_${sira}`;
    await giris(ad, 'operator');
    for (const i of istasyonlar) await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) SELECT $1, is_merkezi_id FROM istasyon WHERE id = $2', [kisiler.get(ad), i.id]);
    return ad;
  }

  before(async () => {
    ortam = await testVeritabaniKur('stok_kart_emri');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-KE-', 0) ON CONFLICT (onek) DO NOTHING");
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.KP', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KP-TIP', 'ORN tipi', 'TAL') RETURNING id");
    for (const [rol, islemler] of Object.entries({ depo: ['stok.giris', 'stok.cikis', 'stok.transfer', 'stok.istek'], operator: ['stok.istek'], planlama_proje: ['uretim-emirleri.bol-birlestir'] })) {
      const r = await ekle('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r, i]);
    }
    await ortam.sahip.sorgu("DELETE FROM rol_islemi WHERE islem <> 'stok.istek' AND rol_id = (SELECT id FROM rol WHERE kod = 'operator')");
    await giris('yonetici', null);
    for (const rol of ['depo', 'operator', 'planlama_proje']) await giris(rol, rol);
    await malKabulAlaniCiz(ortam.vt);
    kabul = await ekle("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
  });
  after(async () => { await ortam?.kaldir(); });

  test('operatör emir okuma yetkisi olmadan kartın emrini görür; iş verisi dışında alan yok; istasyonu değilse ve depocuda yok', async () => {
    const k = await kurulum('40');
    const e = await emir(k);
    const r = await kartAc(e, k.lotNo);
    const kisi = await kisitli(k.a);
    assert.equal((await istek(kisi, 'GET', `/uretim-emirleri/${String(e)}`)).durum, 403, 'emrin kendisini okuyamaz');
    const g = await kartEmri(kisi, `RP:${String(r.id)}`);
    assert.ok(g);
    // Fiyat, firma, sipariş, proje ve termin taşınmaz.
    assert.deepEqual(Object.keys(g).sort(), ['adet', 'adimlar', 'durum', 'engel', 'hedefAdimlar', 'kartAdedi', 'parcaAd', 'parcaNo', 'revizyon', 'uretimEmriId']);
    assert.deepEqual(Object.keys(g.adimlar[0]!).sort(), ['ad', 'baslatilabilir', 'biten', 'calisma', 'durum', 'fason', 'hatali', 'hedef', 'isEmriId', 'istasyon', 'kalan', 'opNo']);
    assert.deepEqual([g.uretimEmriId, g.adet, g.engel], [e, 10, null]);
    assert.deepEqual(g.adimlar.map((a) => [a.opNo, a.istasyon?.id, a.hedef, a.biten, a.hatali, a.kalan, a.baslatilabilir, a.calisma]), [[10, k.a.id, 10, 0, 0, 10, true, null], [20, k.b.id, 10, 0, 0, 10, false, null]]);
    assert.deepEqual(g.hedefAdimlar, [g.adimlar[0]!.isEmriId]);

    assert.equal(await kartEmri(await kisitli(await istasyon()), `RP:${String(r.id)}`), undefined, 'emrin hiçbir adımı onun istasyonunda değil');
    assert.equal(await kartEmri('depo', `RP:${String(r.id)}`), undefined, 'bütün istasyonları gören depocu operatör ekranı açmaz');
  });

  test('sayım ve çalışma hâli adımda görünür; çalışan adım kartın adımıdır', async () => {
    const k = await kurulum('40');
    const e = await emir(k);
    const r = await kartAc(e, k.lotNo);
    await al(await gonder(k, r.id, '10', { istasyonId: k.a.id }));
    const uretici = await kisi('yonetici');
    await o().vt.tx((db) => emirBaslat(db, uretici, e, undefined, undefined, undefined, { refakatPartisiId: r.id, gerekce: null }));
    await o().vt.tx((db) => emirSayim(db, uretici, e, sayimGovdesi.parse({ tur: 'saglam', adet: 6, refakatPartisiId: r.id }), { ilkParca: 'gerekmez' }));
    const g = (await kartEmri('operator', `RP:${String(r.id)}`))!;
    const [bir, iki] = g.adimlar;
    assert.deepEqual([bir!.durum, bir!.biten, bir!.hatali, bir!.calisma?.durum], ['calisiyor', 6, 0, 'calisiyor']);
    assert.ok(bir!.calisma?.an, 'ne zamandan beri');
    assert.equal(iki!.calisma, null);
    assert.deepEqual(g.hedefAdimlar, [bir!.isEmriId]);
  });

  test('5253: kola ayrılan hatalı kalandan bir kez düşer; adım bitince kalan sıfırdır', async () => {
    const k = await kurulum('40');
    const e = await emir(k);
    const r = await kartAc(e, k.lotNo);
    await al(await gonder(k, r.id, '10', { istasyonId: k.a.id }));
    const hurdaNedeniId = await ekle("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('KE-H', 'ORN neden', 903) RETURNING id");
    const uretici = await kisi('yonetici');
    const say = (adet: number) => o().vt.tx((db) => emirSayim(db, uretici, e, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId: r.id }), { ilkParca: 'gerekmez' }));
    const sayilar = async () => { const a = (await kartEmri('operator', `RP:${String(r.id)}`))!.adimlar[0]!; return [a.hedef, a.biten, a.hatali, a.kalan]; };
    await o().vt.tx((db) => emirBaslat(db, uretici, e, undefined, undefined, undefined, { refakatPartisiId: r.id, gerekce: null }));
    await say(6);
    assert.deepEqual(await sayilar(), [10, 6, 0, 4]);
    const [adim] = (await kartEmri('operator', `RP:${String(r.id)}`))!.adimlar;
    tamam(await istek('yonetici', 'POST', `/uretim-emirleri/${String(e)}/hatali`, { hurdaNedeniKodu: 'KE-H', adet: 1, isEmriId: adim!.isEmriId }));
    assert.deepEqual(await sayilar(), [9, 6, 1, 3]);
    // 521 2 b: hurda sayımı kalanı azaltmaz.
    await o().vt.tx((db) => emirSayim(db, uretici, e, sayimGovdesi.parse({ tur: 'hurda', adet: 1, hurdaNedeniId, refakatPartisiId: r.id }), { ilkParca: 'gerekmez' }));
    assert.equal((await sayilar())[3], 3);
    await say(3);
    assert.equal((await sayilar())[3], 0);
  });

  test('5253: adedi dolmadan bitirilen adımda kalan sıfırdır', async () => {
    const k = await kurulum('40');
    const e = await emir(k);
    const r = await kartAc(e, k.lotNo);
    await al(await gonder(k, r.id, '10', { istasyonId: k.a.id }));
    const uretici = await kisi('yonetici');
    const oku = async () => { const a = (await kartEmri('operator', `RP:${String(r.id)}`))!.adimlar[0]!; return [a.durum === 'tamam', a.hedef, a.biten, a.kalan]; };
    await o().vt.tx((db) => emirBaslat(db, uretici, e, undefined, undefined, undefined, { refakatPartisiId: r.id, gerekce: null }));
    await o().vt.tx((db) => emirSayim(db, uretici, e, sayimGovdesi.parse({ tur: 'saglam', adet: 6, refakatPartisiId: r.id }), { ilkParca: 'gerekmez' }));
    assert.deepEqual(await oku(), [false, 10, 6, 4]);
    await o().vt.tx((db) => emirBitir(db, uretici, e, undefined));
    assert.deepEqual(await oku(), [true, 10, 6, 0]);
  });

  test('aynı anda açılabilen iki adım aynı istasyondaysa ikisi de gelir', async () => {
    const k = await kurulum('40');
    const tek = { ...k, b: k.a };
    const r = await kartAc(await emir(tek, { bagimsiz: true }), k.lotNo);
    const g = (await kartEmri(await kisitli(k.a), `RP:${String(r.id)}`))!;
    assert.deepEqual(g.adimlar.map((a) => a.baslatilabilir), [true, true]);
    assert.deepEqual(g.hedefAdimlar, g.adimlar.map((a) => a.isEmriId));
  });

  test('iptal kart, başka emirlere dağıtılmış emir: açılacak iş gösterilmez', async () => {
    const k = await kurulum('40');
    const kisi = await kisitli(k.a);
    const r = await kartAc(await emir(k), k.lotNo);
    assert.ok(await kartEmri(kisi, `RP:${String(r.id)}`));
    tamam(await istek('depo', 'POST', `/stok/refakat-partileri/${String(r.id)}/iptal-et`, { surum: r.surum }));
    const c = await coz(kisi, `RP:${String(r.id)}`);
    assert.ok(c.tur === 'malzeme');
    assert.deepEqual([c.refakat?.durum, c.kartEmri], ['iptal', undefined]);

    const e = await emir(k);
    const dagitilan = await kartAc(e, k.lotNo);
    assert.ok(await kartEmri(kisi, `RP:${String(dagitilan.id)}`));
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_kayit = true, adet = 0 WHERE id = $1', [e]);
    assert.equal(await kartEmri(kisi, `RP:${String(dagitilan.id)}`), undefined);
  });

  test('iptal adım rotada görünmez ve hedef olmaz', async () => {
    const k = await kurulum('40');
    const e = await emir({ ...k, b: k.a });
    const r = await kartAc(e, k.lotNo);
    const kisi = await kisitli(k.a);
    const once = (await kartEmri(kisi, `RP:${String(r.id)}`))!;
    assert.deepEqual(once.hedefAdimlar, [once.adimlar[0]!.isEmriId]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE id = $1", [once.adimlar[0]!.isEmriId]);
    const g = (await kartEmri(kisi, `RP:${String(r.id)}`))!;
    assert.deepEqual([g.adimlar.map((a) => a.opNo), g.hedefAdimlar], [[20], [once.adimlar[1]!.isEmriId]]);
  });

  test('malzeme etiketi (TS): alana emri gösterir; gönderene ve alan olmayana göstermez', async () => {
    const k = await kurulum('40');
    const e = await emir(k);
    const r = await kartAc(e, k.lotNo);
    const t = await gonder(k, r.id, '10', { istasyonId: k.a.id });
    const kod = `TS:${String(t.id)}`;
    const alan = await kartEmri('operator', kod);
    assert.equal(alan?.uretimEmriId, e);
    assert.deepEqual(alan.hedefAdimlar, [alan.adimlar[0]!.isEmriId]);
    assert.equal(alan.kartAdedi, null, 'hammaddenin miktarı parça adedi değildir');
    assert.equal(await kartEmri('depo', kod), undefined, 'gönderen');
    assert.equal(await kartEmri(await kisitli(await istasyon()), kod), undefined, 'başka istasyon');
  });
});
