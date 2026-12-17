import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AdimGirdisi, KomutCevabi } from '#paylasilan/sozlesme/rota.ts';
import { smartesBaglari } from '../../kablolama/smartes.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { VARSAYILAN_AD_ALANI } from './ayar.ts';
import { smartesIstemcisiKur } from './istemci.ts';
import { sahteSmartesAc } from './sahte-smartes.ts';
import type { SahteSmartes } from './sahte-smartes.ts';
import { alimTuru, gonderimTuru, rotaAdimCozucusuKaydet, smartesEmriAciciKaydet, yeniBekleyenBellegi, yeniOkumaBellegi } from './servis.ts';
import type { TurOrtami } from './servis.ts';
import { aynaYaz, tekGidenIsEmri } from './sorgular.ts';

// 4531 D3: aynadaki SmartES iş emri grubu (takip no) kartın SmartES koduyla karta, operasyon kodunun önekiyle tipe ve aynı tipin n'inci rota
// adımına bağlanır; tamamsa rotadan salt okunur CORE emri açılır, satırlar alınır. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';

describe('SmartES iş emri alımı (4531 D3, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  const c = { yazan: '', onayci: '' };
  let yoneticiId = 0;
  let makine = 0;
  let istasyon = 0;
  const tip = { a: 0, b: 0 };
  let kart = 0;
  let hammadde = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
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
  const ortami = (): TurOrtami => ({
    istemci: smartesIstemcisiKur({ adres: sahte.adres, adAlani: VARSAYILAN_AD_ALANI }, { bekle: async () => {}, istekSuresiMs: 5000, listeSuresiMs: 5000 }),
    saat: () => new Date('2026-12-16T08:00:00Z'), okumalar: yeniOkumaBellegi(), bekleyenler: yeniBekleyenBellegi(),
  });
  const ayar = (anahtar: string, deger: boolean) => tamam(c.yazan, 'POST', `/ayarlar/${anahtar}/degistir`, { deger });
  const kartAc = async (smartesKodu: string | null, ad = 'ORN halka', tur = 'mamul'): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, smartes_kodu)
       VALUES ($1, $6, 'ORA-', $2, 'aktif', $3, $4, $4, $5) RETURNING no`,
      [`ora-${sayac}`, sayac, JSON.stringify({ id: `ora-${sayac}`, com: { ad } }), yoneticiId, smartesKodu, tur]))!.no;
  };
  const adim = (operasyonTipiId: number): AdimGirdisi => ({
    opNo: null, operasyonTipiId, ad: 'ORN adım', kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 30, birimSureDk: 2,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
    adaylar: [], bilesenler: [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }], yanUrunler: [],
  });
  async function yururlugeAl(urun: number, tipler: number[]): Promise<number> {
    const { id } = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' } });
    const k = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/kaydet`, { surum: 1, aciklama: null, adimlar: tipler.map(adim) });
    const g = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/onaya-gonder`, { surum: k.surum });
    await tamam(c.onayci, 'POST', `/rota/revizyonlar/${id}/onayla`, { surum: g.surum, yururlugeAl: true });
    return id;
  }
  let smartesId = 0;
  const aynaya = async (g: { takip: string; stok: string; op: string; bitti?: boolean; adet?: number; ham?: Record<string, string> }): Promise<number> => {
    smartesId += 1;
    await o().sahip.sorgu(
      `INSERT INTO smartes_is_emri (smartes_id, smartes_no, takip_no, stok, operasyon, adet, termin, pasif, bitti, ham, durum, ilk_okuma, son_okuma)
       VALUES ($1, $2, $3, $4, $5, $6, '2026-12-20T10:00:00Z', false, $7, $8, $9, now(), now())`,
      [smartesId, `ORN-W${smartesId}`, g.takip, g.stok, g.op, g.adet ?? 12, g.bitti ?? false, JSON.stringify(g.ham ?? {}), g.bitti ? 'kapandi' : 'bekliyor']);
    return smartesId;
  };
  // Önceki denemelerin bekleyen grupları da her turda yeniden okunur; yalnız açılan sayılır.
  const acilanSayisi = async () => { const r = await alimTuru(o().vt, ortami()); return r.tur === 'islendi' ? r.acilan : -1; };
  const emirSayisi = async (no: string) => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri WHERE smartes_no = $1', [no]))!.n;
  const satir = (id: number) => o().sahip.tek<{ durum: string; eksikler: string[] }>('SELECT durum, eksikler FROM smartes_is_emri WHERE smartes_id = $1', [id]);

  before(async () => {
    ortam = await testVeritabaniKur('smartes_is_emri_alimi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'al-yonetici', parola: PAROLA }));
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN onaycı', kullaniciAdi: 'al-onayci', parola: PAROLA }));
    c.yazan = await giris('al-yonetici');
    c.onayci = await giris('al-onayci');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORA-', 0) ON CONFLICT (onek) DO NOTHING");
    const merkez = await tamam<{ id: number }>(c.yazan, 'POST', '/is-merkezleri', { kod: 'ORN-AIM', ad: 'ORN merkez', aciklama: null });
    istasyon = (await tamam<{ id: number }>(c.yazan, 'POST', '/istasyonlar', { kod: 'ORN-AI', ad: 'ORN istasyon', isMerkeziId: merkez.id })).id;
    makine = (await tamam<{ id: number }>(c.yazan, 'POST', '/makineler', { kod: 'ORN-AM', ad: 'ORN makine', istasyonId: istasyon })).id;
    tip.a = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORNTA', 'ORN torna', 'TAL') RETURNING id"))!.id;
    tip.b = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORNFB', 'ORN freze', 'TAL') RETURNING id"))!.id;
    // A tipinin SmartES öneki TRX; B'nin eşlemesi yok (önek tip kodudur).
    await tamam(c.yazan, 'POST', '/smartes/eslemeler/ata', { tur: 'operasyon-tipi', tmiId: tip.a, smartesKod: 'TRX', surum: null });
    await tamam(c.yazan, 'POST', '/smartes/eslemeler/ata', { tur: 'istasyon', tmiId: istasyon, smartesKod: 'ORN-SI', surum: null });
    hammadde = await kartAc(null, 'ORN çubuk', 'hammadde');
    kart = await kartAc('ORN-SK-1');
    await yururlugeAl(kart, [tip.a, tip.b, tip.a]);
    // Uygulama kablolamayı kurmaz: SmartES bağları burada kurulur.
    for (const b of smartesBaglari()) { assert.ok(!b.eksik, b.ad); b.kur(); }
    await ayar('smartes.baglanti', true);
    await ayar('smartes.is-emri-senkronu', true);
  });
  after(async () => {
    rotaAdimCozucusuKaydet(null);
    smartesEmriAciciKaydet(null);
    await app?.close();
    await ortam?.kaldir();
  });
  beforeEach(async () => { sahte = await sahteSmartesAc(); });
  afterEach(async () => { await sahte.kapat(); });

  test('ayna açılmadan (ilk tam okuma bitmeden) emir açılmaz; ayar kapalıyken çalışmaz', async () => {
    assert.deepEqual(await alimTuru(o().vt, ortami()), { tur: 'erken' });
    await ayar('smartes.is-emri-senkronu', false);
    assert.deepEqual(await alimTuru(o().vt, ortami()), { tur: 'akis-kapali' });
    await ayar('smartes.is-emri-senkronu', true);
    await o().sahip.sorgu('INSERT INTO smartes_is_emri_okuma (tek, acilis_ani) VALUES (true, now()) ON CONFLICT (tek) DO UPDATE SET acilis_ani = now()');
  });

  test('tam grup salt okunur CORE emri olur: satır aynı tipin n\'inci rota adımına, adımlar rota sırasıyla; satırlar alınır, ikinci tur açmaz', async () => {
    const a20 = await aynaya({ takip: 'ORN-T1', stok: 'orn-sk-1 ', op: 'TRX20' });
    const b10 = await aynaya({ takip: 'ORN-T1', stok: 'ORN-SK-1', op: 'ORNFB10' });
    const a10 = await aynaya({ takip: 'ORN-T1', stok: 'ORN-SK-1', op: 'TRX10', bitti: true });
    assert.deepEqual(await alimTuru(o().vt, ortami()), { tur: 'islendi', acilan: 1, bekleyen: 0 });
    const emir = (await o().sahip.tek<{ id: number; kaynak: string; no: string; adet: number; teslim: string; malzeme: number }>(
      "SELECT id, acilis_kaynagi AS kaynak, smartes_no AS no, adet, teslim::text AS teslim, malzeme_no AS malzeme FROM uretim_emri WHERE smartes_no = 'ORN-T1'"))!;
    assert.deepEqual([emir.kaynak, emir.adet, emir.malzeme], ['smartes', 12, kart]);
    assert.equal(emir.teslim, '2026-12-20');
    const adimlar = await o().sahip.sorgu<{ op: number; tip: number; smartes: string }>(
      'SELECT op_no AS op, operasyon_tipi_id AS tip, smartes_id::text AS smartes FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [emir.id]);
    assert.deepEqual(adimlar.map((x) => [x.tip, Number(x.smartes)]), [[tip.a, a10], [tip.b, b10], [tip.a, a20]]);
    for (const id of [a10, b10, a20]) assert.deepEqual(await satir(id), { durum: 'alindi', eksikler: [] });
    // Alımdan önce okunmuş ayna sayfası (durumu bekliyor) yazılsa da alındı korunur: aynı satıra ikinci emir açılmaz.
    await o().vt.tx((db) => aynaYaz(db, [{
      smartesId: b10, no: `ORN-W${b10}`, takipNo: 'ORN-T1', stok: 'ORN-SK-1', operasyon: 'ORNFB10', istasyon: null, makine: null, adet: 12, uretilen: 0,
      isEmriTarihi: null, termin: null, pasif: false, bitti: false, guncelleme: null, erpId: null, ham: {}, durum: 'bekliyor', isEmriId: null,
    }], new Date())); // saat-serbest: okuma anı iddiaya girmez
    assert.equal((await satir(b10))?.durum, 'alindi');
    // 4531 D3c: bağ da korunur; alım turu beklenmeden makine kaydı adımı bulur.
    const b10Adimi = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE smartes_id = $1', [b10]))!.id;
    assert.equal((await o().sahip.tek<{ a: number | null }>('SELECT adim_id AS a FROM smartes_is_emri WHERE smartes_id = $1', [b10]))?.a, b10Adimi);
    assert.equal(await o().vt.tx((db) => tekGidenIsEmri(db, `ORN-W${b10}`, 'ORNFB10')), b10Adimi);
    assert.deepEqual(await alimTuru(o().vt, ortami()), { tur: 'islendi', acilan: 0, bekleyen: 0 });
    assert.equal((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emri WHERE smartes_no = 'ORN-T1'"))?.n, 1);
    // Adıma bağlı satır aynada "bekliyor" kalmış olsa da (alındı yazılamadan kalmış) alınmış sayılır: ikinci emir denenmez.
    await o().sahip.sorgu("UPDATE smartes_is_emri SET durum = 'bekliyor', adim_id = NULL WHERE smartes_id = ANY($1)", [[a10, b10, a20]]);
    assert.deepEqual(await alimTuru(o().vt, ortami()), { tur: 'islendi', acilan: 0, bekleyen: 0 });
    assert.equal(await emirSayisi('ORN-T1'), 1);
    for (const id of [a10, b10, a20]) assert.deepEqual((await satir(id))?.eksikler, []);
    await o().sahip.sorgu("UPDATE smartes_is_emri SET durum = 'alindi' WHERE smartes_id = ANY($1)", [[a10, b10, a20]]);
    // Emir salt okunurdur: ekrandan öncelik değişmez.
    const r = await istek(c.yazan, 'POST', `/uretim-emirleri/${emir.id}/oncelik`, { oncelik: 1, surum: null });
    assert.notEqual(r.statusCode, 200, r.body);
    // Sonradan gelen satır yeni emir açmaz: grubun emri açık.
    const gec = await aynaya({ takip: 'ORN-T1', stok: 'ORN-SK-1', op: 'ORNFB20' });
    await alimTuru(o().vt, ortami());
    assert.deepEqual(await satir(gec), { durum: 'bekliyor', eksikler: ['emir-acik'] });
  });

  test('eşleşmeyen grup bekler ve nedeni satırda: kart yok, tip yok, rotada adım yok, otomatik kodda ad tutmuyor; bitmiş grup emir açmaz', async () => {
    const yok = await aynaya({ takip: 'ORN-T2', stok: 'ORN-YOK', op: 'TRX10' });
    const tipsiz = await aynaya({ takip: 'ORN-T3', stok: 'ORN-SK-1', op: 'ZZZ10' });
    const fazla = [await aynaya({ takip: 'ORN-T4', stok: 'ORN-SK-1', op: 'TRX10' }), await aynaya({ takip: 'ORN-T4', stok: 'ORN-SK-1', op: 'TRX20' }),
      await aynaya({ takip: 'ORN-T4', stok: 'ORN-SK-1', op: 'TRX30' })];
    const bitmis = await aynaya({ takip: 'ORN-T5', stok: 'ORN-SK-1', op: 'TRX10', bitti: true });
    // Kartın SmartES kodu kendi CORE koduysa (tanım gönderiminin yazdığı olabilir) SmartES stok adı kart adıyla karşılaştırılır.
    const kendi = await kartAc(null, 'ORN mil');
    const kod = (await o().sahip.tek<{ kod: string }>("SELECT stok_kodu AS kod FROM malzeme_katalog_karti WHERE no = $1", [kendi]))!.kod;
    await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET smartes_kodu = $2 WHERE no = $1', [kendi, kod]);
    const adsiz = await aynaya({ takip: 'ORN-T6', stok: kod, op: 'TRX10', ham: { STOCK_NAME: 'ORN başka parça' } });
    const sonuc = await alimTuru(o().vt, ortami());
    assert.equal(sonuc.tur === 'islendi' && sonuc.acilan, 0);
    assert.deepEqual((await satir(yok))?.eksikler, ['kart-yok']);
    assert.deepEqual((await satir(tipsiz))?.eksikler, ['operasyon-tipi']);
    assert.deepEqual(await Promise.all(fazla.map(async (id) => (await satir(id))?.eksikler)), [[], [], ['rota-adimi']]);
    assert.deepEqual(await satir(bitmis), { durum: 'kapandi', eksikler: [] });
    assert.ok((await satir(adsiz))?.eksikler.includes('kart-ad'));
  });

  test('SmartES\'ten gelen emrin adımları SmartES\'e geri gönderilmez', async () => {
    sahte.isleyiciler.set('OperationList', () => ({ tur: 'tablo', satirlar: [{ CODE: 'TRX10', NAME: 'ORN' }, { CODE: 'ORNFB20', NAME: 'ORN' }, { CODE: 'TRX30', NAME: 'ORN' }] }));
    await gonderimTuru(o().vt, ortami());
    const giden = await o().sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM smartes_giden g JOIN uretim_emirleri_is_emri i ON i.id = g.is_emri_id JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE e.acilis_kaynagi = 'smartes'");
    assert.equal(giden?.n, 0);
    assert.ok(!sahte.cagrilar.some((x) => x.metot === 'WorkOrdersCreateUpdate'));
  });

  test('emir yalnız SmartES satırı olan rota adımlarını taşır: üç adımlı rotada iki satırlı grup iki adımlı emir olur', async () => {
    await aynaya({ takip: 'ORN-T8', stok: 'ORN-SK-1', op: 'TRX10' });
    await aynaya({ takip: 'ORN-T8', stok: 'ORN-SK-1', op: 'ORNFB10' });
    assert.equal(await acilanSayisi(), 1);
    const adimlar = await o().sahip.sorgu<{ tip: number }>(
      "SELECT i.operasyon_tipi_id AS tip FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE e.smartes_no = 'ORN-T8' ORDER BY i.sira");
    assert.deepEqual(adimlar.map((x) => x.tip), [tip.a, tip.b]);
  });

  test('kartın SmartES\'e gitmemiş açık CORE emri grubu bekletir; emir SmartES\'e gitmişse (aynı iş orada) grup açılır', async () => {
    const kart2 = await kartAc('ORN-SK-2', 'ORN halka 2');
    const rev = await yururlugeAl(kart2, [tip.a]);
    const acilan = await tamam<{ isEmriIdleri: number[] }>(c.yazan, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { adet: 3, teslim: null, emirTuru: 'stok', rotaElle: true });
    const t = await aynaya({ takip: 'ORN-T7', stok: 'ORN-SK-2', op: 'TRX10' });
    await alimTuru(o().vt, ortami());
    assert.deepEqual((await satir(t))?.eksikler, ['core-acik-emir']);
    await o().sahip.sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, son_deneme) VALUES ($1, 'ORN-W-CORE', 'gonderildi', now())", [acilan.isEmriIdleri[0]]);
    assert.equal(await acilanSayisi(), 1);
    assert.equal(await emirSayisi('ORN-T7'), 1);
  });

  test('kullanımda olmayan kart eşleşmez: emir açılmaz, satır kart bekler', async () => {
    const kart3 = await kartAc('ORN-SK-3', 'ORN halka 3');
    await yururlugeAl(kart3, [tip.a]);
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'pasif' WHERE no = $1", [kart3]);
    const t = await aynaya({ takip: 'ORN-T9', stok: 'ORN-SK-3', op: 'TRX10' });
    assert.equal(await acilanSayisi(), 0);
    assert.equal(await emirSayisi('ORN-T9'), 0);
    assert.deepEqual((await satir(t))?.eksikler, ['kart-yok']);
  });

  test('4531 D3c: alınan satır adımın kimliğini aynada taşır (eksikse onarılır); adımı silinmiş satır bağ-koptu eksiğiyle kalır, yeni emir açmaz', async () => {
    const a = await aynaya({ takip: 'ORN-T10', stok: 'ORN-SK-1', op: 'TRX10' });
    assert.equal(await acilanSayisi(), 1);
    const adim = async () => (await o().sahip.tek<{ adim: number | null; eksikler: string[]; durum: string }>(
      'SELECT adim_id AS adim, eksikler, durum FROM smartes_is_emri WHERE smartes_id = $1', [a]))!;
    const bagli = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE smartes_id = $1', [a]))!.id;
    assert.equal((await adim()).adim, bagli);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET adim_id = NULL WHERE smartes_id = $1', [a]);
    await alimTuru(o().vt, ortami());
    assert.equal((await adim()).adim, bagli, 'bağı yazılmamış alınan satır onarılır');
    // Deneme temizliği gibi: emir tetikler kapalıyken silinir.
    const emir = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emri WHERE smartes_no = 'ORN-T10'"))!.id;
    await o().sahip.sorgu(`DO $$ BEGIN
      PERFORM set_config('tmiv2.smartes_yazar', 'evet', true);
      DELETE FROM uretim_emirleri_is_emri WHERE uretim_emri_id = ${emir};
      DELETE FROM uretim_emri WHERE id = ${emir};
    END $$`);
    await alimTuru(o().vt, ortami());
    assert.deepEqual(await adim(), { adim: bagli, eksikler: ['bag-koptu'], durum: 'alindi' });
    assert.equal(await emirSayisi('ORN-T10'), 0, 'kopan bağ yeni emir açmaz');
    // Bağı yerinde olan satırda kalmış bağ-koptu eksiği (bağ geri geldi) kalkar.
    const t1 = (await o().sahip.tek<{ id: string }>("SELECT smartes_id::text AS id FROM smartes_is_emri WHERE takip_no = 'ORN-T1' AND durum = 'alindi' ORDER BY smartes_id LIMIT 1"))!.id;
    await o().sahip.sorgu("UPDATE smartes_is_emri SET eksikler = '{bag-koptu}' WHERE smartes_id = $1", [t1]);
    await alimTuru(o().vt, ortami());
    assert.deepEqual((await satir(Number(t1)))?.eksikler, []);
  });
});
