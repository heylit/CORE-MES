import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { satinAlmaEkiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { planGirdisi } from './plan-girdisi.ts';

// 1280 a, kart 1329: planın malzeme fiyatı Satın Alma'dandır. Ek, kg fiyatını tarihiyle başvuru olarak taşır; teslimi olmayan malzemede alış
// fiyatı null (sıfır uydurulmaz). Fiyat yalnız finans.maliyet-oku taşıyana dolar. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const YOL = '/api/plan/satin-alma-eki';

describe('Planlama satın alma eki: malzeme fiyatları (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let cubuk = 0;
  let fiyatsiz = 0;
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.vt; };

  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function islemliKisi(kullaniciAdi: string, islemler: string[]): Promise<string> {
    const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${kullaniciAdi}`]);
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol?.id, islem]);
    await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const kisi = await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
      for (const r of kisi.roller) if (r.id !== rol?.id) await rolAl(db, yoneticiId, yeni, r.id);
    });
    return girisCerezi(kullaniciAdi);
  }
  const oku = async (cerez: string) => {
    const c = await app.inject({ method: 'GET', url: YOL, headers: { cookie: cerez } });
    assert.equal(c.statusCode, 200, c.body);
    return satinAlmaEkiCevabi.parse(c.json());
  };
  const kart = async (sira: number, kalite: string) => (await ortam!.sahip.tek<{ no: number }>(
    `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
     VALUES ($1, 'hammadde', 'PKG-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
    [`pkg-dnm-${String(sira)}`, sira, JSON.stringify({ id: `pkg-dnm-${String(sira)}`, grade: kalite, form: 'cubuk', com: { ad: `Deneme ${kalite}`, birim: 'kg' } }), yoneticiId],
  ))?.no ?? 0;

  before(async () => {
    ortam = await testVeritabaniKur('plan_kg_fiyati');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yonetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('PKG-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    cubuk = await kart(1, 'DENEME-PK');
    fiyatsiz = await kart(2, 'DENEME-YOK');
  });
  after(async () => { await ortam?.kaldir(); });

  test('PKG-01: kg fiyatı tarihiyle eke gelir, teslimsiz malzemede alış fiyatı null; fiyatı hiç olmayan malzeme listede yok', async () => {
    const yonetici = await girisCerezi('yonetici');
    const bugun = (await vt().tek<{ g: string }>('SELECT current_date::text AS g'))!.g;
    const ekle = await app.inject({
      method: 'POST', url: '/api/satin-alma-kg-fiyatlari/ekle', headers: { cookie: yonetici, 'istek-kimligi': crypto.randomUUID() },
      payload: { satirlar: [{ kaliteKodu: 'DENEME-PK', form: 'cubuk', kgFiyati: '150', paraBirimi: 'TRY', gecerlilik: bugun, aciklama: '' }] },
    });
    assert.equal(ekle.statusCode, 200, ekle.body);
    const f = (await oku(yonetici)).malzemeFiyatlari;
    assert.ok(f);
    assert.deepEqual(f.find((x) => x.kod === String(cubuk)), {
      kod: String(cubuk), finansFiyati: null, alisFiyati: null, teslimSayisi: 0,
      kg: { kaliteKodu: 'DENEME-PK', form: 'cubuk', gecerlilik: bugun, kgFiyati: 150, paraBirimi: 'TRY', tlKgFiyati: 150, tlBirimFiyati: 150 },
    });
    assert.equal(f.some((x) => x.kod === String(fiyatsiz)), false);
  });

  test('PKG-02: maliyeti görmeyen plan okuyucusu fiyat almaz; maliyeti gören alır', async () => {
    const planci = await oku(await islemliKisi('planci', ['recete-rota.oku', 'sayfa.malzemeler']));
    assert.equal(planci.malzemeFiyatlari, null);
    assert.ok(planci.tedarikTerminleri);
    const maliyetci = await oku(await islemliKisi('maliyetci', ['recete-rota.oku', 'sayfa.malzemeler', 'finans.maliyet-oku']));
    assert.equal(maliyetci.malzemeFiyatlari?.find((x) => x.kod === String(cubuk))?.kg?.tlBirimFiyati, 150);
  });

  test('4675: planlama ile Reçete ve Rota aynı fiyatı okur: önce Finans, yoksa kg fiyatı; maliyeti görmeyene ikisi de gelmez', async () => {
    const yonetici = await girisCerezi('yonetici');
    const receteMaliyeti = async (cerez: string) => {
      const c = await app.inject({ method: 'GET', url: '/api/recete-rota/durum', headers: { cookie: cerez } });
      assert.equal(c.statusCode, 200, c.body);
      return c.json<{ maliyet: { malzeme: Record<string, unknown> } | null }>().maliyet;
    };
    const planFiyati = async (no: number) => (await oku(yonetici)).malzemeFiyatlari?.find((x) => x.kod === String(no));

    assert.deepEqual((await receteMaliyeti(yonetici))?.malzeme, { [String(cubuk)]: { birimMaliyet: '150.0000', paraBirimi: 'TRY', surum: null, kaynak: 'satin-alma' } });
    assert.equal((await planFiyati(cubuk))?.finansFiyati, null);

    // Teslim alınmış siparişi (birim fiyat 90) ve kg fiyatı olan malzeme: Finans maliyeti girilmedikçe planın fiyatı alış ortalaması kalır.
    const alisli = await kart(3, 'DENEME-PK');
    const sh = ortam!.sahip;
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await sh.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, alisli]);
    await sh.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, 96001, 'Deneme talep', $2, $2, 'siparis_verildi')", [t, yoneticiId]);
    await sh.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'Deneme kalem', $3)", [t, kl, katalog]);
    await sh.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi) VALUES ($1, $2, 'TRY', current_date)", [t, tk]);
    await sh.sorgu('INSERT INTO satin_alma_teklif_satiri (talep_id, teklif_id, kalem_id, birim_fiyat) VALUES ($1, $2, $3, 90)', [t, tk, kl]);
    await sh.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await sh.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    const satir = (await sh.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'kg') RETURNING id", [t, tk, kl]))!.id;
    await sh.sorgu('INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, kisi_id) VALUES ($1, 960001, 10, $2)', [satir, yoneticiId]);
    const a = await planFiyati(alisli);
    assert.deepEqual([a?.finansFiyati, a?.alisFiyati, a?.teslimSayisi, a?.kg?.tlBirimFiyati], [null, 90, 1, 150]);

    for (const no of [cubuk, fiyatsiz]) {
      const c = await app.inject({
        method: 'POST', url: '/api/finans/maliyetler/malzeme/yaz', headers: { cookie: yonetici, 'istek-kimligi': crypto.randomUUID() },
        payload: { anahtar: no, birimMaliyet: 120, surum: null },
      });
      assert.equal(c.statusCode, 200, c.body);
    }
    const finans = { birimMaliyet: '120.0000', paraBirimi: 'TRY', surum: 1, kaynak: 'finans' };
    assert.deepEqual((await receteMaliyeti(yonetici))?.malzeme, {
      [String(cubuk)]: finans, [String(fiyatsiz)]: finans,
      [String(alisli)]: { birimMaliyet: '150.0000', paraBirimi: 'TRY', surum: null, kaynak: 'satin-alma' },
    });
    assert.equal((await planFiyati(cubuk))?.finansFiyati, 120);
    assert.deepEqual(await planFiyati(fiyatsiz), { kod: String(fiyatsiz), finansFiyati: 120, alisFiyati: null, teslimSayisi: 0, kg: null });

    assert.equal(await receteMaliyeti(await girisCerezi('planci')), null);
  });

  test('5459: müşterinin gönderdiği malzeme planda da 0; alışı, Finans maliyeti ve kg fiyatı okunmaz, fiyatı hiç olmayan da listededir', async () => {
    const yonetici = await girisCerezi('yonetici');
    const firma = (await ortam!.sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    const [kgli, hicsiz] = [await kart(11, 'DENEME-PK'), await kart(12, 'DENEME-YOK2')];
    const oku2 = async () => {
      const l = (await oku(yonetici)).malzemeFiyatlari ?? [];
      return [kgli, hicsiz, cubuk].map((no) => l.find((x) => x.kod === String(no))?.finansFiyati);
    };
    assert.deepEqual(await oku2(), [null, undefined, 120]);
    await ortam!.sahip.sorgu(`UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', '{"tedarik": ["Müşteri malzemesi"]}') WHERE no = ANY($1::int[])`, [[kgli, hicsiz, cubuk], firma]);
    assert.deepEqual(await oku2(), [0, 0, 0]);
  });
});

