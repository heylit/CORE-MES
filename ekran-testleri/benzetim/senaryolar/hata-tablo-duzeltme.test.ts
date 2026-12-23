import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-tablo-duzeltme.ts';
import { reddet, sahteKos, tamam } from '../hata/sahte-sunucu.ts';
import type { BakiyeSatiri, Kurulum, Sahte } from '../hata/sahte-sunucu.ts';

type Lotlar = readonly BakiyeSatiri[];
const hal = (a: number, b: number, hamA = 5, hamB = 0): Lotlar => [
  { partiId: 900, statuId: 61, adet: a }, { partiId: 901, statuId: 61, adet: b }, { partiId: 900, statuId: null, adet: hamA }, { partiId: 901, statuId: null, adet: hamB },
].filter((x) => x.adet !== 0);
// Yöneticinin kabul edilen kaydı: birincisi düzeltme, ikincisi geri alma. Ret alan iki kayıt (yetkisiz müdür, eski sekme) sayılmaz.
const yazilan = (k: Kurulum): number => k.cagrilar.filter((c) => c.yol.endsWith('/kaydet') && c.yol.includes('uretim-girisi') && c.rol === 'ornek.yonetici'
  && JSON.stringify(c.govde).includes('"hurda"')).length;

// Ret aldığı hâlde yazan sunucu: kaydı geri çevrilen kişinin sayısı yine de işlenmiştir.
const retli = (k: Kurulum, rol: string, hurdasiz: boolean): boolean => k.cagrilar.some((c) => c.yol.endsWith('tablosu/kaydet') && c.rol === rol
  && JSON.stringify(c.govde).includes('"hurda"') !== hurdasiz);

function sunucu(o: { izBirakan?: 'mudur' | 'sekme'; duzelmis?: Lotlar; donmus?: Lotlar; yetkisiz?: true; eskiSekme?: true } = {}): Sahte {
  const sayi = (k: Kurulum): { saglam: number; hurda: number } => (yazilan(k) === 1 ? { saglam: 5, hurda: 5 } : { saglam: 10, hurda: 0 });
  return {
    bakiye: (k) => (o.izBirakan === 'mudur' && yazilan(k) === 0 && retli(k, 'ornek.mudur', false)) || (o.izBirakan === 'sekme' && yazilan(k) === 1 && retli(k, 'ornek.yonetici', true))
      ? hal(1, 1) : [hal(6, 4), o.duzelmis ?? hal(5, 0), o.donmus ?? hal(6, 4)][yazilan(k)] ?? [],
    is: (k) => ({ 10: { sayim: { ...sayi(k), hatali: 0 } } }),
    yanit: (c, _sira, k) => {
      if (c.yol.endsWith('/elle-hareket/secenekler')) return tamam({ operatorler: [{ id: 8 }], hurdaNedenleri: [{ id: 7 }] });
      if (!c.yol.includes('/uretim-girisi-tablosu')) return undefined;
      if (c.yontem === 'GET') return tamam({ satirlar: k.emirler.map((e) => ({ emirId: e.id, operasyonlar: e.isler.map((x) => ({ isEmriId: x.id, ...sayi(k) })) })) });
      if (c.yol.endsWith('/kontrol')) return tamam({ engeller: [{ isEmriId: 1, metin: 'BNZ engel' }] });
      if (c.rol === 'ornek.mudur' && o.yetkisiz !== true) return reddet(403, 'Terminalin sayımını düzeltmek için sayım düzeltme yetkisi gerekir.');
      if (!JSON.stringify(c.govde).includes('"hurda"') && o.eskiSekme !== true) return reddet(409, 'Bu arada değişti.');
      return tamam({ yazilan: 2, uyarilar: [] });
    },
  };
}

describe('Y7: üretim masasından düzeltme', () => {
  it('düzeltme lotları korur, geri alınca baştaki hâle dönerse geçer; görülen engeller kayıtla gider', async () => {
    const s = await sahteKos(senaryo, sunucu());
    assert.deepEqual(s.dusen, []);
    const kayitlar = s.cagrilar.filter((c) => c.rol === 'ornek.yonetici' && c.yol.endsWith('tablosu/kaydet')).map((c) => (c.govde as { onaylanan: unknown[] }).onaylanan.length);
    assert.deepEqual(kayitlar, [1, 0, 1]);
  });
  it('hurda tek lota yazılırsa toplam doğru olsa da düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ duzelmis: hal(5, 0, 1, 4) }))).dusen.join(), /iki lotun hammaddesi kıpırdamaz: .*hamA 1, hamB 4/);
  });
  it('geri alınan parça öteki lota dönerse düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ donmus: hal(10, 0, 1, 4) }))).dusen.join(), /baştaki hâline getirir: .*saglamA 10, saglamB 0/);
  });
  it('yetkisiz müdürün ya da eski sekmenin kaydı kabul edilirse düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ yetkisiz: true }))).dusen.join(), /yetkisi olmayan müdür.*: 200/);
    assert.match((await sahteKos(senaryo, sunucu({ eskiSekme: true }))).dusen.join(), /eski sekmeden gelen kayıt reddedilir: 200/);
  });
  it('reddedilen kayıt yine de yazmışsa düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ izBirakan: 'mudur' }))).dusen.join(), /yetkisiz kayıt hiçbir şey yazmaz/);
    assert.match((await sahteKos(senaryo, sunucu({ izBirakan: 'sekme' }))).dusen.join(), /reddedilen kayıt iz bırakmaz/);
  });
});
