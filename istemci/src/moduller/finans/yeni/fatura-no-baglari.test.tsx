import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { csvIndir } from '../../../ortak/veri/csv.ts';
import { belge, ornekHamVeri } from './ornek-ham-veri.ts';
import { finansAc, komutToplayici, OKUYAN, sunucuKur, YAZAN } from './test-ortak.tsx';
import { finansiKur } from './veri.ts';

vi.mock('../../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));
beforeAll(async () => { await Promise.all([import('./kayitlar/index.tsx'), import('./raporlar/index.tsx')]); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.mocked(csvIndir).mockClear(); });

// Açıklaması olan belgenin numarası motorun açıklamasında yoktur: numara yalnız ekranın belgeden okumasıyla bulunur.
const numarali = () => {
  const h = ornekHamVeri();
  h.belgeler = h.belgeler.map((b) => (b.id === 2 ? { ...b, belgeNo: 'ALS-77' } : b));
  return h;
};
const indirilenNolar = () => {
  const [, basliklar, satirlar] = vi.mocked(csvIndir).mock.lastCall!;
  return satirlar.map((s) => s[basliklar.indexOf('Fatura no')]);
};

describe('4947 fatura no ve skorun ekrandaki bağları', () => {
  it('ekrandaki arama fatura no ile bulur; "Excel\'e aktar" numarayı yazar', async () => {
    sunucuKur(OKUYAN, {}, numarali());
    finansAc('/finans/kayitlar');
    await screen.findAllByRole('row', { name: /Hammadde/ });
    fireEvent.change(screen.getByLabelText('Kayıtlarda ara'), { target: { value: 'als-77' } });
    await waitFor(() => expect(screen.queryAllByRole('row', { name: /S-1/ })).toHaveLength(0));
    expect(screen.getAllByRole('row', { name: /ALS-77.*Hammadde/ }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Excel'e aktar/ }));
    expect(indirilenNolar()).toContain('ALS-77');
  });

  it('"Kayıtları Excel\'e aktar" sayfa komutu da numarayı yazar', async () => {
    const t = komutToplayici();
    sunucuKur(OKUYAN, {}, numarali());
    finansAc('/finans/kayitlar', t.yaz);
    await screen.findAllByRole('row', { name: /Hammadde/ });
    act(() => { t.liste().find((k) => k.anahtar === 'excel')!.calistir(); });
    expect(indirilenNolar()).toContain('ALS-77');
  });

  it('ödemesi olan belgede fatura no kapalıdır ve nedeni alanın altında yazar', async () => {
    const h = numarali();
    h.belgeler = h.belgeler.map((b) => (b.id === 2 ? { ...b, kapanan: '100.00' } : b));
    sunucuKur(YAZAN, {}, h);
    finansAc('/finans/kayitlar');
    fireEvent.click((await screen.findAllByRole('row', { name: /Hammadde.*gecikti/ }))[0]!);
    const pencere = await screen.findByRole('dialog', { name: 'Kaydı düzenle' });
    expect((within(pencere).getByLabelText('Fatura no') as HTMLInputElement).disabled).toBe(true);
    expect(within(pencere).getByText('Ödemesi olan belgenin numarası değişmez; önce ödemesini iptal edin.')).toBeTruthy();
  });

  it('veri yeterliyse başlıkta skor rozeti puanıyla durur ve Durum ve öneriler\'e götürür', async () => {
    const h = ornekHamVeri();
    h.belgeler = [...h.belgeler, ...Array.from({ length: 24 }, (_, i) => belge({ id: 100 + i, belgeTarihi: `2026-0${String(4 + (i % 6))}-10`, vade: `2026-0${String(4 + (i % 6))}-28` }))];
    h.ayar = { ...h.ayar, bilancoDonen: '500000', bilancoStok: '1000', bilancoKvb: '100000', bilancoToplamBorc: '150000', bilancoOzkaynak: '400000', bilancoBirikmisKar: '50000' };
    const A = finansiKur(h).motor.runAnalysis();
    expect(A.yetersiz).toBe(false);
    sunucuKur(OKUYAN, {}, h);
    finansAc('/finans/kayitlar');
    const bag = await screen.findByRole('link', { name: `Sağlık skoru ${String(A.score)} · ${A.grade}` });
    fireEvent.click(bag);
    await screen.findByRole('region', { name: 'Durum ve öneriler' });
  });
});
