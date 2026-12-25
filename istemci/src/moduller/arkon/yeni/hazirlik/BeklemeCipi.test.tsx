import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { arkonAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import type { Pkg } from './tipler.ts';

// 3131: bekletilen emrin (3050 a) paketleri Hazırlık'ta "Beklemede · neden" işaretiyle görünür; beklemeyen emirde işaret yok.
// Arkon deposu dosya içinde paylaşılır: kimlikler bu dosyaya özgüdür. Adlar uydurmadır (ORN-).

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const TESIS = { wcs: [{ id: 'TAL', name: 'ORN merkez' }], sts: [{ id: 'ORN-IST', name: 'ORN tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const paket = (id: string, no: string, emirId: number, isEmriId: number, bekletme?: string): Pkg => ({
  id, no, opType: 'cnc', st: {}, partNo: 'ORN-P', part: 'ORN parça', rev: 'A', op: 'Op 10', machine: 'ORN-IST', target: 40, cycle: 30,
  due: '', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [], status: 'published', version: 1, dirty: false,
  createdAt: 1, updatedAt: 2, by: 'ORN', publishedAt: 2, tmi: { emirId, isEmriId, opNo: 10, ...(bekletme ? { bekletme } : {}) },
} as Pkg);

describe('3131 Hazırlık bekleme işareti', () => {
  it('bekleyen emrin paketi nedeniyle işaretlenir, beklemeyen emrinkinde işaret yok', async () => {
    const a = paket('tmi-ie-bk1', 'ORN-UE-BK1', 71, 711, 'Malzeme bekleniyor'), b = paket('tmi-ie-bk2', 'ORN-UE-BK2', 72, 721);
    sunucuKur(YONETICI, { belgeler: { pkgs: [a, b].map((p) => ({ kimlik: p.id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    arkonAc('/arkon/hazirlik/tmi-ie-bk1');
    expect((await screen.findByTitle('Operatörde gizli; emir devam edince görünür.', {}, { timeout: 10000 })).textContent).toBe('Beklemede · Malzeme bekleniyor');
    cleanup();
    arkonAc('/arkon/hazirlik/tmi-ie-bk2');
    await screen.findByRole('heading', { level: 1, name: /ORN-UE-BK2/ }, { timeout: 10000 });
    expect(screen.queryByText(/Beklemede/)).toBeNull();
  }, 40000);
});
