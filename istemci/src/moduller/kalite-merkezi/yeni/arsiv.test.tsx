import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { arsivlikMi } from './arsiv.ts';
import type { TestKayitlari } from './test-ortak.tsx';
import { kayitYazmalari, kmAc, MUAYENECI } from './test-ortak.tsx';

const SIMDI = '2026-03-04';
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse(`${SIMDI}T10:00:00+03:00`));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); localStorage.clear(); });

const ESKI = '2024-03-03T09:00:00.000Z', SINIR = '2024-03-04T09:00:00.000Z', YENI = '2026-03-03T09:00:00.000Z';

describe('Arşivlik kayıt', () => {
  it('24 ayın iki yanı; açılış gününe değil son yazılışa, varsa kapanış gününe bakar', () => {
    const n = { _id: 'n', durum: 'Kapalı', tarih: '2020-01-01' };
    expect([ESKI, SINIR, YENI].map((_degisti) => arsivlikMi('ncr', { ...n, _degisti }, SIMDI))).toEqual([true, false, false]);
    expect(arsivlikMi('capa', { _id: 'd', durum: 'Kapalı', kapanis: '2024-03-03', _degisti: YENI }, SIMDI)).toBe(true);
    expect(arsivlikMi('capa', { _id: 'd', durum: 'Kapalı', kapanis: '2024-03-04', _degisti: ESKI }, SIMDI)).toBe(false);
  });

  it('açık, bekleyen ve günü bilinmeyen kayıt girmez; elle arşivlenmiş kapalı kayıt girer, yeniden açılan girmez', () => {
    expect(arsivlikMi('ncr', { _id: 'n', durum: 'Kapalı', tarih: '2020-01-01' }, SIMDI)).toBe(false);
    expect(arsivlikMi('ncr', { _id: 'n', durum: 'Açık', _degisti: ESKI }, SIMDI)).toBe(false);
    expect(arsivlikMi('ncr', { _id: 'n', durum: 'Kapalı', arsiv: true, _degisti: YENI }, SIMDI)).toBe(true);
    expect(arsivlikMi('ncr', { _id: 'n', durum: 'Açık', arsiv: true, _degisti: ESKI }, SIMDI)).toBe(false);
    expect(['Kabul', 'Ret', 'Beklemede', undefined].map((sonuc) => arsivlikMi('insp', { _id: 'i', sonuc, _degisti: ESKI }, SIMDI))).toEqual([true, true, false, false]);
    expect(arsivlikMi('lot', { _id: 'l', karar: 'Kabul', _degisti: ESKI }, SIMDI)).toBe(true);
    expect(arsivlikMi('lot', { _id: 'l', karar: 'Kabul', tip: 'reset', _degisti: ESKI }, SIMDI)).toBe(false);
    expect(arsivlikMi('lot', { _id: 'l', _degisti: ESKI }, SIMDI)).toBe(false);
    expect(arsivlikMi('frm', { _id: 'f', durum: 'Onaylandı', _degisti: ESKI }, SIMDI)).toBe(true);
    expect(arsivlikMi('frm', { _id: 'f', durum: 'Taslak', _degisti: ESKI }, SIMDI)).toBe(false);
    expect(arsivlikMi('vir', { _id: 'v', durum: 'Kapalı', _degisti: ESKI }, SIMDI)).toBe(true);
  });
});

const suzgec = (ad: string) => screen.findByRole('button', { name: ad });

