import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isHatalari, isUyarilari, revizyonFarklari } from './imza-yetkisi-denetim.ts';
import type { ImzaRolu } from './imza-yetkisi-sabitleri.ts';
import { IMZA_SABLONU } from './imza-yetkisi-sablonu.ts';
import type { ImzaHucresi, ImzaIsi, ImzaRevizyonu } from './sozlesme/imza-yetkileri.ts';

// Tutarlar uydurmadır.
const h = (rol: ImzaRolu, ek: Partial<ImzaHucresi> = {}): ImzaHucresi => ({
  rol, eylem: 'onaylar', ustSinir: null, vekil: null, vekilSiniri: null, metin: null, altMetin: null, birlikte: false, ...ek,
});
const is = (hucreler: ImzaHucresi[], ek: Partial<ImzaIsi> = {}): ImzaIsi => ({
  id: 1, bolum: 'ORN bölüm', ad: 'ORN iş', aciklama: null, gorus: null, aramaSozcukleri: null, olcu: 'tl', tur: 'standart', ciftImzaEsigi: null, oncekiIsId: null, hucreler, ...ek,
});
const TAM = [h('birim-sefi', { ustSinir: '700' }), h('birim-muduru', { ustSinir: '3000' }), h('genel-mudur')];

describe('imza yetkisi denetimi (4674 T22)', () => {
  test('IY-7: limit soldan sağa artar; eşit ya da küçük limit ve limitsiz rolden sonraki onaylayan reddedilir', () => {
    assert.deepEqual(isHatalari(is(TAM)), []);
    assert.deepEqual(isHatalari(is(TAM, { ciftImzaEsigi: '900' })), []);
    for (const sinir of ['700', '699.99']) {
      assert.deepEqual(isHatalari(is([TAM[0]!, h('birim-muduru', { ustSinir: sinir }), TAM[2]!])), ['Birim Müdürü limiti Birim Şefi limitinden (700 TL) büyük olmalı.']);
    }
    assert.deepEqual(isHatalari(is([h('birim-sefi'), h('genel-mudur')])), ['Birim Şefi limitsiz; Genel Müdür hiç onaylamaz. Birim Şefi için limit yazın.']);
    // Hücre sırası karışık gelse de kademe sırasına bakılır.
    assert.deepEqual(isHatalari(is([...TAM].reverse())), []);
  });

  test('IY-8: en üstteki onaylayan limitsizdir. IY-9: en az bir onaylayan olur', () => {
    assert.deepEqual(isHatalari(is(TAM.slice(0, 2))), ['En üstteki onaylayanın limiti boş olmalı; yoksa büyük tutarı onaylayan kalmaz.']);
    assert.deepEqual(isHatalari(is([h('birim-sefi', { eylem: 'hazirlar' })])), ['En az bir rol onaylamalı.']);
    assert.deepEqual(isHatalari(is([], { olcu: 'yok' })), ['En az bir rol onaylamalı.']);
    assert.deepEqual(isHatalari(is([h('birim-sefi'), h('genel-mudur')], { olcu: 'yok' })), []);
  });

  test('türe uymayan hücre, limit ve eşik reddedilir', () => {
    const hatali = (i: ImzaIsi) => isHatalari(i).length;
    assert.equal(hatali(is([h('birim-sefi', { ustSinir: '5' })], { olcu: 'yok' })), 1);
    assert.equal(hatali(is([h('genel-mudur')], { olcu: 'yok', ciftImzaEsigi: '5' })), 1);
    assert.equal(hatali(is([h('finans-muduru', { eylem: 'birinci-imza' }), h('genel-mudur')])), 1);
    assert.equal(hatali(is([h('finans-muduru', { eylem: 'birinci-imza' }), h('genel-mudur')], { tur: 'cift-sabit' })), 0);
    assert.equal(hatali(is([h('genel-mudur')], { tur: 'cift-sabit' })), 1);
    assert.equal(hatali(is([h('genel-mudur')], { tur: 'kisiye-gore', olcu: 'yok' })), 1);
    assert.equal(hatali(is([h('genel-mudur', { altMetin: 'ORN müdür' })], { tur: 'kisiye-gore', olcu: 'yok' })), 0);
    assert.equal(hatali(is([h('genel-mudur', { eylem: 'metin', metin: 'ORN' })], { olcu: 'yok' })), 2);
    assert.equal(hatali(is([h('genel-mudur', { eylem: 'metin', metin: 'ORN' })], { tur: 'metin', olcu: 'yok' })), 0);
    assert.equal(hatali(is([h('genel-mudur')], { tur: 'metin', olcu: 'yok' })), 1);
    assert.equal(hatali(is(TAM, { ad: ' ', bolum: '' })), 2);
    assert.equal(hatali(is(TAM, { ad: ' ' })), 1);
    assert.equal(hatali(is(TAM, { bolum: ' ' })), 1);
  });

  test('her tür kuralı kendi iletisiyle reddeder: birinci imza Finans Müdüründedir; metin, kişiye göre ve ölçüsüz işte limit olmaz', () => {
    const onay = h('genel-mudur');
    const birinci = h('finans-muduru', { eylem: 'birinci-imza' });
    const metin = h('genel-mudur', { eylem: 'metin', metin: 'ORN' });
    const BIRINCI = 'Birinci imza yalnız her zaman çift imzalı işte ve Finans Müdüründedir.';
    const ESIK = 'Çift imza eşiği yalnız limiti olan işte yazılır.';
    assert.deepEqual(isHatalari(is([h('birim-muduru', { eylem: 'birinci-imza' }), onay], { tur: 'cift-sabit' })), [BIRINCI]);
    assert.deepEqual(isHatalari(is([h('birim-muduru', { eylem: 'birinci-imza' }), birinci, onay], { tur: 'cift-sabit' })), [BIRINCI]);
    assert.deepEqual(isHatalari(is([birinci, onay], { olcu: 'yok' })), [BIRINCI]);
    assert.deepEqual(isHatalari(is([h('genel-mudur', { vekilSiniri: '5' })], { olcu: 'yok' })), ['Limiti olmayan işte sınır yazılmaz.']);
    assert.deepEqual(isHatalari(is([h('genel-mudur', { ustSinir: '5' })], { olcu: 'yok' })), ['Limiti olmayan işte sınır yazılmaz.']);
    assert.deepEqual(isHatalari(is([metin], { tur: 'metin' })), ['Yazıyla anlatılan işte limit olmaz.']);
    const YAZI = 'Yazıyla anlatılan işte her rolün yazısı olur, başka yetki yazılmaz.';
    assert.deepEqual(isHatalari(is([], { tur: 'metin', olcu: 'yok' })), [YAZI]);
    assert.deepEqual(isHatalari(is([metin, h('birim-muduru')], { tur: 'metin', olcu: 'yok' })), [YAZI]);
    assert.deepEqual(isHatalari(is([h('genel-mudur', { altMetin: 'ORN müdür' })], { tur: 'kisiye-gore' })), ['Kişiye göre değişen işte limit olmaz.']);
    assert.deepEqual(isHatalari(is([h('birim-muduru', { eylem: 'metin', metin: 'ORN' }), onay], { olcu: 'yok' })), ['Yalnız yazıyla anlatılan işte yazı hücresi olur.']);
    assert.deepEqual(isHatalari(is([birinci, onay], { tur: 'cift-sabit', ciftImzaEsigi: '5' })), [ESIK]);
    assert.deepEqual(isHatalari(is([onay], { olcu: 'yok', ciftImzaEsigi: '5' })), [ESIK]);
  });

  test('IY-10 ve IY-11 yalnız uyarır: yarı limiti kendi limitini geçmeyen vekil, limitsiz asılın sınırı yazılmamış vekili', () => {
    const vekilli = (sef: string, mudur: string) => is([h('birim-sefi', { ustSinir: sef }), h('birim-muduru', { ustSinir: mudur, vekil: 'birim-sefi' }), h('genel-mudur')]);
    assert.deepEqual(isHatalari(vekilli('500', '1000')), []);
    assert.deepEqual(isUyarilari(vekilli('500', '1000')), ["Birim Müdürü yokken vekili Birim Şefi 500 TL'ye kadar onaylar; kendi limiti zaten 500 TL. Vekalet işe yaramaz."]);
    assert.deepEqual(isUyarilari(vekilli('499', '1000')), []);
    const sinirsiz = (vekilSiniri: string | null) => is([h('genel-mudur', { vekil: 'genel-mudur-yardimcisi', vekilSiniri })]);
    assert.deepEqual(isUyarilari(sinirsiz(null)), ['Genel Müdür yokken vekili Genel Müdür Yardımcısı sınırsız onaylar. Sınırı olacaksa vekil limitini yazın.']);
    assert.deepEqual(isUyarilari(sinirsiz('40')), []);
    // Kendi kademesindeki ya da üstteki vekil asılın bütün limitini kullanır; sınırı aranmaz.
    for (const vekil of ['diger-mudur', 'genel-mudur', 'yok'] as const) assert.deepEqual(isUyarilari(is([h('finans-muduru', { vekil })])), [], vekil);
    assert.deepEqual(isUyarilari(is([h('finans-muduru', { vekil: 'muhasebe-muduru' })])), ['Finans Müdürü yokken vekili Muhasebe Müdürü sınırsız onaylar. Sınırı olacaksa vekil limitini yazın.']);
    assert.deepEqual(isUyarilari(is(sinirsiz(null).hucreler, { olcu: 'yok' })), []);
  });
});

