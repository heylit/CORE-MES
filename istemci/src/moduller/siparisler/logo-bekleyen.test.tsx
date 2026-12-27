import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { LogoAynaListesiCevabi, LogoOtomatikAlmaCevabi, LogoSipariseEkleCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import type { BirlesikSiparisCevabi, BirlesikSiparisSatiri, LogoBagAdaylariCevabi, LogoBekleyenBelge, LogoBelgeAyrintisiCevabi, SiparisinLogoEksigiCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { firmaLogoParcalariniKur } from '../../ortak/arayuz/firma-logo-yuvasi.tsx';
import { malzemeLogoParcalariniKur } from '../../ortak/arayuz/malzeme-logo-yuvasi.tsx';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { tabloTercihleriniSifirla } from '../../ortak/veri/tablo-tercihi.ts';
import { kayittanKagit } from './pdf-sutunu.tsx';
import { rotalar } from './rotalar.tsx';

// 4763: Logo'dan gelip eksiği yüzünden sipariş olmamış belge, sipariş listesinde numarasıyla görünür ve orada tamamlanır. Veri ORN-.
const pdf = vi.hoisted(() => ({ indir: vi.fn(async (_v: unknown, _id?: number | null) => undefined) }));
vi.mock('./siparis-pdf.ts', async (asil) => ({ ...await asil<object>(), siparisPdfIndir: pdf.indir }));
vi.mock('../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));

const OKUR: Islem[] = ['sayfa.siparisler', 'siparisler.oku'];
const FIYATLI: Islem[] = [...OKUR, 'siparisler.fiyat-oku'];
const ONAYLAR: Islem[] = [...FIYATLI, 'siparisler.yaz', 'siparisler.onayla'];

const EKSIK_YOK = { malzeme: 0, satir: 0, eklenecek: 0, fiyat: 0, firma: false, termin: false, diger: false, logodaDegisti: false };
const kalem = (kod: string, eksik: string | null) => ({ kod, ad: `ORN ${kod}`, miktar: '20.000', birim: 'adet', birimFiyat: '10.00', tutar: '200.00', eksik });
const BELGE: LogoBekleyenBelge = {
  logoKayitNo: 701, no: 'SS-2026-0070', logoNo: 'ORN-LS-701', tarih: '2026-12-20', termin: '2027-01-08', hal: 'eksik', eksik: { ...EKSIK_YOK, malzeme: 2, firma: true },
  nedenler: ['ORN firma nedeni', 'ORN malzeme nedeni'], cariKodu: 'ORN-M-07', cariAdi: 'ORN Musteri C', coreFirma: null, musteriSiparisNo: 'ORN-PO-9', net: '600.00', paraBirimi: null,
  kalemler: [kalem('ORN-K-1', 'CORE\'da yok'), kalem('ORN-K-2', 'CORE\'da yok'), kalem('ORN-K-3', null)],
};
const SIPARIS = {
  id: 11, no: 'SS-2026-0011', durum: 'onayli', firmaId: 7, firmaAd: 'ORN Musteri A', firmaKodu: null, musteriSiparisNo: null,
  siparisTarihi: '2026-12-01', termin: '2026-12-30', paraBirimi: 'TRY', kdvOrani: '20.00', odemeKosulu: null, aciklama: null, cezaOraniGun: null, cezaTavaniOrani: null,
  odemeVadesiGun: null, araToplam: '200.00', kdvTutari: '40.00', genelToplam: '240.00', iptalNedeni: null, olusturma: '2026-12-01T09:00:00+03:00', guncelleme: null,
  onayZamani: '2026-12-01T10:00:00+03:00', surum: 2, arsiv: null,
} as const;
const LISTE_KALEMI = { id: 1, sira: 1, malzemeKodu: 'ORN-K-9', malzemeAdi: 'ORN Mil', birim: 'adet', miktar: '20.000', birimFiyat: '10.0000', tutar: '200.00', termin: null, siparisBirimi: null };
const CORE: BirlesikSiparisSatiri = { ...SIPARIS, kalemler: [LISTE_KALEMI], kaynak: 'core', eksik: null };
const KISMI: BirlesikSiparisSatiri = { ...CORE, id: 12, no: 'SS-2026-0012', eksik: { ...EKSIK_YOK, malzeme: 1, eklenecek: 1 } };
const LOGO: BirlesikSiparisSatiri = { ...BELGE, kaynak: 'logo' };
const AYRINTI: SiparisAyrintisi = { ...SIPARIS, id: 12, no: 'SS-2026-0012', satirlar: [] };
const KALAN: NonNullable<SiparisinLogoEksigiCevabi['eksik']> = {
  logoKayitNo: 702, logoNo: 'ORN-LS-702', paraBirimi: 'EUR', ozet: { ...EKSIK_YOK, malzeme: 1, eklenecek: 1 }, nedenler: ['ORN kalan nedeni'],
  satirlar: [kalem('ORN-K-4', 'CORE\'da yok'), kalem('ORN-K-5', 'Eklenmeyi bekliyor')],
};
const SERIT: LogoOtomatikAlmaCevabi = {
  durum: 'calisiyor', sonTur: null, acanKisi: null, durduNedeni: null, bugunAlinan: 0, alinamayanSayisi: 3, alinamayanlar: [], sonAlinanlar: [],
};
const ESKI: LogoAynaListesiCevabi['satirlar'][number] = {
  logoKayitNo: 601, logoNo: 'ORN-LS-601', tarih: '2026-11-02', cariKodu: 'ORN-M-07', firmaAdi: 'ORN Musteri C', coreFirma: null, durum: 'salt', nedenler: [],
  sonDeneme: '2026-12-12T08:00:00Z', net: null, paraBirimi: null, satirlar: [], gecmis: true,
};
const yanit = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });

interface Kurulum {
  satirlar?: BirlesikSiparisSatiri[]; ek?: Partial<BirlesikSiparisCevabi>; belge?: LogoBelgeAyrintisiCevabi; kalan?: SiparisinLogoEksigiCevabi; ayrinti?: SiparisAyrintisi;
  serit?: LogoOtomatikAlmaCevabi; adaylar?: LogoBagAdaylariCevabi['adaylar']; yazma?: (yol: string, govde: unknown) => unknown;
}
function ac(adres: string, islemler: Islem[], k: Kurulum = {}) {
  const istekler: { yontem: string; yol: string }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string, o?: RequestInit) => {
    const yol = a.replace('/api', '');
    const yontem = o?.method ?? 'GET';
    istekler.push({ yontem, yol });
    if (yol === '/oturum') return yanit({ kullanici: { id: 1, ad: 'ORN Kişi', islemler } } satisfies OturumCevabi);
    if (yol.startsWith('/siparisler/birlesik?')) {
      const satirlar = k.satirlar ?? [LOGO, CORE];
      return yanit({
        satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50,
        kumeler: [{ deger: 'eksik', sayi: 2 }, { deger: 'oneri', sayi: 1 }, { deger: 'cift-sayim', sayi: 0 }], senkronOncesi: 4, ...k.ek,
      } satisfies BirlesikSiparisCevabi);
    }
    if (k.yazma && yontem === 'POST') { const y = k.yazma(yol, JSON.parse(String(o?.body ?? '{}'))); if (y !== undefined) return yanit(y); }
    if (yol === '/logo/ayna/satis-siparisi/701/bag-adaylari') return yanit({ adaylar: k.adaylar ?? [] } satisfies LogoBagAdaylariCevabi);
    if (yol === '/logo/ayna/satis-siparisi/701/belge') return yanit(k.belge ?? { siparisId: null, belge: BELGE });
    if (/^\/logo\/ayna\/satis-siparisi\/siparis\/\d+\/eksik$/.test(yol)) return yanit(k.kalan ?? { fark: null, eksik: null });
    if (yol === '/logo/ayna?tur=satis-siparisi') return yanit(k.serit ?? SERIT);
    if (yol.startsWith('/logo/ayna/liste?')) return yanit({ satirlar: [ESKI], toplam: 1, sayfa: 1, sayfaBoyu: 25 } satisfies LogoAynaListesiCevabi);
    if (yol === '/siparisler/12') return yanit(k.ayrinti ?? AYRINTI);
    if (yontem === 'POST' && yol === '/logo/ayna/satis-siparisi/702/siparise-ekle') {
      return yanit({ siparisId: 12, siparisNo: 'SS-2026-0012', eklenen: 1, eksikSatir: 1, nedenler: [] } satisfies LogoSipariseEkleCevabi);
    }
    return yanit({ kod: 'BULUNAMADI', mesaj: 'Yok' }, 404);
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Yer />
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  return istekler;
}
function Yer() { const l = useLocation(); return <p data-testid="yer" hidden>{l.pathname + l.search}</p>; }
const yer = () => screen.getByTestId('yer').textContent;
const satir = (no: string) => within(screen.getAllByRole('row').find((r) => r.textContent?.includes(no))!);
const listeIstegi = (l: { yol: string }[]) => l.filter((i) => i.yol.startsWith('/siparisler/birlesik?')).at(-1)!.yol;

beforeEach(() => {
  let firmaBitti: (() => void) | undefined;
  firmaLogoParcalariniKur({
    useArama: () => ({ secenekler: [], ileti: null, araniyor: false }), AlmaPenceresi: () => null,
    CariEylemleri: ({ kod, bitti }) => { firmaBitti = () => { bitti?.({ id: 7, kod: null, ad: 'ORN' }); }; return <button type="button" onClick={() => { firmaBitti?.(); }}>{`ORN firma al ${kod}`}</button>; },
  });
  malzemeLogoParcalariniKur({ KalemEylemleri: ({ kod, bitti }: { kod: string; bitti?: () => void }) => <button type="button" onClick={bitti}>{`ORN kart al ${kod}`}</button> } as never);
});
afterEach(() => {
  cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); tabloTercihleriniSifirla(); pdf.indir.mockClear(); vi.mocked(csvIndir).mockClear();
  firmaLogoParcalariniKur(null); malzemeLogoParcalariniKur(null);
});

