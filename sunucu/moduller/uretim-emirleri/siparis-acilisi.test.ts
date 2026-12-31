import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { SiparisAcilisiCevabi } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import {
  PROJE_KODU_KULLANILIYOR, ROTA_BEKLIYOR_PLANLANMAZ, TAKVIM_ADET_TAM_DEGIL, TAKVIM_COK_SATIR, TAKVIM_SATIRI_BAGLI, TAKVIM_SATIRI_IKI_KEZ, TAKVIM_SATIRI_YABANCI,
  acilacakPartiler, dagitilmamisTakvim, dokunulmamisMi, eksikAcmaIslemleri, essizKalanUyarisi, kapanistaAcikMi, taslakKalmaNedeni, projeKoduOnerisi, rotaBekliyorIhlali, takvimAdediFarkli, takvimBagiIhlali, takvimDagitimi, takvimDagitimUyarisi,
  takvimVarsayilani, yenidenEsle, yetkiEksikIletisi,
} from './siparis-acilisi-kurallar.ts';

// 3272: sipariş onayında proje ve emirler kendiliğinden açılır. Veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

describe('UE-SA kuralları (saf)', () => {
  test('UE-SA-01: proje no sipariş no; tire korunur (4525), izinsiz karakter alt çizgi, Türkçe harf büyütülür; kullanılıyorsa _2, _3; uzunluk ekle korunur', () => {
    assert.equal(projeKoduOnerisi('orn-2026-001', () => false), 'ORN-2026-001');
    assert.equal(projeKoduOnerisi('orn 2026/1', () => false), 'ORN_2026_1');
    assert.equal(projeKoduOnerisi('sipariş.1', () => false), 'SIPARI_.1');
    const dolu = new Set(['ORN-1', 'ORN-1_2']);
    assert.equal(projeKoduOnerisi('ORN-1', (k) => dolu.has(k)), 'ORN-1_3');
    const uzun = 'A'.repeat(30);
    assert.equal(projeKoduOnerisi(uzun, () => false), 'A'.repeat(24));
    assert.equal(projeKoduOnerisi(uzun, (k) => k === 'A'.repeat(24)), `${'A'.repeat(22)}_2`);
    assert.equal(projeKoduOnerisi('', () => false), 'SIPARIS');
  });

  test('UE-SA-02: her parti bir emir; partisiz kalem tek seri parti; üretilmeyen ve tam sayı olmayan atlanır; teslim kalem termini yoksa sipariş termini', () => {
    const kalemler = [
      { id: 2, sira: 2, malzemeNo: 20, miktar: '5', termin: null, partiler: [] },
      { id: 1, sira: 1, malzemeNo: 10, miktar: '100', termin: '2026-12-01', partiler: [{ id: 7, emirTuru: 'fai' as const, adet: '10' }, { id: 8, emirTuru: 'seri' as const, adet: '90' }] },
      { id: 3, sira: 3, malzemeNo: 30, miktar: '2.5', termin: null, partiler: [] },
      { id: 4, sira: 4, malzemeNo: 40, miktar: '3', termin: null, partiler: [] },
    ];
    const p = acilacakPartiler(kalemler, '2026-12-20', (no) => no !== 40);
    assert.deepEqual(p.map((x) => [x.kalemId, x.partiId, x.emirTuru, x.adet, x.teslim, x.atlama]), [
      [1, 7, 'fai', 10, '2026-12-01', null],
      [1, 8, 'seri', 90, '2026-12-01', null],
      [2, null, 'seri', 5, '2026-12-20', null],
      [3, null, 'seri', null, '2026-12-20', 'tam-sayi-degil'],
      [4, null, 'seri', 3, '2026-12-20', 'uretilmez'],
    ]);
  });

  test('UE-SA-02 (3429-3 F): stoktan ya da satın alınarak karşılanan kalem emir açmaz; üretilmeyen malzemede de yol nedeni söylenir', () => {
    const kalemler = [
      { id: 1, sira: 1, malzemeNo: 10, miktar: '5', termin: null, partiler: [], karsilama: 'stok' as const },
      { id: 2, sira: 2, malzemeNo: 40, miktar: '3', termin: null, partiler: [], karsilama: 'satin-al' as const },
      { id: 3, sira: 3, malzemeNo: 10, miktar: '2', termin: null, partiler: [], karsilama: 'uret' as const },
    ];
    assert.deepEqual(acilacakPartiler(kalemler, '2026-12-20', (no) => no !== 40).map((x) => [x.kalemId, x.atlama]), [[1, 'stoktan'], [2, 'satin-alinir'], [3, null]]);
  });

  test('UE-SA-03: yalnız siparişten açılmış, taslak, arşivsiz ve satın alma siparişi ya da stok bağı olmayan emir dokunulmamıştır', () => {
    const e = { acilisKaynagi: 'siparis_onayi' as const, durum: 'taslak', arsiv: false, tedarikVar: false, stokVar: false, altVar: false };
    assert.equal(dokunulmamisMi(e), true);
    for (const d of [{ acilisKaynagi: null }, { durum: 'planli' }, { arsiv: true }, { tedarikVar: true }, { stokVar: true }, { altVar: true }]) {
      assert.equal(dokunulmamisMi({ ...e, ...d }), false, JSON.stringify(d));
    }
  });

  test('5819: bitmiş, iptal ve arşivdeki emir kapanış listesinde yoktur; taslak emrin kalma nedeni en somut bağdan söylenir', () => {
    assert.deepEqual([['taslak', false], ['planli', false], ['basladi', false], ['bitti', false], ['iptal', false], ['taslak', true]]
      .map(([durum, arsiv]) => kapanistaAcikMi({ durum: durum as string, arsiv: arsiv as boolean })), [true, true, true, false, false, false]);
    const e = { acilisKaynagi: 'siparis_onayi' as const, durum: 'taslak', arsiv: false, tedarikVar: false, stokVar: false, altVar: false, istasyonVar: false };
    assert.deepEqual([{ acilisKaynagi: null }, { tedarikVar: true }, { tedarikVar: true, istasyonVar: true }, { istasyonVar: true, stokVar: true }, { stokVar: true, altVar: true }, { durum: 'planli', altVar: true }]
      .map((d) => taslakKalmaNedeni({ ...e, ...d })), ['ayri', 'tedarik', 'istasyon', 'malzeme', 'parti', null]);
  });

  test('UE-SA-08 (4323 a): partisiz kalemin takvimi partiye taşınır; 2+ satır satır kadar parti (adet, termin, satır kimliği); tek satır ve partili eski kalem dağıtılmaz', () => {
    const takvim = [{ id: 31, adet: '30', termin: '2027-01-10' }, { id: 32, adet: '60.000', termin: '2027-01-20' }];
    const p = acilacakPartiler([
      { id: 1, sira: 1, malzemeNo: 10, miktar: '90', termin: '2027-01-20', partiler: [], teslimTakvimi: takvim },
      { id: 2, sira: 2, malzemeNo: 10, miktar: '90', termin: '2027-01-20', partiler: [{ id: 7, emirTuru: 'seri' as const, adet: '90' }], teslimTakvimi: takvim },
    ], '2027-02-01', () => true);
    assert.deepEqual(p.map((x) => [x.kalemId, x.teslim, x.takvim.length]), [[1, '2027-01-20', 2], [2, '2027-01-20', 0]]);
    assert.deepEqual(takvimDagitimi(p[0]!.takvim), { partiler: [{ takvimId: 31, adet: 30, termin: '2027-01-10' }, { takvimId: 32, adet: 60, termin: '2027-01-20' }] });
    assert.equal(takvimDagitimi(takvim.slice(0, 1)), null);
    assert.equal(takvimDagitimi([]), null);
  });

  test('UE-SA-08 (4323 a): tam sayı olmayan adet ya da dağıtım sınırını aşan satır sayısı dağıtılamaz; uyarı kalemi, nedeni ve yolu söyler', () => {
    assert.deepEqual(takvimDagitimi([{ id: 1, adet: '1.5', termin: '2027-01-10' }, { id: 2, adet: '1.5', termin: '2027-01-20' }]), { ihlal: TAKVIM_ADET_TAM_DEGIL });
    const cok = Array.from({ length: 21 }, (_, i) => ({ id: i + 1, adet: '1', termin: '2027-01-10' }));
    assert.deepEqual(takvimDagitimi(cok), { ihlal: TAKVIM_COK_SATIR });
    const yirmi = takvimDagitimi(cok.slice(0, 20));
    assert.equal(yirmi !== null && 'partiler' in yirmi ? yirmi.partiler.length : null, 20);
    assert.equal(takvimDagitimUyarisi(2, 'Emrin adımı yok; önce adım ekleyin.'), "Kalem 2: teslim takvimi partileri açılamadı (Emrin adımı yok; önce adım ekleyin); emri Bölme'den dağıtın.");
  });

  test('4371 madde 1: 2+ satırlı takvim dağıtılmadıysa ilk satır (en erken termin, eşitse önce girilen); bağlı, partili, tek satır, iptal, bitti, telafi ve rework\'te yok', () => {
    const takvim = [{ id: 41, adet: '60', termin: '2027-02-10' }, { id: 40, adet: '30', termin: '2027-01-10' }, { id: 39, adet: '10', termin: '2027-01-10' }];
    const e = { durum: 'taslak', emirTuru: 'seri', siparisTakvimId: null, altVar: false };
    assert.deepEqual(dagitilmamisTakvim(e, takvim), { ilkTermin: '2027-01-10', ilkAdet: 10, satirSayisi: 3 });
    assert.deepEqual(dagitilmamisTakvim({ ...e, durum: 'basladi' }, takvim.slice(0, 2)), { ilkTermin: '2027-01-10', ilkAdet: 30, satirSayisi: 2 });
    assert.equal(dagitilmamisTakvim(e, takvim.slice(0, 1)), null, 'tek satır');
    assert.equal(dagitilmamisTakvim(e, []), null, 'takvimsiz');
    for (const d of [{ siparisTakvimId: 40 }, { altVar: true }, { durum: 'iptal' }, { durum: 'bitti' }, { emirTuru: 'telafi' }, { emirTuru: 'rework' }]) {
      assert.equal(dagitilmamisTakvim({ ...e, ...d }, takvim), null, JSON.stringify(d));
    }
  });

  test('UE-SA-10 (4323 D3b): Bölme varsayılanı onaydaki dağıtımdır; bağlı satır, tek satır ve kesirli adette yok', () => {
    const takvim = [{ id: 31, adet: '30', termin: '2027-01-10' }, { id: 32, adet: '60', termin: '2027-01-20' }];
    assert.deepEqual(takvimVarsayilani(takvim, new Set()), [{ takvimId: 31, adet: 30, termin: '2027-01-10' }, { takvimId: 32, adet: 60, termin: '2027-01-20' }]);
    assert.deepEqual(takvimVarsayilani(takvim, new Set([32])), []);
    assert.deepEqual(takvimVarsayilani(takvim.slice(0, 1), new Set()), []);
    assert.deepEqual(takvimVarsayilani([{ id: 1, adet: '1.5', termin: '2027-01-10' }, { id: 2, adet: '1.5', termin: '2027-01-20' }], new Set()), []);
  });

  test('UE-SA-10 (4323 D3b): takvim bağı kalemin satırına, satırın adediyle, bir kez ve açık emre bağlı değilse; satırsız parti serbest', () => {
    const satirlar = new Map([[31, { adet: '30' }], [32, { adet: '60.000' }]]);
    const bos = new Set<number>();
    assert.equal(takvimBagiIhlali([{ adet: 30, takvimId: 31 }, { adet: 60, takvimId: 32 }], satirlar, bos), null);
    assert.equal(takvimBagiIhlali([{ adet: 30, takvimId: 31 }, { adet: 25 }, { adet: 35 }], satirlar, bos), null);
    assert.equal(takvimBagiIhlali([{ adet: 30, takvimId: 99 }, { adet: 60 }], satirlar, bos), TAKVIM_SATIRI_YABANCI);
    assert.equal(takvimBagiIhlali([{ adet: 30 }, { adet: 60, takvimId: 32 }], satirlar, new Set([32])), TAKVIM_SATIRI_BAGLI);
    assert.equal(takvimBagiIhlali([{ adet: 30, takvimId: 31 }, { adet: 30, takvimId: 31 }], satirlar, bos), TAKVIM_SATIRI_IKI_KEZ);
    assert.equal(takvimBagiIhlali([{ adet: 30 }, { adet: 59, takvimId: 32 }], satirlar, bos), takvimAdediFarkli(2));
  });

  test('UE-SA-04: rota bekleyen emir planlanmaz', () => {
    assert.equal(rotaBekliyorIhlali(true), ROTA_BEKLIYOR_PLANLANMAZ);
    assert.equal(rotaBekliyorIhlali(false), null);
  });

  test('UE-SA-05: çözülmüş emir aynı malzeme ve türdeki eksik partiye açılış sırasıyla bağlanır; eşsiz emir iptal, eşsiz parti yeni emir', () => {
    const eksik = [{ malzemeNo: 1, emirTuru: 'seri' as const, adet: 1, k: 'a' }, { malzemeNo: 1, emirTuru: 'fai' as const, adet: 1, k: 'b' }, { malzemeNo: 2, emirTuru: 'seri' as const, adet: 1, k: 'c' }];
    const r = yenidenEsle(eksik, [{ id: 9, malzemeNo: 1, emirTuru: 'seri', adet: 2 }, { id: 5, malzemeNo: 1, emirTuru: 'seri', adet: 2 }, { id: 6, malzemeNo: 3, emirTuru: 'seri', adet: 2 }]);
    assert.deepEqual(r.bagla.map((x) => [x.parti.k, x.emirId]), [['a', 5]]);
    assert.deepEqual(r.ac.map((x) => x.k), ['b', 'c']);
    assert.deepEqual(r.iptal, [6, 9]);
  });

  test('UE-SA-06: proje yazma ve emir açma (ya da rotadan emir) yoksa eksik işlem adıyla söylenir', () => {
    assert.deepEqual(eksikAcmaIslemleri(() => true), []);
    assert.deepEqual(eksikAcmaIslemleri(() => false), ['projeler.yaz', 'uretim-emirleri.emir-ac']);
    assert.deepEqual(eksikAcmaIslemleri((i) => i === 'projeler.yaz' || i === 'rota.emre-kopyala'), []);
    assert.match(yetkiEksikIletisi(['projeler.yaz']), /projeler\.yaz/);
  });
});

