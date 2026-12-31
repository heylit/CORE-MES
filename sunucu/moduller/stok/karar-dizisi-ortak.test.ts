// Hatalı ayrılan parçanın kararını ve sayımları kısa bir dille sırayla yazan ortak kurulum (5739). Veriler uydurmadır (ORN-).
// E45: 45 kg elle verilir; 10:9: OP 10'da 9 sağlam sayılır; Z10: OP 10 bitirilir; M4: OP 20'den 4'lük bölüm ayrılır, kendi başına biter; A2: OP 30'da
// 2 parça hatalı ayrılır; K, H, S: sırası gelen ayrılmışa kabul, hurda, şartlı kabul. Önek b bölüm, c bölümün bölümüdür.
import assert from 'node:assert/strict';
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';

export const ONCULLU = [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }];
// Rota başına ayrı dosya: bütün diziler tek dosyada GitHub'ın süre sınırına dayanıyor.
export type Rota = 'düz' | 'öncüllü';
export const rotaAyari = (rota: Rota): { adimlar?: typeof ONCULLU } => (rota === 'düz' ? {} : { adimlar: ONCULLU });
const KARARLAR = { K: 'kabul', H: 'hurda', S: 'sartli_kabul' } as const;
type Kurulum = NonNullable<Parameters<ReturnType<typeof fasonOrtami>['kur']>[0]>;
export interface Is { k: Dizi; emirler: Map<string, number>; bekleyen: number[] }

export function kararDizisiOrtami(ad: string, lotlu: boolean) {
  const t = fasonOrtami(ad, { lotlu });
  const sql = <T>(s: string, p: unknown[]): Promise<T[]> => t.o().sahip.sorgu<T>(s, p);
  let makine = 0;
  const ilkler = new Set<number>();
  // Sıradan sapan işte operasyonlar aynı anda açıktır: her birine ayrı makine verilir.
  const ac = async (e: number, op: number): Promise<number> => {
    for (const y of await sql<{ id: number; istasyon: number | null }>("SELECT id, istasyon_id AS istasyon FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' AND fason_firma_id IS NULL", [e])) {
      const m = (await sql<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'ORN', $2) RETURNING id", [`ORN-KD${String(makine += 1)}`, y.istasyon ?? t.istasyon()]))[0]!.id;
      await sql('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = COALESCE(istasyon_id, $3) WHERE id = $1', [y.id, m, t.istasyon()]);
    }
    const id = await t.adimi(e, op);
    const { durum } = (await sql<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [id]))[0]!;
    if (durum === 'bekliyor') await t.yolla((db) => emirBaslat(db, t.kim('operator'), e, undefined, undefined, id));
    return id;
  };
  const say = async (e: number, op: number, adet: number): Promise<void> => {
    const id = await ac(e, op);
    const yaz = (n: number) => t.yolla((db) => emirSayim(db, t.kim('operator'), e, { tur: 'saglam', adet: n }, { isEmriId: id }));
    if (ilkler.has(id)) { await yaz(adet); return; }
    ilkler.add(id);
    await yaz(1);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), e, 'onay', id));
    if (adet > 1) await yaz(adet - 1);
  };
  const ayir = async (e: number, adet: number): Promise<number> => {
    const c = await t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(e)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet, isEmriId: await ac(e, 30), sayilmayanNedeni: 'ORN sayım sonra yazılacak' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.kayitId;
  };
  const bol = async (e: number, adet: number): Promise<number> => {
    const kol = await t.kolAyir(e, 2, adet);
    const { surum } = (await sql<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [kol]))[0]!;
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(kol)}/birlesme-plani`, { birlesmeOpNo: null, surum });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return kol;
  };
  const adim = async (x: Is, d: string): Promise<void> => {
    const onek = /^[bc]/.exec(d)?.[0] ?? '', q = d.slice(onek.length), e = x.emirler.get(onek)!, n = Number(/-?\d+$/.exec(q)?.[0] ?? 0);
    if (q in KARARLAR) {
      const kayit = x.bekleyen.shift()!;
      await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), kayit, { karar: KARARLAR[q as keyof typeof KARARLAR], not: 'ORN not', ncrKimlik: null }));
    } else if (q.startsWith('E')) await t.verildi(x.k, String(n));
    else if (q.startsWith('M')) x.emirler.set(onek === '' ? 'b' : 'c', await bol(e, n));
    else if (q.startsWith('A')) x.bekleyen.push(await ayir(e, n));
    else if (q.startsWith('Z')) { const id = await t.adimi(e, n); await t.yolla((db) => emirBitir(db, t.kim('operator'), e, undefined, undefined, id)); }
    else await say(e, Number(q.split(':')[0]), n);
  };
  const yurut = async (x: Is, dizi: string): Promise<void> => {
    for (const d of dizi.split(' ')) await adim(x, d).catch((h: unknown) => { throw new Error(`${dizi}, ${d}: ${(h as Error).message}`, { cause: h }); });
  };
  // 9 parça, parça başına 5 kg; ham maddenin hepsi istasyondadır.
  const kurVeYurut = async (dizi: string, g: Kurulum = {}): Promise<Is> => {
    const k = await t.kur({ stok: '65', ...g }), x: Is = { k, emirler: new Map([['', k.id]]), bekleyen: [] };
    await yurut(x, dizi);
    return x;
  };
  // Duran satırlar: hangi operasyonun çıktısı, serbest değilse hâli ve miktarı.
  const duran = async ({ k }: Is, malzeme = k.ham): Promise<string> => (await sql<{ op: string | null; q: string; m: number }>(
    `SELECT right(s.kaynak_adim, 2) AS op, b.kalite_durumu AS q, sum(b.miktar)::float8 AS m FROM stok_bakiye b LEFT JOIN recete_rota_statu s ON s.id = b.statu_id
      WHERE b.malzeme_id = $1 GROUP BY 1, 2 HAVING sum(b.miktar) <> 0 ORDER BY 1 NULLS FIRST, 2`, [malzeme]))
    .map((x) => `${x.op === null ? 'ham' : `OP${x.op}`}${x.q === 'serbest' ? '' : ` ${x.q}`} ${String(x.m)}`).join(', ');
  return { ...t, sql, kurVeYurut, yurut, duran };
}