describe('Satış siparişleri: eksik Logo belgesi listede (4763)', () => {
  it('belge siparişlerle aynı tabloda ayrılmış numarası, Logo no, firma ve eksiğiyle görünür; "Logo\'da eksik" sekmesi yoktur', async () => {
    const istekler = ac('/siparisler', FIYATLI);
    await screen.findByText('SS-2026-0070');
    const s = satir('SS-2026-0070');
    expect(s.getByText('Logo no: ORN-LS-701')).toBeTruthy();
    expect(s.getByText('ORN Musteri C')).toBeTruthy();
    expect(s.getByText('CORE\'da yok')).toBeTruthy();
    expect(s.getByText('2 malzeme, firma')).toBeTruthy();
    expect(s.getByText('Eksik belge')).toBeTruthy();
    expect(s.getByText('3 kalem')).toBeTruthy();
    expect(s.getByText('08.01.2027')).toBeTruthy();
    expect(screen.getByText('SS-2026-0011')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /Logo'da eksik/ })).toBeNull();
    // Belgenin sipariş kimliği yoktur: akış ve Logo rozeti yalnız gerçek sipariş için sorulur.
    await waitFor(() => expect(istekler.some((i) => i.yol === '/akis/siparis-asamalari?idler=11')).toBe(true));
    expect(istekler.some((i) => i.yol === '/logo/belge-durumlari?tur=satis-siparisi&id=11')).toBe(true);
  });

  it('eksiği olmayan listede Eksik sütunu çizilmez', async () => {
    ac('/siparisler', FIYATLI, { satirlar: [CORE] });
    await screen.findByText('SS-2026-0011');
    expect(screen.queryByRole('columnheader', { name: 'Eksik' })).toBeNull();
  });

  it('Logo\'da termini olmayan belgede "Termin yok" yazar; okunamayan belgede termin bilinmediğinden yazmaz', async () => {
    ac('/siparisler', FIYATLI, { satirlar: [{ ...LOGO, termin: null }] });
    await screen.findByText('SS-2026-0070');
    expect(satir('SS-2026-0070').getByText('Termin yok')).toBeTruthy();
    cleanup();
    ac('/siparisler', FIYATLI, { satirlar: [{ ...LOGO, termin: null, hal: 'okunamadi' }] });
    await screen.findByText('SS-2026-0070');
    expect(satir('SS-2026-0070').queryByText('Termin yok')).toBeNull();
    cleanup();
    ac('/siparisler/logo/701', FIYATLI, { belge: { siparisId: null, belge: { ...BELGE, termin: null } } });
    expect(await screen.findByText('Termin yok')).toBeTruthy();
  });
  it('eksiği yazılı olmayan belgede düğme belgenin halini söyler', async () => {
    ac('/siparisler', FIYATLI, { satirlar: [{ ...LOGO, hal: 'oneri', eksik: EKSIK_YOK }] });
    expect(await screen.findByRole('button', { name: 'SS-2026-0070 eksiği: Logo\'da öneri' })).toBeTruthy();
  });

  it('kalemleri açınca hangi kalemin eksik olduğu görünür', async () => {
    ac('/siparisler', FIYATLI);
    await screen.findByText('SS-2026-0070');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: SS-2026-0070/ }));
    expect(satir('ORN-K-1').getByText('CORE\'da yok')).toBeTruthy();
    expect(satir('ORN-K-3').queryByText('CORE\'da yok')).toBeNull();
  });

  it('satıra basınca belge kendi sayfasına, sipariş siparişe gider', async () => {
    ac('/siparisler', FIYATLI);
    fireEvent.click(await screen.findByText('SS-2026-0070'));
    await waitFor(() => expect(yer()).toBe('/siparisler/logo/701'));
  });

  it('çipler sayıyla görünür (boş küme yazılmaz); basınca küme sunucuya gider, yeniden basınca kalkar', async () => {
    const istekler = ac('/siparisler', FIYATLI);
    fireEvent.click(await screen.findByRole('button', { name: 'Eksiği olan 2' }));
    await waitFor(() => expect(listeIstegi(istekler)).toContain('kume=eksik'));
    expect(screen.getByRole('button', { name: 'Logo\'da öneri 1' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Çift sayım şüphesi/ })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Eksiği olan 2' }));
    await waitFor(() => expect(yer()).toBe('/siparisler'));
  });

  it('senkron öncesi çipi ayrı tabloyu açar: yalnız o küme istenir, liste ucuna küme gitmez; durum sekmesi listeye döndürür', async () => {
    const istekler = ac('/siparisler', FIYATLI);
    fireEvent.click(await screen.findByRole('button', { name: 'Senkron öncesi 4' }));
    expect(await screen.findByRole('table', { name: 'Senkron öncesi Logo siparişleri' })).toBeTruthy();
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/logo/ayna/liste?') && i.yol.includes('kume=gecmis'))).toBe(true));
    expect(screen.queryByRole('group', { name: 'Nedene göre süz' })).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/siparisler/birlesik?') && i.yol.includes('kume='))).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: 'Taslak' }));
    expect(await screen.findByRole('table', { name: 'Satış siparişleri' })).toBeTruthy();
    expect(yer()).toBe('/siparisler?durum=taslak');
  });

  it('senkron ayrıntısındaki düğme eksiği olanları süzer', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T09:00:00Z') });
    ac('/siparisler?durum=taslak', FIYATLI, { serit: { ...SERIT, sonTur: '2026-12-23T08:58:00Z' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Logo senkronu: açık, 3 bekliyor' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Logo senkronu' })).getByRole('button', { name: 'Eksiği olanları göster' }));
    await waitFor(() => expect(yer()).toBe('/siparisler?kume=eksik'));
  });

  it('Eksik hücresi tamamlama penceresini açar: nedenler, firma ve kart eylemleri; satır seçilmez, iş bitince belge ve liste yeniden okunur', async () => {
    const istekler = ac('/siparisler', FIYATLI);
    fireEvent.click(await screen.findByRole('button', { name: 'SS-2026-0070 eksiği: 2 malzeme, firma' }));
    const p = within(await screen.findByRole('dialog', { name: 'SS-2026-0070 eksiği' }));
    expect(await p.findByText('ORN malzeme nedeni')).toBeTruthy();
    expect(yer()).toBe('/siparisler');
    expect(p.getByRole('button', { name: 'ORN firma al ORN-M-07' })).toBeTruthy();
    expect(p.getByRole('button', { name: 'ORN kart al ORN-K-2' })).toBeTruthy();
    expect(p.queryByRole('button', { name: 'ORN kart al ORN-K-3' })).toBeNull();
    const say = (yol: string) => istekler.filter((i) => i.yol.startsWith(yol)).length;
    for (const eylem of ['ORN kart al ORN-K-1', 'ORN firma al ORN-M-07']) {
      const once = [say('/siparisler/birlesik?'), say('/logo/ayna/satis-siparisi/701/belge')] as const;
      fireEvent.click(p.getByRole('button', { name: eylem }));
      await waitFor(() => { expect(say('/siparisler/birlesik?'), eylem).toBeGreaterThan(once[0]); expect(say('/logo/ayna/satis-siparisi/701/belge'), eylem).toBeGreaterThan(once[1]); });
    }
  });
  // Sunucu belgeyi sıradaki uyanışında değerlendirir; ilk okuma onu henüz görmeyebilir.
  it('kart eklenince belge 6 ve 15 saniye sonra yeniden okunur', async () => {
    const istekler = ac('/siparisler', FIYATLI);
    fireEvent.click(await screen.findByRole('button', { name: 'SS-2026-0070 eksiği: 2 malzeme, firma' }));
    const dugme = await within(await screen.findByRole('dialog', { name: 'SS-2026-0070 eksiği' })).findByRole('button', { name: 'ORN kart al ORN-K-1' });
    const say = () => istekler.filter((i) => i.yol.startsWith('/logo/ayna/satis-siparisi/701/belge')).length;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      const ilk = say();
      fireEvent.click(dugme);
      await waitFor(() => { expect(say()).toBe(ilk + 1); });
      for (const [i, ms] of [6_000, 9_000].entries()) {
        await act(() => vi.advanceTimersByTimeAsync(ms));
        await waitFor(() => { expect(say(), String(ms)).toBe(ilk + 2 + i); });
      }
    } finally { vi.useRealTimers(); }
  });

  it('pencere açıkken belge sipariş olduysa siparişe bağlantı verir', async () => {
    ac('/siparisler', FIYATLI, { belge: { siparisId: 12, belge: null } });
    fireEvent.click(await screen.findByRole('button', { name: /^SS-2026-0070 eksiği/ }));
    expect((await screen.findByRole('link', { name: 'Siparişi aç' })).getAttribute('href')).toBe('/siparisler/12');
  });

  it('PDF: belge "eksik" bilgisiyle basılır, bilinmeyen para birimi ve KDV uydurulmaz; satırı eksik sipariş de eksik basılır, tam sipariş basılmaz', async () => {
    ac('/siparisler', FIYATLI, { satirlar: [LOGO, KISMI] });
    fireEvent.click(await screen.findByRole('button', { name: 'SS-2026-0070 sipariş PDF' }));
    await waitFor(() => expect(pdf.indir).toHaveBeenCalledTimes(1));
    expect(pdf.indir.mock.calls[0]![0]).toMatchObject({ no: 'SS-2026-0070', firma: 'ORN Musteri C', eksik: '2 malzeme, firma', paraBirimi: '', kdvOrani: '', termin: '2027-01-08' });
    fireEvent.click(screen.getByRole('button', { name: 'SS-2026-0012 sipariş PDF' }));
    await waitFor(() => expect(pdf.indir).toHaveBeenCalledTimes(2));
    expect(pdf.indir.mock.calls[1]![0]).toMatchObject({ no: 'SS-2026-0012', eksik: '1 malzeme, 1 eklenecek satır' });
  });

  it('CSV bütün listeyi sayfa sayfa toplar; belge satırı eksiği ve haliyle yazılır', async () => {
    const istekler = ac('/siparisler?kume=eksik', FIYATLI, { satirlar: [LOGO, { ...CORE, termin: null }], ek: { toplam: 4, sayfaBoyu: 2 } });
    await screen.findByText('SS-2026-0070');
    const kok = screen.getByTitle('Tablo seçenekleri').closest('details')!;
    kok.open = true;
    fireEvent(kok, new Event('toggle'));
    fireEvent.click(screen.getByRole('button', { name: 'CSV dışa aktar' }));
    await waitFor(() => expect(csvIndir).toHaveBeenCalledTimes(1));
    const csvIstekleri = istekler.filter((i) => i.yol.startsWith('/siparisler/birlesik?') && i.yol.includes('sayfaBoyu=200')).map((i) => i.yol);
    expect(csvIstekleri.map((y) => [/sayfa=(\d+)/.exec(y)?.[1], y.includes('kume=eksik')])).toEqual([['1', true], ['2', true]]);
    const [, basliklar, satirlar] = vi.mocked(csvIndir).mock.calls[0]!;
    expect(satirlar).toHaveLength(4);
    const s = (ad: string) => satirlar[0]![basliklar.indexOf(ad)];
    expect([s('Sipariş'), s('Müşteri sipariş no'), s('Eksik'), s('Durum'), s('Kalem'), s('Termin')]).toEqual(['SS-2026-0070 (Logo ORN-LS-701)', 'ORN-PO-9', '2 malzeme, firma', 'Eksik belge', '3 kalem', '08.01.2027']);
    expect(satirlar[1]![basliklar.indexOf('Termin')]).toBe('');
  });

  it('fiyatı görmeyen belgede tutar ve birim fiyat sütununu görmez', async () => {
    ac('/siparisler', OKUR, { satirlar: [{ ...BELGE, kaynak: 'logo', net: null, kalemler: BELGE.kalemler.map((k) => ({ ...k, birimFiyat: null, tutar: null })) }] });
    await screen.findByText('SS-2026-0070');
    expect(screen.queryByRole('columnheader', { name: /Tutar|Birim fiyat/ })).toBeNull();
  });
});

