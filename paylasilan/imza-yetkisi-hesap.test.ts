import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  degerOku, degerYaz, hucreYazisi, imzaYolu, isAramayaUyarMi, kadarYaz, limitAraligi, rolVekilleri, sonrakiEsik, toplamDeger, vekilSiniri, yetkiGruplari, type HesapIsi, type ImzaGorevlisi,
} from './imza-yetkisi-hesap.ts';
import type { ImzaRolu } from './imza-yetkisi-sabitleri.ts';
import type { ImzaHucresi } from './sozlesme/imza-yetkileri.ts';

// Tutarlar uydurmadır; hiçbir belgenin sınırı değildir.
const h = (rol: ImzaRolu, ek: Partial<ImzaHucresi> = {}): ImzaHucresi => ({
  rol, eylem: 'onaylar', ustSinir: null, vekil: null, vekilSiniri: null, metin: null, altMetin: null, birlikte: false, ...ek,
});
const is = (hucreler: ImzaHucresi[], ek: Partial<HesapIsi> = {}): HesapIsi => ({ olcu: 'tl', tur: 'standart', ciftImzaEsigi: null, hucreler, ...ek });
const tl = (metin: string): bigint => {
  const d = degerOku(metin);
  if (d === null || d === 'okunmadi') throw new Error(`okunmadı: ${metin}`);
  return d;
};
const kim = (i: HesapIsi, tutar: string | null, yok: ImzaGorevlisi[] = []): string =>
  imzaYolu(i, { deger: tutar === null ? null : tl(tutar), yerindeDegil: new Set(yok) }).imzalar.map((a) => (a.yerine === null ? a.gorevli : `${a.gorevli} (${a.yerine})`)).join(' + ');

// Şef 700, müdür 3.000, yardımcı 9.000 (sınır), genel müdür 40.000, üstü kurul; 6.000 üstü çift imza.
const KADEMELI = is([
  h('birim-sefi', { ustSinir: '700.00', vekil: 'diger-sef' }), h('birim-muduru', { ustSinir: '3000.00', vekil: 'birim-sefi' }),
  h('genel-mudur-yardimcisi', { ustSinir: '9000.00', vekil: 'genel-mudur' }), h('genel-mudur', { ustSinir: '40000.00', vekil: 'genel-mudur-yardimcisi' }), h('yonetim-kurulu'),
], { ciftImzaEsigi: '6000.00' });

