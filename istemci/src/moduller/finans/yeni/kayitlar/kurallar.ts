import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';
import { kisaTarih } from '../bicim.ts';
import { firmaEtiketi, sayi, type HazirVeri } from '../donustur.ts';
import { diffDays, gross, ymLong, type Islem } from '../motor.ts';
import { mahsupKimligi } from '../firmalar/kurallar.ts';

// Kayıtlar ekranının saf kuralları (prototipte VIEWS.kayit ve exportCsv). Sıra, süzgeç ve durum metni prototipteki gibidir.

export const KAYIT_SUZGECLERI = [['tum', 'Tümü'], ['satis', 'Satışlar'], ['alis', 'Alış ve giderler'], ['acik', 'Açık'], ['geciken', 'Geciken']] as const;
export type KayitSuzgeci = (typeof KAYIT_SUZGECLERI)[number][0];
// Prototipte ilk 50 satır görünür, "Daha fazla göster" 60 satır ekler.
export const ILK_SINIR = 50;
export const SINIR_ADIMI = 60;

const gecikti = (t: Islem, bugun: string): boolean => t.status === 'acik' && t.due < bugun;

export function suzgectenGecer(t: Islem, suzgec: KayitSuzgeci, bugun: string): boolean {
  if (suzgec === 'satis') return t.type === 'gelir';
  if (suzgec === 'alis') return t.type === 'gider';
  if (suzgec === 'acik') return t.status === 'acik';
  if (suzgec === 'geciken') return gecikti(t, bugun);
  return true;
}

export function suzgecSayilari(tx: readonly Islem[], bugun: string): Record<KayitSuzgeci, number> {
  const s = { tum: 0, satis: 0, alis: 0, acik: 0, geciken: 0 };
  for (const t of tx) for (const [k] of KAYIT_SUZGECLERI) if (suzgectenGecer(t, k, bugun)) s[k] += 1;
  return s;
}

// Satırın fatura no'su belgesindendir; avans, ödeme ve mahsup satırında yoktur (null).
export type FaturaNosu = (t: Islem) => string | null;
export const faturaNosu = (V: HazirVeri): FaturaNosu => (t) => (t._belgeId === undefined ? null : V.belgeById.get(t._belgeId)?.belgeNo ?? null);

// Aynı belgenin parça satırları belgenin izini, avans satırı ödemenin izini gösterir.
export const kayitIzi = (V: HazirVeri, t: Islem): KayitIzi | undefined =>
  (t._belgeId !== undefined ? V.belgeById.get(t._belgeId)?.iz : t._odemeId !== undefined ? V.odemeById.get(t._odemeId)?.iz : undefined);

