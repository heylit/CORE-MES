import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { GrupSayilariCevabi, SuzgecDegerleriCevabi } from '#paylasilan/sozlesme/belge-listesi.ts';
import type { BelgeAyrintisi, BelgeListesiCevabi } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { defterIzleri, defterdeOlmayanlar, denetimYaz, sonDuzenlenenler, sonDuzenleyenler } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { belgeAcanlari } from '../sorgular.ts';

// 5361 tek liste: gruplar, arama, sütun süzgeçleri, değer listeleri ve sayılar. Sentetik veri, ORN- adlar.
const PAROLA = 'dogru-parola-1';
const pdf = (): Buffer => Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(2500)]);
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

interface Oturum { cerez: string; id: number; ad: string }
interface Belge { tur?: string; ad: string; kisi?: number; resimNo?: string; aktif?: boolean; kaynak?: { belge: number; kullanim: string }; bag?: (readonly [string, number])[]; revizyonlar?: ('yayinda' | 'taslak')[] }

describe('Çizim Merkezi tek liste (5361, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let acan: Oturum;
  let ikinci: Oturum;
  let ucuncu: Oturum;
  let operator: Oturum;
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const sql = <T extends object>(metin: string, p: unknown[] = []) => o().sahip.sorgu<T>(metin, p);

  async function giris(ad: string, rolKodu?: string): Promise<Oturum> {
    const kullaniciAdi = `liste-${String((sayac += 1))}`;
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== undefined) {
        const rol = async (kod: string) => (await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))?.id ?? 0;
        await rolAta(db, acan.id, yeni, await rol(rolKodu));
        await rolAl(db, acan.id, yeni, await rol('yonetici'));
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id, ad };
  }

  const gonder = async <T>(k: Oturum, yol: string, govde: unknown): Promise<T> => {
    const c = await app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: k.cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });
    assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
    return c.json<T>();
  };
  const iste = (yol: string, k: Oturum | null = acan): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'GET', url: `/api/cizimler${yol}`, ...(k ? { headers: { cookie: k.cerez } } : {}) });
  const oku = async <T>(yol: string): Promise<T> => { const c = await iste(yol); assert.equal(c.statusCode, 200, `${yol}: ${c.body}`); return c.json<T>(); };
  type Sorgu = Record<string, string>;
  const metin = (s: Sorgu) => new URLSearchParams(s).toString();
  const liste = (s: Sorgu) => oku<BelgeListesiCevabi>(`?${metin({ grup: 'tumu', ...s })}`);
  const adlari = async (s: Sorgu) => (await liste(s)).satirlar.map((b) => b.ad).sort();
  const sayilar = (s: Sorgu = {}) => oku<GrupSayilariCevabi>(`/grup-sayilari?${metin(s)}`);
  const degerler = (sutun: string, s: Sorgu = {}) => oku<SuzgecDegerleriCevabi>(`/suzgec-degerleri?${metin({ sutun, ...s })}`);
  const degerAdlari = async (sutun: string, s: Sorgu = {}) => (await degerler(sutun, s)).degerler.map((d) => [d.ad ?? d.deger, d.sayi]);

  async function dosya(k: Oturum, icerik: Buffer): Promise<string> {
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await gonder(k, `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    return ozet;
  }
  const belgeAc = async (k: Oturum, ad: string, tur = 'teknik-resim') => gonder<BelgeAyrintisi>(k, '/cizimler', { ad, tur, ozet: await dosya(k, pdf()), dosyaAdi: 'orn.pdf' });
  const revizyonEkle = async (k: Oturum, b: BelgeAyrintisi) => gonder<BelgeAyrintisi>(k, `/cizimler/${String(b.id)}/revizyon-ekle`, { ozet: await dosya(k, pdf()), dosyaAdi: 'orn.pdf', surum: b.surum });

  // Dosyasız belge: listeyi ilgilendiren satırlar doğrudan yazılır.
  async function yaz(b: Belge): Promise<number> {
    const kisi = b.kisi ?? acan.id;
    let kaynakRevizyon: number | null = null;
    if (b.kaynak) kaynakRevizyon = (await sql<{ id: number }>('SELECT id FROM belge_merkezi_revizyon WHERE belge_id = $1 ORDER BY sira LIMIT 1', [b.kaynak.belge]))[0]?.id ?? null;
    const [satir] = await sql<{ id: number }>(
      `INSERT INTO belge_merkezi_belge (ad, tur, resim_no, olusturan_id, aktif, kaynak_belge_id, kaynak_revizyon_id, kullanim) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [b.ad, b.tur ?? 'teknik-resim', b.resimNo ?? null, kisi, b.aktif ?? true, b.kaynak?.belge ?? null, kaynakRevizyon, b.kaynak?.kullanim ?? null]);
    assert.ok(satir);
    for (const [i, durum] of (b.revizyonlar ?? ['yayinda']).entries()) {
      const ozet = createHash('sha256').update(randomBytes(16)).digest('hex');
      await sql("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 10, 'pdf', $2)", [ozet, kisi]);
      await sql(
        `INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, durum, yukleyen_id, yayinlayan_id, yayinlandi)
         VALUES ($1, $2, $3, 'pdf', $4, $5, CASE WHEN $4 = 'yayinda' THEN $5::int END, CASE WHEN $4 = 'yayinda' THEN now() END)`, [satir.id, i + 1, ozet, durum, kisi]);
    }
    for (const [modul, id] of b.bag ?? []) await sql('INSERT INTO belge_merkezi_bag (belge_id, hedef_modul, hedef_id, ekleyen_id) VALUES ($1, $2, $3, $4)', [satir.id, modul, id, kisi]);
    return satir.id;
  }
  // Defterden önceki belge: açılış ve düzenleme satırı deftere düşmez.
  async function defterden_once<T>(is: () => Promise<T>): Promise<T> {
    await sql('ALTER TABLE belge_merkezi_belge DISABLE TRIGGER belge_merkezi_belge_degisiklik');
    try { return await is(); } finally { await sql('ALTER TABLE belge_merkezi_belge ENABLE TRIGGER belge_merkezi_belge_degisiklik'); }
  }
  async function kart(ad: string, onay = 'aktif'): Promise<{ no: number; kod: string }> {
    await sql("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORNL-', 0) ON CONFLICT (onek) DO NOTHING");
    const kimlik = `ornl-${String((sayac += 1))}`;
    const [k] = await sql<{ no: number; kod: string }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORNL-', $2, $3, $4, $5, $5) RETURNING no, stok_kodu AS kod`, [kimlik, sayac, onay, JSON.stringify({ id: kimlik, com: { ad } }), acan.id]);
    assert.ok(k);
    return k;
  }
  async function makine(ad: string): Promise<number> {
    const n = String((sayac += 1));
    const [m] = await sql<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id", [`ORM${n}`, `ORN merkez ${n}`]);
    const [i] = await sql<{ id: number }>('INSERT INTO istasyon (is_merkezi_id, kod, ad) VALUES ($1, $2, $3) RETURNING id', [m?.id, `ORI${n}`, ad]);
    assert.ok(i);
    return i.id;
  }

  before(async () => {
    ortam = await testVeritabaniKur('belge_merkezi_liste');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    acan = await giris('Örnek Açan');
    ikinci = await giris('Örnek İkinci');
    ucuncu = await giris('Örnek Üçüncü');
    operator = await giris('Örnek Operatör', 'operator');
  });
  after(async () => { await app.close(); await ortam?.kaldir(); });
  // Sayılar bütün listeden çıkar: her test boş listeyle başlar. Yayınlanmış revizyonu koruyan tetik yalnız bu temizlikte kapalıdır.
  beforeEach(async () => {
    await sql('ALTER TABLE belge_merkezi_revizyon DISABLE TRIGGER USER');
    await sql(`WITH g AS (DELETE FROM belge_merkezi_bag), k AS (DELETE FROM belge_merkezi_onizleme), r AS (DELETE FROM belge_merkezi_revizyon) DELETE FROM belge_merkezi_belge`);
    await sql('ALTER TABLE belge_merkezi_revizyon ENABLE TRIGGER USER');
  });

  test('CZ-42 (T7) grup türleri ayırır, arşiv ayrı; sayı o grubun satır sayısıdır; çelişen, bilinmeyen ve grupsuz süzgeç 400', async () => {
    const m = await makine('ORN Tezgah');
    for (const b of [
      { ad: 'r1' }, { ad: 'r2' }, { ad: 'm1', tur: '3b-model' }, { ad: 'm2', tur: '3b-model', bag: [['istasyonlar', m]] as const }, { ad: 'f1', tur: 'fotograf' },
      { ad: 's1', tur: 'sertifika' }, { ad: 'k1', tur: 'kroki' }, { ad: 'eski', aktif: false },
    ]) await yaz({ ...b, bag: [...(b.bag ?? [])] });
    const s = await sayilar();
    assert.deepEqual(s.gruplar, { tumu: 7, 'teknik-resim': 2, '3b-model': 2, fotograf: 1, diger: 2, arsiv: 1 });
    assert.deepEqual([s.digerler.sertifika, s.digerler.kroki, s.digerler.irsaliye, s.modeller.malzeme, s.modeller.makine], [1, 1, 0, 1, 1]);
    for (const [grup, n] of Object.entries(s.gruplar)) assert.equal((await liste({ grup })).toplam, n, grup);
    assert.deepEqual(await adlari({ grup: '3b-model', alt: 'makine' }), ['m2']);
    assert.deepEqual(await adlari({ grup: '3b-model', alt: 'malzeme' }), ['m1']);
    assert.deepEqual(await adlari({ grup: 'diger', alt: 'sertifika' }), ['s1']);
    for (const yanlis of ['grup=arsiv&arsiv=hayir', 'grup=fotograf&tur=3b-model', 'grup=3b-model&makine=evet', 'grup=tumu&kullanim=orijinal', 'grup=yok', 'turler=fotograf', 'kisiMetni=a',
      'grup=fotograf&alt=makine', 'grup=diger&alt=malzeme', 'grup=tumu&turler=film', 'grup=tumu&baglar=malzemeler', 'grup=tumu&baglar=rota:3', 'grup=tumu&kisiler=0', 'grup=tumu&revizyonDurumu=eski']) {
      assert.equal((await iste(`?${yanlis}`)).statusCode, 400, yanlis);
    }
  });

  test('CZ-44 (T1) arama bağlı malzemenin kodunu ve adını bulur: ikinci bağ, iptal kart, türevde kaynağın bağı; kart numarası ve grupsuz istek bulmaz', async () => {
    const [ilk, sonraki, iptal] = [await kart('ORN Kaplin'), await kart('ORN Flanş'), await kart('ORN Kalkmış', 'iptal')];
    const cift = await yaz({ ad: 'cift', bag: [['malzemeler', ilk.no], ['malzemeler', sonraki.no]] });
    await yaz({ ad: 'turev', kaynak: { belge: cift, kullanim: 'kalite' } });
    await yaz({ ad: 'iptalli', bag: [['malzemeler', iptal.no]] });
    await yaz({ ad: 'bagsiz', resimNo: 'ORN-R-7' });
    assert.deepEqual(await adlari({ ara: sonraki.kod }), ['cift', 'turev']);
    assert.deepEqual(await adlari({ ara: 'flans' }), ['cift', 'turev'], 'Türkçe harf ve büyük-küçük ayırmaz');
    assert.deepEqual(await adlari({ ara: `${ilk.kod} orn kap` }), ['cift', 'turev'], 'ekranda yazan "kod ad" metni');
    assert.deepEqual(await adlari({ ara: iptal.kod }), ['iptalli']);
    assert.deepEqual(await adlari({ ara: 'orn-r-7' }), ['bagsiz']);
    const s = await sayilar({ ara: sonraki.kod });
    assert.deepEqual([s.gruplar.tumu, s.gruplar['teknik-resim'], s.gruplar.fotograf], [2, 2, 0]);
    const numara = await kart('ORN Numara');
    await yaz({ ad: 'numarali', bag: [['malzemeler', numara.no]] });
    if (!numara.kod.includes(String(numara.no))) assert.deepEqual(await adlari({ ara: String(numara.no) }), []);
    assert.deepEqual((await oku<BelgeListesiCevabi>(`?ara=${sonraki.kod}`)).satirlar, [], 'grup verilmeyen istek malzemede aramaz');
  });

  test('CZ-44 (T1) deneme işaretli ve 200 eşleşmenin sonundaki kartın belgesi de bulunur', async () => {
    await sql("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORNC-', 0) ON CONFLICT (onek) DO NOTHING");
    await sql(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       SELECT 'ornc-' || i, 'mamul', 'ORNC-', i, 'aktif', jsonb_build_object('id', 'ornc-' || i, 'com', jsonb_build_object('ad', 'ORN Çokluk')), $1, $1 FROM generate_series(1, 230) i`, [acan.id]);
    const [son] = await sql<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE onek = 'ORNC-' ORDER BY stok_kodu DESC LIMIT 1");
    await sql("INSERT INTO ayarlar_deneme_isareti (tur, kimlik, isaretleyen_id) VALUES ('malzeme', $1, $2)", [son?.no, acan.id]);
    await yaz({ ad: 'sonuncu', bag: [['malzemeler', son?.no ?? 0]] });
    assert.deepEqual(await adlari({ ara: 'çokluk' }), ['sonuncu']);
  });

  test('CZ-44 (T4) grupsuz ad araması bağlı malzemeden etkilenmez: CNC Kurulum belgesini ilk sayfada bulmayı sürdürür', async () => {
    const k = await kart('ORN Tezgah 7');
    await yaz({ ad: 'ORN Tezgah 7', tur: '3b-model' });
    for (let i = 0; i < 60; i += 1) await yaz({ ad: `model ${String(i)}`, tur: '3b-model', bag: [['malzemeler', k.no]] });
    const l = await oku<BelgeListesiCevabi>(`?${metin({ ara: 'ORN Tezgah 7', tur: '3b-model' })}`);
    assert.deepEqual([l.toplam, l.satirlar.map((b) => b.ad)], [1, ['ORN Tezgah 7']]);
    assert.equal((await liste({ grup: '3b-model', ara: 'ORN Tezgah 7' })).toplam, 61);
  });

  test('CZ-46 (T2) süzgeç satırın kendisine uygulanır: yalnız türev uyarsa tek başına gelir, sayı aynı kuralla', async () => {
    const [k1, k2] = [await kart('ORN Gövde'), await kart('ORN Kapak')];
    const asil = await yaz({ ad: 'asil', bag: [['malzemeler', k1.no]] });
    await yaz({ ad: 'ayri-bagli', kaynak: { belge: asil, kullanim: 'kalite' }, bag: [['malzemeler', k2.no]] });
    await yaz({ ad: 'bagsiz-turev', kaynak: { belge: asil, kullanim: 'teklif' } });
    const dene = async (s: Sorgu, beklenen: string[]) => {
      assert.deepEqual(await adlari(s), beklenen);
      assert.equal((await sayilar(s)).gruplar.tumu, beklenen.length);
    };
    await dene({ baglar: `malzemeler:${String(k2.no)}` }, ['ayri-bagli']);
    await dene({ baglar: `malzemeler:${String(k1.no)}` }, ['asil', 'bagsiz-turev']);
    await dene({ turler: 'teknik-resim' }, ['asil']);
    await dene({ turler: 'teknik-resim:kalite,teknik-resim:teklif' }, ['ayri-bagli', 'bagsiz-turev']);
    await dene({ turler: 'degil:teknik-resim:kalite' }, ['asil', 'bagsiz-turev']);
    assert.deepEqual(await degerAdlari('tur'), [['teknik-resim', 1], ['teknik-resim:kalite', 1], ['teknik-resim:teklif', 1]]);
  });

  test('CM5 bağ süzgeci belgenin bütün bağlarına bakar: üçüncü malzeme, makine, adı yazılmayan kayıt, bağsız, metin ve "dışındakiler"', async () => {
    const [a, b, c] = [await kart('ORN Alfa'), await kart('ORN Beta'), await kart('ORN Gama')];
    const m = await makine('ORN Freze');
    await yaz({ ad: 'uclu', bag: [['malzemeler', a.no], ['malzemeler', b.no], ['malzemeler', c.no]] });
    await yaz({ ad: 'tekli', bag: [['malzemeler', a.no]] });
    await yaz({ ad: 'makineli', tur: '3b-model', bag: [['istasyonlar', m]] });
    await yaz({ ad: 'bos' });
    const kimlik = (x: { no: number }) => `malzemeler:${String(x.no)}`;
    assert.deepEqual(await adlari({ baglar: kimlik(c) }), ['uclu']);
    assert.deepEqual(await adlari({ baglar: `yok,istasyonlar:${String(m)}` }), ['bos', 'makineli']);
    assert.deepEqual(await adlari({ baglar: `degil:${kimlik(a)},yok` }), ['makineli', 'uclu'], 'başka bağı olan belge kalır');
    assert.deepEqual(await adlari({ baglar: `degil:${kimlik(a)}` }), ['bos', 'makineli', 'uclu']);
    assert.deepEqual(await adlari({ baglar: 'hic' }), []);
    assert.deepEqual(await adlari({ bagMetni: 'makine orn fr' }), ['makineli']);
    assert.deepEqual(await adlari({ bagMetni: 'bağlı değil' }), ['bos']);
    assert.deepEqual(await adlari({ bagMetni: 'orn gama' }), ['uclu']);
    const d = await degerler('malzeme', { baglar: kimlik(c) });
    assert.deepEqual(d.degerler.map((x) => [x.ad, x.sayi]), [['Bağlı değil', 1], [`${a.kod} ORN Alfa`, 2], [`${b.kod} ORN Beta`, 1], [`${c.kod} ORN Gama`, 1], ['Makine ORN Freze', 1]]);
    assert.deepEqual([d.toplam, d.fazla], [4, 0], 'toplam belge sayısıdır, değer sayılarının toplamı (6) değil');
    for (const x of d.degerler) assert.equal((await liste({ baglar: x.deger })).toplam, x.sayi, x.ad ?? '');
  });

  test('CZ-46 (T3) değer sayısı: grup, arama ve öteki süzgeç uygulanır, kendi süzgeci uygulanmaz; 100 değerden sonrası metinle bulunur, seçiliyse hep gelir', async () => {
    const kartlar = [];
    for (let i = 0; i < 103; i += 1) kartlar.push(await kart(`ORN Dizi ${String(i).padStart(3, '0')}`));
    for (const [i, k] of kartlar.entries()) await yaz({ ad: `d${String(i)}`, tur: i % 2 ? 'fotograf' : 'teknik-resim', bag: [['malzemeler', k.no]] });
    const son = kartlar.at(-1);
    assert.ok(son);
    const sonuncu = `malzemeler:${String(son.no)}`;
    const ilk = await degerler('malzeme');
    assert.deepEqual([ilk.degerler.length, ilk.fazla, ilk.toplam], [100, 3, 103]);
    assert.ok(!ilk.degerler.some((d) => d.deger === sonuncu));
    const arali = await degerler('malzeme', { bagMetni: 'dizi 102' });
    assert.deepEqual([arali.degerler.map((d) => d.deger), arali.fazla, arali.toplam], [[sonuncu], 0, 103]);
    const secili = await degerler('malzeme', { baglar: sonuncu });
    assert.deepEqual([secili.degerler.length, secili.degerler.at(-1)?.ad, secili.fazla], [101, `${son.kod} ORN Dizi 102`, 2]);
    assert.equal((await degerler('malzeme', { grup: 'fotograf' })).toplam, 51);
    assert.equal((await degerler('malzeme', { turler: 'fotograf', ara: 'd10' })).toplam, 1);
    assert.deepEqual(await degerAdlari('tur', { turler: 'fotograf', baglar: sonuncu }), [['teknik-resim', 1]]);
    assert.equal((await liste({ baglar: `degil:${String(ilk.degerler[0]?.deger)}`, sayfaBoyu: '200' })).toplam, 102, 'listede görünmeyen değerler elenmez');
  });

  test('CZ-45 (T10) kişi süzgeci açan, son düzenleyen ya da son dosyayı yükleyeni bulur; belge bir kez gelir; değer sayısı süzülünce gelen satır sayısıdır', async () => {
    const yalniz = await belgeAc(acan, 'yalniz-acan');
    const duzenli = await belgeAc(acan, 'duzenlenen');
    await gonder(ikinci, `/cizimler/${String(duzenli.id)}/guncelle`, { ad: 'duzenlenen', aciklama: 'ORN', resimNo: null, surum: duzenli.surum });
    // Açan A, ikinci revizyonu yükleyen B, sonra adı değiştiren C: üçü de satırda yazar.
    const uc = await revizyonEkle(ikinci, await belgeAc(acan, 'uc-kisi'));
    await gonder(ucuncu, `/cizimler/${String(uc.id)}/guncelle`, { ad: 'uc-kisi', aciklama: 'ORN', resimNo: null, surum: uc.surum });
    await belgeAc(ikinci, 'ikincinin');
    const kisiyle = (k: Oturum) => adlari({ kisiler: String(k.id) });
    assert.deepEqual(await kisiyle(acan), ['duzenlenen', 'uc-kisi', 'yalniz-acan']);
    assert.deepEqual(await kisiyle(ikinci), ['duzenlenen', 'ikincinin', 'uc-kisi']);
    assert.deepEqual(await kisiyle(ucuncu), ['uc-kisi']);
    assert.deepEqual(await adlari({ kisiler: `degil:${String(acan.id)},${String(ikinci.id)}` }), ['uc-kisi']);
    assert.deepEqual(await adlari({ kisiler: 'hic' }), []);
    assert.deepEqual(await adlari({ kisiMetni: 'ucuncu' }), ['uc-kisi']);
    const d = await degerler('kisi');
    assert.deepEqual([d.degerler.map((x) => [x.ad, x.sayi]), d.toplam], [[['Örnek Açan', 3], ['Örnek İkinci', 3], ['Örnek Üçüncü', 1]], 4]);
    assert.deepEqual(await degerAdlari('kisi', { kisiMetni: 'açan' }), [['Örnek Açan', 3]]);
    // İşten ayrılmış (pasif) kişi de yazar ve süzülür.
    await sql('UPDATE kisi SET aktif = false WHERE id = $1', [ucuncu.id]);
    try {
      assert.deepEqual(await kisiyle(ucuncu), ['uc-kisi']);
      assert.equal((await degerler('kisi')).degerler.length, 3);
    } finally { await sql('UPDATE kisi SET aktif = true WHERE id = $1', [ucuncu.id]); }
    assert.equal((await liste({ ara: 'yalniz' })).satirlar[0]?.id, yalniz.id);
  });

  test('CZ-43 (T8) defterden önceki belgede düzenleyen: revizyonu yükleyen ya da yayınlayan, zamanı güncellemeyle aynıysa; yoksa çizgi; kişi süzgeçte ve değer listesinde de sayılır', async () => {
    const eski = await defterden_once(async () => {
      const ikinciRev = await revizyonEkle(ikinci, await belgeAc(acan, 'ikinci-revizyon'));
      const y = await belgeAc(acan, 'yayinlanan');
      const yayin = await gonder<BelgeAyrintisi>(ucuncu, `/cizimler/${String(y.id)}/revizyonlar/${String(y.revizyonlar[0]?.id)}/yayinla`, { surum: y.surum, emirsizOnay: true });
      const adi = await revizyonEkle(ikinci, await belgeAc(acan, 'sonra-adi-degisen'));
      await gonder(acan, `/cizimler/${String(adi.id)}/guncelle`, { ad: 'sonra-adi-degisen', aciklama: 'ORN', resimNo: null, surum: adi.surum });
      const s = await revizyonEkle(ikinci, await belgeAc(acan, 'revizyonu-silinen'));
      const taslak = s.revizyonlar.find((r) => r.harf === 'B');
      await gonder(acan, `/cizimler/${String(s.id)}/revizyonlar/${String(taslak?.id)}/sil`, { surum: s.surum });
      await belgeAc(acan, 'dokunulmamis');
      const k = await kart('ORN Kartlı');
      const png = Buffer.concat([Buffer.from(PNG, 'base64'), randomBytes(8)]);
      await gonder(acan, `/cizimler/malzemeler/${String(k.no)}/belge-ekle`, { ad: 'karttan-foto', tur: 'fotograf', ozet: await dosya(acan, png), dosyaAdi: 'orn.png' });
      await gonder(acan, `/cizimler/malzemeler/${String(k.no)}/belge-ekle`, { ad: 'karttan-resim', tur: 'teknik-resim', ozet: await dosya(acan, pdf()), dosyaAdi: 'orn.pdf', emirsizOnay: true });
      return { ikinciRev, yayin };
    });
    const duzenleyen = async () => Object.fromEntries((await liste({})).satirlar.map((b) => [b.ad, b.iz?.duzenleyen?.ad ?? null]));
    assert.deepEqual(await duzenleyen(), {
      'ikinci-revizyon': 'Örnek İkinci', yayinlanan: 'Örnek Üçüncü', 'sonra-adi-degisen': null, 'revizyonu-silinen': null, dokunulmamis: null, 'karttan-foto': null, 'karttan-resim': null,
    });
    const satir = (await liste({ ara: 'ikinci-revizyon' })).satirlar[0];
    assert.equal(satir?.iz?.duzenleyen?.zaman, satir?.guncellendi);
    assert.deepEqual(await adlari({ kisiler: String(ucuncu.id) }), ['yayinlanan']);
    assert.deepEqual((await degerler('kisi')).degerler.find((d) => d.deger === String(ucuncu.id)), { deger: String(ucuncu.id), ad: 'Örnek Üçüncü', sayi: 1 });
    // Aynı anda açılıp yayınlanan belge düzenlenmiş değildir: kişi açanla aynı çıkmasa da uydurulmaz.
    const karttan = (await liste({ ara: 'karttan' })).satirlar.map((b) => b.id);
    assert.deepEqual((await belgeAcanlari(o().vt, karttan)).map((a) => a.zamandanDuzenleyenId), [null, null]);
    // Defter satırı oluşunca yalnız defter geçer; kişisi bilinmeyen değişiklikte zaman tutsa da revizyonun kişisi yazılmaz.
    await sql("UPDATE belge_merkezi_belge SET aciklama = 'ORN' WHERE id = $1", [eski.ikinciRev.id]);
    assert.equal((await duzenleyen())['ikinci-revizyon'], null);
    assert.equal((await sql<{ n: number }>("SELECT count(*)::int AS n FROM belge_merkezi_belge WHERE id = $1 AND aciklama = 'ORN'", [eski.ikinciRev.id]))[0]?.n, 1);
    const yayinlayanAyni = await defterden_once(async () => {
      const b = await belgeAc(acan, 'yalniz-yayin');
      return gonder<BelgeAyrintisi>(ucuncu, `/cizimler/${String(b.id)}/revizyonlar/${String(b.revizyonlar[0]?.id)}/yayinla`, { surum: b.surum, emirsizOnay: true });
    });
    await sql("UPDATE belge_merkezi_belge SET aciklama = 'ORN' WHERE id = $1", [yayinlayanAyni.id]);
    assert.deepEqual(await adlari({ kisiler: String(ucuncu.id) }), ['yayinlanan']);
    assert.equal((await degerler('kisi')).degerler.find((d) => d.deger === String(ucuncu.id))?.sayi, 1);
    await gonder(ikinci, `/cizimler/${String(eski.yayin.id)}/guncelle`, { ad: 'yayinlanan', aciklama: 'ORN', resimNo: null, surum: eski.yayin.surum });
    assert.equal((await duzenleyen()).yayinlanan, 'Örnek İkinci');
    assert.deepEqual(await adlari({ kisiler: String(ucuncu.id) }), []);
    assert.ok(!(await degerler('kisi')).degerler.some((d) => d.deger === String(ucuncu.id)));
  });

  test('CZ-43 (T9) zaman veritabanı duyarlığında karşılaştırılır: bir mikrosaniye sonra değişen belge o revizyonun sayılmaz', async () => {
    const id = await defterden_once(async () => {
      const b = await revizyonEkle(ikinci, await belgeAc(acan, 'yakin'));
      await sql("UPDATE belge_merkezi_belge SET guncellendi = guncellendi + interval '1 microsecond' WHERE id = $1", [b.id]);
      return b.id;
    });
    const iz = async () => (await liste({})).satirlar.find((b) => b.id === id)?.iz?.duzenleyen ?? null;
    assert.equal(await iz(), null);
    assert.deepEqual(await adlari({ kisiler: String(ikinci.id) }), ['yakin'], 'yalnız dosyayı yükleyen olarak');
    await defterden_once(() => sql("UPDATE belge_merkezi_belge SET guncellendi = guncellendi - interval '1 microsecond' WHERE id = $1", [id]));
    assert.equal((await iz())?.ad, 'Örnek İkinci');
  });

  test('CZ-45 kişiden aranan ve toplu okunan düzenleyen, listenin defter iziyle aynıdır (Risk K1)', async () => {
    const kisiler = [acan, ikinci, ucuncu];
    for (let i = 0; i < 9; i += 1) {
      let b = await belgeAc(kisiler[i % 3] ?? acan, `iz ${String(i)}`);
      for (let j = 0; j < i % 4; j += 1) b = await gonder(kisiler[(i + j) % 3] ?? acan, `/cizimler/${String(b.id)}/guncelle`, { ad: b.ad, aciklama: `ORN ${String(j)}`, resimNo: null, surum: b.surum });
    }
    const deftersiz = await defterden_once(() => yaz({ ad: 'deftersiz' }));
    const idler = (await sql<{ id: number }>('SELECT id FROM belge_merkezi_belge ORDER BY id')).map((x) => x.id);
    const TABLO = 'belge_merkezi_belge';
    const izler = await defterIzleri(o().vt, TABLO, idler.map((id) => ({ id })));
    const beklenen = (k: Oturum) => idler.filter((_, i) => izler[i]?.duzenleyenId === k.id);
    for (const k of kisiler) {
      assert.ok(beklenen(k).length > 0);
      assert.deepEqual((await sonDuzenlenenler(o().vt, TABLO, [k.id])).map((a) => Number(a.id)).filter((id) => idler.includes(id)).sort((a, z) => a - z), beklenen(k), k.ad);
    }
    const toplu = new Map((await sonDuzenleyenler(o().vt, TABLO)).map((d) => [Number(d.anahtar.id), d.duzenleyenId]));
    for (const [i, id] of idler.entries()) assert.equal(toplu.get(id) ?? null, izler[i]?.duzenleyenId ?? null);
    assert.deepEqual(await defterdeOlmayanlar(o().vt, TABLO, idler.map((id) => ({ id }))), [{ id: deftersiz }]);
    assert.deepEqual([await sonDuzenlenenler(o().vt, TABLO, []), await defterdeOlmayanlar(o().vt, TABLO, [])], [[], []]);
  });

  test('revizyon süzgeci ekrandaki rozetle aynı ayrımı yapar: yalnız taslak, yayında, yayında ve yeni taslak', async () => {
    await yaz({ ad: 't', revizyonlar: ['taslak'] });
    await yaz({ ad: 'y', revizyonlar: ['yayinda'] });
    await yaz({ ad: 'yt', revizyonlar: ['yayinda', 'taslak'] });
    assert.deepEqual(await degerAdlari('revizyon'), [['taslak', 1], ['yayinda', 1], ['yayinda-taslak', 1]]);
    assert.deepEqual(await adlari({ revizyonDurumu: 'taslak' }), ['t']);
    assert.deepEqual(await adlari({ revizyonDurumu: 'yayinda-taslak' }), ['yt']);
    assert.deepEqual(await adlari({ revizyonDurumu: 'degil:yayinda' }), ['t', 'yt']);
  });

  test('CM8 (T14) süzgeç ve sıralama bütün listededir: ikinci sayfanın belgesi bulunur, sayfalar arasında satır yinelenmez ve atlanmaz', async () => {
    const k = await kart('ORN Sayfalı');
    const asil = await yaz({ ad: 'belge 000', bag: [['malzemeler', k.no]] });
    for (let i = 1; i < 60; i += 1) await yaz({ ad: `belge ${String(i).padStart(3, '0')}`, bag: [['malzemeler', k.no]] });
    await yaz({ ad: 'a turevi', kaynak: { belge: asil, kullanim: 'kalite' } });
    const s = { baglar: `malzemeler:${String(k.no)}`, sirala: 'ad', sayfaBoyu: '25' };
    const okunan = [];
    for (const sayfa of ['1', '2', '3']) okunan.push(...(await liste({ ...s, sayfa })).satirlar.map((b) => b.ad));
    assert.equal(okunan.length, 61);
    assert.equal(new Set(okunan).size, 61);
    assert.deepEqual(okunan.slice(0, 3), ['belge 000', 'a turevi', 'belge 001'], 'türev orijinalinin altında');
    assert.deepEqual(await adlari({ ara: 'belge 059' }), ['belge 059']);
  });

  test('CM11 (T15) liste, sayılar ve değer listesi aynı okuma yetkisini ister: yetkisiz 403, oturumsuz 401', async () => {
    for (const yol of ['?grup=tumu', '/grup-sayilari', '/suzgec-degerleri?sutun=kisi']) {
      assert.equal((await iste(yol, operator)).statusCode, 403, yol);
      assert.equal((await iste(yol, null)).statusCode, 401, yol);
    }
  });
});
