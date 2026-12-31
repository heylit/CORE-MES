import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 5114: işin dört adımı (Teslim al, Hazırlık, Üretim, Teslim et) ekranın en altında; yalnız görünüm değiştirir. Paket, malzeme ve adlar uydurmadır.
const boy = (w: number, h = 800) => {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
};
beforeEach(() => { boy(1280); });
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear();
  Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
});

const uzun = { timeout: 10000 } as const;
const YERI = { id: 4, kod: 'IST-1', ad: 'Deneme tezgah' };
const paket = (n: number, emirli = true) => ({
  id: `akis-${String(n)}`, no: `UE-DENEME-${String(n)}`, opType: 'cnc', st: {}, partNo: 'DN-1', part: `Deneme parça ${String(n)}`, rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], samp: [], steps: [], ...(emirli ? { tmi: { emirId: n, isEmriId: n, opNo: 10, hatali: 0, saglam: 3 } } : {}), seq: n,
  status: 'published', version: 1, dirty: false, createdAt: n, updatedAt: n + 1, publishedAt: n + 1, by: 'Deneme',
});
const parca = (o: object = {}) => ({
  malzemeId: 9, kod: 'DN-1', ad: 'Örnek mil', partiId: 5, partiEtiketi: 'ORN-L5', statuId: 2, miktar: '3.000', yolda: '0', uretimEmriId: 61, emirNo: 'UE-DENEME-61', urunAd: 'Deneme parça 61', getiren: null, gelis: null, koken: 'uretim',
  sonraki: { istasyonId: 7, kod: 'IST-7', ad: 'Örnek taşlama', opNo: 20 }, sonrakiYok: null, sonrakiAdim: null, kaliteDurumu: 'serbest', ...o,
});
const isi = (emirId: number, ad: string, istasyonda: string) => ({
  uretimEmriId: emirId, emirNo: `UE-DENEME-${String(emirId)}`, opNo: 10, adimAd: 'Torna', urunAd: null, urunKod: null, calisiyor: false, siradaki: true, kalanAdet: 20,
  malzemeler: [{ malzemeId: 7, kod: 'ORN-HM', ad, birim: 'adet', birAdet: '1', gereken: '20.000', istasyonda, emreVerilen: '0', yolda: '0', eksik: false, tasinan: false, yerler: [], istek: null }],
});
const talimat = (id: number, ad: string) => ({
  id, sira: id, ad, aciklama: null, asama: 'on_hazirlik', zorunlu: true, kontrol: null, tamam: false, tamamlayan: null, tamamlanma: null, kanit: null, gecenNot: null, buNot: null, talimat: null,
});
interface Kurulum { paketler: object[]; durum?: string; iyi?: number; cikan?: object[]; edilen?: object[]; kisi?: Deneme; tur?: string; stok?: Record<string, unknown> }
const KISI: Deneme = { ...OPERATOR, istasyon: 'IST-1', kullanici: { ...OPERATOR.kullanici, islemler: [...OPERATOR.kullanici.islemler, 'stok.istek'] } };
function ac({ paketler, durum = 'queued', iyi = 0, cikan = [], edilen = [], kisi = KISI, tur = 'cnc', stok = {} }: Kurulum): Istek[] {
  const istekler = sunucuKur(kisi, { belgeler: {
    pkgs: paketler.map((p) => ({ kimlik: (p as { id: string }).id, surum: 1, govde: p })),
    results: paketler.map((p, i) => { const { id, no } = p as { id: string; no: string }; return { kimlik: id, surum: 1, govde: { id, no, state: i === 0 ? durum : 'queued', good: i === 0 ? iyi : 0, scrap: 0, meas: {}, pins: [], at: Date.now() + (i === 0 ? 1 : 0) } }; }),
    kv: [{ kimlik: 'plant', surum: 1, govde: { v: { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: tur }], mcs: [] } } }],
  } });
  const uclar: Record<string, unknown> = {
    '/stok/teslim-kutusu': { gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [YERI], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [] },
    '/stok/teslim-kutusu/is-malzemeleri': { isler: [isi(61, 'Örnek çubuk', '20.000'), isi(62, 'Örnek levha', '20.000')] },
    '/stok/teslim-kutusu/sepet': { istasyon: YERI, emirler: [], satirlar: cikan },
    '/stok/teslim-kutusu/sepet/gelecek': { satirlar: [] },
    '/stok/teslim-kutusu/istasyon-sepetleri': { istasyon: YERI, gelen: { bekleyen: [], yolda: [] }, cikan, edilen },
    '/uretim-emirleri/61': { adimlar: [talimat(1, 'Örnek aparatı bağla')] },
    '/uretim-emirleri/62': { adimlar: [talimat(2, 'Örnek mengene'), talimat(3, 'Örnek takım')] },
    ...stok,
  };
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const u = uclar[new URL(String(adres), 'http://x').pathname.replace(/^\/api/, '')];
    const c = typeof u === 'function' ? await (u as () => unknown)() : u;
    if (c === undefined || (istek?.method ?? 'GET') !== 'GET') return asil(adres, istek);
    return c === 'bozuk' ? new Response(JSON.stringify({ kod: 'HATA', mesaj: 'x' }), { status: 500 }) : new Response(JSON.stringify(c), { status: 200 });
  });
  arkonAc('/uretim-terminali');
  return istekler;
}
type Id = 'al' | 'hazirlik' | 'uretim' | 'et';
const adim = (id: Id) => document.querySelector<HTMLButtonElement>(`.tc-akis [data-adim="${id}"]`);
const yazilar = () => (['al', 'hazirlik', 'uretim', 'et'] as const).map((id) => adim(id)?.querySelector('small')?.textContent ?? null);
const gelsin = (l: (string | null)[]) => waitFor(() => { expect(yazilar()).toEqual(l); }, uzun);
const bas = async (id: Id) => { fireEvent.click(await waitFor(() => { expect(adim(id)).not.toBeNull(); return adim(id)!; }, uzun)); };
const olaylar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/events/ekle');
const sekmeler = () => within(screen.getByRole('navigation', { name: /^(Açılır sekmeler|Terminal görünümleri)$/ }));

