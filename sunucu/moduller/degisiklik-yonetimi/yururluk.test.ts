import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { MalzemeBelgeleriCevabi } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { KURUL_BIRIMLERI } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type {
  CcbGovdesi, EmirCevabi, GorevlerimCevabi, KurulBirimi, TalepCevabi, YururlukKaydiCevabi, YururlukKayitlariCevabi, YururlukKipi, YururlukUyarisi,
} from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type { AdimGirdisi, KomutCevabi, RevizyonAyrintisi, SeceneklerCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { EmirAyrintiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { olaylar } from './servis.ts';
import { cizimYururluguDegisti, musteriOnayiBekleyenRevizyonlar, yururlukImzasi } from './yururluk/servis.ts';

type OnaylaCevabi = KomutCevabi & { yururlukEngeli?: YururlukUyarisi };
const PAROLA = 'dogru-parola-1';
const K = '/degisiklik-yonetimi';

// 4952: değişiklik emri olmadan yürürlüğe giren revizyon. Rota ve teknik resim kendi uçlarından yürürlüğe girer; kapının bağı gerçek
// kablolamadır. Kişi, parça ve numaralar uydurmadır.
describe('degisiklik-yonetimi yürürlük kayıtları (4952; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sayac = 0;
  let tipId = 0;
  let makine = 0;
  let makine2 = 0;
  let hammadde = 0;
  const kisiler = new Map<string, { id: number; cerez: string }>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const k = (ad: string): { id: number; cerez: string } => {
    const x = kisiler.get(ad);
    if (x === undefined) throw new Error(`Test kişisi yok: ${ad}`);
    return x;
  };
  const rolVer = (kisiId: number, kod: string) =>
    o().sahip.sorgu('INSERT INTO kisi_rolu (kisi_id, rol_id) SELECT $1, id FROM rol WHERE kod = $2 ON CONFLICT DO NOTHING', [kisiId, kod]);
  const rolAl = (kisiId: number, kod: string) =>
    o().sahip.sorgu('DELETE FROM kisi_rolu WHERE kisi_id = $1 AND rol_id = (SELECT id FROM rol WHERE kod = $2)', [kisiId, kod]);
  async function kisiAc(ad: string, roller: readonly string[]): Promise<void> {
    const id = await o().vt.tx((db) => yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: `yr-${ad}`, parola: PAROLA }));
    for (const r of ['operator', ...roller]) if (r !== 'yonetici') await rolVer(id, r);
    if (!roller.includes('yonetici')) await rolAl(id, 'yonetici');
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: `yr-${ad}`, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    kisiler.set(ad, { id, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' });
  }
  async function rolluyken(ad: string, kod: string, is: () => Promise<void>): Promise<void> {
    await rolVer(k(ad).id, kod);
    try { await is(); } finally { await rolAl(k(ad).id, kod); }
  }

  const oku = (ad: string, yol: string) => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: k(ad).cerez } });
  const yaz = (ad: string, yol: string, payload: unknown, kimlik: string = randomUUID()) =>
    app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: k(ad).cerez, [ISTEK_KIMLIGI_BASLIGI]: kimlik }, payload: payload as object });
  async function komut<T>(ad: string, yol: string, payload: unknown): Promise<T> {
    const c = await yaz(ad, yol, payload);
    assert.equal(c.statusCode, 200, `${ad} ${yol}: ${c.body}`);
    return c.json<T>();
  }
  type Tur = 'teknik-resim' | 'rota-operasyon' | 'rota-sure';
  const ayarla = (tur: Tur, kip: YururlukKipi) => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2::jsonb, $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`,
    [`degisiklik-yonetimi.yururluk-${tur}`, JSON.stringify(kip), k('sistem').id]);
  // Ayar test bitince kurulum değerine döner.
  async function ayarliyken(tur: Tur, kip: YururlukKipi, is: () => Promise<void>): Promise<void> {
    await ayarla(tur, kip);
    try { await is(); } finally { await ayarla(tur, 'gec'); }
  }

  async function kartAc(tur: 'mamul' | 'hammadde' = 'mamul'): Promise<number> {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-YR-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-yr-${sayac}`, tur, sayac, JSON.stringify({ id: `orn-yr-${sayac}`, com: { ad: `Deneme ${tur} ${sayac}` } }), k('sistem').id]))!.no;
  }

  /* ---------------- Rota ---------------- */

  const adim = (p: Partial<AdimGirdisi> = {}): AdimGirdisi => ({
    opNo: null, operasyonTipiId: tipId, ad: 'Deneme adım', kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 30, birimSureDk: 2, bagimlilik: 'bekleyen', devirAdedi: null,
    firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true, adaylar: [], bilesenler: [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }], yanUrunler: [], ...p,
  });
  const rota = (id: number, ad: string) => `/rota/revizyonlar/${id}/${ad}`;
  interface Taslak { id: number; surum: number }
  // Taslağı açar, yürürlüktekinin adımını istenen farkla kaydeder ve onaya gönderir.
  async function rotaHazirla(parca: number, fark: Partial<AdimGirdisi> = {}, kaynakId: number | null = null): Promise<Taslak> {
    const { id } = await komut<KomutCevabi>('proses', `/rota/urunler/${parca}/taslak-ac`, { kaynak: kaynakId === null ? { tur: 'bos' } : { tur: 'revizyon', revizyonId: kaynakId } });
    const { surum } = await komut<KomutCevabi>('proses', rota(id, 'kaydet'), { surum: 1, aciklama: null, adimlar: [adim({ ...(kaynakId === null ? {} : { opNo: 10 }), ...fark })] });
    return { id, surum: (await komut<KomutCevabi>('proses', rota(id, 'onaya-gonder'), { surum })).surum };
  }
  const onayla = (t: Taslak, ek: object = {}, ad = 'mudur') => yaz(ad, rota(t.id, 'onayla'), { surum: t.surum, yururlugeAl: true, ...ek });
  async function rotaGir(parca: number, fark: Partial<AdimGirdisi> = {}, kaynakId: number | null = null, ek: object = {}, ad = 'mudur'): Promise<number> {
    const t = await rotaHazirla(parca, fark, kaynakId);
    const c = await onayla(t, ek, ad);
    assert.deepEqual([c.statusCode, c.json<OnaylaCevabi>().durum], [200, 'yururlukte'], c.body);
    return t.id;
  }
  const revizyon = async (id: number) => (await oku('mudur', `/rota/revizyonlar/${id}`)).json<RevizyonAyrintisi>().revizyon;
  // Yürürlükte Rev A'sı olan parça.
  async function rotaliParca(): Promise<{ parca: number; a: number }> {
    const parca = await kartAc();
    return { parca, a: await rotaGir(parca) };
  }
  const uyari = (c: { json: () => unknown }): YururlukUyarisi => (c.json() as { ayrinti: YururlukUyarisi }).ayrinti;
  const SURE = { birimSureDk: 3 };
  const OPERASYON = { ad: 'Deneme başka adım' };

  /* ---------------- Kayıt ---------------- */

  const kayitlar = async (parca: number): Promise<{ id: number; tur: string; hal: string; kip: string }[]> => o().sahip.sorgu(
    `SELECT k.id, k.tur, k.hal, k.kip FROM degisiklik_yonetimi_yururluk_kaydi k JOIN degisiklik_yonetimi_yururluk_parcasi p ON p.kayit_id = k.id WHERE p.malzeme_id = $1 ORDER BY k.id`, [parca]);
  const halleri = async (parca: number): Promise<string[]> => (await kayitlar(parca)).map((x) => x.hal);
  async function tekKayit(parca: number): Promise<number> {
    const l = await kayitlar(parca);
    assert.equal(l.length, 1, JSON.stringify(l));
    return l[0]!.id;
  }
  const kayit = async (id: number, ad = 'planlama'): Promise<YururlukKaydiCevabi> => {
    const c = await oku(ad, `${K}/yururluk-kayitlari/${id}`);
    assert.equal(c.statusCode, 200, c.body);
    return c.json<YururlukKaydiCevabi>();
  };
  const imzala = (ad: string, id: number, birim: KurulBirimi, ek: object = {}) => yaz(ad, `${K}/yururluk-kayitlari/${id}/imza`, { birim, karar: 'onay', ...ek });
  const reddet = async (id: number, ad = 'kalite', birim: KurulBirimi = 'kalite') => {
    const c = await imzala(ad, id, birim, { karar: 'ret', aciklama: 'ORN- ölçü tutmuyor' });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<YururlukKaydiCevabi>();
  };
  const kabul = (ad: string, id: number, gerekce = 'ORN- stok bitene kadar') => yaz(ad, `${K}/yururluk-kayitlari/${id}/kabul`, { gerekce });
  const gorevler = async (ad: string, id: number): Promise<string[]> =>
    (await oku(ad, `${K}/gorevlerim`)).json<GorevlerimCevabi>().gorevler.filter((g) => g.tur === 'yururluk' && g.id === id).map((g) => g.adim);
  const bildirimler = async (id: number): Promise<string[]> => (await o().sahip.sorgu<{ s: string }>(
    `SELECT replace(k.kullanici_adi, 'yr-', '') AS s FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id
      WHERE b.tur LIKE 'degisiklik-yonetimi.kurul-%' AND b.yol = $1 AND b.yapildi IS NULL ORDER BY 1`, [`${K}/degisiklikler/emirsiz/${id}`])).map((x) => x.s);
  const gunluk = async (parca: number) => (await o().vt.tx((db) => olaylar(db, { tur: 'kayitsiz_yururluk', ara: String(parca), sayfa: 1, sayfaBoyu: 50 } as Parameters<typeof olaylar>[1])))
    .satirlar.filter((s) => s.alanlar.malzemeId === String(parca));
  // Uyarır ile yürürlüğe girmiş, dört birimi bekleyen ikinci revizyon.
  async function bekleyen(ad = 'mudur'): Promise<{ parca: number; a: number; b: number; id: number }> {
    const { parca, a } = await rotaliParca();
    let b = 0;
    await ayarliyken('rota-operasyon', 'uyar', async () => { b = await rotaGir(parca, OPERASYON, a, { emirsizOnay: true }, ad); });
    return { parca, a, b, id: await tekKayit(parca) };
  }
  async function hepsiOnaylar(id: number): Promise<void> {
    for (const birim of KURUL_BIRIMLERI) assert.equal((await imzala(birim, id, birim)).statusCode, 200, birim);
  }

  /* ---------------- Talep ve emir ---------------- */

  async function talep(parcalar: number[], sinif: 'P2' | 'D1' | 'D2'): Promise<TalepCevabi> {
    const c = sinif === 'P2' ? { cizim: 'hayir', fff: null, proses: 'hayir', sure: 'hayir' } : { cizim: 'evet', fff: sinif === 'D1' ? 'evet' : 'hayir', proses: null, sure: null };
    let t = await komut<TalepCevabi>('sistem2', `${K}/talepler/ac`, { baslik: 'Deneme değişiklik', aciliyet: 'normal', malzemeIdleri: parcalar });
    t = await komut('sistem2', `${K}/talepler/${t.id}/siniflandir`, { sinif, aciliyet: 'normal', cevaplar: c, surum: t.surum });
    t = await komut('sistem2', `${K}/talepler/${t.id}/etki-analizi`, { maliyetEtkisi: 'yok', teslimatEtkisi: 'yok', surum: t.surum });
    for (const birim of KURUL_BIRIMLERI) t = await komut(birim, `${K}/talepler/${t.id}/ccb`, { birim, karar: 'onay' });
    return t;
  }
  async function emirYayinla(secim: { parca: number; rotaId?: number; cizimId?: number }[]): Promise<EmirCevabi> {
    const cizimli = secim.some((x) => x.cizimId !== undefined);
    const t = await talep(secim.map((x) => x.parca), cizimli ? 'D2' : 'P2');
    let e = await komut<EmirCevabi>('sistem2', `${K}/talepler/${t.id}/emir-ac`, { surum: t.surum });
    e = await komut('sistem2', `${K}/emirler/${e.id}/taslak-ac`, { surum: e.surum });
    for (const x of e.kalemler) {
      e = await komut('sistem2', `${K}/emirler/${e.id}/kalem-kaydet`, {
        kalemId: x.id, yeniCizimRevizyonuId: secim.find((y) => y.parca === x.malzeme.malzemeId)?.cizimId ?? null, yeniRotaRevizyonuId: secim.find((y) => y.parca === x.malzeme.malzemeId)?.rotaId ?? null, eskiYeniyeUyar: cizimli ? 'evet' : null, yeniEskiyeUyar: cizimli ? 'evet' : null, ozet: 'Deneme', surum: e.surum,
      });
    }
    e = await komut('sistem2', `${K}/emirler/${e.id}/yayina-gonder`, { surum: e.surum });
    return komut('planlama', `${K}/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: e.surum });
  }

  /* ---------------- Teknik resim ---------------- */

  async function resimYukle(): Promise<string> {
    const icerik = Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(900)]);
    const ozet = createHash('sha256').update(icerik).digest('hex');
    const c = await yaz('sistem', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    assert.equal(c.statusCode, 200, c.body);
    return ozet;
  }
  const resimler = (parca: number, c: { json: () => unknown }) => (c.json() as MalzemeBelgeleriCevabi).belgeler.filter((b) => b.tur === 'teknik-resim').sort((a, b) => a.id - b.id)[parca]!;
  async function resimEkle(parca: number, ek: object = {}): Promise<MalzemeBelgeleriCevabi['belgeler'][number]> {
    const c = await yaz('sistem', `/cizimler/malzemeler/${parca}/belge-ekle`, { ad: 'Deneme resim', tur: 'teknik-resim', ozet: await resimYukle(), dosyaAdi: 'a.pdf', ...ek });
    assert.equal(c.statusCode, 200, c.body);
    return resimler(0, c);
  }
  const resimRevizyonu = async (parca: number, b: { id: number; surum: number }, ek: object = {}) =>
    yaz('sistem', `/cizimler/malzemeler/${parca}/belgeler/${b.id}/revizyon-ekle`, { ozet: await resimYukle(), dosyaAdi: 'b.pdf', surum: b.surum, ...ek });

  before(async () => {
    ortam = await testVeritabaniKur('degisiklik_yururluk');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    await kisiAc('sistem', ['yonetici']);
    await kisiAc('sistem2', ['yonetici']);
    await kisiAc('proses', ['proses_muhendisi']);
    await kisiAc('mudur', ['mudur']);
    await kisiAc('kalite', ['kalite']);
    await kisiAc('kalite2', ['kalite']);
    await kisiAc('planlama', ['planlama_muduru']);
    await kisiAc('uretim', ['uretim_muduru']);
    await kisiAc('tasarim', ['tasarim']);
    await kisiAc('operator', []);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-YR-', 0) ON CONFLICT (onek) DO NOTHING");
    tipId = (await oku('proses', '/rota/secenekler')).json<SeceneklerCevabi>().operasyonTipleri.find((t) => t.kod === 'TRN')!.id;
    const merkez = (await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('YR-IM', 'Deneme merkez') RETURNING id"))!.id;
    const istasyon = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('YR-IS', 'Deneme istasyon', $1) RETURNING id", [merkez]))!.id;
    const makineAc = async (kod: string) => (await o().sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'Deneme makine', $2) RETURNING id", [kod, istasyon]))!.id;
    makine = await makineAc('YR-M1');
    makine2 = await makineAc('YR-M2');
    hammadde = await kartAc('hammadde');
  });
  after(async () => { await ortam?.kaldir(); });

  test('A28, A2, A33: kurulumda hiçbir revizyon durmaz ve sorulmaz; ilk revizyon kayıt açmaz, sonraki eski ve yeni değerleriyle kayda girer; görev ve bildirim yok', async () => {
    const { parca, a } = await rotaliParca();
    assert.deepEqual([await halleri(parca), (await gunluk(parca)).length], [[], 0], 'ilk rota sayılmaz');
    await rotaGir(parca, { ...SURE, kaynak: { tur: 'makine', id: makine2 } }, a);
    const id = await tekKayit(parca);
    const x = await kayit(id);
    assert.deepEqual([x.tur, x.hal, x.kip, x.eskiRevizyon, x.revizyon, x.onaySayisi, x.kurul, x.alan.kisiId], ['rota-operasyon', 'onay_istenmedi', 'gec', 'A', 'B', null, null, k('mudur').id]);
    assert.deepEqual(x.degisenler.satirlar.filter((s) => ['Tezgâh ya da yer', 'Birim süre'].includes(s.alan)).map((s) => [s.yer, s.alan, s.eski, s.yeni]).sort(),
      [['OP 10 Deneme adım', 'Birim süre', '2 dk', '3 dk'], ['OP 10 Deneme adım', 'Tezgâh ya da yer', 'YR-M1', 'YR-M2']]);
    assert.equal(x.degisenler.toplam, x.degisenler.satirlar.length);
    for (const ad of ['kalite', 'planlama', 'sistem']) assert.deepEqual(await gorevler(ad, id), [], ad);
    assert.deepEqual([await bildirimler(id), (await gunluk(parca)).map((s) => s.alanlar.kayit)], [[], [`YK-${id}`]]);
    const c = await imzala('kalite', id, 'kalite');
    assert.equal(c.statusCode, 409, c.body);
  });

  test('A1, A6, A7, A8, A9: Uyarır önce sorar ve hiçbir şey yazmaz; sürdürünce yürürlüğe girer, dört birim arkadan imzalar, revizyon beklemez', async () => {
    const { parca, a } = await rotaliParca();
    await ayarliyken('rota-operasyon', 'uyar', async () => {
      const t = await rotaHazirla(parca, OPERASYON, a);
      let c = await onayla(t);
      assert.equal(c.statusCode, 409, c.body);
      assert.deepEqual([c.json<{ kod: string }>().kod, uyari(c).kip, uyari(c).tur, uyari(c).malzemeler.map((m) => m.malzemeId)], ['ONAY_GEREKLI', 'uyar', 'rota-operasyon', [parca]]);
      assert.deepEqual([(await revizyon(t.id)).durum, (await revizyon(a)).durum, await halleri(parca), (await gunluk(parca)).length], ['onay_bekliyor', 'yururlukte', [], 0], 'vazgeçen hiçbir şey yazmamış olur');
      // Yürürlüğe alma ayrı komutken de aynı soru.
      c = await yaz('mudur', rota(t.id, 'onayla'), { surum: t.surum, yururlugeAl: false });
      const onayli = c.json<KomutCevabi>();
      c = await yaz('mudur', rota(t.id, 'yururluge-al'), { surum: onayli.surum });
      assert.deepEqual([c.statusCode, uyari(c).kip, (await revizyon(t.id)).durum], [409, 'uyar', 'onayli']);
      c = await yaz('mudur', rota(t.id, 'yururluge-al'), { surum: onayli.surum, emirsizOnay: true });
      assert.equal(c.statusCode, 200, c.body);
      assert.deepEqual([(await revizyon(t.id)).durum, (await revizyon(a)).durum], ['yururlukte', 'onayli']);
      const id = await tekKayit(parca);
      assert.deepEqual([(await kayit(id)).hal, (await kayit(id)).onaySayisi], ['bekliyor', 0]);
      assert.deepEqual(await bildirimler(id), ['kalite', 'kalite2', 'planlama', 'tasarim', 'uretim']);
      assert.equal((await gorevler('kalite', id)).length, 1);
      assert.deepEqual(await gorevler('mudur', id), []);
      await rolluyken('mudur', 'kalite', async () => {
        assert.equal((await imzala('mudur', id, 'kalite')).statusCode, 403, 'yürürlüğe alan imzalayamaz');
      });
      assert.equal((await imzala('operator', id, 'kalite')).statusCode, 403);
      await hepsiOnaylar(id);
      const x = await kayit(id);
      assert.deepEqual([x.hal, x.onaySayisi, x.kurul?.map((s) => s.hal), (await revizyon(t.id)).durum], ['onaylandi', 4, ['onayladi', 'onayladi', 'onayladi', 'onayladi'], 'yururlukte']);
      assert.deepEqual([await bildirimler(id), await gorevler('uretim', id)], [[], []]);
    });
  });

  test('A1, A24, A25: Durdurur yürürlüğe almaz; onay yazılır ve cevap ikisini ayırır; sürdürme işareti durduranı aşmaz; emir yayınlanınca girer', async () => {
    const { parca, a } = await rotaliParca();
    await ayarliyken('rota-operasyon', 'durdur', async () => {
      const t = await rotaHazirla(parca, OPERASYON, a);
      const c = await onayla(t, { emirsizOnay: true });
      assert.equal(c.statusCode, 200, c.body);
      const cevap = c.json<OnaylaCevabi>();
      assert.deepEqual([cevap.durum, cevap.yururlukEngeli?.kip, cevap.yururlukEngeli?.malzemeler.map((m) => m.malzemeId)], ['onayli', 'durdur', [parca]]);
      assert.deepEqual([(await revizyon(t.id)).durum, (await revizyon(a)).durum], ['onayli', 'yururlukte']);
      const d = await yaz('mudur', rota(t.id, 'yururluge-al'), { surum: cevap.surum, emirsizOnay: true });
      assert.deepEqual([d.statusCode, d.json<{ kod: string }>().kod, uyari(d).kip], [409, 'CAKISMA', 'durdur']);
      assert.match(d.json<{ mesaj: string }>().mesaj, /ORN-YR-.*Rota B.*değişiklik emrinde yok/);
      assert.deepEqual([await halleri(parca), (await gunluk(parca)).length], [[], 0]);
      // A2, A11: emre seçilmiş ama yayınlanmamış revizyon da durur; yayınlanınca ayara bakılmaz ve kayıt açılmaz.
      await emirYayinla([{ parca, rotaId: t.id }]);
      await komut('mudur', rota(t.id, 'yururluge-al'), { surum: cevap.surum });
      assert.deepEqual([(await revizyon(t.id)).durum, await halleri(parca), (await gunluk(parca)).length], ['yururlukte', [], 0]);
    });
  });

  test('A3, A5: yalnız süre değişen rota kendi ayarına, süreyle birlikte başka alan değişen operasyon ayarına bakar', async () => {
    await ayarliyken('rota-operasyon', 'durdur', async () => {
      const { parca, a } = await rotaliParca();
      const b = await rotaGir(parca, SURE, a);
      assert.deepEqual((await kayitlar(parca)).map((x) => [x.tur, x.hal]), [['rota-sure', 'onay_istenmedi']]);
      const t = await rotaHazirla(parca, { birimSureDk: 4, kaynak: { tur: 'makine', id: makine2 } }, b);
      assert.equal((await onayla(t)).json<OnaylaCevabi>().yururlukEngeli?.tur, 'rota-operasyon');
    });
    await ayarliyken('rota-sure', 'durdur', async () => {
      const { parca, a } = await rotaliParca();
      assert.equal((await onayla(await rotaHazirla(parca, SURE, a))).json<OnaylaCevabi>().yururlukEngeli?.tur, 'rota-sure');
    });
  });

  test('A22: karşılaştırma taslağın açıldığı revizyonla değil o an yürürlükteki revizyonla yapılır', async () => {
    const { parca, a } = await rotaliParca();
    const b = await rotaGir(parca, OPERASYON, a);
    // C yine A'dan açılır ve A'ya göre yalnız süreyi değiştirir; B'nin operasyonunu ise geri alır.
    await rotaGir(parca, SURE, a);
    assert.deepEqual((await kayitlar(parca)).map((x) => x.tur), ['rota-operasyon', 'rota-operasyon']);
    assert.equal((await revizyon(b)).durum, 'onayli');
  });

  test('A20, A21: daha önce yürürlükte olmuş revizyona dönüş Durdurur\'da da geçer ve günlüğe yazılır; kayıtlı revizyon yeniden girince ikinci kayıt açılmaz', async () => {
    const { parca, a, b, id } = await bekleyen();
    await ayarliyken('rota-operasyon', 'durdur', async () => {
      await komut('mudur', rota(a, 'yururluge-al'), { surum: (await revizyon(a)).surum });
      assert.deepEqual([(await revizyon(a)).durum, (await gunluk(parca)).map((s) => s.alanlar.neden ?? null).sort()], ['yururlukte', ['geri dönüş', null]]);
      assert.deepEqual([(await kayit(id)).hal, (await kayit(id)).malzemeler[0]?.yururlukte], ['bekliyor', false]);
      await komut('mudur', rota(b, 'yururluge-al'), { surum: (await revizyon(b)).surum });
      assert.deepEqual([await halleri(parca), (await kayit(id)).malzemeler[0]?.yururlukte], [['bekliyor'], true]);
    });
  });

  test('A10, A32: art arda iki revizyon iki açık kayıt; yerine yenisi girmiş kayıt reddedilirse iş açılmaz, gerekçe kayıtta kalır', async () => {
    const { parca, b, id } = await bekleyen();
    await ayarliyken('rota-operasyon', 'uyar', async () => { await rotaGir(parca, { ad: 'Deneme üçüncü adım' }, b, { emirsizOnay: true }); });
    assert.deepEqual(await halleri(parca), ['bekliyor', 'bekliyor']);
    const x = await reddet(id);
    assert.deepEqual([x.hal, x.kurul?.find((s) => s.birim === 'kalite')?.imza?.aciklama], ['yerine_gecti', 'ORN- ölçü tutmuyor']);
    assert.deepEqual([await gorevler('planlama', id), await halleri(parca)], [[], ['yerine_gecti', 'bekliyor']]);
  });

  test('A11, A30: reddedilen revizyon yürürlükte kalır ve işi yayınlama yetkilisinindir; gerekçeyle kabul edilince kapanır', async () => {
    const { parca, b, id } = await bekleyen();
    assert.equal((await imzala('kalite', id, 'kalite', { karar: 'ret' })).statusCode, 400, 'ret gerekçe ister');
    assert.equal((await kabul('planlama', id)).statusCode, 409, 'reddedilmemiş kayıt kabul edilmez');
    await reddet(id);
    assert.deepEqual([(await revizyon(b)).durum, await halleri(parca), await bildirimler(id)], ['yururlukte', ['reddedildi'], []]);
    assert.equal((await imzala('uretim', id, 'uretim')).statusCode, 409, 'retten sonra imza yok');
    assert.deepEqual([(await gorevler('planlama', id)).length, await gorevler('sistem', id), await gorevler('kalite', id)], [1, [], []]);
    assert.deepEqual([(await kayit(id, 'planlama')).kabulEdebilir, (await kayit(id, 'kalite')).kabulEdebilir, (await kayit(id, 'kalite')).kabulEngeli], [true, false, null]);
    assert.equal((await kabul('kalite', id)).statusCode, 403);
    assert.equal((await kabul('planlama', id, '   ')).statusCode, 400);
    const c = await kabul('planlama', id);
    assert.equal(c.statusCode, 200, c.body);
    const x = c.json<YururlukKaydiCevabi>();
    assert.deepEqual([x.hal, x.kabul?.kisiId, x.kabul?.gerekce, x.kurul?.find((s) => s.birim === 'kalite')?.hal], ['kabul_edildi', k('planlama').id, 'ORN- stok bitene kadar', 'reddetti']);
    assert.deepEqual(await gorevler('planlama', id), []);
    assert.equal((await kabul('sistem', id)).statusCode, 409);
  });

  test('A35, A36: yayınlama yetkisi tek kişide ve o kişi yürürlüğe almış ya da reddetmişse iş sistem yöneticisinindir; ekran çıkış yolunu alır', async () => {
    await rolluyken('planlama', 'mudur', async () => {
      const { id } = await bekleyen('planlama');
      await reddet(id);
      assert.deepEqual([await gorevler('planlama', id), (await gorevler('sistem', id)).length], [[], 1]);
      const x = await kayit(id, 'planlama');
      assert.equal(x.kabulEdebilir, false);
      assert.match(x.kabulEngeli ?? '', /yürürlüğe alan kişi.*Yeni bir revizyonla düzeltin ya da başka bir yönetici/);
      assert.equal((await kabul('planlama', id)).statusCode, 403);
      assert.equal((await kabul('sistem', id)).statusCode, 200);
    });
    const { id } = await bekleyen();
    await reddet(id, 'planlama', 'planlama');
    assert.deepEqual([await gorevler('planlama', id), (await gorevler('sistem', id)).length], [[], 1]);
    assert.match((await kayit(id, 'planlama')).kabulEngeli ?? '', /Reddeden kişi/);
    assert.equal((await kabul('planlama', id)).statusCode, 403);
    // Reddeden kişi yöneticiyse öteki yönetici kabul eder.
    const ikinci = await bekleyen();
    await rolluyken('sistem', 'kalite', async () => { await reddet(ikinci.id, 'sistem'); });
    assert.equal((await kabul('sistem', ikinci.id)).statusCode, 403);
    assert.deepEqual([(await gorevler('planlama', ikinci.id)).length, await gorevler('sistem2', ikinci.id)], [1, []]);
    assert.equal((await kabul('sistem2', ikinci.id)).statusCode, 200);
  });

  test('A31, A37, A38: reddedilenin yerine yeni revizyon girince ya da öncekine dönülünce iş kapanır; reddedilen yeniden alınırsa iş geri gelir', async () => {
    const { parca, a, b, id } = await bekleyen();
    await reddet(id);
    await komut('mudur', rota(a, 'yururluge-al'), { surum: (await revizyon(a)).surum });
    assert.deepEqual([(await kayit(id)).hal, await gorevler('planlama', id)], ['yerine_gecti', []]);
    await komut('mudur', rota(b, 'yururluge-al'), { surum: (await revizyon(b)).surum });
    assert.deepEqual([(await kayit(id)).hal, (await gorevler('planlama', id)).length], ['reddedildi', 1]);
    await rotaGir(parca, { ad: 'Deneme düzeltilmiş adım' }, b);
    assert.deepEqual(await halleri(parca), ['yerine_gecti', 'onay_istenmedi']);
    assert.equal((await kabul('planlama', id)).statusCode, 409);
  });

  test('A23, A39: revizyon sonradan emirle yayınlanınca bekleyen, reddedilen ve onay istenmeyen kayıt emirle onaylanır; kabul edilmiş karar değişmez, emre bağlanır', async () => {
    const bekler = await bekleyen();
    const e1 = await emirYayinla([{ parca: bekler.parca, rotaId: bekler.b }]);
    let x = await kayit(bekler.id);
    assert.deepEqual([x.hal, x.emir?.id, await bildirimler(bekler.id), await gorevler('kalite', bekler.id)], ['emirle_onaylandi', e1.id, [], []]);

    const ret = await bekleyen();
    await reddet(ret.id);
    const e2 = await emirYayinla([{ parca: ret.parca, rotaId: ret.b }]);
    x = await kayit(ret.id);
    assert.deepEqual([x.hal, x.emir?.id, x.kurul?.find((s) => s.hal === 'reddetti')?.imza?.aciklama, await gorevler('planlama', ret.id)], ['emirle_onaylandi', e2.id, 'ORN- ölçü tutmuyor', []]);

    const { parca, a } = await rotaliParca();
    const b = await rotaGir(parca, OPERASYON, a);
    await emirYayinla([{ parca, rotaId: b }]);
    assert.deepEqual(await halleri(parca), ['emirle_onaylandi']);

    const kabulEdilen = await bekleyen();
    await reddet(kabulEdilen.id);
    assert.equal((await kabul('planlama', kabulEdilen.id)).statusCode, 200);
    const e4 = await emirYayinla([{ parca: kabulEdilen.parca, rotaId: kabulEdilen.b }]);
    x = await kayit(kabulEdilen.id);
    assert.deepEqual([x.hal, x.emir?.id, x.kabul?.gerekce], ['kabul_edildi', e4.id, 'ORN- stok bitene kadar']);
  });

  test('A12: müşteri onayı bekleyen talep ayarı değiştirmez; kayıtta, soruda ve üretim emrinde her talep ayrı görünür, onay gelince yalnız o düşer', async () => {
    const { parca, a } = await rotaliParca();
    const baska = await rotaliParca();
    const t1 = await talep([parca], 'D1');
    const t2 = await talep([parca], 'D1');
    assert.deepEqual([t1.durum, t2.durum], ['musteri_onayi_bekliyor', 'musteri_onayi_bekliyor']);
    let b = 0;
    await ayarliyken('rota-operasyon', 'uyar', async () => {
      const t = await rotaHazirla(parca, OPERASYON, a);
      assert.deepEqual(uyari(await onayla(t)).musteriOnayi.map((x) => x.id), [t1.id, t2.id]);
      assert.equal((await onayla(t, { emirsizOnay: true })).statusCode, 200);
      b = t.id;
    });
    const id = await tekKayit(parca);
    const emirSatiri = () => o().vt.tx((db) => musteriOnayiBekleyenRevizyonlar(db, parca));
    assert.deepEqual((await kayit(id)).musteriOnayi, [{ id: t1.id, no: t1.no }, { id: t2.id, no: t2.no }]);
    const SATIRLAR = [{ talepNo: t1.no, ad: 'Rota B' }, { talepNo: t2.no, ad: 'Rota B' }];
    assert.deepEqual(await emirSatiri(), SATIRLAR);
    const emir = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, malzeme_no, acan_id) VALUES ('ORN-YR-1', 'ORN', 'Deneme parça', 10, $1, $2) RETURNING id", [parca, k('sistem').id],
    ))!.id;
    const emirdeki = async () => (await oku('sistem', `/uretim-emirleri/${emir}`)).json<EmirAyrintiCevabi>().musteriOnayiBekleyen;
    assert.deepEqual(await emirdeki(), SATIRLAR);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [emir]);
    assert.deepEqual(await emirdeki(), [], 'iptal edilen emirde satır kalmaz');
    await komut('sistem', `${K}/talepler/${t1.id}/musteri-onayi`, { referans: 'ORN-ONAY-1', surum: t1.surum });
    assert.deepEqual([(await kayit(id)).musteriOnayi, (await emirSatiri()).map((x) => x.talepNo)], [[{ id: t2.id, no: t2.no }], [t2.no]]);
    // Yürürlükten inen revizyon emirde görünmez; talebi olmayan parçada satır yoktur.
    await komut('mudur', rota(a, 'yururluge-al'), { surum: (await revizyon(a)).surum });
    assert.deepEqual([await emirSatiri(), (await revizyon(b)).durum], [[], 'onayli']);
    await rotaGir(baska.parca, OPERASYON, baska.a);
    assert.deepEqual((await kayit(await tekKayit(baska.parca))).musteriOnayi, []);
  });

  test('A14: ayarı yalnız ayar yetkisi olan değiştirir; üç seçenek dışında değer girmez', async () => {
    const degistir = (ad: string, deger: string) => yaz(ad, '/ayarlar/degisiklik-yonetimi.yururluk-teknik-resim/degistir', { deger, beklenen: 'gec' });
    for (const ad of ['planlama', 'kalite', 'tasarim', 'operator']) assert.equal((await degistir(ad, 'durdur')).statusCode, 403, ad);
    assert.equal((await degistir('sistem', 'baska')).statusCode, 400);
    const c = await degistir('sistem', 'gec');
    assert.equal(c.statusCode, 200, c.body);
  });

  test('A13, A29: ayar geriye işlemez; Geçer\'le girene sonradan onay istenmez, bekleyen onay Durdurur\'da ve Geçer\'de açık kalır', async () => {
    const gecen = await rotaliParca();
    await rotaGir(gecen.parca, OPERASYON, gecen.a);
    const { b, id } = await bekleyen();
    await ayarliyken('rota-operasyon', 'uyar', async () => {
      assert.deepEqual([await halleri(gecen.parca), await gorevler('kalite', await tekKayit(gecen.parca))], [['onay_istenmedi'], []]);
    });
    await ayarliyken('rota-operasyon', 'durdur', async () => {
      assert.deepEqual([(await kayit(id)).hal, (await revizyon(b)).durum, (await gorevler('kalite', id)).length], ['bekliyor', 'yururlukte', 1]);
    });
    assert.deepEqual([(await kayit(id)).hal, (await imzala('kalite', id, 'kalite')).statusCode], ['bekliyor', 200]);
  });

  test('A26, A34: aynı sürdürme iki kez gelse tek yürürlük ve tek kayıt; son iki imza aynı anda gelse kayıt bir kez kapanır; dördüncü onayla ret çakışınca biri geçer', async () => {
    const { parca, a } = await rotaliParca();
    await ayarliyken('rota-operasyon', 'uyar', async () => {
      const t = await rotaHazirla(parca, OPERASYON, a);
      const c = await Promise.all([onayla(t, { emirsizOnay: true }), onayla(t, { emirsizOnay: true })]);
      assert.deepEqual(c.map((x) => x.statusCode).sort(), [200, 409]);
    });
    const id = await tekKayit(parca);
    for (const birim of ['kalite', 'planlama'] as const) await imzala(birim, id, birim);
    const son = await Promise.all((['uretim', 'tasarim'] as const).map((birim) => imzala(birim, id, birim)));
    assert.deepEqual([son.map((x) => x.statusCode), (await kayit(id)).hal, (await kayit(id)).onaySayisi], [[200, 200], 'onaylandi', 4]);

    const y = await bekleyen();
    for (const birim of ['planlama', 'uretim', 'tasarim'] as const) await imzala(birim, y.id, birim);
    const ayni = await Promise.all([imzala('kalite', y.id, 'kalite'), imzala('kalite2', y.id, 'kalite', { karar: 'ret', aciklama: 'ORN- hayır' })]);
    assert.deepEqual(ayni.map((x) => x.statusCode).sort(), [200, 409]);
    assert.equal((await kayit(y.id)).hal, ayni[0].statusCode === 200 ? 'onaylandi' : 'reddedildi');
  });

  test('B7: gerekçeli kabul ile yeni revizyonun yürürlüğe girmesi aynı anda gelince iş bir kez kapanır', async () => {
    const { parca, b, id } = await bekleyen();
    await reddet(id);
    const t = await rotaHazirla(parca, { ad: 'Deneme düzeltilmiş adım' }, b);
    const [kabulCevabi, giris] = await Promise.all([kabul('planlama', id), onayla(t)]);
    assert.equal(giris.statusCode, 200, giris.body);
    assert.deepEqual([(await kayit(id)).hal, await gorevler('planlama', id)], [kabulCevabi.statusCode === 200 ? 'kabul_edildi' : 'yerine_gecti', []]);
    assert.ok([200, 409].includes(kabulCevabi.statusCode), kabulCevabi.body);
  });

  // İlk işlem açıkken ikincisi kilitte bekler; kilide girmezse hemen biter.
  async function acikken<T>(ilk: (db: Db) => Promise<unknown>, ikinci: () => Promise<T>): Promise<T> {
    let is: Promise<T> | undefined;
    await o().vt.tx(async (db) => {
      await ilk(db);
      let bitti = false;
      is = ikinci().finally(() => { bitti = true; });
      const bekliyor = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted'))!.n > 0;
      while (!bitti && !(await bekliyor())) await new Promise((r) => { setTimeout(r, 10); });
    });
    return is!;
  }
  const RET: CcbGovdesi = { birim: 'kalite', karar: 'ret', aciklama: 'ORN- ölçü tutmuyor' };

  test('A32: ret yazılırken yeni revizyon yürürlüğe girerse iki sırada da iş açık kalmaz', async () => {
    const once = await bekleyen();
    const t = await rotaHazirla(once.parca, { ad: 'Deneme düzeltilmiş adım' }, once.b);
    const kalite = { id: k('kalite').id, ad: 'Deneme kalite', islemler: ['degisiklik-yonetimi.ccb-karar'], sistemYoneticisi: false } as unknown as Kullanici;
    const giris = await acikken((db) => yururlukImzasi(db, kalite, once.id, RET), () => onayla(t).then((c) => c));
    assert.equal(giris.statusCode, 200, giris.body);
    assert.deepEqual([(await kayit(once.id)).hal, await gorevler('planlama', once.id)], ['yerine_gecti', []]);

    // Revizyon önce iner, ret sonra gelir: resim arşive alınırken yazılan ret.
    const parca = await kartAc();
    const resim = await resimEkle(parca);
    let yeni = resim;
    await ayarliyken('teknik-resim', 'uyar', async () => { yeni = resimler(0, await resimRevizyonu(parca, resim, { emirsizOnay: true })); });
    const id = await tekKayit(parca);
    const ret = await acikken(
      (db) => cizimYururluguDegisti(db, { revizyonId: yeni.revizyonlar[0]!.id, malzemeIdleri: [parca], yururlukte: false }), () => imzala('kalite', id, 'kalite', RET).then((c) => c));
    assert.equal(ret.statusCode, 200, ret.body);
    assert.deepEqual([(await kayit(id)).hal, await gorevler('planlama', id)], ['yerine_gecti', []]);
  });

  test('A15: resmi parçadan kaldırmak ya da arşive almak ayarı aşmaz; hiç yayına girmemiş taslak iz bırakmaz', async () => {
    const belge = async (id: number) => (await oku('sistem', `/cizimler/${id}`)).json<{ surum: number }>();
    const komutla = async (id: number, ad: string, ek: object = {}) => {
      const c = await yaz('sistem', `/cizimler/${id}/${ad}`, { surum: (await belge(id)).surum, ...ek });
      assert.equal(c.statusCode, 200, c.body);
    };
    const kaldir = (id: number, parca: number) => komutla(id, 'bag-kaldir', { hedefModul: 'malzemeler', hedefId: parca });
    for (const indir of [kaldir, (id: number) => komutla(id, 'arsivle')]) {
      const parca = await kartAc();
      const eski = await resimEkle(parca);
      await indir(eski.id, parca);
      const ekle = async (ek: object = {}) => yaz('sistem', `/cizimler/malzemeler/${parca}/belge-ekle`, { ad: 'Deneme yeni resim', tur: 'teknik-resim', ozet: await resimYukle(), dosyaAdi: 'd.pdf', ...ek });
      await ayarliyken('teknik-resim', 'uyar', async () => { assert.deepEqual([(await ekle()).statusCode, await halleri(parca)], [409, []]); });
      await ayarliyken('teknik-resim', 'durdur', async () => {
        const c = await ekle();
        assert.equal(c.statusCode, 200, c.body);
        assert.deepEqual([(c.json() as MalzemeBelgeleriCevabi).belgeler.find((b) => b.id !== eski.id)?.revizyonlar.map((r) => r.durum), await halleri(parca)], [['taslak'], []]);
      });
      assert.equal((await ekle()).statusCode, 200);
      assert.deepEqual(await halleri(parca), ['onay_istenmedi'], 'Geçer kaydını tutar');
    }

    // Kaldırılan resmin kendisi geri bağlanınca dönüştür: Durdurur'da da geçer, günlüğe yazılır.
    const donen = await kartAc();
    const resim = await resimEkle(donen);
    await kaldir(resim.id, donen);
    await ayarliyken('teknik-resim', 'durdur', async () => { await komutla(resim.id, 'bag-ekle', { hedefModul: 'malzemeler', hedefId: donen }); });
    assert.deepEqual([await halleri(donen), (await gunluk(donen)).map((x) => x.alanlar.neden)], [[], ['geri dönüş']]);

    // Yayına hiç girmemiş taslağı kaldırılan parçada sonraki resim yine ilktir.
    const bos = await kartAc();
    const taslak = await komut<{ id: number }>('sistem', '/cizimler', { ad: 'Deneme taslak', tur: 'teknik-resim', ozet: await resimYukle(), dosyaAdi: 'e.pdf' });
    await komutla(taslak.id, 'bag-ekle', { hedefModul: 'malzemeler', hedefId: bos });
    await kaldir(taslak.id, bos);
    await ayarliyken('teknik-resim', 'durdur', async () => { assert.equal((await resimEkle(bos)).revizyonlar[0]?.durum, 'yayinda'); });
    assert.deepEqual(await halleri(bos), []);

    // Yanlış açılmış kart, kaldırılan resmin izine rağmen iptal edilir.
    const yanlis = await kartAc();
    await kaldir((await resimEkle(yanlis)).id, yanlis);
    const kimlik = (await o().sahip.tek<{ kimlik: string }>('SELECT kimlik FROM malzeme_katalog_karti WHERE no = $1', [yanlis]))!.kimlik;
    const iptal = await yaz('sistem', `/malzeme-katalogu-kartlari/${kimlik}/iptal`, {});
    assert.equal(iptal.statusCode, 200, iptal.body);
  });

  test('A15, A17: teknik resimde aynı ayar; karttan ekleme Durdurur\'da taslak bırakır, Uyarır\'da sorar; yayındaki resmi bağlamak da yürürlüktür', async () => {
    const parca = await kartAc();
    let b = await resimEkle(parca);
    assert.deepEqual([b.revizyonlar.map((r) => r.durum), await halleri(parca)], [['yayinda'], []], 'ilk resim sayılmaz');
    let c = await resimRevizyonu(parca, b);
    b = resimler(0, c);
    assert.deepEqual([b.revizyonlar.map((r) => r.durum), await halleri(parca)], [['yayinda', 'eski'], ['onay_istenmedi']]);
    const ilk = await kayit(await tekKayit(parca));
    assert.deepEqual([ilk.tur, ilk.degisenler.satirlar], ['teknik-resim', [{ yer: null, alan: 'Teknik resim', eski: `Revizyon ${ilk.eskiRevizyon}`, yeni: `Revizyon ${ilk.revizyon}` }]]);

    await ayarliyken('teknik-resim', 'durdur', async () => {
      c = await resimRevizyonu(parca, b);
      assert.equal(c.statusCode, 200, c.body);
      b = resimler(0, c);
      assert.deepEqual(b.revizyonlar.map((r) => r.durum), ['taslak', 'yayinda', 'eski']);
    });
    // Taslak kendi sayfasından yayınlanırken sorulur, sürdürülünce kayda girer.
    await ayarliyken('teknik-resim', 'uyar', async () => {
      const yayinla = (ek: object = {}) => yaz('sistem', `/cizimler/${b.id}/revizyonlar/${b.revizyonlar[0]!.id}/yayinla`, { surum: b.surum, ...ek });
      const soru = await yayinla();
      assert.deepEqual([soru.statusCode, uyari(soru).kip, uyari(soru).tur], [409, 'uyar', 'teknik-resim']);
      const tamam = await yayinla({ emirsizOnay: true });
      assert.equal(tamam.statusCode, 200, tamam.body);
      assert.deepEqual(await halleri(parca), ['onay_istenmedi', 'bekliyor']);
      const guncel = resimler(0, await oku('sistem', `/cizimler/malzemeler/${parca}/belgeler`));
      c = await resimRevizyonu(parca, guncel);
      assert.deepEqual([c.statusCode, uyari(c).kip], [409, 'uyar'], 'karttan ekleme de sormadan yürürlüğe almaz');
    });

    // Kart açılışında dosyalar arka arkaya gider, soracak ekran yoktur: ikinci resim taslak kalır, revizyon notu ve aynı antetli yükleme kayıtta ayrılır.
    const acilis = await kartAc();
    const birinci = await resimEkle(acilis, { antetRev: '00', acilis: true });
    assert.equal(birinci.revizyonlar[0]?.durum, 'yayinda');
    await ayarliyken('teknik-resim', 'uyar', async () => {
      const cevap = await yaz('sistem', `/cizimler/malzemeler/${acilis}/belge-ekle`, { ad: 'Deneme ikinci', tur: 'teknik-resim', ozet: await resimYukle(), dosyaAdi: 'c.pdf', acilis: true });
      assert.equal(cevap.statusCode, 200, cevap.body);
      const ikinciResim = (cevap.json() as { belgeler: { id: number; revizyonlar: { durum: string }[] }[] }).belgeler.find((x) => x.id !== birinci.id);
      assert.deepEqual([ikinciResim?.revizyonlar.map((r) => r.durum), await halleri(acilis)], [['taslak'], []]);
    });
    assert.equal((await resimRevizyonu(acilis, birinci, { antetRev: '00', not: 'Deneme notu' })).statusCode, 200);
    assert.deepEqual((await kayit(await tekKayit(acilis))).degisenler.satirlar, [
      { yer: null, alan: 'Teknik resim', eski: 'Revizyon 00 (yükleme A)', yeni: 'Revizyon 00 (yükleme B)' },
      { yer: null, alan: 'Revizyon notu', eski: null, yeni: 'Deneme notu' },
    ]);

    // Kendiliğinden yazılan kayıt, yanlış açılmış kartın iptalini engellemez.
    const kimlik = (await o().sahip.tek<{ kimlik: string }>('SELECT kimlik FROM malzeme_katalog_karti WHERE no = $1', [acilis]))!.kimlik;
    const iptal = await yaz('sistem', `/malzeme-katalogu-kartlari/${kimlik}/iptal`, {});
    assert.equal(iptal.statusCode, 200, iptal.body);

    // Bağlama: resmi olan parçaya başka parçanın yayındaki resmi.
    const [ikinci, ucuncu] = [await kartAc(), await kartAc()];
    const kaynak = await resimEkle(ikinci);
    await resimEkle(ucuncu);
    const bagla = async (ek: object = {}) => yaz('sistem', `/cizimler/${kaynak.id}/bag-ekle`, { hedefModul: 'malzemeler', hedefId: ucuncu, surum: kaynak.surum, ...ek });
    await ayarliyken('teknik-resim', 'durdur', async () => {
      c = await bagla({ emirsizOnay: true });
      assert.deepEqual([c.statusCode, uyari(c).malzemeler.map((m) => m.malzemeId)], [409, [ucuncu]]);
    });
    await ayarliyken('teknik-resim', 'uyar', async () => {
      assert.equal(uyari(await bagla()).kip, 'uyar');
      assert.equal((await bagla({ emirsizOnay: true })).statusCode, 200);
      assert.deepEqual([await halleri(ucuncu), await halleri(ikinci)], [['bekliyor'], []]);
    });
    // Bağı kaldırılıp yeniden kurulan resmin kaydı vardır: Durdurur'da da sorulmaz, ikinci kayıt açılmaz.
    await ayarliyken('teknik-resim', 'durdur', async () => {
      const surum = async () => (await oku('sistem', `/cizimler/${kaynak.id}`)).json<{ surum: number }>().surum;
      const kaldir = await yaz('sistem', `/cizimler/${kaynak.id}/bag-kaldir`, { hedefModul: 'malzemeler', hedefId: ucuncu, surum: await surum() });
      assert.equal(kaldir.statusCode, 200, kaldir.body);
      const yeniden = await bagla({ surum: await surum() });
      assert.deepEqual([yeniden.statusCode, await halleri(ucuncu)], [200, ['bekliyor']], yeniden.body);
    });
  });

  test('A27, A40: iki parçalı resim tek kayıt açar; reddedilen kayıt bir parçada yerine yenisi girse de öteki parça için açık kalır', async () => {
    const [p1, p2] = [await kartAc(), await kartAc()];
    let b = await resimEkle(p1);
    const bag = await yaz('sistem', `/cizimler/${b.id}/bag-ekle`, { hedefModul: 'malzemeler', hedefId: p2, surum: b.surum });
    assert.equal(bag.statusCode, 200, bag.body);
    b = resimler(0, await oku('sistem', `/cizimler/malzemeler/${p1}/belgeler`));
    await ayarliyken('teknik-resim', 'uyar', async () => {
      assert.deepEqual(uyari(await resimRevizyonu(p1, b)).malzemeler.map((m) => m.malzemeId).sort((x, y) => x - y), [p1, p2]);
      assert.equal((await resimRevizyonu(p1, b, { emirsizOnay: true })).statusCode, 200);
    });
    const id = await tekKayit(p1);
    assert.equal(await tekKayit(p2), id);
    await reddet(id);
    assert.deepEqual((await kayit(id)).malzemeler.map((m) => m.yururlukte), [true, true]);
    const belge = async () => (await oku('sistem', `/cizimler/${b.id}`)).json<{ surum: number }>();
    const belgeKomutu = async (ad: string, ek: object = {}) => {
      const c = await yaz('sistem', `/cizimler/${b.id}/${ad}`, { surum: (await belge()).surum, ...ek });
      assert.equal(c.statusCode, 200, c.body);
    };
    // Arşivdeki resim hiçbir parçada yürürlükte değildir; arşivden çıkınca reddedilen iş geri gelir.
    await belgeKomutu('arsivle');
    assert.deepEqual([(await kayit(id)).hal, await gorevler('planlama', id)], ['yerine_gecti', []]);
    await belgeKomutu('arsivden-cikar');
    assert.equal((await kayit(id)).hal, 'reddedildi');
    // p1'den resim kaldırılır: p2'de reddedilen resim sürüyor.
    await belgeKomutu('bag-kaldir', { hedefModul: 'malzemeler', hedefId: p1 });
    const x = await kayit(id);
    assert.deepEqual([x.hal, x.malzemeler.filter((m) => m.yururlukte).map((m) => m.malzemeId)], ['reddedildi', [p2]]);
    const gorev = (await oku('planlama', `${K}/gorevlerim`)).json<GorevlerimCevabi>().gorevler.find((g) => g.tur === 'yururluk' && g.id === id);
    const kod = (malzemeId: number): string => x.malzemeler.find((m) => m.malzemeId === malzemeId)?.kod ?? '';
    assert.ok(gorev?.baslik.includes(kod(p2)) && !gorev.baslik.includes(kod(p1)), gorev?.baslik);
    // Yeniden bağlanınca aynı kayıt o parçada da yürürlüğe döner.
    await belgeKomutu('bag-ekle', { hedefModul: 'malzemeler', hedefId: p1 });
    assert.deepEqual([await tekKayit(p1), (await kayit(id)).malzemeler.map((m) => m.yururlukte)], [id, [true, true]]);
    b = resimler(0, await oku('sistem', `/cizimler/malzemeler/${p1}/belgeler`));
    assert.equal((await resimRevizyonu(p1, b)).statusCode, 200);
    assert.deepEqual([(await kayit(id)).hal, await gorevler('planlama', id)], ['yerine_gecti', []]);
  });

  // İki parçaya bağlı, yayında resmi ve taslak yeni revizyonu olan belge.
  async function ikiParcaliTaslak(): Promise<{ p1: number; p2: number; belge: number; taslak: number; surum: () => Promise<number> }> {
    const [p1, p2] = [await kartAc(), await kartAc()];
    let b = await resimEkle(p1);
    const bag = await yaz('sistem', `/cizimler/${b.id}/bag-ekle`, { hedefModul: 'malzemeler', hedefId: p2, surum: b.surum });
    assert.equal(bag.statusCode, 200, bag.body);
    const surum = async () => (await oku('sistem', `/cizimler/${b.id}`)).json<{ surum: number }>().surum;
    await ayarliyken('teknik-resim', 'durdur', async () => { b = resimler(0, await resimRevizyonu(p1, { id: b.id, surum: await surum() })); });
    assert.equal(b.revizyonlar[0]?.durum, 'taslak');
    return { p1, p2, belge: b.id, taslak: b.revizyonlar[0]!.id, surum };
  }

  test('A16: resim iki parçaya bağlı, yayına alınmış emirde biri var: eksik parça için ayara bakılır, ileti ve kayıt yalnız onu taşır', async () => {
    const x = await ikiParcaliTaslak();
    await emirYayinla([{ parca: x.p1, cizimId: x.taslak }]);
    const yayinla = async (ek: object = {}) => yaz('sistem', `/cizimler/${x.belge}/revizyonlar/${x.taslak}/yayinla`, { surum: await x.surum(), ...ek });
    await ayarliyken('teknik-resim', 'durdur', async () => {
      const c = await yayinla({ emirsizOnay: true });
      assert.deepEqual([c.statusCode, uyari(c).kip, uyari(c).malzemeler.map((m) => m.malzemeId)], [409, 'durdur', [x.p2]]);
      assert.ok(c.json<{ mesaj: string }>().mesaj.includes(uyari(c).malzemeler[0]!.kod!), 'ileti eksik parçayı adıyla söyler');
    });
    assert.equal((await yayinla()).statusCode, 200);
    assert.deepEqual([await halleri(x.p1), await halleri(x.p2)], [[], ['onay_istenmedi']]);
  });

  test('A23: iki parçalı kayıt, emir parçaların yalnız birini yayına alınca kapanmaz; öteki de alınınca emirle onaylanır', async () => {
    const x = await ikiParcaliTaslak();
    await ayarliyken('teknik-resim', 'uyar', async () => {
      const c = await yaz('sistem', `/cizimler/${x.belge}/revizyonlar/${x.taslak}/yayinla`, { surum: await x.surum(), emirsizOnay: true });
      assert.equal(c.statusCode, 200, c.body);
    });
    const id = await tekKayit(x.p1);
    await emirYayinla([{ parca: x.p1, cizimId: x.taslak }]);
    assert.deepEqual([(await kayit(id)).hal, (await gorevler('kalite', id)).length], ['bekliyor', 1]);
    await emirYayinla([{ parca: x.p2, cizimId: x.taslak }]);
    assert.deepEqual([(await kayit(id)).hal, await gorevler('kalite', id)], ['emirle_onaylandi', []]);
  });

  test('A39: dört onayla kapanmış kayıt sonradan emirle yayınlanınca hâli değişmez, emre bağlanır', async () => {
    const { parca, b, id } = await bekleyen();
    await hepsiOnaylar(id);
    const e = await emirYayinla([{ parca, rotaId: b }]);
    const x = await kayit(id);
    assert.deepEqual([x.hal, x.emir?.id], ['onaylandi', e.id]);
  });

  test('A15, A17: karttan ikinci resim eklemek ve önerilen resmi bağlamak Uyarır\'da sorar, sürdürülünce girer; öneri Durdurur\'da durur', async () => {
    const parca = await kartAc();
    await resimEkle(parca);
    await ayarliyken('teknik-resim', 'uyar', async () => {
      const ekle = async (ek: object = {}) => yaz('sistem', `/cizimler/malzemeler/${parca}/belge-ekle`, { ad: 'Deneme ikinci', tur: 'teknik-resim', ozet: await resimYukle(), dosyaAdi: 'c.pdf', ...ek });
      assert.deepEqual([uyari(await ekle()).kip, await halleri(parca)], ['uyar', []]);
      const c = await ekle({ emirsizOnay: true });
      assert.deepEqual([c.statusCode, resimler(1, c).revizyonlar[0]?.durum, await halleri(parca)], [200, 'yayinda', ['bekliyor']]);
    });
    const [kaynak, hedef] = [await kartAc(), await kartAc()];
    const belge = await resimEkle(kaynak, { resimNo: 'ORN-RES-77' });
    await resimEkle(hedef);
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{g}', '{"resim":"ORN-RES-77"}') WHERE no = $1`, [hedef]);
    const bagla = (ek: object = {}) => yaz('sistem', `/cizimler/malzemeler/${hedef}/belgeler/${belge.id}/bagla`, { surum: belge.surum, ...ek });
    await ayarliyken('teknik-resim', 'durdur', async () => { const c = await bagla({ emirsizOnay: true }); assert.deepEqual([c.statusCode, uyari(c).kip], [409, 'durdur'], c.body); });
    await ayarliyken('teknik-resim', 'uyar', async () => {
      const c = await bagla();
      assert.deepEqual([c.statusCode, uyari(c).kip, await halleri(hedef)], [409, 'uyar', []], c.body);
      assert.equal((await bagla({ emirsizOnay: true })).statusCode, 200);
      const x = await kayit(await tekKayit(hedef));
      assert.deepEqual([x.hal, x.eskiRevizyon, x.degisenler.satirlar[0]?.eski], ['bekliyor', null, 'Yok']);
    });
  });

  test('A2: Standart olmayan rota ayara bakılmadan yürürlüğe girer, kayıt açmaz', async () => {
    const { parca } = await rotaliParca();
    const l = await komut<{ rotalar: { id: number; standart: boolean }[] }>('proses', `/rota/urunler/${parca}/rotalar`, { emirTuru: 'numune' });
    const rotaId = l.rotalar.find((r) => !r.standart)!.id;
    await ayarliyken('rota-operasyon', 'durdur', async () => {
      for (const fark of [{}, OPERASYON]) {
        const { id } = await komut<KomutCevabi>('proses', `/rota/urunler/${parca}/taslak-ac`, { kaynak: { tur: 'bos' }, rotaId });
        const { surum } = await komut<KomutCevabi>('proses', rota(id, 'kaydet'), { surum: 1, aciklama: null, adimlar: [adim(fark)] });
        const t = { id, surum: (await komut<KomutCevabi>('proses', rota(id, 'onaya-gonder'), { surum })).surum };
        const c = await onayla(t);
        assert.deepEqual([c.statusCode, c.json<OnaylaCevabi>().durum], [200, 'yururlukte'], c.body);
      }
    });
    assert.deepEqual(await halleri(parca), []);
  });

  test('A3, A33: yalnız şartname değişen rota operasyondur; çok satırlı farkın ilk 50 satırı ve toplamı yazılır', async () => {
    const { parca, a } = await rotaliParca();
    const sartname = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_islem_sartnamesi (kod, kategori_id, ad, kapsam, kaynak) SELECT 'ORN-YR-1', min(id), 'Deneme şartname', 'ikisi', 'firma' FROM rota_islem_kategorisi RETURNING id`))!.id;
    await o().sahip.sorgu("INSERT INTO rota_islem_sartnamesi_surumu (sartname_id, surum_no, durum, yayin) VALUES ($1, 1, 'yururlukte', now())", [sartname]);
    const { id } = await komut<KomutCevabi>('proses', `/rota/urunler/${parca}/taslak-ac`, { kaynak: { tur: 'revizyon', revizyonId: a } });
    await o().sahip.sorgu('INSERT INTO rota_adim_sartnamesi (revizyon_id, op_no, sira, sartname_id) VALUES ($1, 10, 1, $2)', [id, sartname]);
    const { surum } = await komut<KomutCevabi>('proses', rota(id, 'onaya-gonder'), { surum: 1 });
    assert.equal((await onayla({ id, surum })).statusCode, 200);
    const x = await kayit(await tekKayit(parca));
    assert.deepEqual([x.tur, x.degisenler.satirlar], ['rota-operasyon', [{ yer: 'OP 10 Deneme adım', alan: 'Şartname: ORN-YR-1 Deneme şartname', eski: null, yeni: 'Var' }]]);

    const cok = await rotaliParca();
    const t = await komut<KomutCevabi>('proses', `/rota/urunler/${cok.parca}/taslak-ac`, { kaynak: { tur: 'revizyon', revizyonId: cok.a } });
    const k2 = await komut<KomutCevabi>('proses', rota(t.id, 'kaydet'), {
      surum: 1, aciklama: null, adimlar: [adim({ opNo: 10 }), ...Array.from({ length: 53 }, (_, i) => adim({ ad: `Deneme ek ${i}`, bilesenler: [] }))],
    });
    const son = await komut<KomutCevabi>('proses', rota(t.id, 'onaya-gonder'), { surum: k2.surum });
    assert.equal((await onayla({ id: t.id, surum: son.surum })).statusCode, 200);
    const d = (await kayit(await tekKayit(cok.parca))).degisenler;
    assert.deepEqual([d.satirlar.length, d.toplam], [50, 53]);
  });

  test('A12: reddedilmiş talep müşteri onayı satırı yazmaz; bitmiş emirde satır kalmaz', async () => {
    const { parca, a } = await rotaliParca();
    let t = await komut<TalepCevabi>('sistem2', `${K}/talepler/ac`, { baslik: 'Deneme ret', aciliyet: 'normal', malzemeIdleri: [parca] });
    t = await komut('sistem2', `${K}/talepler/${t.id}/siniflandir`, { sinif: 'D1', aciliyet: 'normal', cevaplar: { cizim: 'evet', fff: 'evet', proses: null, sure: null }, surum: t.surum });
    t = await komut('sistem2', `${K}/talepler/${t.id}/etki-analizi`, { maliyetEtkisi: 'yok', teslimatEtkisi: 'yok', surum: t.surum });
    await komut('kalite', `${K}/talepler/${t.id}/ccb`, { birim: 'kalite', karar: 'ret', aciklama: 'ORN- gerek yok' });
    const bekleyenTalep = await talep([parca], 'D1');
    await rotaGir(parca, OPERASYON, a);
    assert.deepEqual((await kayit(await tekKayit(parca))).musteriOnayi.map((x) => x.id), [bekleyenTalep.id]);
    const emir = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, malzeme_no, acan_id) VALUES ('ORN-YR-2', 'ORN', 'Deneme parça', 10, $1, $2) RETURNING id", [parca, k('sistem').id]))!.id;
    const satirlar = async () => (await oku('sistem', `/uretim-emirleri/${emir}`)).json<EmirAyrintiCevabi>().musteriOnayiBekleyen?.length;
    assert.equal(await satirlar(), 1);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 10 WHERE id = $1", [emir]);
    assert.equal(await satirlar(), 0);
  });

  test('Liste: iş isteyen kayıtlar üstte ve eskiden yeniye; açık sayısı ve en eskisi; yetkisiz okuyamaz; kayıt silinmez ve içeriği değişmez', async () => {
    const c = await oku('planlama', `${K}/yururluk-kayitlari?sayfa=1&sayfaBoyu=100`);
    assert.equal(c.statusCode, 200, c.body);
    const l = c.json<YururlukKayitlariCevabi>();
    const acik = l.satirlar.filter((s) => ['bekliyor', 'reddedildi'].includes(s.hal));
    assert.ok(acik.length > 1);
    assert.deepEqual([l.acikSayisi, l.enEskiAcik, l.toplam], [acik.length, acik[0]?.alan.zaman, l.satirlar.length]);
    assert.deepEqual(l.satirlar.slice(0, acik.length), acik);
    assert.deepEqual(acik.map((s) => s.alan.zaman), acik.map((s) => s.alan.zaman).toSorted());
    assert.equal((await oku('operator', `${K}/yururluk-kayitlari`)).statusCode, 403);
    assert.equal((await oku('planlama', `${K}/yururluk-kayitlari/2147480000`)).statusCode, 404);
    const id = acik[0]!.id;
    await assert.rejects(o().sahip.sorgu('DELETE FROM degisiklik_yonetimi_yururluk_kaydi WHERE id = $1', [id]), /silinmez/);
    await assert.rejects(o().sahip.sorgu("UPDATE degisiklik_yonetimi_yururluk_kaydi SET etiket = 'Z' WHERE id = $1", [id]), /içeriği değişmez/);
    await assert.rejects(o().sahip.sorgu('DELETE FROM degisiklik_yonetimi_yururluk_musteri_onayi'), /silinmez/);
    for (const tablo of ['degisiklik_yonetimi_yururluk_musteri_onayi', 'degisiklik_yonetimi_yururluk_parcasi', 'belge_merkezi_kaldirilan_resim']) await assert.rejects(o().sahip.sorgu(`TRUNCATE ${tablo}`), /yalnız ekleme/, tablo);
  });
});
