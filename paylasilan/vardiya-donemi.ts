// 4931: planlama verisinde (D) bir günün vardiya düzeni. D'nin kendi alanları (vardiyalar, calismaGunleri, tezgah.hafta, tezgah.vardiyalar,
// personel.vardiya) bugünün düzenidir; ileri tarihli değişiklik D.donemler'de ilk gününden başlar, dün farklıysa D.dunkuDuzen'dedir. Plan
// motorunun (sunucu/moduller/plan/motor/engine.js donemSecici) aynı kuralı: motor bağlamı ithal edemediği için ayrı yazılır, ikisini
// sunucu/moduller/plan/vardiya-donemi-4931.test.ts aynı örneklerle sınar. Vardiya başladığı günün düzenindedir.
type Nesne = Record<string, unknown>;
const nesneMi = (x: unknown): x is Nesne => typeof x === 'object' && x !== null && !Array.isArray(x);
const gunMs = (x: unknown): number => (typeof x === 'string' ? Date.parse(`${x.slice(0, 10)}T00:00:00Z`) : Number.NaN);

export type DuzenDonemi = Nesne;

// Planın gün sırasından (0 başlangıç günü) o günün dönemine; null: bugünün düzeni (D'nin kendi alanları).
export function donemSecici(D: unknown): (gun: number) => DuzenDonemi | null {
  const d = nesneMi(D) ? D : {};
  const taban = gunMs(nesneMi(d['meta']) ? d['meta']['baslangic'] : undefined);
  const gunu = (y: Nesne): number => Math.round((gunMs(y['ilkGun']) - taban) / 86_400_000);
  const donemler = (Array.isArray(d['donemler']) ? d['donemler'] : []).filter(nesneMi).map((y) => ({ gun: gunu(y), y }));
  const dun = nesneMi(d['dunkuDuzen']) ? { gun: gunu(d['dunkuDuzen']), y: d['dunkuDuzen'] } : null;
  if (donemler.length === 0 && dun === null) return () => null;
  return (gun) => (dun?.gun === gun ? dun.y : donemler.findLast((x) => x.gun <= gun)?.y ?? null);
}

// Günün vardiyaları ve atölyenin çalışma günleri.
type CalismaDuzeni = { vardiyalar?: unknown; calismaGunleri?: unknown };
export const gununDuzeni = <T extends CalismaDuzeni>(D: T, donem: DuzenDonemi | null): Pick<T, keyof CalismaDuzeni> => (donem ?? D) as T;

// Tezgâhın haftası ve kendi vardiyaları; dönemde satırı olmayan tezgâh bugünküyle kalır.
export function tezgahDuzeni(donem: DuzenDonemi | null, t: { id?: unknown; hafta?: unknown; vardiyalar?: unknown }): { hafta?: unknown; vardiyalar?: unknown } {
  const l = donem?.['tezgahlar'], y = nesneMi(l) ? l[String(t.id)] : undefined;
  return nesneMi(y) ? y : t;
}

export function kisiVardiyasi(donem: DuzenDonemi | null, p: { id?: unknown; vardiya?: unknown }): string {
  const l = donem?.['personel'], id = String(p.id);
  const v = nesneMi(l) && Object.hasOwn(l, id) ? l[id] : p.vardiya;
  return v === undefined || v === null ? '' : String(v as string | number);
}

// Bugünün düzeni ve bekleyen dönemler (dün hariç): "herhangi bir düzende var mı" soruları için.
export const duzenleri = (D: unknown): Nesne[] => (nesneMi(D) ? [D, ...(Array.isArray(D['donemler']) ? D['donemler'].filter(nesneMi) : [])] : []);
