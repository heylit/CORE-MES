import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Islem } from '#paylasilan/islemler.ts';
import type { GidecekCevabi, Malzeme360Cevabi } from '#paylasilan/sozlesme/malzeme-izi.ts';
import { ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { OKUYAN, json, sunucuKur, yeniEkranAc, type Yanit } from '../test-ortak.tsx';

// Malzeme 360'ın (kart 1296, 5314) içeriği malzeme kartındadır (5369): gelecek, gidecek, toplamın hâli ve partiler Stok ve ihtiyaç
// sekmesinde; son alış başlıkta, öteki alış fiyatları künyenin Fiyat bölümünde.
const V360: Malzeme360Cevabi = {
  kart: { id: 9, kimlik: 'hm/9', kod: 'HM-000009', ad: 'Deneme çubuk', tur: 'hammadde', birim: 'kg', onayDurumu: 'aktif' },
  stok: { toplam: '880', serbest: '820', gruplar: [{ grup: 'kullanilabilir', miktar: '820' }, { grup: 'kalite', miktar: '60' }] },
  gelecek: [{ siparisNo: 'SA-000412', tarih: '2026-11-04', miktar: '700', birim: 'kg' }, { siparisNo: 'SA-000418', tarih: null, miktar: '500', birim: 'kg' }],
  partiler: [
    { partiId: 1, lotNo: 'LT-000001', tedarikciPartiNo: 'TP-1', kayitZamani: '2026-10-28T11:20:00.000Z', acikNcr: true },
    { partiId: 2, lotNo: 'LT-000002', tedarikciPartiNo: null, kayitZamani: '2026-10-20T08:00:00.000Z', acikNcr: false },
  ],
  tedarikciGorunur: false,
  paraGorunur: true,
  para: {
    ortalamaAlis: { tryBirimFiyat: '41.5', teslimSayisi: 3 },
    sonAlis: { birimFiyat: '1.2', paraBirimi: 'EUR', tryBirimFiyat: '43.2', zaman: '2026-10-28T11:20:00.000Z' },
    kg: null,
  },
};
const GIDECEK: GidecekCevabi = {
  ihtiyacDurumu: 'okundu', hesapsizIs: 0,
  ihtiyac: { verilecek: '1360', serbest: '820', siparis: '420', fasonda: '0', eksik: '120', kritikPayi: '0', eksikTarihi: '2027-01-14' },
  satirlar: [
    { emirId: 71, emirNo: 'UE-ORN-71', gun: '2027-01-04', verilecek: '400', ayrilan: '400', urunler: [] },
    { emirId: 75, emirNo: 'UE-ORN-75', gun: '2027-01-14', verilecek: '480', ayrilan: null, urunler: ['YM-ORN-33'] },
    { emirId: 78, emirNo: 'UE-ORN-78', gun: null, verilecek: '480', ayrilan: null, urunler: [] },
  ],
};
const STOK = {
  satir: { malzemeId: 9, birim: 'kg', toplam: '880', serbest: '820', statude: '0', rezerve: '0', kritikSeviye: null, durum: 'tanimsiz', varsayilanKonum: null },
  bakiyeler: [], rezerveler: [{ statuId: null, uretimEmriId: 71, emirNo: 'UE-ORN-71', miktar: '400' }], statuKirilimi: [], tanimliStatuler: [], bekleyenler: [],
  ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null }, sonHareketler: [],
};

function kur(v: Malzeme360Cevabi = V360, islemler: Islem[] = [], gidecek: GidecekCevabi | number = GIDECEK, tur = 'hammadde', izi: Yanit = () => json(200, v)) {
  const k = ornekKayit('hm/9', 'HM-000009', 'Deneme çubuk', tur) as { com: object };
  return sunucuKur({ ...OKUYAN, id: 61, islemler: [...OKUYAN.islemler, 'sayfa.malzeme-izi', ...islemler] }, {
    'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, toplam: 1, satirlar: [{ kimlik: 'hm/9', no: 9, surum: 1, kayit: { ...k, com: { ...k.com, birim: 'kg' } } }] }),
    'GET /malzeme-izi/malzemeler/9': izi,
    'GET /malzeme-izi/malzemeler/9/gidecek': () => (typeof gidecek === 'number' ? json(gidecek, { kod: 'SUNUCU', mesaj: 'Beklenmeyen hata' }) : json(200, gidecek)),
    'GET /stok/malzemeler/9': () => json(200, STOK),
    'GET /satin-alma-kg-fiyatlari/malzemeler': () => json(200, { malzemeler: [] }),
  });
}
const KART = '/malzemeler/kart/hm%2F9';
const ac = <T,>(istekler: T): T => { yeniEkranAc(KART); return istekler; };
const stokAc = () => { yeniEkranAc(`${KART}?sekme=stok`); };

