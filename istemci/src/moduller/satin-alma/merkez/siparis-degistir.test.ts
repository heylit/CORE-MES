import { afterEach, describe, expect, it, vi } from 'vitest';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, backend } from './store.ts';
import './ui.ts';
import { setOnaylayabilir } from './roles.ts';
import {
  degisiklikGecmisiHTML, degisiklikGovdesi, degisiklikHatalari, degisiklikOnerisiHTML, degisiklikTahmini, degisiklikTaslagiKur, degisenSatirTutari,
} from './siparis-degistir.ts';
import type { PurchaseRequest } from './tipler.ts';
import { poText } from './docs.ts';
import { awardOrders } from './calc.ts';
import { SIPARIS_PENCERESI } from './siparis-penceresi.ts';
import { transport } from './tasiyici.ts';

// 3574-2a: siparişi değiştir penceresi (tahmin, denetim, gövde), geçmiş ve onaylayan görünümü.
const talep = (): PurchaseRequest => ({
  id: 't-sd', no: 'ST-2026-009', title: 'Deneme', department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'ordered',
  items: [{ id: 'k1', name: 'ORN kalem A', spec: '', qty: 10, unit: 'adet' }, { id: 'k2', name: 'ORN kalem B', spec: '', qty: 4, unit: 'adet' }],
  quotes: [{ id: 'qa', supplierId: '', supplierName: 'ORN Tedarikçi', date: '2026-10-05', currency: 'TRY', payDays: 30, prices: { k1: 10, k2: 5 } }],
  award: {
    mode: 'single', quoteId: 'qa', reason: '', by: '', decidedAt: '2026-10-06', approvals: [], orderNo: 'SA-0009', orderDate: '2026-11-20', expectedDate: '2026-12-01',
    lines: [{ id: 1, itemId: 'k1', quoteId: 'qa', qty: 10, unit: 'adet', received: 3 }, { id: 2, itemId: 'k2', quoteId: 'qa', qty: 4, unit: 'adet', received: null }],
  },
  siparisGecmisi: { qa: { no: 1, kdvOrani: null, degisiklikler: [
    { id: 'd1', degisiklikNo: 1, sonuc: 'onaysiz', ozet: [{ alan: 'termin', kalemId: 'k1', kalemAdi: 'ORN kalem A', once: null, sonra: '2026-12-01', onayaDusurur: false }],
      onceTutar: '120', sonraTutar: '120', gerekce: 'ORN gerekçe', teyitKisi: 'ORN telefon', teyitTarihi: '2026-11-20', yapanKisiId: 1, yapanAdi: 'ORN Kişi', onaylayanKisiId: null, onaylayanAdi: null,
      kararNotu: '', dortGozsuz: false, zaman: '2026-11-20T09:00:00.000Z' },
  ] } },
  rfqs: [], log: [],
} as unknown as PurchaseRequest);

const oneriEkle = (r: PurchaseRequest, onerenId = 'u9'): PurchaseRequest => ({
  ...r, siparisOnerisi: {
    tur: 'siparis-degistir', paylar: [], basliklar: [], onayliTutar: 120, yeniTutar: 130, yeniFirmalar: [], gerekce: 'ORN artış', onerenId, onerenAdi: 'ORN Öneren', zaman: Date.parse('2026-11-23T08:00:00Z'),
    degisiklik: { teklifId: 'qa', ozet: [{ alan: 'miktar', kalemId: 'k2', kalemAdi: 'ORN kalem B', once: '4', sonra: '6', onayaDusurur: true }], onayNedenleri: ['Miktar artışı: ORN kalem B 4 → 6'], teyitKisi: '', teyitTarihi: null, degisiklikNo: 2 },
  },
} as unknown as PurchaseRequest);

afterEach(() => { vi.restoreAllMocks(); SIPARIS_PENCERESI.duzenle = null; setOnaylayabilir(false); document.body.innerHTML = ''; });

