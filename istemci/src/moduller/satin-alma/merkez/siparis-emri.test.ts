import { describe, expect, it } from 'vitest';
import type { PurchaseRequest, Quote } from './tipler.ts';
import type { OrderInfo } from './calc.ts';
import { BOS_SIPARIS_EMRI_AYARI, siparisEmriGirdisi, siparisEmriHTML, type SiparisEmriAyari, type SiparisEmriGirdisi } from './siparis-emri.ts';
import { siparisEmriToplami } from '#paylasilan/satin-alma-belgeleri.ts';

// 4418 D6: Satınalma Sipariş Emri (eski form düzeni). Test tur 3-4 (kaçış), 3-5 (döviz, net fiyat, kalem başına KDV), Risk tur 3 (numarasız künye).
const AYAR: SiparisEmriAyari = { ...BOS_SIPARIS_EMRI_AYARI, dokNo: 'ORN.FR.002', revTarihi: '01.01.2026', revNo: '00', gizlilik: 'ORN GİZLİLİK', uyari: 'ORN uyarı', sartname: 'ORN şartname atfı', genelSartlar: ['ORN şart 1', 'ORN şart 2'] };
const temel = (ek: Partial<SiparisEmriGirdisi> = {}): SiparisEmriGirdisi => ({
  siparisNo: 'ORN-SP-1', siparisTarihi: '2026-12-12', rfqNo: 'ORN-RFQ-1', talepNo: 'ORN-ST-1',
  tedarikci: { ad: 'ORN Tedarikçi', kod: '', eposta: 'ted@orn.example' }, veren: { kurum: 'ORN Firma', birim: 'Satın Alma', hazirlayan: 'ORN Alıcı', eposta: '' },
  odeme: '60 gün vade', paraBirimi: 'TRY', teslimYeri: 'ORN ambar', not: '',
  kalemler: [
    { ad: 'ORN Malzeme 1', kod: 'ORN-MLZ-001', ek: [], miktar: 12, birim: 'adet', net: 150, teslim: '2027-01-15' },
    { ad: 'ORN Malzeme 2', kod: '', ek: [], miktar: 3, birim: 'kg', net: 378, teslim: '2027-01-15' },
    { ad: 'ORN Hizmet', kod: '', ek: [], miktar: 1, birim: 'adet', net: 2500, teslim: '2027-01-20' },
  ],
  nakliye: null, digerMasraf: null, kdvOrani: 20, onaylayan: { ad: 'ORN Onaycı', zaman: Date.UTC(2026, 11, 12, 11, 30) }, ...ek,
});
const metin = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d; };

describe('siparisEmriToplami', () => {
  it('Eski form örneği: ara toplam 5.434,00, KDV 1.086,80, genel 6.520,80', () => {
    expect(siparisEmriToplami(temel())).toMatchObject({ ara: 5434, kdv: 1086.8, genel: 6520.8 });
  });
  it('5257: basılan formda KDV ara toplamdan bir kez hesaplanır, kalem kalem yuvarlanmaz', () => {
    // 0,12 x %18 = 0,0216 -> 0,02; kalem kalem olsa 3 x 0,01 = 0,03 olurdu.
    const g = temel({ kdvOrani: 18, kalemler: [1, 2, 3].map((i) => ({ ad: `ORN ${String(i)}`, kod: '', ek: [], miktar: 1, birim: 'adet', net: 0.04, teslim: '' })) });
    expect(siparisEmriToplami(g)).toMatchObject({ ara: 0.12, kdv: 0.02, genel: 0.14 });
    const basilan = metin(siparisEmriHTML(g, BOS_SIPARIS_EMRI_AYARI, null)).querySelector('tfoot')!.textContent;
    expect(basilan).toContain('0,02');
    expect(basilan).toContain('0,14');
    // Tutar = yuvarla(net x miktar): 0,333 x 3 = 0,999 -> 1,00.
    expect(siparisEmriToplami(temel({ kalemler: [{ ad: 'ORN', kod: '', ek: [], miktar: 3, birim: 'adet', net: 0.333, teslim: '' }] })).satirlar[0]!.tutar).toBe(1);
  });
  it('fiyatı olmayan kalem ya da bilinmeyen KDV: toplam ve KDV boş (sıfır uydurulmaz)', () => {
    const g = temel();
    expect(siparisEmriToplami({ ...g, kdvOrani: null })).toMatchObject({ ara: 5434, kdv: null, genel: null });
    const eksik = siparisEmriToplami({ ...g, kalemler: [...g.kalemler, { ad: 'ORN fiyatsız', kod: '', ek: [], miktar: 1, birim: 'adet', net: null, teslim: '' }] });
    expect(eksik).toMatchObject({ ara: null, kdv: null, genel: null });
  });
});

