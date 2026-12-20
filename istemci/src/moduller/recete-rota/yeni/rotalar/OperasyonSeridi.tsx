import { useRef, useState } from 'react';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import { kucuk, type Operasyon } from './kurallar.ts';
import { renkSinifi, type RotaEkrani } from './ortak.tsx';
import { SURUKLE_TURU, surukleOp } from './AkisSemasi.tsx';

// 4631: yatay hattın üstünde tek şeritlik operasyon paleti. Çip hattaki "+"ya ya da bir adımın üstüne sürüklenince oraya, dokununca
// seçili adımın ardına (seçim yoksa ana hattın sonuna) eklenir. Dokunmatik ekranda sürükleme yoktur; dokunma yeter.
export function OperasyonSeridi({ r, hedef, ekle }: { r: RotaEkrani; hedef: string; ekle: (op: Operasyon) => void }) {
  const [q, setQ] = useState('');
  const kutu = useRef<HTMLSpanElement>(null);
  const kay = (yon: -1 | 1) => { const k = kutu.current; if (k) k.scrollBy({ left: yon * k.clientWidth * 0.8, behavior: 'smooth' }); };
  const { h } = r.duzen;
  const ops = [...h.op.values()].filter((o) => o.aktif)
    .sort((a, b) => a.group.localeCompare(b.group, 'tr') || (a.abbr ?? a.code).localeCompare(b.abbr ?? b.code, 'tr'));
  const s = kucuk(q.trim());
  const gor = ops.filter((o) => (!s || kucuk(`${o.abbr ?? ''} ${o.code} ${o.name}`).includes(s)));
  return (
    <div className="tc-rr1-opserit" role="group" aria-label="Operasyonlar">
      <span className="tc-rr1-opserit-bas"><Simge ad="layers" boyut="k" /><b className="tc-rr1-genis-ad">Operasyonlar</b></span>
      <input className="tc-rr1-metin tc-rr1-opserit-ara" type="search" value={q} placeholder="Operasyon ara" aria-label="Operasyon ara" autoComplete="off"
        onChange={(e) => { setQ(e.target.value); }} />
      <button type="button" className="tc-rr1-ib tc-rr1-opserit-ok" aria-label="Operasyonları sola kaydır" onClick={() => { kay(-1); }}><Simge ad="chev-left" boyut="k" /></button>
      <span className="tc-rr1-opserit-cipler" role="list" ref={kutu}
        onWheel={(e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY; }}>
        {gor.map((o, i) => {
          const ist = o.stationId ? h.istasyon.get(o.stationId) : undefined;
          const yeniGrup = !s && i > 0 && gor[i - 1]?.group !== o.group;
          return (
            <span key={o.id} role="listitem" className={yeniGrup ? 'tc-rr1-opserit-ayrac' : undefined}>
              <button type="button" className={`tc-rr1-opserit-cip ${ist ? renkSinifi(ist.id) : 'tc-rr1-renk-yok'}`} draggable
                title={`${o.name} (${o.code}${ist ? `, ${ist.code}` : ''}): sürükle ya da dokun, ${hedef}`}
                onDragStart={(e) => { e.dataTransfer.setData(SURUKLE_TURU, surukleOp(o.id)); e.dataTransfer.effectAllowed = 'copy'; r.surukleBasla(); }}
                onDragEnd={r.surukleBitti}
                onClick={() => { ekle(o); }}>
                <span className="tc-rr1-abbr">{o.abbr ?? o.code}</span><span className="tc-rr1-opserit-ad">{o.name}</span>
              </button>
            </span>
          );
        })}
        {gor.length === 0 && <span className="tc-rr1-ipucu">{ops.length === 0 ? 'Katalogda operasyon yok.' : 'Uyan operasyon yok.'}</span>}
      </span>
      <button type="button" className="tc-rr1-ib tc-rr1-opserit-ok" aria-label="Operasyonları sağa kaydır" onClick={() => { kay(1); }}><Simge ad="chev-right" boyut="k" /></button>
      {/* Eklenecek yer: ekran okuyucuya ve ipucuna; geniş ekranda şeridin sonunda kısa yazı. */}
      <small className="tc-rr1-opserit-hedef" aria-live="polite">{hedef}</small>
    </div>
  );
}
