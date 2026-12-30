// Plan kuralları (saf). Zaman ekseni dakikadır (0 = şimdi); takvim verilmezse sürekli çalışma (UYUM-BORCU: vardiya gelince takvim).

import { PLAN_ONAY_KOMUTLARI } from '#paylasilan/sozlesme/plan.ts';
import type { PlanOnayKomutu, SenaryoDurumu, SenaryoYapabilir } from '#paylasilan/sozlesme/plan.ts';
import { emrinBitisi } from './fason-donusu-kurallar.ts';

// 280 a: planı, karşılaştırmayı, canlı yerleşimi ve senaryoları planı gören ya da yazan okur (uçlar ve Ortak Dosyalar plan listesi).
export const PLAN_OKUMA_ISLEMLERI = ['plan.oku', 'plan.yaz'] as const;

export interface Kaynak { tur: 'makine' | 'kisi'; id: number }
export const kaynakAnahtari = (k: Kaynak): string => `${k.tur}:${k.id}`;
export const ayniKaynak = (a: Kaynak, b: Kaynak): boolean => a.tur === b.tur && a.id === b.id;

export interface Aralik { baslangic: number; bitis: number }
export const cakisirMi = (a: Aralik, b: Aralik): boolean => a.baslangic < b.bitis && b.baslangic < a.bitis;
// İki yerin üst üste bindiğini söyleyip işlemi reddeden denetimler. Saklanan yer milisaniyedir, çalışan işin bitişi okuma anından hesaplanır ve
// hesap artığı taşır: onun bittiği anda başlayan iş bitişiktir. Pay yalnız bitişten düşer; sıfır süreli iş başkasının içindeyse yine biner.
const BITISIK_DK = 1 / 60_000;
export const ustUsteBinerMi = (a: Aralik, b: Aralik): boolean => a.baslangic < b.bitis - BITISIK_DK && b.baslangic < a.bitis - BITISIK_DK;
// B-2483-5: vardiyası tanımlanmamış kaynak: takvimi yok ya da iş merkezinin matrisinde aktif vardiya yok. Tanımlı ama ufukta 0 dakikalı
// kaynak (izin, ayrılma, vardiyası o günlerde yok) tanımsız değildir, kapasitesi 0'dır. Alanı taşımayan eski cevapta bütün günleri 0 olan
// tanımsız sayılır.
export const vardiyasiTanimsiz = (t: { vardiyaTanimli?: boolean | undefined; gunler: readonly { dakika: number }[] } | null): boolean =>
  t === null || !(t.vardiyaTanimli ?? t.gunler.some((g) => g.dakika > 0));

// 879 a: aynı kaynakta kilitli iki iş üst üste binemez; motor kilidi yerinden oynatmadığı için ikisini aynı anda çalıştırırdı.
// Bölünmüş işin her parçası ayrı aralıktır. Dönen: çakıştığı ilk kilitli işin kimliği, yoksa null.
export interface KaynakAraligi extends Aralik { kaynak: Kaynak }
export function kilitCakisani(yeni: readonly KaynakAraligi[], kilitliler: readonly { isEmriId: number; araliklar: readonly KaynakAraligi[] }[]): number | null {
  for (const k of kilitliler) if (k.araliklar.some((x) => yeni.some((y) => ayniKaynak(x.kaynak, y.kaynak) && ustUsteBinerMi(x, y)))) return k.isEmriId;
  return null;
}

// 248 a: başlamasına 4 saatten az kalan planlı işin önüne iş konamaz. Korunan iş canlıdaki yerindedir (başlangıcı geçmiş ama başlamamış iş
// de korunur); yazımdan sonra planda ve aynı kaynakta kalır, önüne canlıda önünde olmayan iş girmez. Saat ölçüt değildir: eskimiş canlıda
// başlangıcı geçmiş işler yeniden dizilince zorunlu olarak kayar; korunan iş boş bir yere ileri ya da geri alınabilir.
// 990 a: arızalı ya da pasif kaynaktaki işin koruması kendiliğinden kalkar (çalışmayan makinede bekleyen iş başka yere alınabilmeli).
// Dönen: ihlal eden korunan işin kimliği ve nedeni (kimliğe göre sıralı).
export const DORT_SAAT_DK = 240;
export interface PlanYeri { isEmriId: number; kaynak: Kaynak; baslangic: number }
export type DortSaatNedeni = 'kaldirildi' | 'kaynak' | 'onune-is';
const hepsiCalisir = (): boolean => true;
export const korunanIsler = (
  canli: readonly PlanYeri[], planliMi: (isEmriId: number) => boolean, calisirMi: (k: Kaynak) => boolean = hepsiCalisir, ufukDk: number = DORT_SAAT_DK,
): PlanYeri[] => canli.filter((p) => p.baslangic < ufukDk && planliMi(p.isEmriId) && calisirMi(p.kaynak));
export function dortSaatIhlalleri(
  canli: readonly PlanYeri[], sonra: readonly PlanYeri[], planliMi: (isEmriId: number) => boolean, calisirMi: (k: Kaynak) => boolean = hepsiCalisir,
  ufukDk: number = DORT_SAAT_DK,
): { isEmriId: number; neden: DortSaatNedeni }[] {
  const yeni = new Map(sonra.map((y) => [y.isEmriId, y]));
  // Başlamış iş önde sayılmaz: makinede zaten çalışıyordur, önüne konan iş değildir.
  const onundekiler = (l: readonly PlanYeri[], p: PlanYeri) =>
    l.filter((y) => y.isEmriId !== p.isEmriId && planliMi(y.isEmriId) && ayniKaynak(y.kaynak, p.kaynak) && y.baslangic < p.baslangic).map((y) => y.isEmriId);
  const ihlaller: { isEmriId: number; neden: DortSaatNedeni }[] = [];
  for (const p of korunanIsler(canli, planliMi, calisirMi, ufukDk)) {
    const q = yeni.get(p.isEmriId);
    const neden: DortSaatNedeni | null = !q ? 'kaldirildi' : !ayniKaynak(q.kaynak, p.kaynak) ? 'kaynak'
      : onundekiler(sonra, q).some((x) => !onundekiler(canli, p).includes(x)) ? 'onune-is' : null;
    if (neden) ihlaller.push({ isEmriId: p.isEmriId, neden });
  }
  return ihlaller.sort((x, y) => x.isEmriId - y.isEmriId);
}

// 990 a: canlıya alan kişi zorunlu durumda kuralı gerekçeyle aşar; boşluktan ibaret gerekçe gerekçe sayılmaz. Gerekçe ve kişi onay kaydına yazılır.
export const DORT_SAAT_GEREKCE_EN_COK = 500;
export const dortSaatGerekcesi = (g: string | null | undefined): string | null => {
  const t = g?.trim() ?? '';
  return t.length > 0 ? t.slice(0, DORT_SAAT_GEREKCE_EN_COK) : null;
};

// 3669: çalışmanın kapalı kısıtları. Motorun kapaliKisitlar (motor/girdi.js) kuralıyla aynıdır: kisitSurum 2'den eski kayıtta
// 'personel' kapalı sayılır. Kayıt yoksa ya da bozuksa boş küme (kısıtların hepsi açık: sunucunun bugünkü davranışı).
export const KISIT_SURUMU = 2;
export function kapaliKisitlar(calisma: unknown): ReadonlySet<string> {
  const c = calisma !== null && typeof calisma === 'object' ? (calisma as { kapali?: unknown; kisitSurum?: unknown }) : null;
  if (c === null || !Array.isArray(c.kapali)) return new Set();
  const k = c.kapali.filter((x): x is string => typeof x === 'string');
  return new Set((Number(c.kisitSurum) || 0) >= KISIT_SURUMU || k.includes('personel') ? k : [...k, 'personel']);
}

// 4931: çalışmada ışıksız çalışır diye işaretlenmiş tezgâhlar (kaynak anahtarıyla); motorun D.tezgahlar[].isiksiz alanıdır.
export function isiksizTezgahlar(calisma: unknown): ReadonlySet<string> {
  const l = (calisma as { D?: { tezgahlar?: unknown } | null } | null | undefined)?.D?.tezgahlar;
  return new Set((Array.isArray(l) ? (l as ({ id?: unknown; isiksiz?: unknown } | null)[]) : []).flatMap((t) => (t?.isiksiz ? [`makine:${String(t.id)}`] : [])));
}

// Rotanın iç adımları; fason adım iş olmaz, termini sonraki iç adımın beklemesine eklenir (termini girilmemiş fason motor ayarının fason
// süresi kadar, 3355 a). 4194 a: kaynağında muayenede dönüşten sonra muayene süresi de beklenir (kapasite aranmaz; gerçek emirde
// Üretim Emirleri'nin fasonBeklemesi aynı kuralı uygular). Süre boşsa yalnız termin sayılır.
// 4298: rotadaki dış kontrol adımı (GKK ya da kaynağında muayene) da iş olmaz: günü (boşsa fason süresi) ardılın beklemesine eklenir.
// 4362: motor onu rotada fason gibi bilir (motor/girdi.js FASON_DIS_KONTROL): günü motora giden muayene payına girmez, iki kez sayılmaz.
// 4366 a: adımdan sonraki bekleme (beklemeDk) sonraki iç adımın beklemesine eklenir; motor onu kendisi kurduğundan beklemeGun ayrıca
// verilir (motora giden pay fasonBekleGun - beklemeGun).
export function icAdimlar<A extends {
  sira: number; fason: { terminGun: number | null; donusKontrolu?: string | null; kontrolBeklemeGun?: number | null } | null; kontrolTuru?: string; muayeneSuresiSaat?: string | number | null;
  kontrolDisi?: { terminGun: number | null } | null; beklemeDk?: string | number | null;
}>(
  adimlar: readonly A[], fasonGun: number,
): { a: A; fasonBekleGun: number; muayeneBekleGun: number; beklemeGun: number }[] {
  let gun = 0, muayene = 0, bekle = 0;
  const sonra = (a: A) => { const dk = a.beklemeDk == null ? 0 : Number(a.beklemeDk); return Number.isFinite(dk) && dk > 0 ? dk / (24 * 60) : 0; };
  return [...adimlar].sort((x, y) => x.sira - y.sira).flatMap((a) => {
    if (a.kontrolDisi != null) {
      gun += (a.kontrolDisi.terminGun ?? fasonGun) + sonra(a);
      bekle += sonra(a);
      return [];
    }
    if (a.fason !== null) {
      const saat = a.kontrolTuru === 'kaynakta' && a.muayeneSuresiSaat != null ? Number(a.muayeneSuresiSaat) : 0;
      const m = Number.isFinite(saat) && saat > 0 ? saat / 24 : 0;
      // 4477: dönüşü GKK'ya giren fasonun ardılı kontrol beklemesini de bekler (Yalnız adet ve hasarda yok).
      const kontrol = a.fason.donusKontrolu === 'adet_hasar' ? 0 : a.fason.kontrolBeklemeGun ?? 0;
      gun += (a.fason.terminGun ?? fasonGun) + kontrol + m + sonra(a);
      muayene += m;
      bekle += sonra(a);
      return [];
    }
    const r = { a, fasonBekleGun: gun, muayeneBekleGun: muayene, beklemeGun: bekle };
    gun = sonra(a); muayene = 0; bekle = sonra(a);
    return [r];
  });
}

