import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { FirmaKaydi, FirmaKayitlariCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { TdAyrintiCevabi, TdListeCevabi, TdListeSatiri } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { firmaParcalariniKur } from '../../musteri-tedarikci/disari.ts';
import { modulRotalari } from '../../../ortak/rota/kesif.ts';
import { SATIN_ALMA_FIRMA_PARCALARI } from './parcalar.ts';
import { onayGecerliligi } from './sutunlar.tsx';

// 4524 D1: Tedarikçiler listesinde değerlendirme sütunları (5360: her biri ayrı sütun, Tedarikçi ve Fason süzgecinde).
const temel = ['sayfa.musteri-tedarikci', 'musteri-tedarikci.oku'] as const;
const GOREN: Kullanici = { id: 2, ad: 'Deneme Satın alma', islemler: [...temel, 'kalite-merkezi.tedarikci-gor'] };
const GORMEYEN: Kullanici = { id: 3, ad: 'Deneme Okuyucu', islemler: [...temel] };

const satir = (id: number, ad: string, tur: FirmaKaydi['tur']): FirmaKaydi => ({
  id, kod: null, ad, tur, fason: false, vergiNo: null, il: null, aktif: true, logoCariKodu: null, logoKayitNo: null,
  telefon: null, ePosta: null, musteriSinifi: null, eskiKodlar: [], kategoriler: [], sektorler: [],
});
const LISTE = { firmalar: [satir(10, 'Ornek Musteri', 'musteri'), satir(11, 'Ornek Tedarikci', 'tedarikci'), satir(12, 'Ornek Iki Yonlu', 'ikisi')], toplam: 3 } satisfies FirmaKayitlariCevabi;
const td = (o: Partial<TdListeSatiri>): TdListeSatiri => ({
  id: 11, kod: null, ad: 'Ornek Tedarikci', durum: 'sartli_onayli', kaynak: null, ilkPuan: 4.2, anlikPuan: 3.5,
  sonrakiDegerlendirme: '2027-06-01', dfBitis: '2027-03-01', belgeBitis: '2027-02-15', uyarilar: [], ...o,
});
const TD = { firmalar: [td({}), td({ id: 10, ad: 'Ornek Musteri', ilkPuan: 1 }), td({ id: 12, ad: 'Ornek Iki Yonlu', durum: 'askida', ilkPuan: null, anlikPuan: null, sonrakiDegerlendirme: null, dfBitis: null, belgeBitis: null })] } satisfies TdListeCevabi;
let tdCevabi: () => Response | Promise<Response> = () => json(200, TD);

const sicilCevabi = (id: number): TdAyrintiCevabi => ({
  firma: { id, kod: null, ad: 'Ornek' }, durum: 'onayli', kaynak: null, ilkPuan: 4.2, anlikPuan: null, sonrakiDegerlendirme: null,
  durumSurumu: null, muafiyetTuru: null, muafiyetler: [], degerlendirme: null, durumGecmisi: [], gecmis: [],
});
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function sunucuKur(kullanici: Kullanici) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol === '/musteri-tedarikci/firma-listesi') return json(200, LISTE);
    if (yol === '/musteri-tedarikci/siniflandirma-secenekleri') return json(200, { kategoriler: [], sektorler: [] });
    if (yol === '/kalite-merkezi/tedarikci-degerlendirmeleri') return tdCevabi();
    const sicil = /^\/kalite-merkezi\/tedarikci-degerlendirmeleri\/firma\/(\d+)$/.exec(yol);
    if (sicil) return json(200, sicilCevabi(Number(sicil[1])));
    const kart = /^\/musteri-tedarikci\/firmalar\/(\d+)$/.exec(yol);
    if (kart) {
      return json(200, { firma: { ...LISTE.firmalar.find((s) => s.id === Number(kart[1]))!, ulkeKodu: 'TR', vergiDairesi: null, paraBirimi: 'TRY', vadeGunu: null, adres: null, ilce: null, postaKodu: null,
        enlem: null, boylam: null, logoGonderimDurumu: null, olusturma: '2026-01-01T09:00:00+03:00', guncelleme: null, surum: 1 }, adresler: [] });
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
  vi.useRealTimers();
  firmaParcalariniKur();
  tdCevabi = () => json(200, TD);
});

