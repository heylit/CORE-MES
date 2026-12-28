import type { KmEtkilenenSorusu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { RedPayi, UygunsuzlukAdayi } from '../stok/disari.ts';
import { kirmiziNedeni } from './karantina-kurallar.ts';
import { bindeMetni, binde, UYGUNSUZLUK_KAPALI, UYGUNSUZLUK_KOLEKSIYONU } from './kurallar.ts';

// 5385: etkilenen miktar, kırmızı olması gereken toplamdır; zaten kırmızı olan parça bu sayıya girer. Hangi parça olduğu tek anlamlı değilse sistem
// seçmez, kişiye sorar (saf hesap). Miktarlar stok biriminde, binde tam sayıdır.

type Govde = Readonly<Record<string, unknown>>;
type SoruSatiri = KmEtkilenenSorusu['etkilenenParcalar']['satirlar'][number];

// Kırmızının nereden geldiği; aynı yerde iki nedenle kırmızı duran parça iki satırdır.
type KirmiziKaynagi = Pick<RedPayi, 'tur' | 'sahip' | 'neden'>;
interface Yer { partiId: number; konumId: number; statuId: number | null }
export interface EtkilenenAday extends Yer {
  // Adımdan geçmiş parçanın adı; işlenmemişte null.
  parca: string | null; konum: string; kalite: UygunsuzlukAdayi['kalite']; kirmizi: KirmiziKaynagi | null;
  // Seçilemeyenler. yolda: yoldaki teslime ayrılmış. kendi: bu kaydın ayırdığı. hatali: ayrılmış hatalı parça; kırmızıya alınsa kararı stokta
  // yazacak parça bulamazdı.
  yolda: boolean; kendi: boolean; hatali: boolean;
  miktar: bigint;
}
export interface SecilenParca { aday: EtkilenenAday; miktar: bigint }

const metin = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const topla = (l: readonly { miktar: bigint }[]): bigint => l.reduce((t, x) => t + x.miktar, 0n);
const ayniKaynak = (a: KirmiziKaynagi, b: KirmiziKaynagi): boolean => a.tur === b.tur && a.sahip === b.sahip && a.neden === b.neden;
const ayniYer = (a: Yer, b: Yer): boolean => a.partiId === b.partiId && a.konumId === b.konumId && a.statuId === b.statuId;
export const secilebilir = (a: EtkilenenAday): boolean => !a.yolda && !a.kendi && !a.hatali;

// ---- Kayıtta duran sayılmış kırmızı ---------------------------------------------------------------------------------------------
// Bu kayda sayılan ama başka nedenle zaten kırmızı olan parça: stok hareketi yazılmaz, kayıtta sunucunun alanı olarak durur.
export const KIRMIZI_SAYILAN_ALANI = 'kirmiziSayilan';
// sayildi, kapandi: parça sayıldığında ve kayıt kapandığında stoktaki son hareket; sonra çıkan kırmızı onlardan ayrılır.
export interface SayilanKirmizi extends Yer, KirmiziKaynagi { miktar: bigint; sayildi?: number; kapandi?: number }

export function sayilanKirmizilar(govde: Govde | null): SayilanKirmizi[] {
  const l = govde?.[KIRMIZI_SAYILAN_ALANI];
  return Array.isArray(l) ? (l as (Omit<SayilanKirmizi, 'miktar'> & { miktar: string })[]).map((x) => ({ ...x, miktar: binde(x.miktar) })) : [];
}
// İstemcinin gönderdiği değer sayılmaz: verilmezse kaydın önceki değeri durur.
export function sayilaniYaz(koleksiyon: string, onceki: Govde | null, govde: Govde, sayilan: readonly SayilanKirmizi[] | null): Record<string, unknown> {
  if (koleksiyon !== UYGUNSUZLUK_KOLEKSIYONU) return govde;
  const { [KIRMIZI_SAYILAN_ALANI]: _istemci, ...kalan } = govde;
  // Açık kaydın lotu da iş emri de silindiyse sayılan bir şey kalmaz.
  const bagsiz = metin(govde.durum) !== UYGUNSUZLUK_KAPALI && metin(govde.lot) === '' && metin(govde.emir) === '';
  const deger = bagsiz ? undefined : sayilan === null ? onceki?.[KIRMIZI_SAYILAN_ALANI] : sayilan.length === 0 ? undefined : sayilan.map((x) => ({ ...x, miktar: bindeMetni(x.miktar) }));
  return deger === undefined ? kalan : { ...kalan, [KIRMIZI_SAYILAN_ALANI]: deger };
}
// Kapanan kaydın saydığına, kapanış anındaki son stok hareketini yazar.
export function sayilaniKapat(govde: Govde, sonHareket: number): Record<string, unknown> {
  const l = govde[KIRMIZI_SAYILAN_ALANI];
  return Array.isArray(l) ? { ...govde, [KIRMIZI_SAYILAN_ALANI]: (l as Record<string, unknown>[]).map((x) => ({ ...x, kapandi: sonHareket })) } : govde;
}
export function sayilanaEkle(sayilan: readonly SayilanKirmizi[], secilenler: readonly SecilenParca[], sonHareket: number): SayilanKirmizi[] {
  const sonuc = sayilan.map((x) => ({ ...x }));
  for (const { aday: { partiId, konumId, statuId, kirmizi }, miktar } of secilenler) {
    if (kirmizi === null || miktar <= 0n) continue;
    const yeni = { partiId, konumId, statuId, ...kirmizi, miktar, sayildi: sonHareket };
    const ayni = sonuc.find((x) => ayniYer(x, yeni) && ayniKaynak(x, yeni));
    if (ayni === undefined) sonuc.push(yeni); else ayni.miktar += miktar;
  }
  return sonuc;
}

// ---- Adaylar --------------------------------------------------------------------------------------------------------------------
// Sıra stoğunkidir. satirlar: lotların stok satırları; redler: aynı lotların kırmızısı, nereden geldiğiyle. sayilan: bu kayda daha önce sayılan kırmızı yeniden seçilemez;
// parça sonradan yer değiştirdiyse yeni yerinden düşer.
export function etkilenenAdaylar(
  satirlar: readonly UygunsuzlukAdayi[], redler: ReadonlyMap<number, { paylar: readonly RedPayi[] }>, sayilan: readonly SayilanKirmizi[], kimlik: string,
): EtkilenenAday[] {
  const adaylar: EtkilenenAday[] = [];
  for (const s of satirlar) {
    const yer = { partiId: s.partiId, konumId: s.konumId, statuId: s.statuId, parca: s.statuAdi, konum: s.konum, kalite: s.kalite, hatali: s.hatali };
    if (s.kalite !== 'red') {
      adaylar.push({ ...yer, kirmizi: null, yolda: false, kendi: false, miktar: s.miktar - s.yolda }, { ...yer, kirmizi: null, yolda: true, kendi: false, miktar: s.yolda });
      continue;
    }
    for (const { tur, sahip, neden, miktar } of (redler.get(s.partiId)?.paylar ?? []).filter((p) => p.konumId === s.konumId && p.statuId === s.statuId)) {
      const kirmizi = { tur, sahip, neden };
      const ayni = adaylar.find((a) => a.kirmizi !== null && ayniYer(a, yer) && ayniKaynak(a.kirmizi, kirmizi));
      if (ayni === undefined) adaylar.push({ ...yer, kirmizi, yolda: false, kendi: sahip === kimlik, miktar }); else ayni.miktar += miktar;
    }
  }
  const dus = (x: SayilanKirmizi, uyar: (a: EtkilenenAday) => boolean): void => {
    for (const a of adaylar.filter((y) => y.partiId === x.partiId && y.kirmizi !== null && ayniKaynak(y.kirmizi, x) && uyar(y))) {
      const m = enAz(a.miktar, x.miktar);
      a.miktar -= m;
      x.miktar -= m;
    }
  };
  const eski = sayilan.map((x) => ({ ...x }));
  for (const x of eski) dus(x, (a) => ayniYer(a, x));
  for (const x of eski) dus(x, () => true);
  return adaylar.filter((a) => a.miktar > 0n);
}
const anahtari = (a: EtkilenenAday): string => [a.partiId, a.konumId, a.statuId, a.kalite, a.kirmizi?.tur, a.kirmizi?.neden, a.kirmizi?.sahip, a.yolda ? 'yolda' : ''].map((x) => String(x ?? '')).join('|');

// ---- Seçim ----------------------------------------------------------------------------------------------------------------------
export interface EtkilenenCevabi { anahtar: string; miktar: string }
export type EtkilenenSonucu = { secilen: SecilenParca[] } | { soru: 'etkilenenGerekli' | 'etkilenenDegisti' | 'etkilenenFazla' };

// istenen: kaydın daha ayıracağı; miktarı boş kayıtta null (lotun hepsi). Hepsi etkilenmişse ya da tek satır varsa hangisi olduğu fark etmez, sorulmaz.
export function etkilenenSecimi(adaylar: readonly EtkilenenAday[], istenen: bigint | null, cevap: readonly EtkilenenCevabi[] | undefined): EtkilenenSonucu {
  const secilenler = adaylar.filter(secilebilir);
  const hepsi = secilenler.map((aday) => ({ aday, miktar: aday.miktar }));
  if (istenen === null) return { secilen: hepsi };
  if (istenen <= 0n || secilenler.length === 0) return { secilen: [] };
  if (cevap !== undefined) {
    const secilen = cevap.map((c) => ({ aday: secilenler.find((a) => anahtari(a) === c.anahtar), miktar: binde(c.miktar) }));
    if (secilen.some(({ aday, miktar }) => miktar > (aday?.miktar ?? 0n))) return { soru: 'etkilenenDegisti' };
    if (topla(secilen) > istenen) return { soru: 'etkilenenFazla' };
    return { secilen: secilen.filter((x): x is SecilenParca => x.aday !== undefined && x.miktar > 0n) };
  }
  const duranlar = adaylar.filter((a) => !a.kendi);
  if (topla(duranlar) <= istenen) return { secilen: hepsi };
  return duranlar.length === 1 ? { secilen: [{ aday: duranlar[0]!, miktar: istenen }] } : { soru: 'etkilenenGerekli' };
}
// Sistemin yazdığı kayıt sormaz: kırmızı olmayan parça stok sırasıyla ayrılır.
export function siraylaSecim(adaylar: readonly EtkilenenAday[], istenen: bigint): SecilenParca[] {
  let kalan = istenen;
  const secilen: SecilenParca[] = [];
  for (const aday of adaylar.filter((a) => secilebilir(a) && a.kirmizi === null)) {
    const miktar = enAz(kalan, aday.miktar);
    if (miktar <= 0n) break;
    kalan -= miktar;
    secilen.push({ aday, miktar });
  }
  return secilen;
}

// ---- Soru -----------------------------------------------------------------------------------------------------------------------
const hali = (a: EtkilenenAday): SoruSatiri['hal'] => (a.kendi ? 'kendi' : a.hatali ? 'hatali' : a.yolda ? 'yolda' : a.kirmizi !== null || a.kalite === 'red' ? 'kirmizi' : a.kalite);

// Kişi önce adımdan geçmiş, kullanılabilir duran parçayı görür (en ileri adım başta), zaten kırmızı olan sondadır: dalgınlıkla ilk satıra yazılırsa
// hatalı parça serbest kalmaz, fazladan sağlam ayrılır.
function sirasi(a: EtkilenenAday): number {
  if (a.kendi) return 6;
  if (a.hatali) return 5;
  if (a.yolda) return 4;
  if (a.kirmizi !== null) return 3;
  if (a.kalite === 'karar_bekliyor') return 1;
  return a.parca === null ? 2 : 0;
}
const parcaAdi = (a: EtkilenenAday): string => a.parca ?? '';
const sorulacakSira = (l: readonly EtkilenenAday[]): EtkilenenAday[] =>
  [...l].sort((a, b) => sirasi(a) - sirasi(b) || parcaAdi(b).localeCompare(parcaAdi(a), 'tr', { numeric: true }));

export function etkilenenSorusu(
  adaylar: readonly EtkilenenAday[], istenen: bigint, onceki: bigint,
  // kod: parçanın malzeme kodu; adımdan geçmiş parçası olmayan lotta satırın adı odur. uygunsuzlukNo: silinmişse null.
  lotlar: ReadonlyMap<number, { lotNo: string; birim: string; kod: string }>, uygunsuzlukNo: (kimlik: string) => string | null,
): KmEtkilenenSorusu {
  const lotu = (a: EtkilenenAday) => lotlar.get(a.partiId)!;
  const partiler = [...new Set(adaylar.map((a) => a.partiId))], birimler = new Set(partiler.map((p) => lotlar.get(p)!.birim));
  const islenmisVar = new Set(adaylar.filter((a) => a.parca !== null).map((a) => a.partiId));
  return {
    etkilenenParcalar: {
      lotlar: partiler.map((p) => lotlar.get(p)!.lotNo), miktar: bindeMetni(istenen), onceki: onceki > 0n ? bindeMetni(onceki) : null, birim: birimler.size === 1 ? [...birimler][0]! : '',
      satirlar: sorulacakSira(adaylar).map((a) => ({
        anahtar: anahtari(a), hal: hali(a), enCok: bindeMetni(a.miktar), birim: lotu(a).birim,
        parca: a.parca !== null ? `${a.parca} bitmiş` : islenmisVar.has(a.partiId) ? 'İşlenmemiş malzeme' : lotu(a).kod,
        aciklama: [...(partiler.length > 1 ? [lotu(a).lotNo] : []), a.konum, ...(a.kirmizi === null || a.kendi ? [] : [kirmiziNedeni(a.kirmizi, uygunsuzlukNo)])].join(', '),
      })),
    },
  };
}
