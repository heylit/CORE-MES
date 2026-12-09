import { useEffect, useRef, useState } from 'react';
import type { PatlatmaOnizlemeCevabi } from '#paylasilan/sozlesme/rota.ts';
import { Dugme, IsaretKutusu, Rozet, Simge, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { sayi, YOK } from '../bicim.ts';
import type { SekmeAnahtari } from '../sekmeler.ts';
import { useSahipsizStatulu, useStokStatuleri, type RrDurumu } from '../veri.ts';
import { DalRozeti } from '../rotalar/PatlamisRota.tsx';
import { agacSirasi } from '../rotalar/kurallar.ts';
import {
  ayriEmirMetni, ayriEmirOzeti, ayriSecimiSuz, cokKatmanGonderimi, dugumGereken, kesilenSatirlar, patlatmaDerinligi, stoktanCikar,
  yariMamulEksikleri, type KesilenSatir, type YariMamulEksigi,
} from './kurallar.ts';

// Emir açılışında "çok katmanlı" seçimi (1476-F, prototip onayı 1521 B): alt parçalar ayrı emir açılmadan bu emrin dalı olur; her alt
// parça için "bu emirde üret" ya da "stoktan" seçilir (1483 a). Varsayılan kapalıdır ve bütün alt parçalar üretilir; 3977 b: birinci kat
// yarı mamulün stoğu emre yetmiyorsa kullanıcı kutuya dokunana kadar kendiliğinden açık gelir. "Stoktan" kendiliğinden seçilmez.
// Kural, numara ve ret sahibinin (rota) ucundadır.
// 4309 D2: "Patlat: Seviye N" seçilince seviyenin altındaki rotalı parçalar ana emre girmez, tüketen adımda girdi kalır; her biri stok durumuyla
// (serbest ve statülü ara hal) listelenir ve "Ayrı emir aç" sorulur. Kutu kendiliğinden seçilmez (3977 b); stokta olsa da açılabilir.

const ustYol = (dugum: string): string => dugum.split('.').slice(0, -1).join('.');

// elle: kullanıcı kutuyu ya da düğmeyi kullandı; ondan sonra stok durumu seçimi değiştirmez.
// seviye: patlatma seviyesi (null Tüm katlar); ayri: ayrı emir açılacak kesilen düğümler.
export interface CokKatmanSecimi { acik: boolean; stoktan: ReadonlySet<string>; elle?: boolean; seviye?: number | null; ayri?: ReadonlySet<string> }
export const bosCokKatman = (): CokKatmanSecimi => ({ acik: false, stoktan: new Set() });

// 3843 a: uyarı en çok bu kadar parçayı satır satır sayar; fazlası "ve N yarı mamul daha" olur, kutu uzayıp düğmeyi ekrandan itmez.
const UYARI_SATIRI = 3;
const eksikMetni = (e: YariMamulEksigi): string => `${e.kod ?? ''} ${e.ad}`.trim();

export function CokKatmanPaneli({ onizleme, durum, miktar, uyariMiktari, deger, degistir, git, stokOku }: {
  onizleme: PatlatmaOnizlemeCevabi; durum: RrDurumu; miktar: number | null; deger: CokKatmanSecimi; stokOku: boolean;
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
  const g = cokKatmanGonderimi(onizleme.dugumler, deger);
  const derinlik = patlatmaDerinligi(onizleme);
  const altlar = (sira === 'agac' ? agacSirasi(onizleme.dugumler) : onizleme.dugumler).filter((d) => d.dugum !== '0' && (g.seviye === null || d.katman <= g.seviye));
  const ozet = g.ozet;
  const stok = (malzemeId: number): number | null => durum.items?.find((i) => i.kayitNo === malzemeId)?.stock ?? null;
  const ayriSecim = new Set(g.ayri);
  const sec = (dugum: string, stoktan: boolean) => {
    const y = new Set(deger.stoktan);
    if (stoktan) y.add(dugum); else y.delete(dugum);
    degistir({ ...deger, stoktan: y, ayri: ayriSecimiSuz(ayriSecim, cokKatmanGonderimi(onizleme.dugumler, { ...deger, stoktan: y }).kesilen) });
  };
  const seviyeSec = (n: number | null) => {
    degistir({ ...deger, seviye: n, ayri: ayriSecimiSuz(ayriSecim, cokKatmanGonderimi(onizleme.dugumler, { ...deger, seviye: n }).kesilen) });
  };
  const ayriSec = (dugum: string, secili: boolean) => {
    const y = new Set(ayriSecim);
    if (secili) y.add(dugum); else y.delete(dugum);
    degistir({ ...deger, ayri: y });
  };
  const listeAcik = deger.acik && engel === null && g.seviye !== null;
  const sahipsiz = useSahipsizStatulu(stokOku && listeAcik);
  const statuler = useStokStatuleri(stokOku && listeAcik);
  const statuAdi = (id: number): string => statuler.data?.statuler.find((x) => x.id === id)?.ad ?? `Statü ${String(id)}`;
  const kesilen = kesilenSatirlar(g.kesilen, miktar, stokOku ? stok : () => null, stokOku ? sahipsiz.data?.satirlar ?? null : null, statuAdi);
  const ayriOzet = ayriEmirOzeti(kesilen, ayriSecim);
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
            {derinlik >= 2 && (
              <div className="tc-rr3-ck-seviye">
                <span className="tc-rr3-ck-seviye-etiket"><Simge ad="layers" boyut="k" /> Patlat</span>
                <span className="tc-rr3-seg" role="group" aria-label="Patlatma seviyesi">
                  {Array.from({ length: derinlik - 1 }, (_, i) => i + 1).map((n) => (
                    <button key={n} type="button" aria-pressed={g.seviye === n} onClick={() => { seviyeSec(n); }}>Seviye {n}</button>
                  ))}
                  <button type="button" aria-pressed={g.seviye === null} onClick={() => { seviyeSec(null); }}>Tüm katlar</button>
                </span>
              </div>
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
            {g.seviye !== null && <KesilenListesi seviye={g.seviye} satirlar={kesilen} ozet={ayriOzet} secim={ayriSecim} sec={ayriSec} stokOku={stokOku} />}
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

// 4309 D2b: seçilen seviyenin altındaki parçalar. Satır: parça (ağaç girintisi), beslediği dal ve adım, gereken, direkt (serbest) stok, ara hal
// stoğu (statü adı ve miktarı), "Ayrı emir aç". Kutu boş gelir; stok yetmeyen satır uyarı rozetiyle işaretlenir. Stok görme yetkisi yoksa
// stok sütunları "—" olur, seçim yine yapılır. Altında gövdeyle aynı kümeden özet.
function KesilenListesi({ seviye, satirlar, ozet, secim, sec, stokOku }: {
  seviye: number; satirlar: readonly KesilenSatir[]; ozet: ReturnType<typeof ayriEmirOzeti>; secim: ReadonlySet<string>;
  sec: (dugum: string, secili: boolean) => void; stokOku: boolean;
}) {
  const sutunlar: Sutun<KesilenSatir>[] = [
    {
      anahtar: 'parca', baslik: 'Parça', kartTamSatir: true,
      hucre: (s) => (
        <span className="tc-rr3-ck-girinti" data-katman={s.dugum.katman - seviye - 1}>
          <DalRozeti dal={s.dugum.dal} /> <b className="mono">{s.dugum.malzeme.stokKodu ?? ''}</b> {s.dugum.malzeme.ad}
          {s.yetmez && <> <Rozet ton="uyari" gorunum="cizgi">Stok yetmiyor</Rozet></>}
        </span>
      ),
    },
    { anahtar: 'besledigi', baslik: 'Beslediği', hucre: (s) => s.besledigi ?? YOK },
    { anahtar: 'gereken', baslik: 'Gereken', hizala: 'sag', hucre: (s) => (s.gereken === null ? YOK : sayi(s.gereken)) },
    {
      anahtar: 'direkt', baslik: 'Direkt stok', hizala: 'sag',
      hucre: (s) => (s.direkt === null ? YOK : <span data-ton={s.yetmez ? 'yetmez' : undefined}>{sayi(s.direkt)}</span>),
    },
    {
      anahtar: 'arahal', baslik: 'Ara hal stoğu',
      hucre: (s) => (s.araHal === null ? YOK : (
        <span className="tc-rr3-ck-arahal">
          {s.araHal.map((a) => <span key={a.statu}>{a.statu} <b>{sayi(a.miktar)}</b></span>)}
          {s.fazlaStatu > 0 && <small>{`+${String(s.fazlaStatu)} statü`}</small>}
        </span>
      )),
    },
    {
      anahtar: 'ayri', baslik: 'Ayrı emir', kartTamSatir: true,
      hucre: (s) => {
        const kod = s.dugum.malzeme.stokKodu ?? s.dugum.malzeme.ad;
        return (
          <IsaretKutusu
            etiket="Ayrı emir aç" aria-label={`${kod} (${s.dugum.dal ?? ''}) için ayrı emir aç`} checked={secim.has(s.dugum.dugum)}
            onChange={(e) => { sec(s.dugum.dugum, e.target.checked); }}
          />
        );
      },
    },
  ];
  return (
    <section className="tc-rr3-ck-kesilen" aria-label="Seçilen seviyenin altındaki parçalar">
      <p className="tc-rr3-ck-kesilen-baslik"><Simge ad="layers" boyut="k" /><b>Seçilen seviyenin altındaki parçalar</b>
        <small>Ana emirde girdi olarak beklenir; istediğiniz parça için ayrı emir açın.</small></p>
      {!stokOku && <p className="tc-rr3-uyari" data-bilgi=""><Simge ad="eye" boyut="k" />Stok görme yetkiniz yok; stok sütunları boş görünür, seçim yapılabilir.</p>}
      {satirlar.length === 0 ? <p className="tc-rr3-meta" role="status">Seviyenin altında parça yok.</p> : (
        <Tablo
          etiket="Seçilen seviyenin altındaki parçalar" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => s.dugum.dugum}
        />
      )}
      {satirlar.length > 0 && (
        <div className="tc-rr3-ck-ayri-ozet" role="status">
          <span>{ozet.secilen.length === 0 ? 'Ayrı emir seçilmedi.' : <b>{`${ayriEmirMetni(ozet)}.`}</b>}</span>
          {ozet.secilmeyen.length > 0 && (
            <span>{`Seçilmeyen ${String(ozet.secilmeyen.length)} parça ana emirde girdi olarak beklenir: ${ozet.secilmeyen.map((s) => s.dugum.malzeme.stokKodu ?? s.dugum.malzeme.ad).join(', ')}.`}</span>
          )}
          {ozet.uyarilar.map((u) => <span key={u} className="tc-rr3-ck-ayri-uyari"><Simge ad="alert" boyut="k" />{u}</span>)}
        </div>
      )}
    </section>
  );
}
