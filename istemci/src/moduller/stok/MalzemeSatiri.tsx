import { createContext, useState, type ReactNode } from 'react';
import type { TakipEki } from '#paylasilan/sozlesme/stok-malzeme-takibi.ts';
import { Simge } from '../../ortak/arayuz/index.ts';
import { kisaZaman, kisiMetni, parcasi, type Takip, type TakipParcasi } from './malzeme-takibi.ts';
import { PartiIziPenceresi } from './PartiIzi.tsx';
import { useIslem } from './ortak.tsx';
import { Ayrinti, SikSatir } from './SikSatir.tsx';

// Grup başlığında emir ve ürün zaten yazar; kartta yalnız operasyon kalır.
export const IsBasliginda = createContext(false);

// Lot izini açma yetkisi olmayanda lot no'su düz yazıdır.
export function LotBagi({ lot, partiId }: { lot: string | null; partiId: number | null }) {
  const acar = useIslem('sayfa.stok');
  const [acik, setAcik] = useState(false);
  if (lot === null) return <>Lotsuz</>;
  if (!acar || partiId === null) return <span className="tc-mty-lot-no">{lot}</span>;
  return (
    <>
      <button type="button" className="tc-mty-lot" onClick={() => setAcik(true)} aria-label={`${lot} lotunun izi`}>{lot}<Simge ad="chev-right" boyut="k" /></button>
      {acik && <PartiIziPenceresi partiId={partiId} lotNo={lot} kapat={() => setAcik(false)} />}
    </>
  );
}

const kisaIs = (t: Takip): string => [t.op, t.emirNo].filter(Boolean).join(' · ') || 'Emirsiz';
// Kendi kartını çizen listelerde (sepet) malzemenin altındaki tek bilgi sırası; tamamı düğmeyle yerinde açılır.
export function TakipBilgisi({ t, parca }: { t: Takip; parca?: TakipParcasi | undefined }) {
  const [acik, setAcik] = useState(false);
  return (
    <div className="tc-mty-ek">
      <span>{kisaIs(t)}{t.nereye !== '' && `, ${t.nereye} için`}</span>
      {t.isteyen !== null && <span>isteyen {kisiMetni(t.isteyen)}{t.acilis !== null && ` ${kisaZaman(t.acilis)}`}</span>}
      {parca && <span>lot <LotBagi lot={parca.lot} partiId={parca.partiId} /></span>}
      <button type="button" aria-haspopup="dialog" aria-label={`${t.malzemeAd} ayrıntısı`} onClick={() => setAcik(true)}>Ayrıntı<Simge ad="chev-right" boyut="k" /></button>
      {acik && <Ayrinti t={t} parca={parca} kapat={() => setAcik(false)} />}
    </div>
  );
}

// Teslim ve istek listelerinin satırı; ne yapılacağı sağda, gerisi satıra basınca. Miktarı yalnız birimiyle gelen metin değiştirir (kutu, adet).
export function MalzemeSatiri({ ek, ad, miktar, ustu, icerik, alti, children }: { ek: TakipEki; icerik?: ReactNode; alti?: ReactNode; ad?: string | undefined; miktar?: string | undefined; ustu?: ReactNode; children?: ReactNode }) {
  return <SikSatir t={ek.t} parca={parcasi(ek)} ad={ad} miktar={miktar !== undefined && /[a-zçğıöşü]/i.test(miktar) ? miktar : undefined} etiket={ustu} sizde={children && ek.parcaId === undefined && ek.t.parcalar.length === 0 ? 'hazirla' : null} icerik={icerik} alti={alti} eylem={children} />;
}

// Kapalı iş satırında malzemenin altına yazılan tek satır.
export function kisaBilgi(ek: TakipEki): string {
  const { t } = ek, p = parcasi(ek) ?? (t.istenen === null ? t.parcalar[0] : undefined);
  return [t.nereye === '' ? null : `${p?.nereden ?? t.nereden} → ${t.nereye}`, t.op, p?.goturen ? `götüren ${kisiMetni(p.goturen)}` : t.isteyen ? `isteyen ${kisiMetni(t.isteyen)}` : null, p?.lot ? `lot ${p.lot}` : null].filter(Boolean).join(' · ');
}
