import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { MalzemeSecenekleriCevabi, SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { KART_ONAY_BEKLIYOR, MALZEME_AKTIF_DEGIL, kartReddedildi } from './kurallar.ts';
import { kaydir } from './test-tarihi.ts';

const PAROLA = 'dogru-parola-1';

// 4515 (2 a, R5): Logo'dan alınmış, onay bekleyen kart teklif ve sipariş kalemine "Kart onay bekliyor" uyarısıyla girer, sipariş onayı geçer;
// onayda reddedilen kart girmez ve onayı durdurur. CORE'da açılmış taslak kart bugünkü gibi girmez. Kartlar uydurmadır (ORN-).
describe('4515 D5b: Logo taslağı kart satış kaleminde (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let kisiId = 0;
  let musteriId = 0;
  let sayac = 0;
  let aktifNo = 0;
  let logoNo = 0;
  let geriNo = 0;
  let redNo = 0;
  let coreTaslakNo = 0;
  let donmusNo = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const gonder = (yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });

  // Logo'dan alınan kart: Logo kaydı var, hiç aktif olmamış (logodan-alma.ts gibi). `onay` kartın onay damgaları (ret, geri çekme).
  async function kartAc(ad: string, durum: string, logo: string | null, onay: object = {}): Promise<number> {
    sayac += 1;
    const kimlik = `logo-taslak-${sayac}`;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, logo_kayit_no,
                                          logo_gonderim_durumu, logo_gonderim_zamani)
       VALUES ($1, 'mamul', 'ORN-LTK-', $2, $3, $4, $5, $5, $6, CASE WHEN $6::text IS NULL THEN NULL ELSE 'gonderildi' END,
               CASE WHEN $6::text IS NULL THEN NULL ELSE now() END) RETURNING no`,
      [kimlik, sayac, durum, JSON.stringify({ id: kimlik, com: { ad }, onay }), kisiId, logo],
    ))!.no;
  }
  const kod = async (no: number): Promise<string> => (await o().sahip.tek<{ kod: string }>('SELECT stok_kodu AS kod FROM malzeme_katalog_karti WHERE no = $1', [no]))!.kod;
  const kalem = (malzemeNo: number) => ({ malzemeNo, miktar: '5', birimFiyat: '10', termin: null, aciklama: null });
  const govde = (satirlar: unknown[]) => ({
    firmaId: musteriId, musteriSiparisNo: null, siparisTarihi: kaydir('2026-11-19'), termin: kaydir('2026-12-15'), kdvOrani: '20', odemeKosulu: null, aciklama: null, satirlar,
  });
  const RED = { red: { by: 1, byAd: 'ORN Onaylayan', t: '2026-12-01T08:00:00.000Z' } };

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_logo_taslak');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Logo taslak', kullaniciAdi: 'ltk-siparis', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'ltk-siparis', parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-LTK-', 0) ON CONFLICT (onek) DO NOTHING");
    const f = await gonder('/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Firma Logo Taslak', tur: 'musteri' });
    assert.equal(f.statusCode, 200, f.body);
    musteriId = f.json<{ firma: { id: number } }>().firma.id;
    aktifNo = await kartAc('ORN Logo mil aktif', 'aktif', null);
    logoNo = await kartAc('ORN Logo mil taslak', 'taslak', '9001');
    geriNo = await kartAc('ORN Logo mil geri', 'taslak', '9002', { red: { ...RED.red, geri: true } });
    redNo = await kartAc('ORN Logo mil red', 'taslak', '9003', RED);
    coreTaslakNo = await kartAc('ORN Logo mil core', 'taslak', null);
    // Bir kez aktif olmuş, sonra taslağa dönmüş Logo kartı Logo taslağı sayılmaz (Test 4515 D5).
    donmusNo = await kartAc('ORN Logo mil donmus', 'aktif', '9005');
    await ortam.sahip.sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'aktif' WHERE no = $1", [donmusNo]);
    await ortam.sahip.sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'taslak' WHERE no = $1", [donmusNo]);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('arama: aktif kartlar önce, Logo\'dan alınmış onay bekleyenler sonda "onayBekliyor"; reddedilen, CORE taslağı ve taslağa dönmüş eski kart gelmez', async () => {
    const c = await oku(`/siparisler/malzeme-secenekleri?ara=${encodeURIComponent('ORN Logo mil')}`);
    assert.equal(c.statusCode, 200, c.body);
    const s = c.json<MalzemeSecenekleriCevabi>().satirlar;
    assert.deepEqual(s.map((x) => [x.no, x.onayBekliyor]), [[aktifNo, false], [logoNo, true], [geriNo, true]]);
    const ikinci = await oku(`/siparisler/malzeme-secenekleri?ara=${encodeURIComponent('ORN Logo mil')}&sayfa=2`);
    assert.equal(ikinci.json<MalzemeSecenekleriCevabi>().satirlar.length, 0, 'Logo taslakları yalnız ilk sayfada');
  });

  test('sipariş kalemi: Logo taslağı uyarıyla girer; reddedilen, CORE taslağı ve taslağa dönmüş eski kart 400', async () => {
    const yeni = await gonder('/siparisler/ekle', govde([kalem(aktifNo), kalem(logoNo)]));
    assert.equal(yeni.statusCode, 200, yeni.body);
    assert.deepEqual(yeni.json<SiparisAyrintisi>().satirlar.map((x) => x.kartUyarisi), [null, KART_ONAY_BEKLIYOR]);
    const red = await gonder('/siparisler/ekle', govde([kalem(redNo)]));
    assert.equal(red.statusCode, 400, red.body);
    assert.match(red.body, new RegExp(kartReddedildi(await kod(redNo))));
    const core = await gonder('/siparisler/ekle', govde([kalem(coreTaslakNo)]));
    assert.equal(core.statusCode, 400, core.body);
    assert.match(core.body, new RegExp(MALZEME_AKTIF_DEGIL));
    const donmus = await gonder('/siparisler/ekle', govde([kalem(donmusNo)]));
    assert.equal(donmus.statusCode, 400, donmus.body);
    assert.match(donmus.body, new RegExp(MALZEME_AKTIF_DEGIL));
  });

  test('teklif kalemi: Logo taslağı girer; reddedilen 400', async () => {
    const t = await gonder('/siparisler/teklifler/ekle', { firmaId: musteriId, baslik: 'ORN Teklif', satirlar: [{ malzemeNo: logoNo, tanim: 'ORN', miktar: '1' }] });
    assert.equal(t.statusCode, 200, t.body);
    const r = await gonder('/siparisler/teklifler/ekle', { firmaId: musteriId, baslik: 'ORN Teklif', satirlar: [{ malzemeNo: redNo, tanim: 'ORN', miktar: '1' }] });
    assert.equal(r.statusCode, 400, r.body);
  });

  test('sipariş onayı: onay bekleyen kartla geçer; kart sonradan reddedilirse 409, kalem uyarısı reddedildi', async () => {
    const a = (await gonder('/siparisler/ekle', govde([kalem(logoNo)]))).json<SiparisAyrintisi>();
    const onay = await gonder(`/siparisler/${a.id}/onayla`, { surum: a.surum });
    assert.equal(onay.statusCode, 200, onay.body);
    assert.equal(onay.json<SiparisAyrintisi>().durum, 'onayli');

    const ikinciNo = await kartAc('ORN Logo mil sonra', 'taslak', '9004');
    const b = (await gonder('/siparisler/ekle', govde([kalem(ikinciNo)]))).json<SiparisAyrintisi>();
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{onay}', $2::jsonb) WHERE no = $1", [ikinciNo, JSON.stringify(RED)]);
    const ret = await gonder(`/siparisler/${b.id}/onayla`, { surum: b.surum });
    assert.equal(ret.statusCode, 409, ret.body);
    assert.match(ret.body, /onayda reddedildi; kalemi başka kartla değiştirin/);
    const ayr = (await oku(`/siparisler/${b.id}`)).json<SiparisAyrintisi>();
    assert.deepEqual([ayr.durum, ayr.satirlar[0]?.kartUyarisi], ['taslak', kartReddedildi(await kod(ikinciNo))]);
    // Kalem başka (aktif) kartla değişince onay geçer.
    const duz = await gonder(`/siparisler/${b.id}/guncelle`, { ...govde([{ ...kalem(aktifNo), id: ayr.satirlar[0]?.id }]), surum: ayr.surum });
    assert.equal(duz.statusCode, 200, duz.body);
    const gecti = await gonder(`/siparisler/${b.id}/onayla`, { surum: duz.json<SiparisAyrintisi>().surum });
    assert.equal(gecti.statusCode, 200, gecti.body);
  });
});
