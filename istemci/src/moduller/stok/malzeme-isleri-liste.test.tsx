import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { BURADA, iseGore } from './malzeme-isleri.ts';
import { MalzemeIsleri, type MalzemeKartiCizimi } from './MalzemeIsleri.tsx';
import { acEkran } from './test-ortak.tsx';

afterEach(cleanup);

const kart = (n: number, isId: number): MalzemeKartiCizimi => ({
  anahtar: `k${n}`, isId, isAd: `ORN Parça ${isId}`, isNo: `ORN-${isId}`, yer: 'Depo', ad: `Malzeme ${n}`, miktar: '1 adet', durum: BURADA, ton: 'tamam', eylem: null, isi: null, ciz: () => <li>Kart {n}</li>,
});
const ciz = (kartlar: MalzemeKartiCizimi[]) => acEkran(
  <MalzemeIsleri ad="Bana gelenler" satir="is" kartlar={kartlar} bos="Yok" kur={(k) => [{ anahtar: 'b', baslik: 'İşler', gruplar: iseGore(k) }]} />,
);

describe('4843 iş iş liste: kısaltılan satıra ulaşılır', () => {
  it('altıdan çok iş: kalanın sayısı düğmede yazar, basınca hepsi gelir', () => {
    ciz([1, 2, 3, 4, 5, 6, 7, 8].map((n) => kart(n, n)));
    expect(screen.queryByText('ORN Parça 7')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '2 tane daha' }));
    expect(screen.getByText('ORN Parça 8')).toBeTruthy();
  });
  it('işin altıdan çok malzemesi: kalanın sayısı düğmede yazar, basınca hepsi gelir', () => {
    ciz([1, 2, 3, 4, 5, 6, 7, 8].map((n) => kart(n, 1)));
    expect(screen.getByText('Kart 6')).toBeTruthy();
    expect(screen.queryByText('Kart 7')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '2 malzeme daha' }));
    expect(screen.getByText('Kart 8')).toBeTruthy();
  });
});
