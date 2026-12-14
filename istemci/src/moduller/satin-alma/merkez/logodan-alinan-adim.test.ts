import { afterEach, describe, expect, it } from 'vitest';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import './ui.ts';
import { siparisKalemleriHTML } from './kalem-kalem.ts';
import { setOnaylayabilir } from './roles.ts';
import { siparisDegistirDugmesi } from './siparis-degistir.ts';
import type { PurchaseRequest } from './tipler.ts';
import { tabDecision } from './views.ts';

// 4419 Madde 1 a: Logo'dan alınan siparişin tek firma kaydı kaynak "siparis"tir (değerlendirmeye girmez); Sipariş adımı yine açılır,
// satır ve fiyat değiştirme, kalanı kapatma ve Logo'da bekletme düğmesi yoktur ya da kapalıdır.
const logo = (logodanAlindi: boolean) => ({
  durum: 'gonderildi', kayitNo: '6001', hata: null, iptalDurumu: null, iptalHata: null, guncellemeDurumu: null, guncellemeHata: null,
  kapatmaDurumu: null, kapatmaHata: null, bekletmeIstegi: null, bekletmeDurumu: null, bekletmeHata: null, logodanAlindi,
});
const talep = (logodanAlindi: boolean, kaynak: 'siparis' | undefined): PurchaseRequest => ({
  id: 't-la', no: 'ST-2026-019', title: 'ORN Logo siparişi', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'ordered',
  items: [{ id: 'k1', name: 'ORN kalem A', spec: '', qty: 10, unit: 'adet' }],
  quotes: [{ id: 'qa', supplierId: '', supplierName: 'ORN Tedarikçi', date: '2026-12-01', currency: 'TRY', payDays: 30, prices: { k1: 10 }, source: kaynak }],
  award: {
    mode: 'single', quoteId: 'qa', reason: '', by: '', decidedAt: '2026-12-01', approvals: [], orderNo: 'SA-0019', orderDate: '2026-12-01', expectedDate: '2026-12-10',
    lines: [{ id: 1, itemId: 'k1', quoteId: 'qa', qty: 10, unit: 'adet', received: null }], logo: logo(logodanAlindi),
  },
  rfqs: [], log: [],
} as unknown as PurchaseRequest);

const kok = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d; };
afterEach(() => { setOnaylayabilir(false); document.body.innerHTML = ''; });

describe("4419 Logo'dan alınan siparişin Sipariş adımı", () => {
  it('kaynağı sipariş olan tek firma kaydıyla adım açılır; kapatma ve bekletme yok, değiştir kapalı ve nedeni okunur', () => {
    setOnaylayabilir(true);
    const d = kok(tabDecision(talep(true, 'siparis'), 'order'));
    expect(d.textContent).not.toContain('Karar için teklif gerekiyor');
    expect(d.querySelector('[data-act="order-close"]')).toBeNull();
    expect(d.querySelector('[data-act="order-item-change"]')).toBeNull();
    expect(d.querySelector('[data-act^="order-logo-"]')).toBeNull();
    const degistir = d.querySelector<HTMLButtonElement>('[data-act="order-change"]')!;
    expect(degistir.getAttribute('aria-disabled')).toBe('true');
    expect(d.querySelector(`#${degistir.getAttribute('aria-describedby')}`)!.textContent).toContain("Logo'dan alındı");
  });

  it("CORE siparişinde değiştir açık; Logo'dan alınmamış, kaynağı sipariş olan kayıt bugünkü gibi boş adımı gösterir", () => {
    setOnaylayabilir(true);
    expect(kok(siparisKalemleriHTML(talep(false, 'siparis'))).querySelector('[data-act="order-item-change"]')).not.toBeNull();
    const d = kok(siparisDegistirDugmesi(talep(false, undefined)));
    expect(d.querySelector('[data-act="order-change"]')!.getAttribute('aria-disabled')).toBeNull();
    expect(kok(tabDecision(talep(false, 'siparis'), 'order')).textContent).toContain('Karar için teklif gerekiyor');
  });
});

describe("4419 Logo rozeti", () => {
  it("Logo'dan alınan sipariş gönderildi yerine kaynağını ve Logo kaydını gösterir", async () => {
    const { logoRozeti } = await import('./views.ts');
    expect(kok(logoRozeti(talep(true, 'siparis').award!.logo)).querySelector('.flag')!.textContent).toBe("Logo'dan alındı (6001)");
    expect(kok(logoRozeti(talep(false, undefined).award!.logo)).textContent!.trim()).toBe('Logo: gönderildi (6001)');
  });
});