describe('ilk taslağın şablonu (4674)', () => {
  const isler = IMZA_SABLONU.flatMap((b) => b.isler.map((i) => ({ ...i, bolum: b.bolum })));

  test('46 iş, bölüm içinde tekil adlar; hiçbirinde limit, eşik ya da vekil limiti yok', () => {
    assert.equal(isler.length, 46);
    assert.equal(new Set(isler.map((i) => `${i.bolum}|${i.ad}`)).size, 46);
    for (const i of isler) for (const c of Object.values(i.hucreler)) assert.deepEqual([c.ustSinir, c.vekilSiniri], [null, null], i.ad);
  });

  test('limiti ölçülen iş limitleri yazılmadan geçmez, ölçüsüz iş geçer; çift imzalı işte eşik yoksa uyarı çıkar', () => {
    for (const i of isler) {
      const dolu = is(Object.entries(i.hucreler).map(([rol, c]) => ({ rol: rol as ImzaRolu, ...c })), { ad: i.ad, olcu: i.olcu ?? 'yok', tur: i.tur ?? 'standart' });
      const olculu = dolu.hucreler.filter((c) => c.eylem === 'onaylar').length > 1 && dolu.olcu !== 'yok';
      assert.equal(isHatalari(dolu).length > 0, olculu, i.ad);
      const esikUyarisi = (esik: string | null) => isUyarilari({ ...dolu, ciftImzaEsigi: esik }).some((u) => u.startsWith('Şablonda bu iş'));
      assert.deepEqual([esikUyarisi(null), esikUyarisi('900')], [i.ciftImzali === true, false], i.ad);
    }
  });
});

