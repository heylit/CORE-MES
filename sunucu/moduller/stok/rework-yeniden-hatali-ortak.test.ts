import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DALLI, DUZ as DORT, gecKararOrtami, ONCULLU as DORT_ONCULLU } from './gec-karar-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5596: yeniden işlenmeye giden parça rework adımında yine hatalı ayrılır. Parça, ilk hatalı ayrıldığı operasyona gelen hâldedir: hurda kararı onu
// oradan düşer, karar beklerken ve reddedilince o hâlde durur. Veriler uydurmadır; her dosya kendi veritabanıyla koşar.
const uc = (r: Rota): Rota => ({ ...r, adimlar: r.adimlar.slice(0, 3) });
const DUZ = uc(DORT), ONCULLU = uc(DORT_ONCULLU);
type Satir = { kart: string; hal: string | null; kalite: string; m: number };
export function yenidenHataliDenemeleri(sema: string, lotlu: boolean): void {
  const t = gecKararOrtami(sema, lotlu);
  // Kalite başına miktar; OP 20'ye gelen işlenmemiş parça, dallıda ham madde. Toplam sıfırken bir lotta artı, lotsuzda eksi durmasın.
  const gelen = async (x: Is): Promise<Record<string, number>> => {
    assert.deepEqual(await t.o().sahip.sorgu('SELECT parti_id, statu_id, kalite_durumu, miktar FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [x.ham]), []);
    return Object.fromEntries((await t.durum(x) as Satir[]).filter((s) => s.kart === 'ham' && s.hal === (x.rota === DALLI ? null : '10')).map((s) => [s.kalite, s.m]));
  };
  const ayir = async (x: Is, ...adetler: number[]) => {
    if (x.rota !== DALLI) await t.say(x.id, 10, 9);
    return t.hataliylaBitir(x.id, 9 - adetler.reduce((a, b) => a + b, 0), ...adetler);
  };
  // Hatalının kolu yeniden işlenir ve rework adımında hepsi yine hatalı ayrılır.
  const yine = async (h: Awaited<ReturnType<typeof ayir>>[number], adet: number) => {
    await t.karar(h, 'rework');
    return t.hataliylaKolsuz(h.kol, adet);
  };
  for (const kanal of ['ret', 'terminal'] as const) {
    const ad = (r: Rota): string => `${r.ad}, ${kanal === 'ret' ? 'terminal dışı' : 'terminal'}`;
    for (const r of [DUZ, ONCULLU]) {
      for (const once of [false, true]) test(`${ad(r)}: 2 parça yine hatalı, hurda; karar iş bit${once ? 'tikten sonra' : 'meden'}`, async () => {
        const x = await t.isAc(r, kanal);
        const c = await yine((await ayir(x, 2))[0]!, 2);
        if (once) await t.kalaniSay(x.id, 7);
        await t.karar(c, 'hurda');
        assert.deepEqual(await gelen(x), {});
        if (!once) await t.kalaniSay(x.id, 7);
        await t.bitti(x, { serbest: 7 });
      });
      for (const k of ['kabul', 'sartli_kabul', 'rework'] as const) test(`${ad(r)}: 2 parça yine hatalı, ${k}; parça ilerler`, async () => {
        const x = await t.isAc(r, kanal);
        const [b] = await ayir(x, 2);
        await t.karar(await yine(b!, 2), k);
        assert.equal(Object.values(await gelen(x)).reduce((a, m) => a + m, 0), 10);
        await t.kalaniSay(b!.kol, 2);
        assert.deepEqual(await gelen(x), {});
        await t.kalaniSay(x.id, 9);
        await t.urun(x, { serbest: 9 });
      });
      // Akış kapalıyken şartlı parçanın payı ayrı işin konusudur (5549).
      for (const ilk of lotlu ? ['kabul', 'sartli_kabul'] as const : ['kabul'] as const) test(`${ad(r)}: ${ilk} edilmiş partiden ayrılan parça yine hatalı, hurda`, async () => {
        const x = await t.isAc(r, kanal);
        const [a] = await t.hataliylaBitir(x.id, 7, 2);
        await t.say(x.id, 20, 7);
        await t.karar(a!, ilk);
        const [b] = await t.hataliylaBitir(a!.kol, 1, 1);
        await t.karar(await yine(b!, 1), 'hurda');
        assert.deepEqual(await gelen(x), {});
        await t.kalaniSay(x.id, 8);
        await t.bitti(x, ilk === 'kabul' ? { serbest: 8 } : { serbest: 7, sartli: 1 });
      });
      test(`${ad(r)}: iki parti rework'te, birininki hurda; ötekinin parçası eksilmez`, async () => {
        const x = await t.isAc(r, kanal);
        const [a, b] = await ayir(x, 2, 3);
        await t.karar(b!, 'rework');
        await t.karar(await yine(a!, 2), 'hurda');
        assert.deepEqual(await gelen(x), { serbest: 15 });
        await t.kalaniSay(b!.kol, 3);
        await t.kalaniSay(x.id, 7);
        await t.bitti(x, { serbest: 7 });
      });
      for (const hatali of [1, 2]) test(`${ad(r)}: rework bitti, tekrar operasyonunda ${String(hatali)} parça yine hatalı, hurda`, async () => {
        const x = await t.isAc(r, kanal);
        const [b] = await ayir(x, 2);
        await t.karar(b!, 'rework');
        await t.say(b!.kol, undefined, 2);
        const c = hatali === 2 ? await t.hataliylaKolsuz(b!.kol, 2) : (await t.hataliylaBitir(b!.kol, 1, 1))[0]!;
        await t.karar(c, 'hurda');
        assert.deepEqual(await gelen(x), {});
        if (hatali === 1) await t.kalaniSay(b!.kol, 1);
        await t.kalaniSay(x.id, 9 - hatali);
        await t.bitti(x, { serbest: 9 - hatali });
      });
      test(`${ad(r)}: yine hatalı parça karar beklerken ve reddedilince kullanılabilir görünmez`, async () => {
        const x = await t.isAc(r, kanal);
        const c = await yine((await ayir(x, 2))[0]!, 2);
        // Akış kapalıyken lot yoktur: ilk ayrılmada da parça hâlinde serbest durur, sahibi işinin payıdır.
        assert.deepEqual(await gelen(x), lotlu ? { karar_bekliyor: 10 } : { serbest: 10 });
        await t.karar(c, 'red');
        assert.deepEqual(await gelen(x), lotlu ? { red: 10 } : { serbest: 10 });
        await t.kalaniSay(x.id, 7);
        await t.urun(x, { serbest: 7 });
      });
    }
    test(`${ad(DALLI)}: dalın ilk operasyonunun 2 parçası yine hatalı, hurda; kol arşive alınınca iş biter`, async () => {
      const x = await t.isAc(DALLI, kanal);
      const [b] = await ayir(x, 2);
      await t.karar(await yine(b!, 2), 'hurda');
      assert.deepEqual(await gelen(x), {});
      const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(b!.kol)}/arsive-al`, { surum: await t.surum(b!.kol), onay: true });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await t.kalaniSay(x.id, 7);
      await t.bitti(x, { serbest: 7 });
      assert.equal(await t.toplam(x.ikinci), 4);
    });
  }
  // İşin hepsi hatalıysa kol açılmaz; rework'ten sonra dağıtılan partide tekrar operasyonu kopyadır (5140). Rework'ün kendisinde ikinci kez
  // ayırmaya op numarası yetmez, parça tekrar operasyonunda ayrılır.
  const genis = (r: Rota): Rota => ({ ...r, adimlar: r.adimlar.map((a, i) => ({ ...a, op: [10, 50, 90][i]!, ...(a.oncul === undefined ? {} : { oncul: i === 0 ? [] : [[10, 50][i - 1]!] }) })) });
  for (const r of [genis(DUZ), genis(ONCULLU)]) for (const dagit of [false, true]) {
    test(`${r.ad}: dokuz parçanın hepsi yeniden işlendi${dagit ? ", 4 ve 5'e dağıtıldı" : ''}; tekrar operasyonunda yine hatalı, hurda`, async () => {
      const x = await t.isAc(r, 'ret');
      await t.say(x.id, 10, 9);
      await t.karar(await t.hataliylaKolsuz(x.id, 9), 'rework');
      await t.say(x.id, undefined, 9);
      const [a, b] = dagit ? await t.dagit(x.id, [4, 5]) as [number, number] : [null, x.id];
      await t.karar(await t.hataliylaKolsuz(b, a === null ? 9 : 5), 'hurda');
      assert.deepEqual(await gelen(x), a === null ? {} : { serbest: 20 });
      assert.deepEqual(t.uyarilar.splice(0), []);
    });
  }
}
