import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { herIstegiDusur } from '../../../ortak/arayuz/dusen-istek-test-ortak.ts';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';

// 5178: sunucudan gelmeyen sayı 0 yazılmaz. Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum });
const TALEP: Talebim = {
  id: '00000000-0000-4000-8000-000000000001', no: 'ORN-ST-1', baslik: 'ORN talep', durum: 'taslak', ihtiyacTarihi: null, olusturma: '2026-10-09T08:00:00Z',
  uretimEmriNo: null, kaynak: 'elle', kalemler: [{ ad: 'ORN rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }],
};
const ON = { kaynak: 'plan', malzeme: { no: 7, kod: 'ORN-7', ad: 'ORN rulman' }, miktar: 6, birim: 'adet', gerekenTarih: null, emirler: [], stokBilinmiyor: false, hesap: { eksik: 6, siparis: 0, talep: 0, yoksayilan: 0 } };
const HEPSI = ['satin-alma.oku', 'satin-alma.talep-ac', 'satin-alma.on-talep'];
const OKUYAN = ['satin-alma.oku'];
function sunucu(yol: string): Response {
  if (yol.startsWith('/satin-alma-taleplerim?')) return json({ talepler: [TALEP], toplam: 1 });
  if (yol === '/satin-alma-on-talepleri') return json({ onTalepler: [ON], yoksayilanlar: [] });
  if (yol === '/logo/ayna/satin-alma-talebi/bekleyenler') return json({ belgeler: [], senkronOncesi: 0, eksikler: [] });
  return json({ kod: 'YOK', mesaj: 'ORN' }, 404);
}
function ciz(islemler: readonly string[]) {
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 5, ad: 'Deneme Kişi', islemler });
  render(<MemoryRouter><QueryClientProvider client={q}><BildirimSaglayici><TaleplerimSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
}
const kur = (ozel: (yol: string) => Response | Promise<Response> | null) => vi.stubGlobal('fetch', vi.fn(async (a: string) => { const yol = a.replace('/api', ''); return ozel(yol) ?? sunucu(yol); }));
const cipler = (ad: string) => within(screen.getByRole('group', { name: ad })).getAllByRole('button').map((b) => b.textContent);

describe('Talepler: gelmeyen kaynağın sayısı (5178)', () => {
  it('talep listesine yetkisi olmayan okuyana (Muhasebe) tek cümleyle "yetkiniz yok" denir; boş tablo, süzgeç ve "talep yok" cümlesi çizilmez (5191)', async () => {
    kur((yol) => (yol.startsWith('/satin-alma-taleplerim?') ? json({ kod: 'YETKI', mesaj: 'Bu işlem için yetkiniz yok.' }, 403) : null));
    ciz(OKUYAN);
    expect((await screen.findByRole('alert')).textContent).toBe('Görme yetkiniz yok: Talepler.');
    expect(screen.queryByRole('group', { name: 'Durum' })).toBeNull();
    expect(screen.queryByText(/talep yok|gösterilemiyor/)).toBeNull();
  });

  it('talepler düşüp ön talep gelince liste ön taleple çizilir ve eksik olduğu yazar (5191)', async () => {
    kur((yol) => (yol.startsWith('/satin-alma-taleplerim?') ? json({ kod: 'SUNUCU', mesaj: 'ORN' }, 500) : null));
    ciz(HEPSI);
    expect((await screen.findByRole('alert')).textContent).toContain('Alınamadı: Talepler. Liste eksiktir.');
    expect(await screen.findByRole('button', { name: 'Ön talep 1' })).toBeTruthy();
    expect(cipler('Kimin')).toEqual(['Herkes', 'Benim']);
    expect(cipler('Durum').filter((x) => x !== 'Ön talep 1').join()).not.toMatch(/\d/);
  });

  it('ön talepler düşünce yalnız ona bağlı sayılar kalkar; talebin kendi durum sayıları durur', async () => {
    kur((yol) => (yol === '/satin-alma-on-talepleri' ? json({ kod: 'SUNUCU', mesaj: 'ORN' }, 500) : null));
    ciz(HEPSI);
    expect((await screen.findByRole('alert')).textContent).toContain('Alınamadı: Ön talepler.');
    await screen.findByText('ORN-ST-1');
    expect(cipler('Kimin')).toEqual(['Herkes', 'Benim 0']);
    expect(cipler('Durum')).toEqual(['Ön talep', 'Açık', 'Satın almada 1', 'Siparişte 0', 'Geldi 0', 'İptal 0', 'Hepsi']);
  });

  it('istek sürerken de sayı yazılmaz', async () => {
    kur((yol) => (yol.startsWith('/satin-alma-taleplerim?') ? new Promise<Response>(() => undefined) : null));
    ciz(HEPSI);
    await screen.findByRole('button', { name: 'Ön talep 1' });
    expect(cipler('Kimin')).toEqual(['Herkes', 'Benim']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sayfanın okuduğu her istek düştüğünde söylenir', async () => {
    const adresler = await herIstegiDusur({ sunucu, ciz: () => { ciz(HEPSI); }, oturdu: () => { expect(cipler('Kimin')).toEqual(['Herkes 2', 'Benim 0']); },
      haric: /^\/(oturum|logo\/(?!ayna\/satin-alma-talebi\/bekleyenler))/, yasak: /Herkes \d|Bu süzgeçle talep yok/ });
    expect(adresler).toEqual(['/logo/ayna/satin-alma-talebi/bekleyenler', '/satin-alma-on-talepleri', '/satin-alma-taleplerim']);
  });
});
