import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { adet, bas, buyukSayi, hal, ileti, isNo, listeHazir, olcu, tus, tusYok } from './depo-deneme.ts';
import { YuklemeTerminali } from './YuklemeTerminali.tsx';

// Yükleme ortak iş ekranının düzeninde; her durak bir iş, Yüklendi +1 çıkışı onayla yazar, Bitir irsaliye no ister. Değerler uydurmadır.
beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const json = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });
const is = (id: number, tur: string, birakisNoktasiId: number | null, belgeNo: string | null = null) => ({
  id, tarih: '2026-11-17', tur, alisNoktasiId: null, birakisNoktasiId, agirlikKilogram: '10.00', paletSayisi: 1, durakSuresiDakika: null, alisEnErken: null, alisEnGec: null,
  birakisEnErken: null, birakisEnGec: null, belgeNo, aciklama: null, sabitAracId: null, istenenTarih: '2026-11-17', durum: 'planlandi', yapilamadiSayisi: 0, sonNot: null, surum: 4,
});
const nokta = (id: number, ad: string) => ({ id, ad, tur: 'musteri', enlem: 39.9, boylam: 32.7, adres: null, durakSuresiDakika: 15, aktif: true, firmaId: null, surum: 1 });
const PLAN = {
  tarih: '2026-11-17', onaylandi: '2026-11-17T07:00:00+03:00', isler: [is(1, 'teslimat', 2), is(2, 'teslimat', 3, 'ORN-IRS-1')],
  noktalar: [nokta(2, 'ORN Müşteri A'), nokta(3, 'ORN Müşteri B')], araclar: [{ id: 1, ad: 'ORN Kamyonet' }],
  rotalar: [{ aracId: 1, kilitli: false, ogeler: [{ isId: 1, alis: false }, { isId: 2, alis: false }], hesap: null, onaylandi: '2026-11-17T07:00:00+03:00', onayEngelleri: [], onaySaatleri: null }], sonuclar: [],
};
const kalem = (kalemId: number, isId: number, ad: string, asama = 'depoda') => ({
  anahtar: `kalem:${String(kalemId)}`, kalemId, kaynak: 'urun', yon: 'gidis', asama, hazirTarihi: null, istenenTarih: null, uretimEmriId: 7, emirNo: `ORN-UE-${String(kalemId)}`,
  isEmriId: null, opNo: null, adim: null, ilerleme: null, siparisNo: null, malzemeNo: null, malzemeAd: ad, adet: '5.0000', firmaId: null, firmaAd: null, noktaId: null,
  tasima: 'biz', elleTuru: null, aciklama: null, is: { id: isId, tarih: '2026-11-17', durum: 'planlandi', tetiklendi: null }, depo: null, erken: null, sonYazan: null, bagliAnahtar: null,
});

