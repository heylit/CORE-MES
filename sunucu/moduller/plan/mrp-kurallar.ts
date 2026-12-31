import { paralelOpNolari } from '#paylasilan/sozlesme/rota-dal-kurali.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { esdegerStokPayi } from './esdeger-stok-kurallar.ts';
import { bizimArz, musterinin, musteriPayiniDus, type MusteriArziGirdisi } from './musteri-arzi-kurallar.ts';

// 1472 M1: malzeme ihtiyaç raporu (brüt ve net), saf; yazmaz. Açık emirlerin kalan ihtiyacı (brüt eksi verilmiş net sarf) zamana göre
// sıralanır; serbest stok en erken tüketime, açık satın alma siparişi gelişi ihtiyaç gününden önce ya da aynı gün olan tüketime düşer.
// Rotası olan yarı mamul ve mamul bileşen önce kendi stoğu ve gelişiyle netlenir; karşılanamayan miktar ağacıyla (rota ürün ağacı)
// hammaddeye açılır. Ara katmanlar ayrıca netlenmez: ağaç yaprağa kadar brüt açılır. Stok kaydı olmayan malzemede net bilinmez (null);
// açılımda böyle bir yarı mamulün stoğu yok sayılır, yani tamamı üretilecek gibi açılır.
// 1543 a (M3): emniyet stoğu stoğun kritik seviyesidir. Tüketimlerden sonra kalan stok ve kullanılmayan açık sipariş kritik seviyenin
// altındaysa fark net ihtiyaca eklenir. Emniyet payı ağaçla açılmaz ve yalnız ihtiyacı olan malzemenin satırında görünür.

// Satın alınan katalog türleri (plan-ihtiyaci-kurallar ile aynı küme); bunlar açılmaz.
const SATIN_ALINAN_TURLER: ReadonlySet<string> = new Set(['hammadde', 'ticari_mal']);
const ESIK = 1e-9;
const YUVARLAMA = 0.005;

export interface MrpGirdisi {
  // Açık emirler; baslama: emrin başladığı an (ms), başlamamışta null.
  emirler: readonly { id: number; no: string; baslama: number | null }[];
  // Üretim emri -> adım malzemeleri (brüt, ondalık metin); ürünü olmayan emirde null.
  ihtiyaclar: ReadonlyMap<number, readonly { malzemeNo: number; opNo: number; brut: string }[] | null>;
  // Emre verilen: net sarf ve statü zincirindeki miktar (B-2482-8), malzeme başına ondalık metin; aynı malzemenin satırları toplanır.
  sarflar: readonly { emirId: number; malzemeId: number; miktar: string }[];
  // `${uretimEmriId}:${opNo}` -> adımın canlı plandaki başlangıcı (ms).
  baslangiclar: ReadonlyMap<string, number>;
  kartlar: ReadonlyMap<number, { tur: string }>;
  // Stok kaydı olan kartın serbest miktarı; kaydı olmayan kart haritada yoktur (stoku bilinmiyor).
  serbest: ReadonlyMap<number, string>;
  // 4889: açık işlerin fasondaki malzemesi. Serbest sayılmaz ama arzdır: önce bu, sonra serbest harcanır; artanı kritik seviyeyi doldurmaz.
  disarida?: ReadonlyMap<number, string>;
  // Kritik seviye (emniyet stoğu); tanımsız kart haritada yoktur.
  kritik: ReadonlyMap<number, string>;
  // Açık satın alma siparişlerinin kalan miktarı ve beklenen teslim günü (tarihsiz olabilir). null: okuyan satın almayı göremez (1545 a);
  // açık sipariş ve net bilinmez sayılır.
  gelisler: ReadonlyMap<number, readonly { tarih: string | null; miktar: string }[]> | null;
  // Açılan ürün -> 1 adedi için yaprak malzeme miktarları. Haritada olmayan ürün açılmaz (rotası yok ya da satın alınır).
  agaclar: ReadonlyMap<number, ReadonlyMap<number, number>>;
  // 3463-1b: kart -> eşdeğer grubu (kart dahil); satın alınan yaprakta grubun stoğu birlikte sayılır (serbest sütunu kartın kendisidir).
  esdegerler?: ReadonlyMap<number, readonly number[]>;
  // 4498 D1: açık üretim emirlerinin kalan çıktısı (uretimArzlari); satın alma gelişiyle aynı gün kuralıyla düşer.
  uretimArzlari?: ReadonlyMap<number, readonly UretimArzi[]>;
  // 4620 D7d2: sahipsiz üretim lotlarının açık emirlere ataması (lotAtamalari); dusulen > 0 olanlar emrin geçilen operasyonlarının satırlarından düşer.
  hazirLotlar?: readonly HazirLot[];
  // 4620 D7d2b: ağaçta düşen sahipsiz lotlar (lotluAgacYapraklari): açılan ürün -> kendi satırındaki lotlar ve yaprak -> o yaprağı azaltan lotlar.
  agacLotlari?: ReadonlyMap<number, AgacLotlari>;
  // 5459: serbest ve disarida'nın içinde müşterilerin lotlarında olan.
  musteriArzi?: MusteriArziGirdisi;
}
export interface AgacLotlari { kok: readonly HazirLot[]; yaprak: ReadonlyMap<number, readonly HazirLot[]> }

