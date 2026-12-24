import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { RozetTonu } from '../../../ortak/arayuz/index.ts';
import type { KmYeterlilikBalonu, KmYeterlilikEsikleri } from '#paylasilan/sozlesme/kalite-merkezi-yeterlilik.ts';
import { istatistik } from '../yeni/spc.ts';
import { toleransMetni } from './kontrol-plani.ts';
import { SINIF_LISTESI } from './matris.ts';

// 3848-5 proses yeterliliği tablosu: balon başına emirlerde girilen sayısal ölçümler, SPC ekranının I-MR kuralıyla (kısa dönem sigma MR/1,128:
// Cp, Cpk; örnek standart sapma: Pp, Ppk). Tek taraflı sınırda Cp ve Pp yoktur, Cpk ve Ppk var olan tarafa göredir. Durum Ppk'ya
// ve Sistem Ayarları'ndaki eşiklere göredir; boş eşik değerlendirilmez.
export type YeterlilikDurumu = 'sinir-yok' | 'veri-yok' | 'veri-az' | 'kontrol-disi' | 'hesaplanamadi' | 'esik-yok' | 'yeterli' | 'yetersiz';
export const DURUMLAR: Record<YeterlilikDurumu, { ad: string; ton: RozetTonu }> = {
  'sinir-yok': { ad: 'Sınır yok', ton: 'pasif' }, 'veri-yok': { ad: 'Veri yok', ton: 'pasif' }, 'veri-az': { ad: 'Veri az', ton: 'pasif' },
  'kontrol-disi': { ad: 'Kontrol dışı', ton: 'hata' }, hesaplanamadi: { ad: 'Hesaplanamadı', ton: 'pasif' }, 'esik-yok': { ad: 'Eşik yok', ton: 'pasif' },
  yeterli: { ad: 'Yeterli', ton: 'tamam' }, yetersiz: { ad: 'Yetersiz', ton: 'hata' },
};

export interface YeterlilikSatiri {
  no: number; olcu: string; sinif: string | null; tolerans: string; n: number; emirSayisi: number; kirpildi: boolean;
  ort: number | null; cp: number | null; cpk: number | null; pp: number | null; ppk: number | null; durum: YeterlilikDurumu;
}

const sayi = (v: string | number | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const x = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(x) ? x : null;
};
const SINIF_SIRASI: Record<string, number> = Object.fromEntries([...SINIF_LISTESI, 'Kritik'].map((s, i) => [s, i]));

function endeks(ort: number, sigma: number | undefined, alt: number | null, ust: number | null): { c: number | null; k: number | null } {
  if (!sigma || sigma <= 0) return { c: null, k: null };
  const yanlar = [ust === null ? null : (ust - ort) / (3 * sigma), alt === null ? null : (ort - alt) / (3 * sigma)].filter((x): x is number => x !== null);
  return { c: alt !== null && ust !== null && ust > alt ? (ust - alt) / (6 * sigma) : null, k: yanlar.length ? Math.min(...yanlar) : null };
}

export function yeterlilikDurumu(s: { alt: number | null; ust: number | null; n: number; kontrolde: boolean; ppk: number | null }, e: KmYeterlilikEsikleri): YeterlilikDurumu {
  if (s.alt === null && s.ust === null) return 'sinir-yok';
  if (s.n === 0) return 'veri-yok';
  if (e.enAzOlcum !== null && s.n < e.enAzOlcum) return 'veri-az';
  if (!s.kontrolde) return 'kontrol-disi';
  if (s.ppk === null) return 'hesaplanamadi';
  if (e.ppkEnAz === null) return 'esik-yok';
  return s.ppk >= e.ppkEnAz ? 'yeterli' : 'yetersiz';
}

// Özel karakteristik (CC, SC, kritik) önce, sonra balon numarası.
// PPAP 11 (4206 D1b) aynı hesabı dosyanın balon satırlarıyla kullanır; yalnız bu alanlar okunur.
export type YeterlilikBalonu = Pick<KmResim['balonlar'][number], 'no' | 'nominal' | 'tolerans' | 'alt' | 'ust' | 'kritik'> & { sinif?: string | null };
export function yeterlilikKur(resim: { balonlar: readonly YeterlilikBalonu[] }, olcumler: readonly KmYeterlilikBalonu[], e: KmYeterlilikEsikleri): YeterlilikSatiri[] {
  const veri = new Map(olcumler.map((o) => [o.no, o]));
  return resim.balonlar.map((b): YeterlilikSatiri => {
    const o = veri.get(b.no);
    const degerler = o?.degerler ?? [];
    const alt = sayi(b.alt), ust = sayi(b.ust);
    // SPC kuralı iki sınır ister; tek taraflı sınırda kontrol ve sigma için yalnız veri kullanılır.
    const st = istatistik({ noktalar: degerler.map((v) => ({ v })), lo: alt ?? 0, hi: ust ?? 0 });
    const kisa = st.ort === undefined ? { c: null, k: null } : endeks(st.ort, st.sw, alt, ust);
    const uzun = st.ort === undefined ? { c: null, k: null } : endeks(st.ort, st.ss, alt, ust);
    const sinif = b.sinif ?? (b.kritik ? 'Kritik' : null);
    return {
      no: b.no, olcu: b.nominal, sinif, tolerans: b.tolerans || toleransMetni(b).replaceAll('.', ','), n: st.n, emirSayisi: o?.emirSayisi ?? 0, kirpildi: o?.kirpildi ?? false,
      ort: st.ort ?? null, cp: kisa.c, cpk: kisa.k, pp: uzun.c, ppk: uzun.k,
      durum: yeterlilikDurumu({ alt, ust, n: st.n, kontrolde: st.kontrolde, ppk: uzun.k }, e),
    };
  }).sort((a, b) => (SINIF_SIRASI[a.sinif ?? ''] ?? 9) - (SINIF_SIRASI[b.sinif ?? ''] ?? 9) || a.no - b.no);
}

export const endeksMetni = (v: number | null): string =>
  (v === null || !Number.isFinite(v) ? '—' : v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
