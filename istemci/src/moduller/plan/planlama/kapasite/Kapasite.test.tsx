import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { saatiSabitle } from '../test-saati.ts';
import { MALIYETSIZ, YONETICI, ac, sunucuKur } from '../test-ortak.tsx';
import { emir } from '../satis/test-veri.ts';
import type * as kokpitteModulu from '../kokpitte.ts';
import { kokpitteGoster } from '../kokpitte.ts';
import { PLANLAMA_ANAHTARI } from '../veri.ts';
import { calismaDegeri, calismaKur } from './test-veri.ts';

// Kokpit'e hangi emrin seçili gittiği gerçek işlevi saran casusla okunur.
vi.mock('../kokpitte.ts', async (gercek) => { const m = await gercek<typeof kokpitteModulu>(); return { ...m, kokpitteGoster: vi.fn(m.kokpitteGoster) }; });
const verilenEmir = () => vi.mocked(kokpitteGoster).mock.calls.at(-1)?.[1];
const BEKLE = { timeout: 10000 };
type Ayar = NonNullable<Parameters<typeof calismaDegeri>[0]>;
function kur(kisi: Kullanici = YONETICI, x: Ayar = {}, yazabilir = true): { D?: unknown; ekMesai?: unknown }[] {
  const govdeler: { deger: { ekMesai?: unknown } }[] = [];
  sunucuKur(kisi, [{ anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger: calismaDegeri(x) as never, surum: 4 }], { govdeler, yazabilir });
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', (adres: string, istek?: RequestInit) => (adres === '/api/plan/planlama-kaynagi'
    ? Promise.resolve(new Response(JSON.stringify({ siparisBaglari: {}, emirler: { orders: ['S1', 'S2', 'S3'].map((id) => emir(id)), opStatus: {}, opProg: {} } }), { status: 200 })) : asil(adres, istek)));
  return new Proxy([], { get: (_h, k) => Reflect.get(govdeler.map((g) => g.deger), k) as unknown });
}
const izgara = (ad = '14 günlük doluluk') => screen.findByRole('group', { name: ad }, BEKLE);
const hucre = (ad: RegExp) => screen.getByRole('button', { name: ad });
const sec = (grup: string, ad: string): void => { fireEvent.click(within(screen.getByRole('group', { name: grup })).getByRole('button', { name: ad })); };
const menu = (ad: string): void => { fireEvent.click(screen.getByRole('button', { name: 'Diğer işlemler' })); fireEvent.click(screen.getByRole('menuitem', { name: ad })); };

