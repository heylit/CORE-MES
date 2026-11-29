import { describe, expect, it } from 'vitest';
import { kaymaSonucu, komutCoz, sadelestir, secimParcalari } from './komut.ts';

describe('stüdyo komut satırı (3846)', () => {
  it('Türkçe ve ASCII yazım, büyük harf aynı sayılır', () => {
    expect(sadelestir('  Parça 3   YUKARI 20 ')).toBe('parca 3 yukari 20');
    expect(komutCoz('PARÇA 3 YUKARI 20', 5)).toEqual(komutCoz('parca 3 yukari 20', 5));
  });

  it('parça, yön ve mesafe: ekran numarası 1den, parça sırası 0dan; yönler CAD eksenine göre', () => {
    expect(komutCoz('parça 3 yukarı 20', 5)).toEqual({ tur: 'kayma', secim: { tur: 'liste', parcalar: [2] }, vektor: [0, 0, 20] });
    expect(komutCoz('3,5 sola 40', 5)).toEqual({ tur: 'kayma', secim: { tur: 'liste', parcalar: [2, 4] }, vektor: [-40, 0, 0] });
    expect(komutCoz('2 - 4 birlikte geri 15', 5)).toEqual({ tur: 'kayma', secim: { tur: 'liste', parcalar: [1, 2, 3] }, vektor: [0, -15, 0] });
    expect(komutCoz('3, 5 ileri 2,5', 5)).toEqual({ tur: 'kayma', secim: { tur: 'liste', parcalar: [2, 4] }, vektor: [0, 2.5, 0] });
    expect(komutCoz('p2 20 mm aşağı', 5)).toEqual({ tur: 'kayma', secim: { tur: 'liste', parcalar: [1] }, vektor: [0, 0, -20] });
    expect(komutCoz('seçili +z 10', 5)).toEqual({ tur: 'kayma', secim: { tur: 'secili' }, vektor: [0, 0, 10] });
    expect(komutCoz('sağa 5mm', 5)).toEqual({ tur: 'kayma', secim: { tur: 'secili' }, vektor: [5, 0, 0] });
    expect(komutCoz('hepsini x- 30', 5)).toEqual({ tur: 'kayma', secim: { tur: 'hepsi' }, vektor: [-30, 0, 0] });
  });

  it('patlatma, toplama, seçim, resim ve geri al', () => {
    expect(komutCoz('hepsini patlat', 5)).toEqual({ tur: 'patlat', oran: 1 });
    expect(komutCoz('patlat 50', 5)).toEqual({ tur: 'patlat', oran: 0.5 });
    expect(komutCoz('patlat %250', 5)).toEqual({ tur: 'patlat', oran: 1 });
    expect(komutCoz('topla', 5)).toEqual({ tur: 'patlat', oran: 0 });
    expect(komutCoz('seç 2-4', 5)).toEqual({ tur: 'sec', secim: { tur: 'liste', parcalar: [1, 2, 3] } });
    expect(komutCoz('resim al', 5)).toEqual({ tur: 'resim' });
    expect(komutCoz('Geri al', 5)).toEqual({ tur: 'geri-al' });
  });

  it('anlaşılmayan komut tahminle uygulanmaz, nedeniyle döner', () => {
    const ileti = (m: string) => { const k = komutCoz(m, 5); return k.tur === 'hata' ? k.ileti : null; };
    expect(ileti('')).toMatch(/^Komut anlaşılmadı\. Örnek: parça 3 yukarı 20/);
    expect(ileti('parçayı kaldır')).toMatch(/^Komut anlaşılmadı/);
    expect(ileti('parça 3 yukarı')).toBe('Mesafe yazılmadı. Örnek: parça 3 yukarı 20');
    expect(ileti('3 yukarı 20 sola 5')).toBe('Komutta tek yön olur; iki yön için iki komut yazın.');
    expect(ileti('parça 9 yukarı 20')).toBe('Modelde 5 parça var; 9. parça yok.');
    expect(ileti('4-2 yukarı 20')).toBe('"4-2" aralığı geçersiz.');
    expect(ileti('3 yukarı 2500')).toBe('Mesafe 0 ile 2000 mm arasında olur.');
    expect(ileti('3 yukarı 0')).toBe('Mesafe 0 ile 2000 mm arasında olur.');
  });

  it('seçim çözümü ve sonuç metni', () => {
    expect(secimParcalari({ tur: 'hepsi' }, [1, 2], [2])).toEqual([1, 2]);
    expect(secimParcalari({ tur: 'secili' }, [1, 2], [2])).toEqual([2]);
    expect(secimParcalari({ tur: 'liste', parcalar: [0] }, [1, 2], [2])).toEqual([0]);
    expect(kaymaSonucu([2, 4], [-40, 0, 0])).toBe('Parça 3, Parça 5: sola (-X) 40 mm.');
  });
});
