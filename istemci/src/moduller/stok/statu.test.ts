import { describe, expect, it } from 'vitest';
import { araStok, cokRotalilar, statuEtiketi, urunSatiri } from './statu.ts';

// 4660 (kart 2, b): ara stok ham malzemesiyle okunur; rozet biten adımı ("OP 10 ✓ Torna (CNC) bitti"), sönük satır hangi ürün için. Veriler ORN-.
const S = { ad: 'OP 10 Torna (CNC)', malzemeNo: 'ORN-HM-1', urunKodu: 'ORN-FL-A', urunAd: 'ORN Flanş A', revizyon: 'B' };

describe('4660 ara stok gösterimi', () => {
  it('rozet OP no, işaret ve adım adıyla "bitti"; kısa rozet yalnız OP no ve işaret; alt satır ürün için', () => {
    expect(araStok(S)).toEqual({ urun: 'ORN Flanş A', rozet: 'OP 10 ✓ Torna (CNC) bitti', rota: null });
    expect(statuEtiketi(S)).toBe('OP 10 ✓ Torna (CNC) bitti · ORN Flanş A için');
  });
  it('ürün adı yoksa ürün kodu; ikisi de yoksa alt satır yazılmaz', () => {
    expect(araStok({ ...S, urunAd: null }).urun).toBe('ORN-FL-A');
    const eski = araStok({ ...S, urunAd: null, urunKodu: null });
    expect([eski.urun, urunSatiri(eski)]).toEqual([null, null]);
    expect(statuEtiketi({ ...S, urunAd: null, urunKodu: null })).toBe('OP 10 ✓ Torna (CNC) bitti');
  });
  it('OP no ile başlamayan ad ve yalnız OP no', () => {
    expect(araStok({ ...S, ad: 'Kaplama' }).rozet).toBe('✓ Kaplama bitti');
    expect(araStok({ ...S, ad: 'OP 30' }).rozet).toBe('OP 30 ✓ bitti');
  });
  it('rota harfi yalnız aynı malzeme ve ürünün birden çok rotası varken yazılır; satır kendi ürününü ve emrini verebilir', () => {
    expect(cokRotalilar([S, { ...S, ad: 'OP 20 Freze' }])(S)).toBe(false);
    const cok = cokRotalilar([S, { ...S, revizyon: 'A' }, { ...S, urunKodu: 'ORN-FL-C', revizyon: 'A' }]);
    expect(cok(S)).toBe(true);
    expect(cok({ ...S, urunKodu: 'ORN-FL-C', revizyon: 'A' })).toBe(false);
    expect(statuEtiketi(S, true)).toBe('OP 10 ✓ Torna (CNC) bitti · ORN Flanş A için · Rota B');
    expect(urunSatiri(araStok(S, true), 'ORN Flanş B', 'UE-000030')).toBe('ORN Flanş B için · UE-000030 · Rota B');
  });
});
