import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { EmirKisaSaglayici, emirKisaltici } from '../ortak/emir-no.ts';
import { KisaNo } from './KisaNo.tsx';

afterEach(cleanup);
const NOLAR = ['MM-ORN-00002-26-10-031', 'MM-ORN-00007-26-10-031', 'MM-ORN-00002-26-10-032'];
const parcalar = (no: string, tam = false): [string | null, string][] => {
  const { container } = render(<EmirKisaSaglayici value={emirKisaltici(NOLAR)}><KisaNo no={no} tam={tam} /></EmirKisaSaglayici>);
  const l = [...container.querySelectorAll<HTMLElement>('.tc-kno > span')].map((s): [string | null, string] => [s.dataset['kno'] ?? null, s.textContent ?? '']);
  cleanup();
  return l;
};

describe('KisaNo (4233 D1)', () => {
  it('çakışan kısaltmada ayırt eden ilk parça ve son parça tutulur, ara parçalar daralır', () => {
    expect(parcalar('MM-ORN-00002-26-10-031')).toEqual([['bas', '…'], ['tut', '00002-'], ['orta', '26-10-'], ['tut', '031']]);
    expect(parcalar('MM-ORN-00007-26-10-031')).toEqual([['bas', '…'], ['tut', '00007-'], ['orta', '26-10-'], ['tut', '031']]);
  });
  it('çakışmayan no iki parçalı kısaltmadır; tam kipte ön ek daralan baştadır', () => {
    expect(parcalar('MM-ORN-00002-26-10-032')).toEqual([['bas', '…'], ['orta', '10-'], ['tut', '032']]);
    expect(parcalar('MM-ORN-00002-26-10-032', true)).toEqual([['bas', 'MM-ORN-00002-26-'], ['orta', '10-'], ['tut', '032']]);
    expect(parcalar('ORN-9')).toEqual([['orta', 'ORN-'], ['tut', '9']]);
  });
});
