import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import '../merkez/store.ts';
import { V } from '../merkez/store.ts';
import { YAZAN_OTURUM, ekranliBagla, talebiAc, talepYuklendi, testOturumuYaz } from '../merkez/test-ekrani.ts';

// 4438 b: tek sayfada "Tedarikçiler ve teklifler" bölümü 4442 teklif tablosunu taşır. Tablo merkez yeniden çizildikçe yeniden kurulmaz
// (açık pencere ve yazılan değer kaybolmasın); bölüm kapanınca tablo çizilmez, başlığın ana düğmesi bölümü açıp tablonun penceresini açar.
const TALEP: Talep = {
  id: '00000000-0000-4000-8000-000000000438', no: 'ORN-ST-2026-438', baslik: 'ORN-Deneme taslak talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'ORN-Deneme Kişi',
  teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'taslak', iptalNedeni: '',
  agirliklar: null, kalemler: [{ id: '00000000-0000-4000-8000-0000000438c1', katalogId: null, ad: 'ORN-Deneme kalem', ozellik: '', miktar: '10', birim: 'adet', kategori: '' }],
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

afterEach(() => { vi.unstubAllGlobals(); testOturumuYaz(null); document.body.innerHTML = ''; V.status = 'open'; V.tab = null; });

describe('4438 tek sayfa teklif tablosu', () => {
  it('tablo bölümün yer tutucusunda, yeniden çizimde aynı düğüm; bölüm kapanınca yok; ana düğme bölümü ve Tedarikçi ekle penceresini açar', async () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => (String(adres).includes('/cizimler') ? json({ cizimler: [], kaldirilanlar: [] }) : json(ACILIS))));
    testOturumuYaz(YAZAN_OTURUM);
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
    await vi.waitFor(() => expect(talepYuklendi(TALEP.id)).toBe(true));
    talebiAc(TALEP.id);

    const bolum = (k: string) => kok.querySelector<HTMLElement>(`[data-tek-bolum="${k}"]`);
    const tablo = () => kok.querySelector<HTMLElement>('#main [data-tek-teklif-kok] .sa-teklif-toplama');
    await vi.waitFor(() => expect(tablo()).not.toBeNull());
    const ilk = tablo()!;
    // Başlıkta "Tedarikçi ekle" yinelenmez: tablo açıkken kendi düğmesi var.
    expect(kok.querySelector('#sa-ekran .tc-dugme-birincil')).toBeNull();

    // Kalemler başlığına basmak merkezi yeniden çizer; tablo aynı düğüm kalır.
    bolum('kalemler')!.querySelector<HTMLElement>('.sa-tek-bas')!.click();
    await vi.waitFor(() => expect(bolum('kalemler')!.hasAttribute('data-acik')).toBe(false));
    expect(tablo()).toBe(ilk);

    // Bölüm kapanınca tablo çizilmez; başlığın ana düğmesi görünür.
    bolum('teklifler')!.querySelector<HTMLElement>('.sa-tek-bas')!.click();
    await vi.waitFor(() => expect(bolum('teklifler')!.hasAttribute('data-acik')).toBe(false));
    await vi.waitFor(() => expect(tablo()).toBeNull());
    const ana = () => kok.querySelector<HTMLButtonElement>('#sa-ekran .tc-dugme-birincil');
    await vi.waitFor(() => expect(ana()?.textContent).toContain('Tedarikçi ekle'));
    ana()!.click();
    await vi.waitFor(() => expect(bolum('teklifler')!.hasAttribute('data-acik')).toBe(true));
    await vi.waitFor(() => expect(tablo()).not.toBeNull());
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Tedarikçi ekle'));
    kapat();
  });
});
