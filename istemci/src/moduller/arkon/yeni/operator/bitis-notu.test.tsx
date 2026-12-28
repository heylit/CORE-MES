import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, OPERATOR, sunucuKur, type Istek } from '../test-ortak.tsx';

// 5439: son adım bitince sonucu beklenen parça bitiş özetinin içinde yazar; özet kapandıysa bildirim olur. Paket ve adlar uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const CUMLE = '6 parça bitti. 5 parça kalite kararı bekliyor; gelirse bu adım devam eder.';
const paket = (ek: object = {}) => ({
  id: 'tmi-ie-79', no: 'UE-DENEME-79', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 30 · Torna', machine: 'IST-1',
  target: 6, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], steps: [],
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: { emirId: 79, isEmriId: 790, opNo: 30, ...ek },
});
const olaylar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/events/ekle').flatMap((i) => (i.govde as { satirlar?: { state?: string }[] }).satirlar ?? []);

// cevap: bitişin sunucudan dönen notu; bekle verilirse cevap o söz çözülene dek gelmez.
async function bitir(s: { not?: { emirId: number }; devam?: object; bekle?: Promise<void> } = {}): Promise<void> {
  const p = paket(s.devam === undefined ? {} : { devam: s.devam });
  const sonuc = { id: p.id, no: p.no, state: 'running', good: 6, scrap: 0, meas: {}, pins: [], at: Date.now() - 60_000 };
  const istekler = sunucuKur({ ...OPERATOR, istasyon: 'IST-1' }, {
    belgeler: {
      pkgs: [{ kimlik: p.id, surum: 1, govde: p }], results: [{ kimlik: p.id, surum: 1, govde: sonuc }],
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] } } }],
    },
  });
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const c = await asil(adres, istek);
    if (!String(adres).endsWith('/arkon/kayitlar/events/ekle')) return c;
    const satir = (JSON.parse(String(istek?.body)) as { satirlar: { cid: string; state?: string }[] }).satirlar.find((x) => x.state === 'done');
    if (satir === undefined || s.not === undefined) return c;
    await s.bekle;
    return new Response(JSON.stringify({ eklenen: 1, reddedilen: [], uyarilar: [{ cid: satir.cid, ileti: CUMLE, bitenEmirId: s.not.emirId }] }), { status: 200 });
  });
  arkonAc('/uretim-terminali');
  const grup = within(await screen.findByRole('group', { name: 'İş durumu' }, { timeout: 10_000 }));
  const b = await waitFor(() => grup.getByRole('button', { name: /[Bb]itir/ }), { timeout: 10_000 });
  await waitFor(() => { expect(document.querySelector('.tc-ie-ana > :not([data-kilitli], :disabled)')).not.toBeNull(); }, { timeout: 5000 });
  fireEvent.click(b);
  fireEvent.click(b);
  await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'done')).toBe(true); }, { timeout: 10_000 });
}

describe('bitiş özetinde bekleyen parça (5439)', () => {
  it('bekleyen varken cümle özetin içindedir, başlık emri kapatmaz; ayrıca bildirim çıkmaz', async () => {
    await bitir({ not: { emirId: 79 } });
    const ozet = await screen.findByRole('dialog', { name: 'Adım bitti' }, { timeout: 10_000 });
    expect(within(ozet).getByText(CUMLE)).toBeTruthy();
    expect(screen.getAllByText((_, el) => el?.children.length === 0 && el.textContent.includes('gelirse bu adım devam eder'))).toHaveLength(1);
  }, 40_000);

  it('bekleyen yokken özet bugünkü gibidir', async () => {
    await bitir();
    const ozet = await screen.findByRole('dialog', { name: 'İş emri tamamlandı' }, { timeout: 10_000 });
    expect(ozet.querySelector('.tc-ozet-not')).toBeNull();
    expect(within(ozet).getByText("UE-DENEME-79 · CORE'a bildirildi")).toBeTruthy();
  }, 40_000);

  it('cevap özet kapandıktan sonra gelirse not bildirim olarak okunur', async () => {
    let birak = () => {};
    await bitir({ not: { emirId: 79 }, bekle: new Promise<void>((r) => { birak = r; }) });
    const ozet = await screen.findByRole('dialog', { name: 'İş emri tamamlandı' }, { timeout: 10_000 });
    fireEvent.click(within(ozet).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'İş emri tamamlandı' })).toBeNull(); });
    birak();
    expect(await screen.findByText(new RegExp('gelirse bu adım devam eder'), undefined, { timeout: 10_000 })).toBeTruthy();
  }, 40_000);

  it('gelen parçanın işi bitince ana emrin numarası öndedir ve toplam yazar', async () => {
    await bitir({ devam: { anaEmirNo: 'UE-ANA-1', onceki: 6 } });
    const ozet = await screen.findByRole('dialog', { name: 'Adım bitti' }, { timeout: 10_000 });
    expect(within(ozet).getByText("UE-ANA-1 · UE-DENEME-79 · CORE'a bildirildi")).toBeTruthy();
    expect(within(ozet).getByText('Toplam 12 bitti.')).toBeTruthy();
  }, 40_000);
});
