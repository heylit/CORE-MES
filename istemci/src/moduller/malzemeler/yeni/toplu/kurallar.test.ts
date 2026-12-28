import { describe, expect, it } from 'vitest';
import type { YazmaOlayi } from '../../../../ortak/arayuz/index.ts';
import * as K from '../kurallar/index.ts';
import type { KartKaydi } from '../tipler.ts';
import { Denetim, kaydedilirMi } from './denetim.ts';
import { firmaEsle } from './firma.ts';
import { belirsizOlcu, cinsBul, FORM_SOZU, olcuYazimi } from './hammadde.ts';
import { bosluEkle, hucreYaz, icerikAyniMi, kartHazirla, logoKoduIsle, olayUygula, oneriler, SATIR_SINIRI, secenekler, tedarikciIsle, turBul, yerlilikOku, type Alan, type TopluSatir } from './kurallar.ts';
import { baglam, kartlar, kayitlar, satir } from './test-verisi.ts';

const b = baglam();
const bak = (...l: TopluSatir[]) => { const m = new Denetim(kayitlar(), b).bak(l); return l.map((s) => m.get(s.id)!); };
const biri = (h: Partial<Record<Alan, string>>) => bak(satir(h))[0]!;

describe('toplu ekleme: satır denetimi', () => {
  it('K1: dört türün geçerli satırı hazırdır, kartın adı ve türü bugünkü kurallardan gelir', () => {
    const [ham, sarf, yari, mamul] = bak(
      satir({ tur: 'Hammadde', metin: '6082 T6 Ø50x3000', birim: secenekler('hammadde', satir({}), 'birim', b)[0]!.toLocaleLowerCase('tr') }), satir({ tur: 'Sarf', metin: 'ORN parmak freze', kat: 'Kesici takım', cesit: secenekler('sarf', satir({ kat: 'Kesici takım' }), 'cesit', b)[0]! }),
      satir({ tur: 'Yarı mamul', metin: 'ORN braket', kat: secenekler('yarimamul', satir({}), 'kat', b)[0]!, resim: 'ORN-R-1' }), satir({ tur: 'Mamul', metin: 'ORN gövde', resim: 'ORN-R-2' }),
    );
    expect([ham!.tur, sarf!.tur, yari!.tur, mamul!.tur]).toEqual(['hazir', 'hazir', 'hazir', 'hazir']);
    expect(ham!.plan!.kayit).toMatchObject({ tur: 'hammadde', grade: '6082', form: 'cubuk', dims: { d: 50, l: 3000 }, opts: { durum: 'T6' } });
    expect(ham!.ad).toContain('6082');
    expect(mamul!.plan!.kayit!.g).toMatchObject({ ad: 'ORN gövde', resim: 'ORN-R-2' });
  });
  it('tür yazılmadıysa kaliteden hammadde anlaşılır; anlaşılmıyorsa tür istenir', () => {
    expect(biri({ metin: '6082 T6 Ø50x3000' })).toMatchObject({ tur: 'hazir', okunanTur: 'hammadde' });
    expect(biri({ metin: 'ORN conta' })).toMatchObject({ tur: 'eksik', hucre: 'tur', kisa: 'Tür seçilmedi' });
  });
  it('demirbaş, hizmet ve ticari mal nedeniyle birlikte reddedilir; bilinmeyen tür hatadır', () => {
    for (const t of ['Demirbaş', 'demirbas', 'Hizmet', 'Ticari mal']) expect(biri({ tur: t, metin: 'ORN tezgah' })).toMatchObject({ tur: 'hata', hucre: 'tur', neden: expect.stringContaining('"Yeni malzeme" ile açılır') as string });
    expect(biri({ tur: 'Kumaş', metin: 'ORN' })).toMatchObject({ tur: 'hata', kisa: 'Tür bilinmiyor' });
    expect([turBul('yarı mamül'), turBul('SARF'), turBul('Sarf malzemesi')]).toEqual(['yarimamul', 'sarf', 'sarf']);
  });
  it('K12: yazılmayan boy uydurulmaz; okunamayan sözcük uyarıda yazar', () => {
    expect(biri({ metin: '6082 T6 Ø50' })).toMatchObject({ tur: 'eksik', hucre: 'metin', kisa: expect.stringMatching(/yazılmadı$/) as string, plan: null });
    const x = biri({ metin: '6082 T6 Ø50x3000 ornsoz' });
    expect(x).toMatchObject({ tur: 'uyari', neden: 'Okunamayan yazı: ornsoz' });
  });
  it.each([
    ['6082 Ø1.500x3000', null], ['6082 Ø1,5x3000', { d: 1.5, l: 3000 }], ['6082 Ø50x1.500,00', { d: 50, l: 1500 }], ['6082 Ø50x3 000', { d: 50, l: 3000 }],
    ['6082 Ø12.7x3000', { d: 12.7, l: 3000 }], ['6082 Ø50 mm x 3000 mm', { d: 50, l: 3000 }], ['1.4301 Ø50x3000', { d: 50, l: 3000 }], ['6082 lama 20x40x3 000', { a: 40, b: 20, l: 3000 }],
  ] as const)('K10: %s', (metin, olcu) => {
    const x = biri({ metin });
    if (olcu === null) expect(x).toMatchObject({ tur: 'hata', kisa: '1.500 belirsiz', neden: '1.500 belirsiz: 1500 mi, 1,500 mi?' });
    else { expect(x.tur).toBe('hazir'); expect(x.plan!.kayit!.dims).toEqual(olcu); }
  });
  it('K10: ölçü yazımı yalnız ölçüye dokunur', () => {
    expect(olcuYazimi('ORN 100 200 parça')).toBe('ORN 100 200 parça');
    expect([belirsizOlcu('1.4301'), belirsizOlcu('1.500,00'), belirsizOlcu('12.500')]).toEqual([null, null, '12.500']);
  });
  it('türde olmayan alanın yazısı karta geçmez ve söylenir', () => {
    const x = biri({ tur: 'Hammadde', metin: '6082 T6 Ø50x3000', resim: 'ORN-R-1', rev: 'A' });
    expect(x).toMatchObject({ tur: 'uyari', neden: 'Hammadde kartında Teknik resim no, Revizyon yok; yazılan karta geçmez' });
    expect(x.plan!.kayit!.g['resim']).toBeUndefined();
  });
  it('listede olmayan birim gönderilmeden söylenir', () => {
    expect(biri({ metin: '6082 T6 Ø50x3000', birim: 'ORNBIRIM' })).toMatchObject({ tur: 'hata', hucre: 'birim', kisa: 'Birim listede yok' });
  });
  it('sarfta kategori, çeşit ve kaynak sarfında sınıflandırma istenir; hepsi tablodan yazılır', () => {
    expect(biri({ tur: 'Sarf', metin: 'ORN tel' })).toMatchObject({ tur: 'eksik', hucre: 'kat' });
    expect(biri({ tur: 'Sarf', metin: 'ORN tel', kat: 'Olmayan' })).toMatchObject({ tur: 'hata', hucre: 'kat', kisa: 'Kategori bulunamadı' });
    const kaynak = b.t.SARF_KAT['kaynak']!;
    const cesit = secenekler('sarf', satir({ kat: kaynak.ad }), 'cesit', b);
    expect(cesit.length).toBeGreaterThan(0);
    expect(biri({ tur: 'Sarf', metin: 'ORN tel', kat: kaynak.ad, cesit: cesit[0]! })).toMatchObject({ tur: 'eksik', hucre: 'kalite', kisa: 'Sınıflandırma yazılmadı' });
    const x = biri({ tur: 'Sarf', metin: 'ORN tel', kat: kaynak.ad, cesit: cesit[0]!, kalite: secenekler('sarf', satir({ kat: kaynak.ad }), 'kalite', b)[0]! });
    expect(x.tur).toBe('hazir');
    expect(x.plan!.kayit!.g).toMatchObject({ kat: 'kaynak', tur: cesit[0], sinif: 'AWS A5.18 ER70S-6' });
    expect(biri({ tur: 'Sarf', metin: 'ORN freze', kat: 'Kesici takım', cesit: 'Parmak freze', kalite: 'X' })).toMatchObject({ tur: 'uyari', neden: expect.stringContaining('kullanılmıyor') as string });
  });
  it('aynı malzeme katalogda ya da tabloda varsa gerekçesiz kaydedilmez; ilk satır geçer', () => {
    const l = [satir({ metin: 'C45 Ø50x1000' }), satir({ metin: '6082 Ø40x3000' }), satir({ metin: '6082 Ø40x3000' })];
    const s = bak(...l);
    expect([s[0]!.ayni, s[1]!.tur, s[2]!.ayni]).toEqual([['HM-MET-C45-0001'], 'hazir', ['2. satır']]);
    expect(l.map((x, i) => kaydedilirMi(x, s[i]))).toEqual([false, true, false]);
    const g = { ...l[0]!, gerekce: 'ORN ayrı izlenecek' };
    const x = bak(g)[0]!;
    expect([x.tur, kaydedilirMi(g, x)]).toEqual(['uyari', true]);
  });
  it('E12: gerekçe satırın kimliği değişince düşer, birim değişince kalır; reddedilen satır düzeltilince reddi kalkar', () => {
    const s = satir({ metin: 'C45 Ø50x1000' }, { gerekce: 'ORN ayrı izlenecek', ret: 'olmadı', kart: 't1' });
    expect(hucreYaz(s, 'birim', 'boy')).toMatchObject({ gerekce: 'ORN ayrı izlenecek', kart: 't1' });
    expect(hucreYaz(s, 'metin', 'C45 Ø60x1000').gerekce).toBeUndefined();
    expect(hucreYaz(s, 'birim', 'boy').ret).toBeUndefined();
    expect(hucreYaz({ ...s, farkli: true }, 'metin', 'x')).toMatchObject({ ret: 'olmadı', farkli: true });
  });
  it('adı farklı çeşit için yazılan neden, öteki satırın adı sonradan aynı olunca sayılmaz; aynı adlı olan önce söylenir', () => {
    const uc = (metin: string, ek: Partial<TopluSatir> = {}) => satir({ tur: 'Sarf', metin, kat: 'Kesici takım', cesit: 'Parmak freze' }, ek);
    const neden = { gerekce: 'ORN çapları farklı', gerekceAd: true as const };
    const [a, y, son] = [uc('ORN uç A'), uc('ORN uç B', neden), uc('ORN uç B')];
    expect(bak(a, y).map((x) => x.tur)).toEqual(['hazir', 'uyari']);
    const l = [hucreYaz(a, 'metin', 'ORN uç B'), y];
    const s = bak(...l);
    expect([s[1]!.tur, s[1]!.adFarkli, kaydedilirMi(y, s[1])]).toEqual(['ayni', false, false]);
    expect(bak(l[0]!, uc('ORN uç B', { gerekce: 'ORN ayrı izlenecek' }))[1]!.tur).toBe('uyari');
    expect(bak(a, y, son)[2]).toMatchObject({ tur: 'ayni', kisa: 'Aynısı: 2. satır' });
    expect(hucreYaz(y, 'metin', 'x')).not.toHaveProperty('gerekceAd');
  });
  it('kartı sunucuda farklı duran satır düzenlense de yeniden gönderilmez', () => {
    const s = satir({ metin: '6082 Ø40x3000' }, { kart: 't1', ret: 'farklı', farkli: true });
    const x = bak(s)[0]!;
    expect([x.tur, x.neden, kaydedilirMi(s, x)]).toEqual(['hata', 'farklı', false]);
  });
  it('cevabı kaybolan satır kendi kartını aynısı saymaz', () => {
    const s = satir({ metin: 'C45 Ø50x1000' }, { kart: 'mornek1', ret: 'cevap yok' });
    const x = bak(s)[0]!;
    expect([x.ayni, kaydedilirMi(s, x)]).toEqual([[], true]);
  });
});

