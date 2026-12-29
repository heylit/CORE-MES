import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import type { BekleyenIs } from '#paylasilan/sozlesme/bekleyen-isler.ts';
import type { IsAcmaAramaCevabi, IsAcmaCevabi, YazilanReworkIsi } from '#paylasilan/sozlesme/is-acma.ts';
import { api } from '../../../ortak/veri/api.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { anahtarlar } from '../anahtarlar.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from '../gorunum.ts';

export type IsAcmaTuru = 'yeni' | 'rework' | 'telafi' | 'ek';

// Üretim Emirleri alt kattadır (ADR 0006): yeni emir formu, ek adım ve rework adımı Reçete ve Rota'nın köprüsüyle çalışır, pencereye
// parametre olarak gelir. alt: düğmelerin çizileceği alt şerit; alan görünmüyorken null.
export interface IsAcmaYuvalari {
  yeniEmir?: (kapat: () => void) => ReactNode;
  ekAdim?: (g: { emirId: number; ilkYer: number | null; alt: HTMLElement | null; kapat: () => void }) => ReactNode;
  // ilk: adıma önceden yazılmış iş; verilmezse form boş açılır.
  reworkDoldur?: (g: { emirId: number; isEmriId: number; ilk?: YazilanReworkIsi | null; kapat: () => void }) => ReactNode;
  reworkOnayla?: (g: { is: BekleyenIs; kapat: () => void }) => ReactNode;
  // Aynı emri okuyan önbelleği yeniler.
  yenile?: () => void;
}

// Kişinin açabildiği işler. Rework'te üç kişi vardır: parçayı ayıran (terminal, kalite), kararı veren (kalite), adımı dolduran (planlama).
export function useIsAcmaTurleri({ yeni, yuvalar }: { yeni: boolean; yuvalar: Pick<IsAcmaYuvalari, 'ekAdim'> }): IsAcmaTuru[] {
  const y = useYetki();
  const okur = y.herhangi(...ADIMLI_OKUMA_ISLEMLERI);
  return [
    ...(yeni ? ['yeni' as const] : []),
    ...(okur && y.herhangi('terminal.uret', 'kalite-merkezi.onayla', 'uretim-emirleri.adim-yaz') ? ['rework' as const] : []),
    ...(okur && y.var('uretim-emirleri.emir-ac') ? ['telafi' as const] : []),
    ...(okur && y.var('uretim-emirleri.adim-yaz') && yuvalar.ekAdim !== undefined ? ['ek' as const] : []),
  ];
}

export const useIsAcmaDurumu = (emirId: number | null) => useQuery({
  queryKey: anahtarlar.isAcma(emirId ?? 0),
  queryFn: () => api.get<IsAcmaCevabi>(`/adimli-emirler/${String(emirId)}/is-acma`),
  enabled: emirId !== null,
});

export const useIsAcmaAramasi = (ara: string, acik: boolean) => useQuery({
  queryKey: anahtarlar.isAcmaAramasi(ara),
  queryFn: () => api.get<IsAcmaAramaCevabi>(`/adimli-emirler/is-acma${ara === '' ? '' : `?${new URLSearchParams({ ara }).toString()}`}`),
  enabled: acik,
  placeholderData: (onceki) => onceki,
});

export const adetMetni = (n: number): string => `${String(n)} adet`;

// Alanın düğmeleri pencerenin alt şeridinde durur; gizli alan çizmez.
export function AltDugmeler({ alt, children }: { alt: HTMLElement | null; children: ReactNode }) {
  return alt === null ? null : createPortal(children, alt);
}

// Hata alanın yanında çizildikten sonra o alana gidilir; alan ortaya alınır ki altındaki hata yazısı alt şeridin arkasında kalmasın.
export function hataliAlanaGit(kok: HTMLElement | null): void {
  setTimeout(() => {
    const alan = kok?.querySelector<HTMLElement>('[aria-invalid="true"]');
    alan?.focus({ preventScroll: true });
    alan?.scrollIntoView?.({ block: 'center' });
  }, 0);
}
