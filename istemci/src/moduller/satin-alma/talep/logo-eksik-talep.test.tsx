import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { LogoAynaListesiCevabi, LogoOtomatikAlmaCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { Talebim, TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';

// 4515 D6a (A, 1 a): Talepler'de Logo durumu ve yenile tek kutu; CORE'a alınamayan Logo talepleri "Logo'da eksik" sekmesinde salt okunur,
// senkrondan önceki (geçmiş) talebi yazan "CORE'a al" ile alır. Sunucu cevapları sahte (ORN-).
const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum });
const talep = (n: number): Talebim => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, no: `ORN-ST-${String(n)}`, baslik: `ORN talep ${String(n)}`, durum: 'taslak',
  ihtiyacTarihi: null, olusturma: '2026-12-12T08:00:00Z', uretimEmriNo: null, kaynak: 'elle',
  kalemler: [{ ad: 'ORN rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }],
});
const satir = (n: number, gecmis: boolean): LogoAynaListesiCevabi['satirlar'][number] => ({
  logoKayitNo: n, logoNo: `ORN-LT-${String(n)}`, tarih: '2026-10-05', cariKodu: null, firmaAdi: null, durum: 'salt',
  nedenler: [gecmis ? 'ORN geçmiş' : 'Malzeme ORN-YOK-1 CORE\'da yok.'], sonDeneme: '2026-12-12T09:00:00Z', net: null, paraBirimi: null, satirlar: [], gecmis,
});
const SERIT: LogoOtomatikAlmaCevabi = {
  durum: 'calisiyor', sonTur: '2026-12-12T09:00:00.000+03:00', acanKisi: 'ORN Kişi', durduNedeni: null, bugunAlinan: 0, alinamayanSayisi: 2,
  alinamayanlar: [satir(990, true), satir(502, false)], sonAlinanlar: [],
};

function ciz(islemler: readonly string[], serit: LogoOtomatikAlmaCevabi = SERIT) {
  const istenen: { yol: string; yontem: string }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (yol: string, s?: RequestInit) => {
    istenen.push({ yol, yontem: s?.method ?? 'GET' });
    if (yol.startsWith('/api/satin-alma-taleplerim?')) return json({ talepler: [talep(1)], toplam: 1 } satisfies TaleplerimCevabi);
    if (yol.startsWith('/api/logo/ayna/liste?tur=satin-alma-talebi')) return json({ satirlar: [satir(990, true), satir(502, false)], toplam: 2, sayfa: 1, sayfaBoyu: 25 });
    if (yol === '/api/logo/ayna?tur=satin-alma-talebi') return json(serit);
    if (yol === '/api/logo/ayna/satin-alma-talebi/990/al') return json({ coreId: 7, coreNo: 'ORN-ST-7' });
    if (yol === '/api/satin-alma-on-talepleri') return json({ onTalepler: [], yoksayilanlar: [] });
    return json({ acik: false });
  }));
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 5, ad: 'ORN Kişi', islemler });
  render(<MemoryRouter initialEntries={['/satin-alma/talepler']}><QueryClientProvider client={q}><BildirimSaglayici><TaleplerimSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  return istenen;
}
const listeOkumasi = (l: readonly { yol: string }[]) => l.filter((i) => i.yol.startsWith('/api/satin-alma-taleplerim?')).length;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4515 D6a Talepler: "Logo\'da eksik" sekmesi', () => {
  it('yazan: sekme toplamı gösterir; geçmiş talepte "CORE\'a al" talebi açar, talep listesi tazelenir', async () => {
    const istenen = ciz(['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.talep-ac']);
    await screen.findByText('ORN-ST-1', {}, { timeout: 5000 });
    fireEvent.click(await screen.findByRole('tab', { name: "Logo'da eksik (2)" }));
    const tablo = await screen.findByRole('table', { name: /CORE'a alınamayan talepler/ });
    expect(await within(tablo).findByText('ORN-LT-502')).toBeTruthy();
    expect(screen.queryByText('ORN-ST-1')).toBeNull();
    expect(within(tablo).getAllByRole('button', { name: "Talebi CORE'a al" })).toHaveLength(1);
    const once = listeOkumasi(istenen);
    fireEvent.click(within(tablo).getByRole('button', { name: "Talebi CORE'a al" }));
    // 4540 (4): önce özet; onaylanınca taslak talep açılır.
    const ozet = await screen.findByRole('dialog', { name: /^CORE'a al: Logo / });
    expect(within(ozet).getByText(/CORE'da taslak talep açılır/)).toBeTruthy();
    expect(istenen.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.click(within(ozet).getByRole('button', { name: 'Talep aç' }));
    expect(await screen.findByText('CORE talep açıldı: ORN-ST-7.')).toBeTruthy();
    expect(istenen.some((i) => i.yontem === 'POST' && i.yol === '/api/logo/ayna/satin-alma-talebi/990/al')).toBe(true);
    await waitFor(() => expect(listeOkumasi(istenen)).toBeGreaterThan(once));
    fireEvent.click(screen.getByRole('tab', { name: 'Talepler' }));
    expect(await screen.findByText('ORN-ST-1')).toBeTruthy();
  });

  it('yalnız okuyan: sekmeyi görür, "CORE\'a al" görmez; senkron kapalıyken sekme yok', async () => {
    ciz(['satin-alma.oku']);
    fireEvent.click(await screen.findByRole('tab', { name: "Logo'da eksik (2)" }, { timeout: 5000 }));
    const tablo = await screen.findByRole('table', { name: /CORE'a alınamayan talepler/ });
    expect(await within(tablo).findByText('ORN-LT-990')).toBeTruthy();
    expect(within(tablo).queryByRole('button', { name: "Talebi CORE'a al" })).toBeNull();
    cleanup();
    ciz(['satin-alma.oku'], { ...SERIT, durum: 'kapali', alinamayanSayisi: 0, alinamayanlar: [] });
    await screen.findByRole('button', { name: /^Logo senkronu/ }, { timeout: 5000 });
    expect(screen.queryByRole('tab', { name: /Logo'da eksik/ })).toBeNull();
  });
});