// İşin süresi: ayar + adet x birim süre (dakika; çevrimde parça varsa adet çevrimin katına yuvarlanır). Süresi bilinmeyen iş motorca yerleşmez.
export function isSuresi(ayarDk: number | null, birimDk: number | null, adet: number, cevrimdeParca: number | null = 1): number | null {
  if (birimDk === null) return null;
  return (ayarDk ?? 0) + sureAdedi(adet, cevrimdeParca) * birimDk;
}
// 4366 a: tezgâh bir çevrimde k parça işler (iş emri çevrimde parça, 3814 a); plan süreyi çevrim başına sayar: adet k'nın katına yukarı
// yuvarlanır (30 adet, 100'lük çevrim: 100 parçalık süre). Birim süre parça başıdır, değişmez. Motor aynı kuralı uygular (motor/engine.js
// sureAdedi). İş emri hedef süresi, OEE ve maliyet doğrusal kalır.
export function sureAdedi(adet: number, cevrimdeParca: number | null | undefined): number {
  const k = cevrimdeParca == null ? 1 : Math.floor(cevrimdeParca);
  return k > 1 && adet > 0 ? Math.ceil(adet / k - 1e-9) * k : adet;
}
// 4367: AQL lot kuralı olan kalite adımında süre numune başıdır (Kalite Merkezi'nin numunesi n, adım adedi N). 4376 a: lot olan adet
// (adımın tamamı ya da bölünmüş adımın bir payı; terminal her payı ayrı lot sayar) numunesini tablodan alır (basamaklar, Kalite Merkezi
// numuneBasamaklari); lotun bir partisi (akışlı devir partisi) oranla (n / N, yukarı yuvarlanır). Basamağı olmayan girdi oranla sayılır.
// Numunesiz adımda adet olduğu gibi kalır. Motor aynı kuralı uygular (motor/engine.js numuneAdedi, D.opNumune). İş emri hedef süresi
// ve maliyet doğrusal kalır.
export type NumuneBasamagi = readonly [number, number | null];
export interface PlanNumunesi { n: number; N: number; basamaklar?: readonly NumuneBasamagi[] | undefined }
export function planNumunesi(n: number, N: number, basamaklar?: readonly NumuneBasamagi[]): PlanNumunesi | undefined {
  return N > 0 && Number.isFinite(n) ? { n: Math.min(N, Math.max(0, n)), N, ...(basamaklar === undefined ? {} : { basamaklar }) } : undefined;
}
export function numuneliAdet(adet: number, nu: PlanNumunesi | undefined, parti = false): number {
  if (nu === undefined || !(adet > 0)) return adet;
  if (!parti && adet === nu.N) return Math.min(nu.n, adet);
  if (!parti && nu.basamaklar !== undefined && nu.basamaklar.length > 0) {
    let v: number | null = adet;
    for (const [enAz, n] of nu.basamaklar) if (enAz <= adet) v = n;
    return v === null ? adet : Math.min(v, adet);
  }
  return Math.ceil((adet * nu.n) / nu.N - 1e-9);
}
// Adımın bir parçasının (bölünmüş parça: lot; akışlı devir partisi: parti) süresi: ayar + numuneli ve çevrime yuvarlanmış adet x birim.
// Birim süresi bilinmeyen adımda null.
export interface SureliAdim { ayarSuresiDk: string | null; birimSureDk: string | null; cevrimdeParca?: number | undefined; numune?: PlanNumunesi | undefined }
export function parcaSuresi(is: SureliAdim, adet: number, ayarDahil = true, parti = false): number | null {
  const ayar = !ayarDahil || is.ayarSuresiDk === null ? null : Number(is.ayarSuresiDk);
  return isSuresi(ayar, is.birimSureDk === null ? null : Number(is.birimSureDk), numuneliAdet(adet, is.numune, parti), is.cevrimdeParca);
}

// Kaynaktaki süre: verim yalnız işlemeye uygulanır, ayar verimden bağımsızdır (prototip: ayar + işleme / verim).
// 3649: çalışan adımda hazırlık kalandır: hiç parça sayılmadıysa ya da adım durdurulup dönüldüyse ve dönüşten sonra sayım yoksa.
// Dönüşten sonra ilk parça sayılınca biter (ilk çalıştırmadaki kuralın aynısı).
export function kurulumBekliyor(i: { islenenAdet?: number; sonSayimAni?: string | null; sonKurulumAni?: string | null }): boolean {
  if ((i.islenenAdet ?? 0) === 0) return true;
  if (!i.sonKurulumAni || !i.sonSayimAni) return false;
  return Date.parse(i.sonSayimAni) < Date.parse(i.sonKurulumAni);
}
// Kalanın sayıldığı an: son sayım (yoksa adımın başı) ile son kurulum anından geç olanı; hiç parça sayılmamış adımda da dönüşten sayılır.
export function kalanBaslangici(i: { adimBaslama?: string | null; sonSayimAni?: string | null; sonKurulumAni?: string | null }): string | null {
  const sayim = i.sonSayimAni ?? i.adimBaslama ?? null;
  if (!i.sonKurulumAni || sayim === null) return sayim;
  return Date.parse(i.sonKurulumAni) > Date.parse(sayim) ? i.sonKurulumAni : sayim;
}
export const verimliSure = (sureDk: number, ayarDk: number | null | undefined, verim: number): number => (ayarDk ?? 0) + (sureDk - (ayarDk ?? 0)) / verim;

const GUN_DK = 24 * 60;

export interface MotorIsi {
  id: number;
  uretimEmriId: number;
  sira: number;
  teslimDk: number | null;
  // Emir düzeyinde: öncelik 1 acil - 4 düşük (bilinmiyorsa en sona), başlangıç tarihi (dakika), elle sıra (KY-03; küçük önce).
  oncelik?: number | null;
  // Emrin açıldığı an, şimdiye göre dakika (FIFO: en eski önce).
  acilmaDk?: number | null;
  emirBaslangicDk?: number | null;
  elleSira?: number | null;
  kaynak: Kaynak | null;
  adaylar: readonly Kaynak[];
  sureDk: number | null;
  // sureDk'nın ayar kısmı; verim ona uygulanmaz. Yoksa bütün süre işlemedir.
  ayarDk?: number | null;
  bagimlilik: 'bekleyen' | 'akisli' | 'bagimsiz';
  // Akışlı iş: öncülün devir adedini üretme süresi (öncülün ayarı + devir adedi x öncülün birim süresi, verimsiz çalışma dakikası). Ardıl
  // en erken öncülün bu kadar çalışmasından sonra başlar.
  devirDk: number | null;
  // devirDk'nın öncülün ayarından gelen kısmı; öncülün verimi ona uygulanmaz.
  devirAyarDk?: number | null;
  // Akışlı iş: son devir partisini işleme süresi (devir adedi x kendi birim süresi, verimsiz). Ardıl öncülün bitişinden bu kadar
  // çalışma dakikası önce bitemez: öncülün son parçası ancak öncül bitince gelir.
  devirSonDk?: number | null;
  // Başka emirdeki öncüller (parti kolu): kolun ilk adımı üstün önceki adımını, üstün birleşme adımı kolun son adımını bekler.
  // Bağımlılık türü işin kendi bağımlılığıdır (bekleyen, akışlı, bağımsız).
  bagli?: readonly number[];
  // Hemen önündeki fason adımların termin toplamı (takvim dakikası). Fason atölye kapasitesi tüketmez: işi kendi kaynağına yazılmaz,
  // yalnız sonraki adım öncülün bitişinden bu kadar sonra başlar (prototip motoruyla aynı, kullanıcı kararı 14.10.2026). Bağımsız adım beklemez.
  fasonBekleDk?: number;
  // Elle bölme (kart #1572): iş parça parça, her parça kendi süresiyle (ayar dahil) ayrı yer bulur; kaynağı verilen parça orada kalır.
  // Sonraki adım bütün parçaları bekler.
  parcalar?: readonly { no: number; sureDk: number | null; kaynak: Kaynak | null }[];
  // 1248 a: emir içi öncüller (çok dallı rota, iş emrinin öncül listesi). Verilirse "emirdeki bir önceki sıra" yerine bunlar beklenir ve
  // bagimlilik kullanılmaz; boş liste işin hiçbir emir içi adımı beklemediğidir (dalın ilk adımı). Öncül her zaman küçük sıralıdır.
  onculler?: readonly MotorOnculu[];
}
// Akışlı öncülün devri o öncülün süresiyledir (devirDk, devirAyarDk: MotorIsi'deki gibi); son devir partisi işin kendi devirSonDk'sıdır.
export interface MotorOnculu { id: number; tur: 'bekleyen' | 'akisli'; devirDk?: number | null; devirAyarDk?: number | null }
// Bölünmüş sabit iş parça başına bir sabittir (aynı iş emri kimliğiyle).
export interface Sabit extends Aralik { isEmriId: number; uretimEmriId: number; sira: number; kaynak: Kaynak }
export interface YerlesimParcasi extends Aralik { no: number; kaynak: Kaynak }
// Bölünmüş işte yer zarftır (ilk parçanın kaynağı, ilk başlangıç, son bitiş).
export interface Yerlesim extends Aralik { isEmriId: number; kaynak: Kaynak; parcalar?: YerlesimParcasi[] }

