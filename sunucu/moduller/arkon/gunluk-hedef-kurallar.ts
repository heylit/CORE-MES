import type { IsHedefi, KaynakHedefi } from '#paylasilan/sozlesme/gunluk-hedef.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { cevrimSuresiSn, uretimHedefi } from '#paylasilan/uretim-hedefi.ts';

// 4640: günlük hedef satırları saf hesaptır; servis girdileri modüllerin disari.ts'inden toplar. Sayı ortak hesaptandır
// (paylasilan/uretim-hedefi.ts), terminalin vardiya hedefiyle aynı iş için aynı sonucu verir.

export type KaynakTuru = 'makine' | 'kisi';
export interface Kaynak { tur: KaynakTuru; id: number }
export const kaynakAnahtari = (k: Kaynak): string => `${k.tur}:${String(k.id)}`;

// Plan yeri: bölünmüş işte her parça ayrı yerdir (adet parçanın gün başında kalan adedi, parcaKalanlari), bölünmemişte adet null (emrin kalanı).
export interface PlanYeri { isEmriId: number; kaynak: Kaynak; baslangic: number; bitis: number; adet: number | null }
export interface Adim {
  emirNo: string; parcaNo: string | null; parcaAd: string | null; opNo: number; opAd: string;
  durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal'; baslama: number | null;
  ayarDk: number | null; birimDk: number | null; cevrimdeParca: number; adet: number;
  // Çalıştığı yer (plan dışı çalışan işi kaynağına bağlar); bilinmiyorsa null.
  kaynak: Kaynak | null;
}
export interface KaynakBilgisi { kod: string; ad: string; istasyon: string | null; isMerkeziId: number | null }
export interface GunlukHedefGirdisi {
  tarih: string; gunBasi: number; gunSonu: number; an: number;
  makineler: ReadonlyMap<number, KaynakBilgisi>;
  kisiler: ReadonlyMap<number, KaynakBilgisi>;
  // Kaynağın o günkü çalışma aralıkları (molalar ve planlı duruşlar düşülmüş). Takvimi olmayan kaynakta null.
  takvimler: ReadonlyMap<string, readonly { baslangic: number; bitis: number }[] | null>;
  planYerleri: readonly PlanYeri[];
  adimlar: ReadonlyMap<number, Adim>;
  // Gün başına kadar ve gün içindeki iyi adet (hurda sayılmaz); sayımı olmayan iş haritada yoktur.
  oncekiIyi: ReadonlyMap<number, number>;
  gunIyi: ReadonlyMap<number, number>;
  // Gün içindeki iyi adedin makine payları: iş emri -> makine -> adet. Makineye bağlanamayan adet yoktur.
  makineIyi: ReadonlyMap<number, ReadonlyMap<number, number>>;
  // Gün başı planı: iş emri -> kaynak ve planlanan. Gün içinde plandan kalkan (biten, ertesi güne kayan) ama o gün üretilen iş plan dışı
  // sayılmaz, hedefi gün başındakidir (4953; Sapmalar'ın gün kaydıyla aynı kural).
  gunBasiPlani?: ReadonlyMap<number, readonly { kaynak: Kaynak; hedef: number | null }[]>;
  // Kişi -> o gün atandığı makineler.
  kisiMakineleri: ReadonlyMap<number, readonly number[]>;
}

export const NEDEN = {
  takvimYok: 'Vardiya tanımlı değil',
  planYok: 'Bu gün için canlı planda iş yok',
  kayitYok: 'Kayıt yok',
  gunBasindaYok: 'Gün başı planında yoktu',
} as const;

