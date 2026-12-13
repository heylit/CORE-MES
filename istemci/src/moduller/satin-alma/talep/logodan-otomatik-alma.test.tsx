import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { LogoOtomatikAlmaCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { Talebim, TaleplerimCevabi, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';

// 4419 S3 (4434 düğme): Talepler başlığında Logo senkronu düğmesi (satın alma talebi türü) ve "son alınanlar" bağlantısının (?talepNo=) talebi açması. Veri ORN-.
const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
const talep = (n: number): Talebim => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, no: `ORN-ST-${String(n)}`, baslik: `ORN talep ${String(n)}`, durum: 'taslak',
  ihtiyacTarihi: null, olusturma: '2026-12-12T08:00:00Z', uretimEmriNo: null, kaynak: 'elle',
  kalemler: [{ ad: 'ORN rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }],
});
const SERIT: LogoOtomatikAlmaCevabi = {
  durum: 'calisiyor', sonTur: '2026-12-12T09:00:00.000+03:00', acanKisi: 'ORN Kişi', durduNedeni: null, bugunAlinan: 1,
  alinamayanlar: [{
    logoKayitNo: 502, logoNo: 'ORN-LT-2', tarih: '2026-11-28', cariKodu: null, firmaAdi: null, durum: 'salt',
    nedenler: ['Malzeme ORN-YOK-1 CORE\'da yok. Önce Logo geçişinden alın.'], sonDeneme: '2026-12-12T09:00:00.000+03:00', net: null, paraBirimi: null, satirlar: [],
  }],
  sonAlinanlar: [{ logoNo: 'ORN-LT-1', coreId: 41, coreNo: 'ORN-ST-2', zaman: '2026-12-12T09:00:00.000+03:00' }],
};
const SATIN_ALMA = ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.talep-ac'];

const adresler: string[] = [];
function Adres() { adresler.push(useLocation().search); return null; }
function ciz(adres: string, islemler: readonly string[]) {
  const istenen: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (yol: string) => {
    istenen.push(yol);
    if (yol.startsWith('/api/satin-alma-taleplerim?')) return json({ talepler: [talep(1), talep(2)], toplam: 2 } satisfies TaleplerimCevabi);
    if (yol === '/api/logo/ayna?tur=satin-alma-talebi') return json(SERIT);
    if (yol === '/api/satin-alma-on-talepleri') return json({ onTalepler: [], yoksayilanlar: [] });
    if (yol.endsWith('/surec')) return json({ talepId: talep(2).id, satinAlmaGorur: true, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [] } satisfies TalepSureci);
    return json({ acik: false });
  }));
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 5, ad: 'ORN Kişi', islemler });
  render(<MemoryRouter initialEntries={[adres]}><QueryClientProvider client={q}><BildirimSaglayici><TaleplerimSayfasi /><Adres /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  return istenen;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); adresler.length = 0; });

describe('4419 S3 Talepler: Logo senkronu düğmesi', () => {
  it('satın almaya düğme ve penceresi: taslak talep açıldığı, alınamayan nedeni ve son alınana numarayla bağlantı', async () => {
    ciz('/satin-alma/talepler', SATIN_ALMA);
    fireEvent.click(await screen.findByRole('button', { name: /^Logo senkronu:/ }));
    expect(await screen.findByText(/Logo senkronu açık · son tur .* · bugün 1 alındı · 1 salt okunur/)).toBeTruthy();
    expect(screen.getByText(/ORN Kişi adına taslak talep açılır/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ORN-ST-2' }).getAttribute('href')).toBe('/satin-alma/talepler?talepNo=ORN-ST-2');
    expect(screen.getByRole('table', { name: 'Logo\'dan alınamayan talepler' }).textContent).toContain('ORN-YOK-1');
    // Talepte cari ve tutar yok: tedarikçi ve net sütunu çizilmez; ipucu yalnız kartı anar.
    expect(screen.queryByRole('columnheader', { name: 'Tedarikçi' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Net' })).toBeNull();
    expect(screen.getByText(/Eksik giderilince \(kart CORE'a alınınca\)/)).toBeTruthy();
  });

  it('yalnız talep açana düğme çizilmez, ayna sorulmaz', async () => {
    const istenen = ciz('/satin-alma/talepler', ['satin-alma.talep-ac']);
    await screen.findByText('ORN-ST-1', {}, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: /^Logo senkronu/ })).toBeNull();
    expect(istenen.some((y) => y.startsWith('/api/logo/ayna'))).toBe(false);
  });

  it('?talepNo= talepler gelince o talebin adresine çevrilir; bilinmeyen numara adresi değiştirmez', async () => {
    ciz('/satin-alma/talepler?talepNo=ORN-ST-2', SATIN_ALMA);
    // Adres önce ?talep=<id> olur, sayfa talebi açıp adresi temizler (TaleplerimSayfasi ?talep= etkisi).
    await vi.waitFor(() => { expect(adresler).toContain(`?talep=${talep(2).id}`); }, { timeout: 5000 });
    await vi.waitFor(() => { expect(screen.queryByText('ORN-ST-1')).toBeNull(); expect(screen.getAllByText(/ORN-ST-2/).length).toBeGreaterThan(0); }, { timeout: 5000 });
    cleanup();
    adresler.length = 0;
    ciz('/satin-alma/talepler?talepNo=ORN-ST-9', SATIN_ALMA);
    await screen.findByText('ORN-ST-1', {}, { timeout: 5000 });
    expect(adresler.at(-1)).toBe('?talepNo=ORN-ST-9');
  });
});
