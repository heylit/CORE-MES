import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { KURUL_BIRIMLERI, KURUL_BIRIM_ADLARI } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type { DegisiklikListeCevabi, GorevlerimCevabi, KurulBirimi, KurulSatiri, TalepCevabi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { ecoKapisi, kontrolPlaniKapisi, markalamaKapisi, olaylar, prosesKapisi } from './servis.ts';
import { konfigurasyonEkle } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';
const K = '/api/degisiklik-yonetimi';

// 4952: değişiklik kurulunda dört birim imzası. Roller göçün kurduğu rollerdir; kişi, parça ve numaralar uydurmadır.
describe('degisiklik-yonetimi kurul imzaları (4952; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let parcaNo = 0;
  interface Kisi { id: number; ad: string; cerez: string }
  const kisiler = new Map<string, Kisi>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const k = (ad: string): Kisi => {
    const x = kisiler.get(ad);
    if (x === undefined) throw new Error(`Test kişisi yok: ${ad}`);
    return x;
  };
  async function kisiAc(ad: string, roller: readonly string[]): Promise<void> {
    const kullaniciAdi = `kr-${ad}`;
    const id = await o().vt.tx((db) => yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi, parola: PAROLA }));
    // Girişi olan kişi rolsüz kalamaz: taban rol operatördür, değişiklik yönetiminde işlemi yoktur.
    for (const r of ['operator', ...roller]) if (r !== 'yonetici') await rolVer(id, r);
    if (!roller.includes('yonetici')) await rolAl(id, 'yonetici');
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    kisiler.set(ad, { id, ad: `Deneme ${ad}`, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' });
  }
  const rolVer = (kisiId: number, kod: string) =>
    o().sahip.sorgu('INSERT INTO kisi_rolu (kisi_id, rol_id) SELECT $1, id FROM rol WHERE kod = $2', [kisiId, kod]);
  const rolAl = (kisiId: number, kod: string) =>
    o().sahip.sorgu('DELETE FROM kisi_rolu WHERE kisi_id = $1 AND rol_id = (SELECT id FROM rol WHERE kod = $2)', [kisiId, kod]);

  const oku = (ad: string, yol: string) => app.inject({ method: 'GET', url: `${K}${yol}`, headers: { cookie: k(ad).cerez } });
  const yaz = (ad: string, yol: string, payload: unknown) =>
    app.inject({ method: 'POST', url: `${K}${yol}`, headers: { cookie: k(ad).cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: payload as object });
  async function komut<T>(ad: string, yol: string, payload: unknown): Promise<T> {
    const c = await yaz(ad, yol, payload);
    assert.equal(c.statusCode, 200, `${ad} ${yol}: ${c.body}`);
    return c.json<T>();
  }
  const talepOku = async (id: number, ad = 'proses'): Promise<TalepCevabi> => (await oku(ad, `/talepler/${id}`)).json<TalepCevabi>();
  const imzala = (ad: string, id: number, birim: KurulBirimi, ek: Record<string, unknown> = {}) => yaz(ad, `/talepler/${id}/ccb`, { birim, karar: 'onay', ...ek });
  async function imzalar(ad: string, id: number, birim: KurulBirimi, ek: Record<string, unknown> = {}): Promise<TalepCevabi> {
    return komut<TalepCevabi>(ad, `/talepler/${id}/ccb`, { birim, karar: 'onay', ...ek });
  }
  async function imzalamaz(ad: string, id: number, birim: KurulBirimi, durum: number, ileti: RegExp, ek: Record<string, unknown> = {}): Promise<void> {
    const c = await imzala(ad, id, birim, ek);
    assert.equal(c.statusCode, durum, c.body);
    assert.match(c.json<{ mesaj: string }>().mesaj, ileti);
  }
  const YERINE = { aciklama: 'ORN- birimde kimse yok' };
  const satir = (t: TalepCevabi, birim: KurulBirimi): KurulSatiri => {
    const x = t.kurul?.find((s) => s.birim === birim);
    assert.ok(x, birim);
    return x;
  };
  const haller = (t: TalepCevabi): string[] => (t.kurul ?? []).map((s) => s.hal);
  // Kurulu bekleyen P2 talebi.
  async function kurula(acan = 'proses', sinif: 'P2' | 'D1' = 'P2'): Promise<TalepCevabi> {
    const c = sinif === 'P2' ? { cizim: 'hayir', fff: null, proses: 'hayir', sure: 'hayir' } : { cizim: 'evet', fff: 'evet', proses: null, sure: null };
    let t = await komut<TalepCevabi>(acan, '/talepler/ac', { baslik: 'Deneme değişiklik', aciliyet: 'normal', malzemeIdleri: [parcaNo] });
    t = await komut(acan, `/talepler/${t.id}/siniflandir`, { sinif, aciliyet: 'normal', cevaplar: c, surum: t.surum });
    return komut(acan, `/talepler/${t.id}/etki-analizi`, { maliyetEtkisi: 'yok', teslimatEtkisi: 'yok', surum: t.surum });
  }
  const gorevler = async (ad: string, id: number): Promise<string[]> =>
    (await oku(ad, '/gorevlerim')).json<GorevlerimCevabi>().gorevler.filter((g) => g.tur === 'talep' && g.id === id).map((g) => g.adim);
  const bildirimler = async (id: number): Promise<string[]> => (await o().sahip.sorgu<{ s: string }>(
    `SELECT replace(b.tur, 'degisiklik-yonetimi.kurul-', '') || ' ' || replace(k.kullanici_adi, 'kr-', '') AS s FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id
      WHERE b.tur LIKE 'degisiklik-yonetimi.kurul-%' AND b.tekil_anahtar = b.tur || ':' || $1 AND b.yapildi IS NULL ORDER BY 1`, [String(id)])).map((x) => x.s);
  // Geçici rol: test bitince geri alınır, sonraki test aynı kadroyu bulur.
  async function rolluyken(ad: string, kod: string, is: () => Promise<void>): Promise<void> {
    await rolVer(k(ad).id, kod);
    try { await is(); } finally { await rolAl(k(ad).id, kod); }
  }

  before(async () => {
    ortam = await testVeritabaniKur('degisiklik_kurul');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    await kisiAc('sistem', ['yonetici']);
    await kisiAc('sistem2', ['yonetici']);
    await kisiAc('proses', ['proses_muhendisi']);
    await kisiAc('kalite', ['kalite']);
    await kisiAc('kalite2', ['kalite']);
    await kisiAc('planlama', ['planlama_muduru']);
    await kisiAc('uretim', ['uretim_muduru']);
    await kisiAc('bosta', []);
    await kisiAc('gm', ['genel_mudur']);
    await kisiAc('cam', ['cam']);
    await kisiAc('operator', []);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-KR-', 0) ON CONFLICT (onek) DO NOTHING");
    parcaNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-kr-1', 'mamul', 'ORN-KR-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'orn-kr-1', com: { ad: 'Deneme mamul' } }), k('sistem').id]))!.no;
  });
  after(async () => { await ortam?.kaldir(); });

  test('K1, K4, K16, K34, K36, K39: dört birim sırayla imzalar; üçüncüde durum değişmez, dördüncüde geçer; birim ve kişi bir kez imzalar', async () => {
    await rolluyken('bosta', 'tasarim', async () => {
      let t = await kurula();
      assert.deepEqual([t.durum, haller(t)], ['ccb_bekliyor', ['bekliyor', 'bekliyor', 'bekliyor', 'bekliyor']]);
      const eski = await yaz('kalite', `/talepler/${t.id}/ccb`, { karar: 'onay', surum: t.surum });
      assert.equal(eski.statusCode, 400);
      assert.equal((await imzala('operator', t.id, 'kalite')).statusCode, 403);
      assert.equal((await imzala('cam', t.id, 'kalite')).statusCode, 403);
      assert.deepEqual(haller(await talepOku(t.id)), ['bekliyor', 'bekliyor', 'bekliyor', 'bekliyor']);

      // Yalnız kendi biriminin satırında hakkı var.
      assert.deepEqual((await talepOku(t.id, 'kalite')).kurul?.map((s) => s.hakkim), ['kendi', null, null, null]);
      assert.deepEqual((await talepOku(t.id, 'bosta')).kurul?.map((s) => s.hakkim), [null, null, null, 'kendi']);
      t = await imzalar('kalite', t.id, 'kalite', { aciklama: 'ORN- uygun' });
      assert.deepEqual([t.durum, haller(t)[0], satir(t, 'kalite').imza?.kisiId, satir(t, 'kalite').imza?.aciklama, satir(t, 'kalite').imza?.yerine],
        ['ccb_bekliyor', 'onayladi', k('kalite').id, 'ORN- uygun', false]);
      await imzalamaz('kalite2', t.id, 'kalite', 409, /bir kez imzalar/);
      await imzalamaz('kalite', t.id, 'kalite', 409, /bir kez imzalar/);
      await imzalamaz('kalite', t.id, 'uretim', 403, /başka bir birim için imza verdiniz/);
      await imzalar('bosta', t.id, 'tasarim');
      t = await imzalar('uretim', t.id, 'uretim');
      assert.equal(t.durum, 'ccb_bekliyor', 'üç imza yetmez');
      t = await imzalar('planlama', t.id, 'planlama');
      assert.deepEqual([t.durum, haller(t)], ['onaylandi', ['onayladi', 'onayladi', 'onayladi', 'onayladi']]);
      assert.deepEqual(t.gecmis.slice(-2).map((g) => [g.olay, g.imzaAnlami]), [['ccb_birim_onayi', 'Değişikliği birimim için onaylıyorum'], ['ccb_onay', null]]);
      await imzalamaz('kalite2', t.id, 'kalite', 409, /kurul imzasına açık değil/);
    });
  });

  test('K1: müşteri onayı isteyen D1 yalnız dördüncü imzayla müşteri onayına geçer', async () => {
    const t = await kurula('proses', 'D1');
    for (const [ad, b, ek] of [['kalite', 'kalite', {}], ['planlama', 'planlama', {}], ['uretim', 'uretim', {}]] as const) {
      assert.equal((await imzalar(ad, t.id, b, ek)).durum, 'ccb_bekliyor');
    }
    assert.equal((await imzalar('sistem', t.id, 'tasarim', YERINE)).durum, 'musteri_onayi_bekliyor');
  });

  test('K2, K32: gerekçesiz ret 400; gerekçeli ret talebi kapatır, kalan birim 409, gerekçeyi açan ve öteki birimler görür, görevler kapanır', async () => {
    const t = await kurula();
    await imzalar('kalite', t.id, 'kalite');
    await imzalamaz('uretim', t.id, 'uretim', 400, /Ret gerekçesini/, { karar: 'ret' });
    await imzalamaz('uretim', t.id, 'uretim', 400, /Ret gerekçesini/, { karar: 'ret', aciklama: '  ' });
    const r = await imzalar('uretim', t.id, 'uretim', { karar: 'ret', aciklama: 'ORN- bağlama yok' });
    assert.deepEqual([r.durum, haller(r)], ['reddedildi', ['onayladi', 'imzalanmadi', 'reddetti', 'imzalanmadi']]);
    await imzalamaz('planlama', t.id, 'planlama', 409, /açık değil/);
    for (const ad of ['proses', 'planlama']) assert.equal(satir(await talepOku(t.id, ad), 'uretim').imza?.aciklama, 'ORN- bağlama yok');
    assert.deepEqual([await bildirimler(t.id), await gorevler('planlama', t.id)], [[], []]);
  });

  test('K3, K22: iki birim aynı anda ikisi de yazılır; son iki birim aynı anda durum bir kez geçer; aynı birimden iki kişide biri 409', async () => {
    const t = await kurula();
    const ilk = await Promise.all([imzala('kalite', t.id, 'kalite'), imzala('kalite2', t.id, 'kalite')]);
    assert.deepEqual(ilk.map((c) => c.statusCode).sort(), [200, 409]);
    await imzalar('sistem', t.id, 'tasarim', YERINE);
    const son = await Promise.all([imzala('planlama', t.id, 'planlama'), imzala('uretim', t.id, 'uretim')]);
    assert.deepEqual(son.map((c) => c.statusCode), [200, 200]);
    const g = await talepOku(t.id);
    assert.deepEqual([g.durum, g.gecmis.filter((x) => x.olay === 'ccb_onay').length, g.gecmis.filter((x) => x.olay === 'ccb_birim_onayi').length], ['onaylandi', 1, 4]);
  });

  test('K23, K24: onay ile ret, dördüncü onay ile geri çekme aynı anda: talep tek sonuca varır, imzalar kayıtta kalır, görevler kapanır', async () => {
    const t = await kurula();
    const [onay, ret] = await Promise.all([imzala('kalite', t.id, 'kalite'), imzala('uretim', t.id, 'uretim', { karar: 'ret', aciklama: 'ORN- ret' })]);
    assert.equal(ret.statusCode, 200);
    const s = await talepOku(t.id);
    assert.deepEqual([s.durum, satir(s, 'kalite').hal], ['reddedildi', onay.statusCode === 200 ? 'onayladi' : 'imzalanmadi']);
    assert.ok(onay.statusCode === 200 || onay.statusCode === 409);

    const u = await kurula();
    await imzalar('kalite', u.id, 'kalite');
    await imzalar('planlama', u.id, 'planlama');
    const uc = await imzalar('uretim', u.id, 'uretim');
    // Bir ila üç imza varken açan geri çekebilir.
    const [dorduncu, geri] = await Promise.all([imzala('sistem', u.id, 'tasarim', YERINE), yaz('proses', `/talepler/${u.id}/geri-cek`, { aciklama: 'ORN- vazgeçildi', surum: uc.surum })]);
    assert.deepEqual([dorduncu.statusCode, geri.statusCode].sort(), [200, 409]);
    const z = await talepOku(u.id);
    assert.equal(z.durum, geri.statusCode === 200 ? 'geri_cekildi' : 'onaylandi');
    assert.deepEqual(haller(z).slice(0, 3), ['onayladi', 'onayladi', 'onayladi']);
    assert.deepEqual(await bildirimler(u.id), []);

    const v = await kurula();
    const v1 = await imzalar('kalite', v.id, 'kalite');
    await komut('proses', `/talepler/${v.id}/geri-cek`, { aciklama: 'ORN- vazgeçildi', surum: v1.surum });
    assert.deepEqual(haller(await talepOku(v.id)), ['onayladi', 'imzalanmadi', 'imzalanmadi', 'imzalanmadi']);
    assert.deepEqual(await bildirimler(v.id), []);
  });

  test('K6, K7, K18, K35, K36: yetkilisi olmayan birimi yalnız sistem yöneticisi gerekçeyle imzalar; yetkilisi olanı imzalayamaz', async () => {
    const t = await kurula();
    assert.deepEqual(haller(t), ['bekliyor', 'bekliyor', 'bekliyor', 'yetkilisiz']);
    assert.deepEqual((await talepOku(t.id, 'sistem')).kurul?.map((s) => s.hakkim), [null, null, null, 'yerine']);
    await imzalamaz('sistem', t.id, 'kalite', 403, /yetkilisi var/);
    await imzalamaz('sistem', t.id, 'tasarim', 400, /gerekçeyi yazın/);
    await o().sahip.sorgu("INSERT INTO kisi_islemi (kisi_id, islem, veren_id) VALUES ($1, 'degisiklik-yonetimi.ccb-karar', $2)", [k('gm').id, k('sistem').id]);
    try {
      await imzalamaz('gm', t.id, 'tasarim', 403, /yalnız sistem yöneticisi/, YERINE);
    } finally {
      await o().sahip.sorgu("DELETE FROM kisi_islemi WHERE kisi_id = $1", [k('gm').id]);
    }
    const y = await imzalar('sistem', t.id, 'tasarim', YERINE);
    assert.deepEqual([satir(y, 'tasarim').hal, satir(y, 'tasarim').imza?.yerine, satir(y, 'tasarim').imza?.aciklama], ['onayladi', true, YERINE.aciklama]);
    assert.match(y.gecmis.at(-1)?.ozet ?? '', /Tasarım yerine, birimde yetkili yok/);
    assert.equal(y.gecmis.at(-1)?.imzaAnlami, 'Yetkilisi olmayan birimin yerine onaylıyorum');

    // İki boş birim, tek yönetici: ikisini ayrı gerekçeyle imzalar.
    await rolAl(k('uretim').id, 'uretim_muduru');
    try {
      const u = await kurula();
      assert.deepEqual(haller(u), ['bekliyor', 'bekliyor', 'yetkilisiz', 'yetkilisiz']);
      await imzalar('kalite', u.id, 'kalite');
      await imzalar('planlama', u.id, 'planlama');
      await imzalar('sistem', u.id, 'uretim', YERINE);
      await imzalamaz('sistem', u.id, 'tasarim', 400, /gerekçeyi yazın/);
      assert.equal((await imzalar('sistem', u.id, 'tasarim', YERINE)).durum, 'onaylandi');
    } finally {
      await rolVer(k('uretim').id, 'uretim_muduru');
    }
  });

  test('K5, K19, K20, K21: açan sayılmaz; açan yönetici boş birimi imzalayamaz; iki birimin tek yetkilisi birini imzalar; yöneticinin rolü sayılır', async () => {
    await rolluyken('planlama', 'proses_muhendisi', async () => {
      const t = await kurula('planlama');
      assert.equal(satir(t, 'planlama').hal, 'yetkilisiz');
      await imzalamaz('planlama', t.id, 'planlama', 403, /Görevler ayrılığı/);
      assert.equal(satir(await imzalar('sistem', t.id, 'planlama', YERINE), 'planlama').hal, 'onayladi');
    });
    const a = await kurula('sistem');
    assert.deepEqual((await talepOku(a.id, 'sistem')).kurul?.map((s) => s.hakkim), [null, null, null, null]);
    // Açan yöneticiye imzalayamayacağı iş ne bildirim ne görev olarak düşer.
    assert.deepEqual(await bildirimler(a.id), ['kalite kalite', 'kalite kalite2', 'planlama planlama', 'tasarim sistem2', 'uretim uretim']);
    assert.deepEqual([await gorevler('sistem', a.id), await gorevler('sistem2', a.id)], [[], ['Kurul imzası: Tasarım yerine']]);
    await imzalamaz('sistem', a.id, 'tasarim', 403, /Görevler ayrılığı/, YERINE);
    assert.equal(satir(await imzalar('sistem2', a.id, 'tasarim', YERINE), 'tasarim').hal, 'onayladi');
    // İmza sürümü artırır: imzadan önce açılmış ekrandan geri çekilemez.
    const eski = await yaz('sistem', `/talepler/${a.id}/geri-cek`, { aciklama: 'ORN- vazgeçildi', surum: a.surum });
    assert.equal(eski.statusCode, 409, eski.body);

    await rolluyken('uretim', 'tasarim', async () => {
      const b = await kurula();
      assert.equal(satir(b, 'tasarim').hal, 'bekliyor');
      const c = await imzalar('uretim', b.id, 'uretim');
      assert.equal(satir(c, 'tasarim').hal, 'yetkilisiz');
      assert.deepEqual(await bildirimler(b.id), ['kalite kalite', 'kalite kalite2', 'planlama planlama', 'tasarim sistem', 'tasarim sistem2']);
      assert.equal(satir(await imzalar('sistem', b.id, 'tasarim', YERINE), 'tasarim').imza?.yerine, true);
    });
    await rolluyken('sistem', 'kalite', async () => {
      const d = await kurula();
      const e = await imzalar('sistem', d.id, 'kalite');
      assert.deepEqual([satir(e, 'kalite').imza?.yerine, satir(e, 'kalite').imza?.aciklama], [false, null]);
      // Kendi birimini imzalayan yönetici boş birimi yine imzalayabilir.
      assert.equal(satir(await imzalar('sistem', d.id, 'tasarim', YERINE), 'tasarim').hal, 'onayladi');
    });
  });

  test('K8, K25: yetki imza anında okunur; yetkili atanınca iş ona geçer ve yönetici artık imzalayamaz', async () => {
    const t = await kurula();
    assert.deepEqual([await gorevler('sistem', t.id), await gorevler('bosta', t.id).catch(() => 'yetkisiz')], [['Kurul imzası: Tasarım yerine'], 'yetkisiz']);
    await rolluyken('bosta', 'tasarim', async () => {
      assert.equal(satir(await talepOku(t.id), 'tasarim').hal, 'bekliyor');
      assert.deepEqual([await gorevler('sistem', t.id), await gorevler('bosta', t.id)], [[], ['Kurul imzası: Tasarım']]);
      await imzalamaz('sistem', t.id, 'tasarim', 403, /yetkilisi var/, YERINE);
    });
    assert.equal(satir(await talepOku(t.id), 'tasarim').hal, 'yetkilisiz');
    await o().sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [k('uretim').id]);
    try {
      assert.equal(satir(await talepOku(t.id), 'uretim').hal, 'yetkilisiz');
    } finally {
      await o().sahip.sorgu('UPDATE kisi SET aktif = true WHERE id = $1', [k('uretim').id]);
    }
    // Kişiye verilen ek işlem de yetkili yapar.
    await o().sahip.sorgu("INSERT INTO kisi_islemi (kisi_id, islem, veren_id) VALUES ($1, 'degisiklik-yonetimi.ccb-tasarim', $2)", [k('bosta').id, k('sistem').id]);
    try {
      assert.equal(satir(await imzalar('bosta', t.id, 'tasarim'), 'tasarim').imza?.yerine, false);
    } finally {
      await o().sahip.sorgu('DELETE FROM kisi_islemi WHERE kisi_id = $1', [k('bosta').id]);
    }
  });

  test('K42: imzalayan birimin görevi ve bildirimi kalkar, öbürlerininki durur; yöneticiye yalnız yetkilisiz birim düşer; açana düşmez', async () => {
    await rolluyken('proses', 'kalite', async () => {
      const t = await kurula();
      assert.deepEqual(await bildirimler(t.id), ['kalite kalite', 'kalite kalite2', 'planlama planlama', 'tasarim sistem', 'tasarim sistem2', 'uretim uretim']);
      assert.deepEqual([await gorevler('kalite', t.id), await gorevler('kalite2', t.id), await gorevler('proses', t.id), await gorevler('sistem', t.id)],
        [['Kurul imzası: Kalite ve Süreç'], ['Kurul imzası: Kalite ve Süreç'], [], ['Kurul imzası: Tasarım yerine']]);
      await imzalar('kalite', t.id, 'kalite');
      assert.deepEqual(await bildirimler(t.id), ['planlama planlama', 'tasarim sistem', 'tasarim sistem2', 'uretim uretim']);
      assert.deepEqual([await gorevler('kalite2', t.id), await gorevler('planlama', t.id), await gorevler('uretim', t.id)],
        [[], ['Kurul imzası: Proje ve Planlama'], ['Kurul imzası: Üretim']]);
      const liste = async (ad: string) => (await oku(ad, '/degisiklikler?sayfaBoyu=500')).json<DegisiklikListeCevabi>().satirlar.find((x) => x.tur === 'talep' && x.id === t.id)?.siradaki;
      assert.deepEqual(await liste('uretim'), { adim: 'Kurul imzası: Üretim', islem: 'degisiklik-yonetimi.ccb-uretim', benim: true });
      assert.equal((await liste('kalite'))?.benim, false);
    });
  });

  test('K9: göçten önce kurul bekleyen talep sıfır imzayla sürer; tek kararla kapanmış talepte kurul satırı uydurulmaz', async () => {
    const t = await kurula();
    assert.deepEqual([t.kurul?.length, t.kurul?.every((s) => s.imza === null)], [4, true]);
    const eski = await kurula();
    await o().sahip.sorgu("UPDATE degisiklik_yonetimi_talep SET durum = 'onaylandi' WHERE id = $1", [eski.id]);
    await o().sahip.sorgu(
      "INSERT INTO degisiklik_yonetimi_gecmis (talep_id, olay, kisi_id, imza_anlami, ozet) VALUES ($1, 'ccb_onay', $2, 'Değişikliği onaylıyorum', 'Değişiklik kurulu onayladı.')", [eski.id, k('sistem').id]);
    const z = await talepOku(eski.id);
    assert.deepEqual([z.kurul, z.gecmis.at(-1)?.imzaAnlami], [null, 'Değişikliği onaylıyorum']);
  });

  test('K38: yalnız görme rolü okur, yazamaz; CAM talep açar, sınıflandıramaz', async () => {
    const t = await kurula();
    for (const yol of ['/gorevlerim', '/talepler', `/talepler/${t.id}`, '/emirler', '/degisiklikler']) assert.equal((await oku('gm', yol)).statusCode, 200, yol);
    assert.deepEqual((await talepOku(t.id, 'gm')).kurul?.map((s) => s.hakkim), [null, null, null, null]);
    for (const [yol, g] of [['/talepler/ac', {}], [`/talepler/${t.id}/siniflandir`, {}], [`/talepler/${t.id}/ccb`, {}], [`/talepler/${t.id}/musteri-onayi`, {}], [`/talepler/${t.id}/emir-ac`, {}]] as const) {
      assert.equal((await yaz('gm', yol, g)).statusCode, 403, yol);
    }
    const c = await komut<TalepCevabi>('cam', '/talepler/ac', { baslik: 'Deneme CAM', aciliyet: 'normal', malzemeIdleri: [parcaNo] });
    assert.equal((await yaz('cam', `/talepler/${c.id}/siniflandir`, {})).statusCode, 403);
  });

  test('R4: birim, kişi, gerekçe ve değişmezlik kuralı veritabanında da durur', async () => {
    const t = await kurula();
    const ekle = (birim: string, karar: string, kisi: string, aciklama: string | null, yerine: boolean) => o().sahip.sorgu(
      'INSERT INTO degisiklik_yonetimi_kurul_imzasi (talep_id, birim, karar, kisi_id, aciklama, yerine) VALUES ($1, $2, $3, $4, $5, $6)', [t.id, birim, karar, k(kisi).id, aciklama, yerine]);
    const kod = (beklenen: string) => (h: unknown): boolean => (h as { code?: string }).code === beklenen;
    await ekle('kalite', 'onay', 'kalite', null, false);
    await assert.rejects(ekle('kalite', 'onay', 'kalite2', null, false), kod('23505'));
    await assert.rejects(ekle('uretim', 'onay', 'kalite', null, false), kod('23505'));
    await assert.rejects(ekle('uretim', 'ret', 'uretim', null, false), kod('23514'));
    await assert.rejects(ekle('uretim', 'onay', 'sistem', null, true), kod('23514'));
    await assert.rejects(ekle('satis', 'onay', 'uretim', null, false), kod('23514'));
    await ekle('uretim', 'onay', 'sistem', 'ORN- bir', true);
    await ekle('tasarim', 'onay', 'sistem', 'ORN- iki', true);
    await assert.rejects(o().sahip.sorgu("UPDATE degisiklik_yonetimi_kurul_imzasi SET karar = 'ret', aciklama = 'x' WHERE talep_id = $1", [t.id]));
    await assert.rejects(o().sahip.sorgu('DELETE FROM degisiklik_yonetimi_kurul_imzasi WHERE talep_id = $1', [t.id]));
  });

  test('K37, K43: yayın yetkisi gerçek rolde ve kişide dururken altı belge türü kayıtsız yürürlüğe girer ve günlüğe yazılır', async () => {
    const tasiyan = await o().sahip.sorgu<{ kod: string }>(
      "SELECT r.kod FROM rol_islemi ri JOIN rol r ON r.id = ri.rol_id JOIN kisi_rolu kr ON kr.rol_id = r.id WHERE ri.islem = 'degisiklik-yonetimi.yayinla' AND NOT r.yonetici");
    assert.deepEqual([...new Set(tasiyan.map((x) => x.kod))], ['planlama_muduru'], 'yetki gerçekten dağıtılmış');
    const rev = 700001;
    await o().vt.tx((db) => konfigurasyonEkle(db, {
      malzemeId: parcaNo, sira: 1, parcaRevizyonu: 'A', prosesSurumu: 1, kaynak: 'ilk_kilit', emirId: null, kisiId: k('sistem').id,
      ogeler: [
        { tur: 'nc-programi', revizyonId: rev, surum: 1 }, { tur: 'pfmea', revizyonId: 1, surum: null },
        { tur: 'kontrol-plani', revizyonId: 1, surum: null }, { tur: 'markalama-tanimi', revizyonId: rev, surum: 1 },
      ],
    }));
    const gecen = await o().vt.tx(async (db) => [
      await ecoKapisi(db, { tur: 'cizim', malzemeId: parcaNo, revizyonId: rev, etiket: 'ORN-KAPI cizim', ilk: false }),
      await ecoKapisi(db, { tur: 'rota', malzemeId: parcaNo, revizyonId: rev, etiket: 'ORN-KAPI rota', ilk: false }),
      await prosesKapisi(db, { tur: 'nc', malzemeId: parcaNo, revizyonId: rev, surum: 2, etiket: 'ORN-KAPI nc', ilk: false }),
      await prosesKapisi(db, { tur: 'pfmea', malzemeId: parcaNo, revizyonId: 2, surum: null, etiket: 'ORN-KAPI pfmea', ilk: false }),
      await kontrolPlaniKapisi(db, { malzemeId: parcaNo, resimId: 1, revizyon: 2, etiket: 'ORN-KAPI plan', ilk: false }),
      await markalamaKapisi(db, { malzemeId: parcaNo, tanimId: rev, surum: 2, etiket: 'ORN-KAPI markalama', ilk: false }),
    ]);
    assert.deepEqual(gecen, [true, true, true, true, true, true]);
    const gunluk = await o().vt.tx((db) => olaylar(db, { tur: 'kayitsiz_yururluk', ara: 'ORN-KAPI', sayfa: 1, sayfaBoyu: 50 } as Parameters<typeof olaylar>[1]));
    assert.deepEqual(gunluk.satirlar.map((x) => x.kayitNo.replace('ORN-KAPI ', '')).sort(), ['cizim', 'markalama', 'nc', 'pfmea', 'plan', 'rota']);
  });

  test('dört birimin adı ve sırası sözleşmedendir', async () => {
    assert.deepEqual((await kurula()).kurul?.map((s) => KURUL_BIRIM_ADLARI[s.birim]), KURUL_BIRIMLERI.map((b) => KURUL_BIRIM_ADLARI[b]));
  });
});