// Öncülün işe koyduğu en erken başlangıç (PL-02): bekleyen öncül bitince, akışlı devir kadar sonra, bağımsız hemen. Devir öncülün
// takviminde ve veriminde sayılır (vardiya dışı beklenir); öncülün bitişini geçmez.
export function enErkenBaslangic(is: Pick<MotorIsi, 'bagimlilik' | 'devirDk' | 'devirAyarDk'>, oncul: Aralik | null, simdi: number,
  onculTakvimi: Takvim = null, onculVerimi = 1,
): number {
  if (!oncul || is.bagimlilik === 'bagimsiz') return simdi;
  if (is.bagimlilik === 'akisli') {
    const bas = calismaBasi(onculTakvimi, oncul.baslangic);
    const devir = bas === null ? null : calismaBitisi(onculTakvimi, bas, verimliSure(is.devirDk ?? 0, is.devirAyarDk, onculVerimi));
    return Math.max(simdi, Math.min(devir ?? oncul.bitis, oncul.bitis));
  }
  return Math.max(simdi, oncul.bitis);
}

// Akışlı işin en erken bitişi: öncül bitince son devir partisi kendi takviminde ve veriminde işlenir. Bekleyen ve bağımsız işte sınır
// yok (bekleyen zaten öncül bitince başlar). Ufka sığmazsa null.
export function enErkenBitis(is: Pick<MotorIsi, 'bagimlilik' | 'devirSonDk'>, oncul: Aralik | null, takvim: Takvim = null, verim = 1): number | null {
  if (!oncul || is.bagimlilik !== 'akisli') return Number.NEGATIVE_INFINITY;
  const bas = calismaBasi(takvim, oncul.bitis);
  return bas === null ? null : calismaBitisi(takvim, bas, (is.devirSonDk ?? 0) / verim);
}

// Akışlı iş ilk devir partisi gelince başlar ve öncülünden önce bitemez (prototip): süresi bitiş sınırına yetmiyorsa iş parça bekleyerek
// sınıra kadar uzar ve kaynağı baştan sona tutar. Uzamış hâli boşluğa sığmazsa arama sığdığı ilk başlangıçtan sürer.
export function uzayanBosluk(dolu: readonly Aralik[], takvim: Takvim, enErken: number, sure: number, bitisSiniri: number, siraliMi = false): Aralik | null {
  let bas = enErken;
  for (;;) {
    const a = takvimliBosluk(dolu, takvim, bas, sure, siraliMi);
    if (!a || a.bitis >= bitisSiniri) return a;
    const uzun = takvimliBosluk(dolu, takvim, a.baslangic, kesisimDk(takvim, a.baslangic, bitisSiniri), siraliMi);
    if (!uzun || uzun.baslangic === a.baslangic) return uzun;
    bas = uzun.baslangic;
  }
}

// Öncül bağlarındaki en uzun yolun ağırlığı (4821: canlıya yazımın üst sınırı). Döngü kuran bağ (kuyruk sırası rotaya ters) sayılmaz.
export function enUzunZincir(onculler: ReadonlyMap<number, readonly number[]>, agirlik: (oncul: number, is: number) => number): number {
  const uzunluk = new Map<number, number>();
  const acik = new Set<number>();
  const bul = (is: number): number => {
    const bilinen = uzunluk.get(is);
    if (bilinen !== undefined) return bilinen;
    acik.add(is);
    let en = 0;
    for (const o of onculler.get(is) ?? []) if (!acik.has(o)) en = Math.max(en, bul(o) + agirlik(o, is));
    acik.delete(is);
    uzunluk.set(is, en);
    return en;
  };
  return Math.max(0, ...[...onculler.keys()].map(bul));
}

// 3601: sabit işin önizlemedeki saati (ms'e yuvarlı ISO) sunucu ekseninde dakikaya çevrilince kayan noktayla bir önceki işin hesaplanmış
// bitişinden ~1e-14 dk önce kalabilir; kesin eşitlik bunu "üst üste" sayıp işi ileri iterdi ve yazım yanlış nedenle dururdu. Bu pay bir
// milisaniyenin altındadır (1 ms = 1,7e-5 dk): gerçek örtüşme ve vardiya dışı yine reddedilir.
export const SABIT_PAYI_DK = 1e-4;

export type SabitYeri = { tur: 'yer'; yer: Aralik } | { tur: 'vardiya-disi' } | { tur: 'ust-uste' };

// B-2500-1 (308 b'yi gevşetmez): çalışmada sabitlenen iş, önizlemedeki saatte (bas) başlayabiliyorsa o saatte yerleşir; başlayamıyorsa
// neden döner: bas kaynağın çalışma aralığında değil (mola, vardiya sonu, kapalı gün) ya da dolu aralıkla gerçekten örtüşüyor.
export function sabitYeri(dolu: readonly Aralik[], takvim: Takvim, bas: number, sure: number): SabitYeri {
  const acik = calismaBasi(takvim, bas);
  if (acik === null || acik - bas > SABIT_PAYI_DK) return { tur: 'vardiya-disi' };
  // Dolu aralıklar payla daraltılır: bitişik iş (itilen adım öncülünün bittiği anda başlar) kayan nokta farkıyla örtüşmüş sayılmaz.
  const daralmis = dolu.flatMap((d) => (d.bitis - d.baslangic > 2 * SABIT_PAYI_DK ? [{ baslangic: d.baslangic + SABIT_PAYI_DK, bitis: d.bitis - SABIT_PAYI_DK }] : [d]));
  const yer = uzayanBosluk(daralmis, takvim, bas, sure, Number.NEGATIVE_INFINITY);
  if (yer === null || Math.abs(yer.baslangic - bas) > SABIT_PAYI_DK) return { tur: 'ust-uste' };
  return { tur: 'yer', yer };
}

// Kaynakta en erken boşluk: dolu aralıklara değmeyen, en erken başlangıçtan sonraki ilk yer (PL-01: kaynak aynı anda tek iş).
export function bosluk(dolu: readonly Aralik[], enErken: number, sure: number): number {
  let t = enErken;
  for (const a of [...dolu].sort((x, y) => x.baslangic - y.baslangic)) {
    if (a.bitis <= t) continue;
    if (a.baslangic >= t + sure) break;
    t = Math.max(t, a.bitis);
  }
  return t;
}

// Takvim (PL-04): kaynağın çalışma aralıkları, sıralı ve örtüşmez; null sürekli çalışmadır. Tatil ve kapalı gün aralık vermez.
export type Takvim = readonly Aralik[] | null;

// Dakikalar şimdiye göre kesirlidir (milisaniye); toplama ve çıkarma aralığın sonunu 1e-13 dakika kadar kaçırır. Pay (0,06 milisaniye) o
// kadarcık farkın işi sonraki çalışma aralığına atmasını ya da kapanış anında başlatmasını önler (5319).
const KAYAN_PAY_DK = 1e-6;

// t anından sonraki ilk çalışma anı; ufukta çalışma yoksa null.
export function calismaBasi(takvim: Takvim, t: number): number | null {
  if (takvim === null) return t;
  for (const a of takvim) if (a.bitis > t + KAYAN_PAY_DK) return Math.max(a.baslangic, t);
  return null;
}

// 4931: yer kaynağın çalışma saatine sığmıyor mu: başı ya da sonu kapalı saatte ya da aralığındaki açık dakika gereğinden az (gerekDk null:
// süre bilinmez, yalnız uçlara bakılır). Geçmişte kalan (0'dan önceki) dakika sayılmaz. payDk yuvarlama payıdır.
export function kapaliSaatte(takvim: Takvim, yer: Aralik, gerekDk: number | null, payDk: number): boolean {
  if (takvim === null || yer.bitis <= payDk) return false;
  const kapaliAn = (t: number): boolean => { const a = calismaBasi(takvim, t); return a === null || a - t > payDk; };
  // Aralığın son dakikasında başlayan iş saklanırken kapanışa yuvarlanır; başı kapalı sayılmaz, açık dakikası yetiyorsa yeri doğrudur.
  if (yer.baslangic >= 0 && kapaliAn(yer.baslangic) && (gerekDk === null || kapaliAn(yer.baslangic - payDk))) return true;
  if (yer.bitis - yer.baslangic > 2 * payDk && kapaliAn(yer.bitis - 2 * payDk)) return true;
  if (gerekDk === null) return false;
  const bas = Math.max(0, yer.baslangic);
  return kesisimDk(takvim, bas, yer.bitis) + payDk < gerekDk - (bas - yer.baslangic);
}

// Çalışma anından başlayıp sure kadar çalışma dakikası tüketen işin duvar saatindeki bitişi (vardiya arası beklenir); sığmazsa null.
export function calismaBitisi(takvim: Takvim, bas: number, sure: number): number | null {
  if (takvim === null) return bas + sure;
  let kalan = sure;
  for (const a of takvim) {
    if (a.bitis <= bas) continue;
    const b = Math.max(a.baslangic, bas);
    if (kalan <= a.bitis - b + KAYAN_PAY_DK) return Math.min(b + kalan, a.bitis);
    kalan -= a.bitis - b;
  }
  return null;
}

// Aralıkların [a, z) içinde kalan dakikası; takvim null ise sürekli çalışmadır.
export const kesisimDk = (takvim: Takvim, a: number, z: number): number =>
  takvim === null ? z - a : takvim.reduce((t, x) => t + Math.max(0, Math.min(x.bitis, z) - Math.max(x.baslangic, a)), 0);

