import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LogoOtomatikAlmaCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { LogoBekleyenBelge, LogoBekleyenlerCevabi, LogoBelgeAyrintisiCevabi, SiparisinLogoEksigiCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { firmaLogoParcalariniKur } from '../../../ortak/arayuz/firma-logo-yuvasi.tsx';
import { malzemeLogoParcalariniKur } from '../../../ortak/arayuz/malzeme-logo-yuvasi.tsx';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { csvIndir } from '../../../ortak/veri/csv.ts';
import { tabloTercihleriniSifirla } from '../../../ortak/veri/tablo-tercihi.ts';
import { DEFAULT_SETTINGS } from '../merkez/constants.ts';
import { S, V, bump } from '../merkez/store.ts';
import type * as StoreModulu from '../merkez/store.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import type * as UiModulu from '../merkez/ui.ts';
import { setFiyatKilidi } from '../merkez/util.ts';
import { siparisListesi } from '../merkez/calc.ts';
import { KopruBelgePenceresi } from './KopruBelgePenceresi.tsx';
import { SiparisSayfasi } from './SiparisSayfasi.tsx';
import { Siparisler } from './Siparisler.tsx';

// 4763 S4: Logo'dan gelip eksiği yüzünden sipariş olmamış satın alma belgesi siparişlerle aynı tabloda görünür ve orada tamamlanır. Veri ORN-.
const cagri = vi.hoisted(() => ({ yenile: vi.fn(async () => undefined), iletiler: [] as string[] }));
vi.mock('../merkez/store.ts', async (asil) => ({ ...(await asil<typeof StoreModulu>()), yenile: cagri.yenile }));
vi.mock('../merkez/ui.ts', async (asil) => ({ ...(await asil<typeof UiModulu>()), toast: (m: string) => { cagri.iletiler.push(m); } }));
vi.mock('../../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));

const LOGODAN = { durum: 'gonderildi', kayitNo: '405', hata: null, iptalDurumu: null, iptalHata: null, guncellemeDurumu: null, guncellemeHata: null, kapatmaDurumu: null, kapatmaHata: null,
  bekletmeIstegi: null, bekletmeDurumu: null, bekletmeHata: null, logodanAlindi: true };
function siparisli(id: string, no: string, siparisId: number, ek: Record<string, unknown> = {}): PurchaseRequest {
  return {
    id, no: `ST-${id}`, title: `ORN talep ${id}`, department: '', requester: '', priority: 'normal', needDate: '', notes: '', status: 'ordered', projeId: null,
    items: [{ id: `${id}-k1`, materialId: null, name: 'ORN-MIL-20', spec: '', qty: 12, unit: 'adet' }],
    rfqs: [], log: [], createdAt: Date.now(),
    quotes: [{ id: `q${id}`, supplierId: '5', supplierName: '', date: '2026-11-20', validUntil: '', currency: 'TRY', fxRate: null, prices: { [`${id}-k1`]: 10 }, discountPct: 0,
      shipping: 0, otherCost: 0, deliveryTerm: '', deliveryIncluded: true, leadDays: null, payDays: 30, advancePct: 0, warrantyMonths: null, compliant: true, note: '' }],
    award: {
      mode: 'single', quoteId: `q${id}`, reason: '', by: '', decidedAt: '2026-11-20', orderNo: no, orderDate: '2026-11-21', expectedDate: '2099-12-20',
      lines: [{ id: siparisId, itemId: `${id}-k1`, quoteId: `q${id}`, qty: 12, unit: 'adet', received: null }], siparisId, grup: null, ...ek,
    },
  } as unknown as PurchaseRequest;
}
const EKSIK_YOK = { malzeme: 0, satir: 0, eklenecek: 0, fiyat: 0, firma: false, termin: false, diger: false, logodaDegisti: false };
const kalem = (kod: string, eksik: string | null) => ({ kod, ad: `ORN ${kod}`, miktar: '20.000', birim: 'adet', birimFiyat: '10.00', tutar: '200.00', eksik });
const BELGE: LogoBekleyenBelge = {
  logoKayitNo: 701, no: 'ORN-SA-0070', logoNo: 'ORN-LSA-701', tarih: '2026-12-20', termin: '2099-12-08', hal: 'eksik', eksik: { ...EKSIK_YOK, malzeme: 1, firma: true },
  nedenler: ['ORN firma nedeni'], cariKodu: 'ORN-T-07', cariAdi: 'ORN Tedarikçi C', coreFirma: null, musteriSiparisNo: null, net: '400.00', paraBirimi: 'TRY',
  kalemler: [kalem('ORN-K-1', 'CORE\'da yok'), kalem('ORN-K-2', null)],
};
const ONERI: LogoBekleyenBelge = { ...BELGE, logoKayitNo: 702, no: 'ORN-SA-0071', logoNo: 'ORN-LSA-702', hal: 'oneri', eksik: EKSIK_YOK, coreFirma: { id: 5, ad: 'ORN Tedarikçi A' }, kalemler: [kalem('ORN-K-3', null)] };
const IPTAL: LogoBekleyenBelge = { ...ONERI, logoKayitNo: 703, no: 'ORN-SA-0072', logoNo: 'ORN-LSA-703', hal: 'iptal' };
const BEKLEYENLER: LogoBekleyenlerCevabi = { belgeler: [BELGE, ONERI, IPTAL], senkronOncesi: 0, eksikler: [{ siparisId: 12, eksik: { ...EKSIK_YOK, malzeme: 1, eklenecek: 1 } }] };
const KALAN: NonNullable<SiparisinLogoEksigiCevabi['eksik']> = {
  logoKayitNo: 405, logoNo: 'ORN-LSA-405', paraBirimi: 'TRY', ozet: { ...EKSIK_YOK, malzeme: 2 }, nedenler: ['ORN kalan nedeni'], satirlar: [kalem('ORN-K-8', 'CORE\'da yok'), kalem('ORN-K-9', 'CORE\'da yok')],
};
const SERIT: LogoOtomatikAlmaCevabi = { durum: 'calisiyor', sonTur: null, acanKisi: null, durduNedeni: null, bugunAlinan: 0, alinamayanSayisi: 3, alinamayanlar: [], sonAlinanlar: [] };

let bekleyenler: LogoBekleyenlerCevabi | null = BEKLEYENLER;
let kalan: SiparisinLogoEksigiCevabi = { fark: null, eksik: KALAN };
let belge: LogoBelgeAyrintisiCevabi = { siparisId: null, belge: BELGE };
function ac(ekran: 'liste' | 'sayfa' | 'kopru' = 'liste', adres = '/satin-alma/siparisler', islemler: readonly string[] = ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.fiyat-oku']) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler });
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    const yol = a.replace('/api', '');
    const yanit = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });
    if (yol === '/logo/ayna/satin-alma-siparisi/bekleyenler') return bekleyenler === null ? yanit({ kod: 'HATA', mesaj: 'ORN hata' }, 500) : yanit(bekleyenler);
    if (yol === '/logo/ayna/satin-alma-siparisi/701/belge') return yanit(belge);
    if (yol === '/logo/ayna/satin-alma-siparisi/siparis/12/eksik') return yanit(kalan satisfies SiparisinLogoEksigiCevabi);
    if (yol === '/logo/ayna?tur=satin-alma-siparisi') return yanit(SERIT);
    return yanit({});
  }));
  const r = S.requests['b']!;
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}>
      {ekran === 'liste' ? <Siparisler /> : ekran === 'kopru' ? <KopruBelgePenceresi istek={{ tur: 'siparis-emri', talepId: 'b', firmaId: 5, firma: 'ORN Tedarikçi A' }} kapat={() => undefined} /> : <SiparisSayfasi r={r} s={siparisListesi().find((x) => x.talepId === 'b')!} />}<Yer />
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return istemci;
}
function Yer() { const l = useLocation(); return <p data-testid="yer" hidden>{l.search}</p>; }
const yer = () => screen.getByTestId('yer').textContent;
const satir = (no: string) => within(screen.getAllByRole('row').find((r) => r.textContent.includes(no))!);
const cip = (ad: RegExp) => screen.getByRole('button', { name: ad });

