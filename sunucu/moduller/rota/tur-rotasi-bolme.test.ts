import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AdimGirdisi, KomutCevabi, SeceneklerCevabi } from '#paylasilan/sozlesme/rota.ts';
import { REWORK_CESIDI_KAPALI, REWORK_TURU_KAPALI } from '#paylasilan/sozlesme/emir-turleri.ts';
import type { SiparisAcilisiCevabi } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirIptalDinle } from '../uretim-emirleri/disari.ts';
import { PARTI_ROTASI_GECERSIZ } from '#paylasilan/sozlesme/emir-turleri.ts';
import { turunRotasiDegilIletisi } from './kurallar.ts';

const PARTI_BOL_KAPALI_RE = /Partilere bölme "Partilere dağıt" ile yapılır/;

// 3296: emir türü rotası. Siparişte aynı türden birden çok parti ve partiye elle rota (3296-3 a); farklı rotalı türe bölme, emirde adım
// başlamadıysa o türün rotasıyla ayrı emir açar, başladıysa reddedilir (3296-2 a). Veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
interface Hata { kod: string; mesaj: string }
interface Rotalar { rotalar: { id: number; ad: string; standart: boolean; surum: number }[] }
interface Emir { id: number; parti: number | null; tur: string; adet: number; kaynak: number | null; ust: number | null; proje: number | null; satir: number | null; surum: number }