// 4620 D7d2 (madde 9 a): emri kapanmış ya da iptal olmuş, ara adımda duran üretim lotu aynı ürün ve MM revizyonundaki, lotun
// parçasını bekleyen açık emrin ihtiyacından düşer (5647: kural lotu işe bağlamanınkidir, isler ile gelir). Tek kullanım: lot id sırasıyla, kalanı olan ilk emre (teslim günü, boş en son; sonra emir id); lot
// kalanı başka emre geçmez. Şartlı kalite, son adımı belirsiz ve dal içinde duran lot düşmez, emirde görünür. Revizyonu boş olan eşit sayılmaz.
// rotaRevizyonuId ve rotadakiOpNo: parçayı çıkaran operasyonun revizyonu ve o revizyondaki numarası; yalnız ağaçta aranır. sonOpNo lotun kendi emrindedir.
export interface SahipsizLot {
  id: number; lotNo: string; urunMalzemeNo: number | null; rotaRevizyonuId: number | null; mamulRevizyonu: string | null;
  sonOpNo: number | null; rotadakiOpNo: number | null; belirsiz: boolean; adet: number | null; kalite: string | null;
  // D7d3 devirEngeli'nin lota ait sonucu: null bağlanabilir; dolu (son adım, statüsüz vb.) düşmez.
  engel: string | null;
  // 5459: lotun yapıldığı müşteri malının sahipleri; lot yalnız o müşterinin işine düşer, ağaçta hiç düşmez.
  sahipler?: readonly number[];
  // 5151: lot rotanın yan yana yürüyen bir hattında duruyor; op numarası öteki dalın yapıldığını göstermez, adedi dal parçasıdır.
  dalda?: boolean;
}
export interface LotAdayEmri {
  id: number; no: string; malzemeNo: number | null; adet: number; teslim: string | null;
  parcaRevizyonu: string | null; ustKayit: boolean;
  musteri?: number | null;
}
export type HazirLotNedeni = 'sartli' | 'belirsiz' | 'dalda';
export interface HazirLot {
  lotNo: string; emirId: number | null; emirNo: string | null; emirAdet: number | null; opNo: number | null; adet: number; dusulen: number; neden: HazirLotNedeni | null;
  // D7d2b: emirsiz (ağaçta düşen) lotun ürünü: açılan ürün ya da ara YM düğümü. Emre atanmış lotta null.
  dugumMalzemeId: number | null;
  // Emrin lotun geçtiği operasyonları (numara sıra değildir). Ağaçta boş.
  gecilen: readonly number[];
}
// Risk 1: D7d3'ün lota ait devir engeli aynen; statüsüz (son adımı geçmiş, serbest stokta) lot D7d3'te bağlanabilir ama D7d1 serbestinde
// sayıldığı için MRP düşümüne girmez.
export const lotMrpEngeli = (engel: string | null, statulu: boolean): string | null => engel ?? (statulu ? null : 'Statüsüz lot serbest stokta sayılır.');
export function emirlerinParalelOplari(
  adimlar: readonly { uretimEmriId: number; isEmriId: number; opNo: number; onculIsEmriIdleri: readonly number[] | null }[],
): Map<number, Set<number>> {
  const op = new Map(adimlar.map((a) => [a.isEmriId, a.opNo]));
  const emirler = new Map<number, { opNo: number; onculler: number[] | null }[]>();
  for (const a of adimlar) {
    const onculler = a.onculIsEmriIdleri === null ? null : a.onculIsEmriIdleri.flatMap((id) => op.get(id) ?? []);
    emirler.set(a.uretimEmriId, [...emirler.get(a.uretimEmriId) ?? [], { opNo: a.opNo, onculler }]);
  }
  return new Map([...emirler].map(([id, l]) => [id, paralelOpNolari(l)]));
}
const tekdir = (a: string | null, b: string | null): boolean => a !== null && b !== null && a.trim().toLocaleUpperCase('tr-TR') === b.trim().toLocaleUpperCase('tr-TR');
// isler: lot id -> lotu alabilecek emir -> parçayı çıkaran operasyonun o emirdeki numarası ve geçilen operasyonlar.
export type LotIsleri = ReadonlyMap<number, ReadonlyMap<number, { opNo: number | null; gecilen: readonly number[] }>>;
export function lotAtamalari(lotlar: readonly SahipsizLot[], emirler: readonly LotAdayEmri[], isler: LotIsleri): HazirLot[] {
  const sirali = [...emirler].filter((e) => !e.ustKayit && e.adet > 0 && e.malzemeNo !== null)
    .sort((a, b) => (a.teslim ?? '9999-12-31').localeCompare(b.teslim ?? '9999-12-31') || a.id - b.id);
  const kalan = new Map(sirali.map((e) => [e.id, e.adet]));
  const sonuc: HazirLot[] = [];
  for (const l of [...lotlar].sort((a, b) => a.id - b.id)) {
    if (l.adet === null || !(l.adet > 0)) continue;
    const uyan = sirali.filter((e) => e.malzemeNo === l.urunMalzemeNo && isler.get(l.id)?.has(e.id) === true
      && tekdir(e.parcaRevizyonu, l.mamulRevizyonu) && (l.sahipler ?? []).every((x) => x === e.musteri));
    if (uyan.length === 0) continue;
    // Risk 1: son adımı bitmiş ya da statüsüz lot (D7d3 devirEngeli'nin lota ait kısmı) D7d1 serbestinde sayılır; düşüme girmez.
    if (l.engel !== null) continue;
    if (l.kalite !== 'serbest' && l.kalite !== 'sartli') continue;
    const neden: HazirLotNedeni | null = l.belirsiz || l.sonOpNo === null ? 'belirsiz' : l.kalite === 'sartli' ? 'sartli' : l.dalda === true ? 'dalda' : null;
    const e = neden === null ? uyan.find((x) => (kalan.get(x.id) ?? 0) > 0) : uyan[0];
    if (e === undefined) continue;
    const dusulen = neden === null ? Math.min(l.adet, kalan.get(e.id) ?? 0) : 0;
    if (dusulen > 0) kalan.set(e.id, (kalan.get(e.id) ?? 0) - dusulen);
    const { opNo, gecilen } = isler.get(l.id)!.get(e.id)!;
    sonuc.push({ lotNo: l.lotNo, emirId: e.id, emirNo: e.no, emirAdet: e.adet, opNo: neden === 'belirsiz' ? null : opNo ?? l.sonOpNo, adet: l.adet, dusulen, neden, dugumMalzemeId: null, gecilen });
  }
  return sonuc;
}

