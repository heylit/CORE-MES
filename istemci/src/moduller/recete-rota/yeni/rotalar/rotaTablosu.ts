import {
  bekleyenBos, doluSatir, girenAnahtari, girenHucresi, hucreAnahtari, type Bekleyen, type BekleyenHucre, type BekleyenSatir,
} from './bekleyen.ts';
import {
  adimAdi, adimBirlesen, adimDali, birlesenYaz, ciktiAdaylari, ciktiEngeli, ciktiYaz, DAL_HARFLERI, dalaGecir, dalYaz, disKontroleCevir, disKontrolMu, fasonaCevir, fasonMu, hizliAdim,
  hizliCozumle, icerideMi, istasyonYaz, kontrolOperasyonuMu, muayeneOperasyonuMu, muayeneYeriYaz, operasyonYaz, sirali, sureYaz, topluSil, yeniAdim, yenidenNumarala, type Adim, type Operasyon,
} from './kurallar.ts';
import { hizliHata } from './hizliYazi.ts';
import { dalHarfleri, kalemListesi, kalemMetni, malzemeCoz, opCoz, opMetni, sayiMetni, sayiYazisi, yerCoz, yerMetni, type Cozum, type SayiSutunu, type TabloKatalogu } from './tabloCozum.ts';

// Rota tablosunun yazma kuralları (saf). Tablonun her hareketi satır satır metindir; burada adıma çevrilir. Anlaşılan değer rotaya girer, anlaşılmayan
// hücre bekler. Operasyonu anlaşılmayan satırın hiçbir hücresi yazılmaz: yoksa eski operasyon yeni süreyle kaydolurdu.

// Sahibinin sınırı (sozlesme/rota.ts AZAMI_ADIM); aşan rotanın bütün kaydını sahibi reddeder.
export const AZAMI_ADIM = 60;
const AZAMI_GIREN = 30;
const AZAMI_YAN = 10;
const GIREN_DOLU = `Bir adımda en çok ${String(AZAMI_GIREN)} giren olur`;

export const YAZILIR_SUTUNLAR = ['op', 'yer', 'haz', 'isl', 'deg', 'gun', 'fire', 'giren', 'cikti', 'yan', 'dal', 'birlesen'] as const;
export type YazilirSutun = (typeof YAZILIR_SUTUNLAR)[number];
export const GIREN_SUTUNLARI: readonly string[] = ['giren', 'adet', 'fire'];
const yazilirMi = (s: string): s is YazilirSutun => (YAZILIR_SUTUNLAR as readonly string[]).includes(s);

export type SatirHedefi =
  | { tur: 'adim'; adimId: string }
  | { tur: 'giren'; adimId: string; giren: string }
  | { tur: 'bekleyen'; kimlik: string }
  // Yeni satır rotanın sonuna girer; `sonraId` verilirse o adımın ya da bekleyen satırın ardına.
  | { tur: 'yeni'; kimlik: string; sonraId?: string | null }
  | { tur: 'yeniGiren'; kimlik: string; adimId: string };
export type Metinler = Readonly<Record<string, string>>;
// ayni: aynı harekette yazılmak istenen ama hücrede zaten duran metinler. Operasyon değişince süreler katalogdan geldiği için yeniden yazılır.
export interface SatirYazisi { hedef: SatirHedefi; hucreler: Metinler; ayni?: Metinler }
// Tabloya yazılan bir satırın kaydı. Kayıt sürüm çakışmasıyla düşerse kişinin yazdığı buradan yeniden uygulanır: sıraya ya da OP numarasına göre değil
// (sunucu her kayıtta yeniden dizer), eski ve güncel rotada tek olan operasyona göre.
export interface TabloYazisi {
  // 'yeni': tablonun eklediği satır (çözülmüş ya da bekleyen).
  tur: 'adim' | 'giren' | 'yeni';
  // Yazıldığı andaki adım; yeni satırda satırın kendi kimliği.
  adimId: string;
  yer: AdimYeri;
  // Girende hangi malzemenin satırı; yeni girende null.
  giren: string | null;
  // Yeni girende tablo satırının kimliği.
  girenSatiri: string | null;
  // Yeni satırın ardına girdiği adım; null: rotanın başı.
  capa: { adimId: string; yer: AdimYeri } | null;
  // Operasyon yazıldıysa hücrede zaten duran metinler de (SatirYazisi.ayni): yeniden uygulanınca süreler yine katalogdan gelir.
  hucreler: Readonly<Record<string, string>>;
  elle: boolean;
  silme?: true;
}
// tek: aynı operasyon rotada bir kez geçiyordu; birden çoksa hangisi olduğu sonradan söylenemez.
export interface AdimYeri { opId: string; ad: string; tek: boolean; baslik: string }

export const adimYeri = (adimlar: readonly Adim[], a: Adim, baslik: string): AdimYeri =>
  ({ opId: a.opId, ad: a.name, tek: ayniAdimlar(adimlar, a.opId, a.name).length === 1, baslik });
export const ayniAdimlar = (adimlar: readonly Adim[], opId: string, ad: string): Adim[] => adimlar.filter((x) => x.opId === opId && x.name === ad);

export interface ParcaHali { adimlar: readonly Adim[]; bekleyen: Bekleyen }
export interface Atlanan { baslik: string; sutun: string; metin: string; neden: string }
export interface ParcaSonucu { adimlar: Adim[]; bekleyen: Bekleyen; yazilar: TabloYazisi[]; atlanan: Atlanan[] }
// elle: kişi hücreye kendisi yazdı. Yapıştırma ve doldurma dışarıdaki işi (fason, dış kontrol) içeri almaz.
export interface YazmaBicimi { elle: boolean; silme?: boolean }

type Oge = { adim: Adim } | { satir: BekleyenSatir };
const ogeKimligi = (o: Oge): string => ('adim' in o ? o.adim.id : o.satir.kimlik);

