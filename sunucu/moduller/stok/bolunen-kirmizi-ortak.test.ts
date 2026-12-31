import { randomUUID } from 'node:crypto';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { emirBitir } from '../uretim-emirleri/disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// 5772: 35 parça OP 10'da işlenir, sonra iş 5 ve 30 olarak bölünür; kol OP 20 ve OP 30'u aynı istasyonda yapar. Veriler uydurmadır (ORN-).
export function bolunenKirmiziOrtami(ad: string) {
  const t = urunHesabiOrtami(ad);
  let sira = 0;
  const lotNo = async (e: Emir): Promise<string> => (await t.o().vt.tek<{ no: string }>('SELECT lot_no AS no FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id LIMIT 1', [e.id]))!.no;
  // Lotun hepsini kırmızıya alan uygunsuzluk; emir boştur.
  const uygunsuz = async (lot: string): Promise<void> => {
    const kimlik = `orn-bk-${String(++sira)}`;
    await t.olur(t.istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde: { no: kimlik.toUpperCase(), durum: 'Açık', lot, emir: '' }, surum: null }));
  };
  const say = async (e: Emir, op: number, adet: number): Promise<void> => {
    const { konum: _k, id: istasyon } = t.yer.freze;
    await t.o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET makine_id = $3, istasyon_id = $4 WHERE uretim_emri_id = $1 AND op_no = $2 AND durum = 'bekliyor'", [e.id, op, await t.makineEkle(istasyon), istasyon]);
    if ((await t.o().vt.tek<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e.id, op]))!.d === 'bekliyor') await t.adimaBasla(e, op);
    await t.yurut(e, `${String(op)}+${String(adet)}`);
  };
  const bitir = async (e: Emir, op: number): Promise<void> => {
    const adim = await t.isEmriNo(e.id, op), operator = await t.kisi('operator');
    await t.tx((db) => emirBitir(db, operator, e.id, undefined, undefined, adim));
  };
  // birlesen: kol OP 30'da üst işe katılır; uygunsuzluk açılmaz, bölünmeden önce verilen iş yapılır. once: uygunsuzluk bölünmeden önce açılır, kırmızı parça üst işin lotunda kalır. Sonra açılırsa iki lot da kırmızıdır.
  const bol = async (once: boolean, birlesen?: (e: Emir) => Promise<void>): Promise<{ ust: Emir; kol: Emir }> => {
    const e = await t.ac({ lotlu: true, ayri: true, baslat: 10 });
    await t.yurut(e, '10+35');
    await bitir(e, 10);
    if (birlesen !== undefined) await birlesen(e);
    else if (once) await uygunsuz(await lotNo(e));
    const { altEmirId } = await t.olur(t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet: 30, birlesmeOpNo: 30, surum: await t.surumu(e.id) }));
    if (birlesen === undefined) await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(altEmirId)}/birlesme-plani`, { birlesmeOpNo: null, surum: await t.surumu(altEmirId) }));
    if (!once && birlesen === undefined) await uygunsuz(await lotNo(e));
    return { ust: e, kol: { ...e, id: altEmirId } };
  };
  // Kırmızı parça kolun operasyonuna gönderilir; alınması ayrıca çağrılır.
  const gonder = async (kol: Emir, adet: number, kalite: 'red' | 'serbest' = 'red'): Promise<() => Promise<void>> => {
    const y = (await t.o().vt.tek<{ p: number; k: number }>("SELECT parti_id::int AS p, konum_id::int AS k FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND kalite_durumu = $4 AND miktar >= $3 ORDER BY parti_id DESC LIMIT 1", [t.yer.hm, t.statu.get(10), adet, kalite]))!;
    const { teslim } = await t.olur(t.istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: t.yer.hm, miktar: String(adet), statuId: t.statu.get(10), partiId: y.p, kaynak: { konumId: y.k }, hedef: { istasyonId: t.yer.freze.id }, uretimEmriId: kol.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(), kaliteDurumu: kalite,
    }));
    return async () => { await t.olur(t.istek('alan', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: String(adet) })); };
  };
  // İşin işlenmiş parçası ve ürünü: "OP10 red 27", lotsuz satırda "OP10 lotsuz serbest -3".
  const parcalar = async (...isler: Emir[]): Promise<string> => (await t.o().vt.sorgu<{ s: number | null; l: boolean; q: string; m: number }>(
    `SELECT b.statu_id::int AS s, b.parti_id IS NULL AS l, b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.miktar <> 0 AND (p.uretim_emri_id = ANY($2::int[]) OR p.id IS NULL AND b.malzeme_id = $1) AND (b.malzeme_id <> $1 OR b.statu_id IS NOT NULL) GROUP BY b.malzeme_id, 1, 2, 3`, [t.yer.hm, isler.map((e) => e.id)]))
    .map((x) => `${x.s === null ? 'ürün' : `OP${String([...t.statu].find(([, id]) => id === x.s)?.[0])}`} ${x.l ? 'lotsuz ' : ''}${x.q} ${String(x.m)}`).sort().join(', ');
  return { ...t, bitir, bol, gonder, parcalar, say, uygunsuz };
}