describe('toplu ekleme: hammadde hücreleri (5430)', () => {
  const hucreli = { tur: 'Hammadde', kat: 'Alüminyum (dövme / hadde)', cesit: 'Yuvarlak çubuk', kalite: '6082', olcu: 'Ø40x3000', durum: 'T6' };
  const kart = (h: Partial<Record<Alan, string>>) => { const x = biri(h); return [x.tur, x.neden, x.plan?.kayit && { cls: x.plan.kayit.cls, grade: x.plan.kayit.grade, form: x.plan.kayit.form, dims: x.plan.kayit.dims, durum: x.plan.kayit.opts['durum'] }]; };
  it('hücrelerden yazılan hammadde, tek yazıyla yazılanla aynı kartı verir; birim yazılmazsa varsayılan görünür', () => {
    expect(biri(hucreli).tur).toBe('hazir');
    expect(kart(hucreli)).toEqual(kart({ metin: '6082 T6 Ø40x3000' }));
    const varsayilan = K.finalBirim(biri(hucreli).plan!.kayit!, b);
    expect(biri(hucreli).okunan.birim).toBe(varsayilan);
    expect(biri({ ...hucreli, birim: 'adet' }).plan!.kayit!.com.birim).toBe('adet');
  });
  it('yazıdan okunan hücreler görünür ve kopyalanınca aynı malzemeyi verir', () => {
    for (const metin of ['6082 T6 Ø40x3000', '304 levha 3x1500x3000', 'C45 lama 60x20x3000', '6082 boru 60x5x3000', 'S355 kutu 80x40x3x6000', '6082 Ø12,7x3000']) {
      const x = biri({ metin });
      const { birim: _birim, ...okunan } = x.okunan;
      expect(Object.values(okunan).every((v) => v !== ''), metin).toBe(true);
      expect(kart({ tur: 'Hammadde', ...okunan }), metin).toEqual(kart({ metin }));
    }
  });
  it('yazı ile hücre çelişirse hücre geçer ve söylenir; eşit olan söylenmez', () => {
    expect(kart({ metin: '6082 T6 Ø40x3000', kalite: '7075' })).toMatchObject(['uyari', 'Malzeme yazısında 6082 var; Kalite hücresindeki 7075 geçerli', { grade: '7075', dims: { d: 40, l: 3000 } }]);
    expect(kart({ metin: '6082 T6 Ø40x3000', olcu: 'Ø45x3000' })).toMatchObject(['uyari', 'Malzeme yazısındaki ölçü değil, Ölçü hücresi geçerli', { dims: { d: 45, l: 3000 } }]);
    expect(kart({ metin: '6082 lama 40x20x3000', cesit: 'Blok' })[1]).toBe('Malzeme yazısından Lama / kare okunuyor; Form hücresindeki Blok geçerli');
    expect(kart({ metin: '6082 T6 Ø40x3000', kalite: '6082', olcu: 'Ø40x3000', cesit: 'Yuvarlak çubuk' })[0]).toBe('hazir');
    expect(kart({ metin: '6082 lama', olcu: '40x20x3000' })).toMatchObject(['hazir', '', { form: 'lama', dims: { a: 40, b: 20, l: 3000 } }]);
  });
  it('eksik ya da yanlış hücre adıyla gösterilir', () => {
    const { kalite: _k, ...kalitesiz } = hucreli; const { olcu: _o, ...olcusuz } = hucreli;
    expect(biri(kalitesiz)).toMatchObject({ tur: 'eksik', hucre: 'kalite', kisa: 'Kalite yazılmadı' });
    expect(biri(olcusuz)).toMatchObject({ tur: 'eksik', hucre: 'olcu' });
    expect(biri({ ...hucreli, olcu: 'Ø40' })).toMatchObject({ tur: 'eksik', hucre: 'olcu', kisa: 'Boy yazılmadı' });
    expect(biri({ ...hucreli, olcu: 'Ø1.500x3000' })).toMatchObject({ tur: 'hata', hucre: 'olcu', kisa: '1.500 belirsiz' });
    expect(biri({ ...hucreli, olcu: 'Ø40x3000 ornsoz' })).toMatchObject({ tur: 'hata', hucre: 'olcu', kisa: 'Ölçü okunamadı' });
    expect(biri({ ...hucreli, kalite: 'ORNYOK' })).toMatchObject({ tur: 'hata', hucre: 'kalite', kisa: 'Kalite listede yok' });
    expect(biri({ ...hucreli, kat: 'ORNYOK' })).toMatchObject({ tur: 'hata', hucre: 'kat', kisa: 'Cins bilinmiyor' });
    expect(biri({ ...hucreli, cesit: 'ORNYOK' })).toMatchObject({ tur: 'hata', hucre: 'cesit', kisa: 'Form bilinmiyor' });
    expect(biri({ ...hucreli, kat: 'Paslanmaz çelik' })).toMatchObject({ tur: 'hata', hucre: 'kalite', kisa: 'Cins ve kalite uymuyor' });
  });
  it('formun istediğinden çok ölçü yazılınca kart açılmaz; hangi sayının atılacağı uydurulmaz', () => {
    expect(biri({ ...hucreli, olcu: '50x20x3000' })).toMatchObject({ tur: 'hata', hucre: 'olcu', kisa: 'Ölçü sayısı fazla' });
    expect(biri({ metin: '6082 lama 50x20x10x3000' })).toMatchObject({ tur: 'hata', hucre: 'metin', kisa: 'Ölçü sayısı fazla' });
    expect(biri({ ...hucreli, cesit: 'Lama / kare', olcu: '50 x 20 x 3000 mm' }).tur).toBe('hazir');
  });
  it('listeden seçilen her durum ve kalite olduğu gibi yazılır; yarım sert çeyrek sert olmaz, tek harfli kalite tanınır', () => {
    for (const durum of ['¼ sert (ASTM A666)', '½ sert (ASTM A666)', '¾ sert (ASTM A666)']) expect(biri({ tur: 'Hammadde', kat: 'Paslanmaz çelik', cesit: 'levha', kalite: '304', olcu: '3x1500x3000', durum }).plan!.kayit!.opts['durum']).toBe(durum);
    expect(biri({ tur: 'Hammadde', cesit: 'Yuvarlak çubuk', kalite: 'W', olcu: 'Ø10x300' })).toMatchObject({ tur: 'hazir', okunan: { kalite: 'W' } });
  });
  it('hücredeki kalite yazıdakinden başkaysa yazının durumu taşınmaz; kalite hücresine yazılan durum okunur', () => {
    const durumu = (h: Partial<Record<Alan, string>>) => biri({ tur: 'Hammadde', metin: '6082 T6 Ø40x3000', ...h }).plan!.kayit!.opts['durum'];
    expect([durumu({}), durumu({ kalite: '7075' }), durumu({ kalite: '7075 T651' }), durumu({ durum: 't651' })]).toEqual(['T6', undefined, 'T651', 'T651']);
  });
  it('yerlilik 0 yazılınca karta 0 geçer', () => {
    expect(biri({ tur: 'Mamul', metin: 'Örnek gövde', yerli: '0' }).plan!.kayit!.g.yerlilik).toBe(0);
  });
  it('cins kısa yazılabilir; W.Nr. ve AISI karşılığı kaliteye çevrilir; tür yazılmadıysa kaliteden anlaşılır', () => {
    expect(cinsBul('alüminyum', b).length).toBeGreaterThan(1);
    expect(biri({ kat: 'Paslanmaz', cesit: 'levha', kalite: '1.4301', olcu: '3x1500x3000' })).toMatchObject({ tur: 'hazir', okunanTur: 'hammadde', okunan: { kat: 'Paslanmaz çelik', kalite: '304' } });
  });
  it('kalite önerisi seçilen cinsle, durum önerisi kaliteyle daralır; formların sözü okunur', () => {
    const hepsi = oneriler('hammadde', satir({}), 'kalite', b);
    const al = oneriler('hammadde', satir({ kat: hucreli.kat }), 'kalite', b);
    expect([al.length > 0 && al.length < hepsi.length, al.some((x) => x.metin === '6082'), al.some((x) => x.metin === '304')]).toEqual([true, true, false]);
    expect(oneriler('hammadde', satir({ kalite: '6082' }), 'durum', b).map((x) => x.metin)).toContain('T6');
    for (const [k, f] of Object.entries(b.t.FORMS)) expect([k, K.metinAyristir(`${FORM_SOZU[k]} 5`, b).form], f.ad).toEqual([k, k]);
  });
});