const IKI = [kalem(31, 1, 'ORN Mil'), kalem(32, 1, 'ORN Flanş'), kalem(33, 2, 'ORN Pim')];
const UC = [kalem(31, 1, 'ORN Mil'), kalem(32, 1, 'ORN Flanş'), kalem(34, 1, 'ORN Kapak'), kalem(33, 2, 'ORN Pim')];
function ac(dar = false, kalemler = IKI) {
  const islemler = ['stok.cikis', 'sevkiyat.is-yaz'];
  const istekler: { yol: string; yontem: string; govde: unknown }[] = [];
  const cikanlar = new Set<number>();
  vi.stubGlobal('fetch', vi.fn(async (adres: string, s?: RequestInit) => {
    const yol = String(adres).replace(/^.*\/api/, '');
    istekler.push({ yol, yontem: s?.method ?? 'GET', govde: s?.body ? JSON.parse(String(s.body)) : null });
    if (yol.endsWith('/oturum')) return json({ kullanici: { id: 3, ad: 'ORN Depocu', islemler } });
    if (yol.startsWith('/sevkiyat/planlar/')) return json(PLAN);
    if (yol.startsWith('/sevkiyat/tum-isler')) {
      return json({ satirlar: kalemler.map((k) => (cikanlar.has(k.kalemId) ? { ...k, asama: 'yolda' } : k)) });
    }
    const c = /^\/stok\/depo-sevk\/(\d+)\/cikis$/.exec(yol);
    if (c) { cikanlar.add(Number(c[1])); return json({ uyarilar: [] }); }
    if (yol === '/sevkiyat/isler/belge-no') return json({ isler: [{ ...PLAN.isler[0], belgeNo: 'ORN-9' }] });
    return json({}, 404);
  }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><div className="tc-ay1"><YuklemeTerminali dar={dar} yan={!dar} /></div></QueryClientProvider>);
  return istekler;
}
const LISTE = 'Araçtaki duraklar';
const hazir = async (dar = false) => { await waitFor(() => expect(isNo()).toBe('ORN Kamyonet')); if (!dar) await waitFor(() => expect(tus(/^Kalemler/)).toBeTruthy()); };
const panel = (ad: RegExp) => { fireEvent.click(within(screen.getByRole('navigation', { name: 'İş ayrıntısı' })).getByRole('button', { name: ad })); };
const cikisYaz = async (ad: string) => {
  const p = await screen.findByRole('dialog', { name: 'Çıkış onayı' });
  expect(p.textContent).toContain(ad);
  fireEvent.click(within(p).getByRole('button', { name: /Çıkışı yaz/ }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Çıkış onayı' })).toBeNull());
};
const kalemlerden = async (kod: string, ad: string) => {
  const okut = screen.getByLabelText('Okutulan kod');
  fireEvent.change(okut, { target: { value: kod } });
  fireEvent.submit(okut);
  await cikisYaz(ad);
};

describe('yükleme terminali (3389 a)', () => {
  it('duraklar listede; Yüklendi +1 sıradaki kalemin çıkışını onayla yazar, sayı sunucudan gelir; Eksik +1 sıradakini atlar', async () => {
    const istekler = ac();
    await hazir();
    expect([hal(), olcu('Sıradaki')]).toEqual(['Başlamadı', expect.stringContaining('ORN Mil')]);
    await bas('Yüklemeyi başlat');
    expect([hal(), buyukSayi(), adet('Toplam')]).toEqual(['Yükleniyor', '0', '2']);
    await bas('Yüklendi +1');
    const p = await screen.findByRole('dialog', { name: 'Çıkış onayı' });
    expect(p.textContent).toContain('ORN Mil çıkışı yazılsın mı?Kalemde 5 adet');
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    await cikisYaz('ORN Mil');
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual(['/stok/depo-sevk/31/cikis']);
    await waitFor(() => expect(buyukSayi()).toBe('1'));
    // Yazılmış çıkış geri alınmaz; yalnız eksik işareti alınır.
    expect(tusYok(/^Geri al/)).toBe(true);
    await bas('Eksik +1');
    expect([buyukSayi(), adet('Eksik'), adet('Kalan'), olcu('Sıradaki')]).toEqual(['1', '1', '0', '—']);
    // Yüklenen ile eksik işaretli hedefi doldurdu: büyük tuş bitirir.
    expect(document.querySelector('.tc-ie-ana button')?.textContent).toContain('İşi bitir');
    expect(ileti()).toContain('ORN Flanş eksik işaretlendi');
    panel(/Sıradaki/);
    expect(within(await listeHazir(LISTE)).getAllByRole('button')).toHaveLength(2);
  });

  it('kalan kalemlerin hepsi eksik işaretliyken büyük tuş bitirir; pencere eksiği söyler, irsaliye no olmadan durak bitmez, sonra sıradaki durak gelir', async () => {
    const istekler = ac();
    await hazir();
    await bas('Yüklemeyi başlat');
    await bas('Eksik +1', 2);
    expect(adet('Eksik')).toBe('2');
    await bas(/İşi bitir/, 2);
    const p = await screen.findByRole('dialog', { name: 'Durağı bitir' });
    expect(within(p).getByText('Eksik kalan').parentElement?.textContent).toBe('Eksik kalan2 kalem (2 eksik işaretli)');
    fireEvent.click(within(p).getByRole('button', { name: /İrsaliyeyi yaz, bitir/ }));
    expect(istekler.some((i) => i.yol === '/sevkiyat/isler/belge-no')).toBe(false);
    for (const t of ['O', '9']) fireEvent.click(within(within(p).getByRole('group', { name: 'Klavye' })).getByRole('button', { name: t }));
    fireEvent.click(within(p).getByRole('button', { name: /İrsaliyeyi yaz, bitir/ }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/sevkiyat/isler/belge-no')?.govde).toEqual({ isler: [{ id: 1, belgeNo: 'O9', surum: 4 }] }));
    await waitFor(() => expect(ileti()).toMatch(/1\. durak 2 kalem eksik bitti/));
    expect(document.querySelector('.tc-ie-kimlik')?.textContent).toContain('Durak 2 / 2');
    expect(tusYok(/^Geri al/)).toBe(true);
  });

  it('Kalemler\'de okutulan kod yalnız durağın kalemiyle eşlenir, iş başlamadan da çıkış onayı açar', async () => {
    ac();
    await hazir();
    const okut = screen.getByLabelText('Okutulan kod');
    fireEvent.change(okut, { target: { value: 'ORN-UE-33' } });
    fireEvent.submit(okut);
    expect(screen.getByRole('alert').textContent).toContain('Bu durakta yok: ORN-UE-33');
    fireEvent.change(okut, { target: { value: 'orn-ue-32' } });
    fireEvent.submit(okut);
    expect((await screen.findByRole('dialog', { name: 'Çıkış onayı' })).textContent).toContain('ORN Flanş');
  });

  it('depodan çıkacak kalemi olmayan durakta büyük tuş bitirir', async () => {
    ac(false, [{ ...kalem(31, 1, 'ORN Mil'), anahtar: 'is:31', kalemId: null } as never, kalem(33, 2, 'ORN Pim')]);
    await hazir();
    await bas('Yüklemeyi başlat');
    expect([adet('Toplam'), tusYok('Yüklendi +1'), document.querySelector('.tc-ie-ana button')?.textContent]).toEqual(['0', true, expect.stringContaining('İşi bitir')]);
  });

  it('telefonda Yüklendi +1, Eksik +1 ve Durdur alttadır; Duraklat yok', async () => {
    ac(true);
    await hazir(true);
    const cubuk = screen.getByRole('group', { name: 'İş eylemleri' });
    expect(within(cubuk).getAllByRole('button').map((b) => b.textContent)).toEqual(['Yüklemeyi başlat']);
    await bas('Yüklemeyi başlat');
    expect(within(cubuk).getAllByRole('button').map((b) => b.textContent)).toEqual(['Eksik +1', 'Durdur', 'Yüklendi +1']);
  });
});

// Eksik işareti kalemin kendisine bağlıdır; sırası ve sayısı değişse de başka kaleme kaymaz.
describe('eksik işareti', () => {
  it('işaretli kalem yüklenince işareti düşer: sıradaki öteki kalemdir, Geri al eskisini önermez', async () => {
    ac(false, UC);
    await hazir();
    await bas('Yüklemeyi başlat');
    await bas('Eksik +1');
    expect(tus(/^Geri al: Eksik \+1/)).toBeTruthy();
    await kalemlerden('ORN-UE-31', 'ORN Mil');
    await waitFor(() => expect([buyukSayi(), adet('Eksik')]).toEqual(['1', '0']));
    expect(tusYok(/^Geri al/)).toBe(true);
    await bas('Yüklendi +1');
    expect((await screen.findByRole('dialog', { name: 'Çıkış onayı' })).textContent).toContain('ORN Flanş');
  });

  it('araya başka kalem girse de işaretler doğru kalır; hepsi yüklenince bitirme penceresi eksikten söz etmez', async () => {
    ac(false, UC);
    await hazir();
    await bas('Yüklemeyi başlat');
    await bas('Eksik +1');
    await bas('Yüklendi +1');
    await cikisYaz('ORN Flanş');
    await waitFor(() => expect([buyukSayi(), adet('Eksik')]).toEqual(['1', '1']));
    await bas('Yüklendi +1');
    await cikisYaz('ORN Kapak');
    await waitFor(() => expect(buyukSayi()).toBe('2'));
    await bas(/İşi bitir/, 2);
    const p = await screen.findByRole('dialog', { name: 'Durağı bitir' });
    expect(p.textContent).toMatch(/1 kalem/);
    fireEvent.click(within(p).getByRole('button', { name: /Vazgeç/ }));
    await kalemlerden('ORN-UE-31', 'ORN Mil');
    await waitFor(() => expect([buyukSayi(), adet('Eksik'), adet('Kalan')]).toEqual(['3', '0', '0']));
    await bas(/İşi bitir/, 2);
    expect((await screen.findByRole('dialog', { name: 'Durağı bitir' })).textContent).not.toMatch(/eksik/i);
  });

  it('Kalemler\'deki "İşareti kaldır" işareti siler; Geri al da son işareti kaldırır', async () => {
    ac();
    await hazir();
    await bas('Yüklemeyi başlat');
    await bas('Eksik +1');
    await bas(/^Geri al: Eksik/);
    expect([adet('Eksik'), olcu('Sıradaki')]).toEqual(['0', expect.stringContaining('ORN Mil')]);
    await bas('Eksik +1');
    fireEvent.click(tus(/^İşareti kaldır/));
    expect([adet('Eksik'), ileti()]).toEqual(['0', 'ORN Mil eksik işareti kaldırıldı.']);
    expect(tusYok(/^Geri al/)).toBe(true);
  });

  it('önceki sürümün yalnız sayı taşıyan kaydı doğru kaleme çevrilir, yenilemeden sonra da durur', async () => {
    ac(false, UC);
    await hazir();
    await bas('Yüklemeyi başlat');
    const anahtar = Object.keys(JSON.parse(localStorage.getItem('arkon:depo:yukle')!) as object)[0]!;
    cleanup();
    localStorage.setItem('arkon:depo:yukle', JSON.stringify({ [anahtar]: { durum: 'running', since: 1, sayilan: 0, yan: 1 } }));
    ac(false, UC);
    await hazir();
    expect([adet('Eksik'), olcu('Sıradaki')]).toEqual(['1', expect.stringContaining('ORN Flanş')]);
    await kalemlerden('ORN-UE-31', 'ORN Mil');
    await waitFor(() => expect([buyukSayi(), adet('Eksik')]).toEqual(['1', '0']));
    cleanup();
    ac(false, UC.map((k) => (k.kalemId === 31 ? { ...k, asama: 'yolda' } : k)));
    await hazir();
    expect([hal(), buyukSayi(), adet('Eksik'), olcu('Sıradaki')]).toEqual(['Yükleniyor', '1', '0', expect.stringContaining('ORN Flanş')]);
  });
});
