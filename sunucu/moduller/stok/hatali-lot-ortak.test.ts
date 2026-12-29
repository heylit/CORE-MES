import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { ToplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { hataliTeslimCevabi, malzemeIstegiCevabi, teslimCevabi, toplamaAyrintiCevabi, uretimLotlariCevabi, type HataliTeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer, isEmriKaynagiYaz, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { adimStatusuCozucusuKaydet } from './servis.ts';
import { payGeriKoy } from './servis/hatali-pay.ts';

// 5349: hatalı lotun kendi stoğunu taşıdığı testlerin ortak kurulumu; her dosya kendi veritabanını açar. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama', 'etiket-merkezi.oku'],
  operator: ['stok.istek'],
};
export interface Hata { kod: string; mesaj: string }
export interface Ist { id: number; makine: number; konum: number }
export interface Lot { id: number; lotNo: string }
export type Karar = 'rework' | 'hurda' | 'kabul' | 'sartli_kabul' | 'red';

export function hataliLotOrtami(onek: string) {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  const statuler = new Map<string, number>();
  let sira = 0;
  let hazirlikKonumu = 0;
  let projeId = 0;
  let tip = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, [...p]))!.id;

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<{ durum: number; govde: T }> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const tamam = async <T>(c: Promise<{ durum: number; govde: T }>): Promise<T> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
  async function giris(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kisiEkle(ad: string): Promise<void> {
    const [rol, yonetici] = [await ekle('SELECT id FROM rol WHERE kod = $1', [ad]), await ekle("SELECT id FROM rol WHERE kod = 'yonetici'")];
    kisiler.set(ad, await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici);
      return y;
    }));
    await giris(ad);
  }
  const kisi = async (ad: string) => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(ad)!)))!;
  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-HL-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-hl-${sira}`, tur, sira, JSON.stringify({ id: `orn-hl-${sira}`, com: { ad: `ORN ${tur} ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<Ist> {
    sira += 1;
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`HLM${sira}`, 'ORN merkez']);
    const id = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`HLS${sira}`, `ORN istasyon ${sira}`, im]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    const konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [id]);
    return { id, konum, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`HLK${sira}`, 'Tezgah', id]) };
  }

  // Kişinin kapsamı yalnız verilen istasyonlardır; is bitince yeniden sınırsız ve hepsinde yetkindir. Yetkinlik de kapsam sayılır.
  async function kapsamda(kim: string, ist: readonly Ist[], is: () => Promise<void>): Promise<void> {
    const [k, idler] = [kisiler.get(kim), ist.map((i) => i.id)];
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) SELECT $1, is_merkezi_id FROM istasyon WHERE id = ANY($2::int[])', [k, idler]);
    const kalkan = await o().sahip.sorgu<{ id: number }>('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1 AND istasyon_id <> ALL($2::int[]) RETURNING istasyon_id AS id', [k, idler]);
    try { await is(); } finally {
      await o().sahip.sorgu('DELETE FROM kisi_is_merkezi WHERE kisi_id = $1', [k]);
      await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT $1, unnest($2::int[])', [k, kalkan.map((r) => r.id)]);
    }
  }

  // Rotanın her adımı kendi istasyonunda. statulu: adım parçaya hâl verir. girdiler: hammadde başına bir adede giden miktar. onculler: adım
  // öncekini rota sırasıyla değil öncül listesiyle izler. urun: aynı ürünün yeni işi, aynı istasyonlarda.
  interface Secenek { urun?: { mm: number; hmler: number[]; ist: Ist[]; revizyon: number }; adet?: number; adim?: number; statulu?: boolean; girdiler?: string[]; verilen?: number; onculler?: boolean }
  async function kur(g: Secenek = {}) {
    const [adet, adim, girdiler] = [g.adet ?? 10, g.adim ?? 2, g.girdiler ?? ['1']];
    const mm = g.urun?.mm ?? await kart('mamul');
    const hmler: number[] = [...g.urun?.hmler ?? []];
    for (let i = hmler.length; i < girdiler.length; i += 1) hmler.push(await kart('hammadde'));
    const ist: Ist[] = [...g.urun?.ist ?? []];
    for (let i = ist.length; i < adim; i += 1) ist.push(await istasyon());
    if (g.statulu && g.urun === undefined) {
      for (let i = 1; i <= adim; i += 1) {
        statuler.set(`${mm}|${i * 10}`, await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${i * 10}`, `orn-hl-${mm}-${i * 10}`]));
      }
    }
    const revizyon = g.urun?.revizyon ?? await ekle(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [mm, kisiler.get('yonetici')]);
    const planlamaci = await kisi('planlama_proje');
    const e = (await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: mm, adet, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: ist.map((s, i) => ({
        sira: i + 1, opNo: (i + 1) * 10, ad: `Adım ${i + 1}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: s.makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
        ...(g.onculler ? { dal: null, adetCarpani: null, onculler: i === 0 ? [] : [{ opNo: i * 10, tur: 'bekleyen' as const, devirAdedi: null }] } : {}),
        bilesenler: i === 0 ? hmler.map((no, n) => ({ malzemeNo: no, miktar: girdiler[n]! })) : [],
      })),
    }))).uretimEmriId;
    const verilen = g.verilen ?? adet;
    const partiler: number[] = [];
    for (const hm of hmler) {
      await tamam(istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '100' }] }));
      partiler.push(await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [hm]));
    }
    // Asıl hammadde (ilk girdi) lotla verilir; ötekiler emre kartsız gider.
    const miktar = String(Number(girdiler[0]) * verilen);
    const i = await tamam(istek('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: hmler[0], miktar, istasyonId: ist[0]!.id, uretimEmriId: e, not: null, kaynakKimligi: randomUUID() }));
    let t = toplamaAyrintiCevabi.parse(await tamam(istek('depo', 'POST', '/stok/toplamalar', { ad: 'ORN hazirlik', kalemler: [], istekIdler: [malzemeIstegiCevabi.parse(i).istek.id], hedef: { konumId: hazirlikKonumu } })));
    for (const a of t.adimlar) t = await tamam(istek<ToplamaAyrintiCevabi>('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/adimlar/${a.id}/topla`, { surum: t.toplama.surum }));
    await tamam(istek('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/kapat`, { surum: t.toplama.surum, durum: 'bitti' }));
    const l = uretimLotlariCevabi.parse(await tamam(istek('depo', 'GET', '/stok/uretim-lotlari'))).lotlar.find((x) => x.uretimEmriId === e)!;
    const lot: Lot = { id: l.id, lotNo: l.lotNo };
    const x = { e, mm, hm: hmler[0]!, hmler, partiler, ist, lot, revizyon, statu: (op: number): number | null => statuler.get(`${mm}|${op}`) ?? null };
    await teslim('operator', await gonder('depo', { malzemeId: x.hm, miktar, kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: ist[0]!.id }, refakatPartisiId: lot.id }), miktar);
    const kabul = await ekle("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
    for (const [n, hm] of hmler.entries()) {
      if (n === 0) continue;
      const m = String(Number(girdiler[n]) * verilen);
      await teslim('operator', await gonder('depo', { malzemeId: hm, miktar: m, kaynak: { konumId: kabul }, hedef: { istasyonId: ist[0]!.id }, uretimEmriId: e, kartOnayi: true }), m);
    }
    return x;
  }
  type Kurulum = Awaited<ReturnType<typeof kur>>;
  interface Teslim { id: number; surum: number }
  const gonderIste = (kim: string, g: object) => istek<{ teslim: Teslim } & Hata>(kim, 'POST', '/stok/teslimler/gonder', { statuId: null, kaynakKimligi: randomUUID(), ...g });
  const gonder = async (kim: string, g: object): Promise<Teslim> => (await tamam(gonderIste(kim, g))).teslim;
  const teslim = async (kim: string, t: Teslim, alinan: string): Promise<void> => { await tamam(istek(kim, 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan })); };
  // Lotun parçası bir istasyondan ötekine: gönderilir, alınır.
  const yolla = (x: Kurulum, lot: Lot, adet: number, kaynak: Ist, hedef: Ist, statuId: number | null) =>
    gonder('depo', { malzemeId: x.hm, miktar: String(adet), statuId, kaynak: { istasyonId: kaynak.id }, hedef: { istasyonId: hedef.id }, refakatPartisiId: lot.id });
  const tasi = async (x: Kurulum, lot: Lot, adet: number, kaynak: Ist, hedef: Ist, statuId: number | null): Promise<void> => teslim('operator', await yolla(x, lot, adet, kaynak, hedef, statuId), String(adet));

  const basla = async (e: number, lotId: number | null): Promise<void> => {
    const k = await kisi(lotId === null ? 'yonetici' : 'operator');
    await o().vt.tx((db) => emirBaslat(db, k, e, undefined, undefined, undefined, { refakatPartisiId: lotId, gerekce: lotId === null ? 'ORN gerekce' : null }));
  };
  const say = async (e: number, adet: number, lotId?: number, tur: 'saglam' | 'hurda' = 'saglam'): Promise<string | null> => {
    const k = await kisi('yonetici');
    const hn = tur === 'hurda' ? { hurdaNedeniId: await ekle("SELECT id FROM hurda_nedeni WHERE kod = 'HL-HN'") } : {};
    return (await o().vt.tx((db) => emirSayim(db, k, e, sayimGovdesi.parse({ tur, adet, ...hn, ...(lotId === undefined ? {} : { refakatPartisiId: lotId }) }), { ilkParca: 'gerekmez' }))).uyari;
  };
  const bitir = async (e: number, adet?: number): Promise<void> => { const k = await kisi('yonetici'); await o().vt.tx((db) => emirBitir(db, k, e, adet)); };

  interface HataliSonuc { kayit: number; kol: number; hLot: Lot | null; lot: Lot; uyari: string | null }
  const hataliIste = (e: number, adet: number, lotId: number | null) =>
    istek<{ kayitId: number; hedefEmir: { id: number }; karantinaLotu: Lot | null; uyari: string | null } & Hata>(
      'operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'HL-HN', adet, ...(lotId === null ? {} : { refakatPartisiId: lotId }) });
  // lot: sağlamların bugünkü numarası.
  const hatali = async (e: number, adet: number, lot: Lot): Promise<HataliSonuc> => {
    const c = await tamam(hataliIste(e, adet, lot.id));
    return { kayit: c.kayitId, kol: c.hedefEmir.id, hLot: c.karantinaLotu, lot: await bugunku(lot.id), uyari: c.uyari };
  };
  const bugunku = async (lotId: number): Promise<Lot> => {
    const l = (await o().vt.tek<Lot & { sonraki: number | null }>('SELECT id, lot_no AS "lotNo", birlestigi_refakat_partisi_id AS sonraki FROM stok_refakat_partisi WHERE id = $1', [lotId]))!;
    return l.sonraki === null ? { id: l.id, lotNo: l.lotNo } : bugunku(l.sonraki);
  };
  const karar = async (kayit: number, k: Karar, ek: { adet?: number; beklenenAdet?: number } = {}) => {
    const y = await kisi('yonetici');
    return o().vt.tx((db) => hataliKarariVer(db, y, kayit, { karar: k, not: k === 'sartli_kabul' ? 'ORN not' : null, ncrKimlik: null, ...ek }));
  };
  const kayitIptal = (e: number, kayit: number) => istek<{ karantinaLotu: Lot | null } & Hata>('operator', 'POST', `/uretim-emirleri/${e}/hatali-kayitlari/${kayit}/iptal`);
  const kaynakYaz = async (emir: number, makine: number): Promise<void> => {
    const y = await kisi('yonetici');
    for (const a of await o().vt.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' AND istasyon_id IS NULL", [emir])) {
      await o().vt.tx((db) => isEmriKaynagiYaz(db, y, a.id, { tur: 'makine', id: makine }));
    }
  };

  // Eski kayıt: pay ayrılması gelmeden girilmiş hatalı. Pay sağlam lottadır, -H'nin partisi yoktur.
  async function eskiKayitYap(x: Kurulum, h: HataliSonuc): Promise<void> {
    const { uretimEmriId } = (await o().vt.tek<{ uretimEmriId: number }>('SELECT uretim_emri_id AS "uretimEmriId" FROM stok_refakat_partisi WHERE id = $1', [h.lot.id]))!;
    await o().vt.tx((db) => payGeriKoy(db, kisiler.get('yonetici')!, h.hLot!.id, { ...h.lot, uretimEmriId, malzemeId: x.hm }));
    // Parti tablosu yalnız eklemelidir; eski kaydı kurmak için tetik bu tek satırda kapatılır.
    await o().sahip.sorgu('ALTER TABLE stok_parti DISABLE TRIGGER USER');
    try {
      await o().sahip.sorgu(`UPDATE stok_parti SET refakat_partisi_id = NULL, uretim_emri_id = NULL, lot_no = lot_no || '-ESKI' WHERE refakat_partisi_id = $1`, [h.hLot!.id]);
    } finally { await o().sahip.sorgu('ALTER TABLE stok_parti ENABLE TRIGGER USER'); }
    assert.equal(await lotStogu(x, h.hLot!), '', 'eski kayıtta -H stoksuz');
  }

  // Satırlar: yer/malzeme/hâl/kalite=miktar; yer istasyonun rotadaki harfi (A, B...), malzeme girdinin sırası (hm1, hm2) ya da mamul.
  const satirMetni = (x: Kurulum, r: { konum: number; tur: string; malzeme: number; statu: number | null; kalite: string; m: string }): string => {
    const i = x.ist.findIndex((s) => s.konum === r.konum);
    const n = x.hmler.indexOf(r.malzeme);
    const hal = r.statu === null ? '-' : ([...statuler].find(([, id]) => id === r.statu)?.[0].split('|')[1] ?? '?');
    return `${i < 0 ? r.tur : 'ABCDE'[i]!}/${n < 0 ? 'mm' : `hm${n + 1}`}/${hal}/${r.kalite}=${Number(r.m)}`;
  };
  const SATIR_SQL = `SELECT b.konum_id AS konum, k.tur, b.malzeme_id AS malzeme, b.statu_id AS statu, b.kalite_durumu AS kalite, sum(b.miktar)::text AS m
    FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id`;
  const lotStogu = async (x: Kurulum, lot: Lot): Promise<string> => (await o().vt.sorgu<Parameters<typeof satirMetni>[1]>(
    `${SATIR_SQL} WHERE p.refakat_partisi_id = $1 AND b.miktar <> 0 GROUP BY 1, 2, 3, 4, 5`, [lot.id])).map((r) => satirMetni(x, r)).sort().join(' ');
  // Atölyedeki stok (depodaki kabul dışında), lota bakmadan.
  const stok = async (x: Kurulum): Promise<string> => (await o().vt.sorgu<Parameters<typeof satirMetni>[1]>(
    `${SATIR_SQL} WHERE b.malzeme_id = ANY($1::int[]) AND k.kod <> 'KABUL' GROUP BY 1, 2, 3, 4, 5 HAVING sum(b.miktar) <> 0`, [[...x.hmler, x.mm]])).map((r) => satirMetni(x, r)).sort().join(' ');
  // Satır satır, ilk giriş zamanı ve lotun numarasıyla (kapanan numaranın yerine bugünküsü geçer).
  const ayrintili = async (x: Kurulum): Promise<unknown[]> => o().vt.sorgu(
    `SELECT b.konum_id AS konum, b.malzeme_id AS malzeme, b.statu_id AS statu, b.kalite_durumu AS kalite, b.miktar::text AS m, b.ilk_giris::text AS "ilkGiris"
       FROM stok_bakiye b WHERE b.malzeme_id = ANY($1::int[]) AND b.miktar <> 0 ORDER BY 1, 2, 3 NULLS FIRST, 4, 6, 5`, [[...x.hmler, x.mm]]);
  // Tüketim hareketlerinin neti (çıkış eksi geri alma girişi), malzeme başına; transferler dışında.
  const dusen = async (x: Kurulum): Promise<Record<string, number>> => Object.fromEntries((await o().vt.sorgu<{ malzeme: number; m: string }>(
    `SELECT malzeme_id AS malzeme, sum(CASE WHEN tur = 'cikis' THEN miktar ELSE -miktar END)::text AS m FROM stok_hareketi
      WHERE malzeme_id = ANY($1::int[]) AND tur <> 'transfer' AND (tur = 'cikis' OR uretim_emri_id IS NOT NULL) GROUP BY 1`, [[...x.hmler, x.mm]]))
    .map((r) => [r.malzeme === x.mm ? 'mm' : `hm${x.hmler.indexOf(r.malzeme) + 1}`, Number(r.m)]));
  // Bakiye = hareketlerin toplamı: hareketsiz değişen satır yoktur.
  const defterTutar = async (x: Kurulum): Promise<void> => {
    const fark = await o().vt.sorgu(
      `WITH h AS (
         SELECT malzeme_id, kaynak_konum_id AS konum, parti_id AS parti, kaynak_statu_id AS statu, COALESCE(kaynak_kalite_durumu, 'serbest') AS kalite, -miktar AS m FROM stok_hareketi WHERE kaynak_konum_id IS NOT NULL
         UNION ALL SELECT malzeme_id, hedef_konum_id, COALESCE(hedef_parti_id, parti_id), hedef_statu_id, COALESCE(hedef_kalite_durumu, 'serbest'), miktar FROM stok_hareketi WHERE hedef_konum_id IS NOT NULL
         UNION ALL SELECT malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, -miktar FROM stok_bakiye)
       SELECT konum, parti, statu, kalite, sum(m)::text AS m FROM h WHERE malzeme_id = ANY($1::int[]) GROUP BY 1, 2, 3, 4 HAVING sum(m) <> 0`, [[...x.hmler, x.mm]]);
    assert.deepEqual(fark, [], 'defter ile bakiye aynı');
  };

  before(async () => {
    ortam = await testVeritabaniKur(onek);
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici');
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.HATLOT', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('HL-TIP', 'ORN tipi', 'TAL') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('HL-KAL', 'ORN kalite', 'KAL')");
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('HL-HN', 'ORN neden', 994)");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-HL-', 0) ON CONFLICT (onek) DO NOTHING");
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ekle('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r, i]);
    }
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol);
    await malKabulAlaniCiz(ortam.vt);
    hazirlikKonumu = await ekle("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-HZR', 'ORN hazirlik', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id");
    await ortam.sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', 'true'::jsonb, $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [kisiler.get('yonetici')]);
    // Rotada olmayan adım (rework, tekrar) rotadaki önceki adımın hâlindedir.
    adimStatusuCozucusuKaydet(async (_db, g) => statuler.get(`${g.malzemeNo}|${Math.floor(g.opNo / 10) * 10}`) ?? null);
  });
  after(async () => { adimStatusuCozucusuKaydet(async () => null); await app?.close(); await ortam?.kaldir(); });

  const ileti = async (is: Promise<unknown>): Promise<string | null> => { try { await is; return null; } catch (h) { if (h instanceof UygulamaHatasi) return h.mesaj; throw h; } };
  return {
    o, ekle, istek, tamam, kapsamda, kisi, kisiler, istasyon, kur, gonder, gonderIste, teslim, yolla, tasi, basla, say, bitir, hatali, hataliIste, bugunku, karar, kayitIptal, kaynakYaz, eskiKayitYap,
    lotStogu, stok, ayrintili, dusen, defterTutar, ileti,
  };
}
export type HataliLotOrtami = ReturnType<typeof hataliLotOrtami>;
export type Kurulum = Awaited<ReturnType<HataliLotOrtami['kur']>>;
export type KaliteOrtami = ReturnType<typeof kaliteOrtami>;

// Kalite istasyonu, karantina alanı ve kaliteye teslim: parça karardan önce kaliteye gider.
export function kaliteOrtami({ basla, ekle, hatali, istasyon, istek, kur, o, tamam }: HataliLotOrtami) {
  // Testin kendi kalite istasyonları; önceki testinkiler pasiflenir.
  async function kaliteIstasyonu(adet = 1): Promise<Ist[]> {
    await o().sahip.sorgu("UPDATE istasyon SET aktif = false WHERE tip = 'kalite'");
    const ist: Ist[] = [];
    for (let i = 0; i < adet; i += 1) {
      const s = await istasyon();
      await o().sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [s.id]);
      ist.push(s);
    }
    return ist;
  }
  let alanSira = 0;
  async function karantinaAlani(adet: number): Promise<number[]> {
    // Dolu alan pasiflenemez; önceki testin alanı depo yeri olur.
    await o().sahip.sorgu("UPDATE stok_konum SET tur = 'depo_zemini' WHERE tur = 'karantina'");
    const idler: number[] = [];
    for (let i = 0; i < adet; i += 1) {
      alanSira += 1;
      idler.push(await ekle("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT id, $1, $2, 'karantina' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [`ORN-KRN${alanSira}`, `ORN karantina ${alanSira}`]));
    }
    return idler;
  }
  // Parça ilk adımda hatalı bulundu. Kalite istasyonu kayıttan önce vardır: kalite adımı onu taşır.
  async function hataliKur(g: { adet?: number; hataliAdet?: number; statulu?: boolean; girdiler?: string[]; adim?: number; kalite?: number; alan?: number } = {}) {
    const kaliteler = await kaliteIstasyonu(g.kalite ?? 1);
    const alanlar = await karantinaAlani(g.alan ?? 1);
    const x = await kur({ ...(g.adet === undefined ? {} : { adet: g.adet }), statulu: g.statulu ?? true, ...(g.adim === undefined ? {} : { adim: g.adim }), ...(g.girdiler === undefined ? {} : { girdiler: g.girdiler }) });
    await basla(x.e, x.lot.id);
    return { x, kaliteler, alanlar, h: await hatali(x.e, g.hataliAdet ?? 1, x.lot) };
  }
  type Teslimler = HataliTeslimCevabi['teslimler'];
  const kaliteyeIste = (kayit: number, g: object = {}, kim = 'operator') => istek<HataliTeslimCevabi & Hata & { ayrinti?: unknown }>(kim, 'POST', `/stok/hatali-parcalar/${kayit}/kaliteye-teslim`, g);
  const kaliteye = async (kayit: number, g: object = {}): Promise<HataliTeslimCevabi> => hataliTeslimCevabi.parse(await tamam(kaliteyeIste(kayit, g)));
  const alIste = (t: Teslimler[number], g: object = {}, kim = 'depo') => istek<Hata>(kim, 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: t.miktar, ...g });
  const al = async (t: Teslimler[number], g: object = {}) => teslimCevabi.parse(await tamam(alIste(t, g)));
  return { al, alIste, hataliKur, karantinaAlani, kaliteIstasyonu, kaliteye, kaliteyeIste };
}
