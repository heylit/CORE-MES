import { afterEach, describe, expect, it, vi } from 'vitest';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, bump } from './store.ts';
import './ui.ts';
import { render, tabDecision } from './views.ts';
import type { PurchaseRequest } from './tipler.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import { belgeEpostasiKur, belgePenceresiKur } from './belge-epostasi-kopru.ts';
import { setFiyatKilidi } from './util.ts';

// 4435: verilmiş siparişin adımı sade; tek ana düğme, öteki işlemler "Diğer işlemler" altında (sıra ve kurallar aynen), Teslim seçimi
// kalemlerin üstünde, değişiklik geçmişi katlı. Veriler uydurmadır (ORN-).
const LOGODA = {
  durum: 'gonderildi', kayitNo: 'ORN-L1', hata: null, iptalDurumu: null, iptalHata: null, guncellemeDurumu: null, guncellemeHata: null,
  kapatmaDurumu: null, kapatmaHata: null, bekletmeIstegi: null, bekletmeDurumu: null, bekletmeHata: null,
};
const talep = (ek: { logo?: typeof LOGODA | null; gecmis?: boolean } = {}): PurchaseRequest => ({
  id: 't-si', no: 'ST-ORN-0435', title: 'ORN sipariş', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'ordered',
  items: [{ id: 'k1', name: 'ORN kalem A', spec: '', qty: 10, unit: 'adet' }],
  quotes: [{ id: 'qa', supplierId: '41', supplierName: 'ORN Tedarikçi', date: '2026-10-05', currency: 'TRY', payDays: 30, prices: { k1: 10 } }],
  award: {
    mode: 'single', quoteId: 'qa', reason: '', by: '', decidedAt: '2026-10-06', approvals: [], orderNo: 'SP-ORN-0435', orderDate: '2026-11-20', expectedDate: '2026-12-01',
    lines: [{ id: 1, itemId: 'k1', quoteId: 'qa', qty: 10, unit: 'adet', received: 3 }],
    ...(ek.logo ? { logo: ek.logo } : {}),
  },
  ...(ek.gecmis ? { siparisGecmisi: { qa: { no: 1, kdvOrani: null, degisiklikler: [
    { id: 'd1', degisiklikNo: 1, sonuc: 'onaysiz', ozet: [{ alan: 'termin', kalemId: 'k1', kalemAdi: 'ORN kalem A', once: null, sonra: '2026-12-01', onayaDusurur: false }],
      onceTutar: '100', sonraTutar: '100', gerekce: 'ORN gerekçe', teyitKisi: '', teyitTarihi: null, yapanKisiId: 1, yapanAdi: 'ORN Kişi', onaylayanKisiId: null, onaylayanAdi: null,
      kararNotu: '', dortGozsuz: false, zaman: '2026-11-20T09:00:00.000Z' },
  ] } } } : {}),
  rfqs: [], log: [],
} as unknown as PurchaseRequest);
const oneriEkle = (r: PurchaseRequest): PurchaseRequest => ({
  ...r, siparisOnerisi: {
    tur: 'siparis-degistir', paylar: [], basliklar: [], onayliTutar: 100, yeniTutar: 120, yeniFirmalar: [], gerekce: 'ORN artış', onerenId: 'u9', onerenAdi: 'ORN Öneren', zaman: Date.parse('2026-11-23T08:00:00Z'),
    degisiklik: { teklifId: 'qa', ozet: [{ alan: 'miktar', kalemId: 'k1', kalemAdi: 'ORN kalem A', once: '10', sonra: '12', onayaDusurur: true }], onayNedenleri: ['Miktar artışı'], teyitKisi: '', teyitTarihi: null, degisiklikNo: 2 },
  },
} as unknown as PurchaseRequest);

