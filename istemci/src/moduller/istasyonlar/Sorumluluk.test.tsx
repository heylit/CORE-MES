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
    { id: 1, surec: 'uretim', ad: 'İlk parça onayı', aciklama: null, sira: 10, aktif: true, surum: 1, islemler: [] },
    { id: 2, surec: 'kalite', ad: 'Uygunsuz ürün kararı', aciklama: null, sira: 20, aktif: true, surum: 1, islemler: [] },
    { id: 3, surec: 'uretim', ad: 'Eski faaliyet', aciklama: null, sira: 30, aktif: false, surum: 1, islemler: [] },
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
  // 4100 a: Uygunsuz ürün kararında Kalite R almış ama yetkisi yok, Operatör'ün yetkisi var ama harfi yok; pasif faaliyetinki sayılmaz.
  uyumsuzluklar: [{ faaliyetId: 2, rolId: 6, tur: 'yetkisiz' }, { faaliyetId: 2, rolId: 5, tur: 'harfsiz' }, { faaliyetId: 3, rolId: 5, tur: 'yetkisiz' }],
} satisfies RaciCevabi;
// Sunucu kapsamda farkı 'kapsam' kaynağıyla döner: istasyonda İlk parça onayını Kalite değil Operatör onaylar.
const ISTASYON_RACI = {
  ...RACI,
  hucreler: [
    { faaliyetId: 1, rolId: 5, harf: 'A', kaynak: 'kapsam' },
    { faaliyetId: 1, rolId: 6, harf: 'C', kaynak: 'kapsam' },
    { faaliyetId: 2, rolId: 6, harf: 'R', kaynak: 'tesis' },
  ],
  uyumsuzluklar: [],
} satisfies RaciCevabi;

// Kapsam listesi yalnız kod, ad ve aktif alanlarını okur; öteki alanlar bu test için önemsizdir.
const MERKEZ = { id: 1, kod: 'IM-ORN-01', ad: 'Torna', aktif: true } as unknown as IsMerkezleriCevabi['isMerkezleri'][number];
const ISTASYON = { id: 11, kod: 'ORN-T01', ad: 'CNC torna 1', aktif: true } as unknown as IstasyonlarCevabi['istasyonlar'][number];