describe('imza yetkisi hesabı (4674)', () => {
  test('T10 IY-1: tutar sınırın altında ve tam sınırda aynı rolde, bir kuruş üstünde sonraki roldedir; sınırları aşan tutar kurula gider', () => {
    assert.equal(kim(KADEMELI, '699,99'), 'birim-sefi');
    assert.equal(kim(KADEMELI, '700'), 'birim-sefi');
    assert.equal(kim(KADEMELI, '700,01'), 'birim-muduru');
    assert.equal(kim(KADEMELI, '3.000,01'), 'genel-mudur-yardimcisi');
    assert.equal(kim(KADEMELI, '40.000,01'), 'yonetim-kurulu + finans-muduru');
    // Kurul hücresi yazılmamış işte de sınırı aşan tutar onaysız kalmaz.
    assert.equal(kim(is([h('birim-muduru', { ustSinir: '10' })]), '11'), 'yonetim-kurulu');
    assert.equal(kim(is([h('birim-muduru', { ustSinir: '10' }), h('genel-mudur')]), '900 milyon'), 'genel-mudur');
  });

  test('T10: kayan noktada yuvarlanan büyük tutarda bir kuruş farkı kaybolmaz', () => {
    const buyuk = is([h('genel-mudur', { ustSinir: '9999999999999999.98' }), h('yonetim-kurulu')]);
    assert.equal(kim(buyuk, '9999999999999999,98'), 'genel-mudur');
    assert.equal(kim(buyuk, '9999999999999999,99'), 'yonetim-kurulu');
  });

  test('T11 IY-2: tam eşikte tek imza, bir kuruş üstünde ikinci imza Finans Müdürü\'nündür, o yoksa Muhasebe Müdürü\'nün; eşik yoksa ikinci imza yok', () => {
    assert.equal(kim(KADEMELI, '6000'), 'genel-mudur-yardimcisi');
    assert.equal(kim(KADEMELI, '6000,01'), 'genel-mudur-yardimcisi + finans-muduru');
    assert.equal(kim(KADEMELI, '6000,01', ['finans-muduru']), 'genel-mudur-yardimcisi + muhasebe-muduru (finans-muduru)');
    assert.equal(kim({ ...KADEMELI, ciftImzaEsigi: null }, '6000,01'), 'genel-mudur-yardimcisi');
    // Her zaman çift imzalı işte Finans Müdürü birinci imzadır, tutar beklenmeden de iki imza vardır.
    const sabit = is([h('finans-muduru', { eylem: 'birinci-imza', vekil: 'muhasebe-muduru' }), h('genel-mudur-yardimcisi', { ustSinir: '500' }), h('genel-mudur')], { tur: 'cift-sabit' });
    assert.equal(kim(sabit, '500'), 'finans-muduru + genel-mudur-yardimcisi');
    assert.equal(kim(sabit, '501', ['finans-muduru']), 'muhasebe-muduru (finans-muduru) + genel-mudur');
  });

  test('T12 IY-3: alt seviyedeki vekilin sınırı yarıdır, üst ya da aynı seviyedekinin asılınki; hücrede vekil sınırı yazılıysa o geçer', () => {
    assert.equal(vekilSiniri(h('genel-mudur', { ustSinir: '40000', vekil: 'genel-mudur-yardimcisi' })), tl('20 bin'));
    assert.equal(vekilSiniri(h('genel-mudur-yardimcisi', { ustSinir: '9000', vekil: 'genel-mudur' })), tl('9 bin'));
    assert.equal(vekilSiniri(h('genel-mudur', { vekil: 'genel-mudur-yardimcisi', vekilSiniri: '123.45' })), 12_345n);
    assert.equal(vekilSiniri(h('genel-mudur', { ustSinir: '40000', vekil: 'genel-mudur-yardimcisi', vekilSiniri: '30000' })), tl('30 bin'));
    assert.equal(vekilSiniri(h('genel-mudur', { vekil: 'genel-mudur-yardimcisi' })), null);
    assert.equal(kim(KADEMELI, '1500', ['birim-muduru']), 'birim-sefi (birim-muduru)');
    const asan = imzaYolu(KADEMELI, { deger: tl('1500,01'), yerindeDegil: new Set(['birim-muduru']) });
    assert.equal(asan.imzalar[0]?.gorevli, 'genel-mudur-yardimcisi');
    assert.match(asan.notlar.join(), /Vekil Birim Şefi bu işte 1,5 bin TL'ye kadar onaylar\. 1\.500,01 TL için yetmez/);
    // Sınırı yetmeyen vekil "yerinde değilse" diye de gösterilmez.
    assert.equal(imzaYolu(KADEMELI, { deger: tl('1500') }).imzalar[0]?.yedek, 'birim-sefi');
    assert.equal(imzaYolu(KADEMELI, { deger: tl('1500,01') }).imzalar[0]?.yedek, null);
  });

  test('T13 IY-4: asıl ve vekil yoksa satırda yetkisi olan sonraki rol, o da yoksa kademedeki bir üst rol; Finans Müdürü kademe sayılmaz', () => {
    assert.equal(kim(KADEMELI, '100', ['birim-sefi', 'diger-sef']), 'birim-muduru');
    const tek = is([h('birim-muduru', { vekil: 'diger-mudur' })], { olcu: 'yok' });
    assert.equal(kim(tek, null, ['birim-muduru']), 'diger-mudur (birim-muduru)');
    assert.equal(kim(tek, null, ['birim-muduru', 'diger-mudur']), 'genel-mudur-yardimcisi');
    assert.equal(kim(tek, null, ['birim-muduru', 'diger-mudur', 'genel-mudur-yardimcisi']), 'genel-mudur');
    assert.equal(kim(tek, null, ['birim-muduru', 'diger-mudur', 'genel-mudur-yardimcisi', 'genel-mudur']), 'yonetim-kurulu');
    // Satırda atlanan role gidilmez: yardımcının hücresi olmayan işte sıra doğrudan Genel Müdür'dedir.
    const atlayan = is([h('birim-muduru', { vekil: 'diger-mudur' }), h('genel-mudur', { vekil: 'genel-mudur-yardimcisi' })], { olcu: 'yok' });
    assert.equal(kim(atlayan, null, ['birim-muduru', 'diger-mudur']), 'genel-mudur');
    // Finans Müdürü'nün sırasında Genel Müdür Yardımcısı kademede bir üst roldür; Birim Müdürü'nden sonra Finans Müdürü gelmez.
    const finans = is([h('finans-muduru', { vekil: 'muhasebe-muduru' })], { olcu: 'yok' });
    assert.equal(kim(finans, null, ['finans-muduru', 'muhasebe-muduru']), 'genel-mudur-yardimcisi');
    // Genel Müdür vekil olarak yoksa asıl olarak da yoktur.
    assert.equal(kim({ ...KADEMELI, ciftImzaEsigi: null }, '9000', ['genel-mudur-yardimcisi', 'genel-mudur']), 'yonetim-kurulu');
    const bekleyen = imzaYolu(is([h('genel-mudur', { vekil: 'yok' })], { olcu: 'yok' }), { deger: null, yerindeDegil: new Set(['genel-mudur']) }).imzalar;
    assert.deepEqual(bekleyen.map((b) => [b.gorevli, b.bekler]), [['genel-mudur', true]]);
  });

  test('T14 IY-5: son 30 günün toplamı tutara eklenince onaylayan değişir; yazılmamışsa eklenmez, tutar yoksa toplam da yoktur', () => {
    assert.equal(toplamDeger(tl('600'), null), tl('600'));
    assert.equal(toplamDeger(null, tl('600')), null);
    const toplam = toplamDeger(tl('600'), tl('100,01'));
    assert.equal(imzaYolu(KADEMELI, { deger: toplam }).asil, 'birim-muduru');
    assert.equal(imzaYolu(KADEMELI, { deger: tl('600') }).asil, 'birim-sefi');
  });

  test('T15 IY-6: bir kişi iki imza atmaz; öteki imzayı atan Finans ya da Muhasebe Müdürü ise ikinci imza üst role geçer', () => {
    const finansli = is([h('finans-muduru', { ustSinir: '1000', vekil: 'muhasebe-muduru', vekilSiniri: '900' }), h('genel-mudur-yardimcisi', { ustSinir: '5000', vekil: 'genel-mudur' }), h('genel-mudur')], { ciftImzaEsigi: '200' });
    assert.equal(kim(finansli, '800'), 'finans-muduru + genel-mudur-yardimcisi');
    assert.equal(kim(finansli, '800', ['finans-muduru']), 'muhasebe-muduru (finans-muduru) + genel-mudur-yardimcisi');
    assert.equal(kim(finansli, '800', ['genel-mudur-yardimcisi']), 'finans-muduru + genel-mudur');
    // İkisi de yoksa üst rol; birinci imzayı atan Genel Müdür Yardımcısı ikinci kez imzalayamaz.
    assert.equal(kim(finansli, '2000', ['finans-muduru', 'muhasebe-muduru']), 'genel-mudur-yardimcisi + genel-mudur');
    assert.equal(kim(finansli, '2000', ['finans-muduru', 'muhasebe-muduru', 'genel-mudur-yardimcisi']), 'genel-mudur (genel-mudur-yardimcisi) + yonetim-kurulu');
    const kimseYok: ImzaGorevlisi[] = ['finans-muduru', 'muhasebe-muduru', 'genel-mudur-yardimcisi', 'genel-mudur'];
    assert.equal(kim(finansli, '2000', kimseYok), 'yonetim-kurulu');
    for (const tutar of ['100', '201', '1000', '1001', '5001']) {
      for (const yok of [[], ['finans-muduru'], ['finans-muduru', 'muhasebe-muduru'], ['genel-mudur-yardimcisi'], ['genel-mudur']] as ImzaGorevlisi[][]) {
        const a = imzaYolu(finansli, { deger: tl(tutar), yerindeDegil: new Set(yok) }).imzalar.map((x) => x.gorevli);
        assert.equal(new Set(a).size, a.length, `${tutar} ${yok.join()}: ${a.join()}`);
        assert.ok(a.every((g) => !yok.includes(g)), `yerinde olmayan imzaladı: ${tutar} ${yok.join()}`);
      }
    }
  });

  test('T16: tutar okuma. Boş null, okunmayan, sıfır, eksi ve sınırı aşan değer sonuç vermez; binlik nokta ve ondalık virgül ayrılır', () => {
    for (const bos of ['', '   ']) assert.equal(degerOku(bos), null);
    for (const kotu of ['abc', '-5', '0', '0,00', '1.2.3', '12,', 'bin', '%', '1,5,5', '1e5', '99999999999 milyon']) assert.equal(degerOku(kotu), 'okunmadi', kotu);
    const ornekler: [string, bigint][] = [
      ['750 bin', 75_000_000n], ['1,5 milyon', 150_000_000n], ['1.5 milyon', 150_000_000n], ['750.000', 75_000_000n], ['750.000,25 TL', 75_000_025n], ['1.500', 150_000n],
      ['1.5', 150n], ['12,5', 1_250n], ['%12,5', 1_250n], ['3 mn', 300_000_000n], ['₺ 40', 4_000n], ['0,1', 10n], ['1,1 milyon', 110_000_000n],
    ];
    for (const [yazi, deger] of ornekler) assert.equal(degerOku(yazi), deger, yazi);
  });

  test('yazı: bin ve milyon yalnız tutar eksilmeden yazılabiliyorsa kullanılır; oranda ek okunuşa uyar', () => {
    const yaz = (m: string) => degerYaz('tl', tl(m));
    assert.deepEqual(['25 bin', '2.500', '1,5 milyon', '1.234.567', '999.999', '40', '12,30', '2 milyon'].map(yaz),
      ['25 bin TL', '2,5 bin TL', '1,5 milyon TL', '1.234.567 TL', '999.999 TL', '40 TL', '12,30 TL', '2 milyon TL']);
    assert.deepEqual(['5', '10', '12,5', '20', '100', '6', '3', '0,4'].map((m) => kadarYaz('yuzde', tl(m))),
      ["%5'e kadar", "%10'a kadar", "%12,5'e kadar", "%20'ye kadar", "%100'e kadar", "%6'ya kadar", "%3'e kadar", "%0,4'e kadar"]);
  });

  test('sonraki eşik: tutara en yakın sınır ya da çift imza eşiği; tam sınırdaki tutarda da o sınır; en üstte yok', () => {
    assert.deepEqual(sonrakiEsik(KADEMELI, tl('3000,01')), { esik: tl('6000'), imzalayanlar: ['genel-mudur-yardimcisi', 'finans-muduru'] });
    assert.deepEqual(sonrakiEsik(KADEMELI, tl('700')), { esik: tl('700'), imzalayanlar: ['birim-muduru'] });
    assert.equal(sonrakiEsik(KADEMELI, tl('40.000,01')), null);
    assert.equal(sonrakiEsik(is([h('genel-mudur')], { olcu: 'yok' }), 1n), null);
  });

  test('hücre yazısı: çift imza eşiğini içeren aralık ikiye bölünür, eşiğin üstünde kalan hücre bütünüyle iki imzadır', () => {
    assert.deepEqual(hucreYazisi(KADEMELI, 'birim-muduru'), { ust: "3 bin TL'ye kadar", alt: 'Vekil: Birim Şefi', ikiImza: false, esikUstu: null });
    assert.deepEqual(hucreYazisi(KADEMELI, 'genel-mudur-yardimcisi'), { ust: "6 bin TL'ye kadar", alt: 'Vekil: Genel Müdür', ikiImza: false, esikUstu: "9 bin TL'ye kadar" });
    assert.deepEqual(hucreYazisi(KADEMELI, 'genel-mudur'), { ust: "40 bin TL'ye kadar", alt: 'Vekil: Genel Müdür Yardımcısı', ikiImza: true, esikUstu: null });
    assert.deepEqual(hucreYazisi(KADEMELI, 'yonetim-kurulu'), { ust: '40 bin TL üstü', alt: 'Kurul kararı', ikiImza: true, esikUstu: null });
    assert.equal(hucreYazisi(KADEMELI, 'finans-muduru'), null);
    assert.equal(hucreYazisi(is([h('finans-muduru', { eylem: 'gorus' })]), 'finans-muduru')?.ust, 'Görüş verir');
  });

  test('T17: rolün işleri; asıl, ikinci imza, vekillik (aynı görevdeki başka kişi dahil), hazırlama ve görüş ayrı gruplardadır', () => {
    const hazirlik = is([h('birim-sefi', { eylem: 'hazirlar' }), h('finans-muduru', { eylem: 'gorus' }), h('genel-mudur')], { olcu: 'yok' });
    const isler = [KADEMELI, hazirlik];
    const sefi = yetkiGruplari(isler, 'birim-sefi');
    assert.deepEqual(sefi.onaylar.map((s) => [s.is === KADEMELI, s.sinir, s.aciklama]), [[true, "700 TL'ye kadar", 'Tek imza']]);
    assert.deepEqual(sefi.vekil.map((s) => [s.sinir, s.aciklama]), [["700 TL'ye kadar", 'Diğer şef yerine'], ["1,5 bin TL'ye kadar", 'Birim Müdürü yerine']]);
    assert.deepEqual(sefi.hazirlar, [hazirlik]);
    const finans = yetkiGruplari(isler, 'finans-muduru');
    assert.deepEqual([finans.onaylar.length, finans.ikinciImza[0]?.sinir, finans.gorus.length], [0, '6 bin TL üstü', 1]);
    assert.equal(yetkiGruplari(isler, 'muhasebe-muduru').ikinciImza[0]?.aciklama, 'Finans Müdürü yerine');
    assert.equal(yetkiGruplari(isler, 'genel-mudur-yardimcisi').onaylar[0]?.aciklama, '6 bin TL üstü çift imza');
  });

  test('sınırsız hücre: tabloda "Sınırsız", kurulda ve limit şeridinde "üstü" yazılır', () => {
    const i = is([h('birim-muduru', { ustSinir: '700' }), h('genel-mudur')]);
    assert.equal(hucreYazisi(i, 'genel-mudur')?.ust, 'Sınırsız');
    assert.equal(limitAraligi(i, i.hucreler[1]!), '700 TL üstü');
    assert.equal(limitAraligi(i, i.hucreler[0]!), "700 TL'ye kadar");
    assert.equal(hucreYazisi(KADEMELI, 'yonetim-kurulu')?.ust, '40 bin TL üstü');
    // Kişiye göre değişen işte kimin için onayladığı hücrede okunur.
    assert.equal(hucreYazisi(is([h('genel-mudur', { altMetin: 'ORN müdür' })], { olcu: 'yok', tur: 'kisiye-gore' }), 'genel-mudur')?.ust, 'Onaylar: ORN müdür');
  });

  test('rol vekilleri: işlere göre değişen vekiller bir kez yazılır, onaylamayan rol listede yoktur', () => {
    const isler = [KADEMELI, is([h('birim-muduru', { vekil: 'diger-mudur' }), h('finans-muduru', { eylem: 'gorus' })]), is([h('birim-muduru', { vekil: 'birim-sefi' }), h('genel-mudur', { vekil: 'yok' })])];
    assert.deepEqual(rolVekilleri(isler).map((v) => [v.rol, v.vekiller]), [
      ['birim-sefi', ['diğer şef']], ['birim-muduru', ['Birim Şefi', 'diğer müdür']], ['genel-mudur-yardimcisi', ['Genel Müdür']],
      ['genel-mudur', ['Genel Müdür Yardımcısı', 'vekili yok, beklenir']], ['yonetim-kurulu', ['Vekili yoktur, kurul kararı gerekir']],
    ]);
  });

  test('arama: her sözcük geçmeli; büyük küçük ve Türkçe harf ayrılmaz, arama sözcükleri de aranır', () => {
    const i = { ad: 'ORN Şirket Içi Taşıma', bolum: 'Lojistik', aciklama: null, aramaSozcukleri: 'nakliye' };
    for (const q of ['', 'sirket', 'ŞİRKET ici', 'nakliye tasima', 'LOJISTIK']) assert.equal(isAramayaUyarMi(i, q), true, q);
    for (const q of ['depo', 'sirket depo']) assert.equal(isAramayaUyarMi(i, q), false, q);
  });
});
