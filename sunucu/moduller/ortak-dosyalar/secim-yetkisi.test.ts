import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc, testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { DosyaListesiCevabi, Klasor, OrtakDosya, SecimCevabi, YetkiCevabi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kayitKlasoruAc, kokAc } from './kayit-klasorleri.ts';
import { ILETILER, musteriProjeSecebilir } from './kurallar.ts';

// 5357: seçim listeleri ve yükleme, projeleri okuma işlemine uyar (OD-40); sayfa göçü (OD-41). Firma ve proje satırları ORN- uydurma verisidir.
const PAROLA = 'dogru-parola-1';
interface Oturum { cerez: string; id: number }

// Beklenen iki liste elle yazılıdır: matristen türetilseydi matris kayınca test de kayardı.
const SECER = [
  'cam', 'depo', 'genel_mudur', 'genel_mudur_yardimcisi', 'kalite', 'mudur', 'muhasebe_finans', 'planlama_muduru', 'planlama_proje', 'proses_muhendisi',
  'satin_alma', 'satin_alma_muduru', 'satis', 'sevkiyat', 'uretim_muduru',
] as const;
const SECMEZ = ['bakim', 'guvenlik_gorevlisi', 'idari_isler', 'insan_kaynaklari', 'markalama_gorevlisi', 'operator', 'takimhane_operatoru', 'vardiya_sorumlusu'] as const;

test('OD-40 seçim, projeleri okuma işlemine bağlıdır', () => {
  assert.equal(musteriProjeSecebilir({ islemler: ['sayfa.ortak-dosyalar', 'projeler.oku'] }), true);
  assert.equal(musteriProjeSecebilir({ islemler: ['sayfa.ortak-dosyalar', 'sayfa.projeler'] }), false);
});

