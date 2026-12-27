import { ETIKET_OLCULERI, TUR_TASARIMLARI, type EtiketOlcusu } from '#paylasilan/etiket-sabitleri.ts';
import type { KayitTuru, OzelOlcu, SablonTuru } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { a4OlurMu } from './a4.ts';
import { kayitSablonTuru } from './kayit-secimi.ts';
import { olcuCoz } from './ozel-olcu.ts';

// 4871: cihazın yazıcısı etiket ölçüsü başınadır; o ölçüdeki bütün etiketler (terminaldeki teslim etiketi de) oraya gider. Seçim cihazda
// kalır: yazıcı fiziksel olarak cihazın yanındadır, kişi başka bilgisayara geçince oradakini kullanır. Yazıcının geçerliliğini sunucu
// her baskıda yeniden denetler; burada yalnız seçim saklanır.
// 'ag' ve 'usb' (bu bilgisayarda eşleşmiş aygıt, 2953 c) tek dokunuşla basar; 'dosya' komut dosyası indirir, 'tarayici' Windows yazdırma
// penceresini açar. Son ikisi kişinin elini istediği için olay ekranlarında kendiliğinden kullanılmaz.
export type YaziciYolu = 'ag' | 'usb' | 'dosya' | 'tarayici';
// olcu: standart dışı rulo (3011 a); bu ölçüye takılı rulonun gerçek eni ve boyu, tasarım oraya orantılı basılır.
// kagit: Windows yazdırmada etiketler A4 kâğıda dizilir; yoksa her etiket kendi ölçüsünde ayrı sayfadır.
export interface OlcuYazicisi { yaziciId: number | null; yaziciAd: string; baglanti: YaziciYolu; olcu?: OzelOlcu; kagit?: 'a4' }
export type OlcuYazicilari = Partial<Record<EtiketOlcusu, OlcuYazicisi>>;
// turOlcusu: tür asıl ölçüsünden başka bir ölçüde basılacaksa o ölçü. gecis: eski (tür başına) seçimden geçerken bırakılan yazıcı adları.
interface CihazKaydi { yazicilar: OlcuYazicilari; turOlcusu: Partial<Record<SablonTuru, EtiketOlcusu>>; gecis: string[] }
const BOS: CihazKaydi = { yazicilar: {}, turOlcusu: {}, gecis: [] };

// Olay ekranlarının gördüğü biçim: yazıcı ve basılacak tasarım.
export type CihazBaglantisi = 'ag' | 'usb';
export interface CihazYazicisi { yaziciId: number; yaziciAd: string; sablonAnahtar: string; sablonAd: string; olcu?: OzelOlcu; baglanti?: CihazBaglantisi }

const ANAHTAR = 'coremes.etiket-merkezi.olcu-yazicisi';
const ESKI_ANAHTAR = 'coremes.etiket-merkezi.cihaz-yazicisi';

const nesneMi = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const olcuMu = (v: unknown): v is EtiketOlcusu => (ETIKET_OLCULERI as readonly unknown[]).includes(v);
const ozelOlcuCoz = (v: unknown): OzelOlcu | null => (nesneMi(v) ? olcuCoz(String(v.genislik), String(v.yukseklik)).olcu : null);
const jsonCoz = (ham: string | null): unknown => { if (ham === null) return null; try { return JSON.parse(ham) as unknown; } catch { return null; } };

export const turunOlculeri = (tur: SablonTuru): EtiketOlcusu[] => { const t = TUR_TASARIMLARI[tur] as Partial<Record<EtiketOlcusu, string>>; return ETIKET_OLCULERI.filter((o) => t[o] !== undefined); };
export const tasarimAnahtari = (tur: SablonTuru, olcu: EtiketOlcusu): string | null => (TUR_TASARIMLARI[tur] as Partial<Record<EtiketOlcusu, string>>)[olcu] ?? null;

function yaziciCoz(v: unknown, etiket?: EtiketOlcusu): OlcuYazicisi | null {
  if (!nesneMi(v) || typeof v.yaziciAd !== 'string') return null;
  const baglanti = v.baglanti ?? 'ag';
  if (baglanti !== 'ag' && baglanti !== 'usb' && baglanti !== 'dosya' && baglanti !== 'tarayici') return null;
  const id = v.yaziciId;
  const kimlikli = typeof id === 'number' && Number.isInteger(id) && id > 0;
  if (!kimlikli && baglanti !== 'tarayici') return null;
  const olcu = v.olcu === undefined ? null : ozelOlcuCoz(v.olcu);
  // Bozuk özel ölçüyle basılan etiket ruloya oturmaz: seçim yok sayılır, kişi yeniden seçer.
  if (v.olcu !== undefined && olcu === null) return null;
  const a4 = v.kagit === 'a4' && baglanti === 'tarayici' && etiket !== undefined && a4OlurMu(etiket);
  return { yaziciId: kimlikli ? id : null, yaziciAd: v.yaziciAd, baglanti, ...(a4 ? { kagit: 'a4' as const } : olcu ? { olcu } : {}) };
}