// 4987: bölünmüş işin gün başına kadar yapılan iyi adedi parçalarından düşülür. Sayım hangi makinedeyse o makinenin parçasından, önce başlayandan;
// makineye bağlanamayan, parçası olmayan makinede yapılan ya da parçasını aşan adet önce kişi parçasından, sonra başlangıç sırasıyla ötekilerden.
// `yerler` işin gün dışında kalan parçalarını da taşır: dün biten parçanın üretimi bugünkünden düşülmesin.
export function parcaKalanlari(yerler: readonly PlanYeri[], oncekiIyi: ReadonlyMap<number, number>, makineOnceki: ReadonlyMap<number, ReadonlyMap<number, number>>): PlanYeri[] {
  const sirali = yerler.map((y) => ({ ...y })).sort((a, b) => a.baslangic - b.baslangic);
  const dus = (parcalar: readonly PlanYeri[], adet: number): number => {
    let kalan = Math.max(0, adet);
    for (const p of parcalar) { const n = Math.min(kalan, p.adet ?? 0); p.adet = (p.adet ?? 0) - n; kalan -= n; }
    return kalan;
  };
  for (const id of new Set(sirali.filter((y) => y.adet !== null).map((y) => y.isEmriId))) {
    const parcalar = sirali.filter((y) => y.isEmriId === id);
    const toplam = Math.max(0, oncekiIyi.get(id) ?? 0);
    let dusulen = 0;
    for (const [m, n] of makineOnceki.get(id) ?? []) {
      const pay = Math.min(Math.max(0, n), toplam - dusulen);
      dusulen += pay - dus(parcalar.filter((p) => p.kaynak.tur === 'makine' && p.kaynak.id === m), pay);
    }
    dus([...parcalar.filter((p) => p.kaynak.tur === 'kisi'), ...parcalar.filter((p) => p.kaynak.tur === 'makine')], toplam - dusulen);
  }
  return sirali;
}

const iso = (ms: number): string => new Date(ms).toISOString();
const saat = (ms: number): string => tesisSaati(ms).slice(11);
interface Ms { baslangic: number; bitis: number }
const kes = (a: readonly Ms[], b: number, s: number): Ms[] =>
  a.flatMap((x) => { const bb = Math.max(x.baslangic, b); const ss = Math.min(x.bitis, s); return ss > bb ? [{ baslangic: bb, bitis: ss }] : []; });
const dakika = (a: readonly Ms[]): number => a.reduce((t, x) => t + (x.bitis - x.baslangic), 0) / 60000;
const cevrimSn = (a: Adim): number | null => cevrimSuresiSn(a.birimDk, a.cevrimdeParca);
const topla = (v: readonly (number | null)[]): number | null => { const s = v.filter((x): x is number => x !== null); return s.length === 0 ? null : s.reduce((t, x) => t + x, 0); };

interface IsSonucu { is: IsHedefi; planDk: number }
// gunBasi: canlı planda yeri kalmayan işin gün başındaki planı; yoksa undefined.
interface KaynakPayi { kaynak: Kaynak; yer: PlanYeri[]; gunBasi?: { hedef: number | null }; yapilan: number; kesin: number | null; planaGore: number | null; kesinNedeni: string | null }

const ayni = (a: Kaynak, b: Kaynak): boolean => a.tur === b.tur && a.id === b.id;
const gunYerleri = (g: GunlukHedefGirdisi): PlanYeri[] => g.planYerleri.filter((y) => y.bitis > g.gunBasi && y.baslangic < g.gunSonu);

// İşin bu kaynaktaki plan yerlerine göre şu ana kadar beklenen adet; hesaplanamayan yer 0 sayılır (geride denmez).
function plandanBeklenen(g: GunlukHedefGirdisi, a: Adim, isEmriId: number, p: KaynakPayi): number {
  const takvim = g.takvimler.get(kaynakAnahtari(p.kaynak)) ?? null;
  if (takvim === null) return 0;
  const onceki = g.oncekiIyi.get(isEmriId) ?? 0;
  return p.yer.reduce((t, yer) => {
    if (yer.baslangic >= g.an) return t;
    const r = uretimHedefi({
      pencereler: kes(kes(takvim, g.gunBasi, g.gunSonu), yer.baslangic, yer.bitis), baslama: Math.max(yer.baslangic, g.gunBasi),
      kalanHazirlikDk: yer.baslangic >= g.gunBasi && onceki === 0 ? a.ayarDk : 0, cevrimSn: cevrimSn(a), cevrimdeParca: a.cevrimdeParca,
      kalanAdet: yer.adet ?? Math.max(0, a.adet - onceki), an: g.an,
    });
    return t - (r.hedef === null ? 0 : r.planaGore ?? 0);
  }, 0);
}

