import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, V, backend, bump } from '../merkez/store.ts';
import { bildirimYoluKur } from '../merkez/ui.ts';
import { Talepler } from './Talepler.tsx';
import { TalepAyrinti } from './TalepAyrinti.tsx';

// 2414 a: sunucuda var olan birleştirme ve ayırma ekrandan çağrılır; koşullar ekranda aynıdır, red sunucunundur.
function talep(id: string, no: string, ek: Partial<PurchaseRequest> = {}): PurchaseRequest {
  return {
    id, no, title: `ORN talep ${no}`, department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'draft',
    items: [{ id: `${id}-k`, materialId: null, name: 'ORN kalem', spec: '', qty: 1, unit: 'adet' }],
    rfqs: [], quotes: [], log: [], createdAt: 1, award: null, ...ek,
  };
}
function ciz(ic: React.ReactNode, islemler: string[]) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  return render(<QueryClientProvider client={istemci}><MemoryRouter>{ic}</MemoryRouter></QueryClientProvider>);
}
beforeEach(() => {
  document.body.innerHTML = '<main id="main"></main>';
  S.requests = {
    a: talep('a', 'ORN-1'), b: talep('b', 'ORN-2', { status: 'rfq' }), c: talep('c', 'ORN-3', { status: 'ordered' }), d: talep('d', 'ORN-4', { projeId: 9 }),
  };
  S.materials = {}; S.suppliers = {}; S.settings = { ...DEFAULT_SETTINGS };
  V.status = 'all'; V.view = 'list'; V.sort = ''; V.dir = 1; V.prio = ''; V.dept = ''; V.q = ''; V.page = 'requests'; V.id = null; V.tab = null;
  bump();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); bildirimYoluKur(null); });

// Ortak tablonun seçim sütunu: kutunun adı "Seç: <satırın ilk sütunu>"
const sec = (no: string) => fireEvent.click(screen.getByRole('checkbox', { name: `Seç: ${no}` }));
const toplu = () => screen.getByRole('toolbar', { name: 'Talepler: toplu işlem' });
const birlestirDugmesi = () => within(toplu()).getByRole('button', { name: 'Birleştir' });

