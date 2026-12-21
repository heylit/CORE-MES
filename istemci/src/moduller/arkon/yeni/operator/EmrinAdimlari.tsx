import { useEffect, useRef, useState } from 'react';
import { AdimMalzemeIste, AdimTupu } from './Sepetler.tsx';
import type { AdimDurumuTerminalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { ADIM_STATUSU, type RotaAkisiAdimi } from '../../../uretim-emirleri/disari.ts';
import { zamanMetni } from '../../../../ortak/veri/zaman-metni.ts';

// Emrin adımları (2893-3 b): operatör emrin bütün adımlarının son durumunu okur; ilk adım üstte, kendi adımı işaretli. Kişi, gerekçe
// ve geçmiş terminale gelmez; operatör statü yazmaz. 3338-2 a: satır yalnız OP, ad, statü ve yüzdedir (elle işareti ve tedarik notu yok). Okunamazsa bunu söyleyen tek satır
// çizilir (3126); son okunan liste varken yenileme hatası onu silmez.
export function useEmrinAdimlari(emirId: number | null, yenidenSor: unknown): { v: AdimDurumuTerminalCevabi | null; hata: boolean } {
  const [v, vYaz] = useState<AdimDurumuTerminalCevabi | null>(null);
  const [hata, hataYaz] = useState(false);
  useEffect(() => { vYaz(null); hataYaz(false); }, [emirId]);
  useEffect(() => {
    if (emirId === null) return;
    let canli = true;
    api.get<AdimDurumuTerminalCevabi>(`/adimli-emirler/${String(emirId)}/adim-durumu/terminal`)
      .then((c) => { if (canli) { vYaz(c); hataYaz(false); } })
      .catch(() => { if (canli) hataYaz(true); });
    return () => { canli = false; };
  }, [emirId, yenidenSor]);
  return { v, hata: hata && v === null };
}

type Adim = AdimDurumuTerminalCevabi['adimlar'][number];
const tamamSayisi = (l: readonly Adim[]): number => l.filter((a) => a.statu === 'bitti').length;
const ilerlemeMetni = (l: readonly Adim[]): string => `${String(tamamSayisi(l))}/${String(l.length)} adım tamamlandı`;
const OKUNAMADI = 'Rota adımları okunamadı';
export const adimCizgisiKimligi = (isEmriId: number): string => `tc-ay1-emrin-adimi-${String(isEmriId)}`;

// 3126: emrin bütün adımları iş kimliğinin altında tek şerit; renk ve simge Adım Durumu statüsünündür, bu adım çerçevelidir.
// Dokununca Adımlar görünümü o adımda açılır. TMI dışı ya da adımsız emirde çizilmez.
// Terminal cevabındaki adımlar rota akışının satırları; ekrandaki işin iş emri "bu adım"dır.
export function rotaAkisiAdimlari(v: AdimDurumuTerminalCevabi, isEmriId: number | null): RotaAkisiAdimi[] {
  return v.adimlar.map((a) => ({ anahtar: `${String(a.isEmriId)}-${String(a.opNo)}`, opNo: a.opNo, ad: a.ad, statu: a.statu, yuzde: a.yuzde, bu: a.isEmriId === isEmriId }));
}

// 4646: malzeme verilince her adımın altında Giren ve Çıkan tüpü (İş ayrıntısı › Rota'daki sütunlarla aynı). Önizlemede verilmez.
// emirNo (4646 D2): Malzeme iste notunda adımın emri.
export interface AdimMalzemesi { emirId: number; urunKodu: string | null; emirNo?: string | null }
export function EmrinAdimlari({ v, hata = false, isEmriId, malzeme = null }: { v: AdimDurumuTerminalCevabi | null; hata?: boolean; isEmriId: number | null; malzeme?: AdimMalzemesi | null }) {
  // 4646 Arayüz: tüplerle satırlar uzadı; liste ilk okununca ekrandaki adım görünür alana gelir (büyük yazıda ilk ekranın altına düşmesin).
  // Her emir adımı için bir kez: yenileme operatörün kaydırdığı yeri bozmaz.
  const kaydirilan = useRef<number | null>(null);
  useEffect(() => {
    if (v === null || isEmriId === null || kaydirilan.current === isEmriId) return;
    kaydirilan.current = isEmriId;
    document.getElementById(adimCizgisiKimligi(isEmriId))?.scrollIntoView?.({ block: 'center' });
  }, [v, isEmriId]);
  if (hata) return <p className="tc-ay1-adim-durumu tc-ay1-soluk" role="status"><Simge ad="alert" boyut="k" />{OKUNAMADI}</p>;
  if (v === null || v.adimlar.length === 0) return null;
  const tamam = tamamSayisi(v.adimlar);
  return (
    <section className="tc-ay1-adim-durumu" aria-label="Emrin adımları">
      <h3><Simge ad="route" boyut="k" />Emrin adımları · son durum · {ilerlemeMetni(v.adimlar)}</h3>
      <progress className="tc-ay1-adim-toplam" max={v.adimlar.length} value={tamam} aria-label={ilerlemeMetni(v.adimlar)} />
      <ol>
        {v.adimlar.map((a) => {
          const g = ADIM_STATUSU[a.statu];
          return (
            <li key={a.isEmriId} id={adimCizgisiKimligi(a.isEmriId)} aria-current={a.isEmriId === isEmriId ? 'step' : undefined}>
              <span className="tc-ay1-adim-op">OP {a.opNo}</span>
              <span className="tc-ay1-adim-ad">
                {a.ad}{a.isEmriId === isEmriId ? ' · bu adım' : ''}
              </span>
              <span className="tc-ay1-hz-cip" data-ton={g.ton === 'bilgi' ? 'tamam' : g.ton} data-sakin="" title={a.nedenler.join(', ') || undefined}>
                <Simge ad={g.simge} boyut="k" /><span>{g.ad}</span>
              </span>
              {/* 4366 a: önceki adımın beklemesi sürüyorsa bitişi (geniş düzende İş ayrıntısı › Rota'daki satırla aynı). */}
              {a.beklemeBitisi ? <small className="tc-ay1-bekleme-bitisi"><Simge ad="clock" boyut="k" />Bekleme bitişi {zamanMetni(a.beklemeBitisi)}</small> : null}
              {/* 4646 Arayüz: bitmiş adımın çubuğu bilgi taşımaz (rozet "Bitti" der); yalnız sürenlerde. */}
              {a.statu === 'bitti' ? null : (
                <span className="tc-ay1-adim-yuzde">
                  <progress max={100} value={a.yuzde} aria-label={`OP ${String(a.opNo)} ilerleme`} /><small className="tc-ay1-mono">%{a.yuzde}</small>
                </span>
              )}
              {malzeme ? (
                <span className="tc-ay1-adim-malzeme">
                  {(['gelen', 'cikan'] as const).map((yon) => (
                    <AdimTupu key={yon} yon={yon} istasyonId={a.fason ? null : a.istasyonId ?? null} emirId={malzeme.emirId} opNo={a.opNo} urunKodu={malzeme.urunKodu} hedef={a.hedef ?? 0} etiketli />
                  ))}
                  <AdimMalzemeIste istasyonId={a.fason ? null : a.istasyonId ?? null} emirId={malzeme.emirId} opNo={a.opNo} urunKodu={malzeme.urunKodu} bitti={a.statu === 'bitti'}
                    etiket={`${malzeme.emirNo ?? ''} · OP ${String(a.opNo)}`} />
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
