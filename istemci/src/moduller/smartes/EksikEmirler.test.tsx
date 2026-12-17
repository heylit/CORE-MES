import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { EksikEmirAlCevabi, EksikEmirlerCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { SmartesEksikTablosu } from './EksikEmirler.tsx';

// 4556: "SmartES'te eksik" tablosu. Sunucu cevapları sahte (ORN-); yetkisi olmayan düğmeyi görmez, nedeni görür.
const ACAN: Kullanici = { id: 1, ad: 'Deneme Planlamaci', islemler: ['sayfa.uretim-emirleri', 'uretim-emirleri.emir-ac'] };
const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: ['sayfa.uretim-emirleri'] };
type Grup = EksikEmirlerCevabi['gruplar'][number];
const satir = (smartesId: number, operasyon: string, opNo: number | null, eksikler: string[]): Grup['satirlar'][number] => ({
  smartesId, no: `ORN-IE-${String(smartesId)}`, operasyon, istasyon: 'ORN-IST', makine: 'ORN-M01', uretilen: 0, bitti: false, opNo, eksikler,
});
const KARTSIZ: Grup = {
  grup: 'ORN-T1', stok: 'ORN-STK-1', stokAdi: 'ORN mil', kart: null, adet: 10, termin: null, eksikler: ['kart-yok'], rota: null,
  satirlar: [satir(1, 'ORN-TRN10', null, ['kart-yok'])],
};
const ADIMSIZ: Grup = {
  grup: 'ORN-T2', stok: 'ORN-STK-2', stokAdi: 'ORN flans', kart: { id: 5, kod: 'ORN-K-2', ad: 'ORN flans' }, adet: 4, termin: null, eksikler: ['rota-adimi'],
  rota: [{ opNo: 10, ad: 'Tornalama', sira: 1, sayimsiz: false }, { opNo: 20, ad: 'Fason kaplama', sira: 2, sayimsiz: true }, { opNo: 30, ad: 'Frezeleme', sira: 3, sayimsiz: false }],
  satirlar: [satir(2, 'ORN-TRN10', 10, []), satir(3, 'ORN-XYZ', null, ['rota-adimi'])],
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yol: string; yontem: string; govde: unknown; kimlik: string | undefined }

function ciz(kullanici: Kullanici, al: EksikEmirAlCevabi = { tur: 'bekle', eksikler: ['kart-yok'] }) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    istekler.push({ yol, yontem, govde: secenek?.body ? JSON.parse(String(secenek.body)) : undefined, kimlik: (secenek?.headers as Record<string, string> | undefined)?.['istek-kimligi'] });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol.startsWith('/smartes/eksik-emirler?')) return json(200, { durum: 'acik', toplam: 2, sayfa: 1, sayfaBoyu: 25, gruplar: [KARTSIZ, ADIMSIZ] } satisfies EksikEmirlerCevabi);
    if (yontem === 'POST' && yol.endsWith('/al')) return json(200, al);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><SmartesEksikTablosu /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return istekler;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const satiri = (metin: string) => screen.getAllByRole('row').find((r) => within(r).queryByText(metin) !== null)!;

describe("SmartES'te eksik (4556)", () => {
  it('okuyucu düğme görmez; ne eksik ve yetki nedeni yazılır', async () => {
    ciz(OKUYUCU);
    await screen.findByText('ORN-IE-1');
    expect(screen.queryByRole('button', { name: 'CORE’a al' })).toBeNull();
    expect(within(satiri('ORN-IE-1')).getByText('Kart bağlı değil')).toBeTruthy();
    expect(within(satiri('ORN-IE-1')).getByText(/Karta bağla \(malzeme kartı yazma yetkisi gerekir\)/)).toBeTruthy();
    expect(within(satiri('ORN-IE-2')).getByText(/Elle bağla \(üretim emri açma yetkisi gerekir\)/)).toBeTruthy();
  });

  it('CORE’a al tekrar korumalı komutu gönderir; eksik sürerse nedeni bildirir', async () => {
    const istekler = ciz(ACAN);
    await screen.findByText('ORN-IE-1');
    fireEvent.click(within(satiri('ORN-IE-1')).getByRole('button', { name: 'CORE’a al' }));
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    const post = istekler.find((i) => i.yontem === 'POST')!;
    expect(post.yol).toBe('/smartes/eksik-emirler/ORN-T1/al');
    expect(post.govde).toEqual({ elle: [] });
    expect(post.kimlik).toBeTruthy();
    expect(await screen.findByText(/Açılmadı: Kart bağlı değil/)).toBeTruthy();
  });

  it('elle bağ: sayılmayan adım seçilemez, seçilen adım gövdeye girer', async () => {
    const istekler = ciz(ACAN, { tur: 'acildi', emir: { id: 9, no: 'ORN-UE-9' }, uyarilar: [] });
    await screen.findByText('ORN-IE-2');
    fireEvent.click(within(satiri('ORN-IE-2')).getByRole('button', { name: 'Elle bağla' }));
    const pencere = await screen.findByRole('dialog', { name: /ORN-T2/ });
    const secim = within(pencere).getByRole('combobox', { name: 'ORN-XYZ için rota adımı' });
    expect(within(secim).queryByRole('option', { name: /Fason/ })).toBeNull();
    fireEvent.change(secim, { target: { value: '30' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Elle bağla ve CORE’a al' }));
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toEqual({ elle: [{ smartesId: 3, opNo: 30 }] });
    expect(await screen.findByText(/CORE emri açıldı: ORN-UE-9/)).toBeTruthy();
  });
});
