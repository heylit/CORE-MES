import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { degisiklikKarariCozucusuKaydet, emirIptalEt, emirAdimlari, smartesHareketi, uretimEmriAc } from '../../uretim-emirleri/disari.ts';
import { VARSAYILAN_AD_ALANI } from '../ayar.ts';
import { esle } from '../elle-esleme/servis.ts';
import { gonderimIste, gonderimOnizle } from '../elle-gonderim/servis.ts';
import { eskiAcikKapat, eskiAcikListesi } from '../eski-acik/servis.ts';
import { smartesIstemcisiKur } from '../istemci.ts';
import { gonderimTetiginiSifirla, gonderimTiki } from '../isler.ts';
import { kapatmaIste } from '../kapatma/servis.ts';
import { ROZET_NEDENI_AZAMI } from '../kurallar.ts';
import { sahteSmartesAc, type SahteSmartes } from '../sahte-smartes.ts';
import { duranlariYenidenGonder, emirDurumlari, gidenEmirleri, gidenIzleme, type TurOrtami, yeniBekleyenBellegi, yeniOkumaBellegi } from '../servis.ts';
import { smartesTarihi } from '../soap.ts';
import { BEKLETME_AYARI, bekletmeRozeti, BULUNAMADI, CALISMA_SURUYOR, ZATEN_BITMIS, ZATEN_PASIF } from './kurallar.ts';

// 5410: beklemedeki emrin başlamamış işi SmartES'e gitmez, gönderilmişi orada pasife alınır. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const [DK, SAAT, GUN] = [60_000, 3_600_000, 86_400_000];
type Satir = Record<string, string>;
const tablo = (satirlar: Satir[]) => ({ tur: 'tablo' as const, satirlar });

describe('5410 bekletme rozeti', () => {
  const an = new Date('2026-12-01T08:00:00Z');
  const iz = (ek: object = {}) => ({ kapatti: null, hata: null, ardisikHata: 0, sonrakiDeneme: null, ...ek });
  const r = (b: object, g: object | null = {}, o: object = {}) =>
    bekletmeRozeti({ beklemede: true, yansir: true, iz: null, ...b }, g === null ? null : { durum: 'gonderildi', ozet: '[]', smartesId: null, ...g }, { baglantiAcik: true, istek: false, anaFark: null, ...o });
  const kisa = (x: ReturnType<typeof r>) => (typeof x === 'object' && x !== null ? `${x.durum}: ${x.neden}` : x);
  test('beklerken: açık kalan iş her nedeniyle uyarır, kapanan pasif yazar', () => {
    assert.equal(kisa(r({}, null)), 'gitmez');
    assert.equal(kisa(r({}, { durum: 'hata', ozet: null })), 'gitmez');
    assert.match(kisa(r({}))!, /^sirada: .*pasife alınacak/);
    assert.match(kisa(r({ yansir: false }))!, /^acik-kaldi: .*başlatılabilir/);
    assert.match(kisa(r({}, { smartesId: 5 }))!, /^acik-kaldi: .*elle eşlenen/);
    assert.match(kisa(r({}, {}, { baglantiAcik: false }))!, /^acik-kaldi: .*bağlantısı kapalı/);
    assert.match(kisa(r({ iz: iz({ hata: CALISMA_SURUYOR, sonrakiDeneme: an }) }))!, /^acik-kaldi: .*çalışma sürüyor/);
    assert.match(kisa(r({ iz: iz({ hata: 'ORN ret', sonrakiDeneme: an }) }))!, /^acik-kaldi: .*pasife alınamadı: ORN ret/);
    assert.match(kisa(r({ iz: iz({ hata: ZATEN_BITMIS, sonrakiDeneme: an }) }))!, /^durdu: /);
    const yanitsiz = { durum: 'hata', ozet: null, sonrakiDeneme: an };
    assert.match(kisa(r({}, yanitsiz))!, /^sirada: /);
    assert.match(kisa(r({ yansir: false }, yanitsiz))!, /^acik-kaldi: .*açılmış olabilir/);
    assert.match(kisa(r({}, yanitsiz, { baglantiAcik: false }))!, /^acik-kaldi: .*açılmış olabilir/);
    assert.equal(kisa(r({ iz: iz({ hata: BULUNAMADI }) }, yanitsiz)), 'gitmez');
    assert.match(kisa(r({ iz: iz({ hata: ZATEN_PASIF, sonrakiDeneme: an }) }))!, /^pasif: /);
    assert.match(kisa(r({ iz: iz({ kapatti: an }) }, { durum: 'kapandi' }))!, /^pasif: .*kalkınca açılır/);
    assert.equal(kisa(r({}, { durum: 'kapandi' })), 'pasif: Emir beklemede');
  });
  test('kalkınca: yalnız bekletmenin kapattığı iş için söz söyler', () => {
    const b = (ek: object = {}) => ({ beklemede: false, iz: iz({ kapatti: an, ...ek }) });
    assert.equal(r({ beklemede: false }), null);
    assert.equal(r({ beklemede: false, iz: iz({ hata: 'ORN', sonrakiDeneme: an }) }), null);
    assert.match(kisa(r(b()))!, /^sirada: .*açılacak/);
    assert.match(kisa(r(b(), {}, { baglantiAcik: false }))!, /^sirada: .*bağlantısı açılınca/);
    assert.match(kisa(r(b({ hata: 'ORN ret', sonrakiDeneme: an })))!, /^guncelleme-bekliyor: .*açılamadı: ORN ret/);
    assert.match(kisa(r(b(), {}, { anaFark: 'Adet 40 → 50' }))!, /^degisti: Adet 40 → 50/);
    assert.match(kisa(r(b(), {}, { anaFark: 'Adet 40 → 50', istek: true }))!, /^sirada: /);
    assert.equal(kisa(r(b(), { durum: 'hata', sonHata: 'ORN ret' }, { anaFark: 'Adet 40 → 50' })), "durdu: Bekletme kalktı, SmartES'te açılamadı: ORN ret");
    assert.match(kisa(r(b(), { durum: 'hata', sonHata: 'ORN ağ', sonrakiDeneme: an }))!, /^guncelleme-bekliyor: .*ORN ağ/);
  });
});

