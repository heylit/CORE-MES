import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { islerCevabi, isKutusuCevabi, sayimBekleyenlerCevabi, sayimFarklariCevabi, stokOzetiCevabi, yerlesimCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { IslerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { isKutusu, sayimBekleyenler, stokOzeti } from './servis/pano.ts';
import { IS_OKUYUCULARI } from './servis/isler.ts';

const PAROLA = 'dogru-parola-1';
const AYAR = 'stok.sayim-hatirlatma-gun';
interface Cevap { durum: number; govde: unknown }

// 5698: "Sayım zamanı geldi" yalnız ayardan açılır; boş ayar kapalıdır. Veriler uydurmadır.
describe('5698 sayım hatırlatması (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap> {
    const headers = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined };
  }
  async function girisYap(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  const ayarla = (deger: unknown, kim = 'yonetici'): Promise<Cevap> => istek(kim, 'POST', `/ayarlar/${AYAR}/degistir`, { deger });
  const ac = async (deger: number | null): Promise<void> => { const c = await ayarla(deger); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };

  let malzeme = 0, sira = 0;
  // Dolu yer: son sayımı verilen süre kadar önce (null: hiç sayılmamış).
  async function yer(once: string | null, tur = 'depo_zemini'): Promise<string> {
    sira += 1;
    const kod = `HTR-${String(sira)}`;
    await o().sahip.sorgu(
      `WITH k AS (INSERT INTO stok_konum (depo_id, kod, tur, son_sayim) SELECT depo_id, $1, $2, now() - $3::interval FROM stok_konum WHERE kod = 'KABUL' RETURNING id)
       INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris, konuma_gelis) SELECT $4, id, 1, now(), now() FROM k`, [kod, tur, once, malzeme]);
    return kod;
  }
  const isler = async (): Promise<IslerCevabi> => {
    const c = await istek('depo', 'GET', '/stok/isler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const g = islerCevabi.parse(c.govde);
    assert.deepEqual(g.okunamayanlar, []);
    return g;
  };
  const hatirlatmalar = async () => (await isler()).satirlar.filter((s) => s.anahtar.startsWith('sayim:'));
  // Dört okuma aynı ayarda aynı yerleri verir; dönen, yerlerin kodudur (null: kapalı).
  async function dortOkuma(): Promise<string[] | null> {
    const uc = sayimBekleyenlerCevabi.parse((await istek('depo', 'GET', '/stok/sayim-bekleyenler')).govde);
    const kutu = isKutusuCevabi.parse((await istek('depo', 'GET', '/stok/is-kutusu')).govde).sayimBekleyen;
    const ozet = stokOzetiCevabi.parse((await istek('depo', 'GET', '/stok/ozet')).govde).sayimBekleyen;
    const satirlar = (await hatirlatmalar()).map((s) => s.no).sort();
    const kodlar = uc.gozler.map((g) => g.kod).sort();
    assert.deepEqual(satirlar, kodlar);
    assert.deepEqual([kutu, ozet], uc.gun === null ? [null, null] : [kodlar.length, kodlar.length]);
    return uc.gun === null ? null : kodlar;
  }

  before(async () => {
    ortam = await testVeritabaniKur('stok_sayim_hatirlatmasi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await girisYap('yonetici');
    const rolId = async (kod: string): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    for (const rol of ['depo', 'mudur', 'satin_alma']) {
      const id = await ortam.vt.tx(async (db) => {
        const y = await yoneticiOlustur(db, { ad: `Deneme ${rol}`, kullaniciAdi: rol, parola: PAROLA });
        await rolAta(db, kisiler.get('yonetici')!, y, await rolId(rol));
        await rolAl(db, kisiler.get('yonetici')!, y, await rolId('yonetici'));
        return y;
      });
      kisiler.set(rol, id);
      await girisYap(rol);
    }
    await malKabulAlaniCiz(ortam.vt);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('HTR-DNM-', 0)");
    malzeme = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('htr-1', 'sarf', 'HTR-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'htr-1', com: { ad: 'Deneme sarf' } }), kisiler.get('yonetici')]))!.no;
  });
  after(async () => { await ortam?.kaldir(); });
  beforeEach(async () => {
    await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [AYAR]);
    await o().sahip.sorgu("DELETE FROM stok_bakiye WHERE konum_id IN (SELECT id FROM stok_konum WHERE kod LIKE 'HTR-%')");
  });

  test('yeni kurulumda kapalıdır: satır ve sayı yok, konumlar hiç aranmaz; Depo işleri\'nin sınır uyarısı da çıkmaz', async () => {
    await yer(null);
    await yer('400 days');
    assert.equal(await dortOkuma(), null);
    // Sahte db: konumların son sayımına bakan sorgular sayılır.
    const aramalar = (): Promise<number[]> => o().vt.tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, { get: (h, ad) => {
        const deger: unknown = Reflect.get(h, ad, h);
        if (typeof deger !== 'function') return deger;
        return (...a: unknown[]): unknown => { if (typeof a[0] === 'string' && a[0].includes('k.son_sayim <')) n += 1; return (deger as (...x: unknown[]) => unknown).apply(h, a); };
      } }) as Db;
      const olc = async (is: () => Promise<unknown>): Promise<number> => { n = 0; await is(); return n; };
      return [
        await olc(() => sayimBekleyenler(sayan)), await olc(() => isKutusu(sayan, ['stok.sayim'], kisiler.get('depo')!)),
        await olc(() => stokOzeti(sayan, ['stok.sayim'])), await olc(() => IS_OKUYUCULARI.sayim(sayan, undefined as never, () => { throw new Error('sınır uyarısı'); })),
      ];
    });
    assert.deepEqual(await aramalar(), [0, 0, 0, 0]);
    await ac(30);
    assert.deepEqual(await aramalar(), [1, 1, 1, 1], 'ölçü açıkken aramayı görür');
  });

  test('ayardaki süreden eski ve hiç sayılmamış yerler gelir; süre değişince liste, sayılar, satırın günü ve anı değişir; boşaltınca kalkar', async () => {
    const hic = await yer(null), eski = await yer('31 days'), sinirda = await yer('30 days 1 minute'), cokEski = await yer('61 days');
    await yer('29 days');
    await yer('29 days 23 hours 59 minutes');
    await yer(null, 'fason');
    await ac(30);
    assert.deepEqual(await dortOkuma(), [hic, eski, sinirda, cokEski].sort());
    const satir = async (kod: string) => (await hatirlatmalar()).find((s) => s.no === kod)!;
    const otuz = await satir(cokEski);
    assert.match(otuz.aciklama, /^Bu yerdeki malı sayın: son sayım \d{2}\.\d{2}\.\d{4}, 30 günden eski\.$/);
    assert.deepEqual([(await satir(hic)).aciklama, (await satir(hic)).zaman], ['Bu yerdeki malı sayın: hiç sayılmadı.', null]);

    await ac(60);
    assert.deepEqual(await dortOkuma(), [hic, cokEski].sort());
    const altmis = await satir(cokEski);
    assert.match(altmis.aciklama, /, 60 günden eski\.$/);
    assert.equal(Date.parse(altmis.zaman!) - Date.parse(otuz.zaman!), 30 * 86_400_000);

    await ac(null);
    assert.equal(await dortOkuma(), null);
  });

  test('süre yalnız ayardan okunur: yerleşimdeki eski süre ne kapalı hatırlatmayı açar ne açık olanı değiştirir', async () => {
    const eski = await yer('31 days');
    await yer('10 days');
    const yerlesimKaydet = async (sayimSuresiGun: number): Promise<void> => {
      const { yerlesim: y } = yerlesimCevabi.parse((await istek('mudur', 'GET', '/stok/yerlesim')).govde);
      const c = await istek('mudur', 'POST', '/stok/yerlesim/kaydet', { surum: y.surum, depoAdi: 'Ana depo', bina: y.bina, kabul: y.kabul, kareBoyu: y.kareBoyu, sayimSuresiGun, fason: y.fason, raflar: [], silinenler: [] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(yerlesimCevabi.parse(c.govde).yerlesim.sayimSuresiGun, sayimSuresiGun);
    };
    await yerlesimKaydet(5);
    assert.equal(await dortOkuma(), null);
    await ac(30);
    assert.deepEqual(await dortOkuma(), [eski]);
    await yerlesimKaydet(45);
    assert.deepEqual(await dortOkuma(), [eski]);
  });

  test('ayarın ucu: 1 ve 365 yazılır ve listeye yansır; sınır dışı, kesirli ve sayı olmayan reddedilir; yetkisiz 403; değişiklik denetim kaydında', async () => {
    const [gun2, gun400] = [await yer('2 days'), await yer('400 days')];
    await ac(1);
    assert.deepEqual(await dortOkuma(), [gun2, gun400].sort());
    await ac(365);
    assert.deepEqual(await dortOkuma(), [gun400]);
    for (const deger of [0, 366, -1, 30.5, 'abc', '30', true]) assert.equal((await ayarla(deger)).durum, 400, JSON.stringify(deger));
    assert.equal((await ayarla(30, 'depo')).durum, 403);
    assert.equal((await ayarla(null, 'depo')).durum, 403);
    assert.deepEqual(await dortOkuma(), [gun400], 'reddedilen değer yazılmaz');
    const iz = await o().sahip.sorgu<{ kisi: number; eski: unknown; yeni: unknown }>(
      "SELECT kisi_id AS kisi, govde->'eski' AS eski, govde->'yeni' AS yeni FROM denetim_kaydi WHERE govde ? 'eski' AND parametre->>'anahtar' = $1 ORDER BY id DESC LIMIT 2", [AYAR]);
    assert.deepEqual(iz, [{ kisi: kisiler.get('yonetici'), eski: 1, yeni: 365 }, { kisi: kisiler.get('yonetici'), eski: null, yeni: 1 }]);
  });

  test('kapalıyken sayım farkı görünür ve onaylanır; kapalıyken sayılan yer, ayar açılınca listede yoktur', async () => {
    const s = o().sahip;
    await s.sorgu("UPDATE stok_depo SET sayim_esik_yuzde = 0 WHERE kod = 'ANA'");
    assert.equal((await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: malzeme, miktar: '10' }] })).durum, 200);
    const { konumId, partiId } = (await s.tek<{ konumId: number; partiId: number }>(
      `SELECT b.konum_id AS "konumId", b.parti_id AS "partiId" FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.kod = 'KABUL'`))!;
    await ac(30);
    assert.deepEqual(await dortOkuma(), ['KABUL'], 'mal kabul edilen yer henüz sayılmadı');
    await ac(null);

    const say = await istek('depo', 'POST', '/stok/sayim', { konumId, satirlar: [{ malzemeId: malzeme, partiId, sayilanMiktar: '7' }] });
    assert.equal(say.durum, 200, JSON.stringify(say.govde));
    const sayimIsleri = async (): Promise<string[]> => { const c = await isler(); const l = c.satirlar.filter((x) => x.tur === 'sayim'); assert.equal(c.sayilar.sayim, l.length); return l.map((x) => x.ozet); };
    const bosta = await yer(null);
    assert.deepEqual(await sayimIsleri(), ['Sayım farkı onay bekliyor']);
    await ac(30);
    assert.deepEqual((await sayimIsleri()).sort(), ['Sayım farkı onay bekliyor', 'Sayım zamanı geldi'], 'aynı türün iki satırı');
    assert.deepEqual(await dortOkuma(), [bosta], 'kapalıyken sayılan yer yeniden istenmez');
    await ac(null);

    const f = sayimFarklariCevabi.parse((await istek('mudur', 'GET', '/stok/sayim-farklari')).govde).farklar.find((x) => x.durum === 'bekliyor')!;
    assert.equal((await istek('mudur', 'POST', `/stok/sayim-farklari/${String(f.id)}/onayla`, { surum: f.surum })).durum, 200);
    assert.deepEqual(await sayimIsleri(), []);
    assert.equal((await s.tek<{ m: string }>('SELECT miktar::text AS m FROM stok_bakiye WHERE konum_id = $1', [konumId]))!.m, '7.000');
  });

  test('sayım işlemi olmayan, ayar açıkken de özet sayısını görmez', async () => {
    await yer(null);
    await ac(30);
    assert.equal(stokOzetiCevabi.parse((await istek('satin_alma', 'GET', '/stok/ozet')).govde).sayimBekleyen, null);
    assert.ok((stokOzetiCevabi.parse((await istek('depo', 'GET', '/stok/ozet')).govde).sayimBekleyen ?? 0) >= 1);
  });
});
