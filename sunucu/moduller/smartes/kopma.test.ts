import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AdimGirdisi, KomutCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { DevralmaOnizlemesi, KopmaOnizlemesi, YonetimKayitlariCevabi } from '#paylasilan/sozlesme/smartes-devralma.ts';
import { type DevreyeOnizlemesi, devreyeYazGovdesi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { smartesBaglari } from '../../kablolama/smartes.ts';
import { uretimEmirleriBaglari } from '../../kablolama/uretim-emirleri.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirDevam, emirSayim } from '../uretim-emirleri/disari.ts';
import { VARSAYILAN_AD_ALANI } from './ayar.ts';
import { DEVRALMA_DEGISTI, DEVRALMA_YALNIZ_YONETICI, devral as devralKomutu, devralmaOnizle } from './devralma.ts';
import { OKUMA_KAPALI } from './devralma-kurallar.ts';
import { DEVREYE_EMIR_YOK, devreyeYaz } from './devreye-alma.ts';
import { GECMIS_OKUNUYOR, SAYIM_ESKI } from './devreye-alma-kurallar.ts';
import { smartesIstemcisiKur } from './istemci.ts';
import { FAZLA_ONAYI, kopar, KOPMA_COK_IS, kopmaOnizle } from './kopma.ts';
import { listeKayitlari } from './kurallar.ts';
import { acanAlanlari, sahteKullaniciListesi, sahteSmartesAc, type SahteCevap, type SahteSmartes } from './sahte-smartes.ts';
import { alimTuru, gonderimTuru, kaliteAmbarTuru, okumaTuru, rotaAdimCozucusuKaydet, smartesEmriAciciKaydet, yeniBekleyenBellegi, YENIDEN_KAPALI, YENIDEN_KART_YOK, YENIDEN_SATIR_YOK, YENIDEN_YOK_SAYILDI, yeniOkumaBellegi, type TurOrtami } from './servis.ts';
import { smartesTarihi } from './soap.ts';
import { kapanacakEmirler } from './emir-kapanisi.ts';
import { listeYaz } from './sorgular.ts';

// 4850: SmartES emrinin bağını koparıp aynı işi baştan alma. Emir gerçek alım turuyla açılır, sayım ve hareketler sahte SmartES'ten gerçek okuma
// turuyla gelir. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const DK = 60_000;
const tablo = (satirlar: Record<string, string>[]): SahteCevap => ({ tur: 'tablo', satirlar });
const DUZ: [string, number][] = [['TRX10', 100], ['ORNFB10', 60], ['TRX20', 20]];

describe('4850 SmartES bağını koparıp baştan alma (gerçek PostgreSQL, sahte SmartES)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  const cerezler = new Map<string, string>();
  let [yoneticiId, terminalciId, onayciId, merkezId, sayac, sonId, simdi, firma, hammadde] = [0, 0, 0, 0, 0, 4_860_000, 0, 0, 0];
  const tip = { a: 0, b: 0, f: 0 };
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const tek = async <T extends object>(sql: string, deger: unknown[] = []): Promise<T> => (await o().sahip.tek<T>(sql, deger))!;
  const no = async (sql: string, deger: unknown[] = []): Promise<number> => (await tek<{ id: number }>(sql, deger)).id;

  async function istek<T>(yontem: 'GET' | 'POST', yol: string, govde?: unknown, kim = 'yonetici', kimlik: string = randomUUID()): Promise<{ durum: number; ham: string; govde: T & { mesaj?: string } }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, ham: c.body, govde: c.json() };
  }
  async function tamam<T>(yontem: 'GET' | 'POST', yol: string, govde?: unknown, kim = 'yonetici'): Promise<T> {
    const c = await istek<T>(yontem, yol, govde, kim);
    assert.equal(c.durum, 200, `${yol}: ${c.ham}`);
    return c.govde;
  }
  const ayar = (anahtar: string, deger: unknown) => tamam('POST', `/ayarlar/${anahtar}/degistir`, { deger });
  const ata = (tur: string, tmiId: number, smartesKod: string) => tamam('POST', '/smartes/eslemeler/ata', { tur, tmiId, smartesKod, surum: null });
  async function kisiEkle(ad: string): Promise<number> {
    const id = await o().vt.tx((db) => yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi: `kp-${ad}`, parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: `kp-${ad}`, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
    return id;
  }
  const turOrtami = (): TurOrtami => ({
    istemci: smartesIstemcisiKur({ adres: sahte.adres, adAlani: VARSAYILAN_AD_ALANI }, { bekle: async () => {}, istekSuresiMs: 5000, listeSuresiMs: 5000 }),
    saat: () => new Date(simdi), okumalar: yeniOkumaBellegi(), bekleyenler: yeniBekleyenBellegi(), // saat-serbest: sahte saat
  });
  const kartAc = async (smartesKodu: string | null, ad = 'ORN flanş', tur = 'mamul'): Promise<number> => {
    sayac += 1;
    return (await tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, smartes_kodu, gkk_gerekli)
       VALUES ($1, $6, 'ORK-', $2, 'aktif', $3, $4, $4, $5, false) RETURNING no`, [`ork-${String(sayac)}`, sayac, JSON.stringify({ id: `ork-${String(sayac)}`, com: { ad } }), yoneticiId, smartesKodu, tur])).no;
  };
  const adim = (operasyonTipiId: number, makineId: number, hm: boolean): AdimGirdisi => ({
    opNo: null, operasyonTipiId, ad: 'ORN adım', kaynak: { tur: 'makine', id: makineId }, ayarSuresiDk: 30, birimSureDk: 2, bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek',
    enKucukParca: null, yenidenAyar: true, adaylar: [], bilesenler: hm ? [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }] : [], yanUrunler: [],
  });
  const fasonAdimi = (): AdimGirdisi => ({ ...adim(tip.f, 0, false), kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 3 } as AdimGirdisi);
  // Her ürünün kendi iki istasyonu ve tezgâhı vardır: önceki testin bıraktığı iş ötekinin tezgâhını tutmaz.
  interface Yer { istasyonId: number; makineId: number; kod: string }
  async function yerAc(): Promise<Yer> {
    sayac += 1;
    const kod = `ORNK${String.fromCharCode(65 + Math.floor(sayac / 26))}${String.fromCharCode(65 + (sayac % 26))}`;
    const istasyonId = (await tamam<{ id: number }>('POST', '/istasyonlar', { kod: `${kod}I`, ad: 'ORN istasyon', isMerkeziId: merkezId, tip: 'talasli' })).id;
    const makineId = (await tamam<{ id: number }>('POST', '/makineler', { kod: `${kod}T`, ad: 'ORN tezgah', istasyonId })).id;
    await ata('istasyon', istasyonId, `${kod}S`);
    await ata('makine', makineId, `${kod}M`);
    await o().sahip.sorgu("UPDATE istasyon SET sayim_kaynagi = 'ikisi', sayim_kaynagi_gecerlilik = '2026-01-01' WHERE id = $1", [istasyonId]);
    return { istasyonId, makineId, kod: `${kod}M` };
  }
  interface Urun { kod: string; kart: number; a: Yer; b: Yer }
  async function urunAc(adimlariKur: (a: number, b: number) => AdimGirdisi[]): Promise<Urun> {
    const [a, b] = [await yerAc(), await yerAc()];
    const adimlar = adimlariKur(a.makineId, b.makineId);
    const kod = `ORN-KP-${String(sayac + 1)}`;
    const kart = await kartAc(kod);
    const { id } = await tamam<KomutCevabi>('POST', `/rota/urunler/${String(kart)}/taslak-ac`, { kaynak: { tur: 'bos' } });
    const k = await tamam<KomutCevabi>('POST', `/rota/revizyonlar/${String(id)}/kaydet`, { surum: 1, aciklama: null, adimlar });
    const g = await tamam<KomutCevabi>('POST', `/rota/revizyonlar/${String(id)}/onaya-gonder`, { surum: k.surum });
    await tamam('POST', `/rota/revizyonlar/${String(id)}/onayla`, { surum: g.surum, yururlugeAl: true }, 'onayci');
    return { kod, kart, a, b };
  }
  const duzUrun = () => urunAc((a, b) => [adim(tip.a, a, true), adim(tip.b, b, false), adim(tip.a, a, false)]);

  // satirlar: emrin SmartES iş emri satırları (rota sırasıyla); durumlar: SmartES'in üretim durumu kayıtları.
  interface Durum { id: number; sira: number; ok: number; bas: number; bit: number | null; kisi: string; durusta?: number }
  interface Emir { id: number; no: string; grup: string; kart: number; urun: Urun; adimlar: { id: number; op: number; durum: string }[]; satirlar: { id: number; op: string; taban: number }[]; durumlar: Durum[] }
  const adimlari = (id: number) => o().sahip.sorgu<Emir['adimlar'][number]>('SELECT id, op_no AS op, durum FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id]);
  async function al(u: Urun, satirlar: [string, number][] = DUZ): Promise<Emir> {
    const grup = `ORN-G${String(sonId += 1)}`;
    simdi = Date.now() - 180 * DK;
    // Sayım, hammaddesi istasyonda olmayan işte yazılmaz.
    await tamam('POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hammadde, miktar: '300', konumId: await no('SELECT id FROM stok_konum WHERE istasyon_id = $1', [u.a.istasyonId]) }] });
    const e: Emir = { id: 0, no: '', grup, kart: u.kart, urun: u, adimlar: [], durumlar: [], satirlar: satirlar.map(([op, taban]) => ({ id: (sonId += 1), op, taban })) };
    for (const x of e.satirlar) {
      await o().sahip.sorgu(
        `INSERT INTO smartes_is_emri (smartes_id, smartes_no, takip_no, stok, operasyon, adet, uretilen, taban_uretilen, termin, pasif, bitti, ham, durum, gecmis_sayim_bitti, ilk_okuma, son_okuma)
         VALUES ($1, $2, $2, $3, $4, 500, $5, $5, '2026-12-20T10:00:00Z', false, false, '{}', 'bekliyor', $6, $6, $6)`, [x.id, grup, u.kod, x.op, x.taban, new Date(simdi)]); // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
    }
    assert.deepEqual(await alimTuru(o().vt, turOrtami()), { tur: 'islendi', acilan: 1, bekleyen: 0 });
    Object.assign(e, await tek('SELECT id, emir_no AS no FROM uretim_emri WHERE smartes_no = $1', [grup]));
    e.adimlar = await adimlari(e.id);
    await tabaniGeriCek(e.id, new Date(simdi - DK)); // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
    await oku(e);
    return e;
  }
  const ac = (e: Emir, sira = 0, bas = simdi): Durum => { const d: Durum = { id: (sonId += 1), sira, ok: 0, bas, bit: null, kisi: 'ORN-OP1' }; e.durumlar.push(d); return d; };
  const uretilen = (e: Emir, i: number): number => e.satirlar[i]!.taban + e.durumlar.filter((d) => d.sira === i).reduce((t, d) => t + d.ok, 0);
  const yeri = (e: Emir, i: number): Yer => (e.satirlar[i]!.op.startsWith('ORNFB') ? e.urun.b : e.urun.a);
  const durumlariKur = (e: Emir): void => {
    const l = e.durumlar.map((d) => ({
      WORKORDER_STATUS_ID: String(d.id), WORKORDER_NO: e.grup, OPERATION_CODE: e.satirlar[d.sira]!.op, MACHINE_CODE: yeri(e, d.sira).kod, OK: String(d.ok), START_DATETIME: smartesTarihi(new Date(d.bas)),
      ...(d.durusta === undefined ? { ACTIVITY: '1' } : { ACTIVITY: '3', ACTIVITY_NAME: 'ORN duruş', ACTIVITY_START_DATETIME: smartesTarihi(new Date(d.durusta)) }), // saat-serbest: sahte saat
      ...(d.bit === null ? {} : { END_DATETIME: smartesTarihi(new Date(d.bit)) }), ...acanAlanlari(d.kisi),
    }));
    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo(l));
  };
  // ayna: iş emri aynası da aynı adede ilerler; false ise eski adette kalır.
  const oku = async (e: Emir, ayna = true): Promise<void> => {
    durumlariKur(e);
    simdi += 5 * DK;
    if (ayna) for (const [i, x] of e.satirlar.entries()) await o().sahip.sorgu('UPDATE smartes_is_emri SET uretilen = $2, son_okuma = $3 WHERE smartes_id = $1', [x.id, uretilen(e, i), new Date(simdi - DK)]); // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
    assert.equal((await okumaTuru(o().vt, 'is-emri-durumu', turOrtami())).tur, 'okundu');
  };
  const say = async (e: Emir, d: Durum, ok: number, ayna = true): Promise<void> => { d.ok = ok; await oku(e, ayna); };

  // Adı eşlenmemiş fire: yazılamaz, bekler.
  const fireOku = async (e: Emir, adet: number): Promise<void> => {
    sahte.isleyiciler.set('WsWorkordersRejectStatusList', () => tablo([{ ID: String((sonId += 1)), WORKORDER_NO: e.grup, MACHINE_CODE: yeri(e, 0).kod, REJECT_QUANTITY: String(adet), REJECT_NAME: 'ORN eşlenmemiş', LOG_DATETIME: smartesTarihi(new Date(simdi)) }])); // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
    simdi += 5 * DK;
    assert.equal((await kaliteAmbarTuru(o().vt, 'red', turOrtami())).tur, 'okundu');
  };

  const YOL = (e: Emir) => `/smartes/devralma/${String(e.id)}`;
  const devralOku = (e: Emir) => tamam<DevralmaOnizlemesi>('GET', YOL(e));
  const onizle = (e: Emir) => tamam<KopmaOnizlemesi>('GET', `${YOL(e)}/kopar`);
  const uctan = (e: Emir, g: { ozet: string; fazlaOnayi?: boolean; kim?: string; kimlik?: string }) =>
    istek<{ yeniEmirId: number; yeniEmirNo: string }>('POST', `${YOL(e)}/kopar`, { gerekce: 'ORN gerekçe', ozet: g.ozet, fazlaOnayi: g.fazlaOnayi ?? false }, g.kim, g.kimlik);
  const yonetici = async () => (await kullaniciYukle(o().vt, yoneticiId))!;
  // Uç gerçek saatle yazar; komut burada testin saatiyle çağrılır.
  async function kopart(e: Emir, fazlaOnayi = false): Promise<Emir> {
    const [k, z] = [await yonetici(), new Date(simdi += DK)]; // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
    const r = await o().vt.tx(async (db) => kopar(db, k, e.id, { gerekce: 'ORN gerekçe', ozet: (await kopmaOnizle(db, k, e.id)).ozet, fazlaOnayi }, () => z));
    await tabaniGeriCek(r.yeniEmirId, z);
    simdi += DK;
    return { ...e, id: r.yeniEmirId, no: r.yeniEmirNo, adimlar: await adimlari(r.yeniEmirId) };
  }
  // Açılış adedi veritabanının gerçek saatiyle yazılır; testin saati geridedir.
  const tabaniGeriCek = async (emirId: number, zaman: Date): Promise<void> => {
    await o().sahip.sorgu('ALTER TABLE uretim_sayimi DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE uretim_sayimi SET zaman = $2 WHERE emir_id = $1 AND kaynak = 'gecmis'", [emirId, zaman]);
    await o().sahip.sorgu('ALTER TABLE uretim_sayimi ENABLE TRIGGER USER');
  };
  const denenen = async (is: Promise<unknown>): Promise<string | null> => is.then(() => null, (h: unknown) => (h as Error).message);
  const core = async (e: Emir, i = 0): Promise<number> => (await tek<{ n: number }>("SELECT coalesce(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam'", [e.adimlar[i]!.id])).n;
  const coreler = async (e: Emir): Promise<number[]> => Promise.all(e.adimlar.map((_, i) => core(e, i)));
  const acikTezgah = async (e: Emir): Promise<number> => (await tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL', [e.id])).n;
  const acikKayit = async (e: Emir): Promise<string[]> => (await o().sahip.sorgu<{ x: string }>(
    `SELECT concat_ws(':', 'sayim', adet, durum, hata) AS x FROM smartes_adet_onayi WHERE smartes_id = ANY($1::bigint[]) AND durum IN ('bekliyor', 'hata')
     UNION ALL SELECT concat_ws(':', tur, durum, hata) FROM smartes_hareket WHERE smartes_id = ANY($1::bigint[]) AND durum NOT IN ('yazildi', 'kapandi')`, [e.durumlar.map((d) => d.id)])).map((x) => x.x);
  // Ürünün istasyonlarındaki ara parça (statülü stok); hammadde partisinden işlenen de açılış devri de.
  const araParca = async (e: Emir): Promise<number> => (await tek<{ n: number }>(
    'SELECT coalesce(sum(b.miktar), 0)::float8 AS n FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.istasyon_id = ANY($1) AND b.statu_id IS NOT NULL', [[e.urun.a.istasyonId, e.urun.b.istasyonId]])).n;
  const bakiye = async (malzeme: number): Promise<number> => (await tek<{ n: number }>('SELECT coalesce(sum(miktar), 0)::float8 AS n FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL', [malzeme])).n;
  const emirHali = (id: number) => tek<{ durum: string; kaynak: string; kapanis: number }>(
    'SELECT durum, acilis_kaynagi AS kaynak, (SELECT count(*)::int FROM uretim_emirleri_kapanis k WHERE k.uretim_emri_id = e.id) AS kapanis FROM uretim_emri e WHERE id = $1', [id]);
  // Bütün tabloların içeriği: geri dönen işlemden sonra tek satır bile değişmemiş olmalıdır. Oturum ve denetim uçların kendi izidir.
  const vtHali = async (): Promise<Record<string, string | null>> => {
    const adlar = (await o().sahip.sorgu<{ ad: string }>("SELECT tablename AS ad FROM pg_tables WHERE schemaname = 'public' AND tablename !~ '^(oturum|denetim|istek)' ORDER BY 1")).map((x) => x.ad);
    const hal: Record<string, string | null> = {};
    for (const ad of adlar) hal[ad] = (await tek<{ h: string | null }>(`SELECT md5(string_agg(t::text, '|' ORDER BY t::text)) AS h FROM "${ad}" t`)).h;
    return hal;
  };
  const degismez = async (ad: string, is: () => Promise<string | null>, beklenen: string | RegExp): Promise<void> => {
    const once = await vtHali();
    const ileti = await is();
    if (typeof beklenen === 'string') assert.equal(ileti, beklenen, ad);
    else assert.match(ileti ?? '', beklenen, ad);
    assert.deepEqual(await vtHali(), once, ad);
  };
  const terminalci = async () => (await kullaniciYukle(o().vt, terminalciId))!;
  const an = (): string => new Date(simdi += DK).toISOString(); // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
  const terminalDevam = async (e: Emir, i = 0) => { const k = await terminalci(); return denenen(o().vt.tx((db) => emirDevam(db, k, e.id, [yeri(e, i).makineId], an(), e.adimlar[i]!.id))); };
  const terminalBaslat = async (e: Emir, i = 0) => { const k = await terminalci(); return denenen(o().vt.tx((db) => emirBaslat(db, k, e.id, [yeri(e, i).makineId], an(), e.adimlar[i]!.id))); };
  const terminalSay = async (e: Emir, adet: number, i = 0) => {
    const k = await terminalci();
    return denenen(o().vt.tx((db) => emirSayim(db, k, e.id, { tur: 'saglam', adet, makineId: yeri(e, i).makineId }, { isEmriId: e.adimlar[i]!.id, an: an() })));
  };
  async function devret(e: Emir, sayim: 'durdur' | 'al'): Promise<void> {
    const [k, z] = [await yonetici(), new Date(simdi += DK)]; // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
    await o().vt.tx(async (db) => devralKomutu(db, k, e.id, { sayim, adet: 'kalsin', gerekce: 'ORN gerekçe', ozet: (await devralmaOnizle(db, k, e.id)).ozetler.kalsin }, () => z));
    simdi += DK;
  }
  const devreye = (e: Emir) => tamam<DevreyeOnizlemesi>('GET', `/smartes/devreye-alma/${String(e.id)}`);

  before(async () => {
    ortam = await testVeritabaniKur('smartes_kopma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await kisiEkle('yonetici');
    onayciId = await kisiEkle('onayci');
    terminalciId = await kisiEkle('terminalci');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORK-', 0) ON CONFLICT (onek) DO NOTHING");
    merkezId = (await tamam<{ id: number }>('POST', '/is-merkezleri', { kod: 'ORNKM', ad: 'ORN merkez' })).id;
    const tipAc = (kod: string) => no("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'ORN tip', 'TAL') RETURNING id", [kod]);
    Object.assign(tip, { a: await tipAc('ORNTA'), b: await tipAc('ORNFB'), f: await tipAc('ORNFS') });
    await ata('operasyon-tipi', tip.a, 'TRX');
    firma = await no("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN fasoncu', 'tedarikci', $1, true) RETURNING id", [yoneticiId]);
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-KP', 'ORN neden', 991)");
    hammadde = await kartAc(null, 'ORN çubuk', 'hammadde');
    await malKabulAlaniCiz(ortam.vt);
    for (const b of [...smartesBaglari(), ...uretimEmirleriBaglari().filter((x) => x.ad.endsWith('SmartES bağını koparma'))]) { assert.ok(!b.eksik, b.ad); b.kur(); }
    sahte = await sahteSmartesAc();
    for (const a of ['smartes.baglanti', 'smartes.sayim-aktarimi', 'smartes.is-emri-senkronu', 'smartes.kalite-ambar-okumasi']) await ayar(a, true);
    await ayar('smartes.gonderim-kipi', 'otomatik');
    await ayar('smartes.yeni-emir-sahibi', 'smartes');
    await ortam.sahip.sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
    await ata('kullanici', onayciId, 'ORN-OP1');
    await ortam.sahip.sorgu("INSERT INTO smartes_is_emri_okuma (tek, acilis_ani) VALUES (true, '2026-01-01T00:00:00Z') ON CONFLICT (tek) DO UPDATE SET acilis_ani = EXCLUDED.acilis_ani");
    acanAlanlari('ORN-OP1');
    acanAlanlari('ORN-YOK');
    acanAlanlari('ORN-YENI');
    await ortam.vt.tx((db) => listeYaz(db, 'kullanici', listeKayitlari('kullanici', sahteKullaniciListesi()).kayitlar, new Date())); // saat-serbest: liste okuma anı iddiaya girmez
  });
  after(async () => {
    rotaAdimCozucusuKaydet(null);
    smartesEmriAciciKaydet(null);
    await sahte?.kapat();
    await app?.close();
    await ortam?.kaldir();
  });

  test('5122 T10: ara parça son kullanma tarihi geçmiş lottaysa pencerede yazar, yeni emirde yazmaz', async () => {
    const e = await al(await duzUrun());
    const satir = async (x: Emir) => (await onizle(x)).kaybolanlar.filter((m) => m.includes('son kullanma tarihi'));
    assert.deepEqual(await satir(e), []);
    const lotlar = await o().sahip.sorgu<{ lot: string }>(
      `WITH y AS (INSERT INTO stok_parti_son_kullanma (parti_id, son_kullanma, kisi_id) SELECT DISTINCT b.parti_id, '2020-01-01'::date, $2::int FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
                   WHERE k.istasyon_id = $1 AND b.statu_id IS NOT NULL AND b.miktar > 0 RETURNING parti_id)
       SELECT p.lot_no AS lot FROM y JOIN stok_parti p ON p.id = y.parti_id`, [e.urun.b.istasyonId, yoneticiId]);
    assert.equal(lotlar.length, 1);
    const s = await onizle(e);
    assert.deepEqual([s.engeller, s.kaybolanlar], [[], [10, 20].map((op) =>
      `OP ${String(op)} çıktısı ${s.araParcalar[0]!.ad}: 40, son kullanma tarihi geçmiş ${lotlar[0]!.lot} lotundan; yeni emrin lotunda tarih yazmaz.`)]);
    const y = await kopart(e);
    assert.deepEqual([await araParca(y), await satir(y)], [80, []]);
  });
  test('T15, T19, T35, T59: baştan al: yeni emir SmartES\'in adediyle açılır, eskisi arşive gider ve ara parçası sıfırlanır; süren satırın yalnız sonraki artışı yeni emre yazılır, sonraki turlar bir şey değiştirmez', async () => {
    const e = await al(await duzUrun());
    const d = ac(e);
    await say(e, d, 40);
    assert.deepEqual([await coreler(e), await acikTezgah(e), await araParca(e)], [[140, 60, 20], 1, 120]);
    assert.deepEqual((await onizle(e)).araParcalar.map((x) => [x.oncekiOpNo, Number(x.miktar)]), [[10, 80], [20, 40]]);
    const y = await kopart(e);
    assert.notEqual(y.id, e.id);
    assert.deepEqual([await coreler(y), await coreler(e)], [[140, 60, 20], [140, 60, 20]]);
    // Eski ara parça çıkmış, aynı parça yeni emrin açılış devriyle girmiştir: iki kez sayılmaz.
    assert.deepEqual([await acikTezgah(e), await araParca(y)], [0, 120]);
    assert.deepEqual([await emirHali(e.id), (await emirHali(y.id)).kaynak], [{ durum: 'iptal', kaynak: 'smartes', kapanis: 1 }, 'smartes']);
    await say(y, d, 45);
    assert.deepEqual([await coreler(y), await core(e), await acikKayit(y), await acikTezgah(y)], [[145, 60, 20], 140, [], 1]);
    await alimTuru(o().vt, turOrtami());
    await oku(y);
    assert.deepEqual(await coreler(y), [145, 60, 20]);
    assert.deepEqual(await tek("SELECT count(*)::int AS emir, (SELECT count(*)::int FROM smartes_is_emri WHERE smartes_no = $1 AND (durum <> 'alindi' OR eksikler <> '{}')) AS eksik FROM uretim_emri WHERE smartes_no = $1", [e.grup]), { emir: 2, eksik: 0 });
    for (const x of [e, y]) {
      const { kopmalar } = await tamam<YonetimKayitlariCevabi>('GET', `${YOL(x)}/kayitlar`);
      assert.deepEqual(kopmalar.map((k) => [k.eski, k.yeni, k.gerekce, k.kisiAd, k.adimlar.map((a) => [a.opNo, a.smartesAdet, a.coreAdet])]),
        [[{ id: e.id, no: e.no }, { id: y.id, no: y.no }, 'ORN gerekçe', 'ORN yonetici', [[10, 140, 140], [20, 60, 60], [30, 20, 20]]]]);
    }
  });

  test('T16: kopmanın her adımında hata: tek satır bile değişmez', async () => {
    const e = await al(await duzUrun());
    const d = ac(e);
    d.kisi = 'ORN-YOK';
    await say(e, d, 7);
    await o().sahip.sorgu("CREATE FUNCTION orn_hata() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ORN yapay hata'; END $$");
    for (const [tabloAdi, olay] of [
      ['uretim_emirleri_is_emri', 'UPDATE'], ['stok_hareketi', 'INSERT'], ['uretim_emri', 'UPDATE'], ['smartes_is_emri', 'UPDATE'], ['uretim_emri', 'INSERT'], ['uretim_sayimi', 'INSERT'],
      ['uretim_emirleri_smartes_kopma', 'INSERT'], ['uretim_emirleri_smartes_kopma_adimi', 'INSERT'],
    ]) {
      await o().sahip.sorgu(`CREATE TRIGGER orn_hata BEFORE ${olay!} ON ${tabloAdi!} FOR EACH ROW EXECUTE FUNCTION orn_hata()`);
      await degismez(tabloAdi!, async () => { const x = simdi; const r = await denenen(kopart(e)); simdi = x; return r; }, /yapay hata|Yeni emir açılamadı/);
      await o().sahip.sorgu(`DROP TRIGGER orn_hata ON ${tabloAdi!}`);
    }
    assert.deepEqual(await coreler(await kopart(e)), [107, 60, 20]);
  });

  test('T17, T58: yeni emir açılamıyorsa (kart kapalı, iş yok sayılmış, satırlar SmartES\'te kapalı) neden görünür, hiçbir şey değişmez', async () => {
    const dene = async (ad: string, e: Emir, neden: string): Promise<void> => {
      const s = await onizle(e);
      assert.deepEqual([s.engeller, s.yeniAdet], [[{ metin: neden, yer: 'eksik-emirler' }], null], ad);
      await degismez(ad, async () => { const r = await uctan(e, { ozet: s.ozet }); assert.equal(r.durum, 409, r.ham); return r.govde.mesaj ?? null; }, neden);
    };
    const kartli = await al(await duzUrun());
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'pasif' WHERE no = $1", [kartli.kart]);
    await dene('kart', kartli, YENIDEN_KART_YOK);
    const yok = await al(await duzUrun());
    await o().sahip.sorgu("INSERT INTO smartes_eksik_karari (grup, tur, gerekce, kisi_id) VALUES ($1, 'yok-say', 'ORN neden', $2)", [yok.grup, yoneticiId]);
    await dene('yok say', yok, YENIDEN_YOK_SAYILDI);
    const kapali = await al(await duzUrun());
    await o().sahip.sorgu('UPDATE smartes_is_emri SET bitti = true WHERE smartes_no = $1', [kapali.grup]);
    await dene('kapalı', kapali, YENIDEN_KAPALI);
  });

  // Önizleme nedeni ve giderileceği yeri yazar; komut aynı nedenle durur ve tek satır yazmaz.
  const durur = async (ad: string, e: Emir, metin: RegExp | string, yer: string | null): Promise<void> => {
    const s = await onizle(e);
    assert.ok(s.engeller.some((x) => (typeof metin === 'string' ? x.metin === metin : metin.test(x.metin)) && x.yer === yer), `${ad}: ${JSON.stringify(s.engeller)}`);
    await degismez(ad, async () => { const r = await uctan(e, { ozet: s.ozet }); assert.equal(r.durum, 409, r.ham); return r.govde.mesaj ?? null; }, metin);
  };
  const kilitsiz = async (tabloAdi: string, is: () => Promise<unknown>): Promise<void> => {
    await o().sahip.sorgu(`ALTER TABLE ${tabloAdi} DISABLE TRIGGER USER`);
    await is();
    await o().sahip.sorgu(`ALTER TABLE ${tabloAdi} ENABLE TRIGGER USER`);
  };

  test('T18, T33: süren terminal işi, kararsız hatalı parça, fasondaki parça ve açık sipariş kopmayı durdurur; önizleme nedeni ve yerini yazar', async () => {
    const t = await al(await duzUrun());
    await devret(t, 'durdur');
    assert.equal(await terminalBaslat(t), null);
    await durur('terminal', t, /başlatılmış iş sürüyor \(OP 10\)/, 'terminal');
    await tamam('POST', `/uretim-emirleri/${String(t.id)}/hatali`, { isEmriId: t.adimlar[0]!.id, hurdaNedeniKodu: 'ORN-KP', adet: 1 }, 'terminalci');
    await tamam('POST', `/uretim-emirleri/${String(t.id)}/duraklat`, { isEmriId: t.adimlar[0]!.id }, 'terminalci');
    await durur('hatalı', t, /Kararı verilmemiş hatalı parça/, 'kalite');
    const f = await al(await urunAc((a, b) => [adim(tip.a, a, true), fasonAdimi(), adim(tip.b, b, false)]), [['TRX10', 100], ['ORNFB10', 20]]);
    await tamam('POST', `/adimli-emirler/${String(f.id)}/is-emirleri/${String(f.adimlar[1]!.id)}/fason-gidis`, { adet: 30 });
    await durur('fason', f, /Fasonda parça var \(OP 20: 30\)/, 'fason');
    const s = await al(await duzUrun());
    const [talep, kalem, teklif] = [randomUUID(), randomUUID(), randomUUID()];
    await o().sahip.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, 48500, 'ORN talep', $2, $2, 'siparis_verildi')", [talep, yoneticiId]);
    await o().sahip.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, uretim_emri_id) VALUES ($1, $2, 1, 'ORN kalem', $3)", [talep, kalem, s.id]);
    await o().sahip.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi) VALUES ($1, $2, 'TRY', current_date)", [talep, teklif]);
    await o().sahip.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [talep]);
    await o().sahip.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [talep, teklif]);
    await o().sahip.sorgu("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet')", [talep, teklif, kalem]);
    await durur('sipariş', s, /açık satın alma ya da fason siparişi/, 'satin-alma');
  });

  test('T33: SmartES adedi kesin değilken (geçmiş okunuyor, sayım aynadan eski, aktarım kapalı) koparılmaz: aradaki adet iki kez girmez', async () => {
    const e = await al(await duzUrun());
    await o().sahip.sorgu('UPDATE smartes_is_emri SET gecmis_sayim_bitti = NULL WHERE smartes_id = $1', [e.satirlar[1]!.id]);
    await durur('geçmiş', e, GECMIS_OKUNUYOR, null);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET gecmis_sayim_bitti = son_okuma WHERE smartes_id = $1', [e.satirlar[1]!.id]);
    await o().sahip.sorgu("UPDATE smartes_is_emri SET uretilen = 130, son_okuma = son_okuma + interval '1 hour' WHERE smartes_id = $1", [e.satirlar[0]!.id]);
    await durur('sayım eski', e, SAYIM_ESKI, null);
    await ayar('smartes.sayim-aktarimi', false);
    try { await durur('aktarım kapalı', e, OKUMA_KAPALI, null); } finally {
      await ayar('smartes.sayim-aktarimi', true);
      await o().sahip.sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
    }
  });

  test('T33: sevkiyatta bekleyen ürün ya da fason parçası, satış siparişi, açık kol, kullanılamayan ara parça, silinmiş satır ve iki SmartES işi kopmayı durdurur', async () => {
    const bekleyen = (kaynak: string, e: Emir) => o().sahip.sorgu(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, is_emri_id, firma_id, malzeme_no, adet) VALUES ($1, 'gidis', $2, $3, $4, $5, 2)`,
      kaynak === 'urun' ? [kaynak, e.id, null, null, e.kart] : [kaynak, e.id, e.adimlar[1]!.id, firma, e.kart]);
    const urun = await al(await duzUrun());
    await bekleyen('urun', urun);
    await durur('ürün', urun, /ürünü sevkiyatta ya da sevk edilmiş/, 'sevkiyat');
    const f = await al(await duzUrun());
    await bekleyen('fason', f);
    await durur('fason', f, /Fasona gidecek parça sevkiyatta bekliyor/, 'fason');
    const s = await al(await duzUrun());
    const siparis = await no(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ('ORN-KP-1', 'onayli', $1, current_date, current_date + 3, 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]);
    const satir = await no('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar) VALUES ($1, 1, $2, 10) RETURNING id', [siparis, s.kart]);
    await kilitsiz('uretim_emri', () => o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [s.id, satir]));
    await durur('satış siparişi', s, /^Emir satış siparişine bağlı/, null);
    const k = await al(await duzUrun());
    await kilitsiz('uretim_emri', () => o().sahip.sorgu(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, ust_emir_id, bolunme_sira) VALUES ('ORN-KOL', 'ORN-P', 'ORN', 1, $1, $2, $3, $4, 1)`, [k.urun.a.istasyonId, yoneticiId, k.kart, k.id]));
    await durur('kol', k, /^Emrin açık kolu ya da partisi var/, null);
    const a = await al(await duzUrun());
    const araDurumu = (durum: string) => o().sahip.sorgu('UPDATE stok_bakiye SET kalite_durumu = $2 WHERE konum_id IN (SELECT id FROM stok_konum WHERE istasyon_id = $1) AND statu_id IS NOT NULL', [a.urun.b.istasyonId, durum]);
    await araDurumu('karar_bekliyor');
    await durur('ara parça', a, /çıktısının 40.* kadarı kullanılabilir stokta değil/, 'stok');
    await araDurumu('serbest');
    const silinmis = await al(await duzUrun());
    await o().sahip.sorgu('UPDATE smartes_is_emri SET silindi = true WHERE smartes_id = $1', [silinmis.satirlar[1]!.id]);
    await durur('silinmiş', silinmis, YENIDEN_SATIR_YOK, 'eksik-emirler');
    const iki = await al(await duzUrun());
    await o().sahip.sorgu('UPDATE smartes_is_emri SET smartes_no = $2 WHERE smartes_id = $1', [iki.satirlar[2]!.id, `${iki.grup}-B`]);
    await durur('iki iş', iki, KOPMA_COK_IS, null);
  });

  test('kopan emrin projesi yeni emirdedir; onay bekleyen devreye alma isteği ve kapanan sayımın telafisi kapanır; yönetici olmayan koparamaz', async () => {
    const e = await al(await duzUrun());
    const proje = await no("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.KP', 'ORN proje', $1) RETURNING id", [yoneticiId]);
    await kilitsiz('uretim_emri', () => o().sahip.sorgu('UPDATE uretim_emri SET proje_id = $2 WHERE id = $1', [e.id, proje]));
    await ayar('smartes.devreye-dort-goz', true);
    try {
      await tamam('POST', `/smartes/devreye-alma/${String(e.id)}/onaya-gonder`, { farklar: '', girdiler: '', onler: '', bitmis: '', ozet: (await devreye(e)).ozet, hammadde: 'dusme', bitmisKarari: 'girme', gerekce: 'ORN gerekçe' });
    } finally { await ayar('smartes.devreye-dort-goz', false); }
    const d = ac(e);
    d.kisi = 'ORN-YOK';
    await o().sahip.sorgu("INSERT INTO smartes_telafi (is_emri_id, tur, adet, kip, neden, yazan_kisi_id) VALUES ($1, 'saglam', 4, 'gelecek', 'ORN neden', $2)", [e.adimlar[0]!.id, yoneticiId]);
    await say(e, d, 9);
    const s = await onizle(e);
    assert.deepEqual([s.engeller, s.bekleyenIstek], [[], true]);
    const siradan = await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'ORN siradan', kullaniciAdi: 'kp-siradan', parola: PAROLA });
      await rolAta(db, yoneticiId, id, await no("SELECT id FROM rol WHERE kod = 'planlama_proje'"));
      await rolAl(db, yoneticiId, id, await no("SELECT id FROM rol WHERE kod = 'yonetici'"));
      return kullaniciYukle(db, id);
    });
    await degismez('yönetici', () => denenen(o().vt.tx((db) => kopar(db, siradan!, e.id, { gerekce: 'ORN', ozet: s.ozet, fazlaOnayi: false }))), DEVRALMA_YALNIZ_YONETICI);
    const y = await kopart(e);
    assert.deepEqual(await tek(
      `SELECT (SELECT proje_id FROM uretim_emri WHERE id = $1) AS proje, (SELECT sum(adet - kapanan)::int FROM smartes_telafi WHERE is_emri_id = $2) AS telafi,
              (SELECT string_agg(durum, ',') FROM smartes_devreye_alma_istegi WHERE uretim_emri_id = $3) AS istek`, [y.id, e.adimlar[0]!.id, e.id]), { proje, telafi: 0, istek: 'geri_cekildi' });
  });

  test('duruştaki SmartES işi yeni emirde duruşta başlar', async () => {
    const e = await al(await duzUrun());
    const d = ac(e);
    await say(e, d, 5);
    d.durusta = simdi;
    await oku(e);
    const y = await kopart(e);
    // Sonraki okuma aynı duruşu kendisi de yazar: kopmanın sıraya aldığı ondan önce sınanır.
    assert.deepEqual((await acikKayit(y)).sort(), ['baslat:bekliyor', 'durdur:bekliyor']);
    await oku(y);
    assert.deepEqual([await acikKayit(y), await tek("SELECT durum, (SELECT string_agg(olay, ',' ORDER BY id) FROM uretim_olayi o WHERE o.is_emri_id = i.id) AS olaylar FROM uretim_emirleri_is_emri i WHERE id = $1", [y.adimlar[0]!.id])],
      [[], { durum: 'calisiyor', olaylar: 'durdur' }]);
  });

  test('yazılamamış fire yeni emre geçmez; pencere adedini ayrı yazar', async () => {
    const e = await al(await duzUrun());
    const d = ac(e);
    await say(e, d, 5);
    await fireOku(e, 3);
    const s = await onizle(e);
    assert.deepEqual([s.yazilamayan, s.yazilamayanFire], [0, 3]);
    const y = await kopart(e);
    assert.deepEqual([await coreler(y), await no("SELECT count(*)::int AS id FROM uretim_sayimi WHERE emir_id = ANY($1) AND tur <> 'saglam'", [[e.id, y.id]])], [[105, 60, 20], 0]);
  });

  test('T32: eski emirde "düşme" ve "girme" denen adet yeni emirde yeniden sorulmaz', async () => {
    const e = await al(await duzUrun());
    const r = await istek<{ id: number }>('POST', `/smartes/devreye-alma/${String(e.id)}/yaz`, { farklar: '', girdiler: '', onler: '', bitmis: '', ozet: (await devreye(e)).ozet, hammadde: 'dusme', bitmisKarari: 'girme', gerekce: 'ORN gerekçe' });
    assert.equal(r.durum, 200, r.ham);
    const g = await devreye(await kopart(e));
    assert.deepEqual([g.girdiler.reduce((n, y) => n + Number(y.miktar), 0), g.bitmis?.adet ?? 0], [0, 0]);
  });

  test('T32, T37: eski emrin hammaddesi ve bitmişi yeni emirde yeniden önerilmez; ikinci kez koparılınca da', async () => {
    const e = await al(await duzUrun());
    const s = await devreye(e);
    const r = await istek<{ id: number }>('POST', `/smartes/devreye-alma/${String(e.id)}/yaz`, { farklar: '', girdiler: '', onler: '', bitmis: '', ozet: s.ozet, hammadde: 'dus', bitmisKarari: 'gir', gerekce: 'ORN gerekçe' });
    assert.equal(r.durum, 200, r.ham);
    const [hm, urun] = [await bakiye(hammadde), await bakiye(e.kart)];
    const oneri = async (x: Emir) => { const g = await devreye(x); return [g.girdiler.reduce((n, y) => n + Number(y.miktar), 0), g.bitmis?.adet ?? 0, g.araParcalar.length]; };
    assert.deepEqual(await oneri(e), [0, 0, 0]);
    const y = await kopart(e);
    assert.deepEqual([await oneri(y), await bakiye(hammadde), await bakiye(e.kart)], [[0, 0, 0], hm, urun]);
    const z = await kopart(y);
    assert.deepEqual([await oneri(z), await bakiye(hammadde), await bakiye(e.kart)], [[0, 0, 0], hm, urun]);
  });

  test('T36: iş emri aynası geride kalsa da başlangıç, üretim durumunun adedidir', async () => {
    const e = await al(await duzUrun());
    const d = ac(e);
    await say(e, d, 5);
    await say(e, d, 12, false);
    const y = await kopart(e);
    assert.deepEqual(await coreler(y), [112, 60, 20]);
    await oku(y);
    assert.deepEqual([await coreler(y), await acikKayit(y)], [[112, 60, 20], []]);
  });

  test('T36: kişisi eşlenmediği için yazılamamış sayım başlangıç adedinin içindedir; kişi sonradan eşlenince yeni emre ikinci kez yazılmaz', async () => {
    const e = await al(await duzUrun());
    const d = ac(e);
    d.kisi = 'ORN-YENI';
    await say(e, d, 9);
    assert.deepEqual([await core(e), (await onizle(e)).yazilamayan], [100, 1]);
    const y = await kopart(e);
    await ata('kullanici', terminalciId, 'ORN-YENI');
    await oku(y);
    assert.equal(await core(y), 109);
    await say(y, d, 12);
    assert.deepEqual([await core(y), await core(e), await acikKayit(y)], [112, 100, []]);
  });

  test('T43: CORE\'da fazla yazılmış adet onaysız koparılmaz; onayla yeni emir SmartES\'in adediyle açılır, eski kayıt durur', async () => {
    const e = await al(await duzUrun());
    await devret(e, 'durdur');
    assert.equal(await terminalBaslat(e), null);
    assert.equal(await terminalSay(e, 20), null);
    await tamam('POST', `/uretim-emirleri/${String(e.id)}/duraklat`, { isEmriId: e.adimlar[0]!.id }, 'terminalci');
    const s = await onizle(e);
    assert.deepEqual([s.engeller, s.adimlar.map((a) => [a.opNo, a.smartes, a.core, a.fazla])], [[], [[10, 100, 120, 20], [20, 60, 60, 0], [30, 20, 20, 0]]]);
    const ret = await uctan(e, { ozet: s.ozet });
    assert.deepEqual([ret.durum, ret.govde.mesaj], [409, FAZLA_ONAYI]);
    const y = await kopart(e, true);
    assert.deepEqual([await core(e), await coreler(y)], [120, [100, 60, 20]]);
  });

  test('T46: SmartES\'te bitmiş adım yeni emirde kopma anında başlayıp biter; hiçbir kayıt kopmadan önceye yazılmaz', async () => {
    const e = await al(await duzUrun(), [['TRX10', 500], ['ORNFB10', 60], ['TRX20', 20]]);
    await o().sahip.sorgu("UPDATE smartes_is_emri SET is_emri_tarihi = '2026-12-01T06:00:00Z' WHERE smartes_no = $1", [e.grup]);
    await o().sahip.sorgu('UPDATE smartes_is_emri SET bitti = true WHERE smartes_id = $1', [e.satirlar[0]!.id]);
    // Uçtan, sayım zamanına dokunmadan: kayıtlar komutun başladığı andan önceye düşmemelidir.
    const once = (await tek<{ z: Date }>('SELECT clock_timestamp() AS z')).z;
    const r = await uctan(e, { ozet: (await onizle(e)).ozet });
    assert.equal(r.durum, 200, r.ham);
    const an0 = (await tek<{ z: Date }>('SELECT zaman AS z FROM uretim_emirleri_smartes_kopma WHERE yeni_emir_id = $1', [r.govde.yeniEmirId])).z.getTime();
    const a = await tek<{ durum: string; b: Date; s: Date }>('SELECT durum, baslama AS b, bitis AS s FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1', [r.govde.yeniEmirId]);
    assert.deepEqual([a.durum, a.b.getTime(), a.s.getTime()], ['tamam', an0, an0]);
    assert.deepEqual(await tek('SELECT count(*)::int AS hepsi, count(*) FILTER (WHERE zaman < $2)::int AS once FROM uretim_sayimi WHERE emir_id = $1', [r.govde.yeniEmirId, once]), { hepsi: 3, once: 0 });
  });

  test('T53: aynı istek iki kez gönderilince tek yeni emir; özet değişince ve kapanmış emirde koparılmaz', async () => {
    const e = await al(await duzUrun());
    const s = await onizle(e);
    await degismez('özet', async () => (await uctan(e, { ozet: 'a'.repeat(64) })).govde.mesaj ?? null, DEVRALMA_DEGISTI);
    const kimlik = randomUUID();
    const [ilk, ikinci] = [await uctan(e, { ozet: s.ozet, kimlik }), await uctan(e, { ozet: s.ozet, kimlik })];
    assert.deepEqual([ilk.durum, ikinci.durum, ikinci.govde], [200, 200, ilk.govde], ilk.ham);
    assert.equal(await no('SELECT count(*)::int AS id FROM uretim_emri WHERE smartes_no = $1', [e.grup]), 2);
    assert.notEqual((await uctan(e, { ozet: s.ozet })).durum, 200);
  });

  test('T54: kopmadan önce terminalde tutulan kayıt eski emre de yenisine de yazılmaz; ileti yeni emri söyler', async () => {
    const e = await al(await duzUrun());
    await devret(e, 'durdur');
    const y = await kopart(e);
    for (const ileti of [await terminalSay(e, 5), await terminalBaslat(e), await terminalDevam(e)]) assert.match(ileti ?? '', new RegExp(`aynı iş ${y.no} numaralı`));
    assert.deepEqual([await coreler(e), await coreler(y)], [[100, 60, 20], [100, 60, 20]]);
  });

  test('T28: okuma turu kopmayı beklerken gelen yeni kayıt eski emre de çift de yazılmaz; iki kopma yarışırsa tek yeni emir', async () => {
    const e = await al(await duzUrun());
    const d = ac(e, 0, simdi - 30 * DK);
    d.ok = 30;
    const k = await yonetici();
    const z = new Date(simdi += DK); // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
    let tur: Promise<unknown> = Promise.resolve();
    const r = await o().vt.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      const x = await kopar(db, k, e.id, { gerekce: 'ORN gerekçe', ozet: (await kopmaOnizle(db, k, e.id)).ozet, fazlaOnayi: false }, () => z);
      durumlariKur(e);
      simdi += 5 * DK;
      tur = okumaTuru(o().vt, 'is-emri-durumu', turOrtami());
      await kilitteBekleyenler(o().sahip, pid, 1);
      return x;
    });
    await tur;
    const y: Emir = { ...e, id: r.yeniEmirId, no: r.yeniEmirNo, adimlar: await adimlari(r.yeniEmirId) };
    // Kopmadan önce başlamış, hiç okunmamış kaydın ilk adedi açılış adedinde sayılır, yazılmaz: aynadan sonra başlamışsa eksik kalan adet Devreye alma farkında görünür.
    assert.deepEqual([await core(e), await core(y), await acikKayit(y)], [100, 100, []]);
    const s = await onizle(y);
    const iki = await Promise.all([uctan(y, { ozet: s.ozet }), uctan(y, { ozet: s.ozet })]);
    assert.deepEqual(iki.map((x) => x.durum === 200).sort(), [false, true], iki.map((x) => x.ham).join(' '));
    assert.equal(await no('SELECT count(*)::int AS id FROM uretim_emri WHERE smartes_no = $1', [e.grup]), 3);
  });

  test('T28: terminal sayımı ile kopma iki yönde yarışır: önce sayım yazıldıysa kopma durur, önce kopulduysa sayım yeni emri söyleyip durur', async () => {
    const e = await al(await duzUrun());
    await devret(e, 'durdur');
    assert.equal(await terminalBaslat(e), null);
    assert.equal(await terminalSay(e, 3), null);
    const [k, t, z] = [await yonetici(), await terminalci(), new Date(simdi += DK)]; // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
    const { ozet } = await onizle(e);
    const say = (db: Db, adet: number, zaman: string) => emirSayim(db, t, e.id, { tur: 'saglam', adet, makineId: yeri(e, 0).makineId }, { isEmriId: e.adimlar[0]!.id, an: zaman });
    const kopmaIstegi = (db: Db, o_: string) => kopar(db, k, e.id, { gerekce: 'ORN gerekçe', ozet: o_, fazlaOnayi: true }, () => z);
    const yarisir = async <T>(ilk: (db: Db) => Promise<T>, ikinci: (db: Db) => Promise<unknown>): Promise<[T, string | null]> => {
      let sonra: Promise<string | null> = Promise.resolve(null);
      const r = await o().vt.tx(async (db) => {
        const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
        const x = await ilk(db);
        sonra = denenen(o().vt.tx(ikinci));
        await kilitteBekleyenler(o().sahip, pid, 1);
        return x;
      });
      return [r, await sonra];
    };
    const [an1, an2] = [an(), an()];
    const [, kopma] = await yarisir((db) => say(db, 2, an1), (db) => kopmaIstegi(db, ozet));
    assert.match(kopma ?? '', /başlatılmış iş sürüyor/);
    assert.deepEqual([await core(e), (await emirHali(e.id)).kapanis], [105, 0]);
    await tamam('POST', `/uretim-emirleri/${String(e.id)}/duraklat`, { isEmriId: e.adimlar[0]!.id }, 'terminalci');
    const son = (await onizle(e)).ozet;
    const [r, sayim] = await yarisir((db) => kopmaIstegi(db, son), (db) => say(db, 7, an2));
    assert.match(sayim ?? '', new RegExp(`aynı iş ${r.yeniEmirNo} numaralı`));
    assert.deepEqual([await core(e), await no('SELECT sum(adet)::int AS id FROM uretim_sayimi WHERE is_emri_id = $1', [(await adimlari(r.yeniEmirId))[0]!.id])], [105, 100]);
  });

  test('T28: devreye alma ile kopma iki yönde yarışır: hammadde bir kez düşer, ara parça bir kez durur', async () => {
    const govde = async (e: Emir) => devreyeYazGovdesi.parse({ farklar: '', girdiler: '', onler: '', bitmis: '', ozet: (await devreye(e)).ozet, hammadde: 'dus', bitmisKarari: 'gir', gerekce: 'ORN gerekçe' });
    for (const once of ['devreye', 'kopma'] as const) {
      const e = await al(await duzUrun());
      const [hm, g, s, k, z] = [await bakiye(hammadde), await govde(e), await onizle(e), await yonetici(), new Date(simdi += DK)]; // saat-serbest: sahte saat, gerçek andan üç saat öncesinden ilerler
      const devreyeYazimi = (db: Db) => devreyeYaz(db, k, e.id, g);
      const kopmaYazimi = (db: Db) => kopar(db, k, e.id, { gerekce: 'ORN gerekçe', ozet: s.ozet, fazlaOnayi: false }, () => z);
      let sonra: Promise<string | null> = Promise.resolve(null);
      await o().vt.tx(async (db) => {
        const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
        if (once === 'devreye') { await devreyeYazimi(db); sonra = denenen(o().vt.tx(kopmaYazimi)); } else { await kopmaYazimi(db); sonra = denenen(o().vt.tx(devreyeYazimi)); }
        await kilitteBekleyenler(o().sahip, pid, 1);
      });
      // Devreye alma önce yazdıysa kopma onu görüp sürer; emir önce koptuysa devreye alma eski emre yazmaz.
      assert.deepEqual([await sonra, hm - await bakiye(hammadde), await araParca(e), (await emirHali(e.id)).durum],
        once === 'devreye' ? [null, 100, 80, 'iptal'] : [DEVREYE_EMIR_YOK, 0, 80, 'iptal'], once);
    }
  });

  // Dilim 5: SmartES'ten alınan emrin sahibi CORE.
  const coreSahipli = async (is: () => Promise<void>): Promise<void> => {
    await ayar('smartes.yeni-emir-sahibi', 'core');
    try { await is(); } finally { await ayar('smartes.yeni-emir-sahibi', 'smartes'); }
  };
  const kaynak = (y: Yer, k: string) => o().sahip.sorgu('UPDATE istasyon SET sayim_kaynagi = $2 WHERE id = $1', [y.istasyonId, k]);

  test('T20: sahibi CORE olan yeni emir SmartES\'in açılış adediyle açılır, sonraki sayımı bir kez alır; ayar var olan emri ve sahibi SmartES olanı değiştirmez', async () => {
    const eski = await al(await duzUrun());
    await coreSahipli(async () => {
      const e = await al(await duzUrun());
      assert.deepEqual([await coreler(e), (await devralOku(e)).devralindi, (await devralOku(e)).sayim, (await devralOku(eski)).devralindi], [[100, 60, 20], true, 'al', false]);
      const d = ac(e);
      await say(e, d, 10);
      await say(e, d, 10);
      assert.deepEqual([await coreler(e), await acikKayit(e)], [[110, 60, 20], []]);
      await alimTuru(o().vt, turOrtami());
      assert.equal(await core(e), 110, 'açılış adedi ikinci kez yazılmaz');
      assert.deepEqual((await o().sahip.sorgu<{ c: number; s: number }>('SELECT core_taban AS c, smartes_taban AS s FROM smartes_satir_guncelleme WHERE is_emri_id = ANY($1::int[])', [e.adimlar.map((a) => a.id)])).map((x) => [x.c, x.s]),
        [[500, 500], [500, 500], [500, 500]], 'SmartES satırına gidecek adet emrin açıldığı adetten hesaplanır');
      const y = await kopart(e);
      assert.deepEqual([await coreler(y), (await devralOku(y)).devralindi], [[110, 60, 20], true]);
      await say(y, d, 15);
      assert.deepEqual([await core(e), await core(y), await acikKayit(y)], [110, 115, []]);
    });
  });

  test('SmartES\'te kapanan satır, dokunulmamış yeni emri kapatır; bağı koparılıp yeniden alınanı kapatmaz', async () => {
    await coreSahipli(async () => {
      const [e, dokunulmamis] = [await al(await duzUrun()), await al(await duzUrun())];
      const y = await kopart(e);
      await o().sahip.sorgu('UPDATE smartes_is_emri SET pasif = true WHERE adim_id = ANY($1::int[])', [[y, dokunulmamis].flatMap((x) => x.adimlar.map((a) => a.id))]);
      const adaylar = await o().vt.tx((db) => kapanacakEmirler(db));
      assert.deepEqual([adaylar.includes(dokunulmamis.id), adaylar.includes(y.id)], [true, false]);
    });
  });

  test('T21, T22: iki kaynaklı makinede çalışmayı kim başlattıysa o sayar; öteki kanalın adedi ikinci kez yazılmaz', async () => {
    await coreSahipli(async () => {
      const e = await al(await duzUrun());
      assert.equal(await terminalBaslat(e), null);
      assert.equal(await terminalSay(e, 10), null);
      const d = ac(e);
      await say(e, d, 10);
      await say(e, d, 12);
      assert.deepEqual([await core(e), await acikKayit(e)], [110, []]);
      const f = await al(await duzUrun());
      const g = ac(f);
      await say(f, g, 10);
      assert.match(await terminalSay(f, 5) ?? '', /SmartES/);
      const elle = await istek('POST', `/adimli-emirler/${String(f.id)}/elle-hareket`, {
        isEmriId: f.adimlar[0]!.id, baslangic: null, bitis: new Date(simdi).toISOString(), saglam: 5, hurda: 0, hurdaNedeniId: null, operatorId: terminalciId, makineId: yeri(f, 0).makineId, not: null, engelOnayi: true, // saat-serbest: sahte saat
      });
      assert.match(`${String(elle.durum)} ${elle.ham}`, /^409 .*SmartES/);
      await say(f, g, 20);
      assert.deepEqual([await core(f), await acikKayit(f)], [120, []]);
    });
  });

  test('T21: açılış adedi olan ama SmartES\'te çalışmayan emri terminal sürdürür', async () => {
    await coreSahipli(async () => {
      const e = await al(await duzUrun());
      const ilk = await terminalBaslat(e);
      assert.deepEqual([ilk === null ? null : await terminalDevam(e), await terminalSay(e, 5), await core(e)], [null, null, 105], ilk ?? '');
      const d = ac(e);
      await say(e, d, 5);
      assert.deepEqual([await core(e), await acikKayit(e)], [105, []]);
      assert.deepEqual((await devreye(e)).adimlar.map((x) => [x.fark, x.engel])[0], [0, null]);
      assert.equal(await terminalSay(e, 4), null);
      await oku(e);
      assert.deepEqual((await devreye(e)).adimlar.map((x) => [x.fark, x.engel])[0], [null, null], 'terminalde önde olan adım engel sayılmaz');
      await say(e, d, 12);
      assert.deepEqual([(await devreye(e)).adimlar[0]!.fark, await core(e)], [3, 109], 'SmartES öne geçerse fark kendiliğinden yazılmaz, önerilir');
    });
  });

  test('T23: yalnız SmartES sayan makinede terminal, yalnız terminal sayan makinede SmartES yazmaz', async () => {
    await coreSahipli(async () => {
      for (const [k, beklenen] of [['smartes', 110], ['terminal', 107]] as const) {
        const u = await duzUrun();
        await kaynak(u.a, k);
        const e = await al(u);
        if (k === 'terminal') assert.deepEqual([await terminalBaslat(e), await terminalSay(e, 7)], [null, null]);
        else assert.match(await terminalBaslat(e) ?? '', /SmartES/);
        await say(e, ac(e), 10);
        assert.equal(await core(e), beklenen, k);
        if (k === 'smartes') assert.match(await terminalSay(e, 7) ?? '', /SmartES/);
        assert.equal(await core(e), beklenen, k);
      }
    });
  });

  test('T24: sahibi CORE olan emir için SmartES\'te iş emri açılmaz; ayar SmartES ise emir CORE\'da kilitlidir', async () => {
    const kilitli = await al(await duzUrun());
    assert.match(await terminalBaslat(kilitli) ?? '', /SmartES/);
    await coreSahipli(async () => {
      const e = await al(await duzUrun());
      assert.equal(await terminalBaslat(e), null);
      assert.equal(await terminalSay(e, 10), null);
      sahte.isleyiciler.set('OperationList', () => tablo(DUZ.map(([CODE]) => ({ CODE, NAME: 'ORN' }))));
      sahte.cagrilar.length = 0;
      for (let i = 0; i < 3; i += 1) { simdi += 5 * DK; assert.equal((await gonderimTuru(o().vt, turOrtami())).tur, 'islendi'); }
      assert.deepEqual(sahte.cagrilar.filter((c) => /Create|Update|Insert/i.test(c.metot)).map((c) => c.metot), []);
      assert.deepEqual(await o().sahip.sorgu('SELECT durum, son_hata FROM smartes_giden WHERE is_emri_id = ANY($1::int[])', [e.adimlar.map((a) => a.id)]), []);
    });
  });
});
