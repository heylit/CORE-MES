import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BenzerFirma, LogoCariAramaCevabi, LogoCariSatiri } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { BildirimSaglayici, firmaLogoParcalariniKur, useFirmaLogoSecimi, type AlinanFirma } from '../../ortak/arayuz/index.ts';
import { FIRMA_LOGO_PARCALARI } from './disari.ts';
import { LOGO_KAPALI_ILETISI, oneriTuru, YETKI_ILETISI } from './FirmaLogoParcalari.tsx';

// 4515 D4: firma aramalarının ortak Logo parçası (yuva + müşteri-tedarikçi). Cariler uydurmadır (ORN-).
const oneri = (kod: string, tur: LogoCariSatiri['oneri']['tur']): LogoCariSatiri['oneri'] => ({
  kod, ad: `ORN ${kod}`, tur, ulkeKodu: 'TR', vergiNo: null, vergiDairesi: null, adres: null, ilce: null, il: null, postaKodu: null, telefon: null,
  ePosta: null, logoCariKodu: kod,
});
const cari = (no: number, kod: string, ek: Partial<LogoCariSatiri> = {}): LogoCariSatiri => ({
  logoKayitNo: no, kod, ad: `ORN ${kod}`, aktif: true, vergiNo: null, il: null, telefon: null, eslesme: null, alinamaz: null, oneri: oneri(kod, 'tedarikci'), ...ek,
});
const YENI = cari(1, '120.ORN.01');
const ESLESEN = cari(2, '120.ORN.02', { eslesme: { firmaId: 9, kod: 'ORN-MUS-09', ad: 'ORN Var', neden: 'cari-kodu', baglanabilir: false, surum: 1 } });
const ALINAMAZ = cari(3, '120.ORN.03', { alinamaz: 'Kod sığmıyor.' });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function sunucu(islemler: string[], arama: LogoCariAramaCevabi, benzerFirmalar: BenzerFirma[] = []) {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, s?: RequestInit) => {
    const yol = adres.replace('/api', '');
    yollar.push(`${s?.method ?? 'GET'} ${yol}`);
    if (yol === '/oturum') return json(200, { kullanici: { id: 3, ad: 'ORN', islemler } });
    if (yol.startsWith('/musteri-tedarikci/logo-cari/ara?')) return json(200, arama);
    if (s?.method === 'POST' && yol === '/musteri-tedarikci/logo-cari/al') {
      if (benzerFirmalar.length > 0) return json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Bu adla kayıtlı firma var.', ayrinti: { benzerFirmalar } });
      return json(200, { firma: { id: 41, kod: '120.ORN.01', ad: 'ORN 120.ORN.01', tur: 'ikisi', surum: 1 } });
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  return yollar;
}
function Deneme({ metin, alindi }: { metin: string; alindi: (f: AlinanFirma) => void }) {
  const logo = useFirmaLogoSecimi(metin, { tur: 'musteri', alindiSonra: alindi });
  return (
    <div>
      <p>{logo.ileti ?? 'ileti yok'}</p>
      <ul>{logo.secenekler.map((s) => <li key={s.logoKayitNo}><button type="button" onClick={() => { logo.al(s); }}>{`Al ${s.kod}`}</button></li>)}</ul>
      {logo.pencere}
    </div>
  );
}
function ciz(metin: string, alindi: (f: AlinanFirma) => void = () => undefined) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><Deneme metin={metin} alindi={alindi} /></BildirimSaglayici></QueryClientProvider>);
}
beforeAll(() => { firmaLogoParcalariniKur(FIRMA_LOGO_PARCALARI); });
afterAll(() => { firmaLogoParcalariniKur(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4515 D4 firma aramasının Logo parçası', () => {
  it('yalnız CORE\'da olmayan ve alınabilen cari gelir; Al formu Logo bilgileriyle açar, kayıtla firma döner', async () => {
    const yollar = sunucu(['musteri-tedarikci.yaz'], { durum: 'tamam', ileti: null, cariler: [YENI, ESLESEN, ALINAMAZ] });
    const alindi = vi.fn();
    ciz('ORN', alindi);
    fireEvent.click(await screen.findByRole('button', { name: 'Al 120.ORN.01' }));
    expect(screen.queryByRole('button', { name: 'Al 120.ORN.02' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Al 120.ORN.03' })).toBeNull();
    expect(((await screen.findByLabelText(/^Kod/)) as HTMLInputElement).value).toBe('120.ORN.01');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(alindi).toHaveBeenCalledWith({ id: 41, kod: '120.ORN.01', ad: 'ORN 120.ORN.01' }));
    expect(yollar).toContain('POST /musteri-tedarikci/logo-cari/al');
  });

  it('4935 MUS-1: aynı adlı kart varsa yalnız aramaya uyan ve aktif olan seçilebilir; seçilince yeni kart açılmaz', async () => {
    const yollar = sunucu(['musteri-tedarikci.yaz'], { durum: 'tamam', ileti: null, cariler: [YENI] }, [
      { id: 7, kod: 'M-7', ad: 'ORN A', tur: 'musteri', vergiNo: null, il: null, aktif: true },
      { id: 8, kod: 'M-8', ad: 'ORN B', tur: 'tedarikci', vergiNo: null, il: null, aktif: true },
      { id: 9, kod: 'M-9', ad: 'ORN C', tur: 'musteri', vergiNo: null, il: null, aktif: false },
    ]);
    const alindi = vi.fn();
    ciz('ORN', alindi);
    fireEvent.click(await screen.findByRole('button', { name: 'Al 120.ORN.01' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydet' }));
    const secilebilen = await screen.findAllByRole('button', { name: /: Bunu seç$/ });
    expect(secilebilen.map((d) => d.getAttribute('aria-label'))).toEqual(['ORN A: Bunu seç']);
    fireEvent.click(secilebilen[0]!);
    await waitFor(() => expect(alindi).toHaveBeenCalledWith({ id: 7, kod: 'M-7', ad: 'ORN A' }));
    expect(yollar.filter((y) => y.startsWith('POST'))).toHaveLength(1);
  });

  it('firma yazamayan kişide Logo aranmaz, ileti yazılır', async () => {
    const yollar = sunucu(['siparisler.yaz'], { durum: 'tamam', ileti: null, cariler: [YENI] });
    ciz('ORN');
    expect(await screen.findByText(YETKI_ILETISI)).toBeTruthy();
    expect(yollar.some((y) => y.includes('logo-cari'))).toBe(false);
  });

  it('Logo bağlı değilse liste boş; ayar adı söyleyen sunucu iletisi yerine kişiye ne yapacağı yazılır', async () => {
    sunucu(['musteri-tedarikci.yaz'], { durum: 'ortam-degiskeni-yok', ileti: 'ORN ayar adı', cariler: [] });
    ciz('ORN');
    expect(await screen.findByText(LOGO_KAPALI_ILETISI)).toBeTruthy();
    expect(screen.queryByText('ORN ayar adı')).toBeNull();
  });

  it("üç harften kısa aramada Logo'ya gidilmez", async () => {
    const yollar = sunucu(['musteri-tedarikci.yaz'], { durum: 'tamam', ileti: null, cariler: [YENI] });
    ciz('OR');
    await waitFor(() => expect(yollar).toContain('GET /oturum'));
    expect(yollar.some((y) => y.includes('logo-cari'))).toBe(false);
  });

  it('aramanın türüne uymayan Logo türü "ikisi" olur; uyan ve ikisi aynen kalır', () => {
    expect([oneriTuru('tedarikci', 'musteri'), oneriTuru('musteri', 'musteri'), oneriTuru('ikisi', 'tedarikci'), oneriTuru('musteri', 'tedarikci')])
      .toEqual(['ikisi', 'musteri', 'ikisi', 'ikisi']);
  });
});
