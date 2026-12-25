import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { IsCercevesi } from './IsCercevesi.tsx';
import { YeterlilikTablosu } from './YeterlilikTablosu.tsx';

export function YeterlilikPenceresi({ acik, kapat, gomulu = false, resim }: { acik: boolean; kapat: () => void; gomulu?: boolean; resim: KmResim }) {
  return (
    <IsCercevesi gomulu={gomulu} acik={acik} kapat={kapat} baslik="Proses yeterliliği">
      <div className="km-st-cmm km-st-yt"><YeterlilikTablosu resim={resim} /></div>
    </IsCercevesi>
  );
}