// Adımlar ile bekleyen satırların tablodaki ortak sırası.
export function diziKur(hal: ParcaHali): Oge[] {
  const bekleyen = (sonraId: string | null): Oge[] => hal.bekleyen.satirlar.filter((s) => s.tur === 'adim' && s.sonraId === sonraId).map((satir) => ({ satir }));
  return [...bekleyen(null), ...sirali(hal.adimlar).flatMap((adim) => [{ adim }, ...bekleyen(adim.id)])];
}
function diziAyir(dizi: readonly Oge[]): { adimlar: Adim[]; satirlar: BekleyenSatir[] } {
  const adimlar: Adim[] = [];
  const satirlar: BekleyenSatir[] = [];
  for (const o of dizi) if ('adim' in o) adimlar.push(o.adim); else satirlar.push({ ...o.satir, sonraId: adimlar.at(-1)?.id ?? null });
  return { adimlar, satirlar };
}

/* ---------------- tek alan ---------------- */

type AlanSonucu = { adim: Adim } | { hata: string } | { atla: string };
interface AlanOrtami { k: TabloKatalogu; urunId: string; liste: () => Adim[]; bicim: YazmaBicimi }
const DISARIDA = 'dışarıda yapılan adımda süre yok';
const ICERIDE = 'atölyede yapılan adımda termin günü yok';

function yerYaz(a: Adim, metin: string, o: AlanOrtami): AlanSonucu {
  const op = o.k.op.get(a.opId);
  if (metin === '') return disKontrolMu(a) ? { atla: 'dış kontrolün yeri boşaltılmaz' } : { adim: fasonMu(a) ? fasonaCevir(a, null, op, true) : istasyonYaz(a, null) };
  const s = yerCoz(o.k, metin);
  if ('neden' in s) return { hata: s.neden };
  const yer = s.deger;
  if (yer.tur === 'firma' || yer.tur === 'fason') return { adim: fasonaCevir(a, yer.tur === 'firma' ? yer.id : null, op, true) };
  if (yer.tur === 'firmada') return muayeneOperasyonuMu(op) ? { adim: muayeneYeriYaz(a, op, 'firmada') } : { hata: 'Firmada muayene yalnız kaynağında muayene operasyonunda seçilir' };
  if (yer.tur === 'disKontrol') return disKontrolMu(a) ? { adim: a } : kontrolOperasyonuMu(op) || muayeneOperasyonuMu(op) ? { adim: disKontroleCevir(a, op, true) } : { hata: 'Dış kontrol yalnız kontrol operasyonunda seçilir' };
  const bizde = (x: Adim): Adim => (muayeneOperasyonuMu(op) ? muayeneYeriYaz(x, op, 'bizde') : x);
  if (icerideMi(a)) return { adim: istasyonYaz(bizde(a), yer.id) };
  if (!o.bicim.elle) return { hata: `${fasonMu(a) ? 'Adım fasonda' : 'Adım dış kontrolde'}; içeri almak için istasyonu hücreye elle yaz` };
  return { adim: istasyonYaz(bizde(fasonMu(a) ? fasonaCevir(a, null, op, false) : disKontroleCevir(a, op, false)), yer.id) };
}

function sayiYaz(a: Adim, sutun: SayiSutunu, metin: string): AlanSonucu {
  const disarida = !icerideMi(a);
  if (sutun !== 'fire' && (sutun === 'gun') !== disarida) return { atla: disarida ? DISARIDA : ICERIDE };
  const s = sayiYazisi(sutun, metin);
  if ('neden' in s) return { hata: s.neden };
  if (sutun === 'gun') return { adim: { ...a, terminGun: s.deger } };
  if (sutun === 'fire') return { adim: { ...a, rejectPct: s.deger ?? 0 } };
  return { adim: sureYaz(a, sutun === 'haz' ? 'setup' : sutun === 'isl' ? 'proc' : 'chg', s.deger) };
}

function ciktiAlani(a: Adim, metin: string, o: AlanOrtami): AlanSonucu {
  if (metin === '') return { adim: ciktiYaz(a, null) };
  const s = malzemeCoz(o.k, metin, o.urunId, false);
  if ('neden' in s) return { hata: s.neden };
  const l = o.liste();
  if (l.at(-1)?.id === a.id) return { hata: 'Son adımın çıktısı ürünün kendisidir' };
  if (ciktiAdaylari([s.deger], '', o.urunId, l, a.id).length === 0) return { hata: 'Bu kart çıktı olamaz: yarı mamul ya da mamul olmalı, rotada giren ya da başka adımın çıktısı olmamalı' };
  const engel = ciktiEngeli(s.deger, o.k.rotali);
  return engel === null ? { adim: ciktiYaz(a, s.deger.id) } : { hata: engel };
}

