import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { Alet, AletAyrintiCevabi, ListeCevabi, Tur, TurListesiCevabi } from '#paylasilan/sozlesme/kalibrasyon.ts';
import { acikFormSinavi, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { AletTurleri, OlcuAletleri } from './OlcuAletleri.tsx';
import { ALETLER_YOLU, TURLER_YOLU } from './yollar.ts';
import { aletlerCsv, gunOncesi } from './gosterim.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';

// Saat sabit (4155): tarih, "bugün" ve "x dakika önce" beklentileri gece yarısı, ay ya da yıl başında kaymaz. Yalnız Date sahtedir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });

const YAZAR: Kullanici = { id: 1, ad: 'Deneme Kalite', islemler: ['kalibrasyon.oku', 'kalibrasyon.yaz'] };
const OKUR: Kullanici = { id: 2, ad: 'Deneme Müdür', islemler: ['kalibrasyon.oku'] };

const alet = (ek: Partial<Alet> & Pick<Alet, 'id' | 'no'>): Alet => ({
  turId: 2, tur: 'Kumpas', ad: null, olcmeAraligi: null, yer: null, periyotGun: 365, kullanimDisi: false, kullanimDisiNedeni: null,
  sonKalibrasyon: null, vade: null, kalanGun: null, durum: 'kayit-yok', surum: 1, ...ek,
});

const IZ = { acan: { ad: 'Örnek Açan', zaman: '2025-01-02T08:00:00Z' }, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: '2025-01-10T08:00:00Z' } };
const GECMIS = alet({
  id: 1, no: 'DNM-1', ad: 'Dış çap', olcmeAraligi: '0-25', yer: 'Dolap A', sonKalibrasyon: '2025-01-10', vade: '2026-01-10', kalanGun: -270, durum: 'gecmis', surum: 2, iz: IZ,
});
const KAYITSIZ = alet({ id: 2, no: 'DNM-2' });
const YAKLASAN = alet({ id: 3, no: 'DNM-3', sonKalibrasyon: '2025-10-20', vade: '2026-10-20', kalanGun: 14, durum: 'yaklasan' });

const LISTE = {
  aletler: [GECMIS, YAKLASAN, KAYITSIZ],
  ozet: { vadesiGecen: 1, yaklasan: 1 },
} satisfies ListeCevabi;

const TURLER: Tur[] = [
  { id: 1, ad: 'Mikrometre', aktif: true, aletSayisi: 0, surum: 1 },
  { id: 2, ad: 'Kumpas', aktif: true, aletSayisi: 3, surum: 4, iz: IZ },
  { id: 3, ad: 'Eski tür', aktif: false, aletSayisi: 0, surum: 1 },
];

const AYRINTI_KAYITLI = {
  ...GECMIS,
  sonKayitlar: [{ id: 9, tarih: '2025-01-10', sonuc: 'uygun', sertifikaNo: 'C-1', aciklama: null, kisiAd: 'Deneme Kalite', iptal: null }],
  kayitSayisi: 1, yenidenKullanilabilir: false,
} satisfies AletAyrintiCevabi;
const AYRINTI_BOS = { ...KAYITSIZ, sonKayitlar: [], kayitSayisi: 0, yenidenKullanilabilir: false } satisfies AletAyrintiCevabi;

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

interface Cagri { yontem: string; yol: string; govde: unknown; istekKimligi: string | undefined }

