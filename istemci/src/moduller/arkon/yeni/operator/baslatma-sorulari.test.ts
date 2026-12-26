import { describe, expect, it } from 'vitest';
import { bolumleriBirlestir, bolumTamam, ilkEksik, secilenKartMetni, yeniTaslak, type BaslatmaSorusu, type SoruHali } from './baslatma-sorulari.ts';

const hal = (acik: BaslatmaSorusu[], ek: Partial<SoruHali> = {}): SoruHali => ({ acik: new Set(acik), maddeKipi: 'gerekce', gerekce: '', kart: null, engel: null, ...ek });

describe('5148 D3: başlatma soruları', () => {
  it('ilk eksik sorulduğu sırayla söylenir; engel hepsinden öncedir', () => {
    expect(ilkEksik(hal(['kart', 'uyari', 'madde', 'talimat', 'makine']))).toBe('Makine seç');
    expect(ilkEksik(hal(['kart', 'uyari', 'madde', 'talimat']))).toBe('Talimatı oku');
    expect(ilkEksik(hal(['kart', 'uyari', 'madde']))).toBe('Gerekçe yaz');
    expect(ilkEksik(hal(['kart', 'uyari']))).toBe('Uyarıyı oku');
    expect(ilkEksik(hal(['kart']))).toBe('Malzemeyi seç');
    expect(ilkEksik(hal([]))).toBeNull();
    expect(ilkEksik(hal([], { engel: 'Emir beklemede' }))).toBe('Emir beklemede');
  });

  it('zorunlu madde: Durdurur geçilmez, gerekçe en az on harf ister, Uyarır başlatır', () => {
    expect(ilkEksik(hal(['madde'], { maddeKipi: 'durdur', gerekce: 'yeterince uzun gerekçe' }))).toBe('Zorunlu maddeleri işaretle');
    expect(ilkEksik(hal(['madde'], { gerekce: '  dokuz har  ' }))).toBe('Gerekçe yaz');
    expect(ilkEksik(hal(['madde'], { gerekce: 'on harfli.' }))).toBeNull();
    expect(ilkEksik(hal(['madde'], { maddeKipi: 'gec' }))).toBeNull();
  });

  it('bölümün işareti cevapla birlikte değişir', () => {
    expect(bolumTamam('madde', hal(['madde']))).toBe(false);
    expect(bolumTamam('madde', hal(['madde'], { gerekce: 'on harfli.' }))).toBe(true);
    expect(bolumTamam('uyari', hal(['uyari']))).toBe(false);
    expect(bolumTamam('uyari', hal([]))).toBe(true);
  });

  it('kart seçilince malzeme eksiği kalkar', () => {
    expect(ilkEksik(hal(['kart'], { kart: { kart: 5 } }))).toBeNull();
    expect(secilenKartMetni({ kart: 5 }, [{ id: 5, etiket: 'ORN-UL-5' }])).toBe('Seçilen kart: ORN-UL-5');
    expect(secilenKartMetni({ kart: 6 }, [])).toBe('Seçilen kart: RP 6');
  });

  it('sayfa açıkken doğan soru sırasına eklenir, cevaplanan bölüm yerinde kalır', () => {
    const t = yeniTaslak('a', 'queued', new Set<BaslatmaSorusu>(['kart', 'makine']));
    expect(t.bolumler).toEqual(['makine', 'kart']);
    expect(bolumleriBirlestir(t.bolumler, new Set(['madde']))).toEqual(['makine', 'madde', 'kart']);
  });
});
