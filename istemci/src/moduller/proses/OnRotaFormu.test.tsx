import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { OnRotaSecenekleriCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { OnRotaFormu } from './OnRotaFormu.tsx';

// 4313-8: tip seçilince boş istasyon tipin varsayılanıyla dolar; elle seçilen ezilmez (Risk m1-m3). Örnek veri uydurmadır.
const SECENEKLER: OnRotaSecenekleriCevabi = {
  istasyonlar: [{ id: 1, kod: 'ORN-IST-1', ad: 'Torna hücresi' }, { id: 2, kod: 'ORN-IST-2', ad: 'Freze hücresi' }],
  makineler: [{ id: 11, kod: 'ORN-T1', ad: 'Torna 1', istasyonId: 1 }, { id: 21, kod: 'ORN-F1', ad: 'Freze 1', istasyonId: 2 }],
  operasyonTipleri: [
    { id: 1, kod: 'TRN', ad: 'CNC torna', grup: 'TAL', varsayilanIstasyonId: 1 },
    { id: 2, kod: 'FRZ', ad: 'CNC freze', grup: 'TAL', varsayilanIstasyonId: 2 },
    { id: 3, kod: 'CPK', ad: 'Çapak alma', grup: 'TAL', varsayilanIstasyonId: null },
    { id: 4, kod: 'SRT', ad: 'Sertleştirme', grup: 'ISL', varsayilanIstasyonId: 1 },
    { id: 5, kod: 'ESK', ad: 'Eski hücre işi', grup: 'TAL', varsayilanIstasyonId: 99 },
  ],
};

function cizdir() {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    if (yol === '/proses/on-rota-secenekleri') return new Response(JSON.stringify(SECENEKLER), { status: 200 });
    return new Response(JSON.stringify({ kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }), { status: 404 });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici>
      <OnRotaFormu onRota={null} liste={[]} kapat={() => undefined} kaydedildi={() => undefined} />
    </BildirimSaglayici></QueryClientProvider>,
  );
}
const op = async () => screen.findByRole('group', { name: 'OP 10' });
const tipSec = async (id: string) => { fireEvent.change(within(await op()).getByLabelText(/Operasyon tipi/), { target: { value: id } }); };
const istasyon = async () => (within(await op()).getByRole('combobox', { name: 'İstasyon' }) as HTMLSelectElement).value;
const makineler = async () => within(await op()).queryAllByRole('checkbox').map((k) => k.parentElement?.textContent ?? '');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Ön rota formu: tip seçilince istasyon (4313-8)', () => {
  it('boş istasyon tipin varsayılanıyla dolar ve makineler o istasyona süzülür; kendiliğinden dolan tip değişince yenilenir, varsayılansız tipte boşalır', async () => {
    cizdir();
    await tipSec('1');
    expect(await istasyon()).toBe('1');
    expect(await makineler()).toEqual(['ORN-T1 · Torna 1']);
    await tipSec('2');
    expect(await istasyon()).toBe('2');
    await tipSec('3');
    expect(await istasyon()).toBe('');
  });

  it('elle seçilen istasyon tip değişince korunur', async () => {
    cizdir();
    await tipSec('1');
    fireEvent.change(within(await op()).getByRole('combobox', { name: 'İstasyon' }), { target: { value: '2' } });
    await tipSec('1');
    expect(await istasyon()).toBe('2');
  });

  it('istasyon boş ama makine seçiliyse (Makineden) doldurulmaz', async () => {
    cizdir();
    fireEvent.click(within(await op()).getByRole('checkbox', { name: 'ORN-F1 · Freze 1' }));
    await tipSec('1');
    expect(await istasyon()).toBe('');
    expect((within(await op()).getByRole('checkbox', { name: 'ORN-F1 · Freze 1' }) as HTMLInputElement).checked).toBe(true);
  });

  it('dışarıda yapılan tipte istasyon sorulmaz; varsayılanı seçeneklerde olmayan tipte istasyon boş kalır', async () => {
    cizdir();
    await tipSec('4');
    expect(within(await op()).queryByRole('combobox', { name: 'İstasyon' })).toBeNull();
    expect((within(await op()).getByRole('combobox', { name: 'Yer' }) as HTMLSelectElement).value).toBe('dis');
    await tipSec('5');
    fireEvent.change(within(await op()).getByRole('combobox', { name: 'Yer' }), { target: { value: 'ic' } });
    expect(await istasyon()).toBe('');
  });
});
