import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { bosAdim, type AdimTaslagi } from '../sartnameler/kurallar.ts';
import { ResimDuzenleyici } from './ResimDuzenleyici.tsx';

// Tuval testte çizilmez: açma, çizim ve dosyaya çevirme sahte; düzenleme durumu tuvalin erişilebilir adından okunur.
const cizimler: { aci: number; alan: unknown; isaretler: unknown[] }[] = [];
vi.mock('./resim-tuval.ts', () => ({
  gorunusOku: () => ({ isaret: 'a', zemin: 'b', perde: 'c', yazi: 'd' }),
  resimAc: () => Promise.resolve({ kaynak: {}, en: 1000, boy: 800 }),
  resmiCiz: (_t: unknown, _r: unknown, aci: number, alan: unknown, isaretler: unknown[]) => { cizimler.push({ aci, alan, isaretler }); },
  tuvaldenDosya: () => Promise.resolve({ blob: new Blob(['x'], { type: 'image/png' }), uzanti: 'png' }),
}));

afterEach(() => { cleanup(); cizimler.length = 0; vi.unstubAllGlobals(); });

// Uydurma veri (ORN-): iki adım, ikincisinde kayıtlı bir resim.
const medya = { ozet: 'a'.repeat(64), ad: 'ORN-kapak.png', tur: 'resim' as const, boyut: 100 };
const adimlar = (): AdimTaslagi[] => [{ ...bosAdim(), baslik: 'Pimi tak' }, { ...bosAdim(), baslik: 'Kapağı vidala', medya: [medya] }];

function ac(o: Partial<Parameters<typeof ResimDuzenleyici>[0]> = {}) {
  const ekle = vi.fn((_b: Blob, ad: string) => Promise.resolve(`${ad} eklendi`));
  const adimSec = vi.fn();
  const asiliKaldir = vi.fn();
  render(<ResimDuzenleyici adimlar={adimlar()} adimNo={0} adimSec={adimSec} kapali={false} sahneResmi={null} sahneNedeni="Model açılınca resim alınır." ekle={ekle} asiliKaldir={asiliKaldir} {...o} />);
  return { ekle, adimSec, asiliKaldir };
}
const dosyaSec = (etiket: string) => {
  const girdi = screen.getByText(etiket).closest('label')?.querySelector('input');
  if (!girdi) throw new Error('girdi yok');
  fireEvent.change(girdi, { target: { files: [new File(['x'], 'ORN-foto.jpg', { type: 'image/jpeg' })] } });
};
const tuval = () => screen.getByLabelText(/Düzenlenen resim/);

