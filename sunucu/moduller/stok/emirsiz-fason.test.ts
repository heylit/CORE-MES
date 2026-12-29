import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { istekBoyutlari } from '#cekirdek/istek-olcumu.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AraCevabi, DepoCikisCevabi, DepoSevkCevabi, EmirsizFasonCevabi, EmirsizFasonSecenekleriCevabi, FasonHurdaCevabi, IslerCevabi, KaliteDurumu, MalKabulAyrintiCevabi, MalKabulCevabi, SepetCevabi, SepetTeslimEtCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { BekleyenlerCevabi, TumIslerCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { siparisNetTeslimleri } from '../satin-alma/disari.ts';
import { alimYansit, siparisKarsiligiCozucusuKaydet } from '../sevkiyat/disari.ts';
import { girisKontroluSatirlari, gonderiminSiparisKarsiligi, karantinadanBirak, lotlarinRedPaylari, partiKaliteDurumuYap } from './disari.ts';
import { acikNcrPartiCozucusuKaydet, bakiyeDegistir, hareket, karantinaSahibiCozucusuKaydet } from './servis.ts';
import { hareketYaz } from './sorgular.ts';
import { EMIRSIZ_FASON_AKISTA, EMIRSIZ_FASON_DUZELTILMEZ, EMIRSIZ_FASON_KAYNAK, EMIRSIZ_FASON_NCR, FASONA_ELLE_KAPALI, FASONDA_KAYITLI, EMIRSIZ_DONUS_BAGI_KOPMAZ, EMIRSIZ_DONUS_MIKTARI } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';
const ACILIS = 'ORN başlangıç';
interface Hata { mesaj?: string; alan?: string; ayrinti?: { kalemler?: { kalemId: number; kalan: string; birim: string | null }[] } }
interface Cevap<T = unknown> { durum: number; govde: T & Hata }
interface Parca { malzemeId: number; partiId: number | null; konumId: number }
interface Gonderim extends Parca { firmaId: number; kalemId: number; donusId: number; fasonKonumId: number }

