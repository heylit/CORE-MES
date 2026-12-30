import { describe, expect, it } from 'vitest';
import { grupSiparisBelgesi, grupSiparisMetni, poText, siparisMetniGovdesi } from './docs.ts';
import { ONAYLI } from './onayli.ts';
import { S } from './store.ts';
import { ORNEK_LISTE } from '../tedarikciler/ornek.ts';
import type { OrderInfo } from './calc.ts';
import type { PurchaseRequest, Quote } from './tipler.ts';

// Kayıt bulgusu: sipariş metninde doldurulmamış "Teslimat adresi: [adres]" kalıyordu. Adres verisi yokken satır hiç yazılmaz.
const q = {
  id: 'q1', supplierId: '', supplierName: 'Deneme Tedarikçi', date: '2026-10-16', validUntil: '', currency: 'TRY', fxRate: null,
  prices: { k1: 10 }, discountPct: 0, shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true, leadDays: null,
  payDays: 30, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
} as Quote;
const o = {
  qid: 'q1', q, supplierId: '', items: [{ id: 'k1', name: 'Deneme kalem', qty: '2', unit: 'adet' }],
  orderNo: 'SA-1', poNo: '', orderDate: '', expectedDate: '', deliveredDate: '', quality: '', excess: [], logo: null,
} as unknown as OrderInfo;
const r = { no: 'ST-1', title: 'Deneme talep' } as unknown as PurchaseRequest;

describe('Sipariş metni', () => {
  it('doldurulmamış adres yer tutucusu yazmaz', () => {
    const metin = poText(r, o);
    expect(metin).toContain('Deneme kalem');
    expect(metin).not.toContain('[adres]');
    expect(metin).not.toContain('Teslimat adresi');
  });

  it('5258: kademeli kalemin satırı ve toplamı sipariş miktarının kademesinden', () => {
    const k = { ...o, q: { ...q, prices: { k1: 12 }, tiers: { k1: [{ min: 5, price: 8 }] } } } as OrderInfo;
    const rk = { ...r, award: { mode: 'single', quoteId: 'q1', lines: [{ id: 1, itemId: 'k1', quoteId: 'q1', qty: 10 }] } } as unknown as PurchaseRequest;
    const satir = poText(rk, k).split('\n').find((x) => x.startsWith('1. '))!;
    expect(satir).toMatch(/10 adet × \D*8,00.* = \D*80,00/);
    expect(poText(r, k).split('\n').find((x) => x.startsWith('1. '))).toMatch(/2 adet × \D*12,00.* = \D*24,00/);
  });

  it('5637: alternatifle verilen satırda alternatifin adı ve kodu yazar; kodsuz eski kopyada metin değişmez', () => {
    const satir = (malzeme: object) => poText({ ...r, award: { mode: 'single', quoteId: 'q1', lines: [{ id: 1, itemId: 'k1', quoteId: 'q1', qty: 2, malzeme, ikame: { kod: 'ORN-ALT', istenenKod: 'ORN-IST' } }] } } as unknown as PurchaseRequest, o)
      .split('\n').find((x) => x.startsWith('1. '))!;
    expect(satir({ kalite: 'ORN-K2', durum: null, olcu: null, kod: 'ORN-ALT', ad: 'ORN alternatif' })).toMatch(/^1\. ORN alternatif \(ORN-ALT · ORN-K2\): 2 adet/);
    expect(satir({ kalite: 'ORN-K2', durum: null, olcu: null })).toMatch(/^1\. Deneme kalem: 2 adet/);
  });

  it('TMI A11: konu talep numarasını değil sipariş numarasını yazar; Logo numarası varsa yanında', () => {
    expect(poText(r, o).split('\n')[0]).toBe('Konu: Sipariş SA-1, Deneme talep');
    expect(poText(r, { ...o, poNo: 'LG-9' } as OrderInfo).split('\n')[0]).toBe('Konu: Sipariş SA-1 / LG-9, Deneme talep');
    // Numara oluşmadan talep numarası sipariş numarası gibi yazılmaz (SA-9).
    expect(poText(r, { ...o, orderNo: '' } as OrderInfo).split('\n')[0]).toBe('Konu: Sipariş (talep ST-1), Deneme talep');
  });

  it('3279 a: şartlı onaylı firmanın Kalite şartı sipariş metnine yazılır; onaylı firmada şart satırı yok', () => {
    const onceki = ONAYLI.veri;
    const malzemeler = S.materials;
    try {
      ONAYLI.veri = ORNEK_LISTE;
      S.materials = { m10: { id: 'm10', code: 'm10', name: 'Deneme ısıl', category: '', unit: 'adet', spec: '', notes: '', aliases: [], createdAt: 0, malzemeNo: 10 } };
      const rk = { ...r, items: [{ id: 'k1', name: 'Deneme ısıl', materialId: 'm10', qty: '2', unit: 'adet' }] } as unknown as PurchaseRequest;
      expect(poText(rk, { ...o, supplierId: '2' } as OrderInfo)).toContain('Kalite şartı: ORN şart: her partide rapor');
      expect(poText(rk, { ...o, supplierId: '1' } as OrderInfo)).not.toContain('Kalite şartı');
      // Arayüz 3279 0003: şart sipariş notuna önceden dolar ve değiştirilebilir (salt okunur metin değil).
      const kap = document.createElement('div');
      kap.innerHTML = siparisMetniGovdesi(rk, { ...o, supplierId: '2' } as OrderInfo);
      const alan = kap.querySelector('textarea')!;
      expect(alan.readOnly).toBe(false);
      expect(alan.value).toContain('Kalite şartı: ORN şart: her partide rapor');
      expect(kap.querySelector(`#${alan.getAttribute('aria-describedby') ?? ''}`)?.textContent).toBe('Değişiklik kaydedilmez; kopyalayıp tedarikçiye gönderin.');
      // 3279-2 a: proje müşterisinin şartı da yazılır.
      ONAYLI.veri = { ...ORNEK_LISTE, projeMusterileri: [{ projeId: 8, musteriFirmaId: 51, musteriAd: 'ORN-Müşteri Kara' }] };
      expect(poText({ ...rk, projeId: 8 } as PurchaseRequest, { ...o, supplierId: '1' } as OrderInfo)).toContain('ORN-Müşteri Kara şartı: ORN müşteri şartı');
    } finally {
      ONAYLI.veri = onceki;
      S.materials = malzemeler;
    }
  });
});

