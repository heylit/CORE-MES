import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { LogoAynaListesiCevabi, LogoOtomatikAlmaCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { Talebim, TaleplerimCevabi, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import type { LogoBekleyenBelge, LogoBekleyenlerCevabi, LogoBelgeAyrintisiCevabi, SiparisinLogoEksigiCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { BildirimSaglayici, malzemeLogoParcalariniKur } from '../../../ortak/arayuz/index.ts';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';

// 4763 S6: Logo'dan gelip eksiği yüzünden talep olmamış belge Talepler tablosunda numarasıyla görünür ve orada tamamlanır; "Logo'da eksik"
// sekmesi yoktur. Senkrondan önceki talebi yazan "CORE'a al" ile alır (4515). Sunucu cevapları sahte (ORN-).
const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum });
const kimlik = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const talep = (n: number, ek: Partial<Talebim> = {}): Talebim => ({
  id: kimlik(n), sayi: n, no: `ORN-ST-${String(n)}`, baslik: `ORN talep ${String(n)}`, durum: 'taslak',
  ihtiyacTarihi: null, olusturma: '2026-12-12T08:00:00Z', uretimEmriNo: null, kaynak: 'elle',
  kalemler: [{ ad: 'ORN rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }], ...ek,
});
const EKSIK_YOK = { malzeme: 0, satir: 0, eklenecek: 0, fiyat: 0, firma: false, termin: false, diger: false, logodaDegisti: false };
const kalem = (kod: string, eksik: string | null) => ({ kod, ad: `ORN ad ${kod}`, miktar: '3.000', birim: 'adet', birimFiyat: null, tutar: null, eksik });
const BELGE: LogoBekleyenBelge = {
  logoKayitNo: 502, no: 'ORN-ST-70', logoNo: 'ORN-LT-502', tarih: '2026-12-20', termin: '2027-01-08', hal: 'eksik', eksik: { ...EKSIK_YOK, malzeme: 2 },
  nedenler: ['ORN malzeme nedeni'], cariKodu: null, cariAdi: null, coreFirma: null, musteriSiparisNo: null, net: null, paraBirimi: null,
  kalemler: [kalem('ORN-K-1', 'CORE\'da yok'), kalem('ORN-K-2', 'CORE\'da yok')],
};
const IPTAL: LogoBekleyenBelge = { ...BELGE, logoKayitNo: 503, no: 'ORN-ST-71', logoNo: 'ORN-LT-503', hal: 'iptal', eksik: EKSIK_YOK };
const BEKLEYENLER: LogoBekleyenlerCevabi = { belgeler: [BELGE, IPTAL], senkronOncesi: 1, eksikler: [{ siparisId: 2, eksik: { ...EKSIK_YOK, malzeme: 1 } }] };
const KALAN: SiparisinLogoEksigiCevabi = {
  fark: null, eksik: { logoKayitNo: 504, logoNo: 'ORN-LT-504', paraBirimi: null, ozet: { ...EKSIK_YOK, malzeme: 1 }, nedenler: ['ORN kalan nedeni'], satirlar: [kalem('ORN-K-4', 'CORE\'da yok')] },
};
const ESKI: LogoAynaListesiCevabi['satirlar'][number] = {
  logoKayitNo: 990, logoNo: 'ORN-LT-990', tarih: '2026-10-05', cariKodu: null, firmaAdi: null, durum: 'salt', nedenler: ['ORN geçmiş'], sonDeneme: '2026-12-12T09:00:00Z',
  net: null, paraBirimi: null, satirlar: [], gecmis: true,
};
const SERIT: LogoOtomatikAlmaCevabi = {
  durum: 'calisiyor', sonTur: '2026-12-12T09:00:00.000+03:00', acanKisi: 'ORN Kişi', durduNedeni: null, bugunAlinan: 0, alinamayanSayisi: 1, alinamayanlar: [], sonAlinanlar: [],
};
const SATIN_ALMA = ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.talep-ac'];

interface Kurulum { bekleyenler?: LogoBekleyenlerCevabi | null; talepler?: () => Talebim[]; belge?: LogoBelgeAyrintisiCevabi }
function ciz(islemler: readonly string[], k: Kurulum = {}, adres = '/satin-alma/talepler') {
  const istenen: { yol: string; yontem: string }[] = [];
  const bekleyenler = k.bekleyenler === undefined ? BEKLEYENLER : k.bekleyenler;
  vi.stubGlobal('fetch', vi.fn(async (a: string, s?: RequestInit) => {
    const yol = a.replace('/api', '');
    istenen.push({ yol, yontem: s?.method ?? 'GET' });
    if (yol.startsWith('/satin-alma-taleplerim?')) { const l = k.talepler?.() ?? [talep(1), talep(2)]; return json({ talepler: l, toplam: l.length } satisfies TaleplerimCevabi); }
    if (yol === '/logo/ayna/satin-alma-talebi/bekleyenler') return bekleyenler === null ? json({ kod: 'HATA', mesaj: 'ORN hata' }, 500) : json(bekleyenler);
    if (yol === '/logo/ayna/satin-alma-talebi/502/belge') return json(k.belge ?? { siparisId: null, belge: BELGE } satisfies LogoBelgeAyrintisiCevabi);
    if (yol === '/logo/ayna/satin-alma-talebi/502/bag-adaylari') return json({ adaylar: [{ siparisId: 1, no: 'ORN-ST-1', tarih: '2026-12-12', aciklama: null }] });
    if (yol === '/logo/ayna/satin-alma-talebi/502/bagla') return json({ coreId: 1, coreNo: 'ORN-ST-1' });
    if (/^\/logo\/ayna\/satin-alma-talebi\/siparis\/\d+\/eksik$/.test(yol)) return json(yol.includes('/2/') ? KALAN : { fark: null, eksik: null });
    if (yol.startsWith('/logo/ayna/liste?tur=satin-alma-talebi')) return json({ satirlar: [ESKI], toplam: 1, sayfa: 1, sayfaBoyu: 25 } satisfies LogoAynaListesiCevabi);
    if (yol === '/logo/ayna?tur=satin-alma-talebi') return json(SERIT);
    if (yol === '/logo/ayna/satin-alma-talebi/990/al') return json({ coreId: 7, coreNo: 'ORN-ST-7' });
    if (yol === '/satin-alma-on-talepleri') return json({ onTalepler: [], yoksayilanlar: [] });
    if (yol.endsWith('/surec')) return json({ talepId: kimlik(2), satinAlmaGorur: true, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [] } satisfies TalepSureci);
    return json({ acik: false });
  }));
  q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 5, ad: 'ORN Kişi', islemler });
  render(<MemoryRouter initialEntries={[adres]}><QueryClientProvider client={q}><BildirimSaglayici><Yer /><TaleplerimSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  return istenen;
}
let q: QueryClient;
const adresler: string[] = [];
function Yer() { const { search } = useLocation(); adresler.push(search); return <p data-testid="yer" hidden>{search}</p>; }
const yer = () => screen.getByTestId('yer').textContent;
const satir = (no: string) => within(screen.getAllByRole('row').find((r) => r.textContent.includes(no))!);
const cip = (ad: RegExp) => screen.getByRole('button', { name: ad });
const listeOkumasi = (l: readonly { yol: string }[]) => l.filter((i) => i.yol.startsWith('/satin-alma-taleplerim?')).length;
const gorunenler = (nolar: readonly string[]) => nolar.map((n) => screen.queryByText(n) !== null);

beforeEach(() => {
  malzemeLogoParcalariniKur({
    KalemEylemleri: ({ kod, bitti }: { kod: string; bitti?: () => void }) => <button type="button" onClick={bitti}>{`ORN kart al ${kod}`}</button>,
    TopluKalemler: ({ kodlar, bitti }: { kodlar: readonly string[]; bitti?: () => void }) => <button type="button" onClick={bitti}>{`ORN toplu ${kodlar.join(' ')}`}</button>,
  } as never);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); adresler.length = 0; malzemeLogoParcalariniKur(null); });

describe('Talepler: eksik Logo talebi listede (4763 S6)', () => {
  it('belge taleplerle aynı tabloda numarası, Logo no, kalemleri, ihtiyaç tarihi ve eksiğiyle; sebebi yazılmaz; iptal olan Açık\'ta değildir', async () => {
    ciz(SATIN_ALMA);
    await screen.findByText('ORN-ST-70', {}, { timeout: 5000 });
    const s = satir('ORN-ST-70');
    for (const m of ['Logo no: ORN-LT-502', 'Eksik belge', '2 malzeme', '2 kalem', '20.12.2026', '08.01.2027']) expect(s.getByText(m)).toBeTruthy();
    expect(s.getByText(/ORN-K-1 · ORN ad ORN-K-1, ORN-K-2/)).toBeTruthy();
    expect(s.queryByText('Serbest talep')).toBeNull();
    expect(satir('ORN-ST-1').getByText('Serbest talep')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /Logo'da eksik/ })).toBeNull();
    expect(gorunenler(['ORN-ST-1', 'ORN-ST-2', 'ORN-ST-71'])).toEqual([true, true, false]);
    expect(cip(/^Açık 3$/).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(cip(/^İptal 1$/));
    expect(gorunenler(['ORN-ST-70', 'ORN-ST-71'])).toEqual([false, true]);
  });

  it('Eksiği olanlar belgeyi ve satırı kalan talebi gösterir; karşılığı olmayan süzgeç çizilmez; "Benim"de Logo belgesi yok', async () => {
    ciz(SATIN_ALMA);
    fireEvent.click(await screen.findByRole('button', { name: 'Eksiği olanlar 2' }, { timeout: 5000 }));
    expect(gorunenler(['ORN-ST-70', 'ORN-ST-2', 'ORN-ST-1', 'ORN-ST-71'])).toEqual([true, true, false, false]);
    expect(screen.queryByRole('button', { name: /^Çift sayım şüphesi/ })).toBeNull();
    fireEvent.click(cip(/^Benim 0$/));
    expect(gorunenler(['ORN-ST-70', 'ORN-ST-2'])).toEqual([false, false]);
    // Seçili süzgecin karşılığı kalmasa da düğmesi durur; kişi neyi süzdüğünü görür.
    expect(cip(/^Eksiği olanlar 0$/).getAttribute('aria-pressed')).toBe('true');
  });

  it('Çift sayım şüphesi yalnız o belgeyi gösterir; arama Logo numarasını ve kalem kodunu bulur', async () => {
    ciz(SATIN_ALMA, { bekleyenler: { ...BEKLEYENLER, belgeler: [BELGE, { ...IPTAL, logoKayitNo: 505, no: 'ORN-ST-72', logoNo: 'ORN-LT-505', hal: 'cift-sayim', kalemler: [kalem('ORN-K-5', null)] }] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Çift sayım şüphesi 1' }, { timeout: 5000 }));
    expect(gorunenler(['ORN-ST-72', 'ORN-ST-70', 'ORN-ST-1'])).toEqual([true, false, false]);
    fireEvent.click(cip(/^Hepsi/));
    for (const [aranan, gorunen] of [['lt-502', [true, false, false]], ['orn-k-5', [false, true, false]]] as const) {
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: aranan } });
      expect(gorunenler(['ORN-ST-70', 'ORN-ST-72', 'ORN-ST-1'])).toEqual(gorunen);
    }
  });

  it('belge taleplerle birlikte sıralanır: önce son tarihli; başlıkta ihtiyaç tarihi ve kalem sayısına göre', async () => {
    const kalemli = (n: number) => Array.from({ length: n }, () => talep(1).kalemler[0]!);
    ciz(SATIN_ALMA, { talepler: () => [talep(1, { olusturma: '2026-12-22T08:00:00Z', ihtiyacTarihi: '2027-02-01', kalemler: kalemli(1) }), talep(2, { olusturma: '2026-12-12T08:00:00Z', ihtiyacTarihi: '2027-01-01', kalemler: kalemli(3) })] });
    await screen.findByText('ORN-ST-70', {}, { timeout: 5000 });
    const sira = () => screen.getAllByRole('row').flatMap((r) => /ORN-ST-(70|1|2)/.exec(r.textContent)?.[1] ?? []);
    const sirala = (ad: string) => { fireEvent.click(within(screen.getByRole('columnheader', { name: new RegExp(`^${ad}`) })).getAllByRole('button')[0]!); };
    expect(sira()).toEqual(['1', '70', '2']);
    sirala('İhtiyaç tarihi');
    expect(sira()).toEqual(['2', '70', '1']);
    sirala('Kalemler');
    expect(sira()).toEqual(['1', '70', '2']);
  });

  it('eksik düğmesi satırı açmadan pencereyi açar; kart alınınca liste ve talepler tazelenir', async () => {
    const istenen = ciz(SATIN_ALMA);
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-ST-70 eksiği: 2 malzeme' }, { timeout: 5000 }));
    const p = within(await screen.findByRole('dialog', { name: 'ORN-ST-70 eksiği' }));
    expect(await p.findByText('Eksiği var, henüz talep değil')).toBeTruthy();
    expect(p.queryByText(/sipariş/i)).toBeNull();
    expect(yer()).toBe('');
    const once = listeOkumasi(istenen);
    fireEvent.click(p.getByRole('button', { name: 'ORN kart al ORN-K-1' }));
    await waitFor(() => expect(listeOkumasi(istenen)).toBeGreaterThan(once));
  });

  it('pencere açıkken belge talep olduysa talebe numarasıyla bağlantı verir', async () => {
    ciz(SATIN_ALMA, { belge: { siparisId: 44, belge: null } });
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-ST-70 eksiği: 2 malzeme' }, { timeout: 5000 }));
    const p = within(await screen.findByRole('dialog', { name: 'ORN-ST-70 eksiği' }));
    expect((await p.findByRole('link', { name: 'Talebi aç' })).getAttribute('href')).toBe('/satin-alma/talepler?talepNo=ORN-ST-70');
    cleanup();
    // Numarası olmayan belgenin talep numarası bilinmez: yanlış yere giden bağlantı çizilmez.
    ciz(SATIN_ALMA, { bekleyenler: { ...BEKLEYENLER, belgeler: [{ ...BELGE, no: null }] }, belge: { siparisId: 44, belge: null } });
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-LT-502 eksiği: 2 malzeme' }, { timeout: 5000 }));
    const n = within(await screen.findByRole('dialog', { name: 'ORN-LT-502 eksiği' }));
    expect(await n.findByText(/Bu belge artık CORE talebi/)).toBeTruthy();
    expect(n.queryByRole('link')).toBeNull();
  });

  it('bekleyen belge talep olunca talepler yeniden okunur; ilk okumada okunmaz', async () => {
    const istenen = ciz(SATIN_ALMA);
    await screen.findByText('ORN-ST-70', {}, { timeout: 5000 });
    expect(listeOkumasi(istenen)).toBe(1);
    act(() => { q.setQueryData(['logo', 'ayna', 'satin-alma-talebi', 'bekleyenler'], { ...BEKLEYENLER, belgeler: [IPTAL] }); });
    await waitFor(() => expect(listeOkumasi(istenen)).toBe(2));
  });

  it('senkron ayrıntısının düğmesi eksiği olanları süzer', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-12T06:05:00Z') });
    ciz(SATIN_ALMA);
    fireEvent.click(await screen.findByRole('button', { name: 'Logo senkronu: açık, 1 bekliyor' }, { timeout: 5000 }));
    const p = within(await screen.findByRole('dialog', { name: 'Logo senkronu' }));
    expect(p.getByText(/kendiliğinden talep olur/)).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Eksiği olanları göster' }));
    await waitFor(() => expect(cip(/^Eksiği olanlar 2$/).getAttribute('aria-pressed')).toBe('true'));
  });

  it('satırı kalan taslakta satır kendiliğinden girer; taslaktan çıkmış ve siparişi verilmiş talepte girmeyeceği yazar', async () => {
    ciz(SATIN_ALMA);
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-ST-2 eksiği: 1 malzeme' }, { timeout: 5000 }));
    let p = within(await screen.findByRole('dialog', { name: 'ORN-ST-2 eksiği' }));
    expect(await p.findByText(/Eksik giderilince talebe kendiliğinden eklenir/)).toBeTruthy();
    expect(p.getByText('Logo ORN-LT-504: 1 satır bu talepte yok')).toBeTruthy();
    cleanup();
    ciz(SATIN_ALMA, { talepler: () => [talep(2, { durum: 'teklif_isteniyor' })] });
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-ST-2 eksiği: 1 malzeme' }, { timeout: 5000 }));
    p = within(await screen.findByRole('dialog', { name: 'ORN-ST-2 eksiği' }));
    expect(await p.findByText(/Talep taslak olmadığı için eklenmez; taslağa dönerse kendiliğinden eklenir/)).toBeTruthy();
    // Talebin kendi sayfasında da aynı uyarı durur.
    fireEvent.click(p.getByRole('button', { name: 'Talebi aç' }));
    expect(await screen.findByText('Logo ORN-LT-504: 1 satır bu talepte yok')).toBeTruthy();
    cleanup();
    ciz(SATIN_ALMA, { talepler: () => [talep(2, { durum: 'siparis_verildi' })] });
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-ST-2 eksiği: 1 malzeme' }, { timeout: 5000 }));
    p = within(await screen.findByRole('dialog', { name: 'ORN-ST-2 eksiği' }));
    expect(await p.findByText(/Talep kapandığı için eklenmez/)).toBeTruthy();
  });

  it('toplu "Malzemeleri ekle" yalnız eksik süzgecinde ve kart yazabilende', async () => {
    const istenen = ciz([...SATIN_ALMA, 'malzemeler.yaz']);
    await screen.findByText('ORN-ST-70', {}, { timeout: 5000 });
    expect(screen.queryByRole('checkbox', { name: 'Tümünü seç' })).toBeNull();
    fireEvent.click(cip(/^Eksiği olanlar 2$/));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Tümünü seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Malzemeleri ekle' }));
    // Belgenin kalemleri ve satırı kalan talebin Logo'daki kalemi birlikte eklenir; bitince liste tazelenir.
    const toplu = await screen.findByText(/^ORN toplu/);
    expect(toplu.textContent.split(' ').filter((x) => x.startsWith('ORN-K-')).sort()).toEqual(['ORN-K-1', 'ORN-K-2', 'ORN-K-4']);
    const once = listeOkumasi(istenen);
    fireEvent.click(toplu);
    await waitFor(() => expect(listeOkumasi(istenen)).toBeGreaterThan(once));
    cleanup();
    ciz(SATIN_ALMA);
    fireEvent.click(await screen.findByRole('button', { name: 'Eksiği olanlar 2' }, { timeout: 5000 }));
    expect(screen.queryByRole('checkbox', { name: 'Tümünü seç' })).toBeNull();
  });

  it('telefonda "Eksiği olanlar" seçim açıkken de karttır, Eksik düğmesi kartta görünür', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 767px'), media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    ciz([...SATIN_ALMA, 'malzemeler.yaz']);
    fireEvent.click(await screen.findByRole('button', { name: 'Eksiği olanlar 2' }, { timeout: 5000 }));
    const dugme = await screen.findByRole('button', { name: /^ORN-ST-70 eksiği/ });
    expect(dugme.closest('.tc-tablo-kap')?.getAttribute('data-kip')).toBe('kart');
    expect(within(dugme.closest('tr')!).getByRole('checkbox')).toBeTruthy();
  });

  it('senkron öncesi: yazan "CORE\'a al" ile alır, talep listesi tazelenir ve geri dönülür; yalnız okuyan almaz', async () => {
    const istenen = ciz(SATIN_ALMA);
    fireEvent.click(await screen.findByRole('button', { name: 'Senkron öncesi 1' }, { timeout: 5000 }));
    const tablo = await screen.findByRole('table', { name: 'Senkron öncesi Logo talepleri' });
    expect(screen.queryByText('ORN-ST-1')).toBeNull();
    const once = listeOkumasi(istenen);
    fireEvent.click(await within(tablo).findByRole('button', { name: "Talebi CORE'a al" }));
    // 4540 (4): önce özet; onaylanınca taslak talep açılır.
    const ozet = await screen.findByRole('dialog', { name: /^CORE'a al: Logo / });
    expect(within(ozet).getByText(/CORE'da taslak talep açılır/)).toBeTruthy();
    expect(istenen.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.click(within(ozet).getByRole('button', { name: 'Talep aç' }));
    expect(await screen.findByText('CORE talep açıldı: ORN-ST-7.')).toBeTruthy();
    expect(istenen.some((i) => i.yontem === 'POST' && i.yol === '/logo/ayna/satin-alma-talebi/990/al')).toBe(true);
    await waitFor(() => expect(listeOkumasi(istenen)).toBeGreaterThan(once));
    fireEvent.click(screen.getByRole('button', { name: 'Taleplere dön' }));
    expect(await screen.findByText('ORN-ST-1')).toBeTruthy();
    cleanup();
    ciz(['satin-alma.oku']);
    fireEvent.click(await screen.findByRole('button', { name: 'Senkron öncesi 1' }, { timeout: 5000 }));
    expect(await screen.findByText('ORN-LT-990')).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Talebi CORE'a al" })).toBeNull();
  });

  it('satın almayı okumayan talep sahibine belge istenmez ve görünmez; bekleyenler okunamazsa söylenir, talepler kalır', async () => {
    const istenen = ciz(['satin-alma.talep-ac'], {}, '/satin-alma/talepler?logo=502');
    await screen.findByText('ORN-ST-1', {}, { timeout: 5000 });
    expect(screen.queryByText('ORN-ST-70')).toBeNull();
    fireEvent.click(screen.getByText('ORN talep 2'));
    expect(await screen.findByRole('heading', { name: /ORN talep 2/ })).toBeTruthy();
    expect(istenen.some((i) => i.yol.startsWith('/logo/ayna'))).toBe(false);
    cleanup();
    ciz(SATIN_ALMA, { bekleyenler: null });
    expect(await screen.findByText(/^Alınamadı: Logo'dan eksik gelen talepler\./, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByText('ORN-ST-1')).toBeTruthy();
  });
});

describe('Logo talebinin belge sayfası (4763 S6)', () => {
  it('satıra basınca açılır; eksiği ve kalemleri gösterir; geri dönünce süzgeç yerinde kalır', async () => {
    ciz(SATIN_ALMA);
    fireEvent.click(await screen.findByRole('button', { name: 'Eksiği olanlar 2' }, { timeout: 5000 }));
    fireEvent.click(screen.getByText('ORN-ST-70'));
    await waitFor(() => expect(yer()).toBe('?logo=502'));
    expect(await screen.findByRole('heading', { name: /ORN-ST-70/ })).toBeTruthy();
    expect(screen.getByText('Eksik: 2 malzeme')).toBeTruthy();
    expect(screen.getByText('ORN malzeme nedeni')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Taleplere dön' }));
    await waitFor(() => expect(cip(/^Eksiği olanlar 2$/).getAttribute('aria-pressed')).toBe('true'));
  });

  it('belge talep olduysa liste tazelenir ve talebe gidilir; talep listede yoksa söylenir', async () => {
    let okuma = 0;
    ciz(SATIN_ALMA, { belge: { siparisId: 44, belge: null }, talepler: () => { okuma += 1; return okuma > 1 ? [talep(1), talep(44)] : [talep(1)]; } }, '/satin-alma/talepler?logo=502');
    await waitFor(() => expect(adresler).toContain(`?talep=${kimlik(44)}`), { timeout: 5000 });
    expect((await screen.findAllByText(/ORN-ST-44/)).length).toBeGreaterThan(0);
    cleanup();
    ciz(SATIN_ALMA, { belge: { siparisId: 45, belge: null } }, '/satin-alma/talepler?logo=502');
    expect(await screen.findByText('Bu belge artık CORE talebi.', {}, { timeout: 5000 })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Taleplere dön' }));
    expect(await screen.findByText('ORN-ST-1')).toBeTruthy();
    cleanup();
    ciz(SATIN_ALMA, { belge: { siparisId: null, belge: null } }, '/satin-alma/talepler?logo=502');
    expect(await screen.findByText('Bu Logo belgesi artık beklemiyor.', {}, { timeout: 5000 })).toBeTruthy();
  });

  it('çift sayım şüphesinde belge var olan talebe bağlanır; talebe bağlandığı yazılır', async () => {
    const istenen = ciz(SATIN_ALMA, { belge: { siparisId: null, belge: { ...BELGE, hal: 'cift-sayim', eksik: EKSIK_YOK } } }, '/satin-alma/talepler?logo=502');
    fireEvent.click(await screen.findByRole('button', { name: 'Var olanla bağla' }, { timeout: 5000 }));
    const p = within(await screen.findByRole('dialog', { name: 'Logo ORN-LT-502: var olan talebe bağla' }));
    fireEvent.change(await p.findByRole('combobox', { name: 'CORE talebi' }), { target: { value: '1' } });
    fireEvent.click(p.getByRole('button', { name: 'Bağla' }));
    expect(await screen.findByText('Logo ORN-LT-502, ORN-ST-1 talebine bağlandı.')).toBeTruthy();
    expect(istenen.some((i) => i.yontem === 'POST' && i.yol === '/logo/ayna/satin-alma-talebi/502/bagla')).toBe(true);
  });
});