describe('toplu ekleme: parça bilgileri (5430)', () => {
  it('revizyon, müşteri parça kodu ve yerlilik mamul ile yarı mamul kartına geçer', () => {
    const ek = { resim: 'ORN-R-9', rev: 'B', musteri: 'ORN-M-1', yerli: '%60,5' };
    for (const h of [{ tur: 'Mamul', metin: 'ORN kapak', ...ek }, { tur: 'Yarı mamul', metin: 'ORN burç', kat: secenekler('yarimamul', satir({}), 'kat', b)[0]!, ...ek }]) {
      const s = satir(h); const x = bak(s)[0]!;
      expect(x.tur).toBe('hazir');
      expect(kartHazirla(x, { ...s, kart: 't1' }, null, [], b).g).toMatchObject({ resim: 'ORN-R-9', rev: 'B', musteri: 'ORN-M-1', yerlilik: 60.5 });
    }
  });
  it('yerlilik 0-100 arasıdır; okunamayan yazı gönderilmez', () => {
    expect(['0', '100', '60 %', '12,25', '101', '-5', '12,345', 'yüzde elli'].map(yerlilikOku)).toEqual([0, 100, 60, 12.25, null, null, null, null]);
    expect(biri({ tur: 'Mamul', metin: 'ORN kapak', yerli: '120' })).toMatchObject({ tur: 'hata', hucre: 'yerli', kisa: 'Yerlilik okunamadı' });
  });
  it('aynı müşteri kodu aynı parça sayılır; aynı resmin başka revizyonu yalnız uyarır', () => {
    const m = (metin: string, h: Partial<Record<Alan, string>>) => satir({ tur: 'Mamul', metin, ...h });
    expect(bak(m('ORN a', { musteri: 'ORN-M-1' }), m('ORN b', { musteri: 'orn-m-1' }))[1]!.tur).toBe('ayni');
    expect(bak(m('ORN a', { resim: 'ORN-R-1', rev: 'A' }), m('ORN a', { resim: 'ORN-R-1', rev: 'B' }))[1]!.tur).not.toBe('ayni');
    expect(hucreYaz(m('ORN a', {}), 'rev', 'B')).not.toHaveProperty('gerekce');
  });
});

