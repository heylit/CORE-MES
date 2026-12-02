import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { EylemCubugu } from './EylemCubugu.tsx';

// 4160: darda Bitir alttaki sabit çubuktadır ve basılı tutulur; dokunuş bitirmez, 1,2 sn basılı tutuş bitirir.
afterEach(() => { cleanup(); vi.useRealTimers(); });

function ciz(durum: string, pasif = false) {
  const eylemler: string[] = [], erkenler: string[] = [];
  render(<EylemCubugu durum={durum} pasif={pasif} eylem={(d) => eylemler.push(d.eylem)} erken={(e) => erkenler.push(e)} tuslar={[]} />);
  return { eylemler, erkenler, cubuk: screen.getByRole('group', { name: 'İş eylemleri' }) };
}

describe('alt eylem çubuğunda Bitir (4160)', () => {
  it('çalışırken çubukta Durdur, Duraklat ve basılı tutulan Bitir var', () => {
    const { cubuk } = ciz('running');
    expect(within(cubuk).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Durdur', 'Duraklat', 'Bitir, basılı tutun']);
  });
  it('Bitir dokunuşla bitirmez; erken bırakınca uyarır, 1,2 sn basılı tutunca bitirir', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'performance'] });
    const { cubuk, eylemler, erkenler } = ciz('running');
    const bitir = within(cubuk).getByRole('button', { name: /Bitir/ });
    fireEvent.click(bitir, { detail: 1 });
    expect(eylemler).toEqual([]);
    fireEvent.pointerDown(bitir, { pointerId: 1 });
    act(() => { vi.advanceTimersByTime(400); });
    fireEvent.pointerUp(bitir, { pointerId: 1 });
    expect(erkenler).toEqual(['Bitir']);
    expect(eylemler).toEqual([]);
    fireEvent.pointerDown(bitir, { pointerId: 1 });
    act(() => { vi.advanceTimersByTime(1300); });
    expect(eylemler).toEqual(['finish']);
  });
  it('işi başlamamışken Bitir çubukta pasif durur', () => {
    const { cubuk } = ciz('queued');
    expect(within(cubuk).getByRole('button', { name: /Bitir/ })).toHaveProperty('disabled', true);
  });
  it('çubuk pasifken (boş istasyon, üretim SmartES\'ten) çalışan işte de Bitir pasif; basılı tutuş bitirmez', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'performance'] });
    const { cubuk, eylemler } = ciz('running', true);
    const bitir = within(cubuk).getByRole('button', { name: /Bitir/ });
    expect(bitir).toHaveProperty('disabled', true);
    fireEvent.pointerDown(bitir, { pointerId: 1 });
    act(() => { vi.advanceTimersByTime(1300); });
    expect(eylemler).toEqual([]);
  });
});
