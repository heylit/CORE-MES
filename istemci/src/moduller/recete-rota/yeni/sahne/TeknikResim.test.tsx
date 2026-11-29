import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { MalzemeBelgeleriCevabi } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { TeknikResimSekmesi } from './TeknikResim.tsx';

// Belge Merkezi okuması, dosya indirme ve pdf.js testte sahte; tuval çizilmez (bağlam sahte), bölge örtünün erişilebilir adından okunur.
const durum = vi.hoisted(() => ({
  liste: null as unknown,
  hata: null as unknown,
  indirilen: [] as number[][],
  sayfalar: [] as number[],
}));
vi.mock('./veri.ts', () => ({
  useTeknikResimler: () => (durum.hata !== null
    ? { isPending: false, isError: true, error: durum.hata, data: undefined, refetch: vi.fn() }
    : { isPending: false, isError: false, error: null, data: durum.liste, refetch: vi.fn() }),
  teknikResimDosyasi: (b: number, r: number) => { durum.indirilen.push([b, r]); return Promise.resolve(new Uint8Array([1])); },
  studyoHataIletisi: (_h: unknown, yedek: string) => yedek,
}));
const sayfaTuvali = () => { const t = document.createElement('canvas'); t.width = 4096; t.height = 2896; return t; };
vi.mock('./teknik-resim-pdf.ts', () => ({
  pdfAc: () => Promise.resolve({ numPages: 3 }),
  pdfSayfasi: (_b: unknown, s: number) => { durum.sayfalar.push(s); return Promise.resolve(sayfaTuvali()); },
}));
vi.mock('./resim-tuval.ts', () => ({
  gorunusOku: () => ({ isaret: 'a', zemin: 'b', perde: 'c', yazi: 'd' }),
  resimAc: () => Promise.resolve({ kaynak: {}, en: 2000, boy: 1000 }),
}));

const sahteBaglam = { drawImage: vi.fn(), fillRect: vi.fn(), clearRect: vi.fn(), strokeRect: vi.fn(), fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1 };
beforeEach(() => {
  // jsdom'da PointerEvent yok: fare olayı olarak kurulur ki clientX ve clientY taşınsın.
  if (typeof window.PointerEvent === 'undefined') vi.stubGlobal('PointerEvent', class extends MouseEvent { readonly pointerId = 1; });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(sahteBaglam as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 1024, height: 724, right: 1024, bottom: 724, x: 0, y: 0, toJSON: () => ({}) });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); Object.assign(durum, { liste: null, hata: null, indirilen: [], sayfalar: [] }); });

// Uydurma veri (ORN-): yayında bir PDF teknik resim.
const pdfRevizyonu = {
  id: 12, sira: 2, harf: 'B', durum: 'yayinda' as const, ozet: 'a'.repeat(64), dosyaAdi: 'ORN-TR-001.pdf', dosyaTuru: 'pdf' as const, boyut: 100,
  not: null, yukleyenAd: null, yuklendi: '2026-11-29T08:00:00.000Z', yayinlayanAd: null, yayinlandi: null, onizlemeKareSayisi: 0, antetRev: 'C',
};
const liste = (dosyaTuru: 'pdf' | 'png' | 'dxf' = 'pdf'): MalzemeBelgeleriCevabi => ({
  belgeler: [{ id: 7, ad: 'ORN-mil', tur: 'teknik-resim', resimNo: 'ORN-TR-001', surum: 1, kapak: false, revizyonlar: [{ ...pdfRevizyonu, dosyaTuru }] }],
  oneriler: [], kucukResim: null,
});

function ac(kapali = false) {
  const acildi = vi.fn();
  render(<TeknikResimSekmesi urunId={5} kapali={kapali} ac={acildi} />);
  return acildi;
}
const ortu = () => screen.getByLabelText(/^Teknik resim: /);
const ileti = () => screen.getAllByRole('status').map((d) => d.textContent).join(' | ');

