import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KatmanlarCevabi } from '#paylasilan/sozlesme/belge-merkezi-katman.ts';
import type { BelgeAyrintisi } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { katmanKaynagiKaydet } from './kaynak.ts';
import { KATMAN_ILETILERI } from './kurallar.ts';

// 4184 katmanlar: kök revizyonun üstünde bölüm katmanı; karar 3 a yetkisi (görmek herkese, düzenlemek bölüme, örtü satın almaya).
// Sentetik PDF, ORN- adlar.
const PAROLA = 'dogru-parola-1';
const pdf = (): Buffer => Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(2500)]);
const ozetOf = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const BALON = { sayfa: 1, oge: { tur: 'raptiye', x: 40, y: 40, renk: 'done' } };
const ORTU = { sayfa: 1, oge: { tur: 'ortu', x: 10, y: 10, g: 120, y2: 30 } };
const step = (): Buffer => Buffer.concat([Buffer.from('ISO-10303-21;\nHEADER;\n'), randomBytes(1500)]);

interface Oturum { cerez: string; id: number }

describe('çizim katmanları (4184, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Oturum;
  let kalite: Oturum;
  let satinAlma: Oturum;
  let mudur: Oturum;
  let operator: Oturum;
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  async function girisYap(rolKodu: string | null, yoneticiId: number | null): Promise<Oturum> {
    const kullaniciAdi = `katman-${(sayac += 1)}`;
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null && yoneticiId !== null) {
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
        await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }

  const gonder = (o: Oturum, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: o.cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });
  const okuHam = (o: Oturum, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: o.cerez } });
  async function oku<T>(o: Oturum, yol: string): Promise<T> {
    const c = await okuHam(o, yol);
    assert.equal(c.statusCode, 200, c.body);
    return c.json<T>();
  }

  // Kişi yönetici rolüyle doğar; yalnız verilen işlemleri taşıyan geçici rol atanır.
  async function islemliKisi(islemler: string[]): Promise<Oturum> {
    const kullaniciAdi = `katman-${(sayac += 1)}`;
    const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${kullaniciAdi.replace('-', '_')}`]);
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol?.id, islem]);
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const kisi = await rolAta(db, yonetici.id, yeni, rol?.id ?? 0);
      for (const r of kisi.roller) if (r.id !== rol?.id) await rolAl(db, yonetici.id, yeni, r.id);
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }

  async function belgeAc(ad: string, yayinda = true, tur: 'pdf' | 'step' = 'pdf'): Promise<{ id: number; revizyonId: number }> {
    const icerik = tur === 'pdf' ? pdf() : step();
    const ozet = ozetOf(icerik);
    let c = await gonder(yonetici, `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    assert.equal(c.statusCode, 200, c.body);
    c = await gonder(yonetici, '/cizimler', tur === 'pdf'
      ? { ad, tur: 'teknik-resim', ozet, dosyaAdi: 'orn.pdf' }
      : { ad, tur: '3b-model', ozet, dosyaAdi: 'orn.step' });
    assert.equal(c.statusCode, 200, c.body);
    const b = c.json<BelgeAyrintisi>();
    const revizyonId = b.revizyonlar[0]!.id;
    if (yayinda) {
      c = await gonder(yonetici, `/cizimler/${b.id}/revizyonlar/${revizyonId}/yayinla`, { surum: b.surum });
      assert.equal(c.statusCode, 200, c.body);
    }
    return { id: b.id, revizyonId };
  }
  const katmanYolu = (b: { id: number; revizyonId: number }): string => `/cizimler/${b.id}/revizyonlar/${b.revizyonId}/katmanlar`;

  before(async () => {
    ortam = await testVeritabaniKur('belge_merkezi_katman');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonetici = await girisYap(null, null);
    kalite = await girisYap('kalite', yonetici.id);
    satinAlma = await girisYap('satin_alma', yonetici.id);
    mudur = await girisYap('mudur', yonetici.id);
    operator = await girisYap('operator', yonetici.id);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('KT-1 kalite kendi katmanını açar; çizimi gören herkes görür, düzenleyemez', async () => {
    const b = await belgeAc('ORN-Flans KT1');
    const c = await gonder(kalite, katmanYolu(b), { ad: 'Ölçü balonları', bolum: 'kalite', tur: 'isaret', ogeler: [BALON] });
    assert.equal(c.statusCode, 200, c.body);
    const k = await oku<KatmanlarCevabi>(mudur, katmanYolu(b));
    assert.deepEqual(k.katmanlar.map((x) => [x.ad, x.bolum, x.tur, x.ogeler.length, x.duzenler, x.acan.id]), [['Ölçü balonları', 'kalite', 'isaret', 1, false, kalite.id]]);
    assert.equal(k.izinler.acar.includes('kalite'), false, 'kalite yetkisi olmayan kalite katmanı açamaz');
    assert.equal(k.izinler.disaVerir, false);
    const kk = await oku<KatmanlarCevabi>(kalite, katmanYolu(b));
    assert.equal(kk.katmanlar[0]!.duzenler, true);
    assert.deepEqual(kk.izinler.acar, ['kalite']);
  });

  test('KT-2 çizimi görmeyen okuyamaz; başka bölümün katmanı açılamaz ve değiştirilemez', async () => {
    const b = await belgeAc('ORN-Flans KT2');
    assert.equal((await okuHam(operator, katmanYolu(b))).statusCode, 403);
    let c = await gonder(kalite, katmanYolu(b), { ad: 'x', bolum: 'satin-alma', tur: 'isaret', ogeler: [] });
    assert.equal(c.statusCode, 403, c.body);
    assert.match(c.body, new RegExp(KATMAN_ILETILERI.bolumYetkisi));
    c = await gonder(satinAlma, katmanYolu(b), { ad: 'Dış üretim', bolum: 'satin-alma', tur: 'ortu', ogeler: [ORTU] });
    assert.equal(c.statusCode, 200, c.body);
    const katman = c.json<KatmanlarCevabi>().katmanlar[0]!;
    c = await gonder(kalite, `/cizimler/${b.id}/katmanlar/${katman.id}/degistir`, { ad: 'Değişti', ogeler: [], surum: katman.surum });
    assert.equal(c.statusCode, 403, c.body);
    c = await gonder(kalite, `/cizimler/${b.id}/katmanlar/${katman.id}/kaldir`, { surum: katman.surum });
    assert.equal(c.statusCode, 403, c.body);
  });

  test('KT-3 örtü yalnız satın almada; işaret katmanına örtü öğesi konmaz', async () => {
    const b = await belgeAc('ORN-Flans KT3');
    let c = await gonder(yonetici, katmanYolu(b), { ad: 'Kalite örtüsü', bolum: 'kalite', tur: 'ortu', ogeler: [] });
    assert.equal(c.statusCode, 400, c.body);
    assert.match(c.body, new RegExp(KATMAN_ILETILERI.ortuBolum));
    c = await gonder(kalite, katmanYolu(b), { ad: 'Balon', bolum: 'kalite', tur: 'isaret', ogeler: [ORTU] });
    assert.equal(c.statusCode, 400, c.body);
    assert.match(c.body, new RegExp(KATMAN_ILETILERI.ortuTur));
    const k = await oku<KatmanlarCevabi>(satinAlma, katmanYolu(b));
    assert.deepEqual(k.izinler, { acar: ['satin-alma'], disaVerir: true });
  });

  test('KT-4 taslak revizyona katman konmaz; aynı bölümde aynı ad iki kez açılmaz', async () => {
    const t = await belgeAc('ORN-Flans KT4 taslak', false);
    let c = await gonder(yonetici, katmanYolu(t), { ad: 'x', bolum: 'cizim', tur: 'isaret', ogeler: [] });
    assert.equal(c.statusCode, 400, c.body);
    assert.match(c.body, new RegExp(KATMAN_ILETILERI.taslak));
    assert.deepEqual((await oku<KatmanlarCevabi>(yonetici, katmanYolu(t))).izinler.acar, []);
    const b = await belgeAc('ORN-Flans KT4');
    c = await gonder(kalite, katmanYolu(b), { ad: 'Balonlar', bolum: 'kalite', tur: 'isaret', ogeler: [] });
    assert.equal(c.statusCode, 200, c.body);
    c = await gonder(kalite, katmanYolu(b), { ad: 'balonlar', bolum: 'kalite', tur: 'isaret', ogeler: [] });
    assert.equal(c.statusCode, 409, c.body);
    assert.match(c.body, new RegExp(KATMAN_ILETILERI.adTekil));
    c = await gonder(kalite, katmanYolu(b), { ad: 'ORN-IŞIK', bolum: 'kalite', tur: 'isaret', ogeler: [] });
    assert.equal(c.statusCode, 200, c.body);
    c = await gonder(kalite, katmanYolu(b), { ad: 'orn-ışık', bolum: 'kalite', tur: 'isaret', ogeler: [] });
    assert.equal(c.statusCode, 409, 'Türkçe harf farkı aynı ad sayılır');
  });

  test('KT-5 değiştirme sürümle; eski sürüm 409; kaldırılan listeden çıkar ve aynı ad yeniden açılır', async () => {
    const b = await belgeAc('ORN-Flans KT5');
    let c = await gonder(kalite, katmanYolu(b), { ad: 'Balonlar', bolum: 'kalite', tur: 'isaret', ogeler: [] });
    const k = c.json<KatmanlarCevabi>().katmanlar[0]!;
    c = await gonder(kalite, `/cizimler/${b.id}/katmanlar/${k.id}/degistir`, { ad: 'Balonlar Rev C', ogeler: [BALON, BALON], surum: k.surum });
    assert.equal(c.statusCode, 200, c.body);
    const d = c.json<KatmanlarCevabi>().katmanlar[0]!;
    assert.deepEqual([d.ad, d.ogeler.length, d.surum], ['Balonlar Rev C', 2, k.surum + 1]);
    c = await gonder(kalite, `/cizimler/${b.id}/katmanlar/${k.id}/degistir`, { ad: 'Eski', ogeler: [], surum: k.surum });
    assert.equal(c.statusCode, 409, c.body);
    c = await gonder(kalite, `/cizimler/${b.id}/katmanlar/${k.id}/kaldir`, { surum: d.surum });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(c.json<KatmanlarCevabi>().katmanlar, []);
    c = await gonder(kalite, katmanYolu(b), { ad: 'Balonlar Rev C', bolum: 'kalite', tur: 'isaret', ogeler: [] });
    assert.equal(c.statusCode, 200, c.body);
    const iz = await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM belge_merkezi_katman WHERE belge_id = $1 AND kaldirildi IS NOT NULL', [b.id]);
    assert.equal(iz?.n, 1, 'kaldırılan satır silinmez, izi kalır');
  });

  test('KT-6 kayıttaki bozuk öğe listeyi düşürmez, atlanır; başka belgenin katmanına belge yolundan dokunulmaz', async () => {
    const b = await belgeAc('ORN-Flans KT6');
    const c = await gonder(kalite, katmanYolu(b), { ad: 'Balonlar', bolum: 'kalite', tur: 'isaret', ogeler: [BALON] });
    const k = c.json<KatmanlarCevabi>().katmanlar[0]!;
    await vt().sorgu(`UPDATE belge_merkezi_katman SET ogeler = ogeler || '[{"sayfa":1,"oge":{"tur":"bilinmez"}}]'::jsonb WHERE id = $1`, [k.id]);
    const okunan = await oku<KatmanlarCevabi>(kalite, katmanYolu(b));
    assert.equal(okunan.katmanlar[0]!.ogeler.length, 1);
    const baska = await belgeAc('ORN-Flans KT6 başka');
    const d = await gonder(kalite, `/cizimler/${baska.id}/katmanlar/${k.id}/kaldir`, { surum: k.surum });
    assert.equal(d.statusCode, 404, d.body);
  });

  test('KT-7 bölüm işlemi olup çizimi görmeyen katman açamaz, değiştiremez, kaldıramaz', async () => {
    const b = await belgeAc('ORN-Flans KT7');
    const gormeyen = await islemliKisi(['kalite-merkezi.yaz']);
    let c = await gonder(gormeyen, katmanYolu(b), { ad: 'Balonlar', bolum: 'kalite', tur: 'isaret', ogeler: [] });
    assert.equal(c.statusCode, 403, c.body);
    c = await gonder(kalite, katmanYolu(b), { ad: 'Balonlar', bolum: 'kalite', tur: 'isaret', ogeler: [BALON] });
    assert.equal(c.statusCode, 200, c.body);
    const k = c.json<KatmanlarCevabi>().katmanlar[0]!;
    c = await gonder(gormeyen, `/cizimler/${b.id}/katmanlar/${k.id}/degistir`, { ad: 'Değişti', ogeler: [], surum: k.surum });
    assert.equal(c.statusCode, 403, c.body);
    c = await gonder(gormeyen, `/cizimler/${b.id}/katmanlar/${k.id}/kaldir`, { surum: k.surum });
    assert.equal(c.statusCode, 403, c.body);
    const kalan = await oku<KatmanlarCevabi>(kalite, katmanYolu(b));
    assert.deepEqual(kalan.katmanlar.map((x) => [x.ad, x.surum]), [['Balonlar', k.surum]]);
  });

  test('KT-8 değiştirirken işaret katmanına örtü öğesi konmaz; 500 öğe sınırı aşılmaz', async () => {
    const b = await belgeAc('ORN-Flans KT8');
    let c = await gonder(kalite, katmanYolu(b), { ad: 'Balonlar', bolum: 'kalite', tur: 'isaret', ogeler: [] });
    const k = c.json<KatmanlarCevabi>().katmanlar[0]!;
    c = await gonder(kalite, `/cizimler/${b.id}/katmanlar/${k.id}/degistir`, { ad: 'Balonlar', ogeler: [BALON, ORTU], surum: k.surum });
    assert.equal(c.statusCode, 400, c.body);
    assert.match(c.body, new RegExp(KATMAN_ILETILERI.ortuTur));
    c = await gonder(kalite, `/cizimler/${b.id}/katmanlar/${k.id}/degistir`, { ad: 'Balonlar', ogeler: Array.from({ length: 501 }, () => BALON), surum: k.surum });
    assert.equal(c.statusCode, 400, c.body);
    assert.equal((await oku<KatmanlarCevabi>(kalite, katmanYolu(b))).katmanlar[0]!.ogeler.length, 0);
  });

  test('KT-9 PDF olmayan yayındaki revizyona katman açılmaz', async () => {
    const m = await belgeAc('ORN-Flans KT9 model', true, 'step');
    const c = await gonder(yonetici, katmanYolu(m), { ad: 'Notlar', bolum: 'cizim', tur: 'isaret', ogeler: [] });
    assert.equal(c.statusCode, 400, c.body);
    assert.match(c.body, new RegExp(KATMAN_ILETILERI.pdfDegil));
    assert.deepEqual((await oku<KatmanlarCevabi>(yonetici, katmanYolu(m))).izinler.acar, []);
  });

  test('KT-10 (4184-3) kaynaklı katmanlar kök revizyonun belge, revizyon ve dosya özetiyle istenir; taslak ve PDF olmayan revizyonda istenmez', async () => {
    const istenen: unknown[] = [];
    const DAIRE = { sayfa: 1, oge: { tur: 'daire', x: 5, y: 5, g: 20, y2: 20, renk: 'stop' } } as const;
    const birak = katmanKaynagiKaydet(async (_db, kok) => {
      istenen.push(kok);
      return [{ anahtar: 'deneme-1', kaynak: 'toplanti', ad: 'ORN-Toplantı', alt: '1 işaret', ogeler: [DAIRE], balonlar: [] }];
    });
    try {
      const b = await belgeAc('ORN-Flans KT10');
      const k = await oku<KatmanlarCevabi>(mudur, katmanYolu(b));
      assert.equal(k.kaynakli.at(-1)?.anahtar, 'deneme-1');
      assert.deepEqual(k.kaynakli.at(-1)?.ogeler, [DAIRE]);
      const ozet = await vt().tek<{ ozet: string }>('SELECT ozet FROM belge_merkezi_revizyon WHERE id = $1', [b.revizyonId]);
      assert.deepEqual(istenen, [{ belgeId: b.id, revizyonId: b.revizyonId, ozet: ozet?.ozet }]);
      const t = await belgeAc('ORN-Flans KT10 taslak', false);
      const m = await belgeAc('ORN-Flans KT10 model', true, 'step');
      assert.deepEqual((await oku<KatmanlarCevabi>(yonetici, katmanYolu(t))).kaynakli, []);
      assert.deepEqual((await oku<KatmanlarCevabi>(yonetici, katmanYolu(m))).kaynakli, []);
      assert.equal(istenen.length, 1, 'taslak ve 3B revizyonda kaynak sorulmaz');
    } finally { birak(); }
  });
});
