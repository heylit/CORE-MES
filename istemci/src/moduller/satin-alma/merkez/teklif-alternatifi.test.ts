import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, KalemZarflariCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { ekranliBagla, talebiAc, talepYuklendi, sekme } from './test-ekrani.ts';
import { S } from './store.ts';
import { quoteModal } from './ui.ts';
import { sonucRozeti } from './alternatif.ts';

// 3437-3a: teklif formunda zarfı olan kalemin altında alternatif satırı; gövdeye yalnız ekranın tuttuğu alternatif gider, sonuç sunucudandır.
const K1 = '00000000-0000-4000-8000-0000000000c1';
const K2 = '00000000-0000-4000-8000-0000000000c2';
const QA = '00000000-0000-4000-8000-0000000000a1';
const talep: Talep = {
  id: '00000000-0000-4000-8000-000000000101', no: 'ST-2026-001', baslik: 'Deneme talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'Deneme Kişi', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5,
  oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'degerlendirme', iptalNedeni: '', agirliklar: null,
  kalemler: [
    { id: K1, katalogId: null, ad: 'Deneme çubuk', ozellik: '', miktar: '6', birim: 'adet', kategori: '' },
    { id: K2, katalogId: null, ad: 'Deneme eldiven', ozellik: '', miktar: '2', birim: 'çift', kategori: '' },
  ],
  teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-11-19T08:00:00.000Z', guncelleme: '2026-11-19T08:00:00.000Z',
};
const teklif = (fiyat: Talep['teklifler'][number]['fiyatlar'][number]): Talep['teklifler'][number] => ({
  id: QA, firmaId: 41, tedarikciAdi: 'Örnek Firma', teklifTarihi: '2026-11-19', gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0', nakliye: '0',
  digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 0, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, notlar: '', ilkToplam: null,
  revizyon: 0, fiyatlar: [fiyat],
});
const acilis: AcilisCevabi = {
  kullanici: { id: 7, ad: 'Deneme Alıcı' }, talepler: [talep], tedarikciler: [], katalog: [], firmaKartlari: [{ id: 41, ad: 'Örnek Firma' }],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
};
const ZARFLAR: KalemZarflariCevabi = { kalemler: [{
  kalemId: K1, malzemeNo: 21, kabul: null,
  zarf: {
    kapali: false, gerekce: null, kapaliKaynak: null, sartliAcik: false, sartliKaynak: null,
    kalite: { istenen: '6082', acik: true, kaynak: null, secenekler: [{ deger: '6061', tur: 'tam', notu: null }], sinir: false },
    durum: { istenen: 'T6', acik: true, kaynak: null, secenekler: [], sinir: false },
    form: 'cubuk', olcu: [{ anahtar: 'd', istenen: 50, enAz: 50, enCok: 55, sinirKaynak: null }], pay: { tur: 'mm', deger: 5, enAzMm: 0, kaynak: null },
    boy: { anahtar: 'l', istenen: 3000, uzunKesilir: true, kaynak: null, enAz: null, enCok: null, sinirKaynak: null }, yuzey: { istenen: null, serbest: false, kaynak: null, secenekler: [], sinir: false },
  },
}] };

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

const govdeler: { yol: string; govde: Record<string, unknown> }[] = [];
const bildirim = { bildir: () => 1, kaldir: () => {} };
async function ac(teklifler: Talep['teklifler'], ek: Partial<AcilisCevabi> = {}, durum: Talep['durum'] = talep.durum): Promise<() => void> {
  const veri: AcilisCevabi = { ...acilis, ...ek, talepler: [{ ...talep, durum, teklifler }] };
  govdeler.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, i?: RequestInit) => {
    const json = (g: unknown) => new Response(JSON.stringify(g), { status: 200, headers: { 'content-type': 'application/json' } });
    if (adres.endsWith('/kalem-zarflari')) return json(ZARFLAR);
    if (i?.method === 'POST') {
      const govde = JSON.parse(String(i.body)) as Record<string, unknown>;
      govdeler.push({ yol: adres, govde });
      return json({ ...veri.talepler[0], ...govde, surum: 2 });
    }
    return json(veri);
  }));
  Element.prototype.scrollIntoView = () => {};
  window.scrollTo = () => {};
  const kok = document.createElement('div');
  document.body.append(kok);
  const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {}, bildirim });
  await vi.waitFor(() => expect(talepYuklendi(talep.id)).toBe(true));
  talebiAc(talep.id);
  await vi.waitFor(() => expect(sekme(kok, 'quotes')).not.toBeNull());
  sekme(kok, 'quotes')!.click();
  return kapat;
}
const q = <T extends Element = HTMLInputElement>(s: string) => document.querySelector<T>(s);
const yaz = (i: HTMLInputElement, v: string): void => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
const fiyatlar = () => ((govdeler.at(-1)!.govde.teklifler as { fiyatlar: Record<string, unknown>[] }[])[0]!.fiyatlar);

