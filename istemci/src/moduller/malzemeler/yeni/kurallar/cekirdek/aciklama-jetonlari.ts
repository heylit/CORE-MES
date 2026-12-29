import { tedarikTipleri } from '../tedarik-tipi.ts';

// 3476-2: hammaddede açıklama ve ad kalıbının yer tutucuları. Kartın kendi alanları (kalite, form, ölçü...) ve ailelerin
// seçenekleri (durum, ut, ambalaj...); seçenekler kartta `opts` altında durduğu için türün alan listesinde yoktur.
export const HAMMADDE_KART_JETONLARI: readonly (readonly [string, string])[] = [
  ['kalite', 'Kalite'], ['form', 'Form'], ['olcu', 'Ölçü'], ['std', 'Standart'], ['tol', 'Tolerans'], ['sertifika', 'Sertifika'],
];

export function hammaddeJetonlari(aileler: Readonly<Record<string, { opts: readonly { k: string; ad: string }[] }>>): [string, string][] {
  const m = new Map<string, string>(HAMMADDE_KART_JETONLARI.map(([k, ad]) => [k, ad]));
  Object.values(aileler).forEach((f) => f.opts.forEach((o) => { if (!m.has(o.k)) m.set(o.k, o.ad); }));
  return [...m];
}

// 4522: ticari adımdaki bilgiler de kalıba yazılabilir. Liste türün ticari adımında görünen alanlardır; değer kartta yoksa boş yazılır.
export function ticariJetonlari(tur: string): [string, string][] {
  const y: [string, string][] = [['birim', 'Stok birimi'], ['erp', 'ERP kodu']];
  const tipler = tedarikTipleri(tur);
  if (tipler.length > 0) y.push(['tedarik', `Tedarik tipi (${tipler.join(', ')})`]);
  if (tur !== 'mamul') y.push(['tedarikci', 'Tedarikçi']);
  if (tur === 'sarf') y.push(['marka', 'Marka']);
  if (tur === 'sarf' || tur === 'ticari_mal') y.push(['urunKodu', 'Üretici ürün kodu']);
  if (tur !== 'hizmet' && tur !== 'hammadde') y.push(['depoYeri', 'Depo yeri']);
  if (tur === 'mamul' || tur === 'ticari_mal') y.push(['gtin', 'Barkod (GTIN)'], ['gtip', 'GTİP'], ['mensei', 'Menşei']);
  if (tur === 'mamul' || tur === 'yarimamul') y.push(['yerlilik', 'Yerlilik oranı']);
  if (tur !== 'demirbas' && tur !== 'hizmet') y.push(['sertifika', 'Sertifika']);
  return y;
}
