import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import '../merkez/store.ts';
import { V } from '../merkez/store.ts';
import { ekranliBagla, talepSatiri } from '../merkez/test-ekrani.ts';
import { adimBolumu, seritAdimlari } from './TalepAyrinti.tsx';

// 4317 D4 (K5): talep ayrıntısında sekiz sekme yerine altı adımlı şerit; gelinmemiş adım pasif ve basılmaz, biten adım okunur.
const hal = (curI: number, sec: string, sunulan: readonly string[] = []) => seritAdimlari(curI, sec, sunulan).map((a) => a.hal);
const acilir = (curI: number, sec: string, sunulan: readonly string[] = []) => seritAdimlari(curI, sec, sunulan).map((a) => a.acilir);

describe('adım şeridi (saf)', () => {
  it('altı adım; Teklif al ve Teklifler tek Teklif adımıdır; Geçmiş şeritte yoktur', () => {
    expect(seritAdimlari(1, 'items').map((a) => a.baslik)).toEqual(['Kalemler', 'Teklif', 'Karar', 'Onay', 'Sipariş', 'Teslim']);
    expect(seritAdimlari(1, 'rfq')[1]!.secili).toBe(true);
    expect(seritAdimlari(2, 'quotes')[1]!.secili).toBe(true);
    expect(seritAdimlari(3, 'log').some((a) => a.secili)).toBe(false);
  });

  it('biten adım okunur, şimdiki adım işaretli, gelinmemiş adım açılmaz', () => {
    // Taslak, kalemi var: sıra teklif istemekte.
    expect(hal(1, 'items')).toEqual(['bitti', 'simdi', 'bekliyor', 'bekliyor', 'bekliyor', 'bekliyor']);
    expect(acilir(1, 'items')).toEqual([true, true, false, false, false, false]);
    // Teklif toplanıyor: Teklif adımı sürer.
    expect(hal(2, 'quotes')).toEqual(['bitti', 'simdi', 'bekliyor', 'bekliyor', 'bekliyor', 'bekliyor']);
    // Onayda.
    expect(hal(4, 'approval')).toEqual(['bitti', 'bitti', 'bitti', 'simdi', 'bekliyor', 'bekliyor']);
    expect(acilir(4, 'approval')).toEqual([true, true, true, true, false, false]);
    // Bütün adımlar bitti.
    expect(hal(7, 'delivery')).toEqual(['bitti', 'bitti', 'bitti', 'bitti', 'bitti', 'bitti']);
    expect(acilir(7, 'items').every(Boolean)).toBe(true);
  });

  it('"Şimdi yapılacak"ın sunduğu bölümün adımı ve adresten açılan ileri adım açılır; iptal talepte bütün adımlar okunur, şimdiki adım yoktur', () => {
    expect(acilir(2, 'quotes', ['compare'])).toEqual([true, true, true, false, false, false]);
    expect(acilir(1, 'approval')).toEqual([true, true, false, true, false, false]);
    expect(hal(-1, 'items').includes('simdi')).toBe(false);
    expect(acilir(-1, 'items').every(Boolean)).toBe(true);
  });

  it('Teklif adımı sıra teklif istemekteyse Teklif al, öteki hâllerde Teklifler bölümünü açar; öteki adımlar kendi bölümünü', () => {
    const [kalemler, teklif, karar] = seritAdimlari(1, 'items');
    expect(adimBolumu(teklif!, 1)).toBe('rfq');
    expect(adimBolumu(teklif!, 2)).toBe('quotes');
    expect(adimBolumu(teklif!, 5)).toBe('quotes');
    expect(adimBolumu(teklif!, -1)).toBe('quotes');
    expect(adimBolumu(kalemler!, 3)).toBe('items');
    expect(adimBolumu(karar!, 3)).toBe('compare');
  });
});

const TALEP: Talep = {
  id: '00000000-0000-4000-8000-000000000431', no: 'ORN-ST-2026-431', baslik: 'ORN-Deneme talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'ORN-Deneme Kişi',
  teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'degerlendirme', iptalNedeni: '',
  agirliklar: null, kalemler: [{ id: '00000000-0000-4000-8000-0000000004c1', katalogId: null, ad: 'ORN-Deneme kalem', ozellik: '', miktar: '10', birim: 'adet', kategori: '' }],
  teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z',
};
const ACILIS: AcilisCevabi = {
  kullanici: { id: 7, ad: 'ORN-Deneme Alıcı' }, talepler: [TALEP], tedarikciler: [], katalog: [], firmaKartlari: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
};
const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200, headers: { 'content-type': 'application/json' } });

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; V.status = 'open'; V.tab = null; });

describe('adım şeridi (ekran)', () => {
  it('değerlendirmedeki talepte biten Kalemler okunur, gelinmemiş Onay basılmaz; Diğer menüsü Geçmiş ve Çizimleri açar', async () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => (String(adres).includes('/cizimler') ? json({ cizimler: [], kaldirilanlar: [] }) : json(ACILIS))));
    Element.prototype.scrollIntoView = () => {};
    window.scrollTo = () => {};
    V.status = 'all';
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
    await vi.waitFor(() => expect(talepSatiri(kok, TALEP.id)).not.toBeNull());
    V.tab = 'compare';
    talepSatiri(kok, TALEP.id)!.click();
    const serit = () => kok.querySelector('ol[aria-label="Talebin adımları"]');
    await vi.waitFor(() => expect(serit()).not.toBeNull());
    const dugme = (ad: string) => [...serit()!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === ad)!;
    const bolum = () => kok.querySelector('#main .sa-adim-govde')?.getAttribute('data-sec');
    expect(dugme('Karar').getAttribute('aria-current')).toBe('step');
    expect(dugme('Kalemler').getAttribute('data-hal')).toBe('bitti');
    expect(dugme('Onay').disabled).toBe(true);

    dugme('Kalemler').click();
    await vi.waitFor(() => expect(bolum()).toBe('items'));
    expect(dugme('Kalemler').getAttribute('aria-pressed')).toBe('true');
    dugme('Onay').click();
    expect(bolum()).toBe('items');
    dugme('Teklif').click();
    await vi.waitFor(() => expect(bolum()).toBe('quotes'));

    const diger = () => kok.querySelector<HTMLButtonElement>(`button[aria-label="${TALEP.baslik}: diğer"]`)!;
    diger().click();
    const oge = (ad: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((x) => x.textContent?.includes(ad))!;
    await vi.waitFor(() => expect(oge('Geçmiş')).toBeTruthy());
    oge('Geçmiş').click();
    await vi.waitFor(() => expect(bolum()).toBe('log'));
    expect(serit()!.querySelector('[aria-pressed="true"]')).toBeNull();
    diger().click();
    await vi.waitFor(() => expect(oge('Çizimler')).toBeTruthy());
    oge('Çizimler').click();
    await vi.waitFor(() => expect(document.querySelector(`[role="dialog"][aria-labelledby]`)?.textContent).toContain(`${TALEP.no} çizimleri`));
    kapat();
  });
});
