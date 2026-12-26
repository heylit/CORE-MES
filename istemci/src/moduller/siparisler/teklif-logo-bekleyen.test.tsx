import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { LogoAynaListesiCevabi, LogoOtomatikAlmaCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { BirlesikTeklifCevabi, BirlesikTeklifSatiri, LogoBagAdaylariCevabi, LogoBekleyenBelge, LogoBelgeAyrintisiCevabi, SiparisinLogoEksigiCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import type { TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { firmaLogoParcalariniKur } from '../../ortak/arayuz/firma-logo-yuvasi.tsx';
import { malzemeLogoParcalariniKur } from '../../ortak/arayuz/malzeme-logo-yuvasi.tsx';
import { sahteHesap } from '../../ortak/veri/gorunum-test-ortak.ts';
import { tabloTercihleriniSifirla } from '../../ortak/veri/tablo-tercihi.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { rotalar } from './rotalar.tsx';

vi.mock('../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));

// 4763 S6: Logo'dan gelip eksiği yüzünden teklif olmamış belge teklif listesinde numarasıyla görünür ve orada tamamlanır. Veri ORN-.
const OKUR: Islem[] = ['sayfa.siparisler', 'siparisler.oku'];
const FIYATLI: Islem[] = [...OKUR, 'siparisler.fiyat-oku'];
const YAZAR: Islem[] = [...FIYATLI, 'siparisler.yaz'];
const EKSIK_YOK = { malzeme: 0, satir: 0, eklenecek: 0, fiyat: 0, firma: false, termin: false, diger: false, logodaDegisti: false };
const BELGE: LogoBekleyenBelge = {
  logoKayitNo: 801, no: 'TK-2026-0070', logoNo: 'ORN-LK-801', tarih: '2026-12-20', termin: '2027-01-08', hal: 'eksik', eksik: { ...EKSIK_YOK, firma: true },
  nedenler: ['ORN firma nedeni'], cariKodu: 'ORN-M-07', cariAdi: 'ORN Musteri C', coreFirma: null, musteriSiparisNo: null, net: '600.00', paraBirimi: 'TRY',
  kalemler: [{ kod: 'ORN-K-1', ad: 'ORN mil', miktar: '20.000', birim: 'adet', birimFiyat: '30.00', tutar: '600.00', eksik: null }],
};
const CORE: BirlesikTeklifSatiri = {
  id: 11, no: 'TK-2026-0011', baslik: 'ORN teklif konusu', durum: 'verildi', firmaId: 7, firmaAd: 'ORN Musteri A', firmaKodu: null, istenenTarih: '2027-02-01',
  sonSurumNo: 1, olusturma: '2026-12-01T09:00:00+03:00', arsiv: null, surum: 1, kaynak: 'core', eksik: null,
} as unknown as BirlesikTeklifSatiri;
const DEGISEN = { ...CORE, id: 12, no: 'TK-2026-0012', eksik: { ...EKSIK_YOK, logodaDegisti: true } } as BirlesikTeklifSatiri;
const LOGO: BirlesikTeklifSatiri = { ...BELGE, kaynak: 'logo' };
const FARK: SiparisinLogoEksigiCevabi = {
  eksik: null, fark: { logoKayitNo: 802, logoNo: 'ORN-LK-802', okuma: '2026-12-22T09:00:00.000Z', iptal: null, paraBirimi: 'TRY', farklar: [{ ref: 5, kod: 'ORN-K-9', alan: 'miktar', eski: '5', yeni: '8' }] },
};
const TEKLIF = {
  id: 12, no: 'TK-2026-0012', durum: 'verildi', firmaId: 7, firmaAd: 'ORN Musteri A', firmaKodu: null, baslik: 'ORN teklif konusu', paraBirimi: 'TRY',
  istenenTarih: null, aciklama: null, not: null, kabulSurumu: null, siparisId: null, sonSurumNo: null,
  olusturma: '2026-12-01T09:00:00+03:00', guncelleme: null, surum: 1, olusturanId: 1, arsiv: null, rfqId: null, rfqNo: null,
  siparisteSurumNo: null, kdvSecenekleri: { oranlar: ['20.00'], genel: '20.00' }, satirlar: [], surumler: [], proje: null,
} satisfies TeklifAyrintisi;
const SERIT: LogoOtomatikAlmaCevabi = {
  durum: 'calisiyor', sonTur: '2026-12-23T08:58:00Z', acanKisi: null, durduNedeni: null, bugunAlinan: 0, alinamayanSayisi: 3, alinamayanlar: [], sonAlinanlar: [],
};
const ESKI: LogoAynaListesiCevabi['satirlar'][number] = {
  logoKayitNo: 601, logoNo: 'ORN-LK-601', tarih: '2026-11-02', cariKodu: 'ORN-M-07', firmaAdi: 'ORN Musteri C', coreFirma: null, durum: 'salt', nedenler: [],
  sonDeneme: '2026-12-12T08:00:00Z', net: null, paraBirimi: null, satirlar: [], gecmis: true,
};
const yanit = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });
function Yer() { const l = useLocation(); return <p data-testid="yer" hidden>{l.pathname + l.search}</p>; }
const yer = () => screen.getByTestId('yer').textContent;

function ac(adres: string, islemler: Islem[], k: { satirlar?: BirlesikTeklifSatiri[]; belge?: LogoBelgeAyrintisiCevabi; teklif?: TeklifAyrintisi } = {}) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string, o?: RequestInit) => {
    const yol = a.replace('/api', '');
    istekler.push(`${o?.method ?? 'GET'} ${yol}`);
    if (yol === '/oturum') return yanit({ kullanici: { id: 1, ad: 'ORN Kişi', islemler } } satisfies OturumCevabi);
    if (yol.startsWith('/siparisler/teklifler/birlesik?')) {
      const satirlar = k.satirlar ?? [LOGO, CORE];
      return yanit({
        satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50, kumeler: [{ deger: 'eksik', sayi: 2 }, { deger: 'cift-sayim', sayi: 0 }], senkronOncesi: 4,
      } satisfies BirlesikTeklifCevabi);
    }
    if (yol === '/logo/ayna/satis-teklifi/801/bag-adaylari') return yanit({ adaylar: [] } satisfies LogoBagAdaylariCevabi);
    if (yol === '/logo/ayna/satis-teklifi/801/belge') return yanit(k.belge ?? { siparisId: null, belge: BELGE });
    if (/^\/logo\/ayna\/satis-teklifi\/siparis\/\d+\/eksik$/.test(yol)) return yanit(FARK);
    if (yol === '/siparisler/teklifler/12') return yanit(k.teklif ?? TEKLIF);
    if (yol === '/logo/ayna?tur=satis-teklifi') return yanit(SERIT);
    if (yol.startsWith('/logo/ayna/liste?')) return yanit({ satirlar: [ESKI], toplam: 1, sayfa: 1, sayfaBoyu: 25 } satisfies LogoAynaListesiCevabi);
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
const satir = (no: string) => within(screen.getAllByRole('row').find((r) => r.textContent?.includes(no))!);
const listeIstegi = (l: string[]) => l.filter((i) => i.includes('/siparisler/teklifler/birlesik?')).at(-1)!;

beforeEach(() => {
  vi.mocked(csvIndir).mockClear();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T09:00:00Z') });
  firmaLogoParcalariniKur({
    useArama: () => ({ secenekler: [], ileti: null, araniyor: false }), AlmaPenceresi: () => null,
    CariEylemleri: ({ kod, bitti }) => <button type="button" onClick={() => { bitti?.({ id: 7, kod: null, ad: 'ORN' }); }}>{`ORN firma al ${kod}`}</button>,
  });
});
afterEach(() => {
  cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); tabloTercihleriniSifirla(); firmaLogoParcalariniKur(null); malzemeLogoParcalariniKur(null);
});

describe('Teklifler: eksik Logo teklifi listede (4763 S6)', () => {
  it('belge tekliflerle aynı tabloda numarası, Logo no, firma, termin ve eksiğiyle; "Logo\'da eksik" sekmesi ve belgede PDF düğmesi yok', async () => {
    const istekler = ac('/siparisler/teklifler', FIYATLI);
    await screen.findByText('TK-2026-0070');
    const s = satir('TK-2026-0070');
    expect(s.getByText('Logo no: ORN-LK-801')).toBeTruthy();
    expect(s.getByText('ORN Musteri C')).toBeTruthy();
    expect(s.getByText('CORE\'da yok')).toBeTruthy();
    expect(s.getByText('Eksik belge')).toBeTruthy();
    expect(s.getByText('08.01.2027')).toBeTruthy();
    expect(s.getByText('20.12.2026')).toBeTruthy();
    expect(s.getByRole('button', { name: 'TK-2026-0070 eksiği: firma' })).toBeTruthy();
    expect(s.queryByRole('button', { name: /teklif formu PDF/ })).toBeNull();
    expect(satir('TK-2026-0011').getByRole('button', { name: 'TK-2026-0011 teklif formu PDF' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /Logo'da eksik/ })).toBeNull();
    // Belgenin teklif kimliği yoktur: Logo rozeti yalnız gerçek teklif için sorulur.
    await waitFor(() => expect(istekler).toContain('GET /logo/belge-durumlari?tur=teklif&id=11'));
  });

  it('fiyatı görmeyende teklif formu PDF sütunu yoktur', async () => {
    ac('/siparisler/teklifler', OKUR);
    await screen.findByText('TK-2026-0011');
    expect(screen.queryByRole('button', { name: /teklif formu PDF/ })).toBeNull();
  });

  it('teslim tarihi olmayan belgede "Termin yok" eksiği yazılmaz, tekliflerdeki gibi boştur', async () => {
    const TERMINSIZ = { ...BELGE, termin: null };
    ac('/siparisler/teklifler', FIYATLI, { satirlar: [{ ...TERMINSIZ, kaynak: 'logo' }] });
    await screen.findByText('TK-2026-0070');
    expect(screen.queryByText('Termin yok')).toBeNull();
    cleanup();
    ac('/siparisler/teklifler/logo/801', FIYATLI, { belge: { siparisId: null, belge: TERMINSIZ } });
    await screen.findByRole('heading', { name: /TK-2026-0070/ });
    expect(screen.queryByText('Termin yok')).toBeNull();
  });

  it('kayıtlı görünüm basılı çipi de saklar', async () => {
    const istekler = ac('/siparisler/teklifler?kume=eksik', FIYATLI);
    sahteHesap().kur(fetch);
    await screen.findByText('TK-2026-0070');
    fireEvent.click(within(screen.getByRole('group', { name: 'Tablo seçenekleri' })).getByRole('button', { name: 'Görünümü kaydet' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Teklifler: kayıtlı görünümler' })).getByRole('button', { name: /Görünümü kaydet/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Görünüm adı' }), { target: { value: 'ORN eksikler' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await screen.findByRole('button', { name: 'ORN eksikler' });
    fireEvent.click(await screen.findByRole('button', { name: 'Varsayılan' }));
    await waitFor(() => expect(listeIstegi(istekler)).not.toContain('kume='));
    fireEvent.click(screen.getByRole('button', { name: 'ORN eksikler' }));
    await waitFor(() => expect(listeIstegi(istekler)).toContain('kume=eksik'));
  });

  it('CSV belgeyi ve eksikleri de taşır', async () => {
    ac('/siparisler/teklifler', FIYATLI, { satirlar: [LOGO, DEGISEN] });
    await screen.findByText('TK-2026-0070');
    fireEvent.click(within(screen.getByRole('group', { name: 'Tablo seçenekleri' })).getByRole('button', { name: /CSV/ }));
    await waitFor(() => expect(csvIndir).toHaveBeenCalled());
    const [, basliklar, satirlar] = vi.mocked(csvIndir).mock.calls[0]! as [string, string[], string[][]];
    const deger = (n: number, ad: string) => satirlar[n]![basliklar.indexOf(ad)];
    expect([deger(0, 'Eksik'), deger(1, 'Eksik'), deger(0, 'İstenen teslim')]).toEqual(['firma', 'Logo\'da değişti', '08.01.2027']);
  });

  it('eksiği olmayan listede Eksik sütunu çizilmez', async () => {
    ac('/siparisler/teklifler', FIYATLI, { satirlar: [CORE] });
    await screen.findByText('TK-2026-0011');
    expect(screen.queryByRole('columnheader', { name: 'Eksik' })).toBeNull();
  });

  it('çipe basınca küme sunucuya gider, yeniden basınca kalkar; senkron öncesi ayrı tablodur, almayı yalnız yazan görür', async () => {
    const istekler = ac('/siparisler/teklifler', YAZAR);
    fireEvent.click(await screen.findByRole('button', { name: 'Eksiği olan 2' }));
    await waitFor(() => expect(listeIstegi(istekler)).toContain('kume=eksik'));
    expect(screen.queryByRole('button', { name: /Çift sayım şüphesi/ })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Eksiği olan 2' }));
    await waitFor(() => expect(yer()).toBe('/siparisler/teklifler'));
    fireEvent.click(await screen.findByRole('button', { name: 'Senkron öncesi 4' }));
    const tablo = await screen.findByRole('table', { name: 'Senkron öncesi Logo teklifleri' });
    expect(await within(tablo).findByRole('button', { name: "Teklifi CORE'a al" })).toBeTruthy();
    expect(istekler.some((i) => i.includes('/birlesik?') && i.includes('kume=gecmis'))).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: 'Müşteride' }));
    expect(await screen.findByRole('table', { name: 'Teklifler' })).toBeTruthy();
    cleanup();
    // Almak teklifi yazmayı da fiyatını görmeyi de ister.
    for (const islemler of [FIYATLI, [...OKUR, 'siparisler.yaz'] satisfies Islem[]]) {
      ac('/siparisler/teklifler?kume=gecmis', islemler);
      expect(await screen.findByText('ORN-LK-601')).toBeTruthy();
      expect(screen.queryByRole('button', { name: "Teklifi CORE'a al" })).toBeNull();
      cleanup();
    }
  });

  it('seçili çipin karşılığı kalmasa da çip durur; kişi neyi süzdüğünü görür', async () => {
    ac('/siparisler/teklifler?kume=cift-sayim', FIYATLI);
    expect((await screen.findByRole('button', { name: 'Çift sayım şüphesi 0' })).getAttribute('aria-pressed')).toBe('true');
  });

  it('sonucu belli olan teklifte Logo değişikliği uyarı değil bilgidir', async () => {
    ac('/siparisler/teklifler', YAZAR, { satirlar: [{ ...DEGISEN, durum: 'red' } as BirlesikTeklifSatiri] });
    fireEvent.click(await screen.findByRole('button', { name: 'TK-2026-0012 eksiği: Logo\'da değişti' }));
    const uyari = await within(await screen.findByRole('dialog', { name: 'TK-2026-0012 eksiği' })).findByText(/teklif açıldıktan sonra Logo'da değişti/);
    expect(uyari.closest('.tc-bant')?.className).toContain('tc-bant-bilgi');
  });

  it('senkron ayrıntısı bekleyeni teklif diye söyler; düğmesi eksiği olanları süzer', async () => {
    ac('/siparisler/teklifler?durum=verildi', FIYATLI);
    fireEvent.click(await screen.findByRole('button', { name: 'Logo senkronu: açık, 3 bekliyor' }));
    const p = within(await screen.findByRole('dialog', { name: 'Logo senkronu' }));
    expect(p.getByText(/kendiliğinden teklif olur/)).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Eksiği olanları göster' }));
    await waitFor(() => expect(yer()).toBe('/siparisler/teklifler?kume=eksik'));
  });

  it('eksik düğmesi satırı açmadan pencereyi açar; firma alınınca teklif listesi tazelenir', async () => {
    const istekler = ac('/siparisler/teklifler', YAZAR);
    fireEvent.click(await screen.findByRole('button', { name: 'TK-2026-0070 eksiği: firma' }));
    const p = within(await screen.findByRole('dialog', { name: 'TK-2026-0070 eksiği' }));
    expect(await p.findByText('Eksiği var, henüz teklif değil')).toBeTruthy();
    expect(p.getByText(/aynı numarayla teklif olur/)).toBeTruthy();
    expect(p.queryByText(/sipariş/i)).toBeNull();
    expect(yer()).toBe('/siparisler/teklifler');
    const once = istekler.filter((i) => i.includes('/birlesik?')).length;
    fireEvent.click(p.getByRole('button', { name: 'ORN firma al ORN-M-07' }));
    await waitFor(() => expect(istekler.filter((i) => i.includes('/birlesik?')).length).toBeGreaterThan(once));
    fireEvent.click(p.getByRole('button', { name: 'Belgeyi aç' }));
    await waitFor(() => expect(yer()).toBe('/siparisler/teklifler/logo/801'));
  });

  it('pencere açıkken belge teklif olduysa teklife bağlantı verir', async () => {
    ac('/siparisler/teklifler', FIYATLI, { belge: { siparisId: 44, belge: null } });
    fireEvent.click(await screen.findByRole('button', { name: 'TK-2026-0070 eksiği: firma' }));
    const p = within(await screen.findByRole('dialog', { name: 'TK-2026-0070 eksiği' }));
    expect((await p.findByRole('link', { name: 'Teklifi aç' })).getAttribute('href')).toBe('/siparisler/teklifler/44');
    expect(p.getByText(/Bu belge artık CORE teklifi/)).toBeTruthy();
  });

  it('Logo\'da değişen teklifin kendi sayfasında da fark yazar', async () => {
    ac('/siparisler/teklifler/12', OKUR);
    expect(await screen.findByText(/^Logo ORN-LK-802: teklif açıldıktan sonra Logo'da değişti/, undefined, { timeout: 5000 })).toBeTruthy();
    expect(screen.getAllByText(/ORN-K-9/).length).toBeGreaterThan(0);
  });
  it('Logo\'da değişen teklif listede işaretlidir; pencerede fark yazar, teklif kendiliğinden değişmez', async () => {
    ac('/siparisler/teklifler', YAZAR, { satirlar: [DEGISEN] });
    fireEvent.click(await screen.findByRole('button', { name: 'TK-2026-0012 eksiği: Logo\'da değişti' }));
    const p = within(await screen.findByRole('dialog', { name: 'TK-2026-0012 eksiği' }));
    const uyari = await p.findByText(/teklif açıldıktan sonra Logo'da değişti/);
    expect(uyari.closest('.tc-bant')?.className).toContain('tc-bant-uyari');
    expect(p.getByText(/CORE teklifi kendiliğinden değiştirilmedi/)).toBeTruthy();
    expect(p.getByRole('button', { name: 'Teklifi aç' })).toBeTruthy();
  });
});

describe('Logo teklifinin belge sayfası (4763 S6)', () => {
  it('eksiği ve kalemleri gösterir; PDF, e-posta, sevk ve onay düğmesi yok; geri tekliflere döner', async () => {
    ac('/siparisler/teklifler/logo/801', YAZAR);
    expect(await screen.findByRole('heading', { name: /TK-2026-0070/ })).toBeTruthy();
    expect(screen.getByText('Eksik: firma')).toBeTruthy();
    expect(screen.getByText('Teklif tarihi')).toBeTruthy();
    expect(screen.getByText('ORN firma nedeni')).toBeTruthy();
    for (const ad of ['PDF', 'E-posta', 'Sevk et', 'Onayla']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tekliflere dön' }));
    await waitFor(() => expect(yer()).toBe('/siparisler/teklifler'));
  });

  it('teklif açıldıysa aynı adres teklife yönlenir; fiyatı görmeyende tutar kilitli', async () => {
    ac('/siparisler/teklifler/logo/801', FIYATLI, { belge: { siparisId: 44, belge: null } });
    await waitFor(() => expect(yer()).toBe('/siparisler/teklifler/44'));
    cleanup();
    ac('/siparisler/teklifler/logo/801', OKUR, { belge: { siparisId: null, belge: { ...BELGE, net: null } } });
    await screen.findByRole('heading', { name: /TK-2026-0070/ });
    expect(screen.queryByText(/600/)).toBeNull();
  });
});

describe('5050: teklifin içinde kaynak', () => {
  it.each([[true, 1], [false, 0]])('Logo\'dan alınmış teklif (%s) başlıkta işaretli', async (logodanAlindi, sayi) => {
    ac('/siparisler/teklifler/12', FIYATLI, { teklif: { ...TEKLIF, logodanAlindi } });
    await screen.findAllByText(/TK-2026-0012/);
    expect(screen.queryAllByText("Logo'dan")).toHaveLength(sayi);
  });
});
