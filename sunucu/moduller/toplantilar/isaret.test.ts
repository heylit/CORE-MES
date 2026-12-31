import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KatmanlarCevabi } from '#paylasilan/sozlesme/belge-merkezi-katman.ts';
import type { Toplanti, ToplantiAcGovdesi, ToplantiCizimleriCevabi, ToplantiIsaretleriCevabi } from '#paylasilan/sozlesme/toplantilar.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kayitKlasoruAc, silmeDortGozOkuyucuKaydet } from '../ortak-dosyalar/disari.ts';

// 4129-3 (TOP-23): toplantı çizimi üzerine işaret ve not. Dosyalar sentetiktir (imza + rastgele bayt), ad ORN-.
const PAROLA = 'dogru-parola-1';
const GUN_MS = 86_400_000;
// Gün bir kez okunur: gece yarısını geçen koşuda kurulan tarih ile beklenen tarih ayrışmasın.
const BASLANGIC = Date.now();
const gun = (fark: number): string => tesisGunu(BASLANGIC + fark * GUN_MS);
const an = (g: string, saat: string): string => `${g}T${saat}:00+03:00`;
const pdf = (): Buffer => Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(2000)]);
const step = (): Buffer => Buffer.concat([Buffer.from('ISO-10303-21;\nHEADER;\n'), randomBytes(1500)]);

interface Cevap<T> { durum: number; govde: T }
type Kisi = { id: number; cerez: string };

