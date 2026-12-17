import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogoAynaListesiCevabi, LogoOtomatikAlmaCevabi } from '#paylasilan/sozlesme/logo.ts';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { tabloTercihleriniSifirla } from '../../../ortak/veri/tablo-tercihi.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, V, bump } from '../merkez/store.ts';
import { Siparisler } from './Siparisler.tsx';
import type * as UiModulu from '../merkez/ui.ts';

// 4419 S1 (4434 düğme): Siparişler başlığında Logo senkronu düğmesi (satın alma türü) ve "son alınanlar" bağlantısının (?siparis=) talebi açması. Veri ORN-.
const gidilen = vi.hoisted(() => [] as unknown[][]);
vi.mock('../merkez/ui.ts', async (asil) => ({ ...(await asil<typeof UiModulu>()), go: (...a: unknown[]) => { gidilen.push(a); } }));

function siparisli(id: string, no: string, siparisId: number): PurchaseRequest {
  return {
    id, no: `ST-${id}`, title: `ORN talep ${id}`, department: '', requester: '', priority: 'normal', needDate: '2026-12-15', notes: '', status: 'ordered', projeId: null,
    items: [{ id: `${id}-k1`, materialId: null, name: 'ORN-MIL-20', spec: '', qty: 12, unit: 'adet' }],
    rfqs: [], log: [], createdAt: Date.now(),
    quotes: [{ id: `q${id}`, supplierId: 'fa', supplierName: '', date: '2026-11-20', validUntil: '', currency: 'TRY', fxRate: null, prices: { [`${id}-k1`]: 10 }, discountPct: 0,
      shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true, leadDays: 10, payDays: 30, advancePct: 0, warrantyMonths: null, compliant: true, note: '' }],
    award: {
      mode: 'single', quoteId: `q${id}`, reason: '', by: '', decidedAt: '2026-11-20', orderNo: no, orderDate: '2026-11-21', expectedDate: '2026-12-20',
      lines: [{ id: siparisId, itemId: `${id}-k1`, quoteId: `q${id}`, qty: 12, unit: 'adet', received: null }], siparisId, grup: null,
    },
  } as unknown as PurchaseRequest;
}
const serit: LogoOtomatikAlmaCevabi = {
  durum: 'calisiyor', sonTur: '2026-12-12T09:00:00.000+03:00', acanKisi: 'ORN Kişi', durduNedeni: null, bugunAlinan: 1,
  alinamayanlar: [{
    logoKayitNo: 405, logoNo: 'ORN-SA-5', tarih: '2026-11-28', cariKodu: 'ORN-T-SA', firmaAdi: 'ORN Tedarikçi A', durum: 'salt',
    nedenler: ['ORN-MLZ-001: Logo\'da teslim tarihi yok; Logo\'da satırın teslim tarihini girin.'], sonDeneme: '2026-12-12T09:00:00.000+03:00',
    net: '1200', paraBirimi: 'TRY', satirlar: [],
  }],
  sonAlinanlar: [{ logoNo: 'ORN-SA-1', coreId: 12, coreNo: 'ORN-SP-2', zaman: '2026-12-12T09:00:00.000+03:00' }],
} as LogoOtomatikAlmaCevabi;

// 4540: senkrondan önceki sipariş (geçmiş) "CORE'a al" ile alınır; içeriği okunmuş, kalemleri tabloda.
const GECMIS = {
  ...serit.alinamayanlar[0]!, logoKayitNo: 380, logoNo: 'ORN-SA-G', tarih: '2026-10-20', nedenler: ['Senkron açılmadan önceki tarihli; "CORE\'a al" ile alınır.'],
  satirlar: [{ kod: 'ORN-MLZ-001', ad: 'ORN mil', miktar: '6', birim: 'adet', birimFiyat: '100', tutar: '600', eksik: null }], gecmis: true, icerikVar: true,
};
const liste: LogoAynaListesiCevabi = { satirlar: [...serit.alinamayanlar.map((a) => ({ ...a, gecmis: false })), GECMIS], toplam: 2, sayfa: 1, sayfaBoyu: 25 };

const adresler: string[] = [];
function Adres() { adresler.push(useLocation().search); return null; }
function ciz(adres: string, islemler: readonly string[] = ['satin-alma.oku', 'satin-alma.yaz'], seritli = true) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  if (seritli) istemci.setQueryData(['logo', 'ayna', 'satin-alma-siparisi'], serit);
  return render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><Siparisler /><Adres /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (yol: string) => new Response(JSON.stringify(yol.startsWith('/api/logo/ayna/liste?tur=satin-alma-siparisi') ? liste : yol.startsWith('/api/logo/ayna?tur=satin-alma-siparisi') ? serit : {}), { status: 200 })));
  document.body.innerHTML = '<main id="main"></main>';
  gidilen.length = 0;
  adresler.length = 0;
  S.requests = Object.fromEntries([siparisli('a', 'ORN-SP-1', 11), siparisli('b', 'ORN-SP-2', 12)].map((r) => [r.id, r]));
  S.materials = {};
  S.suppliers = { fa: { id: 'fa', name: 'ORN Tedarikçi A' } as never };
  S.settings = { ...DEFAULT_SETTINGS };
  V.status = 'all'; V.view = 'list'; V.sort = ''; V.dir = 1; V.prio = ''; V.dept = ''; V.q = '';
  bump();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); tabloTercihleriniSifirla(); localStorage.clear(); });

