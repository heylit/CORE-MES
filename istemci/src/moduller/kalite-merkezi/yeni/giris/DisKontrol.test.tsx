import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmDisKontrolSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { kmAc, MUHENDIS } from '../test-ortak.tsx';
import { DIS_KONTROL_ONCUL_BEKLENIYOR, disKontrolIhlali } from './ortak.ts';

// 4354: öncülü fason olmayan dış kontrol Kalite Merkezi'nde sonuçla kapanır. Kayıtlar ve adlar sentetiktir.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const HAZIR: KmDisKontrolSatiri = {
  isEmriId: 91, uretimEmriId: 9, emirNo: 'ORN-UE-0009', opNo: 30, parcaNo: 'ORN-P-03', parcaAd: 'Deneme gövde', ad: 'Koordinat ölçüm (CMM)',
  terminGun: 2, gelen: 10, onculBitti: true,
};
const BEKLEYEN: KmDisKontrolSatiri = { ...HAZIR, isEmriId: 92, opNo: 50, ad: 'Tahribatsız muayene', terminGun: null, gelen: 0, onculBitti: false };

function ac(disKontrol: KmDisKontrolSatiri[]) {
  const s = kmAc('giris-kontrolu', MUHENDIS);
  const asil = s.fetch.getMockImplementation();
  s.fetch.mockImplementation(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace(/^\/api/, '');
    if (yol === '/kalite-merkezi/giris/bekleyenler') return json(200, { kayitlar: [], fason: [], kaynakta: [], disKontrol });
    if (yol === '/kalite-merkezi/dis-kontrol/91/sonuc') {
      s.yazmalar.push({ yol, govde: JSON.parse(String(istek?.body)) });
      return json(200, { uretimEmriId: 9 });
    }
    return asil ? asil(adres, istek) : json(404, {});
  });
  return s;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('4354 dış kontrol sonucu', () => {
  it('kural: öncül sürerken ve toplam gelene eşit değilken sonuç girilmez', () => {
    expect(disKontrolIhlali(HAZIR, 8, 2)).toBeNull();
    expect(disKontrolIhlali(HAZIR, 8, 1)).toMatch(/gelen 10 adede eşit/);
    expect(disKontrolIhlali(HAZIR, 9, 2)).toMatch(/gelen 10 adede eşit/);
    expect(disKontrolIhlali(BEKLEYEN, 0, 0)).toBe(DIS_KONTROL_ONCUL_BEKLENIYOR);
  });

  it('Dış kontrol sekmesi bekleyeni ve öncül bekleyeni ayırır; 8 sağlam 2 red tek istekte yazılır', async () => {
    const s = ac([HAZIR, BEKLEYEN]);
    fireEvent.click(await screen.findByRole('tab', { name: /Dış kontrol/ }));
    const tablo = await screen.findByRole('table', { name: 'Dış kontrol' });
    expect(within(tablo).getByText('Sonuç bekliyor')).toBeTruthy();
    expect(within(tablo).getByText('Öncül bekleniyor')).toBeTruthy();
    fireEvent.click(within(tablo).getByText('ORN-UE-0009 · OP 30'));
    const kaydet = await screen.findByRole('button', { name: 'Sonucu kaydet' });
    fireEvent.change(screen.getByLabelText('Sağlam'), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('Red'), { target: { value: '1' } });
    expect((kaydet as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Red'), { target: { value: '2' } });
    fireEvent.click(kaydet);
    await waitFor(() => { expect(s.yazmalar.find((y) => y.yol.endsWith('/91/sonuc'))?.govde).toEqual({ saglam: 8, red: 2 }); });
  });

  it('öncülü süren satırda alanlar ve düğme kapalı, neden düğmeye bağlı', async () => {
    ac([BEKLEYEN]);
    fireEvent.click(await screen.findByRole('tab', { name: /Dış kontrol/ }));
    fireEvent.click(within(await screen.findByRole('table', { name: 'Dış kontrol' })).getByText('ORN-UE-0009 · OP 50'));
    const kaydet = await screen.findByRole('button', { name: 'Sonucu kaydet' });
    expect((kaydet as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText('Sağlam') as HTMLInputElement).disabled).toBe(true);
    expect(document.getElementById(kaydet.getAttribute('aria-describedby') ?? '')?.textContent).toBe(DIS_KONTROL_ONCUL_BEKLENIYOR);
  });

  it('bekleyen yoksa boş mesajı', async () => {
    ac([]);
    fireEvent.click(await screen.findByRole('tab', { name: /Dış kontrol/ }));
    expect(await screen.findByText('Bekleyen dış kontrol yok')).toBeTruthy();
  });
});
