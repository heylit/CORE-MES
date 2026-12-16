import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { TdAyrintiCevabi, TdCevap } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { TD_SORULAR } from '#paylasilan/tedarikci-degerlendirme-sorulari.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 4513 D2: ilk değerlendirme formu. Form satın almada (.tedarikci-degerlendir); Kalite ve planlama görür, yazamaz. Doğrulama
// sunucudadır; puan bütün cevaplardan sunucuda hesaplanır, boş cevapta null.
describe('Tedarikçi ilk değerlendirme formu (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonId = 0;
  const cerez: Record<string, string> = {};
  let firma = 0;
  let musteri = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function girisYap(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const rol = async (kod: string) => (await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yonId, yeni, await rol(rolKodu));
      await rolAl(db, yonId, yeni, await rol('yonetici'));
    });
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  }
  const istek = (rol: string, method: 'GET' | 'POST', url: string, payload?: object) =>
    app.inject({ method, url: `/api${url}`, headers: { cookie: cerez[rol]! }, ...(payload ? { payload } : {}) });
  const ayrinti = async (rol = 'satin_alma'): Promise<TdAyrintiCevabi> => {
    const r = await istek(rol, 'GET', `/kalite-merkezi/tedarikci-degerlendirmeleri/firma/${String(firma)}`);
    assert.equal(r.statusCode, 200, r.body);
    return r.json() as TdAyrintiCevabi;
  };
  const cevap = (soruNo: string, x: Partial<TdCevap> = {}): TdCevap => ({ soruNo, cevap: 'evet', gerekce: null, belgeKimligi: null, gecerlilikBitis: null, ...x });

  before(async () => {
    ortam = await testVeritabaniKur('km_td_form');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'tdf-yon', parola: PAROLA }));
    for (const rol of ['satin_alma', 'kalite', 'planlama_proje']) cerez[rol] = await girisYap(`tdf-${rol.replace('_', '-')}`, rol);
    cerez.satin_alma_2 = await girisYap('tdf-satin-alma-2', 'satin_alma');
    const ekle = async (ad: string, tur: string) =>
      (await vt().tek<{ id: number }>('INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, $2, $3) RETURNING id', [ad, tur, yonId]))!.id;
    firma = await ekle('Deneme Tedarik', 'tedarikci');
    musteri = await ekle('Deneme Müşteri', 'musteri');
  });
  after(async () => {
    await app?.close();
    await ortam?.kaldir();
  });

  test('değerlendirme yokken kart boş gelir; puan ve durum uydurulmaz', async () => {
    const a = await ayrinti('kalite');
    assert.equal(a.degerlendirme, null);
    assert.deepEqual([a.durum, a.ilkPuan, a.gecmis.length], [null, null, 0]);
  });

  test('açma: yalnız .tedarikci-degerlendir; müşteri firması 400; ikinci açık değerlendirme 409', async () => {
    for (const rol of ['kalite', 'planlama_proje']) {
      const r = await istek(rol, 'POST', `/kalite-merkezi/tedarikci-degerlendirmeleri/firma/${String(firma)}/ac`);
      assert.equal(r.statusCode, 403, rol);
    }
    assert.equal((await istek('satin_alma', 'POST', `/kalite-merkezi/tedarikci-degerlendirmeleri/firma/${String(musteri)}/ac`)).statusCode, 400);
    const r = await istek('satin_alma', 'POST', `/kalite-merkezi/tedarikci-degerlendirmeleri/firma/${String(firma)}/ac`);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal((await istek('satin_alma_2', 'POST', `/kalite-merkezi/tedarikci-degerlendirmeleri/firma/${String(firma)}/ac`)).statusCode, 409);
    const a = await ayrinti();
    assert.deepEqual([a.degerlendirme?.tur, a.degerlendirme?.asama, a.gecmis.length], ['ilk', 'taslak', 1]);
  });

  test('cevap: U/D yasak soruda ve gerekçesiz U/D 400; Kalite yazamaz 403; eski sürüm 409', async () => {
    const d = (await ayrinti()).degerlendirme!;
    const yol = `/kalite-merkezi/tedarikci-degerlendirmeleri/${String(d.id)}/cevaplar`;
    assert.equal((await istek('satin_alma', 'POST', yol, { surum: d.surum, cevaplar: [cevap('3.2', { cevap: 'ud', gerekce: 'Deneme' })] })).statusCode, 400);
    assert.equal((await istek('satin_alma', 'POST', yol, { surum: d.surum, cevaplar: [cevap('1.1', { cevap: 'ud' })] })).statusCode, 400);
    assert.equal((await istek('satin_alma', 'POST', yol, { surum: d.surum, cevaplar: [cevap('3.1')] })).statusCode, 400);
    assert.equal((await istek('kalite', 'POST', yol, { surum: d.surum, cevaplar: [cevap('1.1')] })).statusCode, 403);
    assert.equal((await istek('satin_alma', 'POST', yol, { surum: d.surum + 5, cevaplar: [cevap('1.1')] })).statusCode, 409);
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_td_cevap WHERE degerlendirme_id = $1', [d.id]))!.n, 0);
  });

  test('belge sorusu: başka değerlendirmeye bağlı olmayan belge 400; yüklenen belge ve bitişle Evet kabul', async () => {
    const d = (await ayrinti()).degerlendirme!;
    const icerik = Buffer.from('%PDF-1.4\n% Deneme ISO belgesi\n%%EOF\n');
    const ozet = createHash('sha256').update(icerik).digest('hex');
    const yol = `/kalite-merkezi/tedarikci-degerlendirmeleri/${String(d.id)}/cevaplar`;
    const belgeli = cevap('3.1', { belgeKimligi: ozet, gecerlilikBitis: '2099-12-31' });
    assert.equal((await istek('satin_alma', 'POST', yol, { surum: d.surum, cevaplar: [belgeli] })).statusCode, 400);
    assert.equal((await istek('satin_alma', 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') })).statusCode, 200);
    const b = await istek('satin_alma', 'POST', `/kalite-merkezi/tedarikci-degerlendirmeleri/${String(d.id)}/belgeler`, { ozet, ad: 'ORN-ISO9001.pdf' });
    assert.equal(b.statusCode, 200, b.body);
    const r = await istek('satin_alma', 'POST', yol, { surum: d.surum, cevaplar: [belgeli] });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal((r.json() as { puan: number | null }).puan, null);
    const a = await ayrinti('kalite');
    assert.equal(a.degerlendirme?.cevaplar.find((c) => c.soruNo === '3.1')?.belgeAdi, 'ORN-ISO9001.pdf');
    const indir = await istek('planlama_proje', 'GET', `/kalite-merkezi/tedarikci-degerlendirmeleri/${String(d.id)}/belgeler/${ozet}`);
    assert.equal(indir.statusCode, 200);
  });

  test('bütün cevaplar gelince puan sunucuda hesaplanır; ikinci yazan değerlendirenlere girer', async () => {
    const d = (await ayrinti()).degerlendirme!;
    const yol = `/kalite-merkezi/tedarikci-degerlendirmeleri/${String(d.id)}/cevaplar`;
    const kalan = TD_SORULAR.filter((s) => s.no !== '3.1' && s.no !== '1.1').map((s) => cevap(s.no, { cevap: s.ters === true || s.belge === true ? 'hayir' : 'evet' }));
    const r1 = await istek('satin_alma', 'POST', yol, { surum: d.surum, cevaplar: kalan });
    assert.equal(r1.statusCode, 200, r1.body);
    assert.equal((r1.json() as { puan: number | null }).puan, null);
    const r2 = await istek('satin_alma_2', 'POST', yol, { surum: (r1.json() as { surum: number }).surum, cevaplar: [cevap('1.1', { cevap: 'hayir' })] });
    assert.equal(r2.statusCode, 200, r2.body);
    // Belge soruları: 3.1 Evet (geçerli), öteki beş belge sorusu Hayır. Yönetim 4/5, Kalite 10/10, Tasarım 12/13, Tesis 3/6, Bilişim 3/4.
    const beklenen = (10 * 0.8 + 8 + 20 + 7 + 20 * (12 / 13) + 10 + 8 + 7 + 5 * 0.5 + 5 * 0.75);
    assert.ok(Math.abs((r2.json() as { puan: number }).puan - beklenen) < 1e-9);
    const satir = await vt().tek<{ puan: string; riskli: boolean }>('SELECT puan::text, kalite_riskli AS riskli FROM kalite_merkezi_td_degerlendirme WHERE id = $1', [d.id]);
    assert.ok(Math.abs(Number(satir?.puan) - beklenen) < 1e-4);
    assert.equal(satir?.riskli, false);
    assert.equal((await ayrinti()).degerlendirme?.degerlendirenler.length, 2);
  });

  test('onaya gönderilmiş değerlendirmenin cevabı değişmez (409)', async () => {
    const d = (await ayrinti()).degerlendirme!;
    await vt().sorgu("UPDATE kalite_merkezi_td_degerlendirme SET asama = 'onay_bekliyor' WHERE id = $1", [d.id]);
    const r = await istek('satin_alma', 'POST', `/kalite-merkezi/tedarikci-degerlendirmeleri/${String(d.id)}/cevaplar`, { surum: d.surum, cevaplar: [cevap('1.1')] });
    assert.equal(r.statusCode, 409);
  });
});