describe('3574-2a tahmin ve gövde', () => {
  it('fiyat düşürme, termin ve not onaysızdır; miktar artışı ve vade onaya gider; tutar sipariş para biriminde hesaplanır', () => {
    const t = degisiklikTaslagiKur(talep(), 'qa')!;
    expect([t.no, t.satirlar.map((s) => s.received)]).toEqual([1, [3, 0]]);
    t.satirlar[0]!.price = 9; t.satirlar[0]!.exp = '2026-12-05'; t.satirlar[1]!.note = 'ORN not';
    let x = degisiklikTahmini(t);
    expect(x.nedenler).toEqual([]);
    expect([x.once, x.sonra]).toEqual([120, 110]);
    t.satirlar[1]!.qty = 6; t.baslik.payDays = 45;
    x = degisiklikTahmini(t);
    expect(x.nedenler).toEqual(['Miktar artışı: ORN kalem B 4 → 6', 'Ödeme şartı: vade 30 → 45 gün']);
  });

  it('5260: kademeli kalemde tutar miktarın kademesinden; üst kademeye çıkınca tutar düşebilir, gövdede taban fiyat kalır', () => {
    const r = talep();
    r.quotes[0]!.tiers = { k1: [{ min: 5, price: 8 }, { min: 20, price: 3 }] };
    const t = degisiklikTaslagiKur(r, 'qa')!;
    expect(degisiklikTahmini(t).once).toBe(100);
    t.satirlar[0]!.qty = 20;
    const x = degisiklikTahmini(t);
    expect([x.once, x.sonra]).toEqual([100, 80]);
    expect(x.nedenler).toEqual(['Miktar artışı: ORN kalem A 10 → 20']);
    t.satirlar[0]!.qty = 4;
    expect(degisiklikTahmini(t).sonra).toBe(60);
    expect(degisiklikGovdesi(t).satirlar[0]!.birimFiyat).toBe('10');
  });

  it('5263: iskontolu siparişte tutar iskontoludur; artış iskontolu ve yuvarlanmamış tutarla aranır', () => {
    const r = talep();
    r.quotes[0]!.discountPct = 5;
    const t = degisiklikTaslagiKur(r, 'qa')!;
    expect(degisenSatirTutari({ qty: 10, price: 10, basamaklar: undefined }, t.iskonto)).toBe(95);
    // Sunucu da aynı siparişte 114 -> 112,10 yazar ve onaya düşürmez.
    t.satirlar[0]!.price = 9; t.satirlar[1]!.price = 7;
    const x = degisiklikTahmini(t);
    expect(x.once).toBeCloseTo(114, 6); expect(x.sonra).toBeCloseTo(112.1, 6);
    expect(x.nedenler).toEqual([]);
    t.satirlar[0]!.price = 10.01; t.satirlar[1]!.price = 5;
    expect(degisiklikTahmini(t).nedenler).toEqual(['Tutar artışı']);
    // Kuruş yuvarlaması satırı 0,14'ten 0,15'e çıkarır; gerçek artış kuruşun ellide biridir, sunucu gibi artış sayılmaz.
    Object.assign(t.satirlar[0]!, { qty: 1, price: 0.1527, ilk: { ...t.satirlar[0]!.ilk, qty: 1, price: 0.1525 } });
    expect(degisiklikTahmini(t).nedenler).toEqual([]);
  });

  it('5580: düzenlemede değişen tedarikçi adresi özette görünür ve gövdeyle gider', () => {
    const r = talep();
    r.award!.tedarikciAdresi = 'ORN eski';
    const t = degisiklikTaslagiKur(r, 'qa')!;
    expect(t.baslik.tedarikciAdresi).toBe('ORN eski');
    expect(degisiklikGovdesi(t).baslik.tedarikciAdresi).toBe('ORN eski');
    t.baslik.tedarikciAdresi = 'ORN yeni';
    expect(degisiklikTahmini(t).ogeler).toEqual([{ alan: 'tedarikciAdresi', ad: null, once: 'ORN eski', sonra: 'ORN yeni', onayaDusurur: false }]);
    expect(degisiklikGovdesi(t).baslik.tedarikciAdresi).toBe('ORN yeni');
  });

  it('teslim altına inilmez, bütün satırlar iptal edilemez, gerekçe zorunlu; gövde bütün satırları taşır', () => {
    const t = degisiklikTaslagiKur(talep(), 'qa')!;
    t.satirlar[0]!.qty = 2;
    expect(degisiklikHatalari(t).map((h) => h.alan)).toEqual(['sd-m-0', 'sd-gerekce']);
    t.satirlar[0]!.qty = 10; t.satirlar.forEach((s) => { s.iptal = true; }); t.gerekce = 'ORN';
    expect(degisiklikHatalari(t).map((h) => h.alan)).toEqual(['sd-m-0']);
    t.satirlar[0]!.iptal = false;
    expect(degisiklikHatalari(t)).toEqual([]);
    const g = degisiklikGovdesi(t);
    expect(g.satirlar.map((s) => [s.kalemId, s.miktar, s.birimFiyat, s.iptal])).toEqual([['k1', '10', '10', false], ['k2', '4', '5', true]]);
    expect(g.baslik).toEqual({ vadeGun: 30, kdvOrani: null, teslimYeri: '', tedarikciAdresi: '', teslimSekli: '', tedarikciNotu: '', icNot: '' });
  });
});

