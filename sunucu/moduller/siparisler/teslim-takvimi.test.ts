import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { TAKVIM_TERMINI_TAKVIMDEN, TAKVIM_TOPLAMI_TUTMUYOR } from '#paylasilan/teslim-takvimi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { siparisSatiriOzetleri } from './disari.ts';
import { kaydir } from './test-tarihi.ts';

// 4323 D0: kalemin teslim takvimi (adet + termin) yazılır ve okunur; emre bağlı kalemde takvim satır kimliğiyle yerinde yazılır, emre bağlı satır silinmez.
const PAROLA = 'dogru-parola-1';

describe('siparisler teslim takvimi (4323, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let operator = '';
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

  // Takvimli kalemde termin boş gider (form da öyle gönderir; kalem termini takvimden gelir).
  const kalem = (degisen: Record<string, unknown> = {}): Record<string, unknown> => ({
    malzemeNo: mamulNo, miktar: '90', birimFiyat: '10', termin: Array.isArray(degisen['teslimTakvimi']) && degisen['teslimTakvimi'].length > 0 ? null : kaydir('2027-01-20'),
    aciklama: null, ...degisen,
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
    const opId = await ortam.vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme takvim operator', kullaniciAdi: 'takvim-op', parola: PAROLA });
      const rol = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'operator'");
      const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
      await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
      return yeni;
    });
    assert.ok(opId > 0);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'takvim-op', parola: PAROLA } });
    operator = String(g.headers['set-cookie']).split(';')[0] ?? '';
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

  test('4323 (Risk v1, D2): emre bağlı takvim satırını çıkaran ya da adedini değiştiren kayıt 409 anlamlı ileti; takvim ve sipariş değişmez; bağsız satır çıkarılır', async () => {
    const { s, satirId, takvimIdleri } = await kilitliSiparis();
    const ilkiCikar = await guncelle(s, [kalem({ id: satirId, teslimTakvimi: [] })]);
    assert.deepEqual([ilkiCikar.statusCode, ilkiCikar.json().mesaj], [409, 'Bu teslim satırının emri açıldı; önce emirde değiştirin.']);
    const adedi = await guncelle(s, [kalem({ id: satirId, teslimTakvimi: [{ id: takvimIdleri[0], adet: '90', termin: kaydir('2027-01-10') }] })]);
    assert.deepEqual([adedi.statusCode, adedi.json().mesaj, adedi.json().alan], [409, 'Bu teslim satırının emri açıldı; önce emirde değiştirin.', 'satirlar.0.teslimTakvimi.0']);
    const okunan = (await oku(`/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    assert.deepEqual([okunan.surum, (okunan.satirlar[0]?.teslimTakvimi ?? []).map((t) => [t.id, Number(t.adet)])], [s.surum, [[takvimIdleri[0], 30], [takvimIdleri[1], 60]]]);
    const ikinciyiCikar = await guncelle(s, [kalem({ id: satirId, teslimTakvimi: [{ id: takvimIdleri[0], adet: '30', termin: kaydir('2027-01-10') }, { adet: '60', termin: kaydir('2027-01-25') }] })]);
    assert.equal(ikinciyiCikar.statusCode, 200, ikinciyiCikar.body);
    const yeni = ikinciyiCikar.json<SiparisAyrintisi>().satirlar[0]?.teslimTakvimi ?? [];
    assert.deepEqual([yeni[0]?.id, yeni[1]?.id === takvimIdleri[1], Number(yeni[1]?.adet)], [takvimIdleri[0], false, 60]);
  });

  test('4323 Risk n1: iptal edilmiş emre bağlı takvim satırı siparişten çıkarılır; emir kalır, bağı boşalır; açık emre bağlı satır yine 409', async () => {
    const { s, satirId, takvimIdleri, emirId } = await kilitliSiparis();
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = '2026-12-05T08:00:00Z' WHERE id = $1", [emirId]);
    const c = await guncelle(s, [kalem({ id: satirId, teslimTakvimi: [{ adet: '30', termin: kaydir('2027-01-12') }, { id: takvimIdleri[1], adet: '60', termin: kaydir('2027-01-20') }] })]);
    assert.equal(c.statusCode, 200, c.body);
    const yeni = c.json<SiparisAyrintisi>().satirlar[0]?.teslimTakvimi ?? [];
    assert.deepEqual([yeni.some((t) => t.id === takvimIdleri[0]), yeni[1]?.id], [false, takvimIdleri[1]]);
    const emir = await o().sahip.tek<{ durum: string; takvim: number | null }>('SELECT durum, siparis_takvim_id AS takvim FROM uretim_emri WHERE id = $1', [emirId]);
    assert.deepEqual(emir, { durum: 'iptal', takvim: null });
    const acik = await kilitliSiparis(1);
    const red = await guncelle(acik.s, [kalem({ id: acik.satirId, teslimTakvimi: [{ adet: '90', termin: kaydir('2027-01-20') }] })]);
    assert.deepEqual([red.statusCode, red.json().mesaj], [409, 'Bu teslim satırının emri açıldı; önce emirde değiştirin.']);
    const bag = await o().sahip.tek<{ takvim: number | null }>('SELECT siparis_takvim_id AS takvim FROM uretim_emri WHERE id = $1', [acik.emirId]);
    assert.equal(bag?.takvim, acik.takvimIdleri[1]);
  });

  test('4323 Risk n1: emri yalnız takvim satırına bağlı (kaleme bağsız) kilitsiz kalem silinemez ve takvimi yeniden yazılamaz (409); bağ yerinde', async () => {
    const s = await siparisAc([kalem({ teslimTakvimi: takvim }), kalem({ miktar: '5' })]);
    const takvimId = s.satirlar[0]!.teslimTakvimi![1]!.id;
    const emirId = await emirAc(s.satirlar[1]!.id, null);
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = NULL, siparis_takvim_id = $2 WHERE id = $1', [emirId, takvimId]);
    const kalemiSil = await guncelle(s, [kalem({ id: s.satirlar[1]!.id, miktar: '5' })]);
    assert.deepEqual([kalemiSil.statusCode, kalemiSil.json().mesaj, kalemiSil.json().alan], [409, 'Bu teslim satırının emri açıldı; önce emirde değiştirin.', 'satirlar']);
    const yenidenYaz = await guncelle(s, [kalem({ id: s.satirlar[0]!.id, teslimTakvimi: takvim }), kalem({ id: s.satirlar[1]!.id, miktar: '5' })]);
    assert.deepEqual([yenidenYaz.statusCode, yenidenYaz.json().alan], [409, 'satirlar.0.teslimTakvimi.1']);
    const bag = await o().sahip.tek<{ takvim: number | null }>('SELECT siparis_takvim_id AS takvim FROM uretim_emri WHERE id = $1', [emirId]);
    assert.equal(bag?.takvim, takvimId);
    const okunan = (await oku(`/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    assert.deepEqual([okunan.surum, okunan.satirlar.length, ozet(okunan)], [s.surum, 2, ozet(s)]);
  });

  test('4323 (Risk r1): emre bağlı kalemde araya satır eklemek ya da önceki satırı silmek emrin bağlı satırını değiştirmez', async () => {
    const { s, satirId, takvimIdleri, emirId } = await kilitliSiparis(1);
    const bagliSatir = async () => (await o().sahip.tek<{ id: number; sira: number; adet: string; termin: string }>(
      `SELECT t.id, t.sira, t.adet::text AS adet, t.termin::text AS termin FROM uretim_emri e JOIN siparisler_teslim_takvimi t ON t.id = e.siparis_takvim_id
        WHERE e.id = $1`, [emirId]))!;
    const araya = await guncelle(s, [kalem({ id: satirId, teslimTakvimi: [
      { id: takvimIdleri[0], adet: '25', termin: kaydir('2027-01-10') },
      { adet: '5', termin: kaydir('2027-01-15') },
      { id: takvimIdleri[1], adet: '60', termin: kaydir('2027-01-20') },
    ] })]);
    assert.equal(araya.statusCode, 200, araya.body);
    const a = araya.json<SiparisAyrintisi>();
    assert.deepEqual((a.satirlar[0]?.teslimTakvimi ?? []).map((t) => [t.sira, t.id === takvimIdleri[1], Number(t.adet)]), [[1, false, 25], [2, false, 5], [3, true, 60]]);
    assert.deepEqual(await bagliSatir(), { id: takvimIdleri[1], sira: 3, adet: '60', termin: kaydir('2027-01-20') });
    const araId = a.satirlar[0]!.teslimTakvimi![1]!.id;
    const ilkiSil = await guncelle(a, [kalem({ id: satirId, teslimTakvimi: [
      { id: araId, adet: '30', termin: kaydir('2027-01-15') },
      { id: takvimIdleri[1], adet: '60', termin: kaydir('2027-01-20') },
    ] })]);
    assert.equal(ilkiSil.statusCode, 200, ilkiSil.body);
    assert.deepEqual((ilkiSil.json<SiparisAyrintisi>().satirlar[0]?.teslimTakvimi ?? []).map((t) => [t.id, t.sira, Number(t.adet)]), [[araId, 1, 30], [takvimIdleri[1], 2, 60]]);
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

  test('4323 D1: kalem termini kayıtta en geç takvim günü (sütun); takvim sırası önemsiz; kalem termini boş gönderilebilir', async () => {
    const ters = [{ adet: '60', termin: kaydir('2027-01-25') }, { adet: '30', termin: kaydir('2027-01-10') }];
    const s = await siparisAc([kalem({ termin: null, teslimTakvimi: ters })]);
    assert.equal(s.satirlar[0]?.termin, kaydir('2027-01-25'));
    const sutun = await o().sahip.tek<{ termin: string }>('SELECT termin::text AS termin FROM siparisler_siparis_satiri WHERE id = $1', [s.satirlar[0]!.id]);
    assert.equal(sutun?.termin, kaydir('2027-01-25'));
    const ozetTermin = (await o().vt.tx((db) => siparisSatiriOzetleri(db, [s.satirlar[0]!.id]))).get(s.satirlar[0]!.id)?.termin;
    assert.equal(ozetTermin, kaydir('2027-01-25'));
  });

  test('4323 D1: toplam kalem miktarına eşit değilse 400; takvim doluyken başka kalem termini 400; sipariş değişmez', async () => {
    const s = await siparisAc([kalem({ teslimTakvimi: takvim })]);
    const toplam = await guncelle(s, [kalem({ teslimTakvimi: [{ adet: '30', termin: kaydir('2027-01-10') }, { adet: '50', termin: kaydir('2027-01-20') }] })]);
    assert.deepEqual([toplam.statusCode, toplam.json().mesaj, toplam.json().alan], [400, TAKVIM_TOPLAMI_TUTMUYOR, 'satirlar.0.teslimTakvimi']);
    const termin = await guncelle(s, [kalem({ termin: kaydir('2027-01-15'), teslimTakvimi: takvim })]);
    assert.deepEqual([termin.statusCode, termin.json().mesaj], [400, TAKVIM_TERMINI_TAKVIMDEN]);
    const okunan = (await oku(`/siparisler/${s.id}`)).json<SiparisAyrintisi>();
    assert.deepEqual([okunan.surum, ozet(okunan)], [s.surum, ozet(s)]);
  });

  test('4323 D1: sipariş tarihinden önceki teslim günü durdurmaz (Uyarıyla geç, ekran uyarır); beş yıl dışı 400', async () => {
    const erken = await siparisAc([kalem({ termin: null, teslimTakvimi: [{ adet: '30', termin: kaydir('2026-11-20') }, { adet: '60', termin: kaydir('2027-01-20') }] })]);
    assert.deepEqual(ozet(erken)[0], [1, 30, kaydir('2026-11-20')]);
    const uzak = await gonder('/siparisler/ekle', govde([kalem({ termin: null, teslimTakvimi: [{ adet: '30', termin: kaydir('2027-01-10') }, { adet: '60', termin: kaydir('2032-01-20') }] })]));
    assert.equal(uzak.statusCode, 400, uzak.body);
  });

  test('4323 D1: işlemi olmayan rol takvimli sipariş açamaz ve değiştiremez (403); takvim değişmez', async () => {
    const s = await siparisAc([kalem({ teslimTakvimi: takvim })]);
    const yaz = (yol: string, g: unknown) => app.inject({ method: 'POST', url: `/api${yol}`, payload: g as object, headers: { cookie: operator, 'istek-kimligi': randomUUID() } });
    assert.equal((await yaz('/siparisler/ekle', govde([kalem({ teslimTakvimi: takvim })]))).statusCode, 403);
    assert.equal((await yaz(`/siparisler/${s.id}/guncelle`, { ...govde([kalem({ teslimTakvimi: [{ adet: '90', termin: kaydir('2027-01-20') }] })]), surum: s.surum })).statusCode, 403);
    assert.deepEqual(ozet((await oku(`/siparisler/${s.id}`)).json<SiparisAyrintisi>()), ozet(s));
  });

  test('4323 D1 (Risk d1): emre bağlı kalemde ekranın gönderdiği gövde (okunan satır kimlikleriyle) yalnız termini değiştirir: 200, bağ aynı satırda', async () => {
    const { s, satirId, takvimIdleri, emirId } = await kilitliSiparis();
    // Formun kurduğu gövde: okunan takvim satırları kimlikleriyle geri gider, kalem termini boş (takvimden gelir).
    const okunan = (s.satirlar[0]?.teslimTakvimi ?? []).map((t) => ({ id: t.id, adet: t.adet, termin: t.termin }));
    const yeni = okunan.map((t, i) => (i === 0 ? { ...t, termin: kaydir('2027-01-12') } : t));
    const c = await guncelle(s, [kalem({ id: satirId, termin: null, teslimTakvimi: yeni })]);
    assert.equal(c.statusCode, 200, c.body);
    const g = c.json<SiparisAyrintisi>();
    assert.deepEqual((g.satirlar[0]?.teslimTakvimi ?? []).map((t) => [t.id, t.termin]), [[takvimIdleri[0], kaydir('2027-01-12')], [takvimIdleri[1], kaydir('2027-01-20')]]);
    const bag = await o().sahip.tek<{ t: number }>('SELECT siparis_takvim_id AS t FROM uretim_emri WHERE id = $1', [emirId]);
    assert.equal(bag?.t, takvimIdleri[0]);
  });

  test('4323 D1: onaylı siparişin yeni sürümünde takvimli kalemin termini değişmez (400); boş ya da aynı termin geçer, takvim aynı kalır', async () => {
    const taslak = await siparisAc([kalem({ teslimTakvimi: takvim })]);
    const onay = await gonder(`/siparisler/${taslak.id}/onayla`, { surum: taslak.surum });
    assert.equal(onay.statusCode, 200, onay.body);
    const s = onay.json<SiparisAyrintisi>();
    const satirId = s.satirlar[0]!.id;
    const surum = (degisen: Record<string, unknown>, gerekce: string) =>
      gonder(`/siparisler/${s.id}/yeni-surum`, { ...govde([kalem({ id: satirId, ...degisen })]), surum: s.surum, gerekce });
    const r = await surum({ termin: kaydir('2027-02-01') }, 'Kalem termini değişti');
    assert.deepEqual([r.statusCode, r.json().mesaj], [400, TAKVIM_TERMINI_TAKVIMDEN]);
    const fiyat = await surum({ termin: null, birimFiyat: '11' }, 'Fiyat değişti');
    assert.equal(fiyat.statusCode, 200, fiyat.body);
    const y = fiyat.json<SiparisAyrintisi>();
    assert.deepEqual([y.satirlar[0]?.termin, ozet(y)], [kaydir('2027-01-20'), ozet(s)]);
  });

  test('4323 göç: sıra 1-50, adet > 0, (satır, sıra) tekil, kalem silinince takvim silinir; satır silinince emrin bağı boşalır (Risk n1)', async () => {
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
    await o().sahip.sorgu('DELETE FROM siparisler_teslim_takvimi WHERE id = $1', [takvimId]);
    const bag = await o().sahip.tek<{ takvim: number | null }>('SELECT siparis_takvim_id AS takvim FROM uretim_emri WHERE id = $1', [emirId]);
    assert.equal(bag?.takvim, null);
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = NULL WHERE id = $1', [emirId]);
    await o().sahip.sorgu('DELETE FROM siparisler_siparis_satiri WHERE id = $1', [satirId]);
    const kalan = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM siparisler_teslim_takvimi WHERE satir_id = $1', [satirId]);
    assert.equal(kalan?.n, 0);
  });
});
