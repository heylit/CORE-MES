import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { setTimeout as bekle } from 'node:timers/promises';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { SmartesEmirDurumlariCevabi, SurenIslerCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { ayarDegistiDinle, modulAyariDegistir } from '../ayarlar/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { ADIM_ACIK_DEGIL, degisiklikKarariCozucusuKaydet, KAPANIS_KILITLI, kararliSayimiSonuclandir, MAKINE_ADIMDA_ACIK_DEGIL, smartesHareketi, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { DegisiklikKarari } from '../uretim-emirleri/disari.ts';
import { VARSAYILAN_AD_ALANI } from './ayar.ts';
import { smartesIstemcisiKur } from './istemci.ts';
import { DOGRUDAN_SINIRI, dogrudanKayitAni, eksiFarkBekler, listeKayitlari, ONAY_ILETILERI, sayimYazilamamaTuru, sayimYazimiKipi, yaslanmisAn } from './kurallar.ts';
import { listeYaz, redYaz } from './sorgular.ts';
import type { RedKaydi } from './kurallar.ts';
import { acanAlanlari, sahteKullaniciListesi, sahteSmartesAc, tamamlayanAlanlari } from './sahte-smartes.ts';
import type { SahteCevap, SahteSmartes } from './sahte-smartes.ts';
import { smartesTarihi } from './soap.ts';
import { acikIsMakineleri, adetOnaylari, adimSmartesCalismalari, gonderimTuru, hurdaOnayinaAl, hareketleriYaz, kaliteAmbarTuru, listeTuru, okumaTuru, sayimGecerliligi, sayimlariYaz, sayimYazilamamaNedeni, yeniBekleyenBellegi, yeniOkumaBellegi } from './servis.ts';
import { surenIsler } from './suren-isler.ts';
import type { TurOrtami } from './servis.ts';

const PAROLA = 'dogru-parola-1';
const tablo = (satirlar: Record<string, string>[]): SahteCevap => ({ tur: 'tablo', satirlar });

test('4277 D2 kurallar: kip, sayaç sıfırlanması koruması, kayıt anı ve yaslama', () => {
  assert.deepEqual(['onayla', 'dogrudan', 'baska'].map(sayimYazimiKipi), ['onayla', 'dogrudan', 'dogrudan']);
  // 12 -> 11 doğrudan; 11 -> 0 ve yarıdan fazla düşüş bekler; artış hiç beklemez; değer gelmezse bekler.
  assert.deepEqual([[11, -1, 12], [0, -11, 11], [4, -7, 11], [6, -5, 11], [20, 9, 11], [null, -1, 12]].map(([d, f, t]) => eksiFarkBekler(d ?? null, f!, t!)),
    [false, true, true, false, false, true]);
  const okunma = new Date('2026-12-01T10:05:00Z');
  assert.equal(dogrudanKayitAni(okunma, null).toISOString(), '2026-12-01T10:05:00.000Z');
  assert.equal(dogrudanKayitAni(okunma, new Date('2026-12-01T10:01:00Z')).toISOString(), '2026-12-01T10:01:00.000Z');
  assert.equal(dogrudanKayitAni(okunma, new Date('2026-12-01T10:09:00Z')).toISOString(), '2026-12-01T10:05:00.000Z');
  assert.equal(yaslanmisAn(okunma, '2026-12-01T10:07:00.000Z').toISOString(), '2026-12-01T10:07:00.000Z');
  assert.equal(yaslanmisAn(okunma, '2026-12-01T10:00:00.000Z').toISOString(), '2026-12-01T10:05:00.000Z');
  assert.equal(yaslanmisAn(okunma, null).toISOString(), '2026-12-01T10:05:00.000Z');
});

test('4277 D4 kurallar: yazılamayan sayımın nedeni türüyle; bekleme önce, ileti başıyla tanınır, tanınmayan diğer', () => {
  const bilinen = { 'adim-calismiyor': ['ORN adım kapalı.'], 'emir-kapali': ['ORN emir kapalı.'] } as const;
  assert.deepEqual([
    ['kisi-eslenmedi', null], ['fire-eslenmedi', 'ORN adım kapalı.'], [null, 'ORN adım kapalı.'], [null, 'ORN emir kapalı. Müdür açar'],
    [null, 'duplicate key value violates unique constraint "orn_tablo_pkey"'], [null, null], ['eksi-fark', null],
  ].map(([b, h]) => sayimYazilamamaTuru(b ?? null, h ?? null, bilinen)), ['kisi-eslenmedi', 'fire-eslenmedi', 'adim-calismiyor', 'emir-kapali', 'diger', 'diger', 'diger']);
  // Gerçek iletiler: CORE komutunun ve onay yolunun sabitleri.
  assert.deepEqual([ONAY_ILETILERI.isEmriYok, ONAY_ILETILERI.kaynakDegisti, ONAY_ILETILERI.eksiFire].map((h) => sayimYazilamamaNedeni(null, h)),
    ['is-emri-yok', 'kaynak-degisti', 'eksi-fire']);
  assert.deepEqual([KAPANIS_KILITLI, MAKINE_ADIMDA_ACIK_DEGIL, ADIM_ACIK_DEGIL].map((h) => sayimYazilamamaNedeni(null, h)),
    ['emir-kapali', 'adim-calismiyor', 'adim-calismiyor']);
});

// 4277: SmartES sayımının doğrudan yazımı. Kuyruk satırı doğduğu kipi taşır; onay kipinde doğan satır kendiliğinden yazılmaz.
describe('4277 SmartES doğrudan sayım (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kisiId = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  before(async () => {
    ortam = await testVeritabaniKur('smdog');
    kisiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Dogrudan', kullaniciAdi: 'sd-yonetici', parola: PAROLA }));
    await vt().sorgu(
      `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, saglam, red, baslangic, ham, ilk_okuma, son_okuma)
       VALUES (9101, 'ORN-UE-1-10', 10, 0, '2026-12-01T08:00:00Z', '{}', '2026-12-01T08:05:00Z', '2026-12-01T08:05:00Z')`);
  });
  after(async () => { await ortam?.kaldir(); });

  const ekle = (alanlar: Record<string, unknown>) => {
    const tam: Record<string, unknown> = { smartes_id: 9101, tur: 'saglam', adet: 10, duzeltme: false, olusma: '2026-12-01T08:05:00Z', ...alanlar };
    const adlar = Object.keys(tam);
    return vt().tek<{ id: number }>(
      `INSERT INTO smartes_adet_onayi (${adlar.join(', ')}) VALUES (${adlar.map((_, i) => `$${String(i + 1)}`).join(', ')}) RETURNING id::int AS id`,
      Object.values(tam));
  };
  const kisitla = async (alanlar: Record<string, unknown>, kisit: string) => {
    await assert.rejects(ekle(alanlar), (h: { constraint?: string }) => h.constraint === kisit, kisit);
  };

  test('4277 D1: eski satır onay kipinde doğar; doğrudan satır yazılır, hata ve bekleme taşır', async () => {
    const eski = await ekle({});
    assert.deepEqual(
      await vt().tek('SELECT dogrudan, durum, bekleme, hata, kaynak_ani, smartes_kullanici, kisi_kaynagi, deneme_zamani, deneme_sayisi FROM smartes_adet_onayi WHERE id = $1', [eski?.id]),
      { dogrudan: false, durum: 'bekliyor', bekleme: null, hata: null, kaynak_ani: null, smartes_kullanici: null, kisi_kaynagi: null, deneme_zamani: null, deneme_sayisi: 0 });

    const zaman = '2026-12-01T08:06:00Z';
    assert.ok(await ekle({ dogrudan: true, durum: 'yazildi', karar_veren_kisi_id: kisiId, karar_zamani: zaman, kaynak_ani: '2026-12-01T07:59:00Z', smartes_kullanici: 'ORN-OP1' }));
    assert.ok(await ekle({ dogrudan: true, durum: 'hata', hata: 'Adım çalışmıyor.', deneme_zamani: zaman, deneme_sayisi: 3 }));
    assert.ok(await ekle({ dogrudan: true, durum: 'hata', hata: 'x'.repeat(2000) }));
    for (const bekleme of ['kisi-eslenmedi', 'fire-eslenmedi', 'eksi-fark']) assert.ok(await ekle({ dogrudan: true, bekleme }));
    // Doğrudan satır kip değişince elle onaylanabilir ya da reddedilebilir.
    assert.ok(await ekle({ dogrudan: true, durum: 'onaylandi', karar_veren_kisi_id: kisiId, karar_zamani: zaman }));
    assert.ok(await ekle({ dogrudan: true, durum: 'reddedildi', karar_veren_kisi_id: kisiId, karar_zamani: zaman, red_nedeni: 'Sayaç sıfırlandı' }));
  });

  test('4277 D1 (ret): onay kipindeki satır kendiliğinden yazılmaz; hata, bekleme ve kişi bütünlüğü kısıtla tutulur', async () => {
    const zaman = '2026-12-01T08:06:00Z';
    await kisitla({ durum: 'yazildi', karar_veren_kisi_id: kisiId, karar_zamani: zaman }, 'smartes_adet_onayi_dogrudan_durumu');
    await kisitla({ durum: 'hata', hata: 'Adım çalışmıyor.' }, 'smartes_adet_onayi_dogrudan_durumu');
    await kisitla({ dogrudan: true, durum: 'yazildi' }, 'smartes_adet_onayi_karar_butun');
    await kisitla({ dogrudan: true, durum: 'hata', hata: 'X', karar_veren_kisi_id: kisiId, karar_zamani: zaman }, 'smartes_adet_onayi_karar_butun');
    await kisitla({ dogrudan: true, durum: 'hata' }, 'smartes_adet_onayi_hata_butun');
    await kisitla({ dogrudan: true, hata: 'Adım çalışmıyor.' }, 'smartes_adet_onayi_hata_butun');
    await kisitla({ dogrudan: true, hata: ' ' }, 'smartes_adet_onayi_hata');
    await kisitla({ dogrudan: true, durum: 'hata', hata: 'x'.repeat(2001) }, 'smartes_adet_onayi_hata');
    await kisitla({ dogrudan: true, durum: 'yazildi', karar_veren_kisi_id: kisiId }, 'smartes_adet_onayi_karar_butun');
    await kisitla({ dogrudan: true, bekleme: 'baska' }, 'smartes_adet_onayi_bekleme');
    await kisitla({ dogrudan: true, durum: 'hata', hata: 'X', bekleme: 'kisi-eslenmedi' }, 'smartes_adet_onayi_bekleme_durumu');
    await kisitla({ dogrudan: true, durum: 'baska' }, 'smartes_adet_onayi_durum');
    await kisitla({ dogrudan: true, deneme_sayisi: -1 }, 'smartes_adet_onayi_deneme_sayisi');
    await kisitla({ dogrudan: true, kisi_kaynagi: 0 }, 'smartes_adet_onayi_kisi_kaynagi');
    await kisitla({ dogrudan: true, smartes_kullanici: 'x'.repeat(201) }, 'smartes_adet_onayi_smartes_kullanici');
  });
});

