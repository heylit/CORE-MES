import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

const TAM_BASLIKLAR = {
  geometri: { durum: 'uygun' }, tezgah: { durum: 'uygun' }, malzeme: { durum: 'uygun' },
  fason: { durum: 'uygun' }, kalite: { durum: 'uygun' }, takim: { durum: 'uygun' },
};

describe('siparisler satış RFQ GO\'dan teklif hazırlama (3829 dilim 4a; gerçek PostgreSQL, gerçek giriş)', () => {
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

  async function girisYap(rolKodu: string | null): Promise<{ cerez: string; id: number; islemler: string[] }> {
    const kullaniciAdi = `rfqt-${(sayac += 1)}`;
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
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id, islemler: c.json().kullanici.islemler as string[] };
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
  const hazirla = (r: { id: number; surum: number }, cerez = yonetici): Promise<LightMyRequestResponse> =>
    gonder(cerez, `/siparisler/rfq/${r.id}/teklif-hazirla`, { surum: r.surum });

  // GO verilmiş RFQ: iki kalem, açıklama ve açık sorular dolu.
  async function goVerilmis(acikSorular: string | null = 'Deneme: yüzey işareti hangi yüze?'): Promise<RfqAyrintisi> {
    const r = await tamam(gonder(yonetici, '/siparisler/rfq/ekle', {
      musteriRfqNo: 'ORN-MRFQ-1', firmaId: musteriId, konu: 'Deneme teklif aktarımı', istenenTarih: '2026-12-20', paraBirimi: 'EUR', ilgiliKisi: 'Deneme Kişi',
      aciklama: 'Deneme: müşteri yıllık 400 adet bekliyor.',
      kalemler: [{ malzemeNo: null, tanim: 'Deneme parça A', miktar: '10' }, { malzemeNo: null, tanim: 'Deneme parça B', miktar: '2.5' }],
    }));
    const g = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirmeye-gonder`, { surum: r.surum }));
    const d = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirme-yaz`, {
      basliklar: TAM_BASLIKLAR, kalemler: g.kalemler.map((k) => ({ id: k.id, yapilabilirlik: 'yapilabilir' })),
      cevrimDk: '12', hazirlikDk: '30', oneri: 'go', acikSorular, surum: g.surum,
    }));
    const b = await tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/degerlendirmeyi-bitir`, { surum: d.surum }));
    return tamam(gonder(yonetici, `/siparisler/rfq/${r.id}/karar`, { karar: 'go', surum: b.surum }));
  }

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_rfq_teklif');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    const c = await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Firma RFQ Teklif', tur: 'musteri' });
    assert.equal(c.statusCode, 200, c.body);
    musteriId = c.json<{ firma: { id: number } }>().firma.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('SIP-RFQ-9: GO\'dan teklif açılır; firma, konu, istenen tarih, para birimi, kalemler ve açık sorular aktarılır, fiyat aktarılmaz', async () => {
    const r = await goVerilmis();
    assert.equal(r.durum, 'go');
    const s = await tamam(hazirla(r));
    assert.equal(s.durum, 'teklife-dondu');
    assert.ok(s.teklifId !== null && s.teklifNo !== null);
    assert.equal(s.surum, r.surum + 1);

    const t = await tamam<TeklifAyrintisi>(oku(yonetici, `/siparisler/teklifler/${s.teklifId}`));
    assert.equal(t.durum, 'yeni');
    assert.equal(t.firmaId, musteriId);
    assert.equal(t.baslik, 'Deneme teklif aktarımı');
    assert.equal(t.istenenTarih, '2026-12-20');
    assert.equal(t.paraBirimi, 'EUR');
    assert.equal(t.aciklama, 'Deneme: müşteri yıllık 400 adet bekliyor.\n\nMüşteriye açık sorular:\nDeneme: yüzey işareti hangi yüze?');
    assert.equal(t.rfqId, r.id);
    assert.equal(t.rfqNo, r.no);
    assert.deepEqual(t.satirlar.map((k) => [k.sira, k.tanim, Number(k.miktar), k.malzemeNo]), [[1, 'Deneme parça A', 10, null], [2, 'Deneme parça B', 2.5, null]]);
    // Fiyat teklifte verilir: sürüm açılmaz.
    assert.equal(t.surumler.length, 0);
    assert.equal(t.sonSurumNo, null);

    // Teklif listesinde de RFQ numarası görünür.
    const liste = await tamam<{ satirlar: { id: number; rfqNo: string | null }[] }>(oku(yonetici, `/siparisler/teklifler?ara=${encodeURIComponent(t.no)}`));
    assert.equal(liste.satirlar.find((x) => x.id === t.id)?.rfqNo, r.no);

    // 4575: teklif formunda müşteri referansı RFQ'daki müşteri RFQ numarasıdır.
    await tamam(gonder(yonetici, `/siparisler/teklifler/${t.id}/surum-ver`, { surum: t.surum, fiyatlar: t.satirlar.map((k) => ({ satirId: k.id, birimFiyat: '10' })) }));
    const form = await tamam<{ musteriReferansi: string | null; hazirlayan: string | null }>(oku(yonetici, `/siparisler/teklifler/${t.id}/form?surumNo=1&kdvOrani=20`));
    assert.equal(form.musteriReferansi, 'ORN-MRFQ-1');
    assert.ok(form.hazirlayan);
  });

  test('SIP-RFQ-9: teklife dönmüş RFQ\'dan ikinci teklif açılmaz (422), eski sürüm 409; GO olmayan RFQ\'dan teklif açılmaz', async () => {
    const r = await goVerilmis(null);
    const eski = await hazirla({ id: r.id, surum: r.surum - 1 });
    assert.equal(eski.statusCode, 409, eski.body);
    const s = await tamam(hazirla(r));
    const ikinci = await hazirla(s);
    assert.equal(ikinci.statusCode, 422, ikinci.body);
    assert.match(ikinci.body, /yalnız GO verilmiş/);
    const sayi = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM siparisler_teklif WHERE rfq_id = $1', [r.id]);
    assert.equal(sayi?.n, 1);
    // Açık soru yoksa açıklama yalnız RFQ açıklamasıdır.
    const t = await tamam<TeklifAyrintisi>(oku(yonetici, `/siparisler/teklifler/${s.teklifId}`));
    assert.equal(t.aciklama, 'Deneme: müşteri yıllık 400 adet bekliyor.');

    const taslak = await tamam(gonder(yonetici, '/siparisler/rfq/ekle', { musteriRfqNo: 'ORN-MRFQ-1', firmaId: musteriId, konu: 'Deneme taslak', kalemler: [{ tanim: 'Deneme', miktar: '1' }] }));
    const ret = await hazirla(taslak);
    assert.equal(ret.statusCode, 422, ret.body);
    assert.equal((await tamam(oku(yonetici, `/siparisler/rfq/${taslak.id}`))).durum, 'taslak');
  });

  test('SIP-RFQ-9 yetki: teklif hazırlama siparisler.yaz ister (satış ve müdür geçer, CAM ve kalite 403)', async () => {
    for (const [rol, beklenen] of [['satis', 200], ['mudur', 200], ['cam', 403], ['kalite', 403]] as const) {
      const k = await girisYap(rol);
      assert.equal(k.islemler.includes('siparisler.yaz'), beklenen === 200, rol);
      const r = await goVerilmis();
      const c = await hazirla(r, k.cerez);
      assert.equal(c.statusCode, beklenen, `${rol}: ${c.body}`);
      const sonra = await tamam(oku(yonetici, `/siparisler/rfq/${r.id}`));
      assert.equal(sonra.durum, beklenen === 200 ? 'teklife-dondu' : 'go', rol);
    }
  });

  test('SIP-RFQ-9 fiyat: fiyat görmeyen teklif açan da teklifi açar; cevapta fiyat yoktur', async () => {
    const k = await girisYap('planlama_proje');
    assert.ok(k.islemler.includes('siparisler.yaz') && !k.islemler.includes('siparisler.fiyat-oku'));
    const s = await tamam(hazirla(await goVerilmis(), k.cerez));
    const t = await tamam<TeklifAyrintisi>(oku(k.cerez, `/siparisler/teklifler/${s.teklifId}`));
    assert.equal(t.surumler.length, 0);
    assert.ok(!JSON.stringify(t).includes('birimFiyat'));
  });

  test('SIP-RFQ-10: sürümsüz teklif silinince RFQ GO\'ya döner ve yeniden teklif hazırlanır; RFQ\'suz teklif silmesi RFQ\'ya dokunmaz', async () => {
    const r = await goVerilmis();
    const s = await tamam(hazirla(r));
    const t = await tamam<TeklifAyrintisi>(oku(yonetici, `/siparisler/teklifler/${s.teklifId}`));
    const sil = await gonder(yonetici, `/siparisler/teklifler/${t.id}/sil`, { surum: t.surum });
    assert.equal(sil.statusCode, 200, sil.body);
    const geri = await tamam(oku(yonetici, `/siparisler/rfq/${r.id}`));
    assert.equal(geri.durum, 'go');
    assert.equal(geri.teklifId, null);
    assert.equal(geri.surum, s.surum + 1);
    const kayit = await o().sahip.tek<{ ek: { rfq: number | null }[] }>(
      "SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol = '/siparisler/teklifler/:id/sil' AND parametre->>'id' = $1", [String(t.id)]);
    assert.equal(kayit?.ek[0]?.rfq, r.id);
    const yeniden = await tamam(hazirla(geri));
    assert.equal(yeniden.durum, 'teklife-dondu');
    assert.notEqual(yeniden.teklifId, t.id);

    // Sürümü verilmiş (fiyatlı) teklif silinmez; RFQ teklife dönmüş kalır.
    const t2 = await tamam<TeklifAyrintisi>(oku(yonetici, `/siparisler/teklifler/${yeniden.teklifId}`));
    const v = await tamam<TeklifAyrintisi>(gonder(yonetici, `/siparisler/teklifler/${t2.id}/surum-ver`, {
      surum: t2.surum, fiyatlar: t2.satirlar.map((k) => ({ satirId: k.id, birimFiyat: '5' })),
    }));
    assert.equal((await gonder(yonetici, `/siparisler/teklifler/${v.id}/sil`, { surum: v.surum })).statusCode, 422);
    assert.equal((await tamam(oku(yonetici, `/siparisler/rfq/${r.id}`))).durum, 'teklife-dondu');

    const rfqsuz = await tamam<TeklifAyrintisi>(gonder(yonetici, '/siparisler/teklifler/ekle', {
      firmaId: musteriId, baslik: 'Deneme RFQ\'suz', satirlar: [{ tanim: 'Deneme', miktar: '1' }],
    }));
    assert.equal(rfqsuz.rfqId, null);
    // 4632 a: başka kayda bağlı teklif silinmez; ret bağlı yeri ve sayısını söyler, teklif ve satırları yerinde kalır.
    await o().sahip.sorgu("INSERT INTO portal_siparis_bagi (belge_yol, teklif_id) VALUES ('requests/deneme-4632', $1)", [rfqsuz.id]);
    const bagli = await gonder(yonetici, `/siparisler/teklifler/${rfqsuz.id}/sil`, { surum: rfqsuz.surum });
    assert.deepEqual([bagli.statusCode, bagli.json().mesaj], [409, 'Teklif başka kayıtlarda kullanıldığı için silinemez. Kullanıldığı yerler: Portal sipariş bağları 1.']);
    assert.equal((await tamam<TeklifAyrintisi>(oku(yonetici, `/siparisler/teklifler/${rfqsuz.id}`))).satirlar.length, 1);
    await o().sahip.sorgu('DELETE FROM portal_siparis_bagi WHERE teklif_id = $1', [rfqsuz.id]);
    assert.equal((await gonder(yonetici, `/siparisler/teklifler/${rfqsuz.id}/sil`, { surum: rfqsuz.surum })).statusCode, 200);
    assert.equal((await tamam(oku(yonetici, `/siparisler/rfq/${r.id}`))).durum, 'teklife-dondu');
  });
});
