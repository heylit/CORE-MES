import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { kmAc, YONETICI } from '../test-ortak.tsx';

// 4367 D5: Ayarlar penceresinde müşteriye göre AQL listesi; kayıt `settings/genel`in `musteriAql` alanına Kaydet ile gider. Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

const FIRMALAR = [{ id: 7, kod: 'M-7', ad: 'ORN Musteri A' }, { id: 9, kod: null, ad: 'ORN Musteri B' }];
const firmaUcu = (yontem: string, yol: string) =>
  (yontem === 'GET' && yol === '/kalite-merkezi/musteri-firmalari' ? new Response(JSON.stringify({ firmalar: FIRMALAR }), { status: 200 }) : null);
const satir = (firma: string) => within(screen.getByRole('group', { name: firma }));
const VAR = { firmaId: 9, firma: 'ORN Musteri B', seviye: 'II', kritik: '%100', major: '0.65', minor: '2.5' };
const kaydedilen = (yazmalar: { yol: string; govde: unknown }[]) =>
  (yazmalar.find((y) => y.yol.endsWith('settings/genel/yaz'))?.govde as { govde: Record<string, unknown> } | undefined)?.govde;

describe('Ayarlar: müşteriye göre AQL (4367 D5)', () => {
  it('müşteri eklenince varsayılan AQL ile başlar, değer değişir ve Kaydet listeyi yazar; eklenen müşteri seçicide yinelenmez', async () => {
    const { yazmalar } = kmAc('ayarlar', YONETICI, { settings: [{ _id: 'genel', firma: 'Deneme Firma', seviye: 'II', kritik: '%100', major: '1.0', minor: '2.5' }] }, { uc: firmaUcu });
    const ekle = await screen.findByLabelText<HTMLSelectElement>('Müşteri ekle');
    await waitFor(() => expect([...ekle.options].map((o) => o.value)).toEqual(['', '7', '9']));
    fireEvent.change(ekle, { target: { value: '7' } });
    expect([...screen.getByLabelText<HTMLSelectElement>('Müşteri ekle').options].map((o) => o.value)).toEqual(['', '9']);
    expect(satir('ORN Musteri A').getByLabelText<HTMLSelectElement>(/Majör/).value).toBe('1.0');
    fireEvent.change(satir('ORN Musteri A').getByLabelText(/Majör/), { target: { value: '0.65' } });
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    await waitFor(() => expect(kaydedilen(yazmalar)).toBeDefined());
    expect(kaydedilen(yazmalar)?.['musteriAql']).toEqual([{ firmaId: 7, firma: 'ORN Musteri A', seviye: 'II', kritik: '%100', major: '0.65', minor: '2.5' }]);
  });

  it('var olan satır gösterilir ve Kaldır ile listeden çıkar; liste açılamazsa var olan satır yine düzenlenir', async () => {
    const { yazmalar } = kmAc('ayarlar', YONETICI, { settings: [{ _id: 'genel', firma: 'Deneme Firma', musteriAql: [VAR] }] });
    await screen.findByRole('group', { name: 'ORN Musteri B' });
    expect(satir('ORN Musteri B').getByLabelText<HTMLSelectElement>(/Majör/).value).toBe('0.65');
    expect(screen.queryByLabelText('Müşteri ekle')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaldır' }));
    expect(screen.getByText(/Müşteriye özel AQL yok/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Kaydet/ }));
    await waitFor(() => expect(kaydedilen(yazmalar)).toBeDefined());
    expect(kaydedilen(yazmalar)?.['musteriAql']).toEqual([]);
  });
});
