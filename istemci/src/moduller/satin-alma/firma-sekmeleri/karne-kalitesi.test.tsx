import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Islem } from '#paylasilan/islemler.ts';
import { BUGUN, ORNEK_LISTE } from '../tedarikciler/ornek.ts';
import { useKarneKaliteBilgisi } from './karne-kalitesi.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function Karne({ islemler }: { islemler: readonly Islem[] }) {
  const kalite = useKarneKaliteBilgisi(islemler);
  if (kalite === null) return <p>kapalı</p>;
  return <ul>{[1, 2, 3, 4, 99].map((id) => { const k = kalite(id); return <li key={id}>{k.onay} / {k.sertifika}</li>; })}</ul>;
}
function ac(islemler: readonly Islem[], cevap: () => Response) {
  const getir = vi.fn(async () => cevap());
  vi.stubGlobal('fetch', getir);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(`${BUGUN}T12:00:00+03:00`);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Karne islemler={islemler} /></QueryClientProvider>);
  return getir;
}
const satirlar = () => screen.getAllByRole('listitem').map((s) => s.textContent);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Karnede Kalite onayı ve sertifika (5579)', () => {
  it('Onaylı liste ile aynı onayı, sertifika adını ve bitişini verir; kaydı olmayan firma onaylı görünmez', async () => {
    ac(['satin-alma.oku'], () => json(200, ORNEK_LISTE));
    expect(await screen.findByText('Şartlı onaylı')).toBeTruthy();
    const s = satirlar();
    expect(s[0]).toMatch(/^Onaylı \/ /);
    expect(s[1]).toBe('Şartlı onaylı / ISO 9001, bitiş 02.12.2026, 17 gün');
    expect(s[2]).toMatch(/^Askıda \/ .*bitti 20\.10\.2026$/);
    expect(s[3]).toBe('Kalite kaydı yok / Sertifika girilmemiş');
    expect(s[4]).toBe('Kalite kaydı yok / Sertifika girilmemiş');
  });

  it('satın alma ekranını görmeyen kişide blok kapalıdır ve uç çağrılmaz', () => {
    const getir = ac(['musteri-tedarikci.oku', 'kalite-merkezi.onayla'], () => json(200, ORNEK_LISTE));
    expect(screen.getByText('kapalı')).toBeTruthy();
    expect(getir).not.toHaveBeenCalled();
  });

  it('okunamayan ya da Kalite bağlı olmayan bilgi "onaysız" diye gösterilmez, alınamadığı yazar', async () => {
    ac(['satin-alma.oku'], () => json(500, { kod: 'IC_HATA', mesaj: 'Olmadı' }));
    expect((await screen.findAllByText(/^Kalite bilgisi alınamadı/, {}, { timeout: 3000 })).length).toBe(5);
    cleanup();
    ac(['satin-alma.oku'], () => json(200, { ...ORNEK_LISTE, kaliteBagli: false }));
    expect((await screen.findAllByText(/^Kalite bilgisi alınamadı/)).length).toBe(5);
  });
});
