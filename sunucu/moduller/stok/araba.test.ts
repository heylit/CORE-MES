import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { goturulecekCevabi, type GoturulecekIstek, type MalzemeIstegiCevabi, type SepetCevabi, type SepetTeslimEtCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { arabadanBirakmaEngeli, arabayaAlmaEngeli, devralinacakMiktar } from './kurallar.ts';
import { goturulecekler } from './servis.ts';

// 4868 depocunun arabası ve Götürülecek listesi. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }

describe('4868 araba kuralları', () => {
  test('arabaya alma: başkasının payı ikinci kez alınmaz; kimse almadıysa istenenden fazlası geçer; kalan yoksa alınmaz', () => {
    const b = [{ kisiAd: 'ORN B', miktar: '25' }];
    assert.equal(arabayaAlmaEngeli(40_000n, b, 15_000n), null);
    assert.equal(arabayaAlmaEngeli(40_000n, b, 15_001n), 'Sepette: ORN B 25. En çok 15 alabilirsiniz.');
    assert.equal(arabayaAlmaEngeli(25_000n, b, 1n), 'Sepette: ORN B 25. Götürülecek kalmadı.');
    assert.equal(arabayaAlmaEngeli(40_000n, [], 55_000n), null);
    assert.match(arabayaAlmaEngeli(0n, [], 1n) ?? '', /tamamı yolda ya da alındı/);
  });
  test('bırakma: satır arabadayken başkası gönderdiyse kalandan fazlası gitmez; kendi fazlası geçer', () => {
    assert.equal(arabadanBirakmaEngeli(10_000n, 15_000n, 0n, 0n), null);
    assert.equal(arabadanBirakmaEngeli(10_000n, 10_000n, 30_000n, 0n), null);
    assert.equal(arabadanBirakmaEngeli(10_000n, 10_001n, 30_000n, 0n), 'Başkası bu isteğe 30 gönderdi; en çok 10 bırakılır.');
    assert.equal(arabadanBirakmaEngeli(20_000n, 20_000n, 20_000n, 5_000n), 'Başkası bu isteğe 20 gönderdi; en çok 15 bırakılır.');
    assert.match(arabadanBirakmaEngeli(20_000n, 20_000n, 20_000n, 20_000n) ?? '', /tamamı yolda ya da alındı/);
    assert.equal(arabadanBirakmaEngeli(20_000n, 25_000n, 0n, 20_000n), null);
    assert.match(arabadanBirakmaEngeli(0n, 1n, 0n, 0n) ?? '', /tamamı yolda ya da alındı/);
  });
});

describe('stok: depocunun arabası (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0, kabul = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const id = (ad: string): number => kisiler.get(ad)!;
  const ekle = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, [...p]))!.id;

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap<T>['govde'] };
  }
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  async function giris(ad: string, rol: string | null): Promise<void> {
    if (rol !== null) {
      const [r, yon] = [await ekle('SELECT id FROM rol WHERE kod = $1', [rol]), await ekle("SELECT id FROM rol WHERE kod = 'yonetici'")];
      kisiler.set(ad, await o().vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, id('yonetici'), k, r);
        await rolAl(db, id('yonetici'), k, yon);
        return k;
      }));
    }
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kart(): Promise<number> {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'ORN-AR-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`orn-ar-${sira}`, sira, JSON.stringify({ id: `orn-ar-${sira}`, com: { ad: `ORN malzeme ${sira}`, birim: 'adet' } }), id('yonetici')]))!.no;
  }
  async function istasyon(): Promise<number> {
    sira += 1;
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`ARM${sira}`, 'ORN merkez']);
    return ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`ARI${sira}`, `ORN istasyon ${sira}`, im]);
  }
  async function malKabul(h: number, miktar: string): Promise<number> {
    tamam(await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: h, miktar }] }));
    return ekle('SELECT id::int AS id FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [h]);
  }
  const ac = async (h: number, istasyonId: number | null, miktar: string) => tamam(await istek<MalzemeIstegiCevabi>('operator', 'POST', '/stok/malzeme-istekleri/ac',
    { malzemeId: h, miktar, istasyonId, not: null, kaynakKimligi: randomUUID() })).istek;
  // Bir malzeme, bir lot, bir istasyon ve açık istek.
  async function kurulum(stok: string, istenen: string) {
    const h = await kart();
    const lot = await malKabul(h, stok);
    const a = await istasyon();
    return { h, lot, a, i: await ac(h, a, istenen) };
  }
  const al = (kim: string, k: { h: number; lot: number }, istekId: number | null, miktar: string, kimlik?: string) => istek<SepetCevabi>(kim, 'POST', '/stok/sepet/satir-ekle',
    { malzemeId: k.h, kaynakKonumId: kabul, partiId: k.lot, miktar, ...(istekId === null ? {} : { istekId }) }, kimlik);
  const araba = async (kim: string, h: number) => tamam(await istek<SepetCevabi>(kim, 'GET', '/stok/sepet')).satirlar.filter((x) => x.malzemeId === h);
  const birak = async (kim: string, satirlar: readonly { satirId: number; miktar?: string }[]) =>
    tamam(await istek<SepetTeslimEtCevabi>(kim, 'POST', '/stok/sepet/gonder', { satirlar, kaynakKimligi: randomUUID() }));
  const devral = (kim: string, satirId: number, eski: string) => istek<SepetCevabi>(kim, 'POST', `/stok/sepet/satirlar/${satirId}/devral`, { kisiId: id(eski) });
  const liste = async (kim = 'depo') => goturulecekCevabi.parse(tamam(await istek(kim, 'GET', '/stok/goturulecekler')));
  const satiri = async (istekId: number, kim = 'depo'): Promise<GoturulecekIstek | undefined> => (await liste(kim)).istekler.find((x) => x.id === istekId);
  const yolda = async (istekId: number) => Number((await o().vt.tek<{ m: string }>("SELECT coalesce(sum(miktar), 0)::text AS m FROM stok_teslim WHERE istek_id = $1 AND durum = 'yolda'", [istekId]))!.m);
  const hareketSayisi = async (h: number) => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [h]))!.n;

  before(async () => {
    ortam = await testVeritabaniKur('stok_araba');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yonetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    for (const [rol, islemler] of [['depo', ['stok.giris', 'stok.transfer', 'stok.istek']], ['operator', ['stok.istek']]] as const) {
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT id, $2 FROM rol WHERE kod = $1 ON CONFLICT DO NOTHING', [rol, i]);
    }
    for (const [ad, rol] of [['yonetici', null], ['depo', 'depo'], ['depo2', 'depo'], ['operator', 'operator']] as const) await giris(ad, rol);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-AR-', 0) ON CONFLICT (onek) DO NOTHING");
    await malKabulAlaniCiz(ortam.vt);
    kabul = await ekle("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, id('yonetici')));
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('P1: iki depocu aynı isteğin tamamını aynı anda alırsa biri alır, öteki kimde olduğunu okur', async () => {
    for (let tur = 0; tur < 3; tur += 1) {
      const k = await kurulum('100', '40');
      const c = await Promise.all([al('depo', k, k.i.id, '40'), al('depo2', k, k.i.id, '40')]);
      assert.deepEqual(c.map((x) => x.durum).sort(), [200, 400], JSON.stringify(c.map((x) => x.govde.mesaj)));
      const [kaybeden, sahibi] = c[0]!.durum === 200 ? ['depo2', 'depo'] : ['depo', 'depo2'];
      assert.equal(c.find((x) => x.durum === 400)!.govde.mesaj, `Sepette: ORN ${sahibi} 40. Götürülecek kalmadı.`);
      assert.deepEqual([(await araba(sahibi, k.h)).map((x) => Number(x.miktar)), await araba(kaybeden, k.h)], [[40], []]);
    }
  });

  test('P1: depocunun aynı istek için önce aldığı da sayılır; ikinci lotla başkasının payı aşılmaz', async () => {
    const k = await kurulum('100', '40');
    const ikinci = { h: k.h, lot: await malKabul(k.h, '50') };
    tamam(await al('depo2', k, k.i.id, '20'));
    tamam(await al('depo', k, k.i.id, '10'));
    const c = await al('depo', ikinci, k.i.id, '15');
    assert.deepEqual([c.durum, c.govde.mesaj], [400, 'Sepette: ORN depo2 20. En çok 20 alabilirsiniz.']);
    tamam(await al('depo', ikinci, k.i.id, '10'));
    assert.deepEqual((await araba('depo', k.h)).map((x) => Number(x.miktar)), [10, 10]);
  });

  test('P1: kalan arabalar arasında paylaşılır; miktar artırma da denetlenir, azaltma her zaman geçer', async () => {
    const k = await kurulum('100', '40');
    tamam(await al('depo', k, k.i.id, '25'));
    assert.equal((await al('depo2', k, k.i.id, '16')).govde.mesaj, 'Sepette: ORN depo 25. En çok 15 alabilirsiniz.');
    tamam(await al('depo2', k, k.i.id, '10'));
    const [satir] = await araba('depo2', k.h);
    const degistir = (miktar: string) => istek<SepetCevabi>('depo2', 'POST', `/stok/sepet/satirlar/${satir!.id}/degistir`, { miktar });
    assert.equal((await degistir('16')).durum, 400);
    tamam(await degistir('15'));
    tamam(await degistir('5'));
    assert.equal((await satiri(k.i.id))!.kalan, '10');
  });

  test('P1: arabadaki istek başka yoldan karşılanınca bırakma onu ikinci kez götürmez', async () => {
    const k = await kurulum('100', '40');
    tamam(await al('depo', k, k.i.id, '40'));
    const dogrudan = (miktar: string) => istek('depo2', 'POST', '/stok/teslimler/gonder', {
      malzemeId: k.h, miktar, partiId: k.lot, statuId: null, kaynak: { konumId: kabul }, hedef: { istasyonId: k.a }, istekId: k.i.id, not: null, kaynakKimligi: randomUUID(),
    });
    tamam(await dogrudan('30'));
    const [satir] = await araba('depo', k.h);
    assert.deepEqual((await birak('depo', [{ satirId: satir!.id }])).kalanlar, [{ satirId: satir!.id, neden: 'Başkası bu isteğe 30 gönderdi; en çok 10 bırakılır.' }]);
    assert.equal(await yolda(k.i.id), 30);
    assert.equal((await birak('depo', [{ satirId: satir!.id, miktar: '10' }])).teslimler.length, 1);
    assert.equal(await yolda(k.i.id), 40);
    const c = await birak('depo', [{ satirId: satir!.id }]);
    assert.match(c.kalanlar[0]!.neden, /tamamı yolda ya da alındı/);
    assert.equal(await yolda(k.i.id), 40);
  });
  test('P2: devralınan miktar isteğe gidenden ve öteki arabalardan kalana iner; hiç gitmediyse fazlası korunur', () => {
    assert.equal(devralinacakMiktar(40n, 40n, 45n, 0n), 45n);
    assert.equal(devralinacakMiktar(40n, 10n, 40n, 0n), 10n);
    assert.equal(devralinacakMiktar(40n, 30n, 20n, 15n), 15n);
    assert.equal(devralinacakMiktar(40n, 30n, 5n, 15n), 5n);
    assert.equal(devralinacakMiktar(40n, 10n, 20n, 15n), 0n);
  });
  const dogrudanGonder = async (kim: string, k: { h: number; lot: number; a: number; i: { id: number } }, miktar: string) => tamam(await istek(kim, 'POST', '/stok/teslimler/gonder', {
    malzemeId: k.h, miktar, partiId: k.lot, statuId: null, kaynak: { konumId: kabul }, hedef: { istasyonId: k.a }, istekId: k.i.id, not: null, kaynakKimligi: randomUUID() }));
  test('P1: arabada iki lot varken başkası gönderirse, birlikte bırakılan satırların toplamı kalanı aşmaz', async () => {
    const k = await kurulum('100', '40');
    const ikinci = { h: k.h, lot: await malKabul(k.h, '50') };
    tamam(await al('depo', k, k.i.id, '20'));
    tamam(await al('depo', ikinci, k.i.id, '20'));
    await dogrudanGonder('depo2', k, '20');
    const c = await birak('depo', (await araba('depo', k.h)).map((x) => ({ satirId: x.id })));
    assert.deepEqual([c.teslimler.length, c.kalanlar.length, await yolda(k.i.id), (await araba('depo', k.h)).length], [1, 1, 40, 1]);
  });
  test('P1: gönderim iki lotun arasına düşse de ilk satırın alındığı andan sayılır', async () => {
    const k = await kurulum('100', '40');
    const ikinci = { h: k.h, lot: await malKabul(k.h, '50') };
    tamam(await al('depo', k, k.i.id, '20'));
    await dogrudanGonder('depo2', k, '20');
    tamam(await al('depo', ikinci, k.i.id, '20'));
    await birak('depo', (await araba('depo', k.h)).map((x) => ({ satirId: x.id })));
    assert.equal(await yolda(k.i.id), 40);
  });
  for (const gonderen of ['depo2', 'yonetici']) test(`P2: ${gonderen} 30 gönderdikten sonra devralınan 40'lık satır kalana iner`, async () => {
    const k = await kurulum('100', '40');
    tamam(await al('depo', k, k.i.id, '40'));
    await dogrudanGonder(gonderen, k, '30');
    const [s] = await araba('depo', k.h);
    tamam(await devral('depo2', s!.id, 'depo'));
    assert.deepEqual((await araba('depo2', k.h)).map((x) => Number(x.miktar)), [10]);
    const b = (await o().vt.tek<{ metin: string }>("SELECT metin FROM bildirim_kaydi WHERE tur = 'stok.araba-devralindi' AND baslik LIKE $1", [`${k.i.no}:%`]))!;
    assert.match(b.metin, /^10 .*30 .*depoya geri koy/);
    await birak('depo2', [{ satirId: s!.id }]);
    assert.equal(await yolda(k.i.id), 40);
  });
  test('P2: eski sahibin iki satırı varken 20 başka yoldan gittiyse kalan 20 devralınabilir', async () => {
    const k = await kurulum('100', '40');
    const ikinci = { h: k.h, lot: await malKabul(k.h, '50') };
    tamam(await al('depo', k, k.i.id, '20'));
    tamam(await al('depo', ikinci, k.i.id, '20'));
    await dogrudanGonder('yonetici', k, '20');
    const satirlar = await araba('depo', k.h);
    tamam(await devral('depo2', satirlar[0]!.id, 'depo'));
    assert.deepEqual((await araba('depo2', k.h)).map((x) => Number(x.miktar)), [20]);
    assert.equal((await devral('depo2', satirlar[1]!.id, 'depo')).govde.mesaj, 'İsteğin kalanı zaten sepette; bu satır fazla.');
    await birak('depo2', (await araba('depo2', k.h)).map((x) => ({ satirId: x.id })));
    assert.equal(await yolda(k.i.id), 40);
  });
  test('P2: isteğin tamamı gittiyse satır devralınmaz, eski sahibinde kalır', async () => {
    const k = await kurulum('100', '40');
    tamam(await al('depo', k, k.i.id, '40'));
    await dogrudanGonder('depo2', k, '40');
    const [s] = await araba('depo', k.h);
    assert.match((await devral('depo2', s!.id, 'depo')).govde.mesaj ?? '', /tamamı yolda/);
    assert.equal((await araba('depo', k.h)).length, 1);
  });

  test('P1: fazlayı kendisi ayrı ayrı bırakan depocu engellenmez; paylar aşılmışken de arabadaki miktar azaltılır', async () => {
    const k = await kurulum('100', '40');
    const ikinci = { h: k.h, lot: await malKabul(k.h, '50') };
    tamam(await al('depo', k, k.i.id, '25'));
    tamam(await al('depo', ikinci, k.i.id, '20'));
    for (const x of await araba('depo', k.h)) assert.deepEqual((await birak('depo', [{ satirId: x.id }])).kalanlar, []);
    assert.equal(await yolda(k.i.id), 45);
    const p = await kurulum('100', '40');
    tamam(await al('depo', p, p.i.id, '20'));
    tamam(await al('depo2', p, p.i.id, '20'));
    tamam(await istek('depo2', 'POST', '/stok/teslimler/gonder', {
      malzemeId: p.h, miktar: '20', partiId: p.lot, statuId: null, kaynak: { konumId: kabul }, hedef: { istasyonId: p.a }, istekId: p.i.id, not: null, kaynakKimligi: randomUUID(),
    }));
    tamam(await istek('depo', 'POST', `/stok/sepet/satirlar/${(await araba('depo', p.h))[0]!.id}/degistir`, { miktar: '10' }));
  });

  test('madde 31: tek depocu istenenden fazlasını götürebilir, teslimin notunda yazar; azını götürürse istek açık kalır', async () => {
    const k = await kurulum('100', '40');
    tamam(await al('depo', k, k.i.id, '45'));
    assert.equal((await birak('depo', (await araba('depo', k.h)).map((x) => ({ satirId: x.id })))).teslimler.length, 1);
    assert.match((await o().vt.tek<{ a: string }>('SELECT aciklama AS a FROM stok_teslim WHERE istek_id = $1', [k.i.id]))!.a, /istenenden fazla \(istenen 40\)/);
    assert.equal(await satiri(k.i.id), undefined, 'tamamı yolda olan istek listeden düşer');
    const az = await kurulum('100', '40');
    tamam(await al('depo', az, az.i.id, '15'));
    await birak('depo', (await araba('depo', az.h)).map((x) => ({ satirId: x.id })));
    const s = (await satiri(az.i.id))!;
    assert.deepEqual([s.kalan, s.arabadakiler, s.yoldaKismi], ['25', [], { yolda: '15', kalan: '25' }]);
  });

  test('P2: devralınan satır yeni sahibine geçer, stok hareketi yazılmaz, eski sahibine bildirim gider; eski sahibi bırakamaz', async () => {
    const k = await kurulum('100', '40');
    tamam(await al('depo', k, k.i.id, '40'));
    const [satir] = await araba('depo', k.h);
    const once = await hareketSayisi(k.h);
    assert.equal((await devral('operator', satir!.id, 'depo')).durum, 403);
    assert.equal((await devral('depo', satir!.id, 'depo')).durum, 409, 'kendi satırı');
    tamam(await devral('depo2', satir!.id, 'depo'));
    assert.deepEqual([(await araba('depo', k.h)).length, (await araba('depo2', k.h)).map((x) => [x.istekId, Number(x.miktar), x.hedef?.istasyonId])], [0, [[k.i.id, 40, k.a]]]);
    assert.equal(await hareketSayisi(k.h), once);
    assert.equal((await devral('depo2', satir!.id, 'depo')).govde.mesaj, 'Satır başkasına geçti; liste yenilendi.');
    assert.equal((await birak('depo', [{ satirId: satir!.id }])).kalanlar[0]!.neden, 'Satır başkasına geçti; liste yenilendi.');
    const b = await o().vt.sorgu<{ kisi: number; metin: string }>("SELECT kisi_id AS kisi, metin FROM bildirim_kaydi WHERE tur = 'stok.araba-devralindi' AND baslik LIKE $1", [`${k.i.no}:%`]);
    assert.deepEqual(b, [{ kisi: id('depo'), metin: '40 adet malzemeyi ORN depo2 götürüyor; sepetinden çıktı.' }]);
    assert.equal((await birak('depo2', [{ satirId: satir!.id }])).teslimler.length, 1);
  });

  test('P2: devralan aynı lotu zaten taşıyorsa satırlar birleşir; isteksiz satır devralınmaz', async () => {
    const k = await kurulum('100', '40');
    tamam(await al('depo', k, k.i.id, '25'));
    tamam(await al('depo2', k, k.i.id, '15'));
    tamam(await devral('depo2', (await araba('depo', k.h))[0]!.id, 'depo'));
    assert.deepEqual((await araba('depo2', k.h)).map((x) => Number(x.miktar)), [40]);
    const serbest = await kurulum('10', '1');
    tamam(await al('depo', serbest, null, '3'));
    assert.equal((await devral('depo2', (await araba('depo', serbest.h))[0]!.id, 'depo')).govde.mesaj, 'Yalnız isteğe bağlı satır devralınır.');
  });

  test('P2: bırakma ile devralma aynı anda gelirse malzeme bir kez gider ve satır tek kişide kalır', async () => {
    for (let tur = 0; tur < 4; tur += 1) {
      const k = await kurulum('100', '40');
      tamam(await al('depo', k, k.i.id, '40'));
      const [satir] = await araba('depo', k.h);
      const [b, d] = await Promise.all([birak('depo', [{ satirId: satir!.id }]), devral('depo2', satir!.id, 'depo')]);
      assert.equal(b.teslimler.length === 1, d.durum !== 200, JSON.stringify([b, d]));
      assert.deepEqual([await yolda(k.i.id), (await araba('depo', k.h)).length, (await araba('depo2', k.h)).length], d.durum === 200 ? [0, 0, 1] : [40, 0, 0]);
    }
  });

  test('P3: aynı lot iki isteğe iki satırdır, isteksiz satır ayrıca durur; toplamları lotu aşmaz', async () => {
    const k = await kurulum('50', '30');
    const i2 = await ac(k.h, await istasyon(), '30');
    tamam(await al('depo', k, k.i.id, '30'));
    tamam(await al('depo', k, i2.id, '30'));
    assert.deepEqual((await araba('depo', k.h)).map((x) => [x.istekId, Number(x.miktar)]), [[k.i.id, 30], [i2.id, 20]]);
    assert.equal((await al('depo', k, null, '1')).durum, 400, 'lotun gözdeki tamamı arabada');
    const g = await birak('depo', (await araba('depo', k.h)).map((x) => ({ satirId: x.id })));
    assert.deepEqual([g.teslimler.length, g.kalanlar], [2, []]);
    assert.deepEqual([await yolda(k.i.id), await yolda(i2.id)], [30, 20]);
  });

  test('P5: kapanan isteğin satırı teslim edilmez, arabadan çıkarılabilir', async () => {
    const k = await kurulum('100', '40');
    tamam(await al('depo', k, k.i.id, '40'));
    tamam(await istek('depo2', 'POST', `/stok/malzeme-istekleri/${k.i.id}/iptal-et`, { surum: k.i.surum }));
    const [satir] = await araba('depo', k.h);
    assert.equal((await birak('depo', [{ satirId: satir!.id }])).kalanlar[0]!.neden, 'İstek kapandı; malzemeyi depoya bırakıp satırı sepetten çıkarın.');
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_teslim WHERE malzeme_id = $1', [k.h]))!.n, 0);
    assert.equal((await devral('depo2', satir!.id, 'depo')).durum, 409);
    tamam(await istek('depo', 'POST', `/stok/sepet/satirlar/${satir!.id}/sil`, {}));
  });

  test('P8: yinelenen arabaya alma ilk sonucu verir; yetkisiz kişi isteği arabasına bağlayamaz', async () => {
    const k = await kurulum('100', '40');
    const kimlik = randomUUID();
    tamam(await al('depo', k, k.i.id, '20', kimlik));
    tamam(await al('depo', k, k.i.id, '20', kimlik));
    assert.deepEqual((await araba('depo', k.h)).map((x) => Number(x.miktar)), [20]);
    assert.equal((await al('operator', k, k.i.id, '5')).govde.mesaj, 'İsteği yalnız depo karşılar.');
    assert.equal((await istek('operator', 'GET', '/stok/goturulecekler')).durum, 403);
  });

  test('Götürülecek: kalan, arabadaki, iki göze bölünen öneri, stok yok ve reddedilen teslim', async () => {
    const k = await kurulum('25', '40');
    const l2 = await malKabul(k.h, '30');
    const ilk = (await satiri(k.i.id))!;
    assert.deepEqual([ilk.kalan, ilk.neden, ilk.oneriler.map((x) => [x.partiId, x.konumKod, x.miktar])], ['40', null, [[k.lot, 'KABUL', '25'], [l2, 'KABUL', '15']]]);
    tamam(await al('depo2', k, k.i.id, '25'));
    const sonra = (await satiri(k.i.id))!;
    assert.deepEqual([sonra.kalan, sonra.arabadakiler.map((x) => [x.kisiAd, x.benim, x.miktar, x.konumKod]), sonra.oneriler.map((x) => [x.partiId, x.miktar])],
      ['15', [['ORN depo2', false, '25', 'KABUL']], [[l2, '15']]]);
    assert.equal((await satiri(k.i.id, 'depo2'))!.arabadakiler[0]!.benim, true);
    // Bu malzemenin serbesti tükendiğinde neden ayrılır: hiç yok ile hepsi arabada aynı söz değildir.
    const dolu = await ac(k.h, k.a, '100');
    tamam(await al('depo', { h: k.h, lot: l2 }, dolu.id, '30'));
    assert.deepEqual([(await satiri(dolu.id))!.neden, (await satiri(dolu.id))!.kalan], ['ayrilmis', '70']);
    const yok = await ac(await kart(), k.a, '5');
    assert.deepEqual([(await satiri(yok.id))!.neden, (await satiri(yok.id))!.oneriler], ['stok-yok', []]);
    // Reddedilen teslim: mal gözünde, istek yeniden listede, nedeni yazılı.
    const r = await kurulum('10', '10');
    tamam(await al('depo', r, r.i.id, '10'));
    await birak('depo', (await araba('depo', r.h)).map((x) => ({ satirId: x.id })));
    assert.equal(await satiri(r.i.id), undefined);
    const yoldakiSayi = (await liste()).yolda;
    const t = (await o().vt.tek<{ id: number; surum: number }>('SELECT id::int AS id, surum FROM stok_teslim WHERE istek_id = $1', [r.i.id]))!;
    tamam(await istek('operator', 'POST', `/stok/teslimler/${t.id}/reddet`, { surum: t.surum, neden: 'ORN yanlış malzeme' }));
    const donen = (await satiri(r.i.id))!;
    assert.deepEqual([donen.kalan, donen.red, donen.oneriler.map((x) => x.miktar)], ['10', { neden: 'ORN yanlış malzeme', konumKod: 'KABUL', miktar: '10' }, ['10']]);
    assert.equal((await liste()).yolda, yoldakiSayi - 1);
    // Yeniden götürülünce eski ret söylenmez; kalan yine listededir.
    tamam(await al('depo', r, r.i.id, '4'));
    await birak('depo', (await araba('depo', r.h)).map((x) => ({ satirId: x.id })));
    const yeniden = (await satiri(r.i.id))!;
    assert.deepEqual([yeniden.kalan, yeniden.red], ['6', null]);
  });

  test('madde 36: sorgu sayısı 1 ve 200 istekte aynıdır', async () => {
    const k = (await o().vt.tx((db) => kullaniciYukle(db, id('depo'))))!;
    const say = (): Promise<[number, number]> => o().vt.tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, {
        get: (h, ad, alici) => {
          const d = Reflect.get(h, ad, alici) as unknown;
          if (typeof d !== 'function') return d;
          return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
        },
      }) as Db;
      return [(await goturulecekler(sayan, k)).istekler.length, n];
    });
    const [, az] = await say();
    for (let m = 0; m < 10; m += 1) {
      const y = await kurulum('50', '1');
      for (let j = 0; j < 19; j += 1) await ac(y.h, y.a, '2');
      tamam(await al('depo', y, y.i.id, '1'));
    }
    const [istekSayisi, cok] = await say();
    assert.ok(istekSayisi >= 200, String(istekSayisi));
    assert.equal(cok, az);
  });
});
