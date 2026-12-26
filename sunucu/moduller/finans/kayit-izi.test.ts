import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// 5047: finans listelerinde "Açan / düzenleyen". Kişiler ve kayıtlar uydurmadır.
const PAROLA = 'dogru-parola-1';
interface Kayit { id: number; surum: number; iz?: KayitIzi }

describe('5047 finans listelerinde kayıt izi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let acan = '';
  let duzenleyen = '';
  let firma = 0;
  let banka = 0;

  const giris = async (kullaniciAdi: string): Promise<string> => {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    return String(g.headers['set-cookie']).split(';')[0] ?? '';
  };
  async function yaz<T>(cerez: string, yol: string, govde: object): Promise<T> {
    const c = await app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: govde });
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as T;
  }
  const satir = async (yol: string, id: number): Promise<Kayit> => {
    const c = await app.inject({ method: 'GET', url: `/api${yol}?sayfaBoyu=200&iptalDahil=true`, headers: { cookie: acan } });
    assert.equal(c.statusCode, 200, c.body);
    const s = (c.json() as { satirlar: Kayit[] }).satirlar.find((x) => x.id === id);
    assert.ok(s, `${yol} ${id} listede yok`);
    return s;
  };

  before(async () => {
    ortam = await testVeritabaniKur('finanskayitizi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Örnek Açan', kullaniciAdi: 'acan', parola: PAROLA }));
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Örnek Düzenleyen', kullaniciAdi: 'duzenleyen', parola: PAROLA }));
    acan = await giris('acan');
    duzenleyen = await giris('duzenleyen');
    firma = (await ortam.vt.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN-FIRMA', 'ikisi', $1) RETURNING id", [kisi]))?.id ?? 0;
    banka = (await yaz<{ hesap: Kayit }>(acan, '/finans/hesaplar/ekle', { ad: 'ORN-BANKA', tur: 'banka', acilisBakiyesi: 1000, acilisTarihi: '2026-01-01' })).hesap.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('çek: açan yazılır, düzeltilene kadar düzenleyen boştur; tekil cevap iz taşımaz', async () => {
    const { cek } = await yaz<{ cek: Kayit }>(acan, '/finans/cekler/ekle', { yon: 'alinan', tur: 'cek', firmaId: firma, duzenlemeTarihi: '2026-10-20', vade: '2026-10-20', tutar: 5 });
    assert.equal(cek.iz, undefined);
    const ilk = await satir('/finans/cekler', cek.id);
    assert.equal(ilk.iz?.acan.ad, 'Örnek Açan');
    assert.ok(ilk.iz?.acan.zaman);
    assert.equal(ilk.iz?.duzenleyen, null);
    await yaz(duzenleyen, `/finans/cekler/${cek.id}/duzelt`, { surum: cek.surum, banka: null, seriNo: 'ORN-1', vade: '2026-10-21' });
    const son = await satir('/finans/cekler', cek.id);
    assert.equal(son.iz?.acan.ad, 'Örnek Açan');
    assert.equal(son.iz?.duzenleyen?.ad, 'Örnek Düzenleyen');
  });

  test('belge: açanın kendi düzeltmesi de düzenlemedir; iptal eden son düzenleyendir', async () => {
    const alanlar = { kategori: 'urun_satisi', firmaId: firma, belgeTarihi: '2026-10-20', vade: '2026-10-20', tutar: 10, kdvOrani: 0 };
    const { belge } = await yaz<{ belge: Kayit }>(acan, '/finans/belgeler/ekle', { yon: 'gelir', tur: 'fatura', ...alanlar });
    assert.equal((await satir('/finans/belgeler', belge.id)).iz?.duzenleyen, null);
    const d = await yaz<{ belge: Kayit }>(acan, `/finans/belgeler/${belge.id}/duzelt`, { ...alanlar, tutar: 11, surum: belge.surum });
    assert.equal((await satir('/finans/belgeler', belge.id)).iz?.duzenleyen?.ad, 'Örnek Açan');
    await yaz(duzenleyen, `/finans/belgeler/${belge.id}/iptal`, { surum: d.belge.surum, neden: 'Deneme iptali' });
    assert.equal((await satir('/finans/belgeler', belge.id)).iz?.duzenleyen?.ad, 'Örnek Düzenleyen');
  });

  test('kur ve faiz: açan yazılır; kuru düzelten son düzenleyendir, faizin düzenleyeni yoktur', async () => {
    const kur = { paraBirimi: 'EUR', tarih: '2026-10-05', alis: 45, satis: 45.5 };
    await yaz(acan, '/finans/kur-ciftleri/ekle', kur);
    await yaz(acan, '/finans/kur-ciftleri/ekle', { ...kur, tarih: '2026-10-06' });
    const kurlar = async (): Promise<{ tarih: string; surum: number; iz?: KayitIzi }[]> => {
      const c = await app.inject({ method: 'GET', url: '/api/finans/kur-ciftleri?sayfaBoyu=200', headers: { cookie: acan } });
      assert.equal(c.statusCode, 200, c.body);
      return (c.json() as { satirlar: { tarih: string; surum: number; iz?: KayitIzi }[] }).satirlar;
    };
    const ilk = (await kurlar()).find((k) => k.tarih === kur.tarih)!;
    assert.equal(ilk.iz?.acan.ad, 'Örnek Açan');
    assert.equal(ilk.iz?.duzenleyen, null);
    await yaz(duzenleyen, '/finans/kur-ciftleri/guncelle', { ...kur, satis: 45.6, surum: ilk.surum });
    assert.deepEqual((await kurlar()).map((k) => [k.tarih, k.iz?.acan.ad, k.iz?.duzenleyen?.ad ?? null]),
      [['2026-10-05', 'Örnek Açan', 'Örnek Düzenleyen'], ['2026-10-06', 'Örnek Açan', null]]);
    const { id } = await yaz<{ id: number }>(duzenleyen, '/finans/oranlar/ekle', { tur: 'kredi', paraBirimi: 'TRY', gecerlilikBaslangic: '2026-10-01', yillikYuzde: 40, not: null });
    const oran = await satir('/finans/oranlar', id);
    assert.equal(oran.iz?.acan.ad, 'Örnek Düzenleyen');
    assert.equal(oran.iz?.duzenleyen, null);
  });

  test('ödeme: açan yazılır; iptal edilene kadar düzenleyen boştur, iptal eden son düzenleyendir', async () => {
    const { odeme } = await yaz<{ odeme: Kayit }>(duzenleyen, '/finans/odemeler/ekle', { yon: 'gider', firmaId: firma, tarih: '2026-10-10', yontem: 'banka', hesapId: banka, tutar: 5 });
    const s = await satir('/finans/odemeler', odeme.id);
    assert.equal(s.iz?.acan.ad, 'Örnek Düzenleyen');
    assert.equal(s.iz?.duzenleyen, null);
    await yaz(acan, `/finans/odemeler/${odeme.id}/iptal`, { surum: odeme.surum, neden: 'Deneme iptali' });
    const iptal = await satir('/finans/odemeler', odeme.id);
    assert.equal(iptal.iz?.acan.ad, 'Örnek Düzenleyen');
    assert.equal(iptal.iz?.duzenleyen?.ad, 'Örnek Açan');
  });

  test('hesap ve sabit kıymet: düzenleyen değişiklik defterinden gelir; tekil cevap iz taşımaz', async () => {
    const { hesap } = await yaz<{ hesap: Kayit }>(acan, '/finans/hesaplar/ekle', { ad: 'ORN-KASA', tur: 'kasa', acilisBakiyesi: 0, acilisTarihi: '2026-01-01' });
    assert.equal(hesap.iz, undefined);
    const adlar = async (yol: string, id: number) => { const { iz } = await satir(yol, id); return [iz?.acan.ad, iz?.duzenleyen?.ad ?? null]; };
    assert.deepEqual(await adlar('/finans/hesaplar', hesap.id), ['Örnek Açan', null]);
    await yaz(duzenleyen, `/finans/hesaplar/${hesap.id}/pasif`, { surum: hesap.surum });
    assert.deepEqual(await adlar('/finans/hesaplar', hesap.id), ['Örnek Açan', 'Örnek Düzenleyen']);
    assert.deepEqual(await adlar('/finans/hesaplar', banka), ['Örnek Açan', null]);
    const { sabitKiymet } = await yaz<{ sabitKiymet: Kayit }>(duzenleyen, '/finans/sabit-kiymetler/ekle', { ad: 'ORN-TEZGAH', alisTarihi: '2026-01-01', bedel: 1200, omurAy: 12, yontem: 'normal' });
    assert.deepEqual(await adlar('/finans/sabit-kiymetler', sabitKiymet.id), ['Örnek Düzenleyen', null]);
    await yaz(acan, `/finans/sabit-kiymetler/${sabitKiymet.id}/pasif`, { surum: sabitKiymet.surum, pasifTarihi: '2026-10-01' });
    assert.deepEqual(await adlar('/finans/sabit-kiymetler', sabitKiymet.id), ['Örnek Düzenleyen', 'Örnek Açan']);
  });

  test('KDV oranı: aynı oranın iki dönemi ayrı satırdır; kapatan yalnız kendi döneminin düzenleyenidir', async () => {
    const oranlar = async () => {
      const c = await app.inject({ method: 'GET', url: '/api/finans/kdv-oranlari?sayfaBoyu=200', headers: { cookie: acan } });
      return (c.json() as { satirlar: { oran: string; gecerlilikBaslangic: string; surum: number; iz?: KayitIzi }[] }).satirlar.filter((o) => Number(o.oran) === 13);
    };
    await yaz(acan, '/finans/kdv-oranlari/ekle', { oran: 13, gecerlilikBaslangic: '2026-01-01' });
    const [ilk] = await oranlar();
    assert.deepEqual([ilk?.iz?.acan.ad, ilk?.iz?.duzenleyen], ['Örnek Açan', null]);
    await yaz(duzenleyen, '/finans/kdv-oranlari/kapat', { oran: 13, gecerlilikBaslangic: '2026-01-01', gecerlilikBitis: '2026-06-30', surum: ilk!.surum });
    await yaz(duzenleyen, '/finans/kdv-oranlari/ekle', { oran: 13, gecerlilikBaslangic: '2026-07-01' });
    assert.deepEqual((await oranlar()).map((o) => [o.gecerlilikBaslangic, o.iz?.acan.ad, o.iz?.duzenleyen?.ad ?? null]),
      [['2026-01-01', 'Örnek Açan', 'Örnek Düzenleyen'], ['2026-07-01', 'Örnek Düzenleyen', null]]);
  });
});
