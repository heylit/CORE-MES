import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { planlamaKaynagi } from './planlama-servis.ts';
import { motorYukle } from './plan-motoru.ts';

// 5006: bölünen partinin adım durumu rotadaki yeriyle yazılır; plan partiyi bitirdiği adımdan sonra başlatır. Emirler gerçek bölmeyle açılır,
// kaynak ve motor canlıdakiyle aynıdır. Rota dört adımdır (OP10-OP40). Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

describe('bölünen partinin adımları rotadaki yerindedir (gerçek PostgreSQL ve plan motoru)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let sayac = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): Kullanici => {
    const k = kullanicilar.get(ad);
    if (k === undefined) throw new Error(`kişi yok: ${ad}`);
    return k;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }

  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    kullanicilar.set(kullaniciAdi, k);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function makine(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`PYM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, 'talasli') RETURNING id", [`PYI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [ist]);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`PYMK${sayac}`, 'Tezgah', ist]))!.id;
  }

  const adim = (sira: number, m: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: m },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const ac = async (adet: number, adimSayisi = 1): Promise<number> => {
    const makineler: number[] = [];
    for (let i = 0; i < adimSayisi; i += 1) makineler.push(await makine());
    const r = await tx((db) => uretimEmriAc(db, kim('planlama'), {
      malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: makineler.map((m, i) => adim(i + 1, m)), projeId,
    }));
    return r.uretimEmriId;
  };
  const op = (): Kullanici => kim('operator');
  const satir = async (id: number): Promise<{ adet: number; surum: number }> =>
    (await o().sahip.tek<{ adet: number; surum: number }>('SELECT adet, surum FROM uretim_emri WHERE id = $1', [id]))!;
  const altlar = async (id: number): Promise<number[]> => (await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [id])).map((x) => x.id);
  const siralar = async (id: number): Promise<number[]> =>
    (await o().sahip.sorgu<{ sira: number }>('SELECT sira FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id])).map((x) => x.sira);
  const dagit = async (id: number, adetler: readonly number[], ad = 'planlama', kimlik?: string): Promise<Cevap<{ mesaj?: string }>> =>
    istek(ad, 'POST', `/adimli-emirler/${id}/partilere-dagit`, { surum: (await satir(id)).surum, partiler: adetler.map((adet) => ({ adet })) }, kimlik);

  before(async () => {
    ortam = await testVeritabaniKur('plan_parti_yeri');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('PLN.YER', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    await kisiEkle('planlama', 'planlama_proje');
    await kisiEkle('operator', 'operator');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('PY-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('PY-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('py-dnm-1', 'mamul', 'PY-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'py-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => {
    await ortam?.kaldir();
  });

  // Emrin sıradaki adımını bitirir (ilk parça onayıyla).
  const bitir = async (id: number): Promise<void> => {
    const { adet } = await satir(id);
    await tx((db) => emirBaslat(db, op(), id));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }));
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    if (adet > 1) await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: adet - 1 }));
    await tx((db) => emirBitir(db, op(), id));
  };
  const dagitildi = async (id: number, adetler: readonly number[]): Promise<number[]> => {
    const c = await dagit(id, adetler);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return altlar(id);
  };
  const yonetici = (): Kullanici => ({ id: yoneticiId, ad: 'Deneme Yönetici', islemler: [...ISLEMLER] });

  // Emrin kaynaktaki kolu, biten yerleri ve motorun ona dizdiği adımlar.
  async function oku(id: number): Promise<{ kol: { n: number; m: number } | null; biten: string[]; plan: string[] }> {
    const e = (await o().vt.okumaTx((db) => planlamaKaynagi(db, yonetici()))).emirler!;
    const tezgah = { id: '100', ad: '100', grup: '10', ucret: 750, verim: 1, vardiyalar: ['3'], opOran: 0 };
    const adimlar = [10, 20, 30, 40].map((seq) => ({ id: `r-o${seq}`, seq, opNo: seq, opId: '13', stationId: '10', setup: 0, cycle: 60, alts: [], altTimes: {}, ins: [], outs: [] }));
    const kayit = {
      version: 7, savedAt: 9, items: [{ id: String(urunNo), code: 'MM-2', name: 'Ornek burc', type: 'mamul' }], opdefs: [{ id: '13', name: 'Tornalama' }],
      machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', plan: tezgah }], routes: { [String(urunNo)]: { base: null, steps: adimlar } }, orders: [],
    };
    const kaynak = {
      durum: {
        wcs: [{ id: '1', code: 'IM-1', name: 'Talasli', week: null, aktif: true }],
        stations: [{ id: '10', code: 'TOR', name: 'Torna', wcId: '1', eff: 100, opPer: 1, count: 1, aktif: true }],
        machines: [{ id: '100', code: 'T1', name: 'Torna 1', stationId: '10', status: 'aktif', aktif: true }],
        people: [], cal: { shifts: [{ id: '3', name: 'Gunduz', start: '08:00', end: '16:00', breaks: [] }], holidays: [] },
        emirler: { ...e, orders: e.orders.map((x) => ({ ...x, start: '2026-10-19', due: '2026-10-30' })) }, adimAdetleri: {},
      },
      ek: { takvim: { hafta: { 1: { 1: ['3'], 2: ['3'], 3: ['3'], 4: ['3'], 5: ['3'] } }, kisiVardiyasi: {} }, makineNotu: null, kisiGorevi: null },
    };
    let S: Record<string, unknown> = {
      surum: 2, D: { meta: { ad: 'Ornek', baslangic: '2026-10-19' }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [], tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
      rrSavedAt: 5, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, w: { famK: 0.3, mat: 'sert', dondurma: 4 },
      param: { tampon: false, tamponZ: 0, acilPay: 0 }, kapali: [], olaylar: [], plan: null,
    };
    let g = planGirdisi({ calisma: S, kayit, kaynak, bugun: '2026-10-19' });
    for (let i = 0; i < 4 && g && g.S['dataVer'] !== S['dataVer']; i++) { S = g.S; g = planGirdisi({ calisma: S, kayit, kaynak, bugun: '2026-10-19' }); }
    assert.ok(g && g.S['dataVer'] === S['dataVer'], 'birleşme kararlı');
    const p = motorYukle().schedule(g.st, 'dagit', null);
    assert.equal((p.fail ?? []).length, 0);
    const onek = `${String(id)}|root|`;
    return {
      kol: e.orders.find((x) => x.id === String(id))?.kol ?? null,
      biten: Object.entries(e.opStatus).filter(([k, d]) => k.startsWith(onek) && d === 'tamam').map(([k]) => k.slice(onek.length)).sort(),
      plan: Object.keys(p.ops).filter((k) => k.startsWith(`${String(id)}.`)).map((k) => k.slice(String(id).length + 1)).sort(),
    };
  }

  test('ilk adımı bitmiş emirden ayrılan parti: OP20 bitince plan OP30\'dan başlar', async () => {
    const id = await ac(9, 4);
    await bitir(id);
    const [parti, oteki] = await dagitildi(id, [6, 3]);
    assert.deepEqual(await siralar(parti!), [2, 3, 4], 'kopyanın sırası ana emirdekiyle sürer');
    assert.deepEqual(await oku(parti!), { kol: { n: 1, m: 5 }, biten: [], plan: ['20', '30', '40'] });
    await bitir(parti!);
    assert.deepEqual(await oku(parti!), { kol: { n: 1, m: 5 }, biten: ['2'], plan: ['30', '40'] });
    assert.deepEqual((await oku(oteki!)).plan, ['20', '30', '40'], 'öteki parti etkilenmez');
  });

  test('iş emri sırası baştan başlayan partide yer, ayrıldığı adım kadar kayar', async () => {
    const id = await ac(9, 4);
    await bitir(id);
    const [parti] = await dagitildi(id, [6, 3]);
    await bitir(parti!);
    for (const sira of [2, 3, 4]) await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET sira = sira - 1 WHERE uretim_emri_id = $1 AND sira = $2', [parti!, sira]);
    assert.deepEqual(await siralar(parti!), [1, 2, 3]);
    assert.deepEqual(await oku(parti!), { kol: { n: 1, m: 5 }, biten: ['2'], plan: ['30', '40'] });
  });

  test('hiç başlamamış emirden ayrılan parti bütün rotayı işler: OP10 bitince plan OP20\'den başlar', async () => {
    const id = await ac(8, 4);
    const [parti] = await dagitildi(id, [5, 3]);
    assert.deepEqual(await oku(parti!), { kol: null, biten: [], plan: ['10', '20', '30', '40'] });
    await bitir(parti!);
    assert.deepEqual(await oku(parti!), { kol: null, biten: ['1'], plan: ['20', '30', '40'] });
  });

  test('ikinci kez bölünen parti: OP30\'dan ayrılır, OP30 bitince yalnız OP40 planlanır', async () => {
    const id = await ac(12, 4);
    await bitir(id);
    const [parti] = await dagitildi(id, [8, 4]);
    await bitir(parti!);
    const [alt] = await dagitildi(parti!, [5, 3]);
    assert.deepEqual(await siralar(alt!), [3, 4]);
    assert.deepEqual(await oku(alt!), { kol: { n: 2, m: 5 }, biten: [], plan: ['30', '40'] });
    await bitir(alt!);
    assert.deepEqual(await oku(alt!), { kol: { n: 2, m: 5 }, biten: ['3'], plan: ['40'] });
  });

  test('ana emre katılan kol: OP20 bitince plan OP30\'dan başlar, katıldığı OP40 ana emirdedir', async () => {
    const id = await ac(10, 4);
    await bitir(id);
    const c = await istek<{ altEmirId: number }>('planlama', 'POST', `/adimli-emirler/${id}/bol`, { adimSira: 2, adet: 4, birlesmeOpNo: 40, surum: (await satir(id)).surum });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kol = c.govde.altEmirId;
    // Kol tezgâhsız açılır; planın atayacağı kaynak burada elle yazılır.
    const m = await makine();
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = (SELECT istasyon_id FROM makine WHERE id = $2) WHERE uretim_emri_id = $1', [kol, m]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = (SELECT istasyon_id FROM makine WHERE id = $2) WHERE id = $1', [kol, m]);
    await bitir(kol);
    assert.deepEqual(await oku(kol), { kol: { n: 1, m: 4 }, biten: ['2'], plan: ['30'] });
    assert.deepEqual((await oku(id)).biten, ['1']);
  });
});
