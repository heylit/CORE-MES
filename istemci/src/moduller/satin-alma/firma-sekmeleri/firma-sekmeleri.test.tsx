import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { FirmaListesiCevabi, FirmaSatiri } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { TdAyrintiCevabi, TdListeCevabi, TdListeSatiri } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { firmaParcalariniKur } from '../../musteri-tedarikci/disari.ts';
import { modulRotalari } from '../../../ortak/rota/kesif.ts';
import { SATIN_ALMA_FIRMA_PARCALARI } from './parcalar.ts';
import { onayGecerliligi } from './sutunlar.tsx';

// 4524 D1: Tedarikçiler listesinde değerlendirme sütunları (Arayüz B: adres sayısı, koordinat ve Tedarikçiler görünümünde tür düşer).
const temel = ['sayfa.musteri-tedarikci', 'musteri-tedarikci.oku'] as const;
const GOREN: Kullanici = { id: 2, ad: 'Deneme Satın alma', islemler: [...temel, 'kalite-merkezi.tedarikci-gor'] };
const GORMEYEN: Kullanici = { id: 3, ad: 'Deneme Okuyucu', islemler: [...temel] };

const satir = (id: number, ad: string, tur: FirmaSatiri['tur']): FirmaSatiri => ({
  id, kod: null, ad, tur, fason: false, vergiNo: null, il: null, aktif: true, logoCariKodu: null, logoKayitNo: null, adresSayisi: 2, koordinatli: false,
});
const LISTE = { satirlar: [satir(10, 'Ornek Musteri', 'musteri'), satir(11, 'Ornek Tedarikci', 'tedarikci'), satir(12, 'Ornek Iki Yonlu', 'ikisi')], toplam: 3, sayfa: 1, sayfaBoyu: 50 } satisfies FirmaListesiCevabi;
const td = (o: Partial<TdListeSatiri>): TdListeSatiri => ({
  id: 11, kod: null, ad: 'Ornek Tedarikci', durum: 'sartli_onayli', kaynak: null, ilkPuan: 4.2, anlikPuan: 3.5,
  sonrakiDegerlendirme: '2027-06-01', dfBitis: '2027-03-01', belgeBitis: '2027-02-15', uyarilar: [], ...o,
});
const TD = { firmalar: [td({}), td({ id: 10, ad: 'Ornek Musteri', ilkPuan: 1 })] } satisfies TdListeCevabi;

const sicilCevabi = (id: number): TdAyrintiCevabi => ({
  firma: { id, kod: null, ad: 'Ornek' }, durum: 'onayli', kaynak: null, ilkPuan: 4.2, anlikPuan: null, sonrakiDegerlendirme: null,
  durumSurumu: null, muafiyetTuru: null, muafiyetler: [], degerlendirme: null, durumGecmisi: [], gecmis: [],
});
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function sunucuKur(kullanici: Kullanici) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol.startsWith('/musteri-tedarikci/firmalar?')) return json(200, LISTE);
    if (yol === '/musteri-tedarikci/siniflandirma-secenekleri') return json(200, { kategoriler: [], sektorler: [] });
    if (yol === '/kalite-merkezi/tedarikci-degerlendirmeleri') return json(200, TD);
    const sicil = /^\/kalite-merkezi\/tedarikci-degerlendirmeleri\/firma\/(\d+)$/.exec(yol);
    if (sicil) return json(200, sicilCevabi(Number(sicil[1])));
    const kart = /^\/musteri-tedarikci\/firmalar\/(\d+)$/.exec(yol);
    if (kart) {
      return json(200, { firma: { ...LISTE.satirlar.find((s) => s.id === Number(kart[1]))!, ulkeKodu: 'TR', vergiDairesi: null, paraBirimi: 'TRY', vadeGunu: null, adres: null, ilce: null, postaKodu: null,
        enlem: null, boylam: null, telefon: null, ePosta: null, logoGonderimDurumu: null, musteriSinifi: null, olusturma: '2026-01-01T09:00:00+03:00', guncelleme: null, surum: 1 }, adresler: [] });
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Yok' });
  }));
}
function ac(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Routes>{modulRotalari.filter((r) => r.yol.startsWith('/musteri-tedarikci')).map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}
const basliklar = () => screen.getAllByRole('columnheader').map((b) => b.textContent ?? '');

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  firmaParcalariniKur();
});