// 4277 D2: doğrudan kipte okunan sağlam adet onaysız yazılır (kabul ölçütleri: 10 -> emir, stok, akış; 12'de +2, 11'de -1; çift sayım yok).
describe('4277 SmartES doğrudan sayım, sahte SmartES ile uçtan uca (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  let yonetici = '';
  let okuyucu = '';
  let yoneticiId = 0;
  let operatorId = 0;
  let projeId = 0;
  let sayac = 0;
  let opKodlari: string[] = [];
  let simdi = Date.parse('2026-11-02T08:00:00Z');

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const sahip = () => ortam!.sahip;
  const istek = (yontem: 'GET' | 'POST', yol: string, govde?: unknown, c = yonetici) =>
    app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: c }, ...(govde === undefined ? {} : { payload: govde as object }) });
  const turOrtami = (): TurOrtami => ({
    istemci: smartesIstemcisiKur({ adres: sahte.adres, adAlani: VARSAYILAN_AD_ALANI }, { bekle: async () => {}, istekSuresiMs: 5000, listeSuresiMs: 5000 }),
    saat: () => new Date(simdi), okumalar: yeniOkumaBellegi(), bekleyenler: yeniBekleyenBellegi(),
  });
  const ayar = async (anahtar: string, deger: unknown) => assert.equal((await istek('POST', `/ayarlar/${anahtar}/degistir`, { deger })).statusCode, 200);
  const ata = async (tur: string, tmiId: number, smartesKod: string) =>
    assert.equal((await istek('POST', '/smartes/eslemeler/ata', { tur, tmiId, smartesKod, surum: null })).statusCode, 200);
  async function giris(kullaniciAdi: string): Promise<string> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function rolluKisi(kullaniciAdi: string, islemler: string[]): Promise<{ id: number; cerez: string }> {
    const id = await vt().tx((db) => yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }));
    const rol = kullaniciAdi.replace(/-/g, '_');
    await vt().sorgu('INSERT INTO rol (kod, ad) VALUES ($1, $1)', [rol]);
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT id, $2 FROM rol WHERE kod = $1', [rol, islem]);
    await vt().sorgu('UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = $2) WHERE kisi_id = $1', [id, rol]);
    return { id, cerez: await giris(kullaniciAdi) };
  }

  // Tek adımlı mamul emri: adım SmartES'e gönderilir, istasyon ve makine SmartES kaynaklıdır, sayım aktarımı açıktır.
  interface Kurulum { emirId: number; adimId: number; no: string; makineKodu: string; kart: number }
  async function kur(): Promise<Kurulum> {
    const merkez = (await istek('POST', '/is-merkezleri', { kod: `DM${(sayac += 1)}`, ad: 'Doğrudan merkezi' })).json() as { id: number };
    const ist = (await istek('POST', '/istasyonlar', { kod: `DI${(sayac += 1)}`, ad: 'Doğrudan istasyonu', isMerkeziId: merkez.id, tip: 'talasli' })).json() as { id: number };
    const makine = (await sahip().tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`DMK${(sayac += 1)}`, 'Tezgah', ist.id]))!.id;
    await ata('istasyon', ist.id, `DTI${sayac}`);
    const makineKodu = `DCNC${sayac}`;
    await ata('makine', makine, makineKodu);
    const tipKodu = `DT${[...(sayac += 1).toString(26)].map((c) => String.fromCharCode(65 + Number.parseInt(c, 26))).join('')}`;
    const tip = (await sahip().tek<{ id: number }>('INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, $2, $3) RETURNING id', [tipKodu, 'Frezeleme', 'TAL']))!.id;
    opKodlari.push(`${tipKodu}10`);
    await sahip().sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SMD-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await sahip().tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'SMD-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`smd-${sayac}`, sayac, JSON.stringify({ id: `smd-${sayac}`, com: { ad: 'Deneme flanş' } }), yoneticiId]))!.no;
    await sahip().sorgu("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2)", [kart, yoneticiId]);
    const revizyon = (await sahip().tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND harf = 'A'", [kart]))!.id;
    const { uretimEmriId, isEmriIdleri } = await vt().tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      projeId, malzemeNo: kart, adet: 50, teslim: '2026-12-20', kaynakRotaRevizyonId: revizyon, isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '5', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      }],
    }));
    const adimId = isEmriIdleri[0]!;
    await gonderimTuru(vt(), turOrtami());
    const no = (await vt().tek<{ no: string }>('SELECT smartes_is_emri_no AS no FROM smartes_giden WHERE is_emri_id = $1', [adimId]))!.no;
    await sahip().sorgu("UPDATE istasyon SET sayim_kaynagi = 'smartes', sayim_kaynagi_gecerlilik = '2026-01-01' WHERE id = $1", [ist.id]);
    return { emirId: uretimEmriId, adimId, no, makineKodu, kart };
  }
  const baslat = (k: Kurulum) => vt().tx(async (db) => smartesDenetimsizBaslat(db, k));
  // SmartES makinesinde terminal başlatamaz; adım SmartES hareketiyle başlamış gibi kurulur.
  async function smartesDenetimsizBaslat(db: Db, k: Kurulum): Promise<void> {
    await smartesHareketi(db, operatorId, k.emirId, k.adimId, { tur: 'baslat', an: new Date(simdi - 3_600_000).toISOString() }, 1);
  }
  const gun = (saat: number) => new Date(simdi + saat * 3_600_000).toISOString().slice(0, 19);
  const satir = (k: Kurulum, id: number, ok: number, ek: Record<string, string> = {}) =>
    ({ WORKORDER_STATUS_ID: String(id), WORKORDER_NO: k.no, MACHINE_CODE: k.makineKodu, OK: String(ok), START_DATETIME: gun(-0.5), ...acanAlanlari('ORN-OP1'), ...ek });
  // SmartES kullanıcı listesi (UsersList) aynası: satırlardaki numaraların kodları.
  const kullanicilariYaz = () => vt().tx((db) => listeYaz(db, 'kullanici', listeKayitlari('kullanici', sahteKullaniciListesi()).kayitlar, new Date(simdi)));
  const oku = async (satirlar: Record<string, string>[]) => {
    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo(satirlar));
    simdi += 5 * 60_000;
    await kullanicilariYaz();
    assert.equal((await okumaTuru(vt(), 'is-emri-durumu', turOrtami())).tur, 'okundu');
  };
  const sayimlar = (k: Kurulum) => vt().sorgu<{ adet: number; kaynak: string | null; kisi_id: number; zaman: Date }>(
    "SELECT adet, kaynak, kisi_id, zaman FROM uretim_sayimi WHERE emir_id = $1 AND tur IN ('saglam', 'karar_bekliyor') ORDER BY id", [k.emirId]);
  const toplam = async (k: Kurulum) => (await sayimlar(k)).reduce((t, x) => t + x.adet, 0);
  const stok = async (k: Kurulum) => Number((await sahip().tek<{ m: string }>('SELECT coalesce(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [k.kart]))!.m);
  const kuyruk = (smartesId: number) => vt().sorgu<{ id: number; adet: number; durum: string; dogrudan: boolean; bekleme: string | null; hata: string | null; kaynak_ani: Date | null }>(
    'SELECT id::int AS id, adet, durum, dogrudan, bekleme, hata, kaynak_ani FROM smartes_adet_onayi WHERE smartes_id = $1 ORDER BY id', [smartesId]);
  const gorunum = async (g: string, c = yonetici) => ((await istek('GET', `/smartes/adet-onaylari?gorunum=${g}`, undefined, c)).json() as { satirlar: { id: number; smartesId: number }[] }).satirlar;

  before(async () => {
    ortam = await testVeritabaniKur('smdogu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yonetici', kullaniciAdi: 'sdu-yonetici', parola: PAROLA }));
    operatorId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Operator', kullaniciAdi: 'sdu-operator', parola: PAROLA }));
    projeId = (await sahip().tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('SMDOG.1', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    yonetici = await giris('sdu-yonetici');
    okuyucu = (await rolluKisi('sdu-okuyucu', ['sayfa.smartes'])).cerez;
    sahte = await sahteSmartesAc();
    sahte.isleyiciler.set('OperationList', () => tablo(opKodlari.map((CODE) => ({ CODE, NAME: 'ORN' }))));
    await ayar('smartes.baglanti', true);
    await ayar('smartes.gonderim-kipi', 'otomatik');
    await ayar('smartes.sayim-aktarimi', true);
    await vt().sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
    await ata('kullanici', operatorId, 'ORN-OP1');
  });
  after(async () => { await sahte?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('4277 D2 kabul: varsayılan Doğrudan; 10 sağlam onaysız emre ve stoğa yazılır, 12 -> +2, 11 -> -1, aynı okuma çift saymaz', async () => {
    const k = await kur();
    await baslat(k);
    await oku([satir(k, 9301, 10)]);
    assert.deepEqual((await sayimlar(k)).map((x) => [x.adet, x.kaynak, x.kisi_id]), [[10, 'smartes', operatorId]]);
    assert.equal(await stok(k), 10);
    assert.deepEqual((await kuyruk(9301)).map((x) => [x.adet, x.durum, x.dogrudan]), [[10, 'yazildi', true]]);
    assert.deepEqual(await gorunum('bekliyor'), [], 'kimse onaylamaz');
    assert.equal(((await istek('GET', '/smartes/adet-onaylari?gorunum=bekliyor')).json() as { kip: string }).kip, 'dogrudan', 'ekran metni kipe göre');
    // Aynı değer yeniden okununca yeni fark yok.
    await oku([satir(k, 9301, 10)]);
    assert.equal((await sayimlar(k)).length, 1);
    await oku([satir(k, 9301, 12)]);
    await oku([satir(k, 9301, 11)]);
    assert.deepEqual((await sayimlar(k)).map((x) => x.adet), [10, 2, -1]);
    assert.equal(await toplam(k), 11);
    assert.equal(await stok(k), 11);
    // Kayıt anı SmartES'te farkın görüldüğü andır (bitmemiş satır: okunduğu an); gerçek an izde kalır.
    const [ilk] = await kuyruk(9301);
    assert.equal((await sayimlar(k))[0]!.zaman.getTime(), ilk!.kaynak_ani!.getTime());
  });

  test('4277 D2 k1: sayaç sıfırlanınca (11 -> 0) düzeltme yazılmaz, Onay bekliyor\'a düşer; sonraki fark onu beklemeden yazılmaz', async () => {
    const k = await kur();
    await baslat(k);
    await oku([satir(k, 9311, 11)]);
    await oku([satir(k, 9311, 0)]);
    assert.equal(await toplam(k), 11);
    const [, sifir] = await kuyruk(9311);
    assert.deepEqual([sifir?.adet, sifir?.durum, sifir?.bekleme], [-11, 'bekliyor', 'eksi-fark']);
    assert.deepEqual((await gorunum('bekliyor')).filter((x) => x.smartesId === 9311).map((x) => x.id), [sifir!.id]);
    await oku([satir(k, 9311, 3)]);
    assert.equal(await toplam(k), 11, 'sıfırlanmanın arkasındaki fark onu beklemeden yazılmaz');
    // Reddedilince sıradaki fark yazılır.
    assert.equal((await istek('POST', '/smartes/adet-onaylari/reddet', { idler: [sifir!.id], neden: 'Sayaç sıfırlandı' })).statusCode, 200);
    await oku([satir(k, 9311, 3)]);
    assert.equal(await toplam(k), 14);
  });

  test('4277 D2 k7: kişi eşlenmemiş ya da pasifse yazılmaz, bekler; eşleme gelince hemen yazılır', async () => {
    const k = await kur();
    await baslat(k);
    await oku([satir(k, 9321, 4, { ...acanAlanlari('ORN-OP2') })]);
    assert.equal(await toplam(k), 0);
    assert.deepEqual((await kuyruk(9321)).map((x) => [x.durum, x.bekleme]), [['bekliyor', 'kisi-eslenmedi']]);
    assert.deepEqual((await gorunum('yazilamayan')).filter((x) => x.smartesId === 9321).length, 1);
    assert.deepEqual((await gorunum('bekliyor')).filter((x) => x.smartesId === 9321), []);
    const pasif = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Pasif', kullaniciAdi: 'sdu-pasif', parola: PAROLA }));
    await sahip().sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [pasif]);
    await sahip().sorgu("INSERT INTO smartes_esleme (tur, tmi_id, smartes_kod, guncelleyen_kisi_id) VALUES ('kullanici', $1, 'ORN-OP2', $2)", [pasif, yoneticiId]);
    await oku([satir(k, 9321, 4, { ...acanAlanlari('ORN-OP2') })]);
    assert.equal(await toplam(k), 0, 'pasif kişi adına yazılmaz');
    await sahip().sorgu("DELETE FROM smartes_esleme WHERE tur = 'kullanici' AND smartes_kod = 'ORN-OP2'");
    const ikinci = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Operator 2', kullaniciAdi: 'sdu-operator2', parola: PAROLA }));
    await ata('kullanici', ikinci, 'ORN-OP2');
    assert.deepEqual((await sayimlar(k)).map((x) => [x.adet, x.kisi_id]), [[4, ikinci]]);
  });

  test('4277 D2 Y6/Y19/k3: adım çalışmıyorken yazılamaz, nedenle bekler, "bitir" bekler; adım başlayınca sonraki turda son olaya yaslanarak yazılır', async () => {
    const k = await kur();
    await oku([satir(k, 9331, 5)]);
    const [ret] = await kuyruk(9331);
    assert.equal(ret?.durum, 'hata');
    assert.equal(sayimYazilamamaNedeni(null, ret?.hata ?? null), 'adim-calismiyor', String(ret?.hata));
    assert.deepEqual((await gorunum('yazilamayan')).filter((x) => x.smartesId === 9331).length, 1);
    // 4761: üretim emrinde aynı satır; sayım yazılınca boşalır.
    const emirde = async () => ((await istek('GET', `/smartes/emir-durumlari?emir=${k.emirId}`)).json() as SmartesEmirDurumlariCevabi).emirler[0]!.adimlar[0]!.yazilamayan;
    assert.deepEqual(await emirde(), { saglam: 5, hatali: 0, duzeltme: 0, satir: 1, nedenler: [{ kisa: 'Bu adım çalışmıyor', metin: ret!.hata }] });
    // Aynı satırın "bitir" hareketi yazılmamış sayım varken yazılmaz.
    await vt().sorgu("INSERT INTO smartes_hareket (smartes_id, sira, tur, an, durum, olusma, smartes_kullanici) VALUES (9331, 1, 'bitir', $1, 'bekliyor', $1, 'ORN-OP1')", [new Date(simdi)]);
    await vt().tx((db) => hareketleriYaz(db, new Date(simdi)));
    assert.equal((await vt().tek<{ durum: string }>('SELECT durum FROM smartes_hareket WHERE smartes_id = 9331 AND sira = 1'))!.durum, 'bekliyor');
    await vt().sorgu('DELETE FROM smartes_hareket WHERE smartes_id = 9331');
    // Adım şimdi başlar: SmartES anı (okunduğu an) başlangıçtan eskidir, kayıt başlangıca yaslanır; gerçek an izde kalır.
    await vt().tx(async (db) => smartesHareketi(db, operatorId, k.emirId, k.adimId, { tur: 'baslat', an: new Date(simdi + 60_000).toISOString() }, 2));
    simdi += 2 * 60_000;
    await vt().tx((db) => sayimlariYaz(db, new Date(simdi), { yeniden: true }));
    const [yazilan] = await sayimlar(k);
    assert.equal(yazilan?.adet, 5);
    const [iz] = await kuyruk(9331);
    assert.equal(iz?.durum, 'yazildi');
    assert.equal(await emirde(), null);
    assert.ok(yazilan!.zaman.getTime() > iz!.kaynak_ani!.getTime(), 'kayıt anı son olaya yaslandı');
  });

  test('4943 K8: değişiklik emri kararını bekleyen emrin başlatması kaybolmaz; karar verilince sayımı ve bitişiyle kendiliğinden yazılır; çalışan adımda duruş yazılır, devam bekler', async (t) => {
    const [bekleyen, calisan] = [await kur(), await kur()];
    let etki: DegisiklikKarari['etki'] = 'serbest';
    const yayin = new Date(simdi - 60_000).toISOString();
    const onceki = degisiklikKarariCozucusuKaydet((_db, idler) => Promise.resolve(
      [bekleyen.emirId, calisan.emirId].filter((id) => idler.includes(id)).map((uretimEmriId) => ({ uretimEmriId, no: 'ECO-0001', yayin, kisiId: yoneticiId, etki }))));
    t.after(() => { degisiklikKarariCozucusuKaydet(onceki); });
    await baslat(calisan);
    etki = 'bekliyor';
    const hareket = async (smartesId: number, sira: number, tur: string) => {
      simdi += 60_000;
      await vt().sorgu("INSERT INTO smartes_hareket (smartes_id, sira, tur, an, durum, olusma, smartes_kullanici) VALUES ($1, $2, $3, $4, 'bekliyor', $4, 'ORN-OP1')", [smartesId, sira, tur, new Date(simdi)]);
    };
    const tur = () => vt().tx((db) => hareketleriYaz(db, new Date(simdi)));
    const iz = async (smartesId: number) => (await vt().sorgu<{ tur: string; durum: string; hata: string | null }>('SELECT tur, durum, hata FROM smartes_hareket WHERE smartes_id = $1 ORDER BY sira', [smartesId]));
    const hal = async (smartesId: number) => (await iz(smartesId)).map((x) => [x.tur, x.durum]);

    await oku([satir(bekleyen, 9851, 5), satir(calisan, 9852, 0)]);
    await hareket(9851, 1, 'baslat');
    await hareket(9851, 2, 'bitir');
    await hareket(9852, 1, 'durdur');
    await hareket(9852, 2, 'devam');
    await hareket(9852, 3, 'bitir');
    for (let i = 0; i < 2; i += 1) {
      await tur();
      assert.deepEqual([await hal(9851), await hal(9852)], [
        [['baslat', 'hata'], ['bitir', 'bekliyor']], [['durdur', 'yazildi'], ['devam', 'hata'], ['bitir', 'bekliyor']]], `tur ${i + 1}`);
    }
    assert.match((await iz(9851))[0]?.hata ?? '', /^Değişiklik emri kararı bekleniyor \(ECO-0001\)\./);
    assert.equal(await toplam(bekleyen), 0);
    // Verilmiş "hurda" kararı kendiliğinden kalkmaz: satır sayımın nasıl kapanacağını söyler.
    etki = 'hurda';
    await tur();
    assert.match((await iz(9851))[0]?.hata ?? '', /hurdaya ayrılacak \(ECO-0001\).*sayımını reddedin\.$/);
    // Karar geri alınmaz: ileti bir kez yazılır, sonraki turlar satırı yeniden denemez. Düğme yine dener.
    assert.equal((await tur()).hatali, 0);

    etki = 'serbest';
    await vt().tx((db) => hareketleriYaz(db, new Date(simdi), { yeniden: true }));
    await vt().tx((db) => sayimlariYaz(db, new Date(simdi)));
    await vt().tx((db) => kararliSayimiSonuclandir(db, yoneticiId, bekleyen.emirId, 'onay'));
    await tur();
    assert.deepEqual([await hal(9851), await hal(9852)], [
      [['baslat', 'yazildi'], ['bitir', 'yazildi']], [['durdur', 'yazildi'], ['devam', 'yazildi'], ['bitir', 'yazildi']]]);
    assert.equal(await toplam(bekleyen), 5);
  });

  test('4277 D2 Y13-Y15: Onayla kipinde onaya düşer; Doğrudan\'a geçince eski satır kendiliğinden yazılmaz, yalnız yeni fark yazılır; geri dönünce yazılmamış doğrudan satır onaylanır', async () => {
    const k = await kur();
    await baslat(k);
    await ayar('smartes.sayim-yazimi', 'onayla');
    await oku([satir(k, 9341, 6)]);
    assert.equal(await toplam(k), 0);
    const [eski] = await kuyruk(9341);
    assert.deepEqual([eski?.dogrudan, eski?.durum], [false, 'bekliyor']);
    await ayar('smartes.sayim-yazimi', 'dogrudan');
    await oku([satir(k, 9341, 8)]);
    assert.deepEqual((await sayimlar(k)).map((x) => x.adet), [2]);
    assert.equal((await kuyruk(9341))[0]?.durum, 'bekliyor');
    assert.deepEqual((await gorunum('bekliyor')).filter((x) => x.smartesId === 9341).map((x) => x.id), [eski!.id]);
    // Onayla'ya dönüş: kişi eşlemesi bekleyen doğrudan satır kendiliğinden yazılmaz, onay listesine düşer ve onaylanır.
    await oku([satir(k, 9342, 3, { ...acanAlanlari('ORN-YOK') })]);
    await ayar('smartes.sayim-yazimi', 'onayla');
    const [bekleyen] = await kuyruk(9342);
    assert.deepEqual(await vt().tx((db) => sayimlariYaz(db, new Date(simdi), { yeniden: true })), { yazilan: 0, bekleyen: 0, hatali: 0 });
    assert.ok((await gorunum('bekliyor')).some((x) => x.id === bekleyen!.id));
    assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [eski!.id, bekleyen!.id] })).json(), { islenen: 2, hatalar: [] });
    assert.equal(await toplam(k), 11);
    await ayar('smartes.sayim-yazimi', 'dogrudan');
  });

  test('4277 D2 Y20/Y22: yeniden dene onay yetkisi ister; sayım aktarımı kapalıyken hiçbir şey yazılmaz', async () => {
    assert.equal((await istek('POST', '/smartes/adet-onaylari/yeniden-dene', {}, okuyucu)).statusCode, 403);
    const k = await kur();
    await ayar('smartes.sayim-aktarimi', false);
    await oku([satir(k, 9351, 7)]);
    assert.deepEqual(await kuyruk(9351), []);
    await ayar('smartes.sayim-aktarimi', true);
    await vt().sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
    await oku([satir(k, 9351, 7)]);
    assert.equal((await kuyruk(9351))[0]?.durum, 'hata', 'adım başlamadı');
    await baslat(k);
    assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/yeniden-dene', {})).json(), { yazilan: 1, bekleyen: 0, hatali: 0 });
    assert.equal(await toplam(k), 7);
    assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/yeniden-dene', {})).json(), { yazilan: 0, bekleyen: 0, hatali: 0 });
  });

  // Test bakışı (Tur 1): aktarım kapalıyken yazılmaz, aynı turda zincir, makine kaydı, kaynak değişince hata, yazılamayan satırın elle onayı.
  test('4277 D2 T1: bekleyen farklar aktarım kapalıyken yazılmaz; açılınca aynı turda sırayla ve makineyle yazılır; kaynak değişince hata; hata satırı elle onaylanır', async () => {
    const k = await kur();
    await oku([satir(k, 9381, 10)]);
    await oku([satir(k, 9381, 12)]);
    assert.deepEqual((await kuyruk(9381)).map((x) => [x.adet, x.durum]), [[10, 'hata'], [2, 'bekliyor']], 'adım başlamadı; ikinci fark birinciyi bekler');
    await baslat(k);
    await ayar('smartes.sayim-aktarimi', false);
    try {
      assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/yeniden-dene', {})).json(), { yazilan: 0, bekleyen: 0, hatali: 0 });
      assert.equal(await toplam(k), 0, 'aktarım kapalıyken kuyruk yazılmaz');
    } finally {
      await ayar('smartes.sayim-aktarimi', true);
      await vt().sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
    }
    // Tek "Yeniden dene": ilk fark yazılınca arkasındaki fark aynı turda yazılır.
    assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/yeniden-dene', {})).json(), { yazilan: 2, bekleyen: 0, hatali: 0 });
    const makine = (await sahip().tek<{ id: number }>("SELECT tmi_id AS id FROM smartes_esleme WHERE tur = 'makine' AND smartes_kod = $1", [k.makineKodu]))!.id;
    assert.deepEqual((await vt().sorgu<{ adet: number; makine_id: number | null }>(
      "SELECT adet, makine_id FROM uretim_sayimi WHERE emir_id = $1 AND tur IN ('saglam', 'karar_bekliyor') ORDER BY id", [k.emirId])).map((x) => [x.adet, x.makine_id]),
    [[10, makine], [2, makine]], 'makine SmartES makine eşlemesinden');

    // Kaynak değişti: kuyruktaki fark beklerken istasyon terminale dönerse yazılmaz, "hata" kalır (terminal sayar, çift sayım olmaz).
    const k3 = await kur();
    await oku([satir(k3, 9383, 5)]);
    await baslat(k3);
    const ist3 = (await sahip().tek<{ id: number }>(
      "SELECT m.istasyon_id AS id FROM smartes_esleme e JOIN makine m ON m.id = e.tmi_id WHERE e.tur = 'makine' AND e.smartes_kod = $1", [k3.makineKodu]))!.id;
    await sahip().sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal' WHERE id = $1", [ist3]);
    try {
      assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/yeniden-dene', {})).json(), { yazilan: 0, bekleyen: 0, hatali: 1 });
    } finally {
      await sahip().sorgu("UPDATE istasyon SET sayim_kaynagi = 'smartes' WHERE id = $1", [ist3]);
    }
    assert.equal(await toplam(k3), 0);
    const [degisen] = await kuyruk(9383);
    assert.equal(degisen?.durum, 'hata');
    assert.match(degisen?.hata ?? '', /artık SmartES’ten gelmiyor/);
    // Makine eşlemesi komuta gider: SmartES kodu adımda olmayan bir makineye eşliyse sayım yazılmaz (komut kendi seçseydi yazardı).
    const k4 = await kur();
    await baslat(k4);
    const yabanci = (await sahip().tek<{ id: number }>(
      `INSERT INTO makine (kod, ad, istasyon_id) SELECT $1, 'Yan tezgah', m.istasyon_id FROM smartes_esleme e JOIN makine m ON m.id = e.tmi_id
        WHERE e.tur = 'makine' AND e.smartes_kod = $2 RETURNING id`, [`DYM${String(k4.emirId)}`, k4.makineKodu]))!.id;
    await ata('makine', yabanci, `DYAN${String(k4.emirId)}`);
    await oku([satir(k4, 9384, 3, { MACHINE_CODE: `DYAN${String(k4.emirId)}` })]);
    assert.equal(await toplam(k4), 0);
    assert.equal((await kuyruk(9384))[0]?.durum, 'hata', 'adımda olmayan makineye yazılmaz');
    // Yazılamayan (hata) doğrudan satır elle onaylanabilir.
    const k2 = await kur();
    await oku([satir(k2, 9382, 4)]);
    const [hatali] = await kuyruk(9382);
    assert.equal(hatali?.durum, 'hata');
    await baslat(k2);
    const onay = (await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [hatali!.id] })).json() as { islenen: number; hatalar: unknown[] };
    assert.deepEqual([onay.islenen, onay.hatalar], [1, []]);
    assert.equal(await toplam(k2), 4);
    assert.equal((await kuyruk(9382))[0]?.durum, 'onaylandi');
    // Kalan hatalar reddedilir: sonraki testin yeniden deneme sınırı sayımını bozmasın.
    const kalan = [...await kuyruk(9383), ...await kuyruk(9384)].filter((x) => x.durum === 'hata').map((x) => x.id);
    assert.equal((await istek('POST', '/smartes/adet-onaylari/reddet', { idler: kalan, neden: 'Deneme sonu' })).statusCode, 200);
  });

  test('4277 D2 k4: kalıcı hatalar yeni farkı aç bırakmaz; k2: aynı satırı iki eşzamanlı yazım tek sayım yazar', async () => {
    const k = await kur();
    await baslat(k);
    await sahip().sorgu(
      `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, saglam, ham, ilk_okuma, son_okuma) SELECT 800000 + g, 'ORN-YOK', 1, '{}', now(), now() FROM generate_series(1, 600) g`);
    await sahip().sorgu(
      `INSERT INTO smartes_adet_onayi (smartes_id, tur, adet, duzeltme, olusma, dogrudan, durum, hata, deneme_zamani, deneme_sayisi, smartes_kullanici)
       SELECT 800000 + g, 'saglam', 1, false, $1, true, 'hata', 'Eski ret', $1, 1, 'ORN-OP1' FROM generate_series(1, 600) g`, [new Date(simdi)]);
    await oku([satir(k, 9361, 9)]);
    assert.equal(await toplam(k), 9);
    assert.equal((await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM smartes_adet_onayi WHERE smartes_id > 800000 AND deneme_sayisi > 1"))!.n, DOGRUDAN_SINIRI.tekrar);
    await sahip().sorgu("UPDATE smartes_adet_onayi SET durum = 'reddedildi', hata = NULL, karar_veren_kisi_id = $1, karar_zamani = now(), red_nedeni = 'Temizlik' WHERE smartes_id > 800000", [yoneticiId]);

    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo([satir(k, 9362, 4, { ...acanAlanlari('ORN-YOK') })]));
    simdi += 5 * 60_000;
    await okumaTuru(vt(), 'is-emri-durumu', turOrtami());
    await sahip().sorgu("UPDATE smartes_adet_onayi SET smartes_kullanici = 'ORN-OP1' WHERE smartes_id = 9362");
    const iki = await Promise.all([1, 2].map(() => vt().tx((db) => sayimlariYaz(db, new Date(simdi), { yeniden: true }))));
    assert.equal(iki.reduce((t, x) => t + x.yazilan, 0), 1);
    assert.equal(await toplam(k), 13);
  });
  /* ---------------- D3: fire ---------------- */

  let nedenSira = 0;
  const hurdaNedeni = async () => {
    const kod = `ORN-D3N${String((nedenSira += 1))}`;
    return (await sahip().tek<{ id: number }>('INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ($1, $1, $2) RETURNING id', [kod, 980 + nedenSira]))!.id;
  };
  const fireEsle = async (ad: string, sonuc: string) => sahip().sorgu(
    "INSERT INTO smartes_ad_esleme (tur, anahtar, ad, neden_id, sonuc, guncelleyen_kisi_id) VALUES ('fire', $1, $2, $3, $4, $5)",
    [`ad:${ad}`, ad, await hurdaNedeni(), sonuc, yoneticiId]);
  // Red kaydında kullanıcı yoktur; fire adı REJECT_NAME'dir.
  const fireSatiri = (k: Kurulum, id: number, ad: string, adet: number, saat = -0.2) =>
    ({ ID: String(id), WORKORDER_NO: k.no, MACHINE_CODE: k.makineKodu, REJECT_QUANTITY: String(adet), REJECT_NAME: ad, LOG_DATETIME: gun(saat) });
  const fireOku = async (satirlar: Record<string, string>[]) => {
    sahte.isleyiciler.set('WsWorkordersRejectStatusList', () => tablo(satirlar));
    simdi += 5 * 60_000;
    assert.equal((await kaliteAmbarTuru(vt(), 'red', turOrtami())).tur, 'okundu');
  };
  const fireKuyrugu = (redId: number) => vt().sorgu<{ id: number; adet: number; tur: string; durum: string; dogrudan: boolean; bekleme: string | null; hata: string | null; kaynak_ani: Date | null; kisi_kaynagi: string | null; karar_veren_kisi_id: number | null }>(
    `SELECT id::int AS id, adet, tur, durum, dogrudan, bekleme, hata, kaynak_ani, kisi_kaynagi::text, karar_veren_kisi_id
       FROM smartes_adet_onayi WHERE red_id = $1 ORDER BY id`, [redId]);
  const hurdalar = (k: Kurulum) => vt().sorgu<{ adet: number; kisi_id: number; zaman: Date }>(
    "SELECT adet, kisi_id, zaman FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda' ORDER BY id", [k.emirId]);
  const hatalilar = async (k: Kurulum) =>
    (await sahip().tek<{ n: number }>('SELECT coalesce(sum(adet), 0)::int AS n FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [k.emirId]))!.n;

  test('4277 D3: eşlenmiş fire onaysız türüyle yazılır (hurda, sayım düzeltmesi, hatalı parça); kişi son durum satırından, an LOG_DATETIME; aynı okuma çift saymaz', async () => {
    await ayar('smartes.kalite-ambar-okumasi', true);
    await fireEsle('ORN Kirik D3', 'hurda');
    await fireEsle('ORN Fazla D3', 'sayim-duzeltme');
    await fireEsle('ORN Rework D3', 'hatali');
    const k = await kur();
    await baslat(k);
    await oku([satir(k, 9401, 10)]);
    const fireler = [fireSatiri(k, 9501, 'ORN Kirik D3', 2), fireSatiri(k, 9502, 'ORN Fazla D3', 1), fireSatiri(k, 9503, 'ORN Rework D3', 1)];
    await fireOku(fireler);
    assert.deepEqual((await hurdalar(k)).map((x) => [x.adet, x.kisi_id]), [[2, operatorId]]);
    assert.equal(await toplam(k), 9, 'sayım düzeltmesi sağlamdan düşer');
    assert.equal(await stok(k), 9);
    assert.equal(await hatalilar(k), 1);
    for (const [redId, tur] of [[9501, 'hurda'], [9502, 'sayim-duzeltme'], [9503, 'hatali']] as const) {
      const [x] = await fireKuyrugu(redId);
      assert.deepEqual([x?.tur, x?.durum, x?.dogrudan, x?.kisi_kaynagi, x?.karar_veren_kisi_id], [tur, 'yazildi', true, '9401', operatorId], String(redId));
      const red = await vt().tek<{ zaman: Date }>('SELECT zaman FROM smartes_red WHERE smartes_id = $1', [redId]);
      assert.equal(x?.kaynak_ani?.getTime(), red?.zaman.getTime(), 'gerçek an (LOG_DATETIME) izde');
    }
    assert.deepEqual(await gorunum('bekliyor'), []);
    // Aynı fire yeniden okununca fark yok.
    await fireOku(fireler);
    assert.equal((await hurdalar(k)).length, 1);
    assert.equal(await hatalilar(k), 1);
    // Azalan hurda kendiliğinden geri alınmaz: nedenle yazılamadı kalır. Sayım düzeltmesi sıfırlanırsa onaya düşer (k1).
    await fireOku([fireSatiri(k, 9501, 'ORN Kirik D3', 1), fireSatiri(k, 9502, 'ORN Fazla D3', 0)]);
    const [, azalan] = await fireKuyrugu(9501);
    assert.deepEqual([azalan?.adet, azalan?.durum, azalan?.hata], [-1, 'hata', ONAY_ILETILERI.eksiFire]);
    const [, sifir] = await fireKuyrugu(9502);
    assert.deepEqual([sifir?.adet, sifir?.durum, sifir?.bekleme], [-1, 'bekliyor', 'eksi-fark']);
    assert.equal(await toplam(k), 9);
    assert.deepEqual((await hurdalar(k)).map((x) => x.adet), [2]);
  });

  test('4277 D3: kişi bulunamayan fire bekler, durum satırı gelince fire eşlemesi bekler, Eşlemeler > Fire\'de eşlenince hemen yazılır', async () => {
    const k = await kur();
    await baslat(k);
    await fireOku([fireSatiri(k, 9511, 'ORN Yeni D3', 3)]);
    assert.deepEqual((await fireKuyrugu(9511)).map((x) => [x.durum, x.bekleme, x.dogrudan]), [['bekliyor', 'kisi-eslenmedi', true]]);
    const [kisisiz] = await fireKuyrugu(9511);
    assert.deepEqual((await gorunum('yazilamayan')).filter((x) => x.id === kisisiz!.id).length, 1);
    await oku([satir(k, 9411, 0)]);
    const [bekleyen] = await fireKuyrugu(9511);
    assert.deepEqual([bekleyen?.durum, bekleyen?.bekleme, bekleyen?.kisi_kaynagi], ['bekliyor', 'fire-eslenmedi', '9411']);
    assert.ok((await gorunum('bekliyor')).some((x) => x.id === bekleyen!.id), 'eşleme bekleyen fire Onay bekliyor\'da görünür');
    assert.equal((await hurdalar(k)).length, 0);
    const nedenId = await hurdaNedeni();
    const esle = await istek('POST', '/smartes/gelen-adlar/esle', { tur: 'fire', anahtar: 'ad:ORN Yeni D3', nedenId, sonuc: 'hurda', surum: null });
    assert.equal(esle.statusCode, 200, esle.body);
    assert.deepEqual((await hurdalar(k)).map((x) => [x.adet, x.kisi_id]), [[3, operatorId]]);
    assert.equal((await fireKuyrugu(9511))[0]?.durum, 'yazildi');
  });

  /* ---------------- D3: Test bakışı eksikleri (Z1, Z2, Z9b, Z9c, Z10a, Z14, Z15, Z21) ---------------- */

  const kisiEkle = async (kullaniciAdi: string, smartesKod: string, aktif = true) => {
    const id = await vt().tx((db) => yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }));
    if (!aktif) await sahip().sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [id]);
    await sahip().sorgu("INSERT INTO smartes_esleme (tur, tmi_id, smartes_kod, guncelleyen_kisi_id) VALUES ('kullanici', $1, $2, $3)", [id, smartesKod, yoneticiId]);
    return id;
  };
  const fireListesiOku = async (satirlar: Record<string, string>[]) => {
    sahte.isleyiciler.set('RejectsList', () => tablo(satirlar));
    simdi += 61_000;
    await listeTuru(vt(), turOrtami(), { turler: ['fire'], zorla: true });
  };

  test('4277 D3 kişi: fire kişisi fire\'in makinesindeki ve en son okunan durum satırından (Z1, Z2); pasif kişiye eşliyse yazılmaz (Z21, k7)', async () => {
    await fireEsle('ORN Kisi D3', 'hurda');
    const baska = await kisiEkle('sdu-op4', 'ORN-OP4');
    // Z1: aynı iş emri no'su başka makinede, başka kullanıcıyla, daha büyük kimlikle (makine süzgeci kalkarsa o seçilir).
    const k1 = await kur();
    await baslat(k1);
    await oku([satir(k1, 9431, 0), satir(k1, 9432, 0, { MACHINE_CODE: 'ORN-YABANCI', ...acanAlanlari('ORN-OP4') })]);
    await fireOku([fireSatiri(k1, 9531, 'ORN Kisi D3', 1)]);
    assert.deepEqual((await hurdalar(k1)).map((x) => [x.adet, x.kisi_id]), [[1, operatorId]], 'fire\'in makinesinin satırı');
    assert.equal((await fireKuyrugu(9531))[0]?.kisi_kaynagi, '9431');
    // Z2: aynı iş emri ve makinede iki durum satırı; sonra okunan (küçük kimlikli) satırın kişisi.
    const k2 = await kur();
    await baslat(k2);
    await oku([satir(k2, 9442, 0, { ...acanAlanlari('ORN-OP4') })]);
    await oku([satir(k2, 9441, 0)]);
    await fireOku([fireSatiri(k2, 9541, 'ORN Kisi D3', 1)]);
    assert.deepEqual((await hurdalar(k2)).map((x) => [x.adet, x.kisi_id]), [[1, operatorId]], 'en son okunan durum satırı');
    assert.notEqual(baska, operatorId);
    // Z21: durum satırının kullanıcısı pasif kişiye eşli: fire yazılmaz, kişi eşlemesi bekler.
    await kisiEkle('sdu-pasif5', 'ORN-OP5', false);
    const k3 = await kur();
    await baslat(k3);
    await oku([satir(k3, 9451, 0, { ...acanAlanlari('ORN-OP5') })]);
    await fireOku([fireSatiri(k3, 9551, 'ORN Kisi D3', 2)]);
    assert.equal((await hurdalar(k3)).length, 0, 'pasif kişi adına fire yazılmaz');
    assert.deepEqual((await fireKuyrugu(9551)).map((x) => [x.durum, x.bekleme]), [['bekliyor', 'kisi-eslenmedi']]);
  });

  test('4277 D3 tetik: öneri onayıyla (Z9b) ve CORE\'a aktarmayla (Z9c) eşlenen fire hemen yazılır', async () => {
    // Z9b: SmartES fire adıyla aynı adlı CORE hata nedeni öneri olur; öneri onaylanınca bekleyen fire Hatalı parça olarak yazılır.
    await sahip().sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-D3Z9B', 'ORN Oneri Z9b', 990)");
    const k1 = await kur();
    await baslat(k1);
    await oku([satir(k1, 9461, 0)]);
    await fireOku([fireSatiri(k1, 9561, 'ORN Oneri Z9b', 2)]);
    assert.deepEqual((await fireKuyrugu(9561)).map((x) => [x.durum, x.bekleme]), [['bekliyor', 'fire-eslenmedi']]);
    await fireListesiOku([{ ID: '9861', NAME: 'ORN Oneri Z9b' }]);
    const g = (await istek('GET', '/smartes/gelen-adlar?tur=fire')).json() as { satirlar: { anahtar: string; ad: string; oneri: { id: number } | null }[] };
    const onerili = g.satirlar.find((x) => x.ad === 'ORN Oneri Z9b');
    assert.ok(onerili?.oneri, 'aynı adlı neden öneri olur');
    const onay = await istek('POST', '/smartes/gelen-adlar/onerileri-onayla', { tur: 'fire', satirlar: [{ anahtar: onerili.anahtar, nedenId: onerili.oneri.id }] });
    assert.equal(onay.statusCode, 200, onay.body);
    assert.equal(await hatalilar(k1), 2, 'öneri onayı fireyi hemen yazar');
    assert.equal((await fireKuyrugu(9561))[0]?.durum, 'yazildi');
    // Z9c: CORE'a aktarma yeni neden ekleyip eşler; bekleyen fire hemen yazılır.
    const k2 = await kur();
    await baslat(k2);
    await oku([satir(k2, 9471, 0)]);
    await fireOku([fireSatiri(k2, 9571, 'ORN Aktar Z9c', 3)]);
    assert.deepEqual((await fireKuyrugu(9571)).map((x) => [x.durum, x.bekleme]), [['bekliyor', 'fire-eslenmedi']]);
    await fireListesiOku([{ ID: '9871', NAME: 'ORN Aktar Z9c' }]);
    const aktar = await istek('POST', '/smartes/gelen-adlar/aktar', { tur: 'fire' });
    assert.equal(aktar.statusCode, 200, aktar.body);
    assert.equal(await hatalilar(k2), 3, 'aktarma fireyi hemen yazar');
    assert.equal((await fireKuyrugu(9571))[0]?.durum, 'yazildi');
  });

  test('4277 D3 sıra: aynı red kaydında açık fark sonrakini bekletir (Z14); eşleme gelince arka arkaya farklar aynı turda yazılır (Z15)', async () => {
    await fireEsle('ORN Sira Z14', 'hurda');
    const k1 = await kur();
    await baslat(k1);
    await oku([satir(k1, 9481, 0)]);
    await fireOku([fireSatiri(k1, 9581, 'ORN Sira Z14', 2)]);
    await fireOku([fireSatiri(k1, 9581, 'ORN Sira Z14', 1)]);
    await fireOku([fireSatiri(k1, 9581, 'ORN Sira Z14', 3)]);
    const [, eksi, arka] = await fireKuyrugu(9581);
    assert.deepEqual([eksi?.adet, eksi?.durum, eksi?.hata], [-1, 'hata', ONAY_ILETILERI.eksiFire]);
    assert.deepEqual([arka?.adet, arka?.durum], [2, 'bekliyor'], 'önceki fark yazılmadan sonraki denenmez');
    assert.deepEqual((await hurdalar(k1)).map((x) => x.adet), [2]);
    await vt().tx((db) => sayimlariYaz(db, new Date(simdi), { yeniden: true }));
    assert.deepEqual((await hurdalar(k1)).map((x) => x.adet), [2], 'yeniden denemede de sıra korunur');
    // Z15: eşlenmemiş fire iki fark biriktirir; eşleme gelince ikisi aynı istekte yazılır.
    const k2 = await kur();
    await baslat(k2);
    await oku([satir(k2, 9491, 0)]);
    await fireOku([fireSatiri(k2, 9591, 'ORN Sira Z15', 2)]);
    await fireOku([fireSatiri(k2, 9591, 'ORN Sira Z15', 3)]);
    assert.deepEqual((await fireKuyrugu(9591)).map((x) => [x.adet, x.durum]), [[2, 'bekliyor'], [1, 'bekliyor']]);
    const esle = await istek('POST', '/smartes/gelen-adlar/esle', { tur: 'fire', anahtar: 'ad:ORN Sira Z15', nedenId: await hurdaNedeni(), sonuc: 'hurda', surum: null });
    assert.equal(esle.statusCode, 200, esle.body);
    assert.deepEqual((await hurdalar(k2)).map((x) => x.adet), [2, 1]);
    assert.deepEqual((await fireKuyrugu(9591)).map((x) => x.durum), ['yazildi', 'yazildi']);
  });

  test('4277 D3: Onayla kipinde fire kendiliğinden yazılmaz, onay bekler', async () => {
    await ayar('smartes.sayim-yazimi', 'onayla');
    try {
      const k = await kur();
      await baslat(k);
      await oku([satir(k, 9421, 0)]);
      await fireOku([fireSatiri(k, 9521, 'ORN Kirik D3', 1)]);
      assert.deepEqual((await fireKuyrugu(9521)).map((x) => [x.tur, x.durum, x.dogrudan, x.bekleme]), [['hurda', 'bekliyor', false, null]]);
      assert.equal(((await istek('GET', '/smartes/adet-onaylari?gorunum=yazilamayan')).json() as { kip: string }).kip, 'onayla');
      assert.equal((await hurdalar(k)).length, 0);
      // Z10a: yalnız REJECT_NAME taşıyan red satırının kuyruk türü eşlemenin türüdür.
      await fireOku([fireSatiri(k, 9522, 'ORN Fazla D3', 1)]);
      assert.deepEqual((await fireKuyrugu(9522)).map((x) => [x.tur, x.durum, x.bekleme]), [['sayim-duzeltme', 'bekliyor', null]]);
    } finally {
      await ayar('smartes.sayim-yazimi', 'dogrudan');
    }
  });

  /* ---------------- 4676: SmartES kullanıcısı (LOG_USER) ve yedek kişi ---------------- */

  const izler = (smartesId: number) => vt().sorgu<{ durum: string; bekleme: string | null; kod: string | null; ad: string | null; yedek: boolean; elle: boolean; kisi: number | null }>(
    `SELECT durum, bekleme, smartes_kullanici AS kod, smartes_kullanici_adi AS ad, yedek_kisi AS yedek, elle_giris AS elle, karar_veren_kisi_id AS kisi
       FROM smartes_adet_onayi WHERE smartes_id = $1 ORDER BY id`, [smartesId]);
  const hareketler4676 = (smartesId: number) => vt().sorgu<{ tur: string; durum: string; kisi: number | null; ad: string | null; yedek: boolean; adim: number | null }>(
    `SELECT tur, durum, kisi_id AS kisi, smartes_kullanici_adi AS ad, yedek_kisi AS yedek, is_emri_id AS adim FROM smartes_hareket WHERE smartes_id = $1 ORDER BY sira`, [smartesId]);
  const yedekAyari = (kisiId: number | null, c = yonetici) => istek('POST', '/ayarlar/smartes.eslenmemis-kisi/degistir', { deger: kisiId }, c);
  async function yedekle<T>(is: (yedekId: number) => Promise<T>): Promise<T> {
    const yedekId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yedek', kullaniciAdi: `sdu-yedek${String((sayac += 1))}`, parola: PAROLA }));
    assert.equal((await yedekAyari(yedekId)).statusCode, 200);
    try {
      return await is(yedekId);
    } finally {
      assert.equal((await yedekAyari(null)).statusCode, 200);
    }
  }
  const AKTIF = { ACTIVITY: '1' };
  const BITTI = { ACTIVITY: '1', ISDONE: 'true' };

  test('4676 kabul 1, 2: LOG_USER numarası UsersList koduyla kişiye çevrilir; eşli kişi yoksa bekler ve listede SmartES adı görünür', async () => {
    const k = await kur();
    await baslat(k);
    assert.match(satir(k, 1, 1)['LOG_USER'] ?? '', /^\d+$/, 'satırda kod değil numara gelir');
    await oku([satir(k, 9601, 6, acanAlanlari('ORN-OP1', 'ORN Usta Bir'))]);
    assert.deepEqual((await sayimlar(k)).map((x) => [x.adet, x.kisi_id]), [[6, operatorId]]);
    assert.deepEqual(await izler(9601), [{ durum: 'yazildi', bekleme: null, kod: 'ORN-OP1', ad: 'ORN Usta Bir', yedek: false, elle: false, kisi: operatorId }]);
    await oku([satir(k, 9602, 2, acanAlanlari('ORN-ESSIZ', 'ORN Usta Yok'))]);
    assert.deepEqual((await izler(9602)).map((x) => [x.durum, x.bekleme]), [['bekliyor', 'kisi-eslenmedi']]);
    const liste = (await istek('GET', '/smartes/adet-onaylari?gorunum=yazilamayan')).json() as { satirlar: { smartesId: number; smartesKullanici: string | null }[] };
    assert.equal(liste.satirlar.find((x) => x.smartesId === 9602)?.smartesKullanici, 'ORN Usta Yok');
    assert.equal(await toplam(k), 6);
    // UsersList'te olmayan numara da kişisizdir; numara görünür.
    await oku([satir(k, 9603, 1, { LOG_USER: '999999', LOG_USER_NAME: '' })]);
    assert.deepEqual((await izler(9603)).map((x) => [x.bekleme, x.kod, x.ad]), [['kisi-eslenmedi', null, 'Kullanıcı no 999999']]);
  });

  test('4676 kabul 3: tamamlayan (LOG_COMPLETED_USER) açandan farklıysa sayım ve hareket tamamlayanındır', async () => {
    const tamamlayan = await kisiEkle('sdu-tamam', 'ORN-TAMAM');
    const k = await kur();
    await oku([satir(k, 9611, 4, { ...BITTI, END_DATETIME: gun(-0.1), ...acanAlanlari('ORN-OP1'), ...tamamlayanAlanlari('ORN-TAMAM') })]);
    assert.deepEqual((await sayimlar(k)).map((x) => [x.adet, x.kisi_id]), [[4, tamamlayan]]);
    assert.equal((await hareketler4676(9611))[0]?.kisi, tamamlayan);
  });

  test('4676: 200 karakterden uzun SmartES adı kaydı durdurmaz; sayım ve hareket yazılır, ad 200 karaktere kısalır', async () => {
    const k = await kur();
    const uzun = 'O'.repeat(201);
    await oku([satir(k, 9615, 4, { ...BITTI, END_DATETIME: gun(-0.1), ...acanAlanlari('ORN-OP1'), ...tamamlayanAlanlari('ORN-OP1', uzun) })]);
    assert.deepEqual((await sayimlar(k)).map((x) => [x.adet, x.kisi_id]), [[4, operatorId]]);
    assert.deepEqual((await izler(9615)).map((x) => [x.durum, x.ad]), [['yazildi', uzun.slice(0, 200)]]);
    // Adımın ilk parçası karar beklediği için "bitir" bekler; adı yine kısalmış yazılır.
    assert.deepEqual((await hareketler4676(9615)).map((x) => [x.tur, x.durum, x.ad]), [['baslat', 'yazildi', uzun.slice(0, 200)], ['bitir', 'hata', uzun.slice(0, 200)]]);
    const bitir = await vt().tek<{ hata: string }>("SELECT hata FROM smartes_hareket WHERE smartes_id = 9615 AND tur = 'bitir'");
    assert.match(bitir?.hata ?? '', /ilk parça kararı bekliyor/);
  });

  test('4676 kabul 4, 5: kart öncesi satır (kullanıcı kodu boş) ham satırdan yorumlanır, ilk turda eşli kişiyle bir kez yazılır; başla, sayım aynı turda', async () => {
    const k = await kur();
    const ham = satir(k, 9621, 7, { ...AKTIF, ...acanAlanlari('ORN-OP1', 'ORN Usta Bir') });
    await kullanicilariYaz();
    // Kart öncesi okuma: kullanıcı alanı tanınmadığı için kod ve ad boş; sayım iki gündür, hareket baştan beri bekler, son deneme bir dakika önce.
    const eski = new Date(simdi - 48 * 3_600_000);
    await sahip().sorgu(
      `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, makine_kodu, saglam, baslangic, ham, ilk_okuma, son_okuma)
       VALUES (9621, $1, $2, 7, $3, $4, $5, $5)`, [k.no, k.makineKodu, `${ham['START_DATETIME'] ?? ''}Z`, JSON.stringify(ham), eski]);
    await sahip().sorgu(
      `INSERT INTO smartes_adet_onayi (smartes_id, tur, adet, duzeltme, olusma, dogrudan, durum, bekleme, deneme_zamani, deneme_sayisi)
       VALUES (9621, 'saglam', 7, false, $1, true, 'bekliyor', 'kisi-eslenmedi', $2, 500)`, [eski, new Date(simdi + 4 * 60_000)]);
    await sahip().sorgu("INSERT INTO smartes_hareket (smartes_id, sira, tur, an, durum, olusma) VALUES (9621, 1, 'baslat', $1, 'kisi-bekliyor', $1)", [`${ham['START_DATETIME'] ?? ''}Z`]);
    await oku([]);
    assert.deepEqual((await sayimlar(k)).map((x) => [x.adet, x.kisi_id]), [[7, operatorId]]);
    assert.deepEqual((await izler(9621)).map((x) => [x.durum, x.kod, x.ad, x.yedek]), [['yazildi', 'ORN-OP1', 'ORN Usta Bir', false]]);
    assert.deepEqual(await hareketler4676(9621), [{ tur: 'baslat', durum: 'yazildi', kisi: operatorId, ad: 'ORN Usta Bir', yedek: false, adim: k.adimId }]);
    // Aynı turda iki deneme ve sonraki okuma ikinci kez yazmaz (Risk k4).
    const iki = await Promise.all([1, 2].map(() => vt().tx((db) => sayimlariYaz(db, new Date(simdi), { yeniden: true }))));
    assert.equal(iki.reduce((t, x) => t + x.yazilan, 0), 0);
    await oku([ham]);
    assert.equal(await toplam(k), 7);
  });

  test('4676 kabul 4: adım zaten çalışırken (yazılacak hareket yok) kart öncesi satır saatlik beklemeye girmeden ilk turda yazılır; adı okunmuş satır bekler', async () => {
    const k = await kur();
    await baslat(k);
    await kullanicilariYaz();
    const eski = new Date(simdi - 48 * 3_600_000);
    const eskiSatir = async (id: number, ad: string | null) => {
      const ham = satir(k, id, 4, { ...AKTIF, ...acanAlanlari('ORN-OP1', 'ORN Usta Bir') });
      await sahip().sorgu(
        `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, makine_kodu, saglam, baslangic, ham, ilk_okuma, son_okuma)
         VALUES ($1, $2, $3, 4, $4, $5, $6, $6)`, [id, k.no, k.makineKodu, `${ham['START_DATETIME'] ?? ''}Z`, JSON.stringify(ham), eski]);
      await sahip().sorgu(
        `INSERT INTO smartes_adet_onayi (smartes_id, tur, adet, duzeltme, olusma, dogrudan, durum, bekleme, deneme_zamani, deneme_sayisi, smartes_kullanici_adi)
         VALUES ($1, 'saglam', 4, false, $2, true, 'bekliyor', 'kisi-eslenmedi', $3, 500, $4)`, [id, eski, new Date(simdi - 60_000), ad]);
    };
    await eskiSatir(9625, null);
    await eskiSatir(9626, 'ORN Usta Bir');
    await vt().tx((db) => sayimlariYaz(db, new Date(simdi)));
    assert.deepEqual([(await izler(9625)).map((x) => x.durum), (await izler(9626)).map((x) => x.durum)], [['yazildi'], ['bekliyor']]);
    assert.deepEqual((await sayimlar(k)).map((x) => [x.adet, x.kisi_id]), [[4, operatorId]]);
    await vt().tx((db) => sayimlariYaz(db, new Date(simdi), { yeniden: true }));
    assert.equal(await toplam(k), 8, '"Yeniden dene" beklemeden yazar');
  });

  test('4676 Risk k4: bekleyen eski satırı aynı anda iki tur yazmaya kalkarsa tek sayım oluşur; yazılmış satırın kişisi eşleme değişince değişmez', async () => {
    const k = await kur();
    await baslat(k);
    await oku([satir(k, 9631, 5, acanAlanlari('ORN-IKI', 'ORN Usta Iki'))]);
    await sahip().sorgu('UPDATE smartes_adet_onayi SET smartes_kullanici = NULL, smartes_kullanici_adi = NULL WHERE smartes_id = 9631');
    const ilk = await kisiEkle('sdu-iki', 'ORN-IKI');
    const iki = await Promise.all([1, 2].map(() => vt().tx((db) => sayimlariYaz(db, new Date(simdi), { yeniden: true }))));
    assert.equal(iki.reduce((t, x) => t + x.yazilan, 0), 1);
    assert.deepEqual((await sayimlar(k)).map((x) => [x.adet, x.kisi_id]), [[5, ilk]]);
    await sahip().sorgu("DELETE FROM smartes_esleme WHERE tur = 'kullanici' AND smartes_kod = 'ORN-IKI'");
    await kisiEkle('sdu-iki-b', 'ORN-IKI');
    await vt().tx((db) => sayimlariYaz(db, new Date(simdi), { yeniden: true }));
    assert.deepEqual((await sayimlar(k)).map((x) => [x.adet, x.kisi_id]), [[5, ilk]]);
  });

  test('4676 kabul 7: ayardaki kişi varken eşlenmemiş, alansız ve pasif kişili satır onunla yazılır, ad kayıtta kalır; sonradan eşleme yazılmışı değiştirmez', async () => {
    await kisiEkle('sdu-pasif7', 'ORN-PASIF7', false);
    const k = await kur();
    const eslesmeyen = satir(k, 9641, 3, { ...AKTIF, ...acanAlanlari('ORN-YEDEKLI', 'ORN Usta Yedi') });
    await oku([eslesmeyen]);
    assert.equal(await toplam(k), 0, 'ayar boşken bekler');
    assert.deepEqual((await hareketler4676(9641)).map((x) => x.durum), ['kisi-bekliyor']);
    await yedekle(async (yedekId) => {
      await oku([eslesmeyen]);
      assert.deepEqual((await sayimlar(k)).map((x) => [x.adet, x.kisi_id]), [[3, yedekId]]);
      assert.deepEqual(await izler(9641), [{ durum: 'yazildi', bekleme: null, kod: 'ORN-YEDEKLI', ad: 'ORN Usta Yedi', yedek: true, elle: false, kisi: yedekId }]);
      assert.deepEqual(await hareketler4676(9641), [{ tur: 'baslat', durum: 'yazildi', kisi: yedekId, ad: 'ORN Usta Yedi', yedek: true, adim: k.adimId }]);
      // Satırda kullanıcı hiç yok ve eşli kişi pasif: ikisi de ayardaki kişiyle.
      await oku([satir(k, 9642, 1, { LOG_USER: '0', LOG_USER_NAME: '' }), satir(k, 9643, 2, acanAlanlari('ORN-PASIF7'))]);
      assert.deepEqual((await izler(9642)).map((x) => [x.durum, x.kod, x.ad, x.yedek]), [['yazildi', null, null, true]]);
      assert.deepEqual((await izler(9643)).map((x) => [x.durum, x.kod, x.yedek, x.kisi]), [['yazildi', 'ORN-PASIF7', true, yedekId]]);
      // Eşli etkin kişi ayardan önce gelir.
      await oku([satir(k, 9644, 1)]);
      assert.deepEqual((await izler(9644)).map((x) => [x.yedek, x.kisi]), [[false, operatorId]]);
      const once = await sayimlar(k);
      await kisiEkle('sdu-yedekli', 'ORN-YEDEKLI');
      await vt().tx((db) => sayimlariYaz(db, new Date(simdi), { yeniden: true }));
      assert.deepEqual(await sayimlar(k), once, 'yazılmış kayıt değişmez');
    });
    await oku([satir(k, 9645, 1, acanAlanlari('ORN-YINE-YOK'))]);
    assert.deepEqual((await izler(9645)).map((x) => [x.durum, x.bekleme]), [['bekliyor', 'kisi-eslenmedi']], 'ayar boşalınca yeniden bekler');
  });

  test('4676 kabul 7: ayardaki kişi sonradan pasifleşirse yazılmaz; fire de ayardaki kişiyle, hatalı parça SmartES adıyla yazılır', async () => {
    await ayar('smartes.kalite-ambar-okumasi', true);
    await fireEsle('ORN Kirik Yedek', 'hurda');
    await fireEsle('ORN Rework Yedek', 'hatali');
    await yedekle(async (yedekId) => {
      const k = await kur();
      await baslat(k);
      await oku([satir(k, 9651, 10, acanAlanlari('ORN-FIRECI', 'ORN Usta Fire'))]);
      await fireOku([fireSatiri(k, 9751, 'ORN Kirik Yedek', 2), fireSatiri(k, 9752, 'ORN Rework Yedek', 1)]);
      assert.deepEqual((await hurdalar(k)).map((x) => [x.adet, x.kisi_id]), [[2, yedekId]]);
      assert.deepEqual(await sahip().sorgu('SELECT aciklama FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [k.emirId]), [{ aciklama: 'SmartES kullanıcısı: ORN Usta Fire (kişi bulunamadı)' }]);
      await sahip().sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [yedekId]);
      await oku([satir(k, 9652, 1, acanAlanlari('ORN-FIRECI', 'ORN Usta Fire'))]);
      assert.deepEqual((await izler(9652)).map((x) => [x.durum, x.bekleme]), [['bekliyor', 'kisi-eslenmedi']]);
    });
  });

  test('4676 kabul 8 (Risk k5): ayarı yalnız ayar yetkisi olan değiştirir; pasif ya da olmayan kişi reddedilir ve yazma geri alınır', async () => {
    const deger = async () => ((await istek('GET', '/ayarlar')).json() as { ayarlar: { anahtar: string; deger: unknown }[] }).ayarlar.find((x) => x.anahtar === 'smartes.eslenmemis-kisi')?.deger;
    const smartesci = (await rolluKisi('sdu-smartesci', ['sayfa.smartes', 'smartes.esleme-yaz', 'smartes.adet-onayla'])).cerez;
    assert.equal((await yedekAyari(operatorId, smartesci)).statusCode, 403);
    assert.equal(await deger(), null);
    assert.equal((await yedekAyari(operatorId)).statusCode, 200);
    assert.equal(await deger(), operatorId);
    const pasif = await kisiEkle('sdu-pasif8', 'ORN-PASIF8', false);
    for (const kotu of [pasif, 2_000_000_000]) {
      const r = await yedekAyari(kotu);
      assert.equal(r.statusCode, 400, r.body);
      assert.match(r.body, /Etkin bir kişi seçin/);
      assert.equal(await deger(), operatorId, 'reddedilen değer kalmaz');
    }
    assert.equal((await yedekAyari(null)).statusCode, 200);
    assert.equal(await deger(), null);
  });

  test('4676 Risk k1: beklerken elle sayım girilmişse beklemiş sayım yine yazılır, "elle girişle çakışabilir" listesine düşer; elle girişi olmayan düşmez', async () => {
    const cakisan = async () => (await vt().tx((db) => adetOnaylari(db, { gorunum: 'cakisan', sayfa: 1, sayfaBoyu: 200 }, new Date(simdi)))).satirlar.map((x) => x.smartesId);
    const k = await kur();
    const temiz = await kur();
    await baslat(k);
    await baslat(temiz);
    await oku([satir(k, 9661, 10, acanAlanlari('ORN-GEC')), satir(temiz, 9662, 4, acanAlanlari('ORN-GEC'))]);
    await sahip().sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, zaman, is_emri_id, kaynak)
       SELECT $1, $2, istasyon_id, 'saglam', 10, $3, id, 'elle' FROM uretim_emirleri_is_emri WHERE id = $4`, [k.emirId, yoneticiId, new Date(simdi + 60_000), k.adimId]);
    simdi += 10 * 60_000;
    await kisiEkle('sdu-gec', 'ORN-GEC');
    await vt().tx((db) => sayimlariYaz(db, new Date(simdi), { yeniden: true }));
    assert.equal(await toplam(k), 20, 'ikisi de yazılır');
    assert.deepEqual([(await izler(9661))[0]?.elle, (await izler(9662))[0]?.elle], [true, false]);
    assert.deepEqual(await cakisan(), [9661]);
    // Okunduğu turda yazılan yeni fark beklememiştir; listeye düşmez.
    await oku([satir(k, 9661, 12, acanAlanlari('ORN-GEC'))]);
    assert.deepEqual((await izler(9661)).map((x) => [x.durum, x.elle]), [['yazildi', true], ['yazildi', false]]);
    simdi += 31 * 86_400_000;
    assert.deepEqual(await cakisan(), [], '30 günden eski çakışma listede kalmaz');
    simdi -= 31 * 86_400_000;
  });

  test('4676 göç kısıtları: yedek kişi ve elle giriş işareti yalnız yazılmış satırda; ad 200 karakteri geçmez', async () => {
    const ret = (sql: string, p: unknown[], kisit: string) => assert.rejects(sahip().sorgu(sql, p), (h: { constraint?: string }) => h.constraint === kisit, kisit);
    const onay = (alan: string) => `INSERT INTO smartes_adet_onayi (smartes_id, tur, adet, duzeltme, olusma, dogrudan, ${alan}) VALUES (9601, 'saglam', 1, false, now(), true, $1)`;
    await ret(onay('yedek_kisi'), [true], 'smartes_adet_onayi_yedek_kisi');
    await ret(onay('elle_giris'), [true], 'smartes_adet_onayi_elle_giris');
    await ret(onay('smartes_kullanici_adi'), ['x'.repeat(201)], 'smartes_adet_onayi_smartes_kullanici_adi');
    const hareket = (alan: string) => `INSERT INTO smartes_hareket (smartes_id, sira, tur, an, durum, olusma, ${alan}) VALUES (9601, 90, 'baslat', now(), 'bekliyor', now(), $1)`;
    await ret(hareket('yedek_kisi'), [true], 'smartes_hareket_yedek_kisi');
    await ret(hareket('is_emri_id'), [0], 'smartes_hareket_is_emri_id');
    await ret(hareket('smartes_kullanici_adi'), ['x'.repeat(201)], 'smartes_hareket_smartes_kullanici_adi');
  });

  describe('4874 aktarımın açılış anı', () => {
    const AYAR = 'smartes.sayim-aktarimi';
    const DK = 60_000;
    const damga = async () => (await vt().tek<{ acilis: Date | null }>('SELECT acilis FROM smartes_sayim_aktarimi'))!.acilis;
    const damgaYaz = (an: Date) => sahip().sorgu('UPDATE smartes_sayim_aktarimi SET acilis = $1', [an]);
    // Damga veritabanı saatiyle yazılır; ayar değişince o anın yazıldığı görülür, sonra senaryonun saatine taşınır.
    const ac = async () => {
      const once = Date.now();
      await ayar(AYAR, true);
      const an = (await damga())?.getTime() ?? 0;
      assert.ok(an >= once - 1000 && an <= Date.now() + 1000, String(await damga()));
      simdi += DK;
      await damgaYaz(new Date(simdi));
    };
    const kapat = async () => { await ayar(AYAR, false); assert.equal(await damga(), null); };
    const bas = (an: number, ek: Record<string, string> = {}) => ({ ACTIVITY: '1', START_DATETIME: smartesTarihi(new Date(an)), ...ek });
    const hareketler = async (id: number) => (await vt().sorgu<{ x: string }>("SELECT tur || ':' || durum AS x FROM smartes_hareket WHERE smartes_id = $1 ORDER BY sira", [id])).map((h) => h.x);
    const elle = (k: Kurulum, adet: number, tur = 'saglam') => sahip().sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, zaman, is_emri_id, kaynak, hurda_nedeni_id)
       SELECT $1, $2, istasyon_id, $5, $3, $4, id, 'terminal', CASE WHEN $5 = 'hurda' THEN (SELECT min(id) FROM hurda_nedeni) END FROM uretim_emirleri_is_emri WHERE id = $6`, [k.emirId, yoneticiId, adet, new Date(simdi), tur, k.adimId]);
    after(async () => { await ayar(AYAR, true); });

    test('açılıştan sonra, ilk okumadan önce başlayan satırın adedi bir kez yazılır; tam o anda başlayan girer, bir saniye öncesi girmez', async () => {
      const [yeni, sinirda, eski] = [await kur(), await kur(), await kur()];
      await kapat();
      await ac();
      const a = simdi;
      for (let i = 0; i < 2; i++) await oku([satir(yeni, 9701, 9, bas(a + DK)), satir(sinirda, 9702, 3, bas(a)), satir(eski, 9703, 4, bas(a - 1000))]);
      assert.deepEqual([await toplam(yeni), await toplam(sinirda), await toplam(eski)], [9, 3, 0]);
      assert.deepEqual([await hareketler(9701), await hareketler(9703), await kuyruk(9703)], [['baslat:yazildi'], [], []]);
    });

    test('damgayı yalnız ayarın gerçekten değişmesi yazar; aynı değer, başka ayar, okuma ve geri alınan değişiklik yazmaz', async () => {
      const k = await kur();
      const an = new Date(simdi - 60 * DK);
      await damgaYaz(an);
      await ayar(AYAR, true);
      await ayar('smartes.sayim-yazimi', 'onayla');
      await ayar('smartes.sayim-yazimi', 'dogrudan');
      await oku([satir(k, 9704, 2, bas(simdi))]);
      await vt().tx((db) => acikIsMakineleri(db, k.adimId, new Date(simdi).toISOString()));
      await vt().tx((db) => adimSmartesCalismalari(db, [k.adimId], new Date(simdi)));
      const birak = ayarDegistiDinle(() => Promise.reject(new Error('ORN ret')));
      try { assert.notEqual((await istek('POST', `/ayarlar/${AYAR}/degistir`, { deger: false })).statusCode, 200); } finally { birak(); }
      assert.equal((await damga())?.getTime(), an.getTime());
      await kapat();
      await oku([satir(k, 9704, 2, bas(simdi))]);
      assert.equal(await damga(), null);
      await ac();
    });

    test('ayar kaydedilirken başlayan okuma turu kaydı bekler ve damgayı silmez', async () => {
      const k = await kur();
      await kapat();
      let yazilan: Date | null = null;
      let tur: Promise<unknown> = Promise.resolve();
      await vt().tx(async (db) => {
        await modulAyariDegistir(db, yoneticiId, AYAR, true, false, { modul: 'smartes', yol: '/ornek', yetki: 'ayarlar.yaz' });
        yazilan = (await db.tek<{ acilis: Date }>('SELECT acilis FROM smartes_sayim_aktarimi'))!.acilis;
        // Aktarım sırası (4916) ayar kaydının tuttuğu satırdadır: tur kaydın bitmesini bekler, kilitlenmez.
        const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
        tur = oku([satir(k, 9705, 1, bas(simdi))]);
        tur.catch(() => undefined);
        const son = Date.now() + 4000;
        while ((await sahip().sorgu('SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid])).length === 0) {
          assert.ok(Date.now() < son, 'tur sırayı beklemedi');
          await bekle(15);
        }
      });
      await tur;
      assert.ok(yazilan !== null);
      assert.deepEqual(await damga(), yazilan);
    });

    test('ayar açık ama damga boşsa ayarın son değişme anı geçer; aktarım sessizce durmaz', async () => {
      const k = await kur();
      await sahip().sorgu('UPDATE smartes_sayim_aktarimi SET acilis = NULL');
      await sahip().sorgu('UPDATE ayar SET guncelleme = $2 WHERE anahtar = $1', [AYAR, new Date(simdi)]);
      const a = simdi;
      await oku([satir(k, 9706, 7, bas(a + DK)), satir(k, 9707, 5, bas(a - DK))]);
      assert.deepEqual([await toplam(k), await kuyruk(9707)], [7, []]);
      await damgaYaz(new Date(simdi));
    });

    for (const okundu of [false, true]) {
      const durum = okundu ? 'kapalıyken okunup' : 'arada okuma olmadan';
      const id = okundu ? 9720 : 9710;

      test(`${durum} yeniden açılınca kapalıyken başlamış satır girmez, açıkken başlamış satırın kalan adedi ve bitişi yazılır`, async () => {
        const [suren, arada] = [await kur(), await kur()];
        const a = simdi;
        await oku([satir(suren, id, 10, bas(a))]);
        await kapat();
        const b = simdi + DK;
        if (okundu) await oku([satir(suren, id, 12, bas(a)), satir(arada, id + 1, 4, bas(b))]);
        else simdi += 5 * DK;
        await ac();
        await oku([satir(suren, id, 15, bas(a)), satir(arada, id + 1, 6, bas(b))]);
        const bitis = simdi + DK;
        await oku([satir(suren, id, 50, bas(a, { END_DATETIME: smartesTarihi(new Date(bitis)) })), satir(arada, id + 1, 8, bas(b))]);
        assert.deepEqual([await toplam(suren), await toplam(arada), await kuyruk(id + 1)], [50, 0, []]);
        assert.ok((await hareketler(id)).some((h) => h.startsWith('bitir')), String(await hareketler(id)));
      });
    }

    test('kapalıyken terminalden adet girildiyse sonraki fark karara düşer; "terminalde sayıldı" toplamı artırmaz, sonrakiler yazılır', async () => {
      const k = await kur();
      const a = simdi;
      await oku([satir(k, 9730, 10, bas(a))]);
      await kapat();
      simdi += DK;
      await elle(k, 5);
      await ac();
      await oku([satir(k, 9730, 15, bas(a))]);
      const son = (await kuyruk(9730)).at(-1)!;
      assert.deepEqual([await toplam(k), son.adet, son.durum, son.bekleme], [15, 5, 'bekliyor', 'terminal-isi']);
      const liste = ((await istek('GET', '/smartes/adet-onaylari?gorunum=bekliyor')).json() as { satirlar: { id: number; emirNo: string; opNo: number; terminalIsi: unknown }[] }).satirlar.find((x) => x.id === son.id)!;
      assert.deepEqual(liste.terminalIsi, { emirNo: liste.emirNo, opNo: liste.opNo });
      assert.equal((await istek('POST', '/smartes/adet-onaylari/reddet', { idler: [son.id], neden: 'Terminalde sayıldı' })).statusCode, 200);
      await oku([satir(k, 9730, 17, bas(a))]);
      assert.equal(await toplam(k), 17);
    });

    test('kapalıyken terminalden adet girildiyse, açılıştan sonraki ilk okumalarda fark sıfır olsa da geç gelen SmartES adedi karara düşer', async () => {
      const k = await kur();
      const a = simdi;
      await oku([satir(k, 9735, 10, bas(a))]);
      await kapat();
      simdi += DK;
      await elle(k, 5);
      await ac();
      await oku([satir(k, 9735, 10, bas(a))]);
      await oku([satir(k, 9735, 10, bas(a))]);
      await oku([satir(k, 9735, 15, bas(a))]);
      const son = (await kuyruk(9735)).at(-1)!;
      assert.deepEqual([await toplam(k), son.adet, son.durum, son.bekleme], [15, 5, 'bekliyor', 'terminal-isi']);
      await oku([satir(k, 9735, 18, bas(a))]);
      assert.equal(await toplam(k), 18);
    });

    test('kapatmadan önce kuyruğa girmiş fark yeniden açılınca elle onaylanabilir', async () => {
      const k = await kur();
      const a = simdi;
      await ayar('smartes.sayim-yazimi', 'onayla');
      try {
        await oku([satir(k, 9740, 4, bas(a))]);
        await kapat();
        simdi += 5 * DK;
        await ac();
        const [bekleyen] = await kuyruk(9740);
        assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [bekleyen!.id] })).json(), { islenen: 1, hatalar: [] });
        assert.equal(await toplam(k), 4);
      } finally { await ayar('smartes.sayim-yazimi', 'dogrudan'); }
    });

    test('hurda, ait olduğu satırın kararını izler: dışarıdaki satırın hurdası girmez, sürenin girer; kapalıyken terminalde girildiyse karara düşer', async () => {
      const [suren, disarida, terminalde] = [await kur(), await kur(), await kur()];
      const a = simdi;
      await oku([satir(suren, 9750, 10, bas(a)), satir(terminalde, 9752, 10, bas(a))]);
      await kapat();
      const b = simdi + DK;
      simdi += 2 * DK;
      const arada = simdi;
      await elle(terminalde, 1, 'hurda');
      await ac();
      await oku([satir(suren, 9750, 10, bas(a)), satir(disarida, 9751, 6, bas(b)), satir(terminalde, 9752, 10, bas(a))]);
      const red = (id: number, k: Kurulum, an: number): RedKaydi => ({
        smartesId: id, isEmriNo: k.no, istasyonKodu: null, makineKodu: k.makineKodu, stokNo: null, adet: 1, nedenKodu: null, neden: 'ORN fire', zaman: new Date(an), ham: {},
      });
      const al = (r: RedKaydi) => vt().tx(async (db) => { await redYaz(db, r, new Date(simdi)); return hurdaOnayinaAl(db, r, new Date(simdi), 'dogrudan'); });
      assert.deepEqual([await al(red(9760, suren, simdi)), await al(red(9761, disarida, simdi)), await al(red(9762, terminalde, arada + DK / 2))], [1, 0, 1]);
      const bekleme = async (id: number) => (await vt().tek<{ b: string | null }>('SELECT bekleme AS b FROM smartes_adet_onayi WHERE red_id = $1', [id]))?.b;
      assert.deepEqual([await bekleme(9760), await bekleme(9762)], ['fire-eslenmedi', 'terminal-isi']);
    });

    describe('4894 aktarım açılırken süren işler', () => {
      type Is = SurenIslerCevabi['satirlar'][number];
      const liste = () => vt().tx((db) => surenIsler(db, new Date(simdi)));
      const bul = async (id: number): Promise<Is | undefined> => (await liste()).satirlar.find((x) => x.smartesId === id);
      const listede = async (...idler: number[]) => { const l = new Set((await liste()).satirlar.map((x) => x.smartesId)); return idler.map((id) => l.has(id)); };
      const kaynak = async (k: Kurulum, kaynagi: string, an: number) => sahip().sorgu(
        'UPDATE istasyon SET sayim_kaynagi = $2, sayim_kaynagi_gecerlilik = $3 WHERE id = (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE id = $1)', [k.adimId, kaynagi, new Date(an)]);
      const bitti = (an: number, bitis: number, ek: Record<string, string> = {}) => bas(an, { END_DATETIME: smartesTarihi(new Date(bitis)), IS_FINISHED: '1', ...ek });

      test('açılıştan önce başlamış satır ilk okumada görünür, bitince "Bitti" kalır; sonra başlayan, önce biten, adetsiz biten ve kapalıyken olan görünmez', async () => {
        const [suren, sonra, once, bos] = [await kur(), await kur(), await kur(), await kur()];
        await kapat();
        const b = simdi + DK;
        const okunan = (ek: Record<string, string>[] = []) => [satir(suren, 9801, 10, bas(b)), satir(once, 9803, 6, bitti(b, b + DK)), ...ek];
        await oku(okunan());
        assert.deepEqual(await liste(), { toplam: 0, satirlar: [] });
        await elle(suren, 3);
        await ac();
        assert.deepEqual(await listede(9801), [false], 'açılıştan beri okunmamış satırın sürdüğü bilinmez');
        const a = simdi;
        await oku(okunan([satir(sonra, 9802, 3, bas(a + DK)), satir(bos, 9804, 0, bitti(b, a + DK))]));
        assert.deepEqual(await listede(9801, 9802, 9803, 9804), [true, false, false, false]);
        const s = (await bul(9801))!;
        const emirNo = (await vt().tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [suren.emirId]))!.no;
        assert.deepEqual([s.emirId, s.emirNo, s.opNo, s.isEmriNo, s.makineKodu, s.smartesSaglam, s.coredaGirilen, s.bitis], [suren.emirId, emirNo, 10, suren.no, suren.makineKodu, 10, null, null]);
        await elle(suren, 4, 'karar_bekliyor');
        assert.equal((await bul(9801))!.coredaGirilen, 4, 'sınırdan önce girilen katılmaz, kalite kararı bekleyen katılır');
        const bitis = simdi + DK;
        await oku([satir(suren, 9801, 12, bitti(b, bitis))]);
        assert.equal(new Date((await bul(9801))!.bitis!).getTime(), Math.floor(bitis / 1000) * 1000);
        await kapat();
        assert.deepEqual(await liste(), { toplam: 0, satirlar: [] });
        await ac();
        assert.deepEqual(await listede(9801), [false], 'yeniden açılışta sınır yenilenir');
      });

      test('kartın yolu: SmartES işi bitirilip yeniden başlatılır, aradaki adet Üretim girişinden yazılır; yeni satırla toplam bir kez sayılır', async () => {
        const k = await kur();
        await kapat();
        const b = simdi + DK;
        await oku([satir(k, 9811, 10, bas(b))]);
        await ac();
        await oku([satir(k, 9811, 18, bas(b))]);
        const c = simdi + DK;
        const eski = satir(k, 9811, 30, bitti(b, c));
        await oku([eski, satir(k, 9812, 5, bas(c))]);
        assert.deepEqual([await toplam(k), await listede(9811, 9812)], [5, [true, false]]);
        // Son operasyonun SmartES adedi karar bekler, tablodaki sağlamda görünmez; aradaki 20 parça sağlam toplam olarak yazılır.
        const elleGir = (onaylanan: unknown) => app.inject({
          method: 'POST', url: '/api/stok/uretim-girisi-tablosu/kaydet', headers: { cookie: yonetici, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
          payload: { onaylanan, operasyonlar: [{ isEmriId: k.adimId, saglam: { eski: 0, yeni: 20 }, telafi: 'kalici' }], operatorId, tarih: null, neden: 'ORN aradaki adet', hurdaNedeniId: null },
        });
        // Makine SmartES'ten üretir: ekran bunu engel olarak gösterir, kişi onaylayınca kayıt geçer.
        const { yeniEngeller } = ((await elleGir([])).json() as { ayrinti: { yeniEngeller: { metin: string }[] } }).ayrinti;
        assert.match(yeniEngeller[0]!.metin, /üretim SmartES’ten gelir/);
        const elleGiris = await elleGir(yeniEngeller);
        assert.equal(elleGiris.statusCode, 200, elleGiris.body);
        assert.deepEqual([await toplam(k), (await bul(9811))!.coredaGirilen], [25, 20]);
        await oku([eski, satir(k, 9812, 8, bas(c))]);
        assert.deepEqual([await toplam(k), (await bul(9811))!.coredaGirilen], [28, 20], 'SmartES’ten gelen adet girilene katılmaz');
      });

      test('karar iz değil geçerliliktir: SmartES’e yeniden geçen istasyonda izli satır da listededir; sınır satırın kendi sınırıdır', async () => {
        const [izli, gecen, onceBiten, terminal] = [await kur(), await kur(), await kur(), await kur()];
        const a = simdi;
        await oku([satir(izli, 9821, 10, bas(a))]);
        assert.deepEqual([await toplam(izli), await listede(9821)], [10, [false]]);
        const gecis = simdi + 10 * DK;
        const b = simdi + DK;
        for (const k of [izli, gecen, onceBiten]) await kaynak(k, 'smartes', gecis);
        await kaynak(terminal, 'terminal', gecis);
        simdi = gecis;
        await oku([satir(izli, 9821, 14, bas(a)), satir(gecen, 9822, 4, bas(b)), satir(onceBiten, 9823, 4, bitti(b, b + DK)), satir(terminal, 9824, 4, bas(b))]);
        assert.deepEqual([await toplam(izli), await listede(9821, 9822, 9823, 9824)], [10, [true, true, false, false]]);
      });

      test('Terminal + SmartES istasyonunda çalışmayı terminal başlattıysa satır yoktur; SmartES başlattıysa vardır', async () => {
        const [terminalin, smartesin] = [await kur(), await kur()];
        for (const k of [terminalin, smartesin]) { await baslat(k); await kaynak(k, 'ikisi', simdi + 2 * DK); }
        await sahip().sorgu(
          `INSERT INTO uretim_kaydi (emir_id, kisi_id, istasyon_id, olay, zaman, is_emri_id, baslatan_kaynak)
           SELECT emir_id, kisi_id, istasyon_id, olay, zaman + interval '1 second', is_emri_id, 'terminal' FROM uretim_kaydi WHERE is_emri_id = $1 AND olay = 'baslat'`, [terminalin.adimId]);
        const b = simdi;
        await oku([satir(terminalin, 9831, 4, bas(b)), satir(smartesin, 9832, 4, bas(b))]);
        assert.deepEqual(await listede(9831, 9832), [false, true]);
      });

      test('30 gün bitişten sayılır, bitiş anı yoksa son okumadan; süren iş kalır, liste 200 satırla sınırlıdır', async () => {
        const k = await kur();
        const gun1 = 86_400_000;
        const a = simdi;
        await damgaYaz(new Date(a));
        const ekle9 = (id: number, bitis: number | null, bitmis: boolean, okuma: number) => sahip().sorgu(
          `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, saglam, baslangic, bitis, bitti, ham, ilk_okuma, son_okuma) VALUES ($1, $2, 5, $3, $4, $5, '{}', $6, $6)`,
          [id, k.no, new Date(a - DK), bitis === null ? null : new Date(bitis), bitmis, new Date(okuma)]);
        simdi = a + 40 * gun1;
        await ekle9(9841, a + 31 * gun1, true, simdi);
        await ekle9(9842, a + 5 * gun1, true, simdi);
        await ekle9(9843, null, true, a + 5 * gun1);
        await ekle9(9844, null, true, a + 35 * gun1);
        await ekle9(9845, null, false, simdi);
        assert.deepEqual(await listede(9841, 9842, 9843, 9844, 9845), [true, false, false, true, true]);
        assert.equal((await bul(9844))!.bitis, new Date(a + 35 * gun1).toISOString());

        // Sorgu sayısı satırla büyümez.
        const say = () => vt().tx(async (db) => {
          let n = 0;
          const sayan = new Proxy(db, {
            get: (h, ad, al) => {
              const d = Reflect.get(h, ad, al) as unknown;
              return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
            },
          });
          const c = await surenIsler(sayan, new Date(simdi));
          return [n, c.toplam, c.satirlar.length] as const;
        });
        const [az, azToplam] = await say();
        for (let i = 0; i < 205; i++) await ekle9(9_900_000 + i, null, false, simdi);
        assert.deepEqual(await say(), [az, azToplam + 205, 200]);
        await sahip().sorgu('DELETE FROM smartes_is_emri_durumu WHERE smartes_id BETWEEN 9841 AND 9845 OR smartes_id >= 9900000');
        simdi = a;
      });

      test('liste ile sayım aynı karardan beslenir: her satırda sayimGecerliligi ile karşılaştırılır; makinesi eşlenmemiş karışık istasyon ve eşleşmeyen iş emri dahil', async () => {
        const [ana, karisik, eslesmez] = [await kur(), await kur(), await kur()];
        const b = simdi + DK;
        const g = simdi + 5 * DK;
        for (const k of [ana, karisik, eslesmez]) await kaynak(k, 'smartes', g);
        await sahip().sorgu(
          `INSERT INTO makine (kod, ad, istasyon_id, uretim_kaynagi, uretim_kaynagi_gecerlilik)
           SELECT 'ORN-KRS', 'Tezgah', istasyon_id, 'terminal', '2026-01-01' FROM uretim_emirleri_is_emri WHERE id = $1`, [karisik.adimId]);
        simdi = g;
        const istKodu = (await vt().tek<{ kod: string }>(
          "SELECT smartes_kod AS kod FROM smartes_esleme WHERE tur = 'istasyon' AND tmi_id = (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE id = $1)", [eslesmez.adimId]))!.kod;
        await oku([
          satir(ana, 9851, 4, bas(b)), satir(ana, 9852, 4, bas(g + DK)), satir(karisik, 9853, 4, bas(b, { MACHINE_CODE: 'ORN-ESLENMEMIS' })),
          satir(karisik, 9854, 4, bas(b)), satir({ ...eslesmez, no: 'ORN-IE-YOK' }, 9855, 4, bas(b, { WORKSTATION_CODE: istKodu })),
        ]);
        const l = await liste();
        assert.deepEqual(await listede(9851, 9852, 9853, 9854, 9855), [true, false, false, true, true]);
        const satirsiz = l.satirlar.find((x) => x.smartesId === 9855)!;
        assert.deepEqual([satirsiz.emirId, satirsiz.emirNo, satirsiz.isEmriNo, satirsiz.coredaGirilen], [null, null, 'ORN-IE-YOK', null]);
        const aynadaki = await vt().sorgu<{ smartesId: number; isEmriNo: string; istasyonKodu: string | null; makineKodu: string | null; baslangic: Date | null }>(
          `SELECT smartes_id::float8 AS "smartesId", is_emri_no AS "isEmriNo", istasyon_kodu AS "istasyonKodu", makine_kodu AS "makineKodu", baslangic FROM smartes_is_emri_durumu WHERE smartes_id = ANY($1)`,
          [[9851, 9852, 9853, 9854, 9855]]);
        const listedeki = new Set(l.satirlar.map((x) => x.smartesId));
        for (const k of aynadaki) {
          const sinir = await vt().tx((db) => sayimGecerliligi(db, k));
          assert.equal(listedeki.has(k.smartesId), sinir !== null && k.baslangic !== null && k.baslangic.getTime() < sinir.getTime(), String(k.smartesId));
        }
      });

      test('listeyi sayfayı gören okur; yetkisiz 403, oturumsuz 401', async () => {
        const yetkisiz = (await rolluKisi('sdu-yetkisiz', ['profil.goruntule'])).cerez;
        const kod = async (c: string) => (await istek('GET', '/smartes/suren-isler', undefined, c)).statusCode;
        assert.deepEqual([await kod(okuyucu), await kod(yetkisiz), await kod('')], [200, 403, 401]);
      });
    });
  });
});
