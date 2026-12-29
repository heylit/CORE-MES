import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { OKUYAN, rrAc, sunucuKur } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';
import { tabloAc, tabloHucresi, tabloSatiri } from './test-tablo.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 2555 a: tabloda işlem süresi boş adımın satırı eksiğini yazar, hücresi işaretlidir; fason adım ve süresi olan adım taşımaz. Veriler uydurmadır.
describe('2555 tabloda süresi boş adım', () => {
  it('süresi boş adımın eksiği satırında yazar, süresi olan ve fason adım görünmez', async () => {
    sunucuKur(OKUYAN, { durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, [
      adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, proc: null, ins: [] }), adimOrnegi({ id: 'o30', seq: 30, opNo: 30, proc: null, fasonId: '5', stationId: null, ins: [] }),
    ])]) });
    rrAc('/recete-rota/schema');
    const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    const tablo = await tabloAc(bolge);
    fireEvent.click(within(bolge).getByRole('button', { name: 'Tümü' }));
    const eksik = (op: string) => tabloHucresi(tablo, tabloSatiri(tablo, op), 'Eksik').textContent;
    expect(eksik('OP 20')).toContain('işlem süresi yok');
    expect([eksik('OP 10'), eksik('OP 30')].filter((x) => x?.includes('süre'))).toEqual([]);
    expect(['OP 10', 'OP 20', 'OP 30'].map((x) => tabloHucresi(tablo, tabloSatiri(tablo, x), 'İşlem dk').dataset.hal)).toEqual([undefined, 'eksik', undefined]);
  }, 30000);

  it('süresi girili ama istasyonu olmayan adımın satırı "süresi yok" demez, eksik olanı (istasyon) söyler (2553-2)', async () => {
    sunucuKur(OKUYAN, { durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, [adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, stationId: null, ins: [] })])]) });
    rrAc('/recete-rota/schema');
    const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    const tablo = await tabloAc(bolge);
    fireEvent.click(within(bolge).getByRole('button', { name: 'Tümü' }));
    expect(tabloHucresi(tablo, tabloSatiri(tablo, 'OP 20'), 'Eksik').textContent).toBe('istasyon yok');
    expect(tabloHucresi(tablo, tabloSatiri(tablo, 'OP 20'), 'İşlem dk').dataset.hal).toBeUndefined();
  }, 30000);
});