// 4498 D1: açık emrin kalan çıktısı o malzemenin arzıdır: kalan = adet - son kök adımın sağlamı (eksi olmaz). Gün: canlı planda son adımın
// bitişi, yoksa emrin teslimi, o da yoksa tarihsiz (tarihsiz arz yalnız günü bilinmeyen tüketime düşer).
// 5221 (kullanıcı 26.12): çıktısı fasondan dönecek emir (fasondan) günü ne olursa olsun düşer. Parça zaten yapılıyor; geç kalması yeniden
// alınması demek değildir, satırda günü belirsiz diye yazılır. Kalan = işlenecek adet - kayıp - kararı verilmiş dönüş; karar bekleyen dönüş
// serbest stokta olmadığı için kalanda durur. serbest: emrin serbest stoğa çıktısı; dönenle birlikte fasona gitmeyi bekleyeni de sayar (statüsüz
// işte ara parça ürünün kendisi gibi serbesttir). İkisinden büyüğü düşer: dönüp başka işe verilen parça emre bir daha gelmez.
export interface UretimArzi { emirId: number; tarih: string | null; miktar: number; fasondan?: boolean }
export interface CiktiSatiri {
  emirId: number; malzemeNo: number; adet: number; teslim: string | null; sonIsEmriId: number | null; saglam: number;
  fason?: { hedef: number; kayip: number; donenSaglam: number; kolaAyrilan: number; kararBekleyen: number; serbest: number; dagitim: number | null } | null;
}
// Partilere dağıtılmış işin serbest stoğa çıktısı. Ana emirde üretilen parça ana emrin adıyla girer, partinin adıyla fasona gider; bu yüzden ağacın
// bütününden okunur. Kapanmış partinin kendi parçası çıkarılır: anadan aldığı (gönderdiği kadar, göndermediyse açık partilerden artan) ve neti.
export function dagitimCiktisi(
  uyeler: readonly { id: number; adet: number; ustKayit: boolean; kapali: boolean; katildi: boolean }[],
  hareketler: ReadonlyMap<number, { net: number; uretim: number; fasona: number }>,
): number {
  const h = (id: number) => hareketler.get(id) ?? { net: 0, uretim: 0, fasona: 0 };
  const partiler = uyeler.filter((u) => !u.ustKayit && !u.katildi);
  const pay = (u: { id: number; adet: number }) => Math.max(0, u.adet - h(u.id).uretim);
  let artan = uyeler.reduce((t, u) => t + (u.ustKayit ? h(u.id).uretim : 0), 0) - partiler.reduce((t, u) => t + (u.kapali ? 0 : pay(u)), 0);
  let toplam = uyeler.reduce((t, u) => t + h(u.id).net, 0);
  for (const u of partiler) {
    if (!u.kapali) continue;
    const alinan = Math.max(Math.min(u.adet, Math.max(0, h(u.id).fasona - h(u.id).uretim)), Math.min(pay(u), Math.max(0, artan)));
    artan -= alinan;
    toplam -= Math.max(0, alinan + h(u.id).net);
  }
  return Math.max(0, toplam);
}
// dagitimlar: dağıtılmış ana emir -> dagitimCiktisi; açık partilerinin dönenini aşan kısmı kalanlarından sırayla düşer.
export function uretimArzlari(satirlar: readonly CiktiSatiri[], bitisler: ReadonlyMap<number, number>, dagitimlar: ReadonlyMap<number, number> = new Map()): Map<number, UretimArzi[]> {
  const donen = (f: NonNullable<CiktiSatiri['fason']>) => Math.max(0, f.donenSaglam - f.kararBekleyen - f.kolaAyrilan);
  const bekleyen = new Map(dagitimlar);
  for (const { fason: f } of satirlar) if (f && f.dagitim !== null) bekleyen.set(f.dagitim, (bekleyen.get(f.dagitim) ?? 0) - donen(f));
  const sonuc = new Map<number, UretimArzi[]>();
  const ekle = (malzemeNo: number, x: UretimArzi) => { if (x.miktar > ESIK) sonuc.set(malzemeNo, [...(sonuc.get(malzemeNo) ?? []), x]); };
  for (const x of satirlar) {
    if (x.fason) {
      const f = x.fason;
      const kalan = Math.max(0, f.hedef - f.kayip - (f.dagitim === null ? Math.max(f.serbest, donen(f)) : donen(f)));
      const dusen = f.dagitim === null ? 0 : Math.min(kalan, Math.max(0, bekleyen.get(f.dagitim) ?? 0));
      if (f.dagitim !== null) bekleyen.set(f.dagitim, (bekleyen.get(f.dagitim) ?? 0) - dusen);
      ekle(x.malzemeNo, { emirId: x.emirId, tarih: null, miktar: kalan - dusen, fasondan: true });
      continue;
    }
    const bitis = x.sonIsEmriId === null ? undefined : bitisler.get(x.sonIsEmriId);
    ekle(x.malzemeNo, { emirId: x.emirId, tarih: bitis !== undefined ? tesisGunu(bitis) : x.teslim, miktar: x.adet - Math.max(0, x.saglam) });
  }
  return sonuc;
}

