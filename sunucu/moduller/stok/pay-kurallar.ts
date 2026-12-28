// 5247 (ADR 0036): duran parçanın hangi işin olduğu. Tetik hareketi kendi işi adına yazar; hareket o işin payından fazlasını aldıysa parçanın kimden
// geldiği, neyin yer değiştirdiği ve geri almada kime döndüğü burada bulunur ve devir olarak yazılır. Hiçbir ekran ve sınır bu sonucu okumaz.

export interface PayYeri { konumId: number; partiId: number | null; statuId: number; kaliteDurumu: string }
// emirId boşsa parça sahipsizdir.
export interface Pay extends PayYeri { emirId: number | null; miktar: bigint }
export type PayNedeni =
  'ayir' | 'kaldir' | 'bol' | 'ustten' | 'kardes' | 'karar' | 'kol-iptal' | 'birles' | 'dagit' | 'adet' | 'artan' | 'bagla' | 'kendi' | 'hatali' | 'kapanis' | 'alma' | 'tasima' | 'takas' | 'gec-takas' | 'eksi' | 'geri';
export interface PayDevri { yer: PayYeri; eski: number | null; yeni: number | null; miktar: bigint; neden: PayNedeni; geriAlinanId: number | null }
// kalan: devrin daha geri alınmamış miktarı.
export interface EskiPayDevri { id: number; hareketId: number | null; neden: PayNedeni; yer: PayYeri; eski: number | null; yeni: number | null; kalan: bigint }
export interface PayAilesi {
  // İşin katıldığı en üst iş; katılmamışsa kendisi.
  ana(emir: number): number;
  kok(emir: number): number;
  // ust, emrin bölündüğü işlerdense kaç basamak üstünde olduğu.
  ustluk(emir: number, ust: number): number | null;
  // emir, hatalı parçanın kolu olarak oteki işten mi ayrıldı.
  ayrildigi(emir: number, oteki: number): boolean;
  kapali(emir: number): boolean;
  // Kapanma sırası; geç kapanan büyük. Açık işte 0.
  kapanis(emir: number): number;
}
export interface PayHareketi {
  // Hareketin işi; yazılmamışsa lotun işi.
  sahip: number | null;
  miktar: bigint;
  kaynak: PayYeri | null;
  hedef: PayYeri | null;
  onayliEksi: boolean;
  // Lot başka işe bağlanıyor: pay kimde olursa olsun yeni işe geçer.
  bagla?: true;
  // Hareket sahip adına yazıldı, parça bu işindir (lot reddinin kalkması).
  kendi?: number;
}

const enAz = (...a: bigint[]): bigint => a.reduce((x, y) => (y < x ? y : x));
const arti = (x: bigint): bigint => (x > 0n ? x : 0n);
const yerNo = (y: PayYeri): string => `${String(y.konumId)}/${String(y.partiId)}/${String(y.statuId)}/${y.kaliteDurumu}`;
const kullanilir = (y: PayYeri): boolean => y.kaliteDurumu === 'serbest' || y.kaliteDurumu === 'sartli';
const sayi = (x: number | null): number => x ?? -1;
const yerSirasi = (a: PayYeri, b: PayYeri): number => a.konumId - b.konumId || sayi(a.partiId) - sayi(b.partiId) || (a.kaliteDurumu < b.kaliteDurumu ? -1 : a.kaliteDurumu > b.kaliteDurumu ? 1 : 0);

