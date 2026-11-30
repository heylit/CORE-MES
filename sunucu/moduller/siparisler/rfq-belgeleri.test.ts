import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { RfqAyrintisi, RfqBelgeleriCevabi, RfqToplantilariCevabi, TeklifBelgeleriCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { kablola } from '../../kablolama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { rfqAra, rfqKalemKunyeleri, rfqKonuOzeti, rfqOnRotaKaynagi, rfqToplantiOzeti } from './disari.ts';

const PAROLA = 'dogru-parola-1';
const pdf = (): Buffer => Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(1200)]);

const TAM_BASLIKLAR = {
  geometri: { durum: 'uygun' }, tezgah: { durum: 'uygun' }, malzeme: { durum: 'uygun' },
  fason: { durum: 'uygun' }, kalite: { durum: 'uygun' }, takim: { durum: 'uygun' },
};

describe('siparisler satış RFQ belgeleri ve teklif sürümünün dayandığı belgeler (3829 dilim 4b; gerçek PostgreSQL, gerçek giriş)', () => {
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

  async function girisYap(rolKodu: string): Promise<{ cerez: string; islemler: string[]; kullanici: Kullanici }> {
    const kullaniciAdi = `rfqb-${(sayac += 1)}`;
    await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
      const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
      await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    const kullanici = c.json<{ kullanici: Kullanici }>().kullanici;
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', islemler: kullanici.islemler, kullanici };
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

  async function klasorler(rfqId: number): Promise<{ rfq: number; anlasma: number }> {
    const r = await o().sahip.tek<{ id: number }>("SELECT id FROM ortak_dosyalar_klasor WHERE kaynak_tur = 'rfq' AND kaynak_id = $1", [rfqId]);
    const a = await o().sahip.tek<{ id: number }>("SELECT id FROM ortak_dosyalar_klasor WHERE kaynak_tur = 'rfq-anlasma' AND kaynak_id = $1", [rfqId]);
    assert.ok(r !== null && a !== null, 'RFQ klasörü ve Anlaşmalar açılmış olmalı');
    return { rfq: r.id, anlasma: a.id };
  }

  async function yukle(cerez: string, klasorId: number, ad: string): Promise<number> {
    const icerik = pdf();
    const ozet = createHash('sha256').update(icerik).digest('hex');
    const p = await app.inject({
      method: 'POST', url: `/api/dosyalar/${ozet}/parca`, payload: { sira: 0, toplam: 1, veri: icerik.toString('base64') }, headers: { cookie: cerez },
    });
    assert.equal(p.statusCode, 200, p.body);
    return (await tamam<{ id: number }>(gonder(cerez, `/ortak-dosyalar/klasorler/${klasorId}/yukle`, { ad, ozet }))).id;
  }

  const belgeler = (cerez: string, rfqId: number) => tamam<RfqBelgeleriCevabi>(oku(cerez, `/siparisler/rfq/${rfqId}/belgeler`));
  const etiketle = (cerez: string, rfqId: number, govde: unknown) => gonder(cerez, `/siparisler/rfq/${rfqId}/belge-etiketle`, govde);

  const rfqAc = (konu: string) => tamam(gonder(yonetici, '/siparisler/rfq/ekle', {
    musteriRfqNo: 'ORN-MRFQ-1', firmaId: musteriId, konu, paraBirimi: 'EUR', kalemler: [{ malzemeNo: null, tanim: 'Deneme parça A', miktar: '10' }],
  }));

  async function goVer(r: RfqAyrintisi): Promise<RfqAyrintisi> {
    const g = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirmeye-gonder`, { surum: r.surum }));
    const d = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirme-yaz`, {
      basliklar: TAM_BASLIKLAR, kalemler: g.kalemler.map((k) => ({ id: k.id, yapilabilirlik: 'yapilabilir' })),
      cevrimDk: '12', hazirlikDk: '30', oneri: 'go', acikSorular: null, surum: g.surum,
    }));
    const b = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirmeyi-bitir`, { surum: d.surum }));
    return tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/karar`, { karar: 'go', surum: b.surum }));
  }

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_rfq_belgeleri');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kablola();
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'rfqb-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'rfqb-yonetici', parola: PAROLA } });
    yonetici = String(c.headers['set-cookie']).split(';')[0] ?? '';
    await tamam(gonder(yonetici, '/ortak-dosyalar/ayarlar/kok-ac', {}));
    musteriId = (await tamam<{ firma: { id: number } }>(gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Firma RFQ Belge', tur: 'musteri' }))).firma.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('SIP-RFQ-11: RFQ belge listesi kişinin düzeyiyle gelir; Anlaşmalar CAM\'de hiç görünmez; etiketi rfq-yaz yazar', async () => {
    const r = await rfqAc('Deneme belge listesi');
    const k = await klasorler(r.id);
    const cizim = await yukle(yonetici, k.rfq, 'ORN-cizim.pdf');
    const nda = await yukle(yonetici, k.anlasma, 'ORN-NDA.pdf');

    const ilk = await belgeler(yonetici, r.id);
    assert.equal(ilk.teklifSurumNo, null);
    assert.deepEqual(
      ilk.belgeler?.map((b) => [b.ad, b.altYol, b.tur, b.etiketli, b.musteriRev, b.surumSirasi, b.durum]).sort(),
      [['ORN-NDA.pdf', ['Anlaşmalar'], 'diger', false, null, 1, null], ['ORN-cizim.pdf', [], 'diger', false, null, 1, null]],
    );
    assert.ok(ilk.belgeler?.every((b) => b.yukleyen === 'Deneme Yönetici'));

    const e = await tamam<RfqBelgeleriCevabi>(etiketle(yonetici, r.id, { dosyaId: cizim, tur: 'cizim', musteriRev: ' Rev C ' }));
    assert.deepEqual(e.belgeler?.filter((b) => b.dosyaId === cizim).map((b) => [b.tur, b.etiketli, b.musteriRev]), [['cizim', true, 'Rev C']]);
    // Aynı dosya yeniden etiketlenir (üzerine yazılır); boş revizyon null olur.
    const e2 = await tamam<RfqBelgeleriCevabi>(etiketle(yonetici, r.id, { dosyaId: cizim, tur: 'step', musteriRev: '  ' }));
    assert.deepEqual(e2.belgeler?.filter((b) => b.dosyaId === cizim).map((b) => [b.tur, b.musteriRev]), [['step', null]]);
    assert.equal((await etiketle(yonetici, r.id, { dosyaId: cizim, tur: 'cizim', musteriRev: 'R'.repeat(21) })).statusCode, 400);
    assert.equal((await etiketle(yonetici, r.id, { dosyaId: cizim, tur: 'resim', musteriRev: null })).statusCode, 400);
    // Başka RFQ'nun klasöründeki dosya bu RFQ'da etiketlenmez.
    const baska = await rfqAc('Deneme başka RFQ');
    const baskaDosya = await yukle(yonetici, (await klasorler(baska.id)).rfq, 'ORN-baska.pdf');
    assert.equal((await etiketle(yonetici, r.id, { dosyaId: baskaDosya, tur: 'cizim', musteriRev: null })).statusCode, 404);

    const cam = await girisYap('cam');
    const camGorur = await belgeler(cam.cerez, r.id);
    assert.deepEqual(camGorur.belgeler?.map((b) => b.ad), ['ORN-cizim.pdf']);
    assert.ok(!JSON.stringify(camGorur).includes('Anlaşmalar'));
    assert.equal((await etiketle(cam.cerez, r.id, { dosyaId: cizim, tur: 'cizim', musteriRev: null })).statusCode, 403);

    const satis = await girisYap('satis');
    assert.deepEqual((await belgeler(satis.cerez, r.id)).belgeler?.map((b) => b.ad).sort(), ['ORN-NDA.pdf', 'ORN-cizim.pdf']);
    const s = await tamam<RfqBelgeleriCevabi>(etiketle(satis.cerez, r.id, { dosyaId: nda, tur: 'anlasma', musteriRev: null }));
    assert.equal(s.belgeler?.find((b) => b.dosyaId === nda)?.tur, 'anlasma');
    const etiketSayisi = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM siparisler_rfq_belgesi WHERE rfq_id = $1', [r.id]);
    assert.equal(etiketSayisi?.n, 2);

    // İptal edilen RFQ'nun belgesi etiketlenmez.
    const g = await tamam(oku(yonetici, `/siparisler/rfq/${r.id}`));
    await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/iptal`, { neden: 'Deneme iptal', surum: g.surum }));
    assert.equal((await etiketle(yonetici, r.id, { dosyaId: cizim, tur: 'cizim', musteriRev: null })).statusCode, 422);
  });

  test('SIP-RFQ-12: teklif sürümü o anki belge sürümlerini saklar; yeni sürüm ya da yeni dosya "Belge değişti" ve "yeni" olur', async () => {
    const r = await rfqAc('Deneme belge izi');
    const k = await klasorler(r.id);
    const cizim = await yukle(yonetici, k.rfq, 'ORN-izi-cizim.pdf');
    await yukle(yonetici, k.anlasma, 'ORN-izi-NDA.pdf');
    await tamam(etiketle(yonetici, r.id, { dosyaId: cizim, tur: 'cizim', musteriRev: 'Rev B' }));
    const go = await goVer(r);
    const h = await tamam(gonder(yonetici, `/siparisler/rfq/${go.id}/teklif-hazirla`, { surum: go.surum }));
    assert.ok(h.teklifId !== null);

    // Sürüm verilmeden önce karşılaştırılacak bir şey yoktur.
    const onceTeklif = await tamam<TeklifBelgeleriCevabi>(oku(yonetici, `/siparisler/teklifler/${h.teklifId}/belgeler`));
    assert.deepEqual(onceTeklif, { rfqId: r.id, surumler: [], sonradanEklenen: null });

    const satis = await girisYap('satis');
    const t = await tamam<TeklifAyrintisi>(oku(satis.cerez, `/siparisler/teklifler/${h.teklifId}`));
    await tamam<TeklifAyrintisi>(gonder(satis.cerez, `/siparisler/teklifler/${t.id}/surum-ver`, {
      surum: t.surum, fiyatlar: t.satirlar.map((x) => ({ satirId: x.id, birimFiyat: '5' })),
    }));
    // Kayıt sonradan değişmez: etiket değişse de teklif izi o anki revizyonu gösterir.
    await tamam(etiketle(yonetici, r.id, { dosyaId: cizim, tur: 'cizim', musteriRev: 'Rev C' }));
    await assert.rejects(o().sahip.sorgu("UPDATE siparisler_teklif_surumu_belgesi SET musteri_rev = 'X' WHERE dosya_id = $1", [cizim]));

    const ayni = await tamam<TeklifBelgeleriCevabi>(oku(yonetici, `/siparisler/teklifler/${t.id}/belgeler`));
    assert.equal(ayni.sonradanEklenen, 0);
    assert.deepEqual(
      ayni.surumler?.map((v) => [v.surumNo, v.belgeler.map((b) => [b.ad, b.tur, b.musteriRev, b.dosyaSurumu, b.guncelSurum, b.degisti]).sort()]),
      [[1, [['ORN-izi-NDA.pdf', 'diger', null, 1, 1, false], ['ORN-izi-cizim.pdf', 'cizim', 'Rev B', 1, 1, false]]]],
    );
    const rAyni = await belgeler(yonetici, r.id);
    assert.equal(rAyni.teklifSurumNo, 1);
    assert.equal(rAyni.teklifNo, t.no);
    assert.deepEqual(rAyni.belgeler?.map((b) => [b.ad, b.teklifteki, b.durum]).sort(), [['ORN-izi-NDA.pdf', 1, 'ayni'], ['ORN-izi-cizim.pdf', 1, 'ayni']]);

    // Müşteri yeni revizyon gönderdi: aynı adla yükleme yeni sürümdür; ayrıca yeni bir dosya geldi.
    assert.equal(await yukle(yonetici, k.rfq, 'ORN-izi-cizim.pdf'), cizim);
    await yukle(yonetici, k.rfq, 'ORN-izi-sartname.pdf');
    const rDegisti = await belgeler(yonetici, r.id);
    assert.deepEqual(
      rDegisti.belgeler?.map((b) => [b.ad, b.surumSirasi, b.teklifteki, b.durum]).sort(),
      [['ORN-izi-NDA.pdf', 1, 1, 'ayni'], ['ORN-izi-cizim.pdf', 2, 1, 'degisti'], ['ORN-izi-sartname.pdf', 1, null, 'yeni']],
    );
    const tDegisti = await tamam<TeklifBelgeleriCevabi>(oku(yonetici, `/siparisler/teklifler/${t.id}/belgeler`));
    assert.equal(tDegisti.sonradanEklenen, 1);
    assert.deepEqual(tDegisti.surumler?.[0]?.belgeler.filter((b) => b.degisti).map((b) => [b.ad, b.dosyaSurumu, b.guncelSurum]), [['ORN-izi-cizim.pdf', 1, 2]]);

    // Anlaşmalar'ı görmeyen okuyucuya gizli belge teklif izinde de, sayıda da gitmez.
    const okur = await girisYap('planlama_proje');
    assert.ok(okur.islemler.includes('siparisler.oku'));
    const p = await tamam<TeklifBelgeleriCevabi>(oku(okur.cerez, `/siparisler/teklifler/${t.id}/belgeler`));
    assert.ok(!JSON.stringify(p).includes('NDA'), JSON.stringify(p));

    // RFQ'suz teklifte belge izi yoktur.
    const rfqsuz = await tamam<TeklifAyrintisi>(gonder(yonetici, '/siparisler/teklifler/ekle', {
      firmaId: musteriId, baslik: 'Deneme RFQ\'suz', satirlar: [{ tanim: 'Deneme', miktar: '1' }],
    }));
    assert.deepEqual(await tamam<TeklifBelgeleriCevabi>(oku(yonetici, `/siparisler/teklifler/${rfqsuz.id}/belgeler`)), { rfqId: null, surumler: null, sonradanEklenen: null });
  });

  test('SIP-RFQ-13 (3902, 3904-1): toplantı özeti RFQ\'yu okuyana belgeleri kendi düzeyiyle verir; okuyamayana ve olmayan RFQ\'da null', async () => {
    const r = await goVer(await rfqAc('Deneme toplantı özeti'));
    const k = await klasorler(r.id);
    await yukle(yonetici, k.rfq, 'ORN-ozet-cizim.pdf');
    await yukle(yonetici, k.anlasma, 'ORN-ozet-NDA.pdf');
    const satis = await girisYap('satis');
    const cam = await girisYap('cam');
    const ozet = await o().vt.tx((db) => rfqToplantiOzeti(db, satis.kullanici, r.id));
    assert.ok(ozet !== null);
    assert.deepEqual([ozet.no, ozet.musteriRfqNo, ozet.konu, ozet.durum], [r.no, 'ORN-MRFQ-1', 'Deneme toplantı özeti', 'go']);
    assert.deepEqual(ozet.kalemler, [{ tanim: 'Deneme parça A', miktar: '10.000', birim: null }]);
    assert.deepEqual(ozet.belgeler?.map((b) => b.ad).sort(), ['ORN-ozet-NDA.pdf', 'ORN-ozet-cizim.pdf']);
    assert.deepEqual(ozet.onTeknik, { uygun: 6, risk: 0, engel: 0, oneri: 'go' });
    assert.equal(ozet.karar?.karar, 'go');
    // CAM (rfq-degerlendir) okur ama Anlaşmalar'ı görmez.
    const camOzet = await o().vt.tx((db) => rfqToplantiOzeti(db, cam.kullanici, r.id));
    assert.deepEqual(camOzet?.belgeler?.map((b) => b.ad), ['ORN-ozet-cizim.pdf']);
    const yetkisiz: Kullanici = { id: cam.kullanici.id, ad: 'Deneme yetkisiz', islemler: [] };
    assert.equal(await o().vt.tx((db) => rfqToplantiOzeti(db, yetkisiz, r.id)), null);
    assert.equal(await o().vt.tx((db) => rfqToplantiOzeti(db, satis.kullanici, 999_999)), null);
  });

  test('SIP-RFQ-19 (3902-4, 3904-1): toplantı konusu RFQ araması no, müşteri RFQ no, konu ve firma adında; en yeni önce; yetkisize boş', async () => {
    const firma2 = (await tamam<{ firma: { id: number } }>(gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Zeplin Firma', tur: 'musteri' }))).firma.id;
    const a = await rfqAc('Deneme ARAX konu %50_a');
    const b = await tamam(gonder(yonetici, '/siparisler/rfq/ekle', {
      musteriRfqNo: 'ORN-ARAX-77', firmaId: firma2, konu: 'Deneme ikinci', paraBirimi: 'EUR', kalemler: [{ malzemeNo: null, tanim: 'Deneme parça B', miktar: '1' }],
    }));
    const c = await rfqAc('Deneme iptal araxx');
    await tamam(gonder(yonetici, `/siparisler/rfq/${c.id}/iptal`, { neden: 'Deneme iptal', surum: c.surum }));
    const satis = await girisYap('satis');
    const ara = (metin: string, sinir = 20) => o().vt.tx((db) => rfqAra(db, satis.kullanici, { metin, sinir }));

    // Konu ve müşteri RFQ no; büyük/küçük harf duyarsız; iptal dahil; en yeni önce.
    assert.deepEqual((await ara('arax')).map((x) => x.id), [c.id, b.id, a.id]);
    assert.deepEqual(await ara('ORN-ARAX-77'), [{ id: b.id, no: b.no, musteriRfqNo: 'ORN-ARAX-77', konu: 'Deneme ikinci', firmaAd: 'Deneme Zeplin Firma', durum: 'taslak' }]);
    assert.deepEqual((await ara(a.no)).map((x) => x.id), [a.id]);
    // Firma adı musteri-tedarikci aramasından gelir.
    assert.deepEqual((await ara('zeplin')).map((x) => x.id), [b.id]);
    // % ve _ düz metindir.
    assert.deepEqual((await ara('%50_a')).map((x) => x.id), [a.id]);
    assert.deepEqual(await ara('%5%a'), []);
    // Boş metin en yeni RFQ'ları döner; sınır kırpılır.
    assert.deepEqual((await ara('  ', 2)).map((x) => x.id), [c.id, b.id]);
    assert.equal((await ara('', 0)).length, 1);
    assert.equal((await ara('arax', 99)).length, 3);
    // Yetkisize boş liste ve null; olmayan RFQ null.
    const yetkisiz: Kullanici = { id: satis.kullanici.id, ad: 'Deneme yetkisiz', islemler: [] };
    assert.deepEqual(await o().vt.tx((db) => rfqAra(db, yetkisiz, { metin: 'arax', sinir: 20 })), []);
    assert.equal(await o().vt.tx((db) => rfqKonuOzeti(db, yetkisiz, a.id)), null);
    assert.equal(await o().vt.tx((db) => rfqKonuOzeti(db, satis.kullanici, 999_999)), null);
    const cam = await girisYap('cam');
    assert.deepEqual(await o().vt.tx((db) => rfqKonuOzeti(db, cam.kullanici, c.id)), {
      id: c.id, no: c.no, musteriRfqNo: 'ORN-MRFQ-1', konu: 'Deneme iptal araxx', firmaAd: 'Deneme Firma RFQ Belge', durum: 'iptal',
    });
  });

  test('SIP-RFQ-20 (3902-5, 3958): ön rota kaynağı kalemleri sırayla ve ön teknik başlıkları verir; künye kalem kimliğinden RFQ numarasını bulur', async () => {
    const taslak = await rfqAc('Deneme ön rota taslak');
    const satis = await girisYap('satis');
    const t = await o().vt.tx((db) => rfqOnRotaKaynagi(db, satis.kullanici, taslak.id));
    assert.ok(t !== null);
    assert.deepEqual([t.no, t.konu, t.durum, t.onTeknik], [taslak.no, 'Deneme ön rota taslak', 'taslak', null]);
    assert.deepEqual(t.kalemler.map((k) => [k.sira, k.malzemeNo, k.tanim, k.miktar, k.birim]), [[1, null, 'Deneme parça A', '10.000', null]]);

    const r = await goVer(await rfqAc('Deneme ön rota GO'));
    const g = await o().vt.tx((db) => rfqOnRotaKaynagi(db, satis.kullanici, r.id));
    assert.equal(g?.durum, 'go');
    assert.deepEqual(g?.onTeknik?.geometri, { durum: 'uygun', not: null });
    assert.deepEqual(Object.keys(g?.onTeknik ?? {}).sort(), ['fason', 'geometri', 'kalite', 'malzeme', 'takim', 'tezgah']);

    const yetkisiz: Kullanici = { id: satis.kullanici.id, ad: 'Deneme yetkisiz', islemler: [] };
    assert.equal(await o().vt.tx((db) => rfqOnRotaKaynagi(db, yetkisiz, r.id)), null);
    assert.equal(await o().vt.tx((db) => rfqOnRotaKaynagi(db, satis.kullanici, 999_999)), null);

    const kalemId = g?.kalemler[0]?.id ?? 0;
    const kunye = await o().vt.tx((db) => rfqKalemKunyeleri(db, [kalemId, kalemId, 999_999]));
    assert.deepEqual([...kunye.entries()], [[kalemId, { rfqId: r.id, rfqNo: r.no, sira: 1, tanim: 'Deneme parça A', malzemeNo: null }]]);
    assert.equal((await o().vt.tx((db) => rfqKalemKunyeleri(db, []))).size, 0);
  });

  test('4001-7: RFQ\'nun toplantıları RFQ okuma kapısının arkasında, toplantı modülünden en yenisi önce; yok RFQ 404', async () => {
    const r = await rfqAc('Deneme toplantılı RFQ');
    const toplantilar = (cerez: string) => oku(cerez, `/siparisler/rfq/${r.id}/toplantilar`);
    assert.deepEqual(await tamam<RfqToplantilariCevabi>(toplantilar(yonetici)), { toplantilar: [] });
    const an = (gun: string) => `${gun}T10:00:00+03:00`;
    const ac = (baslik: string, gun: string) => tamam<{ id: number }>(gonder(yonetici, '/toplantilar', {
      baslik, tur: 'musteri', baslangic: an(gun), bitis: `${gun}T10:45:00+03:00`, yer: null, sablon: 'uretilebilirlik-gg',
      konu: { tur: 'rfq', id: r.id }, katilimcilar: [], gundem: ['Riskler'], epostaGonder: false,
    }));
    const eski = await ac('Deneme GG eski', '2099-03-01');
    const yeni = await ac('Deneme GG yeni', '2099-03-05');
    const liste = await tamam<RfqToplantilariCevabi>(toplantilar(yonetici));
    assert.deepEqual(liste.toplantilar.map((t) => [t.id, t.baslik, t.durum]), [[yeni.id, 'Deneme GG yeni', 'planlandi'], [eski.id, 'Deneme GG eski', 'planlandi']]);
    // Değerlendirici (CAM) RFQ'yu okur; toplantıları toplantı modülünün kuralıyla görür (davetli olmadığı için boş).
    const cam = await girisYap('cam');
    assert.equal((await toplantilar(cam.cerez)).statusCode, 200);
    // RFQ okuyamayan (operatör) listeye ulaşamaz.
    const operator = await girisYap('operator');
    assert.equal((await toplantilar(operator.cerez)).statusCode, 403);
    assert.equal((await oku(yonetici, '/siparisler/rfq/999999/toplantilar')).statusCode, 404);
  });
});
