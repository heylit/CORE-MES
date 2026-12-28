import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { IstasyonSecimiCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { IsTanimiCevabi, IsTanimiDurumu, MarkalamaBirimi, MarkalamaTanimi, SeriSiniri } from '#paylasilan/sozlesme/markalama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '../../../../ortak/veri/api.ts';
import { MarkaPaneli, type IsDegisikligi, type PanelArayuzu } from './IstasyonPanelleri.tsx';
import type { IstasyonAyari } from './kurallar.ts';
import type { Order, Pkg } from './tipler.ts';

// 2028: terminalin markalama paneli seriyi istemcide üretmez; Markalama modülünün uçlarına gider, iş kaydına seri yazmaz.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

const TANIM: MarkalamaTanimi = {
  id: 7, malzemeId: 11, malzemeKodu: 'ORN-A', opNo: 40, uretimEmriId: null, emirNo: null, cizimRevizyonKodu: null, seriSablonu: '{PARCA}-{SEQ:5}', sayacKapsami: 'malzeme', baslangicSirasi: 1, dogrulama: true, aktif: true,
  model: null, surum: 3, degismeZamani: '2026-10-27T08:00:00Z', alanlar: [],
};
const birim = (b: Partial<MarkalamaBirimi> = {}): MarkalamaBirimi => ({
  id: 31, seriNo: 'ORN-A-00004', tanimId: 7, malzemeId: 11, uretimEmriId: 5, istasyonId: 21, durum: 'saglam', dogrulamaZamani: null, surum: 1,
  zaman: '2026-10-27T09:00:00Z', ...b,
});
const ISTASYONLAR: IstasyonSecimiCevabi = {
  gruplar: [{ isMerkeziId: 1, isMerkeziKod: 'DNM', isMerkeziAd: 'Deneme Merkezi', istasyonlar: [{ id: 21, kod: 'DNM-L1', ad: 'Lazer 1', isMerkeziId: 1, tip: 'markalama', aktif: true }] }],
};

interface Cagri { yol: string; yontem: string; govde: unknown; kimlik: string | null }

// Tanımı sunucu seçer (3788); test seçilmiş sonucu verir.
const isTanimi = (tanim: MarkalamaTanimi | null, durum: IsTanimiDurumu = tanim === null ? 'tanim-yok' : 'bulundu'): IsTanimiCevabi => ({
  durum, tanim, emir: { id: 5, emirNo: 'ORN-UE-1', malzemeId: 11, malzemeKodu: 'ORN-A', adet: 10, durum: 'basladi', cizimRevizyonKodu: 'C' },
});

const SINIR: SeriSiniri = { emirAdedi: 10, giren: 8, ilkAdim: false, onayBekleyen: 0, verilen: 5, iyi: 4, kalan: 3 };
type Yanit = [durum: number, govde: unknown];

function sunucuKur(islemler: string[], is: IsTanimiCevabi = isTanimi(TANIM), yanitlar: Yanit[] = []) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    cagrilar.push({ yol, yontem, govde: typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : undefined, kimlik: new Headers(secenek?.headers).get(ISTEK_KIMLIGI_BASLIGI) });
    if (yol === '/oturum') return json(200, { kullanici: { id: 3, ad: 'Deneme Operatör', islemler } });
    if (yol === '/istasyonlar/secim') return json(200, ISTASYONLAR);
    if (yol === '/markalama/emirler/5/tanim?opNo=40') return json(200, is);
    if (yol === '/markalama/tanimlar/7/onizleme?emirId=5') return json(200, { numaralar: ['ORN-A-00005', 'ORN-A-00006'] });
    if (yol === '/markalama/emirler/5/ozet?tanimId=7') return json(200, { uretimEmriId: 5, sayilar: { saglam: 4, red: 0, rework: 0, hurda: 1 }, dogrulanan: 3, sinir: SINIR });
    if (yol === '/markalama/birimler?emirId=5&tanimId=7') return json(200, { birimler: [birim(), birim({ id: 30, seriNo: 'ORN-A-00003', durum: 'hurda' })] });
    if (yol === '/hurda-nedenleri?yalnizAktif=true') return json(200, { nedenler: [{ id: 9, kod: 'H-01', ad: 'Deneme hurda', aktif: true, sira: 1, surum: 1 }], onerilenKod: 'H-02' });
    if (yol === '/markalama/birimler/markala') { const y = yanitlar.shift(); return y ? json(...y) : json(200, { ...birim({ id: 32, seriNo: 'ORN-A-00005' }), uyari: null, verilen: 6 }); }
    if (yol === '/markalama/birimler/31/yeniden-yazildi') return json(200, birim({ surum: 2 }));
    if (yol === '/markalama/birimler/dogrula') return json(200, birim({ dogrulamaZamani: '2026-10-27T09:05:00Z' }));
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}