describe('iş akışı ekranda (5114)', () => {
  it('adım sırası, şimdiki adım ve ekrandaki işin numarası', async () => {
    ac({ paketler: [paket(61)] });
    await gelsin(['Elde 20', '1 madde', 'Başlamadı', 'Parça yok']);
    const serit = screen.getByRole('navigation', { name: 'İşin adımları: UE-DENEME-61' });
    expect(within(serit).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Teslim al, Elde 20', 'Hazırlık, 1 madde', 'Üretim, Başlamadı', 'Teslim et, Parça yok']);
    expect([...serit.querySelectorAll('[aria-current="step"]')].map((x) => (x as HTMLElement).dataset['adim'])).toEqual(['hazirlik']);
  }, 40000);

  // 5347: ayar bilgisi paketten okunur; ayar yapılmadan tik çıkmaz.
  it.each([[false, 'queued', 'Ayar yapılmadı, 60\u00a0dk'], [true, 'queued', 'Ayar yapıldı'], [true, 'running', 'Tamam'], [false, 'running', 'Ayar kaydı yok']] as const)('ayar yapıldı mı %s, iş %s: Hazırlık "%s"', async (ayarYapildi, hal, yazi) => {
    const p = paket(61);
    ac({ paketler: [{ ...p, setup: 60, tmi: { ...p.tmi, hal, ayarYapildi } }], stok: { '/uretim-emirleri/61': { adimlar: [] } } });
    await waitFor(() => { expect(yazilar()[1]).toBe(yazi); }, uzun);
    expect(adim('hazirlik')!.dataset['hal'] === 'bitti').toBe(yazi === 'Tamam');
  }, 40000);

  it('5347: ayar bilgisi taşımayan işte (bölünmüş işin parçası) ayar yapıldı da yapılmadı da denmez, tik çıkmaz', async () => {
    const p = paket(61);
    ac({ paketler: [{ ...p, setup: 60, tmi: { ...p.tmi, hal: 'running' } }], stok: { '/uretim-emirleri/61': { adimlar: [] } } });
    await waitFor(() => { expect(yazilar()[1]).toBe('Maddeler tamam'); }, uzun);
    expect(adim('hazirlik')!.dataset['hal']).not.toBe('bitti');
  }, 40000);

  // Aynı istasyonda iki adımı olan işte malzeme ekrandaki adımındır; öteki adımın dolu malzemesi eksiği örtmez.
  it.each([[10, 'Elde 20', 'uretim'], [20, '20 eksik', 'al']] as const)('OP %i ekrandayken Teslim al adımı ve sayfası o adımın malzemesini yazar', async (op, al, simdiki) => {
    const p = paket(61), adimli = (opNo: number, istasyonda: string) => ({ ...isi(61, `Örnek girdi ${String(opNo)}`, istasyonda), opNo, calisiyor: opNo === 10, siradaki: opNo === 10 });
    ac({ paketler: [{ ...p, tmi: { ...p.tmi, opNo: op } }], stok: { '/uretim-emirleri/61': { adimlar: [] }, '/stok/teslim-kutusu/is-malzemeleri': { isler: [adimli(10, '20.000'), adimli(20, '0.000')] } } });
    await gelsin([al, 'Zorunlu madde yok', 'Başlamadı', 'Parça yok']);
    expect(document.querySelector<HTMLElement>('.tc-akis [aria-current="step"]')?.dataset['adim']).toBe(simdiki);
    await bas('al');
    expect(await screen.findByText(`Örnek girdi ${String(op)}`, undefined, uzun)).toBeTruthy();
  }, 40000);

  // Kabul 5: hangi teslimin alınacağı belirsizken onay sorulmaz, liste açılır.
  it.each([[1, true], [2, false]] as const)('%i teslim yoldayken Teslim al: onay sorulur mu %s', async (n, onay) => {
    const uc = (kod: string, istasyonId: number | null) => ({ konumId: 40, kod, ad: null, istasyonId });
    const gelenler = Array.from({ length: n }, (_, i) => ({ id: 81 + i, no: `TS-ORN-${String(i)}`, malzemeId: 7, malzemeAd: 'Örnek çubuk', birim: 'adet', miktar: '5.000', surum: 1, durum: 'yolda', partiId: null, statuId: null, uretimEmriId: 61, emirNo: 'UE-DENEME-61',
      istekId: null, aciklama: null, alinan: null, redNedeni: null, gonderenAd: 'Örnek', kapatanAd: null, aliciAd: null, gonderim: '2026-12-24T08:00:00Z', kapanis: null, kaynak: uc('ORN-DEPO', null), hedef: uc('IST-1', 4), kaliteDurumu: 'serbest' }));
    const istekler = ac({ paketler: [paket(61)], stok: { '/stok/teslim-kutusu': { gelenler, gonderdiklerim: [], isteklerim: [], istasyonlar: [YERI], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [] },
      '/stok/teslim-kutusu/istasyon-sepetleri': { istasyon: YERI, gelen: { bekleyen: [], yolda: gelenler }, cikan: [], edilen: [] } } });
    await waitFor(() => { expect(yazilar()[0]).toBe(`${String(n * 5)} geldi`); }, uzun);
    await bas('al');
    await waitFor(() => { expect([screen.queryByText('Teslim alıyor musunuz?') !== null, document.querySelector('.tc-ay1-malzeme') !== null]).toEqual([onay, !onay]); }, uzun);
    expect(istekler.filter((i) => i.yontem === 'POST' && i.yol.startsWith('/stok/'))).toEqual([]);
  }, 40000);

  // T14: şerit elin dayandığı kenardadır; basmak kayıt yazmaz. İşin başlamadığını gerçek düğmeyle tarayıcı testi ölçer (uretim-terminali-is-akisi).
  it.each([360, 768, 1280])('%i: dört adıma her görünümde çift basış kayıt yazmaz, iş "Başlamadı" kalır', async (en) => {
    boy(en, 900);
    const istekler = ac({ paketler: [paket(61)], cikan: [parca()], stok: { '/uretim-emirleri/61': { adimlar: [] } } });
    await gelsin(['Elde 20', 'Zorunlu madde yok', 'Başlamadı', '3 hazır']);
    for (const ad of [/^(İşim|Rota)/, /^Resim/, /^Sıradaki/, /^Bildirim/]) {
      fireEvent.click(sekmeler().getByRole('button', { name: ad }));
      for (const id of ['al', 'hazirlik', 'et', 'uretim'] as const) { await bas(id); await bas(id); }
    }
    await act(() => new Promise<void>((r) => { setTimeout(r, 400); }));
    expect([olaylar(istekler), istekler.filter((i) => i.yontem === 'POST' && i.yol.startsWith('/stok/'))]).toEqual([[], []]);
    expect([adim('uretim')?.querySelector('small')?.textContent, document.querySelector('[data-basla-isigi]') !== null]).toEqual(['Başlamadı', true]);
  }, 60000);

  // T10: "Edildi" sayıma değil teslim edilene bakar.
  it.each([
    ['parça teslim edilmiş', [], [{ malzemeId: 9, kod: 'DN-1', miktar: '20' }], ['Edildi', 'bitti']],
    ['parça fasona gidecek', [parca({ miktar: '20.000', sonraki: null, sonrakiYok: 'fason' })], [], ['20 fasona', 'sonra']],
    ['sonraki yeri belirsiz', [parca({ miktar: '20.000', sonraki: null, sonrakiYok: 'rota-disi' })], [], ['Yeri belirsiz', 'uyari']],
    ['kalite kararı bekliyor', [parca({ miktar: '20.000', kaliteDurumu: 'karar_bekliyor' })], [], ['20 kalitede', 'sonra']],
  ] as const)('bitmiş işte %s', async (_ad, cikan, edilen, beklenen) => {
    ac({ paketler: [paket(61)], durum: 'done', iyi: 20, cikan: [...cikan], edilen: [...edilen] });
    await waitFor(() => { expect([adim('et')?.querySelector('small')?.textContent, adim('et')?.dataset['hal']]).toEqual(beklenen); }, uzun);
  }, 40000);

  // T2: bilinmeyen, "yok" ya da "tamam" yazmaz.
  it('okunamayan malzeme ve talimat uyarıdır; malzeme yetkisi olmayanda adım kapalıdır', async () => {
    ac({ paketler: [paket(61)], stok: { '/stok/teslim-kutusu/istasyon-sepetleri': 'bozuk', '/uretim-emirleri/61': 'bozuk' } });
    await gelsin(['Okunmadı', 'Okunmadı', 'Başlamadı', 'Okunmadı']);
    expect((['al', 'hazirlik', 'et'] as const).map((id) => adim(id)?.dataset['hal'])).toEqual(['uyari', 'uyari', 'uyari']);
    cleanup();
    ac({ paketler: [paket(61)], kisi: { ...KISI, kullanici: { ...KISI.kullanici, islemler: KISI.kullanici.islemler.filter((x) => x !== 'stok.istek') } } });
    await gelsin(['Yetki yok', '1 madde', 'Başlamadı', 'Yetki yok']);
    expect([adim('al')?.disabled, adim('et')?.disabled, adim('hazirlik')?.disabled]).toEqual([true, true, false]);
  }, 40000);

  // T18: önizleme açıkken adımlar ekrandaki işindir.
  it.each([360, 1280])('%i: sıradaki işe bakılırken Hazırlık ekrandaki işin talimatını açar; Üretim önizlemeyi kapatır', async (en) => {
    boy(en, 900);
    ac({ paketler: [paket(61), paket(62)] });
    await gelsin(['Elde 20', '1 madde', 'Başlamadı', 'Parça yok']);
    const onizle = async () => {
      fireEvent.click(sekmeler().getByRole('button', { name: /^Sıradaki/ }));
      fireEvent.click((await screen.findAllByText(/UE-DENEME-62/, undefined, uzun))[0]!);
      await screen.findByRole('region', { name: 'Önizleme: Deneme parça 62' }, uzun);
    };
    await onizle();
    expect(yazilar()).toEqual(['Elde 20', '1 madde', 'Başlamadı', 'Parça yok']);
    await bas('hazirlik');
    expect((await screen.findAllByText(/Örnek aparatı bağla/, undefined, uzun)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Örnek mengene/)).toBeNull();
    expect(screen.queryByRole('region', { name: /^Önizleme: / })).toBeNull();
    if (en === 360) fireEvent.click(document.querySelector<HTMLElement>('.tc-ay1-geri-basligi button')!);
    await onizle();
    await bas('al');
    expect(await screen.findByText('Örnek çubuk', undefined, uzun)).toBeTruthy();
    expect(screen.queryByText('Örnek levha')).toBeNull();
    await bas('uretim');
    await waitFor(() => { expect(screen.queryByRole('region', { name: /^Önizleme: / })).toBeNull(); });
    expect(document.querySelector('.tc-ay1-malzeme')).toBeNull();
  }, 60000);

  // T13: talimata bakıp dönmek sayımı ve işi değiştirmez.
  it('çalışan işte Hazırlık talimatı açar, Üretim işe döner; sayı aynıdır, Başlat çerçevelenmez', async () => {
    boy(360, 780);
    const istekler = ac({ paketler: [paket(61)], durum: 'running', iyi: 3, stok: { '/uretim-emirleri/61': { adimlar: [] } } });
    await waitFor(() => { expect(yazilar()[2]).toBe('17 kaldı'); }, uzun);
    await bas('hazirlik');
    expect(await screen.findByRole('heading', { name: 'Talimat ve hazırlık' }, uzun)).toBeTruthy();
    expect(adim('hazirlik')?.dataset['acik']).toBe('');
    await bas('uretim');
    expect(await screen.findByRole('group', { name: 'İş eylemleri' }, uzun)).toBeTruthy();
    expect([yazilar()[2], document.querySelector('[data-basla-isigi]'), istekler.filter((i) => i.yol === '/arkon/kayitlar/counts/ekle')]).toEqual(['17 kaldı', null, []]);
  }, 40000);

  // Malzemesi eksik (elde 12, gereken 20) ya da yeten (20) iş; önceki istasyonda 5 parça bekler. Şerit ile basınca açılan yer aynı kurala bakar.
  const onceden = { malzemeId: 7, kod: 'ORN-HM', ad: 'Örnek çubuk', partiId: null, partiEtiketi: null, statuId: null, miktar: '5.000', yolda: '0', uretimEmriId: 61, emirNo: 'UE-DENEME-61', urunAd: null, getiren: null, gelis: null, koken: 'uretim',
    sonraki: null, sonrakiYok: null, sonrakiAdim: null, kaliteDurumu: 'serbest', kaynak: { id: 41, kod: 'IST-0', ad: 'Örnek kesim', istasyonId: 9 } };
  const bekleyenli = (istasyonda: string, satir: object = onceden) => ({
    '/stok/teslim-kutusu/is-malzemeleri': { isler: [isi(61, 'Örnek çubuk', istasyonda)] }, '/stok/teslim-kutusu/sepet/gelecek': { satirlar: [satir] },
    '/stok/teslim-kutusu/istasyon-sepetleri': { istasyon: YERI, gelen: { bekleyen: [satir], yolda: [] }, cikan: [], edilen: [] },
  });
  it.each<[string, Record<string, unknown>, string, boolean]>([
    ['eldeki yetmiyor', bekleyenli('12.000'), '5 geldi', true],
    ['eldeki yetiyor', bekleyenli('20.000'), 'Elde 20', false],
    ['bekleyen hiçbir girdinin değil', bekleyenli('12.000', { ...onceden, malzemeId: 99, kod: 'ORN-BASKA' }), '8 eksik', false],
  ])('önceki istasyonda bekleyen parça: %s', async (_ad, stok, yazi, alinir) => {
    const istekler = ac({ paketler: [paket(61)], stok: { ...stok, '/uretim-emirleri/61': { adimlar: [] } } });
    await gelsin([yazi, 'Zorunlu madde yok', 'Başlamadı', 'Parça yok']);
    expect(adim('al')?.dataset['hal'] === 'simdi').toBe(alinir);
    await bas('al');
    // "geldi" diyen şerit alınacak tek parçanın onayını sorar; demeyen yalnız malzeme listesini açar.
    await waitFor(() => { expect([screen.queryByText('Teslim alıyor musunuz?') !== null, document.querySelector('.tc-ay1-malzeme') !== null]).toEqual([alinir, !alinir]); }, uzun);
    expect(istekler.filter((i) => i.yontem === 'POST' && i.yol.startsWith('/stok/'))).toEqual([]);
  }, 40000);

  it('malzeme listesinde olmayan iş: önce "Okunuyor", yeniden okununca gerçek hâl; bu arada Teslim et bildiğini yazar', async () => {
    let sira = 0, birak: (c: object) => void = () => undefined;
    const yeni = new Promise<object>((r) => { birak = r; });
    const stok = { '/uretim-emirleri/61': { adimlar: [] }, '/stok/teslim-kutusu/is-malzemeleri': () => ((sira += 1) === 1 ? { isler: [isi(62, 'Örnek levha', '20.000')] } : yeni) };
    ac({ paketler: [paket(61)], cikan: [parca()], stok });
    await gelsin(['Okunuyor', 'Zorunlu madde yok', 'Başlamadı', '3 hazır']);
    await waitFor(() => { expect(sira).toBeGreaterThan(1); }, uzun);
    birak({ isler: [isi(61, 'Örnek çubuk', '0.000')] });
    await gelsin(['20 eksik', 'Zorunlu madde yok', 'Başlamadı', '3 hazır']);
  }, 40000);

  it.each<[string, object, string]>([
    ['bekleyen parça sayılmaz', { bekleyen: [onceden], yolda: [] }, 'Bitti'],
    ['yoldaki teslim sayılır', { bekleyen: [onceden], yolda: [{ id: 81, no: 'TS-ORN-1', malzemeId: 7, kod: 'ORN-HM', malzemeAd: 'Örnek çubuk', birim: 'adet', miktar: '5.000' }] }, 'Geldi'],
  ])('biten işte %s', async (_ad, gelen, yazi) => {
    ac({ paketler: [paket(61)], durum: 'done', iyi: 20, stok: { '/stok/teslim-kutusu/is-malzemeleri': { isler: [] }, '/stok/teslim-kutusu/istasyon-sepetleri': { istasyon: YERI, gelen, cikan: [], edilen: [] } } });
    await waitFor(() => { expect(yazilar()[0]).toBe(yazi); }, uzun);
  }, 40000);

  // T9, T20: şerit yalnız emirli işte; olmayan her hâlde bilgisayarda Malzeme ve Talimatlar'a yol vardır, telefonda sekmeler üstte kalır.
  it.each([
    ['emir bağı olmayan iş', { paketler: [paket(61, false)] }, true], ['iş yok', { paketler: [] }, true], ['kalite istasyonu', { paketler: [paket(61)], tur: 'kalite' }, false],
  ] as const)('şerit yok: %s', async (_ad, k, malzeme) => {
    ac({ ...k, paketler: [...k.paketler] });
    const l = () => sekmeler().getAllByRole('button').map((b) => b.querySelector('span')?.textContent);
    await waitFor(() => { expect(document.querySelector('.tc-akis')).toBeNull(); expect(l()).toContain('Talimatlar'); expect(l().includes('Malzeme')).toBe(malzeme); }, uzun);
    cleanup(); window.localStorage.clear();
    boy(360, 780);
    ac({ ...k, paketler: [...k.paketler] });
    const nav = await screen.findByRole('navigation', { name: 'Terminal görünümleri' }, uzun);
    await waitFor(() => { expect(document.querySelector('.tc-akis')).toBeNull(); }, uzun);
    expect([nav.closest('.tc-ay1-alt'), nav.hasAttribute('data-ust')]).toEqual([null, true]);
  }, 60000);
});