// İşin o günkü payları, kaynak başına: iş birden çok kaynakta görünse de (bölünmüş plan, plandakinden başka makinede çalışma) yapılan ve
// kesin hedef kaynaklara paylaşılır, toplamları işin kendisini aşmaz. Yapılan sayımın makinesinden; makinesi bilinmeyen adet işin
// çalıştığı kaynağa, o bilinmiyorsa ilk yere yazılır.
function isPaylari(g: GunlukHedefGirdisi, isEmriId: number, a: Adim, yerler: readonly PlanYeri[]): KaynakPayi[] {
  const basladi = a.durum !== 'bekliyor' && a.durum !== 'iptal';
  const makinePaylari = [...(g.makineIyi.get(isEmriId) ?? [])].filter(([m, n]) => n !== 0 && g.makineler.has(m));
  const paylar: KaynakPayi[] = [];
  const pay = (k: Kaynak): KaynakPayi => {
    const olan = paylar.find((p) => ayni(p.kaynak, k));
    if (olan !== undefined) return olan;
    const yeni: KaynakPayi = { kaynak: k, yer: [], yapilan: 0, kesin: null, planaGore: null, kesinNedeni: null };
    paylar.push(yeni);
    return yeni;
  };
  for (const y of yerler) pay(y.kaynak).yer.push(y);
  if (yerler.length === 0 && (g.gunIyi.get(isEmriId) ?? 0) !== 0) for (const k of g.gunBasiPlani?.get(isEmriId) ?? []) pay(k.kaynak).gunBasi = { hedef: k.hedef };
  if (basladi && a.kaynak !== null) pay(a.kaynak);
  const toplam = g.gunIyi.get(isEmriId) ?? 0;
  const bilinen = makinePaylari.reduce((t, [, n]) => t + n, 0);
  // Düzeltmeyle eksiye düşen pay ya da toplamı aşan paylar bölünmez: adet bütün olarak tek kaynağa yazılır.
  const bolunur = bilinen <= toplam && makinePaylari.every(([, n]) => n > 0);
  if (bolunur) for (const [m, n] of makinePaylari) pay({ tur: 'makine', id: m }).yapilan += n;
  const kalanAdet = bolunur ? toplam - bilinen : toplam;
  const asil = (a.kaynak === null ? undefined : paylar.find((p) => ayni(p.kaynak, a.kaynak!))) ?? paylar[0];
  if (asil !== undefined) asil.yapilan += kalanAdet;

  // Plana göre: plandaki saatine göre şimdiye kadar beklenen adet; saati geçtiği hâlde başlamayan iş de geridedir.
  const suAn = a.durum !== 'tamam' && a.durum !== 'iptal' && g.an >= g.gunBasi && g.an < g.gunSonu;
  if (suAn) for (const p of paylar) {
    const beklenen = plandanBeklenen(g, a, isEmriId, p);
    if (beklenen > 0) p.planaGore = p.yapilan - beklenen;
  }
  if (!basladi || a.baslama === null || a.baslama >= g.gunSonu) return paylar;
  // Kesin hedef: iş başlayınca kalan vardiyadan, hazırlık dahil (bugün başladıysa ve henüz iyi parça yoksa ayar süresi düşülür). İş plan
  // yerinden başka kaynakta çalışıyorsa yalnız çalıştığı kaynakta; bölünmüş işte her yerde kendi parçasıyla.
  const onceki = g.oncekiIyi.get(isEmriId) ?? 0;
  const hazirlikDk = a.baslama >= g.gunBasi && onceki === 0 ? a.ayarDk : 0;
  const yerinde = a.kaynak === null || yerler.length === 0 || yerler.some((y) => ayni(y.kaynak, a.kaynak!));
  let emrinKalani = Math.max(0, a.adet - onceki - toplam);
  for (const p of paylar) {
    if (yerinde && yerler.length > 0 ? p.yer.length === 0 : a.kaynak !== null && !ayni(p.kaynak, a.kaynak)) { p.planaGore = null; continue; }
    const takvim = g.takvimler.get(kaynakAnahtari(p.kaynak)) ?? null;
    if (takvim === null) continue;
    const parca = p.yer.length === 0 || p.yer.some((y) => y.adet === null) ? null : p.yer.reduce((t, y) => t + (y.adet ?? 0), 0);
    const r = uretimHedefi({
      pencereler: kes(takvim, g.gunBasi, g.gunSonu), baslama: Math.max(a.baslama, g.gunBasi), kalanHazirlikDk: hazirlikDk,
      cevrimSn: cevrimSn(a), cevrimdeParca: a.cevrimdeParca, yapilan: p.yapilan,
      kalanAdet: parca === null ? emrinKalani : Math.min(emrinKalani, Math.max(0, parca - p.yapilan)),
      an: a.durum === 'calisiyor' && g.an >= g.gunBasi && g.an < g.gunSonu ? g.an : null,
    });
    if (r.hedef === null) { p.kesinNedeni = r.iletisi; continue; }
    p.kesin = r.hedef;
    // İş plandan önce başlayınca canlı plan yerini ileri alabilir: başlamasına göre geride olan plana göre önde görünmesin.
    if (r.planaGore !== null) p.planaGore = Math.min(r.planaGore, p.planaGore ?? r.planaGore);
    emrinKalani -= Math.max(0, r.hedef - p.yapilan);
  }
  return paylar;
}

