import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { tezgahEslemeCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { artislar } from './deneme-kurallar.ts';
import { tezgahIstemcisiKur } from './istemci.ts';
import { sahteMtconnectAc } from './sahte-mtconnect.ts';
import type { SahteMtconnect } from './sahte-mtconnect.ts';
import { okumaTuru, yeniTurBellegi } from './servis.ts';
import type { TurBellegi } from './servis.ts';
import { sayacArtislari, sayacDegisimiYaz } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';
const BICIM = { program: 'ORN-P.NC', kip: 'AUTOMATIC', dryrun: false, singleblock: false };

// Sayılacak sayaç seçimi (kart 4347 D3, Risk r1): seçim ve etkin öğe değişince yeni değer tabandır; öğesiz eski satır eski kuralın
// öğesiyle karşılaştırılır; seçim yalnız yetkili ve yalnız tezgâhın kendi PartCount öğeleri arasından yapılır.
describe('tezgâh sayaç öğesi seçimi (kart 4347 D3, gerçek PostgreSQL)', () => {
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
  const satirlar = async (cihaz: string) => (await vt().tx((db) => sayacArtislari(db, [cihaz], new Date(0), new Date(simdi + 1000))))
    .map((r) => [r.onceki, r.deger]);
  const uretim = async (cihaz: string) => artislar((await vt().tx((db) => sayacArtislari(db, [cihaz], new Date(0), new Date(simdi + 1000))))
    .map((r) => ({ ...r, zaman: Date.parse(r.zaman) })), []).filter((a) => a.uretim).reduce((t, a) => t + a.adet, 0);
  const esleme = async (cihaz: string, c = yonetici) => {
    const r = await istek('GET', '/tezgah-baglantisi/deneme/esleme', undefined, c);
    return { durum: r.statusCode, cihaz: r.statusCode === 200 ? tezgahEslemeCevabi.parse(r.json()).cihazlar.find((x) => x.cihazAdi === cihaz) : undefined };
  };
  const sec = (cihaz: string, govde: Record<string, unknown>, c = yonetici) =>
    istek('POST', `/tezgah-baglantisi/deneme/esleme/${cihaz}/kaydet`, { makineId: null, cevrimdeParca: 1, durusEsigiDk: 5, ...govde }, c);

  before(async () => {
    ortam = await testVeritabaniKur('tezsayac');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Sayac', kullaniciAdi: 'tz-sayac', parola: PAROLA }));
    yonetici = await giris('tz-sayac');
    const id = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yetkisiz', kullaniciAdi: 'tz-sayac-rol', parola: PAROLA }));
    await vt().sorgu("INSERT INTO rol (kod, ad) VALUES ('tz_sayac_rol', 'tz_sayac_rol')");
    // Rol, tezgâh sayfası dışındaki bütün işlemleri taşır: uç yetkisi başka bir işleme genişlerse 403 testi kırılır.
    await vt().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT r.id, i FROM rol r, unnest($1::text[]) i WHERE r.kod = 'tz_sayac_rol'",
      [ISLEMLER.filter((i) => i !== 'sayfa.tezgah-baglantisi')]);
    await vt().sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'tz_sayac_rol') WHERE kisi_id = $1", [id]);
    yetkisiz = await giris('tz-sayac-rol');
    const c = await istek('POST', '/ayarlar/tezgah-baglantisi.okuma/degistir', { deger: true });
    assert.equal(c.statusCode, 200, c.body);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });
  beforeEach(async () => {
    simdi += 3_600_000;
    // ORN-S1: hedef (TARGET, 500) akışta asıl sayaçtan önce. ORN-S2: tek sayaç.
    sahte = await sahteMtconnectAc([
      { ad: 'ORN-S1', calisma: 'READY', mod: 'AUTOMATIC', program: 'ORN-P.NC', sayac: '100', hedefSayac: '500' },
      { ad: 'ORN-S2', calisma: 'READY', mod: 'AUTOMATIC', program: 'ORN-P.NC', sayac: '40' },
    ], simdi);
    bellek = yeniTurBellegi();
    for (const t of ['tezgah_sayac_artisi', 'tezgah_makine_esleme', 'tezgah_alan_tanimi', 'tezgah_okuma', 'tezgah_ornek']) await vt().sorgu(`DELETE FROM ${t}`);
  });
  afterEach(async () => { await sahte.kapat(); });

  test('seçim yokken hedef alt türü atlanır, asıl sayaç sayılır; adaylar ve seçim eşlemede görünür, tek gerçek sayaçta uyarı yok', async () => {
    await tur();
    sahte.degistir(0, 'sayac', '101');
    await tur();
    assert.deepEqual(await satirlar('ORN-S1'), [[null, 100], [100, 101]]);
    const e = (await esleme('ORN-S1')).cihaz;
    assert.deepEqual(e?.sayacAdaylari.map((a) => [a.kimlik, a.altTur]).sort(), [['pc', null], ['pct', 'TARGET']]);
    assert.equal(e?.sayacOgesi, null);
    assert.equal(e?.cokluSayac, false);
  });

  test('öğe değişince (seçim ya da geri alma) yeni değer tabandır, artış sayılmaz; seçilen öğe izlenir', async () => {
    await tur();
    sahte.degistir(0, 'sayac', '102');
    await tur();
    assert.equal((await sec('ORN-S1', { sayacOgesi: 'pct' })).statusCode, 200);
    // Asıl sayaç artar ama izlenen öğe hedeftir: satır yok.
    sahte.degistir(0, 'sayac', '103');
    await tur();
    sahte.degistir(0, 'hedefSayac', '520');
    await tur();
    assert.equal((await sec('ORN-S1', { sayacOgesi: null })).statusCode, 200);
    // Aynı seçimi yeniden kaydetmek taban yazmaz.
    assert.equal((await sec('ORN-S1', { sayacOgesi: null })).statusCode, 200);
    sahte.degistir(0, 'sayac', '104');
    await tur();
    // 102 -> hedef 500 (taban, seçim anında) -> 520 (+20) -> asıl 103 (taban, seçim anında) -> 104 (+1).
    assert.deepEqual(await satirlar('ORN-S1'), [[null, 100], [100, 102], [null, 500], [500, 520], [null, 103], [103, 104]]);
    assert.equal(await uretim('ORN-S1'), 2 + 20 + 1, 'taban satırları artış sayılmadı');
  });

  test('öğesiz eski satır: eski kuralın öğesiyle aynıysa sürer; farklıysa (eskiden hedef okunuyordu) ilk okuma tabandır', async () => {
    // Göç öncesi gibi: öğesiz satırlar. ORN-S2'de eski kural da asıl sayacı okurdu; ORN-S1'de ilk PartCount hedefti (500).
    await vt().tx(async (db) => {
      await sayacDegisimiYaz(db, 'ORN-S2', new Date(simdi - 60_000), null, 38, BICIM);
      await sayacDegisimiYaz(db, 'ORN-S1', new Date(simdi - 60_000), null, 500, BICIM);
    });
    await tur();
    assert.deepEqual(await satirlar('ORN-S2'), [[null, 38], [38, 40]], 'aradaki 2 artış yitmedi');
    assert.deepEqual(await satirlar('ORN-S1'), [[null, 500], [null, 100]], 'hedef 500 ile asıl 100 arası artış ya da geri gidiş değil');
  });

  test('seçim: verilmezse korunur; tezgâhta olmayan öğe 400; yetkisiz 403 ve seçim değişmez', async () => {
    await tur();
    assert.equal((await sec('ORN-S1', { sayacOgesi: 'pct' })).statusCode, 200);
    assert.equal((await sec('ORN-S1', { cevrimdeParca: 2 })).statusCode, 200);
    assert.deepEqual([(await esleme('ORN-S1')).cihaz?.sayacOgesi, (await esleme('ORN-S1')).cihaz?.cevrimdeParca], ['pct', 2]);
    const yok = await sec('ORN-S1', { sayacOgesi: 'ORN-YOK' });
    assert.equal(yok.statusCode, 400, yok.body);
    // PartCount olmayan öğe seçilemez.
    assert.equal((await sec('ORN-S2', { sayacOgesi: 'xload' })).statusCode, 400);
    assert.equal((await sec('ORN-S1', { sayacOgesi: null }, yetkisiz)).statusCode, 403);
    assert.equal((await esleme('ORN-S1', yetkisiz)).durum, 403);
    assert.equal((await esleme('ORN-S1')).cihaz?.sayacOgesi, 'pct');
    assert.equal((await sec('ORN-S1', { sayacOgesi: null })).statusCode, 200);
    assert.equal((await esleme('ORN-S1')).cihaz?.sayacOgesi, null);
  });
});