describe('3802 siparişi değiştirde satır termini zorunlu', () => {
  it('kayıtlı termini olmayan satır siparişin terminiyle dolar; değişmezse gövdede boş gider, değişirse tarih gider', () => {
    const t = degisiklikTaslagiKur(talep(), 'qa')!;
    expect(t.satirlar.map((s) => s.exp)).toEqual(['2026-12-01', '2026-12-01']);
    t.gerekce = 'ORN';
    expect(degisiklikHatalari(t)).toEqual([]);
    expect(degisiklikTahmini(t).ogeler).toEqual([]);
    t.satirlar[1]!.exp = '2026-12-10';
    expect(degisiklikGovdesi(t).satirlar.map((s) => s.beklenenTeslim)).toEqual([null, '2026-12-10']);
  });

  it('boş termin ve sipariş tarihinden önceki termin hata (alan işareti Siparişi düzenle penceresinde)', () => {
    const t = degisiklikTaslagiKur(talep(), 'qa')!;
    t.gerekce = 'ORN';
    t.satirlar[0]!.exp = '';
    t.satirlar[1]!.exp = '2026-11-19';
    expect(degisiklikHatalari(t)).toEqual([
      { alan: 'sd-t-0', ileti: 'ORN kalem A: termin girin.' },
      { alan: 'sd-t-1', ileti: 'ORN kalem B: termin sipariş tarihinden (20.11.2026) önce olamaz.' },
    ]);
    t.satirlar[0]!.iptal = true;
    expect(degisiklikHatalari(t).map((h) => h.alan)).toEqual(['sd-t-1']);
  });
});

