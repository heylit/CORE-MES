import { useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { useKalanBoy } from './kalan-boy.ts';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function Liste() {
  const kok = useRef<HTMLElement>(null);
  useKalanBoy(kok, true);
  return <section ref={kok} aria-label="Liste" />;
}

it('üstteki bant kalkınca ya da gelince liste yeniden çizilmeden pencerenin kalanını doldurur; en az boyun altına inmez', async () => {
  let ust = 300;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top: ust }) as DOMRect);
  vi.stubGlobal('innerHeight', 800);
  render(<div><p>Bant</p><div><Liste /></div></div>);
  const boy = () => screen.getByRole('region', { name: 'Liste' }).style.getPropertyValue('--ps-kalan');
  expect(boy()).toBe('488px');
  const bant = screen.getByText('Bant'), kap = bant.parentElement!;
  ust = 250;
  bant.remove();
  await waitFor(() => { expect(boy()).toBe('538px'); });
  ust = 700;
  kap.prepend(bant);
  await waitFor(() => { expect(boy()).toBe('320px'); });
  // Sayfa listenin başını geçince boy pencereyi aşmaz.
  ust = -400;
  bant.remove();
  await waitFor(() => { expect(boy()).toBe('788px'); });
  vi.unstubAllGlobals();
});
