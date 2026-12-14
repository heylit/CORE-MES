import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import '../../../ortak/arayuz/index.ts';
import type { Material, PurchaseRequest, Supplier } from '../merkez/tipler.ts';
import { ONAYLI } from '../merkez/onayli.ts';
import { ORNEK_LISTE } from '../tedarikciler/ornek.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { FIRMA_KARTLARI, S, V, bump } from '../merkez/store.ts';
import * as ui from '../merkez/ui.ts';
import { addDays, todayStr } from '../merkez/util.ts';
import { tekliflerSecimi } from '../merkez/teklif-listesi.ts';
import { Teklifler } from './Teklifler.tsx';
import { YeniRfqPenceresi } from './YeniRfqPenceresi.tsx';

// 4418 D8: Teklifler'de Yeni RFQ penceresi (ayrı sayfa yok); kayıt tedarikçileri ekler, teklif istemez (4450).
const yetki = vi.hoisted(() => ({ yazar: true }));
vi.mock('../../../ortak/veri/yetki.ts', () => ({ useYetki: () => ({ var: (islem: string) => islem !== 'satin-alma.yaz' || yetki.yazar }) }));

const talep = (ek: Partial<PurchaseRequest>): PurchaseRequest => ({
  id: 't', no: 'ST-ORN', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'draft',
  items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 1, unit: 'adet' }],
  rfqs: [], quotes: [], log: [], createdAt: 1, award: null, ...ek,
} as PurchaseRequest);

beforeEach(() => {
  yetki.yazar = true;
  S.requests = {
    a: talep({ id: 'a', no: 'ST-ORN-A', title: 'ORN mil' }),
    b: talep({ id: 'b', no: 'ST-ORN-B', rfqs: [{ supplierId: 'f1', sentAt: todayStr(), dueDate: addDays(todayStr(), 3) }], status: 'rfq' }),
    c: talep({ id: 'c', no: 'ST-ORN-C', items: [] }),
    d: talep({ id: 'd', no: 'ST-ORN-D', status: 'cancelled' }),
  };
  S.suppliers = { f1: { id: 'f1', name: 'ORN Bir', categories: [] } as unknown as Supplier, f2: { id: 'f2', name: 'ORN İki', categories: [] } as unknown as Supplier };
  S.materials = {};
  S.settings = { ...DEFAULT_SETTINGS };
  V.page = 'rfqs'; V.id = null; V.tab = null;
  tekliflerSecimi.durum = 'acik'; tekliflerSecimi.ara = '';
  bump();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
function ciz() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, null);
  return render(<QueryClientProvider client={istemci}><MemoryRouter><Teklifler /></MemoryRouter></QueryClientProvider>);
}
const gonder = (p: HTMLElement) => { fireEvent.click(within(p).getByRole('button', { name: 'Tedarikçileri ekle' })); };

