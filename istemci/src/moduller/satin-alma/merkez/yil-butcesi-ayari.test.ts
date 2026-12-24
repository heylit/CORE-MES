import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Ayarlar } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S } from './store.ts';
import { ekranliBagla } from './test-ekrani.ts';

// 4947: birim ayarı ve bütçe raporu, onaylı yıl bütçesi varken. Birimler, departmanlar ve tutarlar uydurmadır.
const DEPARTMANLAR = [{ no: 4, ad: 'Deneme Bakım' }, { no: 5, ad: 'Deneme İdare' }];
const YILLIK: Partial<Ayarlar> = {
  departmanlar: DEPARTMANLAR,
  birimler: [
    { ad: 'Deneme Bakım', yillikButce: '5000', departmanNo: 4, gecerliButce: '150.00' }, { ad: 'Deneme Ofis', yillikButce: '700', departmanNo: null, gecerliButce: null },
    { ad: 'Deneme Kapanan', yillikButce: '0', departmanNo: 9, gecerliButce: '0.00' },
  ],
  butceDurumu: { yil: 2026, kaynak: { tur: 'yil', onay: '2026-01-05T08:00:00.000Z' }, kapaliYil: 2026, sirketGeneli: '12500.00', birimsizDepartman: '333.00' },
};
const ESKI: Partial<Ayarlar> = {
  departmanlar: DEPARTMANLAR, birimler: [{ ad: 'Deneme Bakım', yillikButce: '5000', departmanNo: 4, gecerliButce: '5000' }],
  butceDurumu: { yil: 2026, kaynak: { tur: 'eski', onay: null }, kapaliYil: null, sirketGeneli: null, birimsizDepartman: null },
};
const acilis = (ek: Partial<Ayarlar>) => ({
  kullanici: { id: 7, ad: 'Deneme Yönetici', islemler: ['satin-alma.ayar', 'ayarlar.yaz', 'satin-alma.fiyat-oku'] }, talepler: [], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1, ...ek,
  },
}) as unknown as AcilisCevabi;
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

