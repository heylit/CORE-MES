import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AlternatifListesiCevabi, KartAlternatifleriCevabi, OrtakKartBaglaCevabi, OrtakKartKaydetCevabi, OrtakKartlarCevabi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kartinAlternatifKartlari } from './disari.ts';

const PAROLA = 'dogru-parola-1';

// 4089 a (elle bağlama): ortak alternatif kartı bir kez yazılır, malzemelere elle bağlanır; ortak kart değişince bağlı her malzemenin
// alternatif kartı aynı işlemde değişir; Ayır bağı kaldırır (gerçek PostgreSQL, gerçek giriş, ORN- örnek veri).
describe('Malzemeler ortak alternatif kartı (4089)', () => {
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
    return c.json() as { alan?: string; mesaj?: string; ayrinti?: { neden?: string } };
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
  const kartAc = async (kayit: Record<string, unknown>, durum = 'aktif', tur = 'hammadde'): Promise<number> => {
    sira += 1;
    const kimlik = `oak-${String(sira)}`;
    return (await ortam!.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, onaylama)
       VALUES ($1, $6, 'ORN-OAK-', $2, $3, $4, $5, $5, CASE WHEN $3 = 'aktif' THEN now() END) RETURNING no`,
      [kimlik, sira, durum, JSON.stringify({ id: kimlik, tur, com: { ad: `ORN ${kimlik}`, birim: 'adet' }, fam: 'metal', cls: 'paslanmaz', ...kayit }), yoneticiId, tur]))!.no;
  };
  const mil = (grade: string, d: number) => ({ grade, form: 'cubuk', dims: { d, l: 3000 }, opts: { durum: 'Tavli', yuzey: 'Ham' } });
  const kartSurumu = async (no: number) => (await vt().tek<{ surum: number }>('SELECT surum FROM malzeme_katalog_karti WHERE no = $1', [no]))!.surum;
  const hedef = async (no: number) => ({ no, surum: await kartSurumu(no) });
  const bolum = (no: number) => tamam<KartAlternatifleriCevabi>(okuyucu, 'GET', `/malzeme-alternatifleri/kart/${String(no)}`);
  const ortakGovdesi = (ek: Record<string, unknown> = {}) => ({
    ad: 'ORN Paslanmaz mil, üst kalite', tur: 'ust', kullanimYerleri: ['talep', 'satin_alma', 'uretim'], notu: null, genisOnay: false,
    nitelikler: [
      { nitelik: 'form', kip: 'birebir', degerler: null, alt: null, ust: null },
      { nitelik: 'kalite', degerler: ['316L', '316TI'], alt: null, ust: null },
      { nitelik: 'd', kip: 'pay', degerler: null, alt: null, ust: null, payAlt: 0, payUst: 2 },
    ],
    ...ek,
  });
  const KAYDET = '/malzeme-alternatifleri/ortak-kartlar/kaydet';
  const bagla = (id: number) => `/malzeme-alternatifleri/ortak-kartlar/${String(id)}/bagla`;
  const defter = (tablo: string, anahtar: Record<string, unknown>) => vt().sorgu<{ islem: string }>(
    'SELECT islem FROM denetim_degisiklik WHERE tablo = $1 AND anahtar @> $2::jsonb ORDER BY id', [tablo, JSON.stringify(anahtar)]);

  before(async () => {
    ortam = await testVeritabaniKur('malzemeortakalternatif');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    const ilk = await girisYap('oak-yonetici', 'yonetici');
    yonetici = ilk.cerez;
    yoneticiId = ilk.id;
    await vt().sorgu("INSERT INTO rol (kod, ad) VALUES ('oak_okuyucu', 'Okuyucu')");
    await vt().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.malzemeler' FROM rol WHERE kod = 'oak_okuyucu'");
    okuyucu = (await girisYap('oak-okuyucu', 'oak_okuyucu', ilk.id)).cerez;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-OAK-', 0) ON CONFLICT (onek) DO NOTHING");
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('OAK-1: ortak kart bir kez yazılır, iki malzemeye bağlanır; Pay her malzemenin kendi çapını izler; bağlı kart karttan değişmez', async () => {
    const mil14 = await kartAc(mil('304', 14));
    const mil20 = await kartAc(mil('304', 20));
    const a15 = await kartAc(mil('316L', 15));
    const a21 = await kartAc(mil('316TI', 21));
    await kartAc(mil('316L', 17));
    await ret(403, 'YETKI_YOK', okuyucu, 'POST', KAYDET, ortakGovdesi());
    const bozuk = ortakGovdesi({ nitelikler: [{ nitelik: 'd', kip: 'pay', degerler: null, alt: null, ust: null, payAlt: 0, payUst: null }] });
    assert.equal((await ret(400, 'DOGRULAMA', yonetici, 'POST', KAYDET, bozuk)).alan, 'nitelikler.d');
    const o = await tamam<OrtakKartKaydetCevabi>(yonetici, 'POST', KAYDET, ortakGovdesi());
    assert.deepEqual(o.bagli, []);
    assert.equal((await ret(409, 'CAKISMA', yonetici, 'POST', KAYDET, ortakGovdesi())).alan, 'ad', 'aynı adla ikinci ortak kart');
    await ret(403, 'YETKI_YOK', okuyucu, 'POST', bagla(o.id), { surum: 1, hedefler: [await hedef(mil14)], genisOnay: false });
    const b = await tamam<OrtakKartBaglaCevabi>(yonetici, 'POST', bagla(o.id), { surum: 1, hedefler: [await hedef(mil20), await hedef(mil14)], genisOnay: false });
    assert.deepEqual(b.baglar.map((x) => [x.anaNo, x.uyanSayisi, x.tur]).sort((x, y) => Number(x[0]) - Number(y[0])), [[mil14, 1, 'ust'], [mil20, 1, 'ust']]);
    const b14 = await bolum(mil14);
    assert.deepEqual(b14.setler.map((t) => [t.ortakKart?.id, t.ad, t.uyanlar.map((u) => u.no)]), [[o.id, 'ORN Paslanmaz mil, üst kalite', [a15]]]);
    assert.deepEqual((await bolum(mil20)).setler[0]!.uyanlar.map((u) => u.no), [a21]);
    // Talep ve satın alma setten okur: bağlı kart oradan da gelir.
    assert.deepEqual((await vt().tx((db) => kartinAlternatifKartlari(db, mil14, { kullanimYeri: 'talep' }))).filter((x) => x.tur === 'set').map((x) => x.no), [a15]);
    // Bağlı kart karttan değişmez; ortak karttan ya da Ayır'dan sonra değişir.
    const set14 = b14.setler[0]!;
    const setYazimi = { anaNo: mil14, id: set14.id, surum: set14.surum, ad: 'ORN elle', tur: 'tam', kullanimYerleri: ['talep'], notu: null, genisOnay: false,
      nitelikler: [{ nitelik: 'kalite', degerler: ['316L'], alt: null, ust: null }] };
    assert.equal((await ret(400, 'DOGRULAMA', yonetici, 'POST', '/malzeme-alternatifleri/setler/kaydet', setYazimi)).alan, 'id');
    const liste = await tamam<OrtakKartlarCevabi>(okuyucu, 'GET', '/malzeme-alternatifleri/ortak-kartlar');
    assert.deepEqual(liste.kartlar.find((k) => k.id === o.id)?.bagli.map((x) => x.anaNo).sort((x, y) => x - y), [mil14, mil20].sort((x, y) => x - y));
  });

  test('OAK-2: ortak kart değişince bağlı her malzeme aynı işlemde değişir; eski sürüm reddedilir; bir malzeme tutmazsa hiçbiri yazılmaz', async () => {
    const m30 = await kartAc(mil('304', 30));
    const m40 = await kartAc(mil('304', 40));
    const a33 = await kartAc(mil('316L', 33));
    const a43 = await kartAc(mil('316L', 43));
    const o = await tamam<OrtakKartKaydetCevabi>(yonetici, 'POST', KAYDET, ortakGovdesi({ ad: 'ORN Değişen ortak' }));
    await tamam(yonetici, 'POST', bagla(o.id), { surum: 1, hedefler: [await hedef(m30), await hedef(m40)], genisOnay: false });
    assert.deepEqual([(await bolum(m30)).setler[0]!.uyanSayisi, (await bolum(m40)).setler[0]!.uyanSayisi], [0, 0]);
    const genis = ortakGovdesi({ ad: 'ORN Değişen ortak', id: o.id, surum: 1, nitelikler: [
      { nitelik: 'kalite', degerler: ['316L'], alt: null, ust: null },
      { nitelik: 'd', kip: 'pay', degerler: null, alt: null, ust: null, payAlt: 0, payUst: 3 },
    ] });
    const k = await tamam<OrtakKartKaydetCevabi>(yonetici, 'POST', KAYDET, genis);
    assert.deepEqual(k.bagli.map((x) => x.uyanSayisi), [1, 1]);
    const s30 = (await bolum(m30)).setler[0]!;
    assert.deepEqual([s30.surum, s30.uyanlar.map((u) => u.no), s30.nitelikler.map((n) => n.nitelik)], [2, [a33], ['kalite', 'd']]);
    assert.deepEqual((await bolum(m40)).setler[0]!.uyanlar.map((u) => u.no), [a43]);
    assert.equal((await ret(409, 'CAKISMA', yonetici, 'POST', KAYDET, genis)).ayrinti?.neden, 'eski-surum');
    // Aralık mutlak mm taşır: 40 mm malzemenin çapını içermeyen aralık hiçbir malzemeye yazılmaz.
    const aralik = { ...genis, surum: 2, nitelikler: [{ nitelik: 'd', kip: 'aralik', degerler: null, alt: 28, ust: 35 }] };
    const r = await ret(400, 'DOGRULAMA', yonetici, 'POST', KAYDET, aralik);
    assert.match(r.mesaj ?? '', /aralığın/);
    assert.deepEqual((await bolum(m30)).setler[0]!.nitelikler.map((n) => n.nitelik), ['kalite', 'd'], 'tutmayan malzeme varken öteki de değişmez');
    assert.deepEqual((await tamam<OrtakKartlarCevabi>(okuyucu, 'GET', '/malzeme-alternatifleri/ortak-kartlar')).kartlar.find((x) => x.id === o.id)?.surum, 2);
  });

  test('OAK-3: bağlama denetimleri: aynı malzemeye ikinci bağ, eski malzeme sürümü ve aralık dışı malzeme hiçbirini bağlamaz', async () => {
    const m50 = await kartAc(mil('304', 50));
    const m60 = await kartAc(mil('304', 60));
    const o = await tamam<OrtakKartKaydetCevabi>(yonetici, 'POST', KAYDET, ortakGovdesi({ ad: 'ORN Bağlama denetimi',
      nitelikler: [{ nitelik: 'd', kip: 'aralik', degerler: null, alt: 45, ust: 55 }] }));
    const r = await ret(400, 'DOGRULAMA', yonetici, 'POST', bagla(o.id), { surum: 1, hedefler: [await hedef(m50), await hedef(m60)], genisOnay: false });
    assert.equal(r.alan, 'hedefler');
    assert.deepEqual((await bolum(m50)).setler, [], 'biri tutmazsa hiçbiri bağlanmaz');
    await ret(409, 'CAKISMA', yonetici, 'POST', bagla(o.id), { surum: 1, hedefler: [{ no: m50, surum: 99 }], genisOnay: false });
    await ret(409, 'CAKISMA', yonetici, 'POST', bagla(o.id), { surum: 7, hedefler: [await hedef(m50)], genisOnay: false });
    await tamam(yonetici, 'POST', bagla(o.id), { surum: 1, hedefler: [await hedef(m50)], genisOnay: false });
    assert.equal((await ret(409, 'CAKISMA', yonetici, 'POST', bagla(o.id), { surum: 1, hedefler: [await hedef(m50)], genisOnay: false })).alan, 'hedefler');
  });

  test('OAK-4: Ayır bağı kaldırır, kart kopya kalır ve sonraki değişiklik ona geçmez; ortak kart kalkınca bağlı kartlar silinmez', async () => {
    const m70 = await kartAc(mil('304', 70));
    const m80 = await kartAc(mil('304', 80));
    const o = await tamam<OrtakKartKaydetCevabi>(yonetici, 'POST', KAYDET, ortakGovdesi({ ad: 'ORN Ayrılan ortak' }));
    await tamam(yonetici, 'POST', bagla(o.id), { surum: 1, hedefler: [await hedef(m70), await hedef(m80)], genisOnay: false });
    const s70 = (await bolum(m70)).setler[0]!;
    await ret(403, 'YETKI_YOK', okuyucu, 'POST', `/malzeme-alternatifleri/setler/${String(s70.id)}/ayir`, { surum: s70.surum });
    await ret(409, 'CAKISMA', yonetici, 'POST', `/malzeme-alternatifleri/setler/${String(s70.id)}/ayir`, { surum: s70.surum + 5 });
    await tamam(yonetici, 'POST', `/malzeme-alternatifleri/setler/${String(s70.id)}/ayir`, { surum: s70.surum });
    const ayri = (await bolum(m70)).setler[0]!;
    assert.deepEqual([ayri.ortakKart, ayri.surum, ayri.nitelikler.length], [null, s70.surum + 1, 3]);
    assert.equal((await ret(400, 'DOGRULAMA', yonetici, 'POST', `/malzeme-alternatifleri/setler/${String(s70.id)}/ayir`, { surum: ayri.surum })).alan, 'id');
    await tamam(yonetici, 'POST', KAYDET, ortakGovdesi({ ad: 'ORN Ayrılan ortak', id: o.id, surum: 1,
      nitelikler: [{ nitelik: 'kalite', degerler: ['316L'], alt: null, ust: null }] }));
    assert.equal((await bolum(m70)).setler[0]!.nitelikler.length, 3, 'ayrılan karta sonraki değişiklik geçmez');
    assert.equal((await bolum(m80)).setler[0]!.nitelikler.length, 1);
    await ret(409, 'CAKISMA', yonetici, 'POST', `/malzeme-alternatifleri/ortak-kartlar/${String(o.id)}/kaldir`, { surum: 1 });
    await tamam(yonetici, 'POST', `/malzeme-alternatifleri/ortak-kartlar/${String(o.id)}/kaldir`, { surum: 2 });
    const kalan = (await bolum(m80)).setler[0]!;
    assert.deepEqual([kalan.ortakKart, kalan.nitelikler.map((n) => n.nitelik)], [null, ['kalite']]);
    assert.equal((await tamam<OrtakKartlarCevabi>(okuyucu, 'GET', '/malzeme-alternatifleri/ortak-kartlar')).kartlar.some((x) => x.id === o.id), false);
    // Geçmiş: ortak kartın eklenmesi ve silinmesi, nitelik değişikliği ve bağlı setin ayrılması defterde (yalnız sürüm artışı satır yazmaz).
    assert.deepEqual((await defter('malzeme_ortak_alternatif_karti', { id: o.id })).map((d) => d.islem), ['ekle', 'sil']);
    assert.ok((await defter('malzeme_ortak_alternatif_karti_niteligi', { kart_id: o.id })).some((d) => d.islem === 'sil'));
    assert.ok((await defter('malzeme_alternatif_seti', { ana_no: m80 })).some((d) => d.islem === 'guncelle'));
  });

  test('OAK-5 (Risk N4): bağla yalnız aktif hammaddeyi kabul eder; pasif kart API ile de bağlanmaz ve hiçbiri yazılmaz', async () => {
    const aktif = await kartAc(mil('304', 90));
    const pasif = await kartAc(mil('304', 91), 'pasif');
    const o = await tamam<OrtakKartKaydetCevabi>(yonetici, 'POST', KAYDET, ortakGovdesi({ ad: 'ORN Pasif denetimi' }));
    const r = await ret(400, 'DOGRULAMA', yonetici, 'POST', bagla(o.id), { surum: 1, hedefler: [await hedef(aktif), await hedef(pasif)], genisOnay: false });
    assert.deepEqual([r.alan, /aktif hammadde/.test(r.mesaj ?? '')], ['hedefler', true]);
    assert.deepEqual((await bolum(aktif)).setler, []);
  });

  test('OAK-6 (Test2 A1): eşiği aşan ortak kart onaysız bağlanmaz ve değişmez (alan genisOnay); onayla yazılır', async () => {
    const nolar: number[] = [];
    for (let i = 0; i < 52; i += 1) nolar.push(await kartAc(mil('ORN-GENIS', 30 + i)));
    const govde = (ek: Record<string, unknown> = {}) => ortakGovdesi({ ad: 'ORN Geniş ortak', nitelikler: [{ nitelik: 'kalite', degerler: ['ORN-GENIS'], alt: null, ust: null }], ...ek });
    const o = await tamam<OrtakKartKaydetCevabi>(yonetici, 'POST', KAYDET, govde());
    const r = await ret(400, 'DOGRULAMA', yonetici, 'POST', bagla(o.id), { surum: 1, hedefler: [await hedef(nolar[0]!)], genisOnay: false });
    assert.equal(r.alan, 'genisOnay');
    assert.deepEqual((await bolum(nolar[0]!)).setler, []);
    await tamam(yonetici, 'POST', bagla(o.id), { surum: 1, hedefler: [await hedef(nolar[0]!)], genisOnay: true });
    assert.equal((await ret(400, 'DOGRULAMA', yonetici, 'POST', KAYDET, govde({ id: o.id, surum: 1, notu: 'ORN not' }))).alan, 'genisOnay');
    await tamam(yonetici, 'POST', KAYDET, govde({ id: o.id, surum: 1, notu: 'ORN not', genisOnay: true }));
    assert.equal((await bolum(nolar[0]!)).setler[0]!.notu, 'ORN not');
  });

  test('OAK-7 (Test2 A8, A3): tür malzeme başına: kalite muadili şartlı olan malzemede bağlı kart şartlı; hammadde dışı karta bağlanmaz', async () => {
    await tamam(yonetici, 'POST', '/malzeme-alternatifleri/kalite-muadilleri/kaydet', { kalite: 'ORN-SK1', muadil: 'ORN-SK2', tur: 'sartli', notu: null });
    const sartliOlan = await kartAc(mil('ORN-SK1', 40));
    const duz = await kartAc(mil('ORN-SK3', 40));
    const o = await tamam<OrtakKartKaydetCevabi>(yonetici, 'POST', KAYDET, ortakGovdesi({ ad: 'ORN Şartlı tür', tur: 'tam',
      nitelikler: [{ nitelik: 'kalite', degerler: ['ORN-SK2'], alt: null, ust: null }] }));
    await tamam(yonetici, 'POST', bagla(o.id), { surum: 1, hedefler: [await hedef(sartliOlan), await hedef(duz)], genisOnay: false });
    assert.deepEqual([(await bolum(sartliOlan)).setler[0]!.tur, (await bolum(duz)).setler[0]!.tur], ['sartli', 'tam']);
    const liste = (await tamam<OrtakKartlarCevabi>(okuyucu, 'GET', '/malzeme-alternatifleri/ortak-kartlar')).kartlar.find((x) => x.id === o.id)!;
    assert.deepEqual(liste.bagli.map((b) => [b.anaNo, b.tur]).sort(), [[sartliOlan, 'sartli'], [duz, 'tam']].sort());
    const yari = await kartAc(mil('ORN-SK3', 41), 'aktif', 'yarimamul');
    assert.equal((await ret(400, 'DOGRULAMA', yonetici, 'POST', bagla(o.id), { surum: 1, hedefler: [await hedef(yari)], genisOnay: false })).alan, 'hedefler');
  });

  test('OAK-8 (dilim 1b): ölçü toleransı niteliği: Bunlardan biri ve Birebir; kartın toleransı tutmazsa uymaz', async () => {
    const tolu = (grade: string, d: number, tol: string | null) => ({ ...mil(grade, d), ...(tol === null ? {} : { tol }) });
    const ana = await kartAc(tolu('ORN-T1', 100, 'h9'));
    const h11 = await kartAc(tolu('ORN-T1', 101, 'h11'));
    const h7 = await kartAc(tolu('ORN-T1', 101, 'h7'));
    const tolsuz = await kartAc(tolu('ORN-T1', 101, null));
    const h7b = await kartAc(tolu('ORN-T1', 102, 'h7'));
    const govde = (tolerans: Record<string, unknown>, ad: string) => ortakGovdesi({ ad, nitelikler: [
      { nitelik: 'kalite', kip: 'birebir', degerler: null, alt: null, ust: null },
      { nitelik: 'd', kip: 'pay', degerler: null, alt: null, ust: null, payAlt: 0, payUst: 2 }, { nitelik: 'tolerans', alt: null, ust: null, ...tolerans }] });
    const liste = await tamam<OrtakKartKaydetCevabi>(yonetici, 'POST', KAYDET, govde({ kip: null, degerler: ['h9', 'h11'] }, 'ORN Tolerans listesi'));
    await tamam(yonetici, 'POST', bagla(liste.id), { surum: 1, hedefler: [await hedef(ana)], genisOnay: false });
    const s1 = (await bolum(ana)).setler[0]!;
    assert.deepEqual(s1.uyanlar.map((u) => u.no), [h11], 'h11 listede; h7 ve toleranssız kart uymaz');
    assert.equal(s1.uyanlar.some((u) => u.no === tolsuz), false);
    assert.ok(s1.nitelikler.some((n) => n.nitelik === 'tolerans'));
    const birebir = await tamam<OrtakKartKaydetCevabi>(yonetici, 'POST', KAYDET, govde({ kip: 'birebir', degerler: null }, 'ORN Tolerans birebir'));
    await tamam(yonetici, 'POST', bagla(birebir.id), { surum: 1, hedefler: [await hedef(h7)], genisOnay: false });
    const s2 = (await bolum(h7)).setler[0]!;
    assert.deepEqual(s2.uyanlar.map((u) => u.no), [h7b], 'birebir: yalnız ana kartın toleransı (h7)');
    await ret(400, 'DOGRULAMA', yonetici, 'POST', KAYDET, govde({ kip: 'pay', degerler: null, payAlt: 0, payUst: 1 }, 'ORN Tolerans payı'));
  });

  test('OAK-9 (4280 D6b): ortak kartın koşulu bağlı setlere aynı işlemde yazılır; müşteri onayı şartı reddedilir; Ayır sonrası kopya kalır', async () => {
    const m1 = await kartAc(mil('304', 110));
    const m2 = await kartAc(mil('304', 120));
    const kosul = (operasyon: string, ek: Record<string, unknown> = {}) => ({
      kosullar: [{ tur: 'operasyon', mamulNo: null, firmaId: null, operasyon }], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null, ...ek,
    });
    const onayli = ortakGovdesi({ ad: 'ORN Koşullu ortak', kosul: kosul('ORN kaba tornalama', { onayGerekir: true }) });
    assert.equal((await ret(400, 'DOGRULAMA', yonetici, 'POST', KAYDET, onayli)).alan, 'kosul.onayGerekir');
    const o = await tamam<OrtakKartKaydetCevabi>(yonetici, 'POST', KAYDET, ortakGovdesi({
      ad: 'ORN Koşullu ortak', kosul: kosul('ORN kaba tornalama', { ekIslem: 'ORN alın tornala', bitis: '2099-12-31', miktarSiniri: 50 }),
    }));
    await tamam(yonetici, 'POST', bagla(o.id), { surum: 1, hedefler: [await hedef(m1), await hedef(m2)], genisOnay: false });
    const beklenen = (operasyon: string, ek: Record<string, unknown> = {}) => ({
      kosullar: [{ tur: 'operasyon', mamulNo: null, firmaId: null, operasyon, ad: operasyon }], ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null, ...ek,
    });
    const ilk = beklenen('ORN kaba tornalama', { ekIslem: 'ORN alın tornala', bitis: '2099-12-31', miktarSiniri: 50 });
    assert.deepEqual([(await bolum(m1)).setler[0]!.kosul, (await bolum(m2)).setler[0]!.kosul], [ilk, ilk], 'Bağla yeni setlere koşulu yazar');
    assert.deepEqual((await tamam<OrtakKartlarCevabi>(okuyucu, 'GET', '/malzeme-alternatifleri/ortak-kartlar')).kartlar.find((x) => x.id === o.id)?.kosul, ilk);
    // Koşul değişince bağlı her set aynı işlemde değişir.
    await tamam(yonetici, 'POST', KAYDET, ortakGovdesi({ ad: 'ORN Koşullu ortak', id: o.id, surum: 1, kosul: kosul('ORN taşlama') }));
    assert.deepEqual([(await bolum(m1)).setler[0]!.kosul, (await bolum(m2)).setler[0]!.kosul], [beklenen('ORN taşlama'), beklenen('ORN taşlama')]);
    // Koşulsuz gövde var olan koşulu korur.
    await tamam(yonetici, 'POST', KAYDET, ortakGovdesi({ ad: 'ORN Koşullu ortak 2', id: o.id, surum: 2 }));
    assert.deepEqual((await bolum(m2)).setler[0]!.kosul, beklenen('ORN taşlama'));
    // Ayır: koşul kopya kalır, sonraki değişiklik ona geçmez.
    const s1 = (await bolum(m1)).setler[0]!;
    await tamam(yonetici, 'POST', `/malzeme-alternatifleri/setler/${String(s1.id)}/ayir`, { surum: s1.surum });
    await tamam(yonetici, 'POST', KAYDET, ortakGovdesi({ ad: 'ORN Koşullu ortak 2', id: o.id, surum: 3, kosul: { ...kosul('x'), kosullar: [] } }));
    assert.deepEqual((await bolum(m1)).setler[0]!.kosul, beklenen('ORN taşlama'), 'ayrılan kart kendi koşulunu korur');
    assert.deepEqual((await bolum(m2)).setler[0]!.kosul.kosullar, [], 'bağlı kart koşulsuz kaldı');
  });

  test('OAK-10 (4629): liste malzemenin kendi kartını ve ortak kartı (bağlı malzemeleriyle) tek satırda verir; pasif ana kart soluk işaretlenir', async () => {
    const ana = await kartAc(mil('321', 30));
    await kartAc(mil('321', 31));
    const m1 = await kartAc(mil('321', 40));
    const m2 = await kartAc(mil('321', 50));
    const kendi = await tamam<{ id: number }>(yonetici, 'POST', '/malzeme-alternatifleri/setler/kaydet', {
      anaNo: ana, ad: 'ORN 321 kendi', tur: 'tam', kullanimYerleri: ['talep'], notu: null, genisOnay: false,
      nitelikler: [{ nitelik: 'kalite', degerler: ['321'], alt: null, ust: null }, { nitelik: 'd', kip: 'aralik', degerler: null, alt: 30, ust: 32 }],
    });
    const o = await tamam<OrtakKartKaydetCevabi>(yonetici, 'POST', KAYDET, ortakGovdesi({ ad: 'ORN 4629 ortak' }));
    await tamam(yonetici, 'POST', bagla(o.id), { surum: 1, hedefler: [await hedef(m1), await hedef(m2)], genisOnay: false });
    const bos = await tamam<OrtakKartKaydetCevabi>(yonetici, 'POST', KAYDET, ortakGovdesi({ ad: 'ORN 4629 bağsız' }));
    await ortam!.sahip.sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'iptal' WHERE no = $1", [m2]);
    const l = (await tamam<AlternatifListesiCevabi>(okuyucu, 'GET', '/malzeme-alternatifleri/liste')).alternatifler;
    const satir = (a: string) => l.find((x) => x.anahtar === a);
    assert.deepEqual(satir(`set-${String(kendi.id)}`), {
      anahtar: `set-${String(kendi.id)}`, setId: kendi.id, ortakKartId: null, ad: 'ORN 321 kendi', tur: 'tam', kullanimYerleri: ['talep'], uyanSayisi: 1,
      nitelikler: [
        { nitelik: 'kalite', kip: null, degerler: ['321'], alt: null, ust: null, payAlt: null, payUst: null },
        { nitelik: 'd', kip: 'aralik', degerler: null, alt: 30, ust: 32, payAlt: null, payUst: null },
      ],
      malzemeler: [{ no: ana, ...(await vt().tek<{ kod: string; ad: string }>("SELECT stok_kodu AS kod, kayit->'com'->>'ad' AS ad FROM malzeme_katalog_karti WHERE no = $1", [ana]))!, aktif: true }],
    });
    const ortak = satir(`ortak-${String(o.id)}`)!;
    assert.deepEqual([ortak.setId, ortak.ortakKartId, ortak.tur, ortak.malzemeler.map((x) => [x.no, x.aktif]).sort((x, y) => Number(x[0]) - Number(y[0]))],
      [null, o.id, 'ust', [[m1, true], [m2, false]]]);
    assert.equal(l.some((x) => x.setId !== null && x.malzemeler.some((m) => m.no === m1)), false, 'ortak karta bağlı set ayrı satır olmaz');
    assert.deepEqual(satir(`ortak-${String(bos.id)}`)?.malzemeler, [], 'bağsız ortak kart da listede');
  });

  test('OAK-11 (4629 D4): yeni ortak kart bağlanacak malzemelerle tek işlemde yazılır; biri tutmazsa kart da yazılmaz; düzenlemede hedef reddedilir', async () => {
    const m1 = await kartAc(mil('347', 30));
    const m2 = await kartAc(mil('347', 40));
    const sayi = async () => Number((await vt().tek<{ n: string }>('SELECT count(*) AS n FROM malzeme_ortak_alternatif_karti'))!.n);
    const once = await sayi();
    const eski = { ...(await hedef(m2)) };
    await ortam!.sahip.sorgu('UPDATE malzeme_katalog_karti SET surum = surum + 1 WHERE no = $1', [m2]);
    assert.equal((await ret(409, 'CAKISMA', yonetici, 'POST', KAYDET, { ...ortakGovdesi({ ad: 'ORN 4629 eski hedef' }), hedefler: [await hedef(m1), eski] })).ayrinti?.neden, 'eski-surum');
    assert.equal(await sayi(), once, 'bağlama reddedilince ortak kart da yazılmaz');
    assert.deepEqual([(await bolum(m1)).setler.length, (await bolum(m2)).setler.length], [0, 0]);
    const o = await tamam<OrtakKartKaydetCevabi>(yonetici, 'POST', KAYDET, { ...ortakGovdesi({ ad: 'ORN 4629 iki malzeme' }), hedefler: [await hedef(m1), await hedef(m2)] });
    assert.deepEqual(o.bagli.map((x) => x.anaNo).sort((x, y) => x - y), [m1, m2].sort((x, y) => x - y));
    assert.deepEqual([(await bolum(m1)).setler[0]?.ortakKart?.id, (await bolum(m2)).setler[0]?.ortakKart?.id], [o.id, o.id]);
    assert.equal(await sayi(), once + 1);
    await ret(400, 'DOGRULAMA', yonetici, 'POST', KAYDET, { ...ortakGovdesi({ ad: 'ORN 4629 iki malzeme', id: o.id, surum: 1 }), hedefler: [await hedef(m1)] });
  });
});
