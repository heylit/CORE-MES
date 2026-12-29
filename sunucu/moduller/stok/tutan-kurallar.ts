// 5563 (5473 dilim 3): tutulan parçanın dilimleri. Dilim, bir yerde duran ve aynı kayıtların tuttuğu miktardır; hareket defteri sırayla işlenince
// dilimler parçayla birlikte yer değiştirir. Hiçbir ekran ve sınır bu sonucu okumaz (gölge): hesap yapılamayan yerde dilim "bilinmiyor" olur.

export interface DilimYeri { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string }
export type TutanTuru = 'hatali' | 'ilk_parca' | 'uygunsuzluk' | 'mal_kabul' | 'sartli_fason' | 'muhendislik';
// birakan: Tamir, Olduğu gibi kullan, kabul. birakmayan: Hurda, İade, ret. yeniden_isle: lotun sonraki kaydı bırakana dek tutar.
export type Hukum = 'birakan' | 'birakmayan' | 'yeniden_isle';
export interface Tutan { tur: TutanTuru; kayit: string; hukum: Hukum | null; kaldirildi: boolean }
export interface Dilim { no: number; yer: DilimYeri; miktar: bigint; isEmriId: number | null; bilinmiyor: boolean; tutanlar: readonly Tutan[] }
export interface TutmaOlayi { olay: 'tut' | 'birak'; tur: TutanTuru; kayit: string }
// Dönüşümde çıkan parçayla birlikte giden tutanlar; giriş hareketi bunları kendi miktarına çevirir.
export interface TasinanTutma { miktar: bigint; tutanlar: readonly Tutan[]; bilinmiyor: boolean }
export interface TutanHareketi {
  kaynak: DilimYeri | null; hedef: DilimYeri | null; miktar: bigint; isEmriId: number | null; olaylar: readonly TutmaOlayi[];
  // Çıkış başka harekete dönüşüyor (sayım, tüketim): dilim silinmez, taşınan olarak döner.
  donusuyor?: true;
  // Giriş, dönüşen çıkışlardan geliyor: çıkışların toplam miktarı ve taşıdıkları.
  gelen?: { cikisMiktari: bigint; tasinan: readonly TasinanTutma[] };
}
export interface IslemeSonucu {
  dilimler: Dilim[];
  // Dönüşen çıkışın götürdüğü; yalnız `donusuyor` harekette dolar.
  tasinan: TasinanTutma[];
  // Birden çok dilim arasından iş emri eşleşmeden, yaşa göre seçilen miktar (Risk: ayrı sayılır, 3b-2'de hükme girmez).
  belirsiz: bigint;
  // Bırakma hareketi, bıraktığı kaydın tutmadığı parçayı götürdü.
  tutmayaniBirakti: bigint;
}

const ayniYer = (a: DilimYeri, b: DilimYeri): boolean =>
  a.malzemeId === b.malzemeId && a.konumId === b.konumId && a.partiId === b.partiId && a.statuId === b.statuId && a.kaliteDurumu === b.kaliteDurumu;
const tutanNo = (t: Tutan): string => `${t.tur}/${t.kayit}/${t.hukum ?? ''}/${t.kaldirildi ? '1' : '0'}`;
const ayniTutanlar = (a: readonly Tutan[], b: readonly Tutan[]): boolean =>
  a.length === b.length && [...a].map(tutanNo).sort().join('|') === [...b].map(tutanNo).sort().join('|');
const tutar = (d: Dilim, o: { tur: TutanTuru; kayit: string }): boolean => d.tutanlar.some((t) => t.tur === o.tur && t.kayit === o.kayit);

// Kapanmış tutan dilimde kalır: hükmü okunur.
export const tutuyorMu = (t: Tutan): boolean => t.hukum === null || t.hukum === 'birakmayan' || (t.hukum === 'yeniden_isle' && !t.kaldirildi);
// Dilim ancak açık tutanı yoksa ve hiçbir tutanı bırakmayan (ya da kaldırılmamış yeniden işle) hükmüyle kapanmamışsa açılır (5385).
export const acilabilir = (d: Dilim): boolean => !d.bilinmiyor && d.tutanlar.every((t) => !tutuyorMu(t));

// Aynı yerde aynı tutanlarla duran dilimler tek dilimdir (Risk Ş4: hükümleri de aynıysa).
function birlestir(dilimler: readonly Dilim[]): Dilim[] {
  const sonuc: Dilim[] = [];
  for (const d of dilimler) {
    if (d.miktar <= 0n) continue;
    const i = sonuc.findIndex((x) => ayniYer(x.yer, d.yer) && x.isEmriId === d.isEmriId && x.bilinmiyor === d.bilinmiyor && ayniTutanlar(x.tutanlar, d.tutanlar));
    if (i < 0) sonuc.push(d);
    else sonuc[i] = { ...sonuc[i]!, miktar: sonuc[i]!.miktar + d.miktar, no: Math.min(sonuc[i]!.no, d.no) };
  }
  return sonuc;
}

