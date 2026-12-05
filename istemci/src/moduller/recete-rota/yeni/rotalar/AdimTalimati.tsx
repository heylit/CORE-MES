import { useState } from 'react';
import type { TalimatlarCevabi } from '#paylasilan/sozlesme/rota.ts';
import { Dugme, GitBaglantisi, Simge } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { ASAMA_ADLARI, kontrolOzeti } from '../sartnameler/kurallar.ts';
import { useTalimatlar } from '../sartnameler/veri.ts';
import { Studyo } from '../sahne/Studyo.tsx';
import { useRrYetkisi } from '../yetki.ts';
import { Bolme } from './ortak.tsx';
import { TalimatPenceresi } from './TalimatDuzenleyici.tsx';

// Rota adımının adım adım talimatı (989 a, 1193 a): panelde yayındaki sürümün özeti ve taslağın durumu; düzenleyici tam pencerede
// (prototip Duzenleyici). Talimat önce taslakta yazılır, yayınlanınca yeni sürüm olur ve bundan sonra açılan emre geçer (1194 b).
// 3846 b: yazabilen, yayında talimat yokken de stüdyoyu açar; okuyan izleyecek sahne olmadığı için düğmeyi görmez.
// 4210 A: stüdyo 3D Atölyesi > Talimat'tadır; burada yalnız oraya bağlantı (düzenlenen revizyon adrese yazılır). 3D Atölyesi'ni
// göremeyen (sayfa.geometri yok) stüdyoyu bugünkü gibi burada açar: sahne izlemesi kaybolmasın.

type Talimat = TalimatlarCevabi['surumler'][number];

const tarih = (z: string): string => new Date(z).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

export function AdimTalimati({ urunId, opNo, revizyonId }: { urunId: number; opNo: number | null; revizyonId: number | null }) {
  const talimat = useTalimatlar(urunId, opNo, revizyonId);
  const yazabilir = useRrYetkisi().talimatYaz;
  const atolye = useYetki().var('sayfa.geometri');
  const [acik, setAcik] = useState(false);
  const [studyo, setStudyo] = useState(false);
  if (opNo === null) {
    return <Bolme baslik="Talimat"><p className="tc-rr1-ipucu">Adım kaydedilip OP numarası alınca talimat yazılır.</p></Bolme>;
  }
  const son = talimat.data?.surumler[0] ?? null;
  const taslak = talimat.data?.taslak ?? null;
  return (
    <Bolme baslik={son ? `Talimat · yayında sürüm ${String(son.surum)}` : 'Talimat'}>
      {talimat.isPending && <p className="tc-rr1-ipucu">Talimat okunuyor…</p>}
      {talimat.isError && <p className="tc-rr1-hata" role="alert">{hataIletisi(talimat.error, 'Talimat okunamadı.')}</p>}
      {talimat.isSuccess && !son && <p className="tc-rr1-ipucu">Yayında talimat yok. Operatör terminalde yalnız iş emrini görür.</p>}
      {son && <AdimOzeti adimlar={son.adimlar} />}
      {son && <p className="tc-rr1-ipucu">{`${son.yazan.ad ?? 'Bilinmeyen kişi'} yayınladı · ${tarih(son.yazma)}`}</p>}
      {taslak && (
        <p className="tc-rr1-eksik">
          <Simge ad="edit" boyut="k" />
          {`Yayınlanmamış taslak: ${String(taslak.adimlar.length)} adım · ${taslak.yazan.ad ?? 'Bilinmeyen kişi'} · ${tarih(taslak.yazma)}`}
        </p>
      )}
      {talimat.isSuccess && (yazabilir || son) && (
        <div className="tc-rr1-btnrow">
          {yazabilir && <Dugme tur="ikincil" simge="edit" onClick={() => { setAcik(true); }}>{taslak ? 'Taslağı düzenle' : son ? 'Talimatı düzenle' : 'Talimat yaz'}</Dugme>}
          {(son || yazabilir) && !atolye && <Dugme tur="ikincil" simge="cube" onClick={() => { setStudyo(true); }}>{yazabilir ? '3B adım stüdyosu' : '3B sahneyi izle'}</Dugme>}
        </div>
      )}
      {talimat.isSuccess && (yazabilir || son) && atolye && (
        <GitBaglantisi to={`/geometri/talimat?${new URLSearchParams({ urun: String(urunId), op: String(opNo), ...(revizyonId === null ? {} : { revizyon: String(revizyonId) }) }).toString()}`}>
          3D Atölyesi'nde aç
        </GitBaglantisi>
      )}
      {studyo && (son || yazabilir) && <Studyo urunId={urunId} opNo={opNo} revizyonId={revizyonId} talimat={son} yazabilir={yazabilir} kapat={() => { setStudyo(false); }} />}
      {acik && talimat.data && (
        <TalimatPenceresi urunId={urunId} opNo={opNo} revizyonId={revizyonId} son={son} taslak={taslak} kapat={() => { setAcik(false); }} />
      )}
    </Bolme>
  );
}

function AdimOzeti({ adimlar }: { adimlar: Talimat['adimlar'] }) {
  return (
    <ol className="tc-rr1-talimat">
      {adimlar.map((a) => {
        const kontrol = kontrolOzeti(a.kontrol);
        return (
          <li key={a.sira}>
            <b>{a.baslik}</b>
            {a.asama !== 'uretim' && <small className="tc-rr1-ipucu"><Simge ad="layers" boyut="k" />{ASAMA_ADLARI[a.asama]}</small>}
            {(kontrol || a.medya.length > 0) && (
              <small className="tc-rr1-ipucu">
                {a.medya.length > 0 && <><Simge ad="camera" boyut="k" />{a.medya.length} </>}
                {kontrol && (a.zorunlu ? `${kontrol} · zorunlu` : kontrol)}
              </small>
            )}
          </li>
        );
      })}
    </ol>
  );
}
