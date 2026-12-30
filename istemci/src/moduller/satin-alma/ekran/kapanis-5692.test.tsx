import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, within } from '@testing-library/react';
import type { PurchaseRequest, Quote, Supplier } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, V, bump } from '../merkez/store.ts';
import { durumAdi, panoSayilari, siparisListesi } from '../merkez/calc.ts';
import { bildirimYoluKur, eylemCalistir } from '../merkez/ui.ts';
import { logoDurumu, render, siparisSayfasiVerisi } from '../merkez/views.ts';
import { ekranCiz, ekranKaldir, talepSatiri, testOturumuYaz, YAZAN_OTURUM } from '../merkez/test-ekrani.ts';
import { addDays, todayStr } from '../merkez/util.ts';
import { tabloTercihleriniSifirla } from '../../../ortak/veri/tablo-tercihi.ts';
import { csvIndir } from '../../../ortak/veri/csv.ts';

vi.mock('../../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));

// 5692: kalanı kapatılan sipariş listede, sayfasında ve CSV'de "Geldi" ya da "Bekleniyor" yazmaz; açık ve geciken sayısına girmez.
const BUGUN = todayStr(), gun = (n: number) => addDays(BUGUN, n);
const logo = (ek: object = {}) => ({ durum: 'gonderildi', kayitNo: '900', hata: null, iptalDurumu: null, iptalHata: null, kapatmaDurumu: null, kapatmaHata: null, bekletmeIstegi: null, bekletmeDurumu: null, bekletmeHata: null, logodanAlindi: false, ...ek }) as never;
const KAPALI = (hal: string, hata: string | null = null) => logo({ kapatmaDurumu: hal, kapatmaHata: hata });
const teklif = (id: string, fiyatlar: Record<string, number>): Quote => ({ id, supplierId: 'f1', supplierName: 'ORN Tedarik', date: gun(-20), validUntil: '', currency: 'TRY', fxRate: null, prices: fiyatlar, discountPct: 0, shipping: 0, otherCost: 0,
  deliveryTerm: '', deliveryIncluded: true, leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '' });
const kalem = (id: string) => ({ id, materialId: null, name: `ORN ${id}`, spec: '', qty: 10, unit: 'adet' });
const satir = (id: number, itemId: string, quoteId: string, received: number | null) => ({ id, itemId, quoteId, qty: 10, unit: 'adet', received });
const tek = (id: string, no: string, status: PurchaseRequest['status'], received: number | null, siparis: object, statu?: PurchaseRequest['statu']): PurchaseRequest => ({
  id, no: `ST-${no}`, title: `ORN ${no}`, department: '', requester: '', priority: 'normal', needDate: '', notes: '', status, statu, items: [kalem('k1')], rfqs: [], quotes: [teklif('q1', { k1: 100 })], log: [], createdAt: 1,
  award: { mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: gun(-20), orderNo: no, orderDate: gun(-15), expectedDate: gun(-3), lines: [satir(1, 'k1', 'q1', received)], logo: logo(), ...siparis } } as PurchaseRequest);
// gelmedi: hiç gelmeden kapatıldı, Logo cevabı beklenir. kismi: 5 / 10 geldi, Logo hata verdi. geldi: tam geldi. bolunmus: qa kapalı, qb açık ve gecikmiş.
function kur(): void {
  document.body.innerHTML = '<div class="sa-kok" data-sa-merkez><div id="modal-root"></div><div id="market"></div><div id="gres"></div><main id="main"></main></div>';
  S.requests = {
    gelmedi: tek('gelmedi', 'SP-ORN-1', 'received', null, { kapanis: 'gelmeden', logo: KAPALI('bekliyor') }, 'gelmeden_kapatildi'),
    kismi: { ...tek('kismi', 'SP-ORN-2', 'received', 5, { kapanis: 'kalani', deliveredDate: gun(-5), logo: KAPALI('hata', 'ORN Logo kapalı') }, 'kalani_kapatildi'),
      log: [{ id: 'l1', at: Date.parse(`${gun(-1)}T09:00:00Z`), by: 'ORN', t: 'Sipariş SP-ORN-2 kalanı kapatıldı: ORN gerekçe' }] },
    geldi: tek('geldi', 'SP-ORN-3', 'received', 10, { deliveredDate: gun(-4) }, 'karsilandi'),
    bolunmus: { ...tek('bolunmus', 'x', 'ordered', null, {}, 'sipariste'), items: [kalem('k1'), kalem('k2')], quotes: [teklif('qa', { k1: 100 }), teklif('qb', { k2: 100 })],
      award: { mode: 'split', quoteId: null, splits: { k1: 'qa', k2: 'qb' }, reason: '', by: '', decidedAt: gun(-20), lines: [satir(1, 'k1', 'qa', null), satir(2, 'k2', 'qb', null)],
        orders: { qa: { orderNo: 'SP-ORN-4', orderDate: gun(-15), expectedDate: gun(-3), kapanis: 'gelmeden', logo: KAPALI('gonderildi') }, qb: { orderNo: 'SP-ORN-5', orderDate: gun(-15), expectedDate: gun(-2), logo: logo() } } } } as PurchaseRequest,
  };
  S.suppliers = { f1: { id: 'f1', name: 'ORN Tedarik', categories: [] } as unknown as Supplier };
  S.settings = { ...DEFAULT_SETTINGS };
  S.ready = true;
  bump();
}
afterEach(() => { ekranKaldir(); testOturumuYaz(null); localStorage.clear(); tabloTercihleriniSifirla(); S.ready = false; S.requests = {}; V.siparis = null; document.body.innerHTML = ''; });
const liste = (durum: string) => { V.page = 'orders'; V.id = null; V.tab = null; render(); return ekranCiz(`/satin-alma/siparisler?durum=${durum}`); };
const hucre = (k: HTMLElement, id: string, baslik: string) => talepSatiri(k, id)!.querySelector(`td[data-baslik="${baslik}"]`)?.textContent;
const satirlar = (k: HTMLElement) => [...k.querySelectorAll('tbody tr[data-satir]')].map((tr) => tr.getAttribute('data-satir')).sort();

describe('5692 kalanı kapatılan sipariş', () => {
  it('liste: rozet ve gelen miktar; Logo cevabı beklenirken ya da hata varken de aynı; Logo bilgisi ayrı yazar; tam gelen ve açık değişmez', () => {
    kur();
    const k = liste('hepsi');
    expect(['gelmedi:q1', 'kismi:q1', 'geldi:q1', 'bolunmus:qa', 'bolunmus:qb'].map((id) => hucre(k, id, 'Durum'))).toEqual(['Gelmeden kapatıldı', 'Kalanı kapatıldı5 / 10 geldi', 'Geldi', 'Gelmeden kapatıldı', 'Bekleniyor']);
    expect(['gelmedi:q1', 'kismi:q1'].map((id) => hucre(k, id, 'Logo'))).toEqual([expect.stringContaining("Kapatma Logo'ya gidiyor"), expect.stringContaining('Kapatma hatası')]);
    expect(['gelmedi:q1', 'kismi:q1', 'geldi:q1', 'bolunmus:qb'].map((id) => hucre(k, id, 'Kalan'))).toEqual(['10 adet, kapatıldı', '5 adet, kapatıldı', '0 adet', '10 adet']);
    expect(hucre(k, 'bolunmus:qa', 'Logo')).toContain("Logo'da kapatıldı");
    fireEvent.click(talepSatiri(k, 'kismi:q1')!.querySelector('.sa-sp-logo-dugme')!);
    expect(within(document.body).getByRole('dialog').textContent).toContain('ORN Logo kapalı');
  });
  it('Açık ve Geciken süzgeci, pano sayıları yalnız malı beklenen siparişi sayar; kapatılan Tamamlanan altındadır', () => {
    kur();
    const s = siparisListesi(BUGUN);
    expect(s.filter((x) => x.gecikme !== null).map((x) => x.anahtar)).toEqual(['bolunmus:qb']);
    expect([satirlar(liste('acik')), satirlar(liste('geciken'))]).toEqual([['bolunmus:qb'], ['bolunmus:qb']]);
    expect(satirlar(liste('tamam'))).toEqual(['bolunmus:qa', 'geldi:q1', 'gelmedi:q1', 'kismi:q1']);
    const p = panoSayilari(BUGUN);
    expect(p).toMatchObject({ acikSiparis: 1, acikSiparisTalep: 1, gecikenTeslim: 1, gecikenTalep: 1, acikSiparisTutari: 1000 });
  });
  it('CSV ekrandaki metni taşır; değerlendirme bekleyen kapatılmış siparişte iki bilgi de yazar', () => {
    kur();
    const puanli = S.requests['bolunmus']!.award!.orders!['qa']! as { degerlendirme?: unknown };
    puanli.degerlendirme = { bekliyor: true, kayit: null, oneri: { termin: null, kalite: null } };
    bump();
    const k = liste('hepsi');
    fireEvent.click(within(k).getByRole('button', { name: 'CSV dışa aktar' }));
    const [, basliklar, veri] = vi.mocked(csvIndir).mock.lastCall!;
    const al = (no: string) => veri.find((x) => x[basliklar.indexOf('Sipariş no')] === no)![basliklar.indexOf('Durum')];
    expect(['SP-ORN-1', 'SP-ORN-2', 'SP-ORN-3', 'SP-ORN-4', 'SP-ORN-5'].map(al)).toEqual(['Gelmeden kapatıldı', 'Kalanı kapatıldı, 5 / 10 geldi', 'Geldi', 'Gelmeden kapatıldı · Değerlendirme bekliyor', 'Bekleniyor']);
    expect(hucre(k, 'bolunmus:qa', 'Durum')).toBe('Gelmeden kapatıldı Değerlendirme bekliyor');
  });
  it('siparişin sayfası: rozet, teslim kartları ve hareket kapanışı yazar; "Tamamlandı", "Teslim edildi" ve gecikme yok', () => {
    kur();
    testOturumuYaz(YAZAN_OTURUM);
    V.page = 'request'; V.id = 'kismi'; V.tab = 'order'; V.siparis = 'q1'; V.siparisSekme = 'hareketler' as never;
    render();
    const m = ekranCiz().textContent ?? '';
    expect(m).toContain('Kalanı kapatıldı');
    expect(m).toContain('5 / 10 geldi');
    expect(m).toContain('Artık beklenmiyor');
    expect(m).not.toMatch(/Tamamlandı|Teslim edildi|Teslim tamamlandı|gecikti|Teslim alındı/);
  });
  it('siparişin aşama şeridi: kısmi gelen Teslim adımında kapanışı yazar; hiç gelmeyen orada durur, kalite ve fatura beklenmez', () => {
    kur();
    testOturumuYaz(YAZAN_OTURUM);
    const serit = (id: string) => { V.page = 'request'; V.id = id; V.tab = 'order'; V.siparis = 'q1'; render(); return [...ekranCiz().querySelectorAll('.tc-asamalar li')].map((x) => `${x.textContent ?? ''}|${/tc-asama-(bitti|sirada|bekliyor|durdu)/.exec(x.className)![1]!}`); };
    expect(serit('kismi')[1]).toBe('TeslimKalanı kapatıldı|bitti');
    ekranKaldir();
    expect(serit('gelmedi').slice(1)).toEqual(['TeslimGelmeden kapatıldı|durdu', 'KaliteYapılmadı|bekliyor', 'FaturaYapılmadı|bekliyor']);
  });
  it('hareket satırı ve Logo rozeti kapanışın türünü yanlış söylemez', () => {
    kur();
    const r = S.requests['gelmedi']!;
    r.log = [{ id: 'l1', at: Date.parse(`${gun(-1)}T09:00:00Z`), by: 'ORN', t: 'Sipariş SP-ORN-1 kalanı kapatıldı: ORN gerekçe' }] as never;
    r.award!.logo = KAPALI('gonderildi');
    const hareketler = (id: string) => siparisSayfasiVerisi(S.requests[id]!, 'q1')!.bolumler.find((b) => b.anahtar === 'hareketler')!.icerik;
    expect(hareketler('gelmedi')).toContain('Gelmeden kapatıldı');
    expect(hareketler('gelmedi')).not.toContain('Kalanı kapatıldı');
    expect(hareketler('kismi')).toContain('Kalanı kapatıldı');
    expect(logoDurumu(r.award!.logo)?.metin).toBe('Logo: kapatıldı (900)');
  });
  it('talebin merkezdeki durum adı kapanışı yazar; tam gelen ve açık talep değişmez', () => {
    kur();
    expect(['gelmedi', 'kismi', 'geldi', 'bolunmus'].map((id) => durumAdi(S.requests[id]!))).toEqual(['Gelmeden kapatıldı', 'Kısmi geldi, kalanı kapatıldı', 'Teslim alındı', 'Sipariş verildi']);
  });
});

describe('5692 kapatma penceresi', () => {
  const pencere = () => document.querySelector<HTMLElement>('#modal-root [role="dialog"], #modal-root .modal');
  const ac = (qid?: string) => { V.page = 'request'; V.id = 'bolunmus'; V.tab = 'order'; eylemCalistir('order-close', qid === undefined ? {} : { qid }); };
  it('açılan siparişin penceresi açılır; seçim değişince başlık, kalemler ve düğme değişir, yazılan gerekçe durur', () => {
    kur();
    testOturumuYaz(YAZAN_OTURUM);
    const r = S.requests['bolunmus']!;
    r.award!.orders!['qa'] = { ...r.award!.orders!['qa']!, kapanis: null, logo: logo() };
    r.kalemEmirleri = [{ kalemId: 'k2', emirNo: 'ORN-UE-7', hal: 'acik' }];
    ac('qb');
    const oku = () => [pencere()!.querySelector('h2')!.textContent, [...pencere()!.querySelectorAll('tbody tr')].map((x) => x.children[1]!.textContent), pencere()!.querySelector('#cl-kapat')!.textContent, pencere()!.querySelector('.sa-kapat-uyari')?.textContent ?? null];
    expect(oku()).toEqual(['SP-ORN-5 kalanını kapat', ['ORN k2'], 'SP-ORN-5 kalanını kapat', 'ORN-UE-7 için 10 adet gelmeyecek; yeniden alınması gerekir.']);
    expect(pencere()!.textContent).toContain('Bu işlem geri alınamaz.');
    expect(document.activeElement).toBe(pencere()!.querySelector('h2'));
    pencere()!.querySelector<HTMLInputElement>('#cl-reason')!.value = 'ORN gerekçe';
    const secim = pencere()!.querySelector<HTMLSelectElement>('#cl-order')!;
    secim.value = 'qa';
    secim.dispatchEvent(new Event('change', { bubbles: true }));
    expect(oku()).toEqual(['SP-ORN-4 kalanını kapat', ['ORN k1'], 'SP-ORN-4 kalanını kapat', null]);
    expect(pencere()!.querySelector<HTMLInputElement>('#cl-reason')!.value).toBe('ORN gerekçe');
  });
  it('kapatılmış siparişten istenince pencere açılmaz, öteki sipariş önerilmez', () => {
    kur();
    testOturumuYaz(YAZAN_OTURUM);
    const bildir = vi.fn();
    bildirimYoluKur({ bildir } as never);
    ac('qa');
    bildirimYoluKur(null);
    expect(pencere()).toBeNull();
    expect(bildir.mock.lastCall?.[1]).toBe('SP-ORN-4 zaten kapatılmış.');
  });
});