describe('emir türü rotası: parti ve bölme (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let firmaId = 0;
  let makine = 0;
  let tipId = 0;
  let hammadde = 0;
  let sayac = 0;
  const c = { yazan: '', onayci: '' };

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({ method: yontem, url: `/api${url}`, payload: payload as object | undefined, headers: { cookie: cerez, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) } });
  async function tamam<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
    const r = await istek(cerez, yontem, url, payload);
    assert.equal(r.statusCode, 200, `${yontem} ${url}: ${r.body}`);
    return r.json();
  }
  async function giris(kullaniciAdi: string): Promise<string> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    return String(g.headers['set-cookie']).split(';')[0] ?? '';
  }
  const kart = async (tur: 'mamul' | 'hammadde'): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ornte-${sayac}`, tur, sayac, JSON.stringify({ id: `ornte-${sayac}`, com: { ad: 'Deneme malzeme' } }), yoneticiId]))!.no;
  };
  const adim = (): AdimGirdisi => ({
    opNo: null, operasyonTipiId: tipId, ad: 'Deneme adım', kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 30, birimSureDk: 2,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
    adaylar: [], bilesenler: [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }], yanUrunler: [],
  });
  async function yururlugeAl(urun: number, adimSayisi: number, rotaId?: number): Promise<number> {
    const { id } = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' }, ...(rotaId ? { rotaId } : {}) });
    const k = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/kaydet`, { surum: 1, aciklama: null, adimlar: Array.from({ length: adimSayisi }, adim) });
    const g = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/onaya-gonder`, { surum: k.surum });
    await tamam(c.onayci, 'POST', `/rota/revizyonlar/${id}/onayla`, { surum: g.surum, yururlugeAl: true });
    return id;
  }
  // Standart rota iki adımlı, FAI rotası üç adımlı: hangi revizyonun emre girdiği adım sayısından da okunur. Rota ilk türüyle açılır
  // (3411 a; adı türün adı), öteki türler eşleme ucuyla bağlanır.
  async function ikiRotaliUrun(turler: readonly string[] = ['fai']): Promise<{ urun: number; standart: number; fai: number; faiRota: number; standartRota: number }> {
    const urun = await kart('mamul');
    const standart = await yururlugeAl(urun, 2);
    const r = await tamam<Rotalar>(c.yazan, 'POST', `/rota/urunler/${urun}/rotalar`, { emirTuru: turler[0] });
    const faiRota = r.rotalar.find((x) => !x.standart)!;
    if (turler.length > 1) await tamam(c.onayci, 'POST', `/rota/urunler/${urun}/rotalar/${faiRota.id}/turler`, { emirTurleri: turler, surum: faiRota.surum });
    const fai = await yururlugeAl(urun, 3, faiRota.id);
    return { urun, standart, fai, faiRota: faiRota.id, standartRota: r.rotalar.find((x) => x.standart)!.id };
  }
  const siparisOnayla = async (malzemeNo: number, partiler: readonly { tur: string; adet: number; rotaId?: number }[]): Promise<number> => {
    sayac += 1;
    const id = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       VALUES ($1, 'taslak', $2, current_date, current_date + 30, 20, $3) RETURNING id`, [`ORN-TR-${sayac}`, firmaId, yoneticiId]);
    const miktar = partiler.reduce((t, p) => t + p.adet, 0);
    const satir = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, $3, 5) RETURNING id', [id, malzemeNo, miktar]);
    for (const [i, p] of partiler.entries()) {
      await o().sahip.sorgu('INSERT INTO siparisler_siparis_satiri_parti (satir_id, sira, emir_turu, adet, rota_id) VALUES ($1, $2, $3, $4, $5)',
        [satir, i + 1, p.tur, p.adet, p.rotaId ?? null]);
    }
    await tamam(c.yazan, 'POST', `/siparisler/${id}/onayla`, { surum: 1 });
    return satir;
  };
  const SECIM = `SELECT e.id, e.siparis_parti_id AS parti, e.emir_turu AS tur, e.adet, e.kaynak_rota_revizyonu_id AS kaynak, e.ust_emir_id AS ust,
                        e.proje_id AS proje, e.siparis_satiri_id AS satir, e.surum FROM uretim_emri e`;
  const emirler = async (satir: number): Promise<Emir[]> =>
    o().sahip.sorgu<Emir>(`${SECIM} WHERE e.siparis_satiri_id = $1 ORDER BY e.id`, [satir]);
  const emir = async (id: number): Promise<Emir> => (await o().sahip.tek<Emir>(`${SECIM} WHERE e.id = $1`, [id]))!;
  const bol = (id: number, g: { adet: number; emirTuru?: string; surum: number; birlesmeOpNo?: number; rotaId?: number }) =>
    istek(c.yazan, 'POST', `/adimli-emirler/${id}/bol`, { adimSira: 1, ...g });
  // 4282: partiye ayırma yalnız dağıtımla; rotası farklı parti ayrı emir, aynı rotalı parti alt parti olur.
  const dagit = (id: number, surum: number, partiler: readonly { adet: number; emirTuru?: string; rotaId?: number }[]) =>
    istek(c.yazan, 'POST', `/adimli-emirler/${id}/partilere-dagit`, { surum, partiler });
  type Dagitim = { altEmirIdleri: number[]; ayriEmirIdleri: number[]; anaIptal: boolean };

  before(async () => {
    ortam = await testVeritabaniKur('rota_tur_bolme');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Onaycı', kullaniciAdi: 'onayci', parola: PAROLA }));
    c.yazan = await giris('yonetici');
    c.onayci = await giris('onayci');
    firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    const merkez = await tamam<{ id: number }>(c.yazan, 'POST', '/is-merkezleri', { kod: 'ORN-IM', ad: 'Deneme merkez', aciklama: null });
    const istasyon = (await tamam<{ id: number }>(c.yazan, 'POST', '/istasyonlar', { kod: 'ORN-I', ad: 'Deneme istasyon', isMerkeziId: merkez.id })).id;
    makine = (await tamam<{ id: number }>(c.yazan, 'POST', '/makineler', { kod: 'ORN-M', ad: 'Deneme makine', istasyonId: istasyon })).id;
    const tipler = (await tamam<SeceneklerCevabi>(c.yazan, 'GET', '/rota/secenekler')).operasyonTipleri;
    tipId = (tipler.find((t) => t.kod === 'TRN') ?? tipler[0])!.id;
    hammadde = await kart('hammadde');
  });
  after(async () => { await ortam?.kaldir(); });

  test('3296-3 a: aynı türden iki parti iki emir açar; elle rotası verilen parti o rotayla, verilmeyen türün rotasıyla açılır', async () => {
    const { urun, standart, fai, faiRota } = await ikiRotaliUrun();
    const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 4 }, { tur: 'seri', adet: 6, rotaId: faiRota }, { tur: 'fai', adet: 2 }]);
    const e = await emirler(satir);
    assert.deepEqual(e.map((x) => [x.tur, x.adet, x.kaynak]), [['seri', 4, standart], ['seri', 6, fai], ['fai', 2, fai]]);
    assert.equal(new Set(e.map((x) => x.parti)).size, 3);
  });

  test('3296-2 a: başlamamış Seri emirden FAI partisi FAI rotasıyla ayrı emir açılır; ana emrin adedi partilere geçer', async () => {
    const { urun, fai } = await ikiRotaliUrun();
    const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
    const ana = (await emirler(satir))[0]!;
    const r = await dagit(ana.id, ana.surum, [{ adet: 3, emirTuru: 'fai' }, { adet: 7 }]);
    assert.equal(r.statusCode, 200, r.body);
    const cevap = r.json<Dagitim>();
    assert.deepEqual([cevap.ayriEmirIdleri.length, cevap.altEmirIdleri.length], [1, 1]);
    const yeni = await emir(cevap.ayriEmirIdleri[0]!);
    assert.deepEqual([yeni.tur, yeni.adet, yeni.kaynak, yeni.ust, yeni.proje, yeni.satir], ['fai', 3, fai, null, ana.proje, satir]);
    const adim = (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [yeni.id]))!.n;
    assert.equal(adim, 3);
    assert.equal((await emir(ana.id)).adet, 0);
  });

  test('3296-2 a: aynı rotalı türün partisi alt parti açılır', async () => {
    const { urun, standart } = await ikiRotaliUrun();
    const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
    const ana = (await emirler(satir))[0]!;
    const r = await dagit(ana.id, ana.surum, [{ adet: 2, emirTuru: 'numune' }, { adet: 8 }]);
    assert.equal(r.statusCode, 200, r.body);
    const cevap = r.json<Dagitim>();
    const kol = await emir(cevap.altEmirIdleri[0]!);
    assert.deepEqual([cevap.ayriEmirIdleri, kol.tur, kol.kaynak, kol.ust], [[], 'numune', standart, ana.id]);
  });

  test('3296-2 a: adımı başlamış emirden farklı rotalı türe bölme reddedilir, adet değişmez', async () => {
    const { urun } = await ikiRotaliUrun();
    const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
    const ana = (await emirler(satir))[0]!;
    await o().sahip.sorgu(
      `UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now()
        WHERE id = (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1)`, [ana.id]);
    const r = await dagit(ana.id, ana.surum, [{ adet: 3, emirTuru: 'fai' }, { adet: 7 }]);
    assert.equal(r.statusCode, 409, r.body);
    assert.match(r.json<Hata>().mesaj, /FAI türünün rotası bu emrinkinden farklı ve bu emirde adım başladı; FAI partisini yeni emir olarak açın/);
    assert.equal((await emir(ana.id)).adet, 10);
  });

  test('Risk K1: ana emre stoktan malzeme ayrılmışsa farklı rotalı türe bölme reddedilir, adet ve rezerve değişmez', async () => {
    const { urun } = await ikiRotaliUrun();
    const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
    const ana = (await emirler(satir))[0]!;
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 10)', [hammadde, ana.id]);
    const r = await dagit(ana.id, ana.surum, [{ adet: 3, emirTuru: 'fai' }, { adet: 7 }]);
    assert.equal(r.statusCode, 409, r.body);
    assert.match(r.json<Hata>().mesaj, /Bu emre stoktan malzeme ayrılmış; FAI partisi ayrı emir olarak ayrılırsa/);
    assert.equal((await emir(ana.id)).adet, 10);
    assert.equal((await emirler(satir)).length, 1);
  });

  test('Test T3: partide başka ürünün rotası ya da yürürlükte revizyonu olmayan rota elle seçildiyse parti türün rotasına düşer', async () => {
    const { urun, standart } = await ikiRotaliUrun();
    const baska = await ikiRotaliUrun();
    const r = await tamam<Rotalar>(c.yazan, 'POST', `/rota/urunler/${urun}/rotalar`, { emirTuru: 'numune' });
    const taslak = r.rotalar.find((x) => x.ad === 'Numune')!;
    const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 4, rotaId: baska.faiRota }, { tur: 'seri', adet: 6, rotaId: taslak.id }]);
    assert.deepEqual((await emirler(satir)).map((x) => [x.tur, x.adet, x.kaynak]), [['seri', 4, standart], ['seri', 6, standart]]);
  });

  test('5453: "Rework" türüne rota açılmaz ve bağlanmaz; eskiden bağlı olan rotada kalır', async () => {
    const { urun, faiRota } = await ikiRotaliUrun();
    const surum = async () => (await tamam<Rotalar>(c.yazan, 'GET', `/rota/urunler/${urun}`)).rotalar.find((x) => x.id === faiRota)!.surum;
    const yaz = async (turler: string[]) => istek(c.onayci, 'POST', `/rota/urunler/${urun}/rotalar/${faiRota}/turler`, { emirTurleri: turler, surum: await surum() });
    const yeni = await istek(c.yazan, 'POST', `/rota/urunler/${urun}/rotalar`, { emirTuru: 'rework' });
    assert.deepEqual([yeni.statusCode, yeni.json<Hata>().mesaj], [422, REWORK_TURU_KAPALI]);
    const bag = await yaz(['fai', 'rework']);
    assert.deepEqual([bag.statusCode, bag.json<Hata>().mesaj], [422, REWORK_TURU_KAPALI]);
    await o().sahip.sorgu("INSERT INTO rota_tanimi_turu (rota_id, malzeme_id, emir_turu) VALUES ($1, $2, 'rework')", [faiRota, urun]);
    assert.equal((await yaz(['fai', 'rework', 'numune'])).statusCode, 200);
    assert.equal((await yaz(['fai'])).statusCode, 200);
    assert.equal((await yaz(['fai', 'rework'])).statusCode, 422);
  });

  test('5453: "Rework" çeşitli sipariş satırından emir açılmaz; açık "Rework" emri farklı rotalı partiye ayrılırken türünü taşır', async () => {
    const { urun, fai, faiRota } = await ikiRotaliUrun();
    await assert.rejects(siparisOnayla(urun, [{ tur: 'rework', adet: 4 }]), (h: Error) => h.message.includes(REWORK_CESIDI_KAPALI.slice(0, 30).replaceAll('"', '\\"')));
    const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
    const ana = (await emirler(satir))[0]!;
    await o().sahip.sorgu("UPDATE uretim_emri SET emir_turu = 'rework' WHERE id = $1", [ana.id]);
    const b = await dagit(ana.id, ana.surum, [{ adet: 3, rotaId: faiRota }, { adet: 7 }]);
    assert.equal(b.statusCode, 200, b.body);
    const ayri = await emir(b.json<Dagitim>().ayriEmirIdleri[0]!);
    assert.deepEqual([ayri.tur, ayri.adet, ayri.kaynak], ['rework', 3, fai]);
  });

  test('Test T2: farklı rotalı türe kol ile bölme reddedilir (yeni emir olarak açılır)', async () => {
    const { urun } = await ikiRotaliUrun();
    const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
    const ana = (await emirler(satir))[0]!;
    const r = await bol(ana.id, { adet: 3, emirTuru: 'fai', surum: ana.surum, birlesmeOpNo: 20 });
    assert.equal(r.statusCode, 409, r.body);
    assert.match(r.json<Hata>().mesaj, /FAI türünün rotası bu emrinkinden farklı; kol ya da ek adımla ayrılmaz/);
    assert.deepEqual([(await emir(ana.id)).adet, (await emirler(satir)).length], [10, 1]);
  });

  test('3411 a: türün rotası yürürlükte değilse parti Seri rotasında kalır; dağıtım alt parti açar, sipariş açılışı Seri ile açar', async () => {
    const urun = await kart('mamul');
    const standart = await yururlugeAl(urun, 2);
    await tamam<Rotalar>(c.yazan, 'POST', `/rota/urunler/${urun}/rotalar`, { emirTuru: 'fai' });
    const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }, { tur: 'fai', adet: 2 }]);
    const [ana, faiEmri] = await emirler(satir);
    assert.deepEqual([faiEmri!.tur, faiEmri!.kaynak], ['fai', standart]);
    const b = await dagit(ana!.id, ana!.surum, [{ adet: 3, emirTuru: 'fai' }, { adet: 7 }]);
    assert.equal(b.statusCode, 200, b.body);
    const kol = await emir(b.json<Dagitim>().altEmirIdleri[0]!);
    assert.deepEqual([b.json<Dagitim>().ayriEmirIdleri, kol.tur, kol.kaynak, kol.ust], [[], 'fai', standart, ana!.id]);
  });

  test('Test T1 (3411 a): sipariş açılışı Seri dışı türün rotası yürürlükte değilse ya da yoksa rotayı Seri düştü diye işaretler; Seri ve yürürlükteki tür rotası işaretsiz', async () => {
    const urun = await kart('mamul');
    await yururlugeAl(urun, 2);
    const faiRota = (await tamam<Rotalar>(c.yazan, 'POST', `/rota/urunler/${urun}/rotalar`, { emirTuru: 'fai' })).rotalar.find((x) => !x.standart)!;
    const taslak = async (): Promise<number> => {
      sayac += 1;
      const id = await tek(
        `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
         VALUES ($1, 'taslak', $2, current_date, current_date + 30, 20, $3) RETURNING id`, [`ORN-TR-${sayac}`, firmaId, yoneticiId]);
      const satir = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 7, 5) RETURNING id', [id, urun]);
      for (const [i, p] of [{ tur: 'seri', adet: 4 }, { tur: 'fai', adet: 2 }, { tur: 'numune', adet: 1 }].entries()) {
        await o().sahip.sorgu('INSERT INTO siparisler_siparis_satiri_parti (satir_id, sira, emir_turu, adet) VALUES ($1, $2, $3, $4)', [satir, i + 1, p.tur, p.adet]);
      }
      return id;
    };
    const dusenler = async (id: number): Promise<unknown[]> =>
      (await tamam<SiparisAcilisiCevabi>(c.yazan, 'GET', `/uretim-emirleri/siparis-acilisi/${id}`)).satirlar.map((x) => [x.emirTuru, x.rota?.seriyeDustu]);
    assert.deepEqual(await dusenler(await taslak()), [['seri', false], ['fai', true], ['numune', true]]);
    await yururlugeAl(urun, 3, faiRota.id);
    assert.deepEqual(await dusenler(await taslak()), [['seri', false], ['fai', false], ['numune', true]]);
  });

  test('4282 D6: birleşmesiz bölme (eski parti yolu) kapalıdır, farklı rotalı türde de; adet ve emir sayısı değişmez', async () => {
    const { urun, faiRota } = await ikiRotaliUrun();
    const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
    const ana = (await emirler(satir))[0]!;
    for (const g of [{ emirTuru: 'fai' }, { rotaId: faiRota }, {}]) {
      const b = await bol(ana.id, { adet: 3, surum: ana.surum, ...g });
      assert.equal(b.statusCode, 422, b.body);
      assert.match(b.json<Hata>().mesaj, PARTI_BOL_KAPALI_RE);
    }
    assert.deepEqual([(await emir(ana.id)).adet, (await emirler(satir)).length], [10, 1]);
  });

  const ustKayit = async (id: number): Promise<{ ust: boolean; durum: string }> =>
    (await o().sahip.tek<{ ust: boolean; durum: string }>('SELECT ust_kayit AS ust, durum FROM uretim_emri WHERE id = $1', [id]))!;

  test('4282: dağıtımda FAI partisi FAI rotasıyla ayrı emir, Seri partiler alt parti açılır; ana emir üst kayıt olur', async () => {
    const { urun, standart, fai } = await ikiRotaliUrun();
    const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
    const ana = (await emirler(satir))[0]!;
    const r = await dagit(ana.id, ana.surum, [{ adet: 3, emirTuru: 'fai' }, { adet: 4 }, { adet: 3 }]);
    assert.equal(r.statusCode, 200, r.body);
    const cevap = r.json<{ altEmirIdleri: number[]; ayriEmirIdleri: number[]; anaIptal: boolean }>();
    assert.deepEqual([cevap.altEmirIdleri.length, cevap.ayriEmirIdleri.length, cevap.anaIptal], [2, 1, false]);
    const ayri = await emir(cevap.ayriEmirIdleri[0]!);
    assert.deepEqual([ayri.tur, ayri.adet, ayri.kaynak, ayri.ust, ayri.satir], ['fai', 3, fai, null, satir]);
    const altlar = await Promise.all(cevap.altEmirIdleri.map(emir));
    assert.deepEqual(altlar.map((x) => [x.tur, x.adet, x.kaynak, x.ust]), [['seri', 4, standart, ana.id], ['seri', 3, standart, ana.id]]);
    assert.equal((await emir(ana.id)).adet, 0);
    assert.deepEqual(await ustKayit(ana.id), { ust: true, durum: 'taslak' });
    // Risk p5: sipariş satırının açık emir adedi ayrı emri ve alt partileri sayar, üst kayıt 0 (3 + 4 + 3 = satırın 10'u).
    const secenek = await tamam<{ projeler: { satirlar: { id: number; acikEmirAdedi: string }[] }[] }>(c.yazan, 'GET', `/adimli-emirler/acilis-secenekleri?malzemeNo=${String(urun)}&emirTuru=seri`);
    assert.deepEqual(secenek.projeler.flatMap((p) => p.satirlar).filter((x) => x.id === satir).map((x) => Number(x.acikEmirAdedi)), [10]);
  });

  test('4282: bütün partiler farklı rotalıysa hepsi ayrı emir olur; bağlı partisi kalmayan ana emir iptal olur, iptal olayı yayılır', async () => {
    const { urun } = await ikiRotaliUrun();
    const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
    const ana = (await emirler(satir))[0]!;
    const iptaller: number[] = [];
    const birak = emirIptalDinle((_db, olay) => { iptaller.push(olay.uretimEmriId); return Promise.resolve(); });
    const r = await dagit(ana.id, ana.surum, [{ adet: 5, emirTuru: 'fai' }, { adet: 5, emirTuru: 'fai' }]).finally(birak);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(iptaller, [ana.id], 'iptal olayı: hazırlık görevi ve plan bayatlığı');
    const cevap = r.json<{ altEmirIdleri: number[]; ayriEmirIdleri: number[]; anaIptal: boolean }>();
    assert.deepEqual([cevap.altEmirIdleri, cevap.ayriEmirIdleri.length, cevap.anaIptal], [[], 2, true]);
    assert.deepEqual(await ustKayit(ana.id), { ust: true, durum: 'iptal' });
    assert.deepEqual((await emirler(satir)).filter((x) => x.id !== ana.id).map((x) => [x.tur, x.adet]), [['fai', 5], ['fai', 5]]);
  });

  test('5192: planlı kolun getirdiği parça ana emirdeyse bütün partiler farklı rotalı olsa da ana emir iptal olmaz', async () => {
    const { urun } = await ikiRotaliUrun();
    const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
    const ana = (await emirler(satir))[0]!;
    const sonOp = (await o().sahip.tek<{ op: number }>('SELECT max(op_no) AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [ana.id]))!.op;
    const b = await bol(ana.id, { adet: 2, surum: ana.surum, birlesmeOpNo: sonOp });
    assert.equal(b.statusCode, 200, b.body);
    const kol = b.json<{ altEmirId: number }>().altEmirId;
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 2 WHERE uretim_emri_id = $1", [kol]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [kol, ana.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = adet + 2 WHERE id = $1', [ana.id]);
    const r = await dagit(ana.id, (await emir(ana.id)).surum, [{ adet: 5, emirTuru: 'fai' }, { adet: 3, emirTuru: 'fai' }]);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual([r.json<Dagitim>().ayriEmirIdleri.length, r.json<Dagitim>().anaIptal], [2, false]);
    assert.deepEqual([(await emir(ana.id)).adet, await ustKayit(ana.id)], [2, { ust: false, durum: 'taslak' }]);
  });

  test('4282: rezerveli emirde farklı rotalı parti reddedilir, önündeki Seri parti de açılmaz; aynı rotalı partilere ayrılan paylaşılır', async () => {
    const { urun } = await ikiRotaliUrun();
    const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
    const ana = (await emirler(satir))[0]!;
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 10)', [hammadde, ana.id]);
    const r = await dagit(ana.id, ana.surum, [{ adet: 7 }, { adet: 3, emirTuru: 'fai' }]);
    assert.equal(r.statusCode, 409, r.body);
    assert.match(r.json<Hata>().mesaj, /Bu emre stoktan malzeme ayrılmış; FAI partisi ayrı emir olarak ayrılırsa/);
    assert.deepEqual([(await emir(ana.id)).adet, (await emir(ana.id)).surum, (await emirler(satir)).length], [10, ana.surum, 1]);
    assert.deepEqual(await ustKayit(ana.id), { ust: false, durum: 'taslak' });
    const t = await dagit(ana.id, ana.surum, [{ adet: 7 }, { adet: 3 }]);
    assert.equal(t.statusCode, 200, t.body);
    const ayrilan = await o().sahip.sorgu<{ e: number; miktar: string }>(
      'SELECT uretim_emri_id AS e, miktar::text AS miktar FROM stok_rezerve WHERE uretim_emri_id = ANY($1::int[]) ORDER BY uretim_emri_id', [[ana.id, ...t.json<{ altEmirIdleri: number[] }>().altEmirIdleri]]);
    assert.deepEqual(ayrilan.map((x) => x.miktar), ['7.000', '3.000'], 'ana emirde ayrılan kalmaz');
  });

  // Proje istemeyen tür (stok) ile: rota stoğa üretim türüyle açılır.
  test('Risk N2: tek emir ucu türe bağlı rotası olan emri Standart revizyondan açmaz; rota elle seçildiyse açar', async () => {
    const { standart, fai } = await ikiRotaliUrun(['stok']);
    const govde = { adet: 2, teslim: null, emirTuru: 'stok' };
    const red = await istek(c.yazan, 'POST', `/rota/revizyonlar/${standart}/emre-kopyala`, govde);
    assert.deepEqual([red.statusCode, red.json<Hata>().mesaj], [409, turunRotasiDegilIletisi('Stoğa üretim', 'Stoğa üretim')]);
    await tamam(c.yazan, 'POST', `/rota/revizyonlar/${standart}/emre-kopyala`, { ...govde, rotaElle: true });
    await tamam(c.yazan, 'POST', `/rota/revizyonlar/${fai}/emre-kopyala`, govde);
    const seri = await istek(c.yazan, 'POST', `/rota/revizyonlar/${fai}/emre-kopyala`, { adet: 2, teslim: null });
    assert.equal(seri.statusCode, 409, seri.body);
  });

  // 3578: partiye elle rota. Veriler uydurmadır (ORN- kodlu); tür aynı olsa da elle rota emrinkinden farklıysa ayrı emir açılır.
  describe('3578: parti rotası (rotaId)', () => {
    test('farklı rota seçilen Seri parti, o rotanın yürürlükteki revizyonundan ayrı emir olur; ana emrin adedi partilere geçer', async () => {
      const { urun, fai, faiRota } = await ikiRotaliUrun();
      const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
      const ana = (await emirler(satir))[0]!;
      const r = await dagit(ana.id, ana.surum, [{ adet: 4, emirTuru: 'seri', rotaId: faiRota }, { adet: 6 }]);
      assert.equal(r.statusCode, 200, r.body);
      const yeni = await emir(r.json<Dagitim>().ayriEmirIdleri[0]!);
      assert.equal(r.json<Dagitim>().altEmirIdleri.length, 1);
      assert.deepEqual([yeni.tur, yeni.adet, yeni.kaynak, yeni.ust, yeni.satir], ['seri', 4, fai, null, satir]);
      assert.equal((await emir(ana.id)).adet, 0);
    });

    test('tür verilmeden yalnız rotaId verilirse emrin türü kullanılır', async () => {
      const { urun, fai, faiRota } = await ikiRotaliUrun();
      const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
      const ana = (await emirler(satir))[0]!;
      const r = await dagit(ana.id, ana.surum, [{ adet: 4, rotaId: faiRota }, { adet: 6 }]);
      assert.equal(r.statusCode, 200, r.body);
      const yeni = await emir(r.json<Dagitim>().ayriEmirIdleri[0]!);
      assert.deepEqual([yeni.tur, yeni.kaynak], ['seri', fai]);
    });

    test('emrin kendi rotası seçilirse parti alt parti olur (ana emrin revizyonundan), tür aynı ya da farklı', async () => {
      const { urun, standart, standartRota } = await ikiRotaliUrun();
      const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
      const ana = (await emirler(satir))[0]!;
      const a = await dagit(ana.id, ana.surum, [{ adet: 2, emirTuru: 'seri', rotaId: standartRota }, { adet: 2, emirTuru: 'numune', rotaId: standartRota }, { adet: 6 }]);
      assert.equal(a.statusCode, 200, a.body);
      assert.deepEqual(a.json<Dagitim>().ayriEmirIdleri, []);
      const altlar = await Promise.all(a.json<Dagitim>().altEmirIdleri.map(emir));
      assert.deepEqual(altlar.map((x) => [x.tur, x.kaynak, x.ust]), [['seri', standart, ana.id], ['numune', standart, ana.id], ['seri', standart, ana.id]]);
    });

    test('Risk S1: başka ürünün rotası, yürürlükte revizyonu olmayan rota ve olmayan kimlik 422 döner; parti türün rotasına düşmez, adet değişmez', async () => {
      const { urun, faiRota } = await ikiRotaliUrun();
      const baska = await ikiRotaliUrun();
      const taslak = (await tamam<Rotalar>(c.yazan, 'POST', `/rota/urunler/${urun}/rotalar`, { emirTuru: 'numune' })).rotalar.find((x) => x.ad === 'Numune')!;
      const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
      const ana = (await emirler(satir))[0]!;
      for (const rotaId of [baska.faiRota, taslak.id, 2_000_000_000]) {
        const r = await dagit(ana.id, ana.surum, [{ adet: 3, emirTuru: 'fai', rotaId }, { adet: 7 }]);
        assert.equal(r.statusCode, 422, `${rotaId}: ${r.body}`);
        assert.equal(r.json<Hata>().mesaj, PARTI_ROTASI_GECERSIZ);
      }
      assert.deepEqual([(await emir(ana.id)).adet, (await emirler(satir)).length], [10, 1]);
      const dogru = await dagit(ana.id, ana.surum, [{ adet: 3, emirTuru: 'fai', rotaId: faiRota }, { adet: 7 }]);
      assert.equal(dogru.statusCode, 200, dogru.body);
      assert.deepEqual([(await emir(ana.id)).adet, (await emirler(satir)).length], [0, 3]);
    });

    test('Risk S3: adımı başlamış emirde elle farklı rota reddedilir; rezerveli emirde de; adet ve emir sayısı değişmez', async () => {
      const { urun, faiRota } = await ikiRotaliUrun();
      const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
      const ana = (await emirler(satir))[0]!;
      await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 10)', [hammadde, ana.id]);
      const rez = await dagit(ana.id, ana.surum, [{ adet: 3, emirTuru: 'seri', rotaId: faiRota }, { adet: 7 }]);
      assert.equal(rez.statusCode, 409, rez.body);
      assert.match(rez.json<Hata>().mesaj, /Bu emre stoktan malzeme ayrılmış/);
      await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [ana.id]);
      await o().sahip.sorgu(
        `UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now()
          WHERE id = (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1)`, [ana.id]);
      const basladi = await dagit(ana.id, ana.surum, [{ adet: 3, emirTuru: 'seri', rotaId: faiRota }, { adet: 7 }]);
      assert.equal(basladi.statusCode, 409, basladi.body);
      assert.match(basladi.json<Hata>().mesaj, /bu emirde adım başladı; .* yeni emir olarak açın/);
      assert.deepEqual([(await emir(ana.id)).adet, (await emirler(satir)).length], [10, 1]);
    });

    test('Risk S3: elle farklı rota kol ile reddedilir; aynı rota ile kol kabul edilir', async () => {
      const { urun, faiRota, standartRota } = await ikiRotaliUrun();
      const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
      const ana = (await emirler(satir))[0]!;
      const red = await bol(ana.id, { adet: 3, emirTuru: 'seri', rotaId: faiRota, surum: ana.surum, birlesmeOpNo: 20 });
      assert.equal(red.statusCode, 409, red.body);
      assert.match(red.json<Hata>().mesaj, /kol ya da ek adımla ayrılmaz/);
      const kabul = await bol(ana.id, { adet: 3, emirTuru: 'seri', rotaId: standartRota, surum: ana.surum, birlesmeOpNo: 20 });
      assert.equal(kabul.statusCode, 200, kabul.body);
      assert.equal(kabul.json<{ ayriEmir: boolean }>().ayriEmir, false);
      assert.deepEqual([(await emir(ana.id)).adet, (await emirler(satir)).length], [7, 2]);
    });

    test('Risk S2: ayrı emir açılıp ana emrin adedi düşürülemezse yeni emir kalmaz (tek işlem)', async () => {
      const { urun, faiRota } = await ikiRotaliUrun();
      const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
      const ana = (await emirler(satir))[0]!;
      await o().sahip.sorgu(`
        CREATE OR REPLACE FUNCTION public.tr_bolme_adet_engel() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN IF OLD.id = ${ana.id} AND NEW.adet < OLD.adet THEN RAISE EXCEPTION 'adet dusmedi'; END IF; RETURN NEW; END $$`);
      await o().sahip.sorgu('CREATE TRIGGER tr_bolme_adet_engel BEFORE UPDATE OF adet ON uretim_emri FOR EACH ROW EXECUTE FUNCTION public.tr_bolme_adet_engel()');
      try {
        const r = await dagit(ana.id, ana.surum, [{ adet: 4, emirTuru: 'seri', rotaId: faiRota }, { adet: 6 }]);
        assert.notEqual(r.statusCode, 200, r.body);
      } finally {
        await o().sahip.sorgu('DROP TRIGGER tr_bolme_adet_engel ON uretim_emri');
      }
      assert.deepEqual([(await emir(ana.id)).adet, (await emirler(satir)).length], [10, 1]);
    });

    test('rota seçilmeyen parti (rotaId yok) türün rotasında kalır: Seri partisi alt parti açılır', async () => {
      const { urun, standart } = await ikiRotaliUrun();
      const satir = await siparisOnayla(urun, [{ tur: 'seri', adet: 10 }]);
      const ana = (await emirler(satir))[0]!;
      const r = await dagit(ana.id, ana.surum, [{ adet: 2, emirTuru: 'seri' }, { adet: 8 }]);
      assert.equal(r.statusCode, 200, r.body);
      assert.deepEqual([r.json<Dagitim>().ayriEmirIdleri, (await emir(r.json<Dagitim>().altEmirIdleri[0]!)).kaynak], [[], standart]);
    });
  });
});