describe('seçim uçları ve yükleme işlem listesine uyar (OD-40; gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Oturum;
  let sayac = 0;
  let klasor: Klasor;
  let gizli: Klasor;
  let musteri = 0;
  let tedarikci = 0;
  let proje = 0;
  const rolId = new Map<string, number>();

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const gonder = (o: Oturum, yol: string, govde: unknown = {}): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: o.cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });
  const oku = (o: Oturum, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: o.cerez } });
  async function girisYap(...roller: string[]): Promise<Oturum> {
    const kullaniciAdi = `secim-${(sayac += 1)}`;
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      for (const r of roller) await rolAta(db, yonetici.id, yeni, rolId.get(r) ?? 0);
      await rolAl(db, yonetici.id, yeni, rolId.get('yonetici') ?? 0);
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }
  async function rolAc(kod: string, islemler: readonly string[]): Promise<void> {
    const r = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [kod]);
    await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest($2::text[])', [r!.id, islemler]);
    rolId.set(kod, r!.id);
  }
  async function klasorAc(ad: string): Promise<Klasor> {
    const c = await gonder(yonetici, '/ortak-dosyalar/klasorler', { ustId: null, ad });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<Klasor>();
  }
  async function yetkiVer(klasorId: number, roller: readonly string[]): Promise<void> {
    const once = (await oku(yonetici, `/ortak-dosyalar/klasorler/${klasorId}/yetki`)).json<YetkiCevabi>();
    const c = await gonder(yonetici, `/ortak-dosyalar/klasorler/${klasorId}/yetki`, {
      surum: once.surum, ozelYetki: true, satirlar: roller.map((r) => ({ rolId: rolId.get(r) ?? 0, duzey: 'ekler' })),
    });
    assert.equal(c.statusCode, 200, c.body);
  }
  async function yukle(o: Oturum, klasorId: number, ad: string, ek: Record<string, unknown> = {}): Promise<LightMyRequestResponse> {
    const icerik = Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(600)]);
    const ozet = createHash('sha256').update(icerik).digest('hex');
    const p = await app.inject({
      method: 'POST', url: `/api/dosyalar/${ozet}/parca`, payload: { sira: 0, toplam: 1, veri: icerik.toString('base64') }, headers: { cookie: o.cerez },
    });
    assert.equal(p.statusCode, 200, p.body);
    return gonder(o, `/ortak-dosyalar/klasorler/${klasorId}/yukle`, { ad, ozet, ...ek });
  }
  const UCLAR = ['/ortak-dosyalar/secim/musteriler?q=ORN', '/ortak-dosyalar/secim/projeler?q=ORN'] as const;
  const durumlar = async (o: Oturum): Promise<number[]> => (await Promise.all(UCLAR.map((u) => oku(o, u)))).map((c) => c.statusCode);

  before(async () => {
    ortam = await testVeritabaniKur('ortak_dosyalar_secim');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    for (const r of await vt().sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')) rolId.set(r.kod, r.id);
    const ilkId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'secim-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'secim-yonetici', parola: PAROLA } });
    yonetici = { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id: ilkId };
    const firma = async (ad: string, tur: string) =>
      (await vt().tek<{ id: number }>('INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, $2, $3) RETURNING id', [ad, tur, ilkId]))!.id;
    musteri = await firma('ORN Musteri A', 'musteri');
    tedarikci = await firma('ORN Tedarik', 'tedarikci');
    proje = (await vt().tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $2, $3, $4) RETURNING id', ['ORN.PRJ1', 'Deneme proje', musteri, ilkId]))!.id;
    klasor = await klasorAc('Teknik');
    gizli = await klasorAc('Yönetim');
    await yetkiVer(klasor.id, ['vardiya_sorumlusu', 'kalite']);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yerleşik 23 rol ve yönetici: listedeki seçer, ötekiler 403 alır ve cevapta kayıt adı yoktur', async () => {
    const roller = [...rolId.keys()].filter((k) => k !== 'yonetici').sort();
    assert.deepEqual([...SECER, ...SECMEZ].sort(), roller, 'her yerleşik rol iki listeden birindedir');
    for (const kod of SECER) assert.deepEqual(await durumlar(await girisYap(kod)), [200, 200], kod);
    for (const kod of SECMEZ) {
      const o = await girisYap(kod);
      for (const uc of UCLAR) {
        const c = await oku(o, uc);
        assert.equal(c.statusCode, 403, `${kod} ${uc}`);
        assert.doesNotMatch(c.body, /ORN/);
      }
    }
    assert.deepEqual((await oku(yonetici, UCLAR[0])).json<SecimCevabi>().sonuclar.map((x) => x.ad), ['ORN Musteri A']);
  });

  test('iki rollü kişi rollerinden biriyle seçer; özel rol yalnız işlem verilince seçer; sayfa işlemi olmayan seçmez', async () => {
    await rolAc('deneme_islemli', ['sayfa.ortak-dosyalar', 'projeler.oku']);
    await rolAc('deneme_islemsiz', ['sayfa.ortak-dosyalar']);
    await rolAc('deneme_sayfasiz', ['projeler.oku']);
    assert.deepEqual(await durumlar(await girisYap('operator', 'kalite')), [200, 200]);
    assert.deepEqual(await durumlar(await girisYap('deneme_islemli')), [200, 200]);
    assert.deepEqual(await durumlar(await girisYap('deneme_islemsiz')), [403, 403]);
    assert.deepEqual(await durumlar(await girisYap('deneme_sayfasiz')), [403, 403]);
  });

  test('yüklemede seçim: işlemi olmayana kimlik ne olursa olsun aynı cevap, dosya açılmaz; seçimsiz yükleme geçer', async () => {
    const o = await girisYap('vardiya_sorumlusu');
    const cevaplar = [];
    for (const ek of [{ firmaId: musteri }, { firmaId: 999_999 }, { firmaId: tedarikci }, { projeId: proje }, { projeId: 999_999 }, { firmaId: tedarikci, projeId: proje }]) {
      const c = await yukle(o, klasor.id, 'ORN-secim.pdf', ek);
      cevaplar.push([c.statusCode, c.json<{ kod: string }>().kod, c.json<{ mesaj: string }>().mesaj]);
    }
    assert.deepEqual(new Set(cevaplar.map((c) => JSON.stringify(c))).size, 1, JSON.stringify(cevaplar));
    assert.deepEqual([cevaplar[0]?.[0], cevaplar[0]?.[2]], [403, ILETILER.secimYetkisiYok]);
    assert.equal((await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM ortak_dosyalar_dosya WHERE ad = 'ORN-secim.pdf'"))?.n, 0);
    const bos = await yukle(o, klasor.id, 'ORN-secim.pdf', { firmaId: null, projeId: null });
    assert.equal(bos.statusCode, 200, bos.body);
    assert.deepEqual([bos.json<OrtakDosya>().firma, bos.json<OrtakDosya>().proje], [null, null]);
    // Yeni sürümde seçim zaten yazılmaz; cevap yine aynıdır ve sürüm eklenmez.
    assert.equal((await yukle(o, klasor.id, 'ORN-secim.pdf', { firmaId: musteri })).statusCode, 403);
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM ortak_dosyalar_surum WHERE dosya_id = $1', [bos.json<OrtakDosya>().id]))?.n, 1);
    const kalite = await yukle(await girisYap('kalite'), klasor.id, 'ORN-secili.pdf', { firmaId: musteri, projeId: proje });
    assert.deepEqual([kalite.statusCode, kalite.json<OrtakDosya>().firma?.id, kalite.json<OrtakDosya>().proje?.id], [200, musteri, proje]);
  });

  test('kayda bağlı klasörde ret yoktur: müşteri ve proje klasörden yazılır, gönderilen kullanılmaz', async () => {
    const kok = await vt().tx((db) => kokAc(db, { id: yonetici.id, islemler: [] } as never));
    assert.ok(kok.kok);
    const z = { tur: 'proje' as const, firma: { id: musteri, kod: null, ad: 'ORN Musteri A' }, siparis: null, proje: { id: proje, kod: 'ORN.PRJ1', ad: 'Deneme proje' } };
    assert.ok((await vt().tx((db) => kayitKlasoruAc(db, yonetici.id, z))).tamam);
    const pk = await vt().tek<{ id: number }>("SELECT id FROM ortak_dosyalar_klasor WHERE kaynak_tur = 'proje' AND kaynak_id = $1", [proje]);
    // Klasör ancak bütün üstleri görünürse görünür; satır köke yazılır, alttakiler onu alır.
    await yetkiVer(kok.kok.id, ['vardiya_sorumlusu']);
    const y = await yukle(await girisYap('vardiya_sorumlusu'), pk!.id, 'ORN-kayitli.pdf', { firmaId: tedarikci });
    assert.equal(y.statusCode, 200, y.body);
    assert.deepEqual([y.json<OrtakDosya>().firma?.id, y.json<OrtakDosya>().proje?.id], [musteri, proje]);
  });

  test('öteki okuma yolları: süzgeç yalnız görünen klasörün satırını verir, kayıt seçicisi türün kendi işlemini ister', async () => {
    assert.equal((await yukle(yonetici, gizli.id, 'ORN-gizli.pdf', { firmaId: musteri })).statusCode, 200);
    const o = await girisYap('vardiya_sorumlusu');
    const son = (await oku(o, `/ortak-dosyalar/son-eklenenler?firmaId=${musteri}`)).json<DosyaListesiCevabi>().dosyalar;
    assert.ok(son.some((d) => d.ad === 'ORN-secili.pdf'));
    assert.equal(son.some((d) => d.ad === 'ORN-gizli.pdf'), false);
    const kayit = await oku(o, '/ortak-dosyalar/secim/kayit/proje?q=ORN');
    assert.doesNotMatch(kayit.body, /ORN\.PRJ1/);
  });
});

describe('sayfa göçü (OD-41; gerçek PostgreSQL, göçten önceki şema)', () => {
  const KLASOR = fileURLToPath(new URL('../../gocler/', import.meta.url));
  const SONEK = '_kisiler_operator_ortak_dosyalar.sql';
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  let goc = '';
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı kurulmadı.'); return ortam.vt; };
  const satirlar = async (): Promise<string[]> =>
    (await vt().sorgu<{ s: string }>("SELECT r.kod || ' ' || i.islem AS s FROM rol_islemi i JOIN rol r ON r.id = i.rol_id")).map((x) => x.s).sort();

  before(async () => {
    ortam = await testSemasiAc('odgoc');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-odgoc-'));
    const hepsi = (await readdir(KLASOR)).filter((ad) => ad.endsWith('.sql')).sort();
    goc = hepsi.find((ad) => ad.endsWith(SONEK)) ?? '';
    assert.ok(goc, 'göç bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(KLASOR, ad), join(klasor, ad));
    await gocleriUygula(ortam.ayar, klasor, { sema: ortam.sema });
  });
  after(async () => { await ortam?.kaldir(); if (klasor) await rm(klasor, { recursive: true, force: true }); });

  test('yalnız kodu eşleşen rolün tek satırı kalkar; satır yokken de hatasız geçer', async () => {
    // Aynı adı taşıyan özel rol koda göre ayrılır.
    const ozel = await vt().tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('deneme_adas', 'Operatör 2') RETURNING id");
    await vt().sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.ortak-dosyalar')", [ozel!.id]);
    const once = await satirlar();
    assert.ok(once.includes('operator sayfa.ortak-dosyalar'));
    await copyFile(join(KLASOR, goc), join(klasor, goc));
    await gocleriUygula(ortam!.ayar, klasor, { sema: ortam!.sema });
    const sonra = await satirlar();
    assert.deepEqual(sonra, once.filter((s) => s !== 'operator sayfa.ortak-dosyalar'));
    await copyFile(join(KLASOR, goc), join(klasor, `99999999999999${SONEK}`));
    await gocleriUygula(ortam!.ayar, klasor, { sema: ortam!.sema });
    assert.deepEqual(await satirlar(), sonra);
  });
});
