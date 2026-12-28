import { describe, expect, it } from 'vitest';
import type { Ayar } from '#paylasilan/sozlesme/ayarlar.ts';
import type { EpostaDurumuCevabi } from '#paylasilan/sozlesme/bildirim-eposta.ts';
import { birim, bosAnlami, degerYazisi, degistirilmisMi, kisaAd, ozetle, type AyarDegeri } from './ayar-yazisi.ts';
import { onayMetni } from './onay-metinleri.ts';

const sayi = (deger: number | null, ek: object = {}): Ayar => ({ anahtar: 'a.b', baslik: 'Deneme', aciklama: 'A', tur: 'sayi', deger, enAz: 0, enCok: 100, ondalik: 2, ...ek }) as Ayar;
const metin = (deger: string | null, ek: object = {}): Ayar => ({ anahtar: 'a.b', baslik: 'Deneme', aciklama: 'A', tur: 'metin', deger, enUzun: 100, ...ek }) as Ayar;

describe('satırın yazısı', () => {
  it('konunun söylediği önek ve birim adda yinelenmez', () => {
    expect(kisaAd({ anahtar: 'arkon.anomali-x', baslik: 'Anomali: giriş yok (dakika)', tur: 'sayi' })).toBe('Giriş yok');
    expect(birim({ baslik: 'Anomali: giriş yok (dakika)', tur: 'sayi' })).toBe('dakika');
    expect(birim({ baslik: 'Oran (yüzde)', tur: 'sayi' })).toBe('%');
    expect(birim({ baslik: 'Not (dakika)', tur: 'metin' })).toBeNull();
    expect(kisaAd({ anahtar: 'logo.baglanti', baslik: 'Logo bağlantısı', tur: 'boolean' })).toBe('Logo bağlantısı');
  });

  it('açıklamanın ilk cümlesi kısadır; ayraç içi nokta cümle bitirmez; "Dikkat:" cümlesi ayrıca döner', () => {
    expect(ozetle('İlk cümle burada biter artık. İkinci cümle.')).toEqual({ kisa: 'İlk cümle burada biter artık.', dikkat: null, uzun: true });
    expect(ozetle('Sayaç sınırı aşılınca (örnek. Beş kez) uyarır. Gerisi.').kisa).toBe('Sayaç sınırı aşılınca (örnek. Beş kez) uyarır.');
    expect(ozetle('Bu ayar gönderimi açar ve kapatır. Ara cümle. Dikkat: geri alınmaz. Son.').dikkat).toBe('Dikkat: geri alınmaz.');
    expect(bosAnlami('Oran. Boş bırakılırsa hesaplanmaz. Son.')).toBe('Boş bırakılırsa hesaplanmaz.');
    expect(bosAnlami('Oran.')).toBeNull();
  });

  it('değer yazısı: boş uydurulmaz, birim ve seçenek adı yazar', () => {
    expect(degerYazisi(sayi(null))).toBe('Boş');
    expect(degerYazisi(sayi(18.5, { baslik: 'Oran (yüzde)' }))).toBe('%18,5');
    expect(degerYazisi({ anahtar: 'a.b', baslik: 'S', aciklama: 'A', tur: 'secim', deger: 'x', secenekler: [{ deger: 'x', etiket: 'Durdur' }] })).toBe('Durdur');
  });
});

// Test E7: kişi için aynı olan değer değiştirilmiş sayılmaz.
describe('değiştirilmiş mi', () => {
  it.each<[string, Ayar, AyarDegeri, boolean]>([
    ['aynı sayı', sayi(4), 4, false], ['farklı sayı', sayi(5), 4, true], ['boş ile hiç yazılmamış', metin(''), null, false], ['boşluk', metin(' ORN  A '), 'ORN A', false],
    ['sırası farklı liste', metin('10.1.0.0/16, 10.0.0.0/16', { bicim: 'ag-araligi' }), '10.0.0.0/16,10.1.0.0/16', false],
    ['sırası farklı düz metin', metin('b, a'), 'a, b', true], ['silinen değer', sayi(null), 4, true],
  ])('%s', (_ad, ayar, varsayilan, beklenen) => { expect(degistirilmisMi(Object.assign({ varsayilan }, ayar))).toBe(beklenen); });

  it('okunamayan kayıt hep sayılır; varsayılanı bilinmeyen ayar sayılmaz', () => {
    expect(degistirilmisMi({ ...sayi(null), gecersiz: true } as Ayar)).toBe(true);
    expect(degistirilmisMi(sayi(5))).toBe(false);
  });
});

describe('onay isteyen değişiklikler (Risk K3)', () => {
  const durum = { ortam: 'hazir', kip: 'dis-servis', kuyrukta: 3 } as EpostaDurumuCevabi;
  const oku = (d: Record<string, AyarDegeri>) => (a: string) => d[a] ?? null;

  it('haritada olmayan ayar onay istemez', () => {
    expect(onayMetni('logo.baglanti', true, { oku: oku({}), durum })).toBeNull();
  });

  it('e-postayı açmak, dış servise geçmek ve ayrıntıyı dışarı açmak sorar; kapatmak sormaz', () => {
    expect(onayMetni('bildirim.eposta', true, { oku: oku({}), durum })).toContain('kuyruktaki 3 e-posta Dış posta servisi üzerinden hemen gidecek');
    expect(onayMetni('bildirim.eposta', false, { oku: oku({}), durum })).toBeNull();
    // Durum okunamadıysa sayı uydurulmaz ama onay yine sorulur.
    expect(onayMetni('bildirim.eposta', true, { oku: oku({}), durum: null })).toBe('Gönderimi aç: kuyrukta bekleyen e-postalar hemen gidecek.');
    expect(onayMetni('bildirim.eposta-kipi', 'dis-servis', { oku: oku({ 'bildirim.eposta-kipi': 'ic-sunucu', 'bildirim.eposta': true }), durum })).toContain('kuyruktaki 3 e-posta da bu yoldan gider');
    expect(onayMetni('bildirim.eposta-kipi', 'dis-servis', { oku: oku({ 'bildirim.eposta-kipi': 'dis-servis' }), durum })).toBeNull();
    expect(onayMetni('bildirim.eposta-dis-ayrinti', true, { oku: oku({}), durum })).toMatch(/firma dışındaki sunucudan geçecek/);
    expect(onayMetni('bildirim.eposta-dis-ayrinti', false, { oku: oku({}), durum })).toBeNull();
  });
});