saatiSabitle(() => calismaKur());
beforeAll(async () => { await import('./Kapasite.tsx'); await import('./araclar.tsx'); await import('../ufuk/YillikPlan.tsx'); }, 60000);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Kapasite', () => {
  it('14 gün ve tezgâhla açılır; süzgeç ve arama satırı seçer, açılış yazma göndermez', async () => {
    const g = kur(); ac('/plan/kapasite'); const iz = await izgara();
    expect(within(iz).getAllByRole('rowheader').map((x) => x.textContent)).toEqual(['ORN-T1ORNEK Torna 1', 'ORN-T2ORNEK Torna 2', 'ORN-F1ORNEK Freze']);
    expect(hucre(/^ORN-T1, 19\.10 Pzt: yüzde 100 dolu/).textContent).toBe('%100'); expect(hucre(/^ORN-T1, 24\.10 Cmt: çalışma yok/).textContent).toBe('');
    const suz = within(screen.getByRole('group', { name: 'Süzgeç' }));
    fireEvent.click(suz.getByRole('button', { name: /^Tam dolu günü olan 2/ })); expect(screen.getAllByRole('rowheader')).toHaveLength(2);
    fireEvent.click(suz.getByRole('button', { name: /^Ek mesaili 0/ })); expect(screen.getByText('Planlı ek mesai yok.')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ORN-S2' } }); expect(screen.getAllByRole('rowheader').map((x) => x.textContent)).toEqual(['ORN-T2ORNEK Torna 2']);
    expect(g).toHaveLength(0);
  }, 20000);

  it('hücre günün işlerini gösterir; iş Kokpit\'te açılır', async () => {
    kur(); ac('/plan/kapasite'); await izgara(); fireEvent.click(hucre(/^ORN-T1, 20\.10 Sal/));
    const p = within(screen.getByRole('dialog', { name: 'ORN-T1, 20.10 Sal' }));
    expect(p.getByText('%50 dolu')).toBeTruthy(); expect(p.getByText('Günün işleri (1)')).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'ORN-S1' })); expect(verilenEmir()).toBe('S1'); await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan'); }, BEKLE);
  }, 20000);

  it('kapalı günde ek mesai açılır ve kaldırılır: yalnız ek mesai yazılır', async () => {
    const g = kur(); ac('/plan/kapasite'); await izgara(); fireEvent.click(hucre(/^ORN-F1, 24\.10 Cmt/));
    fireEvent.click(screen.getByRole('button', { name: 'V1 vardiyasını ek mesaiyle aç' }));
    await waitFor(() => { expect(g).toHaveLength(1); }, BEKLE); expect(g[0]!.ekMesai).toEqual([{ m: '3', gun: 5, vardiya: 'V1' }]);
    expect(screen.getByText('Plan güncellenince değişir.')).toBeTruthy(); expect(screen.getByText('V1 vardiyası planlı')).toBeTruthy(); expect(screen.queryByRole('button', { name: 'V1 vardiyasını ek mesaiyle aç' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ORN-F1 24.10 Cmt V1 ek mesaisini kaldır' }));
    await waitFor(() => { expect(g).toHaveLength(2); }, BEKLE); expect(g[1]!.ekMesai).toEqual([]);
  }, 20000);

  it('iki ek mesaiden ikincisi kaldırılır, birincisi kalır', async () => {
    const [a, b] = [{ m: '1', gun: 5, vardiya: 'V1' }, { m: '3', gun: 5, vardiya: 'V1' }];
    const g = kur(YONETICI, { ekMesai: [a, b] }); ac('/plan/kapasite'); await izgara(); fireEvent.click(hucre(/^ORN-F1, 24\.10 Cmt/));
    // Grupta uygun kişi yoksa engel yazar.
    expect(screen.getByText(/1 kişi eksik/)).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'ORN-F1 24.10 Cmt V1 ek mesaisini kaldır' }));
    await waitFor(() => { expect(g).toHaveLength(1); }, BEKLE); expect(g[0]!.ekMesai).toEqual([a]);
  }, 20000);

  it('çalışılan günde yalnız kapalı vardiya önerilir', async () => {
    kur(); ac('/plan/kapasite'); await izgara(); fireEvent.click(hucre(/^ORN-T1, 19\.10 Pzt/));
    expect(screen.getByRole('button', { name: 'V2 vardiyasını ek mesaiyle aç' })).toBeTruthy(); expect(screen.queryByRole('button', { name: /^V1 vardiyasını/ })).toBeNull();
  }, 20000);

  it('planı değiştiremeyen ek mesai açamaz, maliyet görmeyen bedel görmez', async () => {
    const ek = [{ m: '3', gun: 5, vardiya: 'V1' }];
    kur(MALIYETSIZ, { ekMesai: ek }, false); ac('/plan/kapasite'); await izgara(); fireEvent.click(hucre(/^ORN-F1, 24\.10 Cmt.*1 ek mesai$/));
    const p = screen.getByRole('dialog'); expect(within(p).getByText('V1 vardiyası planlı')).toBeTruthy(); expect(p.textContent).not.toMatch(/Bedeli|bedel hesaplanamıyor|TL/);
    expect(within(p).queryByRole('button', { name: /ek mesai/ })).toBeNull(); fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Diğer işlemler' })); expect(screen.queryByRole('menuitem', { name: 'Olay ekle' })).toBeNull(); fireEvent.click(screen.getByRole('menuitem', { name: 'Ek mesailer' }));
    expect(within(await screen.findByRole('dialog', { name: 'Ek mesailer' }, BEKLE)).queryByRole('button', { name: 'Ek mesai ekle' })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    kur(YONETICI, { ekMesai: ek }); ac('/plan/kapasite'); await izgara(); fireEvent.click(hucre(/^ORN-F1, 24\.10 Cmt/)); expect(screen.getByRole('dialog').textContent).toMatch(/bedel hesaplanamıyor/);
  }, 20000);

  it('grup hücresinden tezgâha ve kişiye inilir; Kişi görünümünde ek mesai açılmaz', async () => {
    kur(); ac('/plan/kapasite'); await izgara(); sec('Neyin doluluğu', 'Grup'); fireEvent.click(hucre(/^torna, 20\.10 Sal/));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ORN-T2' }));
    await screen.findByRole('dialog', { name: 'ORN-T2, 20.10 Sal' }, BEKLE); fireEvent.keyDown(document, { key: 'Escape' });
    sec('Neyin doluluğu', 'Grup'); fireEvent.click(hucre(/^torna, 20\.10 Sal/)); expect(screen.getByRole('heading', { name: 'Tezgâhlar ve kişiler' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ORNEK Kontrolcü' }));
    await screen.findByRole('dialog', { name: 'ORNEK Kontrolcü, 20.10 Sal' }, BEKLE); fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: /^Ek mesaili/ })).toBeNull(); fireEvent.click(hucre(/^ORNEK Kontrolcü, 24\.10 Cmt/)); expect(screen.queryByRole('heading', { name: 'Ek mesai' })).toBeNull(); expect(screen.queryByRole('button', { name: /ek mesaiyle aç/ })).toBeNull();
    expect(screen.getByText('Kişinin fazla mesaisi Vardiya sayfasından girilir.')).toBeTruthy();
  }, 20000);

  it('8 hafta: plana alınmamış siparişi söyler, uzun dönem yükü açar', async () => {
    kur(); ac('/plan/kapasite?sure=hafta'); await izgara('8 haftalık doluluk'); expect(hucre(/^ORN-T1, 19\.10 haftası: yüzde 30 dolu/)).toBeTruthy();
    expect(screen.getByText(/^1 sipariş plana alınmadı/)).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Uzun dönem yükü aç' }));
    await screen.findByRole('dialog', { name: 'Uzun dönem yük' }, BEKLE); expect(screen.getByText(/kapasite = çalışma saati × %85/)).toBeTruthy();
    const p = within(await screen.findByRole('dialog', { name: 'Uzun dönem yük' }, BEKLE)); expect(p.getByRole('heading', { name: 'Yük haritası' })).toBeTruthy();
    // Grup satırı Kapasite'nin grup görünümüyle aynı sayar: kişi tezgâh sayılmaz.
    expect(p.getByRole('rowheader', { name: /^torna/ }).textContent).toMatch(/\d+ tezgâh, 1 kişi$/);
  }, 20000);

  it('8 haftada grup yüzdesinin neye bölündüğü yazar; hücrede ek mesai açılmaz; süre değişince ayrıntı kapanır', async () => {
    kur(); ac('/plan/kapasite?sure=hafta&kaynak=grup'); await izgara('8 haftalık doluluk'); expect(screen.getByText(/yüzde 85 kullanılabilirlikle/)).toBeTruthy();
    sec('Neyin doluluğu', 'Tezgâh'); expect(screen.queryByText(/kullanılabilirlikle/)).toBeNull(); fireEvent.click(hucre(/^ORN-T1, 19\.10 haftası/));
    expect(screen.getByRole('dialog', { name: 'ORN-T1, 19.10 haftası' })).toBeTruthy(); expect(screen.queryByRole('heading', { name: 'Ek mesai' })).toBeNull();
    sec('Süre', '14 gün'); expect(screen.queryByRole('dialog')).toBeNull();
  }, 20000);

  it('planın uzanmadığı hafta yüzde 0 yazmaz, nedenini söyler', async () => {
    kur(YONETICI, { ufukGun: 28 }); ac('/plan/kapasite?sure=hafta'); await izgara('8 haftalık doluluk');
    expect(hucre(/^ORN-T1, 09\.11 haftası: yüzde 0 dolu/).textContent).toBe('%0'); expect(hucre(/^ORN-T1, 16\.11 haftası: plan bu tarihe uzanmıyor/).textContent).toBe('');
  }, 20000);

  it('Yıl: yıllık plan gömülüdür, süzgeç satırı ve kaynak seçimi yoktur', async () => {
    kur(); ac('/plan/kapasite?sure=yil'); expect((await screen.findAllByRole('heading', { name: 'Yıllık plan' }, BEKLE)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('group', { name: 'Süzgeç' })).toBeNull(); expect(screen.queryByRole('searchbox')).toBeNull(); expect(screen.queryByRole('group', { name: 'Neyin doluluğu' })).toBeNull();
  }, 20000);

  it('menü: ek mesailer penceresinden ileri güne mesai eklenir; kurallar ve malzeme ihtiyacı açılır', async () => {
    const g = kur(); ac('/plan/kapasite'); await izgara(); menu('Ek mesailer'); let p = within(await screen.findByRole('dialog', { name: 'Ek mesailer' }, BEKLE));
    fireEvent.click(p.getByRole('button', { name: 'Ek mesai ekle' })); expect(p.getByRole('alert').textContent).toBe('Tezgâh seçin.');
    // Tezgâhın o gün zaten çalıştığı vardiya reddedilir, yazma gitmez.
    fireEvent.change(p.getByLabelText('Tezgâh'), { target: { value: '3' } }); fireEvent.change(p.getByLabelText('Gün'), { target: { value: '2026-10-21' } }); fireEvent.change(p.getByLabelText('Vardiya'), { target: { value: 'V1' } });
    fireEvent.click(p.getByRole('button', { name: 'Ek mesai ekle' })); expect(p.getByRole('alert').textContent).toMatch(/zaten çalışıyor/); expect(g).toHaveLength(0);
    fireEvent.change(p.getByLabelText('Tezgâh'), { target: { value: '3' } }); fireEvent.change(p.getByLabelText('Gün'), { target: { value: '2026-11-21' } });
    fireEvent.change(p.getByLabelText('Vardiya'), { target: { value: 'V1' } }); fireEvent.click(p.getByRole('button', { name: 'Ek mesai ekle' }));
    await waitFor(() => { expect(g).toHaveLength(1); }, BEKLE); expect(g[0]!.ekMesai).toEqual([{ m: '3', gun: 33, vardiya: 'V1' }]); expect(p.queryByRole('heading', { name: 'Fazla mesai sayacı' })).toBeNull();
    expect(p.getAllByText('ORN-F1').length).toBeGreaterThan(0); fireEvent.click(p.getAllByRole('button', { name: 'Kapat' })[0]!);
    menu('Mesai kuralları ve kişi sayacı'); p = within(await screen.findByRole('dialog', { name: 'Mesai kuralları ve kişi sayacı' }, BEKLE));
    expect(p.getByRole('heading', { name: 'Fazla mesai sayacı' })).toBeTruthy(); expect(p.getByRole('heading', { name: 'Mesai kuralları' })).toBeTruthy(); expect(p.queryByRole('heading', { name: 'Ek mesai planı' })).toBeNull();
    fireEvent.click(p.getAllByRole('button', { name: 'Kapat' })[0]!);
    menu('Uzun dönem malzeme ihtiyacı'); p = within(await screen.findByRole('dialog', { name: 'Uzun dönem malzeme ihtiyacı' }, BEKLE)); expect(p.getByText('Ufukta malzeme ihtiyacı yok.')).toBeTruthy();
    fireEvent.click(p.getAllByRole('button', { name: 'Kapat' })[0]!);
  }, 30000);

  it('ek mesai konusu yoksa işler üstte yazar; açıklama ek mesaiyi yalnız yazabilene söyler; Kişi\'ye geçince ek mesai süzgeci düşer', async () => {
    const basliklar = () => within(screen.getByRole('dialog')).getAllByRole('heading', { level: 3 }).map((x) => x.textContent);
    kur(YONETICI, { ekMesai: [{ m: '3', gun: 1, vardiya: 'V2' }, { m: '1', gun: 1, vardiya: 'V2' }, { m: '3', gun: 5, vardiya: 'V1' }] }); ac('/plan/kapasite'); await izgara();
    expect(screen.getByText(/basınca ek mesai açılır/)).toBeTruthy(); fireEvent.click(hucre(/^ORN-T2, 20\.10 Sal/)); expect(basliklar()).toEqual(['Ek mesai', 'Günün işleri (1)']);
    fireEvent.keyDown(document, { key: 'Escape' }); fireEvent.click(screen.getByRole('button', { name: /^Ek mesaili 2/ })); sec('Neyin doluluğu', 'Kişi'); expect(screen.getAllByRole('rowheader')).toHaveLength(1);
    cleanup(); vi.unstubAllGlobals();
    kur(MALIYETSIZ, { vardiyaTek: true }, false); ac('/plan/kapasite'); await izgara(); expect(screen.queryByText(/basınca ek mesai/)).toBeNull();
    fireEvent.click(hucre(/^ORN-T2, 20\.10 Sal/)); expect(basliklar()).toEqual(['Günün işleri (1)', 'Ek mesai']);
  }, 20000);

  it('mesai kurallarını (ücret) yalnız maliyet gören görür; kişi sayacı herkese açıktır', async () => {
    kur(MALIYETSIZ); ac('/plan/kapasite'); await izgara(); menu('Mesai kuralları ve kişi sayacı');
    const p = within(await screen.findByRole('dialog', { name: 'Mesai kuralları ve kişi sayacı' }, BEKLE));
    expect(p.getByRole('heading', { name: 'Fazla mesai sayacı' })).toBeTruthy(); expect(p.queryByRole('heading', { name: 'Mesai kuralları' })).toBeNull(); expect(p.queryByText(/TL/)).toBeNull();
  }, 20000);

  it('plan yoksa ne olacağını söyler ve Kokpit\'e götürür', async () => {
    kur(YONETICI, { plan: false }); ac('/plan/kapasite'); expect(await screen.findByText('Plan yok. Kurulunca tezgâhların doluluğu burada görünür.', {}, BEKLE)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "Kokpit'e git" })); await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan'); }, BEKLE);
  }, 20000);
});
