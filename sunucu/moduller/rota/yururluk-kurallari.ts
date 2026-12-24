import type { ParametreDegerleri } from '#paylasilan/sozlesme/rota.ts';
import { DONUS_KONTROLU_ADLARI, FASON_TURU_ADLARI, donusKontroluOku, type FasonTuru } from '#paylasilan/fason-kontrol.ts';
import { BAGIMLILIK_ADI } from './kurallar.ts';
import type { AdimSatiri, AdimSartnameSatiri, EkipmanSatiri, Icerik } from './sorgular.ts';

// 4952: yürürlüğe alınan revizyon yürürlüktekinden neyle ayrılıyor. Serbest liste dışındaki her fark operasyon değişikliğidir: rotaya sonradan
// eklenen alan burada tanınmasa da kapıdan süre değişikliği diye geçemez. Ekrandaki `revizyonFarki` bu soruya cevap vermez, her alanı görmez.

export interface YururlukFarkSatiri { yer: string | null; alan: string; eski: string | null; yeni: string | null }
export interface YururlukFarki { yalnizSure: boolean; satirlar: YururlukFarkSatiri[] }

// Yalnız süre sayılan alanlar; adımda ve aday kaynakta aynı adla durur.
const SURE_ALANLARI: ReadonlySet<string> = new Set([
  'ayarSuresiDk', 'birimSureDk', 'islemSuresiDk', 'degisimSuresiDk', 'hazirlikDk', 'ayarDk', 'muayeneSuresiSaat', 'terminGun',
]);
// Tek başına değişiklik olmayanlar: satır kimlikleri, yeniden dizilen numara (sıra ayrıca karşılaştırılır) ve "bu alandan önce yazılmış" işareti.
const KIMLIK_ALANLARI: ReadonlySet<string> = new Set(['id', 'adimId', 'opNo', 'operasyonId', 'sira', 'ciktiYazili', 'revizyonId']);

const ALAN_ADLARI: Readonly<Record<string, string>> = {
  operasyonTipiId: 'Operasyon tipi', ad: 'Adı', kaynak: 'Tezgâh ya da yer', ayarSuresiDk: 'Hazırlık ve ayar toplamı', birimSureDk: 'Birim süre',
  islemSuresiDk: 'İşlem süresi', degisimSuresiDk: 'Değişim süresi', hazirlikDk: 'Hazırlık süresi', ayarDk: 'Ayar süresi', muayeneSuresiSaat: 'Muayene süresi',
  terminGun: 'Fason termini', bagimlilik: 'Bağımlılık', devirAdedi: 'Devir adedi', firePayiYuzde: 'Fire payı', makineKullanimi: 'Makine kullanımı',
  enKucukParca: 'En küçük parça', cevrimdeParca: 'Çevrimde parça', girisKonumId: 'Giriş yeri', cikisKonumId: 'Çıkış yeri', yenidenAyar: 'Yeniden ayar',
  ilkParca: 'İlk parça', kontrolTuru: 'Fason kontrolü', kontrolDisi: 'Dış kontrol adımı', fasonTuru: 'Fason türü', donusKontrolu: 'Dönüşte kontrol',
  kontrolBeklemeGun: 'Kontrol beklemesi', beklemeDk: 'Adımdan sonra bekleme', ayar: 'Ayar', dal: 'Dal', birlesen: 'Birleşen dallar',
  adetCarpani: 'Adet çarpanı', ciktiMalzemeId: 'Çıkan ara parça',
  bilesen: 'Bileşen', yanUrun: 'Yan ürün', ekipman: 'Ekipman', sartname: 'Şartname', aday: 'Aday tezgâh', adaySirasi: 'Aday tezgâh sırası',
};

// Kimliklerin adı sahibi modüllerden gelir; bulunamayan kimlik numarasıyla yazılır.
export interface FarkAdlari {
  kaynak: (k: { tur: string; id: number | null }) => string | null;
  tip: (id: number) => string | null;
  malzeme: (id: number) => string | null;
  konum: (id: number) => string | null;
  aletTuru: (id: number) => string | null;
  sartname: (id: number) => string | null;
}
export interface FarkIcerigi { icerik: Icerik; sartnameler: readonly Pick<AdimSartnameSatiri, 'opNo' | 'sartnameId' | 'degerler'>[] }

type Deger = unknown;
// jsonb ve seçilen sütun sırası anlam taşımaz; nesne anahtarları sıralanır.
const kanonik = (d: Deger): string => JSON.stringify(d, (_k, v: unknown) =>
  (v !== null && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v ?? null));
const ayni = (a: Deger, b: Deger): boolean => kanonik(a) === kanonik(b);

const sade = (d: Deger): string => (typeof d === 'string' && /^-?\d+\.\d+$/.test(d) ? d.replace(/\.?0+$/, '') : typeof d === 'object' ? kanonik(d) : String(d)).replace('.', ',');
const adli = (ad: string | null, id: number): string => ad ?? `No ${String(id)}`;

