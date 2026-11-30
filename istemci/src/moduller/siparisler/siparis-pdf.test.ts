import { describe, expect, it, vi } from 'vitest';
import { belgePdf } from '../../ortak/pdf/index.ts';
import { siparisBelgesi, siparisDosyaAdi, type KagitVerisi } from './siparis-pdf.ts';

vi.mock('../../ortak/pdf/yazi-tipi.ts', () => ({ yaziTipleriniYukle: () => Promise.resolve('yerlesik') }));

const VERI: KagitVerisi = {
  no: 'SS-2026-0007', firma: 'ORN Musteri A', musteriSiparisNo: 'ORN-PO-1', siparisTarihi: '2026-11-30', termin: '2026-12-20',
  paraBirimi: 'try', kdvOrani: '20', odemeKosulu: 'Havale', odemeVadesiGun: '30', aciklama: '',
  kalemler: [
    { kod: 'ORN-001', ad: 'Deneme mil', miktar: '1200', birim: 'adet', birimFiyat: '1234,5', termin: null, aciklama: 'Rev B' },
    { kod: null, ad: 'Deneme burç', miktar: '4', birim: null, birimFiyat: '', termin: '2026-12-10', aciklama: '' },
  ],
  ozet: { kalemSayisi: 2, fiyatsiz: 1, araToplam: '12345.00', kdvTutari: '2469.00', genelToplam: '14814.00' },
  fiyatGorur: true,
};

describe('Sipariş PDF belgesi (3903-3)', () => {
  it('bilgi, kalem tablosu toplamlarla, koşullar ve imzalar; kalem termini yoksa sipariş termini', () => {
    const b = siparisBelgesi(VERI);
    expect(b.baslik).toBe('Satış siparişi');
    expect(b.altBaslik).toBe('SS-2026-0007 · ORN Musteri A');
    expect(b.bilgiler).toContainEqual({ etiket: 'Müşteri sipariş no', deger: 'ORN-PO-1' });
    expect(b.bilgiler).toContainEqual({ etiket: 'Para birimi', deger: 'TRY' });
    const tablo = b.bolumler.find((x) => x.tur === 'tablo');
    if (tablo?.tur !== 'tablo') throw new Error('tablo yok');
    expect(tablo.sutunlar.map((s) => s.baslik)).toEqual(['#', 'Kod', 'Açıklama', 'Miktar', 'Birim', 'Termin', 'Birim fiyat', 'Tutar (TRY)']);
    expect(tablo.satirlar[0]).toEqual(['1', 'ORN-001', 'Deneme mil · Rev B', '1.200', 'adet', '20.12.2026', '1.234,50', '1.481.400,00']);
    expect(tablo.satirlar[1]?.[5]).toBe('10.12.2026');
    expect(tablo.satirlar[1]?.[6]).toBe('—');
    expect(tablo.toplamlar?.at(-1)).toEqual({ etiket: 'Genel toplam', deger: '14.814,00 TRY' });
    const liste = b.bolumler.find((x) => x.tur === 'liste');
    expect(liste?.tur === 'liste' ? liste.satirlar : []).toEqual([{ etiket: 'Ödeme koşulu', deger: 'Havale' }, { etiket: 'Ödeme vadesi', deger: '30 gün' }]);
    expect(b.bolumler).toContainEqual({ tur: 'paragraf', metin: '1 kalem fiyatsız; toplama girmedi.' });
    expect(b.imzalar).toEqual(['Hazırlayan', 'Onaylayan']);
    expect(siparisDosyaAdi(VERI)).toBe('Satış siparişi SS-2026-0007');
  });

  it('birim fiyat tutarlarla aynı biçimde: binlik ayraçlı, kuruş altı kesilmez; okunamayan metin olduğu gibi', () => {
    const fiyat = (birimFiyat: string) => {
      const t = siparisBelgesi({ ...VERI, kalemler: [{ ...VERI.kalemler[0]!, birimFiyat }] }).bolumler.find((x) => x.tur === 'tablo');
      return t?.tur === 'tablo' ? t.satirlar[0]?.[6] : undefined;
    };
    expect(fiyat('18.40')).toBe('18,40');
    expect(fiyat('0,1255')).toBe('0,1255');
    expect(fiyat('1.250')).toBe('1.250');
    expect(fiyat('abc')).toBe('abc');
  });

  it('fiyat yetkisi olmayanda fiyat, tutar, toplam ve vade yok; kayıtsız taslakta numara "Taslak"', () => {
    const b = siparisBelgesi({ ...VERI, no: null, fiyatGorur: false });
    expect(b.altBaslik).toBe('Taslak · ORN Musteri A');
    const tablo = b.bolumler.find((x) => x.tur === 'tablo');
    if (tablo?.tur !== 'tablo') throw new Error('tablo yok');
    expect(tablo.sutunlar.map((s) => s.baslik)).not.toContain('Birim fiyat');
    expect(tablo.satirlar[0]).toHaveLength(6);
    expect(tablo.toplamlar).toEqual([]);
    expect(JSON.stringify(b)).not.toContain('Ödeme vadesi');
    expect(JSON.stringify(b)).not.toContain('fiyatsız');
    expect(siparisDosyaAdi({ ...VERI, no: null })).toBe('Satış siparişi taslak');
  });

  it('belge A4 PDF olarak basılır', async () => {
    const veri = await belgePdf(siparisBelgesi(VERI), 'yerlesik');
    expect(new TextDecoder().decode(veri.slice(0, 5))).toBe('%PDF-');
  });
});
