import { Simge } from '../arayuz/Simge.tsx';
import { OLCEKLER, surguDegeri, surgudenEn, uzakMi, type GanttOlcegi } from './olcek.ts';
import './gantt.css';

// Gantt ölçek şeridi: Bugün, ölçek düğmeleri (Gün / 3 gün / Hafta / Ay / Yıl), yakınlaştırma sürgüsü ve Sığdır.
// Yalnız verilen işlemlerin denetimi çizilir: Bugün, sürgü ve Sığdır isteğe bağlıdır; olcekler hangi ölçeklerin seçilebildiğini sınırlar.
export interface OlcekSeridiOzellikleri {
  olcek: GanttOlcegi;
  sec: (o: GanttOlcegi) => void;
  olcekler?: readonly GanttOlcegi[];
  // Sürgü yalnız saat eni ve yakınlaştırma verilince; uzak ölçekte kapalıdır.
  saatEni?: number;
  yakinlas?: (px: number) => void;
  sigdir?: () => void;
  bugun?: () => void;
  // Ekran kendi görünümünü korumak için sınıf verebilir; verilmezse ortak görünüm.
  sinif?: string;
  surguSinifi?: string;
}

export function OlcekSeridi(o: OlcekSeridiOzellikleri) {
  const izinli = o.olcekler === undefined ? null : new Set(o.olcekler);
  return (
    <span className={o.sinif ?? 'tc-gantt-olcek'} role="group" aria-label="Ölçek">
      {o.bugun && <button type="button" data-bugun="" title="Bugüne git" onClick={o.bugun}><Simge ad="calendar" boyut="k" /><span>Bugün</span></button>}
      {OLCEKLER.filter(([k]) => izinli === null || izinli.has(k)).map(([k, ad]) => <button type="button" key={k} aria-pressed={o.olcek === k} onClick={() => { o.sec(k); }}>{ad}</button>)}
      {o.saatEni !== undefined && o.yakinlas && (
        <input
          type="range" className={o.surguSinifi ?? 'tc-gantt-yakin'} min={0} max={100} step={1} aria-label="Yakınlaştırma" title="Yakınlaştırma (Ctrl + tekerlek)"
          value={surguDegeri(o.saatEni)} disabled={uzakMi(o.olcek)} onChange={(ev) => { o.yakinlas?.(surgudenEn(Number(ev.target.value))); }}
        />
      )}
      {o.sigdir && <button type="button" aria-label="Seçileni sığdır" title="Seçileni sığdır (F)" onClick={o.sigdir}><Simge ad="fit" boyut="k" /></button>}
    </span>
  );
}
