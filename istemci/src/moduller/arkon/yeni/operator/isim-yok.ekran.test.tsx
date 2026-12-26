import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, OPERATOR, sunucuKur, type Deneme } from '../test-ortak.tsx';
import { isimYokNotu, listedekiIsler } from './IsimYok.tsx';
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
    const ipucu = () => p.textContent.includes('Vardiya amirinin ekranına');
    fireEvent.change(within(p).getByRole('textbox'), { target: { value: 'ue-orn-9' } });
    expect(ipucu()).toBe(true);
    // Bulunan iş ipucunun yerine geçer: kısa ekranda ikisi birden sığmaz.
    fireEvent.change(within(p).getByRole('textbox'), { target: { value: 'ue-orn-702' } });
    expect(ipucu()).toBe(false);
    expect(within(p).getByRole('status').textContent).toBe('Listede var: UE-ORN-702, ORN parça 2');
    fireEvent.click(within(p).getByRole('button', { name: 'UE-ORN-702 işini aç' }));
    await waitFor(() => { expect(document.querySelector('.tc-ie-kimlik')?.textContent).toContain('UE-ORN-702'); }, uzun);
    expect(satirlar).toEqual([]);
  }, 40000);

  it('numara listedeki işin parçasına uysa da başka iş için amire bildirilir', async () => {
    const satirlar = await ac(2);
    const p = await pencere();
    fireEvent.change(within(p).getByRole('textbox'), { target: { value: 'ORN-P-2' } });
    expect(within(p).getByRole('status').textContent).toBe('Benzer iş: UE-ORN-702, ORN parça 2');
    fireEvent.click(within(p).getByRole('button', { name: 'Bu değil, amire bildir' }));
    await waitFor(() => { expect(satirlar.map((s) => s.note)).toEqual(['İşim listede yok · ORN-P-2']); }, uzun);
  }, 40000);

  it('birden çok iş uyunca hangileri olduğu yazar, bildirme tuşu durur', async () => {
    await ac(2);
    const p = await pencere();
    fireEvent.change(within(p).getByRole('textbox'), { target: { value: 'UE-ORN' } });
    expect(within(p).getByRole('status').textContent).toMatch(/^Benzer işler: UE-ORN-70[12] Op 10, UE-ORN-70[12] Op 10$/);
    expect(within(p).getByRole('button', { name: 'Vardiya amirine bildir' })).toBeTruthy();
  }, 40000);

  it('çok iş uyunca en yakın üçü ve kalanın sayısı yazar', async () => {
    await ac(6);
    const p = await pencere();
    const yazi = (deger: string) => { fireEvent.change(within(p).getByRole('textbox'), { target: { value: deger } }); return within(p).getByRole('status').textContent; };
    expect(yazi('UE-ORN')).toMatch(/^Benzer işler: (UE-ORN-70\d Op 10, ){2}UE-ORN-70\d Op 10 ve 3 iş daha$/);
    expect(within(p).getByRole('button', { name: 'Vardiya amirine bildir' })).toBeTruthy();
  }, 40000);

  it('bitmemiş uyan işler bulunur; not sınırlıdır', () => {
    const is = (no: string, partNo: string, state = 'queued') => ({ no, state, pkg: { partNo } }) as unknown as Is;
    const l = [is('UE-ORN-12/1', 'orn-mil-10'), is('UE-ORN-120', 'ORN-P-20'), is('UE-ORN-3', 'ORN-P-30', 'done'), is('UE-ORN-20', 'ORN-P-40'), is('UE-ORN-201', 'ORN-P-50')];
    const bul = (s: string) => { const { ayni, siralar } = listedekiIsler(l, s); return [ayni, ...siralar]; };
    // Numarası yazılanı yalnız içinde taşıyan iş aynı iş değildir.
    expect(bul('UE-ORN-12')).toEqual([false, 0, 1]);
    expect(bul('ue-orn-20')).toEqual([true, 3]);
    expect(bul('ORN-MIL-10')).toEqual([false, 0]);
    expect(bul('orn-mil-10')).toEqual([false, 0]);
    expect([bul('ORN-P-30'), bul('P-2')]).toEqual([[false], [false]]);
    // Yazılana en yakın olan öne gelir: listedeki sıra tersken de aynı.
    const ters = [is('ORN-UE-ORN-2', 'ORN-P-60'), is('UE-ORN-2000', 'ORN-P-61'), is('UE-ORN-200', 'ORN-P-62'), is('UE-ORN-2/10', 'ORN-P-63')];
    expect(listedekiIsler(ters, 'ue-orn-2').siralar).toEqual([3, 2, 1, 0]);
    expect(isimYokNotu('  ')).toBe('İşim listede yok');
    expect(isimYokNotu('X'.repeat(500)).length).toBeLessThanOrEqual(200);
  });
});
