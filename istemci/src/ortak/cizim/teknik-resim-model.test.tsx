import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BildirimSaglayici } from '../arayuz/index.ts';
import type { CalismaDosyasi } from './kurallar.ts';
import type * as ModelModulu from './model.ts';
import { modelIsle, type ModelSecenegi } from './model.ts';
import { TeknikResim, type TeknikResimKontrolu } from './TeknikResim.tsx';

// 4152: Üretim Terminali 3B modelden teknik resim üretmez (modeldenResimYok); model yalnız 3B görünümde açılır. Öteki kullananlar
// (Hazırlık, Kalite, Çizim stüdyosu) seçeneği vermez; model dosyası açılınca resim bugünkü gibi üretilir. Dosya adları uydurmadır.
const istenen = vi.hoisted(() => ({ need: [] as string[] }));
vi.mock('./model.ts', async (asil) => ({
  ...(await asil<typeof ModelModulu>()),
  modelIsle: vi.fn(async (_d: unknown, _b: Uint8Array, _ad: string, _adim: unknown, opt: ModelSecenegi) => {
    istenen.need.push(opt.need ?? 'draw');
    return {
      kind: 'STEP', fa: 2, V: { meshes: [], ep: new Float32Array(), bbox: { mn: [0, 0, 0], mx: [1, 1, 1] }, diag: 1 },
      D: { w: 100, h: 100, svg: '', info: { scale: '1:1', size: [1, 1, 1], tris: 1 }, balloons: [] },
    };
  }),
}));
vi.mock('./Model3B.tsx', () => ({ Model3B: () => <div data-testid="model-3b" /> }));

afterEach(() => { cleanup(); istenen.need.length = 0; });

const model: CalismaDosyasi = { kind: 'model', name: 'ORN-PARCA.step', bytes: new TextEncoder().encode('ISO-10303-21;') };
const kontrol = (ek: Partial<TeknikResimKontrolu>): TeknikResimKontrolu => ({
  anahtar: 'orn', dosyalar: [model], anaResim: model.name, balonlar: [], balonlarYaz: () => {}, olcumler: {}, olcumlerYaz: () => {}, saltOkunur: true, ...ek,
});

describe('3B modelden teknik resim (4152)', () => {
  it('modeldenResimYok: ana resim model ise resim üretilmez, model 3B görünümde açılır; Dokümanlar\'dan seçilince de', async () => {
    render(<BildirimSaglayici><TeknikResim kontrol={kontrol({ modeldenResimYok: true })} /></BildirimSaglayici>);
    expect(await screen.findByTestId('model-3b')).toBeTruthy();
    expect(istenen.need).toEqual(['3d']);
    fireEvent.click(screen.getByRole('button', { name: 'Dokümanlar' }));
    fireEvent.click(screen.getByRole('button', { name: /ORN-PARCA\.step/ }));
    await waitFor(() => { expect(istenen.need).toEqual(['3d', '3d']); });
    expect(istenen.need).not.toContain('draw');
  });

  it('modeldenResimYok: ana resim model, pakette PDF de varsa PDF açılır; model işlenmez', async () => {
    const pdf: CalismaDosyasi = { kind: 'pdf', name: 'ORN-PARCA.pdf', bytes: new TextEncoder().encode('%PDF-1.4') };
    render(<BildirimSaglayici><TeknikResim kontrol={kontrol({ modeldenResimYok: true, dosyalar: [model, pdf] })} /></BildirimSaglayici>);
    // jsdom PDF'i çizemez ("Açılamadı"); açılmaya çalışılan PDF'tir, model ne resme ne 3B'ye işlenir.
    expect(await screen.findByText(/Açılamadı/)).toBeTruthy();
    expect(istenen.need).toEqual([]);
    expect(screen.queryByTestId('model-3b')).toBeNull();
  });

  it('seçenek verilmezse model açılınca teknik resim üretilir (Hazırlık, Kalite, Çizim stüdyosu)', async () => {
    render(<BildirimSaglayici><TeknikResim kontrol={kontrol({})} /></BildirimSaglayici>);
    await waitFor(() => { expect(istenen.need).toEqual(['draw']); });
    expect(screen.queryByTestId('model-3b')).toBeNull();
  });

  it('terminalde (besliCubuk) 3B görünümde de Dokümanlar düğmesi yok; Odak modu durur (4478)', async () => {
    render(<BildirimSaglayici><TeknikResim kontrol={kontrol({ modeldenResimYok: true })} besliCubuk /></BildirimSaglayici>);
    expect(await screen.findByTestId('model-3b')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Odak modu · tam ekran' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Dokümanlar' })).toBeNull();
  });

  it('ucBoyutElle: model kendiliğinden yüklenmez; nedeni ve "3B modeli aç" görünür, basınca açılır (4870)', async () => {
    render(<BildirimSaglayici><TeknikResim kontrol={kontrol({ modeldenResimYok: true })} besliCubuk ucBoyutElle /></BildirimSaglayici>);
    const ac = await screen.findByRole('button', { name: '3B modeli aç' });
    expect(screen.getByText('Bu işin teknik resmi yok, 3B modeli var.')).toBeTruthy();
    expect(istenen.need).toEqual([]);
    fireEvent.click(ac);
    expect(await screen.findByTestId('model-3b')).toBeTruthy();
    expect(istenen.need).toEqual(['3d']);
    expect(screen.queryByRole('button', { name: '3B modeli aç' })).toBeNull();
  });

  it('dosya açılırken ekran kapanırsa kalan iş durum yazmaz, sahipsiz hata bırakmaz (5156)', async () => {
    let reddet: (h: Error) => void = () => {};
    vi.mocked(modelIsle).mockImplementationOnce(() => new Promise((_coz, red) => { istenen.need.push('draw'); reddet = red; }));
    const sahipsiz: unknown[] = [];
    const yakala = (h: unknown) => { sahipsiz.push(h); };
    const gunluk = vi.spyOn(console, 'error').mockImplementation(() => {});
    process.on('unhandledRejection', yakala);
    try {
      const { unmount } = render(<BildirimSaglayici><TeknikResim kontrol={kontrol({})} /></BildirimSaglayici>);
      await waitFor(() => { expect(istenen.need).toEqual(['draw']); });
      unmount();
      // Pencere yokken durum yazmak React'te hata verir: test ortamı ekranla birlikte kapanınca olan da budur.
      vi.stubGlobal('window', undefined);
      reddet(new Error('deneme: model işlenmez'));
      await new Promise((coz) => { setTimeout(coz, 20); });
      expect(sahipsiz).toEqual([]);
    } finally { vi.unstubAllGlobals(); process.off('unhandledRejection', yakala); gunluk.mockRestore(); }
  });
});
