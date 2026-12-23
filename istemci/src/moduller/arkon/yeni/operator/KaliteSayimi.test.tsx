import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { KAYIT_REDDI_OLAYI } from '../../../../../../arkon/web/src/data/gonderim-hatasi.ts';
import { ArkonBaglamiKaynagi, type ArkonBaglami } from '../veri/baglam.ts';
import { KaliteGorunumu } from './KaliteGorunumu.tsx';
import type { KaliteSayimi } from './KaliteSayimi.tsx';
import { kabulAdediOku, kabulAdediOnerisi, sayilmamisAdet, sayimKaydiKimligi, sayimsizBitirme } from './kurallar.ts';
import type { Is } from './tipler.ts';

// 4718: kalite istasyonunda adıma sağlam yazma. Değerler uydurmadır.

afterEach(cleanup);

describe('4718 adet kuralları', () => {
  const o = (target: number, good: number, scrap: number, saglam?: number) => ({ target, good, scrap, pkg: { id: 'p', tmi: { saglam } } }) as unknown as Is;
  it('yazılmamış adet: sağlam, hurda ve hatalı düşer; sıfırın altına inmez', () => {
    expect(sayilmamisAdet(o(10, 2, 1), 3)).toBe(4);
    expect(sayilmamisAdet(o(10, 2, 0), null)).toBe(8);
    expect(sayilmamisAdet(o(10, 9, 0), 4)).toBe(0);
  });
  it('sunucunun saydığı sağlam ekrandakinden büyükse o esastır', () => {
    expect(sayilmamisAdet(o(10, 0, 0, 7), 0)).toBe(3);
    expect(sayilmamisAdet(o(10, 8, 0, 7), 0)).toBe(2);
  });
  it('öneri: bulunan kusurludan henüz ayrılmamış olan düşer', () => {
    expect(kabulAdediOnerisi(10, { Kritik: 0, Majör: 2, Minör: 1 }, 0)).toBe(7);
    expect(kabulAdediOnerisi(8, { Kritik: null, Majör: 2, Minör: null }, 2)).toBe(8);
    expect(kabulAdediOnerisi(1, { Kritik: null, Majör: 4, Minör: 'hata' }, 0)).toBe(0);
  });
  it('karar kimliği yalnız kararın adedini yazan kayda konur; araya giren sayım kimliksiz gider (reddedilen)', () => {
    expect(sayimKaydiKimligi({ cid: 'lot:D-1', iyi: 25 }, 25)).toEqual({ cid: 'lot:D-1' });
    expect(sayimKaydiKimligi({ cid: 'lot:D-1', iyi: 25 }, 26)).toEqual({});
    expect(sayimKaydiKimligi(null, 25)).toEqual({});
  });
  it('sayımsız bitirme yalnız kalite istasyonunda, sağlam ve hatalı hiç yazılmamışken sorulur', () => {
    expect(sayimsizBitirme(true, 0, 0)).toBe(true);
    expect(sayimsizBitirme(true, 0, null)).toBe(true);
    expect(sayimsizBitirme(true, 0, undefined)).toBe(true);
    expect(sayimsizBitirme(true, 1, 0)).toBe(false);
    expect(sayimsizBitirme(true, 0, 1)).toBe(false);
    expect(sayimsizBitirme(false, 0, 0)).toBe(false);
  });
  it('alan: boşsa öneri, kalandan fazlası ve sayı olmayan hata', () => {
    expect(kabulAdediOku('', 7, 10)).toBe(7);
    expect(kabulAdediOku('10', 7, 10)).toBe(10);
    expect(kabulAdediOku('0', 7, 10)).toBe(0);
    expect(kabulAdediOku('11', 7, 10)).toBe('hata');
    expect(kabulAdediOku('x', 7, 10)).toBe('hata');
  });
});

const IS = { no: 'IE-2', part: 'Deneme', op: 'Op 20', due: '—', target: 40, cycle: 0, state: 'running', good: 0, scrap: 0, meas: {}, pins: [], pkg: { id: 'p-2', tmi: { aql: { n: 13, ac: 1, re: 2 } } } } as unknown as Is;
type Sonuc = Record<string, unknown> & { lotKarari?: Record<string, unknown> };