// Bölünmüş adımın parçaları ayrı yerleşir: adımın bitişi en geç parçanın bitişidir.
export function sonBitisler(yerler: readonly { isEmriId: number; bitis: Date }[]): Map<number, number> {
  const bitisler = new Map<number, number>();
  for (const y of yerler) bitisler.set(y.isEmriId, Math.max(bitisler.get(y.isEmriId) ?? -Infinity, y.bitis.getTime()));
  return bitisler;
}

// 4498 D1 (Risk B1): ağaçtaki ara yarı mamulün açık üretim emri o düğümün ihtiyacını karşılar; karşılanan pay alt düğümlere açılmaz.
// Düğümler ön sıradadır (üst, çocuklarından önce; ust listedeki sırası). Arz ağaçlar arasında paylaşılır (arzKalan azalır). Ara katmanda
// gün kuralı yoktur: tüketen emirden önce biteceği varsayılır. Arz yoksa sonuç ağacın yaprak toplamıdır.
export interface AgacDugumuOzeti { ust: number | null; malzemeId: number; toplamMiktar: number; acilir: boolean; opNo?: number; revizyonId?: number | null }

// 4620 D7d2b (9 a): emri olmayan, ağaçla açılan ürünün ya da ara YM düğümünün sahipsiz, yarı işlenmiş lotu. D7d2a'da emre atanan lot buraya
// gelmez (tek kullanım). Yalnız serbest kaliteli, engelsiz ve son OP'si bilinen lot.
export interface AgacLotu { id: number; lotNo: string; urunMalzemeNo: number | null; rotaRevizyonuId: number | null; mamulRevizyonu: string | null; sonOpNo: number; adet: number }
export interface AgacLotGirdisi {
  lotlar: readonly AgacLotu[];
  // Lot id -> ağaçlarda kullanılmamış adet; ağaçlar arasında paylaşılır (arzKalan gibi).
  lotKalan: Map<number, number>;
  // Kartın yürürlükteki parça (MM) revizyonu; bilinmeyen kart haritada yok (eşleşmez).
  yururlukteRev: ReadonlyMap<number, string>;
  kok: { malzemeId: number; revizyonId: number | null; miktar: number };
}
// Ağaca giren adaylar: D7d2a'da bir emre atanmamış (lot no), engelsiz, serbest kaliteli, son OP'si bilinen lot (şartlı, belirsiz ve dal içindeki ağaçta
// ne düşer ne görünür; emri olmadığı için bağlanacağı satır yok).
export function agacLotAdaylari(lotlar: readonly SahipsizLot[], atananlar: readonly HazirLot[]): AgacLotu[] {
  const atanan = new Set(atananlar.map((h) => h.lotNo));
  return lotlar.flatMap((l) => (l.engel === null && l.kalite === 'serbest' && !l.belirsiz && l.dalda !== true && l.sonOpNo !== null && l.rotadakiOpNo !== null && l.adet !== null && l.adet > 0 && (l.sahipler ?? []).length === 0
    && !atanan.has(l.lotNo)
    ? [{ id: l.id, lotNo: l.lotNo, urunMalzemeNo: l.urunMalzemeNo, rotaRevizyonuId: l.rotaRevizyonuId, mamulRevizyonu: l.mamulRevizyonu, sonOpNo: l.rotadakiOpNo, adet: l.adet }]
    : []));
}
export interface AgacLotKullanimi { lot: AgacLotu; dugumMalzemeId: number; adet: number; yapraklar: number[] }