// 4672 (karar 21.12 madde 2 a): onaylı plan yalnız canlıya almada değişir; okuma anında gerçeğe göre tahmin. Zamanlar şimdiye göre dakika
// (0 şimdi). Planlanan başlangıcı geçmiş ama çalışmayan adım (başlamamış ya da duraklamış) şimdiden sonraki ilk çalışma anına itilir, net
// çalışma süresi aynı kalır; aynı emrin sonraki adımı (sıra) öncülün tahmini bitişinden önce başlayamaz. Çalışan adımın yeri zaten
// gerçektendir (calisanAraligi), kaydırılmaz ama ardılını iter. Bölünmüş adım parçalarıyla durur (tahmin yok). Kaynakta çakışma çözülmez:
// bu motor değil, plandan ne kadar geride olunduğunun ölçüsüdür. Saklanan plan değişmez.
export interface TahminIsi { isEmriId: number; uretimEmriId: number; sira: number; calisiyor: boolean; bolunmus: boolean; baslangic: number; bitis: number; takvim: Takvim }
export function gercegeGoreTahmin(isler: readonly TahminIsi[]): { yerler: Map<number, { baslangic: number; bitis: number }>; gerideDk: number; baslamayan: number } {
  const yerler = new Map<number, { baslangic: number; bitis: number }>();
  let gerideDk = 0;
  let baslamayan = 0;
  const emirler = new Map<number, TahminIsi[]>();
  for (const i of isler) emirler.set(i.uretimEmriId, [...(emirler.get(i.uretimEmriId) ?? []), i]);
  for (const l of emirler.values()) {
    let onceki = Number.NEGATIVE_INFINITY;
    let oncekiSira: number | null = null;
    let sirada = Number.NEGATIVE_INFINITY;
    for (const i of [...l].sort((a, b) => a.sira - b.sira)) {
      // Aynı sıradaki paralel adımlar birbirini değil, önceki sıranın en geç bitişini bekler.
      if (oncekiSira !== null && i.sira !== oncekiSira) { onceki = Math.max(onceki, sirada); sirada = Number.NEGATIVE_INFINITY; }
      oncekiSira = i.sira;
      let yer = { baslangic: i.baslangic, bitis: i.bitis };
      const enErken = Math.max(i.calisiyor ? Number.NEGATIVE_INFINITY : 0, onceki);
      if (!i.calisiyor && !i.bolunmus && i.baslangic < enErken) {
        if (i.baslangic < 0) baslamayan++;
        const bas = calismaBasi(i.takvim, enErken) ?? enErken;
        // Takvim şimdiden (bugünden) okunur; ondan önceki geçmiş bilinmez, duvar saatiyle sayılır (uydurma sıfır olmasın).
        const takvimBasi = i.takvim?.[0]?.baslangic ?? Number.NEGATIVE_INFINITY;
        const net = kesisimDk(i.takvim, Math.max(i.baslangic, takvimBasi), i.bitis) + Math.max(0, Math.min(i.bitis, takvimBasi) - i.baslangic);
        yer = { baslangic: bas, bitis: calismaBitisi(i.takvim, bas, net) ?? bas + (i.bitis - i.baslangic) };
      }
      gerideDk = Math.max(gerideDk, yer.bitis - i.bitis);
      yerler.set(i.isEmriId, yer);
      sirada = Math.max(sirada, yer.bitis);
    }
  }
  return { yerler, gerideDk, baslamayan };
}

// 481 a: teslime kalan bolluk eski Reçete ve Rota motorundaki gibi vardiya kapasitesi günüyle sayılır (recete-rota-motoru.html anKesri,
// R.slack): an, o gün BAŞLAYAN vardiyaların net dakikasının dolan payıyla gün kesrine çevrilir. Önceki günün gece yarısını geçen vardiyası
// bitmeden gelen an o güne düşer. gunler: gün numarasının (tesis günü) o gün başlayan çalışma aralıkları; null takvimsiz kaynaktır, kesir
// duvar saatidir. Okunmamış gün (undefined) de duvar saatiyle sayılır. gunBasi: g gününün 00:00'ı, aynı dakika ekseninde.
export function kapasiteKesri(gunler: ((g: number) => readonly Aralik[] | undefined) | null, g: number, gunBasi: number, t: number): number {
  const saat = g + (t - gunBasi) / GUN_DK;
  if (gunler === null) return saat;
  const dun = gunler(g - 1) ?? [];
  const dunKap = kesisimDk(dun, -Infinity, Infinity);
  const dunDolan = kesisimDk(dun, -Infinity, t);
  if (dunKap > 0 && dunDolan < dunKap && dun.some((a) => a.bitis > gunBasi && t < a.bitis)) return g - 1 + dunDolan / dunKap;
  const bugun = gunler(g);
  if (bugun === undefined) return saat;
  const kap = kesisimDk(bugun, -Infinity, Infinity);
  return g + (kap > 0 ? Math.min(1, kesisimDk(bugun, -Infinity, t) / kap) : 0);
}

// Bolluk = teslim günü sonu (gün + 1) - adımların en geç kesri (eski R.dueEnd - R.makespan); teslim ya da yerleşen adım yoksa null.
export const kapasiteBollugu = (teslimGun: number | null, kesirler: readonly number[]): number | null =>
  teslimGun === null || kesirler.length === 0 ? null : teslimGun + 1 - Math.max(...kesirler);

