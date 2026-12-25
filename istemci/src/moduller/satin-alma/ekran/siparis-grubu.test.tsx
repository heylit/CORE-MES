import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SiparisLogoOzetiCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { SiparisGrubu, SiparisGrubuLogosu, SiparisLogo } from '#paylasilan/sozlesme/satin-alma.ts';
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
  bekletmeIstegi: null, bekletmeDurumu: null, bekletmeHata: null, logodanAlindi: false } satisfies SiparisLogo;
function siparisli(id: string, no: string, siparisId: number, firma: string, ek: { para?: Quote['currency']; proje?: number | null; grup?: { id: string; no: string; logo?: SiparisGrubuLogosu | null }; logo?: SiparisLogo } = {}): PurchaseRequest {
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
  id: '00000000-0000-4000-8000-0000000000g1', no: 'ORN-GR-1', firmaId: 1, tedarikciAdi: 'ORN Tedarikçi A', paraBirimi: 'TRY', projeId: null, durum: 'acik', logoDurumu: null, logoKayitNo: null, logoHata: null, logoIptalDurumu: null, logoIptalHata: null,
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
    expect(gonder).toHaveBeenCalledWith([12, 11]);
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
    // 4468: ileti kartı uzatmaz; "Durdu" rozetine basınca ileti ve ne yapılacağı ayrı paragrafta.
    expect(kart.textContent).not.toContain('ORN cari yok');
    fireEvent.click(within(kart).getByRole('button', { name: /Durdu\. .*ayrıntı/ }));
    const balon = await screen.findByRole('dialog', { name: 'Grubun Logo durumu' });
    expect([...balon.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['ORN cari yok', expect.stringContaining('Gönderim kendiliğinden yeniden denenir')]);
    fireEvent.keyDown(balon, { key: 'Escape' });
    expect((within(kart).getByRole('button', { name: 'Ayır' }) as HTMLButtonElement).disabled).toBe(false);
    expect(within(kart).queryByText(/^Logo kayıt/)).toBeNull();
  });

  it("4217 D2b-2: Logo'daki grupta Ayır Logo fişinin iptalini söyler; ayırma sürerken pasif; yazma yetkisi yoksa düğme yok", async () => {
    const logoda = { ...grupOzeti, logoDurumu: 'gonderildi' as const, logoKayitNo: '9001' };
    vi.spyOn(backend, 'siparisGrubu').mockResolvedValue(logoda);
    ciz(['satin-alma.yaz']);
    satiriAc();
    let kart = await screen.findByRole('region', { name: 'Sipariş grubu ORN-GR-1' });
    expect(within(kart).getByText("Logo'da")).toBeTruthy();
    // 4468: kayıt no ipucu değil, rozete basınca balonda (dokunmatikte de).
    fireEvent.click(within(kart).getByRole('button', { name: /^Logo'da\. Grubun Logo durumu: ayrıntı/ }));
    expect((await screen.findByRole('dialog', { name: 'Grubun Logo durumu' })).textContent).toContain('Logo kayıt 9001');
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Grubun Logo durumu' }), { key: 'Escape' });
    fireEvent.click(within(kart).getByRole('button', { name: 'Ayır' }));
    expect(within(screen.getByRole('dialog')).getByText(/Logo'daki ORN-GR-1 fişi iptal edilir; iptal tamamlanınca/)).toBeTruthy();
    cleanup();
    vi.spyOn(backend, 'siparisGrubu').mockResolvedValue({ ...logoda, logoIptalDurumu: 'bekliyor' });
    ciz(['satin-alma.yaz']);
    satiriAc();
    kart = await screen.findByRole('region', { name: 'Sipariş grubu ORN-GR-1' });
    const d = within(kart).getByRole('button', { name: 'Ayır' }) as HTMLButtonElement;
    expect(d.disabled).toBe(true);
    expect(d.title).toContain('Ayırma sürüyor');
    expect(within(kart).getByText('Ayrılıyor')).toBeTruthy();
    expect(within(kart).getByText('Logo kayıt 9001'), 'kayıt no dokunmatikte de görünür yazı').toBeTruthy();
    cleanup();
    ciz(['satin-alma.oku']);
    satiriAc();
    await screen.findByRole('region', { name: 'Sipariş grubu ORN-GR-1' });
    expect(screen.queryByRole('button', { name: 'Ayır' })).toBeNull();
  });

  it('4217 D2b-2: Logo fiş iptalini reddettiyse ileti, "Yeniden ayır" ve "Ayırmayı geri al" görünür', async () => {
    vi.spyOn(backend, 'siparisGrubu').mockResolvedValue({ ...grupOzeti, logoDurumu: 'gonderildi', logoKayitNo: '9001', logoIptalDurumu: 'hata', logoIptalHata: 'ORN fiş kapalı' });
    const geriAl = vi.spyOn(backend, 'siparisGrubuAyirmaGeriAl').mockResolvedValue(true);
    ciz(['satin-alma.yaz']);
    satiriAc();
    const kart = await screen.findByRole('region', { name: 'Sipariş grubu ORN-GR-1' });
    expect(within(kart).getByText('İptal reddedildi')).toBeTruthy();
    fireEvent.click(within(kart).getByRole('button', { name: /Fiş iptali hatası\. .*ayrıntı/ }));
    expect((await screen.findByRole('dialog', { name: 'Logo fiş iptali' })).textContent).toContain('ORN fiş kapalı');
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Logo fiş iptali' }), { key: 'Escape' });
    expect((within(kart).getByRole('button', { name: 'Yeniden ayır' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(within(kart).getByRole('button', { name: 'Ayırmayı geri al' }));
    expect(geriAl).toHaveBeenCalledWith(grupOzeti.id);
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

describe('4247 a: gruptaki siparişin Logo hücresi grubun durumunu ve grup fişinin özetini yazar', () => {
  const satir = (no: string) => screen.getAllByText(no).map((e) => e.closest('tr')).find((t) => t?.querySelector('td[data-baslik="Logo"]'))!;
  const hucre = (no: string) => satir(no).querySelector('td[data-baslik="Logo"]')!;
  it("Logo'daki grubun üyesinde \"Logo'da\" rozeti, irsaliye ve \"Grup faturası\"; durmuş grupta \"Durdu\" (ileti grup kartında); grupsuz satır aynı", async () => {
    const bekleyen = { ...gonderilmis, durum: 'bekliyor' as const, kayitNo: null };
    S.requests = Object.fromEntries([
      siparisli('g1', 'ORN-SP-21', 21, 'fa', { grup: { id: grupOzeti.id, no: 'ORN-GR-1', logo: { durum: 'gonderildi', kayitNo: 'ORN-L9', hata: null } }, logo: bekleyen }),
      siparisli('g3', 'ORN-SP-31', 31, 'fa', { grup: { id: 'g3', no: 'ORN-GR-3', logo: { durum: 'hata', kayitNo: null, hata: 'ORN cari yok' } } }),
      siparisli('g4', 'ORN-SP-41', 41, 'fa', { grup: { id: 'g4', no: 'ORN-GR-4', logo: null } }),
      siparisli('e', 'ORN-SP-5', 15, 'fa', { logo: gonderilmis }),
    ].map((r) => [r.id, r]));
    bump();
    const kalem = { siparisSatiriId: 21, kalemAdi: 'ORN-MIL-20', siparisMiktari: '12', birim: 'adet', coreMiktari: '12', logoMiktari: '12', logoBirimi: 'adet', durum: 'ayni' as const, fark: null };
    const cevap: SiparisLogoOzetiCevabi = {
      okuma: { irsaliye: true, fatura: true, sonOkuma: null },
      siparisler: [
        { siparisNo: 'ORN-SP-21', logoda: true, irsaliyeler: [], irsaliyeliKalem: 1, farkliKalem: 0, faturalar: ['ORN-F-G'], iptalFaturalar: [], grupFisi: 'ORN-GR-1', kalemler: [kalem] },
        { siparisNo: 'ORN-SP-5', logoda: true, irsaliyeler: [], irsaliyeliKalem: 1, farkliKalem: 0, faturalar: ['ORN-F-5'], iptalFaturalar: [], grupFisi: null, kalemler: [{ ...kalem, siparisSatiriId: 15 }] },
      ],
    };
    // Logo senkronu düğmesi (4419 S1, 4434) kendi ucunu sorar: kapalı cevabı.
    const kapali = { durum: 'kapali', sonTur: null, acanKisi: null, durduNedeni: null, bugunAlinan: 0, alinamayanlar: [], sonAlinanlar: [] };
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => new Response(JSON.stringify(adres.endsWith('/bekleyenler') ? { belgeler: [], senkronOncesi: 0, eksikler: [] } : adres.startsWith('/api/logo/ayna') ? kapali : cevap), { status: 200, headers: { 'content-type': 'application/json' } })));
    ciz(['satin-alma.oku', 'logo.irsaliye-oku']);
    // 4438: hücrede yalnız durum rozeti; grup, kayıt no ve irsaliye/fatura özeti rozete basınca açılan pencerede.
    const pencere = (no: string) => { fireEvent.click(hucre(no).querySelector('.sa-sp-logo-dugme')!); return screen.getByRole('dialog'); };
    const kapat = () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kapat' })); };
    await vi.waitFor(() => { expect(pencere('ORN-SP-21').querySelector('.sa-sp-logo-ozet')).not.toBeNull(); });
    expect(hucre('ORN-SP-21').querySelector('.tc-rozet')?.textContent).toBe("Logo'da");
    expect(hucre('ORN-SP-21').querySelector('.sa-sp-logo-ozet')).toBeNull();
    expect(screen.getByRole('dialog').textContent).toContain('ORN-GR-1 grubuyla');
    expect(screen.getByRole('dialog').textContent).toContain('ORN-L9');
    expect(screen.getByRole('dialog').querySelector('.sa-sp-logo-ozet')?.textContent).toBe('İrsaliye 1/1 kalemGrup faturası ORN-F-G');
    kapat();
    expect(hucre('ORN-SP-31').querySelector('.tc-rozet')?.textContent).toBe('Durdu');
    expect(hucre('ORN-SP-31').textContent).not.toContain('ORN cari yok');
    expect(hucre('ORN-SP-41').textContent).toBe('—Girilmemiş');
    expect(pencere('ORN-SP-5').querySelector('.sa-sp-logo-ozet')?.textContent).toBe('İrsaliye 1/1 kalemFatura ORN-F-5');
    kapat();
    vi.unstubAllGlobals();
  });
});


describe("4419: Logo'dan alınan siparişin liste rozeti", () => {
  it("Logo'dan alınan sipariş \"Kaynak\" sütununda işaretli, Logo sütununda kaydı; CORE'un gönderdiği sipariş CORE kaynaklı; süzgeç ayırır, basılı çip yeniden basınca kalkar (5050)", () => {
    const alinan = siparisli('f', 'ORN-SP-6', 16, 'fa', { logo: { ...gonderilmis, kayitNo: 'ORN-L6', logodanAlindi: true } });
    S.requests = { ...S.requests, [alinan.id]: alinan };
    bump();
    ciz(['satin-alma.oku']);
    const satir = (no: string) => (screen.getAllByText(no)[0]!.closest('[role="row"]') ?? screen.getAllByText(no)[0]!.closest('tr')) as HTMLElement;
    const kaynak = (no: string) => satir(no).querySelector('td[data-sutun="kaynak"]')?.textContent;
    expect([kaynak('ORN-SP-6'), kaynak('ORN-SP-5')]).toEqual(["Logo'dan", 'CORE']);
    expect(satir('ORN-SP-6').querySelector('td[data-sutun="no"]')?.nextElementSibling?.getAttribute('data-sutun')).toBe('kaynak');
    // 4438: Logo kaydı rozete basınca açılan pencerede.
    fireEvent.click(satir('ORN-SP-6').querySelector('.sa-sp-logo-dugme')!);
    expect(screen.getByRole('dialog').textContent).toContain('ORN-L6');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kapat' }));
    const cip = (ad: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Kaynak' })).getByRole('button', { name: ad }));
    cip("Logo'dan gelen");
    expect([screen.queryAllByText('ORN-SP-6').length > 0, screen.queryAllByText('ORN-SP-5').length > 0]).toEqual([true, false]);
    cip("CORE'da açılan");
    expect([screen.queryAllByText('ORN-SP-6').length > 0, screen.queryAllByText('ORN-SP-5').length > 0]).toEqual([false, true]);
    cip("CORE'da açılan");
    expect([screen.queryAllByText('ORN-SP-6').length > 0, screen.queryAllByText('ORN-SP-5').length > 0]).toEqual([true, true]);
  });
});