// Sahte depo kararı kendisi saklar; `kaydet` sunucunun karar kaydını basıp ekranı uyarmasıdır.
function kur(ek: Partial<KaliteSayimi> = {}, { izinli = true, is = IS }: { izinli?: boolean; is?: Is } = {}) {
  let sonuc: Sonuc = { id: 'p-2', meas: {}, pins: [] };
  const dinleyen = new Set<(m: unknown) => void>();
  const depo = {
    DB: { all: async () => [], get: async () => sonuc, put: async (_s: string, v: Sonuc) => { sonuc = v; } },
    Bus: { on: (f: (m: unknown) => void) => { dinleyen.add(f); return () => { dinleyen.delete(f); }; }, send: vi.fn() },
  };
  const yaz = vi.fn((_adet: number, _kimlik?: string) => true);
  const sayim: KaliteSayimi = { iyi: 0, kalan: 40, hatali: 0, hataliAdi: 'Hatalı', ayrilan: 0, kapali: null, yaz, hataliAyir: null, duzelt: null, ...ek };
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const sar = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={istemci}><MemoryRouter>
      <ArkonBaglamiKaynagi.Provider value={{ depo, kisi: { name: 'Kalite K' } } as unknown as ArkonBaglami}>{children}</ArkonBaglamiKaynagi.Provider>
    </MemoryRouter></QueryClientProvider>
  );
  const soyle = () => {};
  const ekran = (s: KaliteSayimi) => <KaliteGorunumu istasyon="KAL" is={is} izinli={izinli} olcebilir soyle={soyle} okut={null} sayim={s} />;
  const { rerender } = render(ekran(sayim), { wrapper: sar });
  return {
    yaz, sonuc: () => sonuc,
    degis: (y: Partial<KaliteSayimi>) => { rerender(ekran({ ...sayim, ...y })); },
    kaydet: async (karar: 'Kabul' | 'Ret', no = 'LOT-2026-7') => {
      sonuc = { ...sonuc, lotKarari: { ...sonuc.lotKarari, kayit: { no, karar } } };
      await act(async () => { for (const f of [...dinleyen]) f({ type: '$db', store: 'results', id: 'p-2' }); await new Promise((r) => setTimeout(r, 20)); });
    },
  };
}
const lot = () => within(screen.getByRole('region', { name: 'Lot kararı' }));
const sayimBolumu = () => within(screen.getByRole('region', { name: 'Sayım' }));
const kusur = (sinif: string, n: string) => { fireEvent.change(lot().getByLabelText(`Bulunan ${sinif} kusurlu`), { target: { value: n } }); };
async function kabul(d: ReturnType<typeof kur>, adet?: string) {
  await screen.findByRole('region', { name: 'Lot kararı' });
  kusur('Majör', '0');
  if (adet !== undefined) fireEvent.change(lot().getByLabelText('Kabul edilen adet'), { target: { value: adet } });
  fireEvent.click(lot().getByRole('button', { name: 'Kabul' }));
  await waitFor(() => { expect(d.sonuc().lotKarari?.['karar']).toBe('kabul'); });
}

describe('4718 lot Kabul\'ü adıma sağlam yazar', () => {
  it('adet boşsa kalanın tamamı; karar kaydı gelmeden yazılmaz, gelince kayıt numarasıyla bir kez yazılır', async () => {
    const d = kur();
    await kabul(d);
    expect(await sayimBolumu().findByText(/Karar kaydı bekleniyor/)).toBeTruthy();
    expect((sayimBolumu().getByRole('button', { name: 'Sağlam yaz' }) as HTMLButtonElement).disabled).toBe(true);
    expect(d.yaz).not.toHaveBeenCalled();
    await d.kaydet('Kabul');
    expect(d.yaz.mock.calls).toEqual([[40, 'lot:LOT-2026-7']]);
    await d.kaydet('Kabul');
    expect(d.yaz).toHaveBeenCalledTimes(1);
  });

  it('bulunan kusurlu öneriden düşer; kısmi adet girilir, kalandan fazlasıyla Kabul verilmez', async () => {
    const d = kur();
    await screen.findByRole('region', { name: 'Lot kararı' });
    kusur('Majör', '1');
    expect(lot().getByText('Kabul edilince 39 parça adıma sağlam yazılır.')).toBeTruthy();
    fireEvent.change(lot().getByLabelText('Kabul edilen adet'), { target: { value: '41' } });
    expect(lot().getByText('En çok 40 parça kabul edilir.')).toBeTruthy();
    expect((lot().getByRole('button', { name: 'Kabul' }) as HTMLButtonElement).disabled).toBe(true);
    await kabul(d, '25');
    await d.kaydet('Kabul');
    expect(d.yaz.mock.calls).toEqual([[25, 'lot:LOT-2026-7']]);
  });

  it('kayıt gelene dek kalan azaldıysa yalnız kalan yazılır (iki terminal, Risk K2)', async () => {
    const d = kur();
    await kabul(d);
    d.degis({ iyi: 30, kalan: 10 });
    await d.kaydet('Kabul');
    expect(d.yaz.mock.calls).toEqual([[10, 'lot:LOT-2026-7']]);
  });

  it('sunucu Ret kaydederse ya da kararı reddederse adet yazılmaz (reddedilen)', async () => {
    const d = kur();
    await kabul(d);
    await d.kaydet('Ret');
    expect(d.yaz).not.toHaveBeenCalled();
    cleanup();
    const e = kur();
    await kabul(e);
    act(() => { window.dispatchEvent(new CustomEvent(KAYIT_REDDI_OLAYI, { detail: { store: 'results', msg: 'x', kararAt: e.sonuc().lotKarari?.['at'] } })); });
    await e.kaydet('Kabul');
    expect(e.yaz).not.toHaveBeenCalled();
  });

  it('başkasının verdiği kayıtlı karar açılınca adet yazılmaz; kalan Sayım bölümünde görünür', async () => {
    const d = kur();
    await kabul(d, '0');
    await d.kaydet('Kabul');
    expect(d.yaz).not.toHaveBeenCalled();
    expect(sayimBolumu().getByText('40 parça yazılmadı')).toBeTruthy();
  });

  it('sayım kapalıyken adet sorulmaz ama karar verilir; nedeni Sayım bölümünde yazar', async () => {
    const d = kur({ kapali: 'İş başlamadı' });
    await screen.findByRole('region', { name: 'Lot kararı' });
    expect(lot().queryByLabelText('Kabul edilen adet')).toBeNull();
    expect(sayimBolumu().getByText('İş başlamadı')).toBeTruthy();
    expect(sayimBolumu().queryByRole('button', { name: 'Sağlam yaz' })).toBeNull();
    await kabul(d);
    d.degis({ kapali: null });
    await d.kaydet('Kabul');
    expect(d.yaz).not.toHaveBeenCalled();
  });
});

