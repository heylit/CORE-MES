import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { FirmaAramaCevabi, SerbestBirakCevabi, TumIsSatiri, TumIslerCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { bugun } from './bicim.ts';
import { GIDIS_CIKMADI } from './tum-isler.ts';
import { TumIsler } from './TumIsler.tsx';
import { fazlaSevkSorusu } from './test-verisi.ts';

const BUGUN = bugun();
const SEVKIYATCI: Kullanici = { id: 3, ad: 'Deneme Sevkiyatçı', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku', 'sevkiyat.is-yaz', 'sevkiyat.onayla'] };
const PLANCI: Kullanici = { id: 5, ad: 'Deneme Planlayıcı', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku', 'uretim-emirleri.fason'] };
const DEPOCU: Kullanici = { id: 6, ad: 'Deneme Depocu', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku', 'stok.cikis', 'stok.giris'] };
const OKUYUCU: Kullanici = { id: 4, ad: 'Deneme Okuyucu', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku'] };

const satir = (s: Partial<TumIsSatiri> & Pick<TumIsSatiri, 'anahtar' | 'kaynak' | 'yon' | 'asama'>): TumIsSatiri => ({
  kalemId: null, hazirTarihi: null, istenenTarih: null, uretimEmriId: null, emirNo: null, isEmriId: null, opNo: null, adim: null, ilerleme: null,
  siparisNo: null, malzemeNo: 5, malzemeAd: 'Deneme mamul', adet: '10.0000', birim: null, firmaId: 9, firmaAd: 'Örnek Firma B', noktaId: 3, tasima: null, elleTuru: null,
  aciklama: null, is: null, depo: null, erken: null, sonYazan: null, bagliAnahtar: null, ...s,
});
const is = (id: number, tetiklendi: string | null = null) => ({ id, tarih: BUGUN, durum: 'planlandi' as const, tetiklendi });
const SATIRLAR = {
  satirlar: [
    satir({ anahtar: 'urun:11', kaynak: 'urun', yon: 'gidis', asama: 'hazir', uretimEmriId: 11, emirNo: 'DENEME-UE-11', istenenTarih: BUGUN }),
    satir({ anahtar: 'fason:70', kaynak: 'fason', yon: 'gidis', asama: 'hazir-degil', uretimEmriId: 12, emirNo: 'DENEME-UE-12', isEmriId: 70, opNo: 40,
      hazirTarihi: BUGUN, ilerleme: 'OP 30 bitti' }),
    satir({ anahtar: 'kalem:41', kalemId: 41, kaynak: 'urun', yon: 'gidis', asama: 'planlandi', emirNo: 'DENEME-UE-13', tasima: 'biz', is: is(6) }),
    satir({ anahtar: 'kalem:43', kalemId: 43, kaynak: 'fason-donus', yon: 'gelis', asama: 'planlandi', emirNo: 'DENEME-UE-14', tasima: 'biz', is: is(7),
      ilerleme: GIDIS_CIKMADI }),
    satir({ anahtar: 'kalem:42', kalemId: 42, kaynak: 'fason', yon: 'gidis', asama: 'depoda', emirNo: 'DENEME-UE-15', tasima: 'biz', is: is(8, `${BUGUN}T09:00:00+03:00`) }),
  ],
} satisfies TumIslerCevabi;

const FIRMA = { id: 9, ad: 'Örnek Firma B', kod: 'DENEME-F9', tur: 'musteri', fason: false, adres: null, ilce: null, il: null, noktaId: 3 } satisfies FirmaAramaCevabi['firmalar'][number];

interface Istek { yontem: string; yol: string; govde: unknown }
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(kullanici: Kullanici, satirlar: TumIslerCevabi = SATIRLAR, birakis: SerbestBirakCevabi = { kalemIdleri: [50] }, fazla = false) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const istek = { yontem: ayar?.method ?? 'GET', yol: adres.replace('/api', ''), govde: ayar?.body ? JSON.parse(String(ayar.body)) : undefined };
    istekler.push(istek);
    if (istek.yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (istek.yol.startsWith('/sevkiyat/tum-isler?')) return json(200, satirlar);
    if (istek.yol.startsWith('/sevkiyat/firmalar?')) return json(200, { firmalar: [FIRMA] } satisfies FirmaAramaCevabi);
    if (istek.yol === '/sevkiyat/tum-isler/elle') return json(200, { kalemIdleri: [60, 61] });
    if (istek.yol === '/sevkiyat/tum-isler/serbest-birak') return json(200, birakis);
    if (istek.yol === '/sevkiyat/isler/6/tetikle') return json(200, SATIRLAR);
    if (istek.yol === '/sevkiyat/bekleyenler/51/ise-cevir') {
      return fazla && !(istek.govde as { fazlaOnayi?: unknown }).fazlaOnayi ? json(409, fazlaSevkSorusu({})) : json(200, { is: { id: 99 } });
    }
    if (istek.yol === '/stok/depo-sevk/42/cikis') return fazla && !(istek.govde as { fazlaOnayi?: unknown }).fazlaOnayi ? json(409, fazlaSevkSorusu({})) : json(200, { kalemId: 42, hareketIdler: [9], uyarilar: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return istekler;
}
function ac(adres = '/sevkiyat/tum-isler') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><TumIsler /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
const yazmalar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST');
const satirOf = (tablo: HTMLElement, metin: string) => within(tablo).getByText(metin).closest('tr')!;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Tüm işler', () => {
  it('sevkiyat hazır kalemi serbest bırakır; hazır olmayanı gerekçeyle erken çıkarır', async () => {
    const istekler = sunucuKur(SEVKIYATCI);
    ac();
    const tablo = await screen.findByRole('table', { name: 'Karar bekleyen kalemler' });
    fireEvent.click(within(satirOf(tablo, 'DENEME-UE-11')).getByRole('button', { name: 'Sevke gönder' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/sevkiyat/tum-isler/serbest-birak', govde: { anahtarlar: ['urun:11'], tasima: 'biz', erkenGerekce: null } });

    fireEvent.click(within(satirOf(tablo, 'DENEME-UE-12')).getByRole('button', { name: 'Diğer seçenekler' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'kısa' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Şimdi sevke çıkar' }));
    expect(await within(pencere).findByText('Gerekçe en az 10 karakter olmalı.')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(1);
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'Son kontrol bitti, emir kapatılmadı' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Şimdi sevke çıkar' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(2));
    expect(yazmalar(istekler)[1]!.govde).toEqual({ anahtarlar: ['fason:70'], tasima: 'biz', erkenGerekce: 'Son kontrol bitti, emir kapatılmadı' });
  });

  it('4389: serbest bırakma cevabındaki uyarı (üst kayıt yerine partileri bırakıldı) bildirimde görünür', async () => {
    const uyari = 'DENEME-UE-11 partilere dağıtılmış; yerine partileri bırakıldı.';
    sunucuKur(SEVKIYATCI, SATIRLAR, { kalemIdleri: [50, 51], uyarilar: [uyari] });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Karar bekleyen kalemler' });
    fireEvent.click(within(satirOf(tablo, 'DENEME-UE-11')).getByRole('button', { name: 'Sevke gönder' }));
    expect(await screen.findByText(uyari)).toBeTruthy();
  });

  it('3429-3 F4: emirsiz satış kalemi sipariş no ve karşılama yoluyla görünür, sevkiyat serbest bırakır', async () => {
    const istekler = sunucuKur(SEVKIYATCI, { satirlar: [
      satir({ anahtar: 'siparis:21', kaynak: 'siparis', yon: 'gidis', asama: 'hazir', siparisNo: 'ORN-SS-1', istenenTarih: BUGUN, adet: '5', birim: 'kg', ilerleme: 'Stoktan karşılanır' }),
    ] });
    ac();
    const tablo = await screen.findByRole('table', { name: 'Karar bekleyen kalemler' });
    const sat = satirOf(tablo, 'Satış siparişi ORN-SS-1');
    expect(within(sat).getByText('Sevkiyata hazır')).toBeTruthy();
    // 3925: miktar kalemin birimiyle yazılır (adet sanılmaz).
    expect(within(sat).getByText('5 kg')).toBeTruthy();
    fireEvent.click(within(sat).getByRole('button', { name: 'Sevke gönder' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/sevkiyat/tum-isler/serbest-birak', govde: { anahtarlar: ['siparis:21'], tasima: 'biz' } });
  });

  it('hazır olmayan kalem serbest bırakılamaz (3361): düğme nedeniyle kapalı, toplu seçim yalnız hazırı bırakır, rozet "Sevkiyata hazır"', async () => {
    const istekler = sunucuKur(SEVKIYATCI);
    ac();
    const tablo = await screen.findByRole('table', { name: 'Karar bekleyen kalemler' });
    expect(within(satirOf(tablo, 'DENEME-UE-11')).getByText('Sevkiyata hazır')).toBeTruthy();
    const kapali = within(satirOf(tablo, 'DENEME-UE-12')).getByRole('button', { name: 'Sevke gönder' }) as HTMLButtonElement;
    expect(kapali.disabled).toBe(true);
    expect(kapali.title).toBe('Önceki adım bitince açılır (OP 30 bitti)');
    fireEvent.click(within(satirOf(tablo, 'DENEME-UE-12')).getByRole('button', { name: 'Diğer seçenekler' }));
    const pencere = await screen.findByRole('dialog');
    expect((within(pencere).getByRole('button', { name: /Firma (alır|getirir)/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));

    fireEvent.click(within(tablo).getByRole('checkbox', { name: 'Hepsini seç' }));
    const toplu = screen.getByRole('region', { name: 'Toplu karar' });
    fireEvent.click(within(toplu).getByRole('button', { name: 'Sevke gönder (1)' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]!.govde).toMatchObject({ anahtarlar: ['urun:11'], tasima: 'biz' });
  });

  it('3361: toplu "Firma taşır" yalnız hazırı gönderir; yalnız hazır olmayan seçiliyken iki düğme de pasif; ayrıntıdaki düğme pasif', async () => {
    const istekler = sunucuKur(SEVKIYATCI);
    ac();
    const tablo = await screen.findByRole('table', { name: 'Karar bekleyen kalemler' });
    fireEvent.click(within(tablo).getByRole('checkbox', { name: 'Hepsini seç' }));
    fireEvent.click(within(screen.getByRole('region', { name: 'Toplu karar' })).getByRole('button', { name: 'Firma taşır (1)' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]!.govde).toMatchObject({ anahtarlar: ['urun:11'], tasima: 'firma' });

    const tablo2 = await screen.findByRole('table', { name: 'Karar bekleyen kalemler' });
    const kutu = within(satirOf(tablo2, 'DENEME-UE-11')).queryByRole('checkbox');
    if (kutu && (kutu as HTMLInputElement).checked) fireEvent.click(kutu);
    const hazirDegilKutu = within(satirOf(tablo2, 'DENEME-UE-12')).getByRole('checkbox');
    if (!(hazirDegilKutu as HTMLInputElement).checked) fireEvent.click(hazirDegilKutu);
    const toplu = screen.getByRole('region', { name: 'Toplu karar' });
    expect((within(toplu).getByRole('button', { name: 'Sevke gönder (0)' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(toplu).getByRole('button', { name: 'Firma taşır (0)' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(within(satirOf(tablo2, 'DENEME-UE-12')).getByText('DENEME-UE-12'));
    const yan = await screen.findByRole('dialog');
    const birak = within(yan).getByRole('button', { name: 'Sevke gönder' }) as HTMLButtonElement;
    expect([birak.disabled, birak.title]).toEqual([true, 'Önceki adım bitince açılır (OP 30 bitti)']);
    expect(yazmalar(istekler)).toHaveLength(1);
  });

  it('genel aramadan gelen emir no: görünüm, arama kutusu ve bütün tarihler ayarlı açılır (932 a)', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/sevkiyat/tum-isler?ara=DENEME-UE-13&gorunum=sevkiyat');
    const tablo = await screen.findByRole('table', { name: 'Sevkiyattaki işler' });
    expect(within(tablo).getByText('DENEME-UE-13')).toBeTruthy();
    expect(within(tablo).queryByText('DENEME-UE-14')).toBeNull();
    expect((screen.getByPlaceholderText('Sipariş, emir, OP, malzeme, firma') as HTMLInputElement).value).toBe('DENEME-UE-13');
    expect(istekler.filter((i) => i.yol.startsWith('/sevkiyat/tum-isler?')).every((i) => i.yol.includes('baslangic=2000-01-01'))).toBe(true);
  });

  it('sahibi modül kendi kalemini bırakır; erken çıkış sevkiyat.onayla olmadan kilitlidir', async () => {
    sunucuKur(PLANCI);
    ac();
    const tablo = await screen.findByRole('table', { name: 'Karar bekleyen kalemler' });
    expect(within(satirOf(tablo, 'DENEME-UE-11')).queryByRole('button', { name: 'Sevke gönder' })).toBeNull();
    fireEvent.click(within(satirOf(tablo, 'DENEME-UE-12')).getByRole('button', { name: 'Diğer seçenekler' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText(/yalnız sevkiyat sorumlusu ya da yönetici yapar/)).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: 'Şimdi sevke çıkar' })).toBeNull();
  });

  it('sevk tetiği plan onayındadır: sevkiyattaki iş "Gününde aç" ile gününe gider, tetik yazması yoktur', async () => {
    const istekler = sunucuKur(SEVKIYATCI);
    ac();
    await screen.findByRole('table', { name: 'Karar bekleyen kalemler' });
    fireEvent.click(screen.getByRole('tab', { name: /Sevkiyattaki/ }));
    const tablo = await screen.findByRole('table', { name: 'Sevkiyattaki işler' });
    expect(within(tablo).queryAllByRole('button', { name: /^Sevk et$|^Al$/ })).toHaveLength(0);
    fireEvent.click(within(satirOf(tablo, 'DENEME-UE-13')).getByRole('button', { name: 'Gününde aç' }));
    expect(yazmalar(istekler)).toHaveLength(0);
  });

  it('Test T9: "Gününde aç" işin gününe gider', async () => {
    sunucuKur(SEVKIYATCI);
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const Adres = () => <output data-testid="adres">{useLocation().pathname + useLocation().search}</output>;
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={['/sevkiyat/tum-isler']}><TumIsler /><Adres /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('tab', { name: /Sevkiyattaki/ }));
    const tablo = await screen.findByRole('table', { name: 'Sevkiyattaki işler' });
    fireEvent.click(within(satirOf(tablo, 'DENEME-UE-13')).getByRole('button', { name: 'Gününde aç' }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe(`/sevkiyat?tarih=${BUGUN}`));
  });

  it('depocu düşen gidişin son çıkışını yapar; okuyucu düğme görmez', async () => {
    const istekler = sunucuKur(DEPOCU);
    ac();
    await screen.findByRole('table', { name: 'Karar bekleyen kalemler' });
    expect(screen.queryByRole('button', { name: 'Sevke gönder' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Sevkiyattaki/ }));
    const tablo = await screen.findByRole('table', { name: 'Sevkiyattaki işler' });
    expect(within(tablo).queryByRole('button', { name: 'Sevk et' })).toBeNull();
    fireEvent.click(within(satirOf(tablo, 'DENEME-UE-15')).getByRole('button', { name: 'Çıkışı yap' }));
    await waitFor(() => expect(yazmalar(istekler).map((i) => i.yol)).toEqual(['/stok/depo-sevk/42/cikis']));
    cleanup();

    sunucuKur(OKUYUCU);
    ac();
    await screen.findByRole('table', { name: 'Karar bekleyen kalemler' });
    expect(screen.queryAllByRole('button', { name: /Sevke gönder|Diğer seçenekler/ })).toHaveLength(0);
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Sevkiyattaki/ }));
    const okunan = await screen.findByRole('table', { name: 'Sevkiyattaki işler' });
    expect(within(okunan).queryAllByRole('button', { name: /Sevk et|^Al$|Çıkışı yap|Kabul et/ })).toHaveLength(0);
  });

  it('EM-6 (kart 1842): Etiket Merkezi\'ni gören giden ürün kaleminin koli etiketini oradan açar; fason ve görmeyen düğme görmez', async () => {
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.etiket-merkezi'] });
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const Adres = () => <output data-testid="adres">{useLocation().pathname + useLocation().search}</output>;
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={['/sevkiyat/tum-isler']}><TumIsler /><Adres /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('tab', { name: /Sevkiyattaki/ }));
    const tablo = await screen.findByRole('table', { name: 'Sevkiyattaki işler' });
    expect(within(satirOf(tablo, 'DENEME-UE-15')).queryByRole('button', { name: 'Koli etiketi' })).toBeNull();
    fireEvent.click(within(satirOf(tablo, 'DENEME-UE-13')).getByRole('button', { name: 'Koli etiketi' }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/etiket-merkezi?tur=sevk-koli&id=41'));
    cleanup();
    sunucuKur(OKUYUCU);
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Sevkiyattaki/ }));
    const okunan = await screen.findByRole('table', { name: 'Sevkiyattaki işler' });
    expect(within(okunan).queryAllByRole('button', { name: 'Koli etiketi' })).toHaveLength(0);
  });

  it('sevkiyat elle işi başlıktan açar; dönüşlü gidiş dönüş gününü taşır; okuyucu düğmeyi görmez', async () => {
    const istekler = sunucuKur(SEVKIYATCI);
    ac();
    await screen.findByRole('table', { name: 'Karar bekleyen kalemler' });
    fireEvent.click(screen.getByRole('button', { name: 'Elle iş' }));
    const form = await screen.findByRole('form', { name: 'Elle iş' });
    fireEvent.change(within(form).getByLabelText(/^Tür/), { target: { value: 'kalibrasyon' } });
    fireEvent.change(within(form).getByRole('searchbox', { name: /^Firma/ }), { target: { value: 'örnek' } });
    fireEvent.click(await within(form).findByRole('button', { name: /Örnek Firma B/ }));
    fireEvent.change(within(form).getByLabelText(/^Açıklama/), { target: { value: 'Kalibrasyona giden mastar' } });
    fireEvent.change(within(form).getByLabelText(/^Adet/), { target: { value: '2' } });
    fireEvent.click(within(form).getByLabelText('Dönüşlü (geri gelecek)'));
    fireEvent.change(within(form).getByLabelText(/^Dönüş günü/), { target: { value: '2099-01-10' } });
    fireEvent.submit(form);
    await waitFor(() => expect(yazmalar(istekler).map((i) => i.yol)).toEqual(['/sevkiyat/tum-isler/elle']));
    expect(yazmalar(istekler)[0]!.govde).toEqual({
      tur: 'kalibrasyon', yon: 'gidis', firmaId: 9, malzemeNo: null, adet: '2', istenenTarih: BUGUN, aciklama: 'Kalibrasyona giden mastar', tasima: 'biz', donusTarihi: '2099-01-10',
    });
    expect(await screen.findByText('Elle iş ve dönüşü açıldı.')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Sevkiyattaki/ }).getAttribute('aria-selected')).toBe('true');
    cleanup();

    sunucuKur(PLANCI);
    ac();
    await screen.findByRole('table', { name: 'Karar bekleyen kalemler' });
    expect(screen.queryByRole('button', { name: 'Elle iş' })).toBeNull();
  });
});

describe('Tüm işler adresten açılan form (1239)', () => {
  it('izinli: ?elle=1 iş yazana elle iş penceresini açar', async () => {
    sunucuKur(SEVKIYATCI);
    ac('/sevkiyat/tum-isler?elle=1');
    expect(await screen.findByRole('dialog', { name: 'Elle iş' })).toBeTruthy();
  });

  it('reddedilen: yalnız okuyana pencere açılmaz', async () => {
    sunucuKur(OKUYUCU);
    ac('/sevkiyat/tum-isler?elle=1');
    await screen.findByRole('table', { name: 'Karar bekleyen kalemler' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Sevk talepleri: güne alma ve gönderen (4085 a)', () => {
  const HAVUZ = {
    satirlar: [
      satir({ anahtar: 'kalem:51', kalemId: 51, kaynak: 'urun', yon: 'gidis', asama: 'havuzda', emirNo: 'DENEME-UE-51', tasima: 'biz',
        sonYazan: { zaman: `${BUGUN}T08:00:00+03:00`, kisiAd: 'Deneme Planlayıcı', yer: 'tum-isler' } }),
      satir({ anahtar: 'kalem:52', kalemId: 52, kaynak: 'alim', yon: 'gelis', asama: 'havuzda', siparisNo: 'DENEME-SA-52', tasima: 'biz', noktaId: null }),
    ],
  } satisfies TumIslerCevabi;

  it('havuzdaki talep "Bugüne al" ile bugünün planına iş olarak girer; noktasız talep plana gönderilir; gönderen görünür', async () => {
    const istekler = sunucuKur(SEVKIYATCI, HAVUZ);
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Sevkiyattaki/ }));
    const tablo = await screen.findByRole('table', { name: 'Sevkiyattaki işler' });
    const sat = satirOf(tablo, 'DENEME-UE-51');
    expect(within(sat).getByText('Gönderen: Deneme Planlayıcı')).toBeTruthy();
    expect(within(satirOf(tablo, 'DENEME-SA-52')).queryByRole('button', { name: 'Bugüne al' })).toBeNull();
    expect(within(satirOf(tablo, 'DENEME-SA-52')).getByRole('button', { name: 'İşe çevir' })).toBeTruthy();
    fireEvent.click(within(sat).getByRole('button', { name: 'Bugüne al' }));
    await waitFor(() => expect(yazmalar(istekler).map((i) => i.yol)).toEqual(['/sevkiyat/bekleyenler/51/ise-cevir']));
    expect(yazmalar(istekler)[0]!.govde).toMatchObject({ tarih: BUGUN, tur: 'teslimat', birakisNoktasiId: 3, alisNoktasiId: null, paletSayisi: null, agirlikKilogram: null });
  });

  it('4819: "Bugüne al" siparişi aşarsa önce sorulur; vazgeçilince iş alınmaz ve hata yazmaz, onaylanınca görülen fazlayla alınır', async () => {
    const istekler = sunucuKur(SEVKIYATCI, HAVUZ, undefined, true);
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Sevkiyattaki/ }));
    const al = async () => fireEvent.click(within(satirOf(await screen.findByRole('table', { name: 'Sevkiyattaki işler' }), 'DENEME-UE-51')).getByRole('button', { name: 'Bugüne al' }));
    await al();
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(yazmalar(istekler)).toHaveLength(1);
    expect(document.body.textContent).not.toMatch(/sevk planına alındı|onay ister|Güne alınamadı/);
    await al();
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Yine de sevk et' }));
    expect(await screen.findByText(/bugünün sevk planına alındı/)).toBeTruthy();
    expect(yazmalar(istekler).map((i) => (i.govde as { fazlaOnayi?: unknown }).fazlaOnayi)).toEqual([undefined, undefined, [{ satirId: 31, takvimId: null, fazla: 3 }]]);
  });

  it('4819: "Çıkışı yap" siparişi aşarsa önce sorulur; vazgeçilince ileti yok, onaylanınca çıkış yapılır', async () => {
    const istekler = sunucuKur(DEPOCU, SATIRLAR, undefined, true);
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Sevkiyattaki/ }));
    const cikis = within(satirOf(await screen.findByRole('table', { name: 'Sevkiyattaki işler' }), 'DENEME-UE-15')).getByRole('button', { name: 'Çıkışı yap' });
    fireEvent.click(cikis);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(cikis.hasAttribute('disabled')).toBe(false));
    expect(screen.queryByText(/Son çıkış|onay ister/)).toBeNull();
    fireEvent.click(cikis);
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Siparişten fazla sevk' })).getByRole('button', { name: 'Yine de sevk et' }));
    expect(await screen.findByText(/^Son çıkış/)).toBeTruthy();
    expect(yazmalar(istekler).map((i) => i.govde)).toEqual([{}, {}, { fazlaOnayi: [{ satirId: 31, takvimId: null, fazla: 3 }] }]);
  });

  it('4819: onaylanan fazla ayrıntının İz bölümünde adet, onaylayan ve zamanla görünür', async () => {
    sunucuKur(SEVKIYATCI, { satirlar: [{ ...HAVUZ.satirlar[0]!, fazlaOnaylari: [{ fazla: '3.0000', siparisAdedi: '10.0000', kisiAd: 'Deneme Onaylayan', zaman: '2026-12-23T07:05:00Z' }] }] });
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Sevkiyattaki/ }));
    fireEvent.click(within(await screen.findByRole('table', { name: 'Sevkiyattaki işler' })).getByText('DENEME-UE-51'));
    const p = await screen.findByRole('dialog');
    const deger = within(p).getByText('Fazla sevk onayı').nextElementSibling;
    expect(deger?.textContent).toBe('3 adet · Deneme Onaylayan · 23.12.2026 10:05sipariş 10');
  });

  it('4827: siparişten fazla sevke alınan kalem satırda, ayrıntıda ve "Fazla" kutusunda görünür; onayın notu yazılır; fazla yoksa kutu yok', async () => {
    const fazla = { istenen: '10', gerceklesen: '13', birim: 'adet', fazla: '3', bildirilen: 0, durum: 'acik' as const, kabul: null };
    const [ilk] = HAVUZ.satirlar;
    const kabulEdilen = { ...ilk!, anahtar: 'kalem:77', kalemId: 77, emirNo: 'DENEME-UE-77', satisSatirId: 32, fazla: { ...fazla, durum: 'kabul' as const },
      fazlaOnaylari: [{ fazla: '3.0000', siparisAdedi: '10.0000', kisiAd: 'Deneme Onaylayan', zaman: '2026-12-23T07:05:00Z', aciklama: 'ORN yedek' }] };
    sunucuKur(SEVKIYATCI, { satirlar: [{ ...ilk!, satisSatirId: 31, fazla }, kabulEdilen, { ...ilk!, anahtar: 'kalem:78', kalemId: 78, emirNo: 'DENEME-UE-78' }] });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /^1 ?Fazla$/ }));
    const tablo = await screen.findByRole('table', { name: 'Sevkiyattaki işler' });
    expect(within(tablo).getByRole('button', { name: 'Deneme mamul: Fazla +3 adet. Ayrıntı' })).toBeTruthy();
    expect([within(tablo).queryByText('DENEME-UE-77'), within(tablo).queryByText('DENEME-UE-78')]).toEqual([null, null]);
    fireEvent.click(screen.getByRole('button', { name: /^1 ?Fazla$/ }));
    fireEvent.click(within(screen.getByRole('table', { name: 'Sevkiyattaki işler' })).getByText('DENEME-UE-77'));
    const p = await screen.findByRole('dialog');
    expect(within(p).getByText('Siparişte fazla').nextElementSibling?.textContent).toBe('Fazla +3 adet, kabul edildi');
    expect(within(p).getByText('Fazla sevk onayı').nextElementSibling?.textContent).toContain('sipariş 10, not: ORN yedek');
    cleanup();
    sunucuKur(SEVKIYATCI);
    ac();
    await screen.findByRole('table', { name: 'Karar bekleyen kalemler' });
    expect(screen.queryByRole('button', { name: /^\d+ ?Fazla$/ })).toBeNull();
  });

  it('4316 dil birliği: yön Gidecek/Gelecek, taşıma Bizim araç / Firma getirir; eski adlar (Alınacak, Sevk edilecek, Sevk yok, Giden, Gelen) yok', async () => {
    sunucuKur(OKUYUCU, { satirlar: [...SATIRLAR.satirlar,
      satir({ anahtar: 'kalem:44', kalemId: 44, kaynak: 'alim', yon: 'gelis', asama: 'planlandi', siparisNo: 'DENEME-SA-44', tasima: 'firma', is: is(9) }),
      satir({ anahtar: 'kalem:45', kalemId: 45, kaynak: 'alim', yon: 'gelis', asama: 'depoda', siparisNo: 'DENEME-SA-45', tasima: 'biz', is: is(10, `${BUGUN}T09:00:00+03:00`) })] });
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Sevkiyattaki/ }));
    const tablo = await screen.findByRole('table', { name: 'Sevkiyattaki işler' });
    expect(within(satirOf(tablo, 'DENEME-UE-13')).getByText('Bizim araç')).toBeTruthy();
    expect(within(satirOf(tablo, 'DENEME-SA-44')).getByText('Firma getirir')).toBeTruthy();
    expect(within(satirOf(tablo, 'DENEME-SA-44')).getByText('Satın alınan malzeme')).toBeTruthy();
    expect(within(satirOf(tablo, 'DENEME-UE-15')).getByText('Depo çıkışı bekliyor')).toBeTruthy();
    expect(within(satirOf(tablo, 'DENEME-SA-45')).getByText('Depo kabulü bekliyor')).toBeTruthy();
    const yonler = screen.getByRole('group', { name: 'Gidecek ya da gelecek' });
    expect(within(yonler).getByRole('button', { name: /Gidecek/ })).toBeTruthy();
    expect(within(yonler).getByRole('button', { name: /Gelecek/ })).toBeTruthy();
    for (const eski of [/Alınacak/, /Sevk edilecek/, /Sevk yok/, /\bGiden\b/, /\bGelen\b/, /Son çıkış bekliyor/, /Kabul bekliyor/]) expect(document.body.textContent).not.toMatch(eski);
  });

  it('iş yazamayan "Bugüne al" görmez', async () => {
    sunucuKur(OKUYUCU, HAVUZ);
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Sevkiyattaki/ }));
    const tablo = await screen.findByRole('table', { name: 'Sevkiyattaki işler' });
    expect(within(tablo).queryAllByRole('button', { name: 'Bugüne al' })).toHaveLength(0);
  });
});
