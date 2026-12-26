import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { EmirAkisiCevabi, EmirListesiCevabi } from '#paylasilan/sozlesme/akis.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { AkisEmirleri, EmirYolculugu } from './Akis.tsx';
import { adimParcalari, parcalar, sureMetni, yolculukDagilimi } from './gorunum.ts';
import { bilesimBasligi } from './Bilesim.tsx';

vi.mock('../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));

type Ozet = EmirListesiCevabi['satirlar'][number]['ozet'];
const BOS_DAGILIM = { hammadde: null, bekleme: null, hazirlik: null, isleme: null, duraklama: null, durus: null, fason: null, sevk: null };
const OLCULU: Ozet = {
  uctanUca: { dk: 4380, acik: false }, uretimAkis: { dk: 2880, acik: false }, akisVerimi: 0.25,
  dagilim: { ...BOS_DAGILIM, hammadde: 1440, bekleme: 1800, isleme: 720, durus: 0, sevk: 60 },
  enUzunBekleme: { opNo: 20, istasyon: 'Deneme Freze', dk: 1500 },
};
const OLCUSUZ: Ozet = { uctanUca: { dk: null, acik: false }, uretimAkis: { dk: 1440, acik: true }, akisVerimi: null, dagilim: BOS_DAGILIM, enUzunBekleme: null };

const LISTE: EmirListesiCevabi = {
  toplam: 2, sayfa: 1, sayfaBoyu: 50,
  satirlar: [
    { id: 5, emirNo: 'UE-000005', urun: 'DNM-1 Deneme mamul', adet: 10, durum: 'basladi', teslim: null, ozet: OLCUSUZ },
    { id: 6, emirNo: 'UE-000006', urun: 'DNM-2 Deneme flanş', adet: 4, durum: 'bitti', teslim: '2026-01-20', ozet: OLCULU },
  ],
};

const AKIS: EmirAkisiCevabi = {
  emir: { id: 5, emirNo: 'UE-000005', adet: 10, durum: 'basladi', teslim: null },
  simdi: '2026-01-07T08:00:00.000Z',
  damgalar: { malKabul: '2026-01-05T08:00:00.000Z', uretimBasladi: '2026-01-06T08:00:00.000Z', uretimBitti: null, sevkeHazir: null, sevk: null },
  olculer: {
    uctanUca: { dk: null, acik: false },
    hammaddeBekleme: { dk: 1440, acik: false },
    uretimAkis: { dk: 1440, acik: true },
    sevkBekleme: { dk: null, acik: false },
    islemeToplamDk: 300,
    akisVerimi: 0.208,
    vardiyaSaatiyle: true,
    islemeVardiyaDk: 240,
  },
  seritler: [
    { anahtar: 'hammadde', tur: 'hammadde', baslik: 'Hammadde', altBaslik: null,
      bolumler: [{ tur: 'bekleme', baslangic: '2026-01-05T08:00:00.000Z', bitis: '2026-01-06T08:00:00.000Z', acik: false }] },
    { anahtar: 'adim-1', tur: 'adim', baslik: 'OP10', altBaslik: 'Deneme Torna',
      bolumler: [{ tur: 'isleme', baslangic: '2026-01-06T08:00:00.000Z', bitis: '2026-01-07T08:00:00.000Z', acik: true }] },
  ],
  adimlar: [{
    isEmriId: 1, opNo: 10, istasyon: 'Deneme Torna', fason: false, beklemeDk: null, hazirlikDk: 20, islemeDk: 300, duraklamaDk: 0, durusDk: 0,
    fasonDk: null, saglamAdet: 6, cevrimBirimDk: 50, standartBirimDk: 45, standartHazirlikDk: 30, terminGun: null,
  }],
  statuler: [{ statuId: 3, ad: 'OP10 sonrası', tur: 'YM', girenAdet: 6, cikanAdet: 0, bekleyenAdet: 6, ortalamaKalisDk: null, enUzunKalisDk: null, enEskiBekleyenDk: 90 }],
  hammadde: [{ partiId: 7, lotNo: 'LT-000007', malKabul: '2026-01-05T08:00:00.000Z', kullanim: '2026-01-06T08:00:00.000Z', beklemeDk: 1440 }],
};

// İki adımlı emir: OP20'nin beklemesi en uzun; hammadde ölçülü, sevk henüz yok.
const AKIS_IKI: EmirAkisiCevabi = {
  ...AKIS,
  emir: { ...AKIS.emir, id: 7, emirNo: 'UE-000007' },
  damgalar: { ...AKIS.damgalar, uretimBitti: null },
  olculer: { ...AKIS.olculer, hammaddeBekleme: { dk: 1440, acik: false }, sevkBekleme: { dk: null, acik: false } },
  adimlar: [
    { ...AKIS.adimlar[0]!, isEmriId: 1, opNo: 10, beklemeDk: 60, hazirlikDk: 0, islemeDk: 300, durusDk: null },
    { ...AKIS.adimlar[0]!, isEmriId: 2, opNo: 20, istasyon: 'Deneme Freze', beklemeDk: 960, hazirlikDk: 120, islemeDk: 420, cevrimBirimDk: 47, durusDk: null },
  ],
};

const AKIS_FASON: EmirAkisiCevabi = {
  ...AKIS_IKI,
  adimlar: [AKIS_IKI.adimlar[0]!, { ...AKIS_IKI.adimlar[1]!, istasyon: null, fason: true, islemeDk: 5, hazirlikDk: null, fasonDk: 2880 }],
};

// Mal kabul üretimden, sevk hazırdan önce değil: sıra ters.
const TERS = { dk: null, acik: false, ters: true };
const AKIS_TERS: EmirAkisiCevabi = {
  ...AKIS,
  olculer: { ...AKIS.olculer, uctanUca: TERS, hammaddeBekleme: TERS },
  hammadde: [{ ...AKIS.hammadde[0]!, beklemeDk: null, ters: true }],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur() {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    istekler.push(yol);
    if (yol === '/akis/emirler') return json(200, LISTE);
    if (yol.startsWith('/akis/emirler?')) {
      const ara = new URLSearchParams(yol.split('?')[1]).get('ara') ?? '';
      return json(200, { ...LISTE, toplam: 1, satirlar: LISTE.satirlar.filter((e) => ara === '' || e.urun.includes('flanş')) });
    }
    if (yol === '/akis/emirler/5') return json(200, AKIS);
    if (yol === '/akis/emirler/11') return json(200, AKIS_TERS);
    if (yol === '/akis/emirler/7') return json(200, AKIS_IKI);
    if (yol === '/akis/emirler/9001') return json(200, AKIS_FASON);
    if (yol === '/akis/emirler/8') return json(500, { kod: 'SUNUCU', mesaj: 'Sunucu hatası.' });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Üretim emri bulunamadı.' });
  }));
  return istekler;
}