describe('toplantı çizim işaretleri (4129-3, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let yonetici: Kisi, yazar: Kisi, yazar2: Kisi, yabanciYazar: Kisi, cizimsizYazar: Kisi, okuyanKatilimci: Kisi, cizimsizKatilimci: Kisi, yabanci: Kisi;

  async function istek<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: { cookie: cerez, ...(yontem === 'GET' ? {} : { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }) },
    });
    return { durum: c.statusCode, govde: (c.headers['content-type'] ?? '').includes('json') ? c.json() as T : (undefined as T) };
  }
  async function tamam<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
    const c = await istek<T>(cerez, yontem, url, payload);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  }
  async function kisiAc(ad: string, islemler: readonly string[] | null): Promise<Kisi> {
    const kullaniciAdi = `${ad}${randomBytes(3).toString('hex')}`;
    const id = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi, parola: PAROLA }));
    if (islemler !== null) {
      await ortam.vt.tx(async (db) => {
        const rol = `rol_${kullaniciAdi}`;
        await db.sorgu('INSERT INTO rol (kod, ad) VALUES ($1, $1)', [rol]);
        for (const i of islemler) await db.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT id, $2 FROM rol WHERE kod = $1', [rol, i]);
        await db.sorgu('UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = $2) WHERE kisi_id = $1', [id, rol]);
      });
    }
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    return { id, cerez: String(g.headers['set-cookie']).split(';')[0] ?? '' };
  }
  async function yukle(icerik: Buffer): Promise<string> {
    const ozet = createHash('sha256').update(icerik).digest('hex');
    const r = await istek(yonetici.cerez, 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    assert.equal(r.durum, 200);
    return ozet;
  }
  type Belge = { id: number; surum: number; revizyonlar: { id: number; durum: string }[] };
  async function belge(ad: string, tur: string, icerik: Buffer, dosyaAdi: string, yayinla = true): Promise<{ belgeId: number; revizyonId: number }> {
    const b = await tamam<Belge>(yonetici.cerez, 'POST', '/cizimler', { ad, tur, ozet: await yukle(icerik), dosyaAdi });
    if (yayinla) await tamam<Belge>(yonetici.cerez, 'POST', `/cizimler/${String(b.id)}/revizyonlar/${String(b.revizyonlar[0]!.id)}/yayinla`, { surum: b.surum });
    return { belgeId: b.id, revizyonId: b.revizyonlar[0]!.id };
  }
  const toplanti = (sahip: Kisi, ek: Partial<ToplantiAcGovdesi> = {}): Promise<Toplanti> => tamam<Toplanti>(sahip.cerez, 'POST', '/toplantilar', {
    baslik: 'ORN-Teknik gözden geçirme', tur: 'uretim', baslangic: an(gun(1), '09:30'), bitis: an(gun(1), '10:15'), yer: null,
    konu: { tur: 'serbest' }, epostaGonder: false, gundem: ['ORN-Flanş toleransı', 'ORN-Delik derinliği'],
    katilimcilar: [okuyanKatilimci, cizimsizKatilimci].map((k) => ({ kisiId: k.id, zorunlu: true })), ...ek,
  });

  before(async () => {
    ortam = await testVeritabaniKur('toplantilar_isaret');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonetici = await kisiAc('yonetici', null);
    yazar = await kisiAc('yazar', ['sayfa.toplantilar', 'toplantilar.yaz', 'belge-merkezi.oku']);
    yazar2 = await kisiAc('yazar2', ['sayfa.toplantilar', 'toplantilar.yaz', 'belge-merkezi.oku']);
    cizimsizYazar = await kisiAc('cizimsiz', ['sayfa.toplantilar', 'toplantilar.yaz']);
    yabanciYazar = await kisiAc('ybyazar', ['sayfa.toplantilar', 'toplantilar.yaz', 'belge-merkezi.oku']);
    okuyanKatilimci = await kisiAc('okuyan', ['belge-merkezi.oku']);
    cizimsizKatilimci = await kisiAc('katilimci', []);
    yabanci = await kisiAc('yabanci', ['belge-merkezi.oku']);
  });
  after(async () => { await app.close(); await ortam.kaldir(); });

  // Toplantı, bağlı PDF ve 3B çizimle açılır.
  async function hazirla(sahip: Kisi, ek: Partial<ToplantiAcGovdesi> = {}): Promise<{ t: Toplanti; pdfId: number; modelId: number; yol: string }> {
    const t = await toplanti(sahip, ek);
    const resim = await belge(`ORN-PRC-${randomBytes(2).toString('hex')} Resim`, 'teknik-resim', pdf(), 'orn.pdf');
    const model = await belge(`ORN-PRC-${randomBytes(2).toString('hex')} Model`, '3b-model', step(), 'orn.step');
    const yol = `/toplantilar/${String(t.id)}/cizimler`;
    await tamam(sahip.cerez, 'POST', yol, { ...resim, gundemSira: 1 });
    const l = await tamam<ToplantiCizimleriCevabi>(sahip.cerez, 'POST', yol, { ...model, gundemSira: null });
    return { t, yol, pdfId: l.cizimler.find((c) => c.dosyaTuru === 'pdf')!.id, modelId: l.cizimler.find((c) => c.dosyaTuru === 'step')!.id };
  }
  const yazar2Kisi = (): Kisi => yazar2;
  const RAPTIYE = { tur: 'raptiye', x: 120, y: 80, renk: 'stop' } as const;

  test('TOP-23: beş tür işaret PDF çizime notla konur; okuyan katılımcı görür ama değiştiremez, çizim işlemi olmayan 403 (uçta), yabancı 403; 3B çizime 400', async () => {
    const h = await hazirla(yazar);
    const yol = `${h.yol}/${String(h.pdfId)}/isaretler`;
    const isaretler = [
      RAPTIYE,
      { tur: 'ok', x0: 10, y0: 10, x1: 60, y1: 40, renk: 'hazard' },
      { tur: 'daire', x: 200, y: 200, g: 40, y2: 30, renk: 'run' },
      { tur: 'cizgi', noktalar: [[0, 0], [5, 5], [10, 12]], renk: 'done' },
      { tur: 'yazi', x: 300, y: 50, metin: 'ORN-Ø12 H7?', renk: 'ink' },
    ];
    for (const [k, i] of isaretler.entries()) await tamam(yazar.cerez, 'POST', yol, { sayfa: 1 + (k % 2), isaret: i, not: k === 0 ? 'ORN-tolerans genişlesin mi?' : null });
    const l = await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'GET', yol);
    assert.deepEqual(l.isaretler.map((i) => [i.isaret.tur, i.sayfa, i.not, i.degistirebilir, i.yazan.id]), [
      ['raptiye', 1, 'ORN-tolerans genişlesin mi?', true, yazar.id], ['ok', 2, null, true, yazar.id], ['daire', 1, null, true, yazar.id],
      ['cizgi', 2, null, true, yazar.id], ['yazi', 1, null, true, yazar.id],
    ]);
    assert.deepEqual(l.isaretler[3]!.isaret, isaretler[3]);
    assert.deepEqual(l.izinler, { yaz: true });
    const okuyan = await tamam<ToplantiIsaretleriCevabi>(okuyanKatilimci.cerez, 'GET', yol);
    assert.deepEqual([okuyan.isaretler.length, okuyan.isaretler.some((i) => i.degistirebilir), okuyan.izinler.yaz], [5, false, false]);
    assert.equal((await istek(cizimsizKatilimci.cerez, 'GET', yol)).durum, 403);
    assert.equal((await istek(yabanci.cerez, 'GET', yol)).durum, 403);
    // 3B çizime PDF işareti konmaz; 3B modelde yalnız yüzey raptiyesi (4129-4) konur.
    const modelYol = `${h.yol}/${String(h.modelId)}/isaretler`;
    assert.equal((await istek(yazar.cerez, 'POST', modelYol, { sayfa: 1, isaret: RAPTIYE, not: null })).durum, 400);
    assert.equal((await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'GET', modelYol)).izinler.yaz, true);
    // Toplantıda olmayan çizim 404.
    assert.equal((await istek(yazar.cerez, 'POST', `${h.yol}/999999/isaretler`, { sayfa: 1, isaret: RAPTIYE, not: null })).durum, 404);
  });

  test('TOP-23: sunucu şeması ekrandaki kuralları uygular: sonlu sayı, sayfa sınırı, renk listesi, yazı uzunluğu, en çok 500 nokta, kısa ok ve küçük daire yok', async () => {
    const h = await hazirla(yazar);
    const yol = `${h.yol}/${String(h.pdfId)}/isaretler`;
    const red = async (isaret: unknown, ek: object = {}) => (await istek(yazar.cerez, 'POST', yol, { sayfa: 1, isaret, not: null, ...ek })).durum;
    assert.equal(await red({ ...RAPTIYE, x: -1 }), 400);
    assert.equal(await red({ ...RAPTIYE, x: 14401 }), 400);
    assert.equal(await red({ ...RAPTIYE, renk: 'mor' }), 400);
    assert.equal(await red({ ...RAPTIYE, x: '12' }), 400);
    assert.equal(await red({ tur: 'ok', x0: 10, y0: 10, x1: 12, y1: 11, renk: 'stop' }), 400);
    assert.equal(await red({ tur: 'daire', x: 10, y: 10, g: 3, y2: 30, renk: 'stop' }), 400);
    assert.equal(await red({ tur: 'yazi', x: 10, y: 10, metin: 'x'.repeat(201), renk: 'stop' }), 400);
    assert.equal(await red({ tur: 'yazi', x: 10, y: 10, metin: '   ', renk: 'stop' }), 400);
    assert.equal(await red({ tur: 'cizgi', noktalar: Array.from({ length: 501 }, (_, k) => [k, k]), renk: 'stop' }), 400);
    assert.equal(await red({ tur: 'cizgi', noktalar: [[1, 1], [2, 2]], renk: 'stop' }), 400);
    assert.equal(await red({ tur: 'kare', x: 1, y: 1, renk: 'stop' }), 400);
    assert.equal(await red(RAPTIYE, { not: 'n'.repeat(1001) }), 400);
    assert.equal(await red(RAPTIYE, { sayfa: 0 }), 400);
    // Sonsuz sayı JSON'da yazılamaz; gövde elle yazılır.
    const sonsuz = await app.inject({
      method: 'POST', url: `/api${yol}`, headers: { cookie: yazar.cerez, 'content-type': 'application/json', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
      payload: '{"sayfa":1,"isaret":{"tur":"raptiye","x":1e400,"y":1,"renk":"stop"},"not":null}',
    });
    assert.equal(sonsuz.statusCode, 400);
    assert.equal(await red({ tur: 'cizgi', noktalar: Array.from({ length: 500 }, (_, k) => [k, k]), renk: 'stop' }), 200);
    assert.equal((await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'GET', yol)).isaretler.length, 1);
  });

  test('TOP-23: yalnız koyan değiştirir ve siler; eski sürümle değiştirme ve silme 409; ikinci çizimin listesi ayrı; kapanınca 409; başka çizimin işareti 404; toplantıyı görmeyen yazar 403 ve kayıt değişmez', async () => {
    const h = await hazirla(yazar, { baslangic: an(gun(-1), '09:30'), bitis: an(gun(-1), '10:15'), katilimcilar: [okuyanKatilimci, cizimsizKatilimci, yazar2Kisi(), cizimsizYazar].map((k) => ({ kisiId: k.id, zorunlu: true })) });
    const yol = `${h.yol}/${String(h.pdfId)}/isaretler`;
    const l = await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'POST', yol, { sayfa: 1, isaret: RAPTIYE, not: 'ORN-ilk' });
    const i = l.isaretler[0]!;
    // Başka katılımcı yazar görür, değiştiremez.
    const ikinciGorus = await tamam<ToplantiIsaretleriCevabi>(yazar2.cerez, 'GET', yol);
    assert.equal(ikinciGorus.isaretler[0]!.degistirebilir, false);
    assert.equal((await istek(yazar2.cerez, 'POST', `${yol}/${String(i.id)}/degistir`, { isaret: RAPTIYE, not: 'x', surum: i.surum })).durum, 403);
    assert.equal((await istek(yazar2.cerez, 'POST', `${yol}/${String(i.id)}/sil`, { surum: i.surum })).durum, 403);
    // Çizim okuma işlemi olmayan katılımcı yazar işaret koyamaz.
    assert.equal((await istek(cizimsizYazar.cerez, 'POST', yol, { sayfa: 1, isaret: RAPTIYE, not: null })).durum, 403);
    // Toplantıyı görmeyen ama çizim okuyan yazar hiçbir şey yapamaz.
    assert.equal((await istek(yabanciYazar.cerez, 'POST', yol, { sayfa: 1, isaret: RAPTIYE, not: null })).durum, 403);
    assert.equal((await istek(yabanciYazar.cerez, 'POST', `${yol}/${String(i.id)}/sil`, { surum: i.surum })).durum, 403);
    assert.equal((await istek(yabanciYazar.cerez, 'GET', yol)).durum, 403);
    // Başka çizimin adresiyle bu işaret bulunmaz.
    const ikinciPdf = await belge(`ORN-PRC-${randomBytes(2).toString('hex')} Ek`, 'teknik-resim', pdf(), 'orn.pdf');
    const ek = (await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'POST', h.yol, { ...ikinciPdf, gundemSira: 2 })).cizimler.find((c) => c.belgeId === ikinciPdf.belgeId)!.id;
    assert.equal((await istek(yazar.cerez, 'POST', `${h.yol}/${String(ek)}/isaretler/${String(i.id)}/sil`, { surum: i.surum })).durum, 404);
    // Aynı toplantının ikinci çiziminin listesi birincinin işaretini taşımaz (liste çizime göre süzülür).
    assert.deepEqual((await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'GET', `${h.yol}/${String(ek)}/isaretler`)).isaretler, []);
    const d = await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'POST', `${yol}/${String(i.id)}/degistir`, { isaret: { ...RAPTIYE, x: 140 }, not: 'ORN-ikinci', surum: i.surum });
    assert.deepEqual([d.isaretler[0]!.isaret, d.isaretler[0]!.not, d.isaretler[0]!.surum], [{ ...RAPTIYE, x: 140 }, 'ORN-ikinci', i.surum + 1]);
    assert.equal((await istek(yazar.cerez, 'POST', `${yol}/${String(i.id)}/degistir`, { isaret: RAPTIYE, not: null, surum: i.surum })).durum, 409);
    // Eski sürümle silme de reddedilir; işaret yerinde kalır.
    assert.equal((await istek(yazar.cerez, 'POST', `${yol}/${String(i.id)}/sil`, { surum: i.surum })).durum, 409);
    assert.equal((await istek(yazar.cerez, 'POST', `${yol}/999999/sil`, { surum: 1 })).durum, 404);
    assert.deepEqual((await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'GET', yol)).isaretler.map((x) => x.not), ['ORN-ikinci']);
    const g = await tamam<Toplanti>(yazar.cerez, 'GET', `/toplantilar/${String(h.t.id)}`);
    await tamam(yazar.cerez, 'POST', `/toplantilar/${String(h.t.id)}/yapildi`, { surum: g.surum });
    assert.equal((await istek(yazar.cerez, 'POST', yol, { sayfa: 1, isaret: RAPTIYE, not: null })).durum, 409);
    assert.equal((await istek(yazar.cerez, 'POST', `${yol}/${String(i.id)}/sil`, { surum: i.surum + 1 })).durum, 409);
    const kapali = await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'GET', yol);
    assert.deepEqual([kapali.isaretler.length, kapali.izinler.yaz, kapali.isaretler[0]!.degistirebilir], [1, false, false]);
  });

  const UC = { nokta: [10, 5, 2], normal: [0, 0, 1], kamera: { konum: [80, 60, 90], hedef: [10, 5, 0] } } as const;

  test('TOP-25 (4129-4): 3B modele yüzey raptiyesi notla konur ve kamerasıyla okunur; PDF listesine karışmaz; okuyan görür, değiştiremez', async () => {
    const h = await hazirla(yazar);
    const modelYol = `${h.yol}/${String(h.modelId)}/isaretler`, pdfYol = `${h.yol}/${String(h.pdfId)}/isaretler`;
    await tamam(yazar.cerez, 'POST', modelYol, { ucBoyut: UC, not: 'ORN-Ø8 delik derinliği 25 olsun' });
    await tamam(yazar.cerez, 'POST', pdfYol, { sayfa: 1, isaret: RAPTIYE, not: null });
    const m = await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'GET', modelYol);
    assert.deepEqual(m.raptiyeler3B.map((r) => [r.ucBoyut, r.not, r.degistirebilir, r.yazan.id]), [[UC, 'ORN-Ø8 delik derinliği 25 olsun', true, yazar.id]]);
    assert.deepEqual(m.isaretler, []);
    const p = await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'GET', pdfYol);
    assert.deepEqual([p.isaretler.length, p.raptiyeler3B.length], [1, 0]);
    const okuyan = await tamam<ToplantiIsaretleriCevabi>(okuyanKatilimci.cerez, 'GET', modelYol);
    assert.deepEqual([okuyan.raptiyeler3B.length, okuyan.raptiyeler3B[0]!.degistirebilir, okuyan.izinler.yaz], [1, false, false]);
    assert.equal((await istek(cizimsizKatilimci.cerez, 'GET', modelYol)).durum, 403);
  });

  test('TOP-25: 3B raptiye kuralları sunucuda: PDF çizime ucBoyut 400, ikisi birden 400, sıfır yüzey yönü 400, hedefin üstünde kamera 400, sınır dışı 400', async () => {
    const h = await hazirla(yazar);
    const modelYol = `${h.yol}/${String(h.modelId)}/isaretler`, pdfYol = `${h.yol}/${String(h.pdfId)}/isaretler`;
    const red = async (yol: string, govde: object) => (await istek(yazar.cerez, 'POST', yol, govde)).durum;
    assert.equal(await red(pdfYol, { ucBoyut: UC, not: null }), 400);
    assert.equal(await red(modelYol, { ucBoyut: UC, sayfa: 1, isaret: RAPTIYE, not: null }), 400);
    assert.equal(await red(modelYol, { ucBoyut: { ...UC, normal: [0, 0, 0] }, not: null }), 400);
    assert.equal(await red(modelYol, { ucBoyut: { ...UC, kamera: { konum: [1, 2, 3], hedef: [1, 2, 3] } }, not: null }), 400);
    assert.equal(await red(modelYol, { ucBoyut: { ...UC, nokta: [1e8, 0, 0] }, not: null }), 400);
    assert.equal(await red(modelYol, { ucBoyut: { ...UC, nokta: [1, 2] }, not: null }), 400);
    assert.equal((await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'GET', modelYol)).raptiyeler3B.length, 0);
  });

  test('TOP-25: 3B raptiyenin notunu yalnız koyan değiştirir ve siler; PDF gövdesiyle değiştirme 400; eski sürüm 409; kapanınca 409', async () => {
    const h = await hazirla(yazar, { baslangic: an(gun(-1), '09:30'), bitis: an(gun(-1), '10:15'), katilimcilar: [okuyanKatilimci, yazar2Kisi()].map((k) => ({ kisiId: k.id, zorunlu: true })) });
    const modelYol = `${h.yol}/${String(h.modelId)}/isaretler`;
    const r = (await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'POST', modelYol, { ucBoyut: UC, not: 'ORN-ilk' })).raptiyeler3B[0]!;
    const ryol = `${modelYol}/${String(r.id)}`;
    const turlu = await istek<{ mesaj: string }>(yazar.cerez, 'POST', `${ryol}/degistir`, { isaret: RAPTIYE, not: 'ORN-x', surum: r.surum });
    assert.deepEqual([turlu.durum, turlu.govde.mesaj], [400, 'İşaretin türü değiştirilemez.']);
    assert.equal((await istek(yazar2.cerez, 'POST', `${ryol}/degistir`, { ucBoyut: UC, not: 'ORN-x', surum: r.surum })).durum, 403);
    // Değiştirme yeri ve notu birlikte yazar; dönen kayıt yeni yerdedir.
    const yeniYer = { nokta: [20, 8, 2], normal: [0, 1, 0], kamera: { konum: [0, 150, 40], hedef: [20, 8, 0] } };
    const d = (await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'POST', `${ryol}/degistir`, { ucBoyut: yeniYer, not: 'ORN-ikinci', surum: r.surum })).raptiyeler3B[0]!;
    assert.deepEqual([d.not, d.surum, d.ucBoyut], ['ORN-ikinci', r.surum + 1, yeniYer]);
    assert.deepEqual((await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'GET', modelYol)).raptiyeler3B[0]!.ucBoyut, yeniYer);
    // Eski sürümle değiştirme 409; kayıt yerinde kalır.
    assert.equal((await istek(yazar.cerez, 'POST', `${ryol}/degistir`, { ucBoyut: UC, not: 'ORN-eski', surum: r.surum })).durum, 409);
    assert.equal((await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'GET', modelYol)).raptiyeler3B[0]!.not, 'ORN-ikinci');
    // Olmayan raptiye 404 (tür denetimine takılmaz).
    assert.equal((await istek(yazar.cerez, 'POST', `${modelYol}/999999/sil`, { surum: 1 })).durum, 404);
    assert.equal((await istek(yazar.cerez, 'POST', `${ryol}/sil`, { surum: r.surum })).durum, 409);
    assert.equal((await istek(yazar2.cerez, 'POST', `${ryol}/sil`, { surum: d.surum })).durum, 403);
    assert.deepEqual((await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'POST', `${ryol}/sil`, { surum: d.surum })).raptiyeler3B, []);
    const r2 = (await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'POST', modelYol, { ucBoyut: UC, not: null })).raptiyeler3B[0]!;
    const g = await tamam<Toplanti>(yazar.cerez, 'GET', `/toplantilar/${String(h.t.id)}`);
    await tamam(yazar.cerez, 'POST', `/toplantilar/${String(h.t.id)}/yapildi`, { surum: g.surum });
    assert.equal((await istek(yazar.cerez, 'POST', modelYol, { ucBoyut: UC, not: null })).durum, 409);
    assert.equal((await istek(yazar.cerez, 'POST', `${modelYol}/${String(r2.id)}/degistir`, { ucBoyut: UC, not: 'ORN-z', surum: r2.surum })).durum, 409);
  });

  test('TOP-23: işaretli çizim bağı kaldırılamaz (not kaybolmaz); işaretler silinince kaldırılır', async () => {
    const h = await hazirla(yazar);
    const yol = `${h.yol}/${String(h.pdfId)}/isaretler`;
    const i = (await tamam<ToplantiIsaretleriCevabi>(yazar.cerez, 'POST', yol, { sayfa: 1, isaret: RAPTIYE, not: 'ORN-not' })).isaretler[0]!;
    const red = await istek<{ mesaj: string }>(yazar.cerez, 'POST', `${h.yol}/${String(h.pdfId)}/kaldir`);
    assert.deepEqual([red.durum, red.govde.mesaj], [409, 'Bu çizimde işaret var; önce işaretleri silin.']);
    await tamam(yazar.cerez, 'POST', `${yol}/${String(i.id)}/sil`, { surum: i.surum });
    assert.equal((await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'POST', `${h.yol}/${String(h.pdfId)}/kaldir`)).cizimler.length, 1);
  });

  test('4184-3: toplantı işaretleri Çizim Merkezi\'nde toplantı başına salt okunur katmandır; çizimi gören katılmayan da görür (karar b)', async () => {
    const t = await toplanti(yazar, { baslik: 'ORN-Haftalık üretim' });
    const resim = await belge(`ORN-PRC-${randomBytes(2).toString('hex')} Katman`, 'teknik-resim', pdf(), 'orn.pdf');
    const yol = `/toplantilar/${String(t.id)}/cizimler`;
    const l = await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'POST', yol, { ...resim, gundemSira: null });
    const isaretYolu = `${yol}/${String(l.cizimler[0]!.id)}/isaretler`;
    const DAIRE = { tur: 'daire', x: 200, y: 200, g: 40, y2: 30, renk: 'run' } as const;
    await tamam(yazar.cerez, 'POST', isaretYolu, { sayfa: 1, isaret: RAPTIYE, not: 'ORN-not' });
    await tamam(yazar.cerez, 'POST', isaretYolu, { sayfa: 2, isaret: DAIRE, not: null });
    const katmanYolu = `/cizimler/${String(resim.belgeId)}/revizyonlar/${String(resim.revizyonId)}/katmanlar`;
    const k = (await tamam<KatmanlarCevabi>(yabanci.cerez, 'GET', katmanYolu)).kaynakli;
    assert.deepEqual(k.map((x) => [x.anahtar, x.kaynak, x.ad, x.alt]), [[`toplanti-${String(t.id)}`, 'toplanti', 'ORN-Haftalık üretim', '2 işaret']]);
    assert.deepEqual(k[0]!.ogeler, [{ sayfa: 1, oge: RAPTIYE }, { sayfa: 2, oge: DAIRE }]);
    assert.deepEqual(k[0]!.balonlar, []);
    assert.equal((await istek(cizimsizKatilimci.cerez, 'GET', katmanYolu)).durum, 403, 'çizimi görmeyen katılımcı katmanı da görmez');
  });

  // TOP-34 (4129-5): yapılmış toplantıda işaretli kopya Ortak Dosyalar'a; yükleme kopyayı yazan kişinin kendisidir.
  async function kendiYukle(k: Kisi, icerik: Buffer): Promise<string> {
    const ozet = createHash('sha256').update(icerik).digest('hex');
    assert.equal((await istek(k.cerez, 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') })).durum, 200);
    return ozet;
  }
  const kapat = async (k: Kisi, id: number): Promise<void> => {
    const g = await tamam<Toplanti>(k.cerez, 'GET', `/toplantilar/${String(id)}`);
    await tamam(k.cerez, 'POST', `/toplantilar/${String(id)}/yapildi`, { surum: g.surum });
  };
  const GECMIS = { baslangic: an(gun(-1), '09:30'), bitis: an(gun(-1), '10:15') };

  test('TOP-34 (4129-5): açık toplantıda kopya 409; yapılınca kopya Ortak Dosyalar\'a yazılır, çizim listesinde görünür; yeniden yazım yeni sürüm', async () => {
    const h = await hazirla(yazar, { ...GECMIS, katilimcilar: [okuyanKatilimci, cizimsizKatilimci, yazar2Kisi(), cizimsizYazar].map((k) => ({ kisiId: k.id, zorunlu: true })) });
    const kopya = `${h.yol}/${String(h.pdfId)}/kopya`;
    const acik = await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'GET', h.yol);
    assert.deepEqual([acik.izinler.kopyaYaz, acik.cizimler.every((c) => c.kopya === null)], [false, true]);
    const ilk = await istek<{ mesaj: string }>(yazar.cerez, 'POST', kopya, { ozet: await kendiYukle(yazar, pdf()) });
    assert.deepEqual([ilk.durum, ilk.govde.mesaj], [409, 'İşaretli kopya toplantı yapıldı olunca yazılır.']);
    await kapat(yazar, h.t.id);
    const r = await tamam<{ cizimId: number; klasorId: number; dosyaAdi: string; surumSirasi: number }>(yazar.cerez, 'POST', kopya, { ozet: await kendiYukle(yazar, pdf()) });
    const c = acik.cizimler.find((x) => x.id === h.pdfId)!;
    assert.equal(r.dosyaAdi, `${c.ad}${c.revKodu === null ? '' : ` Rev ${c.revKodu}`} - Madde 1 - ${gun(-1)} ORN-Teknik gözden geçirme (işaretli).pdf`);
    assert.deepEqual([r.cizimId, r.surumSirasi], [h.pdfId, 1]);
    // Model kopyası ayrı dosyadır (Genel madde).
    const m = await tamam<{ dosyaAdi: string; klasorId: number }>(yazar.cerez, 'POST', `${h.yol}/${String(h.modelId)}/kopya`, { ozet: await kendiYukle(yazar, pdf()) });
    assert.match(m.dosyaAdi, /^ORN-PRC-[0-9a-f]+ Model 3B( Rev \S+)? - Genel - .* \(işaretli\)\.pdf$/);
    assert.equal(m.klasorId, r.klasorId);
    const l = await tamam<ToplantiCizimleriCevabi>(okuyanKatilimci.cerez, 'GET', h.yol);
    // Liste sırası çizim listesinin kendi sırasıdır; kopya çizimine göre eşlenir.
    assert.deepEqual(new Map(l.cizimler.map((x) => [x.id, [x.kopya?.klasorId, x.kopya?.dosyaAdi]])), new Map([[h.pdfId, [r.klasorId, r.dosyaAdi]], [h.modelId, [m.klasorId, m.dosyaAdi]]]));
    assert.equal(l.izinler.kopyaYaz, false);
    assert.equal((await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'GET', h.yol)).izinler.kopyaYaz, true);
    // Yeniden yazım aynı dosyanın yeni sürümüdür; liste son yazımı gösterir.
    const ikinci = await tamam<{ surumSirasi: number; dosyaAdi: string }>(yazar2.cerez, 'POST', kopya, { ozet: await kendiYukle(yazar2, pdf()) });
    assert.deepEqual([ikinci.surumSirasi, ikinci.dosyaAdi], [2, r.dosyaAdi]);
    const satirlar = await ortam.vt.sorgu<{ yazan: number; surum: number }>(
      'SELECT yazan_kisi_id AS yazan, surum_sirasi AS surum FROM toplantilar_cizim_kopya WHERE cizim_id = $1 ORDER BY id', [h.pdfId]);
    assert.deepEqual(satirlar, [{ yazan: yazar.id, surum: 1 }, { yazan: yazar2.id, surum: 2 }]);
    // Ad ve klasör iki yazımda aynıdır; liste son yazımı zamanından tanınır.
    const zamanlar = await ortam.vt.sorgu<{ yazildi: string }>(
      `SELECT to_char(yazildi AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS yazildi FROM toplantilar_cizim_kopya WHERE cizim_id = $1 ORDER BY id`, [h.pdfId]);
    const son = (await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'GET', h.yol)).cizimler.find((x) => x.id === h.pdfId)!.kopya!;
    assert.notEqual(zamanlar[0]!.yazildi, zamanlar[1]!.yazildi);
    assert.equal(new Date(son.yazildi).toISOString(), zamanlar[1]!.yazildi);
    // Defter yalnız eklenir.
    await assert.rejects(ortam.vt.sorgu('UPDATE toplantilar_cizim_kopya SET dosya_adi = $1 WHERE cizim_id = $2', ['x.pdf', h.pdfId]));
    await assert.rejects(ortam.vt.sorgu('DELETE FROM toplantilar_cizim_kopya WHERE cizim_id = $1', [h.pdfId]));
  });

  test('TOP-34: aynı adlı çizimlerin (iki PDF, bir 3B) kopyası ayrı dosyalardır; biri ötekinin yeni sürümü olmaz', async () => {
    const t = await toplanti(yazar, GECMIS);
    const yol = `/toplantilar/${String(t.id)}/cizimler`;
    const ad = `ORN-PRC-${randomBytes(2).toString('hex')}`;
    await tamam(yazar.cerez, 'POST', yol, { ...await belge(ad, 'teknik-resim', pdf(), 'orn.pdf'), gundemSira: null });
    await tamam(yazar.cerez, 'POST', yol, { ...await belge(ad, 'teknik-resim', pdf(), 'orn2.pdf'), gundemSira: null });
    const l = await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'POST', yol, { ...await belge(ad, '3b-model', step(), 'orn.step'), gundemSira: null });
    await kapat(yazar, t.id);
    const adlar: string[] = [];
    for (const c of l.cizimler) {
      const r = await tamam<{ dosyaAdi: string; surumSirasi: number }>(yazar.cerez, 'POST', `${yol}/${String(c.id)}/kopya`, { ozet: await kendiYukle(yazar, pdf()) });
      assert.equal(r.surumSirasi, 1);
      adlar.push(r.dosyaAdi);
    }
    assert.equal(new Set(adlar).size, 3);
  });

  test('TOP-34: uzun çizim adı ve başlıkta kopya yazılır; dosya adı uzantı dahil 120 harfi aşmaz', async () => {
    const t = await toplanti(yazar, { ...GECMIS, baslik: `ORN-${'Uzun başlık '.repeat(15)}`.trim() });
    const yol = `/toplantilar/${String(t.id)}/cizimler`;
    const ad = `ORN-PRC-${randomBytes(2).toString('hex')} ${'Gövde '.repeat(15)}`.trim();
    await tamam(yazar.cerez, 'POST', yol, { ...await belge(ad, 'teknik-resim', pdf(), 'orn.pdf'), gundemSira: 1 });
    const l = await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'POST', yol, { ...await belge(ad, 'teknik-resim', pdf(), 'orn2.pdf'), gundemSira: 1 });
    await kapat(yazar, t.id);
    const adlar: string[] = [];
    for (const c of l.cizimler) {
      adlar.push((await tamam<{ dosyaAdi: string }>(yazar.cerez, 'POST', `${yol}/${String(c.id)}/kopya`, { ozet: await kendiYukle(yazar, pdf()) })).dosyaAdi);
    }
    for (const [k, a] of adlar.entries()) {
      assert.equal(a.length <= 120, true, a);
      assert.match(a, /^ORN-PRC-/);
      assert.ok(a.includes(` (${String(l.cizimler[k]!.id)})`) && a.includes(` - Madde 1 - ${gun(-1)} `) && a.endsWith(' (işaretli).pdf'), a);
    }
    assert.equal(new Set(adlar).size, 2);
  });

  test('TOP-34: Ortak Dosyalar\'da arşivlenen kopya yeniden yazılır (yeni dosya, 1. sürüm)', async () => {
    const h = await hazirla(yazar, GECMIS);
    await kapat(yazar, h.t.id);
    const yaz = async () => tamam<{ klasorId: number; surumSirasi: number }>(yazar.cerez, 'POST', `${h.yol}/${String(h.pdfId)}/kopya`, { ozet: await kendiYukle(yazar, pdf()) });
    const dosyalar = () => ortam.vt.sorgu<{ dosya: number; surum: number }>(
      'SELECT dosya_id AS dosya, surum_sirasi AS surum FROM toplantilar_cizim_kopya WHERE cizim_id = $1 ORDER BY id', [h.pdfId]);
    const ilk = await yaz();
    const [satir] = await dosyalar();
    const d = await ortam.vt.tek<{ surum: number }>('SELECT surum FROM ortak_dosyalar_dosya WHERE id = $1', [satir!.dosya]);
    await tamam(yonetici.cerez, 'POST', `/ortak-dosyalar/klasorler/${String(ilk.klasorId)}/dosyalar/${String(satir!.dosya)}/arsivle`, { surum: d!.surum });
    const ikinci = await yaz();
    assert.deepEqual([ikinci.klasorId, ikinci.surumSirasi], [ilk.klasorId, 1]);
    const son = await dosyalar();
    assert.deepEqual(son.map((x) => x.surum), [1, 1]);
    assert.notEqual(son[0]!.dosya, son[1]!.dosya);
  });

  test('TOP-34: kapatılan toplantının kopyası kendiliğinden yazılır; özellikten önce kapanmışta yalnız istenince', async () => {
    const h = await hazirla(yazar, GECMIS);
    const oku = async () => (await tamam<ToplantiCizimleriCevabi>(yazar.cerez, 'GET', h.yol));
    assert.equal((await oku()).kopyaKendiliginden, false);
    await kapat(yazar, h.t.id);
    assert.equal((await oku()).kopyaKendiliginden, true);
    // Önceden kapanmış toplantı: göç sütunu varsayılanıyla ekler.
    await ortam.vt.sorgu('UPDATE toplantilar_toplanti SET kopya_kendiliginden = DEFAULT WHERE id = $1', [h.t.id]);
    const eski = await oku();
    assert.deepEqual([eski.kopyaKendiliginden, eski.izinler.kopyaYaz], [false, true]);
    assert.equal((await istek(yazar.cerez, 'POST', `${h.yol}/${String(h.pdfId)}/kopya`, { ozet: await kendiYukle(yazar, pdf()) })).durum, 200);
  });

  test('TOP-34: kopya ana kaydın klasörü altında "Toplantılar" > "<gün> <başlık>"; ana kaydı olmayan toplantıda kök > yıl', async () => {
    const kaynak = (id: number) => ortam.vt.tek<{ ust_id: number | null; kaynak_tur: string | null; kaynak_id: number | null; ad: string }>(
      'SELECT ust_id, kaynak_tur, kaynak_id, ad FROM ortak_dosyalar_klasor WHERE id = $1', [id]);
    const yaz = async (h: { yol: string; pdfId: number }, t: number) => {
      await kapat(yonetici, t);
      return tamam<{ klasorId: number }>(yonetici.cerez, 'POST', `${h.yol}/${String(h.pdfId)}/kopya`, { ozet: await kendiYukle(yonetici, pdf()) });
    };
    // Kök klasörü açan uç ayar cevabında dört göz ayarını okur; uygulamada kablolama bağlar, burada kapalı verilir.
    silmeDortGozOkuyucuKaydet(() => Promise.resolve(false));
    const kk = await istek(yonetici.cerez, 'POST', '/ortak-dosyalar/ayarlar/kok-ac', {});
    silmeDortGozOkuyucuKaydet(null);
    assert.equal(kk.durum, 200, JSON.stringify(kk.govde));
    const firma = (await ortam.vt.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Müşteri 4129', 'musteri', $1) RETURNING id", [yonetici.id]))!.id;
    const ac = await ortam.vt.tx((db) => kayitKlasoruAc(db, yonetici.id, { tur: 'firma', firma: { id: firma, kod: null, ad: 'ORN Müşteri 4129' } }));
    assert.ok(ac.tamam);
    const kayitli = await hazirla(yonetici, { ...GECMIS, konu: { tur: 'firma', id: firma } });
    const k1 = await kaynak((await yaz(kayitli, kayitli.t.id)).klasorId);
    assert.deepEqual([k1?.kaynak_tur, k1?.kaynak_id, k1?.ad], ['toplanti', kayitli.t.id, `${gun(-1)} ORN-Teknik gözden geçirme`]);
    const ara = await kaynak(k1!.ust_id!);
    assert.deepEqual([ara?.kaynak_tur, ara?.ad, ara?.ust_id], ['toplantilar', 'Toplantılar', ac.klasorId]);
    // Ana kaydı olmayan toplantı kök "Toplantılar" > yıl altına düşer.
    const serbest = await hazirla(yonetici, GECMIS);
    const k2 = await kaynak((await yaz(serbest, serbest.t.id)).klasorId);
    const yil = await kaynak(k2!.ust_id!);
    assert.deepEqual([yil?.kaynak_tur, yil?.ad], ['toplanti-yili', gun(-1).slice(0, 4)]);
    const kok = await kaynak(yil!.ust_id!);
    assert.deepEqual([kok?.kaynak_tur, kok?.ust_id], ['toplantilar', null]);
  });

  test('TOP-34: kopyayı yalnız toplantıyı gören, toplantilar.yaz ve çizim okuma işlemi olan yazar; iptalde 409; toplantıda olmayan çizim 404; özet biçimi 400', async () => {
    const h = await hazirla(yazar, { ...GECMIS, katilimcilar: [okuyanKatilimci, cizimsizKatilimci, cizimsizYazar].map((k) => ({ kisiId: k.id, zorunlu: true })) });
    await kapat(yazar, h.t.id);
    const kopya = `${h.yol}/${String(h.pdfId)}/kopya`;
    assert.equal((await istek(cizimsizYazar.cerez, 'POST', kopya, { ozet: await kendiYukle(cizimsizYazar, pdf()) })).durum, 403);
    assert.equal((await istek(okuyanKatilimci.cerez, 'POST', kopya, { ozet: await kendiYukle(okuyanKatilimci, pdf()) })).durum, 403);
    assert.equal((await istek(yabanciYazar.cerez, 'POST', kopya, { ozet: await kendiYukle(yabanciYazar, pdf()) })).durum, 403);
    const ozet = await kendiYukle(yazar, pdf());
    assert.equal((await istek(yazar.cerez, 'POST', `${h.yol}/999999/kopya`, { ozet })).durum, 404);
    assert.equal((await istek(yazar.cerez, 'POST', kopya, { ozet: 'ABC' })).durum, 400);
    assert.equal((await istek(yazar.cerez, 'POST', kopya, { ozet, fazla: 1 })).durum, 400);
    assert.equal((await ortam.vt.sorgu('SELECT 1 FROM toplantilar_cizim_kopya WHERE toplanti_id = $1', [h.t.id])).length, 0);
    const iptal = await hazirla(yazar);
    const g = await tamam<Toplanti>(yazar.cerez, 'GET', `/toplantilar/${String(iptal.t.id)}`);
    await tamam(yazar.cerez, 'POST', `/toplantilar/${String(iptal.t.id)}/iptal`, { neden: 'ORN-erteleme', surum: g.surum });
    assert.equal((await istek(yazar.cerez, 'POST', `${iptal.yol}/${String(iptal.pdfId)}/kopya`, { ozet })).durum, 409);
  });
});
