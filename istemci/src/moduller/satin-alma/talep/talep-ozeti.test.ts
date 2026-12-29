import { describe, expect, it } from 'vitest';
import { talepOzeti } from './talep-ozeti.ts';

const g = {
  baslik: 'Malzeme talebi', kategori: 'URT', kategoriEksik: false, talepBasligi: null, tarih: '', emir: '', proje: { ad: 'ORN-PRJ', eksik: false, kaynak: null },
  kalem: 1, eksikKalem: 0, cizim: 0, denendi: false,
};
const satir = (o: ReturnType<typeof talepOzeti>, git: string) => o.satirlar.find((x) => x.git === git);

describe('talepOzeti', () => {
  it('eksiği olmayan talepte not yoktur; boş isteğe bağlı alan eksik sayılmaz', () => {
    const o = talepOzeti(g);
    expect(o.not).toBeUndefined();
    expect(o.sonuc).toBe('1 kalem');
    expect(satir(o, 'tarih')?.deger).toBeNull();
    expect(o.satirlar.filter((x) => x.zorunlu === true && x.deger === null)).toEqual([]);
  });

  it('eksikleri adıyla sayar; gönderim denendiyse gönderilmediğini de söyler', () => {
    const eksik = { ...g, kategori: '', kategoriEksik: true, talepBasligi: ' ', proje: { ad: null, eksik: true, kaynak: null }, kalem: 3, eksikKalem: 2 };
    expect(talepOzeti(eksik).not).toBe('Eksik: kategori, başlık, proje, kalemler');
    expect(talepOzeti({ ...eksik, denendi: true }).not).toBe('Gönderilmedi. Eksik: kategori, başlık, proje, kalemler');
    expect(satir(talepOzeti(eksik), 'kalemler')).toMatchObject({ ad: 'Kalemler (1/3 tamam)', deger: null });
  });

  it('formda olmayan alanın satırı yoktur; kendiliğinden gelen projenin kaynağı yazar', () => {
    const o = talepOzeti({ ...g, emir: null, proje: null, cizim: null });
    expect(o.satirlar.map((x) => x.git)).toEqual(['kategori', 'tarih', 'kalemler']);
    expect(satir(talepOzeti({ ...g, proje: { ad: 'ORN-PRJ', eksik: false, kaynak: 'emirden' } }), 'proje')).toMatchObject({ deger: 'ORN-PRJ', varsayilan: 'emirden' });
  });
});
