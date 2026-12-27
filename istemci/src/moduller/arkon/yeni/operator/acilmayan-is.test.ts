import { describe, expect, it } from 'vitest';
import { acilmamaIletisi, acilmayanIs } from './acilmayan-is.ts';
import type { Is, Pkg, Result } from './tipler.ts';

// 5172: terminalde açılamayan işin nedeni kod anahtarından değil işin kendisinden okunur. Kimlikler uydurmadır.
const paket = (isEmriId: number, ek: object = {}, tmi: object = {}) =>
  ({ id: `tmi-ie-${String(isEmriId)}`, no: 'ORN-1', machine: 'ORN-IST', status: 'published', version: 1, target: 5, mc: '', tmi: { emirId: 7, isEmriId, opNo: isEmriId, ...tmi }, ...ek }) as unknown as Pkg;
const sonuc = (id: string, state: string) => ({ [id]: { id, state, good: 0, scrap: 0 } }) as unknown as Record<string, Result>;
const neden = (aranan: Parameters<typeof acilmayanIs>[0], paketler: Pkg[], sonuclar: Record<string, Result> = {}, isler: Is[] = []) =>
  acilmayanIs(aranan, { istasyon: 'ORN-IST', isler, paketler, sonuclar });

describe('acilmayanIs', () => {
  it('başka istasyondaki iş kendi istasyonunu söyler', () => {
    const n = neden({ isEmriId: 10 }, [paket(10, { machine: 'ORN-IST-2' })]);
    expect(n).toEqual({ neden: 'baska-istasyon', istasyon: 'ORN-IST-2' });
    expect(acilmamaIletisi(n, (k) => (k === 'ORN-IST-2' ? 'Örnek torna' : ''))).toBe('Bu iş Örnek torna istasyonunda (ORN-IST-2)');
    expect(acilmamaIletisi(n, () => '')).toBe('Bu iş ORN-IST-2 istasyonunda');
  });
  it('bu istasyondaki iş listede yoksa istasyon adı yazmaz', () => {
    const n = neden({ isEmriId: 10 }, [paket(10)]);
    expect(n).toEqual({ neden: 'bilinmiyor' });
    expect(acilmamaIletisi(n, () => 'Örnek')).not.toContain('istasyon');
  });
  it('gönderilmemiş iş, başka istasyonda olsa da önce gönderilmediğini söyler', () => {
    expect(neden({ isEmriId: 10 }, [paket(10, { status: 'draft', machine: 'ORN-IST-2' })]).neden).toBe('gonderilmedi');
    expect(acilmamaIletisi({ neden: 'gonderilmedi' }, () => '')).toContain('Üretim Hazırlık göndermeli');
  });
  // 5374: iş panosu bir payı gönderilen işi "Başlayabilir"de gösterir; payı gitmeyen operatör de "İşi aç"a basabilir.
  it('bölünmüş işte yalnız öteki pay gönderilmişse o payın istasyonu, hiçbiri gönderilmemişse gönderilmediği söylenir', () => {
    const pay = (no: number, ek: object = {}) => paket(10, { id: `tmi-ie-10-p${String(no)}`, ...ek }, { parca: { no } });
    const butun = paket(10, { status: 'draft' }, { bolunmus: true });
    const gitmeyen = pay(2, { status: 'draft' });
    const n = neden({ isEmriId: 10 }, [butun, gitmeyen, pay(1, { machine: 'ORN-IST-2' })]);
    expect(acilmamaIletisi(n, () => 'Örnek torna')).toBe('Bu iş Örnek torna istasyonunda (ORN-IST-2)');
    expect(neden({ isEmriId: 10 }, [butun, gitmeyen, pay(1, { status: 'draft', machine: 'ORN-IST-2' })]).neden).toBe('gonderilmedi');
  });
  it('bitmiş iş: paketi, sonucu ya da yalnız sonucu kalmışsa', () => {
    expect(neden({ isEmriId: 10 }, [paket(10, {}, { bitti: true })]).neden).toBe('bitti');
    expect(neden({ isEmriId: 10 }, [paket(10)], sonuc('tmi-ie-10', 'done')).neden).toBe('bitti');
    expect(neden({ isEmriId: 10 }, [], sonuc('tmi-ie-10', 'done')).neden).toBe('bitti');
    expect(neden({ isEmriId: 10 }, [], sonuc('tmi-ie-10', 'running')).neden).toBe('bilinmiyor');
  });
  it('emir isteğinde bitmemiş ilk adıma bakılır; adım isteği başka adıma kaymaz', () => {
    const p = [paket(20, { machine: 'ORN-IST-3' }), paket(10, { machine: 'ORN-IST-2' })];
    expect(neden({ emirId: 7 }, p)).toEqual({ neden: 'baska-istasyon', istasyon: 'ORN-IST-2' });
    expect(neden({ emirId: 7 }, p, sonuc('tmi-ie-10', 'done'))).toEqual({ neden: 'baska-istasyon', istasyon: 'ORN-IST-3' });
    expect(neden({ isEmriId: 10 }, p, sonuc('tmi-ie-10', 'done')).neden).toBe('bitti');
  });
});
