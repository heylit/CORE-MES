import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { GoturulecekIstek, OkutCozCevabi, SepetSatiri, Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { fasonIsi } from './depo-karti-ornek.ts';
import { izli } from './takip-ornek.ts';
import { json, kontrolKutusu, kontrolSatirlari, onayla, ornekTeslim, sunucuKur, type Istek } from './test-ortak.tsx';
import { ustEylemler } from './ust-eylem.tsx';

// 4868 depocunun iki listesi. Veriler uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const DEPOCU: Kullanici = { id: 5, ad: 'ORN Depocu', roller: ['depo'], islemler: ['stok.istek', 'stok.transfer'] };
const istek = (id: number, ek: Partial<Omit<GoturulecekIstek, 'takip'>> = {}): GoturulecekIstek => izli({
  id, no: `MI-${String(id)}`, kaynakKimligi: `orn:${String(id)}`, malzemeId: 900 + id, malzemeAd: `ORN Malzeme ${String(id)}`, miktar: '40', karsilanan: null, istasyonId: 4, istasyonAd: 'ORN Torna', uretimEmriId: null, aciklama: null,
  durum: 'acik', acilis: '2026-12-24T08:00:00Z', guncelleme: '2026-12-24T08:00:00Z', kisiAd: 'ORN Operatör', kapatanKisiAd: null, surum: 1, toplamaId: null, toplamaNo: null,
  kalan: '40', arabadakiler: [], oneriler: [{ konumId: 3, konumKod: 'A-01', partiId: 700 + id, partiEtiketi: `LT-${String(id)}`, miktar: '40' }], neden: null, red: null, ...ek,
});
const araba = (satirId: number, ek: Partial<GoturulecekIstek['arabadakiler'][number]> = {}) => ({ satirId, kisiId: 5, kisiAd: 'ORN Depocu', benim: true, miktar: '40', eklenme: '2026-12-24T09:00:00Z', konumKod: 'A-01', partiId: 701, partiEtiketi: 'LT-1', ...ek });
const arabada = (id: number, satirId: number, ek: Partial<GoturulecekIstek> = {}) => istek(id, { kalan: '0', oneriler: [], arabadakiler: [araba(satirId)], ...ek });
const satir = (id: number, istekId: number | null): SepetSatiri => ({ id, malzemeId: 901, malzemeAd: 'ORN Malzeme 1', malzemeKod: 'ORN-901', kaynakKonumId: 3, kaynakKonumKod: 'A-01', partiId: 701, partiEtiketi: 'LT-1', miktar: '40', mevcut: '400', eklenme: '2026-12-24T09:00:00Z', istekId });
const lot = (id: number): OkutCozCevabi => ({ tur: 'malzeme', malzeme: { id: 900 + id, kod: `ORN-${String(900 + id)}`, ad: `ORN Malzeme ${String(id)}`, birim: 'adet' }, parti: { id: 700 + id, etiket: `LT-${String(id)}` },
  yerler: [{ konumId: 3, kod: 'A-01', ad: null, tur: 'raf_gozu', istasyonId: null, partiId: 700 + id, partiEtiketi: `LT-${String(id)}`, statuId: null, miktar: '400' }] });
const ist = (istasyonId: number, ad: string): OkutCozCevabi => ({ tur: 'yer', yer: { konumId: 40 + istasyonId, kod: `IST-${String(istasyonId)}`, ad, tur: 'istasyon', istasyonId }, satirlar: null });
const KODLAR: Record<string, OkutCozCevabi> = { 'PRT:1': lot(1), 'PRT:2': lot(2), 'PRT:9': lot(9), 'LOC:IST-4': ist(4, 'ORN Torna'), 'LOC:IST-6': ist(6, 'ORN Montaj') };
const GELEN: Teslim = ornekTeslim({ id: 41, no: 'TS-41', malzemeAd: 'ORN Artan', miktar: '6', kaynak: { konumId: 40, kod: 'IST-4', ad: 'ORN Torna', istasyonId: 4 }, hedef: { konumId: 5, kod: 'KABUL', ad: 'Mal kabul', istasyonId: null } });
const KUTU: TeslimKutusuCevabi = { gelenler: [GELEN], gonderdiklerim: [], isteklerim: [], istasyonlar: [], hedefIstasyonlar: [{ id: 4, kod: 'T1', ad: 'ORN Torna' }], depoKonumlari: [{ id: 5, kod: 'KABUL', ad: 'Mal kabul' }], araAlanlar: [], buradakiIstasyonId: null, harita: null, zemin: null };

type Yollar = Parameters<typeof sunucuKur>[1];
interface Hal { istekler: GoturulecekIstek[]; sepet?: SepetSatiri[]; yolda?: number; gizli?: number; kisi?: Kullanici }
let tazele: () => Promise<void> = () => Promise.resolve();
let adres = '';
function AdresIzle() { const y = useLocation(); adres = y.pathname + y.search; return null; }
async function paneliAc(hal: Hal, ek: Yollar = {}, sayfa = '/'): Promise<{ istekler: Istek[]; panel: HTMLElement }> {
  const istekler = sunucuKur(hal.kisi ?? DEPOCU, {
    'GET /stok/teslim-kutusu/sayac': () => json(200, { gelen: 1 }),
    'GET /stok/teslim-kutusu': () => json(200, KUTU),
    'GET /stok/teslim-kutusu/son-islemlerim': () => json(200, { islemler: [] }),
    'GET /stok/goturulecekler': () => json(200, { istekler: hal.istekler, yolda: hal.yolda ?? 0, gizli: hal.gizli ?? 0 }),
    'GET /stok/sepet': () => json(200, { satirlar: hal.sepet ?? [] }),
    ...Object.fromEntries(Object.entries({ ...KODLAR, 'TS:41': { tur: 'teslim', teslim: GELEN } as unknown as OkutCozCevabi }).map(([kod, c]) => [`GET /stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`, () => json(200, c)])),
    'POST /stok/sepet/satir-ekle': () => json(200, { satirlar: [] }),
    'POST /stok/sepet/gonder': (g) => json(200, { teslimler: (g as { satirlar: { satirId: number }[] }).satirlar.map((s) => ({ satirId: s.satirId, teslimNo: 'TS-9' })), kalanlar: [] }),
    ...ek,
  });
  const Dugme = ustEylemler[0]!.dugme;
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  tazele = async () => { await act(async () => { await istemci.invalidateQueries(); }); };
  render(<QueryClientProvider client={istemci}><MemoryRouter initialEntries={[sayfa]}><AdresIzle /><BildirimSaglayici><Dugme /></BildirimSaglayici></MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
  const panel = await screen.findByRole('dialog', { name: 'Okut' });
  return { istekler, panel };
}
async function ac(hal: Hal, ek: Yollar = {}, sayfa?: string): Promise<{ istekler: Istek[]; panel: HTMLElement }> {
  const c = await paneliAc(hal, ek, sayfa);
  await within(c.panel).findByRole('button', { name: /^Götürülecek/ });
  await waitFor(() => expect(c.istekler.some((i) => i.yol === '/stok/goturulecekler')).toBe(true));
  return c;
}
const okut = (panel: HTMLElement, kod: string) => {
  fireEvent.change(within(panel).getAllByLabelText(/^Kod/)[0]!, { target: { value: kod } });
  fireEvent.click(within(panel).getAllByRole('button', { name: 'Bul' })[0]!);
};
// El okuyucu klavye gibi yazar; kutu açıkken panelin kutusuna değil sayfaya düşer.
const elOkuyucu = (kod: string) => { for (const key of [...kod, 'Enter']) fireEvent.keyDown(document.body, { key }); };
const yazilan = (i: Istek[], yol: string) => i.filter((x) => x.yontem === 'POST' && x.yol === yol).map((x) => x.govde);
const yaz = (i: Istek[]) => i.filter((x) => x.yontem === 'POST');
const yazdi = (metin: string | RegExp) => waitFor(() => { expect(screen.getAllByText(metin).length).toBeGreaterThan(0); });

describe('4868 depocu: Götürülecek', () => {
  // Okut her sayfanın üstünde açılır: listenin araması arkadaki sayfanın adresini okumaz, ona yazmaz (5237).
  it('arkadaki sayfada arama varken liste tam açılır; burada arayınca sayfanın adresi değişmez', async () => {
    const { panel } = await ac({ istekler: [istek(1), istek(2), istek(3)] }, {}, '/uretim-emirleri?ara=ORN-UE-7');
    expect(await within(panel).findAllByRole('button', { name: /^Sepete al/ })).toHaveLength(3);
    const ara = within(panel).getByRole('searchbox', { name: 'Ara' }) as HTMLInputElement;
    expect(ara.value).toBe('');
    fireEvent.change(ara, { target: { value: 'Malzeme 2' } });
    expect(within(panel).getAllByRole('button', { name: /^Sepete al/ })).toHaveLength(1);
    expect(adres).toBe('/uretim-emirleri?ara=ORN-UE-7');
  });

  it('panel kendiliğinden Götürülecek ile açılır; altta dört düğme, istekler istasyona göre ve isteyenle', async () => {
    const { panel } = await ac({ istekler: [istek(1), istek(2, { istasyonId: 6, istasyonAd: 'ORN Montaj' }), istek(3)], yolda: 2, gizli: 5 });
    const liste = await within(panel).findByRole('region', { name: 'Götürülecek' });
    const torna = await within(liste).findByRole('region', { name: 'ORN Torna' });
    expect(within(torna).getAllByRole('button', { name: /^Sepete al/ })).toHaveLength(2);
    expect(within(liste).getByRole('region', { name: 'ORN Montaj' })).toBeTruthy();
    expect(within(torna).getByRole('button', { name: /^ORN Malzeme 1, .*Ayrıntı$/ })).toBeTruthy();
    expect(liste.textContent).toContain('2 isteğin tamamı yolda.');
    expect(liste.textContent).toContain('5 istek daha var.');
    const nav = within(panel).getByRole('navigation', { name: 'Okut görünümleri' });
    expect(within(nav).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([expect.stringMatching(/^Götürülecek.*8/), expect.stringMatching(/^Gelecek.*1/), 'Okut', expect.stringMatching(/^Takip/)]);
  });

  it('lot okutulunca istenen kadar arabaya girer, kutu sormaz', async () => {
    const { istekler, panel } = await ac({ istekler: [istek(1, { kalan: '25', miktar: '40' })] });
    await within(panel).findByRole('button', { name: /^Sepete al/ });
    okut(panel, 'PRT:1');
    await waitFor(() => expect(yazilan(istekler, '/stok/sepet/satir-ekle')).toEqual([{ malzemeId: 901, miktar: '25', kaynakKonumId: 3, partiId: 701, istekId: 1 }]));
    expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull();
    await yazdi(/Sepette: ORN Malzeme 1 25 → ORN Torna/);
  });

  it('düğmeyle alınan satır önerilen gözü ve lotu taşır; sunucunun reddi söylenir', async () => {
    const { istekler, panel } = await ac({ istekler: [istek(1)] }, { 'POST /stok/sepet/satir-ekle': () => json(400, { kod: 'DOGRULAMA', mesaj: 'Sepette: ORN Diğer 40. Götürülecek kalmadı.' }) });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Sepete al: ORN Malzeme 1, 40, A-01' }));
    await waitFor(() => expect(yazilan(istekler, '/stok/sepet/satir-ekle')).toEqual([{ malzemeId: 901, miktar: '40', kaynakKonumId: 3, partiId: 701, istekId: 1 }]));
    await yazdi(/Götürülecek kalmadı/);
  });

  it('P4: malzemeyi iki yer istiyorsa hangisi için olduğu sorulur; pencere açıkken okutulan işlenmez', async () => {
    const { istekler, panel } = await ac({ istekler: [istek(1), istek(2, { malzemeId: 901, malzemeAd: 'ORN Malzeme 1', istasyonId: 6, istasyonAd: 'ORN Montaj', miktar: '10', kalan: '10' })] });
    await within(panel).findAllByRole('button', { name: /^Sepete al/ });
    okut(panel, 'PRT:1');
    const secim = await screen.findByRole('dialog', { name: 'ORN Malzeme 1: hangi istek için?' });
    expect(yaz(istekler)).toEqual([]);
    okut(panel, 'PRT:9');
    await yazdi(/İşlenmedi: önce açık pencereyi bitir\./);
    fireEvent.click(within(secim).getByRole('button', { name: /^ORN Montaj · 10/ }));
    await waitFor(() => expect(yazilan(istekler, '/stok/sepet/satir-ekle')).toEqual([expect.objectContaining({ istekId: 2, miktar: '10' })]));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /hangi istek/ })).toBeNull());
  });

  it('istenmeyen ve zaten arabada olan malzeme yazılmaz, nedeni söylenir', async () => {
    const { istekler, panel } = await ac({ istekler: [arabada(1, 50)] });
    await within(panel).findByRole('button', { name: /^ORN Torna: sepetteki 1 kalemi bırak/ });
    okut(panel, 'PRT:9'); await yazdi(/bu malzemeyi isteyen yok/);
    okut(panel, 'PRT:1'); await yazdi(/ORN Malzeme 1 zaten sepetinde; sayısı değişmedi\./);
    expect(yaz(istekler)).toEqual([]);
  });
});