describe('Yeni RFQ (4418 D8)', () => {
  it('yalnız teklif istenmemiş, kalemli taslak talep seçilir; boş gönderimde talep ve tedarikçi hatası, kayıt yok', async () => {
    const kaydet = vi.spyOn(ui, 'tedarikcileriEkle');
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'Yeni RFQ' }));
    const p = await screen.findByRole('dialog', { name: 'Yeni RFQ' });
    const secim = within(p).getByRole('combobox', { name: /Talep/ }) as HTMLSelectElement;
    expect([...secim.options].map((o) => o.value)).toEqual(['', 'a']);
    expect(within(p).getByText('Önce talebi seçin.')).toBeTruthy();
    gonder(p);
    await vi.waitFor(() => { expect(within(p).getByText('Talep seçin.')).toBeTruthy(); });
    expect(within(p).getByText('En az bir tedarikçi seçin.')).toBeTruthy();
    expect(kaydet).not.toHaveBeenCalled();
  });

  it('talep, tedarikçi ve son gün seçilince istek kaydedilir ve talebin teklif toplama sayfası açılır; geçmiş son gün kabul edilmez', async () => {
    const kaydet = vi.spyOn(ui, 'tedarikcileriEkle').mockImplementation(() => undefined);
    const git = vi.spyOn(ui, 'go').mockImplementation(() => undefined);
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'Yeni RFQ' }));
    const p = await screen.findByRole('dialog', { name: 'Yeni RFQ' });
    fireEvent.change(within(p).getByRole('combobox', { name: /Talep/ }), { target: { value: 'a' } });
    const kutular = within(p).getAllByRole('checkbox');
    expect(kutular.map((k) => k.parentElement?.textContent)).toEqual(['ORN Bir', 'ORN İki']);
    fireEvent.click(within(p).getByRole('checkbox', { name: 'ORN İki' }));
    const son = within(p).getByLabelText(/Son cevap tarihi/);
    fireEvent.change(son, { target: { value: addDays(todayStr(), -1) } });
    gonder(p);
    await vi.waitFor(() => { expect(within(p).getByText('Son cevap tarihi bugünden önce olamaz.')).toBeTruthy(); });
    expect(kaydet).not.toHaveBeenCalled();
    fireEvent.change(son, { target: { value: addDays(todayStr(), 5) } });
    gonder(p);
    await vi.waitFor(() => { expect(kaydet).toHaveBeenCalledTimes(1); });
    expect(kaydet).toHaveBeenCalledWith(S.requests['a'], ['f2'], addDays(todayStr(), 5));
    await vi.waitFor(() => { expect(git).toHaveBeenCalledWith('request', 'a', 'quotes'); });
  });

  it('4450 (T10): kayıt tedarikçileri ekler, teklif istemez: taslak talep rfq olur, gönderim tarihi boş, son gün yazılır', () => {
    const r = S.requests['a']!;
    ui.tedarikcileriEkle(r, ['f1', 'f2'], addDays(todayStr(), 4));
    const n = S.requests['a']!;
    expect(n.status).toBe('rfq');
    expect(n.rfqs).toEqual([
      { supplierId: 'f1', sentAt: null, dueDate: addDays(todayStr(), 4) },
      { supplierId: 'f2', sentAt: null, dueDate: addDays(todayStr(), 4) },
    ]);
    expect(n.log.at(-1)?.t).toContain('2 tedarikçi eklendi: ORN Bir, ORN İki');
  });

  it('4450 (T14): sorulmuş firmayı yeniden eklemek gönderim tarihini değiştirmez, yalnız son günü günceller', () => {
    S.requests['a'] = { ...S.requests['a']!, status: 'rfq', rfqs: [{ supplierId: 'f1', sentAt: '2026-11-02', dueDate: '2026-11-05' }] };
    ui.tedarikcileriEkle(S.requests['a'], ['f1'], addDays(todayStr(), 4));
    expect(S.requests['a']!.rfqs).toEqual([{ supplierId: 'f1', sentAt: '2026-11-02', dueDate: addDays(todayStr(), 4) }]);
  });

  it('yazmayana Yeni RFQ düğmesi yok', () => {
    yetki.yazar = false;
    ciz();
    expect(screen.queryByRole('button', { name: 'Yeni RFQ' })).toBeNull();
  });
});