describe('3437-3a: teklif formunda alternatif', () => {
  it('zarfı olan kalemde satır var, zarfsızda yok; işaretlenince nitelikler açılır, gövdeye alternatif gider', async () => {
    const kapat = await ac([]);
    quoteModal(S.requests[talep.id]!);
    await vi.waitFor(() => expect(q(`[data-alt-ac="${K1}"]`)).not.toBeNull());
    expect(q(`[data-alt-ac="${K2}"]`)).toBeNull();
    expect(q(`[data-alt="${K1}"]`)).toBeNull();
    q(`[data-alt-ac="${K1}"]`)!.click();
    await vi.waitFor(() => expect(q(`[data-alt="${K1}"][data-alt-f="kalite"]`)).not.toBeNull());
    expect(q(`[data-alt="${K1}"][data-alt-olcu="d"]`)!.placeholder).toBe('50');
    expect(q(`[data-alt="${K1}"][data-alt-f="yuzey"]`)).toBeNull();
    yaz(q(`[data-alt="${K1}"][data-alt-f="kalite"]`)!, '6061');
    yaz(q(`[data-alt="${K1}"][data-alt-olcu="d"]`)!, '52');
    const sec = q<HTMLSelectElement>('#q-sup')!;
    sec.value = '41';
    sec.dispatchEvent(new Event('change', { bubbles: true }));
    yaz(q(`[data-price="${K1}"]`)!, '10');
    yaz(q(`[data-price="${K2}"]`)!, '3');
    q<HTMLElement>('[data-act="save-quote"]')!.click();
    await vi.waitFor(() => expect(govdeler.length).toBeGreaterThan(0));
    expect(fiyatlar().map((f) => [f.kalemId, f.alternatif])).toEqual([
      [K1, { kalite: '6061', durum: null, yuzey: null, olcu: { d: 52 } }],
      [K2, undefined],
    ]);
    kapat();
  });

  it('kayıtlı alternatif ve sonucu formda görünür; işaret kaldırılınca gövdede null gider', async () => {
    const kapat = await ac([teklif({ kalemId: K1, birimFiyat: '10', alternatif: { kalite: '6061', durum: null, yuzey: null, olcu: {} },
      alternatifSonucu: { sonuc: 'sartli', nedenler: ['Kalite 6061'], izin: null } })]);
    await vi.waitFor(() => expect(S.requests[talep.id]?.quotes?.length).toBe(1));
    quoteModal(S.requests[talep.id]!, S.requests[talep.id]!.quotes![0]);
    await vi.waitFor(() => expect(q(`[data-alt="${K1}"][data-alt-f="kalite"]`)).not.toBeNull());
    expect(q(`[data-alt="${K1}"][data-alt-f="kalite"]`)!.value).toBe('6061');
    expect(q('[data-alt-sonuc="sartli"]')!.textContent).toBe('Şartlı, talep edenin onayı bekleniyor');
    // Alan değişince kayıtlı sonuç gösterilmez: kaydedilene kadar bilinmez.
    yaz(q(`[data-alt="${K1}"][data-alt-f="kalite"]`)!, '7075');
    expect(q('#modal-root [data-alt-sonuc="sartli"]')).toBeNull();
    expect(q(`[data-alt-sonuc-kutu="${K1}"]`)!.textContent).toBe('Değişti; sonuç kaydedince yeniden hesaplanır.');
    q(`[data-alt-ac="${K1}"]`)!.click();
    await vi.waitFor(() => expect(q(`[data-alt="${K1}"]`)).toBeNull());
    q<HTMLElement>('[data-act="save-quote"]')!.click();
    await vi.waitFor(() => expect(govdeler.length).toBeGreaterThan(0));
    expect(fiyatlar()[0]!.alternatif).toBeNull();
    kapat();
  });
});

// 4921 SA-12: en az teklif sayısı talebi değerlendirmeye geçiren eşiktir; toplu kayıt gibi tek teklif formu da eşiğe ulaşınca geçirir.
describe('4921: tek teklif formunda değerlendirmeye geçiş', () => {
  it.each([[0, 'teklif_isteniyor'], [1, 'degerlendirme']] as const)('en az 2 iken %i teklifli talebe bir teklif daha: durum %s', async (once, beklenen) => {
    const kapat = await ac([teklif({ kalemId: K1, birimFiyat: '10' })].slice(0, once), {
      firmaKartlari: [{ id: 41, ad: 'Örnek Firma' }, { id: 42, ad: 'Örnek Firma 2' }], ayarlar: { ...acilis.ayarlar, enAzTeklif: 2 },
    }, 'teklif_isteniyor');
    quoteModal(S.requests[talep.id]!, null, '42');
    await vi.waitFor(() => expect(q(`[data-price="${K1}"]`)).not.toBeNull());
    yaz(q(`[data-price="${K1}"]`)!, '12');
    q<HTMLElement>('[data-act="save-quote"]')!.click();
    await vi.waitFor(() => expect(govdeler.length).toBeGreaterThan(0));
    expect([(govdeler.at(-1)!.govde.teklifler as unknown[]).length, govdeler.at(-1)!.govde.durum]).toEqual([once + 1, beklenen]);
    kapat();
  });
});

