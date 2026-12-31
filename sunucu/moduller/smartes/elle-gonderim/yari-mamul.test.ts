import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SmartesGonderCevabi, SmartesGonderimOnizlemesi } from '#paylasilan/sozlesme/smartes-elle-gonderim.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { uretimEmriAc } from '../../uretim-emirleri/disari.ts';
import { VARSAYILAN_AD_ALANI } from '../ayar.ts';
import { smartesIstemcisiKur } from '../istemci.ts';
import { sahteSmartesAc, type SahteSmartes } from '../sahte-smartes.ts';
import { gidenEmirleri, gonderimTuru, hesaplar, type TurOrtami, yeniBekleyenBellegi, yeniOkumaBellegi } from '../servis.ts';
import { gonderimIste, gonderimOnizle } from './servis.ts';

// 5766: çok katmanlı emrin alt parça adımı kendi stok kodu ve kendi tür içi sırasıyla gider; önce mamulün koduyla gitmiş iş olduğu gibi kalır.
// Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const DK = 60_000;

describe('5766 yarı mamulün adımı SmartES\'e (gerçek PostgreSQL, sahte SmartES)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  let yonetici = '';
  let [yoneticiId, projeId, tipId, digerTipId, merkezId, sayac] = [0, 0, 0, 0, 0, 0];
  let simdi = Date.parse('2026-10-12T08:00:00Z');
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const kimlik = async <T extends object = { id: number }>(sql: string, deger: unknown[] = []): Promise<T> => (await o().sahip.tek<T>(sql, deger))!;

  const istek = (yontem: 'GET' | 'POST', yol: string, govde?: unknown, c = yonetici) => app.inject({
    method: yontem, url: `/api${yol}`, headers: { cookie: c, ...(yontem === 'POST' ? { 'istek-kimligi': randomUUID() } : {}) }, ...(govde === undefined ? {} : { payload: govde as object }),
  });
  async function tamam<T = unknown>(yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<T> {
    const c = await istek(yontem, yol, govde);
    assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
    return c.json();
  }
  const ayar = (anahtar: string, deger: unknown) => tamam('POST', `/ayarlar/${anahtar}/degistir`, { deger });
  async function giris(kullaniciAdi: string): Promise<string> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  const turOrtami = (): TurOrtami => ({
    istemci: smartesIstemcisiKur({ adres: sahte.adres, adAlani: VARSAYILAN_AD_ALANI }, { bekle: async () => {}, istekSuresiMs: 5000, listeSuresiMs: 5000 }),
    saat: () => new Date(simdi), okumalar: yeniOkumaBellegi(), bekleyenler: yeniBekleyenBellegi(),
  });
  const tur = () => gonderimTuru(o().vt, turOrtami());
  const gidenler = () => sahte.cagrilar.filter((c) => c.metot.startsWith('WorkOrdersCreateUpdate')).map((c) => c.parametreler);
  const gonder = (isEmirleri: number[], kisi = yoneticiId): Promise<SmartesGonderCevabi> => o().vt.tx((db) => gonderimIste(db, kisi, isEmirleri, turOrtami().istemci, new Date(simdi)));
  const onizle = (emirId: number): Promise<SmartesGonderimOnizlemesi> => o().vt.tx((db) => gonderimOnizle(db, emirId, turOrtami().istemci, new Date(simdi)));
  async function istasyonAc(eslemeli = true): Promise<{ istasyonId: number; makineId: number }> {
    sayac += 1;
    const istasyonId = (await tamam<{ id: number }>('POST', '/istasyonlar', { kod: `ORNI${String(sayac)}`, ad: 'ORN istasyon', isMerkeziId: merkezId, tip: 'talasli' })).id;
    const makineId = (await kimlik('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [`ORNM${String(sayac)}`, istasyonId])).id;
    if (eslemeli) await tamam('POST', '/smartes/eslemeler/ata', { tur: 'istasyon', tmiId: istasyonId, smartesKod: `ORNS${String(sayac)}`, surum: null });
    return { istasyonId, makineId };
  }
  const kart = async (tur: string, ad: string): Promise<number> => {
    sayac += 1;
    const kimligi = `orn-${String(sayac)}`;
    return (await kimlik<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORG-', $3, 'aktif', $4, $5, $5) RETURNING no`, [kimligi, tur, sayac, JSON.stringify({ id: kimligi, com: { ad } }), yoneticiId])).no;
  };
  interface Emir { id: number; adimlar: number[]; urun: number; ym1: number; ym2: number; makineId: number; istasyonId: number }
  // Kök (10) iki alt parçayı bekler: YM1 birer, YM2 ikişer adet; ikisi de kendi rotasında OP 10 ve 20.
  async function emirKur(): Promise<Emir> {
    const { istasyonId, makineId } = await istasyonAc();
    const [urun, ym1, ym2] = [await kart('mamul', 'ORN mamul'), await kart('yarimamul', 'ORN ym1'), await kart('yarimamul', 'ORN ym2')];
    const rev = (await kimlik("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [urun, yoneticiId])).id;
    const patlatmaId = (await kimlik("INSERT INTO rota_patlatma (kok_malzeme_id, kok_rota_revizyonu_id, ozet, kisi_id) VALUES ($1, $2, 'orn', $3) RETURNING id", [urun, rev, yoneticiId])).id;
    const adim = (sira: number, opNo: number, malzemeNo: number, dugum: string, kaynakOpNo: number, carpan: number, onculler: number[]) => ({
      sira, opNo, ad: `Adım ${String(opNo)}`, operasyonTipiId: tipId, kaynak: { tur: 'makine' as const, id: makineId }, ayarSuresiDk: '12.5', birimSureDk: '1.5',
      terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      onculler: onculler.map((x) => ({ opNo: x, tur: 'bekleyen' as const, devirAdedi: null })), dugum: { ad: dugum, malzemeNo, kaynakOpNo, birimCarpani: String(carpan) },
      ...(dugum === '0' ? {} : { dal: `K${dugum.slice(2)}`, adetCarpani: carpan }),
    });
    const { uretimEmriId, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      projeId, malzemeNo: urun, adet: 7, teslim: null, kaynakRotaRevizyonId: rev, patlatmaId,
      isEmirleri: [adim(1, 1010, ym1, '0.1', 10, 1, []), adim(2, 1020, ym1, '0.1', 20, 1, [1010]), adim(3, 1030, ym2, '0.2', 10, 2, []), adim(4, 1040, ym2, '0.2', 20, 2, [1030]), adim(5, 10, urun, '0', 10, 1, [1020, 1040])],
    }));
    return { id: uretimEmriId, adimlar: [...isEmriIdleri], urun, ym1, ym2, makineId, istasyonId };
  }
  const kod = async (no: number): Promise<string> => (await kimlik<{ kod: string }>("SELECT onek || lpad(sira_no::text, 5, '0') AS kod FROM malzeme_katalog_karti WHERE no = $1", [no])).kod;
  const smartesKoduVer = (no: number, k: string | null) => o().sahip.sorgu('UPDATE malzeme_katalog_karti SET smartes_kodu = $2 WHERE no = $1', [no, k]);
  const ozetli = () => gidenler().map((p) => [p['WorkOrdersNo']?.split('-').at(-1), p['StockNo'], p['OperationCode'], Number(p['Quantity'])]);
  // Bu değişiklikten önce gitmiş hâl: bütün adımlar mamulün koduyla, numara emir boyunca (kök 10, alt parçalar 20'den).
  async function eskiKurallaGitmis(e: Emir): Promise<void> {
    await gonder(e.adimlar);
    await tur();
    const eskiKodlar = ['ORNFR20', 'ORNFR30', 'ORNFR40', 'ORNFR50', 'ORNFR10'];
    for (const [i, id] of e.adimlar.entries()) {
      const { ozet } = await kimlik<{ ozet: string }>('SELECT ozet FROM smartes_giden WHERE is_emri_id = $1', [id]);
      const alanlar = new Map(JSON.parse(ozet) as [string, unknown][]);
      alanlar.set('StockNo', await kod(e.urun)).set('StockDescription', 'ORN mamul').set('OperationCode', eskiKodlar[i]);
      await o().sahip.sorgu('UPDATE smartes_giden SET ozet = $2 WHERE is_emri_id = $1', [id, JSON.stringify([...alanlar])]);
    }
    sahte.cagrilar.length = 0;
  }

  before(async () => {
    ortam = await testVeritabaniKur('smartes_ym');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'eg-yonetici', parola: PAROLA }));
    yonetici = await giris('eg-yonetici');
    projeId = (await kimlik("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORNEG.1', 'ORN proje', $1) RETURNING id", [yoneticiId])).id;
    merkezId = (await tamam<{ id: number }>('POST', '/is-merkezleri', { kod: 'ORNEG', ad: 'ORN merkez' })).id;
    tipId = (await kimlik("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORNFR', 'ORN frezeleme', 'TAL') RETURNING id")).id;
    digerTipId = (await kimlik("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORNTR', 'ORN tornalama', 'TAL') RETURNING id")).id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORG-', 0) ON CONFLICT (onek) DO NOTHING");
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });
  beforeEach(async () => {
    sahte = await sahteSmartesAc();
    sahte.isleyiciler.set('OperationList', () => ({ tur: 'tablo', satirlar: ['ORNFR', 'ORNTR'].flatMap((k) => Array.from({ length: 30 }, (_, n) => ({ CODE: `${k}${String((n + 1) * 10)}`, NAME: 'ORN' }))) }));
    simdi += 24 * 60 * DK;
    await ayar('smartes.baglanti', true);
  });
  // Bir testin emri ötekinin turuna girmesin.
  afterEach(async () => {
    await sahte.kapat();
    await ayar('smartes.gonderim-kipi', 'elle');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE durum IN ('planli', 'basladi') AND acilis_kaynagi IS DISTINCT FROM 'smartes'");
    await o().sahip.sorgu('DELETE FROM smartes_giden');
    await o().sahip.sorgu('DELETE FROM smartes_istek');
  });


  test('her adım kendi parçasının stok kodu, adı ve baştan numarasıyla gider; iş emri numaraları ayrı, adet çarpanlı; pencere parçayı ve makineyi yazar', async () => {
    const e = await emirKur();
    await smartesKoduVer(e.ym2, 'SM-YM2');
    await tamam('POST', '/smartes/eslemeler/ata', { tur: 'makine', tmiId: e.makineId, smartesKod: 'ORN-MK', surum: null });
    const [aday, eslemesiz] = [await istasyonAc(false), await istasyonAc(false)];
    await tamam('POST', '/smartes/eslemeler/ata', { tur: 'makine', tmiId: aday.makineId, smartesKod: 'ORN-MK2', surum: null });
    for (const m of [aday.makineId, eslemesiz.makineId]) await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_adayi (is_emri_id, makine_id) VALUES ($1, $2)', [e.adimlar[0], m]);
    const g = await onizle(e.id);
    const [mamul, ym1] = [await kod(e.urun), await kod(e.ym1)];
    assert.deepEqual(g.urun, { kod: mamul, ad: 'ORN mamul' });
    assert.deepEqual(g.adimlar.map((a) => [a.opNo, a.parca?.dal ?? null, a.parca?.kod ?? null, a.parca?.ad ?? null, a.parca?.rotaOpNo ?? null]), [
      [1010, 'K1', ym1, 'ORN ym1', 10], [1020, 'K1', ym1, 'ORN ym1', 20], [1030, 'K2', await kod(e.ym2), 'ORN ym2', 10], [1040, 'K2', await kod(e.ym2), 'ORN ym2', 20], [10, null, null, null, null],
    ]);
    assert.deepEqual(g.adimlar[0]!.makineler?.map((m) => [m.secilen, m.smartesKod]), [[true, 'ORN-MK'], [false, 'ORN-MK2'], [false, null]]);
    assert.deepEqual(g.adimlar[4]!.makineler?.map((m) => m.smartesKod), ['ORN-MK']);
    await gonder(e.adimlar);
    await tur();
    assert.deepEqual(ozetli(), [
      ['1010', ym1, 'ORNFR10', 7], ['1020', ym1, 'ORNFR20', 7], ['1030', 'SM-YM2', 'ORNFR10', 14], ['1040', 'SM-YM2', 'ORNFR20', 14], ['10', mamul, 'ORNFR10', 7],
    ]);
    assert.deepEqual(gidenler().map((p) => p['StockDescription']), ['ORN ym1', 'ORN ym1', 'ORN ym2', 'ORN ym2', 'ORN mamul']);
    assert.equal(gidenler()[0]!['MachineCode'], 'ORN-MK,ORN-MK2');
    // Aynı değer ikinci kez gitmez; giden listesi gerçekten gidenle aynı kodu gösterir.
    assert.deepEqual((await onizle(e.id)).adimlar.map((a) => a.hal), Array(5).fill('guncel'));
    const liste = async () => (await o().vt.tx((db) => gidenEmirleri(db, { sayfa: 1 }, turOrtami().istemci))).emirler.find((x) => x.emirId === e.id)!.adimlar;
    assert.deepEqual((await liste()).map((a) => [a.opNo, a.operasyonKodu === a.gidecekKod, a.eskiKural]), [[10, true, false], [1010, true, false], [1020, true, false], [1030, true, false], [1040, true, false]]);
    // Gitmemiş adımın gidecek kodu da parçanın içinde sayılır.
    await o().sahip.sorgu('DELETE FROM smartes_giden WHERE is_emri_id = $1', [e.adimlar[2]]);
    assert.equal((await liste()).find((a) => a.opNo === 1030)!.gidecekKod, 'ORNFR10');
  });

  test('mamulün koduyla gitmiş iş güncel sayılır ve otomatik turda gitmez; adedi değişince eski stok ve kodla güncellenir, mamulün kodu değişse de', async () => {
    const e = await emirKur();
    await eskiKurallaGitmis(e);
    const mamul = await kod(e.urun);
    assert.deepEqual((await onizle(e.id)).adimlar.map((a) => a.hal), Array(5).fill('guncel'));
    await ayar('smartes.gonderim-kipi', 'otomatik');
    await tur();
    assert.deepEqual(gidenler(), []);
    await smartesKoduVer(e.urun, 'SM-MAMUL');
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 8 WHERE id = $1', [e.id]);
    await tur();
    assert.deepEqual(ozetli(), [['1010', mamul, 'ORNFR20', 8], ['1020', mamul, 'ORNFR30', 8], ['1030', mamul, 'ORNFR40', 16], ['1040', mamul, 'ORNFR50', 16], ['10', 'SM-MAMUL', 'ORNFR10', 8]]);
    // Çevrim karşılaştırması da işi SmartES'teki stoğu ve koduyla arar.
    await o().sahip.sorgu(`INSERT INTO smartes_cevrim_suresi (anahtar, stok_no, operasyon_kodu, cevrim_metni, ham, ilk_okuma, son_okuma) VALUES ('a', $1, 'ORNFR20', '00:01:30', '{}', now(), now()), ('b', $2, 'ORNFR10', '00:01:30', '{}', now(), now())`, [mamul, await kod(e.ym1)]);
    const h = await o().vt.tx(async (db) => hesaplar(db, (await kullaniciYukle(db, yoneticiId))!, new Date(simdi)));
    assert.deepEqual(h.cevrim.map((c) => [c.operasyonKodu, c.tanimliSaniye]).sort(), [['ORNFR10', null], ['ORNFR20', 90]]);
  });

  test('operasyon tipi değişirse stok ve kod birlikte yenilenir; bağı kopan eski iş yeniden gönderilince yeni kuralla gider', async () => {
    const e = await emirKur();
    await eskiKurallaGitmis(e);
    const ym1 = await kod(e.ym1);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_tipi_id = $2 WHERE id = $1', [e.adimlar[0], digerTipId]);
    const ilk = (await onizle(e.id)).adimlar[0]!;
    assert.equal(ilk.hal, 'degisti');
    assert.deepEqual(ilk.farklar.filter((f) => f.alan === 'Stok' || f.alan === 'Operasyon').map((f) => f.yeni), [ym1, 'ORNTR10']);
    await o().sahip.sorgu('DELETE FROM smartes_giden WHERE is_emri_id = $1', [e.adimlar[2]]);
    await gonder([e.adimlar[2]!]);
    await tur();
    assert.deepEqual(ozetli(), [['1030', await kod(e.ym2), 'ORNFR10', 14]]);
  });

  test('SmartES yarı mamulün stoğunu reddederse yalnız o adımlar durur, nedeni görünür, ötekiler gider', async () => {
    const e = await emirKur();
    const ym1 = await kod(e.ym1);
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', (p) => (p['StockNo'] === ym1 ? { tur: 'skaler', etkilenen: 0, hata: 'ORN stok yok' } : { tur: 'skaler', etkilenen: 1, hata: '' }));
    await gonder(e.adimlar);
    await tur();
    const hal = await o().sahip.sorgu<{ is_emri_id: number; durum: string; son_hata: string | null }>('SELECT is_emri_id, durum, son_hata FROM smartes_giden WHERE is_emri_id = ANY($1) ORDER BY is_emri_id', [e.adimlar]);
    assert.deepEqual(hal.map((x) => [x.durum === 'hata', x.son_hata?.includes('ORN stok yok') ?? false]), [[true, true], [true, true], [false, false], [false, false], [false, false]]);
  });
});
