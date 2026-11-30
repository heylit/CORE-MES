import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BelgeSatiri, ParcaRevizyonlariCevabi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ParcaRevizyonlari } from './ParcaRevizyonlari.tsx';

// Sentetik veri (ORN-); biçim sözleşmenin cevap tipidir.
const satir = (o: Partial<BelgeSatiri> & Pick<BelgeSatiri, 'anahtar' | 'ad'>): BelgeSatiri => ({
  tur: 'cizim', kaynakModul: 'Belge Merkezi', bagli: true, kilitli: null, yururlukte: null, bekleyenler: [], durum: 'kilitsiz', ...o,
});
const kilitsiz: ParcaRevizyonlariCevabi = {
  malzeme: { malzemeId: 5, kod: 'ORN-1042', ad: 'Deneme mil' }, kilit: null, gecmis: [], ilkKilitYapilabilir: true,
  satirlar: [
    satir({ anahtar: 'cizim', ad: 'Teknik resim', yururlukte: 'C', bekleyenler: ['D taslak'] }),
    satir({ anahtar: 'rota', tur: 'rota', ad: 'Rota ve reçete', kaynakModul: 'Rota', yururlukte: 'Rev B' }),
    satir({ anahtar: 'pfmea', tur: 'pfmea', ad: 'PFMEA', kaynakModul: 'Proses', bagli: false, durum: 'bagli_degil' }),
  ],
};
const kilitli: ParcaRevizyonlariCevabi = {
  ...kilitsiz, ilkKilitYapilabilir: false,
  kilit: { sira: 2, kaynak: 'ecn', emirId: 36, degisiklikNo: 'ECO-0036', zaman: '2026-11-21T08:00:00.000Z' },
  satirlar: [
    satir({ anahtar: 'cizim', ad: 'Teknik resim', kilitli: 'C', yururlukte: 'C', durum: 'uyumlu' }),
    satir({ anahtar: 'nc-programi:7', tur: 'nc-programi', ad: 'NC OP10 ORN_P10.H', kaynakModul: 'Proses', kilitli: 's4', yururlukte: 's5', durum: 'sapma' }),
    satir({ anahtar: 'pfmea', tur: 'pfmea', ad: 'PFMEA', kaynakModul: 'Proses', bagli: false, durum: 'bagli_degil' }),
  ],
  gecmis: [
    { sira: 2, kaynak: 'ecn', emirId: 36, degisiklikNo: 'ECO-0036', zaman: '2026-11-21T08:00:00.000Z',
      ogeler: [{ anahtar: 'cizim', etiket: 'C' }, { anahtar: 'nc-programi:7', etiket: 's4' }] },
    { sira: 1, kaynak: 'ilk_kilit', emirId: null, degisiklikNo: null, zaman: '2026-10-12T08:00:00.000Z',
      ogeler: [{ anahtar: 'cizim', etiket: 'B' }, { anahtar: 'nc-programi:7', etiket: 's4' }] },
  ],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(cevaplar: Record<string, () => Response>) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
    const yol = `${init?.method ?? 'GET'} ${adres.replace('/api', '')}`;
    istekler.push(yol);
    return cevaplar[yol]?.() ?? json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

function cizdir(talepAc?: () => void) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <MemoryRouter><ParcaRevizyonlari malzemeId={5} talepAc={talepAc} /></MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Parça revizyonları (3998)', () => {
  it('kilitsiz parça: yetkili kişi onayla kilitler; pencere kilide girecek revizyonları sayar; bağlı olmayan tür yazılır', async () => {
    let cevap = kilitsiz;
    const istekler = sunucuKur({
      'GET /degisiklik-yonetimi/parca-revizyonlari/5': () => json(200, cevap),
      'POST /degisiklik-yonetimi/parca-revizyonlari/5/ilk-kilit': () => { cevap = { ...kilitli, gecmis: [], kilit: { ...kilitli.kilit!, sira: 1, kaynak: 'ilk_kilit', emirId: null, degisiklikNo: null } }; return json(200, cevap); },
      'GET /oturum': () => json(200, { kullanici: { id: 1, ad: 'Deneme', islemler: ['degisiklik-yonetimi.konfigurasyon-kilitle'] } }),
    });
    cizdir();
    const tablo = await screen.findByRole('table', { name: 'Belgeler ve revizyonları' });
    expect(within(tablo).queryByText('PFMEA')).toBeNull();
    expect(screen.getByText('Bağlı değil:').parentElement?.textContent).toBe('Bağlı değil: PFMEA');
    expect(within(tablo).getByText('D taslak')).toBeTruthy();
    expect(screen.getByText('Kilitli değil')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Konfigürasyonu kilitle' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText('Rota ve reçete')).toBeTruthy();
    expect(within(pencere).queryByText('PFMEA')).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kilitle' }));
    expect(await screen.findByText('K1 kilitli')).toBeTruthy();
    expect(istekler).toContain('POST /degisiklik-yonetimi/parca-revizyonlari/5/ilk-kilit');
  });

  it('kilitlenebilir parçada kilit işlemi olmayan kişi düğmeyi görmez', async () => {
    sunucuKur({
      'GET /degisiklik-yonetimi/parca-revizyonlari/5': () => json(200, kilitsiz),
      'GET /oturum': () => json(200, { kullanici: { id: 2, ad: 'Okur', islemler: ['degisiklik-yonetimi.talep-ac'] } }),
    });
    cizdir();
    expect(await screen.findByText('Kilitli değil')).toBeTruthy();
    await screen.findByRole('table', { name: 'Belgeler ve revizyonları' });
    await new Promise((r) => { setTimeout(r, 20); });
    expect(screen.queryByRole('button', { name: 'Konfigürasyonu kilitle' })).toBeNull();
  });

  it('kilitli parça: sapma sayılır ve talep açtırır; yetkisiz kişide kilit düğmesi yok; geçmiş matrisi değişeni işaretler', async () => {
    sunucuKur({
      'GET /degisiklik-yonetimi/parca-revizyonlari/5': () => json(200, kilitli),
      'GET /oturum': () => json(200, { kullanici: { id: 2, ad: 'Okur', islemler: [] } }),
    });
    const talepAc = vi.fn();
    cizdir(talepAc);
    expect(await screen.findByText('K2 kilitli')).toBeTruthy();
    expect(screen.getByText('1 sapma')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ECO-0036' }).getAttribute('href')).toBe('/degisiklik-yonetimi/degisiklikler/emirler/36');
    expect(screen.queryByRole('button', { name: 'Konfigürasyonu kilitle' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sapma için talep aç' }));
    expect(talepAc).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('tab', { name: /Geçmiş/ }));
    const matris = await screen.findByRole('table');
    const nc = within(matris).getByRole('row', { name: /NC OP10/ });
    expect(within(nc).getAllByRole('cell').map((c) => [c.textContent, c.getAttribute('data-degisti')])).toEqual([['s4', null], ['s4', null], ['s5', 'sapma']]);
    const resim = within(matris).getByRole('row', { name: /Teknik resim/ });
    expect(within(resim).getAllByRole('cell').map((c) => c.getAttribute('data-degisti'))).toEqual([null, 'eco', null]);
    expect(within(matris).queryByRole('row', { name: /PFMEA/ })).toBeNull();
  });
});
