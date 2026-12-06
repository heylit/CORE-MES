import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SiparisGrubu, SiparisLogo } from '#paylasilan/sozlesme/satin-alma.ts';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { tabloTercihleriniSifirla } from '../../../ortak/veri/tablo-tercihi.ts';
import '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest, Quote } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, V, backend, bump } from '../merkez/store.ts';
import * as docs from '../merkez/docs.ts';
import { bildirimYoluKur } from '../merkez/ui.ts';
import { Siparisler } from './Siparisler.tsx';

// 4217-2 D3: siparişte çoklu seçim, "Grupla (n)", grup etiketi ve grup kartında "Ayır". Koşulların kararı sunucudadır; ekran aynasıdır.
const teklif = (id: string, supplierId: string, kalem: string, currency: Quote['currency'] = 'TRY'): Quote => ({
  id, supplierId, supplierName: '', date: '2026-11-20', validUntil: '', currency, fxRate: currency === 'TRY' ? null : 30, prices: { [kalem]: 10 }, discountPct: 0, shipping: 0, otherCost: 0,
  deliveryTerm: '', deliveryIncluded: true, leadDays: 10, payDays: 30, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
});
const gonderilmis = { durum: 'gonderildi', kayitNo: 'ORN-L1', hata: null, iptalDurumu: null, iptalHata: null, guncellemeDurumu: null, guncellemeHata: null, kapatmaDurumu: null, kapatmaHata: null,
  bekletmeIstegi: null, bekletmeDurumu: null, bekletmeHata: null } satisfies SiparisLogo;
function siparisli(id: string, no: string, siparisId: number, firma: string, ek: { para?: Quote['currency']; proje?: number | null; grup?: { id: string; no: string }; logo?: SiparisLogo } = {}): PurchaseRequest {
  return {
    id, no: `ST-${id}`, title: `ORN talep ${id}`, department: '', requester: '', priority: 'normal', needDate: '2026-12-15', notes: '', status: 'ordered', projeId: ek.proje ?? null,
    items: [{ id: `${id}-k1`, materialId: null, name: 'ORN-MIL-20', spec: '', qty: 12, unit: 'adet' }],
    rfqs: [], quotes: [teklif(`q${id}`, firma, `${id}-k1`, ek.para)], log: [], createdAt: Date.now(),
    award: {
      mode: 'single', quoteId: `q${id}`, reason: '', by: '', decidedAt: '2026-11-20', orderNo: no, orderDate: '2026-11-21', expectedDate: '2026-12-20',
      lines: [{ id: siparisId, itemId: `${id}-k1`, quoteId: `q${id}`, qty: 12, unit: 'adet', received: null }],
      siparisId, grup: ek.grup ?? null, ...(ek.logo ? { logo: ek.logo } : {}),
    },
  } as unknown as PurchaseRequest;
}
const grupOzeti: SiparisGrubu = {
  id: '00000000-0000-4000-8000-0000000000g1', no: 'ORN-GR-1', firmaId: 1, tedarikciAdi: 'ORN Tedarikçi A', paraBirimi: 'TRY', projeId: null, durum: 'acik', logoDurumu: null, logoKayitNo: null, logoHata: null,
  olusturanKisiId: 1, olusturanAdi: 'ORN Kişi', olusturma: '2026-12-05T10:00:00.000+03:00',
  uyeler: [{ siparisId: 21, talepId: 'g1', talepNo: 'ST-g1', no: 'ORN-SP-21', siparisNo: '' }, { siparisId: 22, talepId: 'g2', talepNo: 'ST-g2', no: 'ORN-SP-22', siparisNo: '' }],
  hareketler: [{ id: '00000000-0000-4000-8000-0000000000h1', zaman: '2026-12-05T10:00:00.000+03:00', kisiId: 1, kisiAdi: 'ORN Kişi', metin: 'Siparişler gruplandı: ORN-SP-21, ORN-SP-22' }],
};
function ciz(islemler: string[]) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  return render(<QueryClientProvider client={istemci}><MemoryRouter><Siparisler /></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => {
  document.body.innerHTML = '<main id="main"></main>';
  S.requests = Object.fromEntries([
    siparisli('a', 'ORN-SP-1', 11, 'fa'), siparisli('b', 'ORN-SP-2', 12, 'fa'), siparisli('c', 'ORN-SP-3', 13, 'fb'),
    siparisli('d', 'ORN-SP-4', 14, 'fa', { para: 'USD' }), siparisli('e', 'ORN-SP-5', 15, 'fa', { logo: gonderilmis }),
    siparisli('g1', 'ORN-SP-21', 21, 'fa', { grup: { id: grupOzeti.id, no: 'ORN-GR-1' } }), siparisli('g2', 'ORN-SP-22', 22, 'fa', { grup: { id: grupOzeti.id, no: 'ORN-GR-1' } }),
  ].map((r) => [r.id, r]));
  S.materials = {};
  S.suppliers = { fa: { id: 'fa', name: 'ORN Tedarikçi A' } as never, fb: { id: 'fb', name: 'ORN Tedarikçi B' } as never };
  S.settings = { ...DEFAULT_SETTINGS };
  V.status = 'all'; V.view = 'list'; V.sort = ''; V.dir = 1; V.prio = ''; V.dept = ''; V.q = '';
  bump();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); bildirimYoluKur(null); tabloTercihleriniSifirla(); localStorage.clear(); });