describe('siparisEmriHTML', () => {
  it('eski form düzeni: başlık, künye, kutular, kalem tablosu, toplamlar, şartlar, üç imza', () => {
    const d = metin(siparisEmriHTML(temel(), AYAR, null));
    const m = d.textContent ?? '';
    expect(d.querySelector('.doc.doc-istek.doc-ekf')).not.toBeNull();
    for (const x of ['SATINALMA SİPARİŞ EMRİ', 'ORN.FR.002', 'ORN-SP-1', '12.12.2026', 'ORN-RFQ-1', 'ORN Tedarikçi', 'E-posta: ted@orn.example', 'ORN Firma',
      'Satın Alma · ORN Alıcı', '60 gün vade', 'ORN ambar', '1.800,00', '5.434,00', '1.086,80', '6.520,80', 'ORN şartname atfı', 'ORN şart 2', 'Hazırlayan', 'Tedarikçi teyidi', 'ORN uyarı']) {
      expect(m).toContain(x);
    }
    expect([...d.querySelectorAll('.ekf-kalem thead th')].map((x) => x.textContent)).toEqual(['No', 'Malzeme / hizmet tanımı ve kodu', 'Miktar', 'Birim', 'Birim fiyat', 'KDV %', 'Tutar', 'Teslim tarihi']);
    expect(d.querySelector('.ekf-kalem tbody tr td:last-child')?.textContent).toBe('15.01.2027');
    // Para birimi TL olarak yazılır; onaylayan İstanbul saatiyle.
    expect([...d.querySelectorAll('.ekf-kalem tfoot td.c')].map((x) => x.textContent)).toEqual(['TL', 'TL', 'TL']);
    expect(m).toContain('14:30');
  });

  it('dövizli sipariş: para birimi korunur, TL\'ye çevrilmez', () => {
    const d = metin(siparisEmriHTML(temel({ paraBirimi: 'EUR' }), AYAR, null));
    expect([...d.querySelectorAll('.ekf-kalem tfoot td.c')].map((x) => x.textContent)).toEqual(['EUR', 'EUR', 'EUR']);
    expect(d.textContent).not.toContain('TL');
  });

  it('Onaylandı satırı (numarasız): künyede "verilince yazılır", RFQ ve talep no durur; RFQ yoksa talep no', () => {
    const d = metin(siparisEmriHTML(temel({ siparisNo: null, siparisTarihi: '', rfqNo: null }), AYAR, null));
    const k = [...d.querySelectorAll('.ekf-kunye td')].map((x) => x.textContent);
    expect(k).toEqual(['verilince yazılır', '', 'ORN-ST-1']);
  });

  it('onay adımı kapalı (onaysız sipariş): Onaylayan "—"', () => {
    const d = metin(siparisEmriHTML(temel({ onaylayan: null }), AYAR, null));
    const kutu = [...d.querySelectorAll('.ekf-kutu')].find((x) => x.querySelector('h3')?.textContent === 'Onaylayan');
    expect(kutu?.querySelector('.ekf-kim')?.textContent).toBe('—');
  });

  it('boş ayar boş hücre basar (dok. no, revizyon, gizlilik uydurulmaz)', () => {
    const d = metin(siparisEmriHTML(temel(), BOS_SIPARIS_EMRI_AYARI, null));
    expect([...d.querySelectorAll('.ekf-dg')].map((x) => x.textContent)).toEqual(['', '', '', '']);
    expect(d.querySelector('.ekf-giz2')?.textContent).toBe('');
    expect(d.querySelector('.ekf-alt')).toBeNull();
  });

  it('kaçış: tanım, not, tedarikçi adı ve şablon metnindeki <, &, " betik ya da etiket olmaz', () => {
    const kotu = '<img src=x onerror="alert(1)"> & "ORN"';
    const g = temel({ not: kotu, tedarikci: { ad: kotu, kod: '', eposta: '' }, kalemler: [{ ad: kotu, kod: kotu, ek: [kotu], miktar: 1, birim: 'adet', net: 1, teslim: '' }] });
    const html = siparisEmriHTML(g, { ...AYAR, dokNo: kotu, genelSartlar: [kotu], sartname: kotu }, null);
    const d = metin(html);
    expect(d.querySelector('img')).toBeNull();
    expect(html).not.toContain('<img src=x');
    expect(d.textContent).toContain('& "ORN"');
  });
});