describe('Logo belgesinin sayfası (4763)', () => {
  it('künye, nedenler ve kalemler; onay, sevk ve e-posta kapalıdır ve nedenini söyler, PDF açıktır', async () => {
    ac('/siparisler/logo/701', ONAYLAR);
    expect(await screen.findByRole('heading', { name: 'SS-2026-0070 · ORN Musteri C' })).toBeTruthy();
    expect(screen.getByText('Eksik: 2 malzeme, firma')).toBeTruthy();
    expect(screen.getByText('08.01.2027')).toBeTruthy();
    expect(screen.getByText('ORN firma nedeni')).toBeTruthy();
    for (const ad of ['Onayla', 'Sevk et', 'E-posta']) {
      const d = screen.getByRole('button', { name: ad });
      expect(d.getAttribute('aria-disabled')).toBe('true');
      expect(d.getAttribute('title')).toBe('Belge henüz sipariş değil; eksiği giderilince açılır.');
    }
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    await waitFor(() => expect(pdf.indir).toHaveBeenCalledTimes(1));
  });

  it('onaylayamayan Onayla düğmesini görmez; fiyatı görmeyene tutar kilitlidir', async () => {
    ac('/siparisler/logo/701', OKUR);
    await screen.findByRole('heading', { name: /SS-2026-0070/ });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sevk et' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
    expect(screen.queryByText('600,00')).toBeNull();
  });

  it('belge sipariş olduysa aynı adres siparişe yönlenir', async () => {
    ac('/siparisler/logo/701', OKUR, { belge: { siparisId: 12, belge: null } });
    await waitFor(() => expect(yer()).toBe('/siparisler/12'));
  });

  it('Logo\'da iptal edilen belgede tamamlama eylemi yoktur', async () => {
    ac('/siparisler/logo/701', ONAYLAR, { belge: { siparisId: null, belge: { ...BELGE, hal: 'iptal' } } });
    await screen.findByText('Logo\'da iptal edildi ya da silindi');
    expect(screen.queryByRole('button', { name: /ORN (firma|kart) al/ })).toBeNull();
  });

  it('senkron çalışmıyorsa eksiğin giderilmesinin yetmeyeceği yazılır', async () => {
    ac('/siparisler/logo/701', ONAYLAR, { serit: { ...SERIT, durum: 'kapali' } });
    expect(await screen.findByText(/Logo senkronu şu an çalışmıyor/)).toBeTruthy();
  });
});