const PAKET = { id: 'p1', no: 'UE-DNM-1', partNo: 'ORN-A', part: 'Deneme parça', machine: 'DNM-L1', malzemeNo: 11, tmi: { emirId: 5, isEmriId: 9, opNo: 40 } } as unknown as Pkg;
const AYAR = { method: 'lazer', pos: 'Flanş yüzü', fmt: '{PARCA}-{SEQ:4}', start: 1, verify: false } as IstasyonAyari;

function ac(paket: Pkg = PAKET, kart: number | null = null) {
  let is = { good: 0, scrap: 0, sr: {}, kart } as unknown as Order;
  const yap = vi.fn();
  const sessiz = vi.fn((f: IsDegisikligi) => { is = { ...is, ...f(is) }; });
  const soyle = vi.fn();
  const sonIleti = vi.fn();
  const okundu: { f: ((kod: string) => void) | null } = { f: null };
  const sunucuSaydi = vi.fn((f: IsDegisikligi) => { is = { ...is, ...f(is) }; });
  const api: PanelArayuzu = {
    is, paket, ayar: AYAR, kayit: {}, yap, sessiz, sunucuSaydi, soyle, sonIleti, okut: (o) => { okundu.f = o.okundu; }, kusurluAyir: vi.fn(), adetler: { kusurlu: 0, kalan: 0 },
  };
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><MarkaPaneli api={api} /></QueryClientProvider>);
  return { yap, sessiz, sunucuSaydi, soyle, sonIleti, okundu, sayim: () => is };
}

