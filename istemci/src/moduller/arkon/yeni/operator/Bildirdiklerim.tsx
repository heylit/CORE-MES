import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EMRIN_HATALILARI_OKUMA } from '#paylasilan/islemler.ts';
import type { HataliListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, Rozet } from '../../../../ortak/arayuz/index.ts';
import { ApiHatasi, api } from '../../../../ortak/veri/api.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { kayitIlgili } from '../../../../../../arkon/web/src/data/log-tepki.ts';
import type { CagriSatiri } from '../../../../../../arkon/web/src/data/acik-cagri.ts';
import { yerel } from '../cekirdek/yerel.ts';
import { useArkon } from '../veri/baglam.ts';
import { cagriSonuclari, hataliSonuclari, okunmamis, yenidenEskiye, type Bildirilen } from './bildirdiklerim.ts';

const ARALIK = { refetchInterval: 60_000, retry: false } as const;
// Cihazda tutulan okunmuş sonuç; vardiya başına birkaç kayıttır, eskiler sığdığı kadar kalır.
const EN_COK_OKUNAN = 200;
const okunanAnahtari = (istasyon: string) => `bildirilenOkunan:${istasyon}`;

export interface BildirdiklerimHali {
  liste: Bildirilen[]; okuma: { hatali: 'yok' | 'bekliyor' | 'yetki-yok' | 'okunamadi' | 'var'; cagri: 'bekliyor' | 'okunamadi' | 'var' };
  yeni: Bildirilen[]; okundu: () => void; yenile: () => void;
}
// `hataliSayisi` değişince (yeni hatalı ya da geri alma) liste hemen yenilenir. `duyur`: yeni karar bir kez kısa iletiyle söylenir.
export function useBildirdiklerim({ istasyon, emirId, isEmriId, vardiyaBasi, hataliSayisi, kapali, duyur }: {
  istasyon: string; emirId: number | null; isEmriId: number | null; vardiyaBasi: number | null; hataliSayisi: number; kapali: boolean; duyur: (ileti: string) => void;
}): BildirdiklerimHali {
  const { depo } = useArkon();
  const isVar = emirId !== null && isEmriId !== null;
  const islemler = useOturum().data?.islemler;
  const okur = EMRIN_HATALILARI_OKUMA.some((i) => islemler?.includes(i) === true);
  const hatali = useQuery({ queryKey: ['hatali-parcalar', 'terminal', emirId], queryFn: () => api.get<HataliListeCevabi>(`/hatali-parcalar?emirId=${String(emirId)}`), enabled: !kapali && isVar && okur, ...ARALIK });
  const cagri = useQuery({
    queryKey: ['arkon', 'cagri-sonuclari', istasyon, vardiyaBasi], queryFn: async () => (await depo.Log.query('calls', { machine: istasyon, from: vardiyaBasi! })) as CagriSatiri[],
    enabled: !kapali && istasyon !== '' && vardiyaBasi !== null, ...ARALIK,
  });
  const yenileRef = useRef({ hatali: hatali.refetch, cagri: cagri.refetch });
  yenileRef.current = { hatali: hatali.refetch, cagri: cagri.refetch };
  useEffect(() => (kapali ? undefined : depo.Log.on((tur, satir) => { if (kayitIlgili(tur, satir, ['calls'], istasyon)) void yenileRef.current.cagri(); })), [depo, istasyon, kapali]);
  const ilkSayi = useRef({ isEmriId, hataliSayisi });
  useEffect(() => {
    const once = ilkSayi.current;
    ilkSayi.current = { isEmriId, hataliSayisi };
    if (!kapali && isVar && okur && once.isEmriId === isEmriId && once.hataliSayisi !== hataliSayisi) void yenileRef.current.hatali();
  }, [isEmriId, hataliSayisi, isVar, okur, kapali]);

  const liste = useMemo(() => yenidenEskiye([
    ...(isEmriId === null ? [] : hataliSonuclari(hatali.data?.kayitlar ?? [], isEmriId)), ...(vardiyaBasi === null ? [] : cagriSonuclari(cagri.data ?? [], istasyon, vardiyaBasi)),
  ]), [hatali.data, cagri.data, isEmriId, istasyon, vardiyaBasi]);
  // Çizimde okunur: istasyon değişince eski istasyonun okunmuşlarıyla bir an bile "Yeni" sayılmasın.
  const [okuma, okumaYaz] = useState(0);
  const okunan = useMemo(() => { void okuma; return new Set(yerel.oku<string[]>(okunanAnahtari(istasyon)) ?? []); }, [istasyon, okuma]);
  const yeni = useMemo(() => (vardiyaBasi === null ? [] : okunmamis(liste, okunan, vardiyaBasi)), [liste, okunan, vardiyaBasi]);
  const okundu = useCallback(() => {
    if (yeni.length === 0) return;
    yerel.yaz(okunanAnahtari(istasyon), [...(yerel.oku<string[]>(okunanAnahtari(istasyon)) ?? []), ...yeni.map((x) => x.haber!)].slice(-EN_COK_OKUNAN));
    okumaYaz((n) => n + 1);
  }, [yeni, istasyon]);
  // Yenilenen sayfa aynı sonucu yeniden duyurmaz; okunmadıkça rozette durur.
  const duyurRef = useRef(duyur);
  duyurRef.current = duyur;
  useEffect(() => {
    const anahtar = `bildirilenDuyuru:${istasyon}`, once = yerel.oku<string[]>(anahtar) ?? [];
    const l = yeni.filter((x) => x.ileti !== null && !once.includes(x.haber!));
    if (l.length === 0) return;
    yerel.yaz(anahtar, [...once, ...l.map((x) => x.haber!)].slice(-EN_COK_OKUNAN));
    for (const x of l) duyurRef.current(x.ileti!);
  }, [yeni, istasyon]);
  const hataliHali = !isVar ? 'yok' : !okur ? 'yetki-yok' : hatali.isError ? (hatali.error instanceof ApiHatasi && hatali.error.durum === 403 ? 'yetki-yok' : 'okunamadi') : hatali.data ? 'var' : 'bekliyor';
  return {
    liste, yeni, okundu, okuma: { hatali: hataliHali, cagri: cagri.isError ? 'okunamadi' : cagri.data ? 'var' : 'bekliyor' },
    yenile: () => { if (hatali.isError) void hatali.refetch(); if (cagri.isError) void cagri.refetch(); },
  };
}