// 493 1 a: bölünmüş işin canlıya yazılacak parça adetleri (eski Reçete ve Rota bolmeAdetleri): kayıtlı parçaların oranı adımın adedine
// en büyük kalanla tam sayı olarak dağıtılır, toplamı adım adedidir. Adım adedi tam sayı değilse, parçadan azsa ya da bir parça bir tam
// adetten az kalırsa bölme yazılamaz (null).
export function bolmeAdetleri(oranlar: readonly number[], toplam: number): number[] | null {
  if (oranlar.length < 2 || !Number.isInteger(toplam) || toplam < oranlar.length || oranlar.some((q) => !(q > 0))) return null;
  const top = oranlar.reduce((a, b) => a + b, 0);
  const ham = oranlar.map((q) => (q * toplam) / top);
  const adet = ham.map(Math.floor);
  let kalan = toplam - adet.reduce((a, b) => a + b, 0);
  ham.map((h, i) => [h - adet[i]!, i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => { if (kalan > 0) { adet[i]! += 1; kalan -= 1; } });
  return adet.every((x) => x >= 1) ? adet : null;
}

// İşin çalışma takvimindeki parçaları: vardiya dışında kalan süre (gece, mola) yük sayılmaz. Takvimsiz kaynak sürekli çalışır.
export const calisilanParcalar = (takvim: Takvim, is: Aralik): Aralik[] =>
  takvim === null ? [is] : takvim.flatMap((x) => {
    const a = Math.max(x.baslangic, is.baslangic);
    const z = Math.min(x.bitis, is.bitis);
    return a < z ? [{ baslangic: a, bitis: z }] : [];
  });

// Çalışma aralıklarından kapalı aralıklar çıkarılır (stüdyonun "gün kapalı" denemesi); sıra ve örtüşmezlik korunur.
export function araliktanCikar(araliklar: readonly Aralik[], cikan: readonly Aralik[]): Aralik[] {
  let l: Aralik[] = [...araliklar];
  for (const c of cikan) {
    l = l.flatMap((x) => (!cakisirMi(x, c) ? [x] : [
      ...(x.baslangic < c.baslangic ? [{ baslangic: x.baslangic, bitis: c.baslangic }] : []),
      ...(x.bitis > c.bitis ? [{ baslangic: c.bitis, bitis: x.bitis }] : []),
    ]));
  }
  return l;
}

// Takvimli boşluk: çalışma anında başlar, dolu aralıklara değmez; ufukta sığmazsa null (PL-05).
// Motor kendi listesini başlangıca göre sıralı ve örtüşmesiz tutar (sirali): kopya ve sıralama yapılmaz, t'den önce biten baş kısım
// ikili aramayla atlanır (hız). Örtüşmesiz sıralı listede bitişler de sıralıdır.
export function takvimliBosluk(dolu: readonly Aralik[], takvim: Takvim, enErken: number, sure: number, siraliMi = false): Aralik | null {
  const sirali = siraliMi ? dolu : [...dolu].sort((x, y) => x.baslangic - y.baslangic);
  const enBuyukBitis: number[] = [];
  if (!siraliMi) for (const x of sirali) enBuyukBitis.push(Math.max(enBuyukBitis[enBuyukBitis.length - 1] ?? Number.NEGATIVE_INFINITY, x.bitis));
  const bitisi = (m: number) => (siraliMi ? sirali[m]!.bitis : enBuyukBitis[m]!);
  let t = calismaBasi(takvim, enErken);
  while (t !== null) {
    const bitis = calismaBitisi(takvim, t, sure);
    if (bitis === null) return null;
    const a = { baslangic: t, bitis: Math.max(bitis, t) };
    const b = a.bitis === a.baslangic ? { baslangic: a.baslangic, bitis: a.baslangic + 1e-9 } : a;
    let lo = 0;
    for (let hi = sirali.length; lo < hi;) { const m = (lo + hi) >> 1; if (bitisi(m) > b.baslangic) hi = m; else lo = m + 1; }
    let engel = Number.NEGATIVE_INFINITY;
    let i = lo;
    for (; i < sirali.length && sirali[i]!.baslangic < b.bitis; i += 1) if (cakisirMi(sirali[i]!, b)) engel = Math.max(engel, sirali[i]!.bitis);
    if (engel === Number.NEGATIVE_INFINITY) return a;
    t = calismaBasi(takvim, engel);
    // Hız: engelin ardına bitişik (aradaki çalışma anından önce başlayan) aralıklar tek atlamada geçilir; arada boşluk yoktur.
    for (; t !== null && i < sirali.length && sirali[i]!.baslangic <= t; i += 1) if (sirali[i]!.bitis > t) t = calismaBasi(takvim, sirali[i]!.bitis);
  }
  return null;
}

// 1401 a: termin günün sonudur ve tek tanımdır: sunucu (servis.ts gunSonu) ve planlama motoru (motor/girdi.betik TERMIN_SAATI) bu
// saati kullanır; betik bu dosyayı ithal edemez (çerçeveye de gömülür), aynılığını plan-girdisi testi denetler. Saat tesis saatidir.
export const TERMIN_SAATI = '23:59';
export const terminDakikasi = (): number => Number(TERMIN_SAATI.slice(0, 2)) * 60 + Number(TERMIN_SAATI.slice(3, 5));

// 815 (699/3 a): plana yalnız emrin önceliği girer. Emrin önceliği (1-4; 195 a: 1 ve 2 Yüksek, 3 Normal, 4 Düşük) motorun sınıfına (1-3)
// ve gecikme maliyetinin çarpanına çevrilir; siparişin elle çarpanı, tutarı ve müşteri sınıfı sıraya girmez. Çarpanlar müdürün bedel
// ayarındadır (denetim #21); bunlar ayar satırının varsayılanlarıdır.
export interface BedelSatiri { tutar: string | null; paraBirimi: string; cezaOraniGun: string | null }
export interface Carpanlar { yuksekCarpani: number; normalCarpani: number; dusukCarpani: number }
export const VARSAYILAN_CARPANLAR: Carpanlar = { yuksekCarpani: 2, normalCarpani: 1, dusukCarpani: 0.5 };
export function oncelikCarpani(oncelik: number | null, c: Carpanlar = VARSAYILAN_CARPANLAR): number {
  if (oncelik === 1 || oncelik === 2) return c.yuksekCarpani;
  return oncelik === 4 ? c.dusukCarpani : c.normalCarpani;
}
// Önceliği olmayan emir sınıfsızdır (null): motor onu önceliği en düşük sayar.
export function oncelikSinifi(oncelik: number | null): 1 | 2 | 3 | null {
  if (oncelik === 1 || oncelik === 2) return 1;
  if (oncelik === 3) return 2;
  return oncelik === 4 ? 3 : null;
}

// 6c, planın TL amacı (203 a, kurgu §2 ve §7): emrin maliyeti = çarpan × (en az(taban × gecikme, ceza + kâr riski × gecikme)
// + finansman × şimdiden bitişe ya da termine (hangisi sonraysa) kadar saat). Ödeme vadesi terminde başlar (3b): erken biten mamul
// termine kadar bekler, erken bitiş tahsilatı öne çekmez. Ceza tavanı dolunca plan bedeli tabana düşmez, ceza son oranıyla sürer (2b):
// düşseydi motor gecikmiş müşteriyi daha da geciktirirdi; tavan sözleşmedeki tutardır, sıralamayı yönetmez. Ceza ve kâr riski yalnız
// teslimi geçen saatte işler. 1397 a: döviz satırın tutarı ve katkı payı plan gününün kuruyla TL'ye çevrilir (kur satırda; TL satırda 1); kuru
// olmayan döviz satırın bedeli bilinmez (null): sıfır sayılmaz, toplama girmez, ayrıca sayılır. Oranı boş olan parça girmez; sıfır uydurulmaz ama taban
// her geciken emre işler (196 a). 35 b: taban, emrin sipariş satırı adedindeki payıyla ağırlanır (ceza, kâr ve finansman emrin tutar payıyla
// zaten ağırlıdır, 225); bölünen sipariş tabanı parça sayısı kadar saymaz. Satırsız emrin payı 1.
export interface MaliyetAyari { tabanSaat: number; finansmanOraniGun: number | null; karRiskiOraniGun: number }
export interface MaliyetSatiri extends BedelSatiri { cezaTavaniOrani: string | null; katkiPayi: string | null; kur?: number | null }
// 1397 a: satır para biriminin 1 biriminin plan günündeki TL karşılığı; TL satırda 1, kuru olmayan döviz satırda null.
export function satirKuru(satir: Pick<MaliyetSatiri, 'paraBirimi' | 'kur'>): number | null {
  return satir.paraBirimi === 'TRY' ? 1 : satir.kur ?? null;
}
export function gecikmeMaliyeti(
  satir: MaliyetSatiri | null, carpan: number, zaman: { bitisSaat: number; teslimSaat: number | null }, ayar: MaliyetAyari, pay = 1,
): number | null {
  const kur = satir === null ? 1 : satirKuru(satir);
  if (kur === null) return null;
  const tutar = satir !== null && satir.tutar != null ? Number(satir.tutar) * kur : 0;
  const saatlik = (taban: number, oranGun: number | null) => (oranGun == null ? 0 : (taban * oranGun) / 100 / 24);
  const finansman = saatlik(tutar, ayar.finansmanOraniGun) * Math.max(0, zaman.bitisSaat, zaman.teslimSaat ?? 0);
  const gecikme = zaman.teslimSaat === null ? 0 : Math.max(0, zaman.bitisSaat - zaman.teslimSaat);
  if (gecikme === 0) return finansman * carpan;
  const ceza = saatlik(tutar, satir?.cezaOraniGun == null ? null : Number(satir.cezaOraniGun)) * gecikme;
  // Katkı payı katkiPaylari'nda TL'ye çevrilmiştir.
  const katki = satir !== null && satir.katkiPayi != null ? Number(satir.katkiPayi) : 0;
  return (Math.max(ayar.tabanSaat * pay * gecikme, ceza + saatlik(katki, ayar.karRiskiOraniGun) * gecikme) + finansman) * carpan;
}

// 35 b: emrin sipariş satırı adedindeki payı [0-1]; satırsız, miktarı bilinmeyen ya da satırdan büyük emirde 1.
// 4370 D2: pay emrin gelire giren adedindendir (kalem en ilerideki emirden dağıtılır, PM-36a); kalemi aşan emrin fazlası pay taşımaz.
export function adetPayi(satir: { miktar: string } | null, adet: number, gelirAdedi: number = adet): number {
  const miktar = satir === null ? 0 : Number(satir.miktar);
  return miktar > 0 && adet > 0 ? Math.min(1, Math.max(0, gelirAdedi) / miktar) : 1;
}

// 225: aynı satıra bağlı her emir satırın birim fiyatıyla kendi adedi kadar tutar taşır; satırın tamamı her emre yazılmaz (bölünen parti
// ya da elle açılan ikinci emir ceza ve kârı iki kez saymasın). Miktarı sıfır ya da tutarı boş satırda tutar bilinmez.
export function emirTutari(satir: { tutar: string | null; miktar: string }, adet: number): string | null {
  const miktar = Number(satir.miktar);
  return satir.tutar == null || !(miktar > 0) ? null : String((Number(satir.tutar) * adet) / miktar);
}

// Kâr riskinin tabanı (194 a, 227 a, 1379 a): emrin katkı payı = emrin TL tutarı (225) − emrin bütün iş emirlerinin (bitmiş ve fason dahil)
// tahmini maliyeti − emrin plan malzeme maliyeti (Proje maliyet). Tutar emrin tamamınındır; maliyet de tamamı olmalı, yoksa yarı bitmiş emir
// kârlı görünür. 1397 a: döviz emrin tutarı plan gününün kuruyla TL'ye çevrilir. Bir kalem bilinmiyorsa, döviz emrin kuru yoksa ya da emir
// fiyatsızsa katkı payı bilinmez (null); kâr riski işlemez.
export function katkiPaylari(
  emirler: ReadonlyMap<number, { tutar: string | null; paraBirimi: string; kur?: number | null }>, isler: readonly { id: number; uretimEmriId: number }[],
  maliyet: ReadonlyMap<number, number | null>, malzeme: ReadonlyMap<number, number | null>,
): Map<number, string | null> {
  const toplam = new Map<number, number | null>();
  for (const i of isler) {
    if (!emirler.has(i.uretimEmriId)) continue;
    const m = maliyet.get(i.id) ?? null;
    const t = toplam.has(i.uretimEmriId) ? toplam.get(i.uretimEmriId)! : (malzeme.get(i.uretimEmriId) ?? null);
    toplam.set(i.uretimEmriId, t === null || m === null ? null : t + m);
  }
  return new Map([...toplam].map(([id, m]) => {
    const e = emirler.get(id)!;
    const kur = satirKuru(e);
    return [id, m === null || e.tutar == null || kur === null ? null : String(Number(e.tutar) * kur - m)];
  }));
}

// Planın TL toplamı (203 a): yerleşen emirlerin maliyetleri toplanır. Tam yerleşmemiş emrin bitişi bilinmez, toplama girmez; yerleşmeyen
// emir sayısı göstergelerde ayrıca görünür. 1397 a: bedeli bilinmeyen (kuru olmayan döviz) yerleşen emir toplama girmez, bilinmeyen'de sayılır.
export function planMaliyeti(
  emirler: readonly { bitDk: number | null; teslimDk: number | null; satir: MaliyetSatiri | null; carpan: number; pay?: number }[], ayar: MaliyetAyari,
): { tl: number; bilinmeyen: number } {
  let toplam = 0;
  let bilinmeyen = 0;
  for (const e of emirler) {
    if (e.bitDk === null) continue;
    const m = gecikmeMaliyeti(e.satir, e.carpan, { bitisSaat: e.bitDk / 60, teslimSaat: e.teslimDk === null ? null : e.teslimDk / 60 }, ayar, e.pay);
    if (m === null) bilinmeyen += 1;
    else toplam += m;
  }
  return { tl: Math.round(toplam), bilinmeyen };
}

// Plan dakikaya yuvarlı yazılır (planAni) ve dakikayla gösterilir: kuyruk yazılırken sınır dakika çözünürlüğünde yarı açıktır. Öncül 12:15'te
// bitip ardıl 12:15'te başlıyorsa iş itilmez; bir dakika erken başlıyorsa itilir. Değerler plan dakikasıdır (saat ekseni değil).
export const sinirdanOnce = (deger: number, sinir: number): boolean => Math.round(deger) < Math.round(sinir);
// Sıra hükmü (uyarı, ret): öncülün ve ardılın yeri ayrı ayrı yarımşar dakika oynar, süre yarım dakikalı olabilir (3,5 dk). İki yuvarlama üst
// üste gelince ardıl sınırdan bir dakikaya kadar erken görünür; bu ihlal değildir. Fark yuvarlanmadan ölçülür: değerler "şimdi"den ölçülür,
// yuvarlansaydı hüküm düğmeye basılan saniyeye göre değişirdi. 1e-6: kayan nokta payı.
const YUVARLAMA_PAYI_DK = 1 + 1e-6;
export const sirayaAykiri = (deger: number, sinir: number): boolean => sinir - deger > YUVARLAMA_PAYI_DK;

// Uyarılar (P5; kayıt geçer): teslim gecikmesi, sıraya aykırı başlangıç, akışlı işin öncülünden önce bitmesi, rotadaki kaynak ve adaylar
// dışında kaynak. 308 b: elle taşıma ve yerleştirmede ve canlıya almada sıraya aykırı başlangıç reddedilir (servis); burada kalan uyarı
// motorun ya da eski kaydın bıraktığı aykırılık içindir. Rota dışı kaynak uyarıyla geçer.
export function uyarilar(y: Aralik & { kaynak: Kaynak }, b: {
  teslimDk: number | null; enErken: number | null; enErkenBitis?: number | null; rotaKaynaklari: readonly Kaynak[];
}): string[] {
  const u: string[] = [];
  if (b.teslimDk !== null && y.bitis > b.teslimDk) u.push('Teslim tarihinden sonra bitiyor.');
  if (b.enErken !== null && sirayaAykiri(y.baslangic, b.enErken)) u.push('Önceki iş emri bitmeden (sıraya aykırı) başlıyor.');
  // Yerleşim tarihten (milisaniye) okunur; dakikanın yüzde biri tolerans.
  else if (b.enErkenBitis != null && sirayaAykiri(y.bitis, b.enErkenBitis)) u.push('Önceki iş emri bitmeden bitiyor (akışlı devir).');
  if (b.rotaKaynaklari.length > 0 && !b.rotaKaynaklari.some((k) => ayniKaynak(k, y.kaynak))) u.push('Kaynak rotadaki makine, kişi ya da adaylar arasında değil.');
  return u;
}

// S3 (2311 S5): plan işin başlatılabilirliğini terminalin kuralıyla (uretim-emirleri UE20 istasyon, 2046 a makine yetkinliği) ölçer; kural
// işlevleri çağırandan gelir, böylece iki yer ayrı hüküm veremez. Kişiye yerleşen işte kişi adımın istasyonunda yetkin olmalı (yetkinliği hiç
// tanımlanmamış kişi de yetkinsizdir); makineye yerleşen işte o makinede başlatabilecek en az bir kişi olmalı. Yönetici muaflığı planda
// sayılmaz: operatör yerine yöneticinin başlatacağı varsayılmaz. İstasyonu bilinmeyen adımda denetim yok.
export const KISI_YETKINLIGI_YOK = 'Kişinin bu istasyonda yetkinliği yok; terminal işi başlatmaz.';
export const YETKIN_KISI_YOK = 'Bu makinede işi başlatabilecek yetkin kişi yok; terminal işi başlatmaz.';
// 3612: kişi başka istasyona atalıysa iş adımın rotadaki istasyonunun terminalinde görünür; kişinin istasyonu (en büyük yüzdeli bugünkü atama)
// adımınkinden farklıysa planlayıcı uyarılır. Atamasız kişide ya da istasyonu bilinmeyen adımda uyarı yoktur (veri yok).
export const KISI_BASKA_ISTASYONDA = 'Kişi başka istasyona atalı; iş rotadaki istasyonun terminalinde görünür.';
export function kisiBaskaIstasyonda(kaynak: Kaynak, adimIstasyonId: number | null, kisiIstasyonu: ReadonlyMap<number, number>): string | null {
  if (kaynak.tur !== 'kisi' || adimIstasyonId === null) return null;
  const atali = kisiIstasyonu.get(kaynak.id);
  return atali === undefined || atali === adimIstasyonId ? null : KISI_BASKA_ISTASYONDA;
}

export interface YetkinlikKurali {
  istasyon: (yetkin: boolean, muaf: boolean) => string | null;
  makine: (kisiId: number, makineler: readonly number[], kayitlar: readonly { kisiId: number; makineId: number }[], muaf: boolean) => string | null;
}
export interface YetkinlikVerisi { istasyon: ReadonlyMap<number, ReadonlySet<number>>; makine: readonly { kisiId: number; makineId: number }[] }
export function yetkinlikUyarisi(kaynak: Kaynak, istasyonId: number | null, v: YetkinlikVerisi, kural: YetkinlikKurali): string | null {
  if (istasyonId === null) return null;
  if (kaynak.tur === 'kisi') return kural.istasyon(v.istasyon.get(kaynak.id)?.has(istasyonId) ?? false, false) === null ? null : KISI_YETKINLIGI_YOK;
  const baslatabilir = [...v.istasyon].some(([kisiId, l]) => l.has(istasyonId) && kural.makine(kisiId, [kaynak.id], v.makine, false) === null);
  return baslatabilir ? null : YETKIN_KISI_YOK;
}

// Sıralama ve elle yerleştirme (PL-04): verilen sırayla, başlangıçtan sonraki ilk çalışma anından arka arkaya dizilir; süre çalışma
// dakikasıdır, vardiya arası beklenir. Biri ufukta sığmazsa null (sürüm denetimi serviste).
export function arkaArkaya(sureler: readonly number[], baslangic: number, takvim: Takvim = null): Aralik[] | null {
  let t = baslangic;
  const l: Aralik[] = [];
  for (const s of sureler) {
    const bas = calismaBasi(takvim, t);
    const bitis = bas === null ? null : calismaBitisi(takvim, bas, s);
    if (bas === null || bitis === null) return null;
    l.push({ baslangic: bas, bitis });
    t = bitis;
  }
  return l;
}

// 5217: emrin bitişi sondaki fasonun dönüşünü de sayar (emrinBitisi); iç işi kalmamış emir isSayisi 0 ve dönüşüyle gelir.
// Göstergeler (ilk sistem, P1 ile birlikte): emir düzeyinde zamanında oran ve geciken (yerleşmemiş işi olan emir engellidir ve
// zamanında sayılmaz, PL-05), ortalama atölyede kalma (ilk işin başlangıcından son işin bitişine, gün), darboğaz (PL-11: en dolu
// istasyon), en dolu kaynak. Personelin sınırladığı gün istasyon plan ayarı (operatör ihtiyacı) gelince hesaplanır; o zamana dek null.
// Doluluk çalışma dakikasıdır (PL-04): işin vardiya dışında kalan süresi (gece, hafta sonu) yük, kaynağın vardiya dışı kapasite sayılmaz.
// Çalışma kapasitesi olmayan kaynak ve istasyon sıralamaya girmez.
export interface GostergeIsi extends Aralik { isEmriId: number; uretimEmriId: number; anahtar: string; ad: string; istasyon: { id: number; ad: string } | null }
export function gostergeler(y: readonly GostergeIsi[], emirler: readonly { id: number; teslimDk: number | null; isSayisi: number; donusDk?: number | null }[], ufukDk: number,
  kaynakSayisi: (istasyonId: number) => number = () => 1,
  kapasite: { takvim?: (anahtar: string) => Takvim; istasyon?: (istasyonId: number) => number } = {},
  maliyet: (emirler: readonly { id: number; teslimDk: number | null; bit: number | null }[]) => { tl: number; bilinmeyen: number } | null = () => null,
) {
  const takvimi = kapasite.takvim ?? (() => null);
  const calisma = (anahtar: string, a: number, z: number) => Math.max(0, kesisimDk(takvimi(anahtar), Math.max(a, 0), Math.min(z, ufukDk)));
  const dolu = new Map<string, { ad: string; dk: number }>();
  const istasyon = new Map<number, { ad: string; dk: number }>();
  for (const x of y) {
    const dk = calisma(x.anahtar, x.baslangic, x.bitis);
    const d = dolu.get(x.anahtar) ?? { ad: x.ad, dk: 0 };
    d.dk += dk;
    dolu.set(x.anahtar, d);
    if (x.istasyon) { const i = istasyon.get(x.istasyon.id) ?? { ad: x.istasyon.ad, dk: 0 }; i.dk += dk; istasyon.set(x.istasyon.id, i); }
  }
  const oranli = <T extends { dk: number; kap: number }>(l: T[]) => l.filter((x) => x.kap > 0).map((x) => ({ ...x, oran: x.dk / x.kap })).sort((a, b) => b.oran - a.oran);
  const en = oranli([...dolu].map(([anahtar, v]) => ({ ...v, kap: calisma(anahtar, 0, ufukDk) })))[0];
  const dar = oranli([...istasyon].map(([id, v]) => ({ id, ...v, kap: kapasite.istasyon?.(id) ?? ufukDk * Math.max(1, kaynakSayisi(id)) })))[0];
  const emirSonu = emirler.map((e) => {
    const l = y.filter((x) => x.uretimEmriId === e.id);
    return { ...e, bas: l.length ? Math.min(...l.map((x) => x.baslangic)) : null, bit: emrinBitisi(e, l) };
  });
  const teslimli = emirSonu.filter((e) => e.teslimDk !== null);
  const zamaninda = teslimli.filter((e) => e.bit !== null && e.bit <= (e.teslimDk ?? 0));
  const kalma = emirSonu.filter((e) => e.bas !== null && e.bit !== null).map((e) => (e.bit! - e.bas!) / GUN_DK);
  return {
    isEmriSayisi: emirler.reduce((t, e) => t + e.isSayisi, 0), yerlesen: new Set(y.map((x) => x.isEmriId)).size, emirSayisi: emirler.length,
    geciken: teslimli.length - zamaninda.length,
    zamanindaYuzde: teslimli.length ? Math.round((zamaninda.length / teslimli.length) * 100) : null,
    ortAtolyeGun: kalma.length ? Math.round((kalma.reduce((t, x) => t + x, 0) / kalma.length) * 10) / 10 : null,
    darbogaz: dar && dar.oran > 0 ? { istasyonId: dar.id, ad: dar.ad, dolulukYuzde: Math.round(dar.oran * 100) } : null,
    enDoluKaynak: en ? { ad: en.ad, dolulukYuzde: Math.round(en.oran * 100) } : null,
    personelGun: null as number | null,
    ...tlGostergesi(maliyet(emirSonu)),
  };
}

// Fiyatı görmeyene (null) TL toplamı null, bilinmeyen sayısı yok; görene ikisi de (1397 a).
const tlGostergesi = (m: { tl: number; bilinmeyen: number } | null) =>
  (m === null ? { maliyetTl: null } : { maliyetTl: m.tl, bedeliBilinmeyenEmir: m.bilinmeyen });

// 507 1 a: eski Reçete ve Rota motorunun özetindeki iki gösterge (evaluate suH ve wT), salt okuma. Ayar saati: yerleşen işlerin (bölünmüş
// işte her parçanın) ayar süresi toplamı; başlamış ve sayımı olan işin ayarı yapılmıştır, sayılmaz. Öncelik ağırlıklı gecikme: emrin bütün
// işleri yerleşmişse son bitişin teslim günü sonunu aştığı saat x öncelik ağırlığı x sipariş satırındaki adet payı. Ağırlık motorun PW'si,
// öncelik sınıfıyla (oncelikSinifi; 1: 4, 2: 2, 3: 1); sınıfsız emir 1. Yerleşmemiş işi olan ya da teslimsiz emir gecikmeye girmez. Saatler bir ondalık.
export const ONCELIK_AGIRLIGI: Readonly<Record<number, number>> = { 1: 4, 2: 2, 3: 1 };
export function ayarVeGecikme(
  y: readonly (Aralik & { isEmriId: number; uretimEmriId: number; ayarDk: number | null })[],
  emirler: readonly { id: number; teslimDk: number | null; isSayisi: number; donusDk?: number | null; oncelik: number | null; pay: number }[],
): { ayarSaat: number; agirlikliGecikmeSaat: number } {
  const ayarDk = y.reduce((t, x) => t + (x.ayarDk ?? 0), 0);
  let gecikme = 0;
  for (const e of emirler) {
    const bit = emrinBitisi(e, y.filter((x) => x.uretimEmriId === e.id));
    if (e.teslimDk === null || bit === null) continue;
    gecikme += (Math.max(0, bit - e.teslimDk) / 60) * (ONCELIK_AGIRLIGI[e.oncelik ?? 0] ?? 1) * e.pay;
  }
  const bir = (x: number) => Math.round(x * 10) / 10;
  return { ayarSaat: bir(ayarDk / 60), agirlikliGecikmeSaat: bir(gecikme) };
}

// 507 2 a: ek vardiyaların haftalık bütçesi (eski motorun mesaiHafta'sı, kontroldeki "haftalık ek mesai bütçesi aşılıyor"). Hafta
// pazartesi başlar (gün takvim günüdür, saat dilimi yok); sınırı aşan hafta asanHaftalar'dadır. Sınır 0 sınır yok demektir (eski motorun fits'i: butH <= 0 her
// vardiyayı sığdırır); boş sınırı çağıran 8 saate çevirir.
export const EK_MESAI_HAFTA_SAAT = 8;
// 512 1 a: kabul edilmiş ek vardiyanın penceresi makinenin çalışma aralıklarına katılır; çakışan ve bitişik aralıklar birleşir, sıralı döner.
export function araliklaraEkle(l: readonly Aralik[], ek: readonly Aralik[]): Aralik[] {
  const y: Aralik[] = [];
  for (const a of [...l, ...ek].sort((x, z) => x.baslangic - z.baslangic)) {
    const son = y[y.length - 1];
    if (son && a.baslangic <= son.bitis) son.bitis = Math.max(son.bitis, a.bitis);
    else y.push({ baslangic: a.baslangic, bitis: a.bitis });
  }
  return y;
}
export function vardiyaSaati(baslangic: string, bitis: string): number {
  const dk = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const fark = dk(bitis) - dk(baslangic);
  return (fark <= 0 ? fark + 1440 : fark) / 60;
}
export function haftaBasi(gun: string): string {
  const t = Date.UTC(Number(gun.slice(0, 4)), Number(gun.slice(5, 7)) - 1, Number(gun.slice(8, 10)));
  return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
}
export function ekMesaiButcesi(satirlar: readonly { gun: string; saat: number }[], sinirSaat: number) {
  const hafta = new Map<string, number>();
  for (const x of satirlar) hafta.set(haftaBasi(x.gun), (hafta.get(haftaBasi(x.gun)) ?? 0) + x.saat);
  const bir = (x: number) => Math.round(x * 10) / 10;
  const haftalar = [...hafta].sort(([a], [b]) => a.localeCompare(b)).map(([h, saat]) => ({ hafta: h, saat: bir(saat) }));
  const asanHaftalar = sinirSaat > 0 ? haftalar.filter((h) => h.saat > sinirSaat) : [];
  return { toplamSaat: bir(satirlar.reduce((t, x) => t + x.saat, 0)), haftaSiniriSaat: sinirSaat, haftalar, asanHaftalar, asildi: asanHaftalar.length > 0 };
}

// PL-09: iş merkezinin günlük kişi-dakika ihtiyacı (istasyon yükü x operatör ihtiyacı; 1 kişi 3 makineye bakıyorsa 0,33) ve kapasitesi
// (kişilerin o günkü çalışma dakikası x o merkezdeki payı). İhtiyacın kapasiteyi aştığı gün personelin sınırladığı gündür; aynı gün birden
// çok iş merkezinde aşılsa da bir gün sayılır.
export interface PersonelKatkisi { calismaDk: readonly number[]; pay: number }
export interface PersonelMerkezi { isMerkeziId: number; gunSayisi: number; kisiler: readonly PersonelKatkisi[]; istasyonlar: readonly { yuk: readonly number[]; operator: number }[] }
export function personelYuku(merkezler: readonly PersonelMerkezi[]) {
  const gunler = (n: number) => Array.from({ length: n }, (_, g) => g);
  return merkezler.map((m) => ({
    isMerkeziId: m.isMerkeziId,
    ihtiyac: gunler(m.gunSayisi).map((g) => Math.round(m.istasyonlar.reduce((t, i) => t + (i.yuk[g] ?? 0) * i.operator, 0))),
    kapasite: gunler(m.gunSayisi).map((g) => Math.round(m.kisiler.reduce((t, k) => t + (k.calismaDk[g] ?? 0) * k.pay, 0))),
  }));
}
// İstasyon yükünün yüzdesi (önizleme ve senaryo etkisi tek yuvarlamayla): kapasitesi olmayan yerde doluluk bilinmez (null), sıfır uydurulmaz.
export const yukYuzdesi = (dolu: readonly number[], kapasite: readonly number[]): number | null => {
  const kap = kapasite.reduce((t, v) => t + v, 0);
  return kap > 0 ? Math.round((dolu.reduce((t, v) => t + v, 0) / kap) * 100) : null;
};

// 307 a: kısıt açık ama kişi verisi olan iş merkezi yoksa motor hiçbir günü sınırlamaz; bu sessiz kalmasın.
export const PERSONEL_TANIMSIZ = 'Personel kısıtı açık ama tanımlı personel yok; personel sınırı uygulanmadı.';
export function motorUyarilari(d: { personelKisiti: boolean; personelMerkeziSayisi: number }): string[] {
  return d.personelKisiti && d.personelMerkeziSayisi === 0 ? [PERSONEL_TANIMSIZ] : [];
}

export const sinirliGunSayisi = (yuk: readonly { ihtiyac: readonly number[]; kapasite: readonly number[] }[]): number =>
  new Set(yuk.flatMap((m) => m.ihtiyac.flatMap((x, g) => (x > (m.kapasite[g] ?? 0) ? [g] : [])))).size;

// Dondurma (prototip "dondurulmuş bölge"): şimdiden N gün içinde başlayan, değişebilir yerleşimler.
export const dondurulacaklar = <Y extends Aralik & { isEmriId: number }>(y: readonly Y[], gun: number, simdi: number, degisebilir: (id: number) => boolean): Y[] =>
  y.filter((x) => degisebilir(x.isEmriId) && x.baslangic < simdi + gun * GUN_DK);

// PL-ONAY (hedef 23.10.2026, 146): canlı plana tek kapı. Sahip (taslağı açan, stüdyo işlemiyle) açık taslağını onaya gönderir ve onaydakini
// geri çeker; canlıya alma işlemini taşıyan onaydaki taslağı canlıya alır ya da geri gönderir. Dört göz ayarı açıkken son gönderen onaylayan
// olamaz. Geçiş yapılamıyorsa nedeni döner; ekranın bayrakları (`yapabilir`) aynı kuraldan çıkar.
export interface OnayBaglami {
  durum: SenaryoDurumu; sahipMi: boolean; gonderenMi: boolean; studyo: boolean; canliyaAlir: boolean; dortGozAcik: boolean;
}
export function onayGecisiReddi(komut: PlanOnayKomutu, b: OnayBaglami): string | null {
  const k = PLAN_ONAY_KOMUTLARI[komut];
  if (k.kim === 'sahip' ? !b.studyo : !b.canliyaAlir) return k.kim === 'sahip' ? 'Taslağı onaya göndermek plan stüdyosu yetkisi ister.' : 'Onaylamak planı canlıya alma yetkisi ister.';
  if (b.durum !== k.durumdan) {
    if (k.durumdan === 'onayda') return b.durum === 'acik' ? 'Taslak onayda değil; önce onaya gönderilmeli.' : 'Senaryo kapanmış.';
    return b.durum === 'onayda' ? 'Taslak onayda; değiştirmek için önce onaydan çek.' : 'Senaryo kapanmış; yalnız açık taslak onaya gider.';
  }
  if (k.kim === 'sahip' && !b.sahipMi) return 'Bu senaryo başka bir planlamacının taslağı.';
  if (k.kim === 'onaylayan' && b.dortGozAcik && b.gonderenMi) return 'Dört göz kuralı açık: onaya gönderdiğin taslağı başka biri onaylar.';
  return null;
}
export const onayGecisleri = (b: OnayBaglami): SenaryoYapabilir => ({
  onayaGonder: onayGecisiReddi('onaya-gonder', b) === null, onaydanCek: onayGecisiReddi('onaydan-cek', b) === null,
  geriGonder: onayGecisiReddi('geri-gonder', b) === null, canliyaAl: onayGecisiReddi('canliya-al', b) === null,
});

// 2618, 2626 1/2 b: maliyet ayı her zaman son tam aydır. Gün tesis günüdür.
export function varsayilanMaliyetAyi(tesisGunu: string): string {
  const yil = Number(tesisGunu.slice(0, 4));
  const ay = Number(tesisGunu.slice(5, 7));
  const [y, a] = ay === 1 ? [yil - 1, 12] : [yil, ay - 1];
  return `${String(y)}-${String(a).padStart(2, '0')}`;
}

// 2603 a: küçük grubun değeri ekrana gitmez. İK'nın ekran işlevi zaten gizler; uç da gizler ki işlev değişirse sızmasın. Kişi sayısı
// cevaba girmez: sayı ile ortalama ay ay karşılaştırılınca tek kişinin değişimi görünür.
export interface GrupSaatDegeri { departmanNo: number; departmanAd: string; saatMaliyeti: number | null; kucuk: boolean }
export function grupSaatEkrani(gruplar: Iterable<GrupSaatDegeri>): GrupSaatDegeri[] {
  return [...gruplar]
    .map((g) => ({ departmanNo: g.departmanNo, departmanAd: g.departmanAd, saatMaliyeti: g.kucuk ? null : g.saatMaliyeti, kucuk: g.kucuk }))
    .sort((a, b) => a.departmanAd.localeCompare(b.departmanAd, 'tr') || a.departmanNo - b.departmanNo);
}

// 2653 (2644 b): ek mesai tutarı. İstemcinin `mesaiTutari` kuralının sunucu kopyasıdır (planlama/maliyet/kurallar.ts); ikisi aynı örnek
// tablosuyla sınanır (mesai-maliyeti.test.ts "ortak örnekler"), biri değişirse öteki de değişir. Kişi bazlıysa saat x operatör oranı x
// saat değeri x gün çarpanı + operatör oranı x kişi başı ek; değilse ya da saat değeri yoksa saat x mesai ücreti x mesai çarpanı: çarpan
// her ek mesaide uygulanır (2510 a; plan motorunun ymMesaiTLYalin'i ile aynı tutar). Ücret de yoksa null. 0 ya da boş çarpan 1,5 sayılır
// (motorun mesaiCarpani'si gibi).
export interface MesaiGirdisi {
  h: number; kisiBazli: boolean; op: number | null | undefined; saatDegeri: number | null; carpan: number | undefined; kisiEk: number | null | undefined;
  ucret: number | null; mesaiCarpan: number | undefined;
}
export function mesaiTutari(g: MesaiGirdisi): number | null {
  if (!g.kisiBazli || g.saatDegeri === null) return g.ucret === null ? null : g.h * g.ucret * (g.mesaiCarpan || 1.5);
  const op = g.op ?? 1;
  return g.h * op * g.saatDegeri * (g.carpan || 1.5) + op * (g.kisiEk ?? 0);
}

type Nesne = Record<string, unknown>;
const nesne = (v: unknown): v is Nesne => typeof v === 'object' && v !== null && !Array.isArray(v);
const sayiOku = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
};
export type GunTuru = 'hi' | 'cmt' | 'paz' | 'tatil';
// Planlama çalışmasının (birleşmiş D) mesai ayarları; istemcinin mesaiSistemi, ymAyar ve mesaiUcreti okumalarıyla aynı varsayılanlar.
export interface MesaiAyarlari {
  kisiBazli: boolean; carp: Record<GunTuru, number>; kisiEk: number | null; ucret: number | null; mesaiCarpan: number | undefined;
  tatiller: ReadonlySet<string>; calismaGunleri: Nesne; tezgahlar: ReadonlyMap<string, { opOran: number | null | undefined; grup: string }>;
}
export function mesaiAyarlari(D: unknown): MesaiAyarlari {
  const d = nesne(D) ? D : {};
  const m = nesne(d.mesaiSis) ? d.mesaiSis : null;
  const c = m !== null && nesne(m.carp) ? m.carp : {};
  const v = { hi: 1.5, cmt: 1.5, paz: 2, tatil: 2 };
  const planTL = nesne(d.planTL) ? d.planTL : {};
  const mc = 'mesaiCarpan' in planTL ? planTL.mesaiCarpan : 1.5;
  const tezgahlar = new Map((Array.isArray(d.tezgahlar) ? d.tezgahlar.filter(nesne) : []).map((t) => [
    String(t.id), { opOran: typeof t.opOran === 'number' ? t.opOran : t.opOran === null ? null : undefined, grup: typeof t.grup === 'string' ? t.grup : t.grup == null ? '' : String(t.grup as number) },
  ] as const));
  return {
    kisiBazli: m === null || m.kisiBazli !== false,
    carp: { hi: sayiOku(c.hi) ?? v.hi, cmt: sayiOku(c.cmt) ?? v.cmt, paz: sayiOku(c.paz) ?? v.paz, tatil: sayiOku(c.tatil) ?? v.tatil },
    kisiEk: m === null ? null : sayiOku(m.kisiEk), ucret: sayiOku(nesne(d.ayarlar) ? d.ayarlar.mesaiUcret : undefined),
    mesaiCarpan: typeof mc === 'number' ? mc : undefined,
    tatiller: new Set(Array.isArray(d.tatiller) ? d.tatiller.filter((x): x is string => typeof x === 'string') : []),
    calismaGunleri: nesne(d.calismaGunleri) ? d.calismaGunleri : {}, tezgahlar,
  };
}
const HAFTA_GUNU = ['paz', 'pzt', 'sal', 'car', 'per', 'cum', 'cmt'] as const;
const haftaGunuOf = (gun: string): (typeof HAFTA_GUNU)[number] => HAFTA_GUNU[new Date(`${gun}T00:00:00Z`).getUTCDay()] ?? 'pzt';
// İstemcinin gunTuru'su: tatil listesindeki gün 'tatil', yoksa cumartesi, pazar ya da hafta içi.
export function mesaiGunTuru(gun: string, a: Pick<MesaiAyarlari, 'tatiller'>): GunTuru {
  if (a.tatiller.has(gun)) return 'tatil';
  const w = haftaGunuOf(gun);
  return w === 'cmt' ? 'cmt' : w === 'paz' ? 'paz' : 'hi';
}

