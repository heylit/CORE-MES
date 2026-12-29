import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { emirAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import { kayitEkleCevabi } from '#paylasilan/sozlesme/arkon.ts';
import { adimDurumuCevabi, durusDagilimiCevabi, sikNedenlerCevabi, sureOzetiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { isAdimlari } from '#paylasilan/sozlesme/uretim-panosu-ayrinti.ts';
import { uretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { kablola } from '../../kablolama.ts';
import { uygulamaSecenekleri } from '../../uygulama-secenekleri.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import {
  acikDuruslar, isEmriSureleri, istasyonDurusSureleri, makineDuraklatmalari, makineDuruslari, plansizDurusAraliklari, smartesHareketi, takipAdimlari, uretimEmriAc,
} from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { HAZIRLIK_BITTI } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const DK = 60_000;

// 5344: hazırlık sürerken makine de durur. Komutlar terminalin yazdığı olaydan başlar; süre, akış ve maliyet aynı net hazırlığı okur.
// Veri uydurmadır.
describe('hazırlık duruşu (5344, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let kisi: Kullanici;
  let cerez = '';
  let [projeId, tipId, urunNo, rev, istasyonId, sira] = [0, 0, 0, 0, 0, 0];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;
  const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(f);
  async function istek(yontem: 'GET' | 'POST', yol: string, govde?: object) {
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: cerez, 'istek-kimligi': randomUUID() }, ...(govde === undefined ? {} : { payload: govde }) });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<unknown>();
  }
  const adim = (makineId: number): IsEmriGirdisi => ({
    sira: 1, opNo: 10, ad: 'ORN adım', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId }, ayarSuresiDk: '10', birimSureDk: '1',
    terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  type Is = { emir: number; is: number; mc: string; makineId: number };
  // Her işin tezgahı kendisinindir: makinede tek iş çalışır. `ayniTezgah` verilirse o işin tezgahına açılır.
  async function isAc(ayniTezgah?: Is): Promise<Is> {
    const mc = ayniTezgah?.mc ?? `HDMK${String(sira += 1)}`;
    const makineId = ayniTezgah?.makineId ?? await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'ORN tezgah', $2) RETURNING id", [mc, istasyonId]);
    const c = await tx((db) => uretimEmriAc(db, kisi, { malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, projeId, isEmirleri: [adim(makineId)] }));
    const is = c.isEmriIdleri[0]!;
    await tx((db) => sorgular.belgeYaz(db, 'pkgs', `tmi-ie-${String(is)}`, { id: `tmi-ie-${String(is)}`, status: 'published', version: 1, publishedAt: 1764500000000 }, 1, kisi.id));
    return { emir: c.uretimEmriId, is, mc, makineId };
  }
  // Terminalin olay satırı: dk, olayın kaç dakika önce olduğudur.
  const simdi = Date.now();
  const olayGovdesi = (is: number, state: string, dk: number, ek: Record<string, unknown> = {}) =>
    ({ cid: randomUUID(), at: simdi - dk * DK, pkgId: `tmi-ie-${String(is)}`, state, machine: 'HDI', ...ek });
  const yaz = async (...satirlar: Record<string, unknown>[]) => kayitEkleCevabi.parse(await istek('POST', '/arkon/kayitlar/events/ekle', { satirlar, kaynak: 'hd' }));
  const olay = async (is: number, state: string, dk: number, ek: Record<string, unknown> = {}) => (await yaz(olayGovdesi(is, state, dk, ek))).reddedilen;
  const kabul = async (is: number, state: string, dk: number, ek: Record<string, unknown> = {}) => assert.deepEqual(await olay(is, state, dk, ek), [], state);
  const satirlar = (is: number) => o().sahip.sorgu<{ neden: string; makineId: number | null; bas: number; bit: number | null }>(
    `SELECT n.kod AS neden, h.makine_id AS "makineId", (extract(epoch FROM h.baslangic) * 1000)::float8 AS bas, (extract(epoch FROM h.bitis) * 1000)::float8 AS bit
       FROM uretim_emirleri_hazirlik_durusu h JOIN durus_nedeni n ON n.id = h.durus_nedeni_id WHERE h.is_emri_id = $1 ORDER BY h.baslangic, h.id`, [is]);
  // Duruşların kaç dakika önce başlayıp bittiği.
  const araliklar = async (is: number) => (await satirlar(is)).map((x) => [x.neden, Math.round((simdi - x.bas) / DK), x.bit === null ? null : Math.round((simdi - x.bit) / DK)]);
  const sayi = async (sql: string, is: number) => (await o().sahip.tek<{ n: number }>(sql, [is]))!.n;
  const ayarSayisi = (is: number) => sayi("SELECT count(*)::int AS n FROM uretim_olayi WHERE is_emri_id = $1 AND olay = 'ayar'", is);
  const durum = async (is: number) => (await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [is]))!.durum;
  const hazirlikDk = async (e: { emir: number; is: number }) =>
    sureOzetiCevabi.parse(await istek('GET', `/adimli-emirler/${String(e.emir)}/is-emirleri/${String(e.is)}/sure-ozeti`)).hazirlikDk;
  const paket = async (is: number): Promise<Record<string, unknown>> => {
    const c = await istek('GET', '/arkon/belgeler/pkgs') as { belgeler: { kimlik: string; govde: { tmi?: Record<string, unknown> } }[] };
    return c.belgeler.find((b) => b.kimlik === `tmi-ie-${String(is)}`)?.govde.tmi ?? {};
  };

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('arkon_hazirlik_durusu');
    const { vt, ayar, sahip } = ortam;
    kisi = (await vt.tx(async (db) => kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }))))!;
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.HD', 'ORN proje', $1) RETURNING id", [kisi.id]);
    tipId = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('HDT', 'ORN tip', 'TAL') RETURNING id");
    await sahip.sorgu("INSERT INTO durus_nedeni (kod, ad, sira, kategori) VALUES ('HD-1', 'ORN takım bekleme', 971, 'plansiz'), ('HD-2', 'ORN mola', 972, 'planli')");
    const merkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('HDM', 'ORN merkez') RETURNING id");
    istasyonId = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('HDI', 'ORN istasyon', $1, 'talasli') RETURNING id", [merkez]);
    const diger = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('HDY', 'ORN yan istasyon', $1, 'talasli') RETURNING id", [merkez]);
    await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('HDYMK', 'ORN tezgah', $1) RETURNING id", [diger]);
    await sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [kisi.id, istasyonId]);
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('HDU-', 0)");
    urunNo = await ekle(`INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
      VALUES ('hdu-1', 'mamul', 'HDU-', 1, 'aktif', $1, $2, $2) RETURNING no AS id`, [JSON.stringify({ id: 'hdu-1', com: { ad: 'ORN mamul', birim: 'adet' } }), kisi.id]);
    rev = await ekle(`INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
      VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [urunNo, kisi.id]);
    app = await uygulamaKur(uygulamaSecenekleri(vt, ayar));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' } });
    cerez = String(g.headers['set-cookie']).split(';')[0]!;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('60 dakikalık hazırlığın 20 dakikası duruş: hazırlık 40; süre özeti, akış ve maliyet aynı süreyi okur, ayar bir kez yazılır', async () => {
    const e = await isAc();
    await kabul(e.is, 'setup', 60);
    await kabul(e.is, 'stopped', 50, { reason: 'HD-1', mc: e.mc });
    assert.equal(await durum(e.is), 'bekliyor', 'duruş işi başlatmaz');
    assert.deepEqual([(await satirlar(e.is))[0]!.makineId, await araliklar(e.is)], [e.makineId, [['HD-1', 50, null]]]);
    await kabul(e.is, 'setup', 30);
    assert.deepEqual([await araliklar(e.is), await ayarSayisi(e.is)], [[['HD-1', 50, 30]], 1]);
    await kabul(e.is, 'running', 0, { mc: e.mc });
    assert.equal(await durum(e.is), 'calisiyor');
    assert.equal(await hazirlikDk(e), 40);
    assert.equal((await tx((db) => isEmriSureleri(db, [e.is]))).get(e.is)!.ayarSn, 40 * 60);
    const akis = emirAkisiCevabi.parse(await istek('GET', `/akis/emirler/${String(e.emir)}`));
    assert.deepEqual([akis.adimlar[0]!.hazirlikDk, akis.adimlar[0]!.durusDk], [40, 20]);
    const bolumler = akis.seritler.find((s) => s.tur === 'adim')!.bolumler.filter((b) => b.tur === 'hazirlik' || b.tur === 'durus')
      .map((b) => [b.tur, Math.round((Date.parse(b.bitis) - Date.parse(b.baslangic)) / DK)]);
    assert.deepEqual(bolumler, [['hazirlik', 10], ['durus', 20], ['hazirlik', 30]]);
    assert.equal(await sayi("SELECT count(*)::int AS n FROM uretim_olayi WHERE is_emri_id = $1 AND olay = 'durdur'", e.is), 0, 'üretim duruşu yazılmaz');
  });

  test('durmuşken Üretime Geç duruşu ve hazırlığı aynı anda kapatır; bütünü duruş olan hazırlık ölçüm sayılmaz', async () => {
    const [e, dolu] = [await isAc(), await isAc()];
    await kabul(e.is, 'setup', 60);
    await kabul(e.is, 'stopped', 50, { reason: 'HD-1' });
    await kabul(e.is, 'setup', 40);
    await kabul(e.is, 'stopped', 25, { reason: 'HD-2' });
    await kabul(e.is, 'running', 10, { mc: e.mc });
    assert.deepEqual([await araliklar(e.is), await hazirlikDk(e)], [[['HD-1', 50, 40], ['HD-2', 25, 10]], 25]);
    await kabul(dolu.is, 'setup', 60);
    await kabul(dolu.is, 'stopped', 60, { reason: 'HD-1' });
    await kabul(dolu.is, 'running', 5, { mc: dolu.mc });
    assert.equal(await hazirlikDk(dolu), null);
  });

  test('duruşu olmayan hazırlık bugünkü sayıyı verir', async () => {
    const e = await isAc();
    await kabul(e.is, 'setup', 60);
    await kabul(e.is, 'running', 15, { mc: e.mc });
    assert.deepEqual([await araliklar(e.is), await hazirlikDk(e), (await tx((db) => isEmriSureleri(db, [e.is]))).get(e.is)!.ayarSn], [[], 45, 45 * 60]);
  });

  test('ikinci cihazın durdurması reddedilir, ilk neden kalır; paket duruşu taşır, devam edince alan kalkar', async () => {
    const e = await isAc();
    await kabul(e.is, 'setup', 30);
    assert.equal((await paket(e.is))['hazirlikDurusu'], undefined);
    await kabul(e.is, 'stopped', 20, { reason: 'HD-1' });
    const ret = await olay(e.is, 'stopped', 19, { reason: 'HD-2' });
    assert.match(ret[0]!.ileti, /zaten durdu/i);
    assert.deepEqual([ret[0]!.tmiDurum, ret[0]!.tmiHazirlik], ['queued', 'durdu']);
    assert.deepEqual(await araliklar(e.is), [['HD-1', 20, null]]);
    const p = await paket(e.is);
    assert.deepEqual([p['hazirlikDurusu'], p['hal']], [{ neden: 'HD-1', at: simdi - 20 * DK }, 'queued']);
    await kabul(e.is, 'setup', 10);
    assert.equal((await paket(e.is))['hazirlikDurusu'], undefined);
  });

  test('hazırlığı açılmamış, başlamış işte hazırlık duruşu yazılmaz; başlamış işin duruşu üretim duruşudur; başka istasyonun makinesi yazılmaz', async () => {
    const [bos, calisan, yabanci] = [await isAc(), await isAc(), await isAc()];
    const bosRet = await olay(bos.is, 'stopped', 20, { reason: 'HD-1' });
    assert.deepEqual(bosRet.map((r) => [r.tmiDurum, r.tmiHazirlik]), [['queued', undefined]]);
    await kabul(calisan.is, 'running', 20, { mc: calisan.mc });
    await kabul(bos.is, 'setup', 15);
    assert.deepEqual((await olay(bos.is, 'paused', 14)).map((r) => [r.tmiDurum, r.tmiHazirlik]), [['queued', 'suruyor']], 'ret hazırlığı kapatmaz');
    await kabul(calisan.is, 'stopped', 10, { reason: 'HD-1' });
    assert.deepEqual([await araliklar(bos.is), await araliklar(calisan.is)], [[], []]);
    assert.equal(await sayi("SELECT count(*)::int AS n FROM uretim_olayi WHERE is_emri_id = $1 AND olay = 'durdur'", calisan.is), 1);
    await kabul(yabanci.is, 'setup', 20);
    await kabul(yabanci.is, 'stopped', 10, { reason: 'HD-1', mc: 'HDYMK' });
    assert.equal((await satirlar(yabanci.is))[0]!.makineId, null);
  });

  test('internetsiz sıra kendi saatiyle yazılır, aynı kayıt iki kez gelince tek duruş kalır', async () => {
    const e = await isAc();
    const sira = [olayGovdesi(e.is, 'setup', 70), olayGovdesi(e.is, 'stopped', 60, { reason: 'HD-1' }), olayGovdesi(e.is, 'setup', 40), olayGovdesi(e.is, 'running', 20, { mc: e.mc })];
    assert.deepEqual((await yaz(...sira)).reddedilen, []);
    assert.deepEqual((await yaz(...sira)).reddedilen, []);
    assert.deepEqual([await araliklar(e.is), await hazirlikDk(e)], [[['HD-1', 60, 40]], 30]);
  });

  test('internetsiz tabletten geç gelen hazırlık duruşu başlamış işi durdurmaz: ret döner, ekran çalışır hâle eşitlenir', async () => {
    const e = await isAc();
    await kabul(e.is, 'setup', 30);
    await kabul(e.is, 'running', 5, { mc: e.mc });
    const ret = await olay(e.is, 'stopped', 15, { reason: 'HD-1', hazirlik: true });
    assert.deepEqual(ret.map((r) => [r.ileti, r.tmiDurum]), [[HAZIRLIK_BITTI, 'running']]);
    assert.deepEqual([await durum(e.is), await araliklar(e.is), await hazirlikDk(e)], ['calisiyor', [], 25]);
    assert.equal(await sayi("SELECT count(*)::int AS n FROM uretim_olayi WHERE is_emri_id = $1 AND olay = 'durdur'", e.is), 0);
    await kabul(e.is, 'stopped', 2, { reason: 'HD-1' });
    assert.equal(await sayi("SELECT count(*)::int AS n FROM uretim_olayi WHERE is_emri_id = $1 AND olay = 'durdur'", e.is), 1, 'çalışırken basılan Durdur üretim duruşudur');
  });

  test('partilere dağıtılan emrin açık duruşu kapanır; sonradan gelen kayıt ana emirde yeni duruş açmaz', async () => {
    const e = await isAc();
    await kabul(e.is, 'setup', 20);
    await kabul(e.is, 'stopped', 10, { reason: 'HD-1' });
    const { emir } = await istek('GET', `/adimli-emirler/${String(e.emir)}`) as { emir: { surum: number } };
    await istek('POST', `/adimli-emirler/${String(e.emir)}/partilere-dagit`, { surum: emir.surum, partiler: [{ adet: 4 }, { adet: 6 }] });
    assert.notEqual((await satirlar(e.is))[0]!.bit, null);
    assert.equal((await olay(e.is, 'stopped', 0, { reason: 'HD-1', hazirlik: true })).length, 1);
    assert.equal((await satirlar(e.is)).length, 1);
  });

  test('bekletilen emirde Hazırlığa devam sessizce geçmez: ret döner, duruş sürer; bekletme kalkınca yazılır', async () => {
    const e = await isAc();
    await kabul(e.is, 'setup', 30);
    await kabul(e.is, 'stopped', 20, { reason: 'HD-1' });
    await istek('POST', `/uretim-emirleri/${String(e.emir)}/beklet`, { neden: 'malzeme' });
    const sonra = { at: Date.now() + 1000 }; // saat-serbest: bekletme sunucu saatiyle yazılır, dönüş ondan sonraki andır
    const ret = await olay(e.is, 'setup', 0, sonra);
    assert.deepEqual(ret.map((r) => [r.tmiDurum, r.tmiHazirlik]), [['queued', 'durdu']]);
    assert.match(ret[0]!.ileti, /beklemede/i);
    assert.deepEqual(await araliklar(e.is), [['HD-1', 20, null]]);
    // Hazırlığı durmuş olsa da bekleyen emrin adımına elle statü yazılmaz (3050 a).
    const elle = (sistemStatusu: string) => app.inject({ method: 'POST', url: `/api/adimli-emirler/${String(e.emir)}/is-emirleri/${String(e.is)}/statu-yaz`, headers: { cookie: cerez, 'istek-kimligi': randomUUID() }, payload: { statu: 'talep', not: null, sistemStatusu } });
    const yazim = await elle('beklemede');
    assert.equal(yazim.statusCode, 409, yazim.body);
    assert.match(yazim.body, /beklemede/i);
    await istek('POST', `/uretim-emirleri/${String(e.emir)}/bekletme-kaldir`);
    await kabul(e.is, 'setup', 0, sonra);
    assert.notEqual((await satirlar(e.is))[0]!.bit, null);
  });

  test('durmuş hazırlıkta iyi parça sayılmaz; başlayınca ilk parça bir kez sayılır', async () => {
    const e = await isAc();
    const say = (state: string, dk: number) => app.inject({ method: 'POST', url: '/api/arkon/kayitlar/counts/ekle', headers: { cookie: cerez, 'istek-kimligi': randomUUID() },
      payload: { satirlar: [{ ...olayGovdesi(e.is, state, dk), kind: 'good', delta: 1 }], kaynak: 'hd' } });
    const saglam = () => sayi("SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam'", e.is);
    await kabul(e.is, 'setup', 30);
    await kabul(e.is, 'stopped', 20, { reason: 'HD-1' });
    assert.equal((await say('setup', 15)).statusCode, 400);
    await kabul(e.is, 'running', 10, { mc: e.mc });
    assert.equal(await saglam(), 0);
    assert.equal((await say('running', 5)).statusCode, 200);
    assert.equal(await saglam(), 1);
  });

  test('duruştan önceki saatle gelen başlatma reddedilmez, duruş eksiye düşmeden kapanır', async () => {
    const [smartes, terminal] = [await isAc(), await isAc()];
    for (const e of [smartes, terminal]) {
      await kabul(e.is, 'setup', 30);
      await kabul(e.is, 'stopped', 10, { reason: 'HD-1' });
    }
    await tx((db) => smartesHareketi(db, kisi.id, smartes.emir, smartes.is, { tur: 'baslat', an: new Date(simdi - 12 * DK).toISOString(), makineIdleri: [smartes.makineId] }, 1)); // saat-serbest: an, testin tek 'şimdi'sinden geriye sayılır; ölçülen süre saatten bağımsızdır
    assert.equal(await durum(smartes.is), 'calisiyor');
    assert.deepEqual(await araliklar(smartes.is), [['HD-1', 10, 10]]);
    await kabul(terminal.is, 'running', 12, { mc: terminal.mc });
    assert.equal(await durum(terminal.is), 'calisiyor');
    const [satir] = await satirlar(terminal.is);
    assert.ok(satir!.bit !== null && satir!.bit >= satir!.bas);
  });

  test('karışık sırada (yinelenen, reddedilen ve toplu gelen kayıtlarla) iş başına tek açık duruş olur, net hazırlık ile duruş brütü verir', async () => {
    // Sabit tohumlu sıra: her koşuda aynı.
    let tohum = 5344;
    const zar = (n: number) => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return Math.floor((tohum / 2147483648) * n); };
    for (let tur = 0; tur < 6; tur += 1) {
      const dolu = await isAc(), e = await isAc(dolu);
      await kabul(dolu.is, 'running', 90, { mc: dolu.mc });
      let dk = 80, ayar: number | null = null, durdu: number | null = null, durus = 0;
      await kabul(e.is, 'setup', ayar = dk);
      for (let i = 0; i < 9; i += 1) {
        dk -= 1 + zar(6);
        const hamle = zar(4);
        if (hamle === 0) {
          await olay(e.is, 'stopped', dk, { reason: zar(2) === 0 ? 'HD-1' : 'HD-2' });
          durdu ??= dk;
        } else if (hamle === 1) {
          await olay(e.is, 'setup', dk);
          if (durdu !== null) { durus += durdu - dk; durdu = null; }
        } else if (hamle === 2) {
          assert.equal((await olay(e.is, 'running', dk, { mc: e.mc })).length, 1, 'dolu makine');
        } else {
          const ayni = olayGovdesi(e.is, 'stopped', dk, { reason: 'HD-1' });
          await yaz(ayni); await yaz(ayni);
          durdu ??= dk;
        }
        const l = await araliklar(e.is);
        assert.deepEqual([l.filter((x) => x[2] === null).map((x) => x[1]), await durum(e.is), await ayarSayisi(e.is)], [durdu === null ? [] : [durdu], 'bekliyor', 1], `tur ${String(tur)}, hamle ${String(i)}`);
      }
      await kabul(dolu.is, 'stopped', dk - 1, { reason: 'HD-1' });
      await kabul(e.is, 'running', dk -= 5, { mc: e.mc });
      if (durdu !== null) durus += durdu - dk;
      const l = await araliklar(e.is);
      assert.equal(l.reduce((t, x) => t + (x[1] as number) - (x[2] as number), 0), durus);
      assert.equal(await hazirlikDk(e), ayar - dk - durus === 0 ? null : ayar - dk - durus);
    }
  });

  test('iş hazırlıktan hangi yolla çıkarsa çıksın açık duruş kapanır', async () => {
    const YOLLAR = {
      'elle bitiş': "UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 10 WHERE id = $1",
      'duruştan önceki saatle başlatma': "UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() - interval '1 hour' WHERE id = $1",
      'istasyon değişimi': "UPDATE uretim_emirleri_is_emri SET istasyon_id = (SELECT id FROM istasyon WHERE kod = 'HDY'), makine_id = NULL WHERE id = $1",
      'emir iptali': "UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1)",
    };
    for (const [ad, sql] of Object.entries(YOLLAR)) {
      const e = await isAc();
      await kabul(e.is, 'setup', 20);
      await kabul(e.is, 'stopped', 10, { reason: 'HD-1' });
      await o().sahip.sorgu(sql, [e.is]);
      assert.notEqual((await satirlar(e.is))[0]!.bit, null, ad);
    }
    const kalan = await isAc();
    await kabul(kalan.is, 'setup', 20);
    await kabul(kalan.is, 'stopped', 10, { reason: 'HD-1' });
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET ad = 'ORN yeni ad' WHERE id = $1", [kalan.is]);
    assert.equal((await satirlar(kalan.is))[0]!.bit, null, 'işi hazırlıktan çıkarmayan değişiklik duruşu kapatmaz');
  });

  const an = (dk: number): string => new Date(simdi - dk * DK).toISOString(); // saat-serbest: anlar şimdiden geriye sayılır, takvim günü ölçülmez
  // Okumalar tesis saatini kaymasıyla yazar; karşılaştırma aynı anı aynı metne çevirir.
  const ayniAn = (z: string): string => new Date(z).toISOString();
  const panoda = async (e: Is) => {
    const p = uretimPanosuCevabi.parse(await istek('GET', '/arkon/uretim-panosu'));
    const d = p.makine!.durumlar.find((x) => x.makineId === e.makineId)!;
    const i = p.isler.find((x) => x.isEmriId === e.is)!;
    return { makine: [d.durum, d.isEmriId, d.neden, d.beri === null ? null : ayniAn(d.beri)], is: i.durum, basladi: i.hazirlikDurdu !== true };
  };
  const adimStatusu = async (e: Is) => {
    const a = adimDurumuCevabi.parse(await istek('GET', `/adimli-emirler/${String(e.emir)}/adim-durumu`)).adimlar[0]!;
    return { statu: a.sistemStatusu, nedenler: a.nedenler };
  };

  test('süren hazırlık duruşu üretim panosunda ve Adım durumunda nedeniyle okunur; iş panosu işi bekliyor sayar', async () => {
    const e = await isAc();
    await kabul(e.is, 'setup', 60);
    const once = await adimStatusu(e);
    assert.notEqual(once.statu, 'durdu');
    await kabul(e.is, 'stopped', 50, { reason: 'HD-1', mc: e.mc });
    assert.deepEqual(await panoda(e), { makine: ['durdu', e.is, 'Hazırlıkta: ORN takım bekleme', an(50)], is: 'durdu', basladi: false }, 'başlamamış işin eylemleri açık kalır');
    assert.deepEqual(await adimStatusu(e), { statu: 'durdu', nedenler: ['Hazırlık durdu: ORN takım bekleme', ...once.nedenler] });
    const adimi = (await tx((db) => takipAdimlari(db, [e.emir]))).get(e.emir)![0]!;
    assert.deepEqual([adimi.durum, adimi.calisma, adimi.bekleme], ['bekliyor', null, null], 'iş panosunun okuduğu alanlar değişmez');
    assert.equal(isAdimlari.parse(await istek('GET', `/arkon/uretim-panosu/isler/${String(e.is)}`)).adimlar[0]!.durum, 'durdu');
    await kabul(e.is, 'setup', 40);
    assert.notEqual((await panoda(e)).is, 'durdu');
    assert.deepEqual(await adimStatusu(e), once);
    await kabul(e.is, 'stopped', 30, { reason: 'HD-2', mc: e.mc });
    assert.deepEqual((await panoda(e)).makine, ['planli-durus', e.is, 'Hazırlıkta: ORN mola', an(30)], 'planlı neden makineyi plansız durmuş saydırmaz');
  });

  test('birden çok aday makineli işin duruşu yalnız durduğu makinede görünür', async () => {
    const [e, bos] = [await isAc(), await isAc()];
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE id = $1', [e.is, bos.makineId]);
    await kabul(e.is, 'setup', 20);
    await kabul(e.is, 'stopped', 10, { reason: 'HD-1', mc: e.mc });
    assert.equal((await panoda(e)).makine[0], 'durdu');
    assert.notEqual((await panoda({ ...bos, is: e.is })).makine[0], 'durdu');
  });

  test('hazırlık duruşu süresi, sayısı ve açık duruş listesi üretim duruşu gibi okunur', async () => {
    const e = await isAc();
    const oku = async () => {
      const dagilim = durusDagilimiCevabi.parse(await istek('GET', '/uretim-emirleri/durus-dagilimi?gun=7')).nedenler.find((x) => x.neden.ad === 'ORN takım bekleme');
      const plansiz = (await tx((db) => plansizDurusAraliklari(db, [istasyonId], an(60), an(0)))).map((x) => [ayniAn(x.baslangic), ayniAn(x.bitis)]);
      const acik = (await tx((db) => acikDuruslar(db, [istasyonId]))).filter((x) => x.emirNo === emirNo).map((x) => [x.neden, Math.round((simdi - Date.parse(x.baslangic)) / DK)]);
      const sik = sikNedenlerCevabi.parse(await istek('GET', '/uretim-emirleri/sik-nedenler?istasyon=HDI')).durus.find((x) => x.kod === 'HD-1')?.kayit ?? 0;
      return { adet: dagilim?.adet ?? 0, dakika: dagilim?.dakika ?? 0, saniye: (await tx((db) => istasyonDurusSureleri(db, [istasyonId], an(60), an(0)))).get(istasyonId) ?? 0, plansiz, acik, sik };
    };
    const emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [e.emir]))!.no;
    await kabul(e.is, 'setup', 59);
    // Öteki işlerin süren duruşları iki okuma arasında uzar; ölçü bundan etkilenmesin diye kapatılır.
    await o().sahip.sorgu('UPDATE uretim_emirleri_hazirlik_durusu SET bitis = GREATEST(baslangic, now()) WHERE bitis IS NULL');
    const once = await oku();
    await kabul(e.is, 'stopped', 47, { reason: 'HD-1', mc: e.mc });
    assert.deepEqual((await oku()).acik, [['ORN takım bekleme', 47]], 'süren duruş');
    await kabul(e.is, 'setup', 36);
    const sonra = await oku();
    assert.deepEqual([sonra.adet - once.adet, Math.round(sonra.dakika - once.dakika), sonra.saniye - once.saniye, sonra.sik - once.sik], [1, 11, 11 * 60, 1]);
    assert.deepEqual([sonra.acik, sonra.plansiz.filter(([b, s]) => b === an(47) && s === an(36)).length, sonra.plansiz.length - once.plansiz.length], [[], 1, 1]);
    // Planlı neden süreye girer, plansız süreye girmez.
    await kabul(e.is, 'stopped', 30, { reason: 'HD-2', mc: e.mc });
    await kabul(e.is, 'setup', 25);
    const planli = await oku();
    assert.deepEqual([planli.saniye - sonra.saniye, planli.plansiz.length - sonra.plansiz.length], [5 * 60, 0]);
  });

  test('makinenin duruşları hazırlıkta duranı da verir; makinede başka iş başlayınca orada biter, makinesi bilinmeyen hiçbirine yazılmaz', async () => {
    const e = await isAc();
    const oku = async (bas = 60) => ((await tx((db) => makineDuruslari(db, [e.makineId], an(bas), an(0)))).get(e.makineId) ?? []).map((d) => [ayniAn(d.baslangic), ayniAn(d.bitis), ayniAn(d.ilkBaslangic), d.suruyor]);
    await kabul(e.is, 'setup', 58);
    await kabul(e.is, 'stopped', 50, { reason: 'HD-1', mc: e.mc });
    assert.deepEqual(await oku(), [[an(50), an(0), an(50), true]]);
    assert.deepEqual(await oku(45), [[an(45), an(0), an(50), true]], 'pencereye kırpılır, gerçek başı kalır');
    assert.deepEqual((await tx((db) => makineDuraklatmalari(db, e.makineId, an(60), an(0)))), [], 'duraklatma sayılmaz');
    const dolu = await isAc(e);
    await kabul(dolu.is, 'running', 20, { mc: e.mc });
    assert.deepEqual(await oku(), [[an(50), an(20), an(50), false]]);
    assert.equal((await panoda({ ...e, is: dolu.is })).makine[0], 'calisiyor');
    const makinesiz = await isAc();
    await kabul(makinesiz.is, 'setup', 20);
    await kabul(makinesiz.is, 'stopped', 10, { reason: 'HD-1', mc: 'HDYMK' });
    assert.deepEqual([(await satirlar(makinesiz.is))[0]!.makineId, (await tx((db) => makineDuruslari(db, [makinesiz.makineId], an(60), an(0)))).size], [null, 0]);
  });
});
