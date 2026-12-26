import { useId } from 'react';
import { Orb, Simge } from '../../../../ortak/arayuz/index.ts';
import { tonDurumu, type DurumDugmesi, type TekTusDuzeni, type TekTusOgesi } from './kurallar.ts';
import type { SayimTusu } from './Parcalar.tsx';
import { BaslayacakMakine } from './BaslayacakMakine.tsx';

// 4294 (M14): telefonda tam ekran işin alt bölgesi. Üstte "şimdi ne yapılır" geniş tuşu (4649 a: yuvarlak Duraklat yok), altında
// ikincil küçük düğmeler; düzeni tekTusDuzeni verir. Bitir basılı tutulur (4160); erken bırakınca "basılı tut" söylenir.
// Üretim SmartES'ten yapılıyorsa (pasif) düğme yoktur, nedeni yazar.
export function TekTus({ duzen, pasif, iyi, hurda, bilgi, not = null, makine, makineKilitli, eylem, erken, cagir = null }: {
  duzen: TekTusDuzeni; pasif: boolean; iyi: SayimTusu | null; hurda: SayimTusu | null; bilgi?: string | undefined; not?: string | null; 
  // Başlamamış işte geniş tuşun içinde yazan makine; null: sorulacak, verilmezse yazmaz.
  makine?: string | null;
  makineKilitli?: boolean;
  eylem: (d: DurumDugmesi) => void; erken: (etiket: string) => void; cagir?: (() => void) | null;
}) {
  const makineKimligi = useId();
  const bilgiYazisi = bilgi === undefined ? null : <span className="tc-ay1-cubuk-bilgi" role="status"><Simge ad="laptop" />{bilgi}</span>;
  if (pasif) return bilgiYazisi && <div className="tc-ay1-tektus" role="group" aria-label="İş eylemleri"><div className="tc-ay1-tektus-ust">{bilgiYazisi}</div></div>;
  const durum = (d: DurumDugmesi, makineli = false) => (d.tut ? (
    <Orb key={d.key} simge={d.simge} etiket={d.etiket} ton={tonDurumu(d.ton)} disabled={!!d.kapali} basiliTutMs={1200} tetikle={() => eylem(d)} erkenBirakinca={() => erken(d.etiket)} />
  ) : (
    <button key={d.key} type="button" className="tc-ay1-tektus-dugme" data-durum={tonDurumu(d.ton)} disabled={!!d.kapali} onClick={() => eylem(d)}
      {...(makineli ? { 'data-iki-satir': '', 'aria-label': d.etiket, 'aria-describedby': makineKimligi } : {})}>
      {makineli && makine !== undefined
        ? <><span className="tc-ay1-tektus-ad"><Simge ad={d.simge} />{d.etiket}</span><BaslayacakMakine makine={makine} kilitli={makineKilitli} kimlik={makineKimligi} /></>
        : <><Simge ad={d.simge} />{d.etiket}</>}
    </button>
  ));
  const sayim = (t: SayimTusu, ipucu?: string) => (
    <button key={t.etiket} type="button" className="tc-ay1-tektus-dugme" data-tur={t.ton} disabled={t.kapali} onClick={t.bas} aria-label={t.aria} title={ipucu}>
      <Simge ad={t.simge} />{t.etiket}
    </button>
  );
  // 1034: emir bağlı işte "Hatalı" parçayı kaliteye ayırır (emre yazılır); Hurda +1 emir bağsız işin sayımıdır (Arayüz 2b b2).
  const hurdaIpucu = hurda?.etiket === 'Hatalı' ? 'Hatalı parça kaydı (emre yazılır)' : undefined;
  const sorun = cagir && <button key="cagri" type="button" className="tc-ay1-tektus-dugme" data-tur="cagri" onClick={cagir} title="Çağrı: bakım, kalite, amir"><Simge ad="help" />Sorun bildir</button>;
  const oge = (x: TekTusOgesi) => (x.tur === 'cagri' ? sorun : x.tur === 'durum' ? durum(x.d) : x.tur === 'iyi' ? iyi && sayim(iyi) : x.tur === 'hurda' ? hurda && sayim(hurda, hurdaIpucu) : bilgiYazisi);
  const alt = duzen.alt.map(oge).filter(Boolean);
  if (!duzen.genis && !duzen.yuvarlak && !alt.length) return null;
  return (
    <div className="tc-ay1-tektus" role="group" aria-label="İş eylemleri">
      {not ? <p className="tc-ay1-bekletme-notu" role="status"><Simge ad="pause" boyut="k" /><span>{not}</span></p> : null}
      {duzen.genis || duzen.yuvarlak ? (
        <div className="tc-ay1-tektus-ust">
          {duzen.genis ? <span className="tc-ay1-tektus-genis">{duzen.genis.tur === 'durum' ? durum(duzen.genis.d, makine !== undefined && !duzen.genis.d.kapali) : oge(duzen.genis)}</span> : null}
          {duzen.yuvarlak ? <span className="tc-ay1-tektus-yuvarlak">{durum(duzen.yuvarlak)}</span> : null}
        </div>
      ) : null}
      {alt.length ? <div className="tc-ay1-tektus-alt">{alt}</div> : null}
    </div>
  );
}