describe('4419 S1 Siparişler: Logo senkronu düğmesi', () => {
  it('düğme penceresi satın alma siparişinin onaysız açıldığını ve son alınana talebi açan bağlantıyı gösterir; alınamayan "Logo\'da eksik" sekmesinde', async () => {
    ciz('/satin-alma/siparisler');
    // 4515 D6b: Logo durumu ve yenile tek kutu; "Logo'da ara" kalktı.
    expect(screen.getByRole('group', { name: 'Logo senkronu ve yenile' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Logo'da ara" })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Logo senkronu:/ }));
    expect(within(screen.getByRole('dialog', { name: 'Logo senkronu' })).getByRole('status').textContent).toContain('Logo senkronu açık');
    expect(screen.getByText(/ORN Kişi adına onaysız sipariş olarak açılır/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ORN-SP-2' }).getAttribute('href')).toBe('/satin-alma/siparisler?siparis=12');
    // Alınamayanlar pencerede dökülmez; "Tabloda göster" listenin "Logo'da eksik" sekmesini açar. Satın alma siparişinde "CORE'a al" yok.
    expect(screen.queryByRole('table', { name: 'Logo\'dan alınamayan siparişler' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tabloda göster (1)' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: "Logo'da eksik (1)" }).getAttribute('aria-selected')).toBe('true'));
    const tablo = await screen.findByRole('table', { name: /CORE'a alınamayan siparişler/ });
    expect(await within(tablo).findByText(/teslim tarihi yok/)).toBeTruthy();
    // Senkron sonrası fişte "CORE'a al" yoktur (kendiliğinden alınır); 4540: geçmiş sipariş "CORE'a al" ile alınır, not bunu söyler.
    const satir = (no: string) => within(tablo).getAllByRole('row').find((r) => r.textContent.includes(no))!;
    expect(within(satir('ORN-SA-5')).queryByRole('button', { name: "Siparişi CORE'a al" })).toBeNull();
    expect(within(satir('ORN-SA-G')).getByRole('button', { name: "Siparişi CORE'a al" })).toBeTruthy();
    expect(screen.getByText(/CORE'a alınamayan siparişler; sayılara/).textContent).toContain("CORE'a al\" ile alınır");
    expect(screen.queryByRole('table', { name: 'Siparişler' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Siparişler' }));
    expect(await screen.findByRole('table', { name: 'Siparişler' })).toBeTruthy();
    expect(gidilen).toEqual([]);
  });
  it('Yenile (tur isteyemeyen okuyucu) Logo satırlarını da yeniden okur', async () => {
    ciz('/satin-alma/siparisler', ['satin-alma.oku']);
    fireEvent.click(screen.getByRole('tab', { name: "Logo'da eksik (1)" }));
    await screen.findByRole('table', { name: /CORE'a alınamayan siparişler/ });
    const okumalar = () => (fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter(([y]) => String(y).startsWith('/api/logo/ayna/liste')).length;
    const once = okumalar();
    fireEvent.click(within(screen.getByRole('group', { name: 'Logo senkronu ve yenile' })).getByRole('button', { name: 'Yenile' }));
    await waitFor(() => expect(okumalar()).toBeGreaterThan(once));
  });
  it('Logo durumunu okuyamayan (satın alma okumaz) sekme ve Logo satırı istemez', () => {
    ciz('/satin-alma/siparisler', ['satin-alma.talep-ac'], false);
    expect(screen.queryByRole('tab', { name: /Logo'da eksik/ })).toBeNull();
    expect((fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.some(([y]) => String(y).startsWith('/api/logo/ayna'))).toBe(false);
  });
  // Açmayı merkez adresten yapar (SatinAlma.tsx merkezAdresi); burada doğrudan go çağrısı ayrıntıyı merkezin adres etkisine kapattırıyordu.
  it('?siparis= adresi o siparişin talebine, Sipariş adımıyla çevrilir; bilinmeyen kimlik adresi değiştirmez', () => {
    ciz('/satin-alma/siparisler?siparis=12');
    expect(adresler.at(-1)).toBe('?talep=b&bolum=order');
    expect(gidilen).toEqual([]);
    cleanup();
    adresler.length = 0;
    ciz('/satin-alma/siparisler?siparis=999');
    expect(adresler.at(-1)).toBe('?siparis=999');
    expect(gidilen).toEqual([]);
  });
});