function degerMetni(alan: string, d: Deger, adlar: FarkAdlari): string | null {
  if (d === null || d === undefined || (Array.isArray(d) && d.length === 0)) return null;
  if (typeof d === 'boolean') return d ? 'Var' : 'Yok';
  if (alan === 'kaynak') { const k = d as { tur: string; id: number | null }; return adlar.kaynak(k) ?? (k.id === null ? 'Firması seçilmemiş fason' : `No ${String(k.id)}`); }
  if (alan === 'operasyonTipiId') return adli(adlar.tip(d as number), d as number);
  if (alan === 'girisKonumId' || alan === 'cikisKonumId') return adli(adlar.konum(d as number), d as number);
  if (alan === 'ciktiMalzemeId') return adli(adlar.malzeme(d as number), d as number);
  if (alan === 'bagimlilik') return BAGIMLILIK_ADI[d as AdimSatiri['bagimlilik']];
  if (alan === 'fasonTuru') return FASON_TURU_ADLARI[d as FasonTuru];
  if (alan === 'donusKontrolu') return DONUS_KONTROLU_ADLARI[donusKontroluOku(d as string)];
  if (alan === 'ilkParca') return d === 'her_kurulum' ? 'Her kurulumda' : 'Yok';
  if (alan === 'makineKullanimi') return d === 'paralel' ? 'Birden çok makine' : 'Tek makine';
  if (alan === 'kontrolTuru') return d === 'gkk' ? 'GKK' : d === 'kaynakta' ? 'Kaynağında muayene' : 'Kontrolsüz';
  if (Array.isArray(d)) return d.join(', ');
  if (alan.endsWith('Dk')) return `${sade(d)} dk`;
  if (alan.endsWith('Saat')) return `${sade(d)} saat`;
  if (alan.endsWith('Gun')) return `${sade(d)} gün`;
  if (alan === 'firePayiYuzde') return `%${sade(d)}`;
  return sade(d);
}

const alanAdi = (alan: string): string => ALAN_ADLARI[alan] ?? alan;
const adimYeri = (a: { opNo: number; ad: string }): string => `OP ${String(a.opNo)} ${a.ad}`;

// Adımın bağlı satırları (bileşen, yan ürün, ekipman, şartname): satır başına kimlik ve görünen metin; kimliği aynı olanın değeri karşılaştırılır.
interface BagliSatir { alan: string; kimlik: string; ad: string; deger: Deger; metin: string }
function bagliSatirlar(adim: AdimSatiri, g: FarkIcerigi, adlar: FarkAdlari): BagliSatir[] {
  const malzeme = (id: number): string => adli(adlar.malzeme(id), id);
  const buAdimin = <T extends { adimId: number }>(l: readonly T[] | undefined): T[] => (l ?? []).filter((x) => x.adimId === adim.id);
  const ekipmanAdi = (x: EkipmanSatiri): string => (x.malzemeId !== null ? malzeme(x.malzemeId) : x.aletTuruId !== null ? adli(adlar.aletTuru(x.aletTuruId), x.aletTuruId) : x.tur);
  const parametreler = (d: ParametreDegerleri): string => Object.values(d as Record<string, unknown>).map(sade).join(', ');
  const satir = (alan: string, kimlik: unknown, ad: string, ham: object, metin: string): BagliSatir => {
    const { adimId: _a, opNo: _o, revizyonId: _r, sira: _s, ...deger } = ham as Record<string, unknown>;
    return { alan, kimlik: kanonik(kimlik), ad, deger, metin };
  };
  const satirlar = [
    ...buAdimin(g.icerik.bilesenler).map((x) => satir('bilesen', x.malzemeId, malzeme(x.malzemeId), x, `${sade(x.miktar)}${Number(x.fireYuzde) === 0 ? '' : `, fire %${sade(x.fireYuzde)}`}`)),
    ...buAdimin(g.icerik.yanUrunler).map((x) => satir('yanUrun', x.malzemeId, malzeme(x.malzemeId), x, sade(x.miktar))),
    ...buAdimin(g.icerik.ekipman).map((x) => satir('ekipman', [x.tur, x.malzemeId, x.aletTuruId], ekipmanAdi(x), x,
      [`${String(x.adet)} adet`, x.asama === 'isleme' ? 'yalnız işleme' : null, x.aciklama].filter((y) => y !== null).join(', '))),
    ...g.sartnameler.filter((x) => x.opNo === adim.opNo).map((x) => satir('sartname', x.sartnameId, adli(adlar.sartname(x.sartnameId), x.sartnameId), x, parametreler(x.degerler) || 'Var')),
  ];
  // Aynı kart adımda iki satırsa satırlar sırasıyla eşlenir.
  const sayac = new Map<string, number>();
  return satirlar.map((x) => {
    const anahtar = `${x.alan} ${x.kimlik}`;
    const kacinci = sayac.get(anahtar) ?? 0;
    sayac.set(anahtar, kacinci + 1);
    return { ...x, kimlik: `${x.kimlik}#${String(kacinci)}` };
  });
}

