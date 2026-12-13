import { afterEach, describe, expect, it } from 'vitest';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, bump } from './store.ts';
import './ui.ts';
import { tekBolumAcKapa, tekBolumAcik, tekBolumu, tekSayfaHTML } from './views.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import type { PurchaseRequest } from './tipler.ts';

// 4438 b: talep sayfası adımsız tek sayfa; bölümlerin hâli talebin adımından, açık bölüm talebin bulunduğu bölüm ve gelinen adım.
// Veriler uydurmadır (ORN-).
let sira = 0;
const talep = (status: PurchaseRequest['status'], ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: `t-ts-${String(++sira)}`, no: 'ST-ORN-4438', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status,
  items: [{ id: 'k1', name: 'ORN kalem A', spec: '', qty: 10, unit: 'adet' }], quotes: [], rfqs: [], log: [], ...ek,
} as unknown as PurchaseRequest);
const ciz = (r: PurchaseRequest): HTMLElement => {
  S.settings = { ...DEFAULT_SETTINGS }; S.requests = { [r.id]: r }; S.ready = true; V.page = 'request'; V.id = r.id; bump();
  const el = document.createElement('div');
  el.innerHTML = tekSayfaHTML(r);
  return el;
};
const haller = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('[data-tek-bolum]')].map((b) => `${b.dataset.tekBolum ?? ''}:${b.dataset.hal ?? ''}${b.hasAttribute('data-acik') ? '+' : ''}`);

afterEach(() => { V.tab = null; V.id = null; S.requests = {}; });

describe('4438 b tek sayfa bölümleri', () => {
  it('bölüm hâlleri talebin adımından: biten, şimdiki (açık), gelinmemiş; Geçmiş her zaman açılır', () => {
    expect(haller(ciz(talep('draft')))).toEqual(['kalemler:bitti', 'teklifler:simdi+', 'onay:bekliyor', 'siparis:bekliyor', 'teslim:bekliyor', 'gecmis:gecmis']);
    expect(haller(ciz(talep('eval')))).toEqual(['kalemler:bitti', 'teklifler:simdi+', 'onay:bekliyor', 'siparis:bekliyor', 'teslim:bekliyor', 'gecmis:gecmis']);
    expect(haller(ciz(talep('approval', { award: { mode: 'single', approvals: [] } as never })))).toEqual(['kalemler:bitti', 'teklifler:bitti', 'onay:simdi+', 'siparis:bekliyor', 'teslim:bekliyor', 'gecmis:gecmis']);
    expect(haller(ciz(talep('received')))).toEqual(['kalemler:bitti', 'teklifler:bitti', 'onay:bitti', 'siparis:bitti', 'teslim:bitti+', 'gecmis:gecmis']);
    // Kalemsiz taslakta sıra kalem eklemekte; iptal talepte bütün bölümler okunur, şimdiki yok.
    expect(haller(ciz(talep('draft', { items: [] })))).toEqual(['kalemler:simdi+', 'teklifler:bekliyor', 'onay:bekliyor', 'siparis:bekliyor', 'teslim:bekliyor', 'gecmis:gecmis']);
    expect(haller(ciz(talep('cancelled')))).toEqual(['kalemler:bitti+', 'teklifler:bitti', 'onay:bitti', 'siparis:bitti', 'teslim:bitti', 'gecmis:gecmis']);
  });

  it('katlı ayrıntılı karşılaştırmada ikinci karar çubuğu (gerekçe, Onaya gönder) yok; karar teklif tablosunun seçim kartındadır', () => {
    const q = (id: string, sup: string, fiyat: number) => ({ id, supplierId: sup, supplierName: `ORN T${sup}`, date: '2026-10-05', currency: 'TRY', payDays: 30, prices: { k1: fiyat } });
    S.suppliers = { '41': { id: '41', name: 'ORN T41' }, '42': { id: '42', name: 'ORN T42' } } as never;
    V.tab = 'compare';
    const el = ciz(talep('eval', { quotes: [q('qa', '41', 10), q('qb', '42', 12)] as never }));
    const kat = el.querySelector<HTMLDetailsElement>('details.sa-tek-karar')!;
    expect(kat.open).toBe(true);
    expect(kat.querySelector('.sa-kr-tablo, table')).not.toBeNull();
    expect(el.querySelectorAll('[data-kr-cubuk], [data-kr-gerekce], [data-act="kr-gonder"]')).toHaveLength(0);
  });

  it('gelinmemiş bölüm düğme değil, ne zaman açılacağını yazar; ulaşılmış bölümün başlığı aç/kapa düğmesidir', () => {
    const el = ciz(talep('eval'));
    const bas = (k: string) => el.querySelector<HTMLElement>(`[data-tek-bolum="${k}"] h2 .sa-tek-bas`)!;
    expect(bas('onay').tagName).toBe('SPAN');
    expect(bas('onay').textContent).toContain('seçim onaya gönderilince');
    expect(bas('siparis').textContent).toContain('onaydan sonra');
    expect(bas('teslim').textContent).toContain('siparişten sonra');
    expect(bas('kalemler').tagName).toBe('BUTTON');
    expect(bas('kalemler').getAttribute('aria-expanded')).toBe('false');
    expect(bas('teklifler').getAttribute('aria-expanded')).toBe('true');
    // Teklif bölümünde 4442'nin teklif tablosu için yer tutucu (tablo React'tedir, ekran/TekSayfaTeklif.tsx).
    expect(el.querySelector('[data-tek-bolum="teklifler"] [data-tek-teklif-kok]')).not.toBeNull();
  });

  it('başlığa basmak bölümü açar ve kapatır; gelinen adımın bölümü de açılır, kapatılınca adım unutulur', () => {
    const r = talep('eval');
    ciz(r);
    expect(tekBolumAcik(r, 'kalemler')).toBe(false);
    tekBolumAcKapa(r, 'kalemler');
    expect(tekBolumAcik(r, 'kalemler')).toBe(true);
    tekBolumAcKapa(r, 'kalemler');
    expect(tekBolumAcik(r, 'kalemler')).toBe(false);
    V.tab = 'log';
    expect(tekBolumAcik(r, 'gecmis')).toBe(true);
    tekBolumAcKapa(r, 'gecmis');
    expect(V.tab).toBeNull();
    expect(tekBolumAcik(r, 'gecmis')).toBe(false);
  });

  it('adımdan bölüme: karar ve teklif adımları teklif bölümünde; "decision" talebin adımına göre onay, sipariş ya da teslim', () => {
    for (const a of ['rfq', 'quotes', 'compare', 'sim']) expect(tekBolumu(a)).toBe('teklifler');
    expect(tekBolumu('items')).toBe('kalemler');
    expect(tekBolumu('log')).toBe('gecmis');
    expect(tekBolumu('decision', talep('eval'))).toBe('onay');
    expect(tekBolumu('decision', talep('ordered'))).toBe('siparis');
    expect(tekBolumu('decision', talep('received'))).toBe('teslim');
  });
});
