import { describe, expect, it } from 'vitest';
import { baslamaDurumu } from '../operator/HazirlikListesi.tsx';
import { calisiyorMu, geriCekilebilir, topluGeriCekilebilir } from './kurallar.ts';

describe('geri çekme ve başlama kuralları', () => {
  it('geri çekme: taslak dışı her paket tek tek; toplu yalnız yayında ve başlamamış', () => {
    expect(geriCekilebilir({ status: 'draft' })).toBe(false);
    expect(geriCekilebilir({ status: 'review' })).toBe(true);
    expect(topluGeriCekilebilir({ status: 'published' }, null)).toBe(true);
    expect(topluGeriCekilebilir({ status: 'published' }, { state: 'queued' })).toBe(true);
    for (const s of ['setup', 'running', 'paused', 'stopped', 'done'] as const) expect(topluGeriCekilebilir({ status: 'published' }, { state: s })).toBe(false);
    expect(topluGeriCekilebilir({ status: 'review' }, null)).toBe(false);
    expect(calisiyorMu({ state: 'paused' })).toBe(true);
    expect(calisiyorMu({ state: 'done' })).toBe(false);
  });

  it('başlama durumu matrisle aynı: durduran eksik durur, yalnız uyaran eksik uyarıyla başlar', () => {
    expect(baslamaDurumu([{ hal: 'eksik', uyarir: false }, { hal: 'eksik', uyarir: true }])).toBe('durur');
    expect(baslamaDurumu([{ hal: 'eksik', uyarir: true }, { hal: 'tamam', uyarir: false }])).toBe('uyari');
    expect(baslamaDurumu([{ hal: 'muaf', uyarir: false }, { hal: 'gerekmez', uyarir: false }])).toBe('hazir');
  });
});
