import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { useTalepFormu } from './TalepFormu.tsx';
import { TEK_KATEGORI } from './kategori-test-ortak.ts';

// 4921 SA-8: dolu talep formu Esc, kapatma düğmesi ve Vazgeç ile sormadan kapanmaz; dokunulmamış form sormadan kapanır.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const TALEP = {
  id: '00000000-0000-4000-8000-000000000001', no: 'ORN-ST-001', baslik: 'ORN talep', durum: 'taslak', ihtiyacTarihi: null, olusturma: '2026-12-01T08:00:00Z',
  uretimEmriNo: null, kaynak: 'elle', surum: 1, duzenlenebilir: true,
  kalemler: [{ id: '00000000-0000-4000-8000-0000000000a1', ad: 'ORN rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, aciklama: 'ORN 6 m boy' }],
} as unknown as Talebim;

const KALKMIS = { ...TALEP, durum: 'talep_onayda', oncelik: 'normal', talepEdenAdi: 'ORN Kişi', kategori: 'Malzeme',
  onayiKaldirildi: { kisiAdi: 'ORN Alıcı', zaman: '2026-12-02T09:00:00Z', gerekce: 'ORN ölçü', kaydedildi: false, surdur: false },
  duzenleme: { tur: 'malzeme', birim: 'Bakım', talepEdenKisiId: 5, talepEdenDegisir: true, uretimEmriId: null, projeId: null, teklifVar: false, istekGitti: false },
} as unknown as Talebim;

function Sayfa() {
  const f = useTalepFormu();
  return <><button onClick={() => { f.duzenle(KALKMIS, 'duzenle'); }}>Kalkmışı aç</button><button onClick={() => { f.yeni(); }}>Yeni aç</button><button onClick={() => { f.duzenle(TALEP, 'duzenle'); }}>Düzenle aç</button>{f.pencere}</>;
}
async function ac(dugme: 'Yeni aç' | 'Düzenle aç' | 'Kalkmışı aç') {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    if (yol.startsWith('/satin-alma-malzeme-secenekleri')) return json(200, { malzemeler: [] });
    if (yol === '/satin-alma-acik-emirler') return json(200, { emirler: [] });
    if (yol === '/satin-alma-talepleri/proje-secenekleri') return json(200, { projeler: [] });
    if (yol === '/satin-alma-talepleri/kategori-secenekleri') return json(200, TEK_KATEGORI);
    if (yol === '/malzeme-birimleri') return json(200, { birimler: [{ kod: 'adet', aktif: true }] });
    if (yol === '/oturum') return json(200, { kullanici: { id: 2, ad: 'ORN talepçi', islemler: ['satin-alma.talep-ac'] } });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  render(
    <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><Sayfa /></BildirimSaglayici>
    </QueryClientProvider></MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: dugme }));
  await screen.findByLabelText(/^Miktar/);
}
const form = () => document.querySelector('.sa-talep form');
const soru = () => screen.queryByText(/Yaptığınız değişiklikler kaydedilmedi/);
const miktarYaz = (v: string) => { const g = screen.getByLabelText(/^Miktar/); fireEvent.pointerDown(g); fireEvent.change(g, { target: { value: v } }); };
const kapatDugmesi = () => screen.getAllByRole('button', { name: /^Kapat$/ })[0]!;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4921 talep formunun kapanışı', () => {
  it('dokunulmamış ya da eski hâline dönen form sormadan kapanır', async () => {
    await ac('Yeni aç');
    fireEvent.click(kapatDugmesi());
    await waitFor(() => { expect(form()).toBeNull(); });
    cleanup();
    await ac('Düzenle aç');
    miktarYaz('5');
    miktarYaz('3');
    fireEvent.click(kapatDugmesi());
    await waitFor(() => { expect(form()).toBeNull(); });
    expect(soru()).toBeNull();
  });

  it('dolu yeni form kapatma düğmesinde sorar; Vazgeç formu ve yazılanı korur, "Kaydetmeden çık" kapatır; yeniden açılınca boştur', async () => {
    await ac('Yeni aç');
    miktarYaz('7');
    fireEvent.click(kapatDugmesi());
    expect(soru()).not.toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Vazgeç' }).find((x) => x.closest('form') === null)!);
    await waitFor(() => { expect(soru()).toBeNull(); });
    expect((screen.getByLabelText(/^Miktar/) as HTMLInputElement).value).toBe('7');
    fireEvent.click(kapatDugmesi());
    fireEvent.click(screen.getByRole('button', { name: 'Kaydetmeden çık' }));
    await waitFor(() => { expect(form()).toBeNull(); });
    fireEvent.click(screen.getByRole('button', { name: 'Yeni aç' }));
    expect((await screen.findByLabelText(/^Miktar/) as HTMLInputElement).value).not.toBe('7');
    fireEvent.click(kapatDugmesi());
    expect(soru()).toBeNull();
  });

  it('yeni talepte formun kendi Vazgeç düğmesi de sorar', async () => {
    await ac('Yeni aç');
    miktarYaz('9');
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(soru()).not.toBeNull();
    expect(form()).not.toBeNull();
  });

  it('düzenlemede formun kendi Vazgeç düğmesi de sorar', async () => {
    await ac('Düzenle aç');
    miktarYaz('9');
    fireEvent.click(screen.getByRole('button', { name: /Vazgeç/ }));
    expect(soru()).not.toBeNull();
    expect(form()).not.toBeNull();
  });

  it('5124: bütün alanları düzenlenen talepte başlık gibi üst alan da sorulur; dokunulmamışsa sormadan kapanır', async () => {
    await ac('Kalkmışı aç');
    fireEvent.click(kapatDugmesi());
    await waitFor(() => { expect(form()).toBeNull(); });
    fireEvent.click(screen.getByRole('button', { name: 'Kalkmışı aç' }));
    const b = await screen.findByLabelText(/^Başlık/);
    fireEvent.pointerDown(b);
    fireEvent.change(b, { target: { value: 'ORN yeni başlık' } });
    fireEvent.click(kapatDugmesi());
    expect(soru()).not.toBeNull();
    expect(form()).not.toBeNull();
  });
});
