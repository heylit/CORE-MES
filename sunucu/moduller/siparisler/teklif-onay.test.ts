import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, afterEach, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { PDFDocument } from 'pdf-lib';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { TeklifAyrintiCevabi, TeklifAyrintisi, TeklifOnaySiniriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { teklifEkleGovdesi } from '#paylasilan/sozlesme/siparisler.ts';
import type { TeklifEpostasiHazirligiCevabi } from '#paylasilan/sozlesme/siparisler-teklif-epostasi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { logodanTeklifAc } from './logodan-alma.ts';
import { KABUL_ONAYSIZ_ESKI_SURUM, KABUL_ONAYSIZ_SON_SURUM } from './kurallar.ts';
import { ESKI_SURUM_TERMINI_BILINMIYOR, SURUM_ONAYSIZ_GITMEZ } from './teklif-onay-kurallari.ts';

const PAROLA = 'dogru-parola-1';
const BUGUN = tesisGunu(Date.now()); // saat-serbest: kur günleri bugüne göre yazılır, sınamalar gün farkına bakar; gece yarısı geçse de fark aynı yanda kalır
const gunOnce = (gun: number): string => new Date(Date.parse(`${BUGUN}T00:00:00Z`) - gun * 86_400_000).toISOString().slice(0, 10);

// TKL-26 (4935, SIP-5 a): teklif sürümü iskontodan başka fiyat indirimi ve tutar sınırı yüzünden de onay bekler; onay bekleyen sürüm dışarı çıkmaz.
describe('teklif onayı: fiyat indirimi ve tutar sınırı (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let mudur = { cerez: '', id: 0 };
  let sayac = 0;
  let firmaId = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function girisYap(islemler: string[] | null): Promise<{ cerez: string; id: number }> {
    const ad = `tonay-${(sayac += 1)}`;
    if (islemler !== null) {
      await o().sahip.sorgu('INSERT INTO rol (kod, ad) VALUES ($1, $1)', [`rol_${sayac}`]);
      await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT (SELECT id FROM rol WHERE kod = $1), unnest($2::text[])', [`rol_${sayac}`, islemler]);
    }
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      if (islemler !== null) {
        const rol = async (kod: string) => (await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))?.id ?? 0;
        await rolAta(db, yoneticiId, yeni, await rol(`rol_${sayac}`));
        await rolAl(db, yoneticiId, yeni, await rol('yonetici'));
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }
  const gonder = (yol: string, govde: unknown, cerez = yonetici): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (yol: string, cerez = yonetici): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  async function tamam<T>(c: Promise<LightMyRequestResponse>): Promise<T> {
    const x = await c;
    assert.equal(x.statusCode, 200, x.body);
    return x.json<T>();
  }
  async function komut<T = TeklifAyrintisi>(t: { id: number; surum: number }, yol: string, govde: Record<string, unknown> = {}, beklenen = 200, cerez = yonetici): Promise<T> {
    const c = await gonder(`/siparisler/teklifler/${t.id}/${yol}`, { surum: t.surum, ...govde }, cerez);
    assert.equal(c.statusCode, beklenen, c.body);
    return c.json<T>();
  }
  const ayar = (anahtar: string, deger: unknown, cerez = yonetici) => gonder(`/ayarlar/siparisler.${anahtar}/degistir`, { deger }, cerez);
  async function sinir(deger: number | null, paraBirimi = 'TRY'): Promise<void> {
    await tamam(ayar('teklif-onay-siniri', deger));
    await tamam(ayar('teklif-onay-siniri-para-birimi', paraBirimi));
  }
  const teklifAc = (paraBirimi = 'TRY', miktar = '1') => tamam<TeklifAyrintisi>(gonder('/siparisler/teklifler/ekle', {
    firmaId, baslik: 'Deneme onay', paraBirimi, istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: null, tanim: 'ORN parça', miktar }],
  }));
  const ver = (t: TeklifAyrintisi, birimFiyat: string, iskontoOrani = '0', ek: Record<string, unknown> = {}) =>
    komut(t, 'surum-ver', { fiyatlar: [{ satirId: t.satirlar[0]?.id, birimFiyat }], iskontoOrani, ...ek });
  const sonOnay = (t: TeklifAyrintisi) => t.surumler.at(-1)?.onay;
  const kurYaz = (paraBirimi: string, tarih: string, alis: number) => tamam(gonder('/finans/kur-ciftleri/ekle', { paraBirimi, tarih, alis, satis: alis + 1 }));
  const logoSirasi = async (id: number) => (await o().sahip.sorgu<{ s: number }>(
    "SELECT surum_no AS s FROM siparisler_logo_gonderim WHERE tur = 'teklif' AND teklif_id = $1 ORDER BY id", [id])).map((r) => r.s);
  const sayi = async (sql: string, id: number) => (await o().sahip.tek<{ n: number }>(sql, [id]))?.n;
  const pdfYukle = async (): Promise<string> => {
    const b = await PDFDocument.create();
    b.addPage().drawText(`ORN form ${(sayac += 1)}`);
    const icerik = Buffer.from(await b.save());
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await tamam(gonder(`/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') }));
    return ozet;
  };

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_teklif_onay');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    mudur = await girisYap(['siparisler.oku', 'siparisler.fiyat-oku', 'siparisler.iskonto-onayla']);
    firmaId = (await tamam<{ firma: { id: number } }>(gonder('/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Müşteri Onay', tur: 'musteri', ePosta: 'satinalma@ornek.local' }))).firma.id;
  });
  afterEach(() => sinir(null));
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('sınır girilmemişken büyük tutar onaysız verilir; girilince iskonto öncesi KDV hariç toplam ölçülür, eşitlik onaysız', async () => {
    assert.deepEqual(await tamam<TeklifOnaySiniriCevabi>(oku('/siparisler/teklif-onay-siniri')), { tutar: null, paraBirimi: 'TRY' });
    const buyuk = await ver(await teklifAc(), '5000000');
    assert.deepEqual([buyuk.durum, sonOnay(buyuk)], ['verildi', { gerekir: false, indirim: null, tutar: null }]);
    await sinir(100000);
    assert.deepEqual(await tamam<TeklifOnaySiniriCevabi>(oku('/siparisler/teklif-onay-siniri')), { tutar: '100000.00', paraBirimi: 'TRY' });
    assert.equal((await ver(await teklifAc(), '100000', '0', { kdvOrani: '20' })).durum, 'verildi');
    const ust = await ver(await teklifAc(), '100000.01');
    assert.equal(ust.durum, 'onay-bekliyor');
    assert.deepEqual(sonOnay(ust), { gerekir: true, indirim: null, tutar: { tutar: '100000.01', sinir: '100000.00', paraBirimi: 'TRY', kur: null, sinirKuru: null, kurGunu: null, kurEski: false } });
    // İskonto toplamı sınırın altına indirse de onay istenir.
    assert.equal((await ver(await teklifAc(), '105000', '6')).durum, 'onay-bekliyor');
  });

  test('para birimi farklıysa o gün, yoksa önceki son alış kuruyla karşılaştırılır; kuru olmayan para onaya gider; aynı parada kur aranmaz', async () => {
    const dun = gunOnce(1);
    await kurYaz('EUR', gunOnce(9), 90);
    await kurYaz('EUR', dun, 50);
    await kurYaz('USD', gunOnce(8), 4);
    await sinir(100000);
    assert.equal((await ver(await teklifAc('EUR'), '2000')).durum, 'verildi');
    assert.deepEqual(sonOnay(await ver(await teklifAc('EUR'), '2000.01'))?.tutar,
      { tutar: '2000.01', sinir: '100000.00', paraBirimi: 'TRY', kur: '50.000000', sinirKuru: '1.000000', kurGunu: dun, kurEski: false });
    const kursuz = await ver(await teklifAc('GBP'), '1');
    assert.deepEqual([kursuz.durum, sonOnay(kursuz)?.tutar?.kur, sonOnay(kursuz)?.tutar?.kurGunu], ['onay-bekliyor', null, null]);
    // Bir haftadan eski kur tutarı küçük gösterebilir: teklif onaya gider, kur ve günü yazılır.
    const bayat = await ver(await teklifAc('USD'), '1');
    assert.deepEqual([bayat.durum, sonOnay(bayat)?.tutar?.kurGunu, sonOnay(bayat)?.tutar?.kurEski], ['onay-bekliyor', gunOnce(8), true]);
    await kurYaz('USD', BUGUN, 40);
    await sinir(1000, 'EUR');
    assert.equal((await ver(await teklifAc('USD'), '1250')).durum, 'verildi');
    assert.equal(sonOnay(await ver(await teklifAc('USD'), '1250.01'))?.tutar?.kurGunu, dun);
    assert.equal((await ver(await teklifAc('TRY'), '50000')).durum, 'verildi');
    assert.equal((await ver(await teklifAc('TRY'), '50000.01')).durum, 'onay-bekliyor');
    await sinir(1000, 'GBP');
    assert.equal((await ver(await teklifAc('GBP'), '1000')).durum, 'verildi');
    // Kur sonradan yüklenince bekleyen sürüm kendiliğinden verilmiş olmaz.
    await sinir(100000);
    await kurYaz('GBP', BUGUN, 60);
    assert.equal((await tamam<TeklifAyrintisi>(oku(`/siparisler/teklifler/${kursuz.id}`))).durum, 'onay-bekliyor');
    assert.equal((await ver(kursuz, '1')).durum, 'verildi');
  });

  test('birim fiyatı düşürmek onayı atlatmaz: küçük indirimler birikir, onaylanan fiyat yeniden sorulmaz', async () => {
    let t = await ver(await teklifAc(), '100');
    t = await ver(t, '91');
    assert.equal(t.durum, 'verildi');
    t = await ver(t, '82.9');
    assert.deepEqual([t.durum, sonOnay(t)], ['onay-bekliyor', { gerekir: true, indirim: '17.10', tutar: null }]);
    // Bekleyen sürüm dayanak olmaz: aynı fiyat yine bekler, verilmiş fiyata dönüş beklemez.
    t = await ver(t, '82.9');
    assert.equal(t.durum, 'onay-bekliyor');
    assert.equal((await ver(t, '100')).durum, 'verildi');
    t = await tamam<TeklifAyrintisi>(oku(`/siparisler/teklifler/${t.id}`));
    t = await ver(t, '94', '5');
    assert.equal(sonOnay(t)?.indirim, '10.70');
    t = await komut(t, 'iskonto-onayla', {}, 200, mudur.cerez);
    assert.deepEqual([t.durum, t.surumler.at(-1)?.iskontoOnaylayan !== null], ['verildi', true]);
    t = await ver(t, '89.3');
    assert.equal(t.durum, 'verildi');
    // İlk sürümün bekleyen iskontosu aynı fiyat elle yazılarak atlatılamaz.
    let ilk = await ver(await teklifAc(), '100', '15');
    ilk = await ver(ilk, '85');
    assert.deepEqual([ilk.durum, sonOnay(ilk)?.indirim], ['onay-bekliyor', '15.00']);
  });

  test('Düzenle: değişen kalemler eşlenerek ölçülür; yeni kalem indirim sayılmaz, bir kalemin artışı ötekinin indirimini örtmez', async () => {
    const satir = (tanim: string, miktar: string, birimFiyat: string) => ({ malzemeNo: null, tanim, miktar, birimFiyat });
    const duzenle = (t: TeklifAyrintisi, satirlar: ReturnType<typeof satir>[]) => komut(t, 'duzenle', {
      istenenTarih: null, aciklama: null, satirlar, kosullar: { iskontoOrani: '0', kdvOrani: null, gecerlilik: null, odemeKosulu: null },
    });
    const t = await ver(await teklifAc(), '100');
    let d = await duzenle(t, [satir('ORN parça', '4', '95'), satir('ORN yeni', '1', '1')]);
    assert.deepEqual([d.durum, d.eskiSatirlar?.length], ['verildi', 1]);
    d = await duzenle(d, [satir('ORN parça', '4', '80'), satir('ORN yeni', '1', '500')]);
    assert.deepEqual([d.durum, sonOnay(d)?.indirim], ['onay-bekliyor', '19.96']);
    assert.equal((await duzenle(d, [satir('ORN başka', '9', '1')])).durum, 'verildi');
  });

  test('sınır sonradan değişince verilmiş ve bekleyen sürümün durumu değişmez; bekleyen sürüm yine onaylanır, onay bir kez yazılır', async () => {
    const verilen = await ver(await teklifAc(), '900');
    await sinir(500);
    let bekleyen = await ver(await teklifAc(), '900');
    assert.equal((await tamam<TeklifAyrintisi>(oku(`/siparisler/teklifler/${verilen.id}`))).surumler[0]?.onay?.gerekir, false);
    await komut(verilen, 'kabul', { surumNo: 1 });
    await sinir(null);
    bekleyen = await tamam<TeklifAyrintisi>(oku(`/siparisler/teklifler/${bekleyen.id}`));
    assert.deepEqual([bekleyen.durum, sonOnay(bekleyen)?.gerekir], ['onay-bekliyor', true]);
    const yol = `/siparisler/teklifler/${bekleyen.id}/iskonto-onayla`;
    const durumlar: number[] = [];
    for (let i = 0; i < 2; i += 1) durumlar.push((await gonder(yol, { surum: bekleyen.surum }, mudur.cerez)).statusCode);
    assert.deepEqual(durumlar, [200, 422]);
    assert.equal(await sayi('SELECT count(*)::int AS n FROM siparisler_teklif_iskonto_onayi o JOIN siparisler_teklif_surumu v ON v.id = o.surum_id WHERE v.teklif_id = $1', bekleyen.id), 1);
    await assert.rejects(o().sahip.sorgu('UPDATE siparisler_teklif_onay_nedeni SET sinir = 1'));
  });

  test('tutardan bekleyen teklif dışarı çıkmaz: kabul, Logo sırası, e-posta ve taslağı kapalı; onaydan sonra açılır ve Logo\'ya bir kez girer', async () => {
    await sinir(500);
    const t = await ver(await teklifAc(), '900');
    assert.deepEqual(await logoSirasi(t.id), []);
    await komut(t, 'kabul', { surumNo: 1 }, 422);
    const ozet = await pdfYukle();
    const ileti = { surumNo: 1, kime: 'satinalma@ornek.local', cc: [], konu: 'K', metin: 'M', belge: { ozet, ad: 'x.pdf' }, sablonEkleri: [], yuklenenler: [] };
    const hazirlik = () => tamam<TeklifEpostasiHazirligiCevabi>(oku(`/siparisler/teklifler/${t.id}/eposta?surumNo=1`));
    assert.equal((await hazirlik()).engel, SURUM_ONAYSIZ_GITMEZ);
    for (const yol of ['eposta/gonder', 'eposta/taslak']) {
      const c = await gonder(`/siparisler/teklifler/${t.id}/${yol}`, ileti);
      assert.deepEqual([c.statusCode, c.json<{ mesaj: string }>().mesaj], [422, SURUM_ONAYSIZ_GITMEZ], yol);
    }
    const y = await komut(t, 'iskonto-onayla', {}, 200, mudur.cerez);
    assert.deepEqual([y.durum, await logoSirasi(t.id)], ['verildi', [1]]);
    assert.notEqual((await hazirlik()).engel, SURUM_ONAYSIZ_GITMEZ);
    assert.equal((await gonder(`/siparisler/teklifler/${t.id}/eposta/taslak`, ileti)).statusCode, 200);
    // Onay sürümündür: aynı tutarla verilen yeni sürüm yeniden bekler.
    assert.equal((await ver(y, '900')).durum, 'onay-bekliyor');
  });

  test('onaysız geçilen eski sürüm kabul edilmez ve e-postası çıkmaz; arşivden dönen teklif yine bekler', async () => {
    await sinir(500);
    let t = await ver(await teklifAc(), '400');
    t = await ver(await ver(t, '900'), '400');
    assert.equal(t.durum, 'verildi');
    assert.equal((await komut<{ mesaj: string }>(t, 'kabul', { surumNo: 2 }, 422)).mesaj, KABUL_ONAYSIZ_ESKI_SURUM);
    assert.equal((await tamam<TeklifEpostasiHazirligiCevabi>(oku(`/siparisler/teklifler/${t.id}/eposta?surumNo=2`))).engel, SURUM_ONAYSIZ_GITMEZ);
    t = await komut(await ver(t, '900'), 'arsivle', { neden: 'deneme' });
    t = await komut(t, 'arsivden-cikar');
    assert.deepEqual([t.durum, sonOnay(t)?.gerekir], ['onay-bekliyor', true]);
    await komut(t, 'kabul', { surumNo: 4 }, 422);
  });

  // Plan denemesi koşulmadan: sürümün termini plancı onayına düşmüş satış taslağı.
  const terminTaslagi = (teklifId: number, surumNo: number, durum: 'onay-bekliyor' | 'kalkti') => o().sahip.sorgu(
    `INSERT INTO siparisler_teklif_plan_taslagi (teklif_id, surum_id, tur, durum, gecerlilik, kar_orani, kalemler, kayanlar, kilitler, onay_gerekli, olusturan_id)
     SELECT $1, v.id, 'satis', $3, current_date + 30, 0, '[]', '[]', '[]', true, $4 FROM siparisler_teklif_surumu v WHERE v.teklif_id = $1 AND v.surum_no = $2`, [teklifId, surumNo, durum, yoneticiId]);

  test('sürüm onaylanınca termin onayı hâlâ bekliyorsa teklif bekler ve Logo sırasına girmez; termin onayıyla bir kez girer', async () => {
    await sinir(500);
    const t = await ver(await teklifAc(), '900');
    await terminTaslagi(t.id, 1, 'onay-bekliyor');
    const y = await komut(t, 'iskonto-onayla', {}, 200, mudur.cerez);
    assert.deepEqual([y.durum, await logoSirasi(t.id)], ['onay-bekliyor', []]);
    const son = await komut(y, 'termin-onayla');
    assert.deepEqual([son.durum, await logoSirasi(t.id)], ['verildi', [1]]);
  });

  test('termini onaya düşmüş teklifte kabul edilen eski sürümün e-postası açık, öteki eski sürümünki kapalıdır', async () => {
    let t = await ver(await ver(await teklifAc(), '400'), '400');
    t = await ver(await komut(t, 'kabul', { surumNo: 2 }), '400');
    await terminTaslagi(t.id, 1, 'kalkti');
    const engeller: (string | null)[] = [];
    for (const n of [1, 2, 3]) engeller.push((await tamam<TeklifEpostasiHazirligiCevabi>(oku(`/siparisler/teklifler/${t.id}/eposta?surumNo=${String(n)}`))).engel);
    assert.deepEqual(engeller.map((e) => e === ESKI_SURUM_TERMINI_BILINMIYOR), [true, false, false]);
  });

  test('kabulden sonra verilen sürüm tutardan bekler, sipariş yolu kabul edilen sürümde kalır; kabul geri alınınca teklif onay bekler', async () => {
    let t = await komut(await ver(await teklifAc(), '400'), 'kabul', { surumNo: 1 });
    await sinir(500);
    t = await ver(t, '900');
    assert.deepEqual([t.durum, t.kabulSurumu, sonOnay(t)?.gerekir], ['kabul', 1, true]);
    assert.equal((await komut<{ mesaj: string }>(t, 'kabul', { surumNo: 2 }, 422)).mesaj, KABUL_ONAYSIZ_SON_SURUM);
    const geri = await komut(t, 'kabul-geri-al', { not: 'Deneme' });
    assert.equal(geri.durum, 'onay-bekliyor');
    assert.equal((await komut(geri, 'iskonto-onayla', {}, 200, mudur.cerez)).durum, 'verildi');
  });

  test('yetki: onayı yalnız teklif onayı yetkisi verir; dört göz tutar nedeninde de işler; araya giren sürüm onayı düşürür', async () => {
    await sinir(500);
    const yazar = await girisYap(['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku']);
    let t = await ver(await teklifAc(), '900');
    await komut(t, 'iskonto-onayla', {}, 403, yazar.cerez);
    await tamam(ayar('iskonto-dort-goz', true));
    await komut(t, 'iskonto-onayla', {}, 422);
    await tamam(ayar('iskonto-dort-goz', false));
    const gorulen = t;
    t = await ver(t, '950');
    await komut(gorulen, 'iskonto-onayla', {}, 409, mudur.cerez);
    assert.equal((await tamam<TeklifAyrintisi>(oku(`/siparisler/teklifler/${t.id}`))).durum, 'onay-bekliyor');
    assert.equal((await komut(t, 'iskonto-onayla', {}, 200, mudur.cerez)).durum, 'verildi');
    await komut(await tamam<TeklifAyrintisi>(oku(`/siparisler/teklifler/${t.id}`)), 'iskonto-onayla', {}, 422, mudur.cerez);
  });

  test('fiyat görmeyen yalnız onay beklediğini görür; bildirim nedeni yazar, tutarı ve sınırı yazmaz', async () => {
    await sinir(777);
    const goremeyen = await girisYap(['siparisler.oku', 'siparisler.yaz']);
    const t = await ver(await teklifAc(), '888');
    const cevap = await oku(`/siparisler/teklifler/${t.id}`, goremeyen.cerez);
    assert.deepEqual(cevap.json<TeklifAyrintiCevabi>().surumler[0]?.onay, { gerekir: true, indirim: null, tutar: null });
    assert.doesNotMatch(cevap.body, /888\.|777\./);
    assert.equal((await oku('/siparisler/teklif-onay-siniri', goremeyen.cerez)).statusCode, 403);
    const b = await o().sahip.tek<{ baslik: string; metin: string }>(
      "SELECT baslik, metin FROM bildirim_kaydi WHERE kisi_id = $1 AND tur = 'siparisler.iskonto-onay-bekliyor' AND yol = $2", [mudur.id, `/siparisler/teklifler/${t.id}`]);
    assert.deepEqual(b, { baslik: `Onay bekleyen teklif: ${t.no}`, metin: 'tutar sınırı' });
  });

  test('Logo\'dan alınan teklif tutardan onaya düşmez, sonraki sürümü düşer; sınır ayarı eksi, sıfır ve üç ondalık kabul etmez', async () => {
    await sinir(500);
    const { teklif: alinan } = await o().vt.tx((db) => logodanTeklifAc(db, { id: yoneticiId, ad: 'Deneme', islemler: new Set() } as never, {
      teklif: teklifEkleGovdesi.parse({ firmaId, baslik: 'Logo teklifi', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: null, tanim: 'ORN parça', miktar: '1' }] }),
      birimFiyatlar: ['900'], kdvOrani: null, gecerlilik: null, aciklama: null, logoKayitNo: '990001', satirKayitNolari: [990002],
    }));
    assert.deepEqual([alinan.durum, sonOnay(alinan)?.gerekir], ['verildi', false]);
    assert.equal((await ver(alinan, '900')).durum, 'onay-bekliyor');
    for (const d of [-5, 0, 10.125]) assert.equal((await ayar('teklif-onay-siniri', d)).statusCode, 400, String(d));
    assert.equal((await ayar('teklif-onay-siniri-para-birimi', 'CHF')).statusCode, 400);
    assert.deepEqual(await tamam<TeklifOnaySiniriCevabi>(oku('/siparisler/teklif-onay-siniri')), { tutar: '500.00', paraBirimi: 'TRY' });
  });
});