// Adımlar operasyon kimliğiyle eşlenir: numara yeniden dizilse de aynı operasyon aynı adımdır.
export function yururlukFarki(eski: FarkIcerigi, yeni: FarkIcerigi, adlar: FarkAdlari): YururlukFarki {
  const satirlar: YururlukFarkSatiri[] = [];
  let yalnizSure = true;
  const yaz = (yer: string | null, alan: string, once: string | null, sonra: string | null, sure = false): void => {
    satirlar.push({ yer, alan, eski: once, yeni: sonra });
    if (!sure) yalnizSure = false;
  };
  const alanlariKarsilastir = (yer: string, e: object, y: object, onEk: string): void => {
    const [eskiler, yeniler] = [e as Record<string, unknown>, y as Record<string, unknown>];
    for (const alan of new Set([...Object.keys(yeniler), ...Object.keys(eskiler)])) {
      if (KIMLIK_ALANLARI.has(alan) || ayni(eskiler[alan], yeniler[alan])) continue;
      yaz(yer, `${onEk}${alanAdi(alan)}`, degerMetni(alan, eskiler[alan], adlar), degerMetni(alan, yeniler[alan], adlar), SURE_ALANLARI.has(alan));
    }
  };
  const eskiAdimlar = new Map(eski.icerik.adimlar.map((a) => [a.operasyonId, a]));
  const yeniAdimlar = new Map(yeni.icerik.adimlar.map((a) => [a.operasyonId, a]));
  for (const a of yeni.icerik.adimlar) if (!eskiAdimlar.has(a.operasyonId)) yaz(adimYeri(a), 'Adım', null, 'Eklendi');
  for (const a of eski.icerik.adimlar) if (!yeniAdimlar.has(a.operasyonId)) yaz(adimYeri(a), 'Adım', null, 'Çıkarıldı');
  const ortakEski = eski.icerik.adimlar.filter((a) => yeniAdimlar.has(a.operasyonId));
  const ortakYeni = yeni.icerik.adimlar.filter((a) => eskiAdimlar.has(a.operasyonId));
  if (!ayni(ortakEski.map((a) => a.operasyonId), ortakYeni.map((a) => a.operasyonId))) {
    yaz(null, 'Adım sırası', ortakEski.map((a) => a.ad).join(', '), ortakYeni.map((a) => a.ad).join(', '));
  }
  for (const y of ortakYeni) {
    const e = eskiAdimlar.get(y.operasyonId)!;
    const yer = adimYeri(y);
    alanlariKarsilastir(yer, e, y, '');
    const eskiAdaylar = eski.icerik.adaylar.filter((x) => x.adimId === e.id);
    const yeniAdaylar = yeni.icerik.adaylar.filter((x) => x.adimId === y.id);
    const kaynagi = (x: { kaynak: Deger }): string => kanonik(x.kaynak);
    for (const x of yeniAdaylar) {
      const once = eskiAdaylar.find((o) => kaynagi(o) === kaynagi(x));
      const ad = degerMetni('kaynak', x.kaynak, adlar);
      if (once === undefined) yaz(yer, alanAdi('aday'), null, ad);
      else alanlariKarsilastir(yer, once, x, `${ad ?? ''}: `);
    }
    for (const x of eskiAdaylar) if (!yeniAdaylar.some((o) => kaynagi(o) === kaynagi(x))) yaz(yer, alanAdi('aday'), degerMetni('kaynak', x.kaynak, adlar), null);
    const [oncekiSira, yeniSira] = [
      eskiAdaylar.filter((x) => yeniAdaylar.some((o) => kaynagi(o) === kaynagi(x))), yeniAdaylar.filter((x) => eskiAdaylar.some((o) => kaynagi(o) === kaynagi(x))),
    ];
    if (!ayni(oncekiSira.map(kaynagi), yeniSira.map(kaynagi))) {
      const sira = (l: typeof oncekiSira): string => l.map((x) => degerMetni('kaynak', x.kaynak, adlar)).join(', ');
      yaz(yer, alanAdi('adaySirasi'), sira(oncekiSira), sira(yeniSira));
    }
    const eskiBagli = bagliSatirlar(e, eski, adlar);
    const yeniBagli = bagliSatirlar(y, yeni, adlar);
    const anahtar = (x: BagliSatir): string => `${x.alan} ${x.kimlik}`;
    for (const x of yeniBagli) {
      const once = eskiBagli.find((o) => anahtar(o) === anahtar(x));
      if (once === undefined || !ayni(once.deger, x.deger)) yaz(yer, `${alanAdi(x.alan)}: ${x.ad}`, once?.metin ?? null, x.metin);
    }
    for (const x of eskiBagli) if (!yeniBagli.some((o) => anahtar(o) === anahtar(x))) yaz(yer, `${alanAdi(x.alan)}: ${x.ad}`, x.metin, null);
  }
  return { yalnizSure, satirlar };
}