// 4498 D1: ağaç düğümünün açık emir arzı (kalanı ağaçlar arasında paylaşılır) düğüm ihtiyacının o kadarını karşılar; düğüm ancak
// karşılanmayan payı kadar aşağı açılır. Arz düğüm ihtiyacından fazlaysa yalnız ihtiyaç kadar düşer, artan sonraki ağaca kalır.
// 4620 D7d2b: arzdan sonra kalan düğüm ihtiyacı (kökte açılan miktar) aynı ürün, rota revizyonu (ağacın açıldığı) ve yürürlükteki MM
// revizyonundaki sahipsiz lotla karşılanır; lot k adet ise düğümün OP <= lotun son OP'si olan çocukları k adetlik az açılır, sonrakiler tam.
export function lotluAgacYapraklari(
  dugumler: readonly AgacDugumuOzeti[], arzKalan: Map<number, number>, lot?: AgacLotGirdisi,
): { yapraklar: Map<number, number>; kullanimlar: AgacLotKullanimi[] } {
  interface Kesim { k: number; sonOp: number; kullanim: AgacLotKullanimi }
  const kullanimlar: AgacLotKullanimi[] = [];
  const kes = (malzemeId: number, revizyonId: number | null | undefined, ihtiyac: number): Kesim[] => {
    if (lot === undefined || revizyonId == null || !(ihtiyac > ESIK)) return [];
    const rev = lot.yururlukteRev.get(malzemeId) ?? null;
    const l: Kesim[] = [];
    let kalan = ihtiyac;
    for (const x of [...lot.lotlar].sort((a, b) => a.id - b.id)) {
      if (x.urunMalzemeNo !== malzemeId || x.rotaRevizyonuId !== revizyonId || !tekdir(x.mamulRevizyonu, rev)) continue;
      const k = Math.min(kalan, lot.lotKalan.get(x.id) ?? 0);
      if (!(k > ESIK)) continue;
      lot.lotKalan.set(x.id, (lot.lotKalan.get(x.id) ?? 0) - k);
      kalan -= k;
      const kullanim = { lot: x, dugumMalzemeId: malzemeId, adet: k, yapraklar: [] };
      kullanimlar.push(kullanim);
      l.push({ k, sonOp: x.sonOpNo, kullanim });
      if (!(kalan > ESIK)) break;
    }
    return l;
  };
  // Düğümün kalan ihtiyacı (U), toplamı ve lot kesimleri; çocuğun payı (U - OP'sine dokunan kesimler) / toplam. Dört haneye aşağı (Risk 2).
  interface Ust { u: number; toplam: number; kesimler: Kesim[]; etkileyen: Kesim[] }
  const kokU = lot?.kok.miktar ?? 1;
  const kok: Ust = { u: kokU, toplam: kokU, kesimler: lot === undefined ? [] : kes(lot.kok.malzemeId, lot.kok.revizyonId, lot.kok.miktar), etkileyen: [] };
  const ustler: Ust[] = [];
  const yapraklar = new Map<number, number>();
  const pay = (u: Ust, opNo: number | undefined): { oran: number; etkileyen: Kesim[] } => {
    const dokunan = u.kesimler.filter((c) => opNo !== undefined && opNo <= c.sonOp);
    const dusum = Math.floor(dokunan.reduce((t, c) => t + c.k, 0) * 10_000 + ESIK) / 10_000;
    return { oran: u.toplam > 0 ? Math.max(0, u.u - dusum) / u.toplam : 0, etkileyen: [...u.etkileyen, ...dokunan] };
  };
  dugumler.forEach((d, i) => {
    const ust = d.ust === null ? kok : ustler[d.ust];
    const { oran, etkileyen } = ust === undefined ? { oran: 0, etkileyen: [] } : pay(ust, d.opNo);
    const ihtiyac = d.toplamMiktar * oran;
    if (!d.acilir) {
      ustler[i] = { u: 0, toplam: 0, kesimler: [], etkileyen: [] };
      yapraklar.set(d.malzemeId, (yapraklar.get(d.malzemeId) ?? 0) + ihtiyac);
      for (const c of etkileyen) if (!c.kullanim.yapraklar.includes(d.malzemeId)) c.kullanim.yapraklar.push(d.malzemeId);
      return;
    }
    const k = Math.max(0, Math.min(ihtiyac, arzKalan.get(d.malzemeId) ?? 0));
    if (k > 0) arzKalan.set(d.malzemeId, (arzKalan.get(d.malzemeId) ?? 0) - k);
    const u = ihtiyac - k;
    ustler[i] = { u, toplam: d.toplamMiktar, kesimler: kes(d.malzemeId, d.revizyonId, u), etkileyen };
  });
  return { yapraklar, kullanimlar };
}
export const arzliAgacYapraklari = (dugumler: readonly AgacDugumuOzeti[], arzKalan: Map<number, number>): Map<number, number> =>
  lotluAgacYapraklari(dugumler, arzKalan).yapraklar;

// 4620 D7d2b: ağaç lot kullanımlarını satırlara dağıtır: açılan ürün satırı bütün kullanımları (kendi ve ara YM düğümü), yaprak satırı
// kendisini azaltanları gösterir. Emirsiz kayıt: dusulen = kullanılan adet, opNo lotun son OP'si.
export function agacLotKayitlari(kullanimlar: readonly AgacLotKullanimi[]): AgacLotlari {
  const kayit = (x: AgacLotKullanimi): HazirLot => ({
    lotNo: x.lot.lotNo, emirId: null, emirNo: null, emirAdet: null, opNo: x.lot.sonOpNo, adet: x.lot.adet,
    dusulen: Math.floor(x.adet * 10_000 + ESIK) / 10_000, neden: null, dugumMalzemeId: x.dugumMalzemeId, gecilen: [],
  });
  const yaprak = new Map<number, HazirLot[]>();
  for (const x of kullanimlar) for (const y of x.yapraklar) yaprak.set(y, [...yaprak.get(y) ?? [], kayit(x)]);
  return { kok: kullanimlar.map(kayit), yaprak };
}

export interface MrpSatiri {
  malzemeNo: number;
  // Kalan brüt ihtiyaç (verilmiş sarf düşülmüş), dört haneye yuvarlanmış.
  brut: number;
  // Serbest stok; stok kaydı yoksa null.
  serbest: number | null;
  // İşlerin fasondaki malzemesi (4889); yoksa 0, stok kaydı yoksa null.
  disarida: number | null;
  // 5459: serbest ve dışarıdakinin içinden müşterilerin malı; yalnız kendi işlerine düşer. Yoksa alan yoktur.
  musterinin?: number;
  // Açık satın alma siparişlerinin kalan toplamı (geliş günü ne olursa olsun); satın alma görünmüyorsa null.
  acikSiparis: number | null;
  // Stok ve zamanında gelen siparişle karşılanamayan miktar; stok ya da satın alma bilinmiyorsa null.
  net: number | null;
  // Net ihtiyaca eklenen emniyet payı; kritik seviye tanımsızsa ya da stok bilinmiyorsa null.
  emniyetPayi: number | null;
  // 5221: ihtiyaçtan düşen, fasondan dönecek (günü belirsiz) üretim; stok kaydı olmayan kartta da bilinir, satın alma görünmüyorsa null.
  fasondan: number | null;
  // İlk tüketimin tesis günü; tüketen adım planda değilse ve emir başlamamışsa null.
  ihtiyacTarihi: string | null;
  // Karşılanamayan ilk tüketimin tesis günü; eksik yoksa, günü bilinmiyorsa ya da net bilinmiyorsa null. Net bilinmezken gün stoğu sıfır,
  // siparişi yok sayıp çıkar; görmeyene (1545 a) var olmayan bir eksik günü göstermesin diye boş gelir.
  eksikTarihi: string | null;
  emirler: string[];
  // Bu satırın ihtiyacını doğuran açılmış ürünler (doğrudan emirden gelen ihtiyaçta boş).
  acilanlar: number[];
  // Ürün ağacıyla açıldı: net miktar alt malzemelere dağıtıldı.
  acildi: boolean;
  // 4620 D7d2: bu malzemenin emir satırlarına dokunan hazır (sahipsiz) lotlar; düşmeyen şartlı ve belirsiz olanlar da.
  hazirLotlar: HazirLot[];
  // Satırın ihtiyacı iş iş, tüketim sırasıyla; toplamı brut'tur (Malzeme 360 "Gidecek"). gun: tüketim planda değilse ve emir
  // başlamamışsa null. acilan: ihtiyacı doğuran açılmış ürün.
  isler: { emirId: number; emirNo: string; gun: string | null; miktar: number; acilan: number | null }[];
}

