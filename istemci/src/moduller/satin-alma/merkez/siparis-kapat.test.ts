import { describe, expect, it } from 'vitest';
import type { PurchaseRequest, Quote } from './tipler.ts';
// Uygulamadaki yükleme sırası: store önce.
import './store.ts';
import { awardOrders, iadeBekleyenler } from './calc.ts';
import { kapananKalemler, kapatilabilirSiparisler, kapatilacakSiparis, kapatmaBasligi, kapatmaOzetiHTML, yenidenAlinacaklar, type KapananKalem } from './siparis-kapat.ts';

// 5692: kapatma penceresinin verisi. Veriler uydurmadır.
const logo = (ek: object = {}) => ({ durum: 'gonderildi', kayitNo: '900', hata: null, iptalDurumu: null, iptalHata: null, kapatmaDurumu: null, kapatmaHata: null, logodanAlindi: false, ...ek }) as never;
const teklif = (id: string, ad: string, fiyatlar: Record<string, number>) => ({ id, supplierId: ad, supplierName: ad, prices: fiyatlar, currency: 'TRY' }) as unknown as Quote;
const kalem = (id: string, ad: string, kod: string | null) => ({ id, materialId: null, name: ad, spec: '', qty: 1, unit: 'adet', malzeme: kod === null ? null : { no: 1, kod } }) as never;
const talep = (ek: { qa?: object; qb?: object } = {}): PurchaseRequest => ({
  id: 't1', no: 'ST-ORN-1', title: 'ORN', status: 'ordered', items: [kalem('k1', 'ORN mil', 'ORN-MIL'), kalem('k2', 'ORN <pim>', null), kalem('k3', 'ORN lama', 'ORN-LAMA')],
  quotes: [teklif('qa', 'ORN Tedarik A', { k1: 1, k2: 1 }), teklif('qb', 'ORN Tedarik B', { k3: 1 })], log: [], rfqs: [],
  kalemEmirleri: [{ kalemId: 'k1', emirNo: 'ORN-UE-1', hal: 'acik' }, { kalemId: 'k2', emirNo: 'ORN-UE-2', hal: 'iptal' }, { kalemId: 'k3', emirNo: 'ORN-UE-3', hal: 'bitti' }],
  award: { mode: 'split', quoteId: null, splits: { k1: 'qa', k2: 'qa', k3: 'qb' }, orders: { qa: { orderNo: 'SP-ORN-A', logo: logo(), ...ek.qa }, qb: { orderNo: 'SP-ORN-B', logo: logo(), ...ek.qb } },
    lines: [{ id: 1, itemId: 'k1', quoteId: 'qa', qty: 10, unit: 'adet', received: 3 }, { id: 2, itemId: 'k2', quoteId: 'qa', qty: 4, unit: 'adet', received: null }, { id: 3, itemId: 'k3', quoteId: 'qb', qty: 2.5, unit: 'kg', received: null }] },
}) as unknown as PurchaseRequest;