beforeEach(() => {
  document.body.innerHTML = '<main id="main"></main>';
  kalan = { fark: null, eksik: KALAN }; bekleyenler = BEKLEYENLER; belge = { siparisId: null, belge: BELGE };
  S.requests = Object.fromEntries([siparisli('a', 'ORN-SP-1', 11), siparisli('b', 'ORN-SP-2', 12, { logo: LOGODAN })].map((r) => [r.id, r]));
  S.materials = {}; S.suppliers = { 5: { id: '5', name: 'ORN Tedarikçi A' } as never }; S.settings = { ...DEFAULT_SETTINGS };
  V.status = 'all'; V.view = 'list'; V.sort = ''; V.dir = 1; V.prio = ''; V.dept = ''; V.q = '';
  bump();
  firmaLogoParcalariniKur({
    useArama: () => ({ secenekler: [], ileti: null, araniyor: false }), AlmaPenceresi: () => null,
    CariEylemleri: ({ kod, tur }) => <button type="button">{`ORN firma al ${kod} ${tur}`}</button>,
  });
  malzemeLogoParcalariniKur({ KalemEylemleri: ({ kod }: { kod: string }) => <button type="button">{`ORN kart al ${kod}`}</button> } as never);
});
afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); tabloTercihleriniSifirla(); localStorage.clear(); setFiyatKilidi(false);
  cagri.yenile.mockClear(); cagri.iletiler.length = 0; vi.mocked(csvIndir).mockClear();
  firmaLogoParcalariniKur(null); malzemeLogoParcalariniKur(null);
});