async function ac(ek: Partial<Ayarlar>, sayfa: 'settings' | 'reports') {
  // Merkez durumu testler arasında yaşar; sıfırlanmazsa önceki testin birimleri yüklenmiş sayılır.
  S.settings = null; S.ready = false;
  const istekler: { yol: string; govde: { birimler: unknown } | null }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (yol: string, init?: RequestInit) => {
    istekler.push({ yol: String(yol), govde: init?.body ? JSON.parse(String(init.body)) : null });
    const cevap = yol.includes('/satin-alma-onay-kisileri') ? { kisiler: [] } : yol.includes('/roller') ? { roller: [] } : yol.includes('/satin-alma-ayarlari/kaydet') ? { ...acilis(ek).ayarlar, surum: 2 } : acilis(ek);
    return new Response(JSON.stringify(cevap), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  const kok = document.createElement('div');
  document.body.append(kok);
  ekranliBagla(kok, { rol: 'buyer', sayfa, yol: sayfa === 'settings' ? '/ayarlar' : '/raporlar', git: () => {}, bildirim: { bildir: () => 0, kaldir: () => {} } });
  await vi.waitFor(() => expect(kok.querySelector('#dep-rows tr') !== null || kok.textContent!.includes('Deneme Bakım')).toBe(true));
  const kaydet = async () => {
    kok.querySelector<HTMLElement>('[data-act="save-settings"]')!.click();
    await vi.waitFor(() => expect(istekler.some((i) => i.yol.includes('/satin-alma-ayarlari/kaydet'))).toBe(true));
    return istekler.find((i) => i.yol.includes('/satin-alma-ayarlari/kaydet'))!.govde!.birimler;
  };
  return { kok, kaydet, satir: (i: number) => kok.querySelectorAll<HTMLElement>('#dep-rows tr')[i]! };
}
const sec = (tr: HTMLElement) => tr.querySelector<HTMLSelectElement>('[data-dk=departman]')!;

describe('4947 satın alma birim bütçesi', () => {
  it('onaylı yılda tutar kutusu yoktur, yıl bütçesi okunur; eşleme değişir, tutar kayıttaki gibi gider, yeni adlı birim tutarsız gider', async () => {
    const e = await ac(YILLIK, 'settings');
    expect(e.kok.querySelector('[data-dk=budget]')).toBeNull();
    expect(e.kok.textContent).toContain('2026 bütçesi onaylandı');
    expect(e.kok.textContent).not.toContain('Aşağıdaki tutarlar');
    expect([0, 1, 2].map((i) => e.satir(i).children[2]!.textContent!.replace(/\s/g, ''))).toEqual(['150₺', '–', '0₺']);
    expect([0, 1, 2].map((i) => sec(e.satir(i)).selectedOptions[0]!.text)).toEqual(['Deneme Bakım', 'Eşlenmemiş', 'Kapatılmış departman']);
    sec(e.satir(1)).value = '5';
    e.satir(2).querySelector<HTMLInputElement>('[data-dk=name]')!.value = 'Deneme Yeni ad';
    sec(e.satir(2)).value = '';
    expect(await e.kaydet()).toEqual([
      { ad: 'Deneme Bakım', yillikButce: '5000', departmanNo: 4 }, { ad: 'Deneme Ofis', yillikButce: '700', departmanNo: 5 }, { ad: 'Deneme Yeni ad', yillikButce: '0', departmanNo: null },
    ]);
  });

  it('onaylı yıl yokken tutar yazılır; sunucu departman göndermezse sütun çizilmez ve kayıt eşleme taşımaz', async () => {
    const e = await ac(ESKI, 'settings');
    e.satir(0).querySelector<HTMLInputElement>('[data-dk=budget]')!.value = '6000';
    expect(await e.kaydet()).toEqual([{ ad: 'Deneme Bakım', yillikButce: '6000', departmanNo: 4 }]);
    document.body.innerHTML = '';
    const f = await ac({ birimler: [{ ad: 'Deneme Bakım', yillikButce: '5000' }] }, 'settings');
    expect(f.kok.querySelector('[data-dk=departman]')).toBeNull();
    expect(await f.kaydet()).toEqual([{ ad: 'Deneme Bakım', yillikButce: '5000' }]);
  });

  it('gelecek yıl onaylıyken tutar kapanır, gösterilenin bu yılın eski tutarı olduğu yazar', async () => {
    const e = await ac({ ...ESKI, butceDurumu: { yil: 2026, kaynak: { tur: 'kayit', onay: null }, kapaliYil: 2027, sirketGeneli: null, birimsizDepartman: null } }, 'settings');
    expect(e.kok.querySelector('[data-dk=budget]')).toBeNull();
    expect(e.satir(0).children[2]!.textContent!.replace(/\s/g, '')).toBe('5.000₺');
    expect(e.kok.textContent).toContain('birim bütçesi 2027 yılından başlayarak');
    expect(e.kok.textContent).toContain('Aşağıdaki tutarlar 2026 yılınındır.');
    expect(e.kok.textContent).toContain('2026 bütçesi (TL)');
  });

  it('rapor kaynağı ve birime bölünmemiş tutarı yazar; sıfır bütçe ile girilmemiş bütçe ayrılır', async () => {
    const metin = (await ac(YILLIK, 'reports')).kok.textContent!.replace(/\s+/g, ' ');
    expect(metin).toMatch(/bütçesi, onay 05\.01\.2026; personel hariç/);
    expect(metin).toMatch(/Birime bölünmemiş \(Şirket geneli\) bütçe: 12\.500/);
    expect(metin).toMatch(/Birime bağlı olmayan departmanların bütçesi: 333/);
    expect(metin).toContain('bütçe sıfır');
    document.body.innerHTML = '';
    const eski = (await ac(ESKI, 'reports')).kok.textContent;
    expect(eski).not.toContain('personel hariç');
    expect(eski).not.toContain('Birime bağlı olmayan');
  });
});
