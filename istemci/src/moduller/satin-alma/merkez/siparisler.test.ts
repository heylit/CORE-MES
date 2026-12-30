import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SiparisLogoOzetiCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { PurchaseRequest, Quote, Supplier } from './tipler.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, bump } from './store.ts';
import { SIPARIS_PENCERESI, siparisVerKapat } from './siparis-penceresi.ts';
import { siparisListesi } from './calc.ts';
import { degisiklikTaslagiKur } from './siparis-degistir.ts';
import { render } from './views.ts';
import { setRole } from './roles.ts';
import { ekranCiz, ekranKaldir, talepSatiri, testOturumuYaz } from './test-ekrani.ts';
import { addDays, fmtDate, setFiyatKilidi, todayStr } from './util.ts';
import { tabloTercihleriniSifirla } from '../../../ortak/veri/tablo-tercihi.ts';
import { csvIndir } from '../../../ortak/veri/csv.ts';

vi.mock('../../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));

const BUGUN = todayStr();
// 4418: durum sekme değil, araç satırında sayılı seçim.
// 4547: Durum açılır liste değil, sayılı çip grubudur (Talepler gibi).
const DURUM_ADI: Record<string, string> = { 'onaylandi': 'Onaylandı', 'degerlendirme': 'Değerlendirme bekliyor', 'acik': 'Açık', 'geciken': 'Geciken', 'hafta': 'Bu hafta gelecek', 'fasonda': 'Fasonda', 'fazla': 'Fazla olanlar', 'logo-fark': "Logo'da fark", 'tamam': 'Tamamlanan', 'hepsi': 'Tümü' };
const durumGrubu = (k: HTMLElement) => within(k).getByRole('group', { name: 'Durum' });
const secenekler = (k: HTMLElement) => within(durumGrubu(k)).getAllByRole('button').map((b) => b.textContent?.trim() ?? '');
const durumDugmesi = (k: HTMLElement, d: string) => within(durumGrubu(k)).getAllByRole('button').find((b) => (b.textContent?.trim() ?? '').replace(/ \d+$/, '') === DURUM_ADI[d])!;
const durumSec = (k: HTMLElement, d: string) => fireEvent.click(durumDugmesi(k, d));
const seciliDurum = (k: HTMLElement) => Object.keys(DURUM_ADI).find((d) => durumDugmesi(k, d)?.getAttribute('aria-pressed') === 'true');
const gun = (n: number) => addDays(BUGUN, n);
// Logo senkronu şeridi (4419 S1) kendi ucunu sorar; kapalı cevap. Özet sayımından şerit ve "Logo'da ara" durum istekleri ayrılır.
const AYNA_KAPALI = { durum: 'kapali', sonTur: null, acanKisi: null, durduNedeni: null, bugunAlinan: 0, alinamayanlar: [], sonAlinanlar: [] };
const ozetDisi = (a: string) => a !== '/api/logo/belge-arama-durumu' && !a.startsWith('/api/logo/ayna') && !a.startsWith('/api/profil/liste-gorunumleri');
function teklif(id: string, firma: string, fiyatlar: Record<string, number>): Quote {
  return {
    id, supplierId: firma, supplierName: `Deneme ${firma}`, date: gun(-20), validUntil: '', currency: 'TRY', fxRate: null,
    prices: fiyatlar, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true,
    leadDays: 10, payDays: 0, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
  };
}
const kalem = (id: string, ad: string, qty: number) => ({ id, materialId: null, name: ad, spec: '', qty, unit: 'adet' });
// t1: tek tedarikçi, tek kalem, 3 gün gecikmiş, 30/40 geldi. t2: iki tedarikçiye bölünmüş, biri bu hafta, biri teslim alındı.
// t3: teslim alınmış talep. t4: değerlendirmede (siparişi yok).
function kur(): void {
  document.body.innerHTML = '<div id="market"></div><div id="gres"></div><main id="main"></main>';
  const q1 = teklif('q1', 'f1', { k1: 100 });
  const qa = teklif('qa', 'f2', { k2: 50, k3: 10 }), qb = teklif('qb', 'f3', { k2: 60, k3: 5 });
  const q3 = teklif('q3', 'f1', { k4: 20 });
  const t = (id: string, no: string, title: string, status: PurchaseRequest['status'], items: PurchaseRequest['items'], quotes: Quote[], award: PurchaseRequest['award']): PurchaseRequest => ({
    id, no, title, department: '', requester: '', priority: 'normal', needDate: '', notes: '', status, items, rfqs: [], quotes, log: [], createdAt: 1, award,
  });
  S.requests = {
    t1: t('t1', 'ST-DEN-001', 'Deneme rulman', 'ordered', [kalem('k1', 'Deneme rulman 6204', 40)], [q1], {
      mode: 'single', quoteId: 'q1', reason: '', by: '', decidedAt: gun(-15), orderNo: 'SP-DEN-001', orderDate: gun(-13), expectedDate: gun(-3),
      lines: [{ id: 1, itemId: 'k1', quoteId: 'q1', qty: 40, unit: 'adet', received: 30 }],
      logo: { durum: 'hata', kayitNo: null, hata: 'Deneme hata', iptalDurumu: null, iptalHata: null, kapatmaDurumu: null, kapatmaHata: null, bekletmeIstegi: null, bekletmeDurumu: null, bekletmeHata: null } as never,
    }),
    t2: t('t2', 'ST-DEN-002', 'Deneme bölünmüş', 'ordered', [kalem('k2', 'Deneme kayış', 2), kalem('k3', 'Deneme pim', 100)], [qa, qb], {
      mode: 'split', quoteId: null, splits: { k2: 'qa', k3: 'qb' }, reason: '', by: '', decidedAt: gun(-5),
      orders: { qa: { orderNo: 'SP-DEN-002', orderDate: gun(-4), expectedDate: gun(2) }, qb: { orderNo: 'SP-DEN-003', orderDate: gun(-4), expectedDate: gun(-1), deliveredDate: gun(-1) } },
    }),
    t3: t('t3', 'ST-DEN-003', 'Deneme biten', 'received', [kalem('k4', 'Deneme somun', 5)], [q3], {
      mode: 'single', quoteId: 'q3', reason: '', by: '', decidedAt: gun(-40), orderNo: 'SP-DEN-004', orderDate: gun(-40), expectedDate: gun(-30), deliveredDate: gun(-31),
    }),
    t4: t('t4', 'ST-DEN-004', 'Deneme açık', 'eval', [kalem('k5', 'Deneme yağ', 1)], [], null),
  };
  S.suppliers = Object.fromEntries(['f1', 'f2', 'f3'].map((f) => [f, { id: f, name: `Deneme ${f}`, categories: [] } as unknown as Supplier]));
  S.settings = { ...DEFAULT_SETTINGS };
  S.ready = true;
  bump();
}
afterEach(() => { setFiyatKilidi(false); ekranKaldir(); testOturumuYaz(null); localStorage.clear(); tabloTercihleriniSifirla(); vi.unstubAllGlobals(); S.ready = false; S.siparisFasonlari = new Map(); setRole('buyer'); document.body.innerHTML = ''; });

describe('Siparişler (2430)', () => {
  it('her sipariş bir satır; gecikme, bu hafta, teslim ve gelen miktar merkezin verisinden', () => {
    kur();
    const l = siparisListesi(BUGUN);
    const bul = (no: string) => l.find((s) => s.orderNo === no)!;
    expect(l.map((s) => s.orderNo).sort()).toEqual(['SP-DEN-001', 'SP-DEN-002', 'SP-DEN-003', 'SP-DEN-004']);
    expect(bul('SP-DEN-001')).toMatchObject({ gecikme: 3, buHafta: false, tek: { gelen: 30, miktar: 40, birim: 'adet' }, tutar: 4000, tedarikci: 'Deneme f1' });
    expect(bul('SP-DEN-002')).toMatchObject({ gecikme: null, buHafta: true, kalem: 1, gelenKalem: 0, tutar: 100 });
    // Teslim alınmış sipariş termini geçmiş olsa da gecikmiş sayılmaz.
    expect(bul('SP-DEN-003')).toMatchObject({ gecikme: null, buHafta: false, teslim: gun(-1), gelenKalem: 1 });
  });

  it('5672: Emir durumu sütunu yalnız emri iptal edilmiş sipariş varken; bölünmüş talepte öteki tedarikçinin siparişine yazılmaz, CSV ekrandaki metin', () => {
    kur();
    const basliklar = (k: HTMLElement) => [...k.querySelectorAll('thead th')].map((b) => b.textContent?.trim() ?? '');
    const hucre = (k: HTMLElement, id: string) => talepSatiri(k, id)!.querySelector('td[data-baslik="Emir durumu"]')?.textContent;
    V.page = 'orders'; V.id = null; V.tab = null;
    render();
    expect(basliklar(ekranCiz()).some((b) => b.startsWith('Emir durumu'))).toBe(false);
    ekranKaldir();
    const t1 = S.requests['t1']!, t2 = S.requests['t2']!;
    S.requests['t1'] = { ...t1, items: [...t1.items, kalem('k9', 'Deneme keçe', 1), kalem('k10', 'Deneme emirsiz', 1)], iptalEmirler: [{ kalemId: 'k1', emirNo: 'UE-ORN-1' }], emirliKalemler: ['k1', 'k9'],
      award: { ...t1.award!, lines: [...t1.award!.lines!, { id: 2, itemId: 'k9', quoteId: 'q1', qty: 1, unit: 'adet', received: null }, { id: 3, itemId: 'k10', quoteId: 'q1', qty: 1, unit: 'adet', received: null }] } };
    S.requests['t2'] = { ...t2, iptalEmirler: [{ kalemId: 'k3', emirNo: 'UE-ORN-3' }], emirliKalemler: ['k2', 'k3'] };
    bump();
    render();
    const bul = (id: string) => siparisListesi(BUGUN).find((s) => s.anahtar === id)!.emirIptali;
    expect(bul('t1:q1')).toEqual({ iptal: 1, emirli: 2, emirler: ['UE-ORN-1'], bekleyenler: [{ no: 'SP-DEN-001', miktar: 10, birim: 'adet', termin: gun(-3) }], baskaBekleyen: true });
    expect([bul('t2:qa'), bul('t2:qb')], 'qb teslim alındı, qa nın kaleminin emri açık').toEqual([null, null]);
    const k = ekranCiz();
    expect([hucre(k, 't1:q1'), hucre(k, 't2:qa')]).toEqual(['Emri iptal: 1/2 kalem', '—Girilmemiş']);
    vi.mocked(csvIndir).mockClear();
    fireEvent.click(within(k).getAllByRole('button').find((b) => /CSV/.test(`${b.textContent ?? ''}${b.getAttribute('aria-label') ?? ''}`))!);
    const [, csvBaslik, veri] = vi.mocked(csvIndir).mock.lastCall!;
    const s = csvBaslik.indexOf('Emir durumu');
    expect(veri.map((x) => x[s]).sort()).toEqual(['', 'Emri iptal: 1/2 kalem']);
  });

  it('4921: ?durum= adresi (mini pano) o durumu seçili açar; bilinmeyen değerde varsayılan Açık kalır', () => {
    kur();
    V.page = 'orders'; V.id = null; V.tab = null;
    render();
    const satirlar = (k: HTMLElement) => [...k.querySelectorAll('tbody tr[data-satir]')].map((tr) => tr.getAttribute('data-satir'));
    const geciken = ekranCiz('/satin-alma/siparisler?durum=geciken');
    expect([seciliDurum(geciken), satirlar(geciken)]).toEqual(['geciken', ['t1:q1']]);
    // Kişi sonra başka durum seçebilir.
    durumSec(geciken, 'acik');
    expect(seciliDurum(geciken)).toBe('acik');
    const hafta = ekranCiz('/satin-alma/siparisler?durum=hafta');
    expect([seciliDurum(hafta), satirlar(hafta)]).toEqual(['hafta', ['t2:qa']]);
    expect(seciliDurum(ekranCiz('/satin-alma/siparisler?durum=late'))).toBe('acik');
  });

  it('varsayılan Açık: biten sipariş görünmez, son sipariş üstte (4812); Durum seçiminde her durumun sayısı; sayı kartı ve sekme yok', () => {
    kur();
    V.page = 'orders'; V.id = null; V.tab = null;
    render();
    const k = ekranCiz();
    const satirlar = [...k.querySelectorAll('tbody tr[data-satir]')].map((tr) => tr.getAttribute('data-satir'));
    expect(satirlar).toEqual(['t2:qa', 't1:q1']);
    expect(secenekler(k)).toEqual(['Onaylandı 0', 'Değerlendirme bekliyor 0', 'Açık 2', 'Geciken 1', 'Bu hafta gelecek 1', 'Tamamlanan 2', 'Tümü 4']);
    expect(k.querySelector('.sa-ekran-sayilar, [role="tablist"][aria-label="Sipariş durumu"]')).toBeNull();
    expect(k.textContent).toContain('3 gün gecikti');
    expect(k.textContent).toContain('30 / 40 adet');
    expect(talepSatiri(k, 't1:q1')!.querySelector('td[data-baslik="Kalan"]')?.textContent).toBe('10 adet');
    // Karar 2464: para birimi her yerde ₺.
    expect(k.textContent).toContain('4.000 ₺');
    expect(k.textContent).not.toMatch(/\d TL/);
    // 4438: Logo hücresinde yalnız durum rozeti (satır uzamaz); hata nedeni rozete basınca açılan pencerede metin olarak yazılır.
    const logo = k.querySelector<HTMLButtonElement>('.sa-sp-logo-dugme[data-uyari]')!;
    expect(logo.textContent).not.toContain('Deneme hata');
    fireEvent.click(logo);
    expect(screen.getByRole('dialog').textContent).toContain('Deneme hata');
    expect(k.textContent).not.toMatch(/undefined|NaN/);
  });

  it('4829: iade edilip yenisi beklenen sipariş durumunda yazar, gecikme iade gününden sayılır; yenisi gelince kalkar', () => {
    kur();
    const t1 = S.requests['t1']!;
    const satir = (ek: object) => { S.requests['t1'] = { ...t1, award: { ...t1.award!, lines: [{ id: 1, itemId: 'k1', quoteId: 'q1', qty: 40, unit: 'adet', ...ek }] } }; bump(); };
    const oku = () => { const s = siparisListesi(BUGUN).find((x) => x.anahtar === 't1:q1')!; return [s.gecikme, s.buHafta, s.termin === gun(-3), s.iadeler.map((x) => x.miktar)]; };
    satir({ received: 30, iade: 10, iadeBekleme: BUGUN });
    expect(oku()).toEqual([null, true, true, [10]]);
    V.page = 'orders'; V.id = null; V.tab = null;
    const k = ekranCiz();
    expect(talepSatiri(k, 't1:q1')!.querySelector('td[data-baslik="Durum"]')?.textContent).toContain('İade edildi, 10 adet bekleniyor');
    expect(talepSatiri(k, 't1:q1')!.textContent).not.toContain('gecikti');
    satir({ received: 30, iade: 10, iadeBekleme: gun(-1) });
    expect(oku()).toEqual([1, false, true, [10]]);
    // Hiç gelmemiş mal da bekleniyorsa sunucu gün vermez, gecikme terminden sayılır; bekleyen iade açık kalanı aşmaz.
    satir({ received: 38, iade: 10, iadeBekleme: null });
    expect(oku()).toEqual([3, false, true, [2]]);
    satir({ received: 40, iade: 10, iadeBekleme: null });
    expect(oku()[3]).toEqual([]);
  });

  it('4829: gelen malın tamamı iade edilmiş satır "Siparişi değiştir"de silinmez ve Logo\'daki sipariş kilitli sayılır', () => {
    kur();
    const t1 = S.requests['t1']!;
    const taslak = (ek: object, kayitNo: string | null) => {
      S.requests['t1'] = { ...t1, award: { ...t1.award!, logo: kayitNo === null ? null : { ...t1.award!.logo!, hata: null, kayitNo }, lines: [{ id: 1, itemId: 'k1', quoteId: 'q1', qty: 40, unit: 'adet', received: 0, ...ek }] } };
      const d = degisiklikTaslagiKur(S.requests['t1'], 'q1')!;
      return [d.satirlar[0]!.iade, d.irsaliyeli];
    };
    expect([taslak({ iade: 40 }, '5'), taslak({ iade: 40 }, null), taslak({}, '5')]).toEqual([[true, true], [true, false], [false, false]]);
  });

  // Hata: 7'lik siparişe 14 gelince liste "7 / 7" yazıyordu. Kapanmış siparişte de gerçekten gelen yazılır; kalan eksiye düşmez.
  it('4827: teslimi kapanmış siparişte gelen sayının kendisi ve fazla rozeti; "Fazla olanlar" süzgeci tamamlananı da getirir', () => {
    kur();
    const t3 = S.requests['t3']!;
    const fazla = (durum: 'acik' | 'kabul' | 'karsilastirilamadi') => ({ satirId: 41, item: 'Deneme somun', ozet: { istenen: '7', gerceklesen: '14', birim: 'adet', fazla: durum === 'karsilastirilamadi' ? null : '7', bildirilen: 0, durum, kabul: null } });
    const kapali = (durum: 'acik' | 'kabul' | 'karsilastirilamadi', received: number | null) => {
      S.requests['t3'] = { ...t3, award: { ...t3.award!, excess: received === null ? [] : [fazla(durum)], lines: [{ id: 41, itemId: 'k4', quoteId: 'q3', qty: 7, unit: 'adet', received }] } };
      bump();
    };
    V.page = 'orders'; V.id = null; V.tab = null;
    kapali('acik', 14);
    const k = ekranCiz();
    expect(secenekler(k)).toContain('Fazla olanlar 1');
    durumSec(k, 'fazla');
    const hucre = (ad: string) => talepSatiri(k, 't3:q3')!.querySelector(`td[data-baslik="${ad}"]`)?.textContent;
    expect([hucre('Durum'), hucre('Fazla'), hucre('Gelen / sipariş'), hucre('Kalan')]).toEqual(['Geldi', 'Fazla +7 adet', '14 / 7 adet', '0 adet']);
    ekranKaldir();

    // Kabul edilen fazla süzgeçte kalır; birimi tutmayan fazla sayılmaz.
    kapali('kabul', 14);
    expect(secenekler(ekranCiz())).toContain('Fazla olanlar 1');
    ekranKaldir();
    kapali('karsilastirilamadi', 14);
    expect(secenekler(ekranCiz()).some((x) => x.startsWith('Fazla olanlar'))).toBe(false);
    ekranKaldir();

    // Teslim kaydı olmadan kapanmış eski sipariş: gelen bilinmez, sipariş miktarı gelen gibi yazılmaz.
    kapali('acik', null);
    const e = ekranCiz();
    durumSec(e, 'tamam');
    expect(talepSatiri(e, 't3:q3')!.querySelector('td[data-baslik="Gelen / sipariş"]')?.textContent).toBe('— / 7 adet');
    expect(e.querySelector('td[data-baslik="Fazla"]')).toBeNull();
  });

  it('4418: Durum "Kısmi geldi" ve gecikme birlikte; Gelen / sipariş tek hücre, kalan eksiye düşmez; RFQ no varsa yazılır, yoksa tire', () => {
    kur();
    S.requests['t1'] = { ...S.requests['t1']!, rfqNo: 'RFQ-DEN-1' };
    bump();
    V.page = 'orders'; V.id = null; V.tab = null;
    render();
    const k = ekranCiz();
    const t1 = talepSatiri(k, 't1:q1')!;
    expect(t1.textContent).toContain('Kısmi geldi');
    expect(t1.textContent).toContain('RFQ-DEN-1');
    expect(talepSatiri(k, 't2:qa')!.querySelector('td[data-baslik="RFQ no"]')?.textContent).toBe('—Girilmemiş');
    expect(talepSatiri(k, 't2:qa')!.textContent).toContain('0 / 1 kalem');
    ekranKaldir();
    const a = S.requests['t1']!.award!;
    S.requests['t1'] = { ...S.requests['t1']!, award: { ...a, lines: [{ ...a.lines![0]!, received: 45 }] } };
    bump();
    const g = ekranCiz();
    expect(talepSatiri(g, 't1:q1')!.textContent).toContain('45 / 40 adet');
    expect(talepSatiri(g, 't1:q1')!.querySelector('td[data-baslik="Kalan"]')?.textContent).toBe('0 adet');
  });

  it('fiyat görmeyende (teklif fiyatı gelmez) tek teklifli siparişin kalemi sipariş satırından sayılır; "0 kalem" yazılmaz', () => {
    kur();
    const r = S.requests['t1']!;
    S.requests = { t1: { ...r, quotes: r.quotes.map((q) => ({ ...q, prices: {} })) } };
    bump();
    expect(siparisListesi(BUGUN)[0]).toMatchObject({ kalem: 1, kalemAdlari: 'Deneme rulman 6204', tek: { gelen: 30, miktar: 40 } });
  });

  it('4453: verilmiş siparişin satırı o siparişin sayfasını açar (bölünmüş talepte kendi teklifi); onaylı, verilmemiş satır talebin Sipariş bölümünü', () => {
    onayliKur();
    V.page = 'orders'; V.id = null; V.tab = null;
    render();
    let k = ekranCiz();
    talepSatiri(k, 't2:qa')!.click();
    expect([V.page, V.id, V.tab, V.siparis]).toEqual(['request', 't2', 'order', 'qa']);
    V.page = 'orders'; V.id = null; V.tab = null; V.siparis = null;
    render();
    k = ekranCiz();
    durumSec(k, 'onaylandi');
    talepSatiri(k, 't5:q5')!.click();
    // 4467: onaylı, verilmemiş satır sayfadan çıkmadan sipariş formunu pencerede açar.
    expect([V.page, SIPARIS_PENCERESI.talepId]).toEqual(['orders', 't5']);
    siparisVerKapat();
  });

  it("3384 a: Logo irsaliyelerini görene rozet altında irsaliye ve fatura özeti, Logo'da fark sayısı ve sekmesi; görmeyene hiçbiri", async () => {
    kur();
    V.page = 'orders'; V.id = null; V.tab = null;
    const cevap: SiparisLogoOzetiCevabi = {
      okuma: { irsaliye: true, fatura: true, sonOkuma: null },
      siparisler: [{
        siparisNo: 'SP-DEN-001', logoda: true, irsaliyeler: [], irsaliyeliKalem: 1, farkliKalem: 1, faturalar: [], iptalFaturalar: ['ORN-F-9'], grupFisi: null,
        kalemler: [{ siparisSatiriId: 1, kalemAdi: 'Deneme rulman 6204', siparisMiktari: '40', birim: 'adet', coreMiktari: '30', logoMiktari: '28', logoBirimi: 'adet', durum: 'fark', fark: '-2' }],
      }],
    };
    const istekler: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      istekler.push(adres);
      return new Response(JSON.stringify(adres.endsWith('/bekleyenler') ? { belgeler: [], senkronOncesi: 0, eksikler: [] } : adres.startsWith('/api/logo/ayna') ? AYNA_KAPALI : cevap), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    testOturumuYaz({ id: 7, ad: 'Deneme Alıcı', islemler: ['satin-alma.oku', 'logo.irsaliye-oku'] } as never);
    render();
    const k = ekranCiz();
    // 4438: özet hücrede değil; farklı irsaliyede rozetin yanında uyarı, özet rozete basınca açılan pencerede.
    await vi.waitFor(() => { expect(talepSatiri(k, 't1:q1')?.querySelector('.sa-sp-logo-dugme')?.getAttribute('aria-label')).toContain('irsaliyede fark var'); });
    fireEvent.click(talepSatiri(k, 't1:q1')!.querySelector('.sa-sp-logo-dugme')!);
    const ozet = () => screen.getByRole('dialog').querySelector('.sa-sp-logo-ozet');
    // Sayfa başlığındaki "Logo'da ara" (3360) ve Logo senkronu şeridi (4419 S1) kendi durumunu ayrıca sorar; özet tek toplu istektir.
    expect(istekler.filter(ozetDisi)).toEqual([`/api/logo/satin-alma-siparisleri/ozet?nolar=${encodeURIComponent('SP-DEN-001')}`]);
    expect(ozet()?.textContent).toContain('İrsaliye 1/1 kalem · 1 kalemde fark');
    expect(ozet()?.textContent).toContain('Fatura yok');
    // 3472 b: iptal fatura ayrı rozetle.
    expect(ozet()?.querySelector('.tc-rozet')?.textContent).toContain('Fatura ORN-F-9 iptal');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kapat' }));
    expect(secenekler(k)).toContain("Logo'da fark 1");
    expect(k.textContent).not.toMatch(/undefined|NaN/);
    // "Logo'da fark" seçilince yalnız farklı sipariş kalır.
    expect(k.querySelectorAll('tbody tr[data-satir]')).toHaveLength(2);
    durumSec(k, 'logo-fark');
    expect([...k.querySelectorAll('tbody tr[data-satir]')].map((tr) => tr.getAttribute('data-satir'))).toEqual(['t1:q1']);
    ekranKaldir();

    // Logo irsaliyelerini görmeyen: istek atılmaz, özet ve sekme çizilmez.
    istekler.length = 0;
    testOturumuYaz({ id: 8, ad: 'Deneme Okuyan', islemler: ['satin-alma.oku'] } as never);
    const g = ekranCiz();
    expect(istekler.filter(ozetDisi)).toEqual([]);
    expect(g.querySelector('.sa-sp-logo-ozet')).toBeNull();
    expect(secenekler(g).some((x) => x.startsWith("Logo'da fark"))).toBe(false);
  });

  it('Test bakışı 3: eski sekme değeri taşıyan kayıtlı görünüm: bilinen Durum seçilir, bu ekranda olmayan ya da bilinmeyen değer yok sayılır', async () => {
    kur();
    V.page = 'orders'; V.id = null; V.tab = null;
    testOturumuYaz({ id: 9, ad: 'Deneme Alıcı', islemler: ['satin-alma.oku'] } as never);
    localStorage.setItem('tmi:kullanici:9:tablo:gorunumler:satin-alma-siparisler', JSON.stringify([
      { ad: 'Eski hafta', deger: { bolum: 'hafta' } },
      { ad: 'Eski Logo farkı', deger: { bolum: 'logo-fark' } },
      { ad: 'Bilinmeyen', deger: { bolum: 'xyz', ara: 'kayış' } },
    ]));
    render();
    const k = ekranCiz();
    const gorunum = (ad: string) => { fireEvent.click(within(k).getByRole('button', { name: ad })); };
    gorunum('Eski hafta');
    await vi.waitFor(() => { expect(seciliDurum(k)).toBe('hafta'); });
    // Logo okuması kapalıyken "Logo'da fark" seçeneği yoktur; kayıtlı değer seçimi bozmaz.
    gorunum('Eski Logo farkı');
    expect(seciliDurum(k)).toBe('hafta');
    gorunum('Bilinmeyen');
    await vi.waitFor(() => { expect((within(k).getByRole('searchbox') as HTMLInputElement).value).toBe('kayış'); });
    expect(seciliDurum(k)).toBe('hafta');
    expect([...k.querySelectorAll('tbody tr[data-satir]')].map((tr) => tr.getAttribute('data-satir'))).toEqual(['t2:qa']);
  });
});

// 4418 D6: onaylanmış, siparişi verilmemiş karar Siparişler'de "Onaylandı" satırıdır.
function onayliKur(): void {
  kur();
  const q5 = teklif('q5', 'f2', { k6: 200 }), q6 = teklif('q6', 'f3', { k7: 30 });
  const t = (id: string, no: string, status: PurchaseRequest['status'], karar: 'approved' | 'rejected' | null, items: PurchaseRequest['items'], q: Quote): PurchaseRequest => ({
    id, no, title: `Deneme ${no}`, department: '', requester: '', priority: 'normal', needDate: gun(-10), notes: '', status, items, rfqs: [], quotes: [q], log: [], createdAt: 1,
    award: { mode: 'single', quoteId: q.id, reason: '', by: 'Deneme Alıcı', decidedAt: gun(-2), approvals: karar ? [{ id: 'a', at: 1, by: 'u', name: 'Deneme Onaycı', decision: karar, note: '' }] : [] },
  });
  // t5 onaylı (satır), t6 onayda bekliyor (satır yok), t7 reddedilip değerlendirmeye dönmüş (satır yok).
  S.requests['t5'] = t('t5', 'ST-DEN-005', 'approval', 'approved', [kalem('k6', 'Deneme mil', 3)], q5);
  S.requests['t6'] = t('t6', 'ST-DEN-006', 'approval', null, [kalem('k7', 'Deneme pul', 10)], q6);
  S.requests['t7'] = t('t7', 'ST-DEN-007', 'eval', 'rejected', [kalem('k7', 'Deneme pul', 10)], q6);
  bump();
}
const hucre = (tr: HTMLElement, baslik: string) => tr.querySelector(`td[data-baslik="${baslik}"]`)?.textContent;
const satirlar = (k: HTMLElement) => [...k.querySelectorAll('tbody tr[data-satir]')].map((tr) => tr.getAttribute('data-satir'));

describe('4435: her bilgi kendi sütununda', () => {
  it('sütun sırası sabit; her hücrede tek bilgi (durum, gecikme, tarih, talep, gelen ve kalan ayrı)', () => {
    kur();
    V.page = 'orders'; V.id = null; V.tab = null;
    render();
    const k = ekranCiz();
    const t1 = talepSatiri(k, 't1:q1')!;
    expect([...t1.querySelectorAll('td[data-sutun]')].map((td) => td.getAttribute('data-baslik'))).toEqual([
      'Sipariş no', 'Kaynak', 'Sipariş tarihi', 'Durum', 'Tedarikçi', 'Sipariş sebebi', 'Konu', 'Talep', 'Beklenen teslim', 'Termin', 'Gelen / sipariş', 'Tutar', 'Logo', 'PDF', 'Kalan', 'RFQ no', 'Açan / düzenleyen', 'Onaylayan', 'İşlem',
    ]);
    expect([hucre(t1, 'Sipariş no'), hucre(t1, 'Durum'), hucre(t1, 'Talep'), hucre(t1, 'Konu')]).toEqual(['SP-DEN-001', 'Kısmi geldi', 'ST-DEN-001', 'Deneme rulman']);
    expect([hucre(t1, 'Beklenen teslim'), hucre(t1, 'Sipariş tarihi')]).toEqual([fmtDate(gun(-3)), fmtDate(gun(-13))]);
    expect([hucre(t1, 'Termin'), hucre(t1, 'Gelen / sipariş'), hucre(t1, 'Kalan')]).toEqual(['3 gün gecikti', '30 / 40 adet', '10 adet']);
    // Bu hafta gelecek sipariş Termin sütununda; durum rozeti yalnız teslim durumunu söyler.
    const t2 = talepSatiri(k, 't2:qa')!;
    expect([hucre(t2, 'Durum'), hucre(t2, 'Termin')]).toEqual(['Bekleniyor', 'Bu hafta']);
    for (const td of k.querySelectorAll('td[data-baslik="Durum"]')) expect(td.querySelectorAll('.tc-rozet')).toHaveLength(1);
  });

  it('4708: sipariş sebebi talebinkidir; fason siparişte Giden ve Dönen dolu, ötekinde boş; Fasonda yalnız firmada parçası olanı süzer', () => {
    kur();
    S.requests['t1'] = { ...S.requests['t1']!, sebep: 'fason' };
    S.requests['t2'] = { ...S.requests['t2']!, sebep: 'fason' };
    S.siparisFasonlari = new Map([
      ['t1:q1', { talepId: 't1', teklifId: 'q1', giden: 40, donen: 30, firmada: 10, ortak: false }],
      ['t2:qa', { talepId: 't2', teklifId: 'qa', giden: 0, donen: 0, firmada: 0, ortak: true }],
    ]);
    bump();
    V.page = 'orders'; V.id = null; V.tab = null;
    render();
    const k = ekranCiz();
    durumSec(k, 'hepsi');
    const oku = (a: string) => { const tr = talepSatiri(k, a)!; return [hucre(tr, 'Sipariş sebebi'), hucre(tr, 'Giden'), hucre(tr, 'Dönen')]; };
    expect([oku('t1:q1'), oku('t2:qa'), oku('t3:q3')]).toEqual([['Fason adım', '40', '30'], ['Fason adım', '0', '0'], ['—Girilmemiş', '—Girilmemiş', '—Girilmemiş']]);
    expect(talepSatiri(k, 't2:qa')!.querySelector('td[data-baslik="Giden"] [title]')?.getAttribute('title')).toContain('birden çok siparişi');
    expect(secenekler(k)).toContain('Fasonda 1');
    durumSec(k, 'fasonda');
    expect(satirlar(k)).toEqual(['t1:q1']);
  });

  it('4708: fason siparişi olmayan listede Giden, Dönen ve Fasonda yok', () => {
    kur();
    V.page = 'orders'; V.id = null; V.tab = null;
    render();
    const k = ekranCiz();
    expect(k.querySelector('td[data-baslik="Giden"], td[data-baslik="Dönen"]')).toBeNull();
    expect(secenekler(k).some((x) => x.startsWith('Fasonda'))).toBe(false);
  });

  it('4547: Onaylandı satırında yazana İşlem sütununda "Siparişi ver"; numara hücresi boş', () => {
    onayliKur();
    V.page = 'orders'; V.id = null; V.tab = null;
    testOturumuYaz({ id: 7, ad: 'Deneme Alıcı', islemler: ['satin-alma.oku', 'satin-alma.yaz'] } as never);
    render();
    const k = ekranCiz();
    durumSec(k, 'onaylandi');
    const islem = talepSatiri(k, 't5:q5')!.querySelector<HTMLElement>('td[data-baslik="İşlem"]')!;
    expect(within(islem).getByRole('button', { name: /Siparişi ver/ })).toBeTruthy();
    expect(hucre(talepSatiri(k, 't5:q5')!, 'Sipariş no')).toBe('—Girilmemiş');
  });
});

describe('4812: Siparişler sıralaması', () => {
  // Metin gibi sıralanınca ters düşen değerler: numara 8, 9, 10, 100 (9 ile 10 aynı gün); tarih 31.01 ile 02.11; tutar 900 ile 20.000; kalan 5 ile 1.800; ı, ç, z harfleri. d bu hafta gelecek, ötekiler gecikmiş.
  const DUZEN = [
    ['a', 'SP-DEN-8', '2026-02-10', 'Deneme çelik', 900, 40, 30], ['b', 'SP-DEN-10', '2026-11-02', 'Deneme cıvata', 1000, 2000, 200],
    ['c', 'SP-DEN-100', '2026-01-31', 'Deneme zımba', 20000, 5, 0], ['d', 'SP-DEN-9', '2026-11-02', 'Deneme ısıl', 50, 8, 8],
  ] as const;
  const siraliKur = () => {
    onayliKur();
    S.requests = { t5: S.requests['t5']! };
    for (const [id, no, tarih, konu, tutar, miktar, gelen] of DUZEN) {
      S.requests[id] = {
        id, no: `ST-DEN-${no.slice(7)}`, title: konu, department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'ordered', items: [kalem(`k-${id}`, konu, miktar)], rfqs: [],
        quotes: [teklif(`q-${id}`, 'f1', { [`k-${id}`]: tutar / miktar })], log: [], createdAt: 1,
        award: { mode: 'single', quoteId: `q-${id}`, reason: '', by: '', decidedAt: tarih, orderNo: no, orderDate: tarih, expectedDate: id === 'c' ? '2026-01-15' : id === 'd' ? gun(2) : tarih,
          lines: [{ id: 1, itemId: `k-${id}`, quoteId: `q-${id}`, qty: miktar, unit: 'adet', received: gelen }] },
      } as PurchaseRequest;
    }
    bump();
    V.page = 'orders'; V.id = null; V.tab = null;
    render();
    const k = ekranCiz();
    durumSec(k, 'hepsi');
    return k;
  };
  const sira = (k: HTMLElement) => satirlar(k).map((a) => a!.split(':')[0]).join('');
  const basligaBas = (k: HTMLElement, baslik: string) => { fireEvent.click(within(k).getByRole('button', { name: baslik })); };

  it('açılışta son sipariş üstte; aynı gün verilende numarası büyük olan; tarihi olmayan onaylanmış karar sonda; başlık azalan işaretli', () => {
    const k = siraliKur();
    expect(sira(k)).toBe('bdact5');
    const th = [...k.querySelectorAll('th')].find((h) => h.textContent?.includes('Sipariş tarihi'))!;
    expect(th.getAttribute('aria-sort')).toBe('descending');
  });

  it('PDF ve İşlem dışında her sütun sıralanır', () => {
    const k = siraliKur();
    const siralanmayan = [...k.querySelectorAll<HTMLElement>('thead th')].filter((h) => !h.hasAttribute('aria-sort')).map((h) => h.textContent?.trim()).filter(Boolean);
    expect(siralanmayan).toEqual(['Ayrıntı', 'PDF', 'İşlem']);
  });

  it.each([
    ['Sipariş no', 'adbct5', 'cbdat5'], ['Konu', 'badt5c', 'ct5dab'], ['Beklenen teslim', 'cabdt5', 'dbact5'], ['Tutar', 'dt5abc', 'cbat5d'],
    ['Gelen / sipariş', 'ct5bad', 'dabct5'], ['Kalan', 'dcabt5', 'bacdt5'], ['Termin', 'dbact5', 'cabdt5'],
  ])('%s: sayı büyüklüğe, tarih zamana, metin Türkçe harfe göre; boş değer iki yönde de sonda', (baslik, artan, azalan) => {
    const k = siraliKur();
    basligaBas(k, baslik);
    const bir = sira(k);
    basligaBas(k, baslik);
    expect([bir, sira(k)]).toEqual([artan, azalan]);
  });
});

describe('4812: çok kalemli siparişin Gelen sırası', () => {
  it('gelen kalemin kalem sayısına oranıyla: 1/2 kalem, 3/10 adetten sonra, 9/10 adetten önce', () => {
    kur();
    const t1 = S.requests['t1']!;
    S.requests = {};
    const kalemli = (id: string, hatlar: readonly (readonly [number, number])[]) => {
      const items = hatlar.map(([miktar], i) => kalem(`k-${id}-${String(i)}`, 'Deneme mil', miktar));
      S.requests[id] = { ...t1, id, no: `ST-DEN-${id}`, items, quotes: [teklif(`q-${id}`, 'f1', Object.fromEntries(items.map((k) => [k.id, 1])))],
        award: { mode: 'single', quoteId: `q-${id}`, reason: '', by: '', decidedAt: gun(-5), orderNo: `SP-DEN-${id}`, orderDate: gun(-5), expectedDate: gun(9),
          lines: hatlar.map(([qty, received], i) => ({ id: i + 1, itemId: items[i]!.id, quoteId: `q-${id}`, qty, unit: 'adet', received })) } } as PurchaseRequest;
    };
    kalemli('x', [[10, 9]]); kalemli('y', [[4, 4], [4, 0]]); kalemli('z', [[10, 3]]);
    bump();
    V.page = 'orders'; V.id = null; V.tab = null;
    render();
    const k = ekranCiz();
    fireEvent.click(within(k).getByRole('button', { name: 'Gelen / sipariş' }));
    expect(satirlar(k).map((a) => a!.split(':')[0])).toEqual(['z', 'y', 'x']);
  });
});

describe('4435: CSV ve Onaylandı satırının termini', () => {
  it('CSV: Durum sütunu dört durumun adını, Termin yalnız gecikmeyi taşır', () => {
    onayliKur();
    V.page = 'orders'; V.id = null; V.tab = null;
    render();
    const k = ekranCiz();
    durumSec(k, 'hepsi');
    vi.mocked(csvIndir).mockClear();
    fireEvent.click(within(k).getByRole('button', { name: 'CSV dışa aktar' }));
    const [, basliklar, veri] = vi.mocked(csvIndir).mock.lastCall!;
    const i = (b: string) => basliklar.indexOf(b);
    const satir = (talep: string, no: string) => veri.find((x) => x[i('Talep')] === talep && x[i('Sipariş no')] === no)!;
    const ozet = (x: readonly unknown[]) => [x[i('Durum')], x[i('Termin')]];
    expect(ozet(satir('ST-DEN-005', ''))).toEqual(['Onaylandı', '']);
    expect(ozet(satir('ST-DEN-001', 'SP-DEN-001'))).toEqual(['Kısmi geldi', '3 gün gecikti']);
    expect(ozet(satir('ST-DEN-002', 'SP-DEN-002'))).toEqual(['Bekleniyor', 'Bu hafta']);
    expect(ozet(satir('ST-DEN-002', 'SP-DEN-003'))).toEqual(['Geldi', '']);
  });

  it('Onaylandı kararın beklenen teslimi bu hafta olsa da satırda termin yok: Termin "–", Bu hafta sayısına girmez', () => {
    onayliKur();
    const t5 = S.requests['t5']!;
    S.requests['t5'] = { ...t5, award: { ...t5.award!, expectedDate: gun(2) } };
    bump();
    expect(siparisListesi(BUGUN).find((s) => s.talepId === 't5')).toMatchObject({ onaylandi: true, termin: '', buHafta: false });
    V.page = 'orders'; V.id = null; V.tab = null;
    render();
    const k = ekranCiz();
    durumSec(k, 'onaylandi');
    expect(hucre(talepSatiri(k, 't5:q5')!, 'Termin')).toBe('—Girilmemiş');
    expect(secenekler(k)).toContain('Bu hafta gelecek 1');
  });
});

describe('4418 D6: Onaylandı satırı ve Sipariş Emri', () => {
  it('yalnız son onayı onay olan ve onayda duran karar satır olur; sipariş no boş, gecikme ve bu hafta yok, tutar kararın bu tedarikçiye düşen payı', () => {
    onayliKur();
    const l = siparisListesi(BUGUN);
    expect(l.filter((s) => s.onaylandi).map((s) => s.anahtar)).toEqual(['t5:q5']);
    expect(l.find((s) => s.anahtar === 't5:q5')).toMatchObject({ orderNo: '', termin: '', gecikme: null, buHafta: false, teslim: '', tutar: 600 });
    expect(l.some((s) => s.talepId === 't6' || s.talepId === 't7')).toBe(false);
  });

  it('Test tur 3-3: Onaylandı satırı Açık, Geciken, Bu hafta ve Tamamlanan sayılarına girmez; Durum seçiminde ilk seçenek', () => {
    onayliKur();
    V.page = 'orders'; V.id = null; V.tab = null;
    render();
    const k = ekranCiz();
    expect(secenekler(k)).toEqual(['Onaylandı 1', 'Değerlendirme bekliyor 0', 'Açık 2', 'Geciken 1', 'Bu hafta gelecek 1', 'Tamamlanan 2', 'Tümü 5']);
    expect(satirlar(k)).toEqual(['t2:qa', 't1:q1']);
    durumSec(k, 'onaylandi');
    expect(satirlar(k)).toEqual(['t5:q5']);
    const t5 = talepSatiri(k, 't5:q5')!;
    expect(hucre(t5, 'Durum')).toBe('Onaylandı');
    // Numara yok; yazamayan "Siparişi ver" düğmesini görmez, hücre boş (girilmemiş) kalır.
    expect(hucre(t5, 'Sipariş no')).toBe('—Girilmemiş');
    expect(hucre(t5, 'Termin')).toBe('—Girilmemiş');
    expect(hucre(t5, 'İşlem')).toBe('');
    expect(t5.textContent).not.toMatch(/gecikti|Bekleniyor|undefined|NaN/);
  });

  it('Test tur 3-2: "Siparişi ver" yazana görünür, bugünkü sipariş verme adımını (talebin Sipariş adımı) açar; okuyana görünmez', () => {
    onayliKur();
    V.page = 'orders'; V.id = null; V.tab = null;
    testOturumuYaz({ id: 7, ad: 'Deneme Alıcı', islemler: ['satin-alma.oku', 'satin-alma.yaz'] } as never);
    render();
    const k = ekranCiz();
    durumSec(k, 'onaylandi');
    const ver = within(talepSatiri(k, 't5:q5')!).getByRole('button', { name: /Siparişi ver/ });
    const kayit = S.requests['t5'];
    fireEvent.click(ver);
    expect([V.page, SIPARIS_PENCERESI.talepId]).toEqual(['orders', 't5']);
    siparisVerKapat();
    // Düğme kaydı değiştirmez: sipariş verme bugünkü place-order işlemidir (dört göz ve onay kuralı orada).
    expect(S.requests['t5']).toBe(kayit);
    ekranKaldir();
    V.page = 'orders'; V.id = null;
    testOturumuYaz({ id: 8, ad: 'Deneme Okuyan', islemler: ['satin-alma.oku'] } as never);
    const g = ekranCiz();
    durumSec(g, 'onaylandi');
    expect(within(talepSatiri(g, 't5:q5')!).queryByRole('button', { name: /Siparişi ver/ })).toBeNull();
  });

  it('PDF sütunu Sipariş Emri penceresini açar (Onaylandı satırında numarasız); fiyat görmeyende sütun ve düğme yok', async () => {
    onayliKur();
    V.page = 'orders'; V.id = null; V.tab = null;
    render();
    const k = ekranCiz();
    durumSec(k, 'onaylandi');
    fireEvent.click(within(talepSatiri(k, 't5:q5')!).getByRole('button', { name: /sipariş emri PDF/ }));
    await vi.waitFor(() => { expect(document.querySelector('.doc-siparis-emri')).not.toBeNull(); });
    const belge = document.querySelector('.doc-siparis-emri')!;
    expect(belge.textContent).toContain('SATINALMA SİPARİŞ EMRİ');
    expect(belge.textContent).toContain('verilince yazılır');
    expect(belge.textContent).toContain('Deneme mil');
    expect(belge.textContent).toContain('600,00');
    expect(belge.textContent).toContain('Deneme Onaycı');
    expect(document.body.textContent).toContain('Sipariş henüz verilmedi');
    ekranKaldir();
    setFiyatKilidi(true);
    V.page = 'orders'; V.id = null;
    const g = ekranCiz();
    expect(g.querySelector('th[data-anahtar="pdf"], td[data-baslik="PDF"]')).toBeNull();
    expect(within(g).queryByRole('button', { name: /sipariş emri PDF/ })).toBeNull();
  });
});

describe('4418 D8: Yeni sipariş penceresi', () => {
  it('yazana başlıkta Yeni sipariş; pencere yalnız onaylı ve siparişi verilmemiş kararları listeler, seçilen kararın Sipariş adımını açar; okuyana düğme yok', async () => {
    onayliKur();
    V.page = 'orders'; V.id = null; V.tab = null;
    testOturumuYaz({ id: 7, ad: 'Deneme Alıcı', islemler: ['satin-alma.oku', 'satin-alma.yaz'] } as never);
    render();
    const k = ekranCiz();
    fireEvent.click(within(k).getByRole('button', { name: 'Yeni sipariş' }));
    const pencere = await screen.findByRole('dialog', { name: 'Yeni sipariş' });
    const karar = within(pencere).getByRole('combobox', { name: /Onaylanmış karar/ }) as HTMLSelectElement;
    expect([...karar.options].map((o) => o.value)).toEqual(['', 't5:q5']);
    expect(karar.options[1]!.text).toContain('Deneme f2');
    // Seçmeden gönderilmez; alan hatası çıkar, sayfa değişmez.
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sipariş formunu aç' }));
    await vi.waitFor(() => { expect(within(pencere).getByText('Onaylanmış kararı seçin.')).toBeTruthy(); });
    expect(V.page).toBe('orders');
    const kayit = S.requests['t5'];
    fireEvent.change(karar, { target: { value: 't5:q5' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sipariş formunu aç' }));
    await vi.waitFor(() => { expect([V.page, SIPARIS_PENCERESI.talepId]).toEqual(['orders', 't5']); });
    siparisVerKapat();
    expect(S.requests['t5']).toBe(kayit);
    ekranKaldir();
    V.page = 'orders'; V.id = null;
    testOturumuYaz({ id: 8, ad: 'Deneme Okuyan', islemler: ['satin-alma.oku'] } as never);
    const g = ekranCiz();
    expect(within(g).queryByRole('button', { name: 'Yeni sipariş' })).toBeNull();
  });
});
