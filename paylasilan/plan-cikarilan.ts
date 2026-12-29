// 5388 (kullanıcı kararı a): Kokpit'te plandan çıkarılan emir, planlamacı geri koyana kadar dışarıda kalır. İşaret çalışmanın w.cikarilan
// kaydındadır (emir -> disarida | iceride). Emrin hâli kendi işaretinden, yoksa en yakın işaretli üst emrinden okunur: alt emir, düğüm,
// bölünen parti ve tamir kolu üstüyle çıkar; `iceride`, üstü dışarıdayken tek başına geri konan emirdir. Motor aynı kuralı kendi dosyasında
// taşır (sunucu/moduller/plan/motor/girdi.js cikarmaOku); eşitliği plandan-cikar.test.ts denetler.

export type CikarmaIsareti = 'disarida' | 'iceride';
export type CikarmaIsaretleri = Record<string, CikarmaIsareti>;

type Nesne = Record<string, unknown>;
const nesne = (x: unknown): x is Nesne => typeof x === 'object' && x !== null && !Array.isArray(x);
const emirOf = (isId: string): string => { const i = isId.lastIndexOf('.'); return i > 0 ? isId.slice(0, i) : isId; };
const asilOf = (isId: string): string => isId.split('~')[0]!;

export function cikarmaIsaretleri(c: unknown): CikarmaIsaretleri {
  const l = nesne(c) && nesne(c.w) && nesne(c.w.cikarilan) ? Object.entries(c.w.cikarilan) : [];
  return Object.fromEntries(l.flatMap(([id, x]) => (x === 'disarida' || x === 'iceride' ? [[id, x] as const] : [])));
}

export interface CikarmaOkumasi {
  isaretler: CikarmaIsaretleri;
  // Çalışmadaki emirler, çalışmanın sırasıyla.
  emirler: readonly string[];
  disarida: (emirId: string) => boolean;
  // Emirler ve onların bütün altları.
  aile: (emirler: Iterable<string>) => Set<string>;
  // Verilen emirlerin ürettiğini bekleyen üst emirler, zincir boyunca (montajın alt emri ve düğümü, ana işe katılan kol).
  bekleyenler: (emirler: Iterable<string>) => Set<string>;
  // Başlamış, bitmiş ya da firmaya gönderilmiş adım: emri çıkarılsa da yerinde kalır. Payı başlamış adım bütünüyle başlamıştır.
  yerinde: (isId: string) => boolean;
  // Emri çıkarılmış ve başlamamış adım: planda yeri olmaz.
  cikan: (isId: string) => boolean;
}

type Harita = ReadonlyMap<string, CikarmaIsareti>;
// Emrin kendisi ve üstleri, en yakından en uzağa. Bölünen partinin üst bağı emir kaydından (cikarmaEki, motor girdi.js cikarmaTazele), alt
// emrinki siparişin ust'undan, düğümünki kimliktendir.
function zincirKur(d: Nesne): { emirler: string[]; zincir: (id: string) => string[]; bekleyen: (id: string) => string | null } {
  const D = nesne(d.D) ? d.D : {}, ek = nesne(d.cikarmaEki) ? d.cikarmaEki : {};
  const harita = (x: unknown) => new Map(Object.entries(nesne(x) ? x : {}).map(([id, u]) => [id, String(u)]));
  const parti = harita(ek.ust), katilan = harita(ek.katilan);
  const siparisler = (Array.isArray(D.siparisler) ? D.siparisler : []).filter(nesne);
  const bag = new Map(siparisler.flatMap((s) => (s.ust === undefined || s.ust === null || s.ust === '' ? [] : [[String(s.id), String(s.ust)] as const])));
  const dugumUstu = (id: string): string | null => bag.get(id) ?? (id.includes('-Y') ? id.split('-Y')[0]! : null);
  const ustu = (id: string): string | null => (id.includes('/') ? id.split('/')[0]! : parti.get(id) ?? dugumUstu(id));
  return {
    emirler: siparisler.map((s) => String(s.id)),
    bekleyen: (id) => katilan.get(id) ?? dugumUstu(id),
    zincir: (id) => {
      const l: string[] = [];
      for (let x: string | null = id; x !== null && !l.includes(x); x = ustu(x)) l.push(x);
      return l;
    },
  };
}
const disaridaMi = (zincir: readonly string[], isaret: Harita): boolean => isaret.get(zincir.find((x) => isaret.has(x)) ?? '') === 'disarida';

