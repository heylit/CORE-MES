import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { baslatmaKartAlani } from '../../../../../../arkon/web/src/data/refakat-karti.ts';
import { ETIKET_BU_ISTE_YOK, KartlaBaslat, kartGirdisiCoz } from './KartlaBaslat.tsx';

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
    fireEvent.change(screen.getByLabelText(/^Kart/), { target: { value: 'RP:120' } });
    fireEvent.click(screen.getByRole('button', { name: /Kartla başlat/ }));
    expect(screen.queryByRole('button', { name: /UE-000120-P1/ })).toBeNull();
    expect(screen.getByText(/Bu işin kartları: UE-000120-P1/)).toBeTruthy();
    expect(screen.getByText('Kart okutulmadan iş başlamaz.')).toBeTruthy();
    cleanup();
    ac(true);
    const kartsiz = screen.getByRole('button', { name: /Kartsız başlat/ });
    expect((kartsiz as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Kartsız başlatma gerekçesi/), { target: { value: 'Kart basılamadı' } });
    fireEvent.click(kartsiz);
    expect(giden).toEqual([120, 'Kart basılamadı']);
  });
});

describe('4404 D5: iş malzeme etiketiyle de başlar', () => {
  const ac = (teslimden?: (kod: string) => Promise<number>) => {
    const giden: number[] = [];
    render(<KartlaBaslat is="ORN-UE-1" kartlar={kartlar} yetkili={false} kartla={(k) => giden.push(k)} kartsiz={() => {}} kamera={() => {}} kapat={() => {}}
      {...(teslimden ? { teslimden } : {})} />);
    const okut = (kod: string) => {
      fireEvent.change(screen.getByLabelText(/^Kart/), { target: { value: kod } });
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