// 2653 S1 (Mimar K1): istasyonun saat değeri, ayın son günü geçerli atamaların yüzdesiyle ağırlıklı ortalamadır. Kişinin değeri
// departmanınınki. Küçük departmanın (2740 a, 2743 b) değeri bilinmiyor sayılır: hiçbir yoldan hesaba girmez, istasyon yalın mesai
// ücretine düşer. Atama yoksa ya da bir kişinin değeri bilinmiyorsa (karışık istasyon da) değer null; sıfır sayılmaz, başka gruba aktarılmaz.
export interface AtamaDegeri { yuzde: number; deger: number | null }
export function istasyonSaatDegeri(atamalar: readonly AtamaDegeri[]): number | null {
  let pay = 0;
  let agirlik = 0;
  for (const a of atamalar) {
    if (!(a.yuzde > 0)) continue;
    if (a.deger === null) return null;
    pay += a.deger * a.yuzde;
    agirlik += a.yuzde;
  }
  return agirlik > 0 ? pay / agirlik : null;
}

// 2742 C2: yıllık planın grup saat değeri (istemcinin ufuk mesaiSaatTL'sinin sunucu karşılığı). Grubun tezgâhlarının istasyon değeri
// opOran ağırlıklı ortalanır (bilinmeyen tezgâh ortalamaya girmez; hepsi bilinmiyorsa null); op, saat değerine bir kez, sonda girer:
// saatTL = s x op x hafta içi çarpanı + kişi başı ek / 8 x op; op grubun tezgâhlarının ortalama opOran'ı (yoksa 1).
export function grupMesaiSaatTL(
  tezgahlar: readonly { opOran: number | null | undefined; deger: number | null }[], carpHi: number, kisiEk: number | null,
): number | null {
  if (tezgahlar.length === 0) return null;
  const op = (t: { opOran: number | null | undefined }): number => t.opOran ?? 1;
  const bilinen = tezgahlar.filter((t): t is { opOran: number | null | undefined; deger: number } => t.deger !== null);
  const agirlik = bilinen.reduce((a, t) => a + op(t), 0);
  if (bilinen.length === 0 || !(agirlik > 0)) return null;
  const s = bilinen.reduce((a, t) => a + op(t) * t.deger, 0) / agirlik;
  const opOrt = tezgahlar.reduce((a, t) => a + op(t), 0) / tezgahlar.length;
  return s * opOrt * (carpHi || 1.5) + (kisiEk ?? 0) / 8 * opOrt;
}

