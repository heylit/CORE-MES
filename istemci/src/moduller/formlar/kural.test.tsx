import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KayitCevabi, Oge } from '#paylasilan/sozlesme/formlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { KayitSayfasi } from './FormDoldur.tsx';
import { OgeAyari } from './OgeAyari.tsx';
import { kayitBelgesi, sablonBelgesi } from './form-pdf.ts';
import { turCevir } from './oge.ts';

const alan = (anahtar: string, baslik: string, ek: object = {}): Oge => ({ anahtar, baslik, ipucu: null, tur: 'alan', tip: 'metin', zorunlu: false, birim: null, secenekler: [], ...ek }) as Oge;
const SONUC = alan('sonuc', 'Sonuç', { tip: 'secim', secenekler: ['Kabul', 'Ret', 'Şartlı'] });
const NEDEN = alan('neden', 'Ret nedeni', { zorunlu: true, kosul: { oge: 'sonuc', degerler: ['Ret', 'Şartlı'] } });
const TABLO = { anahtar: 'tablo', baslik: 'Hurda', ipucu: null, tur: 'tablo', satirEnCok: 20, sutunlar: [{ ad: 'Neden', tur: 'metin' }, { ad: 'Adet', tur: 'sayi' }] } as Oge;
const TOPLAM = alan('toplam', 'Hurda toplamı', { tip: 'sayi', birim: 'adet', hesap: { islem: 'topla', kaynaklar: [{ oge: 'tablo', sutun: 'Adet' }] } });
const URETIM = alan('uretim', 'Üretim', { tip: 'sayi' });
const kayit = (ek: Partial<KayitCevabi> = {}, ogeler: Oge[] = [SONUC, NEDEN, TABLO, TOPLAM]): KayitCevabi => ({
  id: 7, no: 'FK-2026-0007', durum: 'taslak',
  sablon: { sablonId: 3, surumId: 9, kod: 'ORN-FR-021', ad: 'ORN-Hurda formu', kategori: 'Kalite', yon: 'dikey', revNo: '03', revTarihi: '2026-09-12', icerik: { ogeler } },
  cevaplar: {}, ekler: {}, ekGecmisi: [], olcumSonuclari: {},
  hazirlayan: { id: 4, ad: 'ORN-Teknisyen' }, olusturma: '2026-11-30T09:15:00+03:00', guncelleme: null, onaylayan: null, onayZamani: null,
  yazabilir: true, onaylayabilir: false, geriGonderme: null, baglam: null, surum: 1, ...ek,
});
const json = (g: unknown) => new Response(JSON.stringify(g), { status: 200 });
function ac(k: KayitCevabi) {
  const gonderilen: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, s: RequestInit = {}) => {
    if (s.method === 'POST') { gonderilen.push(JSON.parse(String(s.body))); return json({ ...k, surum: 2 }); }
    return json(adres.endsWith('/formlar/kayitlar/7') ? k : { logo: null });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={['/formlar/kayitlar/7']}><Routes><Route path="/formlar/kayitlar/:id" element={<KayitSayfasi />} /></Routes></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return gonderilen;
}
const yaz = (ad: string | RegExp, value: string) => fireEvent.change(screen.getByRole(ad === 'Sonuç' ? 'combobox' : 'textbox', { name: ad }), { target: { value } });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Doldururken koşul ve hesap (4886 D5)', () => {
  it('alan yalnız seçilen cevapta görünür; geri dönünce yazısı durur, gizliyken gönderilmez', async () => {
    const gonderilen = ac(kayit());
    await screen.findByRole('combobox', { name: 'Sonuç' });
    expect(screen.queryByRole('textbox', { name: /Ret nedeni/ })).toBeNull();
    yaz('Sonuç', 'Şartlı');
    yaz(/Ret nedeni/, 'ORN-çizik');
    yaz('Sonuç', 'Kabul');
    expect(screen.queryByRole('textbox', { name: /Ret nedeni/ })).toBeNull();
    yaz('Sonuç', 'Ret');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: /Ret nedeni/ }).value).toBe('ORN-çizik');
    yaz('Sonuç', 'Kabul');
    fireEvent.click(screen.getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => expect(gonderilen).toEqual([{ surum: 1, cevaplar: { sonuc: { deger: 'Kabul' } } }]));
  });

  it('toplam yazarken hesaplanır, elle yazılmaz ve nasıl hesaplandığı okunur', async () => {
    ac(kayit());
    const toplam = await screen.findByRole('status', { name: /Hurda toplamı/ });
    expect(toplam.textContent).toBe('—');
    yaz('1. satır Adet', '3');
    fireEvent.click(screen.getByRole('button', { name: 'Satır ekle' }));
    yaz('2. satır Adet', '1,5');
    expect(toplam.textContent).toBe('4,5 adet');
    expect(screen.getByText('Hesaplanır: Hurda tablosunda Adet toplamı')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: /Hurda toplamı/ })).toBeNull();
  });

  it('onaylayan gizli alanı görmez; sonraki alanın numarası kaymaz', async () => {
    ac(kayit({ durum: 'onay-bekliyor', yazabilir: false, onaylayabilir: true, cevaplar: { sonuc: { deger: 'Kabul' } } }, [SONUC, NEDEN, alan('neden2', 'Ret nedeni')]));
    await screen.findByText('Sonuç', { exact: false });
    expect(screen.getAllByText('Ret nedeni', { exact: false })).toHaveLength(1);
    expect(screen.getByText('Ret nedeni', { exact: false }).textContent).toMatch(/^3/);
  });

  it('gizli alan doldurulan kâğıtta yoktur, numaralar kaymaz; boş kâğıtta koşul ve hesap yazar', () => {
    const metin = (m: unknown) => JSON.stringify(m);
    const dolu = metin(kayitBelgesi(kayit({ cevaplar: { sonuc: { deger: 'Kabul' }, toplam: { deger: '4' } } }), null));
    expect(dolu).not.toContain('Ret nedeni');
    expect(dolu).toContain('4. Hurda toplamı');
    const bos = metin(sablonBelgesi({ ad: 'ORN', kod: 'ORN', yon: 'dikey', revNo: null, revTarihi: null, bolum: null, taslak: true, icerik: { ogeler: [SONUC, NEDEN, TABLO, TOPLAM] } }, null));
    expect(bos).toContain('Yalnız \\"Sonuç\\" Ret ya da Şartlı ise doldurulur.');
    expect(bos).toContain('Hesap: Hurda tablosunda Adet toplamı');
  });
});