describe('toplu ekleme: tablo ve kart', () => {
  const olay = (o: Partial<YazmaOlayi>): YazmaOlayi => ({ kaynak: 'yapistir', grup: null, hucreler: [], ayni: [], yazilmayan: [], yeniSatirlar: [], sigmayanSatir: 0, sigmayanSutun: 0, baslikli: false, gizliSutunlar: [], ...o });
  it('altta hep boş satır durur, 200 satır aşılmaz', () => {
    expect(bosluEkle([]).length).toBe(20);
    expect(bosluEkle(Array.from({ length: 30 }, () => satir({ metin: 'ORN' }))).length).toBe(33);
    expect(bosluEkle(Array.from({ length: 199 }, () => satir({ metin: 'ORN' }))).length).toBe(SATIR_SINIRI);
  });
  it('yapıştırma bir kerede işlenir; kartı açılmış satıra yazılmaz', () => {
    const l = [satir({ metin: 'ORN 1' }), satir({ metin: 'ORN 2' }, { kod: 'ORN-1' })];
    const y = olayUygula(l, olay({
      hucreler: [{ satir: l[0]!.id, sutun: 'birim', metin: ' boy ', deger: 'boy' }, { satir: l[1]!.id, sutun: 'metin', metin: 'X', deger: 'X' }],
      yeniSatirlar: [{ hucreler: { metin: { metin: 'ORN 3', deger: 'ORN 3' } }, yazilmayan: [] }],
    }));
    expect(y.slice(0, 3).map((s) => s.h)).toEqual([{ metin: 'ORN 1', birim: 'boy' }, { metin: 'ORN 2' }, { metin: 'ORN 3' }]);
    expect(l[0]!.h).toEqual({ metin: 'ORN 1' });
  });
  it('kart taslak, satırın kimliğiyle ve bağlı firmayla hazırlanır; gerekçe karta geçer', () => {
    const s = satir({ metin: 'C45 Ø50x1000', ted: 'ORN Çelik', erp: 'ORN-77' }, { kart: 't-kimlik', gerekce: 'ORN ayrı izlenecek' });
    const k = kartHazirla(bak(s)[0]!, s, { id: 5, ad: 'ORN Çelik A', kod: null }, [], b);
    expect(k).toMatchObject({ id: 't-kimlik', onay: { durum: 'taslak' }, com: { ted: 'ORN Çelik A', tedId: 5, eskiKod: 'ORN-77' }, mukerrerOnay: { neden: 'ORN ayrı izlenecek', kartlar: ['HM-MET-C45-0001'] } });
    expect(k.rev!.at(-1)!.not).toBe('Toplu ekleme');
    expect(K.kartOzeti(k, b)).toMatchObject({ onay_durumu: 'taslak', mukerrer_gerekcesi: 'ORN ayrı izlenecek' });
  });
  it('S2: içerik karşılaştırması sunucunun yazdığı kod, onay, geçmiş ve zamanı saymaz; ölçü, ad ve firma sayılır', () => {
    const s = satir({ metin: '6082 T6 Ø40x3000' }, { kart: 't1' });
    const k = kartHazirla(bak(s)[0]!, s, null, [], b);
    const sunucu = JSON.parse(JSON.stringify({ ...k, onay: { durum: 'taslak', red: { by: 1 } }, rev: [], updatedAt: 1, com: { ...k.com, kod: 'BASKA' } })) as KartKaydi;
    expect(icerikAyniMi(k, sunucu)).toBe(true);
    expect(icerikAyniMi(k, { ...sunucu, dims: { ...sunucu.dims, l: 2000 } })).toBe(false);
    expect(icerikAyniMi(k, { ...sunucu, com: { ...sunucu.com, ad: 'ORN' } })).toBe(false);
    expect(icerikAyniMi(k, { ...sunucu, com: { ...sunucu.com, tedId: 9 } })).toBe(false);
    expect(icerikAyniMi(k, { ...sunucu, com: { ...sunucu.com, birim: 'boy' } })).toBe(false);
  });
  it('tedarikçi: tek eşleşen bağlanır, aranırken satır bekler, bulunamazsa uyarıyla geçer; aynı adda iki firma tahmin edilmez', () => {
    const s = satir({ metin: '6082 Ø40x3000', ted: 'orn çelik' });
    const x = bak(s)[0]!;
    const f = (id: number, ad: string) => ({ id, ad, kod: null });
    expect(firmaEsle('orn  çelik', [f(1, 'ORN Çelik'), f(2, 'ORN Çelik 2')])).toEqual({ durum: 'bulundu', firma: f(1, 'ORN Çelik') });
    expect(tedarikciIsle(x, s, { durum: 'araniyor' })).toMatchObject({ tur: 'eksik', hucre: 'ted' });
    const iki = tedarikciIsle(x, s, firmaEsle('ORN Çelik', [f(1, 'ORN Çelik'), f(2, 'ORN Çelik')]));
    expect(iki).toMatchObject({ tur: 'uyari', kisa: 'Tedarikçi bağlanmadı' });
    expect(kaydedilirMi(s, iki)).toBe(true);
    expect(tedarikciIsle(x, s, { durum: 'bulundu', firma: f(1, 'ORN Çelik') })).toBe(x);
    // Cevabı kaybolan satır firmasız gitse sunucudaki kartından farklı görünürdü.
    const ret = { ...s, kart: 't1', ret: 'cevap yok' };
    const y = bak(ret)[0]!;
    expect(kaydedilirMi(ret, tedarikciIsle(y, ret, { durum: 'araniyor' }))).toBe(false);
    expect(tedarikciIsle(y, ret, firmaEsle('orn çelik', []))).toBe(y);
  });
});

