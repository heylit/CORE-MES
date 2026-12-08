import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type { KabulZarfiCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { AlternatifKartlari, varsayilanIsaretler } from './AlternatifKartlari.tsx';

// 4280 D5: talep formunda alternatif kartları kalemin emrine göre koşul sonucuyla gelir (ORN- örnek veri).
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const KART = { tur: 'tam' as const, ozet: 'ORN özet', uyanSayisi: 1 };
const EMIR_7: KabulZarfiCevabi = {
  zarf: null,
  alternatifKartlari: [
    { id: 5, ad: 'ORN Gecer', ...KART, kosul: { sonuc: 'gecer', nedenler: [] } },
    { id: 6, ad: 'ORN Onayli', ...KART, kosul: { sonuc: 'onay-ister', nedenler: ['Müşteri onayı gerekir'] } },
    { id: 7, ad: 'ORN Belirsiz', ...KART, kosul: { sonuc: 'belirsiz', nedenler: ['Üretim adımı bilinmiyor'] } },
  ],
};
const EMIR_8: KabulZarfiCevabi = { zarf: null, alternatifKartlari: [EMIR_7.alternatifKartlari![1]!] };
function sunucuKur() {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (yol === '/satin-alma-kabul-zarfi/21?uretimEmriId=7') return json(200, EMIR_7);
    if (yol === '/satin-alma-kabul-zarfi/21?uretimEmriId=8') return json(200, EMIR_8);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return yollar;
}
const istemci = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const sar = (q: QueryClient, cocuk: ReactNode) => <MemoryRouter><QueryClientProvider client={q}><BildirimSaglayici>{cocuk}</BildirimSaglayici></QueryClientProvider></MemoryRouter>;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4280 D5: talepte alternatif koşulu', () => {
  it('varsayılan yalnız koşulu geçen tam/üst kart işaretlenir; koşulsuz eski cevap da işaretlenir', () => {
    expect(varsayilanIsaretler(EMIR_7.alternatifKartlari!)).toEqual([5]);
    expect(varsayilanIsaretler([{ id: 9, ad: 'ORN Eski', ...KART }])).toEqual([9]);
  });

  it('kalemin emri sorguya gider; müşteri onaylı ve koşullu kart rozet ve açıklamayla görünür; yeni kalemde varsayılan işaret yazılır', async () => {
    const yollar = sunucuKur();
    const degistir = vi.fn();
    render(sar(istemci(), <AlternatifKartlari no={21} sira={1} secili={null} onceki={[]} yeni degistir={degistir} emir={7} />));
    const grup = await screen.findByRole('group', { name: 'Kalem 1: kabul edilen alternatif kartları' });
    expect(yollar).toContain('/satin-alma-kabul-zarfi/21?uretimEmriId=7');
    expect(within(grup).getByText('Müşteri onayıyla')).toBeTruthy();
    expect(within(grup).getByText(/Müşteri onayı üretimde aranır/)).toBeTruthy();
    expect(within(grup).getByText('Koşullu')).toBeTruthy();
    expect(within(grup).getByText(/üretim emrine bağlanırken yeniden denetlenir/)).toBeTruthy();
    expect(within(grup).queryByText('Koşul dışı')).toBeNull();
    await waitFor(() => expect(degistir).toHaveBeenCalledWith([5]));
  });

  it('emir değişince yeni emrin koşulunu tutmayan kartın işareti yeni kalemde kalkar; var olan kalemde dokunulmaz', async () => {
    sunucuKur();
    const q = istemci();
    const degistir = vi.fn();
    render(sar(q, <AlternatifKartlari no={21} sira={1} secili={[5, 6]} onceki={[]} yeni degistir={degistir} emir={8} />));
    await waitFor(() => expect(degistir).toHaveBeenCalledWith([6]));
    cleanup();
    const eskiDegistir = vi.fn();
    render(sar(q, <AlternatifKartlari no={21} sira={1} secili={[5, 6]} onceki={[]} yeni={false} degistir={eskiDegistir} emir={8} />));
    await screen.findByRole('group', { name: 'Kalem 1: kabul edilen alternatif kartları' });
    expect(eskiDegistir).not.toHaveBeenCalled();
  });
});