describe('Listenin Arşiv süzgeci', () => {
  const NCR = [
    { _id: 'a', no: 'ORN-NCR-1', durum: 'Açık', tarih: '2023-01-01', arsiv: true, _degisti: ESKI },
    { _id: 'k', no: 'ORN-NCR-2', durum: 'Kapalı', tarih: '2023-01-01', _degisti: YENI },
    { _id: 'e', no: 'ORN-NCR-3', durum: 'Kapalı', tarih: '2023-01-01', _degisti: ESKI },
  ];
  it('arşivlik kayıt yalnız Arşiv\'dedir; öteki süzgeçlerde ve sayıda yoktur, hiçbir şey yazılmaz', async () => {
    const { yazmalar } = kmAc('uygunsuzluklar', MUAYENECI, { ncr: NCR });
    expect(await screen.findByText('ORN-NCR-1')).toBeTruthy();
    expect(screen.queryByText('ORN-NCR-2')).toBeNull();
    fireEvent.click(await suzgec('Kapalı 1'));
    expect(await screen.findByText('ORN-NCR-2')).toBeTruthy();
    expect(screen.queryByText('ORN-NCR-3')).toBeNull();
    fireEvent.click(await suzgec('Arşiv 1'));
    expect(await screen.findByText('ORN-NCR-3')).toBeTruthy();
    expect(screen.queryByText('ORN-NCR-2')).toBeNull();
    expect(kayitYazmalari(yazmalar, 'ncr')).toEqual([]);
  });

  it('arama boşsa arşivdeki eşleşmeyi söyler ve açar', async () => {
    kmAc('uygunsuzluklar', MUAYENECI, { ncr: NCR });
    await screen.findByText('ORN-NCR-1');
    fireEvent.change(screen.getByPlaceholderText(/No, parça, lot/), { target: { value: 'ORN-NCR-3' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Arşiv içinde 1 kayıt' }));
    expect(await screen.findByText('ORN-NCR-3')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/No, parça, lot/), { target: { value: 'ORN-YOK' } });
    await screen.findByText('“ORN-YOK” için Arşiv süzgecinde kayıt yok.');
    expect(screen.queryByRole('button', { name: /içinde/ })).toBeNull();
  });

  it('arşivlik kayıt yoksa süzgeç çizilmez', async () => {
    kmAc('uygunsuzluklar', MUAYENECI, { ncr: NCR.slice(0, 2) });
    await screen.findByText('ORN-NCR-1');
    expect(screen.queryByRole('button', { name: /^Arşiv/ })).toBeNull();
  });

  it.each([
    ['uygunsuzluklar', { capa: [{ _id: 'x', no: 'ORN-X', durum: 'Kapalı', kapanis: '2020-01-01' }] }],
    ['uygunsuzluklar', { vir: [{ _id: 'x', no: 'ORN-X', durum: 'Kapalı', _degisti: ESKI }] }],
    ['kayitlar', { insp: [{ _id: 'x', no: 'ORN-X', sonuc: 'Kabul', _degisti: ESKI }] }],
    ['lot-kabul', { lot: [{ _id: 'x', no: 'ORN-X', karar: 'Kabul', _degisti: ESKI }] }],
    ['kayitlar', { frm: [{ _id: 'x', ad: 'ORN-X', kod: 'F1', durum: 'Onaylandı', _degisti: ESKI }] }],
  ] as const)('%s listesinde de vardır; satırdan ve bağlantıyla açılır', async (gorunum, kayitlar) => {
    kmAc(gorunum, MUAYENECI, kayitlar as unknown as TestKayitlari);
    const cip = await screen.findByRole('button', { name: /^Arşiv( 1)?$/ });
    expect(screen.queryByText('ORN-X')).toBeNull();
    fireEvent.click(cip);
    fireEvent.click((await screen.findAllByText('ORN-X'))[0]!);
    expect((await screen.findAllByRole('dialog')).length).toBe(1);
    // Yazma yetkilisi neden düzenleyemediğini okur; ötekilerin kendi görüntüleme penceresi vardır.
    if (gorunum === 'lot-kabul') expect(screen.getByText('Kayıt kapalı; değiştirilemez.').closest('.tc-km-onizleme')).toBeNull();
    cleanup();
    // Bağlantıyla gelinen kayıt da açılır; listede görünmese de.
    kmAc(`${gorunum}?ac=x`, MUAYENECI, kayitlar as unknown as TestKayitlari);
    expect((await screen.findAllByRole('dialog')).length).toBe(1);
  });
});
