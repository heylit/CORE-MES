import { describe, expect, it } from 'vitest';
import { cekilir, dalKutusu, gonderilir, secilebilirler, secilemezNedeni, seciliKalanlar, secimAmaci, secimOzeti, taslakMi } from './secim.ts';
import { dallar, satirlar, type Satir } from './kurallar.ts';
import { ornekCevap } from './ornek.ts';

// 4714: tablodan toplu seçimin kuralları. Veri uydurmadır (ornek.ts).
const HEPSI = { gonder: true, duzenle: true }, YALNIZ_GONDER = { gonder: true, duzenle: false }, YALNIZ_DUZENLE = { gonder: false, duzenle: true };
const c = ornekCevap();
const taban = satirlar(c, dallar(c, 'emir')).find((s) => s.is?.isEmriId === 12)!;
const s = (is: Partial<NonNullable<Satir['is']>>, h: Partial<NonNullable<Satir['hazirlik']>>): Satir => ({ ...taban, is: { ...taban.is!, ...is }, hazirlik: { ...taban.hazirlik!, maddeler: [], ...h } });

describe('toplu seçim kuralları (4714)', () => {
  it('hangi iş gönderilir, geri çekilir, doldurulur', () => {
    const hal = (x: Satir) => [gonderilir(x), cekilir(x), taslakMi(x)];
    expect(hal(s({}, { paket: 'draft' }))).toEqual([true, false, true]);
    expect(hal(s({}, { paket: null }))).toEqual([true, false, true]);
    expect(hal(s({}, { paket: 'published' }))).toEqual([false, true, false]);
    expect(hal(s({}, { paket: 'published', gonderilecek: 'degisti' }))).toEqual([true, true, false]);
    expect(hal(s({ durum: 'calisiyor' }, { paket: 'published' }))).toEqual([false, false, false]);
    expect(hal(s({ durum: 'calisiyor' }, { paket: 'published', gonderilecek: 'degisti' }))).toEqual([true, false, false]);
    expect(hal(s({ durum: 'durdu' }, { paket: 'published' }))).toEqual([false, false, false]);
    expect(hal(s({ durum: 'durdu', hazirlikDurdu: true }, { paket: 'published' }))).toEqual([false, true, false]);
    expect(hal(s({ durum: 'tamam' }, { paket: 'draft' }))).toEqual([false, false, false]);
    expect(hal(s({}, { paket: 'done' }))).toEqual([false, false, false]);
    expect(hal(s({ istasyonId: null }, { paket: 'draft' }))).toEqual([false, false, true]);
    // Madde şablonda kapalıyken iş yine seçilir; kararı bekleyen kalite adımı gönderilmez.
    const kapali = { maddeler: [{ madde: 'yayin' as const, hal: 'gerekmez' as const }] };
    expect([hal(s({}, { ...kapali, paket: 'draft' })), hal(s({}, { ...kapali, paket: 'published' })), hal(s({ durum: 'tamam' }, { ...kapali, paket: 'draft' }))]).toEqual([[true, false, true], [false, true, false], [false, false, false]]);
    expect(hal(s({}, { paket: 'draft', terminaleGitmez: true }))).toEqual([false, false, true]);
  });

  it('seçilemeyen iş nedenini söyler; istasyonsuz taslağı düzenleyebilen seçer', () => {
    const istasyonsuz = s({ istasyonId: null }, { paket: 'draft' });
    expect([secilemezNedeni(istasyonsuz, HEPSI), secilemezNedeni(istasyonsuz, YALNIZ_GONDER)]).toEqual([null, 'Planlamada kaynak bekliyor']);
    expect(secilemezNedeni(s({ durum: 'tamam' }, { paket: 'done' }), HEPSI)).toBe('İş bitti');
    expect(secilemezNedeni(s({ istasyonId: null }, { paket: null, maddeler: [{ madde: 'yayin', hal: 'gerekmez' }] }), YALNIZ_GONDER)).toBe('Planlamada kaynak bekliyor');
    expect(secilemezNedeni(s({}, { paket: 'draft', terminaleGitmez: true }), YALNIZ_GONDER)).toBe('Bu iş terminale gönderilmez');
    expect(secilemezNedeni(s({ durum: 'calisiyor' }, { paket: 'published' }), HEPSI)).toBe('Başlamış iş toplu çekilmez; işin Hazırlık sayfasından geri çekilir');
    expect(secilemezNedeni(s({}, { paket: 'published' }), YALNIZ_DUZENLE)).toBe('İş terminalde; geri çekme yetkiniz yok');
    expect(secilemezNedeni(s({ durum: 'durdu', hazirlikDurdu: true }, { paket: 'published' }), YALNIZ_DUZENLE)).toBe('İş terminalde; geri çekme yetkiniz yok');
  });

  it('kişi bakışında iki kişide görünen iş bir kez sayılır; istasyonsuz taslak gönderilecek sayısına girmez', () => {
    const iki = { ...c, isler: c.isler.map((i) => (i.isEmriId === 12 ? { ...i, kisiler: [{ id: 7, ad: 'ORN Kişi A' }, { id: 8, ad: 'ORN Kişi B' }] } : i)) };
    const l = satirlar(iki, dallar(iki, 'kisi'));
    expect(l.filter((x) => x.is?.isEmriId === 12)).toHaveLength(2);
    const secenek = secilebilirler(l, HEPSI);
    expect(secimOzeti(new Map([[12, 'gonder'], [13, 'cek']]), secenek, HEPSI)).toEqual({ sayi: 2, gonder: [12], cek: [13], taslak: [12], fazla: 0 });
    expect(secimOzeti(new Map([[12, 'gonder']]), new Map([[12, s({ istasyonId: null }, { paket: 'draft' })]]), HEPSI)).toMatchObject({ gonder: [], taslak: [12] });
    expect(secimOzeti(new Map([[12, 'gonder']]), secenek, YALNIZ_DUZENLE)).toMatchObject({ gonder: [], cek: [], taslak: [12] });
  });

  it('5560: iş seçildiği amaçla kalır; gönderilmek için seçilen terminale gidince, çekilmek için seçilen çekilince düşer', () => {
    const taslak = s({}, { paket: 'draft' }), terminalde = s({}, { paket: 'published' }), degisti = s({}, { paket: 'published', gonderilecek: 'degisti' });
    expect([taslak, s({ istasyonId: null }, { paket: 'draft' }), degisti, terminalde].map(secimAmaci)).toEqual(['gonder', 'gonder', 'gonder', 'cek']);
    const kalir = (once: Satir, simdi: Satir) => seciliKalanlar(new Map([[12, secimAmaci(once)]]), new Map([[12, simdi]])).size === 1;
    expect([kalir(taslak, taslak), kalir(taslak, terminalde), kalir(degisti, terminalde), kalir(taslak, degisti)]).toEqual([true, false, false, true]);
    // Bilerek çekilmek için seçilen işin planı bu arada değişse de seçim durur.
    expect([kalir(terminalde, terminalde), kalir(terminalde, degisti), kalir(terminalde, taslak)]).toEqual([true, true, false]);
    expect(seciliKalanlar(new Map([[12, 'gonder' as const]]), new Map()).size).toBe(0);
    // İstasyonsuz taslak gönderilemez ama paketi doldurulmak için seçili kalır.
    const istasyonsuz = s({ istasyonId: null }, { paket: 'draft' });
    expect([gonderilir(istasyonsuz), kalir(istasyonsuz, istasyonsuz)]).toEqual([false, true]);
  });

  it('5560: çekilmek için seçilen işin planı değişince iş gönderilecek sayılmaz; gönderilmek için seçilen sayılır', () => {
    const l = new Map([[12, s({}, { paket: 'published', gonderilecek: 'degisti' })]]);
    expect(secimOzeti(new Map([[12, 'cek']]), l, HEPSI)).toMatchObject({ sayi: 1, gonder: [], cek: [12] });
    expect(secimOzeti(new Map([[12, 'gonder']]), l, HEPSI)).toMatchObject({ sayi: 1, gonder: [12], cek: [12] });
  });

  it('200 iş gider, 201. iş fazladır', () => {
    const l = new Map(Array.from({ length: 212 }, (_, i) => [i + 1, s({ isEmriId: i + 1 }, { paket: 'draft' })] as const));
    const n = (k: number) => secimOzeti(new Map([...l.keys()].slice(0, k).map((id) => [id, 'gonder'])), l, HEPSI).fazla;
    expect([n(200), n(201), n(212)]).toEqual([0, 1, 12]);
  });

  it('dalın kutusu: hiçbiri, bir kısmı, hepsi, seçilebilir işi yok', () => {
    expect([dalKutusu([1, 2], new Set()), dalKutusu([1, 2], new Set([2, 9])), dalKutusu([1, 2], new Set([1, 2])), dalKutusu([], new Set([1]))])
      .toEqual([{ hal: 'bos', sayi: 0 }, { hal: 'kismi', sayi: 1 }, { hal: 'dolu', sayi: 2 }, { hal: 'kapali', sayi: 0 }]);
  });
});
