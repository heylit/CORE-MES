import { afterEach, describe, expect, it, vi } from 'vitest';
import { fotografHazirla } from './foto-hazirla.ts';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('fotoğraf hazırlama', () => {
  it('açılamayan HEIC ve bozuk resim ayrı nedenle reddedilir', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error('açılamadı'); }));
    await expect(fotografHazirla(new File(['x'], 'ORN.heic', { type: '' }))).rejects.toThrow('Bu tarayıcı HEIC fotoğrafı açamıyor.');
    await expect(fotografHazirla(new File(['x'], 'ORN.jpg', { type: 'image/jpeg' }))).rejects.toThrow('Resim açılamadı; dosya bozuk olabilir.');
  });

  it('açılabilen HEIC yönü uygulanıp küçültülerek JPEG adıyla çıkar', async () => {
    const oku = vi.fn(async () => ({ width: 8000, height: 2000, close: () => undefined }));
    vi.stubGlobal('createImageBitmap', oku);
    const sira: unknown[] = [];
    const tuval = { fillStyle: '', fillRect: (...a: number[]) => { sira.push([tuval.fillStyle, ...a]); }, drawImage: vi.fn(() => { sira.push('resim'); }) };
    const ciz = tuval.drawImage;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(tuval as never);
    const cikti = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cozum) => { cozum({ size: 1, arrayBuffer: async () => new ArrayBuffer(1) } as Blob); });
    expect((await fotografHazirla(new File(['x'], 'ORN.HEIC', { type: 'image/heic' }))).ad).toBe('ORN.jpg');
    expect(oku).toHaveBeenCalledWith(expect.anything(), { imageOrientation: 'from-image' });
    expect(ciz).toHaveBeenCalledWith(expect.anything(), 0, 0, 4000, 1000);
    // JPEG saydamlık taşımaz: beyaz zemin resimden önce boyanmazsa saydam yerler siyah çıkar.
    expect(sira).toEqual([['white', 0, 0, 4000, 1000], 'resim']);
    expect(cikti.mock.calls[0]?.[1]).toBe('image/jpeg');
  });
});
