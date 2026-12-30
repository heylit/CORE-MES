import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import type { KayitCiktiCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import type { Dizi } from './moduller/stok/elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './moduller/stok/hatali-parca-elle-ortak.test.ts';

// etiket-kunyesi*.test.ts'in ortak kurulumu: etiket ekranın okuduğu uçtan alınır. Veriler uydurmadır.
export const PROJE = 'EP.PROJE · Deneme proje';
// Okumanın gönderdiği sorgu sayısı.
export async function sorguSayisi(db: Db, oku: (db: Db) => Promise<unknown>): Promise<number> {
  let n = 0;
  await oku(new Proxy(db, { get: (h, ad, al) => {
    const d = Reflect.get(h, ad, al) as unknown;
    return typeof d !== 'function' ? d : (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
  } }) as Db);
  return n;
}
export function kunyeOrtami(ad: string, lotlu = false) {
  const t = hataliElleOrtami(ad, { lotlu });
  const s = () => t.o().sahip;
  const tamam = async <T>(c: ReturnType<typeof t.istek<T>>): Promise<T> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
  const isi = async (): Promise<Dizi> => { t.kanalSec('ret'); const k = await t.kur({ stok: '0' }); t.kanalSec('terminal'); return k; };
  const kabul = async (malzemeId: number, miktar: string, siparisSatirId?: number): Promise<number> => {
    await tamam(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: siparisSatirId === undefined ? 'diger' : 'satin_alma', satirlar: [{ malzemeId, miktar, konumId: await t.depoGozu(), siparisSatirId, ...(siparisSatirId === undefined ? {} : { siparisMiktari: '10' }) }] }));
    return (await s().tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [malzemeId]))!.id;
  };
  const istasyon = async (k: Dizi): Promise<number> => (await s().tek<{ id: number }>('SELECT istasyon_id AS id FROM stok_konum WHERE id = $1', [k.konum]))!.id;
  const teslim = async (k: Dizi, partiId: number, miktar: string): Promise<number> => {
    const { teslim: g } = await tamam(t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: k.ham, miktar, partiId, statuId: null, kaynak: { konumId: await t.depoGozu() }, hedef: { istasyonId: await istasyon(k) }, uretimEmriId: k.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() }));
    await tamam(t.istek('operator', 'POST', `/stok/teslimler/${g.id}/teslim-al`, { surum: g.surum, alinan: miktar }));
    return g.id;
  };
  const lotNo = async (partiId: number): Promise<string> => (await s().tek<{ l: string }>('SELECT lot_no AS l FROM stok_parti WHERE id = $1', [partiId]))!.l;
  const emirNo = async (id: number): Promise<string> => (await s().tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [id]))!.n;
  const bakiyeleri = async (partiId: number): Promise<Record<string, number>> => Object.fromEntries((await s().sorgu<{ id: number; tur: string }>(
    'SELECT b.id::int AS id, k.tur FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.parti_id = $1 AND b.miktar > 0', [partiId])).map((b) => [b.tur, b.id]));
  // Göz adından altındaki değere: 100x100 etikette adın hemen altındaki yazılar.
  const etiket = async (anahtar: string, tur: string, id: number, kisi = 'yonetici'): Promise<Record<string, string>> => {
    const c = await tamam(t.istek<KayitCiktiCevabi>(kisi, 'GET', `/etiket-merkezi/sablonlar/${anahtar}/kayit-cikti?dil=zpl&dpi=203&tur=${tur}&id=${id}`));
    const l = c.onizleme.flatMap((o) => (o.tur === 'metin' ? [o] : []));
    const adlar = l.filter((o) => !o.kalin && !o.satirlar[0]!.startsWith('Basım'));
    return Object.fromEntries(adlar.map((a) => [a.satirlar[0]!, l.filter((o) => o !== a && o.kalin && o.x === a.x && o.y > a.y && o.y < a.y + 13).filter((o) => !adlar.some((b) => b !== a && b.x === a.x && b.y > a.y && b.y < o.y)).map((o) => o.satirlar.join(' ')).join(' | ')]));
  };
  // Elle gönderilen ve karşı tarafın aldığı teslim; baskaIs: malzemesi alınan, onaylanan iş.
  const tasi = async (malzemeId: number, partiId: number | null, miktar: string, kaynakKonum: number, hedef: { istasyonId: number } | { konumId: number }, uretimEmriId: number | null, statuId: number | null = null, baskaIs?: number): Promise<number> => {
    const depoya = 'konumId' in hedef;
    const { teslim: g } = await tamam(t.istek<{ teslim: { id: number; surum: number } }>(depoya ? 'operator' : 'yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId, miktar, partiId, statuId, kaynak: { konumId: kaynakKonum }, hedef, uretimEmriId, kartOnayi: true, not: null, kaynakKimligi: randomUUID(), ...(baskaIs === undefined ? {} : { baskaIsOnayi: [{ uretimEmriId: baskaIs, miktar }] }) }));
    await tamam(t.istek(depoya ? 'yonetici' : 'operator', 'POST', `/stok/teslimler/${g.id}/teslim-al`, { surum: g.surum, alinan: miktar }));
    return g.id;
  };
  // Malzemenin dolu her bakiyesinin durum etiketi, konum ve miktarıyla.
  const durumEtiketleri = async (malzemeId: number): Promise<{ yer: string; miktar: number; lot: string; statu: number | null; e: Record<string, string> }[]> => {
    const l = await s().sorgu<{ id: number; yer: string; miktar: number; lot: string; statu: number | null }>(`SELECT b.id::int AS id, k.tur AS yer, b.miktar::float8 AS miktar, p.lot_no AS lot, b.statu_id::int AS statu
      FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.miktar > 0 ORDER BY b.id`, [malzemeId]);
    const sonuc = [];
    for (const { id, ...b } of l) sonuc.push({ ...b, e: await etiket('malzeme-durum-100x100', 'kalite-durum', id) });
    return sonuc;
  };
  return { t, s, tamam, isi, kabul, istasyon, teslim, lotNo, emirNo, bakiyeleri, etiket, tasi, durumEtiketleri };
}
