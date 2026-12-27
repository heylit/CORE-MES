import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KatalogKartiKaydetCevabi, KatalogOnayaGonderCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { tamGovde } from './test-kart.ts';
import { surumlu } from './test-surum.ts';

// Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const TUR = 'malzemeler.kart-onay-bekliyor';
const YOL = '/malzeme-katalogu-kartlari/onaya-gonder';
const POSTA = { TMIV2_POSTA_SUNUCUSU: '127.0.0.1:1', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok' };

type Kisi = 'yonetici' | 'depo' | 'depo2' | 'kalite' | 'mudur';
interface Kart { kimlik: string; surum: number; kod: string }
interface Satir { onay_durumu: string; gonderen: number | null; surum: number; kayit: Record<string, unknown> }

describe('5370: taslakları topluca onaya gönderme (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const kisiler = new Map<Kisi, { id: number; cerez: string }>();
  const onceki = { ...process.env };
  let sayac = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const kim = (k: Kisi) => { const x = kisiler.get(k); if (!x) throw new Error(`kişi yok: ${k}`); return x; };

  const istek = async (k: Kisi | null, url: string, govde: unknown, kimlik: string = randomUUID()) => app.inject({
    method: 'POST', url: `/api${url}`, headers: { [ISTEK_KIMLIGI_BASLIGI]: kimlik, ...(k === null ? {} : { cookie: kim(k).cerez }) }, payload: (await surumlu(o().vt, url, tamGovde(url, govde))) as object,
  });
  async function yaz(k: Kisi, c: Pick<Kart, 'kimlik'> & Partial<Kart>, durum: string, ek: Record<string, unknown> = {}): Promise<Kart> {
    const kayit = { id: c.kimlik, tur: 'hammadde', fam: 'metal', com: { kod: c.kod ?? 'HM-ORN-00001', ad: `ORN ${c.kimlik}`, birim: 'adet' }, onay: { durum }, ...ek };
    const r = await istek(k, `/malzeme-katalogu-kartlari/${c.kimlik}/kaydet`, { kayit, ozet: { benzersiz_anahtar: `HM|metal|${c.kimlik}`, mukerrer_gerekcesi: null }, surum: c.surum ?? null });
    assert.equal(r.statusCode, 200, r.body);
    const x = r.json() as KatalogKartiKaydetCevabi;
    return { kimlik: c.kimlik, surum: x.surum, kod: x.stok_kodu };
  }
  const taslak = (k: Kisi = 'depo', ek: Record<string, unknown> = {}) => yaz(k, { kimlik: `tpl${String(++sayac).padStart(3, '0')}` }, 'taslak', ek);
  const taslaklar = async (n: number) => { const l: Kart[] = []; for (let i = 0; i < n; i += 1) l.push(await taslak()); return l; };
  const sec = (l: readonly Kart[]) => ({ kartlar: l.map((k) => ({ kimlik: k.kimlik, surum: k.surum })) });
  async function gonder(k: Kisi, l: readonly Kart[]) {
    const r = await istek(k, YOL, sec(l));
    assert.equal(r.statusCode, 200, r.body);
    return (r.json() as KatalogOnayaGonderCevabi).kartlar;
  }
  const satir = async (kimlik: string): Promise<Satir> => (await o().vt.tek<Satir>('SELECT onay_durumu, gonderen_kisi_id AS gonderen, surum, kayit FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))!;
  const gorevler = (kisi: Kisi, l: readonly { kimlik: string }[]) => o().sahip.sorgu<{ id: number }>(
    `SELECT id FROM bildirim_kaydi WHERE kisi_id = $1 AND tur = '${TUR}' AND okundu IS NULL AND split_part(tekil_anahtar, ':', 2) = ANY($2::text[])`, [kim(kisi).id, l.map((k) => k.kimlik)]);
  // Kuyruktaki e-posta: kartı, yolu ve yazdığı kalemler; kaynağı kapanmış satır gönderim turunda düşer.
  const mailler = async (kisi: Kisi) => (await o().sahip.sorgu<{ kart: string; acik: boolean; yol: string | null; kayitNo: string | null; ayrinti: { varyant?: string; islemYapan?: string; kalemler: { satirlar: { kod: string }[]; toplam: number } } }>(
    `SELECT split_part(b.tekil_anahtar, ':', 2) AS kart, b.okundu IS NULL AS acik, q.yol, q.kayit_no AS "kayitNo", q.ayrinti
       FROM bildirim_eposta_kuyrugu q JOIN bildirim_kaydi b ON b.id = q.bildirim_id WHERE q.kisi_id = $1 AND b.tur = '${TUR}' ORDER BY q.id`, [kim(kisi).id])).map((x) => ({ ...x, kodlar: x.ayrinti.kalemler.satirlar.map((y) => y.kod) }));
  const kuyruguBosalt = () => o().sahip.sorgu('DELETE FROM bildirim_eposta_kuyrugu');
  const ayarYaz = (anahtar: string, deger: unknown) => o().sahip.sorgu(
    'INSERT INTO malzeme_katalog_ayari (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2, $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger', [anahtar, JSON.stringify(deger), kim('yonetici').id]);

  before(async () => {
    ortam = await testVeritabaniKur('malzemetoplu');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const rol = async (kod: string) => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    const yoneticiRolu = await rol('yonetici');
    for (const [k, rolKodu] of [['yonetici', 'yonetici'], ['depo', 'depo'], ['depo2', 'depo'], ['kalite', 'kalite'], ['mudur', 'mudur']] as const) {
      const hedef = await rol(rolKodu);
      const id = await o().vt.tx(async (db) => {
        const yeni = await yoneticiOlustur(db, { ad: `Deneme ${k}`, kullaniciAdi: `t-${k}`, parola: PAROLA });
        if (hedef !== yoneticiRolu) { await rolAta(db, kisiler.get('yonetici')!.id, yeni, hedef); await rolAl(db, kisiler.get('yonetici')!.id, yeni, yoneticiRolu); }
        return yeni;
      });
      const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: `t-${k}`, parola: PAROLA } });
      kisiler.set(k, { id, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' });
    }
    Object.assign(process.env, POSTA);
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('bildirim.eposta-kipi', '\"kurum-ici\"', $1), ('malzemeler.dort-goz', 'true', $1)", [kim('yonetici').id]);
    await o().sahip.sorgu(`INSERT INTO bildirim_eposta_tetikleyici (tur, eposta, zaman, degistiren_kisi_id) VALUES ('${TUR}', true, 'hemen', $1)`, [kim('yonetici').id]);
  });
  after(async () => {
    for (const d of Object.keys(POSTA)) { if (onceki[d] === undefined) delete process.env[d]; else process.env[d] = onceki[d]; }
    await app?.close(); await ortam?.kaldir();
  });

  test('K15: karışık listede yalnız sağlam kart gider, ötekiler kendi nedeniyle kalır; bir görev, bir olağan e-posta', async () => {
    await kuyruguBosalt();
    const eski = await taslak();
    await yaz('depo', eski, 'taslak', { not: 'ikinci yazım' });
    const silinen = await taslak();
    assert.equal((await istek('depo', `/malzeme-katalogu-kartlari/${silinen.kimlik}/iptal`, {})).statusCode, 200);
    const birimsiz = await taslak();
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET kayit = kayit #- '{com,birim}' WHERE kimlik = $1", [birimsiz.kimlik]);
    const bekleyen = await yaz('depo', await taslak(), 'onayda');
    await kuyruguBosalt();
    const saglam = await taslak();
    const olmayan: Kart = { kimlik: 'tpl-yok', surum: 1, kod: '' };
    const l = [eski, silinen, birimsiz, bekleyen, saglam, olmayan];
    const r = await gonder('depo', l);
    assert.deepEqual(r.map((x) => [x.kimlik, x.gonderildi]), l.map((k) => [k.kimlik, k === saglam]));
    const beklenen = [/başka biri değiştirdi/, /silinmiş/i, /Birimi boş/, /zaten onay bekliyor/, null, /bulunamadı/];
    for (const [i, b] of beklenen.entries()) { if (b === null) assert.equal(r[i]!.neden, null); else assert.match(r[i]!.neden ?? '', b); }
    assert.deepEqual([r[0]!.stok_kodu, r[5]!.stok_kodu], [eski.kod, null]);
    assert.deepEqual([(await satir(eski.kimlik)).onay_durumu, (await satir(birimsiz.kimlik)).onay_durumu, (await satir(saglam.kimlik)).onay_durumu], ['taslak', 'taslak', 'onayda']);
    assert.equal((await gorevler('kalite', [eski, birimsiz, saglam])).length, 1);
    const m = await mailler('kalite');
    assert.deepEqual(m.map((x) => [x.kart, x.yol, x.kayitNo, x.ayrinti.varyant]), [[saglam.kimlik, `/malzemeler?kart=${saglam.kimlik}`, saglam.kod, undefined]]);
  });

  test('onaylı ve pasif kart topluca onaya dönmez, kendi hâlinde kalır', async () => {
    const [k] = await taslaklar(1) as [Kart];
    const yazili = async (durum: string) => { const s = await satir(k.kimlik); const c = await istek('kalite', `/malzeme-katalogu-kartlari/${k.kimlik}/kaydet`, {
      kayit: { ...s.kayit, onay: { ...(s.kayit['onay'] as object), durum } }, ozet: { benzersiz_anahtar: null, mukerrer_gerekcesi: null }, surum: s.surum }); assert.equal(c.statusCode, 200, c.body); };
    await gonder('depo', [k]);
    for (const [durum, neden] of [['aktif', /zaten onaylı/], ['pasif', /Pasif kart/]] as const) {
      await yazili(durum);
      const [c] = await gonder('depo', [{ ...k, surum: (await satir(k.kimlik)).surum }]);
      assert.equal(c!.gonderildi, false);
      assert.match(c!.neden ?? '', neden);
      assert.equal((await satir(k.kimlik)).onay_durumu, durum);
    }
  });

  test('K16: hepsi kalırsa e-posta yoktur; aynı istek ikinci kez göndermez; 0 ve 201 kart reddedilir, yinelenen kart bir kez işlenir; yetki', async () => {
    const [a, b] = await taslaklar(2) as [Kart, Kart];
    await kuyruguBosalt();
    assert.deepEqual((await gonder('depo', [{ ...a, surum: 99 }, { ...b, surum: 99 }])).map((x) => x.gonderildi), [false, false]);
    assert.deepEqual(await mailler('kalite'), []);
    const kimlik = randomUUID();
    const govde = { kartlar: [...sec([a, b]).kartlar, ...sec([a]).kartlar] };
    const [ilk, ikinci] = [await istek('depo', YOL, govde, kimlik), await istek('depo', YOL, govde, kimlik)];
    assert.deepEqual([ilk.statusCode, ikinci.statusCode, ikinci.json()], [200, 200, ilk.json()]);
    assert.deepEqual((ilk.json() as KatalogOnayaGonderCevabi).kartlar.map((x) => [x.kimlik, x.gonderildi]), [[a.kimlik, true], [b.kimlik, true]]);
    assert.equal((await mailler('kalite')).length, 1);
    assert.equal((await istek('depo', YOL, { kartlar: [] })).statusCode, 400);
    const coklu = (n: number) => ({ kartlar: Array.from({ length: n }, (_, i) => ({ kimlik: `yok-${String(i)}`, surum: 1 })) });
    assert.deepEqual([(await istek('depo', YOL, coklu(201))).statusCode, (await istek('depo', YOL, coklu(200))).statusCode], [400, 200]);
    assert.deepEqual([(await istek(null, YOL, sec([a]))).statusCode], [401]);
  });

  test('S4: toplu yol ile tek kartın düğmesi aynı kaydı bırakır; formda görünmeyen zorunlu alan engellemez, görünen engeller', async () => {
    await ayarYaz('malzeme', { kurallar: { hammadde: { zorunlu: { ornAlan: true } } } });
    try {
      const [toplu, tek, eksik] = await taslaklar(3) as [Kart, Kart, Kart];
      const ozet = { benzersiz_anahtar: null, mukerrer_gerekcesi: null, uygulanmayan_zorunlu: ['ornAlan'] };
      const r = await istek('depo', YOL, { kartlar: [{ kimlik: toplu.kimlik, surum: toplu.surum, uygulanmayan_zorunlu: ['ornAlan'] }, { kimlik: eksik.kimlik, surum: eksik.surum }] });
      assert.deepEqual((r.json() as KatalogOnayaGonderCevabi).kartlar.map((x) => [x.gonderildi, x.neden]), [[true, null], [false, 'Zorunlu alan boş: ornAlan. Doldurup yeniden gönderin.']]);
      const kayitli = (await satir(tek.kimlik)).kayit as { onay: object; rev?: object[] };
      const kisi = { by: kim('depo').id, byAd: 'ekran', t: 1 };
      const c = await istek('depo', `/malzeme-katalogu-kartlari/${tek.kimlik}/kaydet`, { ozet, surum: tek.surum, kayit: {
        ...kayitli, onay: { ...kayitli.onay, durum: 'onayda', talep: kisi, red: null }, updatedAt: 1, rev: [...(kayitli.rev ?? []), { ...kisi, ch: [{ f: 'Onay durumu', a: 'Taslak', b: 'Onay bekliyor' }], not: '' }],
      } });
      assert.equal(c.statusCode, 200, c.body);
      const [x, y] = [await satir(toplu.kimlik), await satir(tek.kimlik)];
      // Zaman damgası, kimlik, kod ve ölçü karttan karta değişir.
      const ortak = (s: Satir, k: Kart) => JSON.parse(JSON.stringify({ ...s, kayit: { ...s.kayit, dims: null } }).replaceAll(k.kimlik, 'K').replaceAll(k.kod, 'KOD').replace(/"(t|updatedAt)":\d+/g, '"$1":0')) as unknown;
      assert.deepEqual(ortak(x, toplu), ortak(y, tek));
    } finally { await ayarYaz('malzeme', {}); }
  });

  test('K17: başkasının taslağında gönderen, isteği atandır ve dört göz ona bakar; onay akışı kapalıyken kart aktif olmaz, istek reddedilir', async () => {
    const k = await taslak('depo');
    assert.equal((await gonder('kalite', [k]))[0]!.gonderildi, true);
    const s = await satir(k.kimlik);
    assert.deepEqual([s.onay_durumu, s.gonderen], ['onayda', kim('kalite').id]);
    const onayla = (kisi: Kisi) => istek(kisi, `/malzeme-katalogu-kartlari/${k.kimlik}/kaydet`, {
      kayit: { ...s.kayit, onay: { ...(s.kayit['onay'] as object), durum: 'aktif' } }, ozet: { benzersiz_anahtar: null, mukerrer_gerekcesi: null }, surum: s.surum });
    assert.equal((await onayla('kalite')).statusCode, 403);
    assert.equal((await onayla('mudur')).statusCode, 200);
    const t = await taslak('depo');
    await ayarYaz('genel', { onayAkisi: false });
    try {
      const r = await istek('mudur', YOL, sec([t]));
      assert.equal(r.statusCode, 422, r.body);
      assert.match((r.json() as { mesaj: string }).mesaj, /Onay akışı kapalı/);
      assert.equal((await satir(t.kimlik)).onay_durumu, 'taslak');
    } finally { await ayarYaz('genel', {}); }
  });

  test('K18: iki kişi örtüşen listeyi ters sırayla aynı anda gönderir: kilitlenme yok, her kart bir kez gider', async () => {
    const l = await taslaklar(6);
    const cevaplar = await Promise.all([gonder('depo', l), gonder('depo2', l.toReversed())]);
    for (const k of l) {
      assert.equal(cevaplar.flat().filter((x) => x.kimlik === k.kimlik && x.gonderildi).length, 1, k.kimlik);
      assert.equal(((await satir(k.kimlik)).kayit['rev'] as unknown[]).length, 1);
    }
    assert.equal((await gorevler('kalite', l)).length, 6);
  });

  test('E9, S6: üç kart üç görev ve tek e-postadır; ilki önce onaylanırsa e-posta kalanlarla gider, silinen ve son kartla biter', async () => {
    await kuyruguBosalt();
    const l = await taslaklar(3) as [Kart, Kart, Kart];
    await gonder('depo', l);
    assert.equal((await gorevler('kalite', l)).length, 3);
    const oku = async () => (await mailler('kalite')).filter((x) => x.acik).map((x) => [x.kart, x.kodlar, x.ayrinti.varyant, x.yol, x.kayitNo]);
    const beklenen = (k: Kart, kalan: Kart[]) => [[k.kimlik, kalan.map((x) => x.kod), 'toplu', '/malzemeler?onay=bekleyen', null]];
    assert.deepEqual(await oku(), beklenen(l[0], l));
    assert.equal((await mailler('kalite'))[0]!.ayrinti.islemYapan, 'Deneme depo');
    const karar = async (k: Kart, durum: string) => { const s = await satir(k.kimlik); return istek('kalite', `/malzeme-katalogu-kartlari/${k.kimlik}/kaydet`, {
      kayit: { ...s.kayit, onay: { ...(s.kayit['onay'] as object), durum } }, ozet: { benzersiz_anahtar: null, mukerrer_gerekcesi: null }, surum: s.surum }); };
    assert.equal((await karar(l[0], 'aktif')).statusCode, 200);
    assert.deepEqual(await oku(), beklenen(l[1], [l[1], l[2]]));
    assert.equal((await istek('mudur', `/malzeme-katalogu-kartlari/${l[1].kimlik}/iptal`, {})).statusCode, 200);
    assert.deepEqual(await oku(), beklenen(l[2], [l[2]]));
    assert.equal((await karar(l[2], 'taslak')).statusCode, 200);
    assert.deepEqual(await oku(), []);
  });

  test('S6: grubun iki kartı aynı anda onaylanırsa e-posta kalan kartta durur; beklerken düzenlenen kart ne ötekilerin ne kendi e-postasını düşürür', async () => {
    await kuyruguBosalt();
    const l = await taslaklar(4) as [Kart, Kart, Kart, Kart];
    await gonder('depo', l);
    const onayla = async (kisi: Kisi, k: Kart) => { const s = await satir(k.kimlik); return istek(kisi, `/malzeme-katalogu-kartlari/${k.kimlik}/kaydet`, {
      kayit: { ...s.kayit, onay: { ...(s.kayit['onay'] as object), durum: 'aktif' } }, ozet: { benzersiz_anahtar: null, mukerrer_gerekcesi: null }, surum: s.surum }); };
    const r = await Promise.all([onayla('kalite', l[0]), onayla('mudur', l[1])]);
    assert.deepEqual(r.map((x) => x.statusCode), [200, 200]);
    const acik = async () => (await mailler('kalite')).filter((x) => x.acik).map((x) => [x.kart, x.kodlar]);
    assert.deepEqual(await acik(), [[l[2].kimlik, [l[2].kod, l[3].kod]]]);
    const s = await satir(l[2].kimlik);
    await yaz('depo', { ...l[2], surum: s.surum }, 'onayda', { not: 'ORN düzeltme', rev: s.kayit['rev'] });
    // Düzenlenen kart kendi e-postasını alır; kalan karara bağlanınca onunki düşmez.
    assert.deepEqual(await acik(), [[l[3].kimlik, [l[3].kod]], [l[2].kimlik, [l[2].kod]]]);
    assert.equal((await onayla('kalite', l[3])).statusCode, 200);
    assert.deepEqual(await acik(), [[l[2].kimlik, [l[2].kod]]]);
    assert.equal((await gorevler('kalite', l)).length, 1);
  });

  test('S6: geri çekilen kartın kuyrukta kalmış eski e-postası, kart topluca yeniden gönderilip onaylanınca ikinci kopya olarak canlanmaz', async () => {
    await kuyruguBosalt();
    const [a, b] = await taslaklar(2) as [Kart, Kart];
    const durumYaz = async (kisi: Kisi, durum: string) => { const s = await satir(a.kimlik); const r = await istek(kisi, `/malzeme-katalogu-kartlari/${a.kimlik}/kaydet`, {
      kayit: { ...s.kayit, onay: { ...(s.kayit['onay'] as object), durum } }, ozet: { benzersiz_anahtar: null, mukerrer_gerekcesi: null }, surum: s.surum }); assert.equal(r.statusCode, 200, r.body); };
    await gonder('depo', [a]);
    await durumYaz('depo', 'taslak');
    await gonder('depo', [{ ...a, surum: (await satir(a.kimlik)).surum }, b]);
    await durumYaz('kalite', 'aktif');
    assert.deepEqual((await mailler('kalite')).filter((x) => x.acik).map((x) => [x.kart, x.kodlar]), [[b.kimlik, [b.kod]]]);
  });
});
