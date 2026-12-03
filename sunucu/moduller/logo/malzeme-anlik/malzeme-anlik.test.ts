import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { kopruIstemcisiKur } from '../kopru.ts';
import { sahteKopruAc } from '../sahte-kopru.ts';
import type { SahteKopru } from '../sahte-kopru.ts';
import { sahteMalzemeAnlikKur } from '../sahte-malzeme-anlik.ts';
import type { SahteMalzemeAnlik } from '../sahte-malzeme-anlik.ts';
import { ambarStoklariniAyikla, birimleriAyikla } from './kurallar.ts';
import { kartAnlikOku } from './servis.ts';

// 4172-7: malzeme kartında anlık birim ve stok. Kodlar ve ambarlar uydurmadır (ORN-); saat sabittir.
const PAROLA = 'dogru-parola-1';
const SAAT = () => new Date('2026-12-03T09:00:00Z');

describe('4172-7 ayıklama (saf)', () => {
  test('birimler satır sırasıyla; çarpanı bozuk satır atlanır; ana birim yalnız true iken', () => {
    const b = birimleriAyikla([
      { code: 'KG', name: 'ORN kilo', mainUnit: false, convFact1: '1', convFact2: '2.5', lineNr: 2 },
      { code: 'ADET', mainUnit: true, convFact1: 1, convFact2: 1, lineNr: 1 },
      { code: 'X', mainUnit: 1, convFact1: 'a', convFact2: '1', lineNr: 3 },
    ]);
    assert.deepEqual(b?.map((x) => [x.kod, x.ana, x.carpan2]), [['ADET', true, '1'], ['KG', false, '2.5']]);
    assert.equal(birimleriAyikla({}), null);
  });
  test('LOGO-MA1: -1 toplam ambarı ve bozuk miktar atlanır', () => {
    assert.deepEqual(ambarStoklariniAyikla([{ warehouseNr: -1, onHand: '9' }, { warehouseNr: 0, onHand: '12.5' }, { warehouseNr: 1, onHand: 'x' }]), [{ ambarNo: 0, miktar: '12.5' }]);
  });
});

