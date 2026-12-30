import { kimlikliRotalar } from './planlama-kurallar.ts';
import {
  komutAdi, tabanlariAc, tabanlariKapat, type DizKomutu, type KayitliSatir, type KomutHesabi, type SatirKomutu, type TaslakImzasi, type TaslakSatiri,
} from './taslak-kurallar.ts';

// 5557: iş anahtarı (emir.adım) adımın rotadaki sırasıdır; rota güncellenince aynı anahtar başka operasyonu gösterir. Taslak, yazıldığı günkü
// rotanın operasyon kimliklerini de saklar ve okunurken bugünkü rotaya çevrilir. Kimliği bilinmeyen (alan eklenmeden önce yazılmış ya da elle
// kurulmuş rotalı) emrin anahtarına dokunulmaz.

type Nesne = Record<string, unknown>;
const nesne = (x: unknown): x is Nesne => typeof x === 'object' && x !== null && !Array.isArray(x);
const emirOf = (isId: string): string => { const i = isId.lastIndexOf('.'); return i > 0 ? isId.slice(0, i) : isId; };
type Rota = Readonly<Record<string, string>>;
// emir -> adım anahtarı -> operasyon kimliği
export type RotaKimlikleri = Readonly<Record<string, Rota>>;
export const rotaKimlikleri = (calisma: unknown): RotaKimlikleri => Object.fromEntries([...kimlikliRotalar(calisma)].map(([e, r]) => [e, Object.fromEntries(r)]));
export const rotaKimlikleriMi = (x: unknown): x is RotaKimlikleri => nesne(x) && Object.values(x).every((r) => nesne(r) && Object.values(r).every((op) => typeof op === 'string'));

// Görülen rotada olan bir anahtar bugün başka operasyonu gösteriyor ya da yok. Sona eklenen operasyon anahtarları kaydırmaz.
const kaydiMi = (eski: Rota, bugun: Rota): boolean => eski !== bugun && Object.entries(eski).some(([k, op]) => bugun[k] !== op);
export const kayanEmirler = (gorulen: RotaKimlikleri, bugun: RotaKimlikleri): Set<string> =>
  new Set(Object.entries(gorulen).flatMap(([e, r]) => (bugun[e] !== undefined && kaydiMi(r, bugun[e]) ? [e] : [])));

export const ROTA_GUNCELLENDI = 'Rota bu sırada güncellendi; sayfayı yenileyin.';
// Sayfanın gördüğü rota bugünkü değilse komutun anahtarları başka operasyonu gösterir. Kimlik yalnız ret içindir, komutun yerini değiştirmez.
export const gorulenRotaEskiMi = (gorulen: RotaKimlikleri | undefined, calisma: unknown): boolean => gorulen !== undefined && Object.keys(gorulen).length > 0 && kayanEmirler(gorulen, rotaKimlikleri(calisma)).size > 0;

// Bugünkü anahtar; operasyon rotadan çıktıysa null. Pay eki (~n) ve bekleme öneki (b) anahtarla birlikte taşınır.
interface Cevirici { kayan: ReadonlySet<string>; cev: (isId: string) => string | null }
function cevirici(eski: RotaKimlikleri, bugun: RotaKimlikleri): Cevirici | null {
  const kayan = kayanEmirler(eski, bugun);
  if (kayan.size === 0) return null;
  const cev = (id: string): string | null => {
    const e = emirOf(id);
    if (!kayan.has(e)) return id;
    const r = eski[e]!, b = bugun[e]!, kuyruk = id.slice(e.length + 1), p = kuyruk.indexOf('~'), pay = p < 0 ? '' : kuyruk.slice(p), a = p < 0 ? kuyruk : kuyruk.slice(0, p);
    const bekleme = a.startsWith('b') && r[a] === undefined && b[a] === undefined, k = bekleme ? a.slice(1) : a, op = r[k];
    // Yazıldığı günkü rotada olmayan ama bugün olan anahtar daha eski bir rotadan kalmıştır; yeni operasyona yapışmaz.
    if (op === undefined) return b[k] === undefined ? id : null;
    const y = Object.keys(b).find((x) => b[x] === op);
    return y === undefined ? null : `${e}.${bekleme ? 'b' : ''}${y}${pay}`;
  };
  return { kayan, cev };
}
const anahtarlar = <T>(x: Readonly<Record<string, T>>, cev: Cevirici['cev']): Record<string, T> => Object.fromEntries(Object.entries(x).flatMap(([id, v]) => { const y = cev(id); return y === null ? [] : [[y, v]]; }));
const liste = (l: readonly string[], cev: Cevirici['cev']): string[] => l.flatMap((id) => { const y = cev(id); return y === null ? [] : [y]; });

