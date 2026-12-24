import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AdimGirdisi, KomutCevabi, SeceneklerCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { SiparisAcilisiCevabi } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import type { AdetEtkisi, SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import type { AdimliEmirCevabi, AdimliListeCevabi, TakvimPartileriCevabi, TerminOnerileriCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { TAKVIM_ADET_TAM_DEGIL, TAKVIM_ROTA_BEKLIYOR, TAKVIM_SATIRI_BAGLI, TAKVIM_SATIRI_IKI_KEZ, TAKVIM_SATIRI_YABANCI, takvimAdediFarkli, takvimDagitimUyarisi } from './siparis-acilisi-kurallar.ts';

// 4323 a (D2): sipariş kaleminin teslim takvimi onayda emri partilere dağıtır; termin zinciri satır başına yürür. Tarihler sabittir (now() yok),
// veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
interface Emir { id: number; ust: number | null; adet: number; teslim: string | null; bagli: boolean; takvim: number | null; ustKayit: boolean; durum: string }

describe('4323 sipariş teslim takvimi -> partili emir (gerçek PostgreSQL)', () => {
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
      [`orntk-${sayac}`, tur, sayac, JSON.stringify({ id: `orntk-${sayac}`, com: { ad: 'Deneme malzeme' } }), yoneticiId]))!.no;
  };
  const adim = (): AdimGirdisi => ({
    opNo: null, operasyonTipiId: tipId, ad: 'Deneme adım', kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 30, birimSureDk: 2,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
    adaylar: [], bilesenler: [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }], yanUrunler: [],
  });
  async function rotaliUrun(): Promise<number> {
    const urun = await kart('mamul');
    const { id } = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' } });
    const k = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/kaydet`, { surum: 1, aciklama: null, adimlar: [adim(), adim()] });
    const g = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/onaya-gonder`, { surum: k.surum });
    await tamam(c.onayci, 'POST', `/rota/revizyonlar/${id}/onayla`, { surum: g.surum, yururlugeAl: true });
    return urun;
  }
  interface Kalem { malzemeNo: number; miktar: string; termin: string; takvim?: readonly (readonly [string, string])[] }
  // Sipariş taslak yazılır (takvim satırı adet ve termin; kalem termini en geç satırdır, D1 kuralı), sonra uçtan onaylanır.
  async function siparisOnayla(kalemler: readonly Kalem[], onayOncesi?: (takvim: number[][]) => Promise<void>): Promise<{ id: number; satirlar: number[]; takvim: number[][] }> {
    sayac += 1;
    const id = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       VALUES ($1, 'taslak', $2, '2026-12-01', '2027-02-01', 20, $3) RETURNING id`, [`ORN-TK-${sayac}`, firmaId, yoneticiId]);
    const satirlar: number[] = [];
    const takvim: number[][] = [];
    for (const [i, k] of kalemler.entries()) {
      const satir = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, termin) VALUES ($1, $2, $3, $4, 5, $5) RETURNING id',
        [id, i + 1, k.malzemeNo, k.miktar, k.termin]);
      const idler: number[] = [];
      for (const [j, [adet, termin]] of (k.takvim ?? []).entries()) {
        idler.push(await tek('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4) RETURNING id', [satir, j + 1, adet, termin]));
      }
      satirlar.push(satir);
      takvim.push(idler);
    }
    await onayOncesi?.(takvim);
    await tamam(c.yazan, 'POST', `/siparisler/${id}/onayla`, { surum: 1 });
    return { id, satirlar, takvim };
  }
  const SECIM = `SELECT e.id, e.ust_emir_id AS ust, e.adet, to_char(e.teslim, 'YYYY-MM-DD') AS teslim, e.teslim_bagli AS bagli, e.siparis_takvim_id AS takvim,
                        e.ust_kayit AS "ustKayit", e.durum FROM uretim_emri e`;
  const emirler = (satir: number): Promise<Emir[]> => o().sahip.sorgu<Emir>(`${SECIM} WHERE e.siparis_satiri_id = $1 ORDER BY e.ust_emir_id NULLS FIRST, e.id`, [satir]);
  const partiler = async (satir: number) => (await emirler(satir)).filter((e) => e.ust !== null).map((e) => [e.adet, e.teslim, e.takvim, e.bagli]);
  const acilis = (id: number) => tamam<SiparisAcilisiCevabi>(c.yazan, 'GET', `/uretim-emirleri/siparis-acilisi/${id}`);
  const surum = async (tablo: string, id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>(`SELECT surum FROM ${tablo} WHERE id = $1`, [id]))!.surum;

  before(async () => {
    ortam = await testVeritabaniKur('uretim_siparis_takvimi');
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

  test('4323 takvimli onay: 2 satırlı takvim tek emir + 2 parti (adet ve teslim satırdan, satıra bağlı); takvimsiz ve tek satırlı kalem bugünkü tek emir', async () => {
    const urun = await rotaliUrun();
    const s = await siparisOnayla([
      { malzemeNo: urun, miktar: '90', termin: '2027-01-20', takvim: [['30', '2027-01-10'], ['60', '2027-01-20']] },
      { malzemeNo: urun, miktar: '5', termin: '2027-01-15' },
      { malzemeNo: urun, miktar: '7', termin: '2027-01-18', takvim: [['7', '2027-01-18']] },
    ]);
    const [kok] = await emirler(s.satirlar[0]!);
    assert.deepEqual([kok?.ust, kok?.ustKayit, kok?.teslim, kok?.bagli, kok?.takvim], [null, true, '2027-01-20', true, null]);
    assert.deepEqual(await partiler(s.satirlar[0]!), [[30, '2027-01-10', s.takvim[0]![0], true], [60, '2027-01-20', s.takvim[0]![1], true]]);
    for (const [i, adet, teslim] of [[1, 5, '2027-01-15'], [2, 7, '2027-01-18']] as const) {
      assert.deepEqual((await emirler(s.satirlar[i]!)).map((e) => [e.ust, e.adet, e.teslim, e.takvim, e.ustKayit]), [[null, adet, teslim, null, false]], `kalem ${String(i + 1)}`);
    }
    const a = await acilis(s.id);
    assert.deepEqual(a.satirlar.map((x) => [x.kalemSira, x.takvim?.length, x.dagitimUyarisi]), [[1, 2, null], [2, 0, null], [3, 1, null]]);
    // 4323 D4b: emir listesi partinin takvim satırını taşır (proje "Siparişler" kartı partiyi satırın termininden ölçer).
    const liste = await tamam<AdimliListeCevabi>(c.yazan, 'GET', '/adimli-emirler');
    const idler = (await emirler(s.satirlar[0]!)).map((e) => e.id);
    assert.deepEqual(liste.emirler.filter((e) => idler.includes(e.id)).map((e) => [e.id, e.siparisTakvimId]).sort((x, y) => Number(x[0]) - Number(y[0])),
      idler.map((id, i) => [id, i === 0 ? null : s.takvim[0]![i - 1]]));
  });

  test('4323 dağıtım reddi: rota bekleyen emir ve tam sayı olmayan takvim adedi; onay geçer, tek emir dağıtılmadan kalır, uyarı nedeniyle okunur', async () => {
    const rotasiz = await kart('mamul');
    const urun = await rotaliUrun();
    const s = await siparisOnayla([
      { malzemeNo: rotasiz, miktar: '90', termin: '2027-01-20', takvim: [['30', '2027-01-10'], ['60', '2027-01-20']] },
      { malzemeNo: urun, miktar: '3', termin: '2027-01-20', takvim: [['1.5', '2027-01-10'], ['1.5', '2027-01-20']] },
    ]);
    assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM siparisler_siparis WHERE id = $1', [s.id]))?.durum, 'onayli');
    for (const satir of s.satirlar) {
      assert.deepEqual((await emirler(satir)).map((e) => [e.ust, e.ustKayit, e.takvim]), [[null, false, null]]);
    }
    const a = await acilis(s.id);
    assert.deepEqual(a.satirlar.map((x) => x.dagitimUyarisi), [takvimDagitimUyarisi(1, TAKVIM_ROTA_BEKLIYOR), takvimDagitimUyarisi(2, TAKVIM_ADET_TAM_DEGIL)]);
  });

  test('4323 dağıtım reddi, yarım parti yok: onay yolunda dağıtımın son yazısı reddedilirse kayıt noktası bütün partileri geri alır; onay geçer, emir dağıtılmamış kalır, uyarı okunur', async () => {
    const urun = await rotaliUrun();
    // İkinci takvim satırına bağlama kısıt hatasıyla reddedilir (ilk parti yazılmış olur); tetikleyici yalnız bu testte durur.
    const ret = async (takvim: number[][]) => {
      await o().sahip.sorgu(`CREATE FUNCTION orn_takvim_reddi() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.siparis_takvim_id = ${String(takvim[0]![1])} THEN RAISE EXCEPTION 'deneme reddi' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$`);
      await o().sahip.sorgu('CREATE TRIGGER orn_takvim_reddi BEFORE UPDATE OF siparis_takvim_id ON uretim_emri FOR EACH ROW EXECUTE FUNCTION orn_takvim_reddi()');
    };
    let s: Awaited<ReturnType<typeof siparisOnayla>>;
    try {
      s = await siparisOnayla([{ malzemeNo: urun, miktar: '10', termin: '2027-01-20', takvim: [['4', '2027-01-10'], ['6', '2027-01-20']] }], ret);
    } finally {
      await o().sahip.sorgu('DROP TRIGGER IF EXISTS orn_takvim_reddi ON uretim_emri');
      await o().sahip.sorgu('DROP FUNCTION IF EXISTS orn_takvim_reddi()');
    }
    assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM siparisler_siparis WHERE id = $1', [s.id]))?.durum, 'onayli');
    const liste = await emirler(s.satirlar[0]!);
    assert.deepEqual(liste.map((x) => [x.ust, x.adet, x.ustKayit, x.takvim]), [[null, 10, false, null]]);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri WHERE ust_emir_id = $1', [liste[0]!.id]))?.n, 0);
    const a = await acilis(s.id);
    assert.deepEqual(a.satirlar.map((x) => x.dagitimUyarisi), [takvimDagitimUyarisi(1, 'emir dağıtılmadı')]);
  });

  test('4323 zincir (3253 b): onay geri alınır, takvim terminleri kayar, yeniden onay; bağlı başlamamış parti kayar, başlamış ve elle değişmiş kaymaz, öneri satırın termini', async () => {
    const urun = await rotaliUrun();
    const s = await siparisOnayla([{ malzemeNo: urun, miktar: '90', termin: '2027-01-20', takvim: [['30', '2027-01-10'], ['30', '2027-01-15'], ['30', '2027-01-20']] }]);
    const [, p1, p2, p3] = await emirler(s.satirlar[0]!);
    // P2'nin ilk adımı başlamış, P3'ün teslimi elle değişmiş (bağ kopmuş).
    await o().sahip.sorgu(
      `UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = '2026-12-05T08:00:00Z'
        WHERE id = (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1)`, [p2!.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET teslim_bagli = false WHERE id = $1', [p3!.id]);
    await tamam(c.yazan, 'POST', `/siparisler/${s.id}/onay-geri-al`, { surum: await surum('siparisler_siparis', s.id), neden: 'Teslim takvimi değişti' });
    for (const [i, termin] of ['2027-01-12', '2027-01-17', '2027-01-22'].entries()) {
      await o().sahip.sorgu('UPDATE siparisler_teslim_takvimi SET termin = $2 WHERE id = $1', [s.takvim[0]![i], termin]);
    }
    await o().sahip.sorgu("UPDATE siparisler_siparis_satiri SET termin = '2027-01-22' WHERE id = $1", [s.satirlar[0]]);
    await tamam(c.yazan, 'POST', `/siparisler/${s.id}/onayla`, { surum: await surum('siparisler_siparis', s.id) });
    const sonra = await emirler(s.satirlar[0]!);
    assert.equal(sonra.length, 4, 'yeniden onay yeni emir açmaz');
    assert.deepEqual(sonra.map((e) => [e.id, e.teslim]), [[sonra[0]!.id, '2027-01-22'], [p1!.id, '2027-01-12'], [p2!.id, '2027-01-15'], [p3!.id, '2027-01-20']]);
    const { oneriler } = await tamam<TerminOnerileriCevabi>(c.yazan, 'GET', `/uretim-emirleri/termin-onerileri?siparisId=${String(s.id)}`);
    assert.deepEqual(oneriler.map((x) => [x.emirId, x.teslim, x.termin, x.baslamis]).sort(), [[p2!.id, '2027-01-15', '2027-01-17', true], [p3!.id, '2027-01-20', '2027-01-22', false]]);
    // Elle değişmiş parti yeniden bağlanınca kalemin değil satırın terminine bağlanır.
    await tamam(c.yazan, 'POST', `/adimli-emirler/${p3!.id}/teslim-bagla`, { surum: await surum('uretim_emri', p3!.id) });
    assert.deepEqual((await emirler(s.satirlar[0]!)).find((e) => e.id === p3!.id)?.teslim, '2027-01-22');
  });
  // 4895: onaylı siparişin yeni sürümünde teslim satırı adedi; sor, onayla, yaz.
  async function adetDegistir(id: number, takvim: readonly string[], ek: { takvimsiz?: boolean; termin?: string } = {}): Promise<{ durum: number; govde: { mesaj?: string; alan?: string; notlar?: string[]; emirler?: unknown[] } }> {
    const sp = await tamam<SiparisAyrintisi>(c.yazan, 'GET', `/siparisler/${String(id)}`);
    const k = sp.satirlar[0]!;
    const govde = {
      firmaId: sp.firmaId, musteriSiparisNo: null, siparisTarihi: sp.siparisTarihi, termin: sp.termin, paraBirimi: sp.paraBirimi, kdvOrani: sp.kdvOrani, odemeKosulu: null, aciklama: null,
      satirlar: [{
        id: k.id, malzemeNo: k.malzemeNo, miktar: String(takvim.reduce((t, a) => t + Number(a), 0)), birimFiyat: k.birimFiyat, termin: k.termin, aciklama: null, karsilama: k.karsilama, siparisBirimiId: null, partiler: [],
        ...(ek.takvimsiz ? {} : { teslimTakvimi: k.teslimTakvimi!.map((t, i) => ({ id: t.id, adet: takvim[i]!, termin: ek.termin ?? t.termin })) }),
      }],
      surum: sp.surum, gerekce: 'Teslim adedi değişti',
    };
    const soru = await istek(c.yazan, 'POST', `/siparisler/${String(id)}/yeni-surum`, govde);
    const g = soru.json<{ kod?: string; mesaj?: string; alan?: string; ayrinti?: { adetEtkisi: AdetEtkisi } }>();
    if (g.kod !== 'ONAY_GEREKLI') return { durum: soru.statusCode, govde: g };
    const e = g.ayrinti!.adetEtkisi;
    const r = await istek(c.yazan, 'POST', `/siparisler/${String(id)}/yeni-surum`, { ...govde, adetOnayi: e.ozet });
    assert.equal(r.statusCode, 200, r.body);
    return { durum: 200, govde: { notlar: e.kalemler[0]!.notlar, emirler: e.kalemler[0]!.emirler } };
  }

  test('4895 A24: dağıtılmış kalemde artan teslime bağlı ek emir açılır, ek emir sonra yerinde değişir; azalan teslimin partisi kalır ve fazlası yazılır; onay geri alınıp yeniden verilince çiftlenmez', async () => {
    const urun = await rotaliUrun();
    const s = await siparisOnayla([{ malzemeNo: urun, miktar: '90', termin: '2027-01-20', takvim: [['30', '2027-01-10'], ['30', '2027-01-15'], ['30', '2027-01-20']] }]);
    const [t1, t2, t3] = s.takvim[0]!;
    const hal = async () => (await emirler(s.satirlar[0]!)).filter((e) => !e.ustKayit && e.durum !== 'iptal').map((e) => [e.adet, e.teslim, e.takvim, e.ust === null]);
    const ilk = [[30, '2027-01-10', t1, false], [30, '2027-01-15', t2, false], [30, '2027-01-20', t3, false]];
    const adetler = async () => (await o().sahip.sorgu<{ a: number }>('SELECT adet::float8 AS a FROM siparisler_teslim_takvimi WHERE satir_id = $1 ORDER BY sira', [s.satirlar[0]])).map((x) => x.a);

    const artis = await adetDegistir(s.id, ['30', '35', '30']);
    assert.deepEqual(artis.govde.notlar, ['Yeni emir 2. teslime bağlanır (15.01.2027).']);
    const ek = [5, '2027-01-15', t2, true];
    assert.deepEqual([await adetler(), (await hal()).sort()], [[30, 35, 30], [...ilk, ek].sort()]);
    await adetDegistir(s.id, ['30', '38', '30']);
    assert.deepEqual((await hal()).at(0), [8, '2027-01-15', t2, true], 'ek emir yerinde büyür');
    await adetDegistir(s.id, ['30', '35', '30']);

    await tamam(c.yazan, 'POST', `/siparisler/${s.id}/onay-geri-al`, { surum: await surum('siparisler_siparis', s.id), neden: 'Deneme' });
    await tamam(c.yazan, 'POST', `/siparisler/${s.id}/onayla`, { surum: await surum('siparisler_siparis', s.id) });
    assert.deepEqual((await hal()).sort(), [...ilk, ek].sort(), 'yeniden onay ek emri çözmez, yenisini açmaz');

    await adetDegistir(s.id, ['30', '30', '30']);
    assert.deepEqual((await hal()).sort(), [...ilk].sort(), 'dokunulmamış ek emir iptal olur');
    const azalis = await adetDegistir(s.id, ['30', '25', '30']);
    assert.match(azalis.govde.notlar?.[0] ?? '', /^5 adet fazla üretilecek: .* 30 kalır/);
    assert.deepEqual([await adetler(), (await hal()).sort()], [[30, 25, 30], [...ilk].sort()]);
    const kayan = await adetDegistir(s.id, ['20', '35', '30']);
    assert.deepEqual([kayan.govde.emirler, kayan.govde.notlar?.length, (await hal()).length], [[], 2, 3], 'teslimler arasında kayan adet üretim açmaz');
    const surumler = await tamam<{ revizyonlar: { degisiklikler: { alan: string; eski: string | null; yeni: string | null }[] }[] }>(c.yazan, 'GET', `/siparisler/${String(s.id)}/surumler`);
    assert.deepEqual(surumler.revizyonlar[0]?.degisiklikler, [{ alan: 'takvim', kalemSira: 1, eski: '1. teslim 30, 2. teslim 25, 3. teslim 30', yeni: '1. teslim 20, 2. teslim 35, 3. teslim 30', fiyat: false }]);
  });

  test('4895 A25: teslim satırı kendi çıkanının altına inmez, ret satır alanındadır; satır eklenmez, termini değişmez; dağıtılmamış kalemde emrin kendisi büyür', async () => {
    const urun = await rotaliUrun();
    const s = await siparisOnayla([{ malzemeNo: urun, miktar: '90', termin: '2027-01-20', takvim: [['30', '2027-01-10'], ['60', '2027-01-20']] }]);
    const parti = (await emirler(s.satirlar[0]!)).find((e) => e.takvim === s.takvim[0]![1])!;
    await o().sahip.sorgu(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, firma_id, malzeme_no, adet, serbest_zamani, tasima, depo_zamani, depo_kisi_id, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani)
       VALUES ('urun', 'gidis', $1, $2, $3, 40, now(), 'firma', now(), $4, $4, 'tum-isler', now())`, [parti.id, firmaId, urun, yoneticiId]);
    const ret = await adetDegistir(s.id, ['55', '35']);
    assert.deepEqual([ret.durum, ret.govde.alan, ret.govde.mesaj], [409, 'satirlar.0.teslimTakvimi.1.adet', '2. teslim en az 40 olabilir: 40 adet sevk edildi.']);
    assert.equal((await adetDegistir(s.id, ['30', '40'])).durum, 200);
    assert.deepEqual([(await adetDegistir(s.id, ['30', '45'], { takvimsiz: true })).govde.alan, (await adetDegistir(s.id, ['30', '45'], { termin: '2027-01-19' })).durum], ['satirlar.0.teslimTakvimi', 400]);

    const { s: d, ana } = await dagitilmamis([['4', '2027-01-10'], ['6', '2027-01-20']]);
    await adetDegistir(d.id, ['4', '9']);
    assert.deepEqual((await emirler(d.satirlar[0]!)).map((e) => [e.id, e.adet, e.takvim]), [[ana.id, 13, null]]);
    assert.deepEqual((await takvimPartileri(ana.id)).partiler.map((p) => p.adet), [4, 9], 'Bölme yeni adetleri önerir');
  });

  // 4323 D3b: Bölme penceresinden takvime bağlanan dağıtım. Onaydaki dağıtım yalnız bu kurulumda tetikleyiciyle reddedilir; emir takvimli
  // kalemde dağıtılmamış kalır (bugün rota sonradan gelen ya da dağıtımı reddedilen emrin durumu).
  async function dagitilmamis(takvim: readonly (readonly [string, string])[], ekKalem = false): Promise<{ s: Awaited<ReturnType<typeof siparisOnayla>>; ana: Emir }> {
    const urun = await rotaliUrun();
    const ret = async () => {
      await o().sahip.sorgu(`CREATE FUNCTION orn_bag_reddi() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.siparis_takvim_id IS NOT NULL THEN RAISE EXCEPTION 'deneme reddi' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$`);
      await o().sahip.sorgu('CREATE TRIGGER orn_bag_reddi BEFORE UPDATE OF siparis_takvim_id ON uretim_emri FOR EACH ROW EXECUTE FUNCTION orn_bag_reddi()');
    };
    const toplam = takvim.reduce((t, [a]) => t + Number(a), 0);
    const kalemler: Kalem[] = [{ malzemeNo: urun, miktar: String(toplam), termin: takvim.at(-1)![1], takvim }];
    if (ekKalem) kalemler.push({ malzemeNo: urun, miktar: '4', termin: '2027-01-25', takvim: [['2', '2027-01-21'], ['2', '2027-01-25']] });
    try {
      const s = await siparisOnayla(kalemler, ret);
      const [ana] = await emirler(s.satirlar[0]!);
      return { s, ana: ana! };
    } finally {
      await o().sahip.sorgu('DROP TRIGGER IF EXISTS orn_bag_reddi ON uretim_emri');
      await o().sahip.sorgu('DROP FUNCTION IF EXISTS orn_bag_reddi()');
    }
  }
  const takvimPartileri = (id: number) => tamam<TakvimPartileriCevabi>(c.yazan, 'GET', `/adimli-emirler/${String(id)}/takvim-partileri`);
  type Parti = { adet: number; takvimId?: number; teslim?: string | null };
  const dagit = async (id: number, partiler: readonly Parti[]) => istek(c.yazan, 'POST', `/adimli-emirler/${String(id)}/partilere-dagit`, { surum: await surum('uretim_emri', id), partiler });

  test('4323 D3b Bölme: varsayılan partiler takvimden; satıra bağlı parti satırın termini ve bağlı, elle teslim bağsız, boş teslim ana emrinki (bugünkü gibi bağsız); dağıtılmış emirde varsayılan yok', async () => {
    const { s, ana } = await dagitilmamis([['4', '2027-01-10'], ['6', '2027-01-20'], ['5', '2027-01-24']]);
    assert.deepEqual([ana.ustKayit, ana.takvim, ana.teslim], [false, null, '2027-01-24']);
    const [t1, t2, t3] = s.takvim[0]!;
    assert.deepEqual((await takvimPartileri(ana.id)).partiler, [
      { takvimId: t1, adet: 4, termin: '2027-01-10' }, { takvimId: t2, adet: 6, termin: '2027-01-20' }, { takvimId: t3, adet: 5, termin: '2027-01-24' },
    ]);
    const r = await dagit(ana.id, [{ adet: 4, takvimId: t1! }, { adet: 6, takvimId: t2!, teslim: '2027-01-18' }, { adet: 3, teslim: '2027-01-22' }, { adet: 2, teslim: null }]);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(await partiler(s.satirlar[0]!), [
      [4, '2027-01-10', t1, true], [6, '2027-01-18', t2, false], [3, '2027-01-22', null, false], [2, '2027-01-24', null, false],
    ]);
    assert.deepEqual((await takvimPartileri(ana.id)).partiler, [], 'üst kayıt');
    // Bağı kopan partinin satırı açık emre bağlı sayılır; yeniden bağlanınca satırın terminine döner (D2 ucu).
    const p2 = (await emirler(s.satirlar[0]!)).find((e) => e.takvim === t2)!;
    await tamam(c.yazan, 'POST', `/adimli-emirler/${String(p2.id)}/teslim-bagla`, { surum: await surum('uretim_emri', p2.id) });
    assert.equal((await emirler(s.satirlar[0]!)).find((e) => e.id === p2.id)?.teslim, '2027-01-20');
  });

  test('4371 madde 1 (D2): dağıtılmamış takvimli emrin ayrıntısında ilk teslim satırı; Bölme ile dağıtınca ana ve partide yok; rework emrinde yok', async () => {
    const { s, ana } = await dagitilmamis([['6', '2027-01-20'], ['4', '2027-01-10'], ['5', '2027-01-24']]);
    const isaret = async (id: number) => (await tamam<AdimliEmirCevabi>(c.yazan, 'GET', `/adimli-emirler/${String(id)}`)).emir.dagitilmamisTakvim;
    assert.deepEqual(await isaret(ana.id), { ilkTermin: '2027-01-10', ilkAdet: 4, satirSayisi: 3 });
    await o().sahip.sorgu("UPDATE uretim_emri SET emir_turu = 'rework' WHERE id = $1", [ana.id]);
    assert.equal(await isaret(ana.id), null, 'rework kalemin teslimini taşımaz');
    await o().sahip.sorgu("UPDATE uretim_emri SET emir_turu = 'seri' WHERE id = $1", [ana.id]);
    const r = await dagit(ana.id, (await takvimPartileri(ana.id)).partiler.map((p) => ({ adet: p.adet, takvimId: p.takvimId })));
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(await isaret(ana.id), null, 'üst kayıt');
    for (const p of (await emirler(s.satirlar[0]!)).filter((e) => e.ust === ana.id)) assert.equal(await isaret(p.id), null, `parti ${String(p.id)}`);
  });

  test('4371 D3 (Test bakışı): partileri iptal edilmiş, üst kaydı kalkmış emirde işaret geri gelir; iptal parti dağıtılmış saymaz', async () => {
    const { s, ana } = await dagitilmamis([['6', '2027-01-20'], ['4', '2027-01-10'], ['5', '2027-01-24']]);
    const isaret = async (id: number) => (await tamam<AdimliEmirCevabi>(c.yazan, 'GET', `/adimli-emirler/${String(id)}`)).emir.dagitilmamisTakvim;
    const r = await dagit(ana.id, (await takvimPartileri(ana.id)).partiler.map((p) => ({ adet: p.adet, takvimId: p.takvimId })));
    assert.equal(r.statusCode, 200, r.body);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE ust_emir_id = $1", [ana.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_kayit = false, adet = $2 WHERE id = $1', [ana.id, ana.adet]);
    assert.ok((await emirler(s.satirlar[0]!)).some((e) => e.ust === ana.id && e.durum === 'iptal'));
    assert.deepEqual(await isaret(ana.id), { ilkTermin: '2027-01-10', ilkAdet: 4, satirSayisi: 3 });
  });

  test('4323 D3b Bölme redleri: adet satırdan farklı, başka kalemin satırı ve aynı satır iki kez 400; açık emre bağlı satır 409 ve varsayılan yok; başlangıçtan önceki parti teslimi 400; red emri dağıtmaz', async () => {
    const { s, ana } = await dagitilmamis([['4', '2027-01-10'], ['6', '2027-01-20']], true);
    const [t1, t2] = s.takvim[0]!;
    const yabanci = s.takvim[1]![0]!;
    const red = async (partiler: readonly Parti[], kod: number, ileti: string) => {
      const r = await dagit(ana.id, partiler);
      assert.equal(r.statusCode, kod, r.body);
      assert.match(r.body, new RegExp(ileti.slice(0, 30).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    };
    await red([{ adet: 5, takvimId: t1! }, { adet: 5 }], 400, takvimAdediFarkli(1));
    await red([{ adet: 2, takvimId: yabanci }, { adet: 8 }], 400, TAKVIM_SATIRI_YABANCI);
    await red([{ adet: 4, takvimId: t1! }, { adet: 4, takvimId: t1! }, { adet: 2 }], 400, TAKVIM_SATIRI_IKI_KEZ);
    // İkinci kalemin emri dağıtılmamış; onun satırını elle bu kalemin satırına bağlamak yabancıdır, açık emre bağlı satır için ana emrin kendisi bağlanır.
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_takvim_id = $2 WHERE id = $1', [ana.id, t2]);
    assert.deepEqual((await takvimPartileri(ana.id)).partiler, []);
    await red([{ adet: 4 }, { adet: 6, takvimId: t2! }], 409, TAKVIM_SATIRI_BAGLI);
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_takvim_id = NULL WHERE id = $1', [ana.id]);
    // Test bakışı (D3b danışma): parti teslimi emrin başlangıcından önce olamaz; satırsız ve satırlı partide aynı ret, alan adıyla.
    await o().sahip.sorgu("UPDATE uretim_emri SET baslangic = '2027-01-15' WHERE id = $1", [ana.id]);
    const once = await dagit(ana.id, [{ adet: 4, teslim: '2027-01-12' }, { adet: 6 }]);
    assert.equal(once.statusCode, 400, once.body);
    assert.match(once.body, /Parti 1: /);
    assert.equal((await dagit(ana.id, [{ adet: 4, takvimId: t1! }, { adet: 6 }])).statusCode, 400, 'satırın termini 10.01 başlangıçtan önce');
    await o().sahip.sorgu('UPDATE uretim_emri SET baslangic = NULL WHERE id = $1', [ana.id]);
    assert.deepEqual((await emirler(s.satirlar[0]!)).map((e) => [e.ust, e.adet, e.ustKayit]), [[null, 10, false]], 'red dağıtmaz');
    assert.equal((await takvimPartileri(ana.id)).partiler.length, 2);
  });

  test('4323 D3b sıra (Risk n1, k1): kalem takvimi değişirken Bölme emri kilitlemeden sipariş kilidini bekler, değişen satırı okur; eski adetle bağlanmaz', async () => {
    const { s, ana } = await dagitilmamis([['4', '2027-01-10'], ['6', '2027-01-20']]);
    const [t1, t2] = s.takvim[0]!;
    let bolme: ReturnType<typeof dagit> | undefined;
    const govde = [{ adet: 4, takvimId: t1! }, { adet: 6, takvimId: t2! }];
    const emirSurumu = await surum('uretim_emri', ana.id);
    await o().vt.tx(async (db) => {
      // Kalem yazısı siparişi FOR UPDATE kilitler (siparisGuncelle); burada aynı kilit ve takvim yazısı elle tutulur.
      await db.sorgu('SELECT id FROM siparisler_siparis WHERE id = $1 FOR UPDATE', [s.id]);
      await db.sorgu('UPDATE siparisler_teslim_takvimi SET adet = 5 WHERE id = ANY($1::int[])', [[t1, t2]]);
      bolme = app.inject({
        method: 'POST', url: `/api/adimli-emirler/${String(ana.id)}/partilere-dagit`, payload: { surum: emirSurumu, partiler: govde },
        headers: { cookie: c.yazan, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
      }) as unknown as ReturnType<typeof dagit>;
      for (let tur = 0; ; tur += 1) {
        // Uygulama rolü yalnız kendi oturumlarının sorgusunu görür; bekleyen Bölme isteği de o roldedir.
        const bekleyen = await o().vt.tek<{ sayi: number }>(
          "SELECT count(*)::int AS sayi FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FOR SHARE OF s%'");
        if ((bekleyen?.sayi ?? 0) > 0) break;
        if (tur > 400) throw new Error('Bölme sipariş kilidini beklemedi');
        await new Promise((bitti) => setTimeout(bitti, 10));
      }
      // Risk k1: sipariş onayı gibi bu işlem de sipariş kilidinin altında emre yazar; Bölme emri kilitlememiş olmalı (yoksa kilitlenme döngüsü).
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE NOWAIT', [ana.id]);
    });
    const r = await bolme!;
    assert.equal(r.statusCode, 400, r.body);
    assert.match(r.body, /Parti 1 adedi teslim satırının adedinden farklı/);
    assert.deepEqual((await emirler(s.satirlar[0]!)).map((e) => [e.ust, e.ustKayit, e.takvim]), [[null, false, null]]);
  });
});
