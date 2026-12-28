import { describe, expect, it } from 'vitest';
import { depoKartiMi, depoParcalari, parcaIsi, secilenParca, type DepoKartiCevabi } from './depo-karti-kurallar.ts';
import { fasonIsi, gelen, kartCevabi, SIRADAKI, type Satir } from './depo-karti-ornek.ts';

const isler = (c: DepoKartiCevabi, fasoncu = true) =>
  depoParcalari(c).map((p, _i, parcalar) => ({ p, is: parcaIsi(p, { parcalar, emirDurumu: c.depoKarti.emirDurumu, engel: c.depoKarti.engel, fasoncu, fasonIsleri: c.fasonIsleri ?? [] }) }));
const tek = (s: Satir, ek: Parameters<typeof kartCevabi>[1] = {}, fasoncu = true) => {
  const l = isler(kartCevabi([s], ek), fasoncu);
  expect(l).toHaveLength(1);
  return l[0]!.is;
};
const EMIR = (emirDurumu: DepoKartiCevabi['depoKarti']['emirDurumu'], engel: string | null = null) => ({ depoKarti: { atanmis: false, emirDurumu, engel } });

describe('5417: depocunun kartında parça listesi', () => {
  it('aynı parça bir kez yazar; aynı yerdeki iki adım iki satırdır', () => {
    const l = depoParcalari(kartCevabi([
      { yer: 'raf', miktar: '4', statuId: 21, siradaki: SIRADAKI.op20 }, { yer: 'raf', miktar: '2', statuId: 25, siradaki: SIRADAKI.op30 }, { yer: 'karantina', miktar: '1', statuId: 21, kalite: 'karar_bekliyor', siradaki: SIRADAKI.op20 },
    ]));
    expect(l.map((p) => [p.yer, p.miktar, p.statuId])).toEqual([['ORN-R-1', '4', 21], ['ORN-R-1', '2', 25], ['KRN', '1', 21]]);
    expect(new Set(l.map((p) => p.anahtar)).size).toBe(3);
  });
  it('kabul 13: depodaki hammaddede kartın payı yazar, lotun tamamı değil; verilmiş kartta satır kartın payı sayılmaz', () => {
    const satir: Satir = { yer: 'raf', miktar: '50', siradaki: SIRADAKI.op10 };
    expect(depoParcalari(kartCevabi([satir], { kartKalani: { kalan: '7', planlanan: '7', verilen: '0' } as never }))[0]).toMatchObject({ miktar: '7', fazla: false });
    const l = isler(kartCevabi([satir], { kartKalani: { kalan: '0', planlanan: '7', verilen: '7' } as never }));
    expect(l[0]).toMatchObject({ p: { fazla: true }, is: { neden: 'Kartın malzemesi verilmiş; buradaki kartın payı değil.' } });
  });
  it('kabul 7: bana gelen 3 ile rafta kalan 4 iki iştir; gelen, kaynağındaki yoldaki satırda ikinci kez yazmaz', () => {
    const l = isler(kartCevabi([{ yer: 'torna', miktar: '3', yolda: '3', statuId: 21, siradaki: SIRADAKI.op20 }, { yer: 'raf', miktar: '4', statuId: 21, siradaki: SIRADAKI.op20 }], { gelenler: [gelen()] }));
    expect(l.map(({ p, is }) => [p.yer, p.miktar, is.eylem?.tur])).toEqual([['ORN torna', '3', 'al'], ['ORN-R-1', '4', 'depo-isleri']]);
    expect(secilenParca(l, null)).toBeNull();
  });
  it('kabul 7: yarısı yoldaysa düğmenin adedi kalandır; tamamı başkasına yoldaysa düğme yok, hedefi yazar', () => {
    expect(depoParcalari(kartCevabi([{ yer: 'raf', miktar: '7', yolda: '5', statuId: 25, siradaki: SIRADAKI.op30 }]))[0]).toMatchObject({ miktar: '2', yolda: '5' });
    expect(tek({ yer: 'raf', miktar: '5', yolda: '5', hedefler: ['ORN taşlama'], statuId: 25, siradaki: SIRADAKI.op30 })).toMatchObject({ eylem: null, baskaYer: false, neden: 'Yolda: ORN taşlama; alıcı bekleniyor.' });
  });
});

