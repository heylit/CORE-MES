import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { bosAdim, type AdimTaslagi } from '../sartnameler/kurallar.ts';
import type { KesDurumu } from './video-kes.ts';
import { VideoDuzenleyici } from './VideoDuzenleyici.tsx';

// Tarayıcı videosu ve MediaRecorder testte yoktur: video bilgisi, kopya kaydı ve tuval çizimi sahte.
const durum = vi.hoisted(() => ({ destek: true, ses: true, sure: 24, kayitlar: [] as KesDurumu[], sesler: [] as boolean[], kapatilan: 0, iptal: (): void => {}, sonuc: null as Promise<Blob> | null }));
vi.mock('./video.ts', () => ({
  videoDesteklenirMi: () => durum.destek,
  sesDesteklenirMi: () => durum.ses,
  sesBaglantisiniKapat: () => { durum.kapatilan += 1; },
  videoBilgisi: () => Promise.resolve({ sure: durum.sure, en: 1280, boy: 720 }),
  kesimiKaydet: (_v: unknown, d: KesDurumu, _g: unknown, _i: unknown, ses: boolean) => { durum.kayitlar.push(d); durum.sesler.push(ses); return { iptal: () => { durum.iptal(); }, sonuc: durum.sonuc ?? Promise.resolve(new Blob(['x'], { type: 'video/mp4' })) }; },
}));
vi.mock('./resim-tuval.ts', () => ({ gorunusOku: () => ({ isaret: 'a', zemin: 'b', perde: 'c', yazi: 'd' }), isaretleriCiz: () => {} }));

beforeEach(() => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:orn', revokeObjectURL: () => {} }));
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: () => Promise.resolve() });
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: () => {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); Object.assign(durum, { destek: true, ses: true, sure: 24, kayitlar: [], sesler: [], kapatilan: 0, iptal: () => {}, sonuc: null }); });

// Uydurma veri (ORN-): ikinci adımda kayıtlı bir video.
const medya = { ozet: 'c'.repeat(64), ad: 'ORN-mil.mp4', tur: 'video' as const, boyut: 100 };
const adimlar = (): AdimTaslagi[] => [{ ...bosAdim(), baslik: 'Mili tak' }, { ...bosAdim(), baslik: 'Kapağı vidala', medya: [medya] }];

function ac(o: Partial<Parameters<typeof VideoDuzenleyici>[0]> = {}) {
  const ekle = vi.fn((_b: Blob, ad: string) => Promise.resolve(`${ad} eklendi`));
  const asiliKaldir = vi.fn();
  render(<VideoDuzenleyici adimlar={adimlar()} adimNo={0} adimSec={vi.fn()} kapali={false} sahneVideosu={null} sahneNedeni="Model açılınca video kaydedilir." ekle={ekle} asiliKaldir={asiliKaldir} {...o} />);
  return { ekle, asiliKaldir };
}
const yukle = (tur = 'video/mp4') => {
  const girdi = screen.getByText('Video yükle').closest('label')?.querySelector('input');
  fireEvent.change(girdi!, { target: { files: [new File(['x'], 'ORN-montaj.mp4', { type: tur })] } });
};
const zaman = () => screen.getByRole('slider');
const git = (sn: number) => { fireEvent.change(zaman(), { target: { value: String(sn) } }); };
const ileti = () => screen.getAllByRole('status').map((d) => d.textContent).join(' | ');

