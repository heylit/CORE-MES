import { describe, expect, it } from 'vitest';
import { bolumleriBirlestir, bolumTamam, eksikMetni, ilkEksik, secilenKartMetni, yeniTaslak, type BaslatmaSorusu, type SoruHali } from './baslatma-sorulari.ts';

const hal = (acik: BaslatmaSorusu[], ek: Partial<SoruHali> = {}): SoruHali => ({ acik: new Set(acik), maddeKipi: 'gerekce', gerekce: '', kart: null, engel: null, ...ek });

describe('5148 D3: başlatma soruları', () => {
  it('ilk eksik sorulduğu sırayla söylenir', () => {
    const metin = (h: SoruHali) => { const b = ilkEksik(h); return b === null ? null : eksikMetni(b, h); };
    expect(metin(hal(['kart', 'uyari', 'madde', 'talimat', 'makine']))).toBe('Makine seç');
    expect(metin(hal(['kart', 'uyari', 'madde', 'talimat']))).toBe('Talimatı oku');
    expect(metin(hal(['kart', 'uyari', 'madde']))).toBe('Gerekçe yaz');
    expect(metin(hal(['kart', 'uyari']))).toBe('Uyarıyı oku');
    expect(metin(hal(['kart']))).toBe('Malzemeyi seç');
    expect(ilkEksik(hal([]))).toBeNull();
  });

  it('zorunlu madde: Durdurur geçilmez, gerekçe en az on harf ister, Uyarır başlatır', () => {
    const durdur = hal(['madde'], { maddeKipi: 'durdur', gerekce: 'yeterince uzun gerekçe' });
    expect([ilkEksik(durdur), eksikMetni('madde', durdur)]).toEqual(['madde', 'Zorunlu maddeleri işaretle']);
    expect(ilkEksik(hal(['madde'], { gerekce: '  dokuz har  ' }))).toBe('madde');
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
    // Talimatlara dönüp gelince yazılanlar durur; başka işe taşınmaz.
    const dolu = { ...t, gerekce: 'ORN gerekçe', okunanUyarilar: ['w1'], kart: { kart: 5 } };
    expect(yeniTaslak('a', 'queued', new Set(), null, null, dolu)).toMatchObject({ gerekce: 'ORN gerekçe', okunanUyarilar: ['w1'], kart: { kart: 5 } });
    expect(yeniTaslak('b', 'queued', new Set(), null, null, dolu)).toMatchObject({ gerekce: '', okunanUyarilar: [], kart: null });
    expect(bolumleriBirlestir(t.bolumler, new Set(['madde']))).toEqual(['makine', 'madde', 'kart']);
  });
});
