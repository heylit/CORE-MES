import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ogeSemasi, type Oge, type OgeCevabi } from './formlar.ts';
import { adlariIzle, kuralSorunu, kurallariUygula, type Hesap } from './formlar-kural.ts';

const oge = (o: object): Oge => ogeSemasi.parse({ baslik: 'ORN', ...o });
const sonuc = oge({ anahtar: 'sonuc', baslik: 'Sonuç', tur: 'alan', tip: 'secim', secenekler: ['Kabul', 'Ret', 'Şartlı'] });
const alan = (anahtar: string, ek: object = {}) => oge({ anahtar, baslik: anahtar, tur: 'alan', tip: 'metin', ...ek });
const sayi = (anahtar: string, ek: object = {}) => alan(anahtar, { tip: 'sayi', ...ek });
const kosul = (o: string, ...degerler: string[]) => ({ kosul: { oge: o, degerler } });
const gizliler = (ogeler: Oge[], c: Record<string, OgeCevabi>) => [...kurallariUygula(ogeler, c).gizli];

test('koşul: seçilen cevaplardan biri verilince görünür, gizlenenin cevabı düşer', () => {
  const o = [sonuc, alan('neden', kosul('sonuc', 'Ret', 'Şartlı'))];
  assert.deepEqual(gizliler(o, {}), ['neden']);
  assert.deepEqual(gizliler(o, { sonuc: { deger: 'Şartlı' } }), []);
  const r = kurallariUygula(o, { sonuc: { deger: 'Kabul' }, neden: { deger: 'ORN-eski' } });
  assert.deepEqual(r.cevaplar, { sonuc: { deger: 'Kabul' } });
});

test('koşul: çoklu seçim, evet-hayır, uygun değil ve RED', () => {
  const coklu = oge({ anahtar: 'k', tur: 'alan', tip: 'coklu', secenekler: ['A', 'B'] });
  assert.deepEqual(gizliler([coklu, alan('x', kosul('k', 'B'))], { k: { deger: 'A\nB' } }), []);
  assert.deepEqual(gizliler([coklu, alan('x', kosul('k', 'B'))], { k: { deger: 'A' } }), ['x']);
  assert.deepEqual(gizliler([alan('k', { tip: 'evet-hayir' }), alan('x', kosul('k', 'evet'))], { k: { deger: 'hayir' } }), ['x']);
  const liste = oge({ anahtar: 'k', tur: 'kontrol-maddeleri', maddeler: ['1', '2'] });
  const cevap = (d: 'uygun' | 'uygun-degil') => ({ k: { maddeler: [{ cevap: 'uygun' as const, aciklama: null }, { cevap: d, aciklama: null }] } });
  assert.deepEqual(gizliler([liste, alan('x', kosul('k', 'uygun-degil'))], cevap('uygun')), ['x']);
  assert.deepEqual(gizliler([liste, alan('x', kosul('k', 'uygun-degil'))], cevap('uygun-degil')), []);
  const olcum = oge({ anahtar: 'k', tur: 'tablo', sutunlar: [{ ad: 'N', tur: 'nominal' }, { ad: 'Ü', tur: 'ust-tolerans' }, { ad: 'Ö', tur: 'olculen' }] });
  assert.deepEqual(gizliler([olcum, alan('x', kosul('k', 'RED'))], { k: { satirlar: [['10', '0,1', '10,2']] } }), []);
  assert.deepEqual(gizliler([olcum, alan('x', kosul('k', 'RED'))], { k: { satirlar: [['10', '0,1', '10,1']] } }), ['x']);
});

test('koşul: bölüm başlığı sonraki bölüme kadar gizler, zincir izlenir, gizli sayı hesaba girmez', () => {
  const o = [
    sonuc, sayi('a'), oge({ anahtar: 'b1', tur: 'bolum-basligi', ...kosul('sonuc', 'Ret') }), sayi('b'), alan('c', { tip: 'evet-hayir' }),
    oge({ anahtar: 'b2', tur: 'bolum-basligi' }), alan('d', kosul('c', 'evet')), sayi('t', { hesap: { islem: 'topla', kaynaklar: [{ oge: 'a', sutun: null }, { oge: 'b', sutun: null }] } }),
  ];
  const c = { a: { deger: '2' }, b: { deger: '3' }, c: { deger: 'evet' } };
  const acik = kurallariUygula(o, { ...c, sonuc: { deger: 'Ret' } });
  assert.deepEqual([[...acik.gizli], acik.cevaplar['t']], [[], { deger: '5' }]);
  const kapali = kurallariUygula(o, { ...c, sonuc: { deger: 'Kabul' } });
  assert.deepEqual([[...kapali.gizli], kapali.cevaplar['t']], [['b1', 'b', 'c', 'd'], { deger: '2' }]);
});

