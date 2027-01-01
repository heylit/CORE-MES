// Alt iş ile üst işin sayımları, azaltmaları ve kararı istenen sırayla (5838, 5843). Kurulum ve u adımları alt-parca-karari-ortak.test.ts dosyasındadır; alt iş
// 1 sağlam yapmıştır. a+5 alt işin son operasyonunda ilk parça, a5 kararsız, a-2 azaltma (a+-2 kararsızın); kO kR alt işin kararı; u6: üst işin bütün
// operasyonları 6, u-6 hepsi geri; p8 q7 r3 tek tek OP 10, 20, 30'u; v4: iş iki partiye bölünür, u birincisi v ikincisi; g3 sağlam alt parçadan 3'ü işe yazılı teslimle gelir. Ürün: serbest/şartlı/bekler/kırmızı. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kararliAltParcaOrtami } from './alt-parca-karari-ortak.test.ts';

type Dizi = readonly [dizi: string, beklenen: string];
export const altParcaDizileri = (lotlu: boolean, ad: string, opler: number, diziler: readonly Dizi[]): void => { describe(`${ad} (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, { timeout: 280_000 }, () => {
  const t = kararliAltParcaOrtami(`alt_dizi_${String(opler)}_${ad.length.toString(36)}${lotlu ? 'l' : 'k'}`);
  for (const [dizi, beklenen] of diziler) test(dizi, async () => {
    const c = await t.temelKur(lotlu, { uretilen: 1, adet: 12, opler }), sira = [10, 20, 30].slice(0, opler), iz: string[] = [];
    await t.adimaSay(c.alt.is, 10, 8);
    const partiler = [c.ust.is];
    if (dizi.includes('v')) {
      const { altEmirIdleri } = await t.olur(t.istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(c.ust.is.id)}/partilere-dagit`, { surum: await t.surumu(c.ust.is.id), partiler: [{ adet: 6 }, { adet: 6 }] }));
      partiler.splice(0, 1, ...altEmirIdleri.map((id) => ({ ...c.ust.is, id })));
      for (const x of partiler) for (const op of sira) { await t.yeniFreze(); await t.kolMakinesi(x.id, op, c.ust.is.ist); }
    }
    for (const x of partiler) for (const op of sira) await t.adimaBasla(x, op);
    for (const o of dizi.split(' ')) {
      const a = /^a([+?]?)(-?\d)$/.exec(o), u = /^([uv])(-?)(\d)$/.exec(o), tek = /^([pqr])(-?\d)$/.exec(o);
      if (a) await t.adimaSay(c.alt.is, 20, Number(a[2]), a[1] !== '');
      else if (u) for (const op of u[2] === '-' ? [...sira].reverse() : sira) await t.adimaSay(partiler[u[1] === 'v' ? 1 : 0]!, op, Number(u[3]) * (u[2] === '-' ? -1 : 1));
      else if (tek) await t.adimaSay(c.ust.is, sira['pqr'.indexOf(tek[1]!)]!, Number(tek[2]));
      else if (o[0] === 'k') await t.kararVer(c.alt.is, 20, o === 'kO' ? 'onay' : 'ret');
      else if (o[0] === 'g') await t.teslimAl(await t.gonder(c, 'serbest', Number(o[1]), c.ust.is.id, { istasyonId: c.ust.yer.id }), Number(o[1]));
      else await t.adim(c, o);
      iz.push(`${o} ${await t.hal(c)}`);
    }
    assert.equal((await t.hal(c)).split(' ')[0], beklenen, iz.join(' | '));
    await t.defter();
  });
}); };
