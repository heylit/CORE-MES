import { useEffect } from 'react';
import type { Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';

// 4653: Üretim Terminali açıkken istasyonunun kodu burada durur; Okut paneli açılınca bulunduğum istasyon önce budur. Terminal kapanınca silinir.
let terminalKodu: string | null = null;
export const terminalIstasyonKodu = (): string | null => terminalKodu;
export function useTerminalIstasyonu(kod: string | null): void {
  useEffect(() => {
    const k = kod === null || kod === '' ? null : kod;
    terminalKodu = k;
    return () => { if (terminalKodu === k) terminalKodu = null; };
  }, [kod]);
}

// Teslim al panelinin açılış istasyonu: terminal odağı, terminalde açık istasyon (4653), kişinin bulunduğu istasyon (açık iş, tek atama,
// tek istasyon; sunucu), son seçim, gelen teslimin istasyonu, tek istasyon. Terminal istasyonu kişinin kapsamında değilse atlanır.
// 3085 (B7): birden çok istasyon varken ilki kendiliğinden seçilmez; seçilmemişse panel önce konum ister.
export function teslimAlIstasyonu(kutu: TeslimKutusuCevabi, odakIstasyonId: number | null, son: number | null, terminalKodu: string | null = null): number | null {
  const kapsamda = (id: number | null | undefined): id is number => id != null && kutu.istasyonlar.some((i) => i.id === id);
  if (odakIstasyonId !== null) return odakIstasyonId;
  const terminal = terminalKodu === null ? undefined : kutu.istasyonlar.find((i) => i.kod === terminalKodu)?.id;
  if (terminal !== undefined) return terminal;
  if (kutu.buradakiIstasyonId !== null) return kutu.buradakiIstasyonId;
  if (kapsamda(son)) return son;
  const gelen = kutu.gelenler.find((t) => t.baskasinin !== true && kapsamda(t.hedef.istasyonId))?.hedef.istasyonId;
  return gelen ?? (kutu.istasyonlar.length === 1 ? kutu.istasyonlar[0]!.id : null);
}

// 5350: başkasının işi olan teslim listede yoktur; kişi o istasyonu kendi konumu seçtiyse (ya da terminali açıksa) oradaki işi yapıyordur, görür.
export const banaCikan = (t: Pick<Teslim, 'baskasinin' | 'hedef'>, istasyonId: number | null): boolean =>
  t.baskasinin !== true || (istasyonId !== null && t.hedef.istasyonId === istasyonId);
