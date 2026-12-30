import assert from 'node:assert/strict';
import { before } from 'node:test';
import type { AdimGirdisi, EmreUygulaCevabi, KomutCevabi, RevizyonAyrintisi, YeniRotaCevabi } from '#paylasilan/sozlesme/rota.ts';
import { siparisAltParcaOrtami, type Bilesen } from './siparis-alt-parca-ortak.test.ts';

// 5693: katmanli-yenile*.test.ts dosyalarının ortak kurulumu. Rota gerçek uçlarla değişir (taslak, onay, yürürlük). Kendi testi yoktur; veriler uydurmadır.
export interface Adim { id: number; op: number; dugum: string; malzeme: number; kaynakOp: number; operasyon: number | null; sure: number; carpan: number; oncul: number[] }

export function katmanliYenileOrtami(ad: string) {
  const o = siparisAltParcaOrtami(ad);
  const { c, tamam, istek } = o;
  const sahip = () => o.o().sahip;
  let proje = 0;
  before(async () => { proje = await o.tek("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN-PRJ', 'Deneme proje', $1) RETURNING id", [o.yoneticiId()]); });

  const yururlukteki = async (urun: number): Promise<number> => (await sahip().tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND durum = 'yururlukte' ORDER BY id LIMIT 1", [urun]))!.id;
  const govdeye = (a: RevizyonAyrintisi['adimlar'][number]): AdimGirdisi => ({
    opNo: a.opNo, operasyonTipiId: a.operasyonTipi.id, ad: a.ad, kaynak: a.kaynak === null ? null : a.kaynak.id === null ? { tur: 'fason', id: null } : { tur: a.kaynak.tur, id: a.kaynak.id },
    ayarSuresiDk: a.ayarSuresiDk === null ? null : Number(a.ayarSuresiDk), birimSureDk: a.birimSureDk === null ? null : Number(a.birimSureDk),
    bagimlilik: a.bagimlilik, devirAdedi: a.devirAdedi, firePayiYuzde: Number(a.firePayiYuzde), makineKullanimi: a.makineKullanimi, enKucukParca: a.enKucukParca, yenidenAyar: a.yenidenAyar,
    adaylar: a.adaylar.map((x) => ({ kaynak: { tur: x.kaynak.tur, id: x.kaynak.id }, ayarSuresiDk: x.ayarSuresiDk === null ? null : Number(x.ayarSuresiDk), birimSureDk: x.birimSureDk === null ? null : Number(x.birimSureDk) })),
    bilesenler: a.bilesenler.map((b) => ({ malzemeId: b.malzeme.id, miktar: Number(b.miktar), fireYuzde: Number(b.fireYuzde) })),
    yanUrunler: a.yanUrunler.map((y) => ({ malzemeId: y.malzeme.id, miktar: Number(y.miktar) })), ...(a.terminGun == null ? {} : { terminGun: a.terminGun }),
  });
  const yeniAdim = (ek: Partial<AdimGirdisi> = {}): AdimGirdisi => ({ ...o.adim(), bilesenler: [], ...ek });
  // Yürürlükteki revizyonun kopyasını değiştirip yürürlüğe alır.
  async function degistir(urun: number, kur: (eski: AdimGirdisi[]) => AdimGirdisi[]): Promise<number> {
    const { id } = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/urunler/${String(urun)}/taslak-ac`, { kaynak: { tur: 'revizyon', revizyonId: await yururlukteki(urun) } });
    const a = await tamam<RevizyonAyrintisi>(c.yazan, 'GET', `/rota/revizyonlar/${String(id)}`);
    const k = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${String(id)}/kaydet`, { surum: a.revizyon.surum, aciklama: null, adimlar: kur(a.adimlar.map(govdeye)) });
    await o.yururlugeAl(id, k.surum);
    return id;
  }
  const sureEkle = (dk: number) => (l: AdimGirdisi[]) => l.map((x) => ({ ...x, birimSureDk: Number(x.birimSureDk) + dk }));
  // Üç kat: M (adım 1: A x1, adım 2: B x2); A (adım 1: C x2, adım 2); B üç adım; C iki adım. Yapraklar hammadde alır.
  async function ucKat(): Promise<{ m: number; a: number; b: number; k: number }> {
    const [k, b] = [await o.parca(2, 'yarimamul'), await o.parca(3, 'yarimamul')];
    const a = await o.urunAc([[[k, 2]], []], 'yarimamul');
    return { m: await o.urunAc([[[a, 1]], [[b, 2]]]), a, b, k };
  }
  const urunAc = (adimlar: readonly (readonly Bilesen[])[], tur: 'mamul' | 'yarimamul' = 'mamul') => o.urunAc(adimlar, tur);
  const ac = (urun: number, adet = 10) => o.elleAc(urun, adet, proje);
  const pencere = (emir: number, cerez = c.yazan) => tamam<YeniRotaCevabi>(cerez, 'GET', `/rota/emirler/${String(emir)}/yeni-rota`);
  const uygulaYanit = (emir: number, govde: Record<string, unknown> = {}, cerez = c.yazan) => istek(cerez, 'POST', `/rota/emirler/${String(emir)}/yururlukteki-rotayi-uygula`, govde);
  async function uygula(emir: number): Promise<string[]> {
    const p = await pencere(emir);
    assert.deepEqual([p.hal, p.neden], ['uygulanabilir', null]);
    const r = await uygulaYanit(emir, { surum: p.surum, ozet: p.ozet });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual([(await pencere(emir)).hal, (await pencere(emir)).parcalar], ['guncel', []], 'ikinci kez bakınca güncel');
    const { degisenler, uyari } = r.json<EmreUygulaCevabi>();
    return [...degisenler, ...(uyari == null ? [] : [uyari])];
  }
  const adimlar = (emir: number) => sahip().sorgu<Adim>(
    `SELECT i.id, i.op_no AS op, i.dugum, i.dugum_malzeme_id AS malzeme, i.kaynak_op_no AS "kaynakOp", i.operasyon_id AS operasyon, i.birim_sure_dk::float8 AS sure, i.birim_carpani::float8 AS carpan,
            coalesce((SELECT array_agg(p.op_no ORDER BY p.op_no) FROM uretim_emirleri_is_emri_onculu x JOIN uretim_emirleri_is_emri p ON p.id = x.oncul_is_emri_id WHERE x.is_emri_id = i.id), '{}') AS oncul
       FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 ORDER BY i.sira`, [emir]);
  const emri = async (emir: number) => (await sahip().tek<{ surum: number; patlatma: number; rev: number; no: string }>('SELECT surum, patlatma_id AS patlatma, kaynak_rota_revizyonu_id AS rev, emir_no AS no FROM uretim_emri WHERE id = $1', [emir]))!;
  const komut = async (emir: number, yol: string, govde: Record<string, unknown>) => tamam(c.yazan, 'POST', `/adimli-emirler/${String(emir)}/${yol}`, { ...govde, surum: (await emri(emir)).surum });
  // Emrin ve iş emrine bağlı bütün tabloların içeriği; kimlik, OP numarası ve zaman yerine düğüm ve rotadaki numara.
  async function icerik(emir: number): Promise<Record<string, unknown>> {
    const tablolar = await sahip().sorgu<{ tablo: string; sutun: string }>(
      `SELECT c.conrelid::regclass::text AS tablo, a.attname AS sutun FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f' AND c.confrelid = 'uretim_emirleri_is_emri'::regclass AND cardinality(c.conkey) = 1 AND a.attname = 'is_emri_id' ORDER BY 1`);
    const l = await sahip().sorgu<{ id: number; ad: string }>("SELECT id, dugum || '|' || kaynak_op_no || '|' || tur AS ad FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1", [emir]);
    const adi = new Map(l.map((x) => [x.id, x.ad]));
    const temiz = (x: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(x).flatMap(([k, v]) => {
      if (['id', 'is_emri_id', 'uretim_emri_id', 'surum', 'op_no', 'op_ref', 'no', 'kopyalanma'].includes(k) || /^(olus|guncelle|.*_zamani$|.*_tarihi$)/.test(k)) return [];
      return [[k, k.endsWith('is_emri_id') && typeof v === 'number' ? adi.get(v) ?? v : v]];
    }));
    const y: Record<string, unknown> = { is_emri: Object.fromEntries((await sahip().sorgu<{ id: number; s: Record<string, unknown> }>('SELECT id, to_jsonb(i) AS s FROM uretim_emirleri_is_emri i WHERE uretim_emri_id = $1', [emir])).map((x) => [adi.get(x.id)!, temiz(x.s)])) };
    for (const { tablo } of tablolar) {
      const s = await sahip().sorgu<{ id: number; s: Record<string, unknown> }>(`SELECT is_emri_id AS id, to_jsonb(t) AS s FROM ${tablo} t WHERE is_emri_id = ANY($1::int[])`, [l.map((x) => x.id)]);
      if (s.length > 0) y[tablo] = s.map((x) => `${adi.get(x.id)!} ${JSON.stringify(temiz(x.s))}`).sort();
    }
    return y;
  }
  // Reddedilen denemede emrin ve adımlarının hiçbir satırı değişmez; pencere ve yazma aynı nedeni söyler.
  async function reddedilir(emir: number, neden: RegExp): Promise<void> {
    const tam = async () => [await sahip().sorgu('SELECT to_jsonb(e) AS s FROM uretim_emri e WHERE id = $1', [emir]), await sahip().sorgu('SELECT to_jsonb(i) AS s FROM uretim_emirleri_is_emri i WHERE uretim_emri_id = $1 ORDER BY id', [emir]), await sahip().tek('SELECT count(*)::int AS n FROM rota_patlatma')];
    const once = await tam();
    const p = await pencere(emir);
    assert.equal(p.hal, 'engelli', JSON.stringify(p));
    assert.match(p.neden ?? '', neden);
    assert.doesNotMatch(p.neden ?? '', /\(\d{4}|\b0\.\d/, 'kart numarası ve düğüm yolu geçmez');
    const r = await uygulaYanit(emir);
    assert.ok(r.statusCode === 409 || r.statusCode === 400, r.body);
    assert.ok(r.body.includes(JSON.stringify(p.neden).slice(1, -1)), `${r.body} | ${String(p.neden)}`);
    assert.deepEqual(await tam(), once);
  }
  return { ...o, sahip, proje: () => proje, yururlukteki, yeniAdim, degistir, sureEkle, ucKat, urunAc, ac, pencere, uygulaYanit, uygula, adimlar, emri, komut, icerik, reddedilir };
}
