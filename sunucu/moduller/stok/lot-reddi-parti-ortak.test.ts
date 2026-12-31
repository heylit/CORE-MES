import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5293: partilere bölünmüş işte bir partinin parçası hatalı ayrılıp kapandıktan sonra öteki partinin lotu reddedilince lotun bütün parçası redde
// geçer. Partiler aynı istasyondadır; bir parça 5 kg. Dallı rotada ikinci dalın parçası 2 kg'dır. Veriler uydurmadır.
export type Rota = 'düz' | 'öncüllü' | 'dallı';
const DUZ: DalAdimi[] = [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }];
const ROTALAR: Record<Rota, DalAdimi[]> = {
  düz: DUZ,
  öncüllü: DUZ.map((a, i) => ({ ...a, oncul: i === 0 ? [] : [DUZ[i - 1]!.op] })),
  dallı: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 25, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [20, 25] }],
};
// Planlama kolu bitişten önceki bir adımda birleşir.
const birlesmeli = (r: Rota): DalAdimi[] => [...ROTALAR[r], { op: 40, ...(r === 'düz' ? {} : { oncul: [30] }) }];
type Karar = 'hurda' | 'kabul' | 'rework' | 'rework bitti' | 'karar bekler' | 'hatalı yok';
type Yer = 20 | 25 | 30;