function sunucuKur(kullanici: Kullanici, liste: ListeCevabi = LISTE, kayitCevabi: () => Response = () => json(200, AYRINTI_KAYITLI)) {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = ayar?.method ?? 'GET';
    const istekKimligi = (ayar?.headers as Record<string, string> | undefined)?.[ISTEK_KIMLIGI_BASLIGI];
    cagrilar.push({ yontem, yol, govde: typeof ayar?.body === 'string' ? JSON.parse(ayar.body) : undefined, istekKimligi });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol.startsWith('/olcu-aletleri?ara=')) {
      const ara = decodeURIComponent(yol.split('=')[1] ?? '').toLowerCase();
      const aletler = LISTE.aletler.filter((a) => a.no.toLowerCase().includes(ara));
      return json(200, { ...LISTE, aletler } satisfies ListeCevabi);
    }
    if (yol === '/olcu-aletleri' && yontem === 'GET') return json(200, liste);
    if (yol === '/olcu-aletleri/1') return json(200, AYRINTI_KAYITLI);
    if (yol === '/olcu-aletleri/2') return json(200, AYRINTI_BOS);
    if (yol === '/olcu-aleti-turleri' && yontem === 'GET') return json(200, { turler: TURLER } satisfies TurListesiCevabi);
    if (yontem === 'POST' && yol === '/olcu-aletleri') return json(200, AYRINTI_BOS);
    if (yontem === 'POST' && yol === '/olcu-aletleri/1/kalibrasyon-kaydet') return kayitCevabi();
    if (yontem === 'POST' && yol === '/olcu-aletleri/1/kayitlar/9/iptal') return json(200, AYRINTI_KAYITLI);
    if (yontem === 'POST' && yol === '/olcu-aleti-turleri/2/guncelle') return json(200, { turler: TURLER } satisfies TurListesiCevabi);
    if (yontem === 'POST' && yol === '/olcu-aleti-turleri') {
      return json(409, { kod: 'CAKISMA', mesaj: 'Bu tür adı kullanılıyor.' });
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return cagrilar;
}

// Açık pencere adreste durur (`?alet=`, `?form=`, `?yeni=1`); test adresi ekranın altına yazar.
function Adres() {
  const { search } = useLocation();
  const git = useNavigate();
  return (
    <>
      <span data-testid="adres">{search}</span>
      {[1, 2].map((id) => <button key={id} type="button" onClick={() => { void git(`/kalite-merkezi/cihazlar?alet=${String(id)}`); }}>{`alet ${String(id)}`}</button>)}
    </>
  );
}

function ac(bolum: 'aletler' | 'turler' = 'aletler', adres = '') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ekran = bolum === 'aletler' ? <OlcuAletleri /> : <AletTurleri />;
  const yol = `${bolum === 'aletler' ? ALETLER_YOLU : TURLER_YOLU}${adres}`;
  render(
    <MemoryRouter initialEntries={[yol]}>
      <QueryClientProvider client={istemci}><BildirimSaglayici>{ekran}<Adres /></BildirimSaglayici></QueryClientProvider>
    </MemoryRouter>,
  );
}
const adres = () => screen.getByTestId('adres').textContent;

