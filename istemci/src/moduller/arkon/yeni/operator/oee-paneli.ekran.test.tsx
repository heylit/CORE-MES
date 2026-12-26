import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { TerminalOeeCevabi } from '#paylasilan/sozlesme/rapor.ts';
import type { PlannedDown } from '../cekirdek/tipler.ts';
import { arkonAc, OPERATOR, sunucuKur, type Deneme } from '../test-ortak.tsx';
import { Analiz, DurumSeridi } from './Analiz.tsx';
import { analizIstegi } from './hesap-istekleri.ts';
import { useTerminalOeesi } from './kancalar.ts';
import { sunucuOraniniYaz, vardiyaHesabi } from './kurallar.ts';
import { vardiyaOzetiAcilabilirMi, vardiyaOzetiniAc } from './vardiya-ozeti-istegi.ts';

// 5251: terminalin OEE parçaları sunucudandır, OEE sayfasıyla aynı çıkar. Paket ve kişi adları uydurmadır.
// Analiz paneli dar düzendedir; genişte aynı oranları vardiya özeti yazar.
beforeEach(() => { Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true }); });
afterEach(() => { Reflect.deleteProperty(window, 'innerWidth'); cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const ARA = { timeout: 10000 };
const OLCU: TerminalOeeCevabi = {
  planliDk: 450, calismaDk: 390, kullanilabilirlik: 0.8667, performans: 0.923, kalite: 0.8889, oee: 0.7111, saglam: 80, hurda: 10, kararBekleyen: 0, vardiyasiz: false,
};
type Cevap = TerminalOeeCevabi | null | Promise<TerminalOeeCevabi | null>;
let no = 0;
async function ac(oee: (sira: number) => Cevap) {
  const istasyon = `OP-${String((no += 1))}`;
  const paket = {
    id: 'tmi-ie-92', no: 'UE-DENEME-91', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: istasyon,
    target: 5000, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], steps: [], status: 'published', version: 1, dirty: false,
    createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: { emirId: 91, isEmriId: 92, saglam: 12, hatali: 0 },
  };
  const kisi: Deneme = { ...OPERATOR, istasyon, kullanici: { ...OPERATOR.kullanici, islemler: [...OPERATOR.kullanici.islemler, 'terminal.uret'] } };
  sunucuKur(kisi, { belgeler: {
    pkgs: [{ kimlik: paket.id, surum: 1, govde: paket }],
    results: [{ kimlik: paket.id, surum: 1, govde: { id: paket.id, no: paket.no, good: 12, scrap: 0, state: 'running' } }],
    kv: [
      { kimlik: 'plant', surum: 1, govde: { v: { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: istasyon, name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] } } },
      { kimlik: 'shifts', surum: 1, govde: { v: [{ name: 'A', start: '00:00', end: '12:00', breaks: [] }, { name: 'B', start: '12:00', end: '00:00', breaks: [] }] } },
    ],
  } });
  const asil = globalThis.fetch;
  const sorulan: URLSearchParams[] = [];
  const cevap = (govde: unknown, kod = 200) => new Response(JSON.stringify(govde), { status: kod, headers: { 'Content-Type': 'application/json' } });
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const u = new URL(adres, 'http://tmi.yerel');
    if (u.pathname === '/api/uretim-emirleri/terminal-vardiyasi') return cevap({ hatali: 0, is: null });
    if (u.pathname !== '/api/oee/terminal') return asil(adres, istek);
    sorulan.push(u.searchParams);
    const c = await oee(sorulan.length);
    return c === null ? cevap({ kod: 'SUNUCU', mesaj: 'x' }, 500) : cevap(c);
  });
  arkonAc('/uretim-terminali');
  expect(await screen.findByRole('heading', { name: /UE-DENEME-91/ }, ARA)).toBeTruthy();
  return { istasyon, sorulan };
}
const analiziAc = async () => {
  await waitFor(() => { expect(analizIstegi.acilabilirMi()).toBe(true); });
  act(() => { analizIstegi.ac(); });
  await waitFor(() => { expect(document.querySelector('.tc-ay1-oee')).not.toBeNull(); }, ARA);
};
const parca = (ad: string) => [...document.querySelectorAll('.tc-ay1-oee-liste li')].find((l) => l.textContent.startsWith(ad));
const oranlar = () => [document.querySelector('.tc-ay1-oee-deger')?.textContent, ...['Kullanılabilirlik', 'Performans', 'Kalite'].map((a) => parca(a)?.querySelector('b')?.textContent)];
const bekle = (ms: number) => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));

