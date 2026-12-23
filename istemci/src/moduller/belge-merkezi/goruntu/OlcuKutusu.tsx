import { Dugme } from '../../../ortak/arayuz/index.ts';
import { ikiliOlcu, olcuMetni, secimAdi, tekOlcu, type OlcuSonucu, type Secim } from './olcum.ts';
import './olcum.css';

export const secimSonucu = (s: readonly Secim[]): OlcuSonucu | null => (s[0] === undefined ? null : s[1] === undefined ? tekOlcu(s[0]) : ikiliOlcu(s[0], s[1]));

// Ölçü kutusu modelin alt kenarında durur: seçilen yerler, ana ölçü, ayrıntı. payMm: eğri yüzeyde ağın payı.
export function OlcuKutusu({ secimler, payMm, temizle }: { secimler: readonly Secim[]; payMm: number; temizle: () => void }) {
  const sonuc = secimSonucu(secimler);
  if (sonuc === null) return <div className="tc-cz-olcu" role="status"><p className="tc-cz-olcu-not">Yüzey, kenar ya da köşe seçin.</p></div>;
  const ana = sonuc.satirlar.find((s) => s.ana), ayrinti = sonuc.satirlar.filter((s) => s !== ana);
  const yaklasik = sonuc.satirlar.some((s) => s.yaklasik);
  return (
    <div className="tc-cz-olcu">
      <div role="status" className="tc-cz-olcu-govde">
        <ol className="tc-cz-olcu-secim">
          {secimler.map((s, i) => {
            const kendi = secimler.length > 1 ? tekOlcu(s).satirlar.find((x) => x.ana) : undefined;
            return <li key={i} data-sira={i + 1}>{secimAdi(s)}{kendi && <span className="mono"> {olcuMetni(kendi)}</span>}</li>;
          })}
        </ol>
        {ana && <p className="tc-cz-olcu-ana"><span>{ana.ad}</span><b className="mono">{olcuMetni(ana)}</b></p>}
        {ayrinti.length > 0 && (
          <dl className="tc-cz-olcu-ayrinti">
            {ayrinti.map((s) => <div key={s.ad}><dt>{s.ad}</dt><dd className="mono">{olcuMetni(s)}</dd></div>)}
          </dl>
        )}
        {sonuc.not !== undefined && <p className="tc-cz-olcu-not">{sonuc.not}</p>}
        {yaklasik && <p className="tc-cz-olcu-not">≈ yaklaşık: eğri yerde pay {payMm.toLocaleString('tr-TR', { maximumSignificantDigits: 1 })} mm kadardır.</p>}
      </div>
      <Dugme simge="trash" onClick={temizle}>Temizle</Dugme>
    </div>
  );
}
