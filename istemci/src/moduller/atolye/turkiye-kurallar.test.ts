import { describe, expect, it } from 'vitest';
import type { HaritaFirmasi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { DisFirma, DisFirmaIsi } from '#paylasilan/sozlesme/stok-dis-firmalar.ts';
import type { HaritaGorunumu } from '../../ortak/harita/Harita.tsx';
import {
  ayniYerde, disDurumu, disaridakiMiktar, fabrikayaOdakli, firmaAra, firmalariBirlestir, ilBul, kutuYazisi, listeSirasi, suzgectenGecer, yerlestir, yerliMi,
  type Firma, type YerliFirma,
} from './turkiye-kurallar.ts';
import turkiye from '../../ortak/harita/turkiye.json';

// Firma adları ve koordinatlar uydurmadır.
const ILLER = [{ ad: 'İstanbul', orta: [29, 41] }, { ad: 'Şanlıurfa', orta: [38.8, 37.2] }, { ad: 'Ankara', orta: [32.7, 39.8] }];
const is = (ek: Partial<DisFirmaIsi> = {}): DisFirmaIsi => ({
  yer: 'firmada', tur: 'fason', malzeme: 'ORN Kapak', miktar: '10', birim: 'adet', uretimEmriId: 1, emirNo: 'ORN-1', opNo: 20, adim: 'Kaplama', tarih: null, gecikme: null, ...ek,
});
const kayitli = (id: number, ek: Partial<HaritaFirmasi> = {}): HaritaFirmasi => ({ id, ad: `ORN Firma ${String(id)}`, tur: 'tedarikci', fason: false, il: 'Ankara', ilce: null, yurtDisi: false, enlem: 39.9, boylam: 32.8, ...ek });
const disarida = (firmaId: number, ek: Partial<DisFirma> = {}): DisFirma => ({ firmaId, ad: `ORN Firma ${String(firmaId)}`, tur: 'tedarikci', fason: true, il: 'Ankara', yurtDisi: false, enlem: null, boylam: null, isler: [is()], ...ek });
const firma = (id: number, ek: Partial<YerliFirma> = {}): YerliFirma => ({ ...kayitli(id), enlem: 39.9, boylam: 32.8, isler: [], yaklasik: false, ...ek });
// 44 px ~ 1 derece: 1280 genişlikte Türkiye'nin tamamı.
const gorunum = (en: number, boy: number, derecePx = 44): HaritaGorunumu => ({ en, boy, olcek: derecePx / 90, x: (b) => (b - 35.3) * derecePx + en / 2, y: (e) => (39 - e) * derecePx * 1.28 + boy / 2 });

describe('firmanın yeri', () => {
  it('il adı harf ve büyüklük farkıyla eşleşir, tam ad değilse eşleşmez', () => {
    expect(['istanbul', 'ISTANBUL', 'Sanliurfa', ' ANKARA '].map((m) => ilBul(m, ILLER)?.ad)).toEqual(['İstanbul', 'İstanbul', 'Şanlıurfa', 'Ankara']);
    expect([ilBul('Ankara/Ostim', ILLER), ilBul('Urfa', ILLER), ilBul(null, ILLER)]).toEqual([null, null, null]);
  });
  it('harita dosyasında 81 il vardır ve adları kendisiyle eşleşir', () => {
    expect(turkiye.iller).toHaveLength(81);
    expect(turkiye.iller.filter((i) => ilBul(i.ad.toLocaleUpperCase('tr'), turkiye.iller) !== i)).toEqual([]);
  });
  it('koordinatsız firma il merkezinde yaklaşık durur; ili de yoksa ya da yurt dışındaysa haritada değildir', () => {
    const l = firmalariBirlestir([
      kayitli(1), kayitli(2, { enlem: null, boylam: null, il: 'ankara' }), kayitli(3, { enlem: null, boylam: null, il: 'Bilinmeyen' }),
      kayitli(4, { yurtDisi: true, enlem: 48, boylam: 11 }), kayitli(5, { yurtDisi: true, enlem: null, boylam: null }),
    ], [], ILLER);
    expect(l.map((f) => [f.enlem, f.boylam, f.yaklasik, yerliMi(f)])).toEqual([
      [39.9, 32.8, false, true], [39.8, 32.7, true, true], [null, null, false, false], [48, 11, false, false], [null, null, false, false],
    ]);
  });
  it('iki okuma birleşir: işi olan firma bir kez, listede olmayan (pasif ya da yetkisiz okuma) işiyle gelir', () => {
    const l = firmalariBirlestir([kayitli(1), kayitli(2)], [disarida(2), disarida(9)], ILLER);
    expect(l.map((f) => [f.id, f.isler.length, f.enlem, f.yaklasik])).toEqual([[1, 0, 39.9, false], [2, 1, 39.9, false], [9, 1, 39.8, true]]);
  });
});

describe('dışarıdaki işin özeti', () => {
  it('birimler ayrı toplanır, gidecek parça dışarıda sayılmaz', () => {
    expect(disaridakiMiktar([is(), is({ yer: 'yolda', miktar: '2.5' }), is({ birim: 'kg', miktar: '7' }), is({ yer: 'gidecek', miktar: '100' })])).toBe('12,5 adet · 7 kg');
    expect(disaridakiMiktar([is({ yer: 'gidecek' })])).toBe('');
  });
  it('gecikme her şeyin önündedir; sonra gidecek, müşteriye yolda, en yakın dönüş', () => {
    const d = (...isler: DisFirmaIsi[]) => disDurumu({ isler });
    expect(d(is({ gecikme: 2 }), is({ gecikme: 5 }))).toEqual({ durum: 'durdu', metin: '5 gün geç' });
    expect(d(is({ yer: 'gidecek' }))).toEqual({ durum: 'sirada', metin: 'Gidecek' });
    expect(d(is({ yer: 'yolda', tur: 'sevkiyat', tarih: '2026-12-01' }))?.metin).toBe('Müşteriye yolda');
    expect(d(is({ tarih: '2026-12-20' }), is({ tarih: '2026-12-09' }), is({ yer: 'yolda', tur: 'sevkiyat', tarih: '2026-12-01' }))?.metin).toBe('Dönüş 09.12');
    expect(d(is())?.metin).toBe('Dışarıda');
    expect(d()).toBeNull();
  });
  it('süzgeç: hem müşteri hem tedarikçi olan ikisinde de görünür', () => {
    const f: Firma = firma(1, { tur: 'ikisi', fason: true, isler: [is()] });
    expect((['hepsi', 'isli', 'fason', 'musteri', 'tedarikci'] as const).filter((s) => suzgectenGecer(f, s))).toHaveLength(5);
    expect((['hepsi', 'isli', 'fason', 'musteri', 'tedarikci'] as const).filter((s) => suzgectenGecer(firma(2, { tur: 'musteri' }), s))).toEqual(['hepsi', 'musteri']);
  });
  it('arama firma, il, emir, malzeme ve işleme bakar; liste gecikenle başlar', () => {
    const f = firma(1, { isler: [is()] });
    expect(['orn firma', 'ANKARA', 'orn-1', 'kapak', 'kaplama', ''].every((m) => firmaAra(f, m))).toBe(true);
    expect(firmaAra(f, 'başka')).toBe(false);
    const l = [firma(3), firma(2, { isler: [is()] }), firma(4, { isler: [is({ gecikme: 1 })] })].sort(listeSirasi);
    expect(l.map((x) => x.id)).toEqual([4, 2, 3]);
  });
});

describe('kutuların yerleşimi', () => {
  // 81 ile dağılmış 400 firma; her onuncusunun işi var, bazıları gecikmiş.
  const cok = turkiye.iller.flatMap((il, p) => Array.from({ length: 5 }, (_, i) => firma(p * 5 + i + 1, {
    il: il.ad, enlem: il.orta[1]! + i * 0.03, boylam: il.orta[0]! + i * 0.04, isler: (p * 5 + i) % 10 === 0 ? [is({ gecikme: p % 7 === 0 ? 3 : null })] : [],
  })));
  const FABRIKA = { enlem: 39.95, boylam: 32.7 };
  for (const [ad, en, boy, yazi] of [['1280', 1200, 500, 1], ['768', 700, 600, 1], ['360', 320, 300, 1], ['360 büyük yazı', 320, 374, 1.3]] as const) {
    it(`${ad}: işi olan hiçbir firma kaybolmaz, kutular ne birbirinin ne fabrikanın üstüne gelir`, () => {
      const g = gorunum(en, boy, en / 20);
      const y = yerlestir(g, cok, FABRIKA, turkiye.iller, yazi);
      const isli = cok.filter((f) => f.isler.length > 0).map((f) => f.id);
      expect(y.kutular.flatMap((k) => k.uyeler).filter((f) => f.isler.length > 0).map((f) => f.id).sort((a, b) => a - b)).toEqual(isli);
      expect(y.isaretler.flatMap((k) => k.uyeler)).toHaveLength(cok.length);
      const cakisan = y.kutular.flatMap((a, i) => y.kutular.slice(i + 1).filter((b) => a.sol < b.sol + b.en && b.sol < a.sol + a.en && a.ust < b.ust + b.boy && b.ust < a.ust + a.boy));
      expect(cakisan).toEqual([]);
      const fx = g.x(FABRIKA.boylam), fy = g.y(FABRIKA.enlem);
      expect(y.isaretler.filter((q) => Math.abs(q.x - fx) < (en < 500 ? 20 : 60) * yazi && q.y > fy - 34 && q.y < fy)).toEqual([]);
      expect(y.kutular.filter((k) => k.sol < fx && k.sol + k.en > fx && k.ust < fy && k.ust + k.boy > fy)).toEqual([]);
      if (y.kutular.length > 1) expect(y.kutular.filter((k) => k.sol < 0 || k.ust < 0 || k.sol + k.en > en || k.ust + k.boy > boy)).toEqual([]);
    });
  }
  it('yaklaşınca birleşen kutular ayrılır; işi olmayanın adı ancak yakında yazılır', () => {
    const l = [firma(1, { isler: [is()] }), firma(2, { enlem: 39.95, boylam: 32.9, isler: [is()] }), firma(3, { enlem: 39.7, boylam: 32.6 })];
    const merkez = (px: number): HaritaGorunumu => ({ en: 1200, boy: 600, olcek: px / 90, x: (b) => (b - 32.8) * px + 600, y: (e) => (39.9 - e) * px + 300 });
    expect(yerlestir(merkez(44), l, null, [], 1).kutular.map((k) => k.uyeler.length)).toEqual([2]);
    expect(yerlestir(merkez(1000), l, null, [], 1).kutular.map((k) => k.baslik)).toEqual(['ORN Firma 1', 'ORN Firma 2', 'ORN Firma 3']);
    expect(yerlestir({ ...merkez(1000), en: 499, x: (b) => (b - 32.8) * 1000 + 250 }, l, null, [], 1).kutular.map((k) => k.baslik)).not.toContain('ORN Firma 3');
  });
  it('kutunun yazısı: tek firmada adı, toplu kutuda ili, firma ve geciken sayısı', () => {
    expect(kutuYazisi([firma(1, { isler: [is()] })], false)).toEqual({ baslik: 'ORN Firma 1', alt: '10 adet', durum: 'calisiyor' });
    expect(kutuYazisi([firma(1, { isler: [is()] })], true).alt).toBe('');
    expect(kutuYazisi([firma(1, { isler: [is({ gecikme: 4 })] })], true)).toEqual({ baslik: 'ORN Firma 1', alt: '4 gün geç', durum: 'durdu' });
    expect(kutuYazisi([firma(1)], false)).toEqual({ baslik: 'ORN Firma 1', alt: '', durum: 'bos' });
    expect(kutuYazisi([firma(1, { isler: [is()] }), firma(2, { isler: [is({ gecikme: 1 })] })], false)).toEqual({ baslik: 'Ankara', alt: '2 firma · 1 geç', durum: 'durdu' });
    expect(kutuYazisi([firma(1, { isler: [is()] }), firma(2, { il: 'Konya', isler: [is()] })], false)).toEqual({ baslik: 'Ankara +1 il', alt: '2 firma · 20 adet', durum: 'calisiyor' });
  });
  it('aynı yerdeki firmalar yaklaşarak ayrılmaz; fabrikaya yalnız yakında ve ortadayken girilir', () => {
    expect(ayniYerde([firma(1), firma(2, { enlem: 39.901 })])).toBe(true);
    expect(ayniYerde([firma(1), firma(2, { enlem: 39.95 })])).toBe(false);
    const g = (olcek: number, x: number): HaritaGorunumu => ({ en: 800, boy: 400, olcek, x: () => x, y: () => 200 });
    expect([fabrikayaOdakli(g(70, 400), FABRIKA), fabrikayaOdakli(g(40, 400), FABRIKA), fabrikayaOdakli(g(70, 700), FABRIKA)]).toEqual([true, false, false]);
  });
});
