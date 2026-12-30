import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { HizliAcGovdesi, OnTalep, TalepKategorileriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TalepAc } from './TalepAc.tsx';
import { hazirKategori } from './KategoriSecimi.tsx';
import { DOP, GENEL_PROJE, kategoriCevabi, kategoriSecenegi, KLT, TKM, URT } from './kategori-test-ortak.ts';

const FASON: OnTalep = {
  kaynak: 'fason', isEmriId: 70, uretimEmriId: 1, emirNo: 'ORN-UE-1', opNo: 40, adim: 'ORN kaplama', parca: { no: 9, kod: 'ORN-P-9', ad: 'ORN burç' }, urun: null,
  miktar: 12, birim: 'adet', gerekenTarih: null, terminGun: null, firmaAdi: null,
};
function kur(cevap: TalepKategorileriCevabi | 'hata', ozellikler: Parameters<typeof TalepAc>[0] = {}) {
  const gonderilen: HizliAcGovdesi[] = [];
  const durum = { cevap };
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = new URL(adres, 'http://ornek').pathname;
    const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
    if (yol.endsWith('/kategori-secenekleri')) return durum.cevap === 'hata' ? json({ kod: 'HATA', mesaj: 'ORN' }, 500) : json(durum.cevap);
    if (yol.endsWith('/satin-alma-acik-emirler')) return json({ emirler: [] });
    if (yol.endsWith('/satin-alma-malzeme-secenekleri')) return json({ malzemeler: [] });
    if (yol.endsWith('/hizli-ac')) { gonderilen.push(JSON.parse(String(istek?.body)) as HizliAcGovdesi); return json({ id: 't1', no: 'ORN-1', durum: 'acik' }); }
    return json({ kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }, 404);
  }));
  render(
    <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><TalepAc {...ozellikler} /></BildirimSaglayici>
    </QueryClientProvider></MemoryRouter>,
  );
  return { gonderilen, durum };
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const dugmeler = async () => within(await screen.findByRole('group', { name: 'Kategori' })).getAllByRole('button').map((d) => d.textContent);
const bas = async (name: string) => { fireEvent.click(await screen.findByRole('button', { name })); };
const secili = (name: string) => screen.findByRole('button', { name, pressed: true });
const yazi = () => document.getElementById('talep-kategori-yazi')?.textContent ?? '';
const turu = () => (screen.getByRole('textbox', { name: 'Talep türü' }) as HTMLInputElement).value;
const adiyla = (ad: string) => {
  fireEvent.focus(screen.getAllByRole('combobox', { name: /^(Malzeme|Hizmet)$/ }).at(-1)!);
  fireEvent.click(screen.getByRole('button', { name: 'Adıyla yazın' }));
  fireEvent.change(screen.getByLabelText(/Kalem adı/), { target: { value: ad } });
  fireEvent.change(screen.getByLabelText(/Birim/), { target: { value: 'adet' } });
  fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '2' } });
};

