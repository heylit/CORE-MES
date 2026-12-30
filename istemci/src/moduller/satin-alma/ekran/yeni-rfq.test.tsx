import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { api } from '../../../ortak/veri/api.ts';
import { firmaLogoParcalariniKur, type FirmaLogoAlmaOzellikleri, type LogoCariSecenegi } from '../../../ortak/arayuz/index.ts';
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
  tekliflerSecimi.durum = 'acik';
  bump();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
function ciz() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, null);
  return render(<QueryClientProvider client={istemci}><MemoryRouter><Teklifler /></MemoryRouter></QueryClientProvider>);
}
const gonder = (p: HTMLElement) => { fireEvent.click(within(p).getByRole('button', { name: /^Tedarikçileri ekle/ })); };
// Formun özeti de durum bölgesidir.
const ozetNotu = (p: HTMLElement) => p.querySelector('.tc-ozf-sonuc > span')?.textContent ?? null;
const durumYazisi = () => screen.getAllByRole('status').find((x) => x.closest('.tc-ozf-ozet') === null)?.textContent;
// 4508 D3: tedarikçi adıyla aranıp eklenir; liste body altında açılır. Seçenek: [ad, ikinci satır].
const ac = (p: HTMLElement) => { fireEvent.click(within(p).getByRole('button', { name: 'Tedarikçi ara' })); return within(screen.getByRole('listbox', { name: 'Tedarikçi ara' })); };
const secenekleri = (p: HTMLElement) => {
  const l = ac(p).getAllByRole('option').map((o) => [o.querySelector('span')?.textContent ?? '', o.querySelector('small')?.textContent ?? '']);
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Tedarikçi ara ara' }), { key: 'Escape' });
  return l;
};
const tedarikciSec = (p: HTMLElement, ad: string) => { fireEvent.click(ac(p).getByRole('option', { name: new RegExp(`^${ad}`) })); };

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
    expect(ozetNotu(p)).toBe('Gönderilmedi: talep, tedarikçi');
    expect(document.activeElement).toBe(secim);
    expect(kaydet).not.toHaveBeenCalled();
  });

  it('5502: talep seçili, tedarikçi eksikken gönderimde imleç tedarikçi aramasına gider', async () => {
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'Yeni RFQ' }));
    const p = await screen.findByRole('dialog', { name: 'Yeni RFQ' });
    fireEvent.change(within(p).getByRole('combobox', { name: /Talep/ }), { target: { value: 'a' } });
    const arama = await within(p).findByRole('button', { name: /Tedarikçi ara/ });
    gonder(p);
    await vi.waitFor(() => { expect(document.activeElement).toBe(arama); });
    expect(ozetNotu(p)).toBe('Gönderilmedi: tedarikçi');
  });

  it('talep, tedarikçi ve son gün seçilince istek kaydedilir ve talebin teklif toplama sayfası açılır; geçmiş son gün kabul edilmez', async () => {
    const kaydet = vi.spyOn(ui, 'tedarikcileriEkle').mockImplementation(() => undefined);
    const git = vi.spyOn(ui, 'go').mockImplementation(() => undefined);
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'Yeni RFQ' }));
    const p = await screen.findByRole('dialog', { name: 'Yeni RFQ' });
    fireEvent.change(within(p).getByRole('combobox', { name: /Talep/ }), { target: { value: 'a' } });
    expect(secenekleri(p)).toEqual([['ORN Bir', 'Tedarikçi'], ['ORN İki', 'Tedarikçi']]);
    tedarikciSec(p, 'ORN İki');
    const son = within(p).getByLabelText(/Son cevap tarihi/, { selector: 'input' });
    fireEvent.change(son, { target: { value: addDays(todayStr(), -1) } });
    gonder(p);
    await vi.waitFor(() => { expect(within(p).getByText('Son cevap tarihi bugünden önce olamaz.')).toBeTruthy(); });
    expect(kaydet).not.toHaveBeenCalled();
    fireEvent.change(son, { target: { value: addDays(todayStr(), 5) } });
    gonder(p);
    await vi.waitFor(() => { expect(kaydet).toHaveBeenCalledTimes(1); });
    expect(kaydet).toHaveBeenCalledWith(S.requests['a'], ['f2'], addDays(todayStr(), 5), { f2: ['k1'] });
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

  it('5502: hazır gün düğmesi son günü yazar; başka günde kaç gün kaldığı yazar', async () => {
    ciz();
    fireEvent.click(screen.getByRole('button', { name: 'Yeni RFQ' }));
    const p = await screen.findByRole('dialog', { name: 'Yeni RFQ' });
    const son = within(p).getByLabelText(/Son cevap tarihi/, { selector: 'input' }) as HTMLInputElement;
    expect(son.min).toBe(todayStr());
    fireEvent.click(within(p).getByRole('button', { name: '+2 gün' }));
    expect(son.value).toBe(addDays(todayStr(), 2));
    expect(within(p).getByRole('button', { name: '+2 gün' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.change(son, { target: { value: addDays(todayStr(), 9) } });
    expect(within(p).getByText(/^9 gün · /)).toBeTruthy();
    fireEvent.change(son, { target: { value: '' } });
    expect(ozetNotu(p)).toBe('Eksik: talep, son cevap tarihi, tedarikçi');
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
    expect(secenekleri(p)).toEqual([['ORN Üç', 'Önerilen'], ['ORN İki', 'Tedarikçi']]);
    expect((within(p).getByLabelText(/Son cevap tarihi/, { selector: 'input' }) as HTMLInputElement).value).toBe(addDays(todayStr(), 3));
    tedarikciSec(p, 'ORN Üç');
    gonder(p);
    await vi.waitFor(() => { expect(kaydet).toHaveBeenCalledWith(S.requests['b'], ['f3'], addDays(todayStr(), 3), { f3: ['k1'] }); });
    await vi.waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(git).not.toHaveBeenCalled();
  });

  // 5617: önceki seçim pencerede kalırsa ikinci kayıt ilk tedarikçinin son cevap tarihini de değiştirirdi.
  it('kapanan pencere boş açılır: ikinci kayıt yalnız yeni tedarikçiyi yazar; vazgeçilen seçim ve uyarı da kalmaz', async () => {
    S.requests['b'] = talep({ id: 'b', no: 'ST-ORN-B', rfqNo: 'RFQ-ORN-B', status: 'rfq', items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 1, unit: 'adet' }] as PurchaseRequest['items'], rfqs: [] });
    S.suppliers['f3'] = { id: 'f3', name: 'ORN Üç', categories: [] } as unknown as Supplier;
    const kaydet = vi.spyOn(ui, 'tedarikcileriEkle').mockImplementation(() => undefined);
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    istemci.setQueryData(anahtarlar.oturum, null);
    const Sayfa = () => { const [acik, acikYaz] = useState(false); return <><button type="button" onClick={() => { acikYaz(true); }}>Aç</button><YeniRfqPenceresi acik={acik} kapat={() => { acikYaz(false); }} talep={S.requests['b']} /></>; };
    render(<QueryClientProvider client={istemci}><MemoryRouter><Sayfa /></MemoryRouter></QueryClientProvider>);
    const yeniden = async () => { fireEvent.click(screen.getByText('Aç')); return screen.findByRole('dialog', { name: 'Tedarikçi ekle · RFQ-ORN-B' }); };
    const kapandi = () => vi.waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const tarih = (p: HTMLElement) => within(p).getByLabelText(/Son cevap tarihi/, { selector: 'input' }) as HTMLInputElement;
    const bos = (p: HTMLElement) => {
      expect(tarih(p).value).toBe(addDays(todayStr(), 3));
      expect(within(p).queryAllByRole('button', { name: / kaldır$/ })).toEqual([]);
      expect(ozetNotu(p)).not.toContain('Gönderilmedi');
    };

    let p = await yeniden();
    tedarikciSec(p, 'ORN Üç');
    fireEvent.change(tarih(p), { target: { value: addDays(todayStr(), 9) } });
    gonder(p);
    await kapandi();
    expect(kaydet).toHaveBeenLastCalledWith(S.requests['b'], ['f3'], addDays(todayStr(), 9), { f3: ['k1'] });

    p = await yeniden();
    bos(p);
    tedarikciSec(p, 'ORN İki');
    gonder(p);
    await kapandi();
    expect(kaydet).toHaveBeenLastCalledWith(S.requests['b'], ['f2'], addDays(todayStr(), 3), { f2: ['k1'] });
    expect(kaydet).toHaveBeenCalledTimes(2);

    // Eksik gönderimden sonra vazgeçilen pencere de uyarısız açılır.
    p = await yeniden();
    gonder(p);
    await vi.waitFor(() => { expect(ozetNotu(p)).toContain('Gönderilmedi'); });
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await kapandi();
    bos(await yeniden());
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
      expect(secenekleri(p)).toEqual([['ORN İki', 'Önerilen · Firma kartı: Isıl işlem'], ['ORN Zirve', 'Firma kartı: Isıl işlem'], ['ORN Akdeniz', 'Firma kartı']]);
      tedarikciSec(p, 'ORN Zirve');
      gonder(p);
      await vi.waitFor(() => { expect(kaydet).toHaveBeenCalledWith(S.requests['b'], ['21'], addDays(todayStr(), 3), { 21: ['k1'] }); });
    } finally {
      ONAYLI.veri = null;
      FIRMA_KARTLARI.splice(0, FIRMA_KARTLARI.length);
    }
  });
});

