import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { SiparisAyrintisi, SiparisBirimleriCevabi, OdemeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';

// 4323 D1: sipariş formunda kalemin teslim takvimi. Veriler ORN- örnektir.
const KOK: Islem[] = ['sayfa.siparisler', 'siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku'];
const YAZAR: Kullanici = { id: 3, ad: 'Deneme Yazar', islemler: KOK };
const BIRIMLER = { birimler: [], temelBirimler: ['adet'] } satisfies SiparisBirimleriCevabi;

const kalem = (degisen: Partial<SiparisAyrintisi['satirlar'][number]> = {}): SiparisAyrintisi['satirlar'][number] => ({
  id: 50, sira: 1, malzemeNo: 31, malzemeKodu: 'ORN-PRC-1001', malzemeAdi: 'ORN Flans', aciklamalar: [], birim: 'adet', miktar: '90.000', birimFiyat: '10.0000',
  tutar: '900.00', termin: null, aciklama: null, partiler: [], teslimTakvimi: [], karsilama: 'uret', emreBagli: false, revizyon: null, eskiRevizyonGerekcesi: null,
  siparisBirimi: null, ...degisen,
});
const ayrinti = (satir: SiparisAyrintisi['satirlar'][number]): SiparisAyrintisi => ({
  id: 5, no: 'SS-2026-0005', durum: 'taslak', firmaId: 7, firmaAd: 'ORN Musteri A', firmaKodu: null, musteriSiparisNo: null,
  siparisTarihi: '2026-12-01', termin: '2027-01-20', paraBirimi: 'TRY', kdvOrani: '20.00', odemeKosulu: null, aciklama: null, cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null,
  araToplam: '900.00', kdvTutari: '180.00', genelToplam: '1080.00', iptalNedeni: null,
  olusturma: '2026-12-01T09:00:00+03:00', guncelleme: null, onayZamani: null, surum: 2, arsiv: null, topluYukleme: false, logoBaglanacak: false,
  satirlar: [satir],
});

// 4341: ödeme çeşitleri ve yöntemleri (Ayarlar > Siparişler); adlar sunucunun ilk listesiyle aynı.
const odemeSecenegi = (id: number, tur: 'cesit' | 'yontem', ad: string, vadeli = false) => ({ id, tur, ad, vadeli, aktif: true, sira: id, surum: 1 });
const ODEME_SECENEKLERI = {
  secenekler: [
    odemeSecenegi(1, 'cesit', 'Şimdi peşin'), odemeSecenegi(2, 'cesit', 'Terminde peşin'), odemeSecenegi(3, 'cesit', 'Terminden itibaren', true),
    odemeSecenegi(4, 'cesit', 'Şimdiden itibaren', true), odemeSecenegi(5, 'yontem', 'Açık hesap'), odemeSecenegi(6, 'yontem', 'Çek'),
    odemeSecenegi(7, 'yontem', 'Nakit'), odemeSecenegi(8, 'yontem', 'Havale / EFT'),
  ],
} satisfies OdemeSecenekleriCevabi;
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function sunucuKur(a: SiparisAyrintisi) {
  const yazmalar: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    if (yol === '/oturum') return json(200, { kullanici: YAZAR } satisfies OturumCevabi);
    if (yontem === 'POST') { yazmalar.push({ yol, govde: JSON.parse(String(secenek?.body)) as unknown }); return json(200, a); }
    if (yol === '/siparisler/siparis-birimleri') return json(200, BIRIMLER);
    if (yol === '/siparisler/odeme-secenekleri') return json(200, ODEME_SECENEKLERI);
    if (yol === '/siparisler/5') return json(200, a);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return yazmalar;
}
function ac(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4323 D1: sipariş kaleminde teslim takvimi', () => {
  it('takvim eklenir; toplam tutmazsa kayıt gitmez; tutunca satırlar gider, kalem termini boş gider ve kutu en geç günü gösterir', async () => {
    const yazmalar = sunucuKur(ayrinti(kalem()));
    ac('/siparisler/5/duzenle');
    fireEvent.click(await screen.findByRole('button', { name: /^Kalem 1 ayrıntı/ }));
    const blok = within(await screen.findByLabelText('Kalem 1 teslim takvimi'));
    fireEvent.click(blok.getByRole('button', { name: 'Teslim takvimi' }));
    const b = within(screen.getByLabelText('Kalem 1 teslim takvimi'));
    fireEvent.change(b.getByLabelText(/^Teslim 1 adet/), { target: { value: '30' } });
    fireEvent.change(b.getByLabelText(/^Teslim 2 adet/), { target: { value: '50' } });
    fireEvent.change(b.getByLabelText(/^Teslim 2 termin/), { target: { value: '2027-01-25' } });
    fireEvent.click(screen.getByRole('button', { name: /^Kaydet/ }));
    expect(await screen.findByText('Teslim takviminin toplamı kalem miktarına eşit olmalı.')).toBeTruthy();
    expect(yazmalar).toHaveLength(0);
    fireEvent.change(b.getByLabelText(/^Teslim 2 adet/), { target: { value: '60' } });
    expect(b.getByText('Toplam 90 / 90')).toBeTruthy();
    const termin = screen.getByLabelText(/^Kalem 1 termin/) as HTMLInputElement;
    expect([termin.value, termin.disabled]).toEqual(['2027-01-25', true]);
    expect(screen.queryByText('Sipariş termini')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect(yazmalar[0]?.govde).toMatchObject({ satirlar: [{ termin: null, teslimTakvimi: [{ adet: '30', termin: '2027-01-20' }, { adet: '60', termin: '2027-01-25' }] }] });
  });

  it('4423: takvim toplamı tutmayınca kapalı kalem ayrıntısı açılır, hata görünür', async () => {
    const yazmalar = sunucuKur(ayrinti(kalem({ teslimTakvimi: [{ id: 8, sira: 1, adet: '30.000', termin: '2027-01-10' }, { id: 9, sira: 2, adet: '50.000', termin: '2027-01-20' }] })));
    ac('/siparisler/5/duzenle');
    const dugme = await screen.findByRole('button', { name: /^Kalem 1 ayrıntı: teslim takvimi/ });
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByLabelText('Kalem 1 teslim takvimi')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Kaydet/ }));
    expect(await screen.findByText('Teslim takviminin toplamı kalem miktarına eşit olmalı.')).toBeTruthy();
    expect(screen.getByLabelText('Kalem 1 teslim takvimi')).toBeTruthy();
    expect(yazmalar).toHaveLength(0);
  });

  it('sipariş tarihinden önceki gün uyarılır ama kaydı durdurmaz', async () => {
    const yazmalar = sunucuKur(ayrinti(kalem({ teslimTakvimi: [{ id: 8, sira: 1, adet: '30.000', termin: '2026-11-20' }, { id: 9, sira: 2, adet: '60.000', termin: '2027-01-20' }] })));
    ac('/siparisler/5/duzenle');
    const b = within(await screen.findByLabelText('Kalem 1 teslim takvimi'));
    expect(b.getByText('1 teslim günü sipariş tarihinden önce')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar).toHaveLength(1));
  });

  it('Risk d1: emre bağlı kalemde satırlar kimlikleriyle geri gider; adet kilitli, satır eklenmez, yalnız gün değişir', async () => {
    const yazmalar = sunucuKur(ayrinti(kalem({ emreBagli: true, teslimTakvimi: [{ id: 8, sira: 1, adet: '30.000', termin: '2027-01-10' }, { id: 9, sira: 2, adet: '60.000', termin: '2027-01-20' }] })));
    ac('/siparisler/5/duzenle');
    fireEvent.click(await screen.findByRole('button', { name: /^Kalem 1 ayrıntı: teslim takvimi/ }));
    const b = within(await screen.findByLabelText('Kalem 1 teslim takvimi'));
    expect((b.getByLabelText(/^Teslim 1 adet/) as HTMLInputElement).disabled).toBe(true);
    expect(b.queryByRole('button', { name: 'Satır ekle' })).toBeNull();
    expect(b.queryByRole('button', { name: /satırını sil$/ })).toBeNull();
    fireEvent.change(b.getByLabelText(/^Teslim 1 termin/), { target: { value: '2027-01-12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar).toHaveLength(1));
    expect(yazmalar[0]?.govde).toMatchObject({ satirlar: [{ id: 50, teslimTakvimi: [{ id: 8, adet: '30', termin: '2027-01-12' }, { id: 9, adet: '60', termin: '2027-01-20' }] }] });
  });
});