// 2752 (2750 b, Güvenlik Ek 2750): maliyet görmeyen planlama rolü için TL'siz grup bedel sırası. Yoğun ve ölçeksiz: en ucuz 1, eşit değer
// aynı sıra, bir sonraki farklı değer bir fazlası; aralık ve oran çıkmaz. Bilinmeyen grup (null) sırasızdır.
export function yogunSira<T extends { saatTL: number | null }>(gruplar: readonly T[]): (Omit<T, 'saatTL'> & { sira: number | null })[] {
  const degerler = [...new Set(gruplar.flatMap((g) => (g.saatTL === null ? [] : [g.saatTL])))].sort((a, b) => a - b);
  const sira = new Map(degerler.map((d, i) => [d, i + 1]));
  return gruplar.map(({ saatTL, ...g }) => ({ ...g, sira: saatTL === null ? null : sira.get(saatTL) ?? null }));
}

// 2653 (Maliyet koşulu): cevapta yalnız toplam. Bilinmeyen satır toplamda sıfır sayılmaz, `bilinmeyen` olur; bilinen yoksa toplam null.
// Satır yoksa toplam 0'dır (ek mesai yok).
// "YYYY-MM" ayının son günü (YYYY-MM-DD).
export function aySonuGunu(ay: string): string {
  const [y, m] = ay.split('-').map(Number);
  return `${ay}-${String(new Date(Date.UTC(y!, m!, 0)).getUTCDate()).padStart(2, '0')}`;
}