describe('5251 terminalde OEE', () => {
  it('oranlar, süre ve adet sunucudandır; panel açılmadan sorulmaz, vardiyanın iki ucu birden sorulur', async () => {
    const { istasyon, sorulan } = await ac(() => OLCU);
    await bekle(400);
    expect(sorulan).toEqual([]);
    await analiziAc();
    await waitFor(() => { expect(oranlar()).toEqual(['%71', '%87', '%92', '%89']); }, ARA);
    // Yüzde terminalin her yerinde ve ekran okuyucuda aynı yazılır.
    expect(document.querySelector('.tc-ay1-oee svg')!.getAttribute('aria-label')).toBe('OEE %71');
    expect([...document.querySelectorAll('body *')].filter((e) => e.childElementCount === 0 && /\d%/.test(e.textContent)).map((e) => e.textContent)).toEqual([]);
    expect(parca('Kullanılabilirlik')!.getAttribute('title')).toBe('Çalışma 390 / planlı 450 dk');
    expect(parca('Kalite')!.getAttribute('title')).toBe('80 iyi · 10 hurda ve red');
    expect(document.querySelector('.tc-ay1-olcut')!.textContent).toMatch(/^Vardiya üretimi · bu makine80iyi.*10 hurda ve red$/);
    expect(sorulan[0]!.get('istasyon')).toBe(istasyon);
    expect(Date.parse(sorulan[0]!.get('bitis')!) - Date.parse(sorulan[0]!.get('baslangic')!)).toBe(12 * 3600e3);
  }, 40000);

  it('okunamazsa oranlar "—" kalır, terminalin kendi hesabı yazılmaz', async () => {
    const { sorulan } = await ac(() => null);
    await analiziAc();
    await waitFor(() => { expect(sorulan.length).toBeGreaterThan(0); }, ARA);
    await bekle(200);
    expect(oranlar()).toEqual(['—', '—', '—', '—']);
    expect(parca('Kullanılabilirlik')!.getAttribute('title')).toBe('Okunmadı');
  }, 40000);

  it('sayımı olup çalışma kaydı olmayan makinede adet görünür, oran boştur; vardiyası girilmemişse nedeni yazar', async () => {
    const bos = { ...OLCU, planliDk: null, calismaDk: 0, kullanilabilirlik: null, performans: null, kalite: null, oee: null };
    await ac(() => bos);
    await analiziAc();
    await waitFor(() => { expect(document.querySelector('.tc-ay1-olcut b')!.textContent).toBe('80iyi'); }, ARA);
    expect(oranlar()).toEqual(['—', '—', '—', '—']);
    expect(document.querySelector('.tc-ay1-olcut-alt')!.textContent).toBe('10 hurda ve red');
    expect(screen.queryByText(/vardiya girilmemiş/)).toBeNull();
    cleanup();
    await ac(() => ({ ...bos, vardiyasiz: true }));
    await analiziAc();
    expect(await screen.findByText(/vardiya girilmemiş; OEE hesaplanmaz/, undefined, ARA)).toBeTruthy();
  }, 60000);

  it('sayımdan sonra yeniden okunur; geç gelen eski cevap yenisini ezmez', async () => {
    let birak: (c: TerminalOeeCevabi) => void = () => undefined;
    const { sorulan } = await ac((sira) => (sira === 1 ? new Promise((r) => { birak = r; }) : { ...OLCU, saglam: 81 }));
    await analiziAc();
    await waitFor(() => { expect(sorulan.length).toBe(1); }, ARA);
    fireEvent.click(screen.getAllByRole('button', { name: /İyi \+1/ })[0]!);
    await waitFor(() => { expect(document.querySelector('.tc-ay1-olcut b')!.textContent).toBe('81iyi'); }, ARA);
    birak({ ...OLCU, saglam: 5 });
    await bekle(200);
    expect(document.querySelector('.tc-ay1-olcut b')!.textContent).toBe('81iyi');
  }, 40000);

  it('istasyon ya da vardiya değişince eski sayı kalmaz; okunduktan sonra okuma düşerse sayı silinir', async () => {
    let cevap: () => Promise<Response> = () => Promise.resolve(new Response(JSON.stringify(OLCU), { headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', () => cevap());
    const A = { s: 0, e: 3600e3 }, B = { s: 3600e3, e: 7200e3 };
    const { result, rerender } = renderHook((p: { ist: string; v: { s: number; e: number }; n: number }) => useTerminalOeesi(p.ist, p.v, true, p.n), { initialProps: { ist: 'OP-X', v: A, n: 0 } });
    await waitFor(() => { expect(result.current?.saglam).toBe(80); });
    const okunan = cevap;
    cevap = () => new Promise<Response>(() => undefined);
    rerender({ ist: 'OP-Y', v: A, n: 0 });
    expect(result.current).toBeUndefined();
    rerender({ ist: 'OP-X', v: B, n: 0 });
    expect(result.current).toBeUndefined();
    cevap = okunan;
    rerender({ ist: 'OP-X', v: B, n: 1 });
    await waitFor(() => { expect(result.current?.saglam).toBe(80); });
    cevap = () => Promise.resolve(new Response('{}', { status: 500 }));
    rerender({ ist: 'OP-X', v: B, n: 2 });
    await waitFor(() => { expect(result.current).toBeNull(); });
  });

  it('karar bekleyen hatalı orana girmez, özette ve panelde yanında yazılır', async () => {
    await ac(() => ({ ...OLCU, hurda: 3, kararBekleyen: 2 }));
    await analiziAc();
    await waitFor(() => { expect(document.querySelector('.tc-ay1-olcut')!.textContent).toMatch(/3 hurda ve red · 2 karar bekliyor$/); }, ARA);
    act(() => { vardiyaOzetiniAc(); });
    const pencere = await screen.findByRole('dialog', undefined, ARA);
    await waitFor(() => { expect(pencere.textContent).toMatch(/Kalite%893 hurda ve red · 2 karar bekliyor/); }, ARA);
    expect(pencere.textContent).not.toMatch(/ayrıldı/);
  }, 40000);

  it('vardiya özeti panel açılmadan da sunucunun oranını yazar', async () => {
    await ac(() => OLCU);
    await waitFor(() => { expect(vardiyaOzetiAcilabilirMi()).toBe(true); });
    act(() => { vardiyaOzetiniAc(); });
    expect(await screen.findByText(/OEE %71 · kullanılabilirlik %87, performans %92, kalite %89\./, undefined, ARA)).toBeTruthy();
    expect(screen.getByRole('dialog').textContent).toMatch(/Kalite%8910 hurda ve red/);
  }, 40000);

  // Terminal defteri boştur: sunucunun saydığı parçanın çevrimi bilinmez.
  const ozetiAc = async () => {
    await waitFor(() => { expect(vardiyaOzetiAcilabilirMi()).toBe(true); });
    act(() => { vardiyaOzetiniAc(); });
    const pencere = await screen.findByRole('dialog', undefined, ARA);
    return () => [pencere.querySelector('.tc-ay1-ekip')!.textContent, pencere.querySelector('.tc-ay1-ekip .tc-ay2-cubuk')];
  };
  it.each<[string, Cevap, string]>([
    ['iyi parça yok', { ...OLCU, saglam: 0, performans: 0, kalite: 0, oee: 0 }, 'Bu vardiyada iyi parça yok'],
    ['sayım terminal defterinde yok', { ...OLCU, saglam: 50 }, 'Sayımlar terminalden girilmemiş; hedef hesaplanamıyor'],
    ['planlı süre yok', { ...OLCU, planliDk: 0, kullanilabilirlik: null, performans: null, oee: null }, 'Planlı süre yok'],
    ['okunamadı', null, 'Planlı süre okunmadı'],
  ])('ekip hedefi uydurulmaz: %s', async (_ad, c, neden) => {
    await ac(() => c);
    const kutu = await ozetiAc();
    await waitFor(() => { expect(kutu()).toEqual([`Ekip hedefi—${neden}`, null]); }, ARA);
    cleanup();
    await ac(() => c);
    await analiziAc();
    await bekle(200);
    expect(document.querySelector('.tc-ay1-analiz')!.textContent).not.toMatch(/Planlı hızın/);
  }, 60000);

  it('cevap beklenirken "okunuyor", düşünce "okunmadı" yazar', async () => {
    let birak: (c: null) => void = () => undefined;
    await ac(() => new Promise<null>((r) => { birak = r; }));
    const kutu = await ozetiAc();
    await waitFor(() => { expect([screen.queryByText(/OEE okunuyor\./) !== null, kutu()[0]]).toEqual([true, 'Ekip hedefi—Planlı süre okunuyor']); }, ARA);
    birak(null);
    await waitFor(() => { expect([screen.queryByText(/OEE okunmadı\./) !== null, kutu()[0]]).toEqual([true, 'Ekip hedefi—Planlı süre okunmadı']); }, ARA);
  }, 40000);

  it.each([[0], [12]])('vardiyası girilmemiş makinede özetin başlığı nedeni yazar (%i sayım)', async (saglam) => {
    await ac(() => ({ ...OLCU, planliDk: null, calismaDk: 0, kullanilabilirlik: null, performans: null, kalite: null, oee: null, saglam, hurda: 0, vardiyasiz: true }));
    await ozetiAc();
    expect(await screen.findByText(/Bu makinenin iş merkezine vardiya girilmemiş; OEE hesaplanmaz\./, undefined, ARA)).toBeTruthy();
  }, 40000);

  it.each([['8 saatlik vardiya', 8, 9], ['vardiya dışında bütün gün', 24, 9]])('şeritte saat yazıları üst üste binmez: %s', (_ad, saat, adet) => {
    const h = vardiyaHesabi({ ev: [], cn: [], sh: { name: 'A', s: 0, e: saat * 3600e3, breaks: [], label: 'Vardiya A', tanimsiz: false } }, 3600e3, { planliMi: () => false, durusPencereleri: () => [] });
    const { container } = render(<DurumSeridi c={h} simdi={3600e3} duruslar={[]} nedenAdiOku={() => null} planliMi={() => false} />);
    const yer = [...container.querySelectorAll('.tc-ay1-serit-saat')].map((e) => Number(e.getAttribute('x')));
    expect(yer).toHaveLength(adet);
    expect(Math.min(...yer.slice(1).map((x, i) => x - yer[i]!))).toBeGreaterThanOrEqual(56);
  });

  it('"OEE dışı" yalnız takvimdeki planlı duruştur; planlı nedenle durdurmak ayrı yazılır', () => {
    const dk = 60e3, planliMi = (k: string | null | undefined) => k === 'P';
    const takvim = [{ s: 100 * dk, e: 120 * dk, d: { title: 'Bakım' } as PlannedDown }];
    const h = vardiyaHesabi({
      ev: [{ at: 0, state: 'running' }, { at: 200 * dk, state: 'stopped', reason: 'P' }, { at: 230 * dk, state: 'running' }], cn: [],
      sh: { name: 'A', s: 0, e: 480 * dk, breaks: [], label: 'Vardiya A', tanimsiz: false },
    }, 300 * dk, { planliMi, durusPencereleri: () => takvim });
    const ciz = (sunucu: TerminalOeeCevabi | null, c = h) => {
      render(<Analiz c={c} sunucu={sunucu} simdi={300 * dk} duruslar={takvim} nedenAdiOku={() => null} planliMi={planliMi} />);
      const metin = [...document.querySelectorAll('.tc-ay1-olcut-alt')].at(-1)!.textContent;
      cleanup();
      return metin;
    };
    expect(ciz(OLCU, sunucuOraniniYaz(h, OLCU))).toBe('Duruş yok · takvimde planlı 20 dk (OEE dışı) · planlı nedenle 30 dk');
    expect(ciz(null)).toBe('Duruş yok · planlı 50 dk (OEE dışı)');
  });
});
