import { useEffect, useRef, useState } from 'react';
import type { AdimDurumuTerminalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { api } from '../../../../ortak/veri/api.ts';
import type { Is } from './tipler.ts';

export const isEmriKimligi = (x: Is | undefined): number | null => {
  const t = x?.pkg && typeof x.pkg === 'object' ? (x.pkg as { tmi?: { isEmriId?: unknown } | null }).tmi : null;
  const id = t && typeof t === 'object' ? t.isEmriId : undefined;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null;
};

// 4152 E (kullanıcı onayı 02.12): sıradaki işlerin ve seçili işin rotası. Ekrandaki emrin rotası terminalden gelir; satırda görünen öteki
// işlerin emirleri aynı uçtan (adim-durumu/terminal) bir kez okunur ve oturum boyunca tutulur. Okunamayan emirde kart noktasız kalır.
export function useEmirRotalari(emirler: readonly (number | null)[], ekran: { emirId: number | null; v: AdimDurumuTerminalCevabi | null }): (emirId: number | null) => AdimDurumuTerminalCevabi | null | undefined {
  const onbellek = useRef(new Map<number, AdimDurumuTerminalCevabi | null>());
  const yolda = useRef(new Set<number>());
  const [, surumYaz] = useState(0);
  const eksik = [...new Set(emirler.filter((e): e is number => e !== null && e !== ekran.emirId && !onbellek.current.has(e) && !yolda.current.has(e)))];
  const anahtar = eksik.join(',');
  useEffect(() => {
    if (eksik.length === 0) return undefined;
    let canli = true;
    for (const e of eksik) {
      yolda.current.add(e);
      api.get<AdimDurumuTerminalCevabi>(`/adimli-emirler/${String(e)}/adim-durumu/terminal`)
        .then((c) => { onbellek.current.set(e, c); }, () => { onbellek.current.set(e, null); })
        .finally(() => { yolda.current.delete(e); if (canli) surumYaz((x) => x + 1); });
    }
    return () => { canli = false; };
  }, [anahtar]);
  return (e) => (e === null ? undefined : e === ekran.emirId ? ekran.v : onbellek.current.get(e));
}

// 4637: Rota düğmesinin yazısı biten/toplam adım; rota okunmamışsa ya da ekrandaki adım rotada yoksa null.
export function rotaKisaMetni(v: AdimDurumuTerminalCevabi | null, isEmriId: number | null): string | null {
  const a = v?.adimlar ?? [];
  const bu = a.find((x) => x.isEmriId === isEmriId);
  return bu ? `${String(a.filter((x) => x.statu === 'bitti').length)}/${String(a.length)}` : null;
}
