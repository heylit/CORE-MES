import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdimMatrisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { HazirlikListesi } from './HazirlikListesi.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

type Emir = AdimMatrisiCevabi['emirler'][number];
type Adim = Emir['adimlar'][number];
const adim = (isEmriId: number, opNo: number, ad: string, durum: Adim['durum'] = 'bekliyor', maddeler: Adim['maddeler'] = []): Adim =>
  ({ isEmriId, opNo, ad, durum, hedef: 10, yapilan: 0, yuzde: 0, sistemStatusu: 'baslayabilir', elle: null, sablondanFark: 0, maddeler });
const emir = (emirId: number, emirNo: string, adimlar: Adim[], durum: Emir['durum'] = 'planli', teslim: string | null = '2026-12-18'): Emir =>
  ({ emirId, emirNo, urun: { kod: `ORN-U${String(emirId)}`, ad: `Deneme ürün ${String(emirId)}` }, durum, teslim, adimlar });
const VERI: AdimMatrisiCevabi = {
  yazabilir: true,
  emirler: [
    emir(1, 'UE-1', [adim(11, 10, 'Kesim', 'tamam'), adim(12, 20, 'Tornalama', 'calisiyor'), adim(13, 30, 'Frezeleme')], 'basladi'),
    emir(2, 'UE-2', [adim(21, 10, 'Kesim', 'tamam')], 'basladi'),
    emir(3, 'UE-3', [adim(31, 10, 'Kesim')], 'bitti'),
    emir(4, 'UE-4', [adim(41, 10, 'Taşlama')], 'planli', null),
  ],
};
const OKU = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const] };
const ekran = [{ yol: '/uretim-emirleri/hazirlik-listesi', ekran: HazirlikListesi }];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function kur(cevap: () => Response) {
  const istekler = sunucuKur(OKU, { 'GET /adimli-emirler/adim-matrisi': cevap });
  ac(ekran, '/uretim-emirleri/hazirlik-listesi');
  return istekler;
}
const tablo = () => screen.findByRole('table', { name: 'Hazırlık listesi' });
// Satır başlığında dar kap için durum da yazılır (gizli); ad yalnız ilk iki parçadır.
const adimAdlari = (t: HTMLElement) => within(t).getAllByRole('rowheader').filter((h) => h.getAttribute('scope') === 'row')
  .map((h) => [...h.childNodes].filter((n) => n.nodeName !== 'SMALL').map((n) => n.textContent).join(''));

