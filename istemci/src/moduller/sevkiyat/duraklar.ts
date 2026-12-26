// 4935: aracın durakları ve durağın irsaliyeleri. Her kalem ayrı iştir; sevk planı, Yükle adımı, Yükleme ve terminal aynı durak sayısını buradan okur.
import type { GunPlaniCevabi, Is, Nokta, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { duraklaraAyir, irsaliyeAnahtari, irsaliyelereAyir, irsaliyeTuru, type DurakIrsaliyesi, type SevkDuragi } from '#paylasilan/sevk-duragi.ts';
import { durakPaletiGecerli } from '#paylasilan/sevk-yuku.ts';
import { miktarMetni, tarihMetni } from './bicim.ts';
import { malsizMi } from './isler.ts';

export type Durak = SevkDuragi<Is>;
export type Irsaliye = DurakIrsaliyesi<Is>;
export type IsKalemleri = ReadonlyMap<number, TumIsSatiri[]>;
export interface AracYuku { aracId: number; ad: string; duraklar: Durak[] }

export function aracYukleri(veri: GunPlaniCevabi, isler: ReadonlyMap<number, Is>): AracYuku[] {
  return veri.rotalar.filter((r) => r.ogeler.length > 0)
    .map((r) => ({ aracId: r.aracId, ad: veri.araclar.find((a) => a.id === r.aracId)?.ad ?? 'Araç', duraklar: duraklaraAyir(r.ogeler, isler) }));
}
// Yüklenecek araçlar: yalnız onaylılar. Götürülemeyen işin durağı geçmiştir, yükü bu araçta beklenmez.
export function onayliYukler(veri: GunPlaniCevabi, isler: ReadonlyMap<number, Is>): AracYuku[] {
  const kalmayan = new Set(veri.sonuclar.filter((s) => s.sonuc === 'yapilamadi').map((s) => `${String(s.aracId)}|${String(s.isId)}`));
  return aracYukleri({ ...veri, rotalar: veri.rotalar.filter((r) => veri.onaylandi !== null || r.onaylandi !== null)
    .map((r) => ({ ...r, ogeler: r.ogeler.filter((o) => !('isId' in o) || !kalmayan.has(`${String(r.aracId)}|${String(o.isId)}`)) })) }, isler);
}

// Durağa bir kez girilen palet sayısı kayıtlı planda bu iş için geçerli mi; kalemlerinden biri ayrılmışsa geçersizdir.
export const durakPaletiGecerliMi = (is: Is, yukler: readonly AracYuku[]): boolean =>
  is.durakPaleti != null && yukler.some((a) => a.duraklar.some((d) => durakPaletiGecerli(d.isler, is.durakPaleti!)));

// Aktarma iki durakta geçer: kalemi ve irsaliyesi bırakışındadır, alış durağında yüklenecek kalem yoktur.
export const durakKalemleri = (d: Durak, kalemler: IsKalemleri): TumIsSatiri[] =>
  d.isler.flatMap((is) => (d.alis && is.tur === 'aktarma' ? [] : kalemler.get(is.id) ?? []));
export const malsizIs = (is: Is, kalemler: IsKalemleri): boolean => (kalemler.get(is.id) ?? []).some(malsizMi);
// İrsaliye ve kontrol listesi yalnız mal taşınan işlerde sorulur.
export const malliDurak = (d: Durak, kalemler: IsKalemleri): Durak => ({ ...d, isler: d.isler.filter((is) => !malsizIs(is, kalemler)) });
export const durakIrsaliyeleri = (d: Durak, kalemler: IsKalemleri): Irsaliye[] => irsaliyelereAyir(malliDurak(d, kalemler), (is) => irsaliyeAnahtari(kalemler.get(is.id)?.[0]));

export function durakBasligi(d: Durak, noktalar: ReadonlyMap<number, Nokta>): string {
  const ad = (id: number | null) => (id === null ? '?' : noktalar.get(id)?.ad ?? '?');
  const [is] = d.isler;
  if (d.isler.length !== 1 || is?.tur !== 'aktarma') return ad(d.noktaId);
  return d.alis ? `${ad(is.alisNoktasiId)} → ${ad(is.birakisNoktasiId)}` : `${ad(is.birakisNoktasiId)} ← ${ad(is.alisNoktasiId)}`;
}

export const kalemAdi = (k: TumIsSatiri): string => k.malzemeAd ?? k.aciklama ?? k.emirNo ?? 'Kalem';
export const adetMetni = (k: TumIsSatiri): string => (k.adet === null ? '' : miktarMetni(k.adet, k.birim));

// Numarası yazılabilen işler: sonucu girilmiş işin numarası değişmez.
const acikIsler = (i: Irsaliye): Is[] => i.isler.filter((is) => is.durum !== 'tamamlandi');
// Eksik numara yazılırken yazılmış olan işler değişmez; düzeltmede irsaliyenin bütün işleri birlikte değişir.
export const numarasizIsler = (i: Irsaliye): Is[] => acikIsler(i).filter((is) => is.belgeNo === null);
export const duzeltilecekIsler = (i: Irsaliye): Is[] => (i.onceki ? numarasizIsler(i) : acikIsler(i));

export function irsaliyeMetni(d: Durak, irsaliyeler: readonly Irsaliye[]): string {
  if (irsaliyeler.length === 0) return d.isler.some((is) => is.tur === 'aktarma') ? 'bırakışta' : 'gerekmez';
  const nolar = [...new Set(irsaliyeler.flatMap((i) => (i.belgeNo === null ? [] : [i.belgeNo])))];
  const eksik = irsaliyeler.filter((i) => i.eksik).length;
  return nolar.length === 0 ? 'yazılmadı' : [...nolar, ...(eksik > 0 ? [`${String(eksik)} eksik`] : [])].join(', ');
}

// Aynı durakta birden çok irsaliye varsa hangisi olduğu firmasıyla, aynı firmada türüyle söylenir.
export function irsaliyeAdi(i: Irsaliye, hepsi: readonly Irsaliye[], kalemler: IsKalemleri): string {
  if (hepsi.length === 1) return 'İrsaliye no';
  const k = kalemler.get(i.isler[0]!.id)?.[0];
  const tur = irsaliyeTuru(k?.kaynak ?? null);
  const ad = tur === null ? (k ? kalemAdi(k) : i.isler[0]!.aciklama ?? 'Elle açılmış iş') : k?.firmaAd ?? kalemAdi(k!);
  const ayni = hepsi.filter((x) => kalemler.get(x.isler[0]!.id)?.[0]?.firmaId === k?.firmaId);
  if (tur === null || ayni.length === 1) return ad;
  return ayni.some((x) => irsaliyeTuru(kalemler.get(x.isler[0]!.id)?.[0]?.kaynak ?? null) !== tur) ? `${ad} · ${tur === 'fason' ? 'fason' : 'satış'}` : `${ad} · ${kalemAdi(k!)}`;
}
export const isAdi = (is: Is, kalemler: IsKalemleri): string => {
  const k = kalemler.get(is.id)?.[0];
  return k ? [kalemAdi(k), adetMetni(k), k.siparisNo ?? k.emirNo ?? ''].filter(Boolean).join(' · ') : is.aciklama ?? 'Kalemsiz iş';
};
// Dar sütunda satır başlığı malı taşır; sipariş ya da emir numarası ayrıntı satırına iner.
export function malVeNo(is: Is, kalemler: IsKalemleri): { mal: string; no: string } {
  const k = kalemler.get(is.id)?.[0], tam = is.aciklama ?? isAdi(is, kalemler);
  const no = [k?.siparisNo, k?.emirNo].find((n) => n && tam.endsWith(` · ${n}`)) ?? '';
  return { mal: no ? tam.slice(0, -no.length - 3) : tam, no };
}

// Önceki seferden kalan numara, hangi kalemin olduğu ile: aynı durakta öteki kalemin numarası yazılırken karışmasın.
export function oncekiMetni(i: Irsaliye, kalemler: IsKalemleri): string | null {
  if (i.onceki === null) return null;
  const adlar = i.isler.filter((is) => is.belgeNo !== null).map((is) => isAdi(is, kalemler)).join('; ');
  return `Önceki seferden${i.onceki.tarih ? ` (${tarihMetni(i.onceki.tarih)})` : ''} kalan numara: ${i.onceki.belgeNo} (${adlar}). O kalemin numarası değişmez.`;
}

// Kısmi çıkışın bu araçta olmayan kalanı: durağın çıkmış kalemiyle aynı siparişin ya da emrin, işe girmemiş gidiş kalemi.
export function aractaOlmayanlar(durakKalemi: readonly TumIsSatiri[], satirlar: readonly TumIsSatiri[]): TumIsSatiri[] {
  const cikan = durakKalemi.filter((k) => k.asama === 'tamamlandi' && (k.kaynak === 'urun' || k.kaynak === 'siparis'));
  return satirlar.filter((s) => s.is === null && s.yon === 'gidis' && cikan.some((k) => k.kaynak === s.kaynak
    && (k.uretimEmriId !== null ? k.uretimEmriId === s.uretimEmriId : k.siparisNo !== null && k.siparisNo === s.siparisNo && k.malzemeNo === s.malzemeNo)));
}