describe('2414 a: Talepler çoklu seçim ve Birleştir', () => {
  it('yazma yetkisi yoksa seçim kutusu ve Birleşir mi sütunu yoktur', () => {
    ciz(<Talepler />, ['satin-alma.oku']);
    expect(screen.queryAllByRole('checkbox', { name: /^Seç: / })).toHaveLength(0);
    expect(screen.queryByText('Birleşir mi')).toBeNull();
  });

  it('iki talep seçilince ortak çubuk "2 seçili" der; Birleştir uygun gövdeyle çağrılır, başarıda seçim temizlenir', async () => {
    const gonder = vi.spyOn(backend, 'talepleriBirlestir').mockResolvedValue({ id: 'x', no: 'ORN-9' });
    ciz(<Talepler />, ['satin-alma.yaz']);
    expect(screen.queryByRole('toolbar', { name: 'Talepler: toplu işlem' })).toBeNull();
    sec('ORN-1'); sec('ORN-2');
    expect(within(toplu()).getByText('2 seçili')).toBeTruthy();
    fireEvent.click(birlestirDugmesi());
    expect(gonder).toHaveBeenCalledWith(['a', 'b']);
    await vi.waitFor(() => expect(screen.queryByRole('toolbar', { name: 'Talepler: toplu işlem' })).toBeNull());
    expect((screen.getByRole('checkbox', { name: 'Seç: ORN-1' }) as HTMLInputElement).checked).toBe(false);
  });

  it('seçim kutusuna basmak talep ayrıntısını açmaz; seçim çubuğu görünür', () => {
    ciz(<Talepler />, ['satin-alma.yaz']);
    sec('ORN-1');
    expect(V.page).toBe('requests');
    expect(V.id).toBeNull();
    expect(toplu()).toBeTruthy();
  });

  it('tek talepte ve birleşmeyen seçimde düğme basılabilir kalır; neden bildirim olur, istek gitmez', () => {
    const gonder = vi.spyOn(backend, 'talepleriBirlestir').mockResolvedValue(null);
    const bildir = vi.fn();
    bildirimYoluKur({ bildir } as never);
    ciz(<Talepler />, ['satin-alma.yaz']);
    sec('ORN-1');
    expect((birlestirDugmesi() as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(birlestirDugmesi());
    expect(bildir).toHaveBeenLastCalledWith('bilgi', 'En az iki talep seçin.');
    sec('ORN-3');
    fireEvent.click(birlestirDugmesi());
    expect(bildir).toHaveBeenLastCalledWith('bilgi', expect.stringContaining('ORN-3'));
    expect(gonder).not.toHaveBeenCalled();
  });

  it('farklı projedeki talepler birlikte seçilince neden proje', () => {
    const bildir = vi.fn();
    bildirimYoluKur({ bildir } as never);
    ciz(<Talepler />, ['satin-alma.yaz']);
    sec('ORN-1'); sec('ORN-4');
    fireEvent.click(birlestirDugmesi());
    expect(bildir).toHaveBeenLastCalledWith('bilgi', expect.stringContaining('farklı projelere'));
  });

  it('Birleşir mi sütunu her satırda evet ya da hayır ve nedeni görünür yazar', () => {
    ciz(<Talepler />, ['satin-alma.yaz']);
    const satir = (no: string) => within(screen.getByText(`ORN talep ${no}`).closest('tr')!);
    expect(satir('ORN-1').getByText('Evet')).toBeTruthy();
    const hayir = satir('ORN-3').getByText('Hayır: Durumu uygun değil');
    expect(hayir.title).toContain('durumunda değil');
  });

  it('sunucu reddederse seçim durur (yeniden denenebilir)', async () => {
    const gonder = vi.spyOn(backend, 'talepleriBirlestir').mockResolvedValue(null);
    ciz(<Talepler />, ['satin-alma.yaz']);
    sec('ORN-1'); sec('ORN-2');
    fireEvent.click(birlestirDugmesi());
    await vi.waitFor(() => expect(gonder).toHaveBeenCalled());
    await vi.waitFor(() => expect((birlestirDugmesi() as HTMLButtonElement).disabled).toBe(false));
    expect(within(toplu()).getByText('2 seçili')).toBeTruthy();
  });
});

describe('2414 a: birleşik talepte Ayır', () => {
  const birlesik = () => talep('z', 'ORN-ST-0233', { kaynaklar: [{ id: 'a', no: 'ORN-1', kalemIdleri: ['a-k'] }, { id: 'b', no: 'ORN-2', kalemIdleri: ['b-k'] }] });
  const ac = (r: PurchaseRequest, islemler: string[]) => {
    S.requests = { [r.id]: r }; V.page = 'request'; V.id = r.id; V.tab = 'items'; bump();
    return ciz(<TalepAyrinti />, islemler);
  };

  it('Ayır onaydan sonra yalnız birleşik talebin kimliğiyle çağrılır; vazgeçilirse gitmez', async () => {
    const gonder = vi.spyOn(backend, 'talepAyir').mockResolvedValue(true);
    ac(birlesik(), ['satin-alma.yaz']);
    expect(screen.getByText(/Kaynak talepler: ORN-1, ORN-2/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ayır' }));
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(gonder).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ayır' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Ayır' }));
    expect(gonder).toHaveBeenCalledWith('z');
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('teklifi olan birleşik talepte Ayır pasif ve nedeni söyler; yazma yetkisi yoksa düğme yok', () => {
    ac({ ...birlesik(), quotes: [{ id: 'q' } as never] }, ['satin-alma.yaz']);
    const dugme = screen.getByRole('button', { name: 'Ayır' }) as HTMLButtonElement;
    expect(dugme.disabled).toBe(true);
    expect(dugme.title).toBe('Teklifi ya da kararı olan birleşik talep ayrılamaz.');
    cleanup();
    ac(birlesik(), ['satin-alma.oku']);
    expect(screen.getByText(/Kaynak talepler/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ayır' })).toBeNull();
  });

  it('birleşik olmayan talepte Ayır yoktur', () => {
    ac(talep('y', 'ORN-5'), ['satin-alma.yaz']);
    expect(screen.queryByRole('button', { name: 'Ayır' })).toBeNull();
  });
});
