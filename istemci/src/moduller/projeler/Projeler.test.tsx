import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type {
  FirmaSecenekleriCevabi, Gorev, Proje, ProjeListesiCevabi, ProjeYonetimiCevabi, SiparisProjeleriCevabi, SiparisSecenekleriCevabi, StatuListesiCevabi,
} from '#paylasilan/sozlesme/projeler.ts';
import type { AdimliEmirOzeti, AdimliListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { acikFormSinavi, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ProjeAyrinti } from './ProjeAyrinti.tsx';
import { Projeler } from './Projeler.tsx';

const YAZAR: Kullanici = { id: 1, ad: 'Deneme Planlama', islemler: ['sayfa.projeler', 'projeler.yaz'] };
const OKUR: Kullanici = { id: 2, ad: 'Deneme Müdür', islemler: ['sayfa.projeler'] };

const proje = (ek: Partial<Proje> & Pick<Proje, 'id' | 'kod' | 'ad'>): Proje => ({
  durum: 'aktif', firmaId: null, firmaAd: null, firmaKodu: null, siparisId: null, baslangic: null, bitis: null, bitisBagli: false, aciklama: null,
  olusturma: '2026-10-12T09:00:00+03:00', guncelleme: null, surum: 1, statu: null, ilerleme: null, ...ek,
});
const P1 = proje({ id: 1, kod: 'PRJ.01', ad: 'Deneme projesi', firmaId: 7, firmaAd: 'Deneme Müşteri', baslangic: '2026-10-01', bitis: '2026-12-31', surum: 3 });
const P2 = proje({ id: 2, kod: 'PRJ.02', ad: 'İkinci proje' });
const LISTE = { satirlar: [P1, P2], toplam: 2, sayfa: 1, sayfaBoyu: 50 } satisfies ProjeListesiCevabi;
const MALIYETCI: Kullanici = { id: 4, ad: 'Deneme Yönetici', islemler: ['sayfa.projeler', 'projeler.yaz', 'finans.maliyet-oku'] };
const PLANLAMA: Kullanici = { id: 3, ad: 'Deneme Planlamacı', islemler: ['sayfa.projeler', 'sayfa.rota'] };
const emir = (id: number, emirNo: string, projeId: number | null | undefined): AdimliEmirOzeti => ({
  id, emirNo, urun: { id: 5, kod: 'MM-DNM-1', ad: 'Deneme mamul' }, adet: 10, oncelik: 2, baslangic: null, teslim: '2026-11-20',
  durum: 'planli', arsiv: false, kaynakRotaRevizyonId: null, adimSayisi: 3, tamamAdim: 1, siradaki: null, aciklama: null, surum: 1, acilma: '2026-10-12T09:00:00+03:00',
  ...(projeId === undefined ? {} : { projeId }),
});
const EMIRLER = { emirler: [emir(11, 'EMR-11', 1), emir(12, 'EMR-12', 2), emir(13, 'EMR-13', undefined)] } satisfies AdimliListeCevabi;
const FIRMALAR = { firmalar: [{ id: 8, ad: 'Başka Müşteri', kod: 'BM' }] } satisfies FirmaSecenekleriCevabi;
const SIPARISLER = { siparisler: [{ id: 21, no: 'SIP-2026-0021', firmaAd: 'Deneme Müşteri', termin: '2026-11-15' }] } satisfies SiparisSecenekleriCevabi;

const YONETIM = { statu: null, statuGecmisi: [], kilometreTaslari: [], gorevler: [], ilerleme: null, statuler: [], serbestStatu: true, gizliGorevVar: false } satisfies ProjeYonetimiCevabi;
const STATULER = { statuler: [], serbestStatu: true, ayarSurum: 1 } satisfies StatuListesiCevabi;

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Cagri { yontem: string; yol: string; govde: unknown; kimlik?: string | undefined }

function sunucuKur(kullanici: Kullanici, yazmaCevabi: () => Response = () => json(200, P2), liste: ProjeListesiCevabi = LISTE, emirler: AdimliListeCevabi = EMIRLER, ozel: (yol: string) => Response | undefined = () => undefined) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = ayar?.method ?? 'GET';
    cagrilar.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined, kimlik: (ayar?.headers as Record<string, string> | undefined)?.[ISTEK_KIMLIGI_BASLIGI] });
    const ozelCevap = ozel(yol);
    if (ozelCevap) return ozelCevap;
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol.startsWith('/projeler/firma-secenekleri')) return json(200, FIRMALAR);
    if (yontem === 'GET' && yol.startsWith('/projeler/siparis-secenekleri')) return json(200, SIPARISLER);
    if (yontem === 'GET' && yol === '/projeler/1') return json(200, P1);
    if (yontem === 'GET' && yol === '/projeler/1/yonetim') return json(200, YONETIM);
    if (yontem === 'GET' && yol === '/projeler/2') return json(200, P2);
    if (yontem === 'GET' && yol === '/projeler/2/yonetim') return json(200, YONETIM);
    if (yontem === 'GET' && yol === '/projeler/statuler') return json(200, STATULER);
    if (yontem === 'GET' && yol === '/adimli-emirler?projeId=1') return json(200, emirler);
    if (yontem === 'GET' && yol.startsWith('/projeler')) return json(200, liste);
    if (yontem === 'POST') return yazmaCevabi();
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}

function ac(adres = '/projeler') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={[adres]}>
      <QueryClientProvider client={istemci}>
        <BildirimSaglayici>
          <Routes>
            <Route path="/projeler" element={<Projeler />} />
            <Route path="/projeler/:id" element={<ProjeAyrinti />} />
          </Routes>
        </BildirimSaglayici>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

// Seçenek, düğmesinin içindeki koddan bulunur.
const kategoriSec = (pencere: HTMLElement, kod: string) => { fireEvent.click(within(pencere).getByRole('radio', { name: new RegExp(`${kod}$`) })); };
const aramaliSec = async (pencere: HTMLElement, etiket: string, secenek: RegExp) => {
  fireEvent.click(within(pencere).getByRole('button', { name: etiket }));
  fireEvent.click(await screen.findByRole('option', { name: secenek }));
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });


