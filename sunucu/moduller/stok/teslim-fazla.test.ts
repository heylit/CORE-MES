import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { teslimCevabi, type Teslim } from '#paylasilan/sozlesme/stok.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4404 k1 (Sayıyı düzelt, fazla): alan saydığından fazlasını onaylayarak alır; fazla pay gönderenin yerindeki aynı partinin serbest
// bakiyesinden (yoldaki teslimler düşülür) karşılanır. Ayrılmış (yolda) stok ve başka lot karşılamaz; aynı yerden iki eşzamanlı fazla alım
// serbest payı iki kez kullanamaz (kaynak bakiye satırı kilitli). Gönderene bildirim, harekette iz. Veriler Deneme/ORN-.
const PAROLA = 'dogru-parola-1';

describe('4404 teslimde fazla alım (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  let kabul = 0;
  let istasyon = 0;
  let sira = 0;

  async function kisiEkle(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const y = await o().vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, k, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, k, yonetici!.id);
      return k;
    });
    kisiler.set(ad, y);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function istek<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kart(): Promise<number> {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'TSF-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`tsf-${sira}`, sira, JSON.stringify({ id: `tsf-${sira}`, com: { ad: `Fazla deneme ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  const malKabul = async (malzemeId: number, miktar: string): Promise<number> => {
    const c = await istek<unknown>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [malzemeId]))!.id;
  };
  const gonder = async (malzemeId: number, partiId: number, miktar: string): Promise<Teslim> => {
    const c = await istek<unknown>('depo', 'POST', '/stok/teslimler/gonder',
      { malzemeId, partiId, miktar, statuId: null, not: null, kaynak: { konumId: kabul }, hedef: { istasyonId: istasyon }, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return teslimCevabi.parse(c.govde).teslim;
  };
  const al = (t: Teslim, alinan: string, fazlaOnayi?: true) =>
    istek<{ kod?: string; mesaj?: string }>('operator', 'POST', `/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan, ...(fazlaOnayi ? { fazlaOnayi } : {}) });
  const bakiye = async (malzemeId: number, partiId: number, konumId: number): Promise<string | null> =>
    (await o().vt.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id = $2 AND konum_id = $3', [malzemeId, partiId, konumId]))?.m ?? null;
  const hedefKonum = async (): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [istasyon]))!.id;

  before(async () => {
    ortam = await testVeritabaniKur('stok_teslim_fazla');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    for (const [rol, islemler] of Object.entries({ depo: ['stok.giris', 'stok.transfer', 'stok.istek'], operator: ['stok.istek'] })) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    await kisiEkle('depo', 'depo');
    await kisiEkle('operator', 'operator');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TSF-', 0)");
    kabul = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const im = (await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('TSFIM', 'Örnek merkez') RETURNING id"))!.id;
    istasyon = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('TSFIS', 'Örnek istasyon', $1, true) RETURNING id", [im]))!.id;
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  test('onaysız fazla reddedilir; onaylı fazla gönderenin serbest bakiyesinden alınır, gönderene bildirilir, harekette iz kalır', async () => {
    const m = await kart();
    const lot = await malKabul(m, '10');
    const t = await gonder(m, lot, '4');
    const onaysiz = await al(t, '5');
    assert.equal(onaysiz.durum, 400, JSON.stringify(onaysiz.govde));
    assert.match(onaysiz.govde.mesaj ?? '', /Gönderilenden 1 fazla; fazlayla almak için onaylayın/);
    const c = await al(t, '5', true);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(teslimCevabi.parse(c.govde).teslim.alinan, '5.000');
    assert.equal(await bakiye(m, lot, kabul), '5.000', 'kaynaktan alınan kadar düştü');
    assert.equal(await bakiye(m, lot, await hedefKonum()), '5.000');
    const h = await o().vt.tek<{ aciklama: string }>("SELECT aciklama FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'transfer' ORDER BY id DESC LIMIT 1", [m]);
    assert.equal(h?.aciklama, `Teslim ${t.no} · fazla 1`);
    const b = await o().vt.tek<{ metin: string }>("SELECT metin FROM bildirim_kaydi WHERE tur = 'stok.teslim-alindi' AND kisi_id = $1 AND baslik LIKE $2 || ':%'", [kisiler.get('depo'), t.no]);
    assert.match(b?.metin ?? '', /gönderilen 4\).*Fazla 1 gönderilen yerden düşüldü\./);
  });

  test('yolda ayrılan stok ve başka lot fazlayı karşılamaz; serbest pay tam yeterse alınır', async () => {
    const m = await kart();
    const lot1 = await malKabul(m, '6');
    const lot2 = await malKabul(m, '5');
    const t = await gonder(m, lot1, '4');
    await gonder(m, lot1, '2');
    // lot1: bakiye 6, yolda 4 + 2 = 6, serbest 0. lot2'deki 5 karşılamaz.
    const ret = await al(t, '5', true);
    assert.equal(ret.durum, 400, JSON.stringify(ret.govde));
    assert.match(ret.govde.mesaj ?? '', /Gönderilenden 1 fazla alınamaz: gönderenin yerinde bu partiden serbest 0 var/);
    assert.equal(await bakiye(m, lot1, kabul), '6.000', 'kaynak değişmedi');
    assert.equal(await bakiye(m, lot2, kabul), '5.000');
    // Serbest pay tam fazla kadar: lot2'den 3 gönderilir, 2 serbest kalır, 5 alınır.
    const t2 = await gonder(m, lot2, '3');
    assert.equal((await al(t2, '6', true)).durum, 400, '3 fazla, serbest 2');
    assert.equal((await al(t2, '5', true)).durum, 200);
    assert.equal(await bakiye(m, lot2, kabul), null, 'satır boşaldı');
  });

  test('aynı yerden iki eşzamanlı fazla alım serbest payı iki kez kullanamaz', async () => {
    const m = await kart();
    const lot = await malKabul(m, '5');
    const t1 = await gonder(m, lot, '2');
    const t2 = await gonder(m, lot, '2');
    // bakiye 5, yolda 4, serbest 1: ikisi de 1 fazla ister, yalnız biri alır.
    const sonuc = await Promise.all([al(t1, '3', true), al(t2, '3', true)]);
    assert.deepEqual(sonuc.map((x) => x.durum).sort(), [200, 400], JSON.stringify(sonuc.map((x) => x.govde)));
    assert.equal(await bakiye(m, lot, kabul), '2.000', 'kaynakta yalnız alınan 3 düştü; öteki teslimin 2si yolda ayrılı');
    const yolda = sonuc.findIndex((x) => x.durum === 400);
    assert.equal((await al([t1, t2][yolda]!, '2')).durum, 200, 'reddedilen teslim gönderileniyle alınır');
    assert.equal(await bakiye(m, lot, kabul), null, 'satır boşaldı');
  });

  // 4843: onaydan sonra cevabı kaybolan alım aynı kimlikle yeniden sorulur; ikinci kez yazılmaz, ilk cevap döner.
  test('aynı istek kimliğiyle yinelenen alım bir kez yazılır; kimliksiz alım yazılmaz', async () => {
    const m = await kart();
    const lot = await malKabul(m, '10');
    const t = await gonder(m, lot, '4');
    const yolla = (kimlik: string | null) => app.inject({
      method: 'POST', url: `/api/stok/teslimler/${String(t.id)}/teslim-al`, payload: { surum: t.surum, alinan: '4' },
      headers: { cookie: cerezler.get('operator') ?? '', ...(kimlik === null ? {} : { [ISTEK_KIMLIGI_BASLIGI]: kimlik }) },
    });
    assert.equal((await yolla(null)).statusCode, 400);
    assert.equal(await bakiye(m, lot, kabul), '10.000', 'kimliksiz istek stoğu değiştirmedi');
    const kimlik = randomUUID();
    const [ilk, ikinci] = [await yolla(kimlik), await yolla(kimlik)];
    assert.deepEqual([ilk.statusCode, ikinci.statusCode], [200, 200], ikinci.body);
    assert.deepEqual(ikinci.json(), ilk.json());
    assert.equal(await bakiye(m, lot, await hedefKonum()), '4.000');
    assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'transfer'", [m]))!.n, 1);
    assert.equal((await yolla(randomUUID())).statusCode, 409, 'yeni kimlikle ikinci alım kapanmış teslime takılır');
  });
});
