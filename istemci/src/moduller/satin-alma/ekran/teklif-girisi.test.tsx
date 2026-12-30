import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, screen, within } from '@testing-library/react';
import { kirliAdlar } from '../../../ortak/rota/ayrilma-uyarisi.tsx';
import type { PurchaseRequest, Quote } from '../merkez/tipler.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, backend, bump } from '../merkez/store.ts';
import { transport } from '../merkez/tasiyici.ts';
import * as ui from '../merkez/ui.ts';
import * as pdfEkrani from '../pdf-teklif/ekran.ts';
import { taslagiBirak } from '../merkez/karar-matrisi.ts';
import { TEKLIF_KILIDI } from '../merkez/teklif-kilidi.ts';
import { firmaKartAdi } from '../merkez/teklif-kaydi.ts';
import { teklifSatiri } from '../merkez/teklif-listesi.ts';
import { todayStr } from '../merkez/util.ts';
import { TeklifKarsilastirma } from './TeklifKarsilastirma.tsx';
import { bas, ciz, doldur, ikili, islem, K1, K2, karar, kur, kutuAc, merkeziTaklitEt, ONAY, tablo, talep, talepYenilendi, teklif } from './teklif-deneme.tsx';

// Teklifin üç giriş yolu: kalem formu, teklif koşulları penceresi ve toplu giriş tablosu.
let yaz: ReturnType<typeof merkeziTaklitEt>;
beforeEach(() => { yaz = merkeziTaklitEt(); vi.spyOn(transport, 'yazimSonucu').mockResolvedValue(true); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); taslagiBirak(); });

const ac = (r: PurchaseRequest, ayar: object = {}) => {
  kur(r);
  S.settings = { ...DEFAULT_SETTINGS, ...ayar };
  bump();
  // Sayfadaki gibi: teklif yalnız onaydan önceki açık talepte yazılır.
  return ciz(() => { const x = S.requests.t1!; return <TeklifKarsilastirma r={x} rol={['draft', 'rfq', 'eval'].includes(x.status) ? 'alici' : 'okur'} firmalar={teklifSatiri(x, todayStr(), true, firmaKartAdi)!.firmalar} />; });
};
const bos = () => talep({ items: [K1, K2] });
const pencere = () => screen.getAllByRole('dialog').at(-1)!;
const dugme = (ad: string, kok = pencere()) => within(kok).getByRole('button', { name: ad }) as HTMLButtonElement;
const tikla = async (b: HTMLElement) => { await act(async () => { fireEvent.click(b); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }); };
const alan = (ad: string | RegExp, kok = pencere()) => within(kok).getByRole('textbox', { name: ad }) as HTMLInputElement;
const teklifi = (id: string) => S.requests.t1!.quotes.find((q) => q.id === id)!;
const teklifiSon = () => S.requests.t1!.quotes.at(-1)!;
const yazildi = () => yaz.mock.calls.length;