// 'karar' bölümü öteki partinin kararına göre ret, 'sıra' bölümü sayım, ret ve kararın sırasıdır. [k, n]: denemeler sırayla n kısma dağıtılır, k'ncısı koşar.
export const lotReddiPartiDenemeleri = (rota: Rota, bolum: 'karar' | 'sıra', [kisim, kisimlar]: readonly [number, number] = [0, 1]): void => {
  const t = hataliElleOrtami(`stok_red_parti_${{ düz: 'duz', öncüllü: 'onculu', dallı: 'dalli' }[rota]}_${bolum === 'karar' ? 'karar' : 'sira'}_${kisim}`);
  let sirasi = 0;
  const dene = (ad: string, is: () => Promise<void>): void => { if (sirasi++ % kisimlar === kisim) test(ad, is); };
  before(() => t.kanalSec('terminal'));
  const say = async (e: number, adet: number, op: number): Promise<void> => t.say(e, adet, 0, op);
  // OP 30'dan önceki adımları bitmiş partiler; baskaIs: aynı istasyonda duran başka işin aynı parçası.
  const partiler = async (adetler: number[], { baskaIs = 0, adimlar = ROTALAR[rota] }: { baskaIs?: number; adimlar?: DalAdimi[] } = {}): Promise<{ k: Dizi & { hal: number }; p: number[] }> => {
    const adet = adetler.reduce((x, y) => x + y, 0);
    const k = await t.kur({ adimlar, adet, stok: String(5 * adet) });
    await say(k.id, adet, 10);
    const p = await t.dagit(k.id, adetler);
    for (const [i, e] of p.entries()) {
      await say(e, adetler[i]!, 20);
      if (rota === 'dallı') await say(e, adetler[i]!, 25);
    }
    // Bütün parça OP 20'den çıkmıştır; stoktaki tek hâl onunkidir.
    const hal = (await t.o().sahip.tek<{ id: number }>('SELECT statu_id AS id FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND miktar > 0', [k.ham]))!.id;
    if (baskaIs > 0) await t.o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + $3 WHERE malzeme_id = $1 AND statu_id = $2', [k.ham, hal, baskaIs]);
    return { k: { ...k, hal }, p };
  };
  // Hatalı ayrılan parça sayılmadan önce girdidedir: OP 30 başlar, sayım yazılmadan ayrılır.
  const hataliKapat = async (e: number, karar: Karar, adet = 1): Promise<number | null> => {
    if (karar === 'hatalı yok') return null;
    const h = await t.hataliylaKolsuz(e, adet);
    if (karar === 'hurda' || karar === 'kabul') await t.karar(h, karar);
    if (karar === 'rework' || karar === 'rework bitti') await t.karar(h, 'rework');
    if (karar === 'rework bitti') await t.kalaniSay(h.kol, adet);
    return h.kol;
  };
  const lot = async (e: number, op: Yer) => {
    const adim = (await t.o().sahip.tek<{ id: number; ist: number }>('SELECT id, istasyon_id AS ist FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!;
    return { uretimEmriId: e, isEmriId: adim.id, istasyonId: adim.ist, kisiId: t.kim('yonetici').id, lotNo: 'ORN-LOT' };
  };
  const ret = async (e: number, adet: number, op: Yer = 30): Promise<string> => {
    const g = await lot(e, op);
    return t.tx((db) => istasyonLotKarari(db, { ...g, karar: 'ret', adet: String(adet) }));
  };
  // OP 20'den çıkmış parça, kalitesine göre; ikinci: dallı rotada OP 25'in parçası.
  const stok = async (k: Dizi & { hal: number }): Promise<Record<string, number>> => Object.fromEntries((await t.o().sahip.sorgu<{ ad: string; m: number }>(
    `SELECT CASE WHEN malzeme_id = $1 THEN '' ELSE 'ikinci ' END || kalite_durumu AS ad, sum(miktar)::float8 AS m FROM stok_bakiye
      WHERE (malzeme_id = $1 AND statu_id = $3) OR (malzeme_id = $2 AND statu_id IS NOT NULL) GROUP BY 1 HAVING sum(miktar) <> 0 ORDER BY 1`, [k.ham, k.ikinci, k.hal])).map((x) => [x.ad, x.m]));
  // red ve serbest: parça sayısı. Dallı rotada OP 30'un girdisi iki dalın da parçasıdır; OP 20 ve OP 25 lotu yalnız kendi dalınınkidir.
  const beklenen = (red: number, serbest: number, op: Yer = 30): Record<string, number> => {
    const [ilkRed, ikinciRed] = [op === 25 ? 0 : red, op === 20 ? 0 : red];
    const satirlar: [string, number][] = [['red', 5 * ilkRed], ['serbest', 5 * (red + serbest - ilkRed)], ...(rota === 'dallı' ? [['ikinci red', 2 * ikinciRed], ['ikinci serbest', 2 * (red + serbest - ikinciRed)]] as [string, number][] : [])];
    return Object.fromEntries(satirlar.filter(([, m]) => m !== 0));
  };

  if (bolum === 'karar') for (const op of rota === 'dallı' ? [20, 25, 30] as const : [20, 30] as const) for (const karar of ['hurda', 'kabul', 'rework', 'rework bitti', 'karar bekler', 'hatalı yok'] as const) {
    dene(`OP ${String(op)} lotu; öteki partinin parçası: ${karar}`, async () => {
      const { k, p: [a, b] } = await partiler([3, 2]);
      await hataliKapat(a!, karar);
      assert.equal(await ret(b!, 2, op), '2');
      const duran = karar === 'hurda' || karar === 'kabul' || karar === 'rework bitti' ? 2 : 3;
      assert.deepEqual(await stok(k), beklenen(2, duran, op));
    });
  }
  if (bolum === 'karar') return;
  for (const bitti of [true, false]) dene(`planlamanın öteki partiden ayırdığı kol parçasını almışken ret; kol ${bitti ? 'bitmiş' : 'sürüyor'}`, async () => {
    const { k, p: [a, b] } = await partiler([4, 2], { adimlar: birlesmeli(rota) });
    const c = await t.istek<{ altEmirId: number }>('planlama', 'POST', `/adimli-emirler/${String(a)}/bol`, { adimSira: rota === 'dallı' ? 4 : 3, adet: 2, birlesmeOpNo: 40, surum: await t.surum(a!) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kol = c.govde.altEmirId;
    await t.makineVer(kol);
    if (bitti) await say(kol, 2, 30);
    else await t.basla(kol, 30);
    assert.equal(await ret(b!, 2), '2');
    assert.deepEqual(await stok(k), beklenen(2, bitti ? 2 : 3));
  });
  dene('yeniden işlenen parça sonraki adımda hatalı ayrılıp hurda olmuşken ret', async () => {
    const { k, p: [a, b] } = await partiler([4, 2]);
    const kol = (await hataliKapat(a!, 'rework', 2))!;
    await t.say(kol, 2);
    await t.karar(await t.hataliylaKolsuz(kol, 1), 'hurda');
    assert.equal(await ret(b!, 2), '2');
    assert.deepEqual(await stok(k), beklenen(2, 3));
  });
  dene('partinin kendi lotu: ayrılan parçası dışında kalanı kızarır; iki kolu varken de', async () => {
    const { k, p: [a] } = await partiler([5, 2]);
    await hataliKapat(a!, 'hurda');
    const h = await t.hatali(a!, 1);
    await t.karar(h, 'rework');
    assert.equal(await ret(a!, 3), '3');
    assert.deepEqual(await stok(k), beklenen(3, 3), 'reworkteki parça ve öteki partinin iki parçası serbest kalır');
  });
  // Bir parçası sayılmış, biri hurdaya ayrılmış partinin OP 20'den çıkmış tek parçası kalır; lot iki parçalıktır.
  dene('partinin kendi lotunda eksik parça öteki partininkiyle tamamlanmaz', async () => {
    const { k, p: [a] } = await partiler([3, 2]);
    await t.basla(a!, 30);
    await t.karar(await t.hatali(a!, 1), 'hurda');
    assert.equal(await ret(a!, 2, 20), '1');
    assert.deepEqual(await stok(k), beklenen(1, 2, 20));
  });
  for (const sirasi of ['önce öteki', 'önce ayıran'] as const) dene(`iki lot art arda reddedilir: ${sirasi}`, async () => {
    const { k, p: [a, b] } = await partiler([3, 2]);
    await hataliKapat(a!, 'hurda');
    for (const e of sirasi === 'önce öteki' ? [b!, a!] : [a!, b!]) assert.equal(await ret(e, 2), '2');
    assert.deepEqual(await stok(k), beklenen(4, 0));
  });
  dene('reddedilen lot yeniden sunulup kabul edilince iki parça da serbeste döner', async () => {
    const { k, p: [a, b] } = await partiler([3, 2]);
    await hataliKapat(a!, 'hurda');
    assert.equal(await ret(b!, 2), '2');
    const g = await lot(b!, 30);
    assert.deepEqual(await t.tx((db) => yenidenSunulanLotuKabulEt(db, { ...g, lotNo: 'ORN-LOT-2', adet: '2', redler: ['ORN-LOT'] })), { serbest: '2', uyari: null });
    assert.deepEqual(await stok(k), beklenen(0, 4));
  });
  // Koruma yalnız başka işin parçası da duruyorsa ölçülür: yoksa payından fazlasını alanın eksiği bakiyede zaten görünür.
  dene('payından fazlasını alan partinin fazlası öteki partinin reddinden düşülür; başka işin parçası kızarmaz', async () => {
    const { k, p: [a, b] } = await partiler([3, 2], { baskaIs: 20 });
    await t.basla(a!, 30);
    await t.karar(await t.hatali(a!, 1), 'hurda');
    await t.sayimYaz(a!, 2);
    assert.equal(await ret(b!, 2), '1');
    const { red, serbest } = await stok(k);
    assert.deepEqual({ red, serbest }, { red: 5, serbest: 20 });
  });
  dene('fazla sayım geri alınınca lotun hepsi kızarır', async () => {
    const { k, p: [a, b] } = await partiler([3, 2], { baskaIs: 20 });
    await t.basla(a!, 30);
    const h = await t.hatali(a!, 1);
    await t.sayimYaz(a!, 2);
    await t.karar(h, 'hurda');
    await t.sayimYaz(a!, -1);
    assert.equal(await ret(b!, 2), '2');
    const { red, serbest } = await stok(k);
    assert.deepEqual({ red, serbest }, { red: 10, serbest: 20 });
  });
  dene('ret ile öteki partinin hurda kararı aynı anda', async () => {
    const { k, p: [a, b] } = await partiler([3, 2]);
    const h = await t.hataliylaKolsuz(a!, 1);
    const [adet] = await Promise.all([ret(b!, 2), t.karar(h, 'hurda')]);
    assert.equal(adet, '2');
    assert.deepEqual(await stok(k), beklenen(2, 2));
  });
  for (const hatali of ['hatalı yok', 'hurda'] as const) dene(`üç partide bir partinin fazlası iki kardeşin lotundan bir kez düşer; ${hatali}`, async () => {
    const { k, p: [a, b, c] } = await partiler([3, 2, 2], { baskaIs: 20 });
    await t.basla(a!, 30);
    if (hatali === 'hurda') await t.karar(await t.hatali(a!, 1), 'hurda');
    await t.sayimYaz(a!, hatali === 'hurda' ? 2 : 3);
    // İstasyonda ailenin üç parçası, yanında başka işin dört parçası duruyor.
    assert.equal(await ret(b!, 2), '2');
    assert.equal(await ret(c!, 2), '1');
    const { red, serbest } = await stok(k);
    assert.deepEqual({ red, serbest }, { red: 15, serbest: 20 });
  });
  if (rota === 'düz') dene('parçalar teslimle sonraki adımın ortak istasyonuna geçmişken oradaki parçanın hepsi kızarır', async () => {
    const { k, p } = await partiler([3, 2], { adimlar: ROTALAR.düz.map((a) => (a.op === 30 ? { ...a, ayriIstasyon: true } : a)) });
    await t.o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri x SET makine_id = a.makine_id, istasyon_id = a.istasyon_id FROM uretim_emirleri_is_emri a
      WHERE a.uretim_emri_id = $1 AND a.op_no = 30 AND x.op_no = 30 AND x.uretim_emri_id = ANY($2)`, [k.id, p]);
    for (const [i, adet] of [3, 2].entries()) {
      const { istasyonId } = await lot(p[i]!, 30);
      const g = await t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: k.ham, miktar: String(5 * adet), statuId: k.hal, partiId: null, kaynak: { konumId: k.konum }, hedef: { istasyonId }, uretimEmriId: p[i], kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
      });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      const al = await t.istek('yonetici', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(5 * adet) });
      assert.equal(al.durum, 200, JSON.stringify(al.govde));
    }
    await hataliKapat(p[0]!, 'hurda');
    assert.equal(await ret(p[1]!, 2), '2');
    assert.deepEqual(await stok(k), beklenen(2, 2));
  });
  if (rota === 'düz') dene('üçten az üyeli ailede birim ayrıca okunmaz', async () => {
    const k = await t.kur({ adimlar: ROTALAR[rota], adet: 2, stok: '10' });
    await say(k.id, 2, 10);
    await say(k.id, 2, 20);
    const g = await lot(k.id, 30);
    const oku = (e: typeof g): Promise<number> => t.tx(async (db) => {
      let n = 0;
      // Kopya db'de kayıt noktası açılmaz: sayan sorgu, transaction'ın kendi db'sine takılır.
      const { sorgu } = db;
      Object.assign(db, { sorgu: ((metin, d) => { if (metin.includes('ayrildigiEmirId')) n += 1; return sorgu(metin, d); }) satisfies Db['sorgu'] });
      await istasyonLotKarari(db, { ...e, karar: 'ret', adet: '2' });
      return n;
    });
    assert.equal(await oku(g), 0);
  });
};
