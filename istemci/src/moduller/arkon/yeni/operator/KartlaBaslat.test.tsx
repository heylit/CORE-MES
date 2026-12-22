import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { TerminalKurallariCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { baslatmaKartAlani, type RefakatKarti } from '../../../../../../arkon/web/src/data/refakat-karti.ts';
import { baslatmaKarari, belirsizKartlar, buradakiKartlar, ETIKET_BU_ISTE_YOK, gorunmezBaslar, KartlaBaslat, kartGirdisiCoz } from './KartlaBaslat.tsx';

const kartlar = [{ id: 120, etiket: 'UE-000120-P1' }];
afterEach(cleanup);

describe('3337-2 a: iş malzeme kartıyla başlar', () => {
  it('karekod, ekrandaki etiket ya da kart numarası çözülür; başka kod çözülmez', () => {
    expect(kartGirdisiCoz('RP:120', kartlar)).toBe(120);
    expect(kartGirdisiCoz(' ue-000120-p1 ', kartlar)).toBe(120);
    expect(kartGirdisiCoz('45', kartlar)).toBe(45);
    // 3758 b: kartın REFAKAT KODU kutusundaki gruplu kod ve kart adı boşluk, tire, harf büyüklüğü fark etmeden çözülür.
    expect(kartGirdisiCoz('RP 120', kartlar)).toBe(120);
    expect(kartGirdisiCoz('rp-12O', kartlar)).toBe(120);
    expect(kartGirdisiCoz('UE 000120 P1', kartlar)).toBe(120);
    expect(kartGirdisiCoz('ue000120p1', kartlar)).toBe(120);
    expect(kartGirdisiCoz('LOT:ORN-1', kartlar)).toBeNull();
    expect(kartGirdisiCoz('  ', kartlar)).toBeNull();
  });
  it('başlatma kaydı kartı, yoksa gerekçeyi taşır; ikisi de yoksa alan yazılmaz', () => {
    expect(baslatmaKartAlani({ kart: 7, kartsizGerekce: 'x' })).toEqual({ refakatPartisiId: 7 });
    expect(baslatmaKartAlani({ kart: 7, kartSistemden: true })).toEqual({ refakatPartisiId: 7, kartSistemden: true });
    expect(baslatmaKartAlani({ kart: null, kartsizGerekce: 'Kart basılamadı' })).toEqual({ kartsizGerekce: 'Kart basılamadı' });
    expect(baslatmaKartAlani({ kart: null, kartsizGerekce: ' ' })).toEqual({});
  });
  it('kart yazılınca o kartla başlar, kart listesi yalnız bilgidir; kartsız başlatma yalnız yetkilide görünür', () => {
    const giden: unknown[] = [];
    const ac = (yetkili: boolean) => render(<KartlaBaslat is="ORN-UE-1" kartlar={kartlar} yetkili={yetkili} kartla={(k) => giden.push(k)} kartsiz={(g) => giden.push(g)} kamera={() => {}} kapat={() => {}} />);
    ac(false);
    expect(screen.queryByRole('button', { name: /Kartsız başlat/ })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Malzeme kartı$/), { target: { value: 'RP:120' } });
    fireEvent.click(screen.getByRole('button', { name: /Kartla başlat/ }));
    expect(screen.queryByRole('button', { name: /UE-000120-P1/ })).toBeNull();
    expect(screen.getByText((_, el) => el?.tagName === 'P' && /Bu işin malzeme kartları: UE-000120-P1/.test(el.textContent ?? ''))).toBeTruthy();
    expect(screen.getByText('Bu işin malzemesi istasyonda görünmüyor.')).toBeTruthy();
    cleanup();
    ac(true);
    const kartsiz = screen.getByRole('button', { name: /Kartsız başlat/ });
    expect((kartsiz as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Kartsız başlatma gerekçesi/), { target: { value: 'Kart basılamadı' } });
    fireEvent.click(kartsiz);
    expect(giden).toEqual([120, 'Kart basılamadı']);
  });
});