describe('4292 D1: Hazırlık listesi iskeleti', () => {
  it('açık emirlerin bitmemiş adımları emir başlığıyla gruplu; bitmiş adım, adımı kalmayan ve kapalı emir yok', async () => {
    kur(() => json(200, VERI));
    const t = await tablo();
    const gruplar = within(t).getAllByRole('rowgroup').filter((g) => g.tagName === 'TBODY');
    expect(gruplar.map((g) => within(g).getByRole('link').textContent)).toEqual(['UE-1', 'UE-4']);
    expect(adimAdlari(t)).toEqual(['OP 20 Tornalama', 'OP 30 Frezeleme', 'OP 10 Taşlama']);
    expect(screen.getByRole('status').textContent).toBe('3 adım, 0 adımda 0 eksik');
  });

  it('emir başlığı: emir no emre bağlanır, ürün ve teslim yazılır; teslim yoksa yazılmaz', async () => {
    kur(() => json(200, VERI));
    const t = await tablo();
    const [ue1, ue4] = within(t).getAllByRole('rowgroup').filter((g) => g.tagName === 'TBODY');
    expect(within(ue1!).getByRole('link', { name: 'UE-1' }).getAttribute('href')).toBe('/uretim-emirleri/1');
    expect(within(ue1!).getByText('ORN-U1 Deneme ürün 1')).toBeTruthy();
    expect(within(ue1!).getByText(/^Teslim /)).toBeTruthy();
    expect(within(ue4!).queryByText(/^Teslim /)).toBeNull();
  });

  it('açık adım yoksa "Açık adım yok."', async () => {
    kur(() => json(200, { yazabilir: true, emirler: [emir(3, 'UE-3', [adim(31, 10, 'Kesim')], 'bitti')] }));
    expect(await screen.findByText('Açık adım yok.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('okunamazsa hata kutusu; Yeniden dene ucu yeniden okur', async () => {
    let n = 0;
    const istekler = kur(() => { n += 1; return n === 1 ? json(500, { hata: { kod: 'IC_HATA', mesaj: 'Sunucu hatası' } }) : json(200, VERI); });
    fireEvent.click(await screen.findByRole('button', { name: 'Yeniden dene' }));
    await tablo();
    await waitFor(() => { expect(istekler.filter((i) => i.yol.startsWith('/adimli-emirler/adim-matrisi')).length).toBe(2); });
  });
});

type Madde = Adim['maddeler'][number];
const ELLE = (tur: 'hazir' | 'eksik') => ({ tur, gerekce: 'ORN gerekçe', kisiAdi: 'ORN-Kişi', zaman: '2026-12-08T09:00:00.000Z' });
const md = (m: Madde['madde'], hal: Madde['hal'], ham: Madde['ham'] = hal, elle: Madde['elle'] = null): Madde => ({ madde: m, hal, ham, elle });
// OP 10: NC (durduran) eksik, malzeme (uyaran) eksik, rota tamam, aparat elle hazır; OP 20 maddesiz; OP 30 hepsi tamam, Terminal yok.
const D2: AdimMatrisiCevabi = {
  yazabilir: false,
  emirler: [
    emir(5, 'UE-5', [
      adim(51, 10, 'Tornalama', 'bekliyor', [md('cnc', 'eksik'), md('malzeme', 'eksik'), md('rota', 'tamam'), md('aparat', 'tamam', 'eksik', ELLE('hazir')), md('wps', 'gerekmez')]),
      adim(52, 20, 'Çapak alma', 'bekliyor', [md('cnc', 'gerekmez')]),
      adim(53, 30, 'Kontrol', 'bekliyor', [md('rota', 'tamam')]),
    ]),
  ],
};
const satiri = (t: HTMLElement, ad: string) => {
  const h = within(t).getAllByRole('rowheader').find((x) => x.getAttribute('scope') === 'row' && x.textContent?.startsWith(ad));
  if (h === undefined) throw new Error(`${ad} satırı yok`);
  return h.closest('tr') as HTMLElement;
};

describe('4292 D2: hazırlık listesi tablosu', () => {
  it('sütunlar yalnız gereken maddeler; satırda "N eksik" ya da "Hazır"; maddesiz adımda hepsi tire', async () => {
    kur(() => json(200, D2));
    const t = await tablo();
    expect(within(t).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Adım', 'Durum', 'NC', 'Rota', 'Malzeme', 'Aparat']);
    expect(within(satiri(t, 'OP 10')).getByText('2 eksik', { selector: '.tc-hl-durum *' })).toBeTruthy();
    expect(within(satiri(t, 'OP 30')).getByText('Hazır', { selector: '.tc-hl-durum *' })).toBeTruthy();
    const s20 = satiri(t, 'OP 20');
    expect(within(s20).getAllByRole('img', { name: /gerekmez$/ })).toHaveLength(4);
    expect(within(s20).getByText('Hazır', { selector: '.tc-hl-durum *' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('3 adım, 1 adımda 2 eksik');
  });

  it('hücre halleri: tamam tik, durduran eksik çarpı (hata), uyaran eksik uyarı, elle yazılan E', async () => {
    kur(() => json(200, D2));
    const s = satiri(await tablo(), 'OP 10');
    const hucre = (ad: RegExp) => within(s).getByRole('img', { name: ad });
    expect(hucre(/NC program Eksik$/).className).toContain('tc-am-ton-hata');
    expect(hucre(/Malzeme \(girdi stoğu\) Uyarı$/).className).toContain('tc-am-ton-uyari');
    expect(hucre(/Rota yürürlükte Tamam$/).className).toContain('tc-am-ton-tamam');
    const elle = hucre(/Aparat Hazır, elle yazıldı$/);
    expect(elle.className).toContain('tc-am-ton-tamam');
    expect(within(elle).getByText('E')).toBeTruthy();
    expect(within(hucre(/Rota yürürlükte Tamam$/)).queryByText('E')).toBeNull();
  });

  it('yazma yetkisi yoksa lejantta "Yalnız okuyabilirsiniz"', async () => {
    kur(() => json(200, D2));
    await tablo();
    expect(within(screen.getByRole('list', { name: 'Simgeler' })).getByText('Yalnız okuyabilirsiniz')).toBeTruthy();
  });

  it('arama ve "Yalnız eksikli adımlar" süzer; uyan yoksa "Süzgece uyan adım yok."', async () => {
    kur(() => json(200, D2));
    const t = await tablo();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Yalnız eksikli adımlar' }));
    expect(adimAdlari(t)).toEqual(['OP 10 Tornalama']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ara' }), { target: { value: 'kontrol' } });
    expect(await screen.findByText('Süzgece uyan adım yok.')).toBeTruthy();
  });

  it('telefonda adım başına kart: gereken maddeler alt alta, maddesiz adımda "Bu adımda madde yok"', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 767px)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    kur(() => json(200, D2));
    const op10 = await screen.findByRole('article', { name: 'OP 10 Tornalama' });
    expect(within(op10).getAllByRole('listitem').map((l) => l.firstChild?.textContent)).toEqual(['NC program', 'Rota yürürlükte', 'Malzeme (girdi stoğu)', 'Aparat']);
    expect(within(screen.getByRole('article', { name: 'OP 20 Çapak alma' })).getByText('Bu adımda madde yok')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
