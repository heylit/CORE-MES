import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ExcelYapistirPenceresi, useHucreDuzeni } from './DuzenlenirTablo.tsx';
import { Tablo, type Sutun } from './Tablo.tsx';
import type { DuzenSutunu } from './duzenlenir-tablo.ts';

afterEach(() => { cleanup(); });

type Satir = { k: string; no: string; nominal: string; sinif: string; not: string };
const SUTUNLAR: DuzenSutunu[] = [
  { anahtar: 'no', baslik: 'No', kilitli: true },
  { anahtar: 'nominal', baslik: 'Nominal', tur: 'sayi' },
  { anahtar: 'sinif', baslik: 'Sınıf', tur: 'secim', secenekler: [{ deger: 'CC', baslik: 'CC Kritik' }, { deger: 'SC', baslik: 'SC Önemli' }] },
  { anahtar: 'not', baslik: 'Not', tur: 'uzun' },
];
const ILK: Satir[] = [
  { k: 'a', no: '1', nominal: '10', sinif: '', not: '' },
  { k: 'b', no: '2', nominal: '20', sinif: 'SC', not: 'ORN- not' },
  { k: 'c', no: '3', nominal: '30', sinif: '', not: '' },
];
const oku = (t: Satir, s: string) => t[s as keyof Satir];

// 'b' satırında Sınıf kapalı (ör. talaşlı olmayan operasyonda tezgâh gibi).
function Deneme({ yazabilir = true, izle }: { yazabilir?: boolean; izle: (l: Satir[]) => void }) {
  const [liste, listeYaz] = useState(ILK);
  const duzen = useHucreDuzeni<Satir>({
    satirlar: liste, sutunlar: SUTUNLAR, satirAnahtari: (t) => t.k, oku, yazabilir, etiket: (t) => `Balon ${t.no}`,
    kapali: (t, s) => t.k === 'b' && s === 'sinif',
    yaz: (k, s, d) => { listeYaz((l) => { const y = l.map((t) => (t.k === k ? { ...t, [s]: d } : t)); izle(y); return y; }); },
  });
  const SUT: Sutun<Satir>[] = SUTUNLAR.map((s) => ({ anahtar: s.anahtar, baslik: s.baslik, hucre: (t) => duzen.hucre(t, s, { degisti: t.k === 'b' && s.anahtar === 'nominal', hata: t.nominal === 'x' && s.anahtar === 'nominal' ? 'Sayı olmalı.' : undefined }) }));
  return <Tablo etiket="Deneme" kip="kaydir" sutunlar={SUT} satirlar={liste} satirAnahtari={(t) => t.k} />;
}

const girdi = (ad: string) => screen.getByRole('textbox', { name: ad }) as HTMLTextAreaElement;
const ac = (ad: RegExp) => { fireEvent.click(screen.getByRole('button', { name: ad })); };