describe('5417: parçanın tek işi ve yapılamıyorsa nedeni', () => {
  it('istasyona sırada: Teslim et ve hedefi', () => {
    expect(tek({ yer: 'raf', miktar: '5', statuId: 25, siradaki: SIRADAKI.op30 })).toEqual({
      eylem: { tur: 'teslim-et', hedef: { konumId: 0, kod: 'SFS6', ad: 'ORN taşlama', tur: 'istasyon', istasyonId: 2 } }, sirada: 'OP 30 Adım 3', siradaYeri: 'ORN taşlama', neden: null, baskaYer: true, yanlar: [], bilgi: null,
    });
  });
  it("kabul 5: OP 10'u biten parçada sırada OP 20 fason; yetkisi olana Depo işleri, olmayana nedeni", () => {
    const s: Satir = { yer: 'raf', miktar: '5', statuId: 21, siradaki: SIRADAKI.op20 };
    expect(tek(s)).toMatchObject({ eylem: { tur: 'depo-isleri' }, sirada: 'OP 20 Adım 2', siradaYeri: 'Fason', neden: null });
    expect(tek(s, {}, false)).toMatchObject({ eylem: null, neden: "Fasona Depo işleri'nden gönderilir; bunun için fason yetkisi gerekir.", baskaYer: true });
  });
  describe('fason işi Depo işlerinin satırından', () => {
    const s: Satir = { yer: 'raf', miktar: '5', statuId: 21, siradaki: SIRADAKI.op20Isli };
    const neler = (satir: Satir, ...fasonIsleri: ReturnType<typeof fasonIsi>[]) => { const is = tek(satir, { fasonIsleri }, false); return [is.eylem, ...is.yanlar].map((e) => (e === null ? null : e.tur === 'fason' ? e.ne : e.tur)); };
    it('sevkiyat alanı dışındaki parça önce alana alınır, "Gönder" yanındadır; alandaki parçada ana düğme "Gönder"', () => {
      expect(neler(s, fasonIsi())).toEqual(['alana-al', 'gonder']);
      expect(neler({ ...s, yer: 'alan' }, fasonIsi({ eylemler: [{ anahtar: 'fasona-gonder', kayitId: null }] }))).toEqual(['gonder']);
      // 5415 kabul 23: çizili olmayan alandaki parça çizili alana alınır. İşin alan dışında başka parçası varsa düğme onun olabilir.
      expect(neler({ ...s, yer: 'alan' }, fasonIsi())).toEqual(['alana-al', 'gonder']);
      expect(neler({ ...s, yer: 'alan' }, fasonIsi({ miktar: '9' }))).toEqual(['gonder', 'alana-al']);
      expect(neler(s, fasonIsi({ eylemler: [{ anahtar: 'fasona-gonder', kayitId: null }] }))).toEqual(['gonder']);
      expect(tek(s, { fasonIsleri: [fasonIsi()] })).toMatchObject({ siradaYeri: 'Fason: ORN Kaplama', neden: null, bilgi: null, baskaYer: true });
    });
    it('operatörün bıraktığı istasyondaki parça önce teslim alınır; depodaki parçada başka yerdekinin "Teslim al"ı çıkmaz', () => {
      const birakilan = fasonIsi({ nereden: 'Çıkış alanı: ORN torna (4)', miktar: '4', birakilan: { adet: 4, bilgi: '1/5 alındı: Yerinde eksik', yerler: [{ konumId: 4, adet: 4 }] }, eylemler: [{ anahtar: 'fason-teslim-al', kayitId: 202 }, { anahtar: 'fasona-gonder', kayitId: null }] });
      expect(neler({ ...s, yer: 'torna', miktar: '4' }, birakilan)).toEqual(['teslim-al', 'gonder']);
      expect(tek({ ...s, yer: 'torna', miktar: '4' }, { fasonIsleri: [birakilan] })).toMatchObject({ neden: '1/5 alındı: Yerinde eksik', bilgi: 'Çıkış alanı: ORN torna (4)' });
      expect(neler(s, birakilan)).toEqual(['gonder']);
      const ikiYer = fasonIsi({ miktar: '9', birakilan: { adet: 4, bilgi: null, yerler: [{ konumId: 4, adet: 4 }] }, eylemler: [{ anahtar: 'fason-teslim-al', kayitId: 202 }, { anahtar: 'fasona-gonder', kayitId: null }, { anahtar: 'alana-al', kayitId: 202 }] });
      expect(neler({ ...s, yer: 'taslama' }, ikiYer)).toEqual(['alana-al', 'gonder']);
      expect(neler({ ...s, yer: 'torna', miktar: '4' }, ikiYer)).toEqual(['teslim-al', 'gonder']);
      expect(neler({ ...s, yer: 'torna', miktar: '6' }, ikiYer)).toEqual(['teslim-al', 'alana-al', 'gonder']);
      // Depocunun alamadığı istasyonda da teslim alma kendi kaydından yürür; "Başka yere koy" yoktur.
      expect(tek({ ...s, yer: 'torna', miktar: '4', elde: false }, { fasonIsleri: [birakilan] })).toMatchObject({ eylem: { ne: 'teslim-al' }, baskaYer: false });
    });
    it('işin adedi parçanınkinden çoksa toplam ve yerleri yazar; yazılmış gidiş ayrı düğmedir', () => {
      const kalem = fasonIsi({ anahtar: 'sevk:9', miktar: '2', nereden: 'ORN-R-2', eylemler: [{ anahtar: 'sevk-et', kayitId: 9 }], birak: null, adetSabit: true });
      const is = tek(s, { fasonIsleri: [fasonIsi(), kalem] });
      expect(is.bilgi).toBe('Bu iş için bekleyen: 7 adet. ORN-R-1 · ORN-R-2');
      expect([is.eylem, ...is.yanlar]).toMatchObject([{ ne: 'alana-al' }, { ne: 'gonder', kalemId: null }, { ne: 'gonder', kalemId: 9 }]);
    });
    it('stoğu boy ile duran parçada işin adedi hep yazar, boy adetle karşılaştırılmaz', () => {
      const c = kartCevabi([{ ...s, yer: 'alan', miktar: '17.5' }], { fasonIsleri: [fasonIsi({ miktar: '7', nereden: 'ORN-S-1' })] });
      const l = isler({ ...c, kartSatirlari: c.kartSatirlari!.map((x) => ({ ...x, birim: 'm' })) });
      expect(l[0]!.is).toMatchObject({ eylem: { ne: 'alana-al' }, bilgi: 'Bu iş için bekleyen: 7 adet. ORN-S-1' });
      const bolunmus = isler(kartCevabi([{ ...s, yer: 'alan', miktar: '17.5' }, { ...s, yer: 'torna', miktar: '5' }], { fasonIsleri: [fasonIsi({ miktar: '9', birim: 'takım' })] }));
      expect(bolunmus.map((x) => x.is.eylem)).toMatchObject([{ ne: 'gonder' }, { ne: 'alana-al' }]);
    });
    it('yapılamayan işin düğmesi çıkmaz: satırın nedeni, yoksa durumu yazar', () => {
      expect(tek(s, { fasonIsleri: [fasonIsi({ eylemler: [], neden: 'Fason siparişi bekleniyor.' })] })).toMatchObject({ eylem: null, neden: 'Fason siparişi bekleniyor.', baskaYer: true });
      expect(tek(s, { fasonIsleri: [fasonIsi({ eylemler: [], durum: 'Firma seçilmedi' })] })).toMatchObject({ eylem: null, neden: 'Firma seçilmedi' });
    });
    it("başka adımın satırı parçaya yazılmaz; satır gelmediyse bugünkü yol: Depo işleri'nde aç", () => {
      expect(tek(s, { fasonIsleri: [fasonIsi({ isEmriId: 203 })] }).eylem).toEqual({ tur: 'depo-isleri' });
      expect(tek(s).eylem).toEqual({ tur: 'depo-isleri' });
    });
    it('kalite engeli, kapalı emir, yoldaki parça ve kartın payı olmayan lot fason işinden önce gelir', () => {
      const f = { fasonIsleri: [fasonIsi()] };
      expect(tek({ ...s, kalite: 'karar_bekliyor' }, f).eylem).toBeNull();
      expect(tek(s, { ...f, ...EMIR('bitti') }).eylem).toBeNull();
      expect(tek({ ...s, yolda: '5' }, f).eylem).toBeNull();
      expect(tek({ ...s, kalite: 'sartli' }, f).eylem).toMatchObject({ ne: 'alana-al' });
      expect(tek({ ...s, statuId: null }, { ...f, kartKalani: { kalan: '0', planlanan: '5', verilen: '5' } as never })).toMatchObject({ eylem: { tur: 'depo-isleri' }, yanlar: [], neden: 'Kartın malzemesi verilmiş; buradaki kartın payı değil.' });
    });
  });
  it('kabul 4 ve 15: karar bekleyen ve reddedilen parçada düğme yok, neden yazar; şartlı kabul gönderilir', () => {
    expect(tek({ yer: 'raf', miktar: '5', statuId: 25, kalite: 'karar_bekliyor', siradaki: SIRADAKI.op30 })).toMatchObject({ eylem: null, baskaYer: false, neden: 'Kalite kararı bekliyor; karar verilince gönderilir.' });
    expect(tek({ yer: 'raf', miktar: '5', statuId: 25, kalite: 'red', siradaki: SIRADAKI.op30 })).toMatchObject({ eylem: null, neden: 'Kalitece reddedildi; gönderilmez.' });
    expect(tek({ yer: 'raf', miktar: '5', statuId: 25, kalite: 'sartli', siradaki: SIRADAKI.op30 }).eylem?.tur).toBe('teslim-et');
  });
  it('kabul 7: kart satırı olmayan yoldaki malzeme de yazar; rafta kalanla birleşir, hepsi yoldaysa hedefini söyler', () => {
    const yoldaki = (miktar: string, hedef: string) => ({ malzemeId: 3, partiId: 2, statuId: null, kaliteDurumu: 'serbest' as const, miktar, kaynak: { konumId: 6, kod: 'ORN-R-1', ad: null, tur: 'oda' as const, istasyonId: null }, hedef });
    const kart = (...yoldakiler: ReturnType<typeof yoldaki>[]) => ({ depoKarti: { atanmis: false, emirDurumu: 'planli' as const, engel: null, yoldakiler } });
    const kismi = isler({ ...kartCevabi([{ yer: 'raf', miktar: '6', siradaki: SIRADAKI.op10 }], kart(yoldaki('4', 'ORN torna'))), kartSatirlari: [] });
    expect(kismi.map(({ p, is }) => [p.yer, p.miktar, p.yolda, is.eylem?.tur])).toEqual([['ORN-R-1', '6', '4', 'teslim-et']]);
    const hepsi = isler(kartCevabi([], kart(yoldaki('6', 'ORN torna'), yoldaki('4', 'ORN taşlama'))));
    expect(hepsi.map(({ p, is }) => [p.yer, p.miktar, p.yolda, is.eylem, is.neden])).toEqual([['ORN-R-1', '0', '10', null, 'Yolda: ORN torna, ORN taşlama; alıcı bekleniyor.']]);
    expect(secilenParca(hepsi, null)).toBe(hepsi[0]);
  });
  it('kabul 16: sıradaki belirsizse düğme yok, tek satır neden, "Başka yere koy" açık', () => {
    const neden = (siradaki: Satir['siradaki'], yer: Satir['yer'] = 'raf') => { const is = tek({ yer, miktar: '5', statuId: 25, siradaki }); expect(is.eylem).toBeNull(); expect(is.baskaYer).toBe(true); return [is.sirada, is.siradaYeri, is.neden]; };
    expect(neden(SIRADAKI.bitti)).toEqual(['Adımlar bitti', null, 'Depoda bir göze koymak için "Başka yere koy".']);
    expect(neden(SIRADAKI.dalli)).toEqual(['OP 30 Adım 3 ya da OP 40 Adım 4', null, 'Sırada birden çok adım var; yeri siz seçin.']);
    expect(neden(SIRADAKI.artan, 'torna')).toEqual([null, null, 'Artan malzeme; depoya koyun.']);
    expect(neden(SIRADAKI.artan)).toEqual([null, null, 'Artan malzeme; onu alan adımlar bitti.']);
    expect(neden(SIRADAKI.belirsiz)).toEqual([null, null, 'Sıradaki yer belli değil; yeri siz seçin.']);
    expect(neden(SIRADAKI.yersiz)).toEqual(['OP 30 Adım 3', null, 'Bu adımın istasyonu seçilmemiş.']);
    expect(neden(SIRADAKI.op30, 'taslama')).toEqual(['OP 30 Adım 3', 'Burada işlenecek', null]);
  });
  it('hatalı ayrılan adede girmez; yerde yalnız hatalı kaldıysa düğme yok, neden yazar', () => {
    const kalan = ({ p, is }: ReturnType<typeof isler>[number]) => [p.miktar, p.hatali, p.yolda, is.eylem?.tur ?? null, is.neden];
    const HATALI = 'Hatalı ayrıldı; gönderilmez, kaliteye teslim edilir.';
    expect(isler(kartCevabi([
      { yer: 'raf', miktar: '5', hatali: '2', statuId: 25, siradaki: SIRADAKI.op30 },
      { yer: 'torna', miktar: '2', hatali: '2', statuId: 25, siradaki: SIRADAKI.op30 },
      { yer: 'raf2', miktar: '5', hatali: '2', yolda: '3', statuId: 25, siradaki: SIRADAKI.op30 },
      { yer: 'taslama', miktar: '2', hatali: '2', statuId: 25, siradaki: SIRADAKI.artan },
    ])).map(kalan)).toEqual([['3', '2', '0', 'teslim-et', null], ['0', '2', '0', null, HATALI], ['0', '2', '3', null, HATALI], ['0', '2', '0', null, HATALI]]);
    expect(tek({ yer: 'taslama', miktar: '2', hatali: '2', statuId: 25, siradaki: SIRADAKI.op30 })).toMatchObject({ sirada: null, siradaYeri: null, baskaYer: false });
    // Yolda olanın içindeki hatalı burada kalan sayılmaz.
    expect(kalan(isler(kartCevabi([{ yer: 'raf', miktar: '5', hatali: '2', yolda: '4', hedefler: ['ORN taşlama'], statuId: 25, siradaki: SIRADAKI.op30 }]))[0]!)).toEqual(['0', '1', '4', null, HATALI]);
    expect(secilenParca(isler(kartCevabi([{ yer: 'torna', miktar: '2', hatali: '2', statuId: 25, siradaki: SIRADAKI.op30 }, { yer: 'raf', miktar: '3', statuId: 25, siradaki: SIRADAKI.op30 }])), null)?.p.yer).toBe('ORN-R-1');
  });
  it('kabul 16: taslak, bitmiş ve iptal emir; kalite engeli; firmadaki parça', () => {
    const s: Satir = { yer: 'raf', miktar: '5', statuId: 25, siradaki: SIRADAKI.op30 };
    expect(tek(s, EMIR('taslak'))).toMatchObject({ eylem: null, neden: 'Emir henüz yayında değil.' });
    expect(tek(s, EMIR('bitti'))).toMatchObject({ eylem: null, neden: 'Emrin üretimi bitti.' });
    expect(tek(s, EMIR('iptal'))).toMatchObject({ eylem: null, neden: 'Emir iptal.' });
    expect(tek(s, EMIR(null)).eylem?.tur).toBe('teslim-et');
    expect(tek(s, EMIR('planli', 'Lot uygunsuz.'))).toMatchObject({ eylem: null, baskaYer: false, neden: 'Lot uygunsuz.' });
    expect(tek({ ...s, yer: 'firma' })).toMatchObject({ eylem: null, baskaYer: false, neden: 'Firmada; dönünce mal kabulde alınır.' });
  });
});