describe('UE-SA sipariş onayında proje ve emir (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let firmaId = 0;
  let sayac = 0;
  const cerezler = new Map<string, string>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;

  async function istek<T = unknown>(kisi: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(kisi) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function giris(kullaniciAdi: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerezler.set(kullaniciAdi, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }

  const malzeme = async (tur: 'mamul' | 'ticari_mal' = 'mamul', birim?: string): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ornsa-${sayac}`, tur, sayac, JSON.stringify({ id: `ornsa-${sayac}`, com: { ad: 'Deneme malzeme', ...(birim === undefined ? {} : { birim }) } }), yoneticiId]))!.no;
  };
  interface Kalem { malzemeNo: number; miktar: number; partiler?: { tur: string; adet: number }[]; karsilama?: string }
  const siparis = async (kalemler: Kalem[]): Promise<{ id: number; no: string; satirlar: number[] }> => {
    sayac += 1;
    const no = `ORN-${String(sayac).padStart(4, '0')}`;
    const id = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       VALUES ($1, 'taslak', $2, current_date, current_date + 30, 20, $3) RETURNING id`, [no, firmaId, yoneticiId]);
    const satirlar: number[] = [];
    for (const [i, k] of kalemler.entries()) {
      const satir = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, $2, $3, $4, 5, $5) RETURNING id',
        [id, i + 1, k.malzemeNo, k.miktar, k.karsilama ?? 'uret']);
      for (const [j, p] of (k.partiler ?? []).entries()) {
        await o().sahip.sorgu('INSERT INTO siparisler_siparis_satiri_parti (satir_id, sira, emir_turu, adet) VALUES ($1, $2, $3, $4)', [satir, j + 1, p.tur, p.adet]);
      }
      satirlar.push(satir);
    }
    return { id, no, satirlar };
  };
  const surum = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [id]))!.surum;
  const onayla = async (kisi: string, id: number, ek: Record<string, unknown> = {}) =>
    istek<Hata>(kisi, 'POST', `/siparisler/${id}/onayla`, { surum: await surum(id), ...ek });
  const geriAl = async (id: number) => istek<Hata>('yonetici', 'POST', `/siparisler/${id}/onay-geri-al`, { surum: await surum(id), neden: 'Deneme geri alma' });
  const iptal = async (id: number) => istek<Hata>('yonetici', 'POST', `/siparisler/${id}/iptal`, { surum: await surum(id), neden: 'Deneme iptal' });
  const acilis = (id: number, kisi = 'yonetici') => istek<SiparisAcilisiCevabi>(kisi, 'GET', `/uretim-emirleri/siparis-acilisi/${id}`);
  interface EmirSatiri { id: number; durum: string; satir: number | null; parti: number | null; bekliyor: boolean; kaynak: string | null; proje: number | null; tur: string; adet: number }
  const emirler = (satirlar: readonly number[], projeId: number | null = null) => o().sahip.sorgu<EmirSatiri>(
    `SELECT id, durum, siparis_satiri_id AS satir, siparis_parti_id AS parti, rota_bekliyor AS bekliyor, acilis_kaynagi AS kaynak, proje_id AS proje,
            emir_turu AS tur, adet FROM uretim_emri WHERE siparis_satiri_id = ANY($1::int[]) OR proje_id = $2 ORDER BY id`, [[...satirlar], projeId]);
  const projesi = async (siparisId: number) => o().sahip.tek<{ id: number; kod: string; ad: string }>('SELECT id, kod, ad FROM projeler_proje WHERE siparis_id = $1', [siparisId]);
  const siparisDurumu = async (id: number) => (await o().sahip.tek<{ durum: string }>('SELECT durum FROM siparisler_siparis WHERE id = $1', [id]))!.durum;

  before(async () => {
    ortam = await testVeritabaniKur('uretim_siparis_acilisi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    // Yalnız siparişi onaylayabilen kişi: proje ve emir açamaz (3272-1 b).
    const rol = await tek("INSERT INTO rol (kod, ad) VALUES ('gecici_onayci', 'Deneme onaycı') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'siparisler.oku'), ($1, 'siparisler.onayla')", [rol]);
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    await ortam.vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: 'Deneme onaycı', kullaniciAdi: 'onayci', parola: PAROLA });
      await rolAta(db, yoneticiId, k, rol);
      await rolAl(db, yoneticiId, k, yoneticiRolu!.id);
    });
    await giris('onayci');
    firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
  });
  after(async () => { await ortam?.kaldir(); });

  test('3272: onayda proje (sipariş no) ve her parti için taslak emir açılır; rotası olmayan "rota bekliyor"; ticari mal ve kesirli adet atlanır', async () => {
    const m = await malzeme();
    const m2 = await malzeme();
    const tic = await malzeme('ticari_mal');
    const s = await siparis([{ malzemeNo: m, miktar: 100, partiler: [{ tur: 'fai', adet: 10 }, { tur: 'seri', adet: 90 }] }, { malzemeNo: m2, miktar: 2.5 }, { malzemeNo: tic, miktar: 4 }]);
    const once = await acilis(s.id);
    assert.equal(once.durum, 200, JSON.stringify(once.govde));
    assert.deepEqual([once.govde.acik, once.govde.proje.id, once.govde.proje.kod, once.govde.eksikIslemler], [true, null, s.no, []]);
    assert.deepEqual(once.govde.satirlar.map((x) => [x.emirTuru, x.adet, x.rota, x.emir, x.atlama]), [
      ['fai', 10, null, null, null], ['seri', 90, null, null, null], ['seri', null, null, null, 'tam-sayi-degil'], ['seri', 4, null, null, 'uretilmez'],
    ]);
    const c = await onayla('yonetici', s.id);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const p = await projesi(s.id);
    assert.equal(p?.kod, s.no, '4525: tire korunur');
    assert.match(p?.ad ?? '', /Deneme Müşteri/);
    const e = await emirler(s.satirlar);
    assert.deepEqual(e.map((x) => [x.durum, x.satir, x.tur, Number(x.adet), x.bekliyor, x.kaynak, x.proje]), [
      ['taslak', s.satirlar[0], 'fai', 10, true, 'siparis_onayi', p?.id], ['taslak', s.satirlar[0], 'seri', 90, true, 'siparis_onayi', p?.id],
    ]);
    const sonra = await acilis(s.id);
    assert.deepEqual(sonra.govde.satirlar.slice(0, 2).map((x) => x.emir?.rotaBekliyor), [true, true]);
    assert.equal(sonra.govde.proje.id, p?.id);
    // Elle açılış ikinci kez açmaz.
    const tekrar = await istek<{ acilan: number; baglanan: number }>('yonetici', 'POST', `/uretim-emirleri/siparis-acilisi/${s.id}/ac`, {});
    assert.deepEqual([tekrar.durum, tekrar.govde.acilan, tekrar.govde.baglanan], [200, 0, 0]);
    assert.equal((await emirler(s.satirlar)).length, 2);
  });

  test('3429-3 F: onayda yalnız "uret" kalemi emir açar; stoktan ve satın alınan kalem atlanır ve nedeni açılışta görünür', async () => {
    const m = await malzeme();
    const s = await siparis([{ malzemeNo: m, miktar: 5 }, { malzemeNo: m, miktar: 3, karsilama: 'stok' }, { malzemeNo: m, miktar: 2, karsilama: 'satin-al' }]);
    const once = await acilis(s.id);
    assert.deepEqual(once.govde.satirlar.map((x) => [x.adet, x.atlama]), [[5, null], [3, 'stoktan'], [2, 'satin-alinir']]);
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    assert.deepEqual((await emirler(s.satirlar)).map((x) => [x.satir, Number(x.adet)]), [[s.satirlar[0], 5]]);
  });

  test('3429-3 F2: onayda "Stoktan" kalem depoya ayırma isteği açar (kablolama); onay geri alınınca ve iptalde kapanır', async () => {
    const m = await malzeme('ticari_mal', 'adet');
    const raf = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ((SELECT depo_id FROM stok_konum WHERE kod = 'KABUL'), $1, 'depo_zemini', 'Deneme zemini') RETURNING id", [`ORN-F2-${String(m)}`]))!.id;
    // Tablo sahibi bakiye-defter tetiğinden muaftır: stok hareketi yazılmadan bakiye konur (yalnız test).
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, 8, now())', [m, raf]);
    const istekler = async (id: number) => (await o().sahip.sorgu<{ satir: number; miktar: string; durum: string }>(
      "SELECT siparis_satiri_id AS satir, miktar::text AS miktar, durum FROM stok_ayirma_istegi WHERE kaynak = 'siparis' AND siparis_id = $1 ORDER BY id", [id]));
    const s = await siparis([{ malzemeNo: m, miktar: 3, karsilama: 'stok' }, { malzemeNo: m, miktar: 2, karsilama: 'satin-al' }]);
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    assert.deepEqual(await istekler(s.id), [{ satir: s.satirlar[0], miktar: '3.0000', durum: 'bekliyor' }]);
    assert.equal((await geriAl(s.id)).durum, 200);
    assert.deepEqual((await istekler(s.id)).map((r) => r.durum), ['iptal']);
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    assert.equal((await iptal(s.id)).durum, 200);
    assert.deepEqual((await istekler(s.id)).map((r) => r.durum), ['iptal', 'iptal']);

    // Test T1, T2: geri alınan siparişte miktar değişip yeniden onaylanınca yeni miktarla açılır; aynı kartın ikinci kalemi kalanı alır.
    const s2 = await siparis([{ malzemeNo: m, miktar: 2, karsilama: 'stok' }]);
    assert.equal((await onayla('yonetici', s2.id)).durum, 200);
    assert.equal((await geriAl(s2.id)).durum, 200);
    await o().sahip.sorgu('UPDATE siparisler_siparis_satiri SET miktar = 4 WHERE id = $1', [s2.satirlar[0]]);
    await o().sahip.sorgu("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 2, $2, 9, 1, 'stok')", [s2.id, m]);
    assert.equal((await onayla('yonetici', s2.id)).durum, 200);
    assert.deepEqual((await istekler(s2.id)).filter((r) => r.durum !== 'iptal').map((r) => r.miktar), ['4.0000', '4.0000'], 'eldeki 8: ilk kalem 4, ikinci kalan 4');
  });

  test('3272-2 a, Risk K3: rota bekleyen emir plana alınmaz (409, emir taslak kalır)', async () => {
    const s = await siparis([{ malzemeNo: await malzeme(), miktar: 3 }]);
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    const [e] = await emirler(s.satirlar);
    const sur = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e!.id]))!.surum;
    const c = await istek<Hata>('yonetici', 'POST', `/adimli-emirler/${e!.id}/plana-al`, { surum: sur });
    assert.deepEqual([c.durum, c.govde.mesaj], [409, ROTA_BEKLIYOR_PLANLANMAZ]);
    assert.equal((await emirler(s.satirlar))[0]?.durum, 'taslak');
  });

  test('3272-1 b: onaylayanda proje ve emir açma yetkisi yoksa onay reddedilir (403, ileti eksik işlemi söyler); sipariş taslak kalır, proje ve emir açılmaz', async () => {
    const s = await siparis([{ malzemeNo: await malzeme(), miktar: 3 }]);
    const pencere = await acilis(s.id, 'onayci');
    assert.deepEqual([pencere.durum, pencere.govde.eksikIslemler], [200, ['projeler.yaz', 'uretim-emirleri.emir-ac']]);
    const c = await onayla('onayci', s.id);
    assert.equal(c.durum, 403);
    assert.equal(c.govde.mesaj, yetkiEksikIletisi(['projeler.yaz', 'uretim-emirleri.emir-ac']));
    assert.equal(await siparisDurumu(s.id), 'taslak');
    assert.equal(await projesi(s.id), null);
    assert.deepEqual(await emirler(s.satirlar), []);
  });

  test('ayar kapalıyken onay açmaz (yetkisiz onay geçer); elle "Proje ve emirleri aç" onaylı siparişte açar, taslakta 409', async () => {
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.siparis-onayinda-ac', 'false', $1)", [yoneticiId]);
    try {
      const s = await siparis([{ malzemeNo: await malzeme(), miktar: 3 }]);
      assert.equal((await istek<Hata>('yonetici', 'POST', `/uretim-emirleri/siparis-acilisi/${s.id}/ac`, {})).durum, 409);
      assert.equal((await onayla('onayci', s.id)).durum, 200);
      assert.equal(await projesi(s.id), null);
      assert.equal((await acilis(s.id)).govde.acik, false);
      const c = await istek<{ projeId: number; acilan: number }>('yonetici', 'POST', `/uretim-emirleri/siparis-acilisi/${s.id}/ac`, { projeKodu: 'orn.elle_1' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal((await projesi(s.id))?.kod, 'ORN.ELLE_1');
      assert.equal(c.govde.acilan, 1);
    } finally {
      await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.siparis-onayinda-ac'");
    }
  });

  test('4370 madde 4: toplu açılışta kalemi aşan parti kalem başına uyarır, açılış durmaz; kalemi aşmayan açılış uyarısız', async () => {
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.siparis-onayinda-ac', 'false', $1)", [yoneticiId]);
    try {
      const s = await siparis([{ malzemeNo: await malzeme(), miktar: 10, partiler: [{ tur: 'fai', adet: 2 }, { tur: 'seri', adet: 8 }] }]);
      assert.equal((await onayla('onayci', s.id)).durum, 200);
      const ac = () => istek<{ acilan: number; uyarilar: string[] }>('yonetici', 'POST', `/uretim-emirleri/siparis-acilisi/${s.id}/ac`, {});
      const ilk = await ac();
      assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
      assert.deepEqual([ilk.govde.acilan, ilk.govde.uyarilar], [2, []]);
      // FAI emrinin adedi elle büyür, seri emri iptal olur: yeniden açılışta seri partisi (8) açık 6'nın üstüne açılır, 14 > 10.
      const [fai, seri] = (await emirler(s.satirlar)).sort((a, b) => a.adet - b.adet);
      await o().sahip.sorgu('UPDATE uretim_emri SET adet = 6 WHERE id = $1', [fai!.id]);
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [seri!.id]);
      const ikinci = await ac();
      assert.equal(ikinci.durum, 200, JSON.stringify(ikinci.govde));
      assert.equal(ikinci.govde.acilan, 1);
      assert.ok(ikinci.govde.uyarilar.includes('Kalem 1: Kalem 10, açık emirler 6; 4 adet fazla açılıyor.'), JSON.stringify(ikinci.govde.uyarilar));
    } finally {
      await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.siparis-onayinda-ac'");
    }
  });

  test('4370 madde 4: toplu açılışta çözülmüş taslak emre bağlanan parti kalemi aşarsa uyarır; açık rework emri kaleme sayılmaz, emirsiz rework partisi açılmaz', async () => {
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.siparis-onayinda-ac', 'false', $1)", [yoneticiId]);
    try {
      const ac = (id: number) => istek<{ acilan: number; baglanan: number; uyarilar: string[] }>('yonetici', 'POST', `/uretim-emirleri/siparis-acilisi/${id}/ac`, {});
      // Bağlama: iki seri parti (4 + 6) açılır, onay geri alınınca ikisi de çözülür; 6'lık emir 9 adetle kaleme elle geri bağlanır.
      // Yeniden açılışta 4'lük parti çözülmüş taslağa bağlanır (yeni emir açılmaz): açık 9 + 4 = 13 > 10.
      const s = await siparis([{ malzemeNo: await malzeme(), miktar: 10, partiler: [{ tur: 'seri', adet: 4 }, { tur: 'seri', adet: 6 }] }]);
      assert.equal((await onayla('onayci', s.id)).durum, 200);
      assert.deepEqual((await ac(s.id)).govde.uyarilar, []);
      const [dort, alti] = (await emirler(s.satirlar)).sort((a, b) => Number(a.adet) - Number(b.adet));
      assert.equal((await geriAl(s.id)).durum, 200);
      const p6 = (await o().sahip.tek<{ id: number }>('SELECT id FROM siparisler_siparis_satiri_parti WHERE satir_id = $1 AND adet = 6', [s.satirlar[0]]))!.id;
      await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2, siparis_parti_id = $3, adet = 9 WHERE id = $1', [alti!.id, s.satirlar[0], p6]);
      assert.equal((await onayla('onayci', s.id)).durum, 200);
      const bag = await ac(s.id);
      assert.equal(bag.durum, 200, JSON.stringify(bag.govde));
      assert.deepEqual([bag.govde.acilan, bag.govde.baglanan], [0, 1]);
      assert.equal((await emirler(s.satirlar)).find((e) => e.id === dort!.id)?.satir, s.satirlar[0]);
      assert.deepEqual(bag.govde.uyarilar, ['Kalem 1: Kalem 10, açık emirler 9; 3 adet fazla açılıyor.']);
      // Seri 10 açılır, rework partisi emirsiz geçer; açık rework emri kalemin adedine sayılmaz.
      const r = await siparis([{ malzemeNo: await malzeme(), miktar: 10, partiler: [{ tur: 'seri', adet: 10 }, { tur: 'rework', adet: 3 }] }]);
      assert.equal((await onayla('onayci', r.id)).durum, 200);
      const rw = await ac(r.id);
      assert.equal(rw.durum, 200, JSON.stringify(rw.govde));
      assert.deepEqual([rw.govde.acilan, rw.govde.uyarilar], [1, ['Kalem 1: 3 adet Rework partisi için emir açılmadı.']]);
      const seri = (await emirler(r.satirlar))[0]!;
      const pr = (await o().sahip.tek<{ id: number }>("SELECT id FROM siparisler_siparis_satiri_parti WHERE satir_id = $1 AND emir_turu = 'rework'", [r.satirlar[0]]))!.id;
      await o().sahip.sorgu("UPDATE uretim_emri SET emir_turu = 'rework', siparis_parti_id = $2, adet = 3 WHERE id = $1", [seri.id, pr]);
      const seriYeni = await ac(r.id);
      assert.deepEqual([seriYeni.durum, seriYeni.govde.acilan, seriYeni.govde.uyarilar], [200, 1, []]);
    } finally {
      await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.siparis-onayinda-ac'");
    }
  });

  test('5453: "Rework" çeşitli eski sipariş onaylanır, partisi emir açmadan geçer ve nedeni açılışta görünür', async () => {
    const s = await siparis([{ malzemeNo: await malzeme(), miktar: 20, partiler: [{ tur: 'seri', adet: 15 }, { tur: 'rework', adet: 5 }] }]);
    const atlamalar = async () => (await acilis(s.id)).govde.satirlar.map((x) => [x.emirTuru, x.adet, x.atlama, x.emir !== null]);
    assert.deepEqual(await atlamalar(), [['seri', 15, null, false], ['rework', 5, 'rework', false]]);
    const c = await onayla('yonetici', s.id);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual((await emirler(s.satirlar)).map((e) => [e.tur, e.adet]), [['seri', 15]]);
    assert.deepEqual(await atlamalar(), [['seri', 15, null, true], ['rework', 5, 'rework', false]]);
    // Yalnız "Rework" partisi eksikse açma yetkisi aranmaz, tekrar emir açılmaz.
    const tekrar = await istek<{ acilan: number; uyarilar: string[] }>('yonetici', 'POST', `/uretim-emirleri/siparis-acilisi/${s.id}/ac`, {});
    assert.deepEqual([tekrar.durum, tekrar.govde.acilan, tekrar.govde.uyarilar], [200, 0, ['Kalem 1: 5 adet Rework partisi için emir açılmadı.']]);
  });

  test('5453: seri emri plana alınmış, "Rework" emri iptal edilmiş sipariş yeniden onaylanır; dokunulmamış "Rework" emri partisine geri bağlanır', async () => {
    const eskiSiparis = async () => {
      const s = await siparis([{ malzemeNo: await malzeme(), miktar: 20, partiler: [{ tur: 'seri', adet: 15 }, { tur: 'numune', adet: 5 }] }]);
      assert.equal((await onayla('yonetici', s.id)).durum, 200);
      await o().sahip.sorgu("UPDATE siparisler_siparis_satiri_parti SET emir_turu = 'rework' WHERE satir_id = $1 AND emir_turu = 'numune'", [s.satirlar[0]]);
      await o().sahip.sorgu("UPDATE uretim_emri SET emir_turu = 'rework' WHERE siparis_satiri_id = $1 AND emir_turu = 'numune'", [s.satirlar[0]]);
      const l = await emirler(s.satirlar);
      return { ...s, seri: l.find((e) => e.tur === 'seri')!.id, rework: l.find((e) => e.tur === 'rework')!.id };
    };
    const a = await eskiSiparis();
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli', rota_bekliyor = false WHERE id = $1", [a.seri]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [a.rework]);
    assert.equal((await geriAl(a.id)).durum, 200);
    const c = await onayla('yonetici', a.id);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual((await emirler(a.satirlar)).map((e) => [e.id, e.durum]), [[a.seri, 'planli'], [a.rework, 'iptal']]);

    const b = await eskiSiparis();
    assert.equal((await geriAl(b.id)).durum, 200);
    assert.deepEqual((await acilis(b.id)).govde.satirlar.map((x) => x.atlama), [null, null], 'çözülmüş emir geri bağlanacak');
    assert.equal((await onayla('yonetici', b.id)).durum, 200);
    assert.deepEqual((await emirler(b.satirlar)).map((e) => [e.id, e.tur, e.durum]).sort(), [[b.seri, 'seri', 'taslak'], [b.rework, 'rework', 'taslak']].sort());

    // Partisi sonradan "Rework" olan numune emrinin karşılığı kalmaz: emir açılmaz, eski taslak iptal olur.
    const c2 = await siparis([{ malzemeNo: await malzeme(), miktar: 20, partiler: [{ tur: 'seri', adet: 15 }, { tur: 'numune', adet: 5 }] }]);
    assert.equal((await onayla('yonetici', c2.id)).durum, 200);
    const numune = (await emirler(c2.satirlar)).find((e) => e.tur === 'numune')!.id;
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli', rota_bekliyor = false WHERE siparis_satiri_id = $1 AND emir_turu = 'seri'", [c2.satirlar[0]]);
    assert.equal((await geriAl(c2.id)).durum, 200);
    await o().sahip.sorgu("UPDATE siparisler_siparis_satiri_parti SET emir_turu = 'rework' WHERE satir_id = $1 AND emir_turu = 'numune'", [c2.satirlar[0]]);
    assert.equal((await onayla('yonetici', c2.id)).durum, 200);
    assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [numune]))?.durum, 'iptal');
  });

  test('UE-SA-02 eşzamanlı: iki "Proje ve emirleri aç" aynı anda gelir; sipariş kilidiyle biri açar, öteki 0 açar, emir çiftlenmez', async () => {
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.siparis-onayinda-ac', 'false', $1)", [yoneticiId]);
    try {
      const s = await siparis([{ malzemeNo: await malzeme(), miktar: 2 }, { malzemeNo: await malzeme(), miktar: 4 }]);
      assert.equal((await onayla('onayci', s.id)).durum, 200);
      const yol = `/uretim-emirleri/siparis-acilisi/${s.id}/ac`;
      const [a, b] = await Promise.all([
        istek<{ acilan: number; baglanan: number }>('yonetici', 'POST', yol, {}),
        istek<{ acilan: number; baglanan: number }>('yonetici', 'POST', yol, {}),
      ]);
      assert.deepEqual([a.durum, b.durum], [200, 200], JSON.stringify([a.govde, b.govde]));
      assert.deepEqual([a.govde.acilan + a.govde.baglanan, b.govde.acilan + b.govde.baglanan].sort(), [0, 2]);
      assert.equal((await emirler(s.satirlar)).length, 2);
    } finally {
      await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.siparis-onayinda-ac'");
    }
  });

  test('UE-SA-01: onayda verilen proje no kullanılır; kullanılan ya da geçersiz numarada onay reddedilir ve sipariş taslak kalır', async () => {
    const a = await siparis([{ malzemeNo: await malzeme(), miktar: 1 }]);
    assert.equal((await onayla('yonetici', a.id, { projeKodu: 'ORN_OZEL' })).durum, 200);
    assert.equal((await projesi(a.id))?.kod, 'ORN_OZEL');
    const b = await siparis([{ malzemeNo: await malzeme(), miktar: 1 }]);
    const kullanilan = await onayla('yonetici', b.id, { projeKodu: 'ORN_OZEL' });
    assert.deepEqual([kullanilan.durum, kullanilan.govde.mesaj], [409, PROJE_KODU_KULLANILIYOR]);
    assert.equal((await onayla('yonetici', b.id, { projeKodu: 'ORN OZEL' })).durum, 400);
    assert.equal(await siparisDurumu(b.id), 'taslak');
  });

  test('4020 c: onayda seçilen var olan projeye sipariş eklenir; yeni proje açılmaz, emirler o projeye açılır; aday projeler aynı firmanın aktif projeleri', async () => {
    const a = await siparis([{ malzemeNo: await malzeme(), miktar: 1 }]);
    assert.equal((await onayla('yonetici', a.id)).durum, 200);
    const p = await projesi(a.id);
    const b = await siparis([{ malzemeNo: await malzeme(), miktar: 2 }]);
    const once = await acilis(b.id);
    assert.equal(once.govde.proje.id, null);
    assert.ok(once.govde.adayProjeler.some((x) => x.id === p?.id), JSON.stringify(once.govde.adayProjeler));
    const c = await onayla('yonetici', b.id, { projeId: p?.id });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await projesi(b.id), null, 'yeni proje açılmadı');
    assert.deepEqual(await o().sahip.sorgu('SELECT proje_id, ana FROM projeler_proje_siparis WHERE siparis_id = $1', [b.id]), [{ proje_id: p?.id, ana: false }]);
    assert.deepEqual((await emirler(b.satirlar)).map((x) => [x.satir, x.proje]), [[b.satirlar[0], p?.id]]);
    const sonra = await acilis(b.id);
    assert.deepEqual([sonra.govde.proje.id, sonra.govde.adayProjeler], [p?.id, []]);
  });

  test('3272-3 a: onay geri alınınca dokunulmamış emir kalemden çözülür, kalem değişebilir; yeniden onayda eşine bağlanır, yeni emir açılmaz, adet kaleme uyar', async () => {
    const m = await malzeme();
    const s = await siparis([{ malzemeNo: m, miktar: 5 }]);
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    const p = (await projesi(s.id))!;
    const [ilk] = await emirler(s.satirlar);
    assert.equal((await geriAl(s.id)).durum, 200);
    const cozuk = await emirler([], p.id);
    assert.deepEqual(cozuk.map((x) => [x.id, x.satir, x.durum]), [[ilk!.id, null, 'taslak']]);
    // Kalem düzenlemesi kalemleri yeniden yazar; emir artık kaleme bağlı değildir.
    await o().sahip.sorgu('DELETE FROM siparisler_siparis_satiri WHERE siparis_id = $1', [s.id]);
    const yeniSatir = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 7, 5) RETURNING id', [s.id, m]);
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    const sonra = await emirler([yeniSatir], p.id);
    assert.deepEqual(sonra.map((x) => [x.id, x.satir, Number(x.adet), x.durum]), [[ilk!.id, yeniSatir, 7, 'taslak']]);
  });

  test('3272-3 a: yeniden onayda eşi kalmayan çözülmüş emir iptal olur (silinmez); sipariş iptalinde dokunulmamış emir iptal olur ve iptali kilitlemez', async () => {
    const m = await malzeme();
    const s = await siparis([{ malzemeNo: m, miktar: 5 }]);
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    const p = (await projesi(s.id))!;
    const [ilk] = await emirler(s.satirlar);
    assert.equal((await geriAl(s.id)).durum, 200);
    await o().sahip.sorgu('DELETE FROM siparisler_siparis_satiri WHERE siparis_id = $1', [s.id]);
    const baska = await malzeme();
    const yeni = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 2, 5) RETURNING id', [s.id, baska]);
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    const hepsi = await emirler([yeni], p.id);
    assert.deepEqual(hepsi.map((x) => [x.id === ilk!.id, x.durum]), [[true, 'iptal'], [false, 'taslak']]);
    const ip = await iptal(s.id);
    assert.equal(ip.durum, 200, JSON.stringify(ip.govde));
    assert.deepEqual((await emirler([yeni], p.id)).map((x) => x.durum), ['iptal', 'iptal']);
    assert.ok(await projesi(s.id), 'proje kalır');
  });

  test('3272-2: dokunulmamış emirde malzeme talebi ya da tamamlanmış hazırlık uyarı olarak döner; geri alma ve iptal kilitlenmez', async () => {
    const s = await siparis([{ malzemeNo: await malzeme(), miktar: 3 }]);
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    const [e] = await emirler(s.satirlar);
    assert.deepEqual((await acilis(s.id)).govde.geriAlmaUyarilari, []);
    const t = randomUUID();
    await o().sahip.sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, iptal_nedeni, uretim_emri_id)
                           VALUES ($1, 2099, 93272, 'Deneme talep', $2, $2, 'onayda', '', $3)`, [t, yoneticiId, e!.id]);
    await o().sahip.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim) VALUES ($1, $2, 1, 'Deneme kalem', 10, 'adet')", [t, randomUUID()]);
    const yalnizTalep = (await acilis(s.id)).govde.geriAlmaUyarilari;
    assert.deepEqual(yalnizTalep.map((u) => [u.emirId, u.nedenler]), [[e!.id, ['talep']]]);
    const adim = async (sira: number, asama: string) => tek('INSERT INTO emir_adimi (emir_id, sira, ad, asama) VALUES ($1, $2, $3, $4) RETURNING id', [e!.id, sira, `Deneme ${asama}`, asama]);
    const olay = (id: number, o2: 'tamamla' | 'geri-al') => o().sahip.sorgu('INSERT INTO emir_adimi_olayi (adim_id, kisi_id, olay) VALUES ($1, $2, $3)', [id, yoneticiId, o2]);
    const nedenler = async () => (await acilis(s.id)).govde.geriAlmaUyarilari.map((u) => u.nedenler);
    const uretim = await adim(89, 'uretim');
    await olay(uretim, 'tamamla');
    assert.deepEqual(await nedenler(), [['talep']], 'tamamlanmış üretim adımı hazırlık sayılmaz');
    const hazirlik = await adim(90, 'hazirlik');
    await olay(hazirlik, 'tamamla');
    assert.deepEqual(await nedenler(), [['talep', 'hazirlik']]);
    await olay(hazirlik, 'geri-al');
    assert.deepEqual(await nedenler(), [['talep']], 'geri alınmış madde tamamlanmış sayılmaz');
    const onHazirlik = await adim(91, 'on_hazirlik');
    await olay(onHazirlik, 'tamamla');
    assert.deepEqual(await nedenler(), [['talep', 'hazirlik']], 'ön hazırlık maddesi de hazırlıktır');
    const ip = await iptal(s.id);
    assert.equal(ip.durum, 200, JSON.stringify(ip.govde));
    assert.deepEqual((await emirler(s.satirlar)).map((x) => x.durum), ['iptal']);
  });

  test('4282: partilere dağıtılmış (açık alt emirli) emir dokunulmuştur: sipariş iptalini kilitler, üst kayıt ve partisi açık kalır', async () => {
    const s = await siparis([{ malzemeNo: await malzeme(), miktar: 2 }, { malzemeNo: await malzeme(), miktar: 3 }]);
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    const [ust, parti] = await emirler(s.satirlar);
    // Dağıtımın sonucu (üst kayıt adedi 0, partisi bağlı) veriyle kurulur: siparişten açılan emir rota bekler, adımı yoktur.
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $1, bolunme_sira = 1 WHERE id = $2', [ust!.id, parti!.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_kayit = true, adet = 0 WHERE id = $1', [ust!.id]);
    const ip = await iptal(s.id);
    assert.equal(ip.durum, 409, JSON.stringify(ip.govde));
    assert.equal(await siparisDurumu(s.id), 'onayli');
    assert.deepEqual((await emirler(s.satirlar)).map((x) => x.durum), ['taslak', 'taslak']);
    // Parti kapanınca (alt emir açık değil) emir yeniden dokunulmamış sayılır.
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [parti!.id]);
    assert.equal((await iptal(s.id)).durum, 200);
  });

  test('3272-3 a, Risk K4: plana alınmış (dokunulmuş) emir sipariş iptalini kilitler', async () => {
    const s = await siparis([{ malzemeNo: await malzeme(), miktar: 2 }]);
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    const [e] = await emirler(s.satirlar);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli', rota_bekliyor = false WHERE id = $1", [e!.id]);
    const ip = await iptal(s.id);
    assert.equal(ip.durum, 409, JSON.stringify(ip.govde));
    assert.equal(await siparisDurumu(s.id), 'onayli');
  });

  // 5819: kapatmada başlamamış emirler.
  const kapat = async (id: number, kisi = 'yonetici', kutu: { emirleriIptalEt?: boolean } = { emirleriIptalEt: true }) =>
    istek<Hata & { iptalEdilenEmirler?: string[] }>(kisi, 'POST', `/siparisler/${id}/kapat`, { surum: await surum(id), neden: 'Deneme kalan istenmiyor', ...kutu });
  const konum = (istasyon: number | null) => (istasyon === null
    ? tek("SELECT id FROM stok_konum WHERE tur <> 'istasyon' ORDER BY id LIMIT 1")
    : tek("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [istasyon]));
  let istasyonKonumu: Promise<number> | undefined;
  const istasyonKonumuAc = () => (istasyonKonumu ??= (async () => {
    const merkez = await tek("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNKPN', 'Deneme merkezi') RETURNING id");
    return konum(await tek("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ORNKPN', 'Deneme İstasyonu', $1) RETURNING id", [merkez]));
  })());
  const yolaCikar = async (emirId: number): Promise<number> => {
    sayac += 1;
    return tek(`INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, uretim_emri_id)
                VALUES ($1, $1, $2, 1, $3, $4, $5, $6) RETURNING id`, [`ORN-5819-${String(sayac)}`, await malzeme(), await konum(null), await istasyonKonumuAc(), yoneticiId, emirId]);
  };
  const istasyondaTeslimAl = async (teslim: number): Promise<void> => {
    const h = await tek(`WITH f AS (INSERT INTO stok_hareket_fisi (tur) VALUES ('acilis') RETURNING id),
        h AS (INSERT INTO stok_hareketi (tur, malzeme_id, kaynak_konum_id, hedef_konum_id, miktar, kisi_id, uretim_emri_id, onayli_eksi, eksi_onay_kaynagi)
              SELECT 'transfer', malzeme_id, kaynak_konum_id, hedef_konum_id, miktar, $2, uretim_emri_id, true, 'kisi' FROM stok_teslim WHERE id = $1 RETURNING id)
      INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f RETURNING hareket_id AS id`, [teslim, yoneticiId]);
    await o().sahip.sorgu("UPDATE stok_teslim SET durum = 'teslim', alinan = 1, hareket_id = $2, kapatan_kisi_id = $3, kapanis = now() WHERE id = $1", [teslim, h, yoneticiId]);
  };
  const durumlari = async (satirlar: readonly number[]) => (await emirler(satirlar)).map((x) => x.durum);
  const kapanisi = async (id: number) => (await acilis(id)).govde.kapanis!;

  test('5819: sipariş kapanınca başlamamış emir iptal olur; planlı, elle açılmış, bölünmüş ve başlamış emir açık kalır, sipariş yine kapanır', async () => {
    const s = await siparis(await Promise.all(Array.from({ length: 7 }, async () => ({ malzemeNo: await malzeme(), miktar: 2 }))));
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    const e = await emirler(s.satirlar);
    const yaz = (i: number, sql: string) => o().sahip.sorgu(`UPDATE uretim_emri SET ${sql} WHERE id = $1`, [e[i]!.id]);
    await yaz(1, "durum = 'planli', rota_bekliyor = false");
    await yaz(2, 'acilis_kaynagi = NULL');
    await yaz(4, `ust_emir_id = ${String(e[3]!.id)}, bolunme_sira = 1`);
    await yaz(3, 'ust_kayit = true, adet = 0');
    await yaz(5, "durum = 'iptal', iptal = now()");
    await yaz(6, "durum = 'bitti', rota_bekliyor = false, bitis = now(), baslama = now(), saglam_adet = 2");
    const liste = await kapanisi(s.id);
    assert.deepEqual(liste.iptalOlacak.map((x) => [x.emirId, x.malzemeAdi, x.nedenler]), [[e[0]!.id, 'Deneme malzeme', []]]);
    assert.deepEqual(liste.acikKalacak.map((x) => [x.emirId, x.durum, x.neden]), [[e[1]!.id, 'planli', null], [e[2]!.id, 'taslak', 'ayri'], [e[3]!.id, 'taslak', 'parti']]);
    const gerekcesiz = await istek<Hata>('yonetici', 'POST', `/siparisler/${s.id}/kapat`, { surum: await surum(s.id), emirleriIptalEt: true });
    assert.ok(gerekcesiz.durum >= 400, JSON.stringify(gerekcesiz));
    const eski = await istek<Hata>('yonetici', 'POST', `/siparisler/${s.id}/kapat`, { surum: (await surum(s.id)) - 1, neden: 'Deneme', emirleriIptalEt: true });
    assert.equal(eski.durum, 409);
    assert.equal((await emirler(s.satirlar))[0]!.durum, 'taslak', 'reddedilen kapatma emre dokunmaz');
    const c = await kapat(s.id);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(c.govde.iptalEdilenEmirler, liste.iptalOlacak.map((x) => x.emirNo));
    assert.equal(await siparisDurumu(s.id), 'kapandi');
    assert.deepEqual(await durumlari(s.satirlar), ['iptal', 'planli', 'taslak', 'taslak', 'taslak', 'iptal', 'bitti']);
    assert.equal((await acilis(s.id)).govde.kapanis, undefined, 'kapanmış siparişte liste yoktur');
    for (const [i, x] of [[0, 'iptal'], [1, 'planli']] as const) {
      const sayfa = await istek<{ emir: { durum: string; bagliSiparis: unknown } }>('yonetici', 'GET', `/adimli-emirler/${e[i]!.id}`);
      assert.deepEqual([sayfa.govde.emir.durum, sayfa.govde.emir.bagliSiparis], [x, { no: s.no, durum: 'kapandi' }]);
    }
  });

  test('5819: kutu kaldırılırsa ya da hiç sorulmadıysa emir açık kalır, sipariş yine kapanır', async () => {
    for (const kutu of [{ emirleriIptalEt: false }, {}]) {
      const s = await siparis([{ malzemeNo: await malzeme(), miktar: 2 }]);
      assert.equal((await onayla('yonetici', s.id)).durum, 200);
      const c = await kapat(s.id, 'yonetici', kutu);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([c.govde.iptalEdilenEmirler, await siparisDurumu(s.id), await durumlari(s.satirlar)], [undefined, 'kapandi', ['taslak']]);
    }
  });

  test('5819: emri iptal etme yetkisi olmayan kapatabilir; hiç emri olmayan siparişte cevap sayı taşımaz', async () => {
    const s = await siparis([{ malzemeNo: await malzeme(), miktar: 2 }]);
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    assert.equal((await kapanisi(s.id)).iptalOlacak.length, 1);
    const c = await kapat(s.id, 'onayci');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.iptalEdilenEmirler?.length, await durumlari(s.satirlar)], [1, ['iptal']]);
    const emirsiz = await siparis([{ malzemeNo: await malzeme('ticari_mal'), miktar: 2 }]);
    assert.equal((await onayla('yonetici', emirsiz.id)).durum, 200);
    assert.deepEqual(await kapanisi(emirsiz.id), { iptalOlacak: [], acikKalacak: [] });
    assert.equal((await kapat(emirsiz.id)).govde.iptalEdilenEmirler, undefined);
  });

  test('5819: aynı projedeki öteki siparişin kalemli ve onayı geri alınmış emrine dokunulmaz', async () => {
    const a = await siparis([{ malzemeNo: await malzeme(), miktar: 1 }]);
    assert.equal((await onayla('yonetici', a.id)).durum, 200);
    const p = (await projesi(a.id))!;
    const [b, c] = [await siparis([{ malzemeNo: await malzeme(), miktar: 2 }]), await siparis([{ malzemeNo: await malzeme(), miktar: 3 }])];
    for (const x of [b, c]) assert.equal((await onayla('yonetici', x.id, { projeId: p.id })).durum, 200);
    assert.equal((await geriAl(a.id)).durum, 200);
    const once = await emirler([], p.id);
    assert.deepEqual(once.map((x) => x.satir), [null, b.satirlar[0], c.satirlar[0]]);
    assert.deepEqual((await kapanisi(b.id)).iptalOlacak.map((x) => x.emirId), [once[1]!.id]);
    assert.equal((await kapat(b.id)).durum, 200);
    assert.deepEqual((await emirler([], p.id)).map((x) => x.durum), ['taslak', 'iptal', 'taslak']);
  });

  // 5825: siparişler tek projede onaylanır; `emir` siparişin emirlerinin kimlikleridir.
  const ortakProje = async (kalemler: Kalem[][]) => {
    const l = [];
    let projeId: number | undefined;
    for (const k of kalemler) {
      const s = await siparis(k);
      await tamam(onayla('yonetici', s.id, projeId === undefined ? {} : { projeId }));
      projeId ??= (await projesi(s.id))!.id;
      l.push({ ...s, emir: (await emirler(s.satirlar)).map((x) => x.id) });
    }
    return { projeId: projeId!, l };
  };
  const tamam = async (r: Promise<{ durum: number; govde: unknown }>) => { const c = await r; assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
  const emirHalleri = (idler: readonly number[]) => o().sahip.sorgu<{ durum: string; satir: number | null; adet: number; sahip: number | null; proje: number | null }>(
    `SELECT durum, siparis_satiri_id AS satir, adet::float8 AS adet, cozulen_siparis_id AS sahip, proje_id AS proje FROM uretim_emri
      WHERE id = ANY($1::int[]) ORDER BY id`, [[...idler]]);
  const kisa = async (idler: readonly number[]) => (await emirHalleri(idler)).map((x) => [x.durum, x.satir, x.adet]);
  const emirSayisi = async (projeId: number) => (await emirler([], projeId)).length;
  // "Proje ve emirleri aç" yolu: ayar kapalıyken onaylanan sipariş elle açılır.
  const elleAc = async (id: number) => {
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.siparis-onayinda-ac', 'false', $1)", [yoneticiId]);
    await tamam(onayla('yonetici', id));
    await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.siparis-onayinda-ac'");
    return istek('yonetici', 'POST', `/uretim-emirleri/siparis-acilisi/${id}/ac`, {});
  };

  test('5825: ortak projede öteki siparişin iptali ve yeniden onayı, onayı geri alınmış siparişin emrine dokunmaz; o da kendi emrine döner', async () => {
    for (const ayni of [true, false]) {
      const m = await malzeme();
      const { projeId, l: [a, b, c] } = await ortakProje([[{ malzemeNo: m, miktar: 5 }], [{ malzemeNo: ayni ? m : await malzeme(), miktar: 9 }], [{ malzemeNo: m, miktar: 4 }]]);
      const hepsi = [a!.emir[0]!, b!.emir[0]!, c!.emir[0]!];
      for (const x of [a!, b!, c!]) await tamam(geriAl(x.id));
      assert.deepEqual((await emirHalleri(hepsi)).map((x) => [x.satir, x.sahip]), [[null, a!.id], [null, b!.id], [null, c!.id]]);
      await tamam(onayla('yonetici', b!.id));
      assert.deepEqual(await kisa(hepsi), [['taslak', null, 5], ['taslak', b!.satirlar[0], 9], ['taslak', null, 4]]);
      await tamam(iptal(c!.id));
      assert.deepEqual((await emirHalleri(hepsi)).map((x) => [x.durum, x.sahip]), [['taslak', a!.id], ['taslak', null], ['iptal', c!.id]]);
      await tamam(iptal(b!.id));
      await tamam(onayla('yonetici', a!.id));
      assert.deepEqual(await kisa(hepsi), [['taslak', a!.satirlar[0], 5], ['iptal', b!.satirlar[0], 9], ['iptal', null, 4]]);
      assert.equal(await emirSayisi(projeId), 3, 'yeni emir açılmaz');
      await tamam(geriAl(a!.id));
      assert.deepEqual((await emirHalleri(a!.emir)).map((x) => [x.satir, x.sahip]), [[null, a!.id]]);
      await tamam(elleAc(a!.id));
      assert.deepEqual((await emirHalleri(a!.emir)).map((x) => [x.satir, x.sahip]), [[a!.satirlar[0], null]]);
    }
  });

  test('5825: onay ve geri alma penceresi öteki siparişin bekleyen emrini göstermez', async () => {
    const m = await malzeme();
    const { l: [a, b] } = await ortakProje([[{ malzemeNo: m, miktar: 5 }], [{ malzemeNo: m, miktar: 9 }]]);
    const t = randomUUID();
    await o().sahip.sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, iptal_nedeni, uretim_emri_id)
                           VALUES ($1, 2099, 95825, 'Deneme talep', $2, $2, 'onayda', '', $3)`, [t, yoneticiId, a!.emir[0]]);
    await o().sahip.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim) VALUES ($1, $2, 1, 'Deneme kalem', 10, 'adet')", [t, randomUUID()]);
    await tamam(geriAl(a!.id));
    assert.deepEqual((await acilis(a!.id)).govde.geriAlmaUyarilari.map((u) => [u.emirId, u.nedenler]), [[a!.emir[0], ['talep']]]);
    assert.deepEqual((await acilis(b!.id)).govde.geriAlmaUyarilari, []);
    await tamam(geriAl(b!.id));
    assert.deepEqual((await acilis(b!.id)).govde.geriAlmaUyarilari, []);
  });

  test('5825: geldiği sipariş yazılmamış eski emir yalnız projenin tek siparişi olunca onun sayılır; başka sipariş varsa dokunulmaz', async () => {
    const unut = (idler: readonly number[]) => o().sahip.sorgu('UPDATE uretim_emri SET cozulen_siparis_id = NULL WHERE id = ANY($1::int[])', [[...idler]]);
    const m = await malzeme();
    const { l: [t] } = await ortakProje([[{ malzemeNo: m, miktar: 5 }]]);
    await tamam(geriAl(t!.id));
    await unut(t!.emir);
    await tamam(onayla('yonetici', t!.id));
    assert.deepEqual(await kisa(t!.emir), [['taslak', t!.satirlar[0], 5]]);

    for (const once of ['iptal', 'onay'] as const) {
      const { projeId, l: [a, b] } = await ortakProje([[{ malzemeNo: m, miktar: 5 }], [{ malzemeNo: m, miktar: 9 }]]);
      const eski = [a!.emir[0]!, b!.emir[0]!];
      for (const x of [a!, b!]) await tamam(geriAl(x.id));
      await unut(eski);
      await tamam(once === 'iptal' ? iptal(a!.id) : onayla('yonetici', a!.id));
      await tamam(onayla('yonetici', b!.id));
      assert.deepEqual(await kisa(eski), [['taslak', null, 5], ['taslak', null, 9]], once);
      assert.equal(await emirSayisi(projeId), once === 'iptal' ? 3 : 4, 'eksik partiye yeni emir');
    }
  });

  test('5825: beklerken partisi açılan emir eşi kalmayınca iptal olmaz, onay uyarır; beklerken plana alınan emir eşleşmeye girmez', async () => {
    const s = await siparis([{ malzemeNo: await malzeme(), miktar: 5 }, { malzemeNo: await malzeme(), miktar: 6 }]);
    const parti = await siparis([{ malzemeNo: await malzeme(), miktar: 1 }]);
    for (const x of [s, parti]) await tamam(onayla('yonetici', x.id));
    const [bolunen, sade] = (await emirler(s.satirlar)).map((x) => x.id);
    await tamam(geriAl(s.id));
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $1, bolunme_sira = 1 WHERE siparis_satiri_id = $2', [bolunen, parti.satirlar[0]]);
    await o().sahip.sorgu('DELETE FROM siparisler_siparis_satiri WHERE siparis_id = $1', [s.id]);
    const yeni = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 2, 5) RETURNING id', [s.id, await malzeme()]);
    const r = await istek<{ acilisUyarilari?: string[] }>('yonetici', 'POST', `/siparisler/${s.id}/onayla`, { surum: await surum(s.id) });
    const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [bolunen]))!.no;
    assert.deepEqual([r.durum, r.govde.acilisUyarilari], [200, [essizKalanUyarisi(no)]]);
    assert.deepEqual((await emirHalleri([bolunen!, sade!])).map((x) => [x.durum, x.sahip]), [['taslak', s.id], ['iptal', s.id]]);
    const [acilan] = await emirler([yeni]);
    await tamam(geriAl(s.id));
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli', rota_bekliyor = false WHERE id = $1", [acilan!.id]);
    await tamam(onayla('yonetici', s.id));
    assert.deepEqual(await kisa([acilan!.id]), [['planli', null, 2]]);
    assert.equal((await emirler([yeni])).length, 1, 'partiye yeni emir açılır');
    await tamam(geriAl(s.id));
    await o().sahip.sorgu('UPDATE siparisler_siparis_satiri SET malzeme_no = $2 WHERE id = $1', [yeni, await malzeme('ticari_mal')]);
    const bos = await istek<{ acilisUyarilari?: string[] }>('yonetici', 'POST', `/siparisler/${s.id}/onayla`, { surum: await surum(s.id) });
    assert.deepEqual([bos.durum, bos.govde.acilisUyarilari], [200, [essizKalanUyarisi(no)]], 'açılacak emir yokken de uyarır');
  });

  test('5825: emir beklerken siparişin projesi değişirse emir yine bulunur ve yeni projeye geçer', async () => {
    const m = await malzeme();
    const { projeId, l: [, b] } = await ortakProje([[{ malzemeNo: m, miktar: 5 }], [{ malzemeNo: m, miktar: 9 }]]);
    await tamam(geriAl(b!.id));
    await o().sahip.sorgu('DELETE FROM projeler_proje_siparis WHERE siparis_id = $1', [b!.id]);
    await tamam(onayla('yonetici', b!.id));
    const [e] = await emirHalleri(b!.emir);
    const yeniProje = (await projesi(b!.id))!.id;
    assert.notEqual(yeniProje, projeId);
    assert.deepEqual([e!.satir, e!.adet, e!.proje], [b!.satirlar[0], 9, yeniProje]);
    assert.equal(await emirSayisi(yeniProje), 1);
  });

  // 5827: proje okuması yalnız operasyonu olan emri görür; her emre bir operasyon yazılır.
  const operasyonlu = async (idler: readonly number[]) => {
    await istasyonKonumuAc();
    await o().sahip.sorgu(`INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id)
      SELECT id, 1, 10, (SELECT min(id) FROM istasyonlar_operasyon_tipi), 'OP10', (SELECT min(id) FROM istasyon) FROM unnest($1::int[]) id`, [[...idler]]);
  };
  const PLANLI = "durum = 'planli', rota_bekliyor = false";
  const KALEMSIZ = `${PLANLI}, siparis_satiri_id = NULL, siparis_parti_id = NULL, teslim_bagli = false, acilis_kaynagi = NULL`;
  type Taraf = { id: number; emir: number[] };
  const emreYaz = (id: number, sql: string) => o().sahip.sorgu(`UPDATE uretim_emri SET ${sql} WHERE id = $1`, [id]);
  const altParcaYap = (x: Taraf) => emreYaz(x.emir[1]!, `${KALEMSIZ}, besledigi_emir_id = ${String(x.emir[0])}, besledigi_dugum = '0.1'`);
  const ikiSiparis = async (): Promise<[Taraf, Taraf]> => {
    const [m, n] = [await malzeme(), await malzeme()];
    const { l: [a, b] } = await ortakProje([[{ malzemeNo: m, miktar: 5 }, { malzemeNo: n, miktar: 5 }], [{ malzemeNo: m, miktar: 9 }, { malzemeNo: n, miktar: 9 }]]);
    await operasyonlu([...a!.emir, ...b!.emir]);
    return [a!, b!];
  };
  const emirNosu = async (id: number) => (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;

  test('5827: ortak projede başka siparişin emri, alt parçası, partisi ve telafisi iptali durdurmaz ve değişmez', async () => {
    const haller: Record<string, (a: Taraf) => Promise<unknown>> = {
      planli: (a) => emreYaz(a.emir[0]!, PLANLI),
      'onayı geri alınmış, plana alınmış': async (a) => { await tamam(geriAl(a.id)); await emreYaz(a.emir[0]!, PLANLI); },
      'alt parça': altParcaYap,
      'onayı geri alınmış emrin alt parçası': async (a) => { await altParcaYap(a); await tamam(geriAl(a.id)); },
      'onayı geri alınmış emrin sonradan açılan partisi': async (a) => {
        await tamam(geriAl(a.id));
        await emreYaz(a.emir[1]!, `${KALEMSIZ}, cozulen_siparis_id = NULL, ust_emir_id = ${String(a.emir[0])}, bolunme_sira = 1`);
      },
      telafi: (a) => emreYaz(a.emir[1]!, `${KALEMSIZ}, emir_turu = 'telafi', telafi_kaynak_emir_id = ${String(a.emir[0])}`),
      'kapanmış siparişin açık kalan emri': async (a) => { await emreYaz(a.emir[0]!, PLANLI); await tamam(kapat(a.id)); },
    };
    for (const [ad, yap] of Object.entries(haller)) {
      const [a, b] = await ikiSiparis();
      await yap(a);
      const once = await emirHalleri(a.emir);
      const c = await iptal(b.id);
      assert.equal(c.durum, 200, `${ad}: ${JSON.stringify(c.govde)}`);
      assert.deepEqual([(await emirHalleri(b.emir)).map((x) => x.durum), await emirHalleri(a.emir)], [['iptal', 'iptal'], once], ad);
    }
  });

  test('5827: siparişin kendi işi ve siparişi bilinmeyen emir iptali yine durdurur; iletide yalnız kendi emri yazar', async () => {
    const haller: Record<string, (b: Taraf) => Promise<unknown>> = {
      planli: (b) => emreYaz(b.emir[1]!, PLANLI),
      'alt parça': altParcaYap,
      parti: (b) => emreYaz(b.emir[1]!, `${KALEMSIZ}, ust_emir_id = ${String(b.emir[0])}, bolunme_sira = 1`),
      'siparişi bilinmeyen': (b) => emreYaz(b.emir[1]!, KALEMSIZ),
    };
    for (const [ad, yap] of Object.entries(haller)) {
      const [a, b] = await ikiSiparis();
      await emreYaz(a.emir[0]!, PLANLI);
      await yap(b);
      const c = await iptal(b.id);
      assert.equal(c.durum, 409, ad);
      assert.deepEqual([c.govde.mesaj.includes(await emirNosu(b.emir[1]!)), c.govde.mesaj.includes(await emirNosu(a.emir[0]!))], [true, false], c.govde.mesaj);
      assert.equal(await siparisDurumu(b.id), 'onayli');
    }
    const [a, b] = await ikiSiparis();
    await emreYaz(a.emir[0]!, PLANLI);
    assert.equal((await iptal(a.id)).durum, 409, 'kendi planlı emri');
    await o().sahip.sorgu("UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = '0.1' WHERE id = $1", [b.emir[1], b.emir[0]]);
    await emreYaz(b.emir[1]!, `${KALEMSIZ}, emir_turu = 'telafi', telafi_kaynak_emir_id = ${String(a.emir[1])}`);
    assert.equal((await iptal(b.id)).durum, 409, 'yollarından biri bu siparişe çıkan emir');
  });

  test('5819: malzemesi yolda ya da istasyonda olan emir kapatmada açık kalır ve sipariş iptalini kilitler; reddedilen teslim sayılmaz', async () => {
    const s = await siparis([{ malzemeNo: await malzeme(), miktar: 1 }, { malzemeNo: await malzeme(), miktar: 2 }, { malzemeNo: await malzeme(), miktar: 3 }]);
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    const [yolda, istasyonda, reddedilen] = await emirler(s.satirlar);
    await yolaCikar(yolda!.id);
    await istasyondaTeslimAl(await yolaCikar(istasyonda!.id));
    await o().sahip.sorgu("UPDATE stok_teslim SET durum = 'red', red_nedeni = 'Deneme', kapatan_kisi_id = $2, kapanis = now() WHERE id = $1", [await yolaCikar(reddedilen!.id), yoneticiId]);
    const liste = await kapanisi(s.id);
    assert.deepEqual(liste.iptalOlacak.map((x) => x.emirId), [reddedilen!.id]);
    assert.deepEqual(liste.acikKalacak.map((x) => [x.emirId, x.neden]), [[yolda!.id, 'istasyon'], [istasyonda!.id, 'istasyon']]);
    const ip = await iptal(s.id);
    assert.equal(ip.durum, 409, JSON.stringify(ip.govde));
    assert.deepEqual(await durumlari(s.satirlar), ['taslak', 'taslak', 'taslak']);
    assert.equal((await kapat(s.id)).durum, 200);
    assert.deepEqual(await durumlari(s.satirlar), ['taslak', 'taslak', 'iptal']);
  });

  test('5819: iptal olan emrin malzeme talebi açık kalır ve listede yazar; emir iptali hata verirse sipariş de kapanmaz', async () => {
    const s = await siparis([{ malzemeNo: await malzeme(), miktar: 3 }]);
    assert.equal((await onayla('yonetici', s.id)).durum, 200);
    const [e] = await emirler(s.satirlar);
    const t = randomUUID();
    await o().sahip.sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, iptal_nedeni, uretim_emri_id)
                           VALUES ($1, 2099, 95819, 'Deneme talep', $2, $2, 'onayda', '', $3)`, [t, yoneticiId, e!.id]);
    await o().sahip.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim) VALUES ($1, $2, 1, 'Deneme kalem', 10, 'adet')", [t, randomUUID()]);
    assert.deepEqual((await kapanisi(s.id)).iptalOlacak.map((x) => x.nedenler), [['talep']]);
    await o().sahip.sorgu(`CREATE FUNCTION deneme_iptal_durdur() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'deneme'; END $$`);
    await o().sahip.sorgu("CREATE TRIGGER deneme_iptal_durdur BEFORE UPDATE ON uretim_emri FOR EACH ROW WHEN (NEW.durum = 'iptal') EXECUTE FUNCTION deneme_iptal_durdur()");
    assert.equal((await kapat(s.id)).durum, 500);
    assert.deepEqual([await siparisDurumu(s.id), await durumlari(s.satirlar)], ['onayli', ['taslak']]);
    await o().sahip.sorgu('DROP TRIGGER deneme_iptal_durdur ON uretim_emri');
    await o().sahip.sorgu('DROP FUNCTION deneme_iptal_durdur()');
    assert.equal((await kapat(s.id)).durum, 200);
    assert.deepEqual([await durumlari(s.satirlar), (await o().sahip.tek<{ durum: string }>('SELECT durum FROM satin_alma_talep WHERE id = $1', [t]))!.durum], [['iptal'], 'onayda']);
  });
});
