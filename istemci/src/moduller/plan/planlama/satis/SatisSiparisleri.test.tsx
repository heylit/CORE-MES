import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { saatiSabitle } from '../test-saati.ts';
import { MALIYETSIZ, YONETICI, ac, sunucuKur } from '../test-ortak.tsx';
import type * as kokpitteModulu from '../kokpitte.ts';
import { kokpitteGoster } from '../kokpitte.ts';
import { PLANLAMA_ANAHTARI } from '../veri.ts';
import type { EmirIsaretleri, SiparisBaglari } from './kurallar.ts';
import type { KaynakEmirleri } from './nedenler.ts';
import { bag, calismaDegeri, calismaKur, emir, termin, type Is } from './test-veri.ts';

// Kokpit'e hangi emrin seçili gittiği gerçek işlevi saran casusla okunur.
vi.mock('../kokpitte.ts', async (gercek) => { const m = await gercek<typeof kokpitteModulu>(); return { ...m, kokpitteGoster: vi.fn(m.kokpitteGoster) }; });
const verilenEmir = () => vi.mocked(kokpitteGoster).mock.calls.at(-1)?.[1];
const BEKLE = { timeout: 10000 };
// Pencere ayrı parçadan gelir; tuşları ancak odağı aldıktan sonra dinler. Odaktan önce basılan Esc kaybolur.
const pencereHazir = async (ad: string): Promise<HTMLElement> => {
  const d = await screen.findByRole('dialog', { name: ad }, BEKLE);
  await waitFor(() => { expect(d.contains(document.activeElement)).toBe(true); }, BEKLE);
  return d;
};
const TAM: Kullanici = { ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.uretim-emirleri', 'sayfa.siparisler', 'siparisler.oku'] as Islem[] };
// Satış fiyatını da gören yönetici.
const PARA: Kullanici = { ...TAM, islemler: [...TAM.islemler, 'siparisler.fiyat-oku'] as Islem[] };
const OKUR: Kullanici = { ...MALIYETSIZ, islemler: [...MALIYETSIZ.islemler, 'siparisler.oku', 'sayfa.siparisler'] as Islem[] };
// Geç ve fasona gidecek (7), zamanında (8), plana alınmamış (9), siparişsiz ve geç (40).
const ISLER: Is[] = [
  { id: '10', C: 80, termin: termin(80, -10) }, { id: '20', urun: 'U2', C: 80, termin: termin(80, 90) }, { id: '30', havuz: true, termin: '2026-11-20 17:00' },
  { id: '40', urun: 'U2', C: 80, termin: termin(80, -30) },
];
const BAG: SiparisBaglari = { 10: bag('7'), 20: bag('8'), 30: bag('9') };
type Kaynak = { siparisBaglari: SiparisBaglari | null; emirIsaretleri?: EmirIsaretleri; emirler: (KaynakEmirleri & Record<string, unknown>) | null };
const kaynak = (ek: Partial<Kaynak> = {}): Kaynak => ({ siparisBaglari: BAG, emirler: { orders: ISLER.map((x) => emir(x.id)), opStatus: {}, opProg: {} }, ...ek });

function kur(kisi: Kullanici = TAM, k: Kaynak = kaynak(), isler: readonly Is[] = ISLER, ek: Record<string, unknown> = {}): { govdeler: unknown[]; kaynak: Kaynak } {
  const govdeler: unknown[] = [];
  sunucuKur(kisi, [{ anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger: calismaDegeri(isler, ek) as never, surum: 4 }], { govdeler, yazabilir: kisi !== OKUR });
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', (adres: string, istek?: RequestInit) => (adres === '/api/plan/planlama-kaynagi' ? Promise.resolve(new Response(JSON.stringify(k))) : asil(adres, istek)));
  return { govdeler, kaynak: k };
}
// Geniş ekran: ayrıntı sağda açılır; testlerin geri kalanı dardadır (pencere).
const genisYap = (): void => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('min-width: 1100px'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })); };
const sayfa = () => screen.findByRole('heading', { level: 1, name: 'Satış siparişleri' }, BEKLE);
const suzgec = (ad: RegExp) => within(screen.getByRole('group', { name: 'Süzgeç' })).getByRole('button', { name: ad });
const satirlar = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
const adlar = () => satirlar().map((s) => within(s).getByRole('rowheader').querySelector('button')?.textContent);

