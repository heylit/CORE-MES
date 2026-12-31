import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KatalogKartiKaydetGovdesi, KatalogOnayaGonderGovdesi } from '#paylasilan/sozlesme/malzemeler.ts';
import { ORNEK_AYAR, ORNEK_KARTLAR } from '../ornek-veri.ts';
import { json, OKUYAN, sunucuKur, YAZAN, yeniEkranAc, type Istek, type Yanit } from '../test-ortak.tsx';

const ADRES = '/malzemeler/toplu';
beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

// Kaydedilen kartlar listeye girer; `red` kartın adına ya da sırasına göre cevabı değiştirir.
function sunucu(red: (sira: number, govde: KatalogKartiKaydetGovdesi) => Response | 'cevapsiz' | null | Promise<null> = () => null, ek: Record<string, Yanit> = {}) {
  const acilan = new Map<string, Record<string, unknown>>();
  let sira = 0;
  const kaydet: Record<string, Yanit> = {};
  const istekler = sunucuKur(YAZAN, new Proxy({
    'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [...ORNEK_KARTLAR.satirlar, ...[...acilan].map(([kimlik, kayit], i) => ({ kimlik, no: 100 + i, kayit, surum: 1 }))] }),
    ...kaydet, ...ek,
  } as Record<string, Yanit>, {}));
  const asil = fetch;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const kimlik = /\/malzeme-katalogu-kartlari\/([^/]+)\/kaydet$/.exec(adres)?.[1];
    if (kimlik === undefined) return asil(adres, secenek);
    const govde = JSON.parse(String(secenek!.body)) as KatalogKartiKaydetGovdesi;
    istekler.push({ yontem: 'POST', yol: adres.replace('/api', ''), govde });
    const kod = `ORN-${String(++sira)}`;
    const cevap = await red(sira, govde);
    if (cevap instanceof Response) return cevap;
    if (acilan.has(kimlik)) return json(409, { kod: 'CAKISMA', mesaj: 'Bu kartı başka biri değiştirdi.', ayrinti: { surum: 1 } });
    acilan.set(kimlik, { ...govde.kayit, onay: { durum: 'taslak', red: {} }, com: { ...(govde.kayit['com'] as object), kod } });
    if (cevap === 'cevapsiz') throw new TypeError('Failed to fetch');
    return json(200, { id: kimlik, stok_kodu: kod, surum: 1 });
  }));
  return { istekler, acilan };
}
const kayitlar = (l: readonly Istek[]) => l.filter((x) => x.yol.endsWith('/kaydet')).map((x) => x.govde as KatalogKartiKaydetGovdesi);

const izgara = () => screen.findByRole('grid', { name: 'Toplu malzeme ekleme' });
const sutunNo = (ad: string) => screen.getAllByRole('columnheader').findIndex((x) => x.textContent === ad) - 1;
const hucre = (r: number, ad: string) => screen.getByRole('grid').querySelector<HTMLElement>(`td[data-r="${String(r)}"][data-c="${String(sutunNo(ad))}"]`)!;
const sec = (r: number, ad: string) => { fireEvent.pointerDown(hucre(r, ad), { button: 0, pointerType: 'mouse' }); fireEvent.pointerUp(hucre(r, ad)); };
const yapistir = async (r: number, ad: string, metin: string) => {
  await izgara();
  sec(r, ad);
  const g = screen.getByRole('grid');
  fireEvent(g, createEvent.paste(g, { clipboardData: { getData: () => metin } }));
};
const dugme = (ad: RegExp | string) => screen.getByRole<HTMLButtonElement>('button', { name: ad });