type Paylar = ReadonlyMap<number, readonly KaynakPayi[]>;
function butunPaylar(g: GunlukHedefGirdisi): Paylar {
  const yerler = gunYerleri(g);
  return new Map([...g.adimlar].map(([id, a]) => [id, isPaylari(g, id, a, yerler.filter((y) => y.isEmriId === id))]));
}

// İşin bir kaynaktaki satırı: aynı kaynaktaki plan parçaları tek satırda toplanır.
function isHedefi(g: GunlukHedefGirdisi, isEmriId: number, pay: KaynakPayi): IsSonucu | null {
  const a = g.adimlar.get(isEmriId);
  if (a === undefined || a.durum === 'iptal') return null;
  const onceki = g.oncekiIyi.get(isEmriId) ?? 0;
  const pencere = g.takvimler.get(kaynakAnahtari(pay.kaynak)) ?? null;
  const planlananlar: (number | null)[] = [];
  let neden: string | null = pencere === null ? NEDEN.takvimYok : null;
  let planDk = 0;
  if (pencere !== null) {
    for (const yer of pay.yer) {
      const pp = kes(kes(pencere, g.gunBasi, g.gunSonu), yer.baslangic, yer.bitis);
      planDk += dakika(pp);
      // Hazırlık yerin başladığı gündedir; yer önceki günden sürüyorsa bugün hazırlık yoktur.
      const hazirlik = yer.baslangic >= g.gunBasi && onceki === 0 ? a.ayarDk : 0;
      const r = uretimHedefi({ pencereler: pp, baslama: Math.max(yer.baslangic, g.gunBasi), kalanHazirlikDk: hazirlik, cevrimSn: cevrimSn(a), cevrimdeParca: a.cevrimdeParca, kalanAdet: yer.adet ?? Math.max(0, a.adet - onceki) });
      if (r.hedef === null) neden = r.iletisi; else planlananlar.push(r.hedef);
    }
  }
  if (pay.gunBasi !== undefined) planlananlar.push(pay.gunBasi.hedef);
  if (pay.kesin !== null) neden = null; else if (pay.kesinNedeni !== null) neden = pay.kesinNedeni;
  const ilk = pay.yer.length === 0 ? null : Math.min(...pay.yer.map((y) => y.baslangic));
  const son = pay.yer.length === 0 ? null : Math.max(...pay.yer.map((y) => y.bitis));
  return {
    is: {
      isEmriId, emirNo: a.emirNo, parcaNo: a.parcaNo, parcaAd: a.parcaAd, opNo: a.opNo, opAd: a.opAd,
      planBaslangic: ilk === null ? null : iso(Math.max(ilk, g.gunBasi)), planBitis: son === null ? null : iso(Math.min(son, g.gunSonu)),
      durum: a.durum, baslama: a.baslama === null ? null : iso(a.baslama), planlanan: topla(planlananlar), kesin: pay.kesin, yapilan: pay.yapilan, planaGore: pay.planaGore,
      planDisi: pay.yer.length === 0 && pay.gunBasi === undefined, neden,
    },
    planDk,
  };
}

