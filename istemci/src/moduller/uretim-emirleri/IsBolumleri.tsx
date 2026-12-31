import { Fragment, type ReactNode } from 'react';
import type { MalzemeIhtiyaciSatiri } from '#paylasilan/sozlesme/recete-rota.ts';
import type { RefakatPartisi } from '#paylasilan/sozlesme/stok.ts';
import type { IsEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, DurumKutusu, Rozet, Simge, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { eldekiMalzeme, isteMiktari, malzemeYetiyor } from '../../ortak/veri/is-malzemesi.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { hazirlikOzeti, tedarikMetni, type Adim } from './adim-tablosu.ts';
import { MADDE } from './hazirlik-bilgisi.ts';
import { miktar, okunamadi, parcaMetni, sayi, verdigi, yettigiAdet, type IsGirdisi, type IsMalzemesi, type IsVerisi, type MalzemeIsi, type OncekiIs } from './is-verisi.ts';

// 5767: iş emri penceresinin bölümleri. Kaydı olmayan bölüm ve satır çizilmez, boş başlık durmaz.
export function Bolum({ ad, rozet, sag, sinif, children }: { ad: string; rozet?: { ton: RozetTonu; metin: string } | null; sag?: ReactNode; sinif?: string; children: ReactNode }) {
  return (
    <section className={sinif === undefined ? 'tc-ip-bolum' : `tc-ip-bolum ${sinif}`} aria-label={ad}>
      <header><h4>{ad}</h4>{rozet != null && <Rozet ton={rozet.ton}>{rozet.metin}</Rozet>}{sag !== undefined && <span className="tc-ip-sag">{sag}</span>}</header>
      {children}
    </section>
  );
}
export type Satirlar = readonly (readonly [string, ReactNode] | null)[];
export const Bilgi = ({ satirlar }: { satirlar: Satirlar }) => <dl className="tc-ip-bilgi">{satirlar.map((s) => s !== null && <Fragment key={s[0]}><dt>{s[0]}</dt><dd>{s[1]}</dd></Fragment>)}</dl>;

// Sahibi olmayan maddenin kaynağı "Elle onay"dır; sorumlu diye yazılmaz.
const sorumlu = (sahip: string): string | null => (sahip === 'Elle onay' ? null : `Sorumlu: ${sahip}`);
// Başlamamış işin önündekiler. Malzeme eksiği burada yinelenmez, kendi bölümündedir. hazirlikAc null: düğme yukarıdaki bantta zaten var.
export function Bekleyen({ g, v, hazirlikAc }: { g: IsGirdisi; v: IsVerisi; hazirlikAc: (() => void) | null }) {
  const bekliyor = g.a.durum === 'bekliyor';
  const eksik = bekliyor ? hazirlikOzeti(g.a, g.mg.acik).sorunlu.filter((m) => m.madde !== 'malzeme') : [];
  const tedarik = bekliyor ? g.a.tedarik : [];
  const altParcalar = g.is?.eksikAltParcalar ?? [];
  // Başlayabilen iş önceki operasyonu beklemez; gelecek parçayı Malzeme'deki "Kalanı" satırı yazar.
  const baslar = !bekliyor || (g.a.sistemStatusu === 'baslayabilir' && eksik.every((m) => MADDE[m.madde].uyarir));
  const oncekiler = baslar ? [] : v.onceki.bitmeyen;
  if (oncekiler.length === 0 && eksik.length === 0 && tedarik.length === 0 && altParcalar.length === 0) return null;
  return (
    <Bolum ad={baslar ? 'Eksikler' : 'Neyi bekliyor'} sag={eksik.length > 0 && hazirlikAc !== null ? <Dugme onClick={hazirlikAc}>Hazırlığı aç</Dugme> : undefined}>
      <ul className="tc-ip-bekleyen">
        {oncekiler.map((o) => <li key={o.ad}><Simge ad="clock" boyut="k" /><span><b>{o.ad}</b> {verdigi(o)}</span></li>)}
        {altParcalar.map((x) => <li key={x.ad} data-ton="uyari"><Simge ad="alert" boyut="k" /><span><b>{x.ad} {x.malzeme.kod ?? x.malzeme.ad}</b> alt parçası bitmedi</span></li>)}
        {tedarik.map((t) => <li key={`${t.talepNo}-${tedarikMetni(t)}`}><Simge ad="cart" boyut="k" /><span>{tedarikMetni(t)}</span></li>)}
        {eksik.map((m) => {
          const { uyarir, ad, sahip } = MADDE[m.madde];
          return (
            <li key={m.madde} data-ton={uyarir ? 'uyari' : 'hata'}><Simge ad={uyarir ? 'alert' : 'x'} boyut="k" />
              <span><b>{g.mg.kisa(m.madde, ad)}</b> {uyarir ? 'eksik' : 'eksik, başlatmayı durdurur'} {sorumlu(sahip) !== null && <small>{sorumlu(sahip)}</small>}</span></li>
          );
        })}
      </ul>
    </Bolum>
  );
}

const lotMetni = (k: RefakatPartisi): string => [k.lotNo ?? 'Lot bağlanmadı', k.dokumNo === null ? null : `döküm ${k.dokumNo}`, k.sertifikaNo === null ? null : `sertifika ${k.sertifikaNo}`].filter((x) => x !== null).join(', ');
const Lotlar = ({ kartlar }: { kartlar: readonly RefakatPartisi[] }) => (
  <ul className="tc-ip-lotlar">{kartlar.map((k) => <li key={k.id}>{lotMetni(k)} <small>{miktar(k.verilen, k.birim)}</small></li>)}</ul>
);
function alimMetni(s: MalzemeIhtiyaciSatiri['satinAlma']): string {
  if (s === null) return 'Talep yok';
  const termin = s.termin === null ? '' : `, termin ${tarihMetni(s.termin)}`;
  return `${{ siparis: 'Sipariş', talep: 'Talep', on_talep: 'Ön talep', musteriden: 'Müşteri gönderecek' }[s.asama]}${s.no === null ? '' : ` ${s.no}`}${termin}`;
}
// Aynı malzeme birden çok operasyona giriyorsa kart hangisine ait bilinemez; lot yazılmaz. Birleşen kart birleştiği kartta sayılır.
const girenOp = (g: IsGirdisi, malzemeId: number): number => g.isler.filter((i) => i.bilesenler.some((b) => b.malzeme.id === malzemeId)).length;
const kartlari = (g: IsGirdisi, v: IsVerisi, malzemeId: number): RefakatPartisi[] =>
  (girenOp(g, malzemeId) > 1 ? [] : v.kartlar?.filter((k) => k.malzemeId === malzemeId && k.birlestigi === null && Number(k.verilen) > 0) ?? []);

const kaynagi = (verenler: readonly OncekiIs[]): string => (verenler.length === 1 ? `${verenler[0]!.ad} parçası` : 'Önceki operasyonun parçası');
const dolu = (x: string | undefined): x is string => x !== undefined && Number(x) > 0;
// Gereken = istasyonda + emre verilen + yolda + istenen + eksik; sıfır olan yazılmaz.
export function miktarPaylari(m: IsMalzemesi): { ad: string; deger: string; eksik: boolean }[] {
  const eksik = isteMiktari(m);
  return [
    { ad: 'Gereken', deger: m.gereken, eksik: false }, { ad: 'İstasyonda', deger: m.istasyonda, eksik: false }, ...(dolu(m.emreVerilen) ? [{ ad: 'Emre verilen', deger: m.emreVerilen, eksik: false }] : []),
    ...(dolu(m.yolda) ? [{ ad: 'Yolda', deger: m.yolda, eksik: false }] : []), ...(dolu(m.istenen) ? [{ ad: 'İstendi', deger: m.istenen, eksik: false }] : []), ...(Number(eksik) > 0 ? [{ ad: 'Eksik', deger: eksik, eksik: true }] : []),
  ];
}
const yeterMetni = (bu: MalzemeIsi, m: IsMalzemesi): string => {
  if (malzemeYetiyor(m)) return `${sayi(bu.kalanAdet)} adedin hepsine yeter`;
  if (m.tasinan) return `${parcaMetni(m, eldekiMalzeme(m)).replace('\u00a0adet', '')} / ${parcaMetni(m, m.gereken)} geldi`;
  const y = yettigiAdet(bu, m);
  return y === null ? 'yetmiyor' : `${sayi(y)} / ${sayi(bu.kalanAdet)} adede yeter`;
};
const tonu = (m: IsMalzemesi) => (malzemeYetiyor(m) ? { ton: 'tamam', simge: 'check' } as const : m.tasinan ? { ton: 'bilgi', simge: 'clock' } as const : { ton: 'uyari', simge: 'alert' } as const);

function Girdi({ g, v, bu, m }: { g: IsGirdisi; v: IsVerisi; bu: MalzemeIsi; m: IsMalzemesi }) {
  const yeter = malzemeYetiyor(m);
  const { ton, simge } = tonu(m);
  const { verenler, bitmeyen } = v.onceki;
  const istasyon = g.is?.istasyon?.ad ?? null;
  const yerler = [
    ...(istasyon !== null && dolu(m.istasyonda) ? [`${istasyon}: ${parcaMetni(m, m.istasyonda)}`] : []), ...m.yerler.map((x) => `${x.konum}: ${parcaMetni(m, x.miktar)}`),
  ];
  const alim = v.alimlar?.find((x) => x.malzemeNo === m.malzemeId) ?? null;
  const kartlar = m.tasinan ? [] : kartlari(g, v, m.malzemeId);
  return (
    <li className="tc-ip-girdi" data-ton={ton}>
      <div className="tc-ip-girdi-ust">
        <span>{m.tasinan ? <b>{kaynagi(verenler)}</b> : <>{m.kod !== null && <b className="mono">{m.kod}</b>} {m.ad}</>}</span>
        <span className="tc-ip-yeter"><Simge ad={simge} boyut="k" />{yeterMetni(bu, m)}</span>
      </div>
      {!m.tasinan && <dl className="tc-ip-miktarlar">{miktarPaylari(m).map((p) => <div key={p.ad} data-eksik={p.eksik ? '' : undefined}><dt>{p.ad}</dt><dd>{miktar(p.deger, m.birim)}</dd></div>)}</dl>}
      <Bilgi satirlar={[
        yerler.length > 0 ? ['Nerede', <ul key="n" className="tc-ip-lotlar">{yerler.map((x, i) => <li key={`${String(i)}-${x}`}>{x}</li>)}</ul>] : yeter ? null : ['Nerede', m.tasinan ? 'Henüz gelmedi' : 'Stokta yok'],
        m.tasinan && !yeter && bitmeyen.length > 0 ? ['Kalanı', bitmeyen.map((o) => `${o.ad} ${verdigi(o)}`).join(', ')] : null,
        !m.tasinan && Number(isteMiktari(m)) > 0 && v.alimlar !== null ? ['Satın alma', alimMetni(alim?.satinAlma ?? null)] : null,
        kartlar.length > 0 ? ['Lot', <Lotlar key="l" kartlar={kartlar} />] : null,
      ]} />
    </li>
  );
}
// Önceki operasyon hiç parça vermediyse bunu "Neyi bekliyor" söyler; burada boş satır yinelenmez.
export const gosterilen = (bu: MalzemeIsi | undefined): IsMalzemesi[] => bu?.malzemeler.filter((m) => !(m.tasinan && eldekiMalzeme(m) === 0 && m.yerler.length === 0)) ?? [];

export function MalzemeBolumu({ g, v }: { g: IsGirdisi; v: IsVerisi }) {
  if (g.a.durum === 'tamam') {
    const giren = (v.satirlar.find((s) => s.giren?.miktar != null) ?? v.satirlar.find((s) => s.giren !== null))?.giren;
    if (giren == null || g.a.fason) return null;
    // Rota girdisi olmayan malzeme önceki operasyondan taşınan parçadır.
    const tasinan = v.onceki.verenler.length > 0 && girenOp(g, giren.malzemeId) === 0;
    const l = tasinan ? [] : kartlari(g, v, giren.malzemeId);
    return (
      <Bolum ad="Kullanılan malzeme">
        <Bilgi satirlar={[[tasinan ? 'Parça' : 'Malzeme', `${tasinan ? kaynagi(v.onceki.verenler) : giren.ad}${giren.miktar === null ? '' : `, ${miktar(giren.miktar, giren.birim)}`}`], l.length === 0 ? null : ['Lot', <Lotlar key="l" kartlar={l} />]]} />
      </Bolum>
    );
  }
  if (v.malzeme.isLoading) return <Bolum ad="Malzeme"><DurumKutusu durum="yukleniyor" /></Bolum>;
  if (okunamadi(v.malzeme)) return <Bolum ad="Malzeme"><DurumKutusu durum="hata" mesaj="Malzeme bilgisi alınamadı." yenile={() => { void v.malzeme.refetch(); }} /></Bolum>;
  const { bu } = v;
  const girdiler = gosterilen(bu);
  if (bu === undefined || girdiler.length === 0) return null;
  const yetmeyen = girdiler.filter((m) => !malzemeYetiyor(m));
  const rozet = yetmeyen.length === 0 ? { ton: 'tamam' as const, metin: 'Hazır' }
    : yetmeyen.some((m) => !m.tasinan && Number(isteMiktari(m)) > 0) ? { ton: 'uyari' as const, metin: 'Eksik var' }
      : yetmeyen.every((m) => m.tasinan) ? { ton: 'bilgi' as const, metin: 'Parça geliyor' } : { ton: 'bilgi' as const, metin: 'Yolda ya da istendi' };
  return <Bolum ad="Malzeme" rozet={rozet}><ul className="tc-ip-girdiler">{girdiler.map((m) => <Girdi key={`${String(m.malzemeId)}-${String(m.tasinan)}`} g={g} v={v} bu={bu} m={m} />)}</ul></Bolum>;
}
// Özet yalnız yeter mi ve eksik kaç der; yeri, lotu ve alımı Malzeme konusundadır.
export function MalzemeOzeti({ v, ac }: { v: IsVerisi; ac: () => void }) {
  if (okunamadi(v.malzeme)) return <Bolum ad="Malzeme"><DurumKutusu durum="hata" mesaj="Malzeme bilgisi alınamadı." yenile={() => { void v.malzeme.refetch(); }} /></Bolum>;
  const girdiler = gosterilen(v.bu);
  if (girdiler.length === 0) return null;
  const ozet = (m: IsMalzemesi): string => {
    if (malzemeYetiyor(m)) return 'hepsine yeter';
    if (m.tasinan) return yeterMetni(v.bu!, m);
    return miktarPaylari(m).slice(1).map((p) => (p.ad === 'İstasyonda' ? `${sayi(p.deger)} / ${miktar(m.gereken, m.birim)} istasyonda` : `${miktar(p.deger, m.birim)} ${p.ad.toLocaleLowerCase('tr-TR')}`)).join(', ');
  };
  return (
    <Bolum ad="Malzeme" sag={<Dugme onClick={ac}>Ayrıntı</Dugme>}>
      <ul className="tc-ip-malzeme">{girdiler.map((m) => (
        <li key={`${String(m.malzemeId)}-${String(m.tasinan)}`} data-ton={tonu(m).ton}><Simge ad={tonu(m).simge} boyut="k" /><span><b>{m.tasinan ? kaynagi(v.onceki.verenler) : m.ad ?? m.kod}</b><small>{ozet(m)}</small></span></li>
      ))}</ul>
    </Bolum>
  );
}

export function FasonBolumu({ is, a }: { is: IsEmri; a: Adim }) {
  const f = is.fason;
  if (f === null) return null;
  const donen = f.donenSaglam + f.donenHurda; const firmada = f.gonderilen - donen; const gitmeyen = Math.max(0, a.hedef - f.gonderilen);
  const s = a.tedarik.find((t) => t.asama === 'siparis');
  const termin = s?.asama === 'siparis' ? s.termin : null;
  const gitti = f.gonderilen > 0;
  return (
    <Bolum ad="Fason" rozet={!gitti ? { ton: 'pasif', metin: 'Gönderilmedi' } : firmada > 0 ? { ton: 'bilgi', metin: `${sayi(firmada)} adet firmada` } : gitmeyen > 0 ? { ton: 'uyari', metin: 'Giden döndü' } : { ton: 'tamam', metin: 'Hepsi döndü' }}>
      <Bilgi satirlar={[
        ['Firma', is.kaynak?.ad ?? 'Seçilmedi'], gitti ? ['Gönderilen', `${sayi(f.gonderilen)} adet`] : null, gitti ? ['Dönen', `${sayi(f.donenSaglam)} sağlam${f.donenHurda > 0 ? `, ${sayi(f.donenHurda)} hurda` : ''}`] : null,
        gitti && gitmeyen > 0 ? ['Gönderilmeyen', `${sayi(gitmeyen)} adet`] : null, firmada > 0 && termin !== null ? ['Beklenen dönüş', tarihMetni(termin)] : null,
      ]} />
    </Bolum>
  );
}