// Kaynaktaki dilimlerden miktar kadarını ayırır. Sıra: bırakılan kaydın tuttuğu, hareketin iş emrinin dilimi, en eski.
function kaynaktanAl(
  dilimler: readonly Dilim[], h: TutanHareketi, kaynak: DilimYeri,
): { kalan: Dilim[]; alinan: Dilim[]; belirsiz: bigint; tutmayaniBirakti: bigint } {
  const birakilan = h.olaylar.filter((o) => o.olay === 'birak');
  const oncelik = (d: Dilim): number => (birakilan.some((o) => tutar(d, o)) ? 0 : h.isEmriId !== null && d.isEmriId === h.isEmriId ? 1 : 2);
  const adaylar = dilimler.filter((d) => ayniYer(d.yer, kaynak)).sort((a, b) => oncelik(a) - oncelik(b) || a.no - b.no);
  const otekiler = dilimler.filter((d) => !ayniYer(d.yer, kaynak));
  const kalan: Dilim[] = [], alinan: Dilim[] = [];
  let istenen = h.miktar, belirsiz = 0n, tutmayaniBirakti = 0n;
  // Yaşa göre seçim ancak aynı öncelikte birden çok dilim varken ve hepsi gitmiyorken belirsizdir.
  const yasaKalan = adaylar.filter((d) => oncelik(d) === 2);
  const yasaToplam = yasaKalan.reduce((t, d) => t + d.miktar, 0n);
  for (const d of adaylar) {
    const al = d.miktar < istenen ? d.miktar : istenen;
    if (al > 0n) {
      alinan.push({ ...d, miktar: al });
      if (oncelik(d) === 2 && yasaKalan.length > 1 && yasaToplam > h.miktar) belirsiz += al;
      if (birakilan.length > 0 && oncelik(d) !== 0) tutmayaniBirakti += al;
    }
    if (d.miktar > al) kalan.push({ ...d, miktar: d.miktar - al });
    istenen -= al;
  }
  return { kalan: [...otekiler, ...kalan], alinan, belirsiz, tutmayaniBirakti };
}

// Aynı kaydın sonraki bırakması ya da kapanışı önceki hükmünü değiştirir (kayıt yeniden açılıp başka kararla kapanabilir).
const kapat = (tutanlar: readonly Tutan[], o: { tur: TutanTuru; kayit: string }, hukum: Hukum): Tutan[] =>
  tutanlar.map((t) => (t.tur === o.tur && t.kayit === o.kayit ? { ...t, hukum, kaldirildi: false } : t));
// Tutulan kalitede duran parçanın dilimi, tutanı kapansa da durur: "kimse tutmuyor" ile "kayıt yok" ayrılır. Serbest kalitede yalnız tutanı süren kalır.
const durur = (d: Dilim): boolean => d.bilinmiyor || d.yer.kaliteDurumu !== 'serbest' || d.tutanlar.some(tutuyorMu);

// Bir hareketin dilimlere etkisi. yeniNo: yeni doğan dilime verilecek sıra (yaş).
export function hareketiIsle(dilimler: readonly Dilim[], h: TutanHareketi, yeniNo: number): IslemeSonucu {
  let simdiki: Dilim[] = [...dilimler], alinan: Dilim[] = [], belirsiz = 0n, tutmayaniBirakti = 0n;
  if (h.kaynak !== null) {
    const a = kaynaktanAl(simdiki, h, h.kaynak);
    simdiki = a.kalan; alinan = a.alinan; belirsiz = a.belirsiz; tutmayaniBirakti = a.tutmayaniBirakti;
  }
  const tutma = h.olaylar.filter((o) => o.olay === 'tut');
  const birakma = h.olaylar.filter((o) => o.olay === 'birak');
  // Kapanmış kayıt yeniden tutarsa tutması yeniden açılır.
  const ekTutan = (t: readonly Tutan[]): Tutan[] => [
    ...t.map((x) => (tutma.some((o) => x.tur === o.tur && x.kayit === o.kayit) ? { ...x, hukum: null, kaldirildi: false } : x)),
    ...tutma.filter((o) => !t.some((x) => x.tur === o.tur && x.kayit === o.kayit)).map((o) => ({ tur: o.tur, kayit: o.kayit, hukum: null, kaldirildi: false })),
  ];
  // Bırakma hareketi parçayı açan harekettir: bıraktığı kaydın tutması bırakan hükmüyle kapanır, lotun önceki "yeniden işle" hükmü kalkar.
  const birak = (t: readonly Tutan[]): Tutan[] => {
    if (birakma.length === 0) return [...t];
    const kapanan = birakma.reduce<Tutan[]>((l, o) => kapat(l, o, 'birakan'), [...t]);
    return kapanan.map((x) => (x.hukum === 'yeniden_isle' ? { ...x, kaldirildi: true } : x));
  };
  if (h.hedef === null) {
    // Çıkış: dönüşmüyorsa parça stoktan gitmiştir, dilimi de gider.
    const tasinan = h.donusuyor === true ? alinan.map((d) => ({ miktar: d.miktar, tutanlar: d.tutanlar, bilinmiyor: d.bilinmiyor })) : [];
    return { dilimler: birlestir(simdiki), tasinan, belirsiz, tutmayaniBirakti };
  }
  const hedef = h.hedef;
  const gelenler: Dilim[] = alinan.map((d) => ({ ...d, yer: hedef, tutanlar: birak(ekTutan(d.tutanlar)) }));
  const tasinanMiktar = alinan.reduce((t, d) => t + d.miktar, 0n);
  // Tutma hareketinin götürdüğü ama daha önce kimsenin tutmadığı parça yeni dilimdir.
  if (tutma.length > 0 && h.miktar > tasinanMiktar) {
    gelenler.push({ no: yeniNo, yer: hedef, miktar: h.miktar - tasinanMiktar, isEmriId: h.isEmriId, bilinmiyor: false, tutanlar: ekTutan([]) });
  }
  // Dönüşümden gelen: tutulan pay giriş miktarına oranlanır, yukarı yuvarlanır (eksik tutmaktansa fazla tutulur).
  if (h.gelen !== undefined && h.gelen.cikisMiktari > 0n) {
    let kalanGiris = h.miktar;
    for (const [i, t] of h.gelen.tasinan.entries()) {
      const pay = (t.miktar * h.miktar + h.gelen.cikisMiktari - 1n) / h.gelen.cikisMiktari;
      const miktar = pay < kalanGiris ? pay : kalanGiris;
      if (miktar > 0n) gelenler.push({ no: yeniNo + i, yer: hedef, miktar, isEmriId: h.isEmriId, bilinmiyor: t.bilinmiyor, tutanlar: ekTutan(t.tutanlar) });
      kalanGiris -= miktar;
    }
  }
  const duran = gelenler.filter(durur);
  return { dilimler: birlestir([...simdiki, ...duran]), tasinan: [], belirsiz, tutmayaniBirakti };
}

