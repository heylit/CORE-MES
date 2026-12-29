import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { YetkinliklerCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { Istasyonlar } from './Istasyonlar.tsx';
import {
  adres, bitti, cip, csvYakala, goster, hucre, hucreAc, hucreDugmesi, hucreYaz, ISTASYONLAR, IS_MERKEZLERI, menu, OKUYUCU, POSTLAR, reddet, satirBul, satirlar, sec,
  seciciSec, sunucuKur, YETKINLIKLER, YONETICI, type Cagri,
} from './test-ortak.tsx';

// Excel dosyasını okuyan pencerenin kendi testi ortaktadır; burada yalnız bölümün yazma işlevi çağrılır.
vi.mock('../../ortak/excel/ExcelPenceresi.tsx', () => ({
  ExcelPenceresi: ({ yaz }: { yaz: (satirlar: [], kimlik: string) => Promise<unknown> }) => <button type="button" onClick={() => { void yaz([], 'k'); }}>Dosyayı yaz</button>,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Kayit = YetkinliklerCevabi['yetkinlikler'][number];
const TOPLU = '/kisi-yetkinlikleri/toplu';
const [USTA] = YETKINLIKLER.yetkinlikler;
const AYRINTI = USTA!.ayrintilar[0]!;
const ile = (a: Partial<Kayit['ayrintilar'][number]>, d: Partial<Kayit> = {}) => ({ '/kisi-yetkinlikleri': { yetkinlikler: [{ ...USTA!, ayrintilar: [{ ...AYRINTI, ...a }], ...d }] } });
const TABLO = { '': 'İstasyon yetkinliği', '?sekme=makine': 'Makine yetkinliği', '?sekme=liste': 'Yetkinlik listesi' };
const ac = async (sorgu: keyof typeof TABLO = '', veri: Record<string, unknown> = {}, kullanici = YONETICI): Promise<Cagri[]> => {
  const cagrilar = sunucuKur(kullanici, veri);
  goster(<Istasyonlar />, `/istasyonlar/yetkinlik${sorgu}`);
  await screen.findByRole('table', { name: TABLO[sorgu] });
  return cagrilar;
};
const duzenle = () => { fireEvent.click(screen.getByRole('button', { name: 'Düzenle' })); };
const geriAl = () => screen.queryByRole('button', { name: 'Geri al' });
const kacPost = async (c: Cagri[], n: number) => { await waitFor(() => { expect(POSTLAR(c)).toHaveLength(n); }); };
// Seçili kişilere toplu işlem: hedef seçilir, soru okunur, onaylanır.
const topluSor = async (eylem: 'Yetkinlik ver' | 'Yetkinliği kaldır', etiket: string, hedef: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name: eylem }));
  const pencere = await screen.findByRole('dialog');
  await seciciSec(etiket, hedef, pencere);
  fireEvent.click(within(pencere).getByRole('button', { name: 'Devam' }));
};
const T01 = 'Torna Bir T-01';
const M02 = 'Arızalı Tezgah M-02';
// Başlıkta kod adın altında kendi satırındadır.
const T01_BASLIK = 'Torna Bir\nT-01';

describe('kişi × istasyon', () => {
  it('okuyan çapraz tabloyu görür: aktif istasyonlar sütundur, hücrede düzey ve hâli yazar; yazma yolu yoktur', async () => {
    const cagrilar = await ac('', ile({ duzey: 3, gozetimle: true }), OKUYUCU);
    await satirBul('kisi:5');
    const baslik = screen.getByRole('columnheader', { name: new RegExp('Torna Bir') });
    expect(baslik.textContent).toBe(T01_BASLIK);
    expect(baslik.getAttribute('title')).toBe('T-01 Torna Bir, TORNA Torna Hattı: 1 yetkin kişi');
    expect(screen.queryByRole('columnheader', { name: /K-01/ })).toBeNull();
    expect([hucre('kisi:5', 'i10').textContent, within(hucre('kisi:5', 'i10')).getByTitle('Düzey 3, gözetimle çalışır').textContent]).toEqual(['3 göz.', '3 göz.']);
    expect(hucre('kisi:7', 'i10').textContent).toContain('—');
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /^Seç/ })).toBeNull();
    expect(menu('Excel ile toplu giriş')).toBeNull();
    expect(POSTLAR(cagrilar)).toEqual([]);
  });

  it('süresi dolan yetkinlik geçerli görünmez: hücrede, başlık sayısında, süzgeçte ve düzenlerken; karar sunucunundur', async () => {
    await ac('', ile({ duzey: 4, gecerlilikBitis: '2099-01-31', gecerli: false }));
    await satirBul('kisi:5');
    expect(hucre('kisi:5', 'i10').textContent).toBe('4 doldu');
    expect(screen.getByRole('columnheader', { name: /Torna Bir/ }).getAttribute('title')).toContain('0 yetkin kişi, 1 süresi doldu');
    fireEvent.click(cip(/Süresi dolan 1/)!);
    expect(satirlar()).toEqual(['kisi:5']);
    expect(adres()).toBe('/istasyonlar/yetkinlik?suzgec=dolan');
    duzenle();
    expect(within(hucre('kisi:5', 'i10')).getByTitle('Düzey 4; süresi doldu, iş başlatmaz').textContent).toBe('doldu');
    fireEvent.click(cip(/Yetkinliği yok 1/)!);
    await satirBul('kisi:7');
    expect(hucreDugmesi(`Deneme Yeni ${T01}`).textContent).toContain('—');
  });

  it('IS-5: var olan yetkinliğin düzeyi okunan sürümle, bitişi ve dayanağı koruyarak yazılır; aynı değer gitmez', async () => {
    const cagrilar = await ac('', ile({ gecerlilikBitis: '2027-12-31', dayanak: 'ORN eğitim', surum: 6 }));
    await satirBul('kisi:5');
    duzenle();
    const liste = hucreAc(`Deneme Usta ${T01}`) as unknown as HTMLSelectElement;
    expect([...liste.options].map((o) => o.textContent)).toEqual(['—', 'Yok', 'Var', '1', '2', '3', '4', '5']);
    fireEvent.blur(liste);
    hucreYaz(`Deneme Usta ${T01}`, 'Var');
    expect(POSTLAR(cagrilar)).toEqual([]);
    hucreYaz(`Deneme Usta ${T01}`, '3');
    await kacPost(cagrilar, 1);
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/istasyonlar/10/ayrinti', govde: { gecerlilikBitis: '2027-12-31', dayanak: 'ORN eğitim', duzey: 3, surum: 6 } });
  });

  it('yetkinliği olmayana düzey tek istekle verilir; ret hücrede, düzenleme kapanınca adıyla yazar', async () => {
    const cagrilar = await ac();
    reddet(TOPLU, { kod: 'CAKISMA', mesaj: 'Yetkinlik değişmedi.' }, 409, 1);
    await satirBul('kisi:7');
    duzenle();
    hucreYaz(`Deneme Yeni ${T01}`, '4');
    await waitFor(() => { expect(hucre('kisi:7', 'i10').textContent).toContain('Yetkinlik değişmedi.'); });
    expect(POSTLAR(cagrilar)).toEqual([{ yontem: 'POST', yol: TOPLU, govde: { degisiklikler: [{ kisiId: 7, istasyonId: 10, yetkin: true, duzey: 4 }] } }]);
    bitti();
    expect(screen.getByText('Deneme Yeni: Yetkinlik değişmedi.')).toBeTruthy();
  });

  it('T22: hücrede "Yok" yetkinliği kaldırır ve "Geri al" bitişi, dayanağı, düzeyi ve makineleri geri verir', async () => {
    const cagrilar = await ac('', ile({ duzey: 4, gecerlilikBitis: '2027-12-31', dayanak: 'ORN eğitim' }, { makineIdleri: [21] }));
    await satirBul('kisi:5');
    duzenle();
    hucreYaz(`Deneme Usta ${T01}`, 'Yok');
    expect(await screen.findByText('Deneme Usta: T-01 yetkinliği kaldırıldı.')).toBeTruthy();
    expect(POSTLAR(cagrilar)[0]?.govde).toEqual({ degisiklikler: [{ kisiId: 5, istasyonId: 10, yetkin: false }] });
    fireEvent.click(geriAl()!);
    await kacPost(cagrilar, 2);
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: TOPLU, govde: {
      degisiklikler: [{ kisiId: 5, istasyonId: 10, yetkin: true, gecerlilikBitis: '2027-12-31', dayanak: 'ORN eğitim', duzey: 4 }], makineler: [{ kisiId: 5, makineId: 21, yetkin: true }],
    } });
    expect(await screen.findByText('Geri alındı.')).toBeTruthy();
    expect(geriAl()).toBeNull();
  });

  it('4964: seçilenlere toplu yetkinlik onaydan sonra gider; vazgeçilen yazılmaz, zaten yetkin olan istekte yoktur, "Geri al" yalnız verileni kaldırır', async () => {
    const cagrilar = await ac();
    await sec('kisi:5');
    await sec('kisi:7');
    await topluSor('Yetkinlik ver', 'İstasyon', /T-01/);
    const soru = await screen.findByRole('dialog', { name: 'T-01 Torna Bir: 1 kişiye yetkinlik verilsin mi?' });
    expect(within(soru).getByText('Deneme Yeni')).toBeTruthy();
    fireEvent.click(within(soru).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(POSTLAR(cagrilar)).toEqual([]);

    await topluSor('Yetkinlik ver', 'İstasyon', /T-01/);
    fireEvent.click(within(await screen.findByRole('dialog', { name: /1 kişiye/ })).getByRole('button', { name: 'Yetkinlik ver' }));
    expect(await screen.findByText('T-01 Torna Bir: 1 kişiye yetkinlik verildi.')).toBeTruthy();
    expect(POSTLAR(cagrilar)).toEqual([{ yontem: 'POST', yol: TOPLU, govde: { degisiklikler: [{ kisiId: 7, istasyonId: 10, yetkin: true }] } }]);
    fireEvent.click(geriAl()!);
    await kacPost(cagrilar, 2);
    expect(POSTLAR(cagrilar)[1]?.govde).toEqual({ degisiklikler: [{ kisiId: 7, istasyonId: 10, yetkin: false }], makineler: [] });
  });

  it('E7: süzgeçte görünmeyen seçili kişi toplu istekte yoktur; değişecek kayıt yoksa istek gitmez', async () => {
    const cagrilar = await ac();
    await sec('kisi:5');
    await sec('kisi:7');
    fireEvent.change(screen.getByLabelText('İstasyon yetkinliği içinde ara'), { target: { value: 'usta' } });
    await waitFor(() => { expect(satirlar()).toEqual(['kisi:5']); });
    await topluSor('Yetkinlik ver', 'İstasyon', /T-01/);
    expect(await screen.findByText('Seçilenlere verilecek yeni yetkinlik yok.')).toBeTruthy();
    expect(POSTLAR(cagrilar)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await topluSor('Yetkinliği kaldır', 'İstasyon', /Görünen bütün istasyonlar \(1\)/);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Deneme Usta: 1 istasyonda yetkinlik kaldırılsın mı?' })).getByRole('button', { name: 'Yetkinliği kaldır' }));
    await kacPost(cagrilar, 1);
    expect(POSTLAR(cagrilar)[0]?.govde).toEqual({ degisiklikler: [{ kisiId: 5, istasyonId: 10, yetkin: false }] });
  });

  it('toplu değişikliğin reddi soruda kalır ve hiçbir kaydın değişmediğini söyler; "Geri al" çıkmaz', async () => {
    await ac();
    reddet(TOPLU, { kod: 'YETKI_YOK', mesaj: 'Bu iş merkezinde çalışma yetkiniz yok.' }, 403);
    await sec('kisi:7');
    await topluSor('Yetkinlik ver', 'İstasyon', /T-01/);
    const soru = await screen.findByRole('dialog', { name: /1 kişiye/ });
    fireEvent.click(within(soru).getByRole('button', { name: 'Yetkinlik ver' }));
    expect((await within(soru).findByRole('alert')).textContent).toBe('Bu iş merkezinde çalışma yetkiniz yok. Hiçbir kayıt değişmedi.');
    expect(geriAl()).toBeNull();
  });

  it('T22: hücrede, Liste\'de ya da Excel ile sonradan yazılan değer "Geri al"ı kaldırır; yoksa arada yapılanı silerdi', async () => {
    const ver = async () => {
      await sec('kisi:7');
      await topluSor('Yetkinlik ver', 'İstasyon', /T-01/);
      fireEvent.click(within(await screen.findByRole('dialog', { name: /1 kişiye/ })).getByRole('button', { name: 'Yetkinlik ver' }));
      await waitFor(() => { expect(geriAl()).not.toBeNull(); });
    };
    const kalkti = async () => { await waitFor(() => { expect(geriAl()).toBeNull(); }); };

    await ac();
    await ver();
    duzenle();
    hucreYaz(`Deneme Usta ${T01}`, '4');
    await kalkti();
    cleanup();

    await ac();
    await ver();
    fireEvent.click(screen.getByRole('tab', { name: 'Liste' }));
    await satirBul('calisma:5-10');
    expect(geriAl()).not.toBeNull();
    duzenle();
    hucreYaz('Deneme Usta T-01 Dayanak', 'ORN belge');
    await kalkti();
    cleanup();

    await ac();
    await ver();
    fireEvent.click(menu('Excel ile toplu giriş')!);
    fireEvent.click(await screen.findByRole('button', { name: 'Dosyayı yaz' }));
    await kalkti();
  });

  it('iş merkezi seçimi yalnız o merkezin istasyonlarını sütun yapar; kişi listesi değişmez', async () => {
    const merkezler = { isMerkezleri: [...IS_MERKEZLERI.isMerkezleri, { id: 3, kod: 'KALITE', ad: 'Kalite', aciklama: null, aktif: true, surum: 1 }] };
    const istasyonlar = { istasyonlar: [ISTASYONLAR.istasyonlar[0]!, { ...ISTASYONLAR.istasyonlar[1]!, aktif: true, isMerkeziId: 3 }] };
    await ac('', { '/is-merkezleri?pasifler=true': merkezler, '/istasyonlar?pasifler=true': istasyonlar }, OKUYUCU);
    await satirBul('kisi:5');
    const sutunlar = () => screen.getAllByRole('columnheader').map((b) => b.textContent).filter((m) => m?.includes('\n'));
    expect(sutunlar()).toEqual([T01_BASLIK, 'Kalite Masası\nK-01']);
    fireEvent.change(screen.getByLabelText('İş merkezi'), { target: { value: '3' } });
    expect(sutunlar()).toEqual(['Kalite Masası\nK-01']);
    expect(satirlar()).toEqual(['kisi:5', 'kisi:7']);
    // Seçim öteki sekmede de geçerlidir: merkezde makine yoksa makine sütunu da yoktur.
    fireEvent.click(screen.getByRole('tab', { name: 'Kişi × makine' }));
    await screen.findByRole('table', { name: 'Makine yetkinliği' });
    expect(sutunlar()).toEqual([]);
  });

  it('CSV hücredeki hâli açık yazar', async () => {
    await ac('', ile({ duzey: 2, gozetimle: true, gecerli: false }), OKUYUCU);
    await satirBul('kisi:5');
    const oku = csvYakala();
    fireEvent.click(menu('CSV dışa aktar')!);
    const [baslik, ilk] = await oku();
    expect([baslik, ilk]).toEqual([expect.stringContaining(`"Kişi";"${T01_BASLIK}"`), expect.stringContaining('"Deneme Usta";"Düzey 2, gözetimle, süresi doldu"')]);
  });

  it('yetkinlikler okunamazsa boş tablo değil ileti gelir', async () => {
    sunucuKur(YONETICI);
    reddet('/kisi-yetkinlikleri', { kod: 'SUNUCU', mesaj: 'Hata' }, 500);
    goster(<Istasyonlar />, '/istasyonlar/yetkinlik');
    expect(await screen.findByText('Yetkinlikler alınamadı.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('kişi × makine (563 c)', () => {
  it('makine yetkinliği yalnız istasyonunda yetkin kişiye açılır; ötekinde nedeni yazar; istasyonsuz makine sütun değildir', async () => {
    const cagrilar = await ac('?sekme=makine', ile({}, { enCok: 2 }));
    await satirBul('kisi:5');
    expect(screen.queryByRole('columnheader', { name: /M-01/ })).toBeNull();
    expect([hucre('kisi:5', 'encok').textContent, hucre('kisi:7', 'encok').textContent]).toEqual(['2', 'Sınırsız']);
    duzenle();
    expect(screen.queryByRole('button', { name: new RegExp(`^Deneme Yeni ${M02}`) })).toBeNull();
    expect(within(hucre('kisi:7', 'm21')).getByTitle('Önce T-01 istasyonunda yetkinlik verilmeli').textContent).toBe('önce T-01');
    hucreYaz(`Deneme Usta ${M02}`, 'Var');
    await kacPost(cagrilar, 1);
    expect(POSTLAR(cagrilar)).toEqual([{ yontem: 'POST', yol: TOPLU, govde: { makineler: [{ kisiId: 5, makineId: 21, yetkin: true }] } }]);
  });

  it('toplu makine yetkinliğinde istasyonunda yetkin olmayan sessizce atlanmaz, soruda adıyla yazar', async () => {
    const cagrilar = await ac('?sekme=makine');
    await sec('kisi:5');
    await sec('kisi:7');
    await topluSor('Yetkinlik ver', 'Makine', /M-02/);
    const soru = await screen.findByRole('dialog', { name: 'M-02 Arızalı Tezgah: 1 kişiye makine yetkinliği verilsin mi?' });
    expect(within(soru).getByText('Makinenin istasyonunda yetkin olmadığı için atlanan: Deneme Yeni.')).toBeTruthy();
    fireEvent.click(within(soru).getByRole('button', { name: 'Yetkinlik ver' }));
    await kacPost(cagrilar, 1);
    expect(POSTLAR(cagrilar)[0]?.govde).toEqual({ makineler: [{ kisiId: 5, makineId: 21, yetkin: true }] });
  });
});

describe('liste', () => {
  const veri = ile({ duzey: 2, gozetimle: true, gecerlilikBitis: '2027-12-31', dayanak: 'ORN eğitim', surum: 6 }, {
    ayar: [{ makineId: 21, verenKisiId: 1, verilme: '2019-01-31T07:30:00Z', gecerlilikBitis: '2020-01-31', dayanak: null, gecerli: false, surum: 3 }],
  });

  it('her yetkinlik bir satır; bitiş gg.aa.yyyy, süresi dolan ve ayar ayrı süzülür', async () => {
    await ac('?sekme=liste', veri, OKUYUCU);
    await satirBul('calisma:5-10');
    const oku = (k: string) => ['tur', 'hedef', 'duzey', 'gozetim', 'bitis', 'dayanak', 'durum'].map((s) => hucre(k, s).textContent?.replace(/^—.*/, '—'));
    expect(oku('calisma:5-10')).toEqual(['Çalışma', 'T-01 Torna Bir', '2', 'Gözetimle', '31.12.2027', 'ORN eğitim', 'Geçerli']);
    expect(oku('ayar:5-21')).toEqual(['Ayar', 'M-02 Arızalı Tezgah', '—', '—', '31.01.2020', '—', 'Süresi doldu']);
    fireEvent.click(cip(/Süresi dolan 1/)!);
    expect(satirlar()).toEqual(['ayar:5-21']);
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
  });

  it('T24: bitiş gg.aa.yyyy yazılır; takvimde olmayan gün iletiyle reddedilir, istek gitmez; öteki alanlar ve sürüm korunur', async () => {
    const cagrilar = await ac('?sekme=liste', veri);
    await satirBul('calisma:5-10');
    duzenle();
    const bitis = 'Deneme Usta T-01 Geçerlilik bitişi (gg.aa.yyyy)';
    for (const yanlis of ['31.02.2027', '2027-12-31', '31.12']) {
      hucreYaz(bitis, yanlis);
      expect(hucre('calisma:5-10', 'bitis').textContent).toContain('Bitişi gg.aa.yyyy yazın');
    }
    expect(POSTLAR(cagrilar)).toEqual([]);
    hucreYaz(bitis, '1.3.2028');
    await kacPost(cagrilar, 1);
    expect(POSTLAR(cagrilar)[0]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/istasyonlar/10/ayrinti', govde: { gecerlilikBitis: '2028-03-01', dayanak: 'ORN eğitim', duzey: 2, surum: 6 } });
    // Ayar yetkinliğinin düzeyi yoktur.
    expect(screen.queryByRole('button', { name: /^Deneme Usta M-02 ayar Düzey/ })).toBeNull();
    hucreYaz('Deneme Usta M-02 ayar Geçerlilik bitişi (gg.aa.yyyy)', '');
    await kacPost(cagrilar, 2);
    expect(POSTLAR(cagrilar)[1]).toEqual({ yontem: 'POST', yol: '/kisi-yetkinlikleri/5/ayar/21/ayrinti', govde: { gecerlilikBitis: null, dayanak: null, surum: 3 } });
  });
});

describe('telefon', () => {
  const telefonAc = (sorgu: string, kullanici = YONETICI, veri: Record<string, unknown> = {}) => {
    vi.stubGlobal('matchMedia', (medya: string) => ({ matches: medya.includes('max-width'), media: medya, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
    sunucuKur(kullanici, veri);
    goster(<Istasyonlar />, `/istasyonlar/${sorgu}`);
  };

  it('kişi başına kısa kayıt gelir; süresi dolan ayrıca yazar', async () => {
    telefonAc('yetkinlik', OKUYUCU, ile({ duzey: 4, gecerli: false }));
    expect(await screen.findByText('0 istasyonda yetkin, 1 süresi doldu')).toBeTruthy();
    expect(screen.getByText(/"Ayrıntı" ile açılır/)).toBeTruthy();
  });

  it('düzenlerken yazılan her alan kartta çizilir: telefonda ulaşılamayan alan kalmaz', async () => {
    for (const [yol, k, alanlar] of [
      ['yetkinlik?sekme=liste', 'calisma:5-10', ['duzey', 'bitis', 'dayanak']], ['personel', 'kisi:5', ['encok']],
      ['', 'ist:10', ['sorumlu', 'verim', 'operator']],
    ] as const) {
      telefonAc(yol);
      await waitFor(() => { expect(menu('Hücrelerde düzenle')).not.toBeNull(); });
      fireEvent.click(menu('Hücrelerde düzenle')!);
      await satirBul(k);
      for (const a of alanlar) {
        expect(hucre(k, a).querySelector('button'), `${yol} ${a}`).not.toBeNull();
        expect(hucre(k, a).hasAttribute('data-kart-gizli'), `${yol} ${a}`).toBe(false);
      }
      cleanup();
    }
  });
});
