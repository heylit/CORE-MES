import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ExcelJS from 'exceljs';
import type { TakimSatiri, TopluGirisCevabi } from '#paylasilan/sozlesme/takimhane.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { damga } from '../../ortak/excel/kurallar.ts';
import { kutuphaneSatirlari } from './kutuphane.ts';
import { TopluGiris } from './Toplu.tsx';

const takim: TakimSatiri = {
  kartKimlik: 1, kod: 'SF-TKM-00001', ad: 'ORN Freze 10', kategori: 'Kütüphane', sinif: 'freze', capMm: null, kesiciSayisi: null, isoKodu: null, malzemeGruplari: [],
  yenidenBilenir: false, izleme: 'adet', rafKodu: null, konumlar: { raf: 6, tezgah: null, kisi: null, bekler: null, bileme: null, ara: null }, toplam: 6, saglam: 6, kullanilabilir: 6, tasinabilir: [], kritikSeviye: null,
  kutuphaneKimligi: 'orn-pf-10', kartDurumu: 'aktif', gozler: [], omurYuzde: null,
};
async function dosya(): Promise<File> {
  const wb = new ExcelJS.Workbook();
  wb.subject = damga({ ad: 'takimhane-acilis' });
  const s = wb.addWorksheet('Açılış ve sayım');
  s.addRow(['Kalem kodu', 'Raf gözü', 'Adet']);
  s.addRow(['SF-TKM-00001', 'ORN-TH-A1-03', 5]);
  const icerik = await wb.xlsx.writeBuffer();
  // jsdom dosyasında arrayBuffer yok.
  return Object.assign(new File([icerik], 'ORN-sayim.xlsx'), { arrayBuffer: async () => icerik });
}
const SATIR = { sira: 2, tur: 'sayim' as const, hata: null };
async function ac(yazilan: Partial<TopluGirisCevabi>, denetim: { hata: string | null } = SATIR) {
  const cevap: TopluGirisCevabi = { satirlar: [{ ...SATIR, ...denetim }], yazildi: false, belgeNo: null, sayim: 0, onayaGiden: 0 };
  vi.stubGlobal('fetch', vi.fn(async (yol: string) =>
    new Response(JSON.stringify(yol.endsWith('/denetle') ? cevap : { ...cevap, yazildi: true, ...yazilan }), { status: 200, headers: { 'content-type': 'application/json' } })));
  render(<QueryClientProvider client={new QueryClient()}><BildirimSaglayici><TopluGiris kalemler={kutuphaneSatirlari([], [takim])} /></BildirimSaglayici></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText(/Excel dosyası/), { target: { files: [await dosya()] } });
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Takımhane toplu giriş (4815)', () => {
  it.each([
    ['onay bekleyen fark varsa sayısı söylenir', { sayim: 3, onayaGiden: 2 }, '3 sayım kaydedildi · 2 fark onay bekliyor'],
    ['onaya giden yoksa onaydan söz edilmez', { belgeNo: 'ORN-BB-1', sayim: 1 }, 'Açılış belgesi ORN-BB-1 · 1 sayım kaydedildi'],
  ])('%s', async (_ad, cevap, metin) => {
    await ac(cevap);
    fireEvent.click(await screen.findByRole('button', { name: 'Yaz' }));
    expect(await screen.findByText(metin)).toBeTruthy();
  });

  it('farkı onay bekleyen göz satırda yazar, dosya yazılmaz', async () => {
    const hata = 'Gözün önceki sayımı onay bekliyor.';
    await ac({}, { hata });
    await waitFor(() => { expect(screen.getAllByText(hata).length).toBeGreaterThan(0); });
    expect((screen.getByRole('button', { name: '1 engel giderilince yaz' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
