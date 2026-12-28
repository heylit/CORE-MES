import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EmirSecimi, ProjeSecimi } from './EmirProjeSecimi.tsx';
import type { EmirSecenegi, ProjeSecenegi } from './secim-arama.ts';

// 5441: talep formunda üretim emri emir no, malzeme ve projeyle; proje kod, ad, müşteri ve malzemeyle aranır.
const emir = (deger: string, no: string, parca: string, proje: string | null): EmirSecenegi => ({ deger, no, baslik: `${no} · ${parca}`, parca, proje, musteriTermini: null });
const EMIRLER = [
  emir('7', 'ORN-26-024/7', 'ORN-MIL-002 Örnek Kademeli Mil', 'ORN-PRJ-1 · ORN Savunma'),
  emir('22', 'ORN-26-022', 'ORN-BRK-005 Örnek L Braket', 'ORN-PRJ-2 · ORN Kalıp'),
  emir('24', 'ORN-26-024', 'ORN-MIL-002 Örnek Kademeli Mil', null),
];
const PROJELER: ProjeSecenegi[] = [
  { id: 1, kod: 'ORN-PRJ-1', ad: 'ORN Savunma', musteri: 'ORN Işık Makina', malzemeler: [
    { kod: 'ORN-A', ad: 'ORN kapak' }, { kod: 'ORN-B', ad: 'ORN gövde' }, { kod: 'ORN-MIL-002', ad: 'Örnek Kademeli Mil' }] },
  { id: 2, kod: 'ORN-PRJ-2', ad: 'ORN Kalıp', musteri: null, malzemeler: [{ kod: 'ORN-MIL-009', ad: 'Örnek Boru' }, { kod: 'ORN-C', ad: 'ORN Kademeli pim' }] },
];
const satirlar = () => screen.queryAllByRole('option').map((o) => o.textContent);
const emirAc = (deger = '') => {
  const sec = vi.fn();
  render(<EmirSecimi alan etiket="Üretim emri" bos="Üretim emrine bağlı değil" emirler={EMIRLER} deger={deger} sec={sec} />);
  fireEvent.click(screen.getByRole('button', { name: 'Üretim emri' }));
  return { sec, ara: screen.getByRole('combobox', { name: 'Üretim emri ara' }) };
};
const projeAc = (projeler = PROJELER) => {
  const sec = vi.fn();
  render(<ProjeSecimi etiket="Proje" bos="Projeye bağlı değil" projeler={projeler} deger="" sec={sec} />);
  fireEvent.click(screen.getByRole('button', { name: 'Proje' }));
  return { sec, ara: screen.getByRole('combobox', { name: 'Proje ara' }) as HTMLInputElement };
};
const yaz = (ara: HTMLElement, value: string) => { fireEvent.change(ara, { target: { value } }); return satirlar(); };
afterEach(() => { cleanup(); });

