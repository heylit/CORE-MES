import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

const ac = async () => {
  sunucuKur(YONETICI, { durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, [
    adimOrnegi({ proc: 60, cycle: 60, setup: 60 }),
    adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [], stationId: null, fasonId: '7', setup: null, proc: null, cycle: null, terminGun: 3 }),
  ])]) });
  rrAc('/recete-rota/schema?urun=11');
  return screen.findByRole('region', { name: 'Süre şeridi' });
};

describe('4878 S1 süre şeridi', () => {
  it('açılışta tek satırdır: toplam, kritik yol ve fason günü; dokununca açılır ve tercih hatırlanır', async () => {
    let serit = await ac();
    const dugme = () => within(serit).getByRole('button', { name: 'Süre şeridi' });
    expect(dugme().getAttribute('aria-expanded')).toBe('false');
    expect(serit.textContent).toMatch(/toplam 2 sa · kritik yol 2 sa \+ fason 3 gün/);
    expect(serit.querySelector('.tc-rr1-ss-izler')).toBeNull();
    fireEvent.click(dugme());
    expect(serit.querySelectorAll('.tc-rr1-ss-cubuk')).toHaveLength(2);
    cleanup();
    serit = await ac();
    expect(dugme().getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(dugme());
    expect(serit.querySelector('.tc-rr1-ss-izler')).toBeNull();
  }, 30000);
});
