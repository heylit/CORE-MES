import type { KmVirDurumu, KmVirKarari, KmVirTalebi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KmTon } from '../kurallar.ts';
import { KAPALI, MRB_KARAR_BEKLIYOR } from '../sabitler.ts';
import type { Dof, Ncr, Vir, VirOlcumu } from '../tipler.ts';

// VIR (müşteriden taviz ya da tamir onayı talebi) ekranının saf kuralları. Sunucu aynı kuralları `kurallar.ts` virReddi'nde koşar.

// Değerler sunucunun listesidir (paylasilan KM_VIR_*); istemci paylasilan'dan yalnız tip alır, `satisfies` sapmayı derlemede yakalar.
export const VIR_TASLAK = 'Taslak' satisfies KmVirDurumu;
export const VIR_KAPALI = 'Kapalı' satisfies KmVirDurumu;
export const VIR_DURUMLARI: readonly string[] = [VIR_TASLAK, 'Müşteride', 'Karar geldi', VIR_KAPALI] satisfies readonly KmVirDurumu[];
export const VIR_TALEPLERI = ['Olduğu gibi kullan', 'Tamir'] as const satisfies readonly KmVirTalebi[];
export const VIR_KARARLARI: readonly string[] = ['Onaylandı (olduğu gibi kullan)', 'Tamir onaylandı', 'Reddedildi (hurda)'] satisfies readonly KmVirKarari[];
export const MUSTERI_ALANLARI = ['musteriKarari', 'ozelSartlar', 'musteriYetkili', 'musteriUnvan', 'musteriOnayTarihi'] as const;

type VirAlanlari = Partial<Vir>;

const bos = (v: unknown): boolean => v === undefined || v === null || String(v).trim() === '';