describe('toplu ekleme: ERP kodu (E10)', () => {
  it("Logo'da olan kod uyarır, kaydı durdurmaz; eksik satırın kendi nedeni kalır; tabloda ikinci kez yazılan kod nedenini sorar", () => {
    const s = satir({ tur: 'Mamul', metin: 'ORN gövde', erp: 'orn 1' });
    const x = bak(s)[0]!;
    expect(logoKoduIsle(x, s, undefined)).toBe(x);
    const y = logoKoduIsle(x, s, { kod: 'ORN1', ad: 'ORN eski gövde' });
    expect(y).toMatchObject({ tur: 'uyari', kisa: "Logo'da var", hucre: 'erp', neden: `"ORN1" Logo'da var: ORN eski gövde` });
    expect(kaydedilirMi(s, y)).toBe(true);
    const eksik = satir({ tur: 'Sarf', metin: 'ORN gözlük', erp: 'ORN1' });
    const z = bak(eksik)[0]!;
    expect(logoKoduIsle(z, eksik, { kod: 'ORN1', ad: null })).toBe(z);
    expect(bak(s, satir({ tur: 'Mamul', metin: 'ORN kapak', erp: 'ORN 1' }))[1]).toMatchObject({ tur: 'ayni', ayni: ['1. satır'] });
  });
});