interface Talep { malzemeNo: number; miktar: number; zaman: number | null; emirId: number; emirNo: string; acilan: number | null; lotlar?: readonly HazirLot[] }
interface Netleme { satir: MrpSatiri; acik: Talep[] }

const sayi = (m: string): number => { const n = Number(m); return Number.isFinite(n) ? n : 0; };
const yuvarla = (n: number): number => Math.round(n * 10_000) / 10_000;
const arzStogu = (g: Pick<MrpGirdisi, 'serbest' | 'disarida' | 'musteriArzi'>, no: number): number =>
  Math.max(0, bizimArz(no, sayi(g.serbest.get(no) ?? '0') + sayi(g.disarida?.get(no) ?? '0'), g.musteriArzi));
const musterisiz = (g: Pick<MrpGirdisi, 'musteriArzi'>, no: number, l: readonly Talep[]): Talep[] => musteriPayiniDus(no, [...l].sort(zamanSirasi), g.musteriArzi);
const talepToplami = (l: readonly Talep[]): number => l.reduce((t, x) => t + x.miktar, 0);
const zamanSirasi = (a: Talep, b: Talep): number =>
  (a.zaman ?? Infinity) - (b.zaman ?? Infinity) || a.emirNo.localeCompare(b.emirNo, 'tr');

// 4620 D7d1 (8 a): mamul ve yarı mamulde serbest stok yürürlükteki parça revizyonuyla sayılır. Sayılan = aynı + revizyonu bilinmeyen
// (eski parti bugünkü gibi); farklı revizyon sayılmaz, satırda ayrı görünür. Yürürlükte revizyonu olmayan kartta ayrım yoktur.
const REVIZYONLU_TURLER: ReadonlySet<string> = new Set(['mamul', 'yarimamul']);
export const revizyonluTurMu = (tur: string | null | undefined): boolean => tur != null && REVIZYONLU_TURLER.has(tur);
export interface SerbestRevizyonOzeti { yururlukte: string | null; farkli: number; farkliRevizyonlar: string[]; bilinmiyor: number }
export function revizyonluSerbest(
  tur: string | null | undefined, serbest: string,
  r: { yururlukte: string | null; ayni: string; farkli: string; farkliRevizyonlar: readonly string[]; bilinmiyor: string } | undefined,
): { serbest: string; revizyon: SerbestRevizyonOzeti | null } {
  if (!revizyonluTurMu(tur) || r === undefined) return { serbest, revizyon: null };
  if (r.yururlukte === null) return { serbest, revizyon: { yururlukte: null, farkli: 0, farkliRevizyonlar: [], bilinmiyor: 0 } };
  const binde = (m: string): number => Math.round(sayi(m) * 1000);
  return {
    serbest: ((binde(r.ayni) + binde(r.bilinmiyor)) / 1000).toString(),
    revizyon: { yururlukte: r.yururlukte, farkli: sayi(r.farkli), farkliRevizyonlar: [...r.farkliRevizyonlar], bilinmiyor: sayi(r.bilinmiyor) },
  };
}

// 4620 D7d2: emre atanan hazır lotların malzeme başına düştüğü pay: emrin lotun geçtiği operasyonlarının satırlarından brüt x düşülen / emir adedi.
// Risk 2: düşüm aşağı yuvarlanır (ihtiyaç yukarı). MRP raporu ve satın almanın plan ihtiyacı aynı düşümü kullanır (5151).
export function hazirLotDusumu(satirlar: readonly { malzemeNo: number; opNo: number; brut: string }[], lotlar: readonly HazirLot[]): Map<number, number> {
  const dusum = new Map<number, number>();
  for (const h of lotlar) {
    if (h.dusulen <= 0 || h.opNo === null) continue;
    for (const s of satirlar) if (h.gecilen.includes(s.opNo)) dusum.set(s.malzemeNo, (dusum.get(s.malzemeNo) ?? 0) + sayi(s.brut) * h.dusulen / (h.emirAdet ?? 1));
  }
  return new Map([...dusum].map(([no, m]) => [no, Math.floor(m * 10_000 + ESIK) / 10_000]));
}

// 5138: partilere dağıtılmış ana işin yalnız karşılanmamış malzemesi kalır (birkaç gramlık fark dağıtımın yuvarlamasıdır); öteki satırları listeden düşer.
// Bitmemiş adımında üretilecek parçası yoktur: adedi önceki adımın hurdasıdır.
export function ustKayitIhtiyaclari<T extends { malzemeNo: number; opNo: number; brut: string }>(
  ihtiyaclar: ReadonlyMap<number, T[] | null>, adimlar: readonly { uretimEmriId: number; opNo: number; durum: string }[], ustler: readonly number[], sarflar: readonly { emirId: number; malzemeId: number; miktar: string }[],
): Map<number, T[] | null> {
  const sonuc = new Map(ihtiyaclar);
  for (const id of ustler) {
    const bitmis = new Set(adimlar.filter((a) => a.uretimEmriId === id && a.durum === 'tamam').map((a) => a.opNo));
    const satirlar = (ihtiyaclar.get(id) ?? []).filter((s) => bitmis.has(s.opNo));
    const kalan = new Map<number, number>();
    for (const s of satirlar) kalan.set(s.malzemeNo, (kalan.get(s.malzemeNo) ?? 0) + sayi(s.brut));
    for (const x of sarflar) if (x.emirId === id) kalan.set(x.malzemeId, (kalan.get(x.malzemeId) ?? 0) - sayi(x.miktar));
    sonuc.set(id, satirlar.filter((s) => kalan.get(s.malzemeNo)! > YUVARLAMA));
  }
  return sonuc;
}

