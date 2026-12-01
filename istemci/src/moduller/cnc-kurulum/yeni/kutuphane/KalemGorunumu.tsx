import { Suspense, lazy } from 'react';
import { CizimModuSecici, useCizimModu } from '../sahne/Sahne.tsx';
import { TakimCizimi } from './TezgahCepleri.tsx';
import type { Kalem } from './raf.ts';
import '../cnc-yeni.css';
import './kutuphane.css';

// 3D sahne (three) yalnız 3D seçilince yüklenir: kütüphaneyi başka ekranda gösteren modül 2B'de bu yükü taşımaz.
const Uc = lazy(() => import('./KalemGorunumu3b.tsx'));

// Kütüphane kaleminin 3D modeli ya da 2B çizimi; CNC Kurulum kütüphanesinin önizlemesiyle aynı çizim. Seçim modülün 2B/3D seçimidir.
export function KalemGorunumu({ kalem }: { kalem: Kalem }) {
  const uc = useCizimModu() === '3d';
  return (
    <div className="tc-cl-gorunum">
      <CizimModuSecici />
      {uc
        ? <Suspense fallback={<div className="tc-cl-onizleme" />}><Uc kalem={kalem} /></Suspense>
        : (
          <div className="tc-cl-onizleme" data-cizim="2b">
            <div className="tc-cl-onizleme-2b">
              <TakimCizimi it={kalem} sinif="tc-cl-cizim-buyuk" />
              <dl>
                {kalem.d != null && <><dt>Ø</dt><dd>{kalem.d}</dd></>}
                {kalem.lc != null && <><dt>Kesme boyu</dt><dd>{kalem.lc}</dd></>}
                {kalem.ln != null && <><dt>Boy</dt><dd>{kalem.ln}</dd></>}
                {kalem.z != null && <><dt>Ağız</dt><dd>{kalem.z}</dd></>}
              </dl>
            </div>
          </div>
        )}
    </div>
  );
}