describe('fark listesi (4674 T26)', () => {
  const rev = (isler: ImzaIsi[], ek: Partial<ImzaRevizyonu> = {}): ImzaRevizyonu => ({
    id: 1, no: 1, belgeNo: 'ORN-1', belgeAdi: null, belgeSahibi: null, durum: 'yayinda', kurulKararNo: null, yururluk: null, degisiklikNotu: null, yayimZamani: null, surum: 1, kurallar: ['bir', 'iki'], isler, ...ek,
  });
  const yazi = (a: ImzaRevizyonu | null, b: ImzaRevizyonu) => revizyonFarklari(a, b).map((f) => `${f.baslik}: ${f.degisiklik}`);

  test('eklenen, çıkarılan ve limiti değişen iş ayrı satırdır; kopyalanan iş fark sayılmaz', () => {
    const eski = rev([is(TAM, { id: 10 }), is(TAM, { id: 11, ad: 'ORN giden' })]);
    assert.deepEqual(yazi(eski, rev([is(TAM, { id: 20, oncekiIsId: 10 }), is(TAM, { id: 21, ad: 'ORN giden', oncekiIsId: 11 })])), []);
    const degisen = [TAM[0]!, h('birim-muduru', { ustSinir: '4000' }), TAM[2]!];
    assert.deepEqual(yazi(eski, rev([is(degisen, { id: 20, oncekiIsId: 10 }), is(TAM, { id: 22, ad: 'ORN yeni' })])), [
      "ORN iş: Birim Müdürü: 3 bin TL'ye kadar yerine 4 bin TL'ye kadar", 'ORN yeni: Yeni iş eklendi', 'ORN giden: İş çıkarıldı',
    ]);
  });

  test('adı değişen iş aynı iştir; vekil limiti, eşik, belge no ve kural metni de fark listesindedir', () => {
    const eski = rev([is([h('genel-mudur', { vekil: 'genel-mudur-yardimcisi', vekilSiniri: '40' })], { id: 10 })]);
    const yeni = rev([is([h('genel-mudur', { vekil: 'genel-mudur-yardimcisi', vekilSiniri: '50' })], { id: 20, oncekiIsId: 10, ad: 'ORN yeni ad', ciftImzaEsigi: '900' })], { belgeNo: 'ORN-2', kurallar: ['bir', 'üç', 'dört'] });
    assert.deepEqual(yazi(eski, yeni), [
      'Belge: Belge no: ORN-1 yerine ORN-2', 'ORN yeni ad: Ad: ORN iş yerine ORN yeni ad', 'ORN yeni ad: Çift imza eşiği: boş yerine 900 TL',
      "ORN yeni ad: Genel Müdür: Sınırsız, Vekil: Genel Müdür Yardımcısı, 40 TL'ye kadar yerine Sınırsız, Vekil: Genel Müdür Yardımcısı, 50 TL'ye kadar",
      'Kural 2: Metni değişti', 'Kural 3: Eklendi',
    ]);
    assert.deepEqual(yazi(yeni, { ...yeni, isler: yeni.isler.map((i) => ({ ...i, oncekiIsId: i.id })), kurallar: ['bir'] }), ['Kural 2: Çıkarıldı', 'Kural 3: Çıkarıldı']);
  });

  test('işin her alanı fark listesine girer', () => {
    const tek = (ek: Partial<ImzaIsi>, id: number) => rev([is([], { id, oncekiIsId: id === 20 ? 10 : null, ...ek })]);
    const alanlar: [Partial<ImzaIsi>, Partial<ImzaIsi>, string][] = [
      [{ bolum: 'ORN A' }, { bolum: 'ORN B' }, 'Bölüm: ORN A yerine ORN B'],
      [{}, { aciklama: 'ORN' }, 'Açıklama: boş yerine ORN'],
      [{ gorus: 'ORN' }, {}, 'Önce görüşü alınır: ORN yerine boş'],
      [{}, { aramaSozcukleri: 'orn' }, 'Arama sözcükleri: boş yerine orn'],
      [{}, { tur: 'cift-sabit' }, 'Tür: Limite göre yerine Her zaman çift imza'],
      [{}, { olcu: 'yuzde' }, 'Limit neye göre: tutar yerine oran'],
    ];
    for (const [once, sonra, beklenen] of alanlar) assert.deepEqual(yazi(tek(once, 10), tek(sonra, 20)), [`ORN iş: ${beklenen}`]);
  });

  test('yazılı hücrede limit, birlikte imza ve kimin için olduğu da karşılaştırılır; ilk revizyonda her iş yenidir', () => {
    const tek = (c: ImzaHucresi, id: number, ek: Partial<ImzaIsi> = {}) => rev([is([c], { id, oncekiIsId: id === 20 ? 10 : null, ...ek })]);
    const farkVar = (a: Partial<ImzaHucresi>, b: Partial<ImzaHucresi>) => yazi(tek(h('genel-mudur', a), 10), tek(h('genel-mudur', b), 20)).length;
    assert.equal(farkVar({ metin: 'ORN', ustSinir: '5' }, { metin: 'ORN', ustSinir: '6' }), 1);
    assert.equal(farkVar({ eylem: 'metin', metin: 'ORN' }, { eylem: 'metin', metin: 'ORN', birlikte: true }), 1);
    assert.equal(farkVar({ metin: 'ORN', altMetin: 'a' }, { metin: 'ORN', altMetin: 'b' }), 1);
    assert.deepEqual(yazi(null, rev([is(TAM)], { belgeNo: null, kurallar: [] })), ['ORN iş: Yeni iş eklendi']);
  });
});
