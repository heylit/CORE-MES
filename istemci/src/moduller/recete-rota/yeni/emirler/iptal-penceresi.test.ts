import { describe, expect, it } from 'vitest';
import { besleyenUyarisi, iptalBilgileri, talepMetni, talepUyarisi, turMetni } from './IptalPenceresi.tsx';

describe('3576 iptal penceresi metinleri', () => {
  it('tür: parti, kol aralığı, birleşmesi olmayan kol; op bilinmiyorsa uydurulmaz', () => {
    expect(turMetni({ tur: 'parti', baslangicOpNo: 10, birlesmeOpNo: null })).toBe('Parti');
    expect(turMetni({ tur: 'kol', baslangicOpNo: 20, birlesmeOpNo: 40 })).toBe('Kol (OP 20→40)');
    expect(turMetni({ tur: 'kol', baslangicOpNo: 20, birlesmeOpNo: null })).toBe('Kol (OP 20→son)');
    expect(turMetni({ tur: 'kol', baslangicOpNo: null, birlesmeOpNo: null })).toBe('Kol');
  });
  it('satın alma uyarısı: yoksa yazılmaz, ilk üç talep ve fazlası sayıyla', () => {
    const t = (n: number) => ({ id: `kimlik-${String(n)}`, no: `ST-${String(n)}` });
    expect(talepUyarisi([])).toBeNull();
    expect(talepMetni(talepUyarisi([t(1)])!)).toContain('1 açık satın alma talebi emirle kapatılamaz (ST-1)');
    expect(talepMetni(talepUyarisi([t(1), t(2), t(3), t(4), t(5)])!)).toContain('(ST-1, ST-2, ST-3 +2 talep)');
    expect(talepMetni(talepUyarisi([t(1)])!)).toContain('(ST-1): teklif aşamasına geçmiş ya da bu emre bağlı olmayan kalemi var. Açık kalır, satın alma karar verir.');
    expect(talepMetni(talepUyarisi([t(1)])!, true)).toBe('Bu emre bağlı 1 açık satın alma talebi var (ST-1).');
  });
  it('bilgi satırları: hazırlık görevi yoksa o satır yazılmaz', () => {
    const o = { surum: 1, altEmirler: [], hazirlikGorevi: 0, satinAlmaTalepleri: [], engel: null };
    expect(iptalBilgileri(o)).toHaveLength(1);
    expect(iptalBilgileri({ ...o, hazirlikGorevi: 2 })).toContain('Bu emirlerin 2 hazırlık görevi kapanır.');
  });
  it('4309 D2b: besleyen alt parça emri uyarısı yalnız açık olanları sayar; yoksa ya da okunamadıysa yazılmaz', () => {
    const a = (emirNo: string, durum: string) => ({ id: 1, emirNo, durum, dugum: '0.1.1' });
    expect(besleyenUyarisi(undefined)).toBeNull();
    expect(besleyenUyarisi([a('ORN-1', 'iptal'), a('ORN-2', 'bitti')])).toBeNull();
    expect(besleyenUyarisi([a('ORN-1', 'basladi'), a('ORN-2', 'bitti')])).toBe('Bu emri besleyen 1 açık alt parça emri var: ORN-1. Alt parça emirleri iptal edilmez; gerekirse tek tek iptal edin.');
  });
});
