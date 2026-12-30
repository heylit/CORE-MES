import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import type { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { bekleyenlereDagit } from './servis/rezerve.ts';

// 5594 testlerinin (kendi-lotu.test.ts, kapali-isin-lotu.test.ts) ortak yolları. describe içinde bir kez çağrılır.
export type Cevap = { durum: number; govde: TeslimCevabi & { mesaj?: string } };

export function kendiLotuYollari(t: ReturnType<typeof hataliElleOrtami>) {
  const s = () => t.o().sahip;
  const goz = t.depoGozu;
  const kabul = async (m: number, miktar: string, sahipFirmaId?: number | null): Promise<void> => {
    const c = await t.istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: m, miktar, konumId: await goz() }], ...(sahipFirmaId === undefined ? {} : { sahipFirmaId }) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const bekle = async (e: number, oncelik = 3): Promise<void> => {
    await s().sorgu('INSERT INTO stok_emir_rezerve_istegi (uretim_emri_id, kisi_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [e, t.yonetici()]);
    await s().sorgu('UPDATE uretim_emri SET oncelik = $2 WHERE id = $1', [e, oncelik]);
  };
  // ham maddesi a'nınki olan, 45 bekleyen başka iş.
  const bekleyenIs = async (ham: number, birAdet = 5, oncelik = 3): Promise<Dizi> => {
    const b = await t.kur({ stok: '0' });
    await s().sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, $3 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [b.id, ham, birAdet]);
    await bekle(b.id, oncelik);
    return { ...b, ham };
  };
  const dagit = (m: number): Promise<void> => t.tx((db) => bekleyenlereDagit(db, t.yonetici(), [m]));
  const ayrilan = async (m: number, ...isler: number[]): Promise<number[]> => {
    const l = new Map((await s().sorgu<{ e: number; m: number }>('SELECT uretim_emri_id AS e, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NULL', [m])).map((x) => [x.e, x.m]));
    return isler.map((e) => l.get(e) ?? 0);
  };
  const yanlisAyir = (m: number, e: number, miktar: number) => s().sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, $3)', [m, e, miktar]);
  // Lotu verilen işindir; verilmezse konumdaki en büyük lot.
  const partisi = async (m: number, konum: number, is?: number): Promise<number | null> => (await s().tek<{ p: number }>(
    `SELECT b.parti_id::int AS p FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND b.statu_id IS NULL AND b.miktar > 0 AND ($3::int IS NULL OR p.uretim_emri_id = $3) ORDER BY b.miktar DESC, b.id LIMIT 1`, [m, konum, is ?? null]))?.p ?? null;
  const gonder = async (a: Dizi, g: { kaynak: number; hedef: number; miktar: string; is?: number; lotSahibi?: number; kalite?: 'sartli' }): Promise<Cevap> => {
    const ist = async (k: number) => (await s().tek<{ id: number | null }>('SELECT istasyon_id AS id FROM stok_konum WHERE id = $1', [k]))!.id;
    const [k, h] = [await ist(g.kaynak), await ist(g.hedef)];
    return t.istek<Cevap['govde']>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: a.ham, miktar: g.miktar, statuId: null, partiId: await partisi(a.ham, g.kaynak, g.lotSahibi), ...(g.kalite === undefined ? {} : { kaliteDurumu: g.kalite }),
      kaynak: k === null ? { konumId: g.kaynak } : { istasyonId: k }, hedef: h === null ? { konumId: g.hedef } : { istasyonId: h },
      uretimEmriId: g.is ?? a.id, kartOnayi: true, birak: h === null, not: null, kaynakKimligi: randomUUID() });
  };
  const oldu = (c: Cevap): Cevap => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c; };
  const iade = async (a: Dizi, miktar: string): Promise<void> => { oldu(await gonder(a, { kaynak: a.konum, hedef: await goz(), miktar })); };
  const alir = async (a: Dizi, miktar: string): Promise<Cevap> => gonder(a, { kaynak: await goz(), hedef: a.konum, miktar, lotSahibi: a.id });
  const teslimAl = async (c: Cevap, alinan: string): Promise<void> => {
    const r = await t.istek<Cevap['govde']>('operator', 'POST', `/stok/teslimler/${oldu(c).govde.teslim.id}/teslim-al`, { surum: c.govde.teslim.surum, alinan });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
  };
  // İşe verilmiş, sonra depoya dönmüş malzeme: lot depoda, işin kartında.
  const depoda = async (miktar = '45', kurulum: Parameters<typeof t.kur>[0] = {}): Promise<Dizi> => {
    const a = await t.kur({ ...kurulum, stok: miktar });
    await iade(a, miktar);
    return a;
  };
  const neden = async (m: number, e: number): Promise<{ tur: string; m: number; neden: string | null }[]> => s().sorgu(
    'SELECT tur, miktar::float8 AS m, neden FROM stok_rezerve_kaydi WHERE malzeme_id = $1 AND uretim_emri_id = $2 ORDER BY id', [m, e]);
  const eksi = async (m: number): Promise<number> => (await s().tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [m]))!.n;
  // 5459: hem bizim hem müşterinin malı olabilen kart. Müşterinin gönderdiği lot işe verilir, depoya döner.
  const firma = async (): Promise<number> => (await s().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN Müşteri ${randomUUID().slice(0, 6)}`, t.yonetici()]))!.id;
  let projeSira = 0;
  const musterisi = async (is: number, firmaId: number): Promise<void> => {
    const p = (await s().tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $1, $2, $3) RETURNING id', [`ORN.KL${String(projeSira += 1)}`, firmaId, t.yonetici()]))!.id;
    await s().sorgu('UPDATE uretim_emri SET proje_id = $2, siparis_satiri_id = NULL WHERE id = $1', [is, p]);
  };
  const musteriLotuDepoda = async (firmaId: number, miktar = '45'): Promise<Dizi> => {
    const a = await t.kur({ stok: '0' });
    await musterisi(a.id, firmaId);
    await s().sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{g}', COALESCE(kayit -> 'g', '{}'::jsonb) || '{"tedarik": ["Satın alma", "Müşteri malzemesi"]}'::jsonb) WHERE no = $1`, [a.ham]);
    await kabul(a.ham, miktar, firmaId);
    await teslimAl(await gonder(a, { kaynak: await goz(), hedef: a.konum, miktar }), miktar);
    await iade(a, miktar);
    return a;
  };
  return { firma, musterisi, musteriLotuDepoda, s, goz, gonder, kabul, bekle, bekleyenIs, dagit, ayrilan, yanlisAyir, partisi, oldu, iade, alir, teslimAl, depoda, neden, eksi };
}