// 4508 D3: tedarikçi adıyla aranıp eklenir; her tedarikçiye istenecek kalemler tabloda işaretlenir (varsayılan bütün kalemler).
describe('Kalem bazlı tedarikçi seçimi (4508)', () => {
  const ikiKalem = () => {
    S.requests['b'] = talep({ id: 'b', no: 'ST-ORN-B', rfqNo: 'RFQ-ORN-B', status: 'rfq', rfqs: [],
      items: [{ id: 'k1', materialId: null, name: 'ORN-K1', spec: '', qty: 1, unit: 'adet' }, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 2, unit: 'adet' }] as PurchaseRequest['items'] });
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    istemci.setQueryData(anahtarlar.oturum, null);
    render(<QueryClientProvider client={istemci}><MemoryRouter><YeniRfqPenceresi acik kapat={vi.fn()} talep={S.requests['b']} /></MemoryRouter></QueryClientProvider>);
    return screen.findByRole('dialog', { name: 'Tedarikçi ekle · RFQ-ORN-B' });
  };

  it('arama adla süzer; eklenen tedarikçi listeden düşer ve tabloda bütün kalemleri işaretli gelir', async () => {
    const p = await ikiKalem();
    expect(within(p).getByText('Henüz tedarikçi seçilmedi.')).toBeTruthy();
    const liste = ac(p);
    fireEvent.change(screen.getByRole('combobox', { name: 'Tedarikçi ara ara' }), { target: { value: 'iki' } });
    expect(liste.getAllByRole('option').map((o) => o.querySelector('span')?.textContent)).toEqual(['ORN İki']);
    fireEvent.click(liste.getByRole('option', { name: /^ORN İki/ }));
    const satir = within(within(p).getByRole('table', { name: 'Tedarikçi ve kalemler' })).getByRole('row', { name: /ORN İki/ });
    expect((within(satir).getByRole('checkbox', { name: 'ORN İki: ORN-K1' }) as HTMLInputElement).checked).toBe(true);
    expect((within(satir).getByRole('checkbox', { name: 'ORN İki: ORN-K2' }) as HTMLInputElement).checked).toBe(true);
    expect(within(satir).getByText('2/2 kalem')).toBeTruthy();
    expect((within(satir).getByRole('button', { name: 'Tüm kalemler' }) as HTMLButtonElement).disabled).toBe(true);
    expect(secenekleri(p).map((x) => x[0])).toEqual(['ORN Bir']);
  });

  it('kaldırılan kalem kayda yansır; Tüm kalemler geri işaretler; kaldır satırı siler', async () => {
    const kaydet = vi.spyOn(ui, 'tedarikcileriEkle').mockImplementation(() => undefined);
    const p = await ikiKalem();
    tedarikciSec(p, 'ORN Bir');
    tedarikciSec(p, 'ORN İki');
    fireEvent.click(within(p).getByRole('checkbox', { name: 'ORN Bir: ORN-K1' }));
    expect(within(p).getByText('1/2 kalem')).toBeTruthy();
    fireEvent.click(within(p).getByRole('checkbox', { name: 'ORN İki: ORN-K2' }));
    fireEvent.click(within(within(p).getByRole('row', { name: /ORN İki/ })).getByRole('button', { name: 'Tüm kalemler' }));
    expect((within(p).getByRole('checkbox', { name: 'ORN İki: ORN-K2' }) as HTMLInputElement).checked).toBe(true);
    gonder(p);
    await vi.waitFor(() => { expect(kaydet).toHaveBeenCalledWith(S.requests['b'], ['f1', 'f2'], addDays(todayStr(), 3), { f1: ['k2'], f2: ['k1', 'k2'] }); });
    kaydet.mockClear();
    fireEvent.click(within(p).getByRole('button', { name: 'ORN İki kaldır' }));
    expect(within(p).queryByRole('row', { name: /ORN İki/ })).toBeNull();
  });

  it('kalemi kalmayan tedarikçi kaydı durdurur; satırda "Kalem seçin" görünür', async () => {
    const kaydet = vi.spyOn(ui, 'tedarikcileriEkle').mockImplementation(() => undefined);
    const p = await ikiKalem();
    tedarikciSec(p, 'ORN Bir');
    fireEvent.click(within(p).getByRole('checkbox', { name: 'ORN Bir: ORN-K1' }));
    fireEvent.click(within(p).getByRole('checkbox', { name: 'ORN Bir: ORN-K2' }));
    expect(within(p).getByText('Kalem seçin')).toBeTruthy();
    expect(ozetNotu(p)).toBe('Eksik: kalem seçimi');
    gonder(p);
    await vi.waitFor(() => { expect(within(p).getByText('Her tedarikçi için en az bir kalem seçin.')).toBeTruthy(); });
    expect(kaydet).not.toHaveBeenCalled();
  });

  it('tedarikcileriEkle: yeni istek talep sırasıyla seçimi taşır; seçimli istekte birleşir; eski (bütün kalemler) istek öyle kalır', () => {
    S.requests['a'] = { ...S.requests['a']!, items: [...S.requests['a']!.items, { id: 'k2', materialId: null, name: 'ORN-K2', spec: '', qty: 1, unit: 'adet' }] as PurchaseRequest['items'],
      status: 'rfq', rfqs: [{ supplierId: 'f1', sentAt: null, dueDate: '2026-11-05', items: ['k2'] }, { supplierId: 'f2', sentAt: null, dueDate: '2026-11-05' }] };
    S.suppliers['f3'] = { id: 'f3', name: 'ORN Üç', categories: [] } as unknown as Supplier;
    const gun = addDays(todayStr(), 4);
    ui.tedarikcileriEkle(S.requests['a'], ['f1', 'f2', 'f3'], gun, { f1: ['k1'], f2: ['k1'], f3: ['k2', 'k1'] });
    expect(S.requests['a']!.rfqs).toEqual([
      { supplierId: 'f1', sentAt: null, dueDate: gun, items: ['k1', 'k2'] },
      { supplierId: 'f2', sentAt: null, dueDate: gun },
      { supplierId: 'f3', sentAt: null, dueDate: gun, items: ['k1', 'k2'] },
    ]);
  });
});