describe('5410 beklemedeki emir SmartES\'te (gerçek PostgreSQL, sahte SmartES)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  let [yonetici, kararliEmir] = ['', 0];
  let [yoneticiId, projeId, tipId, merkezId, sayac] = [0, 0, 0, 0, 0];
  let oncekiCozucu: ReturnType<typeof degisiklikKarariCozucusuKaydet> = null;
  let simdi = Date.parse('2026-11-02T08:00:00Z');
  interface Emir { id: number; adim: number }
  interface IsEmri { id: number; no: string; stok: string; adet: number; pasif: boolean; bitti: boolean; erp: string; tarih: Date }
  let isler: IsEmri[] = [];
  let calismalar: Satir[] = [];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const kimlik = async <T extends object = { id: number }>(sql: string, deger: unknown[] = []): Promise<T> => (await o().sahip.tek<T>(sql, deger))!;
  async function tamam<T = unknown>(yol: string, govde: unknown = {}): Promise<T> {
    const c = await app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: yonetici, 'istek-kimligi': randomUUID() }, payload: govde as object });
    assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
    return c.json();
  }
  const ayar = (anahtar: string, deger: unknown) => tamam(`/ayarlar/${anahtar}/degistir`, { deger });
  let turOrtami: TurOrtami;
  const istemci = () => turOrtami.istemci;
  // Bütün gönderim işi: kapatma, bekletme, gönderim ve bağ güncellemesi canlıdaki sırasıyla.
  const tur = async (): Promise<void> => {
    simdi += 6 * DK;
    gonderimTetiginiSifirla(() => new Date(simdi));
    await gonderimTiki(o().vt, () => new Date(simdi), turOrtami);
  };
  // Yalnız olay ya da tur tetiklediyse koşar; 5 dakikalık yedek aralık dolmamıştır.
  const tetikli = async (): Promise<void> => { simdi += 20_000; await gonderimTiki(o().vt, () => new Date(simdi), turOrtami); };
  const yazmalar = () => sahte.cagrilar.filter((c) => /Create|Update|Delete/.test(c.metot)).map((c) => [c.parametreler['WorkOrdersNo'], c.parametreler['IsPassive'], c.parametreler['Quantity']]);
  // Dokunulmayacak iş için SmartES her turda yeniden okunmaz.
  const okumalar = () => sahte.cagrilar.filter((c) => c.metot === 'WorkordersList').length;
  const gonder = (isEmirleri: number[]) => o().vt.tx((db) => gonderimIste(db, yoneticiId, isEmirleri, istemci(), new Date(simdi)));
  const onizle = async (emirId: number) => (await o().vt.tx((db) => gonderimOnizle(db, emirId, istemci(), new Date(simdi)))).adimlar;
  const rozet = async (emirId: number): Promise<SmartesEmirDurumlariCevabi['emirler'][number]> => (await o().vt.tx((db) => emirDurumlari(db, [emirId], istemci()))).emirler[0]!;
  const adimRozetleri = async (emirId: number) => (await rozet(emirId)).adimlar.map((a) => a.durum ?? a.gonderilmez);
  const beklet = (emirId: number) => tamam(`/uretim-emirleri/${String(emirId)}/beklet`, { neden: 'malzeme' });
  const kaldir = (emirId: number) => tamam(`/uretim-emirleri/${String(emirId)}/bekletme-kaldir`);
  const kaldirVarsa = async (emirId: number) => { if ((await rozet(emirId)).adimlar.some((a) => a.beklemede)) await kaldir(emirId); };
  const adetYaz = (emirId: number, adet: number) => o().sahip.sorgu('UPDATE uretim_emri SET adet = $2 WHERE id = $1', [emirId, adet]);
  const iz = (isEmriId: number) => o().sahip.tek<{ kapatti: Date | null; hata: string | null }>('SELECT kapatti, hata FROM smartes_bekletme WHERE is_emri_id = $1', [isEmriId]);
  const istekDurumu = async (isEmriId: number) => (await o().sahip.tek<{ durum: string }>("SELECT durum FROM smartes_istek WHERE is_emri_id = $1 AND islem = 'gonder' ORDER BY id DESC LIMIT 1", [isEmriId]))?.durum;
  const kayitli = (isEmriId: number): IsEmri => isler.find((x) => x.erp === String(isEmriId))!;
  const baslat = (emirId: number, isEmriId: number) => o().vt.tx((db) => smartesHareketi(db, yoneticiId, emirId, isEmriId, { tur: 'baslat', an: new Date(simdi - SAAT).toISOString() }, ++sayac));

  async function kur(adimSayisi = 1): Promise<{ id: number; adimlar: number[] }> {
    sayac += 1;
    const istasyonId = (await tamam<{ id: number }>('/istasyonlar', { kod: `ORBI${String(sayac)}`, ad: 'ORN istasyon', isMerkeziId: merkezId, tip: 'talasli' })).id;
    const makineId = (await kimlik('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [`ORBM${String(sayac)}`, istasyonId])).id;
    await tamam('/smartes/eslemeler/ata', { tur: 'istasyon', tmiId: istasyonId, smartesKod: `ORBS${String(sayac)}`, surum: null });
    await o().sahip.sorgu("UPDATE istasyon SET sayim_kaynagi = 'smartes', sayim_kaynagi_gecerlilik = '2026-01-01' WHERE id = $1", [istasyonId]);
    const kart = (await kimlik<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORB-', $2, 'aktif', $3, $4, $4) RETURNING no`, [`orb-${String(sayac)}`, sayac, JSON.stringify({ id: `orb-${String(sayac)}`, com: { ad: 'ORN flanş' } }), yoneticiId])).no;
    const revizyon = (await kimlik("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [kart, yoneticiId])).id;
    const { uretimEmriId, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      projeId, malzemeNo: kart, adet: 40, teslim: '2027-01-20', kaynakRotaRevizyonId: revizyon,
      isEmirleri: Array.from({ length: adimSayisi }, (_, n) => ({
        sira: n + 1, opNo: (n + 1) * 10, ad: `Adım ${String(n + 1)}`, operasyonTipiId: tipId, kaynak: { tur: 'makine' as const, id: makineId }, ayarSuresiDk: '12.5', birimSureDk: '1.5',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      })),
    }));
    return { id: uretimEmriId, adimlar: [...isEmriIdleri] };
  }
  async function gonderilmis(adimSayisi = 1) {
    const e = await kur(adimSayisi);
    await gonder(e.adimlar);
    for (let n = 0; n < adimSayisi; n += 10) await tur();
    assert.deepEqual(new Set(await adimRozetleri(e.id)), new Set(['gonderildi']));
    sahte.cagrilar.length = 0;
    return e;
  }

  before(async () => {
    ortam = await testVeritabaniKur('smartes_bekletme');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'eb-yonetici', parola: PAROLA }));
    yonetici = String((await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'eb-yonetici', parola: PAROLA } })).headers['set-cookie']).split(';')[0] ?? '';
    projeId = (await kimlik("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORNEB.1', 'ORN proje', $1) RETURNING id", [yoneticiId])).id;
    merkezId = (await tamam<{ id: number }>('/is-merkezleri', { kod: 'ORNEB', ad: 'ORN merkez' })).id;
    tipId = (await kimlik("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORBFR', 'ORN frezeleme', 'TAL') RETURNING id")).id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORB-', 0) ON CONFLICT (onek) DO NOTHING");
    oncekiCozucu = degisiklikKarariCozucusuKaydet(async (_db, idler) => (idler.includes(kararliEmir) ? [{ uretimEmriId: kararliEmir, no: 'ORN-DE-1', yayin: new Date(simdi).toISOString(), kisiId: yoneticiId, etki: 'bekliyor' }] : []));
  });
  after(async () => { degisiklikKarariCozucusuKaydet(oncekiCozucu); await app?.close(); await ortam?.kaldir(); });
  beforeEach(async () => {
    sahte = await sahteSmartesAc();
    [isler, calismalar, kararliEmir] = [[], [], 0];
    turOrtami = {
      istemci: smartesIstemcisiKur({ adres: sahte.adres, adAlani: VARSAYILAN_AD_ALANI }, { bekle: async () => {}, istekSuresiMs: 5000, listeSuresiMs: 5000, anlikSuresiMs: 5000 }),
      saat: () => new Date(simdi), okumalar: yeniOkumaBellegi(), bekleyenler: yeniBekleyenBellegi(),
    };
    sahte.isleyiciler.set('OperationList', () => tablo(Array.from({ length: 30 }, (_, n) => ({ CODE: `ORBFR${String((n + 1) * 10)}`, NAME: 'ORN' }))));
    sahte.isleyiciler.set('StocksList', () => tablo([{ ID: '1', STOCK_NO: 'ORN-SK', STOCK_DESCRIPTION: 'ORN' }, ...isler.map((x) => ({ ID: String(x.id), STOCK_NO: x.stok, STOCK_DESCRIPTION: 'ORN mil' }))]));
    // Canlıdaki gibi listeyi planlanan başlangıcıyla süzer.
    sahte.isleyiciler.set('WorkordersList', (p) => tablo(isler.filter((x) => (p['WorkOrderNo'] ?? '') === '' || x.no.includes(p['WorkOrderNo']!))
      .filter((x) => smartesTarihi(x.tarih) >= p['StartDate']! && smartesTarihi(x.tarih) <= p['EndDate']!).map((x) => ({
        ID: String(x.id), WORKORDER_NO: x.no, TRACKING_NO: 'ORN-TAKIP', STOCK_ID: String(x.id), STOCK_INFORMATION: `${x.stok} - ORN mil`, WORKSTATION_INFORMATION: 'ORNS - ORN istasyon', OPERATION_INFORMATION: 'ORBFR10 - ORN op',
        MACHINE_INFORMATION: 'ORNM1 - ORN tezgah', WORKORDER_DATE: smartesTarihi(x.tarih), DELIVERY_DATETIME: '2027-01-20T00:00:00+03:00', TOTAL_QUANTITY: String(x.adet), PRODUCED_QUANTITY: '0',
        MULTIPLIER: '2', DESCRIPTION: 'ORN açıklama', PRIORITY: '3', PRIORITY2: '1', ISQUALITYCONTROL: 'true', ERP_ID: x.erp, ROUTE_CODE: 'ORN-R', ESTIMATED_PREPARATION_TIME: '60', ESTIMATED_RUN_TIME: '30', ESTIMATED_RESET_TIME: '5',
        ISDONE: String(x.bitti), ISPASSIVE: String(x.pasif),
      }))));
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', (p) => {
      const x = isler.find((y) => y.no === p['WorkOrdersNo']);
      const g = { adet: Number(p['Quantity']), bitti: p['IsDone'] === 'true', pasif: p['IsPassive'] === 'true' };
      if (x === undefined) isler.push({ id: 90_000 + isler.length, no: p['WorkOrdersNo']!, stok: p['StockNo']!, erp: p['ErpID'] ?? '', tarih: new Date(simdi), ...g });
      else Object.assign(x, g);
      return { tur: 'skaler', etkilenen: 1 };
    });
    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo(calismalar));
    // Her test sabah başlar: gün dönümü teste denk gelirse otomatik kipte plan tarihi değişir ve gönderilmiş işler yeniden gider.
    simdi = (Math.floor(simdi / GUN) + 1) * GUN + 8 * SAAT;
    await ayar('smartes.baglanti', true);
    await ayar(BEKLETME_AYARI, true);
  });
  // Bir testin emri ötekinin turuna girmesin.
  afterEach(async () => {
    await sahte.kapat();
    await ayar('smartes.gonderim-kipi', 'elle');
    await o().sahip.sorgu("DELETE FROM smartes_esleme WHERE tur = 'istasyon'");
    await o().sahip.sorgu('DELETE FROM smartes_giden');
    await o().sahip.sorgu('DELETE FROM smartes_istek');
  });

  for (const yansir of [true, false]) {
    test(`A1, A2: beklemedeki emrin gitmemiş adımı gönderilemez; önceden verilmiş istek açık kalır, bekletme kalkınca gider (ayar ${yansir ? 'açık' : 'kapalı'})`, async () => {
      await ayar(BEKLETME_AYARI, yansir);
      const e = await kur(2);
      await gonder([e.adimlar[0]!]);
      await beklet(e.id);
      await tur();
      assert.deepEqual([yazmalar(), await istekDurumu(e.adimlar[0]!)], [[], 'bekliyor']);
      const r = await rozet(e.id);
      assert.deepEqual([r.toplam.gonderilmez, r.adimlar.map((a) => [a.durum, a.gonderilmez, a.beklemede, a.neden])],
        ['beklemede', [[null, 'beklemede', true, 'Emir beklemede; bekletme kalkınca gider'], [null, 'beklemede', true, 'Emir beklemede; bekletme kalkınca gönderin']]]);
      assert.deepEqual((await onizle(e.id)).map((a) => [a.hal, a.neden]), [['gitmez', 'Emir beklemede; bekletme kalkınca gider'], ['gitmez', 'Emir beklemede; bekletme kalkınca gönderin']]);
      await assert.rejects(gonder([e.adimlar[1]!]), /Emir beklemede/);
      await kaldir(e.id);
      await tur();
      assert.deepEqual([yazmalar().length, await istekDurumu(e.adimlar[0]!), await adimRozetleri(e.id)], [1, 'tamam', ['gonderildi', 'gonderilmedi']]);
    });
  }

  test('A3: otomatik kipte beklemedeki emir gitmez, bekletme kalkınca gider', async () => {
    await ayar('smartes.gonderim-kipi', 'otomatik');
    const e = await kur();
    await beklet(e.id);
    await tur();
    assert.deepEqual([yazmalar(), await adimRozetleri(e.id)], [[], ['beklemede']]);
    await kaldir(e.id);
    await tur();
    assert.deepEqual([yazmalar().length, await adimRozetleri(e.id)], [1, ['gonderildi']]);
  });

  for (const kip of ['elle', 'otomatik']) {
    test(`A4, A13 (${kip}): gönderilmiş iş SmartES'in o anki değerleriyle pasif olur, bekletme kalkınca açılır; her geçişte tek çağrı`, async () => {
      const e = await gonderilmis();
      await ayar('smartes.gonderim-kipi', kip);
      kayitli(e.adimlar[0]!).adet = 38;
      const { no } = kayitli(e.adimlar[0]!);
      for (const _ of [1, 2]) {
        sahte.cagrilar.length = 0;
        await beklet(e.id);
        assert.deepEqual(await adimRozetleri(e.id), ['sirada']);
        await tur();
        await tur();
        assert.deepEqual(yazmalar(), [[no, 'true', '38']]);
        const [a] = (await rozet(e.id)).adimlar;
        assert.deepEqual([a!.durum, a!.neden, a!.beklemede], ['pasif', 'Emir beklemede; bekletme kalkınca açılır', true]);
        await kaldir(e.id);
        assert.match((await rozet(e.id)).adimlar[0]!.neden ?? '', /açılacak/);
        await tur();
        await tur();
        assert.deepEqual(yazmalar(), [[no, 'true', '38'], [no, 'false', '38']]);
        assert.deepEqual([await adimRozetleri(e.id), await iz(e.adimlar[0]!)], [['gonderildi'], null]);
      }
    });
  }

  test('ayar kapalıyken gönderilmiş işe dokunulmaz, rozet açık kaldığını yazar; ayar açılınca bekleyen emir pasif olur', async () => {
    await ayar(BEKLETME_AYARI, false);
    const e = await gonderilmis();
    await beklet(e.id);
    await tur();
    assert.deepEqual([yazmalar(), await adimRozetleri(e.id)], [[], ['acik-kaldi']]);
    await ayar(BEKLETME_AYARI, true);
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, await adimRozetleri(e.id)], [true, ['pasif']]);
    // Ayar kapatılınca yeni bekletmeye dokunulmaz, CORE'un kapattığı iş yine açılır.
    await ayar(BEKLETME_AYARI, false);
    const yeni = await kur();
    await gonder(yeni.adimlar);
    await tur();
    await beklet(yeni.id);
    await tur();
    assert.equal(kayitli(yeni.adimlar[0]!).pasif, false);
    await kaldir(e.id);
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, await adimRozetleri(e.id)], [false, ['gonderildi']]);
  });

  test('Ş1: haftaya ve geçen ay planlı iş de pasif olur', async () => {
    const e = await gonderilmis(2);
    kayitli(e.adimlar[0]!).tarih = new Date(simdi + 7 * GUN);
    kayitli(e.adimlar[1]!).tarih = new Date(simdi - 45 * GUN);
    await beklet(e.id);
    await tur();
    assert.deepEqual([isler.map((x) => x.pasif), await adimRozetleri(e.id)], [[true, true], ['pasif', 'pasif']]);
    await kaldir(e.id);
    await tur();
    assert.deepEqual([isler.map((x) => x.pasif), await adimRozetleri(e.id)], [[false, false], ['gonderildi', 'gonderildi']]);
  });

  test('Ş1: SmartES\'te bitmiş, önceden pasif, bulunamayan ya da çift kayda dokunulmaz; önceden pasif olan kalkınca açılmaz', async () => {
    const e = await gonderilmis(4);
    const [bitmis, pasif, yok, cift] = e.adimlar.map(kayitli);
    bitmis!.bitti = true;
    pasif!.pasif = true;
    isler.push({ ...cift!, id: 95_000, erp: '' });
    isler = isler.filter((x) => x !== yok);
    await beklet(e.id);
    await tur();
    assert.deepEqual(yazmalar(), []);
    assert.deepEqual(await adimRozetleri(e.id), ['durdu', 'pasif', 'acik-kaldi', 'acik-kaldi']);
    assert.deepEqual((await rozet(e.id)).adimlar.slice(2).map((a) => a.neden), [
      'Emir beklemede; SmartES\'te pasife alınamadı: SmartES\'te bulunamadı', 'Emir beklemede; SmartES\'te pasife alınamadı: SmartES\'te aynı numaralı birden çok kayıt var']);
    await kaldir(e.id);
    await tur();
    assert.deepEqual([yazmalar(), pasif!.pasif, await iz(e.adimlar[1]!), await adimRozetleri(e.id)], [[], true, null, ['gonderildi', 'gonderildi', 'gonderildi', 'gonderildi']]);
  });

  test('A5, A14: başlamış adıma dokunulmaz; beklerken başlayan adım yeniden açılır', async () => {
    const e = await gonderilmis(2);
    await baslat(e.id, e.adimlar[0]!);
    await beklet(e.id);
    await tur();
    assert.deepEqual([isler.map((x) => x.pasif), await adimRozetleri(e.id)], [[false, true], ['gonderildi', 'pasif']]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [e.adimlar[1]]);
    await tur();
    assert.deepEqual([isler.map((x) => x.pasif), await adimRozetleri(e.id)], [[false, false], ['gonderildi', 'gonderildi']]);
  });

  test('A6, Ş2: SmartES\'te çalışma sürerken pasife alınmaz, bitince alınır; CORE\'daki eski açık satır engel olmaz, okunamazsa atlanır', async () => {
    const e = await gonderilmis();
    const { no } = kayitli(e.adimlar[0]!);
    await o().sahip.sorgu("INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, baslangic, ham, ilk_okuma, son_okuma) VALUES (7001, $1, now() - interval '9 days', '{}', now(), now())", [no]);
    const surer: Satir = { WORKORDER_STATUS_ID: '7002', WORKORDER_NO: no, MACHINE_CODE: 'ORNM', START_DATETIME: smartesTarihi(new Date(simdi - SAAT)) };
    calismalar = [surer];
    await beklet(e.id);
    await tur();
    assert.deepEqual([yazmalar(), (await rozet(e.id)).adimlar.map((a) => [a.durum, a.neden])], [[], [['acik-kaldi', `Emir beklemede; ${CALISMA_SURUYOR}`]]]);
    sahte.isleyiciler.set('WorkOrdersStatusList', () => ({ tur: 'fault', ileti: 'ORN çalışma' }));
    await tur();
    assert.deepEqual(yazmalar(), []);
    assert.match((await rozet(e.id)).toplam.neden ?? '', /ORN çalışma/);
    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo([{ ...surer, END_DATETIME: smartesTarihi(new Date(simdi)) }]));
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, await adimRozetleri(e.id)], [true, ['pasif']]);
  });

  test('A7: beklerken adedi değişen iş elle kipte eski adetle açılmaz, "Değişti" yazar; gönderince yeni adetle açılır', async () => {
    const e = await gonderilmis();
    await beklet(e.id);
    await tur();
    await adetYaz(e.id, 50);
    await kaldir(e.id);
    await tur();
    const r = await rozet(e.id);
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, r.toplam.durum, r.toplam.neden], [true, 'degisti', 'Adet 40 → 50; bekletmede pasife alındı, gönderince açılır']);
    assert.ok(r.toplam.neden!.length <= ROZET_NEDENI_AZAMI);
    await gonder(e.adimlar);
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, kayitli(e.adimlar[0]!).adet, await adimRozetleri(e.id), await iz(e.adimlar[0]!)], [false, 50, ['gonderildi'], null]);
  });

  test('A8: otomatik kipte beklerken adedi değişen iş yeni adediyle, tek çağrıyla açılır', async () => {
    const e = await gonderilmis();
    await ayar('smartes.gonderim-kipi', 'otomatik');
    await beklet(e.id);
    await adetYaz(e.id, 50);
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, kayitli(e.adimlar[0]!).adet], [true, 40]);
    await kaldir(e.id);
    await tur();
    assert.deepEqual(yazmalar().map(([, pasif, adet]) => [pasif, adet]), [['true', '40'], ['false', '50']]);
    assert.deepEqual([await adimRozetleri(e.id), await iz(e.adimlar[0]!)], [['gonderildi'], null]);
  });

  for (const kip of ['elle', 'otomatik']) {
    test(`A9 (${kip}): cevabı gelmeyen pasife alma SmartES'te işlediyse iş açılır, işlemediyse çağrı atılmaz, bekletme sürüyorsa ikinci kez yazılmaz`, async () => {
      const asil = sahte.isleyiciler.get('WorkOrdersCreateUpdate')!;
      for (const [isledi, surer] of [[true, false], [false, false], [true, true]]) {
        const e = await gonderilmis();
        await ayar('smartes.gonderim-kipi', kip);
        const is = kayitli(e.adimlar[0]!);
        sahte.isleyiciler.set('WorkOrdersCreateUpdate', (p, ek) => { if (isledi) asil(p, ek); return { tur: 'http', durum: 500, govde: 'x' }; });
        await beklet(e.id);
        await tur();
        assert.deepEqual([is.pasif, await adimRozetleri(e.id)], [isledi, ['acik-kaldi']]);
        sahte.isleyiciler.set('WorkOrdersCreateUpdate', asil);
        sahte.cagrilar.length = 0;
        if (!surer) await kaldir(e.id);
        simdi += SAAT;
        await tur();
        const beklenen = surer ? [[], true, ['pasif']] : [isledi ? [[is.no, 'false', '40']] : [], false, ['gonderildi']];
        assert.deepEqual([yazmalar().filter(([no]) => no === is.no), is.pasif, await adimRozetleri(e.id)], beklenen);
        assert.equal(await iz(e.adimlar[0]!) !== null, surer);
        await kaldirVarsa(e.id);
        await tur();
        await ayar('smartes.gonderim-kipi', 'elle');
      }
    });
  }

  test('T1: SmartES açmazsa (ret, "tamam" deyip pasif bırakma, cevapsız) iz durur, nedeni yazılır, yeniden denenir', async () => {
    const asil = sahte.isleyiciler.get('WorkOrdersCreateUpdate')!;
    const e = await gonderilmis();
    await beklet(e.id);
    await tur();
    await kaldir(e.id);
    for (const [cevap, neden] of [
      [{ tur: 'skaler', etkilenen: 0, hata: 'ORN ret' }, /açılamadı: .*ORN ret/], [{ tur: 'skaler', etkilenen: 1 }, /açılamadı: .*pasif kaldı/], [{ tur: 'http', durum: 500, govde: 'x' }, /açılamadı: /],
    ] as const) {
      sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => cevap);
      simdi += SAAT;
      await tur();
      const { toplam } = await rozet(e.id);
      assert.equal(toplam.durum, 'guncelleme-bekliyor');
      assert.match(toplam.neden ?? '', neden);
      assert.notEqual((await iz(e.adimlar[0]!))?.kapatti ?? null, null);
    }
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', asil);
    simdi += SAAT;
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, await adimRozetleri(e.id)], [false, ['gonderildi']]);
  });

  for (const kip of ['elle', 'otomatik']) {
    test(`T2 (${kip}): rotasız emrin gönderilmiş işi de pasif olur ve bekletme kalkınca açılır`, async () => {
      const e = await gonderilmis();
      await o().sahip.sorgu('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = NULL WHERE id = $1', [e.id]);
      await ayar('smartes.gonderim-kipi', kip);
      assert.deepEqual((await emirAdimlari(o().vt, [e.id])).map((a) => a.rotasiz), [true]);
      await beklet(e.id);
      await tur();
      assert.deepEqual([kayitli(e.adimlar[0]!).pasif, await adimRozetleri(e.id), (await onizle(e.id)).map((a) => a.neden)], [true, ['pasif'], [`Emir beklemede; bekletme kalkınca ${kip === 'elle' ? 'gönderin' : 'gider'}`]]);
      await kaldir(e.id);
      await tur();
      assert.deepEqual([kayitli(e.adimlar[0]!).pasif, await adimRozetleri(e.id)], [false, ['gonderildi']]);
    });

    test(`T3 (${kip}): haftaya planlı işin adedi beklerken değiştiyse yeni adetle açılır, SmartES'teki süresi korunur`, async () => {
      const e = await gonderilmis();
      kayitli(e.adimlar[0]!).tarih = new Date(simdi + 7 * GUN);
      await ayar('smartes.gonderim-kipi', kip);
      await beklet(e.id);
      await tur();
      await adetYaz(e.id, 50);
      await kaldir(e.id);
      if (kip === 'elle') await gonder(e.adimlar);
      sahte.cagrilar.length = 0;
      await tur();
      assert.deepEqual([kayitli(e.adimlar[0]!).pasif, kayitli(e.adimlar[0]!).adet, await adimRozetleri(e.id)], [false, 50, ['gonderildi']]);
      const yazma = sahte.cagrilar.find((c) => c.metot === 'WorkOrdersCreateUpdate')!;
      assert.ok(Object.entries(yazma.parametreler).some(([ad, d]) => /Time|Duration/.test(ad) && Number(d) === 30), JSON.stringify(yazma.parametreler));
    });
  }

  test('T5: ilk gönderimi cevapsız kalmış iş SmartES\'te açıldıysa pasife alınır, açılmadıysa beklemede yazar; kalkınca istekle açılır', async () => {
    const asil = sahte.isleyiciler.get('WorkOrdersCreateUpdate')!;
    for (const acildi of [true, false]) {
      const e = await kur();
      await gonder(e.adimlar);
      sahte.isleyiciler.set('WorkOrdersCreateUpdate', (p, ek) => { if (acildi) asil(p, ek); return { tur: 'http', durum: 500, govde: 'x' }; });
      await tur();
      sahte.isleyiciler.set('WorkOrdersCreateUpdate', asil);
      await beklet(e.id);
      sahte.cagrilar.length = 0;
      await tur();
      assert.deepEqual([yazmalar().map(([, p]) => p), await adimRozetleri(e.id)], acildi ? [['true'], ['pasif']] : [[], ['beklemede']]);
      await kaldir(e.id);
      simdi += SAAT;
      await tur();
      assert.deepEqual([kayitli(e.adimlar[0]!).pasif, await adimRozetleri(e.id), await iz(e.adimlar[0]!)], [false, ['gonderildi'], null]);
    }
  });

  test('gönderilen yeni değeri SmartES reddederse iş pasif kalır ve ret nedeni görünür', async () => {
    const e = await gonderilmis();
    await beklet(e.id);
    await tur();
    await adetYaz(e.id, 50);
    await kaldir(e.id);
    await gonder(e.adimlar);
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'skaler', etkilenen: 0, hata: 'ORN ret' }));
    await tur();
    const { toplam } = await rozet(e.id);
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, toplam.durum], [true, 'durdu']);
    assert.match(toplam.neden ?? '', /^Bekletme kalktı, SmartES'te açılamadı: .*ORN ret/);
  });

  test('beklerken biten adım SmartES\'te pasif kalmaz, bitmiş olarak kapanır', async () => {
    const e = await gonderilmis(2);
    await beklet(e.id);
    await tur();
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 40 WHERE id = $1", [e.adimlar[0]]);
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).bitti, kayitli(e.adimlar[1]!).bitti, await iz(e.adimlar[0]!)], [true, false, null]);
  });

  test('K4: SmartES reddeder ya da iş açık kalırsa nedeni yazılır, bekleyip yeniden denenir', async () => {
    const e = await gonderilmis();
    const asil = sahte.isleyiciler.get('WorkOrdersCreateUpdate')!;
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'skaler', etkilenen: 0, hata: 'ORN ret' }));
    await beklet(e.id);
    await tur();
    assert.match((await rozet(e.id)).toplam.neden ?? '', /ORN ret/);
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'skaler', etkilenen: 1 }));
    await tur();
    assert.match((await rozet(e.id)).toplam.neden ?? '', /açık kaldı/);
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', asil);
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, await adimRozetleri(e.id)], [true, ['pasif']]);
  });

  test('K6: bekletme ve kaldırma gönderim işini hemen tetikler', async () => {
    const e = await gonderilmis();
    await tetikli();
    await beklet(e.id);
    await tetikli();
    assert.equal(kayitli(e.adimlar[0]!).pasif, true);
    await kaldir(e.id);
    await tetikli();
    assert.equal(kayitli(e.adimlar[0]!).pasif, false);
  });

  test('A10: pasife alınmadan kalkan bekletme SmartES\'e yazmaz', async () => {
    const e = await gonderilmis();
    await beklet(e.id);
    await kaldir(e.id);
    await tur();
    assert.deepEqual([yazmalar(), await adimRozetleri(e.id)], [[], ['gonderildi']]);
  });

  test('A11: kişinin pasife aldığı iş bekletme kalkınca açılmaz (iki kip)', async () => {
    const e = await gonderilmis();
    await o().vt.tx((db) => kapatmaIste(db, yoneticiId, { islem: 'pasif', adimlar: [{ isEmriId: e.adimlar[0]!, no: kayitli(e.adimlar[0]!).no }], gerekce: null }, istemci()));
    await tur();
    await beklet(e.id);
    await tur();
    await kaldir(e.id);
    await tur();
    await ayar('smartes.gonderim-kipi', 'otomatik');
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, yazmalar().length, await adimRozetleri(e.id)], [true, 1, ['pasif']]);
  });

  test('A12: beklerken iptal edilen emrin izi silinir; elle kipte iptali geri alınan iş kendiliğinden açılmaz', async () => {
    const e = await gonderilmis();
    await beklet(e.id);
    await tur();
    assert.notEqual(await iz(e.adimlar[0]!), null);
    await o().vt.tx(async (db) => emirIptalEt(db, (await kullaniciYukle(db, yoneticiId))!, e.id));
    await tur();
    assert.equal(await iz(e.adimlar[0]!), null);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli', iptal = NULL WHERE id = $1", [e.id]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor' WHERE uretim_emri_id = $1", [e.id]);
    await tur();
    assert.equal(kayitli(e.adimlar[0]!).pasif, true);
    // Emir hâlâ beklemededir: otomatik kip de açmaz.
    await ayar('smartes.gonderim-kipi', 'otomatik');
    await tur();
    assert.equal(kayitli(e.adimlar[0]!).pasif, true);
    await kaldir(e.id);
    await tur();
    assert.equal(kayitli(e.adimlar[0]!).pasif, false);
  });

  test('A15: değişiklik emri kararı bekleyen emir de beklemededir', async () => {
    const [yeni, eski] = [await kur(), await gonderilmis()];
    await gonder(yeni.adimlar);
    kararliEmir = eski.id;
    await tur();
    assert.deepEqual([kayitli(eski.adimlar[0]!).pasif, await adimRozetleri(eski.id), await adimRozetleri(yeni.id)], [true, ['pasif'], ['gonderildi']]);
    kararliEmir = 0;
    await tur();
    assert.equal(kayitli(eski.adimlar[0]!).pasif, false);
  });

  test('A16: 10\'dan çok adım hemen yinelenen turlarla kapanır', async () => {
    const e = await gonderilmis(12);
    await beklet(e.id);
    await tur();
    assert.equal(isler.filter((x) => x.pasif).length, 10);
    await tetikli();
    assert.equal(isler.filter((x) => x.pasif).length, 12);
  });

  test('D1: tur sürerken SmartES\'te değişen sonraki iş eski değerle yazılmaz: adedi korunur, biten iş yeniden açılmaz', async () => {
    const e = await gonderilmis(2);
    const [ilk, ikinci] = e.adimlar.map(kayitli) as [IsEmri, IsEmri];
    const asil = sahte.isleyiciler.get('WorkOrdersCreateUpdate')!;
    const ilkYazilirken = (degis: () => void) => { sahte.isleyiciler.set('WorkOrdersCreateUpdate', (p, c) => { if (p['WorkOrdersNo'] === ilk.no) degis(); return asil(p, c); }); };
    ilkYazilirken(() => { ikinci.adet = 55; });
    await beklet(e.id);
    await tur();
    assert.deepEqual([ilk.pasif, ikinci.pasif, ikinci.adet], [true, true, 55]);
    ilkYazilirken(() => { ikinci.bitti = true; });
    sahte.cagrilar.length = 0;
    await kaldir(e.id);
    await tur();
    assert.deepEqual([ilk.pasif, ikinci.pasif, ikinci.bitti], [false, true, true]);
    assert.deepEqual(yazmalar().map((y) => y[0]), [ilk.no]);
    assert.match((await rozet(e.id)).adimlar[1]?.neden ?? '', /bitmiş|bitirilmiş|bitti/);
  });

  test('A17: bağlantı kapalıyken çağrı atılmaz, rozet işin açık olduğunu yazar', async () => {
    const e = await gonderilmis();
    await ayar('smartes.baglanti', false);
    await beklet(e.id);
    await tur();
    assert.deepEqual([sahte.cagrilar.length, (await rozet(e.id)).toplam.neden], [0, 'Emir beklemede; SmartES bağlantısı kapalı, iş orada açık']);
  });

  test('A18: SmartES okunamıyorsa hiçbir şey yazılmaz, neden rozettedir', async () => {
    const e = await gonderilmis();
    sahte.isleyiciler.set('WorkordersList', () => ({ tur: 'fault', ileti: 'ORN liste' }));
    await beklet(e.id);
    await tur();
    assert.deepEqual(yazmalar(), []);
    assert.match((await rozet(e.id)).toplam.neden ?? '', /ORN liste/);
  });

  test('Ş3: iz yazılırken bekletme kalkmışsa çağrı atılmaz', async () => {
    const e = await gonderilmis();
    await beklet(e.id);
    sahte.cagriOncesi = async (c) => { if (c.metot === 'WorkOrdersStatusList') { delete (sahte as { cagriOncesi?: unknown }).cagriOncesi; await kaldir(e.id); } };
    await tur();
    assert.deepEqual([yazmalar(), await iz(e.adimlar[0]!), await adimRozetleri(e.id)], [[], null, ['gonderildi']]);
  });

  test('Ş5: açık Gönder isteği pasife almayla kapanmaz, kalkınca bugünkü adetle gider; kişinin başka işlemine yol verir', async () => {
    const e = await gonderilmis();
    await adetYaz(e.id, 50);
    await gonder(e.adimlar);
    await beklet(e.id);
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, await istekDurumu(e.adimlar[0]!)], [true, 'bekliyor']);
    await kaldir(e.id);
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, kayitli(e.adimlar[0]!).adet, await istekDurumu(e.adimlar[0]!), await iz(e.adimlar[0]!)], [false, 50, 'tamam', null]);

    await adetYaz(e.id, 60);
    await gonder(e.adimlar);
    await beklet(e.id);
    await o().vt.tx((db) => kapatmaIste(db, yoneticiId, { islem: 'pasif', adimlar: [{ isEmriId: e.adimlar[0]!, no: kayitli(e.adimlar[0]!).no }], gerekce: null }, istemci()));
    assert.equal(await istekDurumu(e.adimlar[0]!), 'dustu');
    await tur();
    await adetYaz(e.id, 50);
    await kaldir(e.id);
    sahte.cagrilar.length = 0;
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, await adimRozetleri(e.id), okumalar()], [true, ['pasif'], 0]);
  });

  test('elle eşlenen iş pasife alınmaz, adedi beklerken gitmez; rozet elle pasife alın der', async () => {
    const e = await kur();
    const stok = (await kimlik<{ kod: string }>("SELECT 'ORB-' || lpad(k.sira_no::text, 5, '0') AS kod FROM uretim_emri u JOIN malzeme_katalog_karti k ON k.no = u.malzeme_no WHERE u.id = $1", [e.id])).kod;
    isler = [{ id: 501, no: 'ORN-SF-1', stok, adet: 40, pasif: false, bitti: false, erp: 'ORN-ERP', tarih: new Date(simdi) }];
    await o().vt.tx((db) => esle(db, yoneticiId, { isEmriId: e.adimlar[0]!, smartesId: 501, no: 'ORN-SF-1' }, istemci(), () => new Date(simdi)));
    await adetYaz(e.id, 50);
    await gonder(e.adimlar);
    await beklet(e.id);
    sahte.cagrilar.length = 0;
    await tur();
    assert.deepEqual([yazmalar(), isler[0]!.pasif, await adimRozetleri(e.id), okumalar()], [[], false, ['acik-kaldi'], 0]);
    await kaldir(e.id);
    await tur();
    assert.equal(isler[0]!.adet, 50);
  });

  test('hiç gönderilememiş adım (SmartES çağrısı atılmadı) beklerken "açık kaldı" demez', async () => {
    await ayar(BEKLETME_AYARI, false);
    const e = await kur();
    await gonder(e.adimlar);
    sahte.isleyiciler.set('OperationList', () => tablo([{ CODE: 'ORNBASKA', NAME: 'ORN' }]));
    await tur();
    assert.deepEqual([yazmalar(), isler.length], [[], 0]);
    await beklet(e.id);
    await tur();
    assert.deepEqual([yazmalar(), await adimRozetleri(e.id)], [[], ['beklemede']]);
  });

  for (const kip of ['elle', 'otomatik']) {
    test(`T1 (${kip}): beklerken adedi değişen iş yazılırken SmartES "tamam" deyip pasif bırakırsa iz durur, nedeni yazılır, yeniden denenir`, async () => {
      const e = await gonderilmis();
      await ayar('smartes.gonderim-kipi', kip);
      await beklet(e.id);
      await tur();
      await adetYaz(e.id, 50);
      await kaldir(e.id);
      if (kip === 'elle') await gonder(e.adimlar);
      const asil = sahte.isleyiciler.get('WorkOrdersCreateUpdate')!;
      sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'skaler', etkilenen: 1 }));
      await tur();
      const { toplam } = await rozet(e.id);
      assert.deepEqual([kayitli(e.adimlar[0]!).pasif, toplam.durum], [true, 'guncelleme-bekliyor']);
      assert.match(toplam.neden ?? '', /^Bekletme kalktı, SmartES'te açılamadı: .*pasif kaldı/);
      assert.notEqual((await iz(e.adimlar[0]!))?.kapatti ?? null, null);
      sahte.isleyiciler.set('WorkOrdersCreateUpdate', asil);
      simdi += SAAT;
      await tur();
      assert.deepEqual([kayitli(e.adimlar[0]!).pasif, kayitli(e.adimlar[0]!).adet, await adimRozetleri(e.id), await iz(e.adimlar[0]!)], [false, 50, ['gonderildi'], null]);
    });
  }

  for (const once of ['kişi', 'karar']) {
    test(`A15: kişi ve değişiklik emri birlikte bekletir; önce ${once} kalkınca pasif kalır, ikisi kalkınca açılır`, async () => {
      const e = await gonderilmis();
      kararliEmir = e.id;
      await beklet(e.id);
      await tur();
      if (once === 'kişi') await kaldir(e.id); else kararliEmir = 0;
      await tur();
      assert.deepEqual([kayitli(e.adimlar[0]!).pasif, yazmalar().length], [true, 1]);
      if (once === 'kişi') kararliEmir = 0; else await kaldir(e.id);
      await tur();
      assert.deepEqual([kayitli(e.adimlar[0]!).pasif, yazmalar().length], [false, 2]);
    });
  }

  test('A16: sürekli reddedilen 3 iş ötekileri durdurmaz ve bekleme süresinde SmartES yeniden okunmaz', async () => {
    const e = await gonderilmis(15);
    const kotu = new Set(e.adimlar.slice(0, 3).map((x) => kayitli(x).no));
    const asil = sahte.isleyiciler.get('WorkOrdersCreateUpdate')!;
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', (p, c) => (kotu.has(p['WorkOrdersNo']!) ? { tur: 'skaler', etkilenen: 0, hata: 'ORN ret' } : asil(p, c)));
    await beklet(e.id);
    await tetikli();
    await tetikli();
    assert.equal(isler.filter((x) => x.pasif).length, 12);
    const [okunan, yazilan] = [okumalar(), yazmalar().length];
    gonderimTetiginiSifirla(() => new Date(simdi));
    await tetikli();
    assert.deepEqual([okumalar(), yazmalar().length], [okunan, yazilan]);
  });

  test('bekleme süresi dolmadan ne pasife alma ne açma yeniden denenir', async () => {
    const e = await gonderilmis();
    const asil = sahte.isleyiciler.get('WorkOrdersCreateUpdate')!;
    const ret = () => ({ tur: 'skaler' as const, etkilenen: 0, hata: 'ORN ret' });
    const hemen = async () => { gonderimTetiginiSifirla(() => new Date(simdi)); simdi += 5000; sahte.cagrilar.length = 0; await gonderimTiki(o().vt, () => new Date(simdi), turOrtami); };
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', ret);
    await beklet(e.id);
    await tur();
    await hemen();
    assert.equal(okumalar(), 0);
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', asil);
    await tur();
    assert.equal(kayitli(e.adimlar[0]!).pasif, true);
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', ret);
    await kaldir(e.id);
    await tur();
    await hemen();
    assert.equal(okumalar(), 0);
  });

  test('A7: adedi değişip eski hâline dönen iş elle kipte kendiliğinden açılır; istasyonu değişen açılmaz', async () => {
    const [e, b] = [await gonderilmis(), await kur()];
    await beklet(e.id);
    await tur();
    await adetYaz(e.id, 50);
    await kaldir(e.id);
    await tur();
    assert.deepEqual(await adimRozetleri(e.id), ['degisti']);
    await adetYaz(e.id, 40);
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, await adimRozetleri(e.id)], [false, ['gonderildi']]);
    await beklet(e.id);
    await tur();
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE id = $2) WHERE id = $1', [e.adimlar[0], b.adimlar[0]]);
    await kaldir(e.id);
    await tur();
    const { toplam } = await rozet(e.id);
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, toplam.durum], [true, 'degisti']);
    assert.match(toplam.neden ?? '', /^İstasyon /);
  });

  test('A9, A11: cevapsız pasife almadan sonra kişi pasife alırsa iş bekletme kalkınca açılmaz', async () => {
    const e = await gonderilmis();
    const asil = sahte.isleyiciler.get('WorkOrdersCreateUpdate')!;
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'http', durum: 500, govde: 'x' }));
    await beklet(e.id);
    await tur();
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', asil);
    await o().vt.tx((db) => kapatmaIste(db, yoneticiId, { islem: 'pasif', adimlar: [{ isEmriId: e.adimlar[0]!, no: kayitli(e.adimlar[0]!).no }], gerekce: null }, istemci()));
    await tur();
    assert.notEqual((await iz(e.adimlar[0]!))?.kapatti ?? null, null);
    await kaldir(e.id);
    simdi += SAAT;
    await tur();
    await ayar('smartes.gonderim-kipi', 'otomatik');
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, await adimRozetleri(e.id)], [true, ['pasif']]);
  });

  test('A13, A14: iki tur arasında kaldır-beklet çağrı atmaz; başlayan adım bir kez açılır, başlaması geri alınırsa yeniden pasif olur', async () => {
    const e = await gonderilmis();
    await beklet(e.id);
    await tur();
    await kaldir(e.id);
    await beklet(e.id);
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, yazmalar().length], [true, 1]);
    const adim = (durum: string) => o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = $2, baslama = CASE WHEN $2 = 'bekliyor' THEN NULL ELSE now() END WHERE id = $1", [e.adimlar[0], durum]);
    await adim('calisiyor');
    await tur();
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, yazmalar().length], [false, 2]);
    await adim('bekliyor');
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, yazmalar().length], [true, 3]);
  });

  for (const [ilk, son] of [['elle', 'otomatik'], ['otomatik', 'elle']] as const) {
    test(`beklerken gönderim kipi ${ilk} -> ${son} değişirse kalkınca o anki kipin kuralı geçer`, async () => {
      const e = await gonderilmis();
      await ayar('smartes.gonderim-kipi', ilk);
      await beklet(e.id);
      await tur();
      await adetYaz(e.id, 50);
      await ayar('smartes.gonderim-kipi', son);
      await kaldir(e.id);
      await tur();
      assert.deepEqual([kayitli(e.adimlar[0]!).pasif, await adimRozetleri(e.id)], son === 'elle' ? [true, ['degisti']] : [false, ['gonderildi']]);
    });
  }

  test('A32: bekletme için kapatılan iş SmartES\'te bitirildiyse açılmaz, nedeni yazılır', async () => {
    const e = await gonderilmis();
    await beklet(e.id);
    await tur();
    kayitli(e.adimlar[0]!).bitti = true;
    await kaldir(e.id);
    await tur();
    assert.deepEqual([yazmalar().length, kayitli(e.adimlar[0]!).bitti], [1, true]);
    assert.match((await rozet(e.id)).toplam.neden ?? '', /bitmiş görünüyor/);
  });

  test('Ş5: açık Gönder isteği elle eşlemeye beklerken yer verir, beklemede olmayan emirde vermez; giden listesi de pasif yazar', async () => {
    const e = await kur();
    const stok = (await kimlik<{ kod: string }>("SELECT 'ORB-' || lpad(k.sira_no::text, 5, '0') AS kod FROM uretim_emri u JOIN malzeme_katalog_karti k ON k.no = u.malzeme_no WHERE u.id = $1", [e.id])).kod;
    isler = [{ id: 601, no: 'ORN-SF-2', stok, adet: 40, pasif: false, bitti: false, erp: 'ORN-ERP', tarih: new Date(simdi) }];
    const esleDene = () => o().vt.tx((db) => esle(db, yoneticiId, { isEmriId: e.adimlar[0]!, smartesId: 601, no: 'ORN-SF-2' }, istemci(), () => new Date(simdi)));
    await gonder(e.adimlar);
    await assert.rejects(esleDene(), /sırada/);
    assert.equal(await istekDurumu(e.adimlar[0]!), 'bekliyor');
    await beklet(e.id);
    await esleDene();
    assert.equal(await istekDurumu(e.adimlar[0]!), 'dustu');

    isler = [];
    const g = await gonderilmis();
    await adetYaz(g.id, 50);
    await gonder(g.adimlar);
    const kapat = () => o().vt.tx((db) => kapatmaIste(db, yoneticiId, { islem: 'pasif', adimlar: [{ isEmriId: g.adimlar[0]!, no: kayitli(g.adimlar[0]!).no }], gerekce: null }, istemci()));
    await assert.rejects(kapat(), /sırada/);
    await beklet(g.id);
    await tur();
    const liste = await o().vt.tx((db) => gidenEmirleri(db, { sayfa: 1 }, istemci()));
    assert.deepEqual(liste.emirler.find((x) => x.emirId === g.id)?.adimlar.map((a) => [a.durum, a.neden]), [['pasif', 'Emir beklemede; bekletme kalkınca açılır']]);
  });

  // 5424: SmartES listesi planlanan başlangıçla süzülür ve bugünde biter; kapanış ve değişiklik listede çıkmayan işe de gider.
  const adimBitir = (isEmriId: number) => o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 40 WHERE id = $1", [isEmriId]);
  const iptalEt = (emirId: number) => o().vt.tx(async (db) => emirIptalEt(db, (await kullaniciYukle(db, yoneticiId))!, emirId));
  const numarayla = (no: string) => sahte.cagrilar.filter((c) => c.metot === 'WorkordersList' && c.parametreler['WorkOrderNo'] === no).length;
  for (const kip of ['elle', 'otomatik'] as const) for (const [ad, gun] of [['yarına', 1], ['haftaya', 7], ['geçen ay', -45]] as const) {
    test(`5424 (${kip}): ${ad} planlı iş iptalde pasif olur, bitince biter, adedi değişince güncellenir`, async () => {
      await ayar('smartes.gonderim-kipi', kip);
      const [iptal, biten, degisen, bugunku] = [await gonderilmis(), await gonderilmis(), await gonderilmis(), await gonderilmis()].map((e) => ({ id: e.id, adim: e.adimlar[0]! })) as [Emir, Emir, Emir, Emir];
      for (const e of [iptal, biten, degisen]) kayitli(e.adim).tarih = new Date(simdi + gun * GUN);
      await iptalEt(iptal.id);
      await adimBitir(biten.adim);
      await adimBitir(bugunku.adim);
      await adetYaz(degisen.id, 50);
      if (kip === 'elle') await gonder([degisen.adim]);
      sahte.cagrilar.length = 0;
      await tur();
      assert.deepEqual([iptal, biten, degisen, bugunku].map((e) => { const x = kayitli(e.adim); return [x.pasif, x.bitti, x.adet]; }), [[true, false, 40], [false, true, 40], [false, false, 50], [false, true, 40]]);
      assert.deepEqual([iptal, biten, degisen, bugunku].map((e) => numarayla(kayitli(e.adim).no)), [1, 1, 1, 0]);
    });
  }

  test('5424: beklerken pasife alınan ileri tarihli iş bitince SmartES\'te de biter', async () => {
    const e = await gonderilmis();
    kayitli(e.adimlar[0]!).tarih = new Date(simdi + 7 * GUN);
    await beklet(e.id);
    await tur();
    assert.equal(kayitli(e.adimlar[0]!).pasif, true);
    await adimBitir(e.adimlar[0]!);
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).pasif, kayitli(e.adimlar[0]!).bitti], [false, true]);
  });

  test('5424: SmartES\'te bulunamayan işin kapanışı nedenini yazar, her tur yeniden okunmaz ve ötekilerin kapanmasını durdurmaz', async () => {
    const yok = await gonderilmis(11);
    const numaralar = yok.adimlar.map((a) => kayitli(a).no);
    isler = [];
    const var_ = await gonderilmis();
    await iptalEt(yok.id);
    await tur();
    assert.deepEqual([yazmalar(), numaralar.filter((no) => numarayla(no) > 0).length], [[], 10]);
    const g = await o().sahip.tek<{ durum: string; hata: string; bekler: boolean }>("SELECT durum, son_hata AS hata, sonraki_deneme IS NOT NULL AS bekler FROM smartes_giden WHERE is_emri_id = $1", [yok.adimlar[0]]);
    assert.deepEqual([g?.durum, g?.bekler], ['hata', true]);
    assert.match(g?.hata ?? '', /bulunamadı/);
    await adimBitir(var_.adimlar[0]!);
    sahte.cagrilar.length = 0;
    simdi += 20_000;
    gonderimTetiginiSifirla(() => new Date(simdi));
    await gonderimTiki(o().vt, () => new Date(simdi), turOrtami);
    assert.equal(kayitli(var_.adimlar[0]!).bitti, true);
    assert.equal(numaralar.filter((no) => numarayla(no) > 0).length, 1);
  });

  test('5424: listede çıkmayan işler okunurken SmartES cevap vermezse aynı turda bir daha sorulmaz; sonraki turda hepsi kapanır', async () => {
    const e = await gonderilmis(8);
    for (const a of e.adimlar) kayitli(a).tarih = new Date(simdi + 7 * GUN);
    await iptalEt(e.id);
    const asil = turOrtami.istemci!;
    let sorulan = 0;
    turOrtami.istemci = { ...asil, liste: async (metot, p, ...kalan) => {
      if (!p.some(([ad, deger]) => ad === 'WorkOrderNo' && deger !== '')) return asil.liste(metot, p, ...kalan);
      sorulan += 1;
      return { tur: 'zaman-asimi', ileti: 'ORN cevap yok' };
    } };
    await tur();
    turOrtami.istemci = asil;
    assert.deepEqual([sorulan, yazmalar()], [1, []]);
    assert.match((await rozet(e.id)).toplam.neden ?? '', /süre okunamadı/);
    await tur();
    assert.deepEqual([e.adimlar.map((a) => kayitli(a).pasif), new Set(await adimRozetleri(e.id))], [Array.from({ length: 8 }, () => true), new Set(['gonderildi'])]);
  });

  test('5424: SmartES\'te bulunamayan işin rozeti "SmartES\'te var" demez; bağ koparılınca iptal emrin adımı bir daha sorulmaz', async () => {
    const e = await gonderilmis();
    const [adim] = e.adimlar;
    const { no } = kayitli(adim!);
    // Numarayla okuma OP 10 sorulunca OP 100'ü de getirir; onun süresi bu işin sayılmaz.
    isler = [{ ...kayitli(adim!), no: `${no}0`, erp: '' }];
    await iptalEt(e.id);
    await tur();
    assert.deepEqual(yazmalar(), []);
    const [a] = (await rozet(e.id)).adimlar;
    assert.equal(a!.durum, 'guncelleme-bekliyor');
    assert.match(a!.neden ?? '', /^SmartES'te bulunamadı: /);
    await tamam('/smartes/bag-kopar', { isEmriId: adim, no, gerekce: 'ORN silindi' });
    simdi += 2 * SAAT;
    sahte.cagrilar.length = 0;
    await tur();
    assert.deepEqual([numarayla(no), await adimRozetleri(e.id)], [0, ['adim-disi']]);
  });

  test('5424: bulunamayan 25 iş varken yeni biten iş sıra bulur', async () => {
    const [x, y, yeni] = [await gonderilmis(12), await gonderilmis(13), await gonderilmis()];
    const is_ = kayitli(yeni.adimlar[0]!);
    isler = [is_];
    await iptalEt(x.id);
    await iptalEt(y.id);
    await adimBitir(yeni.adimlar[0]!);
    for (let n = 0; n < 3; n += 1) await tur();
    assert.equal(is_.bitti, true);
  });

  for (const kip of ['elle', 'otomatik'] as const) test(`5424 (${kip}): kapanışı okunamadığı için bekleyen iş geri açılırsa SmartES'te açık kalır`, async () => {
    await ayar('smartes.gonderim-kipi', kip);
    const e = await gonderilmis();
    await adimBitir(e.adimlar[0]!);
    const asil = sahte.isleyiciler.get('WorkordersList')!;
    sahte.isleyiciler.set('WorkordersList', () => ({ tur: 'fault', ileti: 'ORN' }));
    await tur();
    sahte.isleyiciler.set('WorkordersList', asil);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', bitis = NULL, saglam_adet = NULL WHERE id = $1", [e.adimlar[0]]);
    await tur();
    await tur();
    assert.deepEqual([kayitli(e.adimlar[0]!).bitti, kayitli(e.adimlar[0]!).pasif, await adimRozetleri(e.id)], [false, false, ['gonderildi']]);
  });

  // 5424: sürüm kurulurken birikmiş kapanış kişiyi bekler. Göçteki gibi o anda açık olan her iş imlenir.
  const kurulum = () => o().sahip.sorgu("INSERT INTO smartes_eski_acik (is_emri_id) SELECT is_emri_id FROM smartes_giden WHERE durum <> 'kapandi' AND ozet IS NOT NULL AND smartes_id IS NULL");
  const imliler = async () => (await o().sahip.sorgu<{ id: number }>('SELECT is_emri_id AS id FROM smartes_eski_acik ORDER BY 1')).map((x) => x.id);
  const eskiler = async () => (await o().vt.tx((db) => eskiAcikListesi(db, new Date(simdi)))).satirlar;
  const kapatIste = (idler: number[]) => o().vt.tx((db) => eskiAcikKapat(db, idler, istemci(), new Date(simdi)));
  const hal = (isEmriId: number) => { const x = kayitli(isEmriId); return x.bitti ? 'bitti' : x.pasif ? 'pasif' : 'acik'; };
  const adimSil = (emirId: number) => o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [emirId]);
  for (const kip of ['elle', 'otomatik'] as const) test(`5424 K1-K4 (${kip}): kurulumda birikmiş iş kendiliğinden kapanmaz, seçilen kapanır; kurulumdan sonra biten kendiliğinden kapanır`, async () => {
    await ayar('smartes.gonderim-kipi', kip);
    const [biten, iptal, silinen, sonra, secilmeyen] = [await gonderilmis(), await gonderilmis(), await gonderilmis(), await gonderilmis(), await gonderilmis()].map((e) => ({ id: e.id, adim: e.adimlar[0]! })) as [Emir, Emir, Emir, Emir, Emir];
    for (const e of [biten, iptal, silinen, secilmeyen]) kayitli(e.adim).tarih = new Date(simdi + 2 * GUN);
    await adimBitir(biten.adim);
    await adimBitir(secilmeyen.adim);
    await iptalEt(iptal.id);
    await adimSil(silinen.id);
    await kurulum();
    await tur();
    assert.deepEqual([yazmalar(), await imliler()], [[], [biten, iptal, silinen, secilmeyen].map((e) => e.adim).sort((a, b) => a - b)]);
    assert.deepEqual((await eskiler()).map((x) => [x.isEmriId, x.neden, x.durum]), [[biten.adim, 'bitti', 'bekliyor'], [iptal.adim, 'iptal', 'bekliyor'], [silinen.adim, 'silindi', 'bekliyor'], [secilmeyen.adim, 'bitti', 'bekliyor']]);
    await iptalEt(sonra.id);
    // Planlı günü gelip SmartES listesine girince de kapanmaz.
    simdi += 3 * GUN;
    await tur();
    await tur();
    assert.deepEqual([biten, iptal, silinen, secilmeyen, sonra].map((e) => hal(e.adim)), ['acik', 'acik', 'acik', 'acik', 'pasif']);
    await kapatIste([biten.adim, iptal.adim, silinen.adim]);
    assert.deepEqual((await eskiler()).map((x) => x.durum), ['sirada', 'sirada', 'sirada', 'bekliyor']);
    await tur();
    assert.deepEqual([biten, iptal, silinen, secilmeyen].map((e) => hal(e.adim)), ['bitti', 'pasif', 'pasif', 'acik']);
    assert.deepEqual((await eskiler()).map((x) => x.isEmriId), [secilmeyen.adim]);
    await tur();
    assert.deepEqual(await imliler(), [secilmeyen.adim]);
  });

  test('5424 K4, K8: SmartES\'te bulunamayan iş nedeniyle listede kalır; yeniden gönderme imli işi kapatmaz, yeniden seçilince beklemeden denenir', async () => {
    const e = await gonderilmis();
    const is_ = kayitli(e.adimlar[0]!);
    await adimBitir(e.adimlar[0]!);
    isler = [];
    await tur();
    await kurulum();
    await o().vt.tx((db) => duranlariYenidenGonder(db, yoneticiId, e.adimlar));
    isler = [is_];
    await tur();
    assert.equal(is_.bitti, false);
    isler = [];
    await kapatIste(e.adimlar);
    await tur();
    const [satir] = await eskiler();
    assert.deepEqual([satir!.durum, satir!.sonrakiDeneme !== null], ['olmadi', true]);
    assert.match(satir!.hata ?? '', /bulunamadı/);
    isler = [is_];
    await kapatIste(e.adimlar);
    assert.equal((await eskiler())[0]!.durum, 'sirada');
    simdi += 20_000;
    await tur();
    assert.deepEqual([is_.bitti, await eskiler()], [true, []]);
  });

  test('5424 K5, K7: geri açılan işin imi bağlantı kapalıyken de kalkar, sonra bitince kendiliğinden kapanır; bağlantı kapalıyken istek reddedilir', async () => {
    const [geri, eski] = [await gonderilmis(), await gonderilmis()];
    await adimBitir(geri.adimlar[0]!);
    await adimBitir(eski.adimlar[0]!);
    await kurulum();
    await tur();
    await ayar('smartes.baglanti', false);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', bitis = NULL, saglam_adet = NULL WHERE id = $1", [geri.adimlar[0]]);
    await tur();
    assert.deepEqual([await imliler(), (await eskiler()).length], [eski.adimlar, 1]);
    await assert.rejects(kapatIste(eski.adimlar), /bağlantısı kapalı/);
    await ayar('smartes.baglanti', true);
    await adimBitir(geri.adimlar[0]!);
    await tur();
    assert.deepEqual([hal(geri.adimlar[0]!), hal(eski.adimlar[0]!)], ['bitti', 'acik']);
  });

  test('5424 K6: listede olmayan iş seçilirse hiçbiri istenmez; iki istek tek kapanış yazar', async () => {
    const [eski, yuruyen] = [await gonderilmis(), await gonderilmis()];
    await adimBitir(eski.adimlar[0]!);
    await kurulum();
    await assert.rejects(kapatIste([eski.adimlar[0]!, yuruyen.adimlar[0]!]), /1 tanesi artık bu listede değil/);
    assert.equal((await eskiler())[0]!.durum, 'bekliyor');
    await Promise.all([kapatIste(eski.adimlar), kapatIste(eski.adimlar)]);
    await tur();
    await tur();
    assert.equal(yazmalar().length, 1);
    await assert.rejects(kapatIste(eski.adimlar), /artık bu listede değil/);
  });

  test('5424 K9, K10: numarası yeniden kullanılan silinmiş adım ve elle eşlenen kayıt listeye girmez, kapanmaz', async () => {
    const [silinen, yeni, eslenen] = [await gonderilmis(), await gonderilmis(), await gonderilmis()];
    const { no } = kayitli(silinen.adimlar[0]!);
    await adimSil(silinen.id);
    await o().sahip.sorgu('UPDATE smartes_giden SET smartes_is_emri_no = $2 WHERE is_emri_id = $1', [yeni.adimlar[0], no]);
    await o().sahip.sorgu('UPDATE smartes_giden SET smartes_id = 123, bag_zamani = now() WHERE is_emri_id = $1', [eslenen.adimlar[0]]);
    await adimBitir(eslenen.adimlar[0]!);
    await kurulum();
    assert.deepEqual(await eskiler(), []);
    await tur();
    await tur();
    assert.deepEqual([yazmalar(), await imliler(), await o().sahip.tek('SELECT 1 FROM smartes_giden WHERE is_emri_id = $1', [silinen.adimlar[0]])], [[], [], null]);
  });

  test('5424: SmartES\'te açık mı ve çalışma sürüyor mu son okumadan yazılır; uç yetkisi ve denetim kaydı', async () => {
    const e = await gonderilmis();
    const { no, id } = kayitli(e.adimlar[0]!);
    await adimBitir(e.adimlar[0]!);
    await kurulum();
    assert.deepEqual((await eskiler()).map((x) => [x.smartesNo, x.smartesAcik, x.calisiyor, x.opNo, x.planli !== null]), [[no, null, false, 10, true]]);
    await o().sahip.sorgu("INSERT INTO smartes_is_emri (smartes_id, smartes_no, pasif, bitti, ham, durum, is_emri_id, ilk_okuma, son_okuma) VALUES ($1, $2, false, false, '{}', 'core', $3, now(), now())", [id, no, e.adimlar[0]]);
    assert.equal((await eskiler())[0]!.smartesAcik, true);
    await o().sahip.sorgu('DELETE FROM smartes_is_emri');
    const liste = await app.inject({ method: 'GET', url: '/api/smartes/eski-acik', headers: { cookie: yonetici } });
    assert.equal(liste.statusCode, 200);
    assert.equal((liste.json() as { toplam: number }).toplam, 1);
    assert.equal((await app.inject({ method: 'GET', url: '/api/smartes/eski-acik' })).statusCode, 401);
  });

  for (const kip of ['elle', 'otomatik'] as const) test(`5424 P1, P2 (${kip}): 25 eski iş yeni biteni bekletmez; hepsi seçilince turlar beklemeden sürer`, async () => {
    await ayar('smartes.gonderim-kipi', kip);
    const [x, y, yeni] = [await gonderilmis(12), await gonderilmis(13), await gonderilmis()];
    await iptalEt(x.id);
    await iptalEt(y.id);
    await kurulum();
    await adimBitir(yeni.adimlar[0]!);
    // İlk turdan önce biten iş eskisinden ayrılamaz: listeye düşer.
    await tur();
    assert.deepEqual([hal(yeni.adimlar[0]!), (await eskiler()).length], ['acik', 26]);
    const sonra = await gonderilmis();
    await adimBitir(sonra.adimlar[0]!);
    await tur();
    const eski = [...x.adimlar, ...y.adimlar];
    assert.deepEqual([hal(sonra.adimlar[0]!), eski.filter((a) => hal(a) !== 'acik').length], ['bitti', 0]);
    await kapatIste(eski);
    await tur();
    assert.equal(eski.filter((a) => hal(a) === 'pasif').length, 10);
    await tetikli();
    await tetikli();
    assert.equal(eski.filter((a) => hal(a) === 'pasif').length, 25);
    const okunan = okumalar();
    await tetikli();
    assert.equal(okumalar(), okunan);
  });

  for (const kip of ['elle', 'otomatik'] as const) test(`5424 P3, P5, P6 (${kip}): vakti gelmiş ve durmuş hata satırı da bekler, izlemede görünmez; ilk seçimde denenir; seçilmişken geri açılan iş kapanmaz`, async () => {
    await ayar('smartes.gonderim-kipi', kip);
    const [vakti, durmus, geri] = [await gonderilmis(), await gonderilmis(), await gonderilmis()];
    for (const e of [vakti, durmus, geri]) await adimBitir(e.adimlar[0]!);
    await o().sahip.sorgu("UPDATE smartes_giden SET durum = 'hata', son_hata = 'ORN ret', ardisik_hata = 4, sonraki_deneme = CASE WHEN is_emri_id = $1 THEN son_deneme END WHERE is_emri_id = ANY($2)", [vakti.adimlar[0], [...vakti.adimlar, ...durmus.adimlar]]);
    await kurulum();
    for (let n = 0; n < 3; n += 1) await tur();
    assert.deepEqual([vakti, durmus, geri].map((e) => hal(e.adimlar[0]!)), ['acik', 'acik', 'acik']);
    assert.deepEqual((await o().vt.tx((db) => gidenIzleme(db))).belgeler, []);
    assert.deepEqual([await adimRozetleri(vakti.id), await adimRozetleri(geri.id)], [['acik-kaldi'], ['acik-kaldi']]);
    await kapatIste([vakti, durmus, geri].map((e) => e.adimlar[0]!));
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', bitis = NULL, saglam_adet = NULL WHERE id = $1", [geri.adimlar[0]]);
    await tur();
    assert.deepEqual([[vakti, durmus, geri].map((e) => hal(e.adimlar[0]!)), await eskiler()], [['bitti', 'bitti', 'acik'], []]);
  });

  test('5424 P4: gönderilen değerleri okunamayan iş "Sırada" kalmaz, nedenini yazar; eski biçim kayıt listeye girmez', async () => {
    const [bozuk, eskiBicim] = [await gonderilmis(), await gonderilmis()];
    for (const e of [bozuk, eskiBicim]) await adimBitir(e.adimlar[0]!);
    await o().sahip.sorgu("UPDATE smartes_giden SET ozet = '[[1]]' WHERE is_emri_id = $1", [bozuk.adimlar[0]]);
    await o().sahip.sorgu('UPDATE smartes_giden SET ozet = $2 WHERE is_emri_id = $1', [eskiBicim.adimlar[0], '[["WorkOrderNo","ORN"]]']);
    await kurulum();
    assert.deepEqual((await eskiler()).map((x) => x.isEmriId), bozuk.adimlar);
    await assert.rejects(kapatIste(eskiBicim.adimlar), /artık bu listede değil/);
    await kapatIste(bozuk.adimlar);
    await tur();
    const [satir] = await eskiler();
    assert.deepEqual([satir!.durum, yazmalar()], ['olmadi', []]);
    assert.match(satir!.hata ?? '', /elle kapatın/);
  });

  test('5424 P8: otomatik kipte listeye düşen taslak iş, kip elleye alınınca "Sırada" kalmaz: listeden düşer ve SmartES\'te açık kalır', async () => {
    await ayar('smartes.gonderim-kipi', 'otomatik');
    const e = await gonderilmis();
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [e.id]);
    await kurulum();
    await tur();
    assert.deepEqual((await eskiler()).map((x) => x.neden), ['liste-disi']);
    await kapatIste(e.adimlar);
    await ayar('smartes.gonderim-kipi', 'elle');
    await tur();
    assert.deepEqual([hal(e.adimlar[0]!), await imliler()], ['acik', []]);
  });

  test('5424 K11: SmartES sayfasını gören ama emir açamayan listeyi okur, kapatamaz', async () => {
    const e = await gonderilmis();
    await adimBitir(e.adimlar[0]!);
    await kurulum();
    const kisi = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN okur', kullaniciAdi: 'eb-okur', parola: PAROLA }));
    await o().sahip.sorgu("INSERT INTO rol (kod, ad) VALUES ('orn_smartes_okur', 'ORN SmartES okur')");
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.smartes' FROM rol WHERE kod = 'orn_smartes_okur'");
    await o().sahip.sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'orn_smartes_okur') WHERE kisi_id = $1", [kisi]);
    const okur = String((await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'eb-okur', parola: PAROLA } })).headers['set-cookie']).split(';')[0] ?? '';
    assert.equal((await app.inject({ method: 'GET', url: '/api/smartes/eski-acik', headers: { cookie: okur } })).statusCode, 200);
    const c = await app.inject({ method: 'POST', url: '/api/smartes/eski-acik/kapat', headers: { cookie: okur, 'istek-kimligi': randomUUID() }, payload: { isEmirleri: e.adimlar } });
    assert.deepEqual([c.statusCode, (await eskiler())[0]!.durum], [403, 'bekliyor']);
  });
  test('5424: süren çalışma ve son okumanın saati satırda yazar', async () => {
    const e = await gonderilmis();
    await adimBitir(e.adimlar[0]!);
    await kurulum();
    const { no } = kayitli(e.adimlar[0]!);
    await o().sahip.sorgu("INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, baslangic, ham, ilk_okuma, son_okuma) VALUES (999001, $1, now(), '{}', now(), now())", [no]);
    assert.equal((await eskiler())[0]!.calisiyor, true);
    await o().sahip.sorgu('UPDATE smartes_is_emri_durumu SET bitis = now() WHERE smartes_id = 999001');
    assert.equal((await eskiler())[0]!.calisiyor, false);
  });
  test('5424 P9: 200 satır döner, toplam gerçek sayıdır; sonradan elle eşlenen iş listeden düşer', async () => {
    const e = await gonderilmis();
    await adimBitir(e.adimlar[0]!);
    await o().sahip.sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, ozet, durum, son_deneme) SELECT 5000000 + n, 'ORNZ-' || n, (SELECT ozet FROM smartes_giden WHERE is_emri_id = $1), 'gonderildi', now() FROM generate_series(1, 200) n", [e.adimlar[0]]);
    await kurulum();
    const say = async () => { const l = await o().vt.tx((db) => eskiAcikListesi(db, new Date(simdi))); return [l.toplam, l.satirlar.length]; };
    assert.deepEqual(await say(), [201, 200]);
    await o().sahip.sorgu('UPDATE smartes_giden SET smartes_id = 123, bag_zamani = now() WHERE is_emri_id = $1', [e.adimlar[0]]);
    assert.deepEqual(await say(), [200, 200]);
  });
  test('5424: seçilen işler SmartES\'te bulunamasa da turlar beklemeden sürer, yeniden seçilenin beklemesi baştan başlar', async () => {
    const e = await gonderilmis(13);
    await iptalEt(e.id);
    await kurulum();
    isler = [];
    await o().sahip.sorgu("UPDATE smartes_giden SET durum = 'hata', son_hata = 'ORN', ardisik_hata = 5, sonraki_deneme = NULL");
    await kapatIste(e.adimlar);
    await tur();
    await tetikli();
    const l = await eskiler();
    assert.deepEqual(l.map((x) => x.durum), e.adimlar.map(() => 'olmadi'));
    for (const x of l) assert.ok(Date.parse(x.sonrakiDeneme!) - simdi <= DK);
  });
  test('5424: SmartES cevap vermezken seçilen işler için yalnız yedek turda denenir', async () => {
    await ayar('smartes.sure-gonderimi', true);
    try {
      const e = await gonderilmis(12);
      await iptalEt(e.id);
      await kurulum();
      await tur();
      await kapatIste(e.adimlar);
      const gercek = turOrtami.istemci!;
      let cagri = 0;
      turOrtami = { ...turOrtami, istemci: { ...gercek, skaler: async () => { cagri += 1; return { tur: 'ag', ileti: 'ORN' } as never; } } };
      await tur();
      for (let n = 0; n < 10; n += 1) await tetikli();
      assert.equal(cagri, 1);
      turOrtami = { ...turOrtami, istemci: gercek };
      await tur();
      await tetikli();
      assert.deepEqual([...new Set(e.adimlar.map(hal))], ['pasif']);
    } finally { await ayar('smartes.sure-gonderimi', false); }
  });
});
