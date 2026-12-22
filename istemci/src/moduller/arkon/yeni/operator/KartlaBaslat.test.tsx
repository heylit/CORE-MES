import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { baslatmaKartAlani, type RefakatKarti } from '../../../../../../arkon/web/src/data/refakat-karti.ts';
import { buradakiKartlar, ETIKET_BU_ISTE_YOK, KartlaBaslat, kartGirdisiCoz } from './KartlaBaslat.tsx';

const kartlar = [{ id: 120, etiket: 'UE-000120-P1' }];
afterEach(cleanup);

describe('3337-2 a: iş refakat kartıyla başlar', () => {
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
    expect(baslatmaKartAlani({ kart: null, kartsizGerekce: 'Kart basılamadı' })).toEqual({ kartsizGerekce: 'Kart basılamadı' });
    expect(baslatmaKartAlani({ kart: null, kartsizGerekce: ' ' })).toEqual({});
  });
  it('kart yazılınca o kartla başlar, kart listesi yalnız bilgidir; kartsız başlatma yalnız yetkilide görünür', () => {
    const giden: unknown[] = [];
    const ac = (yetkili: boolean) => render(<KartlaBaslat is="ORN-UE-1" kartlar={kartlar} yetkili={yetkili} kartla={(k) => giden.push(k)} kartsiz={(g) => giden.push(g)} kamera={() => {}} kapat={() => {}} />);
    ac(false);
    expect(screen.queryByRole('button', { name: /Kartsız başlat/ })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Malzeme etiketi$/), { target: { value: 'RP:120' } });
    fireEvent.click(screen.getByRole('button', { name: /Etiketle başlat/ }));
    expect(screen.queryByRole('button', { name: /UE-000120-P1/ })).toBeNull();
    expect(screen.getByText((_, el) => el?.tagName === 'P' && /Bu işin refakat kayıtları: UE-000120-P1/.test(el.textContent ?? ''))).toBeTruthy();
    expect(screen.getByText('Bu işin malzemesi burada teslim alınmamış.')).toBeTruthy();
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
  it('birden çok malzeme burada ise dokunarak seçilir, okutma gerekmez', () => {
    const giden: number[] = [];
    render(<KartlaBaslat is="ORN-UE-1" kartlar={[kart(1), kart(5)]} buradakiler={[kart(1), kart(5)]} yetkili={false} kartla={(k) => giden.push(k)} kartsiz={() => {}} kamera={() => {}} kapat={() => {}} />);
    fireEvent.click(within(screen.getByRole('group', { name: 'Burada teslim alınan malzemeler' })).getByRole('button', { name: /UE-7-P5 ile başlat/ }));
    expect(giden).toEqual([5]);
  });
});

describe('4404 D5: iş malzeme etiketiyle de başlar', () => {
  const ac = (teslimden?: (kod: string) => Promise<number>) => {
    const giden: number[] = [];
    render(<KartlaBaslat is="ORN-UE-1" kartlar={kartlar} yetkili={false} kartla={(k) => giden.push(k)} kartsiz={() => {}} kamera={() => {}} kapat={() => {}}
      {...(teslimden ? { teslimden } : {})} />);
    const okut = (kod: string) => {
      fireEvent.change(screen.getByLabelText(/^Malzeme etiketi$/), { target: { value: kod } });
      fireEvent.click(screen.getByRole('button', { name: /Etiketle başlat/ }));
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
    expect(document.activeElement).toBe(screen.getByLabelText(/^Malzeme etiketi$/));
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
    expect((screen.getByLabelText(/^Malzeme etiketi$/) as HTMLInputElement).value).toBe('LOT:ORN-1');
    expect(screen.getByText(/Etiket okunamadı/)).toBeTruthy();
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
