import { describe, expect, it } from 'vitest';
import { yeniAdim, type Adim, type Malzeme, type Operasyon } from './kurallar.ts';
import { benzerUrun, eslesenSozcuk, katalogSuresi, kaynaklariKur, kaynaklariSuz, onerilenler, sablonAdimlari, sablonuYerlestir, sablonAdimindan, sablonaYazilacak, sureNotu, type RotaSablonu, type SablonDegeri, type SablonKaynaklari } from './sablonSecimi.ts';

// Uydurma şablon, kart ve operasyonlar (gerçek veri değil).
const sablon = (id: number, ad: string, ek: Partial<RotaSablonu> = {}): RotaSablonu => ({
  id, ad, varsayilan: false, surum: 1, aciklama: null, oneriSozcukleri: [], aktif: true, kullanim: { revizyon: 0, son: null },
  adimlar: [
    { sira: 2, operasyonTipi: { id: 22, kod: 'TOR', ad: 'Tornalama', aktif: true }, ad: 'Tornalama' },
    { sira: 1, operasyonTipi: { id: 21, kod: 'KES', ad: 'Kesim', aktif: true }, ad: 'Kesim' },
  ],
  ...ek,
});
const op = (id: string, ek: Partial<Operasyon> = {}): Operasyon => ({
  id, code: `OP${id}`, abbr: null, name: `Operasyon ${id}`, group: 'KES', groupName: 'Kesim', stationId: '31', setup: 10, cycle: 3, aktif: true, ...ek,
});
const malzeme = (id: string, name: string): Malzeme => ({
  id, kayitNo: Number(id), code: `ORN-${id}`, name, type: 'mamul', unit: 'adet', cost: null, stock: null, min: null, aktif: true,
  kategori: null, kategoriAdi: null, girdiOlabilir: true,
});
const adim = (id: string, seq: number, ek: Partial<Adim> = {}): Adim => ({ ...yeniAdim(op('21'), id), seq, opNo: seq, ...ek });

const KAYNAKLAR: SablonKaynaklari = {
  acik: { istasyon: null, makine: null, kisi: null, firma: null, malzeme: null, yer: null }, makineIstasyonu: (id) => (id === '51' ? '32' : null),
};

describe('3273 a: şablon önerisi', () => {
  it('öneri sözcüğü büyük-küçük harf ve Türkçe harf farkına bakmadan eşleşir', () => {
    expect(eslesenSozcuk({ oneriSozcukleri: ['MİL'] }, 'Orn mil uzun')).toBe('MİL');
    expect(eslesenSozcuk({ oneriSozcukleri: ['flanş'] }, 'ORN-FLANS kapak')).toBe('flanş');
    expect(eslesenSozcuk({ oneriSozcukleri: ['MIL'] }, 'Emilim parçası')).toBeNull();
  });
  it('sıra: eşleşen, sonra çok kullanılan, sonra varsayılan; kullanımdan kalkan önerilmez', () => {
    const l = [
      sablon(1, 'Varsayılan', { varsayilan: true }),
      sablon(2, 'Çok kullanılan', { kullanim: { revizyon: 7, son: null } }),
      sablon(3, 'Mil', { oneriSozcukleri: ['MİL'] }),
      sablon(4, 'Kalkmış mil', { oneriSozcukleri: ['MİL'], aktif: false }),
    ];
    const o = onerilenler(l, 'ORN mil');
    expect(o.map((x) => x.sablon.id)).toEqual([3, 2]);
    expect(o.map((x) => x.neden)).toEqual(['adında "MİL" geçiyor', '7 rotada kullanıldı']);
    expect(onerilenler(l, 'başka', 9).map((x) => x.sablon.id)).toEqual([2, 1, 3]);
  });
  it('benzer ürün: rotası olan ve adı en çok ortak sözcük taşıyan; yoksa null', () => {
    const hedef = malzeme('1', 'Mil uzun kapak');
    const adaylar = [hedef, malzeme('2', 'Mil kısa'), malzeme('3', 'Mil uzun'), malzeme('4', 'Mil uzun kapak boş')];
    const adimSayisi = (id: string) => (id === '4' ? 0 : 2);
    expect(benzerUrun(hedef, adaylar, adimSayisi)?.urun.id).toBe('3');
    expect(benzerUrun(malzeme('9', 'Pul'), adaylar, adimSayisi)).toBeNull();
  });
});

