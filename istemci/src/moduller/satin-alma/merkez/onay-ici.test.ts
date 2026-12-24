import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
      ['Deneme rulman 40 adet', '85,00 ₺ 3.400 ₺ en ucuz', '92,00 ₺ 3.680 ₺ 7,00 ₺ (%8,2) pahalı'],
      ['Deneme pul 20 adet', '110,00 ₺ 2.200 ₺', '105,00 ₺ 2.100 ₺ en ucuz 5,00 ₺ (%4,5) ucuz'],
    ]);
    const hucre = (kalem: string, i: number) => k.querySelectorAll(`table.sa-oi-kars tbody tr[data-kalem="${kalem}"] td:not(.sa-oi-miktar)`)[i]!;
    expect(hucre('k2', 0).classList.contains('sa-oi-secilen')).toBe(true);
    expect(hucre('k2', 0).classList.contains('sa-oi-enaz')).toBe(false);
    expect(hucre('k2', 1).classList.contains('sa-oi-enaz')).toBe(true);
    expect(hucre('k2', 1).classList.contains('sa-oi-secilen')).toBe(false);
    const alt = Object.fromEntries(kars(k, 'tfoot tr').map(([ad, ...h]) => [ad, h]));
    expect(alt['Teklif toplamı']).toEqual(['5.600 ₺', '5.780 ₺ 180 ₺ (%3,2) pahalı']);
    expect(alt['Termin']).toEqual(['7 gün', '7 gün aynı']);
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
    expect(k.querySelector('table.sa-oi-bilgi .sa-oi-uyari')?.textContent).toBe('Yazılmamış');
    expect([...k.querySelectorAll('.sa-oy-uyari .flag')].filter((f) => f.textContent?.includes('Önerilen teklif seçilmedi'))).toHaveLength(1);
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