describe('Satın alma siparişleri: eksik Logo belgesi listede (4763 S4)', () => {
  it('belge siparişlerle aynı tabloda numarası, Logo no, tedarikçi ve eksiğiyle görünür; iptal olan yalnız Tümü\'nde', async () => {
    ac();
    await screen.findByText('ORN-SA-0070');
    const s = satir('ORN-SA-0070');
    for (const m of ['Logo no: ORN-LSA-701', 'ORN Tedarikçi C', 'CORE\'da yok', '1 malzeme, firma', 'Eksik belge', '2 kalem', '08.12.2099']) expect(s.getByText(m)).toBeTruthy();
    expect(s.getByText('Logo tutarı')).toBeTruthy();
    expect(screen.getByText('ORN-SP-1')).toBeTruthy();
    expect(satir('ORN-SA-0071').getByRole('button', { name: 'ORN-SA-0071 eksiği: Logo\'da öneri' })).toBeTruthy();
    expect(screen.queryByText('ORN-SA-0072')).toBeNull();
    expect(cip(/^Açık 4$/).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(cip(/^Tümü 5$/));
    expect(satir('ORN-SA-0072').getAllByText('Logo\'da iptal').length).toBeGreaterThan(0);
  });

  it('süzgeçler: Eksiği olanlar belgeyi ve satırı kalan siparişi, Logo\'da öneri yalnız öneriyi gösterir; karşılığı olmayan süzgeç çizilmez', async () => {
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Eksiği olanlar 2' }));
    expect(['ORN-SA-0070', 'ORN-SP-2', 'ORN-SA-0071', 'ORN-SP-1'].map((n) => screen.queryByText(n) !== null)).toEqual([true, true, false, false]);
    fireEvent.click(cip(/^Logo'da öneri 1$/));
    expect(['ORN-SA-0070', 'ORN-SA-0071', 'ORN-SP-2'].map((n) => screen.queryByText(n) !== null)).toEqual([false, true, false]);
    expect(screen.queryByRole('button', { name: /^Çift sayım şüphesi/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Senkron öncesi/ })).toBeNull();
  });

  it('Logo\'dan alınan terminsiz açık siparişin eksiği "termin"dir; elle açılanda yazmaz', async () => {
    S.requests = Object.fromEntries([siparisli('a', 'ORN-SP-1', 11, { expectedDate: '' }), siparisli('b', 'ORN-SP-2', 13, { expectedDate: '', logo: LOGODAN })].map((r) => [r.id, r]));
    ac();
    await screen.findByText('ORN-SA-0070');
    expect(satir('ORN-SP-2').getByText('termin')).toBeTruthy();
    expect(satir('ORN-SP-1').queryByText('termin')).toBeNull();
  });

  it('arama belgede Logo no, cari kodu ve malzemede de arar; sıralama ve CSV belgeyi de kapsar', async () => {
    ac();
    await screen.findByText('ORN-SA-0070');
    const ara = screen.getByRole('searchbox', { name: 'Siparişlerde ara' });
    for (const m of ['ORN-LSA-701', 'orn-t-07', 'orn-k-2']) {
      fireEvent.change(ara, { target: { value: m } });
      await waitFor(() => expect(screen.queryByText('ORN-SP-1')).toBeNull());
      expect(screen.getByText('ORN-SA-0070')).toBeTruthy();
      fireEvent.change(ara, { target: { value: '' } });
      await screen.findByText('ORN-SP-1');
    }
    fireEvent.click(screen.getByRole('button', { name: /CSV/ }));
    const [, basliklar, satirlar] = vi.mocked(csvIndir).mock.calls[0]! as [string, string[], string[][]];
    const b = satirlar.find((x) => String(x[0]).includes('ORN-SA-0070'))!;
    const deger = (ad: string) => b[basliklar.indexOf(ad)];
    expect([b[0], deger('Durum'), deger('Tedarikçi'), deger('Eksik'), deger('Beklenen teslim')]).toEqual(
      ['ORN-SA-0070 (Logo ORN-LSA-701)', 'Eksik belge', 'ORN Tedarikçi C (CORE\'da yok)', '1 malzeme, firma', '2099-12-08']);
    expect(b.find((x) => /₺|TRY|USD|EUR|TL/.test(x))).toMatch(/\(Logo tutarı\)$/);
  });

  it('belge siparişlerle birlikte sıralanır: önce son tarihli; başlıkta tutar, beklenen teslim ve gelene göre, boş değer sonda', async () => {
    S.requests['a']!.award!.orderDate = '2026-12-21';
    bekleyenler = { ...BEKLEYENLER, belgeler: [BELGE, { ...ONERI, net: null, termin: '2099-12-30' }] };
    ac();
    await screen.findByText('ORN-SA-0070');
    const sira = () => screen.getAllByRole('row').flatMap((r) => /ORN-(?:SA-007\d|SP-\d)/.exec(r.textContent)?.[0] ?? []);
    expect(sira()).toEqual(['ORN-SP-1', 'ORN-SA-0071', 'ORN-SA-0070', 'ORN-SP-2']);
    const sirala = (ad: string) => { fireEvent.click(within(screen.getByRole('columnheader', { name: new RegExp(`^${ad}`) })).getAllByRole('button')[0]!); };
    sirala('Tutar');
    expect(sira().slice(-1)).toEqual(['ORN-SA-0071']);
    expect(sira().slice(0, 3).sort()).toEqual(['ORN-SA-0070', 'ORN-SP-1', 'ORN-SP-2']);
    sirala('Beklenen teslim');
    expect(sira()).toEqual(['ORN-SA-0070', 'ORN-SP-1', 'ORN-SP-2', 'ORN-SA-0071']);
    sirala('Gelen');
    expect(sira().slice(-2)).toEqual(['ORN-SA-0071', 'ORN-SA-0070']);
  });

  it('satırı açınca kalemler ve eksikleri; satıra basınca belgenin sayfası', async () => {
    ac();
    await screen.findByText('ORN-SA-0070');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: ORN-SA-0070/ }));
    expect(satir('ORN-K-1 · ORN').getAllByText('CORE\'da yok').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText('Logo no: ORN-LSA-701'));
    expect(yer()).toBe('?logo=701');
    expect(await screen.findByRole('heading', { name: 'ORN-SA-0070' })).toBeTruthy();
  });

  it('eksik düğmesi tamamlama penceresini açar: tedarikçi ve malzeme eylemleri; satırı kalan siparişte Logo satırları ve kendiliğinden ekleneceği', async () => {
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-SA-0070 eksiği: 1 malzeme, firma' }));
    const p = within(await screen.findByRole('dialog', { name: 'ORN-SA-0070 eksiği' }));
    expect(await p.findByRole('button', { name: 'ORN firma al ORN-T-07 tedarikci' })).toBeTruthy();
    expect(p.getByRole('button', { name: 'ORN kart al ORN-K-1' })).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Kapat' }));
    fireEvent.click(screen.getByRole('button', { name: 'ORN-SP-2 eksiği: 1 malzeme, 1 eklenecek satır' }));
    const k = within(await screen.findByRole('dialog', { name: 'ORN-SP-2 eksiği' }));
    expect(await k.findByText(/siparişe kendiliğinden eklenir/)).toBeTruthy();
    expect(k.queryByRole('button', { name: /^Siparişe ekle/ })).toBeNull();
  });

  it('belge gruplanmaz: neden söylenir, istek gitmez', async () => {
    ac();
    await screen.findByText('ORN-SA-0070');
    fireEvent.click(satir('ORN-SA-0070').getByRole('checkbox', { name: /^Seç: / }));
    fireEvent.click(satir('ORN-SP-1').getByRole('checkbox', { name: /^Seç: / }));
    fireEvent.click(screen.getByRole('button', { name: 'Grupla' }));
    expect(cagri.iletiler).toEqual(['Logo\'dan eksik gelen belge henüz sipariş değil, gruplanmaz; seçimden çıkarın.']);
  });

  it('PDF "EKSİK BELGE" ibaresi taşır ve e-posta düğmesi yoktur; satırı kalan siparişte de ibare vardır, tam siparişte yoktur', async () => {
    bekleyenler = { ...BEKLEYENLER, belgeler: [{ ...BELGE, kalemler: [{ ...kalem('ORN-K-1', 'CORE\'da yok'), miktar: '12.375' }] }] };
    ac('liste', '/satin-alma/siparisler', ['satin-alma.oku', 'satin-alma.fiyat-oku']);
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-SA-0070 eksik belge PDF' }));
    const p = within(await screen.findByRole('dialog', { name: 'Satınalma Sipariş Emri' }));
    expect(p.getByText('EKSİK BELGE · SATINALMA SİPARİŞ EMRİ')).toBeTruthy();
    expect(p.getByText('EKSİK BELGE: Logo\'dan eksik geldi (1 malzeme, firma), tedarikçiye gönderilmez.')).toBeTruthy();
    expect(p.queryByRole('button', { name: 'E-posta' })).toBeNull();
    // Üç ondalıklı miktar binlik sayılmaz: 12,375 x 10 = 123,75.
    expect(p.getByText('12,375')).toBeTruthy();
    expect(p.getAllByText('123,75').length).toBeGreaterThan(0);
    // Hangi kalemin termini olduğu bilinmez: belgeninki üstte yazar, kalem sütunu boş kalır.
    expect(p.getByText('En erken 08.12.2099')).toBeTruthy();
    expect(p.queryByText('Kalem bazında, tabloda belirtilmiştir')).toBeNull();
    fireEvent.click(p.getAllByRole('button', { name: 'Kapat' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'ORN-SP-2 sipariş emri PDF' }));
    expect(await screen.findByText(/EKSİK BELGE: Logo'dan eksik geldi \(2 satır\)/)).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Satınalma Sipariş Emri' })).getAllByRole('button', { name: 'Kapat' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'ORN-SP-1 sipariş emri PDF' }));
    await screen.findByText('SATINALMA SİPARİŞ EMRİ');
    expect(screen.queryByText(/EKSİK BELGE/)).toBeNull();
    expect(screen.getByText('Kalem bazında, tabloda belirtilmiştir')).toBeTruthy();
    cleanup();
    bekleyenler = { ...BEKLEYENLER, belgeler: [{ ...BELGE, termin: null }] };
    ac('liste', '/satin-alma/siparisler', ['satin-alma.oku', 'satin-alma.fiyat-oku']);
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-SA-0070 eksik belge PDF' }));
    expect(within(await screen.findByRole('dialog', { name: 'Satınalma Sipariş Emri' })).getByText('Termin yok')).toBeTruthy();
  });

  it('fiyat görmeyende tutar ve PDF yok, eksik ve satır görünür', async () => {
    setFiyatKilidi(true);
    bekleyenler = { ...BEKLEYENLER, belgeler: [{ ...BELGE, net: null, paraBirimi: null }] };
    ac('liste', '/satin-alma/siparisler', ['satin-alma.oku']);
    await screen.findByText('ORN-SA-0070');
    expect(satir('ORN-SA-0070').getByText('1 malzeme, firma')).toBeTruthy();
    expect(screen.queryByText('Logo tutarı')).toBeNull();
    expect(screen.queryByRole('button', { name: /PDF$/ })).toBeNull();
  });

  it('bekleyenler okunamazsa söylenir, siparişler görünmeye devam eder', async () => {
    bekleyenler = null;
    ac();
    expect(await screen.findByText('ORN hata')).toBeTruthy();
    expect(screen.getByText('ORN-SP-1')).toBeTruthy();
  });

  it('belge sipariş olunca sipariş listesi yeniden okunur; ilk okumada okunmaz', async () => {
    const istemci = ac();
    await screen.findByText('ORN-SA-0070');
    expect(cagri.yenile).not.toHaveBeenCalled();
    bekleyenler = { ...BEKLEYENLER, belgeler: [ONERI] };
    await istemci.invalidateQueries({ queryKey: ['logo', 'ayna', 'satin-alma-siparisi'] });
    await waitFor(() => expect(cagri.yenile).toHaveBeenCalledTimes(1));
  });
});