function brutTalepler(g: MrpGirdisi): Talep[] {
  const l: Talep[] = [];
  for (const e of g.emirler) {
    const satirlar = g.ihtiyaclar.get(e.id);
    if (!satirlar) continue;
    const malzeme = new Map<number, { brut: number; zaman: number | null }>();
    for (const s of satirlar) {
      const m = malzeme.get(s.malzemeNo) ?? { brut: 0, zaman: null };
      m.brut += sayi(s.brut);
      const z = g.baslangiclar.get(`${e.id}:${s.opNo}`) ?? e.baslama;
      if (z !== null) m.zaman = Math.min(m.zaman ?? Infinity, z);
      malzeme.set(s.malzemeNo, m);
    }
    const lotlar = (g.hazirLotlar ?? []).filter((h) => h.emirId === e.id);
    const dusum = hazirLotDusumu(satirlar, lotlar);
    for (const [no, m] of malzeme) {
      const verilen = g.sarflar.filter((x) => x.emirId === e.id && x.malzemeId === no).reduce((t, x) => t + sayi(x.miktar), 0);
      const kalan = m.brut - verilen - (dusum.get(no) ?? 0);
      const dokunan = lotlar.filter((h) => h.opNo === null || satirlar.some((s) => s.malzemeNo === no && h.gecilen.includes(s.opNo)));
      if (kalan > ESIK) l.push({ malzemeNo: no, miktar: kalan, zaman: m.zaman, emirId: e.id, emirNo: e.no, acilan: null, lotlar: dokunan });
      else if (dokunan.length > 0) l.push({ malzemeNo: no, miktar: 0, zaman: m.zaman, emirId: e.id, emirNo: e.no, acilan: null, lotlar: dokunan });
    }
  }
  return l;
}

// Tek malzemenin talepleri: stok önce, sonra geliş günü tüketim gününden sonra olmayan üretim arzı ve sipariş. Günü bilinmeyen tüketime her geliş düşer;
// tarihsiz geliş yalnız günü bilinmeyen tüketime düşer.
function netle(malzemeNo: number, talepler: readonly Talep[], g: MrpGirdisi, acildi: boolean, grupPayi = 0): Netleme {
  const sirali = [...talepler].sort(zamanSirasi);
  const kayit = g.serbest.get(malzemeNo);
  let stok = Math.max(0, arzStogu(g, malzemeNo) + grupPayi);
  const gelis = (g.gelisler?.get(malzemeNo) ?? []).map((x) => ({ tarih: x.tarih, kalan: Math.max(0, sayi(x.miktar)) }))
    .sort((a, b) => (a.tarih ?? '9999-12-31').localeCompare(b.tarih ?? '9999-12-31'));
  const acikSiparis = gelis.reduce((t, x) => t + x.kalan, 0);
  // Talepler zaman sırasıyla işlendiği için önceki talebe uyan arz sonrakine de uyar: arzların sırası net sonucu değiştirmez.
  const uretim = (g.uretimArzlari?.get(malzemeNo) ?? []).filter((x) => x.fasondan !== true).map((x) => ({ tarih: x.tarih, kalan: Math.max(0, x.miktar) }));
  // Günü belirsiz olan en son düşer: günü yetişen arz varken satırda fason yazısı çıkmaz.
  const fasonToplami = (g.uretimArzlari?.get(malzemeNo) ?? []).reduce((t, x) => t + (x.fasondan === true ? Math.max(0, x.miktar) : 0), 0);
  let fason = fasonToplami;
  let eksik = 0;
  let eksikZaman: number | null | undefined;
  const acik: Talep[] = [];
  for (const t of musterisiz(g, malzemeNo, talepler)) {
    let kalan = t.miktar;
    const k = Math.min(stok, kalan);
    stok -= k;
    kalan -= k;
    const gun = t.zaman === null ? null : tesisGunu(t.zaman);
    for (const x of [...uretim, ...gelis]) {
      if (kalan <= ESIK) break;
      if (gun !== null && (x.tarih === null || x.tarih > gun)) continue;
      const y = Math.min(x.kalan, kalan);
      x.kalan -= y;
      kalan -= y;
    }
    const f = Math.min(fason, kalan);
    fason -= f;
    kalan -= f;
    if (kalan <= ESIK) continue;
    eksik += kalan;
    if (eksikZaman === undefined) eksikZaman = t.zaman;
    acik.push({ ...t, miktar: kalan });
  }
  const kritik = g.kritik.get(malzemeNo);
  const fasonsuzPay = kayit === undefined || kritik === undefined || g.gelisler === null
    ? null
    : Math.max(0, sayi(kritik) - Math.min(stok, Math.max(0, sayi(kayit))) - [...uretim, ...gelis].reduce((t, x) => t + x.kalan, 0));
  const emniyetPayi = fasonsuzPay === null ? null : Math.max(0, fasonsuzPay - fason);
  const fasondan = fasonToplami - fason + (fasonsuzPay ?? 0) - (emniyetPayi ?? 0);
  const netBilinir = (kayit !== undefined || grupPayi > ESIK) && g.gelisler !== null;
  const ilk = sirali[0]?.zaman ?? null;
  const emirler: string[] = [];
  for (const t of sirali) if (!emirler.includes(t.emirNo)) emirler.push(t.emirNo);
  const acilanlar = [...new Set(sirali.flatMap((t) => (t.acilan === null ? [] : [t.acilan])))].sort((a, b) => a - b);
  return {
    satir: {
      malzemeNo,
      brut: yuvarla(sirali.reduce((t, x) => t + x.miktar, 0)),
      serbest: kayit === undefined ? null : yuvarla(sayi(kayit)),
      disarida: kayit === undefined ? null : yuvarla(sayi(g.disarida?.get(malzemeNo) ?? '0')),
      ...(musterinin(g.musteriArzi, malzemeNo) > ESIK ? { musterinin: yuvarla(musterinin(g.musteriArzi, malzemeNo)) } : {}),
      acikSiparis: g.gelisler === null ? null : yuvarla(acikSiparis),
      net: !netBilinir ? null : yuvarla(eksik + (emniyetPayi ?? 0)),
      emniyetPayi: emniyetPayi === null ? null : yuvarla(emniyetPayi),
      fasondan: g.gelisler === null ? null : yuvarla(fasondan),
      ihtiyacTarihi: ilk === null ? null : tesisGunu(ilk),
      eksikTarihi: !netBilinir || eksikZaman === undefined || eksikZaman === null ? null : tesisGunu(eksikZaman),
      emirler, acilanlar, acildi,
      hazirLotlar: [...new Map(sirali.flatMap((t) => t.lotlar ?? []).map((h) => [`${h.lotNo}:${String(h.emirId ?? `d${String(h.dugumMalzemeId)}`)}`, h] as const)).values()],
      isler: sirali.filter((t) => t.miktar > ESIK).map((t) => ({ emirId: t.emirId, emirNo: t.emirNo, gun: t.zaman === null ? null : tesisGunu(t.zaman), miktar: yuvarla(t.miktar), acilan: t.acilan })),
    },
    acik,
  };
}

