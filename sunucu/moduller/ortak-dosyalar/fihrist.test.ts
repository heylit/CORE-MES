import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { FIHRIST_DOSYA_SINIRI, FIHRIST_KELIME_ILETISI, FIHRIST_KLASOR_DOSYA_SINIRI } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import type { FihristCevabi, FihristDosyalarCevabi, FihristListeCevabi, Klasor, YetkiCevabi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { adAnahtari } from './kurallar.ts';

// Fihrist (kart 5362): üç okuma ucu yalnız kişinin gördüğü klasörlerden sayar, arar ve sayfalar. Adlar sentetiktir.
const PAROLA = 'dogru-parola-1';
const UCLAR = ['/ortak-dosyalar/fihrist', '/ortak-dosyalar/fihrist/dosyalar?klasorler=1', '/ortak-dosyalar/fihrist/liste'];
type Duzeyler = Record<string, 'gorur' | 'ekler' | 'yonetir'>;

describe('ortak dosyalar fihristi (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId: number;
  let yonetici: string;
  let kalite: string;
  let operator: string;
  let sayfasiz: string;
  const rolId = new Map<string, number>();
  let sayac = 0;
  let ortak: Klasor;
  let isik: Klasor;
  let gizli: Klasor;
  let gizliAlt: Klasor;
  let bos: Klasor;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const oku = (o: string | null, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: o === null ? {} : { cookie: o } });
  const gonder = (o: string, yol: string, govde: object): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde, headers: { cookie: o, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });
  const cevap = async <T>(o: string, yol: string): Promise<T> => {
    const c = await oku(o, yol);
    assert.equal(c.statusCode, 200, `${yol} ${c.body}`);
    return c.json<T>();
  };
  const sorgu = (p: Record<string, string>): string => new URLSearchParams(p).toString();
  const agac = (o: string, p: Record<string, string> = {}): Promise<FihristCevabi> => cevap(o, `/ortak-dosyalar/fihrist?${sorgu(p)}`);
  const dallar = (o: string, klasorler: readonly (number | string)[], p: Record<string, string> = {}): Promise<FihristDosyalarCevabi> =>
    cevap(o, `/ortak-dosyalar/fihrist/dosyalar?${sorgu({ ...p, klasorler: klasorler.join(',') })}`);
  const liste = (o: string, p: Record<string, string> = {}): Promise<FihristListeCevabi> => cevap(o, `/ortak-dosyalar/fihrist/liste?${sorgu(p)}`);
  const adlar = async (o: string, p: Record<string, string>): Promise<string[]> => (await liste(o, p)).dosyalar.map((d) => d.ad).sort();

  async function rolAc(kod: string, sayfa: boolean): Promise<void> {
    const r = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [kod]);
    assert.ok(r);
    if (sayfa) await vt().sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.ortak-dosyalar')", [r.id]);
    rolId.set(kod, r.id);
  }
  async function girisYap(rolKodu: string): Promise<string> {
    const kullaniciAdi = `fihrist-${(sayac += 1)}`;
    await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAta(db, yoneticiId, yeni, rolId.get(rolKodu) ?? 0);
      await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
    });
    return giris(kullaniciAdi);
  }
  async function giris(kullaniciAdi: string): Promise<string> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function klasorAc(ustId: number | null, ad: string, duzeyler?: Duzeyler): Promise<Klasor> {
    const c = await gonder(yonetici, '/ortak-dosyalar/klasorler', { ustId, ad });
    assert.equal(c.statusCode, 200, c.body);
    const k = c.json<Klasor>();
    if (duzeyler !== undefined) await yetkiVer(k.id, duzeyler);
    return k;
  }
  async function yetkiVer(klasorId: number, duzeyler: Duzeyler): Promise<void> {
    const { surum } = await cevap<YetkiCevabi>(yonetici, `/ortak-dosyalar/klasorler/${klasorId}/yetki`);
    const c = await gonder(yonetici, `/ortak-dosyalar/klasorler/${klasorId}/yetki`, {
      surum, ozelYetki: true, satirlar: Object.entries(duzeyler).map(([kod, duzey]) => ({ rolId: rolId.get(kod) ?? 0, duzey })),
    });
    assert.equal(c.statusCode, 200, c.body);
  }
  // İçerik indirilmez, yalnız listelenir: satır doğrudan modülün tablolarına yazılır; yükleme ucu `ortak-dosyalar.test.ts`'dedir.
  async function dosyalar(klasorId: number, adListesi: readonly string[], zaman = '2026-01-10T08:00:00Z', boyut = 1000): Promise<void> {
    await vt().sorgu(
      `WITH d AS (INSERT INTO ortak_dosyalar_dosya (klasor_id, ad, ad_anahtari) SELECT $1, a, k FROM unnest($2::text[], $3::text[]) AS t(a, k) RETURNING id)
       INSERT INTO ortak_dosyalar_surum (dosya_id, sira, ozet, boyut, yukleyen_kisi_id, zaman) SELECT id, 1, $4, $5, $6, $7 FROM d`,
      [klasorId, [...adListesi], adListesi.map(adAnahtari), randomBytes(32).toString('hex'), boyut, yoneticiId, zaman],
    );
  }

  before(async () => {
    ortam = await testVeritabaniKur('ortak_dosyalar_fihrist');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'fihrist-yonetici', parola: PAROLA }));
    yonetici = await giris('fihrist-yonetici');
    await rolAc('deneme_kalite', true);
    await rolAc('deneme_operator', true);
    await rolAc('deneme_sayfasiz', false);
    kalite = await girisYap('deneme_kalite');
    operator = await girisYap('deneme_operator');
    sayfasiz = await girisYap('deneme_sayfasiz');
    // Ortak (iki rol) > Işık (miras), Boş (miras), Gizli (yalnız kalite) > Açık alt (operatöre de verilmiş)
    ortak = await klasorAc(null, 'Ortak', { deneme_kalite: 'ekler', deneme_operator: 'gorur' });
    isik = await klasorAc(ortak.id, 'ORN Işık');
    bos = await klasorAc(ortak.id, 'ORN Boş klasör');
    gizli = await klasorAc(ortak.id, 'ORN Saklı', { deneme_kalite: 'gorur' });
    gizliAlt = await klasorAc(gizli.id, 'ORN Saklı alt', { deneme_operator: 'gorur', deneme_kalite: 'gorur' });
    await dosyalar(ortak.id, ['ORN duyuru.pdf'], '2026-01-10T08:00:00Z');
    await dosyalar(isik.id, ['INOX KAPAK.pdf', 'FLANŞ İÇ.STEP', 'ORN plan.xlsx', 'ORN not.txt', 'ORN sayim.csv', 'ORN sunum.pptx', 'ORN foto.JPG', 'ORN %50.pdf'], '2026-01-11T08:00:00Z');
    await dosyalar(gizli.id, ['ORN gizemli.pdf'], '2026-02-01T08:00:00Z');
    await dosyalar(gizliAlt.id, ['ORN derin.pdf'], '2026-02-02T08:00:00Z');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('OD-45 oturumsuz 401, sayfa işlemi olmayan 403: üç uç', async () => {
    for (const yol of UCLAR) {
      assert.equal((await oku(null, yol)).statusCode, 401, yol);
      assert.equal((await oku(sayfasiz, yol)).statusCode, 403, yol);
    }
  });

  test('OD-44 sayılar ve son yükleme yalnız görünen klasörlerden: görmediği alt klasör üstünün sayısını ve zamanını değiştirmez', async () => {
    const o = await agac(operator);
    const k = await agac(kalite);
    assert.deepEqual(o.klasorler.map((x) => x.id).sort((a, b) => a - b), [ortak.id, isik.id, bos.id]);
    const kok = (c: FihristCevabi) => c.klasorler.find((x) => x.id === ortak.id);
    assert.deepEqual({ ...kok(o), son: Date.parse(kok(o)?.son ?? '') }, { id: ortak.id, kendi: 1, dosya: 9, klasor: 2, son: Date.parse('2026-01-11T08:00:00Z') });
    assert.deepEqual({ ...kok(k), son: Date.parse(kok(k)?.son ?? '') }, { id: ortak.id, kendi: 1, dosya: 11, klasor: 4, son: Date.parse('2026-02-02T08:00:00Z') });
    assert.equal(o.toplam, 9);
    assert.equal(k.toplam, 11);
    assert.deepEqual(o.klasorler.find((x) => x.id === bos.id), { id: bos.id, kendi: 0, dosya: 0, klasor: 0, son: null });
    // Kapalı klasöre yeni dosya gelir: o kişide hiçbir şey değişmez.
    await dosyalar(gizli.id, ['ORN gizemli 2.pdf'], '2026-03-01T08:00:00Z');
    assert.deepEqual(await agac(operator), o);
    assert.equal((await agac(kalite)).toplam, 12);
  });

  test('OD-45 görmediği klasör ne listede ne aramada: klasör adı, dosya adı ve üstünün adı var olmayan adla aynı sonucu verir', async () => {
    assert.ok((await adlar(kalite, { ara: 'gizemli' })).length > 0);
    for (const ara of ['gizemli', 'saklı', 'derin', 'saklı derin', 'hicboyleadyok']) {
      assert.deepEqual(await agac(operator, { ara }), { klasorler: [], toplam: 0 }, ara);
      assert.deepEqual(await liste(operator, { ara }), { dosyalar: [], toplam: 0, sayfa: 1 }, ara);
    }
    assert.ok(!(await adlar(operator, {})).some((a) => /gizemli|derin/.test(a)));
  });

  test('OD-45 dal isteğinde görünmeyen, olmayan ve arşivdeki klasör aynı biçimde yoktur', async () => {
    const eski = await klasorAc(ortak.id, 'ORN Eski');
    await dosyalar(eski.id, ['ORN eski.pdf']);
    assert.ok((await agac(operator)).klasorler.some((k) => k.id === eski.id));
    await vt().sorgu('UPDATE ortak_dosyalar_klasor SET arsiv = true, arsiv_kisi_id = $2, arsiv_zamani = now() WHERE id = $1', [eski.id, yoneticiId]);
    const c = await dallar(operator, [gizli.id, gizliAlt.id, 999999, eski.id, bos.id, ortak.id]);
    assert.deepEqual(c.klasorler.map((k) => [k.id, k.dosyalar.map((d) => d.ad), k.kalan]), [[bos.id, [], 0], [ortak.id, ['ORN duyuru.pdf'], 0]]);
    assert.ok(!(await agac(operator)).klasorler.some((k) => k.id === eski.id));
    assert.deepEqual(await adlar(operator, { ara: 'eski' }), []);
  });

  test('OD-44 arşivdeki dosya sayılmaz ve listelenmez', async () => {
    const once = (await agac(operator)).toplam;
    await dosyalar(bos.id, ['ORN kalkacak.pdf']);
    assert.equal((await agac(operator)).toplam, once + 1);
    await vt().sorgu("UPDATE ortak_dosyalar_dosya SET arsiv = true, arsiv_kisi_id = $1, arsiv_zamani = now() WHERE ad = 'ORN kalkacak.pdf'", [yoneticiId]);
    assert.equal((await agac(operator)).toplam, once);
    assert.deepEqual((await dallar(operator, [bos.id])).klasorler, [{ id: bos.id, dosyalar: [], kalan: 0 }]);
    assert.deepEqual(await adlar(operator, { ara: 'kalkacak' }), []);
  });

  test('OD-45 satın alma ağacı fiyat hakkı olmayana, satırı olsa da görünmez', async () => {
    const kok = await vt().tek<{ id: number }>(
      `INSERT INTO ortak_dosyalar_klasor (ad, ad_anahtari, ozel_yetki, olusturan_kisi_id, kaynak_tur) VALUES ('Satın alma', 'satın alma', true, $1, 'satin-alma-kok') RETURNING id`,
      [yoneticiId],
    );
    assert.ok(kok);
    await vt().sorgu("INSERT INTO ortak_dosyalar_yetki (klasor_id, rol_id, duzey) VALUES ($1, $2, 'gorur')", [kok.id, rolId.get('deneme_operator')]);
    await dosyalar(kok.id, ['ORN teklif formu.pdf']);
    assert.deepEqual(await adlar(yonetici, { ara: 'teklif formu' }), ['ORN teklif formu.pdf']);
    assert.deepEqual(await agac(operator, { ara: 'teklif formu' }), { klasorler: [], toplam: 0 });
    assert.deepEqual((await dallar(operator, [kok.id])).klasorler, []);
  });

  test('OD-43 arama: Türkçe harf ve büyük-küçük farkı yok; her kelime adda ya da klasör yolunda, sırasız; % düz harftir', async () => {
    assert.deepEqual(await adlar(operator, { ara: 'inox' }), ['INOX KAPAK.pdf']);
    assert.deepEqual(await adlar(operator, { ara: 'FLANS ic' }), ['FLANŞ İÇ.STEP']);
    assert.equal((await liste(operator, { ara: 'isik' })).toplam, 8);
    assert.deepEqual(await adlar(operator, { ara: 'kapak IŞIK' }), ['INOX KAPAK.pdf']);
    assert.deepEqual(await adlar(operator, { ara: 'ortak ışık kapak' }), ['INOX KAPAK.pdf']);
    assert.deepEqual(await adlar(operator, { ara: 'kapak flanş' }), []);
    assert.deepEqual(await adlar(operator, { ara: '%' }), ['ORN %50.pdf']);
    assert.deepEqual(await adlar(operator, { ara: '_' }), []);
    assert.equal((await liste(operator, { ara: '   ' })).toplam, (await liste(operator)).toplam);
    const d = await dallar(operator, [ortak.id, isik.id], { ara: 'kapak' });
    assert.deepEqual(d.klasorler.map((k) => k.dosyalar.length), [0, 1]);
  });

  test('OD-43 dokuz kelime 400 ve nedeni yazar; sekiz kelime çalışır', async () => {
    const c = await oku(operator, `/ortak-dosyalar/fihrist?${sorgu({ ara: 'a b c d e f g h i' })}`);
    assert.equal(c.statusCode, 400);
    assert.ok(c.body.includes(FIHRIST_KELIME_ILETISI), c.body);
    assert.equal((await oku(operator, `/ortak-dosyalar/fihrist?${sorgu({ ara: 'a b c d e f g h' })}`)).statusCode, 200);
  });

  test('OD-44 adı uyan boş klasör aramada kalır; biçim seçiliyse kalmaz', async () => {
    const c = await agac(operator, { ara: 'boş' });
    assert.deepEqual(c.klasorler.map((k) => [k.id, k.dosya, k.klasor]).sort((a, b) => Number(a[0]) - Number(b[0])), [[ortak.id, 0, 1], [bos.id, 0, 0]]);
    assert.deepEqual((await agac(operator, { ara: 'boş', bicim: 'pdf' })).klasorler, []);
  });

  test('OD-42 biçim süzgeci üç uçta aynı; her dosya tek biçimdedir', async () => {
    const say = async (bicim: string) => (await agac(operator, { bicim })).toplam;
    assert.deepEqual(await adlar(operator, { bicim: 'cizim' }), ['FLANŞ İÇ.STEP']);
    assert.deepEqual(await adlar(operator, { bicim: 'resim' }), ['ORN foto.JPG']);
    assert.deepEqual(await adlar(operator, { bicim: 'ofis' }), ['ORN plan.xlsx', 'ORN sunum.pptx']);
    assert.deepEqual(await adlar(operator, { bicim: 'diger' }), ['ORN not.txt', 'ORN sayim.csv']);
    const toplam = await say('pdf') + await say('cizim') + await say('resim') + await say('ofis') + await say('diger');
    assert.equal(toplam, (await agac(operator)).toplam);
    assert.deepEqual((await dallar(operator, [isik.id], { bicim: 'resim' })).klasorler[0]?.dosyalar.map((d) => d.ad), ['ORN foto.JPG']);
    assert.equal((await oku(operator, '/ortak-dosyalar/fihrist?bicim=exe')).statusCode, 400);
  });

  test('OD-44 ağacın ve düz listenin toplamı aynı süzgeçte eşittir', async () => {
    for (const p of [{}, { ara: 'orn' }, { bicim: 'pdf' }, { ara: 'ışık', bicim: 'ofis' }] as Record<string, string>[]) {
      for (const o of [operator, kalite, yonetici]) assert.equal((await agac(o, p)).toplam, (await liste(o, p)).toplam, JSON.stringify(p));
    }
  });

  test('OD-45 cevap satırı kapalı alan listesidir: müşteri, proje ve belge bilgisi yok', async () => {
    const alanlar = ['ad', 'boyut', 'id', 'klasorId', 'surumSirasi', 'yukleyenAd', 'zaman'];
    assert.deepEqual(Object.keys((await liste(operator)).dosyalar[0] ?? {}).sort(), alanlar);
    assert.deepEqual(Object.keys((await dallar(operator, [ortak.id])).klasorler[0]?.dosyalar[0] ?? {}).sort(), alanlar);
    assert.deepEqual(Object.keys((await agac(operator)).klasorler[0] ?? {}).sort(), ['dosya', 'id', 'kendi', 'klasor', 'son']);
  });

  test('OD-46 dosya ve klasör sınırı: kesilen klasör kalanını söyler, tekrarlı kimlik bir kez okunur, 300 üstü ve bozuk kimlik 400', async () => {
    const buyuk = await klasorAc(null, 'ORN Büyük', { deneme_kalite: 'gorur' });
    const altlar: Klasor[] = [];
    for (let i = 0; i < 12; i += 1) altlar.push(await klasorAc(buyuk.id, `ORN B${i}`));
    for (const k of altlar) await dosyalar(k.id, Array.from({ length: 230 }, (_, i) => `ORN-${i + 1}.pdf`));
    const tek = (await dallar(kalite, [altlar[0]?.id ?? 0, altlar[0]?.id ?? 0])).klasorler;
    assert.equal(tek.length, 1);
    assert.equal(tek[0]?.dosyalar.length, FIHRIST_KLASOR_DOSYA_SINIRI);
    assert.equal(tek[0]?.kalan, 30);
    // Sayılı ad sayı sırasındadır: ORN-2, ORN-10'dan önce.
    assert.deepEqual(tek[0]?.dosyalar.slice(0, 3).map((d) => d.ad), ['ORN-1.pdf', 'ORN-2.pdf', 'ORN-3.pdf']);
    const hepsi = (await dallar(kalite, altlar.map((k) => k.id))).klasorler;
    assert.equal(hepsi.reduce((t, k) => t + k.dosyalar.length, 0), FIHRIST_DOSYA_SINIRI);
    assert.ok(hepsi.every((k) => k.dosyalar.length > 0 && k.dosyalar.length + k.kalan === 230));
    const cok = Array.from({ length: 301 }, (_, i) => i + 1).join(',');
    for (const k of [cok, '', 'a', '1,,2', '0', '-1']) assert.equal((await oku(kalite, `/ortak-dosyalar/fihrist/dosyalar?klasorler=${k}`)).statusCode, 400, k.slice(0, 10));
    assert.equal((await oku(kalite, `/ortak-dosyalar/fihrist/dosyalar?klasorler=${cok.slice(0, cok.lastIndexOf(','))}`)).statusCode, 200);
  });

  test('OD-47 düz liste: aynı zamanlı dosyalar sayfalar arasında bir kez görünür; boşalan sayfa sonuncuya döner', async () => {
    const p = { ara: 'zamandas' };
    const k = await klasorAc(ortak.id, 'ORN Zamandas');
    await dosyalar(k.id, Array.from({ length: 120 }, (_, i) => `ORN z${i}.pdf`), '2026-04-01T08:00:00Z');
    for (const sira of ['ad', 'boyut', 'tarih']) {
      const sayfalar = [await liste(operator, { ...p, sira, sayfa: '1' }), await liste(operator, { ...p, sira, sayfa: '2' }), await liste(operator, { ...p, sira, sayfa: '3' })];
      assert.deepEqual(sayfalar.map((s) => [s.dosyalar.length, s.toplam, s.sayfa]), [[50, 120, 1], [50, 120, 2], [20, 120, 3]], sira);
      assert.equal(new Set(sayfalar.flatMap((s) => s.dosyalar.map((d) => d.id))).size, 120, sira);
    }
    // Sıra değeri eşitken ikinci anahtar kimliktir ve seçilen yönü izler; yoksa sayfa sınırı sorgu planına kalır.
    for (const yon of ['artan', 'azalan']) {
      const idler = (await liste(operator, { ...p, sira: 'tarih', yon })).dosyalar.map((d) => d.id);
      assert.deepEqual(idler, [...idler].sort((x, y) => (yon === 'artan' ? x - y : y - x)), yon);
    }
    const son = await liste(operator, { ...p, sayfa: '9' });
    assert.deepEqual([son.sayfa, son.dosyalar.length], [3, 20]);
  });

  test('OD-47 sıra: varsayılan en yeni üstte; ad sırası Türkçedir (Ç, I, İ, Ş yerinde), boyut iki yönde', async () => {
    const k = await klasorAc(null, 'ORN Harfler', { deneme_kalite: 'gorur' });
    const harfler = ['Şerit.pdf', 'İğne.pdf', 'Civata.pdf', 'Iskarta.pdf', 'Çelik.pdf', 'Dişli.pdf', 'Somun.pdf', 'Tapa.pdf'];
    for (const [i, h] of harfler.entries()) await dosyalar(k.id, [h], `2026-05-0${i + 1}T08:00:00Z`, 1000 + i);
    const p = { ara: 'harfler' };
    const dizi = async (e: Record<string, string>) => (await liste(kalite, { ...p, ...e })).dosyalar.map((d) => d.ad);
    const turkce = ['Civata.pdf', 'Çelik.pdf', 'Dişli.pdf', 'Iskarta.pdf', 'İğne.pdf', 'Somun.pdf', 'Şerit.pdf', 'Tapa.pdf'];
    assert.deepEqual(await dizi({ sira: 'ad', yon: 'artan' }), turkce);
    assert.deepEqual((await dallar(kalite, [k.id])).klasorler[0]?.dosyalar.map((d) => d.ad), turkce);
    assert.deepEqual(await dizi({}), [...harfler].reverse());
    assert.deepEqual(await dizi({ sira: 'boyut', yon: 'artan' }), harfler);
  });

  test('OD-45 yetki kişi sayfadayken kalkar: sonraki istekte klasör üç uçta da yoktur', async () => {
    const k = await klasorAc(ortak.id, 'ORN Kalkan', { deneme_operator: 'gorur' });
    await dosyalar(k.id, ['ORN kalkan.pdf']);
    assert.equal((await liste(operator, { ara: 'kalkan' })).toplam, 1);
    await yetkiVer(k.id, { deneme_kalite: 'gorur' });
    assert.deepEqual(await agac(operator, { ara: 'kalkan' }), { klasorler: [], toplam: 0 });
    assert.deepEqual((await dallar(operator, [k.id])).klasorler, []);
    assert.equal((await liste(operator, { ara: 'kalkan' })).toplam, 0);
  });
});
