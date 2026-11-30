import { describe, expect, it } from 'vitest';
import { mobilMi } from './olcek.ts';

describe('mobilMi', () => {
  it.each([
    [1080, 720, false], [1280, 800, false], [1920, 1080, false], [899, 600, true], [1100, 1300, true], [1100, 1000, false], [1280, 400, false],
  ])('%i x %i -> %s', (W, H, beklenen) => {
    expect(mobilMi(W, H)).toBe(beklenen);
  });
});
