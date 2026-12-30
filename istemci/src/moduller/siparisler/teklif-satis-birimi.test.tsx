import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { FirmaSecimCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { BirimSecenekleriCevabi, SiparisBirimleriCevabi, TeklifAyrintisi, TeklifSurumuCevabi, OdemeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';
import { satisIskontolu } from './satis-birimi.ts';
import { surumFarki } from './teklif-fark.ts';

// 4341 D4: teklif kaleminde satış birimi. Miktar ve fiyat satış biriminde girilir; sunucu kalemin birimine çevirir. Veriler ORN- örnektir.
const KOK: Islem[] = ['sayfa.siparisler', 'siparisler.oku', 'siparisler.yaz'];
const YAZAR: Kullanici = { id: 3, ad: 'Deneme Yazar', islemler: KOK };
const FIYATCI: Kullanici = { ...YAZAR, islemler: [...KOK, 'siparisler.fiyat-oku'] };

const FIRMALAR = { firmalar: [{ id: 7, kod: 'M-7', ad: 'ORN Musteri A', tur: 'musteri', paraBirimi: 'TRY', vadeGunu: 30 }] } as unknown as FirmaSecimCevabi;
const BIRIM_SECENEKLERI = { birimler: [{ kod: 'adet', logo: 'ADET' }, { kod: 'kg', logo: 'KG' }] } satisfies BirimSecenekleriCevabi;
const SATIS_BIRIMLERI = {
  birimler: [
    { id: 4, ad: 'Set (10)', katsayi: '10.000000', temelBirim: 'adet', aktif: true, kalemSayisi: 0, surum: 1 },
    { id: 5, ad: 'Koli (24)', katsayi: '24.000000', temelBirim: 'adet', aktif: false, kalemSayisi: 0, surum: 2 },
    { id: 6, ad: 'Çuval (25)', katsayi: '25.000000', temelBirim: 'kg', aktif: true, kalemSayisi: 0, surum: 1 },
  ],
  temelBirimler: ['adet', 'kg'],
} satisfies SiparisBirimleriCevabi;
const SATIR = {
  id: 11, sira: 1, malzemeNo: null, malzemeKodu: null, malzemeAdi: null, aciklamalar: [] as string[], tanim: 'ORN Mil', birim: 'adet', miktar: '40.000', yerlilikOrani: null,
  siparisBirimi: { id: 4, ad: 'Set (10)', katsayi: '10.000000', miktar: '4.000' },
};
const TEKLIF = {
  id: 21, no: 'TK-2026-0021', durum: 'yeni', firmaId: 7, firmaAd: 'ORN Musteri A', firmaKodu: null, baslik: 'ORN set talebi', paraBirimi: 'TRY',
  istenenTarih: null, aciklama: null, not: null, kabulSurumu: null, siparisId: null, sonSurumNo: null,
  olusturma: '2026-10-01T09:00:00+03:00', guncelleme: null, surum: 4, olusturanId: 3, arsiv: null, rfqId: null, rfqNo: null,
  siparisteSurumNo: null, kdvSecenekleri: { oranlar: ['20.00'], genel: '20.00' }, satirlar: [SATIR], surumler: [],
} satisfies TeklifAyrintisi;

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
interface Istek { yontem: string; yol: string; govde: unknown }

function sunucuKur(kullanici: Kullanici) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    istekler.push({ yontem, yol, govde: secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, TEKLIF);
    if (yontem === 'GET' && yol.startsWith('/musteri-tedarikci/firmalar/secim')) return json(200, FIRMALAR);
    if (yontem === 'GET' && yol === '/siparisler/birim-secenekleri') return json(200, BIRIM_SECENEKLERI);
    if (yontem === 'GET' && yol === '/siparisler/siparis-birimleri') return json(200, SATIS_BIRIMLERI);
    if (yontem === 'GET' && yol === '/siparisler/odeme-secenekleri') return json(200, ODEME_SECENEKLERI);
    if (yontem === 'POST' && yol.startsWith('/siparisler/teklifler/')) return json(200, TEKLIF);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return istekler;
}
const yazmalar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST');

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

describe('4341: teklif kaleminde satış birimi', () => {
  it('kalemin birimine uyan aktif satış birimi seçilir; miktar etiketi ve karşılık satırı satış biriminde, temel birim kilitli; gövdede birim gider', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/siparisler/teklifler/yeni');
    const kutu = await screen.findByRole('combobox', { name: /^Müşteri/ });
    fireEvent.focus(kutu);
    fireEvent.change(kutu, { target: { value: 'ORN' } });
    fireEvent.click(await screen.findByRole('option', { name: /ORN Musteri A/ }));
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'ORN set talebi' } });
    fireEvent.change(await screen.findByLabelText(/^Kalem 1 tanım/), { target: { value: 'ORN Mil' } });
    const secim = await screen.findByLabelText(/^Kalem 1 satış birimi/) as HTMLSelectElement;
    expect(within(secim).getAllByRole('option').map((o) => o.textContent)).toEqual(['Yok (adet)', 'Set (10)']);
    fireEvent.change(secim, { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar \(Set\)/), { target: { value: '5' } });
    expect(screen.getAllByRole('status').some((d) => d.textContent === '5 Set (10) = 50 adet')).toBe(true);
    expect((screen.getByLabelText(/^Kalem 1 temel birim/) as HTMLSelectElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Talebi aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ malzemeNo: null, tanim: 'ORN Mil', miktar: '5', birim: 'adet', siparisBirimiId: 4 }] });
  });

  it('kayıtlı satış birimli talep düzenlemede satış birimindeki miktarla açılır; değiştirmeden kaydedince miktar ikinci kez çevrilmez', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/siparisler/teklifler/21/duzenle');
    const miktar = await screen.findByLabelText(/^Kalem 1 miktar \(Set\)/) as HTMLInputElement;
    expect(miktar.value).toBe('4');
    expect((screen.getByLabelText(/^Kalem 1 satış birimi/) as HTMLSelectElement).value).toBe('4');
    expect(screen.getAllByRole('status').some((d) => d.textContent === '4 Set (10) = 40 adet')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Talebi kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ surum: 4, satirlar: [{ tanim: 'ORN Mil', miktar: '4', birim: 'adet', siparisBirimiId: 4 }] });
  });

  it('ayrıntıda miktar satış biriminde, karşılığı altında; fiyat satış biriminde girilir, tutar girilen miktarla hesaplanır', async () => {
    const istekler = sunucuKur(FIYATCI);
    ac('/siparisler/teklifler/21');
    expect(await screen.findByText('4 Set (10)')).toBeTruthy();
    expect(screen.getByText('40 adet')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Teklif ver' }));
    const fiyat = await screen.findByLabelText(/^ORN Mil birim fiyat \(TRY \/ Set\)/);
    expect(screen.getAllByText('4 Set (10) = 40 adet').length).toBeGreaterThan(0);
    fireEvent.change(fiyat, { target: { value: '1250' } });
    expect(within(screen.getByRole('complementary', { name: 'Özet' })).getAllByText('5.000,00 TRY').length).toBeGreaterThan(0);
    fireEvent.change(await screen.findByLabelText('Teslim süresi (gün)'), { target: { value: '14' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teklifi ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ fiyatlar: [{ satirId: 11, birimFiyat: '1250' }] });
  });
});

