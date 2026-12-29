import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type { KabulZarfiCevabi, MalzemeSecenekleriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { AlternatifKartlari, varsayilanIsaretler } from './AlternatifKartlari.tsx';
import { TalepAc } from './TalepAc.tsx';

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
const EMIRSIZ: KabulZarfiCevabi = { zarf: null, alternatifKartlari: [EMIR_7.alternatifKartlari![0]!, { id: 9, ad: 'ORN Tum', ...KART, kosul: { sonuc: 'gecer', nedenler: [] } }] };
const KARTLAR = { malzemeler: [{ no: 21, kod: 'ORN-HM-00021', ad: 'Deneme çubuk 6082', birim: 'adet', kategori: null, katalogId: null, hammadde: true }] } satisfies MalzemeSecenekleriCevabi;
function sunucuKur() {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (yol.startsWith('/satin-alma-malzeme-secenekleri?')) return json(200, KARTLAR);
    if (yol === '/satin-alma-acik-emirler') return json(200, { emirler: [{ id: 7, emirNo: 'ORN-UE-7', parcaNo: 'ORN-P-7', parcaAd: 'Deneme parça' }] });
    if (yol === '/satin-alma-kabul-zarfi/21') return json(200, EMIRSIZ);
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
    const satir = (ad: string) => within(grup).getByText(ad).closest('label')!;
    expect(within(satir('ORN Onayli')).getByText('Müşteri onayıyla')).toBeTruthy();
    // Arayüz D5 notu: onay açıklaması kart başına değil listenin altında bir kez; rozet nedeni ipucunda.
    expect(within(satir('ORN Onayli')).queryByText(/Müşteri onayı üretimde aranır/)).toBeNull();
    expect(within(grup).getAllByText(/Müşteri onayı üretimde aranır/)).toHaveLength(1);
    expect(within(satir('ORN Onayli')).getByText('Müşteri onayıyla').closest('[title]')?.getAttribute('title')).toBe('Müşteri onayı gerekir');
    expect(within(satir('ORN Onayli')).queryByText(/Müşteri onayı gerekir/)).toBeNull();
    expect(within(satir('ORN Belirsiz')).getByText('Koşullu')).toBeTruthy();
    expect(within(satir('ORN Belirsiz')).getByText('Üretim adımı bilinmiyor')).toBeTruthy();
    expect(within(satir('ORN Belirsiz')).getByText(/üretim emrine bağlanırken yeniden denetlenir/)).toBeTruthy();
    expect(within(satir('ORN Gecer')).queryByText(/Koşullu|Müşteri onayıyla/)).toBeNull();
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

  it('emir değişince başka emrin önbelleği kullanılmaz: yeni emrin listesi okunana dek eski liste görünmez', async () => {
    const yollar = sunucuKur();
    const q = istemci();
    render(sar(q, <AlternatifKartlari no={21} sira={1} secili={[]} onceki={[]} yeni={false} degistir={vi.fn()} emir={7} />));
    expect(await screen.findByText('ORN Gecer')).toBeTruthy();
    cleanup();
    render(sar(q, <AlternatifKartlari no={21} sira={1} secili={[]} onceki={[]} yeni={false} degistir={vi.fn()} emir={8} />));
    expect(screen.queryByText('ORN Gecer')).toBeNull();
    expect(await screen.findByText('ORN Onayli')).toBeTruthy();
    expect(screen.queryByText('ORN Gecer')).toBeNull();
    expect(yollar).toContain('/satin-alma-kabul-zarfi/21?uretimEmriId=8');
  });

  it('talep formu kalemin emrini kartlar ve özet sorgusuna verir: emir seçilince sayı ve liste o emrinkidir', async () => {
    const yollar = sunucuKur();
    render(sar(istemci(), <TalepAc />));
    fireEvent.focus(screen.getByRole('combobox', { name: 'Malzeme' }));
    fireEvent.click(await screen.findByRole('option', { name: /ORN-HM-00021/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Kalem 1 ayrıntı/ }));
    expect(await screen.findByText(/2\/2 alternatif kartı işaretli/)).toBeTruthy();
    const emirSecimi = await screen.findByLabelText('Kalemin üretim emri');
    await screen.findByRole('option', { name: 'ORN-UE-7' });
    fireEvent.change(emirSecimi, { target: { value: '7' } });
    expect(await screen.findByText(/1\/3 alternatif kartı işaretli/)).toBeTruthy();
    expect(yollar).toContain('/satin-alma-kabul-zarfi/21?uretimEmriId=7');
    // Ayrıntı açık: kartlar aynı yerde.
    const grup = await screen.findByRole('group', { name: 'Kalem 1: kabul edilen alternatif kartları' });
    expect(within(grup).getByText('ORN Belirsiz')).toBeTruthy();
    expect(within(grup).queryByText('ORN Tum')).toBeNull();
  });
});
