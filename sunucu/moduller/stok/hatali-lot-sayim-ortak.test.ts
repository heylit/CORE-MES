import assert from 'node:assert/strict';
import type { HataliLotOrtami, KaliteOrtami, Karar, Kurulum, Lot } from './hatali-lot-ortak.test.ts';

export const KARARLAR: readonly Karar[] = ['hurda', 'kabul', 'sartli_kabul', 'rework', 'red'];
interface Fark { id: number; surum: number; konumId: number; partiId: number | null }

// Kararı bekleyen parçanın sayımı ve çıkışı. Ölçü, aynı işin sayımsız hâlidir (beklenen).
export function sayimOrtami({ ekle, gonder, istek, karar, kur, o, stok, tamam, teslim }: HataliLotOrtami, { hataliKur }: KaliteOrtami) {
  interface Satir { konum: number; malzeme: number; parti: number | null; statu: number | null; kalite: string; miktar: string; yolda: string; lot: number | null }
  const satirlari = (x: Kurulum): Promise<Satir[]> => o().vt.sorgu(
    `SELECT b.konum_id AS konum, b.malzeme_id AS malzeme, b.parti_id::int AS parti, b.statu_id::int AS statu, b.kalite_durumu AS kalite, b.miktar::text AS miktar, p.refakat_partisi_id AS lot,
       (SELECT COALESCE(sum(t.miktar), 0) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu)::text AS yolda
       FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = ANY($1::int[]) AND b.miktar <> 0 AND k.kod <> 'KABUL' ORDER BY b.id`, [x.hmler]);
  // Göz tek sayımda sayılır; verilmeyen lot kayıttaki miktarıyla yazılır.
  async function sayGonder(x: Kurulum, konum: number, sayilan: readonly (readonly [Lot, string])[], malzeme = x.hm): Promise<void> {
    const satirlar = (await satirlari(x)).filter((s) => s.konum === konum && s.malzeme === malzeme);
    await tamam(istek('yonetici', 'POST', '/stok/sayim', {
      konumId: konum, satirlar: satirlar.map((s) => ({
        malzemeId: s.malzeme, partiId: s.parti, statuId: s.statu, kaliteDurumu: s.kalite, beklenenMiktar: s.miktar, beklenenYolda: s.yolda, sayilanMiktar: sayilan.find(([l]) => l.id === s.lot)?.[1] ?? String(Number(s.miktar) - Number(s.yolda)),
      })),
    }));
  }
  const bekleyenler = async (konum: number, lot?: Lot): Promise<Fark[]> => {
    const l = (await tamam(istek<{ farklar: (Fark & { durum: string })[] }>('yonetici', 'GET', '/stok/sayim-farklari'))).farklar.filter((f) => f.durum === 'bekliyor' && f.konumId === konum);
    if (lot === undefined) return l;
    const partiler = (await o().vt.sorgu<{ id: number }>('SELECT id::int AS id FROM stok_parti WHERE refakat_partisi_id = $1', [lot.id])).map((p) => p.id);
    return l.filter((f) => f.partiId !== null && partiler.includes(f.partiId));
  };
  const onayla = async (konum: number, lot?: Lot): Promise<{ durum: number; mesaj: string | undefined }[]> => {
    const c = [];
    for (const f of await bekleyenler(konum, lot)) { const r = await istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/sayim-farklari/${f.id}/onayla`, { surum: f.surum }); c.push({ durum: r.durum, mesaj: r.govde.mesaj }); }
    return c;
  };
  const sayVeOnayla = async (x: Kurulum, konum: number, sayilan: readonly (readonly [Lot, string])[]): Promise<void> => {
    await sayGonder(x, konum, sayilan);
    for (const c of await onayla(konum)) assert.equal(c.durum, 200, c.mesaj);
  };
  const cikar = async (x: Kurulum, lot: Lot, miktar: string): Promise<number> => {
    const s = (await satirlari(x)).find((r) => r.lot === lot.id)!;
    const c = await tamam(istek<{ hareketIdler: number[] }>('yonetici', 'POST', '/stok/cikis', { malzemeId: s.malzeme, konumId: s.konum, partiId: s.parti, statuId: s.statu, kaliteDurumu: s.kalite, miktar, cikisNedeni: 'fire' }));
    return c.hareketIdler[0]!;
  };
  const geriAl = (id: number) => istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/hareketler/${id}/geri-al`, {});
  const sonHareket = async (lot: Lot, tur: string): Promise<number> => (await o().vt.tek<{ id: number }>(
    'SELECT max(h.id)::int AS id FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id WHERE p.refakat_partisi_id = $1 AND h.tur = $2', [lot.id, tur]))!.id;
  const eksiYok = async (x: Kurulum): Promise<void> => assert.deepEqual((await satirlari(x)).filter((s) => Number(s.miktar) < 0), [], 'eksi satır yok');
  // Başka emrin aynı istasyonda duran aynı hammaddesi.
  async function komsuLot(x: Kurulum): Promise<number> {
    const y = await kur();
    const kabul = await ekle("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
    await teslim('operator', await gonder('depo', { malzemeId: x.hm, miktar: '4', kaynak: { konumId: kabul }, hedef: { istasyonId: x.ist[0]!.id }, uretimEmriId: y.e, kartOnayi: true }), '4');
    return ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1 AND uretim_emri_id = $2', [x.hm, y.e]);
  }
  const hepsi = async (x: Kurulum, komsu: number): Promise<string> => {
    const toplam = new Map<string, number>();
    for (const s of await satirlari(x)) { if (s.parti === komsu) continue; const a = `${s.parti === null ? 'partisiz' : 'lot'}/${x.hmler.indexOf(s.malzeme) + 1}/${s.statu === null ? '-' : 'işlenmiş'}/${s.kalite}`; toplam.set(a, (toplam.get(a) ?? 0) + Number(s.miktar)); }
    return [...toplam].filter(([, m]) => m !== 0).map(([a, m]) => `${a}=${m}`).sort().join(' ');
  };
  // Aynı işin sayımsız hâli.
  const olcu = new Map<string, string>();
  async function beklenen(k: Karar, g: Parameters<typeof hataliKur>[0] = {}): Promise<string> {
    const a = JSON.stringify([k, g]);
    if (!olcu.has(a)) { const { x, h } = await hataliKur(g); await karar(h.kayit, k); olcu.set(a, await stok(x)); }
    return olcu.get(a)!;
  }
  return { satirlari, sayGonder, bekleyenler, onayla, sayVeOnayla, cikar, geriAl, sonHareket, eksiYok, komsuLot, hepsi, beklenen };
}
