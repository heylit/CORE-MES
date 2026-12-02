import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OlcekSeridi } from './OlcekSeridi.tsx';

afterEach(cleanup);

describe('OlcekSeridi', () => {
  it('seçili ölçek basılı görünür, başka ölçeğe basınca seçer', () => {
    const sec = vi.fn();
    render(<OlcekSeridi olcek="H" sec={sec} />);
    expect(screen.getByRole('button', { name: 'Hafta' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Gün' }));
    expect(sec).toHaveBeenCalledWith('G');
  });
  it('ölçek yalnız seçimdir: saat eni verilmeden çalışır, seçime yalnız ölçek anahtarı gider (eni çağıran ekran belirler)', () => {
    const sec = vi.fn();
    render(<OlcekSeridi olcek="G" sec={sec} olcekler={['G', 'H', 'A']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ay' }));
    expect(sec.mock.calls).toEqual([['A']]);
    expect(screen.queryByRole('slider')).toBeNull();
  });
  it('olcekler verilince yalnız onlar; Bugün, sürgü ve Sığdır yalnız verilince', () => {
    const bugun = vi.fn();
    render(<OlcekSeridi olcek="G" sec={() => {}} olcekler={['G', 'H', 'A']} bugun={bugun} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Bugün', 'Gün', 'Hafta', 'Ay']);
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Seçileni sığdır' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Bugün/ }));
    expect(bugun).toHaveBeenCalledOnce();
  });
  it('sürgü saat enini yakınlaştırmaya çevirir, uzak ölçekte kapalıdır', () => {
    const yakinlas = vi.fn(), sigdir = vi.fn();
    const { rerender } = render(<OlcekSeridi olcek="G" sec={() => {}} saatEni={20} yakinlas={yakinlas} sigdir={sigdir} />);
    fireEvent.change(screen.getByRole('slider', { name: 'Yakınlaştırma' }), { target: { value: '100' } });
    expect(yakinlas).toHaveBeenCalledWith(88);
    fireEvent.click(screen.getByRole('button', { name: 'Seçileni sığdır' }));
    expect(sigdir).toHaveBeenCalledOnce();
    rerender(<OlcekSeridi olcek="A" sec={() => {}} saatEni={20} yakinlas={yakinlas} />);
    expect((screen.getByRole('slider') as HTMLInputElement).disabled).toBe(true);
  });
});