function vardiyaMetni(p: readonly { baslangic: number; bitis: number }[]): string | null {
  const ilk = p[0]; const son = p.at(-1);
  return ilk === undefined || son === undefined ? null : `${saat(ilk.baslangic)}–${saat(son.bitis)}`;
}

// `kaynaklar`: satıra işi giren kaynaklar; kişi satırında kişinin kendisi ve atandığı makineler.
function satir(g: GunlukHedefGirdisi, paylar: Paylar, k: Kaynak, b: KaynakBilgisi, kaynaklar: readonly Kaynak[], makineler: readonly string[]): KaynakHedefi {
  const takvim = g.takvimler.get(kaynakAnahtari(k)) ?? null;
  const gunPencere = takvim === null ? [] : kes(takvim, g.gunBasi, g.gunSonu);
  // İş kendi yerinin takvimiyle hesaplanır: kişi satırındaki makine işi makine satırındakiyle aynı sayıyı verir.
  const sonuclar = [...paylar].flatMap(([id, l]) => l.filter((p) => kaynaklar.some((x) => ayni(x, p.kaynak))).map((p) => isHedefi(g, id, p)))
    .filter((x): x is IsSonucu => x !== null)
    .sort((x, y) => (x.is.planBaslangic ?? x.is.baslama ?? '').localeCompare(y.is.planBaslangic ?? y.is.baslama ?? ''));
  const vardiyaDk = takvim === null ? null : dakika(gunPencere);
  const planDk = sonuclar.reduce((t, s) => t + s.planDk, 0);
  return {
    tur: k.tur, id: k.id, kod: b.kod, ad: b.ad, istasyon: b.istasyon, isMerkeziId: b.isMerkeziId,
    vardiya: takvim === null ? null : vardiyaMetni(gunPencere), vardiyaDk,
    planlanan: topla(sonuclar.map((s) => s.is.planlanan)), kesin: topla(sonuclar.map((s) => s.is.kesin)),
    yapilan: sonuclar.reduce((t, s) => t + s.is.yapilan, 0), planaGore: topla(sonuclar.map((s) => s.is.planaGore)),
    doluluk: vardiyaDk === null || vardiyaDk === 0 ? null : (planDk / vardiyaDk) * 100,
    makineler: [...makineler], isler: sonuclar.map((s) => s.is),
    neden: takvim === null ? NEDEN.takvimYok : sonuclar.length === 0 ? NEDEN.planYok : null,
  };
}

// Makine satırları bütün aktif makineler; kişi satırları planda işi ya da o gün makine ataması olan kişiler. Kişi satırına atandığı
// makinelerin işleri de girer (aynı iş makine satırında da görünür; iki görünüm toplanmaz).
export function gunlukHedefler(g: GunlukHedefGirdisi): KaynakHedefi[] {
  const paylar = butunPaylar(g);
  const makineSatirlari = [...g.makineler].map(([id, b]) => satir(g, paylar, { tur: 'makine', id }, b, [{ tur: 'makine', id }], []));
  const kisiIdleri = new Set<number>([...g.kisiMakineleri.keys(), ...g.planYerleri.filter((y) => y.kaynak.tur === 'kisi').map((y) => y.kaynak.id)]);
  const kisiSatirlari = [...kisiIdleri].flatMap((id) => {
    const b = g.kisiler.get(id);
    if (b === undefined) return [];
    const mk = (g.kisiMakineleri.get(id) ?? []).filter((m) => g.makineler.has(m));
    const kendi = { tur: 'kisi' as const, id };
    return [satir(g, paylar, kendi, b, [kendi, ...mk.map((m) => ({ tur: 'makine' as const, id: m }))], mk.map((m) => g.makineler.get(m)?.kod ?? String(m)))];
  });
  return [...makineSatirlari, ...kisiSatirlari];
}

