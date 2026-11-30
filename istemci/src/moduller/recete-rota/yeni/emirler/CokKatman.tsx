import { useEffect, useRef, useState } from 'react';
import type { PatlatmaOnizlemeCevabi } from '#paylasilan/sozlesme/rota.ts';
import { Dugme, IsaretKutusu, Simge } from '../../../../ortak/arayuz/index.ts';
import { sayi, YOK } from '../bicim.ts';
import type { SekmeAnahtari } from '../sekmeler.ts';
import type { RrDurumu } from '../veri.ts';
import { DalRozeti } from '../rotalar/PatlamisRota.tsx';
import { agacSirasi } from '../rotalar/kurallar.ts';
import { cokKatmanOzeti, dugumGereken, stoktanCikar, yariMamulEksikleri, type YariMamulEksigi } from './kurallar.ts';

// Emir açılışında "çok katmanlı" seçimi (1476-F, prototip onayı 1521 B): alt parçalar ayrı emir açılmadan bu emrin dalı olur; her alt
// parça için "bu emirde üret" ya da "stoktan" seçilir (1483 a). Varsayılan kapalıdır ve bütün alt parçalar üretilir; 3977 b: birinci kat
// yarı mamulün stoğu emre yetmiyorsa kullanıcı kutuya dokunana kadar kendiliğinden açık gelir. "Stoktan" kendiliğinden seçilmez.
// Kural, numara ve ret sahibinin (rota) ucundadır.

const ustYol = (dugum: string): string => dugum.split('.').slice(0, -1).join('.');

// elle: kullanıcı kutuyu ya da düğmeyi kullandı; ondan sonra stok durumu seçimi değiştirmez.
export interface CokKatmanSecimi { acik: boolean; stoktan: ReadonlySet<string>; elle?: boolean }
export const bosCokKatman = (): CokKatmanSecimi => ({ acik: false, stoktan: new Set() });

// 3843 a: uyarı en çok bu kadar parçayı satır satır sayar; fazlası "ve N yarı mamul daha" olur, kutu uzayıp düğmeyi ekrandan itmez.
const UYARI_SATIRI = 3;
const eksikMetni = (e: YariMamulEksigi): string => `${e.kod ?? ''} ${e.ad}`.trim();

