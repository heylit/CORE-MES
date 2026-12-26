import { useRef, useState } from 'react';
import { useBildirim } from '../../../../ortak/arayuz/index.ts';
import { ApiHatasi, api } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { type TedarikTerminiSatiri } from './kurallar.ts';

// 533 a, 534 1 a: malzeme başına tedarik termini; planlamada da Satın Alma'da da aynı satır. Kayıt Satın Alma'nındır (sahibinin ucuna
// yazılır); plan girilen termini o günün 08:00'inde geliş sayar, termini girilmemiş malzemeyi olması gereken tarihte gelmiş sayar (554 a).
// Satın almayı ya da planı yazan girer (yazar; ekran yalnız gizler, sunucu aynısını denetler).
const YOL = '/satin-alma-tedarik-terminleri/kaydet';

const hataMetni = (h: unknown): string => (h instanceof ApiHatasi && h.sunucuIletisi ? h.sunucuIletisi : 'Termin kaydedilemedi; yeniden deneyin.');

// Kayıt değişim bitince gider (kutudan çıkış ya da Enter): her tuşta yazmak yarım tarihi kaydeder ve her seferinde sayfayı yeniden okurdu.
// Yarım tarih (badInput) yazılmaz; boş kutu termini kaldırır.
// kod: malzemenin ekrandaki kodu (verilmezse planın numarası).
export function TerminGirdisi({ x, yenile, kod = x.kod }: { x: TedarikTerminiSatiri; yenile: () => void; kod?: string }) {
  const { bildir } = useBildirim();
  const [mesgul, mesgulYaz] = useState(false);
  // Enter'dan sonra gelen kutudan çıkış aynı değeri ikinci kez göndermesin.
  const son = useRef(x.termin ?? '');
  const kaydet = (termin: string) => {
    if (x.malzemeNo === null || termin === son.current) return;
    son.current = termin;
    mesgulYaz(true);
    const govde = { malzemeNo: x.malzemeNo, termin: termin === '' ? null : termin, aciklama: x.aciklama, surum: x.surum };
    tekrarKorumaliGonder((d) => api.post<unknown>(YOL, govde, d)).then(
      () => { bildir('tamam', termin === '' ? `${kod} termini kaldırıldı.` : `${kod} termini kaydedildi.`); },
      (h: unknown) => { bildir('hata', hataMetni(h)); },
    ).finally(() => { mesgulYaz(false); yenile(); });
  };
  return (
    <input
      className="tc-alan-kutu tc-pys-tarih" type="date" defaultValue={x.termin ?? ''} disabled={mesgul} aria-label={`${kod} tedarik termini`}
      onBlur={(e) => { if (!e.currentTarget.validity.badInput) kaydet(e.currentTarget.value); }}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.currentTarget.validity.badInput) kaydet(e.currentTarget.value); }}
    />
  );
}
