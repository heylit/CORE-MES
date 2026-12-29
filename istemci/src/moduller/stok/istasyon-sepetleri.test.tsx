import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IstasyonSepetiSatiri, IstasyonSepetleriCevabi, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { json, onayla, sec, secimDugmesiBekle, secimMetinleri, secimYok, sunucuKur } from './test-ortak.tsx';
import { CikanSepet, IstasyonSepetleri, useAdimMalzemeSayilari, useIstasyonSepetiSayilari } from './disari.ts';
import { adimMalzemeSayilari, sepetAdetleri } from './IstasyonSepetleri.tsx';
import { SepetSatiri } from './sepet-satirlari.tsx';

// Terminalin iki sepeti (745): gelen önceki istasyonun parçasını ve yoldaki teslimi, çıkan burada duran parçayı sonraki istasyonla gösterir.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek'] };
const uc = (konumId: number, kod: string, ad: string, istasyonId: number) => ({ konumId, kod, ad, istasyonId });
const YOLDA: Teslim = {
  id: 41, no: 'TS-000041', malzemeId: 901, malzemeAd: 'Deneme mil', miktar: '3.000', partiId: 4, statuId: 7,
  kaynak: uc(20, 'IST-1', 'Torna 1', 1), hedef: uc(21, 'IST-2', 'Freze 2', 2), uretimEmriId: 30, istekId: null, aciklama: null,
  durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'Deneme Kişi', kapatanAd: null, aliciAd: null, gonderim: '2026-10-14T08:00:00+03:00', kapanis: null, surum: 1,
};
const SATIR: IstasyonSepetiSatiri = {
  malzemeId: 901, kod: 'YM-1', ad: 'Deneme mil', partiId: 4, partiEtiketi: 'EM-30', statuId: 7, miktar: '2.000', yolda: '0.000', uretimEmriId: 30,
  getiren: 'Deneme Kişi', gelis: '2026-10-14T07:00:00+03:00', koken: 'uretim', sonraki: { istasyonId: 3, kod: 'TS3', ad: 'Taşlama 3', opNo: 30 }, sonrakiYok: null,
};
const CEVAP: IstasyonSepetleriCevabi = {
  istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' },
  gelen: { bekleyen: [{ ...SATIR, miktar: '1.000', kaynak: { id: 1, kod: 'T1', ad: 'Torna 1' }, sonraki: { istasyonId: 2, kod: 'F2', ad: 'Freze 2', opNo: 20 } }], yolda: [YOLDA] },
  cikan: [SATIR],
  edilen: [],
};

function ac(once?: 'gelen' | 'cikan') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><IstasyonSepetleri istasyonId={2} uretimEmriId={30} {...(once ? { once } : {})} /></BildirimSaglayici></QueryClientProvider>);
}