// 5254: sunucu iskontoyu kalemin birimindeki fiyattan (dört ondalık) düşer; form setin fiyatından düşse kuruş ayrılırdı.
describe('5254: satış birimli kalemde iskontolu tutar', () => {
  it('Teklif ver penceresi verilecek teklifin tutarını yazar', async () => {
    sunucuKur(FIYATCI);
    ac('/siparisler/teklifler/21/teklif-ver');
    fireEvent.change(await screen.findByLabelText(/^ORN Mil birim fiyat/), { target: { value: '1,02' } });
    fireEvent.change(await screen.findByLabelText('İskonto (%)'), { target: { value: '7' } });
    expect(within(screen.getByRole('complementary', { name: 'Özet' })).getByText('3,80 TRY')).toBeTruthy();
  });

  it('yeni teklif formu verilecek teklifin tutarını yazar', async () => {
    sunucuKur(FIYATCI);
    ac('/siparisler/teklifler/yeni');
    fireEvent.change(await screen.findByLabelText(/^Kalem 1 tanım/), { target: { value: 'ORN Mil' } });
    fireEvent.change(await screen.findByLabelText(/^Kalem 1 satış birimi/), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar \(Set\)/), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 birim fiyat/), { target: { value: '12,34' } });
    fireEvent.change(screen.getByLabelText('İskonto (%)'), { target: { value: '7' } });
    expect(screen.getByText('11.476,00 TRY')).toBeTruthy();
  });
});

describe('4341: sürüm farkı ve form satış biriminde', () => {
  const surum = (no: number, temel: string, girilen: string | null): TeklifSurumuCevabi => ({
    surumNo: no, iskontoOrani: '0.00', teslimGun: 14, terminTarihi: null, odemeKosulu: null, gecerlilik: null, aciklama: null, olusturma: '2026-10-02T09:00:00+03:00',
    fiyatlar: [{ satirId: 11, birimFiyat: temel, iskontoluFiyat: temel, tutar: '5000.00', birimFiyati: girilen }], toplam: '5000.00',
    kdvOrani: null, kdvTutari: null, genelToplam: null, iskontoOnaylayan: null, iskontoOnayAni: null, onay: { gerekir: false, indirim: null, tutar: null },
  });
  it('fiyat farkı girilen (satış birimindeki) fiyatla yazılır', () => {
    const f = surumFarki(surum(1, '125.0000', '1250.0000'), surum(2, '130.0000', '1300.0000'), true);
    expect(f.kalemler).toEqual([{ satirId: 11, eski: '1250.0000', yeni: '1300.0000', yuzde: 4 }]);
  });
  it('iskontolu fiyat satış birimine katsayıyla taşınır; satış birimsiz kalemde aynı kalır', () => {
    expect(satisIskontolu('112.5000', SATIR)).toBe('1125.0000');
    expect(satisIskontolu('112.5000', { siparisBirimi: null })).toBe('112.5000');
    expect(satisIskontolu(null, SATIR)).toBeNull();
  });
});
