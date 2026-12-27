// CNC kurulum durumunun alan alan karşılaştırılması: istemci neyi değiştirdiğini, sunucu arada başkasının neyi değiştirdiğini aynı
// kuralla bulur. Bir alan [üst alan] ya da [üst alan, kayıt] yoludur (örnek: ['inv', 'T12']): iki kişi aynı listede ayrı kalemleri
// değiştirince çakışma olmaz.
export type Alan = readonly [string] | readonly [string, string];
// 409'un ayrıntısındaki neden: aynı ortak alanı iki kişi değiştirdi; ekrandaki iş emri artık seçili değil.
export const ALAN_CAKISMASI = 'ALAN_CAKISMASI';
export const BASKA_IS_EMRI = 'BASKA_IS_EMRI';

type Nesne = Record<string, unknown>;

const nesneMi = (v: unknown): v is Nesne => v !== null && typeof v === 'object' && !Array.isArray(v);

// Anahtar sırası fark değildir (veritabanı sırayı korumaz); tanımsız alan yok sayılır.
export function ayniMi(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => ayniMi(x, b[i]));
  if (!nesneMi(a) || !nesneMi(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => ayniMi(a[k], b[k]));
}

export function alanFarki(once: unknown, sonra: unknown): Alan[] {
  const a = nesneMi(once) ? once : {}, b = nesneMi(sonra) ? sonra : {};
  const fark: Alan[] = [];
  for (const ust of new Set([...Object.keys(a), ...Object.keys(b)])) {
    // Henüz hiç yazılmamış liste boş listedir: ilk kalemleri iki kişi eklerse kalemler ayrı alanlardır.
    const x = a[ust] ?? (nesneMi(b[ust]) ? {} : undefined), y = b[ust] ?? (nesneMi(a[ust]) ? {} : undefined);
    if (ayniMi(x, y)) continue;
    if (!nesneMi(x) || !nesneMi(y)) { fark.push([ust]); continue; }
    for (const alt of new Set([...Object.keys(x), ...Object.keys(y)])) if (!ayniMi(x[alt], y[alt])) fark.push([ust, alt]);
  }
  return fark;
}

export function alanOku(d: unknown, [ust, alt]: Alan): unknown {
  const v = nesneMi(d) ? d[ust] : undefined;
  if (alt === undefined) return v;
  return nesneMi(v) ? v[alt] : undefined;
}

// Yeni nesne döner; değer tanımsızsa alan kalkar.
export function alanYaz(d: Nesne, [ust, alt]: Alan, deger: unknown): Nesne {
  const koy = (n: Nesne, k: string, v: unknown): Nesne => {
    if (v !== undefined) return { ...n, [k]: v };
    const { [k]: _silinen, ...kalan } = n;
    return kalan;
  };
  if (alt === undefined) return koy(d, ust, deger);
  const v = d[ust];
  return koy(d, ust, koy(nesneMi(v) ? v : {}, alt, deger));
}

// Ham Malzeme ve Takım Ömrü hesaplarının son girdisi: kişinin ekranındaki hesaptır, sonraki yazan kalır ve başkasının ekranına
// taşınmaz. Kalibrasyon (life.cal) ölçülmüş bilgidir, bunun dışındadır.
export const hesapGirdisiMi = ([ust, alt]: Alan): boolean => ust === 'stock' || (ust === 'life' && alt !== 'cal');

// Takılı takımın kütüphane kalemi: canlı takımın öneki atılır (stok kartı bağı kalemin kimliğiyledir).
export const kalemKimligi = (takimKimligi: string): string => takimKimligi.replace(/^lv_/, '');
