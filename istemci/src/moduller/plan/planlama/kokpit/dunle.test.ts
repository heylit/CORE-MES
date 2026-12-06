import { describe, expect, it } from 'vitest';
import { dunBuSaat, enGec, girdiAni, yerelGirdi } from './dunle.ts';

// 4236 K4: seçim kutusu ile sunucu anı arasındaki çeviri tesis saatiyledir (Europe/Istanbul, UTC+3); an sabit verilir.
describe('dünle karşılaştır yardımcıları', () => {
  const an = Date.parse('2026-12-07T08:20:42Z'); // tesiste 07.12 11:20

  it('girdi tesis saatiyle yazılır ve geri okunur', () => {
    expect(yerelGirdi(an)).toBe('2026-12-07T11:20');
    expect(girdiAni('2026-12-07T11:20')).toBe(Date.parse('2026-12-07T08:20:00Z'));
  });

  it('geçersiz girdi null', () => {
    expect(girdiAni('')).toBeNull();
    expect(girdiAni('2026-12-07')).toBeNull();
    expect(girdiAni('2026-02-30T10:00')).toBeNull();
    expect(girdiAni('2026-12-07T24:00')).toBeNull();
  });

  it('varsayılan an dün bu saat, dakika başı; en geç an şimdi', () => {
    expect(yerelGirdi(dunBuSaat(an))).toBe('2026-12-06T11:20');
    expect(dunBuSaat(an) % 60_000).toBe(0);
    expect(enGec(an)).toBe(Date.parse('2026-12-07T08:20:00Z'));
  });
});
