import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { operasyonOnerileriCevabi, type OperasyonOnerileriCevabi } from '#paylasilan/sozlesme/proses-kural.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 4406 (CAPP K2) D4: özellikten operasyon önerisi ucu. Şekil geometri modülünün özetinden: model Çizim Merkezi uçlarıyla yayınlanır, analiz,
// yüz ve özellik satırları geometri'nin yazacağı biçimde doğrudan konur (geometri iç dosyası ithal edilmez). Kurallar ucun kendisiyle yazılır.
describe('proses: operasyon önerisi ucu (4406; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let sayac = 0;
  const cerez: Record<string, string> = {};
  const tip: Record<string, number> = {};
  const kart: Record<string, number> = {};

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: unknown }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez[kim] ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined };
  }
  async function tamam<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<T> {
    const c = await istek(kim, yontem, yol, govde);
    assert.equal(c.durum, 200, `${yontem} ${yol}: ${JSON.stringify(c.govde)}`);
    return c.govde as T;
  }
  const sorgu = (q: Record<string, string | number | string[]>) => {
    const p = new URLSearchParams();
    for (const [a, d] of Object.entries(q)) for (const x of Array.isArray(d) ? d : [d]) p.append(a, String(x));
    return `/proses/operasyon-onerileri?${p.toString()}`;
  };
  const oner = async (q: Record<string, string | number | string[]> = {}, kim = 'proses'): Promise<OperasyonOnerileriCevabi> =>
    operasyonOnerileriCevabi.parse(await tamam(kim, 'GET', sorgu(q)));
  async function giris(ad: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez[ad] = String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function kisi(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol!.id);
      for (const r of k.roller) if (r.id !== rol!.id) await rolAl(db, yoneticiId, id, r.id);
    });
    await giris(ad);
  }
  async function kartAc(ad: string): Promise<number> {
    sayac += 1;
    const no = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORN-OK-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ok-${String(sayac)}`, sayac, JSON.stringify({ id: `ok-${String(sayac)}`, com: { ad } }), yoneticiId]))!.no;
    kart[ad] = no;
    return no;
  }
  type Belge = { id: number; ad: string; surum: number; revizyonlar: { id: number }[] };
  interface Ozellik { tur: string; cap?: number | null; derinlik?: number | null; gecis?: boolean | null; yaricap?: number; ic?: boolean; ust?: number; genislik?: number; keskin?: boolean; eksen?: string }
  // analiz: 'yok' yalnız yayınlı model; 'hata' analiz işi hatalı; 'yuzsuz' analiz var, yüz özeti yok (tanıma yapılmadı); dizi: tanınan özellikler.
  // eskiOzet: analiz satırı başka içeriğe ait (model dosyası değişti, eski analiz duruyor).
  // tanima: analizin tanıma sürümü (2 güncel); serbestAlan: altı düz yüze (600 mm²) eklenen bspline yüzün alanı.
  async function model(malzemeNo: number, analiz: 'yok' | 'hata' | 'yuzsuz' | Ozellik[], eskiOzet = false, { tanima = 2, serbestAlan = 0 } = {}): Promise<void> {
    const icerik = Buffer.from(`ISO-10303-21;\n/* ORN ${String(malzemeNo)} */\nEND-ISO-10303-21;\n`);
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await tamam('yonetici', 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    const ad = `ORN model ${String(malzemeNo)}`;
    const c = await tamam<{ belgeler: Belge[] }>('yonetici', 'POST', `/cizimler/malzemeler/${String(malzemeNo)}/belge-ekle`, { ad, tur: '3b-model', ozet, dosyaAdi: 'orn.step' });
    const b = c.belgeler.find((x) => x.ad === ad)!;
    const rev = b.revizyonlar[0]!.id;
    await tamam('yonetici', 'POST', `/cizimler/${String(b.id)}/revizyonlar/${String(rev)}/yayinla`, { surum: b.surum });
    if (analiz === 'yok') return;
    if (analiz === 'hata') {
      await o().sahip.sorgu(
        `INSERT INTO geometri_is (revizyon_id, belge_id, ozet, dosya_turu, durum, hata_metni) VALUES ($1, $2, $3, 'step', 'hata', 'ORN okunamadı')`, [rev, b.id, ozet]);
      return;
    }
    await o().sahip.sorgu(
      `INSERT INTO geometri_analiz (revizyon_id, belge_id, ozet, motor, kutu_x_mm, kutu_y_mm, kutu_z_mm, obb_a_mm, obb_b_mm, obb_c_mm, cap_mm, obb_yon,
         hacim_mm3, alan_mm2, govde_sayisi, kapali, ucgen_sayisi, hesap_suresi_ms, tanima_surumu)
       VALUES ($1, $2, $3, 'deneme', 120, 80, 60, 120, 80, 60, 140, '{1,0,0,0,1,0,0,0,1}', 576000, 38400, 1, true, 12, 1, $4)`, [rev, b.id, eskiOzet ? 'e'.repeat(64) : ozet, tanima]);
    if (analiz === 'yuzsuz') return;
    await o().sahip.sorgu(
      `INSERT INTO geometri_yuz (revizyon_id, sira, tur, ters, alan_mm2, motor) SELECT $1, g, 'duzlem', false, 100, 'deneme' FROM generate_series(1, 6) g`, [rev]);
    if (serbestAlan > 0) {
      await o().sahip.sorgu(`INSERT INTO geometri_yuz (revizyon_id, sira, tur, ters, alan_mm2, motor) VALUES ($1, 7, 'bspline', false, $2, 'deneme')`, [rev, serbestAlan]);
    }
    for (const [i, x] of analiz.entries()) {
      await o().sahip.sorgu(
        `INSERT INTO geometri_ozellik (revizyon_id, sira, tur, ust_sira, cap_mm, yaricap_mm, derinlik_mm, gecis, ic, eksen, konum, genislik_mm, keskin, yuzler, motor)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, '{1}', 'deneme')`,
        [rev, i + 1, x.tur, x.ust ?? null, x.cap ?? null, x.yaricap ?? null, x.derinlik ?? null, x.gecis ?? null, x.ic ?? null,
          x.eksen ?? (x.tur === 'delik' ? '{0,0,-1}' : null), x.tur === 'delik' ? `{${String(10 * i)},0,60}` : null, x.genislik ?? null, x.keskin ?? null]);
    }
  }
  const kural = (kosul: string, esik: number | null, deger: string | null, tipKodu: string, ek: Record<string, unknown> = {}) =>
    tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/operasyon-kurallari/ekle', {
      sira: 10, kosul, esik, deger, operasyonTipiId: tip[tipKodu], tanim: null, ...ek,
    });

  before(async () => {
    ortam = await testVeritabaniKur('proses_oneri');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('proses', 'proses_muhendisi');
    await kisi('operator', 'operator');
    for (const t of await ortam.sahip.sorgu<{ id: number; kod: string }>("SELECT id, kod FROM istasyonlar_operasyon_tipi WHERE kod IN ('TRN', 'DLM', 'KLV', 'ISL', 'CPK', 'FRZ', 'TST')")) tip[t.kod] = t.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-OK-', 0) ON CONFLICT (onek) DO NOTHING");
    await kartAc('delikli');
    await kartAc('yuzsuz');
    await kartAc('analizsiz');
    await kartAc('hatali');
    await kartAc('modelsiz');
    await kartAc('eskianaliz');
    await model(kart.delikli!, [
      { tur: 'delik', cap: 8, derinlik: 50, gecis: false }, { tur: 'delik', cap: 8, derinlik: 50, gecis: false },
      { tur: 'delik', cap: 6, derinlik: 48.6, gecis: false }, { tur: 'pah' }, { tur: 'radyus', yaricap: 1.5, ic: true },
    ]);
    await model(kart.yuzsuz!, 'yuzsuz');
    await model(kart.analizsiz!, 'yok');
    await model(kart.hatali!, 'hata');
    await model(kart.eskianaliz!, [{ tur: 'pah' }], true);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yetki ve kart: proses.oku yok 403, oturumsuz 401; olmayan kart 404; kural yokken boş ve kural sayısı 0', async () => {
    assert.equal((await istek('operator', 'GET', sorgu({}))).durum, 403);
    assert.equal((await istek('yok', 'GET', sorgu({}))).durum, 401);
    assert.equal((await istek('proses', 'GET', sorgu({ malzemeNo: 2147483000 }))).durum, 404);
    assert.deepEqual(await oner(), { sekil: 'kartsiz', kuralSayisi: 0, degerlendirilmeyen: 0, bakilmayanlar: [], oneriler: [] });
  });

  test('çok grup tek öneri (Test 1), aynı tip iki kural iki öneri (Test 2); sıra kural sırası; pasif kural ve pasif tipli kural öneri vermez', async () => {
    await o().sahip.sorgu('DELETE FROM proses_operasyon_kurali');
    await kural('delik-ld', 5, 'kor', 'DLM', { sira: 30, tanim: 'ORN derin delme' });
    await kural('pah', null, null, 'CPK', { sira: 20 });
    await kural('ic-radyus-alti', 2, null, 'CPK', { sira: 40 });
    const pasif = await kural('havsa', null, null, 'FRZ', { sira: 5 });
    await tamam('proses', 'POST', `/proses/operasyon-kurallari/${String(pasif.id)}/kaydet`, { sira: 5, kosul: 'pah', esik: null, deger: null, operasyonTipiId: tip.FRZ, tanim: null, surum: pasif.surum, aktif: false });
    await kural('pah', null, null, 'TST', { sira: 1 });
    await o().sahip.sorgu('UPDATE istasyonlar_operasyon_tipi SET aktif = false WHERE id = $1', [tip.TST]);
    try {
      const c = await oner({ malzemeNo: kart.delikli! });
      assert.equal(c.sekil, 'tamam');
      assert.equal(c.kuralSayisi, 3, 'pasif kural ve pasif tipli kural sayılmaz');
      assert.equal(c.degerlendirilmeyen, 0);
      assert.deepEqual(c.oneriler.map((x) => [x.sira, x.operasyonTipi.kod, x.tanim, x.neden]), [
        [20, 'CPK', 'Çapak alma', '1 pah'],
        [30, 'DLM', 'ORN derin delme', 'Kör delik Ø6, derinlik 48,6: L/D 8,1 ≥ 5'],
        [40, 'CPK', 'Çapak alma', 'İç köşe radyüsü R1,5 ≤ 2 mm'],
      ]);
    } finally {
      await o().sahip.sorgu('UPDATE istasyonlar_operasyon_tipi SET aktif = true WHERE id = $1', [tip.TST]);
    }
  });

  test('analiz durumları ayrı (Test 3): şekil kuralı değerlendirilmez ve sayılır, metin kuralı her durumda çalışır; tip tanımasızda da okunur', async () => {
    await o().sahip.sorgu('DELETE FROM proses_operasyon_kurali');
    await kural('pah', null, null, 'CPK', { sira: 10 });
    await kural('tip', null, 'prizmatik', 'FRZ', { sira: 20 });
    await kural('metin', null, 'ısıl işlem', 'ISL', { sira: 30 });
    const metin = { sartnameNotu: 'ORN: ISIL İŞLEM sonrası taşlama' };
    const beklenen: [string, number | undefined, string, number, string[]][] = [
      ['kartsiz', undefined, 'kartsiz', 2, ['ISL']],
      ['modelsiz', kart.modelsiz, 'model-yok', 2, ['ISL']],
      ['analizsiz', kart.analizsiz, 'analiz-bekliyor', 2, ['ISL']],
      ['hatali', kart.hatali, 'analiz-hatali', 2, ['ISL']],
      ['eski analiz (dosya değişti)', kart.eskianaliz, 'analiz-bekliyor', 2, ['ISL']],
      ['yuzsuz (Risk k1)', kart.yuzsuz, 'ozellik-yok', 1, ['FRZ', 'ISL']],
      ['delikli', kart.delikli, 'tamam', 0, ['CPK', 'FRZ', 'ISL']],
    ];
    for (const [ad, no, sekil, degerlendirilmeyen, kodlar] of beklenen) {
      const c = await oner({ ...metin, ...(no === undefined ? {} : { malzemeNo: no }) });
      assert.deepEqual([c.sekil, c.degerlendirilmeyen, c.oneriler.map((x) => x.operasyonTipi.kod)], [sekil, degerlendirilmeyen, kodlar], ad);
    }
    assert.deepEqual((await oner({ malzemeNo: kart.delikli! })).oneriler.map((x) => x.operasyonTipi.kod), ['CPK', 'FRZ'], 'metin yoksa metin kuralı tutmaz');
  });

  test('metin ve sertifika sorgudan (Test 4): kayıtlı ön rotanın notu değil, formdaki kaydedilmemiş metin kazanır', async () => {
    await o().sahip.sorgu('DELETE FROM proses_operasyon_kurali');
    await kural('metin', null, 'nitrasyon', 'ISL', { sira: 10 });
    await kural('sertifika', null, 'fai', 'KLV', { sira: 20, tanim: 'ORN ilk parça ölçümü' });
    await tamam('proses', 'POST', '/proses/on-rotalar/ekle', {
      tanim: 'ORN kayıtlı', malzemeNo: kart.delikli, hamMalzeme: null, hamOlcu: null, sartnameNotu: 'ORN nitrasyon', ustId: null, balonNo: null, miktar: null,
      teminTipi: 'uretim', sertifikalar: ['fai'], notlar: null, operasyonlar: [],
    });
    assert.deepEqual((await oner({ malzemeNo: kart.delikli!, sartnameNotu: 'ORN sertleştirme' })).oneriler, [], 'kayıtlı not ve sertifika okunmaz');
    const c = await oner({ malzemeNo: kart.delikli!, notlar: 'ORN NİTRASYON', sertifika: ['ppap', 'fai'] });
    assert.deepEqual(c.oneriler.map((x) => [x.operasyonTipi.kod, x.tanim, x.neden]), [
      ['ISL', 'Islah', 'Notlarda "nitrasyon"'], ['KLV', 'ORN ilk parça ölçümü', 'Sertifika gereksinimi: FAI (AS9102)'],
    ]);
    assert.equal((await istek('proses', 'GET', sorgu({ sertifika: 'yok-boyle' }))).durum, 400);
  });

  test('PRS-K4 cep ve kanal koşulları uçtan: güncel modelde nedenle önerir; eski modelde yalnız yeni koşullar bakılmaz ve nedeni döner', async () => {
    await o().sahip.sorgu('DELETE FROM proses_operasyon_kurali');
    const cepler: Ozellik[] = [
      { tur: 'pah' }, { tur: 'cep', derinlik: 30, yaricap: 5, keskin: false, eksen: '{0,0,-1}' }, { tur: 'kanal', derinlik: 4, genislik: 8, eksen: '{-1,0,0}' },
      { tur: 'delik', cap: 6, derinlik: 10, gecis: false, eksen: '{0,-1,0}' },
    ];
    await model(await kartAc('cepli'), cepler, false, { serbestAlan: 200 });
    await model(await kartAc('eskitanima'), [{ tur: 'pah' }], false, { tanima: 1 });
    await kural('pah', null, null, 'CPK', { sira: 5 });
    await kural('cep', null, null, 'FRZ', { sira: 10 });
    await kural('cep-derinlik-orani', 6, null, 'FRZ', { sira: 20 });
    await kural('kanal', null, null, 'FRZ', { sira: 30 });
    await kural('isleme-yonu', 3, null, 'FRZ', { sira: 40 });
    await kural('serbest-yuzey', 25, null, 'TST', { sira: 50 });
    const c = await oner({ malzemeNo: kart.cepli! });
    assert.deepEqual(c.bakilmayanlar, []);
    assert.deepEqual(c.oneriler.map((x) => x.neden), [
      '1 pah', 'Cep derinlik 30, köşe R5', 'Cep derinlik 30, köşe R5: oran 6 ≥ 6', 'Kanal 8 mm, derinlik 4', '3 işleme yönü (delik, cep, kanal) ≥ 3', 'Serbest yüzey %25 ≥ %25',
    ]);
    const e = await oner({ malzemeNo: kart.eskitanima! });
    assert.deepEqual([e.sekil, e.degerlendirilmeyen, e.bakilmayanlar, e.oneriler.map((x) => x.neden)],
      ['tamam', 4, [{ neden: 'yeniden-okunuyor', sayi: 4 }], ['1 pah']]);
    assert.deepEqual((await oner({ malzemeNo: kart.modelsiz! })).bakilmayanlar, [{ neden: 'sekil', sayi: 6 }]);
  });

  test('öneri hiçbir şey yazmaz: kural ve ön rota tabloları değişmez', async () => {
    const say = async () => (await o().sahip.tek<{ k: string; r: string }>(
      'SELECT (SELECT count(*) FROM proses_operasyon_kurali)::text AS k, (SELECT count(*) FROM proses_on_rota)::text AS r'))!;
    const once = await say();
    await oner({ malzemeNo: kart.delikli!, notlar: 'ORN nitrasyon', sertifika: 'fai' });
    assert.deepEqual(await say(), once);
  });
});