// Birleşme (girdi.js tmiFiyatlar): fiyat her okumada ekten kurulur. Örnek degerlendirme.test.ts'inkinin en azıdır.
describe('Plan girdisi: malzeme fiyatı Satın Alma ekinden (1329)', () => {
  const KAYIT = {
    version: 7, savedAt: 9,
    items: [{ id: 'H1', code: 'H1', name: 'Ornek cubuk', type: 'ham', unit: 'kg', cost: 10, stock: 100, plan: { kod: 'H1', ad: 'Ornek cubuk', birim: 'kg', stok: 100, birimFiyat: 10, tedarikGun: 5, muayeneGun: 0 } }],
    opdefs: [], machines: [], routes: {}, orders: [],
  };
  const calisma = {
    surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
    rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 4 },
    param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null,
  };
  const KG = { kaliteKodu: 'DENEME-PK', form: 'cubuk', gecerlilik: '2026-10-01', kgFiyati: 12, paraBirimi: 'TRY', tlKgFiyati: 12, tlBirimFiyati: 12 };
  const malzeme = (malzemeFiyatlari: unknown): Record<string, unknown> | undefined => {
    const ek = malzemeFiyatlari === undefined ? {} : { malzemeFiyatlari };
    const g = planGirdisi({ calisma, kayit: KAYIT, kaynak: { durum: { wcs: [], stations: [], machines: [], people: [], cal: { shifts: [], holidays: [] } }, ek }, bugun: '2026-10-19' });
    assert.ok(g);
    return ((g.S as { D: { malzemeler: Record<string, unknown>[] } }).D.malzemeler).find((m) => m.kod === 'H1');
  };

  test('PKG-03: alış varsa birim fiyat odur; yoksa kg fiyatından tahmini; ikisi de yoksa null; okunamayan (null) fiyat taşınmaz', () => {
    const alis = malzeme([{ kod: 'H1', alisFiyati: 9.5, teslimSayisi: 2, kg: KG }]);
    assert.deepEqual([alis?.birimFiyat, alis?.fiyatTahmini, alis?.kgRef], [9.5, undefined, { kalite: 'DENEME-PK', form: 'cubuk', tarih: '2026-10-01', tlKg: 12, kgFiyati: 12, paraBirimi: 'TRY' }]);
    const tahmini = malzeme([{ kod: 'H1', alisFiyati: null, teslimSayisi: 0, kg: KG }]);
    assert.deepEqual([tahmini?.birimFiyat, tahmini?.fiyatTahmini], [12, true]);
    // 4675: Finans maliyeti alış ortalamasının ve kg tahmininin yerine geçer; tahmini sayılmaz. Sıfır da girilmiş fiyattır.
    const finans = malzeme([{ kod: 'H1', finansFiyati: 7, alisFiyati: 9.5, teslimSayisi: 2, kg: KG }]);
    assert.deepEqual([finans?.birimFiyat, finans?.fiyatTahmini], [7, undefined]);
    assert.equal(malzeme([{ kod: 'H1', finansFiyati: 0, alisFiyati: null, teslimSayisi: 0, kg: KG }])?.birimFiyat, 0);
    const yok = malzeme([]);
    assert.deepEqual([yok?.birimFiyat, 'kgRef' in (yok ?? {})], [null, false]);
    assert.equal(malzeme(null)?.birimFiyat, null);
    // Alanı taşımayan ek (fiyatı okumayan eski çağıran) kaynağın fiyatına dokunmaz.
    assert.equal(malzeme(undefined)?.birimFiyat, 10);
  });
});
