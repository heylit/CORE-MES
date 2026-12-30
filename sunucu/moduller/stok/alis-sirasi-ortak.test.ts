// 5511'in ortak kurulumu: aynı sıra dört düzende koşar, sonuç dördünde de aynıdır. İşin ham maddesi OP 10'dadır, operasyonlar birlikte sürer.
// Lot akışı açıkken ham madde depodan işe teslimle verilir. Ayrı istasyonda OP 20 parçayı teslim almadan, OP 10'un istasyonundan sayar.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { gecisleriOku } from '../../../ekran-testleri/benzetim/denetci/kurallar/k23-parca-gecisi.ts';
import { type BasIsi, basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';
import { emirBaslat, emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { aileleriKarsilastir } from './gece-karsilastirma.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { lotAdlari } from './servis/baslatma-karti.ts';

export interface Duzen { ad: string; is: Pick<BasIsi, 'ayri' | 'lotlu'> }
export const DUZENLER: readonly Duzen[] = [
  { ad: 'lot akışı kapalı, aynı istasyon', is: {} },
  { ad: 'lot akışı kapalı, ayrı istasyon', is: { ayri: true } },
  { ad: 'lot akışı açık, aynı istasyon', is: { lotlu: true } },
  { ad: 'lot akışı açık, ayrı istasyon', is: { ayri: true, lotlu: true } },
];
// kart: lotun işin üzerindeki kartı; işe verilmemiş lotta yoktur.
export interface Lot { parti: number; kart: number | null }
// Hâlin [serbest, bekleyen, red] adedi.
export type Uclu = readonly [number, number, number];

// describe içinde bir kez çağrılır.
export function alisSirasiOrtami(onek: string) {
  const t = basOperasyonOrtami(onek);
  const acilan: number[] = [];
  const isAc = async (d: Duzen, g: BasIsi = {}): Promise<Emir> => {
    if (d.is.lotlu === undefined) await t.ayarla('stok.uretim-lotu-akisi', null);
    const e = await t.ac({ es: true, ...g, ...d.is });
    acilan.push(e.id);
    return e;
  };
  // Lot akışında ham maddenin partisi de işin olur: ürün, ham maddenin kartı dışında kalandır.
  const urun = async (e: Pick<Emir, 'id'>): Promise<number[]> => {
    const s = await t.o().vt.sorgu<{ q: string; m: number }>(
      'SELECT b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 GROUP BY 1', [e.id, t.yer.hm]);
    return ['serbest', 'karar_bekliyor', 'red'].map((q) => s.find((x) => x.q === q)?.m ?? 0);
  };
  const op10 = async (): Promise<number[]> => (await t.halde(10)).slice(0, 3);
  // Defter bakiyeyle, stok kayıtla tutar; hiçbir hareket parçayı izinsiz hâle geçirmez (ADR 0036). karsilastirma false: iş gece karşılaştırmasının dışındadır.
  const tutarli = async (karsilastirma = true): Promise<void> => {
    await t.defter();
    assert.deepEqual((await gecisleriOku(t.o().sahip)).filter((g) => g.fazla > 0n).map((g) => [g.hareket.id, g.islem, g.kalite, g.yer]), [], 'izinsiz geçiş');
    if (karsilastirma) assert.deepEqual((await t.o().vt.okumaTx((db) => aileleriKarsilastir(db, acilan))).filter((x) => x.neden !== null || x.farklar.length > 0), [], 'gece karşılaştırması');
  };
  // Ham maddesi henüz gelmemiş, OP 10'u malzemenin geleceği istasyonda olan iş; operasyonu deneme başlatır.
  const hamsizAc = async (lotlu: boolean, ortak?: Emir, adimlar?: 4): Promise<Emir> => {
    await t.ayarla('stok.uretim-lotu-akisi', lotlu ? true : null);
    if (ortak === undefined) await t.yeniFreze();
    const { id, konum } = t.yer.freze;
    return t.emirAc(35, { ist: { id, konum, makine: await t.makineEkle(id) }, parti: 0, ...(adimlar === undefined ? {} : { adimlar }) });
  };
  // Lot istasyona doğrudan ya da depodan işe teslimle (verilen) gelir. Lot akışında teslim, işin üretim lotunu doğurur: parti artık onundur. hal, lot geldikten
  // sonraki kalite kararıdır.
  const lotGetir = async (miktar: number, g: { hal?: 'sartli' | 'karar_bekliyor' | 'red'; verilen?: Emir; malzemeId?: number } = {}): Promise<Lot> => {
    const konumId = g.verilen === undefined ? t.yer.freze.konum : t.yer.depo.konum, malzemeId = g.malzemeId ?? t.yer.hm;
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar: String(miktar), konumId }] }));
    let lot: Lot = { parti: await t.ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [malzemeId]), kart: null };
    if (g.verilen !== undefined) {
      const { teslim } = await t.olur(t.istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId, miktar: String(miktar), statuId: null, partiId: lot.parti, kaynak: { konumId }, hedef: { istasyonId: t.yer.freze.id }, uretimEmriId: g.verilen.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
      }));
      await t.olur(t.istek('alan', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: String(miktar) }));
      lot = (await t.o().vt.tek<{ parti: number; kart: number }>(
        'SELECT coalesce(p.id, r.parti_id)::int AS parti, r.id::int AS kart FROM stok_refakat_partisi r LEFT JOIN stok_parti p ON p.refakat_partisi_id = r.id WHERE r.uretim_emri_id = $1 ORDER BY r.id DESC LIMIT 1', [g.verilen.id]))!;
    }
    if (g.hal !== undefined) await lotHali(lot, g.hal);
    return lot;
  };
  const lotHali = async (lot: Lot, hedef: 'sartli' | 'karar_bekliyor' | 'red'): Promise<void> => {
    const { id } = await t.kisi('yonetici');
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: lot.parti, hedef, aciklama: 'ORN karar' }));
  };
  // İşin terminalden başlatılması: kart verilmezse lotu sistem arar. okutuldu: kartı operatör okuttu.
  const baslat = async (e: Emir, lot: Lot | null, okutuldu: boolean): Promise<void> => {
    const op = await t.kisi('operator'), isEmriId = await t.isEmriNo(e.id, 10);
    await t.tx((db) => operatorTerminaliyle(db, () => emirBaslat(db, op, e.id, undefined, undefined, isEmriId, { refakatPartisiId: lot?.kart ?? null, gerekce: null, ...(okutuldu ? {} : { sistemden: true }) })));
  };
  // Malzemeli operasyonun sayımı. kart: sayımın taşıdığı lot; okutuldu değilse terminal onu istasyonda kendisi bulmuştur. Operatöre dönen uyarı döner.
  const hamdanSay = async (e: Emir, adet: number, g: { kart?: Lot; okutuldu?: true; hurda?: true; op?: number } = {}): Promise<string | null> => {
    const op = await t.kisi('operator'), isEmriId = await t.isEmriNo(e.id, g.op ?? 10);
    const neden = g.hurda === true ? { hurdaNedeniId: await t.ekle("SELECT id FROM hurda_nedeni WHERE kod = 'ORN-HN'") } : {};
    const govde = sayimGovdesi.parse({ tur: g.hurda === true ? 'hurda' : 'saglam', adet, ...neden, ...(g.kart === undefined ? {} : { refakatPartisiId: g.kart.kart }) });
    return (await t.tx((db) => operatorTerminaliyle(db, () => emirSayim(db, op, e.id, govde, { ilkParca: 'gerekmez', isEmriId, kartSistemden: g.kart !== undefined && g.okutuldu !== true })))).uyari;
  };
  // Lotun istasyonda kalan ham maddesi.
  const lottaKalan = async (lot: Lot): Promise<number> =>
    (await t.o().vt.tek<{ m: number }>('SELECT coalesce(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE parti_id = $1 AND statu_id IS NULL AND konum_id = $2', [lot.parti, t.yer.freze.konum]))!.m;
  const lotAdi = async (lot: Lot): Promise<string> => (await t.tx((db) => lotAdlari(db, [{ id: lot.kart! }])))[0]!;
  return { ...t, baslat, hamdanSay, hamsizAc, isAc, lotAdi, lotGetir, lotHali, lottaKalan, op10, tutarli, urun };
}
