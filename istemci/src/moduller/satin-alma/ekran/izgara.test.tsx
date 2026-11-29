import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { Tablo, type Sutun } from '../../../ortak/arayuz/index.ts';
import { tabloTercihleriniSifirla } from '../../../ortak/veri/tablo-tercihi.ts';
import { useSaIzgara } from './izgara.tsx';

// Satırlar uydurmadır.
interface S { no: string; ad: string }
const SATIRLAR: S[] = [{ no: 'ORN-1', ad: 'ORN Yuvarlak çubuk' }, { no: 'ORN-2', ad: 'ORN Levha' }, { no: 'ORN-3', ad: 'ORN Boru' }];
const SUTUNLAR: Sutun<S>[] = [
  { anahtar: 'no', baslik: 'No', sabit: 'sol', hucre: (s) => s.no },
  { anahtar: 'ad', baslik: 'Ad', hucre: (s) => s.ad },
];

function Liste() {
  const [ara, araYaz] = useState('');
  const izgara = useSaIzgara('deneme-3906', SUTUNLAR, {
    simdiki: () => ({ ara }),
    uygula: (d) => { if (typeof d.ara === 'string') araYaz(d.ara); },
  });
  const satirlar = izgara.suz(SATIRLAR.filter((s) => s.ad.includes(ara)));
  return (
    <Tablo kip="kaydir" izgara={izgara.izgara} etiket="Deneme" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(s) => s.no}
      arac={{ arama: { deger: ara, degistir: araYaz }, sag: izgara.araclar }} />
  );
}
// Kayıtlı görünümler oturumdaki kullanıcıya göredir (3927); oturumsuz kaydetme yoktur.
function Kok() {
  const istemci = new QueryClient();
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORNEK Kişi', islemler: [] });
  return <QueryClientProvider client={istemci}><Liste /></QueryClientProvider>;
}
const satirlar = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => r.textContent ?? '');
const gorunen = () => satirlar().filter((t) => t.includes('ORN-'));

afterEach(() => { cleanup(); localStorage.clear(); tabloTercihleriniSifirla(); });

describe('3906 b: Satın Alma ızgarası (süzgeç satırı ve kayıtlı görünüm)', () => {
  it('başlıkta sütun menüsü var; süzgeç satırı açılınca sütuna göre süzer, kapanınca süzgeç temizlenir', () => {
    render(<Kok />);
    expect(screen.getByRole('button', { name: 'Ad sütunu' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Süzgeç satırı/ }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ad süzgeci' }), { target: { value: 'levha' } });
    expect(gorunen()).toEqual([expect.stringContaining('ORN-2')]);
    fireEvent.click(screen.getByRole('button', { name: /Süzgeç satırı/ }));
    expect(gorunen()).toHaveLength(3);
  });

  it('kayıtlı görünüm ekranın durumunu ve sütun süzgecini geri kurar', () => {
    render(<Kok />);
    fireEvent.click(screen.getByRole('button', { name: /Süzgeç satırı/ }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ad süzgeci' }), { target: { value: 'boru' } });
    fireEvent.click(screen.getByRole('button', { name: /Görünümü kaydet/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Görünüm adı' }), { target: { value: 'Borular' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    fireEvent.click(screen.getByRole('button', { name: /Süzgeç satırı/ }));
    expect(gorunen()).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Borular' }));
    expect(gorunen()).toEqual([expect.stringContaining('ORN-3')]);
  });
});