const sec = (no: string) => fireEvent.click(screen.getByRole('checkbox', { name: `Seç: ${no}` }));
const toplu = () => screen.getByRole('toolbar', { name: 'Siparişler: toplu işlem' });
const grupla = () => within(toplu()).getByRole('button', { name: 'Grupla' }) as HTMLButtonElement;

describe('4217-2: siparişte Grupla (ortak Tablo toplu seçimi)', () => {
  it('yazma yetkisi yoksa seçim kutusu ve Grupla düğmesi yok; grup etiketi okuyana da görünür', () => {
    ciz(['satin-alma.oku']);
    expect(screen.queryAllByRole('checkbox', { name: /^Seç: / })).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Grupla/ })).toBeNull();
    expect(screen.getAllByText('ORN-GR-1').length).toBeGreaterThan(0);
  });

  it('iki sipariş seçilince ortak çubuk "2 seçili" der; Grupla seçilen siparişlerin kimliğiyle çağrılır, başarıda seçim temizlenir ve Logo notu söylenir', async () => {
    const gonder = vi.spyOn(backend, 'siparisGrubuBirlestir').mockResolvedValue({ id: 'x', no: 'ORN-GR-9' });
    const bildir = vi.fn();
    bildirimYoluKur({ bildir } as never);
    ciz(['satin-alma.yaz']);
    expect(screen.queryByRole('toolbar', { name: 'Siparişler: toplu işlem' })).toBeNull();
    sec('ORN-SP-1'); sec('ORN-SP-2');
    expect(within(toplu()).getByText('2 seçili')).toBeTruthy();
    fireEvent.click(grupla());
    expect(gonder).toHaveBeenCalledWith([11, 12]);
    await vi.waitFor(() => expect(screen.queryByRole('toolbar', { name: 'Siparişler: toplu işlem' })).toBeNull());
    expect((screen.getByRole('checkbox', { name: 'Seç: ORN-SP-1' }) as HTMLInputElement).checked).toBe(false);
    expect(bildir).toHaveBeenLastCalledWith('bilgi', expect.stringContaining("Logo'ya tek başına gitmez"));
  });

  it('seçim kutusuna basmak sipariş satırını açmaz', () => {
    ciz(['satin-alma.yaz']);
    sec('ORN-SP-1');
    expect(V.page).not.toBe('request');
    expect(toplu()).toBeTruthy();
  });

  it('tek sipariş, farklı tedarikçi, farklı para birimi, Logo\'ya gitmiş ve gruptaki siparişte düğme basılabilir kalır; neden bildirim olur, istek gitmez', () => {
    const gonder = vi.spyOn(backend, 'siparisGrubuBirlestir').mockResolvedValue(null);
    const bildir = vi.fn();
    bildirimYoluKur({ bildir } as never);
    ciz(['satin-alma.yaz']);
    sec('ORN-SP-1');
    expect(grupla().disabled).toBe(false);
    fireEvent.click(grupla());
    expect(bildir).toHaveBeenLastCalledWith('bilgi', 'En az iki sipariş seçin.');
    sec('ORN-SP-3');
    fireEvent.click(grupla());
    expect(bildir).toHaveBeenLastCalledWith('bilgi', 'Siparişler aynı tedarikçinin olmalı.');
    sec('ORN-SP-3'); sec('ORN-SP-4');
    fireEvent.click(grupla());
    expect(bildir).toHaveBeenLastCalledWith('bilgi', 'Siparişler aynı para biriminde olmalı.');
    sec('ORN-SP-4'); sec('ORN-SP-5');
    fireEvent.click(grupla());
    expect(bildir).toHaveBeenLastCalledWith('bilgi', expect.stringContaining("Logo'ya gönderilmiş"));
    sec('ORN-SP-5'); sec('ORN-SP-21');
    fireEvent.click(grupla());
    expect(bildir).toHaveBeenLastCalledWith('bilgi', expect.stringContaining('zaten ORN-GR-1 grubunda'));
    expect(gonder).not.toHaveBeenCalled();
  });

  it('sunucu reddederse seçim durur (yeniden denenebilir)', async () => {
    const gonder = vi.spyOn(backend, 'siparisGrubuBirlestir').mockResolvedValue(null);
    ciz(['satin-alma.yaz']);
    sec('ORN-SP-1'); sec('ORN-SP-2');
    fireEvent.click(grupla());
    await vi.waitFor(() => expect(gonder).toHaveBeenCalled());
    await vi.waitFor(() => expect(grupla().disabled).toBe(false));
    expect(within(toplu()).getByText('2 seçili')).toBeTruthy();
  });
});