function alanYaz(a: Adim, sutun: YazilirSutun, metin: string, o: AlanOrtami): AlanSonucu {
  switch (sutun) {
    case 'op': return { atla: 'operasyon boş bırakılmaz' };
    case 'yer': return yerYaz(a, metin, o);
    case 'haz': case 'isl': case 'deg': case 'gun': case 'fire': return sayiYaz(a, sutun, metin);
    case 'cikti': return ciktiAlani(a, metin, o);
    case 'giren': {
      const s = kalemListesi(o.k, metin, o.urunId, true);
      return 'neden' in s ? { hata: s.neden } : s.deger.length > AZAMI_GIREN ? { hata: GIREN_DOLU } : { adim: { ...a, ins: s.deger.map((x) => ({ scrap: 0, ...a.ins.find((y) => y.itemId === x.itemId), ...x })) } };
    }
    case 'yan': {
      const s = kalemListesi(o.k, metin, o.urunId, false);
      return 'neden' in s ? { hata: s.neden } : s.deger.length > AZAMI_YAN ? { hata: `Bir adımda en çok ${String(AZAMI_YAN)} yan ürün olur` } : { adim: { ...a, outs: s.deger.map((x) => ({ ...x, kind: 'yan' as const })) } };
    }
    case 'dal': {
      const s = dalHarfleri(metin, DAL_HARFLERI);
      if ('neden' in s) return { hata: s.neden };
      return s.deger.length > 1 ? { hata: 'Adım tek dalda olur' } : { adim: dalaGecir(o.liste(), a, s.deger[0] ?? null) };
    }
    case 'birlesen': {
      const s = dalHarfleri(metin, DAL_HARFLERI);
      if ('neden' in s) return { hata: s.neden };
      return s.deger.includes(adimDali(a) ?? '') ? { hata: 'Adım kendi dalıyla birleşmez' } : { adim: s.deger.reduce<Adim>((b, d) => birlesenYaz(b, d, true), { ...a, birlesen: [] }) };
    }
  }
}

/* ---------------- satır ---------------- */

type SatirBekleyenleri = Record<string, Omit<BekleyenHucre, 'opId'>>;
const OP_BEKLER = 'Operasyon düzelince yazılır';
const YER_BEKLER = 'İstasyon düzelince yazılır';
const SURE_SUTUNLARI: ReadonlySet<string> = new Set(['haz', 'isl', 'deg', 'gun']);

// Var olan adımın satırı. Sıra sabittir (operasyon, yer, sonra ötekiler): sütunların yapıştırılan sırası sonucu değiştirmez.
function adimSatiri(ilk: Adim, eski: SatirBekleyenleri, yazi: { hucreler: Metinler; ayni: Metinler }, o: AlanOrtami, atla: (sutun: string, metin: string, neden: string) => void): { adim: Adim; bekleyen: SatirBekleyenleri } {
  let a = ilk;
  const bekleyen: SatirBekleyenleri = { ...eski };
  let girdi: Record<string, string> = { ...yazi.hucreler };
  if (girdi.op === '') {
    if (bekleyen.op) {
      // Hatalı operasyon silinince satır eski hâline döner; onu bekleyenler de bırakılır, yoksa eski operasyona yazılırdı.
      for (const [s, h] of Object.entries(bekleyen)) if (s === 'op' || h.neden === OP_BEKLER) delete bekleyen[s];
    } else if (!o.bicim.silme) atla('op', '', 'operasyon boş bırakılmaz, satırı sil');
    delete girdi.op;
  }
  const opMetin = girdi.op ?? bekleyen.op?.metin;
  delete girdi.op;
  if (opMetin !== undefined) {
    const s = opCoz(o.k, opMetin);
    if ('neden' in s) {
      bekleyen.op = { metin: opMetin, neden: s.neden, hatali: true };
      for (const [sutun, metin] of Object.entries({ ...yazi.ayni, ...girdi })) if (sutun !== 'op') bekleyen[sutun] = { metin, neden: OP_BEKLER, hatali: false };
      return { adim: a, bekleyen };
    }
    delete bekleyen.op;
    if (s.deger.id !== a.opId) { a = operasyonYaz(a, s.deger); girdi = { ...yazi.ayni, ...girdi }; delete girdi.op; }
  }
  // Operasyonu ya da yeri bekleyenler yeniden denenir; yeni yazılan önceliklidir.
  const bekleyenler = Object.fromEntries(Object.entries(bekleyen).filter(([, h]) => !h.hatali).map(([s, h]) => [s, h.metin]));
  girdi = { ...bekleyenler, ...girdi };
  for (const sutun of YAZILIR_SUTUNLAR) {
    const metin = girdi[sutun];
    if (metin === undefined || sutun === 'op') continue;
    delete bekleyen[sutun];
    // Hücrede duran metin yeniden yazılınca adımın yazılmamış alanları (taşımadığı dal, hazırlık bölümü) doldurulmaz: boşuna taslak açılmaz.
    // 5526: yeri seçilmemiş muayenede aynı istasyonu yeniden yazmak "Bizde" demektir.
    if (metin === adimMetni(o.k, a, sutun) && !(sutun === 'yer' && metin !== '' && muayeneOperasyonuMu(o.k.op.get(a.opId)) && (a.muayene?.yer ?? null) === null)) continue;
    const s = alanYaz(a, sutun, metin.trim(), o);
    if ('adim' in s) a = s.adim;
    else if ('hata' in s) bekleyen[sutun] = { metin, neden: s.hata, hatali: true };
    else if (bekleyen.yer && SURE_SUTUNLARI.has(sutun)) bekleyen[sutun] = { metin, neden: YER_BEKLER, hatali: false };
    else if (metin !== '') atla(sutun, metin, s.atla);
  }
  return { adim: a, bekleyen };
}

// Yeni satırın operasyonu: kod, ad ya da tek hücrede süresiyle ("FRZ 30 5", "ISI fason 5").
function yeniSatirOperasyonu(k: TabloKatalogu, metin: string, kimlik: string): Cozum<Adim> {
  const s = opCoz(k, metin);
  if ('deger' in s) return { deger: yeniAdim(s.deger, kimlik) };
  const y = hizliCozumle(metin);
  if (!y.fason && y.sayilar.length === 0) return s;
  const op: Cozum<Operasyon> = opCoz(k, y.aranan);
  if ('neden' in op) return op;
  const hata = hizliHata(metin, y, 1);
  return hata === null ? { deger: hizliAdim(op.deger, y, kimlik) } : { neden: hata };
}

/* ---------------- parça ---------------- */

