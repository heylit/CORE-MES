import type { ReactNode } from 'react';
import type { Teslim } from '#paylasilan/sozlesme/stok.ts';
import { Rozet, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { TESLIM_DURUMU, zamanMetni } from './gorunum.ts';
import { adetMetni } from './parca-adedi.ts';
import { hataliAdi, KaliteRozeti } from './ortak.tsx';
import { useAraStok } from './statu.ts';
import { AraStokRozeti, StatuGosterimi } from './ara-stok.tsx';
import { MalzemeSatiri } from './MalzemeSatiri.tsx';

export const ucMetni = (u: Teslim['kaynak']): string => (u.ad ? `${u.ad} (${u.kod})` : u.kod);

// İki kural, iki etiket (752 b): karşı taraf alınca taşınan "Onay bekliyor"; kod ya da kart okutularak hemen geçen, süresi
// bitmemiş ve itiraz edilmemiş teslim "Hemen geçti, itiraz edilebilir". Bütün teslim listeleri bu rozeti kullanır.
export function teslimRozeti(t: Teslim, simdi = Date.now()): { etiket: string; ton: RozetTonu } {
  if (t.durum === 'yolda') return { etiket: 'Onay bekliyor', ton: 'uyari' };
  if (t.durum === 'teslim' && t.okutarak && !t.itiraz && t.itirazSonu && Date.parse(t.itirazSonu) > simdi) return { etiket: 'Hemen geçti, itiraz edilebilir', ton: 'bilgi' };
  return TESLIM_DURUMU[t.durum];
}

// sade (4489): Okut > Elimdekiler kartı; öteki listeler (Bana gelen, terminal, okutma sonucu) bugünkü satırı kullanır.
// gelen (4562): Okut > Bana gelen terminal kartı; sade kartla aynı kalıp, durum satırı nereden geldiğini yazar.
export function TeslimSatiri({ t, children, sade = false, gelen = false }: { t: Teslim; children?: ReactNode; sade?: boolean; gelen?: boolean }) {
  const a = useAraStok()(t.statuId);
  const d = teslimRozeti(t);
  if (t.takip) return <MalzemeSatiri ek={t.takip} ad={hataliAdi(t) ?? undefined} miktar={adetMetni(t.miktar, t)} ustu={<KaliteRozeti durum={t.kaliteDurumu} />}>{children}</MalzemeSatiri>;
  if (!sade && !gelen) {
    return (
      <li className="tc-stok-is tc-stok-teslim-satir">
        <div>
          <strong>{hataliAdi(t) ?? t.malzemeAd ?? `Malzeme #${t.malzemeId}`} · {adetMetni(t.miktar, t)}</strong>
          <span>{ucMetni(t.kaynak)} → {ucMetni(t.hedef)} · <StatuGosterimi statuId={t.statuId} /> <KaliteRozeti durum={t.kaliteDurumu} /></span>
          <span className="tc-stok-mono">{t.no} · {t.gonderenAd ?? '—'} · {zamanMetni(t.gonderim)}</span>
          {t.aliciAd && <span>Alıcı: {t.aliciAd}</span>}
          {t.aciklama && <span>{t.aciklama}</span>}
          {t.redNedeni && <span>Red: {t.redNedeni}</span>}
          {t.durum === 'yolda' && t.sureSonu && <span>Alınmazsa {zamanMetni(t.sureSonu)} iptal olur; stok kaynakta kalır</span>}
          {children}
        </div>
        <Rozet ton={d.ton}>{d.etiket}</Rozet>
      </li>
    );
  }
  const ad = hataliAdi(t) ?? t.malzemeAd ?? `Malzeme #${t.malzemeId}`;
  // 4489: kartta tek ana bilgi (ne, kac, nereye, durum) ve tek eylem; geri kalani Ayrinti altinda.
  const ayrinti = (
    <>
      <span>{ucMetni(t.kaynak)} → {ucMetni(t.hedef)}</span>
      <span><StatuGosterimi statuId={t.statuId} /> <KaliteRozeti durum={t.kaliteDurumu} /></span>
      <span className="tc-stok-mono">{t.no} · {t.gonderenAd ?? '—'} · {zamanMetni(t.gonderim)}</span>
      {t.aliciAd && <span>Alıcı: {t.aliciAd}</span>}
      {t.aciklama && <span>{t.aciklama}</span>}
      {t.durum === 'yolda' && t.sureSonu && <span>Alınmazsa {zamanMetni(t.sureSonu)} iptal olur; stok kaynakta kalır</span>}
    </>
  );
  const ust = (
    <span className="tc-stok-kart-ust">
      <strong className="tc-stok-kart-ad">{ad}</strong>
      <span className="tc-stok-kart-adet">{adetMetni(t.miktar, t)}</span>
    </span>
  );
  const durum = (
    <span className="tc-stok-kart-durum">
      <Rozet ton={d.ton}>{d.etiket}</Rozet>
      <span>{gelen ? `← ${t.kaynak.ad ?? t.kaynak.kod}` : `→ ${t.hedef.ad ?? t.hedef.kod}`}</span>
    </span>
  );
  return (
    <li className="tc-stok-kart">
      {ust}
      {a !== null && <AraStokRozeti a={a} />}
      {durum}
      {t.redNedeni && <span className="tc-stok-kart-uyari">Red: {t.redNedeni}</span>}
      <details className="tc-stok-kart-ayrinti"><summary>Ayrıntı</summary><div className="tc-stok-kart-ayrinti-ic">{ayrinti}</div></details>
      {children}
    </li>
  );
}
