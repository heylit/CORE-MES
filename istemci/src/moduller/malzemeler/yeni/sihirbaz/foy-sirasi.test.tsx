import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { YAZAN, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('Özet adımında föy sırası (4281)', () => {
  test('kontrol edilecek teknik föy önce, ölçüden çizilen model sonra gelir', async () => {
    sunucuKur(YAZAN);
    yeniEkranAc('/malzemeler/yeni?kart=mornek1');
    await screen.findByRole('heading', { name: 'Özet ve kayıt' });
    const model = document.querySelector('.tc-om-foy')!;
    const foy = screen.getAllByText('Teknik kod')[0]!;
    expect(model).toBeTruthy();
    expect(foy.compareDocumentPosition(model) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