class PayDefteri {
  readonly #satirlar = new Map<string, Pay>();
  readonly devirler: PayDevri[] = [];
  constructor(paylar: readonly Pay[]) { for (const p of paylar) this.#ekle(p, p.emirId, p.miktar); }
  #ekle(yer: PayYeri, emirId: number | null, fark: bigint): void {
    const no = `${yerNo(yer)}/${String(emirId)}`, eski = this.#satirlar.get(no);
    this.#satirlar.set(no, { konumId: yer.konumId, partiId: yer.partiId, statuId: yer.statuId, kaliteDurumu: yer.kaliteDurumu, emirId, miktar: (eski?.miktar ?? 0n) + fark });
  }
  payi(yer: PayYeri, emirId: number | null): bigint { return this.#satirlar.get(`${yerNo(yer)}/${String(emirId)}`)?.miktar ?? 0n; }
  hepsi(): Pay[] { return [...this.#satirlar.values()].filter((p) => p.miktar !== 0n); }
  satirda(yer: PayYeri): Pay[] { const no = yerNo(yer); return this.hepsi().filter((p) => yerNo(p) === no); }
  isin(emirId: number, statuId: number): Pay[] { return this.hepsi().filter((p) => p.emirId === emirId && p.statuId === statuId); }
  gecir(yer: PayYeri, eski: number | null, yeni: number | null, miktar: bigint, neden: PayNedeni, geriAlinanId: number | null = null): void {
    if (miktar <= 0n || eski === yeni) return;
    this.#ekle(yer, eski, -miktar);
    this.#ekle(yer, yeni, miktar);
    this.devirler.push({ yer: { konumId: yer.konumId, partiId: yer.partiId, statuId: yer.statuId, kaliteDurumu: yer.kaliteDurumu }, eski, yeni, miktar, neden, geriAlinanId });
  }
}

// Payın kimden alınacağı, sırasıyla. Onaylı eksi ilk üçünden sonra durur: kalan, işin kendi eksisidir.
type Sinif = 'birlesen' | 'ust' | 'aile-kapali' | 'sahipsiz' | 'kapali' | 'aile' | 'baska';
const SIRA: readonly Sinif[] = ['birlesen', 'ust', 'aile-kapali', 'sahipsiz', 'kapali', 'aile', 'baska'];
function sinifi(a: PayAilesi, alan: number, veren: number | null): Sinif {
  if (veren === null) return 'sahipsiz';
  if (a.ana(veren) === a.ana(alan) || a.ayrildigi(alan, veren)) return 'birlesen';
  if (a.ustluk(alan, veren) !== null) return 'ust';
  if (a.kok(veren) === a.kok(alan)) return a.kapali(veren) ? 'aile-kapali' : 'aile';
  return a.kapali(veren) ? 'kapali' : 'baska';
}

// Alan işin aynı hâlde başka yerde duran parçası. Hareketin az önce hedefe koyduğu sayılmaz.
function baskaYerdeki(d: PayDefteri, h: PayHareketi, kaynak: PayYeri, alan: number, hepsi = false): Pay[] {
  return d.isin(alan, kaynak.statuId).filter((p) => (hepsi || kullanilir(p)) && yerNo(p) !== yerNo(kaynak))
    .map((p) => ({ ...p, miktar: p.miktar - (h.hedef !== null && yerNo(h.hedef) === yerNo(p) ? h.miktar : 0n) })).filter((p) => p.miktar > 0n)
    .sort((x, y) => Number(x.partiId !== kaynak.partiId) - Number(y.partiId !== kaynak.partiId) || Number(x.kaliteDurumu !== kaynak.kaliteDurumu) - Number(y.kaliteDurumu !== kaynak.kaliteDurumu) || y.konumId - x.konumId);
}

function kendiPayiniAsan(d: PayDefteri, h: PayHareketi, a: PayAilesi, alan: number, kaynak: PayYeri, gelenler: Set<number | null>): void {
  let eksik = -d.payi(kaynak, alan);
  if (eksik <= 0n) return;
  const { hedef } = h, yerDegisir = hedef !== null && hedef.statuId === kaynak.statuId;
  // Karar bekleyen ya da reddedilmiş parça taşınınca, bölününce ve yerine konunca aile içinde kiminse onun kalır: hareket ayrıldığı işin adına yazılır,
  // parça kolundur. Başka ailenin açık işi taşırsa sahiplik değişmez, taşıyan işte eksi kalır ve karşılaştırmada görünür.
  const sahibiyle = h.bagla !== true && yerDegisir && !kullanilir(kaynak);
  const adaylar = d.satirda(kaynak).filter((p) => p.emirId !== alan && p.miktar > 0n).map((p) => ({ emirId: p.emirId, miktar: p.miktar, sinif: sinifi(a, alan, p.emirId) }))
    .filter((p) => !h.onayliEksi || SIRA.indexOf(p.sinif) <= 2)
    .sort((x, y) => SIRA.indexOf(x.sinif) - SIRA.indexOf(y.sinif) || (x.emirId === null || y.emirId === null ? 0 : (a.ustluk(alan, x.emirId) ?? 0) - (a.ustluk(alan, y.emirId) ?? 0) || y.emirId - x.emirId));
  for (const { emirId: veren, miktar, sinif } of adaylar) {
    if (eksik <= 0n) return;
    if (sinif === 'baska' && h.bagla !== true) continue;
    let alinan = enAz(eksik, miktar);
    // Açık üyenin parçası yalnız takasla alınır. Kalan binde bir yuvarlamadır: takas aranmaz.
    if (!sahibiyle && h.bagla !== true && eksik > 1n && (sinif === 'aile' || (sinif === 'ust' && !h.onayliEksi))) alinan = enAz(alinan, baskaYerdeki(d, h, kaynak, alan).reduce((t, p) => t + p.miktar, 0n));
    if (alinan <= 0n) continue;
    d.gecir(kaynak, veren, alan, alinan, h.bagla === true ? 'bagla' : 'alma');
    if (!sahibiyle && h.bagla !== true && (sinif === 'ust' || sinif === 'aile' || (!yerDegisir && (sinif === 'sahipsiz' || sinif === 'aile-kapali')))) {
      let kalan = alinan;
      for (const p of baskaYerdeki(d, h, kaynak, alan)) {
        const m = enAz(kalan, p.miktar);
        d.gecir(p, alan, veren, m, 'takas');
        kalan -= m;
      }
    }
    // Kolun payı ayrılırken başka satırdan (önce red duran) yazılmış olabilir; parça buradan alınınca o kadarı geri döner, kol iki kez almaz.
    if (!sahibiyle && h.kendi !== undefined && sinif === 'birlesen') {
      let kalan = alinan;
      for (const p of baskaYerdeki(d, h, kaynak, alan, true)) {
        const m = enAz(kalan, p.miktar);
        d.gecir(p, alan, veren, m, 'takas');
        kalan -= m;
      }
    }
    // Yalnız yer değiştiren taşıma sahibi değiştirmez.
    if (sahibiyle || (h.bagla !== true && yerDegisir && (sinif === 'sahipsiz' || sinif === 'kapali' || sinif === 'aile-kapali'))) {
      d.gecir(hedef!, alan, veren, alinan, 'tasima');
      gelenler.add(veren);
    }
    eksik -= alinan;
  }
}

// İş yazılmadan çıkan parça: önce kapanmış işin artanı, sonra satırdaki tek açık işinki. Birden çok açık iş varsa kimin olduğu bilinmez, eksik sahipsiz kalır.
function issizCikis(d: PayDefteri, h: PayHareketi, a: PayAilesi, kaynak: PayYeri, gelenler: Set<number | null>): void {
  let eksik = enAz(arti(-d.payi(kaynak, null)), h.miktar);
  const isler = d.satirda(kaynak).filter((p): p is Pay & { emirId: number } => p.emirId !== null && p.miktar > 0n);
  const tekAcik = isler.filter((p) => !a.kapali(p.emirId)).length === 1;
  isler.sort((x, y) => Number(!a.kapali(x.emirId)) - Number(!a.kapali(y.emirId)) || a.kapanis(y.emirId) - a.kapanis(x.emirId) || y.emirId - x.emirId);
  for (const p of isler) {
    if (eksik <= 0n || (!a.kapali(p.emirId) && !tekAcik)) return;
    const m = enAz(eksik, p.miktar);
    d.gecir(kaynak, p.emirId, null, m, 'alma');
    if (h.hedef !== null) { d.gecir(h.hedef, null, p.emirId, m, 'tasima'); gelenler.add(p.emirId); }
    eksik -= m;
  }
}

// Geri alınan parça alındığı işe döner, en son alınan önce; o zamanki takas da geri çevrilir.
function geriDondur(d: PayDefteri, h: PayHareketi, hedef: PayYeri, eskiler: readonly EskiPayDevri[], gelenler: Set<number | null>): void {
  const sirali = [...eskiler].sort((x, y) => y.id - x.id), takaslar = sirali.filter((e) => e.neden === 'takas').map((e) => ({ ...e }));
  let kalan = h.miktar;
  for (const e of sirali) {
    // İş yazılmadan yer değiştiren parça geri dönerken sahibi zaten satırından bulunmuştur.
    if (e.neden !== 'alma' || (e.yeni === null && h.kaynak !== null)) continue;
    const m = enAz(kalan, e.kalan, arti(d.payi(e.yer, e.yeni)));
    if (m <= 0n) continue;
    d.gecir(e.yer, e.yeni, e.eski, m, 'geri', e.id);
    if (yerNo(e.yer) === yerNo(hedef)) gelenler.add(e.eski);
    kalan -= m;
    let donen = m;
    for (const t of takaslar) {
      if (t.hareketId !== e.hareketId || t.yeni !== e.eski) continue;
      const g = enAz(donen, t.kalan, arti(d.payi(t.yer, t.yeni)));
      if (g <= 0n) continue;
      d.gecir(t.yer, t.yeni, t.eski, g, 'geri', t.id);
      t.kalan -= g;
      donen -= g;
    }
  }
}

// Ailenin bir üyesinin eksisi ile ötekinin artısı yan yanaysa ve eksiği olanın aynı hâlde başka yerde parçası varsa ikisi yer değiştirir. Bir takas
// sıradakini açabilir; her takas toplam eksiyi azalttığı için biter.
function gecTakas(d: PayDefteri, a: PayAilesi, statuler: ReadonlySet<number>): void {
  const siradaki = (): boolean => {
    const paylar = d.hepsi().filter((p): p is Pay & { emirId: number } => p.emirId !== null && statuler.has(p.statuId) && kullanilir(p)).sort((x, y) => yerSirasi(x, y) || y.emirId - x.emirId);
    for (const eksik of paylar) {
      if (eksik.miktar >= 0n) continue;
      const veren = paylar.find((p) => p.miktar > 0n && p.emirId !== eksik.emirId && yerNo(p) === yerNo(eksik) && a.kok(p.emirId) === a.kok(eksik.emirId));
      const baska = veren === undefined ? undefined : paylar.find((p) => p.miktar > 0n && p.emirId === eksik.emirId && p.statuId === eksik.statuId && yerNo(p) !== yerNo(eksik));
      if (veren === undefined || baska === undefined) continue;
      const m = enAz(-eksik.miktar, veren.miktar, baska.miktar);
      d.gecir(eksik, veren.emirId, eksik.emirId, m, 'gec-takas');
      d.gecir(baska, eksik.emirId, veren.emirId, m, 'gec-takas');
      return true;
    }
    return false;
  };
  while (siradaki());
}

// Satıra gelen parça oradaki eksiyi kapatır: üstün, birleşen işin, ailenin kapanmış üyesinin ya da kimsenin olmayan parça.
function eksiKapat(d: PayDefteri, a: PayAilesi, yer: PayYeri, gelen: number | null, neden: 'eksi' | 'kapanis'): void {
  const eksiler = d.satirda(yer).filter((p): p is Pay & { emirId: number } => p.emirId !== null && p.emirId !== gelen && p.miktar < 0n
    && (gelen === null || a.ustluk(p.emirId, gelen) !== null || a.ana(p.emirId) === a.ana(gelen) || (a.kapali(gelen) && a.kok(p.emirId) === a.kok(gelen)))).sort((x, y) => x.emirId - y.emirId);
  for (const e of eksiler) d.gecir(yer, gelen, e.emirId, enAz(arti(d.payi(yer, gelen)), -e.miktar), neden);
}

// paylar: malzemenin hareketin iki hâlindeki bütün payları, hareketin kendisi işlenmiş olarak. eskiler: geri alınan hareketin (ya da sayımı azaltılan
// işin o satıra son aldıklarının) devirleri.
export function payDevirleri(h: PayHareketi, paylar: readonly Pay[], a: PayAilesi, eskiler: readonly EskiPayDevri[] = []): PayDevri[] {
  const d = new PayDefteri(paylar), gelenler = new Set<number | null>();
  const { kaynak, hedef } = h, sahip = h.kendi ?? h.sahip;
  if (h.kendi !== undefined && h.kendi !== h.sahip) {
    if (kaynak !== null) d.gecir(kaynak, h.kendi, h.sahip, h.miktar, 'kendi');
    if (hedef !== null) d.gecir(hedef, h.sahip, h.kendi, h.miktar, 'kendi');
  }
  gelenler.add(sahip);
  if (kaynak !== null) {
    if (sahip !== null) kendiPayiniAsan(d, h, a, sahip, kaynak, gelenler);
    else issizCikis(d, h, a, kaynak, gelenler);
  }
  if (hedef !== null) geriDondur(d, h, hedef, eskiler, gelenler);
  // Tersi olursa fazlayı üst iş gönderip sonra düzeltince parça kolun olarak kalır.
  gecTakas(d, a, new Set([kaynak, hedef].flatMap((y) => (y === null ? [] : [y.statuId]))));
  if (hedef !== null) for (const g of gelenler) eksiKapat(d, a, hedef, g, 'eksi');
  return d.devirler;
}

// Kapanan işin artanı, aynı satırdaki aile eksisini kapatır. Bitiş geri alınınca kalan kadarı döner.
export function kapanisDevirleri(emirId: number, paylar: readonly Pay[], a: PayAilesi): PayDevri[] {
  const d = new PayDefteri(paylar);
  for (const p of d.hepsi().filter((x) => x.emirId === emirId && x.miktar > 0n).sort(yerSirasi)) eksiKapat(d, a, p, emirId, 'kapanis');
  return d.devirler;
}
export function kapanisGeriDevirleri(paylar: readonly Pay[], eskiler: readonly EskiPayDevri[]): PayDevri[] {
  const d = new PayDefteri(paylar);
  // Eksisi kapanan işin payı burada sıfırdır ya da arada gelen parçasıdır: dönen, kapanan eksiyi yeniden açar.
  for (const e of [...eskiler].sort((x, y) => y.id - x.id)) d.gecir(e.yer, e.yeni, e.eski, e.kalan, 'geri', e.id);
  return d.devirler;
}

// Payı işten işe geçiren komut: duran kadarı geçer. Hatalı ayırmada önce reddedilen ya da karar bekleyen, sonra hedefin ilk istasyonundaki parça.
export function isinPayiniDevret(paylar: readonly Pay[], g: { kaynak: number; hedef: number | null; miktar: bigint; neden: PayNedeni; kapaliKaliteOnce: boolean; onceKonum: number | null }): PayDevri[] {
  const d = new PayDefteri(paylar);
  let kalan = g.miktar;
  const sira = (p: Pay): number => Number(kullanilir(p) === g.kapaliKaliteOnce) * 2 + Number(p.konumId !== g.onceKonum);
  for (const p of d.hepsi().filter((x) => x.emirId === g.kaynak && x.miktar > 0n).sort((x, y) => sira(x) - sira(y) || y.konumId - x.konumId || sayi(y.partiId) - sayi(x.partiId))) {
    const m = enAz(kalan, p.miktar);
    d.gecir(p, g.kaynak, g.hedef, m, g.neden);
    kalan -= m;
  }
  return d.devirler;
}
// Onayla başka işe verilen artan: önce kapanan işin, sonra ona katılanların, ailesinin kapanmış üyelerinin payı, en son sahipsiz parça. Bulunamayan kadarı
// yazılmaz, eksi pay uydurulmaz.
export function artanDevirleri(paylar: readonly Pay[], a: PayAilesi, g: { yer: PayYeri; eski: number; yeni: number; miktar: bigint }): PayDevri[] {
  const d = new PayDefteri(paylar);
  let kalan = g.miktar;
  const sira = (e: number | null): number => (e === g.eski ? 0 : e === null ? 3 : a.ana(e) === a.ana(g.eski) ? 1 : a.kapali(e) && a.kok(e) === a.kok(g.eski) ? 2 : 4);
  for (const p of d.satirda(g.yer).filter((x) => x.miktar > 0n && x.emirId !== g.yeni && sira(x.emirId) < 4).sort((x, y) => sira(x.emirId) - sira(y.emirId) || sayi(x.emirId) - sayi(y.emirId))) {
    const m = enAz(kalan, p.miktar);
    d.gecir(g.yer, p.emirId, g.yeni, m, 'artan');
    kalan -= m;
  }
  return d.devirler;
}
// Elle ayırma: önce sahipsiz parça (yerler bakiyenin sırasıyla), sonra kapanmış işin artanı. Açık işin parçasına dokunmaz.
export function ayirmaDevirleri(paylar: readonly Pay[], a: PayAilesi, yerler: readonly PayYeri[], hedef: number, miktar: bigint): PayDevri[] {
  const d = new PayDefteri(paylar);
  let kalan = miktar;
  const al = (yer: PayYeri, eski: number | null): void => { const m = enAz(kalan, arti(d.payi(yer, eski))); d.gecir(yer, eski, hedef, m, 'ayir'); kalan -= arti(m); };
  for (const y of yerler) if (kullanilir(y)) al(y, null);
  for (const p of d.hepsi().filter((x): x is Pay & { emirId: number } => x.emirId !== null && x.emirId !== hedef && x.miktar > 0n && kullanilir(x) && a.kapali(x.emirId)).sort((x, y) => x.emirId - y.emirId || yerSirasi(x, y))) al(p, p.emirId);
  return d.devirler;
}