describe('4718 Sayım bölümü', () => {
  it('karar verebilen kişide karar verilmeden ikinci adet alanı ve Hatalı ayır yok; karardan sonra kalan için açılır', async () => {
    const d = kur({ hataliAyir: () => {} });
    await screen.findByRole('region', { name: 'Lot kararı' });
    expect(screen.getAllByLabelText(/adet$/)).toHaveLength(1);
    expect(sayimBolumu().queryByRole('button')).toBeNull();
    expect(sayimBolumu().getByText('Önce lot kararı; kabul edilen adet buraya yazılır.')).toBeTruthy();
    await kabul(d, '39');
    await d.kaydet('Kabul');
    d.degis({ iyi: 39, kalan: 1, hataliAyir: () => {} });
    expect((sayimBolumu().getByRole('button', { name: 'Sağlam yaz' }) as HTMLButtonElement).disabled).toBe(false);
    expect(sayimBolumu().getByRole('button', { name: 'Hatalı ayır' })).toBeTruthy();
  });

  it('karar veremeyen kişide ve lot muayenesi durdurulan parçada elle yazma açıktır', async () => {
    kur({}, { izinli: false });
    await screen.findByRole('region', { name: 'Sayım' });
    expect(sayimBolumu().getByRole('button', { name: 'Sağlam yaz' })).toBeTruthy();
    cleanup();
    kur({}, { is: { ...IS, pkg: { id: 'p-2', tmi: { aql: { durduruldu: true } } } } as unknown as Is });
    await screen.findByRole('region', { name: 'Sayım' });
    expect(sayimBolumu().getByRole('button', { name: 'Sağlam yaz' })).toBeTruthy();
  });

  it('kalan parça elle yazılır, kimliksiz; kalandan fazlası ve sıfır yazılmaz', async () => {
    const d = kur({ iyi: 30, kalan: 10 }, { izinli: false });
    await screen.findByRole('region', { name: 'Sayım' });
    const alan = sayimBolumu().getByLabelText('Sağlam adet');
    const dugme = () => sayimBolumu().getByRole('button', { name: 'Sağlam yaz' }) as HTMLButtonElement;
    for (const m of ['11', '0', 'x']) { fireEvent.change(alan, { target: { value: m } }); expect(dugme().disabled).toBe(true); }
    fireEvent.change(alan, { target: { value: '4' } });
    fireEvent.click(dugme());
    expect(d.yaz.mock.calls).toEqual([[4]]);
  });

  it('kalan yoksa Hatalı ayır da sağlam alanı da çizilmez', async () => {
    kur({ iyi: 40, kalan: 0, hataliAyir: () => {} }, { izinli: false });
    await screen.findByRole('region', { name: 'Sayım' });
    expect(sayimBolumu().queryByRole('button', { name: 'Hatalı ayır' })).toBeNull();
    expect(sayimBolumu().queryByLabelText('Sağlam adet')).toBeNull();
  });
  it('reddedilen lotta sağlam yazılmaz (reddedilen)', async () => {
    const d = kur();
    await screen.findByRole('region', { name: 'Lot kararı' });
    kusur('Majör', '2');
    fireEvent.change(lot().getByLabelText('Lot kararı gerekçesi'), { target: { value: 'çapak' } });
    fireEvent.click(lot().getByRole('button', { name: 'Red' }));
    expect(await sayimBolumu().findByText('Lot reddedildi; kalan parça sağlam yazılmaz.')).toBeTruthy();
    expect(sayimBolumu().queryByRole('button', { name: 'Sağlam yaz' })).toBeNull();
    await d.kaydet('Ret');
    expect(d.yaz).not.toHaveBeenCalled();
  });

  it('sayım izni olmayan rolde yalnız okunur; hatalı bilinmiyorsa "—"', async () => {
    kur({ yaz: null, hatali: null });
    await screen.findByRole('region', { name: 'Sayım' });
    expect(sayimBolumu().queryByRole('button')).toBeNull();
    expect(sayimBolumu().getByText('—')).toBeTruthy();
    expect(lot().queryByLabelText('Kabul edilen adet')).toBeNull();
  });
});