describe('4217 D3: grup sipariş metni', () => {
  const talep = (id: string, siparisId: number, fiyat: number, ek: Partial<Quote> = {}): PurchaseRequest => ({
    id, no: `ST-${id}`, title: `Deneme ${id}`, items: [{ id: `${id}k`, name: `Deneme kalem ${id}`, qty: 2, unit: 'adet' }],
    quotes: [{ ...q, id: `q${id}`, supplierId: 'fa', prices: { [`${id}k`]: fiyat }, ...ek }],
    award: { mode: 'single', quoteId: `q${id}`, orderNo: `SA-${id}`, siparisId, lines: [] },
  }) as unknown as PurchaseRequest;
  const grup = { no: 'GR-1', uyeler: [
    { siparisId: 1, talepId: 'a', talepNo: 'ST-a', no: 'SA-a', siparisNo: '' },
    { siparisId: 2, talepId: 'b', talepNo: 'ST-b', no: 'SA-b', siparisNo: '' },
  ] };
  it('üyeler sırayla, ara toplamlı; grup toplamı üyelerin toplamı; ödeme aynıysa bir kez sonda', () => {
    S.requests = { a: talep('a', 1, 10), b: talep('b', 2, 5) };
    S.suppliers = { fa: { id: 'fa', name: 'Deneme Tedarikçi', contact: 'Deneme Yetkili' } as never };
    const m = grupSiparisMetni(grup);
    expect(m.split('\n')[0]).toBe('Konu: Sipariş grubu GR-1 (2 sipariş)');
    expect(m).toContain('Sayın Deneme Yetkili,');
    expect(m.indexOf('Sipariş SA-a')).toBeLessThan(m.indexOf('Sipariş SA-b'));
    expect(m.match(/Ara toplam: /g)).toHaveLength(2);
    expect(m).toMatch(/Grup toplamı: .*30/);
    expect(m.match(/Ödeme: /g)).toHaveLength(1);
    expect(m.lastIndexOf('Ödeme: ')).toBeGreaterThan(m.indexOf('Grup toplamı'));
  });
  it('ödeme koşulu farklıysa her siparişin altında yazılır; okunamayan üye adıyla yazılır, toplama katılmaz', () => {
    S.requests = { a: talep('a', 1, 10), b: talep('b', 2, 5, { payDays: 60 }) };
    let m = grupSiparisMetni(grup);
    expect(m.match(/Ödeme: /g)).toHaveLength(2);
    expect(m.lastIndexOf('Ödeme: ')).toBeLessThan(m.indexOf('Grup toplamı'));
    S.requests = { a: talep('a', 1, 10) };
    m = grupSiparisMetni(grup);
    expect(m).toContain('Sipariş SA-b (talep ST-b)');
    expect(m).toContain('Sipariş ayrıntısı okunamadı.');
    expect(m).toMatch(/Grup toplamı: .*20/);
  });
  it('yazdırma belgesi kullanıcı girdisini kaçışlar (başlık, kalem adı, yetkili); ham etiket çıkmaz', () => {
    const r = talep('a', 1, 10);
    S.requests = { a: { ...r, title: '<b>ORN</b>', items: [{ ...r.items[0]!, name: '<i>ORN kalem</i>' }] } as PurchaseRequest, b: talep('b', 2, 5) };
    S.suppliers = { fa: { id: 'fa', name: 'Deneme Tedarikçi', contact: '<script>x</script>' } as never };
    const h = grupSiparisBelgesi(grup);
    expect(h).toContain('&lt;b&gt;ORN&lt;/b&gt;');
    expect(h).toContain('&lt;i&gt;ORN kalem&lt;/i&gt;');
    expect(h).toContain('&lt;script&gt;');
    expect(h).not.toMatch(/<b>|<i>|<script>/);
    expect(h.startsWith('<div class="doc"><pre class="sa-sg-belge">')).toBe(true);
  });
});
