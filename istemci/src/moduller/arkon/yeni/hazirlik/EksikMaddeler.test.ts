import { describe, expect, it } from 'vitest';
import { HAZIRLIK_MADDE_BILGISI } from '../../../uretim-emirleri/disari.ts';
import { MADDE_SIRASI } from './HazirlikTakibi.tsx';

describe('madde sırası', () => {
  it('sıra kaydı madde bilgisindeki bütün maddeleri kapsar; durduranlar önce', () => {
    expect(Object.keys(MADDE_SIRASI).sort()).toEqual(Object.keys(HAZIRLIK_MADDE_BILGISI).sort());
    const sirali = Object.entries(MADDE_SIRASI).sort((a, b) => a[1] - b[1]).map(([m]) => m);
    expect(sirali.slice(0, 3)).toEqual(['cnc', 'cizim', 'yayin']);
    expect(new Set(Object.values(MADDE_SIRASI)).size).toBe(sirali.length);
  });
});