// 4508 D4: CORE'da olmayan firma Logo'da da aranır; seçilince Logo'dan alma penceresi açılır, kayıtla firma tabloya gelir.
// Parçalar müşteri-tedarikçinin; burada yerine sahte parça kurulur (arama metnine göre cari, pencere iki düğme).
describe("Logo'da arama (4508 D4)", () => {
  const LOGO: LogoCariSecenegi = { logoKayitNo: 5, kod: '320.ORN.05', ad: 'ORN Logo Firma', kaynak: null };
  const durum = { ileti: null as string | null, araniyor: false };
  const aranan: string[] = [];
  function AlmaPenceresi({ secenek, kapat, alindi }: FirmaLogoAlmaOzellikleri) {
    return (
      <div role="dialog" aria-label={`Logo'dan al ${secenek.kod}`}>
        <button type="button" onClick={() => { alindi({ id: 77, kod: secenek.kod, ad: secenek.ad }); }}>Logo kaydet</button>
        <button type="button" onClick={kapat}>Logo vazgeç</button>
      </div>
    );
  }
  beforeEach(() => {
    durum.ileti = null; durum.araniyor = false; aranan.length = 0;
    firmaLogoParcalariniKur({
      useArama: (metin) => { aranan.push(metin); return { secenekler: metin.trim().length >= 3 ? [LOGO] : [], ileti: durum.ileti, araniyor: durum.araniyor }; },
      AlmaPenceresi,
    });
  });
  afterEach(() => { firmaLogoParcalariniKur(null); FIRMA_KARTLARI.splice(0, FIRMA_KARTLARI.length); });
  const pencereAc = async () => {
    S.requests['b'] = talep({ id: 'b', no: 'ST-ORN-B', rfqNo: 'RFQ-ORN-B', status: 'rfq', rfqs: [] });
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    istemci.setQueryData(anahtarlar.oturum, null);
    render(<QueryClientProvider client={istemci}><MemoryRouter><YeniRfqPenceresi acik kapat={vi.fn()} talep={S.requests['b']} /></MemoryRouter></QueryClientProvider>);
    return screen.findByRole('dialog', { name: 'Tedarikçi ekle · RFQ-ORN-B' });
  };
  const yaz = (metin: string) => { fireEvent.change(screen.getByRole('combobox', { name: 'Tedarikçi ara ara' }), { target: { value: metin } }); };

  it('yazınca Logo carisi "Logo · kod" satırıyla gelir; seçilince alma penceresi açılır, kayıtla firma bütün kalemleriyle tabloya gelir ve kaydedilir', async () => {
    const kaydet = vi.spyOn(ui, 'tedarikcileriEkle').mockImplementation(() => undefined);
    const p = await pencereAc();
    const liste = ac(p);
    expect(liste.queryByRole('option', { name: /ORN Logo Firma/ })).toBeNull();
    yaz('ORN');
    expect(aranan.at(-1)).toBe('ORN');
    const satir = liste.getByRole('option', { name: /ORN Logo Firma/ });
    expect(satir.querySelector('small')?.textContent).toBe('Logo · 320.ORN.05');
    fireEvent.click(satir);
    fireEvent.click(await screen.findByRole('button', { name: 'Logo kaydet' }));
    expect(screen.queryByRole('dialog', { name: "Logo'dan al 320.ORN.05" })).toBeNull();
    expect((within(p).getByRole('checkbox', { name: 'ORN Logo Firma: ORN-K1' }) as HTMLInputElement).checked).toBe(true);
    expect(FIRMA_KARTLARI).toEqual([{ id: '77', ad: 'ORN Logo Firma' }]);
    gonder(p);
    await vi.waitFor(() => { expect(kaydet).toHaveBeenCalledWith(S.requests['b'], ['77'], addDays(todayStr(), 3), { 77: ['k1'] }); });
  });

  it('tedarikçi ve firma kartı yokken de seçici durur: "Tedarikçi bulunamadı", yazınca Logo carisi gelir', async () => {
    S.suppliers = {};
    const p = await pencereAc();
    expect(within(p).getByText("Tedarikçi bulunamadı; adını yazıp Logo'da arayın.")).toBeTruthy();
    ac(p);
    yaz('ORN');
    expect(screen.getAllByRole('option').map((o) => o.querySelector('span')?.textContent)).toEqual(['ORN Logo Firma']);
  });

  it('alma penceresinden vazgeçmek tabloyu değiştirmez; kapanan arama metni boşa döner', async () => {
    const p = await pencereAc();
    ac(p);
    yaz('ORN');
    fireEvent.click(screen.getByRole('option', { name: /ORN Logo Firma/ }));
    expect(aranan.at(-1)).toBe('');
    fireEvent.click(await screen.findByRole('button', { name: 'Logo vazgeç' }));
    expect(within(p).getByText('Henüz tedarikçi seçilmedi.')).toBeTruthy();
    expect(FIRMA_KARTLARI).toEqual([]);
  });

  it('Logo iletisi ve aranıyor durumu listenin altında; CORE seçimi çalışmayı sürdürür', async () => {
    durum.ileti = 'Logo bağlantısı kapalı.';
    const p = await pencereAc();
    const liste = ac(p);
    expect(screen.queryByText('Logo bağlantısı kapalı.')).toBeNull();
    yaz('ORN B');
    expect(durumYazisi()).toBe('Logo bağlantısı kapalı.');
    fireEvent.click(liste.getByRole('option', { name: /^ORN Bir/ }));
    expect(within(p).getByRole('row', { name: /ORN Bir/ })).toBeTruthy();
    durum.araniyor = true;
    ac(p);
    yaz('ORN');
    expect(durumYazisi()).toBe("Logo'da aranıyor…");
  });
});