describe('iki sepet (745)', () => {
  it('gelen yoldaki teslimi ve önceki istasyonda bekleyeni, çıkan burada duranı sayıyla gösterir; tek okuma emirle', async () => {
    const istekler = sunucuKur(OPERATOR, {
      'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, CEVAP),
      'GET /stok/statuler': () => json(200, { statuler: [] }),
    });
    ac();
    const gelen = await screen.findByRole('list', { name: 'Gelen' });
    expect(within(gelen).getAllByRole('listitem')).toHaveLength(2);
    expect(within(gelen).getByRole('button', { name: /Teslim al, 3/ })).toBeTruthy();
    expect(within(gelen).getByText(/Torna 1 \(T1\)/)).toBeTruthy();
    const cikan = screen.getByRole('list', { name: 'Çıkan' });
    expect(within(cikan).getByRole('button', { name: 'Etiket bas ve teslim et' })).toBeTruthy();
    expect(within(cikan).queryByRole('button', { name: 'Üretimde kullan' })).toBeNull();
    expect(istekler.some((i) => i.yol === '/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=2&uretimEmriId=30')).toBe(true);
  });

  it('çıkandan gönderim emirle yazılır; önceki istasyondan çekme sepetten çek ucunu kullanır', async () => {
    const istekler = sunucuKur(OPERATOR, {
      'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, CEVAP),
      'GET /stok/statuler': () => json(200, { statuler: [] }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: { ...YOLDA, id: 42 } }),
      'POST /stok/teslim-kutusu/sepet/cek': () => json(200, { teslim: { ...YOLDA, id: 43, durum: 'teslim' } }),
    });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/gonder')?.govde).toMatchObject({ uretimEmriId: 30, hedef: { istasyonId: 3 }, kaynak: { istasyonId: 2 }, statuId: 7 }));
    const gelen = screen.getByRole('list', { name: 'Gelen' });
    fireEvent.click(within(gelen).getByRole('button', { name: 'Teslim al, 1' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslim-kutusu/sepet/cek')?.govde).toMatchObject({ istasyonId: 2, kaynakIstasyonId: 1, malzemeId: 901, statuId: 7, uretimEmriId: 30 }));
  });

  it('terminal çipinin sayısı aynı okumadan: gelen yoldaki ve bekleyen, çıkan duran satır; emir yoksa okunmaz', async () => {
    const istekler = sunucuKur(OPERATOR, { 'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, CEVAP) });
    function Sayi({ emir }: { emir: number | null }) {
      const s = useIstasyonSepetiSayilari(2, emir);
      return <p>{s === null ? 'yok' : `gelen ${s.gelen} cikan ${s.cikan}`}</p>;
    }
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={istemci}><Sayi emir={30} /><Sayi emir={null} /></QueryClientProvider>);
    expect(await screen.findByText('gelen 2 cikan 1')).toBeTruthy();
    expect(screen.getByText('yok')).toBeTruthy();
    expect(istekler.filter((i) => i.yol.startsWith('/stok/teslim-kutusu/istasyon-sepetleri'))).toHaveLength(1);
  });

  it('iki sepet boşsa ikisi de boş durumunu söyler', async () => {
    sunucuKur(OPERATOR, {
      'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, { ...CEVAP, gelen: { bekleyen: [], yolda: [] }, cikan: [] }),
      'GET /stok/statuler': () => json(200, { statuler: [] }),
    });
    ac();
    expect(await screen.findByText('Önceki istasyondan bekleyen parça yok.')).toBeTruthy();
    expect(screen.getByText('Teslim edilecek parça yok. Sayılan iyi parça burada çıkar.')).toBeTruthy();
  });
});

describe('4698: Teslim et görünür ve yalnız burada üretileni sayar', () => {
  // Teslim alınmış, işlenmemiş girdi de istasyonun sepetindedir (köken teslim); çıkan sayılmaz.
  const GIRDI = { ...SATIR, partiId: 5, statuId: 6, miktar: '8.000', koken: 'teslim' as const, sonraki: null, sonrakiYok: 'rota-disi' as const };
  const kur = (cikan: IstasyonSepetiSatiri[]) => sunucuKur(OPERATOR, {
    'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, { ...CEVAP, cikan }), 'GET /stok/statuler': () => json(200, { statuler: [] }),
    'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, { isler: [] }),
  });
  it('Teslim et ile açılınca çıkan başta, Teslim al ile gelen başta', async () => {
    for (const [once, sira] of [['cikan', ['Çıkan sepet', 'Gelen sepet']], ['gelen', ['Gelen sepet', 'Çıkan sepet']], [undefined, ['Gelen sepet', 'Çıkan sepet']]] as const) {
      kur([SATIR]);
      ac(once);
      await screen.findByRole('region', { name: 'Çıkan sepet' });
      expect(screen.getAllByRole('region', { name: /sepet$/ }).map((r) => r.getAttribute('aria-label')), String(once)).toEqual(sira);
      cleanup();
    }
  });
  it('yalnız teslim alınmış girdi varken: çıkan boştur, girdi Gelen altında Elde bölümünde nedeniyle durur, düğme yok', async () => {
    kur([GIRDI]);
    ac('cikan');
    const cikan = await screen.findByRole('region', { name: 'Çıkan sepet' });
    expect(within(cikan).getByText('Teslim edilecek parça yok. Sayılan iyi parça burada çıkar.')).toBeTruthy();
    expect(within(cikan).queryAllByRole('listitem')).toHaveLength(0);
    const gelen = within(screen.getByRole('region', { name: 'Gelen sepet' }));
    expect(gelen.getByRole('heading', { name: /^Elde\W*1$/ })).toBeTruthy();
    expect(within(gelen.getByRole('list', { name: 'Elde' })).getByText('Teslim alındı; burada işlenince teslim edilir.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Etiket bas ve teslim et' })).toBeNull();
    expect(within(cikan).getByRole('heading', { name: 'Çıkan' })).toBeTruthy();
  });
  it('hepsi yoldaki girdide "burada işlenince" notu yazmaz: elde işlenecek adet kalmamıştır', async () => {
    kur([{ ...GIRDI, miktar: '0.000', yolda: '8.000' }]);
    ac('cikan');
    const elde = within(await screen.findByRole('list', { name: 'Elde' }));
    expect(elde.getByText(/8 yolda/)).toBeTruthy();
    expect(elde.queryByText('Teslim alındı; burada işlenince teslim edilir.')).toBeNull();
  });
  it('rozet altındaki kart sayısıyla aynıdır: üretilen Çıkan altında, girdi Elde altında', async () => {
    kur([SATIR, GIRDI]);
    ac('cikan');
    const cikan = within(await screen.findByRole('region', { name: 'Çıkan sepet' }));
    expect(cikan.getByRole('heading', { name: /^Çıkan\W*1$/ })).toBeTruthy();
    expect(within(cikan.getByRole('list', { name: 'Çıkan' })).getAllByRole('listitem')).toHaveLength(1);
    expect(within(screen.getByRole('list', { name: 'Elde' })).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Etiket bas ve teslim et' })).toHaveLength(1);
  });
  it('girdi Bekliyor adedine ve etiketli paya girmez; üretilen girer', () => {
    const cikan = [{ ...SATIR, etiketlenen: '1.000' }, { ...GIRDI, etiketlenen: '3.000' }];
    expect(sepetAdetleri({ ...CEVAP, cikan }, [], 30, 'YM-1')).toMatchObject({ cikanAdet: 2, etiketliAdet: 1 });
  });
  it('teslimHazir ancak düğmesi olan satır varken: aynı istasyon, fason, girdi ve sıfır miktar hazır değildir; son adım hazırdır', async () => {
    function Hazir() {
      const s = useIstasyonSepetiSayilari(2, 30);
      return <p>{s === null ? 'yok' : `${s.teslimHazir ? 'hazır' : 'hazır değil'} ${String(s.cikan)}`}</p>;
    }
    const bos = { ...SATIR, sonraki: null };
    for (const [satirlar, beklenen] of [
      [[SATIR], 'hazır 1'], [[{ ...bos, sonrakiYok: 'son-adim' as const }], 'hazır 1'], [[GIRDI, SATIR], 'hazır 1'], [[], 'hazır değil 0'], [[GIRDI], 'hazır değil 0'],
      [[{ ...GIRDI, sonraki: SATIR.sonraki, sonrakiYok: null }], 'hazır değil 0'],
      [[{ ...bos, sonrakiYok: 'ayni-istasyon' as const }], 'hazır değil 1'], [[{ ...bos, sonrakiYok: 'fason' as const }], 'hazır değil 1'], [[{ ...SATIR, miktar: '0.000' }], 'hazır değil 1'],
    ] as const) {
      kur([...satirlar]);
      render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Hazir /></QueryClientProvider>);
      expect(await screen.findByText(beklenen), JSON.stringify(satirlar)).toBeTruthy();
      cleanup();
    }
  });
});

describe('çıkan sepet tek başına (1337 a)', () => {
  const tek = () => {
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici><CikanSepet istasyonId={2} uretimEmriId={30} /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  };
  it('yalnız çıkanı gösterir; gönderim iki sepetteki gibi emirle yazılır', async () => {
    const istekler = sunucuKur(OPERATOR, {
      'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, CEVAP),
      'GET /stok/statuler': () => json(200, { statuler: [] }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: { ...YOLDA, id: 42 } }),
    });
    tek();
    fireEvent.click(await screen.findByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    expect(screen.queryByRole('list', { name: 'Gelen' })).toBeNull();
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/gonder')?.govde).toMatchObject({ uretimEmriId: 30, hedef: { istasyonId: 3 }, kaynak: { istasyonId: 2 } }));
  });
  it('4475 D7: son adimda da "Etiket bas ve teslim et": yer depodan secilir, secilmeden gitmez; gonderim depo konumuna', async () => {
    const KUTU = { gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [], hedefIstasyonlar: [{ id: 3, kod: 'TS3', ad: 'Taşlama 3' }], araAlanlar: [],
      depoKonumlari: [{ id: 5, kod: 'KABUL', ad: 'Mal kabul alanı' }], buradakiIstasyonId: null, harita: null, zemin: null,
      sonAdimYerleri: [{ konumId: 5, tur: 'raf', kod: 'KABUL', ad: 'Mal kabul alanı', yer: null }, { konumId: 55, tur: 'zemin', kod: 'ORN-ZEMIN-1', ad: 'Örnek zemin 1', yer: null }] };
    const istekler = sunucuKur(OPERATOR, {
      'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, { ...CEVAP, cikan: [{ ...SATIR, sonraki: null, sonrakiYok: 'son-adim' }] }),
      'GET /stok/teslim-kutusu': () => json(200, KUTU),
      'GET /stok/statuler': () => json(200, { statuler: [] }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: { ...YOLDA, id: 42 } }),
    });
    tek();
    const dugme = await screen.findByRole('button', { name: 'Etiket bas ve teslim et' }) as HTMLButtonElement;
    expect(screen.getByText('Rotanın son adımı: sevkiyat alanına ya da depoya teslim edin.')).toBeTruthy();
    expect(dugme.disabled).toBe(true);
    await secimDugmesiBekle('Teslim yeri');
    await waitFor(() => expect(secimMetinleri('Teslim yeri')).toEqual(['Depo · Depo rafa koysun · Parça depoya geçer; gözünü depocu seçer', 'Depo · Örnek zemin 1 · ORN-ZEMIN-1']));
    await sec('Teslim yeri', 'k:55');
    fireEvent.change(screen.getByLabelText(/Teslim edilecek adet/), { target: { value: '1' } });
    expect(dugme.disabled).toBe(false);
    fireEvent.click(dugme);
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/gonder')?.govde).toMatchObject({ uretimEmriId: 30, miktar: '1', kaynak: { istasyonId: 2 }, hedef: { konumId: 55 } }));
  });
  it('4475 D7: fason ve rota disi satirda (sonraki yok, son adim degil) "Etiket bas ve teslim et" yok', async () => {
    for (const neden of ['fason', 'rota-disi'] as const) {
      sunucuKur(OPERATOR, {
        'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, { ...CEVAP, cikan: [{ ...SATIR, sonraki: null, sonrakiYok: neden }] }),
        'GET /stok/teslim-kutusu': () => json(200, { gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [], hedefIstasyonlar: [], araAlanlar: [],
          depoKonumlari: [{ id: 55, kod: 'ORN-ZEMIN-1', ad: 'Örnek zemin 1' }], buradakiIstasyonId: null, harita: null, zemin: null }),
        'GET /stok/statuler': () => json(200, { statuler: [] }),
      });
      tek();
      expect((await screen.findAllByText(/Deneme mil/)).length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: 'Etiket bas ve teslim et' }), neden).toBeNull();
      expect(secimYok('Teslim yeri'), neden).toBeNull();
      cleanup();
    }
  });
  it('4565: sonraki adım aynı istasyondaysa düğme yok, ileti OP no ve adı yazar; fason iletisi Teslim et demez', async () => {
    const durumlar = [
      { neden: 'ayni-istasyon' as const, adim: { opNo: 20, ad: 'Torna' }, ileti: 'Sonraki: OP 20 Torna, aynı istasyonda. Teslim gerekmez; OP 20 bu istasyonda başlatın.' },
      { neden: 'fason' as const, adim: { opNo: 30, ad: 'Isıl işlem' }, ileti: 'Sıradaki: OP 30 Isıl işlem, fason. Parçayı istasyonun çıkış alanına bırakın; depo alacak.' },
    ];
    for (const d of durumlar) {
      sunucuKur(OPERATOR, {
        'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, { ...CEVAP, cikan: [{ ...SATIR, sonraki: null, sonrakiYok: d.neden, sonrakiAdim: d.adim }] }),
        'GET /stok/statuler': () => json(200, { statuler: [] }),
      });
      tek();
      expect(await screen.findByText(d.ileti)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Etiket bas ve teslim et' }), d.neden).toBeNull();
      expect(screen.queryByText(/Teslim et ile/), d.neden).toBeNull();
      cleanup();
    }
  });
  describe('5031: fasona gidecek parça', () => {
    const ALAN = { konumId: 90, alanId: 15, ad: 'Sevkiyat alanı', kod: 'ALAN-15', yer: 'ORN-B1 L2-M3' };
    const FASON = { isEmriId: 70, cikisAlani: true, alanlar: [ALAN] };
    const satir = (ek: Partial<typeof SATIR> & { kaliteDurumu?: 'karar_bekliyor' | 'red' | 'sartli'; fason?: (typeof FASON & { birakilabilir?: number; birakmalar?: unknown[] }) | undefined } = {}) => {
      const { fason = FASON, ...x } = ek;
      return { ...SATIR, sonraki: null, sonrakiYok: 'fason' as const, sonrakiAdim: { opNo: 30, ad: 'Isıl işlem', fason }, ...x };
    };
    const kur = (x: ReturnType<typeof satir>, ek: Parameters<typeof sunucuKur>[1] = {}) => {
      const istekler = sunucuKur(OPERATOR, { 'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, { ...CEVAP, cikan: [x] }), 'GET /stok/statuler': () => json(200, { statuler: [] }), ...ek });
      tek();
      return istekler;
    };
    it('çıkış alanına bırakma asıl düğmedir; çizili sevkiyat alanı yoksa götürme, kararı bekleyen ve red parçada iki düğme de çıkmaz', async () => {
      for (const [x, birak, gotur] of [
        [satir(), true, true], [satir({ fason: { ...FASON, cikisAlani: false } }), true, true], [satir({ fason: { ...FASON, alanlar: [] } }), true, false], [satir({ kaliteDurumu: 'sartli' }), true, true],
        [satir({ kaliteDurumu: 'karar_bekliyor' }), false, false], [satir({ kaliteDurumu: 'red' }), false, false], [satir({ miktar: '0.000', yolda: '4.000' }), false, false],
      ] as const) {
        kur(x);
        expect(await screen.findByText('Sıradaki: OP 30 Isıl işlem, fason.')).toBeTruthy();
        const dugme = (ad: string) => screen.queryByRole('button', { name: ad });
        expect([dugme('Çıkış alanına bırak') !== null, screen.queryByText('İstasyonun çıkış alanına bırakın; depo alacak.') !== null, dugme('Sevkiyat alanına götür') !== null]).toEqual([birak, birak, gotur]);
        // Etiketi bırakma basar; ayrı "Etiket bas" yoktur.
        expect(dugme('Etiket bas')).toBeNull();
        cleanup();
      }
    });
    const BIRAKMA = {
      id: 301, no: 'ORN-FD-1', konumId: 7, istasyonId: 2, yerAd: 'ORN Torna', malzemeId: 901, statuId: 7, hedef: null, ilkAdet: 3, adet: 3, alinan: 0, eksikNedeni: null, kisiAd: 'ORN Operatör', zaman: '2026-12-28T07:00:00Z',
      etiketler: ['ORN-ET-1'], geriCekilir: true, alinir: false,
    };
    it('bırakılan kısım kendi satırında kim, ne zaman ve etiketiyle durur; kalan ayrıca bırakılır, hepsi bırakıldıysa düğme kalmaz', async () => {
      const goturulen = { ...BIRAKMA, id: 302, adet: 1, ilkAdet: 6, alinan: 5, eksikNedeni: 'Yerinde eksik', hedef: { konumId: 90, ad: 'Sevkiyat alanı', yer: 'ORN-B1 L2-M3' }, geriCekilir: false };
      kur(satir({ fason: { ...FASON, birakilabilir: 2, birakmalar: [BIRAKMA, goturulen] } }));
      expect(await screen.findByText('3 adet çıkış alanında, depo alacak')).toBeTruthy();
      expect(screen.getAllByText(/ORN Operatör · .* · Etiket ORN-ET-1$/)).toHaveLength(2);
      expect(screen.getByText('1 adet sevkiyat alanına götürüldü (Sevkiyat alanı, ORN-B1 L2-M3), depo teslim alacak')).toBeTruthy();
      expect(screen.getByText('Depo 5 adet aldı, 1 adet sizde: Yerinde eksik')).toBeTruthy();
      expect(screen.getByText('Bırakılmadı: 2 adet')).toBeTruthy();
      expect(screen.getAllByRole('button', { name: 'Geri çek' })).toHaveLength(1);
      expect(screen.getByRole('button', { name: 'Çıkış alanına bırak' })).toBeTruthy();
      for (const [birakmalar, yazi] of [[[BIRAKMA], '3 adet çıkış alanında, depo alacak'], [[], 'Bırakıldı; depo teslim alacak.']] as const) {
        cleanup();
        kur(satir({ fason: { ...FASON, birakilabilir: 0, birakmalar: [...birakmalar] } }));
        expect(await screen.findByText(yazi)).toBeTruthy();
        expect(screen.queryByRole('button', { name: /bırak$|götür$/ })).toBeNull();
      }
    });
    it('geri çekme sorulur ve ekranda görünen adetle yazılır', async () => {
      const istekler = kur(satir({ fason: { ...FASON, birakilabilir: 0, birakmalar: [BIRAKMA] } }), { 'POST /stok/fason-devirleri/301/geri-cek': () => json(200, { adet: 3 }) });
      fireEvent.click(await screen.findByRole('button', { name: 'Geri çek' }));
      const p = within(await screen.findByRole('dialog'));
      expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
      fireEvent.click(p.getByRole('button', { name: 'Geri çek' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(istekler.find((i) => i.yontem === 'POST')!.govde).toMatchObject({ gorulenKalan: 3 });
      expect(await screen.findByText('Bırakma geri çekildi; parça sizde.')).toBeTruthy();
    });
    it('çıkış alanına bırakmada yalnız bırakılmamış adet yazılır, alan sorulmaz; yazıcısız cihazda etiketin nerede beklediği söylenir', async () => {
      const istekler = kur(satir({ fason: { ...FASON, birakilabilir: 2, birakmalar: [BIRAKMA] } }), {
        'GET /stok/fason-adimlari/70/tasima': () => json(200, {
          isEmriId: 70, uretimEmriId: 9, emirNo: 'ORN-UE-9', opNo: 30, adim: 'Isıl işlem', firmaAd: null, alanda: 0, alanlar: [], birakmalar: [], teslimAlir: false,
          kaynaklar: [{ konumId: 7, istasyonId: 2, ad: 'ORN Torna', malzemeId: 901, statuId: 7, dallar: [], kalan: 5, birakilabilir: 2, alinir: true }],
        }),
        'POST /stok/fason-adimlari/70/birak': () => json(200, { teslimler: [], birakmaId: 303, etiketler: [{ id: 8, no: 'ORN-ET-2', miktar: '2.000' }], uyari: null }),
      });
      fireEvent.click(await screen.findByRole('button', { name: 'Çıkış alanına bırak' }));
      const p = within(await screen.findByRole('dialog'));
      const adet = await p.findByLabelText<HTMLInputElement>('Adet');
      expect([adet.value, p.queryByLabelText('Nereye')]).toEqual(['2', null]);
      fireEvent.change(adet, { target: { value: '3' } });
      expect(p.getByText('Burada bırakılmamış 2 adet var.')).toBeTruthy();
      fireEvent.change(adet, { target: { value: '2' } });
      fireEvent.click(p.getByRole('button', { name: 'Çıkış alanına bırak' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      const govde = istekler.find((i) => i.yontem === 'POST')!.govde;
      expect(govde).toMatchObject({ kaynakKonumId: 7, malzemeId: 901, statuId: 7, adet: 2, gorulenKalan: 2 });
      expect(govde).not.toHaveProperty('hedefKonumId');
      expect(await screen.findByText(/^Parça çıkış alanına bırakıldı; depo alacak\. Etiket \(ORN-ET-2\) Basılacaklar'da bekliyor/)).toBeTruthy();
    });
    it.each([false, true])('başka yerden alınan, burada işlenmemiş parçada yer ve düğme yoktur (sade: %s)', async (sade) => {
      sunucuKur(OPERATOR, { 'GET /stok/teslim-kutusu': () => json(200, { gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [] }), 'GET /stok/statuler': () => json(200, { statuler: [] }) });
      const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(<QueryClientProvider client={istemci}><BildirimSaglayici><ul><SepetSatiri istasyonId={2} x={satir({ koken: 'teslim' })} emirler={[]} emirli sade={sade} /></ul></BildirimSaglayici></QueryClientProvider>);
      expect(await screen.findByText(sade ? 'Sıradaki: OP 30 Isıl işlem, fason.' : 'Teslim alındı; burada işlenince teslim edilir.')).toBeTruthy();
      expect(screen.queryByText(/çıkış alanına bırakın/)).toBeNull();
      expect(screen.queryByRole('button', { name: /bırak$|götür$/ })).toBeNull();
    });
    it('sevkiyat alanının yeri düğmenin yanında yazar; haritayı gören kişi iki yeri de haritada açar, göremeyende yalnız yazı kalır', async () => {
      const baglar = () => screen.queryAllByRole('link').map((b) => [b.textContent, b.getAttribute('href')]);
      kur(satir());
      expect(await screen.findByText('Sevkiyat alanı, ORN-B1 L2-M3')).toBeTruthy();
      expect(baglar()).toEqual([]);
      cleanup();
      kur(satir({ fason: { ...FASON, alanlar: [ALAN, { ...ALAN, konumId: 91, alanId: 16, kod: 'ALAN-16' }] } }));
      expect(await screen.findByText('2 sevkiyat alanı var; açılan pencerede seçin.')).toBeTruthy();
      cleanup();
      sunucuKur({ ...OPERATOR, islemler: [...OPERATOR.islemler, 'sayfa.atolye'] }, { 'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, { ...CEVAP, cikan: [satir()] }), 'GET /stok/statuler': () => json(200, { statuler: [] }) });
      tek();
      await screen.findByRole('link', { name: 'Haritada göster' });
      expect(baglar()).toEqual([['Çıkış alanını haritada göster', `/atolye?oge=cikis:${String(CEVAP.istasyon.id)}`], ['Haritada göster', '/atolye?oge=alan:15']]);
    });
    it('parça iki istasyondaysa satırın istasyonu seçili gelir; satırın yeri listede yoksa kişi seçmeden taşınmaz', async () => {
      const benim = { konumId: 7, istasyonId: 2, ad: 'ORN Torna', malzemeId: 901, statuId: 7, dallar: [], kalan: 4, birakilabilir: 4, alinir: true };
      const baska = { ...benim, konumId: 6, istasyonId: 1, ad: 'ORN Freze', kalan: 9, birakilabilir: 9 };
      const ac = async (kaynaklar: unknown[]) => {
        kur(satir(), { 'GET /stok/fason-adimlari/70/tasima': () => json(200, {
          isEmriId: 70, uretimEmriId: 9, birakmalar: [], teslimAlir: false, emirNo: 'ORN-UE-9', opNo: 30, adim: 'Isıl işlem', firmaAd: null, alanda: 0, alanlar: [ALAN], kaynaklar }) });
        fireEvent.click(await screen.findByRole('button', { name: 'Sevkiyat alanına götür' }));
        const p = within(await screen.findByRole('dialog'));
        const nereden = await p.findByLabelText<HTMLSelectElement>('Nereden');
        return { nereden, adet: p.getByLabelText<HTMLInputElement>('Adet'), kapali: () => p.getByRole('button', { name: 'Sevkiyat alanına götür' }).hasAttribute('disabled') };
      };
      const iki = await ac([baska, benim]);
      expect([iki.nereden.selectedOptions[0]!.textContent, iki.adet.value, iki.kapali()]).toEqual(['ORN Torna · 4 adet', '4', false]);
      // Başka istasyon, başka malzeme ya da başka statü satırın yeri değildir.
      for (const k of [baska, { ...benim, malzemeId: 902 }, { ...benim, statuId: 3 }]) {
        cleanup();
        const yok = await ac([k]);
        expect([yok.nereden.selectedOptions[0]!.textContent, yok.adet.value, yok.kapali()]).toEqual(['Yer seçin', '', true]);
        fireEvent.change(yok.nereden, { target: { value: yok.nereden.options[1]!.value } });
        expect(yok.kapali()).toBe(false);
      }
    });
    it('operatör deponun penceresiyle götürür: kalan hazır gelir, gövde fason adımına yazılır', async () => {
      const istekler = kur(satir(), {
        'GET /stok/fason-adimlari/70/tasima': () => json(200, {
          isEmriId: 70, uretimEmriId: 9, birakmalar: [], teslimAlir: false, emirNo: 'ORN-UE-9', opNo: 30, adim: 'Isıl işlem', firmaAd: null, alanda: 0, alanlar: [ALAN],
          kaynaklar: [{ konumId: 7, istasyonId: 2, ad: 'ORN Torna', malzemeId: 901, statuId: 7, dallar: [], kalan: 4, birakilabilir: 4, alinir: true }],
        }),
        'POST /stok/fason-adimlari/70/alana-tasi': () => json(200, { teslimler: [], birakmaId: 301, etiketler: [], uyari: null }),
      });
      fireEvent.click(await screen.findByRole('button', { name: 'Sevkiyat alanına götür' }));
      const p = within(await screen.findByRole('dialog'));
      expect((await p.findByLabelText<HTMLInputElement>('Adet')).value).toBe('4');
      fireEvent.click(p.getByRole('button', { name: 'Sevkiyat alanına götür' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(istekler.find((i) => i.yontem === 'POST')).toMatchObject({ yol: '/stok/fason-adimlari/70/alana-tasi', govde: { hedefKonumId: 90, adet: 4, gorulenKalan: 4 } });
    });
  });
  it('çıkan boşsa gönderim düğmesi yok (reddedilen)', async () => {
    sunucuKur(OPERATOR, { 'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, { ...CEVAP, cikan: [] }), 'GET /stok/statuler': () => json(200, { statuler: [] }) });
    tek();
    expect(await screen.findByText('Teslim edilecek parça yok. Sayılan iyi parça burada çıkar.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Etiket bas ve teslim et' })).toBeNull();
  });
});

// Terminal tüpleri adet gösterir: kg ya da metre satırı adete katılmaz, birimi bilinmeyen girdi de katılmaz.
describe('sepet adetleri (3742-2)', () => {
  const girdi = (malzemeId: number, birim: string | null) => ({
    malzemeId, kod: null, ad: null, birim, birAdet: '1.000', gereken: '1.000', istasyonda: '0.000', eksik: false, yerler: [], istek: null, tasinan: false,
  });
  const is = (malzemeler: ReturnType<typeof girdi>[]) => [{ uretimEmriId: 30, emirNo: 'UE-ORN-1', opNo: 20, adimAd: 'Freze', calisiyor: true, kalanAdet: 5, malzemeler }];
  const CUBUK = { ...SATIR, malzemeId: 902, kod: 'ORN-CUBUK', miktar: '2.500' };
  const KARISIK: IstasyonSepetleriCevabi = {
    ...CEVAP,
    gelen: { bekleyen: [...CEVAP.gelen.bekleyen, { ...CUBUK, kaynak: { id: 1, kod: 'T1', ad: 'Torna 1' } }], yolda: [YOLDA, { ...YOLDA, id: 42, malzemeId: 902, miktar: '1.200' }] },
    cikan: [SATIR, CUBUK],
    // 4564: teslim edilen adet aynı birim kuralıyla; yalnız teslim edilen (sepette ya da yolda satırı olmayan) parçanın kodu kendi satırından.
    edilen: [{ malzemeId: 901, kod: 'YM-1', miktar: '6.000' }, { malzemeId: 902, kod: 'ORN-CUBUK', miktar: '1.500' }, { malzemeId: 903, kod: 'YM-1-ESKI', miktar: '9.000' }],
  };

  it('birimi adet olan girdi sayılır, metre satırı sayılmaz', () => {
    expect(sepetAdetleri(KARISIK, is([girdi(901, 'adet'), girdi(902, 'm')]), 30, null)).toEqual({ gelenAdet: 4, cikanAdet: 2, edilenAdet: 6, etiketliAdet: 0 });
  });
  it('girdi olmayan satır yalnız emrin ürünüyse sayılır; yoldaki teslimin kodu sepet satırından bilinir', () => {
    // 4569: çıkan sepetin etiketli payı satırın miktarıyla sınırlı, metre satırı sayılmaz.
    const etiketli = { ...KARISIK, cikan: KARISIK.cikan.map((x) => ({ ...x, etiketlenen: '99' })) };
    expect(sepetAdetleri(etiketli, is([girdi(901, 'adet'), girdi(902, 'm')]), 30, null).etiketliAdet).toBe(2);
    expect(sepetAdetleri(KARISIK, [], 30, 'YM-1')).toEqual({ gelenAdet: 4, cikanAdet: 2, edilenAdet: 6, etiketliAdet: 0 });
    expect(sepetAdetleri(KARISIK, [], 30, 'BASKA')).toEqual({ gelenAdet: null, cikanAdet: 0, edilenAdet: 0, etiketliAdet: 0 });
    expect(sepetAdetleri(KARISIK, [], 30, 'YM-1-ESKI').edilenAdet, 'yalnız teslim edilen parçanın kodu teslim satırından').toBe(9);
  });
  it('birimi bilinmeyen girdi ve başka emrin girdisi toplamaya girmez', () => {
    expect(sepetAdetleri(KARISIK, is([girdi(901, null)]), 30, 'YM-1')).toEqual({ gelenAdet: null, cikanAdet: 0, edilenAdet: 0, etiketliAdet: 0 });
    expect(sepetAdetleri(KARISIK, is([girdi(901, 'kg')]).map((x) => ({ ...x, uretimEmriId: 31 })), 30, 'YM-1')).toEqual({ gelenAdet: 4, cikanAdet: 2, edilenAdet: 6, etiketliAdet: 0 });
  });
  // 4698 D3: hammaddesi kg olan işte üretilen parça statülü hammadde satırıdır; bir parça 0,35 kg. Bitmiş adımda girdi listesi boştur.
  it('4698: kg biriminde duran ara adım parçası adede çevrilir; işin girdileri okunmasa da, etiketli payıyla', () => {
    const kg = (miktar: string, ek: Partial<IstasyonSepetiSatiri> = {}): IstasyonSepetiSatiri => ({ ...SATIR, malzemeId: 905, kod: 'ORN-CUBUK', miktar, ...ek });
    const d: IstasyonSepetleriCevabi = {
      ...CEVAP, gelen: { bekleyen: [], yolda: [{ ...YOLDA, malzemeId: 905, statuId: 6, miktar: '1.400' }] }, cikan: [kg('1.050', { etiketlenen: '0.350' })],
      edilen: [{ malzemeId: 905, kod: 'ORN-CUBUK', statuId: 7, miktar: '5.250' }, { malzemeId: 905, kod: 'ORN-CUBUK', statuId: null, miktar: '2.000' }],
      parcaBirimleri: [{ malzemeId: 905, statuId: 6, birAdet: 0.35 }, { malzemeId: 905, statuId: 7, birAdet: 0.35 }],
    };
    const beklenen = { gelenAdet: 4, cikanAdet: 3, edilenAdet: 15, etiketliAdet: 1 };
    expect(sepetAdetleri(d, is([girdi(905, 'kg')]), 30, 'YM-1')).toEqual(beklenen);
    expect(sepetAdetleri(d, [], 30, 'YM-1')).toEqual(beklenen);
    // Bölme tam parçayı düşürmez (1/3 kg'dan 18 parça; 0,3 / 0,1 kayan noktada 2,99…); ayrı lotlardaki paylar toplanıp çevrilir.
    expect(sepetAdetleri({ ...d, cikan: [kg('0.300')], parcaBirimleri: [{ malzemeId: 905, statuId: 7, birAdet: 0.1 }] }, [], 30, null).cikanAdet).toBe(3);
    expect(sepetAdetleri({ ...d, cikan: [kg('6.000')], parcaBirimleri: [{ malzemeId: 905, statuId: 7, birAdet: 1 / 3 }] }, [], 30, null).cikanAdet).toBe(18);
    expect(sepetAdetleri({ ...d, cikan: [kg('0.200'), kg('0.150', { partiId: 5 })] }, [], 30, null).cikanAdet).toBe(1);
    expect(sepetAdetleri({ ...d, cikan: [kg('0.600')] }, [], 30, null).cikanAdet, 'bir parçaya yetmeyen artık parça sayılmaz').toBe(1);
  });
  it('4698: gelende yalnız adede çevrilemeyen hammadde varsa adet bilinmez (null), yoksa sıfırdır', () => {
    const cubuk = (miktar: string): IstasyonSepetleriCevabi => ({ ...CEVAP, gelen: { bekleyen: [], yolda: [{ ...YOLDA, malzemeId: 905, statuId: null, miktar }] }, cikan: [] });
    expect(sepetAdetleri(cubuk('40.000'), is([girdi(905, 'kg')]), 30, 'YM-1').gelenAdet).toBeNull();
    expect(sepetAdetleri({ ...cubuk('40.000'), gelen: { bekleyen: [], yolda: [] } }, is([girdi(905, 'kg')]), 30, 'YM-1').gelenAdet).toBe(0);
  });
  // 4646: Rota sekmesinde adımın satırı. Elde adımın kendi girdisinden (opNo), adetler emrin girdileriyle; girdiler okunamadıysa null.
  it('4646: adımın elde, gelecek, edildi ve bekliyor adedi; elde yalnız o adımın girdisinden, eksik kalan işe göre', () => {
    const iki = [
      ...is([{ ...girdi(901, 'adet'), birAdet: '1.000', gereken: '5.000', istasyonda: '3.000' }]),
      { ...is([{ ...girdi(904, 'kg'), birAdet: '0.500', gereken: '4.500', istasyonda: '1.000' }])[0]!, opNo: 30, kalanAdet: 9 },
    ];
    expect(adimMalzemeSayilari(KARISIK, iki, 30, 20, null)).toMatchObject({ elde: 3, eksik: 2, gelecek: 4, edildi: 6, bekliyor: 2 });
    expect(adimMalzemeSayilari(KARISIK, iki, 30, 30, null), 'OP 30: 1 kg / 0,5 kg = 2 adetlik, kalan 9').toEqual({
      elde: 2, eksik: 7, gelecek: 4, edildi: 6, bekliyor: 2, girdi: { malzemeId: 904, kod: null, ad: null, birim: 'kg', birAdet: '0.500' },
    });
    expect(adimMalzemeSayilari(KARISIK, iki, 30, 40, null), 'girdisi olmayan adımda elde bilinmez').toMatchObject({ elde: null, eksik: null, girdi: null });
    expect(adimMalzemeSayilari(KARISIK, null, 30, 20, 'YM-1'), 'girdiler okunamadı: sıfır uydurulmaz').toEqual({ elde: null, eksik: null, gelecek: null, edildi: null, bekliyor: null, girdi: null });
  });
  // Test 4646 D1: sepet okunamazsa (kapsam dışı istasyon 403 dahil) adım "okunamadı" (null) olur; "okunuyor"da (undefined) kalmaz, sıfır uydurulmaz.
  it('4646: istasyonun sepeti okunamazsa adımın sayıları null; okunuyor da sıfır da değil', async () => {
    sunucuKur(OPERATOR, {
      'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(403, { kod: 'YETKI_YOK', mesaj: 'Bu istasyon kapsamınızda değil.' }),
      'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, { isler: [] }),
    });
    function Adim() {
      const s = useAdimMalzemeSayilari(2, 30, 20, null);
      return <p>{s === undefined ? 'okunuyor' : s === null ? 'okunamadı' : `elde ${String(s.elde)} gelecek ${String(s.gelecek)}`}</p>;
    }
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Adim /></QueryClientProvider>);
    expect(await screen.findByText('okunamadı')).toBeTruthy();
  });
});

// 4698 D2: pencere açıkken sayım sürer. Kutu dokunulmadıysa satırı izler; yazıldıysa yazılan kalır; gönderimden sonra kalan adede döner.
describe('4698: miktar kutusu tazelenen satırı izler', () => {
  function kurTazelenen(ilk: IstasyonSepetleriCevabi) {
    let paket = ilk;
    const istekler = sunucuKur(OPERATOR, {
      'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, paket),
      'GET /stok/statuler': () => json(200, { statuler: [] }),
      'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, { isler: [] }),
      'POST /stok/teslimler/gonder': (g) => {
        const kalan = Number(paket.cikan[0]!.miktar) - Number((g as { miktar: string }).miktar);
        paket = { ...paket, cikan: kalan > 0 ? [{ ...paket.cikan[0]!, miktar: kalan.toFixed(3) }] : [] };
        return json(200, { teslim: { ...YOLDA, id: 42 } });
      },
      'POST /stok/uretim-etiketleri': () => json(200, { etiket: { id: 11, no: 'ET-000011' } }),
      'POST /stok/teslim-kutusu/sepet/cek': () => json(200, { teslim: { ...YOLDA, id: 43, durum: 'teslim' } }),
    });
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><IstasyonSepetleri istasyonId={2} uretimEmriId={30} /></BildirimSaglayici></QueryClientProvider>);
    const tazele = async (yeni: IstasyonSepetleriCevabi) => { paket = yeni; await act(() => istemci.invalidateQueries()); };
    const gonderilen = (yol: string) => istekler.filter((i) => i.yol === yol).map((i) => (i.govde as { miktar?: string }).miktar);
    return { tazele, gonderilen };
  }
  const cikanla = (ek: Partial<IstasyonSepetiSatiri>): IstasyonSepetleriCevabi => ({ ...CEVAP, cikan: [{ ...SATIR, ...ek }] });
  const kutu = (ad: string) => screen.findByRole<HTMLInputElement>('textbox', { name: ad });

  // 4698 D4: bir parça 0,5 kg. Pencere adet yazar ve adet okur, sunucuya kg gider.
  it('kg hammaddeli parça: çıkan, gelen ve bekleyen adet gösterir; 2 yazınca 1 kg gider, kutu kalan 1 adede döner', async () => {
    const { gonderilen } = kurTazelenen({
      ...cikanla({ miktar: '1.500', yolda: '7.500', birAdet: 0.5, baskaYerde: [{ konumKod: 'ORN-ARA', miktar: '1.000' }] }),
      gelen: { yolda: [{ ...YOLDA, miktar: '2.000', birAdet: 0.5 }], bekleyen: [{ ...SATIR, malzemeId: 906, miktar: '4.500', birAdet: 0.5, kaynak: { id: 9, kod: 'ORN-KES', ad: 'ORN Kesim' } }] },
    });
    const cikan = within(await screen.findByRole('region', { name: 'Çıkan sepet' }));
    expect(cikan.getByText(/· 3 adet$/)).toBeTruthy();
    expect(cikan.getByText(/^15 adet yolda/)).toBeTruthy();
    expect(cikan.getByText('2 adet ORN-ARA konumunda bu emre ayrıldı.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Teslim al, 4 adet' })).toBeTruthy();
    const adet = await kutu('Teslim edilecek adet');
    expect(adet.value).toBe('3');
    fireEvent.change(adet, { target: { value: '2' } });
    fireEvent.click(cikan.getByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    await waitFor(() => expect(gonderilen('/stok/teslimler/gonder')).toEqual(['1.000']));
    await waitFor(async () => expect((await kutu('Teslim edilecek adet')).value).toBe('1'));
    fireEvent.click(screen.getByRole('button', { name: 'Eksik geldi' }));
    expect((await kutu('Alınan miktar')).value).toBe('9');
    fireEvent.change(await kutu('Alınan miktar'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bu miktarı al' }));
    await onayla();
    await waitFor(() => expect(gonderilen('/stok/teslim-kutusu/sepet/cek')).toEqual(['4.000']));
  });
  it('parça olmayan hammadde birimiyle yazılır: elde 30 kg, yolda 4 kg; sayılan kutusu kg ister', async () => {
    const { gonderilen } = kurTazelenen({
      ...cikanla({ miktar: '30.000', koken: 'teslim', statuId: null, birim: 'kg', sonraki: null, sonrakiYok: 'rota-disi', baskaYerde: [{ konumKod: 'ORN-ARA', miktar: '2.500' }] }),
      gelen: { yolda: [{ ...YOLDA, statuId: null, miktar: '4.000', birim: 'kg' }], bekleyen: [{ ...SATIR, malzemeId: 906, statuId: null, miktar: '4.500', birim: 'kg', kaynak: { id: 9, kod: 'ORN-KES', ad: 'ORN Kesim' } }] },
    });
    expect(within(await screen.findByRole('list', { name: 'Elde' })).getByText(/· 30 kg$/)).toBeTruthy();
    expect(screen.getByText('2,5 kg ORN-ARA konumunda bu emre ayrıldı.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sayıyı düzelt' }));
    expect((await kutu('Sayılan miktar (kg)')).value).toBe('4');
    fireEvent.click(screen.getByRole('button', { name: 'Eksik geldi' }));
    fireEvent.change(await kutu('Alınan miktar (kg)'), { target: { value: '3,5' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Bu miktarı al' })[1]!);
    await onayla();
    await waitFor(() => expect(gonderilen('/stok/teslim-kutusu/sepet/cek')).toEqual(['3.5']));
  });
  it('kg hammaddeli parça: gelen teslimde sayılan adet kg olarak gider, fazlası adetle söylenir; üretim etiketi de adetle', async () => {
    const { gonderilen } = kurTazelenen({
      ...cikanla({ miktar: '2.000', birAdet: 0.5, etiketlenen: '0.500', sonEtiketId: 11, sonraki: null, sonrakiYok: 'ayni-istasyon' }),
      gelen: { yolda: [{ ...YOLDA, miktar: '2.000', birAdet: 0.5 }], bekleyen: [] },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Sayıyı düzelt' }));
    expect((await kutu('Sayılan adet')).value).toBe('4');
    fireEvent.change(await kutu('Sayılan adet'), { target: { value: '5' } });
    expect(screen.getByText(/Gönderilenden 1 adet fazla/)).toBeTruthy();
    expect(screen.getByText('Etiketli 1 / 4 adet')).toBeTruthy();
    const etiket = await kutu('Etiketlenecek adet');
    expect(etiket.value).toBe('3');
    fireEvent.change(etiket, { target: { value: '4' } });
    expect(screen.getByText('En çok 3 adet.')).toBeTruthy();
    fireEvent.change(etiket, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Etiket bas' }));
    await waitFor(() => expect(gonderilen('/stok/uretim-etiketleri')).toEqual(['1.000']));
  });
  it('Teslim et: 3 iken 18 olunca kutu 18 olur ve 18 gider', async () => {
    const { tazele, gonderilen } = kurTazelenen(cikanla({ miktar: '3.000' }));
    expect((await kutu('Teslim edilecek adet')).value).toBe('3');
    await tazele(cikanla({ miktar: '18.000' }));
    await waitFor(async () => expect((await kutu('Teslim edilecek adet')).value).toBe('18'));
    fireEvent.click(screen.getByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    await waitFor(() => expect(gonderilen('/stok/teslimler/gonder')).toEqual(['18.000']));
  });
  it('Teslim et: kişinin yazdığı adet tazelenmede kalır; gönderince kutu kalan adedi yazar', async () => {
    const { tazele, gonderilen } = kurTazelenen(cikanla({ miktar: '10.000' }));
    fireEvent.change(await kutu('Teslim edilecek adet'), { target: { value: '3' } });
    await tazele(cikanla({ miktar: '18.000' }));
    await screen.findByText('Deneme mil · 18');
    expect((await kutu('Teslim edilecek adet')).value).toBe('3');
    fireEvent.click(screen.getByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    await waitFor(() => expect(gonderilen('/stok/teslimler/gonder')).toEqual(['3']));
    await waitFor(async () => expect((await kutu('Teslim edilecek adet')).value).toBe('15'));
  });
  it('Teslim et: boşaltılan kutu boş kalır, düğme kapanır; satırın adedi kendiliğinden geri gelmez', async () => {
    const { tazele } = kurTazelenen(cikanla({ miktar: '3.000' }));
    fireEvent.change(await kutu('Teslim edilecek adet'), { target: { value: '' } });
    await tazele(cikanla({ miktar: '18.000' }));
    await screen.findByText('Deneme mil · 18');
    expect((await kutu('Teslim edilecek adet')).value).toBe('');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Etiket bas ve teslim et' }).disabled).toBe(true);
  });
  it('Teslim yeri: rotadaki sonraki istasyon değişince teslim yeni istasyona gider', async () => {
    const { tazele } = kurTazelenen(cikanla({ miktar: '3.000' }));
    const istekler = vi.mocked(fetch);
    await kutu('Teslim edilecek adet');
    await tazele(cikanla({ miktar: '3.000', sonraki: { istasyonId: 5, kod: 'TS5', ad: 'Taşlama 5', opNo: 30 } }));
    await screen.findByText(/Taşlama 5/);
    fireEvent.click(screen.getByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    await waitFor(() => expect(istekler.mock.calls.some(([, s]) => typeof s?.body === 'string' && s.body.includes('"hedef":{"istasyonId":5}'))).toBe(true));
  });
  // Okut > Elimdekiler ve Etiketler penceresinin kartı: kutu katlıdır, eski adet görünmeden giderdi.
  it('kısa kart: kutu kapalıyken tazelenen adedin tamamı gider; Vazgeç yazılanı bırakır', async () => {
    const istekler = sunucuKur(OPERATOR, { 'GET /stok/statuler': () => json(200, { statuler: [] }), 'POST /stok/teslimler/gonder': () => json(200, { teslim: { ...YOLDA, id: 42 } }) });
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const kart = (miktar: string) => <QueryClientProvider client={istemci}><BildirimSaglayici><ul><SepetSatiri istasyonId={2} x={{ ...SATIR, miktar }} emirler={[]} emirli sade /></ul></BildirimSaglayici></QueryClientProvider>;
    const { rerender } = render(kart('3.000'));
    fireEvent.click(await screen.findByRole('button', { name: 'Adet ya da yeri değiştir' }));
    fireEvent.change(await kutu('Teslim edilecek adet'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    rerender(kart('18.000'));
    fireEvent.click(screen.getByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/gonder')?.govde).toMatchObject({ miktar: '18.000', hedef: { istasyonId: 3 } }));
  });
  it('Üretim etiketi: etiketlenecek adet kalanı izler; hepsi etiketlenip yeni parça gelince eski adet durmaz', async () => {
    const ayni = { sonraki: null, sonrakiYok: 'ayni-istasyon' as const };
    const { tazele, gonderilen } = kurTazelenen(cikanla({ ...ayni, miktar: '3.000' }));
    expect((await kutu('Etiketlenecek adet')).value).toBe('3');
    await tazele(cikanla({ ...ayni, miktar: '3.000', etiketlenen: '3.000' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Etiketlenecek adet' })).toBeNull());
    await tazele(cikanla({ ...ayni, miktar: '18.000', etiketlenen: '3.000' }));
    expect((await kutu('Etiketlenecek adet')).value).toBe('15');
    // Elle yazılan adet basımdan sonra bırakılır; kutu yeniden kalanı izler.
    fireEvent.change(await kutu('Etiketlenecek adet'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Etiket bas' }));
    await waitFor(() => expect(gonderilen('/stok/uretim-etiketleri')).toEqual(['5']));
    await waitFor(async () => expect((await kutu('Etiketlenecek adet')).value).toBe('15'));
  });
  it('Eksik geldi ve Sayılan adet: açılmadan önce değişen miktar kutuda günceldir', async () => {
    const gelenle = (bekleyen: string, yolda: string): IstasyonSepetleriCevabi => ({
      ...CEVAP, cikan: [], gelen: { bekleyen: [{ ...CEVAP.gelen.bekleyen[0]!, miktar: bekleyen }], yolda: [{ ...YOLDA, miktar: yolda }] },
    });
    const { tazele, gonderilen } = kurTazelenen(gelenle('1.000', '3.000'));
    await screen.findByRole('button', { name: 'Teslim al, 1' });
    await tazele(gelenle('9.000', '4.000'));
    await screen.findByRole('button', { name: 'Teslim al, 9' });
    fireEvent.click(screen.getByRole('button', { name: 'Eksik geldi' }));
    expect((await kutu('Alınan miktar')).value).toBe('9');
    fireEvent.click(screen.getByRole('button', { name: 'Sayıyı düzelt' }));
    expect((await kutu('Sayılan adet')).value).toBe('4');
    fireEvent.change(await kutu('Alınan miktar'), { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bu miktarı al' }));
    await onayla();
    await waitFor(() => expect(gonderilen('/stok/teslim-kutusu/sepet/cek')).toEqual(['6']));
    await waitFor(async () => expect((await kutu('Alınan miktar')).value).toBe('9'));
  });
});
