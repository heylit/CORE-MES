import { describe, expect, it } from 'vitest';
import { FILTRESIZ, filtreCipleri, filtreOku, filtreYaz, gosterSec, type EmirFiltresi } from './filtre.ts';

// 5655: süzgeç adrestedir; emirden Geri aynı listeyi açar.
const oku = (sorgu: string, bekleyen = true) => filtreOku(new URLSearchParams(sorgu), bekleyen);
const yaz = (f: EmirFiltresi, once = '') => decodeURIComponent(filtreYaz(new URLSearchParams(once), f).toString());
const DOLU: EmirFiltresi = {
  goster: 'bekleyen', durum: 'planli', isaretler: ['beklemede', 'parca-kalmadi'], adim: { statu: 'malzeme', yalnizElle: true, yalnizSorunlu: false, yalnizHazirlikEksik: true },
};

describe('Emir listesinin süzgeci', () => {
  it('yazılan süzgeç adresten aynen okunur; boş süzgeç adrese hiçbir şey yazmaz', () => {
    expect(yaz(DOLU)).toBe('gorunum=bekleyen&cip=planli,beklemede,parca-kalmadi&adim=malzeme&adim-isareti=elle,eksik');
    expect(oku(yaz(DOLU))).toEqual(DOLU);
    expect([yaz(FILTRESIZ), oku('')]).toEqual(['', FILTRESIZ]);
  });
  it('süzgeç değişince sayfa başa döner, arama ve öteki adres değerleri kalır', () => {
    expect(yaz({ ...FILTRESIZ, durum: 'basladi' }, 'ara=ORN&sayfa=3&cip=planli&yeni=1')).toBe('ara=ORN&yeni=1&cip=basladi');
  });
  it('tanınmayan değer yok sayılır; yetkisi olmayana bekleyenler açılmaz; biten listede yalnız biten durumu süzer', () => {
    expect(oku('gorunum=x&cip=x,planli&adim=constructor&adim-isareti=x')).toEqual({ ...FILTRESIZ, durum: 'planli' });
    expect(oku('gorunum=bekleyen', false).goster).toBe('acik');
    expect(oku('gorunum=bitenler&cip=iptal,beklemede&adim=malzeme')).toEqual({ ...FILTRESIZ, goster: 'bitenler', durum: 'iptal' });
    expect(oku('cip=iptal').durum, 'biten durumu açık listede yoktur').toBe('');
  });
  it('açık ile bekleyen arasında süzgeç taşınır, bitenlere geçince ve dönünce taşınmaz', () => {
    expect(gosterSec(DOLU, 'acik')).toEqual({ ...DOLU, goster: 'acik' });
    expect(gosterSec(DOLU, 'bitenler')).toEqual({ ...FILTRESIZ, goster: 'bitenler' });
    expect(gosterSec({ ...FILTRESIZ, goster: 'bitenler', durum: 'iptal' }, 'acik')).toEqual(FILTRESIZ);
  });
  it('seçilen her süzgeç bir çiptir ve yalnız kendini kaldırır', () => {
    const cipler = filtreCipleri(DOLU);
    expect(cipler.map((c) => c.baslik)).toEqual(['Bekleyen işi olan', 'Planlı', 'Beklemede', 'Parça kalmadı', 'Adım: Malzeme bekliyor', 'Elle durumu olan adım', 'Hazırlığı eksik adım']);
    for (const c of cipler) expect(filtreCipleri(c.kalan).map((x) => x.anahtar), c.baslik).toEqual(cipler.map((x) => x.anahtar).filter((x) => x !== c.anahtar));
  });
});
