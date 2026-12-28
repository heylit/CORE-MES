import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OkutCozCevabi, SepetCevabi, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { gelen, kartCevabi, REFAKAT, SIRADAKI } from './depo-karti-ornek.ts';
import { DEPOCU, type Istek, json, onayla, ornekTeslim } from './test-ortak.tsx';
import { ustEylemler } from './ust-eylem.tsx';

// 5417: Okut'ta depocunun malzeme kartı; bir ekranda ne olduğu, tek ana düğme, gerisi kapalı.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
const DEPO: Kullanici = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'stok.istek', 'uretim-emirleri.fason'] };
const KUTU: TeslimKutusuCevabi = {
  gelenler: [], gonderdiklerim: [], isteklerim: [], bendenIstenenler: [], okutarakAlinanlar: [], istasyonlar: [], hedefIstasyonlar: [{ id: 2, kod: 'SFS6', ad: 'ORN taşlama' }, { id: 3, kod: 'SFS7', ad: 'ORN freze' }],
  depoKonumlari: [{ id: 7, kod: 'ORN-R-2', ad: null }], araAlanlar: [], buradakiIstasyonId: null, harita: null, zemin: null,
} as unknown as TeslimKutusuCevabi;
const YER = (konumId: number, kod: string, istasyonId: number | null): OkutCozCevabi => ({ tur: 'yer', yer: { konumId, kod, ad: null, tur: istasyonId === null ? 'oda' : 'istasyon', istasyonId }, satirlar: null });
const sepetSatiri = (id: number, ek: object = {}) => ({
  id, malzemeId: 3, malzemeAd: 'ORN hammadde', malzemeKod: 'ORN-HM-3', kaynakKonumId: 6, kaynakKonumKod: 'ORN-R-1', partiId: 2, partiEtiketi: 'ORN-LOT-1', miktar: '7', mevcut: '7', refakat: { id: 1, etiket: 'ORN-UL-1' }, birim: 'adet', ...ek,
}) as unknown as SepetCevabi['satirlar'][number];

type Isleyici = (adres: URL, govde: unknown) => Response;
const Adres = () => { const y = useLocation(); return <p>Adres {y.pathname}{y.search}</p>; };
async function ac(kodlar: Record<string, OkutCozCevabi | (() => OkutCozCevabi)>, yollar: Record<string, Isleyici> = {}, kullanici = DEPO) {
  const istekler: Istek[] = [];
  const tum: Record<string, Isleyici> = {
    'GET /stok/teslim-kutusu': () => json(200, KUTU), 'GET /stok/teslim-kutusu/sayac': () => json(200, { gelen: 0 }), 'GET /stok/teslim-kutusu/son-islemlerim': () => json(200, { islemler: [] }),
    'GET /stok/sepet': () => json(200, { satirlar: [] }), 'GET /stok/statuler': () => json(200, { statuler: [] }),
    'GET /stok/teslim-kutusu/kod-coz': (u) => { const kod = u.searchParams.get('kod')!; const c = kodlar[kod]; return json(200, c === undefined ? { tur: 'bilinmiyor', kod } : typeof c === 'function' ? c() : c); },
    ...yollar,
  };
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const url = new URL(adres.replace('/api', ''), 'http://yerel');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) : undefined;
    istekler.push({ yontem, yol: `${url.pathname}${url.search}`, govde });
    if (url.pathname === '/oturum') return json(200, { kullanici });
    return tum[`${yontem} ${url.pathname}`]?.(url, govde) ?? json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const Okut = ustEylemler[0]!.dugme;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><BildirimSaglayici>
      <MemoryRouter><Okut /><Routes><Route path="*" element={<Adres />} /></Routes></MemoryRouter>
    </BildirimSaglayici></QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
  const panel = await screen.findByRole('dialog', { name: 'Okut' });
  return { istekler, panel };
}
// Okuyucu açıkken kod alanından; kart açıkken el okuyucusu gibi pencereye yazarak.
async function okut(panel: HTMLElement, kod: string) {
  const alan = within(panel).queryAllByLabelText(/^Kod/)[0];
  if (alan) {
    fireEvent.change(alan, { target: { value: kod } });
    fireEvent.click(within(panel).getAllByRole('button', { name: 'Bul' })[0]!);
    return;
  }
  for (const key of [...kod, 'Enter']) fireEvent.keyDown(document.body, { key });
}
const kart = (panel: HTMLElement) => within(panel).findByRole('article', { name: 'Malzeme kartı ORN-UL-1' });
const blok = (panel: HTMLElement) => within(panel).findByRole('region', { name: 'Seçili parça' });
const kameraAcik = (panel: HTMLElement) => within(panel).queryAllByRole('button', { name: 'Bul' }).length > 0;
const RAFTA = kartCevabi([{ yer: 'raf', miktar: '5', statuId: 25, siradaki: SIRADAKI.op30 }]);
const HAMMADDE = kartCevabi([{ yer: 'raf', miktar: '7', siradaki: SIRADAKI.op10 }]);

