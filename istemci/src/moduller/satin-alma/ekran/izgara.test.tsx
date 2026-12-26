import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { anahtarlar } from '../../../ortak/veri/anahtarlar.ts';
import { Tablo, type Sutun } from '../../../ortak/arayuz/index.ts';
import { sahteHesap } from '../../../ortak/veri/gorunum-test-ortak.ts';
import { tabloTercihleriniSifirla, useGizliSutunlar, useTabloDuzeni } from '../../../ortak/veri/tablo-tercihi.ts';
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
  const [, gizle] = useGizliSutunlar('deneme-3906');
  const [, duzenYaz] = useTabloDuzeni('deneme-3906');
  return (
    <>
    <button type="button" onClick={() => { gizle('no', false); duzenYaz(null); }}>Tercihleri sıfırla</button>
    <Tablo kip="kaydir" izgara={izgara.izgara} etiket="Deneme" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(s) => s.no}
      arac={{ arama: { deger: ara, degistir: araYaz, etiket: 'Ara' }, gorunum: { anahtar: 'deneme-3906' }, sag: izgara.araclar,
        ...(izgara.gorunumKaydet ? { gorunumKaydet: izgara.gorunumKaydet } : {}) }} />
    </>
  );
}
// Kayıtlı görünümler oturumdaki kullanıcıya göredir (3927); oturumsuz kaydetme yoktur.
function Kok() {
  const istemci = new QueryClient();
  istemci.setQueryData(anahtarlar.oturum, { id: 1, ad: 'ORNEK Kişi', islemler: [] });
  return <QueryClientProvider client={istemci}><Liste /></QueryClientProvider>;
}
const satirlar = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => r.textContent ?? '');
// 4547 (4424 gibi): şerit kayıtlı görünüm yokken kapalı; "Tablo seçenekleri" menüsündeki öğe açar.
const gorunumKaydetAc = () => {
  expect(screen.queryByRole('group', { name: 'Kayıtlı görünümler' })).toBeNull();
  fireEvent.click(within(screen.getByRole('group', { name: 'Tablo seçenekleri' })).getByRole('button', { name: 'Görünümü kaydet' }));
  fireEvent.click(within(screen.getByRole('group', { name: 'Kayıtlı görünümler' })).getByRole('button', { name: /Görünümü kaydet/ }));
};
const gorunen = () => satirlar().filter((t) => t.includes('ORN-'));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); tabloTercihleriniSifirla(); });

describe('3906 b: Satın Alma ızgarası (sütun süzgeci ve kayıtlı görünüm)', () => {
  it('başlıktaki sütun menüsünde süzgeç sütuna göre süzer, Süzgeci temizle kaldırır', () => {
    render(<Kok />);
    expect(screen.queryByRole('button', { name: /Süzgeç satırı/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ad sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ad süzgeci' }), { target: { value: 'levha' } });
    expect(gorunen()).toEqual([expect.stringContaining('ORN-2')]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Süzgeci temizle' }));
    expect(gorunen()).toHaveLength(3);
  });

  it('kayıtlı görünüm ekranın durumunu (arama) ve sütun süzgecini geri kurar', async () => {
    sahteHesap().kur();
    render(<Kok />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ara' }), { target: { value: 'ORN' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ad sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ad süzgeci' }), { target: { value: 'boru' } });
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Ad süzgeci' }), { key: 'Enter' });
    gorunumKaydetAc();
    fireEvent.change(screen.getByRole('textbox', { name: 'Görünüm adı' }), { target: { value: 'Borular' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await screen.findByRole('button', { name: 'Borular' });
    fireEvent.click(screen.getByRole('button', { name: 'Ad sütunu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Süzgeci temizle' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Ara' }), { target: { value: 'Levha' } });
    expect(gorunen()).toEqual([expect.stringContaining('ORN-2')]);
    fireEvent.click(screen.getByRole('button', { name: 'Borular' }));
    expect((screen.getByRole('searchbox', { name: 'Ara' }) as HTMLInputElement).value).toBe('ORN');
    expect(gorunen()).toEqual([expect.stringContaining('ORN-3')]);
    // Kayıtlı görünüm varken şerit açık kalır, menüde ayrıca kaydetme öğesi yoktur.
    expect(screen.getByRole('group', { name: 'Kayıtlı görünümler' })).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Tablo seçenekleri' })).queryByRole('button', { name: 'Görünümü kaydet' })).toBeNull();
  });

  it('4547: başlık menüsünde değer listesi; işaret kaldırılan değer süzülür', () => {
    render(<Kok />);
    fireEvent.click(screen.getByRole('button', { name: 'Ad sütunu' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /^ORN Levha/ }));
    expect(gorunen().map((t) => t.slice(0, 5))).toEqual(['ORN-1', 'ORN-3']);
  });

  it('kayıtlı görünüm gizli sütunları ve sütun düzenini de geri kurar', async () => {
    sahteHesap().kur();
    localStorage.setItem('tmi:tablo:sutun:deneme-3906', 'no');
    localStorage.setItem('tmi:tablo:duzen:deneme-3906', JSON.stringify({ sira: [], genislik: { ad: 240 }, sabit: {} }));
    render(<Kok />);
    gorunumKaydetAc();
    fireEvent.change(screen.getByRole('textbox', { name: 'Görünüm adı' }), { target: { value: 'Dar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await screen.findByRole('button', { name: 'Dar' });
    fireEvent.click(screen.getByRole('button', { name: 'Tercihleri sıfırla' }));
    expect(localStorage.getItem('tmi:tablo:sutun:deneme-3906')).toBeNull();
    expect(localStorage.getItem('tmi:tablo:duzen:deneme-3906')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Dar' }));
    expect(localStorage.getItem('tmi:tablo:sutun:deneme-3906')).toBe('no');
    expect(JSON.parse(localStorage.getItem('tmi:tablo:duzen:deneme-3906') ?? 'null')).toMatchObject({ genislik: { ad: 240 } });
  });
});
