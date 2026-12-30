import { Simge } from '../../ortak/arayuz/index.ts';
import { farkMetni, hazirlikOzeti, type MatrisAdimi } from './adim-matrisi.ts';

// 3738: adımın hazırlık özeti: "tamam/toplam", eksik sayısı ve elle yazılan madde sayısı.
// 3741: hücrede "şablondan N fark" (bu OP'ye özel şablon farkı ve şablon dışı madde); yoksa görünmez.
export function FarkRozeti({ adim }: { adim: MatrisAdimi }) {
  if (adim.sablondanFark <= 0) return null;
  return <span className="tc-am-fark" title={farkMetni(adim.sablondanFark)}><Simge ad="edit" boyut="k" /><span aria-hidden="true">{adim.sablondanFark}</span></span>;
}

export function HazirlikCubugu({ adim, sinif = '' }: { adim: MatrisAdimi; sinif?: string }) {
  const o = hazirlikOzeti(adim);
  return (
    <span className={`tc-am-hz ${sinif}`.trim()}>
      <span className="tc-am-hz-sayi">{o.tamam}/{o.toplam}</span>
      {o.eksik > 0 && <span className="tc-am-hz-eksik" title={`${String(o.eksik)} eksik`}><Simge ad="x" boyut="k" />{o.eksik}</span>}
      {o.elle > 0 && <span className="tc-am-hz-elle" title={`${String(o.elle)} madde elle`}><Simge ad="user" boyut="k" />{o.elle}</span>}
      <FarkRozeti adim={adim} />
    </span>
  );
}