// 4508 D6 (4513 b, madde 7): liste süzülmez; onaylılar grubun üstünde, durum ikinci satırda; onaylı olmayan seçilince uyarı, kayıt engellenmez.
describe('Tedarikçi değerlendirme durumu (4508 D6)', () => {
  const ciz6 = async (td: { id: number; durum: string | null }[] | null) => {
    S.requests['b'] = talep({ id: 'b', no: 'ST-ORN-B', rfqNo: 'RFQ-ORN-B', status: 'rfq', rfqs: [] });
    S.suppliers = Object.fromEntries([['11', 'ORN A Aday'], ['12', 'ORN B Yok'], ['13', 'ORN C Onayli'], ['14', 'ORN D Aski']]
      .map(([id, name]) => [id, { id, name, categories: [] } as unknown as Supplier]));
    vi.spyOn(api, 'get').mockImplementation((yol: string) => (yol === '/kalite-merkezi/tedarikci-degerlendirmeleri' && td !== null
      ? Promise.resolve({ firmalar: td.map((x) => ({ ...x, kod: null, ad: '' })) }) : Promise.reject(new Error('yok'))) as never);
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    istemci.setQueryData(anahtarlar.oturum, null);
    render(<QueryClientProvider client={istemci}><MemoryRouter><YeniRfqPenceresi acik kapat={vi.fn()} talep={S.requests['b']} /></MemoryRouter></QueryClientProvider>);
    return screen.findByRole('dialog', { name: 'Tedarikçi ekle · RFQ-ORN-B' });
  };
  const bizim = (p: HTMLElement) => secenekleri(p).filter(([ad]) => /^ORN [ABCD] /.test(ad ?? ''));
  const TD = [{ id: 11, durum: 'aday' }, { id: 13, durum: 'onayli' }, { id: 14, durum: 'askida' }];

  it('6c: onaylı üstte, ötekiler ad sırasıyla; değerlendirmesi olmayan "Değerlendirme yok"; hiçbiri gizlenmez', async () => {
    const p = await ciz6(TD);
    await vi.waitFor(() => { expect(bizim(p)[0]![1]).toContain('Onaylı'); });
    expect(bizim(p)).toEqual([
      ['ORN C Onayli', 'Tedarikçi · Onaylı'], ['ORN A Aday', 'Tedarikçi · Aday'], ['ORN B Yok', 'Tedarikçi · Değerlendirme yok'], ['ORN D Aski', 'Tedarikçi · Askıda'],
    ]);
  });

  it('6b: onaylı olmayan ve siparişe kapalı firma seçilir, rozet ve uyarı görünür; kayıt dördünü de ekler', async () => {
    const kaydet = vi.spyOn(ui, 'tedarikcileriEkle').mockImplementation(() => undefined);
    const p = await ciz6(TD);
    await vi.waitFor(() => { expect(bizim(p)[0]![1]).toContain('Onaylı'); });
    for (const ad of ['ORN A Aday', 'ORN B Yok', 'ORN C Onayli', 'ORN D Aski']) tedarikciSec(p, ad);
    const satir = (ad: string) => within(p).getByRole('rowheader', { name: new RegExp(`^${ad}`) });
    expect(within(satir('ORN A Aday')).getByRole('note').textContent).toBe('Onaylı değil (Aday); teklif istenebilir, seçim kaydedilir.');
    expect(within(satir('ORN B Yok')).getByText('Değerlendirme yok')).toBeTruthy();
    expect(within(satir('ORN B Yok')).getByRole('note').textContent).toBe('Değerlendirmesi yok; teklif istenebilir, seçim kaydedilir.');
    expect(within(satir('ORN D Aski')).getByText('Askıda')).toBeTruthy();
    expect(within(satir('ORN D Aski')).getByRole('note').textContent).toBe('Onaylı değil (Askıda); teklif istenebilir ama bu firmaya sipariş verilemez.');
    expect(within(satir('ORN C Onayli')).getByText('Onaylı')).toBeTruthy();
    expect(within(satir('ORN C Onayli')).queryByRole('note')).toBeNull();
    gonder(p);
    await vi.waitFor(() => { expect(kaydet).toHaveBeenCalledOnce(); });
    expect(kaydet.mock.calls[0]![1]).toEqual(['11', '12', '13', '14']);
  });

  it('değerlendirme listesi okunamazsa durum bilinmez: ad sırası, rozet ve uyarı yok', async () => {
    const p = await ciz6(null);
    expect(bizim(p).map(([ad, alt]) => [ad, alt])).toEqual([
      ['ORN A Aday', 'Tedarikçi'], ['ORN B Yok', 'Tedarikçi'], ['ORN C Onayli', 'Tedarikçi'], ['ORN D Aski', 'Tedarikçi'],
    ]);
    tedarikciSec(p, 'ORN B Yok');
    expect(within(p).queryByText('Değerlendirme yok')).toBeNull();
    expect(within(p).queryByRole('note')).toBeNull();
  });
});