// 4731 a: üretim emri olmayan parça Depo işleri'nden fasona gider, dönüşü listede bekler. Parça her adımda tek yerdedir: çıkış, dönüş, hurda ve
// geri almalar depo + firma toplamını korur, kaydı kapanmamış parça fason konumundan elle eksilmez. Veriler uydurmadır (ORN-).
describe('emirsiz fason gönderimi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0, depoId = 0, sayac = 0;
  const cerezler = new Map<string, string>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  async function istek<T = unknown>(yontem: 'GET' | 'POST', yol: string, govde?: unknown, ad = 'yonetici', kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik }, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as T & Hata };
  }
  const tamam = <T>(c: Cevap<T>): T & Hata => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const red = (c: Cevap, durum: number, ileti: RegExp | string): void => {
    assert.equal(c.durum, durum, JSON.stringify(c.govde));
    if (typeof ileti === 'string') assert.equal(c.govde.mesaj, ileti); else assert.match(c.govde.mesaj ?? '', ileti);
  };
  const giris = async (ad: string): Promise<void> => {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  };
  const roldekiKisi = async (rolKodu: string): Promise<string> => {
    const ad = `kisi_${rolKodu}`;
    if (cerezler.has(ad)) return ad;
    const [rol, yon] = [await tek('SELECT id FROM rol WHERE kod = $1', [rolKodu]), await tek("SELECT id FROM rol WHERE kod = 'yonetici'")];
    await o().vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: `Deneme ${rolKodu}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, yoneticiId, k, rol);
      await rolAl(db, yoneticiId, k, yon);
    });
    await giris(ad);
    return ad;
  };

  const kart = async (ek: { tur?: string; birim?: string; birimKg?: number } = {}): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, birim_agirlik_kg, hizmet_yonu)
       VALUES ($1, $2, 'ORN-', $3, 'aktif', $4, $5, $5, $6, CASE WHEN $2 = 'hizmet' THEN 'alinan' END) RETURNING no`,
      [`ornef-${String(sayac)}`, ek.tur ?? 'ticari_mal', sayac, JSON.stringify({ id: `ornef-${String(sayac)}`, com: { ad: `ORN parça ${String(sayac)}`, birim: ek.birim ?? 'adet' } }), yoneticiId, ek.birimKg ?? null]))!.no;
  };
  const firma = async (): Promise<number> => {
    sayac += 1;
    const id = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`ORN Fason ${String(sayac)}`, yoneticiId]);
    await o().sahip.sorgu("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2)", [`ORN Nokta ${String(sayac)}`, id]);
    return id;
  };
  const konum = async (tur = 'depo_zemini', firmaId: number | null = null): Promise<number> => {
    sayac += 1;
    return tek('INSERT INTO stok_konum (depo_id, kod, tur, firma_id) VALUES ($1, $2, $3, $4) RETURNING id', [depoId, `ORN-EF-${String(sayac)}`, tur, firmaId]);
  };
  const parti = async (malzemeId: number, emirId: number | null = null): Promise<number> => {
    sayac += 1;
    return tek("INSERT INTO stok_parti (malzeme_id, tedarikci_parti_no, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4, $5) RETURNING id",
      [malzemeId, emirId === null ? `ORN-P${String(sayac)}` : null, emirId, yoneticiId, `ORN-L${String(sayac)}`]);
  };
  const koy = (p: Parca, miktar: number, kaliteDurumu: KaliteDurumu = 'serbest') => o().vt.tx(async (db) => {
    await hareketYaz(db, hareket({ tur: 'sayim_fazla', malzemeId: p.malzemeId, partiId: p.partiId, partiSecimi: p.partiId === null ? null : 'kisi', hedefKonumId: p.konumId, hedefKaliteDurumu: kaliteDurumu, miktar: String(miktar), kisiId: yoneticiId, aciklama: ACILIS }));
    await bakiyeDegistir(db, { ...p, kaliteDurumu, fark: BigInt(Math.round(miktar * 1000)) });
  });
  // Depoda serbest parça: kart, parti, konum.
  const parca = async (miktar = 10, ek: { partisiz?: boolean; malzemeId?: number } = {}): Promise<Parca> => {
    const malzemeId = ek.malzemeId ?? await kart();
    const p = { malzemeId, partiId: ek.partisiz === true ? null : await parti(malzemeId), konumId: await konum() };
    await koy(p, miktar);
    return p;
  };
  const miktar = async (malzemeId: number, konumId: number): Promise<number> => Number((await o().sahip.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [malzemeId, konumId]))!.m);
  const toplam = async (malzemeId: number): Promise<number> => Number((await o().sahip.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [malzemeId]))!.m);
  const hareketSayisi = async (malzemeId: number): Promise<number> => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1 AND aciklama IS DISTINCT FROM $2', [malzemeId, ACILIS]))!.n;
  const fasonKonumu = async (firmaId: number): Promise<number> => tek("SELECT id FROM stok_konum WHERE firma_id = $1 AND tur = 'fason'", [firmaId]);
  const kalem = async (id: number): Promise<{ kabul: number; kapali: boolean; kalkti: boolean }> => {
    const k = (await o().sahip.tek<{ kabul: string | null; kapali: boolean; kalkti: boolean }>(
      'SELECT kabul_adet::text AS kabul, depo_zamani IS NOT NULL AS kapali, kaldirildi IS NOT NULL AS kalkti FROM sevkiyat_bekleyen WHERE id = $1', [id]))!;
    return { ...k, kabul: Number(k.kabul ?? '0') };
  };
  const bugun = (): string => tesisGunu(Date.now()); // saat-serbest: iş tarihi sunucunun gerçek gününe göre denetlenir
  const govde = (p: Parca, firmaId: number, m: number, ek: object = {}) => ({ malzemeId: p.malzemeId, partiId: p.partiId, konumId: p.konumId, firmaId, miktar: String(m), islem: 'ORN kaplama', tasima: 'firma', ...ek });
  const gonder = (p: Parca, firmaId: number, m = 10, ek: object = {}, ad = 'yonetici') => istek<EmirsizFasonCevabi>('POST', '/stok/emirsiz-fason', govde(p, firmaId, m, ek), ad);
  const giden = async (ek: { miktar?: number; firmaId?: number; parca?: Parca; istek?: object } = {}): Promise<Gonderim> => {
    const firmaId = ek.firmaId ?? await firma();
    const p = ek.parca ?? await parca(ek.miktar ?? 10);
    const c = tamam(await gonder(p, firmaId, ek.miktar ?? 10, ek.istek ?? {}));
    return { ...p, firmaId, kalemId: c.kalemId, donusId: c.donusKalemId, fasonKonumId: c.hareketIdler.length === 0 ? 0 : await fasonKonumu(firmaId) };
  };
  const kabulSatiri = (g: { malzemeId: number; partiId: number | null; fasonKonumId: number }, m: number, ek: object = {}, fason: object = {}) =>
    ({ malzemeId: g.malzemeId, miktar: String(m), fason: { malzemeId: g.malzemeId, konumId: g.fasonKonumId, partiId: g.partiId, ...fason }, ...(g.partiId === null ? {} : { partiId: g.partiId }), ...ek });
  const kabulEt = (satirlar: object[], ek: object = {}) => istek<MalKabulCevabi>('POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar, ...ek });
  const kabul = (g: Gonderim, m: number, ek: object = {}, fason: object = {}) => kabulEt([kabulSatiri(g, m, ek, fason)]);
  const cikis = (kalemId: number) => istek<DepoCikisCevabi>('POST', `/stok/depo-sevk/${String(kalemId)}/cikis`);
  const geriAl = (kalemId: number) => istek<DepoCikisCevabi>('POST', `/stok/depo-sevk/${String(kalemId)}/geri-al`);
  const hurda = (kalemId: number, m: number, neden = 'ORN kırıldı', ad = 'yonetici') => istek<FasonHurdaCevabi>('POST', `/stok/depo-sevk/${String(kalemId)}/hurda`, { miktar: String(m), neden }, ad);
  const hurdaGeriAl = (hareketId: number) => istek<FasonHurdaCevabi>('POST', `/stok/fason-hurda/${String(hareketId)}/geri-al`);
  const isAc = async (kalemId: number, firmaId: number, tetikle: boolean, tur: 'teslimat' | 'alim' = 'teslimat'): Promise<number> => {
    const nokta = await tek('SELECT id FROM sevkiyat_noktasi WHERE firma_id = $1', [firmaId]);
    const c = tamam(await istek<{ is: { id: number } }>('POST', `/sevkiyat/bekleyenler/${String(kalemId)}/ise-cevir`, {
      tarih: bugun(), tur, alisNoktasiId: tur === 'teslimat' ? null : nokta, birakisNoktasiId: tur === 'teslimat' ? nokta : null, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null,
      alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
    }));
    if (tetikle) tamam(await istek('POST', `/sevkiyat/isler/${String(c.is.id)}/tetikle`));
    return c.is.id;
  };
  // Araçla giden: gönderim açılır, iş tetiklenir; çıkış depoda bekler.
  const yuklenecek = async (p: Parca, firmaId: number, m = 10): Promise<number> => {
    const c = tamam(await gonder(p, firmaId, m, { tasima: 'biz' }));
    await isAc(c.kalemId, firmaId, true);
    return c.kalemId;
  };
  let talepSira = 0;
  const siparis = async (firmaId: number, uygulanan: number, m: number, birim = 'adet'): Promise<number> => {
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const s = o().sahip;
    await s.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'ORN talep', $3, $3, 'siparis_verildi')", [t, 95000 + (talepSira += 1), yoneticiId]);
    await s.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, await kart({ tur: 'hizmet', birim })]);
    await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id, uygulanan_malzeme_no) VALUES ($1, $2, 1, 'ORN kaplama', $3, $4)", [t, kl, katalog, uygulanan]);
    await s.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [firmaId]);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi, firma_id, tedarikci_adi) VALUES ($1, $2, 'TRY', current_date, $3, 'ORN Fason')", [t, tk, firmaId]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id, siparis_no) VALUES ($1, $2, $3)', [t, tk, `ORN-SIP-${String(talepSira)}`]);
    return tek('INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, $4, $5) RETURNING id', [t, tk, kl, m, birim]);
  };
  const tumIsler = async () => tamam(await istek<TumIslerCevabi>('GET', `/sevkiyat/tum-isler?baslangic=${bugun()}&bitis=${bugun()}`)).satirlar;
  const aday = async (satirId: number) => (await tumIsler()).find((s) => s.anahtar === `alim:${String(satirId)}`);
  // Kalemi dışarıdan kilitler; istekler o kilitte buluşunca bırakır, gerçekten yarışırlar.
  const yarisan = async (kalemId: number, istekler: readonly (() => Promise<Cevap>)[]): Promise<Cevap[]> => {
    let bekleyen: Promise<Cevap[]> | undefined;
    await o().sahip.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM sevkiyat_bekleyen WHERE id = $1 FOR UPDATE', [kalemId]))!;
      bekleyen = Promise.all(istekler.map((i) => i()));
      await kilitteBekleyenler(o().sahip, pid, istekler.length);
    });
    return bekleyen!;
  };
  const durumlar = (l: readonly Cevap[]): number[] => l.map((x) => x.durum).sort();

  before(async () => {
    ortam = await testVeritabaniKur('stok_emirsiz_fason');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    depoId = await tek("SELECT depo_id AS id FROM stok_konum WHERE kod = 'KABUL'");
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  test('T1 gönderme yetkisi stok.transfer taşıyan rollerdedir; elle iş formu fason türünü açmaz; aynı istek iki kez tek gönderimdir', async () => {
    const roller = (await o().sahip.sorgu<{ kod: string }>("SELECT r.kod FROM rol r JOIN rol_islemi i ON i.rol_id = r.id WHERE i.islem = 'stok.transfer' AND r.kod <> 'yonetici' ORDER BY r.kod")).map((r) => r.kod);
    assert.deepEqual(roller, ['depo', 'genel_mudur', 'genel_mudur_yardimcisi', 'mudur']);
    const firmaId = await firma();
    for (const rol of roller) tamam(await gonder(await parca(3), firmaId, 3, {}, await roldekiKisi(rol)));
    const p = await parca();
    assert.equal((await gonder(p, firmaId, 10, {}, await roldekiKisi('sevkiyat'))).durum, 403);
    const elle = await istek('POST', '/sevkiyat/tum-isler/elle', { tur: 'fason', yon: 'gidis', firmaId, aciklama: 'ORN kaplama', istenenTarih: bugun(), tasima: 'firma' });
    assert.equal(elle.durum, 400, JSON.stringify(elle.govde));
    const kimlik = randomUUID();
    const [bir, iki] = [await istek<EmirsizFasonCevabi>('POST', '/stok/emirsiz-fason', govde(p, firmaId, 10), 'yonetici', kimlik), await istek<EmirsizFasonCevabi>('POST', '/stok/emirsiz-fason', govde(p, firmaId, 10), 'yonetici', kimlik)];
    assert.equal(tamam(bir).kalemId, tamam(iki).kalemId);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM sevkiyat_bekleyen WHERE malzeme_no = $1', [p.malzemeId]))!.n, 2, 'tek gidiş, tek dönüş');
  });

  test('T2 gidiş ve dönüş birlikte açılır, dönüş günü boşken de; eksik gövde 400; tablo kısıtları yarım kaydı reddeder', async () => {
    const g = await giden({ istek: { donusTarihi: null } });
    const cift = await o().sahip.sorgu<{ yon: string; gun: string | null; cikis: number | null; gidis: number | null }>(
      'SELECT yon, istenen_tarih::text AS gun, cikis_konum_id AS cikis, gidis_bekleyen_id AS gidis FROM sevkiyat_bekleyen WHERE malzeme_no = $1 ORDER BY id', [g.malzemeId]);
    assert.deepEqual(cift, [{ yon: 'gidis', gun: bugun(), cikis: g.konumId, gidis: null }, { yon: 'gelis', gun: null, cikis: null, gidis: g.kalemId }]);
    const p = await parca();
    const firmaId = await firma();
    for (const alan of ['malzemeId', 'konumId', 'firmaId', 'miktar', 'islem']) {
      const { [alan]: _, ...eksik } = govde(p, firmaId, 10) as Record<string, unknown>;
      assert.equal((await istek('POST', '/stok/emirsiz-fason', eksik)).durum, 400, alan);
    }
    red(await gonder(p, firmaId, 10, { donusTarihi: '2020-01-01' }), 400, /Dönüş günü bugünden önce/);
    const firmasiz = await gonder(p, 999_999, 10);
    red(firmasiz, 400, 'Firma bulunamadı.');
    assert.equal(firmasiz.govde.alan, 'firmaId');
    const [gidis, donus] = [g.kalemId, g.donusId];
    const bozan = async (set: string, id: number, kisit: string) => { await assert.rejects(o().sahip.sorgu(`UPDATE sevkiyat_bekleyen SET ${set} WHERE id = $1`, [id]), new RegExp(kisit), set); };
    for (const s of ['malzeme_no = NULL', 'adet = NULL', 'cikis_konum_id = NULL']) await bozan(s, gidis, 'elle_fason_tam');
    for (const s of ['gidis_bekleyen_id = NULL', 'cikis_konum_id = 1']) await bozan(s, donus, 'elle_fason_tam');
    await bozan("elle_turu = 'tamir', gidis_bekleyen_id = NULL", donus, 'elle_fason_tam');
    await bozan("elle_turu = 'boyama'", gidis, 'sevkiyat_bekleyen_elle_');
    const kabulYaz = (ms: number | null, h: number | null, neden: string | null) => o().sahip.sorgu(
      'INSERT INTO sevkiyat_kabul (bekleyen_id, mal_kabul_satiri_id, stok_hareket_id, hurda_nedeni, adet, kisi_id) VALUES ($1, $2, $3, $4, 1, $5)', [donus, ms, h, neden, yoneticiId]);
    for (const [ms, h, n] of [[null, null, null], [null, 1, null], [null, null, 'ORN'], [null, 1, ' '], [1, 1, 'ORN'], [1, null, 'ORN']] as const) await assert.rejects(kabulYaz(ms, h, n), /sevkiyat_kabul_kaynagi/);
  });

  test('T3 firma alırsa stok hemen, biz götürürsek araç yüklenince firmanın konumuna geçer; toplam değişmez', async () => {
    const g = await giden();
    assert.deepEqual([await miktar(g.malzemeId, g.konumId), await miktar(g.malzemeId, g.fasonKonumId), await hareketSayisi(g.malzemeId)], [0, 10, 1]);
    assert.deepEqual([(await kalem(g.kalemId)).kapali, await kalem(g.donusId)], [true, { kabul: 0, kapali: false, kalkti: false }]);
    const liste = tamam(await istek<DepoSevkCevabi>('GET', '/stok/depo-sevk')).satirlar.filter((s) => s.malzemeId === g.malzemeId);
    assert.deepEqual(liste.map((s) => [s.kalemId, s.is, Number(s.adet)]), [[g.donusId, 'kabul', 10]], 'firmanın getireceği dönüş depo listesinde bekler');

    const p = await parca();
    const firmaId = await firma();
    const c = tamam(await gonder(p, firmaId, 10, { tasima: 'biz' }));
    assert.deepEqual([c.hareketIdler, await miktar(p.malzemeId, p.konumId), await hareketSayisi(p.malzemeId)], [[], 10, 0]);
    red(await cikis(c.kalemId), 409, /./);
    await isAc(c.kalemId, firmaId, true);
    assert.equal(await miktar(p.malzemeId, p.konumId), 10, 'yüklemeye dek depodadır');
    tamam(await cikis(c.kalemId));
    assert.deepEqual([await miktar(p.malzemeId, p.konumId), await miktar(p.malzemeId, await fasonKonumu(firmaId)), await toplam(p.malzemeId)], [0, 10, 10]);
  });

  test('T4 yüklemeden önce parça başka işe gittiyse çıkış reddedilir ve hiçbir şey yazılmaz', async () => {
    const firmaId = await firma();
    const emir = await emirAc(await kart(), 'planli');
    const biten = await emirAc(await kart(), 'bitti');
    const emirliKart = await kart();
    const emirli = { malzemeId: emirliKart, partiId: await parti(emirliKart, biten), konumId: await konum() };
    await koy(emirli, 10);
    const durumlarTablosu: [string, (p: Parca) => Promise<unknown>, RegExp | string, number][] = [
      ['başka işe ayrıldı', (p) => o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 4)', [p.malzemeId, emir]), /başka işe ayrılmamış 6 var; 10 fasona çıkamaz/, 409],
      ['yoldaki teslime ayrıldı', async (p) => o().sahip.sorgu(
        "INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id) VALUES ($1, $1, $2, 1, $3, $4, $5, $6)",
        [`ORN-T-${String(p.malzemeId)}`, p.malzemeId, p.partiId, p.konumId, await konum(), yoneticiId]), /9 serbest var \(1 yolda\)/, 409],
      ['kalite düştü', (p) => o().vt.tx((db) => partiKaliteDurumuYap(db, yoneticiId, { partiId: p.partiId!, hedef: 'karar_bekliyor', aciklama: 'ORN' })), /Burada 0 var/, 409],
      ['karantinaya taşındı', async (p) => tamam(await istek('POST', '/stok/tasima', { malzemeId: p.malzemeId, partiId: p.partiId, miktar: '10', kaynakKonumId: p.konumId, hedefKonumId: await konum('karantina') })), /Burada 0 var/, 409],
      ['emir yeniden açıldı', async () => o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli', baslama = NULL, bitis = NULL, saglam_adet = NULL WHERE id = $1", [biten]), EMIRSIZ_FASON_AKISTA, 400],
    ];
    for (const [ad, boz, ileti, durum] of durumlarTablosu) {
      const p = ad.startsWith('emir') ? emirli : await parca();
      const kalemId = await yuklenecek(p, firmaId);
      await boz(p);
      const once = [await hareketSayisi(p.malzemeId), await toplam(p.malzemeId)];
      const c = await cikis(kalemId);
      assert.equal(c.durum, durum, `${ad}: ${JSON.stringify(c.govde)}`);
      red(c, durum, ileti);
      assert.deepEqual([await hareketSayisi(p.malzemeId), await toplam(p.malzemeId)], once, ad);
      assert.equal((await kalem(kalemId)).kapali, false, ad);
    }
    const p = await parca();
    const kalemId = await yuklenecek(p, firmaId);
    acikNcrPartiCozucusuKaydet(async (_db, idler) => new Set(idler));
    try { red(await cikis(kalemId), 409, EMIRSIZ_FASON_NCR); } finally { acikNcrPartiCozucusuKaydet(async () => new Set()); }
    assert.equal(await hareketSayisi(p.malzemeId), 0);
    tamam(await cikis(kalemId));
    // Gidemeyecek parça için araçla gönderim de açılmaz; karantina ve firmanın konumu kaynak olmaz.
    const q = await parca(4);
    red(await gonder(q, firmaId, 5, { tasima: 'biz' }), 409, /Burada 4 var/);
    red(await gonder(q, firmaId, 5), 409, /Burada 4 var/);
    const krn = { ...q, konumId: await konum('karantina') };
    await koy(krn, 5);
    red(await gonder(krn, firmaId, 5), 409, /Karantinadaki parça/);
    red(await gonder({ ...p, konumId: await fasonKonumu(firmaId) }, firmaId, 5), 400, EMIRSIZ_FASON_KAYNAK);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM sevkiyat_bekleyen WHERE malzeme_no = $1', [q.malzemeId]))!.n, 0, 'reddedilen gönderim kalem bırakmaz');
  });

  test('T5 bitmiş emrin ürünü gider, ürünü sevk bekliyorsa uyarıyla; süren emrinki üretim akışına yönlenir', async () => {
    const firmaId = await firma();
    const malzemeId = await kart({ tur: 'mamul' });
    const [biten, suren] = [await emirAc(malzemeId, 'bitti'), await emirAc(malzemeId, 'planli')];
    // Üretim çıkışından gönderim akış ekranında da görünür; oradan düzeltilmez.
    const p = { malzemeId, partiId: await parti(malzemeId, biten), konumId: await konum('uretim_cikisi') };
    await koy(p, 10);
    const ilk = tamam(await gonder(p, firmaId, 4));
    assert.equal(ilk.uyarilar, undefined);
    red(await istek('POST', `/stok/hareketler/${String(ilk.hareketIdler[0])}/akis-duzelt`, { eylem: 'miktar', miktar: '3', neden: 'ORN' }), 409, EMIRSIZ_FASON_DUZELTILMEZ);
    await o().sahip.sorgu("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet) VALUES ('urun', 'gidis', $1, 10)", [biten]);
    assert.match(tamam(await gonder(p, firmaId, 6)).uyarilar?.join(' ') ?? '', /müşteriye sevk bekliyor/);
    const s = { malzemeId, partiId: await parti(malzemeId, suren), konumId: await konum() };
    await koy(s, 10);
    red(await gonder(s, firmaId, 4), 400, EMIRSIZ_FASON_AKISTA);
  });
  async function emirAc(malzemeId: number, durum: 'planli' | 'bitti'): Promise<number> {
    sayac += 1;
    const id = await tek("INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no) VALUES ($1, 'ORN-PRC', 'ORN parça', 10, $2, $3) RETURNING id", [`ORN-E-${String(sayac)}`, yoneticiId, malzemeId]);
    if (durum === 'bitti') await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 10 WHERE id = $1", [id]);
    return id;
  }

  test('T6 dönüş üç yoldan da kaleme düşer: Depo işleri, sipariş satırı, Fason kutusu', async () => {
    const depoIsleri = await giden();
    tamam(await kabul(depoIsleri, 6, { sevkKalemiId: depoIsleri.donusId }));
    const kutu = await giden();
    tamam(await kabul(kutu, 6));
    const p = await parca();
    const firmaId = await firma();
    const satir = await siparis(firmaId, p.malzemeId, 10);
    const siparisli = await giden({ parca: p, firmaId, istek: { siparisSatirId: satir } });
    tamam(await kabul(siparisli, 6, { siparisSatirId: satir }));
    for (const g of [depoIsleri, kutu, siparisli]) {
      assert.deepEqual([await kalem(g.donusId), await miktar(g.malzemeId, g.fasonKonumId), await toplam(g.malzemeId)], [{ kabul: 6, kapali: false, kalkti: false }, 4, 10]);
      tamam(await kabul(g, 4));
      assert.deepEqual([await kalem(g.donusId), await miktar(g.malzemeId, g.fasonKonumId), await toplam(g.malzemeId)], [{ kabul: 10, kapali: true, kalkti: false }, 0, 10]);
    }
    const teslim = await o().sahip.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM satin_alma_teslim WHERE siparis_satiri_id = $1', [satir]);
    assert.equal(Number(teslim!.m), 10, 'satır yazılmadan gelen kısım da gönderimin siparişine teslimdir');
  });

  test('T7 birden çok gönderim eşleşirse kişi seçer; başka firmanın, kartın ya da partinin gönderimi seçilemez', async () => {
    const firmaId = await firma();
    const p = await parca(20);
    const [a, b] = [await giden({ parca: p, firmaId }), await giden({ parca: p, firmaId })];
    const c = await kabul(a, 5);
    red(c, 409, /birden çok gönderimi var/);
    assert.deepEqual(c.govde.ayrinti?.kalemler?.map((k) => [k.kalemId, k.kalan, k.birim]), [[a.donusId, '10', 'adet'], [b.donusId, '10', 'adet']]);
    assert.equal(await miktar(p.malzemeId, a.fasonKonumId), 20, 'seçimsiz satır yazılmaz');
    tamam(await kabul(a, 5, { sevkKalemiId: b.donusId }));
    assert.deepEqual([(await kalem(a.donusId)).kabul, (await kalem(b.donusId)).kabul], [0, 5]);
    const baska = [await giden(), await giden({ firmaId }), await giden({ firmaId, parca: { ...p, partiId: await (async () => { const x = await parti(p.malzemeId); await koy({ ...p, partiId: x }, 10); return x; })() } })];
    for (const x of baska) red(await kabul(a, 1, { sevkKalemiId: x.donusId }), 400, /bu firmanın, malzemenin ve partinin değil/);
    red(await kabul(a, 1, { sevkKalemiId: a.kalemId }), 409, /./);
    red(await kabulEt([{ malzemeId: p.malzemeId, miktar: '1', sevkKalemiId: a.donusId }], { tur: 'diger' }), 400, /giden malzemeyi seçin/);
  });

  test('T7b gönderim sipariş satırına bağlıysa başka satırla kabul edilmez; satırsız gönderim siparişle de kapanır', async () => {
    const firmaId = await firma();
    const p = await parca(20);
    const [s1, s2] = [await siparis(firmaId, p.malzemeId, 10), await siparis(firmaId, p.malzemeId, 10)];
    const g = await giden({ parca: p, firmaId, istek: { siparisSatirId: s1 } });
    red(await kabul(g, 5, { siparisSatirId: s2 }), 400, /başka bir sipariş satırına bağlı/);
    red(await kabul(g, 5, { siparisSatirId: s2, sevkKalemiId: g.donusId }), 400, /başka bir sipariş satırına bağlı/);
    const bos = await giden({ parca: p, firmaId });
    tamam(await kabul(bos, 10, { siparisSatirId: s2 }));
    assert.deepEqual([(await kalem(bos.donusId)).kapali, (await kalem(g.donusId)).kapali], [true, false], 'siparişi uyan tek gönderim kapanır');
    red(await gonder(await parca(), await firma(), 10, { siparisSatirId: s1 }), 400, /başka bir firmanın/);
  });

  test('T8 bizim alacağımız dönüşü firma getirirse kabul geçer; alma işi kapanır', async () => {
    const g = await giden({ istek: { tasima: 'biz', donusTarihi: bugun() } });
    await isAc(g.kalemId, g.firmaId, true);
    tamam(await cikis(g.kalemId));
    const fasonKonumId = await fasonKonumu(g.firmaId);
    const once = tamam(await kabul({ ...g, fasonKonumId }, 4));
    assert.equal(once.uyarilar, undefined);
    const is = await isAc(g.donusId, g.firmaId, false, 'alim');
    assert.equal(tamam(await kabul({ ...g, fasonKonumId }, 6)).uyarilar, undefined);
    assert.deepEqual(await kalem(g.donusId), { kabul: 10, kapali: true, kalkti: false });
    assert.deepEqual(await o().sahip.tek('SELECT iptal_edildi IS NOT NULL AS iptal, (SELECT is_id FROM sevkiyat_bekleyen WHERE id = $2) AS kalem FROM sevkiyat_isi WHERE id = $1', [is, g.donusId]), { iptal: true, kalem: null });
  });

  test('T9 çıkmamış gönderim varken firmadaki eski stok bugünkü gibi kabul edilir; T10 fazlası yalnız kayıtsız stoktan düşer', async () => {
    const firmaId = await firma();
    const p = await parca();
    const eski = await konum('fason', firmaId);
    await koy({ ...p, konumId: eski }, 5);
    const bekleyen = tamam(await gonder(p, firmaId, 10, { tasima: 'biz' }));
    red(await kabulEt([kabulSatiri({ ...p, fasonKonumId: eski }, 5)]), 400, /sipariş satırıyla yapılır/);
    const satir = await siparis(firmaId, p.malzemeId, 5);
    tamam(await kabulEt([kabulSatiri({ ...p, fasonKonumId: eski }, 5, { siparisSatirId: satir })]));
    assert.deepEqual([await kalem(bekleyen.donusKalemId), await miktar(p.malzemeId, eski)], [{ kabul: 0, kapali: false, kalkti: false }, 0]);

    const g = await giden();
    await koy({ ...g, konumId: g.fasonKonumId }, 5);
    red(await kabul(g, 16), 409, /Firmada bu parçadan 15 var/);
    assert.deepEqual([await kalem(g.donusId), await miktar(g.malzemeId, g.fasonKonumId)], [{ kabul: 0, kapali: false, kalkti: false }, 15]);
    tamam(await kabul(g, 12, { }, { }));
    assert.deepEqual([await kalem(g.donusId), await miktar(g.malzemeId, g.fasonKonumId)], [{ kabul: 10, kapali: true, kalkti: false }, 3]);

    // Öteki gönderimin parçası bu gönderimin fazlası sayılmaz.
    const q = await parca(20);
    const [a, b] = [await giden({ parca: q, firmaId }), await giden({ parca: q, firmaId })];
    red(await kabul(a, 12, { sevkKalemiId: a.donusId }), 409, /öteki gönderimindir/);
    red(await kabulEt([kabulSatiri(a, 21, { sevkKalemiId: a.donusId })], { eksiOnay: true }), 409, /Firmada bu parçadan 20 var; 21 dönemez/);
    assert.deepEqual([(await kalem(a.donusId)).kabul, (await kalem(b.donusId)).kabul, await miktar(q.malzemeId, a.fasonKonumId)], [0, 0, 20]);
  });

  test('T11 ham gider kaplı döner: kaleme giden miktar yazılır; birim farklıyken giden miktar boş bırakılamaz', async () => {
    const [ham, kapli] = [await kart({ birim: 'kg' }), await kart({ birim: 'adet' })];
    const g = await giden({ parca: await parca(10, { malzemeId: ham }) });
    const satir = (m: number, gidenMiktar?: string) => ({ malzemeId: kapli, miktar: String(m), fason: { malzemeId: ham, konumId: g.fasonKonumId, partiId: g.partiId, ...(gidenMiktar === undefined ? {} : { miktar: gidenMiktar }) } });
    red(await kabulEt([satir(10)]), 400, /birimi farklı; giden miktarı yazın/);
    tamam(await kabulEt([satir(40, '7.5')]));
    assert.deepEqual([await kalem(g.donusId), await miktar(ham, g.fasonKonumId), await toplam(kapli)], [{ kabul: 7.5, kapali: false, kalkti: false }, 2.5, 40]);
    tamam(await kabulEt([satir(13, '2.5')]));
    assert.deepEqual([(await kalem(g.donusId)).kapali, await toplam(ham), await toplam(kapli)], [true, 0, 53]);
  });

  test('aynı kartla dönüşte giden miktar dönenden farklı yazılamaz; stok toplamı değişmez', async () => {
    const g = await giden();
    for (const gidenMiktar of ['5', '12']) red(await kabul(g, 10, {}, { miktar: gidenMiktar }), 400, EMIRSIZ_DONUS_MIKTARI);
    assert.deepEqual([await toplam(g.malzemeId), await miktar(g.malzemeId, g.fasonKonumId), await kalem(g.donusId)], [10, 10, { kabul: 0, kapali: false, kalkti: false }]);
    tamam(await kabul(g, 10, {}, { miktar: '10.000' }));
    assert.deepEqual([await toplam(g.malzemeId), await miktar(g.malzemeId, g.fasonKonumId)], [10, 0]);
  });

  test('siparişsiz dönüşün belgesi gönderimini bildirir; düzeltmede bağı düşen satır reddedilir, bağlı satır toplamı korur, sıfır satır dönüşü geri açar', async () => {
    const g = await giden();
    const belge = tamam(await kabulEt([kabulSatiri(g, 10)], { tur: 'diger' })).belge.id;
    const fason = tamam(await istek<MalKabulAyrintiCevabi>('GET', `/stok/mal-kabuller/${String(belge)}`)).satirlar[0]!.fason!;
    assert.deepEqual([fason.hizmetMalzemeId, fason.emirsizDonus], [null, { kalemId: g.donusId, partiId: g.partiId }]);
    const duzelt = (id: number, satirlar: object[]) => istek<MalKabulCevabi>('POST', `/stok/mal-kabuller/${String(id)}/duzelt`, { satirlar });
    red(await duzelt(belge, [{ malzemeId: g.malzemeId, miktar: '8' }]), 400, EMIRSIZ_DONUS_BAGI_KOPMAZ);
    assert.deepEqual([await toplam(g.malzemeId), await miktar(g.malzemeId, g.fasonKonumId)], [10, 0]);
    const yeni = tamam(await duzelt(belge, [kabulSatiri(g, 8, { sevkKalemiId: g.donusId })])).belge.id;
    assert.deepEqual([await toplam(g.malzemeId), await miktar(g.malzemeId, g.fasonKonumId), (await kalem(g.donusId)).kabul], [10, 2, 8]);
    tamam(await duzelt(yeni, [{ malzemeId: g.malzemeId, miktar: '0' }]));
    assert.deepEqual([await toplam(g.malzemeId), await miktar(g.malzemeId, g.fasonKonumId), (await kalem(g.donusId)).kabul], [10, 10, 0]);
  });

  test('dönüşle aynı kartın olağan girişi aynı belgedeyse olağan satır düzeltilir, dönüş sıfırlanabilir; bağı düşen dönüş yine 400', async () => {
    const g = await giden();
    const olagan = (m: string) => ({ malzemeId: g.malzemeId, miktar: m });
    const belge = tamam(await kabulEt([kabulSatiri(g, 10), olagan('3')], { tur: 'diger' })).belge.id;
    const duzelt = (id: number, satirlar: object[]) => istek<MalKabulCevabi>('POST', `/stok/mal-kabuller/${String(id)}/duzelt`, { satirlar });
    red(await duzelt(belge, [olagan('10'), olagan('3')]), 400, EMIRSIZ_DONUS_BAGI_KOPMAZ);
    assert.equal(await toplam(g.malzemeId), 13);
    const yeni = tamam(await duzelt(belge, [kabulSatiri(g, 10, { sevkKalemiId: g.donusId }), olagan('2'), olagan('4')])).belge.id;
    assert.deepEqual([await toplam(g.malzemeId), await miktar(g.malzemeId, g.fasonKonumId), (await kalem(g.donusId)).kabul], [16, 0, 10]);
    tamam(await duzelt(yeni, [olagan('0'), olagan('2'), olagan('4')]));
    assert.deepEqual([await toplam(g.malzemeId), await miktar(g.malzemeId, g.fasonKonumId), (await kalem(g.donusId)).kabul], [16, 10, 0]);
  });

  test('başka kartla dönen parçanın düzeltmesinde giden kart da dönen kart da bağsız yazılamaz; ilgisiz kart yazılır ve dönüş geri açılır', async () => {
    const [g, y, ilgisiz] = [await giden(), await kart(), await kart()];
    const belge = tamam(await kabulEt([kabulSatiri(g, 10, { malzemeId: y, partiId: undefined }, { miktar: '10' })], { tur: 'diger' })).belge.id;
    const duzelt = (malzemeId: number) => istek<MalKabulCevabi>('POST', `/stok/mal-kabuller/${String(belge)}/duzelt`, { satirlar: [{ malzemeId, miktar: '10' }] });
    for (const m of [g.malzemeId, y]) red(await duzelt(m), 400, EMIRSIZ_DONUS_BAGI_KOPMAZ);
    assert.deepEqual([await toplam(g.malzemeId), await toplam(y)], [0, 10]);
    tamam(await duzelt(ilgisiz));
    assert.deepEqual([await toplam(g.malzemeId), await toplam(y), await toplam(ilgisiz), (await kalem(g.donusId)).kabul], [10, 0, 10, 0]);
  });

  test('T12 kabul düzeltilince kalan geri açılır; iki açık gönderim varken düzeltme aynı gönderime bağlanır', async () => {
    const firmaId = await firma();
    const p = await parca(20);
    const [a, b] = [await giden({ parca: p, firmaId }), await giden({ parca: p, firmaId })];
    const belge = tamam(await kabul(b, 10, { sevkKalemiId: b.donusId })).belge.id;
    assert.equal((await kalem(b.donusId)).kapali, true);
    const d = tamam(await istek<MalKabulCevabi>('POST', `/stok/mal-kabuller/${String(belge)}/duzelt`, { satirlar: [kabulSatiri(b, 4)] }));
    assert.deepEqual([await kalem(a.donusId), await kalem(b.donusId)], [{ kabul: 0, kapali: false, kalkti: false }, { kabul: 4, kapali: false, kalkti: false }]);
    assert.deepEqual([await miktar(p.malzemeId, a.fasonKonumId), await toplam(p.malzemeId)], [16, 20]);
    tamam(await istek('POST', `/stok/mal-kabuller/${String(d.belge.id)}/duzelt`, { satirlar: [] }));
    assert.deepEqual([(await kalem(b.donusId)).kabul, await miktar(p.malzemeId, a.fasonKonumId)], [0, 20]);
    tamam(await geriAl(b.kalemId));
    assert.equal(await miktar(p.malzemeId, p.konumId), 10, 'sıfırlanan dönüşün çıkışı yeniden geri alınabilir');
  });

  test('T13 kayıtlı parça fason konumundan taşıma, çıkış, sayım ve eski taşımanın geri alınmasıyla eksilmez; kayıtsız fazlası eksilir', async () => {
    const g = await giden();
    const depo = g.konumId;
    await koy({ ...g, konumId: depo }, 5);
    // Bu özellikten önceki gibi elle taşınan 5: kayıtsız fazla.
    const elle = await o().vt.tx(async (db) => {
      const id = await hareketYaz(db, hareket({ tur: 'transfer', malzemeId: g.malzemeId, partiId: g.partiId, partiSecimi: 'kisi', kaynakKonumId: depo, hedefKonumId: g.fasonKonumId, miktar: '5', kisiId: yoneticiId }));
      await bakiyeDegistir(db, { ...g, konumId: depo, fark: -5000n });
      await bakiyeDegistir(db, { ...g, konumId: g.fasonKonumId, fark: 5000n });
      return id;
    });
    const tasi = (m: string) => istek('POST', '/stok/tasima', { malzemeId: g.malzemeId, partiId: g.partiId, miktar: m, kaynakKonumId: g.fasonKonumId, hedefKonumId: depo });
    const cik = (m: string) => istek('POST', '/stok/cikis', { malzemeId: g.malzemeId, partiId: g.partiId, konumId: g.fasonKonumId, miktar: m, cikisNedeni: 'diger' });
    const say = (m: string) => istek<{ onayaGiden: number }>('POST', '/stok/sayim', { konumId: g.fasonKonumId, satirlar: [{ malzemeId: g.malzemeId, partiId: g.partiId, sayilanMiktar: m }] });
    red(await tasi('5.001'), 409, FASONDA_KAYITLI);
    red(await cik('5.001'), 409, FASONDA_KAYITLI);
    // Eşiği aşan sayım farkı onaya gider; onayı da kayıtlı parçayı eksiltmez. Eşik içi fark sayımda reddedilir.
    assert.equal(tamam(await say('9.999')).onayaGiden, 1);
    const fark = (await o().sahip.tek<{ id: number; surum: number }>("SELECT id, surum FROM stok_sayim_farki WHERE malzeme_id = $1 AND durum = 'bekliyor'", [g.malzemeId]))!;
    const mudur = await roldekiKisi('mudur');
    red(await istek('POST', `/stok/sayim-farklari/${String(fark.id)}/onayla`, { surum: fark.surum }, mudur), 409, FASONDA_KAYITLI);
    tamam(await istek('POST', `/stok/sayim-farklari/${String(fark.id)}/reddet`, { surum: fark.surum, neden: 'ORN yanlış sayım' }, mudur));
    await o().sahip.sorgu('UPDATE stok_depo SET sayim_esik_yuzde = 100 WHERE id = $1', [depoId]);
    red(await say('9.999'), 409, FASONDA_KAYITLI);
    tamam(await cik('1'));
    tamam(await tasi('1'));
    red(await istek('POST', `/stok/hareketler/${String(elle)}/geri-al`, {}), 409, FASONDA_KAYITLI);
    tamam(await say('11'));
    tamam(await tasi('1'));
    assert.equal(await miktar(g.malzemeId, g.fasonKonumId), 10);
    red(await tasi('0.001'), 409, FASONDA_KAYITLI);
    // Kalite kararı parçayı yerinden oynatmaz.
    tamam({ durum: 200, govde: await o().vt.tx((db) => partiKaliteDurumuYap(db, yoneticiId, { partiId: g.partiId!, hedef: 'sartli', aciklama: 'ORN' })) as object });
    assert.equal(await miktar(g.malzemeId, g.fasonKonumId), 10);
  });

  // Elle hedef seçilen her yol: fason konumu aynı iletiyle reddedilir, stok yerinde kalır; akışın kendi gidişi (T3) ve kabul geçer.
  describe('fason konumuna elle taşıma kapalıdır', () => {
    const kaynak = async (): Promise<{ p: Parca; fason: number; kabul: number }> => {
      const p = await parca(10);
      return { p, fason: await konum('fason', await firma()), kabul: await tek("SELECT id FROM stok_konum WHERE tur = 'kabul' AND aktif ORDER BY id LIMIT 1") };
    };
    const satirEkle = async (p: Parca, ek: object = {}): Promise<Cevap<SepetCevabi>> => istek<SepetCevabi>('POST', '/stok/sepet/satir-ekle', { malzemeId: p.malzemeId, miktar: '4', kaynakKonumId: p.konumId, partiId: p.partiId, ...ek });
    const sepetSatiri = async (p: Parca): Promise<number> => tamam(await satirEkle(p)).satirlar.find((s) => s.malzemeId === p.malzemeId)!.id;
    const yollar: [string, (p: Parca, fason: number) => Promise<Cevap>][] = [
      ['taşı', (p, f) => istek('POST', '/stok/tasima', { malzemeId: p.malzemeId, partiId: p.partiId, miktar: '4', kaynakKonumId: p.konumId, hedefKonumId: f })],
      ['sepete ekle', (p, f) => satirEkle(p, { hedef: { konumId: f } })],
      ['sepeti taşı, ortak hedef', async (p, f) => { await sepetSatiri(p); return istek('POST', '/stok/sepet/teslim-et', { hedefKonumId: f, aciklama: '' }); }],
      ['sepeti taşı, satır hedefi', async (p, f) => { const satirId = await sepetSatiri(p); return istek('POST', '/stok/sepet/teslim-et', { hedefKonumId: p.konumId, satirHedefleri: [{ satirId, hedefKonumId: f }], aciklama: '' }); }],
      ['teslim et', (p, f) => istek('POST', '/stok/teslimler/gonder', { malzemeId: p.malzemeId, partiId: p.partiId, statuId: null, miktar: '4', kaynak: { konumId: p.konumId }, hedef: { konumId: f }, kaynakKimligi: randomUUID() })],
      ['toplama hedefi', (p, f) => istek('POST', '/stok/toplamalar', { ad: 'ORN toplama', kalemler: [{ malzemeId: p.malzemeId, miktar: '4' }], hedef: { konumId: f } })],
    ];
    for (const [ad, dene] of yollar) {
      test(ad, async () => {
        const { p, fason } = await kaynak();
        red(await dene(p, fason), 400, FASONA_ELLE_KAPALI);
        assert.deepEqual([await miktar(p.malzemeId, p.konumId), await miktar(p.malzemeId, fason)], [10, 0]);
        await o().sahip.sorgu('DELETE FROM stok_sepet_satiri WHERE malzeme_id = $1', [p.malzemeId]);
      });
    }
    test('önceden açılmış toplama listesi fason konumuna toplanmaz', async () => {
      const { p, fason } = await kaynak();
      const hedef = await konum();
      const t = tamam(await istek<{ toplama: { id: number; surum: number }; adimlar: { id: number }[] }>('POST', '/stok/toplamalar', { ad: 'ORN toplama', kalemler: [{ malzemeId: p.malzemeId, miktar: '4' }], hedef: { konumId: hedef } }));
      await o().sahip.sorgu('UPDATE stok_toplama_hedefi SET konum_id = $2 WHERE toplama_id = $1', [t.toplama.id, fason]);
      red(await istek('POST', `/stok/toplamalar/${String(t.toplama.id)}/adimlar/${String(t.adimlar[0]!.id)}/topla`, { surum: t.toplama.surum }), 400, FASONA_ELLE_KAPALI);
      assert.deepEqual([await miktar(p.malzemeId, p.konumId), await miktar(p.malzemeId, fason)], [10, 0]);
    });
    test('sepetten Teslim et: satır nedeniyle sepette kalır', async () => {
      const { p, fason } = await kaynak();
      const satirId = await sepetSatiri(p);
      const c = tamam(await istek<SepetTeslimEtCevabi>('POST', '/stok/sepet/gonder', { satirlar: [{ satirId, hedef: { konumId: fason } }], kaynakKimligi: randomUUID() }));
      assert.deepEqual([c.teslimler, c.kalanlar], [[], [{ satirId, neden: FASONA_ELLE_KAPALI }]]);
      assert.equal(await miktar(p.malzemeId, fason), 0);
      await o().sahip.sorgu('DELETE FROM stok_sepet_satiri WHERE malzeme_id = $1', [p.malzemeId]);
    });
    test('rafa yerleştir ve karantinadan bırakma', async () => {
      const { p, fason, kabul } = await kaynak();
      await koy({ ...p, konumId: kabul }, 3);
      const bakiyeId = await tek('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [p.malzemeId, kabul]);
      red(await istek('POST', '/stok/rafa-yerlestir', { bakiyeId, hedefKonumId: fason, miktar: '3' }), 400, FASONA_ELLE_KAPALI);
      await koy({ ...p, konumId: await konum('karantina') }, 2, 'red');
      const birak = (hedefKonumId: number) => o().vt.tx((db) => karantinadanBirak(db, yoneticiId, { partiId: p.partiId!, hedefKonumId, aciklama: 'ORN karar' }));
      await assert.rejects(birak(fason), { message: FASONA_ELLE_KAPALI });
      assert.equal(await miktar(p.malzemeId, fason), 0);
      assert.equal((await birak(p.konumId)).length, 1);
    });
    test('elle hedef araması fason konumunu önermez, olağan arama bulur', async () => {
      const { fason } = await kaynak();
      const kod = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [fason]))!.kod;
      const bul = async (ek: string) => tamam(await istek<AraCevabi>('GET', `/stok/ara?q=${kod}${ek}`)).sonuclar.some((s) => s.tur === 'konum' && s.konumId === fason);
      assert.deepEqual([await bul(''), await bul('&elleHedef=1')], [true, false]);
    });
  });

  test('T14 siparişli gönderim listede tek satırdır; kısmi gönderimde aday kalanı gösterir, birim kartın dönüşümüyle çevrilir', async () => {
    const firmaId = await firma();
    const p = await parca(10, { malzemeId: await kart({ birimKg: 2 }) });
    const satir = await siparis(firmaId, p.malzemeId, 30, 'kg');
    assert.equal(Number((await aday(satir))?.adet), 30);
    tamam(await gonder(p, firmaId, 4, { siparisSatirId: satir, tasima: 'biz' }));
    assert.equal(Number((await aday(satir))?.adet), 22, '4 adet 8 kg: çıkmamış gönderim de sayılır');
    const g2 = await giden({ parca: p, firmaId, miktar: 6, istek: { siparisSatirId: satir } });
    assert.equal(Number((await aday(satir))?.adet), 10);
    tamam(await kabul(g2, 6, { siparisMiktari: '12' }));
    assert.equal(Number((await aday(satir))?.adet), 10, 'dönen kısım siparişten düşer, bekleyen adedi değişmez');

    const q = await parca(10);
    const tam = await siparis(firmaId, q.malzemeId, 10);
    tamam(await gonder(q, firmaId, 10, { siparisSatirId: tam }));
    assert.equal(await aday(tam), undefined);
    red(await istek('POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`alim:${String(tam)}`], tasima: 'biz' }), 409, /fasonda kayıtlı gönderimle/);
    const yari = await siparis(firmaId, q.malzemeId, 10);
    tamam(await gonder(await parca(4, { malzemeId: q.malzemeId }), firmaId, 4, { siparisSatirId: yari }));
    tamam(await istek('POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`alim:${String(yari)}`], tasima: 'biz' }));
    assert.equal(await tek('SELECT adet::int AS id FROM sevkiyat_bekleyen WHERE siparis_satiri_id = $1 AND kaynak = $2', [yari, 'alim']), 6, 'açılan kalem yalnız gönderimin kapsamadığı kadardır');
    const bilinmeyen = await siparis(firmaId, q.malzemeId, 10, 'kg');
    const r = await parca(5);
    tamam(await gonder(r, firmaId, 5, { siparisSatirId: bilinmeyen }));
    const s = await aday(bilinmeyen);
    assert.deepEqual([Number(s?.adet), s?.ilerleme], [10, 'Fasonda kayıtlı gönderim var'], 'dönüşüm yoksa aday gizlenmez');
  });

  test('T27 satın almanın açtığı alım kalemi gönderimle kapsanınca üç listede de yer almaz; hurda ve çıkışı geri alma onu döndürmez, gönderimden vazgeçilince döner', async () => {
    for (const tasima of ['biz', 'firma'] as const) {
      const firmaId = await firma();
      const p = await parca();
      const satir = await siparis(firmaId, p.malzemeId, 10);
      const talepId = (await o().sahip.tek<{ id: string }>('SELECT talep_id AS id FROM satin_alma_siparis_satiri WHERE id = $1', [satir]))!.id;
      await o().vt.tx((db) => alimYansit(db, { talepId, talepNo: 'ORN-T-4731', kisiId: yoneticiId, alimlar: [{ firmaId, istenenTarih: null, tasima }] }));
      const alimId = await tek("SELECT id FROM sevkiyat_bekleyen WHERE talep_id = $1 AND kaynak = 'alim'", [talepId]);
      const listelerde = async (): Promise<boolean[]> => [
        tamam(await istek<BekleyenlerCevabi>('GET', '/sevkiyat/bekleyenler')).bekleyenler.some((x) => x.id === alimId),
        tamam(await istek<DepoSevkCevabi>('GET', '/stok/depo-sevk')).satirlar.some((x) => x.kalemId === alimId),
        (await tumIsler()).some((x) => x.anahtar === `kalem:${String(alimId)}`),
      ];
      const acikken = await listelerde();
      assert.deepEqual(acikken, [tasima === 'biz', tasima === 'firma', true], tasima);
      const g = tamam(await gonder(p, firmaId, 10, { siparisSatirId: satir, tasima }));
      const yok = async (ne: string) => { assert.deepEqual(await listelerde(), [false, false, false], `${tasima}: ${ne}`); };
      await yok('gönderim açık');
      if (tasima === 'biz') { await isAc(g.kalemId, firmaId, true); tamam(await cikis(g.kalemId)); }
      const h = tamam(await hurda(g.donusKalemId, 4));
      await yok('4 parça firmada hurda');
      tamam(await hurdaGeriAl(h.hareketId));
      tamam(await geriAl(g.kalemId));
      await yok('çıkış geri alındı');
      if (tasima === 'firma') {
        tamam(await istek('POST', `/sevkiyat/bekleyenler/${String(g.kalemId)}/kaldir`));
        assert.deepEqual(await listelerde(), acikken, 'gönderimden vazgeçildi');
      }
    }
  });

  test('T15 T16 firmada hurda: neden ve yetki ister, kalandan düşer, geri alınınca döner; sipariş adayı hurdayı beklemez', async () => {
    const firmaId = await firma();
    const p = await parca();
    const satir = await siparis(firmaId, p.malzemeId, 10);
    const g = await giden({ parca: p, firmaId, istek: { siparisSatirId: satir } });
    assert.equal((await hurda(g.donusId, 2, '')).durum, 400);
    const cikissiz = (await o().sahip.tek<{ kod: string }>("SELECT kod FROM rol r WHERE NOT EXISTS (SELECT 1 FROM rol_islemi i WHERE i.rol_id = r.id AND i.islem = 'stok.cikis') AND r.kod <> 'yonetici' ORDER BY r.kod LIMIT 1"))!.kod;
    assert.equal((await hurda(g.donusId, 2, 'ORN kırıldı', await roldekiKisi(cikissiz))).durum, 403);
    red(await hurda(g.donusId, 11), 400, /Firmadan 10 bekleniyor/);
    red(await hurda(g.kalemId, 1), 404, /./);
    tamam(await kabul(g, 8));
    const h = tamam(await hurda(g.donusId, 2));
    assert.deepEqual([h.kalan, await kalem(g.donusId), await miktar(p.malzemeId, g.fasonKonumId), await toplam(p.malzemeId)], ['0', { kabul: 10, kapali: true, kalkti: false }, 0, 8]);
    const x = await o().sahip.tek<{ tur: string; neden: string; aciklama: string }>('SELECT tur, cikis_nedeni AS neden, aciklama FROM stok_hareketi WHERE id = $1', [h.hareketId]);
    assert.deepEqual(x, { tur: 'cikis', neden: 'fire', aciklama: `Firmada hurda / kayıp · kalem ${String(g.donusId)} · ORN kırıldı` });
    assert.equal(await aday(satir), undefined, 'hiç gelmeyecek parça alım adayı olarak geri gelmez');
    red(await istek('POST', `/stok/hareketler/${String(h.hareketId)}/geri-al`, {}), 409, /fason akışı yazdı/);
    const geri = tamam(await hurdaGeriAl(h.hareketId));
    assert.deepEqual([geri.kalan, await kalem(g.donusId), await miktar(p.malzemeId, g.fasonKonumId)], ['2', { kabul: 8, kapali: false, kalkti: false }, 2]);
    assert.equal(await aday(satir), undefined, 'yeniden bekleyen 2 gönderimin satırındadır');
    red(await hurdaGeriAl(h.hareketId), 409, /zaten geri alındı/);
    tamam(await kabul(g, 2));
    const yeni = await parca();
    const bekleyen = tamam(await gonder(yeni, firmaId, 10, { tasima: 'biz' }));
    red(await hurda(bekleyen.donusKalemId, 1), 409, /henüz çıkmadı/);
    // Kalite kararı düşmüş parça da firmada hurda yazılır.
    const k = await giden();
    await o().vt.tx((db) => partiKaliteDurumuYap(db, yoneticiId, { partiId: k.partiId!, hedef: 'red', aciklama: 'ORN' }));
    tamam(await hurda(k.donusId, 10));
    assert.equal(await toplam(k.malzemeId), 0);
  });

  test('T17 çıkış yalnız dönüş başlamadan ve yalnız kalemden geri alınır', async () => {
    const g = await giden();
    const hareketId = await tek("SELECT id FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'transfer'", [g.malzemeId]);
    red(await istek('POST', `/stok/hareketler/${String(hareketId)}/geri-al`, {}), 409, /fason akışı yazdı/);
    tamam(await geriAl(g.kalemId));
    assert.deepEqual([await miktar(g.malzemeId, g.konumId), await miktar(g.malzemeId, g.fasonKonumId), (await kalem(g.kalemId)).kapali], [10, 0, false]);
    tamam(await cikis(g.kalemId));
    const h = tamam(await hurda(g.donusId, 1));
    red(await geriAl(g.kalemId), 409, /./);
    tamam(await hurdaGeriAl(h.hareketId));
    tamam(await kabul(g, 1));
    red(await geriAl(g.kalemId), 409, /./);
    assert.deepEqual([await miktar(g.malzemeId, g.fasonKonumId), await toplam(g.malzemeId)], [9, 10]);
  });

  // Risk K1: parça firmadayken lotun kalite kararı düşer. Kalite dökümü yer başına; karar hiçbir yolda serbeste dönmez, toplam değişmez.
  const kaliteler = async (malzemeId: number, konumId: number): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ k: string; m: string }>(
    'SELECT kalite_durumu AS k, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 GROUP BY 1 ORDER BY 1', [malzemeId, konumId])).map((x) => [x.k, Number(x.m)]));
  const kararVer = (g: Gonderim, hedef: KaliteDurumu, m?: number) => o().vt.tx((db) => partiKaliteDurumuYap(db, yoneticiId, { partiId: g.partiId!, hedef, aciklama: `ORN karar ${hedef}`, ...(m === undefined ? {} : { enCok: String(m) }) }));
  const kabulYeri = (): Promise<number> => tek("SELECT id FROM stok_konum WHERE kod = 'KABUL'");

  test('T23 firmadayken şartlı, red ya da karar bekliyor olan parça kendi kalitesiyle döner ve geri alınır', async () => {
    for (const kalite of ['sartli', 'red', 'karar_bekliyor'] as const) {
      const g = await giden();
      await kararVer(g, kalite);
      // Gövdede parti verilmese de parça kendi lotuyla girer: karar o lottadır.
      const c = tamam(await kabul(g, 4, { partiId: undefined }));
      assert.match(c.uyarilar?.join() ?? '', /kalite kararı değişmedi/, kalite);
      assert.deepEqual([await kaliteler(g.malzemeId, await kabulYeri()), await kaliteler(g.malzemeId, g.fasonKonumId), await kalem(g.donusId), await toplam(g.malzemeId)],
        [{ [kalite]: 4 }, { [kalite]: 6 }, { kabul: 4, kapali: false, kalkti: false }, 10], kalite);
      red(await kabul(g, 1, { partiId: undefined, parti: { tedarikciPartiNo: 'ORN-YENI' } }), 400, /kendi lotuyla döner/);
      const lotlar = await o().sahip.tek<{ n: number }>('SELECT count(DISTINCT parti_id)::int AS n FROM stok_bakiye WHERE malzeme_id = $1', [g.malzemeId]);
      assert.equal(lotlar!.n, 1);
      // Düzeltme parçayı aynı kaliteyle firmaya döndürür; ardından çıkış geri alınır ve kalite yine korunur.
      tamam(await istek('POST', `/stok/mal-kabuller/${String(c.belge.id)}/duzelt`, { satirlar: [] }));
      assert.deepEqual(await kaliteler(g.malzemeId, g.fasonKonumId), { [kalite]: 10 }, kalite);
      tamam(await geriAl(g.kalemId));
      assert.deepEqual([await kaliteler(g.malzemeId, g.konumId), await kaliteler(g.malzemeId, g.fasonKonumId), await toplam(g.malzemeId)], [{ [kalite]: 10 }, {}, 10], kalite);
    }
  });

  test('T24 kalitesi karışık parça: tamamı kalitesiyle bölünür, bir bölümü en sıkı kalitenindir; giden ve dönen farklıysa ayrı satır istenir', async () => {
    const g = await giden();
    await kararVer(g, 'red', 4);
    const c = tamam(await kabul(g, 10));
    assert.deepEqual([await kaliteler(g.malzemeId, await kabulYeri()), await kaliteler(g.malzemeId, g.fasonKonumId), (await kalem(g.donusId)).kapali, await toplam(g.malzemeId)], [{ red: 4, serbest: 6 }, {}, true, 10]);
    tamam(await istek('POST', `/stok/mal-kabuller/${String(c.belge.id)}/duzelt`, { satirlar: [kabulSatiri(g, 3)] }));
    assert.deepEqual([await kaliteler(g.malzemeId, await kabulYeri()), await kaliteler(g.malzemeId, g.fasonKonumId)], [{ red: 3 }, { red: 1, serbest: 6 }], 'hangisinin döndüğü bilinmez; red parça serbest girmez');
    red(await kabul(g, 6, { malzemeId: await kart(), partiId: undefined }, { miktar: '7' }), 409, /karışık \(1 red, 6 serbest\); bu miktarları ayrı satırlarda/);
    red(await hurda(g.donusId, 7), 409, /karışık .*hurdayı her kalite için ayrı yazın/);
    red(await kabul(g, 9), 409, /Firmada bu parçadan 7 var; 9 dönemez/);
    assert.deepEqual(await kaliteler(g.malzemeId, g.fasonKonumId), { red: 1, serbest: 6 }, 'reddedilen istek hiçbir şey yazmaz');
    const h = await giden();
    await kararVer(h, 'red', 4);
    tamam(await geriAl(h.kalemId));
    assert.deepEqual([await kaliteler(h.malzemeId, h.konumId), await toplam(h.malzemeId)], [{ red: 4, serbest: 6 }, 10]);
    red(await cikis(h.kalemId), 409, /./);
    await kararVer(h, 'serbest');
    tamam(await cikis(h.kalemId));
    tamam(await geriAl(h.kalemId));
    assert.deepEqual(await kaliteler(h.malzemeId, h.konumId), { serbest: 10 }, 'ikinci çıkış da geri alınır');
  });

  test('T25 başka kartla dönen kararlı parça serbest girmez: red ve karar bekleyen karantinada giriş kontrolünü bekler, şartlı şartlı girer', async () => {
    await konum('karantina');
    for (const [kalite, beklenen] of [['red', 'karar_bekliyor'], ['karar_bekliyor', 'karar_bekliyor'], ['sartli', 'sartli']] as const) {
      const g = await giden();
      await kararVer(g, kalite);
      const kapli = await kart();
      const c = tamam(await kabulEt([{ malzemeId: kapli, miktar: '10', fason: { malzemeId: g.malzemeId, konumId: g.fasonKonumId, partiId: g.partiId } }]));
      const yer = await o().sahip.tek<{ tur: string; k: string; m: string }>(
        'SELECT k.tur, b.kalite_durumu AS k, b.miktar::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1', [kapli]);
      assert.deepEqual([yer!.k, Number(yer!.m), yer!.tur === 'karantina', await toplam(g.malzemeId)], [beklenen, 10, kalite !== 'sartli', 0], kalite);
      const gkk = await o().vt.tx((db) => girisKontroluSatirlari(db, null));
      assert.equal(gkk.some((x) => x.malzemeId === kapli), kalite !== 'sartli', `${kalite}: giriş kontrolü listesi`);
      assert.match(c.uyarilar?.join() ?? '', kalite === 'sartli' ? /şartlı olarak girdi/ : /giriş kontrolünü bekliyor/);
    }
  });

  // Gönderimi kayıtlı olmayan parça: firmanın konumunda sayılmış stok, dönüşü sipariş satırıyla elle yazılır.
  const kayitsiz = async (firmada: Partial<Record<KaliteDurumu, number>>, donen: 'ayni' | 'baska') => {
    const firmaId = await firma(), malzemeId = await kart(), g = { malzemeId, partiId: await parti(malzemeId), fasonKonumId: await konum('fason', firmaId), firmaId };
    for (const [k, n] of Object.entries(firmada) as [KaliteDurumu, number][]) await koy({ malzemeId, partiId: g.partiId, konumId: g.fasonKonumId }, n, k);
    const donenKart = donen === 'ayni' ? malzemeId : await kart(), siparisSatirId = await siparis(firmaId, donenKart, 50);
    const satir = (m: number, ek: object = {}, fason: object = {}) => ({ malzemeId: donenKart, miktar: String(m), siparisSatirId, fason: { malzemeId, konumId: g.fasonKonumId, partiId: g.partiId, ...fason }, ...ek });
    const teslim = async (): Promise<number> => Number((await o().vt.tx((db) => siparisNetTeslimleri(db, [siparisSatirId]))).get(siparisSatirId) ?? 0);
    // Gelen parçanın her yerdeki kalitesi; karantina yıldızla.
    const gelen = async (): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ k: string; m: string }>(
      `SELECT b.kalite_durumu || CASE WHEN k.tur = 'karantina' THEN '*' ELSE '' END AS k, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
        WHERE b.malzeme_id = $1 AND b.konum_id <> $2 GROUP BY 1 ORDER BY 1`, [donenKart, g.fasonKonumId])).map((x) => [x.k, Number(x.m)]));
    return { ...g, donenKart, satir, teslim, gelen, firmada: () => kaliteler(malzemeId, g.fasonKonumId) };
  };
  const duzelt = (c: MalKabulCevabi, satirlar: object[], ek: object = {}) => istek<MalKabulCevabi>('POST', `/stok/mal-kabuller/${String(c.belge.id)}/duzelt`, { satirlar, ...ek });

  test('gönderimi kayıtlı olmayan dönüş de firmadaki kaliteyle girer: red aynı kartla kendi lotuyla, başka kartla karantinada; düzeltme ve iptal geri döner', async () => {
    await konum('karantina');
    for (const [donen, girer] of [['ayni', 'red'], ['baska', 'karar_bekliyor*']] as const) {
      const f = await kayitsiz({ red: 30 }, donen);
      const c = tamam(await kabulEt([f.satir(5)]));
      assert.match(c.uyarilar!.join(), /firmadaki parça red|kalite kararı değişmedi/);
      assert.match(c.uyarilar!.join(), /etiketine bakın/);
      assert.deepEqual([await f.gelen(), await f.firmada(), await f.teslim()], [{ [girer]: 5 }, { red: 25 }, 5], donen);
      const d = tamam(await duzelt(c, [f.satir(3)]));
      assert.deepEqual([await f.gelen(), await f.firmada(), await f.teslim()], [{ [girer]: 3 }, { red: 27 }, 3], donen);
      const e = tamam(await duzelt(d, [f.satir(2)]));
      assert.deepEqual([await f.gelen(), await f.firmada()], [{ [girer]: 2 }, { red: 28 }], donen);
      tamam(await duzelt(e, []));
      assert.deepEqual([await f.gelen(), await f.firmada(), await f.teslim()], [{}, { red: 30 }, 0], donen);
    }
  });
  test('gönderimi kayıtlı olmayan dönüş, karışık kalite: bir bölümü en sıkıdan, tamamı bölünür; firmadakinden fazlası onayla serbest', async () => {
    const f = await kayitsiz({ serbest: 20, red: 10 }, 'ayni');
    const c = tamam(await kabulEt([f.satir(5)]));
    assert.deepEqual([await f.gelen(), await f.firmada()], [{ red: 5 }, { red: 5, serbest: 20 }]);
    tamam(await duzelt(c, [f.satir(30)]));
    assert.deepEqual([await f.gelen(), await f.firmada(), await f.teslim()], [{ red: 10, serbest: 20 }, {}, 30]);
    const h = await kayitsiz({ red: 3 }, 'ayni');
    red(await kabulEt([h.satir(5)]), 409, /Yetersiz stok/);
    assert.deepEqual([await h.gelen(), await h.firmada()], [{}, { red: 3 }]);
    tamam(await kabulEt([h.satir(5)], { eksiOnay: true }));
    assert.deepEqual([await h.gelen(), await h.firmada(), await h.teslim(), await toplam(h.malzemeId)], [{ red: 3, serbest: 2 }, { serbest: -2 }, 5, 3]);
    const b = await kayitsiz({ serbest: 20, red: 10 }, 'baska');
    red(await kabulEt([b.satir(15, {}, { miktar: '30' })]), 409, /karışık \(10 red, 20 serbest\); bu miktarları ayrı satırlarda/);
    red(await kabulEt([b.satir(5, { parti: { tedarikciPartiNo: 'ORN-X' }, malzemeId: b.malzemeId, farkliKartOnayi: true })]), 400, /kendi lotuyla döner/);
  });
  test('gönderimi kayıtlı olmayan dönüş, firmadakinin hepsi serbest: bugünkü gibi, eksiye onayla', async () => {
    const f = await kayitsiz({ serbest: 4 }, 'baska');
    red(await kabulEt([f.satir(6)]), 409, /Yetersiz stok/);
    const c = tamam(await kabulEt([f.satir(6)], { eksiOnay: true }));
    assert.equal(c.uyarilar, undefined);
    assert.deepEqual([await f.gelen(), await f.firmada()], [{ serbest: 6 }, { serbest: -2 }]);
  });
  test('gönderimi kayıtlı olmayan, firmadakinden çok yazılmış dönüşün iptali: firmanın eksisi sorulur, onaylanınca red firmadadır', async () => {
    const f = await kayitsiz({ serbest: 6 }, 'ayni');
    const c = tamam(await kabulEt([f.satir(8, { partiId: f.partiId })], { eksiOnay: true }));
    await kararVer({ partiId: f.partiId } as Gonderim, 'red', 8);
    red(await duzelt(c, []), 409, /Yetersiz stok/);
    assert.deepEqual([await f.gelen(), await f.firmada()], [{ red: 8 }, { serbest: -2 }]);
    tamam(await istek('POST', `/stok/mal-kabuller/${String(c.belge.id)}/duzelt`, { satirlar: [], eksiOnay: true }));
    assert.deepEqual([await f.gelen(), await f.firmada(), await toplam(f.malzemeId)], [{}, { red: 8, serbest: -2 }, 6]);
  });
  test('dönen parçanın lotu sonradan karar aldıysa düzeltme lotu korur; firmada kalan red onun yerine geçmez', async () => {
    const f = await kayitsiz({ serbest: 10 }, 'baska');
    const c = tamam(await kabulEt([f.satir(5)]));
    const lot = await tek('SELECT parti_id::int AS id FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1', [c.belge.id]);
    await kararVer({ partiId: lot } as Gonderim, 'red', 2);
    await kararVer({ partiId: f.partiId } as Gonderim, 'red', 4);
    const d = tamam(await duzelt(c, [f.satir(4)]));
    assert.equal(await tek('SELECT parti_id::int AS id FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1', [d.belge.id]), lot);
    assert.deepEqual([await f.gelen(), await f.firmada(), await f.teslim()], [{ red: 2, serbest: 2 }, { red: 4, serbest: 2 }, 4]);
  });
  test('aynı lottan kayıtlı gönderim varken elle yazılan dönüş gönderime yazılır, kalanı düşer', async () => {
    const g = await giden({ miktar: 6 });
    await koy({ malzemeId: g.malzemeId, partiId: g.partiId, konumId: g.fasonKonumId }, 4);
    await kararVer(g, 'red', 5);
    tamam(await kabulEt([{ ...kabulSatiri(g, 5), siparisSatirId: await siparis(g.firmaId, g.malzemeId, 10) }]));
    assert.deepEqual([await kaliteler(g.malzemeId, g.fasonKonumId), (await kalem(g.donusId)).kabul], [{ serbest: 5 }, 5]);
  });

  test('T26 red parça fasondan dönünce, düzeltilince ya da firmada hurdası geri alınınca kararın sahibi değişmez; karar bekleyen dönüş giriş kontrolü satırı olmaz', async (t) => {
    const g = await giden();
    const [karar] = await kararVer(g, 'red');
    karantinaSahibiCozucusuKaydet(async (_db, idler) => new Map(idler.filter((id) => id === karar!.hareketId).map((id) => [id, { kimlik: 'ORN-U', birakmaz: false }])));
    t.after(() => { karantinaSahibiCozucusuKaydet(null); });
    const yalnizKarar = async (ne: string) => {
      const { paylar, belirsiz } = (await o().vt.tx((db) => lotlarinRedPaylari(db, [g.partiId!]))).get(g.partiId!)!;
      assert.deepEqual([[...new Set(paylar.map((p) => p.sahip))], paylar.reduce((n, p) => n + p.miktar, 0n), belirsiz], [['ORN-U'], 10_000n, 0n], ne);
    };
    await yalnizKarar('karar');
    const c = tamam(await kabul(g, 10));
    await yalnizKarar('dönüş');
    tamam(await istek('POST', `/stok/mal-kabuller/${String(c.belge.id)}/duzelt`, { satirlar: [] }));
    await yalnizKarar('düzeltme');
    const h = tamam(await hurda(g.donusId, 10));
    tamam(await hurdaGeriAl(h.hareketId));
    await yalnizKarar('hurda geri alındı');
    tamam(await geriAl(g.kalemId));
    await yalnizKarar('çıkış geri alındı');
    const b = await giden();
    await kararVer(b, 'karar_bekliyor');
    const d = tamam(await kabul(b, 10));
    assert.equal((await o().vt.tx((db) => girisKontroluSatirlari(db, null))).some((x) => x.partiId === b.partiId), false);
    tamam(await istek('POST', `/stok/mal-kabuller/${String(d.belge.id)}/duzelt`, { satirlar: [] }));
  });

  test('T18 çıkmamış gönderim listeden kalkınca dönüşü de kalkar; dönüş tek başına kalkmaz; iş iptalinde ikisi listeye döner', async () => {
    const p = await parca();
    const firmaId = await firma();
    const c = tamam(await gonder(p, firmaId, 10, { tasima: 'biz' }));
    const kaldir = (id: number) => istek('POST', `/sevkiyat/bekleyenler/${String(id)}/kaldir`);
    red(await kaldir(c.donusKalemId), 409, /tek başına listeden kaldırılmaz/);
    const isId = await isAc(c.kalemId, firmaId, false);
    tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/iptal-et`));
    assert.deepEqual([(await kalem(c.kalemId)).kalkti, (await kalem(c.donusKalemId)).kalkti], [false, false]);
    tamam(await kaldir(c.kalemId));
    assert.deepEqual([(await kalem(c.kalemId)).kalkti, (await kalem(c.donusKalemId)).kalkti, await toplam(p.malzemeId)], [true, true, 10]);
  });

  test('T18b araçla alınıp depoya kabul edilmeyen dönüş, işi günler önce bitmiş olsa da sevkiyat işlerinde bekler', async () => {
    const p = await parca(), firmaId = await firma(), c = tamam(await gonder(p, firmaId, 10, { tasima: 'biz' }));
    const gidis = await isAc(c.kalemId, firmaId, true);
    tamam(await cikis(c.kalemId));
    const bitir = async (isId: number) => tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/durum`, { durum: 'tamamlandi', tarih: bugun(), not: null }));
    await bitir(gidis);
    const donus = await isAc(c.donusKalemId, firmaId, false);
    await bitir(donus);
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum_zamani = now() - interval '10 days', tarih = current_date - 10 WHERE id = ANY($1::int[])", [[gidis, donus]]);
    const { satirlar } = tamam(await istek<{ satirlar: { kalemId: number | null }[] }>('GET', `/sevkiyat/isler-tablosu?baslangic=${bugun()}&bitis=${bugun()}`));
    assert.equal(satirlar.filter((x) => x.kalemId === c.donusKalemId).length, 1);
  });

  test('T19 araçla giden gönderim depodan çıkmadan teslim edildi yapılamaz', async () => {
    const p = await parca();
    const firmaId = await firma();
    const c = tamam(await gonder(p, firmaId, 10, { tasima: 'biz' }));
    const isId = await isAc(c.kalemId, firmaId, false);
    const bitir = () => istek('POST', `/sevkiyat/isler/${String(isId)}/durum`, { durum: 'tamamlandi', tarih: bugun(), not: null });
    red(await bitir(), 422, /gidiş kalemi depodan (geçmedi|çıkmadı)/);
    tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/tetikle`));
    red(await bitir(), 422, /gidiş kalemi depodan (geçmedi|çıkmadı)/);
    assert.equal(await toplam(p.malzemeId), 10);
    tamam(await cikis(c.kalemId));
    tamam(await bitir());
  });

  test('T20 aynı anda iki istekten biri yazar: çıkış, kabul, hurda ve geri alma stoğu bir kez oynatır', async () => {
    const firmaId = await firma();
    const p = await parca(20);
    const k = await yuklenecek(p, firmaId);
    assert.deepEqual(durumlar(await yarisan(k, [() => cikis(k), () => cikis(k)])), [200, 409]);
    const fasonKonumId = await fasonKonumu(firmaId);
    assert.equal(await miktar(p.malzemeId, fasonKonumId), 10);

    const a = await giden();
    assert.deepEqual(durumlar(await yarisan(a.kalemId, [() => kabul(a, 10), () => kabul(a, 10)])).filter((d) => d === 200).length, 1);
    assert.deepEqual([(await kalem(a.donusId)).kabul, await miktar(a.malzemeId, a.fasonKonumId), await toplam(a.malzemeId)], [10, 0, 10]);

    const b = await giden();
    const iki = await yarisan(b.kalemId, [() => kabul(b, 6), () => hurda(b.donusId, 6)]);
    assert.equal(iki.filter((x) => x.durum === 200).length, 1, JSON.stringify(iki.map((x) => x.govde.mesaj)));
    assert.deepEqual([(await kalem(b.donusId)).kabul, await miktar(b.malzemeId, b.fasonKonumId)], [6, 4]);

    const c = await giden();
    const uc = await yarisan(c.kalemId, [() => kabul(c, 10), () => geriAl(c.kalemId)]);
    assert.equal(uc.filter((x) => x.durum === 200).length, 1, JSON.stringify(uc.map((x) => x.govde.mesaj)));
    assert.deepEqual([await miktar(c.malzemeId, c.fasonKonumId), await toplam(c.malzemeId)], [0, 10]);
  });

  test('T21 partisiz kart, ondalık miktar ve aynı partiden iki gönderim', async () => {
    const g = await giden({ miktar: 2.5, parca: await parca(4, { partisiz: true, malzemeId: await kart({ birim: 'metre' }) }) });
    assert.equal(g.partiId, null);
    assert.deepEqual([await miktar(g.malzemeId, g.konumId), await miktar(g.malzemeId, g.fasonKonumId)], [1.5, 2.5]);
    tamam(await kabul(g, 1.25));
    tamam(await hurda(g.donusId, 0.25));
    assert.deepEqual([(await kalem(g.donusId)).kabul, await miktar(g.malzemeId, g.fasonKonumId)], [1.5, 1]);
    const ikinci = await giden({ miktar: 1.5, firmaId: g.firmaId, parca: g });
    assert.equal(ikinci.fasonKonumId, g.fasonKonumId, 'firmanın tek fason konumu');
    red(await kabul(g, 1), 409, /birden çok gönderimi var/);
    tamam(await geriAl(ikinci.kalemId));
    tamam(await kabul(g, 1));
    assert.equal((await kalem(g.donusId)).kapali, true);
  });

  test('T22 gönderim arttıkça listelerin sorgu sayısı artmaz', async () => {
    const say = async (yol: string, sorgu = ''): Promise<number> => {
      const toplamSorgu = () => istekBoyutlari().find((b) => b.yontem === 'GET' && b.yol === `/api${yol}`)?.toplamSorgu ?? 0;
      tamam(await istek('GET', `${yol}${sorgu}`));
      const once = toplamSorgu();
      tamam(await istek('GET', `${yol}${sorgu}`));
      return toplamSorgu() - once;
    };
    const aralik = `?baslangic=${bugun()}&bitis=${bugun()}`;
    const olc = async () => [await say('/sevkiyat/tum-isler', aralik), await say('/stok/depo-sevk'), await say('/sevkiyat/bekleyenler'), await say('/stok/isler')];
    const siparisli = async () => { const p = await parca(); const f = await firma(); for (const tasima of ['biz', 'firma']) tamam(await gonder(p, f, 5, { siparisSatirId: await siparis(f, p.malzemeId, 20), tasima })); };
    await siparisli();
    const once = await olc();
    for (let i = 0; i < 4; i += 1) await siparisli();
    assert.deepEqual(await olc(), once);
  });

  const depoIsleri = async () => {
    const c = tamam(await istek<IslerCevabi>('GET', '/stok/isler'));
    assert.deepEqual(c.okunamayanlar, []);
    return c.satirlar;
  };
  // Kaynak başına en çok 50 satır gösterilir; önceki denemelerin açık dönüşleri yer kaplamasın.
  const eskileriKaldir = () => o().sahip.sorgu(
    "UPDATE sevkiyat_bekleyen SET kaldirildi = now(), kaldiran_kisi_id = $1 WHERE elle_turu = 'fason' AND yon = 'gelis' AND kaldirildi IS NULL AND depo_zamani IS NULL AND is_id IS NULL", [yoneticiId]);
  test('T23 Depo işleri: dönüş gidişten önce eylemsiz görünür; gidince Kabul et ve hurda gelir, kalanı ve giden miktarı yazar', async () => {
    await eskileriKaldir();
    const [p, firmaId] = [await parca(), await firma()];
    const yer = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [p.konumId]))!.kod;
    const g = tamam(await gonder(p, firmaId, 10, { tasima: 'biz', donusTarihi: bugun() }));
    const satir = async (id: number) => (await depoIsleri()).find((x) => x.anahtar === `sevk:${String(id)}`);
    const gun = bugun().split('-').reverse().join('.');
    const bekleyen = await satir(g.donusKalemId);
    assert.deepEqual([bekleyen?.tur, bekleyen?.durum, bekleyen?.miktar, bekleyen?.birim, bekleyen?.aciklama, bekleyen?.eylemler, bekleyen?.neden], ['fason', 'Önce gönderilir', '10', 'adet', `ORN kaplama · dönüş ${gun}`, [], 'Önce gönderilir.']);
    await isAc(g.kalemId, firmaId, true);
    const gidis = await satir(g.kalemId);
    assert.deepEqual([gidis?.nereden, gidis?.eylemler.map((e) => e.anahtar), gidis?.emirsizDonus], [yer, ['sevk-et'], undefined], 'gidiş parçanın durduğu yeri söyler');
    tamam(await cikis(g.kalemId));
    tamam(await hurda(g.donusKalemId, 3));
    const donen = await satir(g.donusKalemId);
    assert.deepEqual([donen?.durum, donen?.miktar, donen?.malzemeKod === null, donen?.emirsizDonus, donen?.aciklama], ['Fasonda', '7', false, true, `ORN kaplama · 10 adet gitti, 3 kapandı · dönüş ${gun}`]);
    assert.equal(donen?.kimden, 'Deneme Yönetici', 'gönderen kişi yazılır');
    const [once, sonra] = [Date.parse(donen?.zaman ?? ''), Date.now()];
    assert.ok(once > sonra - 60_000 && once <= sonra + 1000, 'an, gönderimin anıdır');
    assert.deepEqual(donen?.eylemler, [{ anahtar: 'kabul-et', kayitId: null }, { anahtar: 'fason-hurda', kayitId: g.donusKalemId }]);
    assert.equal(await satir(g.kalemId), undefined);
    assert.equal((await depoIsleri()).filter((x) => x.malzeme === donen?.malzeme).length, 1, 'parça listede tek satırdır');
  });

  test('T23 Mal kabul formunun satırı: yalnız firmadaki dönüş, firmanın konumu ve partisiyle; siparişliyse numarasıyla', async () => {
    await eskileriKaldir();
    const [p, firmaId] = [await parca(20), await firma()];
    const satirId = await siparis(firmaId, p.malzemeId, 10);
    const liste = async () => tamam(await istek<DepoSevkCevabi>('GET', '/stok/depo-sevk')).satirlar.filter((x) => x.malzemeId === p.malzemeId);
    const arac = tamam(await gonder(p, firmaId, 5, { tasima: 'biz' }));
    assert.deepEqual((await liste()).map((x) => [x.kalemId, x.is, x.neden]), [[arac.kalemId, 'cikis', 'Araca verilmesi bekleniyor. Beklenen: sevkiyat.']], 'araç bekleyen gidiş listededir (5416), dönüşü çıkana kadar yoktur');
    await isAc(arac.kalemId, firmaId, true);
    const yer = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [p.konumId]))!.kod;
    assert.deepEqual((await liste()).map((x) => [x.kalemId, x.is, x.emirsizGidis, x.emirsizDonus]), [[arac.kalemId, 'cikis', { konumKod: yer }, undefined]]);
    const g = await giden({ parca: p, firmaId, istek: { siparisSatirId: satirId } });
    const [donus] = (await liste()).filter((x) => x.is === 'kabul');
    assert.equal(donus?.kalemId, g.donusId);
    assert.deepEqual([donus?.emirsizDonus?.konumId, donus?.emirsizDonus?.partiId, donus?.siparisSatirId], [g.fasonKonumId, p.partiId, satirId]);
    assert.ok(donus?.emirsizDonus?.siparisNo);
    assert.equal((await depoIsleri()).find((x) => x.anahtar === `sevk:${String(g.donusId)}`)?.no, donus?.emirsizDonus?.siparisNo);
  });

  test('T23 Depo işleri siparişin gönderimle kapsanan miktarını ikinci kez beklemez; birimi çevrilemeyen satır uyarıyla kalır', async () => {
    const [p, firmaId] = [await parca(20), await firma()];
    const satirId = await siparis(firmaId, p.malzemeId, 10);
    const isi = async (id: number) => (await depoIsleri()).find((x) => x.anahtar === `siparis:${String(id)}`);
    assert.equal(Number((await isi(satirId))?.miktar), 10);
    await giden({ parca: p, firmaId, miktar: 4, istek: { siparisSatirId: satirId } });
    assert.equal(Number((await isi(satirId))?.miktar), 6);
    await giden({ parca: p, firmaId, miktar: 6, istek: { siparisSatirId: satirId } });
    assert.equal(await isi(satirId), undefined);
    const kilo = await siparis(firmaId, p.malzemeId, 10, 'kg');
    await giden({ parca: p, firmaId, miktar: 5, istek: { siparisSatirId: kilo } });
    const kalan = await isi(kilo);
    assert.equal(Number(kalan?.miktar), 10);
    assert.match(kalan?.aciklama ?? '', /Fasonda kayıtlı gönderim var\.$/);
  });

  test('T23 gönderme penceresinin seçenekleri yalnız gönderilebilir yeri, fason firmayı ve siparişin kapsanmayan kalanını verir', async () => {
    const secenek = (id: number, ad = 'yonetici') => istek<EmirsizFasonSecenekleriCevabi>('GET', `/stok/emirsiz-fason/secenekler?malzemeId=${String(id)}`, undefined, ad);
    const [p, firmaId] = [await parca(20), await firma()];
    const suren = await emirAc(p.malzemeId, 'planli');
    await koy({ ...p, konumId: await konum('karantina') }, 7);
    await koy({ ...p, konumId: await konum() }, 6, 'karar_bekliyor');
    await koy({ malzemeId: p.malzemeId, partiId: await parti(p.malzemeId, suren), konumId: await konum() }, 5);
    const satirId = await siparis(firmaId, p.malzemeId, 10);
    await siparis(firmaId, await kart(), 10); // başka parçanın siparişi önerilmez
    await giden({ parca: p, firmaId, miktar: 4, istek: { siparisSatirId: satirId } });
    await o().sahip.sorgu("INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id) VALUES ($1, $1, $2, 1, $3, $4, $5, $6)",
      [`ORN-T-${String(p.malzemeId)}`, p.malzemeId, p.partiId, p.konumId, await konum(), yoneticiId]);
    const c = tamam(await secenek(p.malzemeId));
    assert.deepEqual(c.yerler.map((y) => [y.konumId, y.partiId, y.miktar]), [[p.konumId, p.partiId, '15']], 'karantina, serbest olmayan, süren emrin partisi, firmanın konumu ve yoldaki parça önerilmez');
    assert.equal(c.birim, 'adet');
    assert.ok(c.firmalar.some((f) => f.id === firmaId));
    assert.deepEqual(c.siparisler.filter((x) => x.firmaId === firmaId).map((x) => [x.siparisSatirId, Number(x.kalan), x.birim]), [[satirId, 6, 'adet']]);
    acikNcrPartiCozucusuKaydet(async (_db, idler) => new Set(idler));
    try { assert.deepEqual(tamam(await secenek(p.malzemeId)).yerler, [], "açık NCR'li parti"); } finally { acikNcrPartiCozucusuKaydet(async () => new Set()); }
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 13)', [p.malzemeId, suren]);
    const ayrilinca = Number(tamam(await secenek(p.malzemeId)).yerler[0]?.miktar);
    assert.ok(ayrilinca < 15, `başka işe ayrılan düşülür: ${String(ayrilinca)}`);
    red(await gonder(p, firmaId, ayrilinca + 1), 409, /başka işe ayrılmamış/);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [p.malzemeId]);
    // Önerilen en büyük miktar gerçekten gider.
    tamam(await gonder(p, firmaId, Number(c.yerler[0]!.miktar)));
    assert.deepEqual(tamam(await secenek(p.malzemeId)).yerler, []);
    assert.deepEqual(tamam(await secenek(await kart({ tur: 'hizmet' }))).yerler, []);
    red(await secenek(2_000_000_000), 404, /Malzeme kartı bulunamadı/);
    assert.equal((await secenek(p.malzemeId, await roldekiKisi('kalite'))).durum, 403);
  });

  test('bağ kurulu değilken sipariş adayı gizlenmez, uyarıyla kalır', async () => {
    const p = await parca();
    const firmaId = await firma();
    const satir = await siparis(firmaId, p.malzemeId, 10);
    tamam(await gonder(p, firmaId, 10, { siparisSatirId: satir }));
    siparisKarsiligiCozucusuKaydet(null);
    try { assert.equal((await aday(satir))?.ilerleme, 'Fasonda kayıtlı gönderim var'); } finally { siparisKarsiligiCozucusuKaydet(gonderiminSiparisKarsiligi); }
    assert.equal(await aday(satir), undefined);
  });

  test('5459: müşterinin malzemesi başka kartla dönünce mal kabul söyler; bizim malda ve dönen kart da aynı müşterininse söylemez', async () => {
    const f = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) SELECT 'ORN Sahip', 'musteri', min(id) FROM kisi RETURNING id");
    const sahiplen = (no: number) => o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', '{"tedarik": ["Müşteri malzemesi"]}') WHERE no = $1`, [no, f]);
    const don = async (giden_: 'musteri' | 'bizim', donen: 'musteri' | 'bizim') => {
      const [ham, kapli] = [await kart({ birim: 'adet' }), await kart({ birim: 'adet' })];
      const g = await giden({ parca: await parca(10, { malzemeId: ham }) });
      if (giden_ === 'musteri') await sahiplen(ham);
      if (donen === 'musteri') await sahiplen(kapli);
      const c = tamam(await kabulEt([{ malzemeId: kapli, miktar: '10', fason: { malzemeId: ham, konumId: g.fasonKonumId, partiId: g.partiId, miktar: '10' } }]));
      return ((c as { uyarilar?: string[] }).uyarilar ?? []).filter((u) => u.includes('müşterinin gönderdiği')).length;
    };
    assert.deepEqual([await don('musteri', 'bizim'), await don('bizim', 'bizim'), await don('musteri', 'musteri')], [1, 0, 0]);
  });

  test('5459: birlikte seçilen kartta firmaya giden müşteri lotu orada ve dönünce müşterinindir; bizimki bizim kalır', async () => {
    const f = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) SELECT 'ORN Lot sahibi', 'musteri', min(id) FROM kisi RETURNING id");
    const ham = await kart({ birim: 'adet' });
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', '{"tedarik": ["Satın alma", "Müşteri malzemesi"]}') WHERE no = $1`, [ham, f]);
    const [bizim, onun] = [await parca(10, { malzemeId: ham }), await parca(10, { malzemeId: ham })];
    await o().sahip.sorgu('INSERT INTO stok_parti_sahibi (parti_id, sahip_firma_id, kisi_id) VALUES ($1, $2, $3)', [onun.partiId, f, yoneticiId]);
    const eldeki = async () => (await o().sahip.sorgu<{ f: number | null; m: number }>(
      `SELECT s.sahip_firma_id AS f, sum(b.miktar)::float8 AS m FROM stok_bakiye b LEFT JOIN stok_parti_sahibi s ON s.parti_id = b.parti_id
        WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1 ORDER BY 1 NULLS FIRST`, [ham])).map((x) => [x.f, x.m]);
    for (const p of [onun, bizim]) {
      const g = await giden({ parca: p });
      assert.deepEqual(await eldeki(), [[null, 10], [f, 10]], 'firmada');
      // Dönen, yeni lotla ve gittiği lotla.
      tamam(await kabulEt([{ malzemeId: ham, miktar: '4', fason: { malzemeId: ham, konumId: g.fasonKonumId, partiId: g.partiId, miktar: '4' } }]));
      tamam(await kabul(g, 6));
      assert.deepEqual(await eldeki(), [[null, 10], [f, 10]], 'dönünce');
    }
  });
});
