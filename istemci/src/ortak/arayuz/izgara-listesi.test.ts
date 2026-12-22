import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Sutun } from './Tablo.tsx';
import { sutunaGoreSirala, useIzgaraListesi } from './izgara-listesi.ts';

describe('4070 sutunaGoreSirala', () => {
  const l = [{ a: 'b', n: 2 }, { a: null, n: null }, { a: 'Ç', n: 10 }, { a: 'c', n: 1 }, { a: 'a', n: 2 }];
  it('sayıyı sayı olarak, metni Türkçe sırayla dizer; boş yöne bakılmaksızın sonda kalır', () => {
    expect(sutunaGoreSirala(l, (x) => x.n, 'artan').map((x) => x.n)).toEqual([1, 2, 2, 10, null]);
    expect(sutunaGoreSirala(l, (x) => x.n, 'azalan').map((x) => x.n)).toEqual([10, 2, 2, 1, null]);
    expect(sutunaGoreSirala(l, (x) => x.a, 'artan').map((x) => x.a)).toEqual(['a', 'b', 'c', 'Ç', null]);
  });
  it('eşit değerde ilk sıra korunur; metindeki sayılar sayı gibi dizilir', () => {
    expect(sutunaGoreSirala(l, (x) => x.n, 'artan').filter((x) => x.n === 2).map((x) => x.a)).toEqual(['b', 'a']);
    expect(sutunaGoreSirala(['UE-10', 'UE-9', 'UE-100'], (x) => x, 'artan')).toEqual(['UE-9', 'UE-10', 'UE-100']);
  });
});

describe('4284 sütun süzgeç metni', () => {
  interface S { id: number; termin: string | null }
  const satirlar: S[] = [{ id: 1, termin: '2026-12-15' }, { id: 2, termin: null }, { id: 3, termin: '2026-12-16' }];
  const gun = (iso: string) => iso.split('-').reverse().join('.');
  const sutunlar: Sutun<S>[] = [
    { anahtar: 'id', baslik: 'No', hucre: (r) => r.id },
    { anahtar: 'termin', baslik: 'Termin', csv: (r) => r.termin, suzgecMetni: (r) => (r.termin === null ? null : gun(r.termin)), hucre: (r) => r.termin },
  ];
  it('süzgeç sütunun süzgeç metnine uygulanır, CSV değerine değil', () => {
    const { result } = renderHook(() => useIzgaraListesi({ anahtar: 't-4284', sutunlar, satirlar }));
    act(() => { result.current.izgara.suzgec?.degistir('termin', '15.12'); });
    expect(result.current.satirlar.map((r) => r.id)).toEqual([1]);
    act(() => { result.current.izgara.suzgec?.degistir('termin', '2026-12'); });
    expect(result.current.satirlar).toEqual([]);
  });
});

