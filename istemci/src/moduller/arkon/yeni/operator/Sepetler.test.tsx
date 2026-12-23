import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
  IstasyonSepetleri: ({ istasyonId, uretimEmriId, once }: { istasyonId: number; uretimEmriId: number; once?: string }) => <p data-once={once}>sepetler {istasyonId} {uretimEmriId}</p>,
  CikanSepet: ({ istasyonId, uretimEmriId }: { istasyonId: number; uretimEmriId: number }) => <p>cikan {istasyonId} {uretimEmriId}</p>,
  EtiketSatiri: ({ istasyonId, uretimEmriId }: { istasyonId: number; uretimEmriId: number }) => <p>etiket {istasyonId} {uretimEmriId}</p>,
}));
const { AdimMalzemeIste, AdimTupu, BekleyenMalzeme, BitenSepet, SayacEtiketi, SayacTupleri, Sepetler } = await import('./Sepetler.tsx');

afterEach(() => { cleanup(); durum.istasyonId = 7; durum.sayi = { gelen: 2, cikan: 1 }; durum.yetme = null; durum.sepet = null; durum.adim = undefined; durum.adimCagri = []; });

describe('terminalin iki sepeti (745)', () => {
  it('çip gelen ve çıkan sayısını söyler; dokununca sepetler bu istasyon ve emirle açılır', () => {
    render(<Sepetler istasyon="IST-1" emirId={42} />);
    fireEvent.click(screen.getByRole('button', { name: /Sepet.*Gelen 2 · Çıkan 1/ }));
    expect(screen.getByText('sepetler 7 42')).toBeTruthy();
  });
  it('1337 a: adım bitince özetteki yalnız biten emrin çıkan sepetidir; ayrı sepet penceresi açılmaz', () => {
    render(<><Sepetler istasyon="IST-1" emirId={43} /><BitenSepet istasyon="IST-1" emirId={42} /></>);
    expect(screen.getByText('cikan 7 42')).toBeTruthy();
    expect(screen.queryByText(/sepetler/)).toBeNull();
  });
  it('1337 a: istasyon bilinmezken özette sepet yok (reddedilen)', () => {
    durum.istasyonId = null;
    render(<BitenSepet istasyon="IST-1" emirId={42} />);
    expect(screen.queryByText(/cikan/)).toBeNull();
  });
  it('istasyon bilinmezken, emirsiz işte ya da sepet okunamadıysa çip çıkmaz', () => {
    for (const [ist, emir, sayi] of [[null, 42, { gelen: 0, cikan: 0 }], [7, null, { gelen: 0, cikan: 0 }], [7, 42, null]] as const) {
      durum.istasyonId = ist; durum.sayi = sayi;
      render(<Sepetler istasyon="IST-1" emirId={emir} />);
      expect(screen.queryByRole('button')).toBeNull();
      cleanup();
    }
  });
});

