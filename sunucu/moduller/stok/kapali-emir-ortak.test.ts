// Kapanmış işin eksisini ölçen testlerin (kapali-emir-eksisi, kapali-is-satiri) ortak kurulumu. Rota: OP 10 torna, OP 20 freze, OP 30. Veriler uydurmadır.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { kararEksisiOrtami, type Emir, type Teslim, type Yer } from './karar-eksisi-ortak.test.ts';
import { depoGozu, LOT_KOSUSU } from './lot-akisi-ortak.test.ts';
import { kaynakPaylari } from './servis/rezerv-emri.ts';

// describe içinde bir kez çağrılır; her testten önce yeni hammadde ve freze açar.
export function kapaliEmirOrtami(onek: string) {
  const ortak = kararEksisiOrtami(onek);
  const { yer, basla, bitir, ekle, emirAc, istasyon, istek, makineEkle, o, olur, say, statu, yeniFreze } = ortak;
  beforeEach(yeniFreze);

  const lotAc = async (konum: number, miktar: number): Promise<number> => {
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: String(miktar), konumId: LOT_KOSUSU ? await depoGozu(o().sahip) : konum }] }));
    return ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]);
  };
  const durumYaz = (id: number, d: 'iptal' | 'bitti' | 'basladi') => o().sahip.tx(async (db: Db) => {
    await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await db.sorgu("UPDATE uretim_emri SET durum = $2, baslama = COALESCE(baslama, now()), bitis = CASE WHEN $2 = 'bitti' THEN now() END, saglam_adet = CASE WHEN $2 = 'bitti' THEN adet END, iptal = CASE WHEN $2 = 'iptal' THEN now() END WHERE id = $1", [id, d]);
    await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
  });
  // Aynı istasyonda birden çok iş açık kalabilsin; OP 10'u bitmiş, parçası tornada duran iş.
  const isAc = async (adet: number, ist: Yer, parti: number, uretilen: readonly number[] = [adet], adimlar?: 4): Promise<Emir> => {
    const e = await emirAc(adet, { ist, parti, ...(adimlar === undefined ? {} : { adimlar }) });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 10', [e.id, await makineEkle(ist.id)]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no > 10', [e.id, await makineEkle(yer.freze.id)]);
    await basla(e.id);
    for (const n of uretilen) await say(e.id, n);
    await bitir(e.id);
    return e;
  };
  const almadanSay = async (e: Emir, adet: number): Promise<void> => { await basla(e.id); await say(e.id, adet); };
  // A parçasını almadan sayıp kapanır, parçası tornada kalır; tornadaki kalan parça açık B'ye ayrılmıştır. ayriLot: B'nin parçası başka lottadır.
  const kapaliVeAcik = async (g: { a?: number; b?: number; sayilan?: number; ayriLot?: true; durum?: 'iptal' | 'bitti' } = {}) => {
    const [an, bn] = [g.a ?? 1, g.b ?? 3];
    const ist = await istasyon('talasli');
    const l1 = await lotAc(ist.konum, g.ayriLot ? an : an + bn);
    const l2 = g.ayriLot ? await lotAc(ist.konum, bn) : l1;
    const a = await isAc(an, ist, l1);
    const b = await isAc(bn, ist, l2);
    await almadanSay(a, g.sayilan ?? an);
    await durumYaz(a.id, g.durum ?? 'bitti');
    return { a, b, ist, l1: LOT_KOSUSU ? a.parti : l1, l2: LOT_KOSUSU ? b.parti : l2 };
  };
  const yolla = (e: number, miktar: number, partiId: number, kaynak: { istasyonId: number } | { konumId: number }, g: { hedef?: number; emirsiz?: true; op?: 10 | 20 } = {}) =>
    istek<{ teslim: Teslim }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: yer.hm, miktar: String(miktar), statuId: statu.get(g.op ?? 10), partiId, kaynak, hedef: { istasyonId: g.hedef ?? yer.freze.id }, uretimEmriId: g.emirsiz ? null : e, kartOnayi: true, not: null,
      kaynakKimligi: randomUUID() });
  const gecti = async (c: ReturnType<typeof yolla>): Promise<Teslim> => (await olur(c)).teslim;
  // 0: eksisi duran işte 5000 iletisi, eksisi kapanmış işte bugünkü rezerve iletisi.
  const ret = async (c: Promise<{ durum: number; govde: { mesaj?: string } }>, kalan: number): Promise<void> => {
    const r = await c;
    const beklenen = kalan === 0 ? [' buradaki parça onun eksiğini kapatmaz.', "Bu statüde başka emirlere ayrılmamış 0 var; fazlası rezerveli; rezerveyi Stok Merkezi'nde depo ya da müdür kaldırır."] : [` eksiğini kapatmak için buradan en çok ${String(kalan)} gönderilir.`];
    assert.deepEqual([r.durum, beklenen.includes(r.govde.mesaj?.replace(/^Bu iş (bitti|iptal edildi);/, '') ?? '')], [400, true], JSON.stringify(r.govde));
  };
  const bakiye = async (konum: number, partiId: number | null, op = 10, kalite = 'serbest'): Promise<number> => Number((await o().vt.tek<{ m: string }>(
    'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id IS NOT DISTINCT FROM $3::int AND statu_id = $4 AND kalite_durumu = $5', [yer.hm, konum, partiId, statu.get(op), kalite]))!.m);
  const ayrilan = async (e: number, op = 10): Promise<number> => Number((await o().vt.tek<{ m: string }>(
    'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND statu_id = $3', [yer.hm, e, statu.get(op)]))!.m);
  const rezerve = (e: number, m: number) => o().sahip.sorgu('UPDATE stok_rezerve SET miktar = $4 WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND statu_id = $3', [yer.hm, e, statu.get(10), m]);
  // Satırın ekrandaki payları: [emir, miktar]; hiçbir açık emre ayrılmayan null.
  const paylar = async (partiId: number, konumId: number): Promise<[number | null, number][]> => {
    const y = await o().vt.tek<{ m: string }>("SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_teslim WHERE durum = 'yolda' AND malzeme_id = $1 AND kaynak_konum_id = $2 AND parti_id = $3", [yer.hm, konumId, partiId]);
    const k = { malzemeId: yer.hm, statuId: statu.get(10)!, konumId, partiId, serbest: String(await bakiye(konumId, partiId) - Number(y!.m)) };
    return Number(k.serbest) <= 0 ? [] : (await kaynakPaylari(o().vt, [k]))(k).filter((x) => x.miktar > 0n).map((x) => [x.uretimEmriId, Number(x.miktar) / 1000]);
  };
  // Ortak lot okutulur; emir bitmiş A'dır.
  const okut = async (a: number, l: number, ist: Yer, miktar: number, emir: number | null = a) => istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/teslim-kutusu/okutarak-al', {
    kod: `LOT:${(await o().vt.tek<{ n: string }>('SELECT lot_no AS n FROM stok_parti WHERE id = $1', [l]))!.n}`, yerKodu: (await o().vt.tek<{ k: string }>('SELECT kod AS k FROM stok_konum WHERE id = $1', [ist.konum]))!.k,
    istasyonId: yer.freze.id, partiId: l, statuId: statu.get(10), miktar: String(miktar), uretimEmriId: emir, kaynakKimligi: randomUUID() });

  return { ...ortak, almadanSay, ayrilan, bakiye, durumYaz, gecti, isAc, kapaliVeAcik, lotAc, okut, paylar, ret, rezerve, yolla };
}
