import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { AsamaSeridi } from './AsamaSeridi.tsx';

afterEach(cleanup);

const ASAMALAR = ['Talep', 'Değerlendirme', 'CCB', 'Müşteri onayı', 'ECO', 'Yayın', 'Kapanış'];

describe('AsamaSeridi', () => {
  it('her hucre adini ve bilgisini ipucunda tasir; dar hucrede kesilen metin okunur', () => {
    render(<AsamaSeridi etiket="Akış" asamalar={ASAMALAR} sira={2} bilgi={['ORN-ECR-0031']} />);
    const hucreler = screen.getAllByRole('listitem');
    expect(hucreler.map((h) => h.getAttribute('title'))).toEqual([
      'Talep: ORN-ECR-0031', 'Değerlendirme', 'CCB: Sırada', 'Müşteri onayı', 'ECO', 'Yayın', 'Kapanış',
    ]);
  });

  it('bilgisi bos hucrenin bilgi satiri isaretlenir (telefonda gizlenir); siradaki ve bilgili hucre isaretlenmez', () => {
    render(<AsamaSeridi etiket="Akış" asamalar={ASAMALAR} sira={2} bilgi={['ORN-ECR-0031']} atlanan={[3]} />);
    const bos = screen.getAllByRole('listitem').map((h) => h.querySelector('.tc-asama-bilgi')?.classList.contains('tc-asama-bilgi-bos'));
    expect(bos).toEqual([false, true, false, false, true, true, true]);
  });
});