// 4442 T16: teklif tablosunun "Tedarikçi ekle"si aynı pencereyi talebe bağlı açar.
describe('Tedarikçi ekle (4442)', () => {
  it('talep seçimi yok; önerilen firma üstte, eklenmiş firma listede yok; kayıt tedarikçi ekler, sayfa değişmez', async () => {
    S.requests['b'] = talep({ id: 'b', no: 'ST-ORN-B', rfqNo: 'RFQ-ORN-B', status: 'rfq', items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 1, unit: 'adet', category: 'ORN-KAT' }] as PurchaseRequest['items'],
      rfqs: [{ supplierId: 'f1', sentAt: todayStr(), dueDate: addDays(todayStr(), 3) }] });
    S.suppliers['f3'] = { id: 'f3', name: 'ORN Üç', categories: ['ORN-KAT'] } as unknown as Supplier;
    const kaydet = vi.spyOn(ui, 'tedarikcileriEkle').mockImplementation(() => undefined);
    const git = vi.spyOn(ui, 'go').mockImplementation(() => undefined);
    const kapat = vi.fn();
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    istemci.setQueryData(anahtarlar.oturum, null);
    render(<QueryClientProvider client={istemci}><MemoryRouter><YeniRfqPenceresi acik kapat={kapat} talep={S.requests['b']} /></MemoryRouter></QueryClientProvider>);
    const p = await screen.findByRole('dialog', { name: 'Tedarikçi ekle · RFQ-ORN-B' });
    expect(within(p).queryByRole('combobox', { name: /Talep/ })).toBeNull();
    expect(within(p).getAllByRole('checkbox').map((k) => k.parentElement?.textContent)).toEqual(['ORN Üç', 'ORN İki']);
    expect(within(p).getByText('Önerilen')).toBeTruthy();
    expect((within(p).getByLabelText(/Son cevap tarihi/) as HTMLInputElement).value).toBe(addDays(todayStr(), 3));
    fireEvent.click(within(p).getByRole('checkbox', { name: 'ORN Üç' }));
    gonder(p);
    await vi.waitFor(() => { expect(kaydet).toHaveBeenCalledWith(S.requests['b'], ['f3'], addDays(todayStr(), 3)); });
    await vi.waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(git).not.toHaveBeenCalled();
  });
});

// 4466 D4 T21: kalemin kategorisini kartında beyan eden firma "Firma kartlarından" grubunda üstte, nedeni etikette; seçim engellenmez.
describe('Firma kartı kategorisi (4466)', () => {
  it('beyanlı kart grubun üstünde ve nedenli; önerilen tedarikçide de neden; beyanlı kart seçilip eklenir', async () => {
    ONAYLI.veri = ORNEK_LISTE;
    try {
      S.materials = { m10: { id: 'm10', code: 'ORN-M10', name: 'ORN ısıl işlem', category: '', unit: 'adet', malzemeNo: 10 } as Material };
      S.requests['b'] = talep({ id: 'b', no: 'ST-ORN-B', rfqNo: 'RFQ-ORN-B', status: 'rfq', items: [{ id: 'k1', materialId: 'm10', name: 'ORN ısıl işlem', spec: '', qty: 1, unit: 'adet' }] as PurchaseRequest['items'],
        rfqs: [{ supplierId: 'f1', sentAt: todayStr(), dueDate: addDays(todayStr(), 3) }] });
      S.suppliers['f2'] = { id: 'f2', name: 'ORN İki', categories: [], kartKategorileri: ['hizmet|isil'] } as unknown as Supplier;
      FIRMA_KARTLARI.splice(0, FIRMA_KARTLARI.length, { id: '20', ad: 'ORN Akdeniz' }, { id: '21', ad: 'ORN Zirve', kartKategorileri: ['hizmet|isil'] });
      const kaydet = vi.spyOn(ui, 'tedarikcileriEkle').mockImplementation(() => undefined);
      const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      istemci.setQueryData(anahtarlar.oturum, null);
      render(<QueryClientProvider client={istemci}><MemoryRouter><YeniRfqPenceresi acik kapat={vi.fn()} talep={S.requests['b']} /></MemoryRouter></QueryClientProvider>);
      const p = await screen.findByRole('dialog', { name: 'Tedarikçi ekle · RFQ-ORN-B' });
      expect(within(p).getAllByRole('checkbox').map((k) => k.parentElement?.textContent))
        .toEqual(['ORN İki · Firma kartı: Isıl işlem', 'ORN Zirve · Firma kartı: Isıl işlem', 'ORN Akdeniz']);
      expect(within(p).getByText('Önerilen')).toBeTruthy();
      fireEvent.click(within(p).getByRole('checkbox', { name: 'ORN Zirve · Firma kartı: Isıl işlem' }));
      gonder(p);
      await vi.waitFor(() => { expect(kaydet).toHaveBeenCalledWith(S.requests['b'], ['21'], addDays(todayStr(), 3)); });
    } finally {
      ONAYLI.veri = null;
      FIRMA_KARTLARI.splice(0, FIRMA_KARTLARI.length);
    }
  });
});