describe('4868 depocu: Bırak', () => {
  it('istasyon etiketi yalnız o istasyonun arabadakilerini sorar; aynı etiketin tekrarı onay değildir, EVET kartı yazar', async () => {
    const { istekler, panel } = await ac({ istekler: [arabada(1, 50), arabada(2, 51, { istasyonId: 6, istasyonAd: 'ORN Montaj' }), istek(3),
      istek(4, { kalan: '0', oneriler: [], arabadakiler: [araba(54, { kisiId: 8, kisiAd: 'ORN Diğer', benim: false })] })] });
    await within(panel).findByRole('button', { name: /^ORN Torna: sepetteki 1 / });
    okut(panel, 'LOC:IST-4');
    const kutu = await kontrolKutusu();
    expect(kontrolSatirlari(kutu).map((s) => [s[0], s[3]])).toEqual([['ORN Malzeme 1', expect.stringContaining('ORN Torna')]]);
    expect(kutu.textContent).toContain('EVET kartını okut');
    elOkuyucu('LOC:IST-4');
    await yazdi(/Kutuyu bu etiket açtı/);
    expect(yaz(istekler)).toEqual([]);
    elOkuyucu('CMD:EVET');
    await waitFor(() => expect(yazilan(istekler, '/stok/sepet/gonder')).toEqual([{ satirlar: [{ satirId: 50, miktar: '40' }], kaynakKimligi: expect.any(String) }]));
    await yazdi('1 kalem bırakıldı, yolda.');
  });

  it('P7: arabada o istasyona malzeme yoksa kutu açılmaz; başka istasyonun etiketi açık kutuyu onaylamaz', async () => {
    const { istekler, panel } = await ac({ istekler: [arabada(1, 50)] });
    const birak = await within(panel).findByRole('button', { name: /^ORN Torna: sepetteki/ });
    okut(panel, 'LOC:IST-6'); await yazdi(/sepetinde bu istasyona malzeme yok/);
    expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull();
    fireEvent.click(birak);
    const kutu = await kontrolKutusu();
    expect(kutu.textContent).toContain('ORN Torna yer etiketini okut');
    elOkuyucu('LOC:IST-6');
    await waitFor(() => expect(within(kutu).getByRole('alert').textContent).toMatch(/ORN Torna/));
    expect(yaz(istekler)).toEqual([]);
    // Kutuyu düğme açtıysa istasyonun etiketi yeri doğrular ve yazar.
    elOkuyucu('LOC:IST-4');
    await waitFor(() => expect(yazilan(istekler, '/stok/sepet/gonder')).toHaveLength(1));
  });

  it('5279: başka iş için getirilmişse sorar; onaylanınca aynı satır onayla gider ve sonucu söylenir', async () => {
    const neden = "Bu malzemenin 40'ı UE-ORN-71 için getirildi. Gönderirseniz o iş eksik kalır.";
    const { istekler, panel } = await ac({ istekler: [arabada(1, 50)] }, {
      'POST /stok/sepet/gonder': (g) => ((g as { satirlar: { baskaIsOnayi?: unknown }[] }).satirlar[0]!.baskaIsOnayi === undefined
        ? json(200, { teslimler: [], kalanlar: [{ satirId: 50, neden, baskaIs: [{ uretimEmriId: 71, emirNo: 'UE-ORN-71', miktar: '40', birim: 'adet' }] }] })
        : json(200, { teslimler: [{ satirId: 50, teslimNo: 'TS-9' }], kalanlar: [] })),
    });
    fireEvent.click(await within(panel).findByRole('button', { name: /^ORN Torna: sepetteki/ }));
    await kontrolKutusu();
    await onayla();
    const soru = await screen.findByRole('dialog', { name: 'Başka işin malzemesi' });
    expect(within(soru).getByText(neden)).toBeTruthy();
    fireEvent.click(within(soru).getByRole('button', { name: 'Yine de gönder' }));
    await yazdi('1 kalem bırakıldı, yolda.');
    const [ilk, ikinci] = yazilan(istekler, '/stok/sepet/gonder') as { satirlar: object[] }[];
    expect(ikinci).toEqual({ ...ilk, satirlar: [{ ...ilk!.satirlar[0], baskaIsOnayi: [{ uretimEmriId: 71, miktar: '40' }] }] });
  });

  it('azı bırakılır, kalanı arabada kalır; fazlası yazılamaz', async () => {
    const { istekler, panel } = await ac({ istekler: [arabada(1, 50)] });
    fireEvent.click(await within(panel).findByRole('button', { name: /^ORN Torna: sepetteki/ }));
    const kutu = await kontrolKutusu();
    fireEvent.change(within(kutu).getByRole('textbox'), { target: { value: '41' } });
    await onayla();
    expect(yaz(istekler)).toEqual([]);
    fireEvent.change(within(kutu).getByRole('textbox'), { target: { value: '15' } });
    expect(kutu.textContent).toContain('25 sepetinde kalır.');
    await onayla();
    await waitFor(() => expect(yazilan(istekler, '/stok/sepet/gonder')).toEqual([{ satirlar: [{ satirId: 50, miktar: '15' }], kaynakKimligi: expect.any(String) }]));
  });

  it('bırakılamayan satırın nedeni kutuda yazar, bırakıldı denmez', async () => {
    const { panel } = await ac({ istekler: [arabada(1, 50)] }, { 'POST /stok/sepet/gonder': () => json(200, { teslimler: [], kalanlar: [{ satirId: 50, neden: 'Başkası bu isteğe 30 gönderdi; en çok 10 bırakılır.' }] }) });
    fireEvent.click(await within(panel).findByRole('button', { name: /^ORN Torna: sepetteki/ }));
    await kontrolKutusu(); await onayla();
    await waitFor(async () => expect((await kontrolKutusu()).textContent).toContain('en çok 10 bırakılır'));
    expect(screen.queryByText(/bırakıldı, yolda/)).toBeNull();
  });
});