describe('Projeler', () => {
  it('listeyi gösterir; varsayılan süzgeç aktif projelerdir; okuyan ekleyemez, satırdan ayrıntıya gider ve düzenleyemez', async () => {
    const cagrilar = sunucuKur(OKUR);
    ac();
    await screen.findByText('PRJ.01');
    expect(screen.getByText('Deneme Müşteri')).toBeTruthy();
    expect(screen.getByText('01.10.2026')).toBeTruthy();
    expect(cagrilar.some((c) => c.yol.startsWith('/projeler?') && c.yol.includes('durum=aktif'))).toBe(true);
    expect(screen.queryByRole('button', { name: /Proje ekle/ })).toBeNull();
    fireEvent.click(screen.getByText('PRJ.01'));
    expect(await screen.findByRole('heading', { name: 'PRJ.01 · Deneme projesi' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Düzenle/ })).toBeNull();
  });

  it('5450: `?yeni=1` yeni proje formunu açık getirir, kapanınca yeniden açılmaz; yazamayana form açılmaz', async () => {
    sunucuKur(YAZAR);
    ac('/projeler?yeni=1');
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    cleanup();
    sunucuKur(OKUR);
    ac('/projeler?yeni=1');
    await screen.findByText('PRJ.01');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('4613 a: Kategori sütunu kodu, ipucu adı gösterir; Kategori seçimi ve Arşiv kutusu isteğe süzgeç olarak gider', async () => {
    const liste = { ...LISTE, satirlar: [{ ...P1, kategori: 'PRJ' as const }, { ...P2, kategori: 'ARG' as const }] } satisfies ProjeListesiCevabi;
    const cagrilar = sunucuKur(OKUR, undefined, liste);
    ac();
    await screen.findByText('PRJ.01');
    expect(screen.getByRole('columnheader', { name: 'Kategori' })).toBeTruthy();
    expect(screen.getByText('ARG').getAttribute('title')).toBe('Ar-Ge ve ürün geliştirme');
    fireEvent.change(screen.getByLabelText(/^Kategori/, { selector: 'select' }), { target: { value: 'URT' } });
    await waitFor(() => { expect(cagrilar.some((c) => c.yol.startsWith('/projeler?') && c.yol.includes('kategori=URT'))).toBe(true); });
    expect(cagrilar.some((c) => c.yol.includes('arsiv='))).toBe(false);
    fireEvent.click(screen.getByLabelText('Arşiv'));
    await waitFor(() => { expect(cagrilar.some((c) => c.yol.startsWith('/projeler?') && c.yol.includes('kategori=URT') && c.yol.includes('arsiv=1'))).toBe(true); });
  });

  it('5047: açan ve son düzenleyen tek sütunda görünür; izi gelmeyen projede çizgi', async () => {
    const iz = { acan: { ad: 'ORN Açan', zaman: '2026-10-12T09:00:00+03:00' }, duzenleyen: { ad: 'ORN Düzenleyen', zaman: '2026-10-13T10:00:00+03:00' } };
    sunucuKur(OKUR, undefined, { ...LISTE, satirlar: [{ ...P1, iz }, P2] } satisfies ProjeListesiCevabi);
    ac();
    await screen.findByText('PRJ.01');
    expect(screen.getByRole('columnheader', { name: 'Açan / düzenleyen' })).toBeTruthy();
    expect(screen.getByTitle('Açan: ORN Açan, 12.10.2026 09:00')).toBeTruthy();
    expect(screen.getByTitle('Düzenleyen: ORN Düzenleyen, 13.10.2026 10:00')).toBeTruthy();
    expect(screen.getAllByTitle(/^Açan:/)).toHaveLength(1);
    const basliklar = screen.getAllByRole('columnheader').map((b) => b.textContent);
    // Durum bilgisi yeni sütundan önce gelir; dar ekranda kaydırmaya önce arkasındakiler düşer.
    const yer = (ad: string): number => basliklar.findIndex((b) => b.startsWith(ad));
    expect(yer('Statü')).toBeGreaterThan(0);
    expect(yer('Statü')).toBeLessThan(yer('Durum'));
    expect(yer('Açan / düzenleyen')).toBe(yer('Durum') + 1);
    expect(yer('Kategori')).toBeGreaterThan(yer('Açan / düzenleyen'));
    // Sütun eklenince geniş ekranda satırlar karta dönmesin: tablo yana kayar.
    expect(screen.getByRole('table', { name: 'Projeler' }).closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    // Tablet ve telefonda kart kalır.
    cleanup();
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    ac();
    expect((await screen.findByRole('table', { name: 'Projeler' })).closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(false);
  });

  it('4612 a: Sonuç sütunu teklifin sonucunu ve numarasını gösterir; teklifsiz projede çizgi', async () => {
    const liste = { ...LISTE, satirlar: [{ ...P1, sonuc: { metin: 'Teklif reddedildi', teklifNo: 'TK-2026-0021' } }, { ...P2, sonuc: null }] } satisfies ProjeListesiCevabi;
    sunucuKur(OKUR, undefined, liste);
    ac();
    await screen.findByText('PRJ.01');
    expect(screen.getByRole('columnheader', { name: 'Sonuç' })).toBeTruthy();
    expect(screen.getByText('Teklif reddedildi · TK-2026-0021')).toBeTruthy();
  });

  it('4612 a: siparişsiz müşteri projesinde seçilen müşteri gövdeyle gider, sipariş boş gider', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /Proje ekle/ }));
    const pencere = await screen.findByRole('dialog');
    kategoriSec(pencere, 'PRJ');
    fireEvent.change(within(pencere).getByLabelText(/^Ad/), { target: { value: 'Müşteri işi' } });
    await aramaliSec(pencere, 'Müşteri', /Başka Müşteri/);
    fireEvent.click(within(pencere).getByRole('button', { name: /^Kaydet/ }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).toMatchObject({ kategori: 'PRJ', firmaId: 8, siparisId: null });
  });

  it('3768: Firma kodu sütunu yalnız görünen bir projede kod varken çizilir (bizim kodumuz, müşteri kodu değil)', async () => {
    sunucuKur(OKUR);
    ac();
    await screen.findByText('PRJ.01');
    expect(screen.queryByRole('columnheader', { name: 'Firma kodu' })).toBeNull();
    cleanup();
    sunucuKur(OKUR, undefined, { ...LISTE, satirlar: [{ ...P1, firmaKodu: 'ORN' }, P2] });
    ac();
    expect(await screen.findByRole('columnheader', { name: 'Firma kodu' })).toBeTruthy();
  });

  it('3588: bitişi geçen projede bitiş tarihinin altında ortak kademe rozeti çıkar; kademesiz projede çıkmaz', async () => {
    const liste = { satirlar: [{ ...P1, kademe: 3 }, P2], toplam: 2, sayfa: 1, sayfaBoyu: 50 } satisfies ProjeListesiCevabi;
    sunucuKur(OKUR, undefined, liste);
    ac();
    await screen.findByText('PRJ.01');
    expect(screen.getAllByText('K3 Gecikti')).toHaveLength(1);
    expect(screen.getByText('31.12.2026').parentElement?.textContent).toContain('K3 Gecikti');
  });

  it('boş listede başlangıç süzgeci (Aktif) dolu olsa da yazan ilk projeyi oradan açar; süzgeç temizlenince ileti değişir', async () => {
    const cagrilar = sunucuKur(YAZAR, undefined, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 });
    ac();
    const kutu = (await screen.findByText('Aktif proje yok')).closest('.tc-durum') as HTMLElement;
    expect(await within(kutu).findByRole('button', { name: /Proje ekle/ })).toBeTruthy();
    fireEvent.click(within(kutu).getByRole('button', { name: /Tüm projeleri göster/ }));
    const bos = (await screen.findByText('Henüz proje yok')).closest('.tc-durum') as HTMLElement;
    expect(within(bos).queryByRole('button', { name: /Süzgeci temizle/ })).toBeNull();
    expect(within(bos).getByRole('button', { name: /Proje ekle/ })).toBeTruthy();
    expect(cagrilar.at(-1)?.yol.includes('durum=aktif')).toBe(false);
  });

  it('yazan yeni proje açar (4612 a): kategori seçmeden kaydetmez; proje no kaydedince verilir; müşteri projesi sipariş ya da müşteri ister; kayıttan sonra ayrıntıya geçer', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /Proje ekle/ }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText('Proje no kaydedince verilir')).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/^Ad/), { target: { value: 'Yeni proje' } });
    expect(within(pencere).queryByRole('button', { name: 'Müşteri' })).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: /^Kaydet/ }));
    expect((await within(pencere).findByRole('alert')).textContent).toContain('Sipariş ya da kategori seçin.');
    kategoriSec(pencere, 'PRJ');
    fireEvent.click(within(pencere).getByRole('button', { name: /^Kaydet/ }));
    expect((await within(pencere).findByRole('alert')).textContent).toContain('müşteri ya da sipariş seçin');
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.click(await within(pencere).findByRole('button', { name: /^SIP-2026-0021/ }));
    fireEvent.click(within(pencere).getByRole('button', { name: /^Kaydet/ }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const yazma = cagrilar.find((c) => c.yontem === 'POST');
    expect(yazma?.yol).toBe('/projeler');
    // 3244 b: bitiş seçilen siparişin termininden dolar. Kod gövdede yok; sunucu verir.
    expect(yazma?.govde).toMatchObject({ kategori: 'PRJ', genel: false, ad: 'Yeni proje', siparisId: 21, firmaId: null, bitis: '2026-11-15' });
    expect(yazma?.govde).not.toHaveProperty('kod');
    expect(await screen.findByRole('heading', { name: 'PRJ.02 · İkinci proje' })).toBeTruthy();
  });

  it('4974: Kaydet\'e çift basış tek istek gönderir; kopan bağlantıdan sonraki Kaydet aynı kimlikle gider, yeni pencere yeni kimlik alır', async () => {
    let kopuk = true;
    const cagrilar = sunucuKur(YAZAR, () => { if (kopuk) throw new TypeError('ORN bağlantı koptu'); return json(200, P2); });
    const doldur = async () => {
      fireEvent.click(await screen.findByRole('button', { name: /Proje ekle/ }));
      const pencere = await screen.findByRole('dialog');
      kategoriSec(pencere, 'IDR');
      fireEvent.change(within(pencere).getByLabelText(/^Ad/), { target: { value: 'ORN çift basış' } });
      return pencere;
    };
    const kaydet = (pencere: HTMLElement) => within(pencere).getByRole('button', { name: /^Kaydet/ });
    const yazmalar = () => cagrilar.filter((c) => c.yontem === 'POST');
    ac();
    const pencere = await doldur();
    const form = pencere.querySelector('form')!;
    // Aynı olay turunda iki gönderim: düğme henüz kapanmamıştır.
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(await within(pencere).findByRole('alert')).toBeTruthy();
    expect(yazmalar()).toHaveLength(1);
    fireEvent.click(kaydet(pencere));
    await waitFor(() => expect(yazmalar()).toHaveLength(2));
    expect(yazmalar()[0]?.kimlik).toMatch(/^[0-9a-f-]{36}$/);
    expect(yazmalar()[1]?.kimlik).toBe(yazmalar()[0]?.kimlik);
    kopuk = false;
    await waitFor(() => expect((kaydet(pencere) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(kaydet(await doldur()));
    await waitFor(() => expect(yazmalar()).toHaveLength(3));
    expect(yazmalar()[2]?.kimlik).not.toBe(yazmalar()[0]?.kimlik);
  });

  describe('5502: siparişe basınca müşteri, ad ve bitiş dolar', () => {
    const IKI = { siparisler: [
      { id: 22, no: 'SP-ORN-0094', firmaAd: 'Örnek Makina Sanayi Ltd. Şti.', termin: null }, ...SIPARISLER.siparisler,
      { id: 23, no: 'SP-ORN-0095', firmaAd: null, termin: '2026-10-30' },
    ] } satisfies SiparisSecenekleriCevabi;
    const kur = async (kullanici = YAZAR) => {
      const cagrilar = sunucuKur(kullanici, undefined, undefined, undefined, (yol) => (yol.startsWith('/projeler/siparis-secenekleri') ? json(200, IKI) : undefined));
      ac('/projeler?yeni=1');
      const pencere = await screen.findByRole('dialog');
      await within(pencere).findByRole('button', { name: /^SIP-2026-0021/ });
      const deger = (ad: RegExp) => (within(pencere).getByLabelText(ad, { selector: 'input' }) as HTMLInputElement).value;
      const bas = (no: RegExp) => { fireEvent.click(within(pencere).getByRole('button', { name: no })); };
      return { cagrilar, pencere, deger, bas };
    };

    it('en yakın termin önde durur; tek basış ve Ctrl+Enter ile kaydedilir', async () => {
      const { cagrilar, pencere, deger, bas } = await kur();
      expect(within(within(pencere).getByRole('group', { name: 'Projesi açılmamış siparişler' })).getAllByRole('button').map((x) => x.querySelector('b')?.textContent)).toEqual(['SP-ORN-0095', 'SIP-2026-0021', 'SP-ORN-0094']);
      bas(/^SIP-2026-0021/);
      expect([deger(/^Ad/), deger(/^Bitiş/)]).toEqual(['Deneme Müşteri SIP-2026-0021', '2026-11-15']);
      expect(within(pencere).queryByRole('radiogroup')).toBeNull();
      fireEvent.keyDown(within(pencere).getByRole('button', { name: /^SIP-2026-0021/ }), { key: 'Enter', ctrlKey: true });
      await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
      expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).toMatchObject({ kategori: 'PRJ', genel: false, siparisId: 21, firmaId: null, ad: 'Deneme Müşteri SIP-2026-0021', bitis: '2026-11-15' });
    });

    it('sipariş değişince önerilen ad ve bitiş de değişir, sipariş kalkınca kalkar; unvanın kısası yazılır, bilinmeyen firma uydurulmaz', async () => {
      const { deger, bas } = await kur();
      bas(/^SIP-2026-0021/);
      bas(/^SP-ORN-0094/);
      expect([deger(/^Ad/), deger(/^Bitiş/)]).toEqual(['Örnek Makina SP-ORN-0094', '']);
      bas(/^SP-ORN-0095/);
      expect([deger(/^Ad/), deger(/^Bitiş/)]).toEqual(['SP-ORN-0095', '2026-10-30']);
      bas(/^SP-ORN-0095/);
      expect([deger(/^Ad/), deger(/^Bitiş/)]).toEqual(['', '']);
    });

    it('kişinin yazdığı ad ve bitiş sipariş seçilince ezilmez, kalkınca silinmez', async () => {
      const { pencere, deger, bas } = await kur();
      fireEvent.change(within(pencere).getByLabelText(/^Ad/), { target: { value: 'ORN kendi adım' } });
      fireEvent.change(within(pencere).getByLabelText(/^Bitiş/, { selector: 'input' }), { target: { value: '2027-01-01' } });
      bas(/^SIP-2026-0021/);
      bas(/^SP-ORN-0095/);
      expect([deger(/^Ad/), deger(/^Bitiş/)]).toEqual(['ORN kendi adım', '2027-01-01']);
      bas(/^SP-ORN-0095/);
      expect([deger(/^Ad/), deger(/^Bitiş/)]).toEqual(['ORN kendi adım', '2027-01-01']);
    });

    it('seçilen müşteri, siparişe basıp kaldırınca durur; Enter boş müşteride durur, dolusunu geçer', async () => {
      const { cagrilar, pencere, bas } = await kur();
      fireEvent.click(within(pencere).getByRole('radio', { name: /^Müşteri/ }));
      const musteri = () => within(pencere).getByRole('button', { name: 'Müşteri' });
      fireEvent.keyDown(within(pencere).getByRole('radio', { name: /^Müşteri/ }), { key: 'Enter' });
      expect(document.activeElement).toBe(musteri());
      await aramaliSec(pencere, 'Müşteri', /Başka Müşteri/);
      expect(musteri().textContent).toContain('Başka Müşteri');
      fireEvent.keyDown(musteri(), { key: 'Enter' });
      expect(document.activeElement).toBe(within(pencere).getByLabelText(/^Ad/));
      bas(/^SIP-2026-0021/);
      bas(/^SIP-2026-0021/);
      expect(musteri().textContent).toContain('Başka Müşteri');
      // Firması bilinmeyen siparişte önce seçilen müşteri özete yazılmaz, gövdeyle de gitmez.
      bas(/^SP-ORN-0095/);
      const ozet = within(pencere).getByRole('complementary', { name: 'Özet' });
      expect(within(ozet).getByText('Müşteri', { selector: 'span' }).closest('li')!.textContent).not.toContain('Başka Müşteri');
      fireEvent.change(within(pencere).getByLabelText(/^Ad/), { target: { value: 'ORN proje' } });
      fireEvent.click(within(pencere).getByRole('button', { name: /^Kaydet/ }));
      await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
      expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).toMatchObject({ siparisId: 23, firmaId: null });
    });

    it('yalnız düğmeyle dolan form da kapatırken sorar', async () => {
      const { pencere, bas } = await kur();
      bas(/^SIP-2026-0021/);
      fireEvent.click(within(pencere).getByRole('button', { name: 'Kapat' }));
      expect(await screen.findByRole('dialog', { name: 'Yazdıklarınız kaydedilmedi' })).toBeTruthy();
    });

    it('boş kaydetmede bütün eksikler birden yazar, odak ilk eksiğe gider; istek gitmez', async () => {
      const { cagrilar, pencere } = await kur();
      fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet (2 eksik)' }));
      expect((await within(pencere).findAllByRole('alert')).map((x) => x.textContent)).toEqual(['Sipariş ya da kategori seçin.', 'Projenin adını yazın.']);
      expect(document.activeElement).toBe(within(pencere).getAllByRole('radio')[0]);
      expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    });

    it('bitiş düğmeleri başlangıçtan sayar; ayda olmayan gün ayın sonuna çekilir', async () => {
      const { pencere, deger } = await kur();
      fireEvent.change(within(pencere).getByLabelText(/^Başlangıç/, { selector: 'input' }), { target: { value: '2027-01-31' } });
      fireEvent.click(within(pencere).getByRole('button', { name: '1 ay' }));
      expect(deger(/^Bitiş/)).toBe('2027-02-28');
      fireEvent.click(within(pencere).getByRole('button', { name: '6 ay' }));
      expect(deger(/^Bitiş/)).toBe('2027-07-31');
    });
  });

  it('PRO-3: projesi olan sipariş seçilince var olan proje bağıyla yazar, bağ o projeyi açar; projesi olmayanda yazı yoktur', async () => {
    let projeler = { projeler: [P1] } satisfies SiparisProjeleriCevabi as SiparisProjeleriCevabi;
    sunucuKur(YAZAR, undefined, undefined, undefined, (yol) => (yol === '/projeler/siparis/21' ? json(200, projeler) : undefined));
    const sec = async () => {
      fireEvent.click(await screen.findByRole('button', { name: /Proje ekle/ }));
      const pencere = await screen.findByRole('dialog');
      expect(within(pencere).queryByText(/Bu siparişin projesi var/)).toBeNull();
      await aramaliSec(pencere, 'Sipariş', /SIP-2026-0021/);
      return pencere;
    };
    ac();
    const pencere = await sec();
    expect(await within(pencere).findByText(/Bu siparişin projesi var/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('link', { name: 'PRJ.01 Deneme projesi' }));
    expect(await screen.findByRole('heading', { name: 'PRJ.01 · Deneme projesi' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    projeler = { projeler: [] };
    ac();
    const ikinci = await sec();
    await new Promise((r) => { setTimeout(r, 50); });
    expect(within(ikinci).queryByText(/Bu siparişin projesi var/)).toBeNull();
  });

  it('PRO-1: sonucu bilinmeyen kaydetme listeyi yeniler, sonraki ret yalnız "Proje açılmış olabilir" der; yalnız ret alan kayıtta ve yeniden denenecek hatada bu cümle yoktur', async () => {
    let cevap: () => Response = () => json(422, { kod: 'GECERSIZ', mesaj: 'ORN ret' });
    const cagrilar = sunucuKur(YAZAR, () => cevap());
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /Proje ekle/ }));
    const pencere = await screen.findByRole('dialog');
    kategoriSec(pencere, 'IDR');
    fireEvent.change(within(pencere).getByLabelText(/^Ad/), { target: { value: 'ORN belirsiz' } });
    const kaydet = () => { fireEvent.click(within(pencere).getByRole('button', { name: /^Kaydet/ })); };
    kaydet();
    expect(await within(pencere).findByText('ORN ret')).toBeTruthy();
    expect(within(pencere).queryByText(/Proje açılmış olabilir/)).toBeNull();
    const listeSayisi = () => cagrilar.filter((c) => c.yontem === 'GET' && /^\/projeler(\?|$)/.test(c.yol)).length;
    const once = listeSayisi();
    cevap = () => { throw new TypeError('ORN bağlantı koptu'); };
    kaydet();
    expect(await within(pencere).findByText(/Bağlantı gelince yeniden deneyin/)).toBeTruthy();
    await waitFor(() => expect(listeSayisi()).toBeGreaterThan(once));
    expect(within(pencere).queryByText(/Proje açılmış olabilir/)).toBeNull();
    cevap = () => json(422, { kod: 'GECERSIZ', mesaj: 'ORN kimlik reddi' });
    kaydet();
    expect(await within(pencere).findByText(/Proje açılmış olabilir/)).toBeTruthy();
    expect(within(pencere).queryByText('ORN kimlik reddi')).toBeNull();
  });

  it('iç kategoride sipariş ve müşteri sorulmaz; yıllık genel proje işareti gider (4613 a)', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /Proje ekle/ }));
    const pencere = await screen.findByRole('dialog');
    kategoriSec(pencere, 'URT');
    expect(within(pencere).queryByRole('button', { name: 'Müşteri' })).toBeNull();
    fireEvent.change(within(pencere).getByLabelText(/^Ad/), { target: { value: 'Bakım' } });
    fireEvent.click(within(pencere).getByLabelText(/Yıllık genel proje \(URT-GEN\)/));
    fireEvent.click(within(pencere).getByRole('button', { name: /^Kaydet/ }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).toMatchObject({ kategori: 'URT', genel: true, siparisId: null, firmaId: null });
  });

  it('düzenlemede kod kilitlidir; sürüm ve durum gider; sunucu hatası pencerede görünür', async () => {
    const cagrilar = sunucuKur(YAZAR, () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt başkası tarafından değiştirildi.' }));
    ac('/projeler/1');
    fireEvent.click(await screen.findByRole('button', { name: /Düzenle/ }));
    const pencere = await screen.findByRole('dialog');
    expect(pencere.querySelector('.tc-pencere-altbaslik')?.textContent).toContain('Proje no ve kategori değişmez');
    expect(within(pencere).getByRole('button', { name: 'Müşteri' }).textContent).toContain('Deneme Müşteri');
    fireEvent.change(within(pencere).getByLabelText(/^Durum/), { target: { value: 'tamamlandi' } });
    fireEvent.click(within(pencere).getByRole('button', { name: /^Kaydet/ }));
    expect((await within(pencere).findByRole('alert')).textContent).toContain('değiştirildi');
    const yazma = cagrilar.find((c) => c.yontem === 'POST');
    expect(yazma?.yol).toBe('/projeler/1/guncelle');
    expect(yazma?.govde).toMatchObject({ durum: 'tamamlandi', surum: 3, firmaId: 7, baslangic: '2026-10-01' });
  });

  it('PRJ-59: tamamlanırken açık görevler ve görülmeyenlerin sayısı listelenir; gerekçe gövdeyle gider, sunucunun reddi alanda yazar', async () => {
    let cevap = () => json(400, { kod: 'DOGRULAMA', mesaj: 'ORN gerekçe yazın.', alan: 'acikGorevIptalGerekcesi' });
    const cagrilar = sunucuKur(YAZAR, () => cevap());
    const asil = vi.mocked(fetch).getMockImplementation()!;
    const gorev = (id: number, ad: string, durum: Gorev['durum']) => ({ id, ad, durum, surum: 1, planBitis: '2026-10-05', sorumluAd: 'ORN Kişi', yapanRolAd: null }) as Gorev;
    vi.mocked(fetch).mockImplementation(async (adres, ayar) => (String(adres) === '/api/projeler/1/yonetim'
      ? json(200, { ...YONETIM, gorevler: [gorev(1, 'ORN çizim', 'suruyor'), gorev(2, 'ORN biten', 'bitti')], acikGorevSayisi: 3, gizliGorevVar: true }) : asil(adres, ayar)));
    ac('/projeler/1');
    fireEvent.click(await screen.findByRole('button', { name: /Düzenle/ }));
    const pencere = await screen.findByRole('dialog');
    const durumSec = (d: string) => { fireEvent.change(within(pencere).getByLabelText(/^Durum/), { target: { value: d } }); };
    const kaydet = () => { fireEvent.click(within(pencere).getByRole('button', { name: 'Görevleri iptal et ve kapat' })); };
    expect(within(pencere).queryByText(/açık görev iptal/)).toBeNull();
    durumSec('iptal');
    expect(within(pencere).queryByText(/açık görev iptal/)).toBeNull();
    durumSec('tamamlandi');
    expect(await within(pencere).findByText(/^3 açık görev iptal edilecek/)).toBeTruthy();
    expect(within(within(pencere).getByRole('list', { name: 'Açık görevler' })).getAllByRole('listitem').map((x) => x.textContent)).toEqual([expect.stringContaining('ORN çizim')]);
    expect(within(pencere).getByText(/^2 görevi görme yetkiniz yok/)).toBeTruthy();
    const govdeler = () => cagrilar.filter((c) => c.yontem === 'POST').map((c) => c.govde as { acikGorevIptalGerekcesi?: string });
    const alan = () => within(pencere).getByLabelText(/iptal gerekçesi/);
    kaydet();
    expect(within(pencere).getByText(/^Görevleri iptal etmek için en az 3/)).toBeTruthy();
    expect(govdeler(), 'gerekçesiz istek gitmez').toHaveLength(0);
    expect(document.activeElement).toBe(alan());
    fireEvent.change(alan(), { target: { value: 'ORN' } });
    expect(within(pencere).queryByText(/^Görevleri iptal etmek için en az 3/)).toBeNull();
    kaydet();
    expect(await within(pencere).findByText('ORN gerekçe yazın.')).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/iptal gerekçesi/), { target: { value: 'ORN gerek kalmadı' } });
    cevap = () => json(200, { ...P1, durum: 'tamamlandi' });
    kaydet();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(govdeler()[1]).toMatchObject({ durum: 'tamamlandi', acikGorevIptalGerekcesi: 'ORN gerek kalmadı' });
  });

  it('PRJ-59: durum geri çevrilince yazılmış gerekçe gönderilmez; görev listesi okunamazsa hata yazar', async () => {
    const cagrilar = sunucuKur(YAZAR, () => json(200, P1));
    const asil = vi.mocked(fetch).getMockImplementation()!;
    let yonetim = () => json(200, { ...YONETIM, gorevler: [], acikGorevSayisi: 1, acikGorevDamgasi: 'damga' });
    vi.mocked(fetch).mockImplementation(async (adres, ayar) => (String(adres) === '/api/projeler/1/yonetim' ? yonetim() : asil(adres, ayar)));
    ac('/projeler/1');
    fireEvent.click(await screen.findByRole('button', { name: /Düzenle/ }));
    const pencere = await screen.findByRole('dialog');
    const durumSec = (d: string) => { fireEvent.change(within(pencere).getByLabelText(/^Durum/), { target: { value: d } }); };
    durumSec('tamamlandi');
    fireEvent.change(await within(pencere).findByLabelText(/iptal gerekçesi/), { target: { value: 'ORN gerek kalmadı' } });
    durumSec('aktif');
    fireEvent.click(within(pencere).getByRole('button', { name: /^Kaydet/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const govde = cagrilar.filter((c) => c.yontem === 'POST').at(-1)!.govde;
    expect(govde).not.toHaveProperty('acikGorevIptalGerekcesi');
    expect(govde).not.toHaveProperty('acikGorevDamgasi');
    cleanup();
    yonetim = () => json(500, { kod: 'BEKLENMEYEN', mesaj: 'ORN okunamadı.' });
    ac('/projeler/1');
    fireEvent.click(await screen.findByRole('button', { name: /Düzenle/ }));
    fireEvent.change(within(await screen.findByRole('dialog')).getByLabelText(/^Durum/), { target: { value: 'tamamlandi' } });
    expect(await within(screen.getByRole('dialog')).findByRole('alert', undefined, { timeout: 5000 })).toBeTruthy();
  });

  it('PRJ-59: liste boşken araya görev girerse ret görünür, liste yenilenir ve imleç gerekçeye gider; liste yenilenmezse ret genel iletidir', async () => {
    let cevap = () => json(400, { kod: 'DOGRULAMA', mesaj: 'ORN gerekçe yazın.', alan: 'acikGorevIptalGerekcesi' });
    const cagrilar = sunucuKur(YAZAR, () => cevap());
    const asil = vi.mocked(fetch).getMockImplementation()!;
    let acikGorevSayisi = 0;
    vi.mocked(fetch).mockImplementation(async (adres, ayar) => (String(adres) === '/api/projeler/1/yonetim' ? json(200, { ...YONETIM, gorevler: [], acikGorevSayisi, acikGorevDamgasi: `damga-${String(acikGorevSayisi)}` }) : asil(adres, ayar)));
    ac('/projeler/1');
    fireEvent.click(await screen.findByRole('button', { name: /Düzenle/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/^Durum/), { target: { value: 'tamamlandi' } });
    const kaydet = () => { fireEvent.click(within(pencere).getByRole('button', { name: /^Kaydet/ })); };
    kaydet();
    expect((await within(pencere).findByRole('alert')).textContent).toBe('ORN gerekçe yazın.');
    acikGorevSayisi = 1;
    kaydet();
    const alan = await within(pencere).findByLabelText(/iptal gerekçesi/);
    await waitFor(() => expect(document.activeElement).toBe(alan));
    expect(within(pencere).getAllByText('ORN gerekçe yazın.')).toHaveLength(1);
    // Açık görevler değiştiyse sunucunun 409'u da listenin yanında yazılır; form gördüğü listenin damgasını gönderir.
    cevap = () => json(409, { kod: 'CAKISMA', mesaj: 'ORN görevler değişti.', ayrinti: { neden: 'acik-gorevler-degisti' } });
    fireEvent.change(alan, { target: { value: 'ORN gerek kalmadı' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Görevleri iptal et ve kapat' }));
    expect(await within(pencere).findByText('ORN görevler değişti.')).toBeTruthy();
    expect(within(pencere).getAllByText('ORN görevler değişti.')).toHaveLength(1);
    expect(cagrilar.filter((c) => c.yontem === 'POST').at(-1)!.govde).toMatchObject({ acikGorevDamgasi: 'damga-1' });
  });

  it('kapanmış proje gerekçe yazılmadan yeniden açılmaz; gerekçe gövdeyle gider', async () => {
    const cagrilar = sunucuKur(YAZAR);
    const kapali = { ...P1, durum: 'tamamlandi' as const };
    vi.mocked(fetch).mockImplementation(async (adres, ayar) => {
      const yol = String(adres).replace('/api', '');
      const yontem = ayar?.method ?? 'GET';
      cagrilar.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined });
      if (yol === '/oturum') return json(200, { kullanici: YAZAR } satisfies OturumCevabi);
      if (yontem === 'GET' && yol === '/projeler/1') return json(200, kapali);
      if (yontem === 'GET' && yol === '/projeler/1/yonetim') return json(200, YONETIM);
      if (yontem === 'GET' && yol.startsWith('/projeler/firma-secenekleri')) return json(200, FIRMALAR);
      if (yontem === 'GET' && yol.startsWith('/adimli-emirler')) return json(200, EMIRLER);
      if (yontem === 'POST') return json(200, P1);
      return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
    });
    ac('/projeler/1');
    fireEvent.click(await screen.findByRole('button', { name: /Düzenle/ }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).queryByLabelText(/Yeniden açma gerekçesi/)).toBeNull();
    fireEvent.change(within(pencere).getByLabelText(/^Durum/), { target: { value: 'aktif' } });
    fireEvent.click(within(pencere).getByRole('button', { name: /^Kaydet/ }));
    expect(await within(pencere).findByText('Kapanmış projeyi yeniden açmak için gerekçe yazın.')).toBeTruthy();
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.change(within(pencere).getByLabelText(/Yeniden açma gerekçesi/), { target: { value: 'Müşteri ek parti istedi' } });
    fireEvent.click(within(pencere).getByRole('button', { name: /^Kaydet/ }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).toMatchObject({ durum: 'aktif', yenidenAcmaGerekcesi: 'Müşteri ek parti istedi' });
  });

  it('proje ayrıntısında yalnız o projenin üretim emirleri listelenir; emir yetkisi olmayana bölüm yok', async () => {
    const cagrilar = sunucuKur(PLANLAMA);
    ac('/projeler/1');
    fireEvent.click(await screen.findByRole('tab', { name: /Üretim emirleri/ }));
    const tablo = await screen.findByRole('table', { name: 'Projenin üretim emirleri' });
    await within(tablo).findByText('EMR-11');
    expect(within(tablo).queryByText('EMR-12')).toBeNull();
    expect(within(tablo).queryByText('EMR-13')).toBeNull();
    expect(within(tablo).getByRole('link', { name: 'EMR-11' }).getAttribute('href')).toBe('/uretim-emirleri?ara=EMR-11');
    expect(cagrilar.some((c) => c.yol === '/adimli-emirler?projeId=1')).toBe(true);
    cleanup();
    const okurCagrilari = sunucuKur(OKUR);
    ac('/projeler/1');
    await screen.findByRole('heading', { name: 'PRJ.01 · Deneme projesi' });
    expect(screen.queryByRole('table', { name: 'Projenin üretim emirleri' })).toBeNull();
    expect(okurCagrilari.some((c) => c.yol.startsWith('/adimli-emirler'))).toBe(false);
    expect(screen.queryByRole('tab', { name: /Üretim emirleri/ })).toBeNull();
  });

  // 4384: takvimli kalemden açılıp iki partiye dağıtılan emir proje listesinde Üretim Emirleri'ndeki gibi görünür; "0 adetli" satır yok.
  it('4384: üst kayıt "2 parti, 396 adet" yazar, partiler altında; proje ilerlemesine üst kaydın çalışmayan adımları girmez', async () => {
    const ust: AdimliEmirOzeti = { ...emir(20, 'EMR-20', 1), adet: 0, ustKayit: true, partiOzeti: { parti: 2, adet: 396 }, adimSayisi: 4, tamamAdim: 0 };
    const parti = (id: number, no: string, adet: number): AdimliEmirOzeti => ({
      ...emir(id, no, 1), adet, ustKayit: false, partiOzeti: null, adimSayisi: 4, tamamAdim: 2, parti: { ustEmirId: 20, bolunmeSira: 1, altEmirIdleri: [], birlestigiEmirId: null },
    });
    sunucuKur(PLANLAMA, undefined, undefined, { emirler: [parti(21, 'EMR-20/1', 176), ust, parti(22, 'EMR-20/2', 220)] });
    ac('/projeler/1');
    expect(await screen.findByText('%50')).toBeTruthy();
    fireEvent.click(await screen.findByRole('tab', { name: /Üretim emirleri/ }));
    const tablo = await screen.findByRole('table', { name: 'Projenin üretim emirleri' });
    await within(tablo).findByText('EMR-20');
    const satirlar = within(tablo).getAllByRole('row').slice(1);
    expect(satirlar.map((r) => within(r).getAllByRole('cell')[0]?.textContent)).toEqual(['EMR-20', 'EMR-20/1', 'EMR-20/2']);
    expect(within(satirlar[0]!).getAllByRole('cell').map((c) => c.textContent).slice(2, 4)).toEqual(['2 parti, 396 adet', '—']);
    expect(within(satirlar[1]!).getAllByRole('cell')[2]?.textContent).toBe('176');
    expect(satirlar.some((r) => within(r).getAllByRole('cell')[2]?.textContent === '0')).toBe(false);
  });

  it('Maliyet sekmesi yalnız maliyet okuyana görünür; açılınca projenin maliyeti istenir', async () => {
    sunucuKur(YAZAR);
    ac('/projeler/1');
    await screen.findByRole('heading', { name: 'PRJ.01 · Deneme projesi' });
    expect(screen.queryByRole('tab', { name: /Maliyet/ })).toBeNull();
    cleanup();
    const cagrilar = sunucuKur(MALIYETCI);
    ac('/projeler/1');
    await screen.findByRole('heading', { name: 'PRJ.01 · Deneme projesi' });
    expect(cagrilar.some((c) => c.yol.startsWith('/proje-maliyet'))).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: /Maliyet/ }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yol === '/proje-maliyet/1')).toBe(true); });
    expect(screen.queryByText('Proje bilgisi')).toBeNull();
  });

  it('bütçe yalnız maliyet görene görünür; girilen tutar virgülle yazılsa da noktayla gider, para birimi büyük harfle', async () => {
    const yazarCagrilari = sunucuKur(YAZAR);
    ac('/projeler/1');
    fireEvent.click(await screen.findByRole('tab', { name: /Genel/ }));
    await screen.findByText('Proje bilgisi');
    expect(screen.queryByText('Bütçe')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Düzenle/ }));
    const yazarPenceresi = await screen.findByRole('dialog');
    expect(within(yazarPenceresi).queryByLabelText(/Bütçe/)).toBeNull();
    fireEvent.click(within(yazarPenceresi).getByRole('button', { name: /^Kaydet/ }));
    await waitFor(() => { expect(yazarCagrilari.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(yazarCagrilari.find((c) => c.yontem === 'POST')?.govde).not.toHaveProperty('butceTutari');
    cleanup();
    const cagrilar = sunucuKur(MALIYETCI);
    ac('/projeler/1');
    fireEvent.click(await screen.findByRole('tab', { name: /Genel/ }));
    expect(await screen.findByText('Girilmedi (hedef plan maliyeti)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Düzenle/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.change(within(pencere).getByLabelText(/Bütçe/), { target: { value: '250000,50' } });
    fireEvent.change(within(pencere).getByLabelText(/Para birimi/), { target: { value: 'usd' } });
    fireEvent.click(within(pencere).getByRole('button', { name: /^Kaydet/ }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).toMatchObject({ butceTutari: '250000.50', butceParaBirimi: 'USD' });
  });
});

describe('Projeyi iptal et (3302 c)', () => {
  it('okuyan düğmeyi görmez', async () => {
    sunucuKur(OKUR);
    ac('/projeler/1');
    await screen.findByRole('heading', { name: 'PRJ.01 · Deneme projesi' });
    expect(screen.queryByRole('button', { name: /Projeyi iptal et/ })).toBeNull();
  });

  it('yazan onayla iptal eder: düzenleme komutu durum iptal ve sürümle gider, bütçe gitmez; Vazgeç komut göndermez', async () => {
    const cagrilar = sunucuKur(YAZAR, () => json(200, { ...P1, durum: 'iptal', surum: 4 }));
    // PRJ-16: null açıklamayı siler; iptal var olan açıklamayı aynen göndermelidir.
    const aciklamali = { ...P1, aciklama: 'ORN deneme açıklaması' };
    const temel = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation(async (adres, ayar) =>
      (String(adres).replace('/api', '') === '/projeler/1' && (ayar?.method ?? 'GET') === 'GET' ? json(200, aciklamali) : temel!(adres, ayar)));
    ac('/projeler/1');
    fireEvent.click(await screen.findByRole('button', { name: /Projeyi iptal et/ }));
    let pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /Projeyi iptal et/ }));
    pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText(/Proje silinmez/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'İptal et' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const yazma = cagrilar.find((c) => c.yontem === 'POST');
    expect(yazma?.yol).toBe('/projeler/1/guncelle');
    expect(yazma?.govde).toEqual({
      ad: 'Deneme projesi', firmaId: 7, baslangic: '2026-10-01', bitis: '2026-12-31', aciklama: 'ORN deneme açıklaması', durum: 'iptal', surum: 3,
    });
  });

  it('sunucu reddi pencerede görünür, pencere açık kalır', async () => {
    sunucuKur(YAZAR, () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt başkası tarafından değiştirildi.' }));
    ac('/projeler/1');
    fireEvent.click(await screen.findByRole('button', { name: /Projeyi iptal et/ }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'İptal et' }));
    expect((await within(pencere).findByRole('alert')).textContent).toContain('değiştirildi');
  });

  it('kapanmış projede düğme yoktur', async () => {
    sunucuKur(YAZAR);
    vi.mocked(fetch).mockImplementation(async (adres) => {
      const yol = String(adres).replace('/api', '');
      if (yol === '/oturum') return json(200, { kullanici: YAZAR } satisfies OturumCevabi);
      if (yol === '/projeler/1') return json(200, { ...P1, durum: 'iptal' });
      if (yol === '/projeler/1/yonetim') return json(200, YONETIM);
      return json(200, LISTE);
    });
    ac('/projeler/1');
    await screen.findByRole('heading', { name: 'PRJ.01 · Deneme projesi' });
    await screen.findByRole('button', { name: /Düzenle/ });
    expect(screen.queryByRole('button', { name: /Projeyi iptal et/ })).toBeNull();
  });
});

describe('4612 a (D3c): Arşivden çıkar', () => {
  const arsivli = (yazmaCevabi: () => Response) => {
    const cagrilar = sunucuKur(YAZAR, yazmaCevabi);
    const temel = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation(async (adres, ayar) =>
      (String(adres).replace('/api', '') === '/projeler/1' && (ayar?.method ?? 'GET') === 'GET' ? json(200, { ...P1, arsiv: true }) : temel!(adres, ayar)));
    return cagrilar;
  };

  it('arşivdeki projede rozet ve düğme görünür; düğme sürümle komutu gönderir; okuyan düğmeyi görmez', async () => {
    const cagrilar = arsivli(() => json(200, { ...P1, arsiv: false, surum: 4 }));
    ac('/projeler/1');
    await screen.findByRole('heading', { name: 'PRJ.01 · Deneme projesi' });
    expect(screen.getByText('Arşivde')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Arşivden çıkar/ }));
    await waitFor(() => expect(cagrilar.find((c) => c.yontem === 'POST')).toMatchObject({ yol: '/projeler/1/arsivden-cikar', govde: { surum: 3 } }));
    cleanup();
    sunucuKur(OKUR);
    ac('/projeler/1');
    await screen.findByRole('heading', { name: 'PRJ.01 · Deneme projesi' });
    expect(screen.queryByText('Arşivde')).toBeNull();
    expect(screen.queryByRole('button', { name: /Arşivden çıkar/ })).toBeNull();
  });

  it('sunucu hatası düğmenin yanında görünür', async () => {
    arsivli(() => json(422, { kod: 'GECERSIZ', mesaj: 'Proje arşivde değil.' }));
    ac('/projeler/1');
    fireEvent.click(await screen.findByRole('button', { name: /Arşivden çıkar/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Proje arşivde değil.');
  });
});

acikFormSinavi('Proje formu', {
  ac: async () => {
    sunucuKur(YAZAR);
    const d = cakismaSunucusu({ oku: (y) => y === '/projeler/1', yeni: { ...P1, aciklama: 'ORN-Başkası yazdı', surum: 4 }, yaz: /projeler\/1\/guncelle$/, yeniSurum: 4 });
    ac('/projeler/1');
    fireEvent.click(await screen.findByRole('button', { name: 'Düzenle' }));
    await screen.findByLabelText(/^Ad\b/);
    return d;
  },
  yaz: () => { fireEvent.change(screen.getByLabelText(/^Ad\b/), { target: { value: 'ORN-Yeni ad' } }); },
  kaydet: () => { fireEvent.click(screen.getByRole('button', { name: /^Kaydet/ })); },
  gorur: () => { expect(screen.getByLabelText<HTMLTextAreaElement>(/^Açıklama/).value).toBe('ORN-Başkası yazdı'); },
});
