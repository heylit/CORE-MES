import { HATALI_KURUL_BIRIM_ADLARI } from '#paylasilan/sozlesme/hatali-kurul-sabitleri.ts';
import type { KmHataliKurulu } from '#paylasilan/sozlesme/kalite-merkezi-kurul.ts';
import { sadelestir } from '../../../../ortak/veri/arama-metni.ts';
import { arsivlikMi } from '../arsiv.ts';
import { adimSayisi, gecikti } from '../dof/dof-kurallari.ts';
import { KAPALI, MRB_KARAR_BEKLIYOR } from '../sabitler.ts';
import type { Dof, Ncr, Vir } from '../tipler.ts';
import { bekleyenGun, musteriMrb, VIR_KAPALI, VIR_TASLAK } from '../vir/vir-kurallari.ts';

// Uygunsuzluk listesinin satırı: uygunsuzluk, ona bağlı DÖF ve müşteri onayı talepleri (VIR). Uygunsuzluğu olmayan ya da silinmiş DÖF ve
// VIR kendi satırıdır. Aşama saklanmaz, üç belgeden ve kuruldan hesaplanır.
export interface Olay {
  id: string;
  ncr: Ncr | null;
  dofler: readonly Dof[];
  virler: readonly Vir[];
  // İmza bekleyen ya da reddi çözülmemiş kurul.
  kurul: KmHataliKurulu | null;
}
export type AcikAsama = 'karar' | 'musteri' | 'dof' | 'kapanis';
export type Asama = AcikAsama | 'kapali';
export const OLAY_SUZGECLERI = ['acik', 'karar', 'musteri', 'dof', 'kapanis', 'geciken', 'kapali', 'arsiv'] as const;
export type OlaySuzgeci = (typeof OLAY_SUZGECLERI)[number];

export const ASAMA_ADI: Readonly<Record<Asama, string>> = { karar: 'Karar bekliyor', musteri: 'Müşteri onayı', dof: 'DÖF sürüyor', kapanis: 'Kapanış bekliyor', kapali: 'Kapalı' };
export const SUZGEC_ADI: Readonly<Record<OlaySuzgeci, string>> = { ...ASAMA_ADI, acik: 'Açık', geciken: 'Geciken', arsiv: 'Arşiv' };

export const olaySuzgeciOku = (d: string | null): OlaySuzgeci => OLAY_SUZGECLERI.find((s) => s === d) ?? 'acik';

const MUSTERIDE = 'Müşteride';
export const CEVAP_GELDI = 'Karar geldi';
export const virDurumu = (v: Vir): string => v.durum || VIR_TASLAK;
export const kapandiMi = (r: { durum?: string | undefined } | null): boolean => r?.durum === KAPALI;
export const kararsizMi = (n: Ncr): boolean => (n.mrb ?? '').trim() === '' || n.mrb === MRB_KARAR_BEKLIYOR;

export function olaylariKur(v: { ncr: readonly Ncr[]; capa: readonly Dof[]; vir: readonly Vir[] }, kurullar: readonly KmHataliKurulu[] = []): Olay[] {
  const kimlikler = new Set(v.ncr.map((n) => n._id));
  const grupla = <T extends { ncrRef?: string }>(l: readonly T[]): { bagli: Map<string, T[]>; bagsiz: T[] } => {
    const bagli = new Map<string, T[]>(), bagsiz: T[] = [];
    for (const r of l) {
      if (!r.ncrRef || !kimlikler.has(r.ncrRef)) bagsiz.push(r);
      else bagli.set(r.ncrRef, [...(bagli.get(r.ncrRef) ?? []), r]);
    }
    return { bagli, bagsiz };
  };
  const dof = grupla(v.capa), vir = grupla(v.vir);
  const kurulu = new Map(kurullar.flatMap((k) => (k.ncrKimlik !== undefined && (k.hal === 'bekliyor' || k.redBekliyor) ? [[k.ncrKimlik, k] as const] : [])));
  return [
    ...v.ncr.map((n): Olay => ({ id: n._id, ncr: n, dofler: dof.bagli.get(n._id) ?? [], virler: vir.bagli.get(n._id) ?? [], kurul: kurulu.get(n._id) ?? null })),
    ...dof.bagsiz.map((d): Olay => ({ id: d._id, ncr: null, dofler: [d], virler: [], kurul: null })),
    ...vir.bagsiz.map((x): Olay => ({ id: x._id, ncr: null, dofler: [], virler: [x], kurul: null })),
  ];
}

