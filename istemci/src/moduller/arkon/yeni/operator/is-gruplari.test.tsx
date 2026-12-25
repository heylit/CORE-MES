import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { grupBasligi, isGrubu, isleriGrupla, makineyeGoreMi } from './is-gruplari.ts';
import { bosIs } from './kurallar.ts';
import { IsKuyrugu } from './Parcalar.tsx';
import type { Is } from './tipler.ts';

afterEach(cleanup);

// 5172 D3: iş listesi makineye göre okunur; süzgeç yalnız görünümü daraltır. Değerler uydurmadır (ORN-).
const is = (no: string, state: Is['state'] = 'queued'): Is => ({ ...bosIs({ l: 'Deneme' }), empty: false, no, part: `ORN parça ${no}`, op: 'Op 10', state, target: 10, good: 0 });
const MAKINELER = [{ id: 'ORN-M1', ad: 'Örnek Torna' }, { id: 'ORN-M2' }];
const ISLER = [is('ORN-1'), is('ORN-2', 'running'), is('ORN-3'), is('ORN-4'), is('ORN-5', 'done'), is('ORN-6')];
const MC = ['ORN-M2', 'ORN-M2', 'ORN-M1', null, 'ORN-M1', 'ORN-M2'];
const ozet = (suzgec: string | null, isler = ISLER, mc: readonly (string | null)[] = MC) => {
  const g = isleriGrupla(isler, (i) => mc[i]!, { makineler: MAKINELER, suzgec });
  return { gizli: g.gizli, gruplar: g.gruplar.map((x) => [grupBasligi(x.anahtar, MAKINELER), x.siralar.map((i) => isler[i]!.no)]) };
};

describe('makineye göre iş listesi', () => {
  it('çalışan üstte, sonra istasyonun makine sırası, sonra makinesi belli olmayan, en altta biten; grup içinde plan sırası', () => {
    expect(ozet(null)).toEqual({ gizli: 0, gruplar: [
      ['Çalışan işler', ['ORN-2']], ['ORN-M1 · Örnek Torna', ['ORN-3']], ['ORN-M2', ['ORN-1', 'ORN-6']], ['Makinesi belli değil', ['ORN-4']], ['Biten işler', ['ORN-5']],
    ] });
  });
  it('süzgeç başka makinenin işini saklar ve sayar; makinesi belli olmayan iş görünür kalır, biten sayılmaz', () => {
    expect(ozet('ORN-M1')).toEqual({ gizli: 3, gruplar: [['ORN-M1 · Örnek Torna', ['ORN-3']], ['Makinesi belli değil', ['ORN-4']], ['Biten işler', ['ORN-5']]] });
    expect(ozet('ORN-M2').gizli).toBe(1);
  });
  it('istasyonda artık olmayan makinenin işi kendi başlığıyla görünür, kaybolmaz', () => {
    expect(ozet(null, [is('ORN-1')], ['ORN-ESKI']).gruplar).toEqual([['ORN-ESKI', ['ORN-1']]]);
  });
  it('her iş tam bir grupta çıkar; boş satır sayılmaz', () => {
    const l = [...ISLER, { ...is('ORN-BOS'), empty: true }];
    const g = isleriGrupla(l, (i) => MC[i] ?? null, { makineler: MAKINELER, suzgec: null });
    expect(g.gruplar.flatMap((x) => x.siralar).sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it('duran ve hazırlıktaki iş kendi makinesinin altındadır; yalnız çalışan üste çıkar', () => {
    expect((['queued', 'setup', 'stopped', 'paused'] as const).map((d) => isGrubu({ state: d }, 'ORN-M1'))).toEqual(Array(4).fill('makine:ORN-M1'));
    expect(isGrubu({ state: 'running' }, 'ORN-M1')).toBe('calisan');
  });
  it('tek makineli ya da makinesiz istasyonda gruplanmaz', () => {
    const g = { suzgec: null, suzgecYaz: vi.fn() };
    expect([[], [MAKINELER[0]!], MAKINELER].map((makineler) => makineyeGoreMi({ ...g, makineler }))).toEqual([false, false, true]);
    expect(makineyeGoreMi(undefined)).toBe(false);
  });
});

function Kuyruk({ sec, makineler = MAKINELER }: { sec: (i: number) => void; makineler?: typeof MAKINELER }) {
  const [suzgec, suzgecYaz] = useState<string | null>(null);
  return <IsKuyrugu isler={ISLER} aktif={1} sec={sec} siradaki={undefined} onde={null} kartlar={[]} kartla={null}
    yer={(i) => ({ istasyon: 'ORN-I', makine: MC[i]!, makineAd: null })} makineler={{ makineler, suzgec, suzgecYaz }} />;
}

describe('iş kuyruğunda makine başlıkları ve süzgeci', () => {
  it('süzünce saklanan iş sayısı yazar, dokununca hepsi döner; karta dokunmak doğru işi seçer', () => {
    const sec = vi.fn();
    render(<Kuyruk sec={sec} />);
    fireEvent.click(within(screen.getByRole('region', { name: 'ORN-M2' })).getByRole('button', { name: /ORN-6/ }));
    expect(sec).toHaveBeenLastCalledWith(5);
    expect(screen.queryByText(/iş daha var/)).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'Makine süzgeci' })).getByRole('button', { name: 'ORN-M1' }));
    expect(screen.queryByText('ORN-6')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Başka makinelerde 3 iş daha var/ }));
    expect(screen.getByText('ORN-6')).toBeTruthy();
  });
  it('tek makineli istasyonda başlık ve süzgeç yok', () => {
    render(<Kuyruk sec={vi.fn()} makineler={[MAKINELER[0]!]} />);
    expect(screen.queryByRole('group', { name: 'Makine süzgeci' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Çalışan işler' })).toBeNull();
    expect(screen.getByText('ORN-6')).toBeTruthy();
  });
});