beforeEach(() => { window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Stok ve ihtiyaç sekmesi (1296, 5369)', () => {
  it('toplamın hâli ve siparişte gelen toplam; tarihsiz sipariş söylenir; açık NCR partisi işaretli', async () => {
    kur();
    stokAc();
    const hal = await screen.findByRole('list', { name: 'Toplamın hâli' });
    expect(within(hal).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Depoda 820 kg', 'Kalite bekleyen / red 60 kg']);
    expect(screen.getByText('Toplam 1.200 kg')).toBeTruthy();
    expect(screen.getByText('tarih yok')).toBeTruthy();
    expect(within(screen.getByText('LT-000001').closest('tr')!).getByText('Açık NCR')).toBeTruthy();
    // Stok okuması olmayan kişi toplamı 360 okumasından görür; bakiye ve hareket bölümleri yoktur.
    expect(within(screen.getByRole('heading', { name: 'Lotlar ve yerleri' }).closest<HTMLElement>('.tc-kart')!).getByText('880 kg')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Lotlar ve yerleri' })).toBeNull();
  });

  it('stok okuyan kişi de toplamın hâlini görür; lotlar bir kez çizilir', async () => {
    kur(V360, ['sayfa.stok']);
    stokAc();
    const hal = await screen.findByRole('list', { name: 'Toplamın hâli' });
    expect(within(hal).getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Depoda 820 kg', 'Kalite bekleyen / red 60 kg']);
    expect(screen.getAllByRole('heading', { name: 'Lotlar ve yerleri' })).toHaveLength(1);
    expect(screen.getByText('Bakiye satırı yok.')).toBeTruthy();
    // Kapalı duran lotların açık NCR'si başlığında sayıyla görünür.
    expect(screen.getByText(/^Stokta kalmayan lotlar/).textContent).toBe('Stokta kalmayan lotlar (2) 1 açık NCR');
  });

  it('termini bugün olan sipariş gecikmiş yazılmaz, dünkü yazılır', async () => {
    const gun = (once: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(Date.now() - once * 86_400_000);
    kur({ ...V360, gelecek: [{ siparisNo: 'SA-DUN', tarih: gun(1), miktar: '7', birim: 'kg' }, { siparisNo: 'SA-BUGUN', tarih: gun(0), miktar: '5', birim: 'kg' }] });
    stokAc();
    const satir = (no: string) => within(screen.getByRole('table', { name: 'Gelecek' })).getByText(no).closest('tr')!.textContent;
    await screen.findByRole('table', { name: 'Gelecek' });
    expect([satir('SA-DUN')?.includes('gecikti'), satir('SA-BUGUN')?.includes('gecikti')]).toEqual([true, false]);
  });

  it('4927: lot Stok\'taki izine gider; stok sayfasını açamayana düz yazıdır', async () => {
    kur(V360, ['sayfa.stok']);
    stokAc();
    expect((await screen.findByRole('link', { name: 'LT-000002' })).getAttribute('href')).toBe('/stok/malzemeler/9?bolum=partiler&iz=2');
    cleanup();
    kur();
    stokAc();
    expect(await screen.findByText('LT-000002')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'LT-000002' })).toBeNull();
    expect(document.querySelector('a[href^="/stok"]')).toBeNull();
  });

  it('farklı birimdeki sipariş satırları toplanmaz: her birim ayrı, kartın birimi önce', async () => {
    kur({ ...V360, gelecek: [
      { siparisNo: 'SA-000501', tarih: '2026-11-04', miktar: '3', birim: 'boy' }, { siparisNo: 'SA-000502', tarih: null, miktar: '0.1', birim: 'kg' },
      { siparisNo: 'SA-000503', tarih: null, miktar: '0.2', birim: 'kg' }, { siparisNo: 'SA-000504', tarih: null, miktar: '2', birim: 'boy' },
    ] });
    stokAc();
    expect(await screen.findByText('Toplam 0,3 kg, 5 boy')).toBeTruthy();
  });

  it('hurda varsa toplamın hâli bunu söyler; aynı içerikli iki sipariş ayrı satırdır', async () => {
    const satir = { siparisNo: 'SA-000600', tarih: null, miktar: '5', birim: 'kg' };
    kur({ ...V360, stok: { toplam: '900', serbest: '820', gruplar: [{ grup: 'kullanilabilir', miktar: '820' }, { grup: 'hurda', miktar: '80' }] }, gelecek: [satir, satir] });
    stokAc();
    expect(await screen.findByText('Toplamın hâli (hurda dahil)')).toBeTruthy();
    expect(within(screen.getByRole('table', { name: 'Gelecek' })).getAllByText('SA-000600')).toHaveLength(2);
    cleanup();
    kur();
    stokAc();
    expect(await screen.findByText('Toplamın hâli')).toBeTruthy();
    expect(screen.queryByText(/hurda dahil/)).toBeNull();
  });

  it('bakiyesi, siparişi ve partisi olmayan kart bunu tek satırda söyler, boş tablo açmaz', async () => {
    kur({ ...V360, stok: null, gelecek: [], partiler: [] }, [], { ihtiyacDurumu: 'okundu', hesapsizIs: 0, ihtiyac: null, satirlar: [] });
    stokAc();
    expect(await screen.findByText('Stokta yok. Gelecek sipariş yok. Bu malzemeyi bekleyen açık iş yok.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText(/^Toplam /)).toBeNull();
    cleanup();
    // Hesaba girmeyen iş varken "bekleyen iş yok" denmez.
    kur({ ...V360, stok: null, gelecek: [], partiler: [] }, [], { ihtiyacDurumu: 'okundu', hesapsizIs: 2, ihtiyac: null, satirlar: [] });
    stokAc();
    expect(await screen.findByText('Stokta yok. Gelecek sipariş yok.')).toBeTruthy();
    expect(await screen.findByText(/Malzemesi tanımsız 2 açık iş hesapta yok/)).toBeTruthy();
  });

  it('tedarikçi sütunu yalnız sunucu görünür derse çıkar', async () => {
    kur({ ...V360, tedarikciGorunur: true, gelecek: [{ siparisNo: 'SA-1', tarih: null, miktar: '7', birim: 'kg', tedarikciAdi: 'ORN Çelik' }, { siparisNo: 'SA-2', tarih: null, miktar: '5', birim: 'kg', tedarikciAdi: null }] });
    stokAc();
    const tablo = await screen.findByRole('table', { name: 'Gelecek' });
    expect(within(tablo).getByText('Tedarikçi')).toBeTruthy();
    expect(within(within(tablo).getByText('SA-1').closest('tr')!).getByText('ORN Çelik')).toBeTruthy();
    expect(within(within(tablo).getByText('SA-2').closest('tr')!).getByText('—')).toBeTruthy();
    cleanup();
    kur();
    stokAc();
    expect(within(await screen.findByRole('table', { name: 'Gelecek' })).queryByText(/tedarikçi/i)).toBeNull();
  });

  describe('Gidecek (5314)', () => {
    const hucreler = async (no: string) => within((await screen.findByRole('table', { name: 'Malzemenin gideceği işler' })).querySelector<HTMLElement>('tbody')!)
      .getAllByRole('row').map((r) => within(r).getAllByRole('cell').map((h) => h.textContent)).find((h) => h[0]?.startsWith(no));

    it('iş, gereken gün, verilecek, ayrılan ve toplam eksik; planda günü olmayan "Planda değil"', async () => {
      kur(V360, ['sayfa.uretim-emirleri']);
      stokAc();
      expect(await hucreler('UE-ORN-71')).toEqual(['UE-ORN-71', '04.01.2027', '400 kg', '400 kg']);
      expect(await hucreler('UE-ORN-75')).toEqual(['UE-ORN-75YM-ORN-33 için', '14.01.2027', '480 kg', '—']);
      expect(await hucreler('UE-ORN-78')).toEqual(['UE-ORN-78', 'Planda değil', '480 kg', '—']);
      expect(screen.getByRole('link', { name: 'UE-ORN-71' }).getAttribute('href')).toBe('/uretim-emirleri/71');
      expect(screen.getByText('Eksik 120 kg')).toBeTruthy();
      expect(screen.getByText('Bütün açık işlere 1.360 kg verilecek. Serbest 820 kg, siparişte 420 kg. Malzeme 14.01.2027 gününde yetmiyor.')).toBeTruthy();
    });

    it('yalnız sekme açılınca okunur; Özet\'teki "Yetecek mi" ve ayrılan sayısı bu bölüme iner', async () => {
      const istekler = kur(V360, ['sayfa.stok']);
      yeniEkranAc(KART);
      const bag = await screen.findByRole('link', { name: 'Yetecek mi' });
      expect(bag.getAttribute('href')).toBe(`${KART}?sekme=stok#ayrilan`);
      expect(istekler.some((i) => i.yol.endsWith('/gidecek'))).toBe(false);
      fireEvent.click(bag);
      const tablo = await screen.findByRole('table', { name: 'Malzemenin gideceği işler' });
      expect(document.getElementById('ayrilan')?.contains(tablo)).toBe(true);
      expect(istekler.filter((i) => i.yol.endsWith('/gidecek'))).toHaveLength(1);
      // Ayrılan aynı tabloda sütundur; ikinci tablo çizilmez.
      expect(screen.queryByRole('heading', { name: 'İşlere ayrılan' })).toBeNull();
    });

    it('kritik seviye payı, fasondaki ve hesaba girmeyen iş yazılır; eksik bilinmiyorsa sıfır yazılmaz', async () => {
      kur(V360, [], { ...GIDECEK, hesapsizIs: 2, ihtiyac: { ...GIDECEK.ihtiyac!, fasonda: '30', kritikPayi: '120', eksikTarihi: null } });
      stokAc();
      expect(await screen.findByText('Bütün açık işlere 1.360 kg verilecek. Serbest 820 kg, siparişte 420 kg, fasonda 30 kg. Eksiğin 120 kg kadarı kritik seviye için. Malzemesi tanımsız 2 açık iş hesapta yok.')).toBeTruthy();
      cleanup();
      kur(V360, [], { ...GIDECEK, ihtiyac: { ...GIDECEK.ihtiyac!, serbest: null, eksik: null, kritikPayi: null, eksikTarihi: null } });
      stokAc();
      expect(await screen.findByText('Bütün açık işlere 1.360 kg verilecek. Serbest stok bilinmiyor, siparişte 420 kg. Eksik hesaplanamadı.')).toBeTruthy();
      expect(screen.queryByText(/^Eksik (\d|yok)/)).toBeNull();
    });

    it('ihtiyacı olmayan malzeme, planlama yetkisi olmayan kişi ve okunamayan hesap ayrı söylenir', async () => {
      kur(V360, [], { ihtiyacDurumu: 'okundu', hesapsizIs: 0, ihtiyac: null, satirlar: [] });
      stokAc();
      expect(await screen.findByText('Bu malzemeyi bekleyen açık iş yok.')).toBeTruthy();
      cleanup();
      const ayrilan = [{ emirId: 71, emirNo: 'UE-ORN-71', gun: null, verilecek: null, ayrilan: '400', urunler: [] }];
      for (const [ihtiyacDurumu, metin] of [['yetki-yok', /Planlama yetkisiyle görünür/], ['okunamadi', /İhtiyaç okunamadı/]] as const) {
        kur(V360, [], { ihtiyacDurumu, hesapsizIs: null, ihtiyac: null, satirlar: ayrilan });
        stokAc();
        expect(await screen.findByText(metin)).toBeTruthy();
        // Emir sayfasını açamayana iş no düz yazıdır; ihtiyaç sütunları hiç yoktur.
        expect(await hucreler('UE-ORN-71')).toEqual(['UE-ORN-71', '400 kg']);
        expect(screen.queryByRole('link', { name: 'UE-ORN-71' })).toBeNull();
        expect(screen.queryByText(/^Eksik/)).toBeNull();
        cleanup();
      }
    });

    it('hesap hata verirse sekmenin geri kalanı açık kalır, yalnız bölüm yeniden dener', async () => {
      kur(V360, [], 500);
      stokAc();
      expect(await screen.findByText('Beklenmeyen hata')).toBeTruthy();
      expect(screen.getAllByRole('button', { name: /Yeniden/ })).toHaveLength(1);
      expect(screen.getByText('LT-000001')).toBeTruthy();
    });

    it('okla geçilen kartta önceki kartın Gidecek işleri görünmez', async () => {
      const kartSatiri = (kimlik: string, no: number, kod: string) => ({ kimlik, no, surum: 1, kayit: ornekKayit(kimlik, kod, `Deneme ${kod}`, 'hammadde') });
      const is = (emirNo: string) => () => json(200, { ...GIDECEK, satirlar: [{ ...GIDECEK.satirlar[0]!, emirNo }] });
      sunucuKur({ ...OKUYAN, id: 63, islemler: [...OKUYAN.islemler, 'sayfa.malzeme-izi'] }, {
        'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, toplam: 2, satirlar: [kartSatiri('k1', 1, 'HM-ORN-1'), kartSatiri('k2', 2, 'HM-ORN-2')] }),
        'GET /malzeme-izi/malzemeler/1': () => json(200, V360), 'GET /malzeme-izi/malzemeler/2': () => json(200, V360),
        'GET /malzeme-izi/malzemeler/1/gidecek': is('UE-ORN-1'), 'GET /malzeme-izi/malzemeler/2/gidecek': is('UE-ORN-2'),
      });
      yeniEkranAc('/malzemeler');
      fireEvent.click(await screen.findByText('HM-ORN-1'));
      fireEvent.click(await screen.findByRole('tab', { name: 'Stok ve ihtiyaç' }));
      expect(await screen.findByText('UE-ORN-1')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: screen.queryByText('1 / 2') ? 'Sonraki kart' : 'Önceki kart' }));
      await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/kart/k2'); });
      expect(screen.queryByText('UE-ORN-1')).toBeNull();
      expect(await screen.findByText('UE-ORN-2')).toBeTruthy();
      expect(screen.queryByText('UE-ORN-1')).toBeNull();
    });

    it('360 yetkisi olmayan stok okuru ayrılan işleri görür, Gidecek isteği atılmaz', async () => {
      const istekler = sunucuKur({ ...OKUYAN, id: 62, islemler: [...OKUYAN.islemler, 'sayfa.stok'] }, {
        'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, toplam: 1, satirlar: [{ kimlik: 'hm/9', no: 9, surum: 1, kayit: ornekKayit('hm/9', 'HM-000009', 'Deneme çubuk', 'hammadde') }] }),
        'GET /stok/malzemeler/9': () => json(200, STOK),
      });
      stokAc();
      expect(within(await screen.findByRole('table', { name: 'İşlere ayrılan' })).getByText('UE-ORN-71')).toBeTruthy();
      expect(istekler.some((i) => i.yol.startsWith('/malzeme-izi'))).toBe(false);
      for (const ad of ['Gidecek', 'Gelecek']) expect(screen.queryByRole('heading', { name: ad })).toBeNull();
    });
  });
});

describe('Alış fiyatları (1296, 5369)', () => {
  const satirlar = async () => [...(await screen.findByRole('region', { name: 'Fiyat' })).querySelectorAll('dl > div')]
    .map((x) => [x.querySelector('dt')?.textContent, x.querySelector('dd')?.childNodes[0]?.textContent, x.querySelector('small')?.textContent.trim() ?? null]);
  const ustteSonAlis = () => screen.queryByText('Son alış')?.closest('.tc-ms-durum div')?.textContent ?? null;

  it('son alış başlıktaki sayıdır ve künyede yinelenmez; ortalama künyededir; alım yoksa tek satır, sıfır yazılmaz', async () => {
    kur(V360, ['finans.oku', 'finans.maliyet-oku']);
    yeniEkranAc(KART);
    expect(await satirlar()).toEqual([['Ortalama alış', '41,50 TL/kg', '3 teslimden']]);
    expect(ustteSonAlis()).toMatch(/^Son alış1,20 EUR.*43,20 TL\/kg/);
    cleanup();
    kur({ ...V360, para: { ortalamaAlis: { tryBirimFiyat: null, teslimSayisi: 0 }, sonAlis: null, kg: null } }, ['finans.oku', 'finans.maliyet-oku']);
    yeniEkranAc(KART);
    expect(await satirlar()).toEqual([['Alış', 'Kayıt yok', null]]);
    expect(ustteSonAlis()).toBeNull();
  });

  it('kart fiyatını göremeyende kilitli yazar; 360\'ın kg fiyatı yalnız o zaman künyeye girer', async () => {
    const kg = { kgFiyati: '2.5', paraBirimi: 'EUR', tryBirimFiyati: '90', gecerlilik: '2026-10-01' } as NonNullable<NonNullable<Malzeme360Cevabi['para']>['kg']>;
    const v = { ...V360, para: { ...V360.para!, kg } };
    kur(v, ['finans.oku']);
    yeniEkranAc(KART);
    await waitFor(async () => { expect((await satirlar()).map((s) => s[0])).toEqual(['Birim fiyat', 'Ortalama alış', 'kg fiyatı']); });
    expect(await satirlar()).toContainEqual(['kg fiyatı', '2,50 EUR/kg', '01.10.2026, birim başına 90,00 TL/kg']);
    expect(screen.getByRole('region', { name: 'Fiyat' }).querySelector('.tc-kilitli')).toBeTruthy();
    cleanup();
    // Yetkisi olan kişide fiyat okunana kadar kilit görünmez.
    kur({ ...V360, paraGorunur: false, para: null }, ['finans.maliyet-oku']);
    yeniEkranAc(KART);
    await screen.findByRole('group', { name: 'Künye' });
    expect(screen.queryByText('Birim fiyat')).toBeNull();
  });

  it('finans yetkisi olmayanda hiç çizilmez; sunucu fiyat vermediyse de', async () => {
    kur();
    yeniEkranAc(KART);
    await screen.findByRole('region', { name: 'Ne zaman geliyor' });
    expect(screen.queryByText(/^(Son alış|Ortalama alış|Alış)$/)).toBeNull();
    cleanup();
    kur({ ...V360, paraGorunur: false, para: null }, ['finans.oku']);
    yeniEkranAc(KART);
    await screen.findByRole('region', { name: 'Ne zaman geliyor' });
    expect(screen.queryByText(/^(Son alış|Ortalama alış|Alış)$/)).toBeNull();
  });

  it('alış kaydını göremeyene ve okuma sürerken "Kayıt yok" yazılmaz', async () => {
    const alimsiz = { ...V360, para: { ortalamaAlis: { tryBirimFiyat: null, teslimSayisi: 0 }, sonAlis: null, kg: null } };
    // Kartın kg fiyatı okunmuş ve boş olsa da alış için söz söylenmez.
    const kgOkundu = async (l: { yol: string }[]) => {
      await waitFor(() => { expect(l.some((i) => i.yol.startsWith('/satin-alma-kg-fiyatlari'))).toBe(true); });
      await new Promise((r) => { setTimeout(r, 50); });
      await screen.findByRole('group', { name: 'Künye' });
    };
    await kgOkundu(ac(kur(alimsiz, ['satin-alma.fiyat-oku'])));
    expect(screen.queryByText('Kayıt yok')).toBeNull();
    cleanup();
    let cevapla: (r: Response) => void = () => undefined;
    await kgOkundu(ac(kur(alimsiz, ['finans.oku', 'satin-alma.fiyat-oku'], GIDECEK, 'hammadde', () => new Promise<Response>((r) => { cevapla = r; }) as unknown as Response)));
    expect(screen.queryByText('Kayıt yok')).toBeNull();
    cevapla(json(200, alimsiz));
    expect(await screen.findByText('Kayıt yok')).toBeTruthy();
  });

  it('alış okuması düşerse künye bunu söyler; Yenile yeniden okur', async () => {
    let dustu = true;
    kur(V360, ['finans.oku', 'satin-alma.fiyat-oku'], GIDECEK, 'hammadde', () => (dustu ? json(500, { kod: 'SUNUCU', mesaj: 'Beklenmeyen hata' }) : json(200, V360)));
    yeniEkranAc(KART);
    await waitFor(async () => { expect(await satirlar()).toEqual([['Alış', 'Okunamadı ', null]]); });
    dustu = false;
    fireEvent.click(within(screen.getByRole('region', { name: 'Fiyat' })).getByRole('button', { name: 'Yenile' }));
    await waitFor(async () => { expect(await satirlar()).toEqual([['Ortalama alış', '41,50 TL/kg', '3 teslimden']]); });
  });

  it('mamulde de görünür', async () => {
    kur(V360, ['finans.oku'], GIDECEK, 'mamul');
    yeniEkranAc(KART);
    await waitFor(async () => { expect((await satirlar()).map((s) => s[0])).toContain('Ortalama alış'); });
  });
});
