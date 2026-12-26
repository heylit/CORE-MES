import { expect, it, vi } from 'vitest';
import { klavyeKapisiniKur, tuslariAl } from './klavye.ts';

it('tuşlar alınınca kapıdan sonra kaydolan dinleyiciye gitmez, Tab gider; bırakılınca yine gider', () => {
  klavyeKapisiniKur();
  const ekran = vi.fn(), oynatici = vi.fn();
  window.addEventListener('keydown', ekran, true);
  const bas = (key: string) => { window.dispatchEvent(new KeyboardEvent('keydown', { key })); };
  bas('a');
  expect(ekran).toHaveBeenCalledTimes(1);
  const birak = tuslariAl(oynatici);
  bas('R');
  expect(ekran).toHaveBeenCalledTimes(1);
  expect(oynatici).toHaveBeenCalledTimes(1);
  bas('Tab');
  expect(ekran).toHaveBeenCalledTimes(2);
  birak();
  bas('b');
  expect(ekran).toHaveBeenCalledTimes(3);
  expect(oynatici).toHaveBeenCalledTimes(1);
  window.removeEventListener('keydown', ekran, true);
});
