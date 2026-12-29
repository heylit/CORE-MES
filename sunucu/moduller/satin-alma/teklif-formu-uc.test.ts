import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { MalzemeSecenekleriCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import type { SatinAlmaBelgesiKagidiCevabi } from '#paylasilan/sozlesme/satin-alma-belgesi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { talepOku } from './servis.ts';
import { KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

// 4551 a: panelin metinleri talep başına kaydedilir; kâğıt, PDF ve e-posta kaydı basar. Firmalı formda son tarih teklif isteğine yazılır.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('teklif talep formu kaydı 4551 a (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', talep: '', finans: '', yazar: '' };
  const kisi: Record<string, number> = {};
  let firmaA = 0;
  let firmaB = 0;
  let KATALOG = '';

  const vt = () => ortam!.vt;
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap> =>
    app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: yontem === 'POST' ? { cookie: cerez, 'istek-kimligi': randomUUID() } : { cookie: cerez },
    });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const rol = (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    kisi[kullaniciAdi] = await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
    return giris(kullaniciAdi);
  }
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t;
    return g;
  };
  const kaydet = (cerez: string, t: Record<string, unknown> & { id: string }) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const kalem = (ad: string, miktar: string) => ({ id: randomUUID(), katalogId: KATALOG, ad, ozellik: 'ORN Ø20x1000', miktar, birim: 'adet', kategori: '' });
  const teklif = (firmaId: number, ad: string, fiyatlar: [string, string][], ek: Record<string, unknown> = {}) => ({
    id: randomUUID(), firmaId, tedarikciAdi: ad, teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '10',
    nakliye: '40', digerMasraf: '0', teslimSekli: '', nakliyeDahil: false, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
    notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: fiyatlar.map(([kalemId, birimFiyat]) => ({ kalemId, birimFiyat })), ...ek,
  });

  // Teklif A ve B firmasından istenmiş, karar A (K1 10 x 10 TL, K2 4 x 5 TL, iskonto %10, nakliye 40 TL dahil değil), müdür onaylı.
  async function onayli(ekA: Record<string, unknown> = {}): Promise<{ t: Talep; k1: string; k2: string; a: string; b: string }> {
    const g: TalepGovdesi = {
      id: randomUUID(), baslik: 'ORN belge talebi', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '10'), kalem('ORN-PUL-8', '4')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
    const [k1, k2] = t.kalemler.map((k) => k.id) as [string, string];
    const a = teklif(firmaA, 'ORN Tedarik A', [[k1, '10'], [k2, '5']], ekA);
    const b = teklif(firmaB, 'ORN Tedarik B', [[k1, '12'], [k2, '5']]);
    const istekler = [{ firmaId: firmaA, gonderim: '2026-11-01', sonTarih: '2026-11-10' }, { firmaId: firmaB, gonderim: '2026-11-01', sonTarih: null }];
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifIstekleri: istekler, teklifler: [a, b] }));
    const onayda = tamam<Talep>(await kaydet(c.sa, {
      ...govde(deg), durum: 'onayda', teklifIstekleri: istekler, teklifler: [a, b],
      karar: { mod: 'tek', teklifId: a.id, bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
    }));
    const son = tamam<Talep>(await kaydet(c.mudur, { ...govde(onayda), onaylar: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] }));
    return { t: son, k1, k2, a: a.id, b: b.id };
  }
  // Teklif istenmiş, değerlendirmede (kilitsiz) talep.
  async function istenmis(): Promise<{ t: Talep; k1: string; k2: string }> {
    const g = {
      id: randomUUID(), baslik: 'ORN form talebi', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '10'), kalem('ORN-PUL-8', '4')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
    const [k1, k2] = t.kalemler.map((k) => k.id) as [string, string];
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'teklif_isteniyor', teklifIstekleri: [{ firmaId: firmaA, gonderim: '2026-11-01', sonTarih: '2026-11-10' }] }));
    return { t: deg, k1, k2 };
  }
  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_teklif_formu');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    c.sa = await rolluKisi('satinalma', 'satin_alma');
    c.mudur = await rolluKisi('mudur', 'mudur');
    c.talep = await rolluKisi('talep', 'kalite');
    c.finans = await rolluKisi('finans', 'muhasebe_finans');
    // Satın alma yazarı ama ayar yetkisi yok (yerleşik rollerde bu ayrım yok): şartnameyi görür, değiştiremez.
    await vt().tx(async (db) => {
      const r = await db.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('gecici_sa_yazar', 'Geçici satın alma yazarı') RETURNING id");
      await db.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.satin-alma'), ($1, 'satin-alma.oku'), ($1, 'satin-alma.yaz'), ($1, 'satin-alma.fiyat-oku')", [r?.id]);
    });
    c.yazar = await rolluKisi('sayazar', 'gecici_sa_yazar');
    const firmaAc = async (ad: string, ePosta: string): Promise<number> => {
      const f = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci', ePosta })).firma;
      tamam<Tedarikci>(await istek(c.sa, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return f.id;
    };
    firmaA = await firmaAc('ORN Tedarik A', 'teklif@orn-a.example');
    firmaB = await firmaAc('ORN Tedarik B', 'teklif@orn-b.example');
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } }));
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-kartlari/sa-bp-1/kaydet', {
      kayit: { id: 'sa-bp-1', tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 }, com: { kod: 'HM-BPD-00001', ad: 'ORN çubuk', birim: 'adet' }, onay: { durum: 'aktif' } },
      ozet: { benzersiz_anahtar: 'hammadde|satin-alma|sa-bp-1', mukerrer_gerekcesi: null }, surum: null,
    }));
    const malzeme = tamam<MalzemeSecenekleriCevabi>(await istek(c.sa, 'GET', '/satin-alma-malzeme-secenekleri?ara=HM-BPD-00001')).malzemeler.find((m) => m.kod === 'HM-BPD-00001')!.no;
    KATALOG = tamam<{ id: string }>(await istek(c.sa, 'POST', '/satin-alma-katalogu/kaydet', {
      id: randomUUID(), malzemeNo: malzeme, ozellik: '', notlar: '', takmaAdlari: [], surum: null,
    })).id;
  });
  after(async () => { await ortam?.kaldir(); });

  const kagitAdresi = (t: Talep, firmaId: number | null, taslak?: unknown) =>
    `/satin-alma-talepleri/${t.id}/belgeler/teklif-talebi/kagit${firmaId === null ? '?' : `?firmaId=${String(firmaId)}&`}${taslak === undefined ? '' : `taslak=${encodeURIComponent(JSON.stringify(taslak))}`}`;
  const kagit = async (t: Talep, firmaId: number | null, taslak?: unknown) => tamam<SatinAlmaBelgesiKagidiCevabi>(await istek(c.sa, 'GET', kagitAdresi(t, firmaId, taslak)));
  const formKaydet = (cerez: string, t: Talep, g: Record<string, unknown>) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/teklif-formu`, {
    firmaId: null, formSurum: null, giris: null, kapanis: null, alt: null, genelSartlar: null, ...g,
  });
  const kayit = (t: Talep) => vt().tx((db) => db.tek<{ giris: string | null; genel_sartlar: string[] | null; genel_son_tarih: string | null; surum: number }>(
    "SELECT giris, genel_sartlar, to_char(genel_son_tarih, 'YYYY-MM-DD') AS genel_son_tarih, surum FROM satin_alma_talep_formu WHERE talep_id = $1", [t.id]));

  test('kayıt yokken kâğıt ayardaki metni basar; formSurum null, ayar metinleri cevapta', async () => {
    const { t } = await istenmis();
    const k = await kagit(t, null);
    assert.equal(k.formSurum, null);
    assert.ok(k.metinler && k.ayarMetinleri);
    assert.equal(k.metinler.giris, k.ayarMetinleri.giris);
    assert.deepEqual(k.metinler.genelSartlar, k.ayarMetinleri.genelSartlar);
  });

  test('genel form kaydı: giriş kâğıda geçer (PDF ve e-posta aynı modeli kullanır); ayarla aynı şart listesi boş saklanır; eski sürüm 409', async () => {
    const { t } = await istenmis();
    const ayar = (await kagit(t, null)).ayarMetinleri!;
    const r = tamam<{ formSurum: number }>(await formKaydet(c.sa, t, { giris: 'ORN giriş metni 4551', genelSartlar: ayar.genelSartlar, sonTarih: '2026-11-20' }));
    assert.equal(r.formSurum, 1);
    const k = await kagit(t, null);
    assert.equal(k.metinler?.giris, 'ORN giriş metni 4551');
    assert.equal(k.metinler?.sonTarih, '2026-11-20');
    assert.equal(k.formSurum, 1);
    const db = await kayit(t);
    assert.equal(db?.genel_sartlar, null);
    assert.equal(db?.genel_son_tarih, '2026-11-20');
    // Aynı eski sürümle ikinci yazma kaybolmaz: 409.
    assert.equal((await formKaydet(c.sa, t, { giris: 'ORN ikinci' })).statusCode, 409);
    // Firmalı kâğıt da talebin kaydını basar; tarihi teklif isteğinden.
    const f = await kagit(t, firmaA);
    assert.equal(f.metinler?.giris, 'ORN giriş metni 4551');
    assert.equal(f.metinler?.sonTarih, '2026-11-10');
  });

  test('Test 2: eski sürümle güncelleme 409 ve metin değişmez; ayara eşit metin NULL; sonTarih gönderilmeyen kayıt genel tarihi korur', async () => {
    const { t } = await istenmis();
    const ayar = (await kagit(t, null)).ayarMetinleri!;
    tamam(await formKaydet(c.sa, t, { giris: 'ORN ilk', sonTarih: '2026-11-21' }));
    assert.equal(tamam<{ formSurum: number }>(await formKaydet(c.sa, t, { formSurum: 1, giris: 'ORN ikinci' })).formSurum, 2);
    assert.equal((await formKaydet(c.sa, t, { formSurum: 1, giris: 'ORN üçüncü' })).statusCode, 409);
    assert.equal((await kayit(t))?.giris, 'ORN ikinci');
    assert.equal((await kayit(t))?.surum, 2);
    // sonTarih gönderilmedi: genel form tarihi korunur.
    assert.equal((await kayit(t))?.genel_son_tarih, '2026-11-21');
    tamam(await formKaydet(c.sa, t, { formSurum: 2, giris: ayar.giris }));
    assert.equal((await kayit(t))?.giris, null);
    assert.equal((await kayit(t))?.genel_son_tarih, '2026-11-21');
  });

  test('ayardaki metne dön: alan boş (NULL) yazılır, sürüm artar, iz eski metnin başını tutar', async () => {
    const { t } = await istenmis();
    tamam(await formKaydet(c.sa, t, { giris: 'ORN dönülecek metin' }));
    const r = tamam<{ formSurum: number }>(await formKaydet(c.sa, t, { formSurum: 1, giris: null }));
    assert.equal(r.formSurum, 2);
    assert.equal((await kayit(t))?.giris, null);
    const iz = await vt().tx((db) => db.tek<{ ek: string }>(
      "SELECT govde::text AS ek FROM denetim_kaydi WHERE yol LIKE '%/teklif-formu' ORDER BY id DESC LIMIT 1"));
    assert.ok(iz?.ek.includes('ORN dönülecek metin'), iz?.ek);
  });

  test('firmalı formda son tarih yalnız o firmanın teklif isteğine yazılır; genel form tarihi değişmez', async () => {
    const { t } = await istenmis();
    tamam(await formKaydet(c.sa, t, { firmaId: firmaA, sonTarih: '2026-11-25' }));
    assert.equal((await kagit(t, firmaA)).metinler?.sonTarih, '2026-11-25');
    const yeni = (await vt().tx((db) => talepOku(db, t.id)))!;
    assert.equal(yeni.teklifIstekleri.find((x) => x.firmaId === firmaA)?.sonTarih, '2026-11-25');
    assert.ok(yeni.surum > t.surum);
    assert.equal((await kayit(t))?.genel_son_tarih, null);
    // Risk notu 1: istekteki eski tarih ize girer.
    const iz = await vt().tx((db) => db.tek<{ ek: string }>("SELECT govde::text AS ek FROM denetim_kaydi WHERE yol LIKE '%/teklif-formu' ORDER BY id DESC LIMIT 1"));
    assert.ok(iz?.ek.includes('"eskiIstekSonTarih": "2026-11-10"') || iz?.ek.includes('"eskiIstekSonTarih":"2026-11-10"'), iz?.ek);
    // Teklif istenmeyen firma 404.
    assert.equal((await formKaydet(c.sa, t, { firmaId: firmaB, formSurum: 1 })).statusCode, 404);
  });

  test('taslak sorgusu kayıttan önce gelir (kaydetmeden ön izleme)', async () => {
    const { t } = await istenmis();
    tamam(await formKaydet(c.sa, t, { giris: 'ORN kayıtlı' }));
    assert.equal((await kagit(t, null, { giris: 'ORN taslak' })).metinler?.giris, 'ORN taslak');
    assert.equal((await kagit(t, null)).metinler?.giris, 'ORN kayıtlı');
  });

  test('onaydaki talepte form kilitli (422); yazma yetkisi olmayan 403; uzun metin 400', async () => {
    const { t } = await onayli();
    assert.equal((await formKaydet(c.sa, t, { giris: 'ORN' })).statusCode, 422);
    const { t: t2 } = await istenmis();
    assert.equal((await formKaydet(c.talep, t2, { giris: 'ORN' })).statusCode, 403);
    assert.equal((await formKaydet(c.sa, t2, { giris: 'x'.repeat(1001) })).statusCode, 400);
    assert.equal((await formKaydet(c.sa, t2, { genelSartlar: Array.from({ length: 11 }, (_, i) => `ORN şart ${String(i)}`) })).statusCode, 400);
  });

  test('göç kısıtları: uzun metin ve 11 şart reddedilir, geçerli satır kabul edilir', async () => {
    const { t } = await istenmis();
    const yaz = (giris: string, sartlar: string[]) => ortam!.sahip.sorgu(
      'INSERT INTO satin_alma_talep_formu (talep_id, giris, genel_sartlar, guncelleyen_kisi_id) VALUES ($1, $2, $3, $4)', [t.id, giris, sartlar, yoneticiId]);
    await assert.rejects(yaz('x'.repeat(1001), []));
    await assert.rejects(yaz('ORN', Array.from({ length: 11 }, () => 'ORN')));
    await yaz('ORN geçerli', ['ORN şart']);
    assert.equal((await kayit(t))?.surum, 1);
  });
});
