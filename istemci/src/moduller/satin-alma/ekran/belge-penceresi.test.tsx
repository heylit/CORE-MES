import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '../../../ortak/arayuz/index.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';
import * as docs from '../merkez/docs.ts';

// 4418 D5/D6 ortak belge penceresi: html yokken kapalı; Yazdır tarayıcının yazdırma yoluna belgenin kendisini verir.
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('BelgePenceresi', () => {
  it('html null iken pencere açılmaz', () => {
    render(<BelgePenceresi baslik="ORN belge" html={null} kapat={() => undefined} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Yazdır / PDF belgeyi printDoc ile basar; E-posta yalnız verilince görünür', () => {
    const bas = vi.spyOn(docs, 'printDoc').mockImplementation(() => undefined);
    const html = '<div class="doc doc-istek doc-ekf"><b>ORN kâğıt</b></div>';
    const { rerender } = render(<BelgePenceresi baslik="ORN belge" html={html} kapat={() => undefined} />);
    expect(screen.getByText('ORN kâğıt')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /E-posta/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Yazdır \/ PDF/ }));
    expect(bas).toHaveBeenCalledWith(html);
    const eposta = vi.fn();
    rerender(<BelgePenceresi baslik="ORN belge" html={html} kapat={() => undefined} eposta={eposta} />);
    fireEvent.click(screen.getByRole('button', { name: /E-posta/ }));
    expect(eposta).toHaveBeenCalledOnce();
  });

  it('Kapat kapat() çağırır', () => {
    const kapat = vi.fn();
    render(<BelgePenceresi baslik="ORN belge" html="<p>ORN</p>" kapat={kapat} />);
    const dugmeler = screen.getAllByRole('button', { name: 'Kapat' });
    fireEvent.click(dugmeler[dugmeler.length - 1]!);
    expect(kapat).toHaveBeenCalled();
  });
});
