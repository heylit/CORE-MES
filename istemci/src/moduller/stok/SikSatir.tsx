import { useContext, useState, type ReactNode } from 'react';
import { Pencere, Simge } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { miktarMetni } from './gorunum.ts';
import { baskaKac, bolunduMu, cumle, dagilim, duraklar, HAL, kisaZaman, kisiMetni, miktarli, parcaOlaylari, turu, type Durak, type Sizde, type Takip, type TakipParcasi } from './malzeme-takibi.ts';
import { IsBasliginda, LotBagi } from './MalzemeSatiri.tsx';
import './yol-karti.css';

// Malzemenin geldiği yol: dört durak, kartın anlattığı durak dolu, geçilen ve gelen tikli. Miktar bölündüyse durağın altında kaçının orada olduğu yazar.
export function Yol({ d, sade = false }: { d: readonly Durak[]; sade?: boolean }) {
  return (
    <ol className="tc-mty-yol" data-bolundu={d.some((x) => x.miktar !== null) ? '' : undefined} data-sade={sade ? '' : undefined} aria-label="Nerede">
      {d.map((x, i) => (
        <li key={i} data-hal={x.hal} aria-current={x.hal === 'simdi' || x.hal === 'sorun' ? 'step' : undefined} title={x.ad}>
          <span className="tc-mty-daire"><Simge ad={x.hal === 'bitti' ? 'check' : x.simge} boyut="k" /></span>
          <span className="tc-mty-durak">{x.ad}{x.miktar !== null && <b>{x.miktar}</b>}</span>
        </li>
      ))}
    </ol>
  );
}

const kacMetni = (t: Takip, parca?: TakipParcasi): string => {
  if (parca) return miktarli(t, parca.miktar);
  if (t.istenen === null) return miktarli(t, t.parcalar[0]?.miktar ?? '0');
  const alinan = dagilim(t).alindi;
  return alinan > 0 && alinan < Number(t.istenen) ? `${miktarMetni(String(alinan))}/${miktarMetni(t.istenen)} geldi` : miktarli(t, t.istenen);
};
const baskaSozu = (t: Takip): string => { const { n, ad } = baskaKac(t); return t.baskalari.every((b) => b.kisi.ben) ? 'Aynı malzemeyi siz de istediniz' : ad === 'kişi' ? `Aynı malzemeyi ${String(n)} kişi daha istedi` : `Aynı malzeme için ${String(n)} istek daha var`; };

interface Ozellik {
  t: Takip; parca?: TakipParcasi | undefined; ad?: string | undefined; miktar?: string | undefined; sizde?: Sizde; eylem?: ReactNode; icerik?: ReactNode; alti?: ReactNode; etiket?: ReactNode;
}
// Malzemenin geçtiği her listenin kartı: ne, kaç, nerede, kimde ve yapılacak iş. Gerisi karta basınca açılan ayrıntıdadır.
export function SikSatir({ t, parca, ad, miktar, sizde = null, eylem, icerik, alti, etiket }: Ozellik) {
  const [acik, setAcik] = useState(false);
  const kac = miktar ?? kacMetni(t, parca), soz = cumle(t, parca, sizde), d = duraklar(t, parca, sizde), baska = baskaKac(t);
  return (
    <li className="tc-mty" data-eylem={eylem ? '' : undefined} data-bolundu={d.some((x) => x.miktar !== null) ? '' : undefined}>
      <span className="tc-mty-tur" title={turu(t).ad}><Simge ad={turu(t).simge} /></span>
      <span className="tc-mty-ad">
        <button type="button" aria-haspopup="dialog" aria-label={`${ad ?? t.malzemeAd}, ${kac}, ${soz.metin}. Ayrıntı`} onClick={() => setAcik(true)}>{ad ?? t.malzemeAd}</button>{etiket}
      </span>
      <span className="tc-mty-kac">{kac}{t.baskaSayisi > 0 && <span className="tc-mty-baska" title={baskaSozu(t)}><Simge ad="users" boyut="k" />+{baska.n}<i> {baska.ad}</i></span>}</span>
      <Yol d={d} />
      <span className="tc-mty-soz" data-ton={soz.ton}><Simge ad={soz.simge} boyut="k" /><span>{soz.metin}</span></span>
      {eylem && <div className="tc-mty-eylem">{eylem}</div>}
      {alti && <div className="tc-mty-alti">{alti}</div>}
      {acik && <Ayrinti t={t} parca={parca} ad={ad} kac={kac} sizde={sizde} eylem={eylem} kapat={() => setAcik(false)}>{icerik}</Ayrinti>}
    </li>
  );
}