describe('4172-7 anlık okuma (gerçek PostgreSQL, sahte köprü)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let okuyucu = '';
  let kopru: SahteKopru;
  let z: SahteMalzemeAnlik;
  const KOD = 'KL-00001';

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const al = (yol: string, c = cerez) => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: c } });
  const ayar = async (anahtar: string, deger: boolean) => {
    const c = await app.inject({ method: 'POST', url: `/api/ayarlar/${anahtar}/degistir`, headers: { cookie: cerez }, payload: { deger } });
    assert.equal(c.statusCode, 200, c.body);
  };
  const istemci = () => kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000, yardimciSurumDurumu: () => 'ayni' });

  before(async () => {
    ortam = await testVeritabaniKur('logoanlik');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    const kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Logo anlık', kullaniciAdi: 'la-yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'la-yonetici', parola: PAROLA } });
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('KL-', 0) ON CONFLICT DO NOTHING");
    const no = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('la-1', 'hammadde', 'KL-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'la-1', com: { ad: 'ORN deneme' } }), kisi]))!.no;
    const depo = (await sahip.tek<{ id: number }>("INSERT INTO stok_depo (kod, ad, logo_ambar_no) VALUES ('LAM', 'ORN LAM', 0) RETURNING id"))!.id;
    const konum = (await sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, 'LA-Z1', 'depo_zemini', 'ORN zemin') RETURNING id", [depo]))!.id;
    await sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, '10', now())", [no, konum]);
    await sahip.sorgu("INSERT INTO logo_ambar (kod, ad, son_okuma) VALUES ('0', 'ORN merkez', now())");
    const opId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme okuyucu', kullaniciAdi: 'la-okuyucu', parola: PAROLA }));
    await ortam.vt.sorgu("INSERT INTO rol (kod, ad) VALUES ('laokuyucu', 'Okuyucu')");
    await ortam.vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.malzemeler' FROM rol WHERE kod = 'laokuyucu'");
    await ortam.vt.sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'laokuyucu') WHERE kisi_id = $1", [opId]);
    const og = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'la-okuyucu', parola: PAROLA } });
    okuyucu = String(og.headers['set-cookie']).split(';')[0] ?? '';
    kopru = await sahteKopruAc();
  });
  beforeEach(async () => {
    kopru.ekUclar = [];
    z = sahteMalzemeAnlikKur(kopru);
    z.kartlar.set(KOD, {
      birimler: [{ code: 'ADET', name: 'ORN adet', mainUnit: true, convFact1: '1', convFact2: '1', lineNr: 1 }],
      stok: [{ warehouseNr: 0, onHand: '12.5' }, { warehouseNr: 3, onHand: '2' }],
    });
    await ayar('logo.baglanti', true);
    await ayar('logo.malzeme-anlik-okumasi', true);
  });
  after(async () => { await app?.close(); await kopru?.kapat(); await ortam?.kaldir(); });

  test('anahtar kapalıyken köprüye istek gitmez; durum ucu kapalı der', async () => {
    await ayar('logo.malzeme-anlik-okumasi', false);
    assert.equal((await kartAnlikOku(o().vt, istemci(), KOD, SAAT)).durum, 'kapali');
    assert.deepEqual((await al('/logo/malzeme-anlik/durum')).json(), { acik: false });
    await ayar('logo.malzeme-anlik-okumasi', true);
    await ayar('logo.baglanti', false);
    assert.equal((await kartAnlikOku(o().vt, istemci(), KOD, SAAT)).durum, 'kapali');
    assert.deepEqual(z.istenenler, []);
    await ayar('logo.baglanti', true);
    assert.deepEqual((await al('/logo/malzeme-anlik/durum')).json(), { acik: true });
    assert.equal((await kartAnlikOku(o().vt, null, KOD, SAAT)).durum, 'ortam-degiskeni-yok');
  });

  test('birimler ve ambar ambar Logo ile CORE; okuma anı yazılır, CORE\'a bir şey yazılmaz', async () => {
    const once = Number((await o().vt.tek<{ n: string }>('SELECT count(*) AS n FROM logo_stok_toplami'))?.n);
    const r = await kartAnlikOku(o().vt, istemci(), KOD.toLowerCase(), SAAT);
    assert.equal(r.durum, 'tamam', r.ileti ?? '');
    assert.deepEqual(r.birimler, [{ kod: 'ADET', ad: 'ORN adet', ana: true, carpan1: '1', carpan2: '1' }]);
    assert.equal(r.stok?.sonOkuma, '2026-12-03T09:00:00.000Z');
    assert.deepEqual(r.stok?.ambarlar.map((a) => [a.ambarNo, a.ambarAdi, a.logo, a.core, a.fark]), [[0, 'ORN merkez', '12.5', '10', '2.5'], [3, null, '2', null, null]]);
    assert.deepEqual(z.istenenler, [`/api/Material/${KOD}/units`, `/api/Material/${KOD}/stock`]);
    assert.equal(Number((await o().vt.tek<{ n: string }>('SELECT count(*) AS n FROM logo_stok_toplami'))?.n), once);
  });

  test('Logo\'da kart yoksa kart-yok; köprü hatasında hata; CORE kartı yoksa 404', async () => {
    z.kartlar.clear();
    assert.equal((await kartAnlikOku(o().vt, istemci(), KOD, SAAT)).durum, 'kart-yok');
    z.durum = 500;
    assert.equal((await kartAnlikOku(o().vt, istemci(), KOD, SAAT)).durum, 'hata');
    assert.equal((await al('/logo/malzeme-karti/KL-99999/anlik')).statusCode, 404);
  });

  test('yetki: stok görmeyen anlık okuyamaz (403), durum ucunu görür; ucun kendisi köprüsüz ortamda istek atmaz', async () => {
    assert.equal((await al(`/logo/malzeme-karti/${KOD}/anlik`, okuyucu)).statusCode, 403);
    assert.equal((await al('/logo/malzeme-anlik/durum', okuyucu)).statusCode, 200);
    const c = await al(`/logo/malzeme-karti/${KOD}/anlik`);
    assert.equal(c.statusCode, 200, c.body);
    assert.equal((c.json() as { durum: string }).durum, 'ortam-degiskeni-yok');
  });
});