// 3593 (KURGU 3.6, Y8): kalemde işaretli alternatif kartından teklif; sınır dışı değer kırmızı satır, nedeni role=alert, Kaydet pasif.
describe('3593: teklif girişinde alternatif kartı', () => {
  const KART = {
    setId: 31, ad: 'ORN AK-1', tur: 'tam' as const, ozet: '6082 ya da 6061 · Ø 50–55 (−0/+5) · boy birebir 3000', degisti: false,
    sinir: [
      { nitelik: 'kalite' as const, birebir: false, degerler: ['6082', '6061'], alt: null, ust: null },
      { nitelik: 'd' as const, birebir: false, degerler: null, alt: 50, ust: 55 },
      { nitelik: 'l' as const, birebir: true, degerler: null, alt: 3000, ust: 3000 },
    ],
  };
  const DEGISEN = { ...KART, setId: 32, ad: 'ORN AK-2', degisti: true };
  it('kart seçilir, birebir boy salt okunur; sınır dışı Ø kırmızı ve Kaydet pasif; düzeltilince gövdeye kartId gider', async () => {
    const k0 = ZARFLAR.kalemler[0]!;
    ZARFLAR.kalemler[0] = { ...k0, islem: [], alternatifKartlari: [KART, DEGISEN] };
    try {
      const kapat = await ac([]);
      quoteModal(S.requests[talep.id]!);
      await vi.waitFor(() => expect(q(`[data-alt-ac="${K1}"]`)).not.toBeNull());
      q(`[data-alt-ac="${K1}"]`)!.click();
      await vi.waitFor(() => expect(q(`[data-alt-kart="${K1}"]`)).not.toBeNull());
      const sec = q<HTMLSelectElement>(`[data-alt-kart="${K1}"]`)!;
      expect([...sec.options].map((o) => [o.textContent, o.disabled])).toEqual([
        ['Kabul sınırı (ana malzeme)', false], ['ORN AK-1 · tam', false], ['ORN AK-2 · tam · değişti', true]]);
      sec.value = '31';
      sec.dispatchEvent(new Event('change', { bubbles: true }));
      await vi.waitFor(() => expect(q('[data-alt-birebir="l"]')).not.toBeNull());
      expect(q('[data-alt-birebir="l"]')!.textContent).toBe('3.000 (birebir)');
      expect(q(`[data-alt="${K1}"][data-alt-olcu="l"]`)).toBeNull();
      expect(q('[data-alt-kart-ozet]')!.textContent).toBe(`ORN AK-1: ${KART.ozet}`);
      yaz(q(`[data-alt="${K1}"][data-alt-olcu="d"]`)!, '56');
      const kaydet = q<HTMLElement>('[data-act="save-quote"]')!;
      expect(q(`[data-alt-hata="${K1}"] [role="alert"]`)!.textContent).toBe('Ø 56 mm (sınır 50–55), ORN AK-1 sınırı dışında; kaydedilmez. Değeri düzeltin ya da başka kart seçin.');
      expect([kaydet.getAttribute('aria-disabled'), kaydet.getAttribute('aria-describedby'), q(`[data-alt="${K1}"][data-alt-olcu="d"]`)!.getAttribute('aria-invalid')]).toEqual(['true', `alt-hata-${K1}`, 'true']);
      const tedarikci = q<HTMLSelectElement>('#q-sup')!;
      tedarikci.value = '41';
      tedarikci.dispatchEvent(new Event('change', { bubbles: true }));
      yaz(q(`[data-price="${K1}"]`)!, '10');
      kaydet.click();
      expect(govdeler.length).toBe(0);
      yaz(q(`[data-alt="${K1}"][data-alt-olcu="d"]`)!, '52');
      yaz(q(`[data-alt="${K1}"][data-alt-f="islem"]`)!, 'eloksal, boya');
      expect([q(`[data-alt-hata="${K1}"]`)!.textContent, kaydet.getAttribute('aria-disabled')]).toEqual(['', null]);
      kaydet.click();
      await vi.waitFor(() => expect(govdeler.length).toBeGreaterThan(0));
      expect(fiyatlar()[0]!.alternatif).toEqual({ kalite: null, durum: null, yuzey: null, olcu: { d: 52 }, kartId: 31, islem: ['eloksal', 'boya'] });
      kapat();
    } finally {
      ZARFLAR.kalemler[0] = k0;
    }
  });
});

