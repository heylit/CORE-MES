import { sirali, type Adim } from './kurallar.ts';

// Rota tablosunda yazılıp taslağa girmeyen hücreler ve satırlar. Taslak yalnız anlaşılan değeri taşır: operasyonu çözülmeyen adım bütün rotanın kaydını durdururdu.
export interface BekleyenHucre {
  metin: string;
  neden: string;
  // false: kendisi doğru, satırdaki başka bir hücrenin (operasyon) düzelmesini bekliyor.
  hatali: boolean;
  // Yazıldığı andaki operasyon. Adım numarası kayıtta yeniden dizilir; aynı numarada başka operasyon duruyorsa hücre oraya ait değildir.
  opId: string;
}
export interface BekleyenSatir {
  // Satır düzelince adımın (girende girenin) ekrandaki kimliği olur; seçim yerinde kalır.
  kimlik: string;
  tur: 'adim' | 'giren';
  // Adımda ardına gireceği adım (null: başa), girende bağlı olduğu adım.
  sonraId: string | null;
  hucreler: Readonly<Record<string, Omit<BekleyenHucre, 'opId'>>>;
}
export interface Bekleyen { hucreler: Readonly<Record<string, BekleyenHucre>>; satirlar: readonly BekleyenSatir[] }
export const BOS_BEKLEYEN: Bekleyen = { hucreler: {}, satirlar: [] };

export type AdimSutunu = 'op' | 'yer' | 'haz' | 'isl' | 'deg' | 'gun' | 'giren' | 'cikti' | 'yan' | 'fire' | 'dal' | 'birlesen';

// Aynı kart eski kayıtta iki kez giren olabilir; ikincisi sırasıyla ayrılır.
export function girenAnahtari(ins: Adim['ins'], sira: number): string {
  const id = ins[sira]?.itemId ?? '';
  const once = ins.slice(0, sira).filter((x) => x.itemId === id).length;
  return once === 0 ? id : `${id}~${String(once)}`;
}
export const hucreAnahtari = (adimId: string, sutun: string): string => `${adimId}|${sutun}`;
export const girenHucresi = (adimId: string, giren: string, sutun: string): string => `${adimId}|g:${giren}|${sutun}`;
const adimiNe = (anahtar: string): string => anahtar.slice(0, anahtar.indexOf('|'));

// Hücrenin altındaki değer; başka yerden (hat, düzenleme alanı) değiştiyse bekleyen metin eskimiştir.
function ham(a: Adim, alan: string): unknown {
  if (alan.startsWith('g:')) {
    const [g = '', sutun] = alan.slice(2).split('|');
    const i = a.ins.findIndex((_, j) => girenAnahtari(a.ins, j) === g);
    const x = a.ins[i];
    return x === undefined ? undefined : sutun === 'adet' ? x.qty : sutun === 'fire' ? x.scrap : x.itemId;
  }
  switch (alan as AdimSutunu) {
    case 'op': return a.opId;
    case 'yer': return [a.stationId, a.fasonId, a.fason === true, a.kontrolDisi === true, a.muayene?.yer ?? null];
    case 'haz': return a.setup;
    case 'isl': return a.proc;
    case 'deg': return a.chg;
    case 'gun': return a.terminGun;
    case 'giren': return a.ins;
    case 'cikti': return a.ciktiId ?? null;
    case 'yan': return a.outs;
    case 'fire': return a.rejectPct;
    case 'dal': return a.dal ?? null;
    case 'birlesen': return a.birlesen ?? [];
  }
}

// Rota tablo dışından değişince: silinen adımın hücreleri düşer, değeri değişen hücrenin metni düşer, silinen adımın ardındaki bekleyen satır öncekine bağlanır.
export function bekleyeniOnar(b: Bekleyen, once: readonly Adim[], sonra: readonly Adim[]): Bekleyen {
  if (bekleyenBos(b)) return b;
  const eski = new Map(once.map((a) => [a.id, a]));
  const yeni = new Map(sonra.map((a) => [a.id, a]));
  const hucreler = Object.fromEntries(Object.entries(b.hucreler).flatMap(([k, h]) => {
    const [x, y] = [eski.get(adimiNe(k)), yeni.get(adimiNe(k))];
    if (!y) return [];
    const alan = k.slice(adimiNe(k).length + 1);
    if (x && JSON.stringify(ham(x, alan)) !== JSON.stringify(ham(y, alan))) return [];
    return ham(y, alan) === undefined ? [] : [[k, { ...h, opId: y.opId }]];
  }));
  const sira = sirali(once);
  const satirlar = b.satirlar.flatMap((s): BekleyenSatir[] => {
    if (s.sonraId === null || yeni.has(s.sonraId)) return [s];
    if (s.tur === 'giren') return [];
    const i = sira.findIndex((a) => a.id === s.sonraId);
    return [{ ...s, sonraId: sira.slice(0, Math.max(0, i)).reverse().find((a) => yeni.has(a.id))?.id ?? null }];
  });
  return { hucreler, satirlar };
}

// Kayıttan sonra adım kimliği değişir (OP numarası yeniden dizilir): bekleyenler aynı adımda kalır.
export function bekleyeniCevir(b: Bekleyen, yeni: (adimId: string) => string): Bekleyen {
  if (bekleyenBos(b)) return b;
  return {
    hucreler: Object.fromEntries(Object.entries(b.hucreler).map(([k, h]) => [`${yeni(adimiNe(k))}${k.slice(adimiNe(k).length)}`, h])),
    satirlar: b.satirlar.map((s) => (s.sonraId === null ? s : { ...s, sonraId: yeni(s.sonraId) })),
  };
}

// Ekrandaki rotada yeri olan bekleyenler; başka biri rotayı değiştirdiyse eşleşmeyen hücre başka adımın üstünde görünmez.
export function gecerliBekleyen(b: Bekleyen, adimlar: readonly Adim[]): Bekleyen {
  if (bekleyenBos(b)) return b;
  const l = new Map(adimlar.map((a) => [a.id, a.opId]));
  return {
    hucreler: Object.fromEntries(Object.entries(b.hucreler).filter(([k, h]) => l.get(adimiNe(k)) === h.opId)),
    satirlar: b.satirlar.map((s) => (s.sonraId === null || l.has(s.sonraId) || s.tur === 'giren' ? s : { ...s, sonraId: sirali(adimlar).at(-1)?.id ?? null })),
  };
}

export const bekleyenBos = (b: Bekleyen): boolean => b.satirlar.length === 0 && Object.keys(b.hucreler).length === 0;
// Yazısı olmayan yeni satır iş sayılmaz: onayı ve çıkışı durdurmaz.
export const doluSatir = (s: BekleyenSatir): boolean => Object.values(s.hucreler).some((h) => h.metin !== '');
export const bekleyenSayisi = (b: Bekleyen): number =>
  Object.keys(b.hucreler).length + b.satirlar.filter(doluSatir).reduce((n, s) => n + Object.values(s.hucreler).filter((h) => h.metin !== '').length, 0);