export function acikAsamalar({ ncr, dofler, virler, kurul }: Olay): AcikAsama[] {
  const var_ = (d: string): boolean => virler.some((v) => virDurumu(v) === d);
  const acik = ncr !== null && !kapandiMi(ncr), kararsiz = acik && kararsizMi(ncr);
  // Uygunsuzluğu olmayan talebin kararı yazılacak yer yoktur; taslağı da gönderilecek iştir.
  const taslak = (ncr === null || kararsiz) && var_(VIR_TASLAK), musteride = var_(MUSTERIDE), dofAcik = dofler.some((d) => !kapandiMi(d));
  const sonuc: AcikAsama[] = [];
  if ((kararsiz && !taslak && !musteride) || kurul !== null) sonuc.push('karar');
  if (taslak || musteride) sonuc.push('musteri');
  if (dofAcik) sonuc.push('dof');
  if (!dofAcik && !musteride && !taslak && kurul === null && ((acik && !kararsiz) || (!acik && var_(CEVAP_GELDI)))) sonuc.push('kapanis');
  return sonuc;
}
export const asama = (o: Olay): Asama => acikAsamalar(o)[0] ?? 'kapali';

export const olayGecikti = (o: Olay, bugun: string): boolean => o.dofler.some((d) => gecikti(d, bugun));
export const olayTermini = (o: Olay): string | null => o.dofler.filter((d) => !kapandiMi(d) && d.termin).map((d) => d.termin!).sort()[0] ?? null;
const olayArsivde = (o: Olay): boolean => asama(o) === 'kapali' && (o.ncr === null || arsivlikMi('ncr', o.ncr)) && o.dofler.every((d) => arsivlikMi('capa', d))
  && o.virler.every((v) => (o.ncr !== null && virDurumu(v) === VIR_TASLAK) || arsivlikMi('vir', v));

export function olayUyar(o: Olay, s: OlaySuzgeci, bugun: string): boolean {
  const a = acikAsamalar(o);
  if (s === 'arsiv') return olayArsivde(o);
  if (s === 'kapali') return a.length === 0 && !olayArsivde(o);
  if (s === 'acik') return a.length > 0;
  return s === 'geciken' ? olayGecikti(o, bugun) : a.includes(s);
}

// Şeritteki sayı listenin Açık süzgecindeki sayıdır.
export function acikOlaySayisi(l: readonly Olay[]): { n: number; kotu: boolean } {
  const acik = l.filter((o) => acikAsamalar(o).length > 0);
  return { n: acik.length, kotu: acik.some((o) => o.ncr?.ciddiyet === 'Kritik') };
}

export const gonderilmemisTalep = (o: Olay): Vir | null => (o.ncr === null || (!kapandiMi(o.ncr) && kararsizMi(o.ncr)) ? null : o.virler.find((v) => virDurumu(v) === VIR_TASLAK) ?? null);

// Aşamanın altındaki kısa not.
export function asamaNotu(o: Olay, bugun: string, kirmiziKalan?: string): string {
  const a = acikAsamalar(o), notlar: string[] = [];
  if (o.kurul !== null) notlar.push(o.kurul.redBekliyor ? 'Kurul uygun bulmadı' : `Kurul ${String(o.kurul.satirlar.filter((s) => s.imza !== null).length)}/${String(o.kurul.satirlar.length)} imza`);
  if (a.includes('musteri')) {
    const giden = o.virler.find((v) => virDurumu(v) === MUSTERIDE);
    const gun = giden === undefined ? null : bekleyenGun(giden, bugun);
    notlar.push(giden === undefined ? 'Gönderilecek' : gun ? `Müşteride, ${String(gun)} gün` : MUSTERIDE);
  }
  const dof = o.dofler.filter((d) => !kapandiMi(d));
  if (dof.length > 0) notlar.push(dof.length === 1 ? `DÖF ${String(adimSayisi(dof[0]!))}/8` : `${String(dof.length)} DÖF açık`);
  if (gonderilmemisTalep(o) !== null) notlar.push('Gönderilmemiş talep');
  if (kirmiziKalan !== undefined) notlar.push(`${kirmiziKalan} adet kırmızı kaldı`);
  return notlar.join(' · ');
}

