import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { IsTakibiCevabi, TakipIsi } from '#paylasilan/sozlesme/is-takibi.ts';
import type * as Baglanti from '../../baglanti.ts';
import { ornekAdim, ornekCevap, ornekIs, ornekMalzeme } from './test-ortak.ts';

const kayit = vi.hoisted(() => ({ iste: [] as unknown[], uzak: undefined as unknown }));
vi.mock('../../baglanti.ts', async (asil) => ({
  ...(await asil<typeof Baglanti>()),
  adimMalzemesiniIste: (i: unknown) => { kayit.iste.push(i); },
  IstasyonSepetleri: ({ istasyonId, uretimEmriId }: { istasyonId: number; uretimEmriId: number }) => <p>sepetler {istasyonId} {uretimEmriId}</p>,
  useIsMalzemeleri: () => ({ data: kayit.uzak, isError: false }),
}));
const { IsPanosu } = await import('./IsPanosu.tsx');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); kayit.iste = []; kayit.uzak = undefined; });

const Adres = () => { const l = useLocation(); return <output data-testid="adres">{l.pathname}{l.search}</output>; };
const sar = (veri: IsTakibiCevabi, istemci: QueryClient, suz?: (s: TakipIsi) => boolean) => (
  <QueryClientProvider client={istemci}><MemoryRouter><IsPanosu veri={veri} {...(suz ? { suz } : {})} /><Adres /></MemoryRouter></QueryClientProvider>
);
function ac(isler: TakipIsi[], emirler: IsTakibiCevabi['emirler'] = [], suz?: (s: TakipIsi) => boolean) {
  const istemci = new QueryClient();
  const tazele = vi.spyOn(istemci, 'invalidateQueries');
  const r = render(sar(ornekCevap(isler, emirler), istemci, suz));
  return { tazele, yenile: (v: IsTakibiCevabi) => { r.rerender(sar(v, istemci, suz)); } };
}
const sutun = (ad: string) => screen.getByRole('region', { name: ad });
const kartlar = (k: HTMLElement) => within(k).queryAllByRole('article').map((x) => Number(x.getAttribute('data-is')));
const kutu = (ad: RegExp) => within(screen.getByRole('group', { name: 'Yapılacaklar' })).getByRole('button', { name: ad });

