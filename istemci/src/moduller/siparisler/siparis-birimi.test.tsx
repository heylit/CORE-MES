import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { FirmaSecimCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { MalzemeSecenekleriCevabi, SiparisAyrintisi, SiparisBirimleriCevabi, OdemeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';
import { SiparisBirimleri } from './SiparisBirimleri.tsx';
import { ayarEkranlari } from './ayar-ekranlari.tsx';

// 3996 a: sipariş birimi Sistem Ayarları > Siparişler'de tanımlanır, satış siparişi kaleminde seçilir; miktar ve fiyat o birimde gider,
// sunucu kartın birimine çevirir. Veriler ORN- örnektir.
const KOK: Islem[] = ['sayfa.siparisler', 'siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku'];
const FIYATCI: Kullanici = { id: 3, ad: 'Deneme Yazar', islemler: KOK };
const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yonetici', islemler: [...KOK, 'ayarlar.yaz'] };

const SET = { id: 4, ad: 'Set (10)', katsayi: '10.000000', temelBirim: 'adet', aktif: true, kalemSayisi: 0, surum: 1 };
const KOLI = { id: 5, ad: 'Koli (24)', katsayi: '24.000000', temelBirim: 'adet', aktif: true, kalemSayisi: 3, surum: 2 };
const KG_SET = { id: 6, ad: 'Çuval (25)', katsayi: '25.000000', temelBirim: 'kg', aktif: true, kalemSayisi: 0, surum: 1 };
const ESKI = { id: 7, ad: 'Set (8)', katsayi: '8.000000', temelBirim: 'adet', aktif: false, kalemSayisi: 2, surum: 3 };
const BIRIMLER = { birimler: [SET, KOLI, KG_SET, ESKI], temelBirimler: ['adet', 'kg', 'takım'] } satisfies SiparisBirimleriCevabi;

const FIRMALAR = { firmalar: [{ id: 7, ad: 'ORN Musteri A', tur: 'musteri', aktif: true }] } as unknown as FirmaSecimCevabi;
const MALZEMELER = {
  satirlar: [{ no: 31, kod: 'ORN-PRC-1001', ad: 'ORN Flans', tur: 'mamul', birim: 'adet', aciklamalar: [], yerlilikOrani: null, revizyon: null }],
  toplam: 1, sayfa: 1, sayfaBoyu: 50,
} satisfies MalzemeSecenekleriCevabi;
const AYRINTI = {
  id: 5, no: 'SS-2026-0005', durum: 'taslak', firmaId: 7, firmaAd: 'ORN Musteri A', firmaKodu: null, musteriSiparisNo: null,
  siparisTarihi: '2026-11-30', termin: '2026-12-30', paraBirimi: 'TRY', kdvOrani: '20.00', odemeKosulu: null, aciklama: null, cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null,
  araToplam: '6250.00', kdvTutari: '1250.00', genelToplam: '7500.00', iptalNedeni: null,
  olusturma: '2026-11-30T09:00:00+03:00', guncelleme: null, onayZamani: null, surum: 2, arsiv: null, topluYukleme: false, logoBaglanacak: false,
  satirlar: [{
    id: 50, sira: 1, malzemeNo: 31, malzemeKodu: 'ORN-PRC-1001', malzemeAdi: 'ORN Flans', aciklamalar: [], birim: 'adet', miktar: '50.000', birimFiyat: '125.0000',
    tutar: '6250.00', termin: null, aciklama: null, partiler: [], karsilama: 'uret' as const, emreBagli: false, revizyon: null, eskiRevizyonGerekcesi: null,
    siparisBirimi: { id: 4, ad: 'Set (10)', katsayi: '10.000000', miktar: '5.000', birimFiyat: '1250.0000' },
  }],
} satisfies SiparisAyrintisi;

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
type Ozel = (yontem: string, yol: string, govde: unknown) => Response | undefined;

function sunucuKur(kullanici: Kullanici, ozel: Ozel = () => undefined) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined;
    istekler.push({ yontem, yol, govde });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    const oz = ozel(yontem, yol, govde);
    if (oz) return oz;
    if (yontem === 'GET') {
      if (yol === '/siparisler/siparis-birimleri') return json(200, BIRIMLER);
      if (yol === '/siparisler/odeme-secenekleri') return json(200, ODEME_SECENEKLERI);
      if (yol.startsWith('/musteri-tedarikci/firmalar/secim')) return json(200, FIRMALAR);
      if (yol.startsWith('/siparisler/malzeme-secenekleri')) return json(200, MALZEMELER);
      if (yol === '/siparisler/5') return json(200, AYRINTI);
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return istekler;
}
const yazmalar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST');

function ac(adres: string, ekran?: () => React.JSX.Element) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Routes>
            {ekran ? <Route path={adres} element={ekran()} /> : rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}
          </Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('3996 a: Sistem Ayarları > Siparişler > Sipariş birimleri', () => {
  it('Modül ayarlarında Satış siparişleri başlığıyla, yalnız ayarlar.yaz işlemiyle görünür', () => {
    const e = ayarEkranlari.find((a) => a.anahtar === 'siparisler');
    expect([e?.baslik, e?.islem, e?.bolum]).toEqual(['Satış siparişleri', 'ayarlar.yaz', undefined]);
  });

  it('birimler karşılığı, kullanımı ve durumuyla listelenir; yeni birim adı, katsayı ve temel birimle eklenir', async () => {
    const istekler = sunucuKur(YONETICI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/siparis-birimleri/ekle' ? json(200, BIRIMLER) : undefined));
    ac('/ayar', () => <SiparisBirimleri />);
    const satir = within((await screen.findAllByRole('row')).find((r) => r.textContent?.includes('Set (10)'))!);
    expect(satir.getByText('1 = 10 adet')).toBeTruthy();
    expect(satir.getByText('0 kalem')).toBeTruthy();
    expect(satir.getByText('Aktif')).toBeTruthy();
    expect(within(screen.getAllByRole('row').find((r) => r.textContent?.includes('Set (8)'))!).getByText('Pasif')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Birim ekle' }));
    fireEvent.change(screen.getByLabelText(/^Birim adı/), { target: { value: 'Kasa (12)' } });
    fireEvent.change(screen.getByLabelText(/^1 birim =/), { target: { value: '12' } });
    expect((screen.getByLabelText(/^Temel birim/) as HTMLSelectElement).value).toBe('adet');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/siparis-birimleri/ekle', govde: { ad: 'Kasa (12)', katsayi: '12', temelBirim: 'adet' } });
  });

  it('kullanılmış birimde katsayı ve temel birim kilitli; ad ve aktiflik sürümle yazılır', async () => {
    const istekler = sunucuKur(YONETICI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/siparis-birimleri/5/guncelle' ? json(200, BIRIMLER) : undefined));
    ac('/ayar', () => <SiparisBirimleri />);
    fireEvent.click(await screen.findByRole('button', { name: 'Koli (24) düzenle' }));
    expect((screen.getByLabelText(/^1 birim =/) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText(/^Temel birim/) as HTMLSelectElement).disabled).toBe(true);
    expect(screen.getByText(/3 kalemde kullanıldı/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/^Aktif/));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toEqual({ ad: 'Koli (24)', katsayi: '24', temelBirim: 'adet', aktif: false, surum: 2 });
  });
});

describe('3996 a: satış siparişi kaleminde sipariş birimi', () => {
  async function kartSec() {
    const kutu = screen.getByRole('combobox', { name: /^Kalem 1 malzeme adı/ });
    fireEvent.focus(kutu);
    fireEvent.change(kutu, { target: { value: 'ORN' } });
    fireEvent.click(await screen.findByRole('option', { name: /ORN Flans/ }));
  }

  it('kartın birimine uyan aktif birimler seçilir (kg ve pasif birim yok); kalem "5 Set (10) = 50 adet" yazar, gövde birimle gider', async () => {
    const istekler = sunucuKur(FIYATCI, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/ekle' ? json(200, AYRINTI) : undefined));
    ac('/siparisler/yeni');
    const musteri = await screen.findByRole('combobox', { name: /^Müşteri/ });
    fireEvent.focus(musteri);
    fireEvent.change(musteri, { target: { value: 'ORN' } });
    fireEvent.click(await screen.findByRole('option', { name: /ORN Musteri A/ }));
    fireEvent.change(screen.getByLabelText(/^Termin( \*)?$/), { target: { value: '2026-12-30' } });
    await kartSec();
    const birim = await screen.findByLabelText(/^Kalem 1 birim$/) as HTMLSelectElement;
    expect([...birim.options].map((o) => o.textContent)).toEqual(['adet', 'Set (10)', 'Koli (24)']);
    fireEvent.change(birim, { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 birim fiyat/), { target: { value: '1250' } });
    expect(screen.getByText('5 Set (10) = 50 adet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ satirlar: [{ malzemeNo: 31, miktar: '5', birimFiyat: '1250', siparisBirimiId: 4 }] });
  });

  it('birimli kalem düzenlemede girilen birim, miktar ve fiyatla açılır; ayrıntı girilen hali ve adet karşılığını yazar', async () => {
    sunucuKur(FIYATCI);
    ac('/siparisler/5/duzenle');
    expect((await screen.findByLabelText(/^Kalem 1 miktar/) as HTMLInputElement).value).toBe('5');
    expect((await screen.findByLabelText(/^Kalem 1 birim fiyat/) as HTMLInputElement).value).toBe('1250');
    await waitFor(() => expect((screen.getByLabelText(/^Kalem 1 birim$/) as HTMLSelectElement).value).toBe('4'));
    cleanup();
    sunucuKur(FIYATCI);
    ac('/siparisler/5');
    expect(await screen.findByText('5 Set (10)')).toBeTruthy();
    expect(screen.getByText('50 adet')).toBeTruthy();
  });
});