saatiSabitle(() => calismaKur([]));
// Tembel parçalar testten önce yüklenir: ilk testin bekleme süresine derleme süresi katılmasın.
beforeAll(async () => { await import('./index.tsx'); }, 60000);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Satış siparişleri', () => {
  it('geç varken Geç süzgeciyle açılır; satır sipariş, müşteri ve nedenle gelir, süzgeç sayıları listenin satır sayısıdır', async () => {
    kur(); ac('/plan/siparisler'); await sayfa();
    expect(suzgec(/^Geç 1/).getAttribute('aria-pressed')).toBe('true');
    expect(adlar()).toEqual(['ORN-SS-7']);
    expect(satirlar()[0]!.textContent).toContain('ORNEK Müşteri');
    for (const [ad, beklenen] of [[/^Hepsi 3/, ['ORN-SS-7', 'ORN-SS-9', 'ORN-SS-8']], [/^Plana alınmamış 1/, ['ORN-SS-9']], [/^Siparişsiz 1 1 geç/, ['ORN-40']]] as const) {
      fireEvent.click(suzgec(ad)); expect(adlar()).toEqual(beklenen);
    }
    fireEvent.click(suzgec(/^Son gününde 0/)); expect(screen.getByText('Bu listede sipariş yok.')).toBeTruthy();
  }, 20000);

  it('listede fason ya da satın alma düğmesi ve "dönüş günü" sözü yoktur; günsüz fason yalnız nedeni yazar', async () => {
    kur(); ac('/plan/siparisler?liste=hepsi'); await sayfa();
    const [gec, disi, iyi] = satirlar();
    expect(gec!.textContent).toContain('Fasona gidecek, geliş günü girilmemiş');
    expect(within(gec!).getAllByRole('button')).toHaveLength(1);
    expect(within(iyi!).getAllByRole('button')).toHaveLength(1);
    expect(within(disi!).getByRole('link', { name: 'Emri aç, plana al' }).getAttribute('href')).toBe('/uretim-emirleri/30');
    expect(document.body.textContent).not.toMatch(/dönüş günü|satın al/i);
  }, 20000);

  it('5312: rota bekleyen ve parçası kalmayan emrin satırı ile ayrıntısı nedeni yazar, düğmesi "Emri aç"tır', async () => {
    kur(TAM, kaynak({ emirIsaretleri: { 20: { parcaKalmadi: 'hepsi' }, 30: { rotaBekliyor: true } } })); ac('/plan/siparisler?liste=hepsi'); await sayfa();
    const satir = (ad: string) => satirlar().find((x) => within(x).getByRole('rowheader').textContent?.startsWith(ad) === true)!;
    expect(satir('ORN-SS-8').textContent).toContain('Parça kalmadı');
    expect(within(satir('ORN-SS-8')).getByRole('link', { name: 'Emri aç' }).getAttribute('href')).toBe('/uretim-emirleri/20');
    expect(satir('ORN-SS-9').textContent).toContain('Rota bekliyor: ürünün rotası yürürlüğe girince plana alınabilir');
    expect(within(satir('ORN-SS-9')).getByRole('link', { name: 'Emri aç' })).toBeTruthy();
    fireEvent.click(satir('ORN-SS-8'));
    const panel = await screen.findByRole('dialog');
    expect(panel.textContent).toContain('Parçalar hurda ya da red oldu, sıradaki adıma parça kalmadı.');
    expect(panel.textContent).not.toContain('Planda yeri yok');
  }, 20000);

  it('Siparişsiz geç emir bağı süzgece götürür; oradaki geç satırın düğmesi Kokpit\'i açar', async () => {
    kur(); ac('/plan/siparisler'); await sayfa();
    fireEvent.click(screen.getByRole('button', { name: /Siparişsiz 1 iş emri de geç/ }));
    fireEvent.click(within(satirlar()[0]!).getByRole('button', { name: "Kokpit'te aç" }));
    expect(verilenEmir()).toBe('40');
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan'); }, BEKLE);
  }, 20000);

  it('arama süzgece bakmadan bütün kayıtlarda arar; sonuç yoksa söyler', async () => {
    kur(); ac('/plan/siparisler'); await sayfa();
    const kutu = screen.getByRole('searchbox');
    fireEvent.change(kutu, { target: { value: 'orn-40' } }); expect(adlar()).toEqual(['İş emri ORN-40']);
    fireEvent.change(kutu, { target: { value: 'ss-8' } }); expect(adlar()).toEqual(['ORN-SS-8']);
    fireEvent.change(kutu, { target: { value: 'olmayan' } }); expect(screen.getByText('Aramaya uyan kayıt yok.')).toBeTruthy();
  }, 20000);

  it('arama adreste durur: adresle açılan sayfa süzülü gelir, süzgeç değişince arama kalır (5237)', async () => {
    kur(); ac('/plan/siparisler?ara=ss-8'); await sayfa();
    expect(adlar()).toEqual(['ORN-SS-8']);
    fireEvent.click(screen.getByRole('button', { name: 'Takvim' })); fireEvent.click(screen.getByRole('button', { name: 'Liste' }));
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('ss-8'); expect(adlar()).toEqual(['ORN-SS-8']);
  }, 20000);

  it('ayrıntı sağda açılır, Esc ile kapanır ve odak satıra döner; süzgeç değişince kapanır', async () => {
    kur(); genisYap(); ac('/plan/siparisler?liste=hepsi'); await sayfa();
    const dugme = within(satirlar()[0]!).getByRole('button', { name: 'ORN-SS-7' });
    fireEvent.click(dugme);
    const panel = screen.getByRole('complementary', { name: 'ORN-SS-7' });
    expect(within(panel).getByText('Müşteri 1 gün uzatırsa zamanında biter. Termin satış siparişinde değiştirilir.')).toBeTruthy();
    expect(within(panel).getByRole('link', { name: 'Satış siparişini aç' }).getAttribute('href')).toBe('/siparisler/7');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('complementary', { name: 'ORN-SS-7' })).toBeNull();
    expect(document.activeElement).toBe(dugme);
    fireEvent.click(dugme); fireEvent.click(suzgec(/^Geç/));
    expect(screen.queryByRole('complementary', { name: 'ORN-SS-7' })).toBeNull();
  }, 20000);

  it('fasondan geliş günü: boş kaydedilmez; girilince neden kalkar, plan eskir; Geri al nedeni getirir', async () => {
    const { govdeler } = kur(); genisYap(); ac('/plan/siparisler'); await sayfa();
    expect(screen.getByText('Plan güncel')).toBeTruthy();
    fireEvent.click(within(satirlar()[0]!).getByRole('button', { name: 'ORN-SS-7' }));
    const panel = () => screen.getByRole('complementary', { name: 'ORN-SS-7' });
    const kutu = () => within(panel()).getByLabelText<HTMLInputElement>('Fasondan geliş günü');
    expect(kutu().value).toBe('');
    fireEvent.click(within(panel()).getByRole('button', { name: 'Kaydet' }));
    expect(within(panel()).getByRole('alert').textContent).toBe('Fasoncunun söylediği günü girin.');
    expect(screen.getByText('Plan güncel')).toBeTruthy();
    fireEvent.change(kutu(), { target: { value: '2026-10-21' } });
    fireEvent.click(within(panel()).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(satirlar()[0]!.textContent).not.toContain('girilmemiş'); });
    expect(kutu().value).toBe('2026-10-21');
    expect(within(panel()).getByText(/^Son plana göre müşteri 1 gün uzatırsa/)).toBeTruthy();
    const durum = screen.getByRole('button', { name: 'Plan eskidi, 1 değişiklik' });
    fireEvent.click(durum);
    const liste = screen.getByRole('region', { name: 'Planı eskiten değişiklikler' });
    expect(liste.textContent).toContain('Fasondan geliş günü girildi'); expect(liste.textContent).toContain('ORN-10: 21.10.2026');
    expect(within(liste).getByRole('button', { name: "Kokpit'te güncelle" })).toBeTruthy();
    await waitFor(() => { expect(govdeler).toHaveLength(1); }, BEKLE);
    expect(JSON.stringify(govdeler[0])).toContain('"10.a2":"2026-10-21 16:00"');
    fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    await waitFor(() => { expect(satirlar()[0]!.textContent).toContain('Fasona gidecek, geliş günü girilmemiş'); });
  }, 30000);

  it('iki fason adımdan birinin günü girilince öteki için neden kalır; kutular adımın adıyla ayrılır', async () => {
    const isler: Is[] = [{ id: '10', urun: 'U3', C: 80, termin: termin(80, -10) }];
    kur(TAM, kaynak({ emirler: { orders: [emir('10')], opStatus: {} } }), isler); genisYap(); ac('/plan/siparisler'); await sayfa();
    fireEvent.click(within(satirlar()[0]!).getByRole('button', { name: 'ORN-SS-7' }));
    fireEvent.change(screen.getByLabelText('Fasondan geliş günü, Isıl işlem'), { target: { value: '2026-10-20' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Kaydet' })[0]!);
    await screen.findByRole('button', { name: /^Plan eskidi/ });
    expect(satirlar()[0]!.textContent).toContain('Fasona gidecek, geliş günü girilmemiş');
    expect(screen.getByLabelText<HTMLInputElement>('Fasondan geliş günü, Kaplama').value).toBe('');
  }, 20000);

  it('satın alma siparişinde gün varsa "girilmemiş" yazmaz, kutunun altında planın onu kullandığı yazar', async () => {
    kur(TAM, kaynak({ emirler: { orders: ISLER.map((x) => emir(x.id)), opStatus: {}, opYer: { '10|root|2': { fasonSiparis: { tarih: '2026-10-22', siparisNo: 'ORN-SA-1' } } } } }));
    genisYap(); ac('/plan/siparisler'); await sayfa();
    expect(satirlar()[0]!.textContent).not.toContain('girilmemiş');
    fireEvent.click(within(satirlar()[0]!).getByRole('button', { name: 'ORN-SS-7' }));
    expect(screen.getByText(/^Plan satın alma siparişindeki günü kullanıyor: 22\.10/)).toBeTruthy();
  }, 20000);

  it('planı değiştiremeyen kişi nedeni ve günü okur; kutu, Olay ekle ve emir sayfası bağı çizilmez', async () => {
    kur(OKUR); genisYap(); ac('/plan/siparisler?liste=hepsi'); await sayfa();
    expect(screen.queryByRole('link', { name: 'Emri aç, plana al' })).toBeNull();
    fireEvent.click(within(satirlar()[0]!).getByRole('button', { name: 'ORN-SS-7' }));
    const panel = screen.getByRole('complementary', { name: 'ORN-SS-7' });
    expect(within(panel).queryByLabelText('Fasondan geliş günü')).toBeNull();
    expect(within(panel).getByText('Fasondan geliş günü').closest('div')?.textContent).toBe('Fasondan geliş günügirilmemiş');
    expect(within(panel).getByRole('button', { name: "Kokpit'te aç" })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Diğer işlemler' }));
    expect(screen.getAllByRole('menuitem').map((x) => x.textContent)).toEqual(['Listeyi indir (CSV)', 'Bitiş günleri nasıl değişti']);
  }, 20000);

  it('siparişi okuyamayana iş emri numarası yazılır; bağ hiç okunamadıysa hiçbir emre "siparişi yok" denmez', async () => {
    const gizli = bag('7', { no: null, musteri: null });
    kur(OKUR, kaynak({ siparisBaglari: { 10: gizli, 20: gizli, 30: gizli } })); genisYap(); ac('/plan/siparisler?liste=hepsi'); await sayfa();
    expect(adlar()).toEqual(['İş emri ORN-10']);
    expect(satirlar()[0]!.textContent).toContain('Siparişi görme yetkiniz yok');
    fireEvent.click(within(satirlar()[0]!).getByRole('button', { name: 'İş emri ORN-10' }));
    expect(screen.queryByRole('link', { name: 'Satış siparişini aç' })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    kur(TAM, kaynak({ siparisBaglari: null })); ac('/plan/siparisler?liste=gec'); await sayfa();
    expect(within(screen.getByRole('group', { name: 'Süzgeç' })).getAllByRole('button').map((x) => x.textContent)).toEqual(['İş emirleri 4']);
    expect(adlar()).toHaveLength(4);
    expect(screen.getByText(/^Sipariş bilgisi okunamadı/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('Satış siparişi yok');
  }, 30000);

  it('takvim siparişi son iş emrinin bittiği güne koyar, bitişi olmayanı sayar; süzgeç seçince liste açılır', async () => {
    kur(TAM, kaynak({ siparisBaglari: { 10: bag('7'), 20: bag('7'), 30: bag('9') } }), ISLER.map((x) => (x.id === '20' ? { ...x, C: 106, termin: termin(106, 90) } : x)));
    ac('/plan/siparisler?bakis=takvim'); await sayfa();
    const gunu = await screen.findByRole('button', { name: /^ORN-SS-7/ });
    expect(gunu.closest('section')?.getAttribute('aria-label')).toMatch(/^23\.10/);
    expect(screen.getByText(/Bitişi olmayan 1 kayıt takvimde yok/)).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Görünüm' })).getByRole('button', { name: 'Liste' }));
    expect(screen.getByRole('table')).toBeTruthy();
  }, 20000);

  const PARALI = { tezgahlar: [{ id: 'M1', ad: 'ORNEK Torna', kod: 'ORN-T1', ucret: 100, verim: 1 }], fasoncular: [{ id: 'F1', ad: 'ORNEK Fason', sureGun: 2, fiyat: 5 }], planTL: { genelGider: 0 } };
  const hucreler = (n: number) => within(satirlar()[n]!).getAllByRole('cell').map((x) => x.textContent);

  it('maliyet görünümü: fiyatı bilinmeyende "Fiyat eksik", plana alınmamışta "Plan dışı iş var"; tutar olanda kâr yazar', async () => {
    kur(PARA, kaynak(), ISLER.map((x) => (x.id === '20' ? { ...x, gelir: 5000 } : x)), PARALI); ac('/plan/siparisler'); await sayfa();
    fireEvent.click(within(screen.getByRole('group', { name: 'Görünüm' })).getByRole('button', { name: 'Maliyet' }));
    expect(screen.getByText('Açık iş emirlerinin maliyeti.')).toBeTruthy();
    fireEvent.click(suzgec(/^Hepsi 3/));
    expect(adlar()).toEqual(['ORN-SS-7', 'ORN-SS-9', 'ORN-SS-8']);
    expect(hucreler(0)).toEqual(['Fiyat eksik', '50 TL', '—', '—']);
    expect(hucreler(1).slice(0, 2)).toEqual(['Fiyat eksik', 'Plan dışı iş var']);
    expect(hucreler(2)[0]).toBe('5.000 TL'); expect(hucreler(2)[3]).toMatch(/^[\d.]+ TL$/);
  }, 20000);

  it('satış fiyatını göremeyene fiyat eksik denmez, yetkisi olmadığı yazar', async () => {
    kur(TAM, kaynak(), ISLER, PARALI); ac('/plan/siparisler?bakis=maliyet'); await sayfa();
    expect(hucreler(0)[0]).toBe('Fiyat görme yetkiniz yok');
  }, 20000);

  it('ayrıntıda vade ve hedef kâr girilir, plan eskimez; satış tutarı kutusu yoktur, geçersiz sayı kaydedilmez', async () => {
    const { govdeler } = kur(PARA, kaynak(), ISLER, PARALI); genisYap(); ac('/plan/siparisler?bakis=maliyet&liste=gec'); await sayfa();
    fireEvent.click(within(satirlar()[0]!).getByRole('button', { name: 'ORN-SS-7' }));
    const panel = screen.getByRole('complementary', { name: 'ORN-SS-7' });
    expect(within(panel).getByText('Fiyat satış siparişinde girilir.')).toBeTruthy();
    expect(within(panel).getAllByRole('spinbutton').map((x) => x.getAttribute('aria-label'))).toEqual(['ORN-10 ödeme vadesi', 'ORN-10 hedef kâr oranı']);
    const vade = within(panel).getByLabelText<HTMLInputElement>('ORN-10 ödeme vadesi');
    fireEvent.change(vade, { target: { value: '900' } }); fireEvent.blur(vade);
    expect(await screen.findByText('0 ile 365 arasında bir sayı girin.')).toBeTruthy(); expect(govdeler).toHaveLength(0);
    fireEvent.change(vade, { target: { value: '60' } }); fireEvent.blur(vade);
    const hedef = within(panel).getByLabelText<HTMLInputElement>('ORN-10 hedef kâr oranı');
    fireEvent.change(hedef, { target: { value: '40' } }); fireEvent.blur(hedef);
    expect(within(panel).getByText('Bu kârla satış fiyatı').closest('div')?.textContent).toBe('Bu kârla satış fiyatı70 TL');
    await waitFor(() => { const g = JSON.stringify(govdeler); expect(g).toContain('"vade":60'); expect(g).toContain('"karOran":40'); }, BEKLE);
    expect(screen.getByText('Plan güncel')).toBeTruthy();
  }, 30000);

  it('genel gider oranı girilmemişse önerilen fiyat da "genel gider hariç" notuyla yazılır', async () => {
    kur(PARA, kaynak(), ISLER, { ...PARALI, planTL: { genelGider: null } }); genisYap(); ac('/plan/siparisler?bakis=maliyet&liste=gec'); await sayfa();
    fireEvent.click(within(satirlar()[0]!).getByRole('button', { name: 'ORN-SS-7' }));
    const panel = screen.getByRole('complementary', { name: 'ORN-SS-7' });
    expect(within(panel).getByText('Bu kârla satış fiyatı').closest('div')?.textContent).toMatch(/TLgenel gider hariç$/);
  }, 20000);

  it('maliyet okuması olmayan Maliyet görünümünü adresle de açamaz', async () => {
    for (const adres of ['/plan/siparisler?bakis=maliyet']) {
      kur(OKUR, kaynak(), ISLER, PARALI); const { unmount } = ac(adres);
      expect(await screen.findByText('Bu sayfayı görme yetkiniz yok.', undefined, BEKLE)).toBeTruthy(); expect(screen.queryByRole('table')).toBeNull(); unmount();
    }
  }, 20000);

  it('maliyet okuması olmayanda Maliyet görünümü, menü maddeleri, bölüm ve termin denemesi yoktur', async () => {
    kur(OKUR, kaynak(), ISLER, PARALI); genisYap(); ac('/plan/siparisler'); await sayfa();
    expect(within(screen.getByRole('group', { name: 'Görünüm' })).getAllByRole('button').map((x) => x.textContent)).toEqual(['Liste', 'Takvim']);
    fireEvent.click(within(satirlar()[0]!).getByRole('button', { name: 'ORN-SS-7' }));
    const panel = screen.getByRole('complementary', { name: 'ORN-SS-7' });
    expect(within(panel).queryByText('Maliyet ve kâr')).toBeNull(); expect(within(panel).queryByRole('group', { name: 'Gecikmeyi azalt' })).toBeNull();
    expect(within(panel).getByText('Adımlar (3)')).toBeTruthy();
  }, 20000);

  it('geç emirde gecikmeyi azaltma denemeleri o emirle açılır; zamanında biten emirde yoktur', async () => {
    kur(PARA, kaynak(), ISLER, PARALI); genisYap(); ac('/plan/siparisler?liste=hepsi'); await sayfa();
    fireEvent.click(within(satirlar()[0]!).getByRole('button', { name: 'ORN-SS-7' }));
    const grup = screen.getByRole('group', { name: 'Gecikmeyi azalt' });
    fireEvent.click(within(grup).getByRole('button', { name: 'Partiye bölmeyi dene' }));
    const bol = await pencereHazir('ORN-10: partiye böl');
    expect(within(bol).queryByLabelText('İş emri')).toBeNull(); expect(within(bol).getAllByLabelText(/parti adedi$/)).toHaveLength(2);
    fireEvent.keyDown(bol, { key: 'Escape' });
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'ORN-10: partiye böl' })).toBeNull(); }, BEKLE);
    fireEvent.click(within(screen.getByRole('group', { name: 'Gecikmeyi azalt' })).getByRole('button', { name: 'Termin seçeneklerini dene' }));
    expect(await screen.findByRole('dialog', { name: 'ORN-10: termin seçenekleri' }, BEKLE)).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    kur(PARA, kaynak(), ISLER, PARALI); genisYap(); ac('/plan/siparisler?liste=hepsi'); await sayfa();
    fireEvent.click(within(satirlar()[2]!).getByRole('button', { name: 'ORN-SS-8' }));
    expect(screen.queryByRole('group', { name: 'Gecikmeyi azalt' })).toBeNull();
  }, 30000);

  it('Plan seçenekleri ve bitiş günleri menüden pencerede açılır', async () => {
    kur(PARA, kaynak(), ISLER, PARALI); ac('/plan/siparisler'); await sayfa();
    for (const [madde, icerik] of [['Plan seçenekleri', (d: HTMLElement) => within(d).getByRole('heading', { name: 'Termin uzatma önerisi' })], ['Bitiş günleri nasıl değişti', (d: HTMLElement) => within(d).getByText(/^Henüz plan değişikliği yok/)]] as const) {
      fireEvent.click(screen.getByRole('button', { name: 'Diğer işlemler' })); fireEvent.click(screen.getByRole('menuitem', { name: madde }));
      const d = await pencereHazir(madde);
      expect(icerik(d)).toBeTruthy();
      // İş emri kimliğiyle değil numarasıyla seçilir.
      if (madde === 'Plan seçenekleri') expect([...within(d).getByRole<HTMLSelectElement>('combobox', { name: 'Teklif iş emri' }).options].map((x) => x.text)).toContain('ORN-10');
      fireEvent.keyDown(d, { key: 'Escape' }); await waitFor(() => { expect(screen.queryByRole('dialog', { name: madde })).toBeNull(); }, BEKLE);
    }
  }, 30000);

  it('açık ayrıntının emirleri bitince ayrıntı kapanır ve söylenir', async () => {
    const { kaynak: k } = kur(); genisYap(); ac('/plan/siparisler'); await sayfa();
    fireEvent.click(within(satirlar()[0]!).getByRole('button', { name: 'ORN-SS-7' }));
    k.emirler = { orders: ISLER.map((x) => emir(x.id, `ORN-${x.id}`, x.id === '10' ? { status: 'tamam' } : {})), opStatus: {} };
    // Başka kişinin kaydı: düzenleyen satırındaki Yenile çalışmayı ve kaynağı yeniden okur.
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', (adres: string, istek?: RequestInit) => (adres === '/api/plan/planlama-calismasi/duzenleyen'
      ? Promise.resolve(new Response(JSON.stringify({ kisiId: 9, kisi: 'Örnek Kişi', zaman: new Date().toISOString(), surum: 5 }))) : asil(adres, istek)));
    fireEvent(document, new Event('visibilitychange'));
    fireEvent.click(await screen.findByRole('button', { name: 'Yenile' }, BEKLE));
    expect(await screen.findByText('ORN-SS-7 artık planda yok; ayrıntısı kapandı.', {}, BEKLE)).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: 'ORN-SS-7' })).toBeNull();
  }, 30000);
});
