import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { KartAlternatifleriCevabi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 4280 D3: alternatif koşulları setle tek işlemde yazılır; müşteri onayı tanım yetkisiyle girilir ve iptal edilir, kapsamı değişmez;
// onaylı alternatif silinmez (gerçek PostgreSQL, gerçek giriş, ORN- örnek veri).
describe('Alternatif koşulu ve müşteri onayı (4280-3)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let okuyucu = '';

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const istek = (cerezi: string, yontem: 'GET' | 'POST', url: string, govde?: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: yontem, url: `/api${url}`, headers: { cookie: cerezi }, ...(govde === undefined ? {} : { payload: govde as object }) });
  async function tamam<T>(cerezi: string, yontem: 'GET' | 'POST', url: string, govde?: unknown): Promise<T> {
    const c = await istek(cerezi, yontem, url, govde);
    assert.equal(c.statusCode, 200, `${yontem} ${url}: ${c.body}`);
    return c.json() as T;
  }
  async function ret(durum: number, kod: string, cerezi: string, yontem: 'GET' | 'POST', url: string, govde?: unknown) {
    const c = await istek(cerezi, yontem, url, govde);
    assert.deepEqual({ durum: c.statusCode, kod: c.json().kod }, { durum, kod }, `${yontem} ${url}: ${c.body}`);
    return c.json() as { alan?: string; ayrinti?: { neden?: string } };
  }
  const rolId = async (kod: string): Promise<number> => (await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
  async function girisYap(kullaniciAdi: string, rolKodu: string, aktor?: number): Promise<{ id: number; cerez: string }> {
    const yoneticiRolu = await rolId('yonetici');
    const hedefRol = await rolId(rolKodu);
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (hedefRol !== yoneticiRolu && aktor !== undefined) {
        await rolAta(db, aktor, yeni, hedefRol);
        await rolAl(db, aktor, yeni, yoneticiRolu);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { id, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' };
  }

  let sira = 0;
  let firma = 0;
  const kartAc = async (kayit: Record<string, unknown>, tur = 'hammadde'): Promise<number> => {
    sira += 1;
    const kimlik = `ako-${String(sira)}`;
    return (await ortam!.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, onaylama)
       VALUES ($1, $2, 'ORN-AKO-', $3, 'aktif', $4, $5, $5, now()) RETURNING no`,
      [kimlik, tur, sira, JSON.stringify({ id: kimlik, com: { ad: `ORN ${kimlik}`, birim: 'kg', kod: `ORN-AKO-${String(sira)}` }, fam: 'metal', cls: 'islah', ...kayit }), yoneticiId]))!.no;
  };
  const cubuk = (grade: string, d: number) => ({ grade, form: 'cubuk', dims: { d, l: 3000 }, opts: { durum: 'Islah (+QT)' } });
  // 4280 D6a (d3-1): onay ayrıntısı tanım yazana gider; okuyucu yalnız sayıyı görür (AKO-2 ölçer).
  const bolum = (no: number, cerez?: string) => tamam<KartAlternatifleriCevabi>(cerez ?? yonetici, 'GET', `/malzeme-alternatifleri/kart/${String(no)}`);
  const govde = (anaNo: number, ek: Record<string, unknown> = {}) => ({
    anaNo, ad: 'ORN Koşullu', tur: 'sartli', kullanimYerleri: ['talep', 'uretim'], notu: null, genisOnay: true,
    nitelikler: [{ nitelik: 'kalite', kip: null, degerler: ['C45', '1045'], alt: null, ust: null }, { nitelik: 'd', kip: 'pay', degerler: null, alt: null, ust: null, payAlt: 0, payUst: 5 }],
    ...ek,
  });
  const KAYDET = '/malzeme-alternatifleri/setler/kaydet';

  before(async () => {
    ortam = await testVeritabaniKur('malzemealternatifonayi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    const ilk = await girisYap('ako-yonetici', 'yonetici');
    yonetici = ilk.cerez;
    yoneticiId = ilk.id;
    await vt().sorgu("INSERT INTO rol (kod, ad) VALUES ('ako_okuyucu', 'Okuyucu')");
    await vt().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.malzemeler' FROM rol WHERE kod = 'ako_okuyucu'");
    okuyucu = (await girisYap('ako-okuyucu', 'ako_okuyucu', ilk.id)).cerez;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-AKO-', 0) ON CONFLICT (onek) DO NOTHING");
    firma = (await ortam.sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Musteri A', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('AKO-1: koşullar setle yazılır ve adlarıyla okunur; gelmezse korunur; aynı koşul, mamul olmayan kart ve olmayan müşteri reddedilir; okuyan yazamaz', async () => {
    const ana = await kartAc(cubuk('C45', 50));
    const mamul = await kartAc({ grade: null, form: null }, 'mamul');
    const mamulKod = `ORN-AKO-${String(sira).padStart(5, '0')}`;
    const kosul = {
      kosullar: [{ tur: 'mamul', mamulNo: mamul, firmaId: null, operasyon: null }, { tur: 'musteri', mamulNo: null, firmaId: firma, operasyon: null },
        { tur: 'operasyon', mamulNo: null, firmaId: null, operasyon: 'Kaba tornalama' }],
      ekIslem: "Ø52'den Ø50'ye kaba tornalama", onayGerekir: true, bitis: '2027-01-31', miktarSiniri: 500,
    };
    await ret(403, 'YETKI_YOK', okuyucu, 'POST', KAYDET, govde(ana, { kosul }));
    const k = await tamam<{ id: number }>(yonetici, 'POST', KAYDET, govde(ana, { kosul }));
    let t = (await bolum(ana)).setler.find((x) => x.id === k.id)!;
    assert.deepEqual(t.kosul, {
      kosullar: [
        { tur: 'mamul', mamulNo: mamul, firmaId: null, operasyon: null, ad: mamulKod },
        { tur: 'musteri', mamulNo: null, firmaId: firma, operasyon: null, ad: 'ORN Musteri A' },
        { tur: 'operasyon', mamulNo: null, firmaId: null, operasyon: 'Kaba tornalama', ad: 'Kaba tornalama' },
      ],
      ekIslem: "Ø52'den Ø50'ye kaba tornalama", onayGerekir: true, bitis: '2027-01-31', miktarSiniri: 500,
    });
    await tamam(yonetici, 'POST', KAYDET, govde(ana, { id: k.id, surum: t.surum, ad: 'ORN Koşullu 2' }));
    t = (await bolum(ana)).setler.find((x) => x.id === k.id)!;
    assert.equal(t.kosul.kosullar.length, 3, 'koşul gelmeyen kayıt koşulu korur');
    await tamam(yonetici, 'POST', KAYDET, govde(ana, { id: k.id, surum: t.surum, kosul: { ...kosul, kosullar: kosul.kosullar.slice(1, 2), onayGerekir: false, bitis: null, miktarSiniri: null } }));
    t = (await bolum(ana)).setler.find((x) => x.id === k.id)!;
    assert.deepEqual([t.kosul.kosullar.map((c) => c.tur), t.kosul.onayGerekir, t.kosul.bitis], [['musteri'], false, null]);
    const iki = { ...kosul, kosullar: [kosul.kosullar[2]!, { ...kosul.kosullar[2]!, operasyon: 'kaba TORNALAMA' }] };
    assert.equal((await ret(400, 'DOGRULAMA', yonetici, 'POST', KAYDET, govde(ana, { id: k.id, surum: t.surum, kosul: iki }))).alan, 'kosul.kosullar');
    const hammaddeMamul = { ...kosul, kosullar: [{ tur: 'mamul', mamulNo: ana, firmaId: null, operasyon: null }] };
    assert.equal((await ret(400, 'DOGRULAMA', yonetici, 'POST', KAYDET, govde(ana, { id: k.id, surum: t.surum, kosul: hammaddeMamul }))).alan, 'kosul.kosullar');
    const yokFirma = { ...kosul, kosullar: [{ tur: 'musteri', mamulNo: null, firmaId: 999999, operasyon: null }] };
    assert.equal((await ret(400, 'DOGRULAMA', yonetici, 'POST', KAYDET, govde(ana, { id: k.id, surum: t.surum, kosul: yokFirma }))).alan, 'kosul.kosullar');
    const karisik = { ...kosul, kosullar: [{ tur: 'mamul', mamulNo: null, firmaId: firma, operasyon: null }] };
    await ret(400, 'DOGRULAMA', yonetici, 'POST', KAYDET, govde(ana, { id: k.id, surum: t.surum, kosul: karisik }));
    const secenek = await tamam<{ musteriler: { id: number; ad: string }[]; operasyonlar: string[] }>(yonetici, 'GET', '/malzeme-alternatifleri/kosul-secenekleri?ara=ORN%20Musteri');
    assert.deepEqual(secenek.musteriler.map((m) => [m.id, m.ad]), [[firma, 'ORN Musteri A']]);
    assert.ok(Array.isArray(secenek.operasyonlar));
    await ret(403, 'YETKI_YOK', okuyucu, 'GET', '/malzeme-alternatifleri/kosul-secenekleri');
  });

  test('AKO-2 (b2, n2): onay özeti onay anındaki set; aynı geçerli no reddedilir, iptal edilen no yeniden girilir; iptal sürümle ve kalıcı; onaylı set silinmez', async () => {
    const ana = await kartAc(cubuk('C45', 60));
    const mamul = await kartAc({ grade: null, form: null }, 'mamul');
    const mamulKod = `ORN-AKO-${String(sira).padStart(5, '0')}`;
    const k = await tamam<{ id: number }>(yonetici, 'POST', KAYDET, govde(ana));
    const ekle = `/malzeme-alternatifleri/setler/${String(k.id)}/onay-ekle`;
    const onay = { firmaId: firma, mamulNo: mamul, onayNo: 'ORN-ONAY-0012', baslangic: '2026-12-01', bitis: '2027-01-31', miktarSiniri: 500 };
    await ret(403, 'YETKI_YOK', okuyucu, 'POST', ekle, onay);
    assert.equal((await ret(400, 'DOGRULAMA', yonetici, 'POST', ekle, { ...onay, bitis: '2026-11-30' })).alan, 'bitis');
    assert.equal((await ret(400, 'DOGRULAMA', yonetici, 'POST', ekle, { ...onay, mamulNo: ana })).alan, 'mamulNo');
    const o = await tamam<{ id: number }>(yonetici, 'POST', ekle, onay);
    let t = (await bolum(ana)).setler.find((x) => x.id === k.id)!;
    assert.equal(t.onaylar.length, 1);
    const okunan = (await bolum(ana, okuyucu)).setler.find((x) => x.id === k.id)!;
    assert.deepEqual([okunan.onaylar, okunan.onaySayisi, t.onaySayisi], [[], 1, 1], 'd3-1: sayfa okuyana ayrıntı yok, sayı var');
    assert.deepEqual({ ...t.onaylar[0]!, ozet: undefined }, {
      id: o.id, setId: k.id, firmaId: firma, firmaAd: 'ORN Musteri A', mamulNo: mamul, mamulKod, onayNo: 'ORN-ONAY-0012',
      baslangic: '2026-12-01', bitis: '2027-01-31', miktarSiniri: 500, iptalZamani: null, surum: 1, ozet: undefined, ozetDegisti: false,
    });
    assert.match(t.onaylar[0]!.ozet, /^ORN Koşullu: C45 ya da 1045 · .*Ø 60–65/);
    // b2: set sonra değişse de onay özeti onay anındakidir.
    await tamam(yonetici, 'POST', KAYDET, govde(ana, { id: k.id, surum: t.surum, nitelikler: [{ nitelik: 'kalite', kip: null, degerler: ['42CrMo4'], alt: null, ust: null }] }));
    t = (await bolum(ana)).setler.find((x) => x.id === k.id)!;
    assert.match(t.onaylar[0]!.ozet, /C45 ya da 1045/);
    assert.equal(t.onaylar[0]!.ozetDegisti, true, 'kapsam değişince onay satırı uyarır');
    assert.equal((await ret(409, 'CAKISMA', yonetici, 'POST', ekle, onay)).alan, 'onayNo');
    await ret(409, 'CAKISMA', yonetici, 'POST', `/malzeme-alternatifleri/setler/${String(k.id)}/kaldir`, { surum: t.surum });
    const iptal = `/malzeme-alternatifleri/onaylar/${String(o.id)}/iptal`;
    await ret(403, 'YETKI_YOK', okuyucu, 'POST', iptal, { surum: 1 });
    await ret(409, 'CAKISMA', yonetici, 'POST', iptal, { surum: 9 });
    await tamam(yonetici, 'POST', iptal, { surum: 1 });
    await ret(409, 'CAKISMA', yonetici, 'POST', iptal, { surum: 2 });
    await tamam(yonetici, 'POST', ekle, onay);
    t = (await bolum(ana)).setler.find((x) => x.id === k.id)!;
    assert.deepEqual(t.onaylar.map((x) => [x.onayNo, x.iptalZamani === null]), [['ORN-ONAY-0012', true], ['ORN-ONAY-0012', false]]);
    await ret(409, 'CAKISMA', yonetici, 'POST', `/malzeme-alternatifleri/setler/${String(k.id)}/kaldir`, { surum: t.surum });
    const defter = await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM denetim_degisiklik WHERE tablo = 'malzeme_alternatif_onayi'");
    assert.ok((defter?.n ?? 0) >= 3, 'onay ekleme ve iptali değişiklik defterine düşer');
  });

  test('AKO-3: ortak karta bağlı sete onay girilmez; müşteri aramasında tedarikçi gelmez, iki yönlü gelir; iptal mamul kartı koşula yazılmaz', async () => {
    const ana = await kartAc(cubuk('C45', 70));
    await kartAc(cubuk('1045', 72));
    const o = await tamam<{ id: number }>(yonetici, 'POST', '/malzeme-alternatifleri/ortak-kartlar/kaydet', {
      ad: 'ORN Ortak AKO', tur: 'ust', kullanimYerleri: ['talep'], notu: null, genisOnay: false,
      nitelikler: [{ nitelik: 'kalite', degerler: ['1045'], alt: null, ust: null }, { nitelik: 'd', kip: 'pay', degerler: null, alt: null, ust: null, payAlt: 0, payUst: 5 }],
    });
    const kartSurumu = (await vt().tek<{ surum: number }>('SELECT surum FROM malzeme_katalog_karti WHERE no = $1', [ana]))!.surum;
    await tamam(yonetici, 'POST', `/malzeme-alternatifleri/ortak-kartlar/${String(o.id)}/bagla`, { surum: 1, hedefler: [{ no: ana, surum: kartSurumu }], genisOnay: false });
    const bagli = (await bolum(ana)).setler.find((x) => x.ortakKart?.id === o.id)!;
    const onay = { firmaId: firma, mamulNo: null, onayNo: 'ORN-ONAY-0031', baslangic: '2026-12-01', bitis: null, miktarSiniri: null };
    assert.equal((await ret(400, 'DOGRULAMA', yonetici, 'POST', `/malzeme-alternatifleri/setler/${String(bagli.id)}/onay-ekle`, onay)).alan, 'setId');
    assert.equal((await bolum(ana)).setler.find((x) => x.id === bagli.id)!.onaylar.length, 0);

    const firmaEkle = async (ad: string, tur: string) => (await ortam!.sahip.tek<{ id: number }>(
      'INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, $2, $3) RETURNING id', [ad, tur, yoneticiId]))!.id;
    const ikisi = await firmaEkle('ORN Arama Iki', 'ikisi');
    await firmaEkle('ORN Arama Tedarik', 'tedarikci');
    const secenek = await tamam<{ musteriler: { id: number; ad: string }[] }>(yonetici, 'GET', '/malzeme-alternatifleri/kosul-secenekleri?ara=ORN%20Arama');
    assert.deepEqual(secenek.musteriler.map((m) => [m.id, m.ad]), [[ikisi, 'ORN Arama Iki']], 'tedarikçi müşteri koşuluna aday olmaz');

    const k = await tamam<{ id: number }>(yonetici, 'POST', KAYDET, govde(ana, { ad: 'ORN İptal mamul' }));
    const surum = (await bolum(ana)).setler.find((x) => x.id === k.id)!.surum;
    const iptalMamul = await kartAc({ grade: null, form: null }, 'mamul');
    await ortam!.sahip.sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'iptal' WHERE no = $1", [iptalMamul]);
    const kosul = { kosullar: [{ tur: 'mamul', mamulNo: iptalMamul, firmaId: null, operasyon: null }], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null };
    assert.equal((await ret(400, 'DOGRULAMA', yonetici, 'POST', KAYDET, govde(ana, { id: k.id, surum, kosul }))).alan, 'kosul.kosullar');
    assert.deepEqual((await bolum(ana)).setler.find((x) => x.id === k.id)!.kosul.kosullar, []);
  });
});
