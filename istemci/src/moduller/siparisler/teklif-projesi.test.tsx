import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { FirmaSecimCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { BirimSecenekleriCevabi, SiparisBirimleriCevabi, TeklifAyrintisi, TeklifProjeSecenekleriCevabi, OdemeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { rotalar } from './rotalar.tsx';

// 4341 D4: teklif kaleminde satış birimi. Miktar ve fiyat satış biriminde girilir; sunucu kalemin birimine çevirir. Veriler ORN- örnektir.
const KOK: Islem[] = ['sayfa.siparisler', 'siparisler.oku', 'siparisler.yaz'];
const YAZAR: Kullanici = { id: 3, ad: 'Deneme Yazar', islemler: KOK };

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
  siparisBirimi: null, proje: { id: 31, kod: '26-ORN-001', ad: 'ORN set talebi' },
};
const SATIR_2 = { ...SATIR, id: 12, sira: 2, tanim: 'ORN Burc', proje: { id: 32, kod: '26-ORN-002', ad: 'ORN ayri is' } };
// 4612 a: müşterinin açık projeleri; teklifin projesi listede, kalem projesi listede değil (kayıtlı seçim yine görünür).
const PROJE_SECENEKLERI = { projeler: [{ id: 31, kod: '26-ORN-001', ad: 'ORN set talebi' }, { id: 33, kod: '26-ORN-003', ad: 'ORN diger is' }] } satisfies TeklifProjeSecenekleriCevabi;
const TEKLIF = {
  id: 21, no: 'TK-2026-0021', durum: 'yeni', firmaId: 7, firmaAd: 'ORN Musteri A', firmaKodu: null, baslik: 'ORN set talebi', paraBirimi: 'TRY',
  istenenTarih: null, aciklama: null, not: null, kabulSurumu: null, siparisId: null, sonSurumNo: null,
  olusturma: '2026-10-01T09:00:00+03:00', guncelleme: null, surum: 4, olusturanId: 3, arsiv: null, rfqId: null, rfqNo: null,
  siparisteSurumNo: null, kdvSecenekleri: { oranlar: ['20.00'], genel: '20.00' }, satirlar: [SATIR, SATIR_2], surumler: [],
  proje: { id: 31, kod: '26-ORN-001', ad: 'ORN set talebi' },
} satisfies TeklifAyrintisi;

// Ödeme çeşitleri ve yöntemleri (Ayarlar > Siparişler); adlar sunucunun ilk listesiyle aynı.
const odemeSecenegi = (id: number, tur: 'cesit' | 'yontem', ad: string, vadeli = false) => ({ id, tur, ad, vadeli, aktif: true, sira: id, surum: 1 });
const ODEME_SECENEKLERI = {
  secenekler: [
    odemeSecenegi(1, 'cesit', 'Şimdi peşin'), odemeSecenegi(2, 'cesit', 'Terminde peşin'), odemeSecenegi(3, 'cesit', 'Terminden itibaren', true),
    odemeSecenegi(4, 'cesit', 'Şimdiden itibaren', true), odemeSecenegi(5, 'yontem', 'Açık hesap'), odemeSecenegi(6, 'yontem', 'Çek'),
    odemeSecenegi(7, 'yontem', 'Nakit'), odemeSecenegi(8, 'yontem', 'Havale / EFT'),
  ],
} satisfies OdemeSecenekleriCevabi;
const TEKLIF_DURUMU: { deger: TeklifAyrintisi['durum'] } = { deger: 'yeni' };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yontem: string; yol: string; govde: unknown }

