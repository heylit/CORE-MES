import { useState, type ReactNode } from 'react';
import { AramaKutusu, Dugme, DurumKutusu, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { durumSayilari, isleriSuz, kartUyar, satirdaYazilan, topluEylem, type IsBolumu, type IsGrubu, type KartEylemi, type MalzemeKarti } from './malzeme-isleri.ts';
import { IsBasliginda } from './MalzemeSatiri.tsx';
import { useKontrol } from './kontrol.tsx';

type Kart = MalzemeKarti<() => ReactNode>;
export type MalzemeKartiCizimi = Kart;
export type Bolum = IsBolumu<() => ReactNode>;
type Grup = IsGrubu<() => ReactNode>;

const EYLEM: Record<KartEylemi, { ad: string; simge: 'check' | 'plus' | 'tag'; baslik: string; dugme: string; bitti: string }> = {
  al: { ad: 'Al', simge: 'check', baslik: 'Teslim alıyor musunuz?', dugme: 'Teslim al', bitti: 'teslim alındı' },
  iste: { ad: 'İste', simge: 'plus', baslik: 'İstiyor musunuz?', dugme: 'İste', bitti: 'istendi' },
  gonder: { ad: 'Gönder', simge: 'tag', baslik: 'Gönderiyor musunuz?', dugme: 'Etiket bas ve teslim et', bitti: 'gönderildi' },
};
const ILK = 6;

// `kur` aranan metinle süzülmüş kartlardan bölümleri kurar; arama kutusu listeyle birlikte durur.
// `bitti` toplu yazma bitince (etiket basımı) çağrılır.
export function MalzemeIsleri({ yan, ad, satir, kartlar, kur, bos, bitti }: {
  yan?: ReactNode; ad: string; satir: 'is' | 'yer'; kartlar: readonly Kart[]; kur: (kartlar: readonly Kart[]) => Bolum[]; bos: string; bitti?: (eylem: KartEylemi, sayi: number) => void;
}) {
  const isli = satir === 'yer';
  const [ara, setAra] = useState('');
  const [acik, setAcik] = useState<Readonly<Record<string, boolean>>>({});
  const { bildir } = useBildirim();
  // İş satırında iş bütün malzemesiyle süzülür; yer satırında satırlar süzülür, toplu düğme de yalnız görünenleri yazar.
  const hepsi = kur(kartlar);
  const bolumler = ara.trim() === '' ? hepsi
    : satir === 'is' ? hepsi.map((b) => ({ ...b, gruplar: isleriSuz(b.gruplar, ara) })).filter((b) => b.gruplar.length > 0)
    : kur(kartlar.filter((k) => kartUyar(k, ara)));
  const [eylem, setEylem] = useState<KartEylemi>('al');
  const kontrol = useKontrol({
    baslik: EYLEM[eylem].baslik, dugme: EYLEM[eylem].dugme, isler: kartlar.flatMap((k) => (k.isi === null ? [] : [k.isi])),
    bitti: (n) => { if (bitti) bitti(eylem, n); else bildir('tamam', `${n} malzeme ${EYLEM[eylem].bitti}.`); },
  });
  const grupSayisi = bolumler.reduce((t, b) => t + b.gruplar.length, 0);
  const toplam = kartlar.length;
  const acikMi = (g: Grup): boolean => acik[g.anahtar] ?? (grupSayisi === 1 || (g.simdi && g.kartlar.some((k) => k.eylem !== null)));
  return (
    <div className="tc-mi" role="region" aria-label={ad}>
      {(toplam > 1 || ara !== '') && <div className="tc-mi-ustsira">{yan}<AramaKutusu className="tc-mi-ara" etiket="Ara" yerTutucu={yan ? 'Ara' : isli ? 'Malzeme, iş ya da istasyon' : 'İş, parça ya da malzeme'} deger={ara} degistir={setAra} /></div>}
      {grupSayisi === 0 && <DurumKutusu durum="bos" mesaj={ara === '' ? bos : `"${ara.trim()}" bulunamadı`} />}
      {bolumler.map((b) => (
        <BolumCiz key={b.anahtar} b={b} arama={ara.trim() !== ''} ciz={(g) => (
          <IsSatiri key={g.anahtar} g={g} isli={isli} acik={acikMi(g)} ac={() => setAcik((a) => ({ ...a, [g.anahtar]: !acikMi(g) }))} bekliyor={kontrol.suruyor}
            toplu={(e, isler) => { setEylem(e); kontrol.sor(isler); }} />
        )} />
      ))}
      {kontrol.pencere}
    </div>
  );
}

function BolumCiz({ b, arama, ciz }: { b: Bolum; arama: boolean; ciz: (g: Grup) => ReactNode }) {
  const [gorunur, setGorunur] = useState(false);
  const [hepsi, setHepsi] = useState(false);
  const n = b.gruplar.length;
  if (b.kapali && !gorunur && !arama) {
    return (
      <button type="button" className="tc-mi-kapali" aria-expanded={false} onClick={() => setGorunur(true)}>
        <Simge ad={b.anahtar === 'tamam' ? 'check' : 'alert'} /><span>{b.baslik}</span><b>{n} iş</b><Simge ad="chev-right" boyut="k" />
      </button>
    );
  }
  return (
    <section className="tc-mi-bolum" aria-label={b.baslik}>
      <h3 className="tc-stok-teslim-baslik tc-mi-baslik">{b.baslik} <span className="tc-stok-elimde-sayi">{n}</span></h3>
      <ul className="tc-mi-isler" aria-label={b.baslik}>{(hepsi ? b.gruplar : b.gruplar.slice(0, ILK)).map(ciz)}</ul>
      {!hepsi && n > ILK && <Dugme tur="ikincil" simge="down" onClick={() => setHepsi(true)}>{n - ILK} tane daha</Dugme>}
    </section>
  );
}

function IsSatiri({ g, isli, acik, ac, toplu, bekliyor }: { g: Grup; isli: boolean; acik: boolean; ac: () => void; toplu: (e: KartEylemi, isler: Parameters<ReturnType<typeof useKontrol>['sor']>[0]) => void; bekliyor: boolean }) {
  const t = topluEylem(g);
  const [hepsi, setHepsi] = useState(false);
  return (
    <li className="tc-mi-is" data-acik={acik ? '' : undefined} data-simdi={g.simdi ? '' : undefined}>
      <div className="tc-mi-ust">
        <button type="button" className="tc-mi-ac" aria-expanded={acik} onClick={ac}>
          <span className="tc-mi-metin">
            <span className="tc-mi-ad">
              <strong>{g.baslik}</strong>
              {g.alt && <small>{g.alt}</small>}
              {!acik && satirdaYazilan(g).map((k) => (
                <span key={k.anahtar} className="tc-mi-ne">
                  <span>{k.ad}</span> <b>{k.isi?.miktar ?? k.miktar}</b>
                  {k.bilgi !== undefined && <small className="tc-mi-kisa">{isli ? [k.isNo, k.bilgi].filter(Boolean).join(' · ') : k.bilgi}</small>}
                  {k.bilgi === undefined && isli && (k.isAd ?? k.isNo) !== null && <small className="tc-mi-ne-is">{k.isAd ?? k.isNo}</small>}
                </span>
              ))}
            </span>
            <span className="tc-mi-durum">{(acik ? [] : durumSayilari(g).filter((d) => d.durum !== 'İşlenecek')).map((d) => <Rozet key={d.durum} ton={d.ton}>{d.sayi > 1 ? `${d.sayi} ${d.durum}` : d.durum}</Rozet>)}</span>
          </span>
          <Simge ad={acik ? 'up' : 'down'} boyut="k" />
        </button>
        {!acik && t && (
          <Dugme tur="birincil" simge={EYLEM[t.eylem].simge} disabled={bekliyor} aria-label={`${g.baslik}: ${EYLEM[t.eylem].ad}${t.isler.length > 1 ? `, ${t.isler.length} malzeme` : ''}`} onClick={() => toplu(t.eylem, t.isler)}>
            {EYLEM[t.eylem].ad}{t.isler.length > 1 ? ` ${t.isler.length}` : ''}
          </Dugme>
        )}
      </div>
      {acik && (
        <ul className="tc-mi-kartlar tc-stok-teslim-liste" aria-label={`${g.baslik} malzemeleri`}>
          <IsBasliginda.Provider value={!isli && g.alt !== null}>{(hepsi ? g.kartlar : g.kartlar.slice(0, ILK)).map((k) => <KartYeri key={k.anahtar} k={k} isli={isli} />)}</IsBasliginda.Provider>
        </ul>
      )}
      {acik && !hepsi && g.kartlar.length > ILK && <Dugme tur="ikincil" simge="down" onClick={() => setHepsi(true)}>{g.kartlar.length - ILK} malzeme daha</Dugme>}
    </li>
  );
}
// Yer satırında kartın hangi iş için olduğu kartın hemen üstünde yazar; iş satırında başlık zaten iştir.
function KartYeri({ k, isli }: { k: Kart; isli: boolean }) {
  const is = [k.isAd, k.isNo].filter(Boolean).join(' · ');
  return (
    <>
      {isli && is !== '' && k.bilgi === undefined && <li className="tc-mi-kart-is">{is} için</li>}
      {k.ciz()}
    </>
  );
}