// jsdom kaydırmaz; çağrıldığı ölçülür.
const kaydir = vi.fn();
beforeEach(() => { kaydir.mockClear(); Element.prototype.scrollIntoView = kaydir; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const ilerle = () => { const simdi = Date.now(); vi.spyOn(Date, 'now').mockReturnValue(simdi + 1000); };

const satirlar = () => within(screen.getByRole('table', { name: 'Ölçü aletleri' })).getAllByRole('row').slice(1);
const listeBekle = () => screen.findByRole('table', { name: 'Ölçü aletleri' });

describe('Ölçü aletleri listesi', () => {
  it('aletleri, durumlarını ve özet sayılarını gösterir; kaydı olmayanın vadesi "yok" yazar', async () => {
    sunucuKur(OKUR);
    ac();
    await listeBekle();
    const hucre = (satir: HTMLElement, baslik: string) => within(satir).getAllByRole('cell').find((h) => h.getAttribute('data-baslik') === baslik)?.textContent;
    const [gecmis, yaklasan, kayitsiz] = satirlar() as [HTMLElement, HTMLElement, HTMLElement];
    expect(hucre(gecmis, 'Durum')).toBe('270 gün geçti');
    expect(hucre(gecmis, 'Vade')).toBe('10.01.2026');
    expect(hucre(gecmis, 'Açan / düzenleyen')).toMatch(/Örnek Açan.*Örnek Düzenleyen/s);
    expect(hucre(yaklasan, 'Durum')).toBe('14 gün kaldı');
    expect(hucre(kayitsiz, 'Durum')).toBe('Kalibrasyon kaydı yok');
    expect(hucre(kayitsiz, 'Vade')).toBe('—Girilmemiş');
    expect(screen.getByText('Kalibrasyonu geçmiş: 1')).toBeTruthy();
    expect(screen.getByText('30 gün içinde: 1')).toBeTruthy();
  });

  it('kullanım dışı alette listede vade yazılmaz', async () => {
    const disi = alet({
      id: 1, no: 'DNM-1', sonKalibrasyon: '2026-11-02', vade: '2027-05-01', kalanGun: 180, durum: 'kullanim-disi', kullanimDisi: true,
      kullanimDisiNedeni: 'Kalibrasyon sonucu uygunsuz.',
    });
    sunucuKur(OKUR, { aletler: [disi], ozet: { vadesiGecen: 0, yaklasan: 0 } });
    ac();
    await listeBekle();
    const [satir] = satirlar() as [HTMLElement];
    const hucre = (baslik: string) => within(satir).getAllByRole('cell').find((h) => h.getAttribute('data-baslik') === baslik)?.textContent;
    expect(hucre('Vade')).toBe('—Girilmemiş');
    expect(hucre('Son kalibrasyon')).toBe('02.11.2026');
  });

  it('kalan günü bilinmeyen yaklaşan alette gün sayısı uydurulmaz', async () => {
    const sayisiz = alet({ id: 4, no: 'DNM-4', sonKalibrasyon: '2025-10-20', vade: '2026-10-20', kalanGun: null, durum: 'yaklasan' });
    sunucuKur(OKUR, { aletler: [sayisiz], ozet: { vadesiGecen: 0, yaklasan: 1 } });
    ac();
    await listeBekle();
    const [satir] = satirlar() as [HTMLElement];
    const hucre = (baslik: string) => within(satir).getAllByRole('cell').find((h) => h.getAttribute('data-baslik') === baslik)?.textContent;
    expect(hucre('Vade')).toBe('20.10.2026');
    expect(hucre('Durum')).toBe('Vadesi yaklaşıyor');
    expect(hucre('Durum')).not.toMatch(/\d+ gün/);
  });

  it('KAL-2: alet no bölünmez; tür ile periyot, ad ile yer aynı sütunda iki satırdır', async () => {
    sunucuKur(OKUR);
    ac();
    await listeBekle();
    const basliklar = within(screen.getByRole('table', { name: 'Ölçü aletleri' })).getAllByRole('columnheader').map((h) => h.textContent);
    expect(basliklar).toEqual(['Alet no', 'Tür / periyot', 'Ad / yer', 'Son kalibrasyon', 'Vade', 'Durum', 'Açan / düzenleyen']);
    const [satir] = satirlar() as [HTMLElement];
    const hucre = (baslik: string) => within(satir).getAllByRole('cell').find((h) => h.getAttribute('data-baslik') === baslik);
    expect(hucre('Alet no')?.classList.contains('tc-tablo-kirilmaz')).toBe(true);
    expect(hucre('Tür / periyot')?.textContent).toBe('Kumpas365 gün');
    expect(hucre('Ad / yer')?.textContent).toBe('Dış çap · 0-25Dolap A');
  });

  it('arama sunucuya gider ve listeyi daraltır', async () => {
    const cagrilar = sunucuKur(OKUR);
    ac();
    await listeBekle();
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'dnm-2' } });
    await waitFor(() => expect(satirlar().length).toBe(1));
    expect(cagrilar.some((c) => c.yol === '/olcu-aletleri?ara=dnm-2')).toBe(true);
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'yok-yok' } });
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Aramaya uyan alet yok'));
  });
});

