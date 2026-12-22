import { Bant, Dugme, Simge, type BildirimTonu } from '../../../../ortak/arayuz/index.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { PERSONEL_UYARISI, personelAcKomutu, personelUyarisi } from './personel-uyarisi.ts';
import type { TaslakYazici } from './taslak.ts';

// 4302: personel ya da yetkinlik kısıtı kapalıyken planın üstündeki uyarı ve kısıtı açma kısayolu. Kısayol kısıtı taslağa yazar, planı
// kendiliğinden yeniden dizmez (bütün planı dizmek uzun sürer); kişi Plan > Baştan kur ile kısıtlı planı kurar.
export function PersonelUyarisi({ c, taslak, kilitli, bildir, satir = false }: {
  c: PlanlamaCalismasi;
  // Yazamayan kişide null: uyarı görünür, kısayol görünmez.
  taslak: TaslakYazici | null;
  kilitli: boolean;
  bildir: (ton: BildirimTonu, ileti: string) => void;
  // 4662: araç satırında tek çip (Kokpit'in sade düzeni); büyük bant yerine.
  satir?: boolean;
}) {
  const u = personelUyarisi(c);
  if (u === null) return null;
  const ac = async () => {
    const k = personelAcKomutu(c);
    if (taslak === null || k === null) return;
    if (await taslak.yaz(k, false)) bildir('bilgi', `${u.adlar.join(' ve ')} açıldı. Plan bu kısıtla yeniden hesaplanmadı: Plan > Baştan kur ile kurun.`);
  };
  if (satir) {
    // Tek yüzey: "Personel kısıtı kapalı · Aç"; ayrıntı ipucunda, kısayol bağlantı görünümlü (çip içinde ikinci çerçeve yok).
    return (
      <span className="tc-pyq-personel-cip" data-personel-uyari="" role="note" title={`${PERSONEL_UYARISI} Kapalı: ${u.adlar.join(', ')}.`}>
        <Simge ad="alert" boyut="k" /><b>Personel<span className="tc-pyq-personel-uzun"> kısıtı</span> kapalı</b>
        {taslak !== null && (
          <button type="button" className="tc-pyq-personel-ac" aria-label={u.kapali.length > 1 ? 'Kısıtları aç' : 'Kısıtı aç'} disabled={kilitli || taslak.mesgul} onClick={() => { void ac(); }}>Aç</button>
        )}
      </span>
    );
  }
  return (
    <div className="tc-pyq-personel-uyari" data-personel-uyari="">
      <Bant ton="uyari" rol="note" baslik={PERSONEL_UYARISI}
        eylem={taslak !== null ? <Dugme tur="ikincil" simge="check" disabled={kilitli || taslak.mesgul} onClick={() => { void ac(); }}>{u.kapali.length > 1 ? 'Kısıtları aç' : 'Kısıtı aç'}</Dugme> : undefined}>
        Kapalı: {u.adlar.join(', ')}.
      </Bant>
    </div>
  );
}
