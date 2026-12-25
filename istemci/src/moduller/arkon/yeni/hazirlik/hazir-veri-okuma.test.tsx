import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, sunucuKur, YONETICI } from '../test-ortak.tsx';

// 4214 (canlı hata): paket listesi hazır çizim verisini (`derived`) taşımaz, sunucu her okumada megabaytlarca veri dönüyordu. Açılan
// paketin hazır verisi tek belge okumasıyla gelir ve görüntüleyiciye o verilir; model ekranda yeniden işlenmez. Paket ve bayt uydurmadır.
const model = vi.hoisted(() => ({ isle: vi.fn(async () => { throw new Error('deneme: model işlenmez'); }) }));
vi.mock('../../../../ortak/cizim/model.ts', async (asil) => ({ ...(await asil<object>()), modelIsle: model.isle }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); model.isle.mockClear(); });

const BAYT = [73, 83, 79, 45, 49, 48, 51, 48, 51];
const HAZIR = { 'ozet+imza': { kind: 'step', fa: 2, V: {}, D: { svg: '<g class="x"></g>', w: 10, h: 7, balloons: [] } } };
const PAKET = {
  id: 'tmi-ue-8', no: 'IE-DENEME-2', opType: 'cnc', st: {}, partNo: 'DN-2', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Freze', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '',
  files: [{ kind: 'model', name: 'deneme.step', size: BAYT.length, bytes: { $ta: 'u8', b: btoa(String.fromCharCode(...BAYT)) } }], primary: 'deneme.step',
  plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }], derived: HAZIR,
  status: 'published', version: 3, dirty: false, createdAt: 1, updatedAt: 2, by: 'Deneme',
};
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };

describe('Hazırlık: hazır çizim verisi listeden değil tek belgeden (4214)', () => {
  it('liste hazırsız istenir; resim açılınca hazır veri tek okumayla gelir ve görüntüleyiciye verilir', async () => {
    const istekler = sunucuKur(YONETICI, { belgeler: { pkgs: [{ kimlik: PAKET.id, surum: 1, govde: PAKET }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    arkonAc('/arkon/hazirlik/tmi-ue-8');
    await screen.findByRole('heading', { level: 1 }, { timeout: 10000 });
    const d = screen.getByRole('region', { name: 'İş paketi' });
    const adresler = vi.mocked(fetch).mock.calls.map(([a]) => String(a));
    expect(adresler.some((a) => /\/arkon\/belgeler\/pkgs\?hazirsiz=1$/.test(a))).toBe(true);
    fireEvent.click(within(d).getByRole('button', { name: /Çizim ve kontrol planı/ }));
    await waitFor(() => { expect(model.isle).toHaveBeenCalled(); }, { timeout: 10000 });
    expect(istekler.some((i) => i.yontem === 'GET' && i.yol === `/arkon/belgeler/pkgs/${PAKET.id}`)).toBe(true);
    const secenek = (model.isle.mock.calls[0] as unknown[] | undefined)?.[4] as { derived?: unknown } | undefined;
    expect(secenek?.derived).toEqual(HAZIR);
  }, 40000);
});