describe('4868 depocu: arabadaki satır', () => {
  it('sayı değiştirilir (istenenden fazlası uyarır) ve arabadan çıkarılır', async () => {
    const { istekler, panel } = await ac({ istekler: [arabada(1, 50)] }, { 'POST /stok/sepet/satirlar/50/degistir': () => json(200, { satirlar: [] }), 'POST /stok/sepet/satirlar/50/sil': () => json(200, { satirlar: [] }) });
    fireEvent.click(await within(panel).findByRole('button', { name: /^Değiştir: ORN Malzeme 1/ }));
    const kutu = await kontrolKutusu();
    fireEvent.change(within(kutu).getByRole('textbox'), { target: { value: '55' } });
    expect(kutu.textContent).toContain('İstenen 40; fazlasını götürüyorsun.');
    await onayla('Sayıyı kaydet');
    await waitFor(() => expect(yazilan(istekler, '/stok/sepet/satirlar/50/degistir')).toEqual([{ miktar: '55' }]));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull());
    fireEvent.click(within(panel).getByRole('button', { name: /^Değiştir: ORN Malzeme 1/ }));
    fireEvent.click(within(await kontrolKutusu()).getByRole('button', { name: 'Sepetten çıkar' }));
    await waitFor(() => expect(yazilan(istekler, '/stok/sepet/satirlar/50/sil')).toHaveLength(1));
  });

  it('artı düğmesi istenene kadar gider; bırakırken arabadakinde durur', async () => {
    const { panel } = await ac({ istekler: [istek(1, { kalan: '20', oneriler: [], neden: 'ayrilmis', arabadakiler: [araba(50, { miktar: '20' })] })] });
    fireEvent.click(await within(panel).findByRole('button', { name: /^Değiştir: ORN Malzeme 1/ }));
    expect(within(await kontrolKutusu()).getByRole<HTMLButtonElement>('button', { name: 'Artır' }).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(within(panel).getByRole('button', { name: /^ORN Torna: sepetteki/ }));
    expect(within(await kontrolKutusu()).getByRole<HTMLButtonElement>('button', { name: 'Artır' }).disabled).toBe(true);
  });

  it('P2: başkasının sepetindeki kimde olduğuyla görünür, onayla devralınır; kalana indiyse artan söylenir', async () => {
    const baska = istek(1, { kalan: '0', oneriler: [], arabadakiler: [araba(50, { kisiId: 8, kisiAd: 'ORN Diğer', benim: false })] });
    const { istekler, panel } = await ac({ istekler: [baska] }, { 'POST /stok/sepet/satirlar/50/devral': () => json(200, { satirlar: [{ ...satir(50, 1), miktar: '10' }] }) });
    const dugme = await within(panel).findByRole('button', { name: /^Ben götüreyim: ORN Malzeme 1/ });
    expect(panel.textContent).toContain('ORN Diğer');
    expect(within(panel).queryByRole('button', { name: /^Değiştir/ })).toBeNull();
    fireEvent.click(dugme);
    expect(kontrolSatirlari(await kontrolKutusu())[0]![3]).toContain('ORN Diğer (sepeti)');
    await onayla('Ben götüreyim');
    await waitFor(() => expect(yazilan(istekler, '/stok/sepet/satirlar/50/devral')).toEqual([{ kisiId: 8 }]));
    await yazdi('10 artık senin sepetinde. 30 başka yoldan gitti; depoya geri koy.');
  });

  it('P5: isteği kapanan satır "Depoya geri koy"da durur; isteksiz kalemler sayıyla söylenir', async () => {
    const { istekler, panel } = await ac({ istekler: [], sepet: [satir(60, 7), satir(61, null)] }, { 'POST /stok/sepet/satirlar/60/sil': () => json(200, { satirlar: [] }) });
    const bosta = await within(panel).findByRole('region', { name: 'Depoya geri koy' });
    expect(within(bosta).getAllByRole('listitem')).toHaveLength(1);
    expect(panel.textContent).toContain('isteksiz 1 kalem daha var');
    fireEvent.click(within(bosta).getByRole('button', { name: /^Sepetten çıkar/ }));
    await waitFor(() => expect(yazilan(istekler, '/stok/sepet/satirlar/60/sil')).toHaveLength(1));
  });

  it('P16: yenilenince sıra bozulmaz; yeni istek sona gelir ve işaretlenir', async () => {
    const hal: Hal = { istekler: [istek(1), istek(2)] };
    const { panel } = await ac(hal);
    await within(panel).findAllByRole('button', { name: /^Sepete al/ });
    hal.istekler = [istek(3), istek(2), istek(1)];
    await tazele();
    await yazdi('1 yeni istek geldi; sona eklendi.');
    expect(within(panel).getAllByRole('button', { name: /^Sepete al/ }).map((b) => /ORN Malzeme \d/.exec(b.getAttribute('aria-label')!)![0])).toEqual(['ORN Malzeme 1', 'ORN Malzeme 2', 'ORN Malzeme 3']);
    expect(within(panel).getAllByText('Yeni')).toHaveLength(1);
  });

  it('reddedilen isteğin nedeni ve malın gözü; serbesti olmayan isteğin nedeni yazar', async () => {
    const { panel } = await ac({ istekler: [istek(1, { red: { neden: 'ORN yanlış lot', konumKod: 'A-01', miktar: '40' } }), istek(2, { oneriler: [], neden: 'stok-yok' })] });
    expect((await within(panel).findByText(/^Geri geldi/)).closest('li')!.textContent).toContain('Geri geldi (ORN yanlış lot): 40 adet malzemeyi A-01 gözüne koyun.');
    expect(within(panel).getAllByText(/^Stokta yok/).length).toBeGreaterThan(0);
    expect(within(panel).getAllByRole('button', { name: /^Sepete al/ })).toHaveLength(1);
  });
});

