import { Simge } from '../../../../ortak/arayuz/index.ts';

// Kademe yol izi: Tüm plan > sipariş > emir. İnilen kademenin üstündekiler düğmedir (çıkar), bulunulan kademe odaklanabilir başlıktır.
export function YolIzi({ odakVar, siparisAdi, emirAdi, emirde, kademeYazisi, tumPlan, sipariseDon }: {
  odakVar: boolean; siparisAdi: string | null; emirAdi: string | null; emirde: boolean; kademeYazisi: string; tumPlan: () => void; sipariseDon: () => void;
}) {
  return (
    <nav className="tc-pyq-yolizi" aria-label="Yol izi" data-yol-izi="" data-odak={odakVar ? '' : undefined}>
      <ol>
        <li>{odakVar
          ? <button type="button" className="tc-pyq-ok" title="Bütün siparişlere çık" onClick={tumPlan}><Simge ad="zout" boyut="k" />Tüm plan</button>
          : <b aria-current="page" tabIndex={-1}>Tüm plan</b>}</li>
        {siparisAdi !== null && (
          <li><span aria-hidden="true">›</span>{!emirde
            ? <b aria-current="page" tabIndex={-1}>{siparisAdi}</b>
            : <button type="button" className="tc-pyq-ok" title="Siparişin emirlerine çık" onClick={sipariseDon}>{siparisAdi}</button>}</li>
        )}
        {emirAdi !== null && <li><span aria-hidden="true">›</span><b aria-current="page" tabIndex={-1}>{emirAdi}</b></li>}
      </ol>
      <small className="tc-pyq-yolizi-kademe" role="status">{kademeYazisi}</small>
    </nav>
  );
}