function sunucuKur(kullanici: Kullanici) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    istekler.push({ yontem, yol, govde: secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol === '/siparisler/teklifler/21') return json(200, { ...TEKLIF, durum: TEKLIF_DURUMU.deger });
    if (yontem === 'GET' && yol.startsWith('/musteri-tedarikci/firmalar/secim')) return json(200, FIRMALAR);
    if (yontem === 'GET' && yol === '/siparisler/birim-secenekleri') return json(200, BIRIM_SECENEKLERI);
    if (yontem === 'GET' && yol === '/siparisler/siparis-birimleri') return json(200, SATIS_BIRIMLERI);
    if (yontem === 'GET' && yol === '/siparisler/odeme-secenekleri') return json(200, ODEME_SECENEKLERI);
    if (yontem === 'GET' && yol === '/siparisler/teklifler/proje-secenekleri?firmaId=7') return json(200, PROJE_SECENEKLERI);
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

const secenekMetinleri = (s: HTMLElement) => within(s).getAllByRole('option').map((o) => o.textContent);
async function musteriSec() {
  const kutu = await screen.findByRole('combobox', { name: /^Müşteri/ });
  fireEvent.focus(kutu);
  fireEvent.change(kutu, { target: { value: 'ORN' } });
  fireEvent.click(await screen.findByRole('option', { name: /ORN Musteri A/ }));
}

describe('4612 a: teklifte proje', () => {
  it('yeni teklifte proje müşteri seçilmeden kapalı; seçimsiz kayıtta gövdede proje yok (sunucu yeni proje açar)', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/siparisler/teklifler/yeni');
    const proje = await screen.findByLabelText(/^Proje$/, { selector: 'select' }) as HTMLSelectElement;
    expect(proje.disabled).toBe(true);
    await musteriSec();
    await waitFor(() => expect(secenekMetinleri(proje)).toEqual(['Yeni proje (kod otomatik)', '26-ORN-001 · ORN set talebi', '26-ORN-003 · ORN diger is']));
    expect(proje.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'ORN talep' } });
    fireEvent.change(await screen.findByLabelText(/^Kalem 1 tanım/), { target: { value: 'ORN Mil' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const govde = yazmalar(istekler)[0]?.govde as Record<string, unknown>;
    expect(govde['projeId']).toBeUndefined();
    expect(govde['projeAdi']).toBeUndefined();
    expect(govde['satirlar']).toEqual([expect.not.objectContaining({ projeId: expect.anything() as unknown })]);
  });

  it('var olan proje, proje adı ve kaleme ayrı yeni proje gövdeyle gider', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/siparisler/teklifler/yeni');
    await musteriSec();
    const proje = await screen.findByLabelText(/^Proje$/, { selector: 'select' }) as HTMLSelectElement;
    await waitFor(() => expect(secenekMetinleri(proje)).toHaveLength(3));
    fireEvent.change(proje, { target: { value: '33' } });
    fireEvent.change(screen.getByLabelText(/^Proje adı/), { target: { value: 'ORN yeni ad' } });
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'ORN talep' } });
    fireEvent.change(await screen.findByLabelText(/^Kalem 1 tanım/), { target: { value: 'ORN Mil' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '5' } });
    const kalem = screen.getByLabelText(/^Kalem 1 proje/) as HTMLSelectElement;
    expect(secenekMetinleri(kalem)).toEqual(['Aynı', 'Ayrı yeni proje', '26-ORN-001 · ORN set talebi', '26-ORN-003 · ORN diger is']);
    fireEvent.change(kalem, { target: { value: 'yeni' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi aç' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ projeId: 33, projeAdi: 'ORN yeni ad', satirlar: [{ tanim: 'ORN Mil', ayriProje: true }] });
  });

  it('müşteri kutusuna yeniden yazılınca (seçim düşer) başlık ve kalem proje seçimleri sıfırlanır', async () => {
    sunucuKur(YAZAR);
    ac('/siparisler/teklifler/yeni');
    await musteriSec();
    const proje = await screen.findByLabelText(/^Proje$/, { selector: 'select' }) as HTMLSelectElement;
    await waitFor(() => expect(secenekMetinleri(proje)).toHaveLength(3));
    fireEvent.change(proje, { target: { value: '33' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 proje/), { target: { value: 'yeni' } });
    fireEvent.change(screen.getByRole('combobox', { name: /^Müşteri/ }), { target: { value: 'ORN B' } });
    expect(proje.value).toBe('');
    expect((screen.getByLabelText(/^Kalem 1 proje/) as HTMLSelectElement).value).toBe('');
  });

  it('düzenlemede kayıtlı proje ve listede olmayan kalem projesi seçili açılır; değiştirmeden kaydedince aynı projeler gider', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/siparisler/teklifler/21/duzenle');
    const proje = await screen.findByLabelText(/^Proje$/, { selector: 'select' }) as HTMLSelectElement;
    await waitFor(() => expect(proje.value).toBe('31'));
    expect((screen.getByLabelText(/^Kalem 1 proje/) as HTMLSelectElement).value).toBe('');
    const kalem2 = screen.getByLabelText(/^Kalem 2 proje/) as HTMLSelectElement;
    expect(kalem2.value).toBe('32');
    expect(secenekMetinleri(kalem2)).toContain('26-ORN-002 · ORN ayri is');
    fireEvent.click(screen.getByRole('button', { name: 'Talebi kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const govde = yazmalar(istekler)[0]?.govde as { projeId?: number; projeAdi?: string; satirlar: { projeId?: number }[] };
    expect(govde.projeId).toBe(31);
    expect(govde.projeAdi).toBeUndefined();
    expect(govde.satirlar.map((s) => s.projeId)).toEqual([undefined, 32]);
  });

  it('5502: fiyat yetkisi olmayan talebi özetli formda düzenler: eksik özette yazar, istek gitmez; bölüm düğmeleri yerindedir', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/siparisler/teklifler/21/duzenle');
    const konu = await screen.findByLabelText(/^Konu/);
    expect(screen.getByRole('complementary', { name: 'Özet' }).textContent).toContain('2 kalem');
    expect(document.getElementById('teklif-musteri')?.contains(konu)).toBe(true);
    expect(document.getElementById('teklif-kalemler')).toBeTruthy();
    fireEvent.change(konu, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Talebi kaydet (1 eksik)' }));
    await waitFor(() => expect(document.activeElement).toBe(konu));
    expect(yazmalar(istekler)).toHaveLength(0);
  });

  it('ayrıntıda proje bağlantısı ve kalem projesi görünür; "Projeyi değiştir" bütün kalemleri çözülmüş projeyle yollar', async () => {
    const istekler = sunucuKur(YAZAR);
    ac('/siparisler/teklifler/21');
    const baglanti = await screen.findByRole('link', { name: '26-ORN-001 · ORN set talebi' });
    expect(baglanti.getAttribute('href')).toBe('/projeler/31');
    expect(screen.getByRole('columnheader', { name: 'Proje' })).toBeTruthy();
    expect(screen.getByText('26-ORN-002')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /: diğer işlemler$/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Projeyi değiştir' }));
    const pencere = await screen.findByRole('dialog', { name: 'Teklifin projesi' });
    const baslik = within(pencere).getByLabelText(/^Proje(?! adı)/) as HTMLSelectElement;
    await waitFor(() => expect(secenekMetinleri(baslik)).toContain('26-ORN-003 · ORN diger is'));
    const kalem2 = within(pencere).getByLabelText(/^Kalem 2/) as HTMLSelectElement;
    expect(kalem2.value).toBe('32');
    expect(secenekMetinleri(kalem2)).toContain('26-ORN-002 · ORN ayri is');
    fireEvent.change(baslik, { target: { value: '33' } });
    fireEvent.change(within(pencere).getByLabelText(/^Proje adı/), { target: { value: 'ORN yeni ad' } });
    fireEvent.change(within(pencere).getByLabelText(/^Kalem 1/), { target: { value: '31' } });
    fireEvent.change(kalem2, { target: { value: '' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({
      yol: '/siparisler/teklifler/21/proje',
      govde: { surum: 4, projeId: 33, projeAdi: 'ORN yeni ad', satirlar: [{ satirId: 11, projeId: 31 }, { satirId: 12, projeId: 33 }] },
    });
  });

  it('siparişe dönmüş teklifte "Projeyi değiştir" yok', async () => {
    sunucuKur(YAZAR);
    TEKLIF_DURUMU.deger = 'siparis';
    try {
      ac('/siparisler/teklifler/21');
      await screen.findByRole('link', { name: '26-ORN-001 · ORN set talebi' });
      const menu = screen.queryByRole('button', { name: /: diğer işlemler$/ });
      if (menu !== null) {
        fireEvent.click(menu);
        expect(screen.queryByRole('menuitem', { name: 'Projeyi değiştir' })).toBeNull();
      }
    } finally { TEKLIF_DURUMU.deger = 'yeni'; }
  });
});