export function parcayaYaz(k: TabloKatalogu, urunId: string, hal: ParcaHali, satirlar: readonly SatirYazisi[], bicim: YazmaBicimi): ParcaSonucu {
  const dizi = diziKur(hal);
  let girenler = hal.bekleyen.satirlar.filter((s) => s.tur === 'giren');
  const hucreler: Record<string, BekleyenHucre> = { ...hal.bekleyen.hucreler };
  const yazilar: TabloYazisi[] = [];
  const atlanan: Atlanan[] = [];
  let eklendi = false;
  const ciktiHatali = new Map<string, string>();
  const adimlar = () => dizi.flatMap((x) => ('adim' in x ? [x.adim] : []));
  const ortam: AlanOrtami = { k, urunId, liste: adimlar, bicim };
  const baslik = (a: Adim) => `${adimAdi(a)} ${a.name}`.trim();
  const yeri = (a: Adim): AdimYeri => adimYeri(adimlar(), a, baslik(a));
  const siradaki = (id: string) => dizi.findIndex((x) => ogeKimligi(x) === id);

  const adimaYaz = (i: number, yazi: SatirYazisi) => {
    const x = dizi[i];
    if (!x || !('adim' in x)) return;
    const on = `${x.adim.id}|`;
    const eski: SatirBekleyenleri = {};
    for (const [anahtar, { metin, neden, hatali }] of Object.entries(hucreler)) {
      const sutun = anahtar.startsWith(on) ? anahtar.slice(on.length) : '';
      if (yazilirMi(sutun)) { eski[sutun] = { metin, neden, hatali }; delete hucreler[anahtar]; }
    }
    const s = adimSatiri(x.adim, eski, { hucreler: yazi.hucreler, ayni: yazi.ayni ?? {} }, ortam, (sutun, metin, neden) => { atlanan.push({ baslik: baslik(x.adim), sutun, metin, neden }); });
    dizi[i] = { adim: s.adim };
    if (yazi.hucreler.cikti !== undefined && s.bekleyen.cikti?.hatali) ciktiHatali.set(s.adim.id, yazi.hucreler.cikti);
    for (const [sutun, h] of Object.entries(s.bekleyen)) hucreler[hucreAnahtari(s.adim.id, sutun)] = { ...h, opId: s.adim.opId };
    for (const [anahtar, h] of Object.entries(hucreler)) if (anahtar.startsWith(on)) hucreler[anahtar] = { ...h, opId: s.adim.opId };
  };

  const satiriDene = (i: number) => {
    const x = dizi[i];
    if (!x || !('satir' in x)) return;
    const h = x.satir.hucreler;
    const bekle = (op: { neden: string } | null) => {
      dizi[i] = { satir: { ...x.satir, hucreler: Object.fromEntries(Object.entries(h).map(([s, { metin }]) => [s, s === 'op' && op ? { metin, neden: op.neden, hatali: true } : { metin, neden: OP_BEKLER, hatali: false }])) } };
    };
    const opMetin = h.op?.metin ?? '';
    if (opMetin === '') { bekle(null); return; }
    if (adimlar().length >= AZAMI_ADIM) { bekle({ neden: `Rotada en çok ${String(AZAMI_ADIM)} adım olur` }); return; }
    const s = yeniSatirOperasyonu(k, opMetin, x.satir.kimlik);
    if ('neden' in s) { bekle(s); return; }
    // Dalın ortasına giren satır o dalda kalır; dal sütunu yazılıysa o geçerlidir.
    const [once, sonra] = [dizi.slice(0, i).reverse().find((y) => 'adim' in y), dizi.slice(i + 1).find((y) => 'adim' in y)];
    const dal = once && sonra && 'adim' in once && 'adim' in sonra && adimDali(once.adim) === adimDali(sonra.adim) ? adimDali(once.adim) : null;
    dizi[i] = { adim: dal === null ? s.deger : { ...dalYaz(s.deger, dal), ...(once && 'adim' in once && once.adim.adetCarpani != null ? { adetCarpani: once.adim.adetCarpani } : {}) } };
    eklendi = true;
    const oteki = Object.fromEntries(Object.entries(h).filter(([sutun]) => sutun !== 'op').map(([sutun, v]) => [sutun, v.metin]));
    adimaYaz(i, { hedef: { tur: 'adim', adimId: x.satir.kimlik }, hucreler: oteki });
  };

  const girenSatiriDene = (s: BekleyenSatir) => {
    const i = siradaki(s.sonraId ?? '');
    const x = dizi[i];
    if (!x || !('adim' in x)) return;
    const a = x.adim;
    const h = s.hucreler;
    const kart = malzemeCoz(k, h.giren?.metin ?? '', urunId, true);
    const adet = h.adet === undefined ? { deger: 1 } : sayiYazisi('adet', h.adet.metin);
    const fire = sayiYazisi('fire', h.fire?.metin ?? '');
    const tekrar = 'deger' in kart && a.ins.some((g) => g.itemId === kart.deger.id) ? { neden: `${kart.deger.code} bu adımda zaten giren` } : a.ins.length >= AZAMI_GIREN ? { neden: GIREN_DOLU } : null;
    if ('deger' in kart && tekrar === null && 'deger' in adet && 'deger' in fire) {
      dizi[i] = { adim: { ...a, ins: [...a.ins, { itemId: kart.deger.id, qty: adet.deger ?? 1, scrap: fire.deger ?? 0 }] } };
      girenler = girenler.filter((y) => y.kimlik !== s.kimlik);
      return;
    }
    const neden: Record<string, Cozum<unknown> | null> = { giren: tekrar ?? kart, adet, fire };
    const yeni = { ...s, hucreler: Object.fromEntries(Object.entries(h).map(([sutun, { metin }]) => { const n = neden[sutun]; return [sutun, n && 'neden' in n ? { metin, neden: n.neden, hatali: true } : { metin, neden: 'Satır tamamlanınca eklenir', hatali: false }]; })) };
    girenler = girenler.some((y) => y.kimlik === s.kimlik) ? girenler.map((y) => (y.kimlik === s.kimlik ? yeni : y)) : [...girenler, yeni];
  };

  const gireneYaz = (adimId: string, giren: string, yazilan: Metinler) => {
    const i = siradaki(adimId);
    const x = dizi[i];
    if (!x || !('adim' in x)) return;
    const j = x.adim.ins.findIndex((_, n) => girenAnahtari(x.adim.ins, n) === giren);
    const g = x.adim.ins[j];
    if (!g) return;
    let yeni = g;
    const beklet = (sutun: string, metin: string, neden: string) => { hucreler[girenHucresi(adimId, giren, sutun)] = { metin, neden, hatali: true, opId: x.adim.opId }; };
    for (const sutun of GIREN_SUTUNLARI) {
      const metin = yazilan[sutun]?.trim();
      if (metin === undefined) continue;
      delete hucreler[girenHucresi(adimId, giren, sutun)];
      if (sutun === 'giren') {
        if (metin === '') { if (!bicim.silme) atlanan.push({ baslik: baslik(x.adim), sutun, metin, neden: 'giren boş bırakılmaz, satırı sil' }); continue; }
        const s = malzemeCoz(k, metin, urunId, true);
        if ('neden' in s) beklet(sutun, metin, s.neden);
        else if (x.adim.ins.some((y, n) => n !== j && y.itemId === s.deger.id)) beklet(sutun, metin, `${s.deger.code} bu adımda zaten giren`);
        else yeni = { ...yeni, itemId: s.deger.id };
        continue;
      }
      // Boşaltılan miktar 1'e ya da sıfıra çevrilmez: silmede olduğu gibi kalır.
      if (sutun === 'adet' && metin === '' && bicim.silme) continue;
      const s = sayiYazisi(sutun as SayiSutunu, metin);
      if ('neden' in s) beklet(sutun, metin, s.neden); else yeni = sutun === 'adet' ? { ...yeni, qty: s.deger ?? yeni.qty } : { ...yeni, scrap: s.deger ?? 0 };
    }
    const ins = x.adim.ins.map((y, n) => (n === j ? yeni : y));
    dizi[i] = { adim: { ...x.adim, ins } };
    const ad = girenAnahtari(ins, j);
    if (ad === giren) return;
    for (const sutun of GIREN_SUTUNLARI) {
      const h = hucreler[girenHucresi(adimId, giren, sutun)];
      if (h) { delete hucreler[girenHucresi(adimId, giren, sutun)]; hucreler[girenHucresi(adimId, ad, sutun)] = h; }
    }
  };

  const satiraKat = (s: BekleyenSatir, yazilan: Metinler): BekleyenSatir => {
    const h: Record<string, Omit<BekleyenHucre, 'opId'>> = { ...s.hucreler };
    for (const [sutun, metin] of Object.entries(yazilan)) if (metin.trim() === '') delete h[sutun]; else h[sutun] = { metin, neden: OP_BEKLER, hatali: false };
    return { ...s, hucreler: h };
  };
  const capasi = (i: number): TabloYazisi['capa'] => {
    const once = dizi.slice(0, i).reverse().find((y) => 'adim' in y);
    return once && 'adim' in once ? { adimId: once.adim.id, yer: yeri(once.adim) } : null;
  };
  const BOS_YER: AdimYeri = { opId: '', ad: '', tek: false, baslik: 'Yeni satır' };

  for (const yazi of satirlar) {
    const { hedef: h, hucreler: yazilan } = yazi;
    const kaydet = (tur: TabloYazisi['tur'], adimId: string, yer: AdimYeri, ek: Partial<Pick<TabloYazisi, 'giren' | 'girenSatiri' | 'capa'>> = {}) => { yazilar.push({ tur, adimId, yer, giren: null, girenSatiri: null, capa: null, ...ek, hucreler: 'op' in yazilan ? { ...yazi.ayni, ...yazilan } : yazilan, elle: bicim.elle, ...(bicim.silme ? { silme: true as const } : {}) }); };
    if (h.tur === 'adim') {
      const i = siradaki(h.adimId);
      const x = dizi[i];
      if (!x || !('adim' in x)) continue;
      kaydet('adim', h.adimId, yeri(x.adim));
      adimaYaz(i, yazi);
      continue;
    }
    if (h.tur === 'giren' || h.tur === 'yeniGiren') {
      const x = dizi[siradaki(h.adimId)];
      if (!x || !('adim' in x)) continue;
      kaydet('giren', h.adimId, yeri(x.adim), h.tur === 'giren' ? { giren: h.giren } : { girenSatiri: h.kimlik });
      if (h.tur === 'giren') gireneYaz(h.adimId, h.giren, yazilan); else girenSatiriDene(satiraKat({ kimlik: h.kimlik, tur: 'giren', sonraId: h.adimId, hucreler: {} }, yazilan));
      continue;
    }
    if (h.tur === 'bekleyen') {
      const g = girenler.find((s) => s.kimlik === h.kimlik);
      if (g) {
        const x = dizi[siradaki(g.sonraId ?? '')];
        if (x && 'adim' in x) kaydet('giren', x.adim.id, yeri(x.adim), { girenSatiri: g.kimlik });
        girenSatiriDene(satiraKat(g, yazilan));
        continue;
      }
    }
    let i = siradaki(h.kimlik);
    if (i < 0) {
      const sonra = h.tur === 'yeni' ? h.sonraId : undefined;
      i = sonra === undefined ? dizi.length : sonra === null ? 0 : siradaki(sonra) + 1;
      if (i === 0 && sonra) i = dizi.length;
      dizi.splice(i, 0, { satir: { kimlik: h.kimlik, tur: 'adim', sonraId: null, hucreler: {} } });
    }
    const x = dizi[i];
    if (!x) continue;
    if ('adim' in x) { kaydet('adim', x.adim.id, yeri(x.adim)); adimaYaz(i, yazi); continue; }
    kaydet('yeni', h.kimlik, BOS_YER, { capa: capasi(i) });
    dizi[i] = { satir: satiraKat(x.satir, yazilan) };
    satiriDene(i);
  }
  // Çıktının denetimi rotanın bütününe bakar: satır, ardındakiler daha yazılmadan son adım görünür.
  for (const [adimId, cikti] of ciktiHatali) adimaYaz(siradaki(adimId), { hedef: { tur: 'adim', adimId }, hucreler: { cikti } });
  return { ...toparla(hal, dizi, girenler, hucreler, eklendi), yazilar, atlanan };
}

