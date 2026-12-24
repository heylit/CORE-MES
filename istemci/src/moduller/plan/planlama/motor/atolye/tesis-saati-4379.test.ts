import { describe, expect, it } from 'vitest';
import type { OkunanPlan } from '../kurallar.ts';
import { sabitReferans } from '../ust/nabiz.ts';
import { zamanYaz as sevkZamani } from '../../sevkiyat/SevkListesi.tsx';
import { izZamani } from '../../ic/gecmis/kurallar.ts';
import { gunSaat } from './canli-onizleme.ts';
import { gunAnahtari, zamanYaz } from './kurallar.ts';

// 4379: ekrandaki gün ve saat tarayıcının değil atölyenin (Europe/Istanbul, UTC+3) saatidir. An gece yarısını tesiste geçmiş, UTC'de
// geçmemiş seçilir: tarayıcı UTC ya da başka dilimdeyse eski hesap bir gün geri ve üç saat geride yazardı.
const AN = Date.parse('2026-12-10T22:30:00Z');

describe('istemcide tesis saati (4379)', () => {
  it('canlıya alma önizlemesinin saati tesis günü, gün adı ve saatiyle', () => {
    expect(gunSaat('2026-12-10T22:30:00Z')).toBe('11.12 Cum 01:30');
    expect(gunSaat(null)).toBe('—');
    expect(gunSaat('bozuk')).toBe('—');
  });
  it('atölye iz satırının gün anahtarı tesis günü', () => {
    expect(gunAnahtari(AN)).toBe('2026-12-11');
    expect(gunAnahtari(Date.parse('2026-12-10T20:59:00Z'))).toBe('2026-12-10');
  });
  it('canlıya alma geçmişi ve karar geçmişi tesis saatiyle (PL-12)', () => {
    expect(zamanYaz('2026-12-10T22:30:00Z')).toBe('11.12 01:30');
    expect(sevkZamani(AN)).toMatch(/^11.12 01:30$/);
    expect(izZamani(AN)).toMatch(/^11.12.2026 01:30$/);
  });
  it('nabız referansının adı tesis saatiyle', () => {
    expect(sabitReferans({ ops: {}, J: {} } as unknown as OkunanPlan, {}, new Date(AN)).ad).toBe('11.12 01:30');
  });
});