// Arama cari, fatura no, açıklama ve kategoride, Türkçe küçük harfle.
export function kayitlariSuz(tx: readonly Islem[], suzgec: KayitSuzgeci, arama: string, bugun: string, no: FaturaNosu): Islem[] {
  const q = arama.trim().toLocaleLowerCase('tr');
  return tx
    .filter((t) => suzgectenGecer(t, suzgec, bugun))
    .filter((t) => !q || `${t.party} ${no(t) ?? ''} ${t.desc ?? ''} ${t.cat}`.toLocaleLowerCase('tr').includes(q))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export interface AyGrubu { ay: string; baslik: string; satirlar: Islem[] }
// Sıralı satırlar ay ay bölünür (tablodaki ay başlığı satırı).
export function aylaraBol(satirlar: readonly Islem[]): AyGrubu[] {
  const gruplar: AyGrubu[] = [];
  for (const t of satirlar) {
    const ay = t.date.slice(0, 7);
    const son = gruplar[gruplar.length - 1];
    if (son && son.ay === ay) son.satirlar.push(t);
    else gruplar.push({ ay, baslik: ymLong(ay), satirlar: [t] });
  }
  return gruplar;
}

export function kayitDurumu(t: Islem, bugun: string): { metin: string; ton: RozetTonu } {
  if (t.status === 'odendi') return { metin: t.type === 'gelir' ? 'Tahsil edildi' : 'Ödendi', ton: 'tamam' };
  // Motor mahsup parçasını da 'cek' durumunda tutar (tarihsiz kapanış); kimliği ayırır.
  if (t.status === 'cek') return mahsupKimligi(t.id) !== null ? { metin: 'Mahsup edildi', ton: 'tamam' } : { metin: 'Çek / senetle', ton: 'pasif' };
  if (t.due < bugun) return { metin: `${diffDays(bugun, t.due)} gün gecikti`, ton: 'hata' };
  return { metin: `Vade ${kisaTarih(t.due)}`, ton: 'uyari' };
}

export const kategoriEtiketi = (t: Islem): string => (t.np ? (t.desc === 'Açılış bakiyesi' ? 'Açılış bakiyesi' : 'Avans') : t.cat);
export const isaretliTutar = (t: Islem): number => (t.type === 'gider' ? -1 : 1) * gross(t);

// "Excel'e aktar": bütün kayıtlar, süzgeçsiz (prototipteki sütunlar). Tarih gg.aa.yyyy, tutar sayı.
export const CSV_BASLIKLARI = ['Tarih', 'Tür', 'Kategori', 'Cari', 'Fatura no', 'Açıklama', 'KDV hariç', 'KDV %', 'KDV dahil', 'Vade', 'Durum', 'Ödeme tarihi'] as const;
const gun = (s: string | null | undefined): string => (s ? s.split('-').reverse().join('.') : '');
const DURUM_CSV = { acik: 'açık', odendi: 'ödendi', cek: 'çek' } as const;
export function kayitCsvSatirlari(tx: readonly Islem[], no: FaturaNosu): (string | number)[][] {
  return tx.map((t) => [gun(t.date), t.type, t.cat, t.party, no(t) ?? '', t.desc ?? '', t.amount, t.kdv ?? 0, Math.round(gross(t) * 100) / 100, gun(t.due), mahsupKimligi(t.id) !== null ? 'mahsup' : DURUM_CSV[t.status], gun(t.paidDate)]);
}

// İptal edilen fatura, gider ve ödemeler: hiçbir toplama ve "Tümü"ye girmez, yalnız kendi süzgecinde nedeniyle görünür.
export interface IptalSatiri { id: string; tarih: string; cari: string | null; no: string | null; tur: string; yon: 'gelir' | 'gider'; tutar: number; neden: string | null }
export function iptalSatirlari(V: HazirVeri, iptal: Pick<HazirVeri, 'belgeler' | 'odemeler'>, arama: string): IptalSatiri[] {
  const q = arama.trim().toLocaleLowerCase('tr');
  return [
    ...iptal.belgeler.map((b): IptalSatiri => ({
      id: `b${String(b.id)}`, tarih: b.belgeTarihi, cari: firmaEtiketi(V, b.firmaId), no: b.belgeNo, tur: b.yon === 'gelir' ? 'Satış' : 'Alış veya gider', yon: b.yon, tutar: sayi(b.toplamTl), neden: b.iptalNedeni,
    })),
    ...iptal.odemeler.map((o): IptalSatiri => ({
      id: `o${String(o.id)}`, tarih: o.tarih, cari: firmaEtiketi(V, o.firmaId), no: null, tur: o.yon === 'gelir' ? 'Tahsilat' : 'Ödeme', yon: o.yon, tutar: sayi(o.tutarTl), neden: o.iptalNedeni,
    })),
  ]
    .filter((x) => !q || `${x.cari ?? ''} ${x.no ?? ''} ${x.tur} ${x.neden ?? ''}`.toLocaleLowerCase('tr').includes(q))
    .sort((a, b) => (a.tarih < b.tarih ? 1 : a.tarih > b.tarih ? -1 : 0));
}
export const NEDEN_YOK = 'Yazılmamış';
export const IPTAL_CSV_BASLIKLARI = ['Belge tarihi', 'Cari', 'Fatura no', 'Tür', 'İptal nedeni', 'KDV dahil'] as const;
export const iptalCsvSatirlari = (satirlar: readonly IptalSatiri[]): (string | number)[][] =>
  satirlar.map((x) => [gun(x.tarih), x.cari ?? '', x.no ?? '', x.tur, x.neden ?? NEDEN_YOK, x.tutar]);
