import { afterEach, describe, expect, it, vi } from 'vitest';
import { arkonCikisTemizligi } from '../../cikis-temizligi.ts';
import { acilanIstasyon, cihazinIstasyonu, geciciIstasyonuSil, geciciIstasyonuYaz } from './gecici-istasyon.ts';
import type { Plant } from './tipler.ts';

// 5172 D5: kişinin kendi istasyonları arasında geçişi. Değerler uydurmadır (ORN-).
const TESIS = { wcs: [{ id: 'ORN-W', name: 'Örnek' }], sts: ['ORN-A', 'ORN-B', 'ORN-C'].map((id) => ({ id, name: id, wc: 'ORN-W', t: 'cnc' })), mcs: [] } as unknown as Plant;
const KISI = { id: '7', st: 'ORN-A', sts: ['ORN-A', 'ORN-B'] } as unknown as Parameters<typeof geciciIstasyonuYaz>[0];
const OTEKI = { ...KISI, id: '8' } as typeof KISI;
const cihaz = (id: string) => window.localStorage.setItem('arkon:station', JSON.stringify(id));

afterEach(() => { window.localStorage.clear(); window.sessionStorage.clear(); vi.unstubAllGlobals(); });

describe('geçici istasyon', () => {
  it('kişi geçince o istasyon açılır, cihazın kayıtlı istasyonu değişmez; silinince cihazınki döner', () => {
    cihaz('ORN-A');
    geciciIstasyonuYaz(KISI, 'ORN-B');
    expect(acilanIstasyon(TESIS, KISI, false)).toBe('ORN-B');
    expect(cihazinIstasyonu(TESIS, KISI, false)).toBe('ORN-A');
    expect(window.localStorage.getItem('arkon:station')).toBe('"ORN-A"');
    geciciIstasyonuSil();
    expect(acilanIstasyon(TESIS, KISI, false)).toBe('ORN-A');
  });
  it('başka kişi girince geçiş silinir; ilk kişi geri gelse de cihazın istasyonuyla başlar', () => {
    cihaz('ORN-A');
    geciciIstasyonuYaz(KISI, 'ORN-B');
    expect(acilanIstasyon(TESIS, OTEKI, false)).toBe('ORN-A');
    expect(acilanIstasyon(TESIS, KISI, false)).toBe('ORN-A');
  });
  it('kişinin olmayan ya da kaldırılmış istasyona geçiş geçmez; istasyon yönetimi olan her istasyona geçer', () => {
    cihaz('ORN-A');
    geciciIstasyonuYaz(KISI, 'ORN-C');
    expect(acilanIstasyon(TESIS, KISI, false)).toBe('ORN-A');
    expect(acilanIstasyon(TESIS, KISI, true)).toBe('ORN-C');
    geciciIstasyonuYaz(KISI, 'ORN-YOK');
    expect(acilanIstasyon(TESIS, KISI, true)).toBe('ORN-A');
  });
  it('bozuk kayıt yok sayılır', () => {
    cihaz('ORN-A');
    window.sessionStorage.setItem('arkon:geciciIstasyon', '{bozuk');
    expect(acilanIstasyon(TESIS, KISI, false)).toBe('ORN-A');
  });
  it('çıkışta silinir, cihazın istasyonu kalır', async () => {
    vi.stubGlobal('indexedDB', undefined);
    cihaz('ORN-A');
    geciciIstasyonuYaz(KISI, 'ORN-B');
    await arkonCikisTemizligi();
    expect(acilanIstasyon(TESIS, KISI, false)).toBe('ORN-A');
  });
});
