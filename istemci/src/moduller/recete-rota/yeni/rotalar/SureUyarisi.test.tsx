import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { OKUYAN, rrAc, sunucuKur } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 2555 a: akış tablosunda işlem süresi boş adımın satırı eksiğini yazar, kutusu "gir" der; fason adım ve süresi olan adım taşımaz. Veriler uydurmadır.
describe('2555 akış tablosunda süresi boş adım', () => {
  it('süresi boş adımın eksiği satırında yazar, süresi olan ve fason adım görünmez', async () => {
    sunucuKur(OKUYAN, { durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, [
      adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, proc: null, ins: [] }), adimOrnegi({ id: 'o30', seq: 30, opNo: 30, proc: null, fasonId: '5', stationId: null, ins: [] }),
    ])]) });
    rrAc('/recete-rota/schema');
    const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    fireEvent.click(await within(bolge).findByRole('button', { name: /Akış tablosu/ }));
    const tablo = await within(bolge).findByRole('region', { name: 'MM-0001 rotası' });
    const eksikler = within(tablo).getAllByRole('button', { name: /işlem süresi yok/ });
    expect(eksikler.map((x) => x.getAttribute('aria-label'))).toEqual(['OP 20 eksik: işlem süresi yok']);
    expect((within(tablo).getByLabelText('OP 20 İşlem dk') as HTMLInputElement).placeholder).toBe('gir');
  }, 30000);

  it('süresi girili ama istasyonu olmayan adımın satırı "süresi yok" demez, eksik olanı (istasyon) söyler (2553-2)', async () => {
    sunucuKur(OKUYAN, { durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, [adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, stationId: null, ins: [] })])]) });
    rrAc('/recete-rota/schema');
    const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    fireEvent.click(await within(bolge).findByRole('button', { name: /Akış tablosu/ }));
    const tablo = await within(bolge).findByRole('region', { name: 'MM-0001 rotası' });
    expect([...tablo.querySelectorAll('tbody .tc-rr1-at-sure')].map((x) => x.textContent)).toEqual([expect.stringMatching(/ sa$/), '']);
    expect(within(tablo).getAllByRole('button', { name: /eksik:/ }).map((x) => x.textContent)).toEqual(['istasyon yok']);
  }, 30000);
});
