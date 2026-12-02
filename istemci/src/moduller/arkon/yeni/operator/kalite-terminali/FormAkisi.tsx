import { useEffect, useRef, useState } from 'react';
import { Dugme, Simge } from '../../../../../ortak/arayuz/index.ts';
import type { FormAdimi, FormIcerigi } from '../../../../kalite-merkezi/disari.ts';
import { Alan, Madde, TabloAdimi } from './FormAdimlari.tsx';
import { akisEksikleri, formBolumleri, type AkisEksigi } from './kurallar.ts';

// 4060-3 a: terminal formu Kalite Merkezi'ndeki gibi tek sayfa akar; bütün bölümler açık, yan listeden bölüme gidilir.
// Zorunlu alan denetimi tek tek kiptekiyle aynıdır; eksik kaldıkça "Özete geç" kapalıdır ve ilk eksiğe götüren düğme görünür.
export function FormAkisi({ adimlar, icerik, degistir, bitir }: {
  adimlar: readonly FormAdimi[]; icerik: FormIcerigi; degistir: (ic: FormIcerigi) => void; bitir: () => void;
}) {
  const bolumler = formBolumleri(adimlar);
  const eksikler = akisEksikleri(bolumler, icerik);
  const [etkin, etkinYaz] = useState(0);
  // Eldivenle tek tuş takımı: dokunulan sayı alanının altında açılır; ilk sayı alanı baştan seçilidir.
  const ilkSayi = adimlar.find((a): a is Extract<FormAdimi, { tur: 'alan' }> => a.tur === 'alan' && a.alan.tur === 'sayi');
  const [sayi, sayiYaz] = useState<string | null>(ilkSayi?.anahtar ?? null);
  const kutular = useRef<(HTMLElement | null)[]>([]);
  // Dokunulan sayı alanının tuş takımı dar ve büyük yazılı ekranda alttan taşabilir; açılınca görünür yere kayar (ilk açılışta kaymaz).
  const ogeler = useRef(new Map<string, HTMLElement | null>());
  const ilkAcilis = useRef(true);
  useEffect(() => {
    if (ilkAcilis.current) { ilkAcilis.current = false; return; }
    if (sayi) ogeler.current.get(sayi)?.querySelector('.tc-kt-tuslar')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [sayi]);
  const git = (n: number) => {
    etkinYaz(n);
    kutular.current[n]?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  };
  const ilkEksik: AkisEksigi | undefined = eksikler[0];
  return (
    <div className="tc-kt-akis">
      <nav className="tc-kt-akis-yan" aria-label="Form bölümleri">
        <ol>
          {bolumler.map((b, i) => {
            const eksik = eksikler.filter((e) => e.bolumSira === i).length;
            const hayir = b.adimlar.some((a) => a.tur === 'madde' && icerik.liste[a.anahtar] === 'Hayır');
            const durum = eksik ? undefined : hayir ? 'nok' : 'ok';
            return (
              <li key={b.bolum}>
                <button type="button" aria-current={i === etkin ? 'step' : undefined} data-durum={durum} onClick={() => git(i)}>
                  <span className="tc-kt-akis-no">{durum === 'ok' ? <Simge ad="check" boyut="k" /> : i + 1}</span>
                  <span className="tc-kt-akis-ad">{b.baslik}</span>
                  {eksik ? <small className="tc-kt-akis-eksik">{eksik} eksik</small> : null}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <div className="tc-kt-akis-govde">
        {bolumler.map((b, i) => (
          <section key={b.bolum} className="tc-kt-akis-bolum" aria-label={b.baslik} data-etkin={i === etkin || undefined}
            ref={(el) => { kutular.current[i] = el; }} onPointerDownCapture={() => etkinYaz(i)} onFocusCapture={() => etkinYaz(i)}>
            <h3 className="tc-kt-akis-baslik"><span className="tc-kt-akis-no">{i + 1}</span>{b.baslik}</h3>
            {b.adimlar.map((a) => (
              <div key={a.tur === 'tablo' ? `t${String(a.bolum)}` : a.anahtar} className="tc-kt-akis-oge" data-tur={a.tur}
                ref={a.tur === 'tablo' ? undefined : (el) => { ogeler.current.set(a.anahtar, el); }}>
                {a.tur === 'madde' ? <Madde a={a} icerik={icerik} degistir={degistir} />
                  : a.tur === 'alan' ? <Alan a={a} icerik={icerik} degistir={degistir} sayiSec={{ secili: sayi === a.anahtar, sec: () => sayiYaz(a.anahtar) }} />
                    : <TabloAdimi a={a} icerik={icerik} degistir={degistir} />}
              </div>
            ))}
          </section>
        ))}
        <div className="tc-kt-onay tc-kt-akis-alt">
          {ilkEksik ? (
            <>
              <small className="tc-kt-akis-eksik" role="status">{eksikler.length} eksik · {ilkEksik.adim.baslik}: {ilkEksik.adim.tur === 'madde' ? `${ilkEksik.adim.metin} · ` : ''}{ilkEksik.metin}</small>
              <Dugme simge="alert" onClick={() => git(ilkEksik.bolumSira)}>Eksiğe git</Dugme>
            </>
          ) : null}
          <span className="tc-kt-bosluk" />
          <Dugme tur="birincil" boyut="ana" simge="check" disabled={!!ilkEksik} onClick={bitir}>Özete geç</Dugme>
        </div>
      </div>
    </div>
  );
}