// 4640 D5: geçmiş gün kaydı. Planlanan, plan yerinin kaynağına (bölünmüş işin aynı kaynaktaki parçaları toplanır); kesin, işin o gün
// hesaplandığı kaynağa yazılır (plan yeri varsa onun, yoksa adımın kaynağı). Kişi satırındaki makine işi ayrıca yazılmaz.
export interface GunlukHedefKaydi {
  kaynakTur: KaynakTuru;
  kaynakId: number;
  isEmriId: number;
  tur: 'planlanan' | 'kesin';
  hedef: number | null;
  neden: string | null;
}

export function kayitlariUret(g: GunlukHedefGirdisi): GunlukHedefKaydi[] {
  const planlanan: GunlukHedefKaydi[] = [];
  const kesin: GunlukHedefKaydi[] = [];
  for (const [isEmriId, l] of butunPaylar(g)) {
    const isler = l.filter((p) => (p.kaynak.tur === 'makine' ? g.makineler : g.kisiler).has(p.kaynak.id))
      .flatMap((p) => { const r = isHedefi(g, isEmriId, p); return r === null ? [] : [{ p, is: r.is }]; });
    for (const { p, is } of isler) {
      if (is.planDisi) continue;
      planlanan.push({ kaynakTur: p.kaynak.tur, kaynakId: p.kaynak.id, isEmriId, tur: 'planlanan', hedef: is.planlanan, neden: is.planlanan === null ? (is.neden ?? NEDEN.kayitYok) : null });
    }
    // Kesin iş başına tek satırdır: bölünmüş işte kaynakların toplamı, ilk kaynağa yazılır.
    const hedefli = isler.filter((x) => x.p.kesin !== null);
    const yazilan = hedefli[0] ?? isler.find((x) => x.p.kesinNedeni !== null);
    if (yazilan === undefined) continue;
    const hedef = topla(hedefli.map((x) => x.p.kesin));
    kesin.push({ kaynakTur: yazilan.p.kaynak.tur, kaynakId: yazilan.p.kaynak.id, isEmriId, tur: 'kesin', hedef, neden: hedef === null ? yazilan.p.kesinNedeni : null });
  }
  return [...planlanan, ...kesin];
}

