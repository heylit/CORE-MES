import type { ReactNode } from 'react';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import { sayi } from '../cekirdek/bicim.ts';
import type { DurumOzeti } from './DurumGostergesi.tsx';
import { GecenSure } from './DurumSuresi.tsx';
import { BOS_ISTASYON, hedefiSifirMi } from './kurallar.ts';
import { Isaret } from './Parcalar.tsx';
import type { Is } from './tipler.ts';
import './is-kimligi.css';

// Ekrandaki işin tek kartı: önce ne üretildiği (parça adı), sonra hangi emir ve operasyon, sonra adet; kod, Rev ve proje ikincil
// satırdadır. Telefonda işler ve rota alttaki düğmelerde, hedef sayacın yanında olduğundan kartta tekrarlanmaz; sayaç aynı kartın
// içindedir (children).
export function IsKimligi({ is, oz, since, ac, rota, adim = null, sira = null, sag = null, telefon = false, children }: {
  is: Is; oz: DurumOzeti; since: number | null; ac: () => void;
  rota: { metin: string | null; ac: () => void }; adim?: { sira: number; toplam: number } | null; sira?: { n: number; ac: () => void } | null; sag?: ReactNode; telefon?: boolean; children?: ReactNode;
  // Telefonda yüzen bildirimin yeri (4749): emir ve operasyon satırının üstü. Orada düğme yoktur; parça adı ve sayaç açık kalır.
}) {
  const pkg = is.pkg;
  const rev = pkg?.rev ? (/^rev\b/i.test(pkg.rev.trim()) ? pkg.rev.trim() : `Rev ${pkg.rev}`) : null;
  if (is.empty) {
    return (
      <section className="tc-ik" data-bos="" aria-label="Aktif iş emri">
        <div className="tc-ik-bas"><h2 className="tc-ik-ad">{BOS_ISTASYON.t}</h2><p className="tc-ik-ikincil">{is.op}</p><p className="tc-ik-ikincil">{BOS_ISTASYON.d}</p>{sag}</div>
        {children}
      </section>
    );
  }
  return (
    <section className="tc-ik" data-durum={oz.durum} data-telefon={telefon ? '' : undefined} aria-label="Aktif iş emri">
      <div className="tc-ik-bas">
        <div className="tc-ik-durum">
          <span className="tc-ik-hap" role="status"><Simge ad={oz.simge} boyut="k" /><b>{oz.kelime}</b>{since === null ? null : <GecenSure since={since} />}</span>
          {is.urgent ? <strong className="tc-ik-acil">Acil</strong> : null}
          {oz.neden ? <small title={oz.neden}>{oz.neden}</small> : null}
          {sag}
        </div>
        <button type="button" className="tc-ik-parca" onClick={ac} aria-label={`Aktif iş: ${is.part || is.no} · bilgileri aç`}>
          <span className="tc-ik-parca-yazi">
            <b className="tc-ik-ad">{is.part || is.no}</b>
            <span className="tc-ik-ikincil">
              <span className="tc-ay1-mono">{pkg?.partNo || '—'}</span>{rev ? <span>{rev}</span> : null}{pkg?.proje ? <span>Proje {pkg.proje}</span> : null}
            </span>
          </span>
          <Simge ad="chev-right" boyut="k" />
        </button>
        <div className="tc-ik-alanlar">
          <div className="tc-ik-alan">
            <small>Üretim emri</small><h2 className="tc-ay1-mono">{is.no}</h2>
            {sira && !telefon ? <Isaret ad="Sıradaki işler" simge="list" ac={sira.ac} {...(sira.n ? { sayi: sira.n } : {})} /> : null}
          </div>
          {telefon ? (
            <button type="button" className="tc-ik-alan tc-ik-alan-dugme" onClick={rota.ac} aria-label={`Operasyon ${is.op || '—'} · rotayı aç`}>
              <small>Operasyon{adim ? ` · adım ${String(adim.sira)}/${String(adim.toplam)}` : ''}</small><b>{is.op || '—'}<Simge ad="chev-right" boyut="k" /></b>
            </button>
          ) : <div className="tc-ik-alan">
            <small>Operasyon</small><b>{is.op || '—'}</b><Isaret ad={rota.metin ? `Rota ${rota.metin}` : 'Rota'} simge="route" ac={rota.ac} />
          </div>}
          {telefon ? null : <div className="tc-ik-alan"><small>Hedef</small><b>{is.target > 0 || hedefiSifirMi(is) ? `${sayi(is.target)} adet` : '—'}</b></div>}
        </div>
      </div>
      {children}
    </section>
  );
}
