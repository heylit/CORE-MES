import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type * as CizimModulu from '../cizim/index.tsx';
import type { TeknikResimKontrolu } from '../cizim/index.tsx';
import { arkonAc, OPERATOR, sunucuKur, type Deneme } from '../test-ortak.tsx';

// 4214 (canlı hata): terminal paket listesini hazır çizim verisi (`derived`) olmadan alır; ekrandaki ve önizlenen işin hazır verisi tek
// belge okumasıyla gelir ve teknik resme o verilir (resim terminalde yeniden işlenmez). TeknikResim yerine verilen kontrolü yakalayan sahte
// çizilir. Paket adları ve bayt uydurmadır.
const verilen = vi.hoisted(() => ({ kontroller: [] as TeknikResimKontrolu[] }));
vi.mock('../cizim/index.tsx', async (asil) => ({
  ...(await asil<typeof CizimModulu>()),
  TeknikResim: ({ kontrol }: { kontrol: TeknikResimKontrolu }) => { verilen.kontroller.push(kontrol); return <div data-testid="teknik-resim">{kontrol.anahtar}</div>; },
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); verilen.kontroller.length = 0; });

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const BAYT = [37, 80, 68, 70, 1, 2, 3];
const hazir = (n: number) => ({ [`pdf:orn-${String(n)}#1`]: { w: 4, h: 2, png: {} } });
const paket = (n: number) => ({
  id: `pk-orn-${String(n)}`, no: `IE-ORN-${String(n)}`, opType: 'cnc', st: {}, partNo: `ORN-${String(n)}`, part: `ORN parça ${String(n)}`, rev: 'A', op: 'Op 10 · Torna',
  machine: 'IST-1', target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', plan: [], steps: [], seq: n,
  files: [{ kind: 'pdf', name: `orn-${String(n)}.pdf`, size: BAYT.length, bytes: { $ta: 'u8', b: btoa(String.fromCharCode(...BAYT)) } }], primary: `orn-${String(n)}.pdf`,
  derived: hazir(n), status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme',
});
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const dolu = (k: TeknikResimKontrolu, id: string) => k.anahtar.includes(id) && !k.anahtar.endsWith(':bekliyor');

// Genişte teknik resim sağ kenardaki açılır sekmeden açılır (4637); pencere kapanınca öteki işe İşler penceresinden geçilir (4637 F).
const resmiAc = async () => {
  fireEvent.click(within(await screen.findByRole('navigation', { name: 'Açılır sekmeler' }, { timeout: 10000 })).getByRole('button', { name: /^Resim ve ölçü/ }));
};
const pencereyiKapat = () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kapat' })); };

describe('terminal hazır çizim verisini tek belgeden alır (4214)', () => {
  it('liste hazırsız gelir; ekrandaki ve geçilen işin teknik resmine tek okumadaki hazır veri verilir', async () => {
    const p1 = paket(1), p2 = paket(2);
    const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [p1, p2].map((p) => ({ kimlik: p.id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    arkonAc('/uretim-terminali');
    await resmiAc();
    await waitFor(() => { expect(verilen.kontroller.some((k) => dolu(k, p1.id))).toBe(true); }, { timeout: 10000 });
    expect(vi.mocked(fetch).mock.calls.map(([a]) => String(a)).some((a) => /\/arkon\/belgeler\/pkgs\?hazirsiz=1$/.test(a))).toBe(true);
    expect(istekler.some((i) => i.yontem === 'GET' && i.yol === `/arkon/belgeler/pkgs/${p1.id}`)).toBe(true);
    expect(verilen.kontroller.filter((k) => dolu(k, p1.id)).at(-1)?.hazirVeri).toEqual(hazir(1));
    pencereyiKapat();
    // 4637 F: sıra şeridi yok; ikinci iş İşler penceresinde seçilip "Bu işe geç" ile ekrana alınır.
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Açılır sekmeler' })).getByRole('button', { name: /^Sıradaki/ }));
    const p = await screen.findByRole('dialog', { name: /^İş ayrıntısı/ });
    fireEvent.click(within(p).getAllByText(p2.no).map((e) => e.closest('tr')).find((t) => t !== null)!);
    fireEvent.click(within(p).getByRole('button', { name: 'Bu işe geç' }));
    await resmiAc();
    await waitFor(() => { expect(verilen.kontroller.some((k) => dolu(k, p2.id))).toBe(true); }, { timeout: 10000 });
    expect(verilen.kontroller.filter((k) => dolu(k, p2.id)).at(-1)?.hazirVeri).toEqual(hazir(2));
  }, 40000);
});
