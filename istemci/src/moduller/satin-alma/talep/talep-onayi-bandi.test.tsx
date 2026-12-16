import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TalepOnayiBandi, statuMetni, useTalepOnayiPenceresi } from './TalepOnayiBandi.tsx';
import { TalepListesi } from './TalepListesi.tsx';
import { TalepSayfasi } from './TalepSayfasi.tsx';

// 4416 a: talep edenin ekranında talep onayı. Kişiler ve kalemler uydurmadır.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const talep = (ek: Partial<Talebim> = {}): Talebim => ({
  id: '00000000-0000-4000-8000-000000000001', no: 'ST-2026-001', baslik: 'Deneme talep', durum: 'talep_onayda', statu: 'onay_bekliyor',
  ihtiyacTarihi: null, olusturma: '2026-12-01T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', surum: 4,
  kalemler: [{ ad: 'Deneme kalem', miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }], ...ek,
});
const sar = (cocuk: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici>{cocuk}</BildirimSaglayici></QueryClientProvider>,
);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4420 talep edenin ekranı', () => {
  it('rozet sunucunun statüsüdür; reddedilen talep "Reddedildi, sahibinde"; statü yoksa durumun adı', () => {
    expect(statuMetni(talep())).toBe('Onay bekliyor');
    expect(statuMetni(talep({ talepOnayiReddi: 'birim yok' }))).toBe('Reddedildi, sahibinde');
    expect(statuMetni(talep({ durum: 'siparis_verildi', statu: 'kismi_geldi' }))).toBe('Kısmi geldi');
    expect(statuMetni({ durum: 'teklif_isteniyor' })).toBe('Teklif toplanıyor');
  });

  it('Talepler tablosunda Durum rozeti statüyü yazar', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(401, {})));
    sar(<MemoryRouter><TalepListesi talepler={[talep({ talepOnayiReddi: 'birim yok' })]} onTalepler={[]} yukleniyor={false} sec={() => undefined} cevir={null} yoksay={null} birlestir={null} /></MemoryRouter>);
    await waitFor(() => expect(screen.getAllByText('Reddedildi, sahibinde').length).toBeGreaterThan(0));
  });

  it('bekleyen talepte yalnız bilgi, düğme yok', () => {
    sar(<TalepOnayiBandi t={talep()} />);
    expect(screen.getByText(/onaylanınca satın almaya düşer/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yeniden gönder/ })).toBeNull();
  });

  it('reddedilen talepte ret notu ve Yeniden gönder; düğme onaya-gonder ucuna sürümle gider', async () => {
    const gonderilen: { adres: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, i?: RequestInit) => {
      gonderilen.push({ adres, govde: JSON.parse(String(i?.body ?? 'null')) });
      return json(200, {});
    }));
    sar(<TalepOnayiBandi t={talep({ talepOnayiReddi: 'birim yok' })} />);
    expect(screen.getByText(/Ret notu: birim yok/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Yeniden gönder/ }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]!.adres).toContain('/satin-alma-talepleri/00000000-0000-4000-8000-000000000001/onaya-gonder');
    expect(gonderilen[0]!.govde).toEqual({ surum: 4 });
  });
});

// 4542 a: "Talebi onayla" penceresi; tablo ve talep sayfası aynı kancayı kullanır.
function PencereDenemesi({ t }: { t: Talebim }) {
  const onay = useTalepOnayiPenceresi();
  return <><button type="button" onClick={() => onay.ac(t)}>Aç</button>{onay.pencere}</>;
}

describe('4542 Talebi onayla penceresi', () => {
  it('kalemleri gösterir; Onayla talep-onayi ucuna sonuç, not ve sürümle gider, pencere kapanır', async () => {
    const gonderilen: { adres: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, i?: RequestInit) => {
      gonderilen.push({ adres, govde: JSON.parse(String(i?.body ?? 'null')) });
      return json(200, {});
    }));
    sar(<PencereDenemesi t={talep()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aç' }));
    const pencere = await screen.findByRole('dialog');
    expect(pencere.textContent).toContain('Deneme kalem');
    expect(pencere.textContent).toContain('4 adet');
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]!.adres).toContain('/satin-alma-talepleri/00000000-0000-4000-8000-000000000001/talep-onayi');
    expect(gonderilen[0]!.govde).toEqual({ sonuc: 'onay', notlar: '', surum: 4 });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('Reddet notsuz gönderilmez; notla ret gider', async () => {
    const gonderilen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_a: string, i?: RequestInit) => { gonderilen.push(JSON.parse(String(i?.body ?? 'null'))); return json(200, {}); }));
    sar(<PencereDenemesi t={talep()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aç' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Reddet' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Ret nedenini');
    expect(gonderilen).toEqual([]);
    fireEvent.change(screen.getByLabelText(/Not/), { target: { value: 'Miktar yanlış' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reddet' }));
    await waitFor(() => expect(gonderilen).toEqual([{ sonuc: 'ret', notlar: 'Miktar yanlış', surum: 4 }]));
  });
});

// 4542 a (Test bakışı): tuş sayfaya gitmez, pencereyi açar; adres değişmez. Onaycının oturumu önceden yazılır.
function Adres() { return <output data-testid="adres">{useLocation().pathname + useLocation().search}</output>; }
const onayciIle = (cocuk: React.ReactNode) => {
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 9, ad: 'Deneme Onaycı', islemler: ['sayfa.satin-alma', 'satin-alma.oku', 'satin-alma.onayla'] });
  return render(<MemoryRouter initialEntries={['/satin-alma/talepler']}><QueryClientProvider client={q}><BildirimSaglayici>{cocuk}<Adres /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
};

describe('4542 Talebi onayla tuşu', () => {
  it('Talepler tablosunda tuş pencereyi açar, adres değişmez', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(404, {})));
    onayciIle(<TalepListesi talepler={[talep({ benim: false })]} onTalepler={[]} yukleniyor={false} sec={() => undefined} cevir={null} yoksay={null} birlestir={null} />);
    fireEvent.click((await screen.findAllByRole('button', { name: /Talebi onayla/ }))[0]!);
    expect((await screen.findByRole('dialog')).textContent).toContain('Deneme kalem');
    expect(screen.getByTestId('adres').textContent).toBe('/satin-alma/talepler');
  });

  it('talep sayfasında birincil tuş pencereyi açar, adres değişmez', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(404, {})));
    onayciIle(<TalepSayfasi t={talep({ benim: false })} geri={() => undefined} duzenle={() => undefined} />);
    fireEvent.click((await screen.findAllByRole('button', { name: /Talebi onayla/ }))[0]!);
    expect((await screen.findByRole('dialog')).textContent).toContain('Deneme kalem');
    expect(screen.getByTestId('adres').textContent).toBe('/satin-alma/talepler');
  });
});