function sunucuKur(kullanici: Kullanici, tesis: RaciCevabi = RACI): string[] {
  const yollar: string[] = [];
  const cevap = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (yol === '/oturum') return cevap({ kullanici } satisfies OturumCevabi);
    if (yol === '/raci?istasyonId=11' || yol === '/raci?isMerkeziId=1') return cevap(ISTASYON_RACI);
    if (yol === '/raci') return cevap(tesis);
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
  it('matrisi salt okunur gösterir: hücre ve faaliyet düğmesi yok, okuyana düzenleme bağlantısı yok', async () => {
    const yollar = sunucuKur(OKUYUCU);
    goster();
    const tablo = await screen.findByRole('table', { name: 'Sorumluluk matrisi' });
    expect(within(tablo).getByText('İlk parça onayı')).toBeTruthy();
    expect(within(tablo).getByLabelText('İlk parça onayı, Operatör: Yapan')).toBeTruthy();
    expect(screen.queryAllByRole('button').filter((b) => b.closest('table') !== null)).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Faaliyet ekle' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Personel'de düzenle/ })).toBeNull();
    // Tesis verisi bu bölümde istenmez; yalnız matris ve kapsam listeleri okunur.
    expect(yollar.filter((y) => y !== '/oturum').every((y) => y.startsWith('/raci') || y === '/is-merkezleri' || y === '/istasyonlar')).toBe(true);
  });

  it('düzenleyebilene de hücre düğmesi yok; Personel > Sorumluluk bağlantısı gösterilir', async () => {
    sunucuKur(DUZENLEYEN);
    goster();
    const tablo = await screen.findByRole('table', { name: 'Sorumluluk matrisi' });
    expect(within(tablo).queryAllByRole('button')).toEqual([]);
    expect(screen.getByRole('link', { name: /Personel'de düzenle/ }).getAttribute('href')).toBe('/personel/raci');
    expect(screen.queryByRole('button', { name: /^Kaydet/ })).toBeNull();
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
    const tesis = await screen.findByRole('table', { name: 'Sorumluluk matrisi' });
    expect(within(tesis).getByLabelText('İlk parça onayı, Kalite: Onaylayan')).toBeTruthy();
    expect(screen.queryAllByLabelText(/bu kapsama özel/)).toEqual([]);
    const kapsam = screen.getByLabelText('Kapsam');
    await waitFor(() => { expect(within(kapsam).queryByText('İstasyon: ORN-T01 CNC torna 1')).not.toBeNull(); });
    // Pasif iş merkezi kapsam olarak sunulmaz.
    expect(within(kapsam).queryByText(/IM-ORN-02/)).toBeNull();
    fireEvent.change(kapsam, { target: { value: 'i11' } });
    expect(await screen.findByLabelText('İlk parça onayı, Operatör: Onaylayan, bu kapsama özel')).toBeTruthy();
    expect(screen.getByLabelText('İlk parça onayı, Kalite: Danışılan, bu kapsama özel')).toBeTruthy();
    expect(screen.getByLabelText('Uygunsuz ürün kararı, Kalite: Yapan')).toBeTruthy();
    expect(yollar).toContain('/raci?istasyonId=11');
    fireEvent.change(kapsam, { target: { value: 'm1' } });
    await waitFor(() => { expect(yollar).toContain('/raci?isMerkeziId=1'); });
  });

  it('süreç süzgeci yalnız o süreci gösterir; pasif faaliyet hiç gösterilmez', async () => {
    sunucuKur(OKUYUCU);
    goster();
    const tablo = await screen.findByRole('table', { name: 'Sorumluluk matrisi' });
    expect(within(tablo).queryByText('Eski faaliyet')).toBeNull();
    expect(within(tablo).getByText('Uygunsuz ürün kararı')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Süreç'), { target: { value: 'kalite' } });
    await waitFor(() => { expect(within(tablo).queryByText('İlk parça onayı')).toBeNull(); });
    expect(within(tablo).getByText('Uygunsuz ürün kararı')).toBeTruthy();
  });

  it('4100 a: sistem yetkisiyle uyumsuzluğu salt okunur işaretler; kapsamda uyumsuzluk yoksa işaret kalkar', async () => {
    sunucuKur(OKUYUCU);
    goster();
    expect(await screen.findByLabelText('Uygunsuz ürün kararı, Kalite: Yapan, rolün bu işin sistem yetkisi yok')).toBeTruthy();
    expect(screen.getByText('Yetkisi var, harfi yok: Operatör')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Sistem yetkileriyle karşılaştırma: 1 hücrede harf var ama rolün bu işin sistem yetkisi yok; 1 yerde rolün sistem yetkisi var ama harfi yok.');
    const kapsam = screen.getByLabelText('Kapsam');
    await waitFor(() => { expect(within(kapsam).queryByText('İstasyon: ORN-T01 CNC torna 1')).not.toBeNull(); });
    fireEvent.change(kapsam, { target: { value: 'i11' } });
    expect(await screen.findByLabelText('Uygunsuz ürün kararı, Kalite: Yapan')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('Risk 4100 D1: uyumsuzluk null gelirse (rolleri yönetmeyen) işaret, lejant ve özet yok', async () => {
    sunucuKur(OKUYUCU, { ...RACI, uyumsuzluklar: null });
    goster();
    expect(await screen.findByLabelText('Uygunsuz ürün kararı, Kalite: Yapan')).toBeTruthy();
    expect(screen.queryByText('Sistem yetkisi yok')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText(/Yetkisi var, harfi yok/)).toBeNull();
  });
});
