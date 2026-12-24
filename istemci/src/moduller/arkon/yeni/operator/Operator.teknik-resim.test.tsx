import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type * as CizimModulu from '../cizim/index.tsx';
import type { TeknikResimKontrolu } from '../cizim/index.tsx';
import { arkonAc, OPERATOR, sunucuKur, type Deneme } from '../test-ortak.tsx';

// 4152: Üretim Terminali teknik resme "modelden resim yok" bayrağını hem ekrandaki iş hem önizlenen iş için verir (3B modelden resim
// üretilmez; teknik resim ayrıca yüklenir). TeknikResim yerine verilen kontrolü yakalayan sahte çizilir. Paket adları uydurmadır.
const verilen = vi.hoisted(() => ({ kontroller: [] as TeknikResimKontrolu[] }));
vi.mock('../cizim/index.tsx', async (asil) => ({
  ...(await asil<typeof CizimModulu>()),
  TeknikResim: ({ kontrol }: { kontrol: TeknikResimKontrolu }) => { verilen.kontroller.push(kontrol); return <div data-testid="teknik-resim">{kontrol.anahtar}</div>; },
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); verilen.kontroller.length = 0; });

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const paket = (n: number) => ({
  id: `pk-orn-${String(n)}`, no: `IE-ORN-${String(n)}`, opType: 'cnc', st: {}, partNo: `ORN-${String(n)}`, part: `ORN parça ${String(n)}`, rev: 'A', op: 'Op 10 · Torna',
  machine: 'IST-1', target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], steps: [], seq: n,
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme',
});
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };

// Genişte teknik resim sağ kenardaki açılır sekmeden açılır (4637); pencere kapanınca öteki işe İşler penceresinden geçilir (4637 F).
const resmiAc = async () => {
  fireEvent.click(within(await screen.findByRole('navigation', { name: 'Açılır sekmeler' }, { timeout: 10000 })).getByRole('button', { name: /^Resim ve ölçü/ }));
};
const pencereyiKapat = () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kapat' })); };

describe('terminalde 3B modelden teknik resim yok (4152)', () => {
  it('ekrandaki ve geçilen işin teknik resmi modelden resim üretmez', async () => {
    const p1 = paket(1), p2 = paket(2);
    sunucuKur(ISTASYONLU, { belgeler: { pkgs: [p1, p2].map((p) => ({ kimlik: p.id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    arkonAc('/uretim-terminali');
    await resmiAc();
    await waitFor(() => { expect(verilen.kontroller.some((k) => k.anahtar.includes(p1.id))).toBe(true); }, { timeout: 10000 });
    expect(verilen.kontroller.filter((k) => k.anahtar.includes(p1.id)).every((k) => k.modeldenResimYok === true)).toBe(true);
    pencereyiKapat();
    // 4637 F: sıra şeridi yok; ikinci iş İşler penceresinde seçilip "Bu işe geç" ile ekrana alınır.
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Açılır sekmeler' })).getByRole('button', { name: /^Sıradaki/ }));
    const p = await screen.findByRole('dialog', { name: /^İş ayrıntısı/ });
    fireEvent.click(within(p).getAllByText(p2.no).map((e) => e.closest('tr')).find((t) => t !== null)!);
    fireEvent.click(within(p).getByRole('button', { name: 'Bu işe geç' }));
    await resmiAc();
    await waitFor(() => { expect(verilen.kontroller.some((k) => k.anahtar.includes(p2.id))).toBe(true); }, { timeout: 10000 });
    expect(verilen.kontroller.filter((k) => k.anahtar.includes(p2.id)).every((k) => k.modeldenResimYok === true)).toBe(true);
  }, 40000);
});
