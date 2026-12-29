import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogoCariAramaCevabi, LogoCariSatiri } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { BildirimSaglayici, firmaLogoParcalariniKur } from '../../ortak/arayuz/index.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { FIRMA_LOGO_PARCALARI } from '../musteri-tedarikci/disari.ts';
import { MusteriArama } from './MusteriArama.tsx';
import type { SecilenFirma } from './FirmaSecici.tsx';

// 4515 D5 (madde 6): teklif ve sipariş formunun müşteri araması Logo'ya da bakar; CORE'da olmayan cari "Logo · Al" satırıdır, seçilince
// firma formu Logo bilgileriyle açılır, kayıtla müşteri seçili döner. Cariler ve firmalar uydurmadır (ORN-).
const oneri = (kod: string): LogoCariSatiri['oneri'] => ({
  kod, ad: `ORN ${kod}`, tur: 'musteri', ulkeKodu: 'TR', vergiNo: null, vergiDairesi: null, adres: null, ilce: null, il: null, postaKodu: null, telefon: null,
  ePosta: null, logoCariKodu: kod,
});
const cari = (no: number, kod: string, ek: Partial<LogoCariSatiri> = {}): LogoCariSatiri => ({
  logoKayitNo: no, kod, ad: `ORN Logo ${kod}`, aktif: true, vergiNo: null, il: null, telefon: null, eslesme: null, alinamaz: null, oneri: oneri(kod), ...ek,
});
const YENI = cari(1, '120.ORN.01');
const ESLESEN = cari(2, '120.ORN.02', { eslesme: { firmaId: 9, kod: 'ORN-MUS-09', ad: 'ORN Var', neden: 'cari-kodu', baglanabilir: false, surum: 1 } });
const CORE_FIRMA = { id: 9, kod: 'ORN-MUS-09', ad: 'ORN Var', tur: 'musteri', aktif: true };

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function sunucu(o: { firmalar: unknown[]; logo: LogoCariAramaCevabi }) {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, s?: RequestInit) => {
    const yol = adres.replace('/api', '');
    yollar.push(`${s?.method ?? 'GET'} ${yol}`);
    if (yol.startsWith('/musteri-tedarikci/firmalar/secim')) return json(200, { firmalar: o.firmalar });
    if (yol.startsWith('/musteri-tedarikci/logo-cari/ara?')) return json(200, o.logo);
    if (s?.method === 'POST' && yol === '/musteri-tedarikci/logo-cari/al') {
      return json(200, { firma: { id: 41, kod: '120.ORN.01', ad: 'ORN Logo 120.ORN.01', tur: 'musteri', surum: 1 } });
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  return yollar;
}

function Deneme({ secildi, logodanAl }: { secildi: (f: SecilenFirma | null) => void; logodanAl: boolean }) {
  const [deger, degerYaz] = useState<SecilenFirma | null>(null);
  return <MusteriArama deger={deger} logodanAl={logodanAl} degistir={(f) => { degerYaz(f); secildi(f); }} />;
}
function ciz(islemler: string[], secildi: (f: SecilenFirma | null) => void = () => undefined, logodanAl = true) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 3, ad: 'ORN Kişi', islemler });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><Deneme secildi={secildi} logodanAl={logodanAl} /></BildirimSaglayici></QueryClientProvider>);
}
const yaz = (metin: string) => {
  const kutu = screen.getByRole('combobox', { name: /Müşteri/ });
  fireEvent.focus(kutu);
  fireEvent.change(kutu, { target: { value: metin } });
};

