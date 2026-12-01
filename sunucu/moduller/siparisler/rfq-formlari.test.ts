import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { FormSablonlariCevabi } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

const BASLIKLAR = { geometri: { durum: 'uygun' }, tezgah: { durum: 'uygun' }, malzeme: { durum: 'uygun' }, fason: { durum: 'uygun' }, kalite: { durum: 'uygun' }, takim: { durum: 'uygun' } };

describe('siparisler RFQ formları (3902; gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let sayac = 0;
  let musteriId = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function girisYap(rolKodu: string | null): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `rfqf-${(sayac += 1)}`;
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null) {
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
        await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }

  const gonder = (cerez: string, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  async function tamam<T = RfqAyrintisi>(c: Promise<LightMyRequestResponse>): Promise<T> {
    const x = await c;
    assert.equal(x.statusCode, 200, x.body);
    return x.json<T>();
  }
  const sablonlar = async (cerez = yonetici): Promise<FormSablonlariCevabi> => tamam<FormSablonlariCevabi>(oku(cerez, '/siparisler/rfq-form-sablonlari'));
  const sablon = async (tur: string) => {
    const s = (await sablonlar()).sablonlar.find((x) => x.tur === tur);
    assert.ok(s, `${tur} şablonu yok`);
    return s;
  };
  const hepsi = (s: { icerik: { bolumler: { sorular: { anahtar: string }[] }[] } }, deger: string): Record<string, { deger: string; not?: string }> =>
    Object.fromEntries(s.icerik.bolumler.flatMap((b) => b.sorular).map((q) => [q.anahtar, { deger }]));

  const rfqAc = async (): Promise<RfqAyrintisi> => tamam(gonder(yonetici, '/siparisler/rfq/ekle', {
    musteriRfqNo: 'ORN-MRFQ-1', firmaId: musteriId, konu: 'Deneme formlar',
    kalemler: [{ malzemeNo: null, tanim: 'Deneme parça A', miktar: '10', yillikAdet: '1200', partiMiktari: '100' }],
  }));
  const gonderilmis = async (): Promise<RfqAyrintisi> => {
    const r = await rfqAc();
    return tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirmeye-gonder`, { surum: r.surum }));
  };
  const degerlendir = async (r: RfqAyrintisi, basliklar: Record<string, unknown> = BASLIKLAR): Promise<RfqAyrintisi> => tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirme-yaz`, {
    basliklar, kalemler: r.kalemler.map((k) => ({ id: k.id, yapilabilirlik: 'yapilabilir' })), cevrimDk: '12', hazirlikDk: '30', oneri: 'go', acikSorular: null, surum: r.surum,
  }));

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_rfq_formlari');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    const c = await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Firma Form', tur: 'musteri' });
    assert.equal(c.statusCode, 200, c.body);
    musteriId = c.json<{ firma: { id: number } }>().firma.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('hazır şablonlar: üç form sabit bölümlerle gelir; RFQ okuyan şablonu okur, okuyamayan 403', async () => {
    const s = await sablonlar();
    assert.deepEqual(s.sablonlar.map((x) => x.tur).sort(), ['go-no-go', 'on-teknik', 'rfq']);
    const on = s.sablonlar.find((x) => x.tur === 'on-teknik');
    assert.deepEqual(on?.icerik.bolumler.map((b) => b.anahtar), ['geometri', 'tezgah', 'malzeme', 'fason', 'kalite', 'takim']);
    assert.equal(s.sablonlar.find((x) => x.tur === 'go-no-go')?.icerik.esik, '3.5');
    // 4001-5 a: teslim şekli Türkçe adıyla, kısaltma parantezde; şablon sürümü göçle bir arttı, öteki sorular yerinde.
    const rfqSablonu = s.sablonlar.find((x) => x.tur === 'rfq');
    const ticari = rfqSablonu?.icerik.bolumler.find((b) => b.anahtar === 'ticari');
    assert.deepEqual(ticari?.sorular.find((q) => q.anahtar === 'teslim-sekli')?.secenekler,
      ['İşyerinde teslim (EXW)', 'Taşıyıcıya teslim (FCA)', 'Belirlenen yerde teslim (DAP)', 'Gümrük vergisi ödenmiş teslim (DDP)']);
    assert.deepEqual(ticari?.sorular.map((q) => q.anahtar), ['teslim-sekli', 'odeme', 'cerceve', 'fiyat-gecerlilik']);
    // 4055 a: malzeme sertifikası EN 10204 belge adıyla, kod parantezde; ipucu yerinde. İki göç, şablon sürümü 3.
    const teknik = rfqSablonu?.icerik.bolumler.find((b) => b.anahtar === 'teknik')?.sorular.find((q) => q.anahtar === 'malzeme-sertifikasi');
    assert.deepEqual(teknik?.secenekler, ['Gerekmez', 'Uygunluk beyanı (2.1)', 'Deney raporu (2.2)', 'Muayene belgesi (3.1)', 'Bağımsız onaylı muayene belgesi (3.2)']);
    assert.equal(teknik?.ipucu, 'EN 10204');
    assert.equal(rfqSablonu?.surum, 3);
    assert.equal((await oku((await girisYap('satis')).cerez, '/siparisler/rfq-form-sablonlari')).statusCode, 200);
    assert.equal((await oku((await girisYap('operator')).cerez, '/siparisler/rfq-form-sablonlari')).statusCode, 403);
  });

  test('kalem yıllık adet ve parti miktarı saklanır; sıfır reddedilir', async () => {
    const r = await rfqAc();
    assert.match(r.kalemler[0]?.yillikAdet ?? '', /^1200(\.0+)?$/);
    assert.match(r.kalemler[0]?.partiMiktari ?? '', /^100(\.0+)?$/);
    const sifir = await gonder(yonetici, `/siparisler/rfq/${r.id}/guncelle`, {
      musteriRfqNo: 'ORN-MRFQ-1', firmaId: musteriId, konu: 'Deneme formlar', kalemler: [{ tanim: 'Deneme parça A', miktar: '10', yillikAdet: '0' }], surum: r.surum,
    });
    assert.equal(sifir.statusCode, 400, sifir.body);
  });

  test('form aşamasında ve yetkilisince yazılır; şablonda olmayan soru, tipine uymayan değer 400, eski sürüm 409', async () => {
    const r = await rfqAc();
    const rfqSablon = await sablon('rfq');
    const ilk = rfqSablon.icerik.bolumler[0]?.sorular[0];
    assert.ok(ilk);
    const yazildi = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/rfq-formu-yaz`, { cevaplar: { [ilk.anahtar]: { deger: null } }, surum: r.surum }));
    assert.equal(yazildi.surum, r.surum + 1);
    assert.equal(yazildi.formlar.rfq?.sablonSurum, rfqSablon.surum);
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/rfq-formu-yaz`, { cevaplar: {}, surum: r.surum })).statusCode, 409);
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/rfq-formu-yaz`, { cevaplar: { yok: { deger: 'evet' } }, surum: yazildi.surum })).statusCode, 400);
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/on-teknik-formu-yaz`, { cevaplar: {}, surum: yazildi.surum })).statusCode, 422, 'taslakta ön teknik yazılmaz');

    const g = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirmeye-gonder`, { surum: yazildi.surum }));
    const on = await sablon('on-teknik');
    const satis = await girisYap('satis');
    assert.equal((await gonder(satis.cerez, `/siparisler/rfq/${r.id}/on-teknik-formu-yaz`, { cevaplar: {}, surum: g.surum })).statusCode, 403);
    const anahtar = on.icerik.bolumler[0]?.sorular[0]?.anahtar ?? '';
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/on-teknik-formu-yaz`, { cevaplar: { [anahtar]: { deger: 'belki' } }, surum: g.surum })).statusCode, 400);
    const cam = await girisYap('cam');
    const f = await tamam(gonder(cam.cerez, `/siparisler/rfq/${r.id}/on-teknik-formu-yaz`, { cevaplar: hepsi(on, 'uygun'), surum: g.surum }));
    assert.equal(f.formlar.onTeknik?.cevaplar[anahtar]?.deger, 'uygun');
    assert.match(f.formlar.onTeknik?.yazan ?? '', /^Deneme rfqf-/);
    assert.equal(f.formlar.rfq?.cevaplar[ilk.anahtar]?.deger, null, 'RFQ formu yerinde kalır');
  });

  test('kontrol listesi bitirmeyi engellemez (yalnız uyarı, 20:24Z c); notsuz risk kaydedilir; GO/NO-GO puanı öneri olarak hesaplanır', async () => {
    const r = await gonderilmis();
    const on = await sablon('on-teknik');
    const tezgah = on.icerik.bolumler.find((b) => b.anahtar === 'tezgah')?.sorular[0]?.anahtar ?? '';
    const riskli = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/on-teknik-formu-yaz`, { cevaplar: { [tezgah]: { deger: 'engel' } }, surum: r.surum }));
    assert.equal(riskli.formlar.onTeknik?.cevaplar[tezgah]?.not, null);
    const d = await degerlendir(riskli);
    const b = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirmeyi-bitir`, { surum: d.surum }));
    assert.equal(b.durum, 'karar-bekliyor', 'eksik liste ve çelişen başlık bitirmeyi durdurmaz');
    // 4001-8 a: karar beklerken liste sonradan düzeltilir; aşama değişmez.
    const duzeltilen = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/on-teknik-formu-yaz`, { cevaplar: { [tezgah]: { deger: 'uygun' } }, surum: b.surum }));
    assert.deepEqual([duzeltilen.durum, duzeltilen.formlar.onTeknik?.cevaplar[tezgah]?.deger], ['karar-bekliyor', 'uygun']);

    const gng = await sablon('go-no-go');
    const k = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/go-no-go-formu-yaz`, { cevaplar: hepsi(gng, '4'), surum: duzeltilen.surum }));
    assert.deepEqual([k.formlar.goNoGo?.puan, k.formlar.goNoGo?.oneri], ['4.00', 'go']);
    const dusuk = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/go-no-go-formu-yaz`, { cevaplar: hepsi(gng, '2'), surum: k.surum }));
    assert.deepEqual([dusuk.formlar.goNoGo?.puan, dusuk.formlar.goNoGo?.oneri], ['2.00', 'no-go']);
    const karar = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/karar`, { karar: 'go', surum: dusuk.surum }));
    assert.equal(karar.durum, 'go', 'öneri kararı bağlamaz');
    const kayitlar = await o().sahip.sorgu<{ n: string }>("SELECT count(*)::text AS n FROM siparisler_rfq_form_kaydi WHERE rfq_id = $1 AND tur = 'go-no-go'", [r.id]);
    assert.equal(kayitlar[0]?.n, '2', 'her kayıt yeni satır');
  });

  test('4001-2 a: ön teknik tek kayıtta yazılır; form reddedilirse değerlendirme de yazılmaz; yetki ve aşama ayrı uçlarla aynı', async () => {
    const r = await gonderilmis();
    const on = await sablon('on-teknik');
    const ilkSoru = on.icerik.bolumler[0]?.sorular[0]?.anahtar ?? '';
    const govde = (x: RfqAyrintisi, cevaplar: Record<string, unknown>) => ({
      degerlendirme: { basliklar: BASLIKLAR, kalemler: x.kalemler.map((k) => ({ id: k.id, yapilabilirlik: 'yapilabilir' })), cevrimDk: '12', hazirlikDk: '30', oneri: 'go', acikSorular: null },
      cevaplar, surum: x.surum,
    });
    const red = await gonder(yonetici, `/siparisler/rfq/${r.id}/on-teknik-yaz`, govde(r, { [ilkSoru]: { deger: 'belki' } }));
    assert.equal(red.statusCode, 400, red.body);
    const sonra = await tamam(oku(yonetici, `/siparisler/rfq/${r.id}`));
    assert.equal(sonra.degerlendirme, null, 'form reddedilince değerlendirme de geri alınır');
    assert.equal(sonra.surum, r.surum);
    assert.equal((await gonder((await girisYap('satis')).cerez, `/siparisler/rfq/${r.id}/on-teknik-yaz`, govde(r, {}))).statusCode, 403);
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/on-teknik-yaz`, govde({ ...r, surum: r.surum - 1 }, {}))).statusCode, 409);
    const cam = await girisYap('cam');
    const y = await tamam(gonder(cam.cerez, `/siparisler/rfq/${r.id}/on-teknik-yaz`, govde(r, hepsi(on, 'risk'))));
    assert.equal(y.degerlendirme?.oneri, 'go');
    assert.equal(y.formlar.onTeknik?.cevaplar[ilkSoru]?.deger, 'risk');
    assert.equal(y.surum, r.surum + 2, 'iki yazma, her biri sürümü bir artırır');
    const taslak = await rfqAc();
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${taslak.id}/on-teknik-yaz`, govde(taslak, {}))).statusCode, 422, 'taslakta ön teknik yazılmaz');
  });

  test('şablonu yalnız yönetici kaydeder; bölümler değişmez; doldurulmuş form kendi sorularıyla kalır, yeni form yeni şablonla', async () => {
    const r = await rfqAc();
    const eski = await sablon('rfq');
    const ilk = eski.icerik.bolumler[0]?.sorular[0];
    assert.ok(ilk);
    const dolu = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/rfq-formu-yaz`, { cevaplar: { [ilk.anahtar]: { deger: null } }, surum: r.surum }));

    const yeniSoru = { anahtar: 'deneme-yeni', metin: 'Deneme yeni soru', ipucu: null, tip: 'metin', secenekler: [], agirlik: null };
    const icerik = { ...eski.icerik, bolumler: eski.icerik.bolumler.map((b, i) => (i === 0 ? { ...b, sorular: [yeniSoru] } : b)) };
    const satis = await girisYap('satis');
    assert.equal((await gonder(satis.cerez, '/siparisler/rfq-form-sablonlari/rfq/kaydet', { icerik, surum: eski.surum })).statusCode, 403);
    const bolumsuz = await gonder(yonetici, '/siparisler/rfq-form-sablonlari/rfq/kaydet', { icerik: { ...icerik, bolumler: icerik.bolumler.slice(1) }, surum: eski.surum });
    assert.equal(bolumsuz.statusCode, 400, bolumsuz.body);
    const kayit = await tamam<FormSablonlariCevabi>(gonder(yonetici, '/siparisler/rfq-form-sablonlari/rfq/kaydet', { icerik, surum: eski.surum }));
    const yeni = kayit.sablonlar.find((x) => x.tur === 'rfq');
    assert.equal(yeni?.surum, eski.surum + 1);
    assert.match(yeni?.guncelleyen ?? '', /^Deneme rfqf-/);
    assert.equal((await gonder(yonetici, '/siparisler/rfq-form-sablonlari/rfq/kaydet', { icerik, surum: eski.surum })).statusCode, 409);

    const ayrinti = await tamam(oku(yonetici, `/siparisler/rfq/${r.id}`));
    assert.equal(ayrinti.formlar.rfq?.icerik.bolumler[0]?.sorular[0]?.anahtar, ilk.anahtar, 'doldurulmuş form eski sorularıyla');
    assert.equal(ayrinti.formlar.rfq?.sablonSurum, eski.surum);
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/rfq-formu-yaz`, { cevaplar: { [ilk.anahtar]: { deger: null } }, surum: dolu.surum })).statusCode, 400, 'kaldırılan soruya cevap reddedilir');
    const guncel = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/rfq-formu-yaz`, { cevaplar: { 'deneme-yeni': { deger: 'Deneme cevap' } }, surum: dolu.surum }));
    assert.deepEqual([guncel.formlar.rfq?.sablonSurum, guncel.formlar.rfq?.icerik.bolumler[0]?.sorular[0]?.anahtar], [eski.surum + 1, 'deneme-yeni']);
  });
});
