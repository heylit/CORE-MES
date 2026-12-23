import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AsimOnayi, type AsimSatiri } from './AsimOnayi.tsx';

afterEach(cleanup);

const SATIR: AsimSatiri = { anahtar: '1', ad: 'ORN-S-1 kalem 1', alt: 'Teslim 2/3', siparis: '1200.0000', onceki: 1200, simdiki: '2.5', fazla: '2.5000', birim: 'kg' };
const sayilar = (kutu: HTMLElement): string[] =>
  [...kutu.querySelectorAll('dl > div')].map((x) => `${x.querySelector('dt')!.textContent}: ${x.querySelector('dd')!.textContent}`);

describe('AsimOnayi', () => {
  it('her satırın sipariş, önceki, şimdiki ve fazla adedini Türkçe biçimle yazar; birimsiz satır adettir', () => {
    render(<AsimOnayi acik baslik="Fazla" onayMetni="Yine de sevk et" onayla={() => {}} vazgec={() => {}}
      satirlar={[SATIR, { ...SATIR, anahtar: '2', ad: 'ORN-S-2 kalem 1', birim: null, siparis: 10, onceki: 0, simdiki: 13, fazla: 3 }]} />);
    const [bir, iki] = screen.getAllByRole('listitem');
    expect(within(bir!).getByText('Teslim 2/3')).toBeTruthy();
    expect(sayilar(bir!)).toEqual(['Sipariş: 1.200', 'Daha önce: 1.200', 'Şimdi: 2,5', 'Fazla: 2,5 kg']);
    expect(sayilar(iki!)).toEqual(['Sipariş: 10', 'Daha önce: 0', 'Şimdi: 13', 'Fazla: 3 adet']);
  });

  it('fazlası olmayan satırda Fazla yazılmaz, nedeni notta durur; sütun ve düğme adları değişir', () => {
    render(<AsimOnayi acik baslik="Aynı kalem" onayMetni="Yine de kaydet" vazgecMetni="Düzelt" sutunlar={{ onceki: 'Daha önce alınan', simdiki: 'Bu belgede' }}
      onayla={() => {}} vazgec={() => {}} satirlar={[{ ...SATIR, fazla: null, not: 'Aynı kalem iki satırda.' }]} />);
    const satir = screen.getByRole('listitem');
    expect(sayilar(satir)).toEqual(['Sipariş: 1.200', 'Daha önce alınan: 1.200', 'Bu belgede: 2,5']);
    expect(within(satir).getByText('Aynı kalem iki satırda.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Düzelt' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Vazgeç' })).toBeNull();
  });

  it('odak vazgeçmededir; onay ve vazgeçme ayrı çağrılır, gönderilirken ikisi de kapalıdır', () => {
    const onayla = vi.fn(), vazgec = vi.fn();
    const ciz = (yukleniyor: boolean) => <AsimOnayi acik baslik="Fazla" onayMetni="Yine de sevk et" yukleniyor={yukleniyor} onayla={onayla} vazgec={vazgec} satirlar={[SATIR]} />;
    const { rerender } = render(ciz(false));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yine de sevk et' }));
    expect([onayla.mock.calls.length, vazgec.mock.calls.length]).toEqual([1, 0]);
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect([onayla.mock.calls.length, vazgec.mock.calls.length]).toEqual([1, 1]);
    rerender(ciz(true));
    expect((screen.getByRole('button', { name: 'Vazgeç' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Yine de sevk et' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
