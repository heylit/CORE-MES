import { useQuery } from '@tanstack/react-query';
import type { MusteriMallariCevabi, StoktanDusGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Rozet, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { CIKIS_NEDENI, CIKIS_NEDENLERI } from './gorunum.ts';

// Müşterinin malı (5459): kartın bütün miktarı ya da yalnız partisi müşterinindir. Müşterileri görmeyen kişiye ad gelmez.
const useCevap = () => useQuery({
  queryKey: [...anahtarlar.hepsi, 'musteri-mallari'], staleTime: 60_000,
  queryFn: () => api.get<MusteriMallariCevabi>('/stok/musteri-mallari'),
}).data;
export const useMusteriMallari = (): ReadonlyMap<number, string | null> => new Map((useCevap()?.mallar ?? []).map((m) => [m.malzemeId, m.musteri]));
interface MalSatiri { malzemeId: number; partiId?: number | null | undefined }
// Satır müşterininse müşterisi, bizimse null.
export function useMalinSahibi(): (s: MalSatiri) => { ad: string | null } | null {
  const c = useCevap();
  const kartlar = new Map((c?.mallar ?? []).map((m) => [m.malzemeId, m.musteri])), partiler = new Map((c?.partiler ?? []).map((p) => [p.partiId, p.musteri]));
  return ({ malzemeId, partiId = null }) => (kartlar.has(malzemeId) ? { ad: kartlar.get(malzemeId) ?? null } : partiId !== null && partiler.has(partiId) ? { ad: partiler.get(partiId) ?? null } : null);
}
export const musteriMaliMetni = (ad: string | null): string => (ad === null ? 'Müşterinin malı' : `Müşterinin malı: ${ad}`);
export function MusteriMali(s: MalSatiri) {
  const sahip = useMalinSahibi()(s);
  return sahip === null ? null : <span className="tc-stok-musteri-mali"><Rozet ton="bilgi">{musteriMaliMetni(sahip.ad)}</Rozet></span>;
}
// Satırlardan biri müşterininse "Kimin" sütunu; hepsi bizimse sütun açılmaz.
export function kiminSutunu<T extends MalSatiri>(satirlar: readonly T[], sahibi: ReturnType<typeof useMalinSahibi>): Sutun<T>[] {
  const metin = (x: T): string => { const s = sahibi(x); return s === null ? 'Bizim' : s.ad ?? 'Müşterinin'; };
  return satirlar.some((x) => sahibi(x) !== null)
    ? [{ anahtar: 'kimin', baslik: 'Kimin', kes: true, csv: metin, hucre: (x) => (sahibi(x) === null ? 'Bizim' : <strong title={metin(x)}>{metin(x)}</strong>) }] : [];
}
// Hem bizim hem müşterinin malı duran kartta eldekinin kime ait olduğu: "Bizim 40, ORN Müşteri A 60". Müşteri partisi yoksa hiçbiri yazmaz.
export function sahiplikKirilimi(bakiyeler: readonly { malzemeId: number; partiId: number | null; miktar: string }[], sahibi: ReturnType<typeof useMalinSahibi>, yaz: (miktar: string) => string): string | null {
  const toplamlar = new Map<string, number>([['Bizim', 0]]);
  let musterili = false;
  for (const b of bakiyeler) {
    const s = sahibi(b), ad = s === null ? 'Bizim' : s.ad ?? 'Müşterinin';
    musterili ||= s !== null;
    toplamlar.set(ad, (toplamlar.get(ad) ?? 0) + Math.round(Number(b.miktar) * 1000));
  }
  return musterili ? [...toplamlar].map(([ad, m]) => `${ad} ${yaz(String(m / 1000))}`).join(', ') : null;
}

// Müşterinin gönderdiği malın geri gitmesi "Diğer" çıkışıdır; açıklaması adını taşır. `musteriye_iade` müşteri iadesinin kalite kararıdır, burada yazılmaz.
export const MUSTERIYE_IADE = 'musteri-mali-iadesi';
export type ElleNeden = StoktanDusGovdesi['cikisNedeni'] | typeof MUSTERIYE_IADE;
const IADE_ADI = 'Müşteriye iade';
export const elleNedenler = (iade: boolean): { deger: ElleNeden; baslik: string }[] => [
  ...CIKIS_NEDENLERI.map((n) => ({ deger: n, baslik: CIKIS_NEDENI[n] })), ...(iade ? [{ deger: MUSTERIYE_IADE as ElleNeden, baslik: IADE_ADI }] : []),
];
export const nedenGovdesi = (neden: ElleNeden, not = ''): { cikisNedeni: StoktanDusGovdesi['cikisNedeni']; aciklama?: string } => (neden === MUSTERIYE_IADE
  ? { cikisNedeni: 'diger', aciklama: [IADE_ADI, not.trim()].filter((x) => x !== '').join(' · ').slice(0, 200) }
  : { cikisNedeni: neden, ...(not === '' ? {} : { aciklama: not }) });
