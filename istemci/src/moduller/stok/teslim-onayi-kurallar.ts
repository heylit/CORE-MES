import type { OkutCozCevabi, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { miktarGirdisi } from './gorunum.ts';
import { teslimOkutIletisi } from './okut-akisi.ts';
import { adetGirdisi, adetMetni, stokMiktari } from './parca-adedi.ts';

// Terminalde okutulan malzeme kartı (RP) ve teslim etiketinin (TS) onay kutusu (4868). Saf: okuma cevabını karara, kutudaki sayıyı
// yazılacak miktara, alınanları tek sonuca çevirir. Hiçbiri kayıt yazmaz.

// Etiketin işi. Kart yoksa kimlik null; emirsiz malzemede emir null.
export interface OkunanIs { kart: { id: number | null; etiket: string; uretimEmriId: number | null }; buradakiMalzemeler: number[] }
// Teslim etiketinin kartı alındıktan sonra sunucuda bulunur; bunun için gereken okuma anahtarı.
export interface EtiketAnahtari { kod: string; uretimEmriId: number; isEmriId: number }
export type OkutmaKarari =
  // gelmeyen: kartın başka istasyona yolda olan teslim sayısı.
  | { tur: 'kutu'; teslimler: Teslim[]; gelmeyen: number; is: OkunanIs; anahtar: EtiketAnahtari | null }
  | { tur: 'yolda-yok'; is: OkunanIs | null; anahtar: EtiketAnahtari | null; ileti: string | null }
  | { tur: 'benim-degil' };

type TeslimOkutmasi = Extract<OkutCozCevabi, { tur: 'teslim' }>;
const EYLEMLI: readonly TeslimOkutmasi['eylem'][] = ['teslim-al', 'isi-ac', 'ise-git'];
// Okutanın kapsamındaki başka istasyonun etiketi: "teslim alın" denmez, yeri söylenir. Burada iş görecek etikette null.
export function etiketEngeli(c: TeslimOkutmasi, istasyonId: number | null): string | null {
  const t = c.teslim;
  const burada = istasyonId !== null && t.hedef.istasyonId === istasyonId;
  if (burada && EYLEMLI.includes(c.eylem)) return null;
  const hedef = t.hedef.ad ?? t.hedef.kod;
  if (!burada && c.eylem === 'teslim-al') return `${t.no}: yolda, hedef ${hedef}; orada teslim alınır.`;
  return !burada && EYLEMLI.includes(c.eylem) ? `${t.no}: iş ${hedef} istasyonunda.` : teslimOkutIletisi(c);
}

export function okutmaKarari(c: OkutCozCevabi, istasyonId: number | null): OkutmaKarari {
  if (c.tur === 'teslim') {
    const t = c.teslim;
    const ileti = etiketEngeli(c, istasyonId);
    if (ileti !== null) return { tur: 'yolda-yok', is: null, anahtar: null, ileti };
    const is: OkunanIs = { kart: { id: null, etiket: t.no, uretimEmriId: t.uretimEmriId }, buradakiMalzemeler: [t.malzemeId] };
    const anahtar = t.uretimEmriId === null || c.adim == null ? null : { kod: c.kod, uretimEmriId: t.uretimEmriId, isEmriId: c.adim.isEmriId };
    if (c.eylem === 'teslim-al') return { tur: 'kutu', teslimler: [t], gelmeyen: 0, is, anahtar };
    return { tur: 'yolda-yok', is, anahtar, ileti: t.uretimEmriId === null ? `${t.no}: teslim alınmış; emirsiz malzeme, iş açılmadı.` : null };
  }
  if (c.tur !== 'malzeme' || !c.refakat) return { tur: 'benim-degil' };
  const gelenler = c.gelenler ?? [];
  const buraya = istasyonId === null ? [] : gelenler.filter((t) => t.hedef.istasyonId === istasyonId);
  const is: OkunanIs = {
    kart: { id: c.refakat.id, etiket: c.refakat.etiket, uretimEmriId: c.refakat.uretimEmriId },
    buradakiMalzemeler: istasyonId === null ? [] : [...new Set((c.kartSatirlari ?? []).filter((x) => x.istasyonId === istasyonId).map((x) => x.malzemeId))],
  };
  return buraya.length === 0 ? { tur: 'yolda-yok', is, anahtar: null, ileti: null } : { tur: 'kutu', teslimler: buraya, gelmeyen: gelenler.length - buraya.length, is, anahtar: null };
}

export interface KutuSayisi { miktar: string; engel: string | null; not: string | null; fazla: boolean }
const sayi = (girdi: string): number => (girdi.trim() === '' ? NaN : Number(miktarGirdisi(girdi)));
// Teslim ya da sepet satırı: sayısı düzeltilen her şey.
export type Sayilan = Pick<Teslim, 'miktar' | 'birAdet' | 'birim'>;
const adetMi = (t: Sayilan): boolean => (t.birAdet !== undefined || t.birim === undefined) && Number.isInteger(sayi(adetGirdisi(t.miktar, t)));
// Kutudaki sayının stok miktarı. Yazılamayacak sayıda onay kapanır ve nedeni yazar; sayı kendiliğinden düzeltilmez.
function sayiEngeli(girdi: string, t: Sayilan, sifir: string): string | null {
  const n = sayi(girdi);
  if (!Number.isFinite(n)) return 'Sayıyı yazın.';
  if (n <= 0) return sifir;
  return adetMi(t) && !Number.isInteger(n) ? 'Adet tam sayı olmalı.' : null;
}
export function kutuSayisi(girdi: string, t: Sayilan): KutuSayisi {
  const engel = sayiEngeli(girdi, t, 'Hiç gelmediyse Almıyorum deyin.');
  if (engel !== null) return { miktar: t.miktar, engel, not: null, fazla: false };
  const miktar = stokMiktari(girdi, t.miktar, t);
  const fark = Math.round((Number(miktar) - Number(t.miktar)) * 1000) / 1000;
  if (fark === 0) return { miktar: t.miktar, engel: null, not: null, fazla: false };
  const farki = adetMetni(Math.abs(fark).toFixed(3), t);
  return {
    miktar, engel: null, fazla: fark > 0,
    not: fark > 0 ? `Gönderilen ${adetMetni(t.miktar, t)}; ${farki} fazla. Gönderenin yerinde serbestse oradan düşülür ve gönderene bildirilir.`
      : `Gönderilen ${adetMetni(t.miktar, t)}; ${farki} gönderende kalır.`,
  };
}
// Duran parçanın taşınacak sayısı: orada olandan fazlası taşınamaz.
export function tasinanSayi(girdi: string, x: Sayilan, nerede: string): { miktar: string; engel: string | null } {
  const engel = sayiEngeli(girdi, x, 'Sayı sıfır olamaz; vazgeçeceksen Vazgeç de.');
  if (engel !== null) return { miktar: x.miktar, engel };
  const miktar = stokMiktari(girdi, x.miktar, x);
  if (Number(miktar) === Number(x.miktar)) return { miktar: x.miktar, engel: null };
  return Number(miktar) > Number(x.miktar) ? { miktar, engel: `${nerede} ${adetMetni(x.miktar, x)} var, fazlası taşınamaz.` } : { miktar, engel: null };
}
// Eksi ve artı düğmesi: 1 ile gönderilen arasında kalır, sınırda null (sönük). Fazlası yalnız yazılarak girilir.
export function sayiAdimi(girdi: string, yon: -1 | 1, t: Sayilan): string | null {
  const n = sayi(girdi), enCok = sayi(adetGirdisi(t.miktar, t));
  if (!Number.isFinite(n)) return null;
  const y = Math.round((n + yon) * 1000) / 1000;
  if (yon > 0) return n >= enCok ? null : adetGirdisi(String(Math.min(y, enCok)), {});
  return y <= 0 ? null : adetGirdisi(String(y), {});
}

export interface TeslimSonucu {
  kart: OkunanIs['kart'];
  alinan: number; alinmayan: number; hatalar: string[]; buradakiMalzemeler: number[];
  // Alınan toplam miktar birimiyle ("40 adet"); birimler farklıysa ayrı ayrı yazılır.
  alinanMiktar: string | null;
  alinanTeslimIdler: number[];
  // Kutuda onaylananların hepsi alındı. false: alınamayan var ya da kutu istasyon, kişi değişince kapandı; iş kendiliğinden açılmaz.
  tamam: boolean;
}
export function teslimSonucu(k: { is: OkunanIs; teslimler: readonly Teslim[]; gelmeyen: number }, alinanlar: readonly { t: Teslim; miktar: string }[], hatalar: string[], kesildi: boolean): TeslimSonucu {
  const olculer = new Map<string, { t: Teslim; toplam: number }>();
  for (const { t, miktar } of alinanlar) {
    const a = `${String(t.birAdet ?? '')}|${t.birim ?? ''}`;
    olculer.set(a, { t, toplam: (olculer.get(a)?.toplam ?? 0) + Number(miktar) });
  }
  return {
    kart: k.is.kart, alinan: alinanlar.length, alinmayan: k.teslimler.length - alinanlar.length + k.gelmeyen, hatalar,
    buradakiMalzemeler: [...new Set([...alinanlar.map((x) => x.t.malzemeId), ...(k.is.kart.id === null ? [] : k.is.buradakiMalzemeler)])],
    alinanMiktar: alinanlar.length === 0 ? null : [...olculer.values()].map((x) => adetMetni(x.toplam.toFixed(3), x.t)).join(' ve '),
    alinanTeslimIdler: alinanlar.map((x) => x.t.id),
    tamam: hatalar.length === 0 && !kesildi,
  };
}
