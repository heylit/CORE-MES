import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { WidgetSecGovdesi, WidgetTercihiCevabi } from '#paylasilan/sozlesme/profil.ts';
import type { SiparisOzetiCevabi, TerminDagilimiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { HesapMaddesiBaglami, type HesapMaddesiDurumu } from '../../ortak/rota/ust-eylemler.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { depoBelleginiSifirla } from '../../ortak/veri/tercih-deposu.ts';
import { WIDGET_EYLEMI, WidgetEylemi } from './widget-tercihi.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const OZET: SiparisOzetiCevabi = { acikTeklif: 2, yaklasanTermin: 3, gecikenSiparis: 1, aylik: [{ ay: '2026-11', sayi: 9 }, { ay: '2026-12', sayi: 12 }] };
const TERMIN: TerminDagilimiCevabi = { araliklar: [{ aralik: 'gecikmis', sayi: 1 }, { aralik: '0-3', sayi: 2 }, { aralik: '4-7', sayi: 1 }, { aralik: '8-14', sayi: 4 }, { aralik: '15+', sayi: 6 }] };
const SATIS = ['sayfa.siparisler', 'siparisler.oku', 'siparisler.yaz'] as Kullanici['islemler'];
const satisci = (ek: Partial<Kullanici> = {}): Kullanici => ({ id: 7, ad: 'Deneme Satışçı', roller: ['satis'], islemler: SATIS, ...ek });

let tercih: WidgetTercihiCevabi;
let istekler: string[];
let yazilan: WidgetSecGovdesi[];
let cevaplar: Record<string, () => Response>;
let yazmaBekler: Promise<void>;
let madde: HesapMaddesiDurumu | null;

beforeEach(() => {
  tercih = { secim: null, tuslar: null, genis: [], acik: true, surum: 0 };
  istekler = []; yazilan = []; madde = null; yazmaBekler = Promise.resolve();
  cevaplar = { '/siparisler/ozet': () => json(200, OZET), '/siparisler/termin-dagilimi': () => json(200, TERMIN), '/profil/widgetlar': () => json(200, tercih) };
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '').split('?')[0] ?? '';
    if (secenek?.method === 'POST') {
      const govde = JSON.parse(String(secenek.body)) as WidgetSecGovdesi;
      yazilan.push(govde);
      await yazmaBekler;
      if (govde.surum !== tercih.surum) return json(409, { kod: 'SURUM_CAKISMASI', mesaj: 'Kayıt değişti.' });
      tercih = { ...govde, acik: govde.acik ?? tercih.acik, surum: tercih.surum + 1 };
      return json(200, tercih);
    }
    istekler.push(yol);
    return cevaplar[yol]?.() ?? json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); depoBelleginiSifirla(); });

const Adres = () => <output>{useLocation().pathname + useLocation().search + useLocation().hash}</output>;
function ac(kullanici: Kullanici = satisci(), yol = '/siparisler', acmaIstegi = 0) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(['oturum'], kullanici);
  cevaplar['/oturum'] = () => json(200, { kullanici });
  const yaz = (_: string, d: HesapMaddesiDurumu | null) => { madde = d ?? madde; };
  const agac = (istek: number) => (
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[yol]}>
      <HesapMaddesiBaglami.Provider value={yaz}><WidgetEylemi acmaIstegi={istek} /></HesapMaddesiBaglami.Provider><Adres />
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>
  );
  const r = render(agac(acmaIstegi));
  return { istemci, menudenBas: (n: number) => { r.rerender(agac(n)); } };
}
const seridiAc = async () => { fireEvent.click(await screen.findByRole('button', { name: /Widget panelini aç/ })); return screen.findByRole('region', { name: 'Widget paneli' }); };
const panelYok = () => { expect(screen.queryByRole('region', { name: /^Widget/ })).toBeNull(); };
const adlar = (p: HTMLElement) => within(p).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
const duzenle = (p: HTMLElement) => { fireEvent.click(within(p).getByRole('button', { name: 'Düzenle' })); };

