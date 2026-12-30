import type { KmGkkKontrolu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { Rozet, Simge } from '../../../../ortak/arayuz/index.ts';
import { YOK } from '../bicim.ts';

export type MaddeSonucu = KmGkkKontrolu['islemler'][number]['sonuc'];

// sonuc null: 4645'ten önceki kayıt sonucu saklamadı; uydurulmaz, çizgi görünür.
export function SonucRozeti({ s }: { s: MaddeSonucu | null }) {
  if (s === null) return <span>{YOK}</span>;
  return s === 'bakilmadi' ? <span className="tc-km-gkk-soluk">Bakılmadı</span> : <Rozet ton={s === 'uygun' ? 'tamam' : 'hata'}>{s === 'uygun' ? 'Uygun' : 'Uygun değil'}</Rozet>;
}

// 5677: yanıtsız madde "bakılmadı"dır; seçili düğmeye yeniden basınca yanıt kalkar. `sik`: tablo hücresinde "Bakılmadı" yazısı yer kaplamaz.
export function Ikili({ etiket, deger, sec, kilitli = false, sik = false }: { etiket: string; deger: MaddeSonucu; sec: (d: MaddeSonucu) => void; kilitli?: boolean; sik?: boolean }) {
  if (kilitli) return <SonucRozeti s={deger} />;
  const dugme = (d: 'uygun' | 'uygun_degil', ad: string, simge: 'check' | 'x') => (
    <button
      type="button" className={`tc-km-gf-${d}`} title="Yeniden basınca yanıt kalkar" aria-pressed={deger === d} aria-label={d === 'uygun' ? 'Uygun' : 'Uygun değil'}
      onClick={() => { sec(deger === d ? 'bakilmadi' : d); }}
    ><Simge ad={simge} boyut="k" />{ad}</button>
  );
  return (
    <span className="tc-km-gf-ikili" role="group" aria-label={etiket}>
      {deger === 'bakilmadi' && <span className={sik ? 'tc-gizli-etiket' : 'tc-km-gkk-soluk'}>Bakılmadı</span>}
      {dugme('uygun', 'Uygun', 'check')}{dugme('uygun_degil', 'Değil', 'x')}
    </span>
  );
}
