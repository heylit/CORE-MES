import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IsMerkezleriCevabi, IstasyonlarCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { RaciCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { Istasyonlar } from './Istasyonlar.tsx';
import { rotalar } from './rotalar.tsx';

// İstasyonlar > Sorumluluk (3974 a): kisiler'in matrisi salt okunur gömülür; düzenleme Personel > Sorumluluk'tadır.
const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: ['sayfa.istasyonlar', 'kisiler.oku'] };
const DUZENLEYEN: Kullanici = { id: 1, ad: 'Deneme Müdür', islemler: ['sayfa.istasyonlar', 'kisiler.oku', 'kisiler.raci-yaz'] };
const PERSONELSIZ: Kullanici = { id: 3, ad: 'Deneme Operatör', islemler: ['sayfa.istasyonlar'] };

const RACI = {
  faaliyetler: [
    { id: 1, surec: 'uretim', ad: 'İlk parça onayı', aciklama: null, sira: 10, aktif: true, surum: 1 },
    { id: 2, surec: 'kalite', ad: 'Uygunsuz ürün kararı', aciklama: null, sira: 20, aktif: true, surum: 1 },
    { id: 3, surec: 'uretim', ad: 'Eski faaliyet', aciklama: null, sira: 30, aktif: false, surum: 1 },
  ],
  roller: [
    { id: 5, ad: 'Operatör', kisiler: [{ id: 20, ad: 'ORN-Ali K.' }] },
    { id: 6, ad: 'Kalite', kisiler: [{ id: 21, ad: 'ORN-Zeynep S.' }] },
  ],
  hucreler: [
    { faaliyetId: 1, rolId: 5, harf: 'R', kaynak: 'tesis' },
    { faaliyetId: 1, rolId: 6, harf: 'A', kaynak: 'tesis' },
    { faaliyetId: 2, rolId: 6, harf: 'R', kaynak: 'tesis' },
    { faaliyetId: 3, rolId: 5, harf: 'R', kaynak: 'tesis' },
  ],
} satisfies RaciCevabi;
// Sunucu kapsamda farkı 'kapsam' kaynağıyla döner: istasyonda İlk parça onayını Kalite değil Operatör onaylar.
const ISTASYON_RACI = {
  ...RACI,
  hucreler: [
    { faaliyetId: 1, rolId: 5, harf: 'A', kaynak: 'kapsam' },
    { faaliyetId: 1, rolId: 6, harf: 'C', kaynak: 'kapsam' },
    { faaliyetId: 2, rolId: 6, harf: 'R', kaynak: 'tesis' },
  ],
} satisfies RaciCevabi;

// Kapsam listesi yalnız kod, ad ve aktif alanlarını okur; öteki alanlar bu test için önemsizdir.
const MERKEZ = { id: 1, kod: 'IM-ORN-01', ad: 'Torna', aktif: true } as unknown as IsMerkezleriCevabi['isMerkezleri'][number];
const ISTASYON = { id: 11, kod: 'ORN-T01', ad: 'CNC torna 1', aktif: true } as unknown as IstasyonlarCevabi['istasyonlar'][number];

function sunucuKur(kullanici: Kullanici): string[] {
  const yollar: string[] = [];
  const cevap = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (yol === '/oturum') return cevap({ kullanici } satisfies OturumCevabi);
    if (yol === '/raci?istasyonId=11' || yol === '/raci?isMerkeziId=1') return cevap(ISTASYON_RACI);
    if (yol === '/raci') return cevap(RACI);
    if (yol === '/is-merkezleri') return cevap({ isMerkezleri: [MERKEZ, { ...MERKEZ, id: 2, kod: 'IM-ORN-02', aktif: false }] });
    if (yol === '/istasyonlar') return cevap({ istasyonlar: [ISTASYON] });
    return new Response('{}', { status: 404 });
  }));
  return yollar;
}

