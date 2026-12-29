import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { coreYonetimindeAc, emirBaslat, smartesEmriAc, smartesHareketi } from '../uretim-emirleri/disari.ts';
import { VARSAYILAN_AD_ALANI } from './ayar.ts';
import { kapananEmirleriKapat, kapanacakEmirler } from './emir-kapanisi.ts';
import { smartesIstemcisiKur } from './istemci.ts';
import {
  AYNA_BOS_TAM_OKUMA, HAREKET_ILETILERI, KAPANIS_KISISIZ, KAPANIS_TUR_SINIRI, ONAY_ILETILERI, SILINDI_KAPANIS_SINIRI, cokSilinenIletisi, emirKapanisKarari, listeKayitlari, satirlarKapaliMi,
  type KapanisAdimi, type KapanisSatiri,
} from './kurallar.ts';
import { acanAlanlari, sahteKullaniciListesi, sahteSmartesAc } from './sahte-smartes.ts';
import type { SahteCevap, SahteSmartes } from './sahte-smartes.ts';
import { aynaTuru, hareketleriYaz, okumaTuru, yeniBekleyenBellegi, yeniOkumaBellegi } from './servis.ts';
import type { TurOrtami } from './servis.ts';
import { listeYaz } from './sorgular.ts';

// 4677: SmartES'te kapanan (pasif, bitmiş, silinmiş) emrin CORE kapanışı ve İptal düğmesinin kapısı. Veriler uydurmadır (ORN-).
const D2 = "Önce SmartES'te iş emrini pasife alın ya da silin; sonraki okumada CORE'da kapanır.";
const PAROLA = 'dogru-parola-1';
const tablo = (satirlar: Record<string, string>[]): SahteCevap => ({ tur: 'tablo', satirlar });

describe('4677 kapanış kuralı', () => {
  const satir = (g: Partial<KapanisSatiri> = {}): KapanisSatiri =>
    ({ smartesId: 1, pasif: true, bitti: false, silindi: false, uretilen: 0, tabanYazildi: true, gecmisBitti: true, ...g });
  const adim = (g: Partial<KapanisAdimi> = {}): KapanisAdimi => ({ smartesId: 1, durum: 'bekliyor', sayimVar: false, ...g });
  const karar = (g: Partial<Parameters<typeof emirKapanisKarari>[0]> = {}) =>
    emirKapanisKarari({ adimlar: [adim()], satirlar: [satir()], izVar: false, bekleyenSayim: 0, bekleyenHareket: 0, ...g });

  test('kapalı: bağlı her satır aynada ve iş emri numarasındaki her satır pasif, bitmiş ya da silinmiş', () => {
    assert.equal(satirlarKapaliMi([1], [satir()]), true);
    assert.equal(satirlarKapaliMi([1], [satir({ pasif: false, bitti: true })]), true);
    assert.equal(satirlarKapaliMi([1], [satir({ pasif: false, silindi: true })]), true);
    assert.equal(satirlarKapaliMi([1], [satir({ pasif: false })]), false);
    assert.equal(satirlarKapaliMi([1, 2], [satir()]), false, 'aynada hiç olmayan bağlı satır bilinmiyordur');
    assert.equal(satirlarKapaliMi([1], [satir(), satir({ smartesId: 9, pasif: false })]), false, 'sonradan eklenmiş açık satır');
    assert.equal(satirlarKapaliMi([], []), false);
  });

  test('karar: iz yoksa iptal, varsa arşiv; dayanak satırların nedenidir', () => {
    assert.deepEqual(karar(), { tur: 'iptal', dayanak: ['pasif'] });
    assert.deepEqual(karar({ izVar: true }), { tur: 'arsiv', dayanak: ['pasif'] });
    assert.deepEqual(karar({ adimlar: [adim({ durum: 'calisiyor' })] }), { tur: 'arsiv', dayanak: ['pasif'] });
    assert.deepEqual(karar({ adimlar: [adim(), adim({ smartesId: 2 })], satirlar: [satir({ pasif: false, silindi: true }), satir({ smartesId: 2, bitti: true, silindi: true })] }),
      { tur: 'iptal', dayanak: ['pasif', 'silindi'] }, 'pasif ve silinmiş satır pasife dayanır');
  });

  test('yazılmamış kayıt varken beklenir', () => {
    const bekle = { tur: 'bekle' };
    assert.deepEqual(karar({ bekleyenSayim: 1 }), bekle);
    assert.deepEqual(karar({ bekleyenHareket: 1 }), bekle);
    assert.deepEqual(karar({ satirlar: [satir({ tabanYazildi: false })] }), bekle);
    assert.deepEqual(karar({ satirlar: [satir({ gecmisBitti: false })] }), bekle);
    assert.deepEqual(karar({ satirlar: [satir({ uretilen: 5 })] }), bekle, 'SmartES üretmiş, CORE hiç saymamış');
    assert.deepEqual(karar({ adimlar: [adim({ sayimVar: true })], satirlar: [satir({ uretilen: 5 })], izVar: true }), { tur: 'arsiv', dayanak: ['pasif'] });
    assert.deepEqual(karar({ satirlar: [satir(), satir({ smartesId: 9, uretilen: 3 })] }), bekle, 'bağsız satırda üretim');
  });

  test('SmartES\'te olmayan adımı süren başlamış emir beklenir; hiç başlamamışsa iptal olur', () => {
    const adimlar = [adim({ durum: 'tamam', sayimVar: true }), adim({ smartesId: null })];
    assert.deepEqual(karar({ adimlar, izVar: true }), { tur: 'bekle' });
    assert.deepEqual(karar({ adimlar: [adimlar[0]!, adim({ smartesId: null, durum: 'tamam' })], izVar: true }), { tur: 'arsiv', dayanak: ['pasif'] });
    assert.deepEqual(karar({ adimlar: [adim(), adim({ smartesId: null })] }), { tur: 'iptal', dayanak: ['pasif'] });
  });
});