describe('widget paneli', () => {
  it('satışçıda rolünün dizilimi ve tuşları gelir; tuş formun adresine gider', async () => {
    ac();
    const p = await seridiAc();
    await within(p).findByText('siparişin termini geçti', { exact: false });
    expect(adlar(p)).toEqual(['Bugün dikkat', 'Terminler', 'Bu ay sipariş']);
    const tuslar = within(within(p).getByRole('group', { name: 'Pratik tuşlar' })).getAllByRole('link');
    expect(tuslar.map((t) => t.textContent)).toEqual(['Yeni sipariş', 'Yeni teklif', 'Revizyonlar']);
    expect(within(p).getByLabelText('15 gün ve sonrası: 6').textContent).toBe('615+ gün');
    fireEvent.click(tuslar[0]!);
    expect(screen.getByRole('status', { name: '' }).textContent).toBe('/siparisler?yeni=1');
    expect(yazilan).toEqual([]);
  });

  it('yalnız operatör: hazır dizilimi terminal widget\'ıdır, kayıtta başkası dursa da çizilmez, eklenemez; ikinci rol öteki panoları da açar (5645 T5)', async () => {
    tercih = { secim: ['mini-stok', 'mini-uretim-terminali'], tuslar: ['stok-mal-kabul'], genis: [], acik: true, surum: 1 };
    const islemler = ['arkon.operator', 'sayfa.uretim-terminali', 'sayfa.stok', 'stok.giris', 'plan.oku'] as Kullanici['islemler'];
    ac(satisci({ roller: ['operator'], islemler }));
    let p = await seridiAc();
    expect(adlar(p)).toEqual(['Çalışan işlerim']);
    duzenle(p);
    expect(within(p).queryByRole('button', { name: /: ekle$/ })).toBeNull();
    expect(istekler.filter((i) => i.startsWith('/stok') || i.startsWith('/plan'))).toEqual([]);
    cleanup(); localStorage.clear(); depoBelleginiSifirla();
    tercih = { secim: null, tuslar: null, genis: [], acik: true, surum: 1 };
    ac(satisci({ roller: ['operator', 'planlama_proje'], islemler }));
    p = await seridiAc();
    expect(adlar(p)).toEqual(expect.arrayContaining(['Çalışan işlerim', 'Planlama işleri']));
  });

  it('kapalı şeritte yalnız üç widget okunur (T11)', async () => {
    tercih = { secim: ['siparisler-aylik-olcu', 'mini-stok', 'stok-kritik-olcu', 'stok-istek-olcu', 'siparisler-termin-grafik'], tuslar: null, genis: [], acik: true, surum: 1 };
    ac(satisci({ islemler: [...SATIS, 'sayfa.stok', 'stok.transfer'] }));
    await screen.findByRole('region', { name: 'Widget şeridi' });
    await waitFor(() => { expect(istekler).toContain('/stok/ozet'); });
    expect(new Set(istekler)).toEqual(new Set(['/profil/widgetlar', '/siparisler/ozet', '/stok/panel', '/stok/ozet']));
  });

  it('yetkisi olmayan widget ve tuş seçimde kayıtlıysa çizilmez, istenmez, eklenebilirde görünmez; yazınca kayıtta kalır (T2, P2)', async () => {
    tercih = { secim: ['stok-kritik-olcu', 'siparisler-aylik-olcu', 'kalkmis-widget'], tuslar: ['stok-mal-kabul', 'siparis-yeni'], genis: [], acik: true, surum: 4 };
    ac();
    const p = await seridiAc();
    expect(adlar(p)).toEqual(['Bu ay sipariş']);
    duzenle(p);
    expect(within(p).queryByText('Kritik stok')).toBeNull();
    expect(within(p).queryByText('Mal kabul')).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Terminler: ekle' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    expect(yazilan[0]).toEqual({ secim: ['siparisler-aylik-olcu', 'siparisler-termin-grafik', 'stok-kritik-olcu'], tuslar: ['stok-mal-kabul', 'siparis-yeni'], genis: ['siparisler-termin-grafik'], acik: true, surum: 4 });
    expect(istekler.filter((i) => i.startsWith('/stok'))).toEqual([]);
  });

  it('art arda düzenleme sırayla yazılır, her yazım bir öncekinin sürümünü taşır (T3)', async () => {
    let yaziyiBirak = () => {};
    yazmaBekler = new Promise<void>((r) => { yaziyiBirak = r; });
    ac();
    const p = await seridiAc();
    duzenle(p);
    // Sunucu ilk cevabı geciktirirken basılır: ekran beklemez, sıradaki yazım cevabın sürümünü bekler.
    fireEvent.click(within(p).getByRole('button', { name: 'Bu ay sipariş: öne al' }));
    await waitFor(() => { expect(adlar(p)[1]).toBe('Bu ay sipariş'); });
    fireEvent.click(within(p).getByRole('button', { name: 'Bugün dikkat: çıkar' }));
    await waitFor(() => { expect(adlar(p).slice(0, 2)).toEqual(['Bu ay sipariş', 'Terminler']); });
    fireEvent.click(within(p).getByRole('button', { name: 'Bu ay sipariş: genişlet' }));
    expect(yazilan).toHaveLength(1);
    yaziyiBirak();
    await waitFor(() => { expect(tercih.genis).toContain('siparisler-aylik-olcu'); });
    expect(yazilan.map((y) => y.surum)).toEqual(yazilan.map((_, i) => i));
    expect(tercih.secim).toEqual(['siparisler-aylik-olcu', 'siparisler-termin-grafik']);
  });

  it('ilk cevap gelince ikinci basış ekranda geri gitmez; üçüncü basış ikincinin üstüne yazılır', async () => {
    const birak: (() => void)[] = [];
    const beklet = () => { yazmaBekler = new Promise<void>((r) => { birak.push(r); }); };
    beklet();
    ac();
    const p = await seridiAc();
    duzenle(p);
    fireEvent.click(within(p).getByRole('button', { name: 'Bu ay sipariş: öne al' }));
    await waitFor(() => { expect(yazilan).toHaveLength(1); });
    fireEvent.click(within(p).getByRole('button', { name: 'Bugün dikkat: çıkar' }));
    await waitFor(() => { expect(adlar(p)).not.toContain('Bugün dikkat'); });
    beklet();
    birak[0]?.();
    await waitFor(() => { expect(yazilan).toHaveLength(2); });
    // Ekranın yeniden çizilmesine süre verilir: eski hâl gelecekse şimdi gelirdi.
    await act(async () => { await new Promise((r) => { setTimeout(r, 30); }); });
    expect(adlar(p)).not.toContain('Bugün dikkat');
    fireEvent.click(within(p).getByRole('button', { name: 'Bu ay sipariş: genişlet' }));
    yazmaBekler = Promise.resolve();
    birak[1]?.();
    await waitFor(() => { expect(tercih.surum).toBe(3); });
    expect(tercih.secim).toEqual(['siparisler-aylik-olcu', 'siparisler-termin-grafik']);
  });

  it('kapalı sayfanın widget\'ı ve tuşu çizilmez, ucu istenmez', async () => {
    tercih = { secim: ['stok-kritik-olcu', 'siparisler-aylik-olcu'], tuslar: ['siparis-yeni', 'teklif-yeni'], genis: [], acik: true, surum: 1 };
    const kisi = satisci({ islemler: [...SATIS, 'sayfa.stok'] as Kullanici['islemler'] });
    const { istemci } = ac(kisi, '/profil');
    const p = await seridiAc();
    expect(adlar(p)).toEqual(['Kritik stok', 'Bu ay sipariş']);
    expect(within(p).getByRole('group', { name: 'Pratik tuşlar' }).querySelectorAll('a')).toHaveLength(2);
    istekler = [];
    act(() => { istemci.setQueryData(anahtarlar.kapaliSayfalar, { kapali: ['/stok', '/siparisler'] }); });
    await waitFor(() => { expect(adlar(p)).not.toContain('Kritik stok'); });
    expect(within(p).queryByRole('group', { name: 'Pratik tuşlar' })).toBeNull();
    expect(istekler.filter((i) => i.startsWith('/stok'))).toEqual([]);
  });

  it('başka cihazda değişen seçim ezilmez: güncel hâli gelir ve söylenir (T4)', async () => {
    ac();
    const p = await seridiAc();
    tercih = { secim: ['siparisler-aylik-olcu'], tuslar: null, genis: [], acik: true, surum: 3 };
    duzenle(p);
    fireEvent.click(within(p).getByRole('button', { name: 'Terminler: çıkar' }));
    expect(await screen.findByText(/başka bir cihazda değişti/)).toBeTruthy();
    await waitFor(() => { expect(within(p).queryByRole('button', { name: 'Terminler: çıkar' })).toBeNull(); });
    expect(within(p).queryByRole('button', { name: 'Bugün dikkat: çıkar' })).toBeNull();
    expect(tercih.surum).toBe(3);
  });

  it('altı tuş varken ekleme düğmesi yoktur (P5)', async () => {
    tercih = { secim: null, tuslar: ['siparis-yeni', 'teklif-yeni', 'teklif-revizyon', 'satin-alma-teklifler', 'satin-alma-talep-ac'], genis: [], acik: true, surum: 1 };
    ac(satisci({ roller: ['satis', 'satin_alma'], islemler: [...SATIS, 'siparisler.onayla', 'satin-alma.oku', 'sayfa.satin-alma', 'satin-alma.talep-ac', 'sayfa.taleplerim'] }));
    const p = await seridiAc();
    duzenle(p);
    expect(within(p).getAllByRole('button', { name: /tuş ekle/ }).length).toBeGreaterThan(1);
    fireEvent.click(within(p).getByRole('button', { name: 'Sipariş onayı: tuş ekle' }));
    await waitFor(() => { expect(tercih.tuslar).toHaveLength(6); });
    expect(within(p).queryByRole('button', { name: /tuş ekle/ })).toBeNull();
    expect(within(p).getByRole('button', { name: 'Yeni sipariş: çıkar' })).toBeTruthy();
  });

  it('hepsini çıkaran kişide boş panel ve ekleme yolu kalır; hazır dizilime dönülür', async () => {
    tercih = { secim: [], tuslar: [], genis: [], acik: true, surum: 2 };
    ac();
    const p = await seridiAc();
    expect(within(p).queryAllByRole('heading', { level: 3 })).toEqual([]);
    fireEvent.click(within(p).getByRole('button', { name: 'Widget ekleyin' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Hazır dizilime dön' }));
    await waitFor(() => { expect(tercih).toEqual({ secim: null, tuslar: null, genis: [], acik: true, surum: 3 }); });
    expect(adlar(p).slice(0, 3)).toEqual(['Bugün dikkat', 'Terminler', 'Bu ay sipariş']);
  });

  it('kaynak düşerse son değer kalır, yenilenemediği ve saati yazılır (T15)', async () => {
    tercih = { secim: ['siparisler-aylik-olcu'], tuslar: [], genis: [], acik: true, surum: 1 };
    const { istemci } = ac();
    const p = await seridiAc();
    await within(p).findByText('12');
    cevaplar['/siparisler/ozet'] = () => json(500, { kod: 'IC_HATA', mesaj: 'Sunucu hatası.' });
    await istemci.invalidateQueries({ queryKey: ['siparisler'] });
    window.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect((await within(p).findByRole('status')).textContent).toMatch(/Yenilenemedi, son değer \d\d:\d\d/);
    expect(within(p).getByText('12')).toBeTruthy();
  });

  it('ayar kapalıysa ya da okunamadıysa panel ve şerit çizilmez, kısayol çalışmaz, özet istenmez; madde ayara götürür (5645 T1, T12)', async () => {
    for (const cevap of [() => json(200, { ...tercih, acik: false }), () => json(500, { kod: 'IC_HATA', mesaj: 'Sunucu hatası.' })]) {
      cevaplar['/profil/widgetlar'] = cevap;
      const { menudenBas } = ac();
      await waitFor(() => { expect(madde).toEqual({ gizli: false, baslik: 'Widget ayarı' }); });
      fireEvent.keyDown(window, { code: 'KeyW', key: 'w', altKey: true });
      await new Promise((r) => { setTimeout(r, 20); });
      panelYok();
      expect(istekler.filter((i) => i !== '/profil/widgetlar' && i !== '/kapali-sayfalar' && i !== '/oturum')).toEqual([]);
      menudenBas(1);
      await waitFor(() => { expect(screen.getByRole('status', { name: '' }).textContent).toBe('/profil#widget-ayari'); });
      cleanup(); madde = null;
    }
  });

  it.each([
    ['Arkon rolü olmayan operatör (5645 T4)', satisci({ roller: ['operator'], islemler: ['sayfa.stok', 'sayfa.uretim-terminali'] }), '/siparisler'],
    ['sınırlı hesap (K1)', satisci({ sinirli: { bitis: '2027-01-31', taahhut: true } }), '/siparisler'],
    ['firma kişisi', satisci({ disIzleyici: true }), '/siparisler'],
    ['telefon profilli cihaz (K1)', satisci({ cihazProfili: 'telefon' }), '/siparisler'],
    ['yetkisiz kişi', satisci({ islemler: [] }), '/siparisler'],
    ['Ana sayfa (T16)', satisci(), '/'],
    ['Üretim Terminali (T16)', satisci(), '/uretim-terminali'],
  ])('%s: panel ve şerit çizilmez, özet istenmez, menüde madde yoktur', async (_, kullanici, yol) => {
    ac(kullanici, yol);
    await waitFor(() => { expect(madde?.gizli).toBe(true); });
    await new Promise((r) => { setTimeout(r, 20); });
    panelYok();
    expect(istekler.filter((i) => i !== '/profil/widgetlar' && i !== '/kapali-sayfalar' && i !== '/oturum')).toEqual([]);
  });

  it('Alt W açar ve küçültür; yazı alanında ve açık pencere varken çalışmaz; Esc küçültür', async () => {
    ac();
    await screen.findByRole('region', { name: 'Widget şeridi' });
    const altW = (hedef: Element | Window = window) => { fireEvent.keyDown(hedef, { code: 'KeyW', key: 'w', altKey: true }); };
    const alan = document.body.appendChild(document.createElement('input'));
    altW(alan);
    expect(screen.queryByRole('region', { name: 'Widget paneli' })).toBeNull();
    alan.remove();
    const pencere = document.body.appendChild(document.createElement('div'));
    pencere.setAttribute('aria-modal', 'true');
    altW();
    expect(screen.queryByRole('region', { name: 'Widget paneli' })).toBeNull();
    pencere.remove();
    altW();
    const p = screen.getByRole('region', { name: 'Widget paneli' });
    expect(document.activeElement).toBe(p);
    fireEvent.keyDown(p, { key: 'Escape' });
    expect(screen.getByRole('region', { name: 'Widget şeridi' })).toBeTruthy();
    expect(document.activeElement?.textContent).toContain('Widget panelini aç');
  });

  it('Kokpit\'te şerit yoktur, panel hesap menüsünden açılır; menü öteki sayfalarda gizler', async () => {
    const kokpit = ac(satisci(), '/plan');
    await waitFor(() => { expect(madde).toEqual({ gizli: false, baslik: 'Widget panelini göster' }); });
    panelYok();
    kokpit.menudenBas(1);
    expect(await screen.findByRole('region', { name: 'Widget paneli' })).toBeTruthy();
    cleanup(); localStorage.clear(); depoBelleginiSifirla();
    const sayfa = ac();
    await screen.findByRole('region', { name: 'Widget şeridi' });
    sayfa.menudenBas(1);
    await waitFor(() => { panelYok(); });
    expect(madde?.baslik).toBe('Widget panelini göster');
  });

  it('hesap menüsündeki maddenin anahtarı eylemin anahtarıdır', () => { expect(WIDGET_EYLEMI).toBe('widget-paneli'); });
});
