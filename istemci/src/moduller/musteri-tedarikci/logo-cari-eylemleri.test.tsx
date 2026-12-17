import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogoCariSatiri } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { BildirimSaglayici, FirmaLogoCariEylemleri, firmaLogoParcalariniKur } from '../../ortak/arayuz/index.ts';
import { FIRMA_LOGO_PARCALARI } from './disari.ts';
import { CARI_ILETILERI } from './LogoCariEylemleri.tsx';

// 4552: Logo'dan gelen belge satırında cari için "CORE'a al" ve "Eşleştir" (ortak yuva + müşteri-tedarikçi). Cariler uydurmadır (ORN-).
const oneri = (kod: string): LogoCariSatiri['oneri'] => ({
  kod, ad: `ORN ${kod}`, tur: 'tedarikci', ulkeKodu: 'TR', vergiNo: null, vergiDairesi: null, adres: null, ilce: null, il: null, postaKodu: null, telefon: null,
  ePosta: null, logoCariKodu: kod,
});
const cari = (kod: string, ek: Partial<LogoCariSatiri> = {}): LogoCariSatiri => ({
  logoKayitNo: 7, kod, ad: `ORN ${kod}`, aktif: true, vergiNo: null, il: null, telefon: null, eslesme: null, alinamaz: null, oneri: oneri(kod), ...ek,
});
const ESLESME = { firmaId: 9, kod: 'ORN-T-09', ad: 'ORN Tedarikci', neden: 'vergi-no' as const, baglanabilir: true, surum: 3 };

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yontem: string; yol: string; govde: unknown }
function sunucu(islemler: string[], c: LogoCariSatiri | null) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, s?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = s?.method ?? 'GET';
    istekler.push({ yontem, yol, govde: s?.body ? JSON.parse(String(s.body)) as unknown : undefined });
    if (yol === '/oturum') return json(200, { kullanici: { id: 3, ad: 'ORN', islemler } });
    if (yontem === 'GET' && yol.startsWith('/musteri-tedarikci/logo-cari?')) return json(200, { durum: 'tamam', ileti: null, cari: c });
    if (yontem === 'POST' && yol === '/musteri-tedarikci/logo-cari/al') return json(200, { firma: { id: 41, kod: c?.kod, ad: c?.ad, tur: 'tedarikci', surum: 1 } });
    if (yontem === 'POST' && yol === '/musteri-tedarikci/firmalar/9/logo-bagla') return json(200, { firma: { id: 9, kod: c?.kod, ad: 'ORN Tedarikci', tur: 'tedarikci', surum: 4 } });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  return istekler;
}
function ciz(bitti: () => void = () => undefined) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <BildirimSaglayici><FirmaLogoCariEylemleri kod="120.ORN.01" tur="tedarikci" bitti={bitti} /></BildirimSaglayici>
    </QueryClientProvider>,
  );
}
beforeAll(() => { firmaLogoParcalariniKur(FIRMA_LOGO_PARCALARI); });
afterAll(() => { firmaLogoParcalariniKur(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4552 satırda Logo carisi CORE\'a al / Eşleştir', () => {
  it('CORE\'da eşi olmayan cari: CORE\'a al firma formunu Logo bilgileriyle açar, kayıtla bitti çağrılır', async () => {
    const istekler = sunucu(['musteri-tedarikci.yaz'], cari('120.ORN.01'));
    const bitti = vi.fn();
    ciz(bitti);
    fireEvent.click(await screen.findByRole('button', { name: 'Cari 120.ORN.01 CORE\'a al' }));
    expect(((await screen.findByLabelText(/^Kod/)) as HTMLInputElement).value).toBe('120.ORN.01');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(bitti).toHaveBeenCalledWith({ id: 41, kod: '120.ORN.01', ad: 'ORN 120.ORN.01' }));
    expect(istekler.some((i) => i.yontem === 'GET' && i.yol === '/musteri-tedarikci/logo-cari?kod=120.ORN.01')).toBe(true);
  });

  it('CORE\'da eşi olan cari: Eşleştir onayla o firmaya bağlar (sürümle); CORE\'a al eşleştirmeye yönlendirir', async () => {
    const istekler = sunucu(['musteri-tedarikci.yaz'], cari('120.ORN.01', { eslesme: ESLESME }));
    const bitti = vi.fn();
    ciz(bitti);
    fireEvent.click(await screen.findByRole('button', { name: 'Cari 120.ORN.01 CORE\'a al' }));
    expect(await screen.findByText(CARI_ILETILERI.coredaVar('ORN-T-09'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cari 120.ORN.01 eşleştir' }));
    const pencere = await screen.findByRole('dialog', { name: 'Logo carisini eşleştir' });
    expect(within(pencere).getByText(/ORN Tedarikci \(ORN-T-09\) firmasına bağlanır/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Eşleştir' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/musteri-tedarikci/firmalar/9/logo-bagla')?.govde).toEqual({ logoKodu: '120.ORN.01', surum: 3 }));
    await waitFor(() => expect(bitti).toHaveBeenCalledWith({ id: 9, kod: '120.ORN.01', ad: 'ORN Tedarikci' }));
  });

  it('eşi yoksa Eşleştir yalnız iletir; eşi başka cariye bağlıysa bağlamaz', async () => {
    const istekler = sunucu(['musteri-tedarikci.yaz'], cari('120.ORN.01'));
    ciz();
    fireEvent.click(await screen.findByRole('button', { name: 'Cari 120.ORN.01 eşleştir' }));
    expect(await screen.findByText(CARI_ILETILERI.esiYok('120.ORN.01'))).toBeTruthy();
    cleanup();
    sunucu(['musteri-tedarikci.yaz'], cari('120.ORN.01', { eslesme: { ...ESLESME, baglanabilir: false } }));
    ciz();
    fireEvent.click(await screen.findByRole('button', { name: 'Cari 120.ORN.01 eşleştir' }));
    expect(await screen.findByText(CARI_ILETILERI.baglanamaz('ORN-T-09'))).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('firma yazamayan kişide düğme yok', async () => {
    const istekler = sunucu(['satin-alma.oku'], cari('120.ORN.01'));
    ciz();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/oturum')).toBe(true));
    await new Promise((r) => { setTimeout(r, 30); });
    expect(screen.queryByRole('button')).toBeNull();
  });
});
