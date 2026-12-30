import type { ReactNode } from 'react';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { Rozet, type RozetTonu } from '../../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../../ortak/veri/zaman-metni.ts';
import { logoHucresi, logoKalemSatirlari } from '../ekran/logo-satiri.tsx';
import { gecikmeMetni, kalemNerede, miktarMetni, talepTermini, type Kalem, type NeredeGrubu, type TalepTermini } from './nerede.ts';
import type { TalepSatiri } from './TalepListesi.tsx';
import '../ekran/siparis-grubu.css';

// Talepler tablosunda (5449) talebin kalemleri aynı sütunlarda alt satırdır; talebe ait bilgi üst satırda kalır, burada boştur.
export interface TalepKalemi { k: Kalem; sira: number }
const TON: Record<NeredeGrubu, RozetTonu> = { sizde: 'uyari', satin: 'bilgi', yolda: 'bilgi', geldi: 'tamam', kapandi: 'pasif', iptal: 'pasif' };

// Gelmiş kalemin gecikmesi geçmiş bilgisidir, kırmızı durmaz.
function GecRozeti({ gun, metin, geldi }: { gun: number; metin: string; geldi: boolean }) {
  return <span title={`İhtiyaçtan ${String(gun)} gün sonra`}><Rozet ton={geldi ? 'pasif' : 'hata'} gorunum="cizgi">{metin}</Rozet></span>;
}
export function TalepGecikmesi({ t }: { t: Talebim }) {
  const n = talepTermini(t);
  const metin = n === null ? null : gecikmeMetni(t, n);
  return n === null || n.gecGun === null || metin === null ? null : <GecRozeti gun={n.gecGun} metin={metin} geldi={n.geldi} />;
}
export const TerminsizKalem = ({ n }: { n: TalepTermini }) => (n.terminsiz > 0 ? <span className="sa-talep-not">{`${String(n.terminsiz)} kalemin termini yok`}</span> : null);
export function TerminHucresi({ t }: { t: Talebim }) {
  const n = talepTermini(t);
  if (n === null) return null;
  return (
    <span className="sa-tl-termin">
      <span>{tarihMetni(n.gun)}</span>
      <TalepGecikmesi t={t} />
      {n.siparisli < n.kalem && <span className="sa-talep-not">{`${String(n.siparisli)}/${String(n.kalem)} siparişte`}</span>}
      <TerminsizKalem n={n} />
    </span>
  );
}
function KalemTermini({ t, k }: { t: Talebim; k: Kalem }) {
  const n = kalemNerede(t, k);
  if (n.beklenen === null || n.grup === 'iptal') return null;
  return (
    <span className="sa-tl-termin">
      <span>{tarihMetni(n.beklenen)}</span>
      {n.gecGun !== null && <GecRozeti gun={n.gecGun} metin={`+${String(n.gecGun)} gün`} geldi={n.grup === 'geldi'} />}
      {n.pay > 1 && <span className="sa-talep-not" title="En geç payın günü">{`${String(n.pay)} firmada`}</span>}
    </span>
  );
}
const gelenKismi = (k: Kalem): string | null => {
  const gelen = Number(k.gelenMiktar ?? 0);
  return k.miktar !== null && gelen > 0 && gelen < Number(k.miktar) ? `${miktarMetni(k.gelenMiktar!)} geldi` : null;
};
export const kalemMiktari = (k: Kalem): string | null => (k.miktar === null ? null : `${miktarMetni(k.miktar)} ${k.birim}`);
const HUCRE: Readonly<Record<string, (x: TalepKalemi, t: Talebim) => ReactNode>> = {
  no: ({ sira }) => <span className="sa-sp-kalem-no">{`${String(sira)}. kalem`}</span>,
  durum: ({ k }, t) => { const n = kalemNerede(t, k); return <Rozet ton={TON[n.grup]}>{n.metin}</Rozet>; },
  'emir-iptali': ({ k }) => (k.iptalEmirNo ? <Rozet ton="uyari">{`${k.iptalEmirNo} iptal`}</Rozet> : null),
  // Miktar ve kod adın altındadır: sağdaki sütunlara kaydırmadan okunur.
  talep: ({ k }) => <span className="sa-tl-kalem"><span>{k.ad}</span><span className="sa-talep-not">{[[kalemMiktari(k), gelenKismi(k)].filter(Boolean).join(', '), k.malzeme?.kod].filter(Boolean).join(' · ')}</span></span>,
  ihtiyac: ({ k }, t) => { const g = k.ihtiyacTarihi ?? t.ihtiyacTarihi; return g ? tarihMetni(g) : null; },
  termin: ({ k }, t) => <KalemTermini t={t} k={k} />,
  sebep: ({ k }) => k.uretimEmriNo ?? null,
};
// Logo belgesinin alanları sipariş listesinin adlarıyla durur.
const LOGO_ALANI: Readonly<Record<string, string>> = { no: 'no', talep: 'konu', kalem: 'gelen', eksik: 'eksik' };

export const kalemSatiriMi = (x: TalepSatiri): boolean => (x.tur === 'talep' ? x.kalemi !== undefined : x.tur === 'logo' && x.b.logoKalemi !== undefined);
export const kalemAdi = (x: TalepSatiri): string | null => (x.tur === 'talep' ? x.kalemi?.k.ad ?? null : x.tur === 'logo' ? x.b.logoKalemi?.k.ad ?? null : null);
export const kalemHucresi = (anahtar: string, x: TalepSatiri): ReactNode => {
  if (x.tur === 'talep' && x.kalemi) return HUCRE[anahtar]?.(x.kalemi, x.t) ?? null;
  const alan = LOGO_ALANI[anahtar];
  return x.tur === 'logo' && alan !== undefined ? logoHucresi(alan, x.b) : null;
};
// Ön talep tek malzemedir, altı yoktur. Talebin başlığı kaleminin adı olmayabilir: tek kalemli talep de açılır.
export const kalemSatirlari = (x: TalepSatiri): TalepSatiri[] | null => (kalemSatiriMi(x) || x.tur === 'on' ? null
  : x.tur === 'logo' ? logoKalemSatirlari(x.b)?.map((b) => ({ tur: 'logo' as const, b })) ?? null
    : x.t.kalemler.map((k, i) => ({ tur: 'talep' as const, t: x.t, kalemi: { k, sira: i + 1 } })));