function goster() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={['/istasyonlar/sorumluluk']}>
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<Istasyonlar />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('İstasyonlar > Sorumluluk (RACI)', () => {
  const hucre = (faaliyet: string, sira: number) => within(screen.getByRole('table', { name: 'Sorumluluk matrisi' })).getByText(faaliyet).closest('tr')!.querySelectorAll('td')[sira]!.textContent;
  const OPERATOR = 1;
  const KALITE = 2;

  it('matrisi salt okunur gösterir: hücre düğmesi yok, okuyana düzenleme bağlantısı yok; son satır rollerin kişileri', async () => {
    const yollar = sunucuKur(OKUYUCU);
    goster();
    const tablo = await screen.findByRole('table', { name: 'Sorumluluk matrisi' });
    await within(tablo).findByText('İlk parça onayı');
    expect(within(tablo).getByRole('columnheader', { name: /Operatör \(1 kişi\)/ })).toBeTruthy();
    expect(hucre('İlk parça onayı', OPERATOR)).toBe('R Yapan');
    expect(hucre('İlk parça onayı', KALITE)).toBe('A Onaylayan');
    expect(hucre('Uygunsuz ürün kararı', OPERATOR)).toBe('—Girilmemiş');
    expect(within(tablo).getByText('ORN-Zeynep S.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(screen.queryByRole('link', { name: "Personel'de düzenle" })).toBeNull();
    // Tesis verisi bu bölümde istenmez; yalnız matris ve kapsam listeleri okunur.
    expect(yollar.filter((y) => y !== '/oturum').every((y) => y.startsWith('/raci') || y === '/is-merkezleri' || y === '/istasyonlar')).toBe(true);
  });

  it('düzenleyebilene de hücre düzenleme yok; Personel > Sorumluluk bağlantısı gösterilir', async () => {
    sunucuKur(DUZENLEYEN);
    goster();
    expect((await screen.findByRole('link', { name: "Personel'de düzenle" })).getAttribute('href')).toBe('/personel/raci');
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
  });

  it('personeli göremeyen bölümü açamaz ve matris istenmez', async () => {
    const yollar = sunucuKur(PERSONELSIZ);
    goster();
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Bu bölümü açma yetkiniz yok.');
    expect(yollar.some((y) => y.startsWith('/raci'))).toBe(false);
  });

  it('seçilen istasyonun ve iş merkezinin matrisini ister; kapsama özel hücre işaretli, tesiste işaret yok', async () => {
    const yollar = sunucuKur(OKUYUCU);
    goster();
    await screen.findByText('İlk parça onayı');
    expect(screen.queryByText('bu kapsama özel')).toBeNull();
    const kapsam = screen.getByLabelText('Kapsam');
    await waitFor(() => { expect(within(kapsam).queryByText('İstasyon: ORN-T01 CNC torna 1')).not.toBeNull(); });
    // Pasif iş merkezi kapsam olarak sunulmaz.
    expect(within(kapsam).queryByText(/IM-ORN-02/)).toBeNull();
    fireEvent.change(kapsam, { target: { value: 'i11' } });
    expect(await screen.findAllByText('bu kapsama özel')).toHaveLength(2);
    expect(hucre('İlk parça onayı', OPERATOR)).toBe('A Onaylayanbu kapsama özel');
    expect(hucre('İlk parça onayı', KALITE)).toBe('C Danışılanbu kapsama özel');
    expect(hucre('Uygunsuz ürün kararı', KALITE)).toBe('R Yapan');
    expect(yollar).toContain('/raci?istasyonId=11');
    fireEvent.change(screen.getByLabelText('Kapsam'), { target: { value: 'm1' } });
    await waitFor(() => { expect(yollar).toContain('/raci?isMerkeziId=1'); });
  });

  it('süreç süzgeci yalnız o süreci ve rollerin kişilerini gösterir; pasif faaliyet hiç gösterilmez', async () => {
    sunucuKur(OKUYUCU);
    goster();
    await screen.findByText('İlk parça onayı');
    expect(screen.queryByText('Eski faaliyet')).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'Süzgeç' })).getByRole('button', { name: /^Kalite 1/ }));
    expect(screen.queryByText('İlk parça onayı')).toBeNull();
    expect(screen.getByText('Uygunsuz ürün kararı')).toBeTruthy();
    expect(screen.getByText('ORN-Ali K.')).toBeTruthy();
  });

  it('matris okunamazsa kapsam seçimi kalır, yeniden denenebilir', async () => {
    sunucuKur(OKUYUCU);
    const asil = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((a, s) => (String(a).includes('/raci') ? Promise.resolve(new Response('{}', { status: 500 })) : asil(a, s)));
    goster();
    expect(await screen.findByRole('button', { name: /Yeniden dene/ })).toBeTruthy();
    expect(screen.getByLabelText('Kapsam')).toBeTruthy();
  });
});