const grupla = (l: readonly Talep[]): Map<number, Talep[]> => {
  const m = new Map<number, Talep[]>();
  for (const t of l) m.set(t.malzemeNo, [...(m.get(t.malzemeNo) ?? []), t]);
  return m;
};

const acilirMi = (g: Pick<MrpGirdisi, 'kartlar'>, malzemeNo: number): boolean => {
  const tur = g.kartlar.get(malzemeNo)?.tur;
  return tur !== undefined && !SATIN_ALINAN_TURLER.has(tur);
};

// Açılacak ürünler ve karşılanamayan toplamları: çağıran ağacı bu miktarla okur (yuvarlama payı küçük kalır), agaclar'ı ondan kurar.
export function acilacakUrunler(g: Omit<MrpGirdisi, 'agaclar'>): Map<number, number> {
  const sonuc = new Map<number, number>();
  for (const [no, l] of grupla(brutTalepler({ ...g, agaclar: new Map() }))) {
    if (!acilirMi(g, no)) continue;
    const toplam = netle(no, l, { ...g, agaclar: new Map() }, true).acik.reduce((t, x) => t + x.miktar, 0);
    if (toplam > ESIK) sonuc.set(no, toplam);
  }
  return sonuc;
}

export function mrpSatirlari(g: MrpGirdisi): MrpSatiri[] {
  const satirlar: MrpSatiri[] = [];
  const yapraklar: Talep[] = [];
  // Açılan kart stoğunu üst düzeyde kendi talebine kullanır: eşdeğer payında yalnız artanı verir, pay almaz (Risk 3463-1b K1).
  const acilanKullanim = new Map<number, number>();
  for (const [no, l] of grupla(brutTalepler(g))) {
    const agac = acilirMi(g, no) ? g.agaclar.get(no) : undefined;
    if (agac === undefined) { yapraklar.push(...l); continue; }
    acilanKullanim.set(no, Math.min(arzStogu(g, no), talepToplami(musterisiz(g, no, l))));
    const n = netle(no, l, g, true);
    const agacLot = g.agacLotlari?.get(no);
    satirlar.push(agacLot === undefined ? n.satir : { ...n.satir, hazirLotlar: [...n.satir.hazirLotlar, ...agacLot.kok] });
    for (const t of n.acik) {
      for (const [alt, birim] of agac) {
        const miktar = t.miktar * birim;
        const lotlar = agacLot?.yaprak.get(alt);
        if (miktar > ESIK) yapraklar.push({ malzemeNo: alt, miktar, zaman: t.zaman, emirId: t.emirId, emirNo: t.emirNo, acilan: no, ...(lotlar === undefined ? {} : { lotlar }) });
      }
    }
  }
  const yaprakGrubu = grupla(yapraklar);
  const toplam = new Map(acilanKullanim);
  for (const [no, l] of yaprakGrubu) toplam.set(no, (toplam.get(no) ?? 0) + talepToplami(musterisiz(g, no, l)));
  const arz = new Map([...g.serbest.keys()].map((no) => [no, String(arzStogu(g, no))]));
  const pay = esdegerStokPayi(toplam, arz, g.esdegerler ?? new Map());
  for (const [no, l] of yaprakGrubu) satirlar.push(netle(no, l, g, false, pay.get(no) ?? 0).satir);
  return satirlar.sort((a, b) =>
    (a.eksikTarihi ?? '9999-12-31').localeCompare(b.eksikTarihi ?? '9999-12-31')
    || (a.ihtiyacTarihi ?? '9999-12-31').localeCompare(b.ihtiyacTarihi ?? '9999-12-31')
    || a.malzemeNo - b.malzemeNo);
}