describe('Satın alma: Logo belgesinin sayfası (4763 S4)', () => {
  it('eksikler, kalemler ve künye görünür; e-posta ve düzenleme kapalı ve nedenini söyler; geri listeye döner', async () => {
    ac('liste', '/satin-alma/siparisler?logo=701');
    expect(await screen.findByRole('heading', { name: 'ORN-SA-0070' })).toBeTruthy();
    expect(screen.getByText('Eksik: 1 malzeme, firma')).toBeTruthy();
    expect(screen.getByText('ORN firma nedeni')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sipariş onay maili' }));
    expect(await screen.findByText('Belge henüz sipariş değil; eksiği giderilince açılır.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Siparişi düzenle' }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Sipariş emri formu' }));
    expect(await screen.findByText('EKSİK BELGE · SATINALMA SİPARİŞ EMRİ')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Satınalma Sipariş Emri' })).getAllByRole('button', { name: 'Kapat' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Siparişlere dön' }));
    expect(yer()).toBe('');
  });
  it('okuyanda yazma düğmeleri çizilmez', async () => {
    ac('liste', '/satin-alma/siparisler?logo=701', ['satin-alma.oku']);
    await screen.findByRole('heading', { name: 'ORN-SA-0070' });
    expect(screen.queryByRole('button', { name: 'Sipariş onay maili' })).toBeNull();
  });
  it('fiyat görmeyende tutar kilitlidir, sipariş emri formu açılamaz', async () => {
    setFiyatKilidi(true);
    belge = { siparisId: null, belge: { ...BELGE, net: null, paraBirimi: null } };
    ac('liste', '/satin-alma/siparisler?logo=701', ['satin-alma.oku']);
    await screen.findByRole('heading', { name: 'ORN-SA-0070' });
    expect(screen.queryByRole('button', { name: 'Sipariş emri formu' })).toBeNull();
    expect(screen.getByText('Logo tutarı').closest('dl, div, tr')!.textContent).toContain('Yetkiniz yok');
  });
  it('belge sipariş olduysa liste yenilenir ve sipariş açılır; beklemiyorsa söylenir', async () => {
    belge = { siparisId: 12, belge: null };
    ac('liste', '/satin-alma/siparisler?logo=701');
    await waitFor(() => expect(yer()).toBe('?talep=b&bolum=order'));
    expect(cagri.yenile).toHaveBeenCalled();
    cleanup();
    belge = { siparisId: null, belge: null };
    ac('liste', '/satin-alma/siparisler?logo=701');
    expect(await screen.findByText('Bu Logo belgesi artık beklemiyor.')).toBeTruthy();
  });
  it('açılmış siparişin sayfasında Logo\'da kalan satırlar; teslimi bitmişse eklenmeyeceği yazar', async () => {
    ac('sayfa');
    expect(await screen.findByText('Logo ORN-LSA-405: 2 satır bu siparişte yok')).toBeTruthy();
    expect(screen.getByText(/siparişe kendiliğinden eklenir/)).toBeTruthy();
    cleanup();
    S.requests['b'] = siparisli('b', 'ORN-SP-2', 12, { logo: LOGODAN, deliveredDate: '2026-12-01' });
    ac('sayfa');
    expect(await screen.findByText(/Sipariş kapandığı için eklenmez/)).toBeTruthy();
  });
});