describe('useHucreDuzeni (4207 dilim 1)', () => {
  it('hücreye basınca yerinde yazılır, imleç sonda; Enter yazar ve alt satırın aynı hücresini açar', () => {
    const izle = vi.fn();
    render(<Deneme izle={izle} />);
    ac(/^Balon 1 Nominal: 10$/);
    const g = girdi('Balon 1 Nominal');
    expect(document.activeElement).toBe(g);
    expect([g.selectionStart, g.selectionEnd]).toEqual([2, 2]);
    fireEvent.change(g, { target: { value: '12,5' } });
    fireEvent.keyDown(g, { key: 'Enter' });
    expect(izle).toHaveBeenLastCalledWith([{ ...ILK[0], nominal: '12,5' }, ILK[1], ILK[2]]);
    expect(girdi('Balon 2 Nominal').value).toBe('20');
  });

  it('Shift+Enter yukarı, Shift+Tab sola gider; uzun metinde Shift+Enter satır başıdır, hücreden çıkmaz', () => {
    render(<Deneme izle={vi.fn()} />);
    ac(/^Balon 2 Nominal/);
    fireEvent.keyDown(girdi('Balon 2 Nominal'), { key: 'Enter', shiftKey: true });
    expect(girdi('Balon 1 Nominal')).toBeTruthy();
    fireEvent.keyDown(girdi('Balon 1 Nominal'), { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('button', { name: /^Balon 1 Nominal/ })).toBeTruthy();
    ac(/^Balon 1 Not/);
    fireEvent.keyDown(girdi('Balon 1 Not'), { key: 'Enter', shiftKey: true });
    expect(girdi('Balon 1 Not')).toBeTruthy();
    fireEvent.keyDown(girdi('Balon 1 Not'), { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('combobox', { name: 'Balon 1 Sınıf' })).toBeTruthy();
  });

  it('alandan çıkınca yazar ve kapanır; değer değişmediyse yazmaz', () => {
    const izle = vi.fn();
    render(<Deneme izle={izle} />);
    ac(/^Balon 1 Nominal/);
    fireEvent.blur(girdi('Balon 1 Nominal'));
    expect(izle).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();
    ac(/^Balon 1 Nominal/);
    fireEvent.change(girdi('Balon 1 Nominal'), { target: { value: '11' } });
    fireEvent.blur(girdi('Balon 1 Nominal'));
    expect(izle).toHaveBeenLastCalledWith([{ ...ILK[0], nominal: '11' }, ILK[1], ILK[2]]);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('Esc vazgeçer, yazmaz, odak hücreye döner; tablonun sonunda Enter de odağı hücreye verir', () => {
    const izle = vi.fn();
    render(<Deneme izle={izle} />);
    ac(/^Balon 1 Nominal/);
    fireEvent.change(girdi('Balon 1 Nominal'), { target: { value: '99' } });
    fireEvent.keyDown(girdi('Balon 1 Nominal'), { key: 'Escape' });
    expect(izle).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Balon 1 Nominal: 10' }));
    ac(/^Balon 3 Nominal/);
    fireEvent.keyDown(girdi('Balon 3 Nominal'), { key: 'Enter' });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Balon 3 Nominal: 30' }));
  });

  it('geç gelen blur yeni açılan hücreyi kapatmaz', () => {
    render(<Deneme izle={vi.fn()} />);
    ac(/^Balon 1 Nominal/);
    const g = girdi('Balon 1 Nominal');
    // Tarayıcı kaldırılan girdinin blur'unu yeni hücre açıldıktan sonra verebilir; jsdom vermez, işleyici elle çağrılır.
    const props = Object.entries(g).find(([k]) => k.startsWith('__reactProps'))?.[1] as { onBlur: () => void };
    fireEvent.keyDown(g, { key: 'Enter' });
    act(() => { props.onBlur(); });
    expect(girdi('Balon 2 Nominal')).toBeTruthy();
  });

  it('seçimli hücre: başlık görünür, yazılan başlık koda çevrilir; Tab kilitli No sütununu atlayıp alt satıra iner', () => {
    const izle = vi.fn();
    render(<Deneme izle={izle} />);
    expect(screen.getByText('SC Önemli')).toBeTruthy();
    ac(/^Balon 1 Sınıf: boş$/);
    const g = screen.getByRole('combobox', { name: 'Balon 1 Sınıf' });
    fireEvent.change(g, { target: { value: 'cc kritik' } });
    fireEvent.keyDown(g, { key: 'Tab' });
    expect(izle).toHaveBeenLastCalledWith([{ ...ILK[0], sinif: 'CC' }, ILK[1], ILK[2]]);
    fireEvent.keyDown(girdi('Balon 1 Not'), { key: 'Tab' });
    expect(girdi('Balon 2 Nominal')).toBeTruthy();
  });

  it('kapalı hücre açılmaz: düğme değildir, Tab ve Enter onu atlar', () => {
    render(<Deneme izle={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /^Balon 2 Sınıf/ })).toBeNull();
    ac(/^Balon 2 Nominal/);
    fireEvent.keyDown(girdi('Balon 2 Nominal'), { key: 'Tab' });
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(girdi('Balon 2 Not')).toBeTruthy();
    fireEvent.keyDown(girdi('Balon 2 Not'), { key: 'Escape' });
    ac(/^Balon 1 Sınıf/);
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Balon 1 Sınıf' }), { key: 'Enter' });
    expect(screen.getByRole('combobox', { name: 'Balon 3 Sınıf' })).toBeTruthy();
  });

  it('kilitli hücre düğme değildir; yazamayan kullanıcıda hücre açılmaz; değişen ve hatalı hücre işaretli ve okunur', () => {
    const { unmount } = render(<Deneme izle={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /^Balon 1 No:/ })).toBeNull();
    const d = screen.getByRole('button', { name: 'Balon 2 Nominal: 20, değişti' });
    expect(d.hasAttribute('data-degisti')).toBe(true);
    unmount();
    render(<Deneme yazabilir={false} izle={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /^Balon \d+ Nominal/ })).toBeNull();
  });
});

describe('ExcelYapistirPenceresi', () => {
  const kur = (ilk: string) => {
    const ekle = vi.fn();
    let n = 0;
    render(
      <ExcelYapistirPenceresi<Satir> ilk={ilk} sutunlar={SUTUNLAR} satirAnahtari={(t) => t.k} oku={oku}
        donustur={(r) => { n += 1; return { k: `y${String(n)}`, no: '', nominal: r.nominal ?? '', sinif: r.sinif ?? '', not: r.not ?? '' }; }}
        hatalar={(y) => new Map(y.filter((t) => t.nominal === 'x').map((t) => [t.k, { nominal: 'Sayı olmalı.' }]))}
        kapat={vi.fn()} ekle={ekle} />,
    );
    return ekle;
  };

  it('başlıktan eşler; seçim listesi dışı ve ekranın hatası olan satır eklenmez; hücreler tek tek uyarı vermez', () => {
    const ekle = kur('Nominal\tSınıf\n10\tSC önemli\nx\tCC\n30\tKK\n');
    expect(screen.getByRole('status').textContent).toBe('3 satır, 2 sütun tanındı (başlıktan) · 2 satır hatalı, eklenmez');
    expect(screen.getByRole('columnheader', { name: 'Neden' })).toBeTruthy();
    expect(screen.getByText('Sınıf listede yok: KK').className).toBe('tc-dt-neden');
    expect(screen.getByText('Nominal: Sayı olmalı.').className).toBe('tc-dt-neden');
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /1 satırı ekle/ }));
    expect(ekle).toHaveBeenCalledWith([expect.objectContaining({ nominal: '10', sinif: 'SC' })]);
  });

  it('ilk satırda aynı sütun iki kez geçerse başlık sayılmadığı söylenir', () => {
    kur('Nominal\tnominal\n10\t20\n');
    expect(screen.getByText(/Nominal iki kez geçiyor; başlık sayılmadı/)).toBeTruthy();
  });
});