// Ölçü virgülle ya da noktayla yazılır; sayı değilse null (sıfır uydurulmaz).
export function olcuSayisi(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || v.trim() === '') return null;
  const n = Number(v.trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

// Sapma tolerans dışında kalan miktardır: alt sınırın altında eksi, üst sınırın üstünde artı, içinde 0. Sınır ya da ölçü yoksa null.
export function sapma(olcum: unknown, alt: unknown, ust: unknown): number | null {
  const o = olcuSayisi(olcum), a = olcuSayisi(alt), u = olcuSayisi(ust);
  if (o === null || a === null || u === null) return null;
  if (o > u) return Math.round((o - u) * 1e6) / 1e6;
  if (o < a) return Math.round((o - a) * 1e6) / 1e6;
  return 0;
}

// Mutlak değerce en büyük sapma; hesaplanabilen satır yoksa null.
export function enBuyukSapma(v: VirAlanlari): number | null {
  let en: number | null = null;
  for (const s of v.olcumler ?? []) {
    const d = sapma(s.olcum, v.alt, v.ust);
    if (d !== null && (en === null || Math.abs(d) > Math.abs(en))) en = d;
  }
  return en;
}

// Ekranda ve belgede ölçü tek biçimdedir: ondalık virgül, birim varsa sonda.
export const olcuMetni = (v: unknown): string => {
  if (v === undefined || v === null || String(v).trim() === '') return '';
  return String(v).trim().replace('.', ',');
};
const birimli = (m: string, birim?: string): string => (birim && birim.trim() ? `${m} ${birim.trim()}` : m);
export const sapmaMetni = (d: number | null, birim?: string): string => {
  if (d === null) return '—';
  if (d === 0) return 'Tolerans içinde';
  return birimli(`${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(3).replace('.', ',')}`, birim);
};
export const sinirMetni = (v: Partial<Vir>): string => {
  const a = olcuMetni(v.alt), u = olcuMetni(v.ust);
  return a || u ? birimli(`${a || '—'} … ${u || '—'}`, v.birim) : '';
};

export const doluOlcumler = (l: readonly VirOlcumu[] | undefined): VirOlcumu[] => (l ?? []).filter((s) => !bos(s.seri) || !bos(s.olcum));

// NCR'den VIR: ürün, miktar ve tespit bilgisi kopyalanır; NCR'ye bağlı DÖF varsa bağlanır.
export function virOnDegerleri(n: Ncr, dofler: readonly Dof[], hazirlayan: string): VirAlanlari {
  const dof = dofler.find((c) => c.ncrRef === n._id);
  return {
    ncrRef: n._id, parcaNo: n.parcaNo ?? '', parcaAdi: n.parcaAdi ?? '', rev: n.rev ?? '', proje: n.proje ?? '', lot: n.lot ?? '',
    etkilenen: typeof n.miktar === 'number' ? n.miktar : null, tespit: n.kaynak ?? '', hazirlayan, karantina: true,
    ...(dof ? { dofRef: dof._id } : {}),
  };
}

// Kaydı durduran kurallar (sunucudaki virReddi ile aynı); adım numarası formdaki adımdır (0'dan).
export function virSorunlari(d: VirAlanlari): { metin: string; adim: number }[] {
  const sorun: { metin: string; adim: number }[] = [];
  const durum = d.durum ?? VIR_TASLAK;
  if (durum !== VIR_TASLAK) {
    if (bos(d.talep)) sorun.push({ metin: 'Müşteriye göndermek için talep edilen karar seçilmeli', adim: 3 });
    if (bos(d.gerekce)) sorun.push({ metin: 'Müşteriye göndermek için teknik gerekçe yazılmalı', adim: 3 });
    if (d.talep === 'Tamir' && bos(d.tamirAdimlari)) sorun.push({ metin: 'Tamir talebinde tamir adımları yazılmalı', adim: 3 });
  }
  if ((durum === 'Karar geldi' || durum === VIR_KAPALI) && bos(d.musteriKarari)) {
    sorun.push({ metin: 'Müşteri kararı işlenmeden VIR "Karar geldi" ya da "Kapalı" olamaz', adim: 6 });
  }
  if (!bos(d.musteriKarari) && (bos(d.musteriYetkili) || bos(d.musteriOnayTarihi))) {
    sorun.push({ metin: 'Müşteri kararında müşteri yetkilisi ve onay tarihi gerekli', adim: 6 });
  }
  return sorun;
}

// Taslaktan çıkarmak ve müşteri dönüşünü yazmak onay işlemidir (4024 M2); ekran seçenekleri gizler, bu denetim elle gelen değere karşıdır.
export function yetkiGerekir(d: VirAlanlari, onceki: VirAlanlari | null): boolean {
  const durumDegisti = (d.durum ?? VIR_TASLAK) !== (onceki?.durum ?? VIR_TASLAK);
  const taslakDisi = (d.durum ?? VIR_TASLAK) !== VIR_TASLAK || (onceki?.durum ?? VIR_TASLAK) !== VIR_TASLAK;
  if (durumDegisti && taslakDisi) return true;
  return MUSTERI_ALANLARI.some((a) => String(d[a] ?? '') !== String(onceki?.[a] ?? ''));
}

// Gönderilmiş VIR'in içeriği müşteridekiyle aynı kalır (sunucu: virIcerikDegisti); değiştirmek için önce Taslak'a alınır.
const ICERIK_DISI = new Set<string>(['durum', 'gonderim', ...MUSTERI_ALANLARI, 'arsiv', 'guncelleme']);
const icerik = (x: VirAlanlari): string => JSON.stringify(Object.entries(x)
  .filter(([k, d]) => !ICERIK_DISI.has(k) && !bos(d) && !(Array.isArray(d) && d.length === 0))
  .sort(([a], [b]) => a.localeCompare(b)));
export function gonderilmisIcerikDegisti(d: VirAlanlari, onceki: VirAlanlari | null): boolean {
  const o = onceki?.durum ?? VIR_TASLAK;
  if (!onceki || o === VIR_TASLAK || (d.durum ?? VIR_TASLAK) === VIR_TASLAK) return false;
  return icerik(d) !== icerik(onceki);
}

// Müşteri kararı NCR'nin MRB kararına çevrilir; onay referansı VIR numarasıdır.
const MRB_KARSILIGI: Readonly<Record<string, string>> = {
  'Onaylandı (olduğu gibi kullan)': 'Olduğu gibi kullan (müşteri onaylı)',
  'Tamir onaylandı': 'Tamir (müşteri onaylı)',
  'Reddedildi (hurda)': 'Hurda',
};

export const musteriMrb = (v: VirAlanlari): string | null => MRB_KARSILIGI[String(v.musteriKarari ?? '')] ?? null;

// Müşteri cevabının yazdığı uygunsuzluk; o an yazılı kararın üzerine yazar.
export function kararYazilmis(n: Ncr, v: VirAlanlari, mrb: string): Ncr {
  const mrbGerekce = [`VIR ${v.no ?? ''}`.trim(), bos(v.ozelSartlar) ? '' : `Şart: ${String(v.ozelSartlar)}`].filter(Boolean).join('. ');
  return { ...n, mrb, mrbGerekce, durum: n.durum === 'Açık' || !n.durum ? 'MRB değerlendirmesinde' : n.durum };
}

// Bağlı NCR'ye yazılacak hâl; NCR kapalıysa, kararı yoksa ya da NCR'de başka bir MRB kararı zaten varsa null (üzerine yazılmaz).
export function ncrKarari(n: Ncr | undefined, v: VirAlanlari): Ncr | null {
  if (!n || n.durum === KAPALI) return null;
  const mrb = musteriMrb(v);
  if (mrb === null) return null;
  const mevcut = n.mrb ?? '';
  if (mevcut !== '' && mevcut !== MRB_KARAR_BEKLIYOR && mevcut !== mrb) return null;
  const yeni = kararYazilmis(n, v, mrb);
  return mevcut === mrb && n.mrbGerekce === yeni.mrbGerekce ? null : yeni;
}

export function durumTonu(durum: string | undefined): KmTon {
  if (durum === 'Müşteride') return 'uyari';
  if (durum === 'Karar geldi') return 'bilgi';
  if (durum === VIR_KAPALI) return 'iyi';
  return '';
}

export function kararTonu(karar: string | undefined): KmTon {
  if (!karar) return '';
  return karar.startsWith('Reddedildi') ? 'kotu' : 'iyi';
}

// Müşteride bekleyen gün; gönderim günü yoksa null.
export function bekleyenGun(v: VirAlanlari, bugun: string): number | null {
  if (v.durum !== 'Müşteride' || !v.gonderim) return null;
  const g = (Date.parse(bugun) - Date.parse(v.gonderim)) / 86_400_000;
  return Number.isFinite(g) ? Math.max(0, Math.round(g)) : null;
}

// Rozet: müşteride bekleyen VIR sayısı; 14 günden uzun bekleyen varsa kötü ton.
export function virSayisi(l: readonly Vir[], bugun: string): { n: number; kotu: boolean } | null {
  const bekleyen = l.filter((v) => v.durum === 'Müşteride');
  if (!bekleyen.length) return null;
  return { n: bekleyen.length, kotu: bekleyen.some((v) => (bekleyenGun(v, bugun) ?? 0) > 14) };
}
