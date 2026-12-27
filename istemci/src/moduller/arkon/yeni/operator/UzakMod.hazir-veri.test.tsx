import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { ArkonBaglamiKaynagi, type ArkonBaglami } from '../veri/baglam.ts';
import { bosIs } from './kurallar.ts';
import type { Is } from './tipler.ts';
import { UzakMod } from './UzakMod.tsx';

// 4214 (canlı hata): büyük ekranın 3B modeli hazır veriyi listeden değil tek belge okumasından alır. Okuma reddedilirse (çevrimdışı,
// silinmiş) hazır veri yok sayılır ve model yine istenir; ekran beklemede kalmaz. Paket ve bayt uydurmadır.
const model = vi.hoisted(() => ({ isle: vi.fn(async () => null) }));
vi.mock('../../../../ortak/cizim/model.ts', async (asil) => ({ ...(await asil<object>()), modelIsle: model.isle }));

afterEach(() => { cleanup(); model.isle.mockClear(); });

const HAZIR = { 'ozet+imza': { kind: 'step', fa: 2, V: {} } };
const pkg = {
  id: 'pk-deneme', version: 2, partNo: 'DN-1', rev: 'A', proje: '', primary: 'deneme.step',
  files: [{ kind: 'model', name: 'deneme.step', size: 3, bytes: new Uint8Array([1, 2, 3]) }],
} as unknown as Is['pkg'];
const is: Is = { ...bosIs({ l: 'Deneme' }), empty: false, no: 'UE-DENEME-1', op: 'Op 10 · Freze', part: 'Deneme parça', state: 'running', good: 1, target: 5, scrap: 0, pkg };
const ac = (get: (s: string, k: string) => Promise<unknown>) => {
  const depo = { DB: { get: vi.fn(get) }, coz: async <T,>(x: T) => x, Cache: { get: async () => null, put: async () => undefined } };
  render(
    <ArkonBaglamiKaynagi.Provider value={{ depo } as unknown as ArkonBaglami}>
      <UzakMod is={is} gorev={null} D={{ due: [], next: null, who: {}, why: {} }} since={null} istasyon="IST-DENEME" kalan={4} toplam={5} uyan={() => {}} />
    </ArkonBaglamiKaynagi.Provider>,
  );
  return depo;
};
const verilen = () => (model.isle.mock.calls.at(-1) as unknown[] | undefined)?.[4] as { derived?: unknown } | undefined;

describe('büyük ekran 3B hazır veriyi tek belgeden alır (4214)', () => {
  it('tek okumadaki hazır veri modele verilir', async () => {
    const depo = ac(async () => ({ id: 'pk-deneme', derived: HAZIR }));
    await waitFor(() => { expect(model.isle).toHaveBeenCalled(); });
    expect(depo.DB.get).toHaveBeenCalledWith('pkgs', 'pk-deneme');
    expect(verilen()?.derived).toEqual(HAZIR);
  });

  it('okuma reddedilince hazır veri yok sayılır, model yine istenir', async () => {
    ac(async () => { throw new Error('ağ yok'); });
    await waitFor(() => { expect(model.isle).toHaveBeenCalled(); });
    expect(verilen()?.derived).toBeNull();
  });
});