describe('Siparişte olmayan Logo satırları (4763)', () => {
  it('onaylı siparişte onaylayabilen "Siparişe ekle" ile ekler; istek kimliği taşır ve sayfa tazelenir', async () => {
    const istekler = ac('/siparisler/12', ONAYLAR, { kalan: { fark: null, eksik: KALAN } });
    const b = within(await screen.findByRole('region', { name: 'Logo\'da kalan satırlar' }));
    expect(b.getByText('Logo ORN-LS-702: 2 satır bu siparişte yok')).toBeTruthy();
    expect([b.getAllByText('20 adet').length, b.getAllByText('10,00 EUR').length]).toEqual([2, 2]);
    const once = istekler.filter((i) => i.yol === '/siparisler/12').length;
    fireEvent.click(b.getByRole('button', { name: 'Siparişe ekle (1)' }));
    expect(await screen.findByText('1 satır SS-2026-0012 siparişine eklendi. 1 satır eksik kaldı.')).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual(['/logo/ayna/satis-siparisi/702/siparise-ekle']);
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/siparisler/12').length).toBeGreaterThan(once));
  });

  it('onaylayamayan düğmeyi görmez, kimin ekleyeceğini okur', async () => {
    ac('/siparisler/12', FIYATLI, { kalan: { fark: null, eksik: KALAN } });
    expect(await screen.findByText(/eksik giderilince siparişi onaylama yetkisi olan ekler/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Siparişe ekle/ })).toBeNull();
  });

  it('taslakta düğme yoktur (kendiliğinden eklenir); eklenecek satır yoksa onaylıda da yoktur', async () => {
    ac('/siparisler/12', ONAYLAR, { kalan: { fark: null, eksik: KALAN }, ayrinti: { ...AYRINTI, durum: 'taslak', onayZamani: null } });
    expect(await screen.findByText(/siparişe kendiliğinden eklenir/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Siparişe ekle/ })).toBeNull();
    cleanup();
    ac('/siparisler/12', ONAYLAR, { kalan: { fark: null, eksik: { ...KALAN, ozet: { ...KALAN.ozet, eklenecek: 0 } } } });
    await screen.findByRole('region', { name: 'Logo\'da kalan satırlar' });
    expect(screen.queryByRole('button', { name: /Siparişe ekle/ })).toBeNull();
  });

  it('5047: ayrıntıdaki Onay satırı onaylayanın adını da yazar; adı yoksa yalnız zaman', async () => {
    ac('/siparisler/12', ONAYLAR, { ayrinti: { ...AYRINTI, onaylayan: 'ORN Onaylayan' } });
    expect(await screen.findByText(/^ORN Onaylayan · .*2026/)).toBeTruthy();
    cleanup();
    ac('/siparisler/12', ONAYLAR, { ayrinti: { ...AYRINTI, onaylayan: null } });
    await screen.findByRole('heading', { name: /SS-2026-0012/ });
    expect(screen.queryByText(/ · .*2026/)).toBeNull();
  });

  it('eksiği olmayan siparişte bölüm çizilmez; kapanmış siparişte satır eklenmeyeceği yazılır', async () => {
    const istekler = ac('/siparisler/12', ONAYLAR);
    await screen.findByRole('heading', { name: /SS-2026-0012/ });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/logo/ayna/satis-siparisi/siparis/12/eksik')).toBe(true));
    expect(screen.queryByRole('region', { name: 'Logo\'da kalan satırlar' })).toBeNull();
    cleanup();
    ac('/siparisler/12', ONAYLAR, { kalan: { fark: null, eksik: KALAN }, ayrinti: { ...AYRINTI, durum: 'kapandi' } });
    expect(await screen.findByText(/Sipariş kapandığı için eklenmez/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Siparişe ekle|ORN kart al/ })).toBeNull();
  });

  it('onay penceresi eksik satırı söyler, onayı engellemez', async () => {
    ac('/siparisler/12', ONAYLAR, { kalan: { fark: null, eksik: KALAN }, ayrinti: { ...AYRINTI, durum: 'taslak', onayZamani: null } });
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    const p = within(await screen.findByRole('dialog', { name: 'Siparişi onayla' }));
    expect(await p.findByText(/Logo siparişinin 2 satırı eksiği yüzünden bu siparişte yok/)).toBeTruthy();
  });
});

