import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { tezgahBaglantisiDurumCevabi } from '#paylasilan/sozlesme/tezgah-baglantisi.ts';
import { tezgahEslemeCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { tezgahIstemcisiKur } from './istemci.ts';
import { sahteMtconnectAc } from './sahte-mtconnect.ts';
import type { SahteMtconnect } from './sahte-mtconnect.ts';
import { okumaTuru, yeniTurBellegi } from './servis.ts';
import type { TurBellegi } from './servis.ts';

const PAROLA = 'dogru-parola-1';
const SECIMSIZ = { isMiliYuku: null, isMiliHizi: null, isMiliSicakligi: null, takim: null, ilerleme: null };

// 4624 bölüm 2: tezgâh başına beş değerin okunacağı öğe elle seçilir; seçim yoksa otomatik kural (iş mili bileşeni). Seçilen öğe boşsa değer
// null kalır, başka öğeye geçilmez. Seçim ve eşleme kaydı birbirinin alanlarını ezmez. Benzeticide iş mili yükü sload (Spindle), eksen yükü
// xload ve sıcaklık temp (Linear X): sıcaklığın otomatiği yoktur.
describe('tezgâh alan seçimi (kart 4624 bölüm 2, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteMtconnect;
  let bellek: TurBellegi;
  let yonetici = '';
  let yetkisiz = '';
  let simdi = Date.parse('2026-11-10T09:00:00Z');
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const istek = (yontem: 'GET' | 'POST', yol: string, govde?: unknown, c = yonetici) =>
    app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: c }, ...(govde === undefined ? {} : { payload: govde as object }) });
  async function giris(kullaniciAdi: string): Promise<string> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  const tur = async () => {
    simdi += 10_000;
    const r = await okumaTuru(vt(), { istemci: tezgahIstemcisiKur(sahte.adres, { istekSuresiMs: 2000 }), saat: () => new Date(simdi), bellek });
    assert.equal(r.tur, 'okundu', JSON.stringify(r));
  };
  const esleme = async () => {
    const r = await istek('GET', '/tezgah-baglantisi/deneme/esleme');
    assert.equal(r.statusCode, 200, r.body);
    return tezgahEslemeCevabi.parse(r.json()).cihazlar.find((x) => x.cihazAdi === 'ORN-A1');
  };
  const degerler = async () => {
    const r = await istek('GET', '/tezgah-baglantisi/durum');
    assert.equal(r.statusCode, 200, r.body);
    const t = tezgahBaglantisiDurumCevabi.parse(r.json()).tezgahlar.find((x) => x.cihazAdi === 'ORN-A1');
    return [t?.isMiliYuku, t?.isMiliSicakligi];
  };
  const alanlar = (secimler: Record<string, string | null>, c = yonetici) =>
    istek('POST', '/tezgah-baglantisi/deneme/esleme/ORN-A1/alanlar', { secimler: { ...SECIMSIZ, ...secimler } }, c);

  before(async () => {
    ortam = await testVeritabaniKur('tezalan');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Alan', kullaniciAdi: 'tz-alan', parola: PAROLA }));
    yonetici = await giris('tz-alan');
    const id = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yetkisiz', kullaniciAdi: 'tz-alan-rol', parola: PAROLA }));
    await vt().sorgu("INSERT INTO rol (kod, ad) VALUES ('tz_alan_rol', 'tz_alan_rol')");
    // Rol, tezgâh sayfası dışındaki bütün işlemleri taşır: uç yetkisi başka bir işleme genişlerse 403 testi kırılır.
    await vt().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT r.id, i FROM rol r, unnest($1::text[]) i WHERE r.kod = 'tz_alan_rol'",
      [ISLEMLER.filter((i) => i !== 'sayfa.tezgah-baglantisi')]);
    await vt().sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'tz_alan_rol') WHERE kisi_id = $1", [id]);
    yetkisiz = await giris('tz-alan-rol');
    const c = await istek('POST', '/ayarlar/tezgah-baglantisi.okuma/degistir', { deger: true });
    assert.equal(c.statusCode, 200, c.body);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });
  beforeEach(async () => {
    simdi += 3_600_000;
    sahte = await sahteMtconnectAc([{ ad: 'ORN-A1', calisma: 'ACTIVE', mod: 'AUTOMATIC', program: 'ORN-P.NC', sayac: '10', yuk: '42', eksenYuku: '7', sicaklik: '31' }], simdi);
    bellek = yeniTurBellegi();
    for (const t of ['tezgah_sayac_artisi', 'tezgah_makine_esleme', 'tezgah_alan_tanimi', 'tezgah_okuma', 'tezgah_ornek']) await vt().sorgu(`DELETE FROM ${t}`);
  });
  afterEach(async () => { await sahte.kapat(); });

  test('seçimsiz: otomatik kural; eşlemede beş alan, otomatiğin öğesi ve tezgâhın öğeleri son değeriyle görünür', async () => {
    await tur();
    assert.deepEqual(await degerler(), [42, null]);
    const e = await esleme();
    assert.deepEqual(e?.alanlar.map((a) => [a.alan, a.secili, a.otomatik]), [
      ['isMiliYuku', null, 'sload'], ['isMiliHizi', null, null], ['isMiliSicakligi', null, null], ['takim', null, null], ['ilerleme', null, null],
    ]);
    assert.deepEqual(e?.ogeAdaylari.find((o) => o.kimlik === 'xload'), { kimlik: 'xload', ad: 'xload', tur: 'Load', bilesen: 'Linear', deger: '7' });
  });

  test('seçilen öğe okunur; seçilen öğe boşken null kalır, başka öğeye geçilmez; seçim kaldırılınca otomatiğe dönülür', async () => {
    await tur();
    assert.equal((await alanlar({ isMiliYuku: 'xload', isMiliSicakligi: 'temp' })).statusCode, 200);
    assert.deepEqual(await degerler(), [7, 31], 'seçim yeni okuma beklemeden görünür');
    sahte.degistir(0, 'eksenYuku', 'UNAVAILABLE');
    await tur();
    assert.deepEqual(await degerler(), [null, 31], 'seçilen öğe boş: iş mili yüküne (42) geçilmez');
    assert.equal((await alanlar({})).statusCode, 200);
    assert.deepEqual(await degerler(), [42, null]);
  });

  test('eşleme satırı yokken seçim satırı açar; eşleme kaydı seçimi, seçim eşleme alanlarını ezmez', async () => {
    await tur();
    assert.equal((await alanlar({ isMiliYuku: 'xload' })).statusCode, 200);
    const kaydet = await istek('POST', '/tezgah-baglantisi/deneme/esleme/ORN-A1/kaydet', { makineId: null, cevrimdeParca: 3, durusEsigiDk: 7 });
    assert.equal(kaydet.statusCode, 200, kaydet.body);
    assert.equal((await alanlar({ isMiliYuku: 'xload', isMiliSicakligi: 'temp' })).statusCode, 200);
    const e = await esleme();
    assert.deepEqual([e?.cevrimdeParca, e?.durusEsigiDk], [3, 7]);
    assert.deepEqual(e?.alanlar.filter((a) => a.secili !== null).map((a) => [a.alan, a.secili]), [['isMiliYuku', 'xload'], ['isMiliSicakligi', 'temp']]);
  });

  test('tezgâhın göndermediği öğe 400; okunmamış tezgâh 404; yetkisiz 403 ve seçim değişmez', async () => {
    await tur();
    const yok = await alanlar({ isMiliYuku: 'ORN-YOK' });
    assert.equal(yok.statusCode, 400, yok.body);
    assert.equal((await istek('POST', '/tezgah-baglantisi/deneme/esleme/ORN-YOK/alanlar', { secimler: SECIMSIZ })).statusCode, 404);
    assert.equal((await alanlar({ isMiliYuku: 'xload' }, yetkisiz)).statusCode, 403);
    assert.equal((await istek('GET', '/tezgah-baglantisi/deneme/sayim-yazimi', undefined, yetkisiz)).statusCode, 403);
    assert.equal((await esleme())?.alanlar.find((a) => a.alan === 'isMiliYuku')?.secili, null);
  });
});