describe('talimat stüdyosu teknik resim sekmesi (3846)', () => {
  it('tek yayındaki PDF kendiliğinden açılır, sayfa değişir, sürüklenen bölge Resim sekmesine sayfa pikseliyle gider', async () => {
    durum.liste = liste();
    const acildi = ac();
    await waitFor(() => { expect(ortu()).toBeTruthy(); });
    expect(screen.getByRole('button', { name: /ORN-mil \(ORN-TR-001\) · rev C/ }).getAttribute('aria-pressed')).toBe('true');
    expect(durum.indirilen).toEqual([[7, 12]]);
    expect(screen.getByRole('button', { name: /Bölgeyi Resim sekmesinde aç/ })).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Sayfa'), { target: { value: '2' } });
    await waitFor(() => { expect(ortu().getAttribute('aria-label')).toContain('sayfa 2'); });
    expect(durum.sayfalar).toEqual([1, 2]);
    fireEvent.pointerDown(ortu(), { clientX: 100, clientY: 100 });
    fireEvent.pointerMove(ortu(), { clientX: 612, clientY: 462 });
    fireEvent.pointerUp(ortu(), { clientX: 612, clientY: 462 });
    expect(ortu().getAttribute('aria-label')).toContain('Bölge seçildi.');
    fireEvent.click(screen.getByRole('button', { name: /Bölgeyi Resim sekmesinde aç/ }));
    expect(acildi).toHaveBeenCalledTimes(1);
    const [resim, ad] = acildi.mock.calls[0] as [{ en: number; boy: number }, string];
    expect({ en: resim.en, boy: resim.boy }).toEqual({ en: 2048, boy: 1448 });
    expect(ad).toBe('ORN-mil-ORN-TR-001-revC-s2-bolge.png');
  });

  it('tek dokunuş bölge seçmez; Kaydır kipinde sürükleme bölge çizmez; sayfanın tamamı açılabilir', async () => {
    durum.liste = liste('png');
    const acildi = ac();
    fireEvent.click(screen.getByRole('button', { name: /rev C/ }));
    await waitFor(() => { expect(ortu()).toBeTruthy(); });
    fireEvent.pointerDown(ortu(), { clientX: 100, clientY: 100 });
    fireEvent.pointerUp(ortu(), { clientX: 100, clientY: 100 });
    expect(ileti()).toContain('Bölge seçmek için resmin üzerinde bir alan sürükleyin.');
    fireEvent.click(screen.getByRole('button', { name: /Kaydır/ }));
    fireEvent.pointerDown(ortu(), { clientX: 100, clientY: 100 });
    fireEvent.pointerUp(ortu(), { clientX: 600, clientY: 400 });
    expect(ortu().getAttribute('aria-label')).toContain('Bölge seçilmedi.');
    fireEvent.click(screen.getByRole('button', { name: /Sayfanın tamamını aç/ }));
    const [resim, ad] = acildi.mock.calls[0] as [{ en: number; boy: number }, string];
    expect({ en: resim.en, boy: resim.boy }).toEqual({ en: 2000, boy: 1000 });
    expect(ad).toBe('ORN-mil-ORN-TR-001-revC-bolge.png');
  });

  it('yetkisizde nedeni yazar; yalnız DXF varsa biçimi söyler; yetkisiz kullanıcı bölge açamaz', async () => {
    durum.hata = new ApiHatasi(403, null);
    ac();
    expect(screen.getByText(/Teknik resimleri görme yetkiniz yok/)).toBeTruthy();
    cleanup();
    durum.hata = null;
    durum.liste = liste('dxf');
    ac();
    expect(screen.getByText(/açılamayan biçimde/)).toBeTruthy();
    cleanup();
    durum.liste = liste();
    ac(true);
    fireEvent.click(screen.getByRole('button', { name: /rev C/ }));
    await waitFor(() => { expect(ortu()).toBeTruthy(); });
    expect(screen.getByRole('button', { name: /Sayfanın tamamını aç/ })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: /Bölge seç/ })).toHaveProperty('disabled', true);
  });
});