test('hesap: altı işlem, boş ve okunamayan sayı, sıfıra bölme, yuvarlama', () => {
  const tablo = oge({ anahtar: 'tb', baslik: 'Tablo', tur: 'tablo', sutunlar: [{ ad: 'Parça', tur: 'metin' }, { ad: 'Adet', tur: 'sayi' }] });
  const hesapla = (islem: Hesap['islem'], kaynaklar: Hesap['kaynaklar'], c: Record<string, OgeCevabi>) => {
    const d = kurallariUygula([sayi('a'), sayi('b'), tablo, sayi('s', { hesap: { islem, kaynaklar } })], { s: { deger: '999' }, ...c }).cevaplar['s'];
    return d !== undefined && 'deger' in d ? d.deger : null;
  };
  const [a, b, adet] = [{ oge: 'a', sutun: null }, { oge: 'b', sutun: null }, { oge: 'tb', sutun: 'Adet' }];
  const iki = (x: string | null, y: string | null) => ({ a: { deger: x }, b: { deger: y } });
  const satirlar = (...l: string[]) => ({ tb: { satirlar: l.map((x) => ['ORN', x]) } });
  assert.equal(hesapla('topla', [a, b], iki('0,1', '0,2')), '0,3');
  assert.equal(hesapla('topla', [a, b], iki('4', null)), '4');
  assert.equal(hesapla('topla', [a, b], iki(null, null)), null);
  assert.equal(hesapla('topla', [a, b], iki('4', 'dört')), null);
  assert.equal(hesapla('topla', [adet, a], { ...satirlar('5', '', '7'), a: { deger: '1' } }), '13');
  assert.equal(hesapla('ortalama', [adet], satirlar('5', '', '8')), '6,5');
  assert.equal(hesapla('ortalama', [adet], satirlar('1', '1', '2')), '1,3333');
  assert.equal(hesapla('cikar', [a, b], iki('5', '7,5')), '-2,5');
  assert.equal(hesapla('cikar', [a, b], iki('5', null)), null);
  assert.equal(hesapla('carp', [a, b], iki('5', '7')), '35');
  assert.equal(hesapla('carp', [a, b], iki('5', null)), null);
  assert.equal(hesapla('bol', [a, b], iki('5', '0')), null);
  assert.equal(hesapla('yuzde', [a, b], iki('3', '200')), '1,5');
  assert.equal(hesapla('yuzde', [a, b], iki('1', '3')), '33,33');
  assert.equal(hesapla('cikar', [a, b], iki('5', '5')), '0');
  assert.equal(hesapla('carp', [a, b], iki('9999999999', '9999999999')), null);
});

test('bozuk kural nedenini yazar', () => {
  const s = (ogeler: Oge[], i = 1) => kuralSorunu(ogeler, i);
  const h = (islem: Hesap['islem'], ...k: [string, string | null][]) => ({ hesap: { islem, kaynaklar: k.map(([o, sutun]) => ({ oge: o, sutun })) } });
  assert.equal(s([sonuc, alan('x', kosul('sonuc', 'Ret'))]), null);
  assert.match(s([sonuc, alan('x', kosul('yok', 'Ret'))]) ?? '', /formda olmayan/);
  assert.match(kuralSorunu([alan('x', kosul('sonuc', 'Ret')), sonuc], 0) ?? '', /üstünde olmalı/);
  assert.match(s([sonuc, alan('x', kosul('x', 'Ret'))]) ?? '', /üstünde olmalı/);
  assert.match(s([sonuc, alan('x', kosul('sonuc', 'Iskarta'))]) ?? '', /"Iskarta" cevabı/);
  assert.match(s([sayi('a'), sayi('x', h('cikar', ['a', null]))]) ?? '', /iki sayı/);
  assert.match(s([alan('a'), sayi('x', h('topla', ['a', null]))]) ?? '', /artık sayı değil/);
  assert.match(s([sayi('a'), alan('x', h('topla', ['a', null]))]) ?? '', /Yalnız sayı/);
  const cift = oge({ anahtar: 't', tur: 'tablo', sutunlar: [{ ad: 'Adet', tur: 'sayi' }, { ad: 'Adet', tur: 'sayi' }] });
  assert.match(s([cift, sayi('x', h('topla', ['t', 'Adet']))]) ?? '', /birden çok sütun/);
});

test('yerinde değişen ad kurallara da yazılır; sıra değişince tahmin edilmez', () => {
  const x = alan('x', kosul('sonuc', 'Ret'));
  const yeni = { ...sonuc, secenekler: ['Kabul', 'Red', 'Şartlı'] } as Oge;
  assert.deepEqual(adlariIzle([yeni, x], sonuc, yeni)[1]?.kosul?.degerler, ['Red']);
  const ters = { ...sonuc, secenekler: ['Ret', 'Kabul', 'Şartlı'] } as Oge;
  assert.deepEqual(adlariIzle([ters, x], sonuc, ters)[1]?.kosul?.degerler, ['Ret']);
  const t = (ad: string) => oge({ anahtar: 't', tur: 'tablo', sutunlar: [{ ad, tur: 'sayi' }] });
  const h = sayi('s', { hesap: { islem: 'topla', kaynaklar: [{ oge: 't', sutun: 'Adet' }] } });
  const son = adlariIzle([t('Miktar'), h], t('Adet'), t('Miktar'));
  assert.equal(kuralSorunu(son, 1), null);
});

test('harf harf değişen ad ara adımda başka bir ada eşitlenirse kural sessizce ona geçmez', () => {
  const harfHarf = (ilk: Oge, bagli: Oge, ...adimlar: Oge[]): Oge => adimlar.reduce(([once, b], yeni) => [yeni, adlariIzle([yeni, b], once, yeni)[1] as Oge] as const, [ilk, bagli] as readonly [Oge, Oge])[1];
  const s = (ad: string) => ({ ...sonuc, secenekler: ['Ret', ad] }) as Oge;
  assert.notDeepEqual(harfHarf(s('Ret2'), alan('x', kosul('sonuc', 'Ret2')), s('Ret'), s('Ret3')).kosul?.degerler, ['Ret']);
  const t = (ad: string) => oge({ anahtar: 't', tur: 'tablo', sutunlar: [{ ad: 'Adet', tur: 'sayi' }, { ad, tur: 'sayi' }] });
  const h = harfHarf(t('Adet2'), sayi('h', { hesap: { islem: 'topla', kaynaklar: [{ oge: 't', sutun: 'Adet2' }] } }), t('Adet'), t('Adet3'));
  assert.notEqual(h.tur === 'alan' ? h.hesap?.kaynaklar[0]?.sutun : null, 'Adet');
});
