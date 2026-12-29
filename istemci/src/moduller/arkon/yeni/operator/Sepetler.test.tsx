import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type * as Baglanti from '../../baglanti.ts';

type Sayi = { gelen: number; cikan: number; teslimHazir?: boolean; gelenAdet?: number | null; cikanAdet?: number | null; edilenAdet?: number | null };
type Yetme = { adetlik: number; kalanAdet: number; miktar: string; birim: string | null; kod: string | null; ad: string | null };
type Girdi = { malzemeId: number; kod: string | null; ad: string | null; birim: string | null; birAdet: string };
type AdimSayi = { elde: number | null; eksik: number | null; gelecek: number | null; edildi: number | null; bekliyor: number | null; girdi?: Girdi | null };
const durum = vi.hoisted(() => ({ istasyonId: 7 as number | null, sayi: { gelen: 2, cikan: 1 } as Sayi | null, yetme: null as Yetme | null, sepet: null as unknown, adim: undefined as AdimSayi | null | undefined, adimCagri: [] as unknown[][], iste: [] as unknown[] }));
vi.mock('../../baglanti.ts', async (asil) => ({
  ...(await asil<typeof Baglanti>()),
  useIsMalzemeDurumu: () => ({ durum: durum.yetme === null ? null : { girdi: 1, eksik: 0, istendi: 0, gelen: 0, yetme: durum.yetme }, istasyonId: durum.istasyonId }),
  useIstasyonSepetiSayilari: () => durum.sayi,
  useAdimMalzemeSayilari: (...a: unknown[]) => { durum.adimCagri.push(a); return durum.adim; },
  adimMalzemesiniIste: (i: unknown) => { durum.iste.push(i); },
  useIstasyonSepetleri: () => ({ data: durum.sepet ?? undefined }),
  CikanSepet: ({ istasyonId, uretimEmriId }: { istasyonId: number; uretimEmriId: number }) => <p>cikan {istasyonId} {uretimEmriId}</p>,
  EtiketSatiri: ({ istasyonId, uretimEmriId }: { istasyonId: number; uretimEmriId: number }) => <p>etiket {istasyonId} {uretimEmriId}</p>,
}));
const { AdimMalzemeIste, AdimTupu, BitenSepet, GidenOzeti, Sepetler } = await import('./Sepetler.tsx');

const ac = vi.fn<(yon: 'gelen' | 'cikan') => void>();
afterEach(() => { cleanup(); ac.mockReset(); durum.istasyonId = 7; durum.sayi = { gelen: 2, cikan: 1 }; durum.yetme = null; durum.sepet = null; durum.adim = undefined; durum.adimCagri = []; });

describe('terminalin iki sepeti (745)', () => {
  it('çip gelen ve çıkan sayısını söyler; dokununca gelen malzeme açılır', () => {
    render(<Sepetler istasyon="IST-1" emirId={42} ac={ac} />);
    fireEvent.click(screen.getByRole('button', { name: /Sepet.*Gelen 2 · Çıkan 1/ }));
    expect(ac.mock.calls).toEqual([['gelen']]);
  });
  it('1337 a: adım bitince özetteki yalnız biten emrin çıkan sepetidir; ayrı sepet penceresi açılmaz', () => {
    render(<><Sepetler istasyon="IST-1" emirId={43} ac={ac} /><BitenSepet istasyon="IST-1" emirId={42} /></>);
    expect(screen.getByText('cikan 7 42')).toBeTruthy();
  });
  it('1337 a: istasyon bilinmezken özette sepet yok (reddedilen)', () => {
    durum.istasyonId = null;
    render(<BitenSepet istasyon="IST-1" emirId={42} />);
    expect(screen.queryByText(/cikan/)).toBeNull();
  });
  it('istasyon bilinmezken, emirsiz işte ya da sepet okunamadıysa çip çıkmaz', () => {
    for (const [ist, emir, sayi] of [[null, 42, { gelen: 0, cikan: 0 }], [7, null, { gelen: 0, cikan: 0 }], [7, 42, null]] as const) {
      durum.istasyonId = ist; durum.sayi = sayi;
      render(<Sepetler istasyon="IST-1" emirId={emir} ac={ac} />);
      expect(screen.queryByRole('button')).toBeNull();
      cleanup();
    }
  });
});