describe('4868 depocu: Gelecek ve Diğer', () => {
  it('Gelecek yalnız depoya gelenleri gösterir; teslim etiketi hangi listede olursa olsun alma kutusunu açar', async () => {
    const { istekler, panel } = await ac({ istekler: [] }, { 'POST /stok/teslimler/41/teslim-al': () => json(200, { teslim: { ...GELEN, durum: 'teslim' } }) });
    await within(panel).findByText('Götürülecek malzeme yok.');
    okut(panel, 'TS:41');
    expect((await kontrolKutusu()).textContent).toContain('ORN Artan');
    await onayla();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/teslimler/41/teslim-al')).toBe(true));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull());
    fireEvent.click(within(panel).getByRole('button', { name: /^Gelecek/ }));
    expect(await within(panel).findByRole('button', { name: 'Teslim al: ORN Artan, 6' })).toBeTruthy();
    expect(within(panel).queryByRole('region', { name: 'Götürülecek' })).toBeNull();
  });

  it('öteki yollar Okut\'un altındadır: isteksiz iste, üretim emrine verme ve benden istenenler', async () => {
    const { panel } = await ac({ istekler: [] });
    fireEvent.click(await within(panel).findByRole('button', { name: /^Okut/ }));
    for (const ad of ['Malzeme iste', 'Üretim emrine malzeme ver', 'Benden istenenler']) expect(await within(panel).findByRole('button', { name: ad })).toBeTruthy();
  });
});

