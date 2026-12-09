import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { GecikmeKaydiCevabi } from '#paylasilan/sozlesme/bildirim-gecikme.ts';
import type { AcikTakiplerCevabi, GecikenlerimCevabi, KademeAyarlariCevabi } from '#paylasilan/sozlesme/bildirim-kademe.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// 4319: gecikme kaydı okuma. Görünürlük Açık takipler ve Gecikenlerim ile aynıdır; tablo satırına neden ve aksiyon özeti gelir.
// Takip satırları doğrudan yazılır (motor bu dosyanın konusu değil). Veriler uydurmadır.
const KAYNAK = 'malzemeler.kart-onay' as const;
const OKUMA = 'malzemeler.onayla';

describe('gecikme kaydı (4319, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const rol = new Map<string, number>();
  let sayac = 0;
  interface Kisi { cerez: string; id: number }
  const PAROLA = 'dogru-parola-1';
  const vt = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function giris(ad: string, id: number): Promise<Kisi> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }
  async function kisi(rolKodu: string, ...ekIslemler: string[]): Promise<Kisi> {
    const ad = `gk-${String((sayac += 1))}`;
    const rolId = rol.get(rolKodu) ?? 0;
    for (const i of ekIslemler) await vt().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [rolId, i]);
    const id = await vt().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rolId);
      await rolAl(db, yoneticiId, yeni, rol.get('yonetici') ?? 0);
      return yeni;
    });
    return giris(ad, id);
  }
  const oku = (k: Kisi, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: k.cerez } });
  const kaydi = (k: Kisi, kayit: string) => oku(k, `/bildirim-kademe/gecikme?kaynak=${KAYNAK}&kayit=${encodeURIComponent(kayit)}`);
  const takip = (kayit: string, kademe: number, yapanlar: number[], ustler: number[]) => vt().sahip.sorgu(
    `INSERT INTO bildirim_kademe_takip (kaynak, kayit, no, baslik, yol, baslangic, kademe, gecikme_gun, yapanlar, ustler)
     VALUES ($1, $2, $3, 'Kart onayı', '/malzemeler', '2030-01-02', $4, $5, $6, $7)
     ON CONFLICT (kaynak, kayit) DO UPDATE SET kademe = $4, gecikme_gun = $5, yapanlar = $6, ustler = $7`,
    [KAYNAK, kayit, `ORN-MK-${kayit}`, kademe, kademe >= 3 ? kademe - 2 : null, yapanlar, ustler]);

  let yonetici: Kisi;
  let yapan: Kisi;
  let ust: Kisi;
  let okumayanYonetici: Kisi;
  let okumayan: Kisi;

  before(async () => {
    ortam = await testVeritabaniKur('bildirim_gecikme');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    for (const r of await ortam.vt.sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')) rol.set(r.kod, r.id);
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const tamYonetici = await giris('yonetici', yoneticiId);
    yonetici = await kisi('proses_muhendisi', 'bildirim.kademe-yonet', OKUMA);
    yapan = await kisi('kalite', OKUMA);
    ust = await kisi('kalite', OKUMA);
    okumayanYonetici = await kisi('depo', 'bildirim.kademe-yonet');
    okumayan = await kisi('operator');
    // Açık takipler ve Gecikenlerim yalnız açık kaynağı listeler.
    const a = (await oku(tamYonetici, '/bildirim-kademe/kaynaklar')).json<KademeAyarlariCevabi>().kaynaklar.find((k) => k.kaynak === KAYNAK)!;
    const ac = await app.inject({
      method: 'POST', url: `/api/bildirim-kademe/kaynaklar/${KAYNAK}/ayarla`, headers: { cookie: tamYonetici.cerez, 'istek-kimligi': randomUUID() },
      payload: { acik: true, k2Gun: a.k2Gun, k3Gun: a.k3Gun, k4Gun: a.k4Gun, k5Gun: a.k5Gun, epostaKademe: a.epostaKademe, serit: a.serit, kapatilamaz: a.kapatilamaz,
        yoneticiRolId: a.yoneticiRolId, k3Birim: a.k3Birim, surum: a.surum },
    });
    assert.equal(ac.statusCode, 200, ac.body);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('görünürlük: kademe yöneticisi ve Gecikti yapanı okur; K3 üstü, kaynağı okumayan yönetici ve ilgisiz kişi 403 alır', async () => {
    await takip('g1', 3, [yapan.id], [ust.id]);
    const r = await kaydi(yonetici, 'g1');
    assert.equal(r.statusCode, 200, r.body);
    const g = r.json<GecikmeKaydiCevabi>();
    assert.deepEqual([g.acik, g.kademe, g.no, g.kokNeden, g.surum, g.aksiyonlar.length, g.yazabilir], [true, 3, 'ORN-MK-g1', null, null, 0, true]);
    assert.equal(g.kimde.length, 1);
    const sorumlular = g.sorumlular.map((s) => s.id);
    assert.ok(sorumlular.includes(yapan.id) && sorumlular.includes(yonetici.id), 'yapan ve yönetici sorumlu olabilir');
    assert.ok(!sorumlular.includes(ust.id) && !sorumlular.includes(okumayan.id) && !sorumlular.includes(okumayanYonetici.id), 'satırı göremeyen sorumlu olamaz');
    assert.equal((await kaydi(yapan, 'g1')).statusCode, 200);
    assert.equal((await kaydi(ust, 'g1')).statusCode, 403, 'üst K4 öncesi görmez');
    assert.equal((await kaydi(okumayanYonetici, 'g1')).statusCode, 403, 'kaynağı okumayan yönetici görmez');
    assert.equal((await kaydi(okumayan, 'g1')).statusCode, 403);
    await takip('g1', 4, [yapan.id], [ust.id]);
    assert.equal((await kaydi(ust, 'g1')).statusCode, 200, 'üst Yöneticide kademesinde görür');
  });

  test('olmayan kayıt: yöneticiye 404, satırı göremeyene 403 (kaydın varlığı sızmaz); geçersiz kaynak 400', async () => {
    assert.equal((await kaydi(yonetici, 'yok')).statusCode, 404);
    assert.equal((await kaydi(yapan, 'yok')).statusCode, 403);
    assert.equal((await oku(yonetici, '/bildirim-kademe/gecikme?kaynak=bilinmeyen&kayit=g1')).statusCode, 400);
  });

  test('kapanmış gecikme yalnız yöneticiye okunur; neden, aksiyon ve eskalasyon geçmişi döner', async () => {
    await vt().sahip.sorgu(
      `INSERT INTO bildirim_gecikme (kaynak, kayit, no, baslik, kok_neden, aciklama, kapandi, kapanis_nedeni, degistiren_id, degisti)
       VALUES ($1, 'k1', 'ORN-MK-k1', 'Kart onayı', 'malzeme', 'Tedarik gecikti', now(), 'is-bitti', $2, now())`, [KAYNAK, yonetici.id]);
    await vt().sahip.sorgu("INSERT INTO bildirim_gecikme_aksiyonu (kaynak, kayit, metin, sorumlu_id, hedef, yazan_id) VALUES ($1, 'k1', 'Tedarikçiyi ara', $2, '2030-01-10', $3)",
      [KAYNAK, yapan.id, yonetici.id]);
    await vt().sahip.sorgu("INSERT INTO bildirim_kademe_defteri (kaynak, kayit, kademe, bildirildi, alici_sayisi) VALUES ($1, 'k1', 3, true, 2), ($1, 'k1', 4, true, 1)", [KAYNAK]);
    const r = await kaydi(yonetici, 'k1');
    assert.equal(r.statusCode, 200, r.body);
    const g = r.json<GecikmeKaydiCevabi>();
    assert.deepEqual([g.acik, g.kademe, g.kokNeden, g.aciklama, g.kapanisNedeni, g.surum, g.yazabilir], [false, null, 'malzeme', 'Tedarik gecikti', 'is-bitti', 1, false]);
    assert.deepEqual(g.aksiyonlar.map((a) => [a.metin, a.sorumluId, a.hedef, a.yapildi]), [['Tedarikçiyi ara', yapan.id, '2030-01-10', null]]);
    assert.deepEqual(g.defter.map((d) => [d.kademe, d.aliciSayisi]), [[3, 2], [4, 1]]);
    assert.notEqual(g.degistiren, null);
    assert.equal((await kaydi(yapan, 'k1')).statusCode, 403, 'iş kapanınca yapan görmez');
  });

  test('Açık takipler ve Gecikenlerim satırına kök neden ve son açık aksiyon özeti gelir; gecikmesiz satır boş özet', async () => {
    await takip('t1', 3, [yapan.id], []);
    await vt().sahip.sorgu("INSERT INTO bildirim_gecikme (kaynak, kayit, no, baslik, kok_neden) VALUES ($1, 't1', 'ORN-MK-t1', 'Kart onayı', 'kalite')", [KAYNAK]);
    await vt().sahip.sorgu(
      `INSERT INTO bildirim_gecikme_aksiyonu (kaynak, kayit, metin, sorumlu_id, yazan_id, yapildi) VALUES
         ($1, 't1', 'Eski aksiyon', $2, $2, NULL), ($1, 't1', 'Son aksiyon', $2, $2, NULL), ($1, 't1', 'Biten aksiyon', $2, $2, now())`, [KAYNAK, yapan.id]);
    const a = (await oku(yonetici, '/bildirim-kademe/acik-takipler')).json<AcikTakiplerCevabi>().kayitlar;
    const t1 = a.find((s) => s.kayit === 't1');
    assert.equal(t1?.kokNeden, 'kalite');
    assert.deepEqual([t1?.aksiyon?.metin, t1?.aksiyon?.digerAcik, t1?.aksiyon?.sorumlu !== null], ['Son aksiyon', 1, true]);
    assert.deepEqual([a.find((s) => s.kayit === 'g1')?.kokNeden, a.find((s) => s.kayit === 'g1')?.aksiyon], [null, null]);
    const b = (await oku(yapan, '/bildirim-kademe/gecikenlerim')).json<GecikenlerimCevabi>().kayitlar;
    assert.equal(b.find((s) => s.kayit === 't1')?.aksiyon?.metin, 'Son aksiyon');
  });
});