describe('Satın alma siparişi: Logo\'da değişen ve toplu malzeme (4763 S5)', () => {
  it('listede "Logo\'da değişti" yazar, eksiği olanlara girer; sipariş sayfasında fark uyarısı çıkar', async () => {
    bekleyenler = { ...BEKLEYENLER, eksikler: [{ siparisId: 12, eksik: { ...EKSIK_YOK, logodaDegisti: true } }] };
    kalan = { eksik: null, fark: { logoKayitNo: 405, logoNo: 'ORN-LSA-405', okuma: '2026-12-20T08:00:00.000Z', iptal: 'ORN iptal nedeni', paraBirimi: 'EUR', farklar: [
      { ref: 1, kod: 'ORN-K-8', alan: 'miktar', eski: '10', yeni: '8' }, { ref: 1, kod: 'ORN-K-8', alan: 'fiyat', eski: '100', yeni: '110.5' }] } };
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Eksiği olanlar 2' }));
    fireEvent.click(satir('ORN-SP-2').getByRole('button', { name: 'ORN-SP-2 eksiği: Logo\'da değişti' }));
    const p = within(await screen.findByRole('dialog', { name: 'ORN-SP-2 eksiği' }));
    expect(await p.findByText('ORN iptal nedeni')).toBeTruthy();
    cleanup();
    ac('sayfa');
    const b = within(await screen.findByRole('region', { name: 'Logo\'da değişenler' }));
    expect(b.getByRole('button', { name: 'Gördüm' })).toBeTruthy();
    expect(b.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((h) => h.textContent)))
      .toEqual([['ORN-K-8', 'Miktar', '10', '8'], ['ORN-K-8', 'Birim fiyat', '100,00 EUR', '110,50 EUR']]);
    // Dövizin kendisi değiştiyse eski fiyat eski, yeni fiyat yeni dövizle yazar.
    cleanup();
    kalan = { ...kalan, fark: { ...kalan.fark!, farklar: [{ ref: null, kod: null, alan: 'para', eski: 'USD', yeni: 'EUR' }, { ref: 1, kod: 'ORN-K-8', alan: 'fiyat', eski: '100', yeni: '90' }] } };
    ac('sayfa');
    const d = within(await screen.findByRole('region', { name: 'Logo\'da değişenler' }));
    expect(d.getByRole('row', { name: 'ORN-K-8 Birim fiyat 100,00 USD 90,00 EUR' })).toBeTruthy();
  });

  it('başka sayfadan açılan sipariş emri de satırı Logo\'da kalıyorsa "EKSİK BELGE" taşır', async () => {
    ac('kopru');
    expect(await screen.findByText('EKSİK BELGE · SATINALMA SİPARİŞ EMRİ')).toBeTruthy();
    cleanup();
    kalan = { fark: null, eksik: null };
    ac('kopru');
    expect(await screen.findByText('SATINALMA SİPARİŞ EMRİ')).toBeTruthy();
  });

  it('"Malzemeleri ekle" yalnız Eksiği olanlar\'da ve malzeme yazabilende; kodlar tekilleşir', async () => {
    const gelen: (readonly string[])[] = [];
    malzemeLogoParcalariniKur({ TopluKalemler: ({ kodlar }: { kodlar: readonly string[] }) => { gelen.push(kodlar); return <p>ORN toplu pencere</p>; } } as never);
    ac('liste', '/satin-alma/siparisler', ['satin-alma.oku', 'satin-alma.fiyat-oku', 'malzemeler.yaz']);
    await screen.findByText('ORN-SA-0070');
    expect(screen.queryByRole('checkbox', { name: 'Tümünü seç' })).toBeNull();
    fireEvent.click(cip(/^Eksiği olanlar 2$/));
    for (const no of ['ORN-SA-0070', 'ORN-SP-2']) fireEvent.click(satir(no).getByRole('checkbox', { name: /^Seç: / }));
    const cubuk = within(screen.getByRole('toolbar'));
    expect(cubuk.queryByRole('button', { name: 'Grupla' })).toBeNull();
    fireEvent.click(cubuk.getByRole('button', { name: 'Malzemeleri ekle' }));
    expect(await screen.findByText('ORN toplu pencere')).toBeTruthy();
    expect(gelen[0]).toEqual([...new Set([...BELGE.kalemler.filter((x) => x.eksik === 'CORE\'da yok').map((x) => x.kod!), 'ORN-K-8', 'ORN-K-9'])].sort());
    cleanup();
    ac('liste', '/satin-alma/siparisler', ['satin-alma.oku', 'satin-alma.fiyat-oku']);
    await screen.findByText('ORN-SA-0070');
    fireEvent.click(cip(/^Eksiği olanlar 2$/));
    expect(screen.queryByRole('checkbox', { name: 'Tümünü seç' })).toBeNull();
  });
});
