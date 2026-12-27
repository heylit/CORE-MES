import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { Firma, FirmaAyrintiCevabi, FirmaKaydi, FirmaKayitlariCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { firmaParcalariniKur, type FirmaSekmesi, type FirmaSutunKumesi } from './firma-yuvasi.ts';
import { rotalar } from './rotalar.tsx';

const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: ['sayfa.musteri-tedarikci', 'musteri-tedarikci.oku'] };

const satir = (id: number, ad: string, tur: FirmaKaydi['tur']): FirmaKaydi => ({
  id, kod: null, ad, tur, fason: false, vergiNo: null, il: null, aktif: true, logoCariKodu: null, logoKayitNo: null,
  telefon: null, ePosta: null, musteriSinifi: null, eskiKodlar: [], kategoriler: [], sektorler: [],
});
const MUSTERI = satir(10, 'Ornek Musteri', 'musteri');
const TEDARIKCI = satir(11, 'Ornek Tedarikci', 'tedarikci');
const LISTE = { firmalar: [MUSTERI, TEDARIKCI], toplam: 2 } satisfies FirmaKayitlariCevabi;

const firma = (s: FirmaKaydi): Firma => ({
  id: s.id, kod: null, ad: s.ad, tur: s.tur, fason: false, ulkeKodu: 'TR', vergiNo: null, vergiDairesi: null, paraBirimi: 'TRY', vadeGunu: null,
  adres: null, ilce: null, il: null, postaKodu: null, enlem: null, boylam: null, telefon: null, ePosta: null, aktif: true, logoCariKodu: null,
  logoKayitNo: null, logoGonderimDurumu: null, musteriSinifi: null, olusturma: '2026-01-01T09:00:00+03:00', guncelleme: null, surum: 1,
});
const AYRINTI: Record<number, FirmaAyrintiCevabi> = { 10: { firma: firma(MUSTERI), adresler: [] }, 11: { firma: firma(TEDARIKCI), adresler: [] } };

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function sunucuKur(kullanici: Kullanici) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol === '/musteri-tedarikci/firma-listesi') return json(200, LISTE);
    const ayrinti = /^\/musteri-tedarikci\/firmalar\/(\d+)$/.exec(yol);
    if (ayrinti) return json(200, AYRINTI[Number(ayrinti[1])]);
    if (yol === '/musteri-tedarikci/siniflandirma-secenekleri') return json(200, { kategoriler: [], sektorler: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Yok' });
  }));
}

function ac(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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

const sekme = (o: Partial<FirmaSekmesi> & Pick<FirmaSekmesi, 'anahtar' | 'baslik'>): FirmaSekmesi => ({
  simge: 'chart', sira: 10, turler: ['tedarikci', 'ikisi'], gorur: () => true, Ekran: ({ firmaId }) => <p>{`${o.baslik} içeriği ${firmaId}`}</p>, ...o,
});
const SUTUN: FirmaSutunKumesi = {
  anahtar: 'deneme', sira: 1,
  useSutunlar: (satirlar) => [{ anahtar: 'onay', baslik: 'Onay durumu', hucre: (f) => (satirlar.some((s) => s.id === f.id) ? `onay ${f.id}` : null) }],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  firmaParcalariniKur();
});

