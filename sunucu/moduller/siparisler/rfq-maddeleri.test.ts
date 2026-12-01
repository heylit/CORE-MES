import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { rfqMaddeleri, rfqMaddeYaz, rfqMaddeYetkisi } from './disari.ts';

const PAROLA = 'dogru-parola-1';

describe('siparisler RFQ maddeleri (4064; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let musteriId = 0;
  let kisiId = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kisi = (islemler: string[]): Kullanici => ({ id: kisiId, ad: 'Deneme', islemler: islemler as Kullanici['islemler'] });
  const hepsi = (): Kullanici => kisi(['siparisler.oku', 'siparisler.rfq-yaz', 'siparisler.rfq-degerlendir', 'siparisler.rfq-karar']);

  const gonder = (yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: yonetici, 'istek-kimligi': randomUUID() } });
  async function tamam(c: Promise<LightMyRequestResponse>): Promise<RfqAyrintisi> {
    const x = await c;
    assert.equal(x.statusCode, 200, x.body);
    return x.json<RfqAyrintisi>();
  }
  const ayrinti = async (id: number): Promise<RfqAyrintisi> => {
    const x = await app.inject({ method: 'GET', url: `/api/siparisler/rfq/${id}`, headers: { cookie: yonetici } });
    assert.equal(x.statusCode, 200, x.body);
    return x.json<RfqAyrintisi>();
  };
  const rfqAc = async (): Promise<RfqAyrintisi> => tamam(gonder('/siparisler/rfq/ekle', {
    musteriRfqNo: 'ORN-MRFQ-M', firmaId: musteriId, konu: 'Deneme maddeler',
    kalemler: [{ malzemeNo: null, tanim: 'Deneme parça A', miktar: '10' }, { malzemeNo: null, tanim: 'Deneme parça B', miktar: '5' }],
  }));
  const oku = (k: Kullanici, id: number, anahtarlar: string[]) => o().vt.okumaTx((db) => rfqMaddeleri(db, k, id, anahtarlar));
  const yaz = (id: number, anahtar: string, g: { deger: string | null; not?: string | null; surum: number }) =>
    o().vt.tx((db) => rfqMaddeYaz(db, hepsi(), id, anahtar, { deger: g.deger, not: g.not ?? null, surum: g.surum }));
  async function hata(is: Promise<unknown>, kod: string): Promise<void> {
    await assert.rejects(is, (h: unknown) => h instanceof UygulamaHatasi && h.kod === kod);
  }

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_rfq_maddeleri');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme rfqm', kullaniciAdi: 'rfqm-1', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'rfqm-1', parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    yonetici = String(c.headers['set-cookie']).split(';')[0] ?? '';
    const f = await gonder('/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Firma Madde', tur: 'musteri' });
    assert.equal(f.statusCode, 200, f.body);
    musteriId = f.json<{ firma: { id: number } }>().firma.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yetki eşlemesi uçtakiyle aynı; tanınmayan anahtar null', () => {
    assert.equal(rfqMaddeYetkisi('rfq:odeme'), 'siparisler.rfq-yaz');
    assert.equal(rfqMaddeYetkisi('on-teknik:en-dar-tolerans'), 'siparisler.rfq-degerlendir');
    assert.equal(rfqMaddeYetkisi('baslik:geometri'), 'siparisler.rfq-degerlendir');
    assert.equal(rfqMaddeYetkisi('kalem:12'), 'siparisler.rfq-degerlendir');
    assert.equal(rfqMaddeYetkisi('go-no-go:teknik-yeterlilik'), 'siparisler.rfq-karar');
    for (const a of ['', 'rfq:', 'baslik:yok', 'kalem:0', 'kalem:abc', 'teklif:odeme', 'rfq:Odeme', 'kalem:99999999999']) assert.equal(rfqMaddeYetkisi(a), null, a);
  });

  test('okuma girdi sırasıyla, kilitsiz (salt okunur işlemde) döner; seçenekler metin dışında dolu', async () => {
    const r = await rfqAc();
    const [kalemA] = r.kalemler;
    assert.ok(kalemA);
    const m = await oku(hepsi(), r.id, ['rfq:teslim-sekli', 'rfq:odeme', 'yok:x', 'rfq:cerceve', 'on-teknik:en-dar-tolerans', 'baslik:geometri', `kalem:${kalemA.id}`, 'kalem:2147483647', 'go-no-go:teknik-yeterlilik', 'rfq:olmayan-soru']);
    assert.equal(m.length, 10);
    const [secim, metin, bilinmeyen, evetHayir, durum, baslik, kalem, yabanciKalem, puan, olmayan] = m;
    assert.equal(secim?.tip, 'secim');
    assert.ok((secim?.secenekler.length ?? 0) >= 2);
    assert.equal(secim?.bolum, 'RFQ gereksinimleri · Ticari şartlar');
    assert.equal(secim?.yazilir, true, 'taslakta RFQ formu yazılır');
    assert.equal(secim?.surum, r.surum);
    assert.equal(metin?.tip, 'metin');
    assert.deepEqual(metin?.secenekler, []);
    assert.equal(bilinmeyen, null);
    assert.deepEqual(evetHayir?.secenekler, [{ deger: 'evet', ad: 'Evet' }, { deger: 'hayir', ad: 'Hayır' }]);
    assert.deepEqual(durum?.secenekler.map((s) => s.ad), ['Uygun', 'Risk', 'Engel', 'Uygulanmaz']);
    assert.equal(durum?.yazilir, false, 'taslakta ön teknik yazılmaz');
    assert.equal(durum?.islem, 'siparisler.rfq-degerlendir');
    assert.equal(baslik?.tip, 'baslik');
    assert.deepEqual(baslik?.secenekler.map((s) => s.deger), ['uygun', 'risk', 'engel']);
    assert.equal(baslik?.deger, null);
    assert.equal(kalem?.etiket, `Kalem ${kalemA.sira}: Deneme parça A`);
    assert.deepEqual(kalem?.secenekler.map((s) => s.ad), ['Yapılabilir', 'Şartlı', 'Yapılamaz']);
    assert.equal(yabanciKalem, null);
    assert.deepEqual(puan?.secenekler.map((s) => `${s.deger} ${s.ad}`), ['1 Çok zayıf', '2 Zayıf', '3 Orta', '4 İyi', '5 Çok iyi']);
    assert.equal(puan?.islem, 'siparisler.rfq-karar');
    assert.equal(olmayan, null);

    assert.deepEqual(await oku(hepsi(), 2147483647, ['rfq:odeme']), [null], 'RFQ yoksa null');
    assert.deepEqual(await oku(kisi(['uretim.oku']), r.id, ['rfq:odeme']), [null], 'RFQ okuyamayana null');
    const [salt] = await oku(kisi(['siparisler.oku']), r.id, ['rfq:odeme']);
    assert.equal(salt?.yazilir, false, 'okuyan ama yazamayan');
  });

  test('form maddesi: tek cevap yazılır, öteki cevaplar kalır; sürüm artar, eski sürüm 409', async () => {
    const r = await rfqAc();
    const ilk = await tamam(gonder(`/siparisler/rfq/${r.id}/rfq-formu-yaz`, { cevaplar: { cerceve: { deger: 'evet' }, odeme: { deger: 'ORN-60 gün' } }, surum: r.surum }));
    const yeni = await yaz(r.id, 'rfq:odeme', { deger: 'ORN-90 gün', not: 'toplantıda', surum: ilk.surum });
    assert.equal(yeni, ilk.surum + 1);
    const a = await ayrinti(r.id);
    assert.equal(a.surum, yeni);
    assert.deepEqual(a.formlar.rfq?.cevaplar['odeme'], { deger: 'ORN-90 gün', not: 'toplantıda' });
    assert.equal(a.formlar.rfq?.cevaplar['cerceve']?.deger, 'evet', 'öteki cevap taşındı');
    const [okunan] = await oku(hepsi(), r.id, ['rfq:odeme']);
    assert.equal(okunan?.deger, 'ORN-90 gün');
    assert.equal(okunan?.not, 'toplantıda');

    await hata(yaz(r.id, 'rfq:odeme', { deger: 'ORN-30 gün', surum: ilk.surum }), 'CAKISMA');
    await hata(yaz(r.id, 'rfq:cerceve', { deger: 'belki', surum: yeni }), 'DOGRULAMA');
    await hata(yaz(r.id, 'rfq:olmayan-soru', { deger: 'x', surum: yeni }), 'BULUNAMADI');
    await hata(yaz(r.id, 'teklif:odeme', { deger: 'x', surum: yeni }), 'DOGRULAMA');
    await hata(yaz(2147483647, 'rfq:odeme', { deger: 'x', surum: 1 }), 'BULUNAMADI');
    await hata(yaz(r.id, 'on-teknik:en-dar-tolerans', { deger: 'uygun', surum: yeni }), 'GECERSIZ');
    await hata(yaz(r.id, 'baslik:geometri', { deger: 'uygun', surum: yeni }), 'GECERSIZ');
    assert.equal((await ayrinti(r.id)).surum, yeni, 'reddedilen yazım sürümü artırmadı');
  });

  test('başlık ve kalem: yalnız o madde değişir; geçersiz değer 400, başka RFQ\'nun kalemi 404', async () => {
    const r0 = await rfqAc();
    const r = await tamam(gonder(`/siparisler/rfq/${r0.id}/degerlendirmeye-gonder`, { surum: r0.surum }));
    const [kalemA, kalemB] = r.kalemler;
    assert.ok(kalemA && kalemB);
    let surum = await yaz(r.id, 'baslik:geometri', { deger: 'risk', not: 'ORN- dar tolerans', surum: r.surum });
    surum = await yaz(r.id, 'baslik:tezgah', { deger: 'uygun', surum });
    surum = await yaz(r.id, `kalem:${kalemB.id}`, { deger: 'sartli', not: 'ORN- fikstür', surum });
    const a = await ayrinti(r.id);
    assert.equal(a.surum, surum);
    assert.deepEqual(a.degerlendirme?.basliklar.geometri, { durum: 'risk', not: 'ORN- dar tolerans' });
    assert.deepEqual(a.degerlendirme?.basliklar.tezgah, { durum: 'uygun', not: null });
    assert.equal(a.degerlendirme?.basliklar.malzeme.durum, null);
    assert.equal(a.kalemler.find((k) => k.id === kalemB.id)?.yapilabilirlik, 'sartli');
    assert.equal(a.kalemler.find((k) => k.id === kalemA.id)?.yapilabilirlik, null, 'öteki kalem değişmedi');

    const [b, k] = await oku(hepsi(), r.id, ['baslik:geometri', `kalem:${kalemB.id}`]);
    assert.equal(b?.deger, 'risk');
    assert.equal(b?.yazilir, true);
    assert.equal(k?.not, 'ORN- fikstür');

    surum = await yaz(r.id, 'baslik:geometri', { deger: null, surum });
    assert.deepEqual((await ayrinti(r.id)).degerlendirme?.basliklar.geometri, { durum: null, not: null }, 'boş bırakılabilir');
    await hata(yaz(r.id, 'baslik:geometri', { deger: 'yok', surum }), 'DOGRULAMA');
    await hata(yaz(r.id, `kalem:${kalemA.id}`, { deger: 'belki', surum }), 'DOGRULAMA');
    const baska = await rfqAc();
    await hata(yaz(r.id, `kalem:${baska.kalemler[0]?.id ?? 0}`, { deger: 'yapilabilir', surum }), 'BULUNAMADI');
    await hata(yaz(r.id, 'go-no-go:teknik-yeterlilik', { deger: '4', surum }), 'GECERSIZ');
    // Toplantı ucunun yetkisi sabittir; madde kendi işlemini ister (Risk 2 R1): rfq-karar'sız kişi GO/NO-GO puanı yazamaz.
    const kararsiz = kisi(['siparisler.oku', 'siparisler.rfq-yaz', 'siparisler.rfq-degerlendir']);
    await hata(o().vt.tx((db) => rfqMaddeYaz(db, kararsiz, r.id, 'go-no-go:teknik-yeterlilik', { deger: '4', not: null, surum })), 'YETKI_YOK');
    await hata(o().vt.tx((db) => rfqMaddeYaz(db, kisi(['siparisler.oku', 'siparisler.rfq-karar']), r.id, 'baslik:geometri', { deger: 'uygun', not: null, surum })), 'YETKI_YOK');
    assert.equal((await ayrinti(r.id)).surum, surum);
  });
});
