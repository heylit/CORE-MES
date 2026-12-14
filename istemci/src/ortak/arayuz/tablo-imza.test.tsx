import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Tablo, satirImzacisi, type Sutun } from './Tablo.tsx';

// 4387: canlı vurgunun satır imzası. Büyük listede her çizimde bütün satırları yazıya çevirmek ekranı kilitliyordu: imza yalnız
// satır listesi değişince ve yalnız yeni satır nesnesi için çıkarılır; satırların paylaştığı alt kayıt bir kez çevrilir.
afterEach(() => { cleanup(); });

interface Satir { no: number; ad: string; ust: { okunma: number } }
const SUTUNLAR: Sutun<Satir>[] = [{ anahtar: 'ad', baslik: 'Ad', hucre: (s) => s.ad }];
// Alt kaydın her okunuşu sayılır: imza çıkarılırken alan okunur.
function sayacliUst() {
  const sayac = { n: 0 };
  const ust = { get okunma() { sayac.n += 1; return 1; } };
  return { sayac, ust };
}

describe('satirImzacisi', () => {
  it('aynı içerik aynı imza, değişen iç alan farklı imza; tarih değeriyle karşılaştırılır', () => {
    const imza = satirImzacisi();
    expect(imza({ a: 1, b: { c: [1, 2] } })).toBe(satirImzacisi()({ a: 1, b: { c: [1, 2] } }));
    expect(imza({ a: 1, b: { c: [1, 3] } })).not.toBe(imza({ a: 1, b: { c: [1, 2] } }));
    expect(imza({ t: new Date(1) })).not.toBe(imza({ t: new Date(2) }));
  });
  it('döngülü satırın imzası yok; sonraki satır yine imzalanır', () => {
    const imza = satirImzacisi();
    const d: Record<string, unknown> = { a: 1 };
    d.ben = d;
    expect(imza(d)).toBeNull();
    expect(imza({ a: 2 })).not.toBeNull();
  });
  // 4488: 1,2 MB'lık dosya baytını taşıyan satır. Gezilseydi imza milyonlarca karakter olurdu; boy sınırı gezilmediğini gösterir
  // (süre ölçülmez: makineye bağlı test kırılgan olur).
  it('dosya baytı ve Blob gezilmez: imza kısa kalır, boy değişince değişir', () => {
    const imza = satirImzacisi();
    const satir = (n: number) => ({ no: 'ORN-1', paket: { files: [{ kind: 'pdf', name: 'ORN-1.pdf', bytes: new Uint8Array(n) }] } });
    const buyuk = imza(satir(1_200_000));
    expect(buyuk).not.toBeNull();
    expect(buyuk!.length).toBeLessThan(1000);
    expect(imza(satir(1_200_001))).not.toBe(buyuk);
    expect(imza(satir(1_200_000))).toBe(buyuk);
    expect(imza({ b: new ArrayBuffer(1_200_000) })!.length).toBeLessThan(1000);
    expect(imza({ b: new Float32Array(4) })).not.toBe(imza({ b: new Uint8Array(16) }));
    expect(imza({ b: new Blob(['ab'], { type: 'application/pdf' }) })).not.toBe(imza({ b: new Blob(['abc'], { type: 'application/pdf' }) }));
  });
  it('bir geçişte satırların paylaştığı alt kayıt bir kez okunur', () => {
    const { sayac, ust } = sayacliUst();
    const imza = satirImzacisi();
    for (let i = 0; i < 5; i++) imza({ no: i, ust });
    expect(sayac.n).toBe(1);
  });
});

describe('Tablo canlı vurgu imzası', () => {
  it('aynı satır listesiyle yeniden çizim ve aynı satır nesneleri imzayı yeniden çıkarmaz; yeni nesne çıkarır', () => {
    const { sayac, ust } = sayacliUst();
    const satirlar: Satir[] = [{ no: 1, ad: 'ORN-A', ust }, { no: 2, ad: 'ORN-B', ust }];
    const { rerender } = render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(s) => s.no} />);
    expect(screen.getByText('ORN-A')).toBeTruthy();
    const ilk = sayac.n;
    expect(ilk).toBeGreaterThan(0);
    rerender(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(s) => s.no} />);
    rerender(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={[...satirlar]} satirAnahtari={(s) => s.no} />);
    expect(sayac.n).toBe(ilk);
    rerender(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={[satirlar[0]!, { no: 2, ad: 'ORN-B', ust }]} satirAnahtari={(s) => s.no} />);
    expect(sayac.n).toBe(ilk + 1);
  });
});
