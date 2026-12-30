import { butceGovdesi, firmaCoz } from '../akislar.ts';
import type { Komut } from '../akislar.ts';
import { KAT, KAT_KOD, firmaEtiketi, sayi, yuvarla, type Belge, type HazirVeri, type KategoriKodu, type Odeme } from '../donustur.ts';
import { belirsizSayi, sayiCoz } from '../../../../ortak/arayuz/index.ts';
import { addDays, CATS, fmt, nf, sum, type FinansMotoru, type Islem } from '../motor.ts';

// Belge düzeltme ve iptal (prototipte tam kipin txForm ve İptal et yakalayıcıları). Saf: komutu kurar, göndermez.

// Form belgenin kayıtlı değerleriyle açılır (Soru 844/1); yalnız uca giden alanlar formdadır (844/2).
export interface DuzeltDegerleri { no: string; date: string; cat: string; party: string; desc: string; amount: string; kdv: string; due: string; birim: string; kalem: string }

export const KDV_SECENEKLERI = [20, 10, 1, 0] as const;

// Döviz belgesinde tutar, tevkifatlı belgede KDV oranı formda değişmez (gönderimde belgenin kendi değeri gider).
export const tutarKilitli = (b: Belge): boolean => b.paraBirimi !== 'TRY';
export const kdvKilitli = (b: Belge): boolean => b.tevkifatPay !== null;
// Açılış ve faturasız giderin numarası yoktur. Boş numara sonradan yazılır (ödenmiş düzenli ödemenin faturası sonra gelir). Yazılmış numara: ödemesi olan ya da Logo'daki belgeyle eşleşen numara değişmez; nedeni alanın altında yazar.
export const NO_EN_COK = 16;
export const noVar = (b: Belge): boolean => b.tur !== 'acilis' && b.tur !== 'faturasiz';
export const noKilidi = (b: Belge): string | null => (
  Number(b.kapanan) > 0 && b.belgeNo !== null ? 'Ödemesi olan belgenin numarası değişmez; önce ödemesini iptal edin.'
    : b.kaynak === 'logo' || b.logoEsleme === 'eslesti' ? 'Logo\'dan gelen ya da Logo ile eşleşen belgenin numarası değişmez.' : null
);

// İadenin birimi ve kalemi asıl faturadan okunur; gelir belgesinde ikisi de yoktur.
export const butceVar = (b: Belge): boolean => b.yon === 'gider' && b.tur !== 'iade';

export function duzeltIlkDegerleri(V: HazirVeri, b: Belge): DuzeltDegerleri {
  return {
    no: b.belgeNo ?? '', date: b.belgeTarihi, cat: KAT[b.kategori as KategoriKodu] ?? '', party: firmaEtiketi(V, b.firmaId) ?? '', desc: b.aciklama ?? '',
    amount: String(sayi(b.tutar)).replace('.', ','), kdv: String(sayi(b.kdvOrani)), due: b.vade, birim: b.butceBirimNo === null ? '' : String(b.butceBirimNo), kalem: b.butceKalemi ?? '',
  };
}

export const kategoriSecenekleri = (b: Belge): string[] => {
  const liste = CATS[b.yon].map((c) => c.k);
  const simdiki = KAT[b.kategori as KategoriKodu];
  return simdiki && !liste.includes(simdiki) ? [simdiki, ...liste] : liste;
};

export const kdvSecenekleri = (b: Belge): number[] => {
  const o = sayi(b.kdvOrani);
  return (KDV_SECENEKLERI as readonly number[]).includes(o) ? [...KDV_SECENEKLERI] : [o, ...KDV_SECENEKLERI];
};

// Cari önerileri prototipteki gibi geçmiş kayıtlardaki adlardan gelir (844/3); uç yalnız etkin ve eşleşen firmayı kabul eder.
export const cariOnerileri = (tx: readonly Islem[], yon: 'gelir' | 'gider'): string[] =>
  [...new Set(tx.filter((x) => x.type === yon).map((x) => x.party))].sort();

export const tutarSayisi = (metin: string): number => sayiCoz(metin) ?? 0;
export function tutarHatasi(metin: string): string | null {
  if (metin.trim() === '') return 'Tutarı yazın.';
  if (belirsizSayi(metin)) return 'Nokta belirsiz: 1250 ya da 1,25 gibi yazın.';
  const n = tutarSayisi(metin);
  if (Number.isNaN(n)) return 'Örnek: 12.500,50';
  return yuvarla(n) > 0 ? null : 'Tutar sıfırdan büyük olmalı.';
}

// Satış iadesi giderdir ama firması müşteridir; alış iadesinde tersi.
const belgeFirmasi = (V: HazirVeri, b: Belge, d: DuzeltDegerleri): ReturnType<typeof firmaCoz> | null => (
  b.firmaId === null ? null : firmaCoz(V, d.party, b.tur === 'iade' ? (b.yon === 'gider' ? 'gelir' : 'gider') : b.yon)
);