describe('3574-2a pencere ve görünümler', () => {
  // 4467 D4c (kullanıcı 14.12 17:39): eski "Siparişi değiştir" penceresi kalktı; onaylayanın ayrıntısındaki "Siparişi değiştir" ve kalem
  // tablosundaki "Değiştir" satın almacınınkiyle aynı "Siparişi düzenle" penceresini açar (pencerenin kuralları siparis-ver-penceresi.test.tsx).
  it('Siparişi değiştir ve kalem Değiştir yeni Siparişi düzenle penceresini o siparişle açar; bekleyen değişiklikte açılmaz', () => {
    const r = talep();
    S.requests[r.id] = r; S.ready = true; V.page = 'request'; V.id = r.id;
    document.body.innerHTML = `<div data-sa-merkez><div id="main"></div><div id="gres"><button data-act="order-change">Siparişi değiştir</button><button data-act="order-item-change" data-item="${r.items[1]!.id}">Değiştir</button></div><div id="modal-root"></div></div>`;
    document.querySelector<HTMLElement>('[data-act="order-change"]')!.click();
    expect(SIPARIS_PENCERESI.duzenle).toEqual({ talepId: r.id, teklifId: 'qa' });
    expect(document.querySelector('[data-sa-siparis-degistir]')).toBeNull();
    SIPARIS_PENCERESI.duzenle = null;
    document.querySelector<HTMLElement>('[data-act="order-item-change"]')!.click();
    expect(SIPARIS_PENCERESI.duzenle).toEqual({ talepId: r.id, teklifId: 'qa' });
    SIPARIS_PENCERESI.duzenle = null;
    S.requests[r.id] = oneriEkle(talep());
    document.querySelector<HTMLElement>('[data-act="order-change"]')!.click();
    expect(SIPARIS_PENCERESI.duzenle).toBeNull();
  });

  it('yazma yetkisi yokken Siparişi değiştir ve kalem Değiştir pencereyi açmaz', () => {
    const r = talep();
    S.requests[r.id] = r; S.ready = true; V.page = 'request'; V.id = r.id;
    vi.spyOn(transport, 'canWrite').mockReturnValue(false);
    document.body.innerHTML = `<div data-sa-merkez><div id="main"></div><div id="gres"><button data-act="order-change">Siparişi değiştir</button><button data-act="order-item-change" data-item="${r.items[1]!.id}">Değiştir</button></div><div id="modal-root"></div></div>`;
    document.querySelector<HTMLElement>('[data-act="order-change"]')!.click();
    expect(SIPARIS_PENCERESI.duzenle).toBeNull();
    document.querySelector<HTMLElement>('[data-act="order-item-change"]')!.click();
    expect(SIPARIS_PENCERESI.duzenle).toBeNull();
  });

  it('R4: bekleyen değişiklik varken giriş kapalı ve nedeni okunur; onaylayan önce/sonra görür, öneren yalnız geri alır', () => {
    const r = oneriEkle(talep());
    // Girişin kapalı hâli siparişin sayfasında (ekran-testleri/satin-alma-siparis-degistir.spec.ts) ve pencere açıcıda (üstteki test).
    const kutu = document.createElement('div');
    kutu.innerHTML = degisiklikOnerisiHTML(r, true, false);
    expect(kutu.querySelector('[data-act="sp-oneri-onayla"]')!.textContent).toContain('+10');
    expect(kutu.querySelector('tbody')!.textContent).toContain('önce 4');
    expect(kutu.querySelector('#sd-oneri-not')).not.toBeNull();
    kutu.innerHTML = degisiklikOnerisiHTML(r, true, true);
    expect([kutu.querySelector('[data-act="sp-oneri-onayla"]'), kutu.querySelector('[data-act="sd-geri-al"]')?.textContent]).toEqual([null, 'Öneriyi geri al']);
  });

  it('ret notu boşsa gönderilmez ve alan hatalı işaretlenir', () => {
    const r = oneriEkle(talep());
    S.requests[r.id] = r; S.ready = true; V.page = 'request'; V.id = r.id;
    setOnaylayabilir(true);
    const karar = vi.spyOn(backend, 'siparisOnerisiKarari').mockResolvedValue(true);
    document.body.innerHTML = `<div data-sa-merkez><div id="main"></div><div id="gres">${degisiklikOnerisiHTML(r, true, false)}</div><div id="modal-root"></div></div>`;
    document.querySelector<HTMLElement>('[data-act="sp-oneri-reddet"]')!.click();
    expect(karar).not.toHaveBeenCalled();
    expect(document.querySelector('#sd-oneri-not')!.getAttribute('aria-invalid')).toBe('true');
    document.querySelector<HTMLTextAreaElement>('#sd-oneri-not')!.value = 'ORN ret';
    document.querySelector<HTMLElement>('[data-act="sp-oneri-reddet"]')!.click();
    expect(karar).toHaveBeenCalledWith(r.id, 'ret', 'ORN ret');
  });

  it('geçmiş en yeni üstte; bekleyen R2? ile, R0 en altta; teyit yazılır', () => {
    const kutu = document.createElement('div');
    kutu.innerHTML = degisiklikGecmisiHTML(oneriEkle(talep()), 'qa');
    expect([...kutu.querySelectorAll('li')].map((li) => li.getAttribute('data-sd-gecmis'))).toEqual(['bekliyor', 'onaysiz', 'r0']);
    expect(kutu.querySelector('li')!.textContent).toContain('R2?');
    expect(kutu.querySelector('[data-sd-gecmis="onaysiz"]')!.textContent).toContain('Teyit: ORN telefon');
    // Fiyat görmeyen okuyucuda geçmiş gelmez (S5): bölüm hiç çizilmez.
    const r = talep(); r.siparisGecmisi!.qa!.degisiklikler = null;
    expect(degisiklikGecmisiHTML(r, 'qa')).toBe('');
  });

  it('sipariş metni revizyon numarasıyla gider, son değişikliğin satırı işaretlidir; R0 siparişte işaret yok', () => {
    const r = talep();
    const metin = poText(r, awardOrders(r)[0]!);
    expect(metin).toContain('R1 (değişiklik)');
    expect(metin.split('\n').filter((x) => x.includes('[R1 değişti]')).map((x) => x.slice(0, 14))).toEqual(['1. ORN kalem A']);
    r.siparisGecmisi!.qa!.no = 0;
    expect(poText(r, awardOrders(r)[0]!)).not.toContain('değiş');
  });
});