describe('5417: depocunun malzeme kartı', () => {
  it('kamera yer sorulurken ve "Yeni okut"ta açılır, onayda ve sonuçta açılmaz; her adımın bölümü başa gelir, "Karta dön"de odak sorudadır', async () => {
    const kamera = vi.fn(() => Promise.reject(new Error('kamera yok')));
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: kamera }, configurable: true });
    const basaGelen: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element, o?: boolean | ScrollIntoViewOptions) { if (typeof o === 'object' && o.block === 'start') basaGelen.push(this.className); };
    onTestFinished(() => { Reflect.deleteProperty(navigator, 'mediaDevices'); Reflect.deleteProperty(Element.prototype, 'scrollIntoView'); });
    const { panel } = await ac({ 'RP:1': kartCevabi([{ yer: 'raf', miktar: '4', statuId: 21, siradaki: SIRADAKI.op30 }, { yer: 'raf', miktar: '3', statuId: 25, siradaki: SIRADAKI.op30 }]) }, {
      'POST /stok/teslimler/gonder': () => json(200, { teslim: ornekTeslim({ no: 'TS-1' }) }),
    });
    const acilan = async (n: number) => { await waitFor(() => expect(kamera).toHaveBeenCalledTimes(n)); kamera.mockClear(); };
    await acilan(1);
    await okut(panel, 'RP:1');
    const k = await kart(panel);
    fireEvent.click(within(within(k).getByRole('region', { name: 'Lotun parçaları' })).getAllByRole('button')[1]!);
    expect(basaGelen).toEqual([]);
    fireEvent.click(within(k).getByRole('button', { name: 'Başka yere koy' }));
    await acilan(1);
    expect(basaGelen.splice(0)).toEqual(['tc-dk-okuyucu']);
    fireEvent.click(within(k).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(within(k).getByRole('button', { name: /^Teslim et: ORN taşlama/ }));
    const birak = async () => fireEvent.click(within((await within(panel).findByLabelText(/^Miktar/)).closest('form')!).getByRole('button', { name: 'Teslim et' }));
    await birak();
    expect(basaGelen.splice(0)).toEqual(['tc-stok-form tc-stok-okut-paneli']);
    fireEvent.click(await within(panel).findByRole('button', { name: 'Karta dön' }));
    const soru = await within(panel).findByRole('heading', { name: 'Elindeki hangisi?' });
    expect(basaGelen.splice(0)).toEqual(['tc-ke tc-dk']);
    expect(document.activeElement).toBe(soru.parentElement);
    const donen = within(await kart(panel));
    fireEvent.click(within(donen.getByRole('region', { name: 'Lotun parçaları' })).getAllByRole('button')[1]!);
    fireEvent.click(donen.getByRole('button', { name: /^Teslim et: ORN taşlama/ }));
    await birak();
    await within(panel).findByRole('button', { name: 'Karta dön' });
    expect(kamera).not.toHaveBeenCalled();
    fireEvent.click(within(within(panel).getByRole('status', { name: 'İşlem sonucu' })).getByRole('button', { name: 'Yeni okut' }));
    await acilan(1);
  });

  it('kabul 1, 2, 10: tek blok, tek ana düğme; ilerleme, geçmiş ve öteki işlemler kapalı başlar ve hepsine ulaşılır', async () => {
    const { panel } = await ac({ 'RP:1': RAFTA });
    await okut(panel, 'RP:1');
    const b = await blok(panel);
    expect(b.textContent).toContain('5 adet');
    expect(b.textContent).toContain('ORN-R-1');
    expect(b.textContent).toContain('OP 30 Adım 3');
    const k = await kart(panel);
    expect(within(k).getByRole('button', { name: /^Teslim et: ORN taşlama/ })).toBeTruthy();
    expect(within(k).queryByRole('button', { name: /^Teslim al/ })).toBeNull();
    const katlar = ['İlerleme', 'Teslim geçmişi', 'Kart, lot ve diğer işlemler'].map((ad) => within(k).getByText(new RegExp(ad)).closest('details')!);
    expect(katlar.map((x) => x.open)).toEqual([false, false, false]);
    expect(kameraAcik(panel)).toBe(false);
    katlar[2]!.open = true;
    for (const ad of ['Refakat kartı', 'Lot izi', 'Sevk', 'Mal kabul']) expect(within(k).getByRole('button', { name: ad })).toBeTruthy();
    expect(within(k).getByRole('button', { name: /İş emrini aç|İşi aç|İş emri/ })).toBeTruthy();
  });

  it('kabul 15: ana düğme parçayı kalitesi, statüsü ve kartıyla sıradaki istasyona gönderir; "Karta dön" kartı yeniden okur', async () => {
    let gitti = false;
    const { panel, istekler } = await ac({ 'RP:1': () => (gitti ? kartCevabi([{ yer: 'raf', miktar: '5', yolda: '5', hedefler: ['ORN taşlama'], statuId: 25, kalite: 'sartli', siradaki: SIRADAKI.op30 }])
      : kartCevabi([{ yer: 'raf', miktar: '5', statuId: 25, kalite: 'sartli', siradaki: SIRADAKI.op30 }])) }, {
      'POST /stok/teslimler/gonder': () => { gitti = true; return json(200, { teslim: ornekTeslim({ no: 'TS-1' }) }); },
    });
    await okut(panel, 'RP:1');
    fireEvent.click(within(await kart(panel)).getByRole('button', { name: /^Teslim et: ORN taşlama/ }));
    const form = (await within(panel).findByLabelText(/^Miktar/)).closest('form')!;
    expect(within(panel).queryByRole('article')).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'Teslim et' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/gonder')?.govde).toMatchObject({
      malzemeId: 3, miktar: '5', statuId: 25, partiId: 2, kaliteDurumu: 'sartli', kaynak: { konumId: 6 }, hedef: { istasyonId: 2 }, refakatPartisiId: 1,
    }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Karta dön' }));
    expect((await blok(panel)).textContent).toContain('Yolda: ORN taşlama; alıcı bekleniyor.');
    expect(within(await kart(panel)).queryByRole('button', { name: /^Teslim et/ })).toBeNull();
  });

  it('hatalı ayrılan parça sağlamın adedine girmez, yanında ve kendi satırında hatalı yazar', async () => {
    const { panel } = await ac({ 'RP:1': kartCevabi([{ yer: 'raf', miktar: '5', hatali: '2', statuId: 25, siradaki: SIRADAKI.op30 }, { yer: 'torna', miktar: '4', hatali: '1', yolda: '3', statuId: 25, siradaki: SIRADAKI.op30 }]) });
    await okut(panel, 'RP:1');
    const b = await blok(panel);
    expect(b.textContent).toMatch(/^3 adet/);
    expect(b.textContent).toContain('Ayrıca 2 adet hatalı');
    const k = await kart(panel);
    const satir = within(within(k).getByRole('region', { name: 'Lotun parçaları' })).getByRole('button');
    expect(satir.textContent).toMatch(/SFS5.* · hatalı.*1 adet$/);
    fireEvent.click(satir);
    const secili = await blok(panel);
    expect(secili.textContent).toMatch(/^1 adet.*Ayrıca 3 adet yolda.*Hatalı ayrıldı; gönderilmez, kaliteye teslim edilir\./);
    expect(within(k).queryByRole('button', { name: /^Teslim et/ })).toBeNull();
  });

  it('kabul 3, 17: iki işli kartta seçilmeden düğme yok; seçilince blok odakta', async () => {
    const { panel } = await ac({ 'RP:1': kartCevabi([{ yer: 'raf', miktar: '4', statuId: 21, siradaki: SIRADAKI.op20 }, { yer: 'raf', miktar: '3', statuId: 25, siradaki: SIRADAKI.op30 }]) });
    await okut(panel, 'RP:1');
    const k = await kart(panel);
    expect(within(k).getByRole('heading', { name: 'Elindeki hangisi?' })).toBeTruthy();
    expect(within(k).queryByRole('button', { name: /^Teslim et|Depo işleri/ })).toBeNull();
    const satirlar = within(within(k).getByRole('region', { name: 'Lotun parçaları' })).getAllByRole('button');
    expect(satirlar).toHaveLength(2);
    fireEvent.click(satirlar[1]!);
    expect(document.activeElement).toBe(await blok(panel));
    expect(within(k).getByRole('button', { name: /^Teslim et: ORN taşlama/ })).toBeTruthy();
    fireEvent.click(within(k).getByRole('region', { name: 'Lotun parçaları' }).querySelector('button')!);
    fireEvent.click(within(k).getByRole('button', { name: /Depo işleri'nde aç/ }));
    expect(await screen.findByText('Adres /stok?emir=71')).toBeTruthy();
  });

  const sepetli = () => {
    let satirlar = [sepetSatiri(90, { malzemeId: 77, partiId: 9, malzemeAd: 'ORN başka', refakat: null })];
    return {
      'GET /stok/sepet': () => json(200, { satirlar }),
      'POST /stok/sepet/satir-ekle': () => { satirlar = [...satirlar, sepetSatiri(91)]; return json(200, { satirlar }); },
      'POST /stok/sepet/satirlar/91/sil': () => { satirlar = satirlar.filter((s) => s.id !== 91); return json(200, { satirlar }); },
      'POST /stok/sepet/gonder': (_u: URL, g: unknown) => { const id = (g as { satirlar: { satirId: number }[] }).satirlar.map((s) => s.satirId); satirlar = satirlar.filter((s) => !id.includes(s.id)); return json(200, { teslimler: id.map((satirId) => ({ satirId, teslimId: satirId, teslimNo: `TS-${String(satirId)}` })), kalanlar: [] }); },
    } satisfies Record<string, Isleyici>;
  };
  it('kabul 6: hammadde sepete düşer, kamera açık kalır; ana düğme yalnız bu kartın satırını bırakır, öteki kalem sepette kalır', async () => {
    const { panel, istekler } = await ac({ 'RP:1': HAMMADDE }, sepetli());
    await okut(panel, 'RP:1');
    expect(await within(await kart(panel)).findByText(/Sepette · 7 adet/)).toBeTruthy();
    expect(kameraAcik(panel)).toBe(true);
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/stok/sepet').length).toBeGreaterThan(1));
    fireEvent.click(within(await kart(panel)).getByRole('button', { name: /^Teslim et: ORN torna/ }));
    const liste = await screen.findByRole('list', { name: 'Bırakılacaklar' });
    expect(within(liste).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.submit(liste.closest('form')!);
    await waitFor(() => expect((istekler.find((i) => i.yol === '/stok/sepet/gonder')?.govde as { satirlar: unknown[] }).satirlar).toEqual([{ satirId: 91, hedef: { istasyonId: 1 } }]));
  });

  it('kabul 6: malzeme sepete eklenirken ana düğme, "Başka yere koy" ve "Geri al" bekler; sonra satır sepetten gider', async () => {
    const y = sepetli();
    let ver = (): void => undefined;
    const bekle = new Promise<void>((r) => { ver = r; });
    const { panel, istekler } = await ac({ 'RP:1': HAMMADDE }, { ...y, 'POST /stok/sepet/satir-ekle': (async () => { await bekle; return y['POST /stok/sepet/satir-ekle'](); }) as never });
    await okut(panel, 'RP:1');
    const k = within(await kart(panel));
    const kapali = (ad: RegExp | string) => (k.getByRole('button', { name: ad }) as HTMLButtonElement).disabled;
    expect([/^Teslim et: ORN torna/, 'Başka yere koy', 'Geri al'].map(kapali)).toEqual([true, true, true]);
    ver();
    await waitFor(() => expect(kapali(/^Teslim et: ORN torna/)).toBe(false));
    fireEvent.click(k.getByRole('button', { name: /^Teslim et: ORN torna/ }));
    fireEvent.submit((await screen.findByRole('list', { name: 'Bırakılacaklar' })).closest('form')!);
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/sepet/gonder')).toBe(true));
    expect(istekler.some((i) => i.yol === '/stok/teslimler/gonder')).toBe(false);
  });

  it('kabul 6: "Geri al"dan sonra düğme yine çalışır, doğrudan onaya gider; "Karta dön" malzemeyi yeniden sepete atmaz', async () => {
    const { panel, istekler } = await ac({ 'RP:1': HAMMADDE }, { ...sepetli(), 'POST /stok/teslimler/gonder': () => json(200, { teslim: ornekTeslim({ no: 'TS-2' }) }) });
    await okut(panel, 'RP:1');
    fireEvent.click(await within(await kart(panel)).findByRole('button', { name: 'Geri al' }));
    await waitFor(() => expect(within(panel).queryByText(/Sepette · /)).toBeNull());
    fireEvent.click(within(await kart(panel)).getByRole('button', { name: /^Teslim et: ORN torna/ }));
    const form = (await within(panel).findByLabelText(/^Miktar/)).closest('form')!;
    fireEvent.click(within(form).getByRole('button', { name: 'Teslim et' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/gonder')?.govde).toMatchObject({ statuId: null, hedef: { istasyonId: 1 }, refakatPartisiId: 1 }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Karta dön' }));
    await blok(panel);
    expect(istekler.filter((i) => i.yol === '/stok/sepet/satir-ekle')).toHaveLength(1);
  });

  it('kabul 14: "Başka yere koy" açıkken okutulan yer yalnız seçili parçanındır; kapalıyken sepet bırakılır', async () => {
    const { panel } = await ac({ 'RP:1': HAMMADDE, 'LOC:X': YER(7, 'ORN-R-2', null), 'LOC:Y': YER(11, 'ORN-R-3', null), 'LOC:Z': YER(12, 'ORN-R-4', null) }, sepetli());
    await okut(panel, 'RP:1');
    await within(await kart(panel)).findByText(/Sepette · /);
    await okut(panel, 'LOC:X');
    const birakilacak = async () => within(await screen.findByRole('list', { name: 'Bırakılacaklar' })).getAllByRole('listitem').length;
    expect(await birakilacak()).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'Başka yer okut' }));
    fireEvent.click(within(await kart(panel)).getByRole('button', { name: 'Başka yere koy' }));
    expect(within(await kart(panel)).queryByRole('button', { name: /^Teslim et: / })).toBeNull();
    expect(kameraAcik(await kart(panel))).toBe(true);
    await okut(panel, 'LOC:Y');
    expect(await birakilacak()).toBe(1);
    // Hedeften vazgeçince yer yine bu parça için sorulur, sepetin kalanı karışmaz.
    fireEvent.click(screen.getByRole('button', { name: 'Başka yer okut' }));
    expect(within(await kart(panel)).getByRole('button', { name: 'Vazgeç' })).toBeTruthy();
    await okut(panel, 'LOC:Z');
    expect(await birakilacak()).toBe(1);
  });

  it('kabul 14: statülü parça da "Başka yere koy" ile listeden seçilen yere gider; el okuyucusuyla okutulan yer de', async () => {
    const { panel } = await ac({ 'RP:1': RAFTA, 'LOC:X': YER(7, 'ORN-R-2', null) });
    await okut(panel, 'RP:1');
    fireEvent.click(within(await kart(panel)).getByRole('button', { name: 'Başka yere koy' }));
    fireEvent.click(await within(panel).findByRole('button', { name: /İstasyona ver/ }));
    fireEvent.click(await within(panel).findByRole('button', { name: /ORN freze/ }));
    expect(await within(panel).findByText(/ORN freze/)).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Başka yer okut' }));
    await blok(panel);
    expect(kameraAcik(panel)).toBe(true);
    fireEvent.click(within(await kart(panel)).getByRole('button', { name: 'Vazgeç' }));
    expect(kameraAcik(panel)).toBe(false);
    await okut(panel, 'LOC:X');
    expect(await within(panel).findByText(/ORN-R-2 · /)).toBeTruthy();
  });

  it('yer sorulurken okutulan başka kart yeni karttır, önceki parçanın hedefi sayılmaz', async () => {
    const { panel } = await ac({ 'RP:1': RAFTA, 'RP:2': { ...RAFTA, refakat: { ...REFAKAT, id: 2, qr: 'RP:2', etiket: 'ORN-UL-2' } } });
    await okut(panel, 'RP:1');
    fireEvent.click(within(await kart(panel)).getByRole('button', { name: 'Başka yere koy' }));
    await waitFor(() => expect(kameraAcik(panel)).toBe(true));
    await okut(panel, 'RP:2');
    const yeni = await within(panel).findByRole('article', { name: 'Malzeme kartı ORN-UL-2' });
    expect(within(yeni).getByRole('button', { name: 'Başka yere koy' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('kabul 7, 8: bana gelen alınır; kart yenilenir, seçilen gelen kalmayınca yeniden sorulur, eski düğme durmaz', async () => {
    let alindi = false;
    const kalan = { yer: 'raf', miktar: '4', statuId: 25, siradaki: SIRADAKI.op30 } as const;
    const { panel, istekler } = await ac({ 'RP:1': () => kartCevabi([kalan], alindi ? {} : { gelenler: [gelen()] }) }, {
      'POST /stok/teslimler/55/teslim-al': () => { alindi = true; return json(200, { teslim: ornekTeslim({ id: 55, durum: 'teslim' }) }); },
    });
    await okut(panel, 'RP:1');
    const k = await kart(panel);
    fireEvent.click(within(k).getByRole('button', { name: /ORN torna/ }));
    expect((await blok(panel)).textContent).toContain('Sana yolda');
    expect((await blok(panel)).textContent).toMatch(/\d adet/);
    expect(within(k).getByRole('button', { name: 'Sayı farklı ya da reddet' })).toBeTruthy();
    fireEvent.click(within(k).getByRole('button', { name: /^Teslim al/ }));
    await onayla('Teslim al');
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/55/teslim-al')?.govde).toMatchObject({ surum: 1, alinan: '3' }));
    expect(await within(k).findByRole('heading', { name: 'Elindeki hangisi?' })).toBeTruthy();
    expect(within(k).queryByRole('button', { name: /^Teslim al/ })).toBeNull();
  });

  it('kabul 4: kalite kararı bekleyen parçada düğme ve "Başka yere koy" yok; "Yeni okut" paneli başa alır', async () => {
    const { panel } = await ac({ 'RP:1': kartCevabi([{ yer: 'raf', miktar: '5', statuId: 25, kalite: 'karar_bekliyor', siradaki: SIRADAKI.op30 }]) });
    await okut(panel, 'RP:1');
    expect((await blok(panel)).textContent).toContain('Kalite kararı bekliyor');
    expect(within(await kart(panel)).queryByRole('button', { name: /^Teslim et|Başka yere koy/ })).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: 'Yeni okut' }));
    await waitFor(() => expect(within(panel).queryByRole('article')).toBeNull());
    expect(kameraAcik(panel)).toBe(true);
  });

  it('kabul 9: iptal kart bugünkü kartla açılır', async () => {
    const { panel } = await ac({ 'RP:1': { ...RAFTA, refakat: { ...REFAKAT, durum: 'iptal' } } });
    await okut(panel, 'RP:1');
    expect(await within(panel).findByRole('region', { name: 'Okutma sonucu' })).toBeTruthy();
    expect(within(panel).queryByRole('article')).toBeNull();
  });
});