describe('5441 üretim emri araması', () => {
  it('emir numarası, parça kodu, parça adı ve projeyle bulur; satırda parça ve proje yazar', () => {
    const { ara } = emirAc();
    expect(yaz(ara, '022')).toEqual(['ORN-26-022ORN-BRK-005 Örnek L Braket · ORN-PRJ-2 · ORN Kalıp']);
    expect(yaz(ara, 'brk-005')).toHaveLength(1);
    expect(yaz(ara, 'kademeli')).toHaveLength(2);
    expect(yaz(ara, 'savunma')).toEqual(['ORN-26-024/7ORN-MIL-002 Örnek Kademeli Mil · ORN-PRJ-1 · ORN Savunma']);
  });

  it('sözcükler sırasız ve birlikte aranır; hepsi geçmeyen emir gelmez', () => {
    const { ara } = emirAc();
    expect(yaz(ara, 'mil 024')).toHaveLength(2);
    expect(yaz(ara, 'mil savunma')).toHaveLength(1);
    expect(yaz(ara, 'mil 022')).toEqual([]);
  });

  it('tam numara yazıp Enter o emri seçer, listede önce duran partisini değil', () => {
    const { sec, ara } = emirAc();
    yaz(ara, 'orn-26-024');
    fireEvent.keyDown(ara, { key: 'Enter' });
    expect(sec.mock.calls).toEqual([['24']]);
  });

  it('seçim kaldırılabilir; açık listede olmayan seçili emir numarasıyla durur', () => {
    const { sec } = emirAc('22');
    fireEvent.click(screen.getByRole('option', { name: 'Üretim emrine bağlı değil' }));
    expect(sec.mock.calls).toEqual([['']]);
    cleanup();
    render(<EmirSecimi etiket="Kalemin üretim emri" bos="Bağlı değil" emirler={EMIRLER} deger="90" listedeYok="ORN-26-090" sec={sec} />);
    expect(screen.getByRole('button', { name: 'Kalemin üretim emri' }).textContent).toBe('ORN-26-090');
  });

  it('çizilen ilk 150 satırın dışında kalan seçim listenin başındadır: açıp Enter seçimi boşaltmaz', () => {
    const cok = Array.from({ length: 220 }, (_, i) => emir(String(i + 1), `ORN-26-${String(i + 1).padStart(3, '0')}`, 'ORN-MIL-002', null));
    const sec = vi.fn();
    render(<EmirSecimi etiket="Üretim emri" bos="Bağlı değil" emirler={cok} deger="200" sec={sec} />);
    fireEvent.click(screen.getByRole('button', { name: 'Üretim emri' }));
    expect(satirlar().slice(0, 3)).toEqual(['Bağlı değil', 'ORN-26-200ORN-MIL-002', 'ORN-26-001ORN-MIL-002']);
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Üretim emri ara' }), { key: 'Enter' });
    cleanup();
    render(<ProjeSecimi etiket="Proje" bos="Bağlı değil" projeler={cok.map((e) => ({ id: Number(e.deger), kod: e.no, ad: 'ORN proje', malzemeler: [] }))} deger="200" sec={sec} />);
    fireEvent.click(screen.getByRole('button', { name: 'Proje' }));
    expect(satirlar()[1]).toBe('ORN-26-200 · ORN proje');
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Proje ara' }), { key: 'Enter' });
    expect(sec).not.toHaveBeenCalled();
  });
});

describe('5441 proje araması', () => {
  it('kod, ad ve müşteriyle bulur; müşteri satırda yazar', () => {
    const { ara } = projeAc();
    expect(yaz(ara, 'prj-2')).toHaveLength(1);
    expect(yaz(ara, 'kalıp')).toHaveLength(1);
    expect(yaz(ara, 'isik')).toEqual(['ORN-PRJ-1 · ORN SavunmaORN Işık Makina · ORN-A ORN kapak · ORN-B ORN gövde · +1 malzeme']);
  });

  it('malzemeyle bulur ve eşleşen malzemeyi satırda gösterir; sözcükler aynı malzemede aranır', () => {
    const { sec, ara } = projeAc();
    expect(yaz(ara, 'mil-002')).toEqual(['ORN-PRJ-1 · ORN SavunmaORN Işık Makina · ORN-MIL-002 Örnek Kademeli Mil · ORN-A ORN kapak · +1 malzeme']);
    expect(yaz(ara, 'mil kademeli')).toHaveLength(1);
    expect(yaz(ara, 'ışık mil-002')).toHaveLength(1);
    fireEvent.keyDown(ara, { key: 'Enter' });
    expect(sec.mock.calls).toEqual([['1']]);
  });

  it('müşteri gelmeyen kişiye müşteriyle aranır denmez; projesi kod, ad ve malzemeyle bulunur', () => {
    const { ara } = projeAc(PROJELER.map(({ musteri: _m, ...p }) => p));
    expect(ara.placeholder).toBe('Proje ya da malzeme');
    expect(yaz(ara, 'ışık')).toEqual([]);
    expect(yaz(ara, 'kapak')).toHaveLength(1);
    cleanup();
    expect(projeAc().ara.placeholder).toBe('Proje, müşteri ya da malzeme');
  });
});