describe('Terminsiz sipariş (4763 S3)', () => {
  const KALEM: SiparisAyrintisi['satirlar'][number] = {
    id: 1, sira: 1, malzemeNo: 5, malzemeKodu: 'ORN-K-9', malzemeAdi: 'ORN Mil', birim: 'adet', aciklamalar: [], miktar: '20.000', birimFiyat: '10.0000', tutar: '200.00', termin: null,
    aciklama: null, partiler: [], karsilama: 'uret', emreBagli: false, revizyon: null, eskiRevizyonGerekcesi: null, siparisBirimi: null,
  };
  it('listede "Termin yok" yazar ve eksiği "termin"dir; gecikme ya da kalan gün, bozuk tarih yazmaz', async () => {
    ac('/siparisler', FIYATLI, { satirlar: [{ ...CORE, termin: null, eksik: { ...EKSIK_YOK, termin: true } }] });
    await screen.findByText('SS-2026-0011');
    const s = satir('SS-2026-0011');
    expect(s.getByText('Termin yok')).toBeTruthy();
    expect(s.getByText('termin')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/gecikti|gün kaldı|NaN|null|Invalid|1970/);
  });

  it('sipariş sayfasında başlıkta ve kalemde "Termin yok"; kalemde "Sipariş termini" rozeti çıkmaz; kâğıtta termin satırı yoktur', async () => {
    ac('/siparisler/12', FIYATLI, { ayrinti: { ...AYRINTI, termin: null, satirlar: [KALEM] } });
    expect(await screen.findAllByText('Termin yok')).toHaveLength(2);
    expect(screen.queryByText('Sipariş termini')).toBeNull();
    expect(document.body.textContent).not.toMatch(/gecikti|gün kaldı|NaN|Invalid|1970/);
    expect(kayittanKagit({ ...AYRINTI, termin: null, satirlar: [KALEM] }, true)).toMatchObject({ termin: '', kalemler: [{ termin: null }] });
  });
});