describe('Kurarken koşul ve hesap', () => {
  const son = { oge: null as Oge | null };
  function Kap({ ilk, ustteki }: { ilk: Oge; ustteki: Oge[] }) {
    const [oge, ogeYaz] = useState(ilk);
    son.oge = oge;
    return <OgeAyari oge={oge} ustteki={ustteki} yaz={ogeYaz} />;
  }
  const kur = (ilk: Oge, ...ustteki: Oge[]) => render(<Kap ilk={ilk} ustteki={ustteki} />);
  const sec = (ad: string, value: string) => fireEvent.change(screen.getByRole('combobox', { name: ad }), { target: { value } });

  it('koşul: alan ve cevap seçilir, Her zaman ile kalkar; bakılacak alan yoksa hiç çıkmaz', () => {
    kur(alan('x', 'X'), SONUC, URETIM);
    sec('Bakılacak alan', 'sonuc');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Şartlı' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ret' }));
    expect(son.oge?.kosul).toEqual({ oge: 'sonuc', degerler: ['Ret', 'Şartlı'] });
    sec('Bakılacak alan', '');
    expect(son.oge?.kosul).toBeUndefined();
    cleanup();
    kur(alan('x', 'X'), URETIM);
    expect(screen.queryByRole('combobox', { name: 'Bakılacak alan' })).toBeNull();
  });

  it('hesap: toplamda sayılar işaretlenir, yüzdede sırayla seçilir; elle yazılıra dönünce kalkar', () => {
    kur(alan('x', 'X', { tip: 'sayi', zorunlu: true }), URETIM, TABLO);
    sec('Değeri', 'topla');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hurda: Adet' }));
    expect(son.oge).toMatchObject({ zorunlu: false, hesap: { islem: 'topla', kaynaklar: [{ oge: 'tablo', sutun: 'Adet' }] } });
    expect(screen.queryByRole('checkbox', { name: 'Zorunlu' })).toBeNull();
    sec('Değeri', 'yuzde');
    sec('İkinci sayı', JSON.stringify(['uretim', null]));
    expect(son.oge).toMatchObject({ hesap: { islem: 'yuzde', kaynaklar: [{ oge: 'tablo', sutun: 'Adet' }, { oge: 'uretim', sutun: null }] } });
    sec('Değeri', '');
    expect(son.oge).toMatchObject({ hesap: undefined });
  });

  it('tür değişince koşul kalır, hesap yalnız sayıda kalır', () => {
    expect(turCevir(NEDEN, 'tablo').kosul).toEqual(NEDEN.kosul);
    expect('hesap' in turCevir(TOPLAM, 'metin')).toBe(false);
  });
});