describe('siparisEmriGirdisi', () => {
  const q: Quote = {
    id: 'q1', supplierId: 'f1', supplierName: 'ORN', date: '2026-12-01', validUntil: '', currency: 'USD', fxRate: null, prices: { k1: 100, k2: 9.99 },
    discountPct: 10, shipping: 25, otherCost: 0, deliveryTerm: '', deliveryIncluded: false, leadDays: 10, payDays: 30, advancePct: 0, warrantyMonths: null, compliant: true, note: '',
  };
  const r = {
    id: 't1', no: 'ORN-ST-9', rfqNo: 'ORN-RFQ-9', title: '', needDate: '2027-02-01', status: 'approval', quotes: [q],
    items: [{ id: 'k1', name: 'ORN 1', spec: 'ORN şart', qty: 3, unit: 'adet', istenenTermin: '2027-01-10' }, { id: 'k2', name: 'ORN 2', spec: '', qty: 7, unit: 'kg' }],
    award: { mode: 'single', quoteId: 'q1', by: 'ORN Alıcı', approvals: [{ id: 'a', at: 1, by: 'u', name: 'ORN Onaycı', decision: 'approved', note: '' }], lines: [{ id: 1, itemId: 'k2', quoteId: 'q1', expectedDate: '2027-01-05' }], tedarikciNotu: 'ORN not' },
  } as unknown as PurchaseRequest;
  const o = { qid: 'q1', q, supplierId: 'f1', items: r.items, orderNo: '', poNo: '', orderDate: '', expectedDate: '' } as unknown as OrderInfo;
  const kaynak = { tedarikci: { ad: 'ORN', eposta: '' }, kurum: { unvan: 'ORN Firma', eposta: '' }, ayar: { ...BOS_SIPARIS_EMRI_AYARI, teslimYeri: 'ORN ambar', kdvOrani: '20' } };

  it('net birim fiyat iskonto düşülmüş; teslim satır termini, yoksa kalemin istenen teslimi; nakliye ayrı satır; para birimi siparişinki', () => {
    const g = siparisEmriGirdisi(r, o, '', kaynak);
    expect(g.kalemler.map((k) => [k.net, k.teslim])).toEqual([[90, '2027-01-10'], [9.99 * 0.9, '2027-01-05']]);
    expect(g).toMatchObject({ siparisNo: null, rfqNo: 'ORN-RFQ-9', paraBirimi: 'USD', nakliye: 25, kdvOrani: 20, teslimYeri: 'ORN ambar', not: 'ORN not', onaylayan: { ad: 'ORN Onaycı' } });
    // 8,991 x 7 = 62,937 -> 62,94; 90 x 3 = 270; + nakliye 25 = 357,94; KDV 357,94 x %20 = 71,588 -> 71,59.
    expect(siparisEmriToplami(g)).toMatchObject({ ara: 357.94, kdv: 71.59, genel: 429.53 });
  });

  it('5580: Tedarikçi kutusunda yalnız siparişte seçilen adres yazar; bölünmüş kararda her siparişin kendi adresi', () => {
    const kutu = (r3: PurchaseRequest) => siparisEmriHTML(siparisEmriGirdisi(r3, o, '', kaynak), BOS_SIPARIS_EMRI_AYARI, null);
    expect(siparisEmriGirdisi(r, o, '', kaynak).tedarikci.adres).toBe('');
    expect(kutu({ ...r, award: { ...r.award!, tedarikciAdresi: 'ORN <Cad.> 5' } })).toContain('ORN &lt;Cad.&gt; 5');
    const bolunmus = { ...r, award: { ...r.award!, mode: 'split', tedarikciAdresi: 'ORN tek', orders: { q1: { tedarikciAdresi: 'ORN q1' }, q2: { tedarikciAdresi: 'ORN q2' } } } } as unknown as PurchaseRequest;
    expect(siparisEmriGirdisi(bolunmus, o, '', kaynak).tedarikci.adres).toBe('ORN q1');
  });

  it('5634, 5637: kod ve ad sipariş anındaki karttan; alternatifli satırda istenen kartın adı, tanımı ve özelliği yazmaz; kodsuz eski kopyada belge eskisi gibi', () => {
    const kart = { kalite: 'ORN-K1', durum: null, islem: null, olcu: 'Ø20', aciklama: null, ayrinti: [] };
    const kalem = { ...r.items[0]!, malzeme: { ...kart, kod: 'ORN-KOD-1' } }, o2 = { ...o, items: [kalem, r.items[1]!] } as OrderInfo;
    const alt = { ...kart, kalite: 'ORN-K2', olcu: 'Ø25', kod: 'ORN-ALT-1', ad: 'ORN alternatif' }, ikame = { kod: 'ORN-ALT-1', istenenKod: 'ORN-KOD-1' };
    const ilk = (status: string, satir: object, q2: object = {}) => {
      const g = siparisEmriGirdisi({ ...r, status, award: { ...r.award!, lines: [{ id: 1, itemId: 'k1', quoteId: 'q1', ...satir }] } } as PurchaseRequest, { ...o2, q: { ...q, ...q2 } }, '', kaynak);
      return [g.kalemler[0]!.ad, g.kalemler[0]!.kod];
    };
    expect(ilk('ordered', { malzeme: { ...kart, kod: 'ORN-KOD-1', ad: 'ORN kart' } })).toEqual(['ORN 1', 'ORN-KOD-1 · Ø20 · ORN şart']);
    expect(ilk('ordered', { malzeme: alt, ikame })).toEqual(['ORN alternatif', 'ORN-ALT-1 · ORN-K2 · Ø25']);
    expect(ilk('ordered', { malzeme: kart, ikame })).toEqual(['ORN 1', 'Ø20 · ORN şart']);
    expect(ilk('approval', {})).toEqual(['ORN 1', 'ORN-KOD-1 · Ø20 · ORN şart']);
    expect(ilk('approval', {}, { alternatives: { k1: { kalite: 'ORN-K2', durum: null, yuzey: null, olcu: {} } } })).toEqual(['ORN 1', 'Alternatif malzeme · ORN-K2 · adı ve kodu sipariş verilince yazılır']);
  });

  it('5314: fason kalemin şartnamesi kendi kaleminde kâğıda taşınır; şartnamesiz kalemde alan yoktur', () => {
    const sartnameler = [{ ad: 'KPL-ORN, sürüm 2', ayrinti: ['Tip: II'] }];
    const o2 = { ...o, items: [r.items[0]!, { ...r.items[1]!, sartnameler }] } as OrderInfo;
    expect(siparisEmriGirdisi(r, o2, '', kaynak).kalemler.map((k) => k.sartnameler)).toEqual([undefined, sartnameler]);
  });

  it('5258: kademeli kalemde sipariş miktarının düştüğü kademe yazılır; satır yoksa en az miktar sayılır, satır varsa satırın miktarı', () => {
    const kq: Quote = { ...q, tiers: { k1: [{ min: 5, price: 80 }, { min: 20, price: 60 }] }, minQty: { k1: 5 } };
    const net = (r3: PurchaseRequest) => { const k = siparisEmriGirdisi(r3, { ...o, q: kq }, '', kaynak).kalemler[0]!; return [k.miktar, k.net]; };
    const satirla = (qty: number) => ({ ...r, award: { ...r.award!, lines: [{ id: 1, itemId: 'k1', quoteId: 'q1', qty }] } }) as unknown as PurchaseRequest;
    expect(net(r)).toEqual([5, 72]);
    expect(net(satirla(4))).toEqual([4, 90]);
    expect(net(satirla(5))).toEqual([5, 72]);
    expect(net(satirla(20))).toEqual([20, 54]);
  });

  it('4921: oran siparişte seçilmediyse finansın genel oranı basılır, şablondaki yalnız ikisi de yoksa', () => {
    const kdv = (kdvOrani: string | null, genelKdvOrani: string | null) =>
      siparisEmriGirdisi({ ...r, siparisGecmisi: { q1: { no: 0, kdvOrani, genelKdvOrani, degisiklikler: null } } }, o, '', { ...kaynak, ayar: { ...kaynak.ayar, kdvOrani: '18' } }).kdvOrani;
    expect([kdv('10', '20'), kdv(null, '20'), kdv(null, null), kdv('0', '20')]).toEqual([10, 20, 18, 0]);
  });

  it('siparişte girilen KDV oranı şablonun önüne geçer; son kayıt ret ise onaylayan yok', () => {
    const r2 = { ...r, siparisGecmisi: { q1: { no: 0, kdvOrani: '10', degisiklikler: null } }, award: { ...r.award!, approvals: [{ id: 'a', at: 1, by: 'u', name: 'ORN', decision: 'rejected', note: '' }] } } as unknown as PurchaseRequest;
    const g = siparisEmriGirdisi(r2, o, '2027-03-01', kaynak);
    expect(g.kdvOrani).toBe(10);
    expect(g.onaylayan).toBeNull();
    // Satır termini yoksa siparişin beklenen teslimi istenen teslimden önce gelir.
    expect(g.kalemler[0]!.teslim).toBe('2027-03-01');
  });
});
