import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SiparisFormuMetniCevabi, TeklifAyrintisi, TeklifFormuCevabi, TeklifFormuVerisiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 3245 d: teklif formu şablon kütüphanesi. Basan (fiyat gören) okur, yalnız ayar yetkisi yazar.
describe('siparisler teklif formu (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let satis = '';
  let operator = '';
  // siparisler.oku var, siparisler.fiyat-oku yok (rol matrisi 139): teklifi okur, fiyatlı formu okuyamaz.
  let depo = '';
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function girisYap(rolKodu: string | null): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `tform-${(sayac += 1)}`;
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
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  const form = async (cerez = yonetici): Promise<TeklifFormuCevabi> => {
    const c = await oku(cerez, '/siparisler/teklif-formu');
    assert.equal(c.statusCode, 200, c.body);
    return c.json<TeklifFormuCevabi>();
  };

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_teklif_formu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    satis = (await girisYap('satis')).cerez;
    operator = (await girisYap('operator')).cerez;
    depo = (await girisYap('depo')).cerez;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('kurulumda üç hazır şablon gelir; Türkçe standart varsayılandır, firma bilgisi boştur', async () => {
    const f = await form();
    assert.deepEqual(f.sablonlar.map((s) => [s.ad, s.dil, s.varsayilan]), [
      ['Standart teklif', 'tr', true], ['Kısa form', 'tr', false], ['Quotation (English)', 'en', false],
    ]);
    assert.equal(f.kurum.unvan, '');
    assert.equal(f.sablonlar.find((s) => s.dil === 'en')?.icerik.baslik, 'QUOTATION');
  });

  test('yetki: satış (fiyat gören) okur ama yazamaz; işlemsiz rol okuyamaz; girişsiz 401', async () => {
    const f = await form(satis);
    const s = f.sablonlar[0];
    assert.ok(s);
    assert.equal((await oku(operator, '/siparisler/teklif-formu')).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: '/api/siparisler/teklif-formu' })).statusCode, 401);
    const govde = { surum: s.surum, ad: s.ad, dil: s.dil, icerik: { ...s.icerik, baslik: 'İZİNSİZ' } };
    assert.equal((await gonder(satis, `/siparisler/teklif-formu/sablonlar/${s.id}/kaydet`, govde)).statusCode, 403);
    assert.equal((await gonder(satis, '/siparisler/teklif-formu/kurum/kaydet', { surum: f.kurumSurum, kurum: { ...f.kurum, unvan: 'İzinsiz' } })).statusCode, 403);
    assert.equal((await gonder(satis, `/siparisler/teklif-formu/sablonlar/${s.id}/kopyala`, { ad: 'İzinsiz kopya' })).statusCode, 403);
    assert.equal((await gonder(satis, `/siparisler/teklif-formu/sablonlar/${s.id}/varsayilan-yap`, { surum: s.surum })).statusCode, 403);
    const sonra = await form();
    assert.equal(sonra.sablonlar.length, f.sablonlar.length);
    assert.notEqual(sonra.sablonlar[0]?.icerik.baslik, 'İZİNSİZ');
    assert.equal(sonra.kurum.unvan, '');
  });

  test('şablon kaydedilir ve sürüm ilerler; eski sürümle kayıt 409, boş başlık 400', async () => {
    const s = (await form()).sablonlar.find((x) => x.ad === 'Kısa form');
    assert.ok(s);
    const icerik = {
      ...s.icerik, baslik: 'FİYAT TEKLİFİ', sartlar: [...s.icerik.sartlar, 'ORN deneme şartı'],
      belge: { no: 'ORN-F-01', yayin: '01.01.2026', revTarihi: '', revNo: '0' },
    };
    const c = await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${s.id}/kaydet`, { surum: s.surum, ad: s.ad, dil: s.dil, icerik });
    assert.equal(c.statusCode, 200, c.body);
    const yeni = c.json<TeklifFormuCevabi>().sablonlar.find((x) => x.id === s.id);
    assert.equal(yeni?.icerik.baslik, 'FİYAT TEKLİFİ');
    assert.deepEqual(yeni?.icerik.belge, icerik.belge);
    assert.equal(yeni?.surum, s.surum + 1);
    assert.equal((await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${s.id}/kaydet`, { surum: s.surum, ad: s.ad, dil: s.dil, icerik })).statusCode, 409);
    assert.equal((await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${s.id}/kaydet`, { surum: s.surum + 1, ad: s.ad, dil: s.dil, icerik: { ...icerik, baslik: ' ' } })).statusCode, 400);
    assert.equal((await gonder(yonetici, '/siparisler/teklif-formu/sablonlar/999999/kaydet', { surum: 1, ad: 'Yok', dil: 'tr', icerik })).statusCode, 404);
  });

  test('3794 şablon alan etiketi ve görünümü saklar; şablonda alan değeri ve bilinmeyen alan 400', async () => {
    const s = (await form()).sablonlar.find((x) => x.ad === 'Kısa form');
    assert.ok(s);
    const alanlar = { teklifKonu: { etiket: 'Proje' }, sutunYerlilik: { durum: 'gizli' }, imzaMusteri: { durum: 'kaldirildi' } };
    const c = await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${s.id}/kaydet`, { surum: s.surum, ad: s.ad, dil: s.dil, icerik: { ...s.icerik, alanlar } });
    assert.equal(c.statusCode, 200, c.body);
    const yeni = c.json<TeklifFormuCevabi>().sablonlar.find((x) => x.id === s.id);
    assert.deepEqual(yeni?.icerik.alanlar, alanlar);
    const govde = (icerik: object) => ({ surum: yeni?.surum, ad: s.ad, dil: s.dil, icerik: { ...s.icerik, ...icerik } });
    assert.equal((await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${s.id}/kaydet`, govde({ alanlar: { teklifKonu: { deger: 'ORN konu' } } }))).statusCode, 400);
    assert.equal((await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${s.id}/kaydet`, govde({ alanlar: { yokAlan: { durum: 'gizli' } } }))).statusCode, 400);
    assert.equal((await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${s.id}/kaydet`, govde({ alanlar: { teklifNo: { durum: 'silindi' } } }))).statusCode, 400);
  });

  test('kopya kaynağın içeriğini alır, varsayılan olmaz; aynı ad 409', async () => {
    const s = (await form()).sablonlar.find((x) => x.varsayilan);
    assert.ok(s);
    const c = await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${s.id}/kopyala`, { ad: 'Standart teklif (kopya)' });
    assert.equal(c.statusCode, 200, c.body);
    const kopya = c.json<TeklifFormuCevabi>().sablonlar.find((x) => x.ad === 'Standart teklif (kopya)');
    assert.equal(kopya?.varsayilan, false);
    assert.deepEqual(kopya?.icerik, s.icerik);
    assert.equal((await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${s.id}/kopyala`, { ad: 'Standart teklif (kopya)' })).statusCode, 409);
  });

  test('varsayılan tektir: yeni varsayılan eskisini kaldırır; eski sürümle 409', async () => {
    const f = await form();
    const en = f.sablonlar.find((x) => x.dil === 'en');
    assert.ok(en);
    const c = await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${en.id}/varsayilan-yap`, { surum: en.surum });
    assert.equal(c.statusCode, 200, c.body);
    const sonra = c.json<TeklifFormuCevabi>();
    assert.deepEqual(sonra.sablonlar.filter((x) => x.varsayilan).map((x) => x.id), [en.id]);
    assert.equal((await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${en.id}/varsayilan-yap`, { surum: en.surum })).statusCode, 409);
    const tr = sonra.sablonlar.find((x) => x.ad === 'Standart teklif');
    assert.ok(tr);
    assert.equal((await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${tr.id}/varsayilan-yap`, { surum: tr.surum })).statusCode, 200);
  });

  test('firma bilgisi kaydedilir; eski sürüm 409; değişiklik deftere kişiyle düşer', async () => {
    const f = await form();
    const kurum = { unvan: 'ORN Deneme A.Ş.', adres: 'ORN Sokak 0', telefon: '0', eposta: 'orn@orn.example', vergi: 'ORN VD 0' };
    const c = await gonder(yonetici, '/siparisler/teklif-formu/kurum/kaydet', { surum: f.kurumSurum, kurum });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(c.json<TeklifFormuCevabi>().kurum, kurum);
    assert.equal((await gonder(yonetici, '/siparisler/teklif-formu/kurum/kaydet', { surum: f.kurumSurum, kurum })).statusCode, 409);
    const defter = await o().sahip.tek<{ kisi_id: number | null }>(
      "SELECT kisi_id FROM denetim_degisiklik WHERE tablo = 'siparisler_teklif_formu_kurum' AND islem <> 'ekle' ORDER BY id DESC LIMIT 1");
    assert.equal(defter?.kisi_id, yoneticiId);
  });

  test('form verisi: müşteri firma kartından, toplamlar sürümden ve verilen KDV oranından; yalnız fiyat gören okur', async () => {
    const firma = await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Müşteri Deneme', tur: 'musteri', vergiDairesi: 'ORN Vergi Dairesi', vergiNo: '0000000000' });
    assert.equal(firma.statusCode, 200, firma.body);
    const firmaId = firma.json<{ firma: { id: number } }>().firma.id;
    const t = await gonder(yonetici, '/siparisler/teklifler/ekle', { firmaId, baslik: 'Form denemesi', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: null, tanim: 'ORN parça', miktar: '5' }] });
    assert.equal(t.statusCode, 200, t.body);
    const teklif = t.json<TeklifAyrintisi>();
    const v = await gonder(yonetici, `/siparisler/teklifler/${teklif.id}/surum-ver`, { surum: teklif.surum, fiyatlar: [{ satirId: teklif.satirlar[0]?.id, birimFiyat: '100' }], iskontoOrani: '4' });
    assert.equal(v.statusCode, 200, v.body);
    const yol = `/siparisler/teklifler/${teklif.id}/form`;
    const c = await oku(satis, `${yol}?surumNo=1&kdvOrani=20`);
    assert.equal(c.statusCode, 200, c.body);
    const f = c.json<TeklifFormuVerisiCevabi>();
    assert.deepEqual(f.musteri, { ad: 'ORN Müşteri Deneme', adres: null, vergiDairesi: 'ORN Vergi Dairesi', vergiNo: '0000000000' });
    assert.deepEqual([f.araToplam, f.iskontoTutari, f.kdvHaric, f.kdvTutari, f.genelToplam], ['500.00', '20.00', '480.00', '96.00', '576.00']);
    assert.equal(f.kdvHaric, v.json<TeklifAyrintisi>().surumler[0]?.toplam);
    assert.equal(f.surum, v.json<TeklifAyrintisi>().surum);
    // 4575: hazırlayan teklifi açan kişi; RFQ'suz teklifte müşteri referansı yok.
    const acan = await o().sahip.tek<{ ad: string }>('SELECT k.ad FROM kisi k JOIN siparisler_teklif t ON t.olusturan_id = k.id WHERE t.id = $1', [teklif.id]);
    assert.deepEqual([f.hazirlayan, f.musteriReferansi], [acan?.ad ?? null, null]);
    assert.equal((await oku(satis, `${yol}?surumNo=1&kdvOrani=10`)).json<TeklifFormuVerisiCevabi>().genelToplam, '528.00');
    assert.equal((await oku(operator, `${yol}?surumNo=1&kdvOrani=20`)).statusCode, 403);
    assert.equal((await oku(depo, `/siparisler/teklifler/${teklif.id}`)).statusCode, 200);
    assert.equal((await oku(depo, `${yol}?surumNo=1&kdvOrani=20`)).statusCode, 403);
    assert.equal((await oku(yonetici, `${yol}?surumNo=7&kdvOrani=20`)).statusCode, 404);
    assert.equal((await oku(yonetici, `${yol}?surumNo=1&kdvOrani=abc`)).statusCode, 400);
    assert.equal((await oku(yonetici, '/siparisler/teklifler/999999/form?surumNo=1&kdvOrani=20')).statusCode, 404);
  });

  test('3328 teklife özel form metni: teklifi yazan kaydeder, form verisiyle gelir, sürüm ilerler; null şablona döner; eski sürüm 409, boş başlık 400, yalnız gören 403, kabulden sonra 422', async () => {
    const firma = await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Müşteri Metin', tur: 'musteri' });
    const firmaId = firma.json<{ firma: { id: number } }>().firma.id;
    const t = (await gonder(yonetici, '/siparisler/teklifler/ekle', { firmaId, baslik: 'Metin denemesi', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: null, tanim: 'ORN parça', miktar: '2' }] })).json<TeklifAyrintisi>();
    const v = (await gonder(yonetici, `/siparisler/teklifler/${t.id}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]?.id, birimFiyat: '10' }], iskontoOrani: '0' })).json<TeklifAyrintisi>();
    const yol = `/siparisler/teklifler/${t.id}/form?surumNo=1&kdvOrani=20`;
    assert.equal((await oku(yonetici, yol)).json<TeklifFormuVerisiCevabi>().metin, null);
    const sablon = (await form()).sablonlar.find((s) => s.varsayilan)!;
    const metin = { dil: sablon.dil, icerik: { ...sablon.icerik, baslik: 'ORN ÖZEL TEKLİF', sartlar: ['ORN şart'] } };
    const kayit = await gonder(yonetici, `/siparisler/teklifler/${t.id}/form-metni-kaydet`, { surum: v.surum, metin });
    assert.equal(kayit.statusCode, 200, kayit.body);
    const k = kayit.json<TeklifAyrintisi>();
    assert.equal(k.surum, v.surum + 1);
    assert.deepEqual((await oku(satis, yol)).json<TeklifFormuVerisiCevabi>().metin, metin);
    // Şablon sonradan değişse de kayıtlı metin değişmez; fiyat ve sürümler değişmez.
    assert.deepEqual(k.surumler, v.surumler);
    assert.equal((await gonder(yonetici, `/siparisler/teklifler/${t.id}/form-metni-kaydet`, { surum: v.surum, metin })).statusCode, 409);
    assert.equal((await gonder(yonetici, `/siparisler/teklifler/${t.id}/form-metni-kaydet`, { surum: k.surum, metin: { ...metin, icerik: { ...metin.icerik, baslik: ' ' } } })).statusCode, 400);
    assert.equal((await gonder(operator, `/siparisler/teklifler/${t.id}/form-metni-kaydet`, { surum: k.surum, metin })).statusCode, 403);
    // Teklifi görüp yazamayan (depo) metni değiştiremez.
    assert.equal((await oku(depo, `/siparisler/teklifler/${t.id}`)).statusCode, 200);
    assert.equal((await gonder(depo, `/siparisler/teklifler/${t.id}/form-metni-kaydet`, { surum: k.surum, metin: { ...metin, icerik: { ...metin.icerik, baslik: 'İZİNSİZ' } } })).statusCode, 403);
    assert.deepEqual((await oku(yonetici, yol)).json<TeklifFormuVerisiCevabi>().metin, metin);
    const geri = await gonder(yonetici, `/siparisler/teklifler/${t.id}/form-metni-kaydet`, { surum: k.surum, metin: null });
    assert.equal(geri.statusCode, 200, geri.body);
    assert.equal((await oku(yonetici, yol)).json<TeklifFormuVerisiCevabi>().metin, null);
    assert.equal((await gonder(yonetici, '/siparisler/teklifler/999999/form-metni-kaydet', { surum: 1, metin: null })).statusCode, 404);
    // 3794: teklife özel alan ayarı saklanır; metin alanının değeri yazılır, sürümden gelen değer (fiyat, toplam, no) yazılamaz.
    const alanli = { dil: metin.dil, icerik: { ...metin.icerik, alanlar: { musteriUnvan: { deger: 'ORN Şube' }, toplamGenel: { durum: 'gizli' }, musteriAdres: { etiket: 'Teslim adresi' } } } };
    const a = await gonder(yonetici, `/siparisler/teklifler/${t.id}/form-metni-kaydet`, { surum: geri.json<TeklifAyrintisi>().surum, metin: alanli });
    assert.equal(a.statusCode, 200, a.body);
    assert.deepEqual((await oku(yonetici, yol)).json<TeklifFormuVerisiCevabi>().metin, alanli);
    assert.deepEqual(a.json<TeklifAyrintisi>().surumler, v.surumler);
    for (const alanlar of [{ toplamGenel: { deger: '1' } }, { sutunBirimFiyat: { deger: '1' } }, { teklifNo: { deger: 'X' } }, { musteriUnvan: { deger: ' ' } }]) {
      const r = await gonder(yonetici, `/siparisler/teklifler/${t.id}/form-metni-kaydet`, { surum: a.json<TeklifAyrintisi>().surum, metin: { ...metin, icerik: { ...metin.icerik, alanlar } } });
      assert.equal(r.statusCode, 400, JSON.stringify(alanlar));
    }
    const bos = await gonder(yonetici, `/siparisler/teklifler/${t.id}/form-metni-kaydet`, { surum: a.json<TeklifAyrintisi>().surum, metin: null });
    assert.equal(bos.statusCode, 200, bos.body);
    // Kabul edilen teklifin basılı metni değişmez.
    const g = bos.json<TeklifAyrintisi>();
    const kabul = await gonder(yonetici, `/siparisler/teklifler/${t.id}/kabul`, { surum: g.surum, surumNo: 1 });
    assert.equal(kabul.statusCode, 200, kabul.body);
    const kapali = await gonder(yonetici, `/siparisler/teklifler/${t.id}/form-metni-kaydet`, { surum: kabul.json<TeklifAyrintisi>().surum, metin });
    assert.equal(kapali.statusCode, 422, kapali.body);
    assert.equal((await oku(yonetici, yol)).json<TeklifFormuVerisiCevabi>().metin, null);
    // Kısıt: metin nesne olmalı.
    await assert.rejects(o().vt.tx((db) => db.sorgu("UPDATE siparisler_teklif SET form_metni = '[]'::jsonb WHERE id = $1", [t.id])),
      (h: { constraint?: string }) => h.constraint === 'siparisler_teklif_form_metni');
  });

  test('4516 M2 sipariş formu şablonları ayrı listededir: hazır sipariş şablonu varsayılandır; varsayılan tür başına tektir, kopya türünde kalır', async () => {
    const sip = await oku(satis, '/siparisler/siparis-formu');
    assert.equal(sip.statusCode, 200, sip.body);
    const s = sip.json<TeklifFormuCevabi>();
    assert.deepEqual(s.sablonlar.map((x) => [x.ad, x.tur, x.varsayilan]), [['Standart sipariş onayı', 'siparis', true]]);
    assert.equal(s.sablonlar[0]?.icerik.baslik, 'SİPARİŞ ONAYI');
    assert.ok((await form()).sablonlar.every((x) => x.tur === 'teklif'));
    assert.equal((await oku(operator, '/siparisler/siparis-formu')).statusCode, 403);
    // Kopya sipariş listesine düşer; varsayılan yapılınca yalnız sipariş varsayılanı değişir, teklif varsayılanı kalır.
    const kopya = await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${s.sablonlar[0]!.id}/kopyala`, { ad: 'ORN sipariş kopyası' });
    assert.equal(kopya.statusCode, 200, kopya.body);
    const k = kopya.json<TeklifFormuCevabi>().sablonlar.find((x) => x.ad === 'ORN sipariş kopyası');
    assert.ok(k);
    assert.equal(k.tur, 'siparis');
    const teklifVarsayilani = (await form()).sablonlar.filter((x) => x.varsayilan).map((x) => x.id);
    const v = await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${k.id}/varsayilan-yap`, { surum: k.surum });
    assert.equal(v.statusCode, 200, v.body);
    assert.deepEqual(v.json<TeklifFormuCevabi>().sablonlar.filter((x) => x.varsayilan).map((x) => x.id), [k.id]);
    assert.deepEqual((await form()).sablonlar.filter((x) => x.varsayilan).map((x) => x.id), teklifVarsayilani);
    const kayit = await gonder(yonetici, `/siparisler/teklif-formu/sablonlar/${k.id}/kaydet`, { surum: k.surum + 1, ad: k.ad, dil: k.dil, icerik: { ...k.icerik, giris: 'ORN giriş' } });
    assert.equal(kayit.statusCode, 200, kayit.body);
    assert.ok(kayit.json<TeklifFormuCevabi>().sablonlar.every((x) => x.tur === 'siparis'));
    // Kısıt: tür listede olmalı; aynı türde ikinci varsayılan dizinle reddedilir.
    await assert.rejects(o().vt.tx((db) => db.sorgu("UPDATE siparisler_teklif_formu_sablonu SET tur = 'rfq' WHERE id = $1", [k.id])),
      (h: { constraint?: string }) => h.constraint === 'siparisler_teklif_formu_sablonu_tur');
    await assert.rejects(o().vt.tx((db) => db.sorgu("UPDATE siparisler_teklif_formu_sablonu SET varsayilan = true WHERE tur = 'siparis'")),
      (h: { constraint?: string }) => h.constraint === 'siparisler_teklif_formu_sablonu_tek_varsayilan');
  });

  test('4516 M2 siparişe özel form metni: gören okur, yazan kaydeder, sipariş sürümü ilerler; null şablona döner; eski sürüm 409, boş başlık 400, yalnız gören 403, iptalde 422, yok 404', async () => {
    const firma = await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Müşteri Sipariş Formu', tur: 'musteri' });
    const firmaId = firma.json<{ firma: { id: number } }>().firma.id;
    const siparis = async (no: string, durum: string) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, para_birimi, kdv_orani, olusturan_id, iptal_nedeni)
       VALUES ($1, $2, $3, '2026-12-01', '2026-12-30', 'TRY', 20, $4, CASE WHEN $2::text = 'iptal' THEN 'Deneme iptali' END) RETURNING id`,
      [no, durum, firmaId, yoneticiId]))!.id;
    const id = await siparis('ORN-SF-1', 'taslak');
    const yol = `/siparisler/${id}/form-metni`;
    const ilk = await oku(depo, yol);
    assert.equal(ilk.statusCode, 200, ilk.body);
    const b = ilk.json<SiparisFormuMetniCevabi>();
    assert.deepEqual([b.metin, b.degisir], [null, true]);
    const sablon = (await oku(yonetici, '/siparisler/siparis-formu')).json<TeklifFormuCevabi>().sablonlar[0]!;
    const metin = { dil: sablon.dil, icerik: { ...sablon.icerik, baslik: 'ORN ÖZEL SİPARİŞ', sartlar: ['ORN şart'] } };
    const kayit = await gonder(satis, `${yol}-kaydet`, { surum: b.surum, metin });
    assert.equal(kayit.statusCode, 200, kayit.body);
    const k = kayit.json<SiparisFormuMetniCevabi>();
    assert.deepEqual([k.metin, k.surum], [metin, b.surum + 1]);
    assert.deepEqual((await oku(depo, yol)).json<SiparisFormuMetniCevabi>().metin, metin);
    assert.equal((await oku(yonetici, `/siparisler/${id}`)).json<{ surum: number }>().surum, k.surum);
    assert.equal((await gonder(satis, `${yol}-kaydet`, { surum: b.surum, metin })).statusCode, 409);
    assert.equal((await gonder(satis, `${yol}-kaydet`, { surum: k.surum, metin: { ...metin, icerik: { ...metin.icerik, baslik: ' ' } } })).statusCode, 400);
    assert.equal((await gonder(depo, `${yol}-kaydet`, { surum: k.surum, metin })).statusCode, 403);
    assert.equal((await oku(operator, yol)).statusCode, 403);
    const sifir = await gonder(satis, `${yol}-kaydet`, { surum: k.surum, metin: null });
    assert.equal(sifir.statusCode, 200, sifir.body);
    assert.equal(sifir.json<SiparisFormuMetniCevabi>().metin, null);
    const iptal = await siparis('ORN-SF-2', 'iptal');
    const ib = (await oku(satis, `/siparisler/${iptal}/form-metni`)).json<SiparisFormuMetniCevabi>();
    assert.equal(ib.degisir, false);
    assert.equal((await gonder(satis, `/siparisler/${iptal}/form-metni-kaydet`, { surum: ib.surum, metin })).statusCode, 422);
    assert.equal((await oku(satis, '/siparisler/999999/form-metni')).statusCode, 404);
    assert.equal((await gonder(satis, '/siparisler/999999/form-metni-kaydet', { surum: 1, metin })).statusCode, 404);
    await assert.rejects(o().vt.tx((db) => db.sorgu("UPDATE siparisler_siparis SET form_metni = '[]'::jsonb WHERE id = $1", [id])),
      (h: { constraint?: string }) => h.constraint === 'siparisler_siparis_form_metni');
  });
});