describe('5088: başlanacak kaynaklar', () => {
  const hedef = malzeme('1', 'Mil uzun kapak');
  const adimlari = (id: string): Adim[] => (id === '1' || id === '4' ? [] : [adim('a', 10, { opId: id === '3' ? '23' : '21', name: 'Ad' })]);
  const kur = () => kaynaklariKur(hedef, [
    sablon(1, 'Genel'), sablon(2, 'Mil', { oneriSozcukleri: ['MİL'] }), sablon(3, 'Çok', { kullanim: { revizyon: 5, son: null } }), sablon(4, 'Eski', { aktif: false }),
  ], [hedef, malzeme('2', 'Pul'), malzeme('3', 'Mil uzun'), malzeme('4', 'Mil rotasız')], adimlari, (id) => op(id, { name: id === '23' ? 'Taşlama' : 'Kesim' }));
  it('iki şablon ve bir benzer ürün önde durur; kendisi, rotasız ürün ve kalkmış şablon yoktur', () => {
    expect(kur().map((x) => [x.anahtar, x.oneri !== null])).toEqual([['s-2', true], ['s-3', true], ['u-3', true], ['s-1', false], ['u-2', false]]);
  });
  it('her sözcük aranır (ad, kod, operasyon); adı uyan operasyonu uyandan önce gelir', () => {
    const ara = (m: string, tur: 'hepsi' | 'sablon' | 'urun' = 'hepsi') => kaynaklariSuz(kur(), m, tur).map((x) => x.anahtar);
    expect(ara('taslama')).toEqual(['u-3']);
    expect(ara('orn-2')).toEqual(['u-2']);
    expect(ara('uzun mil')).toEqual(['u-3']);
    expect(ara('mil pul')).toEqual([]);
    expect(ara('', 'urun')).toEqual(['u-3', 'u-2']);
    const l = kaynaklariKur(hedef, [sablon(1, 'Birinci', { kullanim: { revizyon: 3, son: null } }), sablon(2, 'Kesim hattı')], [], adimlari, () => undefined);
    expect(kaynaklariSuz(l, 'kesim', 'hepsi').map((x) => x.anahtar)).toEqual(['s-2', 's-1']);
  });
});

describe('3273 a: şablondan adım', () => {
  let n = 0;
  const kimlik = () => `y-${String(++n)}`;
  it('adımlar sırayla gelir; istasyon ve süre katalogdan, adı şablondan; katalogda olmayan tip eklenmez', () => {
    const ops = new Map([['21', op('21', { stationId: '40', setup: 5, cycle: 2 })]]);
    const { adimlar, eksik } = sablonAdimlari(sablon(1, 'S'), (id) => ops.get(id), kimlik, KAYNAKLAR);
    expect(adimlar.map((a) => [a.opId, a.name, a.stationId, a.setup, a.proc, a.opNo])).toEqual([['21', 'Kesim', '40', 5, 2, null]]);
    expect(eksik).toEqual(['Tornalama']);
  });
  it('katalog süresi tahmini işaretlenir; süre yoksa sıfır gösterilmez', () => {
    expect(katalogSuresi(op('1', { setup: 5, cycle: 2 }))).toBe('ayar 5 dk · 2 dk/ad');
    expect(katalogSuresi(op('1', { setup: null, cycle: 0.6 }))).toBe('ayar katalogda yok · 0,6 dk/ad');
    expect(katalogSuresi(op('1', { setup: null, cycle: null }))).toBe('katalogda süre yok');
  });
});

describe('3273 a: dolu taslağa yerleştirme', () => {
  const var_ = [adim('a', 10), adim('d1', 20, { dal: 'B' }), adim('b', 30)];
  const yeni = [adim('n1', 0, { opNo: null }), adim('n2', 0, { opNo: null })];
  const sira = (l: Adim[]) => l.map((a) => `${a.id}${a.dal ? `:${a.dal}` : ''}`);
  it('başa, sona (ana hattın sonu), seçili adımdan sonra (onun hattında) ve yerine', () => {
    expect(sira(sablonuYerlestir(var_, yeni, 'basa', null))).toEqual(['n1', 'n2', 'a', 'd1:B', 'b']);
    expect(sira(sablonuYerlestir([adim('a', 10), adim('b', 20), adim('d1', 30, { dal: 'B' })], yeni, 'sona', null))).toEqual(['a', 'b', 'n1', 'n2', 'd1:B']);
    expect(sira(sablonuYerlestir(var_, yeni, 'sonra', 'd1'))).toEqual(['a', 'd1:B', 'n1:B', 'n2:B', 'b']);
    expect(sira(sablonuYerlestir(var_, yeni, 'yerine', 'd1'))).toEqual(['n1', 'n2']);
    expect(sablonuYerlestir(var_, yeni, 'basa', null).map((a) => a.seq)).toEqual([10, 20, 30, 40, 50]);
  });
  it('seçili adım yoksa "sonra" sona düşer', () => {
    expect(sira(sablonuYerlestir(var_, yeni, 'sonra', null))).toEqual(['a', 'd1:B', 'b', 'n1', 'n2']);
  });
});