describe('toplu ekleme: önbellek', () => {
  const ozet = (m: Map<string, { tur: string; neden: string; ayni: string[]; adFarkli: boolean }>, l: readonly TopluSatir[]) => l.map((s) => { const x = m.get(s.id)!; return `${x.tur}|${x.neden}|${x.ayni.join()}|${String(x.adFarkli)}`; });
  it('K7: üç özdeş satırda biri çıkınca, değişince ve kaydolunca uyarılar yeniden doğrudur', () => {
    const l = [1, 2, 3].map(() => satir({ metin: '6082 Ø40x3000' }));
    const d = new Denetim(kayitlar(), b);
    const turler = (x: TopluSatir[]) => { const m = d.bak(x); return x.map((s) => m.get(s.id)!.ayni.join()); };
    expect(turler(l)).toEqual(['', '1. satır', '1. satır,2. satır']);
    expect(turler(l.slice(1))).toEqual(['', '1. satır']);
    expect(turler([l[0]!, hucreYaz(l[1]!, 'metin', '6082 Ø41x3000'), l[2]!])).toEqual(['', '', '1. satır']);
    expect(turler([{ ...l[0]!, kod: 'ORN-1' }, l[1]!, l[2]!])).toEqual(['', '', '2. satır']);
    expect(turler(l)).toEqual(['', '1. satır', '1. satır,2. satır']);
  });
  it('K8: 200 satırda tek hücre değişince katalog yalnız o satır için taranır', () => {
    let tarama = 0;
    const l = kayitlar();
    const sayan = Object.assign([...l], { [Symbol.iterator]: function* () { tarama += 1; yield* l; } });
    const satirlar = Array.from({ length: 200 }, (_, i) => satir({ metin: `6082 Ø${String(10 + i)}x3000` }));
    const d = new Denetim(sayan, b);
    d.bak(satirlar);
    const ilk = tarama;
    tarama = 0;
    const yeni = satirlar.map((s, i) => (i === 50 ? hucreYaz(s, 'metin', '6082 Ø11x3000') : s));
    const m = d.bak(yeni);
    expect([ilk, tarama]).toEqual([200, 1]);
    expect(m.get(yeni[50]!.id)!.ayni).toEqual(['2. satır']);
  });
  it('K9: rastgele 100 işlemde önbellekli sonuç baştan hesaplanana eşittir', () => {
    let tohum = 5370;
    const sayi = (n: number) => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return tohum % n; };
    const metinler = ['C45 Ø50x1000', '6082 Ø40x3000', '6082 Ø41x3000', '6082 Ø40', 'ORN conta', '', '304 levha 3x1500x3000', '6082 Ø1.500x3000'];
    const d = new Denetim(kayitlar(), b);
    const gecmis: TopluSatir[][] = [];
    let l = Array.from({ length: 8 }, () => satir({}));
    for (let i = 0; i < 100; i += 1) {
      gecmis.push(l);
      const r = sayi(l.length || 1); const s = l[r];
      const is = sayi(6);
      if (is === 0 && l.length > 3) l = l.filter((_, k) => k !== r);
      else if (is === 1 && s) l = [...l.slice(0, r + 1), satir({ ...s.h }), ...l.slice(r + 1)];
      else if (is === 2 && gecmis.length > 2) l = gecmis[gecmis.length - 1 - sayi(2)]!;
      else if (is === 3) l = l.map((x, k) => (k === r ? hucreYaz(x, 'erp', ['', 'ORN-1', 'ORN-2'][sayi(3)]!) : x));
      else l = l.map((x, k) => (k === r || k === r + 1 ? hucreYaz(x, 'metin', metinler[sayi(metinler.length)]!) : x));
      expect(ozet(d.bak(l), l)).toEqual(ozet(new Denetim(kayitlar(), b).bak(l), l));
    }
  });
  it('kart listesi değişince yeni kart aynısı sayılır', () => {
    const s = satir({ metin: '6082 Ø40x3000' }, { kart: 't1' });
    const k = kartHazirla(bak(s)[0]!, s, null, [], b);
    const yeni = [...kartlar, { kimlik: 't1', no: 9, surum: 1, kayit: { ...k, com: { ...k.com, kod: 'ORN-9' } } }];
    const y = satir({ metin: '6082 Ø40x3000' });
    expect(new Denetim(kayitlar(yeni), baglam(yeni)).bak([y]).get(y.id)!.ayni).toEqual(['ORN-9']);
  });
});