function Kutu({ simge, baslik, children }: { simge: SimgeAdi; baslik: string; children: ReactNode }) {
  return <section className="tc-mty-kutu"><h3><Simge ad={simge} />{baslik}</h3>{children}</section>;
}
const Bilgi = ({ ad, children }: { ad: string; children: ReactNode }) => <div><dt>{ad}</dt><dd>{children}</dd></div>;
const CIP_HALI: Partial<Record<TakipParcasi['hal'], string>> = { red: 'sorun', yolda: 'simdi', sepette: 'simdi' };

export function Ayrinti({ t, parca, ad, kac, sizde = null, eylem, kapat, children }: { sizde?: Sizde; t: Takip; parca?: TakipParcasi | undefined; ad?: string | undefined; kac?: string; eylem?: ReactNode; kapat: () => void; children?: ReactNode }) {
  const soz = cumle(t, parca, sizde), l = t.parcalar, d = dagilim(t);
  const grupta = useContext(IsBasliginda);
  const oran = t.istenen === null || l.length < 2 ? null : Math.min(100, Math.round((d.alindi / Number(t.istenen)) * 100));
  return (
    <Pencere acik kapat={kapat} baslik={`${ad ?? t.malzemeAd} ayrıntısı`} ust={
      <div className="tc-pencere-ust tc-mty-ust"><button type="button" aria-label="Listeye dön" onClick={kapat}><Simge ad="chev-left" /></button><h2>Malzeme ayrıntısı</h2>{t.no !== null && <small>{t.no}</small>}</div>
    }>
      <div className="tc-mty-ayrinti" data-grupta={grupta ? '' : undefined}>
        <header>
          <span className="tc-mty-tur"><Simge ad={turu(t).simge} boyut="b" /></span>
          <div><strong>{ad ?? t.malzemeAd}</strong><small>{turu(t).ad}</small></div>
          <b>{kac ?? kacMetni(t, parca)}</b>
        </header>
        <Yol d={duraklar(t, parca, sizde)} />
        {oran !== null && <div className="tc-mty-oran"><progress max={100} value={oran} aria-label="Gelen miktar" /><span>{miktarli(t, t.istenen!)} istendi, {miktarMetni(String(d.alindi))} geldi, {miktarMetni(String(Math.round((d.yolda + d.sepette + d.bekliyor) * 1000) / 1000))} kaldı</span></div>}
        <p className="tc-mty-soz" data-ton={soz.ton}><Simge ad={soz.simge} /><span>{soz.metin}</span></p>
        {eylem && <div className="tc-mty-eylem">{eylem}</div>}
        <Kutu simge="gear" baslik="Ne için">
          <dl>
            <Bilgi ad="Üretim emri">{t.emirNo ?? 'Emre bağlı değil'}</Bilgi>
            {(parca?.op ?? t.op) !== null && <Bilgi ad="Operasyon">{parca?.op ?? t.op}</Bilgi>}
            {t.urun !== null && <Bilgi ad="Üretilen parça">{t.urun}</Bilgi>}
            {t.nereye !== '' && <Bilgi ad="Gideceği yer">{t.nereye}</Bilgi>}
          </dl>
        </Kutu>
        {(t.isteyen !== null || l.length > 0) && <Kutu simge="users" baslik="Kim, ne zaman"><Cizgi t={t} parca={parca} /></Kutu>}
        {l.length > 0 && (
          <Kutu simge="tag" baslik="Lot ve geldiği yer">
            <ul className="tc-mty-lotlar">{l.map((p) => (
              <li key={`${String(p.id)}${p.hal}`}>
                <b>{miktarli(t, p.miktar)}</b>
                <span>{p.id === null ? null : <LotBagi lot={p.lot} partiId={p.partiId} />}<small>{[p.nereden, p.op !== null && p.op !== t.op ? p.op : null, p.gonderilen === undefined ? null : `${miktarli(t, p.gonderilen)} gönderilmişti`].filter(Boolean).join(', ')}</small></span>
                <span className="tc-mty-cip" data-hal={CIP_HALI[p.hal] ?? 'bitti'}><Simge ad={HAL[p.hal].simge} boyut="k" />{HAL[p.hal].ad}</span>
              </li>
            ))}</ul>
          </Kutu>
        )}
        {t.baskaSayisi > 0 && (
          <Kutu simge="user-plus" baslik={baskaSozu(t)}>
            <ul className="tc-mty-lotlar">{t.baskalari.map((b) => <li key={b.id}><b>{miktarli(t, b.miktar)}</b><span>{kisiMetni(b.kisi)}<small>{b.emirNo ?? 'Emre bağlı değil'}, {b.nereye ?? 'kişiye'}</small></span><time dateTime={b.acilis}>{kisaZaman(b.acilis)}</time></li>)}</ul>
            {t.baskaSayisi > t.baskalari.length && <small>{t.baskaSayisi - t.baskalari.length} istek daha var.</small>}
          </Kutu>
        )}
        {children && <div className="tc-mty-islem">{children}</div>}
      </div>
    </Pencere>
  );
}