describe('Sipariş açıldıktan sonra Logo\'da değişen (4763 S5)', () => {
  const FARK: NonNullable<SiparisinLogoEksigiCevabi['fark']> = {
    logoKayitNo: 702, logoNo: 'ORN-LS-702', okuma: '2026-12-20T08:00:00.000Z', iptal: null, paraBirimi: 'EUR', farklar: [
      { ref: 1, kod: 'ORN-K-9', alan: 'miktar', eski: '20.000', yeni: '1250.5' }, { ref: 1, kod: 'ORN-K-9', alan: 'termin', eski: null, yeni: '2027-01-15' },
      { ref: 1, kod: 'ORN-K-9', alan: 'fiyat', eski: null, yeni: null }, { ref: 2, kod: 'ORN-K-8', alan: 'satir', eski: null, yeni: 'eklendi' },
      { ref: null, kod: null, alan: 'durum', eski: null, yeni: 'oneri' },
    ],
  };
  const bolge = async () => within(await screen.findByRole('region', { name: 'Logo\'da değişenler' }));

  it('sipariş sayfasında neyin değiştiği alındığı ve şimdiki değeriyle yazılır; "Gördüm" okunan anı gönderir ve uyarı kalkar', async () => {
    let govde: unknown;
    ac('/siparisler/12', ONAYLAR, { kalan: { fark: FARK, eksik: null }, yazma: (yol, g) => {
      if (yol !== '/logo/ayna/satis-siparisi/siparis/12/fark-goruldu') return undefined;
      govde = g; return { fark: null, eksik: null };
    } });
    const b = await bolge();
    const satirlar = b.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((h) => h.textContent));
    expect(satirlar).toEqual([
      ['ORN-K-9', 'Miktar', '20', '1.250,5'], ['ORN-K-9', 'Termin', 'Termin yok', '15.01.2027'], ['ORN-K-9', 'Birim fiyat', 'Fiyat yetkisi gerekir', 'Fiyat yetkisi gerekir'],
      ['ORN-K-8', 'Satır', '—', 'Logo\'da eklendi'], ['Sipariş', 'Durum', '—', 'Öneri'],
    ]);
    fireEvent.click(b.getByRole('button', { name: 'Gördüm' }));
    expect(await screen.findByText('Uyarı kapatıldı; sipariş değişmedi.')).toBeTruthy();
    expect(govde).toEqual({ okuma: FARK.okuma });
  });

  it('yazamayan uyarıyı görür, "Gördüm"ü görmez; Logo\'da iptal edilenin nedeni yazılır', async () => {
    ac('/siparisler/12', FIYATLI, { kalan: { fark: { ...FARK, iptal: 'ORN iptal nedeni', farklar: [] }, eksik: KALAN } });
    const b = await bolge();
    expect(b.getByText('ORN iptal nedeni')).toBeTruthy();
    expect(b.queryByRole('button', { name: 'Gördüm' })).toBeNull();
    expect(screen.queryByText(/yalnız bu uyarıyı kapatır/)).toBeNull();
    expect(screen.getByRole('region', { name: 'Logo\'da kalan satırlar' })).toBeTruthy();
  });

  it('listede "Logo\'da değişti" yazar, basınca farkı gösteren pencere açılır; kâğıda EKSİK ibaresi yazdırmaz', async () => {
    const degisen: BirlesikSiparisSatiri = { ...CORE, id: 12, no: 'SS-2026-0012', eksik: { ...EKSIK_YOK, logodaDegisti: true } };
    ac('/siparisler', FIYATLI, { satirlar: [degisen, { ...KISMI, id: 13, no: 'SS-2026-0013', eksik: { ...EKSIK_YOK, malzeme: 1, logodaDegisti: true } }], kalan: { fark: FARK, eksik: null } });
    await screen.findByText('SS-2026-0012');
    expect(satir('SS-2026-0013').getByRole('button', { name: 'SS-2026-0013 eksiği: 1 malzeme · Logo\'da değişti' })).toBeTruthy();
    fireEvent.click(satir('SS-2026-0012').getByRole('button', { name: 'SS-2026-0012 sipariş PDF' }));
    await waitFor(() => expect(pdf.indir).toHaveBeenCalledTimes(1));
    expect((pdf.indir.mock.calls[0] as unknown as [{ eksik: string | null }])[0].eksik).toBeNull();
    fireEvent.click(satir('SS-2026-0012').getByRole('button', { name: 'SS-2026-0012 eksiği: Logo\'da değişti' }));
    const p = within(await screen.findByRole('dialog', { name: 'SS-2026-0012 eksiği' }));
    expect(await p.findByRole('region', { name: 'Logo\'da değişenler' })).toBeTruthy();
  });
});

