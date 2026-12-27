import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { RfqAyrintisi, RfqListesiCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

describe('siparisler satış RFQ (3829 dilim 2a; gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let operator = '';
  let sayac = 0;
  let musteriId = 0;
  let tedarikciId = 0;
  let mamulNo = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function girisYap(rolKodu: string | null): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `rfq-${(sayac += 1)}`;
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

  const istek = (degisen: Record<string, unknown> = {}): Record<string, unknown> => ({
    firmaId: musteriId, musteriRfqNo: 'ORN-MRFQ-1', konu: 'Deneme RFQ', ilgiliKisi: 'Deneme ilgili', istenenTarih: '2099-01-15', sonTarih: '2099-01-05', aciklama: null,
    kalemler: [{ malzemeNo: mamulNo, tanim: 'Deneme parça A', miktar: '100' }, { malzemeNo: null, tanim: 'Kartı açılmamış parça', miktar: '10', birim: null }],
    ...degisen,
  });
  async function rfqAc(degisen: Record<string, unknown> = {}): Promise<RfqAyrintisi> {
    const c = await gonder(yonetici, '/siparisler/rfq/ekle', istek(degisen));
    assert.equal(c.statusCode, 200, c.body);
    return c.json<RfqAyrintisi>();
  }
  async function kartAc(tur: string): Promise<number> {
    sayac += 1;
    const kimlik = `rfq-dnm-${sayac}`;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'RFQ-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [kimlik, tur, sayac, JSON.stringify({ id: kimlik, com: { ad: `Deneme ${tur}` } }), yoneticiId],
    ))!.no;
  }
  async function firmaAc(tur: string): Promise<number> {
    const c = await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: `Deneme Firma ${(sayac += 1)}`, tur });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<{ firma: { id: number } }>().firma.id;
  }

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_rfq');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    operator = (await girisYap('operator')).cerez;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('RFQ-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    mamulNo = await kartAc('mamul');
    musteriId = await firmaAc('musteri');
    tedarikciId = await firmaAc('tedarikci');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('RFQ açılır: numara RFQ-YYYY-NNN, durum taslak, kalemler sırasıyla; kartlı kalemde birim kartın', async () => {
    const r = await rfqAc();
    assert.match(r.no, new RegExp(`^RFQ-${tesisGunu(Date.now()).slice(0, 4)}-\\d{3,}$`));
    assert.equal(r.durum, 'taslak');
    assert.equal(r.konu, 'Deneme RFQ');
    assert.equal(r.sonTarih, '2099-01-05');
    assert.deepEqual(r.kalemler.map((k) => [k.sira, k.tanim, k.miktar, k.malzemeNo]), [[1, 'Deneme parça A', '100.000', mamulNo], [2, 'Kartı açılmamış parça', '10.000', null]]);
    assert.equal(r.kalemSayisi, 2);
    assert.equal(r.teklifId, null);
    const liste = (await oku(yonetici, `/siparisler/rfq?ara=${encodeURIComponent(r.no)}`)).json<RfqListesiCevabi>();
    assert.deepEqual(liste.satirlar.map((s) => s.id), [r.id]);
    assert.equal((await oku(yonetici, '/siparisler/rfq?durum=iptal')).json<RfqListesiCevabi>().satirlar.some((s) => s.id === r.id), false);
  });

  test('numara ortak sayaçtan ve kendi kalıbından gelir; teklif sayacından bağımsızdır', async () => {
    const a = await rfqAc();
    const sira = (no: string) => Number(no.split('-')[2]);
    const t = await gonder(yonetici, '/siparisler/teklifler/ekle', { firmaId: musteriId, baslik: 'Deneme', satirlar: [{ malzemeNo: mamulNo, tanim: 'Deneme', miktar: '1' }] });
    assert.equal(t.statusCode, 200, t.body);
    assert.equal(sira((await rfqAc()).no), sira(a.no) + 1);
    assert.equal((await gonder(yonetici, '/ayarlar/siparisler.rfq-no/degistir', { deger: 'SR{YY}-{SAYAC:4}' })).statusCode, 200);
    assert.match((await rfqAc()).no, /^SR\d{2}-\d{4}$/);
    assert.equal((await gonder(yonetici, '/ayarlar/siparisler.rfq-no/degistir', { deger: 'RFQ-{YYYY}-{SAYAC:3}' })).statusCode, 200);
  });

  test('yetki: siparisler.oku olmayan okuyamaz, siparisler.yaz olmayan yazamaz; girişsiz 401', async () => {
    const r = await rfqAc();
    assert.equal((await oku(operator, '/siparisler/rfq')).statusCode, 403);
    assert.equal((await oku(operator, `/siparisler/rfq/${r.id}`)).statusCode, 403);
    assert.equal((await gonder(operator, '/siparisler/rfq/ekle', istek())).statusCode, 403);
    assert.equal((await gonder(operator, `/siparisler/rfq/${r.id}/iptal`, { surum: r.surum, neden: 'Deneme' })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: '/api/siparisler/rfq' })).statusCode, 401);
  });

  test('doğrulama: kalemsiz, konusuz, müşteri RFQ numarasız, tedarikçi firmalı RFQ açılmaz; numara harcanmaz', async () => {
    const once = (await rfqAc()).no;
    assert.equal((await gonder(yonetici, '/siparisler/rfq/ekle', istek({ musteriRfqNo: ' ' }))).statusCode, 400);
    assert.equal((await gonder(yonetici, '/siparisler/rfq/ekle', istek({ musteriRfqNo: undefined }))).statusCode, 400);
    assert.equal((await gonder(yonetici, '/siparisler/rfq/ekle', istek({ kalemler: [] }))).statusCode, 400);
    assert.equal((await gonder(yonetici, '/siparisler/rfq/ekle', istek({ konu: '  ' }))).statusCode, 400);
    assert.equal((await gonder(yonetici, '/siparisler/rfq/ekle', istek({ firmaId: tedarikciId }))).statusCode, 400);
    const sira = (no: string) => Number(no.split('-')[2]);
    assert.equal(sira((await rfqAc()).no), sira(once) + 1);
  });

  test('taslak düzenlenir (sürümlü, kalemler yeniden yazılır); eski sürümle yazma 409; iptal nedeni zorunlu, iptal edilen düzenlenmez', async () => {
    const r = await rfqAc();
    const g = await gonder(yonetici, `/siparisler/rfq/${r.id}/guncelle`, { ...istek({ konu: 'Deneme RFQ 2', kalemler: [{ malzemeNo: null, tanim: 'Tek kalem', miktar: '5' }] }), surum: r.surum });
    assert.equal(g.statusCode, 200, g.body);
    const r2 = g.json<RfqAyrintisi>();
    assert.equal(r2.konu, 'Deneme RFQ 2');
    assert.deepEqual(r2.kalemler.map((k) => k.tanim), ['Tek kalem']);
    assert.equal(r2.surum, r.surum + 1);
    assert.equal(r2.no, r.no);
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/guncelle`, { ...istek(), surum: r.surum })).statusCode, 409);
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/iptal`, { surum: r2.surum, neden: ' ' })).statusCode, 400);
    const i = await gonder(yonetici, `/siparisler/rfq/${r.id}/iptal`, { surum: r2.surum, neden: 'Müşteri vazgeçti' });
    assert.equal(i.statusCode, 200, i.body);
    const r3 = i.json<RfqAyrintisi>();
    assert.equal(r3.durum, 'iptal');
    assert.equal(r3.iptalNedeni, 'Müşteri vazgeçti');
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/guncelle`, { ...istek(), surum: r3.surum })).statusCode, 422);
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/iptal`, { surum: r3.surum, neden: 'Yine' })).statusCode, 422);
    assert.equal((await oku(yonetici, '/siparisler/rfq/999999')).statusCode, 404);
  });

  test('eski sürümle iptal 409 ve RFQ değişmez; konudan aranır', async () => {
    const r = await rfqAc({ konu: 'Deneme konu arama' });
    const g = await gonder(yonetici, `/siparisler/rfq/${r.id}/guncelle`, { ...istek({ konu: 'Deneme konu arama 2' }), surum: r.surum });
    assert.equal(g.statusCode, 200, g.body);
    assert.equal((await gonder(yonetici, `/siparisler/rfq/${r.id}/iptal`, { surum: r.surum, neden: 'Eski sürüm' })).statusCode, 409);
    const a = (await oku(yonetici, `/siparisler/rfq/${r.id}`)).json<RfqAyrintisi>();
    assert.deepEqual([a.durum, a.iptalNedeni, a.surum], ['taslak', null, r.surum + 1]);
    const liste = (await oku(yonetici, `/siparisler/rfq?ara=${encodeURIComponent('konu arama 2')}`)).json<RfqListesiCevabi>();
    // 3902: müşterinin RFQ numarası kaydedilir, ayrıntıda döner ve aramada bulunur.
    const m = await rfqAc({ musteriRfqNo: 'ORN-MUSTERI-RFQ-42' });
    assert.equal(m.musteriRfqNo, 'ORN-MUSTERI-RFQ-42');
    const mg = (await gonder(yonetici, `/siparisler/rfq/${m.id}/guncelle`, { ...istek({ musteriRfqNo: 'ORN-MUSTERI-RFQ-43' }), surum: m.surum })).json<RfqAyrintisi>();
    assert.equal(mg.musteriRfqNo, 'ORN-MUSTERI-RFQ-43');
    const bulunan = (await oku(yonetici, `/siparisler/rfq?ara=${encodeURIComponent('MUSTERI-RFQ-43')}`)).json<RfqListesiCevabi>();
    assert.deepEqual(bulunan.satirlar.map((x) => x.id), [m.id]);
    assert.deepEqual(liste.satirlar.map((s) => s.id), [r.id]);
  });

  test('5047: liste açanı ve son düzenleyeni adıyla verir; düzenlenmemiş RFQ\'da düzenleyen null', async () => {
    const baska = await girisYap(null);
    const duzenlenen = await rfqAc({ konu: 'Deneme iz konusu 1' });
    const duz = await rfqAc({ konu: 'Deneme iz konusu 2' });
    const g = await gonder(baska.cerez, `/siparisler/rfq/${duzenlenen.id}/guncelle`, { ...istek({ konu: 'Deneme iz konusu 1b' }), surum: duzenlenen.surum });
    assert.equal(g.statusCode, 200, g.body);
    const { satirlar } = (await oku(yonetici, '/siparisler/rfq?ara=iz%20konusu')).json<RfqListesiCevabi>();
    const izi = (id: number) => satirlar.find((s) => s.id === id)?.iz;
    const adi = async (id: number) => (await o().sahip.tek<{ ad: string }>('SELECT ad FROM kisi WHERE id = $1', [id]))?.ad;
    assert.equal(izi(duzenlenen.id)?.acan.ad, await adi(yoneticiId));
    assert.equal(izi(duzenlenen.id)?.duzenleyen?.ad, await adi(baska.id));
    assert.equal(izi(duzenlenen.id)?.duzenleyen?.zaman, g.json<RfqAyrintisi>().guncelleme);
    assert.equal(izi(duz.id)?.acan.ad, await adi(yoneticiId));
    assert.equal(izi(duz.id)?.duzenleyen, null);
  });

  test('kartsız kalemde listede olmayan birim 400; kartlı kaleme gönderilen birim yok sayılır', async () => {
    const kartsiz = await gonder(yonetici, '/siparisler/rfq/ekle', istek({ kalemler: [{ malzemeNo: null, tanim: 'Deneme', miktar: '1', birim: 'deneme-yok' }] }));
    assert.equal(kartsiz.statusCode, 400, kartsiz.body);
    assert.match(kartsiz.body, /kalemler\.0\.birim/);
    const kartinBirimi = (await rfqAc()).kalemler[0]?.birim ?? null;
    const r = await rfqAc({ kalemler: [{ malzemeNo: mamulNo, tanim: 'Deneme', miktar: '1', birim: 'deneme-yok' }] });
    assert.equal(r.kalemler[0]?.birim ?? null, kartinBirimi);
    assert.notEqual(r.kalemler[0]?.birim, 'deneme-yok');
  });

  test("açılmış RFQ'nun müşterisi değişmez (belge klasörü taşınmaz): başka müşteriyle güncelleme 400, kayıt değişmez", async () => {
    const r = await rfqAc();
    const baska = await firmaAc('musteri');
    const c = await gonder(yonetici, `/siparisler/rfq/${r.id}/guncelle`, { ...istek({ firmaId: baska }), surum: r.surum });
    assert.equal(c.statusCode, 400, c.body);
    assert.match(c.body, /firmaId/);
    const a = (await oku(yonetici, `/siparisler/rfq/${r.id}`)).json<RfqAyrintisi>();
    assert.deepEqual([a.firmaId, a.surum], [musteriId, r.surum]);
  });

  test('göç: iptal nedeni yalnız iptalde dolu; teklife tek RFQ bağlanır; RFQ\'suz teklif açılır', async () => {
    const r = await rfqAc();
    await assert.rejects(o().sahip.sorgu("UPDATE siparisler_rfq SET iptal_nedeni = 'x' WHERE id = $1", [r.id]), /siparisler_rfq_iptal_nedenli/);
    const teklifAc = async () => {
      const c = await gonder(yonetici, '/siparisler/teklifler/ekle', { firmaId: musteriId, baslik: 'Deneme', satirlar: [{ malzemeNo: mamulNo, tanim: 'Deneme', miktar: '1' }] });
      assert.equal(c.statusCode, 200, c.body);
      return c.json<{ id: number }>().id;
    };
    const t1 = await teklifAc();
    const t2 = await teklifAc();
    await o().sahip.sorgu('UPDATE siparisler_teklif SET rfq_id = $2 WHERE id = $1', [t1, r.id]);
    await assert.rejects(o().sahip.sorgu('UPDATE siparisler_teklif SET rfq_id = $2 WHERE id = $1', [t2, r.id]), /siparisler_teklif_rfq_tek/);
    const a = (await oku(yonetici, `/siparisler/rfq/${r.id}`)).json<RfqAyrintisi>();
    assert.equal(a.teklifId, t1);
  });
});
