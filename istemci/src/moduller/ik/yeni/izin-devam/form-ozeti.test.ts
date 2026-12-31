import { describe, expect, it } from 'vitest';
import { kutuMetni } from '../ortak/sayi-kutusu.ts';
import type { Izin } from '../tipler.ts';
import { devamOzetSatirlari, gunHatasi, izinOzeti, kayittanSonraKalan, saatHatasi } from './form-ozeti.ts';

const izin = (o: Partial<Izin>): Izin => ({ id: 'l1', kind: 'leave', empId: 'e1', tur: 'Yıllık izin', baslangic: '2026-12-07', bitis: '2026-12-11', gun: 5, durum: 'Beklemede', ...o }) as Izin;
const ozet = (k: Izin, h: Record<string, string> = {}, kalan: number | null = 10, sonra: number | null = 5) => izinOzeti(k, h, { calisan: 'Deneme Kişi', tarih: (t) => t ?? '', kalan, sonra });
const satir = (o: ReturnType<typeof izinOzeti>, ad: string) => o.satirlar.find((x) => x.ad === ad);

describe('izin ve devam formunun kutuları ve özeti (5502)', () => {
  it('gün: boşta giden güne bakılır; harf, belirsiz nokta, sıfır ve eksi durur', () => {
    expect([gunHatasi('', 5), gunHatasi('', null), gunHatasi('2,5', 2.5), gunHatasi('2.5', 2.5)]).toEqual([null, null, null, null]);
    expect([gunHatasi('abc', Number.NaN), gunHatasi('1.250', Number.NaN), gunHatasi('2 5', 25)]).toEqual(['Örnek: 2,5', 'Nokta belirsiz: 1000 ya da 1,5 gibi yazın.', 'Örnek: 2,5']);
    for (const [m, g] of [['0', 0], ['-2', -2], ['', 0]] as const) expect(gunHatasi(m, g), m).toBe('Gün sıfırdan büyük olmalı.');
  });

  it('süre: boş ve sıfır geçer; harf ve eksi durur; kayıtlı sayı kutuya virgülle yazılır', () => {
    expect([saatHatasi(''), saatHatasi('0'), saatHatasi('2,5'), saatHatasi('x'), saatHatasi('2 5'), saatHatasi('-1')]).toEqual([null, null, null, 'Örnek: 2,5', 'Örnek: 2,5', 'Süre eksi olamaz.']);
    expect([kutuMetni(2.125), kutuMetni(0), kutuMetni(undefined)]).toEqual(['2,125', '0', '']);
  });

  it('sonra kalan: onaylı izin bakiyeden düşmüştür, iptalde günü geri gelir', () => {
    const onayli = izin({ durum: 'Onaylandı' });
    expect(kayittanSonraKalan(onayli, onayli, 7)).toBe(7);
    expect(kayittanSonraKalan(izin({ durum: 'İptal' }), onayli, 7)).toBe(12);
    expect(kayittanSonraKalan(izin({}), null, 7)).toBe(2);
    expect(kayittanSonraKalan(izin({}), null, 3)).toBe(-2);
    expect(kayittanSonraKalan(onayli, onayli, 0)).toBe(0);
    for (const k of [izin({ durum: 'Reddedildi' }), izin({ durum: 'İptal' }), izin({ tur: 'Mazeret izni' })]) expect(kayittanSonraKalan(k, izin({}), 7), k.tur).toBeNull();
  });

  it('izin özeti kaydedilecek günü yazar; aşan kalan kırmızıdır; bakiye bilinmiyorsa satırı yoktur', () => {
    const o = ozet(izin({ gun: 2.5 }), {}, 3, -2);
    expect(o.sonuc).toBe('2,5 gün');
    expect(satir(o, 'Tarih')?.deger).toBe('2026-12-07 – 2026-12-11');
    expect(satir(o, 'Sonra kalan')).toMatchObject({ deger: '-2 gün', yon: 'artis' });
    expect(satir(ozet(izin({})), 'Sonra kalan')?.yon).toBe('ayni');
    expect([satir(ozet(izin({}), {}, null, null), 'Kalan'), satir(ozet(izin({ tur: 'Mazeret izni' })), 'Kalan')]).toEqual([undefined, undefined]);
  });

  it('izin özetinde hatalı alan eksik sayılır; tarih satırı hatalı kutuya götürür', () => {
    const { gun: _gun, bitis: _bitis, ...yarim } = izin({ empId: '' });
    const o = izinOzeti(yarim as Izin, { empId: 'x', bitis: 'x' }, { calisan: null, tarih: (t) => t ?? '', kalan: null, sonra: null });
    expect(o.sonuc).toBe('Tarih seçilmedi');
    expect(o.satirlar.filter((x) => x.zorunlu && x.deger === null).map((x) => [x.ad, x.git])).toEqual([['Çalışan', 'empId'], ['Tarih', 'bitis']]);
    expect(satir(ozet(izin({}), { baslangic: 'çakışan izin' }), 'Tarih')).toMatchObject({ deger: null, git: 'baslangic' });
    expect(ozet(izin({ gun: Number.NaN }), { gun: 'x' }).sonuc).toBe('Gün okunamadı');
  });

  it('devam özeti yazılmayan süreye sıfır demez', () => {
    const d = { tarih: '2026-10-05', tur: 'Fazla mesai', saat: '', onay: 'Onaylandı' }, o = (saat: string, h = {}) => devamOzetSatirlari({ ...d, saat }, h, 'Deneme Kişi', (t) => t);
    expect([o('').sonuc, o('0').sonuc, o('2,5').sonuc, o('x', { saat: 'x' }).sonuc]).toEqual(['Süre yazılmadı', '0 saat', '2,5 saat', 'Süre okunamadı']);
    expect(o('').satirlar.filter((x) => x.zorunlu && x.deger === null)).toEqual([]);
    expect(o('x', { saat: 'x' }).satirlar.find((x) => x.ad === 'Süre')).toMatchObject({ zorunlu: true, deger: null });
  });
});
