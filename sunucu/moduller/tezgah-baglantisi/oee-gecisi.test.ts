import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { tezgahGecisCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import * as deneme from './deneme-servis.ts';
import { tezgahCalismaAraliklari } from './oee-gecisi.ts';
import { okumaYaz } from './sorgular.ts';

// 4400 (kart a): "OEE'yi tezgâhtan al" geçişi; gerçek PostgreSQL. Cihaz adları ve makine kodları uydurmadır.
const PAROLA = 'dogru-parola-1';
const AN = Date.parse('2099-10-05T09:00:00Z');
const dk = (n: number) => AN + n * 60_000;
const hazir = async () => true;

describe('OEE geçişi (4400, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let yonetici = '';
  let operator = '';
  let makineA = 0;
  let makineB = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const giris = async (kullaniciAdi: string) => {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  };
  const post = (cerez: string, cihaz: string, ne: 'oee-ac' | 'oee-kapat', payload?: object) =>
    app.inject({ method: 'POST', url: `/api/tezgah-baglantisi/deneme/gecis/${cihaz}/${ne}`, headers: { cookie: cerez }, payload });
  const satirlar = (makineId: number) => o().sahip.sorgu<{ baslangic: Date; bitis: Date | null; acan: number; kapatan: number | null }>(
    'SELECT baslangic, bitis, acan_kisi_id AS acan, kapatan_kisi_id AS kapatan FROM tezgah_oee_gecisi WHERE makine_id = $1 ORDER BY id', [makineId]);
  const yonetic = () => o().vt.tx(async (db) => (await kullaniciYukle(db, yoneticiId))!);

  before(async () => {
    ortam = await testVeritabaniKur('tezoee');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yonetici', kullaniciAdi: 'deneme-yonetici', parola: PAROLA }));
    yonetici = await giris('deneme-yonetici');
    const roller = (await app.inject({ method: 'GET', url: '/api/roller', headers: { cookie: yonetici } })).json() as { roller: { id: number; ad: string }[] };
    const operatorRolu = roller.roller.find((r) => r.ad === 'Operatör')!.id;
    await ortam.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'Deneme Operator', kullaniciAdi: 'deneme-operator', parola: PAROLA });
      const kisi = await rolAta(db, yoneticiId, id, operatorRolu);
      for (const r of kisi.roller) if (r.id !== operatorRolu) await rolAl(db, yoneticiId, id, r.id);
    });
    operator = await giris('deneme-operator');
    makineA = (await ortam.sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad) VALUES ('ORN-OG1', 'ORN tezgah') RETURNING id"))!.id;
    makineB = (await ortam.sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad) VALUES ('ORN-OG2', 'ORN tezgah') RETURNING id"))!.id;
    const ozet = { durum: 'calisiyor' as const, calisma: 'ACTIVE', mod: 'AUTOMATIC', program: null, sayac: 1, takim: null, isMiliHizi: null, isMiliYuku: null, isMiliSicakligi: null, ilerleme: null, alarm: null };
    await ortam.vt.tx(async (db) => {
      for (const c of ['ORN-OG1', 'ORN-OG2', 'ORN-OG3']) await okumaYaz(db, c, ozet, [], new Date(AN));
    });
    for (const [c, id] of [['ORN-OG1', makineA], ['ORN-OG2', makineB]] as const) {
      await ortam.sahip.sorgu('INSERT INTO tezgah_makine_esleme (cihaz_adi, makine_id, cevrimde_parca, durus_esigi_dk, degistiren_kisi_id) VALUES ($1, $2, 1, 5, $3)', [c, id, yoneticiId]);
    }
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('göç: tablo boş başlar; ters sıra, kapatansız bitiş ve ikinci açık satır reddedilir, geçerli satır kabul edilir', async () => {
    const s = o().sahip;
    assert.equal((await s.tek<{ n: number }>('SELECT count(*)::int AS n FROM tezgah_oee_gecisi'))?.n, 0);
    const ekle = (bas: string, bit: string | null, kapatan: number | null) => s.sorgu(
      'INSERT INTO tezgah_oee_gecisi (makine_id, baslangic, bitis, acan_kisi_id, kapatan_kisi_id) VALUES ($1, $2, $3, $4, $5)', [makineB, bas, bit, yoneticiId, kapatan]);
    await assert.rejects(ekle('2099-01-02T00:00:00Z', '2099-01-01T00:00:00Z', yoneticiId), /tezgah_oee_gecisi_sira/);
    await assert.rejects(ekle('2099-01-01T00:00:00Z', '2099-01-02T00:00:00Z', null), /tezgah_oee_gecisi_kapanis/);
    await assert.rejects(ekle('2099-01-01T00:00:00Z', null, yoneticiId), /tezgah_oee_gecisi_kapanis/);
    await ekle('2099-01-01T00:00:00Z', '2099-01-02T00:00:00Z', yoneticiId);
    await ekle('2099-01-03T00:00:00Z', null, null);
    await assert.rejects(ekle('2099-01-04T00:00:00Z', null, null), /tezgah_oee_gecisi_acik/);
    await s.sorgu('DELETE FROM tezgah_oee_gecisi');
  });

  test('uç kapıları: yetkisiz 403, bilinmeyen tezgâh 404, eşlenmemiş 409, ölçütler tamam değilse 409; hiçbir şey yazılmaz', async () => {
    assert.equal((await post(operator, 'ORN-OG1', 'oee-ac')).statusCode, 403);
    assert.equal((await post(operator, 'ORN-OG1', 'oee-kapat')).statusCode, 403);
    assert.equal((await post(yonetici, 'ORN-YOK', 'oee-ac')).statusCode, 404);
    const eslenmemis = await post(yonetici, 'ORN-OG3', 'oee-ac');
    assert.equal(eslenmemis.statusCode, 409, eslenmemis.body);
    assert.match(eslenmemis.body, /eşlenmedi/);
    const hazirDegil = await post(yonetici, 'ORN-OG1', 'oee-ac', { baslangic: '2000-01-01T00:00:00Z' });
    assert.equal(hazirDegil.statusCode, 409, hazirDegil.body);
    assert.match(hazirDegil.body, /Geçiş ölçütleri tamam değil/);
    assert.deepEqual(await satirlar(makineA), []);
  });

  test('SmartES makinesi geçiş alamaz (409)', async () => {
    await o().sahip.sorgu(`INSERT INTO smartes_makine_durumu (makine_kodu, smartes_makine_id, durum, durum_baslangic, program_no, sayac, spindle_hizi, spindle_yuku, okundu)
      VALUES ('orn-og2', 9498, 'calisiyor', now(), NULL, NULL, NULL, NULL, now())`);
    try {
      await assert.rejects(o().vt.tx(async (db) => deneme.oeeGecisiAc(db, await yonetic(), 'ORN-OG2', AN, hazir)), /SmartES/);
      const g = tezgahGecisCevabi.parse(await o().vt.tx((db) => deneme.gecis(db, AN)));
      assert.equal(g.makineler.find((x) => x.cihazAdi === 'ORN-OG2')?.smartes, true);
    } finally {
      await o().sahip.sorgu("DELETE FROM smartes_makine_durumu WHERE makine_kodu = 'orn-og2'");
    }
    assert.deepEqual(await satirlar(makineB), []);
  });

  test('aç: an sunucunun; ikinci aç 409 ve an değişmez; kapat aralığı bitirir (gövdedeki an yok sayılır); yeniden aç yeni aralık, eski yerinde', async () => {
    const acik = tezgahGecisCevabi.parse(await o().vt.tx(async (db) => deneme.oeeGecisiAc(db, await yonetic(), 'ORN-OG1', AN, hazir)));
    const g = acik.makineler.find((x) => x.cihazAdi === 'ORN-OG1')?.oeeGecisi;
    assert.deepEqual([Date.parse(g?.baslangic ?? ''), g?.acan], [AN, 'Deneme Yonetici']);
    assert.equal(acik.makineler.find((x) => x.cihazAdi === 'ORN-OG2')?.oeeGecisi, null);
    await assert.rejects(o().vt.tx(async (db) => deneme.oeeGecisiAc(db, await yonetic(), 'ORN-OG1', dk(5), hazir)), /zaten tezgâhtan/);
    assert.deepEqual((await satirlar(makineA)).map((r) => [r.baslangic.getTime(), r.bitis]), [[AN, null]]);

    const once = Date.now();
    const kapat = await post(yonetici, 'ORN-OG1', 'oee-kapat', { bitis: '2000-01-01T00:00:00Z' });
    assert.equal(kapat.statusCode, 200, kapat.body);
    assert.equal(tezgahGecisCevabi.parse(kapat.json()).makineler.find((x) => x.cihazAdi === 'ORN-OG1')?.oeeGecisi, null);
    const [r] = await satirlar(makineA);
    assert.ok(r!.bitis !== null && r!.bitis.getTime() >= Math.max(once - 1000, AN), 'bitiş sunucu anı');
    assert.equal(r!.kapatan, yoneticiId);
    assert.equal((await post(yonetici, 'ORN-OG1', 'oee-kapat')).statusCode, 409, 'açık geçiş yok');

    const ikinciAn = r!.bitis.getTime() + 60_000;
    await o().vt.tx(async (db) => deneme.oeeGecisiAc(db, await yonetic(), 'ORN-OG1', ikinciAn, hazir));
    const l = await satirlar(makineA);
    assert.deepEqual(l.map((x) => [x.baslangic.getTime(), x.bitis?.getTime() ?? null]), [[AN, r!.bitis.getTime()], [ikinciAn, null]]);
  });

  test('aynı makineyle yeniden kaydedilen eşleme açık geçişi kapatmaz; eşlemesi değişen makinenin açık geçişi kapanır, silinmez', async () => {
    assert.equal((await satirlar(makineA)).at(-1)?.bitis, null);
    const ayni = await app.inject({ method: 'POST', url: '/api/tezgah-baglantisi/deneme/esleme/ORN-OG1/kaydet', headers: { cookie: yonetici }, payload: { makineId: makineA, cevrimdeParca: 2, durusEsigiDk: 7 } });
    assert.equal(ayni.statusCode, 200, ayni.body);
    assert.equal((await satirlar(makineA)).at(-1)?.bitis, null, 'yalnız çevrimde parça ve duruş eşiği değişti');
    const k = await app.inject({ method: 'POST', url: '/api/tezgah-baglantisi/deneme/esleme/ORN-OG1/kaydet', headers: { cookie: yonetici }, payload: { makineId: null, cevrimdeParca: 1, durusEsigiDk: 5 } });
    assert.equal(k.statusCode, 200, k.body);
    const l = await satirlar(makineA);
    assert.equal(l.length, 2);
    assert.ok(l.every((x) => x.bitis !== null && x.kapatan === yoneticiId));
  });

  test('çözücü: geçiş ve pencereyle kırpılmış çalışıyor ve bağlantı yok dilimleri; geçişsiz ya da pencere dışı geçişli makine yok', async () => {
    const s = o().sahip;
    await s.sorgu('DELETE FROM tezgah_oee_gecisi');
    // B: geçiş AN+60 .. AN+240; örnekler: önce bekliyor, AN+30 çalışıyor, AN+120 bağlantı yok, AN+150 çalışıyor, AN+300 bekliyor.
    await s.sorgu('INSERT INTO tezgah_oee_gecisi (makine_id, baslangic, bitis, acan_kisi_id, kapatan_kisi_id) VALUES ($1, $2, $3, $4, $4)', [makineB, new Date(dk(60)), new Date(dk(240)), yoneticiId]);
    await s.sorgu('INSERT INTO tezgah_oee_gecisi (makine_id, baslangic, bitis, acan_kisi_id, kapatan_kisi_id) VALUES ($1, $2, $3, $4, $4)', [makineA, new Date(dk(-600)), new Date(dk(-500)), yoneticiId]);
    for (const [n, durum] of [[-10, 'bekliyor'], [30, 'calisiyor'], [120, 'baglanti-yok'], [150, 'calisiyor'], [300, 'bekliyor']] as const) {
      await s.sorgu("INSERT INTO tezgah_ornek (cihaz_adi, zaman, durum, sayac) VALUES ('ORN-OG2', $1, $2, NULL)", [new Date(dk(n)), durum]);
    }
    await s.sorgu("UPDATE tezgah_okuma SET okundu = $1, durum = 'bekliyor' WHERE cihaz_adi = 'ORN-OG2'", [new Date(dk(300))]);
    const iso = (n: number) => new Date(dk(n)).toISOString();
    const c = await o().vt.tx((db) => tezgahCalismaAraliklari(db, [makineA, makineB], iso(0), iso(200)));
    assert.deepEqual([...c.keys()], [makineB], 'A geçişi pencereden önce bitti');
    assert.deepEqual(c.get(makineB), {
      gecisler: [{ baslangic: iso(60), bitis: iso(200) }],
      calisma: [{ baslangic: iso(60), bitis: iso(120) }, { baslangic: iso(150), bitis: iso(200) }],
      kopuk: [{ baslangic: iso(120), bitis: iso(150) }],
    });
    assert.equal((await o().vt.tx((db) => tezgahCalismaAraliklari(db, [], iso(0), iso(200)))).size, 0);
  });

  test('Risk k1: okuma şu an kesikse son okumadan eşik (2 x okuma aralığı) sonrası bağlantı yok sayılır; bağlantı yok hâlinde ek yok', async () => {
    const s = o().sahip;
    // Son okuma AN+170'te ve hâl çalışıyor: okuma servisi o andan beri susmuş.
    await s.sorgu("UPDATE tezgah_okuma SET okundu = $1, durum = 'calisiyor' WHERE cihaz_adi = 'ORN-OG2'", [new Date(dk(170))]);
    const iso = (n: number) => new Date(dk(n)).toISOString();
    const kes = new Date(dk(170) + 10_000).toISOString();
    const c = await o().vt.tx((db) => tezgahCalismaAraliklari(db, [makineB], iso(0), iso(200)));
    assert.deepEqual(c.get(makineB), {
      gecisler: [{ baslangic: iso(60), bitis: iso(200) }],
      calisma: [{ baslangic: iso(60), bitis: iso(120) }, { baslangic: iso(150), bitis: kes }],
      kopuk: [{ baslangic: iso(120), bitis: iso(150) }, { baslangic: kes, bitis: iso(200) }],
    });
    await s.sorgu("UPDATE tezgah_okuma SET durum = 'baglanti-yok' WHERE cihaz_adi = 'ORN-OG2'");
    const b = await o().vt.tx((db) => tezgahCalismaAraliklari(db, [makineB], iso(0), iso(200)));
    assert.deepEqual(b.get(makineB)?.calisma, [{ baslangic: iso(60), bitis: iso(120) }, { baslangic: iso(150), bitis: iso(200) }], 'son örnek çizgide; ek yok');
  });
});