describe('5450 talep kategorisi seçimi', () => {
  it('yalnız kişinin açabildikleri görünür, birden çoksa hiçbiri seçili gelmez; seçilmeden gönderilmez, seçince tür, sıradaki no ve sorumlu yazar', async () => {
    const { gonderilen } = kur(kategoriCevabi({ ...URT, genelProje: GENEL_PROJE }, kategoriSecenegi('DOP', 'Hizmet', 'hizmet', { aciklama: 'Emrin bir adımı dışarıda yapılır', sorumlu: 'ORN Alıcı' })));
    expect(await dugmeler()).toEqual(['URT · Üretim', 'DOP · Hizmet']);
    expect(screen.queryByRole('button', { name: /·/, pressed: true })).toBeNull();
    expect(turu()).toBe('');
    adiyla('ORN mil');
    fireEvent.click(screen.getByRole('button', { name: /^Talebi gönder/ }));
    expect(yazi()).toBe('Kategori seçin.');
    expect(document.getElementById('talep-kategori-yazi')!.nextElementSibling?.className, 'uyarı düğmelerin üstündedir').toBe('sa-talep-kategoriler');
    expect(gonderilen).toEqual([]);
    await bas('URT · Üretim');
    expect([turu(), yazi()]).toEqual(['Malzeme', 'Üretim. Sıradaki no URT-2026-001 · sorumlusu yok, bütün satın alma görür']);
    await bas('DOP · Hizmet');
    expect([turu(), yazi()]).toEqual(['Hizmet', 'Emrin bir adımı dışarıda yapılır. Sıradaki no DOP-2026-001 · sorumlusu ORN Alıcı']);
    await bas('URT · Üretim');
    fireEvent.click(screen.getByRole('button', { name: /^Talebi gönder/ }));
    await waitFor(() => { expect(gonderilen.map((g) => [g.kategori, g.tur, g.kalemler[0]!.ad])).toEqual([['Üretim', 'malzeme', 'ORN mil']]); });
  });

  it('aynı türde kategori değişince kalemler durur; tek kategori seçili gelir ve yalnız "ikisi" türü seçtirir', async () => {
    const { gonderilen } = kur(kategoriCevabi(URT, TKM));
    await bas('URT · Üretim');
    adiyla('ORN aparat');
    await bas('TKM · Takımhane');
    expect((screen.getByLabelText(/Kalem adı/) as HTMLInputElement).value).toBe('ORN aparat');
    fireEvent.click(screen.getByRole('button', { name: /^Talebi gönder/ }));
    await waitFor(() => { expect(gonderilen[0]?.kategori).toBe('Takımhane'); });
    cleanup();
    kur(kategoriCevabi(DOP));
    await secili('DOP · Hizmet');
    expect(turu()).toBe('Hizmet');
    cleanup();
    kur(kategoriCevabi(KLT));
    await secili('KLT · Kalite');
    expect(within(screen.getByRole('group', { name: 'Talep türü' })).getAllByRole('button').map((d) => d.textContent)).toEqual(['Malzeme', 'Hizmet']);
  });

  it('açık kategorisi olmayana nedeni yazılır; liste okunamayınca yeniden denenir', async () => {
    kur(kategoriCevabi());
    expect(await screen.findByText('Rolünüze açık talep kategorisi yok; Satın alma ayarlarından açılır.')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Kategori' })).toBeNull();
    cleanup();
    const { durum } = kur('hata');
    const dene = await screen.findByRole('button', { name: 'Yeniden dene' }, { timeout: 5000 });
    durum.cevap = kategoriCevabi(URT, DOP);
    fireEvent.click(dene);
    expect(await dugmeler()).toEqual(['URT · Üretim', 'DOP · Hizmet']);
  });

  it('üretim adımından gelen hizmette Hizmet seçili gelir ve malzeme kategorisi kapalıdır', async () => {
    kur(kategoriCevabi(URT, DOP), { taslak: [FASON] });
    await secili('DOP · Hizmet');
    expect((screen.getByRole('button', { name: 'URT · Üretim' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('kişinin tek kategorisi malzeme de olsa üretim adımından gelen hizmet formda kalır ve gönderilir; kategorisini sunucu verir', async () => {
    const { gonderilen } = kur(kategoriCevabi(TKM), { taslak: [FASON] });
    await screen.findByRole('group', { name: 'Kategori' });
    expect(turu()).toBe('Hizmet');
    expect(yazi()).toBe('Seçilmezse üretim adımının kategorisiyle açılır.');
    expect(screen.queryByText(/sırada bekliyor/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Talebi gönder/ }));
    await waitFor(() => { expect(gonderilen.map((g) => [g.tur, g.kategori, g.kalemler[0]!.isEmriId])).toEqual([['hizmet', '', 70]]); });
  });

  it('hazır kategori: malzemede URT, hizmette DOP; o kapalıysa türe uyan tek kategori, birden çoksa seçim kişide', () => {
    const sub = kategoriSecenegi('SUB', 'Dış üretim', 'hizmet');
    expect([hazirKategori([TKM, URT, DOP], 'malzeme')?.onKod, hazirKategori([URT, sub, DOP], 'fason')?.onKod, hazirKategori([URT, sub], 'hizmet')?.onKod]).toEqual(['URT', 'DOP', 'SUB']);
    expect([hazirKategori([TKM, KLT], 'malzeme'), hazirKategori([URT], 'hizmet'), hazirKategori([], 'malzeme')]).toEqual([null, null, null]);
  });
});
