import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Rozet } from '../../../ortak/arayuz/index.ts';

// 3709: fason gidişi iki ekranda aynı dille görünür. "Bugün" tesis günüdür (Europe/Istanbul), tarayıcı saati değil.
export const gidisGeciktiMi = (gidis: string | null, gerceklesti: boolean): boolean => !gerceklesti && gidis !== null && gidis < tesisGunu(Date.now());

export const GIDIS_GECIKTI = 'Gidiş gecikti';

export function GidisGecikti() {
  return <Rozet ton="hata">{GIDIS_GECIKTI}</Rozet>;
}

const gunYaz = (t: string) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;

// Satır sayısı sabittir: adım planda değilse bu yazılır, satır kaybolmaz.
export function GidisSatiri({ gidis }: { gidis: string | null | undefined }) {
  if (gidis == null) return <span>Gidiş: planda yok</span>;
  return (
    <span className="sa-gidis">
      <span>Gidiş: {gunYaz(gidis)} (plan)</span>
      {gidisGeciktiMi(gidis, false) && <GidisGecikti />}
    </span>
  );
}