// Sıra değişmediyse numaralar ve listenin kendisi olduğu gibi kalır: içeriği aynı rota kayıt doğurmaz.
function toparla(hal: ParcaHali, dizi: readonly Oge[], girenler: readonly BekleyenSatir[], hucreler: Record<string, BekleyenHucre>, eklendi: boolean): ParcaHali & { adimlar: Adim[] } {
  const { adimlar: sira, satirlar } = diziAyir(dizi);
  const yeni = new Map(sira.map((a) => [a.id, a]));
  const adimlar = eklendi ? yenidenNumarala(sira) : hal.adimlar.map((a) => yeni.get(a.id) ?? a);
  // Girenlerin tamamı metinle yazılınca kalkan girenin bekleyen hücresi de kalkar.
  const duran = Object.entries(hucreler).filter(([anahtar]) => {
    const p = anahtar.indexOf('|g:');
    if (p < 0) return true;
    const a = yeni.get(anahtar.slice(0, p));
    return a !== undefined && a.ins.some((_, i) => anahtar.startsWith(`${a.id}|g:${girenAnahtari(a.ins, i)}|`));
  });
  return { adimlar, bekleyen: { hucreler: Object.fromEntries(duran), satirlar: [...satirlar, ...girenler] } };
}

/* ---------------- satır işlemleri ---------------- */