describe('5692 kapatma penceresinin verisi', () => {
  it('yalnız kalanı olan kalemler: kod, sipariş, gelen, kapanacak ve bağlı emir', () => {
    const r = talep();
    expect(kapananKalemler(r, 'qa')).toEqual([
      { itemId: 'k1', kod: 'ORN-MIL', ad: 'ORN mil', miktar: 10, gelen: 3, kapanacak: 7, birim: 'adet', emir: { no: 'ORN-UE-1', hal: 'acik' } },
      { itemId: 'k2', kod: '', ad: 'ORN <pim>', miktar: 4, gelen: 0, kapanacak: 4, birim: 'adet', emir: { no: 'ORN-UE-2', hal: 'iptal' } },
    ]);
    r.award!.lines![0]!.received = 10;
    expect(kapananKalemler(r, 'qa').map((k) => k.itemId)).toEqual(['k2']);
    // Fazla gelen kalemin kapanacağı eksi yazılmaz.
    r.award!.lines![1]!.received = 5;
    expect(kapananKalemler(r, 'qa')).toEqual([]);
  });
  it('yeniden alınacaklar: yalnız açık emir, emir başına toplanır, farklı birimler ayrı', () => {
    const k = (kapanacak: number, birim: string, no: string, hal: 'acik' | 'bitti' | 'iptal'): KapananKalem => ({ itemId: 'x', kod: '', ad: '', miktar: 1, gelen: 0, kapanacak, birim, emir: { no, hal } });
    expect(yenidenAlinacaklar([k(5, 'adet', 'ORN-UE-1', 'acik'), k(2, 'adet', 'ORN-UE-1', 'acik'), k(1.5, 'kg', 'ORN-UE-1', 'acik'), k(3, 'adet', 'ORN-UE-2', 'iptal'), k(3, 'adet', 'ORN-UE-3', 'bitti'), { ...k(9, 'adet', '', 'acik'), emir: null }]))
      .toEqual(['ORN-UE-1 için 7 adet ve 1,5 kg gelmeyecek; yeniden alınması gerekir.']);
  });
  it('istenen sipariş kapatılamıyorsa nedeni söylenir, öteki siparişe geçilmez', () => {
    const neden = (ek: Parameters<typeof talep>[0]) => kapatilacakSiparis(talep(ek), 'qa');
    expect(neden({})).toEqual({ qid: 'qa' });
    expect(neden({ qa: { kapanis: 'kalani' } })).toEqual({ neden: 'SP-ORN-A zaten kapatılmış.' });
    expect(neden({ qa: { logo: logo({ kapatmaDurumu: 'hata' }) } })).toEqual({ neden: 'SP-ORN-A zaten kapatılmış.' });
    expect(neden({ qa: { logo: logo({ iptalDurumu: 'bekliyor' }) } })).toEqual({ neden: 'SP-ORN-A iptal edilmiş; kapatılacak kalan yok.' });
    expect(neden({ qa: { deliveredDate: '2026-10-10' } })).toEqual({ neden: 'SP-ORN-A siparişinin bütün malı gelmiş; kapatılacak kalan yok.' });
    expect(neden({ qa: { logo: logo({ kayitNo: null }) } })).toEqual({ neden: "SP-ORN-A Logo'ya gönderilmemiş; yalnız Logo'daki siparişin kalanı kapatılır." });
    expect(neden({ qa: { logo: logo({ logodanAlindi: true }) } })).toEqual({ neden: "SP-ORN-A Logo'dan alındı; kalanı Logo'da kapatılır." });
    // Sipariş söylenmeden (talebin genel menüsünden) ilk kapatılabilir sipariş açılır.
    expect(kapatilacakSiparis(talep({ qa: { kapanis: 'gelmeden' } }), undefined)).toEqual({ qid: 'qb' });
    expect(kapatilabilirSiparisler(talep({ qa: { kapanis: 'gelmeden' } })).map((o) => o.qid)).toEqual(['qb']);
    expect(kapatilacakSiparis(talep({ qa: { kapanis: 'kalani' }, qb: { kapanis: 'gelmeden' } }), undefined)).toEqual({ neden: "Kapatılacak, Logo'ya gönderilmiş açık sipariş yok." });
  });
  it('özet: tedarikçi, kalemler, emri iptal işareti, uyarı; ad metin olarak kaçırılır; bitmiş emirde uyarı yok', () => {
    const r = talep(), [a, b] = awardOrders(r);
    const oku = (o: typeof a) => { const d = document.createElement('div'); d.innerHTML = kapatmaOzetiHTML(r, o!); return d; };
    const ilk = oku(a);
    expect(kapatmaBasligi(a!)).toBe('SP-ORN-A kalanını kapat');
    expect([...ilk.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent?.trim()))).toEqual([
      ['ORN-MIL', 'ORN mil', '10 adet', '3 adet', '7 adet', 'ORN-UE-1'], ['–', 'ORN <pim>', '4 adet', '0 adet', '4 adet', 'ORN-UE-2 emri iptal edildi']]);
    expect(ilk.querySelector('.sa-kapat-uyari')?.textContent).toBe('ORN-UE-1 için 7 adet gelmeyecek; yeniden alınması gerekir.');
    expect(ilk.textContent).toContain('ORN Tedarik A');
    const ikinci = oku(b);
    expect([ikinci.querySelector('.sa-kapat-uyari'), ikinci.querySelector('tbody td:last-child')?.textContent]).toEqual([null, 'ORN-UE-3']);
    r.award!.lines![0]!.received = 10;
    expect(oku(a).textContent).toContain('Tamamı gelen 1 kalem değişmez.');
  });
  it('kapatılan siparişte iade edilenin yenisi beklenmez', () => {
    const iadeli = (qa: object) => { const r = talep({ qa }); r.award!.lines![0]!.iade = 2; return iadeBekleyenler(r, awardOrders(r)[0]!).map((x) => x.miktar); };
    expect([iadeli({}), iadeli({ kapanis: 'kalani' })]).toEqual([[2], []]);
  });
});
