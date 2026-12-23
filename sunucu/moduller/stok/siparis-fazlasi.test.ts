import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { istekBoyutlari } from '#cekirdek/istek-olcumu.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { FazlaAyrintisiCevabi } from '#paylasilan/sozlesme/fazla.ts';
import type { MalKabulSatirlariCevabi } from '#paylasilan/sozlesme/stok-mal-kabul-satirlari.ts';
import { kabulAsimiAyrintisi, type IslerCevabi, type MalKabulAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { siparisFazlalari } from '../satin-alma/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { IS_OKUYUCULARI, isler } from './servis.ts';

// 4827 D2: siparişten fazla gelen kalem siparişte, mal kabulde ve depo işlerinde aynı sayıyla görünür; düzeltilince hepsinden kalkar, "Fazla
// doğru" ya da kaydederken verilen onay kapatır. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
interface Satir { malzemeId: number; miktar: string; siparisSatirId: number; siparisMiktari?: string; parti?: { tedarikciPartiNo: string }; partiId?: number }
interface Onay { siparisSatirId: number; fazla: string | null; tekrar: boolean }

describe('4827 siparişten fazla (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  let kisi = 0, sira = 0, talepSira = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const post = async (url: string, payload: object, { kimlik = randomUUID() as string, ad = 'depo' } = {}) => {
    const c = await app.inject({ method: 'POST', url: `/api${url}`, headers: { cookie: cerezler.get(ad)!, [ISTEK_KIMLIGI_BASLIGI]: kimlik }, payload });
    const govde = c.json() as { belge?: { id: number; no: string }; kod?: string; alan?: string; mesaj?: string; ayrinti?: unknown };
    const asim = kabulAsimiAyrintisi.safeParse(govde.ayrinti);
    return { durum: c.statusCode, govde, asim: asim.success ? asim.data.kabulAsimi : [] };
  };
  type Cevap = Awaited<ReturnType<typeof post>>;
  const onayi = (c: Cevap): Onay[] => c.asim.map((x) => ({ siparisSatirId: x.siparisSatirId, fazla: x.fazla, tekrar: x.tekrar }));
  const yazildi = (c: Cevap): number => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde.belge!.id; };
  async function kart(ek: { tur?: string; birimKg?: number } = {}): Promise<number> {
    sira += 1;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('FZL-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, birim_agirlik_kg, hizmet_yonu)
       VALUES ($1, $2, 'FZL-DNM-', $3, 'aktif', $4, $5, $5, $6, $7) RETURNING no`,
      [`fzl-dnm-${sira}`, ek.tur ?? 'hammadde', sira, JSON.stringify({ id: `fzl-dnm-${sira}`, com: { ad: `Deneme ORN-sac ${sira}`, birim: 'adet' } }), kisi, ek.birimKg ?? null, ek.tur === 'hizmet' ? 'alinan' : null]))!.no;
  }
  async function siparis(malzemeNo: number, miktar: string, birim = 'adet'): Promise<number> {
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const s = o().sahip;
    await s.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi')", [t, 97000 + (talepSira += 1), kisi]);
    await s.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, malzemeNo]);
    await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'Deneme ORN-sac', $3)", [t, kl, katalog]);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi, tedarikci_adi) VALUES ($1, $2, 'TRY', current_date, 'ORN Celik')", [t, tk]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    return (await s.tek<{ id: number }>('INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, $4, $5) RETURNING id', [t, tk, kl, miktar, birim]))!.id;
  }
  async function kalem(miktar: string): Promise<{ m: number; ss: number; satir: (n: string, ek?: Partial<Satir>) => Satir }> {
    const m = await kart();
    const ss = await siparis(m, miktar);
    return { m, ss, satir: (n, ek = {}) => ({ malzemeId: m, miktar: n, siparisSatirId: ss, ...ek }) };
  }
  const kabul = (satirlar: Satir[], asimOnayi?: Onay[], secenek?: { kimlik?: string; ad?: string }) => post('/stok/mal-kabul', { tur: 'satin_alma', satirlar, ...(asimOnayi ? { asimOnayi } : {}) }, secenek);
  const duzelt = (id: number, satirlar: Satir[], asimOnayi?: Onay[]) => post(`/stok/mal-kabuller/${String(id)}/duzelt`, { satirlar, ...(asimOnayi ? { asimOnayi } : {}) });
  const oku = async <T,>(url: string, ad = 'depo'): Promise<T> => {
    const c = await app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie: cerezler.get(ad)! } });
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as T;
  };
  // Onaysız yazılmış fazla: 4820'den önceki kayıtlar ve sipariş miktarı sonradan azaltılanlar böyledir.
  const fazlaYaz = async (ss: number, m: number, ...miktarlar: string[]): Promise<number[]> => {
    const satirIdler: number[] = [];
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = miktar + 1000 WHERE id = $1', [ss]);
    for (const x of miktarlar) satirIdler.push(yazildi(await kabul([{ malzemeId: m, miktar: x, siparisSatirId: ss }])));
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = miktar - 1000 WHERE id = $1', [ss]);
    return satirIdler;
  };
  const ayrinti = (ss: number) => oku<FazlaAyrintisiCevabi>(`/stok/fazla?siparisSatirId=${String(ss)}`);
  const isSatiri = async (ss: number) => (await oku<IslerCevabi>('/stok/isler')).satirlar.find((x) => x.anahtar === `fazla:siparis:${String(ss)}`);
  // Dört yerin gösterdiği fazla: sipariş, mal kabul listesi, belge ayrıntısı, depo işi.
  const dortYer = async (ss: number, m: number, belge: number) => {
    const s = (await siparisFazlalariOku(ss))?.ozet;
    const l = (await oku<MalKabulSatirlariCevabi>(`/stok/mal-kabul-satirlari?malzemeId=${String(m)}`)).satirlar.find((x) => x.malKabulId === belge);
    const b = (await oku<MalKabulAyrintiCevabi>(`/stok/mal-kabuller/${String(belge)}`)).satirlar[0];
    return [s?.fazla ?? null, l?.fazla?.fazla ?? null, b?.fazla?.fazla ?? null, (await isSatiri(ss))?.miktar ?? null];
  };
  const siparisFazlalariOku = async (ss: number) => (await o().vt.tx((db) => siparisFazlalari(db, [ss]))).get(ss);
  const dogru = (ss: number, a: Pick<FazlaAyrintisiCevabi, 'ozet' | 'bildirimIdler'>, ek: object = {}, ad = 'depo') =>
    post('/stok/fazla/dogru', { siparisSatirId: ss, fazla: a.ozet?.fazla ?? null, bildirimIdler: a.bildirimIdler, ...ek }, { ad });

  before(async () => {
    ortam = await testVeritabaniKur('stok_siparis_fazlasi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const rol = async (kod: string) => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    const [depo, operator, yon] = [await rol('depo'), await rol('operator'), await rol('yonetici')];
    for (const i of ['stok.giris', 'stok.geri-al']) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [depo, i]);
    for (const [ad, r] of [['depo', depo], ['depo2', depo], ['operator', operator]] as const) {
      await ortam.vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, kisi, k, r);
        await rolAl(db, kisi, k, yon);
      });
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
      assert.equal(g.statusCode, 200);
      cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'FZL-KRN', 'karantina' FROM stok_konum WHERE kod = 'KABUL'");
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('7 lik siparişe 14: dört yerde +7; 7 ye düzeltince dördünden kalkar; tam ve eksik teslimde fazla yok', async () => {
    const { m, ss, satir } = await kalem('7');
    const [belge] = await fazlaYaz(ss, m, '14');
    assert.deepEqual(await dortYer(ss, m, belge!), ['7', '7', '7', '7']);
    const is = (await isSatiri(ss))!;
    assert.deepEqual([is.tur, is.no, is.birim, is.durum, is.eylemler.map((e) => e.anahtar)], ['fazla', '', 'adet', 'Fazla', ['incele']]);
    assert.match(is.aciklama, /İstenen 7, gelen 14 adet\. Son kayıt: Deneme depo\./);
    const yeni = yazildi(await duzelt(belge!, [satir('7')]));
    assert.deepEqual(await dortYer(ss, m, yeni), [null, null, null, null]);
    assert.deepEqual((await dortYer(ss, m, belge!)).slice(1, 3), [null, null], 'düzeltilmiş belgede rozet yok');
    assert.deepEqual(await ayrinti(ss), { belgeNo: null, kalemAdi: null, firmaAd: null, ozet: null, hareketler: [], bildirimIdler: [] });
    const az = await kalem('7');
    yazildi(await kabul([az.satir('4')]));
    assert.equal(await siparisFazlalariOku(az.ss), undefined);
  });

  test('5 + 4, sipariş 7: +2; iki hareket en yenisi üstte, düzeltilebilen belgede engel yok', async () => {
    const { m, ss } = await kalem('7');
    const [ilk, son] = await fazlaYaz(ss, m, '5', '4');
    const a = await ayrinti(ss);
    assert.deepEqual([a.ozet?.istenen, a.ozet?.gerceklesen, a.ozet?.fazla, a.ozet?.durum, a.firmaAd], ['7', '9', '2', 'acik', 'ORN Celik']);
    assert.deepEqual(a.hareketler.map((h) => [h.tur, h.malKabulId, Number(h.miktar), h.kisiAd, h.engel]), [['teslim', son, 4, 'Deneme depo', null], ['teslim', ilk, 5, 'Deneme depo', null]]);
  });

  test('"Fazla doğru" kapatır; 1 daha gelince yeniden açılır; düzeltmeyle azalınca kapalı kalır', async () => {
    const { m, ss, satir } = await kalem('7');
    const [ilk] = await fazlaYaz(ss, m, '12');
    const c = await dogru(ss, await ayrinti(ss), { aciklama: 'ORN yedek' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([(await ayrinti(ss)).ozet?.durum, (await ayrinti(ss)).ozet?.kabul?.kisiAd, (await ayrinti(ss)).ozet?.kabul?.aciklama, await isSatiri(ss)], ['kabul', 'Deneme depo', 'ORN yedek', undefined]);
    const azalan = yazildi(await duzelt(ilk!, [satir('10')]));
    assert.deepEqual([(await ayrinti(ss)).ozet?.fazla, (await ayrinti(ss)).ozet?.durum], ['3', 'kabul']);
    await fazlaYaz(ss, m, '1');
    assert.deepEqual([(await ayrinti(ss)).ozet?.fazla, (await ayrinti(ss)).ozet?.durum, (await isSatiri(ss))?.miktar], ['4', 'acik', '4'], 'kabul edilenden az olsa da yeni gelen mal görülmemiştir');
    assert.ok(azalan > 0);
  });

  test('aynı günü taşıyan iki ayrı düzeltme tek hareket sayılmaz: 9, 5, yeniden 9 ikinci kabulü yazar ve son onaylayan görünür', async () => {
    const { ss, satir } = await kalem('7');
    const ilk = yazildi(await kabul([satir('9')], onayi(await kabul([satir('9')]))));
    const azalan = yazildi(await duzelt(ilk, [satir('5')]));
    assert.equal((await ayrinti(ss)).ozet, null);
    const yeniden = (asimOnayi?: Onay[]) => post(`/stok/mal-kabuller/${String(azalan)}/duzelt`, { satirlar: [satir('9')], ...(asimOnayi ? { asimOnayi } : {}) }, { ad: 'depo2' });
    yazildi(await yeniden(onayi(await yeniden())));
    const kayitlar = await o().sahip.sorgu<{ gun: number; kabul: number }>(
      'SELECT count(DISTINCT zaman)::int AS gun, (SELECT count(*)::int FROM satin_alma_fazla_kabulu WHERE siparis_satiri_id = $1) AS kabul FROM satin_alma_teslim WHERE siparis_satiri_id = $1', [ss]);
    assert.deepEqual(kayitlar, [{ gun: 1, kabul: 2 }]);
    const a = await ayrinti(ss);
    assert.deepEqual([a.ozet?.fazla, a.ozet?.durum, a.ozet?.kabul?.kisiAd], ['2', 'kabul', 'Deneme depo2']);
  });

  test('kabul sipariş miktarı değişince ve fazla bir kez kapanınca geçmez', async () => {
    const a = await kalem('7');
    await fazlaYaz(a.ss, a.m, '9');
    assert.equal((await dogru(a.ss, await ayrinti(a.ss))).durum, 200);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 8 WHERE id = $1', [a.ss]);
    assert.deepEqual([(await ayrinti(a.ss)).ozet?.fazla, (await ayrinti(a.ss)).ozet?.durum], ['1', 'acik']);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 7 WHERE id = $1', [a.ss]);
    assert.deepEqual([(await ayrinti(a.ss)).ozet?.fazla, (await ayrinti(a.ss)).ozet?.durum], ['2', 'kabul'], 'kişinin gördüğü miktara dönünce kabulü yine geçer');
    const b = await kalem('7');
    const [belge] = await fazlaYaz(b.ss, b.m, '9');
    assert.equal((await dogru(b.ss, await ayrinti(b.ss))).durum, 200);
    yazildi(await duzelt(belge!, []));
    await fazlaYaz(b.ss, b.m, '9');
    assert.equal((await ayrinti(b.ss)).ozet?.durum, 'acik');
  });

  test('pencere açıkken fazla değişirse 409 ve kabul yazılmaz; ikinci "Fazla doğru" da 409; yetkisize 403', async () => {
    const { m, ss } = await kalem('7');
    await fazlaYaz(ss, m, '9');
    const gorulen = await ayrinti(ss);
    await fazlaYaz(ss, m, '1');
    const kabulSayisi = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM satin_alma_fazla_kabulu WHERE siparis_satiri_id = $1', [ss]))!.n;
    assert.deepEqual([(await dogru(ss, gorulen)).durum, await kabulSayisi()], [409, 0]);
    const simdi = await ayrinti(ss);
    const l = await Promise.all([dogru(ss, simdi), dogru(ss, simdi, {}, 'depo2')]);
    assert.deepEqual([l.map((x) => x.durum).sort(), await kabulSayisi()], [[200, 409], 1]);
    assert.equal((await dogru(ss, simdi, {}, 'operator')).durum, 403);
  });

  test('fazlayla düzeltilen belgede rozet yalnız yeni belgededir; depo işi en son kaydı gösterir', async () => {
    const { m, ss, satir } = await kalem('7');
    const [ilk, ikinci] = await fazlaYaz(ss, m, '9', '3');
    const son = (await ayrinti(ss)).hareketler[0]!;
    assert.deepEqual([son.malKabulId, (await isSatiri(ss))?.zaman], [ikinci, son.zaman]);
    const soru = await duzelt(ikinci!, [satir('2')]);
    const yeni = soru.durum === 200 ? yazildi(soru) : yazildi(await duzelt(ikinci!, [satir('2')], onayi(soru)));
    assert.deepEqual([(await dortYer(ss, m, ikinci!)).slice(1, 3), (await dortYer(ss, m, yeni)).slice(1, 3), (await dortYer(ss, m, ilk!)).slice(1, 3)], [[null, null], ['4', '4'], ['4', '4']]);
  });

  test('"Fazla doğru" mal kabul yetkisiyle verilmez: ayrıntı okunur, kabul 403', async () => {
    const { m, ss } = await kalem('7');
    await fazlaYaz(ss, m, '9');
    const rol = (await o().sahip.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'operator'"))!.id;
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'stok.giris') ON CONFLICT DO NOTHING", [rol]);
    try {
      const a = await oku<FazlaAyrintisiCevabi>(`/stok/fazla?siparisSatirId=${String(ss)}`, 'operator');
      assert.equal(a.ozet?.fazla, '2');
      assert.equal((await dogru(ss, a, {}, 'operator')).durum, 403);
    } finally {
      await o().sahip.sorgu("DELETE FROM rol_islemi WHERE rol_id = $1 AND islem = 'stok.giris'", [rol]);
    }
  });

  test('sipariş o anda değiştiriliyorsa "Fazla doğru" bekler ve eski sayıyı kabul etmez', async () => {
    const { m, ss } = await kalem('7');
    await fazlaYaz(ss, m, '9');
    const gorulen = await ayrinti(ss);
    const { istek } = await o().vt.tx(async (db) => {
      await db.sorgu('SELECT t.id FROM satin_alma_talep t JOIN satin_alma_siparis_satiri s ON s.talep_id = t.id WHERE s.id = $1 FOR UPDATE OF t', [ss]);
      await db.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 6 WHERE id = $1', [ss]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const istek = dogru(ss, gorulen);
      const bekleyen = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND $1 = ANY(pg_blocking_pids(pid))', [pid]))!.n;
      for (let i = 0; i < 100 && (await bekleyen()) === 0; i += 1) await new Promise((r) => { setTimeout(r, 20); });
      return { istek };
    });
    assert.equal((await istek).durum, 409);
    assert.deepEqual([(await ayrinti(ss)).ozet?.fazla, (await ayrinti(ss)).ozet?.durum], ['3', 'acik']);
  });

  test('mal kabulde verilen onay kabul sayılır: siparişte görünür, depo işi açmaz', async () => {
    const { m, ss, satir } = await kalem('7');
    const c = await kabul([satir('9')]);
    assert.equal(c.durum, 409);
    const belge = yazildi(await kabul([satir('9')], onayi(c)));
    assert.deepEqual(await dortYer(ss, m, belge), ['2', '2', '2', null]);
    assert.deepEqual([(await ayrinti(ss)).ozet?.durum, (await ayrinti(ss)).ozet?.kabul?.kisiAd], ['kabul', 'Deneme depo']);
    const d = await kabul([satir('3')]);
    assert.equal(d.durum, 409);
    yazildi(await kabul([satir('3')], onayi(d)));
    assert.deepEqual([(await ayrinti(ss)).ozet?.fazla, (await ayrinti(ss)).ozet?.durum, await isSatiri(ss)], ['5', 'kabul', undefined], 'ikinci onay toplam fazlayı kabul eder');
  });

  test('karttan çevrilen miktarın yuvarlama farkı fazla değildir', async () => {
    const m = await kart({ birimKg: 3.3333 });
    const ss = await siparis(m, '33.33', 'kg');
    yazildi(await kabul([{ malzemeId: m, miktar: '10', siparisSatirId: ss }]));
    assert.equal(await siparisFazlalariOku(ss), undefined);
  });

  test('depo işlerinde fazla satırları öteki işlerin altında, en yenisi üstte; kaynağı okunamazsa tür okunamadı', async () => {
    const [a, b] = [await kalem('7'), await kalem('7')];
    await fazlaYaz(a.ss, a.m, '8');
    await fazlaYaz(b.ss, b.m, '8');
    const c = await oku<IslerCevabi>('/stok/isler');
    const yer = (ss: number) => c.satirlar.findIndex((x) => x.anahtar === `fazla:siparis:${String(ss)}`);
    assert.ok(yer(b.ss) < yer(a.ss));
    assert.ok(c.satirlar.findIndex((x) => x.tur === 'fazla') > c.satirlar.findLastIndex((x) => x.tur !== 'fazla'));
    assert.equal(c.sayilar.fazla, c.satirlar.filter((x) => x.tur === 'fazla').length);
    const k = (await o().vt.tx((db) => kullaniciYukle(db, kisi)))!;
    const bozuk = await o().vt.tx((db) => isler(db, k, { ...IS_OKUYUCULARI, fazla: () => Promise.reject(new Error('deneme')) }));
    assert.deepEqual([bozuk.okunamayanlar, bozuk.sayilar.fazla], [['fazla'], 0]);
  });

  test('depo işlerinin sorgu sayısı fazla kalemin sayısıyla büyümez', async () => {
    const toplam = () => istekBoyutlari().find((b) => b.yontem === 'GET' && b.yol === '/api/stok/isler')?.toplamSorgu ?? 0;
    const olc = async (): Promise<{ satir: number; sorgu: number }> => {
      await oku('/stok/isler');
      const once = toplam();
      const c = await oku<IslerCevabi>('/stok/isler');
      return { satir: c.sayilar.fazla, sorgu: toplam() - once };
    };
    const a = await kalem('7');
    await fazlaYaz(a.ss, a.m, '8');
    const az = await olc();
    for (let i = 0; i < 8; i += 1) { const k = await kalem('7'); await fazlaYaz(k.ss, k.m, '8'); }
    const cok = await olc();
    assert.equal(cok.satir, az.satir + 8);
    assert.ok(az.sorgu > 0);
    assert.equal(cok.sorgu, az.sorgu);
  });
});