export function CokKatmanPaneli({ onizleme, durum, miktar, uyariMiktari, deger, degistir, git }: {
  onizleme: PatlatmaOnizlemeCevabi; durum: RrDurumu; miktar: number | null; deger: CokKatmanSecimi;
  // 3843: uyarının adedi; miktar yazılırken her tuşta değişip okunmasın diye form alan odaktan çıkınca verir.
  uyariMiktari: number | null;
  degistir: (s: CokKatmanSecimi) => void; git: (anahtar: SekmeAnahtari, kimlik?: string) => void;
}) {
  const [sira, setSira] = useState<'emir' | 'agac'>('emir');
  const kutuYeri = useRef<HTMLDivElement>(null);
  const [odakla, setOdakla] = useState(false);
  // Düğme basılınca kaybolur; klavye odağı yitmesin diye panelin kutusuna geçer.
  useEffect(() => {
    if (!odakla) return;
    kutuYeri.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus();
    setOdakla(false);
  }, [odakla]);
  const engel = onizleme.ileti ?? onizleme.engel;
  const altlar = (sira === 'agac' ? agacSirasi(onizleme.dugumler) : onizleme.dugumler).filter((d) => d.dugum !== '0');
  const ozet = cokKatmanOzeti(onizleme.dugumler, deger.stoktan);
  const stok = (malzemeId: number): number | null => durum.items?.find((i) => i.kayitNo === malzemeId)?.stock ?? null;
  const sec = (dugum: string, stoktan: boolean) => {
    const y = new Set(deger.stoktan);
    if (stoktan) y.add(dugum); else y.delete(dugum);
    degistir({ ...deger, stoktan: y });
  };
  const kok = onizleme.dugumler.find((d) => d.dugum === '0');
  const acik = deger.acik && engel === null;
  const eksikler = yariMamulEksikleri(onizleme.dugumler, uyariMiktari, stok);
  const gorunen = eksikler.slice(0, UYARI_SATIRI);
  const kalan = eksikler.length - gorunen.length;
  const kendiliginden = engel === null && eksikler.length > 0;
  useEffect(() => {
    if (deger.elle !== true && deger.acik !== kendiliginden) degistir({ ...deger, acik: kendiliginden });
  }, [deger, kendiliginden, degistir]);

  return (
    <>
      {!acik && eksikler.length > 0 && (
        <div className="tc-rr3-uyari-kutu" data-ton="uyari" data-kolon="" role="status">
          <p className="tc-rr3-ym-baslik">
            <Simge ad="alert" boyut="k" />
            <span><b>{eksikler.length} yarı mamul için stok yetmiyor.</b> Tek katmanlı emirde bunlar üretilmez; adım girdiyi bekler.</span>
          </p>
          <ul className="tc-rr3-ym-liste">
            {gorunen.map((e) => <li key={e.malzemeId} title={`Gereken ${sayi(e.gereken)}, serbest stok ${sayi(e.stok)}`}><span className="tc-rr3-ym-ad">{eksikMetni(e)}</span><span className="tc-rr3-ym-eksik">· eksik <b>{sayi(e.eksik)}</b></span></li>)}
            {kalan > 0 && <li className="tc-rr3-ym-fazla">{`ve ${String(kalan)} yarı mamul daha`}</li>}
          </ul>
          {engel === null && (
            <Dugme simge="route" className="tc-rr3-ym-dugme" onClick={() => { degistir({ ...deger, acik: true, elle: true }); setOdakla(true); }}>Çok katmanlı yap</Dugme>
          )}
        </div>
      )}
      <div className="tc-rr3-ck" data-kapali={deger.acik ? undefined : ''} ref={kutuYeri}>
        <div className="tc-rr3-ck-baslik">
          <IsaretKutusu
            etiket="Çok katmanlı: alt parçalar bu emirde üretilir" checked={deger.acik && engel === null} disabled={engel !== null}
            onChange={(e) => { degistir({ ...deger, acik: e.target.checked, elle: true }); }}
          />
          {kok && <button type="button" className="tc-rr3-bag" onClick={() => { git('schema', String(kok.malzeme.id)); }}>Patlamış rotayı gör</button>}
        </div>
        {engel !== null && <p className="tc-rr3-uyari" role="alert"><Simge ad="alert" boyut="k" />{engel} Çok katmanlı emir açılamaz.</p>}
        {acik && (
          <>
            <p className="tc-rr3-uyari" data-bilgi=""><Simge ad="eye" boyut="k" />Alt parçalar ayrı emir açılmadan bu emrin dalı olur; ürünleri stoğa girmeden tüketen adıma akar. Stoktan seçilen parça alt ağacıyla emre girmez, tüketen adımda girdi olarak kalır.</p>
            {eksikler.length > 0 && (
              <p className="tc-rr3-uyari" data-bilgi="" role="status">
                <Simge ad="alert" boyut="k" />
                <span>{`Stokta yetmeyen: ${gorunen.map((e) => `${e.kod ?? e.ad} (eksik ${sayi(e.eksik)})`).join(', ')}${kalan > 0 ? ` ve ${String(kalan)} daha` : ''}.`}
                  {deger.elle !== true && ' Bu yüzden çok katmanlı açıldı; istemezseniz kutuyu kaldırın.'}</span>
              </p>
            )}
            <div className="tc-tablo-kap">
              <table className="tc-tablo">
                <thead>
                  <tr>
                    <th>Dal</th><th>Parça</th><th className="tc-tablo-sag">Kök başına</th><th className="tc-tablo-sag">Gereken</th>
                    <th className="tc-tablo-sag tc-rr3-ck-genis">Serbest stok</th><th>Karşılama</th>
                  </tr>
                </thead>
                <tbody>
                  {altlar.map((d) => {
                    const ustStoktan = stoktanCikar(ustYol(d.dugum), deger.stoktan);
                    const kendi = deger.stoktan.has(d.dugum);
                    const gereken = miktar === null ? null : dugumGereken(d.kokBasina, miktar);
                    const s = stok(d.malzeme.id);
                    return (
                      <tr key={d.dugum} data-disarida={stoktanCikar(d.dugum, deger.stoktan) ? '' : undefined}>
                        <td><span className="tc-rr3-ck-girinti" data-katman={sira === 'agac' ? d.katman - 1 : 0}><DalRozeti dal={d.dal} /></span></td>
                        <td>{d.malzeme.stokKodu ?? ''} {d.malzeme.ad}</td>
                        <td className="tc-tablo-sag">{sayi(Number(d.kokBasina))}</td>
                        <td className="tc-tablo-sag">{gereken === null ? YOK : sayi(gereken)}</td>
                        <td className="tc-tablo-sag tc-rr3-ck-genis">
                          <span data-ton={s === null || gereken === null ? undefined : s >= gereken ? 'yeter' : 'yetmez'}>{s === null ? YOK : sayi(s)}</span>
                        </td>
                        <td>
                          {ustStoktan ? <span className="tc-alan-alt">Üst parça stoktan; bu parça da emre girmez</span> : (
                            <span className="tc-rr3-seg" role="group" aria-label={`${d.dal ?? ''} karşılama`}>
                              <button type="button" aria-pressed={!kendi} onClick={() => { sec(d.dugum, false); }}><Simge ad="tool" boyut="k" /> Bu emirde üret</button>
                              <button type="button" aria-pressed={kendi} onClick={() => { sec(d.dugum, true); }}><Simge ad="box" boyut="k" /> Stoktan</button>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="tc-rr3-ck-ozet">
              <span>Emre girecek: <b>{ozet.parca} parça, {ozet.kokAdim + ozet.altAdim} adım</b> (kök {ozet.kokAdim}, alt {ozet.altAdim})</span>
              <span>Stoktan: <b>{ozet.stoktan.length === 0 ? 'yok' : ozet.stoktan.map((d) => `${d.dal ?? ''} ${d.malzeme.stokKodu ?? d.malzeme.ad}`).join(', ')}</b></span>
              <span className="tc-rr3-ck-bosluk" />
              <span className="tc-rr3-seg" role="group" aria-label="Sıra">
                <button type="button" aria-pressed={sira === 'emir'} onClick={() => { setSira('emir'); }}>Emir sırası</button>
                <button type="button" aria-pressed={sira === 'agac'} onClick={() => { setSira('agac'); }}>Ağaç</button>
              </span>
            </div>
          </>
        )}
      </div>
    </>
  );
}