describe('talimat videosu düzenleyicisi (3846 dilim 3)', () => {
  it('başlangıç ve bitiş seçilir, zamanlı yazı konur, kesilen ve işaretlenen kopya adıma eklenir', async () => {
    const { ekle } = ac();
    yukle();
    await waitFor(() => { expect(zaman()).toBeTruthy(); });
    expect(screen.getByRole('button', { name: /Kopyayı adıma ekle/ }).className).not.toContain('birincil');
    git(6);
    fireEvent.click(screen.getByRole('button', { name: /Başlangıç burası/ }));
    expect(ileti()).toContain('Başlangıç 0:06.');
    git(4);
    fireEvent.click(screen.getByRole('button', { name: /Bitiş burası/ }));
    expect(ileti()).toContain('Bitiş başlangıçtan en az 1 sn sonra olmalı.');
    git(14);
    fireEvent.click(screen.getByRole('button', { name: /Bitiş burası/ }));
    expect(screen.getByText(/bölüm 0:06 - 0:14 \(0:08\)/)).toBeTruthy();
    git(8);
    fireEvent.click(screen.getByRole('button', { name: /Yazı/ }));
    fireEvent.change(screen.getByPlaceholderText('Tam oturt'), { target: { value: 'ORN tam oturt' } });
    fireEvent.keyDown(screen.getByLabelText(/İşaret alanı/), { key: 'Enter' });
    expect(screen.getByRole('button', { name: 'Yazı · ORN tam oturt · 0:08 · 3 sn' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Kopyayı adıma ekle/ }));
    await waitFor(() => { expect(ekle).toHaveBeenCalledTimes(1); });
    expect(durum.kayitlar[0]).toMatchObject({ bas: 6, son: 14, isaretler: [{ an: 8, sure: 3, isaret: { tur: 'yazi', metin: 'ORN tam oturt', yer: { x: 640, y: 360 } } }] });
    expect(ekle.mock.calls[0]?.[1]).toBe('ORN-montaj-kesik.mp4');
    expect(await screen.findByText('ORN-montaj-kesik.mp4 eklendi')).toBeTruthy();
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('MP4 olmayan dosya açılmaz; tarayıcı MP4 kaydedemiyorsa kopya kapalı ve nedeni yazar', async () => {
    durum.destek = false;
    ac();
    yukle('video/webm');
    expect(ileti()).toContain('Yalnız MP4 video açılır.');
    yukle();
    await waitFor(() => { expect(zaman()).toBeTruthy(); });
    expect(screen.getByRole('button', { name: /Kopyayı adıma ekle/ })).toHaveProperty('disabled', true);
    expect(screen.getByText('Bu tarayıcı MP4 kaydedemiyor; kopya için Chrome ya da Edge kullanın.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /3B sahneden kaydet/ })).toHaveProperty('disabled', true);
  });

  it('adımdaki video kesilmeden eklenmez; 3 dakikayı geçen bölüm nedeniyle kapalı', async () => {
    durum.sure = 200;
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob(['x'])) })));
    const { asiliKaldir } = ac({ adimNo: 1 });
    fireEvent.click(screen.getByRole('button', { name: /ORN-mil.mp4/ }));
    await waitFor(() => { expect(zaman()).toBeTruthy(); });
    expect(screen.getByText('Kesilen bölüm 3:20; talimat videosu en çok 3:00 olur. Başlangıç ya da bitişi yaklaştırın.')).toBeTruthy();
    git(30);
    fireEvent.click(screen.getByRole('button', { name: /Başlangıç burası/ }));
    expect(screen.getByRole('button', { name: /Kopyayı adıma ekle/ })).toHaveProperty('disabled', false);
    fireEvent.click(screen.getByRole('button', { name: /Kopyayı adıma ekle/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Asıl videoyu adımdan kaldır/ }));
    expect(asiliKaldir).toHaveBeenCalledWith('c'.repeat(64));
  });

  it('kopya hazırlanırken ilerleme ve İptal görünür; İptal kaydı durdurur', async () => {
    let reddet: (h: Error) => void = () => {};
    durum.sonuc = new Promise<Blob>((_c, r) => { reddet = r; });
    const { StudyoHatasi } = await import('./kurallar.ts');
  durum.iptal = vi.fn(() => { reddet(new StudyoHatasi('Kopya iptal edildi.')); });
    ac();
    yukle();
    await waitFor(() => { expect(zaman()).toBeTruthy(); });
    git(10);
    fireEvent.click(screen.getByRole('button', { name: /Bitiş burası/ }));
    fireEvent.click(screen.getByRole('button', { name: /Kopyayı adıma ekle/ }));
    expect(await screen.findByText(/Kopya hazırlanıyor: video yeniden oynatılıp kaydediliyor, 0:10'ün 0:00'sı/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /İptal/ }));
    expect(durum.iptal).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Kopya iptal edildi.')).toBeTruthy();
    expect(zaman()).toBeTruthy();
  });

  it('ses varsayılan kapalı ve kopya sessiz; işaretlenince önizlemede duyulur ve kopyaya girer, tarayıcı desteklemiyorsa seçenek kapalı', async () => {
    ac();
    yukle();
    await waitFor(() => { expect(zaman()).toBeTruthy(); });
    const kutu = () => screen.getByRole('checkbox', { name: /Ses kopyaya girsin/ });
    const oynatici = () => screen.getByLabelText(/Düzenlenen video/) as HTMLVideoElement;
    expect(kutu()).toHaveProperty('checked', false);
    expect(oynatici().muted).toBe(true);
    expect(screen.getByText(/Ses kopyaya girmez\./)).toBeTruthy();
    fireEvent.click(kutu());
    expect(oynatici().muted).toBe(false);
    expect(screen.getByText(/Ses kopyaya girer\./)).toBeTruthy();
    git(10);
    fireEvent.click(screen.getByRole('button', { name: /Bitiş burası/ }));
    fireEvent.click(screen.getByRole('button', { name: /Kopyayı adıma ekle/ }));
    await screen.findByText('ORN-montaj-kesik.mp4 eklendi');
    yukle();
    await waitFor(() => { expect(zaman()).toBeTruthy(); });
    // Seçim stüdyo açıkken sonraki videoda da kalır; kapatılınca kopya sessizdir.
    expect(kutu()).toHaveProperty('checked', true);
    fireEvent.click(kutu());
    expect(oynatici().muted).toBe(true);
    git(10);
    fireEvent.click(screen.getByRole('button', { name: /Bitiş burası/ }));
    fireEvent.click(screen.getByRole('button', { name: /Kopyayı adıma ekle/ }));
    await waitFor(() => { expect(durum.sesler).toEqual([true, false]); });
    cleanup();
    durum.ses = false;
    ac();
    yukle();
    await waitFor(() => { expect(zaman()).toBeTruthy(); });
    expect(screen.getByRole('checkbox', { name: /bu tarayıcı sesli MP4 kaydedemiyor/ })).toHaveProperty('disabled', true);
    expect(oynatici().muted).toBe(true);
  });

  it('video kapanınca ses bağlantısı bırakılır; kaynak açıkken bırakılmaz', async () => {
    ac();
    yukle();
    await waitFor(() => { expect(zaman()).toBeTruthy(); });
    expect(durum.kapatilan).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(durum.kapatilan).toBe(1); });
    yukle();
    await waitFor(() => { expect(zaman()).toBeTruthy(); });
    cleanup();
    expect(durum.kapatilan).toBe(2);
  });
});
