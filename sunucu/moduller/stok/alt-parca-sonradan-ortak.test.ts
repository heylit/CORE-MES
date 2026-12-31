// 5834: alt parçaya sonradan verilen karar, onu kararını beklerken saymış üst işin parçasına ve ürününe de işler.
// Dizinin yazımı alt-parca-karari-ortak'tadır; baştaki sayı alt işin sağlam adedidir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kararliAltParcaOrtami } from './alt-parca-karari-ortak.test.ts';

const DIZILER: readonly (readonly [string, string])[] = [
  ['0 G u10+6 u20+6 u30+6 Aonay', '6/0/0/0'], ['0 G u10+6 u20+6 u30+6 Aret', '0/0/0/6'],
  ['0 u10+6 u20+6 u30+6 Aonay', '6/0/0/0'], ['0 u10+6 u20+6 u30+6 Aret', '0/0/0/6'],
  ['0 G u10+6 u20+6 u30+3 Aonay u30+3', '6/0/0/0'], ['0 G u10+6 u20+6 u30+3 Aret u30+3', '0/0/0/6'],
  ['0 u10+6 u20+6 u30+3 Aonay u30+3', '6/0/0/0'], ['0 u10+6 u20+6 u30+3 Aret u30+3', '0/0/0/6'],
  ['1 G u10+6 u20+6 u30+6 Aret', '1/0/0/5'], ['1 u10+6 u20+6 u30+6 Aret', '1/0/0/5'], ['1 u10+6 u20+6 u30+6 Aonay', '6/0/0/0'],
  ['0 G u10+4 u20+4 u30+4 Aonay', '4/0/0/0'], ['0 G u10+4 u20+4 u30+4 Aret', '0/0/0/4'], ['0 u10+4 u20+4 u30+4 Aret', '0/0/0/4'],
  ['0 G u10?6 u20+6 u30+6 Aonay', '0/0/6/0'], ['0 G u10?6 u20+6 u30+6 Aonay Uonay', '6/0/0/0'], ['0 G u10?6 u20+6 u30+6 Aonay Uret', '0/0/0/6'], ['0 G u10?6 u20+6 u30+6 Uonay Aonay', '6/0/0/0'],
  ['0 u10?6 u20+6 u30+6 Aonay Uonay', '6/0/0/0'], ['0 u10?6 u20+6 u30+6 Uonay Aret', '0/0/0/6'], ['0 G u10?6 u20+6 u30+6 Aret', '0/0/0/6'],
  ['0 u10+4 Aret u10+2 u20+6 u30+6', '0/0/0/6'], ['0 u10+4 Aonay u10+2 u20+6 u30+6', '6/0/0/0'],
  ['0 G u10+6 h10+1 u20+5 u30+5 Aret', '0/0/0/5'], ['0 G u10+6 h10+1 u20+5 u30+5 Aonay', '5/0/0/0'],
  ['0 u30+3 u10+6 u20+6 Aonay u30+3', '6/0/0/0'], ['0 u30+3 u10+6 u20+6 Aret u30+3', '0/0/0/6'], ['0 u30+3 u10+6 u20+6 u30+3 Aonay', '6/0/0/0'],
  ['0 G u10+6 u20+6 u30+6 Aret u30-2 u30+2', '0/0/0/6'], ['0 G u10+6 u20+6 u30+6 Aonay u30-2 u30+2', '6/0/0/0'], ['0 u10+6 u20+6 u30+6 Aonay u30-6 u20-6 u10-6 u10+6 u20+6 u30+6', '6/0/0/0'],
  // İşin kendi ilk parçası beklerken taşınmadan sayılan şartlı alt parça şartını korur.
  ['0 Asartli u10?3 u10+3 u20+6 u30+6 Uonay', '0/6/0/0'], ['0 u10+6 u20+6 u30+6 Asartli', '0/6/0/0'],
  // Sırasız sayım: reddedilmiş alt parça, işin kendi ilk parçası da reddedilince ya da onaylanınca serbest kalmaz.
  ['1 u20+4 u30+3 G u10?3 u30+3 u10+1 Aret Uret u10+2 u20+2', '1/0/0/5'], ['0 G Aret u10+2 u20+3 u10+3 u30+4 u30+1 u10?1 u30+1 u20+2 u20+1 Uonay', '0/0/0/6'],
];

export const sonradanKararDizileri = (lotlu: boolean): void => { describe(`alt parçaya sonradan verilen karar, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const { adim, defter, hal, kur } = kararliAltParcaOrtami(`alt_parca_sonradan_${lotlu ? 'l' : 'k'}`);
  for (const [dizi, beklenen] of DIZILER) test(dizi, async () => {
    const [saglam, ...adimlar] = dizi.split(' '), c = await kur(lotlu, Number(saglam)), iz: string[] = [];
    for (const o of adimlar) { await adim(c, o); iz.push(`${o}: ${await hal(c)}`); }
    assert.equal((await hal(c)).split(' ')[0], beklenen, iz.join(' | '));
    await defter();
  });
}); };
