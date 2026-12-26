import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';

const PAROLA = 'dogru-parola-1';

// 298: operatörün açtığı ekip çağrısı TMI bildirim merkezine düşer; alıcıyı bildirim modülünün ekip eşlemesi seçer (varsayılan: ayarcı ve
// bakım müdüre de gider). Çağıran almaz; kabul, yükseltme ve kapatma yeni bildirim açmaz; aynı kayıt ikinci kez gelirse bildirim yinelenmez.
describe('arkon ekip çağrısı bildirimi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }

  // Geçici rol işlemleriyle ya da var olan rol koduyla kişi.
  async function kisiKur(kullaniciAdi: string, rol: string[] | string): Promise<{ cerez: string; id: number }> {
    const yoneticiRolu = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const hedef = typeof rol === 'string'
      ? await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol])
      : await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [`gecici_${kullaniciAdi}`, kullaniciAdi]);
    if (!yoneticiRolu || !hedef) throw new Error('rol kurulamadı');
    if (typeof rol !== 'string') for (const islem of rol) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [hedef.id, islem]);
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, hedef.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return yeni;
    });
    return { cerez: await girisCerezi(kullaniciAdi), id };
  }

  const cagriYaz = async (cerez: string, satir: Record<string, unknown>): Promise<void> => {
    const c = await app.inject({ method: 'POST', url: '/api/arkon/kayitlar/calls/ekle', headers: { cookie: cerez }, payload: { satirlar: [satir], kaynak: 'cb1' } });
    assert.equal(c.statusCode, 200, c.body);
  };
  const alanlar = async (kimlik: string): Promise<{ kisiId: number; baslik: string; metin: string | null; tekrar: number }[]> => vt().sorgu(
    `SELECT kisi_id AS "kisiId", baslik, metin, tekrar_sayisi AS tekrar FROM bildirim_kaydi WHERE tur = 'arkon.ekip-cagrisi' AND tekil_anahtar LIKE '%' || $1 ORDER BY kisi_id`, [kimlik]);

  before(async () => {
    ortam = await testVeritabaniKur('arkoncagri');
    // 3478: olaylar varsayılan kapalıdır; bu dosya 3478'den önceki gibi açık olaylarla çalışır.
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
  });

  after(async () => {
    await ortam?.kaldir();
  });

  test('açılan ayarcı çağrısı müdüre bildirim olur; çağıran almaz; kabul, yükseltme, kapatma ve aynı kaydın yinelenmesi yeni bildirim açmaz', async () => {
    const operator = await kisiKur(`cbop${(sayac += 1)}`, ['arkon.operator', 'sayfa.uretim-terminali']);
    const mudur = await kisiKur(`cbmd${(sayac += 1)}`, 'mudur');
    const kalite = await kisiKur(`cbkl${(sayac += 1)}`, 'kalite');
    const ac = { cid: 'cb-1', callId: 'cb-call-1', team: 'ayarci', phase: 'open', machine: 'IST-9', mc: 'MK-9', note: 'Program değişti' };
    await cagriYaz(operator.cerez, ac);
    const ilk = await alanlar('cb-call-1');
    assert.deepEqual(ilk.map((x) => x.kisiId), [mudur.id], 'yalnız ayarcı ekibinin rolü (müdür) alır; kalite ve çağıran almaz');
    assert.match(ilk[0]!.baslik, /MK-9/);
    assert.equal(ilk[0]!.metin, 'Program değişti');
    assert.ok(!ilk.some((x) => x.kisiId === kalite.id || x.kisiId === operator.id));

    await cagriYaz(operator.cerez, ac);
    for (const phase of ['ack', 'esc', 'done']) await cagriYaz(phase === 'ack' ? mudur.cerez : operator.cerez, { ...ac, cid: `cb-1-${phase}`, phase });
    assert.deepEqual((await alanlar('cb-call-1')).map((x) => [x.kisiId, x.tekrar]), [[mudur.id, 1]], 'aynı çağrının sonraki aşamaları ve yinelenen kaydı yeni bildirim açmaz');
  });

  test('çağıran alıcı rolündeyse kendisi almaz; tanınmayan ekip bildirim açmaz', async () => {
    const mudurOperator = await kisiKur(`cbmo${(sayac += 1)}`, 'mudur');
    const baskaMudur = await kisiKur(`cbbm${(sayac += 1)}`, 'mudur');
    await cagriYaz(mudurOperator.cerez, { cid: 'cb-2', callId: 'cb-call-2', team: 'ayarci', phase: 'open', machine: 'IST-9' });
    const alicilar = (await alanlar('cb-call-2')).map((x) => x.kisiId);
    assert.ok(alicilar.includes(baskaMudur.id));
    assert.ok(!alicilar.includes(mudurOperator.id), 'çağıran kendi çağrısını almaz');
    await cagriYaz(mudurOperator.cerez, { cid: 'cb-3', callId: 'cb-call-3', team: 'forklift', phase: 'open', machine: 'IST-9' });
    assert.deepEqual(await alanlar('cb-call-3'), []);
  });

  // 4876: hazır mesaj. Metinler bildirimdeki metindir; kimlik çağrı no + kayıt no.
  const yaz = (cerez: string, satir: Record<string, unknown>) =>
    app.inject({ method: 'POST', url: '/api/arkon/kayitlar/calls/ekle', headers: { cookie: cerez }, payload: { satirlar: [satir], kaynak: 'cb1' } });
  const iletiler = async (cagri: string): Promise<[number, string | null][]> => (await vt().sorgu<{ k: number; m: string | null }>(
    `SELECT kisi_id AS k, metin AS m FROM bildirim_kaydi WHERE tur = 'arkon.ekip-cagrisi' AND tekil_anahtar LIKE '%' || $1 || ':%' ORDER BY id`, [cagri])).map((x) => [x.k, x.m]);
  const bant = (t0: number) => vt().sorgu<{ govde: Record<string, unknown> }>("SELECT govde FROM arkon_ileti WHERE govde->>'type' = 'call-msg' AND (govde->>'t0')::float8 = $1 ORDER BY id", [t0]);
  async function cagriKur(t0: number) {
    const operator = await kisiKur(`cmop${(sayac += 1)}`, ['arkon.operator', 'sayfa.uretim-terminali']);
    const alici = await kisiKur(`cmmd${(sayac += 1)}`, 'mudur');
    const diger = await kisiKur(`cmdg${(sayac += 1)}`, 'mudur');
    const temel = { callId: String(t0), team: 'ayarci', machine: 'IST-9', mc: 'MK-9' };
    await cagriYaz(operator.cerez, { ...temel, cid: `${t0}-ac`, phase: 'open', note: 'Program değişti' });
    return { operator, alici, diger, temel };
  }

  test('4876 üstlenilmemiş çağrıya mesaj ekibe gider, çağıran almaz; aynı kayıt yinelenirse bir kez, yeniden basılırsa ayrı bildirim; ilk çağrının satırı durur', async () => {
    const t0 = 1_800_000_000_001;
    const { operator, alici, diger, temel } = await cagriKur(t0);
    const mesaj = { ...temel, team: 'kalite', cid: `${t0}-m1`, phase: 'msg', note: ' Acil · makine durdu ' };
    for (let i = 0; i < 2; i += 1) assert.equal((await yaz(operator.cerez, mesaj)).statusCode, 200);
    let l = (await iletiler(String(t0))).filter(([k]) => [operator.id, alici.id, diger.id].includes(k));
    assert.deepEqual(l, [[alici.id, 'Acil · makine durdu'], [diger.id, 'Acil · makine durdu']], 'ekip açılış kaydından okunur, istemcinin yazdığından değil');
    assert.equal((await yaz(operator.cerez, { ...mesaj, cid: `${t0}-m2` })).statusCode, 200);
    l = (await iletiler(String(t0))).filter(([k]) => k === alici.id);
    assert.equal(l.length, 2);
    assert.deepEqual((await alanlar(String(t0))).filter((x) => x.kisiId === alici.id).map((x) => x.metin), ['Program değişti'], 'mesaj çağrının satırını ezmez');
    const b = await bant(t0);
    assert.equal(b.length, 2);
    assert.deepEqual([b[0]!.govde['k'], b[0]!.govde['machine'], b[0]!.govde['text'], b[0]!.govde['alici']], ['ayarci', 'IST-9', 'Acil · makine durdu', []]);
  });

  test('4876 kuyrukta bekleyip giden mesaj bantta yazıldığı saatle görünür; ileri saat şimdiye çekilir', async () => {
    const t0 = 1_800_000_000_011;
    const { operator, temel } = await cagriKur(t0);
    const once = Date.now();
    for (const [n, at] of [[1, once - 20 * 60_000], [2, once + 3_600_000]] as const) assert.equal((await yaz(operator.cerez, { ...temel, cid: `${t0}-m${n}`, phase: 'msg', note: 'ORN', at })).statusCode, 200);
    const [gec, ileri] = (await bant(t0)).map((x) => Number(x.govde['at']));
    assert.equal(gec, once - 20 * 60_000);
    assert.ok(ileri! >= once && ileri! <= Date.now());
  });

  test('4876 üstlenilmiş çağrıya mesaj yalnız üstlenene gider; bilgi mesajı üstlenen yokken bildirim açmaz, bantta görünür', async () => {
    const t0 = 1_800_000_000_002;
    const { operator, alici, temel } = await cagriKur(t0);
    const bekle = { ...temel, phase: 'msg', note: 'Tamam, bekliyorum', sessiz: true };
    assert.equal((await yaz(operator.cerez, { ...bekle, cid: `${t0}-m1` })).statusCode, 200);
    assert.deepEqual(await iletiler(String(t0)), []);
    assert.equal((await bant(t0)).length, 1);
    await cagriYaz(alici.cerez, { ...temel, cid: `${t0}-ack`, phase: 'ack' });
    assert.equal((await yaz(operator.cerez, { ...bekle, cid: `${t0}-m2` })).statusCode, 200);
    assert.deepEqual(await iletiler(String(t0)), [[alici.id, 'Tamam, bekliyorum']]);
    assert.deepEqual((await bant(t0)).at(-1)!.govde['alici'], [String(alici.id)]);
  });

  test('4876 üstlenen artık giriş yapamıyorsa mesaj ekibe düşer', async () => {
    const t0 = 1_800_000_000_003;
    const { operator, alici, diger, temel } = await cagriKur(t0);
    await cagriYaz(alici.cerez, { ...temel, cid: `${t0}-ack`, phase: 'ack' });
    await vt().sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [alici.id]);
    assert.equal((await yaz(operator.cerez, { ...temel, cid: `${t0}-m1`, phase: 'msg', note: 'Acil' })).statusCode, 200);
    const l = (await iletiler(String(t0))).map(([k]) => k);
    assert.ok(l.includes(diger.id) && !l.includes(alici.id));
    assert.deepEqual((await bant(t0))[0]!.govde['alici'], []);
  });

  test('4876 kapanış yazısı aynı kayıtla gider ve çağrıyı kapatır; kapalı, açılışsız, eski çağrıya ve boş ya da uzun metne mesaj yazılmaz', async () => {
    const t0 = 1_800_000_000_004;
    const { operator, alici, temel } = await cagriKur(t0);
    await cagriYaz(alici.cerez, { ...temel, cid: `${t0}-ack`, phase: 'ack' });
    const mesaj = { ...temel, phase: 'msg', note: 'Acil' };
    assert.equal((await yaz(operator.cerez, { ...mesaj, cid: `${t0}-b`, note: '  ' })).statusCode, 400);
    assert.equal((await yaz(operator.cerez, { ...mesaj, cid: `${t0}-u`, note: 'x'.repeat(201) })).statusCode, 400);
    assert.equal((await yaz(operator.cerez, { ...temel, cid: `${t0}-done`, phase: 'done', note: 'Gerek kalmadı, çözüldü' })).statusCode, 200);
    assert.deepEqual(await iletiler(String(t0)), [[alici.id, 'Gerek kalmadı, çözüldü']]);
    assert.equal((await bant(t0)).at(-1)!.govde['kapandi'], true);
    assert.equal((await yaz(operator.cerez, { ...mesaj, cid: `${t0}-m9` })).statusCode, 409);
    assert.equal((await yaz(operator.cerez, { ...temel, cid: `${t0}-done2`, phase: 'done', note: 'Yine' })).statusCode, 200, 'ikinci kapanış hata vermez, mesaj göndermez');
    assert.equal((await iletiler(String(t0))).length, 1);
    assert.equal((await yaz(operator.cerez, { ...mesaj, callId: 'yok', cid: `${t0}-y` })).statusCode, 409);
    assert.equal((await vt().sorgu("SELECT 1 FROM arkon_kayit WHERE tur = 'calls' AND govde->>'cid' = ANY($1)", [[`${t0}-b`, `${t0}-u`, `${t0}-m9`, `${t0}-y`]])).length, 0, 'reddedilen mesaj kayda da girmez');
  });

  test('4876 ekipte kimse yokken çağrı uyarıyla döner, mesaj reddedilir', async () => {
    const operator = await kisiKur(`cmop${(sayac += 1)}`, ['arkon.operator', 'sayfa.uretim-terminali']);
    await vt().sorgu("DELETE FROM bildirim_cagri_alicisi WHERE ekip = 'malzeme'");
    const temel = { callId: '1800000000005', team: 'malzeme', machine: 'IST-9' };
    const c = await yaz(operator.cerez, { ...temel, cid: 'k0-ac', phase: 'open' });
    assert.deepEqual((c.json() as { uyarilar: { cid: string }[] }).uyarilar.map((u) => u.cid), ['k0-ac'], c.body);
    const m = await yaz(operator.cerez, { ...temel, cid: 'k0-m', phase: 'msg', note: 'Acil' });
    assert.equal(m.statusCode, 409, m.body);
    assert.match(m.body, /bildirim alacak kişi yok/);
  });

  test('4876 istemci bant iletisini kendisi yayamaz', async () => {
    const operator = await kisiKur(`cmop${(sayac += 1)}`, ['arkon.operator', 'sayfa.uretim-terminali']);
    const c = await app.inject({ method: 'POST', url: '/api/arkon/iletiler', headers: { cookie: operator.cerez, 'istek-kimligi': randomUUID() }, payload: { ileti: { type: 'call-msg', t0: 1, text: 'sahte', alici: [] }, kaynak: 'cb1' } });
    assert.ok(c.statusCode === 400 || c.statusCode === 403, `${c.statusCode} ${c.body}`);
  });

  // 4911: üstlenen, çağrının gittiği ekip ya da amir ve yöneticidir; "çağrıyı aldı" iletisini yalnız kabul edilen kayıt yayar.
  const aldi = async (t0: number): Promise<Record<string, unknown>[]> =>
    (await vt().sorgu<{ govde: Record<string, unknown> }>("SELECT govde FROM arkon_ileti WHERE govde->>'type' = 'call-ack' AND (govde->>'t0')::float8 = $1 ORDER BY id", [t0])).map((x) => x.govde);
  const ustlenmeSayisi = async (t0: number): Promise<number> =>
    (await vt().sorgu("SELECT 1 FROM arkon_kayit WHERE tur = 'calls' AND govde->>'callId' = $1 AND govde->>'phase' = 'ack'", [String(t0)])).length;
  const ekibeRol = async (ekip: string, roller: string[]): Promise<void> => {
    await vt().sorgu('DELETE FROM bildirim_cagri_alicisi WHERE ekip = $1', [ekip]);
    await vt().sorgu('INSERT INTO bildirim_cagri_alicisi (ekip, rol_id) SELECT $1, id FROM rol WHERE kod = ANY($2)', [ekip, roller]);
  };
  async function cagriAc(t0: number, team: string) {
    const operator = await kisiKur(`cuop${(sayac += 1)}`, ['arkon.operator', 'sayfa.uretim-terminali']);
    const temel = { callId: String(t0), team, machine: 'IST-9', mc: 'MK-9' };
    await cagriYaz(operator.cerez, { ...temel, cid: `${t0}-ac`, phase: 'open' });
    const ustlen = async (cerez: string, ek: Record<string, unknown> = {}) => yaz(cerez, { ...temel, cid: `${t0}-k${(sayac += 1)}`, phase: 'ack', ...ek });
    return { operator, temel, ustlen };
  }

  test('4911 depo malzeme çağrısını üstlenir; terminale oturumdaki ad gider, sonraki mesaj ona gelir; yinelenen kayıt tektir', async () => {
    const t0 = 1_800_000_000_101;
    await ekibeRol('malzeme', ['depo']);
    const depo = await kisiKur(`cudp${(sayac += 1)}`, 'depo');
    const { operator, temel, ustlen } = await cagriAc(t0, 'malzeme');
    for (let i = 0; i < 2; i += 1) assert.equal((await ustlen(depo.cerez, { cid: `${t0}-ack`, who: 'Başkası' })).statusCode, 200);
    assert.deepEqual(await aldi(t0), [{ type: 'call-ack', machine: 'IST-9', t0, who: (await vt().tek<{ ad: string }>('SELECT ad FROM kisi WHERE id = $1', [depo.id]))!.ad }]);
    assert.equal(await ustlenmeSayisi(t0), 1);
    await cagriYaz(operator.cerez, { ...temel, cid: `${t0}-m`, phase: 'msg', note: 'Acil' });
    assert.deepEqual(await iletiler(String(t0)), [[depo.id, 'Acil']]);
  });

  test('4911 ekipte olmayan üstlenemez: kalite bakımı, bakım kaliteyi, operatör hiçbirini; başka ekip ya da makine yazmak açmaz; kayıt ve ileti yazılmaz', async () => {
    const t0 = 1_800_000_000_102;
    await ekibeRol('bakim', ['bakim']);
    await ekibeRol('kalite', ['kalite']);
    const kalite = await kisiKur(`cukl${(sayac += 1)}`, 'kalite');
    const bakim = await kisiKur(`cubk${(sayac += 1)}`, 'bakim');
    const b = await cagriAc(t0, 'bakim');
    const k = await cagriAc(t0 + 1000, 'kalite');
    for (const [kim, c] of [[kalite, b], [b.operator, b], [bakim, k], [k.operator, k]] as const) {
      const r = await c.ustlen(kim.cerez);
      assert.equal(r.statusCode, 403, r.body);
      assert.match(r.body, /başka ekibe gitti/);
    }
    assert.equal((await b.ustlen(kalite.cerez, { team: 'kalite' })).statusCode, 403);
    assert.equal((await b.ustlen(bakim.cerez, { machine: 'IST-8' })).statusCode, 409);
    assert.deepEqual([await aldi(t0), await aldi(t0 + 1000), await ustlenmeSayisi(t0), await ustlenmeSayisi(t0 + 1000)], [[], [], 0, 0]);
    assert.equal((await b.ustlen(bakim.cerez)).statusCode, 200);
    assert.equal((await k.ustlen(kalite.cerez)).statusCode, 200);
  });

  test('4911 amir ve yönetici ekipte olmadan, ekip listesi boşken ve tanınmayan ekipte üstlenir; ötekiler üstlenemez', async () => {
    await ekibeRol('kalite', []);
    const amir = await kisiKur(`cuvs${(sayac += 1)}`, 'vardiya_sorumlusu');
    const kalite = await kisiKur(`cukl${(sayac += 1)}`, 'kalite');
    const yonetici = await girisCerezi('yonetici');
    for (const [t0, ekip] of [[1_800_000_000_103, 'kalite'], [1_800_000_000_104, 'forklift']] as const) {
      const c = await cagriAc(t0, ekip);
      assert.equal((await c.ustlen(kalite.cerez)).statusCode, 403, ekip);
      assert.equal((await c.ustlen(amir.cerez)).statusCode, 200, ekip);
      assert.equal((await c.ustlen(yonetici)).statusCode, 200, `${ekip}: ikinci üstlenen de yazılır`);
      assert.equal((await aldi(t0)).length, 2);
    }
  });

  test('4911 ekibin rolü ve kişinin rolü üstlenme anında okunur; çok rollü kişi rollerinden biri ekipteyse üstlenir', async () => {
    await ekibeRol('kalite', ['bakim']);
    const kisi = await kisiKur(`cucr${(sayac += 1)}`, 'depo');
    const c = await cagriAc(1_800_000_000_105, 'kalite');
    assert.equal((await c.ustlen(kisi.cerez)).statusCode, 403);
    await ekibeRol('kalite', ['kalite']);
    const kaliteRolu = (await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'kalite'"))!.id;
    await vt().tx((db) => rolAta(db, yoneticiId, kisi.id, kaliteRolu));
    assert.equal((await c.ustlen(kisi.cerez)).statusCode, 200);
    await vt().tx((db) => rolAl(db, yoneticiId, kisi.id, kaliteRolu));
    assert.equal((await c.ustlen(kisi.cerez)).statusCode, 403);
  });

  test('4911 ekibe operatör rolü yazılırsa operatör de üstlenir; çağıran ekipteyse kendi çağrısını üstlenir, sonraki mesajı ekibe düşer', async () => {
    const t0 = 1_800_000_000_106;
    const { operator, temel, ustlen } = await cagriAc(t0, 'kalite');
    const rolKodu = (await vt().tek<{ kod: string }>('SELECT r.kod FROM kisi_rolu k JOIN rol r ON r.id = k.rol_id WHERE k.kisi_id = $1', [operator.id]))!.kod;
    const kalite = await kisiKur(`cukl${(sayac += 1)}`, 'kalite');
    await ekibeRol('kalite', ['kalite', rolKodu]);
    assert.equal((await ustlen(operator.cerez)).statusCode, 200);
    await cagriYaz(operator.cerez, { ...temel, cid: `${t0}-m`, phase: 'msg', note: 'Acil' });
    const l = (await iletiler(String(t0))).map(([k]) => k);
    assert.ok(l.includes(kalite.id) && !l.includes(operator.id));
  });

  test('4911 açılışı gelmemiş çağrı: ekip yeniden denenebilir cevap alır, amirin üstlenmesi kalır; kapanan çağrı üstlenilmez; istemci "aldı" iletisini yayamaz', async () => {
    const t0 = 1_800_000_000_107;
    await ekibeRol('kalite', ['kalite']);
    const kalite = await kisiKur(`cukl${(sayac += 1)}`, 'kalite');
    const amir = await kisiKur(`cuvs${(sayac += 1)}`, 'vardiya_sorumlusu');
    const ack = { callId: String(t0), team: 'kalite', machine: 'IST-9', phase: 'ack' };
    const erken = await yaz(kalite.cerez, { ...ack, cid: `${t0}-e` });
    assert.equal(erken.statusCode, 409);
    assert.match(erken.body, /henüz gelmedi/);
    assert.equal((await yaz(amir.cerez, { ...ack, cid: `${t0}-a` })).statusCode, 200);
    const c = await cagriAc(t0, 'kalite');
    assert.equal((await c.ustlen(kalite.cerez, { cid: `${t0}-e` })).statusCode, 200, 'aynı kayıt açılış gelince geçer');
    await cagriYaz(c.operator.cerez, { ...c.temel, cid: `${t0}-m`, phase: 'msg', note: 'Acil' });
    assert.deepEqual((await iletiler(String(t0))).map(([k]) => k).sort((x, y) => x - y), [kalite.id, amir.id].sort((x, y) => x - y));
    await cagriYaz(c.operator.cerez, { ...c.temel, cid: `${t0}-d`, phase: 'done' });
    for (const kim of [kalite, amir]) assert.match((await c.ustlen(kim.cerez)).body, /Çağrı kapanmış/);
    assert.equal((await aldi(t0)).length, 2);
    const sahte = await app.inject({ method: 'POST', url: '/api/arkon/iletiler', headers: { cookie: amir.cerez, 'istek-kimligi': randomUUID() }, payload: { ileti: { type: 'call-ack', machine: 'IST-9', t0, who: 'Başkası' }, kaynak: 'cb1' } });
    assert.equal(sahte.statusCode, 200, sahte.body);
    assert.equal((await aldi(t0)).length, 2, 'eski sekmenin iletisi kabul edilir, yayılmaz');
  });

  test('4911 kabul edilen üstlenme çağrı kapandıktan sonra aynı kimlikle yeniden gelince ret almaz, ikinci ileti çıkmaz', async () => {
    const t0 = 1_800_000_000_108;
    await ekibeRol('kalite', ['kalite']);
    const kalite = await kisiKur(`cukl${(sayac += 1)}`, 'kalite');
    const c = await cagriAc(t0, 'kalite');
    assert.equal((await c.ustlen(kalite.cerez, { cid: `${t0}-k` })).statusCode, 200);
    await cagriYaz(c.operator.cerez, { ...c.temel, cid: `${t0}-d`, phase: 'done' });
    await ekibeRol('kalite', []);
    assert.equal((await c.ustlen(kalite.cerez, { cid: `${t0}-k` })).statusCode, 200);
    assert.equal((await aldi(t0)).length, 1);
  });

  test('4911 rollerinden biri amir olan kişi her çağrıyı üstlenir; Arkon rolü kalite kalır', async () => {
    await ekibeRol('bakim', ['bakim']);
    const kisi = await kisiKur(`cukv${(sayac += 1)}`, 'kalite');
    const c = await cagriAc(1_800_000_000_109, 'bakim');
    const ben = async () => ((await app.inject({ method: 'GET', url: '/api/arkon/ben', headers: { cookie: kisi.cerez } })).json() as { kisi: { rol: string; cagriAmiri?: boolean } }).kisi;
    assert.equal((await c.ustlen(kisi.cerez)).statusCode, 403);
    assert.equal((await ben()).cagriAmiri, undefined);
    const vardiya = (await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'vardiya_sorumlusu'"))!.id;
    await vt().tx((db) => rolAta(db, yoneticiId, kisi.id, vardiya));
    assert.deepEqual([(await ben()).rol, (await ben()).cagriAmiri], ['quality', true]);
    assert.equal((await c.ustlen(kisi.cerez)).statusCode, 200);
  });

  test('4911 ikinci açılış başka ekip yazsa da ilk açılışın ekibi geçerlidir; ekibe planlama yazılırsa planlamacı üstlenir, çıkarılınca üstlenemez', async () => {
    await ekibeRol('kalite', ['kalite']);
    await ekibeRol('bakim', ['planlama_proje']);
    const kalite = await kisiKur(`cukl${(sayac += 1)}`, 'kalite');
    const planlama = await kisiKur(`cupl${(sayac += 1)}`, 'planlama_proje');
    const t0 = 1_800_000_000_110;
    const c = await cagriAc(t0, 'bakim');
    await cagriYaz(c.operator.cerez, { ...c.temel, team: 'kalite', cid: `${t0}-ac2`, phase: 'open' });
    assert.equal((await c.ustlen(kalite.cerez, { team: 'kalite' })).statusCode, 403);
    assert.equal((await c.ustlen(planlama.cerez)).statusCode, 200);
    await ekibeRol('bakim', []);
    assert.equal((await c.ustlen(planlama.cerez)).statusCode, 403);
  });
});