// Baştan sona ne oldu: her sıra bir olay (simge, kim, ne yaptı, saat).
function Cizgi({ t, parca }: { t: Takip; parca?: TakipParcasi | undefined }) {
  const l = parca ? [parca] : t.parcalar, cok = l.length > 1;
  const olaylar = l.flatMap((p) => parcaOlaylari(p).map((o) => ({ o, p }))).sort((a, b) => Date.parse(a.o.sira) - Date.parse(b.o.sira));
  return (
    <ol className="tc-mty-cizgi">
      {t.isteyen !== null && t.acilis !== null && <Sira simge="user" kim={kisiMetni(t.isteyen)} ne={`${miktarli(t, t.istenen ?? '0')} ${t.isteyen.ben ? 'istediniz' : 'istedi'}`} zaman={t.acilis} />}
      {olaylar.map(({ o, p }, i) => <Sira key={i} simge={o.simge} kim={o.kim} ne={cok ? `${miktarli(t, p.miktar)} ${o.ne}` : o.ne} zaman={o.zaman} hata={o.hata} />)}
      {!parca && !t.iptal && Number(t.bekleyen) > 0 && <Sira simge={t.stokYok ? 'alert' : 'clock'} kim={null} ne={t.stokYok ? 'Stokta yok, gelmesi bekleniyor' : `${miktarli(t, t.bekleyen)} için ${t.nereden} bekleniyor`} zaman={null} hata={t.stokYok} />}
      {!parca && t.iptalKalan !== undefined && <Sira simge="x" kim={null} ne={`Kalan ${miktarli(t, t.iptalKalan)} iptal edildi${t.iptalNedeni ? `: ${t.iptalNedeni}` : ''}`} zaman={null} />}
    </ol>
  );
}
function Sira({ simge, kim, ne, zaman, hata = false }: { simge: SimgeAdi; kim: string | null; ne: string; zaman: string | null; hata?: boolean }) {
  return <li data-hata={hata ? '' : undefined}><span className="tc-mty-daire"><Simge ad={simge} boyut="k" /></span><span>{kim !== null && <strong>{kim} </strong>}{ne}</span>{zaman !== null && <time dateTime={zaman}>{kisaZaman(zaman)}</time>}</li>;
}

// Tablo hücresi: aynı yol, adsız; altında kimde olduğu. Bölünen istekte depoya kalan kısım anlatılır; gerisi başkasındadır.
export function YolHucresi({ t }: { t: Takip }) {
  const siz: Sizde = bolunduMu(t) && !t.stokYok && Number(t.bekleyen) > 0 ? 'hazirla' : null, s = cumle(t, undefined, siz);
  return <span className="tc-mty-hucre"><Yol d={duraklar(t, undefined, siz)} sade /><small data-ton={s.ton}>{siz === null ? s.metin : `${t.nereden} ${miktarli(t, t.bekleyen)} hazırlayacak`}</small></span>;
}
