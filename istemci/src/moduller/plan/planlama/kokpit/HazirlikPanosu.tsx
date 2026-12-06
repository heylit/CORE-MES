import { Link } from 'react-router-dom';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import { EMIR_SAYFASI, KART_MADDE, rozetYazisi, uretimEmriKimligi, useHazirlik, type HazirlikRozeti } from './hazirlik.ts';

// 4236 K2: adım bilgisindeki hazırlık. Küçük kartta tek çip (basınca ayrıntı açılır); ayrıntıda eksik maddeler (en çok KART_MADDE, kalanı
// "+N daha"), her birinde sahibinin sayfası (kişi açabiliyorsa bağlantı, açamıyorsa sayfanın adı) ve emir ayrıntısına bağlantı.
// Hazır işte hiçbir şey çizilmez.
export function HazirlikCipi({ hz, ac, kimlik }: { hz: HazirlikRozeti; ac: (() => void) | null; kimlik: string }) {
  const yazi = `Hazırlık: ${String(hz.eksikler.length)} eksik`, etiket = `Hazırlık: ${rozetYazisi(hz)}`;
  const ic = <><Simge ad={hz.tur === 'durduran' ? 'x' : 'alert'} boyut="k" />{yazi}</>;
  return ac
    ? <button type="button" className="tc-pyq-hz-cip" data-hz={hz.tur} data-hz-kart={kimlik} aria-label={`${etiket}; ayrıntıyı aç`} title={etiket} onClick={ac}>{ic}</button>
    : <span className="tc-pyq-hz-cip" data-hz={hz.tur} data-hz-kart={kimlik} role="img" aria-label={etiket} title={etiket}>{ic}</span>;
}

export function HazirlikAyrintisi({ hz, job }: { hz: HazirlikRozeti; job: string }) {
  const { acabilir } = useHazirlik();
  const emirId = uretimEmriKimligi(job);
  const kalan = hz.eksikler.length - KART_MADDE;
  return (
    <div data-pano="hazirlik">
      <dt>Hazırlık</dt>
      <dd>
        <span className="tc-pyq-hz-cip" data-hz={hz.tur}>{rozetYazisi(hz)}</span>
        <ul className="tc-pyq-hz-liste">
          {hz.eksikler.slice(0, KART_MADDE).map((x) => (
            <li key={x.madde} data-hz={x.durdurur ? 'durduran' : 'uyaran'} data-hz-madde={x.madde}>
              <Simge ad={x.durdurur ? 'x' : 'alert'} boyut="k" />
              <span>
                <b>{x.ad} eksik · {x.durdurur ? 'durdurur' : 'uyarır'}</b>
                <small>
                  {x.durdurur ? 'Tamamlanmadan iş başlamaz' : 'İş uyarıyla başlar'}
                  {x.git && (acabilir(x.git.islem) ? <> · <Link to={x.git.yol}>{x.git.ad}</Link></> : ` · ${x.sahip} sayfasında`)}
                </small>
              </span>
            </li>
          ))}
          {kalan > 0 && <li data-hz-daha=""><span /><small>+{kalan} daha · tam liste emrin hazırlığında</small></li>}
        </ul>
        {emirId !== null && acabilir(EMIR_SAYFASI.islem) && <Link className="tc-pyq-hz-emir" to={EMIR_SAYFASI.yol(emirId)}><Simge ad="route" boyut="k" />Emre git</Link>}
      </dd>
    </div>
  );
}