describe('CSV dışa aktarma', () => {
  it('sütunlar Arkon karşılığıyla aynı, sonda kullanım dışı nedeni; tarih ve durum ekrandaki gibi, boş alan boş kalır, tırnak kaçar', () => {
    const tirnakli = alet({ id: 5, no: 'DNM-5', ad: 'İç "çap"' });
    const disi = alet({ id: 6, no: 'DNM-6', durum: 'kullanim-disi', kullanimDisi: true, kullanimDisiNedeni: 'Düşürüldü' });
    const csv = aletlerCsv([GECMIS, tirnakli, disi]);
    expect(csv.startsWith('﻿')).toBe(true);
    const [baslik, gecmis, ikinci, ucuncu] = csv.slice(1).split('\r\n');
    expect(baslik).toBe('"Alet no";"Tür";"Ad";"Ölçme aralığı";"Yer";"Periyot (gün)";"Son kalibrasyon";"Vade";"Durum";"Kullanım dışı nedeni"');
    expect(gecmis).toBe('"DNM-1";"Kumpas";"Dış çap";"0-25";"Dolap A";"365";"10.01.2025";"10.01.2026";"270 gün geçti";""');
    expect(ikinci).toBe('"DNM-5";"Kumpas";"İç ""çap""";"";"";"365";"";"";"Kalibrasyon kaydı yok";""');
    expect(ucuncu).toBe('"DNM-6";"Kumpas";"";"";"";"365";"";"";"Kullanım dışı";"Düşürüldü"');
  });

  it('okuma yetkisi olan ekrandaki satırları indirir; liste boşken düğme kapalı', async () => {
    const blobs: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { blobs.push(b); return 'blob:x'; }, revokeObjectURL: () => undefined }));
    const tikla = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    sunucuKur(OKUR);
    ac();
    await listeBekle();
    fireEvent.click(screen.getByRole('button', { name: /CSV/ }));
    expect(tikla).toHaveBeenCalledTimes(1);
    const metin = await new Promise<string>((coz) => { const r = new FileReader(); r.onload = () => coz(r.result as string); r.readAsText(blobs[0]!); });
    expect(metin.split('\r\n')).toHaveLength(4);
    tikla.mockRestore();
    cleanup();
    sunucuKur(OKUR, { aletler: [], ozet: { vadesiGecen: 0, yaklasan: 0 } });
    ac();
    await screen.findByText('Henüz ölçü aleti yok');
    expect((screen.getByRole('button', { name: /CSV/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('yetki', () => {
  it('yalnız okuma yetkisi olan yazma düğmesi görmez', async () => {
    sunucuKur(OKUR);
    ac();
    await listeBekle();
    expect(screen.queryByRole('button', { name: 'Alet ekle' })).toBeNull();
    fireEvent.click(satirlar()[0] as HTMLElement);
    await screen.findByText('Son kalibrasyon kayıtları');
    expect(screen.queryByRole('button', { name: 'Kalibrasyon kaydet' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'İptal et' })).toBeNull();
  });

  it('yazma yetkisi olan alet ekleyebilir; tür listesinde pasif tür seçilemez', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac();
    await listeBekle();
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/olcu-aleti-turleri')).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Alet ekle' }));
    const pencere = await screen.findByRole('dialog', { name: 'Alet ekle' });
    const secenekler = within(pencere).getAllByRole('option').map((o) => o.textContent);
    expect(secenekler).toEqual(['Seçiniz', 'Mikrometre', 'Kumpas']);
    fireEvent.change(within(pencere).getByLabelText(/Alet no/), { target: { value: 'yeni-1' } });
    fireEvent.change(within(pencere).getByLabelText(/Tür/), { target: { value: '1' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yontem === 'POST' && c.yol === '/olcu-aletleri')?.govde).toEqual({
      no: 'yeni-1', turId: 1, ad: '', olcmeAraligi: '', yer: '', periyotGun: 365,
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('KAL-4 ekran iletileri', () => {
  it('boş periyotla kayıt gönderilmez, "zorunlu" iletisi çıkar', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac();
    await listeBekle();
    fireEvent.click(screen.getByRole('button', { name: 'Alet ekle' }));
    const pencere = await screen.findByRole('dialog', { name: 'Alet ekle' });
    fireEvent.change(within(pencere).getByLabelText(/Alet no/), { target: { value: 'yeni-2' } });
    fireEvent.change(within(pencere).getByLabelText(/Kalibrasyon periyodu/), { target: { value: '' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect((await within(pencere).findByRole('alert')).textContent).toBe('Kalibrasyon periyodu zorunlu.');
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
  });

  it('Türler bölümünün başlığı "Alet türleri"dir', async () => {
    sunucuKur(OKUR);
    ac('turler');
    expect(await screen.findByText('Alet türleri')).toBeTruthy();
    expect(screen.queryByText('Ölçü aletleri')).toBeNull();
  });

  it('kalan günü bilinmeyen geçmiş alette gün sayısı uydurulmaz', async () => {
    const sayisiz = alet({ id: 7, no: 'DNM-7', sonKalibrasyon: '2025-01-10', vade: '2026-01-10', kalanGun: null, durum: 'gecmis' });
    sunucuKur(OKUR, { aletler: [sayisiz], ozet: { vadesiGecen: 1, yaklasan: 0 } });
    ac();
    await listeBekle();
    expect(within(satirlar()[0] as HTMLElement).getByText('Kalibrasyonu geçmiş')).toBeTruthy();
  });
});

describe('alet ayrıntısı', () => {
  it('kaydı olan aletin son kayıtlarını gösterir ve silme düğmesi vermez; kalibrasyon kaydı gönderir', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac();
    await listeBekle();
    fireEvent.click(satirlar()[0] as HTMLElement);
    await screen.findByText('Son kalibrasyon kayıtları');
    expect(screen.getByText(/C-1/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sil' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Kalibrasyon kaydet' }));
    const form = await screen.findByRole('dialog', { name: 'Kalibrasyon kaydet: DNM-1' });
    // Sonuç seçili gelmez: seçilmeden kayıt gitmez (4977).
    fireEvent.change(within(form).getByLabelText(/Sertifika no/), { target: { value: 'C-2' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(within(form).getByRole('alert').textContent).toBe('Kalibrasyon sonucunu seçin.');
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.change(within(form).getByLabelText(/Sonuç/), { target: { value: 'uygun' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yol === '/olcu-aletleri/1/kalibrasyon-kaydet')?.govde).toEqual({
      sonuc: 'uygun', sertifikaNo: 'C-2', aciklama: '',
    }));
  });

  it('5295: kalibrasyon yazılırken öteki alete geçince açık form ve yazılan ona taşınmaz', async () => {
    sunucuKur(YAZAR);
    ac('aletler', '?alet=2');
    await screen.findByRole('dialog', { name: 'DNM-2' });
    fireEvent.click(screen.getByText('alet 1'));
    await screen.findByRole('dialog', { name: /^DNM-1/ });
    fireEvent.click(await screen.findByRole('button', { name: 'Kalibrasyon kaydet' }));
    const form = await screen.findByRole('dialog', { name: 'Kalibrasyon kaydet: DNM-1' });
    fireEvent.change(within(form).getByLabelText(/Sertifika no/), { target: { value: 'C-1 için' } });
    fireEvent.click(screen.getByText('alet 2'));
    await screen.findByRole('dialog', { name: 'DNM-2' });
    expect(screen.queryByRole('dialog', { name: /^Kalibrasyon kaydet/ })).toBeNull();
    expect(screen.queryByDisplayValue('C-1 için')).toBeNull();
  });

  it('kalibrasyon tarihi seçicisi bugünden ileri ve 10 yıldan eskiye gitmez', async () => {
    sunucuKur(YAZAR);
    ac();
    await listeBekle();
    fireEvent.click(satirlar()[0] as HTMLElement);
    fireEvent.click(await screen.findByRole('button', { name: 'Kalibrasyon kaydet' }));
    const tarih = within(await screen.findByRole('dialog', { name: 'Kalibrasyon kaydet: DNM-1' })).getByLabelText(/Tarih/);
    const bugun = tesisGunu(Date.now());
    expect(tarih.getAttribute('max')).toBe(bugun);
    expect(tarih.getAttribute('min')).toBe(gunOncesi(bugun, 3650));
  });

  it('yanlış kayıt nedeniyle iptal edilir; iptal edilen kayıt işaretli ve nedeniyle görünür, düğmesi kalkar', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac();
    await listeBekle();
    fireEvent.click(satirlar()[0] as HTMLElement);
    await screen.findByText('Son kalibrasyon kayıtları');
    fireEvent.click(screen.getByRole('button', { name: 'İptal et' }));
    const form = await screen.findByRole('dialog', { name: 'Kaydı iptal et: DNM-1 · 10.01.2025' });
    fireEvent.change(within(form).getByLabelText(/İptal nedeni/), { target: { value: 'Tarih yanlış' } });
    fireEvent.click(within(form).getByRole('button', { name: 'İptal et' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yol === '/olcu-aletleri/1/kayitlar/9/iptal')?.govde).toEqual({ neden: 'Tarih yanlış' }));
    cleanup();

    const iptalli = { ...AYRINTI_KAYITLI, sonKayitlar: [{ ...AYRINTI_KAYITLI.sonKayitlar[0], iptal: { neden: 'Tarih yanlış', kisiAd: 'Deneme Kalite' } }] };
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => json(200,
      adres.endsWith('/oturum') ? { kullanici: YAZAR } : adres.endsWith('/olcu-aletleri/1') ? iptalli : adres.endsWith('/olcu-aleti-turleri') ? { turler: TURLER } : LISTE)));
    ac('aletler', '?alet=1');
    expect(await screen.findByText('İptal edildi')).toBeTruthy();
    expect(screen.getByText('İptal nedeni: Tarih yanlış · Deneme Kalite')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'İptal et' })).toBeNull();
  });

  it('kalibrasyon kaydı istek kimliğiyle gider; hatadan sonra yeniden kaydetme aynı kimliği kullanır', async () => {
    let ilk = true;
    const cagrilar = sunucuKur(YAZAR, LISTE, () => {
      if (!ilk) return json(200, AYRINTI_KAYITLI);
      ilk = false;
      return json(400, { kod: 'DOGRULAMA', mesaj: 'Deneme reddi.' });
    });
    ac();
    await listeBekle();
    fireEvent.click(satirlar()[0] as HTMLElement);
    fireEvent.click(await screen.findByRole('button', { name: 'Kalibrasyon kaydet' }));
    const form = await screen.findByRole('dialog', { name: 'Kalibrasyon kaydet: DNM-1' });
    fireEvent.change(within(form).getByLabelText(/Sonuç/), { target: { value: 'uygun' } });
    fireEvent.change(within(form).getByLabelText(/Sertifika no/), { target: { value: 'C-3' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect((await within(form).findByRole('alert')).textContent).toBe('Deneme reddi.');
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Kalibrasyon kaydet: DNM-1' })).toBeNull());
    const kimlikler = cagrilar.filter((c) => c.yol === '/olcu-aletleri/1/kalibrasyon-kaydet').map((c) => c.istekKimligi);
    expect(kimlikler).toHaveLength(2);
    expect(kimlikler[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(kimlikler[1]).toBe(kimlikler[0]);
  });

  it('4977: sertifika no boşsa ve aynı gün kayıt varsa uyarır, ikinci basışta kaydeder; alan değişince yeniden uyarır', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac('aletler', '?alet=1&form=kalibrasyon');
    const form = await screen.findByRole('dialog', { name: 'Kalibrasyon kaydet: DNM-1' });
    const gonderilen = () => cagrilar.filter((c) => c.yol === '/olcu-aletleri/1/kalibrasyon-kaydet');
    fireEvent.change(within(form).getByLabelText(/Sonuç/), { target: { value: 'uygun' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(within(form).getByRole('alert').textContent).toBe('Sertifika numarası boş; varsa yazın.');
    expect(gonderilen()).toHaveLength(0);

    fireEvent.change(within(form).getByLabelText(/Tarih/), { target: { value: '2025-01-10' } });
    expect(within(form).queryByRole('alert')).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(within(form).getByRole('alert').textContent).toBe('Sertifika numarası boş; varsa yazın.10.01.2025 tarihli bir kayıt zaten var; ikinci kayıt eklenecek.');
    // Çift dokunuş uyarı okunmadan kaydetmez.
    fireEvent.click(within(form).getByRole('button', { name: 'Yine de kaydet' }));
    // İstek basıştan sonra eşzamansız çıkar; hemen saymak hep sıfır verir.
    await new Promise((r) => { setTimeout(r, 50); });
    expect(gonderilen()).toHaveLength(0);
    ilerle();
    fireEvent.click(within(form).getByRole('button', { name: 'Yine de kaydet' }));
    await waitFor(() => expect(gonderilen().map((c) => c.govde)).toEqual([{ sonuc: 'uygun', tarih: '2025-01-10', sertifikaNo: '', aciklama: '' }]));
  });

  it('4977: alet eklerken ilk kalibrasyonun sonucu seçilmeden, sertifikası boşken uyarılmadan kayıt gitmez', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac('aletler', '?yeni=1');
    const form = await screen.findByRole('dialog', { name: 'Alet ekle' });
    await within(form).findByRole('option', { name: 'Kumpas' });
    fireEvent.change(within(form).getByLabelText(/Alet no/), { target: { value: 'DNM-9' } });
    fireEvent.change(within(form).getByLabelText(/Tür/), { target: { value: '2' } });
    fireEvent.click(within(form).getByLabelText(/İlk kalibrasyon kaydını da ekle/));
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(within(form).getByRole('alert').textContent).toBe('Kalibrasyon sonucunu seçin.');
    fireEvent.change(within(form).getByLabelText(/Sonuç/), { target: { value: 'uygun' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect(within(form).getByRole('alert').textContent).toBe('Sertifika numarası boş; varsa yazın.');
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    expect(kaydir).toHaveBeenCalled();
    ilerle();
    fireEvent.click(within(form).getByRole('button', { name: 'Yine de kaydet' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yontem === 'POST')?.govde).toMatchObject({ no: 'DNM-9', ilkKalibrasyon: { sonuc: 'uygun', sertifikaNo: '' } }));
  });

  it('4977: yanlış uygunsuz kaydı iptal edilen alet düğme ve onayla açılır; düğme yalnız sunucu izin verince ve yazabilene çıkar', async () => {
    const kapali = { ...AYRINTI_KAYITLI, kullanimDisi: true, kullanimDisiNedeni: 'Kalibrasyon sonucu uygunsuz.', durum: 'kullanim-disi', vade: '2027-01-10' } satisfies AletAyrintiCevabi;
    const kur = (kisi: Kullanici, acilabilir: boolean) => {
      const yazmalar: string[] = [];
      vi.stubGlobal('fetch', vi.fn(async (yol: string, ayar?: RequestInit) => {
        if (ayar?.method === 'POST') yazmalar.push(yol);
        return json(200, yol.endsWith('/oturum') ? { kullanici: kisi } : yol.includes('/olcu-aletleri/1') ? { ...kapali, yenidenKullanilabilir: acilabilir } : yol.endsWith('/olcu-aleti-turleri') ? { turler: TURLER } : LISTE);
      }));
      ac('aletler', '?alet=1');
      return yazmalar;
    };
    const DUGME = 'Aleti yeniden kullanıma al';
    for (const [kisi, acilabilir] of [[YAZAR, false], [OKUR, true]] as const) {
      kur(kisi, acilabilir);
      await screen.findByText('Son kalibrasyon kayıtları');
      if (kisi === YAZAR) await screen.findByRole('button', { name: 'Kalibrasyon kaydet' });
      expect(screen.queryByRole('button', { name: DUGME })).toBeNull();
      cleanup();
    }
    const yazmalar = kur(YAZAR, true);
    fireEvent.click(await screen.findByRole('button', { name: DUGME }));
    const onay = await screen.findByRole('dialog', { name: DUGME });
    expect(within(onay).getByText(/Son uygun kalibrasyon: 10\.01\.2025, vade: 10\.01\.2027/)).toBeTruthy();
    expect(yazmalar).toEqual([]);
    fireEvent.click(within(onay).getByRole('button', { name: 'Kullanıma al' }));
    await waitFor(() => expect(yazmalar).toEqual(['/api/olcu-aletleri/1/yeniden-kullanima-al']));
  });

  it('kaydı olmayan alet silinebilir', async () => {
    sunucuKur(YAZAR);
    ac();
    await listeBekle();
    fireEvent.click(satirlar()[2] as HTMLElement);
    await screen.findByRole('button', { name: 'Sil' });
    expect(screen.getAllByText('Girilmemiş').length).toBeGreaterThan(0);
  });
});

describe('türler', () => {
  it('tür listesi aktif ve pasif türleri alet sayısıyla gösterir; çakışma iletisi formda kalır', async () => {
    sunucuKur(YAZAR);
    ac('turler');
    const tablo = await screen.findByRole('table', { name: 'Alet türleri' });
    expect(within(tablo).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual([
      'Mikrometre0Aktif—', 'Kumpas3AktifAçan: Örnek Açan02.01.2025Düzenleyen: Örnek Düzenleyen10.01.2025', 'Eski tür0Pasif—',
    ]);
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('table', { name: 'Ölçü aletleri' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Alet ekle' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Tür ekle' }));
    const form = await screen.findByRole('dialog', { name: 'Tür ekle' });
    fireEvent.change(within(form).getByLabelText(/Tür adı/), { target: { value: 'Kumpas' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    expect((await within(form).findByRole('alert')).textContent).toBe('Bu tür adı kullanılıyor.');
  });

  it('tür düzenlemesi okunan sürümü gönderir', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac('turler');
    const tablo = await screen.findByRole('table', { name: 'Alet türleri' });
    fireEvent.click(within(tablo).getByText('Kumpas'));
    const form = await screen.findByRole('dialog', { name: 'Türü düzenle' });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yol === '/olcu-aleti-turleri/2/guncelle')?.govde)
      .toEqual({ ad: 'Kumpas', aktif: true, surum: 4 }));
  });
});

describe('alet düzenleme', () => {
  it('düzenleme okunan sürümü gönderir', async () => {
    const cagrilar = sunucuKur(YAZAR);
    ac();
    await listeBekle();
    fireEvent.click(satirlar()[0] as HTMLElement);
    fireEvent.click(await screen.findByRole('button', { name: 'Düzenle' }));
    const form = await screen.findByRole('dialog', { name: /Aleti düzenle/ });
    fireEvent.click(within(form).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(cagrilar.find((c) => c.yol === '/olcu-aletleri/1/guncelle')?.govde).toMatchObject({ no: 'DNM-1', surum: 2 }));
  });
});

describe('adresle açılan pencereler (Ctrl K, kart #1243)', () => {
  it('alet adresi ayrıntıyı, form adresi yazabilene kalibrasyon formunu açar; form kapanınca adres yalnız aleti tutar', async () => {
    sunucuKur(YAZAR);
    ac('aletler', '?alet=1&form=kalibrasyon');
    const form = await screen.findByRole('dialog', { name: 'Kalibrasyon kaydet: DNM-1' });
    expect(screen.getByRole('dialog', { name: 'DNM-1 · Dış çap' })).toBeTruthy();
    fireEvent.click(within(form).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Kalibrasyon kaydet: DNM-1' })).toBeNull());
    expect(adres()).toBe('?alet=1');
  });

  it('yalnız okuyan form adresiyle formu görmez, ayrıntıyı görür', async () => {
    sunucuKur(OKUR);
    ac('aletler', '?alet=1&form=duzenle');
    await screen.findByRole('dialog', { name: 'DNM-1 · Dış çap' });
    expect(screen.queryByRole('dialog', { name: /Aleti düzenle/ })).toBeNull();
  });

  it('satır seçimi adrese yazılır; geçersiz alet adresi pencere açmaz', async () => {
    sunucuKur(OKUR);
    ac('aletler', '?alet=abc');
    await listeBekle();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(satirlar()[2]!).getAllByRole('cell')[0]!);
    await screen.findByRole('dialog', { name: 'DNM-2' });
    expect(adres()).toBe('?alet=2');
  });

  it('yeni adresi yazabilene alet ve tür formunu açar, okura açmaz; kapanınca adresten düşer', async () => {
    sunucuKur(YAZAR);
    ac('aletler', '?yeni=1');
    const form = await screen.findByRole('dialog', { name: 'Alet ekle' });
    fireEvent.click(within(form).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(adres()).toBe(''));
    cleanup();
    sunucuKur(YAZAR);
    ac('turler', '?yeni=1');
    expect(await screen.findByRole('dialog', { name: 'Tür ekle' })).toBeTruthy();
    cleanup();
    sunucuKur(OKUR);
    ac('aletler', '?yeni=1');
    await listeBekle();
    expect(screen.queryByRole('dialog', { name: 'Alet ekle' })).toBeNull();
  });
});

acikFormSinavi('Ölçü aleti formu', {
  ac: async () => {
    sunucuKur(YAZAR);
    const d = cakismaSunucusu({ oku: (y) => y === '/olcu-aletleri/1', yeni: { ...AYRINTI_KAYITLI, yer: 'Dolap Z', surum: 3 }, yaz: /olcu-aletleri\/1\/guncelle$/, yeniSurum: 3 });
    ac('aletler', '?alet=1');
    fireEvent.click(await screen.findByRole('button', { name: 'Düzenle' }));
    await screen.findByLabelText('Yer / zimmet');
    return d;
  },
  yaz: () => { fireEvent.change(screen.getByLabelText('Ad'), { target: { value: 'ORN-Yeni ad' } }); },
  kaydet: () => { fireEvent.click(screen.getByRole('button', { name: 'Kaydet' })); },
  gorur: () => { expect(screen.getByLabelText<HTMLInputElement>('Yer / zimmet').value).toBe('Dolap Z'); },
});