function ciz(r: PurchaseRequest): HTMLElement {
  document.body.innerHTML = `<div data-sa-merkez>${tabDecision(r, 'order')}</div>`;
  return document.body;
}
const eylem = (k: HTMLElement) => k.querySelector<HTMLElement>('.sa-sp-eylem')!;
const diger = (k: HTMLElement) => k.querySelector<HTMLDetailsElement>('details.sa-sp-diger')!;
const menu = (k: HTMLElement) => [...diger(k).querySelectorAll<HTMLButtonElement>('.sa-sp-diger-menu > button')].map((b) => b.textContent);

afterEach(() => { document.body.innerHTML = ''; belgePenceresiKur(null); belgeEpostasiKur(null); setFiyatKilidi(false); S.requests = {}; V.page = 'dash'; V.id = null; V.tab = null; });

describe('4435 sipariş içi sade düzen', () => {
  it('tek ana düğme "Sipariş bilgisini güncelle"; öteki işlemler kapalı "Diğer işlemler" listesinde, sırası aynı', () => {
    const k = ciz(talep());
    // 4438 b: önce okunur; tek ana düğme "Siparişi düzenle" alanları açar, içinde "Sipariş bilgisini güncelle" ve "Vazgeç".
    const duzenle = eylem(k).querySelector<HTMLDetailsElement>(':scope > details.sa-si-duzenle')!;
    expect(duzenle.open).toBe(false);
    expect(duzenle.querySelector('summary.primary')!.textContent).toBe('Siparişi düzenle');
    expect([...duzenle.querySelectorAll('.sa-si-duzenle-ic > .row:last-child > button')].map((b) => [b.textContent, b.classList.contains('primary')])).toEqual([['Sipariş bilgisini güncelle', true], ['Vazgeç', false]]);
    expect(eylem(k).querySelectorAll(':scope > button')).toHaveLength(0);
    expect(diger(k).open).toBe(false);
    expect(diger(k).querySelector('summary')!.textContent).toBe('Diğer işlemler');
    // Logo'ya gitmemiş siparişte bekletme düğmesi yok (kural aynen).
    expect(menu(k)).toEqual(['Siparişi değiştir', 'Kalanı kapat', 'Faturalar', 'Sertifikalar']);
    for (const act of ['order-change', 'order-close', 'order-invoices', 'order-certs']) {
      expect(k.querySelectorAll(`[data-act="${act}"]`)).toHaveLength(1);
      expect(diger(k).querySelector(`[data-act="${act}"]`)).not.toBeNull();
    }
  });

  it("Logo'ya gitmiş siparişte Logo'da beklet listede, Kalanı kapat'tan sonra; bekleyen değişiklikte Siparişi değiştir pasif ve nedeni listede", () => {
    let k = ciz(talep({ logo: LOGODA }));
    expect(menu(k)).toEqual(['Siparişi değiştir', 'Kalanı kapat', "Logo'da beklet", 'Faturalar', 'Sertifikalar']);
    k = ciz(oneriEkle(talep()));
    const degistir = diger(k).querySelector<HTMLButtonElement>('[data-act="order-change"]')!;
    expect(degistir.getAttribute('aria-disabled')).toBe('true');
    const neden = diger(k).querySelector(`#${degistir.getAttribute('aria-describedby')!}`);
    expect(neden?.textContent).toContain('Önce bekleyen değişiklik sonuçlansın');
  });

  it('Teslim seçimi kalem tablosunun üstünde; değişiklik geçmişi katlı, geçmiş yoksa kat da yok', () => {
    let k = ciz(talep({ gecmis: true }));
    const teslim = k.querySelector('[data-act="teslim-yontemi"]')!;
    const kalemler = k.querySelector('table')!;
    expect(teslim.compareDocumentPosition(kalemler) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const kat = k.querySelector<HTMLDetailsElement>('details[data-sa-sd-gecmis-kati]')!;
    expect(kat.open).toBe(false);
    expect(kat.querySelector('summary')!.textContent).toBe('Değişiklik geçmişi');
    expect(kat.querySelector('[data-sa-sd-gecmis="qa"]')).not.toBeNull();
    k = ciz(talep());
    expect(k.querySelector('details[data-sa-sd-gecmis-kati]')).toBeNull();
  });
});

// 4438 b: talep tek sayfasının Sipariş bölümü; her siparişin özet sırasının altında Sipariş emri (PDF) ve e-postası (4441 köprüsü).
describe('4438 b sipariş belgesi ve düzenleme', () => {
  const kur = (r: PurchaseRequest) => {
    S.settings = { ...DEFAULT_SETTINGS }; S.suppliers = { '41': { id: '41', name: 'ORN Tedarikçi' } as never }; S.requests = { [r.id]: r }; S.ready = true;
    V.page = 'request'; V.id = r.id; V.tab = 'order'; bump();
    document.body.innerHTML = '<div data-sa-merkez><div id="gres"></div><div id="modal-root"></div><main id="main"></main></div>';
    render();
    return document.getElementById('main')!;
  };
  const belge = (k: HTMLElement) => [...k.querySelectorAll<HTMLButtonElement>('.sa-si-belge button')].map((b) => b.textContent);

  it('köprü kuruluyken PDF ve e-posta; basınca siparişin firmasıyla açılır', () => {
    const pdf = vi.fn(), posta = vi.fn();
    belgePenceresiKur(pdf); belgeEpostasiKur(posta);
    const k = kur(talep());
    expect(belge(k)).toEqual(['Sipariş emri (PDF)', 'E-posta ile gönder']);
    k.querySelector<HTMLElement>('[data-act="si-belge"]')!.click();
    expect(pdf).toHaveBeenCalledWith({ tur: 'siparis-emri', talepId: 't-si', firmaId: 41, firma: 'ORN Tedarikçi' });
    document.getElementById('main')!.querySelector<HTMLElement>('[data-act="si-eposta"]')!.click();
    expect(posta).toHaveBeenCalledWith({ tur: 'siparis-emri', talepId: 't-si', firmaId: 41, firma: 'ORN Tedarikçi' });
  });

  it('e-posta köprüsü yoksa yalnız PDF; fiyat görmeyende Sipariş emri (fiyatlı belge) ve e-postası yok', () => {
    belgePenceresiKur(vi.fn());
    expect(belge(kur(talep()))).toEqual(['Sipariş emri (PDF)']);
    belgeEpostasiKur(vi.fn());
    setFiyatKilidi(true);
    expect(belge(kur(talep()))).toEqual([]);
  });

  it('fiyat görende sipariş özetinde Tutar var, fiyat görmeyende yok', () => {
    const ozet = (k: HTMLElement) => [...k.querySelectorAll<HTMLElement>('.sa-si-ozet .k')].map((x) => x.textContent);
    expect(ozet(kur(talep()))).toContain('Tutar');
    setFiyatKilidi(true);
    const k = kur(talep());
    expect(ozet(k).length).toBeGreaterThan(0);
    expect(ozet(k)).not.toContain('Tutar');
    expect(k.querySelector('.sa-si-ozet')?.textContent).not.toMatch(/100\b|KDV hariç/);
  });

  it('Vazgeç düzenleme alanlarını kapatır, girilen kaydedilmemiş değer atılır', () => {
    const k = kur(talep());
    const ac = () => document.querySelector<HTMLDetailsElement>('#main details.sa-si-duzenle')!;
    ac().open = true;
    const no = ac().querySelector<HTMLInputElement>('input')!;
    no.value = 'ORN-DEGISIK';
    ac().querySelector<HTMLElement>('[data-act="si-vazgec"]')!.click();
    expect(ac().open).toBe(false);
    expect(ac().querySelector<HTMLInputElement>('input')!.value).not.toBe('ORN-DEGISIK');
    expect(k.isConnected).toBe(true);
  });
});