// 4280 D5 (karar a): satın almanın önerdiği kart ve koşul sonucu seçenekte ve özette yazar.
describe('4280 D5: teklifte öneri ve koşul', () => {
  const sinir = [{ nitelik: 'kalite' as const, birebir: false, degerler: ['6082', '6061'], alt: null, ust: null }];
  const ISARETLI = { setId: 41, ad: 'ORN Isaretli', tur: 'tam' as const, ozet: 'ORN ozet 1', degisti: false, kosul: { sonuc: 'gecmez' as const, nedenler: ['Yalnız belirli mamullerde'] }, sinir };
  const ONERI = { setId: 42, ad: 'ORN Oneri', tur: 'tam' as const, ozet: 'ORN ozet 2', degisti: false, oneri: true, kosul: { sonuc: 'onay-ister' as const, nedenler: ['Müşteri onayı gerekir'] }, sinir };
  const BELIRSIZ = { setId: 43, ad: 'ORN Belirsiz', tur: 'tam' as const, ozet: 'ORN ozet 3', degisti: false, kosul: { sonuc: 'belirsiz' as const, nedenler: ['Üretim adımı bilinmiyor'] }, sinir };
  it('öneri kart "· öneri", eski işaret "· koşul dışı" kısa ekiyle seçilir (360); özet öneriyi ve koşulu söyler', async () => {
    const k0 = ZARFLAR.kalemler[0]!;
    ZARFLAR.kalemler[0] = { ...k0, islem: [], alternatifKartlari: [ISARETLI, ONERI, BELIRSIZ] };
    try {
      const kapat = await ac([]);
      quoteModal(S.requests[talep.id]!);
      await vi.waitFor(() => expect(q(`[data-alt-ac="${K1}"]`)).not.toBeNull());
      q(`[data-alt-ac="${K1}"]`)!.click();
      await vi.waitFor(() => expect(q(`[data-alt-kart="${K1}"]`)).not.toBeNull());
      const sec = q<HTMLSelectElement>(`[data-alt-kart="${K1}"]`)!;
      expect([...sec.options].map((o) => [o.textContent, o.disabled])).toEqual([
        ['Kabul sınırı (ana malzeme)', false], ['ORN Isaretli · tam · koşul dışı', false], ['ORN Oneri · tam · öneri · müşteri onaylı', false],
        ['ORN Belirsiz · tam · koşullu', false]]);
      sec.value = '42';
      sec.dispatchEvent(new Event('change', { bubbles: true }));
      await vi.waitFor(() => expect(q('[data-alt-kart-ozet]')).not.toBeNull());
      expect(q('[data-alt-kart-ozet]')!.textContent).toBe('ORN Oneri: ORN ozet 2 · Satın alma önerisi: teklif şartlı kaydedilir, talep eden onaylayınca geçer. · Müşteri onayı üretimde aranır. · Koşul: Müşteri onayı gerekir');
      kapat();
    } finally {
      ZARFLAR.kalemler[0] = k0;
    }
  });
});

// T2 (3437-3a Test bakışı): dört sonuç ve şartlının dört izin durumu ayrı rozetle; ret seçilemez gibi okunur.
describe('3437-3b-1: alternatif sonuç rozeti', () => {
  it('her sonuç ve izin kendi metni ve tonuyla', () => {
    const r = (sonuc: 'ayni' | 'icinde' | 'sartli' | 'disi', izin: 'talep' | 'soru' | 'ret' | null = null) => {
      const d = document.createElement('div');
      d.innerHTML = sonucRozeti({ sonuc, nedenler: [], izin });
      const s = d.querySelector('[data-alt-sonuc]')!;
      return [s.textContent, s.className];
    };
    expect([r('ayni'), r('icinde'), r('disi')]).toEqual([
      ['İstenenle aynı', 'flag mute'], ['Sınır içinde', 'flag good'], ['Sınır dışı: seçilemez', 'flag bad']]);
    expect([r('sartli'), r('sartli', 'talep'), r('sartli', 'soru'), r('sartli', 'ret')]).toEqual([
      ['Şartlı, talep edenin onayı bekleniyor', 'flag warn'], ['Şartlı, talep eden kabul etti', 'flag warn'],
      ['Şartlı, talep eden onayladı', 'flag warn'], ['Şartlı, talep eden reddetti: seçilemez', 'flag bad']]);
    expect(sonucRozeti(undefined)).toBe('');
  });
});