beforeAll(() => { firmaLogoParcalariniKur(FIRMA_LOGO_PARCALARI); });
afterAll(() => { firmaLogoParcalariniKur(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4515 D5 müşteri araması Logo + Al', () => {
  it('CORE sonucunun altında yalnız CORE\'da olmayan Logo carisi "Logo · Al" ile gelir; Al formu açar, kayıtla müşteri seçili döner', async () => {
    const yollar = sunucu({ firmalar: [CORE_FIRMA], logo: { durum: 'tamam', ileti: null, cariler: [YENI, ESLESEN] } });
    const secildi = vi.fn();
    ciz(['siparisler.yaz', 'musteri-tedarikci.yaz'], secildi);
    yaz('ORN');
    const secenekler = await screen.findAllByRole('option');
    await waitFor(() => { expect(screen.getAllByRole('option').map((s) => s.textContent)).toEqual(['ORN-MUS-09ORN VarMüşteri', '120.ORN.01ORN Logo 120.ORN.01Logo · Al']); });
    expect(secenekler.length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('option', { name: /120\.ORN\.01/ }));
    expect(yollar.some((y) => y.startsWith('POST'))).toBe(false);
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(await within(pencere).findByRole('button', { name: /Kaydet/ }));
    await waitFor(() => { expect(secildi).toHaveBeenLastCalledWith({ id: 41, ad: '120.ORN.01 · ORN Logo 120.ORN.01' }); });
    expect(yollar).toContain('POST /musteri-tedarikci/logo-cari/al');
    expect((screen.getByRole('combobox', { name: /Müşteri/ }) as HTMLInputElement).value).toBe('120.ORN.01 · ORN Logo 120.ORN.01');
  });

  it('Al penceresi vazgeçilince form değişmez, müşteri seçilmez', async () => {
    const yollar = sunucu({ firmalar: [], logo: { durum: 'tamam', ileti: null, cariler: [YENI] } });
    const secildi = vi.fn();
    ciz(['siparisler.yaz', 'musteri-tedarikci.yaz'], secildi);
    yaz('ORN');
    fireEvent.click(await screen.findByRole('option', { name: /120\.ORN\.01/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: /Vazgeç/ }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(secildi).not.toHaveBeenCalledWith(expect.objectContaining({ id: 41 }));
    expect(yollar.some((y) => y.startsWith('POST'))).toBe(false);
  });

  it('boş sonuçta "Logo\'da da yok"; Logo kapalıysa CORE araması sürer ve kişiye ne yapacağı yazılır', async () => {
    sunucu({ firmalar: [], logo: { durum: 'tamam', ileti: null, cariler: [] } });
    ciz(['siparisler.yaz', 'musteri-tedarikci.yaz']);
    yaz('ORN-YOK');
    expect(await screen.findByText('Eşleşen müşteri yok; Logo\'da da yok.')).toBeTruthy();
    cleanup();
    sunucu({ firmalar: [CORE_FIRMA], logo: { durum: 'kapali', ileti: 'ORN ayar adı', cariler: [] } });
    ciz(['siparisler.yaz', 'musteri-tedarikci.yaz']);
    yaz('ORN');
    expect(await screen.findByText('Logo\'da arama kapalı; yöneticiye bildirin.')).toBeTruthy();
    expect(screen.getByRole('option', { name: /ORN-MUS-09/ })).toBeTruthy();
  });

  it('firma yazamayan kişide Logo aranmaz; CORE sonucu ve yetki iletisi görünür', async () => {
    const yollar = sunucu({ firmalar: [CORE_FIRMA], logo: { durum: 'tamam', ileti: null, cariler: [YENI] } });
    ciz(['siparisler.yaz']);
    yaz('ORN');
    expect(await screen.findByRole('option', { name: /ORN-MUS-09/ })).toBeTruthy();
    expect(await screen.findByText(/müşteri ve tedarikçi kartı yazma yetkisi gerekir/)).toBeTruthy();
    expect(yollar.some((y) => y.includes('logo-cari'))).toBe(false);
  });

  it('liste süzgecindeki arama (logodanAl yok) Logo\'ya gitmez', async () => {
    const yollar = sunucu({ firmalar: [CORE_FIRMA], logo: { durum: 'tamam', ileti: null, cariler: [YENI] } });
    ciz(['siparisler.yaz', 'musteri-tedarikci.yaz'], () => undefined, false);
    yaz('ORN');
    expect(await screen.findByRole('option', { name: /ORN-MUS-09/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /120\.ORN\.01/ })).toBeNull();
    expect(yollar.some((y) => y.includes('logo-cari'))).toBe(false);
  });

  it('5502: Logo\'dan açılan firma formunun Kaydet\'i arkadaki formu göndermez', async () => {
    sunucu({ firmalar: [], logo: { durum: 'tamam', ileti: null, cariler: [YENI] } });
    const dis = vi.fn((e: { preventDefault: () => void }) => { e.preventDefault(); });
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    istemci.setQueryData(anahtarlar.oturum, { id: 3, ad: 'ORN', islemler: ['siparisler.yaz', 'musteri-tedarikci.yaz'] });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><form onSubmit={dis}><Deneme secildi={() => undefined} logodanAl /></form></BildirimSaglayici></QueryClientProvider>);
    yaz('ORN');
    fireEvent.click(await screen.findByRole('option', { name: /120\.ORN\.01/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(await within(pencere).findByRole('button', { name: /Kaydet/ }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(dis.mock.calls.length).toBe(0);
  });
});