describe('4217-2: grup kartı ve Ayır', () => {
  const satiriAc = () => fireEvent.click(screen.getByRole('button', { name: /^Aç: .*ORN-SP-21/ }));
  const ac = async () => {
    vi.spyOn(backend, 'siparisGrubu').mockResolvedValue(grupOzeti);
    satiriAc();
    return screen.findByRole('region', { name: 'Sipariş grubu ORN-GR-1' });
  };

  it('grup satırı açılınca grubun siparişleri ve geçmişi görünür; Ayır onaydan sonra grup kimliğiyle çağrılır, vazgeçilirse gitmez', async () => {
    const ayir = vi.spyOn(backend, 'siparisGrubuAyir').mockResolvedValue(true);
    ciz(['satin-alma.yaz']);
    const kart = await ac();
    expect(within(kart).getByText('ORN-SP-21')).toBeTruthy();
    expect(within(kart).getByText('ORN-SP-22')).toBeTruthy();
    expect(within(kart).getByText(/Siparişler gruplandı/)).toBeTruthy();
    expect(within(kart).getByText(/Logo'ya tek başına gitmez; grup kendi numarasıyla tek fiş olarak gider/)).toBeTruthy();
    fireEvent.click(within(kart).getByRole('button', { name: 'Ayır' }));
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(ayir).not.toHaveBeenCalled();
    fireEvent.click(within(kart).getByRole('button', { name: 'Ayır' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Ayır' }));
    expect(ayir).toHaveBeenCalledWith(grupOzeti.id);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('4217 D2b-1 sürüm 2: durmuş grupta ileti ve ne yapılacağı yazar; Ayır etkin (iz kararı sunucuda); kayıt no yok', async () => {
    vi.spyOn(backend, 'siparisGrubu').mockResolvedValue({ ...grupOzeti, logoDurumu: 'hata', logoHata: 'ORN cari yok' });
    ciz(['satin-alma.yaz']);
    satiriAc();
    const kart = await screen.findByRole('region', { name: 'Sipariş grubu ORN-GR-1' });
    expect(within(kart).getByRole('status').textContent).toContain('Logo: ORN cari yok Gönderim kendiliğinden yeniden denenir');
    expect((within(kart).getByRole('button', { name: 'Ayır' }) as HTMLButtonElement).disabled).toBe(false);
    expect(within(kart).queryByText(/^Logo kayıt/)).toBeNull();
  });

  it("Logo'ya gönderilmiş grupta Ayır pasif ve nedeni söyler; yazma yetkisi yoksa düğme yok", async () => {
    vi.spyOn(backend, 'siparisGrubu').mockResolvedValue({ ...grupOzeti, logoDurumu: 'gonderildi', logoKayitNo: '9001' });
    ciz(['satin-alma.yaz']);
    satiriAc();
    const kart = await screen.findByRole('region', { name: 'Sipariş grubu ORN-GR-1' });
    const d = within(kart).getByRole('button', { name: 'Ayır' }) as HTMLButtonElement;
    expect(d.disabled).toBe(true);
    expect(d.title).toBe("Logo'ya gönderilmiş grup ayrılamaz.");
    expect(within(kart).getByText("Logo'da")).toBeTruthy();
    expect(within(kart).getByText('Logo kayıt 9001'), 'kayıt no dokunmatikte de görünür yazı').toBeTruthy();
    cleanup();
    ciz(['satin-alma.oku']);
    satiriAc();
    await screen.findByRole('region', { name: 'Sipariş grubu ORN-GR-1' });
    expect(screen.queryByRole('button', { name: 'Ayır' })).toBeNull();
  });

  it('4217 D3: yazan grup metnini kopyalar ve yazdırır (iki üye, grup toplamı); okuyan düğmeleri görmez', async () => {
    const pano = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: pano }, configurable: true });
    const yazdir = vi.spyOn(docs, 'printDoc').mockImplementation(() => undefined);
    ciz(['satin-alma.yaz']);
    const kart = await ac();
    fireEvent.click(within(kart).getByRole('button', { name: 'Grup sipariş metnini kopyala' }));
    await vi.waitFor(() => expect(pano).toHaveBeenCalledTimes(1));
    const metin = String(pano.mock.calls[0]?.[0]);
    expect(metin.split('\n')[0]).toBe('Konu: Sipariş grubu ORN-GR-1 (2 sipariş)');
    expect(metin).toContain('Sipariş ORN-SP-21 (talep ST-g1)');
    expect(metin).toContain('Sipariş ORN-SP-22 (talep ST-g2)');
    expect(metin).toMatch(/Grup toplamı: .*240/);
    fireEvent.click(within(kart).getByRole('button', { name: 'Yazdır / PDF' }));
    expect(yazdir).toHaveBeenCalledTimes(1);
    const belge = String(yazdir.mock.calls[0]?.[0]);
    expect(belge).toContain('<pre class="sa-sg-belge">');
    expect(belge).toContain('Konu: Sipariş grubu ORN-GR-1 (2 sipariş)');
    expect(belge).toContain('Grup toplamı');
    cleanup();
    ciz(['satin-alma.oku']);
    satiriAc();
    await screen.findByRole('region', { name: 'Sipariş grubu ORN-GR-1' });
    expect(screen.queryByRole('button', { name: 'Grup sipariş metnini kopyala' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yazdır / PDF' })).toBeNull();
  });
});
