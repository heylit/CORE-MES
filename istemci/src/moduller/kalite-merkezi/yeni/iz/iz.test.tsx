import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { KmIzlerCevabi, KmIzSatiri } from '#paylasilan/sozlesme/kalite-merkezi-izler.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/Bildirim.tsx';
import * as csv from '../../../../ortak/veri/csv.ts';
import { GecmisPenceresi } from '../GecmisPenceresi.tsx';
import { izCsvSatirlari, KaliteKayitlari, kayitYolu } from './index.tsx';

const satir = (n: number, ek: Partial<KmIzSatiri> = {}): KmIzSatiri => ({
  id: `iz-${String(n)}`, zaman: '2026-06-01T10:00:00+03:00', kisi: 'Deneme A', rol: 'Kalite mühendisi', islem: 'değişiklik', koleksiyon: 'ncr', kimlik: `n${String(n)}`,
  no: `ORN-U-${String(n)}`, kayitVar: true, degisen: [{ alan: 'Durum', eski: 'Açık', yeni: 'Kapalı' }], gerekce: '', ...ek,
});

// Sunucu gibi sayfalar; her isteğin adresi `yollar`a düşer.
function kur(izler: readonly KmIzSatiri[], adres = '/denetim/kalite-kayitlari', ekran = <KaliteKayitlari />) {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    const yol = a.replace(/^\/api/, '');
    yollar.push(yol);
    const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
    if (yol === '/kalite-merkezi/izler/suzgecler') return json({ kisiler: [{ id: 7, ad: 'Deneme A' }], koleksiyonlar: ['vir', 'capa', 'ncr'] });
    if (yol.endsWith('/gecmis')) return json({ surumler: [] });
    const q = new URL(yol, 'http://x').searchParams, sayfa = Number(q.get('sayfa') ?? 1), sayfaBoyu = Number(q.get('sayfaBoyu') ?? 50);
    return json({ satirlar: izler.slice((sayfa - 1) * sayfaBoyu, sayfa * sayfaBoyu), toplam: izler.length, sayfa, sayfaBoyu } satisfies KmIzlerCevabi);
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><MemoryRouter initialEntries={[adres]}>{ekran}</MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
  return { son: () => new URL(yollar.filter((y) => y.startsWith('/kalite-merkezi/izler?')).at(-1) ?? '', 'http://x').searchParams, yollar };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Kalite kayıtları listesi (5364)', () => {
  it('satır: kayıt varsa numarası kaydı açar, silinmişse düz yazıdır; değişen alan ve gerekçe yazar', async () => {
    kur([satir(1), satir(2, { kayitVar: false, islem: 'silme', degisen: [] }), satir(3, { koleksiyon: 'settings', no: 'genel', gerekce: 'ORN gerekçe' })]);
    expect((await screen.findByRole('link', { name: 'ORN-U-1' })).getAttribute('href')).toBe('/kalite-merkezi/uygunsuzluklar?ac=n1');
    expect(screen.queryByRole('link', { name: 'ORN-U-2' })).toBeNull();
    expect(screen.getByText('silinmiş')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'genel' })).toBeNull();
    expect(screen.getAllByText(/Açık → Kapalı/).length).toBe(2);
    expect(screen.getByText('ORN gerekçe')).toBeTruthy();
    expect(kayitYolu({ koleksiyon: 'insp', kimlik: 'a b', kayitVar: true })).toBe('/kalite-merkezi/muayeneler?ac=a%20b');
  });

  it('süzgeçler sunucuya gider ve ilk sayfaya döner; adresteki arama uygulanır', async () => {
    const { son } = kur(Array.from({ length: 60 }, (_, n) => satir(n)), '/denetim/kalite-kayitlari?ara=ORN');
    fireEvent.click(await screen.findByRole('button', { name: 'Sonraki sayfa' }));
    await waitFor(() => { expect([son().get('ara'), son().get('sayfa'), son().get('sayfaBoyu')]).toEqual(['ORN', '2', '50']); });
    await screen.findByRole('option', { name: 'DÖF' });
    fireEvent.change(screen.getByLabelText('Kişi'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('Kayıt türü'), { target: { value: 'capa' } });
    fireEvent.change(screen.getByLabelText('Başlangıç'), { target: { value: '2026-06-01' } });
    await waitFor(() => { expect(['ara', 'kisi', 'koleksiyon', 'baslangic', 'bitis', 'sayfa'].map((a) => son().get(a))).toEqual(['ORN', '7', 'capa', '2026-06-01', null, '1']); });
    fireEvent.click(screen.getByRole('button', { name: 'Temizle' }));
    await waitFor(() => { expect(['ara', 'kisi', 'koleksiyon', 'baslangic'].map((a) => son().get(a))).toEqual([null, null, null, null]); });
  });

  it('ters tarih aralığında istek gitmez, alan nedenini söyler', async () => {
    const { yollar } = kur([satir(1)]);
    await screen.findByRole('link', { name: 'ORN-U-1' });
    fireEvent.change(screen.getByLabelText('Başlangıç'), { target: { value: '2026-06-05' } });
    fireEvent.change(screen.getByLabelText('Bitiş'), { target: { value: '2026-06-01' } });
    expect(await screen.findByText('Bitiş tarihi başlangıçtan önce olamaz.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(yollar.some((y) => y.includes('bitis='))).toBe(false);
  });

  it('CSV ekrandaki sayfayı değil süzülen bütün satırları indirir', async () => {
    const indir = vi.spyOn(csv, 'csvIndir').mockImplementation(() => undefined);
    const { son } = kur(Array.from({ length: 230 }, (_, n) => satir(n)), '/denetim/kalite-kayitlari?ara=ORN');
    await screen.findByRole('link', { name: 'ORN-U-1' });
    fireEvent.click(screen.getByRole('button', { name: 'CSV indir' }));
    await waitFor(() => { expect(indir).toHaveBeenCalledTimes(1); });
    expect(indir.mock.calls[0]?.[2]).toHaveLength(230);
    expect([son().get('ara'), son().get('sayfa')]).toEqual(['ORN', '2']);
    expect(izCsvSatirlari([satir(1, { koleksiyon: 'sup' })])[0]?.slice(1)).toEqual(['Deneme A', 'Kalite mühendisi', 'değişiklik', 'Tedarikçi', 'ORN-U-1', 'Durum: Açık -> Kapalı', '']);
  });

  it('boş liste ile süzgece uymayan ayrı söylenir', async () => {
    kur([]);
    expect(await screen.findByText('Henüz değişiklik yok')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'CSV indir' }).hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'x' } });
    expect(await screen.findByText('Bu süzgece uyan değişiklik yok')).toBeTruthy();
  });
});

it('kaydın Geçmiş penceresi izi sunucudan o kayıt için okur; sınırı aşınca listeyi söyler', async () => {
  const { son } = kur(Array.from({ length: 201 }, (_, n) => satir(n)), '/', <GecmisPenceresi kol="ncr" kimlik="n1" kapat={() => undefined} />);
  const pencere = within(await screen.findByRole('dialog'));
  expect((await pencere.findAllByText(/Açık → Kapalı/)).length).toBe(200);
  expect(pencere.getByText(/Son 200 değişiklik gösteriliyor/)).toBeTruthy();
  expect([son().get('koleksiyon'), son().get('kimlik')]).toEqual(['ncr', 'n1']);
});
