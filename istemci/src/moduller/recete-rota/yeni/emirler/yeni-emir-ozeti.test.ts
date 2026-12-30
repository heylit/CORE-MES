import { describe, expect, it } from 'vitest';
import { bolmeMetni, yeniEmirHatalari, yeniEmirOzeti, type YeniEmirOzetBilgisi } from './yeni-emir-ozeti.ts';

// Yeni üretim emri formunun denetimi ve özeti (5691). Veriler uydurmadır.
const TAMAM = { urun: '11', projeEksik: false, satirEksik: false, miktar: '5', adet: 5, baslangic: '2030-01-15', teslim: '2030-02-01' };
const BILGI: YeniEmirOzetBilgisi = {
  urunKodu: 'MM-ORN-1', tur: 'Seri', turKaynagi: 'varsayılan', rota: { metin: 'Standart · Rota A', kaynagi: 'tek rota' },
  proje: { kod: 'ORN-P-1', zorunlu: true, kaynagi: null }, satir: { metin: 'ORN-SS-1 / 1', kaynagi: null },
  miktar: '1250', adet: 1250, miktarKaynagi: 'siparişten', baslangic: '2030-01-15', baslangicKaynagi: 'varsayılan', teslim: '2030-02-01', teslimKaynagi: 'siparişten',
  bolme: { metin: 'Tek emir', kaynagi: 'varsayılan' }, hatalar: {}, denendi: false, kapaliNedeni: null,
};
const satir = (x: YeniEmirOzetBilgisi, ad: string) => yeniEmirOzeti(x).satirlar.find((s) => s.ad === ad);

describe('yeni emir formunun denetimi', () => {
  it('eksik ve hatalı alanların hepsini birden verir; tamamsa boştur', () => {
    expect(yeniEmirHatalari(TAMAM)).toEqual({});
    expect(yeniEmirHatalari({ urun: '', projeEksik: true, satirEksik: false, miktar: ' ', adet: null, baslangic: '', teslim: '' })).toEqual({
      urun: 'Ürün seçin.', proje: 'Proje seçin.', miktar: 'Miktarı girin.', baslangic: 'Başlangıç tarihini girin.', teslim: 'Teslim tarihini girin.',
    });
    expect(yeniEmirHatalari({ ...TAMAM, satirEksik: true })).toEqual({ satir: 'Sipariş satırını seçin.' });
  });
  it('miktar pozitif tam sayıdır', () => {
    const miktar = (metin: string, adet: number | null) => yeniEmirHatalari({ ...TAMAM, miktar: metin, adet }).miktar;
    expect([miktar('0', 0), miktar('abc', null), miktar('2,5', 2.5), miktar('1', 1)])
      .toEqual(['Miktar sıfırdan büyük olmalı.', 'Miktar sıfırdan büyük olmalı.', 'Miktar tam sayı olmalı.', undefined]);
  });
});

describe('yeni emir formunun özeti', () => {
  it('kişinin yazdığı ile formun getirdiği ayrılır; sonuç kod ve adettir', () => {
    const o = yeniEmirOzeti(BILGI);
    expect([o.sonuc, o.not]).toEqual(['MM-ORN-1 · 1.250 adet', undefined]);
    expect(satir(BILGI, 'Miktar')).toMatchObject({ deger: '1.250', varsayilan: 'siparişten' });
    expect(satir({ ...BILGI, miktarKaynagi: null }, 'Miktar')).not.toHaveProperty('varsayilan');
  });
  it('dolu ama yanlış miktar eksik sayılmaz, tik almaz, sonuca yazılmaz', () => {
    const x = { ...BILGI, miktar: '2,5', adet: 2.5, miktarKaynagi: null, hatalar: { miktar: 'Miktar tam sayı olmalı.' } };
    expect(satir(x, 'Miktar')).toMatchObject({ deger: '2,5', varsayilan: 'hatalı' });
    expect([yeniEmirOzeti(x).sonuc, yeniEmirOzeti(x).not]).toEqual(['MM-ORN-1', undefined]);
  });
  it('istenip istenmediği bilinmeyen proje eksik sayılmaz; kapalı düğmenin nedeni eksiklerin yerine yazar', () => {
    const bos = { ...BILGI, urunKodu: null, miktar: '', adet: null, proje: { kod: null, zorunlu: false, kaynagi: null } };
    expect([yeniEmirOzeti(bos).sonuc, yeniEmirOzeti(bos).not]).toEqual(['Henüz boş', 'Eksik: ürün, miktar']);
    expect(yeniEmirOzeti({ ...bos, proje: { ...bos.proje, zorunlu: true }, denendi: true }).not).toBe('Gönderilmedi: ürün, proje, miktar');
    expect(yeniEmirOzeti({ ...bos, kapaliNedeni: 'Ürünün açık projesi yok' }).not).toBe('Ürünün açık projesi yok');
  });
  it('bölme metni gidecek olanı söyler', () => {
    expect([bolmeMetni(true, { tur: 'parti', partiler: ['1'] }), bolmeMetni(false, { tur: 'tek', partiler: ['', ''] }), bolmeMetni(false, { tur: 'kol', partiler: [] }),
      bolmeMetni(false, { tur: 'parti', partiler: ['', ''] }), bolmeMetni(false, { tur: 'parti', partiler: ['4', '', '6'] })])
      .toEqual(['Çok katmanlı', 'Tek emir', 'Kol ayrılır', 'Partilere bölünür', '2 parti']);
  });
});