describe('5131, 5132: fark rozetleri, termin ve puan açılımı', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T09:00:00') }); });
  afterEach(() => { vi.useRealTimers(); });
  const Q1 = { ...teklif('q1', 'f1', { k1: 85, k2: 110 }), leadDays: 2, payDays: 30 };
  const Q2 = { ...teklif('q2', 'f2', { k1: 85, k2: 110 }), leadDays: 4, payDays: 75 };
  const karar = (quoteId: string) => ({ mode: 'single' as const, quoteId, reason: '', by: '', decidedAt: '2026-12-25', approvals: [] });
  const satir = (k: HTMLElement, ad: string) => [...k.querySelectorAll('table.sa-oi-kars tfoot tr')].find((tr) => metin(tr.querySelector('th')).startsWith(ad))!;
  const hucre = (k: HTMLElement, ad: string, i: number) => satir(k, ad).querySelectorAll('td:not(.sa-oi-miktar)')[i]!;
  const serit = (k: HTMLElement) => [...k.querySelectorAll('.sa-oy-uyari .flag')].map(metin);

  it('seçilen ilk sütunda ve rozetsiz; ötekinde vade ve termin farkı seçilene göre, renk alıcının yararına göre', () => {
    const k = kur(talep({ quotes: [Q1, Q2], award: karar('q2') }));
    expect(firmalar(k)[0]).toContain('Deneme B');
    expect(satir(k, 'Ödeme').querySelectorAll('td')[1]!.querySelector('.flag')).toBeNull();
    expect(metin(hucre(k, 'Ödeme', 1))).toBe('30 gün vade 45 gün kısa');
    expect(hucre(k, 'Ödeme', 1).querySelector('.flag')!.classList.contains('bad')).toBe(true);
    expect(metin(hucre(k, 'Termin', 1))).toBe('2 gün 2 gün erken');
    expect(hucre(k, 'Termin', 1).querySelector('.flag')!.classList.contains('good')).toBe(true);
    expect(metin(k.querySelector('.sa-oi-fark-notu'))).toContain('seçilen teklife (Deneme B) göre');
  });

  it('teslim tarihi istenen terminle; sipariş verilmemişse ön tabloda tahmini, termin yazıldıysa o gün', () => {
    const r = talep({ quotes: [Q1, Q2], award: karar('q2'), needDate: '2026-12-27' });
    const k = kur(r);
    expect(metin(hucre(k, 'Teslim tarihi', 0))).toBe('29.12.2026 istenenden 2 gün geç');
    expect(metin(hucre(k, 'Teslim tarihi', 1))).toBe('27.12.2026 istenen günde');
    expect(bilgi(k)['Sipariş termini']).toBe('29.12.2026 tahmini, bugün sipariş verilirse istenenden 2 gün geç');
    const s = kur({ ...r, status: 'ordered', award: { ...karar('q2'), orderDate: '2026-12-25', expectedDate: '2026-12-26' } });
    expect(bilgi(s)['Sipariş termini']).toBe('26.12.2026 istenenden 1 gün erken');
    expect(metin(hucre(s, 'Teslim tarihi', 0))).toBe('26.12.2026 istenenden 1 gün erken');
    const terminsiz = kur(talep({ quotes: [Q1, Q2], award: karar('q2') }));
    expect(hucre(terminsiz, 'Teslim tarihi', 0).querySelector('.flag')).toBeNull();
  });

  it('şeritte yalnız karar: seçilenin gecikmesi firma adı olmadan; bütün teklifler geçse tek cümlede', () => {
    const r = talep({ quotes: [Q1, Q2], award: karar('q2'), needDate: '2026-12-27' });
    expect(serit(kur(r))).toContain('Seçilen teklif istenen terminden 2 gün geç');
    const hepsi = serit(kur({ ...r, needDate: '2026-12-25' }));
    expect(hepsi).toContain('Seçilen teklif istenen terminden 4 gün geç; yetişen teklif yok');
    expect(hepsi.some((t) => t.includes('Deneme'))).toBe(false);
    // Yalnız seçilmeyen teklif geçse şeritte termin uyarısı yoktur.
    expect(serit(kur({ ...r, award: karar('q1') })).some((t) => t.includes('geç'))).toBe(false);
  });

  it('puanlar eşitken öneri uyarısı ve "önerilen" işareti çıkmaz; hangisi seçilirse seçilsin aynı cümle', () => {
    const es = [Q1, { ...Q1, id: 'q2', supplierId: 'f2' }];
    for (const q of ['q1', 'q2']) {
      const k = kur(talep({ quotes: es, award: karar(q) }));
      expect(serit(k).filter((t) => t.startsWith('Puanlar eşit'))).toHaveLength(1);
      expect(serit(k).some((t) => t.includes('Önerilen'))).toBe(false);
      expect(k.querySelector('.sa-oi-uyari')).toBeNull();
      expect(metin(hucre(k, 'Toplam puan', 1))).toMatch(/aynı$/);
    }
  });

  it('ölçüt katkıları toplam puanı verir; ağırlık adı ve payı satırda, verisi olmayan ölçüt "veri yok"', () => {
    const k = kur(talep({ quotes: [Q1, Q2], award: karar('q2') }));
    const sayi = (e: Element) => Number(e.firstChild!.textContent!.replace(',', '.'));
    for (const i of [0, 1]) {
      const katki = [...k.querySelectorAll('tr.sa-oi-puan')].map((tr) => tr.querySelectorAll('td:not(.sa-oi-miktar)')[i]!).filter((td) => metin(td) !== 'veri yok').map(sayi);
      expect(Math.abs(katki.reduce((a, b) => a + b, 0) - sayi(hucre(k, 'Toplam puan', i).querySelector('b')!))).toBeLessThanOrEqual(0.2);
    }
    expect(metin(satir(k, 'Tedarikçi performansı').querySelector('th'))).toMatch(/%\d+/);
    expect(metin(hucre(k, 'Tedarikçi performansı', 0))).toBe('veri yok');
    expect(metin(k.querySelector('.sa-oi-puan-baslik'))).toMatch(/Ağırlık: .+; verisi olmayan/);
  });

  it('kalemin son alışı ve seçilen fiyatın ona göre değişimi; başka alışı yoksa satır yok', () => {
    const r = talep({ items: [{ ...KALEMLER[0]!, materialId: 'm1' }, KALEMLER[1]!] });
    kur(r);
    S.materials = { m1: { id: 'm1', name: 'Deneme rulman', aliases: [] } as never };
    const eski = talep({ id: 'b', no: 'T-b', status: 'received', items: [{ ...KALEMLER[0]!, id: 'e1', materialId: 'm1' }],
      quotes: [{ ...teklif('eq', 'f2', { e1: 80 }), date: '2026-08-01' }],
      award: { mode: 'single', quoteId: 'eq', reason: '', by: '', decidedAt: '2026-08-02', approvals: [{ id: 'o9', at: 1, by: '9', name: 'Deneme', decision: 'approved', note: '' }] } });
    S.requests = { a: r, b: eski };
    bump();
    const k = document.createElement('div');
    k.innerHTML = viewApproval(r);
    const son = [...k.querySelectorAll('.sa-oi-son-alis')];
    expect(son).toHaveLength(1);
    expect(son[0]!.closest('tr')!.dataset['kalem']).toBe('k1');
    expect(metin(son[0])).toMatch(/^son alış 80,00 ₺ \+6,3%$/);
  });

  it('termini girilmemiş teklifte gün, tarih ve rozet uydurulmaz', () => {
    const k = kur(talep({ quotes: [Q1, { ...Q2, leadDays: null }], award: karar('q1'), needDate: '2026-12-27' }));
    expect(metin(hucre(k, 'Termin', 1))).toBe('–');
    expect(metin(hucre(k, 'Teslim tarihi', 1))).toBe('–');
  });

  it('rozet ekranda yazan yuvarlanmış sayıların farkıdır', () => {
    // Ham fark 1,2; ekranda 101 ve 99 yazar.
    const tek = (id: string, f: string, b: number) => ({ ...teklif(id, f, { k1: b }), payDays: 0 });
    const k = kur(talep({ items: [{ ...KALEMLER[0]!, qty: 1 }], quotes: [tek('q1', 'f1', 100.6), tek('q2', 'f2', 99.4)], award: karar('q1') }));
    expect(metin(hucre(k, 'Teklif toplamı', 0))).toBe('101 ₺');
    expect(metin(hucre(k, 'Teklif toplamı', 1))).toMatch(/^99 ₺ 2 ₺/);
  });

  it('bölünmüş kararda fark yalnız kalem satırında, o kalemde seçilen teklife göre', () => {
    const k = kur(talep({ award: { mode: 'split', quoteId: null, splits: { k1: 'q1', k2: 'q2' }, reason: '', by: '', decidedAt: '2026-09-02', approvals: [] } }));
    expect(k.querySelectorAll('tfoot .sa-oi-fark, tfoot .sa-oi-fark-ayni')).toHaveLength(0);
    expect(k.querySelectorAll('tbody .sa-oi-fark')).toHaveLength(2);
    expect(metin(k.querySelector('.sa-oi-fark-notu'))).toContain('Karar bölünmüş');
  });

  it('eksik kalemli teklifte toplam ve net maliyet rozetsiz; kalem satırındaki rozet kalır', () => {
    const k = kur(talep({ quotes: [Q1, { ...Q2, prices: { k1: 80 } }], award: karar('q1') }));
    expect(metin(hucre(k, 'Teklif toplamı', 1))).toContain('eksik kalemli: 1 kaleme teklif yok');
    for (const ad of ['Teklif toplamı', 'Net bugünkü maliyet']) expect(hucre(k, ad, 1).querySelector('.sa-oi-fark, .sa-oi-fark-ayni')).toBeNull();
    expect(k.querySelectorAll('tbody .sa-oi-fark')).toHaveLength(1);
  });

  it('toplam aynıyken uzun vade net maliyette ucuzdur', () => {
    const k = kur(talep({ quotes: [Q1, Q2], award: karar('q1') }));
    expect(metin(hucre(k, 'Teklif toplamı', 1))).toMatch(/aynı$/);
    expect(metin(hucre(k, 'Net bugünkü maliyet', 1))).toMatch(/ucuz$/);
  });

  it('puan hücresindeki çarpım yazılan katkıyı verir', () => {
    const k = kur(talep({ quotes: [Q1, Q2], award: karar('q2') }));
    const n = (s: string) => Number(s.replace(',', '.'));
    for (const td of k.querySelectorAll('tr.sa-oi-puan td:not(.sa-oi-miktar)')) {
      const m = /^([\d,]+) ([\d,]+) × %([\d,]+)$/.exec(metin(td));
      if (m) expect(Math.abs(n(m[2]!) * n(m[3]!) / 100 - n(m[1]!))).toBeLessThanOrEqual(0.15);
      else expect(metin(td)).toBe('veri yok');
    }
  });

  it('önerilen seçilmediyse iki puan yazılır; yalnız 3 puandan yakınsa "puanlar yakın"', () => {
    const q = (id: string, f: string, b: number) => ({ ...teklif(id, f, { k1: b, k2: b }), payDays: 0 });
    const cumle = (b: number) => serit(kur(talep({ quotes: [q('q1', 'f1', 100), q('q2', 'f2', b)], award: karar('q2') }))).find((t) => t.startsWith('Önerilen'));
    expect(cumle(101)).toMatch(/^Önerilen teklif seçilmedi: puanı [\d,]+, seçilenin [\d,]+ \(puanlar yakın\)$/);
    expect(cumle(140)).toMatch(/seçilenin [\d,]+$/);
  });

  it('avans ve garanti farkı: az avans ve uzun garanti yeşil', () => {
    const k = kur(talep({ quotes: [{ ...Q1, advancePct: 40, warrantyMonths: 12 }, { ...Q2, advancePct: 0, warrantyMonths: 24 }], award: karar('q1') }));
    const f = (ad: string) => [...hucre(k, ad, 1).querySelectorAll('.sa-oi-fark')].map((x) => [metin(x), x.classList.contains('good')]);
    expect(f('Ödeme')).toContainEqual(['%40 az avans', true]);
    expect(f('Garanti')).toEqual([['12 ay uzun', true]]);
  });

  it('garantisi girilmemiş teklifte rozet uydurulmaz: ötekinde ya da seçilende boş', () => {
    const quotes = [{ ...Q1, warrantyMonths: 12 }, Q2];
    for (const [secilen, yazilar] of [['q1', ['12 ay', '–']], ['q2', ['–', '12 ay']]] as const) {
      const k = kur(talep({ quotes, award: karar(secilen) }));
      expect([0, 1].map((i) => metin(hucre(k, 'Garanti', i)))).toEqual(yazilar);
    }
  });

  it('seçilen teklif değerlendirme dışındaysa rozet de rozet notu da yok', () => {
    const k = kur(talep({ quotes: [Q1, { ...Q1, id: 'q3', supplierId: 'f1' }, { ...Q2, compliant: false }], award: karar('q2') }));
    expect(k.querySelector('.sa-oi-fark, .sa-oi-fark-ayni, .sa-oi-fark-notu')).toBeNull();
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
