import { afterEach, describe, expect, it } from 'vitest';
import { cihazKaydiniCoz, cihazYazicisiKaydet, eskiKayittan, gecisiGordu, gecistenKalanlar, kayitYazicisi, olcuYazicilari, olcuYazicisiKaydet, tasarimAnahtari, turOlcusu, turOlcusuKaydet, turunOlculeri } from './cihaz-yazicisi.ts';

const DEPO = { yaziciId: 3, yaziciAd: 'ORN Depo', baglanti: 'ag' as const };
const ESKI = 'coremes.etiket-merkezi.cihaz-yazicisi';
const eski = (yaziciId: number, yaziciAd: string, sablonAnahtar: string, ek: object = {}) => ({ yaziciId, yaziciAd, sablonAnahtar, sablonAd: sablonAnahtar, ...ek });

afterEach(() => { localStorage.clear(); });

describe('ölçü başına cihaz yazıcısı (4871)', () => {
  it('bir ölçünün yazıcısı o ölçüdeki bütün türlere yarar; her tür kendi tasarımıyla basılır', () => {
    expect(kayitYazicisi('teslim')).toBeNull();
    olcuYazicisiKaydet('100x100', DEPO);
    expect(kayitYazicisi('teslim')).toEqual({ ...DEPO, sablonAnahtar: 'teslim-100x100', sablonAd: '100x100' });
    expect(kayitYazicisi('mal-kabul')?.sablonAnahtar).toBe('malzeme-etiketi-100x100');
    expect(kayitYazicisi('malzeme-karti')?.sablonAnahtar).toBe('teslim-100x100');
    expect(kayitYazicisi('refakat-partisi'), 'refakat kartı 100x150').toBeNull();
    olcuYazicisiKaydet('100x100', null);
    expect(kayitYazicisi('teslim')).toBeNull();
  });

  it('tür asıl ölçüsünde yazıcı yoksa yazıcısı olan ölçüye, kişi seçtiyse seçtiğine basılır', () => {
    olcuYazicisiKaydet('100x50', DEPO);
    expect(turOlcusu('teslim')).toBe('100x50');
    olcuYazicisiKaydet('100x100', { ...DEPO, yaziciId: 4 });
    expect(turOlcusu('teslim')).toBe('100x100');
    turOlcusuKaydet('teslim', '100x50');
    expect(kayitYazicisi('teslim')).toMatchObject({ yaziciId: 3, sablonAnahtar: 'teslim-100x50' });
    olcuYazicisiKaydet('100x50', null);
    expect(turOlcusu('teslim'), 'yazıcısı kalkan ölçüde takılmaz').toBe('100x100');
    expect(turunOlculeri('konum')).toEqual(['100x100', '100x50', '50x25']);
    expect(tasarimAnahtari('refakat', '100x100')).toBeNull();
  });

  it('komut dosyası ve Windows yazdırma olay ekranında kendiliğinden kullanılmaz', () => {
    olcuYazicisiKaydet('100x100', { ...DEPO, baglanti: 'dosya' });
    expect(kayitYazicisi('teslim')).toBeNull();
    olcuYazicisiKaydet('100x100', { yaziciId: null, yaziciAd: 'Bu bilgisayar (Windows)', baglanti: 'tarayici' });
    expect(kayitYazicisi('teslim')).toBeNull();
    expect(olcuYazicilari()['100x100']?.baglanti).toBe('tarayici');
  });

  it('A4 kâğıt yalnız Windows yazdırmada ve dizilebilen ölçüde geçerlidir; rulo ölçüsüyle birlikte tutulmaz', () => {
    const y = (ek: object) => ({ yaziciId: null, yaziciAd: 'Bu bilgisayar', baglanti: 'tarayici', kagit: 'a4', ...ek });
    const coz = (olcu: string, k: object) => cihazKaydiniCoz(JSON.stringify({ yazicilar: { [olcu]: k } }))?.yazicilar;
    expect(coz('100x100', y({}))).toEqual({ '100x100': y({}) });
    expect(coz('100x100', y({ olcu: { genislik: 80, yukseklik: 60 } }))).toEqual({ '100x100': y({}) });
    expect(coz('100x150', y({}))?.['100x150']).not.toHaveProperty('kagit');
    expect(coz('100x100', y({ yaziciId: 3, baglanti: 'ag' }))?.['100x100']).not.toHaveProperty('kagit');
  });

  it('takılı rulo ölçüsü olay ekranına da gider', () => {
    olcuYazicisiKaydet('100x100', { ...DEPO, olcu: { genislik: 100, yukseklik: 98 } });
    expect(kayitYazicisi('teslim')?.olcu).toEqual({ genislik: 100, yukseklik: 98 });
  });

  it('tek tür kaydı tasarımın ölçüsüne yazılır; bilinmeyen tasarım yazılmaz', () => {
    cihazYazicisiKaydet('teslim', eski(5, 'ORN Usta', 'teslim-100x50', { baglanti: 'usb' }));
    expect(kayitYazicisi('teslim')).toMatchObject({ yaziciId: 5, baglanti: 'usb', sablonAnahtar: 'teslim-100x50' });
    cihazYazicisiKaydet('lot', eski(6, 'ORN X', 'lot-60x60'));
    expect(Object.keys(olcuYazicilari())).toEqual(['100x50']);
    cihazYazicisiKaydet('teslim', null);
    expect(kayitYazicisi('teslim')).toBeNull();
  });

  it('bozuk kayıt yok sayılır', () => {
    for (const ham of [null, '{bozuk', '[]', '3']) expect(cihazKaydiniCoz(ham)).toBeNull();
    expect(cihazKaydiniCoz(JSON.stringify({ yazicilar: { '9x9': DEPO, '100x50': { ...DEPO, yaziciId: 0 }, '50x25': { ...DEPO, baglanti: 'x' }, '100x75': { ...DEPO, olcu: { genislik: 1, yukseklik: 2 } }, '100x100': DEPO }, turOlcusu: { teslim: '100x150', lot: '100x50', yok: '100x50' } })))
      .toEqual({ yazicilar: { '100x100': DEPO }, turOlcusu: { lot: '100x50' }, gecis: [] });
  });
});