export function mesaiToplami(satirlar: readonly (number | null)[]): { toplam: number | null; bilinmeyen: boolean } {
  const bilinen = satirlar.filter((s): s is number => s !== null);
  const bilinmeyen = bilinen.length < satirlar.length;
  if (satirlar.length === 0) return { toplam: 0, bilinmeyen: false };
  if (bilinen.length === 0) return { toplam: null, bilinmeyen };
  return { toplam: Math.round(bilinen.reduce((t, s) => t + s, 0) * 100) / 100, bilinmeyen };
}

// 4371 madde 2 (kullanıcı varsayımı, KURGU "İlk satırın bitme anı"): takvimi dağıtılmamış emirde ilk teslim satırının (q adet) son adımdan
// çıktığı an. Devir adedi (D) varsa parçalar D'lik partilerle çıkar: min(N, ceil(q/D)·D) parçanın bittiği an, adımın çalışma takviminde
// ayardan sonra doğrusal; D yoksa adımın bitişi. İşlenmiş adet q'yu karşıladıysa null (yetişti). Zamanlar dakika.
export interface SonAdimYeri { baslangic: number; bitis: number; ayarDk: number | null; adet: number; devirAdedi: number | null; islenen: number }
export function ilkTeslimAni(a: SonAdimYeri, q: number, takvim: Takvim): number | null {
  if (a.islenen >= q) return null;
  const kalan = a.adet - a.islenen;
  if (a.devirAdedi === null || !(a.devirAdedi > 0) || kalan <= 0) return a.bitis;
  const k = Math.min(a.adet, Math.ceil(q / a.devirAdedi) * a.devirAdedi) - a.islenen;
  if (k >= kalan) return a.bitis;
  const ayar = a.islenen > 0 ? 0 : Math.max(0, a.ayarDk ?? 0);
  const calisma = Math.max(0, kesisimDk(takvim, a.baslangic, a.bitis) - ayar);
  return Math.min(a.bitis, calismaBitisi(takvim, a.baslangic, ayar + (calisma * k) / kalan) ?? a.bitis);
}
// Kullanıcı metni (4371): "<emir no>: ilk teslim (<gg.aa.yyyy>, <adet>) geç kalıyor; takvimi dağıtın".
export const ilkTeslimUyarisi = (emirNo: string, termin: string, adet: number): string =>
  `${emirNo}: ilk teslim (${termin.split('-').reverse().join('.')}, ${adet.toLocaleString('tr-TR')}) geç kalıyor; takvimi dağıtın`;