export function cihazKaydiniCoz(ham: string | null): CihazKaydi | null {
  const v = jsonCoz(ham);
  if (!nesneMi(v)) return null;
  const yazicilar: OlcuYazicilari = {};
  if (nesneMi(v.yazicilar)) for (const [o, y] of Object.entries(v.yazicilar)) { if (!olcuMu(o)) continue; const c = yaziciCoz(y, o); if (c) yazicilar[o] = c; }
  const turOlcusu: CihazKaydi['turOlcusu'] = {};
  if (nesneMi(v.turOlcusu)) for (const [t, o] of Object.entries(v.turOlcusu)) if (t in TUR_TASARIMLARI && olcuMu(o) && tasarimAnahtari(t as SablonTuru, o)) turOlcusu[t as SablonTuru] = o;
  return { yazicilar, turOlcusu, gecis: Array.isArray(v.gecis) ? v.gecis.filter((x): x is string => typeof x === 'string') : [] };
}

// Eski kayıt tür başınaydı. Aynı ölçüde tek yazıcı seçiliyse o kalır; farklı yazıcılar seçiliyse teslim etiketininki alınır (terminal
// durmasın) ve bırakılanlar kişiye bir kez söylenir.
export function eskiKayittan(ham: string | null): CihazKaydi {
  const v = jsonCoz(ham);
  if (!nesneMi(v)) return BOS;
  const kayit: CihazKaydi = { yazicilar: {}, turOlcusu: {}, gecis: [] };
  const turler = Object.keys(v).filter((t): t is SablonTuru => t in TUR_TASARIMLARI).sort((a, b) => Number(b === 'teslim') - Number(a === 'teslim'));
  for (const tur of turler) {
    const e = v[tur];
    const y = yaziciCoz(e);
    const olcu = nesneMi(e) && typeof e.sablonAnahtar === 'string' ? /-(\d+x\d+)(?:-|$)/.exec(e.sablonAnahtar)?.[1] : undefined;
    if (y === null || !olcuMu(olcu) || tasarimAnahtari(tur, olcu) === null) continue;
    if (olcu !== turunOlculeri(tur)[0]) kayit.turOlcusu[tur] = olcu;
    const onceki = kayit.yazicilar[olcu];
    if (onceki === undefined) kayit.yazicilar[olcu] = y;
    else if ((onceki.yaziciId !== y.yaziciId || onceki.baglanti !== y.baglanti) && !kayit.gecis.includes(y.yaziciAd)) kayit.gecis.push(y.yaziciAd);
  }
  return kayit;
}

function oku(): CihazKaydi {
  try { return cihazKaydiniCoz(localStorage.getItem(ANAHTAR)) ?? eskiKayittan(localStorage.getItem(ESKI_ANAHTAR)); } catch { return BOS; }
}
function yaz(k: CihazKaydi): void {
  try { localStorage.setItem(ANAHTAR, JSON.stringify(k)); } catch { /* depolama kapalı: seçim yok sayılır */ }
}

export const olcuYazicilari = (): OlcuYazicilari => oku().yazicilar;
export const gecistenKalanlar = (): string[] => oku().gecis;
export const gecisiGordu = (): void => yaz({ ...oku(), gecis: [] });
export function olcuYazicisiKaydet(olcu: EtiketOlcusu, y: OlcuYazicisi | null): void {
  const k = oku();
  const yazicilar = { ...k.yazicilar };
  if (y === null) delete yazicilar[olcu]; else yazicilar[olcu] = y;
  yaz({ ...k, yazicilar });
}
export function turOlcusuKaydet(tur: SablonTuru, olcu: EtiketOlcusu): void { const k = oku(); yaz({ ...k, turOlcusu: { ...k.turOlcusu, [tur]: olcu } }); }

// Türün bu cihazda basılacağı ölçü: seçilmiş ölçü, yoksa yazıcısı olan ilk ölçü, o da yoksa türün asıl ölçüsü.
export function turOlcusu(tur: SablonTuru): EtiketOlcusu {
  const { yazicilar, turOlcusu: secilen } = oku();
  const olculer = turunOlculeri(tur);
  const s = secilen[tur];
  return s !== undefined && yazicilar[s] ? s : olculer.find((o) => yazicilar[o]) ?? s ?? olculer[0]!;
}

// Olay ekranındaki "etiket bas" bu yazıcıya gider; o ölçüde tek dokunuşla basan yazıcı yoksa null (ekran Etiket Merkezi'ni açar).
export function kayitYazicisi(kayitTuru: KayitTuru): CihazYazicisi | null {
  const tur = kayitSablonTuru(kayitTuru);
  const olcu = turOlcusu(tur);
  const y = oku().yazicilar[olcu];
  if (!y || y.yaziciId === null || (y.baglanti !== 'ag' && y.baglanti !== 'usb')) return null;
  return { yaziciId: y.yaziciId, yaziciAd: y.yaziciAd, sablonAnahtar: tasarimAnahtari(tur, olcu)!, sablonAd: olcu, baglanti: y.baglanti, ...(y.olcu ? { olcu: y.olcu } : {}) };
}

// Tek tür için yazıcı seçimi (öteki modüllerin testleri de kullanır): türü o tasarımın ölçüsüne alır ve ölçünün yazıcısını yazar.
export function cihazYazicisiKaydet(tur: SablonTuru, y: CihazYazicisi | null): void {
  const olcu = y === null ? turOlcusu(tur) : turunOlculeri(tur).find((o) => tasarimAnahtari(tur, o) === y.sablonAnahtar);
  if (olcu === undefined) return;
  olcuYazicisiKaydet(olcu, y === null ? null : { yaziciId: y.yaziciId, yaziciAd: y.yaziciAd, baglanti: y.baglanti ?? 'ag', ...(y.olcu ? { olcu: y.olcu } : {}) });
  if (y !== null) turOlcusuKaydet(tur, olcu);
}
