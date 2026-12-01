import type { OeeCevabi, OeeOlcusu } from '#paylasilan/sozlesme/oee.ts';
import { enZayifHalka, IYI_ESIK, isiTonu, makineSiralamasi, siralamaBasligi } from './gorunum.ts';

// 4084: OEE sayfasının iki infografiği. Çubuk ve halkalar SVG'dir (ölçü veriden; ekran renk ve ölçü yazmaz), renk ısı tonu sınıfından.

const yuzde = (x: number | null): string => (x === null ? '—' : `%${(x * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`);

// En zayıf makine en üstte; %85 hedef çizgisi. Ölçek %100'dür (performans %100'ü aşsa da OEE aşmaz; aşarsa çubuk tam dolar).
export function MakineSiralamasi({ veri }: { veri: OeeCevabi }) {
  const s = makineSiralamasi(veri);
  return (
    <figure className="tc-oee-grafik" aria-label="Makine OEE sıralaması">
      <figcaption className="tc-oee-bulgu">{siralamaBasligi(s)}</figcaption>
      {s.satirlar.length > 0 && (
        <ol className="tc-oee-sira">
          {s.satirlar.map((m) => (
            <li key={m.id} data-ton={isiTonu(m.oee)}>
              <span className="tc-oee-sira-ad" title={`${m.kod} ${m.ad}`}>{m.kod}</span>
              <svg className="tc-oee-sira-cubuk" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label={`${m.kod}: OEE ${yuzde(m.oee)}`}>
                <rect className="tc-oee-sira-zemin" width={100} height={10} />
                <rect className="tc-oee-sira-dolu" width={Math.min(100, m.oee * 100)} height={10} />
                <line className="tc-oee-sira-hedef" x1={IYI_ESIK * 100} x2={IYI_ESIK * 100} y1={0} y2={10} />
              </svg>
              <span className="tc-oee-sira-deger">{yuzde(m.oee)}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="tc-oee-not">
        Sarı çizgi %85 hedef.{s.disarida > 0 && ` ${s.disarida} makinenin OEE'si hesaplanamadı (veri eksik ya da planlı süre yok); sıralamada yok.`}
      </p>
    </figure>
  );
}

const CEVRE = 2 * Math.PI * 40;

function Halka({ deger, ad }: { deger: number | null; ad: string }) {
  const dolu = deger === null ? 0 : Math.min(1, Math.max(0, deger));
  return (
    <div className="tc-oee-halka" data-ton={isiTonu(deger)}>
      <svg viewBox="0 0 100 100" role="img" aria-label={`${ad} ${yuzde(deger)}`}>
        <circle className="tc-oee-halka-zemin" cx={50} cy={50} r={40} />
        {deger !== null && <circle className="tc-oee-halka-dolu" cx={50} cy={50} r={40} strokeDasharray={`${CEVRE * dolu} ${CEVRE}`} transform="rotate(-90 50 50)" />}
        <text className="tc-oee-halka-metin" x={50} y={50} textAnchor="middle" dominantBaseline="central">{yuzde(deger)}</text>
      </svg>
      <span>{ad}</span>
    </div>
  );
}

// Tesisin A x P x Q halkaları ve çarpım: OEE üçünün çarpımıdır.
export function ApqHalkalari({ o }: { o: OeeOlcusu }) {
  const zayif = enZayifHalka(o);
  return (
    <figure className="tc-oee-grafik" aria-label="Tesis A × P × Q">
      <figcaption className="tc-oee-bulgu">Tesis: kullanılabilirlik × performans × kalite</figcaption>
      <div className="tc-oee-halkalar">
        <Halka deger={o.kullanilabilirlik} ad="Kullanılabilirlik" />
        <Halka deger={o.performans} ad="Performans" />
        <Halka deger={o.kalite} ad="Kalite" />
      </div>
      <p className="tc-oee-not">
        {yuzde(o.kullanilabilirlik)} × {yuzde(o.performans)} × {yuzde(o.kalite)} = OEE {yuzde(o.oee)}.
        {zayif !== null && ` En zayıf halka ${zayif.toLocaleLowerCase('tr-TR')}.`}
      </p>
    </figure>
  );
}
