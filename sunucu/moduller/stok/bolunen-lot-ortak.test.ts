import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { emirBaslat, emirSayim, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { bolunenKararOrtami } from './bolunen-karar-ortak.test.ts';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5500: bölünen işte üretim lotu da bölünür. Üretim lotu akışı açıktır, iş 9 parçadır (parça başına 5 kg). Ölçü her olaydan sonra bakılır: hiçbir
// satır eksi ve lotsuz değildir, bütün hâllerin toplamı işe giren parçadır. Veriler uydurmadır.
export interface LotSatiri { lot: string | null; is: string; hal: string; kalite: string; adet: number }
export function bolunenLotOrtami(sema: string) {
  const t = bolunenKararOrtami(sema, true);
  const s = () => t.o().sahip;
  const adlar = new Map<number, string>();
  const adla = (e: number, ad: string): number => { adlar.set(e, ad); return e; };
  const isAc = async (...a: Parameters<typeof t.isAc>): Promise<Is> => { const x = await t.isAc(...a); adla(x.id, 'ana'); return x; };
  // Malzemesi 9 parçadan az ya da başka birimle verilen iş; ölçüsünü deneme kendisi yapar.
  const isAcMiktarla = (r: Rota, miktar: string): Promise<Is> => { t.kanalSec('ret'); return t.miktarlaAc(r, miktar); };
  const dagitOlcusuz = (e: number, adetler: readonly number[]): Promise<number[]> => t.dagit(e, [...adetler]);
  const kolAyirOlcusuz = (e: number, sira: number, adet: number, op: number): Promise<number> => t.kolAyir(e, sira, adet, op);
  const satirlar = async (x: Is): Promise<LotSatiri[]> => (await s().sorgu<{ lot: string | null; e: number | null; hal: string; kalite: string; adet: number }>(
    `SELECT substring(r.lot_no from '^[A-Z]+-[0-9]+-?(.*)$') AS lot, r.uretim_emri_id AS e, b.kalite_durumu AS kalite,
            CASE WHEN b.malzeme_id <> $1 THEN 'ürün' ELSE COALESCE('OP' || right(st.kaynak_adim, 2), 'ham') END AS hal,
            (sum(b.miktar) / CASE WHEN b.malzeme_id = $1 THEN 5 ELSE 1 END)::float8 AS adet
       FROM stok_bakiye b LEFT JOIN recete_rota_statu st ON st.id = b.statu_id LEFT JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE b.malzeme_id IN ($1, (SELECT malzeme_no FROM uretim_emri WHERE id = $2))
      GROUP BY r.id, r.lot_no, r.uretim_emri_id, b.malzeme_id, st.kaynak_adim, b.kalite_durumu HAVING sum(b.miktar) <> 0 ORDER BY r.id, 4, 3`, [x.ham, x.id]))
    .map((r) => ({ lot: r.lot, is: r.e === null ? '-' : adlar.get(r.e) ?? `#${String(r.e)}`, hal: r.hal, kalite: r.kalite, adet: r.adet }));
  // İşin adı, hâl (serbest olmayan kalitesiyle) ve parça adedi; aynı işin birden çok lotu toplanır.
  const tablo = async (x: Is): Promise<Record<string, number>> => {
    const sonuc: Record<string, number> = {};
    for (const r of await satirlar(x)) { const k = `${r.is} ${r.hal}${r.kalite === 'serbest' ? '' : ` ${r.kalite}`}`; sonuc[k] = (sonuc[k] ?? 0) + r.adet; }
    return sonuc;
  };
  const denetle = async (x: Is, g: { adet?: number; olay?: string } = {}): Promise<void> => {
    const hepsi = await satirlar(x), yaz = `${g.olay ?? ''}: ${JSON.stringify(hepsi)}`;
    assert.deepEqual(hepsi.filter((r) => r.lot === null || r.adet < 0), [], `eksi ya da lotsuz satır, ${yaz}`);
    assert.equal(hepsi.reduce((n, r) => n + r.adet, 0), g.adet ?? 9, `toplam, ${yaz}`);
  };
  // Olay, sonra ölçü.
  const olay = async <T>(x: Is, ad: string, yap: () => Promise<T>, adet = 9): Promise<T> => { const c = await yap(); await denetle(x, { adet, olay: ad }); return c; };
  const say = (x: Is, e: number, op: number, adet: number, toplam = 9): Promise<void> => olay(x, `${adlar.get(e) ?? String(e)} OP ${String(op)}: ${String(adet)}`, () => t.say(e, op, adet), toplam);
  // Ara satırı eksiye düşebilen sayım: ölçü yalnız sonda bakılır.
  const olcusuzSay = (e: number, op: number, adet: number): Promise<void> => t.say(e, op, adet);
  const sirayla = async (x: Is, e: number, oplar: readonly number[], adet: number, toplam = 9): Promise<void> => { for (const op of oplar) await say(x, e, op, adet, toplam); };
  const dagit = async (x: Is, e: number, adetler: readonly number[], onek = 'p'): Promise<number[]> =>
    (await olay(x, 'dağıtma', () => t.dagit(e, [...adetler]))).map((id, i) => adla(id, `${onek}${String(i + 1)}`));
  const plan = async (kol: number, birlesmeOpNo: number | null): Promise<void> => {
    const c = await t.istek<object>('planlama', 'POST', `/adimli-emirler/${String(kol)}/birlesme-plani`, { birlesmeOpNo, surum: await t.surum(kol) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.makineVer(kol);
  };
  // sira: kolun başladığı operasyonun sırası; op null: kol ayrı ilerler.
  const kolAyir = async (x: Is, e: number, sira: number, adet: number, op: number | null, ad = 'kol'): Promise<number> => olay(x, 'ikiye bölme', async () => {
    const kol = adla(await t.kolAyir(e, sira, adet, op ?? 40), ad);
    if (op === null) await plan(kol, null);
    return kol;
  });
  const lotIdsi = async (e: number): Promise<number> => (await s().tek<{ id: number }>("SELECT id::int FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL ORDER BY (durum = 'acik') DESC, id LIMIT 1", [e]))!.id;
  const lotNo = async (e: number): Promise<string> => (await s().tek<{ no: string }>('SELECT lot_no AS no FROM stok_refakat_partisi WHERE id = $1', [await lotIdsi(e)]))!.no;
  // Operatör malzeme kartını okutup sayar; adet eksi de olabilir. İş başlamışsa yeniden başlatılmaz.
  const kartlaSay = async (e: number, adet: number, kart: number): Promise<string> => {
    const c = await t.yolla((db) => emirSayim(db, t.kim('operator'), e, { tur: 'saglam', adet, refakatPartisiId: kart }));
    return (c as { uyari?: string | null }).uyari ?? '';
  };
  // Operasyon başlar, ilk parça kartla sayılır ve onaylanır.
  const kartlaBasla = async (e: number, op: number, kart: number): Promise<string> => {
    await t.makineVer(e);
    const isEmri = (await s().tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!.id;
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), e, undefined, undefined, isEmri));
    const uyari = await kartlaSay(e, 1, kart);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), e, 'onay'));
    return uyari;
  };
  const hataliKartla = async (e: number, adet: number, kart: number): Promise<Ayrilan> => {
    const c = await t.istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean }>('operator', 'POST', `/uretim-emirleri/${String(e)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet, refakatPartisiId: kart });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return { kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi };
  };
  const iptal = async (e: number): Promise<void> => {
    const c = await t.istek<object>('yonetici', 'POST', `/adimli-emirler/${String(e)}/iptal`, { surum: await t.surum(e) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const geriKat = async (hedef: number, kaynak: number): Promise<void> => {
    const c = await t.istek<object>('planlama', 'POST', `/adimli-emirler/${String(hedef)}/birlestir`, { kaynakEmirId: kaynak, surum: await t.surum(hedef), kaynakSurum: await t.surum(kaynak) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  // İşin parçası başka istasyona gönderilir; alınana kadar yoldadır. Kalan operasyonlar o istasyonda yapılır.
  const gonder = async (x: Is, miktar: number, emirler: readonly number[], g: { statuId?: number | null; lotunIsi?: number } = {}) => {
    const b = (await s().tek<{ statu: number | null; parti: number; konum: number }>(
      'SELECT statu_id::int AS statu, parti_id::int AS parti, konum_id::int AS konum FROM stok_bakiye WHERE malzeme_id = $1 AND miktar >= $2 AND ($3::int IS NULL OR statu_id = $3) AND ($4::int IS NULL OR parti_id IN (SELECT p.id FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE r.uretim_emri_id = $4)) ORDER BY id LIMIT 1', [x.ham, miktar * 5, g.statuId ?? null, g.lotunIsi ?? null]))!;
    const kod = `BL-${randomUUID().slice(0, 6).toUpperCase()}`;
    const istasyon = (await s().tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) SELECT $1, $1, min(id), 'talasli' FROM is_merkezi RETURNING id", [kod]))!.id;
    await s().sorgu("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT min(id), $1, 'istasyon', $2 FROM stok_depo", [kod, istasyon]);
    await s().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [istasyon]);
    const c = await t.istek<{ teslim: { id: number; surum: number } }>('operator', 'POST', '/stok/teslimler/gonder', {
      malzemeId: x.ham, miktar: String(miktar * 5), statuId: b.statu, partiId: b.parti, kaynak: { konumId: b.konum }, hedef: { istasyonId: istasyon }, uretimEmriId: emirler[0], kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const al = async (parca = miktar): Promise<void> => {
      const a = await t.istek<object>('yonetici', 'POST', `/stok/teslimler/${String(c.govde.teslim.id)}/teslim-al`, { surum: c.govde.teslim.surum, alinan: String(parca * 5) });
      assert.equal(a.durum, 200, JSON.stringify(a.govde));
    };
    const tasi = async (isler: readonly number[]): Promise<void> => {
      for (const e of isler) {
        const makine = (await s().tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [`BL-M-${randomUUID().slice(0, 6).toUpperCase()}`, istasyon]))!.id;
        await s().sorgu("UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [e, makine, istasyon]);
        await s().sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [e, istasyon]);
      }
    };
    return { teslim: c.govde.teslim, al, tasi };
  };
  return { ...t, s, adla, isAc, isAcMiktarla, dagitOlcusuz, kolAyirOlcusuz, satirlar, tablo, denetle, olay, say, olcusuzSay, sirayla, dagit, plan, kolAyir, lotIdsi, lotNo, kartlaSay, kartlaBasla, hataliKartla, iptal, geriKat, gonder };
}
