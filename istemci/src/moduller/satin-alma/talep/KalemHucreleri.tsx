// Talebin sayfasındaki kalem tablosunun "Nerede" ve "Beklenen geliş" hücreleri: kalemin adımı ve ne zaman geleceği (kalemNerede).
import { Rozet } from '../../../ortak/arayuz/index.ts';
import { NEREDE_ADIMLARI, type Nerede } from './nerede.ts';
import { gunYaz, musteriTerminiUyarisi } from './ortak.ts';

export function Noktalar({ n }: { n: Nerede }) {
  if (n.sira === null) return <Rozet ton="pasif">{n.metin}</Rozet>;
  const sira = n.sira;
  return (
    <span className="sa-nerede">
      <span className="sa-nerede-noktalar" role="img" aria-label={`${n.metin}: ${String(Math.min(sira + 1, NEREDE_ADIMLARI.length))} / ${String(NEREDE_ADIMLARI.length)}`}>
        {NEREDE_ADIMLARI.map((a, i) => <span key={a} title={a} data-durum={i < sira ? 'bitti' : i === sira ? 'simdi' : undefined} />)}
      </span>
      <b>{n.metin}</b>
    </span>
  );
}

// 3711: sipariş termini istenen günden sonraysa kaç gün geç olduğu; bölünmüş kalemde en geç payın günü ve firma sayısı.
export function Beklenen({ n }: { n: Nerede }) {
  if (n.beklenen === null) return <span className="sa-talep-not">—</span>;
  return (
    <span className="sa-talep-kalem-hucre">
      <span>{gunYaz(n.beklenen)}</span>
      {n.gecGun !== null && <span className="sa-talep-gecikti">+{n.gecGun} gün</span>}
      {n.pay > 1 && <span className="sa-talep-not" title="En geç payın günü">{n.pay} firmada</span>}
    </span>
  );
}

// 4702: bağlı emrin müşteri termini; ihtiyaç tarihi ona yetişmiyorsa altında uyarı.
export function MusteriTermini({ termin, ihtiyac }: { termin: string; ihtiyac: string | null }) {
  const uyari = musteriTerminiUyarisi(termin, ihtiyac);
  return (
    <span className="sa-talep-kalem-hucre">
      <span title="Müşteri siparişinin termini">{gunYaz(termin)}</span>
      {uyari !== null && <span className="sa-talep-gecikti">{uyari}</span>}
    </span>
  );
}
