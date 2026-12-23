import { FazlaRozeti, Rozet } from '../../../ortak/arayuz/index.ts';
import type { IadeBekleyen } from '../merkez/calc.ts';
import { yenile } from '../merkez/store.ts';
import type { ExcessLine } from '../merkez/tipler.ts';
import { nfx } from '../merkez/util.ts';

// 4827: siparişin fazla gelen kalemleri tek rozette. Tek kalemde fazlanın kendisi yazar ve penceresi açılır; birden çoksa kalem sayısı.
const acikMi = (f: ExcessLine) => f.ozet.durum === 'acik';
export const KalemFazlasi = ({ f }: { f: ExcessLine }) => (
  <FazlaRozeti ozet={f.ozet} hedef={{ siparisSatirId: f.satirId }} ad={f.item} degisti={() => { void yenile(); }} />
);
export function SiparisFazlasi({ fazlalar }: { fazlalar: readonly ExcessLine[] }) {
  const [tek] = fazlalar;
  if (!tek) return null;
  return fazlalar.length === 1 ? <KalemFazlasi f={tek} /> : <Rozet ton={fazlalar.some(acikMi) ? 'uyari' : 'pasif'}>{cokluFazlaMetni(fazlalar)}</Rozet>;
}
// 4829: tedarikçiye iade edilip yenisi beklenen kalem. Tek kalemde miktarıyla, birden çoksa kalem sayısıyla yazar.
export const iadeBekleyenMetni = (l: readonly IadeBekleyen[]): string =>
  (l.length === 1 ? `İade edildi, ${nfx.format(l[0]!.miktar)} ${l[0]!.birim} bekleniyor` : `İade edildi, ${String(l.length)} kalem bekleniyor`);
export function IadeBekliyor({ iadeler }: { iadeler: readonly IadeBekleyen[] }) {
  if (iadeler.length === 0) return null;
  return <span className="tc-fazla"><Rozet ton="uyari" gorunum="cizgi">{iadeBekleyenMetni(iadeler)}</Rozet></span>;
}
export const cokluFazlaMetni = (l: readonly ExcessLine[]): string => `Fazla: ${String(l.length)} kalem${l.some(acikMi) ? '' : ', kabul edildi'}`;