describe('4564 a: sayacın iki tüpü (Giren, Çıkan)', () => {
  const yetme = (adetlik: number, kalanAdet: number): Yetme => ({ adetlik, kalanAdet, miktar: String(adetlik), birim: 'adet', kod: 'ORN-YM', ad: null });
  it('Giren elde ve gelecek, Çıkan edildi ve bekliyor adedini yazar; dokununca sepetler açılır', () => {
    durum.sayi = { gelen: 1, cikan: 1, gelenAdet: 150, cikanAdet: 40, edilenAdet: 80 };
    durum.yetme = yetme(80, 280);
    render(<SayacTupleri istasyon="IST-1" emirId={42} urunKodu="ORN-PRC" hedef={400} />);
    const giren = screen.getByRole('button', { name: 'Teslim al: giren, elde 80 (200 eksik), gelecek 150' });
    expect(screen.getByRole('button', { name: 'Teslim et: çıkan, edildi 80, bekliyor 40' })).toBeTruthy();
    expect(screen.getByTitle('Kalan işe 200 adet eksik (gelecek hariç)').textContent).toContain('80');
    expect(screen.getByText('etiket 7 42'), '4569: tüplerin altında etiket satırı').toBeTruthy();
    fireEvent.click(giren);
    expect(screen.getByText('sepetler 7 42')).toBeTruthy();
  });
  it('4698: tüpte Teslim al ve Teslim et yazar; parça varken dolu, yokken sönük ama açılır; pencere eylemin adıyla ve sepetiyle açılır', () => {
    durum.sayi = { gelen: 0, cikan: 1, teslimHazir: true, gelenAdet: 0, cikanAdet: 11, edilenAdet: 0 };
    render(<SayacTupleri istasyon="IST-1" emirId={42} urunKodu="ORN-PRC" hedef={10} />);
    const al = screen.getByText('Teslim al'), et = screen.getByText('Teslim et');
    expect([al.dataset['hazir'], et.dataset['hazir']]).toEqual([undefined, 'true']);
    fireEvent.click(et);
    expect(within(screen.getByRole('dialog', { name: 'Teslim et' })).getByText('sepetler 7 42').dataset['once']).toBe('cikan');
    cleanup();
    durum.sayi = { gelen: 1, cikan: 1, teslimHazir: false, gelenAdet: 8, cikanAdet: 11, edilenAdet: 0 };
    render(<SayacTupleri istasyon="IST-1" emirId={42} urunKodu="ORN-PRC" hedef={10} />);
    expect([screen.getByText('Teslim al').dataset['hazir'], screen.getByText('Teslim et').dataset['hazir']]).toEqual(['true', undefined]);
    fireEvent.click(screen.getByText('Teslim al'));
    expect(within(screen.getByRole('dialog', { name: 'Teslim al' })).getByText('sepetler 7 42').dataset['once']).toBe('gelen');
  });
  it('4698: darda etiket satırı tüplerden ayrı durur', () => {
    render(<SayacTupleri istasyon="IST-1" emirId={42} urunKodu={null} hedef={400} etiketli={false} />);
    expect(screen.queryByText('etiket 7 42')).toBeNull();
    cleanup();
    render(<SayacEtiketi istasyon="IST-1" emirId={42} urunKodu={null} />);
    expect(screen.getByText('etiket 7 42')).toBeTruthy();
    cleanup();
    render(<SayacEtiketi istasyon="IST-1" emirId={null} urunKodu={null} />);
    expect(screen.queryByText(/etiket/)).toBeNull();
  });
  it('dolgu hedef ölçeğindedir, parçalar art arda ve tüpü aşmaz', () => {
    durum.sayi = { gelen: 1, cikan: 1, gelenAdet: 300, cikanAdet: 40, edilenAdet: 80 };
    durum.yetme = yetme(200, 200);
    const { container } = render(<SayacTupleri istasyon="IST-1" emirId={42} urunKodu="ORN-PRC" hedef={400} />);
    const giren = [...container.querySelectorAll('[data-yon="gelen"] rect')].map((r) => [r.getAttribute('x'), r.getAttribute('width')]);
    expect(giren).toEqual([['0', '50'], ['50', '50']]);
    const cikan = [...container.querySelectorAll('[data-yon="cikan"] rect')].map((r) => [r.getAttribute('x'), r.getAttribute('width')]);
    expect(cikan).toEqual([['0', '20'], ['20', '10']]);
  });
  it('okunamayan sayı "—" yazar, sıfır uydurulmaz; eksik yoksa eksik yazmaz', () => {
    durum.sayi = { gelen: 0, cikan: 0, gelenAdet: null, cikanAdet: null, edilenAdet: null };
    durum.yetme = yetme(400, 280);
    render(<SayacTupleri istasyon="IST-1" emirId={42} urunKodu={null} hedef={400} />);
    expect(screen.getByRole('button', { name: 'Teslim et: çıkan, edildi okunamadı, bekliyor okunamadı' }).textContent).toContain('—');
    expect(screen.queryByTitle(/eksik/)).toBeNull();
  });
  it('emir bağı yoksa tüp yok; istasyon bilinmezse tüp düğme değildir', () => {
    render(<SayacTupleri istasyon="IST-1" emirId={null} urunKodu={null} hedef={400} />);
    expect(screen.queryByRole('group')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    durum.istasyonId = null;
    render(<SayacTupleri istasyon="IST-1" emirId={42} urunKodu={null} hedef={400} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getAllByRole('group')).toHaveLength(2);
  });
});

describe('4637 F (D4): bekleyen malzeme', () => {
  const satir = (o: object) => ({ malzemeId: 8, kod: 'ORN-PRC-1', ad: 'ORN gövde', partiId: null, partiEtiketi: null, statuId: null, miktar: '6.000', yolda: '0', uretimEmriId: 42, getiren: null, gelis: null, sonraki: null, sonrakiYok: null, ...o });
  const SEPET = {
    istasyon: { id: 7, kod: 'IST-1', ad: 'Deneme' },
    gelen: { bekleyen: [satir({ kaynak: { id: 2, kod: 'ORN-TES', ad: 'ORN Testere' }, partiEtiketi: 'ORN-L1' })], yolda: [] },
    cikan: [satir({ miktar: '4.000', sonraki: { istasyonId: 3, kod: 'ORN-FRZ', ad: 'ORN Freze', opNo: 30 } })], edilen: [],
  };
  it('tablo: yön, etiket, malzeme kodu (adı tekrarlanmaz), miktar, nereden/nereye ve satırın Teslim al / Teslim et eylemi', () => {
    durum.sepet = SEPET;
    render(<BekleyenMalzeme istasyon="IST-1" emirId={42} />);
    const bolum = screen.getByRole('region', { name: 'Bekleyen malzeme' });
    const satirlar = within(bolum).getAllByRole('row').slice(1).map((r) => Array.from(r.querySelectorAll('td')).map((td) => td.textContent));
    expect(satirlar).toEqual([['Gelen', 'ORN-L1', 'ORN-PRC-1', '6', 'ORN Testere', 'Teslim al'], ['Çıkan', '—', 'ORN-PRC-1', '4', 'OP 30 · ORN Freze', 'Teslim et']]);
    expect(within(bolum).getByRole('button', { name: /Bekleyen malzeme.*Gelen 1 · Çıkan 1/ })).toBeTruthy();
    fireEvent.click(within(bolum).getByRole('button', { name: 'Teslim et' }));
    expect(screen.getByText('sepetler 7 42').dataset['once'], '4698: Teslim et çıkanı başta açar').toBe('cikan');
  });
  it('4762: şartlı parça kendi satırında rozetiyle durur; kalite kararı bekleyen satırda Teslim et yoktur', () => {
    durum.sepet = { ...SEPET, gelen: { bekleyen: [], yolda: [] }, cikan: [satir({ miktar: '9.000' }), satir({ miktar: '1.000', kaliteDurumu: 'sartli' }), satir({ miktar: '2.000', kaliteDurumu: 'karar_bekliyor' })] };
    render(<BekleyenMalzeme istasyon="IST-1" emirId={42} />);
    const satirlar = within(screen.getByRole('region', { name: 'Bekleyen malzeme' })).getAllByRole('row').slice(1).map((r) => Array.from(r.querySelectorAll('td')).slice(2).map((td) => td.textContent));
    expect(satirlar).toEqual([['ORN-PRC-1', '9', '—', 'Teslim et'], ['ORN-PRC-1 Şartlı', '1', '—', 'Teslim et'], ['ORN-PRC-1 Karar bekliyor', '2', '—', '']]);
  });
  it('4698: teslim alınıp burada bekleyen girdi çıkan satırı değildir', () => {
    durum.sepet = { ...SEPET, cikan: [satir({ miktar: '8.000', koken: 'teslim' })] };
    render(<BekleyenMalzeme istasyon="IST-1" emirId={42} />);
    expect(screen.getByRole('button', { name: /Bekleyen malzeme.*Gelen 1 · Çıkan 0/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Teslim et' })).toBeNull();
  });
  it('yoldaki gelen de satırdır (Nereden "Yolda"); özet gelen ve çıkan satırlarını ayrı sayar', () => {
    durum.sepet = { ...SEPET, gelen: { ...SEPET.gelen, yolda: [{ id: 5, no: 'T-ORN-5', malzemeId: 8, malzemeAd: 'ORN gövde', miktar: '3.000' }] } };
    render(<BekleyenMalzeme istasyon="IST-1" emirId={42} />);
    const bolum = screen.getByRole('region', { name: 'Bekleyen malzeme' });
    const satirlar = within(bolum).getAllByRole('row').slice(1).map((r) => Array.from(r.querySelectorAll('td')).map((td) => td.textContent));
    expect(satirlar).toEqual([
      ['Gelen', 'T-ORN-5', 'ORN gövde', '3', 'Yolda', 'Teslim al'], ['Gelen', 'ORN-L1', 'ORN-PRC-1', '6', 'ORN Testere', 'Teslim al'],
      ['Çıkan', '—', 'ORN-PRC-1', '4', 'OP 30 · ORN Freze', 'Teslim et'],
    ]);
    expect(within(bolum).getByRole('button', { name: /Bekleyen malzeme.*Gelen 2 · Çıkan 1/ })).toBeTruthy();
  });
  it('4805: miktar yuvarlanmaz ve birimiyle yazılır (7,5 kg); kg ile duran ara parça adet yazılır (gelen, yoldaki ve çıkan)', () => {
    durum.sepet = {
      ...SEPET,
      gelen: {
        bekleyen: [satir({ kaynak: { id: 2, kod: 'ORN-TES', ad: 'ORN Testere' }, miktar: '7.500', birim: 'kg' })],
        yolda: [{ id: 5, no: 'T-ORN-5', malzemeId: 8, malzemeAd: 'ORN gövde', miktar: '1250.250', birim: 'kg' }],
      },
      cikan: [satir({ miktar: '7.500', birim: 'kg', birAdet: 2.5 })],
    };
    render(<BekleyenMalzeme istasyon="IST-1" emirId={42} />);
    const miktarlar = within(screen.getByRole('region', { name: 'Bekleyen malzeme' })).getAllByRole('row').slice(1).map((r) => r.querySelectorAll('td')[3]?.textContent);
    expect(miktarlar).toEqual(['1.250,25 kg', '7,5 kg', '3 adet']);
  });
  it('emir bağı, istasyon ya da bekleyen satır yoksa ya da sepet okunamadıysa çizilmez', () => {
    for (const [ist, emir, sepet] of [[7, null, SEPET], [null, 42, SEPET], [7, 42, { ...SEPET, gelen: { bekleyen: [], yolda: [] }, cikan: [] }], [7, 42, null]] as const) {
      durum.istasyonId = ist; durum.sepet = sepet;
      render(<BekleyenMalzeme istasyon="IST-1" emirId={emir} />);
      expect(screen.queryByRole('region')).toBeNull();
      cleanup();
    }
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