describe('terminal markalama paneli (2028)', () => {
  it('sıradaki seri sunucudan gelir; Markalandı çift dokunuşta tek istek, istasyonla gider ve yalnız sayım artar', async () => {
    const cagrilar = sunucuKur(['sayfa.uretim-terminali', 'markalama.seri-ver']);
    const asil = globalThis.fetch;
    let birak = (): void => undefined;
    const bekle = new Promise<void>((r) => { birak = r; });
    vi.stubGlobal('fetch', async (adres: string, secenek?: RequestInit) => {
      if (adres.includes('/onizleme') && cagrilar.some((c) => c.yol === '/markalama/birimler/markala')) await bekle;
      return asil(adres, secenek);
    });
    const p = ac();
    expect(await screen.findByText('ORN-A-00005', { selector: 'b' })).toBeTruthy();
    expect(screen.getByText('ORN-A-00006')).toBeTruthy();
    expect(screen.getByText('4 iyi · 1 hatalı · 3 doğrulandı')).toBeTruthy();
    await waitFor(() => expect((screen.getByRole('button', { name: /Markalandı/ }) as HTMLButtonElement).disabled).toBe(false));
    const dugme = screen.getByRole('button', { name: /Markalandı/ });
    fireEvent.click(dugme);
    fireEvent.click(dugme);
    await waitFor(() => expect(p.sonIleti).toHaveBeenCalledWith('Son: ORN-A-00005 · bu emirde 6', 'run'));
    // Numaralar yeniden okunurken soru açılmaz: pencere bir önceki numaraları gösterirdi.
    expect((screen.getByRole('button', { name: 'Hatalı markalama' }) as HTMLButtonElement).disabled).toBe(true);
    birak();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Hatalı markalama' }) as HTMLButtonElement).disabled).toBe(false));
    const markalar = cagrilar.filter((c) => c.yol === '/markalama/birimler/markala');
    expect(markalar).toHaveLength(1);
    expect(markalar[0]!.govde).toEqual({ tanimId: 7, uretimEmriId: 5, istasyonId: 21, sonuc: 'iyi', hurdaNedeniId: null, asimGerekcesi: null, refakatPartisiId: null, yenidenYazim: null });
    expect(markalar[0]!.kimlik).toMatch(/^[0-9a-f-]{36}$/);
    expect(p.yap).not.toHaveBeenCalled();
    expect(p.sayim().good).toBe(1);
    expect(p.sonIleti).toHaveBeenCalledTimes(1);
    expect(p.soyle).not.toHaveBeenCalled();
    expect(p.sayim().sr).toEqual({});
  });

  it('4959: emir adedi, gelen, verilen ve kalan görünür', async () => {
    sunucuKur(['sayfa.uretim-terminali', 'markalama.seri-ver']);
    ac();
    expect((await screen.findByLabelText('Seri durumu')).textContent).toBe('Emir adedi10Gelen8Verilen5Kalan3');
  });

  it('4959: hatalı markalama hurda nedeni ister; hurdayı sunucu yazar, panel ayrıca sayım göndermez', async () => {
    const cagrilar = sunucuKur(['sayfa.uretim-terminali', 'markalama.seri-ver'], isTanimi(TANIM), [
      [409, { kod: 'CAKISMA', mesaj: 'Operasyon başlatılmadı.' }], [200, { ...birim({ id: 33, seriNo: 'ORN-A-00005', durum: 'hurda' }), uyari: 'Deneme lot uyarısı', verilen: 6 }],
    ]);
    const p = ac(PAKET, 71);
    const dugme = await screen.findByRole('button', { name: /Hatalı/ });
    await waitFor(() => expect((dugme as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(dugme);
    fireEvent.click(await screen.findByRole('button', { name: /^Hurda/ }));
    const yak = await screen.findByRole('button', { name: /Numarayı yak/ });
    expect(p.sonIleti.mock.calls).toEqual([[null]]);
    expect((yak as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Deneme hurda' }));
    fireEvent.click(yak);
    expect((await screen.findByText(/Operasyon başlatılmadı/)).getAttribute('role')).toBe('alert');
    expect(p.sunucuSaydi).not.toHaveBeenCalled();
    await waitFor(() => expect((yak as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(yak);
    await waitFor(() => expect(p.sonIleti).toHaveBeenCalledWith('Son: ORN-A-00005 hatalı, emrin hurdasına yazıldı · Deneme lot uyarısı · bu emirde 6', 'hold'));
    expect(cagrilar.filter((c) => c.yol === '/markalama/birimler/markala').at(-1)!.govde)
      .toEqual({ tanimId: 7, uretimEmriId: 5, istasyonId: 21, sonuc: 'hatali', hurdaNedeniId: 9, asimGerekcesi: null, refakatPartisiId: 71, yenidenYazim: null });
    expect(p.sayim().scrap).toBe(1);
    expect(p.sunucuSaydi).toHaveBeenCalledTimes(1);
    expect(p.sessiz).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Numarayı yak/ })).toBeNull();
  });

  it('4959: yeniden yazılan parça sağlam sayılır, hurda artmaz; önceki parçanın yeniden yazımı sayıma dokunmaz', async () => {
    const cagrilar = sunucuKur(['sayfa.uretim-terminali', 'markalama.seri-ver']);
    const p = ac();
    const dugme = await screen.findByRole<HTMLButtonElement>('button', { name: 'Hatalı markalama' });
    const kaydet = async (yol: RegExp) => {
      await waitFor(() => expect(dugme.disabled).toBe(false));
      fireEvent.click(dugme);
      fireEvent.click(await screen.findByRole('button', { name: yol }));
      fireEvent.click(screen.getByRole('button', { name: 'Silik' }));
      fireEvent.click(screen.getByRole('button', { name: /Yeniden yazıldı, kaydet/ }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };
    await kaydet(/^Önceki parça.*ORN-A-00004/);
    expect(p.sonIleti).toHaveBeenLastCalledWith('ORN-A-00004 yeniden yazıldı, sayım değişmedi', 'run');
    expect([p.sayim().good, p.sayim().scrap]).toEqual([0, 0]);
    await kaydet(/^Yeniden yazıldı.*ORN-A-00005/);
    expect([p.sayim().good, p.sayim().scrap]).toEqual([1, 0]);
    expect(p.sunucuSaydi).not.toHaveBeenCalled();
    expect(cagrilar.filter((c) => c.yontem === 'POST').map((c) => c.yol)).toEqual(['/markalama/birimler/31/yeniden-yazildi', '/markalama/birimler/markala']);
  });

  it('4959: adet aşılınca gerekçe sorulur; vazgeçilirse sayım değişmez, gerekçeyle yeniden gönderilir', async () => {
    const asim: Yanit = [409, { kod: 'CAKISMA', mesaj: 'Önceki adımdan 5 parça geldi, 5 numara verildi.', ayrinti: { seriAsimi: { ...SINIR, giren: 5, kalan: 0 } } }];
    const cagrilar = sunucuKur(['sayfa.uretim-terminali', 'markalama.seri-ver'], isTanimi(TANIM), [asim, asim]);
    const p = ac();
    const dugme = await screen.findByRole('button', { name: /Markalandı/ });
    await waitFor(() => expect((dugme as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(dugme);
    expect(await screen.findByText('Önceki adımdan 5 parça geldi, 5 numara verildi.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(p.sayim().good).toBe(0);
    await waitFor(() => expect((dugme as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(dugme);
    const ver = await screen.findByRole('button', { name: /Yine de ver/ });
    expect((ver as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Fazla üretildi' }));
    fireEvent.click(ver);
    await waitFor(() => expect(p.sayim().good).toBe(1));
    const govdeler = cagrilar.filter((c) => c.yol === '/markalama/birimler/markala').map((c) => (c.govde as { asimGerekcesi: string | null }).asimGerekcesi);
    expect(govdeler).toEqual([null, null, 'Fazla üretildi']);
  });

  it('doğrulama sunucuya gider; tanımda doğrulama açıksa düğme görünür', async () => {
    const cagrilar = sunucuKur(['sayfa.uretim-terminali', 'markalama.seri-ver']);
    const p = ac();
    fireEvent.click(await screen.findByRole('button', { name: /Doğrula/ }));
    p.okundu.f!('ORN-A-00004');
    await waitFor(() => expect(p.soyle).toHaveBeenCalledWith('Doğrulandı · ORN-A-00004 (son parça)', 'run'));
    expect(cagrilar.find((c) => c.yol === '/markalama/birimler/dogrula')!.govde).toEqual({ tanimId: 7, seriNo: 'ORN-A-00004' });
  });

  it('seri verme yetkisi yoksa düğmeler kapalıdır ve istek gitmez', async () => {
    const cagrilar = sunucuKur(['sayfa.uretim-terminali']);
    ac();
    expect(await screen.findByText('Seri vermek için markalama yetkisi gerekir.')).toBeTruthy();
    expect((screen.getByRole('button', { name: /Markalandı/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
  });

  it('bu operasyonda tanım yoksa seri verilmez', async () => {
    sunucuKur(['sayfa.uretim-terminali', 'markalama.seri-ver'], isTanimi(null));
    ac();
    expect(await screen.findByText('Bu parça ve operasyon için markalama tanımı yok; seri verilmez.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Markalandı/ })).toBeNull();
  });

  it('3788: emrin teknik resim revizyonunun tanımı yoksa başka revizyonun tanımı kullanılmaz, neden yazılır', async () => {
    sunucuKur(['sayfa.uretim-terminali', 'markalama.seri-ver'], isTanimi(null, 'revizyon-tanimi-yok'));
    ac();
    expect(await screen.findByText(/Bu emrin teknik resim revizyonu için markalama tanımı yok/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Markalandı/ })).toBeNull();
  });

  it('3788: yöntem, yer, revizyon ve emre özellik tanımdan gelir; paketteki eski ayar gösterilmez', async () => {
    const alan = {
      sira: 1, ad: 'Seri no', icerik: 'seri', sabitMetin: null, kodTuru: 'qr', yontem: 'nokta_vurus', yaziYuksekligiMm: null, yaziDerinligiMm: null,
      yaziTipi: null, program: null, yuzey: 'ORN yan yüz', yer: null,
    } as const;
    sunucuKur(['sayfa.uretim-terminali', 'markalama.seri-ver'], isTanimi({ ...TANIM, uretimEmriId: 5, emirNo: 'ORN-UE-1', cizimRevizyonKodu: 'C', alanlar: [alan] }));
    ac();
    expect(await screen.findByText('Nokta vuruş')).toBeTruthy();
    expect(screen.getByText('Rev C')).toBeTruthy();
    expect(screen.getByText('Emre özel')).toBeTruthy();
    expect(screen.getByText('ORN yan yüz')).toBeTruthy();
    expect(screen.queryByText('Flanş yüzü')).toBeNull();
  });

  it('CORE emrine bağlı olmayan işte Markalama\'ya istek gitmez', async () => {
    const cagrilar = sunucuKur(['sayfa.uretim-terminali', 'markalama.seri-ver']);
    ac({ ...PAKET, tmi: undefined } as Pkg);
    expect(await screen.findByText('Bu iş CORE emrine bağlı değil; seri verilmez.')).toBeTruthy();
    expect(cagrilar.filter((c) => c.yol.startsWith('/markalama/'))).toEqual([]);
  });
});