describe('Tedarikçi değerlendirme sütunları (4524 D1)', () => {
  it('en yakın geçerlilik: sonraki değerlendirme ile DF bitişinden erkeni; ikisi yoksa null', () => {
    expect(onayGecerliligi(td({}))).toEqual({ tarih: '2027-03-01', neden: 'DF' });
    expect(onayGecerliligi(td({ dfBitis: null }))).toEqual({ tarih: '2027-06-01', neden: 'değerlendirme' });
    expect(onayGecerliligi(td({ dfBitis: null, sonrakiDegerlendirme: null }))).toBeNull();
  });

  it('gören kişide Tedarikçi süzgecinde onay, bitişler ve puan ayrı sütundur; süresi dolan bitiş söylenir', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2027-03-01T12:00:00+03:00');
    firmaParcalariniKur(SATIN_ALMA_FIRMA_PARCALARI);
    sunucuKur(GOREN);
    ac('/musteri-tedarikci/tedarikciler');
    expect(await screen.findByText('4,20 / 3,50')).toBeTruthy();
    expect(screen.getByText('01.03.2027').getAttribute('title')).toBe('Neden: DF');
    expect(screen.getByText('01.03.2027').className).toBe('');
    expect(screen.getByText('15.02.2027').getAttribute('title')).toBe('Süresi doldu');
    expect(screen.getByText('15.02.2027').className).toBe('sa-fs-doldu');
    expect(basliklar().slice(0, 5)).toEqual(['Firma', 'Onay', 'Onay bitişi', 'Belge bitişi', 'İlk / sipariş puanı']);
    expect(screen.queryByText('1,00 / 3,50')).toBeNull();
  });

  it('Tümü\'nde sütun yok, yalnız onayı sorunlu tedarikçi ilişkinin yanında uyarılır; Müşteri\'de hiçbiri yok', async () => {
    firmaParcalariniKur(SATIN_ALMA_FIRMA_PARCALARI);
    sunucuKur(GOREN);
    ac('/musteri-tedarikci');
    expect((await screen.findByText('Şartlı')).closest('tr')?.textContent).toContain('Ornek Tedarikci');
    expect(screen.getByText('Onaysız').closest('tr')?.textContent).toContain('Ornek Iki Yonlu');
    expect(basliklar().some((x) => x.includes('Onay'))).toBe(false);
    cleanup();
    ac('/musteri-tedarikci?tur=musteri');
    await screen.findByText('Ornek Musteri');
    expect(basliklar().some((x) => x.includes('Onay'))).toBe(false);
  });

  it('T15 değerlendirme gelmeden "Yükleniyor", okunamazsa "Okunamadı" yazar; onaysız gibi görünmez, liste açıktır', async () => {
    firmaParcalariniKur(SATIN_ALMA_FIRMA_PARCALARI);
    tdCevabi = () => new Promise<Response>(() => undefined);
    sunucuKur(GOREN);
    ac('/musteri-tedarikci?tur=tedarikci');
    await screen.findByText('Ornek Tedarikci');
    expect((await screen.findAllByText('Yükleniyor')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Değerlendirme yok')).toBeNull();
    cleanup();
    tdCevabi = () => json(500, { kod: 'IC_HATA', mesaj: 'Olmadı' });
    ac('/musteri-tedarikci?tur=tedarikci');
    expect((await screen.findAllByText('Okunamadı', {}, { timeout: 3000 })).length).toBeGreaterThan(0);
    expect(screen.queryByText('Değerlendirme yok')).toBeNull();
    expect(screen.queryByText('Onaysız')).toBeNull();
  });

  it('T14 görmeyen kişide sütun, uyarı ve kart bölümü yok; değerlendirme ucu çağrılmaz', async () => {
    firmaParcalariniKur(SATIN_ALMA_FIRMA_PARCALARI);
    sunucuKur(GORMEYEN);
    ac('/musteri-tedarikci/tedarikciler');
    fireEvent.click(await screen.findByText('Ornek Tedarikci'));
    await screen.findByRole('region', { name: 'İletişim' });
    expect(screen.queryByRole('region', { name: 'Tedarikçi durumu' })).toBeNull();
    expect(basliklar().some((x) => /Onay|Belge|puan/.test(x))).toBe(false);
    expect(screen.queryByText('Şartlı')).toBeNull();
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
