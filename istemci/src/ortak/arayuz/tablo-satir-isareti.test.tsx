import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Tablo, type Sutun } from './index.ts';

// 4392: satır ve tablo biçimi :has yerine işaretten okunur. Hücreyi (td) seçen bir :has kuralı, sayfanın herhangi bir yerindeki
// değişiklikte (yazılan harf) bütün tablo hücrelerinin stilini yeniden hesaplatıyordu; işaretler burada denetlenir.
interface Satir { no: number; ad: string }
const SATIRLAR: Satir[] = [{ no: 1, ad: 'A' }, { no: 2, ad: 'B' }];
const SUTUNLAR: Sutun<Satir>[] = [
  { anahtar: 'ad', baslik: 'Ad', hucre: (s) => <button type="button">{s.ad}</button> },
  { anahtar: 'no', baslik: 'No', hucre: (s) => s.no },
];
const satirlar = () => [...document.querySelectorAll<HTMLTableRowElement>('tbody tr[data-satir]')];

describe('Tablo satır işaretleri (4392)', () => {
  afterEach(() => { cleanup(); });

  it('satirTuru satıra data-tur yazar; boş dönen satırda öznitelik yoktur', () => {
    render(<Tablo etiket="Liste" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} satirTuru={(s) => (s.no === 1 ? 'emir guncel' : undefined)} />);
    const [a, b] = satirlar();
    expect(a!.getAttribute('data-tur')).toBe('emir guncel');
    expect(b!.hasAttribute('data-tur')).toBe(false);
  });

  it('kaydırılan tablo sola sabit sütun varken data-sabit-sol taşır, yokken taşımaz', () => {
    render(<Tablo etiket="Liste" kip="kaydir" sutunlar={[{ ...SUTUNLAR[0]!, sabit: 'sol' }, SUTUNLAR[1]!]} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} />);
    expect(document.querySelector('.tc-tablo-kap')!.hasAttribute('data-sabit-sol')).toBe(true);
    cleanup();
    render(<Tablo etiket="Liste" kip="kaydir" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} />);
    expect(document.querySelector('.tc-tablo-kap')!.hasAttribute('data-sabit-sol')).toBe(false);
  });

  it('ilk sütun data-kimlik, durum sütunu data-durum taşır; işaretler başka hücreye geçmez (4709)', () => {
    const sutunlar: Sutun<Satir>[] = [
      ...SUTUNLAR, { anahtar: 'durum', baslik: 'Durum', hucre: (s) => (s.no === 1 ? 'Bitti' : null) }, { anahtar: 'tur', baslik: 'Tür', kartRozet: true, hucre: () => 'Sayım' },
    ];
    render(<Tablo etiket="Liste" sutunlar={sutunlar} satirlar={SATIRLAR} satirAnahtari={(s) => s.no} />);
    const tasiyan = (oz: string) => [...document.querySelectorAll(`[${oz}]`)].map((e) => `${e.tagName} ${e.getAttribute('data-sutun') ?? ''}`);
    expect(tasiyan('data-kimlik')).toEqual(['TH ad', 'TD ad', 'TD ad']);
    expect(tasiyan('data-durum')).toEqual(['TD durum', 'TD tur', 'TD durum', 'TD tur']);
    // Bilinmeyen durum yazıyla da boştur; rozet ve renk uydurulmaz.
    expect(satirlar()[1]!.querySelector('[data-durum]')!.querySelector('.tc-rozet')).toBeNull();
  });
});