export function imzaCevir(i: TaslakImzasi, eski: RotaKimlikleri, bugun: RotaKimlikleri): TaslakImzasi {
  const c = cevirici(eski, bugun);
  if (c === null) return i;
  const { cev } = c;
  return {
    ...i, yer: anahtarlar(i.yer, cev), kilit: anahtarlar(i.kilit, cev),
    ...(i.adimEk === undefined ? {} : { adimEk: anahtarlar(i.adimEk, cev) }), ...(i.adimBekle === undefined ? {} : { adimBekle: anahtarlar(i.adimBekle, cev) }),
    ...(i.elleBol === undefined ? {} : { elleBol: anahtarlar(i.elleBol, cev) }),
    ...(i.istSira === undefined ? {} : { istSira: Object.fromEntries(Object.entries(i.istSira).flatMap(([m, l]) => { const y = liste(JSON.parse(l) as string[], cev); return y.length === 0 ? [] : [[m, JSON.stringify(y)]]; })) }),
  };
}
// Geçmişteki bir çalışmanın planı bugünkü rotanın anahtarlarıyla (yalnız işlerin yeri).
export function bugunkuOps(calisma: unknown, bugun: RotaKimlikleri): { plan: { ops: Nesne } } {
  const ops = nesne(calisma) && nesne(calisma.plan) && nesne(calisma.plan.ops) ? calisma.plan.ops : {}, c = cevirici(rotaKimlikleri(calisma), bugun);
  return { plan: { ops: c === null ? ops : anahtarlar(ops, c.cev) } };
}

const opYazisi = (isId: string): string => isId.slice(emirOf(isId).length + 1).split('~')[0]!;
const cikti = (isId: string): string => `Rota güncellendi, OP ${opYazisi(isId)} artık yok; bu değişikliği geri alın.`;
const ILK_DEGISTI = 'Rota güncellendi, emrin ilk operasyonu değişti; bu değişikliği geri alın ve emri yeniden plana alın.';

function komutCevir(k: Exclude<SatirKomutu, DizKomutu>, c: Cevirici, eski: RotaKimlikleri, bugun: RotaKimlikleri): { komut: typeof k } | { kayip: string } {
  switch (k.tur) {
    case 'tasi': case 'adim-uzadi': case 'adim-uzadi-sil': case 'adim-bekler': case 'adim-bekler-sil': case 'sabitleme-coz': case 'elle-bol': case 'elle-bol-sil': {
      const isId = c.cev(k.isId);
      return isId === null ? { kayip: cikti(k.isId) } : { komut: { ...k, isId } };
    }
    case 'istasyon-sira': {
      const isId = c.cev(k.isId);
      return isId === null ? { kayip: cikti(k.isId) } : { komut: { ...k, isId, sira: liste(k.sira, c.cev) } };
    }
    case 'plana-al': {
      if (!c.kayan.has(k.emirId)) return { komut: k };
      // Komutun tezgâhı ve saati emrin ilk operasyonu içindir; başka operasyon başa geçtiyse o yer onun için seçilmemiştir.
      if (Object.values(eski[k.emirId]!)[0] !== Object.values(bugun[k.emirId]!)[0]) return { kayip: ILK_DEGISTI };
      const cikan = (k.adimlar ?? []).find((a) => c.cev(a.isId) === null);
      return cikan !== undefined ? { kayip: cikti(cikan.isId) } : { komut: { ...k, ...(k.adimlar === undefined ? {} : { adimlar: k.adimlar.map((a) => ({ ...a, isId: c.cev(a.isId)! })) }) } };
    }
    case 'plandan-cikar': case 'yon': case 'sira': case 'istasyon-sira-kaldir': case 'yeniden-planla': case 'ayar': case 'durus': case 'durus-sil': case 'ek-mesai': case 'ek-mesai-sil':
      return { komut: k };
  }
}

