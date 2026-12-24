import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { PfmeaYayinCevabi } from '#paylasilan/sozlesme/proses.ts';
import { PfmeaYazdir } from './PfmeaYazdir.tsx';

// Biçim sunucunun cevabından (pfmea.test.ts PF-9); örnek veri uydurmadır.
const yayin = {
  revizyon: 2, pfmeaSurum: 6, yayin: '2026-11-29T10:00:00.000Z', yayinlayan: 'ORN Kalite', malzeme: { no: 7, kod: 'ORN-PRC-1042', ad: 'Gövde flanşı' },
  icerik: {
    bicim: 1,
    pfmea: {
      surum: 6, guncelleme: '2026-11-29T09:00:00.000Z', guncelleyen: 'ORN Proses', kapsam: 'ORN kapsam', baslangic: '2026-12-01', hedefTarih: '2026-12-20',
      ekip: [{ ad: 'ORN Proses', gorev: 'Lider' }], isOgeleri: [{ sira: 1, opNo: 10, tur: 'makine', ad: 'ORN-T01' }],
      islevler: [{ sira: 1, opNo: 10, isOgesiSira: null, metin: 'Çapı işle', balonNo: 1 }],
      satirlar: [{
        sira: 1, zincirNo: 1, opNo: 10, islev: 'Çapı işle', hataTuru: 'Çap büyük', etki: 'Montaj olmaz', siddet: 9, neden: 'Takım aşınması', olasilik: 4, onleme: 'Takım ömrü',
        tespit: 'Ölçüm', tespitPuani: 5, balonNo: 1, nedenIsOgesiSira: 1, gerekce: null, oncelik: 'yuksek', sonraSiddet: 9, sonraOlasilik: 2, sonraTespit: 3, sonraOncelik: 'orta',
        aksiyonlar: [{ tur: 'onleme', metin: 'ORN fikstür', sorumlu: 'ORN Proses', sorumluKisiId: null, gorevId: null, gorevDurumu: null, sonGun: null, durum: 'tamam', tamamlanma: '2026-12-05', kanit: 'ORN rapor' }],
      }, {
        sira: 2, zincirNo: 2, opNo: 10, islev: null, hataTuru: 'Çapak', etki: null, siddet: 9, neden: null, olasilik: 2, onleme: null, tespit: null, tespitPuani: 2, balonNo: null,
        nedenIsOgesiSira: null, gerekce: 'ORN mevcut kontrol yeterli', oncelik: 'yuksek', sonraSiddet: null, sonraOlasilik: null, sonraTespit: null, sonraOncelik: null, aksiyonlar: [],
      }],
    },
    balonlar: [{ no: 1, nominal: 'Ø42 H7', sinif: 'CC', kritik: false }],
    operasyonlar: [{ opNo: 10, ad: 'Torna' }, { opNo: 20, ad: 'Yıkama' }],
    bosOperasyonlar: [{ opNo: 20, ad: 'Yıkama', operasyonId: 2, gerekce: 'ORN yalnız temizlik' }],
  },
} satisfies PfmeaYayinCevabi;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('PFMEA yazdırılabilir revizyon (3923-4)', () => {
  it('donmuş içerik: başlık, yapı, zincir tablosu, aksiyon ve gerekçe; adresteki revizyon istenir', async () => {
    const yollar: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => { yollar.push(adres.replace('/api', '')); return new Response(JSON.stringify(yayin), { status: 200 }); }));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<MemoryRouter initialEntries={['/proses/pfmea/yazdir?malzemeNo=7&revizyon=2']}><QueryClientProvider client={istemci}><PfmeaYazdir /></QueryClientProvider></MemoryRouter>);
    expect(await screen.findByText('PFMEA · ORN-PRC-1042 · Rev 2')).toBeTruthy();
    expect(yollar).toEqual(['/proses/pfmea/yayin?malzemeNo=7&revizyon=2']);
    expect(screen.getByText('Rev 2 (sürüm 6)')).toBeTruthy();
    expect(screen.getByText('Makine: ORN-T01')).toBeTruthy();
    const satirlar = within(screen.getByRole('table')).getAllByRole('row');
    expect(satirlar).toHaveLength(3);
    expect(within(satirlar[1]!).getByText(/ORN fikstür/).textContent).toContain('tamam 05.12.2026');
    expect(within(satirlar[1]!).getByText('9/2/3')).toBeTruthy();
    expect(within(satirlar[1]!).getByText('Orta')).toBeTruthy();
    expect(within(satirlar[2]!).getByText('Aksiyonsuz: ORN mevcut kontrol yeterli')).toBeTruthy();
    expect(screen.getByText('OP 20 Yıkama').closest('li')?.textContent).toContain('ORN yalnız temizlik');
    expect(screen.getByRole('button', { name: 'Yazdır' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'PFMEA sayfası' }).getAttribute('href')).toBe('/proses/pfmea?malzemeNo=7');
  });
  it('adreste revizyon yoksa istek gitmez', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    render(<MemoryRouter initialEntries={['/proses/pfmea/yazdir?malzemeNo=7']}><QueryClientProvider client={new QueryClient()}><PfmeaYazdir /></QueryClientProvider></MemoryRouter>);
    expect(await screen.findByText('Parça ve revizyon adreste verilmedi.')).toBeTruthy();
    expect(f).not.toHaveBeenCalled();
  });
});