/** Formun bütün eksikleri birlikte; komut da bu denetimden geçer. */
export function duzeltHatalari(V: HazirVeri, b: Belge, d: DuzeltDegerleri): Partial<Record<keyof DuzeltDegerleri, string>> {
  const firma = belgeFirmasi(V, b, d), tutar = tutarKilitli(b) ? null : tutarHatasi(d.amount);
  return {
    ...(firma !== null && 'hata' in firma ? { party: firma.hata } : {}),
    ...(d.date ? {} : { date: 'Belge tarihi gerekli.' }),
    ...(tutar === null ? {} : { amount: tutar }),
    ...(d.no.trim().length > NO_EN_COK ? { no: `Fatura no en çok ${NO_EN_COK} karakter olabilir.` } : {}),
  };
}

export function duzeltKomutu(V: HazirVeri, b: Belge, d: DuzeltDegerleri): { komut: Komut } | { alan: keyof DuzeltDegerleri; hata: string } {
  const [ilkHata] = Object.entries(duzeltHatalari(V, b, d)) as [keyof DuzeltDegerleri, string][];
  if (ilkHata !== undefined) return { alan: ilkHata[0], hata: ilkHata[1] };
  const firma = belgeFirmasi(V, b, d), firmaId = firma !== null && 'id' in firma ? firma.id : null;
  const tutar = tutarKilitli(b) ? sayi(b.tutar) : yuvarla(tutarSayisi(d.amount));
  const no = d.no.trim();
  const kategori = KAT_KOD[d.cat] ?? b.kategori;
  const govde = {
    kategori, firmaId, belgeNo: noVar(b) && noKilidi(b) === null ? no || null : b.belgeNo, aciklama: d.desc.trim() || null, belgeTarihi: d.date, vade: d.due || d.date,
    paraBirimi: b.paraBirimi, kur: sayi(b.kur), tutar, kdvOrani: kdvKilitli(b) ? sayi(b.kdvOrani) : sayi(d.kdv),
    tevkifatPay: b.tevkifatPay, tevkifatPayda: b.tevkifatPayda, ...(butceVar(b) ? butceGovdesi(kategori, d) : {}), surum: b.surum,
  };
  return { komut: { uc: 'POST /finans/belgeler/:id/duzelt', parametre: { id: b.id }, govde, tekrar: false, basari: 'Belge düzeltildi.' } };
}

// İptal yalnız belgenin dağıtımlarını kaldırır (FNS-13): ödenmiş kısım firmanın avansında kalır, ödeme ayrı satırdır ve ayrıca iptal edilir.
export function iptalUyarisi(b: Belge): string | null {
  if (Number(b.kapanan) <= 0) return null;
  const tutar = b.paraBirimi === 'TRY' ? fmt(Number(b.kapanan)) : `${nf(Number(b.kapanan))} ${b.paraBirimi}`;
  return `Bu belgenin ${tutar} tutarındaki ödemesi iptal edilmez; firmanın avansı olarak kalır. Parayı da geri almak için Kayıtlar'da ödeme satırını ayrıca iptal edin.`;
}
export const NEDEN_EN_AZ = 3, NEDEN_EN_COK = 300;
export const belgeIptalKomutu = (b: Belge, neden: string): Komut =>
  ({ uc: 'POST /finans/belgeler/:id/iptal', parametre: { id: b.id }, govde: { surum: b.surum, neden }, tekrar: false,
    basari: iptalUyarisi(b) ? 'Belge iptal edildi; ödemesi firmanın avansı olarak kaldı.' : 'Belge iptal edildi.' });
export const odemeIptalKomutu = (o: Odeme, neden: string): Komut =>
  ({ uc: 'POST /finans/odemeler/:id/iptal', parametre: { id: o.id }, govde: { surum: o.surum, neden }, tekrar: false, basari: 'Ödeme iptal edildi.' });

// Firma alanının altındaki ipucu (prototipte partyHint): müşteride risk notu, tedarikçide son 12 ay.
export function cariIpucu(motor: FinansMotoru, yon: 'gelir' | 'gider', party: string): { metin: string; ton: 'iyi' | 'uyari' | 'risk' | null } | null {
  if (!party) return null;
  if (yon === 'gelir') {
    const c = motor.runAnalysis().cs.byParty[party];
    if (!c) return { metin: 'Yeni müşteri. İlk satışlarda vadeyi kısa tutmak riski azaltır.', ton: null };
    const ton = ({ A: 'iyi', B: 'iyi', C: 'uyari', D: 'risk' } as const)[c.grade as 'A' | 'B' | 'C' | 'D'] ?? null;
    const metin = `Risk notu ${c.grade || '—'} (puan ${c.score ?? '—'})${c.avgDelay !== null && c.avgDelay !== undefined ? `, ağırlıklı ortalama gecikme ${nf(c.avgDelay)} gün` : ''}`
      + `${c.term ? `, olağan vade ${nf(c.term)} gün` : ''}. Açık bakiye ${fmt(c.openBal)}.${c.grade === 'D' ? ' Peşin veya teminatlı çalışmanız önerilir.' : ''}`;
    return { metin, ton };
  }
  const n = motor.durum.tx.filter((t) => t.type === 'gider' && t.party === party);
  if (!n.length) return null;
  const son = n.filter((t) => t.date > addDays(motor.bugun, -365));
  return { metin: `Bu cariye son 12 ayda ${son.length} kayıt, toplam ${fmt(sum(son, (t) => t.amount))}.`, ton: null };
}
