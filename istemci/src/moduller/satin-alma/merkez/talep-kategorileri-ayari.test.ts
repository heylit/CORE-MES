import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { ekranliBagla } from './test-ekrani.ts';

// 4543 a: Satın alma ayarlarında "Talep kategorileri" listesi; her satır bir kategori. Eski sunucu listeyi göndermezse alan çizilmez
// ve kayıt listeyi göndermez (sunucu kayıttakini korur).
const acilis = (talepKategorileri?: string[], kategoriKalemleri?: unknown[]): AcilisCevabi => ({
  kullanici: { id: 7, ad: 'Deneme Yönetici', islemler: ['satin-alma.ayar', 'ayarlar.yaz', 'satin-alma.fiyat-oku'] }, talepler: [] as Talep[], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
    ...(talepKategorileri === undefined ? {} : { talepKategorileri }),
    ...(kategoriKalemleri === undefined ? {} : { kategoriKalemleri }),
  },
} as unknown as AcilisCevabi);

function sunucu(liste?: string[], kalemler?: unknown[]): { yol: string; govde: Record<string, unknown> | null }[] {
  const istekler: { yol: string; govde: Record<string, unknown> | null }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (yol: string, init?: RequestInit) => {
    istekler.push({ yol: String(yol), govde: init?.body ? JSON.parse(String(init.body)) : null });
    const y = String(yol);
    const cevap = y.includes('/satin-alma-onay-kisileri') ? { kisiler: [] } : y.includes('/roller') ? { roller: [] }
      : y.includes('/satin-alma-ayarlari/kaydet') ? { ...acilis(liste, kalemler).ayarlar, surum: 2 } : acilis(liste, kalemler);
    return new Response(JSON.stringify(cevap), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  return istekler;
}
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

async function ac(liste?: string[], kalemler?: unknown[]) {
  const istekler = sunucu(liste, kalemler);
  const kok = document.createElement('div');
  document.body.append(kok);
  ekranliBagla(kok, { rol: 'buyer', sayfa: 'settings', yol: '/ayarlar', git: () => {}, bildirim: { bildir: () => 0, kaldir: () => {} } });
  await vi.waitFor(() => expect(istekler.some((i) => i.yol.includes('/satin-alma-onayli-liste'))).toBe(true));
  await new Promise((r) => setTimeout(r, 20));
  const kayit = async () => {
    kok.querySelector<HTMLElement>('[data-act="save-settings"]')!.click();
    await vi.waitFor(() => expect(istekler.some((i) => i.yol.includes('/satin-alma-ayarlari/kaydet'))).toBe(true));
    return istekler.find((i) => i.yol.includes('/satin-alma-ayarlari/kaydet'))!.govde!;
  };
  return { kok, kayit };
}

describe('4543 talep kategorileri ayarı', () => {
  it('liste satır satır görünür; boş satır ve tekrar düşer, sıra korunur', async () => {
    const e = await ac(['Malzeme', 'Hizmet']);
    const alan = await vi.waitFor(() => { const a = e.kok.querySelector<HTMLTextAreaElement>('#set-talep-cats'); expect(a).not.toBeNull(); return a!; });
    expect(alan.value).toBe('Malzeme\nHizmet');
    alan.value = 'Takımhane\n\n ORN Bakım \nTakımhane';
    expect((await e.kayit()).talepKategorileri).toEqual(['Takımhane', 'ORN Bakım']);
  });

  it('sunucu listeyi göndermezse alan yok, kayıt listeyi göndermez', async () => {
    const e = await ac();
    expect(e.kok.querySelector('#set-talep-cats')).toBeNull();
    expect('talepKategorileri' in await e.kayit()).toBe(false);
  });
});

describe('4947 talep kategorisinin bütçe kalemi', () => {
  const KALEMLER = [{ ad: 'Hizmet', kalem: null }, { ad: 'ORN "Bakım"', kalem: 'bakim_kalibrasyon' }];
  it('kategori başına seçilir ve kaydedilir; personel listede yoktur', async () => {
    const e = await ac(['Hizmet', 'ORN "Bakım"'], KALEMLER);
    const secim = await vi.waitFor(() => { const l = [...e.kok.querySelectorAll<HTMLSelectElement>('[data-kategori-kalemi]')]; expect(l).toHaveLength(2); return l; });
    expect(secim.map((x) => x.value)).toEqual(['', 'bakim_kalibrasyon']);
    expect([...secim[0]!.options].map((o) => o.textContent)).toEqual(['Eşlenmemiş', 'Üretim maliyeti', 'Eğitim', 'Bakım ve kalibrasyon', 'Genel yönetim', 'Yatırım']);
    secim[0]!.value = 'egitim'; secim[1]!.value = '';
    expect((await e.kayit()).kategoriKalemleri).toEqual([{ ad: 'Hizmet', kalem: 'egitim' }, { ad: 'ORN "Bakım"', kalem: null }]);
  });

  it('sunucu eşlemeyi göndermezse bölüm yok, kayıt göndermez', async () => {
    const e = await ac(['Hizmet']);
    expect(e.kok.querySelector('[data-kategori-kalemi]')).toBeNull();
    expect('kategoriKalemleri' in await e.kayit()).toBe(false);
  });
});