const DEGISMEDI = { yazilar: [], atlanan: [] };

export function satirEkle(hal: ParcaHali, sonraKimlik: string | null, kimlik: string): ParcaSonucu {
  const dizi = diziKur(hal);
  const i = sonraKimlik === null ? 0 : dizi.findIndex((x) => ogeKimligi(x) === sonraKimlik) + 1;
  dizi.splice(sonraKimlik !== null && i === 0 ? dizi.length : i, 0, { satir: { kimlik, tur: 'adim', sonraId: null, hucreler: {} } });
  return { adimlar: [...hal.adimlar], bekleyen: { hucreler: hal.bekleyen.hucreler, satirlar: [...diziAyir(dizi).satirlar, ...hal.bekleyen.satirlar.filter((s) => s.tur === 'giren')] }, ...DEGISMEDI };
}

export interface SilinecekSatirlar { adimlar: ReadonlySet<string>; bekleyen: ReadonlySet<string>; girenler: readonly { adimId: string; giren: string }[] }
export function satirSil(hal: ParcaHali, g: SilinecekSatirlar): ParcaSonucu {
  const dizi = diziKur(hal).filter((x) => ('adim' in x ? !g.adimlar.has(x.adim.id) : !g.bekleyen.has(x.satir.kimlik)));
  const kalan = (a: Adim): Adim => {
    const silinen = new Set(g.girenler.flatMap((y) => (y.adimId === a.id ? [y.giren] : [])));
    return silinen.size === 0 ? a : { ...a, ins: a.ins.filter((_, i) => !silinen.has(girenAnahtari(a.ins, i))) };
  };
  const adimlar = hal.adimlar.map(kalan);
  const { satirlar } = diziAyir(dizi);
  const girenler = hal.bekleyen.satirlar.filter((s) => s.tur === 'giren' && !g.bekleyen.has(s.kimlik) && !g.adimlar.has(s.sonraId ?? ''));
  const hucreler = Object.fromEntries(Object.entries(hal.bekleyen.hucreler).filter(([anahtar]) => {
    const id = anahtar.slice(0, anahtar.indexOf('|'));
    return !g.adimlar.has(id) && !g.girenler.some((y) => anahtar.startsWith(`${y.adimId}|g:${y.giren}|`));
  }));
  return { adimlar: g.adimlar.size === 0 ? adimlar : topluSil(adimlar, g.adimlar), bekleyen: { hucreler, satirlar: [...satirlar, ...girenler] }, ...DEGISMEDI };
}

// Kopyalar seçimin ardına, seçimin sırasıyla girer. Numara ve çıktı kartı tek adıma aittir, birleşme yeri de ilk adımda kalır.
export function satirCogalt(hal: ParcaHali, kimlikler: readonly string[], yeniKimlik: () => string): ParcaSonucu & { yeniler: string[]; sigmayan: number } {
  const dizi = diziKur(hal);
  const secili = dizi.filter((x) => kimlikler.includes(ogeKimligi(x)));
  const yer = hal.adimlar.length;
  let sigmayan = 0;
  let n = 0;
  const kopyalar = secili.flatMap((x): Oge[] => {
    if ('satir' in x) return [{ satir: { ...x.satir, kimlik: yeniKimlik() } }];
    if (yer + n >= AZAMI_ADIM) { sigmayan++; return []; }
    n++;
    const { operasyonId: _o, sartnameKaynagi: _s, ...a } = x.adim;
    return [{ adim: { ...a, id: yeniKimlik(), opNo: null, birlesen: [], ...(a.ciktiId === undefined ? {} : { ciktiId: null }) } }];
  });
  const son = secili.at(-1);
  if (son) dizi.splice(dizi.indexOf(son) + 1, 0, ...kopyalar);
  const s = toparla(hal, dizi, hal.bekleyen.satirlar.filter((y) => y.tur === 'giren'), { ...hal.bekleyen.hucreler }, n > 0);
  return { ...s, ...DEGISMEDI, yeniler: kopyalar.map(ogeKimligi), sigmayan };
}