describe('Firma kartı yuvası (4524 D0)', () => {
  it('kurulan sekme tedarikçi kartında Değerlendirme’den sonra gelir ve kendi ekranını açar', async () => {
    firmaParcalariniKur({ sekmeler: [sekme({ anahtar: 'onay', baslik: 'Onay ve değerlendirme', sira: 20 }), sekme({ anahtar: 'satin', baslik: 'Satın alma', sira: 10 })] });
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci/tedarikciler');
    fireEvent.click(await screen.findByText('Ornek Tedarikci'));
    const sekmeler = await screen.findByRole('tablist', { name: 'Firma bölümleri' });
    expect(within(sekmeler).getAllByRole('tab').map((s) => s.textContent)).toEqual(['Genel', 'Değerlendirme', 'Satın alma', 'Onay ve değerlendirme']);
    fireEvent.click(within(sekmeler).getByRole('tab', { name: /Onay ve değerlendirme/ }));
    expect(await screen.findByText('Onay ve değerlendirme içeriği 11')).toBeTruthy();
  });

  it('görmeyen kişiye sekme çizilmez; müşteri kartında tedarikçi sekmesi ve sekme satırı yoktur', async () => {
    firmaParcalariniKur({ sekmeler: [sekme({ anahtar: 'gizli', baslik: 'Gizli', gorur: (i) => i.includes('satin-alma.yaz') }), sekme({ anahtar: 'satin', baslik: 'Satın alma' })] });
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    fireEvent.click(await screen.findByText('Ornek Tedarikci'));
    const sekmeler = await screen.findByRole('tablist', { name: 'Firma bölümleri' });
    await waitFor(() => expect(within(sekmeler).queryByRole('tab', { name: /Satın alma/ })).toBeTruthy());
    expect(within(sekmeler).queryByRole('tab', { name: /Gizli/ })).toBeNull();
    cleanup();
    ac('/musteri-tedarikci');
    fireEvent.click(await screen.findByText('Ornek Musteri'));
    await screen.findByRole('heading', { name: 'Ornek Musteri' });
    expect(screen.queryByRole('tablist', { name: 'Firma bölümleri' })).toBeNull();
  });

  it('aynı anahtar iki kez kurulamaz; Kart ve Değerlendirme adı alınamaz', () => {
    expect(() => firmaParcalariniKur({ sekmeler: [sekme({ anahtar: 'a', baslik: 'A' })] }, { sekmeler: [sekme({ anahtar: 'a', baslik: 'B' })] })).toThrow(/iki kez/);
    expect(() => firmaParcalariniKur({ sekmeler: [sekme({ anahtar: 'karne', baslik: 'Başka karne' })] })).toThrow(/bu adı alamaz/);
  });

  it('kurulum tek çağrıdır: ikinci çağrı öncekinin yerine geçer (main.tsx bütün parçaları birlikte kurar)', async () => {
    firmaParcalariniKur({ sekmeler: [sekme({ anahtar: 'bir', baslik: 'Birinci' })] });
    firmaParcalariniKur({ sekmeler: [sekme({ anahtar: 'iki', baslik: 'İkinci' })] });
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci/tedarikciler');
    fireEvent.click(await screen.findByText('Ornek Tedarikci'));
    const sekmeler = await screen.findByRole('tablist', { name: 'Firma bölümleri' });
    expect(within(sekmeler).getAllByRole('tab').map((s) => s.textContent)).toEqual(['Genel', 'Değerlendirme', 'İkinci']);
  });

  it('kurulan sütun Tedarikçi ve Fason süzgecinde çizilir, Tümü ve Müşteri\'de çizilmez; kartta "Tedarikçi durumu" bölümüdür', async () => {
    firmaParcalariniKur({ sutunlar: [SUTUN] });
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci?tur=tedarikci');
    expect(await screen.findByRole('columnheader', { name: /Onay durumu/ })).toBeTruthy();
    expect(await screen.findByText('onay 11')).toBeTruthy();
    fireEvent.click(screen.getByText('Ornek Tedarikci'));
    expect(within(await screen.findByRole('region', { name: 'Tedarikçi durumu' })).getByText('onay 11')).toBeTruthy();
    for (const adres of ['/musteri-tedarikci', '/musteri-tedarikci?tur=musteri']) {
      cleanup();
      ac(adres);
      await screen.findByText('Ornek Musteri');
      expect(screen.queryByRole('columnheader', { name: /Onay durumu/ }), adres).toBeNull();
    }
    fireEvent.click(screen.getByText('Ornek Musteri'));
    await screen.findByRole('region', { name: 'İletişim' });
    expect(screen.queryByRole('region', { name: 'Tedarikçi durumu' })).toBeNull();
  });

  it('kurulan uyarı, sütunu olmayan Tümü süzgecinde ilişkinin yanında yazar', async () => {
    firmaParcalariniKur({ sutunlar: [{ ...SUTUN, useUyari: () => (id) => (id === 11 ? 'Şartlı' : null) }] });
    sunucuKur(OKUYUCU);
    ac('/musteri-tedarikci');
    await screen.findByText('Ornek Tedarikci');
    expect(screen.getAllByText('Şartlı')).toHaveLength(1);
    expect(screen.getByText('Şartlı').closest('tr')?.textContent).toContain('Ornek Tedarikci');
  });
});
