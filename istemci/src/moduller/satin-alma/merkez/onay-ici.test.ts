import { beforeEach, describe, expect, it } from 'vitest';
import type { Approval, PurchaseRequest, Quote, Supplier } from './tipler.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, bump } from './store.ts';
import { setOnaylayabilir, viewApproval, viewApprovals } from './roles.ts';
import { ONAY_BUTCESI } from './onay-butcesi.ts';

// 4454: onay içi; solda talep ve sipariş ön tablosu, sağda kalem x tedarikçi karşılaştırması. Kişi ve firma adları uydurmadır.
const teklif = (id: string, firma: string, fiyat: Record<string, number>): Quote => ({
  id, supplierId: firma, supplierName: firma, date: '2026-09-01', validUntil: '', currency: 'TRY', fxRate: null,
  prices: fiyat, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
  leadDays: 7, payDays: 30, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
});
const KALEMLER = [
  { id: 'k1', materialId: null, name: 'Deneme rulman', spec: '', qty: 40, unit: 'adet' },
  { id: 'k2', materialId: null, name: 'Deneme pul', spec: '', qty: 20, unit: 'adet' },
];
function talep(ek: Partial<PurchaseRequest> = {}, onaylar: Approval[] = []): PurchaseRequest {
  return {
    id: 'a', no: 'T-a', title: 'Deneme a', department: 'Bakım', requester: '', priority: 'normal', needDate: '', notes: '', status: 'approval',
    items: KALEMLER, rfqs: [], log: [], createdAt: 1,
    quotes: [teklif('q1', 'f1', { k1: 85, k2: 110 }), teklif('q2', 'f2', { k1: 92, k2: 105 })],
    award: { mode: 'single', quoteId: 'q1', reason: 'En uygun fiyat', by: '', decidedAt: '2026-09-02', approvals: onaylar },
    ...ek,
  };
}
function kur(r: PurchaseRequest): HTMLElement {
  S.requests = { [r.id]: r };
  S.materials = {};
  S.suppliers = { f1: { id: 'f1', name: 'Deneme A' } as Supplier, f2: { id: 'f2', name: 'Deneme B' } as Supplier };
  S.settings = { ...DEFAULT_SETTINGS, approvalLimits: [{ max: null, role: 'Genel müdür' }] };
  S.me = { id: '7', email: '', name: 'Deneme Onaycı' };
  bump();
  const k = document.createElement('div');
  k.innerHTML = viewApproval(r);
  return k;
}
const bilgi = (k: HTMLElement) => Object.fromEntries([...k.querySelectorAll('table.sa-oi-bilgi tr')].map((tr) => [tr.querySelector('th')!.textContent!.trim(), metin(tr.querySelector('td'))]));
// Metin düğümleri boşlukla birleşir: hücredeki birim fiyat ile tutar ayrı satırdadır.
function metin(e: Element | null | undefined): string {
  if (!e) return '';
  const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); const p: string[] = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) { const t = n.textContent?.replace(/\s+/g, ' ').trim(); if (t) p.push(t); }
  return p.join(' ');
}
// Karşılaştırma: her satır [kalem, ...firma hücreleri]; hücrede birim fiyat, kalem tutarı, varsa "en ucuz".
const kars = (k: HTMLElement, sec = 'tbody tr') => [...k.querySelectorAll(`table.sa-oi-kars ${sec}`)].map((tr) => [metin(tr.querySelector('th')), ...[...tr.querySelectorAll('td:not(.sa-oi-miktar)')].map(metin)]);
const firmalar = (k: HTMLElement) => [...k.querySelectorAll('table.sa-oi-kars thead th.sa-oi-firma')].map(metin);

beforeEach(() => { S.requests = {}; ONAY_BUTCESI.veri = null; });

