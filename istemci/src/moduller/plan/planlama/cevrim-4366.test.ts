import { describe, expect, it } from 'vitest';
import { derle, girdiKur, planOku, plandanBitenler } from './motor/kurallar.ts';
import { adaySureleri } from './motor/cizelge/kurallar.ts';
import { ornekCalisma } from './motor/ornek.ts';
import { saatiSabitle } from './test-saati.ts';
import { sureAdedi } from './tipler.ts';

saatiSabitle(() => ornekCalisma());

// 4366 a: sayfadaki plan tahminleri (aday süresi, ufuk, alternatif sırası) motorun çevrim başına kuralını kullanır (engine.betik sureAdedi).
describe('4366 çevrim başına süre adedi', () => {
  it('adet çevrimdeki parça sayısının katına yukarı yuvarlanır; çevrimde parça yoksa ya da 1 ise adet aynen', () => {
    expect([sureAdedi(100, 30), sureAdedi(100, 130), sureAdedi(4, 10), sureAdedi(4, 12)]).toEqual([100, 200, 12, 12]);
    expect([sureAdedi(1, 10), sureAdedi(undefined, 10), sureAdedi(null, 10), sureAdedi(4, 0)]).toEqual([10, 10, 10, 0]);
  });

  it('aday süresi (çizelge) çevrim başına: 30 adet, 4\'lü çevrim -> 32 parçalık koşu; ayar değişmez', () => {
    const c = ornekCalisma(); const p = planOku(c); if (!p) throw new Error('plan yok');
    const j = c.D.siparisler.find((s) => s.id === '3');
    const adim = c.D.urunler.find((u) => u.id === j?.urun)?.rota?.find((x) => String(x.k) === '10');
    if (!j || !adim) throw new Error('örnek adım yok');
    expect(Number(j.adet)).toBe(30);
    const t0 = adaySureleri(c, derle(girdiKur(c, plandanBitenler(c, p))), '3.10')[0];
    adim.cevrimde = 4;
    const t1 = adaySureleri(c, derle(girdiKur(c, plandanBitenler(c, p))), '3.10')[0];
    expect([t1?.su, Number(((t1?.run ?? 0) / (t0?.run ?? 1)).toFixed(6))]).toEqual([t0?.su, Number((32 / 30).toFixed(6))]);
  });
});
