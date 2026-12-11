import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ComponentProps } from 'react';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import type * as Arayuz from '../../../../ortak/arayuz/index.ts';
import type { Pkg } from './tipler.ts';

// 4387: Hazırlık listesi büyükken paket panelinde yazmak her tuşta tabloyu baştan çizip ekranı saniyelerce kilitliyordu.
// Tablo yalnız kendi verisi değişince çizilir: paket panelinde yazarken (kayıt yarım saniye sonra) tablo yeniden çizilmez ve
// çekmece açıkken listenin inert'i her tuşta kalkıp gelmez (gelince bütün hücrelerin stili yeniden hesaplanıyordu).
const cizim = vi.hoisted(() => ({ n: 0 }));
vi.mock('../../../../ortak/arayuz/index.ts', async (asil) => {
  const m = await asil<typeof Arayuz>();
  const Sayan = (o: ComponentProps<typeof m.Tablo>) => { if (o.etiket === 'Hazırlık listesi') cizim.n += 1; return createElement(m.Tablo, o); };
  return { ...m, Tablo: Sayan };
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const TESIS = { wcs: [{ id: 'TAL', name: 'ORN merkez' }], sts: [{ id: 'ORN-IST', name: 'ORN tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const paket = (id: string, opNo: number, isEmriId: number): Pkg => ({
  id, no: 'ORN-UE-C', opType: 'cnc', st: {}, partNo: 'ORN-P', part: 'ORN parça', rev: 'A', op: `Op ${String(opNo)}`, machine: 'ORN-IST', target: 40, cycle: 30,
  due: '', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [], status: 'draft', version: 1, dirty: false,
  createdAt: 1, updatedAt: 2, by: 'ORN', publishedAt: 2, tmi: { emirId: 7, isEmriId, opNo },
} as Pkg);

describe('4387 Hazırlık listesi çizimi', () => {
  it('paket panelinde not yazarken liste tablosu yeniden çizilmez, listenin inert özelliği yerinde kalır', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('min-width: 1024px'), media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
    const a = paket('tmi-ie-C1', 10, 1), b = paket('tmi-ie-C2', 20, 2);
    sunucuKur(YONETICI, {
      belgeler: { pkgs: [a, b].map((p) => ({ kimlik: p.id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] },
      uclar: { 'GET /adimli-emirler/hazirlik-ozeti': { emirler: [] } },
    });
    arkonAc('/arkon/hazirlik');
    const t = await screen.findByRole('table', { name: 'Hazırlık listesi' }, { timeout: 10000 });
    await waitFor(() => { expect(t.querySelector('[data-satir^="p:"]')).not.toBeNull(); }, { timeout: 10000 });
    fireEvent.click(t.querySelector<HTMLElement>('[data-satir="p:tmi-ie-C1"] button.tc-ay2-takip-op')!);
    const bolum = await screen.findByRole('dialog', { name: 'İş paketi' }, { timeout: 10000 });
    const not = await waitFor(() => { const x = bolum.querySelector('textarea'); expect(x).not.toBeNull(); return x!; }, { timeout: 10000 });
    await waitFor(() => { expect(within(bolum).getByRole('heading', { level: 1 }).textContent).toContain('ORN-UE-C'); });
    // 4392: açık paketin satırı ve emir satırı biçimini :has yerine satır türünden alır.
    expect(t.querySelector('[data-satir="p:tmi-ie-C1"]')!.getAttribute('data-tur')).toBe('op guncel');
    expect(t.querySelector('[data-satir^="e:"]')!.getAttribute('data-tur')).toBe('emir');
    const liste = screen.getByRole('complementary', { hidden: true, name: 'İş paketleri' });
    await waitFor(() => { expect(liste.hasAttribute('inert')).toBe(true); });
    const inertDegisimi: MutationRecord[] = [];
    const gozcu = new MutationObserver((l) => { inertDegisimi.push(...l); });
    gozcu.observe(liste, { attributes: true, attributeFilter: ['inert'] });
    const once = cizim.n;
    for (const metin of ['O', 'OR', 'ORN', 'ORN ', 'ORN n']) fireEvent.change(not, { target: { value: metin } });
    expect((not as HTMLTextAreaElement).value).toBe('ORN n');
    expect(cizim.n).toBe(once);
    inertDegisimi.push(...gozcu.takeRecords());
    gozcu.disconnect();
    expect(inertDegisimi.length).toBe(0);
    expect(liste.hasAttribute('inert')).toBe(true);
  }, 40000);
});