function ac(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <MemoryRouter initialEntries={[adres]}>
        <Routes>
          <Route path="/akis" element={<AkisEmirleri />} />
          <Route path="/akis/:id" element={<EmirYolculugu />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Akış Süresi', () => {
  it('emir listesi gelir; durum adıyla ve teslim tarihi gün.ay.yıl yazılır; arama sunucuya gider, liste sunucunun cevabıdır', async () => {
    const istekler = sunucuKur();
    ac('/akis');
    expect(await screen.findByText('UE-000005')).toBeTruthy();
    expect(screen.getByText('Başladı')).toBeTruthy();
    expect(screen.getByText('Üretimi bitti')).toBeTruthy();
    expect(screen.getByText('20.01.2026')).toBeTruthy();
    expect(screen.queryByText('basladi')).toBeNull();
    fireEvent.change(screen.getByLabelText('Emir ya da ürün ara'), { target: { value: 'FLANS' } });
    await waitFor(() => expect(screen.queryByText('UE-000005')).toBeNull(), { timeout: 2000 });
    expect(screen.getByText('UE-000006')).toBeTruthy();
    expect(istekler.some((y) => y.startsWith('/akis/emirler?') && new URLSearchParams(y.split('?')[1]).get('ara') === 'FLANS')).toBe(true);
  });

  // 4924: taslak, planlı ve iptal emirlerde ölçü yoktur; liste onlarla dolu açılıyordu.
  it('4924: liste başlamış ve bitenlerle açılır; boşsa "Hepsine bak" bütün emirleri ister', async () => {
    const goster = (y: string) => new URLSearchParams(y.split('?')[1]).get('goster');
    const istekler: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      istekler.push(adres);
      return json(200, goster(adres) === 'hepsi' ? LISTE : { ...LISTE, toplam: 0, satirlar: [] });
    }));
    ac('/akis');
    expect(await screen.findByText('Başlamış ya da biten emir bulunamadı.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Başlamış ve biten' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Hepsine bak' }));
    expect(await screen.findByText('UE-000005')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Hepsi' }).getAttribute('aria-pressed')).toBe('true');
    expect(istekler.map(goster)).toEqual(['baslamis', 'hepsi']);
  });

  // 4388: partilere dağıtılmış ana emir (üst kayıt) listede "0" yazmaz; partileriyle yazar, partilerin adedi değişmez.
  it('4388: üst kayıt Adet sütununda "2 parti, 30 adet" yazar, 0 yazmaz', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { ...LISTE, satirlar: [
      { ...LISTE.satirlar[0]!, id: 11, emirNo: 'UE-000011', adet: 0, ustKayit: true, partiOzeti: { parti: 2, adet: 30 } },
      { ...LISTE.satirlar[0]!, id: 12, emirNo: 'UE-000011/1', adet: 12, ustKayit: false, partiOzeti: null },
    ] })));
    ac('/akis');
    const ust = (await screen.findByText('UE-000011')).closest('tr')!;
    expect(within(ust).getByText('2 parti, 30 adet')).toBeTruthy();
    expect(within(ust).queryByText('0')).toBeNull();
    expect(within(screen.getByText('UE-000011/1').closest('tr')!).getByText('12')).toBeTruthy();
  });

  it('4079: listede akış ölçüleri; ölçülmeyen değer sıfır değil "Veri yok", süre çubuğu yalnız ölçülen parçalarla', async () => {
    sunucuKur();
    ac('/akis');
    const tablo = await screen.findByRole('table', { name: 'Üretim emirleri' });
    // Ölçüler ilk ekranda görünsün diye Emir ve Durum'dan hemen sonra gelir; Ürün, Adet, Teslim sondadır.
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent?.replace(/\s+/g, ' ').trim()).filter((m) => m !== '').slice(0, 5)
      .map((m) => m?.replace(/[^A-Za-zÇĞİÖŞÜçğıöşü ]/g, '').trim())).toEqual(['Emir', 'Durum', 'Süre nereye gitti', 'Uçtan uca', 'Üretim akışı']);
    const satir5 = within(tablo).getByText('UE-000005').closest('tr');
    const satir6 = within(tablo).getByText('UE-000006').closest('tr');
    if (satir5 === null || satir6 === null) throw new Error('satır yok');
    expect(within(satir5).getByText('Veri yok')).toBeTruthy();
    expect(within(satir5).getByText('1 g 0 sa (sürüyor)')).toBeTruthy();
    expect(within(satir5).getByText('Zaman kaydı yok')).toBeTruthy();
    expect(within(satir5).queryByText('0 dk')).toBeNull();
    expect(within(satir6).getByText('3 g 1 sa')).toBeTruthy();
    expect(within(satir6).getByText('%25')).toBeTruthy();
    expect(within(satir6).getByText('OP20 · 1 g 1 sa')).toBeTruthy();
    // Çubukta ölçülmeyen ve sıfır olan tür yer almaz.
    const cubuk = within(satir6).getByRole('img', { name: /^UE-000006:/ });
    expect(cubuk.getAttribute('aria-label')).toBe('UE-000006: Hammadde bekleme 1 g 0 sa, Bekleme 1 g 6 sa, İşleme 12 sa 0 dk, Sevk bekleme 1 sa 0 dk');
  });

  it('4079: detayda süre bileşimi, kilometre taşları ve adım çubukları; en uzun bekleme işaretli, adımın sayıları açılır', async () => {
    sunucuKur();
    ac('/akis/7');
    expect(await screen.findByText('Ölçülen 2 g 7 sa: işleme %21,8, bekleme %74,5')).toBeTruthy();
    const taslar = screen.getByRole('list', { name: 'Yolculuk' });
    expect(within(taslar).getAllByText('bekleniyor')).toHaveLength(3);
    expect(within(taslar).getByText('1 g 0 sa')).toBeTruthy();
    const darbo = screen.getByText('En uzun bekleme: OP20 önünde 16 sa 0 dk');
    const adimlar = darbo.parentElement;
    if (adimlar === null) throw new Error('adımlar yok');
    const op20 = within(adimlar).getByText('OP20').closest('details');
    const op10 = within(adimlar).getByText('OP10').closest('details');
    expect(op20?.hasAttribute('data-darbogaz')).toBe(true);
    expect(op10?.hasAttribute('data-darbogaz')).toBe(false);
    if (op20 === null) throw new Error('adım yok');
    expect(within(op20).queryByText('Çevrim / adet')).toBeNull();
    const ozet = op20.querySelector('summary');
    if (ozet === null) throw new Error('özet yok');
    fireEvent.click(ozet);
    expect(await within(op20).findByText('Çevrim / adet')).toBeTruthy();
    // Ölçek en uzun adım; parçalar yan yana (ikincinin başı birincinin sonu).
    const genislik = (d: Element) => [...d.querySelectorAll('summary svg rect')].filter((r) => !r.classList.contains('tc-akis-cubuk-vurgu'))
      .reduce((t, r) => t + Number(r.getAttribute('width')), 0);
    if (op10 === null) throw new Error('adım yok');
    expect(genislik(op20)).toBeCloseTo(100);
    expect(genislik(op10)).toBeCloseTo((60 + 300) / (960 + 120 + 420) * 100);
    const r20 = [...op20.querySelectorAll('summary svg rect')];
    expect(Number(r20[1]?.getAttribute('x'))).toBeCloseTo(Number(r20[0]?.getAttribute('width')));
    // Ara süre iki damganın arasında: hammadde beklemesi "Mal kabul"ün altında, üretim akışı "Üretim başladı"nın altında.
    expect(within(within(taslar).getByText('Mal kabul').closest('li')!).getByText('1 g 0 sa')).toBeTruthy();
    expect(within(within(taslar).getByText('Üretim başladı').closest('li')!).getByText('1 g 0 sa (sürüyor)')).toBeTruthy();
    expect(within(op20).getByText('47 dk')).toBeTruthy();
  });

  it('4079: fason adımın çubuğu ve sayısı fasonda geçen süredir, işleme değil', async () => {
    sunucuKur();
    ac('/akis/9001');
    const darbo = await screen.findByText(/En uzun bekleme: OP20/);
    const op20 = within(darbo.parentElement!).getByText('OP20').closest('details');
    if (op20 === null) throw new Error('adım yok');
    expect(within(op20).getByText('Fason')).toBeTruthy();
    fireEvent.click(op20.querySelector('summary')!);
    const dt = await within(op20).findByText('Fasonda');
    expect(dt.nextElementSibling?.textContent).toBe('2 g 0 sa');
    expect(within(op20).queryByText('İşleme')).toBeNull();
  });

  it('emir yolculuğu: ölçüler, şerit, adım ve statü tabloları; ölçülemeyen değer "Veri yok" kalır', async () => {
    sunucuKur();
    ac('/akis/5');
    expect(await screen.findByRole('heading', { name: 'UE-000005' })).toBeTruthy();
    expect(screen.getAllByText('Veri yok').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('1 g 0 sa (sürüyor)').length).toBeGreaterThanOrEqual(1);
    // Damga tesis saatiyle ve yılıyla, durum adıyla (AKS-5 a).
    expect(screen.getAllByText('06.01.2026 11:00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('10 adet · Başladı')).toBeTruthy();
    expect(screen.getByText('%20,8')).toBeTruthy();
    expect(screen.getByText('Vardiyadaki işleme 4 sa 0 dk')).toBeTruthy();
    expect(screen.getByText(/Bekleme ve akış süreleri vardiya saatiyle/)).toBeTruthy();
    const serit = screen.getByRole('group', { name: 'Emir yolculuğu şeridi' });
    expect(within(serit).getByText('OP10')).toBeTruthy();
    expect(within(serit).getByRole('img', { name: 'OP10: İşleme' })).toBeTruthy();
    const ozet = document.querySelector('.tc-akis-op summary');
    if (ozet === null) throw new Error('adım yok');
    fireEvent.click(ozet);
    expect(await screen.findByText('Çevrim / adet')).toBeTruthy();
    expect(screen.getByText('50 dk')).toBeTruthy();
    expect(within(screen.getByRole('table', { name: 'Statüde kalış' })).getByText('1 sa 30 dk')).toBeTruthy();
    expect(within(screen.getByRole('table', { name: 'Hammadde partileri' })).getByText('LT-000007')).toBeTruthy();
    // Ortak pano grafiğinin .tc-akis / .tc-akis-alt kuralları (flex-wrap) sayfayı dar ekranda yana taşırıyordu.
    expect(document.querySelector('.tc-akis, .tc-akis-alt')).toBeNull();
  });

  it('4924 D3: sıra tersse kartta, kilometre taşında ve hammadde tablosunda süre yerine "Tarihler tutmuyor" yazar', async () => {
    sunucuKur();
    ac('/akis/11');
    const taslar = await screen.findByRole('list', { name: 'Yolculuk' });
    expect(within(within(taslar).getByText('Mal kabul').closest('li')!).getByText('Tarihler tutmuyor')).toBeTruthy();
    expect(within(taslar).getAllByText(/^\d{2}\.\d{2}\.\d{4} /).length).toBe(2);
    expect(within(screen.getByRole('table', { name: 'Hammadde partileri' })).getByText('Tarihler tutmuyor')).toBeTruthy();
    expect(screen.getAllByText('Tarihler tutmuyor').length).toBe(4);
  });

  it('4924 D3: listede ve CSV dökümünde de süre yerine "Tarihler tutmuyor" yazar', async () => {
    const [ilk, ...oteki] = LISTE.satirlar;
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(json(200, { ...LISTE, satirlar: [{ ...ilk!, ozet: { ...ilk!.ozet, uctanUca: { dk: null, acik: false, ters: true } } }, ...oteki] }))));
    ac('/akis');
    const satir = (await screen.findByText('UE-000005')).closest('tr')!;
    expect(within(satir).getByText('Tarihler tutmuyor')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Tablo seçenekleri' })).getByRole('button', { name: 'CSV dışa aktar' }));
    const [, basliklar, satirlar] = vi.mocked(csvIndir).mock.lastCall!;
    expect(satirlar.map((r) => r[basliklar.indexOf('Uçtan uca')])).toEqual(['Tarihler tutmuyor', 4380]);
  });

  it('olmayan emirde sunucunun iletisi ve listeye dönüş çıkar; yeniden dene sunulmaz', async () => {
    sunucuKur();
    ac('/akis/9');
    expect(await screen.findByText('Üretim emri bulunamadı.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Emir listesi' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeniden dene' })).toBeNull();
  });

  it('sunucu hatasında yeniden dene sunulur', async () => {
    sunucuKur();
    ac('/akis/8');
    expect(await screen.findByRole('button', { name: 'Yeniden dene' })).toBeTruthy();
  });

  it('sayı olmayan adres istek atmadan "bulunamadı" der', async () => {
    const istekler = sunucuKur();
    ac('/akis/abc');
    expect(await screen.findByText('Üretim emri bulunamadı.')).toBeTruthy();
    expect(istekler.some((y) => y.startsWith('/akis/emirler/'))).toBe(false);
  });
});

describe('sureMetni', () => {
  it('dakikayı okunur süreye çevirir; veri yoksa tire', () => {
    expect(sureMetni(null)).toBe('–');
    expect(sureMetni(12.5)).toBe('12,5 dk');
    expect(sureMetni(90)).toBe('1 sa 30 dk');
    expect(sureMetni(2900)).toBe('2 g 0 sa');
  });
});

describe('4079 süre bileşimi', () => {
  it('ölçülmeyen ve sıfır parça çubuğa girmez; paylar ölçülenlerin toplamına göredir', () => {
    const p = parcalar({ hammadde: null, bekleme: 30, hazirlik: 0, isleme: 90, duraklama: null, durus: null, fason: null, sevk: null });
    expect(p.map((x) => x.tur)).toEqual(['bekleme', 'isleme']);
    expect(p.map((x) => x.pay)).toEqual([0.25, 0.75]);
    expect(parcalar({ hammadde: null, bekleme: null, hazirlik: 0, isleme: null, duraklama: null, durus: null, fason: null, sevk: null })).toEqual([]);
  });
  it('dağılım adımları tür başına toplar; hiç ölçülmeyen tür null kalır', () => {
    const d = yolculukDagilimi({ hammaddeBekleme: { dk: 10 }, sevkBekleme: { dk: null } }, [
      { beklemeDk: 5, hazirlikDk: null, islemeDk: 20, duraklamaDk: null, durusDk: null, fasonDk: null },
      { beklemeDk: 7, hazirlikDk: null, islemeDk: null, duraklamaDk: null, durusDk: null, fasonDk: 30 },
    ]);
    expect(d).toEqual({ hammadde: 10, bekleme: 12, hazirlik: null, isleme: 20, duraklama: null, durus: null, fason: 30, sevk: null });
    const t = (k: number) => ({ beklemeDk: 1 * k, hazirlikDk: 2 * k, islemeDk: 3 * k, duraklamaDk: 4 * k, durusDk: 5 * k, fasonDk: 6 * k });
    expect(yolculukDagilimi({ hammaddeBekleme: { dk: 7 }, sevkBekleme: { dk: 8 } }, [t(1), t(10)]))
      .toEqual({ hammadde: 7, bekleme: 11, hazirlik: 22, isleme: 33, duraklama: 44, durus: 55, fason: 66, sevk: 8 });
    expect(adimParcalari({ beklemeDk: 5, hazirlikDk: null, islemeDk: 15, duraklamaDk: 0, durusDk: null, fasonDk: null }).toplam).toBe(20);
  });
  it('başlık bulguyu söyler; ölçü yoksa uydurmaz', () => {
    expect(bilesimBasligi([])).toBe('Bu emirde henüz ölçülen süre yok.');
    expect(bilesimBasligi(parcalar({ hammadde: 60, bekleme: 60, hazirlik: null, isleme: 120, duraklama: null, durus: null, fason: null, sevk: null })))
      .toBe('Ölçülen 4 sa 0 dk: işleme %50, bekleme %50');
  });
});
