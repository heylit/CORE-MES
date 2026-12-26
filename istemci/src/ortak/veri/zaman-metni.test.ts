import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOS_ZAMAN, kisaAnMetni, saatMetni, tarihMetni, tarihSaatMetni, zamanMetni } from './zaman-metni.ts';

// 2026-10-19T21:30Z tesiste (UTC+3) ertesi gün 00:30'dur: tarayıcının saat dilimi sonuca karışmaz.
const GECE = '2026-10-19T21:30:00Z';

afterEach(() => { vi.useRealTimers(); });

describe('ortak zaman metni (tesis saati)', () => {
  it('an tesis saatiyle yazılır: gün.ay saat:dakika, saat:dakika, tam tarih ve saat', () => {
    expect(zamanMetni('2026-10-19T11:05:09Z')).toBe('19.10 14:05');
    expect(saatMetni('2026-10-19T11:05:09Z')).toBe('14:05');
    expect(tarihSaatMetni('2026-10-19T11:05:09Z')).toBe('19.10.2026 14:05');
    expect(tarihSaatMetni(GECE)).toBe('20.10.2026 00:30');
    expect(zamanMetni(GECE)).toBe('20.10 00:30');
  });

  it('kısa kayıtta bu yılın anı yılsız, başka yılınki yılıyla yazılır; yıl tesis saatine göredir', () => {
    // 2026-12-31T21:30Z tesiste 1 Ocak 2027'dir.
    vi.useFakeTimers({ now: Date.parse('2026-12-31T21:30:00Z') });
    expect(kisaAnMetni('2026-12-31T21:10:00Z')).toBe('01.01 00:10');
    expect(kisaAnMetni('2026-12-31T20:50:00Z')).toBe('31.12.2026 23:50');
    vi.setSystemTime(Date.parse('2026-12-31T20:55:00Z'));
    expect(kisaAnMetni('2026-12-31T20:50:00Z')).toBe('31.12 23:50');
  });

  it('tarih (date) saat dilimine çevrilmeden gün.ay.yıl yazılır', () => {
    expect(tarihMetni('2026-03-01')).toBe('01.03.2026');
  });

  it('boş değer tire, okunamayan değer olduğu gibi yazılır; sıfır uydurulmaz', () => {
    for (const f of [zamanMetni, kisaAnMetni, saatMetni, tarihSaatMetni, tarihMetni]) {
      expect(f(null)).toBe(BOS_ZAMAN);
      expect(f('bilinmiyor')).toBe('bilinmiyor');
    }
    expect(BOS_ZAMAN).toBe('—');
  });
});