// Boş dönerse bilinmiyor.
export function kimde(o: Olay): string {
  const a = asama(o);
  if (a === 'kapali') return '';
  if (o.kurul !== null) {
    const eksik = o.kurul.satirlar.filter((s) => s.imza === null);
    const s = o.kurul.redBekliyor ? o.kurul.satirlar.find((x) => x.onay) : eksik.find((x) => x.hal !== 'sirada') ?? eksik[0];
    if (s !== undefined) return HATALI_KURUL_BIRIM_ADLARI[s.birim];
  }
  if (a === 'musteri' && o.virler.some((v) => virDurumu(v) === MUSTERIDE)) return 'Müşteri';
  if (a === 'dof') return o.dofler.find((d) => !kapandiMi(d))?.sorumlu ?? '';
  const sorumlu = o.ncr?.sorumlu ?? o.dofler[0]?.sorumlu ?? o.virler[0]?.hazirlayan ?? '';
  // Karar kalitenindir; sorumlusu yazılmamış kayıt sahipsiz görünmesin.
  return sorumlu === '' && a === 'karar' ? 'Kalite' : sorumlu;
}

export const olayBul = (l: readonly Olay[], kimlik: string): Olay | undefined => l.find((o) => o.id === kimlik || o.dofler.some((d) => d._id === kimlik) || o.virler.some((v) => v._id === kimlik));
export const olayNo = (o: Olay): string => o.ncr?.no ?? o.dofler[0]?.no ?? o.virler[0]?.no ?? '';
export const olaySorunu = (o: Olay): string => (o.ncr ? o.ncr.hataTipi || 'Uygunsuzluk' : o.dofler[0]?.baslik ?? 'Müşteri onayı talebi');
export const olayParcasi = (o: Olay): { no: string; ad: string } => { const r = o.ncr ?? o.virler[0]; return { no: r?.parcaNo ?? '', ad: r?.parcaAdi ?? '' }; };
export const olayAdedi = (o: Olay): number | null => {
  const m: unknown = o.ncr ? o.ncr.miktar : o.virler[0]?.etkilenen;
  return m === null || m === undefined || m === '' || !Number.isFinite(Number(m)) ? null : Number(m);
};
export const olayGunu = (o: Olay): string => o.ncr?.tarih ?? o.dofler[0]?.acilis ?? o.virler[0]?.tarih ?? '';
export const olayIzi = (o: Olay) => (o.ncr ?? o.dofler[0] ?? o.virler[0])?._iz ?? null;
export const olayAramaMetni = (o: Olay): string => sadelestir([
  o.ncr?.no, o.ncr?.parcaNo, o.ncr?.parcaAdi, o.ncr?.lot, o.ncr?.emir, o.ncr?.proje, o.ncr?.hataTipi, o.ncr?.tanim, o.ncr?.sorumlu,
  ...o.dofler.flatMap((d) => [d.no, d.baslik, d.sorumlu]), ...o.virler.flatMap((v) => [v.no, v.po, v.parcaNo, v.parcaAdi, v.lot, v.proje]), olayIzi(o)?.acan.ad,
].filter(Boolean).join(' '));

// Cevabı işlenmiş taleplerin müşteri onay tarihi en yeni olanı.
export const sonCevap = (virler: readonly Vir[]): Vir | null => virler.filter((v) => [CEVAP_GELDI, VIR_KAPALI].includes(virDurumu(v)) && musteriMrb(v) !== null)
  .sort((a, b) => (b.musteriOnayTarihi ?? '').localeCompare(a.musteriOnayTarihi ?? '') || (b.no ?? '').localeCompare(a.no ?? ''))[0] ?? null;