describe('4868 depocu: liste okunamamışken ve araya girenler', () => {
  const HATA: Yollar = { 'GET /stok/goturulecekler': () => json(500, { kod: 'HATA', mesaj: 'ORN' }) };
  it('liste okunamayınca arabadaki satır "İstek kapandı" görünmez; istasyon ve lot etiketi işlenmez, nedeni söylenir', async () => {
    const { istekler, panel } = await ac({ istekler: [], sepet: [satir(60, 7)] }, HATA);
    await within(panel).findByText(/Liste okunamadı/);
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/sepet')).toBe(true));
    for (const kod of ['LOC:IST-4', 'PRT:1']) {
      okut(panel, kod);
      await waitFor(() => expect(istekler.some((i) => i.yol.includes(encodeURIComponent(kod)))).toBe(true));
      await yazdi(/İstek listesi okunamadı; okutma işlenmedi/);
    }
    expect(within(panel).queryByRole('region', { name: 'Depoya geri koy' })).toBeNull();
    expect(document.body.textContent).not.toMatch(/sepetinde bu istasyona malzeme yok/);
    expect(yaz(istekler)).toEqual([]);
  });

  it('araba listeden önce yenilenirse ya da liste sınırda kesildiyse satır kapanmış sayılmaz', async () => {
    const hal: Hal = { istekler: [istek(1)], sepet: [satir(50, 1)] };
    const { panel } = await ac(hal);
    await within(panel).findByRole('button', { name: /^Sepete al/ });
    await tazele();
    expect(within(panel).queryByRole('region', { name: 'Depoya geri koy' })).toBeNull();
    hal.sepet = [satir(50, 7)]; hal.gizli = 3; await tazele();
    expect(within(panel).queryByRole('region', { name: 'Depoya geri koy' })).toBeNull();
    hal.gizli = 0; await tazele();
    expect(await within(panel).findByRole('region', { name: 'Depoya geri koy' })).toBeTruthy();
  });

  it('kutuda okutmanın Enter\'ı odaktaki düğmeye geçmez', async () => {
    const { panel } = await ac({ istekler: [arabada(1, 50)] });
    fireEvent.click(await within(panel).findByRole('button', { name: /^ORN Torna: sepetteki/ }));
    const birak = within(await kontrolKutusu()).getByRole('button', { name: /^Bırak/ });
    birak.focus();
    for (const key of 'PRT:9') fireEvent.keyDown(birak, { key });
    expect(fireEvent.keyDown(birak, { key: 'Enter' })).toBe(false);
  });

  it('bağlantı kopunca arabaya alındı denmez; hazırlanmış istek lotla alınmaz', async () => {
    const { istekler, panel } = await ac({ istekler: [istek(1), istek(2, { durum: 'hazirlandi' })] }, { 'POST /stok/sepet/satir-ekle': () => { throw new TypeError('Failed to fetch'); } });
    await within(panel).findByRole('button', { name: /^Sepete al/ });
    okut(panel, 'PRT:2');
    await waitFor(() => expect(within(panel).getByRole('list', { name: 'Son okutmalar' }).textContent).toContain('PRT:2'));
    expect(yaz(istekler)).toEqual([]);
    okut(panel, 'PRT:1');
    await waitFor(() => { expect(screen.getAllByText(/Bağlantı yok: sepete alınmadı/).length).toBeGreaterThan(0); }, { timeout: 4000 });
  });

  it('gelenlerin hepsi tek kutuda sorulur', async () => {
    const { panel } = await ac({ istekler: [] }, { 'GET /stok/teslim-kutusu': () => json(200, { ...KUTU, gelenler: [GELEN, { ...GELEN, id: 42, no: 'TS-42', malzemeAd: 'ORN Artan 2' }] }) });
    fireEvent.click(await within(panel).findByRole('button', { name: /^Gelecek/ }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Gelenlerin hepsini al (2)' }));
    expect(kontrolSatirlari(await kontrolKutusu())).toHaveLength(2);
  });
});

describe('4868 depocu: açılış, kutunun kapanması ve pencereler', () => {
  it('kayıtlı modu olan depocu o modla açılır, Götürülecek bir dokunuştadır', async () => {
    localStorage.setItem('tmiv2.okut-modu', 'bilgi');
    const { panel } = await ac({ istekler: [istek(1)] });
    expect(within(panel).queryByRole('region', { name: 'Götürülecek' })).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: /^Götürülecek/ }));
    expect(await within(panel).findByRole('button', { name: /^Sepete al/ })).toBeTruthy();
  });

  it.each([
    ['yönetici', { roller: ['yonetici'] }], ['müdür', { roller: ['mudur'] }], ['müdürden kopyalanan rol', { roller: ['ozel_a_9'], gorunumRolleri: ['mudur'] }],
  ])('transfer yetkisi olan %s okuyucuyla açılır, Götürülecek bir dokunuştadır', async (_ad, rol) => {
    const { panel } = await ac({ istekler: [istek(1)], kisi: { ...DEPOCU, ...rol } });
    expect(within(panel).queryByRole('region', { name: 'Götürülecek' })).toBeNull();
    expect(within(panel).getByRole('button', { name: /^Mod: / })).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: /^Götürülecek/ }));
    expect(await within(panel).findByRole('button', { name: /^Sepete al/ })).toBeTruthy();
  });

  it.each([
    ['depodan kopyalanan rol', { roller: ['ozel_a_9'], gorunumRolleri: ['depo'] }], ['depocu ve müdür', { roller: ['mudur', 'depo'] }],
  ])('%s Götürülecek ile açılır', async (_ad, rol) => {
    const { panel } = await ac({ istekler: [istek(1)], kisi: { ...DEPOCU, ...rol } });
    expect(await within(panel).findByRole('region', { name: 'Götürülecek' })).toBeTruthy();
  });

  it('kutu okunurken okuyucu çizilmez; okunamazsa okuyucu açılır', async () => {
    let birak: (r: Response) => void = () => {};
    const { panel } = await paneliAc({ istekler: [istek(1)] }, { 'GET /stok/teslim-kutusu': () => new Promise<Response>((c) => { birak = c; }) });
    // Kişi bilgisi uygulamada hazırdır; burada panelden sonra gelir.
    await waitFor(() => expect(within(panel).queryByLabelText('Kod')).toBeNull());
    birak(json(500, { kod: 'HATA', mesaj: 'ORN' }));
    expect(await within(panel).findByLabelText('Kod')).toBeTruthy();
  });

  it('bir istasyondaki depocu operatörün panelini görür; Götürülecek açılmaz ve okunmaz', async () => {
    const { istekler, panel } = await paneliAc({ istekler: [istek(1)] }, { 'GET /stok/teslim-kutusu': () => json(200, { ...KUTU, istasyonlar: [{ id: 4, kod: 'T1', ad: 'ORN Torna' }], buradakiIstasyonId: 4 }) });
    await within(panel).findByRole('button', { name: /^Elimde/ });
    expect(within(panel).queryByRole('button', { name: /^Götürülecek/ })).toBeNull();
    expect(within(panel).queryByRole('region', { name: 'Götürülecek' })).toBeNull();
    expect(istekler.some((i) => i.yol === '/stok/teslim-kutusu')).toBe(true);
  });

  it('kişi değişince açık onay kutusu yazmadan kapanır', async () => {
    const kisi = { ...DEPOCU };
    const { istekler, panel } = await ac({ istekler: [arabada(1, 50)], kisi });
    fireEvent.click(await within(panel).findByRole('button', { name: /^ORN Torna: sepetteki/ }));
    await kontrolKutusu();
    Object.assign(kisi, { id: 8, ad: 'ORN Diğer' });
    await tazele();
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull());
    expect(yaz(istekler)).toEqual([]);
  });

  it('"Sepetten çıkar" kutuyu kapatır; satır listeden düşünce "kaydedilmedi" denmez', async () => {
    const { istekler, panel } = await ac({ istekler: [arabada(1, 50)] }, { 'POST /stok/sepet/satirlar/50/sil': () => json(200, { satirlar: [] }) });
    fireEvent.click(await within(panel).findByRole('button', { name: /^Değiştir: ORN Malzeme 1/ }));
    fireEvent.click(within(await kontrolKutusu()).getByRole('button', { name: 'Sepetten çıkar' }));
    expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull();
    await waitFor(() => expect(yazilan(istekler, '/stok/sepet/satirlar/50/sil')).toHaveLength(1));
  });

  it('bırakınca reçete dışı açılan kart söylenir', async () => {
    const { panel } = await ac({ istekler: [arabada(1, 50)] }, { 'POST /stok/sepet/gonder': () => json(200, { teslimler: [{ satirId: 50, teslimNo: 'TS-9' }], kalanlar: [], acilanKartlar: [{ id: 7, etiket: 'RP-ORN-7', uyari: 'ORN lot reçetede yok.' }] }) });
    fireEvent.click(await within(panel).findByRole('button', { name: /^ORN Torna: sepetteki/ }));
    await kontrolKutusu(); await onayla();
    await yazdi(/ORN lot reçetede yok\. Refakat kaydı RP-ORN-7 bu teslimle açıldı ve gidiyor\./);
  });

  it('P14: kişiye istek "Kişiye teslim" başlığındadır; düğmesi bugünkü teslim penceresini açar, arabaya alınmaz', async () => {
    const { panel } = await ac({ istekler: [istek(1, { istasyonId: null, istasyonAd: null })] });
    const yer = await within(panel).findByRole('region', { name: 'Kişiye teslim' });
    expect(within(yer).queryByRole('button', { name: /^Sepete al/ })).toBeNull();
    fireEvent.click(within(yer).getByRole('button', { name: 'Teslim et: ORN Malzeme 1' }));
    const pencere = await screen.findByRole('dialog', { name: 'MI-1 · kişiye teslim' });
    // Pencere açıkken okutulan etiket arabaya mal almaz.
    okut(panel, 'PRT:1');
    await yazdi(/İşlenmedi: önce açık pencereyi bitir\./);
    expect(pencere.isConnected).toBe(true);
  });

  it('sana gelmeyen teslimin etiketi kutu açmaz, nedeni söylenir', async () => {
    const { istekler, panel } = await ac({ istekler: [istek(1)] }, { 'GET /stok/teslim-kutusu/kod-coz?kod=TS%3A77': () => json(200, { tur: 'teslim', teslim: { ...GELEN, id: 77, no: 'TS-77' } }) });
    await within(panel).findByRole('button', { name: /^Sepete al/ });
    okut(panel, 'TS:77');
    await yazdi(/TS-77: sana gelen açık bir teslim değil\./);
    expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull();
    expect(yaz(istekler)).toEqual([]);
  });

  it('5415 D10: alınmış malzeme etiketi okutulunca parçanın fason işi yazar', async () => {
    const { istekler, panel } = await ac({ istekler: [istek(1)] }, { 'GET /stok/teslim-kutusu/kod-coz?kod=TS%3A77': () => json(200, { tur: 'teslim', teslim: { ...GELEN, id: 77, no: 'TS-77' }, fasonIsleri: [fasonIsi({ nereden: 'ORN sevkiyat alanı' })] }) });
    await within(panel).findByRole('button', { name: /^Sepete al/ });
    okut(panel, 'TS:77');
    await yazdi(/TS-77: 5 adet, ORN sevkiyat alanı\. OP 20 için fasona gidecek: ORN Kaplama\. İşi yapmak için Okut'ta okut\./);
    expect(yaz(istekler)).toEqual([]);
  });

  it('kutu açan okutma yazılmış gibi görünmez: vazgeçilince de "soruldu" yazar', async () => {
    const { istekler, panel } = await ac({ istekler: [arabada(1, 50)] });
    await within(panel).findByRole('button', { name: /^ORN Torna: sepetteki/ });
    okut(panel, 'LOC:IST-4');
    await kontrolKutusu();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    const son = within(panel).getByRole('list', { name: 'Son okutmalar' }).querySelector('li')!;
    expect(son.textContent).toContain('1 kalem soruldu, onaylayınca bırakılır');
    expect(son.outerHTML).not.toContain('tamam');
    expect(yaz(istekler)).toEqual([]);
  });

  it('iş varken geri konacaklar tek satıra katlanır; iş yoksa açıktır', async () => {
    const hal: Hal = { istekler: [istek(1)], sepet: [satir(60, 7)] };
    const { panel } = await ac(hal);
    const bosta = await within(panel).findByRole('region', { name: 'Depoya geri koy' });
    expect(bosta.querySelector('details')!.open).toBe(false);
    expect(bosta.querySelector('summary')!.textContent).toMatch(/depoya geri koy.*1/);
    hal.istekler = []; await tazele();
    await waitFor(() => expect(bosta.querySelector('details')!.open).toBe(true));
  });
});
