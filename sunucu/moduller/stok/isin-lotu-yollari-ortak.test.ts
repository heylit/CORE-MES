import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { BaskaIsOnayi, BaskaIsPayi, MalzemeIstegiCevabi, SepetCevabi, SepetTeslimEtCevabi, ToplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import type { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { kendiLotuYollari } from './kendi-lotu-ortak.test.ts';

// 5594: bir işin depodaki lotunu başka işe veren bütün yollar (kapali-isin-lotu.test.ts, acik-isin-lotu.test.ts). Veriler uydurmadır.
export type Mesajli<T> = T & { mesaj?: string };
export const YOLLAR = ['teslim', 'kart', 'istek', 'istek-kart', 'araba', 'araba-kart', 'kisi', 'okut', 'liste', 'karta-donustur'] as const;
export type Yol = typeof YOLLAR[number];
// soru: başka işin malzemesi sorulduysa işler. onayla: aynı gönderim, aynı kimlikle, verilen onayla yinelenir.
export interface Verilis { durum: number; mesaj: string; soru: BaskaIsPayi[] | null; onayla: (onay?: BaskaIsOnayi) => Promise<Verilis> }
export const onayi = (v: Pick<Verilis, 'soru'>): BaskaIsOnayi => v.soru!.map((x) => ({ uretimEmriId: x.uretimEmriId, miktar: x.miktar, ...(x.malzemeId === undefined ? {} : { malzemeId: x.malzemeId }) }));

export function isinLotuYollari(t: ReturnType<typeof hataliElleOrtami>) {
  const ortak = kendiLotuYollari(t);
  const { s, goz, partisi, bekleyenIs, depoda } = ortak;
  const kapat = (e: number) => s().sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [e]);
  const yenidenAc = (e: number) => s().sorgu("UPDATE uretim_emri SET durum = CASE WHEN baslama IS NULL THEN 'planli' ELSE 'basladi' END, iptal = NULL WHERE id = $1", [e]);
  // A'nın 45'i depoda, A kapandı; B aynı malzemeyi bekliyor.
  const kurulum = async (miktar = '45', acik = false): Promise<{ a: Dizi; b: Dizi }> => {
    const a = await depoda(miktar);
    if (!acik) await kapat(a.id);
    return { a, b: await bekleyenIs(a.ham) };
  };
  const istasyonu = async (konum: number): Promise<number> => (await s().tek<{ id: number }>('SELECT istasyon_id AS id FROM stok_konum WHERE id = $1', [konum]))!.id;
  const lotlari = (m: number) => s().sorgu<{ id: number; no: string; is: number; parti: number; tedarik: string | null; rota: number; adet: number | null; m: number; birlesti: boolean }>(
    `SELECT r.id, r.lot_no AS no, r.uretim_emri_id AS is, p.id::int AS parti, r.parti_id::text AS tedarik, r.rota_revizyonu_id AS rota, r.adet, r.birlestigi_refakat_partisi_id IS NOT NULL AS birlesti,
            COALESCE((SELECT sum(b.miktar) FROM stok_bakiye b WHERE b.parti_id = p.id), 0)::float8 AS m
       FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id AND p.malzeme_id = r.malzeme_id WHERE r.malzeme_id = $1 AND r.lot_no IS NOT NULL ORDER BY r.id`, [m]);
  const isinkiler = async (m: number, e: number): Promise<number[]> => (await lotlari(m)).filter((l) => l.is === e).map((l) => l.m);
  const kart = async (a: Dizi): Promise<number> => (await lotlari(a.ham)).find((l) => l.is === a.id)!.id;
  const soy = (m: number) => s().sorgu<{ ust: number; alt: number; tur: string; m: number }>(
    `SELECT y.ust_refakat_partisi_id AS ust, y.alt_refakat_partisi_id AS alt, y.tur, y.miktar::float8 AS m FROM stok_uretim_lotu_soyu y JOIN stok_refakat_partisi r ON r.id = y.ust_refakat_partisi_id
      WHERE r.malzeme_id = $1 AND y.tur <> 'tuketim' ORDER BY y.id`, [m]);
  const iste = async (b: Dizi, miktar: string, istasyonlu = true): Promise<MalzemeIstegiCevabi['istek']> => {
    const c = await t.istek<Mesajli<MalzemeIstegiCevabi>>('operator', 'POST', '/stok/malzeme-istekleri/ac',
      { malzemeId: b.ham, miktar, istasyonId: istasyonlu ? await istasyonu(b.konum) : null, uretimEmriId: b.id, not: null, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.istek;
  };
  const listeAc = async (b: Dizi, miktar: string): Promise<ToplamaAyrintiCevabi> => {
    const hedef = (await s().tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'kabul' LIMIT 1"))!.id;
    const c = await t.istek<Mesajli<ToplamaAyrintiCevabi>>('yonetici', 'POST', '/stok/toplamalar', { ad: 'ORN hazırlık', kalemler: [], istekIdler: [(await iste(b, miktar)).id], hedef: { konumId: hedef } });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  // Malzeme B'ye verilir; dönen: komutun durumu ve iletisi.
  const ver = async (yol: Yol, a: Dizi, b: Dizi, miktar: string): Promise<Verilis> => {
    const [konumId, istasyonId] = [await goz(), await istasyonu(b.konum)];
    const partiId = await partisi(a.ham, konumId, a.id);
    type Yanit = { durum: number; govde: { mesaj?: string; ayrinti?: { baskaIs?: BaskaIsPayi[] } } };
    const olmaz = (c: { durum: number; govde: { mesaj?: string } }): Verilis => ({ durum: c.durum, mesaj: c.govde.mesaj ?? '', soru: null, onayla: () => Promise.reject(new Error('sorulmadı')) });
    const yolla = async (istek: (ek: { baskaIsOnayi?: BaskaIsOnayi }) => Promise<Yanit>, onay?: BaskaIsOnayi): Promise<Verilis> => {
      const c = await istek(onay === undefined ? {} : { baskaIsOnayi: onay });
      return { durum: c.durum, mesaj: c.govde.mesaj ?? '', soru: c.govde.ayrinti?.baskaIs ?? null, onayla: (x) => yolla(istek, x) };
    };
    const kaynakKimligi = randomUUID();
    const teslim = (g: object): Promise<Verilis> => yolla((ek) => t.istek<Yanit['govde']>('yonetici', 'POST', '/stok/teslimler/gonder',
      { malzemeId: a.ham, miktar, statuId: null, kaynak: { konumId }, hedef: { istasyonId }, kartOnayi: true, birak: false, not: null, kaynakKimligi, ...g, ...ek }));
    if (yol === 'teslim') return teslim({ partiId, uretimEmriId: b.id });
    if (yol === 'kart') return teslim({ refakatPartisiId: await kart(a), uretimEmriId: b.id });
    if (yol === 'istek') return teslim({ partiId, istekId: (await iste(b, miktar)).id });
    if (yol === 'istek-kart') return teslim({ refakatPartisiId: await kart(a), istekId: (await iste(b, miktar)).id });
    if (yol === 'araba' || yol === 'araba-kart' || yol === 'karta-donustur') {
      const istekId = yol === 'karta-donustur' ? undefined : (await iste(b, miktar)).id;
      const c = await t.istek<Mesajli<SepetCevabi>>('yonetici', 'POST', '/stok/sepet/satir-ekle',
        { malzemeId: a.ham, kaynakKonumId: konumId, partiId, miktar, ...(istekId === undefined ? {} : { istekId }), ...(yol === 'araba-kart' ? { refakatPartisiId: await kart(a) } : {}) });
      if (c.durum !== 200) return olmaz(c);
      const satirId = c.govde.satirlar.find((x) => x.malzemeId === a.ham)!.id;
      if (yol === 'karta-donustur') {
        const d = await t.istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: b.id, sepetSatirId: satirId });
        if (d.durum !== 200) return olmaz(d);
      }
      return yolla(async (ek) => {
        const g = await t.istek<Mesajli<SepetTeslimEtCevabi>>('yonetici', 'POST', '/stok/sepet/gonder', { satirlar: [{ satirId, hedef: { istasyonId }, ...ek }], kaynakKimligi });
        if (g.durum !== 200) return g;
        const kalan = g.govde.kalanlar[0];
        return kalan === undefined ? { durum: 200, govde: {} } : { durum: kalan.baskaIs === undefined ? 400 : 409, govde: { mesaj: kalan.neden, ...(kalan.baskaIs === undefined ? {} : { ayrinti: { baskaIs: kalan.baskaIs } }) } };
      });
    }
    if (yol === 'kisi') {
      const i = await iste(b, miktar, false);
      return yolla((ek) => t.istek<Yanit['govde']>('yonetici', 'POST', `/stok/malzeme-istekleri/${i.id}/teslim-et`, { surum: i.surum, karsilanan: miktar, kaynakKonumId: konumId, partiId, istasyonId, ...ek }));
    }
    if (yol === 'okut') {
      // Okutarak alma istasyondandır: lot tipi depo olan istasyonda durur.
      const depoIst = (await t.kur({ stok: '0' })).konum;
      await s().sorgu("UPDATE istasyon SET tip = 'depo' WHERE id = $1", [await istasyonu(depoIst)]);
      await s().sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE parti_id = $1', [partiId, depoIst]);
      const kod = `LOT:${(await s().tek<{ n: string }>('SELECT lot_no AS n FROM stok_parti WHERE id = $1', [partiId]))!.n}`;
      const yerKodu = (await s().tek<{ k: string }>('SELECT kod AS k FROM stok_konum WHERE id = $1', [depoIst]))!.k;
      return yolla((ek) => t.istek<Yanit['govde']>('yonetici', 'POST', '/stok/teslim-kutusu/okutarak-al', { kod, yerKodu, istasyonId, partiId, statuId: null, miktar, uretimEmriId: b.id, kaynakKimligi, ...ek }));
    }
    const l = await listeAc(b, miktar);
    if (l.adimlar.length === 0) return olmaz({ durum: 409, govde: { mesaj: 'Listede malzeme yok.' } });
    let surum = l.toplama.surum;
    for (const x of l.adimlar) {
      const c = await t.istek<Mesajli<ToplamaAyrintiCevabi>>('yonetici', 'POST', `/stok/toplamalar/${l.toplama.id}/adimlar/${x.id}/topla`, { surum });
      if (c.durum !== 200) return olmaz(c);
      surum = c.govde.toplama.surum;
    }
    return olmaz(await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/toplamalar/${l.toplama.id}/kapat`, { surum, durum: 'bitti' }));
  };
  return { ...ortak, kapat, yenidenAc, kurulum, istasyonu, lotlari, isinkiler, kart, soy, iste, listeAc, ver };
}
