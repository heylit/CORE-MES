import { Bant, Dugme, type BildirimTonu } from '../../../../ortak/arayuz/index.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { PERSONEL_UYARISI, personelAcKomutu, personelUyarisi } from './personel-uyarisi.ts';
import type { TaslakYazici } from './taslak.ts';

// 4302: personel ya da yetkinlik kısıtı kapalıyken planın üstündeki uyarı ve kısıtı açma kısayolu. Kısayol kısıtı taslağa yazar, planı
// kendiliğinden yeniden dizmez (bütün planı dizmek uzun sürer); kişi Plan > Baştan kur ile kısıtlı planı kurar.
export function PersonelUyarisi({ c, taslak, kilitli, bildir }: {
  c: PlanlamaCalismasi;
  // Yazamayan kişide null: uyarı görünür, kısayol görünmez.
  taslak: TaslakYazici | null;
  kilitli: boolean;
  bildir: (ton: BildirimTonu, ileti: string) => void;
}) {
  const u = personelUyarisi(c);
  if (u === null) return null;
  const ac = async () => {
    const k = personelAcKomutu(c);
    if (taslak === null || k === null) return;
    if (await taslak.yaz(k, false)) bildir('bilgi', `${u.adlar.join(' ve ')} açıldı. Plan bu kısıtla yeniden hesaplanmadı: Plan > Baştan kur ile kurun.`);
  };
  return (
    <div className="tc-pyq-personel-uyari" data-personel-uyari="">
      <Bant ton="uyari" rol="note" baslik={PERSONEL_UYARISI}
        eylem={taslak !== null ? <Dugme tur="ikincil" simge="check" disabled={kilitli || taslak.mesgul} onClick={() => { void ac(); }}>{u.kapali.length > 1 ? 'Kısıtları aç' : 'Kısıtı aç'}</Dugme> : undefined}>
        Kapalı: {u.adlar.join(', ')}.
      </Bant>
    </div>
  );
}
