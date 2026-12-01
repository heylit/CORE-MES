import { useEffect, useRef, useState } from 'react';
import { Sahne, sahneAlaniKur, type Cizim } from '../sahne/Sahne.tsx';
import { Onizleme } from './onizleme.ts';
import type { Kalem } from './raf.ts';

// CNC ekranı dışında sahne alanını bu kutu kurar (CNC'de CncYeni kurar); iki ekran aynı anda açık olmaz.
export default function KalemGorunumu3b({ kalem }: { kalem: Kalem }) {
  const kutu = useRef<HTMLDivElement>(null);
  const [on] = useState(() => new Onizleme());
  useEffect(() => () => { on.birak(); }, [on]);
  useEffect(() => { sahneAlaniKur(kutu.current, true); return () => { sahneAlaniKur(null, false); }; }, []);
  on.goster(kalem);
  const ciz = (c: Cizim): void => { on.kare(c.renderer, c.rect, c.dt); };
  return (
    <div
      ref={kutu} className="tc-cl-onizleme" data-cizim="3d"
      onPointerDown={(e) => { on.surukle = e.clientX; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* yakalanamazsa yine döner */ } }}
      onPointerMove={(e) => { if (on.surukle == null) return; on.yaw += (e.clientX - on.surukle) * 0.012; on.surukle = e.clientX; on.autoT = 2.5; }}
      onPointerUp={() => { on.surukle = null; }} onPointerCancel={() => { on.surukle = null; }}
    >
      <Sahne ciz={ciz} sinif="tc-cl-tuval" />
      <div className="tc-cl-dondur">sürükle: döndür</div>
    </div>
  );
}
