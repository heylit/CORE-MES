import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { setTimeout as bekle } from 'node:timers/promises';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { DevreyeOnizlemesi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import type { TelafiKipi } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import type { DevralmaOnizlemesi } from '#paylasilan/sozlesme/smartes-devralma.ts';
import type { UretimGirisiCevabi, UretimGirisiKayitlariCevabi, UretimGirisiKontrolCevabi } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { smartesBaglari } from '../../kablolama/smartes.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { hammaddeGirisiIzle } from '../stok/disari.ts';
import { hammaddeGirisiCozucusu, smartesEmriAc, smartesHareketi } from '../uretim-emirleri/disari.ts';
import { VARSAYILAN_AD_ALANI } from './ayar.ts';
import { CORE_FAZLA } from './devreye-alma-kurallar.ts';
import { smartesIstemcisiKur } from './istemci.ts';
import { listeKayitlari } from './kurallar.ts';
import { acanAlanlari, sahteKullaniciListesi, sahteSmartesAc, type SahteCevap, type SahteSmartes } from './sahte-smartes.ts';
import {
  acikIsMakineleri, acikIsTuru, adetOnayla, adetReddet, gecmisSayimOku, hareketleriYaz, kaliteAmbarTuru, okumaTuru, rotaAdimCozucusuKaydet, sayimlariYaz, smartesEmriAciciKaydet,
  yeniBekleyenBellegi, yeniOkumaBellegi, type TurOrtami,
} from './servis.ts';
import { aktarimSirasiAl, hareketleriEkle, listeYaz } from './sorgular.ts';
import { TELAFI_KIP_SEC } from './telafi-kurallar.ts';

// 4770 D4: SmartES'in saydığı operasyonda tablodan yazılan toplam ve SmartES'in sonraki sayımından düşülmesi. Sayımlar sahte SmartES'ten
// gerçek okuma turuyla gelir, toplam gerçek uçtan yazılır. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const TABAN = 1;
const tablo = (satirlar: Record<string, string>[]): SahteCevap => ({ tur: 'tablo', satirlar });
type Toplam = [eski: number | null, yeni: number];
interface Yazim { saglam?: Toplam; hurda?: Toplam; telafi?: TelafiKipi }

describe('4770 D4 SmartES telafisi (gerçek PostgreSQL, sahte SmartES)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  const cerezler = new Map<string, string>();
  let [yoneticiId, operatorId, hurdaNedeni, sayac, sonId] = [0, 0, 0, 0, 4_770_000];
  let simdi = Date.parse('2026-11-02T08:00:00Z');
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const no = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;
  const yeniId = (): number => (sonId += 1);

  async function istek<T>(yontem: 'GET' | 'POST', yol: string, govde?: unknown, kim = 'yonetici'): Promise<{ durum: number; ham: string; govde: T & { mesaj?: string; alan?: string; ayrinti?: unknown } }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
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
      const y = await yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi: `tl-${ad}`, parola: PAROLA });
      if (rolKodu !== null) {
        await rolAta(db, yoneticiId, y, await no('SELECT id FROM rol WHERE kod = $1', [rolKodu]));
        await rolAl(db, yoneticiId, y, await no("SELECT id FROM rol WHERE kod = 'yonetici'"));
      }
      return y;
    });
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: `tl-${ad}`, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
    return id;
  }
  const turOrtami = (): TurOrtami => ({
    istemci: smartesIstemcisiKur({ adres: sahte.adres, adAlani: VARSAYILAN_AD_ALANI }, { bekle: async () => {}, istekSuresiMs: 5000, listeSuresiMs: 5000 }),
    saat: () => new Date(simdi), okumalar: yeniOkumaBellegi(), bekleyenler: yeniBekleyenBellegi(),
  });

  // Adımları SmartES'e bağlı, geçmişi okunmuş ve başlamış SmartES emri. sayilan: adım başına SmartES'in saydığı, CORE'a yazılmış sağlam;
  // biri açılış adedidir (taban: ilk parça onaylı sayılır), gerisi okuma turuyla gelir.
  interface Kurulum { emirId: number; ie: number[]; no: string[]; makine: string[]; durumId: number[]; saydi: number[] }
  async function kur(sayilan: number[], adet = 100, ilkParcaOnayli = true): Promise<Kurulum> {
    sayac += 1;
    const harf = String.fromCharCode(65 + Math.floor(sayac / 26)) + String.fromCharCode(65 + (sayac % 26));
    const merkez = await tamam<{ id: number }>('POST', '/is-merkezleri', { kod: `TLM${harf}`, ad: 'ORN merkez' });
    const ist = await tamam<{ id: number }>('POST', '/istasyonlar', { kod: `TLI${harf}`, ad: 'ORN istasyon', isMerkeziId: merkez.id, tip: 'talasli' });
    await ata('istasyon', ist.id, `TLS${harf}`);
    const makineler: number[] = [];
    const makine = sayilan.map((_, i) => `TLCNC${harf}${String(i)}`);
    for (const [i, kod] of makine.entries()) {
      makineler.push(await no('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TLT${harf}${String(i)}`, 'ORN tezgah', ist.id]));
      await ata('makine', makineler[i]!, kod);
    }
    const tip = await no("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'ORN tip', 'TAL') RETURNING id", [`TLO${harf}`]);
    const kart = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORNTL-', $2, 'aktif', $3, $4, $4) RETURNING no`, [`orntl-${String(sayac)}`, sayac, JSON.stringify({ id: `orntl-${String(sayac)}`, com: { ad: 'ORN flanş' } }), yoneticiId]))!.no;
    const rev = await no("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [kart, yoneticiId]);
    const baglar = sayilan.map(yeniId);
    const { uretimEmriId: emirId, isEmriIdleri } = await o().vt.tx(async (db) => smartesEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      malzemeNo: kart, adet, teslim: '2026-12-20', kaynakRotaRevizyonId: rev, smartesNo: `ORN-TL${String(sayac)}`, emirTuru: 'stok',
      isEmirleri: sayilan.map((_, i) => ({
        sira: i + 1, opNo: (i + 1) * 10, ad: `ORN adım ${String(i + 1)}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makineler[i]! }, ayarSuresiDk: '5', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      })),
    }, baglar));
    const k: Kurulum = { emirId, ie: [...isEmriIdleri], no: sayilan.map((_, i) => `ORN-TL${String(sayac)}-${String(i)}`), makine, durumId: sayilan.map(yeniId), saydi: sayilan.map(() => TABAN) };
    for (const i of sayilan.keys()) {
      await o().sahip.sorgu(
        `INSERT INTO smartes_is_emri (smartes_id, smartes_no, takip_no, stok, operasyon, adet, uretilen, taban_uretilen, taban_yazilan, gecmis_sayim_bitti, pasif, bitti, ham, durum, adim_id, ilk_okuma, son_okuma)
         VALUES ($1, $2, $3, 'ORN-SK', $4, $5, $8, $8, $8, $6, false, false, '{}', 'alindi', $7, $6, $6)`, [baglar[i], k.no[i], `ORN-TL${String(sayac)}`, `TLO${harf}${String(i)}`, adet, new Date(simdi), k.ie[i], TABAN]);
    }
    const acilis = new Date(simdi - 3_600_000).toISOString();
    for (const ie of k.ie) {
      await o().vt.tx((db) => smartesHareketi(db, operatorId, emirId, ie, { tur: 'baslat', an: acilis }, 1));
      if (ilkParcaOnayli) await o().sahip.sorgu(`DO $$ BEGIN PERFORM set_config('tmiv2.smartes_yazar', 'evet', true);
        INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id, kaynak, zaman)
        VALUES (${String(emirId)}, ${String(yoneticiId)}, ${String(ist.id)}, 'saglam', ${String(TABAN)}, false, ${String(ie)}, 'gecmis', '${acilis}'); END $$`);
    }
    await o().sahip.sorgu("UPDATE istasyon SET sayim_kaynagi = 'smartes', sayim_kaynagi_gecerlilik = '2026-01-01' WHERE id = $1", [ist.id]);
    for (const [i, n] of sayilan.entries()) await say(k, n, i);
    return k;
  }
  const an = (dk: number): string => new Date(simdi + dk * 60_000).toISOString().slice(0, 19);
  let acan = 'ORN-OP1';
  const durumSatirlari = (k: Kurulum) => k.ie.flatMap((_, i) => (k.saydi[i] === TABAN ? [] : [{
    WORKORDER_STATUS_ID: String(k.durumId[i]), WORKORDER_NO: k.no[i]!, MACHINE_CODE: k.makine[i]!, OK: String(k.saydi[i]! - TABAN), START_DATETIME: '2026-11-02T07:30:00', ...acanAlanlari(acan),
  }]));
  // Kullanıcı aynası satırlardaki numaraların kodlarını taşır.
  const durumuKur = async (k: Kurulum): Promise<void> => {
    const satirlar = durumSatirlari(k);
    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo(satirlar));
    await o().vt.tx((db) => listeYaz(db, 'kullanici', listeKayitlari('kullanici', sahteKullaniciListesi()).kayitlar, new Date(simdi)));
    simdi += 5 * 60_000;
  };
  const oku = async (k: Kurulum): Promise<void> => {
    await durumuKur(k);
    assert.equal((await okumaTuru(o().vt, 'is-emri-durumu', turOrtami())).tur, 'okundu');
  };
  // SmartES'in saydığı toplam n olur: iş emri aynası ve üretim durumu birlikte ilerler, okuma turu farkı CORE'a yazar.
  async function say(k: Kurulum, n: number, i = 0): Promise<void> {
    k.saydi[i] = n;
    await o().sahip.sorgu('UPDATE smartes_is_emri SET uretilen = $2, son_okuma = $3 WHERE adim_id = $1', [k.ie[i], n, new Date(simdi)]);
    await oku(k);
  }
  const fire = async (k: Kurulum, id: number, adet: number, ad = 'ORN Kirik'): Promise<void> => {
    sahte.isleyiciler.set('WsWorkordersRejectStatusList', () => tablo([{ ID: String(id), WORKORDER_NO: k.no[0]!, MACHINE_CODE: k.makine[0]!, REJECT_QUANTITY: String(adet), REJECT_NAME: ad, LOG_DATETIME: an(0) }]));
    simdi += 5 * 60_000;
    assert.equal((await kaliteAmbarTuru(o().vt, 'red', turOrtami())).tur, 'okundu');
  };
  const govde = (k: Kurulum, y: Yazim, i = 0, ek: Record<string, unknown> = {}) => ({
    operasyonlar: [{ isEmriId: k.ie[i]!, ...(y.telafi === undefined ? {} : { telafi: y.telafi }), ...Object.fromEntries((['saglam', 'hurda'] as const).flatMap((t) => (y[t] === undefined ? [] : [[t, { eski: y[t][0], yeni: y[t][1] }]]))) }],
    operatorId, tarih: null, neden: 'ORN sayaç eksik', hurdaNedeniId: y.hurda === undefined ? null : hurdaNedeni, ...ek,
  });
  const YOL = '/stok/uretim-girisi-tablosu';
  const kaydet = (g: Record<string, unknown>, kim?: string) => istek<{ yazilan: number }>('POST', `${YOL}/kaydet`, { onaylanan: [], ...g }, kim);
  const yaz = async (k: Kurulum, y: Yazim, i = 0): Promise<void> => { const r = await kaydet(govde(k, y, i)); assert.equal(r.durum, 200, r.ham); };
  const op = async (k: Kurulum, i = 0) => (await tamam<UretimGirisiCevabi>('GET', `${YOL}?suzgec=hepsi&sayfaBoyu=200`)).satirlar.find((x) => x.emirId === k.emirId)!.operasyonlar[i]!;
  const saglam = async (k: Kurulum, i = 0) => (await op(k, i)).saglam;
  const telafiler = (k: Kurulum, i = 0) => o().sahip.sorgu<{ adet: number; kapanan: number; kip: string; isaretli: boolean }>(
    'SELECT adet, kapanan, kip, isaret_onay_id IS NOT NULL AS isaretli FROM smartes_telafi WHERE is_emri_id = $1 ORDER BY id', [k.ie[i]]);
  const acik = async (k: Kurulum, i = 0) => (await telafiler(k, i)).map((t) => t.adet - t.kapanan);
  const sayimlar = async (k: Kurulum) => (await o().sahip.sorgu<{ adet: number; kaynak: string }>("SELECT adet, kaynak FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'saglam' ORDER BY id", [k.emirId])).map((x) => [x.adet, x.kaynak]);
  const kuyruk = (k: Kurulum, i = 0) => o().sahip.sorgu<{ id: number; adet: number; durum: string; elle: boolean }>(
    'SELECT id::int AS id, adet, durum, elle_giris AS elle FROM smartes_adet_onayi WHERE smartes_id = $1 ORDER BY id', [k.durumId[i]]);
  const izler = () => o().sahip.tek<Record<string, string>>(
    `SELECT (SELECT count(*) FROM uretim_sayimi) AS sayim, (SELECT count(*) FROM stok_hareketi) AS hareket, (SELECT count(*) FROM uretim_emirleri_elle_hareket) AS elle, (SELECT count(*) FROM smartes_telafi) AS telafi,
            (SELECT count(*) FROM smartes_telafi_kapanisi) AS kapanis, (SELECT sum(surum) FROM uretim_emri) AS surum, (SELECT sum(surum) FROM uretim_emirleri_is_emri) AS adim`);
  async function reddedilir(g: Record<string, unknown>, durum: number, ileti: RegExp): Promise<{ alan?: string; ayrinti?: unknown }> {
    const once = await izler();
    const r = await kaydet(g);
    assert.equal(r.durum, durum, r.ham);
    assert.match(r.govde.mesaj ?? '', ileti);
    assert.deepEqual(await izler(), once);
    return r.govde;
  }

  before(async () => {
    ortam = await testVeritabaniKur('smartes_telafi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await kisiEkle('yonetici', null);
    operatorId = await kisiEkle('operator', null);
    await kisiEkle('planlama', 'planlama_proje');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORNTL-', 0) ON CONFLICT (onek) DO NOTHING");
    hurdaNedeni = await no("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-TL', 'ORN neden', 990) RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO smartes_ad_esleme (tur, anahtar, ad, neden_id, sonuc, guncelleyen_kisi_id) VALUES ('fire', 'ad:ORN Kirik', 'ORN Kirik', $1, 'hurda', $2), ('fire', 'ad:ORN Fazla', 'ORN Fazla', $1, 'sayim-duzeltme', $2)", [hurdaNedeni, yoneticiId]);
    for (const b of smartesBaglari()) { assert.ok(!b.eksik, b.ad); b.kur(); }
    sahte = await sahteSmartesAc();
    await ayar('smartes.baglanti', true);
    await ayar('smartes.sayim-aktarimi', true);
    await ayar('smartes.kalite-ambar-okumasi', true);
    await ortam.sahip.sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
    await ata('kullanici', operatorId, 'ORN-OP1');
    await ortam.sahip.sorgu("INSERT INTO smartes_is_emri_okuma (tek, acilis_ani) VALUES (true, '2026-11-01T00:00:00Z') ON CONFLICT (tek) DO UPDATE SET acilis_ani = EXCLUDED.acilis_ani");
  });
  after(async () => {
    rotaAdimCozucusuKaydet(null);
    smartesEmriAciciKaydet(null);
    await sahte?.kapat();
    await app?.close();
    await ortam?.kaldir();
  });

  test('T14, T20: 50 sayılmış, 60 yazıldı (sonra girilecek): 55 ve 60 gelince CORE 60 kalır, 65 gelince 65 olur; sıfır adet yazılmaz, "elle de girilmiş" denmez', async () => {
    const k = await kur([50]);
    assert.deepEqual([(await op(k)).kilit, await saglam(k)], [null, 50]);
    await yaz(k, { saglam: [50, 60], telafi: 'gelecek' });
    assert.deepEqual([await saglam(k), (await op(k)).acikTelafi, await acik(k)], [60, { saglam: 10, hurda: 0 }, [10]]);
    await say(k, 55);
    assert.deepEqual([await saglam(k), await acik(k)], [60, [5]]);
    await say(k, 60);
    assert.deepEqual([await saglam(k), await acik(k), (await op(k)).acikTelafi], [60, [0], null]);
    await say(k, 65);
    assert.deepEqual([await saglam(k), await acik(k)], [65, [0]]);
    assert.deepEqual(await sayimlar(k), [[1, 'gecmis'], [49, 'smartes'], [10, 'telafi'], [5, 'smartes']]);
    assert.deepEqual((await kuyruk(k)).map((x) => [x.adet, x.durum, x.elle]), [[49, 'yazildi', false], [5, 'yazildi', false], [5, 'yazildi', false], [5, 'yazildi', false]]);
  });

  test('T46: sonraki yeni üretim telafiyi kapatır, artanı yazılır; kayıt penceresi hangi sayımla kapandığını söyler', async () => {
    const k = await kur([50]);
    await yaz(k, { saglam: [50, 60], telafi: 'gelecek' });
    await say(k, 70);
    assert.deepEqual([await saglam(k), (await sayimlar(k)).at(-1)], [70, [10, 'smartes']]);
    const c = await tamam<UretimGirisiKayitlariCevabi>('GET', `${YOL}/${String(k.ie[0])}/kayitlar`);
    assert.deepEqual(c.telafiler.map((t) => [t.tur, t.adet, t.acik, t.kip, t.neden, t.kisi, t.kapanislar.map((x) => [x.adet, x.sayim])]), [['saglam', 10, 0, 'gelecek', 'ORN sayaç eksik', 'ORN yonetici', [[10, 20]]]]);
    assert.deepEqual(c.kayitlar.map((x) => [x.adet, x.kaynak]), [[10, 'smartes'], [10, 'telafi'], [49, 'smartes'], [1, 'gecmis']]);
  });

  test('T15: girilmeyecek denen 10: gelen 60 iken SmartES 60 sayınca CORE 60 kalır ve bildirim gider; gelen 100 iken 70 olur ve ilk sayım işaretlenir', async () => {
    // Bildirim olayları kurulumda kapalıdır; yönetici açar.
    await o().sahip.sorgu("INSERT INTO bildirim_olay_acik (tur, acik) VALUES ('smartes.telafi-fazla', true) ON CONFLICT (tur) DO UPDATE SET acik = true");
    const k = await kur([60, 50]);
    await yaz(k, { saglam: [50, 60], telafi: 'kalici' }, 1);
    assert.equal((await op(k, 1)).acikTelafi, null, 'SmartES\'e girilmesi beklenmez');
    await say(k, 60, 1);
    assert.deepEqual([await saglam(k, 1), await acik(k, 1), (await telafiler(k, 1))[0]!.isaretli], [60, [0], false]);
    const bildirim = () => o().sahip.sorgu<{ baslik: string; metin: string; yol: string }>("SELECT DISTINCT baslik, metin, yol FROM bildirim_kaydi WHERE tur = 'smartes.telafi-fazla'");
    const [b] = await bildirim();
    assert.match(`${b?.baslik ?? ''} ${b?.metin ?? ''}`, /OP 20: 10 adet gelen adedi aştığı için ikinci kez yazılmadı/);
    assert.equal(b?.yol, `/uretim-emirleri/${String(k.emirId)}`, 'bağlantı emri açar');
    const g = await kur([100, 50]);
    await yaz(g, { saglam: [50, 60], telafi: 'kalici' }, 1);
    await say(g, 60, 1);
    assert.deepEqual([await saglam(g, 1), await telafiler(g, 1), (await bildirim()).length], [70, [{ adet: 10, kapanan: 0, kip: 'kalici', isaretli: true }], 1]);
    await say(g, 65, 1);
    assert.deepEqual((await kuyruk(g, 1)).map((x) => [x.adet, x.elle]), [[49, false], [10, true], [5, false]], 'yalnız ilk sayım işaretlenir');
  });

  test('T15: iki tür birlikte: sonra girilecek kapandıktan sonra gelene sığan artan yazılır, girilmeyecek denen kapanmaz', async () => {
    const k = await kur([64, 50]);
    await yaz(k, { saglam: [50, 55], telafi: 'gelecek' }, 1);
    await yaz(k, { saglam: [55, 60], telafi: 'kalici' }, 1);
    await say(k, 58, 1);
    assert.deepEqual([await saglam(k, 1), await acik(k, 1)], [63, [0, 5]]);
  });

  test('T16: hurda telafisi yalnız SmartES firesiyle kapanır, sağlam sayımla kapanmaz', async () => {
    const k = await kur([50]);
    await yaz(k, { hurda: [0, 4], telafi: 'gelecek' });
    await say(k, 55);
    assert.deepEqual([(await op(k)).hurda, await saglam(k), (await op(k)).acikTelafi], [4, 55, { saglam: 0, hurda: 4 }]);
    const id = yeniId();
    await fire(k, id, 3);
    assert.deepEqual([(await op(k)).hurda, (await op(k)).acikTelafi], [4, { saglam: 0, hurda: 1 }]);
    await fire(k, id, 6);
    assert.deepEqual([(await op(k)).hurda, (await op(k)).acikTelafi], [6, null]);
  });

  test('T16, K30a: hurda azaltması SmartES firesi azalınca kapanır; karşılanmayan azalma yine kararı bekler ve telafiyi bozmaz', async () => {
    const k = await kur([50]);
    const id = yeniId();
    await fire(k, id, 6);
    await yaz(k, { hurda: [6, 4], telafi: 'gelecek' });
    await fire(k, id, 4);
    assert.deepEqual([(await op(k)).hurda, await acik(k), (await op(k)).sorun], [4, [0], null]);
    await yaz(k, { saglam: [50, 55], telafi: 'gelecek' });
    const g = await kur([50]);
    const no2 = yeniId();
    await fire(g, no2, 6);
    await yaz(g, { hurda: [6, 5], telafi: 'gelecek' });
    await fire(g, no2, 3);
    assert.deepEqual([(await op(g)).hurda, await acik(g), (await op(g)).sorun?.tur], [5, [-1], 'smartes-yazilamadi']);
    const h = await kur([50]);
    const no3 = yeniId();
    await fire(h, no3, 6);
    await yaz(h, { hurda: [6, 4], telafi: 'kalici' });
    await fire(h, no3, 4);
    assert.deepEqual([(await op(h)).hurda, await acik(h), (await op(h)).sorun?.tur], [4, [-2], 'smartes-yazilamadi'], 'girilmeyecek denen kendiliğinden kapanmaz');
  });

  test('T16: onay kipinde de hurda azaltması onay anında kapanır', async () => {
    const k = await kur([50]);
    const id = yeniId();
    await fire(k, id, 6);
    await yaz(k, { hurda: [6, 4], telafi: 'gelecek' });
    await ayar('smartes.sayim-yazimi', 'onayla');
    await fire(k, id, 4);
    const { onay } = (await o().sahip.tek<{ onay: number }>('SELECT max(id)::int AS onay FROM smartes_adet_onayi WHERE red_id = $1', [id]))!;
    const c = await tamam<{ islenen: number }>('POST', '/smartes/adet-onaylari/onayla', { idler: [onay] });
    await ayar('smartes.sayim-yazimi', 'dogrudan');
    assert.deepEqual([c.islenen, (await op(k)).hurda, await acik(k)], [1, 4, [0]]);
  });

  test('T17, T42: azaltma: girilmeyecek denen 45, 50 yeniden okununca 45 kalır ve fark sayılmaz; sonra girilecek denen, SmartES 45\'e inince kapanır', async () => {
    const k = await kur([50]);
    await yaz(k, { saglam: [50, 45], telafi: 'kalici' });
    await oku(k);
    assert.deepEqual([await saglam(k), await acik(k), (await op(k)).sorun], [45, [-5], null]);
    const d = await tamam<DevreyeOnizlemesi>('GET', `/smartes/devreye-alma/${String(k.emirId)}`);
    assert.deepEqual(d.adimlar.map((a) => [a.smartes, a.core, a.fark, a.engel]), [[50, 45, 0, null]]);
    await say(k, 55);
    assert.deepEqual([await saglam(k), await acik(k)], [50, [-5]], 'artı sayım eksi telafiyi kapatmaz');
    const g = await kur([50]);
    await yaz(g, { saglam: [50, 45], telafi: 'gelecek' });
    await say(g, 45);
    assert.deepEqual([await saglam(g), await acik(g)], [45, [0]]);
    await say(g, 40);
    assert.deepEqual([await saglam(g), await acik(g)], [40, [0]], 'kapanmış telafi yeniden açılmaz');
  });

  test('K31b: SmartES\'in saydığı adet CORE\'da sonradan sağlamdan düşünce fark sayılmaz; yerine yazılan adet telafidir', async () => {
    const k = await kur([50]);
    await fire(k, yeniId(), 3, 'ORN Fazla');
    assert.deepEqual([await saglam(k), (await op(k)).sorun], [47, null]);
    const d = await tamam<DevreyeOnizlemesi>('GET', `/smartes/devreye-alma/${String(k.emirId)}`);
    assert.deepEqual(d.adimlar.map((a) => [a.smartes, a.core, a.fark, a.engel]), [[50, 47, 0, null]]);
    await reddedilir(govde(k, { saglam: [47, 50] }), 400, /Bu fark SmartES’e sonra girilecek mi/);
    await yaz(k, { saglam: [47, 50], telafi: 'gelecek' });
    await say(k, 53);
    assert.deepEqual([await saglam(k), await acik(k), (await op(k)).sorun], [50, [0], null], 'SmartES o 3 adedi sonra sayınca ikinci kez yazılmaz');
    const g = await kur([50]);
    await yaz(g, { saglam: [50, 45], telafi: 'gelecek' });
    await fire(g, yeniId(), 3, 'ORN Fazla');
    assert.deepEqual([await saglam(g), await acik(g), (await op(g)).sorun], [45, [-2], null], 'telafinin karşıladığı fire bir daha düşmez');
  });

  test('K31b: ilk parça reddi SmartES farkı sayılmaz', async () => {
    const k = await kur([50], 100, false);
    // Açılış adedi yazılmadı: SmartES'in saydığı 49 adedin tamamı ilk parça kararı bekler.
    await o().sahip.sorgu('UPDATE smartes_is_emri SET uretilen = 49, taban_uretilen = 0, taban_yazilan = 0 WHERE adim_id = $1', [k.ie[0]]);
    await yaz(k, { saglam: [0, 10], telafi: 'gelecek' });
    await tamam('POST', `/kalite-merkezi/ilk-parca/${String(k.emirId)}/karar`, { karar: 'ret', gerekce: 'ORN: çap sınır dışı' });
    const x = await op(k);
    assert.deepEqual([x.saglam, x.sorun, await acik(k)], [10, null, [10]]);
  });

  test('K31b: SmartES adedi son sayımdan önce okunmuşken azaltma telafidir; SmartES düzelince ikinci kez düşmez', async () => {
    const k = await kur([50]);
    k.saydi[0] = 60;
    await oku(k);
    assert.deepEqual([await saglam(k), (await op(k)).sorun], [60, null]);
    await reddedilir(govde(k, { saglam: [60, 55] }), 400, /Bu fark SmartES’e sonra girilecek mi/);
    await yaz(k, { saglam: [60, 55], telafi: 'gelecek' });
    assert.deepEqual(await acik(k), [-5]);
    await say(k, 60);
    assert.deepEqual([await saglam(k), (await op(k)).sorun], [55, null]);
    await say(k, 55);
    assert.deepEqual([await saglam(k), await acik(k), (await op(k)).sorun], [55, [0], null]);
  });

  test('K31b: SmartES adedi artış ile azalış arasında okunmuşken fark uydurulmaz; o adede çıkaran telafidir', async () => {
    const k = await kur([50]);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET uretilen = 60, son_okuma = $2 WHERE adim_id = $1', [k.ie[0], new Date(simdi)]);
    for (const n of [60, 55]) { k.saydi[0] = n; await oku(k); }
    assert.deepEqual([await saglam(k), (await op(k)).sorun], [55, null]);
    await reddedilir(govde(k, { saglam: [55, 60] }), 400, /Bu fark SmartES’e sonra girilecek mi/);
    await yaz(k, { saglam: [55, 60], telafi: 'gelecek' });
    await say(k, 55);
    await say(k, 65);
    assert.deepEqual([await saglam(k), await acik(k)], [65, [0]], 'SmartES sonra sayınca ikinci kez yazılmaz');
  });

  test('K31b: onay bekleyen sayım düzeltmesi henüz düşmüş sayılmaz; SmartES gerçekten azsa CORE fazladır ve ona inen azaltma kip sormaz', async () => {
    const onizleme = async (k: Kurulum) => (await tamam<DevreyeOnizlemesi>('GET', `/smartes/devreye-alma/${String(k.emirId)}`)).adimlar.map((a) => [a.smartes, a.core, a.fark, a.engel]);
    // SmartES'in adedi yazılmış sayımların hepsinden sonra okunur: fark kesindir.
    const aynaOku = async (k: Kurulum, n: number) => { await o().sahip.sorgu('UPDATE smartes_is_emri SET uretilen = $3, son_okuma = $2 WHERE adim_id = $1', [k.ie[0], new Date(simdi), n]); await oku(k); };
    const k = await kur([50]);
    await aynaOku(k, 50);
    await ayar('smartes.sayim-yazimi', 'onayla');
    await fire(k, yeniId(), 3, 'ORN Fazla');
    assert.deepEqual(await onizleme(k), [[50, 50, 0, null]]);
    await ayar('smartes.sayim-yazimi', 'dogrudan');
    const g = await kur([50]);
    await aynaOku(g, 45);
    assert.deepEqual(await onizleme(g), [[45, 50, -5, CORE_FAZLA]]);
    await yaz(g, { saglam: [50, 45] });
    assert.deepEqual([await saglam(g), await telafiler(g)], [45, []]);
  });

  test('4760 ile: telafi yazıldıktan sonra devreye alma geri alınınca telafi durur, geri dönen fark yalnız devreye almanınkidir', async () => {
    const onizleme = (k: Kurulum) => tamam<DevreyeOnizlemesi>('GET', `/smartes/devreye-alma/${String(k.emirId)}`);
    const fark = async (k: Kurulum) => (await onizleme(k)).adimlar.map((a) => [a.smartes, a.core, a.fark, a.engel])[0];
    const k = await kur([50]);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET uretilen = 80, son_okuma = $2 WHERE adim_id = $1', [k.ie[0], new Date(simdi)]);
    const s = (await onizleme(k)).adimlar[0]!;
    assert.deepEqual([s.fark, s.secilen], [30, 30]);
    const g = { farklar: `${String(k.ie[0])}:30`, girdiler: '', onler: '', bitmis: '' };
    const { ozet } = await tamam<DevreyeOnizlemesi>('GET', `/smartes/devreye-alma/${String(k.emirId)}?farklar=${encodeURIComponent(g.farklar)}`);
    const alma = await tamam<{ id: number }>('POST', `/smartes/devreye-alma/${String(k.emirId)}/yaz`, { ...g, ozet, hammadde: 'dusme', bitmisKarari: 'girme', gerekce: 'ORN gerekçe' });
    await yaz(k, { saglam: [80, 90], telafi: 'gelecek' });
    assert.deepEqual([await fark(k), await acik(k)], [[80, 90, 0, null], [10]]);
    await tamam('POST', `/smartes/devreye-alma/${String(k.emirId)}/geri-al`, { devreyeAlmaId: alma.id, gerekce: 'ORN yanlış', sayimOnayi: false });
    assert.deepEqual([await fark(k), await acik(k)], [[80, 60, 30, null], [10]]);
  });

  test('T18, T19: iki eşzamanlı okuma telafiyi bir kez kapatır; telafi geri alınınca küçülür, sonraki SmartES adedi tam yazılır', async () => {
    const k = await kur([50]);
    await yaz(k, { saglam: [50, 60], telafi: 'gelecek' });
    k.saydi[0] = 55;
    await durumuKur(k);
    await Promise.all([okumaTuru(o().vt, 'is-emri-durumu', turOrtami()), okumaTuru(o().vt, 'is-emri-durumu', turOrtami())]);
    await Promise.all([1, 2].map(() => o().vt.tx((db) => sayimlariYaz(db, new Date(simdi), { yeniden: true }))));
    assert.deepEqual([await saglam(k), await acik(k)], [60, [5]]);
    assert.equal((await o().sahip.sorgu('SELECT 1 FROM smartes_telafi_kapanisi p JOIN smartes_telafi t ON t.id = p.telafi_id WHERE t.is_emri_id = $1', [k.ie[0]])).length, 1);
    await say(k, 55);
    await yaz(k, { saglam: [60, 57] });
    assert.deepEqual([await saglam(k), await acik(k)], [57, [2]], 'geri alma kip sormaz');
    await say(k, 65);
    assert.deepEqual([await saglam(k), await acik(k)], [65, [0]]);
  });

  test('T18: kişi toplamı yazarken gelen sayım onu bekler ve yazdığı telafiden düşülür', async () => {
    const k = await kur([50]);
    k.saydi[0] = 55;
    await durumuKur(k);
    let sayim: Promise<unknown> = Promise.resolve();
    await o().sahip.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      await db.sorgu('SELECT 1 FROM uretim_emri WHERE id = $1 FOR NO KEY UPDATE', [k.emirId]);
      sayim = okumaTuru(o().vt, 'is-emri-durumu', turOrtami());
      const son = Date.now() + 10_000;
      while ((await o().sahip.sorgu('SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid])).length === 0) assert.ok(Date.now() < son, 'sayım emri beklemedi');
      await db.sorgu("INSERT INTO smartes_telafi (is_emri_id, tur, adet, kip, neden, yazan_kisi_id) VALUES ($1, 'saglam', 10, 'gelecek', 'ORN', $2)", [k.ie[0], yoneticiId]);
    });
    await sayim;
    assert.deepEqual([await acik(k), (await sayimlar(k)).length], [[5], 2], 'gelen 5 adet yazılmaz, telafi 5 kapanır');
  });

  // 4916: sıra kuyruk ya da durum satırı kilitliyken beklenirse, sırayı tutup o satırı bekleyen işlemle kilitlenir. Sıra burada tutulur;
  // bekleyen her işlemin o anda hiçbir satır kilidi tutmadığı, satırların tutan işlemden beklemeden kilitlenebilmesiyle ölçülür.
  test('4916: SmartES okuma ve yazımları sırayı satır kilidi almadan bekler; terminal başlatmasının açık iş bakışı sırayı hiç beklemez', async () => {
    const k = await kur([50]);
    await ayar('smartes.sayim-yazimi', 'onayla');
    await say(k, 55);
    const onaylik = (await kuyruk(k)).at(-1)!.id;
    await say(k, 58);
    const retlik = (await kuyruk(k)).at(-1)!.id;
    await fire(k, yeniId(), 2);
    await ayar('smartes.sayim-yazimi', 'dogrudan');
    const { sahip, vt } = o();
    // Yazılmamış sayım ve hareket: yazım satırlarını kilitler.
    await sahip.sorgu("CREATE FUNCTION orn_red() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ORN' USING ERRCODE = 'TM001'; END $$");
    await sahip.sorgu(`CREATE TRIGGER orn_red BEFORE INSERT ON uretim_sayimi FOR EACH ROW WHEN (NEW.emir_id = ${String(k.emirId)}) EXECUTE FUNCTION orn_red()`);
    await say(k, 60).catch(() => undefined);
    await sahip.sorgu('DROP TRIGGER orn_red ON uretim_sayimi');
    await sahip.sorgu('DROP FUNCTION orn_red');
    assert.equal((await kuyruk(k)).at(-1)!.durum, 'bekliyor');
    await vt.tx((db) => hareketleriEkle(db, k.durumId[0]!, 1, [{ tur: 'baslat', an: new Date(simdi), aktiviteAdi: null }], { aktivite: null, kullanici: { kod: 'ORN-OP1', ad: null }, zaman: new Date(simdi) }));
    k.saydi[0] = 61;
    await durumuKur(k);

    const an = new Date(simdi);
    const bekleyenler: Record<string, () => Promise<unknown>> = {
      'ana okuma': () => okumaTuru(vt, 'is-emri-durumu', turOrtami()),
      'açık iş okuması': () => acikIsTuru(vt, turOrtami()),
      'geçmiş okuması': async () => {
        await sahip.sorgu('UPDATE smartes_is_emri SET gecmis_sayim_bitti = NULL WHERE adim_id = $1', [k.ie[0]]);
        return gecmisSayimOku(vt, turOrtami(), turOrtami().istemci!);
      },
      'fire okuması': () => kaliteAmbarTuru(vt, 'red', turOrtami()),
      'sayım yazımı': () => vt.tx((db) => sayimlariYaz(db, an, { yeniden: true })),
      'hareket yazımı': () => vt.tx((db) => hareketleriYaz(db, an, { yeniden: true })),
      'onay': () => vt.tx((db) => adetOnayla(db, yoneticiId, [onaylik])),
      'ret': () => vt.tx((db) => adetReddet(db, yoneticiId, [retlik], 'ORN')),
    };
    for (const [ad, is] of Object.entries(bekleyenler)) {
      let sonuc: Promise<unknown> = Promise.resolve();
      await sahip.tx(async (db) => {
        const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
        await aktarimSirasiAl(db);
        sonuc = is();
        sonuc.catch(() => undefined);
        const son = Date.now() + 4000;
        while ((await sahip.sorgu('SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid])).length === 0) {
          assert.ok(Date.now() < son, `${ad} sırayı beklemedi`);
          await bekle(15);
        }
        for (const tablo of ['smartes_is_emri_durumu', 'smartes_red', 'smartes_adet_onayi', 'smartes_hareket', 'uretim_emri']) {
          await assert.doesNotReject(db.sorgu(`SELECT 1 FROM ${tablo} FOR UPDATE NOWAIT`), `${ad}: ${tablo} satırı kilitliyken sıra bekleniyor`);
        }
      });
      await sonuc;
    }
    assert.equal(await saglam(k), 58, 'reddedilen 3 adet dışında SmartES toplamı');

    await sahip.tx(async (db) => {
      await aktarimSirasiAl(db);
      assert.equal((await vt.tx((d) => acikIsMakineleri(d, k.ie[0]!, an.toISOString()))).length, 1);
    });
  });

  test('T18, K32a: satır yazılamazsa telafi de kapanmaz; yeniden denemede bir kez kapanır', async () => {
    const k = await kur([50]);
    await yaz(k, { saglam: [50, 60], telafi: 'gelecek' });
    // Artan 5 adedin yazımı düşer: telafinin kapanışı aynı ara noktada geri döner.
    await o().sahip.sorgu("CREATE FUNCTION orn_red() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ORN' USING ERRCODE = 'TM001'; END $$");
    await o().sahip.sorgu(`CREATE TRIGGER orn_red BEFORE INSERT ON uretim_sayimi FOR EACH ROW WHEN (NEW.emir_id = ${String(k.emirId)}) EXECUTE FUNCTION orn_red()`);
    await say(k, 65).catch(() => undefined);
    assert.deepEqual(await acik(k), [10]);
    await o().sahip.sorgu('DROP TRIGGER orn_red ON uretim_sayimi');
    await o().sahip.sorgu('DROP FUNCTION orn_red');
    await o().vt.tx((db) => sayimlariYaz(db, new Date(simdi), { yeniden: true }));
    await oku(k);
    assert.deepEqual([await saglam(k), await acik(k)], [65, [0]]);
  });

  test('T21, T43, T11: yazılmamış sayım varken 409, boşalınca yazılır; kip seçilmeden 400 ve sorulur; neden boşsa 400', async () => {
    const k = await kur([50]);
    await ayar('smartes.sayim-yazimi', 'onayla');
    await say(k, 52);
    await reddedilir(govde(k, { saglam: [50, 60], telafi: 'gelecek' }), 409, /^OP 10: SmartES’ten gelen sayım CORE’a yazılmadan toplam değiştirilmez: /);
    await tamam('POST', '/smartes/adet-onaylari/onayla', { idler: [(await kuyruk(k)).at(-1)!.id] });
    await ayar('smartes.sayim-yazimi', 'dogrudan');
    assert.equal(await saglam(k), 52);
    const r = await reddedilir(govde(k, { saglam: [52, 60] }), 400, new RegExp(TELAFI_KIP_SEC.replace('?', '\\?')));
    assert.deepEqual([r.alan, r.ayrinti], ['telafi', { secim: { tur: 'telafi', isEmriId: k.ie[0] } }]);
    await reddedilir(govde(k, { saglam: [52, 60], telafi: 'gelecek' }, 0, { neden: null }), 400, /neden/i);
    await yaz(k, { saglam: [52, 60], telafi: 'gelecek' });
    assert.equal(await saglam(k), 60);
  });

  test('D4: onay kipinde telafi onay anında kapanır, reddedilen sayım kapatmaz', async () => {
    const k = await kur([50]);
    await yaz(k, { saglam: [50, 60], telafi: 'gelecek' });
    await ayar('smartes.sayim-yazimi', 'onayla');
    await say(k, 54);
    assert.deepEqual(await acik(k), [10]);
    await tamam('POST', '/smartes/adet-onaylari/reddet', { idler: [(await kuyruk(k)).at(-1)!.id], neden: 'ORN' });
    assert.deepEqual([await acik(k), (await op(k)).sorun], [[10], null], 'reddedilen sayım SmartES farkı değildir');
    await say(k, 60);
    await tamam('POST', '/smartes/adet-onaylari/onayla', { idler: [(await kuyruk(k)).at(-1)!.id] });
    assert.deepEqual([await saglam(k), await acik(k), (await kuyruk(k)).at(-1)!.durum], [60, [4], 'onaylandi']);
    await ayar('smartes.sayim-yazimi', 'dogrudan');
  });

  test('T44: telafi geleni doldurur, operasyon bitmez ve başlangıcı değişmez; SmartES sonraki sayımını yazar', async () => {
    const k = await kur([100, 50]);
    const adimi = () => o().sahip.tek('SELECT durum, baslama, bitis FROM uretim_emirleri_is_emri WHERE id = $1', [k.ie[1]]);
    // Seçilen gün başlangıçtan öncedir.
    await o().sahip.sorgu(`DO $$ BEGIN PERFORM set_config('tmiv2.smartes_yazar', 'evet', true); UPDATE uretim_emirleri_is_emri SET baslama = now() WHERE id = ${String(k.ie[1])}; END $$`);
    const { dun } = (await o().sahip.tek<{ dun: string }>("SELECT to_char((now() AT TIME ZONE 'Europe/Istanbul')::date - 1, 'YYYY-MM-DD') AS dun"))!;
    const once = await adimi();
    const r = await kaydet(govde(k, { saglam: [50, 100], telafi: 'gelecek' }, 1, { tarih: dun }));
    assert.equal(r.durum, 200, r.ham);
    assert.deepEqual([(await op(k, 1)).durum, await adimi()], ['calisiyor', once]);
    await say(k, 100, 1);
    assert.deepEqual([await saglam(k, 1), await acik(k, 1), (await kuyruk(k, 1)).at(-1)!.durum], [100, [0], 'yazildi']);
    await reddedilir(govde(k, { saglam: [100, 105], telafi: 'gelecek' }, 1), 409, /^OP 20: Bu adıma giren adedin tamamı sayılmış; .*OP 10/);
  });

  test('K32b (T1): SmartES\'in saydığı, CORE\'da olmayan adet "SmartES farkı"dır; önerilen toplam telafi açmaz, telafi fark sayılmaz', async () => {
    const k = await kur([50]);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET uretilen = 58 WHERE adim_id = $1', [k.ie[0]]);
    const s = (await op(k)).sorun;
    assert.deepEqual([s?.tur, s?.metin, s?.oneri], ['smartes-farki', "SmartES 58 saymış; 8 adedi CORE'a gelmemiş", 58]);
    await yaz(k, { saglam: [50, 58] });
    assert.deepEqual([await saglam(k), await telafiler(k), (await op(k)).sorun], [58, [], null]);
    await yaz(k, { saglam: [58, 61], telafi: 'gelecek' });
    assert.deepEqual([(await op(k)).sorun, await acik(k)], [null, [3]]);
  });

  test('4924 D3: telafi hammadde sorusuna girmez; hammaddesi sonradan gelmiş görünen emirde de onaysız yazılır', async () => {
    const k = await kur([50]);
    let okunan = 0;
    hammaddeGirisiCozucusu(() => Promise.resolve(() => { okunan += 1; return Promise.resolve([{ lotNo: 'ORN-LT', malKabulZamani: '2099-01-01T00:00:00.000Z', tuketildi: true }]); }));
    try {
      const g = govde(k, { saglam: [50, 60], telafi: 'gelecek' }, 0, { tarih: '2026-12-01' });
      const kontrol = await tamam<UretimGirisiKontrolCevabi>('POST', `${YOL}/kontrol`, g);
      assert.deepEqual(kontrol.engeller, []);
      const r = await kaydet(g);
      assert.equal(r.durum, 200, r.ham);
      assert.deepEqual([okunan, await saglam(k), await acik(k)], [0, 60, [10]]);
    } finally { hammaddeGirisiCozucusu(hammaddeGirisiIzle); }
  });

  test('T45: bitmiş SmartES operasyonu telafiyle düzelir, yeniden açılmaz; açık telafi görünür kalır, başka emre geçmez', async () => {
    const [k, oteki] = [await kur([50], 50), await kur([20], 50)];
    await yaz(k, { saglam: [50, 47], telafi: 'gelecek' });
    await o().vt.tx(async (db) => smartesHareketi(db, operatorId, k.emirId, k.ie[0]!, { tur: 'bitir', an: (await db.tek<{ an: string }>(`SELECT ${zamanMetni('now()')} AS an`))!.an }, 9));
    assert.equal((await op(k)).durum, 'tamam');
    await yaz(k, { saglam: [47, 49] });
    const bitis = await o().sahip.tek<{ durum: string; saglam: number }>('SELECT durum, saglam_adet AS saglam FROM uretim_emri WHERE id = $1', [k.emirId]);
    assert.deepEqual([(await op(k)).durum, await saglam(k), bitis, (await op(k)).acikTelafi], ['tamam', 49, { durum: 'bitti', saglam: 49 }, { saglam: -1, hurda: 0 }]);
    await say(oteki, 25);
    assert.deepEqual([await saglam(oteki), await acik(k)], [25, [-1]]);
  });

  test('K23c, yetki: SmartES\'in sayımı yetkisiz, açılış adedi hiç azaltılmaz, hiçbir şey yazılmaz; kontrol hiçbir iz bırakmaz', async () => {
    const k = await kur([50]);
    const once = await izler();
    const r = await kaydet(govde(k, { saglam: [50, 45], telafi: 'kalici' }), 'planlama');
    assert.equal(r.durum, 403, r.ham);
    await reddedilir(govde(k, { saglam: [50, 0], telafi: 'kalici' }), 409, /^OP 10: sağlam en az 1 yazılabilir\. SmartES’ten devralınan açılış adedi buradan azaltılmaz\.$/);
    const c = await istek<UretimGirisiKontrolCevabi>('POST', `${YOL}/kontrol`, govde(k, { saglam: [50, 60], telafi: 'gelecek' }));
    assert.deepEqual([c.durum, c.govde.operasyonlar.map((x) => [x.once.saglam, x.sonra.saglam])], [200, [[50, 60]]], c.ham);
    assert.deepEqual(await izler(), once);
  });

  test('T22: telafi işareti yalnız telafinin yazdığı satırı geçirir; işaret kalmaz, SmartES emri yine kapalıdır', async () => {
    const k = await kur([50]);
    const ekle = (kaynak: string) => `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id, kaynak)
      SELECT ${String(k.emirId)}, ${String(operatorId)}, istasyon_id, 'saglam', 1, false, id, '${kaynak}' FROM uretim_emirleri_is_emri WHERE id = ${String(k.ie[0])}`;
    const kapida = (isaret: string | null, sql: string) => o().vt.tx(async (db) => {
      if (isaret !== null) await db.sorgu("SELECT set_config('tmiv2.smartes_yazar', $1, true)", [isaret]);
      await db.sorgu(sql);
      throw new Error('geçti');
    }).then(() => '', (h: Error) => h.message);
    assert.equal(await kapida('telafi', ekle('telafi')), 'geçti');
    for (const [isaret, sql] of [
      [null, ekle('telafi')], ['telafi', ekle('elle')], ['telafi', `UPDATE uretim_emri SET adet = adet + 1 WHERE id = ${String(k.emirId)}`],
      ['telafi', `UPDATE uretim_emirleri_is_emri SET durum = 'tamam' WHERE id = ${String(k.ie[0])}`],
    ] as const) assert.match(await kapida(isaret, sql), /SmartES/, sql);
    await yaz(k, { saglam: [50, 60], telafi: 'gelecek' });
    assert.match(await kapida(null, ekle('elle')), /SmartES/);
  });

  test('T23: kısıtlar: kapanan adedi aşmaz ve yönü değişmez, kip ve işaret geçerlidir, kapanış izi tekil ve değişmezdir', async () => {
    const k = await kur([50]);
    await yaz(k, { saglam: [50, 60], telafi: 'gelecek' });
    await say(k, 55);
    const { id } = (await o().sahip.tek<{ id: number }>('SELECT id FROM smartes_telafi WHERE is_emri_id = $1', [k.ie[0]]))!;
    const onay = (await kuyruk(k)).at(-1)!.id;
    for (const [sql, kisit] of [
      ['UPDATE smartes_telafi SET kapanan = 11 WHERE id = $1', 'smartes_telafi_kapanan'], ['UPDATE smartes_telafi SET kapanan = -1 WHERE id = $1', 'smartes_telafi_kapanan'],
      ["UPDATE smartes_telafi SET kip = 'belki' WHERE id = $1", 'smartes_telafi_kip'], ["UPDATE smartes_telafi SET neden = ' ' WHERE id = $1", 'smartes_telafi_neden'],
      [`UPDATE smartes_telafi SET isaret_onay_id = ${String(onay)} WHERE id = $1`, 'smartes_telafi_isaret'],
      [`INSERT INTO smartes_telafi_kapanisi (telafi_id, onay_id, adet) VALUES ($1, ${String(onay)}, 1)`, 'smartes_telafi_kapanisi_tek'],
    ] as const) await assert.rejects(o().sahip.sorgu(sql, [id]), (h: { constraint?: string }) => h.constraint === kisit, kisit);
    await assert.rejects(o().sahip.sorgu('UPDATE smartes_telafi_kapanisi SET adet = 1 WHERE telafi_id = $1', [id]));
    await assert.rejects(o().sahip.sorgu('DELETE FROM smartes_telafi_kapanisi WHERE telafi_id = $1', [id]));
  });

  test('4850: "sonra girilecek" denen adet kapanan sayımla gelmişse devralınca telafi de kapanır; farkta iki kez sayılmaz, Durdur\'da telafi sorulmaz, Al\'da sorulur', async () => {
    await ayar('smartes.is-emri-senkronu', true);
    const devral = async (k: Kurulum, sayim: 'durdur' | 'al') => {
      const d = await tamam<DevralmaOnizlemesi>('GET', `/smartes/devralma/${String(k.emirId)}`);
      await tamam('POST', `/smartes/devralma/${String(k.emirId)}/devral`, { sayim, adet: 'getir', gerekce: 'ORN gerekçe', ozet: d.ozetler.getir });
      return d.adimlar.map((a) => [a.smartes, a.core, a.bekleyen, a.eklenecek]);
    };
    for (const sayim of ['durdur', 'al'] as const) {
      const k = await kur([50]);
      await o().sahip.sorgu("UPDATE istasyon SET sayim_kaynagi = 'ikisi' WHERE id = (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE id = $1)", [k.ie[0]]);
      await yaz(k, { saglam: [50, 60], telafi: 'gelecek' });
      // Kişisi eşlenmemiş kullanıcının saydığı 7 kuyrukta bekler; 7'si CORE'a telafiyle girilmiştir.
      acan = 'ORN-YOK';
      await say(k, 57);
      acan = 'ORN-OP1';
      assert.equal((await kuyruk(k)).at(-1)?.durum, 'bekliyor');
      assert.deepEqual(await devral(k, sayim), [[57, 60, 7, 0]], sayim);
      assert.deepEqual([await acik(k), await saglam(k)], [[3], 60]);
      const r = await kaydet(govde(k, { saglam: [60, 65] }));
      assert.equal(r.durum, sayim === 'durdur' ? 200 : 400, r.ham);
    }
  });
});