describe('eski (tür başına) kayıttan geçiş', () => {
  it('aynı ölçüde farklı yazıcıda teslim etiketininki kalır, bırakılan bir kez söylenir', () => {
    localStorage.setItem(ESKI, JSON.stringify({ lot: eski(4, 'ORN Depo', 'lot-100x100'), teslim: eski(3, 'ORN Usta', 'teslim-100x100'), konum: eski(7, 'ORN Raf', 'konum-50x25') }));
    expect(kayitYazicisi('teslim')?.yaziciId).toBe(3);
    expect(kayitYazicisi('lot')).toMatchObject({ yaziciId: 3, sablonAnahtar: 'malzeme-etiketi-100x100' });
    expect(kayitYazicisi('konum'), 'kendi ölçüsü seçiliydi').toMatchObject({ yaziciId: 7, sablonAnahtar: 'konum-50x25' });
    expect(gecistenKalanlar()).toEqual(['ORN Depo']);
    gecisiGordu();
    expect(gecistenKalanlar()).toEqual([]);
    expect(kayitYazicisi('teslim')?.yaziciId, 'seçim geçişten sonra durur').toBe(3);
  });

  it('eski yerleşim anahtarı yeni tasarıma, bağlantısız kayıt ağa çevrilir; bozuk ya da bilinmeyen tür atlanır', () => {
    expect(eskiKayittan(JSON.stringify({ lot: eski(4, 'ORN Depo', 'lot-100x50-buyuk'), yok: eski(1, 'x', 'teslim-100x100'), raf: { yaziciAd: 'x' }, refakat: eski(2, 'ORN R', 'refakat-60x60') })))
      .toEqual({ yazicilar: { '100x50': { ...DEPO, yaziciId: 4 } }, turOlcusu: { lot: '100x50' }, gecis: [] });
    expect(eskiKayittan('{bozuk')).toEqual({ yazicilar: {}, turOlcusu: {}, gecis: [] });
  });
});
