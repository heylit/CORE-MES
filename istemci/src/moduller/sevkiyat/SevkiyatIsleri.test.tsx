import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { emirMuayeneleriniKur } from '../../ortak/arayuz/emir-muayeneleri-yuvasi.tsx';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { FirmaAramaCevabi, SerbestBirakCevabi, SevkiyatIsi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { bugun, gunKaydir } from './bicim.ts';
import { GIDIS_CIKMADI } from './isler.ts';
import { SevkiyatIsleri } from './SevkiyatIsleri.tsx';
import { fazlaSevkSorusu, isSatiri as satir } from './test-verisi.ts';

const BUGUN = bugun();
const SEVKIYATCI: Kullanici = { id: 3, ad: 'Deneme Sevkiyatçı', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku', 'sevkiyat.is-yaz', 'sevkiyat.onayla'] };
const PLANCI: Kullanici = { id: 5, ad: 'Deneme Planlayıcı', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku', 'uretim-emirleri.fason'] };
const DEPOCU: Kullanici = { id: 6, ad: 'Deneme Depocu', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku', 'stok.cikis', 'stok.giris'] };
const OKUYUCU: Kullanici = { id: 4, ad: 'Deneme Okuyucu', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku'] };
const FIRMA = { id: 9, ad: 'Örnek Firma B', kod: 'DENEME-F9', tur: 'musteri', fason: false, adres: null, ilce: null, il: null, noktaId: 3 } satisfies FirmaAramaCevabi['firmalar'][number];

const is = (id: number, tarih = BUGUN) => ({ id, tarih, durum: 'planlandi' as const, tetiklendi: null });
const ARAC = { id: 1, ad: 'ORN Kamyonet', plaka: null, sira: 2, onayli: false, sofor: null, yolaCikis: null, seferNo: 1 };
const HAZIR = satir({ anahtar: 'urun:11', kaynak: 'urun', yon: 'gidis', asama: 'hazir', durum: 'hazir', uretimEmriId: 11, emirNo: 'DENEME-UE-11', istenenTarih: BUGUN });
const HAZIR_DEGIL = satir({ anahtar: 'fason:70', kaynak: 'fason', yon: 'gidis', asama: 'hazir-degil', durum: 'hazir-degil', uretimEmriId: 12, emirNo: 'DENEME-UE-12', isEmriId: 70, opNo: 40, hazirTarihi: BUGUN, ilerleme: 'OP 30 bitti' });
const ARACTA = satir({ anahtar: 'kalem:41', kalemId: 41, kaynak: 'urun', yon: 'gidis', asama: 'planlandi', durum: 'aracta', emirNo: 'DENEME-UE-13', tasima: 'biz', is: is(6), arac: ARAC, kilogram: '85.50', palet: 1 });
const DONUS = satir({ anahtar: 'kalem:43', kalemId: 43, kaynak: 'fason-donus', yon: 'gelis', asama: 'planlandi', durum: 'aracta', emirNo: 'DENEME-UE-14', tasima: 'biz', is: is(7), arac: ARAC, ilerleme: GIDIS_CIKMADI, bagliAnahtar: 'kalem:42' });
const CIKACAK = satir({ anahtar: 'kalem:42', kalemId: 42, kaynak: 'fason', yon: 'gidis', asama: 'depoda', durum: 'onayli', emirNo: 'DENEME-UE-15', tasima: 'biz', is: is(8), arac: { ...ARAC, onayli: true } });
const BEKLEYEN = satir({ anahtar: 'kalem:51', kalemId: 51, kaynak: 'urun', yon: 'gidis', asama: 'havuzda', durum: 'arac-bekliyor', emirNo: 'DENEME-UE-51', tasima: 'biz', sonYazan: { zaman: `${BUGUN}T08:00:00+03:00`, kisiAd: 'Deneme Planlayıcı', yer: 'tum-isler' } });
const SATIRLAR = [HAZIR, HAZIR_DEGIL, ARACTA, DONUS, CIKACAK];

interface Istek { yontem: string; yol: string; govde: unknown }
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function sunucuKur(kullanici: Kullanici, satirlar: SevkiyatIsi[] = SATIRLAR, { birakis = { kalemIdleri: [50] }, fazla = false }: { birakis?: SerbestBirakCevabi; fazla?: boolean } = {}) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const istek = { yontem: ayar?.method ?? 'GET', yol: adres.replace('/api', ''), govde: ayar?.body ? JSON.parse(String(ayar.body)) : undefined };
    istekler.push(istek);
    const sorulur = fazla && !(istek.govde as { fazlaOnayi?: unknown } | undefined)?.fazlaOnayi;
    if (istek.yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (istek.yol.startsWith('/sevkiyat/isler-tablosu?')) return json(200, { satirlar });
    if (istek.yol.startsWith('/sevkiyat/firmalar?')) return json(200, { firmalar: [FIRMA] } satisfies FirmaAramaCevabi);
    if (istek.yol === '/sevkiyat/tum-isler/elle') return json(200, { kalemIdleri: (istek.govde as { donusTarihi: string | null }).donusTarihi === null ? [60] : [60, 61] });
    if (istek.yol === '/sevkiyat/tum-isler/serbest-birak') return json(200, birakis);
    if (istek.yol === '/sevkiyat/kalemler/51/tasima') return json(200, {});
    if (istek.yol === '/sevkiyat/bekleyenler/51/ise-cevir') return sorulur ? json(409, fazlaSevkSorusu({})) : json(200, { is: { id: 99 } });
    if (istek.yol === '/stok/depo-sevk/42/cikis') return sorulur ? json(409, fazlaSevkSorusu({})) : json(200, { kalemId: 42, hareketIdler: [9], uyarilar: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return istekler;
}
// Genel arama ve Ctrl K gibi: aynı adrese de geçmişe yeni adımla gider.
const Git = ({ yol, ad }: { yol: string; ad: string }) => { const git = useNavigate(); return <button type="button" onClick={() => { void git(yol); }}>{ad}</button>; };
const Adres = () => <output data-testid="adres">{useLocation().pathname + useLocation().search}</output>;
async function ac(adres = '/sevkiyat/tum-isler', bekle = /DENEME-|ORN-/) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><SevkiyatIsleri /><Adres /><Link to="/sevkiyat/tum-isler?ara=DENEME-UE-14">öteki emir</Link><Git ad="emri ara" yol="/sevkiyat/tum-isler?ara=DENEME-UE-14" /><Git ad="yeni iş komutu" yol="/sevkiyat/tum-isler?elle=1" /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  await screen.findAllByText(bekle);
}
const adres = () => screen.getByTestId('adres').textContent;
const yazmalar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST');
const sat = (metin: string) => within(screen.getByRole('table', { name: 'Sevkiyat işleri' })).getByText(metin).closest('tr')!;
const cip = (ad: RegExp) => screen.getByRole('button', { name: ad });
const menudenSec = async (no: string, oge: string) => {
  fireEvent.click(screen.getByRole('button', { name: `${no}: diğer işlemler` }));
  fireEvent.click(await screen.findByRole('menuitem', { name: oge }));
};
const ayrintiAc = (no: string) => { fireEvent.click(within(sat(no)).getByRole('button', { name: /^Aç: / })); };
const bilgi = (ad: string) => screen.getByText(ad, { selector: 'dt' }).nextElementSibling?.textContent;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('Sevkiyat işleri: liste', () => {
  it('giden, dönen, kalemsiz ve hazır olmayan işler tek tablodadır; araç, durak, yük, sevki yapan ve isteyen satırda yazar', async () => {
    sunucuKur(OKUYUCU, [...SATIRLAR, BEKLEYEN,
      satir({ anahtar: 'is:9', kaynak: 'elle', yon: 'gidis', asama: 'havuzda', durum: 'arac-bekliyor', malzemeNo: null, malzemeAd: null, adet: null, aciklama: 'ORN-Numune kutusu', firmaAd: 'Örnek Firma C', tasima: 'biz', is: { ...is(9), durum: 'havuzda' } }),
      satir({ anahtar: 'kalem:80', kalemId: 80, kaynak: 'urun', yon: 'gidis', asama: 'tamamlandi', durum: 'yuklendi', emirNo: 'DENEME-UE-80', tasima: 'biz', is: is(10), arac: { ...ARAC, onayli: true }, depo: { kisiAd: 'Deneme Depocu', zaman: `${BUGUN}T05:20:00.000Z`, kabulAdet: null } }),
    ]);
    await ac();
    expect(cip(/^Bugün 8$/).getAttribute('aria-pressed')).toBe('true');
    expect(sat('DENEME-UE-13').textContent).toMatch(/Müşteriye sevk.*Deneme mamul.*Araca verildi.*2\. durak.*ORN Kamyonet.*Bugün.*85,5 kg.*1 palet/);
    expect(sat('DENEME-UE-14').textContent).toContain('Fasondan dönüş');
    expect(sat('ORN-Numune kutusu').textContent).toMatch(/Örnek Firma C.*Elle iş.*Araç bekliyor.*Bilinmiyor.*Siparişsiz/);
    expect(sat('DENEME-UE-80').textContent).toMatch(/Yüklendi.*Deneme Depocu\d\d\.\d\d\.\d{4} 08:20/);
    expect(sat('DENEME-UE-51').textContent).toContain('Deneme Planlayıcı');
    expect(sat('DENEME-UE-12').textContent).toContain('OP 30 bitti');
  });

  it('4731: emirsiz fasonun türü "Fason" yazar; dönüşü fasonda kayıtlı alım satırı bunu söyler', async () => {
    sunucuKur(OKUYUCU, [
      satir({ anahtar: 'kalem:90', kalemId: 90, kaynak: 'elle', elleTuru: 'fason', yon: 'gelis', asama: 'depoda', durum: 'depoda', malzemeAd: 'ORN-Kaplanacak mil', tasima: 'biz' }),
      satir({ anahtar: 'alim:91', kaynak: 'alim', yon: 'gelis', asama: 'hazir', durum: 'hazir', malzemeAd: 'ORN-Kaplama hizmeti', ilerleme: 'Fasonda kayıtlı gönderim var' }),
    ]);
    await ac();
    expect(sat('ORN-Kaplanacak mil').textContent).toContain('Fason');
    expect(sat('ORN-Kaplama hizmeti').textContent).toContain('Fasonda kayıtlı gönderim var');
  });

  it('biten iş çip sayısına girmez, altta kaldığı yazar; araçta kalan yükün son aracı ayrıntıda', async () => {
    sunucuKur(OKUYUCU, [
      satir({ anahtar: 'kalem:92', kalemId: 92, kaynak: 'urun', yon: 'gidis', asama: 'tamamlandi', durum: 'tamamlandi', emirNo: 'DENEME-UE-92', tasima: 'biz', is: is(92) }),
      satir({ anahtar: 'kalem:93', kalemId: 93, kaynak: 'urun', yon: 'gidis', asama: 'tamamlandi', durum: 'yuklendi', aractaKaldi: true, emirNo: 'DENEME-UE-93', tasima: 'biz', is: { ...is(93), durum: 'havuzda' }, yapilamadi: { sayi: 1, not: null, aracAd: 'ORN Kamyonet' } }),
    ]);
    await ac();
    expect(cip(/^Bugün 1$/)).toBeTruthy();
    expect(screen.getByText('Biten 1 iş altta')).toBeTruthy();
    ayrintiAc('DENEME-UE-93');
    expect(bilgi('Son araç')).toBe('ORN Kamyonet');
  });

  it('gün çipleri listeyi daraltır, sayısı açık işlerdir; dönem yalnız "Hepsi"ndedir', async () => {
    const istekler = sunucuKur(OKUYUCU, [ARACTA, satir({ ...ARACTA, anahtar: 'kalem:61', emirNo: 'DENEME-UE-61', is: is(61, gunKaydir(BUGUN, -2)) }), satir({ ...ARACTA, anahtar: 'kalem:62', emirNo: 'DENEME-UE-62', is: is(62, gunKaydir(BUGUN, 1)) })]);
    await ac();
    expect(screen.getByRole('group', { name: 'Gün' }).textContent).toBe('Geciken 1Bugün 2Yarın 1Hepsi 3');
    expect(sat('DENEME-UE-61').textContent).toContain('2 gün gecikti');
    expect(screen.queryByLabelText('Dönem')).toBeNull();
    fireEvent.click(cip(/^Yarın/));
    expect([screen.queryByText('DENEME-UE-61'), screen.queryByText('DENEME-UE-13'), !!screen.getByText('DENEME-UE-62')]).toEqual([null, null, true]);
    fireEvent.click(cip(/^Hepsi/));
    fireEvent.change(screen.getByLabelText('Dönem'), { target: { value: 'tumu' } });
    await waitFor(() => expect(istekler.at(-1)!.yol).toBe('/sevkiyat/isler-tablosu?baslangic=2000-01-01&bitis=2099-12-31'));
  });

  it('K25: "Geciken" kartının adresi geciken çipini açar; ileri güne verilmiş geciken iş görünür, çip değişince adres sadeleşir', async () => {
    sunucuKur(OKUYUCU, [ARACTA, satir({ ...ARACTA, anahtar: 'kalem:62', emirNo: 'DENEME-UE-62', istenenTarih: gunKaydir(BUGUN, -1), is: is(62, gunKaydir(BUGUN, 1)) })]);
    await ac('/sevkiyat/tum-isler?gun=geciken&dil=x', /DENEME-UE-62/);
    expect([cip(/^Geciken 1$/).getAttribute('aria-pressed'), screen.queryByText('DENEME-UE-13')]).toEqual(['true', null]);
    fireEvent.click(cip(/^Bugün/));
    expect([!!screen.getByText('DENEME-UE-13'), screen.queryByText('DENEME-UE-62'), adres()]).toEqual([true, null, '/sevkiyat/tum-isler?dil=x']);
  });

  it('araca göre gruplanır; araçsız işler ayrı gruptadır', async () => {
    sunucuKur(OKUYUCU);
    await ac();
    fireEvent.click(screen.getByLabelText('Tablo seçenekleri', { selector: 'summary' }));
    fireEvent.click(screen.getByLabelText('Araca göre'));
    expect(screen.getByRole('button', { name: /^Araçsız/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^ORN Kamyonet/ }));
    expect([screen.queryByText('DENEME-UE-13'), !!screen.getByText('DENEME-UE-11')]).toEqual([null, true]);
  });

  it('genel aramadan gelen emir no bütün tarihlerde ve bütün günlerde aranır (932 a)', async () => {
    const istekler = sunucuKur(OKUYUCU);
    await ac('/sevkiyat/tum-isler?ara=DENEME-UE-13&gorunum=sevkiyat');
    expect(screen.queryByText('DENEME-UE-14')).toBeNull();
    expect((screen.getByPlaceholderText('Firma, malzeme, sipariş, emir, araç') as HTMLInputElement).value).toBe('DENEME-UE-13');
    expect(cip(/^Hepsi/).getAttribute('aria-pressed')).toBe('true');
    expect(istekler.filter((i) => i.yol.startsWith('/sevkiyat/isler-tablosu?')).every((i) => i.yol.includes('baslangic=2000-01-01'))).toBe(true);
  });

  it('aranan adreste durur ve seçili günü değiştirmez; açık sayfaya gelen emir günü ve dönemi açar (5237)', async () => {
    const istekler = sunucuKur(OKUYUCU);
    await ac();
    const kutu = () => screen.getByPlaceholderText('Firma, malzeme, sipariş, emir, araç') as HTMLInputElement;
    const secili = (ad: RegExp) => cip(ad).getAttribute('aria-pressed');
    for (const metin of ['DENEME', 'DENEME-UE-13']) {
      fireEvent.change(kutu(), { target: { value: metin } });
      await waitFor(() => { expect(adres()).toBe(`/sevkiyat/tum-isler?ara=${metin}`); });
      expect([kutu().value, secili(/^Bugün/), secili(/^Hepsi/)]).toEqual([metin, 'true', 'false']);
    }
    expect(istekler.some((i) => i.yol.includes('baslangic=2000-01-01'))).toBe(false);
    fireEvent.click(screen.getByRole('link', { name: 'öteki emir' }));
    await waitFor(() => { expect([kutu().value, secili(/^Bugün/), secili(/^Hepsi/)]).toEqual(['DENEME-UE-14', 'false', 'true']); });
    await waitFor(() => { expect(istekler.some((i) => i.yol.includes('baslangic=2000-01-01'))).toBe(true); });
    fireEvent.click(cip(/^Yarın/));
    fireEvent.change(kutu(), { target: { value: '' } });
    await waitFor(() => { expect(adres()).toBe('/sevkiyat/tum-isler'); });
    expect(secili(/^Yarın/)).toBe('true');
  });

  it('gün değiştirildikten sonra aynı emir yeniden aranınca gün yine açılır; yeni iş komutu aramayı ve günü değiştirmez (5237)', async () => {
    sunucuKur(SEVKIYATCI);
    await ac();
    const git = (ad: string) => { fireEvent.click(screen.getByRole('button', { name: ad })); };
    const secili = (ad: RegExp) => cip(ad).getAttribute('aria-pressed');
    git('emri ara');
    await waitFor(() => { expect(secili(/^Hepsi/)).toBe('true'); });
    fireEvent.click(cip(/^Yarın/));
    expect(secili(/^Yarın/)).toBe('true');
    git('emri ara');
    await waitFor(() => { expect(secili(/^Hepsi/)).toBe('true'); });
    fireEvent.click(cip(/^Yarın/));
    git('yeni iş komutu');
    await screen.findByRole('dialog');
    await waitFor(() => { expect(adres()).toBe('/sevkiyat/tum-isler?ara=DENEME-UE-14'); });
    expect(secili(/^Yarın/)).toBe('true');
  });

  it('satır ayrıntısı bilinmeyeni uydurmaz, yolu gösterir ve bağlı gidişi açar', async () => {
    sunucuKur(OKUYUCU);
    await ac();
    ayrintiAc('DENEME-UE-14');
    expect([bilgi('Yük'), bilgi('Ölçü'), bilgi('Depo')]).toEqual(['Bilinmiyor', '—', 'Bekliyor, gidiş henüz depodan çıkmadı']);
    expect(screen.getByRole('list', { name: 'İşin yolu' }).querySelector('[aria-current="step"]')!.textContent).toBe('Gidişin depo çıkışı');
    fireEvent.click(screen.getByRole('button', { name: 'Bugün · Onaylı' }));
    await waitFor(() => expect(screen.queryByText('DENEME-UE-13')).toBeNull());
    expect(bilgi('İş')).toBe('Fasona gidiş · Gidecek');
  });

  it('5526: ayrıntıda emrin kaynağında muayene bölümü çizilir', async () => {
    emirMuayeneleriniKur(({ emirId, cerceve }) => <>{cerceve(<p>ORN muayene {emirId}</p>)}</>);
    try {
      sunucuKur(SEVKIYATCI);
      await ac();
      ayrintiAc('DENEME-UE-11');
      expect(await screen.findByText('ORN muayene 11')).toBeTruthy();
      expect(screen.getByRole('heading', { name: 'Kaynağında muayene' })).toBeTruthy();
    } finally { emirMuayeneleriniKur(null); }
  });

  it('4316 dil birliği: yön Gidecek/Gelecek, taşıma Firma getirir; eski adlar yok', async () => {
    sunucuKur(OKUYUCU, [...SATIRLAR,
      satir({ anahtar: 'kalem:44', kalemId: 44, kaynak: 'alim', yon: 'gelis', asama: 'depoda', durum: 'depoda', siparisNo: 'DENEME-SA-44', tasima: 'firma' }),
      satir({ anahtar: 'kalem:45', kalemId: 45, kaynak: 'urun', yon: 'gidis', asama: 'depoda', durum: 'depoda', siparisNo: 'DENEME-SA-45', tasima: 'firma' })]);
    await ac();
    expect(sat('DENEME-SA-44').textContent).toMatch(/Malzeme alma.*Depo kabulü bekliyor.*Firma getirir.*Gelecek/);
    expect(sat('DENEME-SA-45').textContent).toMatch(/Depo çıkışı bekliyor.*Firma alır.*Gidecek/);
    for (const eski of [/Alınacak/, /Sevk edilecek/, /Sevk yok/, /\bGiden\b/, /\bGelen\b/, /Son çıkış bekliyor/, /(?<!Depo k)abul bekliyor/]) expect(document.body.textContent).not.toMatch(eski);
  });

  it('4827: siparişten fazla sevke alınan işler "Fazla" çipinde toplanır; fazla yoksa çip yok; onayın notu ayrıntıda yazar', async () => {
    const fazla = { istenen: '10', gerceklesen: '13', birim: 'adet', fazla: '3', bildirilen: 0, durum: 'acik' as const, kabul: null };
    const onay = { fazla: '3.0000', siparisAdedi: '10.0000', kisiAd: 'Deneme Onaylayan', zaman: '2026-12-23T07:05:00Z', aciklama: 'ORN yedek' };
    sunucuKur(SEVKIYATCI, [{ ...BEKLEYEN, satisSatirId: 31, fazla }, { ...BEKLEYEN, anahtar: 'kalem:77', kalemId: 77, emirNo: 'DENEME-UE-77', satisSatirId: 32, fazla: { ...fazla, durum: 'kabul' }, fazlaOnaylari: [onay] }]);
    await ac();
    ayrintiAc('DENEME-UE-77');
    expect(bilgi('Siparişte fazla')).toBe('Fazla +3 adet, kabul edildi');
    expect(bilgi('Fazla sevk onayı')).toBe('3 adet · Deneme Onaylayan · 23.12.2026 10:05sipariş 10, not: ORN yedek');
    fireEvent.click(cip(/^Fazla 1$/));
    expect(screen.getByRole('button', { name: 'Deneme mamul: Fazla +3 adet. Ayrıntı' })).toBeTruthy();
    expect(screen.queryByText('DENEME-UE-77')).toBeNull();
    cleanup();
    sunucuKur(SEVKIYATCI);
    await ac();
    expect(screen.queryByRole('button', { name: /^Fazla \d/ })).toBeNull();
  });
});

describe('Sevkiyat işleri: sevke gönderme', () => {
  it('hazır iş gönderilir; hazır olmayan gerekçeyle erken çıkarılır', async () => {
    const istekler = sunucuKur(SEVKIYATCI);
    await ac();
    fireEvent.click(within(sat('DENEME-UE-11')).getByRole('button', { name: 'Sevke gönder' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/sevkiyat/tum-isler/serbest-birak', govde: { anahtarlar: ['urun:11'], tasima: 'biz', erkenGerekce: null } });

    const kapali = within(sat('DENEME-UE-12')).getByRole('button', { name: 'Sevke gönder' }) as HTMLButtonElement;
    expect([kapali.disabled, kapali.title]).toEqual([true, 'Önceki adım bitince açılır (OP 30 bitti)']);
    await menudenSec('DENEME-UE-12', 'Hazır olmadan çıkar');
    const p = await screen.findByRole('dialog');
    expect((within(p).getByRole('button', { name: /Firma alır/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: 'kısa' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Şimdi sevke çıkar' }));
    expect(await within(p).findByText('Gerekçe en az 10 karakter olmalı.')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(1);
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: 'Son kontrol bitti, emir kapatılmadı' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Şimdi sevke çıkar' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(2));
    expect(yazmalar(istekler)[1]!.govde).toEqual({ anahtarlar: ['fason:70'], tasima: 'biz', erkenGerekce: 'Son kontrol bitti, emir kapatılmadı' });
  });

  it('4389: cevaptaki uyarı (üst kayıt yerine partileri bırakıldı) bildirimde görünür', async () => {
    const uyari = 'DENEME-UE-11 partilere dağıtılmış; yerine partileri bırakıldı.';
    sunucuKur(SEVKIYATCI, SATIRLAR, { birakis: { kalemIdleri: [50, 51], uyarilar: [uyari] } });
    await ac();
    fireEvent.click(within(sat('DENEME-UE-11')).getByRole('button', { name: 'Sevke gönder' }));
    expect(await screen.findByText(uyari)).toBeTruthy();
  });

  it('3429-3 F4, 3925: emirsiz satış kalemi sipariş no ve kendi birimiyle görünür, sevkiyat gönderir', async () => {
    const istekler = sunucuKur(SEVKIYATCI, [satir({ anahtar: 'siparis:21', kaynak: 'siparis', yon: 'gidis', asama: 'hazir', durum: 'hazir', siparisNo: 'ORN-SS-1', istenenTarih: BUGUN, adet: '5', birim: 'kg' })]);
    await ac();
    expect(sat('ORN-SS-1').textContent).toMatch(/5 kg.*Sevkiyata hazır/);
    fireEvent.click(within(sat('ORN-SS-1')).getByRole('button', { name: 'Sevke gönder' }));
    await waitFor(() => expect(yazmalar(istekler)[0]?.govde).toMatchObject({ anahtarlar: ['siparis:21'], tasima: 'biz' }));
  });

  it('3361: toplu gönderme yalnız hazırı yollar ve atlananı söyler; hiç uygun yoksa istek gitmez', async () => {
    const istekler = sunucuKur(SEVKIYATCI);
    await ac();
    const toplu = (ad: string) => { fireEvent.click(within(screen.getByRole('toolbar')).getByRole('button', { name: ad })); };
    const kutu = (no: string) => { fireEvent.click(within(sat(no)).getByRole('checkbox')); };
    kutu('DENEME-UE-12');
    toplu('Sevke gönder');
    expect(await screen.findByText(/^1 iş atlandı/)).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
    if (!screen.queryByRole('toolbar')) kutu('DENEME-UE-12');
    kutu('DENEME-UE-11'); kutu('DENEME-UE-13');
    toplu('Firma taşır');
    await waitFor(() => expect(yazmalar(istekler).map((i) => i.govde)).toEqual([{ anahtarlar: ['urun:11'], tasima: 'firma', erkenGerekce: null }]));
    expect(await screen.findByText(/^2 iş atlandı/)).toBeTruthy();
  });

  it('5276: birden çok iş toplu gönderilirken sayı söylenip onay sorulur; vazgeçince yazma olmaz, seçim kalır', async () => {
    const istekler = sunucuKur(SEVKIYATCI, [...SATIRLAR, satir({ ...HAZIR, anahtar: 'urun:19', uretimEmriId: 19, emirNo: 'DENEME-UE-19' })]);
    await ac();
    const toplu = (ad: string) => { fireEvent.click(within(screen.getByRole('toolbar')).getByRole('button', { name: ad })); };
    for (const no of ['DENEME-UE-11', 'DENEME-UE-19', 'DENEME-UE-13']) fireEvent.click(within(sat(no)).getByRole('checkbox'));
    toplu('Firma taşır');
    const p = await screen.findByRole('dialog', { name: '2 iş firma taşır diye yazılsın mı?' });
    expect(within(p).getByText(/^1 iş atlanacak: hazır değil/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(yazmalar(istekler)).toHaveLength(0);
    expect(within(screen.getByRole('toolbar')).getByRole('status').textContent).toBe('3 seçili');
    toplu('Sevke gönder');
    fireEvent.click(within(await screen.findByRole('dialog', { name: '2 iş sevke gönderilsin mi?' })).getByRole('button', { name: 'Sevke gönder' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(yazmalar(istekler).map((i) => i.govde)).toEqual([{ anahtarlar: ['urun:11', 'urun:19'], tasima: 'biz', erkenGerekce: null }]);
  });

  it('sahibi modül kendi işini gönderir; erken çıkış sevkiyat.onayla olmadan kilitlidir', async () => {
    sunucuKur(PLANCI);
    await ac();
    expect(within(sat('DENEME-UE-11')).queryByRole('button', { name: 'Sevke gönder' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yeni iş' })).toBeNull();
    await menudenSec('DENEME-UE-12', 'Hazır olmadan çıkar');
    const p = await screen.findByRole('dialog');
    expect(within(p).getByText(/yalnız sevkiyat sorumlusu ya da yönetici yapar/)).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'Şimdi sevke çıkar' })).toBeNull();
  });
});

describe('Sevkiyat işleri: araç ve depo', () => {
  it('Test T9: araçtaki iş "Gününde aç" ile gününe gider, yazma yoktur', async () => {
    const istekler = sunucuKur(SEVKIYATCI);
    await ac();
    fireEvent.click(within(sat('DENEME-UE-13')).getByRole('button', { name: 'Gününde aç' }));
    await waitFor(() => expect(adres()).toBe(`/sevkiyat/hafta?tarih=${BUGUN}`));
    expect(yazmalar(istekler)).toHaveLength(0);
  });

  it('araç bekleyen iş "Bugüne al" ile plana girer; noktasız iş plana gönderilir; taşıma değişir', async () => {
    const istekler = sunucuKur(SEVKIYATCI, [BEKLEYEN, satir({ anahtar: 'kalem:52', kalemId: 52, kaynak: 'alim', yon: 'gelis', asama: 'havuzda', durum: 'arac-bekliyor', siparisNo: 'DENEME-SA-52', tasima: 'biz', noktaId: null })]);
    await ac();
    expect(within(sat('DENEME-SA-52')).queryByRole('button', { name: 'Bugüne al' })).toBeNull();
    expect(within(sat('DENEME-SA-52')).getByRole('button', { name: 'İşe çevir' })).toBeTruthy();
    expect(sat('DENEME-SA-52').textContent).toContain('Sevk noktası yok');
    fireEvent.click(within(sat('DENEME-UE-51')).getByRole('button', { name: 'Bugüne al' }));
    await waitFor(() => expect(yazmalar(istekler).map((i) => i.yol)).toEqual(['/sevkiyat/bekleyenler/51/ise-cevir']));
    expect(yazmalar(istekler)[0]!.govde).toMatchObject({ tarih: BUGUN, tur: 'teslimat', birakisNoktasiId: 3, alisNoktasiId: null, paletSayisi: null, agirlikKilogram: null });
    await menudenSec('DENEME-UE-51', 'Taşımayı değiştir');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Firma alır/ }));
    await waitFor(() => expect(yazmalar(istekler).at(-1)).toMatchObject({ yol: '/sevkiyat/kalemler/51/tasima', govde: { tasima: 'firma' } }));
  });

  it('4819: "Bugüne al" siparişi aşarsa önce sorulur; vazgeçilince iş alınmaz, onaylanınca görülen fazlayla alınır', async () => {
    const istekler = sunucuKur(SEVKIYATCI, [BEKLEYEN], { fazla: true });
    await ac();
    const al = () => { fireEvent.click(within(sat('DENEME-UE-51')).getByRole('button', { name: 'Bugüne al' })); };
    al();
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(yazmalar(istekler)).toHaveLength(1);
    expect(document.body.textContent).not.toMatch(/sevk planına alındı|onay ister|Güne alınamadı/);
    al();
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Yine de sevk et' }));
    expect(await screen.findByText(/bugünün sevk planına alındı/)).toBeTruthy();
    expect(yazmalar(istekler).map((i) => (i.govde as { fazlaOnayi?: unknown }).fazlaOnayi)).toEqual([undefined, undefined, [{ satirId: 31, takvimId: null, fazla: 3 }]]);
  });

  it('4819: depocu çıkışı yapar; sipariş aşılırsa önce sorulur, vazgeçilince ileti yok', async () => {
    const istekler = sunucuKur(DEPOCU, SATIRLAR, { fazla: true });
    await ac();
    expect(screen.queryByRole('button', { name: 'Sevke gönder' })).toBeNull();
    const cikis = within(sat('DENEME-UE-15')).getByRole('button', { name: 'Çıkışı yap' });
    fireEvent.click(cikis);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(cikis.hasAttribute('disabled')).toBe(false));
    expect(screen.queryByText(/Depo çıkışı yapıldı|onay ister/)).toBeNull();
    fireEvent.click(cikis);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Yine de sevk et' }));
    expect(await screen.findByText(/^Depo çıkışı yapıldı · 10 adet: Örnek Firma B konumuna geçti/)).toBeTruthy();
    expect(yazmalar(istekler).map((i) => i.govde)).toEqual([{}, {}, { fazlaOnayi: [{ satirId: 31, takvimId: null, fazla: 3 }] }]);
  });

  it('depocu gelen işi kabul sayfasında açar; okuyucu yazma düğmesi ve seçim kutusu görmez', async () => {
    const gelen = satir({ anahtar: 'kalem:46', kalemId: 46, kaynak: 'alim', yon: 'gelis', asama: 'depoda', durum: 'depoda', siparisNo: 'DENEME-SA-46', tasima: 'biz', is: { ...is(9), durum: 'tamamlandi' } });
    sunucuKur(DEPOCU, [gelen]);
    await ac();
    fireEvent.click(within(sat('DENEME-SA-46')).getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(adres()).toBe('/stok/mal-kabul?sevkKalemi=46'));
    cleanup();
    sunucuKur(OKUYUCU, [...SATIRLAR, BEKLEYEN, gelen]);
    await ac();
    expect(screen.queryAllByRole('button', { name: /^(Sevke gönder|Çıkışı yap|Kabul et|Bugüne al|İşe çevir|Yeni iş)$/ })).toHaveLength(0);
    expect(within(screen.getByRole('table', { name: 'Sevkiyat işleri' })).queryByRole('checkbox')).toBeNull();
    await menudenSec('DENEME-UE-13', 'Gününde aç');
    await waitFor(() => expect(adres()).toBe(`/sevkiyat/hafta?tarih=${BUGUN}`));
  });

  it('K17: yoldaki işin düğmesi aracının dönüş penceresini kendi gününde açar; kabul menüye iner, okuyan düğmeyi görmez', async () => {
    const gelen = satir({ anahtar: 'kalem:47', kalemId: 47, kaynak: 'alim', yon: 'gelis', asama: 'depoda', durum: 'yolda', siparisNo: 'DENEME-SA-47', tasima: 'biz', is: { ...is(12), durum: 'yolda' }, arac: { ...ARAC, onayli: true } });
    const istekler = sunucuKur({ ...SEVKIYATCI, islemler: [...SEVKIYATCI.islemler, ...DEPOCU.islemler] }, [gelen]);
    await ac();
    fireEvent.click(within(sat('DENEME-SA-47')).getByRole('button', { name: 'Sonucu gir' }));
    await screen.findByRole('dialog', { name: /dönüş sonuçları$/ });
    expect(istekler.some((i) => i.yol === `/sevkiyat/planlar/${BUGUN}`)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await menudenSec('DENEME-SA-47', 'Kabul et');
    await waitFor(() => expect(adres()).toBe('/stok/mal-kabul?sevkKalemi=47'));
    expect(yazmalar(istekler)).toHaveLength(0);
    cleanup();
    sunucuKur(SEVKIYATCI, [gelen]);
    await ac();
    fireEvent.click(screen.getByRole('button', { name: 'DENEME-SA-47: diğer işlemler' }));
    await screen.findByRole('menuitem', { name: 'Gününde aç' });
    expect(screen.queryByRole('menuitem', { name: 'Kabul et' })).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU, [gelen]);
    await ac();
    expect(screen.queryByRole('button', { name: 'Sonucu gir' })).toBeNull();
  });

  it('EM-6 (kart 1842): Etiket Merkezi\'ni gören giden ürünün koli etiketini oradan açar; fasonda öğe yok', async () => {
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.etiket-merkezi'] });
    await ac();
    fireEvent.click(screen.getByRole('button', { name: 'DENEME-UE-15: diğer işlemler' }));
    expect((await screen.findAllByRole('menuitem')).map((x) => x.textContent)).toEqual(['Gününde aç']);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await menudenSec('DENEME-UE-13', 'Koli etiketi');
    await waitFor(() => expect(adres()).toBe('/etiket-merkezi?tur=sevk-koli&id=41'));
  });
});

describe('Sevkiyat işleri: yeni iş', () => {
  const TAM: Kullanici = { ...SEVKIYATCI, islemler: [...SEVKIYATCI.islemler, 'sevkiyat.tanim-yaz', 'sevkiyat.plan-yaz'] };
  const formuAc = async () => { fireEvent.click(screen.getByRole('button', { name: 'Yeni iş' })); return within(await screen.findByRole('dialog', { name: 'Yeni iş' })); };
  const yaz = (f: ReturnType<typeof within>, alan: RegExp, value: string) => { fireEvent.change(f.getByLabelText(alan), { target: { value } }); };
  const ADRESLI = satir({ anahtar: 'kalem:60', kalemId: 60, kaynak: 'elle', elleTuru: 'evrak', yon: 'gidis', asama: 'havuzda', durum: 'arac-bekliyor', tasima: 'biz', malzemeNo: null, malzemeAd: null, firmaId: null, firmaAd: 'ORN Sanayi 12', aciklama: 'ORN evrak', noktaId: null, yer: null });

  it('dönüşlü gidiş dönüş gününü taşır ve liste bütün günlere geçer; eski türler aynı kalır', async () => {
    const istekler = sunucuKur(TAM);
    await ac();
    const form = await formuAc();
    fireEvent.click(form.getByRole('button', { name: 'Kalibrasyon' }));
    fireEvent.change(form.getByRole('searchbox', { name: /^Nereye: firma/ }), { target: { value: 'örnek' } });
    fireEvent.click(await form.findByRole('button', { name: /Örnek Firma B/ }));
    yaz(form, /^Ne \*/, 'Kalibrasyona giden mastar'); yaz(form, /^Miktar/, '2');
    fireEvent.click(form.getByLabelText('Dönüşlü (geri gelecek)'));
    yaz(form, /^Dönüş günü/, '2099-01-10');
    fireEvent.submit(screen.getByRole('dialog', { name: 'Yeni iş' }).querySelector('form')!);
    await waitFor(() => expect(yazmalar(istekler).map((i) => i.yol)).toEqual(['/sevkiyat/tum-isler/elle']));
    expect(yazmalar(istekler)[0]!.govde).toEqual({
      tur: 'kalibrasyon', yon: 'gidis', firmaId: 9, yerMetni: null, kilogram: null, malzemeNo: null, adet: '2', istenenTarih: BUGUN, aciklama: 'Kalibrasyona giden mastar', tasima: 'biz', donusTarihi: '2099-01-10',
    });
    expect(await screen.findByText('İş ve dönüşü kaydedildi.')).toBeTruthy();
    expect(cip(/^Hepsi/).getAttribute('aria-pressed')).toBe('true');
  });

  it('K14: malzeme alma kayıtsız adresle girilir; "bir malzeme daha" formu açık tutar, yeri ve günü korur', async () => {
    const istekler = sunucuKur(TAM);
    await ac();
    const form = await formuAc(), devam = screen.getByRole('button', { name: 'Kaydet, bir malzeme daha' });
    expect(form.queryByLabelText(/^Yön/)).toBeNull();
    expect(form.queryByLabelText(/^Dönüşlü/)).toBeNull();
    fireEvent.click(form.getByRole('button', { name: 'Kayıtlı değil, adres yazacağım' }));
    yaz(form, /^Ne \*/, 'ORN lama');
    fireEvent.click(devam);
    expect(form.getByText('Yeri ya da adresi yazın.')).toBeTruthy();
    yaz(form, /yer ya da adres/, 'ORN Sanayi 12'); yaz(form, /^Ölçü/, '40x10'); yaz(form, /^Miktar/, '2 boy'); yaz(form, /^Ağırlık/, 'kırk');
    fireEvent.click(devam);
    expect(form.getByText('Sayı yazın, ör. 40 ya da 40,5.')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
    yaz(form, /^Ağırlık/, '40,5'); yaz(form, /^Sipariş ya da emir/, 'ORN-S1'); yaz(form, /^Not/, 'ORN not');
    fireEvent.click(devam);
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]!.govde).toEqual({
      tur: 'malzeme', yon: 'gelis', firmaId: null, yerMetni: 'ORN Sanayi 12', kilogram: 40.5, malzemeNo: null, adet: null, istenenTarih: BUGUN, aciklama: 'ORN lama · 40x10 · 2 boy · ORN-S1 · ORN not', tasima: 'biz', donusTarihi: null,
    });
    await waitFor(() => expect((form.getByLabelText(/^Ne \*/) as HTMLInputElement).value).toBe(''));
    expect((form.getByLabelText(/yer ya da adres/) as HTMLInputElement).value).toBe('ORN Sanayi 12');
    // Son işi de "bir malzeme daha" ile kaydeden boş formdan araç seçimine geçebilir.
    expect(screen.queryByRole('button', { name: 'Vazgeç' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydedilen 1 işle devam et' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Yeni iş' })).toBeNull());
    expect(yazmalar(istekler)).toHaveLength(1);
  });

  it('K14: "bir malzeme daha" ile kaydedilen iki iş birlikte araca gider', async () => {
    const satirlar = [...SATIRLAR], istekler = sunucuKur(TAM, satirlar), asil = globalThis.fetch;
    const yerli = (id: number, aciklama: string) => ({ ...ADRESLI, anahtar: `kalem:${String(id)}`, kalemId: id, elleTuru: 'malzeme' as const, yon: 'gelis' as const, aciklama, noktaId: 5, yer: { noktaId: 5, ad: 'ORN Sanayi 12', adres: null } });
    let no = 69;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      if (!adres.endsWith('/tum-isler/elle')) return asil(adres, ayar);
      const g = JSON.parse(String(ayar!.body)) as { aciklama: string };
      istekler.push({ yontem: 'POST', yol: '/sevkiyat/tum-isler/elle', govde: g });
      satirlar.push(yerli(no += 1, g.aciklama));
      return json(200, { kalemIdleri: [no] });
    }));
    await ac();
    const form = await formuAc();
    fireEvent.click(form.getByRole('button', { name: 'Kayıtlı değil, adres yazacağım' }));
    yaz(form, /yer ya da adres/, 'ORN Sanayi 12'); yaz(form, /^Ne \*/, 'ORN lama');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet, bir malzeme daha' }));
    await waitFor(() => expect((form.getByLabelText(/^Ne \*/) as HTMLInputElement).value).toBe(''));
    yaz(form, /^Ne \*/, 'ORN kare');
    fireEvent.submit(screen.getByRole('dialog', { name: 'Yeni iş' }).querySelector('form')!);
    expect(await screen.findByRole('dialog', { name: /^2 iş/ })).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(2);
  });

  it('K14: evrak ve araç bakımında ölçü, miktar ve ağırlık sorulmaz; tür değişmeden yazılmış olan da gitmez', async () => {
    const istekler = sunucuKur(TAM);
    await ac();
    const form = await formuAc();
    fireEvent.click(form.getByRole('button', { name: 'Kayıtlı değil, adres yazacağım' }));
    yaz(form, /yer ya da adres/, 'ORN Sanayi 12'); yaz(form, /^Ne \*/, 'ORN sözleşme'); yaz(form, /^Ölçü/, '40x10'); yaz(form, /^Miktar/, '2'); yaz(form, /^Ağırlık/, 'kırk');
    fireEvent.click(form.getByRole('button', { name: 'Evrak' }));
    expect(form.queryByLabelText(/^(Ölçü|Miktar|Ağırlık)/)).toBeNull();
    fireEvent.submit(screen.getByRole('dialog', { name: 'Yeni iş' }).querySelector('form')!);
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]!.govde).toMatchObject({ tur: 'evrak', kilogram: null, adet: null, aciklama: 'ORN sözleşme' });
  });

  it('K15: nokta tanımlayamayan kişi işaretlenmemiş işte düğme değil "Yeri işaretlenecek" yazısını görür', async () => {
    const { islemler } = TAM;
    sunucuKur({ ...TAM, islemler: islemler.filter((i) => i !== 'sevkiyat.tanim-yaz') }, [...SATIRLAR, ADRESLI]);
    await ac();
    const s = within(sat('ORN Sanayi 12'));
    expect(s.queryByRole('button', { name: /İşe çevir|Bugüne al|Araca ver|Yerini işaretle/ })).toBeNull();
    expect(s.getAllByText('Yeri işaretlenecek').length).toBeGreaterThan(1);
  });

  it('K15: kaydedilen işin yeri belli değilse önce yer işaretlenir; satırda da "Yerini işaretle" durur', async () => {
    sunucuKur(TAM, [...SATIRLAR, ADRESLI]);
    await ac();
    expect(sat('ORN Sanayi 12').textContent).toMatch(/Evrak.*Yeri işaretlenecek/);
    const form = await formuAc();
    fireEvent.click(form.getByRole('button', { name: 'Evrak' }));
    fireEvent.click(form.getByRole('button', { name: 'Kayıtlı değil, adres yazacağım' }));
    yaz(form, /yer ya da adres/, 'ORN Sanayi 12'); yaz(form, /^Ne \*/, 'ORN evrak');
    fireEvent.submit(screen.getByRole('dialog', { name: 'Yeni iş' }).querySelector('form')!);
    const pencere = await screen.findByRole('dialog', { name: 'Yerini işaretle' });
    expect((within(pencere).getByRole('button', { name: 'Yerini kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(within(sat('ORN Sanayi 12')).getByRole('button', { name: 'Yerini işaretle' }));
    expect(await screen.findByRole('dialog', { name: 'Yerini işaretle' })).toBeTruthy();
  });

  it('K15: yer işaretlenince liste yenilenir ve araç seçme penceresi açılır; yer ikinci kez sorulmaz', async () => {
    const satirlar = [...SATIRLAR, ADRESLI], istekler = sunucuKur(TAM, satirlar), asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      if (adres.includes('/sevkiyat/arama?')) return json(200, { sonuclar: [{ tur: 'yer', ad: 'ORN Sanayi 12', kategori: 'Cadde', baglam: null, enlem: 39.95, boylam: 32.75 }], kisaBaglanti: false, dizinVar: true });
      if (adres.endsWith('/kalemler/60/yer')) {
        istekler.push({ yontem: 'POST', yol: adres.replace('/api', ''), govde: JSON.parse(String(ayar!.body)) });
        satirlar[satirlar.length - 1] = { ...ADRESLI, noktaId: 5, yer: { noktaId: 5, ad: 'ORN Sanayi 12', adres: null } };
        return json(200, { satir: {} });
      }
      return asil(adres, ayar);
    }));
    await ac('/sevkiyat/tum-isler?elle=1');
    const form = within(await screen.findByRole('dialog', { name: 'Yeni iş' }));
    fireEvent.click(form.getByRole('button', { name: 'Evrak' }));
    fireEvent.click(form.getByRole('button', { name: 'Kayıtlı değil, adres yazacağım' }));
    yaz(form, /yer ya da adres/, 'ORN Sanayi 12'); yaz(form, /^Ne \*/, 'ORN evrak');
    fireEvent.submit(screen.getByRole('dialog', { name: 'Yeni iş' }).querySelector('form')!);
    const pencere = within(await screen.findByRole('dialog', { name: 'Yerini işaretle' }));
    fireEvent.click(await pencere.findByRole('button', { name: /Cadde/ }));
    fireEvent.click(pencere.getByRole('button', { name: 'Yerini kaydet' }));
    expect(await screen.findByRole('dialog', { name: 'ORN evrak işini araca ver' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Yerini işaretle' })).toBeNull();
    expect(istekler.find((i) => i.yol === '/sevkiyat/kalemler/60/yer')?.govde).toEqual({ enlem: 39.95, boylam: 32.75 });
  });

  describe('5276: iş açan herkes kayıtlı firma arar', () => {
    const PLANLAMA: Kullanici = { ...TAM, islemler: TAM.islemler.filter((i) => i !== 'sevkiyat.tanim-yaz') };
    const kayit = (ek: Partial<SevkiyatIsi>) => satir({ anahtar: 'kalem:60', kalemId: 60, kaynak: 'elle', elleTuru: 'malzeme', yon: 'gelis', asama: 'havuzda', durum: 'arac-bekliyor', tasima: 'biz', malzemeNo: null, malzemeAd: null, firmaId: 9, firmaAd: FIRMA.ad, aciklama: 'ORN lama', ...ek });
    const firmaSec = async (form: ReturnType<typeof within>) => { fireEvent.change(form.getByRole('searchbox', { name: /^Nereden: firma/ }), { target: { value: 'örnek' } }); fireEvent.click(await form.findByRole('button', { name: /Örnek Firma B/ })); };
    const firmaCevabi = (ek: Partial<typeof FIRMA> | { noktaId: null }) => { const asil = globalThis.fetch; vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => (adres.includes('/sevkiyat/firmalar?') ? json(200, { firmalar: [{ ...FIRMA, ...ek }] }) : asil(adres, ayar)))); };

    it('nokta tanımlayamayan kişi de firmayı seçer ve araca verir', async () => {
      const istekler = sunucuKur(PLANLAMA, [...SATIRLAR, kayit({ noktaId: 3, yer: { noktaId: 3, ad: FIRMA.ad, adres: null } })]);
      await ac();
      const form = await formuAc();
      await firmaSec(form); yaz(form, /^Ne \*/, 'ORN lama');
      fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve araç seç' }));
      expect(await screen.findByRole('dialog', { name: /işini araca ver$/ })).toBeTruthy();
      expect(yazmalar(istekler)[0]!.govde).toMatchObject({ firmaId: 9, yerMetni: null });
    });

    it('adres yazınca yer işaretleme adımı yalnız nokta tanımlayabilene çıkar; plan yetkisi yoksa araç seçtirilmez', async () => {
      const dugmeler = async (k: Kullanici) => {
        sunucuKur(k);
        await ac();
        const form = await formuAc(), firmali = screen.getAllByRole('button', { name: /^Kaydet(?!,)/ }).map((x) => x.textContent!.replace(/ \(\d+ eksik\)$/, ''));
        fireEvent.click(form.getByRole('button', { name: 'Kayıtlı değil, adres yazacağım' }));
        const adresli = screen.getAllByRole('button', { name: /^Kaydet(?!,)/ }).map((x) => x.textContent!.replace(/ \(\d+ eksik\)$/, ''));
        cleanup();
        return [...firmali, ...adresli];
      };
      expect(await dugmeler(TAM)).toEqual(['Kaydet ve araç seç', 'Kaydet ve yerini işaretle']);
      expect(await dugmeler(PLANLAMA)).toEqual(['Kaydet ve araç seç', 'Kaydet']);
      expect(await dugmeler(SEVKIYATCI)).toEqual(['Kaydet', 'Kaydet']);
    });

    it('yeri kayıtlı olmayan firma aramada belli olur; kayıttan sonra boş araç penceresi değil nedeni çıkar', async () => {
      sunucuKur(PLANLAMA, [...SATIRLAR, kayit({ noktaId: null, yer: null })]);
      firmaCevabi({ noktaId: null });
      await ac();
      const form = await formuAc();
      fireEvent.change(form.getByRole('searchbox', { name: /^Nereden: firma/ }), { target: { value: 'örnek' } });
      expect((await form.findByRole('button', { name: /Örnek Firma B/ })).textContent).toContain('yeri kayıtlı değil');
      fireEvent.click(form.getByRole('button', { name: /Örnek Firma B/ })); yaz(form, /^Ne \*/, 'ORN lama');
      expect(screen.queryByRole('button', { name: 'Kaydet ve araç seç' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
      expect(await screen.findByText('Firmanın haritada yeri kayıtlı değil; nokta tanımlayabilen kişi yerini girince araca verilir.')).toBeTruthy();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('aramadan sonra pasif olan firma reddedilince neden firma alanında yazar, yazılanlar kalır; firma değişince ileti kalkar', async () => {
      sunucuKur(PLANLAMA);
      const asil = globalThis.fetch;
      vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => (adres.endsWith('/tum-isler/elle') ? json(400, { kod: 'DOGRULAMA', mesaj: 'Firma artık pasif; başka firma seçin.', alan: 'firmaId' }) : asil(adres, ayar))));
      await ac();
      const form = await formuAc();
      await firmaSec(form); yaz(form, /^Ne \*/, 'ORN lama'); yaz(form, /^Not/, 'ORN not');
      fireEvent.submit(screen.getByRole('dialog', { name: 'Yeni iş' }).querySelector('form')!);
      expect((await form.findByRole('alert')).textContent).toBe('Firma artık pasif; başka firma seçin.');
      const alan = form.getByLabelText(/^Nereden: firma/) as HTMLInputElement;
      expect([alan.value, alan.getAttribute('aria-invalid')]).toEqual([FIRMA.ad, 'true']);
      expect([(form.getByLabelText(/^Ne \*/) as HTMLInputElement).value, (form.getByLabelText(/^Not/) as HTMLTextAreaElement).value]).toEqual(['ORN lama', 'ORN not']);
      fireEvent.click(form.getByRole('button', { name: 'Firmayı değiştir' }));
      expect(form.queryByRole('alert')).toBeNull();
      expect((form.getByLabelText(/^Ne \*/) as HTMLInputElement).value).toBe('ORN lama');
      await firmaSec(form);
      expect(form.queryByRole('alert'), 'eski neden yeni seçilen firmaya yazılmaz').toBeNull();
    });
  });

  it('5681: sevk formu düğmesi giden ve adedi belli satırdadır; gelen, malsız, sevke gönderilmemiş ve adetsiz satırda yoktur', async () => {
    const ac_ = vi.spyOn(window, 'open').mockReturnValue(null);
    const cikan = { zaman: `${BUGUN}T08:00:00+03:00`, kisiAd: 'Deneme Depocu', kabulAdet: null };
    sunucuKur(OKUYUCU, [HAZIR, ARACTA, DONUS, CIKACAK,
      satir({ ...ARACTA, anahtar: 'kalem:71', kalemId: 71, emirNo: 'DENEME-UE-71', kaynak: 'elle', elleTuru: 'evrak' }),
      satir({ ...ARACTA, anahtar: 'kalem:72', kalemId: 72, emirNo: 'DENEME-UE-72', adet: null }),
      satir({ ...ARACTA, anahtar: 'kalem:73', kalemId: 73, emirNo: 'DENEME-UE-73', adet: null, depo: cikan })]);
    await ac();
    const dugme = (no: string) => within(sat(no)).queryByRole('button', { name: /: sevk formu PDF$/ });
    expect(['11', '13', '14', '15', '71', '72', '73'].filter((n) => dugme(`DENEME-UE-${n}`) !== null)).toEqual(['13', '15', '73']);
    expect([dugme('DENEME-UE-15')!.title, dugme('DENEME-UE-73')!.title]).toEqual(['Sevk formu PDF; depo çıkışına kadar taslak basılır', 'Sevk formu PDF']);
    fireEvent.click(dugme('DENEME-UE-15')!);
    expect(ac_.mock.calls).toEqual([['/api/sevkiyat/sevk-formu?kalemler=42', '_blank', 'noopener']]);
    ac_.mockRestore();
  });

  it('5681: seçilen işlerin formu tek istekte açılır, formu olmayan atlanır ve söylenir; depocu da seçebilir', async () => {
    const ac_ = vi.spyOn(window, 'open').mockReturnValue(null);
    sunucuKur(DEPOCU);
    await ac();
    const bas = () => { fireEvent.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Sevk formu' })); };
    fireEvent.click(within(sat('DENEME-UE-14')).getByRole('checkbox'));
    expect(within(screen.getByRole('toolbar')).queryByRole('button', { name: 'Sevke gönder' })).toBeNull();
    bas();
    expect(ac_).not.toHaveBeenCalled();
    for (const no of ['DENEME-UE-13', 'DENEME-UE-15']) fireEvent.click(within(sat(no)).getByRole('checkbox'));
    bas();
    expect(ac_).toHaveBeenCalledTimes(1);
    expect(new URL(String(ac_.mock.calls[0]![0]), 'http://x').searchParams.get('kalemler')!.split(',').sort()).toEqual(['41', '42']);
    expect((await screen.findAllByText(/^1 iş atlandı:/)).length).toBeGreaterThan(0);
    ac_.mockRestore();
  });

  it('"Yeni iş" çizgilidir; sayfanın birincili işin satırındaki sıradaki adımdır (2155-9 a)', async () => {
    sunucuKur(SEVKIYATCI, [HAZIR]);
    await ac();
    expect(within(sat('DENEME-UE-11')).getByRole('button', { name: 'Sevke gönder' }).className).toContain('tc-dugme-birincil');
    expect(screen.getByRole('button', { name: 'Yeni iş' }).className).not.toContain('tc-dugme-birincil');
    expect(document.querySelectorAll('.tc-dugme-birincil')).toHaveLength(1);
  });

  it('?elle=1 formu yalnız iş yazana açar (1239)', async () => {
    sunucuKur(SEVKIYATCI);
    await ac('/sevkiyat/tum-isler?elle=1');
    expect(await screen.findByRole('dialog', { name: 'Yeni iş' })).toBeTruthy();
    cleanup();
    sunucuKur(OKUYUCU);
    await ac('/sevkiyat/tum-isler?elle=1');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
