import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import '../merkez/store.ts';
import { V } from '../merkez/store.ts';
import { ekranliBagla, talebiAc, talepYuklendi } from '../merkez/test-ekrani.ts';

// 4438 b (kullanıcı 13:20, 13:23): talep sayfası adımsız tek sayfa. Başlıkta talep adı, tek satır kısa bilgi, tek ana düğme ve işlemler
// menüsü; adım şeridi ve "Şimdi yapılacak" bandı yok. Bölümler sırayla durur; biten bölüm işaretli ve basılınca açılır, gelinmemiş bölüm
// soluk ve basılmaz.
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


describe('talep tek sayfa (ekran)', () => {
  it('değerlendirmedeki talep: sade başlık, bölümler sırayla; teklif bölümü açık, biten Kalemler açılır, gelinmemiş Onay basılmaz; menü Geçmiş ve Çizimleri açar', async () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => (String(adres).includes('/cizimler') ? json({ cizimler: [], kaldirilanlar: [] }) : json(ACILIS))));
    V.status = 'all';
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
    await vi.waitFor(() => expect(talepYuklendi(TALEP.id)).toBe(true));
    talebiAc(TALEP.id);
    await vi.waitFor(() => expect(kok.querySelector('[data-tek-bolum]')).not.toBeNull());

    // Başlık: ad, tek satır kısa bilgi (no ve durum); şerit, bilgi kutuları ve "Şimdi yapılacak" yok.
    expect(kok.querySelector('.tc-sbaslik-ad')?.textContent).toBe(TALEP.baslik);
    expect(kok.querySelector('.sa-tek-bilgi .sa-tek-no')?.textContent).toBe(TALEP.no);
    expect(kok.querySelector('ol[aria-label="Talebin adımları"], .sa-ekran-simdi, .sa-ekran-bilgiler')).toBeNull();

    const bolumler = () => [...kok.querySelectorAll<HTMLElement>('[data-tek-bolum]')];
    const bolum = (k: string) => kok.querySelector<HTMLElement>(`[data-tek-bolum="${k}"]`)!;
    const bas = (k: string) => bolum(k).querySelector<HTMLElement>('.sa-tek-bas')!;
    expect(bolumler().map((b) => [b.dataset.tekBolum, b.dataset.hal])).toEqual([
      ['kalemler', 'bitti'], ['teklifler', 'simdi'], ['onay', 'bekliyor'], ['siparis', 'bekliyor'], ['teslim', 'bekliyor'], ['gecmis', 'gecmis'],
    ]);
    // Başlıklar başlık (h2) içinde; açılabilen bölümün başlığı düğmedir.
    expect(bolumler().every((b) => b.querySelector(':scope > h2.sa-tek-h'))).toBe(true);
    expect(bolum('teklifler').hasAttribute('data-acik')).toBe(true);
    expect(bas('teklifler').getAttribute('aria-expanded')).toBe('true');
    expect(bas('onay').tagName).toBe('SPAN');
    expect(bolum('onay').textContent).toContain('seçim onaya gönderilince');
    // Listeden açılış Kalemler adımını verir: Kalemler de açık; başlığa basınca kapanır, yeniden açılır.
    expect(bolum('kalemler').hasAttribute('data-acik')).toBe(true);
    expect(bolum('kalemler').textContent).toContain('ORN-Deneme kalem');
    bas('kalemler').click();
    await vi.waitFor(() => expect(bolum('kalemler').hasAttribute('data-acik')).toBe(false));
    expect(bolum('teklifler').hasAttribute('data-acik')).toBe(true);
    bas('kalemler').click();
    await vi.waitFor(() => expect(bolum('kalemler').hasAttribute('data-acik')).toBe(true));

    const diger = () => kok.querySelector<HTMLButtonElement>(`button[aria-label="${TALEP.baslik}: diğer işlemler"]`)!;
    diger().click();
    const oge = (ad: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((x) => x.textContent?.includes(ad))!;
    await vi.waitFor(() => expect(oge('Geçmiş')).toBeTruthy());
    oge('Geçmiş').click();
    await vi.waitFor(() => expect(bolum('gecmis').hasAttribute('data-acik')).toBe(true));
    diger().click();
    await vi.waitFor(() => expect(oge('Çizimler')).toBeTruthy());
    oge('Çizimler').click();
    await vi.waitFor(() => expect(document.querySelector(`[role="dialog"][aria-labelledby]`)?.textContent).toContain(`${TALEP.no} çizimleri`));
    kapat();
  });
});
