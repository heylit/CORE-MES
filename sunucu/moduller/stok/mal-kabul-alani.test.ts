import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { KayitCevabi, SalonOzeti, YerlesimGovdesi } from '#paylasilan/sozlesme/atolye.ts';
import type { KonumlarCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { HARITADA_KABUL_YOK_UYARISI, MAL_KABUL_ALANI_YOK, haritaPlani, type HaritaAlani, type HaritaDeposu, type HaritaKonumu } from './kurallar.ts';
import { bolumDeposuIsi, kabulKonumu, malKabulAlani } from './servis.ts';
import * as sorgular from './sorgular.ts';

// 4604 D4 (kart S3 a): mal kabul alanı Fabrika Haritası'ndaki mal kabul alanıdır. Sabit KABUL konumu (aynı kimlik, aynı etiket) ilk
// bağsız kabul alanına bağlanır; alan yoksa mal kabul durur ve hiçbir şey yazılmaz. Mal kabul dışı akışlar (sepet yedeği, fason GKK
// kabulü, karantinadan bırakma) haritasız KABUL'e yazmayı sürdürür. Karantina önce haritadaki karantina alanını kullanır.
const PAROLA = 'dogru-parola-1';

describe('stok mal kabul alanı (kural)', () => {
  const ANA: HaritaDeposu = { id: 1, kod: 'ANA', salonId: null, aktif: true };
  const DEPO: HaritaDeposu = { id: 2, kod: 'DP5', salonId: 5, aktif: true };
  const kabul = (o: Partial<HaritaKonumu> = {}): HaritaKonumu => ({ id: 10, kod: 'KABUL', tur: 'kabul', depoId: 1, aktif: true, rafId: null, gozId: null, alanId: null, satirSayisi: 0, ...o });
  const alan = (id: number, tur = 'kabul', salonId = 5): HaritaAlani => ({ id, salonId, tur, ad: `Alan ${id}` });
  const plan = (alanlar: HaritaAlani[], konumlar: HaritaKonumu[], depolar = [ANA, DEPO]) =>
    haritaPlani({ gozler: [], alanlar, depolar, konumlar, kodlar: new Set(konumlar.map((k) => k.kod)) });

  test('KABUL konumu olmayan en eski kabul alanına bağlanır; o alana ALAN-n açılmaz; öbür alan ALAN-n olur', () => {
    const p = plan([alan(8), alan(3)], [kabul()]);
    assert.deepEqual(p.kabulBagla, { id: 10, alanId: 3, depoId: 2 });
    assert.deepEqual(p.ekle.map((e) => [e.kod, e.alanId]), [['ALAN-8', 8]]);
    assert.deepEqual([p.kapat, p.kabulCoz], [[], null]);
  });

  test('stoklu KABUL bağlanır ama deposu değişmez (Risk M1); bağlıyken boşalınca bölüm deposuna geçer, stokluyken geçmez', () => {
    assert.deepEqual(plan([alan(3)], [kabul({ satirSayisi: 2 })]).kabulBagla, { id: 10, alanId: 3, depoId: null });
    assert.deepEqual(plan([alan(3)], [kabul({ alanId: 3 })]).turDegisimi, [{ id: 10, tur: 'kabul', depoId: 2 }]);
    const stoklu = plan([alan(3)], [kabul({ alanId: 3, satirSayisi: 1 })]);
    assert.deepEqual([stoklu.turDegisimi, stoklu.atlanan, stoklu.kabulBagla], [[], [], null]);
  });

  test('kabul alanlarının hepsinin konumu varsa KABUL bağsız kalır: boşsa kapanır, stokluysa açık kalır; kabul alanı yoksa açık kalır', () => {
    const alanN: HaritaKonumu = { ...kabul(), id: 11, kod: 'ALAN-3', depoId: 2, alanId: 3 };
    const bos = plan([alan(3)], [kabul(), alanN]);
    assert.deepEqual([bos.kabulBagla, bos.kapat], [null, [10]]);
    assert.deepEqual(plan([alan(3)], [kabul({ satirSayisi: 1 }), alanN]).kapat, []);
    const yok = plan([alan(4, 'bolge')], [kabul()]);
    assert.deepEqual([yok.kabulBagla, yok.kapat, yok.kabulCoz], [null, [], null]);
    // Pasif ve boş KABUL bağlanınca açılır; pasif stoklu KABUL (olağan dışı) bağlanmaz.
    assert.deepEqual(plan([alan(3)], [kabul({ aktif: false })]).kabulBagla, { id: 10, alanId: 3, depoId: 2 });
    assert.equal(plan([alan(3)], [kabul({ aktif: false, satirSayisi: 1 })]).kabulBagla, null);
  });

  test('KABUL\'ün alanı kabul olmaktan çıkarsa bağ çözülür ve alan kendi türünde ALAN-n olur; boşta kabul alanı varsa KABUL ona geçer', () => {
    const coz = plan([alan(3, 'ara_alan')], [kabul({ alanId: 3 })]);
    assert.equal(coz.kabulCoz, 10);
    assert.deepEqual(coz.ekle.map((e) => [e.kod, e.tur, e.alanId]), [['ALAN-3', 'ara_alan', 3]]);
    assert.deepEqual(coz.turDegisimi, []);
    const gec = plan([alan(3, 'ara_alan'), alan(7)], [kabul({ alanId: 3 })]);
    assert.deepEqual([gec.kabulCoz, gec.kabulBagla], [10, { id: 10, alanId: 7, depoId: 2 }]);
    assert.deepEqual(gec.turDegisimi, []);
    assert.deepEqual(gec.ekle.map((e) => e.kod), ['ALAN-3']);
  });
});

describe('stok mal kabul alanı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sayac = 0;
  const cerezler = new Map<string, string>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const iste = async <T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> => {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { 'istek-kimligi': randomUUID() } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: c.json() as T };
  };
  const salonKur = async (): Promise<SalonOzeti> => {
    const c = await iste<SalonOzeti>('yonetici', 'POST', '/atolye/salonlar', { kod: `MKA${(sayac += 1)}`, ad: 'Deneme bölümü', genislik: 40, derinlik: 24, hucreBoyu: 4 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const surum = async (s: SalonOzeti): Promise<SalonOzeti> => ({ ...s, surum: (await o().vt.tek<{ surum: number }>('SELECT surum FROM atolye_salon WHERE id = $1', [s.id]))!.surum });
  type AlanGirdisi = { id: number | null; tur: string; ad: string; x: number; z: number; donus: number; genislik: number; derinlik: number; kapi: null };
  const kabulAlani = (id: number | null = null, x = 6): AlanGirdisi => ({ id, tur: 'kabul', ad: 'Mal kabul', x, z: 6, donus: 0, genislik: 6, derinlik: 4, kapi: null });
  const kaydet = async (s: SalonOzeti, alanlar: AlanGirdisi[]) => {
    const g: YerlesimGovdesi = {
      surum: (await surum(s)).surum, salon: { kod: s.kod, ad: s.ad, genislik: Number(s.genislik), derinlik: Number(s.derinlik), hucreBoyu: Number(s.hucreBoyu), giris: null },
      istasyonYerleri: [], raflar: [], alanlar: alanlar as YerlesimGovdesi['alanlar'], duvarlar: [],
    };
    return iste<KayitCevabi & { mesaj?: string }>('yonetici', 'POST', `/atolye/salonlar/${s.id}/yerlesim-kaydet`, g);
  };
  const alanIdleri = async (salonId: number): Promise<number[]> =>
    (await o().vt.sorgu<{ id: number }>("SELECT id FROM atolye_alan WHERE salon_id = $1 AND tur = 'kabul' ORDER BY id", [salonId])).map((r) => r.id);
  const KABUL = async () => (await o().vt.tek<{ id: number; alanId: number | null; depo: string; aktif: boolean }>(
    "SELECT k.id, k.atolye_alan_id AS \"alanId\", d.kod AS depo, k.aktif FROM stok_konum k JOIN stok_depo d ON d.id = k.depo_id WHERE k.kod = 'KABUL'"))!;
  const kart = async (): Promise<number> => {
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['MKA-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       SELECT 'mka-dnm-' || $1::int, 'sarf', 'MKA-DNM-', $1::int, 'aktif', jsonb_build_object('id', 'mka-dnm-' || $1::int, 'com', jsonb_build_object('ad', 'Deneme sarf')), id, id
         FROM kisi ORDER BY id LIMIT 1 RETURNING no`, [(sayac += 1)]))!.no;
  };
  const malKabul = (satir: Record<string, unknown>) => iste<{ mesaj?: string }>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ miktar: '5', ...satir }] });
  const anaDepo = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_depo WHERE kod = 'ANA'"))!.id;
  const sayilar = async () => (await o().vt.tek<{ belge: number; bakiye: number }>(
    'SELECT (SELECT count(*)::int FROM stok_mal_kabul) AS belge, (SELECT count(*)::int FROM stok_bakiye) AS bakiye'))!;

  before(async () => {
    ortam = await testVeritabaniKur('stok_mal_kabul_alani');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yonetici = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const yon = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    const depo = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'depo'"))!.id;
    await ortam.vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: 'Deneme depo', kullaniciAdi: 'depo', parola: PAROLA });
      await rolAta(db, yonetici, k, depo);
      await rolAl(db, yonetici, k, yon);
    });
    for (const kullaniciAdi of ['yonetici', 'depo']) {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      assert.equal(g.statusCode, 200);
      cerezler.set(kullaniciAdi, String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  // Testler sırayla aynı KABUL'ü kullanır: alan yok -> çizilir (stoklu) -> boşalır -> ikinci alan -> ilki silinir -> hepsi silinir -> geçiş işi -> alanın türü değişir.
  let s1: SalonOzeti, s2: SalonOzeti, alan1 = 0, alan2 = 0;

  test('haritada mal kabul alanı yokken: mal kabul (konum seçilmiş olsa da) 422 ve hiçbir şey yazılmaz; harita kaydı uyarır; yedek akış KABUL\'ü kullanır', async () => {
    s1 = await salonKur();
    const k = await kart();
    const once = await sayilar();
    const ana = await anaDepo();
    const zemin = await o().vt.tx((db) => sorgular.konumAc(db, { depoId: ana, kod: 'MKA-ZEMIN', tur: 'depo_zemini', ad: null }));
    for (const satir of [{ malzemeId: k }, { malzemeId: k, konumId: zemin }]) {
      const c = await malKabul(satir);
      assert.equal(c.durum, 422, JSON.stringify(c.govde));
      assert.equal(c.govde.mesaj, MAL_KABUL_ALANI_YOK);
    }
    assert.deepEqual(await sayilar(), once);
    const kayit = await kaydet(s1, []);
    assert.equal(kayit.durum, 200, JSON.stringify(kayit.govde));
    assert.deepEqual(kayit.govde.uyarilar.filter((u) => u.kural === 'Mal kabul alanı').map((u) => u.mesaj), [HARITADA_KABUL_YOK_UYARISI]);
    const kabul = await KABUL();
    assert.equal(await o().vt.tx((db) => kabulKonumu(db)), kabul.id);
    await assert.rejects(o().vt.tx((db) => malKabulAlani(db)), (h: Error) => h.message === MAL_KABUL_ALANI_YOK);
  });

  test('alan çizilince stoklu KABUL ona bağlanır: aynı kimlik, deposu ANA kalır, ALAN-n açılmaz, uyarı kalkar; mal kabul KABUL\'e yazar; boşalınca bölüm deposuna geçer', async () => {
    const kabul = await KABUL();
    const eski = await kart();
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, 3, now())', [eski, kabul.id]);
    const c = await kaydet(s1, [kabulAlani()]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(c.govde.uyarilar.filter((u) => u.kural === 'Mal kabul alanı'), []);
    alan1 = (await alanIdleri(s1.id))[0]!;
    assert.deepEqual(await KABUL(), { id: kabul.id, alanId: alan1, depo: 'ANA', aktif: true });
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_konum WHERE atolye_alan_id = $1', [alan1]))!.n, 1);
    const yeni = await kart();
    const mk = await malKabul({ malzemeId: yeni });
    assert.equal(mk.durum, 200, JSON.stringify(mk.govde));
    assert.deepEqual(await o().vt.sorgu('SELECT konum_id AS "konumId" FROM stok_bakiye WHERE malzeme_id = $1', [yeni]), [{ konumId: kabul.id }]);
    const l = await iste<KonumlarCevabi>('depo', 'GET', '/stok/konumlar?tur=kabul&sayfaBoyu=200');
    assert.notEqual(l.govde.satirlar.find((x) => x.id === kabul.id)?.yer ?? null, null);
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE konum_id = $1', [kabul.id]);
    assert.equal((await kaydet(s1, [kabulAlani(alan1)])).durum, 200);
    assert.deepEqual(await KABUL(), { id: kabul.id, alanId: alan1, depo: s1.kod, aktif: true });
  });

  test('ikinci kabul alanı ALAN-n olur, KABUL ilkinde kalır; ilk alan silinince boş KABUL kapanır ve mal kabul ikinci alanın konumuna yazar', async () => {
    s2 = await salonKur();
    assert.equal((await kaydet(s2, [kabulAlani()])).durum, 200);
    alan2 = (await alanIdleri(s2.id))[0]!;
    const alanN = (await o().vt.tek<{ id: number; kod: string }>('SELECT id, kod FROM stok_konum WHERE atolye_alan_id = $1', [alan2]))!;
    assert.equal(alanN.kod, `ALAN-${String(alan2)}`);
    assert.equal(await o().vt.tx((db) => sorgular.haritaKabulKonumu(db)), (await KABUL()).id);
    assert.equal((await kaydet(s1, [])).durum, 200);
    const kabul = await KABUL();
    assert.deepEqual([kabul.alanId, kabul.aktif], [null, false]);
    const k = await kart();
    assert.equal((await malKabul({ malzemeId: k })).durum, 200);
    assert.deepEqual(await o().vt.sorgu('SELECT konum_id AS "konumId" FROM stok_bakiye WHERE malzeme_id = $1', [k]), [{ konumId: alanN.id }]);
  });

  test('bütün kabul alanları silinince mal kabul yine durur; geçiş işi SQL ile çizilmiş alanı görünce KABUL\'ü bağlar ve açar', async () => {
    assert.equal((await kaydet(s2, [])).durum, 200);
    assert.equal((await malKabul({ malzemeId: await kart() })).durum, 422);
    const alan = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO atolye_alan (salon_id, tur, ad, x, z, donus, genislik, derinlik) VALUES ($1, 'kabul', 'Mal kabul', 30, 6, 0, 6, 4) RETURNING id", [s2.id]))!.id;
    assert.equal(await o().vt.tx((db) => sorgular.haritaKabulKonumu(db)), null);
    await o().vt.tx((db) => bolumDeposuIsi(db));
    assert.deepEqual(await KABUL(), { id: (await KABUL()).id, alanId: alan, depo: s2.kod, aktif: true });
    assert.equal((await malKabul({ malzemeId: await kart() })).durum, 200);
  });

  test('KABUL\'ün alanı kabul olmaktan çıkınca harita kaydı geçer: boş KABUL ikinci kabul alanına geçer, eski alanda tek ALAN-n açılır', async () => {
    const kabul = await KABUL();
    assert.notEqual(kabul.alanId, null);
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE konum_id = $1', [kabul.id]);
    const eski = kabul.alanId!;
    const c = await kaydet(s2, [{ ...kabulAlani(eski, 30), tur: 'ara_alan', ad: 'Bekleme' }, kabulAlani(null, 6)]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const yeni = (await alanIdleri(s2.id))[0]!;
    assert.notEqual(yeni, eski);
    assert.deepEqual(await KABUL(), { id: kabul.id, alanId: yeni, depo: s2.kod, aktif: true });
    assert.deepEqual(await o().vt.sorgu('SELECT kod, tur FROM stok_konum WHERE atolye_alan_id = $1', [eski]), [{ kod: `ALAN-${String(eski)}`, tur: 'ara_alan' }]);
    assert.equal((await malKabul({ malzemeId: await kart() })).durum, 200);
  });

  test('karantina önce haritadaki karantina alanının konumunu verir; elle açılmış karantina konumu yedektir', async () => {
    const ana = await anaDepo();
    const elle = await o().vt.tx((db) => sorgular.konumAc(db, { depoId: ana, kod: 'A-KRN', tur: 'karantina', ad: null }));
    assert.equal(await o().vt.tx((db) => sorgular.ilkKarantinaKonumu(db)), elle);
    const kayit = await kaydet(s1, [{ ...kabulAlani(), tur: 'karantina', ad: 'Karantina' }]);
    assert.equal(kayit.durum, 200, JSON.stringify(kayit.govde));
    const harita = (await o().vt.tek<{ id: number }>("SELECT k.id FROM stok_konum k JOIN atolye_alan a ON a.id = k.atolye_alan_id WHERE a.salon_id = $1 AND k.tur = 'karantina'", [s1.id]))!.id;
    assert.equal(await o().vt.tx((db) => sorgular.ilkKarantinaKonumu(db)), harita);
  });
});