describe('kalem formu', () => {
  it('ilk teklif: para birimi, termin, vade, teslimat türü ve iskonto kalemle girilir; ilk kalemin koşulu teklifin geneli olur', async () => {
    ac(bos(), { minQuotes: 1 });
    kutuAc('ORN-K1', 'ORN Bir');
    doldur(pencere(), /^Birim fiyat/, '12,5');
    doldur(pencere(), 'Termin (gün)', '7');
    doldur(pencere(), /^Vade/, '30');
    doldur(pencere(), 'İskonto %', '10');
    await tikla(dugme('Kaydet'));
    const q = S.requests.t1!.quotes[0]!;
    expect(q).toMatchObject({ supplierId: 'f1', currency: 'TRY', prices: { k1: 12.5 }, leadDays: 7, payDays: 30, lineTerms: { k1: { disc: 10 } } });
    expect(S.requests.t1!.status).toBe('eval');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('5497: tutar kutusu vadeli kalemde ödenecek tutarı yazar, peşin değer yanındadır; kur yokken nedeni kurdur', () => {
    ac(bos(), { currencies: { ...DEFAULT_SETTINGS.currencies, EUR: { rate: null, monthly: 0.3 } } });
    kutuAc('ORN-K1', 'ORN Bir');
    doldur(pencere(), /^Birim fiyat/, '1000');
    doldur(pencere(), /^Vade/, '60');
    expect(pencere().textContent).toMatch(/Bu teklifte tutar2\.000 ₺KDV hariç; peşin değeri 1\.\d{3} ₺/);
    fireEvent.change(within(pencere()).getByRole('combobox', { name: /^Para birimi/ }), { target: { value: 'EUR' } });
    expect(pencere().textContent).toMatch(/Bu teklifte tutar–kur yazınca hesaplanır/);
  });

  it('kuru bilinmeyen dövizde kur yazılmadan kaydedilmez; yazılınca kaydedilir', async () => {
    ac(bos(), { ratesDate: todayStr() });
    kutuAc('ORN-K1', 'ORN Bir');
    doldur(pencere(), /^Birim fiyat/, '3');
    fireEvent.change(within(pencere()).getByRole('combobox', { name: /^Para birimi/ }), { target: { value: 'EUR' } });
    await tikla(dugme('Kaydet'));
    expect(yazildi()).toBe(0);
    expect(pencere().textContent).toMatch(/kur/i);
    expect(alan(/^Birim fiyat \(EUR\)/).value).toBe('3');
    doldur(pencere(), /^Teklif günü kuru/, '41');
    await tikla(dugme('Kaydet'));
    expect(S.requests.t1!.quotes[0]).toMatchObject({ currency: 'EUR', fxRate: 41, prices: { k1: 3 } });
  });

  it('hatalı değer işaretlenir, kaydedilmez, yazılan durur; boş fiyat "Birim fiyat yazın" der', async () => {
    ac(bos());
    kutuAc('ORN-K1', 'ORN İki');
    await tikla(dugme('Kaydet'));
    expect(within(pencere()).getByText('Birim fiyat yazın.')).toBeTruthy();
    doldur(pencere(), /^Birim fiyat/, '-4');
    doldur(pencere(), 'Termin (gün)', '2,5');
    await tikla(dugme('Kaydet'));
    expect(within(pencere()).getByText('Değer eksi olamaz.')).toBeTruthy();
    expect(alan('Termin (gün)').getAttribute('aria-invalid')).toBe('true');
    expect([alan(/^Birim fiyat/).value, yazildi()]).toEqual(['-4', 0]);
  });

  it('sonuç yazarken değişir: sıradaki yeri ve tutarı görünür, kayıt değişmez', () => {
    ac(ikili());
    kutuAc('ORN-K1', 'ORN İki');
    const sira = () => within(within(pencere()).getByRole('region', { name: 'Bu kalemin teklifleri' })).getAllByRole('listitem').map((x) => x.textContent);
    expect(sira()).toEqual(['ORN Bir10,00 ₺', 'ORN İki12,00 ₺']);
    expect(pencere().textContent).toContain('2. sırada');
    doldur(pencere(), /^Birim fiyat/, '8');
    expect(sira()).toEqual(['ORN İki8,00 ₺', 'ORN Bir10,00 ₺']);
    expect(pencere().textContent).toContain('En uygun');
    expect(pencere().textContent).toMatch(/Bu teklifte tutar16 ₺/);
    expect([yazildi(), teklifi('q2').prices.k1]).toEqual([0, 12]);
  });

  it('dokunulmadan kaydetmek yazmaz; başka alan değişince kademe, en az miktar ve öteki kalem korunur', async () => {
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }, { tiers: { k1: [{ min: 1, price: 10 }, { min: 10, price: 8 }] }, minQty: { k2: 5 } })] }));
    kutuAc('ORN-K1', 'ORN Bir');
    await tikla(dugme('Kaydet'));
    expect(yazildi()).toBe(0);
    kutuAc('ORN-K1', 'ORN Bir');
    doldur(pencere(), /^Vade/, '45');
    await tikla(dugme('Kaydet'));
    expect(teklifi('q1')).toMatchObject({ prices: { k1: 10, k2: 20 }, payDays: 0, lineTerms: { k1: { pay: 45 } }, minQty: { k2: 5 } });
    expect(teklifi('q1').tiers?.k1).toHaveLength(2);
  });

  it('"Kaydet, sonraki" kaydedip aynı tedarikçinin öteki kalemine geçer', async () => {
    ac(ikili());
    kutuAc('ORN-K1', 'ORN Bir');
    expect(dugme('Önceki kalem').disabled).toBe(true);
    doldur(pencere(), /^Birim fiyat/, '11');
    await tikla(dugme('Kaydet, sonraki'));
    expect(teklifi('q1').prices.k1).toBe(11);
    expect(screen.getByRole('dialog', { name: 'ORN-K2 · ORN Bir' })).toBeTruthy();
    expect(alan(/^Birim fiyat/).value).toBe('20');
  });

  it('5124: talep değiştiyse "Eski fiyat geçerli" yalnız o kalem için gider', async () => {
    const gecerli = vi.spyOn(backend, 'fiyatGecerli').mockResolvedValue(true);
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }, { talepDegisimi: { k1: 'fiyat' } } as Partial<Quote>)] }));
    kutuAc('ORN-K1', 'ORN Bir');
    await tikla(dugme('Eski fiyat geçerli'));
    expect(gecerli).toHaveBeenCalledWith('t1', 'q1', ['k1']);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('teklif koşulları penceresi', () => {
  const satirAc = (kalem: string) => { fireEvent.click(dugme(`${kalem}: genel koşul`)); };
  const paraSec = (para: string) => { fireEvent.click(within(within(pencere()).getByRole('group', { name: 'Para birimi' })).getByRole('radio', { name: new RegExp(para) })); };

  it('teklifi olmayan tedarikçide bütün kalemlerin fiyatı ve koşullar tek pencerede girilir', async () => {
    ac(bos());
    islem('ORN Bir', 'Teklif gir');
    expect(screen.getByRole('dialog', { name: /^Teklif gir ORN Bir/ })).toBeTruthy();
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    doldur(pencere(), 'ORN-K2: birim fiyat', '20');
    doldur(pencere(), 'Genel iskonto %', '5');
    doldur(pencere(), 'Avans %', '30');
    await tikla(dugme('Kaydet'));
    expect(S.requests.t1!.quotes).toMatchObject([{ supplierId: 'f1', prices: { k1: 10, k2: 20 }, discountPct: 5, advancePct: 30 }]);
  });

  it('5497: satırdaki termin, vade ve teslimat yalnız o kalemindir, boş satır genel koşulu alır', async () => {
    ac(bos());
    islem('ORN Bir', 'Teklif gir');
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    satirAc('ORN-K1');
    doldur(pencere(), 'ORN-K1: termin (gün)', '7');
    satirAc('ORN-K2');
    doldur(pencere(), 'ORN-K2: birim fiyat', '20');
    doldur(pencere(), 'Termin (gün)', '15');
    doldur(pencere(), 'Vade (gün)', '30');
    expect(alan('ORN-K2: termin (gün)').placeholder).toBe('genel: 15');
    expect(pencere().textContent).toContain('Ödenecek tutar80 ₺2/2 kalem · KDV hariç · peşin değeri');
    await tikla(dugme('Kaydet'));
    const q = S.requests.t1!.quotes[0]!;
    expect([q.leadDays, q.payDays, q.lineTerms!.k1!.lead, q.lineTerms!.k2!.lead, q.lineTerms!.k1!.pay]).toEqual([15, 30, 7, null, null]);
  });

  it('5497: toplam çizilemezken gerçek nedeni yazar: fiyat, hatalı kutu ya da kur', () => {
    ac(bos(), { currencies: { ...DEFAULT_SETTINGS.currencies, EUR: { rate: null, monthly: 0.3 } } });
    islem('ORN Bir', 'Teklif gir');
    const durum = () => within(pencere()).getByRole('status').textContent;
    expect(durum()).toBe('Ödenecek tutar–fiyat yazınca hesaplanır');
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    expect(durum()).toMatch(/^Ödenecek tutar20 ₺1\/2 kalem/);
    doldur(pencere(), 'Genel iskonto %', 'yüz');
    expect(durum()).toBe('Ödenecek tutar–hatalı kutu düzelince hesaplanır');
    doldur(pencere(), 'Genel iskonto %', '');
    paraSec('EUR');
    expect(durum()).toBe('Ödenecek tutar–kur yazınca hesaplanır');
    doldur(pencere(), 'Teklif günü kuru (1 EUR)', '50');
    expect(durum()).toMatch(/^Ödenecek tutar1\.000 ₺/);
  });

  it('5497: genel koşul boşsa ilk satırın koşulu öteki kalemlere geçmez', async () => {
    ac(bos());
    islem('ORN Bir', 'Teklif gir');
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    satirAc('ORN-K1');
    doldur(pencere(), 'ORN-K1: vade (gün)', '60');
    doldur(pencere(), 'ORN-K2: birim fiyat', '20');
    await tikla(dugme('Kaydet'));
    expect(teklifiSon()).toMatchObject({ payDays: 0, leadDays: null, lineTerms: { k1: { pay: 60 }, k2: { pay: null } } });
  });

  it('5497: imleç ilk fiyatta açılır; Enter alttaki fiyata, son fiyattan genel termine geçer, yarım form kaydetmez', () => {
    ac(bos());
    islem('ORN Bir', 'Teklif gir');
    expect(document.activeElement).toBe(alan('ORN-K1: birim fiyat'));
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    expect(document.activeElement).toBe(alan('ORN-K2: birim fiyat'));
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    expect(document.activeElement).toBe(alan('Termin (gün)'));
    expect(yazildi()).toBe(0);
  });

  it('5497: fiyatsız satıra yazılan koşul sessizce düşmez', async () => {
    ac(bos());
    islem('ORN Bir', 'Teklif gir');
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    satirAc('ORN-K2');
    doldur(pencere(), 'ORN-K2: vade (gün)', '30');
    await tikla(dugme('Kaydet'));
    expect(yazildi()).toBe(0);
    expect(document.activeElement).toBe(alan('ORN-K2: birim fiyat'));
    expect(within(pencere()).getByText('Birim fiyat yazın.')).toBeTruthy();
  });

  it('5497: kapalı "Diğer koşullar" tutarı etkileyen değeri yazar; içindeki hatalı kutu bölümü açar', async () => {
    ac(bos());
    islem('ORN Bir', 'Teklif gir');
    const diger = () => pencere().querySelector('details')!;
    expect([diger().open, diger().querySelector('summary')!.textContent]).toEqual([false, 'Diğer koşullaravans, iskonto, nakliye, masraf, garanti, not']);
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    doldur(pencere(), 'Genel iskonto %', '5');
    fireEvent.click(within(pencere()).getByRole('checkbox', { name: 'Nakliye fiyata dahil' }));
    doldur(pencere(), 'Nakliye (TRY)', '40');
    expect(diger().querySelector('summary')!.textContent).toBe('Diğer koşullarİskonto %5 · Nakliye 40 TRY');
    doldur(pencere(), 'Avans %', '3x');
    await tikla(dugme('Kaydet'));
    expect([yazildi(), diger().open]).toEqual([0, true]);
    expect(document.activeElement).toBe(alan('Avans %'));
  });

  it('fiyatsız teklif kaydedilmez, pencere nedeniyle açık kalır', async () => {
    ac(bos());
    islem('ORN Bir', 'Teklif gir');
    doldur(pencere(), 'Vade (gün)', '30');
    await tikla(dugme('Kaydet (1 eksik)'));
    expect(yazildi()).toBe(0);
    expect(within(pencere()).getByRole('alert').textContent).toMatch(/fiyat/i);
  });

  it('5259: iki masraf ayrı girilir, yanındaki para birimi seçimle değişir; eski teklif dokunulmayınca yazılmaz', async () => {
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 10 }, { otherCost: 170 })] }));
    islem('ORN Bir', 'Teklif koşulları');
    expect([alan(/^Tedarikçiye ödenen masraf/).value, alan(/^Başkasına ödenen masraf/).value]).toEqual(['170', '']);
    await tikla(dugme('Kaydet'));
    expect(yazildi()).toBe(0);
    islem('ORN Bir', 'Teklif koşulları');
    paraSec('EUR');
    expect(alan('Başkasına ödenen masraf (EUR)')).toBeTruthy();
    paraSec('TRY');
    doldur(pencere(), /^Tedarikçiye ödenen masraf/, '50');
    doldur(pencere(), /^Başkasına ödenen masraf/, '120');
    await tikla(dugme('Kaydet'));
    expect(teklifi('q1')).toMatchObject({ otherCost: 50, thirdPartyCost: 120 });
  });

  it('kaydı bozuk olan öteki teklif kaydı durdurmaz ve değişmez; geçmişe yalnız yazılan tedarikçi girer', async () => {
    const q2 = teklif('q2', 'f2', { k1: 12 }, { tiers: { k1: [{ min: 0, price: 5 }] } });
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 10 }), structuredClone(q2)] }));
    islem('ORN Bir', 'Teklif koşulları');
    doldur(pencere(), 'Vade (gün)', '15');
    await tikla(dugme('Kaydet'));
    expect([teklifi('q1').payDays, teklifi('q2')]).toEqual([15, q2]);
    expect(S.requests.t1!.log.at(-1)!.t).toContain('ORN Bir');
    expect(S.requests.t1!.log.at(-1)!.t).not.toContain('ORN İki');
  });

  it("PDF'ten okunan vade teklifin geneline yazılır; elle yazılmış kalem vadesi kalır ve pencere bunu söyler", async () => {
    const oku = vi.spyOn(pdfEkrani, 'pdfOkuAc').mockImplementation(() => undefined);
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 10, k2: 20 }, { payDays: 30, lineTerms: { k2: { pay: 90 } } })] }));
    islem('ORN Bir', 'PDF’ten oku');
    act(() => {
      oku.mock.calls[0]![0].aktar({ supplierId: 'f1', currency: 'TRY', date: '', validUntil: '', payDays: 45, discountPct: 0, shipping: 0, deliveryIncluded: true, leadDays: 12,
        prices: { k1: 9, k2: 20 }, note: '', pdf: { ozet: 'b'.repeat(64), ad: 'ORN-teklif.pdf' } });
    });
    expect(alan(/^Vade/).value).toBe('45');
    expect(pencere().textContent).toMatch(/1 kalem kendi vadesinde kalır/);
    await tikla(dugme('Kaydet'));
    expect(teklifi('q1')).toMatchObject({ payDays: 45, prices: { k1: 9, k2: 20 }, lineTerms: { k2: { pay: 90 } } });
  });
  it('4508: istenmeyen kalemin fiyat kutusu yoktur, istenmediği yazar', () => {
    ac(talep({ items: [K1, K2], rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01', items: ['k1'] }] as PurchaseRequest['rfqs'] }));
    islem('ORN Bir', 'Teklif gir');
    expect(alan('ORN-K1: birim fiyat')).toBeTruthy();
    expect(within(pencere()).queryByRole('textbox', { name: /^ORN-K2/ })).toBeNull();
    expect(within(pencere()).getByText('ORN-K2: bu tedarikçiden istenmedi')).toBeTruthy();
  });
});

describe('5502: Teklif gir düzeni', () => {
  const eski = (id: string, firma: string, tarih: string, ek: Partial<Quote> = {}, kalem: object = {}) => talep({
    id, no: `ST-${id}`, status: 'received', createdAt: 1, items: [{ id: 'e1', materialId: 'm1', name: 'ORN-K1', spec: '', qty: 1, unit: 'adet', ...kalem }],
    quotes: [teklif(`${id}q`, firma, { e1: 8 }, { date: tarih, ...ek })], award: karar({ quoteId: `${id}q` }),
  });
  const malzemeli = (digerleri: PurchaseRequest[], ek: Partial<PurchaseRequest> = {}) => {
    kur(talep({ items: [{ ...K1, materialId: 'm1' }, K2], ...ek }), Object.fromEntries(digerleri.map((x) => [x.id, x])));
    S.materials = { m1: { id: 'm1', name: 'ORN-K1', unit: 'adet' } as never };
    bump();
    ciz(() => { const x = S.requests.t1!; return <TeklifKarsilastirma r={x} rol="alici" firmalar={teklifSatiri(x, todayStr(), true, firmaKartAdi)!.firmalar} />; });
    islem('ORN Bir', 'Teklif gir');
  };
  const satir = (kalem: string) => within(pencere()).getByRole('textbox', { name: `${kalem}: birim fiyat` }).closest('li')!;
  const ozet = (ad: string) => within(within(pencere()).getByRole('complementary', { name: 'Özet' })).getAllByRole('listitem').find((x) => x.textContent!.startsWith(ad))?.textContent;
  const yapistir = (kutu: HTMLElement, metin: string) => { fireEvent(kutu, createEvent.paste(kutu, { clipboardData: { getData: () => metin } })); };
  const para = (ad: RegExp) => { fireEvent.click(within(pencere()).getByRole('radio', { name: ad })); };

  it('kalemin son alışı satırda, farkı yazarken görünür; her kalemin son alışı yoksa bütünün farkı yazılmaz', () => {
    malzemeli([eski('t2', 'f2', '2026-11-01')]);
    expect(satir('ORN-K1').textContent).toContain('2 adet · son alış 8,00 ₺ (01.11.2026)');
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    expect(satir('ORN-K1').querySelector('[data-yon]')!.textContent).toBe('+%25');
    expect([satir('ORN-K1').querySelector('[data-yon]')!.getAttribute('data-yon'), ozet('Son alışa göre')]).toEqual(['artis', 'Son alışa göre+%25']);
    doldur(pencere(), 'ORN-K1: birim fiyat', '7,5');
    expect(ozet('Son alışa göre')).toBe('Son alışa göre−%6,3');
    doldur(pencere(), 'ORN-K2: birim fiyat', '5');
    expect(ozet('Son alışa göre')).toBe('Son alışa göre–');
    doldur(pencere(), 'ORN-K1: birim fiyat', '800');
    expect(satir('ORN-K1').textContent).toContain('ondalık işaretini kontrol edin');
  });

  it('başka birimle alınmış son alış kıyaslanmaz, nedeni yazar', () => {
    malzemeli([eski('t2', 'f2', '2026-11-01', {}, { unit: 'kg' })]);
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    expect(satir('ORN-K1').textContent).toContain('karşılaştırılamaz: kg birimiyle alınmış');
    expect(satir('ORN-K1').querySelector('[data-yon]')).toBeNull();
  });

  it('son teklifteki koşullar: bu firmanın en yeni teklifinden termin, vade ve teslimat gelir; para birimine dokunmaz', async () => {
    malzemeli([eski('t2', 'f1', '2026-10-01', { leadDays: 99 }), eski('t3', 'f1', '2026-11-05', { leadDays: 12, payDays: 45, deliveryTerm: 'ORN depo', currency: 'EUR', fxRate: 50, advancePct: 30 }), eski('t4', 'f2', '2026-12-01', { leadDays: 77 })]);
    const dugmesi = within(pencere()).getByRole('button', { name: /^Son teklifteki koşullar/ });
    expect(dugmesi.textContent).toContain('05.11.2026 · 12 gün termin · 45 gün vade');
    fireEvent.click(dugmesi);
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    await tikla(dugme('Kaydet'));
    expect(teklifiSon()).toMatchObject({ supplierId: 'f1', leadDays: 12, payDays: 45, deliveryTerm: 'ORN depo', currency: 'TRY', advancePct: 0, prices: { k1: 10 } });
  });

  it('son teklifteki koşullar kişinin seçtiği teslimat türünü ezmez; eski teklifi olmayan firmada düğme yoktur', () => {
    malzemeli([eski('t3', 'f1', '2026-11-05', { deliveryTerm: 'ORN depo' })]);
    const teslimat = within(pencere()).getByRole('combobox', { name: 'Teslimat türü' }) as HTMLSelectElement;
    fireEvent.change(teslimat, { target: { value: '' } });
    fireEvent.click(within(pencere()).getByRole('button', { name: /^Son teklifteki koşullar/ }));
    expect([alan('Termin (gün)').value, teslimat.value]).toEqual(['10', '']);
    cleanup();
    malzemeli([eski('t4', 'f2', '2026-12-01')]);
    expect(within(pencere()).queryByRole('button', { name: /^Son teklifteki koşullar/ })).toBeNull();
  });

  it('son teklif bölünen talebin öteki parçasından alınmaz', () => {
    const parca = eski('t5', 'f1', '2026-12-10', { leadDays: 88 });
    malzemeli([eski('t3', 'f1', '2026-11-05', { leadDays: 12 }), { ...parca, ayrilma: { ayrildigi: { id: 't1', no: 'ST-1' }, ayrilanlar: [] } }], { ayrilma: { ayrildigi: null, ayrilanlar: [{ id: 't5', no: 'ST-t5', kalemSayisi: 1 }] } });
    expect(within(pencere()).getByRole('button', { name: /^Son teklifteki koşullar/ }).textContent).toContain('12 gün termin');
  });

  it('bir para biriminin kuru başkasına taşınmaz', async () => {
    ac(bos(), { ratesDate: todayStr() });
    islem('ORN Bir', 'Teklif gir');
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    para(/EUR/);
    doldur(pencere(), /^Teklif günü kuru/, '50');
    para(/USD/);
    expect([alan(/^Teklif günü kuru/).value, dugme('Kaydet (1 eksik)').textContent]).toEqual(['', 'Kaydet (1 eksik)']);
  });

  it('kayıt sürerken form yerinde kalır; reddedilince yazılanlar ve neden birlikte görünür', async () => {
    let bitir: (oldu: boolean) => void = () => undefined;
    vi.mocked(transport.yazimSonucu).mockReturnValue(new Promise((c) => { bitir = c; }));
    ac(bos());
    islem('ORN Bir', 'Teklif gir');
    const k = alan('ORN-K1: birim fiyat');
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    await tikla(dugme('Kaydet'));
    expect([screen.getByRole('dialog', { name: /^Teklif gir/ }).contains(k), k.readOnly]).toEqual([true, true]);
    await act(async () => { bitir(false); await Promise.resolve(); await Promise.resolve(); });
    expect(pencere().textContent).toContain('Teklif kaydedilemedi.');
    expect(alan('ORN-K1: birim fiyat').value).toBe('10');
  });

  it('form açıkken araya giren teklifin üstüne yazılmaz, yazılanlar durur', async () => {
    ac(bos());
    islem('ORN Bir', 'Teklif gir');
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    talepYenilendi({ ...S.requests.t1!, quotes: [teklif('q9', 'f1', { k1: 99 }, { currency: 'EUR', fxRate: 50 })] });
    await tikla(dugme('Kaydet'));
    expect(pencere().textContent).toContain('Siz yazarken bu tedarikçiye teklif kaydedildi.');
    expect([yaz.mock.calls.length, alan('ORN-K1: birim fiyat').value]).toEqual([0, '10']);
  });

  it('son teklifte termin yoksa kişinin yazdığı termin silinmez', () => {
    malzemeli([eski('t3', 'f1', '2026-11-05', { leadDays: null, payDays: 45 })]);
    doldur(pencere(), 'Termin (gün)', '20');
    fireEvent.click(within(pencere()).getByRole('button', { name: /^Son teklifteki koşullar/ }));
    expect([alan('Termin (gün)').value, alan('Vade (gün)').value]).toEqual(['20', '45']);
  });

  it('Excel yapıştırması fiyat, termin ve vadeyi satır satır yazar, istenmeyen kalemi atlar, artan satırı söyler; Ctrl+Enter kaydeder', async () => {
    const K3 = { ...K2, id: 'k3', name: 'ORN-K3' };
    ac(talep({ items: [K1, K2, K3], rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01', items: ['k1', 'k3'] }] as PurchaseRequest['rfqs'] }));
    islem('ORN Bir', 'Teklif gir');
    yapistir(alan('ORN-K1: birim fiyat'), '1.250,5\t7\t30\r\n20\t\t60\r\n99\r\n');
    expect([alan('ORN-K1: birim fiyat').value, alan('ORN-K3: vade (gün)').value]).toEqual(['1.250,5', '60']);
    expect(pencere().textContent).toContain('Yapıştırılan son 1 satır yazılmadı');
    expect(pencere().textContent).not.toContain('sütun yazılmadı');
    yapistir(alan('ORN-K1: birim fiyat'), '1.250,5\t7\t30\tDAP');
    expect(pencere().textContent).toContain('Yapıştırılan son 1 sütun yazılmadı');
    await act(async () => { fireEvent.keyDown(alan('ORN-K1: birim fiyat'), { key: 'Enter', ctrlKey: true }); await Promise.resolve(); await Promise.resolve(); });
    expect(teklifiSon()).toMatchObject({ prices: { k1: 1250.5, k3: 20 }, lineTerms: { k1: { lead: 7, pay: 30 }, k3: { lead: null, pay: 60 } } });
  });

  it('yapıştırılan ve düğmeyle dolan değer sorulmadan silinmez; geri alınınca sormaz', () => {
    ac(bos());
    islem('ORN Bir', 'Teklif gir');
    const sorar = () => { fireEvent.keyDown(screen.getByRole('dialog', { name: /^Teklif gir/ }), { key: 'Escape' }); const s = screen.queryByRole('dialog', { name: 'Yazdıklarınız kaydedilmedi' }); if (s) fireEvent.click(dugme('Yazmaya dön', s)); return s !== null; };
    const vade = (ad: string) => { fireEvent.click(within(within(pencere()).getByRole('group', { name: 'Vade: sık kullanılanlar' })).getByRole('button', { name: ad })); };
    vade('60');
    expect(sorar()).toBe(true);
    vade('Peşin');
    yapistir(alan('ORN-K1: birim fiyat'), '10\n20');
    expect(sorar()).toBe(true);
    yapistir(alan('ORN-K1: birim fiyat'), '\n\n \t');
    cleanup();
    ac(bos());
    islem('ORN Bir', 'Teklif gir');
    vade('60');
    vade('Peşin');
    expect(sorar()).toBe(false);
  });

  it('özet: formun getirdiği vade ve geçerlilik "varsayılan" yazar, kişi seçince tik alır; kur gerekiyorsa eksik sayılır', () => {
    ac(bos(), { ratesDate: todayStr() });
    islem('ORN Bir', 'Teklif gir');
    expect(ozet('Vade')).toBe('VadevarsayılanPeşin');
    fireEvent.click(within(pencere()).getByRole('button', { name: 'Peşin' }));
    expect(ozet('Vade')).toBe('VadePeşin');
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    expect(dugme('Kaydet')).toBeTruthy();
    para(/EUR/);
    expect([ozet('Kur'), dugme('Kaydet (1 eksik)').textContent]).toEqual(['Kureksik', 'Kaydet (1 eksik)']);
    expect(satir('ORN-K1').textContent).toContain('20,00 €');
  });

  it('kendi koşulu olan satır açık gelir; hatalı günü olan satır kapatılamaz', () => {
    ac(bos());
    islem('ORN Bir', 'Teklif gir');
    const ac1 = dugme('ORN-K1: genel koşul');
    expect(ac1.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(ac1);
    expect(document.activeElement).toBe(alan('ORN-K1: termin (gün)'));
    doldur(pencere(), 'ORN-K1: termin (gün)', 'x');
    fireEvent.click(dugme('ORN-K1: kendi koşulu'));
    expect(alan('ORN-K1: termin (gün)').value).toBe('x');
  });
});

describe('toplu giriş', () => {
  const izgara = () => screen.getByRole('grid', { name: 'Toplu teklif girişi' });
  const h = (r: number, c: number) => izgara().querySelector<HTMLElement>(`td[data-r="${String(r)}"][data-c="${String(c)}"]`)!;
  const FIYAT = 3, VADE = 5;
  const yapistir = (r: number, c: number, metin: string) => {
    fireEvent.pointerDown(h(r, c), { button: 0, pointerType: 'mouse' }); fireEvent.pointerUp(h(r, c));
    const e = createEvent.paste(izgara(), { clipboardData: { getData: () => metin, setData: () => undefined } });
    fireEvent(izgara(), e);
  };
  const topluAc = (r: PurchaseRequest) => { ac(r); bas('Toplu giriş'); };

  it('yapıştırılan blok tek kayıtta iki tedarikçiye yazılır; her birinin ilk kaleminin koşulu genel olur', async () => {
    topluAc(bos());
    // Satırlar: tedarikçi bölümü, K1, K2; sonra ikinci tedarikçi. Sütunlar: fiyat, termin, vade.
    yapistir(1, FIYAT, '1.250\t7\t30\n12,5\t7\t30');
    yapistir(4, FIYAT, '9\n8');
    expect(kirliAdlar()).toEqual(['Toplu teklif girişi']);
    await tikla(screen.getByRole('button', { name: 'Kaydet (8)' }));
    expect(yazildi()).toBe(1);
    expect(S.requests.t1!.quotes.map((q) => [q.supplierId, q.prices, q.leadDays, q.payDays])).toEqual([['f1', { k1: 1250, k2: 12.5 }, 7, 30], ['f2', { k1: 9, k2: 8 }, null, 0]]);
    expect(tablo()).toBeTruthy();
  });

  it('fiyatsız satıra yazılan koşul sessizce düşmez: kayıt durur, tedarikçi ve kalem söylenir', async () => {
    topluAc(bos());
    yapistir(2, VADE, '30');
    await tikla(screen.getByRole('button', { name: 'Kaydet (1)' }));
    expect(yazildi()).toBe(0);
    expect(screen.getByText('ORN Bir, ORN-K2: birim fiyat yazın ya da satırın öteki değerlerini silin.')).toBeTruthy();
  });

  it('istenmeyen kaleme ve harfe yazılmaz, kaç hücrenin yazılmadığı söylenir', () => {
    topluAc(talep({ items: [K1, K2], rfqs: [{ supplierId: 'f1', sentAt: '2026-12-01', dueDate: '2099-01-01', items: ['k1'] }] as PurchaseRequest['rfqs'] }));
    yapistir(1, FIYAT, '5\n6');
    expect(document.body.textContent).toContain('1 hücre yazılmadı (ORN Bir, ORN-K2, Birim fiyat): Bu tedarikçiden istenmedi.');
    yapistir(1, FIYAT, 'abc');
    expect(document.body.textContent).toContain('Sayı yazın.');
    expect(screen.getByRole('button', { name: 'Kaydet (1)' })).toBeTruthy();
  });

  it('Vazgeç değişiklik yokken kapatır, varken sorar', () => {
    topluAc(ikili());
    bas('Vazgeç');
    expect(tablo()).toBeTruthy();
    bas('Toplu giriş');
    yapistir(1, FIYAT, '11');
    bas('Vazgeç');
    fireEvent.click(dugme('Tabloda kal'));
    expect(h(1, FIYAT).textContent).toContain('11');
    bas('Vazgeç');
    fireEvent.click(dugme('Kaydetmeden çık'));
    expect(tablo()).toBeTruthy();
    expect([yazildi(), teklifi('q1').prices.k1, kirliAdlar()]).toEqual([0, 10, []]);
  });
});

describe('5270: giriş açıkken karar onaylanır ya da talep iptal edilirse', () => {
  const HALLER: [Partial<PurchaseRequest>, string][] = [
    [{ status: 'approval', award: karar({ approvals: [ONAY] }) }, TEKLIF_KILIDI.onayli], [{ status: 'ordered', award: karar({ approvals: [ONAY] }) }, TEKLIF_KILIDI.sipariste], [{ status: 'cancelled' }, TEKLIF_KILIDI.iptal],
  ];
  it('kalem formu ve koşullar penceresi açık kalır, neden yazar, yazılan durur, kaydedilmez', async () => {
    for (const [ek, ileti] of HALLER) {
      ac(ikili());
      kutuAc('ORN-K1', 'ORN Bir');
      doldur(pencere(), /^Birim fiyat/, '99');
      talepYenilendi(ikili(ek));
      expect(pencere().textContent, ek.status).toContain(ileti);
      expect(alan(/^Birim fiyat/).value).toBe('99');
      expect(within(pencere()).queryByRole('button', { name: 'Kaydet' })).toBeNull();
      cleanup();
      ac(ikili());
      islem('ORN Bir', 'Teklif koşulları');
      doldur(pencere(), 'Avans %', '40');
      talepYenilendi(ikili(ek));
      expect(within(pencere()).getByText(ileti)).toBeTruthy();
      expect([alan('Avans %').value, dugme('Kaydet').disabled]).toEqual(['40', true]);
      await act(async () => { fireEvent.submit(pencere().querySelector('form')!); await Promise.resolve(); });
      expect(yazildi()).toBe(0);
      cleanup();
    }
  });

  it('toplu giriş açık kalır: yazılan hücre durur, Kaydet kapanır, Vazgeç yine sorar', () => {
    ac(ikili());
    bas('Toplu giriş');
    const g = screen.getByRole('grid'), hucre = () => screen.getByRole('grid').querySelector<HTMLElement>('td[data-r="1"][data-c="3"]')!;
    fireEvent.pointerDown(hucre(), { button: 0, pointerType: 'mouse' }); fireEvent.pointerUp(hucre());
    fireEvent(g, createEvent.paste(g, { clipboardData: { getData: () => '99', setData: () => undefined } }));
    talepYenilendi(ikili({ status: 'approval', award: karar({ approvals: [ONAY] }) }));
    expect(screen.getByText(TEKLIF_KILIDI.onayli)).toBeTruthy();
    expect(hucre().textContent).toContain('99');
    expect((screen.getByRole('button', { name: 'Kaydet (1)' }) as HTMLButtonElement).disabled).toBe(true);
    bas('Vazgeç');
    fireEvent.click(dugme('Kaydetmeden çık'));
    expect(tablo()).toBeTruthy();
  });
});

describe('kayıt sonucu', () => {
  const KUR_YOK = 'Finansta 2026-12-01 için EUR kuru yok; teklife o günün kurunu girin.';
  const reddet = (neden: string | null) => { vi.mocked(transport.yazimSonucu).mockResolvedValueOnce(false); vi.spyOn(transport, 'retNedeni').mockReturnValue(neden); };
  const kursuz = { currencies: { ...DEFAULT_SETTINGS.currencies, EUR: { rate: null, monthly: 0.3 } }, ratesDate: '' };

  it('5590 B4: dövizli teklifte finansta kur yoksa form nedeni yazar, Kur kutusunu işaretler ve odaklar; kur yazılınca kaydeder', async () => {
    ac(bos(), kursuz);
    islem('ORN Bir', 'Teklif gir');
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    fireEvent.click(within(within(pencere()).getByRole('group', { name: 'Para birimi' })).getByRole('radio', { name: /EUR/ }));
    const kur = () => alan(/^Teklif günü kuru/);
    expect(kur().getAttribute('aria-invalid')).not.toBe('true');
    expect(pencere().textContent).toContain('finansta yoksa yazmanız istenir');
    reddet(KUR_YOK);
    await tikla(dugme('Kaydet'));
    expect(pencere().textContent).toContain(`Teklif kaydedilemedi: ${KUR_YOK} Yazdıklarınız duruyor.`);
    expect(kur().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(kur());
    doldur(pencere(), /^Teklif günü kuru/, '50');
    expect(kur().getAttribute('aria-invalid')).not.toBe('true');
    await tikla(dugme('Kaydet'));
    expect(teklifiSon()).toMatchObject({ currency: 'EUR', fxRate: 50 });
  });

  it('5590 B4: kalem formunda da kur kutusu işaretlenir; başka nedenle ret kuru işaretlemez', async () => {
    ac(bos(), kursuz);
    kutuAc('ORN-K1', 'ORN Bir');
    doldur(pencere(), /^Birim fiyat/, '10');
    fireEvent.change(within(pencere()).getByRole('combobox', { name: /^Para birimi/ }), { target: { value: 'EUR' } });
    reddet('Bu değişiklik için yetkiniz yok.');
    await tikla(dugme('Kaydet'));
    expect(pencere().textContent).toContain('Bu değişiklik için yetkiniz yok.');
    expect(alan(/^Teklif günü kuru/).getAttribute('aria-invalid')).not.toBe('true');
    reddet(KUR_YOK);
    await tikla(dugme('Kaydet'));
    expect(alan(/^Teklif günü kuru/).getAttribute('aria-invalid')).toBe('true');
  });

  it('5634: kur yok hatası para birimi, tarih ya da kur değişince kalkar; başka nedenle ret kalır', async () => {
    ac(bos(), kursuz);
    islem('ORN Bir', 'Teklif gir');
    doldur(pencere(), 'ORN-K1: birim fiyat', '10');
    const para = (ad: RegExp) => { fireEvent.click(within(within(pencere()).getByRole('group', { name: 'Para birimi' })).getByRole('radio', { name: ad })); };
    const tarihYaz = (value: string) => { fireEvent.change(within(pencere()).getByLabelText('Teklif tarihi'), { target: { value } }); };
    // Kuru bir kez aranan günde form kutuyu zorunlu tutar; her deneme başka gündür.
    const dene = async (gun: string, neden: string, degistir: () => void) => {
      para(/EUR/);
      tarihYaz(gun);
      reddet(neden);
      await tikla(dugme('Kaydet'));
      expect(pencere().textContent).toContain(neden);
      degistir();
      return pencere().textContent.includes(neden);
    };
    expect(await dene('2026-12-03', KUR_YOK, () => { para(/TRY/); })).toBe(false);
    expect(await dene('2026-12-04', KUR_YOK, () => { tarihYaz('2026-12-02'); })).toBe(false);
    expect(await dene('2026-12-05', KUR_YOK, () => { doldur(pencere(), /^Teklif günü kuru/, '50'); })).toBe(false);
    expect(await dene('2026-12-06', 'Bu değişiklik için yetkiniz yok.', () => { para(/TRY/); })).toBe(true);
  });

  it('5634: kalem formunda da kur yok hatası TRY seçilince kalkar', async () => {
    ac(bos(), kursuz);
    kutuAc('ORN-K1', 'ORN Bir');
    doldur(pencere(), /^Birim fiyat/, '10');
    const para = (value: string) => { fireEvent.change(within(pencere()).getByRole('combobox', { name: /^Para birimi/ }), { target: { value } }); };
    para('EUR');
    reddet(KUR_YOK);
    await tikla(dugme('Kaydet'));
    expect(pencere().textContent).toContain(KUR_YOK);
    para('TRY');
    expect(pencere().textContent).not.toContain(KUR_YOK);
  });

  it('kayıt reddedilirse form açık kalır; "Kaydet ve seç" seçilemeyeni kaydeder, seçmez ve nedenini söyler', async () => {
    const ileti = vi.spyOn(ui, 'toast').mockImplementation(() => undefined);
    vi.mocked(transport.yazimSonucu).mockResolvedValueOnce(false);
    ac(ikili({ quotes: [teklif('q1', 'f1', { k1: 10 }, { compliant: false })] }));
    kutuAc('ORN-K1', 'ORN Bir');
    doldur(pencere(), /^Birim fiyat/, '9');
    await tikla(dugme('Kaydet'));
    expect(pencere().textContent).toContain('Teklif kaydedilemedi. Yazdıklarınız duruyor');
    doldur(pencere(), /^Birim fiyat/, '8');
    await tikla(dugme('Kaydet ve seç'));
    expect(teklifi('q1').prices.k1).toBe(8);
    expect(ileti).toHaveBeenLastCalledWith('ORN Bir: teklif kaydedildi, seçilmedi. Teknik şartlara uygun değil.');
  });
});