describe('4677 SmartES emrinin kapanışı (gerçek PostgreSQL, sahte SmartES)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  let yonetici = '';
  let yoneticiId = 0;
  let operatorId = 0;
  let sayac = 0;
  let smartesId = 4_677_000;
  let kayitId = 46_770_000;
  let simdi = Date.parse('2026-11-02T08:00:00Z');

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const sahip = () => ortam!.sahip;
  const istek = (yontem: 'GET' | 'POST', yol: string, govde?: unknown) =>
    app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: yonetici, ...(yontem === 'POST' ? { 'istek-kimligi': randomUUID() } : {}) }, ...(govde === undefined ? {} : { payload: govde as object }) });
  const turOrtami = (): TurOrtami => ({
    istemci: smartesIstemcisiKur({ adres: sahte.adres, adAlani: VARSAYILAN_AD_ALANI }, { bekle: async () => {}, istekSuresiMs: 5000, listeSuresiMs: 5000 }),
    saat: () => new Date(simdi), okumalar: yeniOkumaBellegi(), bekleyenler: yeniBekleyenBellegi(),
  });
  const ayar = async (anahtar: string, deger: unknown) => assert.equal((await istek('POST', `/ayarlar/${anahtar}/degistir`, { deger })).statusCode, 200);
  const ata = async (tur: string, tmiId: number, smartesKod: string) =>
    assert.equal((await istek('POST', '/smartes/eslemeler/ata', { tur, tmiId, smartesKod, surum: null })).statusCode, 200);

  let istasyonId = 0;
  let tip = 0;
  interface Kurulum { emirId: number; adimlar: number[]; satirlar: number[]; no: string; makineKodu: string; kart: number }
  // Alım turunun açtığı gibi: adımlar aynadaki alınmış satırlara bağlı, taban ve geçmiş okuması tamam. bagsiz: SmartES'te olmayan adım.
  async function kur(adet = 1, bagsiz?: number): Promise<Kurulum> {
    const n = (sayac += 1);
    const makineKodu = `KPCNC${n}`;
    const makine = (await sahip().tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KPM${n}`, 'ORN tezgah', istasyonId]))!.id;
    await ata('makine', makine, makineKodu);
    const kart = (await sahip().tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'KPC-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`kpc-${n}`, n, JSON.stringify({ id: `kpc-${n}`, com: { ad: 'ORN flanş' } }), yoneticiId]))!.no;
    const revizyon = (await sahip().tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [kart, yoneticiId]))!.id;
    const sira = Array.from({ length: adet }, (_, i) => i);
    const satirlar = sira.map(() => (smartesId += 1));
    const { uretimEmriId, isEmriIdleri } = await vt().tx(async (db) => smartesEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      malzemeNo: kart, adet: 50, teslim: '2026-12-20', kaynakRotaRevizyonId: revizyon, smartesNo: `ORN-K${n}`, emirTuru: 'stok',
      isEmirleri: sira.map((i) => ({
        sira: i + 1, opNo: (i + 1) * 10, ad: `ORN adım ${i + 1}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '5',
        birimSureDk: '1', terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      })),
    }, satirlar.map((x, i) => (i === bagsiz ? null : x))));
    const no = `ORN-KW${n}`;
    for (const i of sira) if (i !== bagsiz) await aynaSatiri(satirlar[i]!, no, `ORNOP${(i + 1) * 10}`, isEmriIdleri[i]!);
    return { emirId: uretimEmriId, adimlar: isEmriIdleri, satirlar: satirlar.filter((_, i) => i !== bagsiz), no, makineKodu, kart };
  }
  const aynaSatiri = (id: number, no: string, op: string, adimId: number | null) => sahip().sorgu(
    `INSERT INTO smartes_is_emri (smartes_id, smartes_no, stok, operasyon, adet, uretilen, taban_uretilen, taban_yazilan, gecmis_sayim_bitti, is_emri_tarihi,
                                  pasif, bitti, ham, durum, adim_id, ilk_okuma, son_okuma)
     VALUES ($1, $2, 'ORN-SK', $3, 50, 0, 0, CASE WHEN $4::int IS NULL THEN NULL ELSE 0 END, CASE WHEN $4::int IS NULL THEN NULL ELSE now() END, $5, false, false, '{}',
             CASE WHEN $4::int IS NULL THEN 'bekliyor' ELSE 'alindi' END, $4, now(), $5)`,
    [id, no, op, adimId, new Date(simdi - 86_400_000)]);
  const isaretle = (k: Kurulum, alan: 'pasif' | 'bitti' | 'silindi', deger = true) =>
    sahip().sorgu(`UPDATE smartes_is_emri SET ${alan} = $2 WHERE smartes_no = $1`, [k.no, deger]);
  const emir = async (k: Kurulum) => (await vt().tek<{ durum: string; surum: number; arsivde: boolean }>(
    'SELECT durum, surum, EXISTS (SELECT 1 FROM uretim_emirleri_kapanis x WHERE x.uretim_emri_id = e.id) AS arsivde FROM uretim_emri e WHERE id = $1', [k.emirId]))!;
  const durumu = async (k: Kurulum) => { const e = await emir(k); return [e.durum, e.arsivde]; };
  const baslat = (k: Kurulum, i = 0) => vt().tx((db) =>
    smartesHareketi(db, operatorId, k.emirId, k.adimlar[i]!, { tur: 'baslat', an: new Date(simdi - 3_600_000).toISOString() }, 1));
  const kayit = (k: Kurulum, ok: number, ek: Record<string, string> = {}) => ({
    WORKORDER_STATUS_ID: String(kayitId += 1), WORKORDER_NO: k.no, OPERATION_CODE: 'ORNOP10', MACHINE_CODE: k.makineKodu, OK: String(ok),
    START_DATETIME: new Date(simdi - 1_800_000).toISOString().slice(0, 19), ...acanAlanlari('ORN-OP1'), ...ek,
  });
  const oku = async (satirlar: Record<string, string>[] = []) => {
    // SmartES kullanıcı listesinin aynası: satırlardaki kullanıcı numaralarının kodları.
    await vt().tx((db) => listeYaz(db, 'kullanici', listeKayitlari('kullanici', sahteKullaniciListesi()).kayitlar, new Date(simdi)));
    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo(satirlar));
    simdi += 5 * 60_000;
    return okumaTuru(vt(), 'is-emri-durumu', turOrtami());
  };
  const sayimToplami = async (k: Kurulum) => (await vt().tek<{ t: number }>('SELECT coalesce(sum(adet), 0)::int AS t FROM uretim_sayimi WHERE emir_id = $1', [k.emirId]))!.t;
  const stok = async (k: Kurulum) => Number((await sahip().tek<{ m: string }>('SELECT coalesce(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [k.kart]))!.m);
  const engel = async (k: Kurulum, tur: 'iptal' | 'arsiv') => ((await istek('GET', `/adimli-emirler/${k.emirId}/${tur}-onizleme`)).json() as { engel: string | null }).engel;
  const bas = async (k: Kurulum, tur: 'iptal' | 'arsiv') => {
    const { surum } = await emir(k);
    const c = await istek('POST', `/adimli-emirler/${k.emirId}/${tur === 'iptal' ? 'iptal' : 'arsive-al'}`, tur === 'iptal' ? { surum } : { surum, onay: true });
    return [c.statusCode, c.statusCode === 200 ? null : (c.json() as { mesaj: string }).mesaj];
  };
  const gunluk = async (ileti: string) => (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM smartes_akis_gunlugu WHERE ileti = $1', [ileti]))!.n;
  const onayi = (k: Kurulum) => vt().sorgu<{ id: number; durum: string; hata: string | null }>(
    `SELECT o.id::int AS id, o.durum, o.hata FROM smartes_adet_onayi o JOIN smartes_is_emri_durumu d USING (smartes_id) WHERE d.is_emri_no = $1 ORDER BY o.id`, [k.no]);
  const hareketi = (k: Kurulum) => vt().sorgu<{ tur: string; durum: string; hata: string | null }>(
    `SELECT h.tur, h.durum, h.hata FROM smartes_hareket h JOIN smartes_is_emri_durumu d USING (smartes_id) WHERE d.is_emri_no = $1 ORDER BY h.smartes_id, h.sira`, [k.no]);

  before(async () => {
    ortam = await testVeritabaniKur('smartes_emir_kapanisi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'kp-yonetici', parola: PAROLA }));
    operatorId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'ORN operatör', kullaniciAdi: 'kp-operator', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'kp-yonetici', parola: PAROLA } });
    yonetici = String(g.headers['set-cookie']).split(';')[0] ?? '';
    sahte = await sahteSmartesAc();
    await ayar('smartes.baglanti', true);
    await ayar('smartes.gonderim-kipi', 'otomatik');
    await ayar('smartes.sayim-aktarimi', true);
    await ayar('smartes.is-emri-senkronu', true);
    await vt().sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
    await ata('kullanici', operatorId, 'ORN-OP1');
    await sahip().sorgu("INSERT INTO smartes_is_emri_okuma (tek, acilis_ani) VALUES (true, '2026-11-01T00:00:00Z') ON CONFLICT (tek) DO UPDATE SET acilis_ani = EXCLUDED.acilis_ani");
    const merkez = (await istek('POST', '/is-merkezleri', { kod: 'KPMRK', ad: 'ORN merkez' })).json() as { id: number };
    istasyonId = ((await istek('POST', '/istasyonlar', { kod: 'KPIST', ad: 'ORN istasyon', isMerkeziId: merkez.id, tip: 'talasli' })).json() as { id: number }).id;
    await ata('istasyon', istasyonId, 'KPTIST');
    await sahip().sorgu("UPDATE istasyon SET sayim_kaynagi = 'smartes', sayim_kaynagi_gecerlilik = '2026-01-01' WHERE id = $1", [istasyonId]);
    tip = (await sahip().tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KPT', 'ORN freze', 'TAL') RETURNING id"))!.id;
    await sahip().sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('KPC-', 0) ON CONFLICT (onek) DO NOTHING");
  });
  beforeEach(async () => { await oku(); });
  after(async () => { await sahte?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('kabul 1: bütün satırları pasif, sayımsız emir sonraki okumada iptal olur; ayrılanı boşalır, izi kaynağı ve dayanağıyla yazılır; ikinci tur etkisiz', async () => {
    const k = await kur(2);
    await sahip().sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 3)', [k.kart, k.emirId]);
    await sahip().sorgu('UPDATE smartes_is_emri SET pasif = true WHERE smartes_id = $1', [k.satirlar[0]]);
    await oku();
    assert.deepEqual(await durumu(k), ['planli', false], 'bir satırı açık emir değişmez');
    await sahip().sorgu('UPDATE smartes_is_emri SET bitti = true WHERE smartes_id = $1', [k.satirlar[1]]);
    await oku();
    assert.deepEqual(await durumu(k), ['iptal', false]);
    assert.equal((await sahip().tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_rezerve WHERE uretim_emri_id = $1', [k.emirId]))!.n, 0);
    const iz = () => sahip().sorgu<{ kisi_id: number; govde: unknown }>(
      "SELECT kisi_id, govde FROM denetim_kaydi WHERE yol = '/smartes/emir-kapanisi' AND (parametre ->> 'uretimEmriId')::int = $1", [k.emirId]);
    assert.deepEqual(await iz(), [{ kisi_id: yoneticiId, govde: { kaynak: 'SmartES kapanışı', sonuc: 'iptal', dayanak: ['bitti', 'pasif'] } }]);
    const { surum } = await emir(k);
    await oku();
    assert.equal((await emir(k)).surum, surum);
    assert.equal((await iz()).length, 1);
  });

  test('kabul 2: bütün satırları pasif, sayımlı emir arşive düşer; aynı turda okunan son sayım önce yazılır, sayılanlar ve stok kalır', async () => {
    const k = await kur();
    await baslat(k);
    await oku([kayit(k, 10)]);
    assert.equal(await sayimToplami(k), 10);
    await isaretle(k, 'pasif');
    await oku([kayit(k, 4)]);
    assert.deepEqual(await durumu(k), ['iptal', true]);
    assert.equal(await sayimToplami(k), 14);
    assert.equal(await stok(k), 14);
  });

  test('4850 T25: CORE\'a devralınan emir SmartES\'te kapanınca CORE\'da kapanmaz; devralınmayan kapanır', async () => {
    const [devralinan, oteki] = [await kur(), await kur()];
    const { ozetler } = (await istek('GET', `/smartes/devralma/${devralinan.emirId}`)).json() as { ozetler: { kalsin: string } };
    const c = await istek('POST', `/smartes/devralma/${devralinan.emirId}/devral`, { sayim: 'al', adet: 'kalsin', gerekce: 'ORN gerekçe', ozet: ozetler.kalsin });
    assert.equal(c.statusCode, 200, c.body);
    for (const k of [devralinan, oteki]) await isaretle(k, 'pasif');
    assert.deepEqual(await vt().tx((db) => kapanacakEmirler(db)), [oteki.emirId]);
    assert.deepEqual(await kapananEmirleriKapat(vt(), [devralinan.emirId], new Date(simdi)), { iptal: 0, arsiv: 0, reddedilen: 0 }); // saat-serbest: sahte saat
    await oku();
    assert.deepEqual([await durumu(devralinan), await durumu(oteki)], [['planli', false], ['iptal', false]]);
  });

  test('4850: CORE yönetiminde açılıp dokunulmamış emir SmartES\'te kapanınca kapanır; CORE\'da başlatılmış ya da sayılmış olan kapanmaz', async () => {
    const [bos, uretilen, baslatilan, elleSayilan] = [await kur(), await kur(), await kur(), await kur()];
    const hepsi = [bos, uretilen, baslatilan, elleSayilan];
    for (const k of hepsi) await vt().tx((db) => coreYonetimindeAc(db, k.emirId));
    await baslat(uretilen);
    await oku([kayit(uretilen, 4)]);
    assert.equal(await sayimToplami(uretilen), 4);
    const kayitYaz = (sql: string, k: Kurulum) => sahip().sorgu(sql, [k.emirId, k.adimlar[0], operatorId, istasyonId]);
    await kayitYaz("INSERT INTO uretim_kaydi (emir_id, is_emri_id, kisi_id, istasyon_id, olay, baslatan_kaynak) VALUES ($1, $2, $3, $4, 'baslat', 'terminal')", baslatilan);
    await kayitYaz("INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, duzeltme, kaynak) VALUES ($1, $2, $3, $4, 'saglam', 2, false, 'elle')", elleSayilan);
    for (const k of hepsi) await isaretle(k, 'pasif');
    await oku();
    assert.deepEqual(await Promise.all(hepsi.map(durumu)), [['iptal', false], ['iptal', true], ['planli', false], ['planli', false]]);
  });

  test('açılış tabanı yazılmış, adımı başlamamış emir de arşive düşer', async () => {
    const k = await kur();
    await sahip().sorgu(`DO $$ BEGIN PERFORM set_config('tmiv2.smartes_yazar', 'evet', true);
      INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet) VALUES (${k.emirId}, ${k.adimlar[0]!}, ${operatorId}, ${istasyonId}, 'saglam', 7); END $$`);
    await isaretle(k, 'pasif');
    await oku();
    assert.deepEqual(await durumu(k), ['iptal', true]);
    assert.equal(await sayimToplami(k), 7);
  });

  test('kabul 3 ve 5: açık satırlı emirde İptal ve arşive al kartın iletisini verir, emir değişmez; önizlemeler aynı engeli gösterir', async () => {
    const k = await kur();
    const once = await emir(k);
    for (const tur of ['iptal', 'arsiv'] as const) {
      assert.equal(await engel(k, tur), D2);
      assert.deepEqual(await bas(k, tur), [409, D2]);
    }
    const c = await istek('POST', `/adimli-emirler/${k.emirId}/iptal`, { surum: once.surum, altlariyla: true, altEmirIdleri: [] });
    assert.deepEqual([c.statusCode, (c.json() as { mesaj: string }).mesaj], [409, D2]);
    await baslat(k);
    assert.equal(await engel(k, 'arsiv'), D2, 'başlamış emirde de');
    assert.deepEqual(await bas(k, 'arsiv'), [409, D2]);
    assert.equal((await emir(k)).durum, 'basladi');
    // Aynada satırı hiç olmayan emir kapalı sayılmaz.
    const bilinmeyen = await kur();
    await sahip().sorgu('DELETE FROM smartes_is_emri WHERE smartes_id = $1', [bilinmeyen.satirlar[0]]);
    assert.deepEqual(await bas(bilinmeyen, 'iptal'), [409, D2]);
  });

  test('kabul 4: satırları kapalı emirde İptal çalışır; başlamış emir arşive alınır; "iptal edin" yönlendirmesi çıkmaz', async () => {
    const [a, b, c] = [await kur(), await kur(), await kur()];
    await baslat(b);
    for (const k of [a, b, c]) await isaretle(k, 'pasif');
    assert.equal(await engel(a, 'iptal'), null);
    const arsivEngeli = await engel(a, 'arsiv');
    assert.ok(arsivEngeli !== null && !/iptal edin/.test(arsivEngeli), String(arsivEngeli));
    assert.deepEqual(await bas(a, 'iptal'), [200, null]);
    assert.deepEqual(await durumu(a), ['iptal', false]);
    assert.equal(await engel(b, 'arsiv'), null);
    assert.deepEqual(await bas(b, 'arsiv'), [200, null]);
    assert.deepEqual(await durumu(b), ['iptal', true]);
    const { surum } = await emir(c);
    assert.equal((await istek('POST', `/adimli-emirler/${c.emirId}/iptal`, { surum, altlariyla: true, altEmirIdleri: [] })).statusCode, 200);
    assert.deepEqual(await durumu(c), ['iptal', false]);
    // İşaret komutla kapanır: aynı emirde işaretsiz yazma yine kilitli.
    await assert.rejects(vt().sorgu("UPDATE uretim_emri SET adet = 9 WHERE id = $1", [c.emirId]), /SmartES/);
  });

  test('yazılmamış sayım kapanışı bekletir, düğme nedenini söyler; reddedilince kapanır', async () => {
    const k = await kur();
    await baslat(k);
    await oku([kayit(k, 3, { ...acanAlanlari('ORN-TANINMAYAN') })]);
    await isaretle(k, 'pasif');
    await oku();
    assert.equal((await emir(k)).durum, 'basladi');
    const ileti = "SmartES'ten gelen 1 sayım CORE'a yazılmayı bekliyor; önce yazılsın ya da reddedilsin.";
    assert.equal(await engel(k, 'arsiv'), ileti);
    assert.deepEqual(await bas(k, 'arsiv'), [409, ileti]);
    const red = await istek('POST', '/smartes/adet-onaylari/reddet', { idler: (await onayi(k)).map((x) => x.id), neden: 'ORN deneme' });
    assert.equal(red.statusCode, 200, red.body);
    await oku();
    assert.deepEqual(await durumu(k), ['iptal', true]);
  });

  // SmartES'in yönettiği emirde hatalı ayrılmaz; kapanışın karar bekleyende takılıp sürdüğü, kayıt senkronun işaretiyle yazılarak ölçülür.
  test('5489: kararı bekleyen hatalı parçası olan emir kapanmaz, günlükte nedeni yazar; karardan sonraki turda kapanır', async () => {
    const k = await kur(2);
    const neden = (await sahip().tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('KP-HN', 'ORN neden', 997) RETURNING id"))!.id;
    const senkronla = (sql: string, p: readonly unknown[]) => vt().tx(async (db) => { await db.sorgu("SELECT set_config('tmiv2.smartes_yazar', 'evet', true)"); await db.sorgu(sql, [...p]); });
    await senkronla(
      `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, rework_is_emri_id, hurda_nedeni_id, adet, kisi_id)
       VALUES ($1, $2, $1, $2, $3, $4, 2, $5)`, [k.emirId, k.adimlar[0], k.adimlar[1], neden, yoneticiId]);
    await isaretle(k, 'pasif');
    await oku();
    assert.deepEqual(await durumu(k), ['planli', false]);
    const ileti = `SmartES'te kapanan emir CORE'da kapanmadı (emir ${String(k.emirId)}): Bu partinin 2 parçası kalite kararı bekliyor; önce Kalite Merkezi'nde karar verin ya da ayırmayı geri alın.`;
    assert.equal(await gunluk(ileti), 1);
    await senkronla("UPDATE uretim_emirleri_hatali_kaydi SET karar = 'hurda', karar_zamani = now(), karar_kisi_id = $2, rework_is_emri_id = NULL WHERE uretim_emri_id = $1", [k.emirId, yoneticiId]);
    await oku();
    assert.deepEqual(await durumu(k), ['iptal', false]);
  });

  test('yazılmamış hareket kendiliğinden kapanışı bekletir, düğmeyi durdurmaz; kapanınca nedeniyle kapanır, yeniden denenmez, stok yazmaz', async () => {
    const k = await kur();
    await baslat(k);
    await oku([kayit(k, 0, { ...acanAlanlari('ORN-TANINMAYAN'), ACTIVITY: '1' })]);
    assert.ok((await hareketi(k)).some((x) => x.durum === 'kisi-bekliyor'), JSON.stringify(await hareketi(k)));
    await isaretle(k, 'pasif');
    await oku();
    assert.equal((await emir(k)).durum, 'basladi');
    assert.deepEqual(await bas(k, 'arsiv'), [200, null]);
    await oku();
    const h = await hareketi(k);
    assert.ok(h.length > 0 && h.every((x) => x.durum === 'hata' && x.hata === HAREKET_ILETILERI.emirKapandi), JSON.stringify(h));
    await vt().tx((db) => hareketleriYaz(db, new Date(simdi), { yeniden: true }));
    assert.deepEqual(await hareketi(k), h);
    assert.equal(await stok(k), 0);
  });

  test('kapanıştan sonra gelen sayım kaybolmaz: yazılmaz, nedeniyle listede kalır; onay kipinde de reddi aynı', async () => {
    const k = await kur();
    await isaretle(k, 'pasif');
    await oku();
    assert.deepEqual(await durumu(k), ['iptal', false]);
    await oku([kayit(k, 6)]);
    assert.deepEqual((await onayi(k)).map((x) => [x.durum, x.hata]), [['hata', ONAY_ILETILERI.emirKapandi]]);
    assert.equal(await sayimToplami(k), 0);
    const [satir] = await onayi(k);
    const c = await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [satir!.id] });
    assert.deepEqual((c.json() as { hatalar: { mesaj?: string; ileti?: string }[] }).hatalar.map((x) => x.mesaj ?? x.ileti), [ONAY_ILETILERI.emirKapandi]);
  });

  test('ayna kapanışı okuma sürerken görürse emir o turda kapanmaz; hatalı ya da kimliksiz satırlı okumadan sonra da', async () => {
    const k = await kur();
    sahte.isleyiciler.set('WorkOrdersStatusList', () => ({ tur: 'fault', ileti: 'ORN zaman aşımı' }));
    await isaretle(k, 'pasif');
    simdi += 5 * 60_000;
    assert.equal((await okumaTuru(vt(), 'is-emri-durumu', turOrtami())).tur, 'hata');
    assert.equal((await emir(k)).durum, 'planli');
    await oku([{ WORKORDER_NO: 'ORN-KIMLIKSIZ', OK: '1' }]);
    assert.equal((await emir(k)).durum, 'planli', 'yazılamayan satır var: okuma eksik');
    await isaretle(k, 'pasif', false);
    sahte.cagriOncesi = async (c) => { if (c.metot === 'WorkOrdersStatusList') await isaretle(k, 'pasif'); };
    try {
      await oku();
    } finally {
      sahte.cagriOncesi = null;
    }
    assert.equal((await sahip().tek<{ p: boolean }>('SELECT pasif AS p FROM smartes_is_emri WHERE smartes_id = $1', [k.satirlar[0]]))!.p, true);
    assert.equal((await emir(k)).durum, 'planli', 'aday listesi okumadan önce seçilir');
    await oku();
    assert.equal((await emir(k)).durum, 'iptal');
  });

  test('geride kalmış okumadan (pencere şimdiye varmadı) sonra kapanış yapılmaz', async () => {
    const k = await kur();
    await isaretle(k, 'pasif');
    const son = (await sahip().tek<{ s: Date }>("SELECT son_bitis AS s FROM smartes_okuma WHERE kaynak = 'is-emri-durumu'"))!.s;
    await sahip().sorgu("UPDATE smartes_okuma SET son_bitis = son_bitis - interval '10 days' WHERE kaynak = 'is-emri-durumu'");
    await oku();
    assert.equal((await emir(k)).durum, 'planli');
    await sahip().sorgu("UPDATE smartes_okuma SET son_bitis = $1 WHERE kaynak = 'is-emri-durumu'", [son]);
    await oku();
    assert.equal((await emir(k)).durum, 'iptal');
  });

  test('aynı iş emri numarasında sonradan açılmış satır emri açık tutar', async () => {
    const k = await kur();
    await isaretle(k, 'pasif');
    await aynaSatiri((smartesId += 1), k.no, 'ORNOP20', null);
    await oku();
    assert.equal((await emir(k)).durum, 'planli');
    assert.deepEqual(await bas(k, 'iptal'), [409, D2]);
  });

  test('SmartES\'te olmayan adımı açık, başlamış emir kendiliğinden kapanmaz; "Durdur ve arşive al" kapatır', async () => {
    const k = await kur(2, 1);
    await baslat(k);
    await oku([kayit(k, 5)]);
    await isaretle(k, 'bitti');
    await oku();
    assert.equal((await emir(k)).durum, 'basladi');
    assert.deepEqual(await bas(k, 'arsiv'), [200, null]);
    assert.deepEqual(await durumu(k), ['iptal', true]);
    assert.equal(await sayimToplami(k), 5);
  });

  test('yalnız "silindi"ye dayanan kapanış turda en çok beş emirdir; fazlası hiçbirini kapatmaz, günlüğe bir kez düşer, pasif olan yine kapanır', async () => {
    const silinen: Kurulum[] = [];
    for (let i = 0; i <= SILINDI_KAPANIS_SINIRI; i++) silinen.push(await kur());
    const pasif = await kur();
    for (const k of silinen) await isaretle(k, 'silindi');
    await isaretle(pasif, 'pasif');
    await oku();
    for (const k of silinen) assert.equal((await emir(k)).durum, 'planli');
    assert.equal((await emir(pasif)).durum, 'iptal');
    const ileti = cokSilinenIletisi(SILINDI_KAPANIS_SINIRI + 1);
    assert.equal(await gunluk(ileti), 1);
    await oku();
    assert.equal(await gunluk(ileti), 1, 'aynı ileti her turda yinelenmez');
    assert.deepEqual(await bas(silinen[0]!, 'iptal'), [200, null], 'kişi düğmeyle kapatabilir');
    await oku();
    for (const k of silinen) assert.equal((await emir(k)).durum, 'iptal');
  });

  test('turda en çok yirmi emir kapanır, kalanı sonraki turda', async () => {
    const hepsi: Kurulum[] = [];
    for (let i = 0; i <= KAPANIS_TUR_SINIRI; i++) hepsi.push(await kur());
    for (const k of hepsi) await isaretle(k, 'pasif');
    const kapanan = async () => (await Promise.all(hepsi.map(emir))).filter((e) => e.durum === 'iptal').length;
    await oku();
    assert.equal(await kapanan(), 20);
    await oku();
    assert.equal(await kapanan(), 21);
  });

  test('kapanış kararından sonra, emrin kapanış işleminden önce sayım ya da hareket gelirse emir o turda kapanmaz', async () => {
    const [sayimli, hareketli] = [await kur(), await kur()];
    for (const k of [sayimli, hareketli]) {
      await baslat(k);
      await isaretle(k, 'pasif');
    }
    const adaylar = (await kapanacakEmirler(vt())).filter((id) => id === sayimli.emirId || id === hareketli.emirId);
    assert.equal(adaylar.length, 2);
    let islem = 0;
    const araya: Pick<TestVeritabani['vt'], 'tx'> = {
      tx: async (is) => {
        const r = await vt().tx(is);
        if ((islem += 1) === 1) {
          await oku([kayit(sayimli, 3, { ...acanAlanlari('ORN-TANINMAYAN') }), kayit(hareketli, 0, { ...acanAlanlari('ORN-TANINMAYAN'), ACTIVITY: '1' })]);
        }
        return r;
      },
    };
    assert.deepEqual(await kapananEmirleriKapat(araya, adaylar, new Date(simdi)), { iptal: 0, arsiv: 0, reddedilen: 0 });
    assert.ok(islem > 2, 'ilk karar iki emri de kapanacak saymıştır');
    assert.ok((await onayi(sayimli)).length > 0 && (await hareketi(hareketli)).some((x) => x.durum === 'kisi-bekliyor'));
    for (const k of [sayimli, hareketli]) assert.deepEqual(await durumu(k), ['basladi', false]);
  });

  test('ayna ayarını son değiştirenin iptal yetkisi yoksa emir kapanmaz, nedeni günlükte; yetki gelince kapanır', async () => {
    const k = await kur();
    await isaretle(k, 'pasif');
    const rol = (await sahip().tek<{ rol_id: number }>('SELECT rol_id FROM kisi_rolu WHERE kisi_id = $1', [yoneticiId]))!.rol_id;
    const yetkisiz = (await sahip().tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('kp_yetkisiz', 'kp_yetkisiz') RETURNING id"))!.id;
    await sahip().sorgu('UPDATE kisi_rolu SET rol_id = $2 WHERE kisi_id = $1', [yoneticiId, yetkisiz]);
    try {
      await oku();
      assert.equal((await emir(k)).durum, 'planli');
      assert.equal(await gunluk(KAPANIS_KISISIZ), 1);
    } finally {
      await sahip().sorgu('UPDATE kisi_rolu SET rol_id = $2 WHERE kisi_id = $1', [yoneticiId, rol]);
    }
    await oku();
    assert.equal((await emir(k)).durum, 'iptal');
  });

  test('hiç satır görmeyen tam okuma silinmiş işareti yazmaz ve hata bildirir; satır görünen tam okuma görünmeyeni işaretler', async () => {
    const k = await kur();
    const diger = await kur();
    const silindi = async (x: Kurulum) => (await sahip().tek<{ s: boolean }>('SELECT silindi AS s FROM smartes_is_emri WHERE smartes_id = $1', [x.satirlar[0]]))!.s;
    await sahip().sorgu("UPDATE smartes_is_emri SET son_okuma = $1::timestamptz - interval '1 hour'", [new Date(simdi)]);
    sahte.isleyiciler.set('StocksList', () => tablo([{ ID: '1', STOCK_NO: 'ORN-SK', STOCK_DESCRIPTION: 'ORN' }]));
    sahte.isleyiciler.set('WorkordersList', () => tablo([]));
    try {
      const bos = await aynaTuru(vt(), turOrtami());
      assert.equal(bos.tur === 'islendi' ? bos.hata : bos.tur, AYNA_BOS_TAM_OKUMA);
      assert.equal(await silindi(k), false);
      simdi += 25 * 3_600_000;
      sahte.isleyiciler.set('WorkordersList', (p) => {
        const t = simdi - 2 * 86_400_000;
        return Date.parse(p['StartDate'] ?? '') <= t && t <= Date.parse(p['EndDate'] ?? '') + 10_800_000
          ? tablo([{ ID: String(diger.satirlar[0]), WORKORDER_NO: diger.no, STOCK_ID: '1', OPERATION_INFORMATION: 'ORNOP10', TOTAL_QUANTITY: '50', PRODUCED_QUANTITY: '0', ISDONE: 'false', ISPASSIVE: 'false', WORKORDER_DATE: new Date(t).toISOString().slice(0, 19) }])
          : tablo([]);
      });
      const dolu = await aynaTuru(vt(), turOrtami());
      assert.equal(dolu.tur === 'islendi' ? dolu.hata : dolu.tur, null);
      assert.deepEqual([await silindi(k), await silindi(diger)], [true, false]);
    } finally {
      sahte.isleyiciler.delete('WorkordersList');
      sahte.isleyiciler.delete('StocksList');
    }
  });

  test('kabul 6: CORE emri SmartES kapısından etkilenmez (başlamamış iptal olur, başlamış arşive gider)', async () => {
    const acan = await kur();
    const ac = async () => {
      const id = (await sahip().tek<{ id: number }>(
        `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, durum) VALUES ('ORN-P', 'ORN', 5, $1, $2, $3, 'planli') RETURNING id`,
        [istasyonId, yoneticiId, acan.kart]))!.id;
      const adim = (await sahip().tek<{ id: number }>(
        "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, ad, istasyon_id, operasyon_tipi_id) VALUES ($1, 1, 10, 'ORN', $2, $3) RETURNING id", [id, istasyonId, tip]))!.id;
      return { emirId: id, adimlar: [adim] } as Kurulum;
    };
    const [a, b] = [await ac(), await ac()];
    assert.equal(await engel(a, 'iptal'), null);
    assert.equal(await engel(a, 'arsiv'), 'Hiç adımı başlamamış emir arşive alınmaz; iptal edin.');
    assert.deepEqual(await bas(a, 'iptal'), [200, null]);
    await sahip().sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal' WHERE id = $1", [istasyonId]);
    try {
      await vt().tx(async (db) => emirBaslat(db, (await kullaniciYukle(db, yoneticiId))!, b.emirId, undefined, undefined, b.adimlar[0]));
    } finally {
      await sahip().sorgu("UPDATE istasyon SET sayim_kaynagi = 'smartes' WHERE id = $1", [istasyonId]);
    }
    assert.deepEqual(await bas(b, 'arsiv'), [200, null]);
    assert.deepEqual(await durumu(b), ['iptal', true]);
  });
});
