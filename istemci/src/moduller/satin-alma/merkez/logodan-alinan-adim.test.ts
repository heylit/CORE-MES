import { afterEach, describe, expect, it } from 'vitest';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import './ui.ts';
import { siparisKalemleriHTML } from './kalem-kalem.ts';
import { setOnaylayabilir } from './roles.ts';
import type { PurchaseRequest } from './tipler.ts';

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

describe("4419 Logo'dan alınan siparişin kalemleri", () => {
  // 4467 D4c: eski Sipariş adımı (tabDecision) kalktı; sipariş siparişin sayfasındadır (Logo'dan alınanda Kalanı kapat ve Logo'da
  // beklet yok: ekran-testleri/satin-alma-siparisler-4435.spec.ts). Kalem tablosunda satır değiştirme yalnız CORE siparişinde.
  it("Logo'dan alınan siparişte kalem Değiştir yok; CORE siparişinde var", () => {
    setOnaylayabilir(true);
    expect(kok(siparisKalemleriHTML(talep(true, 'siparis'))).querySelector('[data-act="order-item-change"]')).toBeNull();
    expect(kok(siparisKalemleriHTML(talep(false, 'siparis'))).querySelector('[data-act="order-item-change"]')).not.toBeNull();
  });
});

describe("4419 Logo rozeti", () => {
  it("Logo'dan alınan sipariş gönderildi yerine kaynağını ve Logo kaydını gösterir", async () => {
    const { logoRozeti } = await import('./views.ts');
    expect(kok(logoRozeti(talep(true, 'siparis').award!.logo)).querySelector('.flag')!.textContent).toBe("Logo'dan alındı (6001)");
    expect(kok(logoRozeti(talep(false, undefined).award!.logo)).textContent!.trim()).toBe('Logo: gönderildi (6001)');
  });
});