describe('4454: onay içi ön tablo ve karşılaştırma', () => {
  it('T7 ön tablo talep ve sipariş bilgisini başta gösterir; Not ve üç düğme ön tabloda', () => {
    const k = kur(talep({ no: 'T-7', rfqNo: 'RFQ-7', requester: 'Deneme Talep Eden', needDate: '2026-09-20' }));
    const b = bilgi(k);
    expect(b['Talep no']).toBeUndefined();
    expect(b['RFQ no']).toBe('RFQ-7');
    expect(b['Talep eden']).toBe('Deneme Talep Eden');
    expect(b['Birim']).toBe('Bakım');
    expect(b['İstenen termin']).not.toBe('–');
    expect(b['Seçilen firma']).toBe('Deneme A');
    expect(b['Sipariş tutarı']).toContain('5.600');
    expect(b['Teslim']).toContain('7 gün');
    expect(b['Gereken onay']).toContain('Genel müdür');
    expect(b['Gerekçe']).toBe('En uygun fiyat');
    const karar = k.querySelector('.sa-oi-on-panel .sa-oi-karar')!;
    expect(karar.querySelector('#ap-note')).not.toBeNull();
    expect(karar.querySelector('#ap-onayla[data-act="approve"]')?.getAttribute('data-onay-eylemi')).toBe('onayla');
    expect(karar.querySelector('[data-act="reject"]')).not.toBeNull();
    expect(karar.querySelector('[data-act="oneri-penceresi"]')).not.toBeNull();
    // Ön tablo karşılaştırmadan önce gelir; telefon alt çubuğu yalnız bekleyende.
    expect(k.querySelector('.sa-oi-on-panel')!.compareDocumentPosition(k.querySelector('table.sa-oi-kars')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(k.querySelector('.sa-oy-alt [data-act="ret-penceresi"]')).not.toBeNull();
    // Telefon alt çubuğunda üçüncü düğme de yazılıdır; talep no başlıkta bir kez, dönüş şeridinde yinelenmez.
    expect(metin(k.querySelector('.sa-oy-alt [data-act="oneri-penceresi"]'))).toBe('Geri gönder');
    expect(k.querySelector('.sa-geri-serit .sa-geri-no')).toBeNull();
    expect(k.querySelector('.sa-kimlik-no')?.textContent).toBe('T-7');
  });

  it('T8 karşılaştırma: kalem satırda, firma sütunda; seçilen ve en ucuz ayrı işaretli; teklif toplamı "Bu karar"dan ayrı', () => {
    const k = kur(talep());
    expect(firmalar(k).map((f) => f.split(' ').slice(0, 2).join(' '))).toEqual(['Deneme A', 'Deneme B']);
    expect(firmalar(k)[0]).toContain('kararda 2 kalem');
    expect(kars(k)).toEqual([
      ['Deneme rulman 40 adet', '85,00 ₺ 3.400 ₺ en ucuz', '92,00 ₺ 3.680 ₺'],
      ['Deneme pul 20 adet', '110,00 ₺ 2.200 ₺', '105,00 ₺ 2.100 ₺ en ucuz'],
    ]);
    const hucre = (kalem: string, i: number) => k.querySelectorAll(`table.sa-oi-kars tbody tr[data-kalem="${kalem}"] td:not(.sa-oi-miktar)`)[i]!;
    expect(hucre('k2', 0).classList.contains('sa-oi-secilen')).toBe(true);
    expect(hucre('k2', 0).classList.contains('sa-oi-enaz')).toBe(false);
    expect(hucre('k2', 1).classList.contains('sa-oi-enaz')).toBe(true);
    expect(hucre('k2', 1).classList.contains('sa-oi-secilen')).toBe(false);
    const alt = Object.fromEntries(kars(k, 'tfoot tr').map(([ad, ...h]) => [ad, h]));
    expect(alt['Teklif toplamı']).toEqual(['5.600 ₺', '5.780 ₺']);
    expect(alt['Termin']).toEqual(['7 gün', '7 gün']);
    expect(alt['Bu karar']).toEqual(['5.600 ₺', '']);
  });

  it('T9 bölünmüş kararda her firma kendi kalemleriyle; "Bu karar" karar tutarı; ön tabloda tedarikçi sayısı', () => {
    const k = kur(talep({ award: { mode: 'split', quoteId: null, splits: { k1: 'q1', k2: 'q2' }, reason: '', by: '', decidedAt: '2026-09-02', approvals: [] } }));
    expect(bilgi(k)['Seçilen firma']).toBe('2 tedarikçi Deneme A, Deneme B');
    expect(bilgi(k)['Sipariş tutarı']).toContain('5.500');
    expect(firmalar(k).every((f) => f.includes('kararda 1 kalem'))).toBe(true);
    expect(k.querySelector('tr[data-kalem="k1"] td.sa-oi-secilen')?.textContent).toContain('3.400');
    expect(k.querySelector('tr[data-kalem="k2"] td.sa-oi-secilen')?.textContent).toContain('2.100');
    const alt = Object.fromEntries(kars(k, 'tfoot tr').map(([ad, ...h]) => [ad, h]));
    expect(alt['Teklif toplamı']).toEqual(['5.600 ₺', '5.780 ₺']);
    expect(alt['Bu karar']).toEqual(['3.400 ₺', '2.100 ₺']);
  });

  it('önerilen teklif seçilmeyip gerekçe yazılmamışsa ön tabloda uyarı; tek teklifte "en ucuz" işareti yok', () => {
    const k = kur(talep({ award: { mode: 'single', quoteId: 'q2', reason: '', by: '', decidedAt: '2026-09-02', approvals: [] } }));
    expect(k.querySelector('table.sa-oi-bilgi .sa-oi-uyari')?.textContent).toContain('Önerilen teklif seçilmedi');
    const tek = kur(talep({ quotes: [teklif('q1', 'f1', { k1: 85, k2: 110 })] }));
    expect(tek.querySelector('table.sa-oi-kars .sa-oi-enaz')).toBeNull();
    expect(kars(tek)).toEqual([['Deneme rulman 40 adet', '85,00 ₺ 3.400 ₺'], ['Deneme pul 20 adet', '110,00 ₺ 2.200 ₺']]);
  });

  it('T8 değerlendirme dışı teklif sütunda durur, etiketli, toplamı "–"; en ucuz sayılmaz; seçilen hücre ekran okuyucuya "seçilen"', () => {
    // Tedarikçi kaydı olmayan teklif adını tekliften alır (kur() yalnız f1 ve f2'yi kurar).
    const disarida = { ...teklif('q3', 'f3', { k1: 80, k2: 100 }), supplierName: 'Deneme C', compliant: false };
    const k = kur(talep({ quotes: [teklif('q1', 'f1', { k1: 85, k2: 110 }), teklif('q2', 'f2', { k1: 92, k2: 105 }), disarida] }));
    expect(firmalar(k).map((f) => f.split(' ').slice(0, 2).join(' '))).toEqual(['Deneme A', 'Deneme B', 'Deneme C']);
    expect(firmalar(k)[2]).toContain('değerlendirme dışı');
    const k1 = [...k.querySelectorAll('table.sa-oi-kars tbody tr[data-kalem="k1"] td:not(.sa-oi-miktar)')];
    expect(k1.map((td) => td.classList.contains('sa-oi-enaz'))).toEqual([true, false, false]);
    expect(metin(k1[2])).toBe('80,00 ₺ 3.200 ₺');
    const alt = Object.fromEntries(kars(k, 'tfoot tr').map(([ad, ...h]) => [ad, h]));
    expect(alt['Teklif toplamı']![2]).toBe('–');
    expect([...k.querySelectorAll('table.sa-oi-kars td[aria-label="seçilen"]')].map((td) => td.closest('tr')?.getAttribute('data-kalem'))).toEqual(['k1', 'k2']);
    expect(k.querySelectorAll('table.sa-oi-kars td.sa-oi-secilen:not([aria-label="seçilen"])')).toHaveLength(0);
  });

  it('T7 tek teklifte ön tabloda ödeme vade metni, teslimde termin ve teslim şekli; talep tarihi talebin geliş günü', () => {
    const q1 = { ...teklif('q1', 'f1', { k1: 85, k2: 110 }), deliveryTerm: 'Deneme depo teslim' };
    const k = kur(talep({ quotes: [q1, teklif('q2', 'f2', { k1: 92, k2: 105 })], createdAt: Date.parse('2026-09-01T09:00:00') }));
    const b = bilgi(k);
    expect(b['Ödeme']).toBe('30 gün vade');
    expect(b['Teslim']).toBe('7 gün, Deneme depo teslim');
    expect(b['Talep tarihi']).toBe('01.09.2026');
  });

  // 4539: tek bakış; kapalı Ayrıntılar, teklif kartları ve dağılım matrisi yok, karşılaştırma tek tablodur.
  it('4539 Ayrıntılar ve teklif kartları yok; önceki karar bekleyen onayda karar kutusunun altında', () => {
    const k = kur(talep({}, [{ id: 'o0', at: Date.parse('2026-09-02T10:00:00'), by: '9', name: 'Deneme Birinci Onaycı', decision: 'approved', note: '' }]));
    expect(k.querySelector('details')).toBeNull();
    expect(k.querySelector('.sa-oy-kart, [data-sa-onay-dagilimi]')).toBeNull();
    expect(k.querySelectorAll('table.sa-oi-kars')).toHaveLength(1);
    expect(k.textContent).not.toContain('Satın almanın kararı');
  });

  it('4539 dövizli teklifte Kur satırı; onaya gönderimde sabitlenmişse "sabit"; eksik kalemli toplam işaretli', () => {
    const eur: Quote = { ...teklif('q2', 'f2', { k1: 2, k2: 2 }), currency: 'EUR', fxRate: 40 };
    const eksik = teklif('q3', 'f3', { k1: 80 });
    const k = kur(talep({ quotes: [teklif('q1', 'f1', { k1: 85, k2: 110 }), eur, eksik],
      award: { mode: 'single', quoteId: 'q1', reason: 'En uygun fiyat', by: '', decidedAt: '2026-09-02', approvals: [], fx: { EUR: 41 }, kurKilidi: '2026-09-02T10:00:00Z' } }));
    const alt = Object.fromEntries(kars(k, 'tfoot tr').map(([ad, ...h]) => [ad, h]));
    // Sütunlar puan sırasıyla; firmayı başlıktan bul.
    const sira = (ad: string) => firmalar(k).findIndex((f) => f.startsWith(ad));
    expect(alt['Kur']![sira('Deneme B')]).toBe('EUR 41 sabit');
    expect(alt['Kur']![sira('Deneme A')]).toBe('–');
    expect(alt['Teklif toplamı']![sira('f3')]).toContain('eksik kalemli');
    expect(alt['Teklif toplamı']![sira('Deneme A')]).not.toContain('eksik');
  });

  it('T10 kararlanmış onayda düğme ve Not yok; son onay yalnız üst şeritte (notuyla), karar kutusu yinelemez; alt çubuk yok', () => {
    const k = kur(talep({ status: 'ordered' }, [{ id: 'o1', at: Date.parse('2026-09-03T10:00:00'), by: '9', name: 'Deneme Müdür', decision: 'approved', note: 'uygun' }]));
    expect(k.querySelector('[data-act="approve"], [data-act="reject"], #ap-note, .sa-oy-alt')).toBeNull();
    expect(k.querySelector('.nextline.done')?.textContent).toContain('Deneme Müdür');
    expect(k.querySelector('.nextline.done')?.textContent).toContain('uygun');
    expect(k.querySelector('.sa-oi-gecmis')).toBeNull();
  });

  it('kararlanmış onayda önceki kararlar karar kutusunda kalır, sonuncusu yalnız üstte', () => {
    const k = kur(talep({ status: 'ordered' }, [
      { id: 'o0', at: Date.parse('2026-09-02T10:00:00'), by: '8', name: 'Deneme Şef', decision: 'rejected', note: 'vade kısa' },
      { id: 'o1', at: Date.parse('2026-09-03T10:00:00'), by: '9', name: 'Deneme Müdür', decision: 'approved', note: '' }]));
    const kutu = k.querySelector('.sa-oi-on-panel .sa-oi-gecmis')?.textContent ?? '';
    expect(kutu).toContain('Deneme Şef');
    expect(kutu).not.toContain('Deneme Müdür');
    expect(k.querySelector('.nextline.done')?.textContent).toContain('Deneme Müdür');
  });

  // Talep onaydayken son karar onaylı ise (sipariş bekliyor) beklemede değildir: talep durumu tek başına yetmez.
  it('talep hâlâ onaydayken onaylanmış kararda düğme, Not ve alt çubuk yok; "Onaylandı" satırı var', () => {
    const k = kur(talep({ status: 'approval' }, [{ id: 'o1', at: Date.parse('2026-09-03T10:00:00'), by: '9', name: 'Deneme Müdür', decision: 'approved', note: '' }]));
    expect(k.querySelector('[data-act="approve"], [data-act="reject"], [data-act="ret-penceresi"], #ap-note, .sa-oy-alt')).toBeNull();
    expect(k.querySelector('.nextline.done')?.textContent).toContain('Onaylandı');
    expect(k.querySelector('.nextline.done')?.textContent).toContain('Deneme Müdür');
    expect(k.querySelector('.sa-oi-gecmis')).toBeNull();
  });

  it('T11 sipariş önerisi olan talepte öneri kutusu ön tablonun üstünde, ikisi birlikte', () => {
    const r = talep({ siparisOnerisi: {
      tur: 'siparis-ver', paylar: [], basliklar: [], onayliTutar: 5600, yeniTutar: 6100, yeniFirmalar: [], gerekce: 'Deneme fiyat artışı',
      onerenId: '9', onerenAdi: 'Deneme Öneren', zaman: Date.parse('2026-09-04T08:00:00'),
    } } as unknown as Partial<PurchaseRequest>);
    const k = kur(r);
    const oneri = k.querySelector('[data-sa-siparis-onerisi]');
    expect(oneri?.textContent).toContain('Deneme fiyat artışı');
    const on = k.querySelector('.sa-oi-on-panel');
    expect(on).not.toBeNull();
    expect(oneri!.compareDocumentPosition(on!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(k.querySelector('table.sa-oi-kars')).not.toBeNull();
  });
});

describe('4661 D2: kararı veren onay içinde', () => {
  it('dört göz açıkken Onayla yok, bekleme yazısı var; kapalıyken Onayla durur', () => {
    const r = talep({ award: { mode: 'single', quoteId: 'q1', reason: 'En uygun fiyat', by: '', decidedAt: '2026-09-02', approvals: [], kararVerenId: '7' } });
    let k = kur(r);
    expect(k.querySelector('[data-act="approve"]')).toBeNull();
    expect(k.querySelector('[role="status"]')!.textContent).toBe('Başka bir yetkilinin onayı bekleniyor.');
    S.settings = { ...DEFAULT_SETTINGS, approvalLimits: [{ max: null, role: 'Genel müdür' }], dortGoz: false };
    bump();
    k = document.createElement('div'); k.innerHTML = viewApproval(r);
    expect(k.querySelectorAll('[data-act="approve"]').length).toBe(2);
    const b = talep();
    k = kur(b);
    expect(k.querySelectorAll('[data-act="approve"]').length).toBe(2);
  });
});

describe('4947: bütçeyi aşan alım', () => {
  const satir = { yil: 2030, birim: 'Bakım', birimYazili: true, kalem: 'Üretim maliyeti', durum: 'asiyor' as const, butce: '5000.00', kalan: '1000.00', buAlim: '5600.00', kursuz: 2 };
  const ac = (asimiOnaylar: boolean, ek: Partial<typeof satir> & { durum?: 'sigiyor' } = {}) => { ONAY_BUTCESI.veri = { asimiOnaylar, talepler: [{ talepId: 'a', satirlar: [{ ...satir, ...ek }] }] }; return kur(talep()); };
  const onaylar = (k: HTMLElement) => [...k.querySelectorAll<HTMLButtonElement>('[data-act="approve"]')].map((b) => b.disabled);

  it('bütçe, kalan ve bu alım yazılır; aşımı onaylayamayana iki Onayla da kapalı ve nedeni bağlı, Reddet ve geri gönderme açık', () => {
    const k = ac(false);
    expect(bilgi(k)['Bütçe']).toMatch(/^Bakım, Üretim maliyeti \(2030\) Bütçe aşımı Bütçe .*5\.000,00.*kalan .*1\.000,00.*bu alım .*5\.600,00.* 2 alımın kuru bilinmiyor/);
    expect(onaylar(k)).toEqual([true, true]);
    expect(k.querySelector('#ap-butce-engeli')?.textContent).toBe('Bütçe aşımı: Genel Müdür onaylar.');
    expect(k.querySelector('#ap-onayla')?.getAttribute('aria-describedby')).toBe('ap-butce-engeli');
    expect([...k.querySelectorAll<HTMLButtonElement>('[data-act="reject"], [data-act="ret-penceresi"], [data-act="oneri-penceresi"]')].every((b) => !b.disabled)).toBe(true);
    expect(viewApprovals()).toContain('Bütçe aşımı');
  });
  it('aşım, aşımı onaylayabilene de başlığın altındaki işaretlerin ilki olarak yazılır; sığan alımda yazılmaz', () => {
    const ilk = (k: HTMLElement) => k.querySelector('.sa-oy-uyari .flag')?.textContent?.trim();
    expect([ilk(ac(true)), ilk(ac(false))]).toEqual(['Bütçe aşımı', 'Bütçe aşımı']);
    expect(ac(true, { durum: 'sigiyor' } as never).querySelector('.sa-oy-uyari')?.textContent ?? '').not.toContain('Bütçe aşımı');
  });
  it('aşımı onaylayabilende ve sığan alımda Onayla açıktır; bütçe okunamadıysa sunucu karar verir', () => {
    for (const k of [ac(true), ac(false, { durum: 'sigiyor' } as never)]) { expect(onaylar(k)).toEqual([false, false]); expect(k.querySelector('#ap-butce-engeli')).toBeNull(); }
    ONAY_BUTCESI.veri = null;
    const k = kur(talep());
    expect(onaylar(k)).toEqual([false, false]);
    expect(bilgi(k)['Bütçe']).toBeUndefined();
  });
  it('birimi seçilmemiş ve bütçesi girilmemiş alımın notu yazılır', () => {
    const k = ac(false, { birim: 'Şirket geneli', birimYazili: false, butce: null, kalan: null, kursuz: 0 } as never);
    expect(bilgi(k)['Bütçe']).toMatch(/Bütçe girilmemiş, bu alım .*Talebin birimi seçilmemiş/);
  });
  it('sipariş önerisi aşıyorsa neden ve kapalı Onayla; Reddet açık', () => {
    ONAY_BUTCESI.veri = { asimiOnaylar: false, talepler: [] };
    const oneri = { tur: 'siparis-ver' as const, onayliTutar: 100, yeniTutar: 120, yeniFirmalar: [], gerekce: 'Deneme', onerenId: '9', onerenAdi: 'Deneme Alıcı', zaman: 1, paylar: [], basliklar: [], butceAsimi: 'Bütçe aşımı: Bakım, Üretim maliyeti (2030).' };
    setOnaylayabilir(true);
    const k = kur(talep({ siparisOnerisi: oneri }));
    expect(k.querySelector('#sp-butce-asimi')?.textContent).toContain('Bakım, Üretim maliyeti (2030)');
    expect(k.querySelector<HTMLButtonElement>('[data-act="sp-oneri-onayla"]')?.disabled).toBe(true);
    expect(k.querySelector<HTMLButtonElement>('[data-act="sp-oneri-reddet"]')?.disabled).toBe(false);
  });
});
