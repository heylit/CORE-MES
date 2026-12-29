import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { GecisCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { Gecis, sayimSahibi } from './Gecis.tsx';

const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yönetici', islemler: ['sayfa.smartes', 'ayarlar.yaz'] };
const IZLEYICI: Kullanici = { id: 2, ad: 'Deneme İzleyici', islemler: ['sayfa.smartes'] };
const AN = '2026-11-26T10:00:00.000Z';
const bos = { sonHareket: null, sonSayim: null, sonHurda: null, sonDurus: null, bekleyenOnay: 0, kisiBekleyen: 0, hataliHareket: 0 };
const GECIS: GecisCevabi = {
  aktarimAcik: true, smartesMakine: 1, eslenmemisDurus: 0, eslenmemisFire: 1, eslenmemisKullanici: 0, kisiBekleyenHareket: 0,
  bekleyenOnay: { saglam: 1, hurda: 0, duzeltme: 0, hatali: 0 },
  satirlar: [{
    istasyonId: 5, kod: 'ORN-IST-1', ad: 'ORN istasyon', kaynak: 'terminal', elle: true, gecerlilik: null,
    makineler: [
      { id: 7, kod: 'ORN-MAK-T01', ad: 'ORN torna', smartesKodu: 'ORN-SM-T01', secim: 'smartes', secimElle: false, etkin: 'smartes', etkinElle: false, gecerlilik: AN, ...bos,
        sonHareket: { zaman: AN, tur: 'baslat' }, bekleyenOnay: 1 },
      { id: 8, kod: 'ORN-MAK-F01', ad: 'ORN freze', smartesKodu: null, secim: null, secimElle: null, etkin: 'terminal', etkinElle: true, gecerlilik: null, ...bos },
    ],
  }],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Cagri { yol: string; govde: unknown }

function ac(kullanici: Kullanici, gecis: GecisCevabi = GECIS) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const govde = typeof secenek?.body === 'string' ? JSON.parse(secenek.body) as { onizleme?: boolean } : undefined;
    cagrilar.push({ yol, govde });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol === '/smartes/gecis') return json(200, gecis);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici><Gecis /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  return cagrilar;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('SmartES Geçiş (3760)', () => {
  it('4248 K: Geçiş salt okunurdur; kaynak Terminal + Elle gibi birleşik yazılır, değişiklik İstasyonlar bağlantısıyla', async () => {
    const cagrilar = ac(YONETICI);
    expect(await screen.findByText('↳ ORN-MAK-T01')).toBeTruthy();
    expect(screen.getByText('SmartES makine eşlemesi yok')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Değiştir' })).toBeNull();
    expect(screen.getAllByText('Terminal + Elle').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: "Kaynağı İstasyonlar'da değiştir" }).getAttribute('href')).toBe('/istasyonlar');
    expect(cagrilar.some((c) => c.yol === '/smartes/gecis/degistir')).toBe(false);
  });

  it('4219 D1: etkin sayım sahibi aktarım anahtarını hesaba katar', () => {
    expect(sayimSahibi('smartes', true)).toEqual({ kaynak: 'smartes', aktarimKapali: false });
    expect(sayimSahibi('smartes', false)).toEqual({ kaynak: 'terminal', aktarimKapali: true });
    expect(sayimSahibi('terminal', false)).toEqual({ kaynak: 'terminal', aktarimKapali: false });
    expect(sayimSahibi('ikisi', false)).toEqual({ kaynak: 'terminal', aktarimKapali: true });
    expect(sayimSahibi('yok', false)).toEqual({ kaynak: 'yok', aktarimKapali: false });
  });

  it('4219 D1: aktarım açıkken SmartES makinesinin sahibi SmartES; kapalıyken Terminal · aktarım kapalı ve yöneticiye ayar bağlantısı', async () => {
    ac(YONETICI);
    const satir = (await screen.findByText('↳ ORN-MAK-T01')).closest('tr')!;
    expect(within(satir).getAllByText('SmartES')).toHaveLength(2);
    expect(screen.queryByText('aktarım kapalı')).toBeNull();
    expect(screen.queryByRole('link', { name: /Aktarımı aç/ })).toBeNull();
    cleanup();
    ac(YONETICI, { ...GECIS, aktarimAcik: false });
    const kapali = (await screen.findByText('↳ ORN-MAK-T01')).closest('tr')!;
    expect(within(kapali).getByText('SmartES')).toBeTruthy();
    expect(within(kapali).getByText('Terminal')).toBeTruthy();
    expect(within(kapali).getByText('aktarım kapalı')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Aktarımı aç/ }).getAttribute('href')).toBe('/ayarlar?bolum=smartes&konu=smartes-genel');
    cleanup();
    ac(IZLEYICI, { ...GECIS, aktarimAcik: false });
    expect(await screen.findByText('↳ ORN-MAK-T01')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Aktarımı aç/ })).toBeNull();
  });

  it('ayar yazma yetkisi olmayan tabloyu görür, Değiştir görmez', async () => {
    ac(IZLEYICI);
    expect(await screen.findByText('↳ ORN-MAK-T01')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Değiştir' })).toBeNull();
  });
});