describe('Çift sayım kararı (4763 S5)', () => {
  const SUPHELI: LogoBelgeAyrintisiCevabi = { siparisId: null, belge: { ...BELGE, hal: 'cift-sayim', eksik: EKSIK_YOK, nedenler: ['ORN şüphe'] } };
  const ADAYLAR = [{ siparisId: 31, no: 'SS-2026-0031', tarih: '2026-12-02', aciklama: 'ORN-PO-9' }, { siparisId: 32, no: 'SS-2026-0032', tarih: '2026-12-03', aciklama: null }];

  it('"Var olanla bağla" seçilen siparişe bağlar; seçilmeden düğme kapalıdır, bağın geri alınmadığı yazılır', async () => {
    const giden: [string, unknown][] = [];
    ac('/siparisler/logo/701', ONAYLAR, { belge: SUPHELI, adaylar: ADAYLAR, yazma: (yol, g) => { giden.push([yol, g]); return { coreId: 32, coreNo: 'SS-2026-0032' }; } });
    fireEvent.click(await screen.findByRole('button', { name: 'Var olanla bağla' }));
    const p = within(await screen.findByRole('dialog', { name: 'Logo ORN-LS-701: var olan siparişe bağla' }));
    const secim = await p.findByRole('combobox', { name: 'CORE siparişi' });
    expect(within(secim).getAllByRole('option').map((x) => x.textContent)).toEqual(['Seçin', 'SS-2026-0031 · 02.12.2026 · ORN-PO-9', 'SS-2026-0032 · 03.12.2026']);
    expect(p.getByText('Bu bağ geri alınmaz')).toBeTruthy();
    const bagla = p.getByRole<HTMLButtonElement>('button', { name: 'Bağla' });
    expect(bagla.disabled).toBe(true);
    fireEvent.change(secim, { target: { value: '32' } });
    fireEvent.click(bagla);
    expect(await screen.findByText('Logo ORN-LS-701, SS-2026-0032 siparişine bağlandı.')).toBeTruthy();
    expect(giden).toEqual([['/logo/ayna/satis-siparisi/701/bagla', { siparisId: 32 }]]);
  });

  it('"Yeni sipariş olarak al" önce sorar; bağlanacak sipariş yoksa söylenir', async () => {
    const giden: string[] = [];
    ac('/siparisler/logo/701', ONAYLAR, { belge: SUPHELI, yazma: (yol) => { giden.push(yol); return { coreId: 40, coreNo: 'SS-2026-0040', nedenler: [] }; } });
    fireEvent.click(await screen.findByRole('button', { name: 'Var olanla bağla' }));
    expect(await screen.findByText('Bu müşteri için Logo kaydı olmayan CORE siparişi yok.')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yeni sipariş olarak al' }));
    const p = within(await screen.findByRole('dialog', { name: 'Logo ORN-LS-701: yeni sipariş olarak al' }));
    expect(giden).toEqual([]);
    fireEvent.click(p.getByRole('button', { name: 'Yeni sipariş olarak al' }));
    expect(await screen.findByText('CORE satış siparişi açıldı: SS-2026-0040.')).toBeTruthy();
    expect(giden).toEqual(['/logo/ayna/satis-siparisi/701/yeni-siparis']);
  });

  it('karar yalnız çift sayım şüphesinde ve yazıp fiyatı görende çıkar', async () => {
    ac('/siparisler/logo/701', [...OKUR, 'siparisler.yaz'], { belge: SUPHELI });
    await screen.findByText('ORN şüphe');
    expect(screen.queryByRole('button', { name: 'Var olanla bağla' })).toBeNull();
    cleanup();
    ac('/siparisler/logo/701', ONAYLAR);
    await screen.findByText('ORN malzeme nedeni');
    expect(screen.queryByRole('button', { name: 'Var olanla bağla' })).toBeNull();
  });
});

describe('Seçili belgelerin malzemelerini ekle (4763 S5)', () => {
  it('yalnız "Eksiği olan" çipinde ve malzeme yazabilende; belgenin ve siparişin kodları birlikte gider', async () => {
    const gelen: (readonly string[])[] = [];
    malzemeLogoParcalariniKur({ TopluKalemler: ({ kodlar }: { kodlar: readonly string[] }) => { gelen.push(kodlar); return <p>ORN toplu pencere</p>; } } as never);
    ac('/siparisler?kume=eksik', ONAYLAR, { satirlar: [LOGO, KISMI] });
    await screen.findByText('SS-2026-0070');
    expect(screen.queryByRole('checkbox', { name: 'Tümünü seç' })).toBeNull();
    cleanup();
    ac('/siparisler', [...ONAYLAR, 'malzemeler.yaz'], { satirlar: [LOGO, KISMI] });
    await screen.findByText('SS-2026-0070');
    expect(screen.queryByRole('checkbox', { name: 'Tümünü seç' })).toBeNull();
    cleanup();
    ac('/siparisler?kume=eksik', [...ONAYLAR, 'malzemeler.yaz'], { satirlar: [LOGO, KISMI], kalan: { fark: null, eksik: KALAN } });
    await screen.findByText('SS-2026-0070');
    for (const no of ['SS-2026-0070', 'SS-2026-0012']) fireEvent.click(satir(no).getByRole('checkbox', { name: /^Seç: / }));
    fireEvent.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Malzemeleri ekle' }));
    expect(await screen.findByText('ORN toplu pencere')).toBeTruthy();
    expect(gelen[0]).toEqual(['ORN-K-1', 'ORN-K-2', 'ORN-K-4']);
  });
});

describe('5050: kaydın içinde kaynak', () => {
  it.each([[true, 1], [false, 0]])('Logo\'dan alınmış sipariş (%s) başlıkta işaretli', async (logodanAlindi, sayi) => {
    ac('/siparisler/12', FIYATLI, { ayrinti: { ...AYRINTI, logodanAlindi } });
    await screen.findAllByText(/SS-2026-0012/);
    expect(screen.queryAllByText("Logo'dan")).toHaveLength(sayi);
  });
  it('henüz sipariş olmamış Logo belgesi de aynı işareti taşır', async () => {
    ac('/siparisler/logo/701', FIYATLI);
    expect(await screen.findByText("Logo'dan")).toBeTruthy();
  });
});
