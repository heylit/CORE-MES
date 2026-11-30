import { describe, expect, it, vi } from 'vitest';
import { hazirPdfGoruntusu, ICINDE_GIDEN_DOSYA_SINIRI } from './dosyalar.ts';

// 3893: belgenin içinde giden küçük PDF sunucuda dosya olarak yoktur; hazır görüntüsü sorulmaz (her açılışta 404 dönüyordu).
const depo = { sha256: async () => 'a'.repeat(64), status: () => ({ mode: 'server' }) } as unknown as Parameters<typeof hazirPdfGoruntusu>[0];

describe('3893 hazır PDF görüntüsü', () => {
  it('sınırın altındaki PDF için sunucuya gidilmez; sınırda ve üstünde sorulur', async () => {
    const oku = vi.fn(async () => new Uint8Array([1]));
    expect(await hazirPdfGoruntusu(depo, oku, new Uint8Array(ICINDE_GIDEN_DOSYA_SINIRI - 1), 1, 'r1')).toBeNull();
    expect(oku).not.toHaveBeenCalled();
    expect(await hazirPdfGoruntusu(depo, oku, new Uint8Array(ICINDE_GIDEN_DOSYA_SINIRI), 1, 'r1')).not.toBeNull();
    expect(oku).toHaveBeenCalledWith(`/arkon/dosyalar/${'a'.repeat(64)}/goruntu?sayfa=1&imza=r1`);
  });
});
