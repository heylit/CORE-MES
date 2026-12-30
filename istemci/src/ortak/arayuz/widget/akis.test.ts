import { describe, expect, it } from 'vitest';
import type { AkisCubugu } from '../../rota/mini-pano.ts';
import { cubukYazisi, rayHarfi } from './akis.tsx';

describe('çubuk yazısı (5699 D2)', () => {
  const cubuk = (yazi: string, no?: true): AkisCubugu => ({ tur: 'sirada', bas: 0, son: 1, yazi, oran: null, ...(no && { no }) });
  it('sığmayan numaranın yalnız son parçası bütün yazılır, o da sığmazsa hiçbiri', () => {
    const no = cubuk('ORN-UE-2026-0005', true);
    expect([16, 15, 5, 4].map((n) => cubukYazisi(no, n))).toEqual(['ORN-UE-2026-0005', '…0005', '…0005', null]);
  });
  it('sığmayan sözcük kesilmez, yazılmaz', () => { expect([5, 4].map((n) => cubukYazisi(cubuk('Durdu'), n))).toEqual(['Durdu', null]); });
  it('büyük yazıda ve dar pencerede daha az harf sığar, eksiye düşmez', () => {
    expect(rayHarfi(420, 16)).toBeGreaterThan(rayHarfi(420, 20.8));
    expect(rayHarfi(420, 16)).toBeGreaterThan(rayHarfi(260, 16));
    expect(rayHarfi(60, 20.8)).toBe(0);
  });
});