/* ---------------- tablo satırları ---------------- */

export type TabloSatiri = { urunId: string; anahtar: string } & (
  | { tur: 'parca' }
  | { tur: 'adim'; adim: Adim }
  | { tur: 'giren'; adim: Adim; giren: string; sira: number }
  | { tur: 'bekleyen'; satir: BekleyenSatir }
  | { tur: 'bekleyenGiren'; adim: Adim; satir: BekleyenSatir }
  | { tur: 'yeni'; kimlik: string }
  | { tur: 'yeniGiren'; adim: Adim; kimlik: string });

export interface TabloParcasi {
  urunId: string;
  hal: ParcaHali;
  yazilir: boolean;
  // Kayıttan sonra da değişmeyen satır adı.
  satirKimligi: (adimId: string) => string;
  // Boş satırın, yazılınca adımın olacak kimliği. `yer`: parçanın sonu ya da girenleri açık adım.
  bosKimlik: (yer: string) => string;
}
export const satirAnahtari = (urunId: string, satir: string): string => `${urunId}|${satir}`;

export function tabloSatirlari(parcalar: readonly TabloParcasi[], girenleriAcik: (urunId: string, satirKimligi: string) => boolean): TabloSatiri[] {
  return parcalar.flatMap(({ urunId, hal, yazilir, satirKimligi, bosKimlik }): TabloSatiri[] => {
    const satir = (x: Oge): TabloSatiri[] => {
      if ('satir' in x) return [{ tur: 'bekleyen', urunId, satir: x.satir, anahtar: satirAnahtari(urunId, x.satir.kimlik) }];
      const { adim } = x;
      const sk = satirKimligi(adim.id);
      const anahtar = satirAnahtari(urunId, sk);
      if (!girenleriAcik(urunId, sk)) return [{ tur: 'adim', urunId, adim, anahtar }];
      const kimlik = bosKimlik(sk);
      return [
        { tur: 'adim', urunId, adim, anahtar },
        ...adim.ins.map((_, sira): TabloSatiri => { const giren = girenAnahtari(adim.ins, sira); return { tur: 'giren', urunId, adim, giren, sira, anahtar: `${anahtar}|${giren}` }; }),
        ...hal.bekleyen.satirlar.filter((s) => s.tur === 'giren' && s.sonraId === adim.id).map((s): TabloSatiri => ({ tur: 'bekleyenGiren', urunId, adim, satir: s, anahtar: `${anahtar}|${s.kimlik}` })),
        ...(yazilir ? [{ tur: 'yeniGiren' as const, urunId, adim, kimlik, anahtar: `${anahtar}|${kimlik}` }] : []),
      ];
    };
    const son = bosKimlik('');
    return [
      { tur: 'parca', urunId, anahtar: satirAnahtari(urunId, '') },
      ...diziKur(hal).flatMap(satir),
      ...(yazilir && hal.adimlar.length < AZAMI_ADIM ? [{ tur: 'yeni' as const, urunId, kimlik: son, anahtar: satirAnahtari(urunId, son) }] : []),
    ];
  });
}
// Yapıştırma parçanın adımları ile bir adımın girenlerini birbirine karıştırmaz.
export const satirGrubu = (t: TabloSatiri): string => (t.tur === 'giren' || t.tur === 'bekleyenGiren' || t.tur === 'yeniGiren' ? `${t.urunId}|${t.adim.id}|g` : t.urunId);

export function satirHedefi(t: TabloSatiri): SatirHedefi | null {
  switch (t.tur) {
    case 'parca': return null;
    case 'adim': return { tur: 'adim', adimId: t.adim.id };
    case 'giren': return { tur: 'giren', adimId: t.adim.id, giren: t.giren };
    case 'bekleyen': case 'bekleyenGiren': return { tur: 'bekleyen', kimlik: t.satir.kimlik };
    case 'yeni': return { tur: 'yeni', kimlik: t.kimlik };
    case 'yeniGiren': return { tur: 'yeniGiren', kimlik: t.kimlik, adimId: t.adim.id };
  }
}

/* ---------------- hücrede görünen ---------------- */

export function hucreBekleyeni(b: Bekleyen, t: TabloSatiri, sutun: string): Omit<BekleyenHucre, 'opId'> | null {
  if (t.tur === 'adim') return b.hucreler[hucreAnahtari(t.adim.id, sutun)] ?? null;
  if (t.tur === 'giren') return b.hucreler[girenHucresi(t.adim.id, t.giren, sutun)] ?? null;
  return t.tur === 'bekleyen' || t.tur === 'bekleyenGiren' ? t.satir.hucreler[sutun] ?? null : null;
}

