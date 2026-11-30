import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TerminalSartnamesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { SartnameKartlari, useSartnameler } from './Sartnameler.tsx';

// 3983: emre sabitlenen şartname terminalde salt okunur kart. Veriler uydurmadır (ORN-).
const veri = vi.hoisted(() => ({ yol: [] as string[], sartnameler: [] as unknown[] }));
vi.mock('../../../../ortak/veri/api.ts', async (asil) => {
  const a = await asil<Record<string, unknown>>();
  return { ...a, api: { ...(a['api'] as object), get: (yol: string) => { veri.yol.push(yol); return Promise.resolve({ isEmriId: 7, sartnameler: veri.sartnameler }); } } };
});

const sartname: TerminalSartnamesi = {
  sira: 1, kod: 'ORN-SP-12', ad: 'Yağ alma', surumNo: 3, terminalNotu: 'Banyo sıcaklığını vardiya başında ölç.', istenenBelgeler: ['Sıcaklık kaydı'],
  degerler: [{ ad: 'Banyo sıcaklığı', deger: '55–65', birim: '°C' }, { ad: 'Yöntem', deger: null, birim: null }],
  sabitleyen: 'ORN Planlama', sabitlenme: '2026-11-28T11:02:00.000Z',
};

function Deneme({ emir, isEmri }: { emir: number | null; isEmri: number | null }) {
  return <SartnameKartlari liste={useSartnameler(emir, isEmri)} />;
}

describe('terminal şartname kartı (3983)', () => {
  it('sabit sürüm, değerler, terminal notu ve istenen belgeler görünür; boş değer tire', async () => {
    veri.sartnameler = [sartname];
    render(<Deneme emir={5} isEmri={7} />);
    const kart = await screen.findByRole('region', { name: 'Şartname ORN-SP-12' });
    expect(veri.yol).toContain('/uretim-emirleri/5/is-emirleri/7/sartnameler');
    expect(kart.textContent).toContain('Sürüm 3 · sabit');
    expect(kart.textContent).toContain('55–65 °C');
    expect(kart.textContent).toContain('—');
    expect(screen.getByRole('note').textContent).toContain('Banyo sıcaklığını');
    expect(kart.textContent).toContain('Sıcaklık kaydı');
  });
  it('şartnamesiz işte ve CORE emri yokken kart çizilmez', async () => {
    veri.sartnameler = []; veri.yol = [];
    const { container, rerender } = render(<Deneme emir={5} isEmri={8} />);
    await waitFor(() => expect(veri.yol).toHaveLength(1));
    expect(container.innerHTML).toBe('');
    rerender(<Deneme emir={null} isEmri={null} />);
    expect(container.innerHTML).toBe('');
    expect(veri.yol).toHaveLength(1);
  });
});
