// 5459: "Kimin malzemesi?" sorusu. Yalnız siparişsiz ("Diğer") girişte ve kartında "Müşteri malzemesi" başka bir seçenekle birlikte seçiliyse sorulur.
import { useId } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { KiminMalzemesiCevabi, MalKabulOzeti } from '#paylasilan/sozlesme/stok.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { IadeMusterisiSecici } from './MusteriIadesi.tsx';
import { useIslem } from './ortak.tsx';

type Sahip = NonNullable<MalKabulOzeti['sahip']>;
// null: bizim. 'baska': başka müşteri denildi, daha seçilmedi. Kişi dokunmadıysa undefined.
export type KiminSecimi = Sahip | null | 'baska';
export const KIMIN_SECIN = 'Malzemenin kimin olduğunu seçin.';

// Kartlarda yazılı müşteri tekse o işaretli gelir; farklıysa ya da birinde yazmıyorsa kişi seçer.
export function karttakiSahip(sorulanlar: KiminMalzemesiCevabi['sorulanlar']): Sahip | undefined {
  const ilk = sorulanlar[0]?.musteri ?? undefined;
  return ilk !== undefined && sorulanlar.every((x) => x.musteri?.id === ilk.id) ? ilk : undefined;
}
// yazilan: düzeltilen belgenin sahibi (null: bizim); dokunulmadıkça gönderilmez, belgedeki kalır.
export function useKiminMalzemesi(g: { tur: string; malzemeIdler: readonly number[]; secim: KiminSecimi | undefined; yazilan?: Sahip | null }) {
  const idler = g.tur === 'diger' ? [...new Set(g.malzemeIdler.filter((x) => x > 0))].sort((a, b) => a - b) : [];
  const q = useQuery({
    queryKey: [...anahtarlar.hepsi, 'kimin-malzemesi', idler.join(',')], enabled: idler.length > 0, placeholderData: keepPreviousData,
    queryFn: () => api.get<KiminMalzemesiCevabi>(`/stok/kimin-malzemesi?malzemeler=${idler.join(',')}`),
  });
  const sorulanlar = (q.data?.sorulanlar ?? []).filter((x) => idler.includes(x.malzemeId));
  const sorulur = sorulanlar.length > 0;
  const gecerli = g.secim === 'baska' ? undefined : g.secim !== undefined ? g.secim : g.yazilan !== undefined ? g.yazilan : karttakiSahip(sorulanlar);
  const gonderilir = sorulur && gecerli !== undefined && (g.secim !== undefined || g.yazilan === undefined);
  return { sorulanlar, sorulur, gecerli, eksik: sorulur && gecerli === undefined ? KIMIN_SECIN : null, govde: gonderilir ? { sahipFirmaId: gecerli?.id ?? null } : {} };
}

export function KiminMalzemesi({ kimin, secim, sec, kapali = false }: { kimin: ReturnType<typeof useKiminMalzemesi>; secim: KiminSecimi | undefined; sec: (s: KiminSecimi) => void; kapali?: boolean }) {
  const ad = useId();
  const musteriOkur = useIslem('musteri-tedarikci.oku');
  if (!kimin.sorulur) return null;
  const karttakiler = [...new Map(kimin.sorulanlar.flatMap((x) => (x.musteri === null ? [] : [[x.musteri.id, x.musteri] as const]))).values()];
  const secili = kimin.gecerli ?? null;
  const disaridan = secili !== null && !karttakiler.some((m) => m.id === secili.id);
  const baska = secim === 'baska' || disaridan;
  return (
    <>
      <fieldset className="tc-stok-kim" disabled={kapali}>
        <legend>Kimin malzemesi?</legend>
        <label><input type="radio" name={ad} checked={kimin.gecerli === null} onChange={() => sec(null)} /><span>Bizim</span></label>
        {karttakiler.map((m) => (
          <label key={m.id}><input type="radio" name={ad} checked={secim !== 'baska' && secili?.id === m.id} onChange={() => sec(m)} /><span>{m.ad ?? 'Kartta yazılı müşterinin'}</span></label>
        ))}
        {(musteriOkur || disaridan) && <label><input type="radio" name={ad} checked={baska} onChange={() => sec('baska')} /><span>{karttakiler.length === 0 ? 'Müşterinin' : 'Başka müşterinin'}</span></label>}
      </fieldset>
      {secim === undefined && karttakiler.length === 1 && secili?.id === karttakiler[0]!.id && <p className="tc-stok-not">Kartta yazılı müşteri işaretli geldi</p>}
      {baska && musteriOkur && <IadeMusterisiSecici deger={disaridan ? { id: secili.id, ad: secili.ad ?? 'Müşteri' } : null} degistir={(m) => sec(m ?? 'baska')} />}
    </>
  );
}
