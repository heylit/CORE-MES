import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { FasonTasimaCevabi, OkutCozCevabi, SepetCevabi, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { fasonIsi, gelen, kartCevabi, REFAKAT, SIRADAKI } from './depo-karti-ornek.ts';
import { DEPOCU, type Istek, json, onayla, ornekGonderim, ornekTeslim } from './test-ortak.tsx';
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
  it('5430: çubuktan kesilmiş parça parçayla yazar, çubuğun kendisi çubukla', async () => {
    const kesik = kartCevabi([{ yer: 'raf', miktar: '0.875', yolda: '0.4375', statuId: 25, birAdet: 0.0175, siradaki: SIRADAKI.op30 }]);
    const { panel } = await ac({ KESIK: kesik, CUBUK: kartCevabi([{ yer: 'raf', miktar: '1.75', siradaki: SIRADAKI.op10 }]) });
    await okut(panel, 'KESIK');
    const b = await blok(panel);
    expect(b.textContent).toContain('25 adet');
    expect(b.textContent).toContain('Ayrıca 25 adet yolda');
    expect(b.textContent).not.toContain('0,4');
    await okut(panel, 'CUBUK');
    await waitFor(async () => { expect((await blok(panel)).textContent).toContain('1,75 adet'); });
  });
  it('5430: çubuktan kesilmiş parçanın hatalısı ve yoldakisi de, düğmesi de parçayla yazar', async () => {
    const satir = { yer: 'raf', statuId: 25, birAdet: 0.0175, siradaki: SIRADAKI.op30 } as const;
    const { panel } = await ac({ KARISIK: kartCevabi([{ ...satir, miktar: '1.313', yolda: '0.438', hatali: '0.175' }]), HATALI: kartCevabi([{ ...satir, miktar: '0.175', hatali: '0.175' }]) });
    await okut(panel, 'KARISIK');
    const b = await blok(panel);
    for (const x of ['40 adet', 'Ayrıca 10 adet hatalı', 'Ayrıca 25 adet yolda']) expect(b.textContent).toContain(x);
    expect((await within(panel).findByRole('button', { name: /^Teslim et/ })).textContent).toContain('40 adet');
    await okut(panel, 'HATALI');
    await waitFor(async () => { expect((await blok(panel)).textContent).toContain('10 adet'); });
    expect((await blok(panel)).textContent).not.toContain('0,175');
  });
  it('5430: kart parçayla yazınca gönderme kutusu da parçadır; sunucuya parçanın stok miktarı gider', async () => {
    const { panel, istekler } = await ac({ 'RP:1': kartCevabi([{ yer: 'raf', miktar: '1.75', statuId: 25, birAdet: 0.0175, siradaki: SIRADAKI.op30 }]) }, {
      'POST /stok/teslimler/gonder': () => json(200, { teslim: ornekTeslim({ no: 'TS-1' }) }),
    });
    await okut(panel, 'RP:1');
    fireEvent.click(await within(panel).findByRole('button', { name: /^Teslim et: ORN taşlama/ }));
    const kutu = await within(panel).findByLabelText<HTMLInputElement>(/^Miktar/);
    expect(kutu.value).toBe('100');
    expect(panel.textContent).toContain('ORN hammadde · 100 adet');
    fireEvent.change(kutu, { target: { value: '1' } });
    fireEvent.click(within(kutu.closest('form')!).getByRole('button', { name: 'Teslim et' }));
    await waitFor(() => { expect(istekler.find((i) => i.yol === '/stok/teslimler/gonder')?.govde).toMatchObject({ miktar: '0.018' }); });
  });
  it('5430: numarasız kartın depodaki parçası ve yoldakisi parçayla yazar', async () => {
    const satir = { yer: 'raf', statuId: 25, birAdet: 0.0175, siradaki: SIRADAKI.op30 } as const;
    const c = kartCevabi([{ ...satir, miktar: '1.295' }], { kartSatirlari: [] });
    const yoldakiler = [{ malzemeId: 3, partiId: 2, statuId: 25, kaliteDurumu: 'serbest' as const, miktar: '0.455', birAdet: 0.0175, kaynak: { konumId: 6, kod: 'ORN-R-1', ad: null, tur: 'oda' as const, istasyonId: null }, hedef: 'ORN taşlama' }];
    const { panel } = await ac({ 'RP:1': { ...c, depoKarti: { ...c.depoKarti, yoldakiler } }, 'RP:2': { ...c, yerler: [], depoKarti: { ...c.depoKarti, yoldakiler } } });
    await okut(panel, 'RP:1');
    const b = await blok(panel);
    for (const x of ['74 adet', 'Ayrıca 26 adet yolda']) expect(b.textContent).toContain(x);
    await okut(panel, 'RP:2');
    await waitFor(async () => { expect((await blok(panel)).textContent).toMatch(/^26 adet/); });
  });
  it('5430: gözün etiketi okutulunca listesi de gönderme kutusu da parçayla yazar', async () => {
    const yer = { konumId: 6, kod: 'ORN-R-1', ad: null, tur: 'oda' as const, istasyonId: null };
    const { panel } = await ac({
      'LOC:ORN-R-1': { tur: 'yer', yer, satirlar: [{ malzemeId: 3, kod: 'ORN-H', ad: 'ORN hammadde', partiId: 2, partiEtiketi: 'ORN-LOT-1', statuId: 25, kaliteDurumu: 'serbest', miktar: '1.750', birAdet: 0.0175 }] },
      'LOC:ORN-T': { tur: 'yer', yer: { konumId: 9, kod: 'ORN-T', ad: 'ORN taşlama', tur: 'istasyon', istasyonId: 2 }, satirlar: [] },
    });
    await okut(panel, 'LOC:ORN-R-1');
    const goz = await within(panel).findByRole('region', { name: 'Göz ORN-R-1' });
    expect(goz.textContent).toContain('ORN-LOT-1 · 100');
    fireEvent.click(within(goz).getByRole('button', { name: 'Teslim et' }));
    await okut(panel, 'LOC:ORN-T');
    expect((await within(panel).findByLabelText<HTMLInputElement>(/^Miktar/)).value).toBe('100');
    expect(panel.textContent).not.toContain('1,75');
  });
  it('5430: bana gelen çubuktan kesilmiş parça parçayla yazar', async () => {
    const { panel } = await ac({ 'RP:1': kartCevabi([], { gelenler: [gelen({ miktar: '0.455', birAdet: 0.0175 })] }) });
    await okut(panel, 'RP:1');
    expect((await blok(panel)).textContent).toContain('26 adet');
    expect((await within(panel).findByRole('button', { name: /^Teslim al/ })).textContent).toContain('26 adet');
  });
  it('kamera açılışta açılmaz; yer sorulurken ve "Yeni okut"ta açılır, onayda ve sonuçta açılmaz; her adımın bölümü başa gelir, "Karta dön"de odak sorudadır', async () => {
    const kamera = vi.fn(() => Promise.reject(new Error('kamera yok')));
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: kamera }, configurable: true });
    const basaGelen: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element, o?: boolean | ScrollIntoViewOptions) { if (typeof o === 'object' && o.block === 'start') basaGelen.push(this.className); };
    onTestFinished(() => { Reflect.deleteProperty(navigator, 'mediaDevices'); Reflect.deleteProperty(Element.prototype, 'scrollIntoView'); });
    const { panel } = await ac({ 'RP:1': kartCevabi([{ yer: 'raf', miktar: '4', statuId: 21, siradaki: SIRADAKI.op30 }, { yer: 'raf', miktar: '3', statuId: 25, siradaki: SIRADAKI.op30 }]) }, {
      'POST /stok/teslimler/gonder': () => json(200, { teslim: ornekTeslim({ no: 'TS-1' }) }),
    });
    const acilan = async (n: number) => { await waitFor(() => expect(kamera).toHaveBeenCalledTimes(n)); kamera.mockClear(); };
    await okut(panel, 'RP:1');
    const k = await kart(panel);
    expect(kamera).not.toHaveBeenCalled();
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
    fireEvent.click(screen.getByRole('button', { name: 'Başka yer seç' }));
    fireEvent.click(within(await kart(panel)).getByRole('button', { name: 'Başka yere koy' }));
    expect(within(await kart(panel)).queryByRole('button', { name: /^Teslim et: / })).toBeNull();
    expect(kameraAcik(await kart(panel))).toBe(true);
    await okut(panel, 'LOC:Y');
    expect(await birakilacak()).toBe(1);
    // Hedeften vazgeçince yer yine bu parça için sorulur, sepetin kalanı karışmaz.
    fireEvent.click(screen.getByRole('button', { name: 'Başka yer seç' }));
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

  describe('fason işi', () => {
    const kaynak = { konumId: 4, istasyonId: 1, ad: 'ORN torna', malzemeId: 3, statuId: 21, dallar: [], kalan: 4, birakilabilir: 4, alinir: true };
    const TASIMA: FasonTasimaCevabi = {
      isEmriId: 202, uretimEmriId: 71, emirNo: 'ORN-UE-71', opNo: 20, adim: 'ORN Kaplama', firmaAd: 'ORN Kaplama', alanda: 0, birakmalar: [], teslimAlir: true,
      kaynaklar: [kaynak, { ...kaynak, konumId: 6, istasyonId: null, ad: 'ORN-R-1', kalan: 5, birakilabilir: 0 }], alanlar: [{ konumId: 90, alanId: 15, ad: 'Sevkiyat alanı', kod: 'ALAN-15', yer: null }],
    };
    const birakma = { id: 8, konumId: 4, yerAd: 'ORN torna', malzemeId: 3, statuId: 21, adet: 4, ilkAdet: 4, alinan: 0, eksikNedeni: null, hedef: null, kisiAd: 'ORN Operatör', zaman: '2026-12-28T09:00:00+03:00', etiketler: ['ORN-ET-8'], lotlar: [], alinir: true };
    const RAFTAKI = kartCevabi([{ yer: 'raf', miktar: '5', statuId: 21, siradaki: SIRADAKI.op20Isli }], { fasonIsleri: [fasonIsi({ miktar: '9', nereden: 'ORN torna (4) · ORN-R-1 (5)' })] });

    it('"Sevkiyat alanına al" okutulan parçanın yerinden başlar, listenin ilkinden değil; alınınca kart yenilenir', async () => {
      let alindi = false;
      const { panel, istekler } = await ac({ 'RP:1': () => (alindi ? kartCevabi([{ yer: 'alan', miktar: '5', statuId: 21, siradaki: SIRADAKI.op20Isli }], { fasonIsleri: [fasonIsi({ eylemler: [{ anahtar: 'fasona-gonder', kayitId: null }] })] }) : RAFTAKI) }, {
        'GET /stok/fason-adimlari/202/tasima': () => json(200, TASIMA),
        'POST /stok/fason-adimlari/202/alana-tasi': () => { alindi = true; return json(200, { teslimler: [], birakmaId: null, etiketler: [], uyari: null }); },
      });
      await okut(panel, 'RP:1');
      const b = await blok(panel);
      expect(b.textContent).toContain('Fason: ORN Kaplama');
      expect(b.textContent).toContain('Bu iş için bekleyen: 9 adet. ORN torna (4) · ORN-R-1 (5)');
      expect(within(b).getByRole('button', { name: 'Gönder · 9 adet' })).toBeTruthy();
      fireEvent.click(within(await kart(panel)).getByRole('button', { name: /^Sevkiyat alanına al/ }));
      const p = await screen.findByRole('dialog', { name: /^Sevkiyat alanına al/ });
      expect((await within(p).findByLabelText<HTMLSelectElement>('Nereden')).selectedOptions[0]!.textContent).toBe('ORN-R-1 · 5 adet');
      fireEvent.click(within(p).getByRole('button', { name: 'Sevkiyat alanına al' }));
      await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ kaynakKonumId: 6, adet: 5, hedefKonumId: 90 }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Sevkiyat alanına al/ })).toBeNull());
      expect(await within(await kart(panel)).findByRole('button', { name: /^Gönder/ })).toBeTruthy();
      expect(within(await kart(panel)).queryByRole('button', { name: /^Sevkiyat alanına al/ })).toBeNull();
    });

    it('"Gönder" işin bekleyen adediyle, Depo işlerindeki pencereyi açar', async () => {
      const { panel } = await ac({ 'RP:1': RAFTAKI }, { 'GET /stok/depo-gonderim': () => json(200, ornekGonderim()) });
      await okut(panel, 'RP:1');
      fireEvent.click(within(await blok(panel)).getByRole('button', { name: /^Gönder/ }));
      const p = await screen.findByRole('dialog', { name: 'Fasona gönder' });
      expect((await within(p).findByRole<HTMLInputElement>('textbox', { name: /Gidecek adet/ })).value).toBe('9');
      expect(p.textContent).toContain('ORN Kaplama');
    });

    it('malzeme etiketi: alınmış etikette fason işi ve düğmesi yazar, teslim alınınca yenilenir', async () => {
      let alindi = false;
      const etiket = (): OkutCozCevabi => ({
        tur: 'teslim', kod: 'TS:55', teslim: ornekTeslim({ id: 55, no: 'TS-55', durum: 'teslim', uretimEmriId: 71 }), eylem: 'kapandi', guncel: null, adim: null,
        ...(alindi ? {} : { fasonIsleri: [fasonIsi({ durum: 'Teslim alınacak', ton: 'uyari', nereden: 'Çıkış alanı: ORN torna (4)', miktar: '4', birakilan: { adet: 4, bilgi: null, yerler: [{ konumId: 4, adet: 4 }] }, eylemler: [{ anahtar: 'fason-teslim-al', kayitId: 202 }] })] }),
      });
      const { panel, istekler } = await ac({ 'TS:55': etiket }, {
        'GET /stok/fason-adimlari/202/tasima': () => json(200, { ...TASIMA, birakmalar: [birakma] }),
        'POST /stok/fason-devirleri/8/teslim-al': () => { alindi = true; return json(200, { teslimler: [], birakmaId: null, etiketler: [], uyari: null }); },
      });
      await okut(panel, 'TS:55');
      const is = await within(panel).findByRole('region', { name: 'Fason işi' });
      expect(is.textContent).toContain('4 adetÇıkış alanı: ORN torna (4)');
      expect(is.textContent).toContain('OP 20 için fasona gidecek: ORN Kaplama');
      fireEvent.click(within(is).getByRole('button', { name: 'Teslim al' }));
      const p = await screen.findByRole('dialog', { name: /^Teslim al/ });
      fireEvent.click(await within(p).findByRole('button', { name: /^Teslim al/ }));
      await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ alinan: 4, hedefKonumId: 90 }));
      await waitFor(() => expect(within(panel).queryByRole('region', { name: 'Fason işi' })).toBeNull());
    });

    it('"Teslim al" yalnız okutulan yerin bırakmasıdır: aynı iş iki istasyondaysa öteki istasyonun parçası alınmaz', async () => {
      const is = fasonIsi({ miktar: '9', nereden: 'Çıkış alanı: ORN torna (4) · Bırakılmadı (5)', birakilan: { adet: 4, bilgi: null, yerler: [{ konumId: 4, adet: 4 }] },
        eylemler: [{ anahtar: 'fason-teslim-al', kayitId: 202 }, { anahtar: 'fasona-gonder', kayitId: null }, { anahtar: 'alana-al', kayitId: 202 }] });
      const c = kartCevabi([{ yer: 'taslama', miktar: '5', statuId: 21, siradaki: SIRADAKI.op20Isli }, { yer: 'torna', miktar: '4', statuId: 21, siradaki: SIRADAKI.op20Isli }], { fasonIsleri: [is] });
      const { panel, istekler } = await ac({ 'RP:1': c }, {
        'GET /stok/fason-adimlari/202/tasima': () => json(200, { ...TASIMA, birakmalar: [{ ...birakma, id: 9, konumId: 5, yerAd: 'ORN taşlama', adet: 2, ilkAdet: 2 }, birakma] }),
        'POST /stok/fason-devirleri/8/teslim-al': () => json(200, { teslimler: [], birakmaId: null, etiketler: [], uyari: null }),
      });
      await okut(panel, 'RP:1');
      const k = await kart(panel);
      const sec = (ad: RegExp) => { fireEvent.click(within(within(k).getByRole('region', { name: 'Lotun parçaları' })).getByRole('button', { name: ad })); };
      sec(/SFS6/);
      expect((await blok(panel)).textContent).toContain('SFS6');
      expect(within(k).queryByRole('button', { name: /^Teslim al/ })).toBeNull();
      expect(within(k).getByRole('button', { name: /^Sevkiyat alanına al/ }).textContent).toContain('Adet açılan pencerede');
      sec(/SFS5/);
      const ana = await within(k).findByRole('button', { name: /^Teslim al/ });
      expect(ana.textContent).toContain('4 adet');
      fireEvent.click(ana);
      const p = await screen.findByRole('dialog', { name: /^Teslim al/ });
      fireEvent.click(await within(p).findByRole('button', { name: /4 adedi elle al/ }));
      await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')).toMatchObject({ yol: '/stok/fason-devirleri/8/teslim-al', govde: { alinan: 4 } }));
    });

    it.each([['LOT:ORN-LOT-1', '4 adet teslim al', { okutuldu: true, okutulanlar: ['ORN-LOT-1'] }], ['LOT:ORN-LOT-9', '4 adedi elle al', { okutuldu: false, okutulanlar: [] }]])(
      'üretim etiketi okutulup "Teslim al"a basılınca etiket okutulmuş sayılır, bırakmaya uymayan sayılmaz: %s', async (kod, dugme, giden) => {
        const { refakat: _r, depoKarti: _d, kartSatirlari: _k, anaEylem: _a, ...uretim } = RAFTAKI;
        const c = { ...uretim, fasonIsleri: [fasonIsi({ miktar: '4', birakilan: { adet: 4, bilgi: null, yerler: [{ konumId: 4, adet: 4 }] }, eylemler: [{ anahtar: 'fason-teslim-al', kayitId: 202 }] })] };
        const { panel, istekler } = await ac({ [kod]: c }, {
          'GET /stok/fason-adimlari/202/tasima': () => json(200, { ...TASIMA, birakmalar: [{ ...birakma, lotlar: ['ORN-LOT-1'] }] }),
          'POST /stok/fason-devirleri/8/teslim-al': () => json(200, { teslimler: [], birakmaId: null, etiketler: [], uyari: null }),
        });
        await okut(panel, kod);
        fireEvent.click(within(await within(panel).findByRole('region', { name: 'Fason işi' })).getByRole('button', { name: 'Teslim al' }));
        const p = await screen.findByRole('dialog', { name: /^Teslim al/ });
        fireEvent.click(await within(p).findByRole('button', { name: dugme }));
        await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ alinan: 4, ...giden }));
      });

    it('malzeme etiketi: iş cevaptan düşse de açık pencere ve yazılan adet durur', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true }); onTestFinished(() => { vi.useRealTimers(); });
      let dustu = false;
      const etiket = (): OkutCozCevabi => ({
        tur: 'teslim', kod: 'TS:55', teslim: ornekTeslim({ id: 55, no: 'TS-55', durum: 'teslim', uretimEmriId: 71 }), eylem: 'kapandi', guncel: null, adim: null,
        ...(dustu ? {} : { fasonIsleri: [fasonIsi({ miktar: '4', birakilan: { adet: 4, bilgi: null, yerler: [{ konumId: 4, adet: 4 }] }, eylemler: [{ anahtar: 'fason-teslim-al', kayitId: 202 }] })] }),
      });
      const { panel } = await ac({ 'TS:55': etiket }, { 'GET /stok/fason-adimlari/202/tasima': () => json(200, { ...TASIMA, birakmalar: [birakma] }) });
      await okut(panel, 'TS:55');
      fireEvent.click(within(await within(panel).findByRole('region', { name: 'Fason işi' })).getByRole('button', { name: 'Teslim al' }));
      const p = await screen.findByRole('dialog', { name: /^Teslim al/ });
      fireEvent.change(await within(p).findByLabelText('Gördüğünüz adet'), { target: { value: '2' } });
      dustu = true;
      await vi.advanceTimersByTimeAsync(61_000);
      await waitFor(() => expect(within(panel).queryByRole('region', { name: 'Fason işi' })).toBeNull());
      expect(within(screen.getByRole('dialog', { name: /^Teslim al/ })).getByLabelText<HTMLInputElement>('Gördüğünüz adet').value).toBe('2');
    });

    it('üretim etiketi: kartı olmayan parçada da fason işi yazar', async () => {
      const { refakat: _r, depoKarti: _d, kartSatirlari: _k, anaEylem: _a, ...uretim } = RAFTAKI;
      const { panel } = await ac({ 'MLZ-1': uretim });
      await okut(panel, 'MLZ-1');
      const is = await within(panel).findByRole('region', { name: 'Fason işi' });
      expect(within(is).getAllByRole('button').map((b) => b.textContent)).toEqual(['Gönder · 9 adet', 'Sevkiyat alanına al']);
    });
  });

  it('kabul 9: iptal kart bugünkü kartla açılır', async () => {
    const { panel } = await ac({ 'RP:1': { ...RAFTA, refakat: { ...REFAKAT, durum: 'iptal' } } });
    await okut(panel, 'RP:1');
    expect(await within(panel).findByRole('region', { name: 'Okutma sonucu' })).toBeTruthy();
    expect(within(panel).queryByRole('article')).toBeNull();
  });
});
