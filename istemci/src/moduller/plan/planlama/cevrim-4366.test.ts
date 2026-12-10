import { describe, expect, it } from 'vitest';
import { sureAdedi } from './tipler.ts';

// 4366 a: sayfadaki plan tahminleri (aday süresi, ufuk, alternatif sırası) motorun çevrim başına kuralını kullanır (engine.betik sureAdedi).
describe('4366 çevrim başına süre adedi', () => {
  it('adet çevrimdeki parça sayısının katına yukarı yuvarlanır; çevrimde parça yoksa ya da 1 ise adet aynen', () => {
    expect([sureAdedi(100, 30), sureAdedi(100, 130), sureAdedi(4, 10), sureAdedi(4, 12)]).toEqual([100, 200, 12, 12]);
    expect([sureAdedi(1, 10), sureAdedi(undefined, 10), sureAdedi(null, 10), sureAdedi(4, 0)]).toEqual([10, 10, 10, 0]);
  });
});