export function adimMetni(k: TabloKatalogu, a: Adim, sutun: string): string {
  const icerde = icerideMi(a);
  switch (sutun) {
    case 'no': return adimAdi(a);
    case 'op': return opMetni(k, a.opId);
    case 'yer': return yerMetni(k, a);
    case 'haz': return icerde ? sayiMetni(a.setup) : '';
    case 'isl': return icerde ? sayiMetni(a.proc) : '';
    case 'deg': return icerde ? sayiMetni(a.chg) : '';
    case 'gun': return icerde ? '' : sayiMetni(a.terminGun);
    case 'fire': return a.rejectPct > 0 ? sayiMetni(a.rejectPct) : '';
    case 'giren': return kalemMetni(k, a.ins);
    case 'cikti': return a.ciktiId == null ? '' : k.malzeme.get(a.ciktiId)?.code ?? '?';
    case 'yan': return kalemMetni(k, a.outs);
    case 'dal': return adimDali(a) ?? '';
    case 'birlesen': return adimBirlesen(a).join(', ');
    default: return '';
  }
}
export function hucreYazisi(k: TabloKatalogu, b: Bekleyen, t: TabloSatiri, sutun: string): string {
  const h = hucreBekleyeni(b, t, sutun);
  if (h) return h.metin;
  if (t.tur === 'adim') return adimMetni(k, t.adim, sutun);
  if (t.tur !== 'giren') return '';
  const g = t.adim.ins[t.sira];
  if (!g) return '';
  return sutun === 'giren' ? k.malzeme.get(g.itemId)?.code ?? '?' : sutun === 'adet' ? sayiMetni(g.qty) : sutun === 'fire' && g.scrap > 0 ? sayiMetni(g.scrap) : '';
}
// Hücre bu satırda hiç yazılmıyorsa nedeni. Yerine göre değişen (fasonda süre) burada kapanmaz: aynı yapıştırma adımın yerini de değiştirebilir.
export function kapaliHucre(t: TabloSatiri, sutun: string): string | null {
  const girenSatiri = t.tur === 'giren' || t.tur === 'bekleyenGiren' || t.tur === 'yeniGiren';
  if (girenSatiri) return GIREN_SUTUNLARI.includes(sutun) ? null : 'Giren satırında malzeme, miktar ve fire yazılır.';
  return sutun === 'adet' ? 'Miktar girenin satırındadır; girenleri açmak için Girenler hücresinde Enter\'a bas.' : null;
}
export const bosHal = (h: ParcaHali): boolean => h.adimlar.length === 0 && bekleyenBos(h.bekleyen);
export const doluAdimSayisi = (h: ParcaHali): number => h.adimlar.length + h.bekleyen.satirlar.filter((s) => s.tur === 'adim' && doluSatir(s)).length;

/* ---------------- düzeltilecekler ---------------- */

export interface Duzeltilecek { urunId: string; adimId: string | null; satir: string; sutun: string; baslik: string; metin: string; neden: string }
// Yazılmayan her satır için bir iş: önce anlaşılmayan hücreleri, yoksa satırın eksik operasyonu. Yalnız başkasını bekleyen hücre ayrıca sayılmaz.
export function duzeltilecekler(urunId: string, { hal, satirKimligi }: Pick<TabloParcasi, 'hal' | 'satirKimligi'>): Duzeltilecek[] {
  return tabloSatirlari([{ urunId, hal, yazilir: false, satirKimligi, bosKimlik: () => '' }], () => true).flatMap((t): Duzeltilecek[] => {
    if (t.tur === 'parca' || t.tur === 'yeni' || t.tur === 'yeniGiren') return [];
    const adim = 'adim' in t ? t.adim : null;
    const on = { urunId, adimId: adim?.id ?? null, satir: t.anahtar, baslik: t.tur === 'bekleyen' ? 'Yeni satır' : `${adim === null ? '' : adimAdi(adim)}${t.tur === 'adim' ? '' : ' gireni'}` };
    const l = [...YAZILIR_SUTUNLAR, 'adet'].flatMap((sutun) => { const h = hucreBekleyeni(hal.bekleyen, t, sutun); return h ? [{ ...on, sutun, metin: h.metin, neden: h.neden, hatali: h.hatali }] : []; });
    const hatali = l.filter((x) => x.hatali);
    if (hatali.length > 0 || l.length === 0) return hatali;
    return [{ ...on, sutun: t.tur === 'bekleyenGiren' ? 'giren' : 'op', metin: '', neden: t.tur === 'bekleyenGiren' ? 'malzeme yazılmamış' : 'operasyon yazılmamış' }];
  });
}

// Çakışmada bekleyenler de düşer: değerleri rotaya hiç girmediği için kaydedilmiş olsalar da yazı sayılıp listeye geçerler.
export function bekleyenYazilari({ adimlar, bekleyen }: ParcaHali): TabloYazisi[] {
  const l: TabloYazisi[] = [];
  const bos = { giren: null, girenSatiri: null, capa: null, elle: false };
  const metinleri = (h: Readonly<Record<string, { metin: string }>>) => Object.fromEntries(Object.entries(h).map(([s, x]) => [s, x.metin]));
  for (const a of sirali(adimlar)) {
    const yer = adimYeri(adimlar, a, `${adimAdi(a)} ${a.name}`.trim());
    const satirlar = new Map<string | null, Record<string, string>>();
    for (const [anahtar, h] of Object.entries(bekleyen.hucreler)) {
      if (!anahtar.startsWith(`${a.id}|`)) continue;
      const alan = anahtar.slice(a.id.length + 1).split('|');
      const giren = alan.length > 1 ? alan[0]!.slice(2) : null;
      satirlar.set(giren, { ...satirlar.get(giren), [alan.at(-1)!]: h.metin });
    }
    for (const [giren, hucreler] of satirlar) l.push({ ...bos, tur: giren === null ? 'adim' : 'giren', adimId: a.id, yer, giren, hucreler });
  }
  for (const s of bekleyen.satirlar.filter(doluSatir)) {
    const a = adimlar.find((x) => x.id === s.sonraId);
    const yer = a ? adimYeri(adimlar, a, `${adimAdi(a)} ${a.name}`.trim()) : null;
    const hucreler = metinleri(s.hucreler);
    if (s.tur === 'giren') { if (a && yer) l.push({ ...bos, tur: 'giren', adimId: a.id, yer, girenSatiri: s.kimlik, hucreler }); }
    else l.push({ ...bos, tur: 'yeni', adimId: s.kimlik, yer: { opId: '', ad: '', tek: false, baslik: 'Yeni satır' }, capa: a && yer ? { adimId: a.id, yer } : null, hucreler });
  }
  return l;
}