describe('Tedarikçi değerlendirme sütunları (4524 D1)', () => {
  it('en yakın geçerlilik: sonraki değerlendirme ile DF bitişinden erkeni; ikisi yoksa null', () => {
    expect(onayGecerliligi(td({}))).toEqual({ tarih: '2027-03-01', neden: 'DF' });
    expect(onayGecerliligi(td({ dfBitis: null }))).toEqual({ tarih: '2027-06-01', neden: 'değerlendirme' });
    expect(onayGecerliligi(td({ dfBitis: null, sonrakiDegerlendirme: null }))).toBeNull();
  });

  it('gören kişide Tedarikçiler listesi sütunları taşır; adres sayısı, koordinat ve tür düşer; veri yoksa tire', async () => {
    firmaParcalariniKur(SATIN_ALMA_FIRMA_PARCALARI);
    sunucuKur(GOREN);
    ac('/musteri-tedarikci/tedarikciler');
    expect(await screen.findByText('4,20 / 3,50')).toBeTruthy();
    expect(screen.getByText('01.03.2027 (DF)')).toBeTruthy();
    expect(screen.getByText('15.02.2027')).toBeTruthy();
    const b = basliklar();
    expect(b.some((x) => x.includes('Onay'))).toBe(true);
    expect(b.some((x) => /Adres sayısı|Koordinat|^Tür$/.test(x))).toBe(false);
    expect(screen.queryByText('1,00 / 3,50')).toBeNull();
  });

  it('Tüm firmalar görünümünde tür kalır; Müşteriler görünümünde sütun yok, adres sayısı kalır', async () => {
    firmaParcalariniKur(SATIN_ALMA_FIRMA_PARCALARI);
    sunucuKur(GOREN);
    ac('/musteri-tedarikci');
    await screen.findByText('4,20 / 3,50');
    expect(basliklar().some((x) => x === 'Tür')).toBe(true);
    cleanup();
    ac('/musteri-tedarikci/musteriler');
    await screen.findByText('Ornek Musteri');
    const b = basliklar();
    expect(b.some((x) => x.includes('Adres sayısı'))).toBe(true);
    expect(b.some((x) => x.includes('Onay'))).toBe(false);
  });

  it('görmeyen kişide sütun yok, değerlendirme ucu çağrılmaz, liste bugünkü gibi', async () => {
    firmaParcalariniKur(SATIN_ALMA_FIRMA_PARCALARI);
    sunucuKur(GORMEYEN);
    ac('/musteri-tedarikci/tedarikciler');
    await screen.findByText('Ornek Tedarikci');
    const b = basliklar();
    expect(b.some((x) => x.includes('Onay'))).toBe(false);
    expect(b.some((x) => x.includes('Adres sayısı'))).toBe(true);
    const cagrilar = vi.mocked(fetch).mock.calls.map((c) => String(c[0]));
    expect(cagrilar.some((a) => a.includes('tedarikci-degerlendirmeleri'))).toBe(false);
  });
  it('Onay sekmesi (4513 sicil kartı) tedarikçi kartında görene çizilir, görmeyene çizilmez', async () => {
    firmaParcalariniKur(SATIN_ALMA_FIRMA_PARCALARI);
    sunucuKur(GOREN);
    ac('/musteri-tedarikci/tedarikciler');
    fireEvent.click(await screen.findByText('Ornek Tedarikci'));
    expect(within(await screen.findByRole('tablist', { name: 'Firma bölümleri' })).getByRole('tab', { name: /^Onay$/ })).toBeTruthy();
    cleanup();
    sunucuKur(GORMEYEN);
    ac('/musteri-tedarikci/tedarikciler');
    fireEvent.click(await screen.findByText('Ornek Tedarikci'));
    const sekmeler = await screen.findByRole('tablist', { name: 'Firma bölümleri' });
    expect(within(sekmeler).queryByRole('tab', { name: /^Onay$/ })).toBeNull();
  });
  it('Onay sekmesi sicil kartını başlıksız çizer (geri dönüş yok); iki yönlü firmada da vardır', async () => {
    firmaParcalariniKur(SATIN_ALMA_FIRMA_PARCALARI);
    sunucuKur(GOREN);
    ac('/musteri-tedarikci');
    fireEvent.click(await screen.findByText('Ornek Iki Yonlu'));
    const sekmeler = await screen.findByRole('tablist', { name: 'Firma bölümleri' });
    fireEvent.click(within(sekmeler).getByRole('tab', { name: /^Onay$/ }));
    expect(await screen.findByText('İlk puan')).toBeTruthy();
    expect(screen.getByText('Sonraki tarih')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Tedarikçi listesi/ })).toBeNull();
  });
});