describe('5341: Teslim et sayfasının başı', () => {
  it('giden ve burada bekleyen adedi yazar, etiket altındadır; düğme yoktur', () => {
    durum.sayi = { gelen: 1, cikan: 1, gelenAdet: 150, cikanAdet: 40, edilenAdet: 80 };
    const { container } = render(<GidenOzeti istasyon="IST-1" emirId={42} urunKodu="ORN-PRC" />);
    expect(container.querySelector('p')!.textContent).toBe('Gitti 80Burada 40');
    expect(screen.getByText('etiket 7 42')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('okunamayan sayı "—" yazar, sıfır uydurulmaz', () => {
    durum.sayi = { gelen: 0, cikan: 0, gelenAdet: null, cikanAdet: null, edilenAdet: null };
    const { container } = render(<GidenOzeti istasyon="IST-1" emirId={42} urunKodu={null} />);
    expect(container.querySelector('p')!.textContent).toBe('Gitti —Burada —');
    expect(screen.getByText('etiket 7 42'), 'okunamayan sayı etiketi gizlemez').toBeTruthy();
  });
  it('sağlam parça yokken de etiket satırı durur: ilk parça hatalıysa etiketi oradan basılır; istasyon bilinmezken çizilmez', () => {
    durum.sayi = { gelen: 0, cikan: 0, gelenAdet: 0, cikanAdet: 0, edilenAdet: 0 };
    render(<GidenOzeti istasyon="IST-1" emirId={42} urunKodu={null} />);
    expect(screen.getByText('etiket 7 42')).toBeTruthy();
    cleanup();
    durum.istasyonId = null; durum.sayi = { gelen: 0, cikan: 1, cikanAdet: 4, edilenAdet: 0 };
    render(<GidenOzeti istasyon="IST-1" emirId={42} urunKodu={null} />);
    expect(screen.queryByText(/etiket/)).toBeNull();
  });
});

describe('4646: Rota satırında adımın tüpü', () => {
  it('Giren elde (eksikle) ve gelecek, Çıkan edildi ve bekliyor; dokunulmaz, adımın istasyonu ve OP ile okunur', () => {
    durum.adim = { elde: 78, eksik: 42, gelecek: 20, edildi: 12, bekliyor: 4 };
    render(<><AdimTupu yon="gelen" istasyonId={5} emirId={42} opNo={30} urunKodu="ORN-PRC" hedef={120} /><AdimTupu yon="cikan" istasyonId={5} emirId={42} opNo={30} urunKodu="ORN-PRC" hedef={120} /></>);
    expect(screen.getByRole('group', { name: 'Giren: elde 78 (42 eksik), gelecek 20' })).toBeTruthy();
    // Arayüz bakışı: renk tek başına anlam taşımaz, eksik yazıyla da görünür.
    expect(screen.getByRole('group', { name: 'Giren: elde 78 (42 eksik), gelecek 20' }).textContent).toContain('42 eksik');
    expect(screen.getByRole('group', { name: 'Çıkan: edildi 12, bekliyor 4' })).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(durum.adimCagri[0]).toEqual([5, 42, 30, 'ORN-PRC']);
  });
  it('dolgu hedef ölçeğindedir, parçalar art arda ve tüpü aşmaz', () => {
    durum.adim = { elde: 200, eksik: null, gelecek: 300, edildi: 80, bekliyor: 40 };
    const { container } = render(<><AdimTupu yon="gelen" istasyonId={5} emirId={42} opNo={30} urunKodu="ORN-PRC" hedef={400} /><AdimTupu yon="cikan" istasyonId={5} emirId={42} opNo={30} urunKodu="ORN-PRC" hedef={400} /></>);
    const dolgu = (yon: string) => [...container.querySelectorAll(`[data-yon="${yon}"] rect`)].map((r) => [r.getAttribute('x'), r.getAttribute('width')]);
    expect(dolgu('gelen')).toEqual([['0', '50'], ['50', '50']]);
    expect(dolgu('cikan')).toEqual([['0', '20'], ['20', '10']]);
  });
  it('okunamayan ya da kapsam dışı adımda "—", okunurken "…"; sıfır uydurulmaz', () => {
    durum.adim = null;
    render(<AdimTupu yon="gelen" istasyonId={5} emirId={42} opNo={20} urunKodu={null} hedef={120} />);
    expect(screen.getByLabelText('Giren: okunamadı').textContent).toBe('—');
    cleanup();
    durum.adim = undefined;
    render(<AdimTupu yon="cikan" istasyonId={5} emirId={42} opNo={20} urunKodu={null} hedef={120} />);
    expect(screen.getByLabelText('Çıkan: okunuyor').textContent).toBe('…');
  });
});

// 4646 D2 (kart a): rotadaki adımdan Malzeme iste. Panel adımın en kısıtlı girdisiyle, adımın istasyonuna, eksik adetle açılır.
describe('4646 D2: adımın Malzeme iste düğmesi', () => {
  const girdi = { malzemeId: 904, kod: 'ORN-HM-4', ad: null, birim: 'kg', birAdet: '0.500' };
  it('girdisi olan adımda panel girdi, istasyon, bir adetlik ve eksik adetle açılır', () => {
    durum.iste = [];
    durum.adim = { elde: 2, eksik: 7, gelecek: 0, edildi: 0, bekliyor: 0, girdi };
    render(<AdimMalzemeIste istasyonId={5} emirId={42} opNo={30} urunKodu={null} bitti={false} etiket="ORN-UE-1 · OP 30" />);
    fireEvent.click(screen.getByRole('button', { name: 'OP 30 için malzeme iste' }));
    expect(durum.iste).toEqual([{ malzemeId: 904, kod: 'ORN-HM-4', istasyonId: 5, birAdet: '0.500', birim: 'kg', adet: 7, etiket: 'ORN-UE-1 · OP 30' }]);
  });
  it('yeten girdide adet boş gelir (sıfır uydurulmaz)', () => {
    durum.iste = [];
    durum.adim = { elde: 20, eksik: null, gelecek: 0, edildi: 0, bekliyor: 0, girdi };
    render(<AdimMalzemeIste istasyonId={5} emirId={42} opNo={30} urunKodu={null} bitti={false} etiket="ORN-UE-1 · OP 30" />);
    fireEvent.click(screen.getByRole('button', { name: 'OP 30 için malzeme iste' }));
    expect(durum.iste).toEqual([expect.objectContaining({ adet: null })]);
  });
  it('bitmiş adımda kapalı ve nedeni yazar; girdisi bilinmeyen, okunamayan ya da istasyonsuz adımda düğme yok', () => {
    durum.iste = [];
    durum.adim = { elde: 2, eksik: 7, gelecek: 0, edildi: 0, bekliyor: 0, girdi };
    render(<AdimMalzemeIste istasyonId={5} emirId={42} opNo={10} urunKodu={null} bitti etiket="x" />);
    const d = screen.getByRole('button', { name: 'OP 10 için malzeme iste: adım bitti' });
    expect((d as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Adım bitti')).toBeTruthy();
    fireEvent.click(d);
    expect(durum.iste).toEqual([]);
    cleanup();
    for (const [adim, istasyonId] of [[{ elde: null, eksik: null, gelecek: 0, edildi: 0, bekliyor: 0, girdi: null }, 5], [null, 5], [undefined, 5], [durum.adim, null]] as const) {
      durum.adim = adim;
      render(<AdimMalzemeIste istasyonId={istasyonId} emirId={42} opNo={20} urunKodu={null} bitti={false} etiket="x" />);
      expect(screen.queryByRole('button'), JSON.stringify([adim, istasyonId])).toBeNull();
      cleanup();
    }
  });
});