describe('talimat resmi düzenleyicisi (3846 dilim 2)', () => {
  it('yüklenen fotoğrafa numara konur, geri alınır, kopya adıma eklenir ve düzenleyici boşalır', async () => {
    const { ekle } = ac();
    expect(screen.getByRole('button', { name: /Kopyayı adıma ekle/ })).toHaveProperty('disabled', true);
    dosyaSec('Dosya yükle');
    await waitFor(() => { expect(tuval()).toBeTruthy(); });
    fireEvent.click(screen.getByRole('button', { name: /Numara/ }));
    fireEvent.pointerDown(tuval(), { clientX: 0, clientY: 0 });
    fireEvent.keyDown(tuval(), { key: 'Enter' });
    expect(tuval().getAttribute('aria-label')).toContain('2 işaret');
    expect(cizimler.at(-1)?.isaretler).toMatchObject([{ tur: 'numara', no: 1 }, { tur: 'numara', no: 2, yer: { x: 500, y: 400 } }]);
    fireEvent.click(screen.getByRole('button', { name: /Geri al/ }));
    expect(tuval().getAttribute('aria-label')).toContain('1 işaret');
    fireEvent.click(screen.getByRole('button', { name: /Kopyayı adıma ekle/ }));
    await waitFor(() => { expect(ekle).toHaveBeenCalledTimes(1); });
    expect(ekle.mock.calls[0]?.[1]).toBe('ORN-foto-duzenli.png');
    expect(await screen.findByText('ORN-foto-duzenli.png eklendi')).toBeTruthy();
    expect(screen.queryByLabelText(/Düzenlenen resim/)).toBeNull();
  });

  it('boş yazı konmaz; döndürme işaret varken onay ister ve onaydan sonra işaretler kalkar', async () => {
    ac();
    dosyaSec('Fotoğraf çek');
    await waitFor(() => { expect(tuval()).toBeTruthy(); });
    fireEvent.click(screen.getByRole('button', { name: /Yazı/ }));
    fireEvent.pointerDown(tuval(), { clientX: 0, clientY: 0 });
    expect(screen.getByRole('status').textContent).toBe('Yazı boş olamaz; önce kutuya yazın.');
    fireEvent.change(screen.getByPlaceholderText('Pim yönü'), { target: { value: 'ORN yön' } });
    fireEvent.pointerDown(tuval(), { clientX: 0, clientY: 0 });
    expect(tuval().getAttribute('aria-label')).toContain('1 işaret');
    fireEvent.click(screen.getByRole('button', { name: /Döndür/ }));
    expect(await screen.findByText('Döndürünce kırpma ve işaretler kalkar; Geri al ile dönebilirsiniz.')).toBeTruthy();
    const onay = screen.getAllByRole('button', { name: 'Döndür' }).at(-1);
    if (onay) fireEvent.click(onay);
    await waitFor(() => { expect(tuval().getAttribute('aria-label')).toContain('0 işaret'); });
    expect(cizimler.at(-1)?.aci).toBe(90);
  });

  it('adımdaki resim değişmeden eklenmez; 3B kaynağı nedeniyle kapalı; adım seçimi çağırana gider', async () => {
    const blob = new Blob(['x'], { type: 'image/png' });
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, blob: () => Promise.resolve(blob) })));
    const { adimSec } = ac({ adimNo: 1 });
    expect(screen.getByRole('button', { name: /3B sahneden al/ })).toHaveProperty('disabled', true);
    expect(screen.getByText('3B sahneden al: Model açılınca resim alınır.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /ORN-kapak.png/ }));
    await waitFor(() => { expect(tuval()).toBeTruthy(); });
    expect(screen.getByRole('button', { name: /Kopyayı adıma ekle/ })).toHaveProperty('disabled', true);
    expect(screen.getByText('Resim değişmedi; kırpın ya da işaretleyin.')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '0' } });
    expect(adimSec).toHaveBeenCalledWith(0);
  });

  it('adımdaki resim sunucudan okunamazsa nedeni olduğu gibi yazılır', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: false, blob: () => Promise.reject(new Error('yok')) })));
    ac({ adimNo: 1 });
    fireEvent.click(screen.getByRole('button', { name: /ORN-kapak.png/ }));
    expect(await screen.findByText('Resim sunucudan okunamadı; yeni yüklendiyse önce Taslağı kaydet.')).toBeTruthy();
  });

  it('adımdaki resimden kopya eklenince asıl resmi adımdan kaldırmak önerilir (Risk N1)', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob(['x'])) })));
    const { ekle, asiliKaldir } = ac({ adimNo: 1 });
    fireEvent.click(screen.getByRole('button', { name: /ORN-kapak.png/ }));
    await waitFor(() => { expect(tuval()).toBeTruthy(); });
    fireEvent.click(screen.getByRole('button', { name: /Gizle \(mozaik\)/ }));
    fireEvent.pointerDown(tuval(), { clientX: 0, clientY: 0 });
    // jsdom'da tuvalin ölçüsü 0: sürükleme ekran noktasından resmin karşı köşesine taşınır.
    fireEvent.pointerMove(tuval(), { clientX: 10, clientY: 10 });
    fireEvent.pointerUp(tuval());
    fireEvent.click(screen.getByRole('button', { name: /Geri al/ }));
    fireEvent.click(screen.getByRole('button', { name: /Numara/ }));
    fireEvent.keyDown(tuval(), { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: /Kopyayı adıma ekle/ }));
    await waitFor(() => { expect(ekle).toHaveBeenCalledTimes(1); });
    fireEvent.click(await screen.findByRole('button', { name: /Asıl resmi adımdan kaldır/ }));
    expect(asiliKaldir).toHaveBeenCalledWith('a'.repeat(64));
  });

  it('3B sahneden alınan resim açılır; adım dolu ya da yetki yoksa ekleme kapalı', async () => {
    const sahneResmi = vi.fn(() => Promise.resolve(new Blob(['x'], { type: 'image/png' })));
    const dolu = { ...bosAdim(), medya: [1, 2, 3, 4, 5].map((i) => ({ ...medya, ozet: String(i).repeat(64) })) };
    render(<ResimDuzenleyici adimlar={[dolu]} adimNo={0} adimSec={vi.fn()} kapali={false} sahneResmi={sahneResmi} sahneNedeni={null} ekle={vi.fn()} asiliKaldir={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /3B sahneden al/ }));
    await waitFor(() => { expect(tuval()).toBeTruthy(); });
    expect(sahneResmi).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Bu adımda 5 medya var; birini Metin ve kontrol sekmesinden kaldırın.')).toBeTruthy();
    cleanup();
    ac({ kapali: true });
    expect(screen.getByText('Dosya yükle').closest('label')?.querySelector('input')).toHaveProperty('disabled', true);
  });
});
