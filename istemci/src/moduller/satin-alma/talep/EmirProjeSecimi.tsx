import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AramaliSecim, Simge } from '../../../ortak/arayuz/index.ts';
import { emirAra, projeAra, type AramaSonucu, type EmirSecenegi, type ProjeSecenegi } from './secim-arama.ts';

interface Ortak { etiket: string; bos: string; deger: string; sec: (deger: string) => void; disabled?: boolean; ipucu?: string }

// `alan`: üst bilgi hücresinde etiket ve ipucuyla; kalem tablosunda etiketi sütun başlığı verir.
function Secici({ alan, etiket, ipucu, sonuc, araYaz, ...geri }: Ortak & { alan: boolean; sonuc: AramaSonucu; araYaz: (ara: string) => void; araYerTutucu: string }) {
  const secim = <AramaliSecim {...geri} genis etiket={etiket} secenekler={sonuc.secenekler} araDegisti={araYaz} uyar={(d) => sonuc.uyanlar.has(d)} />;
  if (!alan) return secim;
  return (
    <div className="tc-alan">
      <span className="tc-alan-etiket">{etiket}</span>
      {secim}
      {ipucu && <p className="tc-alan-alt">{ipucu}</p>}
    </div>
  );
}

// `listedeYok`: seçili emir açık listede yoksa (kapanmış, daha başlamamış) gösterilecek numara.
export function EmirSecimi({ emirler, alan = false, listedeYok, ...geri }: Ortak & { emirler: readonly EmirSecenegi[]; alan?: boolean; listedeYok?: string }) {
  const [ara, araYaz] = useState('');
  const sonuc = useMemo(() => {
    const eksik = listedeYok !== undefined && geri.deger !== '' && !emirler.some((e) => e.deger === geri.deger);
    return emirAra(eksik ? [{ deger: geri.deger, baslik: listedeYok, no: listedeYok, parca: '', proje: null, musteriTermini: null }, ...emirler] : emirler, ara, geri.deger);
  }, [emirler, ara, listedeYok, geri.deger]);
  return <Secici {...geri} alan={alan} sonuc={sonuc} araYaz={araYaz} araYerTutucu="Emir no, malzeme ya da proje" />;
}

function useProjeArama(projeler: readonly ProjeSecenegi[], deger: string) {
  const [ara, araYaz] = useState('');
  const sonuc = useMemo(() => projeAra(projeler, ara, deger), [projeler, ara, deger]);
  // Müşteri alanı yalnız projeleri okuyabilene gelir; ötekine müşteriyle aranır denmez.
  const musterili = projeler.some((p) => p.musteri !== undefined);
  return { sonuc, araYaz, araYerTutucu: musterili ? 'Proje, müşteri ya da malzeme' : 'Proje ya da malzeme' };
}

export function ProjeSecimi({ projeler, ...geri }: Ortak & { projeler: readonly ProjeSecenegi[] }) {
  return <Secici {...geri} alan {...useProjeArama(projeler, geri.deger)} />;
}

export interface GenelProje { id: number | null; kod: string; ad: string }
// Daha açılmamış genel projenin seçenek değeri; proje kimlikleri 1'den başlar.
const ACILACAK = 0;

// Yeni talepte proje zorunludur. `genel`: kategorinin hazır gelen yıllık genel projesi; kişi başka proje seçene kadar o seçilidir
// (`deger` boş kalır). Proje açabilen, listede olmayanı yeni sekmede açar; dönünce liste yeniden okunur.
export function ZorunluProjeSecimi({ projeler, genel, deger, sec, acabilir, okundu, okunamadi, hatali }: {
  projeler: readonly ProjeSecenegi[]; genel: GenelProje | null; deger: string; sec: (deger: string) => void; acabilir: boolean; okundu: boolean; okunamadi: boolean; hatali: boolean;
}) {
  const hazir = genel === null ? '' : String(genel.id ?? ACILACAK);
  const secenekler = useMemo(() => (genel === null || projeler.some((p) => p.id === genel.id) ? projeler
    : [{ id: genel.id ?? ACILACAK, kod: genel.kod, ad: genel.ad }, ...projeler]), [projeler, genel]);
  const secili = deger === '' ? hazir : deger;
  const arama = useProjeArama(secenekler, secili);
  const kimlik = useId();
  // Açılacak liste boşsa kutu açılmaz; açılsa yazılmamış aramaya "uyan yok" derdi.
  const projeYok = okundu && secenekler.length === 0;
  return (
    <div className="sa-talep-proje" id="talep-proje" tabIndex={-1} data-hatali={hatali || undefined}>
      <span className="tc-alan-etiket">Proje <span className="tc-alan-zorunlu" aria-hidden="true">*</span></span>
      <div className="sa-talep-proje-satir">
        <AramaliSecim genis etiket="Proje" deger={secili} sec={(d) => sec(d === hazir ? '' : d)} secenekler={arama.sonuc.secenekler} araDegisti={arama.araYaz}
          uyar={(d) => arama.sonuc.uyanlar.has(d)} araYerTutucu={arama.araYerTutucu} yerTutucu={projeYok ? 'Aktif proje yok' : 'Proje seçin'} disabled={projeYok}
          baglanti={{ id: `${kimlik}-proje`, 'aria-describedby': undefined, 'aria-invalid': hatali || undefined, 'data-durak': secili === '' ? 'bos' : 'dolu' }} />
        {acabilir && (
          <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to="/projeler?yeni=1" target="_blank" rel="noopener noreferrer"
            aria-label="Yeni proje aç, yeni sekmede" title="Yeni sekmede proje açar; dönünce proje bu listede olur."><Simge ad="plus" /></Link>
        )}
      </div>
      {hatali && <p className="sa-talep-alan-hata" role="alert">Proje seçin.</p>}
      {genel !== null && secili === hazir ? <p className="tc-alan-alt">Yılın genel projesi hazır gelir; değiştirilebilir.</p>
        : <p className="tc-alan-alt">{okunamadi ? 'Projeler okunamadı; sayfayı yenileyin.' : 'Yalnız aktif projeler.'}{!acabilir && ' Proje yoksa Planlama açar.'}</p>}
    </div>
  );
}
