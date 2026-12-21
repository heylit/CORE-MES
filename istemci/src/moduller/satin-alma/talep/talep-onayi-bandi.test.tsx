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
    expect(statuMetni(talep())).toBe('Talep onayı bekliyor');
    expect(statuMetni(talep({ talepOnayiReddi: 'birim yok' }))).toBe('Reddedildi, sahibinde');
    expect(statuMetni(talep({ durum: 'siparis_verildi', statu: 'kismi_geldi' }))).toBe('Kısmi geldi');
    expect(statuMetni({ durum: 'teklif_isteniyor' })).toBe('Teklif toplanıyor');
  });

  it('Talepler tablosunda Durum rozeti statüyü yazar', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(401, {})));
    sar(<MemoryRouter><TalepListesi talepler={[talep({ talepOnayiReddi: 'birim yok' })]} onTalepler={[]} yukleniyor={false} sec={() => undefined} cevir={null} yoksay={null} birlestir={null} /></MemoryRouter>);
    await waitFor(() => expect(screen.getAllByText('Reddedildi, sahibinde').length).toBeGreaterThan(0));
  });

  it('4642: Teklif onaylandı rozeti tamamlanmış adım tonunda; Teklif onayında uyarı tonunda kalır', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(401, {})));
    const t2 = talep({ id: '00000000-0000-4000-8000-000000000002', no: 'ST-2026-002', durum: 'onayda', statu: 'secim_onayinda' });
    sar(<MemoryRouter><TalepListesi talepler={[talep({ durum: 'onayda', statu: 'teklif_onaylandi' }), t2]} onTalepler={[]} yukleniyor={false} sec={() => undefined} cevir={null} yoksay={null} birlestir={null} /></MemoryRouter>);
    await waitFor(() => expect(screen.getAllByText('Teklif onaylandı').length).toBeGreaterThan(0));
    expect(screen.getAllByText('Teklif onaylandı')[0]!.closest('.tc-rozet')?.className).toContain('tc-rozet-tamam');
    expect(screen.getAllByText('Teklif onayında')[0]!.closest('.tc-rozet')?.className).toContain('tc-rozet-uyari');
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
    fireEvent.click((await screen.findAllByRole('button', { name: 'ST-2026-001 talebi onayla' }))[0]!);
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

// 4557: Talepler tablosunun İşlem sütununda onay adımında Onayla ve Reddet; fiyat onayı aynı pencerede kararın özetiyle, karar-onayi ucuna.
const KARAR = '00000000-0000-4000-8000-0000000000a1';
const degerlendirme = {
  butce: [], kurKaynagi: 'guncel', kurKilidi: null, kilitUyarisi: null, agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 },
  teklifler: [KARAR, '00000000-0000-4000-8000-0000000000a2'].map((teklifId, i) => ({
    teklifId, firmaId: i + 1, disarida: null, kur: null, toplam: i ? '100' : '120', tlToplam: i ? '100' : '120', bugunkuDeger: null, vadeKazanci: null,
    vadeHesabaKatilmadi: false, kapsanan: 1, tumKalemler: true, termin: 7, gecikmeGun: null, puan: 80,
    kriterPuani: { maliyet: 50, termin: null, tedarikci: null, garanti: 10 }, satirlar: [],
  })),
  sira: [], oneri: null, bolme: null, karar: { tlToplam: '120', bugunkuDeger: '120', basamak: 'Deneme müdürü', firmalar: ['Deneme Tedarik A'] },
};
describe('4557 Talepler tablosunda Onayla ve Reddet', () => {
  it('talep onayında iki düğme; Reddet kırmızı ve pencereyi not alanında açar', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(404, {})));
    onayciIle(<TalepListesi talepler={[talep({ benim: false })]} onTalepler={[]} yukleniyor={false} sec={() => undefined} cevir={null} yoksay={null} birlestir={null} />);
    const onayla = (await screen.findAllByRole('button', { name: 'ST-2026-001 talebi onayla' }))[0]!;
    const reddet = screen.getAllByRole('button', { name: 'ST-2026-001 talebi reddet' })[0]!;
    expect([onayla.textContent, reddet.textContent, onayla.dataset['ton'], reddet.dataset['ton']]).toEqual(['Onayla', 'Reddet', undefined, 'ret']);
    fireEvent.click(reddet);
    await screen.findByRole('dialog');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/Not/)));
  });

  it('kendi talebinde düğme yok; onay işlemi olmayan görmez', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(404, {})));
    onayciIle(<TalepListesi talepler={[talep({ benim: true })]} onTalepler={[]} yukleniyor={false} sec={() => undefined} cevir={null} yoksay={null} birlestir={null} />);
    await screen.findAllByText('ST-2026-001');
    expect(screen.queryAllByRole('button', { name: /talebi (onayla|reddet)/ })).toEqual([]);
  });

  it('fiyat onayında pencere kararın tedarikçisini, tutarını ve en düşük teklifi gösterir; Reddet notla karar-onayi ucuna gider', async () => {
    const gonderilen: { adres: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, i?: RequestInit) => {
      if (adres.includes('/degerlendirme')) return json(200, degerlendirme);
      gonderilen.push({ adres, govde: JSON.parse(String(i?.body ?? 'null')) });
      return json(200, {});
    }));
    onayciIle(<TalepListesi talepler={[talep({ benim: false, durum: 'onayda', statu: undefined, kararOnayli: false })]} onTalepler={[]} yukleniyor={false}
      sec={() => undefined} cevir={null} yoksay={null} birlestir={null} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'ST-2026-001 fiyatı reddet' }))[0]!);
    const pencere = await screen.findByRole('dialog');
    await waitFor(() => expect(pencere.textContent).toContain('Deneme Tedarik A'));
    expect(pencere.textContent).toMatch(/Karar tutarı.*120,00/);
    expect(pencere.textContent).toMatch(/En düşük teklif.*100,00.*fark.*20,00/);
    expect(screen.getByRole('link', { name: 'Karşılaştırmayı aç' }).getAttribute('href')).toBe('/satin-alma/onaylar?talep=00000000-0000-4000-8000-000000000001');
    fireEvent.change(screen.getByLabelText(/Not/), { target: { value: 'Fiyat yüksek' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reddet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]!.adres).toContain('/satin-alma-talepleri/00000000-0000-4000-8000-000000000001/karar-onayi');
    expect(gonderilen[0]!.govde).toEqual({ sonuc: 'ret', notlar: 'Fiyat yüksek', surum: 4 });
  });
});
