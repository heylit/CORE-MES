import { expect, test } from 'vitest';
import type { IkIzinOnayi } from '#paylasilan/sozlesme/ik.ts';
import { izinOnayi } from '../test-ortak.tsx';
import { basamakMetni } from './IzinOnayi.tsx';

const basamak = (ek: Partial<IkIzinOnayi['basamaklar'][number]>): IkIzinOnayi['basamaklar'][number] =>
  ({ no: 2, durum: 'onay', kisi: 'Ayşe Örnek', adina: null, zaman: '2026-12-24T09:00:00Z', ...ek });

test('madde 3, 13, 16: ret ile onay ayrı yazılır, vekil kimin adına onayladığını söyler, sıradaki basamak kimde beklediğini gösterir', () => {
  const o = izinOnayi({ sirada: 2, onaycilar: ['Mehmet Deneme', 'Can Sınama'] });
  expect(basamakMetni(basamak({}), o)).toBe('Ayşe Örnek, 24.12.2026');
  expect(basamakMetni(basamak({ durum: 'ret' }), o)).toBe('Reddetti: Ayşe Örnek, 24.12.2026');
  expect(basamakMetni(basamak({ adina: 'Can Sınama' }), o)).toBe('Ayşe Örnek, Can Sınama adına vekâleten, 24.12.2026');
  expect(basamakMetni(basamak({ durum: 'sirada', kisi: null, zaman: null }), o)).toBe('Bekliyor: Mehmet Deneme ya da Can Sınama');
  expect(basamakMetni(basamak({ durum: 'sirada', kisi: null, zaman: null }), izinOnayi({ onaycilar: [] }))).toBe('Bekliyor: tanımlı onaycı yok');
});
