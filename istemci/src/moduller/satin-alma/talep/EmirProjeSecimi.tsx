import { useMemo, useState } from 'react';
import { AramaliSecim } from '../../../ortak/arayuz/index.ts';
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

export function ProjeSecimi({ projeler, ...geri }: Ortak & { projeler: readonly ProjeSecenegi[] }) {
  const [ara, araYaz] = useState('');
  const sonuc = useMemo(() => projeAra(projeler, ara, geri.deger), [projeler, ara, geri.deger]);
  // Müşteri alanı yalnız projeleri okuyabilene gelir; ötekine müşteriyle aranır denmez.
  const musterili = projeler.some((p) => p.musteri !== undefined);
  return <Secici {...geri} alan sonuc={sonuc} araYaz={araYaz} araYerTutucu={musterili ? 'Proje, müşteri ya da malzeme' : 'Proje ya da malzeme'} />;
}
