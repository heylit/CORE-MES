import { afterEach, describe, expect, it } from 'vitest';
import type { Talep, Teklif } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, bump } from './store.ts';
import { DEFAULT_SETTINGS } from './constants.ts';
import { talepEkrana } from './tasiyici.ts';
import { ONAY_FORMU_BASLIGI, onayFormuBantEksik, onayFormuHTML } from './onay-formu.ts';
import { evaluate } from './calc.ts';

const K1 = '00000000-0000-4000-8000-0000000000c1';
const K2 = '00000000-0000-4000-8000-0000000000c2';
const K3 = '00000000-0000-4000-8000-0000000000c3';
const QA = '00000000-0000-4000-8000-0000000000a1';
const QB = '00000000-0000-4000-8000-0000000000b1';
const teklif = (id: string, firmaId: number, ad: string, f1: string, f2: string): Teklif => ({
  id, firmaId, tedarikciAdi: ad, teklifTarihi: '2026-10-05', gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0',
  nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 0, avansYuzdesi: '0', garantiAy: 12,
  teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0,
  fiyatlar: [{ kalemId: K1, birimFiyat: f1 }, { kalemId: K2, birimFiyat: f2 }, { kalemId: K3, birimFiyat: f2 }],
});
const talep = (ek: Partial<Talep> = {}): Talep => ({
  id: '00000000-0000-4000-8000-000000000101', no: 'ST-2026-001', baslik: 'Deneme talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'Deneme Kişi', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5,
  oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'onayda', iptalNedeni: '', agirliklar: null,
  kalemler: [
    { id: K1, katalogId: null, ad: 'Deneme kalem 1', ozellik: '', miktar: '10', birim: 'adet', kategori: '' },
    { id: K2, katalogId: null, ad: 'Deneme kalem 2', ozellik: '', miktar: '4', birim: 'adet', kategori: '' },
    { id: K3, katalogId: null, ad: 'Deneme kalem 3', ozellik: '', miktar: '2', birim: 'adet', kategori: '' },
  ],
  teklifIstekleri: [], teklifler: [teklif(QA, 3, 'Deneme A', '10', '9'), teklif(QB, 4, 'Deneme B', '12', '5')],
  karar: { mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: K1, teklifId: QA }, { kalemId: K2, teklifId: QB }, { kalemId: K3, teklifId: QB }], gerekce: 'Deneme gerekçe', kararVerenKisiId: 7, kararVerenAdi: 'Deneme Alıcı', kararTarihi: '2026-10-12', ogrenilenler: '', sabitKurlar: [], siparisler: [], kurKilidi: null },
  onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z',
  ...ek,
});
const div = (h: string) => { const el = document.createElement('div'); el.innerHTML = h; return el; };
const metin = (e: Element | null | undefined) => e?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const BANT = { dokNo: 'ORN-OF-01', revTarihi: '05.12.2026', revNo: '02', gizlilik: 'ORN Hizmete özel', uyari: 'ORN kontrolsüz kopya' };
const form = (r: Parameters<typeof onayFormuHTML>[0], kalan = 0, bant: typeof BANT | null = BANT) => div(onayFormuHTML(r, { bant, logo: null, kalanKalemSayisi: kalan }));
const kutu = (el: HTMLElement, baslik: string) => [...el.querySelectorAll('.ekf-kutu')].find((k) => k.querySelector('h3')?.textContent === baslik);

afterEach(() => { document.body.innerHTML = ''; });

