import { describe, expect, it } from 'vitest';
import { HEPSI_BOZUK, baslatEtiketi, baslayacakMetni, bulunmaEki, planDegistiIletisi } from './baslayacak-makine.ts';

describe('başlayacağı makine yazısı', () => {
  it.each([
    ['ORN-000', 'da'], ['ORN-001', 'de'], ['ORN-2', 'de'], ['ORN-003', 'te'], ['ORN-004', 'te'], ['ORN-5', 'te'], ['ORN-6', 'da'], ['ORN-7', 'de'], ['ORN-8', 'de'], ['ORN-9', 'da'],
    ['ORN-10', 'da'], ['ORN-20', 'de'], ['ORN-30', 'da'], ['ORN-40', 'ta'], ['ORN-50', 'de'], ['ORN-60', 'ta'], ['ORN-70', 'te'], ['ORN-80', 'de'], ['ORN-90', 'da'], ['ORN-100', 'de'], ['ORN-A', 'da'], ['ORN-B', 'de'],
  ])('%s: %s', (kod, ek) => { expect(bulunmaEki(kod)).toBe(ek); });
  it('makine belliyse kodu, değilse sorulacağı yazar', () => {
    expect(baslayacakMetni('ORN-004')).toBe("ORN-004'te başlayacak");
    expect(baslayacakMetni(null)).toBe('Başlatınca makine sorulur');
    expect(baslayacakMetni('ORN-004', false, 'bakımda')).toBe('ORN-004 bakımda; iş yine de başlatılabilir');
    expect(baslayacakMetni('ORN-004', false, 'bakımda', true)).toBe('ORN-004 bakımda');
    expect(baslayacakMetni('ORN-004', true, 'bakımda')).toBe("ORN-004'te başlatılamaz");
    expect(baslayacakMetni(null, false, HEPSI_BOZUK)).toBe('Makineler arızalı ya da bakımda; iş yine de başlatılabilir');
    expect(baslatEtiketi('ORN-M02')).toBe("ORN-M02'de başlat");
    expect(planDegistiIletisi('ORN-005')).toContain("ORN-005'te başladı");
  });
});
