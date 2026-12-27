import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { BirimAyrintisi, BirimHurdaCevabi, HurdaKontrolCevabi, HurdaSecenekleriCevabi, MarkalaCevabi, MarkalamaTanimi, MarkalananMalzemelerCevabi } from '#paylasilan/sozlesme/markalama.ts';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { adimStatusuCozucusu } from '../stok/disari.ts';
import { elleIlkParcaCozucusu, emirBaslat, emirBitir, emirSayim, sayimKanaliyla, uretimEmriAc, type IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4961: seri izlemede hurdaya ayrılan parça emrin sayımına ve stoğa geçer. Emirler gerçek komutlarla açılır, sayılır ve biter. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
type Hata = { mesaj?: string; alan?: string };
interface Is { id: number; ie: number[]; ist: number[]; tanim: Map<number, number> }
type Yol = 'saglam' | 'sayilmadi';

describe('4961 seri numarasıyla hurda (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let [projeId, sira, tip, neden, pasifNeden, hm, kabul] = [0, 0, 0, 0, 0, 0, 0];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const no = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;
  const sql = (s: string, d: unknown[] = []) => o().sahip.sorgu(s, d);

  async function istek<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<{ durum: number; govde: T & Hata; ham: string }> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T & Hata, ham: c.body };
  }
  async function kisiEkle(ad: string, islemler: readonly string[] | null): Promise<void> {
    const yonetici = kisiler.get('yonetici');
    kisiler.set(ad, await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      if (islemler !== null) {
        const rol = await no("INSERT INTO rol (kod, ad, yerlesik, yonetici) VALUES ($1, $2, false, false) RETURNING id", [`orn_${ad}`, `ORN ${ad}`]);
        for (const islem of islemler) await sql('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, islem]);
        await rolAta(db, yonetici!, y, rol);
        await rolAl(db, yonetici!, y, await no("SELECT id FROM rol WHERE kod = 'yonetici'"));
      }
      return y;
    }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kart(tur: 'hammadde' | 'yarimamul'): Promise<number> {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-SH-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-sh-${sira}`, tur, sira, JSON.stringify({ id: `orn-sh-${sira}`, com: { ad: `ORN ${tur}`, birim: tur === 'hammadde' ? 'kg' : 'adet' } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(markalama: boolean): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await no('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`ORNM${sira}`, 'ORN merkez']);
    const id = await no('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif, tip) VALUES ($1, $2, $3, true, $4) RETURNING id', [`ORNI${sira}`, `ORN istasyon ${sira}`, im, markalama ? 'markalama' : 'talasli']);
    await sql('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    return { id, makine: await no('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`ORNT${sira}`, 'ORN tezgâh', id]) };
  }
  const yukle = async (ad: string) => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(ad)!)))!;

  // Operasyon başına sayılan sağlam (null: başlamadı); ilk `biten` operasyon bitirilir. `marka`: markalama operasyonlarının sırası.
  async function kur({ adet = 10, sayilan, biten = 0, marka = [0] }: { adet?: number; sayilan: (number | null)[]; biten?: number; marka?: number[] }): Promise<Is> {
    const ym = await kart('yarimamul');
    const rev = await no(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'yarimamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id", [ym, kisiler.get('yonetici')]);
    const yerler = [];
    for (const [i] of sayilan.entries()) yerler.push(await istasyon(marka.includes(i)));
    const isEmirleri = yerler.map((y, i): IsEmriGirdisi => ({
      sira: i + 1, opNo: (i + 1) * 10, ad: `ORN adım ${i + 1}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: y.makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: i === 0 ? [{ malzemeNo: hm, miktar: '0.1' }] : [],
    }));
    const yonetici = await yukle('yonetici');
    const r = await o().vt.tx((db) => uretimEmriAc(db, yonetici, { projeId, malzemeNo: ym, adet, teslim: null, kaynakRotaRevizyonId: rev, stoktanRezerve: false, isEmirleri }));
    const [id, ie] = [r.uretimEmriId, [...r.isEmriIdleri]];
    const mk = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: String(adet) }] });
    assert.equal(mk.durum, 200, mk.ham);
    const t = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar: String(adet), statuId: null, not: null, kaynakKimligi: randomUUID(), kaynak: { konumId: kabul }, hedef: { istasyonId: yerler[0]!.id } });
    assert.equal(t.durum, 200, t.ham);
    const al = await istek('yonetici', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: String(adet) });
    assert.equal(al.durum, 200, al.ham);
    const tanim = new Map<number, number>();
    for (const i of marka) {
      const c = await istek<MarkalamaTanimi>('yonetici', 'POST', '/markalama/tanimlar/ekle', {
        malzemeId: ym, opNo: (i + 1) * 10, seriSablonu: `ORN${i}-{PARCA}-{SEQ:4}`, alanlar: [{ ad: 'Seri no', icerik: 'seri', yontem: 'lazer' }] });
      assert.equal(c.durum, 200, c.ham);
      tanim.set(i, c.govde.id);
    }
    const x: Is = { id, ie, ist: yerler.map((y) => y.id), tanim };
    for (const [i, n] of sayilan.entries()) {
      if (n === null) continue;
      await terminal(async (db) => {
        await emirBaslat(db, yonetici, id, undefined, undefined, ie[i]);
        if (n > 0) await emirSayim(db, yonetici, id, { tur: 'saglam', adet: n }, { isEmriId: ie[i]!, ilkParca: 'gerekmez' });
        if (i < biten) await emirBitir(db, yonetici, id, undefined, undefined, ie[i]);
      });
    }
    return x;
  }
  const terminal = <T>(is: Parameters<typeof sayimKanaliyla<T>>[2] extends () => Promise<T> ? (db: Parameters<typeof sayimKanaliyla<T>>[0]) => Promise<T> : never): Promise<T> =>
    o().vt.tx((db) => sayimKanaliyla(db, 'terminal', () => is(db)));
  const say = async (x: Is, i: number, adet: number, tur: 'saglam' | 'hurda') => {
    const y = await yukle('yonetici');
    return terminal((db) => emirSayim(db, y, x.id, tur === 'saglam' ? { tur, adet } : { tur, adet, hurdaNedeniId: neden }, { isEmriId: x.ie[i]!, ilkParca: 'gerekmez' }));
  };
  // Emir bitmeden numara alınır, sonra son operasyon bitirilir.
  const bitir = async (x: Is, i: number) => { const y = await yukle('yonetici'); await terminal((db) => emirBitir(db, y, x.id, undefined, undefined, x.ie[i])); };
  // Ara parça: son operasyon dışında her operasyon parçayı kendi statüsüne çevirir, sonraki operasyon oradan alır.
  async function statuler(): Promise<void> {
    const idler = new Map<number, number>();
    for (const opNo of [10, 20]) {
      idler.set(opNo, await no("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`ORN OP ${opNo}`, `orn-sh-${opNo}`]));
    }
    adimStatusuCozucusu(async (db, g) => {
      const son = await db.tek<{ n: number }>('SELECT max(op_no)::int AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [g.uretimEmriId]);
      return g.opNo === son?.n ? null : idler.get(g.opNo) ?? null;
    });
  }
  async function seri(x: Is, i = 0): Promise<MarkalaCevabi> {
    const c = await istek<MarkalaCevabi>('yonetici', 'POST', '/markalama/birimler/markala', {
      tanimId: x.tanim.get(i), uretimEmriId: x.id, istasyonId: x.ist[i], sonuc: 'iyi' });
    assert.equal(c.durum, 200, c.ham);
    return c.govde;
  }
  const secenekler = async (b: { id: number }) => {
    const c = await istek<HurdaSecenekleriCevabi>('yonetici', 'GET', `/markalama/birimler/${b.id}/hurda`);
    assert.equal(c.durum, 200, c.ham);
    return c.govde;
  };
  const kontrol = (b: { id: number }, isEmriId: number, yol: Yol, kim = 'yonetici') =>
    istek<HurdaKontrolCevabi>(kim, 'POST', `/markalama/birimler/${b.id}/hurda/kontrol`, { yol, isEmriId, operatorId: kisiler.get('yonetici'), hurdaNedeniId: neden });
  const hurdaYaz = (b: { id: number; surum: number }, hurda: unknown, ek: Record<string, unknown> = {}, kim = 'yonetici', kimlik?: string) =>
    istek<BirimHurdaCevabi>(kim, 'POST', `/markalama/birimler/${b.id}/hurda`, { hurdaNedeniId: neden, surum: b.surum, hurda, ...ek }, kimlik);
  const yazim = (isEmriId: number, yol: Yol, k: HurdaKontrolCevabi) =>
    ({ yol, isEmriId, operatorId: kisiler.get('yonetici'), gorulen: k.gorulen, lotlar: k.lotlar, onaylanan: k.engeller });
  // Pencerenin yolu: önce kontrol, sonra görülenle kayıt.
  async function hurda(b: { id: number; surum: number }, isEmriId: number, yol: Yol, ek: Record<string, unknown> = {}) {
    const k = await kontrol(b, isEmriId, yol);
    assert.equal(k.durum, 200, k.ham);
    assert.equal(k.govde.ret, null);
    return hurdaYaz(b, yazim(isEmriId, yol, k.govde), ek);
  }
  const birim = async (b: { id: number }) => (await istek<BirimAyrintisi>('yonetici', 'GET', `/markalama/birimler/${b.id}`)).govde;
  // Operasyon başına [sağlam, hurda, durum].
  const sayilar = async (x: Is) => (await o().sahip.sorgu<{ s: number; h: number; durum: string }>(
    `SELECT i.durum, COALESCE(sum(u.adet) FILTER (WHERE u.tur = 'saglam'), 0)::int AS s, COALESCE(sum(u.adet) FILTER (WHERE u.tur = 'hurda'), 0)::int AS h
       FROM uretim_emirleri_is_emri i LEFT JOIN uretim_sayimi u ON u.is_emri_id = i.id WHERE i.uretim_emri_id = $1 GROUP BY i.id ORDER BY i.sira`, [x.id])).map((r) => [r.s, r.h, r.durum]);
  const urunStogu = async (x: Is) => (await o().sahip.tek<{ m: number }>(
    `SELECT COALESCE(sum(miktar * ((hedef_konum_id IS NOT NULL)::int - (kaynak_konum_id IS NOT NULL)::int)), 0)::float8 AS m FROM stok_hareketi h
      WHERE uretim_emri_id = $1 AND malzeme_id = (SELECT malzeme_no FROM uretim_emri WHERE id = $1)
        AND NOT EXISTS (SELECT 1 FROM stok_konum k WHERE k.id = COALESCE(h.hedef_konum_id, h.kaynak_konum_id) AND k.kod ILIKE '%hurda%')`, [x.id]))!.m;
  const izler = async () => (await o().sahip.tek<Record<string, string>>(
    `SELECT (SELECT count(*) FROM uretim_sayimi) AS sayim, (SELECT count(*) FROM stok_hareketi) AS hareket, (SELECT count(*) FROM uretim_emirleri_elle_hareket) AS elle,
            (SELECT count(*) FROM markalama_birim_olayi) AS olay, (SELECT sum(surum) FROM markalama_birimi) AS birim, (SELECT sum(surum) FROM uretim_emri) AS emir,
            (SELECT sum(surum) FROM uretim_emirleri_is_emri) AS adim, (SELECT count(*) FROM smartes_telafi) AS telafi`))!;
  async function izsiz(is: () => Promise<{ durum: number; ham: string; govde: Hata }>, durum: number, ileti: RegExp): Promise<void> {
    const once = await izler();
    const c = await is();
    assert.equal(c.durum, durum, c.ham);
    assert.match(c.govde.mesaj ?? '', ileti);
    assert.deepEqual(await izler(), once);
  }
  const kapat = (x: Is) => sql(`INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now())
    ON CONFLICT (uretim_emri_id) DO UPDATE SET durum = 'tamam', eski = true, tamamlanma = now()`, [x.id]);
  // `tutulan` emir kilitliyken başlayan istek kilitte bekler; `arada` çalışır, sonra kilit bırakılır.
  async function kilitteyken<T>(emirId: number, basla: () => Promise<T>, arada: () => Promise<unknown> = () => Promise.resolve()): Promise<T> {
    let is: Promise<T> | undefined;
    await o().sahip.tx(async (db) => {
      await db.sorgu('SELECT 1 FROM uretim_emri WHERE id = $1 FOR UPDATE', [emirId]);
      is = basla();
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      for (let n = 0; (await sql('SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid])).length === 0; n += 1) {
        assert.ok(n < 200, 'istek emir kilidini beklemedi');
        await new Promise((c) => { setTimeout(c, 25); });
      }
      await arada();
    });
    return is!;
  }

  before(async () => {
    ortam = await testVeritabaniKur('markalama_hurda');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    elleIlkParcaCozucusu(async () => 'gerekmez');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await kisiEkle('yonetici', null);
    const temel = ['sayfa.markalama', 'markalama.durum-yaz'];
    await kisiEkle('okuyan', ['sayfa.markalama']);
    await kisiEkle('emirsiz', temel);
    await kisiEkle('ekleyen', [...temel, 'uretim-emirleri.uretim-ekle']);
    await kisiEkle('duzelten', [...temel, 'uretim-emirleri.uretim-ekle', 'uretim-emirleri.sayim-duzelt']);
    projeId = await no("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.SH', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await no("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORNSH', 'ORN tip', 'TAL') RETURNING id");
    neden = await no("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-SH', 'ORN neden', 900) RETURNING id");
    pasifNeden = await no("INSERT INTO hurda_nedeni (kod, ad, sira, aktif) VALUES ('ORN-SP', 'ORN pasif', 901, false) RETURNING id");
    await sql("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-SH-', 0) ON CONFLICT (onek) DO NOTHING");
    hm = await kart('hammadde');
    await malKabulAlaniCiz(ortam.vt);
    await statuler();
    kabul = await no("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
  });
  after(async () => { adimStatusuCozucusu(async () => null); elleIlkParcaCozucusu(null); await ortam?.kaldir(); });

  test('MRK-H1: sağlam sayılmış parça: sağlam 1 azalır, hurda 1 artar, stok 1 azalır; neden emirde ve geçmişte aynıdır', async () => {
    const x = await kur({ sayilan: [5] });
    const b = await seri(x);
    const [stok, once] = [await urunStogu(x), await izler()];
    const k = await kontrol(b, x.ie[0]!, 'saglam');
    assert.deepEqual([k.durum, k.govde.ret, k.govde.gorulen], [200, null, { saglam: 5, hurda: 0 }], k.ham);
    assert.deepEqual(await izler(), once, 'kontrol iz bırakmaz');
    const c = await hurdaYaz(b, yazim(x.ie[0]!, 'saglam', k.govde), { aciklama: 'ORN çizik' });
    assert.equal(c.durum, 200, c.ham);
    assert.deepEqual(await sayilar(x), [[4, 1, 'calisiyor']]);
    assert.equal(await urunStogu(x), stok - 1);
    const a = await birim(b);
    assert.deepEqual([a.durum, a.hurda, a.olaylar.at(-1)?.hurdaNedeniId, a.olaylar.at(-1)?.aciklama], ['hurda', { opNo: 10, ayniSeriNo: null, yazilmamaNedeni: null }, neden, 'ORN çizik']);
    const satir = await o().sahip.tek("SELECT hurda_nedeni_id AS neden FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda'", [x.id]);
    assert.deepEqual(satir, { neden });
  });

  test('MRK-H21: yeniden yazılmış parça sonradan hurdaya ayrılınca hurda olağan yoldan bir kez yazılır', async () => {
    const x = await kur({ sayilan: [5] });
    const b = await seri(x);
    const y = await istek<{ surum: number }>('yonetici', 'POST', `/markalama/birimler/${b.id}/yeniden-yazildi`, { neden: 'Silik', surum: b.surum });
    assert.equal(y.durum, 200, y.ham);
    assert.deepEqual(await sayilar(x), [[5, 0, 'calisiyor']]);
    const stok = await urunStogu(x);
    const guncel = { ...b, surum: y.govde.surum };
    const k = await kontrol(guncel, x.ie[0]!, 'saglam');
    const c = await hurdaYaz(guncel, yazim(x.ie[0]!, 'saglam', k.govde));
    assert.equal(c.durum, 200, c.ham);
    assert.deepEqual([await sayilar(x), await urunStogu(x)], [[[4, 1, 'calisiyor']], stok - 1]);
    assert.deepEqual((await birim(b)).hurda, { opNo: 10, ayniSeriNo: null, yazilmamaNedeni: null });
  });

  test('MRK-H2: hiç sayılmamış parça: yalnız hurda artar, sağlam eksiye düşmez', async () => {
    const x = await kur({ sayilan: [0] });
    const b = await seri(x);
    assert.deepEqual((await secenekler(b)).operasyonlar.map((a) => a.onSecim), ['sayilmadi']);
    const ret = await kontrol(b, x.ie[0]!, 'saglam');
    assert.match(ret.govde.ret ?? '', /sağlam sayılmış parça yok/);
    assert.equal(ret.govde.yalnizSeri, null, 'öteki cevapla yazılabilir');
    const c = await hurda(b, x.ie[0]!, 'sayilmadi');
    assert.equal(c.durum, 200, c.ham);
    assert.deepEqual(await sayilar(x), [[0, 1, 'calisiyor']]);
  });

  test('MRK-H3: ön seçim yalnız sayılardan kesin çıkınca; arada kişi seçer ve seçtiği yazılır', async () => {
    const x = await kur({ sayilan: [3] });
    const [a, b] = [await seri(x), await seri(x)];
    const s = await secenekler(a);
    assert.deepEqual([s.secili, s.operasyonlar[0]!.onSecim, s.operasyonlar[0]!.operatorId], [x.ie[0], null, kisiler.get('yonetici')]);
    assert.equal((await hurda(a, x.ie[0]!, 'sayilmadi')).durum, 200);
    assert.deepEqual((await sayilar(x))[0]!.slice(0, 2), [3, 1]);
    assert.equal((await hurda(b, x.ie[0]!, 'saglam')).durum, 200);
    assert.deepEqual((await sayilar(x))[0]!.slice(0, 2), [2, 2]);
    const dolu = await kur({ sayilan: [10] });
    assert.equal((await secenekler(await seri(dolu))).operasyonlar[0]!.onSecim, 'saglam');
  });

  test('MRK-H4: hurdası zaten yazılmış parça emre ikinci hurda yazmaz, tabana girer; bağsız hurda bitince yol kapanır', async () => {
    const x = await kur({ sayilan: [4, 2] });
    await say(x, 1, 1, 'hurda');
    const [a, b] = [await seri(x), await seri(x)];
    const s = await secenekler(a);
    assert.deepEqual(s.operasyonlar.map((y) => [y.bagsizHurda, y.onSecim]), [[0, null], [1, null]]);
    await izsiz(() => hurdaYaz(a, { yol: 'yazildi', isEmriId: x.ie[1] }, { hurdaNedeniId: pasifNeden }), 400, /pasif/);
    const once = (await izler())['sayim'];
    const c = await hurdaYaz(a, { yol: 'yazildi', isEmriId: x.ie[1] });
    assert.equal(c.durum, 200, c.ham);
    assert.equal((await izler())['sayim'], once);
    assert.equal((await birim(a)).hurda?.opNo, 20);
    await izsiz(() => hurdaYaz(b, { yol: 'yazildi', isEmriId: x.ie[1] }), 409, /bağlanmamış hurda yok/);
    await assert.rejects(say(x, 1, -1, 'hurda'), new RegExp(`OP 20: 1 parça seri numarasıyla hurdada \\(${a.seriNo}\\)`));
    await say(x, 0, 1, 'hurda');
    await say(x, 0, -1, 'hurda');
  });

  test('MRK-H5: aynı parçanın iki markalama numarası tek hurdadır', async () => {
    const x = await kur({ sayilan: [5, 3], marka: [0, 1] });
    const [ilk, ikinci, ayri] = [await seri(x, 0), await seri(x, 1), await seri(x, 0)];
    assert.equal((await hurda(ilk, x.ie[1]!, 'saglam')).durum, 200);
    assert.deepEqual((await secenekler(ayri)).otekiler, [], 'aynı operasyonun numarası öteki numara olamaz');
    await izsiz(() => hurdaYaz(ayri, { yol: 'oteki', birimId: ilk.id }), 409, /öteki numarası olamaz/);
    assert.deepEqual((await secenekler(ikinci)).otekiler, [{ birimId: ilk.id, seriNo: ilk.seriNo, opNo: 20 }]);
    const c = await hurdaYaz(ikinci, { yol: 'oteki', birimId: ilk.id });
    assert.equal(c.durum, 200, c.ham);
    assert.deepEqual((await sayilar(x)).map((y) => y.slice(0, 2)), [[5, 0], [2, 1]]);
    assert.equal((await birim(ikinci)).hurda?.ayniSeriNo, ilk.seriNo);
    assert.deepEqual((await secenekler(ayri)).otekiler, [], 'bağlanmış ikinci numara yeniden seçilemez');
    const ucuncu = await seri(x, 1);
    await izsiz(() => hurdaYaz(ucuncu, { yol: 'oteki', birimId: ilk.id }), 409, /öteki numarası olamaz/);
    await say(x, 1, 1, 'hurda');
    assert.equal((await secenekler(ucuncu)).operasyonlar[0]!.bagsizHurda, 1, 'iki numaralı parça hurdadan bir kez düşer');
    await say(x, 1, -1, 'hurda');
    await assert.rejects(say(x, 1, -1, 'hurda'), /1 parça seri numarasıyla hurdada/);
  });

  test('MRK-H6: bitmiş markalamadan düşülür, operasyon bitmiş kalır, sonrakine gelen 1 azalır', async () => {
    const x = await kur({ sayilan: [10, null], biten: 1 });
    const b = await seri(x);
    const c = await hurda(b, x.ie[0]!, 'saglam');
    assert.equal(c.durum, 200, c.ham);
    assert.deepEqual(await sayilar(x), [[9, 1, 'tamam'], [0, 0, 'bekliyor']]);
    assert.equal((await o().sahip.tek<{ s: number }>('SELECT saglam_adet AS s FROM uretim_emirleri_is_emri WHERE id = $1', [x.ie[0]]))?.s, 9);
  });

  test('MRK-H7: sonraki operasyonun işlediği parça markalamadan düşülmez, sonraki operasyona yazılır; yalnız seri yolu kapalıdır', async () => {
    const x = await kur({ sayilan: [5, 5], biten: 1 });
    const b = await seri(x);
    const k = await kontrol(b, x.ie[0]!, 'saglam');
    assert.equal(k.durum, 200, k.ham);
    assert.notEqual(k.govde.ret, null);
    assert.equal(k.govde.yalnizSeri, null);
    await izsiz(() => hurdaYaz(b, { yol: 'yalniz-seri' }, { aciklama: 'ORN' }), 409, /emre yazılabilir/);
    assert.equal((await birim(b)).durum, 'saglam');
    assert.equal((await hurda(b, x.ie[1]!, 'saglam')).durum, 200);
    assert.deepEqual((await sayilar(x)).map((y) => y.slice(0, 2)), [[5, 0], [4, 1]]);
    // Taban yazıldığı operasyondadır; markalamanın kendi hurdası serbestçe düzeltilir.
    await assert.rejects(say(x, 1, -1, 'hurda'), /OP 20: 1 parça/);
  });

  test('MRK-H8: biten emirde hurda: emir bitmiş kalır, depodaki ürün 1 azalır', async () => {
    const x = await kur({ sayilan: [10] });
    const b = await seri(x);
    await bitir(x, 0);
    const stok = await urunStogu(x);
    const c = await hurda(b, x.ie[0]!, 'saglam');
    assert.equal(c.durum, 200, c.ham);
    assert.deepEqual([await sayilar(x), await o().sahip.tek('SELECT durum, saglam_adet AS s FROM uretim_emri WHERE id = $1', [x.id])], [[[9, 1, 'tamam']], { durum: 'bitti', s: 9 }]);
    assert.equal(await urunStogu(x), stok - 1);
  });

  test('MRK-H9: kapalı emirde sayım yazılmaz; yalnız seri kaydı açıklamayla hurda olur, tabana girmez', async () => {
    const x = await kur({ sayilan: [10] });
    const b = await seri(x);
    await bitir(x, 0);
    await izsiz(() => hurdaYaz(b, { yol: 'yalniz-seri' }, { aciklama: 'ORN' }), 409, /emre yazılabilir/);
    await kapat(x);
    const s = await secenekler(b);
    assert.deepEqual([s.yalnizSeri, s.secili], ['emir-kapali', null]);
    const k = await kontrol(b, x.ie[0]!, 'saglam');
    assert.match(k.govde.ret ?? '', /kapanışı tamamlandı/);
    assert.equal(k.govde.yalnizSeri, 'emir-kapali');
    await izsiz(() => hurdaYaz(b, { yol: 'yalniz-seri' }), 400, /açıklama yazın/);
    const sayim = (await izler())['sayim'];
    const c = await hurdaYaz(b, { yol: 'yalniz-seri' }, { aciklama: 'ORN iade' });
    assert.equal(c.durum, 200, c.ham);
    assert.equal((await izler())['sayim'], sayim);
    assert.deepEqual((await birim(b)).hurda, { opNo: null, ayniSeriNo: null, yazilmamaNedeni: 'emir-kapali' });
    await sql('DELETE FROM uretim_emirleri_kapanis WHERE uretim_emri_id = $1', [x.id]);
    assert.equal((await secenekler(await seriEkle(x))).operasyonlar[0]!.bagsizHurda, 0);
  });
  // Biten emre seri verilmez; birim doğrudan eklenir.
  const seriEkle = async (x: Is): Promise<{ id: number; surum: number }> => (await o().sahip.tek<{ id: number; surum: number }>(
    `INSERT INTO markalama_birimi (seri_no, tanim_id, malzeme_id, uretim_emri_id, sira, durum, kisi_id)
     SELECT $1, $2, malzeme_no, id, 900 + (random() * 9000)::int, 'saglam', $4 FROM uretim_emri WHERE id = $3 RETURNING id, surum`, [`ORN-${randomUUID()}`, x.tanim.get(0), x.id, kisiler.get('yonetici')]))!;

  test('MRK-H10: kapalı emirde bağsız hurda varken iki yol da açıktır: parça ona bağlanır ya da yalnız serisi hurda olur', async () => {
    const x = await kur({ sayilan: [5] });
    await say(x, 0, 1, 'hurda');
    const [a, b] = [await seri(x), await seri(x)];
    await kapat(x);
    const s = await secenekler(a);
    assert.deepEqual([s.yalnizSeri, s.operasyonlar[0]!.bagsizHurda, s.operasyonlar[0]!.onSecim], ['emir-kapali', 1, null]);
    await izsiz(() => hurdaYaz(a, { yol: 'yalniz-seri' }, { aciklama: null }), 400, /açıklama/);
    assert.equal((await hurdaYaz(a, { yol: 'yalniz-seri' }, { aciklama: 'ORN' })).durum, 200);
    assert.equal((await secenekler(b)).operasyonlar[0]!.bagsizHurda, 1, 'yalnız seri emrin hurdasını tüketmez');
    assert.equal((await hurdaYaz(b, { yol: 'yazildi', isEmriId: x.ie[0] })).durum, 200);
  });

  test('MRK-H11: SmartES sayan operasyona yazılmaz, SmartES defterine satır düşmez; yalnız seri açılır', async () => {
    const x = await kur({ sayilan: [5] });
    const b = await seri(x);
    // Bağı yalnız SmartES senkronu yazar; burada kilit yalnız hazırlık için kapatılır.
    const kilit = (durum: 'DISABLE' | 'ENABLE') => sql(`ALTER TABLE uretim_emirleri_is_emri ${durum} TRIGGER uretim_emirleri_is_emri_smartes_kilidi`);
    await kilit('DISABLE');
    await sql('UPDATE uretim_emirleri_is_emri SET smartes_id = 990001 WHERE id = $1', [x.ie[0]]);
    await kilit('ENABLE');
    const once = (await izler())['telafi'];
    const k = await kontrol(b, x.ie[0]!, 'saglam');
    assert.match(k.govde.ret ?? '', /SmartES sayıyor/);
    assert.equal(k.govde.yalnizSeri, 'smartes');
    assert.equal((await hurdaYaz(b, { yol: 'yalniz-seri' }, { aciklama: 'ORN' })).durum, 200);
    assert.equal((await izler())['telafi'], once);
  });

  test('MRK-H12: yetki: durum yazamayan, emre yazamayan ve terminal sayımını düzeltemeyen kişi yazamaz; yalnız seri yolu da kapalıdır', async () => {
    const x = await kur({ sayilan: [5] });
    const b = await seri(x);
    const sag = yazim(x.ie[0]!, 'saglam', { gorulen: { saglam: 5, hurda: 0 }, lotlar: [], engeller: [] } as unknown as HurdaKontrolCevabi);
    await izsiz(() => hurdaYaz(b, sag, {}, 'okuyan'), 403, /./);
    await izsiz(() => hurdaYaz(b, sag, {}, 'emirsiz'), 403, /üretim girişi yetkisi/);
    await izsiz(() => hurdaYaz(b, { yol: 'yalniz-seri' }, { aciklama: 'ORN' }, 'emirsiz'), 403, /üretim girişi yetkisi/);
    await izsiz(() => hurdaYaz(b, sag, {}, 'ekleyen'), 403, /sayım düzeltme yetkisi/);
    await izsiz(() => kontrol(b, x.ie[0]!, 'saglam', 'ekleyen'), 403, /sayım düzeltme yetkisi/);
    await izsiz(() => hurdaYaz(b, { yol: 'yalniz-seri' }, { aciklama: 'ORN' }, 'ekleyen'), 409, /emre yazılabilir/);
    const dolu = await kur({ adet: 5, sayilan: [5] });
    const d = await seri(dolu);
    await izsiz(() => hurdaYaz(d, { yol: 'yalniz-seri' }, { aciklama: 'ORN' }, 'ekleyen'), 409, /emre yazılabilir/);
    const biten = await kur({ sayilan: [5, null], biten: 1 });
    const c = await seri(biten);
    await izsiz(() => kontrol(c, biten.ie[0]!, 'sayilmadi', 'duzelten'), 403, /Bitmiş operasyonu yeniden açmak/);
    const k = await kontrol(b, x.ie[0]!, 'saglam', 'duzelten');
    assert.equal(k.durum, 200, k.ham);
    assert.equal((await hurdaYaz(b, yazim(x.ie[0]!, 'saglam', k.govde), {}, 'duzelten')).durum, 200);
  });

  test('MRK-H13: görülenden farklı sayı ve lot, eski sürüm, pasif neden ve başka emrin operasyonu reddedilir', async () => {
    const [x, y] = [await kur({ sayilan: [5] }), await kur({ sayilan: [5] })];
    const b = await seri(x);
    const k = (await kontrol(b, x.ie[0]!, 'saglam')).govde;
    await say(x, 0, 1, 'saglam');
    await izsiz(() => hurdaYaz(b, yazim(x.ie[0]!, 'saglam', k)), 409, /sayıları değişti/);
    const yeni = (await kontrol(b, x.ie[0]!, 'saglam')).govde;
    await izsiz(() => hurdaYaz(b, { ...yazim(x.ie[0]!, 'saglam', yeni), lotlar: ['ORN-BASKA'] }), 409, /lot değişti/);
    await izsiz(() => hurdaYaz({ ...b, surum: b.surum + 1 }, yazim(x.ie[0]!, 'saglam', yeni)), 409, /./);
    await izsiz(() => hurdaYaz(b, yazim(x.ie[0]!, 'saglam', yeni), { hurdaNedeniId: pasifNeden }), 400, /pasif/);
    await izsiz(() => hurdaYaz(b, yazim(y.ie[0]!, 'saglam', yeni)), 400, /bu emirde yok/);
    assert.equal((await hurdaYaz(b, yazim(x.ie[0]!, 'saglam', yeni))).durum, 200);
  });

  test('MRK-H14: hiç sayılmamış parça bitmiş operasyonu yeniden açar; kontrol söyler, onaysız engel 409', async () => {
    const x = await kur({ sayilan: [9, null], biten: 1 });
    const b = await seri(x);
    const k = await kontrol(b, x.ie[0]!, 'sayilmadi');
    assert.deepEqual([k.durum, k.govde.ret, k.govde.yenidenAcilir], [200, null, true], k.ham);
    const engelli = await kur({ sayilan: [5, 3], biten: 1 });
    const c = await seri(engelli);
    await bitir(engelli, 1);
    const ac = await istek('yonetici', 'POST', `/adimli-emirler/${engelli.id}/is-emirleri/${engelli.ie[0]!}/bitisi-geri-al`);
    assert.equal(ac.durum, 200, ac.ham);
    const e = (await kontrol(c, engelli.ie[1]!, 'sayilmadi')).govde;
    assert.equal(e.engeller.length > 0, true, JSON.stringify(e));
    await izsiz(() => hurdaYaz(c, { ...yazim(engelli.ie[1]!, 'sayilmadi', e), onaylanan: [] }), 409, /./);
    assert.equal((await hurdaYaz(c, yazim(engelli.ie[1]!, 'sayilmadi', e))).durum, 200);
  });

  test('MRK-H15: yinelenen istek tek hurda yazar; olay yazılamazsa sayım ve stok da yazılmaz', async () => {
    const x = await kur({ sayilan: [5] });
    const [a, b] = [await seri(x), await seri(x)];
    const k = (await kontrol(a, x.ie[0]!, 'saglam')).govde;
    const kimlik = randomUUID();
    const [r1, r2] = [await hurdaYaz(a, yazim(x.ie[0]!, 'saglam', k), {}, 'yonetici', kimlik), await hurdaYaz(a, yazim(x.ie[0]!, 'saglam', k), {}, 'yonetici', kimlik)];
    assert.deepEqual([r1.durum, r2.durum], [200, 200], r2.ham);
    assert.deepEqual((await sayilar(x))[0]!.slice(0, 2), [4, 1]);
    const y = (await kontrol(b, x.ie[0]!, 'saglam')).govde;
    await sql(`CREATE FUNCTION orn_sh_ret() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'orn'; END $$`);
    await sql(`CREATE TRIGGER orn_sh_ret BEFORE INSERT ON markalama_birim_olayi FOR EACH ROW WHEN (NEW.birim_id = ${b.id}) EXECUTE FUNCTION orn_sh_ret()`);
    try { await izsiz(() => hurdaYaz(b, yazim(x.ie[0]!, 'saglam', y)), 500, /./); } finally { await sql('DROP TRIGGER orn_sh_ret ON markalama_birim_olayi'); }
  });

  test('MRK-H16: aynı anda: aynı birimi iki kişi ayırırsa biri yazar; tek bağsız hurdaya iki birimden biri bağlanır; iki ayrı birim ikisi de yazılır', async () => {
    const x = await kur({ sayilan: [6] });
    const [a, b, c, d] = [await seri(x), await seri(x), await seri(x), await seri(x)];
    const k = (await kontrol(a, x.ie[0]!, 'saglam')).govde;
    const ayni = await kilitteyken(x.id, () => Promise.all([hurdaYaz(a, yazim(x.ie[0]!, 'saglam', k)), hurdaYaz(a, yazim(x.ie[0]!, 'saglam', k))]));
    assert.deepEqual(ayni.map((r) => r.durum).sort(), [200, 409], ayni.map((r) => r.ham).join());
    await say(x, 0, 1, 'hurda');
    const bagli = await kilitteyken(x.id, () => Promise.all([b, c].map((y) => hurdaYaz(y, { yol: 'yazildi', isEmriId: x.ie[0] }))));
    assert.deepEqual(bagli.map((r) => r.durum).sort(), [200, 409], bagli.map((r) => r.ham).join());
    assert.deepEqual((await sayilar(x))[0]!.slice(0, 2), [5, 2]);
    // Hatalı markalama ile hurda aynı anda: kilit sırası aynı, ikisi de sonuçlanır.
    const e = (await kontrol(d, x.ie[0]!, 'saglam')).govde;
    const [h, m] = await kilitteyken(x.id, () => Promise.all([hurdaYaz(d, yazim(x.ie[0]!, 'saglam', e)), istek<MarkalaCevabi>('yonetici', 'POST', '/markalama/birimler/markala', {
      tanimId: x.tanim.get(0), uretimEmriId: x.id, istasyonId: x.ist[0], sonuc: 'hatali', hurdaNedeniId: neden })]));
    assert.equal(m.durum, 200, m.ham);
    assert.ok(h.durum === 200 || h.durum === 409, h.ham);
    assert.equal((await sayilar(x))[0]![1], h.durum === 200 ? 4 : 3);
  });

  test('MRK-H17: birim kilitliyken bekleyen kayıt sürümü kilitten sonra okur', async () => {
    const x = await kur({ sayilan: [5] });
    const b = await seri(x);
    const k = (await kontrol(b, x.ie[0]!, 'saglam')).govde;
    const r = await kilitteyken(x.id, () => hurdaYaz(b, yazim(x.ie[0]!, 'saglam', k)), async () => {
      const red = await istek('yonetici', 'POST', `/markalama/birimler/${b.id}/durum`, { komut: 'red', surum: b.surum });
      assert.equal(red.durum, 200, red.ham);
    });
    assert.equal(r.durum, 409, r.ham);
    assert.deepEqual((await sayilar(x))[0]!.slice(0, 2), [5, 0]);
    const guncel = await birim(b);
    assert.equal((await hurda(guncel, x.ie[0]!, 'saglam')).durum, 200, 'red birim de hurda olur');
  });

  test('MRK-H20: üreten önerisi markalamada markalayan, sonraki operasyonda son sayandır; pasif kişi önerilmez, iptal operasyon seçilmez; cevap verilen adedi taşır', async () => {
    const x = await kur({ sayilan: [5, 0, null] });
    await kisiEkle('sayan', null);
    const sayan = await yukle('sayan');
    await terminal((db) => emirSayim(db, sayan, x.id, { tur: 'saglam', adet: 2 }, { isEmriId: x.ie[1]!, ilkParca: 'gerekmez' }));
    const b = await seri(x);
    assert.deepEqual([b.verilen, (await seri(x)).verilen], [1, 2]);
    const ureten = async () => (await secenekler(b)).operasyonlar.map((a) => a.operatorId);
    assert.deepEqual(await ureten(), [kisiler.get('yonetici'), kisiler.get('sayan'), null]);
    await sql('UPDATE kisi SET aktif = false WHERE id = $1', [kisiler.get('sayan')]);
    try { assert.deepEqual(await ureten(), [kisiler.get('yonetici'), null, null]); }
    finally { await sql('UPDATE kisi SET aktif = true WHERE id = $1', [kisiler.get('sayan')]); }
    await sql("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE id = $1", [x.ie[2]]);
    assert.deepEqual((await secenekler(b)).operasyonlar.map((a) => a.isEmriId), [x.ie[0], x.ie[1]]);
  });

  test('MRK-H19: takip listesinde hammadde lotu mal kabulünkidir; üretim lotundan sarfta da kaynağı yazılır, üretim lotu ayrı görünür', async () => {
    const x = await kur({ sayilan: [5] });
    await seri(x);
    const satir = async () => (await istek<MarkalananMalzemelerCevabi>('yonetici', 'GET', '/markalama/markalanan-malzemeler?donem=hepsi')).govde.satirlar.find((s) => s.uretimEmriId === x.id)!;
    const kaynak = (await o().sahip.tek<{ id: number; lot: string }>(
      "SELECT p.id, p.lot_no AS lot FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id WHERE h.uretim_emri_id = $1 AND h.cikis_nedeni = 'uretime_sarf' ORDER BY h.id LIMIT 1", [x.id]))!;
    const ilk = await satir();
    assert.deepEqual([ilk.lotlar.map((l) => l.lotNo), ilk.uretimLotlari], [[kaynak.lot], []]);
    const kartlar = async (lotNo: string, sira: number, ek: string | null, kok: number | null, durum = 'acik') => no(
      'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id, lot_no, ek, kok_refakat_partisi_id, durum) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id',
      [x.id, sira, hm, kok === null ? kaynak.id : null, kisiler.get('yonetici'), lotNo, ek, kok, durum]);
    const lot = await kartlar('ORN-UL-19', 9, null, null);
    const parti = await no('INSERT INTO stok_parti (malzeme_id, uretim_emri_id, refakat_partisi_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4, $5) RETURNING id', [hm, x.id, lot, kisiler.get('yonetici'), 'ORN-UL-19']);
    // Hazırlık akışı ayrı sınanır; burada sarfın partisi doğrudan üretim lotuna çevrilir.
    await sql('ALTER TABLE stok_hareketi DISABLE TRIGGER stok_hareketi_degismez');
    await sql("UPDATE stok_hareketi SET parti_id = $2 WHERE uretim_emri_id = $1 AND cikis_nedeni = 'uretime_sarf'", [x.id, parti]);
    await sql('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_degismez');
    const son = await satir();
    assert.deepEqual([son.lotlar.map((l) => [l.lotNo, l.miktar]), son.uretimLotlari], [ilk.lotlar.map((l) => [l.lotNo, l.miktar]), ['ORN-UL-19']]);
  });

  test('MRK-H18: telafi önerisi hurdayı bir kez sayar', async () => {
    const x = await kur({ sayilan: [5] });
    assert.equal((await hurda(await seri(x), x.ie[0]!, 'saglam')).durum, 200);
    const t = await istek<{ hurda: number; onerilen: number }>('yonetici', 'GET', `/adimli-emirler/${x.id}/telafi`);
    assert.deepEqual([t.govde.hurda, t.govde.onerilen], [1, 1], t.ham);
  });
});
