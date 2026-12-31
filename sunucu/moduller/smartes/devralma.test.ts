import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { DevralmaOnizlemesi, YonetimKayitlariCevabi } from '#paylasilan/sozlesme/smartes-devralma.ts';
import type { UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { smartesBaglari } from '../../kablolama/smartes.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirDevam, emirSayim, smartesEmriAc, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { VARSAYILAN_AD_ALANI } from './ayar.ts';
import { devral as devralKomutu, devralmaOnizle, DEVRALINMADI, DEVRALMA_DEGISTI, DEVRALMA_YALNIZ_YONETICI, SAYIM_AYNI, sayimiDegistir, ZATEN_DEVRALINDI } from './devralma.ts';
import { ADET_YOK } from './devralma-kurallar.ts';
import { GECMIS_OKUNUYOR } from './devreye-alma-kurallar.ts';
import { smartesIstemcisiKur } from './istemci.ts';
import { listeKayitlari } from './kurallar.ts';
import { acanAlanlari, sahteKullaniciListesi, sahteSmartesAc, type SahteCevap, type SahteSmartes } from './sahte-smartes.ts';
import { adetOnayla, adetOnaylari, alimTuru, emirDurumlari, gonderimTuru, kaliteAmbarTuru, okumaTuru, rotaAdimCozucusuKaydet, sayimlariYaz, smartesEmriAciciKaydet, yeniBekleyenBellegi, yeniOkumaBellegi, type TurOrtami } from './servis.ts';
import { surenIsler } from './suren-isler.ts';
import { gonderimTetiginiSifirla, gonderimTiki } from './isler.ts';
import { IS_EMRI_PROJE_METODU } from './kurallar.ts';
import { smartesinBitirdikleri } from './sorgular.ts';
import { satirGuncellemeTuru } from './satir-guncelleme.ts';
import { SATIR_BOLUNDU, SATIR_COK, SATIR_KAPALI, SATIR_YOK } from './satir-guncelleme-kurallar.ts';
import { smartesTarihi } from './soap.ts';
import { gecisOzeti, listeYaz, makineIzlemeleri, menuOnaySayisi, yazilamayanSayimlar, yazilmamisKayitlar } from './sorgular.ts';
import { uretimAkisiSayimlari } from './uretim-akisi/sorgular.ts';

// 4850: SmartES'ten gelen emrin CORE'a devralınması. Sayım ve hareketler sahte SmartES'ten gerçek okuma turuyla, terminal gerçek komutla, devralma
// gerçek uçtan yazılır. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const TABAN = 40;
const DK = 60_000;
const AKIS_PENCERESI: UretimAkisiPenceresi = { bas: null, bit: null, imlec: null, sinir: 1000 };
const tablo = (satirlar: Record<string, string>[]): SahteCevap => ({ tur: 'tablo', satirlar });
type Secim = { sayim: 'durdur' | 'al'; adet: 'kalsin' | 'getir' };

describe('4850 SmartES emrini CORE\'a devralma (gerçek PostgreSQL, sahte SmartES)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  const cerezler = new Map<string, string>();
  let [yoneticiId, operatorId, terminalciId, sayac, sonId] = [0, 0, 0, 0, 4_850_000];
  // Kayıt anı ileride olamaz: her emrin olayları üç saat öncesinden başlar.
  let simdi = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const no = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;
  const yeniId = (): number => (sonId += 1);

  async function istek<T>(yontem: 'GET' | 'POST', yol: string, govde?: unknown, kim = 'yonetici', kimlik: string = randomUUID()): Promise<{ durum: number; ham: string; govde: T & { mesaj?: string } }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, ham: c.body, govde: c.json() };
  }
  async function tamam<T>(yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<T> {
    const c = await istek<T>(yontem, yol, govde);
    assert.equal(c.durum, 200, `${yol}: ${c.ham}`);
    return c.govde;
  }
  const ayar = (anahtar: string, deger: unknown) => tamam('POST', `/ayarlar/${anahtar}/degistir`, { deger });
  const ata = (tur: string, tmiId: number, smartesKod: string) => tamam('POST', '/smartes/eslemeler/ata', { tur, tmiId, smartesKod, surum: null });
  async function kisiEkle(ad: string, rolKodu: string | null): Promise<number> {
    const id = await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi: `dv-${ad}`, parola: PAROLA });
      if (rolKodu !== null) {
        await rolAta(db, yoneticiId, y, await no('SELECT id FROM rol WHERE kod = $1', [rolKodu]));
        await rolAl(db, yoneticiId, y, await no("SELECT id FROM rol WHERE kod = 'yonetici'"));
      }
      return y;
    });
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: `dv-${ad}`, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
    return id;
  }
  const turOrtami = (): TurOrtami => ({
    istemci: smartesIstemcisiKur({ adres: sahte.adres, adAlani: VARSAYILAN_AD_ALANI }, { bekle: async () => {}, istekSuresiMs: 5000, listeSuresiMs: 5000 }),
    saat: () => new Date(simdi), okumalar: yeniOkumaBellegi(), bekleyenler: yeniBekleyenBellegi(), // saat-serbest: sahte saat
  });

  // Tek istasyonda, her adımı SmartES'e bağlı, açılış adedi yazılmış ve geçmişi okunmuş SmartES emri. satir: o an SmartES'te süren kayıt.
  interface Adim { id: number; no: string; makineId: number; makineKodu: string }
  interface Satir { id: number; adim: number; ok: number; bas: number; bit: number | null; kisi: string; ek: Record<string, string> }
  interface Emir { id: number; istasyonId: number; adimlar: Adim[]; satirlar: Satir[] }
  async function kur(adimSayisi = 1, kaynak: 'ikisi' | 'smartes' = 'ikisi'): Promise<Emir> {
    sayac += 1;
    const n = sayac;
    simdi = Date.now() - 180 * DK;
    const harf = String.fromCharCode(65 + Math.floor(n / 26)) + String.fromCharCode(65 + (n % 26));
    const merkez = await tamam<{ id: number }>('POST', '/is-merkezleri', { kod: `DVM${harf}`, ad: 'ORN merkez' });
    const ist = await tamam<{ id: number }>('POST', '/istasyonlar', { kod: `DVI${harf}`, ad: 'ORN istasyon', isMerkeziId: merkez.id, tip: 'talasli' });
    await ata('istasyon', ist.id, `DVS${harf}`);
    const sira = [...Array(adimSayisi).keys()];
    const makineler: number[] = [];
    for (const i of sira) {
      makineler.push(await no('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`DVT${harf}${String(i)}`, 'ORN tezgah', ist.id]));
      await ata('makine', makineler[i]!, `DVCNC${harf}${String(i)}`);
    }
    const tip = await no("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'ORN tip', 'TAL') RETURNING id", [`DVO${harf}`]);
    const kart = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORNDV-', $2, 'aktif', $3, $4, $4) RETURNING no`, [`orndv-${String(n)}`, n, JSON.stringify({ id: `orndv-${String(n)}`, com: { ad: 'ORN flanş' } }), yoneticiId]))!.no;
    const rev = await no("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [kart, yoneticiId]);
    const baglar = sira.map(yeniId);
    const { uretimEmriId, isEmriIdleri } = await o().vt.tx(async (db) => smartesEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      malzemeNo: kart, adet: 500, teslim: '2026-12-20', kaynakRotaRevizyonId: rev, smartesNo: `ORN-DV${String(n)}`, emirTuru: 'stok',
      isEmirleri: sira.map((i) => ({
        sira: i + 1, opNo: (i + 1) * 10, ad: `ORN adım ${String(i + 1)}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makineler[i]! }, ayarSuresiDk: '5', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bagimsiz' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      })),
    }, baglar));
    const e: Emir = { id: uretimEmriId, istasyonId: ist.id, satirlar: [], adimlar: sira.map((i) => ({ id: isEmriIdleri[i]!, no: `ORN-DV${String(n)}-${String(i)}`, makineId: makineler[i]!, makineKodu: `DVCNC${harf}${String(i)}` })) };
    for (const [i, a] of e.adimlar.entries()) {
      await o().sahip.sorgu(
        `INSERT INTO smartes_is_emri (smartes_id, smartes_no, takip_no, stok, operasyon, adet, uretilen, taban_uretilen, taban_yazilan, gecmis_sayim_bitti, pasif, bitti, ham, durum, adim_id, ilk_okuma, son_okuma)
         VALUES ($1, $2, $3, 'ORN-SK', $4, 500, $7, $7, $7, $5, false, false, '{}', 'alindi', $6, $5, $5)`,
        [baglar[i], a.no, `ORN-DV${String(n)}`, `DVO${harf}${String(i)}`, new Date(simdi), a.id, TABAN]); // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
      await o().sahip.sorgu(`DO $$ BEGIN PERFORM set_config('tmiv2.smartes_yazar', 'evet', true);
        INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id, kaynak, zaman)
        VALUES (${String(e.id)}, ${String(yoneticiId)}, ${String(ist.id)}, 'saglam', ${String(TABAN)}, false, ${String(a.id)}, 'gecmis', '${new Date(simdi - 60 * DK).toISOString()}'); END $$`);
    }
    await o().sahip.sorgu("UPDATE istasyon SET sayim_kaynagi = $2, sayim_kaynagi_gecerlilik = '2026-01-01' WHERE id = $1", [ist.id, kaynak]);
    return e;
  }
  // SmartES'te yeni kayıt açılır; saydı: kaydın adedi büyür. Okuma turu farkı yazar, iş emri aynası da ilerler.
  const ac = (e: Emir, adim = 0, kisi = 'ORN-OP1', bas = simdi): Satir => { const s: Satir = { id: yeniId(), adim, ok: 0, bas, bit: null, kisi, ek: {} }; e.satirlar.push(s); return s; };
  const oku = async (e: Emir, dk = 5): Promise<void> => {
    const satirlar = e.satirlar.map((s) => ({
      WORKORDER_STATUS_ID: String(s.id), WORKORDER_NO: e.adimlar[s.adim]!.no, MACHINE_CODE: e.adimlar[s.adim]!.makineKodu, OK: String(s.ok), ACTIVITY: '1', START_DATETIME: smartesTarihi(new Date(s.bas)),
      ...(s.bit === null ? {} : { END_DATETIME: smartesTarihi(new Date(s.bit)) }), ...acanAlanlari(s.kisi), ...s.ek,
    }));
    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo(satirlar));
    simdi += dk * DK;
    for (const [i, a] of e.adimlar.entries()) {
      await o().sahip.sorgu('UPDATE smartes_is_emri SET uretilen = $2, son_okuma = $3 WHERE adim_id = $1', [a.id, TABAN + e.satirlar.filter((s) => s.adim === i).reduce((t, s) => t + s.ok, 0), new Date(simdi - DK)]); // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
    }
    assert.equal((await okumaTuru(o().vt, 'is-emri-durumu', turOrtami())).tur, 'okundu');
  };
  const say = async (e: Emir, s: Satir, ok: number): Promise<void> => { s.ok = ok; await oku(e); };
  const fire = async (e: Emir, id: number, adet: number, ad = 'ORN Kirik', an = simdi): Promise<void> => {
    sahte.isleyiciler.set('WsWorkordersRejectStatusList', () => tablo([{ ID: String(id), WORKORDER_NO: e.adimlar[0]!.no, MACHINE_CODE: e.adimlar[0]!.makineKodu, REJECT_QUANTITY: String(adet), REJECT_NAME: ad, LOG_DATETIME: smartesTarihi(new Date(an)) }]));
    simdi += 5 * DK;
    assert.equal((await kaliteAmbarTuru(o().vt, 'red', turOrtami())).tur, 'okundu');
  };

  // Uç gerçek saatle yazar; zaman sırası sınanan testler aynı komutu testin saatiyle çağırır.
  const YOL = (e: Emir) => `/smartes/devralma/${String(e.id)}`;
  const onizle = (e: Emir) => tamam<DevralmaOnizlemesi>('GET', YOL(e));
  const uctan = (e: Emir, s: Secim, ozet: string, g: { kim?: string; kimlik?: string } = {}) =>
    istek<{ uretimEmriId: number }>('POST', `${YOL(e)}/devral`, { ...s, gerekce: 'ORN gerekçe', ozet }, g.kim, g.kimlik);
  const yonetici = async () => (await kullaniciYukle(o().vt, yoneticiId))!;
  async function devret(e: Emir, sayim: Secim['sayim'], adet: Secim['adet'] = 'kalsin', ozet?: string): Promise<void> {
    const [k, z] = [await yonetici(), new Date(simdi += DK)]; // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
    await o().vt.tx(async (db) => devralKomutu(db, k, e.id, { sayim, adet, gerekce: 'ORN gerekçe', ozet: ozet ?? (await devralmaOnizle(db, k, e.id)).ozetler[adet] }, () => z));
    simdi += DK;
  }
  async function gecis(e: Emir, sayim: Secim['sayim']): Promise<void> {
    const [k, z] = [await yonetici(), new Date(simdi += DK)]; // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
    await o().vt.tx(async (db) => sayimiDegistir(db, k, e.id, { sayim, gerekce: 'ORN geçiş', ozet: (await devralmaOnizle(db, k, e.id)).ozetler.kalsin }, () => z));
    simdi += DK;
  }

  const core = async (e: Emir, adim = 0): Promise<number> => (await o().sahip.tek<{ n: number }>("SELECT coalesce(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam'", [e.adimlar[adim]!.id]))!.n;
  const hurda = async (e: Emir): Promise<number> => (await o().sahip.tek<{ n: number }>("SELECT coalesce(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda'", [e.id]))!.n;
  const kuyruk = async (s: Satir): Promise<string[]> => (await o().sahip.sorgu<{ x: string }>("SELECT concat_ws(':', adet, durum, kapanma, bekleme) AS x FROM smartes_adet_onayi WHERE coalesce(smartes_id, red_id) = $1 ORDER BY id", [s.id])).map((x) => x.x);
  const hareketler = async (s: Satir): Promise<string[]> => (await o().sahip.sorgu<{ x: string }>("SELECT concat_ws(':', tur, durum, kapanma, hata) AS x FROM smartes_hareket WHERE smartes_id = $1 ORDER BY sira", [s.id])).map((x) => x.x);
  const acikTezgah = async (e: Emir): Promise<number> => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL', [e.id]))!.n;
  const stokHareketi = async (): Promise<number> => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi'))!.n;
  // Yazılmayı bekleyen, yazılamayan kayıt sayısı: sayım, fire ve hareket.
  const acikKayit = async (e: Emir): Promise<number> => (await o().sahip.tek<{ n: number }>(
    `SELECT ((SELECT count(*) FROM smartes_adet_onayi WHERE coalesce(smartes_id, red_id) = ANY($1::bigint[]) AND durum IN ('bekliyor', 'hata'))
           + (SELECT count(*) FROM smartes_hareket WHERE smartes_id = ANY($1::bigint[]) AND durum NOT IN ('yazildi', 'kapandi')))::int AS n`, [e.satirlar.map((s) => s.id)]))!.n;
  const terminalci = async () => (await kullaniciYukle(o().vt, terminalciId))!;
  const denenen = async (is: Promise<unknown>): Promise<string | null> => is.then(() => null, (h: unknown) => (h as Error).message);
  const an = (): string => new Date(simdi += DK).toISOString(); // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
  const terminalDevam = async (e: Emir, i = 0) => { const k = await terminalci(); return denenen(o().vt.tx((db) => emirDevam(db, k, e.id, [e.adimlar[i]!.makineId], an(), e.adimlar[i]!.id))); };
  const terminalBaslat = async (e: Emir, i = 0) => { const k = await terminalci(); return denenen(o().vt.tx((db) => emirBaslat(db, k, e.id, [e.adimlar[i]!.makineId], an(), e.adimlar[i]!.id))); };
  const terminalSay = async (e: Emir, adet: number, i = 0) => {
    const k = await terminalci();
    return denenen(o().vt.tx((db) => emirSayim(db, k, e.id, { tur: 'saglam', adet, ...(adet > 0 ? { makineId: e.adimlar[i]!.makineId } : {}) }, { isEmriId: e.adimlar[i]!.id, an: an() })));
  };

  before(async () => {
    ortam = await testVeritabaniKur('smartes_devralma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await kisiEkle('yonetici', null);
    operatorId = await kisiEkle('operator', null);
    terminalciId = await kisiEkle('terminalci', null);
    await kisiEkle('planlama', 'planlama_proje');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORNDV-', 0) ON CONFLICT (onek) DO NOTHING");
    const neden = await no("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-DV', 'ORN neden', 990) RETURNING id");
    await ortam.sahip.sorgu(
      "INSERT INTO smartes_ad_esleme (tur, anahtar, ad, neden_id, sonuc, guncelleyen_kisi_id) VALUES ('fire', 'ad:ORN Kirik', 'ORN Kirik', $1, 'hurda', $2), ('fire', 'ad:ORN Rework', 'ORN Rework', $1, 'hatali', $2)", [neden, yoneticiId]);
    for (const b of smartesBaglari()) { assert.ok(!b.eksik, b.ad); b.kur(); }
    sahte = await sahteSmartesAc();
    await ayar('smartes.baglanti', true);
    await ayar('smartes.gonderim-kipi', 'otomatik');
    await ayar('smartes.sayim-aktarimi', true);
    await ayar('smartes.kalite-ambar-okumasi', true);
    await ayar('smartes.is-emri-senkronu', true);
    await ortam.sahip.sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
    await ata('kullanici', operatorId, 'ORN-OP1');
    await ortam.sahip.sorgu("INSERT INTO smartes_is_emri_okuma (tek, acilis_ani) VALUES (true, '2026-01-01T00:00:00Z') ON CONFLICT (tek) DO UPDATE SET acilis_ani = EXCLUDED.acilis_ani");
    acanAlanlari('ORN-OP1');
    acanAlanlari('ORN-YOK');
    acanAlanlari('ORN-YENI');
    await ortam.vt.tx((db) => listeYaz(db, 'kullanici', listeKayitlari('kullanici', sahteKullaniciListesi()).kayitlar, new Date())); // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
  });
  after(async () => {
    rotaAdimCozucusuKaydet(null);
    smartesEmriAciciKaydet(null);
    await sahte?.kapat();
    await app?.close();
    await ortam?.kaldir();
  });

  test('T2, T3: yazılamayan sayımlar ve dolu tezgâh: devralınca kapanır ve boşalır, terminal sürdürür; Durdur\'da SmartES\'ten hiçbir şey yazılmaz', async () => {
    const e = await kur(2);
    const [a, b] = [ac(e, 0), ac(e, 1)];
    await oku(e);
    assert.equal(await acikTezgah(e), 2);
    // Kişisi eşlenmemiş kullanıcının saydıkları kuyrukta bekler.
    a.kisi = 'ORN-YOK';
    for (let n = 1; n <= 20; n += 1) await say(e, a, n);
    assert.deepEqual([await core(e), await acikKayit(e)], [TABAN, 20]);
    const g = await onizle(e);
    assert.deepEqual([g.devralindi, g.sayim, g.yazilamayan, g.terminalsiz, g.duracaklar.map((d) => [d.opNo, d.makineler.length])], [false, null, 20, [], [[10, 1], [20, 1]]]);
    assert.deepEqual(g.adimlar.map((x) => [x.opNo, x.smartes, x.core, x.fark, x.bekleyen, x.eklenecek, x.engel]), [[10, 60, 40, 20, 20, 20, null], [20, 40, 40, 0, 0, 0, null]]);
    await devret(e, 'durdur');
    assert.deepEqual([await acikTezgah(e), await acikKayit(e), await core(e)], [0, 0, TABAN]);
    assert.equal(await terminalDevam(e), null);
    assert.equal(await terminalSay(e, 5), null);
    assert.equal(await core(e), TABAN + 5);
    const c = ac(e, 1);
    a.kisi = 'ORN-OP1';
    b.ok = 7;
    c.ok = 3;
    await say(e, a, 25);
    await fire(e, yeniId(), 2);
    assert.deepEqual([await core(e), await core(e, 1), await hurda(e), await acikKayit(e), await acikTezgah(e)], [TABAN + 5, TABAN, 0, 0, 1]);
  });

  test('T4, T49: Durdur\'dan Al\'a: süren satırın artışı hiç yazılmaz, sonra başlayan satır bir kez yazılır; yeniden Durdur\'da kesilir', async () => {
    const e = await kur();
    const a = ac(e);
    await say(e, a, 10);
    assert.equal(await core(e), 50);
    const surende = async () => (await o().vt.tx((db) => surenIsler(db, new Date(simdi)))).satirlar.some((x) => x.smartesId === a.id); // saat-serbest: sahte saat
    await devret(e, 'durdur');
    await say(e, a, 15);
    assert.equal(await surende(), false, 'Durdur\'da adedin girmemesi istenmiştir');
    await gecis(e, 'al');
    await say(e, a, 22);
    assert.deepEqual([await core(e), await surende()], [50, true], 'adedi girmeyen süren iş "Onay bekliyor"da görünür');
    a.bit = simdi;
    const b = ac(e);
    await say(e, b, 4);
    await oku(e);
    assert.deepEqual([await core(e), await acikKayit(e)], [54, 0]);
    await gecis(e, 'durdur');
    await say(e, b, 9);
    assert.deepEqual([await core(e), await acikKayit(e), await acikTezgah(e)], [54, 0, 0]);
    await gecis(e, 'al');
    await say(e, b, 12);
    const c = ac(e);
    await say(e, c, 6);
    assert.equal(await core(e), 60);
  });

  test('4894 ile: devralınan işi terminal ya da kişi sayıyorsa iş "Aktarım açılırken süren işler"de görünmez; görünse aynı adet elle ikinci kez girilirdi', async () => {
    const surende = async (id: number) => (await o().vt.tx((db) => surenIsler(db, new Date(simdi)))).satirlar.some((x) => x.smartesId === id); // saat-serbest: sahte saat
    const surenKur = async () => {
      const e = await kur();
      const a = ac(e);
      await say(e, a, 10);
      await devret(e, 'durdur');
      await gecis(e, 'al');
      await say(e, a, 15);
      assert.equal(await surende(a.id), true, 'kimse saymıyorken görünür');
      return { e, a };
    };
    const t = await surenKur();
    assert.deepEqual([await terminalDevam(t.e), await terminalSay(t.e, 5), await surende(t.a.id)], [null, null, false]);
    const k = await surenKur();
    await o().sahip.sorgu(`INSERT INTO uretim_emirleri_calisma_devri_sahibi (devir_id, kaynak, kisi_id, zaman)
      SELECT d.id, 'elle', $2, now() FROM uretim_emirleri_calisma_devri d JOIN uretim_kaydi u ON u.id = d.baslat_kaydi_id WHERE u.is_emri_id = $1 ORDER BY d.id DESC LIMIT 1`, [k.e.adimlar[0]!.id, yoneticiId]);
    assert.equal(await surende(k.a.id), false, 'elle sayılan iş görünmez');
  });

  test('4915 ile: Durdur\'da SmartES\'in yeni satırı bitmiş adımı açmaz; Al\'da yalnız SmartES\'in bitirdiğini açar, kişinin bitirdiğini açmaz', async () => {
    const e = await kur(2);
    const durum = async () => (await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [e.adimlar[0]!.id]))!.durum;
    const a = ac(e);
    await say(e, a, 10);
    a.bit = simdi;
    ac(e, 1);
    await oku(e);
    assert.deepEqual([await durum(), await core(e)], ['tamam', TABAN + 10]);
    await devret(e, 'durdur');
    const b = ac(e);
    await say(e, b, 4);
    assert.deepEqual([await durum(), await core(e), await acikKayit(e), await acikTezgah(e)], ['tamam', TABAN + 10, 0, 0]);
    await gecis(e, 'al');
    await say(e, b, 6);
    assert.deepEqual([await durum(), await core(e)], ['tamam', TABAN + 10], 'Durdur\'da başlayan satır sonradan da açmaz');
    b.bit = simdi;
    const c = ac(e);
    await say(e, c, 5);
    assert.deepEqual([await durum(), await core(e), await acikTezgah(e)], ['calisiyor', TABAN + 15, 1]);
    await gecis(e, 'durdur');
    await gecis(e, 'al');
    assert.equal(await terminalDevam(e), null);
    const k = await terminalci();
    assert.equal(await denenen(o().vt.tx((db) => emirBitir(db, k, e.id, undefined, an(), e.adimlar[0]!.id))), null);
    const d = ac(e);
    await say(e, d, 3);
    assert.deepEqual([await durum(), await core(e)], ['tamam', TABAN + 15]);
    assert.deepEqual(await hareketler(d), ['baslat:kapandi:baska-kanal'], 'terminalin alıp bitirdiği adımı SmartES açmaz');
  });

  test('T5, T30, T52: Al\'da terminal sürdürürse SmartES\'in aynı üretimi ve hareketi yazılmaz, hata sayılmaz', async () => {
    const e = await kur();
    const a = ac(e);
    await say(e, a, 10);
    await devret(e, 'al');
    assert.equal(await terminalDevam(e), null);
    assert.equal(await terminalSay(e, 10), null);
    await say(e, a, 20);
    assert.deepEqual([await core(e), (await kuyruk(a)).at(-1)], [60, '10:kapandi:baska-kanal']);
    a.ek = { ACTIVITY: '3', ACTIVITY_NAME: 'ORN duruş', ACTIVITY_START_DATETIME: smartesTarihi(new Date(simdi)) }; // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
    await oku(e);
    a.bit = simdi;
    await oku(e);
    assert.deepEqual([await acikKayit(e), await acikTezgah(e)], [0, 1], String(await hareketler(a)));
    assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [e.adimlar[0]!.id]))?.durum, 'calisiyor');
  });

  test('T6, T7, T47: Al\'da SmartES önce sayarsa yalnız sonraki artış yazılır, terminal reddedilir', async () => {
    const e = await kur();
    const a = ac(e);
    await say(e, a, 10);
    a.kisi = 'ORN-YOK';
    await say(e, a, 13);
    await devret(e, 'al');
    a.kisi = 'ORN-OP1';
    await oku(e);
    assert.equal(await core(e), 50, 'devralmada kapanan 3 yeniden gelmez');
    await say(e, a, 18);
    assert.deepEqual([await core(e), await acikKayit(e), await kuyruk(a)], [55, 0, ['10:yazildi', '3:kapandi:devralma', '5:yazildi']]);
    assert.match((await terminalSay(e, 5)) ?? '', /SmartES/);
    assert.equal(await core(e), 55);
  });

  test('T9, T36, T44: "SmartES adedine getir" farkı bir kez yazar, stok hareketi olmaz; önizlemeden sonra artan adet yalnız "getir"i geçersiz kılar', async () => {
    const e = await kur();
    const a = ac(e, 0, 'ORN-YENI');
    await say(e, a, 60);
    // Üretim durumu 65'i okumuş, iş emri aynası 60'ta kalmış.
    await say(e, a, 65);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET uretilen = $2 WHERE adim_id = $1', [e.adimlar[0]!.id, TABAN + 60]);
    const eski = await onizle(e);
    assert.deepEqual([eski.adimlar[0]!.smartes, eski.adimlar[0]!.eklenecek], [105, 65]);
    await say(e, a, 66);
    const ret = await uctan(e, { sayim: 'al', adet: 'getir' }, eski.ozetler.getir);
    assert.deepEqual([ret.durum, ret.govde.mesaj], [409, DEVRALMA_DEGISTI]);
    assert.equal((await onizle(e)).ozetler.kalsin, eski.ozetler.kalsin);
    const once = await stokHareketi();
    await devret(e, 'al', 'getir');
    await oku(e);
    // CORE'da başlamamış işin başlatması kapanmaz; kişi eşlenince yazılır ve sayım sürer.
    assert.deepEqual([await core(e), await stokHareketi() - once, await hareketler(a)], [106, 0, ['baslat:kisi-bekliyor']]);
    await ata('kullanici', terminalciId, 'ORN-YENI');
    await say(e, a, 70);
    assert.deepEqual([await core(e), await acikKayit(e)], [110, 0]);
    const { kayitlar } = await tamam<YonetimKayitlariCevabi>('GET', `${YOL(e)}/kayitlar`);
    assert.deepEqual(kayitlar.map((k) => [k.tur, k.sayim, k.adet, k.gerekce, k.kisiAd, k.adimlar.map((x) => [x.opNo, x.smartesAdet, x.coreAdet, x.eklenen, x.kapanan, x.durduruldu])]),
      [['devral', 'al', 'getir', 'ORN gerekçe', 'ORN yonetici', [[10, 106, 40, 66, 66, false]]]]);
  });

  test('T9: engelli adım "getir"de CORE adedinde kalır, nedeni izde durur', async () => {
    const e = await kur(3);
    const [a, b] = [ac(e, 0), ac(e, 1)];
    a.ok = 10;
    await say(e, b, 5);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET uretilen = 30 WHERE adim_id = $1', [e.adimlar[0]!.id]);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET uretilen = 60, gecmis_sayim_bitti = NULL WHERE adim_id = $1', [e.adimlar[1]!.id]);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET uretilen = NULL WHERE adim_id = $1', [e.adimlar[2]!.id]);
    const g = await onizle(e);
    assert.deepEqual(g.adimlar.map((x) => [x.eklenecek, x.engel]), [[0, null], [0, GECMIS_OKUNUYOR], [0, ADET_YOK]]);
    await devret(e, 'durdur', 'getir');
    assert.deepEqual([await core(e), await core(e, 1), await core(e, 2)], [50, 45, 40]);
    const { kayitlar } = await tamam<YonetimKayitlariCevabi>('GET', `${YOL(e)}/kayitlar`);
    assert.deepEqual(kayitlar[0]!.adimlar.map((x) => x.kalmaNedeni), [null, GECMIS_OKUNUYOR, ADET_YOK]);
  });

  test('T13, T53: iki yönetici: biri yazar, öteki 409; aynı istek kimliği ikinci kez aynı cevabı alır', async () => {
    const e = await kur();
    await say(e, ac(e), 5);
    const { ozetler } = await onizle(e);
    const kimlik = randomUUID();
    const [x, y] = await Promise.all([uctan(e, { sayim: 'al', adet: 'kalsin' }, ozetler.kalsin, { kimlik }), uctan(e, { sayim: 'durdur', adet: 'kalsin' }, ozetler.kalsin, { kim: 'operator' })]);
    assert.deepEqual([x.durum, y.durum].sort(), [200, 409], `${x.ham} ${y.ham}`);
    assert.equal([x, y].find((r) => r.durum === 409)!.govde.mesaj, ZATEN_DEVRALINDI);
    const f = await kur();
    const g = (await onizle(f)).ozetler.kalsin;
    const ayni = randomUUID();
    const [ilk, ikinci] = [await uctan(f, { sayim: 'al', adet: 'kalsin' }, g, { kimlik: ayni }), await uctan(f, { sayim: 'al', adet: 'kalsin' }, g, { kimlik: ayni })];
    assert.deepEqual([ilk.durum, ikinci.durum, ikinci.ham], [200, 200, ilk.ham]);
    for (const z of [e, f]) assert.equal(await no('SELECT count(*)::int AS id FROM uretim_emirleri_smartes_yonetim_kaydi WHERE uretim_emri_id = $1', [z.id]), 1);
  });

  test('T14, T62: yönetici olmayana 403, gerekçesiz 400; devralınmamış emirde sayım değişmez, aynı seçim reddedilir', async () => {
    const e = await kur();
    const ozet = (await onizle(e)).ozetler.kalsin;
    const g = { sayim: 'al', adet: 'kalsin', gerekce: 'ORN', ozet };
    assert.equal((await istek('GET', YOL(e), undefined, 'planlama')).durum, 403);
    assert.equal((await istek('POST', `${YOL(e)}/devral`, g, 'planlama')).durum, 403);
    assert.equal((await istek('POST', `${YOL(e)}/sayim`, { sayim: 'al', gerekce: 'ORN', ozet }, 'planlama')).durum, 403);
    assert.equal((await istek('POST', `${YOL(e)}/devral`, { ...g, gerekce: '  ' })).durum, 400);
    // Planlama rolüne ayar yetkisi verilse de emri yalnız yönetici devralır.
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'ayarlar.yaz' FROM rol WHERE kod = 'planlama_proje' ON CONFLICT DO NOTHING");
    const r = await istek('POST', `${YOL(e)}/devral`, g, 'planlama');
    assert.deepEqual([r.durum, r.govde.mesaj], [403, DEVRALMA_YALNIZ_YONETICI]);
    const s = await istek('POST', `${YOL(e)}/sayim`, { sayim: 'al', gerekce: 'ORN', ozet });
    assert.deepEqual([s.durum, s.govde.mesaj], [409, DEVRALINMADI]);
    await devret(e, 'al');
    const ayni = await istek('POST', `${YOL(e)}/sayim`, { sayim: 'al', gerekce: 'ORN', ozet: (await onizle(e)).ozetler.kalsin });
    assert.deepEqual([ayni.durum, ayni.govde.mesaj], [400, SAYIM_AYNI]);
  });

  test('T29, T50: kuyruğa hiç girmemiş adet ve önceki fire sonradan yazılmaz; bekleyen fire kapanır, izde adediyle durur', async () => {
    const e = await kur();
    const a = ac(e);
    await say(e, a, 10);
    const bekleyen = yeniId();
    // O sırada SmartES'ten sayılmayan istasyonun adedi kuyruğa girmez.
    const sayimKaynagi = (x: string) => o().sahip.sorgu('UPDATE istasyon SET sayim_kaynagi = $2 WHERE id = $1', [e.istasyonId, x]);
    await sayimKaynagi('terminal');
    await say(e, a, 60);
    assert.deepEqual(await kuyruk(a), ['10:yazildi']);
    await sayimKaynagi('ikisi');
    await fire(e, bekleyen, 3, 'ORN Eşlenmemiş');
    await devret(e, 'al', 'getir');
    await oku(e);
    assert.equal(await core(e), 100);
    // Devralmadan önce yazılmış fire sonradan okunur.
    await fire(e, yeniId(), 4, 'ORN Kirik', simdi - 30 * DK);
    assert.equal(await hurda(e), 0);
    await fire(e, yeniId(), 1);
    assert.equal(await hurda(e), 1);
    const { kayitlar } = await tamam<YonetimKayitlariCevabi>('GET', `${YOL(e)}/kayitlar`);
    assert.deepEqual(kayitlar[0]!.adimlar.map((x) => [x.kapanan, x.kapananFire]), [[50, 3]]);
  });

  test('T31: reddedilen SmartES sayımı ve eksi düzeltme sahip yapmaz; iki kanal aynı anda yazarsa tek sahip olur', async () => {
    const e = await kur();
    const a = ac(e);
    await say(e, a, 10);
    await devret(e, 'al');
    assert.equal(await terminalSay(e, -2), null);
    a.kisi = 'ORN-YOK';
    await say(e, a, 12);
    assert.equal(await no('SELECT count(*)::int AS id FROM uretim_emirleri_calisma_devri_sahibi s JOIN uretim_emirleri_calisma_devri d ON d.id = s.devir_id JOIN uretim_kaydi k ON k.id = d.baslat_kaydi_id WHERE k.is_emri_id = $1', [e.adimlar[0]!.id]), 0);
    a.kisi = 'ORN-OP1';
    const once = await core(e);
    a.ok = 17;
    const [, terminal] = await Promise.all([oku(e), terminalDevam(e)]);
    const son = await core(e) - once;
    assert.ok(terminal === null ? son === 0 : son === 5 && /SmartES/.test(terminal), `${String(terminal)} ${String(son)}`);
    assert.equal(await no('SELECT count(*)::int AS id FROM uretim_emirleri_calisma_devri_sahibi s JOIN uretim_emirleri_calisma_devri d ON d.id = s.devir_id JOIN uretim_kaydi k ON k.id = d.baslat_kaydi_id WHERE k.is_emri_id = $1', [e.adimlar[0]!.id]), 1);
  });

  test('T45: yalnız SmartES\'ten sayılan makine adıyla yazılır, terminal orada giremez; Al\'da SmartES yazar', async () => {
    const e = await kur(1, 'smartes');
    const a = ac(e);
    await say(e, a, 3);
    assert.equal((await onizle(e)).terminalsiz.length, 1);
    await devret(e, 'al');
    assert.notEqual(await terminalDevam(e), null);
    await say(e, a, 8);
    assert.equal(await core(e), 48);
  });

  test('T48: devirden sonra bitip yeniden başlayan çalışmada sahip, adımın normal kuralıyla belirlenir', async () => {
    const e = await kur();
    const a = ac(e);
    await say(e, a, 10);
    await devret(e, 'al');
    await say(e, a, 12);
    assert.match((await terminalDevam(e)) ?? 'devam etti', /./);
    assert.equal(await core(e), 52);
    assert.notEqual(await terminalBaslat(e), null);
  });

  test('T51: Al\'da SmartES\'in hatalı parçası CORE emrindeki gibi açılır, Durdur\'da açılmaz', async () => {
    const hatali = async (e: Emir) => no('SELECT count(*)::int AS id FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [e.id]);
    const e = await kur();
    await say(e, ac(e), 10);
    await devret(e, 'al');
    await fire(e, yeniId(), 2, 'ORN Rework');
    assert.equal(await hatali(e), 1);
    const f = await kur();
    await say(f, ac(f), 10);
    await devret(f, 'durdur');
    await fire(f, yeniId(), 2, 'ORN Rework');
    assert.equal(await hatali(f), 0);
  });

  test('T56: devralma ile okuma turu ve elle onay yarışır: iki sırada da adet bir kez, yazılamayan 0', async () => {
    for (const once of [true, false]) {
      const e = await kur();
      const a = ac(e);
      await say(e, a, 10);
      const { ozetler } = await onizle(e);
      a.ok = 15;
      const isler = [() => oku(e), () => devret(e, 'al', 'kalsin', ozetler.kalsin)];
      const [x, y] = once ? isler : [...isler].reverse();
      await Promise.all([x!(), y!()]);
      await o().vt.tx((db) => sayimlariYaz(db, new Date(simdi))); // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
      // Tur önce yazdıysa 5 sayılmış, devralma önce kapattıysa 5 kapanmıştır ya da sonraki artış olarak yazılmıştır.
      const n = await core(e);
      assert.ok(n === 50 || n === 55, String(n));
      assert.equal((await kuyruk(a)).reduce((t, s) => t + Number(s.split(':')[0]), 0), 15);
      assert.equal(await acikKayit(e), 0);
    }
    const e = await kur();
    const a = ac(e, 0, 'ORN-YOK');
    await say(e, a, 6);
    const idler = (await o().sahip.sorgu<{ id: number }>('SELECT id::int AS id FROM smartes_adet_onayi WHERE smartes_id = $1', [a.id])).map((x) => x.id);
    await devret(e, 'al');
    const r = await o().vt.tx((db) => adetOnayla(db, yoneticiId, idler));
    assert.equal(r.islenen, 0);
    assert.equal(await core(e), TABAN);
  });

  const TELAFI_EKLE = "INSERT INTO smartes_telafi (is_emri_id, tur, adet, kip, neden, yazan_kisi_id) VALUES ($1, $2, $3, 'gelecek', 'ORN neden', $4)";
  // CORE'a yazılmış, SmartES'e sonra girilecek denen adet: defter satırı ve sayımı.
  async function telafiYaz(e: Emir, tur: 'saglam' | 'hurda', adet: number): Promise<void> {
    const n = tur === 'hurda' ? String(await no("SELECT id FROM hurda_nedeni WHERE kod = 'ORN-DV'")) : 'NULL';
    await o().sahip.sorgu(`DO $$ BEGIN PERFORM set_config('tmiv2.smartes_yazar', 'telafi', true);
      INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id, kaynak, hurda_nedeni_id, zaman)
      VALUES (${String(e.id)}, ${String(yoneticiId)}, ${String(e.istasyonId)}, '${tur}', ${String(adet)}, false, ${String(e.adimlar[0]!.id)}, 'telafi', ${n}, '${new Date(simdi).toISOString()}'); END $$`); // saat-serbest: sahte saat
    await o().sahip.sorgu(TELAFI_EKLE, [e.adimlar[0]!.id, tur, adet, yoneticiId]);
  }
  const telafi = async (e: Emir): Promise<number> => (await o().sahip.tek<{ n: number }>('SELECT coalesce(sum(adet - kapanan), 0)::int AS n FROM smartes_telafi WHERE is_emri_id = $1', [e.adimlar[0]!.id]))!.n;

  test('kapanan hatalı parça hurda telafisini kapatmaz: SmartES aynı hurdayı sayınca CORE\'da bir kez durur; pencere açık telafiyi gösterir', async () => {
    const e = await kur();
    const a = ac(e, 0, 'ORN-YOK');
    await say(e, a, 5);
    await telafiYaz(e, 'hurda', 4);
    await fire(e, yeniId(), 3, 'ORN Rework');
    const g = (await onizle(e)).adimlar[0]!;
    assert.deepEqual([g.fire, g.telafi], [3, 4]);
    await devret(e, 'al');
    assert.deepEqual([await hurda(e), await telafi(e)], [4, 4]);
    const b = ac(e);
    await say(e, b, 1);
    await fire(e, yeniId(), 4);
    assert.deepEqual([await hurda(e), await telafi(e)], [4, 0]);
  });

  test('devralmadan önce olup ilk kez sonra okunan adet kapanırken telafisini de kapatır; sonraki gerçek üretim tam yazılır', async () => {
    const e = await kur();
    const bas = simdi;
    await oku(e);
    await telafiYaz(e, 'saglam', 6);
    await telafiYaz(e, 'hurda', 2);
    await devret(e, 'al');
    const gec = ac(e, 0, 'ORN-OP1', bas);
    await say(e, gec, 6);
    assert.deepEqual([await core(e), await telafi(e)], [TABAN + 6, 2]);
    await fire(e, yeniId(), 2, 'ORN Kirik', bas);
    assert.deepEqual([await hurda(e), await telafi(e)], [2, 0]);
    await say(e, gec, 11);
    assert.equal(await core(e), TABAN + 11);
  });

  test('T44: açılış adedi yazılmadan ve geçmişi okunurken devralınan emre alım turu açılış adedini eklemez, geçmiş okuması biter', async () => {
    const [e, dokunulmayan] = [await kur(), await kur()];
    for (const x of [e, dokunulmayan]) await o().sahip.sorgu('UPDATE smartes_is_emri SET taban_yazilan = NULL, gecmis_sayim_bitti = NULL WHERE adim_id = $1', [x.adimlar[0]!.id]);
    await devret(e, 'al');
    assert.equal((await alimTuru(o().vt, turOrtami())).tur, 'islendi');
    const ayna = async (x: Emir) => o().sahip.tek<{ taban: string | null; bitti: boolean }>('SELECT taban_yazilan::text AS taban, gecmis_sayim_bitti IS NOT NULL AS bitti FROM smartes_is_emri WHERE adim_id = $1', [x.adimlar[0]!.id]);
    assert.deepEqual([await core(e), await ayna(e)], [TABAN, { taban: null, bitti: true }]);
    assert.deepEqual([await core(dokunulmayan), await ayna(dokunulmayan)], [TABAN * 2, { taban: String(TABAN), bitti: false }], 'dokunulmayan emre yazılır');
  });

  test('T8: Durdur ve Al\'da SmartES\'e hiçbir yazma isteği gitmez; terminal ürettikten sonraki gönderim turlarında da', async () => {
    const [e, f] = [await kur(), await kur()];
    await say(e, ac(e), 10);
    await devret(e, 'durdur', 'getir');
    await devret(f, 'al');
    assert.equal(await terminalDevam(e), null);
    assert.equal(await terminalSay(e, 5), null);
    sahte.cagrilar.length = 0;
    // Tanımlanan operasyonu tanımayan SmartES'te gönderim adımı hiç denenmezdi.
    sahte.isleyiciler.set('OperationList', () => tablo([...e.adimlar, ...f.adimlar].map((a) => ({ CODE: a.makineKodu.replace('DVCNC', 'DVO').slice(0, 5), NAME: 'ORN' }))));
    for (let i = 0; i < 3; i += 1) assert.equal((await gonderimTuru(o().vt, turOrtami())).tur, 'islendi');
    await oku(f);
    assert.deepEqual(sahte.cagrilar.map((c) => c.metot).filter((m) => /Create|Update|Insert|Delete|Close|Set/i.test(m)), []);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM smartes_giden WHERE is_emri_id = ANY($1::int[])', [[e, f].flatMap((x) => x.adimlar.map((a) => a.id))]))!.n, 0);
  });

  // SmartES'teki iş emri satırları: devralınan emrin adımları, WorkordersList'in bütün sütunlarıyla.
  interface SatirHali { id: number; no: string; adet: number; bitti: boolean; pasif: boolean }
  async function smartesSatirlari(e: Emir, bicim: (s: Record<string, string>) => Record<string, string> = (s) => s): Promise<{ hal: SatirHali[]; yazmalar: () => Record<string, string>[] }> {
    const idler = new Map((await o().sahip.sorgu<{ no: string; id: number }>('SELECT smartes_no AS no, smartes_id::float8 AS id FROM smartes_is_emri WHERE adim_id = ANY($1::int[])', [e.adimlar.map((a) => a.id)])).map((x) => [x.no, x.id]));
    const hal: SatirHali[] = e.adimlar.map((a) => ({ id: idler.get(a.no)!, no: a.no, adet: 500, bitti: false, pasif: false }));
    // Tur bütün devralınan emirlere bakar: önceki testlerin emirleri sayıya karışmasın.
    await o().sahip.tx(async (db) => {
      await db.sorgu("SELECT set_config('tmiv2.smartes_devri', 'evet', true)");
      await db.sorgu("UPDATE uretim_emri SET smartes_sayimi = 'durdur', smartes_sayim_siniri = NULL WHERE smartes_yonetim = 'core' AND id <> $1", [e.id]);
    });
    sahte.isleyiciler.set('StocksList', () => tablo([{ ID: '77', STOCK_NO: 'ORN-SK', STOCK_DESCRIPTION: 'ORN flanş' }]));
    sahte.isleyiciler.set('WorkordersList', () => tablo(hal.map((x) => bicim({
      ID: String(x.id), WORKORDER_NO: x.no, TRACKING_NO: 'ORN-T', STOCK_ID: '77', STOCK_INFORMATION: 'ORN-SK - ORN flanş', WORKSTATION_INFORMATION: 'ORNS - ORN istasyon', OPERATION_INFORMATION: 'ORNO10 - ORN op',
      MACHINE_INFORMATION: 'ORNM1 - ORN tezgah', WORKORDER_DATE: '2026-12-01T00:00:00+03:00', DELIVERY_DATETIME: '2026-12-20T00:00:00+03:00', TOTAL_QUANTITY: String(x.adet), MULTIPLIER: '2', DESCRIPTION: 'ORN açıklama',
      PRIORITY: '3', PRIORITY2: '1', ISQUALITYCONTROL: 'true', ERP_ID: 'ORN-ERP', ROUTE_CODE: 'ORN-R', ESTIMATED_PREPARATION_TIME: '60', ESTIMATED_RUN_TIME: '30', ESTIMATED_RESET_TIME: '5',
      ISDONE: String(x.bitti), ISPASSIVE: String(x.pasif),
    }))));
    const acilan: string[] = [];
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', (p) => {
      const x = hal.find((y) => y.no === p['WorkOrdersNo']);
      if (x === undefined) acilan.push(p['WorkOrdersNo'] ?? '');
      else Object.assign(x, { adet: Number(p['Quantity']), bitti: p['IsDone'] === 'true', pasif: p['IsPassive'] === 'true' });
      return { tur: 'skaler', etkilenen: 1 };
    });
    sahte.cagrilar.length = 0;
    return { hal, yazmalar: () => { assert.deepEqual(acilan, []); return sahte.cagrilar.filter((c) => /Create|Update|Insert|Delete|Close|Set/i.test(c.metot)).map((c) => ({ metot: c.metot, ...c.parametreler })); } };
  }
  const guncellemeTuru = async () => { simdi += 5 * DK; return satirGuncellemeTuru(o().vt, turOrtami()); };
  const satirDurumu = async (e: Emir, i = 0) => (await tamam<YonetimKayitlariCevabi>('GET', `${YOL(e)}/kayitlar`)).satirlar[i]!;
  const emirAdedi = (e: Emir, adet: number) => o().sahip.sorgu('UPDATE uretim_emri SET adet = $2 WHERE id = $1', [e.id, adet]);
  const adimiBitir = (e: Emir, i = 0) => o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = coalesce(baslama, $2), bitis = $2, saglam_adet = 40 WHERE id = $1", [e.adimlar[i]!.id, new Date(simdi)]); // saat-serbest: sahte saat

  test('satır güncelleme: ayar kapalıyken ve Durdur\'da SmartES\'e hiçbir şey gitmez; emir sayfası satırın orada kapatılacağını bildirir', async () => {
    const [e, f] = [await kur(), await kur()];
    await devret(e, 'al');
    await devret(f, 'durdur');
    const { yazmalar } = await smartesSatirlari(e);
    for (const x of [e, f]) { await emirAdedi(x, 450); await adimiBitir(x); }
    assert.equal((await guncellemeTuru()).tur, 'akis-kapali');
    assert.deepEqual([yazmalar(), await satirDurumu(e)], [[], { opNo: 10, smartesNo: e.adimlar[0]!.no, acik: true, guncellenir: false, adimKapali: true, sonGonderim: null, bekliyor: false, neden: null }]);
    await ayar('smartes.devralinan-guncelleme', true);
    try {
      assert.equal((await satirDurumu(f)).guncellenir, false);
      const once = yazmalar().length;
      await guncellemeTuru();
      assert.deepEqual(yazmalar().slice(once).map((x) => x['WorkOrdersNo']), [e.adimlar[0]!.no]);
    } finally { await ayar('smartes.devralinan-guncelleme', false); }
  });

  test('satır güncelleme: adet ve kapanış var olan satıra bir kez gider, öteki alanlar SmartES\'teki değeriyle korunur; kapanan satır yeniden açılmaz', async () => {
    const e = await kur(2);
    await devret(e, 'al');
    const { hal, yazmalar } = await smartesSatirlari(e);
    await ayar('smartes.devralinan-guncelleme', true);
    try {
      await guncellemeTuru();
      assert.deepEqual(yazmalar(), []);
      await emirAdedi(e, 450);
      assert.equal((await satirDurumu(e)).bekliyor, true);
      assert.deepEqual(await guncellemeTuru(), { tur: 'islendi', gonderilen: 2, kapanan: 0, hatali: 0 });
      assert.equal(sahte.cagrilar.filter((c) => c.metot === 'WorkordersList').length, 1, 'iki satır tek okumadan gider');
      const [ilk] = yazmalar();
      const { WorkOrdersDate, DeliveryDatetime, ...alanlar } = ilk!;
      assert.deepEqual(alanlar, {
        metot: 'WorkOrdersCreateUpdate', WorkOrdersNo: e.adimlar[0]!.no, WorkstationCode: 'ORNS', OperationCode: 'ORNO10', MachineCode: 'ORNM1', StockNo: 'ORN-SK', Quantity: '450', Multiplier: '2',
        EstimatedPreparationTime: '60', EstimatedRunTime: '30', EstimatedResetTime: '5', Description: 'ORN açıklama', Priority: '3', IsPassive: 'false', IsDone: 'false', IsQualityControl: 'true',
        StockDescription: 'ORN flanş', ErpID: 'ORN-ERP', Priority2: '1', TrackingNo: 'ORN-T', RouteCode: 'ORN-R',
      });
      assert.deepEqual([WorkOrdersDate, DeliveryDatetime].map((x) => x!.slice(0, 10)), ['2026-12-01', '2026-12-20']);
      await guncellemeTuru();
      assert.equal(yazmalar().length, 2);
      await adimiBitir(e);
      assert.deepEqual(await guncellemeTuru(), { tur: 'islendi', gonderilen: 0, kapanan: 1, hatali: 0 });
      assert.deepEqual(hal.map((x) => [x.adet, x.bitti, x.pasif]), [[450, true, false], [450, false, false]]);
      assert.deepEqual([(await satirDurumu(e)).acik, (await satirDurumu(e, 1)).acik], [false, true]);
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL, bitis = NULL, saglam_adet = NULL WHERE id = $1", [e.adimlar[0]!.id]);
      await emirAdedi(e, 460);
      await guncellemeTuru();
      assert.deepEqual(yazmalar().map((x) => [x['WorkOrdersNo'], x['Quantity'], x['IsDone']]), [[e.adimlar[0]!.no, '450', 'false'], [e.adimlar[1]!.no, '450', 'false'], [e.adimlar[0]!.no, '450', 'true'], [e.adimlar[1]!.no, '460', 'false']]);
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = $2 WHERE id = $1", [e.id, new Date(simdi)]); // saat-serbest: sahte saat
      await guncellemeTuru();
      assert.deepEqual(hal.map((x) => [x.bitti, x.pasif]), [[true, false], [false, true]]);
    } finally { await ayar('smartes.devralinan-guncelleme', false); }
  });

  test('satır güncelleme: SmartES\'in vardiya sonunda bitirdiği adım SmartES\'te kapatılmaz; kişinin bitirdiği kapanır, yeniden açılınca nedeni yazar, SmartES\'te açılınca adet yeniden gider', async () => {
    const e = await kur(2);
    const [a, b] = [ac(e, 0), ac(e, 1)];
    await oku(e);
    await devret(e, 'al');
    assert.equal(await terminalDevam(e, 1), null);
    await say(e, a, 10);
    a.bit = simdi;
    await oku(e);
    const { hal, yazmalar } = await smartesSatirlari(e);
    const adimDurumu = async (i: number) => (await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [e.adimlar[i]!.id]))!.durum;
    assert.deepEqual([await adimDurumu(0), await adimDurumu(1), await core(e)], ['tamam', 'calisiyor', TABAN + 10]);
    await ayar('smartes.devralinan-guncelleme', true);
    try {
      await guncellemeTuru();
      const d = await satirDurumu(e);
      assert.deepEqual([yazmalar(), d.acik, d.adimKapali, d.bekliyor], [[], true, true, false]);
      // Terminalin devralıp sürdürdüğü ikinci adımı, SmartES'in satırı sürerken terminal bitirir.
      const k = await terminalci();
      assert.equal(await denenen(o().vt.tx((db) => emirBitir(db, k, e.id, undefined, an(), e.adimlar[1]!.id))), null);
      b.bit = simdi;
      await oku(e);
      await smartesSatirlari(e).then((x) => { Object.assign(hal, x.hal); });
      await guncellemeTuru();
      assert.deepEqual(hal.map((x) => [x.bitti, x.pasif]), [[false, false], [true, false]]);
      await tamam('POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.adimlar[1]!.id)}/bitisi-geri-al`, {});
      await emirAdedi(e, 450);
      await guncellemeTuru();
      assert.deepEqual([(await satirDurumu(e, 1)).neden, hal.map((x) => x.adet)], [SATIR_KAPALI, [450, 500]]);
      hal[1]!.bitti = false;
      simdi += 60 * DK;
      await guncellemeTuru();
      assert.deepEqual([(await satirDurumu(e, 1)).neden, hal.map((x) => [x.adet, x.bitti])], [null, [[450, false], [450, false]]]);
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = $2 WHERE id = $1", [e.id, new Date(simdi)]); // saat-serbest: sahte saat
      await guncellemeTuru();
      assert.deepEqual(hal.map((x) => [x.bitti, x.pasif]), [[true, false], [false, true]], 'emri kişi iptal edince SmartES\'in bitirdiği adım da kapanır');
    } finally { await ayar('smartes.devralinan-guncelleme', false); }
  });

  test('satır güncelleme: adımı SmartES\'in bitirdiği, çalışmış her satırın bitişinden anlaşılır; yalnız hazırlığı yazılmış satır sayılmaz', async () => {
    const e = await kur();
    const [a, b] = [ac(e), ac(e)];
    await oku(e);
    const bitirdi = async (...satirlar: readonly (readonly string[])[]): Promise<boolean> => {
      await o().sahip.sorgu('DELETE FROM smartes_hareket WHERE smartes_id = ANY($1::bigint[])', [[a.id, b.id]]);
      for (const [i, turler] of satirlar.entries()) for (const [j, tur] of turler.entries()) await o().sahip.sorgu(
        "INSERT INTO smartes_hareket (smartes_id, sira, tur, an, durum, olusma, yazilma, kisi_id, is_emri_id) VALUES ($1, $2, $3, $4, 'yazildi', $4, $4, $5, $6)",
        [[a, b][i]!.id, j + 1, tur.replace('gec-', ''), new Date(simdi + (tur === 'gec-ayar' ? 5 : j) * DK), operatorId, e.adimlar[0]!.id]); // saat-serbest: sahte saat
      return (await smartesinBitirdikleri(o().vt, [e.adimlar[0]!.id])).has(e.adimlar[0]!.id);
    };
    const calisti = ['baslat', 'bitir'];
    assert.deepEqual([await bitirdi(calisti), await bitirdi(calisti, ['ayar']), await bitirdi(calisti, calisti)], [true, true, true]);
    assert.deepEqual([await bitirdi(calisti, ['baslat']), await bitirdi(['ayar']), await bitirdi()], [false, false, false], 'ikinci satır çalışırken bitiren kişidir');
    assert.equal(await bitirdi(calisti, ['gec-ayar']), false, 'bitişten sonraki hazırlık adımı yeniden açmıştır');
  });

  test('satır güncelleme: cevabı alınamayan gönderim yinelenir; kendi yazdığı adet elle değiştirilmiş sayılmaz', async () => {
    const e = await kur();
    await devret(e, 'al');
    const { hal, yazmalar } = await smartesSatirlari(e);
    const kabul = sahte.isleyiciler.get('WorkOrdersCreateUpdate')!;
    sahte.isleyiciler.set('WorkOrdersCreateUpdate', (p, n) => { void kabul(p, n); return { tur: 'fault', ileti: 'ORN cevap yok' }; });
    await ayar('smartes.devralinan-guncelleme', true);
    try {
      await emirAdedi(e, 450);
      await guncellemeTuru();
      assert.deepEqual([hal[0]!.adet, (await satirDurumu(e)).bekliyor], [450, true]);
      sahte.isleyiciler.set('WorkOrdersCreateUpdate', kabul);
      simdi += 60 * DK;
      await guncellemeTuru();
      const d = await satirDurumu(e);
      assert.deepEqual([d.neden, d.bekliyor, hal[0]!.adet, yazmalar().at(-1)!['Quantity']], [null, false, 450, '450']);
    } finally { await ayar('smartes.devralinan-guncelleme', false); }
  });

  test('satır güncelleme: SmartES\'te elle değiştirilmiş adet ezilmez, neden yazar; kapanış o adetle gider', async () => {
    const e = await kur();
    await devret(e, 'al');
    const { hal, yazmalar } = await smartesSatirlari(e);
    hal[0]!.adet = 600;
    await ayar('smartes.devralinan-guncelleme', true);
    try {
      await emirAdedi(e, 510);
      await guncellemeTuru();
      assert.deepEqual([(await satirDurumu(e)).neden, yazmalar()], ["SmartES'te adet 600 yapılmış; ezilmez, adedi orada düzeltin.", []]);
      await adimiBitir(e);
      await guncellemeTuru();
      assert.deepEqual(hal.map((x) => [x.adet, x.bitti]), [[600, true]]);
    } finally { await ayar('smartes.devralinan-guncelleme', false); }
  });

  test('satır güncelleme: adım başka satıra bağlanınca taban o satırın adediyle yeniden başlar; başka emre katılan emrin satırı kapatılmaz', async () => {
    const [e, f] = [await kur(), await kur()];
    await devret(e, 'al');
    const { hal, yazmalar } = await smartesSatirlari(e);
    await ayar('smartes.devralinan-guncelleme', true);
    try {
      await emirAdedi(e, 450);
      await guncellemeTuru();
      assert.equal(yazmalar().length, 1);
      const yeni = yeniId();
      await o().sahip.tx(async (db) => {
        await db.sorgu("SELECT set_config('tmiv2.smartes_yazar', 'evet', true)");
        await db.sorgu('UPDATE smartes_is_emri SET smartes_id = $2, adet = 300 WHERE adim_id = $1', [e.adimlar[0]!.id, yeni]);
        await db.sorgu('UPDATE uretim_emirleri_is_emri SET smartes_id = $2 WHERE id = $1', [e.adimlar[0]!.id, yeni]);
      });
      Object.assign(hal[0]!, { id: yeni, adet: 300 });
      await guncellemeTuru();
      assert.equal(yazmalar().length, 1, 'yeni satırın tabanı bugünkü adettir');
      await emirAdedi(e, 460);
      await guncellemeTuru();
      assert.deepEqual(hal.map((x) => x.adet), [310]);
      await o().sahip.tx(async (db) => {
        await db.sorgu("SELECT set_config('tmiv2.smartes_yazar', 'evet', true)");
        await db.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = $3, birlestigi_emir_id = $2 WHERE id = $1", [e.id, f.id, new Date(simdi)]); // saat-serbest: sahte saat
      });
      const once = yazmalar().length;
      await guncellemeTuru();
      assert.deepEqual([yazmalar().length - once, hal.map((x) => [x.bitti, x.pasif]), (await tamam<YonetimKayitlariCevabi>('GET', `${YOL(e)}/kayitlar`)).satirlar], [0, [[false, false]], []]);
    } finally { await ayar('smartes.devralinan-guncelleme', false); }
  });

  test('satır güncelleme: SmartES\'teki proje korunur; proje listesi okunamazsa gönderilmez', async () => {
    const e = await kur();
    await devret(e, 'al');
    const { hal, yazmalar } = await smartesSatirlari(e, (s) => ({ ...s, PROJECT_ID: '9' }));
    const yaz = sahte.isleyiciler.get('WorkOrdersCreateUpdate')!;
    sahte.isleyiciler.set(IS_EMRI_PROJE_METODU, yaz);
    sahte.isleyiciler.set('ProjectList', () => ({ tur: 'fault', ileti: 'ORN' }));
    await ayar('smartes.devralinan-guncelleme', true);
    try {
      await emirAdedi(e, 450);
      await guncellemeTuru();
      assert.match((await satirDurumu(e)).neden ?? '', /okunamayan alan: proje/);
      assert.deepEqual(yazmalar(), []);
      sahte.isleyiciler.set('ProjectList', () => tablo([{ ID: '9', CODE: 'ORN-PR' }]));
      simdi += 60 * DK;
      await guncellemeTuru();
      assert.deepEqual([yazmalar().map((x) => [x['metot'], x['ProjectCode'], x['Quantity']]), hal[0]!.adet], [[[IS_EMRI_PROJE_METODU, 'ORN-PR', '450']], 450]);
    } finally { await ayar('smartes.devralinan-guncelleme', false); }
  });

  test('satır güncelleme: gönderim işi satırları da günceller; bölünmüş emirde adet gitmez, iptal adım pasif kapanır', async () => {
    const [e, f] = [await kur(2), await kur()];
    await devret(e, 'al');
    const { hal, yazmalar } = await smartesSatirlari(e);
    await ayar('smartes.devralinan-guncelleme', true);
    const saat = () => new Date(simdi); // saat-serbest: sahte saat
    try {
      await emirAdedi(e, 450);
      simdi += 60 * DK;
      gonderimTetiginiSifirla(saat);
      await gonderimTiki(o().vt, saat, turOrtami());
      assert.deepEqual(hal.map((x) => x.adet), [450, 450]);
      await o().sahip.tx(async (db) => {
        await db.sorgu("SELECT set_config('tmiv2.smartes_yazar', 'evet', true)");
        await db.sorgu('UPDATE uretim_emri SET ust_emir_id = $1, bolunme_sira = 1 WHERE id = $2', [e.id, f.id]);
      });
      await emirAdedi(e, 400);
      await guncellemeTuru();
      assert.deepEqual([(await satirDurumu(e)).neden, yazmalar().length], [SATIR_BOLUNDU, 2]);
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = coalesce(baslama, $2), bitis = $2 WHERE id = $1", [e.adimlar[1]!.id, new Date(simdi)]); // saat-serbest: sahte saat
      await adimiBitir(e);
      await guncellemeTuru();
      assert.deepEqual(hal.map((x) => [x.adet, x.bitti, x.pasif]), [[450, true, false], [450, false, true]]);
    } finally { await ayar('smartes.devralinan-guncelleme', false); }
  });

  test('satır güncelleme: satır SmartES\'te yoksa, numara birden çok satırdaysa, kapalıysa ya da bir alanı okunamıyorsa hiçbir şey gitmez, yenisi açılmaz; neden emirde yazar', async () => {
    await ayar('smartes.devralinan-guncelleme', true);
    try {
      const dene = async (ad: string, neden: string | RegExp, boz: (hal: SatirHali[], e: Emir) => unknown, bicim?: (s: Record<string, string>) => Record<string, string>): Promise<Emir> => {
        const e = await kur();
        await devret(e, 'al');
        const { hal, yazmalar } = await smartesSatirlari(e, bicim);
        await emirAdedi(e, 450);
        await boz(hal, e);
        assert.deepEqual([(await guncellemeTuru()), yazmalar()], [{ tur: 'islendi', gonderilen: 0, kapanan: 0, hatali: 1 }, []], ad);
        const d = await satirDurumu(e);
        if (typeof neden === 'string') assert.equal(d.neden, neden, ad); else assert.match(d.neden ?? '', neden, ad);
        await emirAdedi(e, 500);
        return e;
      };
      await dene('yok', SATIR_YOK, (hal) => { hal.length = 0; });
      await dene('başka satır', SATIR_YOK, (hal) => { hal[0]!.id += 900_000; });
      await dene('listede iki satır', SATIR_COK, (hal) => { hal.push({ ...hal[0]!, id: yeniId(), bitti: true }); });
      await dene('aynada iki satır', SATIR_COK, (_, e) => o().sahip.sorgu(
        `INSERT INTO smartes_is_emri (smartes_id, smartes_no, pasif, bitti, ham, durum, ilk_okuma, son_okuma) VALUES ($1, $2, false, true, '{}', 'kapandi', $3, $3)`, [yeniId(), e.adimlar[0]!.no, new Date(simdi)])); // saat-serbest: sahte saat
      await dene('kapalı', SATIR_KAPALI, (hal) => { hal[0]!.bitti = true; });
      await dene('alan yok', /okunamayan alan: çarpan, rota/, () => {}, ({ MULTIPLIER: _, ROUTE_CODE: _r, ...s }) => s);
      await dene('sayı', /okunamayan alan: adet, çarpan/, () => {}, (s) => ({ ...s, MULTIPLIER: 'ORN', TOTAL_QUANTITY: 'ORN' }));
      await dene('makineler', /okunamayan alan: makine/, () => {}, (s) => ({ ...s, MACHINE_INFORMATION: 'ORNM1 - ORN, ORNM2 - ORN' }));
      // SmartES reddederse adet gitmemiş sayılır; bekleme süresi dolmadan yinelenmez, dolunca aynı hedef adet gider.
      const e = await kur();
      await devret(e, 'al');
      const { hal, yazmalar } = await smartesSatirlari(e);
      const kabul = sahte.isleyiciler.get('WorkOrdersCreateUpdate')!;
      sahte.isleyiciler.set('WorkOrdersCreateUpdate', () => ({ tur: 'skaler', etkilenen: 0, hata: 'ORN ret' }));
      await emirAdedi(e, 450);
      await guncellemeTuru();
      assert.deepEqual([(await satirDurumu(e)).neden, yazmalar().length, hal[0]!.adet], ['SmartES reddetti: ORN ret', 1, 500]);
      sahte.isleyiciler.set('WorkOrdersCreateUpdate', kabul);
      assert.equal((await satirGuncellemeTuru(o().vt, turOrtami())).tur, 'islendi');
      assert.equal(yazmalar().length, 1);
      simdi += 60 * DK;
      await guncellemeTuru();
      assert.deepEqual([(await satirDurumu(e)).neden, yazmalar().map((x) => x['Quantity']), hal[0]!.adet], [null, ['450', '450'], 450]);
    } finally { await ayar('smartes.devralinan-guncelleme', false); }
  });

  test('T34, T57: devralmada kapanan kayıt hiçbir bekleyen ya da yazılamayan listesinde ve sayacında yoktur', async () => {
    const e = await kur();
    const a = ac(e);
    await oku(e);
    const sayaclar = async () => {
      const db = o().vt;
      const izleme = (await makineIzlemeleri(db, 'dogrudan')).find((x) => x.makineKodu === e.adimlar[0]!.makineKodu);
      const { bekleyenSaglam, bekleyenHurda, kisiBekleyenHareket } = await gecisOzeti(db, 'dogrudan');
      const onaylar = async (gorunum: 'bekliyor' | 'yazilamayan') => (await db.tx((x) => adetOnaylari(x, { sayfa: 1, sayfaBoyu: 50, gorunum, emir: e.id }))).toplam;
      const akis = (await uretimAkisiSayimlari(db, AKIS_PENCERESI)).filter((x) => x.makineKodu === e.adimlar[0]!.makineKodu).length;
      return {
        menu: await menuOnaySayisi(db, 'dogrudan') + await menuOnaySayisi(db, 'onayla'), bekliyor: await onaylar('bekliyor'), yazilamayan: await onaylar('yazilamayan'), akis,
        gecis: bekleyenSaglam + bekleyenHurda + kisiBekleyenHareket, makine: [izleme?.bekleyenOnay ?? 0, izleme?.kisiBekleyen ?? 0, izleme?.hataliHareket ?? 0],
        emir: (await yazilamayanSayimlar(db, [e.adimlar[0]!.id])).length, kapanisEngeli: [...(await yazilmamisKayitlar(db, [e.adimlar[0]!.no])).values()].reduce((n, x) => n + x.sayim + x.hareket, 0),
        devreye: (await tamam<{ emirler: { devreye: string | null }[] }>('GET', `/smartes/emir-durumlari?emir=${String(e.id)}`)).emirler[0]!.devreye,
      };
    };
    const once = await sayaclar();
    a.kisi = 'ORN-YOK';
    await say(e, a, 4);
    await fire(e, yeniId(), 2, 'ORN eşlenmemiş');
    const bekleyen = await sayaclar();
    assert.ok(bekleyen.menu > once.menu && bekleyen.yazilamayan !== 0 && bekleyen.emir > 0 && bekleyen.kapanisEngeli > 0 && bekleyen.gecis > once.gecis && bekleyen.makine[0]! > 0, JSON.stringify(bekleyen));
    await devret(e, 'durdur');
    assert.deepEqual(await sayaclar(), once);
    assert.deepEqual((await tamam<YonetimKayitlariCevabi>('GET', `${YOL(e)}/kayitlar`)).kayitlar[0]!.adimlar.map((x) => [x.kapanan, x.kapananFire]), [[4, 2]]);
  });

  test('T42: CORE\'da açılan emirde başlatma ve sayım devralma kaydını hiç okumaz ve yazmaz', async () => {
    const e = await kur();
    const kart = await o().sahip.tek<{ kart: number; rev: number; tip: number }>(
      'SELECT u.malzeme_no AS kart, u.kaynak_rota_revizyonu_id AS rev, i.operasyon_tipi_id AS tip FROM uretim_emri u JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = u.id WHERE u.id = $1', [e.id]);
    const [k, t] = [await yonetici(), await terminalci()];
    const c = await o().vt.tx((db) => uretimEmriAc(db, k, {
      projeId: null, malzemeNo: kart!.kart, adet: 5, teslim: '2026-12-20', kaynakRotaRevizyonId: kart!.rev, emirTuru: 'stok',
      isEmirleri: [{ sira: 1, opNo: 10, ad: 'ORN adım', operasyonTipiId: kart!.tip, kaynak: { tur: 'makine', id: e.adimlar[0]!.makineId }, ayarSuresiDk: '5', birimSureDk: '1', terminGun: null, bagimlilik: 'bagimsiz', devirAdedi: null, talimatSurumu: null, kontrolListesi: [] }],
    }));
    const sorgular: [sql: string, deger: unknown][] = [];
    const adim = c.isEmriIdleri[0]!;
    await o().vt.tx(async (db) => {
      // Sarılmış db kayıt noktası açamaz: işlemin kendi db'si izlenir.
      const asil = { sorgu: db.sorgu, tek: db.tek };
      Object.assign(db, {
        sorgu: (sql: string, ...x: unknown[]) => { sorgular.push([sql, x[0]]); return Reflect.apply(asil.sorgu, db, [sql, ...x]); },
        tek: (sql: string, ...x: unknown[]) => { sorgular.push([sql, x[0]]); return Reflect.apply(asil.tek, db, [sql, ...x]); },
      });
      await emirBaslat(db, t, c.uretimEmriId, [e.adimlar[0]!.makineId], an(), adim);
      await emirSayim(db, t, c.uretimEmriId, { tur: 'saglam', adet: 1, makineId: e.adimlar[0]!.makineId }, { isEmriId: adim, an: an() });
    });
    assert.ok(sorgular.length > 5);
    assert.deepEqual(sorgular.filter(([sql, deger]) => /INSERT INTO uretim_emirleri_calisma_devri|smartes_yonetim_kaydi/.test(sql) || (/smartes_esitleme_ani/.test(sql) && (deger as unknown[])[0] === adim)).map(([sql]) => sql.slice(0, 80)), []);
  });

  test('T69: "getir"de engelli adım kalır, öteki iki adım bir kez getirilir; sonraki okuma eklemez', async () => {
    const e = await kur(3);
    const [a, b, c] = [ac(e, 0, 'ORN-YOK'), ac(e, 1, 'ORN-YOK'), ac(e, 2, 'ORN-YOK')];
    [a.ok, b.ok] = [6, 7];
    await say(e, c, 8);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET gecmis_sayim_bitti = NULL WHERE adim_id = $1', [e.adimlar[1]!.id]);
    assert.deepEqual((await onizle(e)).adimlar.map((x) => [x.eklenecek, x.engel]), [[6, null], [0, GECMIS_OKUNUYOR], [8, null]]);
    await devret(e, 'durdur', 'getir');
    await oku(e);
    assert.deepEqual([await core(e), await core(e, 1), await core(e, 2)], [TABAN + 6, TABAN, TABAN + 8]);
  });

  test('rozet: SmartES yönetirken "smartesten"; devralınca seçime göre değişir, adım SmartES\'ten kalır', async () => {
    const e = await kur();
    const durumlar = async () => { const [x] = (await o().vt.tx((db) => emirDurumlari(db, [e.id], null))).emirler; return [x!.toplam.durum, x!.adimlar[0]!.durum]; };
    assert.deepEqual(await durumlar(), ['smartesten', 'smartesten']);
    await devret(e, 'al');
    assert.deepEqual(await durumlar(), ['core-yonetir-al', 'smartesten']);
    await gecis(e, 'durdur');
    assert.deepEqual(await durumlar(), ['core-yonetir', 'smartesten']);
  });
});
