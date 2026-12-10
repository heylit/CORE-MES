import { describe, expect, it } from 'vitest';
import {
  DIGER, cesitSecenekleri, odemeHatasi, odemeListeleri, odemeMetni, odemeSecimi, vadeGunuOnerisi, yontemSecenekleri, type OdemeSecimi,
} from './odeme-kosulu.ts';

// 4341: çeşit ve yöntem listeleri Ayarlar'dan gelir. Adlar sunucunun ilk listesiyle (D2 göçü) aynı; kimlikler örnektir.
const s = (id: number, tur: 'cesit' | 'yontem', ad: string, vadeli = false, aktif = true) => ({ id, tur, ad, vadeli, aktif, sira: id, surum: 1 });
const L = odemeListeleri([
  s(1, 'cesit', 'Şimdi peşin'), s(2, 'cesit', 'Terminde peşin'), s(3, 'cesit', 'Terminden itibaren', true), s(4, 'cesit', 'Şimdiden itibaren', true),
  s(5, 'cesit', 'Fatura tarihinden itibaren', true, false),
  s(11, 'yontem', 'Açık hesap'), s(12, 'yontem', 'Çek'), s(13, 'yontem', 'Nakit'), s(14, 'yontem', 'Havale / EFT'), s(15, 'yontem', 'Senet', false, false),
]);
const sec = (p: Partial<OdemeSecimi>): OdemeSecimi => ({ cesit: '', sure: '30', birim: 'gun', metin: '', yontem: '', ...p });

describe('4341 ödeme koşulu (Ayarlar listeleriyle)', () => {
  it('seçimden metin yazılır; vadeli çeşitte süre ve birim eklenir; yöntem sona eklenir; boş seçim ve boş "Diğer" null', () => {
    expect(odemeMetni(sec({ cesit: '1' }), L)).toBe('Şimdi peşin');
    expect(odemeMetni(sec({ cesit: '3', sure: '45' }), L)).toBe('Terminden itibaren 45 gün vadeli');
    expect(odemeMetni(sec({ cesit: '4', sure: '2', birim: 'ay', yontem: '12' }), L)).toBe('Şimdiden itibaren 2 ay vadeli, Çek');
    expect(odemeMetni(sec({ cesit: DIGER, metin: ' %50 avans ', yontem: '11' }), L)).toBe('%50 avans, Açık hesap');
    expect(odemeMetni(sec({ yontem: '13' }), L)).toBe('Nakit');
    expect(odemeMetni(sec({}), L)).toBeNull();
    expect(odemeMetni(sec({ cesit: DIGER }), L)).toBeNull();
  });

  it('yazılan metin seçime geri çözülür (pasif seçenek de); listede olmayan metin "Diğer" olarak aynen kalır', () => {
    for (const x of [sec({ cesit: '2', yontem: '14' }), sec({ cesit: '3', sure: '60', yontem: '12' }), sec({ cesit: '5', sure: '90' }), sec({ cesit: '4', sure: '6', birim: 'ay' }), sec({ yontem: '15' }),
      sec({ cesit: DIGER, metin: '%50 avans', yontem: '13' })]) {
      expect(odemeSecimi(odemeMetni(x, L), L)).toEqual(x);
    }
    expect(odemeSecimi('30 gün vadeli', L)).toEqual(sec({ cesit: DIGER, metin: '30 gün vadeli' }));
    // Ay vadesi geri okununca gün olursa yeniden kayıtta ödeme koşulu sessizce değişir.
    const ayli = odemeSecimi('Şimdiden itibaren 2 ay vadeli, Çek', L);
    expect(ayli).toEqual(sec({ cesit: '4', sure: '2', birim: 'ay', yontem: '12' }));
    expect(odemeMetni(ayli, L)).toBe('Şimdiden itibaren 2 ay vadeli, Çek');
    expect(odemeMetni(odemeSecimi('Terminden itibaren 2 AY vadeli', L), L)).toBe('Terminden itibaren 2 ay vadeli');
    expect(odemeSecimi(null, L)).toEqual(sec({}));
  });

  it('3400-4 metinleri ("..., çek ile") okunur ve seçime çözülür; büyük-küçük harf farkı sayılmaz', () => {
    expect(odemeSecimi('Terminden itibaren 30 gün vadeli, çek ile', L)).toEqual(sec({ cesit: '3', sure: '30', yontem: '12' }));
    expect(odemeSecimi('Şimdi peşin, havale / EFT ile', L)).toEqual(sec({ cesit: '1', yontem: '14' }));
    expect(odemeSecimi('Açık hesap', L)).toEqual(sec({ yontem: '11' }));
  });

  it('seçicide yalnız aktifler çıkar, kayıtlı pasif seçim kalır; "Diğer" hep sondadır; aktif seçenek yoksa yalnız "Diğer"', () => {
    expect(cesitSecenekleri(L, '').map((c) => c.baslik)).toEqual(['Şimdi peşin', 'Terminde peşin', 'Terminden itibaren … vadeli', 'Şimdiden itibaren … vadeli', 'Diğer (elle yazılır)']);
    expect(cesitSecenekleri(L, '5').map((c) => c.deger)).toEqual(['1', '2', '3', '4', '5', DIGER]);
    expect(yontemSecenekleri(L, '').map((y) => y.baslik)).toEqual(['Açık hesap', 'Çek', 'Nakit', 'Havale / EFT']);
    expect(yontemSecenekleri(L, '15').map((y) => y.deger)).toEqual(['11', '12', '13', '14', '15']);
    const bos = odemeListeleri([]);
    expect(cesitSecenekleri(bos, '')).toEqual([{ deger: DIGER, baslik: 'Diğer (elle yazılır)' }]);
    expect(yontemSecenekleri(bos, '')).toEqual([]);
    expect(odemeMetni(sec({ cesit: DIGER, metin: 'Elle' }), bos)).toBe('Elle');
  });

  it('vadeli çeşitte süre 1-999 tam sayı; peşinde süre denetlenmez', () => {
    expect(odemeHatasi(sec({ cesit: '3', sure: '0' }), L)).not.toBeNull();
    expect(odemeHatasi(sec({ cesit: '3', sure: '1,5' }), L)).not.toBeNull();
    expect(odemeHatasi(sec({ cesit: '4', sure: '' }), L)).not.toBeNull();
    expect(odemeHatasi(sec({ cesit: '4', sure: '90' }), L)).toBeNull();
    expect(odemeHatasi(sec({ cesit: '1', sure: '' }), L)).toBeNull();
  });

  it('vade günü önerisi yalnız vadeli çeşitte; ay 30 gün, 365 günü aşan öneri yok', () => {
    expect(vadeGunuOnerisi(sec({ cesit: '3', sure: '45' }), L)).toBe('45');
    expect(vadeGunuOnerisi(sec({ cesit: '3', sure: '2', birim: 'ay' }), L)).toBe('60');
    expect(vadeGunuOnerisi(sec({ cesit: '3', sure: '13', birim: 'ay' }), L)).toBeNull();
    expect(vadeGunuOnerisi(sec({ cesit: '1' }), L)).toBeNull();
  });
});