// Saklanan hesap yeni anahtarıyla durur: iş bu arada sahada başladıysa satır eski yerini ondan bilir. Rotası kayan işin veri özeti artık
// tutmaz (veriOzetleri adımın anahtarını da özetler), taşıma yeniden hesaplanır.
function hesapCevir(h: KomutHesabi, { cev }: Cevirici): KomutHesabi | undefined {
  const isler = h.isler.map((x) => ({ ...x, isId: cev(x.isId) }));
  if (isler.some((x) => x.isId === null) || (h.tur === 'tasi' && h.bolme !== undefined && cev(h.bolme.adim) === null)) return undefined;
  const veri = anahtarlar(h.veri, cev);
  return (h.tur === 'tasi' ? { ...h, veri, isler, ...(h.bolme === undefined ? {} : { bolme: { ...h.bolme, adim: cev(h.bolme.adim)! } }) } : { ...h, veri, isler, kilit: liste(h.kilit, cev) }) as KomutHesabi;
}

const planEmirleri = (p: unknown): string[] => (nesne(p) ? [...Object.keys(nesne(p.ops) ? p.ops : {}), ...(Array.isArray(p.fail) ? p.fail.map(String) : [])] : []).map(emirOf);
// Rotası kayan emri taşıyan dizmenin planı başka operasyonlara göredir: imzası boşalır, dizme bayatlar ve plan yeniden dizilir.
function dizCevir(k: DizKomutu, { kayan }: Cevirici): DizKomutu {
  const emirler = [...planEmirleri(k.plan), ...planEmirleri(k.gorulen), ...planEmirleri(k.yedek?.plan), ...Object.keys(k.kilit ?? {}).map(emirOf)];
  return emirler.some((e) => kayan.has(e)) ? { tur: 'diz', isler: k.isler, plan: k.plan, onceki: { ...k.onceki, imza: '' } } : k;
}

function satirCevir(s: TaslakSatiri, bugun: RotaKimlikleri): TaslakSatiri {
  const eski = s.adimlar ?? {}, c = cevirici(eski, bugun);
  if (c === null) return s.adimlar === bugun ? s : { ...s, adimlar: { ...eski, ...bugun } };
  const { hesap, ...gerisi } = s, k = s.komut;
  const y = k.tur === 'diz' ? { komut: dizCevir(k, c) } : komutCevir(k, c, eski, bugun);
  // Operasyonu kalkan satır yazıldığı gibi durur; oynatılmaz, nedenini söyler.
  if ('kayip' in y) return { ...s, kayip: y.kayip };
  const taban = s.taban === undefined ? undefined : { ...s.taban, yer: anahtarlar(s.taban.yer, c.cev), suren: liste(s.taban.suren, c.cev).sort() };
  const h = hesap === undefined ? undefined : hesapCevir(hesap, c);
  const ne = k.tur !== 'diz' && 'isId' in k && 'isId' in y.komut && y.komut.isId !== k.isId ? komutAdi(y.komut) : s.ne;
  return { ...gerisi, komut: y.komut, ne, adimlar: { ...eski, ...bugun }, ...(taban === undefined ? {} : { taban }), ...(h === undefined ? {} : { hesap: h }) };
}

// Kayıtlı taslak bugünkü rotanın anahtarlarıyla. ham: kayıttaki satırlar ve taban imzası.
export function taslagiAc(l: readonly KayitliSatir[], taban: TaslakImzasi, bugun: RotaKimlikleri): { satirlar: TaslakSatiri[]; taban: TaslakImzasi } {
  let once: RotaKimlikleri = taban.rota ?? {};
  const kimlikli = tabanlariAc(l, taban.yer).map((s) => { once = s.adimlar === undefined ? once : { ...once, ...s.adimlar }; return { ...s, adimlar: once }; });
  return { satirlar: kimlikli.map((s) => satirCevir(s, bugun)), taban: imzaCevir(taban, taban.rota ?? {}, bugun) };
}
// Kimlikler de satır tabanı gibi bir öncekine göre farkıyla yazılır; rota değişmedikçe boştur. taban kayıttaki imzadır (çevrilmemiş).
const ayniRota = (a: Rota | undefined, b: Rota | undefined): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
export function taslagiKapat(l: readonly TaslakSatiri[], taban: TaslakImzasi): KayitliSatir[] {
  let once: RotaKimlikleri = taban.rota ?? {};
  return tabanlariKapat(l, taban.yer).map(({ kayip: _, adimlar, ...s }) => {
    if (adimlar === undefined || adimlar === once) return s;
    const o = once; once = adimlar;
    const fark = Object.fromEntries([...new Set([...Object.keys(o), ...Object.keys(adimlar)])].filter((e) => !ayniRota(o[e], adimlar[e])).map((e) => [e, adimlar[e] ?? {}]));
    return Object.keys(fark).length === 0 ? s : { ...s, adimlar: fark };
  });
}
