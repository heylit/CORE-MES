import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { siparisSatiriOzetleri } from './disari.ts';
import { kaydir } from './test-tarihi.ts';

// 4323 D0: kalemin teslim takvimi (adet + termin) yazılır ve okunur; emre bağlı kalemde takvim satır kimliğiyle yerinde yazılır, emre bağlı satır silinmez.
const PAROLA = 'dogru-parola-1';

describe('siparisler teslim takvimi (4323, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let musteriId = 0;
  let mamulNo = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const gonder = (yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: yonetici, 'istek-kimligi': randomUUID() } });
  const oku = (yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: yonetici } });

  const kalem = (degisen: Record<string, unknown> = {}): Record<string, unknown> => ({
    malzemeNo: mamulNo, miktar: '90', birimFiyat: '10', termin: kaydir('2027-01-20'), aciklama: null, ...degisen,
  });
  const takvim = [{ adet: '30', termin: kaydir('2027-01-10') }, { adet: '60', termin: kaydir('2027-01-20') }];
  const govde = (satirlar: unknown[]): Record<string, unknown> => ({
    firmaId: musteriId, musteriSiparisNo: null, siparisTarihi: kaydir('2026-12-01'), termin: kaydir('2027-01-20'), kdvOrani: '20',
    odemeKosulu: null, aciklama: null, satirlar,
  });
  async function siparisAc(satirlar: unknown[]): Promise<SiparisAyrintisi> {
    const c = await gonder('/siparisler/ekle', govde(satirlar));
    assert.equal(c.statusCode, 200, c.body);
    return c.json<SiparisAyrintisi>();
  }
  const guncelle = (s: SiparisAyrintisi, satirlar: unknown[]): Promise<LightMyRequestResponse> =>
    gonder(`/siparisler/${s.id}/guncelle`, { ...govde(satirlar), surum: s.surum });
  const ozet = (s: SiparisAyrintisi) => (s.satirlar[0]?.teslimTakvimi ?? []).map((t) => [t.sira, Number(t.adet), t.termin]);
  async function emirAc(satirId: number, takvimId: number | null): Promise<number> {
    return (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, siparis_satiri_id, siparis_takvim_id)
       VALUES ($1, 'P', 'Deneme', 30, $2, $3, $4, $5) RETURNING id`,
      [`ORN-TT-${randomUUID().slice(0, 8)}`, yoneticiId, mamulNo, satirId, takvimId],
    ))!.id;
  }
  // Onaylanıp emre bağlanmış, sonra onayı geri alınmış sipariş: kalem kilitlidir (SIP-19), takvim yerinde yazılır.
  async function kilitliSiparis(bagliSira = 0): Promise<{ s: SiparisAyrintisi; satirId: number; takvimIdleri: number[]; emirId: number }> {
    const taslak = await siparisAc([kalem({ teslimTakvimi: takvim })]);
    const onayli = await gonder(`/siparisler/${taslak.id}/onayla`, { surum: taslak.surum });
    assert.equal(onayli.statusCode, 200, onayli.body);
    const o1 = onayli.json<SiparisAyrintisi>();
    const satir = o1.satirlar[0]!;
    const takvimIdleri = (satir.teslimTakvimi ?? []).map((t) => t.id);
    const emirId = await emirAc(satir.id, takvimIdleri[bagliSira]!);
    const geri = await gonder(`/siparisler/${o1.id}/onay-geri-al`, { surum: o1.surum, neden: 'Teslim takvimi değişti' });
    assert.equal(geri.statusCode, 200, geri.body);
    const s = geri.json<SiparisAyrintisi>();
    assert.equal(s.satirlar[0]?.emreBagli, true);
    return { s, satirId: satir.id, takvimIdleri, emirId };
  }

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_takvim');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme takvim', kullaniciAdi: 'takvim-1', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'takvim-1', parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    yonetici = String(c.headers['set-cookie']).split(';')[0] ?? '';
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-TT-', 0) ON CONFLICT (onek) DO NOTHING");
    mamulNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-tt-1', 'mamul', 'ORN-TT-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'orn-tt-1', com: { ad: 'ORN-Takvim mamul' } }), yoneticiId],
    ))!.no;
    const f = await gonder('/musteri-tedarikci/firmalar/ekle', { ad: 'ORN-Musteri Takvim', tur: 'musteri' });
    assert.equal(f.statusCode, 200, f.body);
    musteriId = f.json<{ firma: { id: number } }>().firma.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('4323: takvim kalemle yazılır ve sırasıyla okunur; takvimsiz kalem boş liste; satır özeti (emir tarafı) aynı takvimi taşır', async () => {
    const s = await siparisAc([kalem({ teslimTakvimi: takvim }), kalem({ miktar: '5' })]);
    assert.deepEqual(ozet(s), [[1, 30, kaydir('2027-01-10')], [2, 60, kaydir('2027-01-20')]]);
    assert.deepEqual(s.satirlar[1]?.teslimTakvimi, []);
    const okunan = (await oku(`/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    assert.deepEqual(okunan.satirlar[0]?.teslimTakvimi, s.satirlar[0]?.teslimTakvimi);
    const satirOzeti = (await o().vt.tx((db) => siparisSatiriOzetleri(db, [s.satirlar[0]!.id]))).get(s.satirlar[0]!.id);
    assert.deepEqual(satirOzeti?.teslimTakvimi, s.satirlar[0]?.teslimTakvimi);
  });

  test('4323: taslakta takvim gövdeyle yeniden yazılır; takvim verilmeyen yeni yazılan kalem takvimsiz kalır', async () => {
    const s = await siparisAc([kalem({ teslimTakvimi: takvim })]);
    const yeni = await guncelle(s, [kalem({ teslimTakvimi: [{ adet: '90', termin: kaydir('2027-01-15') }] })]);
    assert.equal(yeni.statusCode, 200, yeni.body);
    const y = yeni.json<SiparisAyrintisi>();
    assert.deepEqual(ozet(y), [[1, 90, kaydir('2027-01-15')]]);
    const bos = await guncelle(y, [kalem()]);
    assert.equal(bos.statusCode, 200, bos.body);
    assert.deepEqual(bos.json<SiparisAyrintisi>().satirlar[0]?.teslimTakvimi, []);
  });

  test('4323: gövde sınırı: 50 satırdan fazlası, sıfır adet ve tarihsiz satır 400; sipariş değişmez', async () => {
    const s = await siparisAc([kalem({ teslimTakvimi: takvim })]);
    const fazla = Array.from({ length: 51 }, () => ({ adet: '1', termin: kaydir('2027-01-10') }));
    for (const t of [fazla, [{ adet: '0', termin: kaydir('2027-01-10') }], [{ adet: '90', termin: null }]]) {
      const c = await guncelle(s, [kalem({ teslimTakvimi: t })]);
      assert.equal(c.statusCode, 400, c.body);
    }
    assert.deepEqual(ozet((await oku(`/siparisler/${s.id}`)).json<SiparisAyrintisi>()), ozet(s));
  });

  test('4323 (Risk v1): emre bağlı kalemde takvim yerinde yazılır, satır kimlikleri ve emrin bağı korunur; takvim verilmezse dokunulmaz', async () => {
    const { s, satirId, takvimIdleri } = await kilitliSiparis();
    const yeni = [{ id: takvimIdleri[0], adet: '30', termin: kaydir('2027-01-12') }, { id: takvimIdleri[1], adet: '60', termin: kaydir('2027-01-22') }];
    const c = await guncelle(s, [kalem({ id: satirId, teslimTakvimi: yeni })]);
    assert.equal(c.statusCode, 200, c.body);
    const g = c.json<SiparisAyrintisi>();
    assert.deepEqual((g.satirlar[0]?.teslimTakvimi ?? []).map((t) => [t.id, t.termin]), [[takvimIdleri[0], kaydir('2027-01-12')], [takvimIdleri[1], kaydir('2027-01-22')]]);
    const bag = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri WHERE siparis_takvim_id = $1', [takvimIdleri[0]]);
    assert.equal(bag?.n, 1);
    const dokunma = await guncelle(g, [kalem({ id: satirId })]);
    assert.equal(dokunma.statusCode, 200, dokunma.body);
    assert.deepEqual(dokunma.json<SiparisAyrintisi>().satirlar[0]?.teslimTakvimi, g.satirlar[0]?.teslimTakvimi);
  });

  test('4323 (Risk v1): emre bağlı takvim satırını çıkaran kayıt 409 anlamlı ileti; takvim ve sipariş değişmez; bağsız satır çıkarılır', async () => {
    const { s, satirId, takvimIdleri } = await kilitliSiparis();
    const ilkiCikar = await guncelle(s, [kalem({ id: satirId, teslimTakvimi: [] })]);
    assert.deepEqual([ilkiCikar.statusCode, ilkiCikar.json().mesaj], [409, 'Bu teslim satırının emri açıldı; önce emirde değiştirin.']);
    const okunan = (await oku(`/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    assert.deepEqual([okunan.surum, (okunan.satirlar[0]?.teslimTakvimi ?? []).map((t) => t.id)], [s.surum, takvimIdleri]);
    const ikinciyiCikar = await guncelle(s, [kalem({ id: satirId, teslimTakvimi: [{ id: takvimIdleri[0], adet: '90', termin: kaydir('2027-01-10') }] })]);
    assert.equal(ikinciyiCikar.statusCode, 200, ikinciyiCikar.body);
    assert.deepEqual((ikinciyiCikar.json<SiparisAyrintisi>().satirlar[0]?.teslimTakvimi ?? []).map((t) => [t.id, Number(t.adet)]), [[takvimIdleri[0], 90]]);
  });

  test('4323 (Risk r1): emre bağlı kalemde araya satır eklemek ya da önceki satırı silmek emrin bağlı satırını değiştirmez', async () => {
    const { s, satirId, takvimIdleri, emirId } = await kilitliSiparis(1);
    const bagliSatir = async () => (await o().sahip.tek<{ id: number; sira: number; adet: string; termin: string }>(
      `SELECT t.id, t.sira, t.adet::text AS adet, t.termin::text AS termin FROM uretim_emri e JOIN siparisler_teslim_takvimi t ON t.id = e.siparis_takvim_id
        WHERE e.id = $1`, [emirId]))!;
    const araya = await guncelle(s, [kalem({ id: satirId, teslimTakvimi: [
      { id: takvimIdleri[0], adet: '30', termin: kaydir('2027-01-10') },
      { adet: '5', termin: kaydir('2027-01-15') },
      { id: takvimIdleri[1], adet: '60', termin: kaydir('2027-01-20') },
    ] })]);
    assert.equal(araya.statusCode, 200, araya.body);
    const a = araya.json<SiparisAyrintisi>();
    assert.deepEqual((a.satirlar[0]?.teslimTakvimi ?? []).map((t) => [t.sira, t.id === takvimIdleri[1], Number(t.adet)]), [[1, false, 30], [2, false, 5], [3, true, 60]]);
    assert.deepEqual(await bagliSatir(), { id: takvimIdleri[1], sira: 3, adet: '60', termin: kaydir('2027-01-20') });
    const araId = a.satirlar[0]!.teslimTakvimi![1]!.id;
    const ilkiSil = await guncelle(a, [kalem({ id: satirId, teslimTakvimi: [
      { id: araId, adet: '35', termin: kaydir('2027-01-15') },
      { id: takvimIdleri[1], adet: '60', termin: kaydir('2027-01-20') },
    ] })]);
    assert.equal(ilkiSil.statusCode, 200, ilkiSil.body);
    assert.deepEqual((ilkiSil.json<SiparisAyrintisi>().satirlar[0]?.teslimTakvimi ?? []).map((t) => [t.id, t.sira, Number(t.adet)]), [[araId, 1, 35], [takvimIdleri[1], 2, 60]]);
    assert.deepEqual(await bagliSatir(), { id: takvimIdleri[1], sira: 2, adet: '60', termin: kaydir('2027-01-20') });
  });

  test('4323 (Risk r1): başka kalemin takvim kimliği bu kalemde yeni satır sayılır, o kalemin takvimine dokunulmaz; aynı kimlik iki kez 400', async () => {
    const baska = await siparisAc([kalem({ teslimTakvimi: takvim })]);
    const baskaIdleri = (baska.satirlar[0]?.teslimTakvimi ?? []).map((t) => t.id);
    const { s, satirId, takvimIdleri } = await kilitliSiparis();
    const c = await guncelle(s, [kalem({ id: satirId, teslimTakvimi: [
      { id: takvimIdleri[0], adet: '30', termin: kaydir('2027-01-10') },
      { id: baskaIdleri[1], adet: '60', termin: kaydir('2027-01-25') },
    ] })]);
    assert.equal(c.statusCode, 200, c.body);
    const g = c.json<SiparisAyrintisi>().satirlar[0]?.teslimTakvimi ?? [];
    assert.deepEqual([g[0]?.id, g[1]?.id === baskaIdleri[1], g[1]?.termin], [takvimIdleri[0], false, kaydir('2027-01-25')]);
    assert.deepEqual((await oku(`/siparisler/${baska.id}`)).json<SiparisAyrintisi>().satirlar[0]?.teslimTakvimi, baska.satirlar[0]?.teslimTakvimi);
    const cift = await guncelle(c.json<SiparisAyrintisi>(), [kalem({ id: satirId, teslimTakvimi: [
      { id: takvimIdleri[0], adet: '30', termin: kaydir('2027-01-10') }, { id: takvimIdleri[0], adet: '60', termin: kaydir('2027-01-20') },
    ] })]);
    assert.equal(cift.statusCode, 400, cift.body);
  });

  test('4323 göç: sıra 1-50, adet > 0, (satır, sıra) tekil, kalem silinince takvim silinir, emre bağlı satır silinmez', async () => {
    const s = await siparisAc([kalem({ teslimTakvimi: takvim })]);
    const satirId = s.satirlar[0]!.id;
    const ekle = (sira: number, adet: string) => o().sahip.sorgu(
      'INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4)', [satirId, sira, adet, kaydir('2027-01-10')]);
    const kisit = (ad: string) => (h: { constraint?: string }) => h.constraint === ad;
    await assert.rejects(ekle(0, '1'), kisit('siparisler_teslim_takvimi_sira'));
    await assert.rejects(ekle(51, '1'), kisit('siparisler_teslim_takvimi_sira'));
    await assert.rejects(ekle(3, '0'), kisit('siparisler_teslim_takvimi_adet'));
    await assert.rejects(ekle(1, '5'), kisit('siparisler_teslim_takvimi_tek'));
    await ekle(50, '1');
    const takvimId = s.satirlar[0]!.teslimTakvimi![0]!.id;
    const emirId = await emirAc(satirId, takvimId);
    await assert.rejects(o().sahip.sorgu('DELETE FROM siparisler_teslim_takvimi WHERE id = $1', [takvimId]), kisit('uretim_emri_siparis_takvim'));
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_takvim_id = NULL WHERE id = $1', [emirId]);
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = NULL WHERE id = $1', [emirId]);
    await o().sahip.sorgu('DELETE FROM siparisler_siparis_satiri WHERE id = $1', [satirId]);
    const kalan = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM siparisler_teslim_takvimi WHERE satir_id = $1', [satirId]);
    assert.equal(kalan?.n, 0);
  });
});
