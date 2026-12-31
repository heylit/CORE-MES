import assert from 'node:assert/strict';
import { OPERATOR_UYARILARI } from '#paylasilan/sozlesme/operator-uyarilari.ts';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { isiBirKezCalistir, modulIsleriniKesfet } from '#cekirdek/zamanlayici.ts';
import type { EmirAyrintiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { baslatmaDenetle, emirBaslat, emirDevam, hataliKarariVer, hurdaSayimDinle, kaliteKarariDinle, kararSayaclari, kararliSayimiSonuclandir, saglamSayimDinle, uretimEmriAc, type BaslatmaKarti } from '../uretim-emirleri/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { PLANLAMA_ANAHTARI } from '../plan/disari.ts';
import { isler } from './isler.ts';
import { kmNumuneKurallari } from './km-numune-ceviri.ts';
import { belgeSil, belgeYaz, belgeler, ilkParcaIsteyenler, isEmirleriPaketIletisiGonder } from './servis.ts';
import { ALET_ONEKI, BITMIS_BITIR, KARTSIZ_GEREKCE_ALANI, PAKET_ADIM_SIRASI, ROTALI_EMIR_PAKETI, GIZLI_YANSIMA_TURLERI, gizliYansimaTuru, ISTEK_KILIT_BUTCESI_MS, KUYRUK_DEGISIKLIK_YOK, HAZIRLIK_DEGISIKLIK_YOK, SAYIM_BEKLIYOR_UYARISI, SAYIM_ERTELEME, TEK_MAKINE, ZATEN_CALISIYOR } from './kurallar.ts';
import { BEKLEYEN_EMIRLER_SQL, BEKLEYEN_YANSIMALAR_SQL, KAYITLAR_SQL, PARCA_SAGLAMI_SQL, YANSIMA_SAYIM_SQL, bekleyenlereNedenYaz, yansimaSayimParametreleri } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';

interface Cevap<T = unknown> { durum: number; govde: T }
interface Yansima { sonuc: string; neden: string | null; emir_id: number | null }

describe('arkon sayım ve olayları CORE üretim emrine yansır (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let denemeProjeId = 0;
  let operatorId = 0;
  let yonetici = '';
  let operator = '';
  // Çalışan işe katılımı olmayan ikinci operatör: makineli istasyonda başlatması TMI'de reddedilir ("iş zaten çalışıyor").
  let digerOperator = '';
  let yetkisiz = '';
  let istasyonId = 0;
  let merkezId = 0;
  let istasyonKodu = '';
  let durusKodu = '';
  let hurdaKodu = '';
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }

  async function istek<T = unknown>(cerez: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const cevap = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez, ...(yontem === 'POST' && (yol === '/uretim-emirleri' || yol === '/adimli-emirler/rotasiz' || yol.endsWith('/hatali') || /\/hatali-kayitlari\/\d+\/iptal$/.test(yol) || yol.endsWith('/numune-plani') || yol.startsWith('/arkon/kontrol-lotlari/') || yol.startsWith('/plan/') || /^\/adimli-emirler\/\d+\/(bol|birlestir|adim-ekle|adim-adaylari|partilere-dagit|elle-hareket|elle-duzeltme)$/.test(yol) || /^\/kalite-merkezi\/ilk-parca\/\d+\/karar$/.test(yol) || yol.startsWith('/kalite-merkezi/studyo/')) ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: cevap.statusCode, govde: (cevap.body ? cevap.json() : undefined) as T };
  }

  async function kisiKur(kullaniciAdi: string, islemler: string[]): Promise<string> {
    const yoneticiRolu = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const gecici = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [`gecici_${kullaniciAdi}`, kullaniciAdi]);
    if (!yoneticiRolu || !gecici) throw new Error('rol kurulamadı');
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [gecici.id, islem]);
    await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, id, gecici.id);
      await rolAl(db, yoneticiId, id, yoneticiRolu.id);
    });
    return girisCerezi(kullaniciAdi);
  }

  const iptalYaz = (id: number) => ortam!.sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), surum = surum + 1 WHERE id = $1", [id]);

  async function emirAc(): Promise<number> {
    // İş emirsiz emrin açma ucu yok (238 H3): yalnız kurulum için doğrudan yazılır.
    return (await ortam!.sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, proje_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [`YP-${(sayac += 1)}`, 'Yansıma', 500, istasyonId, yoneticiId, projeId]))!.id;
  }

  // Aynı istasyonda tek başlamış emir olur: her test kendi istasyonunu kurar.
  async function yeniIstasyon(): Promise<void> {
    const im = await istek<{ id: number }>(yonetici, 'POST', '/is-merkezleri', { kod: `YM${(sayac += 1)}`, ad: 'Yansıma merkezi' });
    const ist = await istek<{ id: number; kod: string }>(yonetici, 'POST', '/istasyonlar', { kod: `YI${(sayac += 1)}`, ad: 'Yansıma istasyonu', isMerkeziId: im.govde.id, tip: 'talasli' });
    assert.equal(ist.durum, 200, JSON.stringify(ist.govde));
    istasyonId = ist.govde.id;
    merkezId = im.govde.id;
    istasyonKodu = ist.govde.kod;
    // UE20: ortak operatörler her yeni istasyonda yetkindir; testin kendi kurduğu kişi kendi istasyonunda açıkça yetkin kılınır, çünkü
    // yetkinlik iş merkezi kapsamını genişletir.
    await vt().sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi IN ('op1', 'op1b')", [istasyonId]);
  }

  const emirOku = async (id: number) => (await istek<EmirAyrintiCevabi>(yonetici, 'GET', `/uretim-emirleri/${id}`)).govde.emir;
  // 327 a: ilk parça onaylanana kadar sağlam sayım karar bekler; sağlamı ölçen testler önce ilk parçayı onaylar.
  // Onay bekleyeni olduğu gibi sağlama geçirir: iki kez yazılan sayım onaydan sonra da iki kez görünür.
  const ilkParcaOnay = (emirId: number) => vt().tx((db) => kararliSayimiSonuclandir(db, yoneticiId, emirId, 'onay'));
  const onayliSaglam = async (emirId: number) => { await ilkParcaOnay(emirId); return (await emirOku(emirId)).canli?.saglam; };
  const ekle = (cerez: string, tur: string, satir: Record<string, unknown>) =>
    istek<{ eklenen: number }>(cerez, 'POST', `/arkon/kayitlar/${tur}/ekle`, { satirlar: [satir], kaynak: 'y1' });
  const yansima = async (cid: string): Promise<Yansima | null> => vt().tek<Yansima>(
    'SELECT y.sonuc, y.neden, y.emir_id FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id WHERE k.cid = $1', [cid]);
  const kayitSayisi = async (cid: string): Promise<number> => (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM arkon_kayit WHERE cid = $1', [cid]))?.n ?? -1;
  const pk = (emirId: number) => `tmi-ue-${emirId}`;
  let cidSayac = 0;
  const cid = (): string => `ys-${(cidSayac += 1)}`;
  const olay = (emirId: number, state: string, ek: Record<string, unknown> = {}) => ({ cid: cid(), pkgId: pk(emirId), state, ...ek });
  const sayim = (emirId: number, kind: string, delta: number, ek: Record<string, unknown> = {}) => ({ cid: cid(), pkgId: pk(emirId), kind, delta, ...ek });

  let projeId = 0;

  before(async () => {
    ortam = await testVeritabaniKur('arkonyans');
    // 4672: bilgi uyarıları kurulumda kapalı; bu dosya uyarı metinlerini sınar, hepsi açık.
    await ortam.sahip.sorgu(`WITH k AS (INSERT INTO kisi (ad) VALUES ('Deneme uyarı ayarı') RETURNING id)
      INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.uyari-' || u, 'true', id FROM k, unnest($1::text[]) u`, [OPERATOR_UYARILARI]);
    // 4271/4273: alışmanın yedi satırı varsayılan Uyarır; bu dosya engellerin durdurduğunu sınar.
    await ortam.sahip.sorgu(`WITH k AS (INSERT INTO kisi (ad) VALUES ('Deneme ayar sahibi') RETURNING id)
      INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.terminal-' || a, '"durdur"'::jsonb, id
        FROM k, unnest(ARRAY['kapsam-disi', 'yetkinlik', 'makine-yetkinligi', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti']) a`);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // Denetim #27: rotasız emir varsayılan kapalı ve projeyle açılır; kurulum ayarı açar, test projesi verir.
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('TEST.PROJE', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.rotasiz-emir', 'true', $1)", [yoneticiId]);
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ARKON.YAN', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    yonetici = await girisCerezi('yonetici');
    operator = await kisiKur('op1', ['arkon.operator', 'sayfa.arkon', 'terminal.uret']);
    operatorId = (await ortam.vt.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'op1'"))?.id ?? 0;
    yetkisiz = await kisiKur('op2', ['arkon.operator', 'sayfa.arkon']);
    digerOperator = await kisiKur('op1b', ['arkon.operator', 'sayfa.arkon', 'terminal.uret']);
    durusKodu = 'DR-1';
    hurdaKodu = 'HR-1';
    assert.equal((await istek(yonetici, 'POST', '/durus-nedenleri', { kod: durusKodu, ad: 'Deneme duruşu', kategori: 'plansiz' })).durum, 200);
    assert.equal((await istek(yonetici, 'POST', '/hurda-nedenleri', { kod: hurdaKodu, ad: 'Deneme hurdası' })).durum, 200);
  });

  // Her test kendi bekleyenleriyle çalışır: önceki testlerin artakalan bekleyenleri süpürme sırasını doldurmasın.
  beforeEach(async () => {
    await vt().sorgu("UPDATE arkon_tmi_yansima SET sonuc = 'eslenemedi', neden = 'test temizliği' WHERE sonuc = 'bekliyor'");
  });

  after(async () => {
    await ortam?.kaldir();
  });

  test('Arkon olay ve sayımı CORE komutuna eşlenir: başlat, sağlam sayım ve düzeltme, hurda, duraklat, devam, durdur (CORE kodlu neden), bitir', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const ilkSaglam = sayim(emir, 'good', 5);
    const adimlar: [string, Record<string, unknown>, (e: Awaited<ReturnType<typeof emirOku>>) => void][] = [
      ['events', olay(emir, 'running'), (e) => assert.equal(e.durum, 'basladi')],
      ['counts', ilkSaglam, (e) => assert.equal(e.canli?.saglam, 5)],
      ['counts', sayim(emir, 'good', -1), (e) => assert.equal(e.canli?.saglam, 4)],
      ['counts', sayim(emir, 'scrap', 2, { reason: hurdaKodu }), (e) => assert.equal(e.canli?.hurda, 2)],
      // Hurda -1 (kart #1194): nedensiz eksi hurda TMI'de son hurdanın nedeniyle düzeltmedir.
      ['counts', sayim(emir, 'scrap', -1), (e) => assert.equal(e.canli?.hurda, 1)],
      ['events', olay(emir, 'paused'), (e) => assert.equal(e.canli?.calisma, 'durakli')],
      ['events', olay(emir, 'running'), (e) => assert.equal(e.canli?.calisma, 'calisiyor')],
      ['events', olay(emir, 'stopped', { reason: durusKodu }), (e) => assert.equal(e.canli?.calisma, 'durdu')],
      ['events', olay(emir, 'running'), (e) => assert.equal(e.canli?.calisma, 'calisiyor')],
      ['events', olay(emir, 'done'), (e) => assert.equal(e.durum, 'bitti')],
    ];
    for (const [tur, satir, dogrula] of adimlar) {
      const c = await ekle(operator, tur, satir);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const y = await yansima(String(satir['cid']));
      assert.deepEqual(y, { sonuc: 'yazildi', neden: null, emir_id: emir }, `${tur} ${JSON.stringify(satir)}`);
      if (satir === ilkSaglam) await ilkParcaOnay(emir);
      dogrula(await emirOku(emir));
    }
  });

  // 4649 a: iş değişiminde çalışan iş "İş değişimi" nedeniyle durur (göçle gelen sabit neden). Risk 3: neden pasifse durdurma
  // reddedilip operatör iş değiştiremez olmasın diye eski nedensiz duraklatma yazılır.
  test('4649: iş değişimi durdurması CORE\'da nedenli duruştur; neden pasifse duraklatmaya düşer', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const yaz = async (satir: Record<string, unknown>) => {
      const c = await ekle(operator, 'events', satir);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await yansima(String(satir['cid'])), { sonuc: 'yazildi', neden: null, emir_id: emir });
      return (await emirOku(emir)).canli;
    };
    await yaz(olay(emir, 'running'));
    const durdu = await yaz(olay(emir, 'stopped', { reason: 'IS-DEGISIMI' }));
    assert.deepEqual([durdu?.calisma, durdu?.durusNedeni?.ad], ['durdu', 'İş değişimi']);
    await yaz(olay(emir, 'running'));
    await vt().sorgu("UPDATE durus_nedeni SET aktif = false WHERE kod = 'IS-DEGISIMI'");
    try {
      const durakli = await yaz(olay(emir, 'stopped', { reason: 'IS-DEGISIMI' }));
      assert.deepEqual([durakli?.calisma, durakli?.durusNedeni ?? null], ['durakli', null]);
    } finally {
      await vt().sorgu("UPDATE durus_nedeni SET aktif = true WHERE kod = 'IS-DEGISIMI'");
    }
  });

  // Kart #156: terminalde "Aç" ile seçilen refakat kartı sayımla TMI'ye gider; başka emrin kartı reddedilir (denetim stokta).
  test('kart #156, 5511: sayım satırındaki refakat kartı ve onu kimin bulduğu CORE sayımına yazılır; başka emrin kartıyla sayım reddedilir', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const baska = await emirAc();
    const sahip = ortam!.sahip;
    await sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['YNS-DNM-']);
    const kimlik = `yns-dnm-${(sayac += 1)}`;
    const hm = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'YNS-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [kimlik, sayac, JSON.stringify({ id: kimlik, com: { ad: 'Deneme çubuk' } }), yoneticiId]))!.no;
    const lot = (await sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3) RETURNING id', [hm, yoneticiId, `LT-${kimlik}`]))!.id;
    const kartAc = async (e: number) => (await sahip.tek<{ id: number }>(
      'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id) VALUES ($1, 1, $2, $3, $4) RETURNING id', [e, hm, lot, yoneticiId]))!.id;
    const kart = await kartAc(emir);
    const yabanci = await kartAc(baska);
    assert.equal((await ekle(operator, 'events', olay(emir, 'running'))).durum, 200);
    const kartli = sayim(emir, 'good', 2, { refakatPartisiId: kart });
    assert.equal((await ekle(operator, 'counts', kartli)).durum, 200);
    assert.deepEqual(await yansima(String(kartli['cid'])), { sonuc: 'yazildi', neden: null, emir_id: emir });
    const satirlar = await vt().sorgu<{ refakat_partisi_id: number | null }>('SELECT refakat_partisi_id FROM uretim_sayimi WHERE emir_id = $1', [emir]);
    assert.ok(satirlar.length > 0 && satirlar.every((r) => r.refakat_partisi_id === kart), JSON.stringify(satirlar));
    const yanlis = sayim(emir, 'good', 1, { refakatPartisiId: yabanci });
    assert.equal((await ekle(operator, 'counts', yanlis)).durum, 200);
    assert.equal((await yansima(String(yanlis['cid'])))?.sonuc, 'reddedildi');
    // 5511: kartı terminal istasyonda kendisi bulduysa sağlam, hurda ve kararı beklenen sayım bunu stoğa taşır; kişinin okuttuğunda işaret yoktur.
    await ilkParcaOnay(emir);
    const gelen: [string, true | undefined][] = [];
    const birak = [
      saglamSayimDinle(async (_db, o) => { gelen.push([o.kaliteDurumu, o.kartSistemden]); }),
      hurdaSayimDinle(async (_db, o) => { gelen.push(['hurda', o.kartSistemden]); }),
    ];
    const say = async (tur: string, ek: Record<string, unknown>) => {
      const satir = sayim(emir, tur, 1, { machine: istasyonKodu, refakatPartisiId: kart, ...ek });
      assert.equal((await ekle(operator, 'counts', satir)).durum, 200);
      assert.equal((await yansima(String(satir['cid'])))?.sonuc, 'yazildi');
    };
    try {
      for (const ek of [{ kartSistemden: true }, {}]) {
        await say('good', ek);
        await say('scrap', { reason: hurdaKodu, ...ek });
      }
      const paket = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(emir)}/yaz`, { taban: 0, govde: { id: pk(emir), status: 'draft', machine: istasyonKodu, plan: [{ id: 1 }], rules: { q: { firstPiece: true } } }, kaynak: 'y1' });
      assert.equal(paket.durum, 200, JSON.stringify(paket.govde));
      await say('good', { kartSistemden: true });
    } finally { for (const b of birak) b(); }
    assert.deepEqual(gelen, [['serbest', true], ['hurda', true], ['serbest', undefined], ['hurda', undefined], ['karar_bekliyor', true]]);
  });

  test('denetim #25: çevrimdışı kuyruktan gelen kayıt CORE\'a kendi zamanıyla yazılır; emrin son anından eski kayıt kaybolmaz, sunucu saatiyle yazılır', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const saat = (dk: number) => Date.now() - dk * 60_000;
    const t1 = saat(90), t2 = saat(80), t3 = saat(70);
    for (const [tur, satir] of [['events', olay(emir, 'running', { at: t1 })], ['counts', sayim(emir, 'good', 3, { at: t2 })], ['events', olay(emir, 'paused', { at: t3 })]] as const) {
      const c = await ekle(operator, tur, satir);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal((await yansima(String(satir['cid'])))?.sonuc, 'yazildi');
    }
    const ms = (z: Date | string | number | null | undefined) => (z == null ? null : new Date(z).getTime());
    assert.equal(ms((await vt().tek<{ baslama: Date }>('SELECT baslama FROM uretim_emri WHERE id = $1', [emir]))?.baslama), ms(t1), 'başlama tabletin anı');
    assert.equal(ms((await vt().tek<{ zaman: Date }>("SELECT zaman FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'karar_bekliyor'", [emir]))?.zaman), ms(t2), 'sayım tabletin anı (327 a: onaysız emirde karar bekler)');
    assert.equal(ms((await vt().tek<{ zaman: Date }>("SELECT max(zaman) AS zaman FROM uretim_olayi WHERE emir_id = $1", [emir]))?.zaman), ms(t3), 'duraklatma tabletin anı');
    // Emrin son anından (t3) eski kayıt: TMI reddederdi; sayım kaybolmasın diye sunucu saatiyle yazılır.
    const once = Date.now();
    const devam = olay(emir, 'running', { at: saat(100) });
    assert.equal((await ekle(operator, 'events', devam)).durum, 200);
    assert.equal((await yansima(String(devam['cid'])))?.sonuc, 'yazildi');
    assert.ok(ms((await vt().tek<{ zaman: Date }>("SELECT max(zaman) AS zaman FROM uretim_olayi WHERE emir_id = $1", [emir]))?.zaman)! >= once - 1000, 'eski kayıt sunucu saatiyle');
  });

  test('denetim #25: ileri: saati sunucudan ileri tabletin kaydı (pencere içinde) CORE\'a sunucu saatiyle yazılır', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const ileri = Date.now() + 60_000;
    const basla = olay(emir, 'running', { at: ileri });
    assert.equal((await ekle(operator, 'events', basla)).durum, 200);
    assert.equal((await yansima(String(basla['cid'])))?.sonuc, 'yazildi');
    const baslama = (await vt().tek<{ baslama: Date }>('SELECT baslama FROM uretim_emri WHERE id = $1', [emir]))?.baslama;
    assert.ok(baslama && new Date(baslama).getTime() < ileri, 'sunucu saatiyle');
    assert.equal((await vt().tek<{ zaman: Date }>('SELECT zaman FROM arkon_kayit WHERE cid = $1', [basla['cid']]))?.zaman.getTime(), ileri, 'Arkon kaydı tabletin zamanını tutar');
  });

  test('131 b, 229 a, 798, denetim #12: ilk parça kararı Kalite Merkezi\'nin kaydıdır; ölçümdeki Arkon numunesi karar değildir, Arkon\'da ilk parça Kabulü reddedilir; karar beklenirken sonraki sağlam bekler, ret redde, onay sağlama geçirir; ret sonrası sayım yine bekler', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const paket = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(emir)}/yaz`, { taban: 0, govde: { id: pk(emir), status: 'draft', machine: istasyonKodu, plan: [{ id: 1 }], rules: { q: { firstPiece: true } } }, kaynak: 'y1' });
    assert.equal(paket.durum, 200, JSON.stringify(paket.govde));
    const sayaclar = async () => {
      const k = (await kararSayaclari(vt(), [emir])).get(emir);
      return { saglam: (await emirOku(emir)).canli?.saglam ?? 0, kararBekliyor: k?.kararBekliyor ?? 0, red: k?.red ?? 0 };
    };
    const yaz = async (satir: Record<string, unknown>) => {
      const c = await ekle(operator, 'counts', { ...satir, machine: istasyonKodu });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await yansima(String(satir['cid'])), { sonuc: 'yazildi', neden: null, emir_id: emir });
    };
    const tur = await vt().tek<{ id: number }>("SELECT id FROM olcu_aleti_turu WHERE ad = 'Kumpas'");
    const alet = await istek<{ id: number }>(yonetici, 'POST', '/olcu-aletleri', { no: `FAI-${emir}`, turId: tur?.id, ilkKalibrasyon: { sonuc: 'uygun' } });
    assert.equal(alet.durum, 200, JSON.stringify(alet.govde));
    const numune = async (kimlik: string, status: string, ok: boolean, beklenen = 200) => {
      const c = await istek(yonetici, 'POST', `/arkon/belgeler/requests/${kimlik}/yaz`, {
        taban: 0, govde: { id: kimlik, pkgId: pk(emir), items: [1], status, decidedAt: 1, note: 'not', results: { 1: { ok, v: 1, gid: `${ALET_ONEKI}${alet.govde.id}` } } }, kaynak: 'y1',
      });
      assert.equal(c.durum, beklenen, JSON.stringify(c.govde));
    };
    assert.equal((await ekle(operator, 'events', olay(emir, 'running', { machine: istasyonKodu }))).durum, 200);
    await yaz(sayim(emir, 'good', 1));
    await yaz(sayim(emir, 'good', 3));
    // 327 a: ilk sayım da karar bekler; onaya dek hiçbir adet sağlam değildir.
    assert.deepEqual(await sayaclar(), { saglam: 0, kararBekliyor: 4, red: 0 });
    const karar = async (k: 'onay' | 'ret') => {
      const c = await istek(yonetici, 'POST', `/kalite-merkezi/ilk-parca/${emir}/karar`, { gerekce: 'Deneme gerekçesi', karar: k });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    await numune('rq-fai-1', 'measuring', true);
    assert.deepEqual(await sayaclar(), { saglam: 0, kararBekliyor: 4, red: 0 }, 'ölçümdeki Arkon numunesi karar değildir');
    await yaz(sayim(emir, 'good', 1));
    assert.deepEqual(await sayaclar(), { saglam: 0, kararBekliyor: 5, red: 0 }, 'ölçüm sürerken Kalite Merkezi kararına dek bekler');
    await karar('ret');
    assert.deepEqual(await sayaclar(), { saglam: 0, kararBekliyor: 0, red: 5 }, 'ret');
    await yaz(sayim(emir, 'good', 2));
    assert.deepEqual(await sayaclar(), { saglam: 0, kararBekliyor: 2, red: 5 }, 'ret sonrası sayım yine bekler (136 a)');
    await numune('rq-fai-2', 'approved', true, 403);
    assert.deepEqual(await sayaclar(), { saglam: 0, kararBekliyor: 2, red: 5 }, '798: Arkon\'da ilk parça Kabulü yazılmaz');
    await karar('onay');
    assert.deepEqual(await sayaclar(), { saglam: 2, kararBekliyor: 0, red: 5 }, 'ilk parça kararı Kalite Merkezi\'nde (789-2a)');
    await yaz(sayim(emir, 'good', 2, { tmiKararBekliyor: 2 }));
    assert.deepEqual(await sayaclar(), { saglam: 4, kararBekliyor: 0, red: 5 }, 'onaydan sonra sağlam; istemcinin alanı sayılmaz');
  });

  test('denetim #12, 798: yeniden ilk parça kararından sonra ikinci sağlam reddedilir; ölçümdeki Arkon numunesi kapatmaz, Arkon Kabulü reddedilir, Kalite Merkezi onayı kapatır', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const yaz = async (govde: Record<string, unknown>) => {
      const b = (await istek<{ belge: { surum: number; govde: Record<string, unknown> } | null }>(yonetici, 'GET', `/arkon/belgeler/pkgs/${pk(emir)}`)).govde.belge;
      const c = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(emir)}/yaz`, { taban: b?.surum ?? 0, govde: { ...(b?.govde ?? {}), ...govde }, kaynak: 'y1' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    await yaz({ id: pk(emir), status: 'draft', machine: istasyonKodu, plan: [{ id: 1 }], rules: { q: { firstPiece: true } } });
    const say = () => ekle(operator, 'counts', { ...sayim(emir, 'good', 1), machine: istasyonKodu });
    const karar = async () => assert.equal((await istek(yonetici, 'POST', `/kalite-merkezi/ilk-parca/${emir}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay' })).durum, 200);
    assert.equal((await ekle(operator, 'events', olay(emir, 'running', { machine: istasyonKodu }))).durum, 200);
    assert.equal((await say()).durum, 200);
    await karar();
    assert.equal((await say()).durum, 200, 'ilk karar onaylı');
    await yaz({ fpRe: { on: true, key: 'red:x', why: 'red' } });
    assert.equal((await say()).durum, 200, 'yeniden ilk parça');
    const ret = await say();
    assert.equal(ret.durum, 409, JSON.stringify(ret.govde));
    assert.match(JSON.stringify(ret.govde), /yeniden ilk parça/i);
    const tur = await vt().tek<{ id: number }>("SELECT id FROM olcu_aleti_turu WHERE ad = 'Kumpas'");
    const alet = await istek<{ id: number }>(yonetici, 'POST', '/olcu-aletleri', { no: `YIP-${emir}`, turId: tur?.id, ilkKalibrasyon: { sonuc: 'uygun' } });
    assert.equal(alet.durum, 200, JSON.stringify(alet.govde));
    const numune = async (kimlik: string, status: string, beklenen = 200) => {
      const c = await istek(yonetici, 'POST', `/arkon/belgeler/requests/${kimlik}/yaz`, {
        taban: 0, govde: { id: kimlik, pkgId: pk(emir), items: [1], status, decidedAt: Date.now(), note: 'not', results: { 1: { ok: true, v: 1, gid: `${ALET_ONEKI}${alet.govde.id}` } } }, kaynak: 'y1',
      });
      assert.equal(c.durum, beklenen, JSON.stringify(c.govde));
    };
    await numune(`rq-yip-${emir}`, 'measuring');
    assert.equal((await say()).durum, 409, 'ölçümdeki Arkon numunesi kapatmaz');
    await numune(`rq-yip2-${emir}`, 'approved', 403);
    assert.equal((await say()).durum, 409, 'Arkon Kabulü yazılmadı');
    await karar();
    assert.equal((await say()).durum, 200, 'kararın ardından gelen Kalite Merkezi onayı kapatır');
  });

  test('Arkon hazırlığı CORE\'da "ayar" olayıdır: planlı emirde bir kez yazılır, emri başlatmaz; yinelenen ve başlamış emirdeki hazırlık değişiklik yapmaz', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const ayarlar = async () => (await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_olayi WHERE emir_id = $1 AND olay = 'ayar'", [emir]))?.n;
    const ilk = olay(emir, 'setup');
    assert.equal((await ekle(operator, 'events', ilk)).durum, 200);
    assert.deepEqual(await yansima(String(ilk['cid'])), { sonuc: 'yazildi', neden: null, emir_id: emir });
    assert.equal((await emirOku(emir)).durum, 'planli');
    assert.equal(await ayarlar(), 1);
    const yine = olay(emir, 'setup');
    assert.equal((await ekle(operator, 'events', yine)).durum, 200);
    assert.equal((await yansima(String(yine['cid'])))?.sonuc, 'eslenemedi');
    assert.equal((await ekle(operator, 'events', olay(emir, 'running'))).durum, 200);
    assert.equal((await emirOku(emir)).durum, 'basladi');
    const sonra = olay(emir, 'setup');
    assert.equal((await ekle(operator, 'events', sonra)).durum, 200);
    assert.match((await yansima(String(sonra['cid'])))?.neden ?? '', new RegExp(`^${HAZIRLIK_DEGISIKLIK_YOK}`));
    assert.equal(await ayarlar(), 1);
  });

  test('karşılığı olmayan kayıtlar yansıtılmaz ve "eslenemedi" nedeniyle saklanır; Arkon kaydı yazılır; üretim dışı türler yansıma satırı üretmez', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    await ekle(operator, 'events', olay(emir, 'running'));
    const eslenemeyen: Record<string, unknown>[] = [
      olay(emir, 'setup'), olay(emir, 'none'),
      olay(emir, 'stopped'),
      sayim(emir, 'scrap', 1),
      sayim(emir, 'scrap', 1, { reason: 'YOK-KOD' }),
      sayim(emir, 'good', 0),
      { cid: cid(), state: 'running' },
      { cid: cid(), state: 'running', pkgId: 'baska-paket-1' },
      olay(99999999, 'running'),
    ];
    for (const satir of eslenemeyen) {
      const tur = 'kind' in satir ? 'counts' : 'events';
      assert.equal((await ekle(operator, tur, satir)).durum, 200, JSON.stringify(satir));
      assert.equal(await kayitSayisi(String(satir['cid'])), 1);
      const y = await yansima(String(satir['cid']));
      assert.equal(y?.sonuc, 'eslenemedi', JSON.stringify(satir));
      assert.ok((y?.neden ?? '').length > 0, JSON.stringify(satir));
    }
    const e = await emirOku(emir);
    assert.deepEqual([e.durum, e.canli?.saglam, e.canli?.hurda], ['basladi', 0, 0]);
    const calls = { cid: cid(), callId: 'c1', team: 'bakim', phase: 'open' };
    assert.equal((await ekle(operator, 'calls', calls)).durum, 200);
    assert.equal(await yansima(calls.cid), null);
  });

  test('denetim #24: CORE\'a yazılmayan sayım operatöre ret olarak döner (ekran adedi geri çevirir); sıfır sayım ve olaylar dönmez', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    await ekle(operator, 'events', olay(emir, 'running'));
    const donen = async (tur: string, satir: Record<string, unknown>) => {
      const c = await istek<{ reddedilen: { cid: string; ileti: string }[] }>(operator, 'POST', `/arkon/kayitlar/${tur}/ekle`, { satirlar: [satir], kaynak: 'y1' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.reddedilen.filter((r) => r.cid === satir['cid']);
    };
    const nedensiz = sayim(emir, 'scrap', 1);
    const r1 = await donen('counts', nedensiz);
    assert.equal(r1.length, 1, 'nedensiz hurda CORE\'a yazılmadı: operatör bilmeli');
    assert.match(r1[0]!.ileti, /Hurda nedeni yok/);
    assert.equal((await donen('counts', sayim(emir, 'scrap', 1, { reason: 'YOK-KOD' }))).length, 1, 'CORE\'da olmayan neden');
    assert.deepEqual(await donen('counts', sayim(emir, 'good', 0)), [], 'sıfır sayım beklenen eşlenemezdir');
    assert.deepEqual(await donen('events', olay(emir, 'setup')), [], 'eşlenemeyen olay ret değildir');
    assert.equal((await yansima(String(nedensiz['cid'])))?.sonuc, 'eslenemedi', 'yansıma satırı aynı kalır');
  });

  test('denetim #24 (gecikmeli): sonradan CORE\'a yazılamayan sayım tablet akışına "$tmiRet" iletisiyle döner; o isteğin cevabında yoktur', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const s = sayim(emir, 'scrap', 1, { reason: 'YOK-KOD' });
    const ilk = await istek<{ reddedilen: { cid: string }[] }>(operator, 'POST', '/arkon/kayitlar/counts/ekle', { satirlar: [s], kaynak: 'y1' });
    assert.deepEqual([ilk.durum, ilk.govde.reddedilen], [200, []], 'planlı emre sayım bekler');
    assert.equal((await yansima(String(s['cid'])))?.sonuc, 'bekliyor');
    const son = (await vt().tek<{ n: number }>('SELECT coalesce(max(id), 0)::float8 AS n FROM arkon_ileti'))?.n ?? 0;
    const baslat = await istek<{ reddedilen: { cid: string }[] }>(operator, 'POST', '/arkon/kayitlar/events/ekle', { satirlar: [olay(emir, 'running')], kaynak: 'y1' });
    assert.equal(baslat.durum, 200, JSON.stringify(baslat.govde));
    assert.equal((await yansima(String(s['cid'])))?.sonuc, 'eslenemedi');
    assert.deepEqual(baslat.govde.reddedilen.filter((r) => r.cid === s['cid']), [], 'başka isteğin kaydı bu cevaba girmez');
    const iletiler = (await vt().sorgu<{ govde: Record<string, unknown> }>("SELECT govde FROM arkon_ileti WHERE id > $1 AND govde->>'type' = '$tmiRet'", [son]))
      .map((r) => r.govde);
    assert.equal(iletiler.length, 1, JSON.stringify(iletiler));
    const m = iletiler[0]!;
    assert.deepEqual([m['kind'], m['cid'], (m['row'] as Record<string, unknown>)['delta'], (m['row'] as Record<string, unknown>)['pkgId']], ['counts', s['cid'], 1, pk(emir)]);
    assert.match(String(m['ileti']), /Hurda nedeni CORE'da yok/);
  });

  test('kuyruğa alma (queued) duraklatmadır: çalışan emir duraklar ve istasyon yeni emri başlatır; çalışmayan emirde CORE değişmez, kayıt "eslenemedi" olur', async () => {
    await yeniIstasyon();
    const eski = await emirAc();
    const yeni = await emirAc();
    assert.equal((await ekle(operator, 'events', olay(eski, 'running'))).durum, 200);
    // Karşı örnek: kuyruğa almadan aynı istasyonda ikinci emir başlamaz.
    const erken = olay(yeni, 'running');
    await ekle(operator, 'events', erken);
    assert.equal((await yansima(String(erken['cid'])))?.sonuc, 'reddedildi');
    const kuyruk = olay(eski, 'queued');
    assert.equal((await ekle(operator, 'events', kuyruk)).durum, 200);
    assert.equal((await yansima(String(kuyruk['cid'])))?.sonuc, 'yazildi');
    const basla = olay(yeni, 'running');
    await ekle(operator, 'events', basla);
    assert.equal((await yansima(String(basla['cid'])))?.sonuc, 'yazildi', 'duraklamış emir istasyonu kilitlemez');
    assert.equal((await emirOku(yeni)).durum, 'basladi');
    // Zaten duraklamış emir yeniden kuyruğa alınınca TMI'de değişiklik yok: ret sayılmaz.
    const ikinci = olay(eski, 'queued');
    await ekle(operator, 'events', ikinci);
    const y = await yansima(String(ikinci['cid']));
    assert.equal(y?.sonuc, 'eslenemedi');
    assert.ok((y?.neden ?? '').startsWith(KUYRUK_DEGISIKLIK_YOK), y?.neden ?? '');
    // Yetki reddi değişiklik yok sayılmaz: terminal.uret olmayan kişinin kuyruğa alması "reddedildi" olur.
    const yetkisizKuyruk = olay(yeni, 'queued');
    await ekle(yetkisiz, 'events', yetkisizKuyruk);
    assert.equal((await yansima(String(yetkisizKuyruk['cid'])))?.sonuc, 'reddedildi');
    assert.equal((await emirOku(yeni)).durum, 'basladi');
  });

  test('iş değiştirme (TA1): ekranın gönderdiği sırayla, eski işin duraklatması ve yeni işin başlatması ikisi de yazılır; duraklatmasız geçiş reddedilir', async () => {
    await yeniIstasyon();
    const eski = await emirAc();
    const yeni = await emirAc();
    assert.equal((await ekle(operator, 'events', olay(eski, 'running'))).durum, 200);
    // Karşı örnek (tarayıcıda görülen): eski iş çalışırken yeni işin başlatılması reddedilir.
    const erken = olay(yeni, 'running');
    await ekle(operator, 'events', erken);
    assert.equal((await yansima(String(erken['cid'])))?.sonuc, 'reddedildi');
    // Ekranın iş değiştirmede gönderdiği sıra: eski iş paused, yeni iş queued (eşlenemez), sonra running.
    const dur = olay(eski, 'paused');
    await ekle(operator, 'events', dur);
    assert.equal((await yansima(String(dur['cid'])))?.sonuc, 'yazildi');
    await ekle(operator, 'events', olay(yeni, 'queued'));
    const basla = olay(yeni, 'running');
    await ekle(operator, 'events', basla);
    assert.equal((await yansima(String(basla['cid'])))?.sonuc, 'yazildi');
    assert.deepEqual([(await emirOku(eski)).durum, (await emirOku(yeni)).durum], ['basladi', 'basladi']);
  });

  test('CORE reddederse Arkon kaydı yazılı kalır ve yansıma "reddedildi" nedeniyle saklanır', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    await ekle(operator, 'events', olay(emir, 'running'));
    // başkasının başlattığı emri tekrar başlatmak: ret (duruma göre devam denenir ve çalışıyorken reddedilir)
    const yine = olay(emir, 'running');
    const cevap = await ekle(digerOperator, 'events', yine);
    assert.equal(cevap.durum, 200);
    assert.equal((await yansima(String(yine['cid'])))?.sonuc, 'reddedildi');
    // Ret, kimin çalıştığını söyler ve tabletin cevabına döner.
    const ret = (cevap.govde as { reddedilen?: { cid: string; ileti: string }[] }).reddedilen?.find((r) => r.cid === yine['cid']);
    assert.match(ret?.ileti ?? '', /adına çalışıyor; sizin bu işte çalışmanız yok/);
    assert.equal((await emirOku(emir)).durum, 'basladi');
    // bitmiş emre sayım: durum kuralı reddeder
    await ekle(operator, 'events', olay(emir, 'done'));
    const gec = sayim(emir, 'good', 1);
    await ekle(operator, 'counts', gec);
    assert.equal((await yansima(String(gec['cid'])))?.sonuc, 'reddedildi');
  });

  test('başlamadan gelen sayım reddedilmez, bekler: başlama kaydı gelince öne alınır ve sayım ardından yazılır (sayı eksik kalmaz)', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const s1 = sayim(emir, 'good', 3);
    const s2 = sayim(emir, 'scrap', 1, { reason: hurdaKodu });
    const c1 = await ekle(operator, 'counts', s1);
    assert.equal(c1.durum, 200);
    // 4672 madde 2: operatör "eklendi" sanmasın; bekleyen sayım cevapta uyarıyla döner.
    assert.deepEqual((c1.govde as { uyarilar?: unknown }).uyarilar, [{ cid: s1['cid'], ileti: SAYIM_BEKLIYOR_UYARISI }]);
    // 4672 madde 3 a: uyarı Arkon Ayarlar › Üretim'den kapanır; sayım yine bekler.
    const bekliyorAyari = (d: boolean) => ortam!.sahip.sorgu("UPDATE ayar SET deger = $1 WHERE anahtar = 'uretim-emirleri.uyari-sayim-bekliyor'", [JSON.stringify(d)]);
    await bekliyorAyari(false);
    try {
      const c2 = await ekle(operator, 'counts', s2);
      assert.equal(c2.durum, 200);
      assert.deepEqual((c2.govde as { uyarilar?: unknown[] }).uyarilar ?? [], [], 'kapalı uyarı cevaba girmez');
    } finally {
      await bekliyorAyari(true);
    }
    assert.equal(await kayitSayisi(String(s1['cid'])), 1);
    assert.deepEqual(await yansima(String(s1['cid'])), { sonuc: 'bekliyor', neden: null, emir_id: emir });
    assert.equal((await yansimaAyrinti(String(s1['cid'])))?.son_hata, SAYIM_ERTELEME);
    assert.equal((await emirOku(emir)).canli ?? null, null, 'planlı emre sayım yazılmaz');
    const basla = olay(emir, 'running');
    assert.equal((await ekle(operator, 'events', basla)).durum, 200);
    for (const k of [basla, s1, s2]) assert.equal((await yansima(String(k['cid'])))?.sonuc, 'yazildi', String(k['cid']));
    await ilkParcaOnay(emir);
    const e = await emirOku(emir);
    assert.deepEqual([e.durum, e.canli?.saglam, e.canli?.hurda], ['basladi', 3, 1]);
  });

  test('başlamayan emre sayım yazılmaz: başlama kaydı gelmezse bekler; ardındaki olay tıkanmaz (planlı emre duraklatma reddedilir), bitmiş emre sayım reddedilir', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const s1 = sayim(emir, 'good', 4);
    assert.equal((await ekle(operator, 'counts', s1)).durum, 200);
    const dur = olay(emir, 'paused');
    assert.equal((await ekle(operator, 'events', dur)).durum, 200);
    await denemeyeHazirla();
    await tetikle();
    assert.equal((await yansima(String(s1['cid'])))?.sonuc, 'bekliyor');
    assert.equal((await yansima(String(dur['cid'])))?.sonuc, 'reddedildi', 'ertelenmiş sayım ardındaki olayı bekletmez');
    assert.equal((await emirOku(emir)).durum, 'planli');
    // başlatılıp bitirilen emre gelen yeni sayım TMI durum kuralıyla reddedilir (ertelenmez)
    const emir2 = await emirAc();
    await ekle(operator, 'events', olay(emir2, 'running'));
    await ekle(operator, 'events', olay(emir2, 'done'));
    const gec = sayim(emir2, 'good', 1);
    await ekle(operator, 'counts', gec);
    assert.equal((await yansima(String(gec['cid'])))?.sonuc, 'reddedildi');
  });

  test('ertelenen sayım olayları biriktirmez ve sırası korunur: sayım bekler, olaylar işlenir; başlama yazılınca bekleyen sayımlar kayıt sırasıyla yazılır', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const arti = sayim(emir, 'good', 4);
    const erkenDur = olay(emir, 'paused');
    for (const [tur, k] of [['counts', arti], ['events', erkenDur]] as const) assert.equal((await ekle(operator, tur, k)).durum, 200);
    assert.equal((await yansima(String(arti['cid'])))?.sonuc, 'bekliyor');
    assert.equal((await yansima(String(erkenDur['cid'])))?.sonuc, 'reddedildi');
    // Eksi düzeltme de bekler; başlama gelince ikisi kayıt sırasıyla yazılır (düzeltme önce yazılsaydı sağlam sıfırın altına inerdi).
    const eksi = sayim(emir, 'good', -3);
    assert.equal((await ekle(operator, 'counts', eksi)).durum, 200);
    assert.equal((await yansima(String(eksi['cid'])))?.sonuc, 'bekliyor');
    // Başlamadan önceki duraklatma ve başlama tek istekte: başlama öne alınamaz (önünde olay var), bekleyen sayımlar başlamadan hemen sonra yazılır.
    const ara = olay(emir, 'paused');
    const basla = olay(emir, 'running');
    const ikili = await istek<{ eklenen: number }>(operator, 'POST', '/arkon/kayitlar/events/ekle', { satirlar: [ara, basla], kaynak: 'y1' });
    assert.equal(ikili.durum, 200);
    assert.equal((await yansima(String(ara['cid'])))?.sonuc, 'reddedildi');
    const dur = olay(emir, 'paused');
    assert.equal((await ekle(operator, 'events', dur)).durum, 200);
    for (const k of [basla, arti, eksi, dur]) assert.equal((await yansima(String(k['cid'])))?.sonuc, 'yazildi', String(k['cid']));
    const e = await emirOku(emir);
    assert.deepEqual([e.durum, e.canli?.saglam], ['basladi', 0], 'ilk parça onayına kadar sağlam yok');
    assert.equal(await onayliSaglam(emir), 1);
  });

  test('CORE\'a yazılamayanlar listesi (#243): arkon.yansima-oku ile yazılan dışındaki yansımalar, emir ve neden (kişi yok); süzgeç ve sayfa; işlemsiz kişiye 403', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const yazilan = olay(emir, 'running');
    const eslenmeyen = olay(emir, 'stopped');
    const reddedilen = olay(emir, 'paused');
    for (const k of [yazilan, eslenmeyen]) assert.equal((await ekle(operator, 'events', k)).durum, 200);
    assert.equal((await ekle(yetkisiz, 'events', reddedilen)).durum, 200);
    const izleyici = await kisiKur('izleyici1', ['arkon.yansima-oku']);
    type Liste = { satirlar: (Record<string, unknown> & { sonuc: string; neden: string | null; emirId: number | null; kayit: { cid: string; tur: string } })[]; toplam: number | null; sayfa: number; sayfaBoyu: number };
    const liste = await istek<Liste>(izleyici, 'GET', '/arkon/tmi-yansimalari?sayfaBoyu=200');
    assert.equal(liste.durum, 200, JSON.stringify(liste.govde));
    const bul = (cid: unknown) => liste.govde.satirlar.find((x) => x.kayit.cid === cid);
    assert.equal(bul(yazilan['cid']), undefined, 'yazılan listede yok');
    assert.deepEqual([bul(eslenmeyen['cid'])?.sonuc, bul(eslenmeyen['cid'])?.emirId], ['eslenemedi', null]);
    const r = bul(reddedilen['cid']);
    assert.equal(r?.sonuc, 'reddedildi');
    assert.equal(r.emirId, emir);
    assert.ok((r.neden ?? '').length > 0);
    assert.ok(!('kisi' in r) && !('sonHata' in r), 'kişi ve iç hata özeti dönmez');
    assert.equal(r.kayit.tur, 'events');
    const sadece = await istek<Liste>(izleyici, 'GET', '/arkon/tmi-yansimalari?sonuc=reddedildi&sayfaBoyu=200');
    assert.ok(sadece.govde.satirlar.length > 0 && sadece.govde.satirlar.every((x) => x.sonuc === 'reddedildi'));
    const sayfali = await istek<Liste>(izleyici, 'GET', '/arkon/tmi-yansimalari?sayfaBoyu=1&sayfa=2');
    assert.deepEqual([sayfali.govde.satirlar.length, sayfali.govde.sayfa, sayfali.govde.sayfaBoyu], [1, 2, 1]);
    assert.equal(sayfali.govde.toplam, liste.govde.toplam);
    assert.equal((await istek(izleyici, 'GET', '/arkon/tmi-yansimalari?sonuc=yazildi')).durum, 400);
    assert.equal((await istek(operator, 'GET', '/arkon/tmi-yansimalari')).durum, 403);
    assert.equal((await app.inject({ method: 'GET', url: '/api/arkon/tmi-yansimalari' })).statusCode, 401);
  });

  test('CORE\'a yazılamayanlar listesinde veri kapsamı (#243): kısıtlı kişi yalnız kendi iş merkezinin kayıtlarını görür, sayı da süzülür; bekleyende iç hata yerine kullanıcı nedeni', async () => {
    await yeniIstasyon();
    const benimMerkez = merkezId;
    const benimKod = istasyonKodu;
    const benim = await emirAc();
    await yeniIstasyon();
    const baskaKod = istasyonKodu;
    const baskasi = await emirAc();
    const kendi = sayim(benim, 'good', 2, { machine: benimKod });
    const yabanci = sayim(baskasi, 'good', 3, { machine: baskaKod });
    const konumsuz = olay(benim, 'none');
    for (const k of [kendi, yabanci]) assert.equal((await ekle(operator, 'counts', k)).durum, 200);
    assert.equal((await ekle(operator, 'events', konumsuz)).durum, 200);
    const kisitli = await kisiKur('izleyici2', ['arkon.yansima-oku']);
    const kisi = await vt().tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'izleyici2'");
    assert.equal((await istek(yonetici, 'POST', `/kisi-is-merkezleri/${kisi?.id}/belirle`, { isMerkeziIdleri: [benimMerkez] })).durum, 200);
    type Liste = { satirlar: (Record<string, unknown> & { sonuc: string; neden: string | null; kayit: { cid: string } })[]; toplam: number | null };
    const cidler = (l: Liste) => l.satirlar.map((x) => x.kayit.cid);
    // Bekleyen ve kurulum satırı varsayılan olarak gizlenir (TA2); kapsam gizlenenler gösterilince de aynıdır.
    const dar = (await istek<Liste>(kisitli, 'GET', '/arkon/tmi-yansimalari?sayfaBoyu=200&gizlenenler=true')).govde;
    assert.ok(cidler(dar).includes(String(kendi['cid'])));
    assert.ok(!cidler(dar).includes(String(yabanci['cid'])), 'kapsam dışı iş merkezinin kaydı görünmez');
    assert.ok(!cidler(dar).includes(String(konumsuz['cid'])), 'konumsuz kayıt kısıtlı kişiye görünmez');
    assert.equal(dar.toplam, dar.satirlar.length, 'sayı da süzülür');
    const bekleyen = dar.satirlar.find((x) => x.kayit.cid === kendi['cid']);
    assert.deepEqual([bekleyen?.sonuc, bekleyen?.neden], ['bekliyor', SAYIM_ERTELEME]);
    assert.ok(bekleyen && !('kisi' in bekleyen) && !('sonHata' in bekleyen));
    // Karşı örnek: kapsamsız kişi üçünü de görür.
    const genis = (await istek<Liste>(yonetici, 'GET', '/arkon/tmi-yansimalari?sayfaBoyu=200&gizlenenler=true')).govde;
    for (const k of [kendi, yabanci, konumsuz]) assert.ok(cidler(genis).includes(String(k['cid'])), String(k['cid']));
  });

  test('CORE\'a yazılamayanlar ayıklanır (TA2): beklenen türler varsayılan olarak listede yok, tür başına sayılır; gösterilince türüyle gelir, tabloda durur', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const planli = await emirAc();
    await yeniIstasyon();
    const bitecek = await emirAc();
    const izleyici = await kisiKur('izleyici3', ['arkon.yansima-oku']);
    type Liste = {
      satirlar: { sonuc: string; neden: string | null; gizliTur: string | null; kayit: { cid: string } }[]; toplam: number | null;
      gizlenenler: { kod: string; ad: string; adet: number }[];
    };
    const oku = async (ek = '') => (await istek<Liste>(izleyici, 'GET', `/arkon/tmi-yansimalari?sayfaBoyu=200${ek}`)).govde;
    const once = await oku();
    assert.deepEqual(once.gizlenenler.map((g) => g.kod), GIZLI_YANSIMA_TURLERI.map((t) => t.kod), 'her tür sayısıyla, sıfır da olsa');
    await ekle(operator, 'events', olay(emir, 'running'));
    await ekle(operator, 'events', olay(bitecek, 'running'));
    await ekle(operator, 'events', olay(bitecek, 'done'));
    const gizliler: [Record<string, unknown>, string, string][] = [
      [olay(emir, 'setup'), 'events', 'kurulum-bosta'],
      [olay(emir, 'none'), 'events', 'kurulum-bosta'],
      [olay(emir, 'running'), 'events', 'zaten-calisiyor'],
      [sayim(emir, 'good', 0), 'counts', 'sifir-sayim'],
      [olay(bitecek, 'queued'), 'events', 'kuyruk-degisiklik-yok'],
      [olay(bitecek, 'done'), 'events', 'zaten-bitmis'],
      [sayim(planli, 'good', 2), 'counts', 'bekliyor'],
    ];
    for (const [k, tur] of gizliler) assert.equal((await ekle(operator, tur, k)).durum, 200);
    // Görünür kalanlar: yetki reddi ve nedensiz duruş.
    const yetki = olay(emir, 'paused');
    await ekle(yetkisiz, 'events', yetki);
    const nedensiz = olay(emir, 'stopped');
    await ekle(operator, 'events', nedensiz);
    const sonra = await oku();
    const cidler = sonra.satirlar.map((x) => x.kayit.cid);
    for (const [k, , kod] of gizliler) assert.ok(!cidler.includes(String(k['cid'])), `${kod} gizli`);
    for (const k of [yetki, nedensiz]) assert.ok(cidler.includes(String(k['cid'])), 'görünür satır listede');
    assert.ok(sonra.satirlar.every((x) => x.gizliTur === null));
    const fark = (kod: string) => (sonra.gizlenenler.find((g) => g.kod === kod)?.adet ?? 0) - (once.gizlenenler.find((g) => g.kod === kod)?.adet ?? 0);
    for (const kod of new Set(gizliler.map(([, , kod]) => kod))) assert.equal(fark(kod), gizliler.filter(([, , g]) => g === kod).length, kod);
    assert.equal(sonra.toplam, sonra.satirlar.length);
    // Gösterilince gizli satırlar türünün adıyla gelir; tür SQL'de ve kuraldaki işlevde aynıdır. Satırlar silinmemiştir.
    const tumu = await oku('&gizlenenler=true');
    const adlar = new Map(GIZLI_YANSIMA_TURLERI.map((t) => [t.kod, t.ad]));
    for (const [k, , kod] of gizliler) {
      const satir = tumu.satirlar.find((x) => x.kayit.cid === k['cid']);
      assert.equal(satir?.gizliTur, adlar.get(kod), kod);
      const ham = await yansimaAyrinti(String(k['cid']));
      assert.equal(gizliYansimaTuru(ham?.sonuc ?? '', ham?.neden ?? null), kod, kod);
    }
    assert.deepEqual(tumu.gizlenenler, sonra.gizlenenler, 'sayılar gösterme seçiminden bağımsız');
    assert.equal(tumu.toplam, (sonra.toplam ?? 0) + sonra.gizlenenler.reduce((t, g) => t + g.adet, 0));
    // Durum süzgeci sayılara da uygulanır.
    const bekleyen = await oku('&sonuc=bekliyor');
    assert.equal(bekleyen.satirlar.length, 0);
    assert.ok(bekleyen.gizlenenler.every((g) => g.kod === 'bekliyor' || g.adet === 0));
  });

  test('bitmiş emre yeniden gelen bitirme (T2) ret değildir: "eslenemedi" ve emir değişmez; başlamamış emre bitirme yine "reddedildi"', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    await ekle(operator, 'events', olay(emir, 'running'));
    const ilk = olay(emir, 'done');
    await ekle(operator, 'events', ilk);
    assert.equal((await yansima(String(ilk['cid'])))?.sonuc, 'yazildi');
    const bitis = (await emirOku(emir)).bitis;
    const yine = olay(emir, 'done');
    assert.equal((await ekle(operator, 'events', yine)).durum, 200);
    assert.deepEqual(await yansima(String(yine['cid'])), { sonuc: 'eslenemedi', neden: BITMIS_BITIR, emir_id: emir });
    const e = await emirOku(emir);
    assert.deepEqual([e.durum, e.bitis], ['bitti', bitis]);
    // Karşı örnek: planlı emre bitirme TMI durum kuralıyla reddedilir.
    const planli = await emirAc();
    const erken = olay(planli, 'done');
    await ekle(operator, 'events', erken);
    assert.equal((await yansima(String(erken['cid'])))?.sonuc, 'reddedildi');
    assert.equal((await emirOku(planli)).durum, 'planli');
  });

  test('yetki yalnız oturumdan: terminal.uret yoksa yansıma "reddedildi: yetki" olur ve Arkon kaydı yazılır; istemcinin kişi alanı yansımayı etkilemez', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const r = olay(emir, 'running', { userName: 'Deneme Yönetici', by: 'Deneme Yönetici' });
    assert.equal((await ekle(yetkisiz, 'events', r)).durum, 200);
    assert.equal(await kayitSayisi(String(r['cid'])), 1);
    const y = await yansima(String(r['cid']));
    assert.equal(y?.sonuc, 'reddedildi');
    assert.match(y?.neden ?? '', /yetki/i);
    assert.equal((await emirOku(emir)).durum, 'planli');
    // aynı olay yetkili kişiyle kabul
    const k = olay(emir, 'running', { userName: 'Deneme Yönetici', by: 'Deneme Yönetici' });
    assert.equal((await ekle(operator, 'events', k)).durum, 200);
    assert.equal((await yansima(String(k['cid'])))?.sonuc, 'yazildi');
    assert.equal((await emirOku(emir)).durum, 'basladi');
    // TMI kaydındaki kişi oturumdaki kişidir
    // gövdede başkasının adı olsa da TMI kaydındaki kişi oturumdaki kişidir (TMI ucunun cevabından okunur)
    const kayitlar = (await istek<EmirAyrintiCevabi>(yonetici, 'GET', `/uretim-emirleri/${emir}`)).govde.kayitlar;
    assert.ok(kayitlar.length > 0);
    assert.deepEqual([...new Set(kayitlar.map((x) => x.kisi.ad))], ['Deneme op1']);
  });

  test('yinelenen kayıt CORE\'u ikinci kez çağırmaz; eşzamanlı aynı kayıt tek yansıma ve tek sayım üretir', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    await ekle(operator, 'events', olay(emir, 'running'));
    const s = sayim(emir, 'good', 2);
    assert.equal((await ekle(operator, 'counts', s)).govde.eklenen, 1);
    assert.equal((await ekle(operator, 'counts', s)).govde.eklenen, 0);
    assert.equal(await onayliSaglam(emir), 2);
    const e = olay(emir, 'paused');
    assert.equal((await ekle(operator, 'events', e)).govde.eklenen, 1);
    assert.equal((await ekle(operator, 'events', e)).govde.eklenen, 0);
    // çalışırken eşzamanlı aynı sayım: tek yansıma
    await ekle(operator, 'events', olay(emir, 'running'));
    const es = sayim(emir, 'good', 3);
    const cevaplar = await Promise.all(Array.from({ length: 6 }, () => ekle(operator, 'counts', es)));
    assert.equal(cevaplar.reduce((t, c) => t + (c.govde.eklenen ?? 0), 0), 1);
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id WHERE k.cid = $1', [es['cid']]))?.n, 1);
    assert.equal((await emirOku(emir)).canli?.saglam, 5);
  });

  // TMI tarafında hata (kural reddi değil) üretmek için test tetikleyicisi: verilen tabloya yazım, koşul sağlanınca hata fırlatır. Varsayılan kod
  // serileştirmedir (geçici, sınırsız denenir); "hatali"ya düşmesi gereken testler geçici olmayan P0001 verir.
  // AFTER: satır yazıldıktan SONRA hata (TMI yazdı ama komut cevap veremedi durumu).
  async function hataTetikleyicisiKur(
    ad: string, tablo: string, kosul: string, hataKodu = '40001', mesaj = "'deneme: gecici hata'", an: 'BEFORE' | 'AFTER' = 'BEFORE',
  ): Promise<() => Promise<void>> {
    await ortam?.sahip.sorgu(`CREATE OR REPLACE FUNCTION ${ad}() RETURNS trigger LANGUAGE plpgsql AS $f$
      BEGIN IF ${kosul} THEN RAISE EXCEPTION ${mesaj} USING ERRCODE = '${hataKodu}'; END IF; RETURN NEW; END $f$`);
    await ortam?.sahip.sorgu(`CREATE TRIGGER ${ad} ${an} INSERT ON ${tablo} FOR EACH ROW EXECUTE FUNCTION ${ad}()`);
    return async () => { await ortam?.sahip.sorgu(`DROP TRIGGER ${ad} ON ${tablo}`); };
  }
  // Yeniden deneme aralığını beklemeden denenebilir yap (aralık denemeyle uzar).
  const denemeyeHazirla = () => vt().sorgu("UPDATE arkon_tmi_yansima SET son_deneme = now() - interval '2 hours' WHERE sonuc = 'bekliyor'");
  // Başka emirlerin birikmişini istek değil arka plan işi işler (KD-007); tetik o işin tek turudur.
  const tetikle = async (): Promise<string> => {
    const is = isler.find((i) => i.ad === 'arkon-yansima-yineleyici');
    if (is === undefined) throw new Error('iş yok');
    return isiBirKezCalistir(vt(), is);
  };
  const yansimaAyrinti = async (c: string) => vt().tek<{ sonuc: string; neden: string | null; deneme: number; son_hata: string | null; kisi_id: number }>(
    'SELECT y.sonuc, y.neden, y.deneme, y.son_hata, y.kisi_id FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id WHERE k.cid = $1', [c]);

  test('geçici hata: istek 200, Arkon kaydı durur, yansıma "bekliyor"; hata kalkınca sonraki istek yansımayı yazar ve sayım tam bir kez yazılır', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    await ekle(operator, 'events', olay(emir, 'running'));
    const kaldir = await hataTetikleyicisiKur('yansima_gecici', 'uretim_sayimi', 'NEW.adet = 123');
    const tetik = sayim(emir, 'good', 123);
    try {
      assert.equal((await ekle(operator, 'counts', tetik)).durum, 200);
      assert.equal(await kayitSayisi(String(tetik['cid'])), 1);
      const y = await yansimaAyrinti(String(tetik['cid']));
      assert.deepEqual([y?.sonuc, y?.deneme, y?.kisi_id], ['bekliyor', 1, operatorId]);
      assert.match(y?.son_hata ?? '', /gecici hata/);
      assert.equal((await emirOku(emir)).canli?.saglam, 0);
      // aralık dolmadan yeniden denenmez
      await tetikle();
      assert.equal((await yansimaAyrinti(String(tetik['cid'])))?.deneme, 1);
    } finally {
      await kaldir();
    }
    await denemeyeHazirla();
    assert.equal(await tetikle(), 'tamam');
    assert.deepEqual((await yansimaAyrinti(String(tetik['cid'])))?.sonuc, 'yazildi');
    assert.equal(await onayliSaglam(emir), 123);
    await denemeyeHazirla();
    await tetikle();
    assert.equal((await emirOku(emir)).canli?.saglam, 123, 'ikinci kez yazılmaz');
  });

  test('eşzamanlı işleyiciler aynı bekleyen satırı iki kez yazmaz', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    await ekle(operator, 'events', olay(emir, 'running'));
    const kaldir = await hataTetikleyicisiKur('yansima_gecici2', 'uretim_sayimi', 'NEW.adet = 124');
    const bekleyen = sayim(emir, 'good', 124);
    try {
      assert.equal((await ekle(operator, 'counts', bekleyen)).durum, 200);
    } finally {
      await kaldir();
    }
    await denemeyeHazirla();
    // Arka plan turu ve aynı emrin kendi istekleri aynı satırı birlikte işlemeye çalışır.
    const [turlar, istekler] = await Promise.all([
      Promise.all(Array.from({ length: 4 }, () => tetikle())),
      Promise.all(Array.from({ length: 4 }, () => ekle(operator, 'events', olay(emir, 'running')))),
    ]);
    for (const x of turlar) assert.notEqual(x, 'bekliyor');
    for (const x of istekler) assert.equal(x.durum, 200);
    assert.equal((await yansimaAyrinti(String(bekleyen['cid'])))?.sonuc, 'yazildi');
    assert.equal(await onayliSaglam(emir), 124);
  });

  test('sıra korunur: bekleyen başlat varken sonraki sayım önce yazılmaz; hata kalkınca ikisi sırayla yazılır', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const kaldir = await hataTetikleyicisiKur('yansima_gecici3', 'uretim_kaydi', `NEW.emir_id = ${emir}`);
    const baslat = olay(emir, 'running');
    const sayimi = sayim(emir, 'good', 9);
    try {
      assert.equal((await ekle(operator, 'events', baslat)).durum, 200);
      assert.equal((await ekle(operator, 'counts', sayimi)).durum, 200);
      await denemeyeHazirla();
      await tetikle();
      assert.equal((await yansimaAyrinti(String(baslat['cid'])))?.sonuc, 'bekliyor');
      assert.equal((await yansimaAyrinti(String(sayimi['cid'])))?.sonuc, 'bekliyor');
      assert.equal((await yansimaAyrinti(String(sayimi['cid'])))?.deneme, 0, 'öndeki bekliyorken sonraki denenmez');
      assert.equal((await emirOku(emir)).durum, 'planli');
    } finally {
      await kaldir();
    }
    await denemeyeHazirla();
    await tetikle();
    assert.equal((await yansimaAyrinti(String(baslat['cid'])))?.sonuc, 'yazildi');
    assert.equal((await yansimaAyrinti(String(sayimi['cid'])))?.sonuc, 'yazildi');
    await ilkParcaOnay(emir);
    const e = await emirOku(emir);
    assert.deepEqual([e.durum, e.canli?.saglam], ['basladi', 9]);
  });

  test('yeniden denemede komutu yapan kişi kayıt anındaki kişidir ve yetkisi güncel çözülür: yetkisi kalkmışsa ya da pasifse "reddedildi"', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    await ekle(operator, 'events', olay(emir, 'running'));
    const gecici = await kisiKur('op5', ['arkon.operator', 'sayfa.arkon', 'terminal.uret']);
    const gecici2 = await kisiKur('op6', ['arkon.operator', 'sayfa.arkon', 'terminal.uret']);
    const kaldir = await hataTetikleyicisiKur('yansima_gecici4', 'uretim_sayimi', 'NEW.adet IN (11, 12, 13)');
    const a = sayim(emir, 'scrap', 11, { reason: hurdaKodu });
    const b = sayim(emir, 'good', 12);
    const d = sayim(emir, 'good', 13);
    try {
      for (const [cerez, satir] of [[gecici, a], [gecici2, b], [operator, d]] as const) assert.equal((await ekle(cerez, 'counts', satir)).durum, 200);
    } finally {
      await kaldir();
    }
    // op6 artık yetkisiz, op5 yetkili kalır; yeniden denemeyi YÖNETİCİ tetikler
    const op6 = await vt().tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'op6'");
    await vt().sorgu("DELETE FROM rol_islemi WHERE islem = 'terminal.uret' AND rol_id = (SELECT id FROM rol WHERE kod = 'gecici_op6')");
    await vt().sorgu('UPDATE kisi SET aktif = false WHERE id = (SELECT id FROM kisi WHERE kullanici_adi = $1)', ['op1']);
    await denemeyeHazirla();
    await tetikle();
    assert.equal((await yansimaAyrinti(String(a['cid'])))?.sonuc, 'yazildi');
    const yb = await yansimaAyrinti(String(b['cid']));
    assert.equal(yb?.sonuc, 'reddedildi');
    assert.match(yb?.neden ?? '', /yetki/i);
    const yd = await yansimaAyrinti(String(d['cid']));
    assert.equal(yd?.sonuc, 'reddedildi', 'pasifleşen kişi');
    assert.match(yd?.neden ?? '', /yetki/i);
    await vt().sorgu("UPDATE kisi SET aktif = true WHERE kullanici_adi = 'op1'");
    assert.notEqual(op6?.id, undefined);
    // TMI kaydındaki kişi, tetikleyen yönetici değil kayıt anındaki kişidir
    const kayitlar = (await istek<EmirAyrintiCevabi>(yonetici, 'GET', `/uretim-emirleri/${emir}`)).govde.kayitlar;
    assert.ok(kayitlar.some((k) => k.kisi.ad === 'Deneme op5'));
    assert.ok(kayitlar.every((k) => k.kisi.ad !== 'Deneme Yönetici'));
    const son = (await emirOku(emir)).canli;
    assert.deepEqual([son?.hurda, son?.saglam], [11, 0]);
  });

  test('sunucu yeniden başlasa da bekleyenler kaybolmaz: yeni uygulama örneği tablodaki bekleyeni işler', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    await ekle(operator, 'events', olay(emir, 'running'));
    const kaldir = await hataTetikleyicisiKur('yansima_gecici5', 'uretim_sayimi', 'NEW.adet = 125');
    const bekleyen = sayim(emir, 'good', 125);
    try {
      assert.equal((await ekle(operator, 'counts', bekleyen)).durum, 200);
    } finally {
      await kaldir();
    }
    await denemeyeHazirla();
    const ikinci = await uygulamaKur({ vt: vt(), ayar: (ortam as TestVeritabani).ayar, kimlik: kimlikCozucu(vt()), denetle: denetimYaz, tekrar: tekrarDeposu });
    try {
      // Emrin kendi yeni kaydı birikmişini işler (başka emirlerinkini arka plan işi işler).
      const r = await ikinci.inject({ method: 'POST', url: '/api/arkon/kayitlar/events/ekle', headers: { cookie: operator }, payload: { satirlar: [olay(emir, 'running')], kaynak: 'y1' } });
      assert.equal(r.statusCode, 200);
    } finally {
      await ikinci.close();
    }
    assert.equal((await yansimaAyrinti(String(bekleyen['cid'])))?.sonuc, 'yazildi');
    assert.equal(await onayliSaglam(emir), 125);
  });

  test('veri kapsamı, Arkon katmanı: kısıtlı operatör başka iş merkezinin emrine yazamaz (403, Arkon kaydı da yok); kendi emri yazılır', async () => {
    const kisitli = await kisiKur('op3', ['arkon.operator', 'sayfa.arkon', 'terminal.uret']);
    const kisitliKisi = await vt().tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'op3'");
    await yeniIstasyon();
    const benimMerkez = merkezId;
    const benimKod = istasyonKodu;
    const benim = await emirAc();
    // UE20: kısıtlı kişi yalnız kendi istasyonunda yetkindir.
    await vt().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [kisitliKisi?.id, istasyonId]);
    await yeniIstasyon();
    const baskasi = await emirAc();
    const r = await istek(yonetici, 'POST', `/kisi-is-merkezleri/${kisitliKisi?.id}/belirle`, { isMerkeziIdleri: [benimMerkez] });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    // paket kimliği başka iş merkezinin emrine çözülür: Arkon kapsam denetimi yakalar
    for (const satir of [olay(baskasi, 'running'), olay(baskasi, 'running', { machine: benimKod }), olay(baskasi, 'running', { machine: benimKod, wc: 'YOK' })]) {
      assert.equal((await ekle(kisitli, 'events', satir)).durum, 403, JSON.stringify(satir));
      assert.equal(await kayitSayisi(String(satir['cid'])), 0);
    }
    assert.equal((await emirOku(baskasi)).durum, 'planli');
    const kendi = olay(benim, 'running', { machine: benimKod });
    assert.equal((await ekle(kisitli, 'events', kendi)).durum, 200);
    assert.equal((await yansima(String(kendi['cid'])))?.sonuc, 'yazildi');
    assert.equal((await emirOku(benim)).durum, 'basladi');
  });

  test('KD-003: paket listesi açık emrin paketi için emir okumaz, kapanmış emirlerin durumunu tek sorguda okur; taslak pakete yazımda kapsam bütün açık emirleri kurmadan çözülür', async () => {
    const sayimli = (db: Db, sayilan: { sql: string; p: readonly unknown[] }[]): Db => ({
      sorgu: (sql, p) => { sayilan.push({ sql, p: p ?? [] }); return db.sorgu(sql, p); },
      tek: (sql, p) => { sayilan.push({ sql, p: p ?? [] }); return db.tek(sql, p); },
    } as Db);
    await yeniIstasyon();
    const benimMerkez = merkezId;
    const benimKod = istasyonKodu;
    const acik1 = await emirAc();
    const acik2 = await emirAc();
    const iptal = await emirAc();
    const iptal2 = await emirAc();
    for (const id of [acik1, acik2, iptal, iptal2]) {
      const y = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(id)}/yaz`, { taban: 0, govde: { id: pk(id), status: 'draft', machine: benimKod }, kaynak: 'k3' });
      assert.equal(y.durum, 200, JSON.stringify(y.govde));
    }
    for (const id of [iptal, iptal2]) await iptalYaz(id);
    const yon = { id: yoneticiId, ad: 'Deneme Yönetici', islemler: ['arkon.yonetici'] as never };
    const okunan: { sql: string; p: readonly unknown[] }[] = [];
    const liste = (await vt().tx((db) => belgeler(sayimli(db, okunan), yon, 'pkgs'))).map((b) => b.kimlik);
    assert.ok(liste.includes(pk(acik1)) && liste.includes(pk(acik2)) && !liste.includes(pk(iptal)) && !liste.includes(pk(iptal2)));
    const tekTek = okunan.filter((q) => /FROM uretim_emri e WHERE e\.id = \$1/.test(q.sql)).map((q) => q.p[0]);
    assert.deepEqual(tekTek, [], `emir tek tek okundu: ${tekTek.join(',')}`);
    const toplu = okunan.filter((q) => /SELECT id, durum FROM uretim_emri WHERE id = ANY/.test(q.sql));
    assert.equal(toplu.length, 1, 'kapanmış emirlerin durumu tek sorguda okunmalı');
    // Değişiklik emri kararı (4943) açık emirlerin zincirinden okunur: paket başına değil, liste başına tek sorgu
    const zincir = okunan.filter((q) => /WITH RECURSIVE acik\(id\)/.test(q.sql)).map((q) => q.p[0] as number[]).filter((idler) => idler.includes(acik1) || idler.includes(acik2));
    assert.equal(zincir.length, 1, 'açık emirlerin karar zinciri tek sorguda okunmalı');
    const sorulan = (toplu[0]?.p[0] ?? []) as number[];
    assert.ok(sorulan.includes(iptal) && sorulan.includes(iptal2), `kapanmış emirler sorulmalı: ${sorulan.join(',')}`);
    assert.ok(!sorulan.includes(acik1) && !sorulan.includes(acik2), `açık emir soruldu: ${sorulan.join(',')}`);

    await kisiKur('pl3', ['arkon.planlama', 'sayfa.arkon']);
    const pl = await vt().tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'pl3'");
    assert.equal((await istek(yonetici, 'POST', `/kisi-is-merkezleri/${pl?.id}/belirle`, { isMerkeziIdleri: [benimMerkez] })).durum, 200);
    const planci = { id: pl?.id ?? 0, ad: 'Deneme pl3', islemler: ['arkon.planlama'] as never };
    const taslak = await emirAc();
    await yeniIstasyon();
    const baskaTaslak = await emirAc();
    const yazilan: { sql: string; p: readonly unknown[] }[] = [];
    const cevap = await vt().tx((db) => belgeYaz(sayimli(db, yazilan), planci, 'pkgs', pk(taslak), { taban: 0, govde: { id: pk(taslak), status: 'draft', machine: benimKod }, kaynak: 'k3' }));
    assert.equal(cevap.sonuc, 'yazildi');
    const listeleme = yazilan.filter((q) => /FROM uretim_emri/.test(q.sql) && !/e\.id = \$1/.test(q.sql));
    assert.deepEqual(listeleme.map((q) => q.sql), [], 'taslak pakete yazım açık emirleri listelememeli');
    await assert.rejects(
      vt().tx((db) => belgeYaz(db, planci, 'pkgs', pk(baskaTaslak), { taban: 0, govde: { id: pk(baskaTaslak), status: 'draft', machine: benimKod }, kaynak: 'k3' })),
      (h: { durum?: number }) => h.durum === 403,
    );
    await assert.rejects(vt().tx((db) => belgeSil(db, planci, 'pkgs', pk(baskaTaslak), { kaynak: 'k3', taban: 0 })), (h: { durum?: number }) => h.durum === 403);
  });

  test('veri kapsamı, CORE katmanı: Arkon paketi kendi istasyonuna kayıtlı ama emir başka iş merkezindeyse Arkon kaydı yazılır, yansıma "reddedildi" olur ve emir değişmez', async () => {
    const kisitli = await kisiKur('op7', ['arkon.operator', 'sayfa.arkon', 'terminal.uret']);
    const kisi = await vt().tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'op7'");
    await yeniIstasyon();
    const benimMerkez = merkezId;
    const benimKod = istasyonKodu;
    await yeniIstasyon();
    const baskasi = await emirAc();
    assert.equal((await istek(yonetici, 'POST', `/kisi-is-merkezleri/${kisi?.id}/belirle`, { isMerkeziIdleri: [benimMerkez] })).durum, 200);
    // Arkon'daki paket kaydı emri kendi istasyonunda gösterir: Arkon kapsam denetimi geçer, TMI kapsamı yakalamalıdır
    const paket = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(baskasi)}/yaz`, { taban: 0, govde: { id: pk(baskasi), machine: benimKod }, kaynak: 'y1' });
    assert.equal(paket.durum, 200, JSON.stringify(paket.govde));
    const satir = olay(baskasi, 'running', { machine: benimKod });
    assert.equal((await ekle(kisitli, 'events', satir)).durum, 200);
    assert.equal(await kayitSayisi(String(satir['cid'])), 1);
    const y = await yansima(String(satir['cid']));
    assert.equal(y?.sonuc, 'reddedildi');
    assert.ok((y?.neden ?? '').length > 0);
    assert.equal((await emirOku(baskasi)).durum, 'planli');
  });

  test('yeniden denemede GÜNCEL kapsam geçerlidir: kayıttan sonra kişinin iş merkezi kısıtı değişirse yansıma "reddedildi" olur', async () => {
    const kisitli = await kisiKur('op8', ['arkon.operator', 'sayfa.arkon', 'terminal.uret']);
    const kisi = await vt().tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'op8'");
    await yeniIstasyon();
    const benimMerkez = merkezId;
    const benimKod = istasyonKodu;
    const emir = await emirAc();
    // UE20: kısıtlı kişi yalnız kendi istasyonunda yetkindir.
    await vt().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [kisi?.id, istasyonId]);
    await yeniIstasyon();
    const digerMerkez = merkezId;
    assert.equal((await istek(yonetici, 'POST', `/kisi-is-merkezleri/${kisi?.id}/belirle`, { isMerkeziIdleri: [benimMerkez] })).durum, 200);
    assert.equal((await ekle(kisitli, 'events', olay(emir, 'running', { machine: benimKod }))).durum, 200);
    const kaldir = await hataTetikleyicisiKur('yansima_kapsam', 'uretim_sayimi', "NEW.adet = 150");
    const s = sayim(emir, 'good', 150, { machine: benimKod });
    try {
      assert.equal((await ekle(kisitli, 'counts', s)).durum, 200);
    } finally {
      await kaldir();
    }
    assert.equal((await yansima(String(s['cid'])))?.sonuc, 'bekliyor');
    // Yetkinlik iş merkezi kapsamını genişlettiği için kişinin kendi istasyonundaki yetkinliği de kalkar.
    await vt().sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1', [kisi?.id]);
    assert.equal((await istek(yonetici, 'POST', `/kisi-is-merkezleri/${kisi?.id}/belirle`, { isMerkeziIdleri: [digerMerkez] })).durum, 200);
    await denemeyeHazirla();
    await tetikle();
    const y = await yansima(String(s['cid']));
    assert.equal(y?.sonuc, 'reddedildi');
    assert.equal((await emirOku(emir)).canli?.saglam, 0);
  });

  test('kısıttan doğan ret kayıt noktasında kalır: aynı istasyonda eşzamanlı iki emir başlatılınca biri yazılır biri reddedilir, iki Arkon kaydı da durur', async () => {
    for (let tur = 0; tur < 4; tur += 1) {
      await yeniIstasyon();
      const a = await emirAc();
      const b = await emirAc();
      const satirlar = [olay(a, 'running'), olay(b, 'running')];
      const c = await Promise.all(satirlar.map((s) => ekle(operator, 'events', s)));
      for (const x of c) assert.equal(x.durum, 200, `tur ${tur}: ${JSON.stringify(x.govde)}`);
      const sonuclar = (await Promise.all(satirlar.map((s) => yansima(String(s['cid']))))).map((y) => y?.sonuc).sort();
      assert.deepEqual(sonuclar, ['reddedildi', 'yazildi'], `tur ${tur}`);
      for (const s of satirlar) assert.equal(await kayitSayisi(String(s['cid'])), 1);
    }
  });

  test('tek seferlik sayım sınırı CORE ucundakiyle aynıdır: aşan sayım "reddedildi", sınırdaki yazılır', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    await ekle(operator, 'events', olay(emir, 'running'));
    for (const satir of [sayim(emir, 'good', 2_000_000), sayim(emir, 'good', -2_000_000), sayim(emir, 'scrap', 1_000_001, { reason: hurdaKodu })]) {
      assert.equal((await ekle(operator, satir['kind'] === 'good' || satir['kind'] === 'scrap' ? 'counts' : 'events', satir)).durum, 200);
      const y = await yansima(String(satir['cid']));
      assert.equal(y?.sonuc, 'reddedildi', JSON.stringify(satir));
      assert.match(y?.neden ?? '', /1000000/);
    }
    assert.equal((await emirOku(emir)).canli?.saglam, 0);
  });

  test('paket kimliği kanoniktir: tmi-ue-00<id> ve başka yazımlar eşlenemez', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    await ekle(operator, 'events', olay(emir, 'running'));
    for (const pkgId of [`tmi-ue-00${emir}`, `tmi-ue-${emir}x`, `TMI-UE-${emir}`, ` tmi-ue-${emir}`, `tmi-ue-+${emir}`]) {
      const s = { cid: cid(), pkgId, kind: 'good', delta: 1 };
      assert.equal((await ekle(operator, 'counts', s)).durum, 200);
      assert.equal((await yansima(s.cid))?.sonuc, 'eslenemedi', pkgId);
    }
    assert.equal((await emirOku(emir)).canli?.saglam, 0);
  });

  const topluEkle = (cerez: string, tur: string, satirlar: Record<string, unknown>[]) =>
    istek<{ eklenen: number }>(cerez, 'POST', `/arkon/kayitlar/${tur}/ekle`, { satirlar, kaynak: 'y1' });
  const bekleyenSayisi = async (emir: number): Promise<number> =>
    (await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM arkon_tmi_yansima WHERE sonuc = 'bekliyor' AND emir_id = $1", [emir]))?.n ?? -1;
  const calisanEmir = async (): Promise<number> => {
    await yeniIstasyon();
    const e = await emirAc();
    await ekle(operator, 'events', olay(e, 'running'));
    return e;
  };

  test('aynı emre eşzamanlı farklı kayıtlar: hepsi 200 ve kayıtlı, CORE sayacı toplama eşit, bekleyen kalmaz (12 tur x 3)', async () => {
    const emir = await calisanEmir();
    const cidler: string[] = [];
    for (let tur = 0; tur < 12; tur += 1) {
      const satirlar = Array.from({ length: 3 }, () => sayim(emir, 'good', 1));
      cidler.push(...satirlar.map((s) => String(s['cid'])));
      const c = await Promise.all(satirlar.map((s) => ekle(operator, 'counts', s)));
      for (const x of c) assert.equal(x.durum, 200, `tur ${tur}: ${JSON.stringify(x.govde)}`);
    }
    for (const c of cidler) assert.equal(await kayitSayisi(c), 1, c);
    assert.equal(await onayliSaglam(emir), 36);
    assert.equal(await bekleyenSayisi(emir), 0);
  });

  test('emir kilidi başka bağlantıda tutuluyorsa istek düşmez: Arkon kaydı yazılır, yansıma "bekliyor" kalır, kilit bırakılınca işlenir', async () => {
    const emir = await calisanEmir();
    const s = sayim(emir, 'good', 3);
    await vt().tx(async (db) => {
      await islemKilidiAl(db, `arkon-yansima-emir-${emir}`);
      const c = await ekle(operator, 'counts', s);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(await kayitSayisi(String(s['cid'])), 1);
      assert.equal((await yansima(String(s['cid'])))?.sonuc, 'bekliyor');
      assert.equal((await emirOku(emir)).canli?.saglam, 0);
    });
    await tetikle();
    assert.equal((await yansima(String(s['cid'])))?.sonuc, 'yazildi');
    assert.equal(await onayliSaglam(emir), 3);
  });

  // A11 (bağlamada kapanacak): emir başına bekleme 2 sn; istek başına toplam bütçe yoksa üç kilitli emir isteği 6 sn bekletir.
  test('istek başına kilit bekleme bütçesi: üç emrin kilidi tutuluyorsa istek bütçe dolunca döner, kayıtlar yazılır ve bekliyor kalır', async () => {
    const emirler = [await calisanEmir(), await calisanEmir(), await calisanEmir()];
    const satirlar = emirler.map((e) => sayim(e, 'good', 1));
    await vt().tx(async (db) => {
      for (const e of emirler) await islemKilidiAl(db, `arkon-yansima-emir-${e}`);
      const t0 = Date.now();
      const c = await istek<{ eklenen: number }>(operator, 'POST', '/arkon/kayitlar/counts/ekle', { satirlar, kaynak: 'y1' });
      const sure = Date.now() - t0;
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.ok(sure < ISTEK_KILIT_BUTCESI_MS + 1500, `istek ${sure} ms bekledi`);
      for (const s of satirlar) assert.equal((await yansima(String(s['cid'])))?.sonuc, 'bekliyor');
    });
    await tetikle();
    for (const s of satirlar) assert.equal((await yansima(String(s['cid'])))?.sonuc, 'yazildi');
  });

  // A11: emrin işlemesini saran korumaliIsle doğrudan ölçülür: kayıt noktası dışındaki hata (sonuç yazımı) isteği düşürmez, TMI yazımı geri alınır.
  test('sonuç yazımı düşerse istek düşmez: Arkon kaydı yazılır, CORE yazımı geri alınır, yansıma bekliyor; hata kalkınca tam bir kez yazılır', async () => {
    const emir = await calisanEmir();
    const s = sayim(emir, 'good', 7);
    await ortam?.sahip.sorgu(`CREATE OR REPLACE FUNCTION yansima_sonuc_hatasi() RETURNS trigger LANGUAGE plpgsql AS $f$
      BEGIN IF NEW.sonuc = 'yazildi' THEN RAISE EXCEPTION 'deneme: sonuc yazilamadi' USING ERRCODE = 'P0001'; END IF; RETURN NEW; END $f$`);
    await ortam?.sahip.sorgu('CREATE TRIGGER yansima_sonuc_hatasi BEFORE UPDATE ON arkon_tmi_yansima FOR EACH ROW EXECUTE FUNCTION yansima_sonuc_hatasi()');
    try {
      const c = await ekle(operator, 'counts', s);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(await kayitSayisi(String(s['cid'])), 1);
      assert.equal((await yansima(String(s['cid'])))?.sonuc, 'bekliyor');
      assert.equal((await emirOku(emir)).canli?.saglam, 0);
    } finally {
      await ortam?.sahip.sorgu('DROP TRIGGER yansima_sonuc_hatasi ON arkon_tmi_yansima');
    }
    await tetikle();
    assert.equal((await yansima(String(s['cid'])))?.sonuc, 'yazildi');
    assert.equal(await onayliSaglam(emir), 7);
  });

  test('noktadan önceki okuma hatası isteği düşürmez: Arkon kaydı yazılır, yansıma "bekliyor" (deneme 1); hata kalkınca işlenir', async () => {
    const emir = await calisanEmir();
    const rol = (await vt().tek<{ r: string }>('SELECT current_user::text AS r'))?.r ?? '';
    const s = olay(emir, 'stopped', { reason: durusKodu });
    await ortam?.sahip.sorgu(`REVOKE SELECT ON durus_nedeni FROM "${rol}"`);
    try {
      const c = await ekle(operator, 'events', s);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal(await kayitSayisi(String(s['cid'])), 1);
      const y = await yansimaAyrinti(String(s['cid']));
      assert.deepEqual([y?.sonuc, y?.deneme], ['bekliyor', 1]);
      assert.match(y?.son_hata ?? '', /42501/);
    } finally {
      await ortam?.sahip.sorgu(`GRANT SELECT ON durus_nedeni TO "${rol}"`);
    }
    await denemeyeHazirla();
    await tetikle();
    assert.equal((await yansima(String(s['cid'])))?.sonuc, 'yazildi');
    assert.equal((await emirOku(emir)).canli?.calisma, 'durdu');
  });

  test('uretim_emri okuması kuyruğa alırken süre aşımına düşerse istek düşmez: Arkon kaydı yazılır, yansıma "bekliyor" kalır, kilit kalkınca işlenir', async () => {
    const emir = await calisanEmir();
    const s = sayim(emir, 'good', 4);
    await vt().tx(async (db) => {
      await db.sorgu('LOCK TABLE uretim_emri IN ACCESS EXCLUSIVE MODE');
      const c = await ekle(operator, 'counts', s);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    });
    assert.equal(await kayitSayisi(String(s['cid'])), 1);
    assert.equal((await yansimaAyrinti(String(s['cid'])))?.sonuc, 'bekliyor');
    await denemeyeHazirla();
    await tetikle();
    assert.equal((await yansima(String(s['cid'])))?.sonuc, 'yazildi');
    assert.equal(await onayliSaglam(emir), 4);
  });

  test('iki isteğin kilitleri ters sırada istemesi kilitlenme yapmaz: kilitler emir kimliğine göre artan sırada alınır (10 tur)', async () => {
    const e1 = await calisanEmir();
    const e2 = await calisanEmir();
    let toplam = 0;
    for (let tur = 0; tur < 10; tur += 1) {
      const a = [sayim(e1, 'good', 1), sayim(e2, 'good', 1)];
      const b = [sayim(e2, 'good', 1), sayim(e1, 'good', 1)];
      const c = await Promise.all([topluEkle(operator, 'counts', a), topluEkle(operator, 'counts', b)]);
      for (const x of c) assert.equal(x.durum, 200, `tur ${tur}: ${JSON.stringify(x.govde)}`);
      toplam += 2;
      for (const s of [...a, ...b]) assert.equal(await kayitSayisi(String(s['cid'])), 1);
    }
    // Yük altında kilit beklemesi dolabilir; o satır denenmeden bekliyor kalır (tasarım). Kilitlenme ise denenmiş satırda hata bırakırdı.
    const denenen = await vt().tek<{ n: number }>(
      'SELECT count(*)::int AS n FROM arkon_tmi_yansima WHERE emir_id IN ($1, $2) AND (deneme > 0 OR son_hata IS NOT NULL)', [e1, e2]);
    assert.equal(denenen?.n, 0);
    for (let i = 0; i < 3 && await bekleyenSayisi(e1) + (await bekleyenSayisi(e2)) > 0; i += 1) {
      await denemeyeHazirla();
      await tetikle();
    }
    assert.equal(await onayliSaglam(e1), toplam);
    assert.equal(await onayliSaglam(e2), toplam);
    assert.equal(await bekleyenSayisi(e1) + (await bekleyenSayisi(e2)), 0);
  });

  test('süpürme açlığa uğramaz: aralığı dolmamış 10 emrin ardındaki 11. emrin bekleyeni işlenir', async () => {
    const kaldir = await hataTetikleyicisiKur('yansima_aclik', 'uretim_sayimi', 'NEW.adet IN (140, 141)');
    const takilanlar: number[] = [];
    let son = 0;
    try {
      for (let i = 0; i < 11; i += 1) {
        const e = await calisanEmir();
        takilanlar.push(e);
        assert.equal((await ekle(operator, 'counts', sayim(e, 'good', 140))).durum, 200);
        assert.equal(await bekleyenSayisi(e), 1);
      }
      son = await calisanEmir();
      assert.equal((await ekle(operator, 'counts', sayim(son, 'good', 141))).durum, 200);
      assert.equal(await bekleyenSayisi(son), 1);
    } finally {
      await kaldir();
    }
    // yalnız son emrin bekleyeni denemeye hazır; öncekiler aralık beklerken sayı sınırını doldurur
    await vt().sorgu("UPDATE arkon_tmi_yansima SET son_deneme = now() - interval '2 hours' WHERE emir_id = $1 AND sonuc = 'bekliyor'", [son]);
    await tetikle();
    assert.equal(await bekleyenSayisi(son), 0);
    assert.equal(await onayliSaglam(son), 141);
    for (const e of takilanlar) assert.equal(await bekleyenSayisi(e), 1);
  });

  test('KD-007: istek yalnız kendi emrinin birikmişini işler; başka emrin denemeye hazır bekleyenini arka plan turu işler', async () => {
    const baska = await calisanEmir();
    const kaldir = await hataTetikleyicisiKur('yansima_kd007', 'uretim_sayimi', 'NEW.adet = 161');
    try {
      assert.equal((await ekle(operator, 'counts', sayim(baska, 'good', 161))).durum, 200);
    } finally {
      await kaldir();
    }
    await denemeyeHazirla();
    const kendi = await calisanEmir();
    assert.equal((await ekle(operator, 'counts', sayim(kendi, 'good', 7))).durum, 200);
    assert.equal(await bekleyenSayisi(kendi), 0);
    assert.equal(await bekleyenSayisi(baska), 1, 'istek başka emrin birikmişini işledi');
    assert.equal(await tetikle(), 'tamam');
    assert.equal(await bekleyenSayisi(baska), 0);
    assert.equal(await onayliSaglam(baska), 161);
  });

  test('KD-006: arka plan turu dış hatayı yutmaz, zamanlayıcıya düşer', async () => {
    await ortam?.sahip.sorgu('ALTER TABLE arkon_tmi_yansima RENAME TO arkon_tmi_yansima_kd006');
    try {
      await assert.rejects(tetikle());
    } finally {
      await ortam?.sahip.sorgu('ALTER TABLE arkon_tmi_yansima_kd006 RENAME TO arkon_tmi_yansima');
    }
    assert.equal(await tetikle(), 'tamam');
  });

  test('KD-006: işleme geri alınırsa nedeni bekleyen satırın son hatasına yazılır, deneme sayılmaz; sayım ertelemesi işareti korunur', async () => {
    const emir = await calisanEmir();
    // Geçici hata satır başına yakalanır; yakalayan yazım da düşerse hata emrin işlemesini geri aldırır (satır dışı hata).
    await ortam?.sahip.sorgu(`CREATE OR REPLACE FUNCTION yansima_kd006() RETURNS trigger LANGUAGE plpgsql AS $f$
      BEGIN IF NEW.deneme > OLD.deneme THEN RAISE EXCEPTION 'deneme: satır dışı hata' USING ERRCODE = 'P0001'; END IF; RETURN NEW; END $f$`);
    await ortam?.sahip.sorgu('CREATE TRIGGER yansima_kd006 BEFORE UPDATE ON arkon_tmi_yansima FOR EACH ROW EXECUTE FUNCTION yansima_kd006()');
    const kaldir = await hataTetikleyicisiKur('yansima_kd006_sayim', 'uretim_sayimi', 'NEW.adet = 162');
    const s = sayim(emir, 'good', 162);
    try {
      assert.equal((await ekle(operator, 'counts', s)).durum, 200);
    } finally {
      await kaldir();
      await ortam?.sahip.sorgu('DROP TRIGGER yansima_kd006 ON arkon_tmi_yansima');
    }
    const y = await yansimaAyrinti(String(s['cid']));
    assert.equal(y?.sonuc, 'bekliyor');
    assert.equal(y?.deneme, 0);
    assert.match(y?.son_hata ?? '', /P0001.*satır dışı hata/);
    await vt().sorgu("UPDATE arkon_tmi_yansima SET son_hata = $2 WHERE emir_id = $1 AND sonuc = 'bekliyor'", [emir, SAYIM_ERTELEME]);
    await bekleyenlereNedenYaz(vt(), emir, 'x', SAYIM_ERTELEME);
    assert.equal((await yansimaAyrinti(String(s['cid'])))?.son_hata, SAYIM_ERTELEME);
    await denemeyeHazirla();
    await tetikle();
    assert.equal((await yansimaAyrinti(String(s['cid'])))?.sonuc, 'yazildi');
  });

  test('bekleyen ve yazılamayan sorguları büyük tabloda tablo taraması yapmaz: 20 bin sonuçlanmış satırda kısmi indeks kullanılır', async () => {
    const emir = await calisanEmir();
    // Toplu veri sahip bağlantısıyla yazılır: istek bağlantısının sorgu süresi sınırı yavaş ortamda (yabancı anahtar denetimi satır başına) aşılıyordu.
    await ortam?.sahip.sorgu(
      `INSERT INTO arkon_kayit (tur, cid, zaman, govde, kisi_id) SELECT 'counts', 'toplu-' || g, now(), '{}'::jsonb, $1 FROM generate_series(1, 20000) g`, [operatorId]);
    await ortam?.sahip.sorgu(
      `INSERT INTO arkon_tmi_yansima (kayit_id, kayit_zaman, emir_id, kisi_id, sonuc) SELECT id, zaman, $1, kisi_id, 'yazildi' FROM arkon_kayit WHERE cid LIKE 'toplu-%'`, [emir]);
    await ortam?.sahip.sorgu('ANALYZE arkon_tmi_yansima');
    await ortam?.sahip.sorgu('ANALYZE arkon_kayit');
    // A11: "TMI'ye yazılamayanlar" sayımı (sonuc <> 'yazildi') da tabloyu taramaz.
    const sayim = yansimaSayimParametreleri({ sonuc: null, yasak: { merkez: [], istasyon: [], makine: [] }, izinli: null, gizli: [], gizlileriGoster: true });
    // Sıralı tarama yalnız bu işlemde pahalı sayılır: kısmi indeks sorgu koşuluyla eşleşiyorsa planlayıcı onu seçer. Böylece sonuç
    // ortamın istatistiğine değil indeksin koşuluna bağlıdır (borç BK11). Kısmi indekslerden biri aranır, çünkü sıralı tarama kapalıyken
    // eşleşmeyen sorgu birincil anahtarın tam taramasına düşer.
    for (const [sql, param] of [[BEKLEYEN_EMIRLER_SQL, [10]], [BEKLEYEN_YANSIMALAR_SQL, [emir]], [YANSIMA_SAYIM_SQL, sayim]] as const) {
      const plan = await vt().tx(async (db) => {
        await db.sorgu('SET LOCAL enable_seqscan = off');
        return JSON.stringify(await db.sorgu(`EXPLAIN (FORMAT JSON) ${sql}`, param));
      });
      assert.ok(!/"Node Type":"Seq Scan"[^}]*"Relation Name":"arkon_tmi_yansima"/.test(plan), plan.slice(0, 600));
      assert.match(plan, /"Index Name":"arkon_tmi_yansima_(bekleyen|yazilmayan)_idx"/);
    }
  });

  test('KD-005: paket ve emir süzgeçli kayıt okumaları (ilk parça kapısı, kayıt listesi) 20 bin olay satırında türü taramaz', async () => {
    await ortam?.sahip.sorgu(
      `INSERT INTO arkon_kayit (tur, cid, zaman, paket_id, emir_no, govde, kisi_id)
       SELECT 'events', 'kd5-' || g, now() - g * interval '1 second', 'kd5-p' || (g % 400), 'KD5-' || (g % 300), '{"state":"running"}'::jsonb, $1
         FROM generate_series(1, 20000) g`, [operatorId]);
    await ortam?.sahip.sorgu('ANALYZE arkon_kayit');
    const bos = { merkez: [], istasyon: [], makine: [] };
    const liste = (emirNo: string | null, paketId: string | null) =>
      ['events', null, null, null, null, emirNo, paketId, null, 5000, bos.merkez, bos.istasyon, bos.makine, false, [], [], []];
    for (const [sql, param] of [[PARCA_SAGLAMI_SQL, ['kd5-p7', null]], [KAYITLAR_SQL, liste(null, 'kd5-p7')], [KAYITLAR_SQL, liste('KD5-7', null)]] as const) {
      // arkon_kayit aylık bölümlüdür (1765): tam tarama denetimi her bölüme uygulanır, dizin bölümün adını taşır. Boş bölümde
      // (gelecek aylar) sıralı tarama bedelsiz görünür; bu işlemde pahalı sayılır ki sonuç istatistiğe değil dizine bağlı olsun:
      // dizini sorguya uymayan bölüm yine sıralı taramaya düşer ve yakalanır.
      const plan = await vt().tx(async (db) => {
        await db.sorgu('SET LOCAL enable_seqscan = off');
        return JSON.stringify(await db.sorgu(`EXPLAIN (FORMAT JSON) ${sql}`, param as unknown[]));
      });
      assert.ok(!/"Node Type":"Seq Scan"[^}]*"Relation Name":"arkon_kayit(_y\d{4}m\d{2}|_varsayilan)?"/.test(plan), plan.slice(0, 600));
      assert.match(plan, /"Index Name":"arkon_kayit_(y\d{4}m\d{2}_|varsayilan_)?(tur_)?(paket|emir)(_id|_no)?(_zaman)?_idx"/);
    }
  });

  test('geçici olmayan bilinmeyen hata 5 denemeden sonra "hatali" olur ve emrin sonraki bekleyenleri işlenir; geçici hata (serileştirme) sınırsız denenir', async () => {
    const emir = await calisanEmir();
    const kaldir = await hataTetikleyicisiKur('yansima_kalici', 'uretim_sayimi', 'NEW.adet = 131', 'P0001');
    const kotu = sayim(emir, 'good', 131);
    const sonraki = sayim(emir, 'good', 7);
    try {
      assert.equal((await ekle(operator, 'counts', kotu)).durum, 200);
      assert.equal((await ekle(operator, 'counts', sonraki)).durum, 200);
      for (let i = 2; i <= 4; i += 1) {
        await denemeyeHazirla();
        await tetikle();
        assert.deepEqual([(await yansimaAyrinti(String(kotu['cid'])))?.sonuc, (await yansimaAyrinti(String(kotu['cid'])))?.deneme], ['bekliyor', i]);
        assert.equal((await yansima(String(sonraki['cid'])))?.sonuc, 'bekliyor', 'öndeki bekliyorken ardındaki işlenmez');
      }
      await denemeyeHazirla();
      await tetikle();
      const y = await yansimaAyrinti(String(kotu['cid']));
      assert.equal(y?.sonuc, 'hatali');
      assert.ok((y?.neden ?? '').length > 0);
      assert.equal((await yansima(String(sonraki['cid'])))?.sonuc, 'yazildi');
      assert.equal(await onayliSaglam(emir), 7);
      // hatalı satır yeniden denenmez
      await denemeyeHazirla();
      await tetikle();
      assert.equal((await yansimaAyrinti(String(kotu['cid'])))?.deneme, 5);
    } finally {
      await kaldir();
    }
    const emir2 = await calisanEmir();
    const gecici = await hataTetikleyicisiKur('yansima_serilestirme', 'uretim_sayimi', 'NEW.adet = 132', '40001');
    const s = sayim(emir2, 'good', 132);
    try {
      assert.equal((await ekle(operator, 'counts', s)).durum, 200);
      for (let i = 2; i <= 8; i += 1) {
        await denemeyeHazirla();
        await tetikle();
        assert.deepEqual([(await yansimaAyrinti(String(s['cid'])))?.sonuc, (await yansimaAyrinti(String(s['cid'])))?.deneme], ['bekliyor', i]);
      }
    } finally {
      await gecici();
    }
  });

  test('son_hata ve neden reddedilen değeri taşımaz: veri biçimi hatasında (sınıf 22) değer yazılmaz', async () => {
    const emir = await calisanEmir();
    const kaldir = await hataTetikleyicisiKur('yansima_deger', 'uretim_sayimi', 'NEW.adet = 137', '22003', "'deger tasan: %', NEW.adet");
    const s = sayim(emir, 'good', 137);
    try {
      assert.equal((await ekle(operator, 'counts', s)).durum, 200);
    } finally {
      await kaldir();
    }
    const y = await yansimaAyrinti(String(s['cid']));
    assert.equal(y?.sonuc, 'bekliyor');
    assert.ok(!(y?.son_hata ?? '').includes('137'), y?.son_hata ?? '');
    assert.match(y?.son_hata ?? '', /22003/);
  });

  // Yeniden kuyruğa alma (#243).
  const yansimaId = async (c: string): Promise<number> =>
    (await vt().tek<{ id: number }>('SELECT y.id::float8 AS id FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id WHERE k.cid = $1', [c]))?.id ?? -1;
  const yenidenDene = async (cerez: string, c: string) =>
    istek<{ sonuc: string; neden: string | null; mesaj?: string }>(cerez, 'POST', `/arkon/tmi-yansimalari/${await yansimaId(c)}/yeniden-dene`);
  // Kayıt gönderilir ve gerçek yoldan (5 deneme) "hatali" olur; tetikleyici çağıran kaldırır.
  async function hataliYap(tur: string, satir: Record<string, unknown>): Promise<void> {
    assert.equal((await ekle(operator, tur, satir)).durum, 200);
    for (let i = 2; i <= 5; i += 1) {
      await denemeyeHazirla();
      await tetikle();
    }
    assert.equal((await yansimaAyrinti(String(satir['cid'])))?.sonuc, 'hatali');
  }
  let yenileyici = '';
  const yenileyiciAl = async (): Promise<string> => (yenileyici ||= await kisiKur('yenileyici1', ['arkon.yansima-yeniden']));

  test('yeniden deneme: aynı satır iki kez denendi, emirde tek sayım var; CORE yazıp hata veren deneme geri alınmıştır', async () => {
    const cerez = await yenileyiciAl();
    const emir = await calisanEmir();
    // Sayım satırı YAZILDIKTAN sonra hata: komut cevap veremez. Kayıt noktası yazımı geri alır, "yazıldı ama cevap alınamadı" kalmaz.
    const kaldir = await hataTetikleyicisiKur('yeniden_sonra', 'uretim_sayimi', 'NEW.adet = 161', 'P0001', "'deneme: yazdiktan sonra hata'", 'AFTER');
    const s = sayim(emir, 'good', 161);
    try {
      await hataliYap('counts', s);
    } finally {
      await kaldir();
    }
    assert.equal((await emirOku(emir)).canli?.saglam, 0, 'hatali olan beş denemenin hiçbiri CORE sayımı bırakmadı');
    const ilk = await yenidenDene(cerez, String(s['cid']));
    assert.deepEqual([ilk.durum, ilk.govde.sonuc], [200, 'yazildi'], JSON.stringify(ilk.govde));
    const ikinci = await yenidenDene(cerez, String(s['cid']));
    assert.equal(ikinci.durum, 409, 'yazılmış satır yeniden kuyruğa alınmaz');
    await denemeyeHazirla();
    await tetikle();
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_sayimi WHERE emir_id = $1 AND adet = 161', [emir]))?.n, 1);
    assert.equal(await onayliSaglam(emir), 161, 'emirde tek sayım');
  });

  test('yeniden deneme eşzamanlı iki istekte tek kez yürür: biri 200, öteki 409; emirde tek sayım', async () => {
    const cerez = await yenileyiciAl();
    const emir = await calisanEmir();
    const kaldir = await hataTetikleyicisiKur('yeniden_eszaman', 'uretim_sayimi', 'NEW.adet = 162', 'P0001');
    const s = sayim(emir, 'good', 162);
    try {
      await hataliYap('counts', s);
    } finally {
      await kaldir();
    }
    const cevaplar = await Promise.all([yenidenDene(cerez, String(s['cid'])), yenidenDene(cerez, String(s['cid']))]);
    assert.deepEqual(cevaplar.map((c) => c.durum).sort(), [200, 409], JSON.stringify(cevaplar.map((c) => c.govde)));
    assert.equal(await onayliSaglam(emir), 162);
  });

  test('yeniden deneme izni ve ret: işlemsiz kişi 403; yalnız "hatali" alınır (reddedildi, bekliyor, eşlenemedi 409); bulunmayan 404', async () => {
    const cerez = await yenileyiciAl();
    const cam = await kisiKur('cam_yeniden', ['arkon.hazirlik', 'sayfa.arkon', 'arkon.yansima-oku']);
    const emir = await calisanEmir();
    const kaldir = await hataTetikleyicisiKur('yeniden_izin', 'uretim_sayimi', 'NEW.adet = 163', 'P0001');
    const hatali = sayim(emir, 'good', 163);
    try {
      await hataliYap('counts', hatali);
    } finally {
      await kaldir();
    }
    for (const kisi of [operator, cam]) assert.equal((await yenidenDene(kisi, String(hatali['cid']))).durum, 403);
    assert.equal((await yansimaAyrinti(String(hatali['cid'])))?.sonuc, 'hatali', 'reddedilen istek satırı değiştirmez');
    const reddedilen = olay(emir, 'running');
    const eslenmeyen = olay(emir, 'setup');
    assert.equal((await ekle(digerOperator, 'events', reddedilen)).durum, 200);
    assert.equal((await ekle(operator, 'events', eslenmeyen)).durum, 200);
    const planli = await emirAc();
    const bekleyen = sayim(planli, 'good', 4);
    assert.equal((await ekle(operator, 'counts', bekleyen)).durum, 200);
    for (const [k, sonuc] of [[reddedilen, 'reddedildi'], [eslenmeyen, 'eslenemedi'], [bekleyen, 'bekliyor']] as const) {
      const c = await yenidenDene(cerez, String(k['cid']));
      assert.equal(c.durum, 409, `${sonuc}: ${JSON.stringify(c.govde)}`);
      assert.equal((await yansimaAyrinti(String(k['cid'])))?.sonuc, sonuc);
    }
    assert.equal((await istek(cerez, 'POST', '/arkon/tmi-yansimalari/999999999/yeniden-dene')).durum, 404);
    assert.equal((await app.inject({ method: 'POST', url: '/api/arkon/tmi-yansimalari/1/yeniden-dene' })).statusCode, 401);
    // Kabul: işlemi olan kişi aynı satırı alır.
    assert.deepEqual((await yenidenDene(cerez, String(hatali['cid']))).govde.sonuc, 'yazildi');
  });

  // 3167 b: kişi kendi reddedilen sayımını yeniden dener; arkon.yansima-yeniden gerekmez. Başkasının kaydı görünmez (404), sayım yazamayan rol 403.
  test('3167 b: kendi reddedilen sayımı yeniden deneme: sahiplik, rol, çift sayım koruması, tek yazım', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const baska = await emirAc();
    const baska2 = await emirAc();
    const sahip = ortam!.sahip;
    await sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['YNS-DNM-']);
    const kimlik = `yns-dnm-${(sayac += 1)}`;
    const hm = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'YNS-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [kimlik, sayac, JSON.stringify({ id: kimlik, com: { ad: 'Deneme çubuk' } }), yoneticiId]))!.no;
    const lot = (await sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3) RETURNING id', [hm, yoneticiId, `LT-${kimlik}`]))!.id;
    const kartAc = async (e: number) => (await sahip.tek<{ id: number }>(
      'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id) VALUES ($1, 1, $2, $3, $4) RETURNING id', [e, hm, lot, yoneticiId]))!.id;
    const yabanci = await kartAc(baska);
    const yabanci2 = await kartAc(baska2);
    const kendi = (c: string, cerez = operator) =>
      istek<{ sonuc: string; neden: string | null; mesaj?: string }>(cerez, 'POST', `/arkon/kayitlar/counts/${encodeURIComponent(c)}/yeniden-dene`);
    assert.equal((await ekle(operator, 'events', olay(emir, 'running'))).durum, 200);

    const eski = sayim(emir, 'good', 3, { refakatPartisiId: yabanci });
    assert.equal((await ekle(operator, 'counts', eski)).durum, 200);
    assert.equal((await yansima(String(eski['cid'])))?.sonuc, 'reddedildi');
    const sonraki = sayim(emir, 'good', 1);
    assert.equal((await ekle(operator, 'counts', sonraki)).durum, 200);
    assert.equal((await yansima(String(sonraki['cid'])))?.sonuc, 'yazildi');
    const yeni = sayim(emir, 'good', 4, { refakatPartisiId: yabanci2 });
    assert.equal((await ekle(operator, 'counts', yeni)).durum, 200);
    assert.equal((await yansima(String(yeni['cid'])))?.sonuc, 'reddedildi');

    // Aynı adımda sonradan sayılmış: eski sayım denenmez, satır değişmez.
    const d1 = await kendi(String(eski['cid']));
    assert.equal(d1.durum, 409, JSON.stringify(d1.govde));
    assert.match(String(d1.govde.mesaj), /sonradan yeniden sayım/);
    assert.equal((await yansima(String(eski['cid'])))?.sonuc, 'reddedildi');

    // Başkasının kaydı yok sayılır; sayım yazamayan Arkon rolü 403; oturumsuz 401.
    assert.equal((await kendi(String(yeni['cid']), digerOperator)).durum, 404);
    const cam = await kisiKur('cam_kendi', ['arkon.hazirlik', 'sayfa.arkon']);
    assert.equal((await kendi(String(yeni['cid']), cam)).durum, 403);
    assert.equal((await app.inject({ method: 'POST', url: `/api/arkon/kayitlar/counts/${String(yeni['cid'])}/yeniden-dene` })).statusCode, 401);
    assert.equal((await kendi('yok-boyle-bir-kayit')).durum, 404);
    assert.equal((await yansima(String(yeni['cid'])))?.sonuc, 'reddedildi', 'reddedilen istek satırı değiştirmez');

    // Neden ortadan kalktı (kart bu emre geçti): eşzamanlı iki istekten biri yazar, adet bir kez girer.
    const once = await onayliSaglam(emir);
    await sahip.sorgu('UPDATE stok_refakat_partisi SET uretim_emri_id = $1 WHERE id = $2', [emir, yabanci2]);
    const cevaplar = await Promise.all([kendi(String(yeni['cid'])), kendi(String(yeni['cid']))]);
    assert.deepEqual(cevaplar.map((c) => c.durum).sort(), [200, 409], JSON.stringify(cevaplar.map((c) => c.govde)));
    assert.equal(cevaplar.find((c) => c.durum === 200)?.govde.sonuc, 'yazildi');
    assert.equal(await onayliSaglam(emir), (once ?? 0) + 4);
    assert.equal((await yansima(String(yeni['cid'])))?.sonuc, 'yazildi');
    assert.equal((await kendi(String(yeni['cid']))).durum, 409, 'yazılmış sayım yeniden denenmez');

    // Sonradan sayım emir kilidi altında sorulur: kilit beklenirken aynı emre giren sayım da eski sayımı durdurur.
    const gecSayim = sayim(emir, 'good', 2, { refakatPartisiId: yabanci });
    assert.equal((await ekle(operator, 'counts', gecSayim)).durum, 200);
    assert.equal((await yansima(String(gecSayim['cid'])))?.sonuc, 'reddedildi');
    let tutuldu: () => void = () => undefined;
    const kilitTutuldu = new Promise<void>((coz) => { tutuldu = coz; });
    const kilitli = sahip.tx(async (db) => {
      await islemKilidiAl(db, `arkon-yansima-emir-${emir}`);
      const kopya = await db.tek<{ id: number; kisi_id: number }>(
        `INSERT INTO arkon_kayit (tur, cid, zaman, makine, is_merkezi, emir_no, paket_id, madde_id, govde, kisi_id, istasyon_id, is_merkezi_id, varis)
         SELECT tur, $2, zaman, makine, is_merkezi, emir_no, paket_id, madde_id, govde, kisi_id, istasyon_id, is_merkezi_id, now() FROM arkon_kayit WHERE cid = $1
         RETURNING id::float8 AS id, kisi_id`, [String(gecSayim['cid']), cid()]);
      await db.sorgu("INSERT INTO arkon_tmi_yansima (kayit_id, kayit_zaman, emir_id, kisi_id, sonuc) VALUES ($1, (SELECT zaman FROM arkon_kayit WHERE id = $1), $2, $3, 'bekliyor')", [kopya!.id, emir, kopya!.kisi_id]);
      tutuldu();
      await new Promise((coz) => setTimeout(coz, 600));
    });
    await kilitTutuldu;
    const [kilitSonrasi] = await Promise.all([kendi(String(gecSayim['cid'])), kilitli]);
    assert.equal(kilitSonrasi.durum, 409, JSON.stringify(kilitSonrasi.govde));
    assert.match(String(kilitSonrasi.govde.mesaj), /sonradan yeniden sayım/);
    assert.equal((await yansima(String(gecSayim['cid'])))?.sonuc, 'reddedildi');

    // Kapsam: kişinin iş merkezi kısıtı sonradan daralırsa kendi sayımı da bulunamaz (404, 409 değil); satır değişmez.
    await yeniIstasyon();
    try {
      assert.equal((await istek(yonetici, 'POST', `/kisi-is-merkezleri/${operatorId}/belirle`, { isMerkeziIdleri: [merkezId] })).durum, 200);
      assert.equal((await kendi(String(gecSayim['cid']))).durum, 404);
      assert.equal((await yansima(String(gecSayim['cid'])))?.sonuc, 'reddedildi');
    } finally {
      assert.equal((await istek(yonetici, 'POST', `/kisi-is-merkezleri/${operatorId}/belirle`, { isMerkeziIdleri: [] })).durum, 200);
    }
    assert.equal((await kendi(String(gecSayim['cid']))).durum, 409, 'kısıt kalkınca satır yine görülür');
  });

  test('yeniden deneme sıra koruması: emrin sonraki durum kaydı yazılmışsa eski durum kaydı 409 ve emir değişmez; sonrası yoksa yazılır', async () => {
    const cerez = await yenileyiciAl();
    const emir = await calisanEmir();
    const kaldir = await hataTetikleyicisiKur('yeniden_sira', 'uretim_olayi', `NEW.emir_id = ${emir}`, 'P0001');
    const duraklat = olay(emir, 'paused');
    try {
      await hataliYap('events', duraklat);
    } finally {
      await kaldir();
    }
    assert.equal((await ekle(operator, 'events', olay(emir, 'stopped', { reason: durusKodu }))).durum, 200);
    assert.equal((await emirOku(emir)).canli?.calisma, 'durdu');
    const ret = await yenidenDene(cerez, String(duraklat['cid']));
    assert.equal(ret.durum, 409, JSON.stringify(ret.govde));
    assert.match(String(ret.govde.mesaj), /sonraki durum kayıtları yazıldı/);
    assert.equal((await yansimaAyrinti(String(duraklat['cid'])))?.sonuc, 'hatali');
    assert.equal((await emirOku(emir)).canli?.calisma, 'durdu', 'emir değişmez');
    // Kabul: sonrası yazılmamış durum kaydı yeniden denenir ve yazılır.
    const emir2 = await calisanEmir();
    const kaldir2 = await hataTetikleyicisiKur('yeniden_sira2', 'uretim_olayi', `NEW.emir_id = ${emir2}`, 'P0001');
    const duraklat2 = olay(emir2, 'paused');
    try {
      await hataliYap('events', duraklat2);
    } finally {
      await kaldir2();
    }
    assert.deepEqual((await yenidenDene(cerez, String(duraklat2['cid']))).govde.sonuc, 'yazildi');
    assert.equal((await emirOku(emir2)).canli?.calisma, 'durakli');
  });

  test('yeniden denemede veri kapsamı listedekiyle aynı: kısıtlı kişi başka iş merkezinin satırını 404 alır (satır değişmez), kendi iş merkezininkini alır', async () => {
    await yeniIstasyon();
    const benimMerkez = merkezId;
    const benimKod = istasyonKodu;
    const benim = await emirAc();
    await yeniIstasyon();
    const baskaKod = istasyonKodu;
    const baskasi = await emirAc();
    for (const e of [benim, baskasi]) await ekle(operator, 'events', olay(e, 'running'));
    const kaldir = await hataTetikleyicisiKur('yeniden_kapsam', 'uretim_sayimi', 'NEW.adet = 164', 'P0001');
    const kendi = sayim(benim, 'good', 164, { machine: benimKod });
    const yabanci = sayim(baskasi, 'good', 164, { machine: baskaKod });
    try {
      await hataliYap('counts', kendi);
      await hataliYap('counts', yabanci);
    } finally {
      await kaldir();
    }
    const kisitli = await kisiKur('yenileyici2', ['arkon.yansima-yeniden']);
    const kisi = await vt().tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'yenileyici2'");
    assert.equal((await istek(yonetici, 'POST', `/kisi-is-merkezleri/${kisi?.id}/belirle`, { isMerkeziIdleri: [benimMerkez] })).durum, 200);
    assert.equal((await yenidenDene(kisitli, String(yabanci['cid']))).durum, 404);
    assert.equal((await yansimaAyrinti(String(yabanci['cid'])))?.sonuc, 'hatali');
    assert.equal((await emirOku(baskasi)).canli?.saglam, 0);
    assert.equal((await yenidenDene(kisitli, String(kendi['cid']))).govde.sonuc, 'yazildi');
    assert.equal(await onayliSaglam(benim), 164);
  });

  describe('toplu istek', () => {
    const toplu = (cerez: string, tur: string, satirlar: Record<string, unknown>[]) =>
      istek<{ eklenen: number }>(cerez, 'POST', `/arkon/kayitlar/${tur}/ekle`, { satirlar, kaynak: 'y1' });

    test('aynı kimlik tek istekte iki kez gelirse tek sayım yazılır; bir satırın beklemesi ötekileri bozmaz', async () => {
      await yeniIstasyon();
      const calisan = await emirAc();
      await ekle(operator, 'events', olay(calisan, 'running'));
      const s = sayim(calisan, 'good', 4);
      assert.equal((await toplu(operator, 'counts', [s, s])).govde.eklenen, 1);
      assert.equal(await onayliSaglam(calisan), 4);
      await yeniIstasyon();
      const planli = await emirAc();
      const iyi = sayim(calisan, 'good', 1);
      const kotu = sayim(planli, 'good', 1);
      const iyi2 = sayim(calisan, 'good', 2);
      assert.equal((await toplu(operator, 'counts', [iyi, kotu, iyi2])).govde.eklenen, 3);
      assert.deepEqual(
        await Promise.all([iyi, kotu, iyi2].map(async (x) => (await yansima(String(x['cid'])))?.sonuc)),
        ['yazildi', 'bekliyor', 'yazildi'],
      );
      assert.equal((await emirOku(calisan)).canli?.saglam, 7);
      assert.equal((await emirOku(planli)).durum, 'planli');
    });

    test('toplu istekte geçici hata Arkon kayıtlarını geri almaz: sıra korunur, öndeki bekleyince ardındakiler bekler; hata kalkınca aynı isteğin yeniden gönderimi bekleyenleri yazar', async () => {
      await yeniIstasyon();
      const emir = await emirAc();
      await ekle(operator, 'events', olay(emir, 'running'));
      const satirlar = [sayim(emir, 'good', 5), sayim(emir, 'good', 123), sayim(emir, 'good', 6)];
      const kaldir = await hataTetikleyicisiKur('yansima_toplu', 'uretim_sayimi', 'NEW.adet = 123');
      try {
        assert.equal((await toplu(operator, 'counts', satirlar)).govde.eklenen, 3);
        for (const s of satirlar) assert.equal(await kayitSayisi(String(s['cid'])), 1);
        assert.deepEqual(
          await Promise.all(satirlar.map(async (s) => (await yansima(String(s['cid'])))?.sonuc)),
          ['yazildi', 'bekliyor', 'bekliyor'],
        );
        assert.equal(await onayliSaglam(emir), 5);
      } finally {
        await kaldir();
      }
      await denemeyeHazirla();
      assert.equal((await toplu(operator, 'counts', satirlar)).govde.eklenen, 0);
      assert.equal((await emirOku(emir)).canli?.saglam, 134);
      for (const s of satirlar) assert.equal((await yansima(String(s['cid'])))?.sonuc, 'yazildi');
      assert.equal((await toplu(operator, 'counts', satirlar)).govde.eklenen, 0);
      assert.equal((await emirOku(emir)).canli?.saglam, 134);
    });
  });

  // Arka plan işi (#299): istek olmadan aynı süpürme. Tur, zamanlayıcının kullandığı tek çalıştırma işleviyle koşar.
  const yineleyici = isler.find((i) => i.ad === 'arkon-yansima-yineleyici');
  const turKos = async (): Promise<string> => {
    if (yineleyici === undefined) throw new Error('iş yok');
    return isiBirKezCalistir(vt(), yineleyici);
  };
  const iz = async (c: string) => vt().tek<{ sonuc: string; deneme: number; son_deneme: Date | null }>(
    'SELECT y.sonuc, y.deneme, y.son_deneme FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id WHERE k.cid = $1', [c]);
  async function bekleyenKur(adet: number, ad: string): Promise<{ emir: number; c: string }> {
    const emir = await calisanEmir();
    const s = sayim(emir, 'good', adet);
    const kaldir = await hataTetikleyicisiKur(ad, 'uretim_sayimi', `NEW.adet = ${adet}`);
    try {
      assert.equal((await ekle(operator, 'counts', s)).durum, 200);
    } finally {
      await kaldir();
    }
    assert.equal((await yansima(String(s['cid'])))?.sonuc, 'bekliyor');
    return { emir, c: String(s['cid']) };
  }

  test('arka plan işi modül işleri arasında: arkon-yansima-yineleyici, 15 sn aralıkla', async () => {
    const kesfedilen = (await modulIsleriniKesfet()).find((i) => i.ad === 'arkon-yansima-yineleyici');
    assert.equal(kesfedilen, yineleyici);
    assert.equal(kesfedilen?.aralikMs, 15_000);
  });

  test('arka plan işi: bekleyen satır yeni kayıt gelmeden yazılır; aralığı dolmamış satıra dokunulmaz; her deneme satırda zaman ve sonuç bırakır', async () => {
    const { emir, c } = await bekleyenKur(171, 'yineleyici_1');
    const ilk = await iz(c);
    assert.equal(ilk?.deneme, 1);
    assert.equal(await turKos(), 'tamam');
    assert.deepEqual(await iz(c), ilk, 'aralığı dolmamış satır denenmez');
    assert.equal((await emirOku(emir)).canli?.saglam, 0);

    // Geçici hata sürerken tur denerse satır bekler ama deneme sayısı ve zamanı ilerler.
    const kaldir = await hataTetikleyicisiKur('yineleyici_1b', 'uretim_sayimi', 'NEW.adet = 171');
    try {
      await denemeyeHazirla();
      const once = new Date();
      await turKos();
      const ikinci = await iz(c);
      assert.deepEqual([ikinci?.sonuc, ikinci?.deneme], ['bekliyor', 2]);
      assert.ok((ikinci?.son_deneme?.getTime() ?? 0) >= once.getTime() - 1000, 'deneme zamanı yazıldı');
    } finally {
      await kaldir();
    }
    assert.equal((await emirOku(emir)).canli?.saglam, 0);

    await denemeyeHazirla();
    const once = new Date();
    await turKos();
    const son = await iz(c);
    assert.equal(son?.sonuc, 'yazildi');
    assert.ok((son?.son_deneme?.getTime() ?? 0) >= once.getTime() - 1000, 'yazım zamanı satırda');
    assert.equal(await onayliSaglam(emir), 171);
    await denemeyeHazirla();
    await turKos();
    assert.equal((await emirOku(emir)).canli?.saglam, 171, 'ikinci kez yazılmaz');
  });

  test('arka plan işi: emir kilidi başka işlemde tutuluyorsa emir atlanır ve satır bekler; kilit bırakılınca sonraki turda yazılır', async () => {
    const { emir, c } = await bekleyenKur(172, 'yineleyici_2');
    await denemeyeHazirla();
    await vt().tx(async (db) => {
      await islemKilidiAl(db, `arkon-yansima-emir-${emir}`);
      assert.equal(await turKos(), 'tamam');
      assert.equal((await yansima(c))?.sonuc, 'bekliyor');
    });
    assert.equal((await emirOku(emir)).canli?.saglam, 0);
    await turKos();
    assert.equal((await yansima(c))?.sonuc, 'yazildi');
    assert.equal(await onayliSaglam(emir), 172);
  });

  test('arka plan işinde iz bırakmayan yazım olmaz: satırın sonucu yazılamazsa CORE komutu da geri alınır; iz yazılınca komut kalır', async () => {
    const { emir, c } = await bekleyenKur(173, 'yineleyici_3');
    await denemeyeHazirla();
    // Kısıt sınıfı hata: kayıt noktası bunu kural reddi sayıp yutabilir; iz yazılmadıysa komut da geri alınmalı.
    await ortam?.sahip.sorgu(`CREATE OR REPLACE FUNCTION yineleyici_iz() RETURNS trigger LANGUAGE plpgsql AS $f$
      BEGIN IF NEW.sonuc = 'yazildi' THEN RAISE EXCEPTION 'deneme: iz yazilamadi' USING ERRCODE = '23514'; END IF; RETURN NEW; END $f$`);
    await ortam?.sahip.sorgu('CREATE TRIGGER yineleyici_iz BEFORE UPDATE ON arkon_tmi_yansima FOR EACH ROW EXECUTE FUNCTION yineleyici_iz()');
    try {
      assert.equal(await turKos(), 'tamam');
      assert.equal((await yansima(c))?.sonuc, 'bekliyor');
      assert.equal((await emirOku(emir)).canli?.saglam, 0, 'iz yoksa CORE sayımı da yok');
    } finally {
      await ortam?.sahip.sorgu('DROP TRIGGER yineleyici_iz ON arkon_tmi_yansima');
    }
    await turKos();
    assert.equal((await yansima(c))?.sonuc, 'yazildi');
    assert.equal(await onayliSaglam(emir), 173);
  });
  // AR-BI-2 (kart #1194): TMI'de emir bitince terminal sayımı artırıp azaltabiliyordu; paket biten emri söyler.
  test('AR-BI-2: CORE\'da biten emrin paketi listede ve tek okumada tmi.bitti taşır, açık emrinki taşımaz; okunan sürümle yazım çakışmasız yazılır', async () => {
    await yeniIstasyon();
    const biten = await emirAc();
    const acik = await emirAc();
    for (const id of [biten, acik]) {
      const y = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(id)}/yaz`, { taban: 0, govde: { id: pk(id), status: 'draft', machine: istasyonKodu }, kaynak: 'y1' });
      assert.equal(y.durum, 200, JSON.stringify(y.govde));
    }
    assert.equal((await ekle(operator, 'events', olay(biten, 'running', { machine: istasyonKodu }))).durum, 200);
    assert.equal((await ekle(operator, 'events', olay(biten, 'done', { machine: istasyonKodu }))).durum, 200);
    assert.equal((await emirOku(biten)).durum, 'bitti');
    type Belge = { kimlik: string; surum: number; govde: { tmi?: { bitti?: boolean } } };
    const liste = (await istek<{ belgeler: Belge[] }>(yonetici, 'GET', '/arkon/belgeler/pkgs')).govde.belgeler;
    const b = liste.find((x) => x.kimlik === pk(biten));
    assert.equal(b?.govde.tmi?.bitti, true);
    assert.equal(liste.find((x) => x.kimlik === pk(acik))?.govde.tmi?.bitti, undefined);
    const tek = (await istek<{ belge: Belge | null }>(yonetici, 'GET', `/arkon/belgeler/pkgs/${pk(biten)}`)).govde.belge;
    assert.deepEqual([tek?.surum, tek?.govde.tmi?.bitti], [b?.surum, true]);
    const yaz = await istek<{ sonuc: string }>(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(biten)}/yaz`, { taban: b?.surum, govde: { ...b?.govde, note: 'not' }, kaynak: 'y1' });
    assert.equal(yaz.govde.sonuc, 'yazildi', JSON.stringify(yaz.govde));
  });

  // AR2 (ikinci tarayıcı turu Y1): TMI'de iptal edilen emrin paketi Arkon'da yaşıyordu; operatör uyarısız ayar, sayım yapıyordu.
  test('CORE\'da iptal edilen emrin paketi Arkon listesinden ve tek okumadan düşer, yazılamaz; olay ve sayımı 403 alır, kaydı yazılmaz (AR2)', async () => {
    await yeniIstasyon();
    const iptal = await emirAc();
    const acik = await emirAc();
    for (const id of [iptal, acik]) {
      const y = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(id)}/yaz`, { taban: 0, govde: { id: pk(id), status: 'draft', machine: istasyonKodu }, kaynak: 'y1' });
      assert.equal(y.durum, 200, JSON.stringify(y.govde));
    }
    await iptalYaz(iptal);
    const liste = (await istek<{ belgeler: { kimlik: string }[] }>(yonetici, 'GET', '/arkon/belgeler/pkgs')).govde.belgeler.map((b) => b.kimlik);
    assert.ok(!liste.includes(pk(iptal)), 'iptal edilen emrin paketi listede');
    assert.ok(liste.includes(pk(acik)), 'açık emrin paketi listede değil');
    assert.equal((await istek<{ belge: unknown }>(yonetici, 'GET', `/arkon/belgeler/pkgs/${pk(iptal)}`)).govde.belge, null);
    const yaz = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(iptal)}/yaz`, { taban: null, govde: { id: pk(iptal), status: 'published' }, kaynak: 'y1' });
    assert.equal(yaz.durum, 403, JSON.stringify(yaz.govde));
    const o = olay(iptal, 'setup', { machine: istasyonKodu });
    assert.equal((await ekle(operator, 'events', o)).durum, 403);
    assert.equal(await kayitSayisi(o.cid), 0);
    const s = sayim(iptal, 'good', 1, { machine: istasyonKodu });
    assert.equal((await ekle(operator, 'counts', s)).durum, 403);
    assert.equal(await kayitSayisi(s.cid), 0);
    const a = olay(acik, 'setup', { machine: istasyonKodu });
    assert.equal((await ekle(operator, 'events', a)).govde.eklenen, 1);
  });

  // Rotalı emir (malzeme kartlı, iki iş emri, iki istasyon): tmi-ue paketi kaydedildiği istasyonda kalır, emir adım adım ilerler.
  // `kart` verilirse aynı malzeme kartıyla açar (şablon denemesi); `ucuncuIlkte` üçüncü adımı (op 30) birinci adımın makinesine koyar.
  // Canlı plan yerleşimi (plan modülünün tablosu; fikstür): operatör rotalı işi yalnız canlı ve iş emrinin kaynağına yerleşmişse görür ve başlatır.
  async function canliyaYerlestir(isEmriId: number, kaynak: { makine: number } | { kisi: number }, dk = 0): Promise<void> {
    await ortam!.sahip.sorgu(
      `INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, yazan_kisi_id)
       VALUES ($1, $2, $3, now() + make_interval(mins => $4), now() + make_interval(mins => $4 + 30), $5)
       ON CONFLICT (is_emri_id) DO UPDATE SET makine_id = EXCLUDED.makine_id, kisi_id = EXCLUDED.kisi_id, baslangic = EXCLUDED.baslangic, bitis = EXCLUDED.bitis`,
      [isEmriId, 'makine' in kaynak ? kaynak.makine : null, 'kisi' in kaynak ? kaynak.kisi : null, dk, yoneticiId],
    );
  }
  const planSurumuOku = async (): Promise<number> => (await istek<{ planSurumu: number }>(yonetici, 'GET', '/arkon/plan-sira/surum')).govde.planSurumu;
  const plandanCikar = (isEmriId: number) => ortam!.sahip.sorgu('DELETE FROM plan_yerlesimi WHERE is_emri_id = $1', [isEmriId]);

  // Varsayılan: emrin bütün iş emirleri kendi makinelerinde canlı plana yerleşmiş (`plansiz` ile yerleşmez).
  // Sunucu plan motoru (ADR 0018) emrin adımlarını ürünün yürürlükteki rotasından tanır; adımsız ya da girdisiz rota plana girmez. Kartın
  // A revizyonuna ilk emrin adımları (aynı makine ve süreyle) yazılır, ilk adıma bir hammadde girer ve revizyon yürürlüğe alınır.
  async function rotaAdimlariniYaz(kart: number, uretimEmriId: number, ilkParcasizOp: number | null = null): Promise<void> {
    const sahip = ortam!.sahip;
    const rev = (await sahip.tek<{ id: number; durum: string }>("SELECT id, durum FROM rota_revizyonu WHERE malzeme_id = $1 AND harf = 'A'", [kart]))!;
    if (rev.durum !== 'taslak') return;
    await sahip.sorgu(
      `INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) SELECT $1, op_no, $2 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $3
       ON CONFLICT DO NOTHING`, [kart, rev.id, uretimEmriId]);
    await sahip.sorgu(
      `INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad, makine_id, ayar_suresi_dk, hazirlik_dk, birim_sure_dk, bagimlilik, ilk_parca)
       SELECT $1, $2, op_no, row_number() OVER (ORDER BY op_no), operasyon_tipi_id, ad, makine_id, 10, 10, 1, 'bekleyen',
              CASE WHEN op_no = $4 THEN 'yok' ELSE 'her_kurulum' END
       FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $3`, [rev.id, kart, uretimEmriId, ilkParcasizOp]);
    const girdi = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'YNS-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`yns-${(sayac += 1)}`, sayac, JSON.stringify({ id: `yns-${sayac}`, com: { ad: `Girdi ${sayac}` } }), yoneticiId],
    ))!.no;
    await sahip.sorgu('INSERT INTO rota_bileseni (adim_id, malzeme_id, miktar) SELECT id, $2, 1 FROM rota_adimi WHERE revizyon_id = $1 ORDER BY sira LIMIT 1', [rev.id, girdi]);
    await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now() WHERE id = $1", [rev.id, yoneticiId]);
    await sahip.sorgu(
      `UPDATE rota_revizyonu SET durum = 'yururlukte', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true, yururluge_alan_kisi_id = $2,
       yururluge_alma = now() WHERE id = $1`, [rev.id, yoneticiId]);
  }

  // 168 b (B-2483-6): motor kayıtlıyken vardiyası tanımsız tezgâhın çalışma zamanı yoktur; elle sıralama da oraya iş koymaz. Planlama
  // sırası testleri bütün iş merkezlerini her gün çalıştırır (o ana dek kurulmuş merkezler; tekrar çağrı eksik kalanları ekler).
  let tamGunVardiyasi: number | null = null;
  async function herGunCalisir(): Promise<void> {
    tamGunVardiyasi ??= (await ortam!.sahip.tek<{ id: number }>("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('Yansima gunduz', '00:00', '23:59') RETURNING id"))!.id;
    await ortam!.sahip.sorgu(
      'INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT m.id, g, $1 FROM is_merkezi m, generate_series(1, 7) g ON CONFLICT DO NOTHING', [tamGunVardiyasi]);
  }

  async function rotaliEmirKur(secenek: { kart?: number; ucuncuIlkte?: boolean; plansiz?: boolean; ilkParcasizOp?: number; depo?: boolean; girdi?: boolean } = {}): Promise<{
    emirId: number; ilk: string; ikinci: string; ilkId: number; ikinciId: number; kart: number; ilkMerkez: number; ikinciMerkez: number; makineKodlari: string[];
  }> {
    const sahip = ortam!.sahip;
    await yeniIstasyon();
    const ilk = istasyonKodu, ilkId = istasyonId, ilkMerkez = merkezId;
    await yeniIstasyon();
    const ikinci = istasyonKodu, ikinciId = istasyonId, ikinciMerkez = merkezId;
    const makineKodlari: string[] = [];
    const makine = async (ist: number) => {
      makineKodlari.push(`YMK${(sayac += 1)}`);
      return (await sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [makineKodlari.at(-1), 'Tezgah', ist]))!.id;
    };
    const [m1, m2] = [await makine(ilkId), await makine(ikinciId)];
    const tip = (await sahip.tek<{ id: number }>('INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, $2, $3) RETURNING id', [`YT${(sayac += 1)}`, 'Deneme tipi', secenek.depo ? 'PAK' : 'TAL']))!.id;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('YNS-', 0) ON CONFLICT (onek) DO NOTHING");
    sayac += 1;
    const kart = secenek.kart ?? (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'YNS-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`yns-${sayac}`, sayac, JSON.stringify({ id: `yns-${sayac}`, com: { ad: `Rotalı ${sayac}` } }), yoneticiId],
    ))!.no;
    // Revizyon harfi pakete rotadan gelir: kartın A revizyonu fikstürle kurulur (aynı kartla ikinci emir aynısını kullanır).
    await sahip.sorgu(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) ON CONFLICT DO NOTHING", [kart, yoneticiId]);
    const revizyon = (await sahip.tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND harf = 'A'", [kart]))!.id;
    const adim = (sira: number, makineId: number) => ({
      sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makineId }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    });
    // `girdi`: ilk adıma stokta olmayan bir hammadde girer (birim başına 1).
    const hammadde = secenek.girdi ? (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'YNS-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`yns-${(sayac += 1)}`, sayac, JSON.stringify({ id: `yns-${sayac}`, com: { ad: `Girdi ${sayac}` } }), yoneticiId],
    ))!.no : null;
    const ilkAdim = secenek.depo ? { ...adim(1, m1), bilesenler: [{ malzemeNo: kart, miktar: '2', fireYuzde: '0' }] }
      : hammadde === null ? adim(1, m1) : { ...adim(1, m1), bilesenler: [{ malzemeNo: hammadde, miktar: '1', fireYuzde: '0' }] };
    const { uretimEmriId } = await vt().tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      projeId: denemeProjeId, malzemeNo: kart, adet: 20, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: [ilkAdim, adim(2, m2), ...(secenek.ucuncuIlkte ? [adim(3, m1)] : [])],
    }));
    await rotaAdimlariniYaz(kart, uretimEmriId, secenek.ilkParcasizOp ?? null);
    if (!secenek.plansiz) {
      const isEmirleri = await sahip.sorgu<{ id: number; makineId: number; opNo: number }>(
        'SELECT id, makine_id AS "makineId", op_no AS "opNo" FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [uretimEmriId]);
      for (const ie of isEmirleri) await canliyaYerlestir(ie.id, { makine: ie.makineId }, ie.opNo);
    }
    return { emirId: uretimEmriId, ilk, ikinci, ilkId, ikinciId, kart, ilkMerkez, ikinciMerkez, makineKodlari };
  }

  const adimliEmir = async (id: number): Promise<unknown> => {
    const c = await istek(yonetici, 'GET', `/adimli-emirler/${id}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };

  // Taslak paketi Hazırlık gibi kaydeder (makine taslağınki: emrin o anki istasyonu). Rotalı emrin `tmi-ue` taslağı yoktur (iş emri paketleri);
  // geçiş durumu (adım 1'den önce kaydedilmiş eski paket) verilen makineyle elle kurulur.
  async function paketiKaydet(emirId: number, gecisMakinesi?: string): Promise<Record<string, unknown>> {
    const okunan = (await istek<{ belge: { govde: Record<string, unknown> } | null }>(yonetici, 'GET', `/arkon/belgeler/pkgs/${pk(emirId)}`)).govde.belge?.govde;
    const taslak = gecisMakinesi === undefined ? okunan : { id: pk(emirId), no: `GEC-${emirId}`, machine: gecisMakinesi, target: 20 };
    assert.ok(taslak);
    const govde = { ...taslak, status: 'published', steps: [{ id: 's1' }] };
    const c = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(emirId)}/yaz`, { taban: null, govde, kaynak: 'y1' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return govde;
  }

  test('rotalı emir: eski istasyondaki paketin olay ve sayımı sonraki adıma yazılmaz (eslenemedi), emir ve iş emirleri değişmez; şimdiki istasyondaki paket yazar', async () => {
    const r = await rotaliEmirKur();
    const paket = await paketiKaydet(r.emirId, r.ilk);
    assert.equal(paket['machine'], r.ilk);
    // İzinli: paket emrin şimdiki istasyonunda, ilk adım başlar ve biter.
    const basla = olay(r.emirId, 'running', { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', basla)).durum, 200);
    assert.equal((await yansima(basla.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(basla.cid)));
    const bitir = olay(r.emirId, 'done', { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', bitir)).durum, 200);
    assert.equal((await yansima(bitir.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(bitir.cid)));
    const once = await emirOku(r.emirId);
    assert.equal(once.istasyon?.id, r.ikinciId);
    const isEmirleriOnce = await adimliEmir(r.emirId);
    // Reddedilen: aynı eski paketle yeniden başlatma ve sayım.
    const eskiBasla = olay(r.emirId, 'running', { machine: r.ilk });
    const eskiSayim = sayim(r.emirId, 'good', 3, { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', eskiBasla)).durum, 200);
    assert.equal((await ekle(operator, 'counts', eskiSayim)).durum, 200);
    for (const c of [eskiBasla.cid, eskiSayim.cid]) {
      const y = await yansima(c);
      assert.equal(y?.sonuc, 'eslenemedi', JSON.stringify(y));
      assert.equal(y?.neden, `Paket başka istasyonun; emir şu an ${r.ikinci} istasyonunda.`);
    }
    const sonra = await emirOku(r.emirId);
    assert.equal(sonra.durum, once.durum);
    assert.equal(sonra.istasyon?.id, r.ikinciId);
    assert.deepEqual(await adimliEmir(r.emirId), isEmirleriOnce);
    // "TMI'ye yazılamayanlar"da görünür (gizli tür değil).
    const liste = await istek<{ satirlar: { cid?: string; neden: string | null }[] }>(yonetici, 'GET', '/arkon/tmi-yansimalari');
    assert.equal(liste.durum, 200, JSON.stringify(liste.govde));
    assert.ok(JSON.stringify(liste.govde).includes('Paket başka istasyonun'), JSON.stringify(liste.govde).slice(0, 400));
    // İzinli: paket emrin şimdiki istasyonuna taşınır, ikinci adım oradan başlar.
    const surum = (await istek<{ belge: { surum: number } }>(yonetici, 'GET', `/arkon/belgeler/pkgs/${pk(r.emirId)}`)).govde.belge.surum;
    const tasi = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(r.emirId)}/yaz`, { taban: surum, govde: { ...paket, machine: r.ikinci }, kaynak: 'y1' });
    assert.equal(tasi.durum, 200, JSON.stringify(tasi.govde));
    const ikinciBasla = olay(r.emirId, 'running', { machine: r.ikinci });
    assert.equal((await ekle(operator, 'events', ikinciBasla)).durum, 200);
    assert.equal((await yansima(ikinciBasla.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(ikinciBasla.cid)));
    const calisan = await emirOku(r.emirId);
    assert.equal(calisan.durum, 'basladi');
    assert.equal(calisan.istasyon?.id, r.ikinciId);
  });

  test('rotalı emrin paketi emrin şimdiki istasyonu dışına taşınamaz (400 machine); aynı makineyle yazım ve rotasız emir paketinin taşınması bugünkü gibi', async () => {
    const r = await rotaliEmirKur();
    const paket = await paketiKaydet(r.emirId, r.ilk);
    const surum = async (k: string) => (await istek<{ belge: { surum: number } | null }>(yonetici, 'GET', `/arkon/belgeler/pkgs/${k}`)).govde.belge?.surum ?? null;
    const tasi = await istek<{ alan?: string }>(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(r.emirId)}/yaz`, { taban: await surum(pk(r.emirId)), govde: { ...paket, machine: r.ikinci }, kaynak: 'y1' });
    assert.equal(tasi.durum, 400, JSON.stringify(tasi.govde));
    assert.match(JSON.stringify(tasi.govde), /CORE planından değişir/);
    const ayni = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(r.emirId)}/yaz`, { taban: await surum(pk(r.emirId)), govde: { ...paket, seq: 20 }, kaynak: 'y1' });
    assert.equal(ayni.durum, 200, JSON.stringify(ayni.govde));
    // Eski paketin ilk kaydında da makine emrin şimdiki istasyonu olmalı.
    const r2 = await rotaliEmirKur();
    const ilkKayit = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(r2.emirId)}/yaz`, { taban: null, govde: { id: pk(r2.emirId), machine: r2.ikinci }, kaynak: 'y1' });
    assert.equal(ilkKayit.durum, 400, JSON.stringify(ilkKayit.govde));
    // Rotasız emir: paket başka istasyona taşınır ve kaydı yine emre yazılır.
    await yeniIstasyon();
    const hedef = istasyonKodu;
    await yeniIstasyon();
    const rotasiz = await emirAc();
    const rp = await paketiKaydet(rotasiz);
    const rTasi = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${pk(rotasiz)}/yaz`, { taban: await surum(pk(rotasiz)), govde: { ...rp, machine: hedef }, kaynak: 'y1' });
    assert.equal(rTasi.durum, 200, JSON.stringify(rTasi.govde));
    const b = olay(rotasiz, 'running', { machine: hedef });
    assert.equal((await ekle(operator, 'events', b)).durum, 200);
    assert.equal((await yansima(b.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(b.cid)));
  });

  /* ---------------- adım 1: iş emri başına paket (kart #199) ---------------- */

  type Paket = Record<string, unknown>;
  const ieKimligi = (id: number) => `tmi-ie-${id}`;
  const sonPaketIletisi = async (kimlik: string) => (await ortam!.sahip.tek<{ govde: Record<string, unknown> }>("SELECT govde FROM arkon_ileti WHERE govde->>'type' = '$db' AND govde->>'store' = 'pkgs' AND govde->>'id' = $1 ORDER BY id DESC LIMIT 1", [kimlik]))?.govde ?? null;
  const isEmriIdleri = async (emirId: number): Promise<number[]> =>
    ((await adimliEmir(emirId)) as { emir: { isEmirleri: { id: number; sira: number }[] } }).emir.isEmirleri.sort((a, b) => a.sira - b.sira).map((i) => i.id);
  const paketler = async (cerez = yonetici): Promise<Map<string, { surum: number; govde: Paket }>> => {
    const c = await istek<{ belgeler: { kimlik: string; surum: number; govde: Paket }[] }>(cerez, 'GET', '/arkon/belgeler/pkgs');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return new Map(c.govde.belgeler.map((b) => [b.kimlik, { surum: b.surum, govde: b.govde }]));
  };
  const paketOku = async (kimlik: string) => (await istek<{ belge: { surum: number; govde: Paket } | null }>(yonetici, 'GET', `/arkon/belgeler/pkgs/${kimlik}`)).govde.belge;
  const paketYaz = (kimlik: string, taban: number | null, govde: Paket, cerez = yonetici) =>
    istek<{ sonuc: string; surum?: number }>(cerez, 'POST', `/arkon/belgeler/pkgs/${kimlik}/yaz`, { taban, govde, kaynak: 'y1' });
  // 2189-1 a: terminalde başlatmadan önce Hazırlık yayını; taslak paket başlatılmaz.
  const yayinla = async (...kimlikler: string[]) => {
    const liste = await paketler();
    for (const k of kimlikler) {
      const p = liste.get(k);
      assert.ok(p, `${k} Hazırlık'ta`);
      const y = await paketYaz(k, null, { ...p.govde, status: 'published', steps: [{ id: 's1' }] });
      assert.equal(y.durum, 200, JSON.stringify(y.govde));
    }
  };
  const makinesi = async (isEmriId: number) => ({ tur: 'makine', id: (await ortam!.sahip.tek<{ m: number }>(
    'SELECT makine_id AS m FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!.m });
  const tmiPlani = (p: Paket | undefined): unknown => (p?.['tmi'] as Record<string, unknown> | undefined)?.['plan'];
  const ieOlay = (isEmriId: number, state: string, ek: Record<string, unknown> = {}) => ({ cid: cid(), pkgId: ieKimligi(isEmriId), state, ...ek });
  const ieSayim = (isEmriId: number, kind: string, delta: number, ek: Record<string, unknown> = {}) => ({ cid: cid(), pkgId: ieKimligi(isEmriId), kind, delta, ...ek });

  // 4474 D3 (Risk U1): yayına geçen paket üst emri paylaşımlı kilitler; emri tutan adet komutu bitmeden yayın yazılmaz.
  test('4474: yayın, üst emri tutan işlem bitene dek bekler; taslak paket yazımı beklemez', async () => {
    const r = await rotaliEmirKur();
    const [ie1] = await isEmriIdleri(r.emirId);
    const taslak = (await paketler()).get(ieKimligi(ie1!))!.govde;
    let birak = (): void => undefined;
    const kapi = new Promise<void>((tamam) => { birak = tamam; });
    let tutuldu = (): void => undefined;
    const tutuyor = new Promise<void>((tamam) => { tutuldu = tamam; });
    const tutan = ortam!.vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [r.emirId]);
      tutuldu();
      await kapi;
    });
    await tutuyor;
    try {
      const notYaz = await paketYaz(ieKimligi(ie1!), null, { ...taslak, note: 'taslak notu' });
      assert.equal(notYaz.durum, 200, JSON.stringify(notYaz.govde));
      let bitti = false;
      const yayin = paketYaz(ieKimligi(ie1!), null, { ...taslak, status: 'published', steps: [{ id: 's1' }] }).then((c) => { bitti = true; return c; });
      await new Promise((r2) => { setTimeout(r2, 400); });
      assert.equal(bitti, false, 'yayın üst emir kilidini beklemeli');
      birak();
      await tutan;
      const c = await yayin;
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    } finally { birak(); await tutan; }
  });

  test('denetim #12, 744 a, 756 a: iş emri paketinin tmi.ilkParca alanı adımın Kalite Merkezi\'ndeki son ilk parça kararıdır; adımsız (eski) karar hiçbir adımın değildir', async () => {
    const r = await rotaliEmirKur();
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    const ilkParca = async (id: number) => ((await paketler()).get(ieKimligi(id))?.govde['tmi'] as Record<string, unknown> | undefined)?.['ilkParca'];
    assert.equal(await ilkParca(ie1!), undefined);
    const karar = async (k: 'onay' | 'ret', isEmriId?: number) => assert.equal(
      (await istek(yonetici, 'POST', `/kalite-merkezi/ilk-parca/${r.emirId}/karar`, { gerekce: 'Deneme gerekçesi', karar: k, ...(isEmriId === undefined ? {} : { isEmriId }) })).durum, 200);
    await karar('onay');
    for (const id of [ie1!, ie2!]) assert.equal(await ilkParca(id), undefined, 'adımsız karar adımın kararı değildir');
    await karar('ret', ie1!);
    assert.equal((await ilkParca(ie1!) as { karar?: string } | undefined)?.karar, 'ret');
    await karar('onay', ie1!);
    assert.equal((await ilkParca(ie1!) as { karar?: string } | undefined)?.karar, 'onay');
    assert.equal(await ilkParca(ie2!), undefined, 'Op 10 kararı Op 20\'nin değildir');
    const taslak = (await paketler()).get(ieKimligi(ie1!))!.govde;
    assert.deepEqual(taslak['rules'], { q: { firstPiece: true } }, '3689-2: her kurulumda seçimi taslağa açık yazılır (terminal varsayılanı kapalı)');
    const yaz = await paketYaz(ieKimligi(ie1!), null, { ...taslak, status: 'published', steps: [{ id: 's1' }], tmi: { ...(taslak['tmi'] as object), ilkParca: { karar: 'ret', zaman: 'sahte' } } });
    assert.equal(yaz.durum, 200, JSON.stringify(yaz.govde));
    assert.equal((((await paketOku(ieKimligi(ie1!)))?.govde['tmi'] as Record<string, unknown>)['ilkParca'] as { karar?: string }).karar, 'onay', 'kayıtlı pakette de sunucunun yazdığıdır; istemcinin alanı sayılmaz');
  });

  test('iş emri paketi: rotalı emrin her adımı kendi istasyonunda, CORE alanları rotadan ve emirden dolu; emir başına paket yok; aynı makinedeki iki adım ayrı paket', async () => {
    const r = await rotaliEmirKur({ ucuncuIlkte: true });
    const [ie1, ie2, ie3] = await isEmriIdleri(r.emirId);
    const liste = await paketler();
    assert.ok(!liste.has(pk(r.emirId)), 'rotalı emrin emir başına taslağı var');
    const p1 = liste.get(ieKimligi(ie1!))?.govde;
    const p2 = liste.get(ieKimligi(ie2!))?.govde;
    const p3 = liste.get(ieKimligi(ie3!))?.govde;
    assert.ok(p1 && p2 && p3, [...liste.keys()].join(','));
    assert.equal(p1['machine'], r.ilk);
    assert.equal(p2['machine'], r.ikinci);
    assert.equal(p3['machine'], r.ilk);
    assert.equal(p1['mc'], r.makineKodlari[0]);
    assert.equal(p1['op'], 'Op 10 · Adım 1');
    assert.equal(p3['op'], 'Op 30 · Adım 3');
    assert.equal(p1['cycle'], 60);
    assert.equal(p1['setup'], 10);
    // 3755: rota harfi rotaRev'dedir; parça revizyonu (çizimsiz kartta) "—".
    assert.deepEqual([p1['rev'], p1['rotaRev']], ['—', 'A']);
    assert.equal(p1['target'], 20);
    assert.equal(p1['malzemeNo'], r.kart);
    assert.equal(p1['status'], 'draft');
    // İstasyon talaşlı ve emrin CNC kurulumunda onayı yok: hazırlık uyarısı (kilit değil). Adımın ilk parça seçimi varsayılan (her kurulumda): TMI ilk parça kapısı var.
    const planSaati = (p1['tmi'] as { planSaati?: unknown }).planSaati;
    assert.ok(planSaati, 'canlı plandaki işin plan saati');
    assert.deepEqual(p1['tmi'], { emirId: r.emirId, isEmriId: ie1, opNo: 10, plan: { canli: true, sira: 1, eslesiyor: true, kaynak: await makinesi(ie1!), zorunlu: false }, hazirlik: 'yok', ilkParcaGerekli: true, hal: 'queued', fasonDonusu: false, planSaati, hatali: 0, saglam: 0, yer: await makinesi(ie1!), ayarYapildi: false });
    assert.deepEqual(tmiPlani(p3), { canli: true, sira: 2, eslesiyor: true, kaynak: await makinesi(ie1!), zorunlu: false }, 'aynı makinede ikinci iş');
    const tek = await paketOku(ieKimligi(ie2!));
    assert.deepEqual(tek?.govde, p2);
  });

  // 3250-2 Test T3: rota yeniden dizilince iş emrinin OP 10'u defterde OP 20 olan operasyonu gösterebilir; paketin adımları o operasyonun
  // talimatındandır. Defterden çözen eski okuma OP 10'un talimatını verirdi.
  test('3250-2 T3: iş emri paketinin talimat adımları iş emrinin operasyonundan, aynı numaranın defterdeki operasyonundan değil', async () => {
    const r = await rotaliEmirKur();
    const [ie1] = await isEmriIdleri(r.emirId);
    const sahip = ortam!.sahip;
    const oteki = (await sahip.tek<{ id: number }>('SELECT id FROM rota_op_numarasi WHERE malzeme_id = $1 AND op_no = 20', [r.kart]))!.id;
    await sahip.sorgu(
      "INSERT INTO rota_talimati (malzeme_id, op_no, surum, metin, yazan_kisi_id) VALUES ($1, 10, 1, 'Defterdeki talimat', $2), ($1, 20, 1, 'Operasyonun talimatı', $2)",
      [r.kart, yoneticiId]);
    await sahip.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_id = $2 WHERE id = $1', [ie1, oteki]);
    const p1 = (await paketler()).get(ieKimligi(ie1!))?.govde;
    assert.ok(p1);
    assert.deepEqual((p1['steps'] as { t: string }[]).map((s) => s.t), ['Operasyonun talimatı']);
  });

  // 3115 (2166-2 a): taslak paketin iş türü adımın operasyon tipi grubundan gelir; talaşlı istasyondaki boya ve kalite adımı kendi görünümüyle
  // açılır, kalite adımında alt görünüm kodu ve AQL lot planı gelir. Elle seçilip kaydedilen tür okumada korunur.
  test('3115: talaşlı istasyonda boya ve kalite gruplu adımın taslağı boya ve kalite açılır; elle seçilen tür kalır', async () => {
    const r = await rotaliEmirKur();
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    const sahip = ortam!.sahip;
    const boya = (await sahip.tek<{ id: number }>('INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, $2, $3) RETURNING id', [`YB${(sayac += 1)}`, 'Deneme boya', 'BOY']))!.id;
    const gkk = (await sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK'"))!.id;
    await sahip.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_tipi_id = $2 WHERE id = $1', [ie1, boya]);
    await sahip.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_tipi_id = $2 WHERE id = $1', [ie2, gkk]);
    const liste = await paketler();
    const p1 = liste.get(ieKimligi(ie1!))!.govde;
    const p2 = liste.get(ieKimligi(ie2!))!.govde;
    assert.equal(p1['opType'], 'boya', 'istasyon talaşlı, grup BOY');
    assert.equal(p2['opType'], 'kalite', 'istasyon talaşlı, grup KAL');
    const tmi2 = p2['tmi'] as Record<string, unknown>;
    assert.equal(tmi2['opTipi'], 'GKK');
    assert.ok(tmi2['aql'] !== undefined && tmi2['aql'] !== null, JSON.stringify(tmi2));
    assert.equal('opTipi' in (p1['tmi'] as Record<string, unknown>), false);
    const yaz = await paketYaz(ieKimligi(ie1!), null, { ...p1, opType: 'montaj' });
    assert.equal(yaz.durum, 200, JSON.stringify(yaz.govde));
    assert.equal((await paketler()).get(ieKimligi(ie1!))!.govde['opType'], 'montaj', 'elle seçilen tür TMI alanlarıyla yeniden yazılmaz');
  });

  // Karar 732 a: kayıtsız iş emri paketi malzemenin Çizimler'deki yayında teknik resmini önerir; Hazırlık merkezden alınca dosya kopyalanmadan
  // Arkon deposuna bağlanır. Kayıtlı pakette öneri yoktur. Dosya ve belge adları uydurmadır.
  test('732 a: dosyasız iş emri taslağı malzemenin yayındaki çizimini önerir; merkezden alma kopyasız bağlar; kayıtlı pakette öneri yok', async () => {
    const r = await rotaliEmirKur();
    const [ie1] = await isEmriIdleri(r.emirId);
    const kimlik = ieKimligi(ie1!);
    const korumali = async <T>(yol: string, govde: unknown): Promise<T> => {
      const c = await app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: yonetici, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });
      assert.equal(c.statusCode, 200, c.body);
      return c.json() as T;
    };
    assert.equal((await paketler()).get(kimlik)?.govde['malzemeCizimleri'], undefined, 'malzemede çizim yokken öneri yok');
    const icerik = Buffer.from('%PDF-1.4\n% malzeme cizimi 732\n%%EOF\n');
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await korumali(`/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    // Merkezde açılan teknik resim taslak girer (karttan açılan doğrudan yayındadır, 1991 b); karta merkezden bağlanır.
    const acilan = await korumali<{ id: number; surum: number }>('/cizimler', { ad: 'Deneme 732 resmi', tur: 'teknik-resim', ozet, dosyaAdi: 'deneme-732.pdf' });
    const belgeId = acilan.id;
    await korumali(`/cizimler/${belgeId}/bag-ekle`, { hedefModul: 'malzemeler', hedefId: r.kart, surum: acilan.surum });
    const belge = (await istek<{ surum: number; revizyonlar: { id: number }[] }>(yonetici, 'GET', `/cizimler/${belgeId}`)).govde;
    assert.equal((await paketler()).get(kimlik)?.govde['malzemeCizimleri'], undefined, 'yayında revizyonu olmayan belge önerilmez');
    await korumali(`/cizimler/${belgeId}/revizyonlar/${belge.revizyonlar[0]?.id}/yayinla`, { surum: belge.surum });
    const taslak = (await paketler()).get(kimlik)!.govde;
    assert.deepEqual(taslak['malzemeCizimleri'], [{ belgeId, ad: 'Deneme 732 resmi', tip: 'pdf' }]);
    // Seçici paketin malzemesini verince satır o malzemeye bağlı mı diye işaretlenir; başka malzemede bağlı değildir, malzemesiz sorguda alan yok.
    const secici = async (sorgu: string) => (await istek<{ belgeler: { id: number; malzemeninMi?: boolean }[] }>(yonetici, 'GET', `/arkon/cizim-merkezi/belgeler${sorgu}`)).govde.belgeler.find((b) => b.id === belgeId);
    assert.equal((await secici(`?malzeme=${r.kart}`))?.malzemeninMi, true);
    assert.equal((await secici(`?malzeme=${r.kart + 100000}`))?.malzemeninMi, false);
    assert.equal((await secici(''))?.malzemeninMi, undefined);

    const ekle = await istek<{ kayit: Record<string, unknown> }>(yonetici, 'POST', `/arkon/cizim-merkezi/belgeler/${belgeId}/ekle`);
    assert.equal(ekle.durum, 200, JSON.stringify(ekle.govde));
    assert.equal((await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM dosya_bagi WHERE modul = 'arkon' AND kayit = 'depo' AND ozet = $1", [ozet]))?.n, 1);
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM dosya WHERE ozet = $1', [ozet]))?.n, 1, 'içerik tek kopya');
    const { malzemeCizimleri: _oneri, ...govde } = taslak;
    const yaz = await paketYaz(kimlik, null, { ...govde, files: [ekle.govde.kayit] });
    assert.equal(yaz.durum, 200, JSON.stringify(yaz.govde));
    assert.equal((await paketler()).get(kimlik)?.govde['malzemeCizimleri'], undefined, 'kayıtlı pakette öneri yok');
  });

  // 266 a: CNC hazırlığı iş emri başınadır; aynı emrin bir iş emrinin onayı ötekinin uyarısını kapatmaz.
  test('266 a: hazırlık uyarısı iş emrinin kendi CNC kurulum onayından', async () => {
    const r = await rotaliEmirKur();
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    await ortam!.sahip.sorgu(
      `INSERT INTO cnc_kurulum_hazirlik_olayi (adim, olay, imza, emir_id, is_emri_id, kisi_id) VALUES ('final', 'tamam', NULL, $1, $2, 1)`,
      [r.emirId, ie1]);
    const liste = await paketler();
    const hazirlik = (id: number) => (liste.get(ieKimligi(id))?.govde['tmi'] as Record<string, unknown> | undefined)?.['hazirlik'];
    assert.equal(hazirlik(ie1!), undefined, 'onaylı iş emrinde uyarı yok');
    assert.equal(hazirlik(ie2!), 'yok', 'aynı emrin onaysız iş emri uyarıda kalır');
  });

  // Kart #1572: plan işi adetle parçalara böler; her parça kendi makinesinde ayrı paket, kayıt ve sayım iş emrine yazılır.
  test('elle bölünmüş iş: parçalar kendi makinesinde ayrı paket; parça adedini aşan sağlam reddedilir; parça olayı iş emrini bozmaz', async () => {
    const r = await rotaliEmirKur();
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    const m1 = (await makinesi(ie1!)).id, m2 = (await makinesi(ie2!)).id;
    // Bölünmüş işin yeri parçalarının zarfıdır (plan bölerken öyle yazar): sonraki adım zarfın bitişini bekler, motor da parçalarınkini.
    await ortam!.sahip.sorgu(
      `WITH p AS (INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES
       ($1, 1, 12, $2, now() + interval '10 minutes', now() + interval '30 minutes'), ($1, 2, 8, $3, now() + interval '12 minutes', now() + interval '25 minutes'))
       UPDATE plan_yerlesimi SET baslangic = now() + interval '10 minutes', bitis = now() + interval '30 minutes' WHERE is_emri_id = $1`,
      [ie1, m1, m2]);
    const p1k = `${ieKimligi(ie1!)}-p1`, p2k = `${ieKimligi(ie1!)}-p2`;
    const liste = await paketler();
    assert.ok(!liste.has(ieKimligi(ie1!)), 'bölünmüş işin bütün paketi taslak açıldı');
    const p1 = liste.get(p1k)?.govde, p2 = liste.get(p2k)?.govde;
    assert.ok(p1 && p2, [...liste.keys()].join(','));
    assert.deepEqual([p1['machine'], p1['mc'], p1['target'], p1['no']], [r.ilk, r.makineKodlari[0], 12, liste.get(ieKimligi(ie2!))?.govde['no']]);
    assert.deepEqual([p2['machine'], p2['mc'], p2['target']], [r.ikinci, r.makineKodlari[1], 8]);
    assert.deepEqual((p1['tmi'] as Paket)['parca'], { no: 1, adet: 12, toplam: 2 });
    assert.equal((p2['tmi'] as Paket)['isEmriId'], ie1);
    assert.equal((await paketOku(p2k))?.govde['machine'], r.ikinci);

    // Sayım sınırı parça başınadır: düzeltme ve hurda serbest, tekrar gönderilen satır kendini aşmaz.
    const sayim = (k: string, kind: string, delta: number, ek: Record<string, unknown> = {}) => ({ cid: cid(), pkgId: k, kind, delta, machine: k === p1k ? r.ilk : r.ikinci, ...ek });
    const tamam = sayim(p1k, 'good', 12);
    assert.equal((await ekle(operator, 'counts', tamam)).durum, 200);
    assert.equal((await ekle(operator, 'counts', tamam)).durum, 200, 'tekrar gönderim');
    const fazla = await ekle(operator, 'counts', sayim(p1k, 'good', 1));
    assert.equal(fazla.durum, 409, JSON.stringify(fazla.govde));
    assert.match(JSON.stringify(fazla.govde), /Parça 1 adedi 12: bu parçada en çok 0 sağlam/);
    assert.equal((await ekle(operator, 'counts', sayim(p1k, 'good', -2))).durum, 200, 'düzeltme');
    assert.equal((await ekle(operator, 'counts', sayim(p1k, 'good', 2))).durum, 200, 'düzeltmeden sonra kalan');
    assert.equal((await ekle(operator, 'counts', sayim(p1k, 'scrap', 3, { reason: 'H1' }))).durum, 200, 'hurda sınırsız');
    assert.equal((await ekle(operator, 'counts', sayim(p2k, 'good', 9))).durum, 409);
    assert.equal((await ekle(operator, 'counts', sayim(p2k, 'good', 8))).durum, 200);

    // Olaylar: öteki parça çalışırken başlatma ve bitirme yalnız parçanın makinesini açar ve kapatır, iş emrini değiştirmez.
    await yayinla(p1k, p2k);
    const olayi = (k: string, state: string) => ({ cid: cid(), pkgId: k, state, machine: k === p1k ? r.ilk : r.ikinci });
    const b1 = olayi(p1k, 'running');
    assert.equal((await ekle(operator, 'events', b1)).durum, 200);
    assert.equal((await yansima(b1.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(b1.cid)));
    const b2 = olayi(p2k, 'running');
    assert.equal((await ekle(operator, 'events', b2)).durum, 200);
    assert.equal((await yansima(b2.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(b2.cid)));
    const acikMakineler = async () => (await ortam!.sahip.sorgu<{ m: number }>('SELECT makine_id AS m FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 AND bitis IS NULL', [ie1])).length;
    assert.equal(await acikMakineler(), 2);
    const d1 = olayi(p1k, 'done');
    assert.equal((await ekle(operator, 'events', d1)).durum, 200);
    assert.equal((await yansima(d1.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(d1.cid)));
    assert.equal(await acikMakineler(), 1);
    const isEmriDurumu = async (id: number) => (await ortam!.sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = $1', [id]))?.d;
    assert.equal(await isEmriDurumu(ie1!), 'calisiyor', 'iş emri öteki parça bitmeden bitmedi');
    // 4727: adımın hâli parçanın hâli değildir (öteki parça çalışırken bu parça durmuş olabilir); parça paketine yazılmaz.
    const parcaPaketleri = await paketler();
    assert.deepEqual([p1k, p2k].map((k) => 'hal' in (parcaPaketleri.get(k)!.govde['tmi'] as object)), [false, false]);
    // 4695: adım sürse de bitişi kabul edilmiş parça bitmiş kalır.
    const sonuc = await istek(operator, 'POST', `/arkon/belgeler/results/${p1k}/yaz`, { taban: null, govde: { id: p1k, state: 'done', good: 1 }, kaynak: 'y1' });
    assert.equal(sonuc.durum, 200, JSON.stringify(sonuc.govde));
    assert.equal('bitisYazilmadi' in ((await paketler()).get(p1k)!.govde['tmi'] as object), false);
    const acma = await istek<{ surum?: number }>(operator, 'POST', `/arkon/belgeler/results/${p1k}/yaz`, { taban: null, govde: { id: p1k, state: 'running', good: 1 }, kaynak: 'y1' });
    assert.equal(acma.durum, 403, JSON.stringify(acma.govde));
  });

  // 4695 D2: eksik bitirilen iş CORE'da yeniden açılınca terminalin "bitti" sonucu duraklamışa döner; devam ve kalan sayım aynı işe yazılır.
  const sonucBelgesi = async (kimlik: string) =>
    (await istek<{ belge: { govde: Record<string, unknown> } | null }>(operator, 'GET', `/arkon/belgeler/results/${kimlik}`)).govde.belge?.govde ?? null;
  const sonucYaz = async (kimlik: string, govde: Record<string, unknown>): Promise<void> => {
    const c = await istek(operator, 'POST', `/arkon/belgeler/results/${kimlik}/yaz`, { taban: null, govde: { id: kimlik, ...govde }, kaynak: 'y1' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const geriAl = async (cerez: string, emirId: number, isEmriId: number) => {
    const c = await app.inject({
      method: 'POST', url: `/api/adimli-emirler/${emirId}/is-emirleri/${isEmriId}/bitisi-geri-al`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
    });
    return { durum: c.statusCode, govde: c.json<{ emir?: { durum: string }; uyari?: string | null; mesaj?: string }>() };
  };

  test('4695 bitişi geri alma: sonuç belgesi duraklar, olay düşer; devam ve kalan sayım aynı işe yazılır, ikinci bitiş toplamı bir kez taşır', async () => {
    const r = await rotaliEmirKur({ ilkParcasizOp: 10 });
    const [ie1] = await isEmriIdleri(r.emirId);
    const k = ieKimligi(ie1!);
    await yayinla(k);
    const yaz = async (tur: 'events' | 'counts', ek: Record<string, unknown>) => {
      const s = { cid: cid(), pkgId: k, machine: r.ilk, ...ek };
      assert.equal((await ekle(operator, tur, s)).durum, 200);
      assert.equal((await yansima(s.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(s.cid)));
    };
    await yaz('events', { state: 'running' });
    await yaz('counts', { kind: 'good', delta: 8 });
    await yaz('events', { state: 'done' });
    await sonucYaz(k, { state: 'done', good: 8, scrap: 0, no: 'ORN-1' });
    assert.equal((await geriAl(yetkisiz, r.emirId, ie1!)).durum, 403, 'terminal.uret yetkisi olmayan');
    assert.equal((await sonucBelgesi(k))?.['state'], 'done');

    const c = await geriAl(operator, r.emirId, ie1!);
    assert.deepEqual([c.durum, c.govde.emir?.durum, c.govde.uyari], [200, 'basladi', null], JSON.stringify(c.govde));
    const { geriAlma, ...sonuc } = (await sonucBelgesi(k))!;
    assert.deepEqual(sonuc, { id: k, state: 'paused', good: 8, scrap: 0, no: 'ORN-1' });
    assert.equal(typeof geriAlma, 'number', 'açık terminaller geri almayı bu işaretten görür');
    const olay = await vt().sorgu<{ state: string; reason: string }>(
      "SELECT govde->>'state' AS state, govde->>'reason' AS reason FROM arkon_kayit WHERE tur = 'events' AND paket_id = $1 ORDER BY id DESC LIMIT 1", [k]);
    assert.deepEqual(olay, [{ state: 'paused', reason: 'Bitiş geri alındı' }]);
    const ikinci = await geriAl(operator, r.emirId, ie1!);
    assert.equal(ikinci.durum, 409, JSON.stringify(ikinci.govde));

    await yaz('events', { state: 'running' });
    await yaz('counts', { kind: 'good', delta: 12 });
    await yaz('events', { state: 'done' });
    assert.deepEqual(await ortam!.sahip.tek('SELECT durum, saglam_adet AS saglam FROM uretim_emirleri_is_emri WHERE id = $1', [ie1]), { durum: 'tamam', saglam: 20 });
  });

  test('4695 bölünmüş iş: yalnız adedi eksik parçanın sonucu açılır, tamamlayan parça bitmiş kalır', async () => {
    const r = await rotaliEmirKur({ ilkParcasizOp: 10 });
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    const m1 = (await makinesi(ie1!)).id, m2 = (await makinesi(ie2!)).id;
    await ortam!.sahip.sorgu(
      `WITH p AS (INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES
       ($1, 1, 12, $2, now() + interval '10 minutes', now() + interval '30 minutes'), ($1, 2, 8, $3, now() + interval '12 minutes', now() + interval '25 minutes'))
       UPDATE plan_yerlesimi SET baslangic = now() + interval '10 minutes', bitis = now() + interval '30 minutes' WHERE is_emri_id = $1`,
      [ie1, m1, m2]);
    const p1 = `${ieKimligi(ie1!)}-p1`, p2 = `${ieKimligi(ie1!)}-p2`;
    await yayinla(p1, p2);
    const yaz = async (k: string, tur: 'events' | 'counts', ek: Record<string, unknown>) =>
      assert.equal((await ekle(operator, tur, { cid: cid(), pkgId: k, machine: k === p1 ? r.ilk : r.ikinci, ...ek })).durum, 200);
    await yaz(p1, 'events', { state: 'running' });
    await yaz(p2, 'events', { state: 'running' });
    await yaz(p1, 'counts', { kind: 'good', delta: 9 });
    await yaz(p2, 'counts', { kind: 'good', delta: 8 });
    await yaz(p2, 'events', { state: 'done' });
    await yaz(p1, 'events', { state: 'done' });
    await sonucYaz(p1, { state: 'done', good: 9 });
    await sonucYaz(p2, { state: 'done', good: 8 });
    assert.equal((await ortam!.sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = $1', [ie1]))?.d, 'tamam');
    const c = await geriAl(operator, r.emirId, ie1!);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([(await sonucBelgesi(p1))?.['state'], (await sonucBelgesi(p2))?.['state']], ['paused', 'done']);
  });

  // 4870: sayılmış parça hatalıya ayrılınca CORE'un sağlamı, terminalin sayım defteri, sonuç belgesi ve parça sınırı birlikte düşer.
  const sayilmisiAyir = (emirId: number, ek: Record<string, unknown>) =>
    istek(yonetici, 'POST', `/uretim-emirleri/${emirId}/hatali`, { hurdaNedeniKodu: hurdaKodu, aciklama: null, saglamdan: true, ...ek });
  const defter = async (k: string) => (await ortam!.sahip.tek<{ adet: number }>(PARCA_SAGLAMI_SQL, [k, null]))?.adet;
  const coreSaglami = async (ie: number) =>
    (await ortam!.sahip.tek<{ n: number }>("SELECT coalesce(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam'", [ie]))?.n;

  test('4870: sayılmış parça ayrılınca defter ve sonuç belgesi de düşer, düşme CORE\'a ikinci kez yansımaz; sayılmamış parçada ikisi de değişmez', async () => {
    const r = await rotaliEmirKur({ ilkParcasizOp: 10 });
    const [ie1] = await isEmriIdleri(r.emirId);
    const k = ieKimligi(ie1!);
    await yayinla(k);
    assert.equal((await ekle(operator, 'events', { cid: cid(), pkgId: k, machine: r.ilk, state: 'running' })).durum, 200);
    assert.equal((await ekle(operator, 'counts', { cid: cid(), pkgId: k, machine: r.ilk, kind: 'good', delta: 5 })).durum, 200);
    await sonucYaz(k, { state: 'running', good: 5, scrap: 0, meas: { 1: { v: 20.3, ok: false } } });
    const onceBelge = await sonucBelgesi(k);
    const c = await sayilmisiAyir(r.emirId, { isEmriId: ie1, adet: 1 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await coreSaglami(ie1!), await defter(k)], [4, 4]);
    const { meas: _olcum, ...onceki } = onceBelge!, { meas, ...sonra } = (await sonucBelgesi(k))!;
    assert.deepEqual(sonra, { ...onceki, good: 4 });
    assert.deepEqual(meas, onceBelge!['meas'], 'ölçümler olduğu gibi kalır');
    const satir = await ortam!.sahip.tek<{ makine: string; kisi: number; yansima: number }>(
      `SELECT k.makine, k.kisi_id AS kisi, (SELECT count(*)::int FROM arkon_tmi_yansima y WHERE y.kayit_id = k.id) AS yansima
         FROM arkon_kayit k WHERE k.tur = 'counts' AND k.paket_id = $1 AND k.cid LIKE 'hatali-%'`, [k]);
    assert.deepEqual(satir, { makine: r.ilk, kisi: yoneticiId, yansima: 0 });
    assert.equal((await istek(yonetici, 'POST', `/uretim-emirleri/${r.emirId}/hatali`, { isEmriId: ie1, hurdaNedeniKodu: hurdaKodu, adet: 1, aciklama: null })).durum, 200);
    assert.deepEqual([await coreSaglami(ie1!), await defter(k), (await sonucBelgesi(k))?.['good']], [4, 4, 4]);
    assert.equal((await sayilmisiAyir(r.emirId, { isEmriId: ie1, adet: 5 })).durum, 400, 'sayılandan fazla');
    assert.deepEqual([await coreSaglami(ie1!), await defter(k), (await sonucBelgesi(k))?.['good']], [4, 4, 4]);
    // Sonucu henüz yazılmamış işte, emrin eski paketinde belge kalmışsa da düşme sayımın yapıldığı defterdedir.
    const emirPaketi = `tmi-ue-${String(r.emirId)}`;
    await ortam!.sahip.sorgu("UPDATE arkon_belge SET kimlik = $2 WHERE depo = 'results' AND kimlik = $1", [k, emirPaketi]);
    assert.equal((await sayilmisiAyir(r.emirId, { isEmriId: ie1, adet: 1 })).durum, 200);
    assert.deepEqual([await coreSaglami(ie1!), await defter(k), (await sonucBelgesi(emirPaketi))?.['good']], [3, 3, 4]);
  });

  test('4870: elle girilen adet sayım defterinde yoktur; ondan ayrılan defteri eksiye düşürmez', async () => {
    const r = await rotaliEmirKur({ ilkParcasizOp: 10 });
    const [ie1] = await isEmriIdleri(r.emirId);
    const k = ieKimligi(ie1!);
    await yayinla(k);
    assert.equal((await ekle(operator, 'events', { cid: cid(), pkgId: k, machine: r.ilk, state: 'running' })).durum, 200);
    assert.equal((await ekle(operator, 'counts', { cid: cid(), pkgId: k, machine: r.ilk, kind: 'good', delta: 2 })).durum, 200);
    await ortam!.sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id) SELECT emir_id, kisi_id, istasyon_id, tur, 3, false, is_emri_id FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam'", [ie1]);
    assert.deepEqual([await coreSaglami(ie1!), await defter(k)], [5, 2]);
    assert.equal((await sayilmisiAyir(r.emirId, { isEmriId: ie1, adet: 4 })).durum, 200);
    assert.deepEqual([await coreSaglami(ie1!), await defter(k)], [1, 0]);
  });

  test('4870 bölünmüş iş: yalnız ayrılan parçanın defteri düşer; adedi dolmuş parçada ayırdıktan sonra +1 yazılır', async () => {
    const r = await rotaliEmirKur({ ilkParcasizOp: 10 });
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    const m1 = (await makinesi(ie1!)).id, m2 = (await makinesi(ie2!)).id;
    await ortam!.sahip.sorgu(
      `WITH p AS (INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES
       ($1, 1, 12, $2, now() + interval '10 minutes', now() + interval '30 minutes'), ($1, 2, 8, $3, now() + interval '12 minutes', now() + interval '25 minutes'))
       UPDATE plan_yerlesimi SET baslangic = now() + interval '10 minutes', bitis = now() + interval '30 minutes' WHERE is_emri_id = $1`,
      [ie1, m1, m2]);
    const p1 = `${ieKimligi(ie1!)}-p1`, p2 = `${ieKimligi(ie1!)}-p2`;
    await yayinla(p1, p2);
    const say = (k: string, delta: number) => ekle(operator, 'counts', { cid: cid(), pkgId: k, machine: k === p1 ? r.ilk : r.ikinci, kind: 'good', delta });
    assert.equal((await ekle(operator, 'events', { cid: cid(), pkgId: p1, machine: r.ilk, state: 'running' })).durum, 200);
    assert.equal((await say(p1, 5)).durum, 200);
    assert.equal((await say(p2, 8)).durum, 200);
    await sonucYaz(p1, { state: 'running', good: 5 });
    await sonucYaz(p2, { state: 'running', good: 8 });
    assert.equal((await say(p2, 1)).durum, 409, 'parça adedi dolu');
    const c = await sayilmisiAyir(r.emirId, { isEmriId: ie1, payNo: 2, adet: 1 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await defter(p1), await defter(p2), await coreSaglami(ie1!)], [5, 7, 12]);
    assert.deepEqual([(await sonucBelgesi(p1))?.['good'], (await sonucBelgesi(p2))?.['good']], [5, 7]);
    assert.equal((await say(p2, 1)).durum, 200, 'ayrılan yerine sayılır');
  });

  // Test2 3820 B1: bölünmüş işin kişiye yerleşmiş parçasının paketinde de kişi adı (Hazırlık "Kişi" sütunu parça planından okur).
  test('elle bölünmüş iş: kişiye yerleşmiş parçanın plan kaynağında kişi adı', async () => {
    const r = await rotaliEmirKur();
    const [ie1] = await isEmriIdleri(r.emirId);
    const m1 = (await makinesi(ie1!)).id;
    await ortam!.sahip.sorgu(
      `WITH p AS (INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, kisi_id, baslangic, bitis) VALUES
       ($1, 1, 12, $2, NULL, now() + interval '10 minutes', now() + interval '30 minutes'), ($1, 2, 8, NULL, $3, now() + interval '12 minutes', now() + interval '25 minutes'))
       UPDATE plan_yerlesimi SET baslangic = now() + interval '10 minutes', bitis = now() + interval '30 minutes' WHERE is_emri_id = $1`,
      [ie1, m1, yoneticiId]);
    const liste = await paketler();
    assert.deepEqual((tmiPlani(liste.get(`${ieKimligi(ie1!)}-p2`)?.govde) as { kaynak?: unknown } | undefined)?.kaynak, { tur: 'kisi', id: yoneticiId, ad: 'Deneme Yönetici' });
    assert.deepEqual((tmiPlani(liste.get(`${ieKimligi(ie1!)}-p1`)?.govde) as { kaynak?: unknown } | undefined)?.kaynak, { tur: 'makine', id: m1 });
  });

  // 4386: kişiye atanmış iş emrinin paketinde bugünkü yer kişinin adını taşır (Hazırlık "Kişi" sütunu, plan yokken); makinede ad yazılmaz.
  test('kişiye atanmış iş emrinin paketinde tmi.yer kişi adını taşır', async () => {
    const r = await rotaliEmirKur();
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = NULL, kisi_id = $2 WHERE id = $1', [ie1, yoneticiId]);
    const liste = await paketler();
    const yer = (id: number) => (liste.get(ieKimligi(id))?.govde['tmi'] as { yer?: unknown } | undefined)?.yer;
    assert.deepEqual(yer(ie1!), { tur: 'kisi', id: yoneticiId, ad: 'Deneme Yönetici' });
    assert.deepEqual(yer(ie2!), await makinesi(ie2!));
  });

  const canliPlanAyari = async (acik: boolean): Promise<void> => {
    await ortam!.sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'arkon.yalniz-canli-plan'");
    if (acik) await ortam!.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('arkon.yalniz-canli-plan', 'true', $1)", [yoneticiId]);
  };

  // Kart #1257: A4 kuralı ayardır, varsayılanı kapalı. Kapalıyken plansız iş başlar; plan durumu pakette bilgi olarak kalır.
  test('canlı plan ayarı kapalıyken (varsayılan) plana yerleşmemiş iş emri paketi başlatılır ve CORE\'a yazılır', async () => {
    const r = await rotaliEmirKur({ plansiz: true });
    const [ie1] = await isEmriIdleri(r.emirId);
    assert.deepEqual(tmiPlani((await paketler()).get(ieKimligi(ie1!))?.govde), { canli: false, sira: null, eslesiyor: false, kaynak: null, zorunlu: false });
    // 2189-1 a: ayar kapalıyken de Hazırlık'ta yayınlanmamış paket başlatılmaz; kayıt girmez, emir planlı kalır.
    const taslakta = ieOlay(ie1!, 'running', { machine: r.ilk });
    const ret = await ekle(operator, 'events', taslakta);
    assert.equal(ret.durum, 400, JSON.stringify(ret.govde));
    assert.match(JSON.stringify(ret.govde), /Terminale gönderilmedi/);
    assert.equal(await kayitSayisi(taslakta.cid), 0);
    assert.equal((await emirOku(r.emirId)).durum, 'planli');
    await yayinla(ieKimligi(ie1!));
    const satir = ieOlay(ie1!, 'running', { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', satir)).durum, 200);
    assert.equal((await yansima(satir.cid))?.sonuc, 'yazildi');
    assert.equal((await emirOku(r.emirId)).durum, 'basladi');
  });

  // 3322 (Risk K1): Adım Durumu'nda elle "hazır değil" yazılan durduran madde (CNC) terminalden ilk başlatmayı da kapatır; neden kişiyle yazar.
  // Otomatiğe dönünce (kaldir) aynı iş başlar. Uyaran madde ve yayın bu kapıya girmez (yayının kapısı burada ayrıca, 2189-1 a).
  test('3322: elle durdurulan CNC maddesi terminal başlatmasını reddeder; otomatiğe dönünce başlar', async () => {
    const r = await rotaliEmirKur({ plansiz: true });
    const [ie1] = await isEmriIdleri(r.emirId);
    await yayinla(ieKimligi(ie1!));
    const elle = (olay: 'eksik' | 'kaldir') => ortam!.sahip.sorgu(
      'INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, sistem_hali, kisi_id) VALUES ($1, $2, $3, $4, $5)',
      [ie1, 'cnc', olay, olay === 'eksik' ? 'tamam' : null, yoneticiId]);
    await elle('eksik');
    const durdu = ieOlay(ie1!, 'running', { machine: r.ilk });
    const ret = await ekle(operator, 'events', durdu);
    assert.equal(ret.durum, 409, JSON.stringify(ret.govde));
    assert.match(JSON.stringify(ret.govde), /elle durduruldu/);
    assert.equal(await kayitSayisi(durdu.cid), 0);
    assert.equal((await emirOku(r.emirId)).durum, 'planli');
    await elle('kaldir');
    const satir = ieOlay(ie1!, 'running', { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', satir)).durum, 200);
    assert.equal((await emirOku(r.emirId)).durum, 'basladi');
    // Risk K2: başlamış iş durmaz; elle "hazır değil" duraklatmayı ve devamı kapatmaz.
    await elle('eksik');
    for (const state of ['paused', 'running']) {
      const c = await ekle(operator, 'events', ieOlay(ie1!, state, { machine: r.ilk }));
      assert.equal(c.durum, 200, `${state}: ${JSON.stringify(c.govde)}`);
    }
  });

  // 4039 (3991 a): yayını elle onaylı iş emrinde hiç yayınlanmamış TMI taslağı başlar (2893-2 b); Hazırlık'ta yayınlanıp geri çekilen paket
  // elle onaya rağmen başlamaz (geri çekme bilerek yapılır).
  test('4039: elle yayın onayı taslağı açar, geri çekilen paketi açmaz', async () => {
    const r = await rotaliEmirKur({ plansiz: true });
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    for (const ie of [ie1!, ie2!]) {
      await ortam!.sahip.sorgu(
        'INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, sistem_hali, kisi_id) VALUES ($1, $2, $3, $4, $5)',
        [ie, 'yayin', 'onay', 'eksik', yoneticiId]);
    }
    const geriCekilen = (await paketler()).get(ieKimligi(ie2!))!.govde;
    const y = await paketYaz(ieKimligi(ie2!), null, { ...geriCekilen, status: 'draft', version: 1, publishedAt: 1764500000000, steps: [{ id: 's1' }] });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    const ret = await ekle(operator, 'events', ieOlay(ie2!, 'running', { machine: r.ilk }));
    assert.equal(ret.durum, 400, JSON.stringify(ret.govde));
    assert.match(JSON.stringify(ret.govde), /Terminale gönderilmedi/);
    const satir = ieOlay(ie1!, 'running', { machine: r.ilk });
    const c = await ekle(operator, 'events', satir);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await emirOku(r.emirId)).durum, 'basladi');
  });

  // Kart #1257: rotasız emrin adımı Hazırlık'a iş emri paketi olarak gelir; plan durumu yoktur, ayar açıkken de başlar. Kaynaksız adım istasyonsuz
  // pakettir: Hazırlık'ta görünür, yayını reddedilir.
  test('rotasız emrin adımları Hazırlık\'ta paket olur, ayar açıkken de başlar; kaynaksız adım istasyonsuz paket olur ve yayınlanamaz', async (t) => {
    const r = await rotaliEmirKur({ plansiz: true });
    const [rie] = await isEmriIdleri(r.emirId);
    const k = (await ortam!.sahip.tek<{ tip: number; makine: number }>('SELECT operasyon_tipi_id AS tip, makine_id AS makine FROM uretim_emirleri_is_emri WHERE id = $1', [rie]))!;
    const ac = await istek<{ uretimEmriId: number }>(yonetici, 'POST', '/adimli-emirler/rotasiz', { projeId: denemeProjeId, malzemeNo: r.kart, adet: 4, teslim: null });
    assert.equal(ac.durum, 200, JSON.stringify(ac.govde));
    const id = ac.govde.uretimEmriId;
    const adimEkle = async (oncekiOpNo: number | null, opNo: number, kaynak: { tur: 'makine'; id: number } | null) => {
      const surum = ((await adimliEmir(id)) as { emir: { surum: number } }).emir.surum;
      const c = await istek(yonetici, 'POST', `/adimli-emirler/${id}/adim-ekle`, {
        oncekiOpNo, opNo, ad: `Rotasız ${opNo}`, operasyonTipiId: k.tip, kaynak, ayarSuresiDk: '5', birimSureDk: '2', terminGun: null, surum,
      });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    await adimEkle(null, 10, { tur: 'makine', id: k.makine });
    await adimEkle(10, 20, null);
    const [a1, a2] = await isEmriIdleri(id);
    const liste = await paketler();
    const p1 = liste.get(ieKimligi(a1!))?.govde as Paket & { tmi: Record<string, unknown> };
    const p2 = liste.get(ieKimligi(a2!))?.govde as Paket & { tmi: Record<string, unknown> };
    assert.ok(p1 && p2, 'iki adımın paketi Hazırlık\'ta');
    assert.deepEqual([p1['machine'], p1.tmi['plan'], p1.tmi['emirId']], [r.ilk, null, id]);
    assert.equal(p2['machine'], '', 'kaynaksız adım istasyonsuz');
    const ret = await paketYaz(ieKimligi(a2!), null, { ...p2, status: 'published', steps: [{ id: 's1' }] });
    assert.equal(ret.durum, 400, JSON.stringify(ret.govde));
    assert.match(JSON.stringify(ret.govde), /İstasyonu seçilmemiş/);
    const y = await paketYaz(ieKimligi(a1!), null, { ...p1, status: 'published', steps: [{ id: 's1' }] });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    await canliPlanAyari(true);
    t.after(() => canliPlanAyari(false));
    const satir = ieOlay(a1!, 'running', { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', satir)).durum, 200);
    assert.equal((await yansima(satir.cid))?.sonuc, 'yazildi', 'rotasız adım plana girmez, ayar açıkken de başlar');
    // Makinesiz iş emrinin istasyonu iş emrinin kendisindendir: istasyonu yazılınca paket o istasyonla gelir.
    await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE id = $1', [a2, r.ikinciId]);
    const p2b = (await paketler()).get(ieKimligi(a2!))?.govde as Paket | undefined;
    assert.equal(p2b?.['machine'], r.ikinci, 'makinesiz adım iş emrinin istasyonuyla');
  });

  // A4 (kart #199), ayar açıkken: operatör paketi yalnız canlı planda iş emrinin kaynağına yerleşmiş işte görür; başlatma da yalnız onda kabul edilir.
  test('iş emri paketi: plan canlı değilse ya da başka makineye yerleşmişse başlatma reddedilir; canlı ve eşleşince başlar; başlamış işin devamı plana bakmaz', async (t) => {
    await canliPlanAyari(true);
    t.after(() => canliPlanAyari(false));
    const r = await rotaliEmirKur({ plansiz: true });
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    const makineler = new Map((await ortam!.sahip.sorgu<{ id: number; makineId: number }>(
      'SELECT id, makine_id AS "makineId" FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [r.emirId])).map((x) => [x.id, x.makineId]));
    const planOku = async (ie: number) => tmiPlani((await paketler()).get(ieKimligi(ie))?.govde);
    assert.deepEqual(await planOku(ie1!), { canli: false, sira: null, eslesiyor: false, kaynak: null, zorunlu: true });
    // Açık taslakta yerleşmiş ama canlıya alınmamış iş: uyarı nedenini söyler; taslaktan çıkınca işaret kalkar.
    const senaryo = (await ortam!.sahip.tek<{ id: number }>(
      "INSERT INTO plan_senaryosu (ad, taban_plan_surumu, acan_kisi_id) SELECT 'Deneme taslak', surum, $1 FROM plan_durumu RETURNING id", [yoneticiId]))!.id;
    await ortam!.sahip.sorgu(
      `INSERT INTO plan_senaryo_yerlesimi (senaryo_id, is_emri_id, makine_id, kisi_id, baslangic, bitis, kilitli, dondurulmus, elle_sira)
       VALUES ($1, $2, $3, NULL, now(), now() + interval '30 minutes', false, false, NULL)`, [senaryo, ie1, makineler.get(ie1!)]);
    assert.deepEqual(await planOku(ie1!), { canli: false, sira: null, eslesiyor: false, kaynak: null, zorunlu: true, taslakta: true });
    await ortam!.sahip.sorgu('DELETE FROM plan_senaryo_yerlesimi WHERE senaryo_id = $1', [senaryo]);
    // Yöneticinin açık taslağı kalmasın: plan yazımı kişinin açık taslağını sürdürür, öteki testleri etkiler.
    await ortam!.sahip.sorgu('DELETE FROM plan_senaryosu WHERE id = $1', [senaryo]);
    assert.deepEqual(await planOku(ie1!), { canli: false, sira: null, eslesiyor: false, kaynak: null, zorunlu: true });
    await yayinla(ieKimligi(ie1!));
    const reddedilir = async () => {
      const satir = ieOlay(ie1!, 'running', { machine: r.ilk });
      const c = await ekle(operator, 'events', satir);
      assert.equal(c.durum, 400, JSON.stringify(c.govde));
      assert.match(JSON.stringify(c.govde), /Plan canlıya alınmadı/);
      assert.equal(await kayitSayisi(satir.cid), 0);
      assert.equal((await emirOku(r.emirId)).durum, 'planli');
    };
    await reddedilir();
    await canliyaYerlestir(ie1!, { makine: makineler.get(ie2!)! });
    assert.deepEqual(await planOku(ie1!), { canli: true, sira: 1, eslesiyor: false, kaynak: { tur: 'makine', id: makineler.get(ie2!) }, zorunlu: true });
    await reddedilir();
    await canliyaYerlestir(ie2!, { kisi: yoneticiId });
    assert.deepEqual(await planOku(ie2!), { canli: true, sira: 1, eslesiyor: true, kaynak: { tur: 'kisi', id: yoneticiId, ad: 'Deneme Yönetici' }, zorunlu: true }, 'kişi kaynağında istasyon eşleşmesi yeter; 3820: ad Hazırlık tablosu için');
    await canliyaYerlestir(ie1!, { makine: makineler.get(ie1!)! });
    assert.deepEqual(await planOku(ie1!), { canli: true, sira: 1, eslesiyor: true, kaynak: { tur: 'makine', id: makineler.get(ie1!) }, zorunlu: true });
    for (const satir of [ieOlay(ie1!, 'running', { machine: r.ilk }), ieOlay(ie1!, 'paused', { machine: r.ilk })]) {
      assert.equal((await ekle(operator, 'events', satir)).durum, 200);
      assert.equal((await yansima(satir.cid))?.sonuc, 'yazildi');
    }
    await plandanCikar(ie1!);
    const devam = ieOlay(ie1!, 'running', { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', devam)).durum, 200, 'başlamış işin devamı');
    assert.equal((await yansima(devam.cid))?.sonuc, 'yazildi');
  });

  // 3784 (Test2 B2): ayar açıkken plana yerleşmemiş iş reddedilir; Hazırlık aynı istasyonun başka makinesine verince atanmış iş açık sayılır,
  // başlatma kabul edilir ve iş atanan makinede açılır. Ataması olmayan plansız iş hâlâ reddedilir.
  test('3784: canlı plan ayarı açıkken saha ataması olan plansız iş başlar, atanan makinede açılır; atamasız plansız iş reddedilir', async (t) => {
    await canliPlanAyari(true);
    t.after(() => canliPlanAyari(false));
    const r = await rotaliEmirKur({ plansiz: true });
    const [ie1] = await isEmriIdleri(r.emirId);
    const kod = `YMS${(sayac += 1)}`;
    const hedef = (await ortam!.sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [kod, 'Tezgah', r.ilkId]))!.id;
    await yayinla(ieKimligi(ie1!));
    assert.deepEqual((await sonPaketIletisi(ieKimligi(ie1!)))?.['st'], [r.ilk], '4214 D2a: paket yazımı iletisi istasyonu taşır');
    const once = ieOlay(ie1!, 'running', { machine: r.ilk });
    const ret = await ekle(operator, 'events', once);
    assert.equal(ret.durum, 400, JSON.stringify(ret.govde));
    assert.match(JSON.stringify(ret.govde), /Plan canlıya alınmadı/);
    const ver = await istek(yonetici, 'POST', '/arkon/saha-atamasi/ver', { isEmriId: ie1, tur: 'makine', hedef: kod, neden: 'ariza', kaynak: 'y1' });
    assert.equal(ver.durum, 200, JSON.stringify(ver.govde));
    // 4214 D2a: ileti işin ve hedefin istasyonunu taşır (terminal yalnız kendine değen iletide okur); hedef aynı istasyonda.
    assert.deepEqual((await sonPaketIletisi(ieKimligi(ie1!)))?.['st'], [r.ilk]);
    const plan = tmiPlani((await paketler()).get(ieKimligi(ie1!))?.govde) as { saha?: { hedef: string } } | null;
    assert.equal(plan?.saha?.hedef, kod);
    const satir = ieOlay(ie1!, 'running', { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', satir)).durum, 200);
    assert.equal((await yansima(satir.cid))?.sonuc, 'yazildi');
    assert.equal((await emirOku(r.emirId)).durum, 'basladi');
    const acik = await ortam!.sahip.tek<{ makine_id: number }>('SELECT makine_id FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL', [r.emirId]);
    assert.equal(acik?.makine_id, hedef);
  });

  // 4213-2: "Sorarak geç" kipli engel (atama dışı) başlatmayı kuralGecisi ayrıntısıyla reddeder; operatör gerekçeyle onaylar. Onay yalnız
  // kendi, reddedilmiş ve çözülmemiş kaydı içindir; ikinci onay ikinci başlatma yazmaz.
  test('4213-2: Sorarak geç reddi gerekçe penceresi ayrıntısını taşır; onay işi başlatır, yansımayı çözer, iz yazar; başkası, rolsüz ve ikinci onay reddedilir', async (t) => {
    const ayar = (deger: string) => ortam!.sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.terminal-atama-disi', to_jsonb($1::text), $2)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [deger, yoneticiId]);
    await ayar('sor');
    t.after(() => ortam!.sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.terminal-atama-disi'"));
    const r = await rotaliEmirKur();
    const [ie1] = await isEmriIdleri(r.emirId);
    const kod = `YMS${(sayac += 1)}`;
    await ortam!.sahip.sorgu('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3)', [kod, 'Tezgah', r.ilkId]);
    await yayinla(ieKimligi(ie1!));
    const ver = await istek(yonetici, 'POST', '/arkon/saha-atamasi/ver', { isEmriId: ie1, tur: 'makine', hedef: kod, neden: 'ariza', kaynak: 'y1' });
    assert.equal(ver.durum, 200, JSON.stringify(ver.govde));
    const basla = ieOlay(ie1!, 'running', { machine: r.ilk, mcs: [r.makineKodlari[0]] });
    const c = await istek<{ reddedilen: { cid: string; kuralGecisi?: { emirId: number; eylem: string; engeller: { kural: string }[] } }[] }>(
      operator, 'POST', '/arkon/kayitlar/events/ekle', { satirlar: [basla], kaynak: 'y1' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const red = c.govde.reddedilen.find((x) => x.cid === basla.cid);
    assert.deepEqual([red?.kuralGecisi?.emirId, red?.kuralGecisi?.eylem, red?.kuralGecisi?.engeller.map((e) => e.kural)], [r.emirId, 'baslat', ['atama-disi']]);
    assert.equal((await yansima(basla.cid))?.sonuc, 'reddedildi');
    const onay = (cerez: string, govde: Record<string, unknown>) => istek<{ tamam?: true; mesaj?: string }>(cerez, 'POST', '/arkon/kural-gecisi', {
      emirId: r.emirId, cid: basla.cid, kuralGecisi: { kurallar: ['atama-disi'], gerekce: 'ORN-TEZGAH arızalı, bakım bekleniyor' }, ...govde,
    });
    assert.equal((await onay('', {})).durum, 401);
    assert.equal((await onay(yetkisiz, {})).durum, 403, 'başkasının kaydı');
    assert.equal((await onay(operator, { cid: 'yok-cid' })).durum, 404);
    assert.equal((await onay(operator, { kuralGecisi: { kurallar: ['atama-disi'], gerekce: 'kısa' } })).durum, 400, 'gerekçe en az 10');
    // Gerekçe engelin kuralını kapsamazsa komut yine reddedilir: 409 ayrıntısı yeni engel listesini taşır, yansıma reddedilmiş kalır.
    const eksikKural = await istek<{ ayrinti?: { kuralGecisi?: { kural: string; metin: string }[] } }>(operator, 'POST', '/arkon/kural-gecisi', {
      emirId: r.emirId, cid: basla.cid, kuralGecisi: { kurallar: ['makine-ayrimi'], gerekce: 'ORN-TEZGAH arızalı, bakım bekleniyor' },
    });
    assert.equal(eksikKural.durum, 409, JSON.stringify(eksikKural.govde));
    assert.deepEqual(eksikKural.govde.ayrinti?.kuralGecisi?.map((e) => e.kural), ['atama-disi']);
    assert.equal((await yansima(basla.cid))?.sonuc, 'reddedildi');
    // Arkon kayıt rolü olmayan kişi kendi reddedilen kaydını da onaylayamaz (bakım rolü olay yazamaz).
    const rolu = (await ortam!.sahip.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'gecici_op1'"))!.id;
    await ortam!.sahip.sorgu("UPDATE rol_islemi SET islem = 'arkon.bakim' WHERE rol_id = $1 AND islem = 'arkon.operator'", [rolu]);
    try {
      const rolsuz = await onay(operator, {});
      assert.equal(rolsuz.durum, 403, JSON.stringify(rolsuz.govde));
      assert.match(rolsuz.govde.mesaj ?? '', /Rolünüz bu kayıt türünü/);
    } finally {
      await ortam!.sahip.sorgu("UPDATE rol_islemi SET islem = 'arkon.operator' WHERE rol_id = $1 AND islem = 'arkon.bakim'", [rolu]);
    }
    assert.equal((await emirOku(r.emirId)).durum, 'planli', 'reddedilen onaylar işi başlatmaz');
    const ok = await onay(operator, {});
    assert.equal(ok.durum, 200, JSON.stringify(ok.govde));
    assert.equal((await emirOku(r.emirId)).durum, 'basladi');
    assert.deepEqual(await yansima(basla.cid), { sonuc: 'yazildi', neden: null, emir_id: r.emirId });
    const iz = await ortam!.sahip.sorgu<{ kural: string; kip: string; gerekce: string; kisi_id: number }>(
      'SELECT kural, kip, gerekce, kisi_id FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1', [r.emirId]);
    assert.deepEqual(iz, [{ kural: 'atama-disi', kip: 'sor', gerekce: 'ORN-TEZGAH arızalı, bakım bekleniyor', kisi_id: operatorId }]);
    const ikinci = await onay(operator, {});
    assert.equal(ikinci.durum, 409, 'çözülmüş kayıt yeniden onaylanmaz');
    assert.equal((await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1', [r.emirId]))?.n, 1);
  });

  // 4213-2 makine devral: dolu makinedeki başlatma "makine dolu" reddi alır; devralma da Sorarak geç engeline takılır. Gerekçe gövdede
  // ya da devralmayı doğuran kayıtta gelir; gerekçesiz devralma 409 ve ayrıntıda engel listesi.
  test('4213-2 makine devral: gerekçesiz 409 kuralGecisi; gövdedeki ya da kayıttaki gerekçeyle devralır, iz eylem devral', async (t) => {
    await ortam!.sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.terminal-atama-disi', to_jsonb('sor'::text), $1)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [yoneticiId]);
    t.after(() => ortam!.sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.terminal-atama-disi'"));
    const gerekce = 'ORN-TEZGAH arızalı, bakım bekleniyor';
    const kur = async () => {
      const r = await rotaliEmirKur({ plansiz: true });
      const [ie1] = await isEmriIdleri(r.emirId);
      const kod = `YMD${(sayac += 1)}`;
      await ortam!.sahip.sorgu('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3)', [kod, 'Tezgah', r.ilkId]);
      await paketiKaydet(r.emirId, r.ilk);
      const ver = await istek(yonetici, 'POST', '/arkon/saha-atamasi/ver', { isEmriId: ie1, tur: 'makine', hedef: kod, neden: 'ariza', kaynak: 'y1' });
      assert.equal(ver.durum, 200, JSON.stringify(ver.govde));
      istasyonId = r.ilkId;
      const tutan = await emirAc();
      const makine = r.makineKodlari[0]!;
      const tutanOlay = olay(tutan, 'running', { mcs: [makine] });
      await olayEkle(operator, tutanOlay);
      assert.equal((await yansima(tutanOlay.cid))?.sonuc, 'yazildi');
      return { r, makine };
    };
    const izler = (emirId: number) => ortam!.sahip.sorgu<{ kural: string; eylem: string; gerekce: string | null; kisi_id: number }>(
      'SELECT kural, eylem, gerekce, kisi_id FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1', [emirId]);
    const { r, makine } = await kur();
    const op2Ad = `kgd${(sayac += 1)}`;
    const op2 = await operatorKur(op2Ad);
    const op2Id = await kisiKimligi(op2Ad);
    const basla = olay(r.emirId, 'running', { machine: r.ilk, mcs: [makine] });
    const red = (await olayEkle(op2, basla)).govde.reddedilen[0];
    assert.ok(red?.makineDolu, JSON.stringify(red));
    const kullanimId = red.makineDolu.doluOlan.kullanimId;
    const devral = (govde: Record<string, unknown>) => istek<{ mesaj?: string; ayrinti?: { kuralGecisi?: { kural: string }[] } }>(
      op2, 'POST', '/arkon/makine-devral', { emirId: r.emirId, kullanimId, cid: basla.cid, ...govde });
    const gerekcesiz = await devral({});
    assert.equal(gerekcesiz.durum, 409, JSON.stringify(gerekcesiz.govde));
    assert.deepEqual(gerekcesiz.govde.ayrinti?.kuralGecisi?.map((x) => x.kural), ['atama-disi']);
    assert.deepEqual(await izler(r.emirId), []);
    const ok = await devral({ kuralGecisi: { kurallar: ['atama-disi'], gerekce } });
    assert.equal(ok.durum, 200, JSON.stringify(ok.govde));
    assert.deepEqual(await izler(r.emirId), [{ kural: 'atama-disi', eylem: 'devral', gerekce, kisi_id: op2Id }]);

    const k2 = await kur();
    await vt().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [op2Id, k2.r.ilkId]);
    const kayitli = olay(k2.r.emirId, 'running', { machine: k2.r.ilk, mcs: [k2.makine], kuralGecisi: { kurallar: ['atama-disi'], gerekce } });
    const red2 = (await olayEkle(op2, kayitli)).govde.reddedilen[0];
    assert.ok(red2?.makineDolu, JSON.stringify(red2));
    const ok2 = await istek(op2, 'POST', '/arkon/makine-devral', { emirId: k2.r.emirId, kullanimId: red2.makineDolu.doluOlan.kullanimId, cid: kayitli.cid });
    assert.equal(ok2.durum, 200, JSON.stringify(ok2.govde));
    assert.deepEqual((await izler(k2.r.emirId)).map((x) => [x.eylem, x.gerekce]), [['devral', gerekce]], 'gerekçe devralmayı doğuran kayıttan');
  });

  test('4214 D2a: başka istasyona saha atamasının iletisi işin ve hedefin istasyonunu taşır', async () => {
    const r = await rotaliEmirKur({ plansiz: true });
    const [ie1] = await isEmriIdleri(r.emirId);
    const iki = [r.ilk, r.ikinci].sort();
    const kod = `YMD${(sayac += 1)}`;
    await ortam!.sahip.sorgu('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3)', [kod, 'Tezgah', r.ikinciId]);
    await yayinla(ieKimligi(ie1!));
    const ver = await istek(yonetici, 'POST', '/arkon/saha-atamasi/ver', { isEmriId: ie1, tur: 'makine', hedef: kod, neden: 'ariza', onay: true, kaynak: 'y1' });
    assert.equal(ver.durum, 200, JSON.stringify(ver.govde));
    assert.deepEqual((await sonPaketIletisi(ieKimligi(ie1!)))?.['st'], iki, 'saha ataması: işin ve hedefin istasyonu');
    // Yeniden atama: önceki yer (ikinci istasyondaki makine) de haber alır; hedef işin kendi istasyonunda.
    const kod2 = `YMD${(sayac += 1)}`;
    await ortam!.sahip.sorgu('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3)', [kod2, 'Tezgah', r.ilkId]);
    const ver2 = await istek(yonetici, 'POST', '/arkon/saha-atamasi/ver', { isEmriId: ie1, tur: 'makine', hedef: kod2, neden: 'ariza', onay: true, kaynak: 'y1' });
    assert.equal(ver2.durum, 200, JSON.stringify(ver2.govde));
    assert.deepEqual((await sonPaketIletisi(ieKimligi(ie1!)))?.['st'], iki, 'yeniden atama: işin, önceki yerin ve hedefin istasyonu');
  });

  // A4: Arkon Planlama'daki sıralama plan taslağına gider; canlı ve operatör müdür canlıya alana dek eski sırada kalır.
  test('Arkon Planlama sırası: CORE işinin sırası plan taslağına yazılır, canlı değişmez; eski ekran, geçersiz sıra ve yetkisiz reddedilir', async () => {
    const r = await rotaliEmirKur({ ucuncuIlkte: true });
    await herGunCalisir();
    const [ie1, , ie3] = await isEmriIdleri(r.emirId);
    const kaynak = await makinesi(ie1!);
    const sirala = async (cerez: string, onceki: number[], yeni: number[]) => istek<{ taslakId: number; taslakAcildi: boolean }>(
      cerez, 'POST', '/arkon/plan-sira/sirala', { kaynak, onceki, yeni, planSurumu: await planSurumuOku() });
    const planlamaci = await kisiKur(`pl${(sayac += 1)}`, ['arkon.planlama', 'sayfa.arkon', 'plan.yaz']);
    const yazamayan = await kisiKur(`pl${(sayac += 1)}`, ['arkon.planlama', 'sayfa.arkon']);
    assert.equal((await sirala(operator, [ie1!, ie3!], [ie3!, ie1!])).durum, 403, 'Arkon operatörü');
    assert.equal((await sirala(yazamayan, [ie1!, ie3!], [ie3!, ie1!])).durum, 403, 'plan.yaz yok');
    assert.equal((await sirala(planlamaci, [ie1!, ie3!], [ie3!, ie3!])).durum, 400);
    assert.equal((await sirala(planlamaci, [ie3!, ie1!], [ie1!, ie3!])).durum, 409, 'ekranın gördüğü sıra canlıdakiyle aynı değil');
    // Ekran açıldıktan sonra aynı makinenin canlı kuyruğuna yeni iş girer (canlıya alma plan sürümünü artırır): ekranın sürümüyle sıralama reddedilir.
    const ekranSurumu = await planSurumuOku();
    await ortam!.sahip.sorgu('UPDATE plan_durumu SET surum = surum + 1');
    const eskiEkran = await istek(planlamaci, 'POST', '/arkon/plan-sira/sirala', { kaynak, onceki: [ie1!, ie3!], yeni: [ie3!, ie1!], planSurumu: ekranSurumu });
    assert.equal(eskiEkran.durum, 409, JSON.stringify(eskiEkran.govde));
    assert.match(JSON.stringify(eskiEkran.govde), /Plan değişti/);
    const c = await sirala(planlamaci, [ie1!, ie3!], [ie3!, ie1!]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.taslakAcildi, true, 'reddedilen istekler taslak açmadı');
    const taslak = await ortam!.sahip.sorgu<{ id: number; s: number }>(
      'SELECT is_emri_id AS id, elle_sira AS s FROM plan_senaryo_yerlesimi WHERE senaryo_id = $1 AND elle_sira IS NOT NULL ORDER BY elle_sira', [c.govde.taslakId]);
    assert.deepEqual(taslak.map((x) => x.id), [ie3, ie1]);
    const liste = await paketler();
    assert.equal((tmiPlani(liste.get(ieKimligi(ie1!))?.govde) as { sira: number }).sira, 1, 'canlı sıra değişmedi');
    assert.equal((tmiPlani(liste.get(ieKimligi(ie3!))?.govde) as { sira: number }).sira, 2);
    const ikinci = await sirala(planlamaci, [ie1!, ie3!], [ie3!, ie1!]);
    assert.equal(ikinci.durum, 200, JSON.stringify(ikinci.govde));
    assert.equal(ikinci.govde.taslakAcildi, false, 'aynı taslak');
  });

  // A4 denetim bulguları: Arkon rolü `plan.edit` ister (plan.yaz yetmez); yerinden oynamayan iş (kilitli, dondurulmuş) varken
  // kuyruğun geri kalanı sıralanır. 147 a: sıra taslakta kalır, paket bunu `siraOnayi` ile söyler (taslakta, onayda); taslak onaylanıp
  // canlıya alınınca Arkon yeni sırayı canlı plandan okur ve etiket kalkar.
  test('Arkon Planlama sırası: kilitli iş yerinde kalınca öteki işler sıralanır, yerinden oynatılırsa reddedilir; onay bekleyen sıra pakette görünür, canlıya alınınca paket sırası değişir', async () => {
    const r = await rotaliEmirKur({ ucuncuIlkte: true });
    const [ie1, ie2, ie3] = await isEmriIdleri(r.emirId);
    const kaynak = await makinesi(ie1!);
    // ADR 0018: canlıya alma sunucu motoruyla dizer; motor planlama sayfasının çalışma kaydı olmadan çözmez (409) ve vardiyası tanımsız
    // tezgâha yer vermez (168 b). Kayıt boş yazılır, bütün iş merkezleri her gün çalışır.
    await herGunCalisir();
    const kayit = await istek(yonetici, 'POST', '/plan/planlama-kayitlari/yaz', {
      anahtar: PLANLAMA_ANAHTARI, bicim: 'json', beklenenSurum: null,
      deger: {
        surum: 2, rrSavedAt: null, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, kapali: [], olaylar: [], plan: null,
        w: { famK: 0.3, mat: 'uyari', dondurma: 0 }, param: { tampon: false, tamponZ: 0, acilPay: 0 },
        D: { meta: { ad: 'Deneme', baslangic: tesisGunu(Date.now()) }, vardiyalar: [], calismaGunleri: {}, tatiller: [], urunler: [], malzemeler: [],
          tezgahlar: [], personel: [], siparisler: [], ayarlar: {} },
      },
    });
    assert.equal(kayit.durum, 200, JSON.stringify(kayit.govde));
    await canliyaYerlestir(ie3!, { makine: kaynak.id }, 60);
    await canliyaYerlestir(ie2!, { makine: kaynak.id }, 100);
    await ortam!.sahip.sorgu('UPDATE plan_yerlesimi SET kilitli = true WHERE is_emri_id = $1', [ie1]);
    // 248 a: canlıdaki işler 4 saatin dışına alınır; bu test 4 saat kuralını değil Arkon sırasını sınar.
    await ortam!.sahip.sorgu("UPDATE plan_yerlesimi SET baslangic = baslangic + interval '1 day', bitis = bitis + interval '1 day' WHERE is_emri_id = ANY($1::int[])", [[ie1, ie2, ie3]]);
    const sirala = async (cerez: string, onceki: number[], yeni: number[]) => istek<{ taslakId: number; taslakAcildi: boolean }>(
      cerez, 'POST', '/arkon/plan-sira/sirala', { kaynak, onceki, yeni, planSurumu: await planSurumuOku() });
    const amir = await kisiKur(`pl${(sayac += 1)}`, ['arkon.amir', 'sayfa.arkon', 'plan.yaz']);
    const planlamaci = await kisiKur(`pl${(sayac += 1)}`, ['arkon.planlama', 'sayfa.arkon', 'plan.yaz', 'plan.studyo']);
    const ret = await sirala(amir, [ie1!, ie3!, ie2!], [ie1!, ie2!, ie3!]);
    assert.equal(ret.durum, 403, 'plan.yaz var, Arkon rolünde plan.edit yok');
    assert.match(JSON.stringify(ret.govde), /İş sırasını değiştirme yetkiniz yok/);
    const oynar = await sirala(planlamaci, [ie1!, ie3!, ie2!], [ie3!, ie1!, ie2!]);
    assert.equal(oynar.durum, 409, JSON.stringify(oynar.govde));
    assert.match(JSON.stringify(oynar.govde), /yerinden oynatılamaz/);
    const c = await sirala(planlamaci, [ie1!, ie3!, ie2!], [ie1!, ie2!, ie3!]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const taslak = await ortam!.sahip.sorgu<{ id: number }>(
      'SELECT is_emri_id AS id FROM plan_senaryo_yerlesimi WHERE senaryo_id = $1 AND elle_sira IS NOT NULL ORDER BY elle_sira', [c.govde.taslakId]);
    assert.deepEqual(taslak.map((x) => x.id), [ie2, ie3], 'kilitli iş plana gitmez');
    const sira = async (ie: number) => (tmiPlani((await paketler()).get(ieKimligi(ie))?.govde) as { sira: number }).sira;
    const onay = async () => {
      const liste = await paketler();
      return [ie1!, ie2!, ie3!].map((ie) => (tmiPlani(liste.get(ieKimligi(ie))?.govde) as { siraOnayi?: string }).siraOnayi ?? null);
    };
    assert.deepEqual([await sira(ie1!), await sira(ie3!), await sira(ie2!)], [1, 2, 3], 'taslak canlıya alınmadı');
    assert.deepEqual(await onay(), [null, 'taslakta', 'taslakta'], 'yalnız taşınan işler; kilitli iş taslağa gitmedi');
    const surumu = async () => (await ortam!.sahip.tek<{ surum: number }>('SELECT surum FROM plan_senaryosu WHERE id = $1', [c.govde.taslakId]))!.surum;
    const gonder = await istek(planlamaci, 'POST', `/plan/senaryolar/${c.govde.taslakId}/onaya-gonder`, { surum: await surumu() });
    assert.equal(gonder.durum, 200, JSON.stringify(gonder.govde));
    assert.deepEqual(await onay(), [null, 'onayda', 'onayda']);
    assert.deepEqual([await sira(ie1!), await sira(ie3!), await sira(ie2!)], [1, 2, 3], 'onay bekleyen sıra canlı değil');
    const al = await istek(yonetici, 'POST', `/plan/senaryolar/${c.govde.taslakId}/canliya-al`, { surum: await surumu(), cakismalariKabul: true });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    assert.deepEqual([await sira(ie1!), await sira(ie2!), await sira(ie3!)], [1, 2, 3], 'canlıya alınınca yeni sıra');
    assert.deepEqual(await onay(), [null, null, null], 'canlıya alınan sıra artık beklemiyor');
  });

  // Kart #199 (3b): makinede çalışan işin önüne iş alınabilir, operatör öndeki işe geçince çalışan duraklatılır; dondurulmuş başlamış iş yerinde kalır.
  test('Arkon Planlama sırası: başlamış iş dondurulmamışsa önüne iş alınır ve taslağa gider; dondurulunca yerinden oynatılamaz', async () => {
    const r = await rotaliEmirKur({ ucuncuIlkte: true });
    await herGunCalisir();
    const [ie1, ie2, ie3] = await isEmriIdleri(r.emirId);
    const kaynak = await makinesi(ie1!);
    await canliyaYerlestir(ie3!, { makine: kaynak.id }, 60);
    await canliyaYerlestir(ie2!, { makine: kaynak.id }, 100);
    await yayinla(ieKimligi(ie1!));
    const basla = ieOlay(ie1!, 'running', { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', basla)).durum, 200);
    assert.equal((await yansima(basla.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(basla.cid)));
    assert.equal((await emirOku(r.emirId)).durum, 'basladi');
    const planlamaci = await kisiKur(`pl${(sayac += 1)}`, ['arkon.planlama', 'sayfa.arkon', 'plan.yaz']);
    const sirala = async (onceki: number[], yeni: number[]) => istek<{ taslakId: number; taslakAcildi: boolean }>(
      planlamaci, 'POST', '/arkon/plan-sira/sirala', { kaynak, onceki, yeni, planSurumu: await planSurumuOku() });
    const c = await sirala([ie1!, ie3!, ie2!], [ie3!, ie1!, ie2!]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const taslak = await ortam!.sahip.sorgu<{ id: number }>(
      'SELECT is_emri_id AS id FROM plan_senaryo_yerlesimi WHERE senaryo_id = $1 AND elle_sira IS NOT NULL ORDER BY elle_sira', [c.govde.taslakId]);
    assert.deepEqual(taslak.map((x) => x.id).filter((id) => [ie1, ie2, ie3].includes(id)), [ie3, ie1, ie2], 'başlamış iş de sıralanır');
    await ortam!.sahip.sorgu('UPDATE plan_yerlesimi SET dondurulmus = true WHERE is_emri_id = $1', [ie1]);
    const ret = await sirala([ie1!, ie3!, ie2!], [ie3!, ie1!, ie2!]);
    assert.equal(ret.durum, 409, JSON.stringify(ret.govde));
    assert.match(JSON.stringify(ret.govde), /Kilitli ya da dondurulmuş iş yerinden oynatılamaz/);
  });

  // Kart 527 (519 1 c, 522): Üretim Hazırlık kuyruğu kendi sırasını yazar, plan değişmez; paket plan saatini ve Hazırlık sırasını taşır.
  test('kuyruk sırası: Hazırlık istasyon kuyruğunu sıralar, plan ve taslak değişmez; eski ekran, geçersiz sıra, yetkisiz, kapsam dışı ve kilitli iş reddedilir; plan sırasına döner', async () => {
    const r = await rotaliEmirKur({ ucuncuIlkte: true });
    const [ie1, , ie3] = await isEmriIdleri(r.emirId);
    const [k1, k3] = [ieKimligi(ie1!), ieKimligi(ie3!)];
    const tmiAlani = (p: Paket | undefined, ad: string): unknown => (p?.['tmi'] as Record<string, unknown> | undefined)?.[ad];
    const sirala = (cerez: string, onceki: string[], yeni: string[], istasyon = r.ilk) =>
      istek<{ surum: number }>(cerez, 'POST', '/arkon/kuyruk-sira/sirala', { istasyon, onceki, yeni, kaynak: 'y1' });
    const hazirlikci = await kisiKur(`kq${(sayac += 1)}`, ['arkon.hazirlik', 'sayfa.arkon', 'arkon.kuyruk-sirala']);
    const planlamaci = await kisiKur(`kq${(sayac += 1)}`, ['arkon.planlama', 'sayfa.arkon', 'plan.yaz']);
    const ilk = await paketler();
    assert.equal(tmiAlani(ilk.get(k1)?.govde, 'kuyruk'), undefined, 'sıralanmamış kuyrukta Hazırlık sırası yok');
    const saat = tmiAlani(ilk.get(k1)?.govde, 'planSaati') as { baslangic: string; bitis: string };
    assert.ok(Date.parse(saat.bitis) > Date.parse(saat.baslangic), JSON.stringify(saat));
    const senaryolar = async () => (await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM plan_senaryosu'))!.n;
    const taslakOnce = await senaryolar();

    assert.equal((await sirala(operator, [k1, k3], [k3, k1])).durum, 403, 'Arkon operatörü');
    assert.equal((await sirala(planlamaci, [k1, k3], [k3, k1])).durum, 403, 'kuyruk işlemi olmayan planlamacı');
    assert.equal((await sirala(hazirlikci, [k1, k3], [k3, k3])).durum, 400, 'yinelenen iş');
    assert.equal((await sirala(hazirlikci, [k1, 'oz-p1'], ['oz-p1', k1])).durum, 400, 'CORE iş emri paketi değil');
    assert.equal((await sirala(hazirlikci, [k1], [k1])).durum, 409, 'ekran kuyruğun bir kısmını görüyor');
    assert.equal((await sirala(hazirlikci, [k1, k3], [k1, k3])).durum, 400, 'sıra değişmedi');
    assert.equal((await sirala(hazirlikci, [k1, k3], [k3, k1], 'YOK-ISTASYON')).durum, 404);

    const c = await sirala(hazirlikci, [k1, k3], [k3, k1]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const sonra = await paketler();
    assert.deepEqual([k3, k1].map((k) => (tmiAlani(sonra.get(k)?.govde, 'kuyruk') as { sira: number }).sira), [1, 2]);
    assert.match((tmiAlani(sonra.get(k3)?.govde, 'kuyruk') as { kisi: string }).kisi, /^Deneme kq/, 'kişi sunucudan');
    assert.deepEqual([k1, k3].map((k) => (tmiPlani(sonra.get(k)?.govde) as { sira: number }).sira), [1, 2], 'canlı plan sırası değişmedi');
    assert.equal(await senaryolar(), taslakOnce, 'plan taslağı açılmadı');
    assert.equal((await sirala(hazirlikci, [k1, k3], [k3, k1])).durum, 409, 'ekran başkasının sıralamasından önceki sırayı görüyor');

    const yasakAdi = `kq${(sayac += 1)}`;
    await kisiKur(yasakAdi, ['arkon.hazirlik', 'sayfa.arkon', 'arkon.kuyruk-sirala']);
    await ortam!.sahip.sorgu("INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) SELECT id, $2 FROM kisi WHERE kullanici_adi = $1", [yasakAdi, r.ikinciMerkez]);
    assert.equal((await sirala(await girisCerezi(yasakAdi), [k3, k1], [k1, k3])).durum, 403, 'kapsam dışındaki istasyon');

    await ortam!.sahip.sorgu('UPDATE plan_yerlesimi SET kilitli = true WHERE is_emri_id = $1', [ie1]);
    const kilitli = await sirala(hazirlikci, [k3, k1], [k1, k3]);
    assert.equal(kilitli.durum, 409, JSON.stringify(kilitli.govde));
    assert.match(JSON.stringify(kilitli.govde), /yerinden oynatılamaz/);
    await ortam!.sahip.sorgu('UPDATE plan_yerlesimi SET kilitli = false WHERE is_emri_id = $1', [ie1]);

    const don = (cerez: string) => istek<{ silinen: number }>(cerez, 'POST', '/arkon/kuyruk-sira/plana-don', { istasyon: r.ilk, kaynak: 'y1' });
    assert.equal((await don(planlamaci)).durum, 403);
    const d = await don(hazirlikci);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal(d.govde.silinen, 2);
    assert.equal(tmiAlani((await paketler()).get(k3)?.govde, 'kuyruk'), undefined, 'kuyruk yeniden plan sırasında');
    assert.equal((await don(hazirlikci)).durum, 409, 'Hazırlık sırası yok');
  });

  // Plan işi başka istasyona alınca Hazırlık sırası o işte geçersizdir: iş yeni istasyonunda sırasız durur.
  test('kuyruk sırası: plan işi başka istasyona alınca eski istasyondaki sıra işe uygulanmaz', async () => {
    const r = await rotaliEmirKur({ ucuncuIlkte: true });
    const [ie1, ie2, ie3] = await isEmriIdleri(r.emirId);
    const hazirlikci = await kisiKur(`kq${(sayac += 1)}`, ['arkon.hazirlik', 'sayfa.arkon', 'arkon.kuyruk-sirala']);
    const c = await istek(hazirlikci, 'POST', '/arkon/kuyruk-sira/sirala', { istasyon: r.ilk, onceki: [ieKimligi(ie1!), ieKimligi(ie3!)], yeni: [ieKimligi(ie3!), ieKimligi(ie1!)], kaynak: 'y1' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    for (const ie of [ie1!, ie3!]) assert.deepEqual((await sonPaketIletisi(ieKimligi(ie)))?.['st'], [r.ilk], '4214 D2a: kuyruk iletisi istasyonu taşır');
    const ikinciMakine = (await makinesi(ie2!)).id;
    await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE id = $1', [ie3, ikinciMakine]);
    await canliyaYerlestir(ie3!, { makine: ikinciMakine }, 200);
    const p = (await paketler()).get(ieKimligi(ie3!))?.govde;
    assert.equal(p?.['machine'], r.ikinci);
    assert.equal((p?.['tmi'] as Record<string, unknown>)['kuyruk'], undefined);
  });

  // Demo 2.16 (kart #544): emrin bir adımı çalışırken aynı emrin bekleyen adımı Arkon'dan sıralanır (çalışan adım kart #199 3b testinde).
  test('Arkon Planlama sırası: başlamış emrin bekleyen adımının önüne başka emrin adımı alınır', async () => {
    const a = await rotaliEmirKur({ ucuncuIlkte: true });
    await herGunCalisir();
    const [a1, , a3] = await isEmriIdleri(a.emirId);
    const kaynak = await makinesi(a1!);
    const b = await rotaliEmirKur({ ucuncuIlkte: true });
    const [, , b3] = await isEmriIdleri(b.emirId);
    await canliyaYerlestir(a3!, { makine: kaynak.id }, 60);
    await canliyaYerlestir(b3!, { makine: kaynak.id }, 120);
    await yayinla(ieKimligi(a1!));
    const basla = ieOlay(a1!, 'running', { machine: a.ilk });
    assert.equal((await ekle(operator, 'events', basla)).durum, 200);
    assert.equal((await yansima(basla.cid))?.sonuc, 'yazildi');
    const planlamaci = await kisiKur(`pl${(sayac += 1)}`, ['arkon.planlama', 'sayfa.arkon', 'plan.yaz']);
    const sirala = async (onceki: number[], yeni: number[]) => istek<{ taslakId: number }>(
      planlamaci, 'POST', '/arkon/plan-sira/sirala', { kaynak, onceki, yeni, planSurumu: await planSurumuOku() });
    const c = await sirala([a1!, a3!, b3!], [a1!, b3!, a3!]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const taslak = await ortam!.sahip.sorgu<{ id: number }>(
      'SELECT is_emri_id AS id FROM plan_senaryo_yerlesimi WHERE senaryo_id = $1 AND elle_sira IS NOT NULL ORDER BY elle_sira', [c.govde.taslakId]);
    assert.deepEqual(taslak.map((x) => x.id).filter((id) => [a3, b3].includes(id)), [b3, a3]);
  });

  // Plan canlıya alınmadan yayınlanan paket, iş bitince "Planlanmadı" diye takılı kalmaz: bitmiş iş emrinin paketinde plan durumu yoktur.
  test('iş emri paketi: plandan önce yayınlanan paket iş emri bitince plan durumu taşımaz; yazımı da eklemez', async () => {
    const r = await rotaliEmirKur({ plansiz: true });
    const [ie1] = await isEmriIdleri(r.emirId);
    const taslak = (await paketOku(ieKimligi(ie1!)))!;
    assert.deepEqual(tmiPlani(taslak.govde), { canli: false, sira: null, eslesiyor: false, kaynak: null, zorunlu: false });
    const y = await paketYaz(ieKimligi(ie1!), null, { ...taslak.govde, status: 'published', steps: [{ id: 's1' }] });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    const makine = (await ortam!.sahip.tek<{ m: number }>('SELECT makine_id AS m FROM uretim_emirleri_is_emri WHERE id = $1', [ie1]))!.m;
    await canliyaYerlestir(ie1!, { makine });
    for (const satir of [ieOlay(ie1!, 'running', { machine: r.ilk }), ieOlay(ie1!, 'done', { machine: r.ilk })]) {
      assert.equal((await ekle(operator, 'events', satir)).durum, 200);
      assert.equal((await yansima(satir.cid))?.sonuc, 'yazildi');
    }
    const kayitli = await vt().tek<{ g: Paket }>("SELECT govde AS g FROM arkon_belge WHERE depo = 'pkgs' AND kimlik = $1", [ieKimligi(ie1!)]);
    assert.deepEqual(tmiPlani(kayitli!.g), { canli: false, sira: null, eslesiyor: false, kaynak: null, zorunlu: false }, 'kayıtlı satır yayın anındaki durumu taşır');
    const tek = (await paketOku(ieKimligi(ie1!)))!;
    assert.equal(tmiPlani(tek.govde), undefined, 'tek okuma');
    const liste = (await paketler()).get(ieKimligi(ie1!));
    assert.equal(tmiPlani(liste?.govde), undefined, 'liste');
    assert.equal(liste?.surum, tek.surum);
    const yaz = await paketYaz(ieKimligi(ie1!), tek.surum, { ...tek.govde, note: 'bitti', tmi: { ...(tek.govde['tmi'] as object), plan: { canli: true } } });
    assert.equal(yaz.durum, 200, JSON.stringify(yaz.govde));
    assert.equal(yaz.govde.sonuc, 'yazildi', JSON.stringify(yaz.govde));
    const sonra = await vt().tek<{ g: Paket }>("SELECT govde AS g FROM arkon_belge WHERE depo = 'pkgs' AND kimlik = $1", [ieKimligi(ie1!)]);
    assert.equal(tmiPlani(sonra!.g), undefined, 'istemcinin gönderdiği plan yazılmaz');
    assert.equal(sonra!.g['note'], 'bitti');
    // Silme de aynı okumayla karşılaştırır: kayıtlı satırda eski plan dursa bile okunan sürümle silinir (eskiSurum değil).
    await ortam!.sahip.sorgu(
      `UPDATE arkon_belge SET govde = jsonb_set(govde, '{tmi,plan}', '{"canli": false, "sira": null, "eslesiyor": false}') WHERE depo = 'pkgs' AND kimlik = $1`, [ieKimligi(ie1!)]);
    const silinecek = (await paketOku(ieKimligi(ie1!)))!;
    assert.equal(tmiPlani(silinecek.govde), undefined);
    const sil = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${ieKimligi(ie1!)}/sil`, { taban: silinecek.surum, kaynak: 'y1' });
    assert.equal(sil.durum, 200, JSON.stringify(sil.govde));
    assert.equal(await paketOku(ieKimligi(ie1!)), null);
  });

  test('4694-1 a: hatalı parça karar beklerken sonraki iş terminalden sağlamlarla biter; birleşme bir sonraki adıma geçer', async () => {
    const sahip = ortam!.sahip;
    const r = await rotaliEmirKur({ ucuncuIlkte: true });
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    await yayinla(ieKimligi(ie1!), ieKimligi(ie2!));
    const kaydet = async (kimlik: string, tur: 'events' | 'counts', satir: { cid: string }) => {
      const c = await ekle(kimlik, tur, satir);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const y = await yansima(satir.cid);
      assert.equal(y?.sonuc, 'yazildi', JSON.stringify([c.govde, y]));
    };
    await kaydet(yonetici, 'events', ieOlay(ie1!, 'running', { machine: r.ilk, [KARTSIZ_GEREKCE_ALANI]: 'ORN kart yok' }));
    await kaydet(operator, 'counts', ieSayim(ie1!, 'good', 18, { machine: r.ilk }));
    await ilkParcaOnay(r.emirId);
    const h = await istek<{ hedefEmir: { id: number } }>(yonetici, 'POST', `/uretim-emirleri/${r.emirId}/hatali`, { isEmriId: ie1, hurdaNedeniKodu: hurdaKodu, adet: 2, aciklama: null });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    const birlesme = async () => (await sahip.tek<{ op: number }>('SELECT birlesme_op_no AS op FROM uretim_emri WHERE id = $1', [h.govde.hedefEmir.id]))!.op;
    await kaydet(yonetici, 'events', ieOlay(ie1!, 'done', { machine: r.ilk }));
    assert.equal(await birlesme(), 20);
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE id = $1", [ie2]);
    await kaydet(yonetici, 'events', ieOlay(ie2!, 'running', { machine: r.ikinci }));
    await kaydet(operator, 'counts', ieSayim(ie2!, 'good', 18, { machine: r.ikinci }));
    await ilkParcaOnay(r.emirId);
    await kaydet(yonetici, 'events', ieOlay(ie2!, 'done', { machine: r.ikinci }));
    assert.equal(await birlesme(), 30);
  });

  // 4697 (Risk K4): çevrimdışı kuyruktan gelen başlatma "önceki adımın parçası teslim alınmadı" ile reddedilince ardındaki sayımlar kaybolmaz:
  // başlatmayı bekler, satır gevşetilip iş başlayınca yazılır.
  test('4697: teslimsiz başlatma Durdur\'da reddedilir, ardından gelen sayımlar bekler; Uyarıyla geç\'te başlayınca yazılır ve uyarı cevapta döner', async () => {
    const SATIR = 'uretim-emirleri.onceki-teslim-gecisi';
    const sahip = ortam!.sahip;
    const r = await rotaliEmirKur({ girdi: true });
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    await yayinla(ieKimligi(ie1!), ieKimligi(ie2!));
    const paketListesi = await paketler();
    assert.deepEqual([ie1, ie2].map((x) => tmiAlani(paketListesi.get(ieKimligi(x!))?.govde)['oncullu']), [undefined, true], 'terminal öncülü olan adımı paketten bilir');
    const kaydet = async (kimlik: string, tur: 'events' | 'counts', satir: { cid: string }) => {
      const c = await ekle(kimlik, tur, satir) as Cevap<{ eklenen: number; reddedilen: { cid: string; ileti: string }[]; uyarilar?: { cid: string; ileti: string }[] }>;
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return { ret: c.govde.reddedilen.map((x) => x.ileti), uyari: (c.govde.uyarilar ?? []).map((x) => x.ileti).join(' '), sonuc: (await yansima(satir.cid))?.sonuc };
    };
    assert.equal((await kaydet(yonetici, 'events', ieOlay(ie1!, 'running', { machine: r.ilk, [KARTSIZ_GEREKCE_ALANI]: 'ORN kart yok' }))).sonuc, 'yazildi');
    assert.equal((await kaydet(operator, 'counts', ieSayim(ie1!, 'good', 20, { machine: r.ilk }))).sonuc, 'yazildi');
    await ilkParcaOnay(r.emirId);
    assert.equal((await kaydet(yonetici, 'events', ieOlay(ie1!, 'done', { machine: r.ilk }))).sonuc, 'yazildi');

    const basla = () => kaydet(operator, 'events', ieOlay(ie2!, 'running', { machine: r.ikinci }));
    const sayilan = async () => (await sahip.tek<{ adet: number }>(
      'SELECT coalesce(sum(adet), 0)::int AS adet FROM uretim_sayimi WHERE emir_id = $1 AND is_emri_id = $2', [r.emirId, ie2]))!.adet;
    const kipYaz = (deger: string) => sahip.sorgu(
      'INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2, $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger', [SATIR, JSON.stringify(deger), yoneticiId]);
    await kipYaz('durdur');
    assert.match((await basla()).ret.join(' '), /malzemesi istasyonda görünmüyor/);
    for (const adet of [2, 3]) assert.equal((await kaydet(operator, 'counts', ieSayim(ie2!, 'good', adet, { machine: r.ikinci }))).sonuc, 'bekliyor');
    assert.equal(await sayilan(), 0);
    await kipYaz('uyar');
    try {
      const b = await basla();
      assert.deepEqual([b.ret, b.sonuc], [[], 'yazildi']);
      assert.match(b.uyari, /Önceki adımın parçası bu istasyonda teslim alınmadan iş başladı/);
      await kaydet(operator, 'counts', ieSayim(ie2!, 'good', 1, { machine: r.ikinci }));
      assert.equal(await sayilan(), 6);
    } finally {
      await sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [SATIR]);
    }
  });

  // 4390 (Test bakışı 1): Üretim Terminali'nin sayımı operatör kaynağıdır. "Malzeme istasyonda yok" Durdurur iken girdisi istasyonda
  // olmayan sağlam sayım reddedilir; Uyarır iken (satır yokken de: kurulum Uyarır, kullanıcı 11.12) yazılır, iz kalır, uyarı cevapta döner.
  test('4390: Arkon sağlam sayımı girdi istasyonda yokken Durdurur\'da reddedilir; Uyarır\'da (kurulum) yazılır, iz kalır, cevapta uyarı döner', async () => {
    const SATIR = 'uretim-emirleri.terminal-malzeme-yok';
    const sahip = ortam!.sahip;
    const r = await rotaliEmirKur({ ilkParcasizOp: 10, girdi: true });
    const [ie1] = await isEmriIdleri(r.emirId);
    await yayinla(ieKimligi(ie1!));
    const uyarisi = (c: { govde: unknown }, cid: string): string =>
      ((c.govde as { uyarilar?: { cid: string; ileti: string }[] }).uyarilar ?? []).find((u) => u.cid === cid)?.ileti ?? '';
    const reddi = (c: { govde: unknown }, cid: string) => ((c.govde as { reddedilen?: { cid: string; ileti: string }[] }).reddedilen ?? []).filter((x) => x.cid === cid);
    const izler = () => sahip.sorgu<{ kip: string; eylem: string; kisi: number }>(
      "SELECT kip, eylem, kisi_id AS kisi FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 AND kural = 'malzeme-yok' ORDER BY id", [r.emirId]);
    // Girdili adım kartsız yalnız yetkilinin gerekçesiyle başlar (3337); sayımı operatör yapar.
    const basla = ieOlay(ie1!, 'running', { machine: r.ilk, [KARTSIZ_GEREKCE_ALANI]: 'ORN kart yok' });
    assert.equal((await ekle(yonetici, 'events', basla)).durum, 200);
    assert.equal((await yansima(basla.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(basla.cid)));

    const kipYaz = (deger: string) => sahip.sorgu(
      'INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2, $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger',
      [SATIR, JSON.stringify(deger), yoneticiId]);
    await kipYaz('durdur');
    const red = ieSayim(ie1!, 'good', 2, { machine: r.ilk });
    const c1 = await ekle(operator, 'counts', red);
    assert.equal(c1.durum, 200, JSON.stringify(c1.govde));
    assert.equal((await yansima(red.cid))?.sonuc, 'reddedildi', JSON.stringify(await yansima(red.cid)));
    assert.equal(reddi(c1, red.cid).length, 1, 'Durdurur: operatöre ret döner');
    assert.deepEqual(await izler(), [], 'Durdurur iz yazmaz');

    await kipYaz('gec');
    try {
      const gec = ieSayim(ie1!, 'good', 2, { machine: r.ilk });
      const c2 = await ekle(operator, 'counts', gec);
      assert.equal(c2.durum, 200, JSON.stringify(c2.govde));
      assert.equal((await yansima(gec.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(gec.cid)));
      assert.deepEqual(reddi(c2, gec.cid), []);
      assert.match(uyarisi(c2, gec.cid), /Hammadde \(.+\) istasyonda [\d.,]+ eksik; eksiye düştü, stok düzeltecek\./);
      assert.deepEqual((await izler()).map((x) => [x.kip, x.eylem, x.kisi]), [['gec', 'sayim', operatorId]]);
      // Satır yok: kurulum Uyarır; sayım yine yazılır, ikinci iz ve uyarı.
      await sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [SATIR]);
      const kurulum = ieSayim(ie1!, 'good', 1, { machine: r.ilk });
      const c3 = await ekle(operator, 'counts', kurulum);
      assert.equal((await yansima(kurulum.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(kurulum.cid)));
      assert.match(uyarisi(c3, kurulum.cid), /istasyonda [\d.,]+ eksik; eksiye düştü, stok düzeltecek\./);
      assert.equal((await izler()).length, 2);
    } finally {
      await sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [SATIR]);
    }
  });

  test('5347: paket işin Hazırlık’tan geçip geçmediğini adım adım taşır; öteki adımın ayarı ve hazırlıksız başlatma ayar sayılmaz', async () => {
    const r = await rotaliEmirKur();
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    await yayinla(ieKimligi(ie1!), ieKimligi(ie2!));
    const ayar = async () => Promise.all([ie1!, ie2!].map(async (ie) => ((await paketOku(ieKimligi(ie)))?.govde['tmi'] as { ayarYapildi?: boolean } | undefined)?.ayarYapildi));
    const yaz = async (satir: ReturnType<typeof ieOlay>) => {
      assert.equal((await ekle(operator, 'events', satir)).durum, 200);
      assert.equal((await yansima(satir.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(satir.cid)));
    };
    assert.deepEqual(await ayar(), [false, false]);
    await yaz(ieOlay(ie1!, 'running', { machine: r.ilk }));
    assert.deepEqual(await ayar(), [false, false], 'başlatmak ayar yapmak değildir');
    await yaz(ieOlay(ie1!, 'paused', { machine: r.ilk }));
    assert.deepEqual(await ayar(), [false, false], 'durdurmak ayar yapmak değildir');
    await yaz(ieOlay(ie2!, 'setup', { machine: r.ikinci }));
    assert.deepEqual(await ayar(), [false, true]);
    await yaz(ieOlay(ie2!, 'running', { machine: r.ikinci }));
    assert.deepEqual(await ayar(), [false, true], 'ayar üretime geçince de yapılmıştır');
  });

  test('iş emri paketi (639): sonraki adımın paketi sırası gelmeden uyarıyla başlar ve sayar; önceki adım bitmeden bitmez; ilk adım bitince emir sürene geçer; bitmiş adımın paketi yazmaz', async () => {
    const r = await rotaliEmirKur();
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    const uyarisi = (c: { govde: unknown }, cid: string): string =>
      ((c.govde as { uyarilar?: { cid: string; ileti: string }[] }).uyarilar ?? []).find((u) => u.cid === cid)?.ileti ?? '';
    await yayinla(ieKimligi(ie1!), ieKimligi(ie2!));
    // 626 a: ikinci adımın paketiyle erken başlatma reddedilmez; TMI'de adım başlar, operatör uyarıyı görür.
    const erkenBasla = ieOlay(ie2!, 'running', { machine: r.ikinci });
    const basla = await ekle(operator, 'events', erkenBasla);
    assert.equal(basla.durum, 200, JSON.stringify(basla.govde));
    assert.equal((await yansima(erkenBasla.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(erkenBasla.cid)));
    assert.match(uyarisi(basla, erkenBasla.cid), /OP 10 bitmeden OP 20 başlatıldı\./);
    // 647 a: önceki adımın teslim etmediği parça sayılır, uyarır; sayım kendi adımına düşer.
    const erkenSayim = ieSayim(ie2!, 'good', 2, { machine: r.ikinci });
    const sayim = await ekle(operator, 'counts', erkenSayim);
    assert.equal(sayim.durum, 200);
    assert.equal((await yansima(erkenSayim.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(erkenSayim.cid)));
    assert.match(uyarisi(sayim, erkenSayim.cid), /2 fazla \(OP 20\)/);
    // 639h: fazla sayan adımın paketi eksi bakiyeyi taşır; ilk adımınki taşımaz.
    const eksi = async (ie: number) => ((await paketOku(ieKimligi(ie)))?.govde['tmi'] as { eksi?: number } | undefined)?.eksi;
    assert.equal(await eksi(ie2!), 2);
    assert.equal(await eksi(ie1!), undefined);
    // 3894: paket adımın sunucudaki sağlamını taşır (karar bekleyen dahil); terminal açılışta sayacı bundan aşağıda tutmaz.
    const saglam = async (ie: number) => ((await paketOku(ieKimligi(ie)))?.govde['tmi'] as { saglam?: number } | undefined)?.saglam;
    assert.equal(await saglam(ie2!), 2);
    assert.equal(await saglam(ie1!), 0, 'sayımı olmayan adımda sıfır gerçek sıfırdır');
    // İlk adım kendi paketiyle başlar ve sayar; ikinci adım ilk adım bitmeden bitmez (649 a).
    for (const [tur, satir] of [['events', ieOlay(ie1!, 'running', { machine: r.ilk })], ['counts', ieSayim(ie1!, 'good', 3, { machine: r.ilk })]] as const) {
      assert.equal((await ekle(operator, tur, satir)).durum, 200);
      assert.equal((await yansima(satir.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(satir.cid)));
    }
    assert.equal(await saglam(ie1!), 3, 'ilk parça kararı beklenirken sayılan parça da sayaçtadır');
    await ilkParcaOnay(r.emirId);
    assert.equal(await eksi(ie2!), undefined, 'önceki adım teslim edince eksi bakiye kapanır');
    assert.equal(await saglam(ie1!), 3, 'karar sağlamı değiştirmez');
    // İki açık adım: ilk adımın paketiyle duraklatma yalnız o adımı duraklatır, ikinci adım sürer; devam yine kendi adımına gider.
    const durak = ieOlay(ie1!, 'paused', { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', durak)).durum, 200);
    assert.equal((await yansima(durak.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(durak.cid)));
    assert.deepEqual((await emirOku(r.emirId)).acikAdimlar?.map((a) => [a.isEmriId, a.calisma]), [[ie1, 'durakli'], [ie2, 'calisiyor']]);
    const devam = ieOlay(ie1!, 'running', { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', devam)).durum, 200);
    assert.equal((await yansima(devam.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(devam.cid)));
    assert.deepEqual((await emirOku(r.emirId)).acikAdimlar?.map((a) => a.calisma), ['calisiyor', 'calisiyor']);
    const erkenBitir = ieOlay(ie2!, 'done', { machine: r.ikinci });
    assert.equal((await ekle(operator, 'events', erkenBitir)).durum, 200);
    assert.deepEqual([(await yansima(erkenBitir.cid))?.sonuc, (await yansima(erkenBitir.cid))?.neden], ['reddedildi', 'OP 10 bitmeden OP 20 bitirilemez; önce OP 10 bitirilmeli.']);
    const ilkBitir = ieOlay(ie1!, 'done', { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', ilkBitir)).durum, 200);
    assert.equal((await yansima(ilkBitir.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(ilkBitir.cid)));
    const s = ieSayim(ie2!, 'good', 3, { machine: r.ikinci });
    assert.equal((await ekle(operator, 'counts', s)).durum, 200);
    assert.equal((await yansima(s.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(s.cid)));
    const calisan = (await adimliEmir(r.emirId)) as { emir: { isEmirleri: { id: number; durum: string; saglamAdet: number | null }[] } };
    assert.equal(calisan.emir.isEmirleri.find((i) => i.id === ie2)?.durum, 'calisiyor');
    assert.equal((await emirOku(r.emirId)).istasyon?.id, r.ikinciId);
    // Bitmiş adımın paketi: yeniden başlatma eşlenmez; yeniden gelen bitirme gizli türdendir (zaten bitmiş).
    const eski = ieOlay(ie1!, 'running', { machine: r.ilk });
    const eskiBitir = ieOlay(ie1!, 'done', { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', eski)).durum, 200);
    assert.equal((await ekle(operator, 'events', eskiBitir)).durum, 200);
    assert.equal((await yansima(eski.cid))?.neden, PAKET_ADIM_SIRASI);
    assert.equal((await yansima(eskiBitir.cid))?.neden, BITMIS_BITIR);
    assert.equal(gizliYansimaTuru('eslenemedi', BITMIS_BITIR), 'zaten-bitmis');
    // 1941 öncesi kayıtlı nedenler eski adı taşır; gizli türleri değişmez.
    assert.equal(gizliYansimaTuru('eslenemedi', "Emir zaten bitmiş; bitirme TMI'de değişiklik yapmadı."), 'zaten-bitmis');
    assert.equal(gizliYansimaTuru('eslenemedi', 'Durum "setup" için TMI karşılığı yok (kp-1).'), 'kurulum-bosta');
    assert.equal(gizliYansimaTuru('eslenemedi', "Emir çalışmıyordu; kuyruğa alma TMI'de değişiklik yapmadı."), 'kuyruk-degisiklik-yok');
    assert.equal((await adimliEmir(r.emirId) as typeof calisan).emir.isEmirleri.find((i) => i.id === ie2)?.durum, 'calisiyor');
    // Bulunamayan iş emri.
    const yok = ieOlay(999_999_999, 'running');
    assert.equal((await ekle(operator, 'events', yok)).durum, 200);
    assert.equal((await yansima(yok.cid))?.neden, 'CORE iş emri bulunamadı: 999999999.');
  });

  test('1853: tmi.hatali her iş emri paketinde adımın hatalı toplamıdır: bekleyen adımda, çalışan adımda ve bitmiş adımın kayıtlı paketinde; okunan sürümle yazım çakışmaz', async () => {
    const r = await rotaliEmirKur({ ucuncuIlkte: true });
    const [ie1, ie2, ie3] = await isEmriIdleri(r.emirId);
    const k1 = ieKimligi(ie1!);
    assert.equal((await paketYaz(k1, null, { ...(await paketOku(k1))!.govde, status: 'published', steps: [{ id: 's1' }] })).durum, 200);
    // Sentetik kayıt: kalite adımı bağı için emrin üçüncü adımı kullanılır; toplama yalnız adet ve adım girer.
    await ortam!.sahip.sorgu(
      `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, hurda_nedeni_id, adet, kisi_id)
       SELECT $1, $2, $1, $3, id, 2, $4 FROM hurda_nedeni WHERE kod = $5`, [r.emirId, ie1, ie3, operatorId, hurdaKodu]);
    const hatali = (p: { govde: Paket } | null | undefined) => (p?.govde['tmi'] as { hatali?: number } | undefined)?.hatali;
    let liste = await paketler();
    assert.deepEqual([hatali(liste.get(k1)), hatali(liste.get(ieKimligi(ie2!)))], [2, 0], 'bekleyen adım: toplam ve gerçek sıfır');
    for (const [tur, satir] of [['events', ieOlay(ie1!, 'running', { machine: r.ilk })], ['counts', ieSayim(ie1!, 'good', 3, { machine: r.ilk })]] as const) {
      assert.equal((await ekle(operator, tur, satir)).durum, 200);
      assert.equal((await yansima(satir.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(satir.cid)));
    }
    assert.equal(hatali((await paketler()).get(k1)), 2, 'çalışan adım');
    await ilkParcaOnay(r.emirId);
    const bitir = ieOlay(ie1!, 'done', { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', bitir)).durum, 200);
    assert.equal((await yansima(bitir.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(bitir.cid)));
    liste = await paketler();
    const tek = await paketOku(k1);
    assert.deepEqual([hatali(liste.get(k1)), hatali(tek)], [2, 2], 'bitmiş adımın paketi listede ve tek okumada');
    assert.equal(tek?.surum, liste.get(k1)?.surum);
    const yaz = await paketYaz(k1, tek!.surum, { ...tek!.govde, note: 'not' });
    assert.equal(yaz.govde.sonuc, 'yazildi', JSON.stringify(yaz.govde));
    assert.equal(hatali(await paketOku(k1)), 2);
  });

  // 4732: biten adımın paketi yayındaki adedi taşırsa hurdası çıkmış tamam iş terminalde eksik görünür.
  const sayilar = (p: { govde: Paket } | null | undefined) => [p?.govde['target'], (p?.govde['tmi'] as { hatali?: number } | undefined)?.hatali];
  const hataliAyir = async (emirId: number, isEmriId: number, adet: number): Promise<number> => {
    const h = await istek<{ kayitId: number }>(yonetici, 'POST', `/uretim-emirleri/${emirId}/hatali`, { isEmriId, hurdaNedeniKodu: hurdaKodu, adet, aciklama: null });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    return h.govde.kayitId;
  };
  const hurdaKarari = (kayitId: number) => vt().tx(async (db) => {
    await hataliKarariVer(db, (await kullaniciYukle(db, yoneticiId))!, kayitId, { karar: 'hurda', not: null, ncrKimlik: null });
  });
  const terminaldenYaz = async (k: string, makine: string, tur: 'events' | 'counts', ek: Record<string, unknown>): Promise<void> => {
    assert.equal((await ekle(operator, tur, { cid: cid(), pkgId: k, machine: makine, ...ek })).durum, 200);
  };

  test('4732: hurda çıkmış işte biten adımın hedefi eldeki sağlamdır; emir bitince de, listede ve tek okumada aynı', async () => {
    const r = await rotaliEmirKur({ ilkParcasizOp: 10 });
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    const [k1, k2] = [ieKimligi(ie1!), ieKimligi(ie2!)];
    await yayinla(k1, k2);
    await terminaldenYaz(k1, r.ilk, 'events', { state: 'running' });
    await terminaldenYaz(k1, r.ilk, 'counts', { kind: 'good', delta: 19 });
    await hurdaKarari(await hataliAyir(r.emirId, ie1!, 1));
    await terminaldenYaz(k1, r.ilk, 'events', { state: 'done' });
    let liste = await paketler();
    assert.deepEqual([sayilar(liste.get(k1)), sayilar(liste.get(k2))], [[19, 1], [19, 0]], 'OP10 bitti, OP20 sırada');
    await terminaldenYaz(k2, r.ikinci, 'events', { state: 'running' });
    await terminaldenYaz(k2, r.ikinci, 'counts', { kind: 'good', delta: 19 });
    await ilkParcaOnay(r.emirId);
    await terminaldenYaz(k2, r.ikinci, 'events', { state: 'done' });
    assert.equal((await emirOku(r.emirId)).durum, 'bitti');
    liste = await paketler();
    const tek = await paketOku(k2);
    assert.deepEqual([sayilar(liste.get(k1)), sayilar(liste.get(k2)), sayilar(tek)], [[19, 1], [19, 0], [19, 0]], 'emir bitti');
    // Emir çoktan bittiyse sayılar okunmaz: iş terminalde artık görünmez, paket kayıtlı hâliyle kalır.
    await ortam!.sahip.sorgu("UPDATE uretim_emri SET baslama = baslama - interval '3 days', bitis = bitis - interval '3 days' WHERE id = $1", [r.emirId]);
    assert.equal(sayilar((await paketler()).get(k1))[0], 20);
  });

  test('4732: adımın bütünü hatalıysa parça kola ayrılmaz, adımın hedefi yine sağlam çıkabilecek adettir; karar değiştirmez', async () => {
    const r = await rotaliEmirKur({ ilkParcasizOp: 10 });
    const [ie1] = await isEmriIdleri(r.emirId);
    const k1 = ieKimligi(ie1!);
    await yayinla(k1);
    await terminaldenYaz(k1, r.ilk, 'events', { state: 'running' });
    const kayit = await hataliAyir(r.emirId, ie1!, 20);
    assert.deepEqual([sayilar((await paketler()).get(k1)), sayilar(await paketOku(k1))], [[0, 20], [0, 20]], 'karar bekliyor');
    await hurdaKarari(kayit);
    assert.deepEqual(sayilar((await paketler()).get(k1)), [0, 20]);
  });

  test('4732: elle bölünmüş işin parçasında hedef plandaki parça adedidir; hatalı ayrılınca ve iş bitince değişmez', async () => {
    const r = await rotaliEmirKur({ ilkParcasizOp: 10 });
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    const m1 = (await makinesi(ie1!)).id, m2 = (await makinesi(ie2!)).id;
    await ortam!.sahip.sorgu(
      `WITH p AS (INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES
       ($1, 1, 12, $2, now() + interval '10 minutes', now() + interval '30 minutes'), ($1, 2, 8, $3, now() + interval '12 minutes', now() + interval '25 minutes'))
       UPDATE plan_yerlesimi SET baslangic = now() + interval '10 minutes', bitis = now() + interval '30 minutes' WHERE is_emri_id = $1`,
      [ie1, m1, m2]);
    const p1 = `${ieKimligi(ie1!)}-p1`, p2 = `${ieKimligi(ie1!)}-p2`;
    await yayinla(p1, p2);
    await terminaldenYaz(p1, r.ilk, 'events', { state: 'running' });
    await terminaldenYaz(p2, r.ikinci, 'events', { state: 'running' });
    await terminaldenYaz(p1, r.ilk, 'counts', { kind: 'good', delta: 11 });
    await hurdaKarari(await hataliAyir(r.emirId, ie1!, 1));
    let liste = await paketler();
    assert.deepEqual([sayilar(liste.get(p1)), sayilar(liste.get(p2))], [[12, 1], [8, 0]], 'sürerken');
    // 5347: ayar adımın kaydıdır; hangi parçada yapıldığı bilinmediğinden parçanın paketi yapıldı da yapılmadı da demez.
    for (const p of [p1, p2]) assert.ok(!('ayarYapildi' in ((liste.get(p)?.govde['tmi'] ?? {}) as object)), p);
    await terminaldenYaz(p2, r.ikinci, 'counts', { kind: 'good', delta: 8 });
    await terminaldenYaz(p2, r.ikinci, 'events', { state: 'done' });
    await terminaldenYaz(p1, r.ilk, 'events', { state: 'done' });
    assert.equal((await ortam!.sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = $1', [ie1]))?.d, 'tamam');
    liste = await paketler();
    assert.deepEqual([sayilar(liste.get(p1)), sayilar(liste.get(p2))], [[12, 1], [8, 0]], 'bitince');
  });

  // 5339: bölünmüş işin parçası adımın değil kendi payının hatalısını taşır; paydaki, plandaki adedin hâlâ içerdiğidir (terminal kalanı ondan bulur).
  type PayliTmi = { hatali?: number; paydaHatali?: number; sahipsizHatali?: number } | undefined;
  const payYazisi = (p: { govde: Paket } | null | undefined) => { const t = p?.govde['tmi'] as PayliTmi; return [t?.hatali, t?.paydaHatali, t?.sahipsizHatali ?? 0]; };
  const bolunmusIs = async (adetler: [number, number], ayar: { op?: 0 | 1; ikinciKisi?: number } = {}) => {
    const r = await rotaliEmirKur({ ilkParcasizOp: 10 });
    const idler = await isEmriIdleri(r.emirId), ie = idler[ayar.op ?? 0]!, k = ieKimligi(ie);
    const [m1, m2] = [(await makinesi(ie)).id, (await makinesi(idler[ayar.op === 1 ? 0 : 1]!)).id];
    const [t1, t2] = ayar.op === 1 ? [r.ikinci, r.ilk] : [r.ilk, r.ikinci];
    const bol = async () => {
      await ortam!.sahip.sorgu(
        `WITH p AS (INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, kisi_id, baslangic, bitis) VALUES
         ($1, 1, $2, $4, NULL, now() + interval '10 minutes', now() + interval '30 minutes'), ($1, 2, $3, $5, $6, now() + interval '12 minutes', now() + interval '25 minutes'))
         UPDATE plan_yerlesimi SET baslangic = now() + interval '10 minutes', bitis = now() + interval '30 minutes' WHERE is_emri_id = $1`,
        [ie, ...adetler, m1, ayar.ikinciKisi === undefined ? m2 : null, ayar.ikinciKisi ?? null]);
      await yayinla(`${k}-p1`, `${k}-p2`);
      await terminaldenYaz(`${k}-p1`, t1, 'events', { state: 'running' });
      if (ayar.ikinciKisi === undefined) await terminaldenYaz(`${k}-p2`, t2, 'events', { state: 'running' });
    };
    const ayir = async (payNo: 1 | 2, adet: number): Promise<number> => {
      const h = await istek<{ kayitId: number }>(yonetici, 'POST', `/uretim-emirleri/${r.emirId}/hatali`, { isEmriId: ie, payNo, hurdaNedeniKodu: hurdaKodu, adet, aciklama: null });
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      return h.govde.kayitId;
    };
    const say = (payNo: 1 | 2, adet: number) => terminaldenYaz(`${k}-p${payNo}`, payNo === 1 ? t1 : t2, 'counts', { kind: 'good', delta: adet });
    const bitir = (payNo: 1 | 2) => terminaldenYaz(`${k}-p${payNo}`, payNo === 1 ? t1 : t2, 'events', { state: 'done' });
    // Liste ile tek okuma aynı sayıyı ve sürümü verir.
    const oku = async () => {
      const liste = await paketler();
      for (const p of [`${k}-p1`, `${k}-p2`]) {
        const tek = await paketOku(p);
        assert.deepEqual([payYazisi(tek), tek?.surum], [payYazisi(liste.get(p)), liste.get(p)?.surum], `${p} tek okuma`);
      }
      return [payYazisi(liste.get(`${k}-p1`)), payYazisi(liste.get(`${k}-p2`))];
    };
    return { r, ie, idler, m1, bol, ayir, say, bitir, oku };
  };
  const kararVer = (kayitId: number, karar: 'hurda' | 'red' | 'kabul' | 'sartli_kabul' | 'rework') => vt().tx(async (db) => {
    await hataliKarariVer(db, (await kullaniciYukle(db, yoneticiId))!, kayitId, { karar, not: 'ORN', ncrKimlik: null });
  });

  test('5339: bölünmüş işin parçası yalnız kendi hatalısını taşır; hiçbir kalite kararı kalanı değiştirmez', async () => {
    for (const karar of ['hurda', 'red', 'kabul', 'sartli_kabul', 'rework'] as const) {
      const b = await bolunmusIs([12, 8]);
      await b.bol();
      await b.say(1, 10);
      const kayit = await b.ayir(1, 2);
      assert.deepEqual(await b.oku(), [[2, 2, 0], [0, 0, 0]], `${karar}: karar bekliyor`);
      await kararVer(kayit, karar);
      assert.deepEqual(await b.oku(), [[2, 2, 0], [0, 0, 0]], `${karar}: karardan sonra`);
      if (karar !== 'hurda') continue;
      await b.say(2, 8);
      await b.bitir(2);
      await b.bitir(1);
      assert.equal((await ortam!.sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = $1', [b.ie]))?.d, 'tamam');
      assert.deepEqual(await b.oku(), [[2, 2, 0], [0, 0, 0]], 'adım bitince');
      await ortam!.sahip.sorgu('DELETE FROM plan_yerlesim_parcasi WHERE is_emri_id = $1', [b.ie]);
      assert.deepEqual((await b.oku()).map(([hatali, , sahipsiz]) => [hatali, sahipsiz]), [[0, 2], [0, 2]], 'pay plandan kalktı: yayındaki sayı kalır, 2 hatalının parçası belli değil');
    }
  });

  test('5339: iki parçanın bütünü hatalıysa her parça kendi adedini taşır', async () => {
    const b = await bolunmusIs([12, 8]);
    await b.bol();
    await b.ayir(1, 12);
    assert.deepEqual(await b.oku(), [[12, 12, 0], [0, 0, 0]]);
    await b.ayir(2, 8);
    assert.deepEqual(await b.oku(), [[12, 12, 0], [8, 8, 0]]);
  });

  // Terminalin hatalı sınırı payın adedi eksi sayılan eksi paydaki hatalıdır; sunucu o adedi kabul eder, bir fazlasını etmez.
  test('5339: hurda kararından sonra ekranın izin verdiği son hatalı adedi sunucu da kabul eder', async () => {
    const b = await bolunmusIs([12, 8]);
    await b.bol();
    await b.say(1, 10);
    await kararVer(await b.ayir(1, 2), 'hurda');
    await b.say(2, 3);
    const fazla = await istek(yonetici, 'POST', `/uretim-emirleri/${b.r.emirId}/hatali`, { isEmriId: b.ie, payNo: 2, hurdaNedeniKodu: hurdaKodu, adet: 6, aciklama: null });
    assert.equal(fazla.durum, 400, JSON.stringify(fazla.govde));
    await b.ayir(2, 5);
    assert.deepEqual(await b.oku(), [[2, 2, 0], [5, 5, 0]]);
  });

  test('5339: makine payında ayrılan hatalı, ayıran kişinin kendi payından ikinci kez düşmez', async () => {
    const b = await bolunmusIs([12, 8], { ikinciKisi: yoneticiId });
    await b.bol();
    await b.ayir(1, 2);
    assert.deepEqual(await b.oku(), [[2, 2, 0], [0, 0, 0]]);
  });

  test('5339: önceki adımda hurda çıkmış işte bölünmüş parçanın hatalısı yine düşer', async () => {
    const b = await bolunmusIs([10, 7], { op: 1 });
    const k1 = ieKimligi(b.idler[0]!);
    await yayinla(k1);
    await terminaldenYaz(k1, b.r.ilk, 'events', { state: 'running' });
    await terminaldenYaz(k1, b.r.ilk, 'counts', { kind: 'good', delta: 17 });
    await terminaldenYaz(k1, b.r.ilk, 'counts', { kind: 'scrap', delta: 3 });
    await terminaldenYaz(k1, b.r.ilk, 'events', { state: 'done' });
    await b.bol();
    assert.deepEqual(await b.oku(), [[0, 0, 0], [0, 0, 0]]);
    await b.ayir(1, 2);
    assert.deepEqual(await b.oku(), [[2, 2, 0], [0, 0, 0]]);
  });

  // Hangi payın küçüldüğü kayıtta yoktur: düşülen, küçülmeden artan farkı aşmaz.
  test('5339: plan payı küçülünce hatalı ikinci kez düşmez; pay başka makineye alınınca hatalı hiçbir parçaya yazılmaz, adedi ayrı gelir', async () => {
    const b = await bolunmusIs([12, 8]);
    await b.bol();
    await b.ayir(1, 2);
    const pay = (adet: number) => ortam!.sahip.sorgu('UPDATE plan_yerlesim_parcasi SET adet = $2 WHERE is_emri_id = $1 AND parca_no = 1', [b.ie, adet]);
    await pay(10);
    assert.deepEqual(await b.oku(), [[2, 0, 0], [0, 0, 0]], 'plan payı küçüldü');
    await b.ayir(2, 1);
    assert.equal((await b.oku()).reduce((t, x) => t + (x[1] ?? 0), 0), 1, 'düşülen toplam farkı aşmaz');
    await pay(12);
    assert.deepEqual(await b.oku(), [[2, 2, 0], [1, 1, 0]]);
    const m3 = (await ortam!.sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) SELECT 'ORN5339-' || $1::text, 'ORN', istasyon_id FROM makine WHERE id = $2 RETURNING id", [b.ie, b.m1]))!.id;
    await ortam!.sahip.sorgu('UPDATE plan_yerlesim_parcasi SET makine_id = $2 WHERE is_emri_id = $1 AND parca_no = 1', [b.ie, m3]);
    assert.deepEqual(await b.oku(), [[0, 0, 2], [1, 1, 2]], 'partisi belli olmayan 2 hatalı');
  });

  test('5339: bölünmemiş işte hatalı ayrılınca hedef hemen düşer ve kalite kararı bu adımın sayılarını değiştirmez', async () => {
    for (const karar of ['hurda', 'red', 'kabul', 'sartli_kabul', 'rework'] as const) {
      const r = await rotaliEmirKur({ ilkParcasizOp: 10 });
      const [ie1] = await isEmriIdleri(r.emirId);
      const k = ieKimligi(ie1!);
      await yayinla(k);
      await terminaldenYaz(k, r.ilk, 'events', { state: 'running' });
      await terminaldenYaz(k, r.ilk, 'counts', { kind: 'good', delta: 15 });
      const kayit = await hataliAyir(r.emirId, ie1!, 2);
      assert.deepEqual(sayilar(await paketOku(k)), [18, 2], `${karar}: karar bekliyor`);
      await kararVer(kayit, karar);
      assert.deepEqual([sayilar(await paketOku(k)), sayilar((await paketler()).get(k))], [[18, 2], [18, 2]], `${karar}: karardan sonra`);
    }
  });

  test('iş emri paketi kaydedilince Hazırlık ekleri kalır, CORE alanları istemciden alınmaz; iş emri değişince CORE alanları ve sürüm yenilenir, yeni sürümle yazım çakışmaz', async () => {
    const r = await rotaliEmirKur();
    const [ie1] = await isEmriIdleri(r.emirId);
    const k = ieKimligi(ie1!);
    const taslak = (await paketOku(k))!.govde;
    const ekler = { steps: [{ id: 's1', t: 'Ayna basıncı', d: '', r: true }], plan: [{ id: 1, nom: '10', min: 9.9, max: 10.1 }], rules: { warns: [] }, note: 'not' };
    const y = await paketYaz(k, null, { ...taslak, ...ekler, machine: r.ikinci, cycle: 5, no: 'ELLE', target: 1, tmi: { emirId: 1, isEmriId: 1, opNo: 1 } });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    const kayitli = (await paketOku(k))!;
    assert.equal(kayitli.govde['machine'], r.ilk);
    assert.equal(kayitli.govde['cycle'], 60);
    assert.equal(kayitli.govde['no'], taslak['no']);
    assert.equal(kayitli.govde['target'], 20);
    assert.deepEqual(kayitli.govde['tmi'], taslak['tmi']);
    assert.deepEqual(kayitli.govde['steps'], ekler.steps);
    // Kayıtlı satırın kendisi de TMI alanlarıyla yazılır (yalnız okumada birleştirme değil).
    const satir = await vt().tek<{ govde: Paket }>("SELECT govde FROM arkon_belge WHERE depo = 'pkgs' AND kimlik = $1", [k]);
    assert.equal(satir?.govde['machine'], r.ilk);
    assert.equal(satir?.govde['cycle'], 60);
    assert.equal(satir?.govde['no'], taslak['no']);
    // "Emirlere uygula" benzeri değişiklik: birim süre iş emrinde değişir.
    await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET birim_sure_dk = 2 WHERE id = $1', [ie1]);
    const yeni = (await paketOku(k))!;
    assert.equal(yeni.govde['cycle'], 120);
    assert.deepEqual(yeni.govde['steps'], ekler.steps);
    assert.deepEqual(yeni.govde['plan'], ekler.plan);
    assert.notEqual(yeni.surum, kayitli.surum);
    assert.equal((await paketler()).get(k)?.surum, yeni.surum);
    const sonra = await paketYaz(k, yeni.surum, { ...yeni.govde, note: 'yeni not' });
    assert.equal(sonra.govde.sonuc, 'yazildi', JSON.stringify(sonra.govde));
    // Eski sürümle yazım çakışır ve güncel (TMI alanları yazılmış) belgeyi döner.
    const eskiYazim = await istek<{ sonuc: string; guncel?: { govde: Paket } }>(yonetici, 'POST', `/arkon/belgeler/pkgs/${k}/yaz`, { taban: kayitli.surum, govde: kayitli.govde, kaynak: 'y1' });
    assert.equal(eskiYazim.govde.sonuc, 'cakisma', JSON.stringify(eskiYazim.govde));
    assert.equal(eskiYazim.govde.guncel?.govde['cycle'], 120);
    // Okunan sürümle silme de çakışmaz.
    const silinecek = (await paketOku(k))!;
    const sil = await istek(yonetici, 'POST', `/arkon/belgeler/pkgs/${k}/sil`, { taban: silinecek.surum, kaynak: 'y1' });
    assert.equal(sil.durum, 200, JSON.stringify(sil.govde));
  });

  test('3702: depo adımının paketi rotadan dolar: girenli adım toplama (girenler), son adım toplama (ürün ve adım adedi)', async () => {
    const r = await rotaliEmirKur({ depo: true });
    const [a1, a2] = await isEmriIdleri(r.emirId);
    const liste = await paketler();
    const p1 = liste.get(ieKimligi(a1!))!.govde as { st: { mode: string; items: { code: string; qty: number; unit: string }[] }; otoKaynak: { depo: { kaynak: string; etiket: string } } };
    assert.equal(p1.st.mode, 'pick'); assert.equal(p1.otoKaynak.depo.kaynak, 'rota'); assert.equal(p1.otoKaynak.depo.etiket, 'Rotadan: girenler (toplama)');
    assert.equal(p1.st.items.length, 1); assert.equal(p1.st.items[0]!.qty, 40);
    const emir = await emirOku(r.emirId);
    const p2 = liste.get(ieKimligi(a2!))!.govde as typeof p1;
    assert.equal(p2.otoKaynak.depo.etiket, 'Rotadan: son adım, sevk (toplama)');
    assert.deepEqual(p2.st.items.map((i) => [i.code, i.qty]), [[emir.parcaNo, 20]]);
  });

  test('3702 (Risk R1): fason ardındaki depo adımı, otomatik GKK araya girse de fason dönüşü (kabul) olur; 3703 kabul paneliyle aynı karar', async () => {
    const sahip = ortam!.sahip;
    const fasonYap = (id: number) => sahip.sorgu(
      'UPDATE uretim_emirleri_is_emri SET fason_firmasiz = true, makine_id = NULL, kisi_id = NULL, istasyon_id = NULL, fason_firma_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE id = $1', [id]);
    type Depo = { st: { mode: string }; otoKaynak: { depo: { etiket: string } }; tmi: { fasonDonusu?: boolean; depoOnerisi?: { kaynak: string } } };
    // fason -> otomatik GKK -> depo (son adım)
    const r = await rotaliEmirKur({ depo: true, ucuncuIlkte: true });
    const [f1, g2, d3] = await isEmriIdleri(r.emirId);
    await fasonYap(f1!);
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET tur = 'ek', ek_aciklama = 'Otomatik GKK' WHERE id = $1", [g2]);
    const p3 = (await paketler()).get(ieKimligi(d3!))!.govde as Depo;
    assert.equal(p3.tmi.fasonDonusu, true);
    assert.equal(p3.tmi.depoOnerisi?.kaynak, 'fason'); assert.equal(p3.st.mode, 'receive'); assert.equal(p3.otoKaynak.depo.etiket, 'Rotadan: fason dönüşü (kabul)');
    // fason -> depo (ardıl var)
    const r2 = await rotaliEmirKur({ depo: true, ucuncuIlkte: true });
    const [h1, e2] = await isEmriIdleri(r2.emirId);
    await fasonYap(h1!);
    const p2 = (await paketler()).get(ieKimligi(e2!))!.govde as Depo;
    assert.equal(p2.tmi.fasonDonusu, true);
    assert.equal(p2.tmi.depoOnerisi?.kaynak, 'fason'); assert.equal(p2.st.mode, 'receive');
  });


  test('yayın biçimi 2a: aynı parça ve operasyonun son yayınlanmış paketi yeni emrin taslağına şablon olur (plan, kural, adım), taslak yayında değildir; başka operasyona olmaz', async () => {
    const r1 = await rotaliEmirKur();
    const [a1] = await isEmriIdleri(r1.emirId);
    const t1 = (await paketOku(ieKimligi(a1!)))!.govde;
    const ekler = { steps: [{ id: 's1', t: 'Şablon adımı', d: '', r: true }], plan: [{ id: 1, nom: '20', min: 19.9, max: 20.1 }], rules: { warns: [{ id: 'w1', t: 'Uyarı' }] }, material: 'S355' };
    assert.equal((await paketYaz(ieKimligi(a1!), null, { ...t1, ...ekler, status: 'published', version: 1, publishedAt: 1_000 })).durum, 200);
    const r2 = await rotaliEmirKur({ kart: r1.kart });
    const [b1, b2] = await isEmriIdleri(r2.emirId);
    const liste = await paketler();
    const yeni1 = liste.get(ieKimligi(b1!))?.govde;
    const yeni2 = liste.get(ieKimligi(b2!))?.govde;
    assert.deepEqual(yeni1?.['steps'], ekler.steps);
    assert.deepEqual(yeni1?.['plan'], ekler.plan);
    assert.deepEqual(yeni1?.['rules'], { ...ekler.rules, q: { firstPiece: true } }, '3689-2: ilk parça kuralı şablondan değil kaynaktan');
    assert.equal(yeni1?.['material'], 'S355');
    assert.equal(yeni1?.['status'], 'draft');
    assert.equal(yeni1?.['machine'], r2.ilk);
    assert.equal(yeni1?.['no'], (await emirOku(r2.emirId)).emirNo);
    assert.deepEqual(yeni2?.['steps'], []);
    assert.deepEqual(yeni2?.['plan'], []);
    // 3795: Kalite Merkezi'nde balonlu resim yokken bağsız plan kopyalanır, kaynağı "eski paketten, bağlı değil" yazılır.
    assert.deepEqual((yeni1?.['otoKaynak'] as { plan?: unknown } | undefined)?.plan, { kaynak: 'sablon', etiket: 'Eski paketten · Kalite Merkezi’ne bağlı değil' });
  });

  // 3795 (3689-2 a): şablonun Kalite Merkezi'ne bağsız planı, parçanın balonlu resmi varsa yeni pakete kopyalanmaz; plan Kalite Merkezi'nden
  // kurulur ve bağsız plana yazılmış numune kuralları düşer. Bağlı plan olduğu gibi kopyalanır. Değerler uydurmadır.
  test('3795: bağsız şablon planı yerine Kalite Merkezi planı; bağlı şablon planı olduğu gibi', async () => {
    const sahip = ortam!.sahip;
    const r1 = await rotaliEmirKur();
    const [a1] = await isEmriIdleri(r1.emirId);
    const t1 = (await paketOku(ieKimligi(a1!)))!.govde;
    const bagsiz = [1, 2, 3, 4].map((id) => ({ id, nom: '4.7', min: 4.6, max: 4.8 }));
    const samp = [{ id: 'n1', when: 'first', who: ['q'], items: [1, 2] }];
    const sablonYazimi = await paketYaz(ieKimligi(a1!), null, { ...t1, plan: bagsiz, samp, steps: [{ id: 's1', t: 'Adım', d: '', r: true }], status: 'published', version: 1, publishedAt: 2_000 });
    assert.equal(sablonYazimi.durum, 200, JSON.stringify(sablonYazimi.govde));
    const icerik = Buffer.from(`%PDF-1.4\n% km3795-${r1.emirId}\n%%EOF\n`);
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, $2, 'pdf', $3) ON CONFLICT DO NOTHING", [ozet, icerik.length, yoneticiId]);
    const belge = (await sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('KM 3795', 'teknik-resim', $1) RETURNING id", [yoneticiId]))!.id;
    const resim = (await sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, 'KM 3795', $4, $4) RETURNING id",
      [r1.kart, belge, ozet, yoneticiId]))!.id;
    for (const no of [1, 2]) await sahip.sorgu('INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, kritik, guncelleyen_id) VALUES ($1, $2, $3, $4, $5, false, $6)', [resim, no, '47', '46.6', '47.4', yoneticiId]);
    const r2 = await rotaliEmirKur({ kart: r1.kart });
    const [b1] = await isEmriIdleri(r2.emirId);
    const yeni = (await paketler()).get(ieKimligi(b1!))!.govde;
    const plan = yeni['plan'] as Record<string, unknown>[];
    assert.deepEqual(plan.map((k) => [k['id'], k['nom'], k['min'], k['max']]), [[1, '47', 46.6, 47.4], [2, '47', 46.6, 47.4]], 'eski 4 satır kopyalanmadı');
    assert.ok(plan.every((k) => typeof k['kmBalon'] === 'number'));
    assert.equal((yeni['kmResim'] as { id: number }).id, resim);
    assert.equal((yeni['otoKaynak'] as { plan: { kaynak: string } }).plan.kaynak, 'km');
    assert.deepEqual(yeni['samp'], [], 'bağsız plana yazılmış numune kuralı düşer');
    // Bağlı şablon: olduğu gibi kopyalanır (bugünkü davranış).
    const bagli = plan.map((k) => ({ ...k, nom: '47.0' }));
    const tb = (await paketOku(ieKimligi(b1!)))?.govde ?? yeni;
    assert.equal((await paketYaz(ieKimligi(b1!), null, { ...tb, plan: bagli, samp: [], steps: [{ id: 's1', t: 'Adım', d: '', r: true }], status: 'published', version: 1, publishedAt: 3_000 })).durum, 200);
    const r3 = await rotaliEmirKur({ kart: r1.kart });
    const [c1] = await isEmriIdleri(r3.emirId);
    const ucuncu = (await paketler()).get(ieKimligi(c1!))!.govde;
    assert.deepEqual(ucuncu['plan'], bagli);
    assert.equal((ucuncu['otoKaynak'] as { plan?: unknown } | undefined)?.plan, undefined);
  });

  test('geçiş ve kapanış: kayıtlı eski paketi olan rotalı emre iş emri paketi açılmaz; iptal edilen emrin kayıtlı iş emri paketi düşer; açık olmayan iş emrine paket yazılamaz', async () => {
    const r = await rotaliEmirKur();
    await paketiKaydet(r.emirId, r.ilk);
    const [ie1] = await isEmriIdleri(r.emirId);
    const liste = await paketler();
    assert.ok(liste.has(pk(r.emirId)));
    assert.ok(!liste.has(ieKimligi(ie1!)), 'geçişteki emre iş emri paketi açıldı');
    assert.equal(await paketOku(ieKimligi(ie1!)), null);
    const r2 = await rotaliEmirKur();
    const [c1] = await isEmriIdleri(r2.emirId);
    // Rotalı emre kayıtsız (eski biçim) emir paketinden gelen kayıt işlenmez.
    const eskiBicim = olay(r2.emirId, 'running', { machine: r2.ilk });
    assert.equal((await ekle(operator, 'events', eskiBicim)).durum, 200);
    assert.equal((await yansima(eskiBicim.cid))?.neden, ROTALI_EMIR_PAKETI);
    assert.equal((await emirOku(r2.emirId)).durum, 'planli');
    const t = (await paketOku(ieKimligi(c1!)))!.govde;
    assert.equal((await paketYaz(ieKimligi(c1!), null, { ...t, note: 'kayıt' })).durum, 200);
    const ayrinti = (await adimliEmir(r2.emirId)) as { emir: { surum: number } };
    const iptal = await istek(yonetici, 'POST', `/adimli-emirler/${r2.emirId}/iptal`, { surum: ayrinti.emir.surum });
    assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
    assert.ok(!(await paketler()).has(ieKimligi(c1!)), 'iptal edilen emrin iş emri paketi listede');
    assert.equal(await paketOku(ieKimligi(c1!)), null);
    const yok = await paketYaz(ieKimligi(999_999_998), null, { id: ieKimligi(999_999_998), machine: r.ilk });
    assert.equal(yok.durum, 400, JSON.stringify(yok.govde));
  });

  test('emirden çıkarılan adımın Hazırlık\'ta kaydedilmiş paketi listeden ve tek okumadan düşer; kayıt tabloda kalır; öteki adımın paketi durur (3105)', async () => {
    const r = await rotaliEmirKur();
    const [ie1] = await isEmriIdleri(r.emirId);
    const tip = (await ortam!.sahip.tek<{ t: number }>('SELECT operasyon_tipi_id AS t FROM uretim_emirleri_is_emri WHERE id = $1', [ie1]))!.t;
    const ek = {
      oncekiOpNo: 10, opNo: 15, tur: 'ek', ad: 'Ek işlem', operasyonTipiId: tip, kaynak: await makinesi(ie1!),
      ayarSuresiDk: '5', birimSureDk: '1', terminGun: null, aciklama: null,
    };
    const surum = () => adimliEmir(r.emirId).then((a) => (a as { emir: { surum: number } }).emir.surum);
    const komut = async (yol: string, govde: unknown): Promise<void> => {
      const c = await app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: yonetici, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });
      assert.equal(c.statusCode, 200, c.body);
    };
    await komut(`/adimli-emirler/${r.emirId}/ek-adim`, { ...ek, surum: await surum() });
    const idler = await isEmriIdleri(r.emirId);
    assert.equal(idler.length, 3);
    const ekAdim = idler[1]!;
    for (const id of [ie1!, ekAdim]) {
      const t = (await paketOku(ieKimligi(id)))!.govde;
      assert.equal((await paketYaz(ieKimligi(id), null, { ...t, note: 'hazırlandı' })).durum, 200);
    }
    await komut(`/adimli-emirler/${r.emirId}/ek-adim-kaldir`, { opNo: 15, surum: await surum() });
    const liste = await paketler();
    assert.ok(!liste.has(ieKimligi(ekAdim)), 'çıkarılan adımın paketi listede');
    assert.ok(liste.has(ieKimligi(ie1!)), 'öteki adımın paketi düştü');
    assert.equal(await paketOku(ieKimligi(ekAdim)), null);
    const satir = await ortam!.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM arkon_belge WHERE depo = 'pkgs' AND kimlik = $1", [ieKimligi(ekAdim)]);
    assert.equal(satir!.n, 1, 'kayıtlı paket silinmemeli');
  });

  test('iş emri paketinde veri kapsamı: iş merkezi kısıtlı kişi yalnız kendi istasyonundaki adımın paketini görür ve yazar', async () => {
    const kisitli = await kisiKur('op9', ['arkon.operator', 'arkon.hazirlik', 'sayfa.arkon', 'terminal.uret']);
    const kisi = await vt().tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'op9'");
    const r = await rotaliEmirKur();
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    assert.equal((await istek(yonetici, 'POST', `/kisi-is-merkezleri/${kisi?.id}/belirle`, { isMerkeziIdleri: [r.ilkMerkez] })).durum, 200);
    const kisitliOp = await kisiKur('op10', ['arkon.operator', 'sayfa.arkon', 'terminal.uret']);
    const opKisi = await vt().tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'op10'");
    assert.equal((await istek(yonetici, 'POST', `/kisi-is-merkezleri/${opKisi?.id}/belirle`, { isMerkeziIdleri: [r.ilkMerkez] })).durum, 200);
    const gorunen = await paketler(kisitli);
    assert.ok(gorunen.has(ieKimligi(ie1!)));
    assert.ok(!gorunen.has(ieKimligi(ie2!)));
    const t2 = (await paketOku(ieKimligi(ie2!)))!.govde;
    assert.equal((await paketYaz(ieKimligi(ie2!), null, { ...t2, note: 'x' }, kisitli)).durum, 403);
    const t1 = (await paketOku(ieKimligi(ie1!)))!.govde;
    assert.equal((await paketYaz(ieKimligi(ie1!), null, { ...t1, note: 'x' }, kisitli)).durum, 200);
    // İki adımın paketi de kayıtlıyken (aynı emir no, farklı iş merkezi) kendi adımının kaydı emir numarasıyla da yazılır.
    assert.equal((await paketYaz(ieKimligi(ie2!), null, { ...t2, note: 'y' })).durum, 200);
    const kendi = ieOlay(ie1!, 'setup', { machine: r.ilk, orderNo: t1['no'] });
    const kc = await ekle(kisitliOp, 'events', kendi);
    assert.equal(kc.durum, 200, JSON.stringify(kc.govde));
    const yabanci = ieOlay(ie2!, 'setup', { machine: r.ilk, orderNo: t1['no'] });
    assert.equal((await ekle(kisitliOp, 'events', yabanci)).durum, 403);
    // Kendi paketine başka emrin numarasıyla kayıt yazılmaz.
    const sahteNo = ieOlay(ie1!, 'setup', { machine: r.ilk, orderNo: 'UE-BASKA' });
    assert.equal((await ekle(kisitliOp, 'events', sahteNo)).durum, 400);
    assert.equal(await kayitSayisi(sahteNo.cid), 0);
    // Plan birinci adımı ikinci istasyonun makinesine alınca kapsam kayıtlı makineye değil iş emrinin yerine bakar.
    const m2 = await ortam!.sahip.tek<{ id: number }>('SELECT id FROM makine WHERE kod = $1', [r.makineKodlari[1]]);
    await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $1, istasyon_id = $2 WHERE id = $3', [m2!.id, r.ikinciId, ie1]);
    assert.equal((await ekle(kisitliOp, 'events', ieOlay(ie1!, 'setup', { machine: r.ilk }))).durum, 403);
    assert.ok(!(await paketler(kisitli)).has(ieKimligi(ie1!)), 'başka istasyona alınan adım kısıtlı kişide görünüyor');
    // Paket yazımı ve silmesi de iş emrinin bugünkü yerine bakar: eski istasyonun kişisi silemez, yeni istasyonun kişisi yazar.
    const yeniYer = await kisiKur('op11', ['arkon.hazirlik', 'sayfa.arkon']);
    const yeniKisi = await vt().tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'op11'");
    assert.equal((await istek(yonetici, 'POST', `/kisi-is-merkezleri/${yeniKisi?.id}/belirle`, { isMerkeziIdleri: [r.ikinciMerkez] })).durum, 200);
    const tasinan = (await paketOku(ieKimligi(ie1!)))!;
    assert.equal(tasinan.govde['machine'], r.ikinci);
    assert.equal((await paketYaz(ieKimligi(ie1!), tasinan.surum, { ...tasinan.govde, note: 'yeni yer' }, yeniYer)).durum, 200);
    const sonSurum = (await paketOku(ieKimligi(ie1!)))!.surum;
    assert.equal((await istek(kisitli, 'POST', `/arkon/belgeler/pkgs/${ieKimligi(ie1!)}/sil`, { taban: sonSurum, kaynak: 'y1' })).durum, 403);
  });

  test('iş emri paketinden açılan malzeme isteği stokta paketin üretim emrine bağlanır', async () => {
    const sahip = ortam!.sahip;
    const r = await rotaliEmirKur();
    const [ie1] = await isEmriIdleri(r.emirId);
    sayac += 1;
    const sarf = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'sarf', 'YNS-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`yns-${sayac}`, sayac, JSON.stringify({ id: `yns-${sayac}`, com: { ad: `Sarf ${sayac}` } }), yoneticiId],
    ))!.no;
    const kimlik = `lg-ie-${sayac}`;
    const y = await istek(operator, 'POST', `/arkon/belgeler/logi/${kimlik}/yaz`, {
      taban: null, kaynak: 'y1', govde: { id: kimlik, kind: 'req', st: r.ilk, item: 'Sarf', malzemeId: sarf, qty: 1, status: 'open', pkgId: ieKimligi(ie1!) },
    });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    const stokta = await sahip.tek<{ uretim_emri_id: number | null }>('SELECT uretim_emri_id FROM stok_malzeme_istegi WHERE kaynak_kimligi = $1', [`arkon:logi:${kimlik}`]);
    assert.equal(stokta?.uretim_emri_id, r.emirId);
  });
  /* ---------------- parti kolu (B8, kart #199): adım türü, birleşme retleri, katılmış kol ---------------- */

  const KOL_ONCEKI_BITMEDI = 'Kol, üst emirde bölündüğü adımdan önceki adım bitmeden başlamaz.';

  // Rotalı emrin verilen adımından (varsayılan 2) birleşme adımına dek 3 adetlik kol ayırır; birleşme adımı verilmezse (4282) emir 3 ve kalan adetle partilere dağıtılır, ilk parti döner. `rework` verilirse kola açıklamalı bir rework adımı (op 15) konur.
  async function kolAc(r: Awaited<ReturnType<typeof rotaliEmirKur>>, rework?: string, adimSira = 2, birlesmeOpNo?: number): Promise<{ kol: number; kolAdimlari: number[]; ilkMakine: number }> {
    const sahip = ortam!.sahip;
    const [ie1] = await isEmriIdleri(r.emirId);
    const ilk = (await sahip.tek<{ tip: number; makine: number }>('SELECT operasyon_tipi_id AS tip, makine_id AS makine FROM uretim_emirleri_is_emri WHERE id = $1', [ie1]))!;
    const ekAdimlar = rework === undefined ? [] : [{
      oncekiOpNo: null, opNo: 15, tur: 'rework', ad: 'Rework', operasyonTipiId: ilk.tip, kaynak: { tur: 'makine', id: ilk.makine }, ayarSuresiDk: '5', birimSureDk: '2', terminGun: null, aciklama: rework,
    }];
    const surum = ((await adimliEmir(r.emirId)) as { emir: { surum: number } }).emir.surum;
    const b = birlesmeOpNo === undefined
      ? await istek<{ altEmirIdleri: number[] }>(yonetici, 'POST', `/adimli-emirler/${r.emirId}/partilere-dagit`, { surum, partiler: [{ adet: 3 }, { adet: 17 }] })
      : await istek<{ altEmirId: number }>(yonetici, 'POST', `/adimli-emirler/${r.emirId}/bol`, { adimSira, adet: 3, surum, ekAdimlar, birlesmeOpNo });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const altEmirId = 'altEmirIdleri' in b.govde ? b.govde.altEmirIdleri[0]! : b.govde.altEmirId;
    // Kolun kopyalanan ilk adımının kaynağı boş başlar (plan atar); fikstür aynı makineye atar ki paketi listelensin.
    const kolAdimlari = await isEmriIdleri(altEmirId);
    await sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $1, istasyon_id = $2 WHERE id = ANY($3::int[]) AND makine_id IS NULL AND kisi_id IS NULL AND fason_firma_id IS NULL',
      [ilk.makine, r.ilkId, kolAdimlari]);
    await sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $1 WHERE id = $2 AND istasyon_id IS NULL', [r.ilkId, altEmirId]);
    return { kol: altEmirId, kolAdimlari, ilkMakine: ilk.makine };
  }
  const tmiAlani = (p: Paket | undefined): Record<string, unknown> => ((p?.['tmi'] ?? {}) as Record<string, unknown>);

  test('parti kolu: rework adımının türü ve açıklaması pakette görünür ve iş emrinden yenilenir; rota adımında tür/açıklama yoktur', async () => {
    const r = await rotaliEmirKur({ ucuncuIlkte: true });
    const { kol, kolAdimlari } = await kolAc(r, 'Çapak alınacak', 2, 30);
    const [rework, rota] = kolAdimlari;
    const liste = await paketler();
    assert.deepEqual([tmiAlani(liste.get(ieKimligi(rework!))?.govde)['tur'], tmiAlani(liste.get(ieKimligi(rework!))?.govde)['ekAciklama']], ['rework', 'Çapak alınacak']);
    for (const ie of [rota!, ...(await isEmriIdleri(r.emirId))]) {
      const t = tmiAlani(liste.get(ieKimligi(ie))?.govde);
      assert.ok(liste.has(ieKimligi(ie)), `paket yok: ${ie}`);
      assert.ok(!('tur' in t) && !('ekAciklama' in t), `rota adımı etiket taşıyor: ${JSON.stringify(t)}`);
    }
    // Kayıtlı pakette de iş emrinden yenilenir (TMI alanı).
    const taslak = liste.get(ieKimligi(rework!))!;
    assert.equal((await paketYaz(ieKimligi(rework!), null, taslak.govde)).durum, 200);
    await ortam!.sahip.sorgu("UPDATE uretim_emirleri_is_emri SET ek_aciklama = 'Yeni not' WHERE id = $1", [rework]);
    assert.equal(tmiAlani((await paketOku(ieKimligi(rework!)))?.govde)['ekAciklama'], 'Yeni not');
    assert.ok(kol > 0);
  });

  test('parti kolu: kol kuralı (önceki adım bitmedi) ve birleşme kuralı (kol gelmedi) kayıttan önce 409 döner, kayıt yazılmaz; kabul edilen kayıtta ret yoktur', async () => {
    const r = await rotaliEmirKur({ ucuncuIlkte: true });
    const { kolAdimlari, ilkMakine } = await kolAc(r, 'Çapak', 2, 30);
    const [rework] = kolAdimlari;
    await canliyaYerlestir(rework!, { makine: ilkMakine });
    const kayitVar = async (cid: string): Promise<boolean> =>
      (await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM arkon_kayit WHERE cid = $1', [cid]))!.n > 0;
    const [ie1, , ie3] = await isEmriIdleri(r.emirId);
    await yayinla(ieKimligi(rework!), ieKimligi(ie1!));
    const red = ieOlay(rework!, 'running', { machine: r.ilk });
    const c = await ekle(operator, 'events', red);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(JSON.stringify(c.govde), new RegExp(KOL_ONCEKI_BITMEDI.replace(/[.,]/g, '.')));
    assert.equal(await kayitVar(red.cid), false);
    assert.equal((await yansima(red.cid)) ?? null, null);
    const birlesmeBitir = ieOlay(ie3!, 'done', { machine: r.ilk });
    const b = await ekle(operator, 'events', birlesmeBitir);
    assert.equal(b.durum, 409, JSON.stringify(b.govde));
    assert.match(JSON.stringify(b.govde), /birleşecek parti henüz gelmedi/);
    assert.equal(await kayitVar(birlesmeBitir.cid), false);
    // Ret olmayan kayıt: üstün ilk adımı başlar.
    const iyi = await ekle(operator, 'events', ieOlay(ie1!, 'running', { machine: r.ilk })) as Cevap<{ eklenen: number; reddedilen: unknown[] }>;
    assert.deepEqual([iyi.durum, iyi.govde.eklenen, iyi.govde.reddedilen], [200, 1, []]);
  });

  test('parti kolu: üste katılan (iptal) kolun kayıtlı paketi Arkon listesinden ve tek okumadan düşer, kaydı alınmaz; üstün paketleri kalır', async () => {
    const r = await rotaliEmirKur();
    const { kol, kolAdimlari } = await kolAc(r, undefined, 1);
    const [kolIe] = kolAdimlari;
    const listeOnce = await paketler();
    assert.ok(listeOnce.has(ieKimligi(kolIe!)), `kolun paketi önce listede olmalı`);
    assert.equal((await paketYaz(ieKimligi(kolIe!), null, listeOnce.get(ieKimligi(kolIe!))!.govde)).durum, 200);
    assert.ok((await paketler()).has(ieKimligi(kolIe!)), 'kayıtlı kol paketi listede olmalı');
    const sv = async (id: number) => ((await adimliEmir(id)) as { emir: { surum: number } }).emir.surum;
    const katil = await istek(yonetici, 'POST', `/adimli-emirler/${r.emirId}/birlestir`, { kaynakEmirId: kol, surum: await sv(r.emirId), kaynakSurum: await sv(kol) });
    assert.equal(katil.durum, 200, JSON.stringify(katil.govde));
    const liste = await paketler();
    assert.ok(!liste.has(ieKimligi(kolIe!)), 'katılmış kolun paketi listede');
    assert.equal(await paketOku(ieKimligi(kolIe!)), null);
    const o = ieOlay(kolIe!, 'setup', { machine: r.ilk });
    assert.equal((await ekle(operator, 'events', o)).durum, 403);
    assert.equal(await kayitSayisi(o.cid), 0);
    for (const ie of await isEmriIdleri(r.emirId)) assert.ok(liste.has(ieKimligi(ie)), `üst paketi düştü: ${ie}`);
  });

  // ---------------- terminal: makine seçimi, makine devralma ve aynı işe katılım (kart #1148) ----------------

  type KayitCevabi = { eklenen: number; reddedilen: { cid: string; ileti: string; makineDolu?: { devralEmirId: number; devralIsEmriId?: number | null; doluOlan: { isEmriId?: number | null; kullanimId: number; makine: { id: number; ad: string } | null; emir: { id: number; emirNo: string }; kisi: { id: number; ad: string } } }; calismaDevral?: { emirId: number; isEmriId: number | null; adlar: string[] }; tmiDurum?: string }[]; uyarilar: { cid: string; ileti: string }[] };
  const olayEkle = (cerez: string, satir: Record<string, unknown>) => istek<KayitCevabi>(cerez, 'POST', `/arkon/kayitlar/events/ekle`, { satirlar: [satir], kaynak: 'y1' });
  const kisiKimligi = async (kullaniciAdi: string): Promise<number> => (await vt().tek<{ id: number }>('SELECT id FROM kisi WHERE kullanici_adi = $1', [kullaniciAdi]))!.id;
  const operatorKur = async (ad: string): Promise<string> => {
    const cerez = await kisiKur(ad, ['arkon.operator', 'sayfa.arkon', 'terminal.uret']);
    // UE20: yeni operatör o anki istasyonda yetkindir.
    await vt().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $2 FROM kisi WHERE kullanici_adi = $1', [ad, istasyonId]);
    return cerez;
  };
  async function makineEkle(ad: string): Promise<{ id: number; kod: string }> {
    const kod = `YMK${(sayac += 1)}`;
    const m = await vt().tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [kod, ad, istasyonId]);
    return { id: m!.id, kod };
  }
  const acikKullanimlar = (emirId: number) => vt().sorgu<{ makine_id: number | null; kisi_id: number }>(
    'SELECT makine_id, kisi_id FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL ORDER BY makine_id', [emirId]);
  const insanliYap = () => ortam!.sahip.sorgu("UPDATE istasyon SET kapasite_kaynagi = 'insan' WHERE id = $1", [istasyonId]);
  async function ekibeAl(kullaniciAdi: string): Promise<void> {
    const kod = `YEK${(sayac += 1)}`;
    const ekip = await vt().tek<{ id: number }>('INSERT INTO ekip (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [kod, 'Yansıma ekibi', istasyonId]);
    await vt().sorgu('INSERT INTO ekip_uye (ekip_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, current_date, 10)', [ekip!.id, await kisiKimligi(kullaniciAdi)]);
  }

  test('makine seçimi: seçilen makinede başlar, seçimsiz çok makineli istasyonda reddedilir (2055 a); bilinmeyen, başka istasyonun ve biçimsiz seçim reddedilir', async () => {
    await yeniIstasyon();
    const m1 = await makineEkle('Torna 1');
    const m2 = await makineEkle('Torna 2');
    const emir = await emirAc();
    const secili = olay(emir, 'running', { mcs: [m2.kod] });
    const c = await olayEkle(operator, secili);
    assert.deepEqual([c.durum, c.govde.reddedilen, c.govde.uyarilar], [200, [], []]);
    assert.deepEqual((await acikKullanimlar(emir)).map((k) => k.makine_id), [m2.id], 'yalnız seçilen makine tutulur');
    assert.equal((await yansima(String(secili['cid'])))?.sonuc, 'yazildi');
    // 2055 a: seçilmezse (mcs yok) iş emrinin makinesi kullanılır; atanmış makine de yoksa çok makineli istasyonda başlatma reddedilir.
    const diger = await emirAc();
    const secimsiz = await olayEkle(operator, olay(diger, 'running'));
    assert.match(secimsiz.govde.reddedilen[0]?.ileti ?? '', /makinesiz başlatılamaz/);
    assert.deepEqual(await acikKullanimlar(diger), []);
    assert.deepEqual((await olayEkle(operator, olay(diger, 'running', { mcs: [m1.kod] }))).govde.reddedilen, []);
    assert.deepEqual((await acikKullanimlar(diger)).map((k) => k.makine_id), [m1.id]);
    // Reddedilenler. 4693: birden çok makine.
    await olayEkle(operator, olay(diger, 'paused'));
    await olayEkle(operator, olay(emir, 'paused'));
    const cok = await olayEkle(operator, olay(emir, 'running', { mcs: [m1.kod, m2.kod] }));
    assert.equal(cok.govde.reddedilen[0]?.ileti, TEK_MAKINE);
    assert.deepEqual(await acikKullanimlar(emir), []);
    const yok = await olayEkle(operator, olay(emir, 'running', { mcs: ['YOK-MAKINE'] }));
    assert.match(yok.govde.reddedilen[0]?.ileti ?? '', /Makine CORE'da yok ya da pasif: YOK-MAKINE/);
    await yeniIstasyon();
    const baska = await makineEkle('Başka istasyonun makinesi');
    const sonEmir = await emirAc();
    const baskaOlay = olay(sonEmir, 'running', { mcs: [m1.kod] });
    const baskaCevap = await olayEkle(operator, baskaOlay);
    assert.equal(baskaCevap.govde.reddedilen.length, 1, 'başka istasyonun makinesi seçilemez');
    assert.equal((await olayEkle(operator, olay(sonEmir, 'running', { mcs: [baska.kod] }))).govde.reddedilen.length, 0);
    const bicimsiz = olay(await emirAc(), 'running', { mcs: 'M1' });
    assert.equal((await olayEkle(operator, bicimsiz)).durum, 200);
    const y = await yansima(String(bicimsiz['cid']));
    assert.equal(y?.sonuc, 'eslenemedi');
    assert.match(y?.neden ?? '', /Makine seçimi geçersiz/);
  });

  // 4693 D2: emirde seçili olmayan makinede başlatmanın gerekçesi kayıtta da gelebilir.
  const EMIR_DISI = { kuralGecisi: { kurallar: ['emir-makinesi-disi'], gerekce: 'ORN-TEZGAH arızalı, bakım bekleniyor' } };
  // Risk 4693 K1: eski ekranın kuyruğunda çoklu başlatmanın ardından gelen sayımlar kaybolmaz; doğru makineyle başlatınca o makineye yazılır.
  test('4693: çoklu başlatma reddedilir; ardından gelen sayımlar bekler, tek makineyle başlatınca o makineye yazılır', async () => {
    const r = await rotaliEmirKur();
    istasyonId = r.ilkId;
    const baska = await makineEkle('Torna öteki');
    const [ie1] = await isEmriIdleri(r.emirId);
    await yayinla(ieKimligi(ie1!));
    const basla = (mcs: string[], ek: object = {}) => olayEkle(operator, ieOlay(ie1!, 'running', { machine: r.ilk, mcs, ...ek }));
    const say = async (adet: number) => { const s = { cid: cid(), pkgId: ieKimligi(ie1!), kind: 'good', delta: adet, machine: r.ilk }; assert.equal((await ekle(operator, 'counts', s)).durum, 200); return s.cid; };
    assert.equal((await basla([r.makineKodlari[0]!, baska.kod])).govde.reddedilen[0]?.ileti, TEK_MAKINE);
    for (const c of [await say(2), await say(3)]) assert.equal((await yansima(c))?.sonuc, 'bekliyor');
    assert.deepEqual((await basla([baska.kod], EMIR_DISI)).govde.reddedilen, []);
    await say(1);
    const yazilan = await vt().sorgu<{ makine_id: number | null; adet: number }>('SELECT makine_id, sum(adet)::int AS adet FROM uretim_sayimi WHERE emir_id = $1 GROUP BY makine_id', [r.emirId]);
    assert.deepEqual(yazilan, [{ makine_id: baska.id, adet: 6 }]);
  });

  // Risk 4693 K2, K3: terminal dışı kanal (SmartES, elle) bir işi birden çok makinede açabilir; terminal öyle bir işi tek makinede sürdürür.
  test('4693: iki makinede açık iş durunca ikisi de kapanır; terminal seçimsiz sürdürmez, seçilen tek makinede sürer; öteki kanal ikisinde sürdürür', async () => {
    await yeniIstasyon();
    const m1 = await makineEkle('Torna 1');
    const m2 = await makineEkle('Torna 2');
    const emir = await emirAc();
    const kisi = await vt().tx((db) => kullaniciYukle(db, operatorId));
    const acik = async () => (await acikKullanimlar(emir)).map((k) => k.makine_id);
    await vt().tx((db) => emirBaslat(db, kisi!, emir, [m1.id, m2.id]));
    assert.deepEqual(await acik(), [m1.id, m2.id]);
    await olayEkle(operator, olay(emir, 'paused'));
    assert.deepEqual(await acik(), [], 'iki makinenin de çalışması kapanır');
    await vt().tx((db) => emirDevam(db, kisi!, emir));
    assert.deepEqual(await acik(), [m1.id, m2.id], 'terminal dışı kanal etkilenmez');
    await olayEkle(operator, olay(emir, 'paused'));
    assert.match((await olayEkle(operator, olay(emir, 'running'))).govde.reddedilen[0]?.ileti ?? '', /birden çok makinede çalıştı; hangisinde süreceğini seçin/);
    assert.deepEqual(await acik(), []);
    assert.deepEqual((await olayEkle(operator, olay(emir, 'running', { mcs: [m1.kod] }))).govde.reddedilen, []);
    assert.deepEqual(await acik(), [m1.id]);
    await olayEkle(operator, olay(emir, 'paused'));
    assert.deepEqual((await olayEkle(operator, olay(emir, 'running'))).govde.reddedilen, []);
    assert.deepEqual(await acik(), [m1.id], 'tek makinede durmuş iş seçimsiz orada sürer');
  });

  test('4693 D2: emirde seçili olmayan makinede başlatma gerekçe penceresine düşer, onayla başlar; dolu makineyi devralmak da gerekçe ister', async () => {
    const kur = async () => {
      const r = await rotaliEmirKur();
      istasyonId = r.ilkId;
      const baska = await makineEkle('Torna öteki');
      const [ie1] = await isEmriIdleri(r.emirId);
      await yayinla(ieKimligi(ie1!));
      return { r, baska, basla: ieOlay(ie1!, 'running', { machine: r.ilk, mcs: [baska.kod] }) };
    };
    const izi = (emirId: number) => vt().sorgu<{ kural: string; kip: string; eylem: string }>('SELECT kural, kip, eylem FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1', [emirId]);
    const bir = await kur();
    const red = (await olayEkle(operator, bir.basla)).govde.reddedilen[0] as { kuralGecisi?: { engeller: { kural: string }[] } } | undefined;
    assert.deepEqual(red?.kuralGecisi?.engeller.map((e) => e.kural), ['emir-makinesi-disi']);
    assert.equal((await emirOku(bir.r.emirId)).durum, 'planli');
    assert.equal((await istek(operator, 'POST', '/arkon/kural-gecisi', { emirId: bir.r.emirId, cid: bir.basla.cid, ...EMIR_DISI })).durum, 200);
    assert.deepEqual((await acikKullanimlar(bir.r.emirId)).map((k) => k.makine_id), [bir.baska.id]);
    assert.deepEqual(await izi(bir.r.emirId), [{ kural: 'emir-makinesi-disi', kip: 'sor', eylem: 'baslat' }]);

    const iki = await kur();
    const tutan = await emirAc();
    assert.deepEqual((await olayEkle(operator, olay(tutan, 'running', { mcs: [iki.baska.kod] }))).govde.reddedilen, []);
    const dolu = (await olayEkle(operator, iki.basla)).govde.reddedilen[0]?.makineDolu;
    assert.ok(dolu);
    const devral = (ek: object) => istek<{ ayrinti?: { kuralGecisi?: { kural: string }[] } }>(operator, 'POST', '/arkon/makine-devral',
      { emirId: iki.r.emirId, kullanimId: dolu.doluOlan.kullanimId, cid: iki.basla.cid, ...ek });
    const gerekcesiz = await devral({});
    assert.deepEqual([gerekcesiz.durum, gerekcesiz.govde.ayrinti?.kuralGecisi?.map((x) => x.kural)], [409, ['emir-makinesi-disi']]);
    assert.equal((await acikKullanimlar(tutan)).length, 1, 'gerekçesiz devralma öteki işi durdurmaz');
    assert.equal((await devral(EMIR_DISI)).durum, 200);
    assert.deepEqual(await izi(iki.r.emirId), [{ kural: 'emir-makinesi-disi', kip: 'sor', eylem: 'devral' }]);
  });

  test('4693 D3: emrin makinesi ya da adayları değişince işin paket iletisi istasyon koduyla gider; biten ve fason adıma gitmez', async () => {
    const r = await rotaliEmirKur({ ucuncuIlkte: true });
    istasyonId = r.ilkId;
    const [ie1] = await isEmriIdleri(r.emirId);
    const baska = await makineEkle('Torna öteki');
    const son = async () => (await vt().tek<{ n: number }>('SELECT coalesce(max(id), 0)::float8 AS n FROM arkon_ileti'))!.n;
    const gelen = async (once: number) => (await vt().sorgu<{ govde: { id: string; st?: string[] } }>(
      "SELECT govde FROM arkon_ileti WHERE id > $1 AND govde->>'type' = '$db' AND govde->>'store' = 'pkgs' ORDER BY id", [once])).map((x) => x.govde);
    const yaz = async (yol: string, ek: object) => {
      const { surum } = (await istek<{ emir: { surum: number } }>(yonetici, 'GET', `/adimli-emirler/${r.emirId}`)).govde.emir;
      const opNo = (await vt().tek<{ op_no: number }>('SELECT op_no FROM uretim_emirleri_is_emri WHERE id = $1', [ie1!]))!.op_no;
      const once = await son();
      assert.equal((await istek(yonetici, 'POST', `/adimli-emirler/${r.emirId}/${yol}`, { opNo, surum, ...ek })).durum, 200);
      return gelen(once);
    };
    const beklenen = { type: '$db', store: 'pkgs', id: ieKimligi(ie1!), st: [r.ilk] };
    assert.deepEqual((await yaz('adim-kaynagi', { kaynak: { tur: 'makine', id: baska.id } })).find((x) => x.id === ieKimligi(ie1!)), beklenen);
    const adayla = await yaz('adim-adaylari', { adaylar: [{ tur: 'makine', id: (await makineEkle('Torna üçüncü')).id }] });
    assert.deepEqual(adayla.find((x) => x.id === ieKimligi(ie1!)), beklenen);
    await yayinla(ieKimligi(ie1!));
    for (const hal of ['running', 'done']) assert.deepEqual((await olayEkle(operator, ieOlay(ie1!, hal, { machine: r.ilk, mcs: [baska.kod] }))).govde.reddedilen, []);
    assert.equal((await vt().tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [ie1!]))?.durum, 'tamam');
    const [, ie2] = await isEmriIdleri(r.emirId);
    await ortam!.sahip.sorgu(`UPDATE uretim_emirleri_is_emri SET fason_firmasiz = true, makine_id = NULL, kisi_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL,
      birim_sure_dk = NULL WHERE id = $1`, [ie2!]);
    const biten = await son();
    await vt().tx((db) => isEmirleriPaketIletisiGonder(db, { uretimEmriId: r.emirId }));
    const kalan = await gelen(biten);
    assert.ok(kalan.length > 0);
    assert.deepEqual(kalan.filter((x) => [ie1!, ie2!].some((i) => x.id === ieKimligi(i))), []);
  });

  test('4693: paket işin gerçekten çalıştığı makineyi taşır (planın makinesi değil); durunca son makine kalır, plana dönen işte alan düşer', async () => {
    const r = await rotaliEmirKur();
    istasyonId = r.ilkId;
    const baska = await makineEkle('Torna öteki');
    const [ie1] = await isEmriIdleri(r.emirId);
    await yayinla(ieKimligi(ie1!));
    const alan = async () => {
      const g = (await paketler()).get(ieKimligi(ie1!))!.govde as { mc?: string; tmi?: { calisilanMakineler?: string[] } };
      return [g.mc, g.tmi?.calisilanMakineler];
    };
    assert.deepEqual(await alan(), [r.makineKodlari[0], undefined]);
    const basla = await olayEkle(operator, ieOlay(ie1!, 'running', { machine: r.ilk, mcs: [baska.kod], ...EMIR_DISI }));
    assert.deepEqual(basla.govde.reddedilen, []);
    assert.deepEqual(await alan(), [r.makineKodlari[0], [baska.kod]]);
    await olayEkle(operator, ieOlay(ie1!, 'paused', { machine: r.ilk }));
    assert.deepEqual(await alan(), [r.makineKodlari[0], [baska.kod]]);
    await vt().sorgu("INSERT INTO arkon_saha_atamasi (is_emri_id, parca_no, olay, kisi_id) VALUES ($1, 0, 'plana-don', $2)", [ie1, yoneticiId]);
    assert.deepEqual(await alan(), [r.makineKodlari[0], undefined]);
  });

  test('dolu makine: başlatma reddedilir ve cevap kimin hangi işi başlattığını verir; aynı işin aynı makinede yeniden başlatılması devralınamaz', async () => {
    await yeniIstasyon();
    const m = await makineEkle('Freze 1');
    const op2 = await operatorKur('mk2');
    const ilk = await emirAc();
    const ikinci = await emirAc();
    assert.deepEqual((await olayEkle(operator, olay(ilk, 'running', { mcs: [m.kod] }))).govde.reddedilen, []);
    const dolu = olay(ikinci, 'running', { mcs: [m.kod] });
    const c = await olayEkle(op2, dolu);
    assert.equal(c.durum, 200);
    const red = c.govde.reddedilen[0];
    assert.equal(red?.cid, dolu['cid']);
    assert.deepEqual(
      [red?.makineDolu?.devralEmirId, red?.makineDolu?.doluOlan.emir.id, red?.makineDolu?.doluOlan.kisi.id, red?.makineDolu?.doluOlan.makine?.id],
      [ikinci, ilk, operatorId, m.id]);
    assert.ok((red?.makineDolu?.doluOlan.kullanimId ?? 0) > 0);
    assert.equal((await yansima(String(dolu['cid'])))?.sonuc, 'reddedildi');
    assert.equal((await emirOku(ikinci)).durum, 'planli', 'dolu makinede iş başlamaz');
    // Aynı iş aynı makinede: hata var, devralma önerisi yok.
    const ayni = await olayEkle(op2, olay(ilk, 'running', { mcs: [m.kod] }));
    assert.equal(ayni.govde.reddedilen.length, 1);
    assert.equal(ayni.govde.reddedilen[0]?.makineDolu, undefined);
    assert.deepEqual((await acikKullanimlar(ilk)).map((k) => k.makine_id), [m.id], 'çalışan iş etkilenmez');
  });

  test('makine devralma: onaylanınca öteki iş durur ve onun için başlar; eski kullanım, yetkisiz ve oturumsuz reddedilir ve öteki işe dokunmaz', async () => {
    await yeniIstasyon();
    const m = await makineEkle('Freze 2');
    const op2 = await operatorKur('mk3');
    const ilk = await emirAc();
    const ikinci = await emirAc();
    await olayEkle(operator, olay(ilk, 'running', { mcs: [m.kod] }));
    const red = (await olayEkle(op2, olay(ikinci, 'running', { mcs: [m.kod] }))).govde.reddedilen[0]!;
    const kullanimId = red.makineDolu!.doluOlan.kullanimId;
    const devral = (cerez: string, govde: unknown) => istek<{ tamam?: true; mesaj?: string }>(cerez, 'POST', '/arkon/makine-devral', govde);
    assert.equal((await devral(op2, { emirId: ikinci, kullanimId: kullanimId + 1000 })).durum, 409);
    assert.equal((await devral(yetkisiz, { emirId: ikinci, kullanimId })).durum, 403, 'terminal.uret olmayan devralamaz');
    assert.equal((await devral('', { emirId: ikinci, kullanimId })).durum, 401);
    assert.equal((await emirOku(ilk)).canli?.calisma, 'calisiyor', 'reddedilen devralma öteki işe dokunmaz');
    const ok = await devral(op2, { emirId: ikinci, kullanimId });
    assert.equal(ok.durum, 200, JSON.stringify(ok.govde));
    // 4649 3a: devralınan iş nedensiz duraklamaz, "Başka cihaza devredildi" nedeniyle durur.
    assert.deepEqual([(await emirOku(ilk)).canli?.calisma, (await emirOku(ilk)).canli?.durusNedeni?.ad], ['durdu', 'Başka cihaza devredildi'], 'devralınan iş nedenli durur');
    assert.deepEqual([(await emirOku(ikinci)).durum, (await emirOku(ikinci)).canli?.calisma], ['basladi', 'calisiyor']);
    assert.deepEqual((await acikKullanimlar(ikinci)).map((k) => [k.makine_id, k.kisi_id]), [[m.id, await kisiKimligi('mk3')]]);
    assert.deepEqual(await acikKullanimlar(ilk), []);
    // Aynı kullanım ikinci kez devralınamaz (artık kapalı).
    assert.equal((await devral(op2, { emirId: ikinci, kullanimId })).durum, 409);
  });

  test('çalışma devralma (ARK-5 b): aynı işte başkası çalışırken başlatma reddi devralmayı önerir; onaylanınca iş durmadan çalışma devralana geçer', async () => {
    await yeniIstasyon();
    const m = await makineEkle('Freze 6');
    const op2 = await operatorKur('mk6');
    const emir = await emirAc();
    await olayEkle(operator, olay(emir, 'running', { mcs: [m.kod] }));
    const basla = olay(emir, 'running', { mcs: [m.kod] });
    const red = (await olayEkle(op2, basla)).govde.reddedilen.find((r) => r.cid === basla['cid'])!;
    assert.equal(red.makineDolu, undefined, 'aynı iş makine devralması değildir');
    assert.equal(red.calismaDevral?.emirId, emir);
    assert.equal(red.calismaDevral?.adlar.length, 1);
    const devral = (cerez: string, govde: unknown) => istek<{ tamam?: true }>(cerez, 'POST', '/arkon/calisma-devral', govde);
    assert.equal((await devral(yetkisiz, { emirId: emir })).durum, 403);
    assert.equal((await devral('', { emirId: emir })).durum, 401);
    // Devralma katılım gibi istasyon ekibini ister: ekip dışındaki operatör reddedilir ve iş ona geçmez.
    const ekipDisi = await devral(op2, { emirId: emir, ...(red.calismaDevral?.isEmriId == null ? {} : { isEmriId: red.calismaDevral.isEmriId }) });
    assert.equal(ekipDisi.durum, 403, JSON.stringify(ekipDisi.govde));
    assert.notDeepEqual((await acikKullanimlar(emir)).map((k) => k.kisi_id), [await kisiKimligi('mk6')]);
    const ekip = (await vt().tek<{ id: number }>("INSERT INTO ekip (kod, ad, istasyon_id) VALUES ('YNS-EKIP-6', 'Deneme ekibi', $1) RETURNING id", [istasyonId]))!.id;
    await vt().sorgu('INSERT INTO ekip_uye (ekip_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, current_date, 10)', [ekip, await kisiKimligi('mk6')]);
    const ok = await devral(op2, { emirId: emir, ...(red.calismaDevral?.isEmriId == null ? {} : { isEmriId: red.calismaDevral.isEmriId }), cid: basla['cid'] });
    assert.equal(ok.durum, 200, JSON.stringify(ok.govde));
    assert.deepEqual([(await emirOku(emir)).durum, (await emirOku(emir)).canli?.calisma], ['basladi', 'calisiyor'], 'iş durmaz');
    assert.deepEqual((await acikKullanimlar(emir)).map((k) => [k.makine_id, k.kisi_id]), [[m.id, await kisiKimligi('mk6')]]);
    assert.equal((await yansima(String(basla['cid'])))?.sonuc, 'yazildi', 'reddedilen başlatma çözülmüş sayılır');
    // Devralan artık işte çalışıyor: ikinci devralma çakışmadır.
    assert.equal((await devral(op2, { emirId: emir })).durum, 409);
  });

  test('devralma iki işin CORE hâlini istasyona ileti olarak yayar; başka istasyondaki emrin hâli yayılmaz', async () => {
    await yeniIstasyon();
    const m = await makineEkle('Freze 4');
    const op2 = await operatorKur('mk5');
    const ilk = await emirAc();
    const ikinci = await emirAc();
    await olayEkle(operator, olay(ilk, 'running', { mcs: [m.kod] }));
    const red = (await olayEkle(op2, olay(ikinci, 'running', { mcs: [m.kod] }))).govde.reddedilen[0]!;
    assert.equal(red.makineDolu?.doluOlan.emir.id, ilk);
    const durumIletileri = async () => (await vt().sorgu<{ govde: Record<string, unknown> }>(
      "SELECT govde FROM arkon_ileti WHERE govde->>'type' = '$durum' ORDER BY id")).map((r) => r.govde);
    const once = (await durumIletileri()).length;
    const ok = await istek(op2, 'POST', '/arkon/makine-devral', { emirId: ikinci, kullanimId: red.makineDolu!.doluOlan.kullanimId, durdurulanEmirId: ilk });
    assert.equal(ok.durum, 200, JSON.stringify(ok.govde));
    assert.deepEqual((await durumIletileri()).slice(once), [
      { type: '$durum', machine: istasyonKodu, orderNo: (await emirOku(ikinci)).emirNo, state: 'running' },
      { type: '$durum', machine: istasyonKodu, orderNo: (await emirOku(ilk)).emirNo, state: 'stopped' },
    ]);
    // Gövdedeki durdurulan emir başka istasyondaysa onun hâli duyurulmaz.
    await yeniIstasyon();
    await vt().sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'mk5'", [istasyonId]);
    const m2 = await makineEkle('Freze 5');
    const ucuncu = await emirAc();
    const dorduncu = await emirAc();
    await olayEkle(op2, olay(dorduncu, 'running', { mcs: [m2.kod] }));
    const red2 = (await olayEkle(operator, olay(ucuncu, 'running', { mcs: [m2.kod] }))).govde.reddedilen[0]!;
    const sonra = (await durumIletileri()).length;
    const ok2 = await istek(operator, 'POST', '/arkon/makine-devral', { emirId: ucuncu, kullanimId: red2.makineDolu!.doluOlan.kullanimId, durdurulanEmirId: ilk });
    assert.equal(ok2.durum, 200, JSON.stringify(ok2.govde));
    assert.deepEqual((await durumIletileri()).slice(sonra).map((g) => g['orderNo']), [(await emirOku(ucuncu)).emirNo]);
  });

  // 4727: hâl emrin değil adımındır. Aynı emrin iki adımı aynı makinede: biri çalışırken öteki çalışıyor görünürse terminalden ne durdurulur ne başlatılır.
  test('4727: aynı emrin iki adımı aynı makinedeyken ret, devralma iletisi ve paket her adımın kendi hâlini taşır', async () => {
    const r = await rotaliEmirKur({ ucuncuIlkte: true });
    istasyonId = r.ilkId;
    const [ie1, , ie3] = await isEmriIdleri(r.emirId) as [number, number, number];
    await ortam!.sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'bagimsiz' WHERE id = $1", [ie3]);
    for (const ie of [ie1, ie3]) await yayinla(ieKimligi(ie));
    const haller = async () => {
      const p = await paketler();
      return [ie1, ie3].map((ie) => (p.get(ieKimligi(ie))!.govde as { tmi?: { hal?: string } }).tmi?.hal);
    };
    const kaydet = async (ie: number, hal: string, ek: object = {}) => {
      const o = ieOlay(ie, hal, { machine: r.ilk, ...ek });
      return { cid: o.cid, red: (await olayEkle(operator, o)).govde.reddedilen[0] };
    };
    const mcs = [r.makineKodlari[0]!];
    assert.deepEqual(await haller(), ['queued', 'queued']);
    assert.equal((await kaydet(ie1, 'running', { mcs })).red, undefined);
    assert.deepEqual(await haller(), ['running', 'queued']);

    const { cid: redCid, red } = await kaydet(ie3, 'running', { mcs });
    assert.deepEqual([red?.tmiDurum, red?.makineDolu?.devralIsEmriId, red?.makineDolu?.doluOlan.isEmriId], ['queued', ie3, ie1], 'reddedilen adım başlamadı; dolu yer aynı emrin öteki adımıdır');

    const son = (await vt().tek<{ n: number }>('SELECT coalesce(max(id), 0)::float8 AS n FROM arkon_ileti'))!.n;
    const devral = await istek(operator, 'POST', '/arkon/makine-devral', {
      emirId: r.emirId, isEmriId: ie3, kullanimId: red!.makineDolu!.doluOlan.kullanimId, cid: redCid, durdurulanEmirId: r.emirId, durdurulanIsEmriId: ie1,
    });
    assert.equal(devral.durum, 200, JSON.stringify(devral.govde));
    const emirNo = (await emirOku(r.emirId)).emirNo;
    const ileti = (ie: number, state: string) => ({ type: '$durum', machine: r.ilk, orderNo: emirNo, state, pkgId: ieKimligi(ie) });
    assert.deepEqual((await vt().sorgu<{ govde: unknown }>("SELECT govde FROM arkon_ileti WHERE id > $1 AND govde->>'type' = '$durum' ORDER BY id", [son])).map((x) => x.govde),
      [ileti(ie3, 'running'), ileti(ie1, 'stopped')]);
    assert.deepEqual(await haller(), ['stopped', 'running']);

    // Duran adımı yeniden durdurmak reddedilir; ekrana dönen hâl öteki adımın "çalışıyor"u değildir.
    assert.equal((await kaydet(ie1, 'stopped', { reason: 'IS-DEGISIMI' })).red?.tmiDurum, 'stopped');
    assert.equal((await kaydet(ie3, 'done')).red, undefined);
    assert.equal((await haller())[1], undefined, 'biten adımda hâl alanı yoktur');
  });

  // Emrin istasyonu ilk adımındır; ikinci adımın devralması ikinci istasyonun ekranına duyurulur. Durdurulan işin adımı gövdeden gelir:
  // yazılan emrin adımı değilse duyurulmaz.
  test('4727: devralma iletisi adımın istasyonuna gider; durdurulan adım o emrin değilse duyurulmaz', async () => {
    const r = await rotaliEmirKur({ ucuncuIlkte: true });
    const [ie1, ie2, ie3] = await isEmriIdleri(r.emirId) as [number, number, number];
    const b = await rotaliEmirKur();
    const [, bIe2] = await isEmriIdleri(b.emirId) as [number, number];
    // Bu emrin başlamamış üçüncü adımı ve öteki emrin ikinci adımı da aynı istasyon ve makinededir.
    const m2 = (await makinesi(ie2)).id;
    await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE id = ANY($1::int[])', [[bIe2, ie3], m2, r.ikinciId]);
    await ortam!.sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'bagimsiz' WHERE id = ANY($1::int[])", [[ie2, bIe2]]);
    await canliyaYerlestir(bIe2, { makine: m2 }, 40);
    for (const ie of [ie1, ie2, bIe2]) await yayinla(ieKimligi(ie));
    istasyonId = r.ikinciId;
    const mcs = [r.makineKodlari[1]!];
    const baslat = async (ie: number, ek: Record<string, unknown>) => { const o = ieOlay(ie, 'running', ek); return { cid: o.cid, red: (await olayEkle(operator, o)).govde.reddedilen[0] }; };
    assert.equal((await baslat(ie1, { machine: r.ilk, mcs: [r.makineKodlari[0]!] })).red, undefined);
    assert.equal((await baslat(bIe2, { machine: r.ikinci, mcs })).red, undefined);
    const devral = async (ie: number, emirId: number, durdurulan: { durdurulanEmirId: number; durdurulanIsEmriId: number }) => {
      const { cid: redCid, red } = await baslat(ie, { machine: r.ikinci, mcs });
      const son = (await vt().tek<{ n: number }>('SELECT coalesce(max(id), 0)::float8 AS n FROM arkon_ileti'))!.n;
      const c = await istek(operator, 'POST', '/arkon/makine-devral', { emirId, isEmriId: ie, kullanimId: red!.makineDolu!.doluOlan.kullanimId, cid: redCid, ...durdurulan });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return (await vt().sorgu<{ govde: Record<string, unknown> }>("SELECT govde FROM arkon_ileti WHERE id > $1 AND govde->>'type' = '$durum' ORDER BY id", [son]))
        .map(({ govde: g }) => [g['machine'], g['pkgId'], g['state']]);
    };
    assert.deepEqual(await devral(ie2, r.emirId, { durdurulanEmirId: b.emirId, durdurulanIsEmriId: bIe2 }),
      [[r.ikinci, ieKimligi(ie2), 'running'], [r.ikinci, ieKimligi(bIe2), 'stopped']]);
    // Emir öteki, adım bu emrin: tutmayan çift.
    assert.deepEqual(await devral(bIe2, b.emirId, { durdurulanEmirId: b.emirId, durdurulanIsEmriId: ie3 }), [[r.ikinci, ieKimligi(bIe2), 'running']]);
    // Aynı iş hem başlayan hem durdurulan yazılmışsa bir kez duyurulur.
    assert.deepEqual(await devral(ie2, r.emirId, { durdurulanEmirId: r.emirId, durdurulanIsEmriId: ie2 }), [[r.ikinci, ieKimligi(ie2), 'running']]);
  });

  test('4727: ret, kişinin emrin öteki adımındaki açık çalışmasını değil bu adımda verdiği arayı söyler', async () => {
    const r = await rotaliEmirKur();
    const [ie1, ie2] = await isEmriIdleri(r.emirId) as [number, number];
    await ortam!.sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'bagimsiz' WHERE id = $1", [ie2]);
    for (const ie of [ie1, ie2]) await yayinla(ieKimligi(ie));
    const op2 = await operatorKur('kt4727');
    for (const id of [r.ilkId, r.ikinciId]) {
      istasyonId = id;
      await insanliYap();
      await ekibeAl('kt4727');
      await vt().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [await kisiKimligi('kt4727'), id]);
    }
    const yaz = async (kim: string, ie: number, hal: string) => (await olayEkle(kim, ieOlay(ie, hal, { machine: ie === ie1 ? r.ilk : r.ikinci }))).govde.reddedilen;
    assert.deepEqual(await yaz(operator, ie1, 'running'), []);
    assert.deepEqual(await yaz(op2, ie1, 'running'), []);
    assert.deepEqual(await yaz(op2, ie1, 'paused'), []);
    assert.deepEqual(await yaz(op2, ie2, 'running'), []);
    assert.equal((await yaz(op2, ie1, 'paused'))[0]?.tmiDurum, 'paused');
  });

  test('devralma reddedilmiş kaydı çözer: kaydı yazan kişi devralınca yansıma "yazildi" olur ve neden temizlenir; başkasının kaydı çözülmez', async () => {
    await yeniIstasyon();
    const m = await makineEkle('Freze 3');
    const ilk = await emirAc();
    const ikinci = await emirAc();
    const ucuncu = await emirAc();
    const op2 = await operatorKur('mk4');
    await olayEkle(operator, olay(ilk, 'running', { mcs: [m.kod] }));
    const dolu = olay(ikinci, 'running', { mcs: [m.kod] });
    const red = (await olayEkle(op2, dolu)).govde.reddedilen[0]!;
    assert.equal((await yansima(String(dolu['cid'])))?.sonuc, 'reddedildi');
    const ok = await istek(op2, 'POST', '/arkon/makine-devral', { emirId: ikinci, kullanimId: red.makineDolu!.doluOlan.kullanimId, cid: String(dolu['cid']) });
    assert.equal(ok.durum, 200, JSON.stringify(ok.govde));
    assert.deepEqual(await yansima(String(dolu['cid'])), { sonuc: 'yazildi', neden: null, emir_id: ikinci });
    // Başkasının reddedilmiş kaydı: devralma geçer (yetkili herkes devralır) ama yansıma kaydı yazan kişide kalır.
    const baskasinin = olay(ucuncu, 'running', { mcs: [m.kod] });
    const red2 = (await olayEkle(operator, baskasinin)).govde.reddedilen[0]!;
    const baskaDevral = await istek(op2, 'POST', '/arkon/makine-devral', { emirId: ucuncu, kullanimId: red2.makineDolu!.doluOlan.kullanimId, cid: String(baskasinin['cid']) });
    assert.equal(baskaDevral.durum, 200, JSON.stringify(baskaDevral.govde));
    assert.equal((await yansima(String(baskasinin['cid'])))?.sonuc, 'reddedildi', 'yansıma yalnız kaydı yazan kişinin devralmasıyla çözülür');
  });

  test('insanlı istasyonda çalışan işe başlatma katılımdır: ekipteki kişi uyarı alır ve kendi çalışması başlar; ekip dışı reddedilir; makineli istasyonda reddedilir', async () => {
    await yeniIstasyon();
    await insanliYap();
    const op2 = await operatorKur('kt2');
    const op3 = await operatorKur('kt3');
    await ekibeAl('kt2');
    const emir = await emirAc();
    assert.deepEqual((await olayEkle(operator, olay(emir, 'running'))).govde.uyarilar, [], 'ilk başlatan uyarı almaz');
    const katil = olay(emir, 'running');
    const c = await olayEkle(op2, katil);
    assert.deepEqual([c.durum, c.govde.reddedilen], [200, []]);
    assert.equal(c.govde.uyarilar.length, 1);
    assert.equal(c.govde.uyarilar[0]?.cid, katil['cid']);
    assert.match(c.govde.uyarilar[0]?.ileti ?? '', /Deneme op1 de çalışıyor/);
    assert.deepEqual(await yansima(String(katil['cid'])), { sonuc: 'yazildi', neden: null, emir_id: emir });
    const katilimlar = await vt().sorgu<{ kisi_id: number }>('SELECT kisi_id FROM uretim_emirleri_katilim WHERE emir_id = $1 AND cikis IS NULL ORDER BY kisi_id', [emir]);
    assert.deepEqual(katilimlar.map((k) => k.kisi_id).sort(), [operatorId, await kisiKimligi('kt2')].sort());
    assert.equal((await emirOku(emir)).canli?.calisma, 'calisiyor');
    // Ekip dışı: uyarı değil ret, kendi çalışması başlamaz.
    const disarida = olay(emir, 'running');
    const d = await olayEkle(op3, disarida);
    assert.equal(d.govde.reddedilen.length, 1);
    assert.match(d.govde.reddedilen[0]?.ileti ?? '', /ekibinde değilsiniz/);
    assert.deepEqual(d.govde.uyarilar, []);
    // Aynı kişinin yeniden başlatması ikinci çalışma açmaz; çalışması zaten açık olduğundan ret de değildir.
    assert.equal((await olayEkle(op2, olay(emir, 'running'))).govde.reddedilen.length, 0);
    assert.equal((await vt().sorgu('SELECT 1 FROM uretim_emirleri_katilim WHERE emir_id = $1 AND cikis IS NULL', [emir])).length, 2);
    // Makineli istasyonda (varsayılan kaynak) çalışan işe başlatma katılım değil, reddedilir.
    await yeniIstasyon();
    const m = await makineEkle('Freze 4');
    const makineEmri = await emirAc();
    await olayEkle(operator, olay(makineEmri, 'running', { mcs: [m.kod] }));
    const ikinciKisi = await olayEkle(op2, olay(makineEmri, 'running', { mcs: [m.kod] }));
    assert.equal(ikinciKisi.govde.reddedilen.length, 1);
    assert.deepEqual(ikinciKisi.govde.uyarilar, []);
  });

  test('kişi yalnız kendi çalışmasını duraklatır ve bitirir: başkası çalışırken duraklatma ve bitirme yalnız kendi katılımını kapatır, durdurma ve katılımsız kişinin komutu reddedilir', async () => {
    await yeniIstasyon();
    await insanliYap();
    const op2 = await operatorKur('kt4');
    const op3 = await operatorKur('kt5');
    await ekibeAl('kt4');
    const emir = await emirAc();
    await olayEkle(operator, olay(emir, 'running'));
    await olayEkle(op2, olay(emir, 'running'));
    const acik = async (): Promise<number[]> => (await vt().sorgu<{ kisi_id: number }>('SELECT kisi_id FROM uretim_emirleri_katilim WHERE emir_id = $1 AND cikis IS NULL', [emir])).map((k) => k.kisi_id).sort();
    const op2Id = await kisiKimligi('kt4');
    // Katılımsız kişi başkasının işini duraklatamaz, durduramaz, bitiremez: iş sürer.
    for (const [durum, ek] of [['paused', {}], ['queued', {}], ['stopped', { reason: durusKodu }], ['done', {}]] as const) {
      const c = await olayEkle(op3, olay(emir, durum, ek));
      assert.equal(c.govde.reddedilen.length, 1, durum);
      assert.equal((await emirOku(emir)).canli?.calisma, 'calisiyor', durum);
    }
    assert.deepEqual(await acik(), [operatorId, op2Id].sort());
    // Başkası çalışırken durdurma (duruş nedeniyle) kendi çalışmasını değil işi keserdi: reddedilir.
    const durdur = await olayEkle(op2, olay(emir, 'stopped', { reason: durusKodu }));
    assert.match(durdur.govde.reddedilen[0]?.ileti ?? '', /işi durdurmak başkasının çalışmasını keserdi/);
    // Kendi çalışmasını duraklatır: iş sürer, yalnız kendi katılımı kapanır.
    const duraklat = olay(emir, 'paused');
    assert.deepEqual((await olayEkle(op2, duraklat)).govde.reddedilen, []);
    assert.equal((await yansima(String(duraklat['cid'])))?.sonuc, 'yazildi');
    assert.deepEqual(await acik(), [operatorId]);
    assert.equal((await emirOku(emir)).canli?.calisma, 'calisiyor');
    // Duraklattığı işe döner (katılım), sonra işi bitirmek yalnız kendi katılımından ayrılmaktır.
    assert.equal((await olayEkle(op2, olay(emir, 'running'))).govde.reddedilen.length, 0);
    assert.deepEqual((await olayEkle(op2, olay(emir, 'done'))).govde.reddedilen, []);
    assert.equal((await emirOku(emir)).durum, 'basladi', 'başkası çalışırken bitirme işi bitirmez');
    assert.deepEqual(await acik(), [operatorId]);
    // Tek çalışan kalınca komutlar işin kendisine gider.
    assert.deepEqual((await olayEkle(operator, olay(emir, 'done'))).govde.reddedilen, []);
    assert.equal((await emirOku(emir)).durum, 'bitti');
  });

  test('terminal CORE ile aynı hâli gösterir: duraklattığı çalışmaya dönüş makineli istasyonda da yazılır, açık çalışmaya başlatma değişiklik yapmaz, ret işin CORE hâlini döner', async () => {
    await yeniIstasyon();
    await insanliYap();
    const op2 = await operatorKur('kt6');
    const op3 = await operatorKur('kt7');
    await ekibeAl('kt6');
    const emir = await emirAc();
    await olayEkle(operator, olay(emir, 'running'));
    await olayEkle(op2, olay(emir, 'running'));
    assert.deepEqual((await olayEkle(op2, olay(emir, 'paused'))).govde.reddedilen, []);
    // Duraklattığını bir daha duraklatmak reddedilir; ret kişinin gözünden işin hâlini (duraklamış) taşır.
    const tekrar = await olayEkle(op2, olay(emir, 'paused'));
    assert.equal(tekrar.govde.reddedilen[0]?.tmiDurum, 'paused');
    // İstasyon makineli olur ve kişi ekipten çıkar: kendi duraklattığı çalışmasına dönüş yine yazılır (önceden "iş zaten çalışıyor" reddi).
    await ortam!.sahip.sorgu("UPDATE istasyon SET kapasite_kaynagi = 'makine' WHERE id = $1", [istasyonId]);
    await vt().sorgu('DELETE FROM ekip_uye WHERE kisi_id = $1', [await kisiKimligi('kt6')]);
    const devam = await olayEkle(op2, olay(emir, 'running'));
    assert.deepEqual(devam.govde.reddedilen, []);
    const acik = await vt().sorgu<{ kisi_id: number }>('SELECT kisi_id FROM uretim_emirleri_katilim WHERE emir_id = $1 AND cikis IS NULL', [emir]);
    assert.deepEqual(acik.map((k) => k.kisi_id).sort(), [operatorId, await kisiKimligi('kt6')].sort());
    // Kendi çalışması açıkken (iş başka ekrandan başlatılmış) başlatma ret değildir, değişiklik yapmaz.
    const yeniden = olay(emir, 'running');
    assert.deepEqual((await olayEkle(operator, yeniden)).govde.reddedilen, []);
    assert.deepEqual(await yansima(String(yeniden['cid'])), { sonuc: 'eslenemedi', neden: ZATEN_CALISIYOR, emir_id: emir });
    // Katılımsız kişinin duraklatması ve devamı reddedilir; ret işin TMI'de çalıştığını söyler, terminal çalışıyor gösterir.
    for (const durum of ['paused', 'running'] as const) {
      const red = await olayEkle(op3, olay(emir, durum));
      assert.equal(red.govde.reddedilen.length, 1, durum);
      assert.equal(red.govde.reddedilen[0]?.tmiDurum, 'running', durum);
    }
    assert.equal((await emirOku(emir)).canli?.calisma, 'calisiyor');
  });

  test('numune isteği (115 a): üretim emri paketinde teslim açılmaz ama istek yazılır; istemcinin gönderdiği teslim bağı yok sayılır', async () => {
    await yeniIstasyon();
    const emir = await emirAc();
    const id = `nt-${emir}`;
    const y = await istek<{ sonuc: string }>(operator, 'POST', `/arkon/belgeler/requests/${id}/yaz`, {
      taban: 0, govde: { id, pkgId: pk(emir), machine: istasyonKodu, status: 'waiting', items: [1], results: {}, numuneTeslim: { id: 999, no: 'SAHTE' } }, kaynak: 'nt',
    });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    const belge = await vt().tek<{ govde: Record<string, unknown> }>("SELECT govde FROM arkon_belge WHERE depo = 'requests' AND kimlik = $1", [id]);
    assert.equal(belge?.govde['status'], 'waiting');
    assert.equal('numuneTeslim' in (belge?.govde ?? {}), false);
  });

  // Uçtan uca test raporu 2026-10-25 K1 ve T1 (kart 526, 521 1 a): terminal yolundan sayılan sağlam, ilk parça kararı Kalite Merkezi'nden gelene dek
  // karar bekler; ölçümü süren numune karar değildir, karar yalnız Kalite Merkezi'ndedir (798, 789-2a) ve açık Arkon numunesine aynalanır.
  // Bitirilen adımın sağlamı kararla dolar; sonraki adımın hedefi karar bekleyeni de sayar (2102-2 b, ARK-2). Rol reddinde modül adı geçmez (G1).
  test('K1, T1, 521 1 a, G1, 798: terminal sayımı ilk parça kararına dek bekler; ölçümdeki numune karar değil; Arkon Kabulü reddedilir, sonraki adımın hedefi karar bekleyeni sayar (2102-2 b); karar gelmeden adım bitmez (2521 b); Kalite Merkezi kararı sağlama yazar ve numuneye aynalanır; operatör karar veremez, paket yazamaz', async () => {
    const r = await rotaliEmirKur();
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    const taslak = (await paketler()).get(ieKimligi(ie1!))!.govde;
    const yayin = await paketYaz(ieKimligi(ie1!), null, { ...taslak, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }] });
    assert.equal(yayin.durum, 200, JSON.stringify(yayin.govde));
    const durum = async () => {
      const k = (await kararSayaclari(vt(), [r.emirId])).get(r.emirId);
      const adimlar = await ortam!.sahip.sorgu<{ durum: string; saglam: number | null }>(
        'SELECT durum, saglam_adet AS saglam FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [r.emirId]);
      return { kararBekliyor: k?.kararBekliyor ?? 0, adimlar, sonrakiHedef: (await paketler()).get(ieKimligi(ie2!))?.govde['target'] };
    };
    const yaz = async (tur: string, satir: Record<string, unknown>) => {
      const c = await ekle(operator, tur, { ...satir, machine: r.ilk });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal((await yansima(String(satir['cid'])))?.sonuc, 'yazildi', JSON.stringify(await yansima(String(satir['cid']))));
    };
    await yaz('events', ieOlay(ie1!, 'running'));
    await yaz('counts', ieSayim(ie1!, 'good', 1));
    await yaz('counts', ieSayim(ie1!, 'good', 17));
    await yaz('counts', ieSayim(ie1!, 'scrap', 2, { reason: hurdaKodu }));
    // 327 a: ilk parça dahil bütün sağlam karar bekler; tabletteki sayı da bu (arkon/web/src/data/ilk-parca.ts kararBekleyenSayisi).
    assert.equal((await durum()).kararBekliyor, 18);
    const tur = await vt().tek<{ id: number }>("SELECT id FROM olcu_aleti_turu WHERE ad = 'Kumpas'");
    const alet = await istek<{ id: number }>(yonetici, 'POST', '/olcu-aletleri', { no: `K1-${r.emirId}`, turId: tur?.id, ilkKalibrasyon: { sonuc: 'uygun' } });
    assert.equal(alet.durum, 200, JSON.stringify(alet.govde));
    const numuneGovdesi = (status: string) => ({
      id: `rq-k1-${r.emirId}`, pkgId: ieKimligi(ie1!), items: [1], status, decidedAt: Date.now(), note: 'not', results: { 1: { ok: true, v: 1, gid: `${ALET_ONEKI}${alet.govde.id}` } },
    });
    const numune = await istek<{ surum: number }>(yonetici, 'POST', `/arkon/belgeler/requests/rq-k1-${r.emirId}/yaz`, { taban: 0, govde: numuneGovdesi('measuring'), kaynak: 'y1' });
    assert.equal(numune.durum, 200, JSON.stringify(numune.govde));
    assert.equal((await durum()).kararBekliyor, 18, 'ölçümü süren numune ilk parça kararı değildir');
    // 2521 b: karar gelmeden adım bitmez; Arkon kaydı yazılır, yansıma nedeniyle reddedilir (terminal nedeni gösterir).
    const erkenBitis = ieOlay(ie1!, 'done');
    const erken = await ekle(operator, 'events', { ...erkenBitis, machine: r.ilk });
    assert.equal(erken.durum, 200);
    const erkenRet = (erken.govde as { reddedilen?: { cid: string; ileti: string; tmiDurum?: string }[] }).reddedilen?.find((x) => x.cid === erkenBitis['cid']);
    assert.deepEqual([erkenRet?.ileti, erkenRet?.tmiDurum], ['18 parça ilk parça kararı bekliyor (OP 10). Kalite Merkezi kararı gelmeden iş bitirilemez.', 'running'],
      'terminal nedeni ve işin süren hâlini cevaptan alır (arkon/web biten-is.ts logRetleri, durumEsitleme)');
    assert.deepEqual(await yansima(String(erkenBitis['cid'])), {
      sonuc: 'reddedildi', neden: '18 parça ilk parça kararı bekliyor (OP 10). Kalite Merkezi kararı gelmeden iş bitirilemez.', emir_id: r.emirId,
    });
    assert.deepEqual(await durum(), { kararBekliyor: 18, adimlar: [{ durum: 'calisiyor', saglam: null }, { durum: 'bekliyor', saglam: null }], sonrakiHedef: 20 },
      'reddedilen bitiş adımı açık bırakır; sonraki adımın hedefi bitişten önceki hâlinde kalır');
    // 4695: eski terminal reddi göstermeyip sonuca "bitti" yazmıştı; paket işin CORE'daki hâlini söyler ki iş kilitli kalmasın.
    const bitisYazilmadi = async (ie = ie1!) => [tmiAlani((await paketler()).get(ieKimligi(ie))?.govde)['bitisYazilmadi'], tmiAlani((await paketOku(ieKimligi(ie)))?.govde)['bitisYazilmadi']];
    const sonucYaz = async (state: string) => {
      const taban = (await istek<{ belge: { surum: number } | null }>(operator, 'GET', `/arkon/belgeler/results/${ieKimligi(ie1!)}`)).govde.belge?.surum ?? null;
      const y = await istek<{ sonuc: string }>(operator, 'POST', `/arkon/belgeler/results/${ieKimligi(ie1!)}/yaz`, { taban, govde: { id: ieKimligi(ie1!), state, good: 18 }, kaynak: `y-${state}` });
      assert.deepEqual([y.durum, y.govde.sonuc], [200, 'yazildi'], JSON.stringify(y.govde));
    };
    await sonucYaz('running');
    assert.deepEqual(await bitisYazilmadi(), [undefined, undefined]);
    await ortam!.sahip.sorgu("UPDATE arkon_belge SET govde = jsonb_set(govde, '{state}', '\"done\"') WHERE depo = 'results' AND kimlik = $1", [ieKimligi(ie1!)]);
    assert.deepEqual(await bitisYazilmadi(), ['running', 'running']);
    await sonucYaz('running');
    assert.deepEqual(await bitisYazilmadi(), [undefined, undefined], 'süren işin sonucu yeniden yazılır');
    // Reddedilen: operatör ilk parça kararı veremez; paket yazma reddinde modül adı rol adı gibi geçmez.
    const ret = await istek(operator, 'POST', `/kalite-merkezi/ilk-parca/${r.emirId}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay' });
    assert.equal(ret.durum, 403, JSON.stringify(ret.govde));
    assert.equal((await durum()).kararBekliyor, 18);
    const paketReddi = await paketYaz(ieKimligi(ie1!), null, { ...taslak, note: 'operatör' }, operator);
    assert.equal(paketReddi.durum, 403, JSON.stringify(paketReddi.govde));
    assert.match(JSON.stringify(paketReddi.govde), /Rolünüz bu belgeyi yazamaz ya da silemez/);
    assert.doesNotMatch(JSON.stringify(paketReddi.govde), /Üretim/);
    const operatorOnayi = await istek(operator, 'POST', `/arkon/belgeler/requests/rq-k1-${r.emirId}/yaz`, { taban: numune.govde.surum, govde: numuneGovdesi('approved'), kaynak: 'y1' });
    assert.equal(operatorOnayi.durum, 403, JSON.stringify(operatorOnayi.govde));
    assert.equal((await durum()).kararBekliyor, 18, 'operatörün numune onayı yazılmaz');
    // 798: ilk parça numunesinde Arkon Kabul'ü yöneticide de reddedilir; karar Kalite Merkezi'nindir.
    const arkonKabulu = await istek(yonetici, 'POST', `/arkon/belgeler/requests/rq-k1-${r.emirId}/yaz`, { taban: numune.govde.surum, govde: numuneGovdesi('approved'), kaynak: 'y1' });
    assert.equal(arkonKabulu.durum, 403, JSON.stringify(arkonKabulu.govde));
    assert.match(JSON.stringify(arkonKabulu.govde), /Kalite Merkezi/);
    const onay = await istek<{ adet: number }>(yonetici, 'POST', `/kalite-merkezi/ilk-parca/${r.emirId}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay', isEmriId: ie1 });
    assert.equal(onay.durum, 200, JSON.stringify(onay.govde));
    assert.equal(onay.govde.adet, 18);
    await yaz('events', ieOlay(ie1!, 'done'));
    assert.deepEqual(await durum(), { kararBekliyor: 0, adimlar: [{ durum: 'tamam', saglam: 18 }, { durum: 'bekliyor', saglam: null }], sonrakiHedef: 18 });
    // 4695: adımı CORE'da bitmiş işin son terminal olayı bitirme olmasa da (web'den ya da SmartES'ten bitiş) sonucu yazılamaz.
    await sonucYaz('done');
    const calisiyorOlayi = (ie: number) => ortam!.sahip.sorgu(
      `INSERT INTO arkon_kayit (tur, cid, zaman, makine, is_merkezi, emir_no, paket_id, govde, kisi_id, istasyon_id, is_merkezi_id, varis)
       SELECT tur, cid || '-son-' || $2, now(), makine, is_merkezi, emir_no, $2, jsonb_set(govde, '{state}', '"running"'), kisi_id, istasyon_id, is_merkezi_id, now()
         FROM arkon_kayit WHERE tur = 'events' AND paket_id = $1 ORDER BY zaman DESC, id DESC LIMIT 1`, [ieKimligi(ie1!), ieKimligi(ie)]);
    await calisiyorOlayi(ie1!);
    assert.deepEqual(await bitisYazilmadi(), [undefined, undefined]);
    const bitmis = await istek(operator, 'POST', `/arkon/belgeler/results/${ieKimligi(ie1!)}/yaz`, { taban: null, govde: { id: ieKimligi(ie1!), state: 'running', good: 18 }, kaynak: 'y-bitmis' });
    assert.equal(bitmis.durum, 403, JSON.stringify(bitmis.govde));
    // CORE'da başlamamış adım da çalışıyor gibi açılmaz.
    const bekleyen = await istek(operator, 'POST', `/arkon/belgeler/results/${ieKimligi(ie2!)}/yaz`, { taban: null, govde: { id: ieKimligi(ie2!), state: 'done', good: 0 }, kaynak: 'y-bekleyen' });
    assert.equal(bekleyen.durum, 200, JSON.stringify(bekleyen.govde));
    await calisiyorOlayi(ie2!);
    assert.ok((await paketler()).has(ieKimligi(ie2!)));
    assert.deepEqual(await bitisYazilmadi(ie2!), [undefined, undefined]);
    // Karar açık numuneye aynalanır: terminal bekleyen numunesini kapatır, operatöre sonuç gider.
    const ayna = isler.find((i) => i.ad === 'arkon-km-karar-aynasi');
    if (ayna === undefined) throw new Error('iş yok');
    await isiBirKezCalistir(vt(), ayna);
    const aynalanan = await vt().tek<{ govde: Record<string, unknown> }>("SELECT govde FROM arkon_belge WHERE depo = 'requests' AND kimlik = $1", [`rq-k1-${r.emirId}`]);
    assert.equal(aynalanan?.govde['status'], 'approved');
    assert.equal(aynalanan?.govde['ilkParca'], true);
    const sonuc = await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM arkon_ileti WHERE govde->>'type' = 'sample-result' AND govde->>'reqId' = $1", [`rq-k1-${r.emirId}`]);
    assert.equal(sonuc?.n, 1);
    await isiBirKezCalistir(vt(), ayna);
    assert.equal((await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM arkon_ileti WHERE govde->>'type' = 'sample-result' AND govde->>'reqId' = $1", [`rq-k1-${r.emirId}`]))?.n, 1, 'kapanan numune yeniden aynalanmaz');
  });

  // 798: numune isteği Kalite Merkezi'nin numunesidir (tek kayıt). Terminalin ölçüsü ve periyodik kararı oraya yazılır, Kalite Merkezi'nde
  // verilen karar isteğe aynalanır; ilk gelen karar geçerlidir. Tezgah ölçümü de oraya gider; bağsız ya da reddedilen ölçü sonucu durdurmaz (796 a).
  test('798, 795 a, 796 a: numune Kalite Merkezi numunesi olarak açılır; terminal ölçüsü ve kararı oraya yazılır, ikinci karar reddedilir; Kalite Merkezi kararı aynalanır; tezgah ölçümü oraya gider, bağsızı uyarıyla kalır', async () => {
    const sahip = ortam!.sahip;
    const r = await rotaliEmirKur();
    const [ie1] = await isEmriIdleri(r.emirId);
    // Kalite Merkezi resmi ve balonları fikstürdür (sahibi Kalite Merkezi; değerler uydurmadır).
    const icerik = Buffer.from(`%PDF-1.4\n% km-${r.emirId}\n%%EOF\n`);
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, $2, 'pdf', $3)", [ozet, icerik.length, yoneticiId]);
    const belge = (await sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('KM resmi', 'teknik-resim', $1) RETURNING id", [yoneticiId]))!.id;
    const resim = (await sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, 'KM resmi', $4, $4) RETURNING id",
      [r.kart, belge, ozet, yoneticiId]))!.id;
    const balon = async (no: number, sinir: [string, string] | null) => (await sahip.tek<{ id: number }>(
      'INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [resim, no, sinir === null ? 'Mastar' : 'Ø10', sinir?.[0] ?? null, sinir?.[1] ?? null, yoneticiId]))!.id;
    const olcu = await balon(1, ['9.95', '10.05']);
    const mastar = await balon(2, null);
    const pkgId = ieKimligi(ie1!);
    const taslak = (await paketler()).get(pkgId)!.govde;
    const plan = [
      { id: 1, kmBalon: olcu, min: 9.95, max: 10.05 }, { id: 2, freq: 'Her 10 parça', kmBalon: olcu, min: 9.95, max: 10.05 },
      { id: 3, freq: 'Her 10 parça' }, { id: 4, freq: 'Her 10 parça', kmBalon: mastar, gauge: true }, { id: 5, freq: 'Her 10 parça', kmBalon: 999999999 },
    ];
    assert.equal((await paketYaz(pkgId, null, { ...taslak, status: 'published', steps: [{ id: 's1' }], plan })).durum, 200);
    // Adım terminalde başlamıştır; başlamamış adım ölçüme yazılmaz.
    const basla = ieOlay(ie1!, 'running');
    assert.equal((await ekle(operator, 'events', { ...basla, machine: r.ilk })).durum, 200);
    assert.equal((await yansima(String(basla['cid'])))?.sonuc, 'yazildi');
    const istegiYaz = (cerez: string, kimlik: string, taban: number, govde: Record<string, unknown>) =>
      istek<{ surum: number }>(cerez, 'POST', `/arkon/belgeler/requests/${kimlik}/yaz`, { taban, govde, kaynak: 'y1' });
    const istegiOku = async (kimlik: string) => (await istek<{ belge: { surum: number; govde: Record<string, unknown> } }>(yonetici, 'GET', `/arkon/belgeler/requests/${kimlik}`)).govde.belge;
    const numuneGovdesi = (kimlik: string, items: number[]) => ({ id: kimlik, pkgId, no: 'E', machine: r.ilk, at: Date.now(), reason: 'Her 10 parça', items, cnt: 5, status: 'waiting', results: {} });

    const k1 = `rq-km1-${r.emirId}`;
    const acilan = await istegiYaz(operator, k1, 0, { ...numuneGovdesi(k1, [2, 3, 4]), kmNumune: 1, ilkParca: true });
    assert.equal(acilan.durum, 200, JSON.stringify(acilan.govde));
    const b1 = (await istegiOku(k1))!;
    const kmNumune = b1.govde['kmNumune'] as number;
    assert.equal(typeof kmNumune, 'number');
    assert.equal(b1.govde['ilkParca'], undefined, 'istemcinin damgası alınmaz; periyodik numune');
    assert.equal(b1.govde['kmUyari'], '1 ölçünün Kalite Merkezi balonu yok: Üretim\'de kaldı.');
    assert.deepEqual((await sahip.tek<{ balonlar: number[]; op_no: number; parca_sayisi: number }>('SELECT balonlar, op_no, parca_sayisi FROM kalite_merkezi_numune WHERE id = $1', [kmNumune])),
      { balonlar: [olcu, mastar], op_no: 10, parca_sayisi: 5 });

    // Terminalin ortak formu numunenin ölçüsünü Arkon ucuna yazar; kaynak rolden.
    const olc = (cerez: string, kimlik: string, olcumler: unknown[]) => istek(cerez, 'POST', `/arkon/numuneler/${kimlik}/olcum`, { olcumler, kaynak: 'y1' });
    assert.equal((await olc(operator, k1, [{ balonId: olcu, deger: '10.01' }])).durum, 200);
    assert.equal((await olc(yonetici, k1, [{ balonId: mastar, nitel: 'gecer' }])).durum, 200);
    const yanlis = await olc(operator, k1, [{ balonId: 999999999, deger: '1' }]);
    assert.equal(yanlis.durum, 400, JSON.stringify(yanlis.govde));
    assert.deepEqual(await sahip.sorgu('SELECT balon_id AS b, kaynak, uygun FROM kalite_merkezi_olcum WHERE numune_id = $1 ORDER BY id', [kmNumune]),
      [{ b: olcu, kaynak: 'operator', uygun: true }, { b: mastar, kaynak: 'kalite', uygun: true }]);
    // 4877 D3a: ölçüm paketin iş emrini ve makinesini, gönderildiyse aleti taşır.
    const makineId = (await sahip.tek<{ id: number }>('SELECT id FROM makine WHERE kod = $1', [r.makineKodlari[0]]))!.id;
    const alet = (await sahip.tek<{ id: number }>("INSERT INTO olcu_aleti (no, tur_id, periyot_gun) SELECT 'ORN-YNS-' || $1::int, min(id), 365 FROM olcu_aleti_turu RETURNING id", [r.emirId]))!.id;
    await sahip.sorgu("INSERT INTO kalibrasyon_kaydi (alet_id, tarih, kisi_id, sonuc) VALUES ($1, current_date, $2, 'uygun')", [alet, yoneticiId]);
    const izler = (sart: string, p: unknown[]) => sahip.sorgu(`SELECT is_emri_id AS ie, makine_id AS m, olcu_aleti_id AS a FROM kalite_merkezi_olcum WHERE ${sart} ORDER BY id`, p);
    assert.equal((await olc(operator, k1, [{ balonId: olcu, deger: '10.01', aletId: alet }])).durum, 200);
    assert.deepEqual(await izler('numune_id = $1', [kmNumune]), [{ ie: ie1, m: makineId, a: null }, { ie: ie1, m: makineId, a: null }, { ie: ie1, m: makineId, a: alet }]);
    const b2 = (await istegiOku(k1))!;
    assert.deepEqual([b2.govde['status'], b2.govde['kmOlculen']], ['measuring', 2]);

    // Periyodik karar Kalite Merkezi'ne yazılır; operatör karar veremez; ikinci karar "karar var" reddiyle döner (ilk gelen geçerli).
    assert.equal((await istegiYaz(operator, k1, b2.surum, { ...b2.govde, status: 'approved' })).durum, 403);
    const onay = await istegiYaz(yonetici, k1, b2.surum, { ...b2.govde, status: 'approved', note: '' });
    assert.equal(onay.durum, 200, JSON.stringify(onay.govde));
    assert.equal((await sahip.tek<{ karar: string }>('SELECT karar FROM kalite_merkezi_numune_karari WHERE numune_id = $1', [kmNumune]))?.karar, 'onay');
    const b3 = (await istegiOku(k1))!;
    const ikinci = await istegiYaz(yonetici, k1, b3.surum, { ...b3.govde, status: 'rejected', note: 'çapak' });
    assert.equal(ikinci.durum, 409, JSON.stringify(ikinci.govde));
    assert.equal((await istegiOku(k1))!.govde['status'], 'approved');

    // Kalite Merkezi'nde verilen karar açık isteğe aynalanır.
    const k2 = `rq-km2-${r.emirId}`;
    assert.equal((await istegiYaz(operator, k2, 0, numuneGovdesi(k2, [2]))).durum, 200);
    const n2 = (await istegiOku(k2))!.govde['kmNumune'] as number;
    assert.equal((await olc(operator, k2, [{ balonId: olcu, deger: '10.2' }])).durum, 200);
    const kmRet = await istek(yonetici, 'POST', `/kalite-merkezi/studyo/numuneler/${n2}/karar`, { karar: 'ret', not: 'ölçü dışı' });
    assert.equal(kmRet.durum, 200, JSON.stringify(kmRet.govde));
    const ayna = isler.find((i) => i.ad === 'arkon-km-karar-aynasi');
    if (ayna === undefined) throw new Error('iş yok');
    await isiBirKezCalistir(vt(), ayna);
    const b4 = (await istegiOku(k2))!.govde;
    assert.deepEqual([b4['status'], b4['note'], b4['kmOlculen']], ['rejected', 'ölçü dışı', 1]);
    assert.equal((await sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM arkon_ileti WHERE govde->>'type' = 'sample-result' AND govde->>'reqId' = $1", [k2]))?.n, 1);

    // Tezgah ölçümü (sonuç belgesi) Kalite Merkezi'ne operatörün ölçümü olarak gider; bağsız ve reddedilen ölçü sonucu durdurmaz.
    const sonuc = (taban: number, meas: Record<string, unknown>) =>
      istek<{ surum: number }>(operator, 'POST', `/arkon/belgeler/results/${pkgId}/yaz`, { taban, govde: { id: pkgId, no: 'E', meas, pins: [] }, kaynak: 'y1' });
    const s1 = await sonuc(0, { 2: { v: 10.3, ok: false, cnt: 7, gid: `tmi-alet-${String(alet)}` }, 3: { v: 5, ok: true } });
    assert.equal(s1.durum, 200, JSON.stringify(s1.govde));
    assert.deepEqual(await sahip.tek('SELECT deger::text, uygun, kaynak, parca_sayisi AS p, numune_id AS n FROM kalite_merkezi_olcum WHERE uretim_emri_id = $1 AND numune_id IS NULL', [r.emirId]),
      { deger: '10.3', uygun: false, kaynak: 'operator', p: 7, n: null });
    assert.deepEqual(await izler('uretim_emri_id = $1 AND numune_id IS NULL', [r.emirId]), [{ ie: ie1, m: makineId, a: alet }]);
    const sonucOku = async () => (await istek<{ belge: { surum: number; govde: Record<string, unknown> } }>(yonetici, 'GET', `/arkon/belgeler/results/${pkgId}`)).govde.belge!;
    const r1 = await sonucOku();
    assert.equal(r1.govde['kmUyari'], '1 ölçünün Kalite Merkezi balonu yok: Üretim\'de kaldı.');
    const s2 = await sonuc(r1.surum, { ...(r1.govde['meas'] as object), 5: { v: 1, ok: true } });
    assert.equal(s2.durum, 200, JSON.stringify(s2.govde));
    const r2 = await sonucOku();
    assert.match(String(r2.govde['kmUyari']), /Kalite Merkezi'ne yazılamadı/);
    assert.equal(((r2.govde['meas'] as Record<string, Record<string, unknown>>)['5'])?.['v'], 1, 'ölçü Arkon\'da kalır');
    assert.equal((await sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_olcum WHERE uretim_emri_id = $1 AND numune_id IS NULL', [r.emirId]))?.n, 1, 'değişmeyen ölçü yeniden gitmez');
    // Aleti sonradan kullanım dışı kalan ya da silinen, operatörün girmediği ölçü de yazılır; silinen aletin yeri boş kalır.
    await sahip.sorgu("UPDATE olcu_aleti SET kullanim_disi = true, kullanim_disi_nedeni = 'Deneme' WHERE id = $1", [alet]);
    const kalan = r2.govde['meas'] as Record<string, unknown>;
    const s3 = await sonuc(r2.surum, { ...kalan, 2: { v: 10.01, ok: true, who: 'qc', gid: `tmi-alet-${String(alet)}` } });
    assert.equal(s3.durum, 200, JSON.stringify(s3.govde));
    const s4 = await sonuc(s3.govde.surum, { ...kalan, 2: { v: 10.02, ok: true, who: 'qc', gid: 'tmi-alet-99999999' } });
    assert.equal(s4.durum, 200, JSON.stringify(s4.govde));
    assert.deepEqual((await izler('uretim_emri_id = $1 AND numune_id IS NULL', [r.emirId])).map((x) => (x as { a: number | null }).a), [alet, alet, null]);
    // 5682: bölünmüş işin partisinde yapılan ölçüm, paketinin parti numarasını taşır; bölünmemiş işte parti boştur.
    const parti2 = `${pkgId}-p2`;
    await sahip.sorgu("INSERT INTO arkon_belge (depo, kimlik, govde, surum, degistiren_id) SELECT 'pkgs', $2, govde || jsonb_build_object('id', $2::text), 1, degistiren_id FROM arkon_belge WHERE depo = 'pkgs' AND kimlik = $1", [pkgId, parti2]);
    const s5 = await istek(operator, 'POST', `/arkon/belgeler/results/${parti2}/yaz`, { taban: 0, govde: { id: parti2, no: 'E', meas: { 2: { v: 10.04, ok: true } }, pins: [] }, kaynak: 'y1' });
    assert.equal(s5.durum, 200, JSON.stringify(s5.govde));
    assert.deepEqual(await sahip.sorgu('SELECT deger::text, is_emri_id AS ie, parti FROM kalite_merkezi_olcum WHERE uretim_emri_id = $1 AND numune_id IS NULL AND (parti IS NOT NULL OR deger = 10.3) ORDER BY id', [r.emirId]),
      [{ deger: '10.3', ie: ie1, parti: null }, { deger: '10.04', ie: ie1, parti: 2 }]);
  });

  // 3701: kontrol planı taslakta Kalite Merkezi'nin tek balonlu resminden kendiliğinden kurulur; kişinin Kalite Merkezi'ni okuma yetkisi gerekmez.
  // Birden çok balonlu resimde seçim kişinindir, kaydedilmiş paket (kişi bilerek boşaltmış olsa da) yeniden doldurulmaz. Değerler uydurmadır.
  test('3701: taslak plan tek balonlu resimden yetkiden bağımsız dolar; birden çok resimde ve kaydedilmiş pakette dolmaz', async () => {
    const sahip = ortam!.sahip;
    const r = await rotaliEmirKur();
    const [ie1] = await isEmriIdleri(r.emirId);
    const pkgId = ieKimligi(ie1!);
    const resimKur = async (ad: string, balonlar: number) => {
      const icerik = Buffer.from(`%PDF-1.4\n% km3701-${ad}-${r.emirId}\n%%EOF\n`);
      const ozet = createHash('sha256').update(icerik).digest('hex');
      await sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, $2, 'pdf', $3) ON CONFLICT DO NOTHING", [ozet, icerik.length, yoneticiId]);
      const belge = (await sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ($1, 'teknik-resim', $2) RETURNING id", [ad, yoneticiId]))!.id;
      const id = (await sahip.tek<{ id: number }>(
        "INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, $4, $5, $5) RETURNING id",
        [r.kart, belge, ozet, ad, yoneticiId]))!.id;
      for (let no = 1; no <= balonlar; no += 1) {
        await sahip.sorgu('INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, kritik, guncelleyen_id) VALUES ($1, $2, $3, $4, $5, $6, $7)', [id, no, 'Ø10', '9.95', '10.05', no === 2, yoneticiId]);
      }
      return id;
    };
    // Resim yok: dokunulmaz.
    assert.deepEqual((await paketler()).get(pkgId)!.govde['plan'], []);
    // Balonsuz resim aday değildir.
    await resimKur('Balonsuz', 0);
    assert.deepEqual((await paketler()).get(pkgId)!.govde['plan'], []);
    const resim = await resimKur('Tek', 2);
    // Kalite Merkezi'ni okuyamayan operatör de dolu taslağı görür.
    const dolu = (await paketler(operator)).get(pkgId)!.govde;
    const plan = dolu['plan'] as Record<string, unknown>[];
    assert.equal(plan.length, 2);
    assert.deepEqual(plan.map((k) => [k['id'], k['nom'], k['min'], k['max'], k['crit'], k['gauge']]), [[1, 'Ø10', 9.95, 10.05, false, false], [2, 'Ø10', 9.95, 10.05, true, false]]);
    assert.equal(typeof plan[0]!['kmBalon'], 'number');
    assert.equal((dolu['kmResim'] as { id: number }).id, resim);
    const kaynak = (dolu['otoKaynak'] as { plan: { kaynak: string; etiket: string } }).plan;
    assert.equal(kaynak.kaynak, 'km');
    assert.match(kaynak.etiket, /^Kendiliğinden alındı · Tek · 2 balon/);
    assert.deepEqual((await paketler()).get(pkgId)!.govde, dolu, 'okuma yazmaz; içerik her okumada aynıdır');
    // İkinci balonlu resim: seçim kişinindir, plan kendiliğinden gelmez.
    const ikinci = await resimKur('Ikinci', 1);
    const sec = (await paketler()).get(pkgId)!.govde;
    assert.deepEqual([sec['plan'], sec['kmResim']], [[], undefined]);
    // Kaydedilmiş paket yeniden doldurulmaz (kişi bilerek boşaltmış olabilir).
    await sahip.sorgu('UPDATE kalite_merkezi_resim SET aktif = false WHERE id = $1', [ikinci]);
    const yeniden = (await paketler()).get(pkgId)!.govde;
    assert.equal((yeniden['kmResim'] as { id: number }).id, resim);
    assert.equal((await paketYaz(pkgId, null, { ...yeniden, plan: [], kmResim: null, otoKaynak: { plan: { kaynak: 'el' } } })).durum, 200);
    const kayitli = (await paketler()).get(pkgId)!.govde;
    assert.deepEqual([kayitli['plan'], kayitli['kmResim'] ?? null], [[], null]);
  });

  // 2131-2 a: periyodik numune RED olunca NCR açılır ve sonraki sağlam, kalite onay verene kadar karar bekler; sonraki periyodik karar
  // bekleyeni kapatır (onayda sağlama). Karar Arkon'dan da Kalite Merkezi'nden de verilebilir.
  test('2131-2 a: periyodik numune reddi NCR açar, sonraki sağlam karar bekler; Kalite Merkezi onayı bekleyeni sağlama geçirir; ilk parça kapısı yokken de', async () => {
    const sahip = ortam!.sahip;
    const r = await rotaliEmirKur({ ilkParcasizOp: 10 });
    const [ie1] = await isEmriIdleri(r.emirId);
    const icerik = Buffer.from(`%PDF-1.4\n% km-p-${r.emirId}\n%%EOF\n`);
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, $2, 'pdf', $3)", [ozet, icerik.length, yoneticiId]);
    const belge = (await sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('KM resmi', 'teknik-resim', $1) RETURNING id", [yoneticiId]))!.id;
    const resim = (await sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, 'KM resmi', $4, $4) RETURNING id",
      [r.kart, belge, ozet, yoneticiId]))!.id;
    const olcu = (await sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, 1, 'Ø10', '9.95', '10.05', $2) RETURNING id", [resim, yoneticiId]))!.id;
    const pkgId = ieKimligi(ie1!);
    const taslak = (await paketler()).get(pkgId)!.govde;
    // Rotada ilk parçası yok, ölçüler periyodik: ilk parça kapısı ve kilidi yok; yalnız periyodik ret kapısı denenir.
    assert.equal((await paketYaz(pkgId, null, { ...taslak, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1, freq: 'Her 10 parça', kmBalon: olcu, min: 9.95, max: 10.05 }], rules: {} })).durum, 200);
    const bekleyen = async () => (await kararSayaclari(vt(), [r.emirId])).get(r.emirId)?.kararBekliyor ?? 0;
    const yaz = async (tur: string, satir: Record<string, unknown>) => {
      const c = await ekle(operator, tur, { ...satir, machine: r.ilk });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal((await yansima(String(satir['cid'])))?.sonuc, 'yazildi', JSON.stringify(await yansima(String(satir['cid']))));
    };
    const istegiYaz = (kimlik: string, taban: number, govde: Record<string, unknown>) =>
      istek<{ surum: number }>(kimlik.startsWith('op:') ? operator : yonetici, 'POST', `/arkon/belgeler/requests/${kimlik.replace('op:', '')}/yaz`, { taban, govde, kaynak: 'y1' });
    const istegiOku = async (kimlik: string) => (await istek<{ belge: { surum: number; govde: Record<string, unknown> } }>(yonetici, 'GET', `/arkon/belgeler/requests/${kimlik}`)).govde.belge!;
    const numuneAc = async (kimlik: string, deger: string): Promise<number> => {
      const g = { id: kimlik, pkgId, no: 'E', machine: r.ilk, at: Date.now(), reason: 'Her 10 parça', items: [1], cnt: 10, status: 'waiting', results: {} };
      assert.equal((await istegiYaz(`op:${kimlik}`, 0, g)).durum, 200);
      assert.equal((await istek(operator, 'POST', `/arkon/numuneler/${kimlik}/olcum`, { olcumler: [{ balonId: olcu, deger }], kaynak: 'y1' })).durum, 200);
      return (await istegiOku(kimlik)).govde['kmNumune'] as number;
    };

    await yaz('events', ieOlay(ie1!, 'running'));
    await yaz('counts', ieSayim(ie1!, 'good', 5));
    assert.equal(await bekleyen(), 0, 'ilk parça kapısı yok, periyodik ret yok');

    // Arkon'dan ret: Kalite Merkezi kararı ve NCR aynı işlemde; sonraki sağlamın tamamı karar bekler.
    const k1 = `rq-p1-${r.emirId}`;
    const n1 = await numuneAc(k1, '10.2');
    const b1 = await istegiOku(k1);
    const ret = await istegiYaz(k1, b1.surum, { ...b1.govde, status: 'rejected', note: 'Çap büyük' });
    assert.equal(ret.durum, 200, JSON.stringify(ret.govde));
    const ncr = await sahip.tek<{ govde: Record<string, unknown> }>("SELECT govde FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [`ncr-numune-${n1}`]);
    assert.equal(ncr?.govde['durum'], 'Açık', 'ret NCR açar');
    assert.equal(await bekleyen(), 0, 'retten önceki sayım beklemez');
    await yaz('counts', ieSayim(ie1!, 'good', 3));
    assert.equal(await bekleyen(), 3, 'retten sonraki sağlam karar bekler');

    // Sonraki periyodik numunenin Kalite Merkezi onayı aynalanınca bekleyen sağlama geçer, kapı kapanır.
    const k2 = `rq-p2-${r.emirId}`;
    const n2 = await numuneAc(k2, '10.01');
    await yaz('counts', ieSayim(ie1!, 'good', 2));
    assert.equal(await bekleyen(), 5);
    assert.equal((await istek(yonetici, 'POST', `/kalite-merkezi/studyo/numuneler/${n2}/karar`, { karar: 'onay' })).durum, 200);
    await yaz('counts', ieSayim(ie1!, 'good', 1));
    assert.equal(await bekleyen(), 5, 'Kalite Merkezi onayı kapıyı kapatır; bekleyen aynada kapanır');
    const ayna = isler.find((i) => i.ad === 'arkon-km-karar-aynasi');
    if (ayna === undefined) throw new Error('iş yok');
    await isiBirKezCalistir(vt(), ayna);
    assert.equal((await istegiOku(k2)).govde['status'], 'approved');
    assert.equal(await bekleyen(), 0, 'onay bekleyeni sağlama geçirir');
    await isiBirKezCalistir(vt(), ayna);
    await yaz('counts', ieSayim(ie1!, 'good', 1));
    assert.equal(await bekleyen(), 0);
  });

  // 4901: adımın iki kapısı ayrıdır. Periyodik onay ilk parça bekleyenini, ilk parça onayı periyodik reddin bekleyenini kapatmaz.
  test('4901: ilk parça ve periyodik ret kapıları birbirinin bekleyenini kapatmaz; liste neyi beklediğini söyler', async () => {
    const sahip = ortam!.sahip;
    const r = await rotaliEmirKur();
    const [ie1] = await isEmriIdleri(r.emirId);
    const ozet = createHash('sha256').update(`km-iki-kapi-${r.emirId}`).digest('hex');
    await sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 10, 'pdf', $2)", [ozet, yoneticiId]);
    const belge = (await sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('KM resmi', 'teknik-resim', $1) RETURNING id", [yoneticiId]))!.id;
    const resim = (await sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, 'KM resmi', $4, $4) RETURNING id",
      [r.kart, belge, ozet, yoneticiId]))!.id;
    const olcu = (await sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, 1, 'Ø10', '9.95', '10.05', $2) RETURNING id", [resim, yoneticiId]))!.id;
    const pkgId = ieKimligi(ie1!);
    const taslak = (await paketler()).get(pkgId)!.govde;
    assert.equal((await paketYaz(pkgId, null, { ...taslak, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }, { id: 2, freq: 'Her 10 parça', kmBalon: olcu, min: 9.95, max: 10.05 }] })).durum, 200);
    const bekleyen = async () => (await kararSayaclari(vt(), [r.emirId])).get(r.emirId)?.kararBekliyor ?? 0;
    const say = async (adet: number) => assert.equal((await ekle(operator, 'counts', { ...ieSayim(ie1!, 'good', adet), machine: r.ilk })).durum, 200);
    const oku = async (kimlik: string) => (await istek<{ belge: { surum: number; govde: Record<string, unknown> } }>(yonetici, 'GET', `/arkon/belgeler/requests/${kimlik}`)).govde.belge;
    const yaz = async (kimlik: string, status: 'approved' | 'rejected') => {
      const b = await oku(kimlik);
      const c = await istek(yonetici, 'POST', `/arkon/belgeler/requests/${kimlik}/yaz`, { taban: b.surum, govde: { ...b.govde, status, note: 'Deneme notu' }, kaynak: 'y1' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return (await oku(kimlik)).govde['kmUyari'];
    };
    const periyodik = async (ad: string, deger: string) => {
      const kimlik = `rq-${ad}-${r.emirId}`;
      const g = { id: kimlik, pkgId, no: 'E', machine: r.ilk, at: Date.now(), reason: 'Her 10 parça', items: [2], cnt: 10, status: 'waiting', results: {} };
      assert.equal((await istek(operator, 'POST', `/arkon/belgeler/requests/${kimlik}/yaz`, { taban: 0, govde: g, kaynak: 'y1' })).durum, 200);
      assert.equal((await istek(operator, 'POST', `/arkon/numuneler/${kimlik}/olcum`, { olcumler: [{ balonId: olcu, deger }], kaynak: 'y1' })).durum, 200);
      return kimlik;
    };
    const bekledigi = async () => (await istek<{ emirler: { uretimEmriId: number; bekledigi?: string }[] }>(yonetici, 'GET', '/kalite-merkezi/ilk-parca/bekleyenler')).govde
      .emirler.find((e) => e.uretimEmriId === r.emirId)?.bekledigi;
    const ilkParca = () => istek<{ adet: number; uyari?: string }>(yonetici, 'POST', `/kalite-merkezi/ilk-parca/${r.emirId}/karar`, { karar: 'onay', isEmriId: ie1, gerekce: 'Deneme gerekçesi' });

    assert.equal((await ekle(operator, 'events', { ...ieOlay(ie1!, 'running'), machine: r.ilk })).durum, 200);
    await say(4);
    assert.deepEqual([await bekleyen(), await bekledigi()], [4, 'ilk_parca']);

    // İlk parça onaysızken periyodik ret (o anki bekleyeni redde geçirir), sonra periyodik onay: yeni bekleyen ilk parça kararınındır.
    await yaz(await periyodik('a1', '10.2'), 'rejected');
    assert.equal(await bekleyen(), 4, 'ilk periyodik ret kapıyı açar, bekleyeni kapatmaz');
    await say(3);
    const uyari = await yaz(await periyodik('a2', '10.0'), 'approved');
    assert.match(String(uyari), /ilk parça/i, 'kaliteci neyin beklendiğini görür');
    assert.equal(await bekleyen(), 7, 'periyodik onay ilk parça bekleyenini kapatmaz');

    // İki kapı birden açıkken ilk parça onayı yazılır ama parçayı periyodik karar açar.
    await yaz(await periyodik('a3', '10.2'), 'rejected');
    const ilk = await ilkParca();
    assert.deepEqual([ilk.durum, ilk.govde.adet], [200, 0], JSON.stringify(ilk.govde));
    assert.match(ilk.govde.uyari ?? '', /periyodik numune kararına kadar bekler/);
    assert.deepEqual([await bekleyen(), await bekledigi()], [7, 'periyodik']);
    const ikinci = await ilkParca();
    assert.equal(ikinci.durum, 409, JSON.stringify(ikinci.govde));
    assert.equal(await bekleyen(), 7);
    // 5327: kararın stoka işlenemeyen kısmı (yoldaki parça) bu yolda da istekte görünür.
    const birak = kaliteKarariDinle(async () => ({ uyari: 'ORN stok uyarısı' }));
    try { assert.equal(await yaz(await periyodik('a4', '10.0'), 'approved'), 'ORN stok uyarısı'); } finally { birak(); }
    assert.deepEqual([await bekleyen(), await bekledigi()], [0, undefined], 'periyodik onay bekleyeni sağlama geçirir');
  });

  // 744 a: uçtan uca denemedeki hata: Op 20, Op 10'un onayıyla ölçümsüz üretiyordu. Kilit ve karar adım başınadır; rotada "yok" seçilen adım beklemez.
  test('744 a: Op 10 onaylı emirde Op 20 sağlamı kendi ilk parça kararını bekler; karar o adıma gider; rotada ilk parçası "yok" adımda kapı ve kilit yoktur', async () => {
    const r = await rotaliEmirKur();
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    const bekleyen = async () => (await kararSayaclari(vt(), [r.emirId])).get(r.emirId)?.kararBekliyor ?? 0;
    const yaz = async (makine: string, tur: string, satir: Record<string, unknown>) => {
      const c = await ekle(operator, tur, { ...satir, machine: makine });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal((await yansima(String(satir['cid'])))?.sonuc, 'yazildi', JSON.stringify(await yansima(String(satir['cid']))));
    };
    for (const id of [ie1!, ie2!]) {
      const t = (await paketler()).get(ieKimligi(id))!.govde;
      assert.equal((await paketYaz(ieKimligi(id), null, { ...t, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }] })).durum, 200);
    }
    await yaz(r.ilk, 'events', ieOlay(ie1!, 'running'));
    await yaz(r.ilk, 'counts', ieSayim(ie1!, 'good', 5));
    assert.equal(await bekleyen(), 5);
    const op10 = await istek<{ adet: number }>(yonetici, 'POST', `/kalite-merkezi/ilk-parca/${r.emirId}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay', isEmriId: ie1 });
    assert.equal(op10.govde.adet, 5, JSON.stringify(op10.govde));
    await yaz(r.ilk, 'counts', ieSayim(ie1!, 'good', 5));
    assert.equal(await bekleyen(), 0, 'onaylı adımın sağlamı beklemez');
    await yaz(r.ilk, 'events', ieOlay(ie1!, 'done'));
    await yaz(r.ikinci, 'events', ieOlay(ie2!, 'running'));
    await yaz(r.ikinci, 'counts', ieSayim(ie2!, 'good', 1));
    await yaz(r.ikinci, 'counts', ieSayim(ie2!, 'good', 3));
    assert.equal(await bekleyen(), 4, 'Op 20 Op 10\'un onayıyla sayılmaz');
    const kayit = await ortam!.sahip.tek<{ isEmriId: number | null }>(
      'SELECT is_emri_id AS "isEmriId" FROM kalite_merkezi_ilk_parca_karari WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1', [r.emirId]);
    assert.equal(kayit?.isEmriId, ie1, 'Op 10 kararı adımıyla yazıldı');
    const op20 = await istek<{ adet: number }>(yonetici, 'POST', `/kalite-merkezi/ilk-parca/${r.emirId}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay', isEmriId: ie2 });
    assert.equal(op20.govde.adet, 4, JSON.stringify(op20.govde));
    assert.equal(await bekleyen(), 0);

    // Rotada Op 10'un ilk parçası "yok": taslak ilk parça kuralını kapatır; ölçülü kayıtlı pakette de sağlam beklemez (Arkon kapısı ve TMI kilidi yok).
    const y = await rotaliEmirKur({ ilkParcasizOp: 10 });
    const [y1, y2] = await isEmriIdleri(y.emirId);
    const liste = await paketler();
    assert.deepEqual(liste.get(ieKimligi(y1!))!.govde['rules'], { q: { firstPiece: false } });
    assert.deepEqual(liste.get(ieKimligi(y2!))!.govde['rules'], { q: { firstPiece: true } });
    const t1 = liste.get(ieKimligi(y1!))!.govde;
    assert.equal((await paketYaz(ieKimligi(y1!), null, { ...t1, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }], rules: {} })).durum, 200);
    await yaz(y.ilk, 'events', ieOlay(y1!, 'running'));
    await yaz(y.ilk, 'counts', ieSayim(y1!, 'good', 1));
    await yaz(y.ilk, 'counts', ieSayim(y1!, 'good', 6));
    assert.equal((await kararSayaclari(vt(), [y.emirId])).get(y.emirId)?.kararBekliyor ?? 0, 0);
    assert.deepEqual(await ortam!.sahip.sorgu<{ tur: string; adet: number }>(
      "SELECT tur, sum(adet)::int AS adet FROM uretim_sayimi WHERE emir_id = $1 GROUP BY tur ORDER BY tur", [y.emirId]), [{ tur: 'saglam', adet: 7 }]);
  });

  test('3689-2: ilk parça önce Kalite Merkezi planından; kuralsız plan rotayı kapatır, plansız ya da kapısız opta rota geçerli; paketin kuralı kaynaktan başka değere çekilemez', async () => {
    const r = await rotaliEmirKur();
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    await ortam!.sahip.sorgu("INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id) VALUES ($1, 10, '[]'::jsonb, $2)", [r.kart, yoneticiId]);
    // R1 geçiş: kapılı ilk parça taşımayan plan rotadaki seçimi kapatmaz.
    await ortam!.sahip.sorgu(
      `INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id) VALUES ($1, 20, '[{"kimlik":"h","ne":"her","n":50,"kim":["operator"],"balonlar":"kritik"}]'::jsonb, $2)`,
      [r.kart, yoneticiId]);
    const liste = await paketler();
    assert.deepEqual(liste.get(ieKimligi(ie1!))!.govde['rules'], { q: { firstPiece: false } }, 'kuralsız plan: ilk parça yok (rota her kurulumda dese de)');
    assert.deepEqual(liste.get(ieKimligi(ie2!))!.govde['rules'], { q: { firstPiece: true } }, 'kapısız plan: rota seçimi geçerli');
    const t2 = liste.get(ieKimligi(ie2!))!.govde;
    const y2 = await paketYaz(ieKimligi(ie2!), null, { ...t2, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }] });
    assert.equal(y2.durum, 200, JSON.stringify(y2.govde));
    const kapat = await paketYaz(ieKimligi(ie2!), y2.govde.surum ?? null, { ...t2, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }], rules: { q: { firstPiece: false } } });
    assert.equal(kapat.durum, 403, 'kaynak açıkken paket kapatılamaz: ' + JSON.stringify(kapat.govde));
    const t1 = liste.get(ieKimligi(ie1!))!.govde;
    const zorla = await paketYaz(ieKimligi(ie1!), null, { ...t1, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }], rules: { q: { firstPiece: true } } });
    assert.equal(zorla.durum, 403, JSON.stringify(zorla.govde));
    assert.equal((await paketYaz(ieKimligi(ie1!), null, { ...t1, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }] })).durum, 200);
    const c1 = await ekle(operator, 'events', { ...ieOlay(ie1!, 'running'), machine: r.ilk });
    assert.equal(c1.durum, 200, JSON.stringify(c1.govde));
    for (const adet of [1, 4]) assert.equal((await ekle(operator, 'counts', { ...ieSayim(ie1!, 'good', adet), machine: r.ilk })).durum, 200);
    assert.equal((await kararSayaclari(vt(), [r.emirId])).get(r.emirId)?.kararBekliyor ?? 0, 0, 'planda ilk parça yok: sayım kilitlenmez');
  });

  // 3718 a: yoldaki numuneyi yalnız kalite rolü teslim alır; damgayı (saat, kişi, yol) sunucu basar, `teslimAl` kayda girmez, istemcinin
  // uydurduğu damga yok sayılır. Kalite istasyonu olmayan istek teslim alınamaz (608 b).
  test('3718 a: numune teslim alma uçtan: operatöre 403 ve yazım yok, kaliteye damga; sahte damga yok sayılır, istasyonsuz istek 400', async () => {
    const r = await rotaliEmirKur();
    await ortam!.sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [r.ikinciId]);
    const [ie1] = await isEmriIdleri(r.emirId);
    const kimlik = `nt-${r.emirId}`;
    const belge = async (k = kimlik) => (await vt().tek<{ govde: Record<string, unknown>; surum: number }>(
      "SELECT govde, surum::float8 AS surum FROM arkon_belge WHERE depo = 'requests' AND kimlik = $1", [k]))!;
    const govde = { id: kimlik, pkgId: ieKimligi(ie1!), machine: r.ilk, status: 'waiting', items: [1], results: {} };
    const ilk = await istek<{ surum: number }>(operator, 'POST', `/arkon/belgeler/requests/${kimlik}/yaz`, {
      taban: 0, govde: { ...govde, numuneTeslimAlindi: { at: 1, kisi: 'SAHTE', yol: 'dugme' } }, kaynak: 'nt',
    });
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    const acilis = await belge();
    assert.equal(acilis.govde['kaliteIstasyonu'], r.ikinci);
    assert.equal('numuneTeslimAlindi' in acilis.govde, false, 'istemcinin damgası yok sayılır');

    const red = await istek(operator, 'POST', `/arkon/belgeler/requests/${kimlik}/yaz`, { taban: acilis.surum, govde: { ...acilis.govde, teslimAl: 'okutma' }, kaynak: 'nt' });
    assert.equal(red.durum, 403, JSON.stringify(red.govde));
    const sonra = await belge();
    assert.equal(sonra.surum, acilis.surum, 'reddedilen yazım kayıt değiştirmez');
    assert.equal('numuneTeslimAlindi' in sonra.govde, false);

    const once = Date.now();
    const al = await istek<{ surum: number }>(yonetici, 'POST', `/arkon/belgeler/requests/${kimlik}/yaz`, { taban: acilis.surum, govde: { ...acilis.govde, teslimAl: 'okutma' }, kaynak: 'nt' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const alindi = await belge();
    const damga = alindi.govde['numuneTeslimAlindi'] as { at: number; kisi: string; yol: string };
    assert.equal(damga.yol, 'okutma');
    assert.ok(damga.at >= once && damga.at <= Date.now(), 'saat sunucudan');
    assert.ok(typeof damga.kisi === 'string' && damga.kisi !== '' && damga.kisi !== 'SAHTE', 'kişi oturumdan');
    assert.equal('teslimAl' in alindi.govde, false, 'teslimAl kayda girmez');

    const ikinci = await istek(yonetici, 'POST', `/arkon/belgeler/requests/${kimlik}/yaz`, {
      taban: alindi.surum, govde: { ...alindi.govde, teslimAl: 'dugme', numuneTeslimAlindi: { at: 2, kisi: 'SAHTE', yol: 'dugme' } }, kaynak: 'nt',
    });
    assert.equal(ikinci.durum, 200, JSON.stringify(ikinci.govde));
    assert.deepEqual((await belge()).govde['numuneTeslimAlindi'], damga, 'ikinci teslim ve sahte damga ilk damgayı değiştirmez');

    // İstasyonsuz istek (kalite istasyonu olmayan iş): teslim adımı yok, 400.
    const yalin = `nt-yalin-${r.emirId}`;
    const y = await istek(operator, 'POST', `/arkon/belgeler/requests/${yalin}/yaz`, { taban: 0, govde: { id: yalin, pkgId: 'yerel-1', machine: r.ilk, status: 'waiting', items: [1], results: {} }, kaynak: 'nt' });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    const yb = await belge(yalin);
    assert.equal(yb.govde['kaliteIstasyonu'], undefined);
    const y400 = await istek(yonetici, 'POST', `/arkon/belgeler/requests/${yalin}/yaz`, { taban: yb.surum, govde: { ...yb.govde, teslimAl: 'dugme' }, kaynak: 'nt' });
    assert.equal(y400.durum, 400, JSON.stringify(y400.govde));
  });

  // 564 1 b, 6 a, 600 a: numune emrin sonraki kalite istasyonuna gider (istek o istasyonla işaretlenir); kalite istasyonu terminalindeki lot
  // Kabul/Red'i Kalite Merkezi'nin lot kaydıdır. Karar AQL planı ve bulunan sayılardan çıkar; tutmayan istek yazılmaz, kayıt da kalmaz.
  test('564 1 b, 6 a, 600 a: numune kalite istasyonuna işaretlenir; lot kararı Kalite Merkezi lot kaydıdır, rol, eksik, tutmayan ve verilmiş karar reddedilir', async () => {
    const r = await rotaliEmirKur();
    await ortam!.sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [r.ikinciId]);
    const [ie1, ie2] = await isEmriIdleri(r.emirId);
    const numune = await istek(operator, 'POST', `/arkon/belgeler/requests/nk-${r.emirId}/yaz`, {
      taban: 0, govde: { id: `nk-${r.emirId}`, pkgId: ieKimligi(ie1!), machine: r.ilk, status: 'waiting', items: [1], results: {}, kaliteIstasyonu: 'SAHTE' }, kaynak: 'nk',
    });
    assert.equal(numune.durum, 200, JSON.stringify(numune.govde));
    const istekBelgesi = await vt().tek<{ govde: Record<string, unknown> }>("SELECT govde FROM arkon_belge WHERE depo = 'requests' AND kimlik = $1", [`nk-${r.emirId}`]);
    assert.equal(istekBelgesi?.govde['kaliteIstasyonu'], r.ikinci);

    const kimlik = ieKimligi(ie2!);
    const taslak = (await paketler()).get(kimlik)!.govde;
    const yayin = await paketYaz(kimlik, null, { ...taslak, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }] });
    assert.equal(yayin.durum, 200, JSON.stringify(yayin.govde));
    const lotlar = async () => (await ortam!.sahip.sorgu<{ govde: Record<string, unknown> }>("SELECT govde FROM kalite_merkezi_belge WHERE koleksiyon = 'lot'"))
      .filter((l) => l.govde['uretimEmriId'] === r.emirId || String(l.govde['kaynakAnahtari'] ?? '').startsWith(kimlik));
    let surum = 0;
    const sonucYaz = async (lotKarari: Record<string, unknown>, cerez = yonetici) => {
      const c = await istek<{ surum: number }>(cerez, 'POST', `/arkon/belgeler/results/${kimlik}/yaz`, { taban: surum, govde: { id: kimlik, meas: {}, pins: [], lotKarari }, kaynak: 'lk' });
      if (c.durum === 200) surum = c.govde.surum;
      return c;
    };
    const kabul = { karar: 'kabul', bulunan: { Kritik: 0, Majör: 0, Minör: 0 }, at: 1 };
    assert.equal((await sonucYaz(kabul, operator)).durum, 403, 'operatör lot kararı veremez');
    assert.equal((await sonucYaz({ ...kabul, karar: 'ret', bulunan: { Majör: 2 } })).durum, 400, 'Red gerekçe ister');
    const tutmayan = await sonucYaz({ ...kabul, bulunan: { Kritik: 0, Majör: 3, Minör: 0 } });
    assert.equal(tutmayan.durum, 400, JSON.stringify(tutmayan.govde));
    assert.match(JSON.stringify(tutmayan.govde), /AQL planına göre başka karar/);
    assert.equal((await lotlar()).length, 0, 'tutmayan istekte Kalite Merkezi kaydı da kalmaz');
    const verildi = await sonucYaz(kabul);
    assert.equal(verildi.durum, 200, JSON.stringify(verildi.govde));
    const sonuc = await vt().tek<{ govde: { lotKarari: { kayit: { no: string; karar: string } } } }>("SELECT govde FROM arkon_belge WHERE depo = 'results' AND kimlik = $1", [kimlik]);
    assert.equal(sonuc?.govde.lotKarari.kayit.karar, 'Kabul');
    const kayitlar = await lotlar();
    assert.equal(kayitlar.length, 1);
    assert.deepEqual([kayitlar[0]!.govde['no'], kayitlar[0]!.govde['karar']], [sonuc?.govde.lotKarari.kayit.no, 'Kabul']);
    const degistir = await sonucYaz({ ...kabul, karar: 'ret', bulunan: { Majör: 2 }, not: 'çapak', at: 2 });
    assert.equal(degistir.durum, 403, 'verilmiş karar Arkon\'da değişmez');
    assert.equal((await sonucYaz(sonuc!.govde.lotKarari as unknown as Record<string, unknown>)).durum, 200, 'aynı kararın yeniden yazılması');
    assert.equal((await lotlar()).length, 1);
    // Red: kusurlu sayısı ve gerekçeyle Kalite Merkezi Ret kaydı; stokta izlenmeyen parçada redde geçen yoktur ("0"), uydurulmaz.
    const r2 = await rotaliEmirKur({ kart: r.kart });
    await ortam!.sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [r2.ikinciId]);
    const k2 = ieKimligi((await isEmriIdleri(r2.emirId))[1]!);
    assert.equal((await paketYaz(k2, null, { ...(await paketler()).get(k2)!.govde, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }] })).durum, 200);
    const red = await istek(yonetici, 'POST', `/arkon/belgeler/results/${k2}/yaz`, {
      taban: 0, govde: { id: k2, meas: {}, pins: [], lotKarari: { karar: 'ret', bulunan: { Kritik: 0, Majör: 3, Minör: null }, not: 'çapak', at: 3 } }, kaynak: 'lk',
    });
    assert.equal(red.durum, 200, JSON.stringify(red.govde));
    const redSonucu = await vt().tek<{ govde: { lotKarari: { kayit: Record<string, unknown> } } }>("SELECT govde FROM arkon_belge WHERE depo = 'results' AND kimlik = $1", [k2]);
    assert.deepEqual([redSonucu?.govde.lotKarari.kayit['karar'], redSonucu?.govde.lotKarari.kayit['redde']], ['Ret', '0']);
  });

  // 4823: terminalden verilen ret, istasyonda duran girdiyi redde geçirir; damga gerçek adettir. Bölünmüş işte her parça kendi lotudur: girdiden
  // aranan, o parçanın terminalde sayılmamış kalanıdır.
  test('4823: terminaldeki lot reddi istasyondaki parçayı redde geçirir; tekrar gönderim ikinci hareket yazmaz; bölünmüş işte yalnız o parçanın lotu', async () => {
    const kur = async () => {
      const r = await rotaliEmirKur({ girdi: true });
      const ie2 = (await isEmriIdleri(r.emirId))[1]!;
      await ortam!.sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [r.ikinciId]);
      // Emrin girdi kartı ürün kartından hemen sonra açılır.
      const hm = (await ortam!.sahip.tek<{ no: number }>("SELECT min(no)::int AS no FROM malzeme_katalog_karti WHERE tur = 'hammadde' AND no > $1", [r.kart]))!.no;
      const konum = (await ortam!.sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [r.ikinciId])
        ?? await ortam!.sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [r.ikinciId]))!.id;
      const parti = (await ortam!.sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id) VALUES ($1, $2, $3, $4) RETURNING id', [hm, `ORN-4823-${r.emirId}`, r.emirId, yoneticiId]))!.id;
      await ortam!.sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) VALUES ($1, $2, $3, 20, now())", [hm, konum, parti]);
      return { r, ie2, hm };
    };
    const stok = async (hm: number) => (await ortam!.sahip.sorgu<{ s: string }>("SELECT kalite_durumu || '=' || miktar::float AS s FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NOT NULL AND miktar <> 0 ORDER BY 1", [hm])).map((x) => x.s).join(' ');
    const reddet = async (kimlik: string) => {
      const lotKarari = { karar: 'ret', bulunan: { Kritik: 0, Majör: 5, Minör: null }, not: 'çapak', at: 3 };
      for (let n = 0; n < 2; n += 1) {
        const c = await istek(yonetici, 'POST', `/arkon/belgeler/results/${kimlik}/yaz`, { taban: null, govde: { id: kimlik, meas: {}, pins: [], lotKarari }, kaynak: 'lk' });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
      }
      return (await vt().tek<{ redde: string }>("SELECT govde->'lotKarari'->'kayit'->>'redde' AS redde FROM arkon_belge WHERE depo = 'results' AND kimlik = $1", [kimlik]))?.redde;
    };
    const butun = await kur();
    await yayinla(ieKimligi(butun.ie2));
    assert.equal(await reddet(ieKimligi(butun.ie2)), '20');
    assert.equal(await stok(butun.hm), 'red=20');

    const b = await kur();
    const m = (await makinesi(b.ie2)).id;
    await ortam!.sahip.sorgu(
      `INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES
       ($1, 1, 12, $2, now() + interval '40 minutes', now() + interval '50 minutes'), ($1, 2, 8, $2, now() + interval '50 minutes', now() + interval '60 minutes')`, [b.ie2, m]);
    const [p1, p2] = [`${ieKimligi(b.ie2)}-p1`, `${ieKimligi(b.ie2)}-p2`];
    await yayinla(p1, p2);
    assert.equal((await ekle(operator, 'counts', { cid: cid(), pkgId: p1, kind: 'good', delta: 4, machine: b.r.ikinci })).durum, 200);
    assert.equal((await ekle(operator, 'counts', { cid: cid(), pkgId: p1, kind: 'scrap', delta: 2, reason: hurdaKodu, machine: b.r.ikinci })).durum, 200);
    assert.equal(await reddet(p2), '8');
    assert.equal(await stok(b.hm), 'red=8 serbest=12');
    assert.equal(await reddet(p1), '6', "12 parçanın 4'ü sağlam, 2'si hurda sayılmıştı");
    assert.equal(await stok(b.hm), 'red=14 serbest=6');

    // Yayından sonra emrin adedi düşerse ret, terminalin gösterdiği bugünkü hedef kadardır.
    const d = await kur();
    await yayinla(ieKimligi(d.ie2));
    await ortam!.sahip.sorgu('UPDATE uretim_emri SET adet = 15 WHERE id = $1', [d.r.emirId]);
    assert.equal(await reddet(ieKimligi(d.ie2)), '15');
    assert.equal(await stok(d.hm), 'red=15 serbest=5');

    // Birinci parçadan 4'ü hatalı ayrılır: o lotta 8 kalır. Plan payı düşmediğinden eksiltilmeseydi ikinci lotun parçası redde geçerdi.
    const h = await kur();
    const [ilkAdim] = await isEmriIdleri(h.r.emirId);
    await yayinla(ieKimligi(ilkAdim!));
    await terminaldenYaz(ieKimligi(ilkAdim!), h.r.ilk, 'events', { state: 'running' });
    await terminaldenYaz(ieKimligi(ilkAdim!), h.r.ilk, 'counts', { kind: 'good', delta: 20 });
    await ilkParcaOnay(h.r.emirId);
    await terminaldenYaz(ieKimligi(ilkAdim!), h.r.ilk, 'events', { state: 'done' });
    const [m1, m2] = [(await makinesi(h.ie2)).id, (await ortam!.sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`YML${(sayac += 1)}`, 'Tezgah', h.r.ikinciId]))!.id];
    await ortam!.sahip.sorgu(
      `INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES
       ($1, 1, 12, $2, now() + interval '40 minutes', now() + interval '50 minutes'), ($1, 2, 8, $3, now() + interval '40 minutes', now() + interval '50 minutes')`, [h.ie2, m1, m2]);
    const [h1, h2] = [`${ieKimligi(h.ie2)}-p1`, `${ieKimligi(h.ie2)}-p2`];
    await yayinla(h1, h2);
    await terminaldenYaz(h1, h.r.ikinci, 'events', { state: 'running' });
    const ayrilan = await istek(yonetici, 'POST', `/uretim-emirleri/${h.r.emirId}/hatali`, { isEmriId: h.ie2, payNo: 1, hurdaNedeniKodu: hurdaKodu, adet: 4, aciklama: null });
    assert.equal(ayrilan.durum, 200, JSON.stringify(ayrilan.govde));
    assert.equal(await reddet(h1), '8');
    assert.equal(await stok(h.hm), 'red=8 serbest=12');
    assert.equal(await reddet(h2), '8');
    assert.equal(await stok(h.hm), 'red=16 serbest=4');
  });

  // 5293: istasyonda lotun bütün parçası yoksa ret sessiz kalmaz; kalanı kişi ayırır. Yeniden sunulan lotun parçası zaten reddedir.
  test('5293: lotun bir kısmı redde geçemezse kayda uyarı yazılır; hepsi geçerse, stokta izlenmeyen parçada ve ikinci rette yazılmaz', async () => {
    const reddet = async (stokta: number | null, { hareketli = false, oncekiAdimda = false } = {}): Promise<{ redde?: string; uyari?: string }> => {
      const r = await rotaliEmirKur({ girdi: true });
      const [ie1, ie2] = await isEmriIdleri(r.emirId) as [number, number];
      const sahip = ortam!.sahip;
      await sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [r.ikinciId]);
      const hm = (await sahip.tek<{ no: number }>("SELECT min(no)::int AS no FROM malzeme_katalog_karti WHERE tur = 'hammadde' AND no > $1", [r.kart]))!.no;
      const konum = (await sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [r.ikinciId])
        ?? await sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [r.ikinciId]))!.id;
      if (stokta !== null) {
        const parti = (await sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id) VALUES ($1, $2, $3, $4) RETURNING id', [hm, `ORN-5293-${r.emirId}`, r.emirId, yoneticiId]))!.id;
        await sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, now())", [hm, konum, parti, stokta]);
      }
      if (hareketli) {
        await sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, 1, now())", [hm, konum]);
        const c = await app.inject({
          method: 'POST', url: '/api/stok/cikis', payload: { malzemeId: hm, konumId: konum, miktar: '1', cikisNedeni: 'uretime_sarf', uretimEmriId: r.emirId }, headers: { cookie: yonetici, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
        });
        assert.equal(c.statusCode, 200, c.body);
      }
      if (oncekiAdimda) {
        await yayinla(ieKimligi(ie1));
        await terminaldenYaz(ieKimligi(ie1), r.ilk, 'events', { state: 'running' });
        await terminaldenYaz(ieKimligi(ie1), r.ilk, 'counts', { kind: 'good', delta: 18 });
        await terminaldenYaz(ieKimligi(ie1), r.ilk, 'counts', { kind: 'scrap', delta: 2, reason: hurdaKodu });
        await ilkParcaOnay(r.emirId);
      }
      const k = ieKimligi(ie2);
      await yayinla(k);
      const yaz = async (lotKarari: object) => {
        const c = await istek(yonetici, 'POST', `/arkon/belgeler/results/${k}/yaz`, { taban: (await istek<{ belge: { surum: number } | null }>(yonetici, 'GET', `/arkon/belgeler/results/${k}`)).govde.belge?.surum ?? null, govde: { id: k, meas: {}, pins: [], lotKarari }, kaynak: 'lk' });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        return (await vt().tek<{ k: { no: string; redde?: string; uyari?: string } }>("SELECT govde->'lotKarari'->'kayit' AS k FROM arkon_belge WHERE depo = 'results' AND kimlik = $1", [k]))!.k;
      };
      const ret = { karar: 'ret', bulunan: { Kritik: 0, Majör: 5, Minör: null }, not: 'çapak' };
      const ilk = await yaz({ ...ret, at: 3 });
      if (stokta === 20) assert.deepEqual(await yaz({ ...ret, at: 4, yeniden: ilk.no, N: 20 }).then((x) => [x.redde, x.uyari]), ['0', undefined], 'ikinci ret');
      return ilk;
    };
    const sonuc = async (...a: Parameters<typeof reddet>) => { const x = await reddet(...a); return [x.redde, x.uyari]; };
    assert.deepEqual(await sonuc(20), ['20', undefined]);
    assert.deepEqual(await sonuc(17), ['17', 'Lotun 20 parçasından 17 parça redde geçti; kalan parça istasyondaysa elle ayırın.']);
    assert.deepEqual(await sonuc(18, { oncekiAdimda: true }), ['18', 'Lotun 20 parçasından 18 parça redde geçti; kalan parça istasyondaysa elle ayırın.'], 'iki parça önceki adımda hurda');
    assert.deepEqual(await sonuc(null, { hareketli: true }), ['0', 'Lotun 20 parçasının hiçbiri redde geçmedi; istasyondaysa elle ayırın.']);
    assert.deepEqual(await sonuc(null), ['0', undefined]);
  });

  // Kalite istasyonundaki 20 adetlik lot (ya da bölünmüş iş): önceki adım bitmiş, paket yayında, iş başlamış, parça stokta serbest.
  // islenmis: kalite adımının girdisi önceki operasyondan geçmiş parçadır; verilmezse işlenmemiş malzeme.
  // satinAlinan: parça satın alma lotundadır (işin lotu yok) ve iki operasyon aynı istasyondadır.
  const kaliteLotuKur = async (paylar: readonly number[] = [], islenmis = false, ucuncuIlkte = false, satinAlinan = false) => {
    const sahip = ortam!.sahip;
    const r = await rotaliEmirKur({ girdi: true, ucuncuIlkte }), ilk = satinAlinan ? r.ikinci : r.ilk;
    const [ie1, ie2] = (await isEmriIdleri(r.emirId)) as unknown as [number, number];
    await sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [r.ikinciId]);
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET operasyon_tipi_id = (SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK') WHERE id = $1", [ie2]);
    const hm = (await sahip.tek<{ no: number }>("SELECT min(no)::int AS no FROM malzeme_katalog_karti WHERE tur = 'hammadde' AND no > $1", [r.kart]))!.no;
    const konum = (await sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [r.ikinciId])
      ?? await sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [r.ikinciId]))!.id;
    const parti = (await sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id) VALUES ($1, $2, $3, $4) RETURNING id', [hm, `ORN-4816-${r.emirId}`, satinAlinan ? null : r.emirId, yoneticiId]))!.id;
    await sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) VALUES ($1, $2, $3, 20, now())", [hm, konum, parti]);
    if (satinAlinan) {
      await sahip.sorgu('UPDATE uretim_emirleri_is_emri a SET istasyon_id = b.istasyon_id, makine_id = b.makine_id FROM uretim_emirleri_is_emri b WHERE a.id = $1 AND b.id = $2', [ie1, ie2]);
      await sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $1 WHERE id = $2', [r.ikinciId, r.emirId]);
    }
    await yayinla(ieKimligi(ie1));
    await terminaldenYaz(ieKimligi(ie1), ilk, 'events', { state: 'running' });
    await terminaldenYaz(ieKimligi(ie1), ilk, 'counts', { kind: 'good', delta: 20 });
    await ilkParcaOnay(r.emirId);
    await terminaldenYaz(ieKimligi(ie1), ilk, 'events', { state: 'done' });
    if (islenmis) await sahip.sorgu('UPDATE stok_bakiye SET statu_id = (SELECT max(statu_id) FROM stok_bakiye WHERE malzeme_id = $1) WHERE parti_id = $2', [hm, parti]);
    const kimlikler = paylar.length === 0 ? [ieKimligi(ie2)] : paylar.map((_, n) => `${ieKimligi(ie2)}-p${String(n + 1)}`);
    for (const [n, adet] of paylar.entries()) {
      const m = n === 0 ? (await makinesi(ie2)).id : (await sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`YML${(sayac += 1)}`, 'Tezgah', r.ikinciId]))!.id;
      await sahip.sorgu("INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES ($1, $2, $3, $4, now() + interval '40 minutes', now() + interval '50 minutes')", [ie2, n + 1, adet, m]);
    }
    await yayinla(...kimlikler);
    await terminaldenYaz(kimlikler[0]!, r.ikinci, 'events', { state: 'running' });
    const stok = async () => (await sahip.sorgu<{ s: string }>("SELECT kalite_durumu || '=' || miktar::float AS s FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE (b.malzeme_id = $1 OR ($2 AND p.uretim_emri_id = $3)) AND miktar <> 0 ORDER BY 1", [hm, islenmis, r.emirId])).map((x) => x.s).join(' ');
    const hatali = async (adet: number, payNo?: number) => {
      const c = await istek(yonetici, 'POST', `/uretim-emirleri/${r.emirId}/hatali`, { isEmriId: ie2, ...(payNo === undefined ? {} : { payNo }), hurdaNedeniKodu: hurdaKodu, adet, aciklama: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    return { r, kimlikler, stok, hatali };
  };

  // 4816: reddedilen lot ayıklanıp yeniden sunulur: karar yeni lot kaydıdır, adet sunucunundur, stok aynı işlemde döner.
  test('4816: reddedilen lot ayıklanınca yeniden karara girer; adet ve ret kaydı tutmazsa, yetkisiz ve kapalı adımda yazılmaz; kabulde kalan serbesttir', async () => {
    const sahip = ortam!.sahip;
    const kur = kaliteLotuKur;
    type Lk = { karar: string; yeniden?: string; kayit: { no: string; karar: string; redde?: string; adet?: number; serbest?: string } };
    const sunum = async (k: string) => ((await paketler()).get(k)!.govde['tmi'] as { yenidenSunum?: { onceki: string; N: number; aql: { n: number } | null } }).yenidenSunum;
    const belge = async (k: string) => (await vt().tek<{ govde: { lotKarari: Lk; oncekiLotKararlari?: Lk[] } }>("SELECT govde FROM arkon_belge WHERE depo = 'results' AND kimlik = $1", [k]))!.govde;
    const taban = async (k: string) => (await istek<{ belge: { surum: number } | null }>(yonetici, 'GET', `/arkon/belgeler/results/${k}`)).govde.belge?.surum ?? null;
    const yaz = async (k: string, lotKarari: object | undefined, cerez = yonetici, ek: object = {}) =>
      (await istek<{ mesaj?: string }>(cerez, 'POST', `/arkon/belgeler/results/${k}/yaz`, { taban: await taban(k), govde: { id: k, meas: {}, pins: [], ...(lotKarari === undefined ? {} : { lotKarari }), ...ek }, kaynak: 'lk' }));
    let an = 100;
    const kabul = (ek: object = {}) => ({ karar: 'kabul', bulunan: { Kritik: 0, Majör: 0, Minör: null }, at: (an += 1), ...ek });
    const ret = (ek: object = {}) => ({ karar: 'ret', bulunan: { Kritik: 0, Majör: 5, Minör: null }, not: 'çapak', at: (an += 1), ...ek });

    const { r, kimlikler: [k], stok, hatali } = await kaliteLotuKur() as { r: Awaited<ReturnType<typeof rotaliEmirKur>>; kimlikler: [string]; stok: () => Promise<string>; hatali: (adet: number) => Promise<void> };
    const lotlar = async () => (await sahip.sorgu<{ g: Record<string, unknown> }>("SELECT govde AS g FROM kalite_merkezi_belge WHERE koleksiyon = 'lot' AND govde->>'kaynakAnahtari' LIKE $1 ORDER BY govde->>'no'", [`${k}:%`])).map((x) => x.g);
    assert.equal(await sunum(k), undefined, 'ret yokken alan yok');
    assert.equal((await yaz(k, ret())).durum, 200);
    const ilk = (await belge(k)).lotKarari.kayit;
    assert.deepEqual([ilk.redde, ilk.adet, await stok()], ['20', 20, 'red=20']);
    assert.deepEqual(await sunum(k).then((s) => [s?.onceki, s?.N]), [ilk.no, 20]);
    await hatali(4);
    const s16 = (await sunum(k))!;
    assert.deepEqual([s16.N, s16.aql!.n], [16, 13]);

    // Hiçbiri kayıt, belge ya da stok yazmaz.
    const eskiN = await yaz(k, kabul({ yeniden: ilk.no, N: 20 }));
    assert.equal(eskiN.durum, 409);
    assert.match(eskiN.govde.mesaj ?? '', /Lottaki parça sayısı değişti/);
    assert.equal((await yaz(k, kabul({ yeniden: 'LOT-0', N: 16 }))).durum, 403, 'başka kayda verilen karar');
    assert.equal((await yaz(k, kabul())).durum, 403, 'yeniden sunum demeden ret değişmez');
    assert.equal((await yaz(k, kabul({ yeniden: ilk.no, N: 16 }), operator)).durum, 403);
    assert.equal((await yaz(k, kabul({ yeniden: ilk.no, N: 16, bulunan: { Kritik: 0, Majör: 5, Minör: null } }))).durum, 400, 'plan karar verir');
    await sahip.sorgu("CREATE FUNCTION test_4816() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'deneme'; END $$");
    await sahip.sorgu("CREATE TRIGGER test_4816 BEFORE INSERT ON stok_hareketi FOR EACH ROW WHEN (NEW.aciklama LIKE 'Lot reddi kalktı%') EXECUTE FUNCTION test_4816()");
    assert.equal((await yaz(k, kabul({ yeniden: ilk.no, N: 16 }))).durum, 500, 'stok yazılamadı');
    await sahip.sorgu('DROP FUNCTION test_4816() CASCADE');
    assert.deepEqual([(await lotlar()).length, (await belge(k)).lotKarari.kayit.no, await stok()], [1, ilk.no, 'red=20']);

    // Yine ret: yeni kayıt, stok değişmez; sonra kabul.
    assert.equal((await yaz(k, ret({ yeniden: ilk.no, N: 16 }))).durum, 200);
    const ikinci = (await belge(k)).lotKarari.kayit;
    assert.deepEqual([ikinci.karar, ikinci.redde, ikinci.adet, await stok()], ['Ret', '0', 16, 'red=20']);
    const son = kabul({ yeniden: ikinci.no, N: 16 });
    for (let n = 0; n < 2; n += 1) assert.equal((await yaz(k, son)).durum, 200, 'tekrar gönderim');
    const b = await belge(k);
    assert.deepEqual([b.lotKarari.kayit.karar, b.lotKarari.kayit.serbest, await stok()], ['Kabul', '16', 'red=4 serbest=16']);
    assert.deepEqual(b.oncekiLotKararlari?.map((x) => x.kayit.no), [ilk.no, ikinci.no]);
    assert.deepEqual((await lotlar()).map((l) => [l['karar'], l['N'], l['yenidenSunum'], l['not']]), [
      ['Ret', 20, false, 'çapak'],
      ['Ret', 16, true, `çapak Yeniden sunulan lot; önceki karar ${ilk.no} (Ret).`],
      ['Kabul', 16, true, `Yeniden sunulan lot; önceki karar ${ikinci.no} (Ret). Retten sonra kusurlu parça ayrılmadı.`],
    ]);
    assert.equal(await sunum(k), undefined);
    assert.equal((await yaz(k, kabul({ yeniden: b.lotKarari.kayit.no, N: 16 }))).durum, 403, 'kabul yeniden karara açılmaz');
    assert.equal((await yaz(k, undefined, yonetici, { oncekiLotKararlari: [] })).durum, 200);
    assert.deepEqual(await belge(k).then((x) => [x.lotKarari.kayit.no, x.oncekiLotKararlari?.length]), [b.lotKarari.kayit.no, 2], 'istemci önceki kararları silemez');
    await terminaldenYaz(k, r.ikinci, 'counts', { kind: 'good', delta: 16 });

    // 5572: kabul parçayı açık uygunsuzluk yüzünden kırmızı bıraktıysa lot, uygunsuzluk kapanınca aynı kabul edilen kayıttan yeniden karara girer.
    const kabulden = async (kk: string) => (await sunum(kk) as { onceki: string; N: number; kabulden?: { kalkacak: number; engel: string | null } } | undefined);
    const kayitSayisi = async (kk: string) => (await sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM kalite_merkezi_belge WHERE koleksiyon = 'lot' AND govde->>'kaynakAnahtari' LIKE $1", [`${kk}:%`]))!.n;
    const ncr = async (emirId: number, durum: string) => sahip.sorgu("INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('ncr', $1, $2::jsonb, $3) ON CONFLICT (koleksiyon, kimlik) DO UPDATE SET govde = EXCLUDED.govde",
      [`orn_5572_${emirId}`, JSON.stringify({ no: `ORN-U-${emirId}`, lot: `ORN-4816-${emirId}`, durum }), yoneticiId]);
    for (const [uyarisiz, islenmis] of [[false, false], [true, false], [false, true]] as const) {
      const t = await kur([], islenmis), tk = t.kimlikler[0]!;
      assert.equal((await yaz(tk, ret())).durum, 200);
      const ilkRet = (await belge(tk)).lotKarari.kayit.no;
      await ncr(t.r.emirId, 'Açık');
      assert.equal((await yaz(tk, kabul({ yeniden: ilkRet, N: 20 }))).durum, 200);
      const kab = (await belge(tk)).lotKarari.kayit as { no: string; serbest?: string; uyari?: string };
      assert.deepEqual([kab.serbest, await t.stok()], ['0', 'red=20']);
      assert.match(kab.uyari ?? '', /Uygunsuzluk kapanınca kararı yeniden verin/);
      if (uyarisiz) await sahip.sorgu("UPDATE arkon_belge SET govde = govde #- '{lotKarari,kayit,uyari}' WHERE depo = 'results' AND kimlik = $1", [tk]);
      // Terminal kabulle birlikte adedi sağlam yazar: işlenmemiş malzemenin kırmızısı kullanılmaz, önceki operasyonun parçası ürüne kırmızı geçer. İkisi de kalkmalıdır.
      if (!uyarisiz) await terminaldenYaz(tk, t.r.ikinci, 'counts', { kind: 'good', delta: 12 });
      if (islenmis) assert.equal(await t.stok(), 'red=12 red=8');
      const tutan = await kabulden(tk);
      assert.deepEqual([tutan?.onceki, tutan?.N, tutan?.kabulden?.kalkacak], [kab.no, 20, 0]);
      assert.match(tutan?.kabulden?.engel ?? '', /açık uygunsuzluk/);
      const erken = await yaz(tk, kabul({ yeniden: kab.no, N: 20 }));
      assert.deepEqual([erken.durum, erken.govde.mesaj], [409, tutan?.kabulden?.engel]);
      assert.equal(await kayitSayisi(tk), 2, 'duran karar kalite kaydı açmaz');
      await ncr(t.r.emirId, 'Kapalı');
      assert.deepEqual((await kabulden(tk))?.kabulden, { kalkacak: 20, engel: null });
      assert.equal((await yaz(tk, kabul({ yeniden: ilkRet, N: 20 }))).durum, 403, 'önceki ret kaydıyla açılmaz');
      assert.equal((await yaz(tk, kabul({ yeniden: kab.no, N: 20 }), operator)).durum, 403);
      assert.equal((await yaz(tk, kabul({ yeniden: kab.no, N: 19 }))).durum, 409);
      if (uyarisiz) {
        assert.equal((await yaz(tk, ret({ yeniden: kab.no, N: 20 }))).durum, 200, 'numune kötü çıktıysa ret');
        const r2 = await kabulden(tk);
        assert.deepEqual([r2?.kabulden, await t.stok()], [undefined, 'red=20']);
        assert.equal((await yaz(tk, kabul({ yeniden: r2!.onceki, N: 20 }))).durum, 200);
      } else {
        const iki = await Promise.all([yaz(tk, kabul({ yeniden: kab.no, N: 20 })), yaz(tk, kabul({ yeniden: kab.no, N: 20 }))]);
        assert.deepEqual(iki.map((x) => (x.govde as { sonuc?: string }).sonuc).sort(), ['cakisma', 'yazildi'], 'iki cihazdan tek kayıt');
        assert.equal(await kayitSayisi(tk), 3);
      }
      assert.deepEqual([(await belge(tk)).lotKarari.kayit.serbest, await t.stok(), await sunum(tk)], ['20', islenmis ? 'serbest=12 serbest=8' : 'serbest=20', undefined]);
      assert.equal((await yaz(tk, kabul({ yeniden: (await belge(tk)).lotKarari.kayit.no, N: 20 }))).durum, 403, 'kalkacak parça kalmadı');
    }

    // Z1: uygunsuzluk hiç yok; birinci payın kabulü tam geçti, ikinci pay hâlâ reddedilmiş.
    const z = await kur([12, 8]), [q1, q2] = z.kimlikler as [string, string];
    assert.equal((await yaz(q1, ret())).durum, 200);
    assert.equal((await yaz(q2, ret())).durum, 200);
    assert.equal((await yaz(q1, kabul({ yeniden: (await belge(q1)).lotKarari.kayit.no, N: 12 }))).durum, 200);
    assert.deepEqual([await z.stok(), await sunum(q1)], ['red=8 serbest=12', undefined], 'öteki payın reddi bu payın düğmesini açmaz');
    assert.equal((await yaz(q1, kabul({ yeniden: (await belge(q1)).lotKarari.kayit.no, N: 12 }))).durum, 403);
    assert.deepEqual([await z.stok(), (await belge(q2)).lotKarari.kayit.karar], ['red=8 serbest=12', 'Ret']);

    // K8: uygunsuzluk tutmuş pay sonradan yalnız kendi parçasını bırakır; sayılmış pay da.
    for (const sayilmis of [0, 5]) {
      const b2 = await kur([12, 8]), [s1, s2] = b2.kimlikler as [string, string];
      assert.equal((await yaz(s1, ret())).durum, 200);
      assert.equal((await yaz(s2, ret())).durum, 200);
      await ncr(b2.r.emirId, 'Açık');
      assert.equal((await yaz(s1, kabul({ yeniden: (await belge(s1)).lotKarari.kayit.no, N: 12 }))).durum, 200);
      if (sayilmis > 0) await terminaldenYaz(s1, b2.r.ikinci, 'counts', { kind: 'good', delta: sayilmis });
      await ncr(b2.r.emirId, 'Kapalı');
      assert.deepEqual([(await kabulden(s1))?.N, (await kabulden(s1))?.kabulden, (await kabulden(s2))?.kabulden], [12, { kalkacak: 12, engel: null }, undefined]);
      assert.equal((await yaz(s1, kabul({ yeniden: (await belge(s1)).lotKarari.kayit.no, N: 12 }))).durum, 200);
      assert.deepEqual([await b2.stok(), await sunum(s1), (await sunum(s2))?.N], ['red=8 serbest=12', undefined, 8]);
      assert.equal((await yaz(s2, kabul({ yeniden: (await belge(s2)).lotKarari.kayit.no, N: 8 }))).durum, 200);
      assert.equal(await b2.stok(), 'serbest=20');
    }

    // K11, K14 (5572): kabulden sonra kapanan adımda yeniden karar yok; düğme görünürken uygunsuzluk yeniden açılırsa sunucu durur.
    const kp = await kur(), kpk = kp.kimlikler[0]!;
    assert.equal((await yaz(kpk, ret())).durum, 200);
    await ncr(kp.r.emirId, 'Açık');
    assert.equal((await yaz(kpk, kabul({ yeniden: (await belge(kpk)).lotKarari.kayit.no, N: 20 }))).durum, 200);
    await ncr(kp.r.emirId, 'Kapalı');
    const kpNo = (await belge(kpk)).lotKarari.kayit.no;
    assert.equal((await kabulden(kpk))?.kabulden?.kalkacak, 20);
    await ncr(kp.r.emirId, 'Açık');
    assert.equal((await yaz(kpk, kabul({ yeniden: kpNo, N: 20 }))).durum, 409);
    await ncr(kp.r.emirId, 'Kapalı');
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 0 WHERE id = $1", [Number(/\d+$/.exec(kpk)![0])]);
    const kapali = await yaz(kpk, kabul({ yeniden: kpNo, N: 20 }));
    assert.deepEqual([kapali.durum, /iş emri/i.test(kapali.govde.mesaj ?? ''), await kayitSayisi(kpk), await kp.stok()], [409, true, 2, 'red=20'], kapali.govde.mesaj);

    // 5625: reddedilen lot sonra bölündü. Her lot yalnız kendi adedini kaldırır: ana lotta kolun parçası için düğme çıkmaz, kolun parçasını kolun kararı kaldırır.
    const bolunen = async (partiler = false, satinAlinan = false) => {
      const ana = await kur([], false, true, satinAlinan), ak = ana.kimlikler[0]!;
      assert.equal((await yaz(ak, ret())).durum, 200);
      const surum = Number((await sahip.tek<{ s: string }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [ana.r.emirId]))!.s);
      const c = await istek<{ altEmirId?: number; altEmirIdleri?: number[] }>(yonetici, 'POST', `/adimli-emirler/${ana.r.emirId}/${partiler ? 'partilere-dagit' : 'bol'}`,
        partiler ? { surum, partiler: [{ adet: 8 }, { adet: 12 }] } : { adimSira: 2, adet: 8, birlesmeOpNo: 30, surum });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const kollar: string[] = [];
      for (const id of c.govde.altEmirIdleri ?? [c.govde.altEmirId!]) {
        const ids = await isEmriIdleri(id), son = ieKimligi(partiler ? ids[1]! : ids[0]!);
        await sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $1, makine_id = (SELECT min(id) FROM makine WHERE istasyon_id = $1) WHERE id = $2', [ana.r.ikinciId, Number(/\d+$/.exec(son)![0])]);
        await sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $1 WHERE id = $2 AND istasyon_id IS NULL', [ana.r.ikinciId, id]);
        if ((await paketler()).get(son)?.govde['status'] !== 'published') await yayinla(son);
        kollar.push(son);
      }
      return { ...ana, ak, kollar };
    };
    const no = async (k: string) => (await belge(k)).lotKarari.kayit.no;
    const ay = await bolunen(), [ayk] = ay.kollar as [string];
    const ayRet = (await sunum(ay.ak))!;
    assert.equal(ayRet.N, 12);
    assert.equal((await yaz(ay.ak, kabul({ yeniden: ayRet.onceki, N: 12 }))).durum, 200);
    assert.deepEqual([await ay.stok(), await sunum(ay.ak), await sunum(ayk)], ['red=8 serbest=12', undefined, undefined], 'düğme yok');
    assert.equal((await yaz(ay.ak, kabul({ yeniden: await no(ay.ak), N: 12 }))).durum, 403);
    assert.equal((await yaz(ayk, kabul())).durum, 200);
    assert.deepEqual([(await belge(ayk)).lotKarari.kayit.serbest, await ay.stok(), await sunum(ayk)], ['8', 'serbest=20', undefined], 'kolun ilk kabulü kendi parçasını kaldırır');
    assert.equal((await yaz(ayk, kabul({ yeniden: await no(ayk), N: 8 }))).durum, 403);

    // Bir lotun reddi öteki lotun kabul edilmiş parçasını kızartmaz: kendi parçası üst işin ya da önceki kararın reddiyle zaten kırmızıdır.
    const er = await bolunen(), [erk] = er.kollar as [string];
    assert.equal((await yaz(er.ak, kabul({ yeniden: (await sunum(er.ak))!.onceki, N: 12 }))).durum, 200);
    assert.equal((await yaz(erk, ret())).durum, 200);
    const erRet = (await belge(erk)).lotKarari.kayit as { redde?: string; uyari?: string };
    assert.deepEqual([await er.stok(), erRet.redde, erRet.uyari], ['red=8 serbest=12', '0', undefined]);
    assert.equal((await yaz(erk, kabul({ yeniden: await no(erk), N: 8 }))).durum, 200);
    assert.equal(await er.stok(), 'serbest=20');
    const es = await bolunen(), [esk] = es.kollar as [string];
    assert.equal((await yaz(esk, kabul())).durum, 200);
    assert.equal((await yaz(es.ak, ret({ yeniden: (await sunum(es.ak))!.onceki, N: 12 }))).durum, 200);
    assert.equal(await es.stok(), 'red=12 serbest=8');
    assert.equal((await yaz(es.ak, kabul({ yeniden: await no(es.ak), N: 12 }))).durum, 200);
    assert.equal(await es.stok(), 'serbest=20');

    // Kol önce reddedilir: parçası zaten kırmızıdır, "elle ayırın" yazılmaz; açık uygunsuzlukta kabul edilirse kapanınca yeniden karara girer.
    const kr = await bolunen(), [krk] = kr.kollar as [string];
    assert.equal((await yaz(krk, ret())).durum, 200);
    const krRet = (await belge(krk)).lotKarari.kayit as { redde?: string; uyari?: string };
    assert.deepEqual([krRet.redde, krRet.uyari, (await sunum(krk))?.N], ['0', undefined, 8]);
    await ncr(kr.r.emirId, 'Açık');
    assert.equal((await yaz(krk, kabul({ yeniden: await no(krk), N: 8 }))).durum, 200);
    assert.deepEqual([await kr.stok(), (await kabulden(krk))?.kabulden?.kalkacak], ['red=20', 0]);
    await ncr(kr.r.emirId, 'Kapalı');
    assert.deepEqual((await kabulden(krk))?.kabulden, { kalkacak: 8, engel: null });
    assert.equal((await yaz(krk, kabul({ yeniden: await no(krk), N: 8 }))).durum, 200);
    assert.equal(await kr.stok(), 'red=12 serbest=8');

    // 5641: ana işin sayımı kabul edilen kendi parçasını alır, kolun reddedilmiş parçasını sonraki operasyona geçirmez.
    for (const say of [12, 5]) {
      const sy = await bolunen(false, true), syk = sy.kollar[0]!;
      const yerler = async () => (await sahip.sorgu<{ s: string }>(
        `SELECT CASE WHEN b.statu_id = (SELECT min(x.statu_id) FROM stok_bakiye x WHERE x.parti_id = b.parti_id) THEN 'burada ' ELSE 'sonraki ' END || b.kalite_durumu || '=' || b.miktar::float AS s
           FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.lot_no = $1 AND b.miktar <> 0 ORDER BY 1`, [`ORN-4816-${sy.r.emirId}`])).map((x) => x.s);
      assert.equal((await yaz(sy.ak, kabul({ yeniden: (await sunum(sy.ak))!.onceki, N: 12 }))).durum, 200);
      await terminaldenYaz(sy.ak, sy.r.ikinci, 'counts', { kind: 'good', delta: say });
      const kalan = say === 12 ? [] : ['burada serbest=7'];
      assert.deepEqual(await yerler(), ['burada red=8', ...kalan, `sonraki serbest=${String(say)}`]);
      assert.equal((await yaz(syk, kabul())).durum, 200);
      assert.deepEqual([(await belge(syk)).lotKarari.kayit.serbest, await yerler()], ['8', [`burada serbest=${String(20 - say)}`, `sonraki serbest=${String(say)}`]]);
    }

    // Partilere dağıtılan işte ana paket kalmaz: her parti kendi adedini kaldırır.
    const dag = await bolunen(true);
    assert.equal((await yaz(dag.kollar[0]!, kabul())).durum, 200);
    assert.equal(await dag.stok(), 'red=12 serbest=8');
    assert.equal((await yaz(dag.kollar[1]!, kabul())).durum, 200);
    assert.equal(await dag.stok(), 'serbest=20');

    // Bölünmüş işte adet payındır: öteki payın hatalısı düşülmez, kendi hatalısı düşülür. Kabul öteki lotu değiştirmez.
    const bol = await kaliteLotuKur([12, 8]);
    const [p1, p2] = bol.kimlikler as [string, string];
    assert.equal((await yaz(p1, ret())).durum, 200);
    assert.equal((await yaz(p2, ret())).durum, 200);
    await bol.hatali(4, 1);
    assert.deepEqual([(await sunum(p1))?.N, (await sunum(p2))?.N], [8, 8]);
    await bol.hatali(1, 1);
    const p1Ret = (await sunum(p1))!;
    assert.equal(p1Ret.N, 7);
    assert.equal((await yaz(p1, kabul({ yeniden: p1Ret.onceki, N: 7 }))).durum, 200);
    assert.equal(await bol.stok(), 'red=13 serbest=7');
    await terminaldenYaz(p2, bol.r.ikinci, 'counts', { kind: 'scrap', delta: 1, reason: hurdaKodu });
    assert.equal((await sunum(p2))?.N, 7, 'payın hurdası lotta değildir');

    // Bölünmemiş işte hurda ve ilk parça kararı bekleyen ya da ret çıkan parça sunulan lotta değildir.
    const say = await kaliteLotuKur();
    const sk = say.kimlikler[0]!;
    assert.equal((await yaz(sk, ret())).durum, 200);
    await terminaldenYaz(sk, say.r.ikinci, 'counts', { kind: 'scrap', delta: 2, reason: hurdaKodu });
    assert.equal((await sunum(sk))?.N, 18, 'hurda lotta değildir');
    for (const tur of ['karar_bekliyor', 'red']) await sahip.sorgu('INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, tur, adet, kisi_id) VALUES ($1, $2, $3, $4, 1, $5)', [say.r.emirId, Number(/\d+$/.exec(sk)![0]), say.r.ikinciId, tur, yoneticiId]);
    assert.equal((await sunum(sk))?.N, 16, 'ilk parça kararı');

    // Kapanmış adımda yeniden karar yok.
    const kap = await kaliteLotuKur();
    const kk = kap.kimlikler[0]!;
    assert.equal((await yaz(kk, ret())).durum, 200);
    const once = (await belge(kk)).lotKarari.kayit.no;
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 0 WHERE id = $1", [Number(/\d+$/.exec(kk)![0])]);
    assert.equal((await yaz(kk, kabul({ yeniden: once, N: 20 }))).durum, 409);
    assert.equal(await kap.stok(), 'red=20');
  });

  // 5682: kontrol lotunun kararı emrin kalite sayfasından verilir: lot kaydı, terminal damgası, adıma yazılan sağlam ve stok tek işlemdir.
  describe('5682: lot kararı emrin kalite sayfasından', () => {
    interface Lot { parti: number | null; adet: number; kalan: number; ayrilan: number; gelmeyen: number; engel: string | null; sunum: { onceki: string; adet: number; retAdedi: number | null } | null; kararlar: { no: string; karar: string; redde: string | null; serbest: string | null; bulunan: Record<string, number | null> }[] }
    const tekLot = async () => { const x = await kaliteLotuKur(); return { ...x, k: x.kimlikler[0]! }; };
    const adimi = (k: string) => Number(/^tmi-ie-(\d+)/.exec(k)![1]);
    const yol = (emirId: number, k: string) => `/arkon/kontrol-lotlari/${emirId}/${adimi(k)}`;
    const oku = async (emirId: number, k: string): Promise<Lot[]> => {
      const c = await istek<{ lotlar: Lot[] }>(yonetici, 'GET', yol(emirId, k));
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.lotlar;
    };
    // Ekran numuneyi Kalite Merkezi'nin adedinden, kararı terminalin adedinden kurar; ikisi ayrılırsa kişi yanlış plana bakar.
    const adetlerAyni = async (emirId: number, k: string): Promise<void> => {
      type Sayfa = { adimlar: { isEmriId: number; partiler: { no: number | null; adet: number; yeniden: { onceki: string; adet: number } | null }[] }[] };
      const c = await istek<Sayfa>(yonetici, 'GET', `/kalite-merkezi/uretim-emirleri/${emirId}`);
      const partiler = c.govde.adimlar.find((a) => a.isEmriId === adimi(k))!.partiler;
      assert.deepEqual((await oku(emirId, k)).map((l) => [l.parti, l.adet, l.sunum === null ? null : { onceki: l.sunum.onceki, adet: l.sunum.adet }]), partiler.map((p) => [p.no, p.adet, p.yeniden === null ? null : { onceki: p.yeniden.onceki, adet: p.yeniden.adet }]));
    };
    const ver = (emirId: number, k: string, ek: object = {}, cerez = yonetici) => istek<{ mesaj?: string; sayilan?: number; karar?: { no: string; karar: string; redde: string | null; serbest: string | null } }>(cerez, 'POST', `${yol(emirId, k)}/karar`,
      { parti: null, karar: 'kabul', bulunan: { Kritik: 0, Majör: 0, Minör: 0 }, not: null, lotAdedi: 20, onceki: null, kabulAdedi: 20, ...ek });
    const RET = { karar: 'ret', bulunan: { Kritik: 0, Majör: 5, Minör: 0 }, not: 'çapak' };
    const saglam = async (k: string) => (await ortam!.sahip.tek<{ n: number }>("SELECT coalesce(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam'", [adimi(k)]))!.n;
    // Lot kaydı, sonuç belgesindeki karar, terminal sayımı ve adımın sağlamı.
    const izler = async (k: string) => {
      const s = (await ortam!.sahip.tek<{ lot: number; belge: number; sayim: number }>(`SELECT
        (SELECT count(*)::int FROM kalite_merkezi_belge WHERE koleksiyon = 'lot' AND govde->>'kaynakAnahtari' LIKE $1 || ':%') AS lot,
        (SELECT count(*)::int FROM arkon_belge WHERE depo = 'results' AND kimlik = $1 AND govde->'lotKarari' IS NOT NULL) AS belge,
        (SELECT count(*)::int FROM arkon_kayit WHERE tur = 'counts' AND paket_id = $1) AS sayim`, [k]))!;
      return [s.lot, s.belge, s.sayim, await saglam(k)];
    };

    test('kabul: karar, sayım ve lot kaydı birlikte yazılır; ikinci karar, eskimiş ekran ve yetkisi eksik kişi hiçbir şey yazmaz', async () => {
      const { r, k, stok } = await tekLot();
      const [lot] = await oku(r.emirId, k);
      assert.deepEqual([lot!.parti, lot!.adet, lot!.kalan, lot!.ayrilan, lot!.engel, lot!.sunum, lot!.kararlar], [null, 20, 20, 0, null, null, []]);
      await adetlerAyni(r.emirId, k);
      const yalnizOnay = await kisiKur('kmonay', ['kalite-merkezi.oku', 'kalite-merkezi.onayla', 'sayfa.kalite-merkezi']);
      const yalnizTerminal = await kisiKur('kmterminal', ['kalite-merkezi.oku', 'sayfa.kalite-merkezi', 'arkon.kalite', 'sayfa.arkon']);
      for (const cerez of [yalnizOnay, yalnizTerminal, operator]) assert.equal((await ver(r.emirId, k, {}, cerez)).durum, 403);
      const eski = await ver(r.emirId, k, { lotAdedi: 19 });
      assert.equal(eski.durum, 409);
      assert.match(eski.govde.mesaj ?? '', /Lottaki parça sayısı değişti/);
      assert.equal((await ver(r.emirId, k, { onceki: 'LOT-0' })).durum, 409, 'görülmemiş ret');
      assert.equal((await ver(r.emirId, k, { bulunan: { Kritik: 0, Majör: 5, Minör: 0 } })).durum, 400, 'kararı plan verir');
      assert.equal((await ver(r.emirId, k, { ...RET, not: null })).durum, 400, 'gerekçesiz ret');
      assert.equal((await ver(r.emirId, k, { parti: 1 })).durum, 409, 'olmayan parti');
      assert.deepEqual(await izler(k), [0, 0, 0, 0]);

      const c = await ver(r.emirId, k);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([c.govde.sayilan, c.govde.karar!.karar], [20, 'Kabul']);
      await ilkParcaOnay(r.emirId);
      assert.deepEqual(await izler(k), [1, 1, 1, 20]);
      assert.equal(await stok(), 'serbest=20');
      assert.equal((await ver(r.emirId, k)).durum, 409, 'verilmiş karar değişmez');
      const [son] = await oku(r.emirId, k);
      assert.deepEqual([son!.kalan, son!.kararlar.map((x) => [x.no, x.karar])], [0, [[c.govde.karar!.no, 'Kabul']]]);

      // Terminalin aynı sayımı yeniden gelirse tek satırdır; bağlantısı kesikken yazdığı kendi sayımı aynı parçalardır, yazılmaz.
      await ekle(operator, 'counts', { cid: `lot:${c.govde.karar!.no}`, pkgId: k, machine: r.ikinci, kind: 'good', delta: 20 });
      const gec = await ekle(operator, 'counts', { cid: cid(), pkgId: k, machine: r.ikinci, kind: 'good', delta: 20 }) as Cevap<{ mesaj?: string }>;
      assert.equal(gec.durum, 409, JSON.stringify(gec.govde));
      assert.match(gec.govde.mesaj ?? '', /parçaları sayıldı/);
      assert.deepEqual(await izler(k), [1, 1, 1, 20]);
    });

    test('sayım yazılamazsa karar da yazılmaz; kabul edilenden azı sayılabilir, kalanı terminal yazar', async () => {
      const { r, k } = await tekLot();
      const sahip = ortam!.sahip;
      await sahip.sorgu("CREATE FUNCTION test_5682() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'deneme'; END $$");
      await sahip.sorgu(`CREATE TRIGGER test_5682 BEFORE INSERT ON uretim_sayimi FOR EACH ROW WHEN (NEW.is_emri_id = ${adimi(k)}) EXECUTE FUNCTION test_5682()`);
      const c = await ver(r.emirId, k);
      await sahip.sorgu('DROP FUNCTION test_5682() CASCADE');
      assert.ok(c.durum >= 400, JSON.stringify(c.govde));
      assert.deepEqual(await izler(k), [0, 0, 0, 0]);

      const yari = await ver(r.emirId, k, { kabulAdedi: 12 });
      assert.deepEqual([yari.durum, yari.govde.sayilan], [200, 12]);
      assert.equal((await oku(r.emirId, k))[0]!.kalan, 8);
      const asan = await ekle(operator, 'counts', { cid: cid(), pkgId: k, machine: r.ikinci, kind: 'good', delta: 9 }) as Cevap<{ mesaj?: string }>;
      assert.equal(asan.durum, 409);
      assert.match(asan.govde.mesaj ?? '', /sayılacak 8 parça kaldı/);
      assert.equal((await oku(r.emirId, k))[0]!.kalan, 8, 'aşan satır hiç yazılmaz');
      assert.equal((await ekle(operator, 'counts', { cid: cid(), pkgId: k, machine: r.ikinci, kind: 'good', delta: 8 })).durum, 200);
      await ilkParcaOnay(r.emirId);
      assert.equal(await saglam(k), 20);
    });

    test('ölçümde sınır dışı çıkan parçadan azı yazılamaz; çoğu yazılır', async () => {
      const { r, k } = await tekLot();
      const sahip = ortam!.sahip, ozet = createHash('sha256').update(`lot-olcumu-${k}`).digest('hex');
      await sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 10, 'pdf', $2)", [ozet, yoneticiId]);
      const belge = (await sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('KM lot resmi', 'teknik-resim', $1) RETURNING id", [yoneticiId]))!.id;
      const { id: resim } = (await sahip.tek<{ id: number }>(
        "INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, 'KM lot resmi', $4, $4) RETURNING id", [r.kart, belge, ozet, yoneticiId]))!;
      const { id: balon } = (await sahip.tek<{ id: number }>("INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, kritik, guncelleyen_id) VALUES ($1, 1, 'Ø10', '9.95', '10.05', true, $2) RETURNING id", [resim, yoneticiId]))!;
      for (const sira of [1, 2]) await sahip.sorgu("INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, is_emri_id, parca_sirasi) VALUES ($1, $2, '10.2', false, 'kalite', $3, $4, $5)", [balon, r.emirId, yoneticiId, adimi(k), sira]);
      const az = await ver(r.emirId, k, { ...RET, bulunan: { Kritik: 1, Majör: 5, Minör: 0 } });
      assert.deepEqual([az.durum, await izler(k)], [409, [0, 0, 0, 0]], JSON.stringify(az.govde));
      assert.equal((await ver(r.emirId, k, { ...RET, bulunan: { Kritik: 3, Majör: 5, Minör: 0 } })).durum, 200);
    });

    test('ret kırmızıya geçirir ve sayım yazmaz; ayıklanınca kalan adet yeniden sunulur, kabulü kalanı serbest bırakıp sayar', async () => {
      const { r, k, stok, hatali } = await tekLot();
      const ret = await ver(r.emirId, k, RET);
      assert.deepEqual([ret.durum, ret.govde.sayilan, ret.govde.karar?.redde], [200, 0, '20'], JSON.stringify(ret.govde));
      assert.deepEqual([await stok(), await izler(k)], ['red=20', [1, 1, 0, 0]]);
      const no = ret.govde.karar!.no;
      assert.deepEqual((await oku(r.emirId, k))[0]!.sunum, { onceki: no, adet: 20, retAdedi: 20 }, 'retten sonra parça ayrılmadı');
      await hatali(4);
      const [lot] = await oku(r.emirId, k);
      assert.deepEqual([lot!.sunum, lot!.ayrilan, lot!.engel], [{ onceki: no, adet: 16, retAdedi: 20 }, 4, null]);
      await adetlerAyni(r.emirId, k);
      assert.equal((await ver(r.emirId, k)).durum, 409, 'reti görmeyen ekran');
      assert.equal((await ver(r.emirId, k, { onceki: no })).durum, 409, 'ayıklanmadan önceki adet');
      const kabul = await ver(r.emirId, k, { onceki: no, lotAdedi: 16, kabulAdedi: 20 });
      assert.deepEqual([kabul.durum, kabul.govde.sayilan, kabul.govde.karar?.serbest], [200, 16, '16'], JSON.stringify(kabul.govde));
      assert.equal(await stok(), 'red=4 serbest=16');
      assert.deepEqual((await oku(r.emirId, k))[0]!.kararlar.map((x) => x.karar), ['Ret', 'Kabul']);
    });

    test('bölünmüş işte her partinin lotu ayrıdır; aynı anda verilen iki karardan yalnız biri yazılır', async () => {
      const { r, kimlikler, hatali } = await kaliteLotuKur([12, 8]);
      const [p1, p2] = kimlikler as [string, string];
      assert.deepEqual((await oku(r.emirId, p1)).map((l) => [l.parti, l.adet, l.kalan, l.engel]), [[1, 12, 12, null], [2, 8, 8, null]]);
      const iki = await Promise.all([1, 2].map(() => ver(r.emirId, p1, { parti: 1, lotAdedi: 12, kabulAdedi: 12 })));
      assert.deepEqual(iki.map((c) => c.durum).sort(), [200, 409], JSON.stringify(iki.map((c) => c.govde)));
      assert.deepEqual([await izler(p1), await izler(p2)].map((x) => x.slice(0, 3)), [[1, 1, 1], [0, 0, 0]]);
      assert.deepEqual((await oku(r.emirId, p1)).map((l) => [l.kalan, l.kararlar.length]), [[0, 1], [8, 0]]);
      await adetlerAyni(r.emirId, p1);
      await hatali(2, 2);
      await adetlerAyni(r.emirId, p1);
      const lot2 = (await oku(r.emirId, p1))[1]!;
      const ret = await ver(r.emirId, p1, { ...RET, parti: 2, lotAdedi: lot2.adet });
      assert.equal(ret.durum, 200, JSON.stringify(ret.govde));
      await hatali(1, 2);
      await adetlerAyni(r.emirId, p1);
    });

    test('eksik sayılıp bitirilmiş adımın lotuna karar verilir, parça sayılmaz: kalan 0 görünür', async () => {
      const { r, k } = await tekLot();
      assert.equal((await ekle(operator, 'counts', { cid: cid(), pkgId: k, machine: r.ikinci, kind: 'good', delta: 15 })).durum, 200);
      await ilkParcaOnay(r.emirId);
      await ortam!.sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 15 WHERE id = $1", [adimi(k)]);
      const [lot] = await oku(r.emirId, k);
      assert.deepEqual([lot!.engel, lot!.kalan], [null, 0]);
      const c = await ver(r.emirId, k, { kabulAdedi: 5 });
      assert.deepEqual([c.durum, c.govde.sayilan, await saglam(k)], [200, 0, 15], JSON.stringify(c.govde));
    });

    test('terminalin karar vermediği lota buradan da verilmez: gönderilmemiş, başlamamış, kapanmış ve iptal edilmiş iş; başka emrin adımı', async () => {
      const { r, k } = await tekLot();
      const sahip = ortam!.sahip;
      const engel = async (sql: string, geri: string) => {
        await sahip.sorgu(sql);
        const sonuc = [(await oku(r.emirId, k))[0]!.engel, (await ver(r.emirId, k)).durum];
        await sahip.sorgu(geri);
        return sonuc;
      };
      const paket = (d: string) => `UPDATE arkon_belge SET govde = jsonb_set(govde, '{status}', '"${d}"') WHERE depo = 'pkgs' AND kimlik = '${k}'`;
      assert.deepEqual(await engel(paket('draft'), paket('published')), ['gonderilmedi', 409]);
      assert.deepEqual(await engel(`UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = ${r.emirId}`, `UPDATE uretim_emri SET durum = 'basladi', iptal = NULL WHERE id = ${r.emirId}`), ['iptal', 409]);
      assert.equal((await ver(r.emirId + 100000, k)).durum, 409);
      assert.deepEqual(await oku(r.emirId + 100000, k), []);
      assert.deepEqual(await izler(k), [0, 0, 0, 0]);
    });

    // Kalite operasyonu kontrol lotlarına bölünür: her lotun kartı, sayımı, ölçümü, hatalısı ve kararı kendisinindir.
    describe('kontrol lotları', () => {
      interface Bolme { adet: number; bolunmus: boolean; eksik: number; engel: string | null }
      const bolmeHali = async (emirId: number, k: string) => (await istek<{ bolme: Bolme | null }>(yonetici, 'GET', yol(emirId, k))).govde.bolme;
      const bol = (emirId: number, k: string, adetler: number[], ek: object = {}, cerez = yonetici) =>
        istek<{ mesaj?: string; lotSayisi?: number }>(cerez, 'POST', `${yol(emirId, k)}/bol`, { adet: 20, adetler, ...ek });
      const birlestir = (emirId: number, k: string) => istek<{ mesaj?: string }>(yonetici, 'POST', `${yol(emirId, k)}/birlestir`, {});
      const lotNolari = async (emirId: number, k: string) => (await oku(emirId, k)).map((l) => l.parti!);
      const lotKimlikleri = (k: string, nolar: number[]) => nolar.map((n) => `${k}-p${String(n)}`);
      const say = (k: string, makine: string, delta: number, kind = 'good') => ekle(operator, 'counts', { cid: cid(), pkgId: k, machine: makine, kind, delta }) as Promise<Cevap<{ mesaj?: string }>>;
      const lotlu = async (adetler: number[], ucuncuAdim = false) => {
        const kurulan = await kaliteLotuKur([], false, ucuncuAdim), x = { ...kurulan, k: kurulan.kimlikler[0]! };
        const c = await bol(x.r.emirId, x.k, adetler);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        const nolar = await lotNolari(x.r.emirId, x.k);
        return { ...x, nolar, lk: lotKimlikleri(x.k, nolar) };
      };

      test('bölme: toplam tutmalı, yetki aranır; bütün işin kartı kalkar, lot kartları gelir; lotsuz kayıt ve birleştirmeden sonra eski lotun kaydı reddedilir', async () => {
        const { r, k } = await tekLot();
        assert.deepEqual(await bolmeHali(r.emirId, k), { adet: 20, bolunmus: false, eksik: 0, engel: null });
        const yanlis = await bol(r.emirId, k, [8, 8]);
        assert.deepEqual([yanlis.durum, yanlis.govde.mesaj], [400, 'Lotların toplamı 16, operasyonun adedi 20; ikisi eşit olmalı.']);
        assert.equal((await bol(r.emirId, k, [19, 1])).durum, 400, 'tek parçalık lot');
        assert.equal((await bol(r.emirId, k, [8, 8, 4], { adet: 19 })).durum, 409, 'eskimiş ekran');
        assert.equal((await bol(r.emirId, k, [8, 8, 4], {}, operator)).durum, 403);
        assert.equal((await birlestir(r.emirId, k)).durum, 409, 'bölünmemiş iş birleştirilmez');
        assert.equal((await bol(r.emirId, k, [8, 8, 4])).durum, 200);

        const lotlar = await oku(r.emirId, k), nolar = lotlar.map((l) => l.parti!);
        assert.deepEqual(lotlar.map((l) => [l.adet, l.kalan, l.engel, (l as unknown as { lot: unknown }).lot]), [[8, 8, null, { sira: 1, toplam: 3 }], [8, 8, null, { sira: 2, toplam: 3 }], [4, 4, null, { sira: 3, toplam: 3 }]]);
        await adetlerAyni(r.emirId, k);
        const kartlar = await paketler(), lk = lotKimlikleri(k, nolar);
        assert.deepEqual([(kartlar.get(k)!.govde['tmi'] as { bolunmus?: boolean }).bolunmus, lk.map((x) => (kartlar.get(x)?.govde as { target?: number } | undefined)?.target)], [true, [8, 8, 4]]);
        assert.deepEqual(lk.map((x) => (kartlar.get(x)!.govde['tmi'] as { parca: { lot?: object } }).parca.lot), [{ sira: 1, toplam: 3 }, { sira: 2, toplam: 3 }, { sira: 3, toplam: 3 }]);

        for (const [tur, ek] of [['counts', { kind: 'good', delta: 5 }], ['counts', { kind: 'scrap', delta: 1 }], ['events', { state: 'paused' }]] as const) {
          const c = await ekle(operator, tur, { cid: cid(), pkgId: k, machine: r.ikinci, ...ek }) as Cevap<{ mesaj?: string }>;
          assert.equal(c.durum, 409, `${tur} ${JSON.stringify(c.govde)}`);
          assert.match(c.govde.mesaj ?? '', /kontrol lotlarına bölündü/);
        }
        assert.equal((await ver(r.emirId, k)).durum, 409, 'bütün işe lot kararı verilmez');

        assert.equal((await birlestir(r.emirId, k)).durum, 200);
        assert.deepEqual([((await paketler()).get(k)!.govde['tmi'] as { bolunmus?: boolean }).bolunmus, (await oku(r.emirId, k)).map((l) => [l.parti, l.adet])], [undefined, [[null, 20]]]);
        const eski = await say(lk[0]!, r.ikinci, 2);
        assert.equal(eski.durum, 409);
        assert.match(eski.govde.mesaj ?? '', /Bu kontrol lotu artık yok/);
        assert.deepEqual(await izler(k), [0, 0, 0, 0]);
        assert.equal((await bol(r.emirId, k, [10, 10])).durum, 200);
        assert.equal((await lotNolari(r.emirId, k)).some((n) => nolar.includes(n)), false, 'lot numarası yeniden kullanılmaz');
      });

      test('sayım, düzeltmeyle sıfırlansa da bölmeyi ve birleştirmeyi kilitler; planda bölünmüş iş lotlara bölünmez', async () => {
        const { r, k } = await tekLot();
        assert.equal((await say(k, r.ikinci, 5)).durum, 200);
        assert.equal((await say(k, r.ikinci, -5)).durum, 200);
        await ilkParcaOnay(r.emirId);
        const c = await bol(r.emirId, k, [10, 10]);
        assert.deepEqual([c.durum, (await bolmeHali(r.emirId, k))!.engel], [409, 'kayit-var']);

        const x = await lotlu([10, 10]);
        assert.equal((await say(x.lk[0]!, x.r.ikinci, 1)).durum, 200);
        assert.equal((await birlestir(x.r.emirId, x.k)).durum, 409);

        const p = await kaliteLotuKur([12, 8]), pk = p.kimlikler[0]!;
        assert.deepEqual([(await bol(p.r.emirId, pk, [10, 10])).durum, (await bolmeHali(p.r.emirId, pk))!.engel], [409, 'planda-bolunmus']);
      });

      for (const ters of [false, true]) {
        test(`bir lotun reddi ötekinin kabul edilmişine dokunmaz (${ters ? 'önce ret, sonra kabul' : 'önce kabul, sonra ret'}); ayıklanıp yeniden kabul edilir`, async () => {
          const { r, k, stok, hatali, nolar: [n1, n2, n3], lk } = await lotlu([8, 8, 4]);
          const kabul1 = async () => { const c = await ver(r.emirId, k, { parti: n1, lotAdedi: 8, kabulAdedi: 8 }); assert.deepEqual([c.durum, c.govde.sayilan], [200, 8], JSON.stringify(c.govde)); };
          const ret2 = async () => { const c = await ver(r.emirId, k, { ...RET, parti: n2, lotAdedi: 8 }); assert.deepEqual([c.durum, c.govde.karar?.redde], [200, '8'], JSON.stringify(c.govde)); return c.govde.karar!.no; };
          if (!ters) await kabul1();
          const no = await ret2();
          if (ters) await kabul1();
          await ilkParcaOnay(r.emirId);
          assert.deepEqual([await stok(), await saglam(k)], ['red=8 serbest=12', 8]);
          assert.deepEqual([await izler(lk[0]!), await izler(lk[1]!)].map((x) => x.slice(0, 3)), [[1, 1, 1], [1, 1, 0]]);
          await adetlerAyni(r.emirId, k);

          await hatali(3, n2);
          assert.deepEqual((await oku(r.emirId, k)).map((l) => [l.adet, l.ayrilan]), [[8, 0], [8, 3], [4, 0]], 'hatalı yalnız kendi lotundan düşer');
          await adetlerAyni(r.emirId, k);
          const c = await ver(r.emirId, k, { parti: n2, lotAdedi: 5, kabulAdedi: 5, onceki: no });
          assert.deepEqual([c.durum, c.govde.sayilan, c.govde.karar?.serbest], [200, 5, '5'], JSON.stringify(c.govde));
          const son = await ver(r.emirId, k, { parti: n3, lotAdedi: 4, kabulAdedi: 4 });
          assert.deepEqual([son.durum, son.govde.sayilan], [200, 4], JSON.stringify(son.govde));
          await ilkParcaOnay(r.emirId);
          assert.equal(await saglam(k), 17);
        });
      }

      test('ayıklanıp yeniden reddedilen lot öteki lotun parçasını kırmızıya almaz; aradaki kabul ve son kabul adedi bozmaz', async () => {
        const { r, k, stok, hatali, nolar: [n1, n2, n3] } = await lotlu([8, 8, 4]);
        const ret = await ver(r.emirId, k, { ...RET, parti: n2, lotAdedi: 8 });
        await hatali(3, n2);
        assert.equal(await stok(), 'red=8 serbest=12');
        const ikinci = await ver(r.emirId, k, { ...RET, parti: n2, lotAdedi: 5, onceki: ret.govde.karar!.no });
        assert.deepEqual([ikinci.durum, await stok()], [200, 'red=8 serbest=12'], JSON.stringify(ikinci.govde));
        for (const [parti, adet] of [[n1, 8], [n3, 4]]) assert.equal((await ver(r.emirId, k, { parti, lotAdedi: adet, kabulAdedi: adet })).durum, 200);
        const son = await ver(r.emirId, k, { parti: n2, lotAdedi: 5, kabulAdedi: 5, onceki: ikinci.govde.karar!.no });
        assert.deepEqual([son.durum, son.govde.sayilan, son.govde.karar?.serbest], [200, 5, '5'], JSON.stringify(son.govde));
        await ilkParcaOnay(r.emirId);
        assert.equal(await saglam(k), 17);
      });

      test('parçası gelmemiş lota karar verilmez: kabul edilip sayılmamış lotun parçası ötekinin sayılmaz', async () => {
        const { r, k, stok, nolar: [n1, n2] } = await lotlu([10, 10]);
        await ortam!.sahip.sorgu('UPDATE stok_bakiye SET miktar = 10 WHERE parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $1) AND miktar = 20', [r.emirId]);
        const gelmeyen = async () => (await oku(r.emirId, k)).map((l) => l.gelmeyen);
        assert.deepEqual(await gelmeyen(), [0, 0], 'on parça ikisinden birine yeter');
        assert.equal((await ver(r.emirId, k, { parti: n1, lotAdedi: 10, kabulAdedi: 0 })).durum, 200);
        for (const g of [RET, {}]) {
          const c = await ver(r.emirId, k, { ...g, parti: n2, lotAdedi: 10, kabulAdedi: 10 });
          assert.deepEqual([c.durum, c.govde.mesaj], [409, 'Bu lotun 10 parçası daha gelmedi; hepsi istasyona gelince karar verilir.']);
        }
        assert.equal(await stok(), 'serbest=10');
        assert.deepEqual(await gelmeyen(), [0, 10], 'ekran nedeni karardan önce yazar');
      });

      test('iki lota aynı anda karar verilir; bölmeyle aynı anda gelen sayım ya önce yazılır ya reddedilir', async () => {
        const { r, k, nolar, lk } = await lotlu([10, 10]);
        const iki = await Promise.all(nolar.map((parti) => ver(r.emirId, k, { parti, lotAdedi: 10, kabulAdedi: 10 })));
        assert.deepEqual(iki.map((c) => [c.durum, c.govde.sayilan]), [[200, 10], [200, 10]], JSON.stringify(iki.map((c) => c.govde)));
        await ilkParcaOnay(r.emirId);
        assert.deepEqual([await saglam(k), (await izler(lk[0]!))[2], (await izler(lk[1]!))[2]], [20, 1, 1]);

        const x = await tekLot();
        const [b, sayim] = await Promise.all([bol(x.r.emirId, x.k, [10, 10]), say(x.k, x.r.ikinci, 3)]);
        assert.deepEqual([b.durum, sayim.durum].sort(), [200, 409], JSON.stringify([b.govde, sayim.govde]));
        assert.equal((await bolmeHali(x.r.emirId, x.k))!.bolunmus, b.durum === 200);
      });

      test('başlatma ve bitirme operasyonundur: bir lotun bitmesi operasyonu bitirmez, sonuncusu bitirir', async () => {
        const { r, k, lk: [l1, l2, l3], stok } = await lotlu([8, 8, 4]) as Awaited<ReturnType<typeof lotlu>> & { lk: [string, string, string] };
        const durum = async () => (await ortam!.sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [adimi(k)]))!.durum;
        const olay = (lot: string, state: string) => terminaldenYaz(lot, r.ikinci, 'events', { state });
        await olay(l1, 'running');
        await terminaldenYaz(l1, r.ikinci, 'counts', { kind: 'good', delta: 8 });
        await ilkParcaOnay(r.emirId);
        await olay(l2, 'running');
        await olay(l1, 'done');
        assert.equal(await durum(), 'calisiyor', 'aynı kişi öteki lotta çalışıyor');
        const fazla = await say(l2, r.ikinci, 9);
        assert.deepEqual([fazla.durum === 200 ? (await izler(l2))[3] : 8, await saglam(k)], [8, 8], 'lotun adedinden çoğu sayılmaz');
        await terminaldenYaz(l2, r.ikinci, 'counts', { kind: 'good', delta: 8 });
        await olay(l2, 'done');
        assert.notEqual(await durum(), 'tamam', 'üçüncü lot bekliyor');
        await olay(l3, 'running');
        await terminaldenYaz(l3, r.ikinci, 'counts', { kind: 'good', delta: 4 });
        await olay(l3, 'done');
        assert.deepEqual([await durum(), await saglam(k), await stok()], ['tamam', 20, 'serbest=20']);
      });

      test('emir sayfasından kabul edilip sayılan lotlar operasyonu bitirmek için terminalde ayrıca bitirilmez', async () => {
        const { r, k, nolar: [n1, n2], lk } = await lotlu([10, 10]);
        assert.equal((await ver(r.emirId, k, { parti: n1, lotAdedi: 10, kabulAdedi: 10 })).durum, 200);
        assert.equal((await ver(r.emirId, k, { parti: n2, lotAdedi: 10, kabulAdedi: 10 })).durum, 200);
        await ilkParcaOnay(r.emirId);
        await terminaldenYaz(lk[1]!, r.ikinci, 'events', { state: 'running' });
        await terminaldenYaz(lk[1]!, r.ikinci, 'events', { state: 'done' });
        assert.equal((await ortam!.sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [adimi(k)]))!.durum, 'tamam');
      });

      test('hatalı parça lotu söylenmeden ayrılmaz ve lotun kalanını aşamaz; iptal edilince kendi lotuna döner', async () => {
        const { r, k, nolar: [n1, n2], hatali } = await lotlu([8, 8, 4]);
        const ayir = (ek: object) => istek<{ mesaj?: string; kayitId?: number }>(yonetici, 'POST', `/uretim-emirleri/${r.emirId}/hatali`, { isEmriId: adimi(k), hurdaNedeniKodu: hurdaKodu, adet: 2, aciklama: null, ...ek });
        const lotsuz = await ayir({});
        assert.deepEqual([lotsuz.durum, /kontrol lotlarına bölündü/.test(lotsuz.govde.mesaj ?? '')], [409, true], JSON.stringify(lotsuz.govde));
        const cok = await ayir({ payNo: n1, adet: 9 });
        assert.deepEqual([cok.durum, /en çok|yalnız|kaldı/.test(cok.govde.mesaj ?? '')], [400, true], JSON.stringify(cok.govde));
        await hatali(3, n2);
        assert.deepEqual((await oku(r.emirId, k)).map((l) => [l.adet, l.ayrilan, l.kalan]), [[8, 0, 8], [8, 3, 5], [4, 0, 4]]);
        assert.equal((await ver(r.emirId, k, { parti: n1, lotAdedi: 8, kabulAdedi: 8 })).durum, 200);
        assert.deepEqual((await oku(r.emirId, k)).map((l) => l.adet), [8, 8, 4], 'karar öteki lotların adedini değiştirmez');
        const kayit = (await ortam!.sahip.tek<{ id: number }>('SELECT id::int AS id FROM uretim_emirleri_hatali_kaydi WHERE is_emri_id = $1 AND kontrol_lotu_no = $2', [adimi(k), n2]))!.id;
        const iptal = await istek(yonetici, 'POST', `/uretim-emirleri/${r.emirId}/hatali-kayitlari/${kayit}/iptal`, {});
        assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
        assert.deepEqual((await oku(r.emirId, k)).map((l) => [l.adet, l.ayrilan]), [[8, 0], [8, 0], [4, 0]], 'iptal edilen parça lotuna döner');
      });

      test('bütün işin eski paketinden lot kararı ve numune isteği alınmaz', async () => {
        const { r, k } = await lotlu([10, 10]);
        const karar = await istek<{ mesaj?: string }>(yonetici, 'POST', `/arkon/belgeler/results/${k}/yaz`, { taban: null, govde: { id: k, meas: {}, pins: [], lotKarari: { karar: 'kabul', bulunan: { Kritik: 0, Majör: 0, Minör: 0 }, at: 1 } }, kaynak: 'lk' });
        assert.deepEqual([karar.durum, /kontrol lotlarına bölündü/.test(karar.govde.mesaj ?? '')], [409, true], JSON.stringify(karar.govde));
        const id = `rq-lot-${r.emirId}`;
        const numune = await istek<{ mesaj?: string }>(operator, 'POST', `/arkon/belgeler/requests/${id}/yaz`, { taban: null, govde: { id, pkgId: k, machine: r.ikinci, status: 'waiting', at: Date.now() }, kaynak: 'lk' });
        assert.deepEqual([numune.durum, /kontrol lotlarına bölündü/.test(numune.govde.mesaj ?? '')], [409, true], JSON.stringify(numune.govde));
        assert.deepEqual(await izler(k), [0, 0, 0, 0]);
      });

      const adimDurumu = async (k: string) => (await ortam!.sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [adimi(k)]))!.durum;
      const emirSurumu = async (id: number) => (await ortam!.sahip.tek<{ surum: number }>('SELECT surum::int AS surum FROM uretim_emri WHERE id = $1', [id]))!.surum;

      test('reddedilen lotun kırmızısı duran parça sayılmaz: parçası gelmemiş öteki lota karar verilemez; reddedilen lotun kendisi yeniden sunulur', async () => {
        const { r, k, stok, nolar: [n1, n2] } = await lotlu([10, 10]);
        await ortam!.sahip.sorgu('UPDATE stok_bakiye SET miktar = 10 WHERE parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $1) AND miktar = 20', [r.emirId]);
        const ret = await ver(r.emirId, k, { ...RET, parti: n1, lotAdedi: 10 });
        assert.deepEqual([ret.durum, await stok()], [200, 'red=10'], JSON.stringify(ret.govde));
        assert.deepEqual((await oku(r.emirId, k)).map((l) => l.gelmeyen), [0, 10], 'reddedilen lotun kendi parçası istasyondadır');
        for (const g of [RET, {}]) {
          const c = await ver(r.emirId, k, { ...g, parti: n2, lotAdedi: 10, kabulAdedi: 10 });
          assert.deepEqual([c.durum, c.govde.mesaj], [409, 'Bu lotun 10 parçası daha gelmedi; hepsi istasyona gelince karar verilir.']);
        }
        const c = await ver(r.emirId, k, { parti: n1, lotAdedi: 10, kabulAdedi: 10, onceki: ret.govde.karar!.no });
        await ilkParcaOnay(r.emirId);
        assert.deepEqual([c.durum, c.govde.sayilan, await saglam(k)], [200, 10, 10], JSON.stringify(c.govde));
      });

      test('şartlı kabul edilmiş parça istasyondadır: lotlar kabul edilir; ret yalnız serbest parçayı kırmızıya alır', async () => {
        const sartli = async (emirId: number, adet: number): Promise<void> => {
          const { id } = (await ortam!.sahip.tek<{ id: number }>("UPDATE stok_bakiye SET kalite_durumu = 'sartli', miktar = $2 WHERE miktar = 20 AND parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $1) RETURNING id::int", [emirId, adet]))!;
          if (adet < 20) await ortam!.sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) SELECT malzeme_id, konum_id, parti_id, statu_id, 20 - $2::int, now() FROM stok_bakiye WHERE id = $1', [id, adet]);
        };
        const hepsi = await lotlu([10, 10]);
        await sartli(hepsi.r.emirId, 20);
        for (const parti of hepsi.nolar) {
          const c = await ver(hepsi.r.emirId, hepsi.k, { parti, lotAdedi: 10, kabulAdedi: 10 });
          assert.deepEqual([c.durum, c.govde.sayilan], [200, 10], JSON.stringify(c.govde));
        }
        await ilkParcaOnay(hepsi.r.emirId);
        assert.equal(await saglam(hepsi.k), 20);

        for (const [once, sonra] of [[{}, RET], [RET, {}]] as const) {
          const { r, k, stok, nolar: [n1, n2] } = await lotlu([10, 10]);
          await sartli(r.emirId, 10);
          for (const [parti, g] of [[n1, once], [n2, sonra]] as const) {
            const c = await ver(r.emirId, k, { ...g, parti, lotAdedi: 10, kabulAdedi: 0 });
            assert.equal(c.durum, 200, JSON.stringify(c.govde));
          }
          assert.equal(await stok(), 'red=10 sartli=10');
        }
      });

      test('istasyonu sonradan kalite dışına alınan operasyon yeniden bölünmez, lotları birleştirilir', async () => {
        const { r, k } = await lotlu([10, 10]);
        await ortam!.sahip.sorgu("UPDATE istasyon SET tip = 'montaj' WHERE id = $1", [r.ikinciId]);
        assert.equal((await bol(r.emirId, k, [8, 12])).durum, 409);
        assert.equal((await bolmeHali(r.emirId, k))!.bolunmus, true);
        const c = await birlestir(r.emirId, k);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        assert.equal(await bolmeHali(r.emirId, k), null);
      });

      test('parçası stokta izlenmeyen işte lotların kabulü ve reddi stoktan bağımsız yürür', async () => {
        const r = await rotaliEmirKur(), [ie1, ie2] = (await isEmriIdleri(r.emirId)) as [number, number], k = ieKimligi(ie2);
        await ortam!.sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [r.ikinciId]);
        await yayinla(ieKimligi(ie1));
        await terminaldenYaz(ieKimligi(ie1), r.ilk, 'events', { state: 'running' });
        await terminaldenYaz(ieKimligi(ie1), r.ilk, 'counts', { kind: 'good', delta: 20 });
        await ilkParcaOnay(r.emirId);
        await terminaldenYaz(ieKimligi(ie1), r.ilk, 'events', { state: 'done' });
        await yayinla(k);
        await terminaldenYaz(k, r.ikinci, 'events', { state: 'running' });
        assert.equal((await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1', [r.emirId]))!.n, 0);
        assert.equal((await bol(r.emirId, k, [10, 10])).durum, 200);
        const [n1, n2] = await lotNolari(r.emirId, k);
        const c1 = await ver(r.emirId, k, { ...RET, parti: n1, lotAdedi: 10 });
        const c2 = await ver(r.emirId, k, { parti: n2, lotAdedi: 10, kabulAdedi: 10 });
        assert.deepEqual([c1.durum, c1.govde.karar?.redde, c2.durum, c2.govde.sayilan], [200, '0', 200, 10], JSON.stringify([c1.govde, c2.govde]));
        await ilkParcaOnay(r.emirId);
        assert.equal(await saglam(k), 10);
      });

      test('bitişi geri alma eksik biten lotu açar, bitişten sonra yazılan karar bunu değiştirmez; eksik yoksa en son bitirilen açılır', async () => {
        const bitir = async (x: Awaited<ReturnType<typeof lotlu>>, sira: readonly (readonly [number, number, number?])[]): Promise<void> => {
          for (const [i, adet, hurda = 0] of sira) {
            await terminaldenYaz(x.lk[i]!, x.r.ikinci, 'events', { state: 'running' });
            await terminaldenYaz(x.lk[i]!, x.r.ikinci, 'counts', { kind: 'good', delta: adet });
            if (hurda > 0) await terminaldenYaz(x.lk[i]!, x.r.ikinci, 'counts', { kind: 'scrap', delta: hurda, reason: hurdaKodu });
            await ilkParcaOnay(x.r.emirId);
            await terminaldenYaz(x.lk[i]!, x.r.ikinci, 'events', { state: 'done' });
            await sonucYaz(x.lk[i]!, { state: 'done', good: adet, scrap: hurda });
          }
          assert.equal(await adimDurumu(x.k), 'tamam');
          // Sonuç belgesi bitişten sonra yeniden yazılır: ilk lotun belgesi en yenisi olur.
          const c = await ver(x.r.emirId, x.k, { parti: x.nolar[0], lotAdedi: 10, kabulAdedi: 0 });
          assert.equal(c.durum, 200, JSON.stringify(c.govde));
        };
        for (const [sira, beklenen] of [
          [[[0, 10], [1, 6]], ['done', 'paused']], [[[1, 6], [0, 10]], ['done', 'paused']], [[[0, 7], [1, 6]], ['paused', 'paused']], [[[0, 10], [1, 6, 4]], ['done', 'paused']],
        ] as const) {
          const x = await lotlu([10, 10]);
          await bitir(x, sira);
          const c = await geriAl(yonetici, x.r.emirId, adimi(x.k));
          assert.equal(c.durum, 200, JSON.stringify(c.govde));
          assert.notEqual(await adimDurumu(x.k), 'tamam');
          assert.deepEqual(await Promise.all(x.lk.map(async (l) => (await sonucBelgesi(l))?.['state'])), beklenen, JSON.stringify(sira));
          if (beklenen[0] === 'paused' || sira[1][2] !== undefined) continue;
          assert.equal((await say(x.lk[1]!, x.r.ikinci, 4)).durum, 200, 'kalan sayım açılan lota yazılır');
          await ilkParcaOnay(x.r.emirId);
          assert.equal(await saglam(x.k), 20);
        }
      });

      test('önceki operasyondan eksik gelen parça lotların sonundan düşer; karar verilen lotun adedi o anda sabitlenir', async () => {
        const { r, k, nolar: [n1, n2] } = await lotlu([10, 10]);
        await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET saglam_adet = 17 WHERE id = (SELECT min(id) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [r.emirId]);
        const adetler = async () => (await oku(r.emirId, k)).map((l) => l.adet);
        assert.deepEqual(await adetler(), [10, 7]);
        const c = await ver(r.emirId, k, { parti: n2, lotAdedi: 7, kabulAdedi: 7 });
        assert.deepEqual([c.durum, c.govde.sayilan], [200, 7], JSON.stringify(c.govde));
        assert.deepEqual(await adetler(), [10, 7], 'karar öteki lotu küçültmez');
        assert.equal((await ver(r.emirId, k, { parti: n1, lotAdedi: 10, kabulAdedi: 10 })).durum, 200);
        await ilkParcaOnay(r.emirId);
        assert.equal(await saglam(k), 17);
      });

      test('emir bölününce karara bağlanmış lot üst işte kalır, adet öteki lotların sonundan düşer; kolun operasyonu tek lottur', async () => {
        const { r, k, nolar: [n1] } = await lotlu([8, 8, 4], true);
        assert.equal((await ver(r.emirId, k, { parti: n1, lotAdedi: 8, kabulAdedi: 0 })).durum, 200);
        const kolAyir = async (adet: number) => istek<{ mesaj?: string; altEmirId?: number }>(yonetici, 'POST', `/adimli-emirler/${r.emirId}/bol`, { adimSira: 2, adet, birlesmeOpNo: 30, surum: await emirSurumu(r.emirId) });
        const cok = await kolAyir(13);
        assert.deepEqual([cok.durum >= 400, cok.govde.mesaj], [true, 'Kontrol lotu karara bağlanmış parça ayrılamaz; en çok 12 adet ayrılabilir.']);
        assert.deepEqual((await oku(r.emirId, k)).map((l) => l.adet), [8, 8, 4]);
        const c = await kolAyir(6);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        assert.deepEqual((await oku(r.emirId, k)).map((l) => [l.parti === n1, l.adet, l.kararlar.length]), [[true, 8, 1], [false, 6, 0]]);
        await adetlerAyni(r.emirId, k);
        const [kolAdimi] = await isEmriIdleri(c.govde.altEmirId!);
        const lotSayisi = (await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_kontrol_lotu WHERE is_emri_id = $1', [kolAdimi]))!.n;
        assert.equal(lotSayisi, 0);
      });

      test('emir partilere dağıtılınca karara bağlanmış lot ana işte kalır; yalnız öteki lotların adedi dağıtılır', async () => {
        const { r, k, nolar: [n1] } = await lotlu([8, 8, 4]);
        assert.equal((await ver(r.emirId, k, { parti: n1, lotAdedi: 8, kabulAdedi: 0 })).durum, 200);
        const dagit = async (adetler: number[]) => istek<{ mesaj?: string }>(yonetici, 'POST', `/adimli-emirler/${r.emirId}/partilere-dagit`, { surum: await emirSurumu(r.emirId), partiler: adetler.map((adet) => ({ adet })) });
        const cok = await dagit([8, 12]);
        assert.deepEqual([cok.durum >= 400, /Kontrol lotu karara bağlanmış parça ayrılamaz; en çok 12/.test(cok.govde.mesaj ?? '')], [true, true], JSON.stringify(cok.govde));
        const c = await dagit([5, 7]);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        assert.deepEqual((await oku(r.emirId, k)).map((l) => [l.parti, l.adet]), [[n1, 8]]);
        assert.equal((await ortam!.sahip.tek<{ u: boolean }>('SELECT ust_kayit AS u FROM uretim_emri WHERE id = $1', [r.emirId]))!.u, false, 'ana işte üretilecek lot var');
      });

      test('masaüstünden lotu söylenmeyen sayım ve sayım düzeltmesi reddedilir', async () => {
        const { r, k, lk: [l1] } = await lotlu([10, 10]);
        assert.equal((await say(l1!, r.ikinci, 6)).durum, 200);
        await ilkParcaOnay(r.emirId);
        const sayimId = (await ortam!.sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM uretim_sayimi WHERE is_emri_id = $1', [adimi(k)]))!.id;
        const duzelt = await istek<{ mesaj?: string }>(yonetici, 'POST', `/adimli-emirler/${r.emirId}/elle-duzeltme`, { sayimId, adet: 4, hurdaNedeniId: null, neden: 'ORN düzeltme' });
        assert.deepEqual([duzelt.durum, duzelt.govde.mesaj], [409, 'Bu operasyon kontrol lotlarına bölündü; kaydı lotun kartından girin.']);
        const makineId = (await makinesi(adimi(k))).id;
        const elle = await istek<{ mesaj?: string }>(yonetici, 'POST', `/adimli-emirler/${r.emirId}/elle-hareket`, {
          isEmriId: adimi(k), baslangic: null, bitis: null, saglam: 2, hurda: 0, hurdaNedeniId: null, operatorId, makineId, not: null, engelOnayi: true,
        });
        assert.deepEqual([elle.durum, elle.govde.mesaj], [409, 'Bu operasyon kontrol lotlarına bölündü; kaydı lotun kartından girin.']);
        assert.equal(await saglam(k), 6);
      });

      test('sıkılık geçmişine bölünmüş iş bir kez girer: lot kaydı işin kaçıncı lotu olduğunu taşır', async () => {
        const { r, k, nolar } = await lotlu([10, 10]);
        for (const parti of nolar) assert.equal((await ver(r.emirId, k, { parti, lotAdedi: 10, kabulAdedi: 10 })).durum, 200);
        const kayitlar = (await ortam!.sahip.sorgu<{ l: object }>("SELECT govde->'emirLotu' AS l FROM kalite_merkezi_belge WHERE koleksiyon = 'lot' AND govde->>'uretimEmriId' = $1 ORDER BY govde->>'no'", [String(r.emirId)])).map((x) => x.l);
        assert.deepEqual(kayitlar, nolar.map((no, i) => ({ isEmriId: adimi(k), no, sayi: 2, sira: i + 1 })));
      });
    });
  });

  // 4367: opun Kalite Merkezi AQL lot kuralı terminalin lot planını ve lot kararını belirler; kuralsız op genel ayarda kalır.
  // 20 adet: genel ayar (II, majör 1,0) n 13, Ac 0; kural (II, majör ve minör 6,5) n 8, Ac 1. Majör 1 kusur kuralla Kabul, genelle Ret olurdu.
  test('4367: kalite istasyonunun lot planı ve lot kararı opun AQL kuralından; kuralsız op genel ayarda', async () => {
    const r = await rotaliEmirKur();
    await ortam!.sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [r.ikinciId]);
    const [ie1, ie2] = (await isEmriIdleri(r.emirId)) as [number, number];
    const gkk = (await ortam!.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK'"))!.id;
    // Test danışma 2: aynı parça ve adette iki kalite opu; kuralsız op 10'un planı kurallı op 20'ye geçmemeli (önbellek anahtarı op'u taşır).
    await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_tipi_id = $2 WHERE id = ANY($1::int[])', [[ie1, ie2], gkk]);
    const kimlik = ieKimligi(ie2);
    const aql = async () => ((await paketler()).get(kimlik)!.govde['tmi'] as { aql: { n: number; ac: number; seviye: string } }).aql;
    assert.deepEqual(await aql().then((a) => [a.n, a.ac]), [13, 0], 'kuralsız: genel ayar');
    const kural = { kimlik: 'q', ne: 'aql', kim: ['kalite'], balonlar: 'hepsi', aql: { seviye: 'II', kr: '%100', mj: '6.5', mn: '6.5' } };
    await ortam!.sahip.sorgu('INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id) VALUES ($1, 20, $2::jsonb, $3)', [r.kart, JSON.stringify([kural]), yoneticiId]);
    assert.deepEqual(await aql().then((a) => [a.n, a.ac]), [8, 1], 'kurallı op');
    const aql1 = ((await paketler()).get(ieKimligi(ie1))!.govde['tmi'] as { aql: { n: number } }).aql;
    assert.equal(aql1.n, 13, 'aynı parça ve adetteki kuralsız op genel ayarda kalır');
    const taslak = (await paketler()).get(kimlik)!.govde;
    assert.equal((await paketYaz(kimlik, null, { ...taslak, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }] })).durum, 200);
    const c = await istek(yonetici, 'POST', `/arkon/belgeler/results/${kimlik}/yaz`, {
      taban: 0, govde: { id: kimlik, meas: {}, pins: [], lotKarari: { karar: 'kabul', bulunan: { Kritik: 0, Majör: 1, Minör: 0 }, at: 1 } }, kaynak: 'lk',
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const lot = await ortam!.sahip.tek<{ govde: Record<string, unknown> }>(
      "SELECT govde FROM kalite_merkezi_belge WHERE koleksiyon = 'lot' AND govde->>'uretimEmriId' = $1", [String(r.emirId)]);
    assert.equal(lot?.govde['karar'], 'Kabul');
    const majör = (lot?.govde['plan'] as Record<string, { n: number; ac: number; re: number; aql: string }>)['Majör'];
    assert.deepEqual([majör?.n, majör?.ac, majör?.re, majör?.aql], [8, 1, 2, '6.5']);
  });

  // 4999: açık emir eski OP numarasını korur. Rota yeniden dizilmiş gibi iki adımın operasyonu değiş tokuş edilir: OP 20 adımı planın operasyonudur.
  test('4999: rota yeniden dizilince açık emrin ilk parça gereği, numune planı, lot planı ve lot kararı adımın operasyonundan; numarası tutan adım planı almaz', async () => {
    const r = await rotaliEmirKur({ ilkParcasizOp: 10 });
    const [ie1, ie2] = (await isEmriIdleri(r.emirId)) as [number, number];
    const kurallar = [{ kimlik: 'a', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true }, { kimlik: 'q', ne: 'aql', kim: ['kalite'], balonlar: 'hepsi', aql: { seviye: 'II', kr: '%100', mj: '6.5', mn: '6.5' } }];
    await ortam!.sahip.sorgu('INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id) VALUES ($1, 10, $2::jsonb, $3)', [r.kart, JSON.stringify(kurallar), yoneticiId]);
    const plan = (await ortam!.sahip.tek<{ surum: number }>('SELECT surum FROM kalite_merkezi_numune_plani WHERE malzeme_no = $1', [r.kart]))!;
    const kimlikler = (await ortam!.sahip.sorgu<{ id: number }>('SELECT id FROM rota_op_numarasi WHERE malzeme_id = $1 AND op_no IN (10, 20) ORDER BY op_no', [r.kart])).map((x) => x.id);
    assert.equal(kimlikler.length, 2);
    await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_id = CASE id WHEN $1 THEN $3::int ELSE $4::int END WHERE id IN ($1, $2)', [ie1, ie2, kimlikler[1], kimlikler[0]]);

    const isler4999 = [ie1, ie2].map((id, i) => ({ id, malzemeNo: r.kart, opNo: (i + 1) * 10, kaynakRotaRevizyonId: null, istasyonTipi: 'talasli' as const }));
    assert.deepEqual([...await vt().tx((db) => ilkParcaIsteyenler(db, isler4999))], [ie2], 'üretim panosu');
    const numune = { kmNumune: { surum: plan.surum }, samp: [{ id: 'a', when: 'first', who: ['q'], items: 'all', gate: true }] };
    const taslak = async (ie: number) => (await paketler()).get(ieKimligi(ie))!.govde;
    const yayin = { status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }] };
    const t2 = await taslak(ie2);
    assert.deepEqual(t2['rules'], { q: { firstPiece: true } });
    assert.equal((await paketYaz(ieKimligi(ie1), null, { ...await taslak(ie1), ...yayin, ...numune })).durum, 403, 'plan bu adımın operasyonunun değil');
    const y2 = await paketYaz(ieKimligi(ie2), null, { ...t2, ...yayin, ...numune });
    assert.equal(y2.durum, 200, JSON.stringify(y2.govde));

    await ortam!.sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [r.ikinciId]);
    const gkk = (await ortam!.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK'"))!.id;
    await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_tipi_id = $2 WHERE id = ANY($1::int[])', [[ie1, ie2], gkk]);
    const n = async (ie: number) => ((await taslak(ie))['tmi'] as { aql: { n: number } }).aql.n;
    assert.deepEqual([await n(ie1), await n(ie2)], [13, 8], 'lot planı: genel ayar, planın kuralı');
    const kimlik = ieKimligi(ie2);
    const c = await istek(yonetici, 'POST', `/arkon/belgeler/results/${kimlik}/yaz`, {
      taban: 0, govde: { id: kimlik, meas: {}, pins: [], lotKarari: { karar: 'kabul', bulunan: { Kritik: 0, Majör: 1, Minör: 0 }, at: 1 } }, kaynak: 'lk',
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  });

  // 5682: emrin kendi numune planı. Yayınlanmış paket yeniden gönderilmeden planı ve ilk parça gereğini okur; başka emre şablonla geçmez.
  test('5682: emre özel numune planı yayınlanmış pakette canlı okunur, elle değiştirilemez, başka emre geçmez; bırakılınca parçanın planı gelir', async () => {
    const r = await rotaliEmirKur(), [ie1] = (await isEmriIdleri(r.emirId)) as [number];
    const yol = (emir: number, ie: number) => `/kalite-merkezi/uretim-emirleri/${emir}/adimlar/${ie}/numune-plani`;
    const planYaz = async (g: object, emir = r.emirId, ie = ie1) => {
      const c = await istek<{ emir: unknown; parca: { surum: number } | null; etkilenen: number }>(yonetici, 'POST', yol(emir, ie), { hedef: 'emir', kurallar: null, emirSurumu: null, parcaSurumu: null, ...g });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde;
    };
    const her = (n: number) => ({ kimlik: 'h', ne: 'her', n, kim: ['operator'], balonlar: 'hepsi' });
    const ilk = { kimlik: 'i', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true };
    const oku = async (ie: number) => { const g = (await paketler()).get(ieKimligi(ie))!.govde; return [((g['samp'] ?? []) as { when: string; n?: number }[]).map((k) => k.n ?? k.when), g['kmNumune'] ?? null, (g['rules'] as { q?: { firstPiece?: boolean } }).q?.firstPiece]; };

    const taslak = (await paketler()).get(ieKimligi(ie1))!.govde;
    assert.equal((await paketYaz(ieKimligi(ie1), null, { ...taslak, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }] })).durum, 200);
    assert.equal((await oku(ie1))[2], true, 'rotanın ilk parça seçimi');
    await planYaz({ kurallar: [her(3)] });
    assert.deepEqual(await oku(ie1), [[3], { surum: 1, emir: true }, false], 'yeniden gönderilmeden');
    assert.ok(await sonPaketIletisi(ieKimligi(ie1)), 'açık terminal haber alır');
    await planYaz({ kurallar: [ilk, her(4)], emirSurumu: 1 });
    assert.deepEqual(await oku(ie1), [['first', 4], { surum: 2, emir: true }, true]);

    const kayitli = (await paketler()).get(ieKimligi(ie1))!;
    const bozuk = await paketYaz(ieKimligi(ie1), kayitli.surum, { ...kayitli.govde, samp: [] });
    assert.equal(bozuk.durum === 200 ? (await oku(ie1))[0]!.toString() : 'red', bozuk.durum === 200 ? 'first,4' : 'red', 'paketten değiştirilemez');
    assert.equal((await paketYaz(ieKimligi(ie1), (await paketler()).get(ieKimligi(ie1))!.surum, { ...kayitli.govde, publishedAt: Date.now(), note: 'ORN' })).durum, 200, 'öteki alanlar yazılır');

    const r2 = await rotaliEmirKur({ kart: r.kart }), [ie2] = (await isEmriIdleri(r2.emirId)) as [number];
    assert.deepEqual((await paketler()).get(ieKimligi(ie2))!.govde['steps'], [{ id: 's1' }], 'yayınlanmış paket yeni işin şablonudur');
    assert.deepEqual((await oku(ie2)).slice(0, 2), [[], null], 'şablondan sızmaz');
    const p = await planYaz({ hedef: 'parca', kurallar: [her(7)] }, r2.emirId, ie2);
    assert.deepEqual([p.emir, p.parca?.surum, p.etkilenen], [null, 1, 0], 'kendi planı olan emir etkilenmez');
    assert.deepEqual((await oku(ie1))[0], ['first', 4]);
    assert.equal((await planYaz({ emirSurumu: 2 })).etkilenen, 1, 'plansız öteki emir etkilenir');
    assert.deepEqual((await oku(ie1)).slice(0, 2), [[7], { surum: 1 }], 'emrin planı bırakılınca parçanınki');
  });

  test('5682: emre özel plan varken parçaya yazınca emrin planı bırakılır; terminal haber alır; gönderilmiş işin eski planı söylenir', async () => {
    interface Plan { emir: { surum: number; kurallar: { n?: number }[] | null } | null; parca: { surum: number; kurallar: { n?: number }[] } | null; etkilenen: number }
    const r = await rotaliEmirKur(), r2 = await rotaliEmirKur({ kart: r.kart }), r3 = await rotaliEmirKur({ kart: r.kart });
    const isler5682 = new Map<number, number>();
    for (const x of [r, r2, r3]) isler5682.set(x.emirId, (await isEmriIdleri(x.emirId))[0]!);
    const yol = (emir: number) => `/kalite-merkezi/uretim-emirleri/${emir}/adimlar/${isler5682.get(emir)!}/numune-plani`;
    const her = (n: number) => ({ kimlik: 'h', ne: 'her' as const, n, kim: ['operator' as const], balonlar: 'hepsi' as const });
    const yaz = async (emir: number, g: object) => (await istek(yonetici, 'POST', yol(emir), { hedef: 'emir', kurallar: null, emirSurumu: null, parcaSurumu: null, ...g })).durum;
    const plan = async (emir: number) => (await istek<Plan>(yonetici, 'GET', yol(emir))).govde;
    const ozet = async () => { const x = await plan(r.emirId); return [x.emir?.surum ?? null, x.emir?.kurallar?.[0]?.n ?? null, x.parca?.surum ?? null, x.parca?.kurallar[0]?.n ?? null]; };
    assert.equal(await yaz(r2.emirId, { hedef: 'parca', kurallar: [her(7)] }), 200);
    assert.equal(await yaz(r.emirId, { kurallar: [her(3)] }), 200);
    assert.equal(await yaz(r.emirId, { hedef: 'parca', kurallar: [her(9)], emirSurumu: 1, parcaSurumu: 99 }), 409);
    assert.equal(await yaz(r.emirId, { hedef: 'parca', kurallar: [her(9)], emirSurumu: 5, parcaSurumu: 1 }), 409);
    assert.deepEqual(await ozet(), [1, 3, 1, 7], 'reddedilen yazma iki planı da değiştirmez');

    assert.equal((await plan(r.emirId)).etkilenen, 2);
    assert.equal(await yaz(r2.emirId, { kurallar: [her(2)], parcaSurumu: 1 }), 200);
    assert.equal((await plan(r.emirId)).etkilenen, 1, 'kendi planı olan emir sayılmaz');
    assert.equal(await yaz(r.emirId, { hedef: 'parca', kurallar: [her(9)], emirSurumu: 1, parcaSurumu: 1 }), 200);
    assert.deepEqual(await ozet(), [2, null, 2, 9], 'emrin planı bırakılır, parçanınki geçer');

    const iletiler = async () => (await ortam!.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM arkon_ileti WHERE govde->>'store' = 'pkgs' AND govde->>'id' = $1", [ieKimligi(isler5682.get(r.emirId)!)]))!.n;
    const once = await iletiler();
    assert.equal(await yaz(r.emirId, { kurallar: [her(6)], emirSurumu: 2 }), 200);
    assert.ok(await iletiler() > once, 'plan yazılınca terminale yeni ileti gider');

    const eski = async (emir: number) => (await istek<{ adimlar: { terminalEski: boolean }[] }>(yonetici, 'GET', `/kalite-merkezi/uretim-emirleri/${emir}`)).govde.adimlar[0]!.terminalEski;
    const kimlik = ieKimligi(isler5682.get(r3.emirId)!), taslak = (await paketler()).get(kimlik)!.govde;
    const c = await paketYaz(kimlik, null, { ...taslak, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }], kmNumune: { surum: 2 }, samp: kmNumuneKurallari({ kurallar: [her(9)] }) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await eski(r3.emirId), false);
    assert.equal(await yaz(r3.emirId, { hedef: 'parca', kurallar: [her(8)], parcaSurumu: 2 }), 200);
    assert.deepEqual([await eski(r3.emirId), await eski(r.emirId)], [true, false], 'gönderilmiş iş eski planla duruyor; emre özel planlı iş değil');
  });

  // 4367 D5: opun kuralı yoksa emrin müşterisinin AQL'i (Kalite Merkezi Ayarlar listesi) terminalin lot planını ve lot kararını belirler.
  // 20 adet, müşteri II majör ve minör 6,5: n 8, Ac 1 (genel ayar n 13, Ac 0). Majör 1 kusur müşteri kuralıyla Kabul.
  test('4367 D5: kalite istasyonunun lot planı ve lot kararı emrin müşterisinin AQL\'inden; listede yoksa genel ayar', async () => {
    const r = await rotaliEmirKur();
    await ortam!.sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [r.ikinciId]);
    const [, ie2] = (await isEmriIdleri(r.emirId)) as [number, number];
    const gkk = (await ortam!.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK'"))!.id;
    await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_tipi_id = $2 WHERE id = $1', [ie2, gkk]);
    const kimlik = ieKimligi(ie2);
    const aql = async () => ((await paketler()).get(kimlik)!.govde['tmi'] as { aql: { n: number; ac: number } }).aql;
    const tek = async (sql: string, p: unknown[]): Promise<number> => (await ortam!.sahip.tek<{ id: number }>(sql, p))!.id;
    const firma = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Musteri Terminal', 'musteri', $1) RETURNING id", [yoneticiId]);
    const siparis = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ('SS-ORN-43675', 'onayli', $1, current_date, current_date + 30, 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]);
    const satir = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 20, 1) RETURNING id', [siparis, r.kart]);
    await ortam!.sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [r.emirId, satir]);
    const ayar = (liste: unknown[]) => ortam!.sahip.sorgu(
      `INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('settings', 'genel', $1::jsonb, $2)
       ON CONFLICT (koleksiyon, kimlik) DO UPDATE SET govde = EXCLUDED.govde`, [JSON.stringify({ musteriAql: liste }), yoneticiId]);
    try {
      await ayar([{ firmaId: firma + 1000, firma: 'ORN Baska', seviye: 'II', kritik: '%100', major: '6.5', minor: '6.5' }]);
      assert.deepEqual(await aql().then((a) => [a.n, a.ac]), [13, 0], 'emrin müşterisi listede yok: genel ayar');
      await ayar([{ firmaId: firma, firma: 'ORN Musteri Terminal', seviye: 'II', kritik: '%100', major: '6.5', minor: '6.5' }]);
      assert.deepEqual(await aql().then((a) => [a.n, a.ac]), [8, 1], 'müşterinin AQL\'i');
      const taslak = (await paketler()).get(kimlik)!.govde;
      assert.equal((await paketYaz(kimlik, null, { ...taslak, status: 'published', steps: [{ id: 's1' }], plan: [{ id: 1 }] })).durum, 200);
      const c = await istek(yonetici, 'POST', `/arkon/belgeler/results/${kimlik}/yaz`, {
        taban: 0, govde: { id: kimlik, meas: {}, pins: [], lotKarari: { karar: 'kabul', bulunan: { Kritik: 0, Majör: 1, Minör: 0 }, at: 1 } }, kaynak: 'lk',
      });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const lot = await ortam!.sahip.tek<{ govde: Record<string, unknown> }>(
        "SELECT govde FROM kalite_merkezi_belge WHERE koleksiyon = 'lot' AND govde->>'uretimEmriId' = $1", [String(r.emirId)]);
      assert.equal(lot?.govde['karar'], 'Kabul');
      const majör = (lot?.govde['plan'] as Record<string, { n: number; ac: number; aql: string }>)['Majör'];
      assert.deepEqual([majör?.n, majör?.ac, majör?.aql], [8, 1, '6.5']);
    } finally {
      await ortam!.sahip.sorgu("DELETE FROM kalite_merkezi_belge WHERE koleksiyon = 'settings' AND kimlik = 'genel'");
    }
  });

  // 3337-2 a: terminal yolları başlatmaya kartı taşır (ic cagri tasimaz). Kayıt denetçisi başlatma olayının kartını yazar.
  test('3337-2 a: Arkon "running" kaydının kartı başlatmaya gider; makine devralma reddedilen kaydın kartını kullanır', async () => {
    const gelen: (BaslatmaKarti | undefined)[] = [];
    const birak = baslatmaDenetle(async (_db, o) => { gelen.push(o.kart); return null; });
    try {
      const r = await rotaliEmirKur({ plansiz: true });
      await paketiKaydet(r.emirId, r.ilk);
      const sahip = ortam!.sahip;
      await sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['YNS-RK-']);
      const kimlik = `yns-rk-${(sayac += 1)}`;
      const hm = (await sahip.tek<{ no: number }>(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
         VALUES ($1, 'hammadde', 'YNS-RK-', $2, 'aktif', $3, $4, $4) RETURNING no`,
        [kimlik, sayac, JSON.stringify({ id: kimlik, com: { ad: 'Deneme çubuk' } }), yoneticiId]))!.no;
      const lot = (await sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3) RETURNING id', [hm, yoneticiId, `LT-${kimlik}`]))!.id;
      const kart = (await sahip.tek<{ id: number }>(
        'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id) VALUES ($1, 1, $2, $3, $4) RETURNING id', [r.emirId, hm, lot, yoneticiId]))!.id;
      // Makineyi başka bir iş tutar: kartla gelen başlatma "makine dolu" reddi alır, devralma o kaydın kartıyla başlatır.
      istasyonId = r.ilkId;
      const tutan = await emirAc();
      const makine = r.makineKodlari[0]!;
      const tutanOlay = olay(tutan, 'running', { mcs: [makine] });
      await olayEkle(operator, tutanOlay);
      assert.equal((await yansima(tutanOlay.cid))?.sonuc, 'yazildi');
      const op2 = await operatorKur(`rk${sayac}`);
      const basla = olay(r.emirId, 'running', { machine: r.ilk, mcs: [makine], refakatPartisiId: kart });
      const red = (await olayEkle(op2, basla)).govde.reddedilen[0];
      assert.ok(red?.makineDolu, JSON.stringify(red));
      gelen.length = 0;
      const devral = await istek(op2, 'POST', '/arkon/makine-devral', { emirId: r.emirId, kullanimId: red.makineDolu.doluOlan.kullanimId, cid: basla.cid });
      assert.equal(devral.durum, 200, JSON.stringify(devral.govde));
      assert.deepEqual(gelen.at(-1), { refakatPartisiId: kart, gerekce: null }, 'devralma reddedilen kaydın kartıyla başlattı');
      const iz = await vt().sorgu<{ refakat_partisi_id: number | null }>('SELECT refakat_partisi_id FROM stok_refakat_baslatma WHERE uretim_emri_id = $1', [r.emirId]);
      assert.deepEqual(iz.map((x) => x.refakat_partisi_id), [kart]);
      // Kartsız "running" de kart alanını taşır (ikisi de null); iç çağrı taşımaz.
      const r2 = await rotaliEmirKur();
      await paketiKaydet(r2.emirId, r2.ilk);
      gelen.length = 0;
      const kartsiz = olay(r2.emirId, 'running', { machine: r2.ilk });
      assert.equal((await ekle(operator, 'events', kartsiz)).durum, 200);
      assert.equal((await yansima(kartsiz.cid))?.sonuc, 'yazildi', JSON.stringify(await yansima(kartsiz.cid)));
      assert.deepEqual(gelen, [{ refakatPartisiId: null, gerekce: null }]);
    } finally {
      birak();
    }
  });
});