describe('4284 kanca: değer listesi ve tablo araması', () => {
  interface E { id: number; no: string; durum: string; not: string; gizli: string }
  const satirlar: E[] = [
    { id: 1, no: 'ORN-1', durum: 'Planlı', not: 'acil', gizli: 'ORN-SAKLI' },
    { id: 2, no: 'ORN-2', durum: 'Üretimde', not: '', gizli: '' },
    { id: 3, no: 'ORN-3', durum: 'Planlı', not: '', gizli: '' },
  ];
  const sutunlar: Sutun<E>[] = [
    { anahtar: 'no', baslik: 'Emir no', hucre: (r) => r.no },
    { anahtar: 'durum', baslik: 'Durum', hucre: (r) => r.durum },
    { anahtar: 'not', baslik: 'Not', csv: false, hucre: (r) => r.not },
    { anahtar: 'bos', baslik: '', hucre: () => 'eylem' },
  ];

  it('arama ve süzgeç birlikte; değer listesi o sütunun süzgeci hariç kalan satırlardan; temizle aramayı da siler (T11)', () => {
    let disari = '';
    const { result, rerender } = renderHook(() => useIzgaraListesi({
      anahtar: 't-4284-k', sutunlar, satirlar, degerListesi: true, arama: { etiket: 'Emirlerde ara', deger: disari, degistir: (d) => { disari = d; } },
    }));
    expect(result.current.arama?.etiket).toBe('Emirlerde ara');
    act(() => { result.current.izgara.suzgec?.secimDegistir?.('durum', ['Planlı']); });
    expect(result.current.satirlar.map((r) => r.id)).toEqual([1, 3]);
    expect(result.current.suzuluyor, 'yalnız değer seçimi de süzmedir').toBe(true);
    expect(result.current.izgara.suzgec?.secenekler?.('durum'), 'kendi seçimi hariç').toEqual([{ deger: 'Planlı', sayi: 2 }, { deger: 'Üretimde', sayi: 1 }]);
    expect(result.current.izgara.suzgec?.secenekler?.('no').map((o) => o.deger), 'öbür sütunun seçimi uygulanır').toEqual(['ORN-1', 'ORN-3']);
    act(() => { result.current.arama?.degistir('orn-3'); });
    rerender();
    expect(result.current.satirlar.map((r) => r.id)).toEqual([3]);
    expect(result.current.izgara.suzgec?.secenekler?.('durum'), 'aramadan kalanlardan').toEqual([{ deger: 'Planlı', sayi: 1 }]);
    expect(result.current.suzuluyor).toBe(true);
    act(() => { result.current.suzgeciTemizle(); });
    rerender();
    expect(disari).toBe('');
    expect(result.current.satirlar.map((r) => r.id)).toEqual([1, 2, 3]);
    expect(result.current.suzuluyor).toBe(false);
  });

  it('4690: arama, sütun süzgeci ve değer listesi Türkçe harf ve büyük-küçük harf ayırmaz', () => {
    const l = [{ id: 1, ad: 'ORN ALUMINYUM LEVHA' }, { id: 2, ad: 'ORN Çelik Işıl mil' }, { id: 3, ad: 'ORN PİRİNÇ' }];
    const s: Sutun<(typeof l)[number]>[] = [{ anahtar: 'ad', baslik: 'Malzeme', hucre: (r) => r.ad }];
    const { result } = renderHook(() => useIzgaraListesi({ anahtar: 't-4690', sutunlar: s, satirlar: l, arama: {} }));
    const ara = (d: string) => { act(() => { result.current.arama?.degistir(d); }); return result.current.satirlar.map((r) => r.id); };
    const suz = (d: string) => { act(() => { result.current.izgara.suzgec?.degistir('ad', d); }); return result.current.satirlar.map((r) => r.id); };
    expect([ara('aluminyum'), ara('celik isil'), ara('ÇELİK IŞIL'), ara('pirinc'), ara('PIRINC')]).toEqual([[1], [2], [2], [3], [3]]);
    ara('');
    expect([suz('aluminyum'), suz('CELIK'), suz('pirinc')]).toEqual([[1], [2], [3]]);
  });

  it('arama yalnız CSV\'ye giren başlıklı sütunlarda; değer listesi ve arama modül açmadan yok (T11)', () => {
    const { result } = renderHook(() => useIzgaraListesi({ anahtar: 't-4284-a', sutunlar, satirlar, arama: {} }));
    expect(result.current.arama?.etiket).toBe('Tabloda ara');
    act(() => { result.current.arama?.degistir('acil'); });
    expect(result.current.satirlar, 'csv:false sütun aranmaz').toEqual([]);
    act(() => { result.current.arama?.degistir('eylem'); });
    expect(result.current.satirlar, 'başlıksız sütun aranmaz').toEqual([]);
    act(() => { result.current.arama?.degistir('üretim'); });
    expect(result.current.satirlar.map((r) => r.id)).toEqual([2]);
    expect(result.current.izgara.suzgec?.secenekler).toBeUndefined();
    const yok = renderHook(() => useIzgaraListesi({ anahtar: 't-4284-y', sutunlar, satirlar }));
    expect(yok.result.current.arama).toBeUndefined();
  });

  it('sütun dizisinde olmayan alan aranmaz: yetkiye bağlı sütun diziye girmezse araması da yoktur (T12, Risk r2)', () => {
    const { result } = renderHook(() => useIzgaraListesi({ anahtar: 't-4284-r', sutunlar, satirlar, arama: {} }));
    act(() => { result.current.arama?.degistir('SAKLI'); });
    expect(result.current.satirlar).toEqual([]);
  });
});
