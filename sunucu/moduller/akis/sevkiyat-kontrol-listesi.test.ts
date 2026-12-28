import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { EksikListelerCevabi, KontrolDurumu, KontrolListesiCevabi, KontrolMaddeleriCevabi } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { depoCikisiYaz } from '../sevkiyat/disari.ts';

// 4935 (SVK-6 a): sevkiyat kontrol listesi teslimi durdurmaz; listesiz ya da eksik listeyle giden mal işaretlenir, kaliteye bir kez haber
// gider. Teslim iki yoldan olur: işin tamamlanması ve firmanın aldığı kalemin depo çıkışı. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const TUR = 'sevkiyat.kontrol-listesi-eksik';
interface Hata { mesaj?: string; alan?: string }
interface Cevap<T = unknown> { durum: number; govde: T & Hata }

describe('sevkiyat kontrol listesi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '', sevkiyatci = '', depocu = '', kaliteci = '', izleyen = '';
  let kaliteciId = 0;
  const firma: number[] = [], nokta: number[] = [];
  let arac = 0, gunSirasi = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const say = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ n: number }>(sql, p))!.n;
  async function istek<T = unknown>(cerez: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: kimlik }, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as T & Hata };
  }
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const red = (c: Cevap, durum: number, ileti: RegExp): void => { assert.equal(c.durum, durum, JSON.stringify(c.govde)); assert.match(c.govde.mesaj ?? '', ileti); };
  const giris = async (ad: string): Promise<string> => {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    return String(g.headers['set-cookie']).split(';')[0] ?? '';
  };
  async function rolluKisi(ad: string, islemler: readonly string[]): Promise<{ id: number; cerez: string }> {
    const id = await o().vt.tx((db) => yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA }));
    const rol = await tek('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`rol_${ad}`]);
    await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest($2::text[])', [rol, [...islemler]]);
    await o().sahip.sorgu('UPDATE kisi_rolu SET rol_id = $2 WHERE kisi_id = $1', [id, rol]);
    return { id, cerez: await giris(ad) };
  }

  const yeniGun = (): string => { gunSirasi += 1; return `2026-11-${String(gunSirasi).padStart(2, '0')}`; };
  const maddeler = async () => tamam(await istek<KontrolMaddeleriCevabi>(sevkiyatci, 'GET', '/sevkiyat/kontrol-maddeleri')).maddeler;
  async function maddeYaz(metinler: string[]) {
    return tamam(await istek<KontrolMaddeleriCevabi>(sevkiyatci, 'POST', '/sevkiyat/kontrol-maddeleri', { onceki: (await maddeler()).map((m) => m.id), maddeler: metinler })).maddeler;
  }
  const isAc = (tarih: string, noktaId: number, tur: 'teslimat' | 'alim' | 'aktarma' = 'teslimat', durum = 'havuzda', belgeNo: string | null = null): Promise<number> => tek(
    `INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, alis_noktasi_id, birakis_noktasi_id, durum, belge_no) VALUES ($1, $1, $2, $3, $4, $5, $6) RETURNING id`,
    [tarih, tur, tur === 'teslimat' ? null : noktaId, tur === 'alim' ? null : tur === 'aktarma' ? nokta[2] : noktaId, durum, belgeNo]);
  // Onaylı ve yola çıkmış plan: her öğe bir işin durağıdır, sırayla.
  async function yolaCikar(tarih: string, duraklar: { is: number; alis?: boolean }[]): Promise<number> {
    const plan = await tek("INSERT INTO sevkiyat_plani (tarih, amac) VALUES ($1, 'sure') RETURNING id", [tarih]);
    await o().sahip.sorgu('INSERT INTO sevkiyat_plan_araci (plan_id, arac_id) VALUES ($1, $2)', [plan, arac]);
    for (const [i, d] of duraklar.entries()) {
      await o().sahip.sorgu('INSERT INTO sevkiyat_plan_duragi (plan_id, arac_id, sira, is_id, alis, tarih) VALUES ($1, $2, $3, $4, $5, $6)', [plan, arac, i + 1, d.is, d.alis === true, tarih]);
    }
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'yolda' WHERE id = ANY($1::int[])", [duraklar.map((d) => d.is)]);
    await o().sahip.sorgu('UPDATE sevkiyat_plani SET onaylandi = now() WHERE id = $1', [plan]);
    return plan;
  }
  const durumYaz = (id: number, durum: 'tamamlandi' | 'yolda' | 'havuzda' | 'yapilamadi', tarih = '2026-11-30', cerez = sevkiyatci) =>
    istek(cerez, 'POST', `/sevkiyat/isler/${String(id)}/durum`, { durum, tarih, not: durum === 'yapilamadi' ? 'Kapalıydı' : null });
  const teslimEt = async (id: number) => tamam(await durumYaz(id, 'tamamlandi'));
  // eksik: işaretlenmeyen maddelerin sırası.
  const isaretler = async (eksik: number[] = []) => (await maddeler()).map((m, i) => ({ maddeId: m.id, isaretli: !eksik.includes(i) }));
  const doldur = async (isIdleri: number[], eksik: number[] = [], not: string | null = null, cerez = sevkiyatci) =>
    istek(cerez, 'POST', '/sevkiyat/kontrol-listesi', { isIdleri, isaretler: await isaretler(eksik), not });
  const liste = async (cerez = sevkiyatci) => tamam(await istek<KontrolListesiCevabi>(cerez, 'GET', '/sevkiyat/kontrol-listesi?baslangic=2026-11-01&bitis=2027-12-31'));
  const durumOf = async (h: { is?: number; kalem?: number }): Promise<KontrolDurumu | undefined> => (await liste()).durumlar.find((d) => (h.is === undefined ? d.kalemId === h.kalem : d.isId === h.is));
  const eksikler = async (cerez = kaliteci) => tamam(await istek<EksikListelerCevabi>(cerez, 'GET', '/sevkiyat/kontrol-listesi/eksikler')).eksikler;
  const haberler = (acik = false) => o().sahip.sorgu<{ baslik: string; metin: string }>(
    `SELECT baslik, metin FROM bildirim_kaydi WHERE tur = $1 AND kisi_id = $2 ${acik ? 'AND okundu IS NULL' : ''} ORDER BY id`, [TUR, kaliteciId]);
  const haberSayisi = async (acik = false): Promise<number> => (await haberler(acik)).length;

  const kapidan = async (firmaId: number, tasima: 'firma' | 'biz' = 'firma'): Promise<number> => tamam(await istek<{ kalemIdleri: number[] }>(sevkiyatci, 'POST', '/sevkiyat/tum-isler/elle', {
    tur: 'diger', yon: 'gidis', firmaId, malzemeNo: null, adet: '5', istenenTarih: '2026-11-30', aciklama: 'Deneme malı', tasima, donusTarihi: null,
  })).kalemIdleri[0]!;
  const cikis = (kalemId: number, govde?: object) => istek(depocu, 'POST', `/stok/depo-sevk/${String(kalemId)}/cikis`, govde);

  before(async () => {
    ortam = await testVeritabaniKur('akis_kontrol_listesi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = await giris('yonetici');
    sevkiyatci = (await rolluKisi('sevkiyatci', ['sayfa.sevkiyat', 'sevkiyat.oku', 'sevkiyat.is-yaz', 'sevkiyat.tanim-yaz'])).cerez;
    depocu = (await rolluKisi('depocu', ['sayfa.stok', 'stok.oku', 'stok.cikis', 'stok.geri-al'])).cerez;
    ({ id: kaliteciId, cerez: kaliteci } = await rolluKisi('kaliteci', ['sayfa.sevkiyat', 'sevkiyat.oku', 'kalite-merkezi.yaz']));
    izleyen = (await rolluKisi('izleyen', ['sayfa.sevkiyat', 'sevkiyat.oku'])).cerez;
    await ortam.sahip.sorgu("INSERT INTO bildirim_olay_acik (tur, acik) VALUES ($1, true)", [TUR]);
    for (const ad of ['Deneme Müşteri A', 'Deneme Müşteri B', 'Deneme Fasoncu']) {
      const f = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [ad, yoneticiId]);
      firma.push(f);
      nokta.push(await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'musteri', 39.95, 32.75, $2) RETURNING id", [`${ad} kapısı`, f]));
    }
    arac = await tek("INSERT INTO sevkiyat_araci (ad, tur, kapasite_kilogram, kapasite_palet, musait_baslangic, musait_bitis) VALUES ('Deneme Araç', 'kamyonet', 1000, 4, '08:00', '18:00') RETURNING id");
  });
  after(async () => { await ortam?.kaldir(); });

  test('madde yokken özellik yoktur: teslim işaretlenmez, haber gitmez; ilk madde eklenince geçmiş teslim eksik sayılmaz', async () => {
    const gun = yeniGun();
    const is = await isAc(gun, nokta[0]!);
    await yolaCikar(gun, [{ is }]);
    await teslimEt(is);
    const kalem = await kapidan(firma[0]!);
    tamam(await cikis(kalem));
    red(await istek(sevkiyatci, 'POST', '/sevkiyat/kontrol-listesi', { isIdleri: [is], isaretler: [{ maddeId: 1, isaretli: true }], not: null }), 409, /madde yok/);
    assert.deepEqual(await liste(), { maddeler: [], durumlar: [] });
    await maddeYaz(['Etiket yapıştırıldı', 'Belge kondu', 'Ambalaj sağlam']);
    assert.deepEqual((await liste()).durumlar, []);
    assert.equal(await haberSayisi(), 0);
  });

  test('maddeler: sıra ve ekleme kimliği korur, metni değişen yeni maddedir; yinelenen, boş, uzun ve eski listeden gelen yazım reddedilir', async () => {
    const ilk = await maddeler();
    const yeni = await maddeYaz(['Ambalaj  sağlam ', 'Etiket yapıştırıldı', 'Belge kondu', 'Adet sayıldı']);
    assert.deepEqual(yeni.map((m) => m.metin), ['Ambalaj sağlam', 'Etiket yapıştırıldı', 'Belge kondu', 'Adet sayıldı']);
    assert.deepEqual(yeni.slice(0, 3).map((m) => m.id), [ilk[2]!.id, ilk[0]!.id, ilk[1]!.id]);
    const yaz = (metinler: string[], onceki = yeni.map((m) => m.id), cerez = sevkiyatci) => istek(cerez, 'POST', '/sevkiyat/kontrol-maddeleri', { onceki, maddeler: metinler });
    red(await yaz(['Belge kondu', 'BELGE KONDU']), 400, /iki kez/);
    assert.equal((await yaz(['Belge kondu', ' belge  kondu'])).govde.alan, 'maddeler.1');
    red(await yaz(['   ']), 400, /boş olamaz/);
    red(await yaz(['x'.repeat(121)]), 400, /en çok 120/);
    red(await yaz(Array.from({ length: 31 }, (_, i) => `Madde ${String(i)}`)), 400, /En çok 30/);
    red(await yaz(['Belge kondu'], ilk.map((m) => m.id)), 409, /başkası değiştirdi/);
    assert.equal((await yaz(['Belge kondu'], undefined, depocu)).durum, 403);
    assert.equal((await yaz(['Belge kondu'], undefined, kaliteci)).durum, 403);
    const degisen = await maddeYaz(['Ambalaj sağlam', 'Etiket okunuyor', 'Belge kondu']);
    assert.equal(degisen[0]!.id, ilk[2]!.id);
    assert.ok(!ilk.some((m) => m.id === degisen[1]!.id));
    assert.equal(await say('SELECT count(*)::int AS n FROM sevkiyat_kontrol_maddesi WHERE kaldirildi IS NOT NULL'), 2);
  });

  test('durağın bütün işlerine tek liste: hepsi işaretliyse haber gitmez, teslimden sonra da eksik görünmez', async () => {
    const gun = yeniGun();
    const isler = [await isAc(gun, nokta[0]!), await isAc(gun, nokta[0]!)];
    await yolaCikar(gun, isler.map((is) => ({ is })));
    tamam(await doldur(isler, [], 'Koli bantlandı'));
    for (const is of isler) await teslimEt(is);
    for (const is of isler) {
      const d = (await durumOf({ is }))!;
      assert.deepEqual([d.durum, d.eksik, d.kayit?.not, d.kayit?.kisiAd, d.kayit?.teslimdenSonra, d.kayit?.maddeler.length], ['tam', 0, 'Koli bantlandı', 'Deneme sevkiyatci', false, 3]);
    }
    assert.equal(await haberSayisi(), 0);
  });

  test('eksik liste teslimi durdurmaz: kaliteye tek haber; tamamlanınca kapanır, sonradan yine eksilirse yeniden gider', async () => {
    const gun = yeniGun();
    const is = await isAc(gun, nokta[0]!, 'teslimat', 'havuzda', 'ORN-IRS-1');
    await yolaCikar(gun, [{ is }]);
    tamam(await doldur([is], [0, 2], 'Gizli not'));
    tamam(await doldur([is], [0, 2], 'Gizli not'));
    await teslimEt(is);
    assert.deepEqual([(await durumOf({ is }))!.durum, (await durumOf({ is }))!.eksik], ['eksik', 2]);
    const h = await haberler();
    assert.equal(h.length, 1, 'aynı durağa tek haber');
    assert.equal(h[0]!.baslik, 'Sevkiyat kontrol listesi eksik');
    for (const parca of [/Deneme Müşteri A/, /irsaliye ORN-IRS-1/, new RegExp(gun.split('-').reverse().join('\\.')), /İşaretlenmeyen 2 madde: Ambalaj sağlam; Belge kondu\./]) assert.match(h[0]!.metin, parca);
    assert.doesNotMatch(h[0]!.metin, /Gizli/);
    const satir = (await eksikler()).find((e) => e.isIdleri.includes(is))!;
    assert.deepEqual([satir.durum, satir.eksik, satir.irsaliyeler, satir.kayit?.not, satir.kayit?.maddeler.filter((m) => !m.isaretli).length], ['eksik', 2, ['ORN-IRS-1'], 'Gizli not', 2]);
    tamam(await doldur([is]));
    const son = (await durumOf({ is }))!;
    assert.deepEqual([son.durum, son.kayit?.teslimdenSonra], ['tam', true]);
    assert.equal(await haberSayisi(true), 0, 'tamamlanınca haber kapanır');
    assert.equal(await say('SELECT count(*)::int AS n FROM sevkiyat_kontrol_bagi WHERE is_id = $1', [is]), 3, 'eski kayıtlar durur');
    tamam(await doldur([is], [1]));
    assert.equal(await haberSayisi(true), 1);
  });

  test('hiç doldurulmadan teslim: iş işaretlenir, durağın haberi tektir; haber okunsa, teslim geri alınıp yinelense de ikinci haber çıkmaz', async () => {
    const once = await haberSayisi();
    const gun = yeniGun();
    const isler = [await isAc(gun, nokta[1]!), await isAc(gun, nokta[1]!)];
    await yolaCikar(gun, isler.map((is) => ({ is })));
    await teslimEt(isler[0]!);
    assert.equal(await haberSayisi(), once + 1);
    await o().sahip.sorgu('UPDATE bildirim_kaydi SET okundu = now() WHERE kisi_id = $1 AND okundu IS NULL', [kaliteciId]);
    await teslimEt(isler[1]!);
    for (const is of isler) assert.equal((await durumOf({ is }))!.durum, 'listesiz');
    tamam(await durumYaz(isler[0]!, 'yolda'));
    assert.equal(await durumOf({ is: isler[0]! }), undefined, 'geri alınan teslimin işareti silinir');
    await teslimEt(isler[0]!);
    const h = await haberler();
    assert.equal(h.length, once + 1);
    assert.deepEqual([h.at(-1)!.baslik, /doldurulmadan teslim edildi/.test(h.at(-1)!.metin)], ['Sevkiyat kontrol listesi doldurulmadı', true]);
    // Yalnız biri tamamlanınca ötekinin eksiği durur; ikisi de tamamlanınca durağın haberi kapanır.
    const acikMi = async () => (await o().sahip.tek<{ acik: boolean }>('SELECT kapandi IS NULL AS acik FROM sevkiyat_kontrol_haberi WHERE anahtar LIKE $1', [`durak:${gun}:%`]))!.acik;
    const satir = async () => (await eksikler()).find((e) => e.anahtar.startsWith(`durak:${gun}:`));
    const ilk = (await satir())!;
    assert.deepEqual([ilk.gun, ilk.yer, ilk.isIdleri, ilk.kalemIdleri, ilk.durum, ilk.kayit], [gun, 'Deneme Müşteri B, Deneme Müşteri B kapısı', isler, [], 'listesiz', null]);
    tamam(await doldur([isler[0]!]));
    assert.deepEqual([await acikMi(), (await satir())!.isIdleri], [true, [isler[1]]], 'tamamlanan iş satırdan düşer');
    tamam(await doldur([isler[1]!]));
    assert.deepEqual([await acikMi(), await satir()], [false, undefined]);
    for (const is of isler) assert.deepEqual([(await durumOf({ is }))!.durum, (await durumOf({ is }))!.kayit!.teslimdenSonra], ['tam', true]);
  });

  test('havuzdan elle kapatılan iş: durağı yoktur, kapatıldığı gün sayılır', async () => {
    const once = await haberSayisi();
    const is = await isAc(yeniGun(), nokta[0]!);
    await teslimEt(is);
    const d = (await durumOf({ is }))!;
    assert.deepEqual([d.durum, d.anahtar], ['listesiz', `is:2026-11-30:${String(is)}`]);
    assert.equal(await haberSayisi(), once + 1);
    tamam(await doldur([is]));
    assert.equal((await durumOf({ is }))!.durum, 'tam');
    tamam(await durumYaz(is, 'havuzda'));
    assert.equal(await durumOf({ is }), undefined);
  });

  test('alımda sorulmaz; aktarmada yüklediğimiz alış durağında sorulur, bırakışta kendi listesi yoktur', async () => {
    const once = await haberSayisi();
    const gun = yeniGun();
    const alim = await isAc(gun, nokta[0]!, 'alim'), aktarma = await isAc(gun, nokta[1]!, 'aktarma'), teslimat = await isAc(gun, nokta[2]!);
    await yolaCikar(gun, [{ is: alim, alis: true }, { is: aktarma, alis: true }, { is: aktarma }, { is: teslimat }]);
    red(await doldur([alim]), 422, /giden malda/);
    red(await doldur([aktarma, teslimat]), 422, /aynı durakta değil/);
    tamam(await doldur([aktarma]));
    assert.match((await durumOf({ is: aktarma }))!.anahtar, new RegExp(`:${String(nokta[1])}:al$`));
    for (const is of [alim, aktarma, teslimat]) await teslimEt(is);
    assert.equal(await durumOf({ is: alim }), undefined);
    assert.equal(await haberSayisi(), once + 1, 'yalnız listesiz teslimat haber olur');
  });

  test('başka durağın, yola çıkmamış ya da olmayan işin listesi yazılmaz; maddeler değiştiyse reddedilir, yalnız sıra değiştiyse yazılır', async () => {
    const gun = yeniGun();
    const a = await isAc(gun, nokta[0]!), b = await isAc(gun, nokta[1]!), havuzda = await isAc(gun, nokta[0]!);
    await yolaCikar(gun, [{ is: a }, { is: b }]);
    red(await doldur([a, b]), 422, /aynı durakta değil/);
    red(await doldur([havuzda]), 422, /yola çıkmış/);
    red(await doldur([a, 999_999]), 404, /bulunamadı/);
    assert.equal((await istek(sevkiyatci, 'POST', '/sevkiyat/kontrol-listesi', { isaretler: await isaretler(), not: null })).durum, 400);
    assert.equal((await istek(sevkiyatci, 'POST', '/sevkiyat/kontrol-listesi', { isIdleri: [a], kalemIdleri: [1], isaretler: await isaretler(), not: null })).durum, 400);
    const eski = await maddeler();
    const eskiIsaretler = eski.map((m) => ({ maddeId: m.id, isaretli: true }));
    const yaz = () => istek(sevkiyatci, 'POST', '/sevkiyat/kontrol-listesi', { isIdleri: [a], isaretler: eskiIsaretler, not: null });
    await maddeYaz([...eski.map((m) => m.metin), 'Yeni madde']);
    red(await yaz(), 409, /maddeleri değişti/);
    await maddeYaz(['Yeni madde', ...eski.slice(1).map((m) => m.metin)]);
    red(await yaz(), 409, /maddeleri değişti/);
    await maddeYaz(eski.slice(1).map((m) => m.metin));
    red(await yaz(), 409, /maddeleri değişti/);
    assert.equal(await say('SELECT count(*)::int AS n FROM sevkiyat_kontrol_bagi WHERE is_id = ANY($1::int[])', [[a, b, havuzda]]), 0, 'reddedilen istekten kayıt kalmaz');
    const simdi = await maddeYaz(eski.map((m) => m.metin));
    await maddeYaz([...simdi].reverse().map((m) => m.metin));
    tamam(await istek(sevkiyatci, 'POST', '/sevkiyat/kontrol-listesi', { isIdleri: [a], isaretler: simdi.map((m) => ({ maddeId: m.id, isaretli: true })), not: null }));
  });

  test('yapılamayan iş ertesi güne kalınca eski liste sayılmaz', async () => {
    const gun = yeniGun(), ertesi = yeniGun();
    const is = await isAc(gun, nokta[0]!);
    await yolaCikar(gun, [{ is }]);
    tamam(await doldur([is]));
    tamam(await durumYaz(is, 'yapilamadi'));
    assert.equal(await durumOf({ is }), undefined);
    // Aynı gün elle kapatılırsa da yapılamayan yüklemenin listesi geçmez.
    tamam(await durumYaz(is, 'tamamlandi', gun));
    assert.equal((await durumOf({ is }))!.durum, 'listesiz');
    tamam(await durumYaz(is, 'havuzda'));
    await o().sahip.sorgu('UPDATE sevkiyat_isi SET tarih = $2 WHERE id = $1', [is, ertesi]);
    await yolaCikar(ertesi, [{ is }]);
    assert.equal(await durumOf({ is }), undefined, 'yeni seferin listesi baştan doldurulur');
    await teslimEt(is);
    assert.equal((await durumOf({ is }))!.durum, 'listesiz');
  });

  test('firma kapıdan alır: liste çıkışla aynı işlemde yazılır; maddeler değiştiyse çıkış da yazılmaz', async () => {
    const once = await haberSayisi();
    const kalem = await kapidan(firma[0]!);
    const eski = await isaretler();
    const ilk = await maddeler();
    await maddeYaz([...ilk.map((m) => m.metin), 'Araç temiz']);
    red(await cikis(kalem, { kontrol: { isaretler: eski, not: null } }), 409, /maddeleri değişti/);
    assert.equal(await say('SELECT count(*)::int AS n FROM sevkiyat_bekleyen WHERE id = $1 AND depo_zamani IS NOT NULL', [kalem]), 0);
    await maddeYaz(ilk.map((m) => m.metin));
    tamam(await cikis(kalem, { kontrol: { isaretler: await isaretler(), not: 'Kapıda verildi' } }));
    const d = (await durumOf({ kalem }))!;
    assert.deepEqual([d.isId, d.durum, d.kayit!.not, d.kayit!.teslimdenSonra, d.kayit!.kisiAd], [null, 'tam', 'Kapıda verildi', false, 'Deneme depocu']);
    assert.equal(await haberSayisi(), once);
    // Çıkış geri alınıp yeniden yapılınca eski liste sayılmaz.
    tamam(await istek(depocu, 'POST', `/stok/depo-sevk/${String(kalem)}/geri-al`));
    assert.equal(await durumOf({ kalem }), undefined);
    tamam(await cikis(kalem));
    assert.equal((await durumOf({ kalem }))!.durum, 'listesiz');
    assert.equal(await haberSayisi(), once + 1);
    tamam(await istek(depocu, 'POST', `/stok/depo-sevk/${String(kalem)}/geri-al`));
    // Madde kalmamışken yeniden çıkan kalem, geri alınan çıkışın "liste yok" işaretini taşımaz.
    await maddeYaz([]);
    tamam(await cikis(kalem));
    assert.equal(await durumOf({ kalem }), undefined);
    await maddeYaz(ilk.map((m) => m.metin));
    assert.ok(!(await eksikler()).some((e) => e.kalemIdleri.includes(kalem)));
  });

  test('aynı firmanın aynı gün aldığı üç kalem tek haberdir ve birlikte tamamlanır; başka firmanın kalemi katılmaz, araçla giden kalemin çıkışı listesizdir', async () => {
    const once = await haberSayisi();
    const kalemler = [await kapidan(firma[1]!), await kapidan(firma[1]!), await kapidan(firma[1]!)];
    await Promise.all(kalemler.map(async (k) => { tamam(await cikis(k)); }));
    assert.equal(await haberSayisi(), once + 1);
    const h = (await haberler()).at(-1)!;
    assert.match(h.metin, /^Deneme Müşteri B · /);
    const baska = await kapidan(firma[2]!);
    tamam(await cikis(baska));
    const yaz = async (kalemIdleri: number[], cerez = depocu) => istek(cerez, 'POST', '/sevkiyat/kontrol-listesi', { kalemIdleri, isaretler: await isaretler(), not: null });
    red(await yaz([kalemler[0]!, baska]), 422, /aynı firmaya/);
    const cikmamis = await kapidan(firma[1]!);
    red(await yaz([...kalemler, cikmamis]), 422, /çıkışı yapılmamış/);
    assert.deepEqual((await eksikler()).filter((e) => e.yer === 'Deneme Müşteri B').map((e) => [e.kalemIdleri, e.isIdleri, e.durum, e.goturenler]), [[kalemler, [], 'listesiz', ['firma']]]);
    tamam(await yaz(kalemler));
    assert.deepEqual((await eksikler()).filter((e) => e.yer === 'Deneme Müşteri B'), []);
    const durumlar = await Promise.all(kalemler.map((kalem) => durumOf({ kalem })));
    assert.deepEqual(durumlar.map((d) => [d!.durum, d!.kayit!.teslimdenSonra]), [['tam', true], ['tam', true], ['tam', true]]);
    assert.equal(new Set(durumlar.map((d) => d!.anahtar)).size, 1);
    assert.equal((await haberler(true)).filter((x) => x.metin.startsWith('Deneme Müşteri B · ')).filter((x) => /doldurulmadan/.test(x.metin)).length, 0);

    const sorulan = async (kalemId: number) => tamam(await istek<KontrolMaddeleriCevabi>(depocu, 'GET', `/sevkiyat/kontrol-maddeleri?kalemId=${String(kalemId)}`));
    const [aracla, sayi] = [await kapidan(firma[1]!, 'biz'), await haberSayisi()];
    const is = await isAc('2026-11-30', nokta[1]!, 'teslimat', 'planlandi');
    await o().sahip.sorgu('UPDATE sevkiyat_isi SET tetiklendi = now(), tetikleyen_kisi_id = $2 WHERE id = $1', [is, kaliteciId]);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET is_id = $1 WHERE id = $2', [is, aracla]);
    const sorulmaz = { maddeler: [], firmaAd: null };
    assert.deepEqual([await sorulan(aracla), await sorulan(999_999), await sorulan(cikmamis)], [sorulmaz, sorulmaz, { maddeler: await maddeler(), firmaAd: 'Deneme Müşteri B' }]);
    tamam(await cikis(aracla));
    assert.deepEqual([await durumOf({ kalem: aracla }), await haberSayisi()], [undefined, sayi]);
  });

  test('5416: araç planı olmadan bizim araçla giden kalemin listesi de sorulur, eksikse kaliteye gider; satır götüreni söyler', async () => {
    const firma4 = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri D', 'musteri', $1) RETURNING id", [kaliteciId]);
    const [bizim, alinan] = [await kapidan(firma4), await kapidan(firma4)];
    const once = await haberSayisi();
    for (const k of [bizim, alinan]) tamam(await cikis(k));
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET tasima = 'biz' WHERE id = $1", [bizim]);
    assert.equal(await haberSayisi(), once + 1);
    assert.deepEqual((await eksikler()).filter((e) => e.yer === 'Deneme Müşteri D').map((e) => [e.kalemIdleri, e.goturenler]), [[[bizim, alinan], ['firma', 'biz']]]);
  });

  test('durumlar aralığa göre gelir: iş sefer ya da teslim gününde, kalem tesis gününde; iptal edilen iş gelmez', async () => {
    const aralik = async (b: string, s: string) => tamam(await istek<KontrolListesiCevabi>(sevkiyatci, 'GET', `/sevkiyat/kontrol-listesi?baslangic=${b}&bitis=${s}`)).durumlar;
    const is = await isAc('2027-03-10', nokta[0]!), kalem = await kapidan(firma[0]!);
    await yolaCikar('2027-03-10', [{ is }]);
    tamam(await doldur([is]));
    tamam(await cikis(kalem));
    // Gece yarısından hemen sonra (tesis saati) çıkan kalem ertesi günündür.
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET depo_zamani = '2027-03-14T22:30:00Z' WHERE id = $1", [kalem]);
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'tamamlandi', durum_zamani = '2027-03-11T22:30:00Z' WHERE id = $1", [is]);
    const gelen = async (g: string) => { const l = await aralik(g, g); return [l.some((d) => d.isId === is), l.some((d) => d.kalemId === kalem)]; };
    assert.deepEqual([await gelen('2027-03-10'), await gelen('2027-03-11'), await gelen('2027-03-12'), await gelen('2027-03-14'), await gelen('2027-03-15')],
      [[true, false], [false, false], [true, false], [false, false], [false, true]]);
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'havuzda' WHERE id = $1", [is]);
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'yolda', iptal_edildi = now() WHERE id = $1", [is]);
    assert.deepEqual(await gelen('2027-03-10'), [false, false]);
  });

  test('aktarmanın haberi malı yüklediğimiz yeri yazar; durakta biri listesiz biri eksikse satır listesizdir; onaysız plan durak sayılmaz', async () => {
    const gun = yeniGun();
    const aktarma = await isAc(gun, nokta[1]!, 'aktarma'), a = await isAc(gun, nokta[2]!), b = await isAc(gun, nokta[2]!);
    await yolaCikar(gun, [{ is: aktarma, alis: true }, { is: aktarma }, { is: a }, { is: b }]);
    const once = await haberSayisi();
    await teslimEt(aktarma);
    assert.match((await haberler())[once]!.metin, /^Deneme Müşteri B, Deneme Müşteri B kapısı · /);
    tamam(await doldur([a], [0]));
    await teslimEt(b);
    const satir = (await eksikler()).find((e) => e.isIdleri.includes(a))!;
    assert.deepEqual([satir.isIdleri, satir.durum, satir.eksik], [[a, b], 'listesiz', 1]);
    const gunler = (await eksikler()).map((e) => e.gun);
    assert.deepEqual(gunler, [...gunler].sort().reverse(), 'yeniden eskiye');

    const planda = await isAc('2026-11-30', nokta[0]!);
    const plan = await yolaCikar('2026-11-30', [{ is: planda }]);
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'havuzda' WHERE id = $1", [planda]);
    await o().sahip.sorgu('UPDATE sevkiyat_plani SET onaylandi = NULL WHERE id = $1', [plan]);
    await teslimEt(planda);
    assert.equal((await durumOf({ is: planda }))!.anahtar, `is:2026-11-30:${String(planda)}`);
  });

  test('araçla giden kalemin çıkışına liste yazılmaz; bir kalemin çıkışı geri alınınca ötekinin işareti durur; listeyi eksik dolduran kaliteci kendine haber almaz', async () => {
    const aracla = await kapidan(firma[1]!, 'biz');
    const is = await isAc('2026-11-30', nokta[1]!, 'teslimat', 'planlandi');
    await o().sahip.sorgu('UPDATE sevkiyat_isi SET tetiklendi = now(), tetikleyen_kisi_id = $2 WHERE id = $1', [is, kaliteciId]);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET is_id = $1 WHERE id = $2', [is, aracla]);
    red(await cikis(aracla, { kontrol: { isaretler: await isaretler(), not: null } }), 422, /araçla gidiyor/);
    assert.equal(await say('SELECT count(*)::int AS n FROM sevkiyat_bekleyen WHERE id = $1 AND depo_zamani IS NOT NULL', [aracla]), 0);

    const [x, y] = [await kapidan(firma[2]!), await kapidan(firma[2]!)];
    tamam(await cikis(x));
    tamam(await cikis(y));
    tamam(await istek(depocu, 'POST', `/stok/depo-sevk/${String(x)}/geri-al`));
    assert.deepEqual([await durumOf({ kalem: x }), (await durumOf({ kalem: y }))?.durum], [undefined, 'listesiz']);

    const ikili = await rolluKisi('ikili', ['sayfa.sevkiyat', 'sevkiyat.oku', 'sevkiyat.is-yaz', 'kalite-merkezi.yaz']);
    const gun = yeniGun(), dolan = await isAc(gun, nokta[0]!), once = await haberSayisi();
    await yolaCikar(gun, [{ is: dolan }]);
    tamam(await doldur([dolan], [0], null, ikili.cerez));
    assert.deepEqual([await haberSayisi(), await say('SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tur = $1 AND kisi_id = $2', [TUR, ikili.id])], [once + 1, 0]);
  });

  test('yetki: okuyan doldurmaz; kalite haberi alır, okur; aynı istek iki kez gelirse tek kayıt', async () => {
    const gun = yeniGun();
    const is = await isAc(gun, nokta[2]!);
    await yolaCikar(gun, [{ is }]);
    assert.equal((await doldur([is], [], null, izleyen)).durum, 403);
    assert.equal((await doldur([is], [], null, kaliteci)).durum, 403);
    assert.equal((await istek(depocu, 'GET', '/sevkiyat/kontrol-listesi?baslangic=2026-11-01&bitis=2026-11-30')).durum, 403);
    tamam(await istek(depocu, 'GET', '/sevkiyat/kontrol-maddeleri'));
    const kimlik = randomUUID(), govde = { isIdleri: [is], isaretler: await isaretler([0]), not: null };
    tamam(await istek(sevkiyatci, 'POST', '/sevkiyat/kontrol-listesi', govde, kimlik));
    tamam(await istek(sevkiyatci, 'POST', '/sevkiyat/kontrol-listesi', govde, kimlik));
    assert.equal(await say('SELECT count(*)::int AS n FROM sevkiyat_kontrol_bagi WHERE is_id = $1', [is]), 1);
    assert.equal((await liste(kaliteci)).durumlar.find((d) => d.isId === is)?.durum, 'eksik');
  });

  test('aynı durağı aynı anda iki kişi doldurur, biri de teslim eder: hepsi geçer, haber tektir', async () => {
    const once = await haberSayisi();
    const gun = yeniGun();
    const isler = [await isAc(gun, nokta[0]!), await isAc(gun, nokta[0]!), await isAc(gun, nokta[0]!)];
    await yolaCikar(gun, isler.map((is) => ({ is })));
    const c = await Promise.all([doldur(isler, [0]), doldur([...isler].reverse(), [1]), durumYaz(isler[0]!, 'tamamlandi'), durumYaz(isler[2]!, 'tamamlandi')]);
    assert.deepEqual(c.map((x) => x.durum), [200, 200, 200, 200], JSON.stringify(c.map((x) => x.govde)));
    assert.equal(await haberSayisi(), once + 1);
    for (const is of isler) assert.equal((await durumOf({ is }))!.durum, 'eksik');
  });

  test('liste kaydedilirken iş başka araca geçerse kayıt yazılmaz: durak plan kilidinin altında yeniden okunur', async () => {
    const gun = yeniGun();
    const is = await isAc(gun, nokta[0]!);
    const plan = await yolaCikar(gun, [{ is }]);
    const baska = await tek("INSERT INTO sevkiyat_araci (ad, tur, kapasite_kilogram, kapasite_palet, musait_baslangic, musait_bitis) VALUES ('Deneme Araç 2', 'kamyonet', 1000, 4, '08:00', '18:00') RETURNING id");
    let bekleyen: ReturnType<typeof doldur> | undefined;
    await o().sahip.tx(async (db) => {
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM sevkiyat_plani WHERE id = $1 FOR UPDATE', [plan]))!.pid;
      bekleyen = doldur([is]);
      const bekler = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid]))!.n;
      for (let i = 0; i < 400 && await bekler() < 1; i += 1) await new Promise((coz) => { setTimeout(coz, 25); });
      assert.equal(await bekler(), 1, 'kayıt plan kilidinde beklemeli');
      // Onaylı plan değişmez: onay geri alınır, iş öteki araca geçer, plan yeniden onaylanır.
      await db.sorgu('UPDATE sevkiyat_plani SET onaylandi = NULL WHERE id = $1', [plan]);
      await db.sorgu('INSERT INTO sevkiyat_plan_araci (plan_id, arac_id) VALUES ($1, $2)', [plan, baska]);
      await db.sorgu('UPDATE sevkiyat_plan_duragi SET arac_id = $1 WHERE plan_id = $2', [baska, plan]);
      await db.sorgu('UPDATE sevkiyat_plani SET onaylandi = now() WHERE id = $1', [plan]);
    });
    red(await bekleyen!, 409, /işleri bu sırada değişti/);
    assert.equal(await durumOf({ is }), undefined);
    tamam(await doldur([is]));
    assert.equal((await durumOf({ is }))!.durum, 'tam');
  });

  test('haberdeki firma malı alandır, durağın sahibi değil; dönecek ya da listeden kaldırılmış kalemde liste sorulmaz', async () => {
    const gun = yeniGun();
    const [is, kalem] = [await isAc(gun, nokta[0]!), await kapidan(firma[2]!, 'biz')];
    await o().sahip.sorgu('UPDATE sevkiyat_isi SET tetiklendi = now(), tetikleyen_kisi_id = $2 WHERE id = $1', [is, kaliteciId]);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET is_id = $1 WHERE id = $2', [is, kalem]);
    await yolaCikar(gun, [{ is }]);
    tamam(await cikis(kalem));
    await teslimEt(is);
    assert.match((await haberler()).at(-1)!.metin, /^Deneme Fasoncu, Deneme Müşteri A kapısı · /);

    const sorulan = async (id: number) => tamam(await istek<KontrolMaddeleriCevabi>(depocu, 'GET', `/sevkiyat/kontrol-maddeleri?kalemId=${String(id)}`)).maddeler.length;
    const [donecek, kaldirilan] = [await kapidan(firma[0]!), await kapidan(firma[0]!)];
    assert.ok(await sorulan(donecek) > 0 && await sorulan(kaldirilan) > 0);
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET yon = 'gelis' WHERE id = $1", [donecek]);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET kaldirildi = now(), kaldiran_kisi_id = $2 WHERE id = $1', [kaldirilan, kaliteciId]);
    assert.deepEqual([await sorulan(donecek), await sorulan(kaldirilan)], [0, 0]);
  });

  test('haber ya da işaret yazılamazsa teslim ve depo çıkışı yine olur', async () => {
    const gun = yeniGun();
    const is = await isAc(gun, nokta[0]!), dolu = await isAc(gun, nokta[1]!);
    await yolaCikar(gun, [{ is }, { is: dolu }]);
    const [kalem, ikinci] = [await kapidan(firma[0]!), await kapidan(firma[0]!)];
    await o().sahip.sorgu('ALTER TABLE sevkiyat_kontrol_haberi RENAME TO sevkiyat_kontrol_haberi_yok');
    try {
      await teslimEt(is);
      tamam(await cikis(kalem));
      tamam(await doldur([dolu], [0]));
      const uyarilar: string[] = [];
      await o().vt.tx((db) => depoCikisiYaz(db, kaliteciId, ikinci, null, undefined, undefined, { uyar: (m) => { uyarilar.push(m); }, hata: () => undefined }));
      assert.deepEqual(uyarilar, ['Sevkiyat kontrol listesi işareti ya da haberi yazılamadı'], 'hata günlüğe düşer');
    } finally {
      await o().sahip.sorgu('ALTER TABLE sevkiyat_kontrol_haberi_yok RENAME TO sevkiyat_kontrol_haberi');
    }
    assert.equal(await say("SELECT count(*)::int AS n FROM sevkiyat_isi WHERE id = $1 AND durum = 'tamamlandi'", [is]), 1);
    assert.equal(await say('SELECT count(*)::int AS n FROM sevkiyat_bekleyen WHERE id = $1 AND depo_zamani IS NOT NULL', [kalem]), 1);
    assert.equal((await durumOf({ is: dolu }))!.eksik, 1, 'doldurulan liste haber yazılamasa da durur');
  });

  test('göç: kayıt ve bağları değişmez, bağ tam birine bağlıdır, sınırlar veritabanında da durur', async () => {
    const id = await tek('SELECT id::int AS id FROM sevkiyat_kontrol_kaydi ORDER BY id LIMIT 1');
    const is = await tek('SELECT is_id AS id FROM sevkiyat_kontrol_bagi WHERE is_id IS NOT NULL ORDER BY id LIMIT 1');
    const duser = (sql: string, p: unknown[] = []) => assert.rejects(o().sahip.sorgu(sql, p), sql);
    await duser('UPDATE sevkiyat_kontrol_kaydi SET eksik = 0 WHERE id = $1', [id]);
    await duser('DELETE FROM sevkiyat_kontrol_kaydi WHERE id = $1', [id]);
    await duser('DELETE FROM sevkiyat_kontrol_bagi WHERE kayit_id = $1', [id]);
    await duser('INSERT INTO sevkiyat_kontrol_bagi (kayit_id, is_id, kalem_id) VALUES ($1, NULL, NULL)', [id]);
    await duser('INSERT INTO sevkiyat_kontrol_bagi (kayit_id, is_id, kalem_id) VALUES ($1, $2, (SELECT min(id) FROM sevkiyat_bekleyen))', [id, is]);
    await duser('INSERT INTO sevkiyat_kontrol_listesiz (anahtar) VALUES ($1)', ['deneme']);
    await duser("INSERT INTO sevkiyat_kontrol_maddesi (metin, sira, ekleyen_kisi_id) VALUES (' boşluklu', 1, $1)", [kaliteciId]);
    await duser('INSERT INTO sevkiyat_kontrol_maddesi (metin, sira, ekleyen_kisi_id) SELECT metin, 9, $1 FROM sevkiyat_kontrol_maddesi WHERE kaldirildi IS NULL LIMIT 1', [kaliteciId]);
    assert.ok(yonetici !== '');
  });
});