const SAAT = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const GUN_SAAT = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
// Bildirim görünümündeki bölüm; açıkken gelen sonuç da okunmuş sayılır.
export function Bildirdiklerim({ hal }: { hal: BildirdiklerimHali }) {
  const { liste, okuma, okundu, yenile } = hal;
  // Okununca işaret kaybolmasın: bu açılışta yeni olanlar açık kaldıkça "Yeni" yazar.
  const [yeniler, yenilerYaz] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (hal.yeni.length === 0) return;
    yenilerYaz((s) => new Set([...s, ...hal.yeni.map((x) => x.haber!)]));
    okundu();
  }, [hal.yeni, okundu]);
  const bozuk = [okuma.hatali === 'okunamadi' ? 'Hatalı parçaların sonucu' : null, okuma.cagri === 'okunamadi' ? 'Çağrıların sonucu' : null].filter((x) => x !== null);
  const bekliyor = okuma.hatali === 'bekliyor' || okuma.cagri === 'bekliyor';
  // Bildirilen yoksa bölüm yazılmaz; okunamayan ve yetkisiz hâl susmaz.
  if (liste.length === 0 && bozuk.length === 0 && !bekliyor && okuma.hatali !== 'yetki-yok') return null;
  const gun = (an: number) => (Date.now() - an < 18 * 3600e3 ? SAAT : GUN_SAAT).format(an);
  return (
    <section className="tc-ay1-bildirdiklerim" aria-label="Bildirdiklerim">
      <h3>Bildirdiklerim</h3>
      {bozuk.length > 0 ? <p role="alert">{bozuk.join(' ve ')} okunamadı. <Dugme simge="rotate" onClick={yenile}>Yenile</Dugme></p> : null}
      {okuma.hatali === 'yetki-yok' ? <p>Hatalı parçaların sonucunu görme yetkin yok.</p> : null}
      {liste.length > 0 ? (
        <ul>
          {liste.map((x) => (
            <li key={x.anahtar}>
              <b>{x.ne}</b><time dateTime={new Date(x.an).toISOString()}>{gun(x.an)}</time>
              <span className="tc-ay1-bildirdiklerim-sonuc"><Rozet ton={x.ton}>{x.sonuc}</Rozet>{x.haber !== null && yeniler.has(x.haber) ? <Rozet ton="bilgi" gorunum="cizgi">Yeni</Rozet> : null}{x.ayrinti === null ? null : <small>{x.ayrinti}</small>}</span>
            </li>
          ))}
        </ul>
      ) : bekliyor ? <p>Okunuyor</p> : null}
    </section>
  );
}