describe('3590 Satın Alma Onay Formu (4454 D3: referans form düzeninde)', () => {
  it('5258: kademeli kalem onaylanan tutarla aynı kademeden yazılır', () => {
    S.settings = { ...DEFAULT_SETTINGS }; S.ready = true; bump();
    const a = teklif(QA, 3, 'Deneme A', '12', '9');
    a.fiyatlar[0] = { ...a.fiyatlar[0]!, basamaklar: [{ esik: '5', birimFiyat: '8' }] };
    const el = form(talepEkrana(talep({ teklifler: [a, teklif(QB, 4, 'Deneme B', '12', '5')] })));
    const satir = [...el.querySelectorAll('tr')].map(metin).find((x) => x.includes('Deneme kalem 1'))!;
    expect(satir).toContain('8,00');
    expect(satir).toContain('80,00');
    expect(satir).not.toContain('120,00');
  });

  it('kalemler tedarikçiye göre gruplanır, ara toplamlı; teklif ve ödeme tek tabloda, seçilen işaretli; gerekçe ağırlık adıyla; tek dipnot; üç imza', () => {
    S.settings = { ...DEFAULT_SETTINGS }; S.ready = true; bump();
    const el = form(talepEkrana(talep()));
    expect([...el.querySelectorAll('tr.ekf-grup')].map(metin)).toEqual(['Deneme A', 'Deneme B']);
    expect([...el.querySelectorAll('tr.ekf-ara')].map(metin)).toEqual([expect.stringContaining('Ara toplam: Deneme A'), expect.stringContaining('Ara toplam: Deneme B')]);
    const basliklar = [...el.querySelectorAll('.ekf-kutu > h3')].map((x) => x.textContent);
    expect(basliklar).toEqual(['Talep', 'Karar', 'Sipariş edilecek kalemler', 'Değerlendirilen teklifler ve ödeme', 'Gerekçe', 'Not', 'Talep eden', 'Hazırlayan', 'Onaylayan']);
    expect(el.querySelectorAll('table.ekf-of-kars tr.ekf-sec')).toHaveLength(2);
    expect(el.querySelector('[data-doc-kalan]')).toBeNull();
    expect(metin(kutu(el, 'Gerekçe'))).toContain('Değerlendirme ağırlığı:');
    expect(metin(kutu(el, 'Karar'))).toContain('Kalem bazlı, 2 tedarikçi');
    expect(el.querySelectorAll('.ekf-uc .ekf-imza')).toHaveLength(3);
  });

  it('parçalı önizlemede toplam ve net maliyet yalnız karara giren kalemlerden (tam talep önce değerlendirilmiş olsa da)', () => {
    S.settings = { ...DEFAULT_SETTINGS }; S.ready = true; bump();
    const r = talepEkrana(talep());
    evaluate(r);
    const tekA = { ...r.award!, mode: 'single' as const, quoteId: r.quotes.find((q) => q.supplierName === 'Deneme A' || q.id === QA)!.id, splits: undefined };
    const el = form({ ...r, items: r.items.filter((it) => it.id === K1), award: tekA }, 2);
    const ayak = [...el.querySelectorAll('table.ekf-of-kalem tfoot tr')].map(metin);
    // K1: 10 adet x 10 TL = 100 TL; üç kalemin toplamı değil.
    expect(ayak[0]).toMatch(/Toplam \(KDV hariç\)\s*100,00/);
    expect(ayak[1]).toMatch(/Net bugünkü maliyet.*100,00/);
    expect(el.querySelector('[data-doc-kalan]')?.textContent).toContain('Kalan 2 kalem');
    expect(el.querySelectorAll('tr.ekf-ara')).toHaveLength(0);
  });

  it('parçalı kararda kalan kalem notu: sayı ve talep no, tutar yok', () => {
    S.settings = { ...DEFAULT_SETTINGS }; S.ready = true; bump();
    const r = talepEkrana(talep());
    const once = form(r, 2).querySelector('[data-doc-kalan]')?.textContent ?? '';
    expect(once).toContain('Kalan 2 kalem');
    expect(once).not.toMatch(/₺|TL|\d+,\d{2}/);
    r.ayrilma = { ayrildigi: null, ayrilanlar: [{ id: '00000000-0000-4000-8000-000000000201', no: 'ST-2026-002', kalemSayisi: 2 }] };
    expect(form(r).querySelector('[data-doc-kalan]')?.textContent).toBe('Kalan 2 kalem ST-2026-002 talebinde, ayrı onaya gelir.');
  });

  it('T14 bant (başlık, doküman no, revizyon, gizlilik), künye (talep no, teklif talep no, karar tarihi), alt bilgi uyarısı ayardan', () => {
    S.settings = { ...DEFAULT_SETTINGS }; S.ready = true; bump();
    const el = form(talepEkrana(talep({ rfqNo: 'RFQ-2026-007' } as Partial<Talep>)));
    const bant = metin(el.querySelector('.ekf-bant'));
    expect(bant).toContain(ONAY_FORMU_BASLIGI);
    for (const d of ['ORN-OF-01', '05.12.2026', '02', 'ORN Hizmete özel']) expect(bant).toContain(d);
    const kunye = metin(el.querySelector('.ekf-kunye'));
    expect(kunye).toContain('ST-2026-001');
    expect(kunye).toContain('RFQ-2026-007');
    expect(kunye).toContain('12.10.2026');
    expect(metin(el.querySelector('.ekf-alt'))).toContain('ORN kontrolsüz kopya');
    expect(metin(kutu(el, 'Hazırlayan'))).toContain('Satın Alma');
    expect(metin(kutu(el, 'Onaylayan'))).toContain('Bekleniyor');
  });

  it('T14 ayar boşken bant hücreleri boş kalır, değer uydurulmaz; boşluk ekranda not ister; onay limiti yoksa onay içindeki gibi yazılır', () => {
    S.settings = { ...DEFAULT_SETTINGS, approvalLimits: [] }; S.ready = true; bump();
    const el = form(talepEkrana(talep()), 0, null);
    expect([...el.querySelectorAll('.ekf-bant td.ekf-dg')].map((td) => td.textContent?.trim())).toEqual(['', '', '', '']);
    expect(el.querySelector('.ekf-bant td.ekf-giz2')?.textContent?.trim()).toBe('');
    expect(metin(el.querySelector('.ekf-kunye'))).not.toContain('undefined');
    expect(metin(kutu(el, 'Karar'))).toContain('Gereken onayLimit tanımlı değil');
    expect([onayFormuBantEksik(null), onayFormuBantEksik({ ...BANT, dokNo: '' }), onayFormuBantEksik({ ...BANT, revNo: '' }), onayFormuBantEksik(BANT)]).toEqual([true, true, true, false]);
  });

  it('T14 onaylanmış kararda Onaylayan kutusunda ad, tarih ve saat; onay geçmişi Not kutusunda', () => {
    S.settings = { ...DEFAULT_SETTINGS }; S.ready = true; bump();
    const r = talepEkrana(talep({ onaylar: [{ id: '00000000-0000-4000-8000-000000000301', zaman: '2026-10-13T07:05:00.000Z', kisiId: 9, kisiAdi: 'Deneme Müdür', sonuc: 'onay', dortGozsuz: false, notlar: 'uygun' }] }));
    const el = form(r);
    const on = metin(kutu(el, 'Onaylayan'));
    expect(on).toContain('Deneme Müdür');
    expect(on).toContain('13.10.2026');
    expect(on).toContain('10:05');
    expect(metin(kutu(el, 'Not'))).toMatch(/Onaylandı, Deneme Müdür \(uygun\)/);
  });

  describe('4454 D3 teklif tablosu ve kalem satırları (Test bakışı)', () => {
    const QC = '00000000-0000-4000-8000-0000000000c9';
    const QD = '00000000-0000-4000-8000-0000000000d1';
    const dortlu = (teklifId: string, gerekce = '') => talep({
      teklifler: [
        { ...teklif(QA, 3, 'Deneme A', '10', '9'), nakliye: '50', digerMasraf: '25', nakliyeDahil: false },
        { ...teklif(QB, 4, 'Deneme B', '8', '4'), fiyatlar: [{ kalemId: K1, birimFiyat: '8' }, { kalemId: K2, birimFiyat: '4' }] },
        { ...teklif(QC, 5, 'Deneme C', '1', '1'), teknikUygun: false },
        teklif(QD, 6, 'Deneme D', '50', '50'),
      ],
      karar: { ...talep().karar!, mod: 'tek', teklifId, bolunme: [], gerekce },
    });
    const satir = (el: HTMLElement, ad: string) => [...el.querySelectorAll('table.ekf-of-kars tbody tr')].find((tr) => tr.querySelector('td')?.textContent?.includes(ad));

    it('seçilen teklifin grubunda "Nakliye ve diğer masraflar" satırı (nakliye + diğer masraf)', () => {
      S.settings = { ...DEFAULT_SETTINGS }; S.ready = true; bump();
      const el = form(talepEkrana(dortlu(QA)));
      const masraf = [...el.querySelectorAll('table.ekf-of-kalem tbody tr')].find((tr) => tr.textContent?.includes('Nakliye ve diğer masraflar'));
      // Kalemler 100 + 36 + 18 = 154, masraf 50 + 25 = 75.
      expect(metin(masraf)).toMatch(/Nakliye ve diğer masraflar\s*75,00/);
      expect(metin(el.querySelector('table.ekf-of-kalem tfoot tr'))).toMatch(/Toplam \(KDV hariç\)\s*229,00/);
    });

    it('seçilen "(seçildi)" ve "Bu karar" dolu; seçilmeyen boş; eksik kalemli ve değerlendirme dışı işaretli', () => {
      S.settings = { ...DEFAULT_SETTINGS }; S.ready = true; bump();
      const el = form(talepEkrana(dortlu(QA)));
      const a = satir(el, 'Deneme A')!, b = satir(el, 'Deneme B')!, c = satir(el, 'Deneme C')!, d = satir(el, 'Deneme D')!;
      expect(a.className).toBe('ekf-sec');
      expect(metin(a.querySelector('td'))).toContain('(seçildi)');
      expect(metin(a.querySelectorAll('td')[5])).toMatch(/229/);
      for (const x of [b, d]) {
        expect(metin(x.querySelector('td'))).not.toContain('(seçildi)');
        expect(metin(x.querySelectorAll('td')[5])).toBe('');
      }
      expect(metin(b.querySelector('td'))).toContain('(eksik kalemli)');
      expect(metin(a.querySelector('td'))).not.toContain('(eksik kalemli)');
      expect(metin(d.querySelector('td'))).not.toContain('(eksik kalemli)');
      expect(metin(c.querySelector('td'))).toBe('Deneme C (değerlendirme dışı)');
      expect([a, b, d].map((x) => metin(x.querySelector('td'))).some((t) => t.includes('değerlendirme dışı'))).toBe(false);
    });

    it('gerekçesiz tek seçimde: en yüksek puanlı teklifse varsayılan gerekçe, değilse "Gerekçe yazılmamış."; yazılan gerekçe olduğu gibi', () => {
      S.settings = { ...DEFAULT_SETTINGS }; S.ready = true; bump();
      const gerekce = (r: Talep) => metin(kutu(form(talepEkrana(r)), 'Gerekçe')?.querySelector('.ekf-not'));
      expect(gerekce(dortlu(QA))).toBe('Değerlendirmede en yüksek puanı alan teklif seçildi.');
      expect(gerekce(dortlu(QD))).toBe('Gerekçe yazılmamış.');
      expect(gerekce(dortlu(QD, 'Deneme gerekçe D'))).toBe('Deneme gerekçe D');
    });

    it('faiz Finans\'ta girilmemiş vadeli teklifte dipnot cümlesi ve "vade etkisi dahil" yazılmaz; faiz varken cümle yok', () => {
      const vadeli = () => talep({ teklifler: [{ ...teklif(QA, 3, 'Deneme A', '10', '9'), vadeGun: 60 }, teklif(QB, 4, 'Deneme B', '12', '5')] });
      const CUMLE = "Faiz Finans'ta girilmediği için vade etkisi hesaba katılmadı.";
      S.settings = { ...DEFAULT_SETTINGS, currencies: { ...DEFAULT_SETTINGS.currencies, TRY: { rate: 1, monthly: null } } }; S.ready = true; bump();
      const yok = form(talepEkrana(vadeli()));
      expect(metin(kutu(yok, 'Not'))).toContain(CUMLE);
      expect(metin(yok.querySelectorAll('table.ekf-of-kalem tfoot tr')[1])).not.toContain('vade etkisi dahil');
      S.settings = { ...DEFAULT_SETTINGS }; bump();
      const var_ = form(talepEkrana(vadeli()));
      expect(metin(kutu(var_, 'Not'))).not.toContain(CUMLE);
      expect(metin(var_.querySelectorAll('table.ekf-of-kalem tfoot tr')[1])).toContain('vade etkisi dahil');
    });
  });
});
