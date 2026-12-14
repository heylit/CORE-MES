import { afterEach, describe, expect, it } from 'vitest';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, bump } from './store.ts';
import './ui.ts';
import { talepYonu } from './bagla.ts';
import { setYazabilirKisi } from './roles.ts';
import { ayrintiliKararHTML, talepGovdesi } from './views.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import type { PurchaseRequest } from './tipler.ts';

// 4467 D4b: satın almacının talep sayfası sadedir (kalemler, öğrenilenler, geçmiş); teklif, karar ve onay teklif toplama
// sayfasında, sipariş pencerede ve siparişin sayfasındadır. Veriler uydurmadır (ORN-).
let sira = 0;
const talep = (status: PurchaseRequest['status'], ek: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  id: `t-sade-${String(++sira)}`, no: 'ST-ORN-4467', title: 'ORN talep', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status,
  items: [{ id: 'k1', name: 'ORN kalem A', spec: '', qty: 10, unit: 'adet' }], quotes: [], rfqs: [], log: [], ...ek,
} as unknown as PurchaseRequest);
const ciz = (r: PurchaseRequest): HTMLElement => {
  S.settings = { ...DEFAULT_SETTINGS }; S.requests = { [r.id]: r }; S.ready = true; V.page = 'request'; V.id = r.id; bump();
  const el = document.createElement('div');
  el.innerHTML = talepGovdesi(r);
  return el;
};
const teklif = (id: string, sup: string, fiyat: number) => ({ id, supplierId: sup, supplierName: `ORN T${sup}`, date: '2026-10-05', currency: 'TRY', payDays: 30, prices: { k1: fiyat } });
const onay = (decision: 'approved' | 'rejected') => ({ award: { mode: 'single', quoteId: 'qa', approvals: [{ decision, by: 'ORN onaylayan', at: '2026-10-06' }] } as never });
const duzenle = (el: HTMLElement) => [...el.querySelectorAll('[data-act="edit-request"]')].map((b) => b.textContent);

afterEach(() => { V.tab = null; V.id = null; S.requests = {}; S.ready = false; setYazabilirKisi(true); });

describe('4467 D4b sade talep sayfası', () => {
  it('adım ve bölüm yok: kalemler ve geçmiş tek gövdede', () => {
    const el = ciz(talep('eval', { quotes: [teklif('qa', '41', 10)] as never }));
    expect(el.querySelector('.sa-sade-talep')?.getAttribute('data-sec')).toBe('items');
    expect(el.querySelectorAll('[data-tek-bolum], [data-tek-teklif-kok], .sa-tek-karar')).toHaveLength(0);
    expect(el.textContent).toContain('ORN kalem A');
    expect(el.querySelector('[data-sa-gecmis] h2')?.textContent).toBe('Geçmiş');
  });

  it('Kalemleri düzenle yalnız yazana, teklif gelmeden ve iptal olmayan talepte', () => {
    expect(duzenle(ciz(talep('draft')))).toEqual(['Kalemleri düzenle']);
    expect(duzenle(ciz(talep('rfq')))).toEqual(['Kalemleri düzenle']);
    expect(duzenle(ciz(talep('eval', { quotes: [teklif('qa', '41', 10)] as never })))).toEqual([]);
    expect(duzenle(ciz(talep('cancelled')))).toEqual([]);
    expect(ciz(talep('rfq')).querySelector('.sa-kalem-duzenle')).not.toBeNull();
    setYazabilirKisi(false);
    expect(duzenle(ciz(talep('draft')))).toEqual([]);
    // Okuyan kalem satırında "Teklifi düzenle" görmez.
    expect(ciz(talep('rfq')).querySelector('.sa-kalem-duzenle')).toBeNull();
  });

  it('öğrenilenler sipariş verilmiş talepte; yazan kaydeder, okuyan yalnız görür', () => {
    expect(ciz(talep('eval')).querySelector('[data-sa-ogrenilenler]')).toBeNull();
    const verilmis = () => talep('ordered', { award: { mode: 'single', quoteId: 'qa', approvals: [], lessons: 'ORN not' } as never });
    expect(ciz(verilmis()).querySelector('[data-sa-ogrenilenler] [data-act="save-lessons"]')).not.toBeNull();
    setYazabilirKisi(false);
    const el = ciz(verilmis());
    expect(el.querySelector('[data-sa-ogrenilenler] [data-act="save-lessons"]')).toBeNull();
    expect(el.querySelector('[data-sa-ogrenilenler]')?.textContent).toContain('ORN not');
  });

  it('katlı ayrıntılı karşılaştırmada ikinci karar çubuğu (gerekçe, Onaya gönder) yok; karar teklif tablosunun seçim kartındadır', () => {
    S.suppliers = { '41': { id: '41', name: 'ORN T41' }, '42': { id: '42', name: 'ORN T42' } } as never;
    const r = talep('eval', { quotes: [teklif('qa', '41', 10), teklif('qb', '42', 12)] as never });
    ciz(r);
    const el = document.createElement('div');
    el.innerHTML = ayrintiliKararHTML(r);
    expect(el.querySelector('[data-sa-karar-matrisi]')).not.toBeNull();
    expect(el.querySelectorAll('[data-kr-cubuk], [data-kr-gerekce], [data-act="kr-gonder"]')).toHaveLength(0);
    expect(ayrintiliKararHTML(talep('rfq'))).toBe('');
  });
});

describe('4467 D4b talebin gideceği yer (talepYonu)', () => {
  it('bölüme ve talebin durumuna göre', () => {
    const t = talep('eval');
    // Teklif toplama sayfasında talep yerinde açılır.
    expect(talepYonu(t, 'items', true)).toBeNull();
    // Kalemler, geçmiş ve öğrenilenler ile iptal talep sade sayfada.
    expect(talepYonu(t, 'items', false)).toBe('talep');
    expect(talepYonu(t, 'log', false)).toBe('talep');
    expect(talepYonu(talep('ordered'), 'lessons', false)).toBe('talep');
    expect(talepYonu(talep('cancelled'), 'rfq', false)).toBe('talep');
    // Sipariş verilmiş talep siparişin sayfasında.
    expect(talepYonu(talep('ordered'), null, false)).toBe('siparis');
    expect(talepYonu(talep('received'), 'compare', false)).toBe('siparis');
    // Teklif, karşılaştırma ve benzetim bölümleri ile teklif ve değerlendirme durumu teklif toplamada.
    for (const b of ['rfq', 'quotes', 'compare', 'sim']) expect(talepYonu(talep('draft'), b, false)).toBe('toplama');
    expect(talepYonu(talep('rfq'), null, false)).toBe('toplama');
    expect(talepYonu(t, null, false)).toBe('toplama');
    // Onayda: onaylanmış ve siparişi verilecek karar sipariş penceresi; bekleyen onay teklif toplamadaki onay bölümü.
    expect(talepYonu(talep('approval', onay('approved')), null, false)).toBe('pencere');
    expect(talepYonu(talep('approval', { award: { mode: 'single', quoteId: 'qa', approvals: [] } as never }), null, false)).toBe('toplama');
    // Taslak (bölümsüz) sade sayfada.
    expect(talepYonu(talep('draft'), null, false)).toBe('talep');
  });
});