export function cikarmaOku(c: unknown): CikarmaOkumasi {
  const d = nesne(c) ? c : {}, ek = nesne(d.cikarmaEki) ? d.cikarmaEki : {};
  const isaretler = cikarmaIsaretleri(c), isaret: Harita = new Map(Object.entries(isaretler));
  const { emirler, zincir, bekleyen } = zincirKur(d);
  const disarida = (id: string): boolean => isaret.size > 0 && disaridaMi(zincir(id), isaret);
  const kalan = new Set([
    ...Object.entries(nesne(d.gercek) ? d.gercek : {}).flatMap(([id, a]) => (nesne(a) && a.S !== undefined && a.S !== null ? [asilOf(id)] : [])),
    ...Object.keys(nesne(ek.yerinde) ? ek.yerinde : {}),
  ]);
  const yerinde = (isId: string): boolean => kalan.has(asilOf(isId));
  return {
    isaretler, emirler, disarida, yerinde, cikan: (isId) => disarida(emirOf(isId)) && !yerinde(isId),
    bekleyenler: (l) => {
      const y = new Set<string>();
      for (const id of l) for (let x = bekleyen(id); x !== null && !y.has(x); x = bekleyen(x)) y.add(x);
      return y;
    },
    aile: (l) => { const secili = new Set(l); return new Set([...secili, ...emirler.filter((id) => zincir(id).some((x) => secili.has(x)))]); },
  };
}

// Yalnız seçimin en üstündeki emirler işaretlenir: seçimdeki alt emir hâlini üstünden okur ve üstüyle birlikte geri döner. Altlardaki
// `iceride` kalkar; önceden elle çıkarılmış altın kendi işareti durur.
export function cikarmaEkle(c: unknown, emirler: readonly string[]): CikarmaIsaretleri {
  const { zincir } = zincirKur(nesne(c) ? c : {}), secili = new Set(emirler);
  const ustte = new Set([...secili].filter((id) => !zincir(id).slice(1).some((x) => secili.has(x))));
  const altinda = (id: string): boolean => zincir(id).some((x) => ustte.has(x));
  return {
    ...Object.fromEntries(Object.entries(cikarmaIsaretleri(c)).filter(([id, x]) => !(x === 'iceride' && altinda(id)))),
    ...Object.fromEntries([...ustte].map((id) => [id, 'disarida' as const])),
  };
}

// Verilen emirler geri konur: kendi işaretleri kalkar, üstü yüzünden hâlâ dışarıda olan `iceride` olur. Elle ayrıca çıkarılmış alt dışarıda
// kalır. Üstü artık içeride olan `iceride` boşa durur, o da kalkar.
export function cikarmaKaldir(c: unknown, emirler: readonly string[]): CikarmaIsaretleri {
  const { zincir } = zincirKur(nesne(c) ? c : {}), secili = [...new Set(emirler)].map((id) => ({ id, z: zincir(id) })).sort((a, b) => a.z.length - b.z.length);
  const y = new Map(Object.entries(cikarmaIsaretleri(c)));
  for (const { id } of secili) y.delete(id);
  for (const { id, z } of secili) if (disaridaMi(z, y)) y.set(id, 'iceride');
  for (const [id, x] of [...y]) if (x === 'iceride' && !disaridaMi(zincir(id).slice(1), y)) y.delete(id);
  return Object.fromEntries(y);
}
