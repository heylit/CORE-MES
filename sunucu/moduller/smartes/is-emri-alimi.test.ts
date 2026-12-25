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
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { smartesHareketi, smartesSayimi } from '../uretim-emirleri/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { smartesEmriAc } from '../rota/disari.ts';
import { VARSAYILAN_AD_ALANI } from './ayar.ts';
import { smartesIstemcisiKur } from './istemci.ts';
import { sahteSmartesAc } from './sahte-smartes.ts';
import type { SahteSmartes } from './sahte-smartes.ts';
import { alimTuru, eksikGrubuKarari, gonderimTuru, rotaAdimCozucusuKaydet, smartesEmriAciciKaydet, yeniBekleyenBellegi, yeniOkumaBellegi } from './servis.ts';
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
  const ayar = (anahtar: string, deger: boolean | string) => tamam(c.yazan, 'POST', `/ayarlar/${anahtar}/degistir`, { deger });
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
  // 4584: grup SmartES iş emri numarasıdır; testte g.takip grup anahtarıdır (iş emri no), takip no yalnız bilgi.
  const aynaya = async (g: { takip: string; stok: string; op: string; bitti?: boolean; adet?: number; ham?: Record<string, string>; proje?: string }): Promise<number> => {
    smartesId += 1;
    await o().sahip.sorgu(
      `INSERT INTO smartes_is_emri (smartes_id, smartes_no, takip_no, stok, operasyon, adet, termin, pasif, bitti, ham, durum, ilk_okuma, son_okuma, proje)
       VALUES ($1, $2, $3, $4, $5, $6, '2026-12-20T10:00:00Z', false, $7, $8, $9, now(), now(), $10)`,
      [smartesId, g.takip, g.takip, g.stok, g.op, g.adet ?? 12, g.bitti ?? false, JSON.stringify(g.ham ?? {}), g.bitti ? 'kapandi' : 'bekliyor', g.proje ?? null]);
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
    await ayar('smartes.gonderim-kipi', 'otomatik');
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
      smartesId: b10, no: 'ORN-T1', takipNo: 'ORN-T1', stok: 'ORN-SK-1', operasyon: 'ORNFB10', istasyon: null, makine: null, adet: 12, uretilen: 0,
      isEmriTarihi: null, termin: null, pasif: false, bitti: false, guncelleme: null, erpId: null, ham: {}, durum: 'bekliyor', isEmriId: null, proje: null, projeBilinmiyor: false,
    }], new Date())); // saat-serbest: okuma anı iddiaya girmez
    assert.equal((await satir(b10))?.durum, 'alindi');
    // 4531 D3c: bağ da korunur; alım turu beklenmeden makine kaydı adımı bulur.
    const b10Adimi = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE smartes_id = $1', [b10]))!.id;
    assert.equal((await o().sahip.tek<{ a: number | null }>('SELECT adim_id AS a FROM smartes_is_emri WHERE smartes_id = $1', [b10]))?.a, b10Adimi);
    assert.equal(await o().vt.tx((db) => tekGidenIsEmri(db, 'ORN-T1', 'ORNFB10')), b10Adimi);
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
    // 4607 a: kapsam tip bazlı; tipi bulunmayan satır kapsamı açmaz, satırsız freze tipi (20) kapsam dışıdır (CORE adımı olarak açılır).
    assert.deepEqual((await satir(tipsiz))?.eksikler, ['operasyon-tipi']);
    assert.deepEqual(await Promise.all(fazla.map(async (id) => (await satir(id))?.eksikler)), [[], [], ['rota-adimi']]);
    assert.deepEqual(await satir(bitmis), { durum: 'kapandi', eksikler: [] });
    assert.ok((await satir(adsiz))?.eksikler.includes('kart-ad'));
  });

  // 4556: Üretim Emirleri "SmartES'te eksik" sekmesi. Önceki iki testin grupları (T1 alındı, T2-T6 bekliyor/kapandı) üzerinden okunur.
  type EksikCevap = { durum: string; toplam: number; gruplar: { grup: string; eksikler: string[]; kart: { id: number } | null;
    rota: { opNo: number; sira: number }[] | null; satirlar: { smartesId: number; operasyon: string | null; opNo: number | null; eksikler: string[] }[] }[] };
  test('4556: sekme yalnız bekleyen grupları kuralın bugünkü eksiğiyle gösterir (alınan ve kapanan yok), okurken aynaya yazmaz; senkron kapalıysa sekme yok', async () => {
    const t2 = (await o().sahip.tek<{ id: string }>("SELECT smartes_id::text AS id FROM smartes_is_emri WHERE takip_no = 'ORN-T2'"))!.id;
    await o().sahip.sorgu("UPDATE smartes_is_emri SET eksikler = '{}' WHERE takip_no = 'ORN-T2'");
    const v = await tamam<EksikCevap>(c.yazan, 'GET', '/smartes/eksik-emirler?sayfaBoyu=100');
    const grup = (ad: string) => v.gruplar.find((g) => g.grup === ad);
    assert.equal(v.durum, 'acik');
    assert.equal(grup('ORN-T1'), undefined, 'alınan grup sekmede yok');
    assert.equal(grup('ORN-T5'), undefined, 'kapanmış eski iş sekmede yok');
    assert.deepEqual(grup('ORN-T2')?.eksikler, ['kart-yok']);
    assert.deepEqual((await satir(Number(t2)))?.eksikler, [], 'okuma aynaya yazmaz');
    assert.deepEqual(grup('ORN-T3')?.eksikler, ['operasyon-tipi']);
    const t4 = grup('ORN-T4')!;
    assert.deepEqual(t4.satirlar.map((x) => [x.operasyon, x.opNo !== null, x.eksikler]),
      [['TRX10', true, []], ['TRX20', true, []], ['TRX30', false, ['rota-adimi']]]);
    assert.equal(t4.rota?.length, 3);
    assert.equal(v.toplam, v.gruplar.length);
    await ayar('smartes.is-emri-senkronu', false);
    assert.equal((await tamam<EksikCevap>(c.yazan, 'GET', '/smartes/eksik-emirler')).durum, 'kapali');
    await ayar('smartes.is-emri-senkronu', true);
  });

  test('4597: arama ve eksik süzgeci bütün listede: 2. sayfadaki emir aranınca tek grup; Türkçe harf ve büyük-küçük farkı yok; kart-yok yalnız o eksiği sayar', async () => {
    type Cevap = { toplam: number; yokSayilan: number; kumeler: { deger: string; sayi: number }[]; gruplar: { grup: string; eksikler: string[]; makineler: string[] }[] };
    const ilk = smartesId + 1;
    smartesId += 150;
    await o().sahip.sorgu(
      `INSERT INTO smartes_is_emri (smartes_id, smartes_no, takip_no, stok, operasyon, adet, termin, pasif, bitti, ham, durum, ilk_okuma, son_okuma, makine)
       SELECT $1 + n - 1, 'ORN-A597-' || lpad(n::text, 3, '0'), NULL, 'ORN-YOK-597', 'TRX10', 5, NULL, false, false, '{}', 'bekliyor', now(), now(),
              CASE WHEN n = 150 THEN 'ORN-CNC-ı5' END
         FROM generate_series(1, 150) n`, [ilk]);
    try {
      const oku = (q: string) => tamam<Cevap>(c.yazan, 'GET', `/smartes/eksik-emirler?sayfaBoyu=100${q}`);
      const tum: Cevap['gruplar'] = [];
      const bas = await oku('');
      for (let sayfa = 1; sayfa <= Math.ceil(bas.toplam / 100); sayfa += 1) tum.push(...(await oku(`&sayfa=${String(sayfa)}`)).gruplar);
      assert.equal(tum.length, bas.toplam);
      assert.ok(bas.toplam > 100 && !bas.gruplar.some((g) => g.grup === 'ORN-A597-150'), 'aranan emir 1. sayfada değil');
      const bul = await oku('&ara=orn-a597-150');
      assert.deepEqual([bul.toplam, bul.gruplar.map((g) => g.grup)], [1, ['ORN-A597-150']]);
      // Makine adı da aranır; i/ı/I/İ aynı harftir.
      const makine = await oku(`&ara=${encodeURIComponent('cnc-İ5')}`);
      assert.deepEqual([makine.toplam, makine.gruplar.map((g) => [g.grup, g.makineler])], [1, [['ORN-A597-150', ['ORN-CNC-ı5']]]]);
      assert.equal((await oku('&ara=ORN-A597-1')).toplam, 51, 'yalnız 100-150 bu metni taşır; sayı sayfa boyuyla sınırlı değil');
      const kartYok = await oku('&eksik=kart-yok');
      assert.equal(kartYok.toplam, tum.filter((g) => g.eksikler.some((e) => e.split(':')[0] === 'kart-yok')).length);
      assert.ok(kartYok.toplam >= 150 && kartYok.gruplar.every((g) => g.eksikler.some((e) => e.split(':')[0] === 'kart-yok')));
      // Çip sayıları aramadan geçen bütün gruplardandır (sayfadan değil); küme süzgeci sayfalamayı süzülmüş toplamla yapar.
      const kart = await oku('&eksik=kart');
      assert.equal(kart.toplam, bas.kumeler.find((k) => k.deger === 'kart')?.sayi);
      assert.equal(bas.kumeler.find((k) => k.deger === '')?.sayi, bas.toplam);
      assert.equal((await oku('&eksik=kart&sayfa=2')).gruplar.length, kart.toplam - 100);
      assert.deepEqual((await oku('&ara=ORN-A597-150')).kumeler.filter((k) => k.sayi > 0), [{ deger: '', sayi: 1 }, { deger: 'kart', sayi: 1 }]);
      assert.equal((await oku('&ara=ORN-A597-150&eksik=rota')).toplam, 0);
      assert.equal((await istek(c.yazan, 'GET', '/smartes/eksik-emirler?eksik=uydurma')).statusCode, 422);
      // Test tur 1: belgedeki her arama alanı tek gruba götürür (takip no, stok adı, operasyon, istasyon, CORE kartı kodu ve adı, proje).
      await kartAc('ORN-SK-597K', 'ORN Kartadi597');
      await o().sahip.sorgu(`UPDATE smartes_is_emri SET takip_no = 'ORN-TK-597X', proje = 'ORN.P597', operasyon = 'ORNOP597Q', istasyon = 'ORN-IST597',
        ham = '{"STOCK_NAME": "ORN Stokadi597"}' WHERE smartes_id = $1`, [ilk + 140]);
      await o().sahip.sorgu("UPDATE smartes_is_emri SET stok = 'ORN-SK-597K' WHERE smartes_id = $1", [ilk + 139]);
      const kartKodu = (await o().sahip.tek<{ kod: string }>("SELECT stok_kodu AS kod FROM malzeme_katalog_karti WHERE smartes_kodu = 'ORN-SK-597K'"))!.kod;
      for (const [ara, grup] of [['orn-tk-597x', 'ORN-A597-141'], ['stokadı597', 'ORN-A597-141'], ['ornop597q', 'ORN-A597-141'], ['orn-ıst597', 'ORN-A597-141'],
        ['orn.p597', 'ORN-A597-141'], ['kartadi597', 'ORN-A597-140'], [kartKodu, 'ORN-A597-140']] as const) {
        const r = await oku(`&ara=${encodeURIComponent(ara)}`);
        assert.deepEqual([r.toplam, r.gruplar.map((g) => g.grup)], [1, [grup]], ara);
      }
      // Yok sayılan sayısı ve "Hepsi" çipi aramadan geçenlerdendir; Hepsi yok sayılanı saymaz.
      await tamam(c.yazan, 'POST', '/smartes/eksik-emirler/ORN-A597-145/yok-say', { gerekce: 'ORN 4597 deneme' });
      const ondort = await oku('&ara=ORN-A597-14');
      assert.deepEqual([ondort.toplam, ondort.yokSayilan, ondort.kumeler.find((k) => k.deger === '')?.sayi, ondort.kumeler.find((k) => k.deger === 'yok-say')?.sayi], [9, 1, 9, 1]);
      assert.equal((await oku('&ara=ORN-A597-15')).yokSayilan, 0);
    } finally {
      await o().sahip.sorgu('DELETE FROM smartes_is_emri WHERE smartes_id BETWEEN $1 AND $2', [ilk, ilk + 149]);
    }
  });

  test('4584: grup iş emri numarasıdır; aynı takip numaralı iki iş emri iki ayrı grup, takip no yalnız bilgi', async () => {
    const a = await aynaya({ takip: 'ORN-W84A', stok: 'ORN-SK-YOK', op: 'TRX10' });
    const b = await aynaya({ takip: 'ORN-W84B', stok: 'ORN-SK-YOK', op: 'TRX10' });
    await o().sahip.sorgu("UPDATE smartes_is_emri SET takip_no = 'ORN-TK-84' WHERE smartes_id = ANY($1)", [[a, b]]);
    try {
      const v = await tamam<{ gruplar: { grup: string; takipNo: string | null; satirlar: unknown[] }[] }>(c.yazan, 'GET', '/smartes/eksik-emirler?sayfaBoyu=100');
      const g = v.gruplar.filter((x) => x.takipNo === 'ORN-TK-84').map((x) => [x.grup, x.satirlar.length]).sort();
      assert.deepEqual(g, [['ORN-W84A', 1], ['ORN-W84B', 1]]);
    } finally {
      await o().sahip.sorgu('DELETE FROM smartes_is_emri WHERE smartes_id = ANY($1)', [[a, b]]);
    }
  });

  test('4584: genel stoklu grup CORE\'a al penceresinde elle seçilen kartla açılır; kartın SmartES kodu yazılmaz; kullanımda olmayan kart 422', async () => {
    const kartK = await kartAc(null, 'ORN aparat parcasi');
    await yururlugeAl(kartK, [tip.a]);
    await aynaya({ takip: 'ORN-W84K', stok: 'ORN-9 - APARAT', op: 'TRX10' });
    assert.ok((await tamam<{ tur: string }>(c.yazan, 'POST', '/smartes/eksik-emirler/ORN-W84K/al', { elle: [] })).tur === 'bekle', 'kartsız bekler');
    const pasif = await kartAc(null, 'ORN pasif');
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'pasif' WHERE no = $1", [pasif]);
    const ret = await istek(c.yazan, 'POST', '/smartes/eksik-emirler/ORN-W84K/al', { elle: [], malzemeId: pasif });
    assert.equal(ret.statusCode, 422, ret.body);
    const r = await tamam<{ tur: string }>(c.yazan, 'POST', '/smartes/eksik-emirler/ORN-W84K/al', { elle: [], malzemeId: kartK });
    assert.equal(r.tur, 'acildi');
    assert.equal(await emirSayisi('ORN-W84K'), 1);
    const kart = await o().sahip.tek<{ kod: string | null; malzeme: number }>(
      "SELECT k.smartes_kodu AS kod, e.malzeme_no AS malzeme FROM malzeme_katalog_karti k, uretim_emri e WHERE k.no = $1 AND e.smartes_no = 'ORN-W84K'", [kartK]);
    assert.deepEqual(kart, { kod: null, malzeme: kartK });
  });

  test('4584: Yok say gerekçe ister; yok sayılan grup turda ve CORE\'a al\'da alınmaz, ayrı sayılır; geri alınca tur açar; defter değişmez', async () => {
    for (const op of ['TRX10', 'ORNFB10', 'TRX20']) await aynaya({ takip: 'ORN-W84Y', stok: 'ORN-SK-1', op });
    const yol = '/smartes/eksik-emirler/ORN-W84Y';
    assert.equal((await istek(c.yazan, 'POST', `${yol}/yok-say`, { gerekce: '  ' })).statusCode, 400);
    await tamam(c.yazan, 'POST', `${yol}/yok-say`, { gerekce: 'ORN deneme parcasi' });
    assert.equal((await istek(c.yazan, 'POST', `${yol}/yok-say`, { gerekce: 'ORN ikinci' })).statusCode, 409, 'ayni karar iki kez yazilmaz');
    await alimTuru(o().vt, ortami());
    assert.equal(await emirSayisi('ORN-W84Y'), 0, 'tur yok sayilan grubu almaz');
    assert.equal((await istek(c.yazan, 'POST', `${yol}/al`, { elle: [] })).statusCode, 409);
    type Liste = { toplam: number; yokSayilan: number; gruplar: { grup: string; yokSayildi: { gerekce: string; kisi: string | null } | null }[] };
    const v = await tamam<Liste>(c.yazan, 'GET', '/smartes/eksik-emirler?sayfaBoyu=100');
    // 4597: yok sayılan grup yalnız kendi süzgecinde gelir; süzgeçsiz liste ve toplam yalnız bekleyenlerdir.
    assert.equal(v.gruplar.find((g) => g.grup === 'ORN-W84Y'), undefined);
    assert.equal(v.yokSayilan, 1);
    assert.equal(v.toplam, v.gruplar.filter((g) => g.yokSayildi === null).length);
    const ys = await tamam<Liste>(c.yazan, 'GET', '/smartes/eksik-emirler?sayfaBoyu=100&eksik=yok-say');
    const y = ys.gruplar.find((g) => g.grup === 'ORN-W84Y')?.yokSayildi;
    assert.deepEqual([ys.toplam, y?.gerekce, y?.kisi], [1, 'ORN deneme parcasi', 'ORN yönetici']);
    await assert.rejects(o().sahip.sorgu("UPDATE smartes_eksik_karari SET gerekce = 'x'"));
    await tamam(c.yazan, 'POST', `${yol}/geri-al`, {});
    assert.equal((await istek(c.yazan, 'POST', `${yol}/geri-al`, {})).statusCode, 409);
    assert.equal(await acilanSayisi(), 1);
    assert.equal(await emirSayisi('ORN-W84Y'), 1);
    assert.equal((await istek(c.yazan, 'POST', `${yol}/yok-say`, { gerekce: 'ORN geç kalan' })).statusCode, 409, 'CORE\'daki grup yok sayılamaz');
  });

  test('4584 (Test d2): üretim emri açma yetkisi olmayan Yok say, Geri al ve elle kartla CORE\'a al yapamaz (403); defter ve emir değişmez', async () => {
    const id = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN izleyici', kullaniciAdi: 'al-izleyici', parola: PAROLA }));
    await o().sahip.sorgu("INSERT INTO rol (kod, ad) VALUES ('al_izleyici', 'al_izleyici')");
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.smartes' FROM rol WHERE kod = 'al_izleyici'");
    await o().sahip.sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'al_izleyici') WHERE kisi_id = $1", [id]);
    const izleyici = await giris('al-izleyici');
    for (const op of ['TRX10', 'ORNFB10', 'TRX20']) await aynaya({ takip: 'ORN-W84Q', stok: 'ORN-SK-1', op });
    const defter = async () => (await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM smartes_eksik_karari WHERE grup = 'ORN-W84Q'"))!.n;
    const yol = '/smartes/eksik-emirler/ORN-W84Q';
    assert.equal((await istek(izleyici, 'POST', `${yol}/yok-say`, { gerekce: 'ORN yetkisiz' })).statusCode, 403);
    assert.equal(await defter(), 0);
    await tamam(c.yazan, 'POST', `${yol}/yok-say`, { gerekce: 'ORN yetkili' });
    assert.equal((await istek(izleyici, 'POST', `${yol}/geri-al`, {})).statusCode, 403);
    assert.equal(await defter(), 1);
    await tamam(c.yazan, 'POST', `${yol}/geri-al`, {});
    assert.equal((await istek(izleyici, 'POST', `${yol}/al`, { elle: [], malzemeId: kart })).statusCode, 403);
    assert.equal(await emirSayisi('ORN-W84Q'), 0);
  });

  test('4584 (Risk): Yok say kilidi tutulurken CORE\'a al bekler, sonra yok sayılmış grubu açmaz', async () => {
    for (const op of ['TRX10', 'ORNFB10', 'TRX20']) await aynaya({ takip: 'ORN-W84Z', stok: 'ORN-SK-1', op });
    let al: Promise<{ statusCode: number }> | null = null;
    let bitti = false;
    await o().vt.tx(async (db) => {
      await eksikGrubuKarari(db, yoneticiId, 'ORN-W84Z', 'yok-say', 'ORN kilit denemesi');
      al = istek(c.yazan, 'POST', '/smartes/eksik-emirler/ORN-W84Z/al', { elle: [] }).then((r) => { bitti = true; return r; });
      await new Promise((r) => setTimeout(r, 400));
      assert.equal(bitti, false, 'kilit tutulurken al bekler');
    });
    assert.equal((await al!).statusCode, 409);
    assert.equal(await emirSayisi('ORN-W84Z'), 0);
  });

  test('4584 md4: SmartES projesi CORE proje koduyla (büyük-küçük harf, boşluk gözetilmeden) eşleşirse emir o projeyle açılır; eşleşmeyen projesiz açılır ve bilgi döner', async () => {
    const projeAc = async (kod: string, durum = 'aktif') => (await o().sahip.tek<{ id: number }>(
      'INSERT INTO projeler_proje (kod, ad, olusturan_id, durum) VALUES ($1, $2, $3, $4) RETURNING id', [kod, `ORN proje ${kod}`, yoneticiId, durum]))!.id;
    const p1 = await projeAc('ORN.P1');
    await projeAc('ORN.P2', 'tamamlandi');
    for (const op of ['TRX10', 'ORNFB10', 'TRX20']) await aynaya({ takip: 'ORN-W4P1', stok: 'ORN-SK-1', op, proje: ' orn.p1' });
    for (const op of ['TRX10', 'ORNFB10', 'TRX20']) await aynaya({ takip: 'ORN-W4P2', stok: 'ORN-SK-1', op, proje: 'ORN.YOK' });
    for (const op of ['TRX10', 'ORNFB10', 'TRX20']) await aynaya({ takip: 'ORN-W4P3', stok: 'ORN-SK-1', op, proje: 'ORN.P2' });
    const v = await tamam<{ gruplar: { grup: string; smartesProje: string | null; coreProje: { id: number; kod: string } | null; projeBilgisi: string | null }[] }>(
      c.yazan, 'GET', '/smartes/eksik-emirler?sayfaBoyu=100');
    const g = (no: string) => v.gruplar.find((x) => x.grup === no);
    assert.deepEqual([g('ORN-W4P1')?.smartesProje, g('ORN-W4P1')?.coreProje?.id, g('ORN-W4P1')?.projeBilgisi], ['orn.p1', p1, null]);
    assert.deepEqual([g('ORN-W4P2')?.coreProje, g('ORN-W4P2')?.projeBilgisi], [null, "SmartES projesi ORN.YOK CORE'da yok; projesiz açılır."]);
    assert.deepEqual([g('ORN-W4P3')?.coreProje, g('ORN-W4P3')?.projeBilgisi], [null, 'CORE projesi ORN.P2 aktif değil; projesiz açılır.']);
    await alimTuru(o().vt, ortami());
    const proje = async (no: string) => (await o().sahip.tek<{ p: number | null }>('SELECT proje_id AS p FROM uretim_emri WHERE smartes_no = $1', [no]))?.p;
    assert.equal(await proje('ORN-W4P1'), p1);
    assert.equal(await proje('ORN-W4P2'), null, 'eşleşmeyen proje alımı durdurmaz');
    assert.equal(await proje('ORN-W4P3'), null);
  });

  test('4584 md4: CORE\'a al penceresinde proje elle seçilir; null projesiz açar; aktif olmayan proje 422', async () => {
    const p = (await o().sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.P9', 'ORN elle', $1) RETURNING id", [yoneticiId]))!.id;
    const bitmis = (await o().sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id, durum) VALUES ('ORN.P8', 'ORN bitmis', $1, 'tamamlandi') RETURNING id", [yoneticiId]))!.id;
    for (const op of ['TRX10', 'ORNFB10', 'TRX20']) await aynaya({ takip: 'ORN-W4E1', stok: 'ORN-SK-1', op, proje: 'ORN.YOK' });
    for (const op of ['TRX10', 'ORNFB10', 'TRX20']) await aynaya({ takip: 'ORN-W4E2', stok: 'ORN-SK-1', op });
    assert.equal((await istek(c.yazan, 'POST', '/smartes/eksik-emirler/ORN-W4E1/al', { elle: [], projeId: bitmis })).statusCode, 422);
    assert.equal(await emirSayisi('ORN-W4E1'), 0);
    await tamam(c.yazan, 'POST', '/smartes/eksik-emirler/ORN-W4E1/al', { elle: [], projeId: p });
    await tamam(c.yazan, 'POST', '/smartes/eksik-emirler/ORN-W4E2/al', { elle: [], projeId: null });
    const proje = async (no: string) => (await o().sahip.tek<{ p: number | null }>('SELECT proje_id AS p FROM uretim_emri WHERE smartes_no = $1', [no]))?.p;
    assert.deepEqual([await proje('ORN-W4E1'), await proje('ORN-W4E2')], [p, null]);
    // Test d3 1: SmartES projesi aktif CORE projesiyle eşleşse de "Projesiz" (null) seçimi geçerlidir; emir projesiz açılır.
    for (const op of ['TRX10', 'ORNFB10', 'TRX20']) await aynaya({ takip: 'ORN-W4E3', stok: 'ORN-SK-1', op, proje: 'orn.p9' });
    const v = await tamam<{ gruplar: { grup: string; coreProje: { id: number } | null }[] }>(c.yazan, 'GET', '/smartes/eksik-emirler?sayfaBoyu=100');
    assert.equal(v.gruplar.find((x) => x.grup === 'ORN-W4E3')?.coreProje?.id, p, 'eşleşme var');
    await tamam(c.yazan, 'POST', '/smartes/eksik-emirler/ORN-W4E3/al', { elle: [], projeId: null });
    assert.equal(await proje('ORN-W4E3'), null);
  });

  test('4584 md4 (Test d3): proje seçenekleri üretim emri açma yetkisi ister (403); yetkili yalnız aktif projeleri görür', async () => {
    const id = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN proje izleyici', kullaniciAdi: 'proje-izleyici', parola: PAROLA }));
    await o().sahip.sorgu("INSERT INTO rol (kod, ad) VALUES ('proje_izleyici', 'proje_izleyici')");
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.smartes' FROM rol WHERE kod = 'proje_izleyici'");
    await o().sahip.sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'proje_izleyici') WHERE kisi_id = $1", [id]);
    const izleyici = await giris('proje-izleyici');
    // Yalnız emir açma yetkili (SmartES eşleme yazma yetkisi yok) kişi listeyi alır.
    const acanId = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN proje acan', kullaniciAdi: 'proje-acan', parola: PAROLA }));
    await o().sahip.sorgu("INSERT INTO rol (kod, ad) VALUES ('proje_acan', 'proje_acan')");
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, i FROM rol, unnest(ARRAY['sayfa.smartes', 'uretim-emirleri.emir-ac']) AS i WHERE kod = 'proje_acan'");
    await o().sahip.sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'proje_acan') WHERE kisi_id = $1", [acanId]);
    const acan = await giris('proje-acan');
    const yol = '/smartes/eksik-emirler/proje-secenekleri';
    assert.equal((await istek(izleyici, 'GET', yol)).statusCode, 403);
    const v = await tamam<{ projeler: { id: number; kod: string }[] }>(acan, 'GET', yol);
    const durumlar = await o().sahip.sorgu<{ id: number; durum: string }>('SELECT id, durum FROM projeler_proje');
    const aktifler = new Set(durumlar.filter((d) => d.durum === 'aktif').map((d) => d.id));
    assert.ok(v.projeler.length > 0);
    assert.ok(v.projeler.every((x) => aktifler.has(x.id)), 'yalnız aktif');
    assert.ok(durumlar.some((d) => d.durum !== 'aktif' && !v.projeler.some((x) => x.id === d.id)), 'aktif olmayan proje listede yok');
  });

  test('4583: sekme SmartES bilgilerini grup değeri olarak verir (tekil istasyon/makine, en çok üretilen ve ilerleme, en erken tarih, en geç güncelleme; pasif satır sayılmaz)', async () => {
    const ham = (no: string, yuzde: string, bitis: string) => ({ WORKORDER_NO: no, COMPLETED_PERCENTAGE_BY_PIECE: yuzde, ESTIMATED_END_DATETIME: bitis });
    const s1 = await aynaya({ takip: 'ORN-T9', stok: 'ORN-SK-YOK', op: 'TRX10', ham: ham('ORN-9A', '40', '2026-12-20T10:00:00') });
    const s2 = await aynaya({ takip: 'ORN-T9', stok: 'ORN-SK-YOK', op: 'TRX20', ham: ham('ORN-9B', '70', '2026-12-22T10:00:00') });
    const s3 = await aynaya({ takip: 'ORN-T9', stok: 'ORN-SK-YOK', op: 'TRX30' });
    const pasif = await aynaya({ takip: 'ORN-T9', stok: 'ORN-SK-YOK', op: 'TRX40', ham: ham('ORN-9D', '99', '2027-01-30T10:00:00') });
    const yaz = (id: number, d: { ist: string | null; mak: string | null; ur: number; tarih: string; ilk: string; gun: string | null }) => o().sahip.sorgu(
      `UPDATE smartes_is_emri SET istasyon = $2, makine = $3, uretilen = $4, is_emri_tarihi = $5, ilk_okuma = $6, smartes_guncelleme = $7 WHERE smartes_id = $1`,
      [id, d.ist, d.mak, d.ur, d.tarih, d.ilk, d.gun]);
    await yaz(s1, { ist: 'ORN-IST1', mak: 'ORN-CNC1', ur: 4, tarih: '2026-12-11T06:00:00Z', ilk: '2026-12-12T06:00:00Z', gun: '2026-12-15T09:00:00Z' });
    await yaz(s2, { ist: 'ORN-IST1', mak: '  ', ur: 7, tarih: '2026-12-10T06:00:00Z', ilk: '2026-12-13T06:00:00Z', gun: '2026-12-16T09:00:00Z' });
    await yaz(s3, { ist: 'ORN-IST2', mak: 'ORN-CNC2', ur: 0, tarih: '2026-12-12T06:00:00Z', ilk: '2026-12-11T06:00:00Z', gun: null });
    await yaz(pasif, { ist: 'ORN-IST9', mak: 'ORN-CNC9', ur: 50, tarih: '2026-12-01T06:00:00Z', ilk: '2026-12-01T06:00:00Z', gun: '2026-12-30T09:00:00Z' });
    await o().sahip.sorgu('UPDATE smartes_is_emri SET pasif = true WHERE smartes_id = $1', [pasif]);
    try {
      const v = await tamam<{ gruplar: Record<string, unknown>[] }>(c.yazan, 'GET', '/smartes/eksik-emirler?sayfaBoyu=100');
      const g = v.gruplar.find((x) => x['grup'] === 'ORN-T9')!;
      assert.deepEqual([g['istasyonlar'], g['makineler']], [['ORN-IST1', 'ORN-IST2'], ['ORN-CNC1', 'ORN-CNC2']], 'tekil, boş metin yok, pasif satırınki yok');
      assert.deepEqual([g['uretilen'], g['ilerleme']], [7, 70], 'en çok; pasif satırın 50 ve %99 sayılmaz');
      assert.deepEqual([g['isEmriTarihi'], g['ilkGorulme']], ['2026-12-10T06:00:00.000Z', '2026-12-11T06:00:00.000Z'], 'en erken');
      assert.equal(g['sonGuncelleme'], '2026-12-16T09:00:00.000Z', 'en geç; boş güncelleme atlanır');
      assert.equal(new Date(String(g['tahminiBitis'])).getTime(), new Date('2026-12-22T07:00:00Z').getTime(), 'en geç tahmini bitiş (tesis saati)');
      const bos = v.gruplar.find((x) => x['grup'] === 'ORN-T2')!;
      assert.deepEqual([bos['uretilen'], bos['ilerleme'], bos['tahminiBitis'], bos['sonGuncelleme']], [null, null, null, null], 'okunmayan bilgi null, sıfır uydurulmaz');
    } finally {
      await o().sahip.sorgu('DELETE FROM smartes_is_emri WHERE smartes_id = ANY($1::bigint[])', [[s1, s2, s3, pasif]]);
    }
  });

  test('4556: CORE\'a al eksikli grupta emir açmaz ve eksiği döner; alınmış grupta 409; elle bağ kuralları 422, geçerli elle bağla emir açar, açan basan kişi', async () => {
    const al = (grup: string, elle: { smartesId: number; opNo: number }[] = []) => istek(c.yazan, 'POST', `/smartes/eksik-emirler/${encodeURIComponent(grup)}/al`, { elle });
    const b2 = await al('ORN-T2');
    assert.equal(b2.statusCode, 200, b2.body);
    assert.deepEqual(b2.json(), { tur: 'bekle', eksikler: ['kart-yok'] });
    const b1 = await al('ORN-T1');
    assert.equal(b1.statusCode, 409, b1.body);
    assert.match(b1.body, /Zaten alındı: /);
    const v = await tamam<EksikCevap>(c.yazan, 'GET', '/smartes/eksik-emirler?sayfaBoyu=100');
    const t4 = v.gruplar.find((g) => g.grup === 'ORN-T4')!;
    const [r1, r2, r3] = [...t4.rota!].sort((x, y) => x.sira - y.sira);
    const [s10, s20, s30] = t4.satirlar;
    const red = async (elle: { smartesId: number; opNo: number }[], ileti: RegExp) => {
      const r = await al('ORN-T4', elle);
      assert.equal(r.statusCode, 422, r.body);
      assert.match(r.body, ileti);
    };
    await red([{ smartesId: 999_999, opNo: r1!.opNo }], /bekleyen satırı değil/);
    await red([{ smartesId: s30!.smartesId, opNo: 9990 }], /rotasında yok/);
    await red([{ smartesId: s20!.smartesId, opNo: r2!.opNo }, { smartesId: s30!.smartesId, opNo: r2!.opNo }], /birden çok/);
    await red([{ smartesId: s30!.smartesId, opNo: r2!.opNo }], /rota sırasında ilerlemiyor/);
    assert.equal(await emirSayisi('ORN-T4'), 0, 'reddedilen istek emir açmaz');
    // TRX20 freze adımına (başka tip) elle; TRX30 kuralla kalan torna adımına: sıra 1-2-3, uyarıyla geçer.
    const ok = await al('ORN-T4', [{ smartesId: s20!.smartesId, opNo: r2!.opNo }]);
    assert.equal(ok.statusCode, 200, ok.body);
    const c4 = ok.json() as { tur: string; emir: { id: number; no: string }; uyarilar: string[] };
    assert.equal(c4.tur, 'acildi');
    assert.equal(c4.uyarilar.length, 1);
    const adimlar = await o().sahip.sorgu<{ op: number; smartes: string }>(
      'SELECT op_no AS op, smartes_id::text AS smartes FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [c4.emir.id]);
    assert.deepEqual(adimlar.map((x) => [x.op, Number(x.smartes)]), [[r1!.opNo, s10!.smartesId], [r2!.opNo, s20!.smartesId], [r3!.opNo, s30!.smartesId]]);
    assert.equal((await o().sahip.tek<{ k: number }>('SELECT acan_id AS k FROM uretim_emri WHERE id = $1', [c4.emir.id]))?.k, yoneticiId);
    const iz = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM denetim_kaydi WHERE govde::text LIKE '%elleBag%' AND govde::text LIKE '%ORN-T4%'");
    assert.ok((iz?.n ?? 0) >= 1, 'elle bağ denetim kaydında');
    assert.equal((await al('ORN-T4')).statusCode, 409, 'ikinci basış ikinci emir açmaz');
    assert.equal(await emirSayisi('ORN-T4'), 1);
  });

  test('4556: Karta bağla grubun SmartES kodunu karta yazar ve eksik ilerler; başka kodu olan kartın üstüne yazmaz', async () => {
    const bagla = (grup: string, malzemeId: number) => istek(c.yazan, 'POST', `/smartes/eksik-emirler/${grup}/karta-bagla`, { malzemeId });
    const dolu = await kartAc('ORN-BASKA', 'ORN dolu kart');
    const red = await bagla('ORN-T2', dolu);
    assert.equal(red.statusCode, 409, red.body);
    assert.match(red.body, /zaten ORN-BASKA/);
    const bos = await kartAc(null, 'ORN boş kart');
    const ok = await bagla('ORN-T2', bos);
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal((await o().sahip.tek<{ k: string | null }>('SELECT smartes_kodu AS k FROM malzeme_katalog_karti WHERE no = $1', [bos]))?.k, 'ORN-YOK');
    const v = await tamam<EksikCevap>(c.yazan, 'GET', '/smartes/eksik-emirler?sayfaBoyu=100');
    assert.deepEqual(v.gruplar.find((g) => g.grup === 'ORN-T2')?.eksikler, ['rota-yok'], 'kart bulundu, sıradaki eksik rota');
  });

  test('4556: tur ile CORE\'a al aynı grubu aynı anda açmaz (grup kilidi): tek emir', async () => {
    for (const op of ['TRX10', 'ORNFB10', 'TRX20']) await aynaya({ takip: 'ORN-T49', stok: 'ORN-SK-1', op });
    const [r] = await Promise.all([
      istek(c.yazan, 'POST', '/smartes/eksik-emirler/ORN-T49/al', { elle: [] }),
      alimTuru(o().vt, ortami()),
    ]);
    assert.ok(r.statusCode === 200 || r.statusCode === 409, r.body);
    assert.equal(await emirSayisi('ORN-T49'), 1);
  });

  test('SmartES\'ten gelen emrin adımları SmartES\'e geri gönderilmez', async () => {
    sahte.isleyiciler.set('OperationList', () => ({ tur: 'tablo', satirlar: [{ CODE: 'TRX10', NAME: 'ORN' }, { CODE: 'ORNFB20', NAME: 'ORN' }, { CODE: 'TRX30', NAME: 'ORN' }] }));
    await gonderimTuru(o().vt, ortami());
    const giden = await o().sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM smartes_giden g JOIN uretim_emirleri_is_emri i ON i.id = g.is_emri_id JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE e.acilis_kaynagi = 'smartes'");
    assert.equal(giden?.n, 0);
    assert.ok(!sahte.cagrilar.some((x) => x.metot === 'WorkOrdersCreateUpdate'));
  });

  test('4584: rotanın bir kısmını taşıyan iş emri turda açılmaz (parca-is-emri); elle bağla emri bütün adımlarla, yalnız satırlı adımlar bağlı açar (4607 a)', async () => {
    const a = await aynaya({ takip: 'ORN-T8', stok: 'ORN-SK-1', op: 'TRX10' });
    const b = await aynaya({ takip: 'ORN-T8', stok: 'ORN-SK-1', op: 'ORNFB10' });
    assert.equal(await acilanSayisi(), 0);
    assert.deepEqual((await satir(a))?.eksikler, ['parca-is-emri']);
    await tamam(c.yazan, 'POST', '/smartes/eksik-emirler/ORN-T8/al', { elle: [{ smartesId: a, opNo: 10 }, { smartesId: b, opNo: 20 }] });
    const adimlar = await o().sahip.sorgu<{ tip: number; bag: string | null }>(
      "SELECT i.operasyon_tipi_id AS tip, i.smartes_id::text AS bag FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE e.smartes_no = 'ORN-T8' ORDER BY i.sira");
    assert.deepEqual(adimlar.map((x) => [x.tip, x.bag]), [[tip.a, String(a)], [tip.b, String(b)], [tip.a, null]]);
  });

  test('kartın SmartES\'e gitmemiş açık CORE emri grubu bekletir; emir SmartES\'e gitmişse (aynı iş orada) grup açılır', async () => {
    const kart2 = await kartAc('ORN-SK-2', 'ORN halka 2');
    const rev = await yururlugeAl(kart2, [tip.a]);
    const acilan = await tamam<{ isEmriIdleri: number[] }>(c.yazan, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { adet: 3, teslim: null, emirTuru: 'stok', rotaElle: true });
    const t = await aynaya({ takip: 'ORN-T7', stok: 'ORN-SK-2', op: 'TRX10' });
    await alimTuru(o().vt, ortami());
    const no = (await o().sahip.tek<{ no: string }>('SELECT e.emir_no AS no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [acilan.isEmriIdleri[0]]))!.no;
    assert.deepEqual((await satir(t))?.eksikler, [`core-acik-emir: ${no} (SmartES'e gitmedi)`]);
    await o().sahip.sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, son_deneme) VALUES ($1, 'ORN-W-CORE', 'gonderildi', now())", [acilan.isEmriIdleri[0]]);
    assert.equal(await acilanSayisi(), 1);
    assert.equal(await emirSayisi('ORN-T7'), 1);
  });

  // 4598: çift sayım denetimi emir düzeyinde; elle "Bu ayrı bir iş" yalnız bu eksiği, yalnız o istekte, gerekçeyle geçer.
  const emirAc = async (rev: number) => tamam<{ id: number; isEmriIdleri: number[] }>(c.yazan, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { adet: 3, teslim: null, emirTuru: 'stok', rotaElle: true });
  const emirNo = async (isEmriId: number) => (await o().sahip.tek<{ no: string }>(
    'SELECT e.emir_no AS no FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE i.id = $1', [isEmriId]))!.no;
  const gonderildi = (isEmriId: number) => o().sahip.sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, son_deneme) VALUES ($1, $2, 'gonderildi', now())", [isEmriId, `ORN-G-${String(isEmriId)}`]);

  test('4598: bir adımı SmartES\'e gönderilmiş (gerisi gönderilmeyen) açık emir, ilk adımı bitmiş olsa da aynı parçanın SmartES grubunu bloklamaz', async () => {
    const kart = await kartAc('ORN-SK-98A', 'ORN halka 98a');
    const rev = await yururlugeAl(kart, [tip.a, tip.a]);
    const acilan = await emirAc(rev);
    await gonderildi(acilan.isEmriIdleri[0]!);
    // Gönderilen adım bittiyse plan listesinden düşer; emir yine "SmartES'e gitmiş" sayılır.
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 3 WHERE id = $1", [acilan.isEmriIdleri[0]]);
    const t = await aynaya({ takip: 'ORN-T98A', stok: 'ORN-SK-98A', op: 'TRX10' });
    await aynaya({ takip: 'ORN-T98A', stok: 'ORN-SK-98A', op: 'TRX20' });
    await alimTuru(o().vt, ortami());
    assert.equal(await emirSayisi('ORN-T98A'), 1, (await satir(t))?.eksikler.join(', '));
  });

  test('4598: hiç gönderilmemiş açık emir grubu emir numarasıyla bekletir; "ayrı iş" gerekçesiz 422, turda hiç geçmez, gerekçeyle açar ve izi yazar', async () => {
    const kart = await kartAc('ORN-SK-98B', 'ORN halka 98b');
    const rev = await yururlugeAl(kart, [tip.a]);
    const acilan = await emirAc(rev);
    const no = await emirNo(acilan.isEmriIdleri[0]!);
    const t = await aynaya({ takip: 'ORN-T98B', stok: 'ORN-SK-98B', op: 'TRX10' });
    // Yalnız hatada kalmış (hiç başarıyla gitmemiş) gönderim emri "SmartES'e gitmiş" yapmaz.
    await o().sahip.sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, son_deneme, son_hata, sonraki_deneme) VALUES ($1, 'ORN-G-HATA', 'hata', now(), 'ORN hata', now())", [acilan.isEmriIdleri[0]]);
    await alimTuru(o().vt, ortami());
    assert.deepEqual((await satir(t))?.eksikler, [`core-acik-emir: ${no} (SmartES'e gitmedi)`]);
    const liste = await tamam<{ gruplar: { grup: string; acikEmirler: { no: string; adet: number; durum: string }[] }[] }>(c.yazan, 'GET', '/smartes/eksik-emirler?sayfaBoyu=100');
    assert.deepEqual(liste.gruplar.find((g) => g.grup === 'ORN-T98B')?.acikEmirler.map((e) => [e.no, e.adet, e.durum]), [[no, 3, 'planli']]);
    const yol = '/smartes/eksik-emirler/ORN-T98B/al';
    for (const gerekce of ['', '  kısa   ', ' ORN 9 kar ']) assert.equal((await istek(c.yazan, 'POST', yol, { elle: [], ayriIs: { gerekce } })).statusCode, 422, gerekce);
    assert.equal((await tamam<{ tur: string }>(c.yazan, 'POST', yol, { elle: [] })).tur, 'bekle', 'işaretsiz CORE\'a al geçmez');
    await alimTuru(o().vt, ortami());
    assert.equal(await emirSayisi('ORN-T98B'), 0, 'tur bu eksiği hiç geçmez');
    const r = await tamam<{ tur: string; emir: { no: string } }>(c.yazan, 'POST', yol, { elle: [], ayriIs: { gerekce: ' ORN 10 kar ' } });
    assert.equal(r.tur, 'acildi', 'tam 10 karakter yeter');
    const emir = await o().sahip.tek<{ aciklama: string | null }>("SELECT aciklama FROM uretim_emri WHERE smartes_no = 'ORN-T98B'");
    assert.equal(emir?.aciklama, `Aynı parçanın açık emrine rağmen açıldı (${no}): ORN 10 kar`);
    const iz = await o().sahip.tek<{ g: { _ek?: Record<string, unknown>[] } }>(
      "SELECT govde AS g FROM denetim_kaydi WHERE yol = '/smartes/eksik-emirler/:grup/al' AND govde::text LIKE '%ORN-T98B%' AND govde::text LIKE '%engelleyenEmirler%' ORDER BY id DESC LIMIT 1");
    const ek = JSON.stringify(iz?.g ?? null);
    for (const p of [no, 'ORN 10 kar', r.emir.no, 'ORN-T98B']) assert.ok(ek.includes(p), `${p} izde: ${ek}`);
  });

  test('4598: pencere açıkken engel kalkarsa "ayrı iş" işareti iz ve açıklama yazmadan normal açar', async () => {
    const kart = await kartAc('ORN-SK-98E', 'ORN halka 98e');
    const rev = await yururlugeAl(kart, [tip.a]);
    const acilan = await emirAc(rev);
    const t = await aynaya({ takip: 'ORN-T98E', stok: 'ORN-SK-98E', op: 'TRX10' });
    await alimTuru(o().vt, ortami());
    assert.ok((await satir(t))?.eksikler[0]?.startsWith('core-acik-emir'));
    await gonderildi(acilan.isEmriIdleri[0]!);
    const r = await tamam<{ tur: string }>(c.yazan, 'POST', '/smartes/eksik-emirler/ORN-T98E/al', { elle: [], ayriIs: { gerekce: 'ORN ayrı iş denemesi' } });
    assert.equal(r.tur, 'acildi');
    const emir = await o().sahip.tek<{ aciklama: string | null }>("SELECT aciklama FROM uretim_emri WHERE smartes_no = 'ORN-T98E'");
    assert.equal(emir?.aciklama ?? null, null);
    const iz = await o().sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM denetim_kaydi WHERE govde::text LIKE '%ORN-T98E%' AND govde::text LIKE '%engelleyenEmirler%'");
    assert.equal(iz?.n, 0);
  });

  test('4598: kart ya da rota adımı eksik grupta "ayrı iş" emri açmaz; öteki eksikler durdurur', async () => {
    await aynaya({ takip: 'ORN-T98C', stok: 'ORN-SK-98C-YOK', op: 'TRX10' });
    const r = await tamam<{ tur: string; eksikler: string[] }>(c.yazan, 'POST', '/smartes/eksik-emirler/ORN-T98C/al', { elle: [], ayriIs: { gerekce: 'ORN ayrı iş denemesi' } });
    assert.deepEqual([r.tur, r.eksikler], ['bekle', ['kart-yok']]);
    const kart = await kartAc('ORN-SK-98D', 'ORN halka 98d');
    const rev = await yururlugeAl(kart, [tip.a]);
    await emirAc(rev);
    await aynaya({ takip: 'ORN-T98D', stok: 'ORN-SK-98D', op: 'ZZZ10' });
    const d = await tamam<{ tur: string; eksikler: string[] }>(c.yazan, 'POST', '/smartes/eksik-emirler/ORN-T98D/al', { elle: [], ayriIs: { gerekce: 'ORN ayrı iş denemesi' } });
    assert.equal(d.tur, 'bekle');
    assert.ok(d.eksikler.includes('operasyon-tipi') && !d.eksikler.some((e) => e.startsWith('core-acik-emir')), d.eksikler.join(', '));
    assert.equal(await emirSayisi('ORN-T98D'), 0);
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
    for (const op of ['ORNFB10', 'TRX20']) await aynaya({ takip: 'ORN-T10', stok: 'ORN-SK-1', op });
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

  // 4531 D3c2: senkron açılışından önceki ilerleme (taban) emir açılırken geçmiş giriş yoluyla (kaynak 'gecmis', stok olayı yok) bir kez
  // yazılır; açılıştan önce bitmiş ara adım tamam olur; tüketen adımın öncülden taşıdığı parça açılış devri olarak stoğa girer.
  const tabanVer = (id: number, taban: number, bitti = false) => o().sahip.sorgu(
    `UPDATE smartes_is_emri SET taban_uretilen = $2, uretilen = $2, bitti = $3, durum = CASE WHEN $3 THEN 'kapandi' ELSE durum END WHERE smartes_id = $1`, [id, taban, bitti]);
  const emirAdimlari = async (no: string) => o().sahip.sorgu<{ id: number; durum: string; saglam: number | null }>(
    `SELECT i.id, i.durum, i.saglam_adet AS saglam FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE e.smartes_no = $1 ORDER BY i.sira`, [no]);
  const tabanSayimlari = async (no: string) => (await o().sahip.sorgu<{ adim: number; adet: number; kaynak: string; kisi: number }>(
    `SELECT s.is_emri_id AS adim, s.adet, s.kaynak, s.kisi_id AS kisi FROM uretim_sayimi s JOIN uretim_emri e ON e.id = s.emir_id WHERE e.smartes_no = $1 ORDER BY s.id`, [no]));
  const devirler = async (no: string) => (await o().sahip.sorgu<{ miktar: string; malzeme: number; statu: number | null; aciklama: string }>(
    `SELECT h.miktar::text AS miktar, h.malzeme_id AS malzeme, h.hedef_statu_id AS statu, h.aciklama FROM stok_hareketi h JOIN uretim_emri e ON e.id = h.uretim_emri_id
      WHERE e.smartes_no = $1 AND h.aciklama LIKE 'SmartES açılış devri%' ORDER BY h.id`, [no])).map((x) => ({ ...x, miktar: Number(x.miktar) }));
  const yazilan = async (ids: number[]) => (await o().sahip.sorgu<{ y: string | null }>(
    'SELECT taban_yazilan::text AS y FROM smartes_is_emri WHERE smartes_id = ANY($1) ORDER BY array_position($1, smartes_id)', [ids])).map((x) => (x.y === null ? null : Number(x.y)));

  test('4531 D3c2: açılış öncesi ilerleme emre bir kez geçmiş sayım olarak yazılır; bitmiş ara adım kapanır, son adım açık kalır; öncülden taşınan parça devir olarak stoğa girer', async () => {
    const a10 = await aynaya({ takip: 'ORN-T20', stok: 'ORN-SK-1', op: 'TRX10', adet: 20 });
    const b10 = await aynaya({ takip: 'ORN-T20', stok: 'ORN-SK-1', op: 'ORNFB10', adet: 20 });
    const a20 = await aynaya({ takip: 'ORN-T20', stok: 'ORN-SK-1', op: 'TRX20', adet: 20 });
    await tabanVer(a10, 10, true);
    await tabanVer(b10, 6);
    await tabanVer(a20, 2, true);
    assert.equal(await acilanSayisi(), 1);
    const adimlar = await emirAdimlari('ORN-T20');
    assert.deepEqual(await tabanSayimlari('ORN-T20'), adimlar.map((a, i) => ({ adim: a.id, adet: [10, 6, 2][i], kaynak: 'gecmis', kisi: yoneticiId })));
    assert.deepEqual(adimlar.map((a) => [a.durum, a.saglam]), [['tamam', 10], ['bekliyor', null], ['bekliyor', null]], 'bitmiş ara adım kapanır, bitmiş son adım açık kalır');
    assert.deepEqual(await yazilan([a10, b10, a20]), [10, 6, 2]);
    // 4619: bekleyen adımların tabanı ilerlemede görünür (durum değişmez).
    const emirId = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emri WHERE smartes_no = 'ORN-T20'"))!.id;
    const durum = await tamam<{ adimlar: { durum: string; yapilan: number }[] }>(c.yazan, 'GET', `/adimli-emirler/${String(emirId)}/adim-durumu`);
    assert.deepEqual(durum.adimlar.map((a) => [a.durum, a.yapilan]), [['tamam', 10], ['bekliyor', 6], ['bekliyor', 2]]);
    // Devir: OP adım 2 için öncül 10 - 6 = 4, adım 3 için 6 - 2 = 4; öncülsüz ilk adımın hammaddesi girmez.
    const d = await devirler('ORN-T20');
    assert.deepEqual(d.map((x) => [x.miktar, x.malzeme]), [[4, hammadde], [4, hammadde]]);
    assert.ok(d.every((x) => x.statu !== null), 'devir öncülün statüsüne girer');
    // Devir Logo'ya giden malzeme fişine bağlanmaz (Logo'da karşılığı olmayan maliyetsiz giriş).
    assert.equal((await o().sahip.tek<{ n: number }>(
      `SELECT count(*)::int AS n FROM stok_malzeme_fisi_hareketi fh JOIN stok_hareketi h ON h.id = fh.hareket_id JOIN uretim_emri e ON e.id = h.uretim_emri_id
        WHERE e.smartes_no = 'ORN-T20' AND h.aciklama LIKE 'SmartES açılış devri%'`))?.n, 0);
    for (const id of [a10, b10, a20]) assert.deepEqual((await satir(id))?.eksikler, []);
    // İkinci tur ve sonradan değişen ayna tabanı yeniden yazmaz.
    await o().sahip.sorgu('UPDATE smartes_is_emri SET taban_uretilen = 9 WHERE smartes_id = $1', [b10]);
    await alimTuru(o().vt, ortami());
    assert.equal((await tabanSayimlari('ORN-T20')).length, 3);
    assert.equal((await devirler('ORN-T20')).length, 2);
    assert.deepEqual(await yazilan([a10, b10, a20]), [10, 6, 2]);
  });

  // 4607 a (Risk D2b notu 2): yalnız freze satırı gelen grupta torna adımları CORE'da sayılır. İlk torna adımının tabanı freze adımından
  // türer; son adım CORE adımı olduğundan tabanı yazılmaz ama freze adımını açılıştan önce geçmiş parça devir olarak stoğa girer (CORE
  // son adımı bu parçayı tüketir). İkinci tur ne sayımı ne devri yineler.
  test('4607: son adım CORE adımıysa öncülünü açılıştan önce geçmiş parça bir kez devir olarak girer; türetilmiş taban yinelenmez', async () => {
    const b10 = await aynaya({ takip: 'ORN-T4607', stok: 'ORN-SK-1', op: 'ORNFB10', adet: 20 });
    await tabanVer(b10, 6);
    assert.equal(await acilanSayisi(), 1);
    const adimlar = await emirAdimlari('ORN-T4607');
    assert.equal(adimlar.length, 3);
    assert.deepEqual((await tabanSayimlari('ORN-T4607')).map((x) => [x.adim, x.adet]), [[adimlar[0]!.id, 6], [adimlar[1]!.id, 6]]);
    assert.deepEqual((await devirler('ORN-T4607')).map((x) => [x.miktar, x.malzeme]), [[6, hammadde]]);
    await alimTuru(o().vt, ortami());
    assert.equal((await tabanSayimlari('ORN-T4607')).length, 2);
    assert.equal((await devirler('ORN-T4607')).length, 1);
  });

  // 4619: SmartES'ten alınan emir SmartES'e gitmez; rozet giden kaydı aramaz ("Sırada" demez). Bağlı adım SmartES'ten (iş emri no
  // ipucunda), bağsız adım CORE'da sayılır; emrin toplamı sahibini söyler (4850: yeni emrin sahibi varsayılan CORE'dur).
  test('4619: SmartES\'ten alınan emrin rozeti sahibini söyler; bağsız adım CORE\'da sayılır; hiçbir adım sırada değil', async () => {
    await aynaya({ takip: 'ORN-T4619', stok: 'ORN-SK-1', op: 'ORNFB10', adet: 20 });
    await ayar('smartes.baglanti', true);
    assert.equal(await acilanSayisi(), 1);
    const emir = (await o().sahip.tek<{ id: number; no: string }>(
      "SELECT e.id, s.smartes_no AS no FROM uretim_emri e JOIN smartes_is_emri s ON s.smartes_no = e.smartes_no WHERE s.takip_no = 'ORN-T4619'"))!;
    const r = await tamam<{ emirler: { toplam: { durum: string | null; gonderilen: number; toplam: number }; adimlar: { opNo: number; durum: string | null; gonderilmez: string | null; smartesNo: string | null }[] }[] }>(
      c.yazan, 'GET', `/smartes/emir-durumlari?emir=${String(emir.id)}`);
    const e = r.emirler[0]!;
    assert.deepEqual([e.toplam.durum, e.toplam.toplam], ['core-yonetir-al', 1]);
    assert.deepEqual(e.adimlar.map((a) => [a.durum, a.gonderilmez, a.smartesNo]), [[null, 'core-adimi', null], ['smartesten', null, emir.no], [null, 'core-adimi', null]]);
    // Uyarı: açık SmartES emri varken "Üretim sayıları" elle ise sayfa uyarır; 5 dk iken uyarmaz.
    const uyari = async (): Promise<string | undefined> => (await tamam<{ akislar: { anahtar: string; uyari?: string }[] }>(c.yazan, 'GET', '/smartes/yonetim'))
      .akislar.find((a) => a.anahtar === 'is-emri-durumu')?.uyari;
    await ayar('smartes.is-emri-durumu-sikligi', 'elle');
    assert.equal(await uyari(), 'Adetler kendiliğinden gelmez; sıklığı 5 dk yapın.');
    await ayar('smartes.is-emri-durumu-sikligi', '5dk');
    assert.equal(await uyari(), undefined);
    // Test T1: yalnız CORE emri açıkken ve SmartES emri iptal edilmişken uyarı yok; uyarı yalnız "Üretim sayıları" akışındadır.
    await ayar('smartes.is-emri-durumu-sikligi', 'elle');
    await ayar('smartes.durus-sikligi', 'elle');
    const tumu = async () => (await tamam<{ akislar: { anahtar: string; uyari?: string }[] }>(c.yazan, 'GET', '/smartes/yonetim')).akislar.filter((a) => a.uyari !== undefined).map((a) => a.anahtar);
    assert.deepEqual(await tumu(), ['is-emri-durumu']);
    const rev = await yururlugeAl(await kartAc('ORN-SK-4619C', 'ORN halka 4619c'), [tip.a]);
    await emirAc(rev);
    // SmartES emri CORE'da iptal edilemez (kapı): süitteki bütün açık SmartES emirleri tetik işaretiyle iptal görünür, sonra geri alınır.
    const durumlar = await o().sahip.sorgu<{ id: number; durum: string }>("SELECT id, durum FROM uretim_emri WHERE acilis_kaynagi = 'smartes' AND durum IN ('planli', 'basladi')");
    assert.ok(durumlar.some((x) => x.id === emir.id));
    const yaz = (sql: string) => o().sahip.sorgu(`DO $$ BEGIN PERFORM set_config('tmiv2.smartes_yazar', 'evet', true); ${sql}; END $$`);
    const idler = durumlar.map((x) => String(x.id)).join(',');
    await yaz(`UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id IN (${idler})`);
    try {
      assert.deepEqual(await tumu(), [], 'açık emir yalnız CORE emri; iptal edilmiş SmartES emri sayılmaz');
    } finally {
      for (const x of durumlar) await yaz(`UPDATE uretim_emri SET durum = '${x.durum}', iptal = NULL WHERE id = ${String(x.id)}`);
    }
    await ayar('smartes.is-emri-durumu-sikligi', '5dk');
    await ayar('smartes.durus-sikligi', '15dk');
  });

  test('4607: rotada olmayan opNo ile SmartES emri açılmaz (karar ile açılış arasında rota değişirse)', async () => {
    const kullanici = (await kullaniciYukle(o().vt, yoneticiId))!;
    await assert.rejects(o().vt.tx((db) => smartesEmriAc(db, kullanici, { malzemeId: kart, adet: 5, teslim: null, smartesNo: 'ORN-T4607R', adimlar: [{ opNo: 999, smartesId: 1 }] })),
      /rota adımı bulunamadı/);
    assert.equal(await emirSayisi('ORN-T4607R'), 0);
  });

  test('4531 D3c2: taban 0 sayım ve devir yazmaz; öncül tabanı küçükse devir yok; D3c2\'den önce açılmış emrin tabanı sonraki turda bir kez tamamlanır', async () => {
    const a10 = await aynaya({ takip: 'ORN-T21', stok: 'ORN-SK-1', op: 'TRX10', adet: 20 });
    const b10 = await aynaya({ takip: 'ORN-T21', stok: 'ORN-SK-1', op: 'ORNFB10', adet: 20 });
    const a20 = await aynaya({ takip: 'ORN-T21', stok: 'ORN-SK-1', op: 'TRX20', adet: 20 });
    assert.equal(await acilanSayisi(), 1);
    assert.deepEqual(await tabanSayimlari('ORN-T21'), []);
    assert.deepEqual(await yazilan([a10, b10, a20]), [0, 0, 0]);
    await assert.rejects(o().sahip.sorgu('UPDATE smartes_is_emri SET taban_yazilan = -1 WHERE smartes_id = $1', [a10]), /smartes_is_emri_taban_yazilan/);
    // Tabanı yazılmamış (D3c2 öncesi) emir: öncül 5, adım 2 8 (devir yok), adım 3 3 (devir 5).
    await o().sahip.sorgu('UPDATE smartes_is_emri SET taban_yazilan = NULL WHERE smartes_id = ANY($1)', [[a10, b10, a20]]);
    await tabanVer(a10, 5);
    await tabanVer(b10, 8);
    await tabanVer(a20, 3);
    await alimTuru(o().vt, ortami());
    assert.deepEqual((await tabanSayimlari('ORN-T21')).map((x) => x.adet), [5, 8, 3]);
    assert.deepEqual((await devirler('ORN-T21')).map((x) => x.miktar), [5]);
    await alimTuru(o().vt, ortami());
    assert.deepEqual((await tabanSayimlari('ORN-T21')).map((x) => x.adet), [5, 8, 3]);
    assert.deepEqual(await yazilan([a10, b10, a20]), [5, 8, 3]);
  });

  test('4531 D3c2: taban ya da devir yazılamazsa emir de açılmaz (aynı kayıt noktası); engel kalkınca emir tabanıyla açılır', async () => {
    // Devir hareketi reddedilir: taban yazımı kayıt noktasında geri alınır.
    await o().sahip.sorgu(`CREATE FUNCTION orn_devir_reddi() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.aciklama LIKE 'SmartES açılış devri%' THEN RAISE EXCEPTION 'ORN devir reddi' USING ERRCODE = 'check_violation', CONSTRAINT = 'orn_devir_reddi'; END IF;
      RETURN NEW; END $$`);
    await o().sahip.sorgu('CREATE TRIGGER orn_devir_reddi BEFORE INSERT ON stok_hareketi FOR EACH ROW EXECUTE FUNCTION orn_devir_reddi()');
    try {
      const a10 = await aynaya({ takip: 'ORN-T22', stok: 'ORN-SK-1', op: 'TRX10', adet: 20 });
      const b10 = await aynaya({ takip: 'ORN-T22', stok: 'ORN-SK-1', op: 'ORNFB10', adet: 20 });
      const a20 = await aynaya({ takip: 'ORN-T22', stok: 'ORN-SK-1', op: 'TRX20', adet: 20 });
      await tabanVer(a10, 7);
      await tabanVer(b10, 2);
      // Kural reddi grubun kayıt noktasında kalır: emir açılmaz, tabansız açık emir de kalmaz; satır nedeniyle bekler.
      await alimTuru(o().vt, ortami());
      assert.equal(await emirSayisi('ORN-T22'), 0);
      assert.deepEqual(await yazilan([a10, b10, a20]), [null, null, null]);
      assert.match((await satir(a10))?.eksikler[0] ?? '', /^acilamadi: /);
    } finally {
      await o().sahip.sorgu('DROP TRIGGER orn_devir_reddi ON stok_hareketi');
      await o().sahip.sorgu('DROP FUNCTION orn_devir_reddi()');
    }
    assert.equal(await acilanSayisi(), 1);
    assert.deepEqual((await tabanSayimlari('ORN-T22')).map((x) => x.adet), [7, 2]);
  });

  test('4531 D3c2: devirden sonra ardılın SmartES sayımı öncülden taşınan parçayı tüketir (girdi eksik reddi yok); devirsiz aynı sayım reddedilir', async () => {
    // Yalnız ilk adımın hammaddesi olan rota: ara adım öncülün statüsündeki çubuğu kendi statüsüne çevirir.
    const kart2 = await kartAc('ORN-SK-9');
    const { id } = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/urunler/${kart2}/taslak-ac`, { kaynak: { tur: 'bos' } });
    const k = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/kaydet`, {
      surum: 1, aciklama: null, adimlar: [adim(tip.a), { ...adim(tip.b), bilesenler: [] }, { ...adim(tip.a), bilesenler: [] }],
    });
    const gn = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/onaya-gonder`, { surum: k.surum });
    await tamam(c.onayci, 'POST', `/rota/revizyonlar/${id}/onayla`, { surum: gn.surum, yururlugeAl: true });
    const ac = async (takip: string, devirli: boolean) => {
      const a10 = await aynaya({ takip, stok: 'ORN-SK-9', op: 'TRX10', adet: 20 });
      const b10 = await aynaya({ takip, stok: 'ORN-SK-9', op: 'ORNFB10', adet: 20 });
      await aynaya({ takip, stok: 'ORN-SK-9', op: 'TRX20', adet: 20 });
      await tabanVer(a10, 10, true);
      await tabanVer(b10, devirli ? 6 : 10);
      assert.equal(await acilanSayisi(), 1);
      const emir = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emri WHERE smartes_no = $1', [takip]))!.id;
      const [, ikinci] = await emirAdimlari(takip);
      await o().vt.tx((db) => smartesHareketi(db, yoneticiId, emir, ikinci!.id, { tur: 'baslat', an: new Date().toISOString() }, 1)); // saat-serbest: hareket anı yalnız açılıştan sonra olmalı; iddia saate bağlı değil
      return { emir, adim: ikinci!.id };
    };
    let kimlik = 10;
    const sayim = (e: { emir: number; adim: number }) => o().vt.tx((db) => smartesSayimi(db, yoneticiId, e.emir, { tur: 'saglam', adet: 3 }, { onayKimligi: (kimlik += 1), isEmriId: e.adim }));
    const e1 = await ac('ORN-T23', true);
    assert.deepEqual((await devirler('ORN-T23')).map((x) => x.miktar), [4, 6]);
    await sayim(e1);
    assert.deepEqual((await tabanSayimlari('ORN-T23')).map((x) => [x.adet, x.kaynak]), [[10, 'gecmis'], [6, 'gecmis'], [3, 'smartes']]);
    await o().vt.tx((db) => smartesHareketi(db, yoneticiId, e1.emir, e1.adim, { tur: 'duraklat', an: new Date().toISOString() }, 3)); // saat-serbest: hareket anı yalnız sayımdan sonra olmalı; iddia saate bağlı değil
    // Devirsiz (öncül ile adım tabanı eşit): öncülün statüsünde parça yok, sayım bugünkü kuralla (kart 3340) reddedilir.
    const e2 = await ac('ORN-T24', false);
    assert.deepEqual((await devirler('ORN-T24')).map((x) => x.miktar), [10], 'yalnız son adımın devri: ara adımın öncülünden gelen yok');
    await assert.rejects(sayim(e2), /Önceki adımın parçası .* yetmiyor/);
  });

  test('4531 D3c2: dallı (birleşmeli) rotadan açılan SmartES emri düz zincirdir (dal ve öncül taşımaz): taban yazılır, devir zincirle, eksik yok', async () => {
    const kart3 = await kartAc('ORN-SK-8');
    const { id } = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/urunler/${kart3}/taslak-ac`, { kaynak: { tur: 'bos' } });
    const k = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/kaydet`, {
      surum: 1, aciklama: null, adimlar: [{ ...adim(tip.a), dal: 'A' }, { ...adim(tip.b), dal: 'B' }, { ...adim(tip.a), bilesenler: [], birlesen: ['A', 'B'] }],
    });
    const gn = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/onaya-gonder`, { surum: k.surum });
    await tamam(c.onayci, 'POST', `/rota/revizyonlar/${id}/onayla`, { surum: gn.surum, yururlugeAl: true });
    const a10 = await aynaya({ takip: 'ORN-T25', stok: 'ORN-SK-8', op: 'TRX10', adet: 20 });
    const b10 = await aynaya({ takip: 'ORN-T25', stok: 'ORN-SK-8', op: 'ORNFB10', adet: 20 });
    const a20 = await aynaya({ takip: 'ORN-T25', stok: 'ORN-SK-8', op: 'TRX20', adet: 20 });
    await tabanVer(a10, 10);
    await tabanVer(b10, 9);
    await tabanVer(a20, 3);
    assert.equal(await acilanSayisi(), 1);
    const dallar = await o().sahip.tek<{ n: number }>(
      `SELECT count(*)::int AS n FROM uretim_emirleri_is_emri_dali d JOIN uretim_emirleri_is_emri i ON i.id = d.is_emri_id JOIN uretim_emri e ON e.id = i.uretim_emri_id
        WHERE e.smartes_no = 'ORN-T25'`);
    assert.equal(dallar?.n, 0, 'SmartES emrinin adımları dal satırı taşımaz');
    assert.deepEqual((await tabanSayimlari('ORN-T25')).map((x) => x.adet), [10, 9, 3]);
    assert.deepEqual((await devirler('ORN-T25')).map((x) => x.miktar), [1, 6]);
    for (const s of [a10, b10, a20]) assert.deepEqual((await satir(s))?.eksikler, []);
    assert.deepEqual(await yazilan([a10, b10, a20]), [10, 9, 3]);
  });

  test('4531 D3c2: öncülünün SmartES satırı (tabanı) olmayan adımın satırı alım turundan sonra "devir-yok" eksiğiyle görünür', async () => {
    const a10 = await aynaya({ takip: 'ORN-T26', stok: 'ORN-SK-1', op: 'TRX10', adet: 20 });
    const b10 = await aynaya({ takip: 'ORN-T26', stok: 'ORN-SK-1', op: 'ORNFB10', adet: 20 });
    const a20 = await aynaya({ takip: 'ORN-T26', stok: 'ORN-SK-1', op: 'TRX20', adet: 20 });
    assert.equal(await acilanSayisi(), 1);
    // D3c2 öncesi açılmış emir; ilk adımın ayna satırı artık yok (öncül tabanı bilinmez).
    await o().sahip.sorgu('DELETE FROM smartes_is_emri WHERE smartes_id = $1', [a10]);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET taban_yazilan = NULL WHERE smartes_id = ANY($1)', [[b10, a20]]);
    await tabanVer(b10, 6);
    await tabanVer(a20, 2);
    await alimTuru(o().vt, ortami());
    assert.deepEqual((await satir(b10))?.eksikler, ['devir-yok']);
    assert.deepEqual((await satir(a20))?.eksikler, []);
    assert.deepEqual((await devirler('ORN-T26')).map((x) => x.miktar), [4]);
    assert.deepEqual(await yazilan([b10, a20]), [6, 2]);
  });

  // 4608: pencere rota adımının SmartES kodunu gönderimin kuralıyla gösterir. Aynı rota CORE'dan gönderilince giden OperationCode'lar
  // pencerenin kodlarıyla aynıdır (öneki olan tip önekle, eşlemesi olmayan tip kendi koduyla; araya giren başka tip sırayı bozmaz).
  test('4608: CORE\'a al penceresindeki rota adımı kodu, aynı rotanın gönderiminde SmartES\'e giden kodla aynı', async () => {
    const isi = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORNIS', 'ORN ısıl işlem', 'TAL') RETURNING id"))!.id;
    const k = await kartAc('ORN-SK-4608', 'ORN mil 4608');
    const rev = await yururlugeAl(k, [tip.a, tip.a, isi, tip.a, tip.a, tip.b, tip.b]);
    await aynaya({ takip: 'ORN-T4608', stok: 'ORN-SK-4608', op: 'TRX30' });
    const liste = await tamam<{ gruplar: { grup: string; rota: { opNo: number; smartesKodu: string | null }[] | null }[] }>(c.yazan, 'GET', '/smartes/eksik-emirler?sayfaBoyu=100&ara=ORN-T4608');
    const pencere = new Map((liste.gruplar.find((g) => g.grup === 'ORN-T4608')?.rota ?? []).map((a) => [a.opNo, a.smartesKodu]));
    assert.deepEqual(Object.fromEntries(pencere), { 10: 'TRX10', 20: 'TRX20', 30: 'ORNIS10', 40: 'TRX30', 50: 'TRX40', 60: 'ORNFB10', 70: 'ORNFB20' });
    // SmartES operasyon listesinde kod yoksa gönderim adımı bekletir; liste pencerenin kodlarını taşır (kod listeden okunmaz, karşılaştırılır).
    sahte.isleyiciler.set('OperationList', () => ({ tur: 'tablo', satirlar: [...new Set(pencere.values())].flatMap((CODE) => (CODE === null ? [] : [{ CODE, NAME: 'ORN' }])) }));
    const acilan = await emirAc(rev);
    const opNolari = new Map((await o().sahip.sorgu<{ id: number; op: number }>('SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE id = ANY($1)', [acilan.isEmriIdleri])).map((x) => [x.id, x.op]));
    const giden = new Map<number, string>();
    // Önceki testlerin açık emirleri de gider (tur sınırı 10): bu emrin bütün adımları gidene dek tur yinelenir.
    for (let tur = 0; tur < 6 && giden.size < opNolari.size; tur++) {
      await gonderimTuru(o().vt, ortami());
      for (const cagri of sahte.cagrilar.filter((x) => x.metot === 'WorkOrdersCreateUpdate')) {
        const op = opNolari.get(Number(cagri.parametreler['ErpID']));
        if (op !== undefined) giden.set(op, String(cagri.parametreler['OperationCode']));
      }
    }
    assert.deepEqual(Object.fromEntries(giden), Object.fromEntries(pencere));
  });
});
