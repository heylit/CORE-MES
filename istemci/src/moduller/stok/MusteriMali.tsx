import { useQuery } from '@tanstack/react-query';
import type { MusteriMallariCevabi, StoktanDusGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Rozet } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { CIKIS_NEDENI, CIKIS_NEDENLERI } from './gorunum.ts';

// Bütün miktarı müşterinin olan kartlar (5459). Müşterileri görmeyen kişiye ad gelmez.
export function useMusteriMallari(): ReadonlyMap<number, string | null> {
  const s = useQuery({
    queryKey: [...anahtarlar.hepsi, 'musteri-mallari'], staleTime: 60_000,
    queryFn: () => api.get<MusteriMallariCevabi>('/stok/musteri-mallari'),
  });
  return new Map((s.data?.mallar ?? []).map((m) => [m.malzemeId, m.musteri]));
}
export function MusteriMali({ malzemeId }: { malzemeId: number }) {
  const mallar = useMusteriMallari();
  if (!mallar.has(malzemeId)) return null;
  const ad = mallar.get(malzemeId);
  return <span className="tc-stok-musteri-mali"><Rozet ton="bilgi">{ad ? `Müşterinin malı: ${ad}` : 'Müşterinin malı'}</Rozet></span>;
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