describe('4595 a: burada teslim alınmış malzeme', () => {
  const kart = (id: number, ek: Partial<RefakatKarti> = {}): RefakatKarti => ({ id, uretimEmriId: 7, etiket: `UE-7-P${id}`, lotNo: 'ORN-L', malzemeKod: null, malzemeAd: null,
    birim: null, verilen: '10', istasyondaSatirVar: true, sayilan: null, sinir: null, ...ek });
  it('yalnız bu emrin, burada bakiyesi olan ve sınırı dolmamış kayıtları sayılır', () => {
    const l = [kart(1), kart(2, { istasyondaSatirVar: false }), kart(3, { uretimEmriId: 8 }), kart(4, { sayilan: 10, sinir: 10 }), kart(5, { sayilan: 3, sinir: 10 })];
    expect(buradakiKartlar(l, 7).map((k) => k.id)).toEqual([1, 5]);
    expect(buradakiKartlar(l, null)).toEqual([]);
  });
  it('4736: aynı malzemenin üretim lotlarının hepsi doluysa iş yine başlar ya da lot sorulur; dolmamışı varsa yalnız o sayılır', () => {
    const dolu = (id: number, ek: Partial<RefakatKarti> = {}) => kart(id, { malzemeKod: 'ORN-A', uretimLotu: true, sayilan: 0, sinir: 0, ...ek });
    expect(baslatmaKarari(buradakiKartlar([dolu(1), dolu(2)], 7), true)).toEqual({ tur: 'sor' });
    expect(baslatmaKarari(buradakiKartlar([dolu(1)], 7), false)).toEqual({ tur: 'kart', kartId: 1 });
    expect(buradakiKartlar([dolu(1), dolu(2, { sinir: 4 })], 7).map((k) => k.id)).toEqual([2]);
    expect(buradakiKartlar([dolu(1), dolu(2), dolu(3, { malzemeKod: 'ORN-B', sinir: 4 })], 7).map((k) => k.id), 'yan malzemenin lotu taşınanınkini gizlemez').toEqual([1, 2, 3]);
    expect(buradakiKartlar([dolu(1, { uretimLotu: false })], 7), 'numarasız kartın lotu başka emrin de olabilir').toEqual([]);
  });
  it('4706: tek kart sorulmaz; ayrı malzemelerin birer lotunu sunucu bağlar; aynı malzemenin iki lotu sorulur, tek lotlu malzeme listede yoktur', () => {
    const [a, b, b2] = [kart(1, { malzemeKod: 'ORN-A' }), kart(2, { malzemeKod: 'ORN-B' }), kart(3, { malzemeKod: 'ORN-B' })];
    for (const gorunmezGecer of [false, true]) {
      expect(baslatmaKarari([a], gorunmezGecer)).toEqual({ tur: 'kart', kartId: 1 });
      expect(baslatmaKarari([a, b], gorunmezGecer)).toEqual({ tur: 'gec' });
      expect(baslatmaKarari([a, b, b2], gorunmezGecer)).toEqual({ tur: 'sor' });
    }
    expect(belirsizKartlar([a, b, b2]).map((k) => k.id)).toEqual([2, 3]);
    expect(belirsizKartlar([a, b])).toEqual([]);
  });
  it('4706: malzeme görünmüyorsa ilk adımda kartsız başlatma, öncülü olan adımda teslim alınmamış parça ayarı geçer', () => {
    const kural = (kartsiz: string, teslim: string) => ({ ayarlar: [['terminal-kartsiz-baslatma', kartsiz], ['onceki-teslim-gecisi', teslim]]
      .map(([a, deger]) => ({ ayar: { anahtar: `uretim-emirleri.${a!}`, tur: 'secim', deger, baslik: 'B', aciklama: 'A', secenekler: [] }, guncelleyen: null, zaman: null })),
    maddeler: [], yazabilir: false }) as unknown as TerminalKurallariCevabi;
    const [ilk, oncullu] = [{ tmi: { emirId: 7 } }, { tmi: { emirId: 7, oncullu: true } }];
    expect(['durdur', 'sor', 'gec'].map((k) => gorunmezBaslar(ilk, kural(k, 'uyar')))).toEqual([false, false, true]);
    expect(['durdur', 'uyar', 'direkt'].map((k) => gorunmezBaslar(oncullu, kural('gec', k)))).toEqual([false, true, true]);
    expect([gorunmezBaslar(ilk, undefined), gorunmezBaslar(oncullu, undefined)]).toEqual([false, false]);
    expect([false, true].map((g) => baslatmaKarari([], g).tur)).toEqual(['sor', 'gec']);
  });
  it('aynı malzemeden birden çok lot varsa "Hangi lotla?" sorulur, dokunarak seçilir, okutma gerekmez', () => {
    const giden: number[] = [];
    render(<KartlaBaslat is="ORN-UE-1" kartlar={[kart(1), kart(5)]} buradakiler={[kart(1), { ...kart(5), adet: 4 }]} yetkili={false} kartla={(k) => giden.push(k)} kartsiz={() => {}} kamera={() => {}} kapat={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'Hangi lotla?' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Bu istasyondaki lotlar' })).getByRole('button', { name: /UE-7-P5 ile başlat · 4 adet$/ }));
    expect(giden).toEqual([5]);
  });
});

describe('4404 D5: iş malzeme etiketiyle de başlar', () => {
  const ac = (teslimden?: (kod: string) => Promise<number>) => {
    const giden: number[] = [];
    render(<KartlaBaslat is="ORN-UE-1" kartlar={kartlar} yetkili={false} kartla={(k) => giden.push(k)} kartsiz={() => {}} kamera={() => {}} kapat={() => {}}
      {...(teslimden ? { teslimden } : {})} />);
    const okut = (kod: string) => {
      fireEvent.change(screen.getByLabelText(/^Malzeme kartı$/), { target: { value: kod } });
      fireEvent.click(screen.getByRole('button', { name: /Kartla başlat/ }));
    };
    return { giden, okut };
  };
  it('etiket sunucuda bu emrin kartına çevrilir, iş o kartla başlar; etiket kart numarası sanılmaz', async () => {
    const sorulan: string[] = [];
    const { giden, okut } = ac(async (kod) => { sorulan.push(kod); return 120; });
    okut('TS-000124');
    await waitFor(() => { expect(giden).toEqual([120]); });
    expect(sorulan).toEqual(['TS-000124']);
    expect(kartGirdisiCoz('TS-000124', kartlar)).toBeNull();
  });
  it('sunucunun iletisi alanda görünür, iş başlamaz; çözülemeyen yerde etiket kullanılamaz', async () => {
    const { giden, okut } = ac(async () => { throw new Error('Bu malzeme etiketi henüz teslim alınmadı; önce teslim alın.'); });
    okut('TS:124');
    expect(await screen.findByText(/önce teslim alın/)).toBeTruthy();
    expect(giden).toEqual([]);
    cleanup();
    const yok = ac();
    yok.okut('TS:124');
    expect(screen.getByText(ETIKET_BU_ISTE_YOK)).toBeTruthy();
    expect(yok.giden).toEqual([]);
  });
});

describe('4675: el okuyucu pencere açılınca alana dokunmadan okunur', () => {
  const kart = (id: number) => ({ id, etiket: `UE-7-P${id}`, uretimEmriId: 7, lotNo: 'ORN-L', istasyondaSatirVar: true });
  const okut = (hedef: Element, metin: string) => { for (const key of [...metin, 'Enter']) fireEvent.keyDown(hedef, { key }); };
  const ac = (ek: Partial<Parameters<typeof KartlaBaslat>[0]> = {}) => {
    const giden: number[] = [];
    let kapandi = 0;
    render(<KartlaBaslat is="ORN-UE-1" kartlar={[kart(1), kart(5)]} yetkili={false} kartla={(k) => giden.push(k)} kartsiz={() => {}} kamera={() => {}} kapat={() => { kapandi += 1; }} {...ek} />);
    return { giden, kapandi: () => kapandi };
  };
  it('tek malzemede odak alandadır', () => {
    ac();
    expect(document.activeElement).toBe(screen.getByLabelText(/^Malzeme kartı$/));
  });
  it('odak bir düğmedeyken okutulan kart işi başlatır, düğme tıklanmaz', () => {
    const { giden, kapandi } = ac({ buradakiler: [kart(1), kart(5)] });
    const vazgec = screen.getByRole('button', { name: 'Vazgeç' });
    vazgec.focus();
    okut(vazgec, 'RP:5');
    expect(giden).toEqual([5]);
    expect(kapandi()).toBe(0);
  });
  it('çözülemeyen okutma alana yazılır, neden görünür', () => {
    const { giden } = ac({ buradakiler: [kart(1), kart(5)] });
    okut(screen.getByRole('dialog'), 'LOT:ORN-1');
    expect((screen.getByLabelText(/^Malzeme kartı$/) as HTMLInputElement).value).toBe('LOT:ORN-1');
    expect(screen.getByText(/Kart okunamadı/)).toBeTruthy();
    expect(giden).toEqual([]);
  });
  it('kişi kartı kabuğa geçer; üstte başka pencere açıkken dinlenmez', () => {
    const kabuk: boolean[] = [];
    const f = (o: KeyboardEvent) => { if (o.key === 'Enter') kabuk.push(o.defaultPrevented); };
    window.addEventListener('keydown', f);
    const ilk = ac({ buradakiler: [kart(1), kart(5)] });
    okut(screen.getByRole('dialog'), '0004123456');
    window.removeEventListener('keydown', f);
    expect(kabuk).toEqual([false]);
    expect(ilk.giden).toEqual([]);
    cleanup();
    const kapali = ac({ buradakiler: [kart(1), kart(5)], dinle: false });
    okut(screen.getByRole('dialog'), 'RP:5');
    expect(kapali.giden).toEqual([]);
  });
  it('etiket sunucuda çözülürken gelen ikinci okutma yeni istek açmaz; iş bir kez başlar', async () => {
    const sorulan: string[] = [];
    let coz: (id: number) => void = () => {};
    const { giden } = ac({ buradakiler: [kart(1), kart(5)], teslimden: (kod) => { sorulan.push(kod); return new Promise((r) => { coz = r; }); } });
    okut(screen.getByRole('dialog'), 'TS:124');
    okut(screen.getByRole('dialog'), 'TS:124');
    okut(screen.getByRole('dialog'), 'RP:5');
    expect(sorulan).toHaveLength(1);
    expect(giden).toEqual([]);
    coz(1);
    await waitFor(() => { expect(giden).toEqual([1]); });
  });
});