describe('toplu malzeme ekleme', () => {
  it('katalogdan açılır; yalnız okuyan ne düğmeyi ne sayfayı görür', async () => {
    sunucu();
    yeniEkranAc('/malzemeler');
    fireEvent.click(await screen.findByRole('button', { name: 'Toplu ekle' }));
    expect(await izgara()).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe(ADRES);
    expect(dugme('Taslağa kaydet (0)').disabled).toBe(true);
    cleanup();
    sunucuKur(OKUYAN);
    yeniEkranAc('/malzemeler');
    await screen.findByText('2 kart', { selector: '.tc-mk-sayac' });
    expect(screen.queryByRole('button', { name: 'Toplu ekle' })).toBeNull();
    cleanup();
    yeniEkranAc(ADRES);
    expect(await screen.findByText('Bu bölümü görme yetkin yok.')).toBeTruthy();
  });

  it('yerlilikte yazılan yüzde işareti düşer (5430)', async () => {
    sunucu();
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme türü', 'Tür\tAd\tYerlilik\nMamul\tORN kapak\t%72,5\nMamul\tORN gövde\t60 %');
    expect([0, 1].map((r) => hucre(r, 'Yerlilik %').textContent)).toEqual(['72,5', '60']);
  });
  it('hücrelerden yazılan hammadde adetle kaydolur; ölçüsü ad sütununda, hatalı satırda ve kayıttan sonra da görünür (5430)', async () => {
    const { istekler } = sunucu();
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme türü', 'Tür\tCins\tForm\tKalite\tÖlçü\tDurum\nHammadde\tAlüminyum\tYuvarlak çubuk\t6082\tØ41x3000\tT6\nHammadde\tPaslanmaz\tYuvarlak çubuk\t6082\tØ42x3000');
    const kisa = '6082 Ø41x3000 T6 Yuvarlak çubuk';
    expect([hucre(0, 'Oluşacak ad').textContent, hucre(0, 'Birim').textContent, hucre(0, 'Malzeme / ad').textContent]).toEqual([expect.stringContaining('6082'), 'adet', kisa]);
    expect([hucre(1, 'Kontrol').textContent, hucre(1, 'Malzeme / ad').textContent]).toEqual(['Cins ve kalite uymuyor', '6082 Ø42x3000 Yuvarlak çubuk']);
    fireEvent.click(dugme('Taslağa kaydet (1)'));
    await screen.findByText('1 malzeme taslağa düştü.');
    expect(hucre(0, 'Malzeme / ad').textContent).toBe(kisa);
    expect(kayitlar(istekler)[0]!.kayit).toMatchObject({ grade: '6082', form: 'cubuk', dims: { d: 41, l: 3000 }, com: { birim: 'adet' } });
  });
  it('başlıklı karışık liste bir kerede yapışır, hazır satırlar taslak kart olur, eksik satır tabloda kalır (K2)', async () => {
    const { istekler } = sunucu((_s, g) => (JSON.stringify(g.kayit).includes('ORN gövde') ? json(400, { kod: 'DOGRULAMA', mesaj: 'ORN ret nedeni.' }) : null));
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme türü', 'Tür\tMalzeme adı\tStok kodu\tResim no\nHammadde\t6082 T6 Ø50x3000\tX1\t\nMamul\tORN gövde\tX2\tORN-R-1\nSarf\tORN tel\t\t\nHammadde\t304 levha 3x1500x3000\t\t\n');
    expect(screen.getByRole('grid').textContent).toContain('ORN gövde');
    expect(screen.getByText(/gizli sütun atlandı: Stok kodu/)).toBeTruthy();
    expect(hucre(2, 'Kontrol').textContent).toBe('Kategori seçilmedi');
    fireEvent.click(dugme('Taslağa kaydet (3)'));
    expect(await screen.findByText('2 malzeme taslağa düştü.')).toBeTruthy();
    // Bant ile durum satırı aynı sayıları yazar; reddedilen satır "hazır" sayılmaz.
    expect(screen.getByText('1 satır düzeltme bekliyor, 1 satır kaydedilemedi.')).toBeTruthy();
    const durum = dugme(/1 satır bekliyor/).closest('.tc-ht-durum')!.textContent;
    expect(durum).toContain('0 hazır');
    expect(durum).toContain('1 kaydedilemedi');
    const g = kayitlar(istekler);
    expect(g.map((x) => [(x.kayit['onay'] as { durum: string }).durum, x.ozet.onay_durumu, x.surum])).toEqual([['taslak', 'taslak', null], ['taslak', 'taslak', null], ['taslak', 'taslak', null]]);
    expect([hucre(0, 'Kontrol').textContent, hucre(1, 'Kontrol').textContent, hucre(3, 'Kontrol').textContent]).toEqual(['ORN-1', 'Kaydedilmedi', 'ORN-3']);
    sec(1, 'Malzeme / ad');
    expect(screen.getByText('Satır 2: ORN ret nedeni.')).toBeTruthy();
    // İkinci basışta yalnız kalan gider.
    fireEvent.click(dugme('Yeniden dene (1)'));
    await waitFor(() => { expect(kayitlar(istekler)).toHaveLength(4); });
    expect(kayitlar(istekler)[3]!.kayit['id']).toBe(g[1]!.kayit['id']);
  });

  it('kart listesi satır başına değil sonda bir kez okunur', async () => {
    const { istekler } = sunucu();
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000\n6082 Ø41x3000\n6082 Ø42x3000');
    const once = istekler.filter((x) => x.yontem === 'GET' && x.yol.startsWith('/malzeme-katalogu-kartlari')).length;
    fireEvent.click(dugme('Taslağa kaydet (3)'));
    await screen.findByText('3 malzeme taslağa düştü.');
    expect(istekler.filter((x) => x.yontem === 'GET' && x.yol.startsWith('/malzeme-katalogu-kartlari')).length - once).toBe(1);
  });

  it('K3: kart yazılıp cevabı kaybolursa sıra durur; yeniden denenince ikinci kart açılmaz, satır kaydedildi olur', async () => {
    const { istekler, acilan } = sunucu((s) => (s === 1 ? 'cevapsiz' : null));
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000\n6082 Ø41x3000');
    fireEvent.click(dugme('Taslağa kaydet (2)'));
    expect(await screen.findByText(/2 satır kaydedilmedi, tabloda duruyor/)).toBeTruthy();
    expect([acilan.size, kayitlar(istekler).length]).toEqual([1, 1]);
    fireEvent.click(await screen.findByRole('button', { name: 'Taslağa kaydet (2)' }));
    expect(await screen.findByText('2 malzeme taslağa düştü.')).toBeTruthy();
    expect([acilan.size, hucre(0, 'Kontrol').textContent]).toEqual([2, 'ORN-1']);
  });

  it('S5: satırın kimliği istekten önce saklanır; sayfa kayıt sürerken kapanıp açılınca aynı kart denenir', async () => {
    let sakli = '';
    const { acilan } = sunucu((s) => { if (s === 1) { sakli = localStorage.getItem('tmi-malzemeler-toplu-7') ?? ''; return 'cevapsiz'; } return null; });
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000');
    fireEvent.click(dugme('Taslağa kaydet (1)'));
    await screen.findByText(/1 satır kaydedilmedi/);
    expect(sakli).toContain([...acilan.keys()][0]!);
    cleanup();
    yeniEkranAc(ADRES);
    await izgara();
    fireEvent.click(await screen.findByRole('button', { name: 'Yeniden dene (1)' }));
    await screen.findByText('1 malzeme taslağa düştü.');
    expect(acilan.size).toBe(1);
    expect(localStorage.getItem('tmi-malzemeler-toplu-7')).toBeNull();
  });

  it('kayıt sürerken ekrandan çıkılırsa geç gelen cevap, yeniden açılan ekranın sakladığını ezmez', async () => {
    let birak: () => void = () => undefined;
    const bekleyen = new Promise<void>((tamam) => { birak = tamam; });
    sunucu();
    const asil = fetch;
    vi.stubGlobal('fetch', async (adres: string, secenek?: RequestInit) => { const c = await asil(adres, secenek); if (adres.endsWith('/kaydet')) await bekleyen; return c; });
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000');
    fireEvent.click(dugme('Taslağa kaydet (1)'));
    await screen.findByText('1 / 1');
    cleanup();
    yeniEkranAc(ADRES);
    await yapistir(1, 'Malzeme / ad', '6082 Ø41x3000');
    const sakli = localStorage.getItem('tmi-malzemeler-toplu-7');
    expect(sakli).toContain('Ø41');
    birak();
    await new Promise((tamam) => { setTimeout(tamam, 50); });
    expect(localStorage.getItem('tmi-malzemeler-toplu-7')).toBe(sakli);
  });

  it('tablodaki aynı malzemeye neden yazılınca kartta satır numarası değil açılan kartın kodu durur', async () => {
    const { istekler } = sunucu();
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000\n6082 Ø40x3000');
    fireEvent.click(dugme('Aynısı: 1. satır'));
    const p = await screen.findByRole('dialog');
    fireEvent.change(within(p).getByRole('textbox'), { target: { value: 'ORN ayrı izlenecek' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Yine de ekle' }));
    fireEvent.click(dugme('Taslağa kaydet (2)'));
    await screen.findByText('2 malzeme taslağa düştü.');
    expect(kayitlar(istekler).map((g) => (g.kayit['mukerrerOnay'] as { kartlar: string[] } | undefined)?.kartlar)).toEqual([undefined, ['ORN-1']]);
  });

  it("ERP kodu Logo'da varsa satır uyarır ve yine kaydedilir; Logo'ya bakılamazsa yalnız alt satır söyler (M7, E10)", async () => {
    let bakildi = true;
    const { istekler } = sunucu(undefined, { 'POST /malzeme-logo-kartlari/kod-kontrol': () => json(200, { bakildi, kartlar: bakildi ? [{ istenen: 'orn.10a', kod: 'ORN.10 A', ad: 'ORN çelik' }] : [] }) });
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme türü', 'Malzeme türü\tMalzeme / ad\tERP kodu\nMamul\tORN bir\tOrn.10 A\nMamul\tORN iki\tORN-2\nMamul\tORN üç\t');
    await waitFor(() => { expect([0, 1, 2].map((r) => hucre(r, 'Kontrol').textContent)).toEqual(["Logo'da var", 'Hazır', 'Hazır']); });
    const sorulan = istekler.filter((x) => x.yol === '/malzeme-logo-kartlari/kod-kontrol').map((x) => (x.govde as { kodlar: string[] }).kodlar);
    expect(sorulan).toEqual([['orn-2', 'orn.10a']]);
    expect(screen.queryByText("Logo'ya bakılamadı")).toBeNull();
    bakildi = false;
    await yapistir(2, 'ERP kodu', 'ORN-3');
    expect(await screen.findByText("Logo'ya bakılamadı")).toBeTruthy();
    fireEvent.click(dugme('Taslağa kaydet (3)'));
    expect(await screen.findByText('3 malzeme taslağa düştü.')).toBeTruthy();
  });

  it('aynı malzemenin ilk satırı reddedilirse ikincinin kartına olmayan kod yazılmaz', async () => {
    const { istekler } = sunucu((s) => (s === 1 ? json(400, { kod: 'DOGRULAMA', mesaj: 'ORN ret nedeni.' }) : null));
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000\n6082 Ø40x3000');
    fireEvent.click(dugme('Aynısı: 1. satır'));
    const p = await screen.findByRole('dialog');
    fireEvent.change(within(p).getByRole('textbox'), { target: { value: 'ORN ayrı izlenecek' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Yine de ekle' }));
    fireEvent.click(dugme('Taslağa kaydet (2)'));
    await screen.findByText('1 malzeme taslağa düştü.');
    expect((kayitlar(istekler)[1]!.kayit['mukerrerOnay'] as { kartlar: string[] }).kartlar).toEqual([]);
  });

  it('geri alma yapıştırmayı tek adımda döndürür; kayıttan sonra geri alınacak adım kalmaz', async () => {
    sunucu();
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000\n6082 Ø41x3000');
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Geri al' }));
    expect(dugme('Taslağa kaydet (0)').disabled).toBe(true);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000');
    fireEvent.click(dugme('Taslağa kaydet (1)'));
    await screen.findByText('1 malzeme taslağa düştü.');
    fireEvent.keyDown(screen.getByRole('grid'), { key: 'z', ctrlKey: true });
    expect(hucre(0, 'Kontrol').textContent).toBe('ORN-1');
  });

  it('aynı malzeme: satır çıkarılır ya da en az 10 karakter gerekçeyle eklenir', async () => {
    const { istekler } = sunucu();
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', 'C45 Ø50x1000');
    expect(dugme('Taslağa kaydet (0)').disabled).toBe(true);
    fireEvent.click(dugme('Aynısı: HM-MET-C45-0001'));
    const p = await screen.findByRole('dialog', { name: 'Bu malzeme zaten var' });
    const ekle = within(p).getByRole<HTMLButtonElement>('button', { name: 'Yine de ekle' });
    fireEvent.change(within(p).getByRole('textbox'), { target: { value: 'kısa' } });
    expect(ekle.disabled).toBe(true);
    fireEvent.change(within(p).getByRole('textbox'), { target: { value: 'ORN ayrı izlenecek' } });
    fireEvent.click(ekle);
    fireEvent.click(await screen.findByRole('button', { name: 'Taslağa kaydet (1)' }));
    await screen.findByText('1 malzeme taslağa düştü.');
    expect(kayitlar(istekler)[0]!.ozet.mukerrer_gerekcesi).toBe('ORN ayrı izlenecek');
  });

  it('aynı çeşidin adı farklı sarfları: neden bir kez yazılır, hepsine geçer; adı da aynı olan ayrı sorulur', async () => {
    const { istekler } = sunucu();
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme türü', ['ORN freze 6', 'ORN freze 8', 'ORN freze 10', 'ORN freze 6'].map((ad) => `Sarf\t${ad}\tKesici takım\tParmak freze`).join('\n'));
    expect([0, 1, 2, 3].map((r) => hucre(r, 'Kontrol').textContent)).toEqual(['Hazır', 'Çeşidi aynı: 1. satır', 'Çeşidi aynı: 1. satır', 'Aynısı: 1. satır']);
    fireEvent.click(within(hucre(1, 'Kontrol')).getByRole('button'));
    const p = await screen.findByRole('dialog', { name: 'Kategorisi ve çeşidi aynı malzeme var' });
    fireEvent.change(within(p).getByRole('textbox'), { target: { value: 'ORN çapları farklı' } });
    fireEvent.click(within(p).getByRole('checkbox', { name: 'Adı farklı öteki 1 satıra da yaz' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Yine de ekle' }));
    expect([1, 2, 3].map((r) => hucre(r, 'Kontrol').textContent)).toEqual(['Hazır, uyarılı', 'Hazır, uyarılı', 'Aynısı: 1. satır']);
    fireEvent.click(await screen.findByRole('button', { name: 'Taslağa kaydet (3)' }));
    await screen.findByText('3 malzeme taslağa düştü.');
    expect(kayitlar(istekler).map((x) => x.ozet.mukerrer_gerekcesi)).toEqual([null, 'ORN çapları farklı', 'ORN çapları farklı']);
  });

  it('işaretlenmezse neden yalnız sorulan satıra yazılır', async () => {
    sunucu();
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme türü', ['ORN freze 6', 'ORN freze 8', 'ORN freze 10'].map((ad) => `Sarf\t${ad}\tKesici takım\tParmak freze`).join('\n'));
    fireEvent.click(within(hucre(1, 'Kontrol')).getByRole('button'));
    const p = await screen.findByRole('dialog', { name: 'Kategorisi ve çeşidi aynı malzeme var' });
    fireEvent.change(within(p).getByRole('textbox'), { target: { value: 'ORN çapları farklı' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Yine de ekle' }));
    expect([1, 2].map((r) => hucre(r, 'Kontrol').textContent)).toEqual(['Hazır, uyarılı', 'Çeşidi aynı: 1. satır']);
  });

  it('sayfa kapanınca tablo bırakılır; "Burada sürdür" saklananla buradakini birleştirir', async () => {
    sunucu();
    localStorage.setItem('tmi-malzemeler-toplu-7', JSON.stringify({ surum: 1, t: Date.now(), satirlar: [{ h: { metin: '6082 Ø40x3000' } }] }));
    localStorage.setItem('tmi-malzemeler-toplu-sekme-7', JSON.stringify({ sekme: 'baska', t: Date.now() }));
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø41x3000');
    fireEvent.click(dugme('Burada sürdür'));
    expect([0, 1].map((r) => hucre(r, 'Malzeme / ad').textContent)).toEqual(['6082 Ø40x3000', '6082 Ø41x3000']);
    fireEvent(window, new Event('pagehide'));
    expect(localStorage.getItem('tmi-malzemeler-toplu-sekme-7')).toBeNull();
  });

  it('tedarikçi adı firmaya bağlanır; bulunmayan ad uyarıyla yazı olarak kalır', async () => {
    const { istekler } = sunucu(() => null, {
      'GET /malzeme-firma-secenekleri': (_g, yol) => json(200, { firmalar: /orn/i.test(yol) ? [{ id: 5, ad: 'ORN Metal', kod: null }] : [] }),
    });
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000\n6082 Ø41x3000');
    await yapistir(0, 'Tedarikçi', 'orn metal\nyok boyle');
    await waitFor(() => { expect(hucre(1, 'Kontrol').textContent).toBe('Tedarikçi bağlanmadı'); });
    fireEvent.click(await screen.findByRole('button', { name: 'Taslağa kaydet (2)' }));
    await screen.findByText('2 malzeme taslağa düştü.');
    expect(kayitlar(istekler).map((x) => { const c = x.kayit['com'] as { ted: string; tedId?: number }; return [c.ted, c.tedId]; })).toEqual([['ORN Metal', 5], ['yok boyle', undefined]]);
  });

  it('yarım tablo geri gelir; başka sekme açıkken uyarır, "Burada sürdür" devralır (K13)', async () => {
    sunucu();
    localStorage.setItem('tmi-malzemeler-toplu-7', JSON.stringify({ surum: 1, t: Date.now(), satirlar: [{ h: { metin: '6082 Ø40x3000' } }] }));
    localStorage.setItem('tmi-malzemeler-toplu-sekme-7', JSON.stringify({ sekme: 'baska', t: Date.now() }));
    yeniEkranAc(ADRES);
    await izgara();
    expect(screen.getByText('Bu tablo başka sekmede açık; buradaki saklanmaz')).toBeTruthy();
    expect(dugme('Taslağa kaydet (0)').disabled).toBe(true);
    fireEvent.click(dugme('Burada sürdür'));
    expect(dugme('Taslağa kaydet (1)').disabled).toBe(false);
    expect(screen.getByText('Yarım tablo bu tarayıcıda saklanır')).toBeTruthy();
    // Öteki sekme devralınca burası saklamayı bırakır.
    localStorage.setItem('tmi-malzemeler-toplu-sekme-7', JSON.stringify({ sekme: 'baska', t: Date.now() }));
    fireEvent(window, new StorageEvent('storage', { key: 'tmi-malzemeler-toplu-sekme-7' }));
    expect(screen.getByText('Bu tablo başka sekmede açık; buradaki saklanmaz')).toBeTruthy();
  });

  it('sıradakine git hatalı hücreye gider; satır çoğaltılır ve silinir', async () => {
    sunucu();
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000\nORN conta\n6082 Ø40');
    fireEvent.click(dugme(/2 satır bekliyor: sıradakine git/));
    expect(hucre(1, 'Malzeme türü').dataset.odak).toBe('');
    fireEvent.click(dugme(/2 satır bekliyor/));
    expect(hucre(2, 'Malzeme / ad').dataset.odak).toBe('');
    sec(0, 'Malzeme / ad');
    fireEvent.click(dugme('Çoğalt'));
    expect([hucre(1, 'Malzeme / ad').textContent, hucre(1, 'Kontrol').textContent]).toEqual(['6082 Ø40x3000', 'Aynısı: 1. satır']);
    expect(hucre(2, 'Malzeme / ad').textContent).toBe('ORN conta');
  });

  it('5370 D2: kaydedilenler topluca onaya gider; gitmeyen nedeniyle taslak kalır ve yeniden gönderilir', async () => {
    let engel: string | null = 'Birimi boş kart onaya gönderilemez.';
    const gonderimler: KatalogOnayaGonderGovdesi[] = [];
    const { acilan } = sunucu(() => null, {
      'POST /malzeme-katalogu-kartlari/onaya-gonder': (g) => {
        const govde = g as KatalogOnayaGonderGovdesi;
        gonderimler.push(govde);
        return json(200, { kartlar: govde.kartlar.map(({ kimlik }, i) => {
          const kayit = acilan.get(kimlik)!;
          const neden = i === govde.kartlar.length - 1 ? engel : null;
          if (neden === null) acilan.set(kimlik, { ...kayit, onay: { durum: 'onayda' } });
          return { kimlik, stok_kodu: (kayit['com'] as { kod: string }).kod, gonderildi: neden === null, neden };
        }) });
      },
    });
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000\n6082 Ø41x3000');
    expect(screen.queryByRole('button', { name: /Onaya gönder/ })).toBeNull();
    fireEvent.click(dugme('Taslağa kaydet (2)'));
    fireEvent.click(await screen.findByRole('button', { name: 'Onaya gönder (2)' }));
    expect(await screen.findByText('2 malzeme taslağa düştü, 1 tanesi onayda.')).toBeTruthy();
    expect(screen.getByText('1 kart gönderilemedi. ORN-2: Birimi boş kart onaya gönderilemez.')).toBeTruthy();
    expect(gonderimler[0]!.kartlar.map((k) => [k.kimlik, k.surum, Array.isArray(k.uygulanmayan_zorunlu)])).toEqual([...acilan.keys()].map((k) => [k, 1, true]));
    // Hangi satırın gittiği satırın kendi sözünden okunur.
    sec(0, 'Malzeme / ad');
    expect(await screen.findByText('Satır 1: Onaya gönderildi')).toBeTruthy();
    sec(1, 'Malzeme / ad');
    expect(await screen.findByText('Satır 2: Taslak kart açıldı')).toBeTruthy();
    engel = null;
    fireEvent.click(dugme('Onaya gönder (1)'));
    expect(await screen.findByText('2 malzeme taslağa düştü ve onaya gönderildi.')).toBeTruthy();
    expect([gonderimler[1]!.kartlar.map((k) => k.kimlik), screen.queryByText(/gönderilemedi/), screen.queryByRole('button', { name: /Onaya gönder/ })]).toEqual([[[...acilan.keys()][1]], null, null]);
  });

  it('ayarda zorunlu alan boşken satır taslağa kaydolur; onaya gönderilince boş alan adıyla yazar', async () => {
    const { istekler } = sunucu(() => null, {
      'GET /malzeme-katalogu-ayarlari': () => json(200, { ...ORNEK_AYAR, malzeme: { ...ORNEK_AYAR.malzeme, kurallar: { mamul: { zorunlu: { rev: true, musteri: true } } } } }),
      'POST /malzeme-katalogu-kartlari/onaya-gonder': (g) => json(200, { kartlar: (g as KatalogOnayaGonderGovdesi).kartlar.map(({ kimlik }) => ({
        kimlik, stok_kodu: 'ORN-1', gonderildi: false, neden: 'Zorunlu alan boş: musteri, rev. Doldurup yeniden gönderin.' })) }),
    });
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme türü', 'Tür\tAd\nMamul\tORN gövde');
    fireEvent.click(dugme('Taslağa kaydet (1)'));
    fireEvent.click(await screen.findByRole('button', { name: 'Onaya gönder (1)' }));
    expect(await screen.findByText('1 kart gönderilemedi. ORN-1: Zorunlu alan boş: Revizyon, Müşteri parça no.')).toBeTruthy();
    expect(kayitlar(istekler).map((k) => (k.kayit['onay'] as { durum: string }).durum)).toEqual(['taslak']);
  });

  it('"3B model ve PDF ekle" yalnız mamul ya da yarı mamul açılınca çıkar; pencere açılan kartları tanır', async () => {
    sunucu();
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000');
    fireEvent.click(dugme('Taslağa kaydet (1)'));
    await screen.findByText('1 malzeme taslağa düştü.');
    expect(screen.queryByRole('button', { name: '3B model ve PDF ekle' })).toBeNull();
    await yapistir(1, 'Malzeme türü', 'Tür\tAd\tResim no\nMamul\tORN gövde\tORN-R-1');
    fireEvent.click(dugme('Taslağa kaydet (1)'));
    fireEvent.click(await screen.findByRole('button', { name: '3B model ve PDF ekle' }));
    fireEvent.change(await screen.findByLabelText('PDF, STEP ve IGES dosyalarını seç'), { target: { files: [new File(['x'], 'orn_r_1.pdf')] } });
    expect(await screen.findByText('1 dosya hazır.')).toBeTruthy();
  });

  it('"Katalogda göster" katalogu taslaklarla açar, "Tablodan kaldır" kaydedilenleri çıkarır', async () => {
    sunucu();
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000\n6082 Ø40');
    fireEvent.click(dugme('Taslağa kaydet (1)'));
    await screen.findByText('1 malzeme taslağa düştü.');
    fireEvent.click(dugme('Tablodan kaldır'));
    expect([screen.queryByText('1 malzeme taslağa düştü.'), hucre(0, 'Malzeme / ad').textContent]).toEqual([null, '6082 Ø40']);
    await yapistir(1, 'Malzeme / ad', '6082 Ø41x3000');
    fireEvent.click(dugme('Taslağa kaydet (1)'));
    fireEvent.click(await screen.findByRole('button', { name: 'Katalogda göster' }));
    expect(await screen.findByText('2 / 4 kart')).toBeTruthy();
  });

  it('cevabı kaybolan kart sunucuda değişmişse satır "Kartı farklı" olur ve bir daha gönderilmez', async () => {
    const { istekler, acilan } = sunucu((s) => (s === 1 ? 'cevapsiz' : null));
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000');
    fireEvent.click(dugme('Taslağa kaydet (1)'));
    await screen.findByText(/1 satır kaydedilmedi/);
    const [kimlik, kayit] = [...acilan][0]!;
    acilan.set(kimlik, { ...kayit, com: { ...(kayit['com'] as object), ad: 'ORN başkası değiştirdi' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Yeniden dene (1)' }));
    await waitFor(() => { expect(hucre(0, 'Kontrol').textContent).toBe('Kartı farklı'); });
    expect((await screen.findByRole<HTMLButtonElement>('button', { name: 'Taslağa kaydet (0)' })).disabled).toBe(true);
    expect(kayitlar(istekler)).toHaveLength(2);
  });

  it('kayıt sürerken tablo yazılmaz; sayfadan çıkınca sıradaki satır gönderilmez', async () => {
    let birak: () => void = () => undefined;
    const { istekler, acilan } = sunucu(() => new Promise<null>((r) => { birak = () => { r(null); }; }));
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', '6082 Ø40x3000\n6082 Ø41x3000');
    fireEvent.click(dugme('Taslağa kaydet (2)'));
    await waitFor(() => { expect(kayitlar(istekler)).toHaveLength(1); });
    await yapistir(1, 'Malzeme / ad', 'ORN başka');
    expect(hucre(1, 'Malzeme / ad').textContent).toBe('6082 Ø41x3000');
    cleanup();
    birak();
    await waitFor(() => { expect(acilan.size).toBe(1); });
    await new Promise((r) => { setTimeout(r, 50); });
    expect(kayitlar(istekler)).toHaveLength(1);
  });

  it('çoğaltılan satır nedeni taşımaz, yeniden sorulur; satır Alt ve okla yer değiştirir', async () => {
    sunucu();
    yeniEkranAc(ADRES);
    await yapistir(0, 'Malzeme / ad', 'C45 Ø50x1000\n6082 Ø40x3000');
    fireEvent.click(dugme('Aynısı: HM-MET-C45-0001'));
    const p = await screen.findByRole('dialog', { name: 'Bu malzeme zaten var' });
    fireEvent.change(within(p).getByRole('textbox'), { target: { value: 'ORN ayrı izlenecek' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Yine de ekle' }));
    sec(0, 'Malzeme / ad');
    fireEvent.click(dugme('Çoğalt'));
    expect([0, 1].map((r) => hucre(r, 'Kontrol').textContent)).toEqual(['Hazır, uyarılı', 'Aynısı: HM-MET-C45-0001']);
    const adlar = () => [0, 1, 2].map((r) => hucre(r, 'Malzeme / ad').textContent);
    sec(2, 'Malzeme / ad');
    fireEvent.keyDown(screen.getByRole('grid'), { key: 'ArrowUp', altKey: true });
    expect(adlar()).toEqual(['C45 Ø50x1000', '6082 Ø40x3000', 'C45 Ø50x1000']);
    sec(0, 'Malzeme / ad');
    fireEvent.keyDown(screen.getByRole('grid'), { key: 'ArrowDown', altKey: true });
    expect(adlar()).toEqual(['6082 Ø40x3000', 'C45 Ø50x1000', 'C45 Ø50x1000']);
  });

  it('çoğaltma 200 satırı aşmaz: yer alttaki boş satırdan açılır, dolu satır düşmez', async () => {
    sunucu();
    localStorage.setItem('tmi-malzemeler-toplu-7', JSON.stringify({ surum: 1, t: Date.now(), satirlar: Array.from({ length: 199 }, (_, i) => ({ h: { metin: `ORN ${String(i)}` } })) }));
    yeniEkranAc(ADRES);
    await izgara();
    const sakli = () => (JSON.parse(localStorage.getItem('tmi-malzemeler-toplu-7')!) as { satirlar: { h: { metin: string } }[] }).satirlar.map((x) => x.h.metin);
    sec(0, 'Malzeme / ad');
    fireEvent.click(dugme('Çoğalt'));
    expect([sakli().length, sakli()[1], sakli().at(-1)]).toEqual([200, 'ORN 0', 'ORN 198']);
    fireEvent.click(dugme('Çoğalt'));
    expect(screen.getByText('Tablo en çok 200 satır alır.')).toBeTruthy();
    expect(sakli()).toHaveLength(200);
  });
});