// Hareketsiz kapanış (hurda kararı: parça yerinde kalır): kaydın tuttuğu bütün dilimlerde tutan hükmüyle kapanır.
export function kapanisiIsle(dilimler: readonly Dilim[], o: { tur: TutanTuru; kayit: string }, hukum: Hukum): Dilim[] {
  const kapanan = dilimler.map((d) => (tutar(d, o) ? { ...d, tutanlar: kapat(d.tutanlar, o, hukum) } : d));
  return birlestir(kapanan.filter(durur));
}

// Değişmez (Test T2): bir yerdeki dilimlerin toplamı o yerin bakiyesini aşamaz; aşıyorsa dilim deftere uymuyordur.
export function yerToplamlari(dilimler: readonly Dilim[]): { yer: DilimYeri; miktar: bigint }[] {
  const sonuc: { yer: DilimYeri; miktar: bigint }[] = [];
  for (const d of dilimler) {
    const i = sonuc.findIndex((x) => ayniYer(x.yer, d.yer));
    if (i < 0) sonuc.push({ yer: d.yer, miktar: d.miktar }); else sonuc[i] = { yer: d.yer, miktar: sonuc[i]!.miktar + d.miktar };
  }
  return sonuc;
}

// Bir sayımda tutulan kalitede düşülen girdinin hangi ürün girişine dönüştüğü. Girdi önce kendi kalitesindeki girişe, yoksa serbest olmayan
// girişlere, o da yoksa bütün girişlere miktarlarıyla orantılı bölünür; kalan binde son girişe yazılır. Dönen miktarlar çıkışın birimindedir.
export interface DonusenCikis { hareketId: number; miktar: bigint; kalite: string }
export interface DonusumGirisi { hareketId: number; miktar: bigint; kalite: string }
export function donusumEslestir(cikislar: readonly DonusenCikis[], girisler: readonly DonusumGirisi[]): { cikisHareketId: number; girisHareketId: number; miktar: bigint }[] {
  const sonuc: { cikisHareketId: number; girisHareketId: number; miktar: bigint }[] = [];
  for (const c of cikislar) {
    if (c.miktar <= 0n) continue;
    const ayni = girisler.filter((g) => g.kalite === c.kalite && g.miktar > 0n), tutulan = girisler.filter((g) => g.kalite !== 'serbest' && g.miktar > 0n);
    const hedefler = ayni.length > 0 ? ayni : tutulan.length > 0 ? tutulan : girisler.filter((g) => g.miktar > 0n);
    const toplam = hedefler.reduce((t, g) => t + g.miktar, 0n);
    let kalan = c.miktar;
    for (const [i, g] of hedefler.entries()) {
      const pay = i === hedefler.length - 1 ? kalan : c.miktar * g.miktar / toplam;
      if (pay > 0n) sonuc.push({ cikisHareketId: c.hareketId, girisHareketId: g.hareketId, miktar: pay });
      kalan -= pay;
    }
  }
  return sonuc;
}