describe('iş panosu (4705)', () => {
  it('T19: iş sunucunun verdiği sütunda, sunucunun sırasıyla durur; boş sütun "İş yok" der', () => {
    ac([ornekIs({ isEmriId: 1, sutun: 'simdi', durum: 'calisiyor' }), ornekIs({ isEmriId: 3 }), ornekIs({ isEmriId: 2 }), ornekIs({ isEmriId: 4, sutun: 'onceki' })]);
    expect(kartlar(sutun('Şimdi'))).toEqual([1]);
    expect(kartlar(sutun('Başlayabilir'))).toEqual([3, 2]);
    expect(kartlar(sutun('Önceki adımda'))).toEqual([4]);
    expect(within(sutun('Malzeme bekliyor')).getByText('İş yok')).toBeTruthy();
  });

  it('5374: gönderilmemiş iş ayrı bölümdedir, bölüm boşsa çizilmez; panoda açıkken gönderilen ya da geri çekilen iş yerini ve düğmesini değiştirir', () => {
    const [giden, gitmeyen] = [ornekIs({ isEmriId: 1 }), ornekIs({ isEmriId: 1, sutun: 'gonderilmedi', eylemler: [] })];
    const { yenile } = ac([giden]);
    expect(screen.queryByRole('region', { name: 'Terminale gönderilmedi' })).toBeNull();
    yenile(ornekCevap([gitmeyen]));
    expect([kartlar(sutun('Terminale gönderilmedi')), kartlar(sutun('Başlayabilir'))]).toEqual([[1], []]);
    fireEvent.click(within(within(sutun('Terminale gönderilmedi')).getByRole('article')).getAllByRole('button')[0]!);
    const pencere = () => screen.getByRole('dialog');
    expect(within(pencere()).queryByRole('button', { name: /İşi aç/ })).toBeNull();
    expect(within(pencere()).getByText('Terminale gönderilmedi')).toBeTruthy();
    yenile(ornekCevap([giden]));
    expect(within(pencere()).getByRole('button', { name: /İşi aç/ })).toBeTruthy();
    yenile(ornekCevap([gitmeyen]));
    expect(within(pencere()).queryByRole('button', { name: /İşi aç/ })).toBeNull();
  });

  it('T19: telefonda sütunda ilk on iş çizilir, gerisi "Hepsini göster" ile açılır; genişte sütun kendi içinde kayar', () => {
    ac(Array.from({ length: 12 }, (_, i) => ornekIs({ isEmriId: i + 1 })));
    expect(kartlar(sutun('Başlayabilir'))).toHaveLength(12);
    cleanup();
    vi.stubGlobal('innerWidth', 360);
    ac(Array.from({ length: 12 }, (_, i) => ornekIs({ isEmriId: i + 1 })));
    expect(kartlar(sutun('Başlayabilir'))).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: 'Hepsini göster (12)' }));
    expect(kartlar(sutun('Başlayabilir'))).toHaveLength(12);
  });

  it('T13: çipler kapsamı ve sayısını gösterir; yalnız kendi işiyle açılır', () => {
    ac([ornekIs({ isEmriId: 1 }), ornekIs({ isEmriId: 2, benim: false }), ornekIs({ isEmriId: 3, benim: false, istasyonum: false, malzeme: null, hazirlik: null })]);
    expect(kartlar(screen.getByRole('region', { name: 'İş panosu' }))).toEqual([1]);
    fireEvent.click(screen.getByRole('button', { name: 'İstasyonum 2' }));
    expect(kartlar(screen.getByRole('region', { name: 'İş panosu' }))).toEqual([1, 2]);
    fireEvent.click(screen.getByRole('button', { name: 'Tümü 3' }));
    expect(kartlar(screen.getByRole('region', { name: 'İş panosu' }))).toEqual([1, 2, 3]);
  });

  it('T13: atanmış işi olmayan kişi istasyonunun işlerine yönlenir; sayfanın süzgeci sayılara da uygulanır', () => {
    ac([ornekIs({ isEmriId: 1, benim: false }), ornekIs({ isEmriId: 2, benim: false, istasyon: 'S2' })], [], (s) => s.istasyon === 'S1');
    expect(screen.getByText('Size atanmış açık iş yok.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'İstasyonun işlerini göster' }));
    expect(kartlar(screen.getByRole('region', { name: 'İş panosu' }))).toEqual([1]);
  });

  it('T13: malzemesi okunmayan işte elde sayısı ve malzeme düğmesi yok (sıfır yazılmaz); okunamayan ayrıca söylenir', () => {
    ac([ornekIs({ isEmriId: 1, malzeme: null }), ornekIs({ isEmriId: 2, sutun: 'malzeme', eylemler: [], malzeme: ornekMalzeme({ durum: 'okunamadi', elde: null, gelecek: null, eksik: null }) })]);
    const [k1, k2] = screen.getAllByRole('article');
    expect(within(k1!).queryByText(/Elde/)).toBeNull();
    expect(within(k2!).queryByText(/Elde/)).toBeNull();
    expect(within(k2!).getByText('Malzeme okunamadı')).toBeTruthy();
    expect(within(k2!).queryByRole('button', { name: /Malzeme iste|Teslim/ })).toBeNull();
  });

  it('T15: ana düğme sunucunun ilk eylemidir ve terminali o işin kimliğiyle açar', () => {
    ac([ornekIs({ isEmriId: 41, sutun: 'simdi', durum: 'calisiyor', eylemler: ['gec', 'teslim-et'], verilecek: 6 })]);
    // Kartta tek düğme vardır; öteki eylemler ayrıntıda, teslim edilecek adet kartta yazılıdır.
    const kart = within(screen.getByRole('article'));
    const [ana, ...oteki] = kart.getAllByRole('button').slice(1);
    expect([ana!.textContent, oteki.length]).toEqual(['İşe geç', 0]);
    expect(kart.getByText('6 adet teslim edilecek')).toBeTruthy();
    fireEvent.click(kart.getAllByRole('button')[0]!);
    const p = within(screen.getByRole('dialog'));
    expect(p.getByRole('button', { name: /İşe geç/ }).className).toContain('birincil');
    expect(p.getByRole('button', { name: /Teslim et: 6/ }).className).not.toContain('birincil');
    fireEvent.click(ana!);
    expect(screen.getByTestId('adres').textContent).toBe('/uretim-terminali?is=41');
  });

  it('süzgeç seçiliyken karttaki tek düğme o işin eylemidir', () => {
    ac([ornekIs({ isEmriId: 41, sutun: 'simdi', durum: 'calisiyor', eylemler: ['gec', 'teslim-et'], verilecek: 6 })]);
    fireEvent.click(kutu(/Teslim et/));
    expect(within(screen.getByRole('article')).getAllByRole('button')[1]!.textContent).toBe('Teslim et: 6');
  });

  it('T14: "Malzeme iste" var olan isteme panelini bu istasyon, girdi ve eksik adetle açar', () => {
    const istenecek = { malzemeId: 90, kod: 'ORN-HM', ad: 'Çubuk', birim: 'kg', birAdet: '0.5', adet: 4 };
    ac([ornekIs({ isEmriId: 5, istasyonId: 8, sutun: 'malzeme', eylemler: ['iste'], malzeme: ornekMalzeme({ elde: 6, eksik: 4, istenecek }) })]);
    fireEvent.click(screen.getByRole('button', { name: 'ORN-UE-5 OP 20 · Malzeme iste: 4' }));
    expect(kayit.iste).toEqual([{ malzemeId: 90, kod: 'ORN-HM', birAdet: '0.5', birim: 'kg', istasyonId: 8, adet: 4, etiket: 'ORN-UE-5 · OP 20' }]);
  });

  it('T14: "Teslim al" ve "Teslim et" işin istasyon sepetini açar; kapanınca pano yeniden okunur', () => {
    const { tazele } = ac([ornekIs({ isEmriId: 6, istasyonId: 9, emirId: 77, eylemler: ['teslim-al', 'teslim-et'], verilecek: 3, malzeme: ornekMalzeme({ elde: 4, gelecek: 6, gelenSayisi: 1 }) })]);
    fireEvent.click(screen.getByRole('button', { name: 'ORN-UE-6 OP 20 · Teslim al: 6' }));
    expect(screen.getByText('sepetler 9 77')).toBeTruthy();
    expect(tazele).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Kapat/ }));
    expect(screen.queryByText('sepetler 9 77')).toBeNull();
    expect(tazele).toHaveBeenCalledWith({ queryKey: ['arkon', 'is-takibi'] });
  });

  it('T18: kutu düğmesi olan işlerin adedini sayar; basınca pano o işlere iner, yeniden basınca hepsi gelir; sıfırsa kapalıdır', () => {
    const istenecek = { malzemeId: 90, kod: null, ad: null, birim: 'adet', birAdet: '1', adet: 4 };
    ac([
      ornekIs({ isEmriId: 1, sutun: 'malzeme', eylemler: ['iste'], malzeme: ornekMalzeme({ elde: 6, eksik: 4, istenecek }) }),
      // Önceki adımı süren iş: eksiği var ama istenmez.
      ornekIs({ isEmriId: 2, sutun: 'onceki', eylemler: [], malzeme: ornekMalzeme({ elde: 0, eksik: 10, istenecek }) }),
      ornekIs({ isEmriId: 3, hazirlik: [{ madde: 'NC programı', tamam: false }, { madde: 'Takım', tamam: null }] }),
    ]);
    expect(kutu(/Malzeme iste/).textContent).toBe('Malzeme iste 1');
    expect(kutu(/Hazırlık eksik/).textContent).toBe('Hazırlık eksik 1');
    expect(kutu(/Teslim al/).hasAttribute('disabled')).toBe(true);
    const pano = screen.getByRole('region', { name: 'İş panosu' });
    expect(kutu(/Malzeme iste/).title).toBe('4 adet');
    fireEvent.click(kutu(/Malzeme iste/));
    expect(kartlar(pano)).toEqual([1]);
    fireEvent.click(kutu(/Malzeme iste/));
    expect(kartlar(pano)).toEqual([3, 1, 2]);
  });

  it('arama Türkçe büyük harfle de bulur; bulunmazsa söylenir, süzgeç oradan kalkar', () => {
    ac([ornekIs({ isEmriId: 1, parcaAd: 'İnce mil' }), ornekIs({ isEmriId: 2 })]);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ara' }), { target: { value: 'İNCE' } });
    expect(kartlar(screen.getByRole('region', { name: 'İş panosu' }))).toEqual([1]);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ara' }), { target: { value: 'yok böyle' } });
    expect(screen.getByText('Bu süzgeçte iş yok.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci kaldır' }));
    expect(kartlar(screen.getByRole('region', { name: 'İş panosu' }))).toEqual([1, 2]);
  });

  it('T19: kart o işin ayrıntısını açar (rota, giren, çıkan, parça nerede); iş listeden düşünce pencere kapanır', () => {
    const is = ornekIs({ isEmriId: 21, emirId: 60, biten: 4, hatali: 1, kalan: 5, sutun: 'simdi', durum: 'calisiyor' });
    const rota = [ornekAdim({ isEmriId: 20, opNo: 10, ad: 'Tornalama', durum: 'tamam', giren: 10, biten: 10, cikan: 8 }), ornekAdim({ isEmriId: 21, opNo: 20, durum: 'calisiyor', giren: 8, biten: 4, hatali: 1, cikan: null })];
    const { yenile } = ac([is, ornekIs({ isEmriId: 22 })], [{ emirId: 60, adimlar: rota }]);
    fireEvent.click(screen.getByRole('button', { name: /^ORN-UE-21 OP 20 ayrıntısı/ }));
    const p = within(screen.getByRole('dialog'));
    const sayilar = within(p.getByRole('region', { name: 'Bu adım' }));
    expect(sayilar.getAllByRole('definition').map((x) => x.textContent)).toEqual(['8', '4', '1', '—']);
    expect(p.getByText('OP 10 Tornalama')).toBeTruthy();
    expect(p.getByText('Son adım')).toBeTruthy();
    expect(p.getByText(/2\s*orada/)).toBeTruthy();
    yenile(ornekCevap([ornekIs({ isEmriId: 22 })]));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('ayrıntıda başka istasyonun malzemesi terminalin okumasından gelir', () => {
    kayit.uzak = { isler: [{ uretimEmriId: 60, opNo: 20, malzemeler: [{ malzemeId: 5, kod: 'ORN-HM', ad: 'Çubuk', birim: 'kg', istasyonda: '2.5', tasinan: false, istek: null, yerler: [] }] }] };
    ac([ornekIs({ isEmriId: 21, emirId: 60, malzeme: null })]);
    fireEvent.click(screen.getByRole('button', { name: /^ORN-UE-21 OP 20 ayrıntısı/ }));
    const m = within(screen.getByRole('region', { name: 'Malzemeler' }));
    expect(m.getByText('Çubuk')).toBeTruthy();
    expect(m.getByText('2,5')).toBeTruthy();
  });
});