// Geçmiş gün: planlanan ve kesin kayıttan, yapılan sayımdan. Kayıtlı olup bugünkü planda o kaynakta olmayan iş de satıra girer.
// Gün başı görüntüsü alınmışsa kaydı olmayan iş "Gün başı planında yoktu", hiç alınmamışsa "Kayıt yok" der; sayı uydurulmaz.
export function kayittanSatirlar(
  g: GunlukHedefGirdisi, satirlar: readonly KaynakHedefi[], kayitlar: readonly GunlukHedefKaydi[], gunAlindi: boolean,
): KaynakHedefi[] {
  const paylar = butunPaylar(g);
  return satirlar.map((s) => {
    const ilgili = new Set([kaynakAnahtari(s), ...(s.tur === 'kisi' ? (g.kisiMakineleri.get(s.id) ?? []).map((m) => kaynakAnahtari({ tur: 'makine', id: m })) : [])]);
    const kendi = kayitlar.filter((k) => ilgili.has(kaynakAnahtari({ tur: k.kaynakTur, id: k.kaynakId })));
    const canli = new Map<number, IsHedefi>();
    for (const i of s.isler) if (!canli.has(i.isEmriId)) canli.set(i.isEmriId, i);
    const idler = [...new Set([...kendi.map((k) => k.isEmriId), ...canli.keys()])];
    const isler = idler.flatMap((id): IsHedefi[] => {
      const plan = kendi.filter((k) => k.isEmriId === id && k.tur === 'planlanan');
      const kes = kendi.find((k) => k.isEmriId === id && k.tur === 'kesin');
      const c = canli.get(id);
      const a = g.adimlar.get(id);
      // Kişinin iki makinesinde de payı olan iş tek satırdır; yapılanı paylarının toplamıdır.
      const yapilan = (paylar.get(id) ?? []).filter((p) => ilgili.has(kaynakAnahtari(p.kaynak))).reduce((t, p) => t + p.yapilan, 0);
      if (c === undefined && (a === undefined || a.durum === 'iptal')) return [];
      const temel: IsHedefi = c ?? {
        isEmriId: id, emirNo: a!.emirNo, parcaNo: a!.parcaNo, parcaAd: a!.parcaAd, opNo: a!.opNo, opAd: a!.opAd, planBaslangic: null, planBitis: null,
        durum: a!.durum as IsHedefi['durum'], baslama: a!.baslama === null ? null : iso(a!.baslama), planlanan: null, kesin: null,
        yapilan, planaGore: null, planDisi: plan.length === 0, neden: null,
      };
      const planlanan = topla(plan.map((k) => k.hedef));
      const basladi = temel.durum !== 'bekliyor' && temel.baslama !== null && Date.parse(temel.baslama) < g.gunSonu;
      const neden = planlanan === null && plan.length > 0 ? (plan[0]!.neden ?? NEDEN.kayitYok)
        : kes !== undefined && kes.hedef === null ? kes.neden
          : plan.length === 0 && !temel.planDisi ? (gunAlindi ? NEDEN.gunBasindaYok : NEDEN.kayitYok)
            : basladi && kes === undefined ? NEDEN.kayitYok : null;
      // Gün başı kaydı olan iş, hedefi çıkmamış ya da canlı plandan sonradan kalkmış olsa da o gün plandadır.
      return [{ ...temel, planDisi: temel.planDisi && plan.length === 0, yapilan, planaGore: null, planlanan, kesin: kes?.hedef ?? null, neden }];
    });
    return {
      ...s, isler, planlanan: topla(isler.map((i) => i.planlanan)), kesin: topla(isler.map((i) => i.kesin)),
      yapilan: isler.reduce((t, i) => t + i.yapilan, 0), planaGore: null,
      neden: s.vardiya === null ? NEDEN.takvimYok : isler.length === 0 ? NEDEN.planYok : null,
    };
  });
}

// 4712: işin o günkü payları, kaynak başına: gün başı planı (kayıt) ve yapılan. Satır toplamları kayittanSatirlar ile aynıdır; haftalık
// rapor bunları iş başına toplar. Kişi satırındaki makine işi burada yinelenmez, pay işin kendi kaynağındadır.
export interface GunPayi { isEmriId: number; kaynak: Kaynak; hedef: number | null; neden: string | null; yapilan: number }
export function gunPaylari(g: GunlukHedefGirdisi, kayitlar: readonly GunlukHedefKaydi[]): GunPayi[] {
  const planlanan = kayitlar.filter((k) => k.tur === 'planlanan');
  return [...butunPaylar(g)].flatMap(([isEmriId, paylar]) => {
    if (g.adimlar.get(isEmriId)?.durum === 'iptal') return [];
    const kayit = planlanan.filter((k) => k.isEmriId === isEmriId);
    const kaynaklar = new Map<string, Kaynak>([...paylar.map((p) => p.kaynak), ...kayit.map((k) => ({ tur: k.kaynakTur, id: k.kaynakId }))].map((k) => [kaynakAnahtari(k), k]));
    return [...kaynaklar.values()].filter((k) => (k.tur === 'makine' ? g.makineler : g.kisiler).has(k.id)).flatMap((kaynak): GunPayi[] => {
      const k = kayit.find((x) => ayni({ tur: x.kaynakTur, id: x.kaynakId }, kaynak));
      const yapilan = paylar.find((p) => ayni(p.kaynak, kaynak))?.yapilan ?? 0;
      return k === undefined && yapilan === 0 ? [] : [{ isEmriId, kaynak, hedef: k?.hedef ?? null, neden: k?.neden ?? null, yapilan }];
    });
  });
}
