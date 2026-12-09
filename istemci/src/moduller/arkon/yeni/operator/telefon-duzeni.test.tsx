import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 4294 (sürüm 3 a): telefon ve dik tablette uygulama düzeni. Açılışta iş tam ekranda; alt sekmeler İşler, Rota, Bildirimler, Daha; öteki
// sekmelerde şimdiki iş çubuğu (dokununca tam ekran; Başlat/Duraklat/Devam ve iş sürerken +1); Daha penceresi kalan görünümleri ve
// "Refakat kartı okut"u taşır. Paketler ve adlar uydurmadır.

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true });
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear();
  Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
});

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const paket = (n: number) => ({
  id: `tel-${String(n)}`, no: `UE-TEL-${String(n)}`, opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: `Op ${String(n * 10)} · Torna`, machine: 'IST-1',
  target: 10, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], steps: [],
  status: 'published', version: 1, dirty: false, createdAt: n, updatedAt: n + 1, publishedAt: n + 1, by: 'Deneme', seq: n,
});
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const olaylar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/events/ekle').flatMap((i) => (i.govde as { satirlar?: { state?: string }[] }).satirlar ?? []);

function kur(paketler: object[], ek: { kimlik: string; surum: number; govde: unknown }[] = []): Istek[] {
  const istekler = sunucuKur(ISTASYONLU, { belgeler: {
    pkgs: paketler.map((p) => ({ kimlik: (p as { id: string }).id, surum: 1, govde: p })),
    kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, ...ek],
  } });
  arkonAc('/uretim-terminali');
  return istekler;
}
const gezinme = () => within(screen.getByRole('navigation', { name: 'Terminal görünümleri' }));
const sekme = async (ad: string) => { fireEvent.click(await waitFor(() => gezinme().getByRole('button', { name: ad }), { timeout: 10000 })); };
const mini = () => screen.queryByRole('group', { name: 'Şimdiki iş' });

describe('4294 telefon uygulama düzeni', () => {
  it('açılışta iş tam ekranda; dört adlı sekme, hiçbiri seçili değil; şimdiki iş çubuğu yok', async () => {
    kur([paket(1)]);
    expect(await screen.findByRole('button', { name: 'Küçült, işlere dön' }, { timeout: 10000 })).toBeTruthy();
    expect((await screen.findAllByText(/UE-TEL-1/, undefined, { timeout: 10000 })).length).toBeGreaterThan(0);
    const adlar = gezinme().getAllByRole('button').map((b) => b.textContent);
    expect(adlar).toEqual(['İşler', 'Rota', 'Bildirimler', 'Daha']);
    expect(gezinme().getAllByRole('button').some((b) => b.getAttribute('aria-current') === 'page')).toBe(false);
    expect(mini()).toBeNull();
  }, 40000);

  it('küçült İşler sekmesini seçer, şimdiki iş çubuğu çıkar; çubuğa dokununca aynı iş tam ekranda, çubuk kalkar', async () => {
    kur([paket(1)]);
    fireEvent.click(await screen.findByRole('button', { name: 'Küçült, işlere dön' }, { timeout: 10000 }));
    expect(gezinme().getByRole('button', { name: 'İşler' }).getAttribute('aria-current')).toBe('page');
    expect(within(mini()!).getByText('Op 10 · Torna')).toBeTruthy();
    fireEvent.click(within(mini()!).getByRole('button', { name: 'Şimdiki işi aç' }));
    expect(await screen.findByRole('button', { name: 'Küçült, işlere dön' })).toBeTruthy();
    expect(mini()).toBeNull();
  }, 40000);

  it('çubukta bekleyen işte Başlat, iş sürerken Duraklat ve +1; +1 sayar; Bitir çubukta yok', async () => {
    const istekler = kur([paket(1)]);
    await sekme('Rota');
    const baslat = await waitFor(() => within(mini()!).getByRole('button', { name: /Başlat/ }), { timeout: 10000 });
    expect(within(mini()!).queryByRole('button', { name: 'İyi +1' })).toBeNull();
    fireEvent.click(baslat);
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    const arti = await waitFor(() => within(mini()!).getByRole('button', { name: 'İyi +1' }), { timeout: 10000 });
    expect(within(mini()!).getByRole('button', { name: /Duraklat/ })).toBeTruthy();
    expect(within(mini()!).queryByRole('button', { name: /Bitir/ })).toBeNull();
    fireEvent.click(arti);
    await waitFor(() => { expect(within(mini()!).getByText(/^1 \/ 10/)).toBeTruthy(); }, { timeout: 10000 });
  }, 40000);

  it('üretim kaydı yapamayan rolde çubukta ana düğme ve +1 yok, işin adı var', async () => {
    kur([paket(1)], [{ kimlik: 'perms', surum: 1, govde: { v: { operator: ['page.op'] } } }]);
    await sekme('İşler');
    await waitFor(() => { expect(within(mini()!).getByText('Op 10 · Torna')).toBeTruthy(); }, { timeout: 10000 });
    expect(within(mini()!).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Şimdiki işi aç']);
  }, 40000);

  it('Daha penceresi kalan görünümleri ve Refakat kartı okut\'u taşır; Analiz seçilince Daha düğmesi "Analiz" yazar, seçili', async () => {
    kur([paket(1)]);
    await sekme('Daha');
    const p = within(await screen.findByRole('dialog', { name: 'Diğer görünümler' }));
    for (const ad of ['Talimat', 'Analiz', 'Refakat kartı okut']) expect(p.getByRole('button', { name: ad })).toBeTruthy();
    expect(p.queryByRole('button', { name: 'İşler' })).toBeNull();
    fireEvent.click(p.getByRole('button', { name: 'Analiz' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Diğer görünümler' })).toBeNull(); });
    const daha = gezinme().getByRole('button', { name: 'Daha' });
    expect(daha.textContent).toBe('Analiz');
    expect(daha.getAttribute('aria-current')).toBe('page');
    expect(mini()).not.toBeNull();
  }, 40000);

  it('Bildirimler: bildirim yokken rozet yok, sekmede boş kutu', async () => {
    kur([paket(1)]);
    await sekme('Bildirimler');
    expect(await screen.findByText('Bu iş için uyarı ya da not yok', undefined, { timeout: 10000 })).toBeTruthy();
    expect(gezinme().getByRole('button', { name: 'Bildirimler' }).querySelector('em')).toBeNull();
  }, 40000);

  it('istasyonda iş yokken İşler "Bu istasyonda iş yok" der, şimdiki iş çubuğu yok', async () => {
    kur([]);
    await sekme('İşler');
    expect(await screen.findByText('Bu istasyonda iş yok', undefined, { timeout: 10000 })).toBeTruthy();
    expect(mini()).toBeNull();
  }, 40000);

  it('İşler rozeti açılmamış yeni iş sayısıdır; ekrandaki iş sayılmaz', async () => {
    kur([paket(1), paket(2)]);
    await sekme('İşler');
    const rozet = () => gezinme().getByRole('button', { name: 'İşler' }).querySelector('em')?.textContent ?? null;
    await waitFor(() => { expect(mini()).not.toBeNull(); }, { timeout: 10000 });
    expect(rozet()).toBe('1');
  }, 40000);
});