// Beklenenler sunucunun aynı durumlarıyla birdir (sunucu/moduller/rota/sablon-degerleri.test.ts): şablon boş rotada sunucuda, dolu
// taslakta ekranda açılır, ikisi aynı adımı verir.
describe('5089: değer taşıyan şablondan adım', () => {
  const BOS: SablonDegeri = {
    istasyonId: null, makineId: null, fason: false, fasonFirmaId: null, terminGun: null, hazirlikDk: null, ayarDk: null, islemSuresiDk: null,
    degisimSuresiDk: null, beklemeDk: null, bagimlilik: null, devirAdedi: null, firePayiYuzde: null, cevrimdeParca: null,
  };
  const DOLU: SablonDegeri = {
    ...BOS, istasyonId: 32, hazirlikDk: 10, ayarDk: 20, islemSuresiDk: 1.25, degisimSuresiDk: 0.5, beklemeDk: 30, bagimlilik: 'akisli', devirAdedi: 5, firePayiYuzde: 2.5, cevrimdeParca: 4,
  };
  const TIP = op('21', { stationId: '31', setup: 35, cycle: 4.5 });
  const cevir = (deger: SablonDegeri | null, k: SablonKaynaklari = KAYNAKLAR) =>
    sablonAdimindan({ sira: 1, operasyonTipi: { id: 21, kod: 'KES', ad: 'Kesim', aktif: true }, ad: 'Ad', deger }, TIP, 'x', k);
  const ozet = ({ adim: a, katalogdan }: ReturnType<typeof cevir>) => ({
    yer: a.fason ? `fason:${String(a.fasonId)}` : a.machineId !== null ? `makine:${a.machineId}/${String(a.stationId)}` : a.stationId, termin: a.terminGun, toplam: a.setup, hazirlik: a.hazirlik, ayar: a.ayarDk,
    islem: a.proc, degisim: a.chg, bag: a.dep, devir: a.dep === 'ortulu' ? a.depQty : null, fire: a.rejectPct, parca: a.cevrimdeParca ?? 1, bekleme: a.beklemeDk ?? null, katalogdan: [...katalogdan],
  });
  const KATALOG = { yer: '31', termin: null, toplam: 35, hazirlik: undefined, ayar: undefined, islem: 4.5, degisim: null, bag: 'bagimli', devir: null, fire: 0, parca: 1, bekleme: null, katalogdan: ['istasyon', 'hazirlik', 'islem'] };

  it('yazılı değer şablondan, boş olan katalogdan gelir; fason katalogdan istasyon ve süre almaz', () => {
    expect(ozet(cevir(null))).toEqual(KATALOG);
    expect(ozet(cevir(DOLU))).toEqual({ yer: '32', termin: null, toplam: 30, hazirlik: 10, ayar: 20, islem: 1.25, degisim: 0.5, bag: 'ortulu', devir: 5, fire: 2.5, parca: 4, bekleme: 30, katalogdan: [] });
    // Yazılmamış hazırlığa sıfır uydurulmaz.
    expect(ozet(cevir({ ...BOS, ayarDk: 15 }))).toEqual({ ...KATALOG, toplam: 15, hazirlik: null, ayar: 15, katalogdan: ['istasyon', 'islem'] });
    expect(ozet(cevir({ ...BOS, makineId: 51, bagimlilik: 'bagimsiz' }))).toEqual({ ...KATALOG, yer: 'makine:51/32', bag: 'bagimsiz', katalogdan: ['hazirlik', 'islem'] });
    expect(ozet(cevir({ ...BOS, fason: true, fasonFirmaId: 9, terminGun: 7 }))).toEqual({ ...KATALOG, yer: 'fason:9', termin: 7, toplam: null, islem: null, katalogdan: [] });
  });

  it('kapalı istasyon ve makine boş gelir, katalogdan dolmaz; kapalı firma firmasız fason olur; ekranda yazar', () => {
    const k: SablonKaynaklari = { makineIstasyonu: () => null, acik: { ...KAYNAKLAR.acik, istasyon: new Set(['31']), makine: new Set(), firma: new Set() } };
    for (const [deger, yer, not] of [
      [{ ...BOS, istasyonId: 32 }, null, 'istasyon kapalı, boş gelir'], [{ ...BOS, makineId: 51 }, null, 'makine kapalı, boş gelir'],
      [{ ...BOS, fason: true, fasonFirmaId: 9 }, 'fason:null', 'fason firma kullanımda değil, firmasız gelir'],
    ] as const) {
      const c = cevir(deger, k);
      expect([ozet(c).yer, c.notlar, c.katalogdan.has('istasyon')]).toEqual([yer, [not], false]);
    }
    const s = sablon(1, 'S', { adimlar: [{ sira: 1, operasyonTipi: { id: 21, kod: 'KES', ad: 'Kesim', aktif: true }, ad: 'Ad', deger: { ...BOS, istasyonId: 32 } }] });
    expect(sureNotu(s, sablonAdimlari(s, () => TIP, () => 'k', k).kapali)).toBe('şablonda yazılı olmayan süreler katalogdan, tahmini. 1 adımda kapalı istasyon, makine ya da firma boş geldi.');
    expect(sureNotu(sablon(1, 'S'), 0)).toBe('süreler katalogdan, tahmini.');
  });

  it('şablondan çevrilen adım şablona aynı değerlerle geri yazılır; katalogdan dolan alan boş kalır', () => {
    for (const d of [BOS, DOLU, { ...BOS, ayarDk: 15 }, { ...BOS, makineId: 51, islemSuresiDk: 2 }, { ...BOS, fason: true }, { ...BOS, fason: true, fasonFirmaId: 9, terminGun: 7, beklemeDk: 5 }]) {
      const { adim: a, katalogdan } = cevir(d);
      expect(sablonaYazilacak(a, katalogdan)).toEqual(d);
    }
  });
});