describe('5417: hangi parça seçili, hangi kart açılır', () => {
  const iki = kartCevabi([{ yer: 'raf', miktar: '4', statuId: 21, siradaki: SIRADAKI.op20 }, { yer: 'raf2', miktar: '3', statuId: 25, siradaki: SIRADAKI.op30 }, { yer: 'taslama', miktar: '1', statuId: 25, siradaki: SIRADAKI.op30 }]);
  it('kabul 3: tek iş seçilir, birden çok iş sorulur; seçilen artık yoksa başka parçaya geçilmez', () => {
    const l = isler(iki);
    expect(secilenParca(l, null)).toBeNull();
    expect(secilenParca(l, l[1]!.p.anahtar)?.p.yer).toBe('ORN-R-2');
    expect(secilenParca(l.slice(1), null)?.p.yer).toBe('ORN-R-2');
    expect(secilenParca(l.slice(1), l[0]!.p.anahtar)).toBeNull();
  });
  it('kabul 12: istasyona atanmış kişide kendi işi 4704 ekranıdır; atanmamışta ve işi orada değilken depo kartı', () => {
    const kartEmri = { hedefAdimlar: [3] } as never;
    expect(depoKartiMi(iki)).toBe(true);
    expect(depoKartiMi({ ...iki, kartEmri, anaEylem: 'isi-ac' })).toBe(true);
    const atanmis = { ...iki, depoKarti: { ...iki.depoKarti, atanmis: true } };
    expect(depoKartiMi(atanmis)).toBe(true);
    expect(depoKartiMi({ ...atanmis, kartEmri, anaEylem: 'isi-ac' })).toBe(false);
    const { depoKarti: _yok, ...operator } = iki;
    expect(depoKartiMi(operator)).toBe(false);
    expect(depoKartiMi({ ...iki, refakat: { ...iki.refakat, durum: 'iptal' } })).toBe(false);
  });
});
