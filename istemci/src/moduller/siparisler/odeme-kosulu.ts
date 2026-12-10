// Teklifin ve siparişin ödeme koşulu seçimle kurulur ve metin olarak saklanır (3400 a: sürümde, teklif formunda ve siparişte aynı metin).
// 4341: çeşit ve yöntem listeleri Sistem Ayarları > Siparişler'den gelir. Metin seçimden yazılır; kayıtlı metin listedeki bir
// seçeneğin biçimindeyse (pasif olsa da) seçime geri çözülür, değilse "Diğer" olarak elle kalır.
import type { OdemeSecenegi } from '#paylasilan/sozlesme/siparisler.ts';

export type VadeBirimi = 'gun' | 'ay';
export const DIGER = 'diger';

export type OdemeSecenegiOzeti = Pick<OdemeSecenegi, 'id' | 'ad' | 'vadeli' | 'aktif'>;
export interface OdemeListeleri { cesitler: readonly OdemeSecenegiOzeti[]; yontemler: readonly OdemeSecenegiOzeti[] }

export const odemeListeleri = (secenekler: readonly OdemeSecenegi[] | undefined): OdemeListeleri => ({
  cesitler: (secenekler ?? []).filter((s) => s.tur === 'cesit'),
  yontemler: (secenekler ?? []).filter((s) => s.tur === 'yontem'),
});

// cesit: '' (belirtilmedi), DIGER ya da seçeneğin kimliği; yontem: '' ya da kimlik.
export interface OdemeSecimi {
  cesit: string;
  sure: string;
  birim: VadeBirimi;
  metin: string;
  yontem: string;
}

export const VADE_BIRIMLERI: ReadonlyArray<{ deger: VadeBirimi; baslik: string }> = [
  { deger: 'gun', baslik: 'gün' },
  { deger: 'ay', baslik: 'ay' },
];
const BIRIM_METNI: Record<VadeBirimi, string> = { gun: 'gün', ay: 'ay' };
const kucuk = (m: string): string => m.toLocaleLowerCase('tr');
const bul = (liste: readonly OdemeSecenegiOzeti[], id: string): OdemeSecenegiOzeti | undefined => liste.find((s) => String(s.id) === id);

export const vadeliMi = (s: Pick<OdemeSecimi, 'cesit'>, l: OdemeListeleri): boolean => bul(l.cesitler, s.cesit)?.vadeli ?? false;

function kosulMetni(s: OdemeSecimi, l: OdemeListeleri): string | null {
  if (s.cesit === '') return null;
  if (s.cesit === DIGER) return s.metin.trim() === '' ? null : s.metin.trim();
  const c = bul(l.cesitler, s.cesit);
  if (c === undefined) return null;
  return c.vadeli ? `${c.ad} ${s.sure.trim()} ${BIRIM_METNI[s.birim]} vadeli` : c.ad;
}

// Seçimden saklanacak metin; koşul da yöntem de boşsa null. Yöntem tek başına seçildiyse metin yalnız yöntemdir.
export function odemeMetni(s: OdemeSecimi, l: OdemeListeleri): string | null {
  const kosul = kosulMetni(s, l);
  const y = bul(l.yontemler, s.yontem);
  if (y === undefined) return kosul;
  return kosul === null ? y.ad : `${kosul}, ${y.ad}`;
}

// Metnin sonundaki yöntem ayrılır. 3400-4 metinleri ("..., çek ile", "..., havale / EFT ile") de tanınır.
function yontemAyir(metin: string, l: OdemeListeleri): { kosul: string; yontem: string } {
  const uyar = (parca: string, y: OdemeSecenegiOzeti) => kucuk(parca) === kucuk(y.ad) || kucuk(parca) === `${kucuk(y.ad)} ile`;
  for (const y of l.yontemler) {
    if (uyar(metin, y)) return { kosul: '', yontem: String(y.id) };
    const k = metin.lastIndexOf(', ');
    if (k > 0 && uyar(metin.slice(k + 2), y)) return { kosul: metin.slice(0, k), yontem: String(y.id) };
  }
  return { kosul: metin, yontem: '' };
}

const kacir = (m: string): string => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function odemeSecimi(saklanan: string | null, l: OdemeListeleri): OdemeSecimi {
  const bos: OdemeSecimi = { cesit: '', sure: '30', birim: 'gun', metin: '', yontem: '' };
  if (saklanan === null || saklanan.trim() === '') return bos;
  const { kosul, yontem } = yontemAyir(saklanan.trim(), l);
  const temel = { ...bos, yontem };
  if (kosul.trim() === '') return temel;
  for (const c of l.cesitler) {
    if (!c.vadeli && kucuk(c.ad) === kucuk(kosul)) return { ...temel, cesit: String(c.id) };
    if (c.vadeli) {
      const e = new RegExp(`^${kacir(c.ad)} (\\d{1,3}) (gün|ay) vadeli$`, 'iu').exec(kosul);
      if (e) return { ...temel, cesit: String(c.id), sure: e[1] ?? '30', birim: kucuk(e[2] ?? '') === 'ay' ? 'ay' : 'gun' };
    }
  }
  return { ...temel, cesit: DIGER, metin: kosul };
}

// Seçimde yalnız aktifler çıkar; kayıtlı seçim pasif olsa da listede kalır, seçim kaybolmaz.
export function cesitSecenekleri(l: OdemeListeleri, secili: string): { deger: string; baslik: string }[] {
  const liste = l.cesitler.filter((c) => c.aktif || String(c.id) === secili)
    .map((c) => ({ deger: String(c.id), baslik: c.vadeli ? `${c.ad} … vadeli` : c.ad }));
  return [...liste, { deger: DIGER, baslik: 'Diğer (elle yazılır)' }];
}
export function yontemSecenekleri(l: OdemeListeleri, secili: string): { deger: string; baslik: string }[] {
  return l.yontemler.filter((y) => y.aktif || String(y.id) === secili).map((y) => ({ deger: String(y.id), baslik: y.ad }));
}

// Vadeli seçimde süre 1-999 tam sayı; ileti alanın altında.
export function odemeHatasi(s: OdemeSecimi, l: OdemeListeleri): string | null {
  if (!vadeliMi(s, l)) return null;
  return /^[1-9]\d{0,2}$/.test(s.sure.trim()) ? null : 'Vade süresi 1 ile 999 arasında tam sayı olmalı.';
}

// 4341 madde 5 (Risk r3): yalnız kullanıcı seçicide vadeli çeşit seçince ve vade alanı boşsa çağrılır; ay 30 gün sayılır.
export function vadeGunuOnerisi(s: OdemeSecimi, l: OdemeListeleri): string | null {
  if (!vadeliMi(s, l) || !/^[1-9]\d{0,2}$/.test(s.sure.trim())) return null;
  const n = Number(s.sure.trim()) * (s.birim === 'ay' ? 30 : 1);
  return n > 365 ? null : String(n);
}
