import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, OPERATOR, sunucuKur, type Deneme } from '../test-ortak.tsx';
import { isimYokNotu, listedekiIs } from './IsimYok.tsx';
import type { Is } from './tipler.ts';

// 5148 D4: işini listede bulamayan operatör vardiya amirine haber verir. Paket ve adlar uydurmadır.
beforeEach(() => { Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true }); Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true }); });
afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear();
  Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
});

interface Satir { phase: string; team: string; note?: string; callId: string }
const paket = (machine: string, n: number) => ({
  id: `ie-${machine}-${String(n)}`, no: `UE-ORN-70${String(n)}`, opType: 'cnc', st: {}, partNo: `ORN-P-${String(n)}`, part: `ORN parça ${String(n)}`, rev: 'A', op: 'Op 10 · Torna', machine,
  target: 5, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], steps: [],
  status: 'published', version: 1, dirty: false, createdAt: n, updatedAt: 2, publishedAt: 2, by: 'Deneme',
});
let sira = 0;
const uzun = { timeout: 10000 };
async function ac(adet: number) {
  const istasyon = `IY-${String((sira += 1))}`;
  const kisi: Deneme = { ...OPERATOR, istasyon };
  sunucuKur(kisi, { belgeler: {
    pkgs: Array.from({ length: adet }, (_, i) => paket(istasyon, i + 1)).map((p) => ({ kimlik: p.id, surum: 1, govde: p })),
    kv: [{ kimlik: 'plant', surum: 1, govde: { v: { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: istasyon, name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] } } }],
  } });
  const asil = globalThis.fetch;
  const satirlar: Satir[] = [];
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    if (!String(adres).endsWith('/arkon/kayitlar/calls/ekle')) return asil(adres, istek);
    satirlar.push(...(JSON.parse(String(istek?.body)) as { satirlar: Satir[] }).satirlar);
    return new Response(JSON.stringify({ eklenen: 1 }), { status: 200 });
  });
  arkonAc('/uretim-terminali');
  return satirlar;
}
const pencere = () => waitFor(() => {
  const d = screen.queryByRole('dialog', { name: 'İşim listede yok' });
  if (!d) { const t = screen.queryByRole('button', { name: 'İşim listede yok' }); fireEvent.click(t ?? screen.getByRole('button', { name: /^Sıradaki/ })); }
  expect(d).not.toBeNull();
  return d!;
}, uzun);
const bildir = (p: HTMLElement) => fireEvent.click(within(p).getByRole('button', { name: 'Vardiya amirine bildir' }));

describe('5148 D4: işim listede yok', () => {
  it('iş yokken de bildirilir; numara yazılmadan tek çağrı açılır', async () => {
    const satirlar = await ac(0);
    bildir(await pencere());
    await waitFor(() => { expect(satirlar).toHaveLength(1); }, uzun);
    expect(satirlar[0]).toMatchObject({ phase: 'open', team: 'amir', note: 'İşim listede yok' });
    expect(screen.queryByRole('dialog', { name: 'İşim listede yok' })).toBeNull();
  }, 40000);

  it('amirin süren çağrısı varsa ikinci çağrı açılmaz, haber aynı çağrıya ileti olarak gider', async () => {
    const satirlar = await ac(1);
    let p = await pencere();
    fireEvent.change(within(p).getByRole('textbox'), { target: { value: 'UE-ORN-999' } });
    bildir(p);
    await waitFor(() => { expect(satirlar).toHaveLength(1); }, uzun);
    p = await pencere();
    fireEvent.change(within(p).getByRole('textbox'), { target: { value: 'UE-ORN-888' } });
    bildir(p);
    await waitFor(() => { expect(satirlar).toHaveLength(2); }, uzun);
    expect(satirlar.map((s) => [s.phase, s.note, s.callId])).toEqual([
      ['open', 'İşim listede yok · UE-ORN-999', satirlar[0]!.callId], ['msg', 'İşim listede yok · UE-ORN-888', satirlar[0]!.callId]]);
    expect(await screen.findByRole('dialog', { name: /^Vardiya amiri/ }, uzun)).toBeTruthy();
  }, 40000);

  it('yazılan iş listedeyse çağrı yerine o iş açılır', async () => {
    const satirlar = await ac(2);
    const p = await pencere();
    fireEvent.change(within(p).getByRole('textbox'), { target: { value: 'ue-orn-702' } });
    expect(within(p).queryByRole('button', { name: 'Vardiya amirine bildir' })).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'UE-ORN-702 işini aç' }));
    await waitFor(() => { expect(document.querySelector('.tc-ie-kimlik')?.textContent).toContain('UE-ORN-702'); }, uzun);
    expect(satirlar).toEqual([]);
  }, 40000);

  it('yalnız tek uyan, bitmemiş iş önerilir; not sınırlıdır', () => {
    const is = (no: string, partNo: string, state = 'queued') => ({ no, state, pkg: { partNo } }) as unknown as Is;
    const l = [is('UE-ORN-1', 'ORN-P-10'), is('UE-ORN-2', 'ORN-P-20'), is('UE-ORN-3', 'ORN-P-30', 'done')];
    expect([listedekiIs(l, 'orn-p-20'), listedekiIs(l, 'UE-ORN'), listedekiIs(l, 'ORN-P-30'), listedekiIs(l, 'P-2')]).toEqual([1, -1, -1, -1]);
    expect(isimYokNotu('  ')).toBe('İşim listede yok');
    expect(isimYokNotu('X'.repeat(500)).length).toBeLessThanOrEqual(200);
  });
});
