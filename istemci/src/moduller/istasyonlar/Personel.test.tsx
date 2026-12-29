import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { EkiplerCevabi, IstasyonKisileriCevabi, KisiIsMerkezleriCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { Istasyonlar } from './Istasyonlar.tsx';
import {
  adres, bitti, cip, csvYakala, EKIPLER, goster, gruplar, hucre, hucreAc, hucreDugmesi, hucreYaz, ISTASYON_KISILERI, menu, OKUYUCU, POSTLAR, reddet, satir, satirBul, satirlar, sec, seciciSec, sunucuKur,
  YETKINLIKLER, YONETICI,
} from './test-ortak.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ADRES = '/istasyonlar/personel';
const kisitlar = {
  '/kisi-is-merkezleri/5': { isMerkeziIdleri: [] } satisfies KisiIsMerkezleriCevabi,
  '/kisi-is-merkezleri/7': { isMerkeziIdleri: [1] } satisfies KisiIsMerkezleriCevabi,
};
const TAKVIM = {
  vardiyalar: [
    { id: 1, ad: 'Gündüz', baslangic: '08:00', bitis: '16:00', aktif: true, surum: 1, molalar: [], netDakika: 450 },
    { id: 2, ad: 'Eski Gece', baslangic: '00:00', bitis: '08:00', aktif: false, surum: 1, molalar: [], netDakika: 480 },
    { id: 3, ad: 'Akşam', baslangic: '16:00', bitis: '00:00', aktif: true, surum: 1, molalar: [], netDakika: 480 },
  ],
  matris: [{ isMerkeziId: 1, gun: 1, vardiyaId: 1 }, { isMerkeziId: 1, gun: 2, vardiyaId: 3 }],
  gunler: [],
  isMerkezleri: [{ id: 1, kod: 'TORNA', ad: 'Torna Hattı', aktif: true, haftalikDakika: 2250 }],
  kadro: [], kisiVardiyalari: [{ kisiId: 5, vardiyaId: 1 }],
  bugun: '2026-10-13',
} satisfies TakvimCevabi;
const ek = { ...kisitlar, '/vardiya-takvimi': TAKVIM };
const VARDIYASIZ = 'Vardiya seçilmedi', VARDIYASIZ_SONUCU = 'İstasyon işlerine aday olmaz';
const VARDIYACI: Kullanici = { id: 3, ad: 'Deneme Vardiyacı', islemler: ['sayfa.istasyonlar', 'vardiya.yaz'] };
const ac = async (kullanici = YONETICI, veri: Record<string, unknown> = ek, sorgu = '') => {
  const cagrilar = sunucuKur(kullanici, veri);
  goster(<Istasyonlar />, `${ADRES}${sorgu}`);
  await screen.findByRole('tab', { name: 'Kişiler' });
  return cagrilar;
};
const kartAc = async (id: number) => {
  goster(<Istasyonlar />, `${ADRES}?kisi=${String(id)}`);
  return within(await screen.findByRole('dialog')).findByRole('article');
};
const duzenle = () => { fireEvent.click(screen.getByRole('button', { name: 'Düzenle' })); };
const kisi = (kisiId: number, kisiAd: string) => ({ istasyonId: 10, kisiId, kisiAd, yuzde: '100.00', baslangic: '2026-10-01', baslayacak: false });

describe('kişiler tablosu', () => {
  it('kişiler iş merkezine göre gruplu; atama, yetkinlik ve uyarı hücrede; okuyucu yalnız görür, kişi listesi ve kısıt istenmez', async () => {
    const cagrilar = await ac(OKUYUCU);
    await satirBul('kisi:5');
    expect(satirlar()).toEqual(['kisi:5', 'kisi:7']);
    // Yalnız ileri tarihli ataması olan kişi bugün bir iş merkezinde sayılmaz.
    expect(gruplar()).toEqual([expect.stringContaining('TORNA Torna Hattı'), expect.stringContaining('İş merkezi atanmamış')]);
    expect([hucre('kisi:5', 'atama').textContent, hucre('kisi:5', 'pay').textContent, hucre('kisi:5', 'yetkin').textContent, hucre('kisi:5', 'vardiya').textContent, hucre('kisi:5', 'encok').textContent])
      .toEqual(['T-01 %40', '40', 'T-01', 'Gündüz', 'Sınırsız']);
    expect([hucre('kisi:7', 'atama').textContent, hucre('kisi:7', 'uyari').textContent]).toEqual(['T-01 %20 (başlayacak)', `${VARDIYASIZ}Yetkinliği yok`]);
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /^Seç|seç/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yeni kişi' })).toBeNull();
    // Satıra basınca kart yalnız okunur açılır.
    fireEvent.click(satir('kisi:5')!);
    const kart = within(await screen.findByRole('dialog', { name: 'Deneme Usta' })).getByRole('article');
    expect(adres()).toBe(`${ADRES}?kisi=5`);
    expect(kart.textContent).toContain('T-01 istasyonu %40');
    expect(within(kart).queryByRole('button', { name: /kaldır|ekle|atanacak|bitişi/ })).toBeNull();
    expect((within(kart).getByLabelText('Deneme Usta vardiyası') as HTMLSelectElement).disabled).toBe(true);
    expect(within(kart).queryByRole('group', { name: 'Deneme Usta iş merkezi kısıtı' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    await waitFor(() => { expect(adres()).toBe(ADRES); });
    expect(cagrilar.map((c) => c.yol)).not.toContain('/kisi-secenekleri');
    expect(cagrilar.some((c) => c.yol.startsWith('/kisi-is-merkezleri'))).toBe(false);
    expect(POSTLAR(cagrilar)).toEqual([]);
  });

  it('süzgeçler sayıyla: atanmamış, yetkinliği yok, süresi dolan (sunucunun "geçerli" alanı); seçim adrestedir', async () => {
    const [y5] = YETKINLIKLER.yetkinlikler;
    // Bitişi ileride ama sunucu geçersiz diyor: ekran kendi tarihiyle karar vermez.
    const dolmus = { yetkinlikler: [{ ...y5!, ayrintilar: [{ ...y5!.ayrintilar[0]!, gecerlilikBitis: '2099-01-31', gecerli: false }] }] };
    await ac(YONETICI, { ...ek, '/kisi-yetkinlikleri': dolmus, '/kisi-secenekleri': { kisiler: [{ id: 5, ad: 'Deneme Usta', aktif: true }, { id: 9, ad: 'Deneme Boşta', aktif: true }, { id: 6, ad: 'Deneme Ayrılan', aktif: false }] } });
    await satirBul('kisi:9');
    expect(satir('kisi:6')).toBeNull();
    expect(cip(/Süresi dolan 1/)).toBeTruthy();
    expect(hucre('kisi:5', 'uyari').textContent).toBe('Süresi doldu: T-01');
    fireEvent.click(cip(/Atanmamış 1/)!);
    expect(satirlar()).toEqual(['kisi:9']);
    expect(adres()).toBe(`${ADRES}?suzgec=atanmamis`);
    fireEvent.click(cip(/Yetkinliği yok 2/)!);
    expect(satirlar().sort()).toEqual(['kisi:7', 'kisi:9']);
  });

  it('5525: vardiyası seçilmeyen aktif kişi, merkezde kaç vardiya açık olursa olsun uyarılır ve süzülür; seçilmişte ve pasif kişide uyarı yok', async () => {
    const kisiler = { kisiler: [ISTASYON_KISILERI.kisiler[0]!, kisi(8, 'Deneme Bir')] } satisfies IstasyonKisileriCevabi;
    const cevap = (k: number) => ({ ...YETKINLIKLER.yetkinlikler[0]!, kisiId: k });
    const veri = { ...ek, '/istasyon-kisileri': kisiler, '/kisi-yetkinlikleri': { yetkinlikler: [cevap(5), cevap(8)] } };
    await ac(OKUYUCU, veri);
    await satirBul('kisi:8');
    expect([hucre('kisi:8', 'vardiya').textContent, hucre('kisi:8', 'uyari').textContent]).toEqual(['Vardiya seçilmedi', VARDIYASIZ]);
    expect(hucre('kisi:5', 'uyari').textContent).not.toContain('Vardiya');
    expect(cip(/Vardiya seçilmedi 1/)).toBeTruthy();
    fireEvent.click(cip(/Vardiya seçilmedi 1/)!);
    expect(satirlar()).toEqual(['kisi:8']);
    fireEvent.click(cip(/Hepsi 2/)!);
    expect(satirlar()).toHaveLength(2);
    // Tek vardiyası açık merkez ve hiç vardiyası açık olmayan merkez.
    for (const matris of [[{ isMerkeziId: 1, gun: 1, vardiyaId: 1 }], []]) {
      cleanup();
      await ac(OKUYUCU, { ...veri, '/vardiya-takvimi': { ...TAKVIM, matris } }, '?kisi=8');
      await satirBul('kisi:8');
      expect(hucre('kisi:8', 'uyari').textContent).toBe(VARDIYASIZ);
      const kart = within(await screen.findByRole('dialog', { name: 'Deneme Bir' }));
      expect(kart.getByLabelText<HTMLSelectElement>('Deneme Bir vardiyası').selectedOptions[0]?.textContent).toBe('Vardiya seçilmedi');
      expect(kart.getByText(VARDIYASIZ_SONUCU)).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/Bütün vardiyalar|Her vardiyada/);
    }
    cleanup();
    await ac(YONETICI, { ...veri, '/kisi-secenekleri': { kisiler: [{ id: 5, ad: 'Deneme Usta', aktif: true }, { id: 8, ad: 'Deneme Bir', aktif: false }] } }, '?kisi=8');
    await satirBul('kisi:8');
    expect(hucre('kisi:8', 'uyari').textContent).not.toContain('Vardiya');
    expect(within(await screen.findByRole('dialog', { name: 'Deneme Bir' })).queryByText(VARDIYASIZ_SONUCU)).toBeNull();
  });

  it('okunamayan veri "Alınamadı" yazar, süzgeç sıfır uydurmaz; atamalar okunamazsa tablo yerine ileti', async () => {
    sunucuKur(YONETICI, kisitlar);
    reddet('/kisi-yetkinlikleri', { kod: 'SUNUCU', mesaj: 'Hata' }, 500);
    goster(<Istasyonlar />, ADRES);
    await satirBul('kisi:5');
    expect([hucre('kisi:5', 'vardiya').textContent, hucre('kisi:5', 'yetkin').textContent, hucre('kisi:5', 'encok').textContent]).toEqual(['Alınamadı', 'Alınamadı', 'Alınamadı']);
    expect(hucre('kisi:5', 'uyari').textContent).toContain('—');
    expect(cip(/Yetkinliği yok \(alınamadı\)/)).toBeTruthy();
    expect(cip(/Vardiya seçilmedi \(alınamadı\)/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    cleanup();
    sunucuKur(YONETICI, ek);
    reddet('/istasyon-kisileri', { kod: 'SUNUCU', mesaj: 'Hata' }, 500);
    goster(<Istasyonlar />, ADRES);
    expect(await screen.findByText('Kişi atamaları alınamadı.')).toBeTruthy();
  });

  it('3616: ?kisi=<id> kişinin kartını açar ve satırını işaretler; bilinmeyen kişi iletiyle söylenir', async () => {
    await ac(YONETICI, ek, '?kisi=5');
    expect(await screen.findByRole('dialog', { name: 'Deneme Usta' })).toBeTruthy();
    expect(satir('kisi:5')!.dataset['tur']).toContain('tc-ist-hedef');
    cleanup();
    await ac(YONETICI, ek, '?kisi=999');
    expect(await screen.findByText('Bağlantıdaki kişi bu listede yok.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    await waitFor(() => { expect(adres()).toBe(ADRES); });
  });

  it('"Yeni kişi" yalnız ik.personel-yaz ile görünür ve İK\'da yeni kişi formunu açar; burada kişi açılmaz', async () => {
    await ac({ ...YONETICI, islemler: [...YONETICI.islemler, 'kisiler.yaz'] });
    await satirBul('kisi:5');
    expect(screen.queryByRole('button', { name: 'Yeni kişi' })).toBeNull();
    cleanup();
    const cagrilar = await ac({ ...YONETICI, islemler: [...YONETICI.islemler, 'ik.personel-yaz'] });
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni kişi' }));
    await waitFor(() => { expect(adres()).toBe('/ik/personel?yeni=1'); });
    expect(POSTLAR(cagrilar)).toHaveLength(0);
  });
});

describe('hücrede ve topluca yazma', () => {
  it('vardiya yalnız vardiya.yaz ile hücrede seçilir, vardiya ucuna gider ve cevabı hemen görünür; pasif vardiya seçenek değildir', async () => {
    const yeni = { ...TAKVIM, kisiVardiyalari: [{ kisiId: 5, vardiyaId: 3 }] };
    const cagrilar = await ac(VARDIYACI, { ...ek, '/kisi-vardiyalari/5/belirle': yeni });
    await satirBul('kisi:5');
    duzenle();
    const liste = hucreAc('Deneme Usta Vardiya') as unknown as HTMLSelectElement;
    expect([...liste.options].map((o) => o.textContent)).toEqual(['—', 'Vardiya seçilmedi', 'Gündüz 08:00-16:00', 'Akşam 16:00-00:00']);
    fireEvent.blur(liste);
    // Yetkinlik yazamayan en çok tezgâhı açamaz.
    expect(screen.queryByRole('button', { name: /^Deneme Usta En çok tezgâh/ })).toBeNull();
    hucreYaz('Deneme Usta Vardiya', 'Akşam 16:00-00:00');
    await waitFor(() => { expect(hucreDugmesi('Deneme Usta Vardiya').textContent).toContain('Akşam'); });
    expect(POSTLAR(cagrilar)).toEqual([{ yontem: 'POST', yol: '/kisi-vardiyalari/5/belirle', govde: { vardiyaId: 3 } }]);
    hucreYaz('Deneme Usta Vardiya', 'Vardiya seçilmedi');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]?.govde).toEqual({ vardiyaId: null });
  });

  it('T20: vardiya hücresinin reddi hücrede, düzenleme kapanınca tablonun üstünde kişinin adıyla yazar', async () => {
    await ac(VARDIYACI);
    reddet('/kisi-vardiyalari/7/belirle', { kod: 'YETKI_YOK', mesaj: 'Bu iş merkezinde çalışma yetkiniz yok.' }, 403);
    await satirBul('kisi:7');
    duzenle();
    hucreYaz('Deneme Yeni Vardiya', 'Gündüz 08:00-16:00');
    await waitFor(() => { expect(hucre('kisi:7', 'vardiya').textContent).toContain('Bu iş merkezinde çalışma yetkiniz yok.'); });
    bitti();
    expect(screen.getByText('Deneme Yeni: Bu iş merkezinde çalışma yetkiniz yok.')).toBeTruthy();
  });

  it('T19: en çok tezgâh 1-20 arası tam sayıdır; 0, 21, ondalık ve harf iletiyle reddedilir, istek gitmez; boş sınırsızdır', async () => {
    const ikili = { yetkinlikler: [{ ...YETKINLIKLER.yetkinlikler[0]!, enCok: 2 }] };
    const cagrilar = await ac(YONETICI, { ...ek, '/kisi-yetkinlikleri': ikili });
    await satirBul('kisi:5');
    duzenle();
    // Vardiya yazma yetkisi yok: hücresi okunur kalır.
    expect(screen.queryByRole('button', { name: /^Deneme Usta Vardiya/ })).toBeNull();
    for (const deger of ['0', '21', '1,5', 'iki']) {
      hucreYaz('Deneme Usta En çok tezgâh', deger);
      expect(hucre('kisi:5', 'encok').textContent).toContain('En çok tezgâh 1 ile 20 arasında tam sayı olmalı');
    }
    expect(POSTLAR(cagrilar)).toEqual([]);
    hucreYaz('Deneme Usta En çok tezgâh', '3');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    hucreYaz('Deneme Usta En çok tezgâh', '');
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)).toEqual([3, null].map((enCok) => ({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/tezgah-siniri', govde: { enCok } })));
  });

  it('1951: seçilen kişilere toplu vardiya tek komutla gider; süzgeçte görünmeyen kişi girmez (E7)', async () => {
    await ac(YONETICI);
    await satirBul('kisi:5');
    expect(screen.queryByRole('checkbox', { name: /^Seç|seç/ })).toBeNull();
    cleanup();
    const cagrilar = await ac(VARDIYACI, { ...ek, '/kisi-vardiyalari/toplu-belirle': TAKVIM });
    await sec('kisi:5');
    await sec('kisi:7');
    fireEvent.click(screen.getByRole('button', { name: 'Vardiya ver' }));
    const pencere = await screen.findByRole('dialog', { name: '2 kişiye vardiya ver' });
    expect(within(pencere).getByText('Deneme Usta, Deneme Yeni')).toBeTruthy();
    const uygula = within(pencere).getByRole<HTMLButtonElement>('button', { name: 'Vardiyayı uygula' });
    expect(uygula.disabled).toBe(true);
    expect(within(pencere).queryByRole('option', { name: /Eski Gece/ })).toBeNull();
    fireEvent.change(within(pencere).getByLabelText('Vardiya'), { target: { value: '1' } });
    fireEvent.click(uygula);
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(POSTLAR(cagrilar)).toEqual([{ yontem: 'POST', yol: '/kisi-vardiyalari/toplu-belirle', govde: { kisiIdleri: [5, 7], vardiyaId: 1 } }]);
    cleanup();

    const ikinci = await ac(VARDIYACI, { ...ek, '/kisi-vardiyalari/toplu-belirle': TAKVIM });
    await sec('kisi:5');
    await sec('kisi:7');
    fireEvent.change(screen.getByLabelText('Kişiler içinde ara'), { target: { value: 'usta' } });
    await waitFor(() => { expect(satirlar()).toEqual(['kisi:5']); });
    fireEvent.click(screen.getByRole('button', { name: 'Vardiya ver' }));
    fireEvent.change(within(await screen.findByRole('dialog', { name: '1 kişiye vardiya ver' })).getByLabelText('Vardiya'), { target: { value: 'secilmedi' } });
    expect(screen.getByRole('option', { name: 'Vardiya seçilmedi (seçimi kaldır)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vardiyayı uygula' }));
    await waitFor(() => { expect(POSTLAR(ikinci)).toHaveLength(1); });
    expect(POSTLAR(ikinci)[0]?.govde).toEqual({ kisiIdleri: [5], vardiyaId: null });
  });

  it('T20: toplu vardiyanın reddi kapsam dışı kişiyi adıyla yazar; pencere ve seçim kalır', async () => {
    await ac(VARDIYACI);
    reddet('/kisi-vardiyalari/toplu-belirle', { kod: 'YETKI_YOK', mesaj: 'Bu istasyonun iş merkezinde çalışma yetkiniz yok.', ayrinti: { kisiIdleri: [7] } }, 403);
    await sec('kisi:5');
    await sec('kisi:7');
    fireEvent.click(screen.getByRole('button', { name: 'Vardiya ver' }));
    fireEvent.change(within(await screen.findByRole('dialog')).getByLabelText('Vardiya'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vardiyayı uygula' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Bu istasyonun iş merkezinde çalışma yetkiniz yok. Kapsamınız dışında: Deneme Yeni. Hiçbir kayıt değişmedi.');
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByText('2 seçili')).toBeTruthy();
  });
});

// T18: kartta yapılan her iş eski kişi kartındaki istekle gider.
describe('kişi kartı (#1109, IS25)', () => {
  it('amir (252 a) başkasının iş merkezi kısıtını karttan değiştirir; kendi kısıtını görür ama değiştiremez (245 a)', async () => {
    const AMIR: Kullanici = { id: 7, ad: 'Deneme Yeni', islemler: ['sayfa.istasyonlar', 'arkon.amir'] };
    const cagrilar = sunucuKur(AMIR, kisitlar);
    const usta = await kartAc(5);
    const baskasi = within(usta).getByRole('group', { name: 'Deneme Usta iş merkezi kısıtı' });
    await waitFor(() => { expect((within(baskasi).getByRole('button', { name: 'TORNA Torna Hattı' }) as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(within(baskasi).getByRole('button', { name: 'TORNA Torna Hattı' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toEqual([{ yontem: 'POST', yol: '/kisi-is-merkezleri/5/belirle', govde: { isMerkeziIdleri: [1] } }]); });
    cleanup();
    sunucuKur(AMIR, kisitlar);
    const kendi = within(await kartAc(7)).getByRole('group', { name: 'Deneme Yeni iş merkezi kısıtı' });
    await waitFor(() => { expect(within(kendi).getByRole('button', { name: 'TORNA Torna Hattı' }).getAttribute('aria-pressed')).toBe('true'); });
    expect((within(kendi).getByRole('button', { name: 'TORNA Torna Hattı' }) as HTMLButtonElement).disabled).toBe(true);
    // Amir atama, yetkinlik ve vardiya yazamaz: yalnız kısıt açılır, hücreler ve toplu işlem yoktur.
    expect(screen.queryByRole('button', { name: /için atanacak yer|yetkinlik ekle/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /^Seç|seç/ })).toBeNull();
  });

  it('yazan kişiyi atar, önizlemeli onayla çıkarır, yetkinliğini ve iş merkezi kısıtını karttan değiştirir', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    const usta = await kartAc(5);
    const bos = () => waitFor(() => { expect((within(usta).getByRole('button', { name: 'Deneme Usta: T-01 yetkinliğini kaldır' }) as HTMLButtonElement).disabled).toBe(false); });
    await bos();
    // Pasif iş merkezi kısıt seçeneği olarak sunulmaz.
    const kisit = within(usta).getByRole('group', { name: 'Deneme Usta iş merkezi kısıtı' });
    expect(within(kisit).queryByRole('button', { name: 'ESKI Eski Hat' })).toBeNull();
    await seciciSec('Deneme Usta için atanacak yer', /Makine M-02/, usta);
    fireEvent.change(within(usta).getByLabelText('Deneme Usta iş payı (%)'), { target: { value: '30' } });
    fireEvent.click(within(usta).getByRole('button', { name: 'Ata' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/makineler/21/kisiler/ata', govde: { kisiId: 5, yuzde: '30' } });
    await bos();
    fireEvent.click(within(usta).getByRole('button', { name: 'Deneme Usta: T-01 yetkinliğini kaldır' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/belirle', govde: { istasyonIdleri: [] } });
    await bos();
    fireEvent.click(within(kisit).getByRole('button', { name: 'TORNA Torna Hattı' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(3); });
    expect(POSTLAR(cagrilar)[2]).toEqual({ yontem: 'POST', yol: '/kisi-is-merkezleri/5/belirle', govde: { isMerkeziIdleri: [1] } });
    await bos();
    fireEvent.click(within(usta).getByRole('button', { name: 'Deneme Usta: T-01 istasyonu atamasını kaldır' }));
    const onay = await screen.findByRole('dialog', { name: 'Deneme Usta: T-01 istasyonu çıkarılsın mı?' });
    expect(await within(onay).findByText('İleri tarihli planlı atama yok.')).toBeTruthy();
    fireEvent.click(within(onay).getByRole('button', { name: 'Çıkar' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(4); });
    expect(POSTLAR(cagrilar)[3]).toEqual({ yontem: 'POST', yol: '/istasyonlar/10/kisiler/5/cikar', govde: {} });
    expect(cagrilar.some((c) => c.yol === '/atama-iptalleri?tur=istasyon&hedefId=10&kisiId=5')).toBe(true);
  });

  it('3616: atama seçicisi yalnız yetkin istasyon ve makineyi listeler; yetkinliksiz ve istasyonsuz makine yok', async () => {
    sunucuKur(YONETICI, kisitlar);
    const usta = await kartAc(5);
    await waitFor(() => { expect(within(usta).getByRole('button', { name: 'Deneme Usta: T-01 yetkinliğini kaldır' })).toBeTruthy(); });
    fireEvent.click(within(usta).getByRole('button', { name: 'Deneme Usta için atanacak yer' }));
    const secenekler = (await screen.findAllByRole('option')).map((o) => o.textContent ?? '');
    expect(secenekler.some((t) => /İstasyon T-01/.test(t))).toBe(true);
    expect(secenekler.some((t) => /Makine M-02/.test(t))).toBe(true);
    expect(secenekler.some((t) => /^Makine M-01/.test(t))).toBe(false);
    expect(secenekler.some((t) => /^İstasyon K-01/.test(t))).toBe(false);
  });

  it('3616: yetkinliği süresi dolmuş ya da hiç olmayan kişiye istasyon ve makine sunulmaz, önce yetkinlik ekleyin denir', async () => {
    const dolmus = { yetkinlikler: [{ ...YETKINLIKLER.yetkinlikler[0]!, ayrintilar: [{ ...YETKINLIKLER.yetkinlikler[0]!.ayrintilar[0]!, gecerlilikBitis: '2020-01-31', gecerli: false, surum: 3 }] }] };
    sunucuKur(YONETICI, { ...kisitlar, ...{ '/kisi-yetkinlikleri': dolmus } });
    const usta = await kartAc(5);
    expect(await within(usta).findByText(/Atamak için önce yetkinlik ekleyin/)).toBeTruthy();
    fireEvent.click(within(usta).getByRole('button', { name: 'Deneme Usta için atanacak yer' }));
    const secenekler = (await screen.findAllByRole('option')).map((o) => o.textContent ?? '');
    expect(secenekler.some((t) => /İstasyon T-01|Makine M-02/.test(t))).toBe(false);
  });

  it('563 c, 563 2 a: yetkin olunan istasyonun makinesi karttan eklenir ve kaldırılır; aynı anda en çok tezgâh seçilir', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    const ortak = vi.mocked(fetch).getMockImplementation();
    const makineli = { yetkinlikler: [{ ...YETKINLIKLER.yetkinlikler[0]!, makineIdleri: [21], enCok: 2 }] };
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/kisi-yetkinlikleri')
      ? Promise.resolve(new Response(JSON.stringify(makineli), { status: 200 })) : ortak!(adres, secenek)));
    const usta = await kartAc(5);
    const grup = await within(usta).findByRole('group', { name: 'Deneme Usta makine yetkinliği' });
    expect(within(grup).getByText('M-02')).toBeTruthy();
    // İstasyonsuz M-01 seçenek değildir; M-02 zaten seçili, eklenecek makine kalmaz.
    expect(within(usta).queryByRole('button', { name: 'Deneme Usta için makine ekle' })).toBeNull();
    const sinir = within(usta).getByLabelText('Deneme Usta aynı anda en çok tezgâh') as HTMLSelectElement;
    await waitFor(() => { expect(sinir.disabled).toBe(false); });
    expect(sinir.value).toBe('2');
    fireEvent.change(sinir, { target: { value: '3' } });
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/tezgah-siniri', govde: { enCok: 3 } });
    const kaldir = within(usta).getByRole('button', { name: 'Deneme Usta: M-02 makine yetkinliğini kaldır' }) as HTMLButtonElement;
    await waitFor(() => { expect(kaldir.disabled).toBe(false); });
    fireEvent.click(kaldir);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/makineler/belirle', govde: { makineIdleri: [] } });
  });

  it('563 c: makinesi seçilmemiş kişide yetkin istasyonun makinesi eklenebilir; istasyon yetkinliği olmayan kişide satır görünmez', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    const usta = await kartAc(5);
    expect(await within(usta).findByText('Makine seçilmemiş: plan istasyon yetkinliğine bakar')).toBeTruthy();
    await seciciSec('Deneme Usta için makine ekle', /M-02/, usta);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/makineler/belirle', govde: { makineIdleri: [21] } });
    cleanup();
    sunucuKur(YONETICI, kisitlar);
    expect(within(await kartAc(7)).queryByRole('group', { name: 'Deneme Yeni makine yetkinliği' })).toBeNull();
  });

  it('1303 a: ayar yetkinliği makine ya da istasyonun bütün makineleriyle eklenir; çalışma yetkinliği olmayan kişide de satır vardır', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    const usta = await kartAc(5);
    expect(await within(usta).findByText('Ayar yetkinliği girilmemiş')).toBeTruthy();
    await seciciSec('Deneme Usta için ayar yetkinliği ekle', /bütün makineleri/, usta);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/ayar/belirle', govde: { makineIdleri: [], istasyonIdleri: [10] } });
    cleanup();
    sunucuKur(YONETICI, kisitlar);
    expect(within(await kartAc(7)).getByRole('group', { name: 'Deneme Yeni ayar yetkinliği' })).toBeTruthy();
  });

  it('1303 a: ayar yetkinliğinin bitişi ve dayanağı çipten girilir, çip kaldırılır', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    const ortak = vi.mocked(fetch).getMockImplementation();
    const ayarli = { yetkinlikler: [{ ...YETKINLIKLER.yetkinlikler[0]!, ayar: [{ makineId: 21, verenKisiId: 1, verilme: '2026-10-01T07:30:00Z', gecerlilikBitis: '2020-01-31', dayanak: null, gecerli: false, surum: 2 }] }] };
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/kisi-yetkinlikleri')
      ? Promise.resolve(new Response(JSON.stringify(ayarli), { status: 200 })) : ortak!(adres, secenek)));
    const usta = await kartAc(5);
    const grup = await within(usta).findByRole('group', { name: 'Deneme Usta ayar yetkinliği' });
    expect(within(grup).getByText('M-02')).toBeTruthy();
    expect(within(grup).getByText(/süresi doldu/)).toBeTruthy();
    const duzenle = within(usta).getByRole('button', { name: 'Deneme Usta: M-02 ayar yetkinliğinin bitişi ve dayanağı' }) as HTMLButtonElement;
    await waitFor(() => { expect(duzenle.disabled).toBe(false); });
    fireEvent.click(duzenle);
    const ayrinti = within(usta).getByRole('group', { name: 'Deneme Usta yetkinlik ayrıntısı' });
    fireEvent.change(within(ayrinti).getByLabelText('Geçerlilik bitişi'), { target: { value: '2027-06-30' } });
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/ayar/21/ayrinti', govde: { gecerlilikBitis: '2027-06-30', dayanak: null, surum: 2 } });
    const kaldir = within(usta).getByRole('button', { name: 'Deneme Usta: M-02 ayar yetkinliğini kaldır' }) as HTMLButtonElement;
    await waitFor(() => { expect(kaldir.disabled).toBe(false); });
    fireEvent.click(kaldir);
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(2); });
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/ayar/belirle', govde: { makineIdleri: [] } });
  });

  it('IS29: yetkinliğin bitişi ve dayanağı çipten girilir; süresi dolan yetkinlik işaretlenir', async () => {
    const cagrilar = sunucuKur(YONETICI, kisitlar);
    const ortak = vi.mocked(fetch).getMockImplementation();
    const dolmus = { yetkinlikler: [{ ...YETKINLIKLER.yetkinlikler[0]!, ayrintilar: [{ ...YETKINLIKLER.yetkinlikler[0]!.ayrintilar[0]!, gecerlilikBitis: '2020-01-31', gecerli: false, surum: 3 }] }] };
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/kisi-yetkinlikleri')
      ? Promise.resolve(new Response(JSON.stringify(dolmus), { status: 200 })) : ortak!(adres, secenek)));
    const usta = await kartAc(5);
    expect(await within(usta).findByText(/süresi doldu \(31\.01\.2020\)/)).toBeTruthy();
    const duzenle = await within(usta).findByRole('button', { name: 'Deneme Usta: T-01 yetkinliğinin düzeyi, bitişi ve dayanağı' });
    await waitFor(() => { expect((duzenle as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(duzenle);
    const ayrinti = within(usta).getByRole('group', { name: 'Deneme Usta yetkinlik ayrıntısı' });
    // Geçmiş bitiş girilebilir ama yazan uyarılır (IST-5); ileri tarihte uyarı yoktur.
    fireEvent.change(within(ayrinti).getByLabelText('Geçerlilik bitişi'), { target: { value: '2020-01-01' } });
    expect(within(ayrinti).getByText(/Tarih geçmişte/)).toBeTruthy();
    fireEvent.change(within(ayrinti).getByLabelText('Geçerlilik bitişi'), { target: { value: '2027-12-31' } });
    expect(within(ayrinti).queryByText(/Tarih geçmişte/)).toBeNull();
    fireEvent.change(within(ayrinti).getByLabelText('Dayanak'), { target: { value: 'Torna eğitimi' } });
    fireEvent.change(within(ayrinti).getByLabelText('Yetkinlik düzeyi'), { target: { value: '4' } });
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: '/kisi-yetkinlikleri/5/istasyonlar/10/ayrinti', govde: { gecerlilikBitis: '2027-12-31', dayanak: 'Torna eğitimi', surum: 3, duzey: 4 },
    });
  });

  it('sunucunun reddi kişinin kartında yazar', async () => {
    const asim = "Kişinin toplam yüzdesi 100'ü geçemez; bu atama için en çok %60 verilebilir.";
    sunucuKur(YONETICI, kisitlar);
    const ortak = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((adres, secenek) => (String(adres).endsWith('/kisiler/ata')
      ? Promise.resolve(new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: asim }), { status: 409 })) : ortak!(adres, secenek)));
    const usta = await kartAc(5);
    await within(usta).findByRole('button', { name: 'Deneme Usta için atanacak yer' });
    await seciciSec('Deneme Usta için atanacak yer', /Makine M-02/, usta);
    fireEvent.click(within(usta).getByRole('button', { name: 'Ata' }));
    expect((await within(usta).findByRole('alert')).textContent).toBe(asim);
  });

  it('kartın reddi pencere kapanınca da kaybolmaz: tablonun üstünde kişinin adıyla yazar', async () => {
    sunucuKur(YONETICI, kisitlar);
    reddet('/kisi-yetkinlikleri/5/belirle', { kod: 'CAKISMA', mesaj: 'Yetkinlik değişmedi.' });
    const usta = await kartAc(5);
    fireEvent.click(within(usta).getByRole('button', { name: 'Deneme Usta: T-01 yetkinliğini kaldır' }));
    expect((await within(usta).findByRole('alert')).textContent).toBe('Yetkinlik değişmedi.');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kapat' }));
    expect(await screen.findByText('Deneme Usta: Yetkinlik değişmedi.')).toBeTruthy();
  });

  it('kişinin vardiyası kartta yalnız vardiya.yaz ile seçilir ve vardiya ucuna gider; seçim kaydolur, kapanırken sorulmaz', async () => {
    const cagrilar = sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'vardiya.yaz'] }, { ...ek, '/kisi-vardiyalari/5/belirle': TAKVIM });
    const secim = within(await kartAc(5)).getByLabelText<HTMLSelectElement>('Deneme Usta vardiyası');
    expect(secim.value).toBe('1');
    expect(within(secim).queryByRole('option', { name: /Eski Gece/ })).toBeNull();
    fireEvent.input(secim, { target: { value: '' } });
    fireEvent.change(secim, { target: { value: '' } });
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-vardiyalari/5/belirle', govde: { vardiyaId: null } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('IS-5: yetkinlik çipi düzeyi yazar; girilmemişse "Düzey girilmemiş" (4967)', async () => {
    const [kayit] = YETKINLIKLER.yetkinlikler;
    for (const [duzey, gozetimle, metin] of [[3, true, /Düzey 3, gözetimle çalışır/], [5, false, /Düzey 5$/], [null, false, /Düzey girilmemiş/]] as const) {
      sunucuKur(OKUYUCU, { '/kisi-yetkinlikleri': { yetkinlikler: [{ ...kayit!, ayrintilar: [{ ...kayit!.ayrintilar[0]!, duzey, gozetimle }] }] } });
      expect(within(within(await kartAc(5)).getByRole('group', { name: 'Deneme Usta yetkinliği' })).getByText(metin)).toBeTruthy();
      cleanup();
    }
  });
});

describe('ekipler ve vardiya kadrosu', () => {
  const ekipAc = async (kullanici = YONETICI, veri: Record<string, unknown> = ek) => {
    const cagrilar = await ac(kullanici, veri, '?sekme=ekipler');
    await screen.findByRole('table', { name: 'Ekipler' });
    return cagrilar;
  };

  it('ekipler istasyon, üye, açan ve durumla listelenir; süzgeç ve arama; sekme değişince arama kalkar', async () => {
    const izli = { ekipler: EKIPLER.ekipler.map((e) => ({ ...e, iz: { acan: { ad: 'Deneme Açan', zaman: '2026-10-01T07:30:00Z' }, duzenleyen: null } })) };
    await ekipAc(OKUYUCU, { ...ek, '/ekipler?pasifler=true': izli satisfies EkiplerCevabi, '/ekip-uyeleri': { kisiler: [{ ekipId: 30, kisiId: 5, kisiAd: 'Deneme Usta', yuzde: '50.00', baslangic: '2026-10-01', baslayacak: false }] } });
    expect(satirlar()).toEqual(['ekip:30']);
    expect(['istasyon', 'uye', 'uyeler', 'durum'].map((s) => hucre('ekip:30', s).textContent)).toEqual(['T-01 Torna Bir', '3', 'Deneme Usta %50', 'Aktif']);
    expect(satir('ekip:30')!.textContent).toContain('Deneme Açan');
    expect(screen.queryByRole('button', { name: 'Yeni ekip' })).toBeNull();
    fireEvent.click(cip(/Pasif 1/)!);
    // Kod ASCII "EKIP-B": Türkçe küçük "i" ile aranınca da bulunur.
    fireEvent.change(screen.getByLabelText('Ekipler içinde ara'), { target: { value: 'ekip-b' } });
    await waitFor(() => { expect(satirlar()).toEqual(['ekip:31']); });
    fireEvent.click(screen.getByRole('tab', { name: 'Kişiler' }));
    await satirBul('kisi:5');
    expect(adres()).toBe(ADRES);
  });

  it('yeni ekip istasyonsuz gidebilir; satır ekibin formunu açar', async () => {
    const cagrilar = await ekipAc();
    fireEvent.click(screen.getByRole('button', { name: 'Yeni ekip' }));
    const yeni = await screen.findByRole('dialog', { name: 'Yeni ekip' });
    fireEvent.change(within(yeni).getByLabelText(/Kod/), { target: { value: 'ekip-c' } });
    fireEvent.change(within(yeni).getByLabelText(/^Ad/), { target: { value: 'Gece Ekibi' } });
    fireEvent.click(within(yeni).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(POSTLAR(cagrilar)).toHaveLength(1); });
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/ekipler', govde: { kod: 'ekip-c', ad: 'Gece Ekibi', aktif: true, istasyonId: null } });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    fireEvent.click(satir('ekip:30')!);
    expect(await screen.findByRole('dialog', { name: 'Ekip düzenle' })).toBeTruthy();
  });

  // Tek tanım: aynı veride Vardiya sayfası (Vardiya.test.tsx) da aynı sayıyı gösterir.
  it('vardiya kadrosu: vardiyası seçilmeyen kişi iş merkezinin her açık vardiyasında, toplamda bir kez sayılır; satır adları açar', async () => {
    const takvim = { ...TAKVIM, kadro: [
      { isMerkeziId: 1, vardiyaId: null, kisiIdleri: [8, 9] }, { isMerkeziId: 1, vardiyaId: 1, kisiIdleri: [5, 8, 9] }, { isMerkeziId: 1, vardiyaId: 3, kisiIdleri: [8, 9] },
    ] } satisfies TakvimCevabi;
    await ac(OKUYUCU, { '/vardiya-takvimi': takvim, '/istasyon-kisileri': { kisiler: [ISTASYON_KISILERI.kisiler[0]!, kisi(8, 'Deneme Bir'), kisi(9, 'Deneme İki')] } satisfies IstasyonKisileriCevabi }, '?sekme=kadro');
    await satirBul('merkez:1');
    expect(['v1', 'v3', 'toplam'].map((s) => hucre('merkez:1', s).textContent)).toEqual(['3', '2', '3']);
    expect(satir('merkez:1')!.querySelector('td[data-sutun="v2"]')).toBeNull();
    fireEvent.click(within(satir('merkez:1')!).getByRole('button'));
    expect(await screen.findByText('Deneme Bir, Deneme İki')).toBeTruthy();
    cleanup();
    await ac(OKUYUCU, {}, '?sekme=kadro');
    expect(await screen.findByText(/Vardiya bilgisi alınamadı/)).toBeTruthy();
  });

  it('CSV görünen kişileri bütün yetkinlikleriyle yazar', async () => {
    await ac(OKUYUCU);
    await satirBul('kisi:5');
    const oku = csvYakala();
    fireEvent.click(menu('CSV dışa aktar')!);
    const [baslik, ilk] = await oku();
    expect(baslik).toContain('"Yetkin (düzey)"');
    expect(ilk).toContain('"Deneme Usta";"";"Gündüz";"T-01 %40"');
  });
});
