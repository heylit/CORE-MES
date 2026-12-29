import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type { SmartesGonderCevabi, SmartesGonderimOnizlemesi } from '#paylasilan/sozlesme/smartes-elle-gonderim.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { emirBaslat, emirIptalEt, uretimEmriAc } from '../../uretim-emirleri/disari.ts';
import { VARSAYILAN_AD_ALANI } from '../ayar.ts';
import { smartesIstemcisiKur } from '../istemci.ts';
import { gonderimTetiginiSifirla, gonderimTiki } from '../isler.ts';
import { sahteSmartesAc, type SahteSmartes } from '../sahte-smartes.ts';
import { emirDurumlari, gidenEmirleri, gonderimTuru, type TurOrtami, yeniBekleyenBellegi, yeniOkumaBellegi } from '../servis.ts';
import { gonderimFarklari } from './kurallar.ts';
import { gonderimIste, gonderimOnizle } from './servis.ts';

// 5099: iş emri SmartES'e kişi isteyince gider. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const DK = 60_000;

describe('5099 SmartES\'e elle gönderim (gerçek PostgreSQL, sahte SmartES)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  let [yonetici, okuyucu] = ['', ''];
  let [yoneticiId, projeId, tipId, merkezId, sayac] = [0, 0, 0, 0, 0];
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
  const haller = async (emirId: number) => (await onizle(emirId)).adimlar.map((a) => a.hal);
  const rozet = async (emirId: number): Promise<SmartesEmirDurumlariCevabi['emirler'][number]> => (await o().vt.tx((db) => emirDurumlari(db, [emirId], turOrtami().istemci))).emirler[0]!;
  const istekler = (isEmriId: number) => o().sahip.sorgu<{ durum: string; ileti: string | null }>('SELECT durum, ileti FROM smartes_istek WHERE is_emri_id = $1 ORDER BY id', [isEmriId]);
  const komut = async (is: (...g: Parameters<typeof emirIptalEt>) => Promise<unknown>, emirId: number): Promise<void> => { await o().vt.tx(async (db) => is(db, (await kullaniciYukle(db, yoneticiId))!, emirId)); };

  async function istasyonAc(eslemeli = true): Promise<{ istasyonId: number; makineId: number }> {
    sayac += 1;
    const istasyonId = (await tamam<{ id: number }>('POST', '/istasyonlar', { kod: `ORNI${String(sayac)}`, ad: 'ORN istasyon', isMerkeziId: merkezId, tip: 'talasli' })).id;
    const makineId = (await kimlik('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [`ORNM${String(sayac)}`, istasyonId])).id;
    if (eslemeli) await tamam('POST', '/smartes/eslemeler/ata', { tur: 'istasyon', tmiId: istasyonId, smartesKod: `ORNS${String(sayac)}`, surum: null });
    return { istasyonId, makineId };
  }
  async function emirKur(adimSayisi = 2, eslemeli = true): Promise<{ id: number; adimlar: number[]; istasyonId: number; makineId: number }> {
    const { istasyonId, makineId } = await istasyonAc(eslemeli);
    sayac += 1;
    const kart = (await kimlik<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORG-', $2, 'aktif', $3, $4, $4) RETURNING no`, [`org-${String(sayac)}`, sayac, JSON.stringify({ id: `org-${String(sayac)}`, com: { ad: 'ORN flanş' } }), yoneticiId])).no;
    const revizyon = (await kimlik("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [kart, yoneticiId])).id;
    const { uretimEmriId, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      projeId, malzemeNo: kart, adet: 40, teslim: '2026-12-01', kaynakRotaRevizyonId: revizyon,
      isEmirleri: Array.from({ length: adimSayisi }, (_, n) => ({
        sira: n + 1, opNo: (n + 1) * 10, ad: `Adım ${String(n + 1)}`, operasyonTipiId: tipId, kaynak: { tur: 'makine' as const, id: makineId }, ayarSuresiDk: '12.5', birimSureDk: '1.5',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      })),
    }));
    return { id: uretimEmriId, adimlar: [...isEmriIdleri], istasyonId, makineId };
  }

  before(async () => {
    ortam = await testVeritabaniKur('smartes_elle');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'eg-yonetici', parola: PAROLA }));
    yonetici = await giris('eg-yonetici');
    const okuyucuId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN okuyucu', kullaniciAdi: 'eg-okuyucu', parola: PAROLA }));
    const rol = (await kimlik("INSERT INTO rol (kod, ad) VALUES ('eg_okuyucu', 'ORN') RETURNING id")).id;
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.uretim-emirleri')", [rol]);
    await ortam.sahip.sorgu('UPDATE kisi_rolu SET rol_id = $2 WHERE kisi_id = $1', [okuyucuId, rol]);
    okuyucu = await giris('eg-okuyucu');
    projeId = (await kimlik("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORNEG.1', 'ORN proje', $1) RETURNING id", [yoneticiId])).id;
    merkezId = (await tamam<{ id: number }>('POST', '/is-merkezleri', { kod: 'ORNEG', ad: 'ORN merkez' })).id;
    tipId = (await kimlik("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORNFR', 'ORN frezeleme', 'TAL') RETURNING id")).id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORG-', 0) ON CONFLICT (onek) DO NOTHING");
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });
  beforeEach(async () => {
    sahte = await sahteSmartesAc();
    sahte.isleyiciler.set('OperationList', () => ({ tur: 'tablo', satirlar: Array.from({ length: 30 }, (_, n) => ({ CODE: `ORNFR${String((n + 1) * 10)}`, NAME: 'ORN' })) }));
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

  test('M1: yeni emir kendiliğinden gitmez; Gönder\'den sonra yalnız istenen adım gider ve isteyen kişi iz bırakır', async () => {
    const e = await emirKur();
    assert.deepEqual(await tur(), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 });
    assert.equal(gidenler().length, 0);
    assert.equal((await rozet(e.id)).toplam.durum, 'gonderilmedi');
    const once = await onizle(e.id);
    assert.deepEqual(once.adimlar.map((a) => [a.hal, a.smartesNo]), [['yeni', null], ['yeni', null]]);
    assert.deepEqual(once.adimlar[0]!.farklar.find((f) => f.alan === 'Adet'), { alan: 'Adet', eski: null, yeni: '40' });

    assert.deepEqual(await gonder([e.adimlar[0]!]), { istenen: 1, atlanan: [] });
    assert.deepEqual((await rozet(e.id)).adimlar.map((a) => a.durum), ['sirada', 'gonderilmedi']);
    assert.deepEqual(await tur(), { tur: 'islendi', gonderilen: 1, kapanan: 0, hatali: 0 });
    assert.deepEqual(gidenler().map((p) => p['ErpID']), [String(e.adimlar[0])]);
    assert.deepEqual((await rozet(e.id)).adimlar.map((a) => a.durum), ['gonderildi', 'gonderilmedi']);
    assert.deepEqual(await haller(e.id), ['guncel', 'yeni']);
    const iz = await kimlik<{ isteyen_id: number; durum: string }>('SELECT isteyen_id, durum FROM smartes_istek WHERE is_emri_id = $1', [e.adimlar[0]]);
    assert.deepEqual(iz, { isteyen_id: yoneticiId, durum: 'tamam' });
    await assert.rejects(gonder([e.adimlar[0]!]), /Gönderilecek değişiklik yok/);
  });

  test('T2: adet değişince "Değişti" yazar ve gitmez; Gönder aynı iş emrini günceller. Yalnız tarih değişince rozet yeşil kalır', async () => {
    const e = await emirKur(1);
    const ilk = e.adimlar[0]!;
    await gonder([ilk]);
    await tur();
    const no = gidenler()[0]!['WorkOrdersNo'];
    await o().sahip.sorgu("UPDATE uretim_emri SET teslim = '2026-12-15' WHERE id = $1", [e.id]);
    assert.equal((await tur() as { gonderilen: number }).gonderilen, 0);
    assert.equal((await rozet(e.id)).toplam.durum, 'gonderildi');
    const tarihli = (await onizle(e.id)).adimlar[0]!;
    assert.deepEqual([tarihli.hal, tarihli.farklar], ['kucuk-degisim', [{ alan: 'Termin', eski: '01.12.2026', yeni: '15.12.2026' }]]);

    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 50 WHERE id = $1', [e.id]);
    assert.equal((await tur() as { gonderilen: number }).gonderilen, 0);
    const r = (await rozet(e.id)).adimlar[0]!;
    assert.deepEqual([r.durum, r.neden, r.smartesNo], ['degisti', 'Adet 40 → 50', no]);
    assert.equal((await onizle(e.id)).adimlar[0]!.hal, 'degisti');
    assert.equal(gidenler().length, 1);

    await gonder([ilk]);
    await tur();
    assert.deepEqual([gidenler().length, gidenler()[1]!['WorkOrdersNo'], gidenler()[1]!['Quantity']], [2, no, '50']);
    assert.deepEqual([(await rozet(e.id)).toplam.durum, (await onizle(e.id)).adimlar[0]!.hal], ['gonderildi', 'guncel']);
  });

  test('T1: başlangıcı planlanmamış işte gün dönmesi değişiklik sayılmaz', async () => {
    const e = await emirKur(1);
    await gonder(e.adimlar);
    await tur();
    simdi += 3 * 24 * 60 * DK;
    await tur();
    assert.equal((await rozet(e.id)).toplam.durum, 'gonderildi');
    assert.equal((await onizle(e.id)).adimlar[0]!.hal, 'guncel');
  });

  test('süre gönderimi sonradan açılınca gönderilmiş adım "Değişti" olmaz', async () => {
    const e = await emirKur(1);
    await gonder(e.adimlar);
    await tur();
    await ayar('smartes.sure-gonderimi', true);
    try {
      const [a] = (await onizle(e.id)).adimlar;
      assert.deepEqual([a!.hal, a!.farklar], ['guncel', []]);
    } finally { await ayar('smartes.sure-gonderimi', false); }
  });

  test('T11: gönderilmiş adımın CORE numarası değişince aynı SmartES işi güncellenir, ikincisi açılmaz', async () => {
    const e = await emirKur(1);
    await gonder(e.adimlar);
    await tur();
    const no = gidenler()[0]!['WorkOrdersNo'];
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET op_no = 15 WHERE id = $1', [e.adimlar[0]]);
    await tur();
    assert.equal((await rozet(e.id)).toplam.durum, 'gonderildi');
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 60 WHERE id = $1', [e.id]);
    await gonder(e.adimlar);
    await tur();
    assert.deepEqual(gidenler().map((p) => p['WorkOrdersNo']), [no, no]);
    assert.equal(sahte.isEmirleri.size, 1);
  });

  test('iki kişi aynı anda Gönder: tek istek ve tek çağrı; giden değer gönderim anındakidir', async () => {
    const e = await emirKur(1);
    const ikinciKisi = (await kimlik("SELECT id FROM kisi WHERE id <> $1 ORDER BY id DESC LIMIT 1", [yoneticiId])).id;
    const r = await Promise.all([gonder(e.adimlar), gonder(e.adimlar, ikinciKisi)]);
    assert.deepEqual(r.map((x) => x.istenen), [1, 1]);
    assert.equal((await istekler(e.adimlar[0]!)).length, 1);
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 45 WHERE id = $1', [e.id]);
    await tur();
    await tur();
    assert.deepEqual(gidenler().map((p) => p['Quantity']), ['45']);
  });

  test('T5: 25 adım üç turda gider, beş dakikalık turu beklemez; kalanlar "Sırada" durur', async () => {
    const e = await emirKur(25);
    const saat = () => new Date(simdi);
    gonderimTetiginiSifirla(saat);
    try {
      await gonderimTiki(o().vt, saat, turOrtami());
      assert.equal(gidenler().length, 0);
      assert.equal((await gonder(e.adimlar)).istenen, 25);
      simdi += 5 * DK;
      const sayilar: number[] = [];
      for (let i = 0; i < 4; i++) {
        await gonderimTiki(o().vt, saat, turOrtami());
        sayilar.push(gidenler().length);
        if (i === 0) assert.equal((await rozet(e.id)).adimlar.filter((a) => a.durum === 'sirada').length, 25 - gidenler().length);
        simdi += 6_000;
      }
      assert.deepEqual(sayilar, [10, 20, 25, 25]);
    } finally {
      gonderimTetiginiSifirla();
    }
  });

  test('T6: istek beklerken adım uygunluğunu yitirirse istek nedeniyle kapanır, sonra yeniden istenebilir', async () => {
    const e = await emirKur(1);
    const bozmalar: [string, string, unknown[], string, unknown[]][] = [
      ['taslak', "UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [e.id], "UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [e.id]],
      ['fason', 'UPDATE uretim_emirleri_is_emri SET fason_firmasiz = true, makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE id = $1', [e.adimlar[0]],
        'UPDATE uretim_emirleri_is_emri SET fason_firmasiz = false, istasyon_id = $2, makine_id = (SELECT id FROM makine WHERE istasyon_id = $2) WHERE id = $1', [e.adimlar[0], e.istasyonId]],
      ['eşlemesiz', "DELETE FROM smartes_esleme WHERE tur = 'istasyon' AND tmi_id = $1", [e.istasyonId], '', []],
    ];
    for (const [ad, boz, d1, duzelt, d2] of bozmalar) {
      await gonder(e.adimlar);
      await o().sahip.sorgu(boz, d1);
      await tur();
      assert.deepEqual((await istekler(e.adimlar[0]!)).at(-1), { durum: 'dustu', ileti: 'Adım artık gönderilecek durumda değil' }, ad);
      assert.equal((await onizle(e.id)).adimlar[0]!.hal, 'gitmez', ad);
      await assert.rejects(gonder(e.adimlar), { durum: 409 }, ad);
      if (duzelt !== '') await o().sahip.sorgu(duzelt, d2);
    }
    assert.equal(gidenler().length, 0);
  });

  test('tur sürerken plana alınıp gönderilen adımın isteği düşmez, adım gider', async () => {
    const e = await emirKur(1);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [e.id]);
    let araya = false;
    const { vt } = o();
    // Kişi, turun açık istekleri okuduğu anda emri plana alıp gönderir.
    const arayaGiren: typeof vt = { ...vt, tx: (is, ...ek) => vt.tx((db) => is({ ...db, sorgu: async (sql, degerler) => {
      if (!araya && /FROM smartes_istek/.test(sql)) {
        araya = true;
        await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [e.id]);
        assert.deepEqual(await gonder(e.adimlar), { istenen: 1, atlanan: [] });
      }
      return db.sorgu(sql, degerler);
    } }), ...ek) };
    await gonderimTuru(arayaGiren, turOrtami());
    assert.equal(araya, true);
    await tur();
    assert.deepEqual((await istekler(e.adimlar[0]!)).map((i) => i.durum), ['tamam']);
    assert.deepEqual(gidenler().map((p) => p['ErpID']), [String(e.adimlar[0])]);
  });

  test('K1: istek yokken işi biten ve iptal edilen adım SmartES\'te kapanır; taslağa dönen açık kalır', async () => {
    const [biten, iptal, taslak] = [await emirKur(1), await emirKur(1), await emirKur(1)];
    await gonder([...biten.adimlar, ...iptal.adimlar, ...taslak.adimlar]);
    assert.equal((await tur() as { gonderilen: number }).gonderilen, 3);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 40 WHERE id = $1", [biten.adimlar[0]]);
    await komut(emirIptalEt, iptal.id);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [taslak.id]);
    sahte.cagrilar.length = 0;
    assert.deepEqual(await tur(), { tur: 'islendi', gonderilen: 0, kapanan: 2, hatali: 0 });
    assert.deepEqual(gidenler().map((p) => [p['ErpID'], p['IsDone'], p['IsPassive']]).sort(), [[String(biten.adimlar[0]), 'true', 'false'], [String(iptal.adimlar[0]), 'false', 'true']].sort());
  });

  test('ret isteği bitirir ve rozet Durdu olur; bağlantı hatasında istek açık kalır ve yinelenir; duran adım yeniden gönderilir (T3)', async () => {
    const e = await emirKur(1);
    const ilk = e.adimlar[0]!;
    await gonder([ilk]);
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'http', durum: 500, govde: 'x' }));
    await tur();
    assert.deepEqual([(await istekler(ilk)).at(-1)!.durum, (await rozet(e.id)).toplam.durum, await haller(e.id)], ['bekliyor', 'yeniden-denenecek', ['sirada']]);
    const denenen = gidenler().length;
    await tur();
    assert.equal(gidenler().length, denenen, 'bekleme süresi dolmadan yinelenmez');
    await gonder([ilk]);
    await tur();
    assert.ok(gidenler().length > denenen, 'yeniden Gönder bekleme süresini beklemez');
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'skaler', etkilenen: 0, hata: 'ORN ret' }));
    simdi += 60 * DK;
    await tur();
    assert.equal((await istekler(ilk)).at(-1)!.durum, 'hata');
    const r = await rozet(e.id);
    assert.deepEqual([r.toplam.durum, r.adimlar[0]!.neden], ['durdu', 'SmartES reddetti: ORN ret']);
    const n = gidenler().length;
    simdi += 60 * DK;
    await tur();
    assert.equal(gidenler().length, n, 'duran adım kendiliğinden denenmez');
    sahte.isleyiciler.delete('WorkOrdersCreateUpdate');
    // Bağlantı izleme'nin düğmesi.
    assert.deepEqual(await tamam('POST', '/smartes/giden/yeniden-gonder', { isEmirleri: [ilk] }), { sirada: 1, durmayan: 0, listeDisi: 0 });
    await tur();
    assert.deepEqual([gidenler().length, (await rozet(e.id)).toplam.durum], [n + 1, 'gonderildi']);
  });

  test('T14: otomatikken bekleyen, duran ve giden satırlar elle kipine geçince ilk turda gitmez; satırlar değişmez', async () => {
    await ayar('smartes.gonderim-kipi', 'otomatik');
    const [giden, bekleyen, duran] = [await emirKur(1), await emirKur(1), await emirKur(1)];
    const denenen: string[] = [];
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', (p) => { denenen.push(p['ErpID'] ?? ''); return p['ErpID'] === String(giden.adimlar[0]) ? { tur: 'skaler', etkilenen: 1 } : p['ErpID'] === String(duran.adimlar[0]) ? { tur: 'skaler', etkilenen: 0, hata: 'ORN ret' } : { tur: 'http', durum: 500, govde: 'x' }; });
    await tur();
    assert.equal(new Set(denenen).size, 3);
    const once = denenen.length;
    await ayar('smartes.gonderim-kipi', 'elle');
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 41 WHERE id = ANY($1)', [[giden.id, bekleyen.id, duran.id]]);
    simdi += 60 * DK;
    assert.deepEqual(await tur(), { tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 0 });
    assert.equal(denenen.length, once);
    assert.deepEqual([(await rozet(giden.id)).toplam.durum, (await rozet(bekleyen.id)).toplam.durum, (await rozet(duran.id)).toplam.durum], ['degisti', 'gonderilmedi', 'durdu']);
  });

  test('T4: SmartES projesi yalnız istenen adım için açılır', async () => {
    await ayar('smartes.proje-gonderimi', true);
    try {
      const e = await emirKur(1);
      await tur();
      assert.equal(sahte.cagrilar.filter((c) => c.metot === 'ProjectCreateUpdate').length, 0);
      await gonder(e.adimlar);
      await tur();
      assert.equal(sahte.cagrilar.filter((c) => c.metot === 'ProjectCreateUpdate').length, 1);
      assert.equal(gidenler().length, 1);
    } finally {
      await ayar('smartes.proje-gonderimi', false);
    }
  });

  test('T9, T10: karışık seçimde uygunlar gider, ötekiler nedeniyle sayılır; SmartES\'ten alınan emir 409', async () => {
    const [iyi, eslemesiz] = [await emirKur(1), await emirKur(1, false)];
    const r = await gonder([...iyi.adimlar, ...eslemesiz.adimlar]);
    assert.equal(r.istenen, 1);
    assert.deepEqual(r.atlanan.map((a) => [a.isEmriId, a.neden]), [[eslemesiz.adimlar[0], 'İstasyonun SmartES kodu yok']]);
    assert.equal((await rozet(eslemesiz.id)).adimlar[0]!.gonderilmez, 'esleme-yok');
    // Alım turunun açtığı emir gibi görünsün; bağı yalnız senkron yazabildiği için tetik bu yazımda kapalıdır.
    await o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE uretim_emri SET smartes_no = 'ORN-SM-1', acilis_kaynagi = 'smartes' WHERE id = $1", [eslemesiz.id]);
    await o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    await assert.rejects(onizle(eslemesiz.id), { durum: 409 });
    await assert.rejects(gonder(eslemesiz.adimlar), /SmartES'ten alınan emir/);
  });

  test('uçlar: okuyan önizler ama gönderemez (403); bağlantı kapalıyken gönder 409', async () => {
    const e = await emirKur(1);
    assert.equal((await istek('GET', `/smartes/gonderim/${String(e.id)}`, undefined, okuyucu)).statusCode, 200);
    assert.equal((await istek('POST', '/smartes/gonder', { isEmirleri: e.adimlar }, okuyucu)).statusCode, 403);
    assert.equal((await istek('POST', '/smartes/gonder', { isEmirleri: [] })).statusCode, 400);
    await ayar('smartes.baglanti', false);
    assert.equal((await istek('POST', '/smartes/gonder', { isEmirleri: e.adimlar })).statusCode, 409);
    const kapali = await rozet(e.id);
    assert.deepEqual([kapali.toplam.durum, kapali.adimlar.map((a) => a.durum)], ['gonderilmedi', ['gonderilmedi']], 'gitmemiş emir bağlantı kapalıyken de "SmartES\'e gitmeyen" listesinde kalır');
    assert.equal((await onizle(e.id)).baglantiAcik, false);
    assert.equal((await istekler(e.adimlar[0]!)).length, 0);
  });

  test('varsayılan kip elledir; otomatik kipte emir istek olmadan gider ve açık istek kapanır', async () => {
    const e = await emirKur(2);
    await gonder([e.adimlar[0]!]);
    await ayar('smartes.gonderim-kipi', 'otomatik');
    assert.equal((await tur() as { gonderilen: number }).gonderilen, 2);
    assert.equal((await istekler(e.adimlar[0]!)).at(-1)!.durum, 'tamam');
  });
  test('istasyon değişince iş "Değişti" olur, nedeni istasyonu yazar', async () => {
    const e = await emirKur(1);
    await gonder(e.adimlar); await tur();
    const y = await istasyonAc();
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2, makine_id = $3 WHERE id = $1', [e.adimlar[0], y.istasyonId, y.makineId]);
    await tur();
    const r = (await rozet(e.id)).adimlar[0]!;
    assert.equal(r.durum, 'degisti'); assert.match(r.neden ?? '', /İstasyon/);
  });
  test('tezgâhtaki işi değiştiren alanlar ana farktır; tarih, makine, öncelik değildir', () => {
    const ozet = (ek: Record<string, unknown>) => JSON.stringify(Object.entries({
      Quantity: 40, StockNo: 'ORN-1', OperationCode: 'ORNFR10', WorkstationCode: 'ORNS1', MachineCode: 'ORNM1', Priority: 1, DeliveryDatetime: '2026-12-01', ...ek,
    }));
    const farklar = (ek: Record<string, unknown>) => gonderimFarklari(ozet({}), ozet(ek), true, (x) => x).map((x) => [x.alan, x.ana]);
    assert.deepEqual(farklar({ Quantity: 50, StockNo: 'ORN-2', OperationCode: 'ORNFR20', WorkstationCode: 'ORNS2' }), [['Adet', true], ['Stok', true], ['Operasyon', true], ['İstasyon', true]]);
    assert.deepEqual(farklar({ MachineCode: 'ORNM2', Priority: 2, DeliveryDatetime: '2026-12-02' }), [['Makine', false], ['Termin', false], ['Öncelik', false]]);
  });
  test('kapanan iş CORE\'da geri açılınca SmartES\'te pasif görünür; Gönder aynı işi yeniden açar', async () => {
    const e = await emirKur(1);
    await gonder(e.adimlar); await tur();
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 40 WHERE id = $1", e.adimlar);
    await tur();
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL, bitis = NULL, saglam_adet = NULL WHERE id = $1", e.adimlar);
    const n = gidenler().length;
    await tur();
    assert.equal(gidenler().length, n);
    assert.deepEqual([(await rozet(e.id)).toplam.durum, await haller(e.id)], ['pasif', ['pasif']]);
    await gonder(e.adimlar); await tur();
    const son = gidenler().at(-1)!;
    assert.deepEqual([son['IsPassive'], son['IsDone'], (await rozet(e.id)).toplam.durum], ['false', 'false', 'gonderildi']);
  });
  test('taslağa dönüp SmartES\'te açık kalan 12 iş, biten işin kapanışını tutmaz', async () => {
    const t = await emirKur(12);
    await gonder(t.adimlar); await tur(); simdi += DK; await tur();
    const b = await emirKur(1);
    simdi += DK; await gonder(b.adimlar); await tur();
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [t.id]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 40 WHERE id = $1", b.adimlar);
    assert.equal((await tur() as { kapanan: number }).kapanan, 1);
  });
  test('istek beklerken fark geri alınırsa istek kapanır, SmartES\'e istek çıkmaz', async () => {
    const e = await emirKur(1);
    await gonder(e.adimlar); await tur();
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 50 WHERE id = $1', [e.id]);
    await gonder(e.adimlar);
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 40 WHERE id = $1', [e.id]);
    await tur();
    assert.deepEqual([(await istekler(e.adimlar[0]!)).at(-1)!.durum, (await rozet(e.id)).toplam.durum, gidenler().length], ['tamam', 'gonderildi', 1]);
  });
  test('Bağlantı izleme listesi de "Değişti" ve "Gönderilmedi" yazar', async () => {
    const e = await emirKur(2);
    await gonder([e.adimlar[0]!]); await tur();
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 50 WHERE id = $1', [e.id]);
    await tur();
    const c = await o().vt.tx((db) => gidenEmirleri(db, { sayfa: 1 } as never, turOrtami().istemci));
    const em = (c as unknown as { emirler: { emirId: number; adimlar: { durum: string }[] }[] }).emirler.find((x) => x.emirId === e.id)!;
    assert.deepEqual(em.adimlar.map((a) => a.durum), ['degisti', 'gonderilmedi']);
  });
  test('rotasız emir "Gönderilmedi" yazmaz, nedeni pencerede', async () => {
    const e = await emirKur(1);
    await o().sahip.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await o().sahip.sorgu('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = NULL WHERE id = $1', [e.id]);
    await o().sahip.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    assert.deepEqual((await rozet(e.id)).adimlar.map((a) => [a.durum, a.gonderilmez]), [[null, 'adim-disi']]);
    assert.equal((await onizle(e.id)).adimlar[0]!.neden, 'Rotasız emir SmartES\'e gitmez');
  });

  // 5453: hatalı parça ayrılınca doğan rework ve tekrar adımı, planlama öneriyi onaylayana kadar hiçbir kipte SmartES'e gitmez.
  test('K19: kararı bekleyen rework ve tekrar adımı gitmez; öneri onaylanınca gider', async () => {
    await o().sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-TK', 'ORN takım kırılması', 900) ON CONFLICT DO NOTHING");
    await o().sahip.sorgu("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('ORNKLT', 'ORN kalite', $1, 'kalite') ON CONFLICT DO NOTHING", [merkezId]);
    const e = await emirKur(2);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [yoneticiId, e.istasyonId]);
    await komut(async (db, k, id) => { await emirBaslat(db, k, id); }, e.id);
    const h = await tamam<{ kayitId: number; hedefEmir: { id: number } }>('POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-TK', adet: 2 });
    const [kalite, rework, tekrar] = (await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [h.hedefEmir.id])).map((a) => a.id) as [number, number, number];
    const kolda = async () => (await onizle(h.hedefEmir.id)).adimlar.map((a) => a.isEmriId);
    const gidenKol = () => gidenler().map((p) => Number(p['ErpID'])).filter((id) => id === rework || id === tekrar);
    assert.deepEqual(await kolda(), [kalite]);
    await assert.rejects(gonder([tekrar]), /kalite kararı bekleniyor/);
    await ayar('smartes.gonderim-kipi', 'otomatik');
    await tur();
    const { oneri } = await tamam<{ oneri: { id: number; surum: number } }>('POST', `/kalite-merkezi/hatali/${String(h.kayitId)}/karar`, { karar: 'rework', ncrKimlik: randomUUID(), ciddiyet: 'Minör', not: null });
    await tur();
    assert.deepEqual([await kolda(), gidenKol()], [[kalite], []], 'öneri planlamayı beklerken de gitmez');
    await tamam('POST', `/rework-onerileri/${String(oneri.id)}/onayla`, { surum: oneri.surum, adim: {
      ad: 'ORN rework', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: e.makineId }, ayarSuresiDk: '5', birimSureDk: '2', terminGun: null, aciklama: null,
    } });
    await tur();
    assert.deepEqual([await kolda(), gidenKol().sort((a, b) => a - b)], [[kalite, rework, tekrar], [tekrar, rework].sort((a, b) => a - b)]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak', baslama = NULL WHERE durum = 'basladi'");
  });
});
