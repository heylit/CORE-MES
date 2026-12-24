import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { kutuphaneRaflari } from '../cnc-kurulum/disari.ts';
import { ilkSuzgec, kutuphaneSatirlari } from './kutuphane.ts';
import { KutuphaneListesi } from './Kutuphane.tsx';
import { TakimAyrinti } from './TakimAyrinti.tsx';

const takim = (t: Partial<TakimSatiri> = {}): TakimSatiri => ({
  kartKimlik: 1, kod: 'SF-TKM-00001', ad: 'ORN Freze 10', kategori: 'Kütüphane', sinif: 'freze', capMm: null, kesiciSayisi: null, isoKodu: null, malzemeGruplari: [],
  yenidenBilenir: false, izleme: 'adet', rafKodu: null, konumlar: { raf: 6, tezgah: 2, kisi: null, bekler: null, bileme: null, ara: null }, toplam: 8, kritikSeviye: null, kullanilabilir: 6, saglam: 8, tasinabilir: [],
  kutuphaneKimligi: 'orn-pf-10', kartDurumu: 'aktif', gozler: [], omurYuzde: null, ...t,
});
const raflar = [{ anahtar: 'tm_end', baslik: 'Freze · Parmak frezeler', kalemler: [
  { kimlik: 'orn-pf-10', ad: 'ORN Freze 10', kod: 'ORN-PF-10', ornek: true },
  { kimlik: 'orn-pf-12', ad: 'ORN Freze 12', kod: 'ORN-PF-12', ornek: true },
  { kimlik: 'orn-ozel', ad: 'ORN Atölye Frezesi', kod: null, ornek: false },
] }];
const ozelKalem = { id: 'orn-ozel', name: 'ORN Atölye Frezesi', kind: 'endmill', shelf: 'tm_end', isTool: true, d: 10 };

function ac(icerik: ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  istemci.setQueryData(ortakAnahtarlar.oturum, { id: 1, ad: 'ORN Kişi', islemler: ['sayfa.takimhane'] });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>{icerik}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
afterEach(() => { cleanup(); });

describe('Takımhane örnek kütüphanesi (4073)', () => {
  it('CNC hazır kataloğu örnek, atölyenin eklediği kalem örnek değildir', () => {
    const r = kutuphaneRaflari([ozelKalem]);
    const kalemler = r.flatMap((x) => x.kalemler);
    expect(kalemler.length).toBeGreaterThan(20);
    expect(kalemler.find((k) => k.kimlik === 'orn-ozel')?.ornek).toBe(false);
    expect(kalemler.filter((k) => k.kimlik !== 'orn-ozel').every((k) => k.ornek)).toBe(true);
  });

  it('kart açılan kalem örnek sayılmaz; kartsız katalog kalemi örnektir', () => {
    const s = kutuphaneSatirlari(raflar, [takim()]);
    expect(s.map((x) => [x.kimlik, x.ornek])).toEqual([['orn-pf-10', false], ['orn-pf-12', true], ['orn-ozel', false]]);
  });

  it('hiç kart yokken liste boş açılmaz: örnek kalemler Referans rozetiyle görünür', () => {
    const s = kutuphaneSatirlari(raflar, []);
    expect(ilkSuzgec(s)).toBe('hepsi');
    expect(ilkSuzgec(kutuphaneSatirlari(raflar, [takim()]))).toBe('kartli');
    ac(<KutuphaneListesi satirlar={s} satirSec={vi.fn()} ac={vi.fn()} />);
    const tablo = screen.getByRole('table');
    const satir = within(tablo).getByText('ORN Freze 12').closest('tr')!;
    expect(within(satir).getByText('Referans')).toBeTruthy();
    const ozel = within(tablo).getByText('ORN Atölye Frezesi').closest('tr')!;
    expect(within(ozel).queryByText('Referans')).toBeNull();
  });

  it('kartlı kalemde Referans rozeti yoktur', () => {
    ac(<KutuphaneListesi satirlar={kutuphaneSatirlari(raflar, [takim()])} satirSec={vi.fn()} ac={vi.fn()} />);
    const satir = within(screen.getByRole('table')).getByText('ORN Freze 10').closest('tr')!;
    expect(within(satir).queryByText('Referans')).toBeNull();
  });

  it('kartsız kalemin satırı da seçilir (çizimi görmek için)', () => {
    const satirSec = vi.fn();
    ac(<KutuphaneListesi satirlar={kutuphaneSatirlari(raflar, [])} satirSec={satirSec} ac={vi.fn()} />);
    fireEvent.click(within(screen.getByRole('table')).getByText('ORN Freze 12'));
    expect(satirSec).toHaveBeenCalledWith(expect.objectContaining({ kimlik: 'orn-pf-12', takim: null }));
  });

  it('örnek kalemin ayrıntısı kart olmadığını söyler ve CNC kütüphanesindeki 2B çizimi gösterir', () => {
    const katalog = kutuphaneRaflari([]);
    const ilk = katalog[0]!.kalemler[0]!;
    const [satir] = kutuphaneSatirlari([{ ...katalog[0]!, kalemler: [ilk] }], []);
    ac(<TakimAyrinti satir={satir!} ozelKalemler={[]} kapat={vi.fn()} />);
    const pencere = screen.getByRole('dialog');
    expect(within(pencere).getByText('Referans')).toBeTruthy();
    expect(within(pencere).getByText(/referans kütüphanesindeki kalem/)).toBeTruthy();
    expect(within(pencere).getByText('Görünüm')).toBeTruthy();
    expect(pencere.querySelector('[data-cizim="2b"] svg path')).not.toBeNull();
  });

  it('kartlı kalemin ayrıntısında da çizim vardır; kütüphaneye bağlı olmayan kartta yoktur', () => {
    const katalog = kutuphaneRaflari([]);
    const ilk = katalog[0]!.kalemler[0]!;
    const [bagli] = kutuphaneSatirlari([{ ...katalog[0]!, kalemler: [ilk] }], [takim({ kutuphaneKimligi: ilk.kimlik })]);
    ac(<TakimAyrinti satir={bagli!} ozelKalemler={[]} kapat={vi.fn()} />);
    expect(screen.getByRole('dialog').querySelector('[data-cizim="2b"] svg path')).not.toBeNull();
    expect(within(screen.getByRole('dialog')).queryByText('Referans')).toBeNull();
    cleanup();
    const [bagsiz] = kutuphaneSatirlari([], [takim({ kutuphaneKimligi: null })]);
    ac(<TakimAyrinti satir={bagsiz!} ozelKalemler={[]} kapat={vi.fn()} />);
    expect(within(screen.getByRole('dialog')).queryByText('Görünüm')).toBeNull();
  });
});
