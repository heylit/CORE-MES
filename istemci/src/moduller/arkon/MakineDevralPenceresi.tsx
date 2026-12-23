import { OnayPenceresi } from '../../ortak/arayuz/index.ts';
import type { MakineDoluRedi } from './baglanti.ts';
import './arkon.css';

// Makine (ya da makinesiz işin istasyon yeri) başka işte doluyken başlatma reddedilir; kullanıcı o işi durdurup kendi işini başlatmayı onaylayabilir.
// ARK-5 b: aynı iş makinede başkasının çalışmasıyla sürüyorsa kullanıcı işi durdurmadan çalışmayı devralabilir.
// `benim`: oturumdaki kişi; makineyi kendisi tutuyorsa adı üçüncü kişi gibi yazılmaz.
export const devralMetni = (red: MakineDoluRedi, benim: number | string | null = null): string => {
  if (red.tur === 'calisma') return `Bu iş makinede ${red.adlar.join(', ')} adına çalışıyor.`;
  const { doluOlan } = red;
  const yer = doluOlan.makine === null ? 'bu istasyonda' : `${doluOlan.makine.ad} makinesinde`;
  // Aynı emrin öteki adımı: emir numarası operatörün kendi işininkiyle aynıdır.
  const is = doluOlan.emir.id === red.devralEmirId ? `${doluOlan.emir.emirNo} emrinin öteki adımını` : `${doluOlan.emir.emirNo} işini`;
  if (String(benim) === String(doluOlan.kisi.id)) return `${yer.charAt(0).toLocaleUpperCase('tr')}${yer.slice(1)} ${is} siz başlattınız, önce durdurulmalı.`;
  return `${doluOlan.kisi.ad}, ${yer} ${is} başlattı, önce durdurulmalı.`;
};

interface Ozellikler {
  red: MakineDoluRedi | null;
  benim?: number | string | null;
  yukleniyor: boolean;
  onayla: () => void;
  vazgec: () => void;
}

export function MakineDevralPenceresi({ red, benim = null, yukleniyor, onayla, vazgec }: Ozellikler) {
  const calisma = red?.tur === 'calisma';
  return (
    <OnayPenceresi
      acik={red !== null}
      baslik={calisma ? 'İş başkasında' : 'Makine dolu'}
      onayMetni={calisma ? 'Devral' : 'Durdur ve başlat'}
      yukleniyor={yukleniyor}
      onayla={onayla}
      vazgec={vazgec}
    >
      {red !== null && (
        <div className="tc-arkon-devral">
          <p>{devralMetni(red, benim)}</p>
          <p className="tc-arkon-devral-not">
            {calisma ? 'Onaylarsanız iş durmaz; onların çalışması duraklatılır ve iş sizin adınıza sürer.' : 'Onaylarsanız o iş durdurulur ve sizin işiniz başlatılır.'}
          </p>
        </div>
      )}
    </OnayPenceresi>
  );
}
