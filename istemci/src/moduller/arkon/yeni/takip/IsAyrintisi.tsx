import type { TakipAdimi, TakipIsi, TakipMalzemesi } from '#paylasilan/sozlesme/is-takibi.ts';
import { DurumKutusu, Rozet, Simge } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { useIsMalzemeleri } from '../../baglanti.ts';
import { sayi } from '../cekirdek/bicim.ts';
import { EylemDugmesi, IsDurumu, type Yap } from './eylem.tsx';
import { adetMetni, adimdaDuran, malzemeYerleri, planMetni, terminMetni, type MalzemeYeri } from './kurallar.ts';
import './ayrinti.css';

const YER_SIMGELERI: Readonly<Record<MalzemeYeri['tur'], SimgeAdi>> = { elde: 'check', yolda: 'truck', baska: 'box', yok: 'clock' };
function MalzemeListesi({ yerler }: { yerler: readonly MalzemeYeri[] }) {
  return (
    <ul className="tc-ia-malzeme">
      {yerler.map((y) => (
        <li key={y.anahtar} data-eksik={y.tur === 'elde' ? undefined : ''}>
          <Simge ad={YER_SIMGELERI[y.tur]} />
          <span><strong>{y.ad}</strong><small>{y.yer}</small>{y.kod === null ? null : <small className="tc-it-mono">{y.kod}</small>}</span>
          <b>{y.miktar === null ? '—' : <>{y.miktar} <small>{y.birim}</small></>}</b>
        </li>
      ))}
    </ul>
  );
}

// Başka istasyonun işinde malzeme panoyla gelmez (toplu okuma pahalıdır); ayrıntı açılınca terminalin okumasından gelir.
function UzakMalzeme({ s, oncekiOp }: { s: TakipIsi; oncekiOp: number | null }) {
  const v = useIsMalzemeleri(s.istasyonId, s.emirId);
  if (v.isError) return <DurumKutusu durum="hata" mesaj="Malzeme okunamadı." yenile={() => void v.refetch()} />;
  if (v.data === undefined) return <DurumKutusu durum="yukleniyor" />;
  const satirlar = v.data.isler.find((x) => x.uretimEmriId === s.emirId && x.opNo === s.opNo)?.malzemeler ?? [];
  return <Malzemeler satirlar={satirlar.map((m) => ({ ...m, elde: m.istasyonda, gelecek: null }))} oncekiOp={oncekiOp} />;
}
function Malzemeler({ satirlar, oncekiOp }: { satirlar: readonly (Omit<TakipMalzemesi['satirlar'][number], 'gelecek'> & { gelecek: string | null })[]; oncekiOp: number | null }) {
  const yerler = malzemeYerleri(satirlar, oncekiOp);
  return yerler.length === 0 ? <p className="tc-it-soluk">Bu adımda malzeme girdisi yok.</p> : <MalzemeListesi yerler={yerler} />;
}

export function IsAyrintisi({ s, rota, malzemeOkunur, yap }: { s: TakipIsi; rota: readonly TakipAdimi[]; malzemeOkunur: boolean; yap: Yap }) {
  const i = rota.findIndex((x) => x.isEmriId === s.isEmriId);
  const bu = rota[i];
  const once = i > 0 ? rota[i - 1] : undefined;
  const sonra = i < 0 ? undefined : rota[i + 1];
  const pay = (x: number): string => `${String((x / Math.max(1, s.hedef)) * 100)}%`;
  const hucre = (ad: string, d: number | null | undefined, ton?: string) => <div data-ton={ton}><dt>{ad}</dt><dd>{adetMetni(d)}</dd></div>;
  return (
    <article className="tc-ia tc-it-ayrinti" aria-label={`${s.emirNo} OP ${String(s.opNo)} ayrıntısı`}>
      <section className="tc-ia-op" data-hal={s.sutun === 'simdi' ? 'suruyor' : s.sutun === 'onceki' ? 'bekleyen' : undefined} aria-label="Bu adım">
        <div className="tc-ia-op-bas">
          <span className="tc-ia-op-no"><small>OP</small>{s.opNo}</span>
          <span className="tc-ia-op-ad"><strong>{s.opAd}</strong>
            <span className="tc-it-not"><IsDurumu s={s} />{s.acil ? <Rozet ton="hata">Acil</Rozet> : null}{s.gecikecek === true ? <Rozet ton="uyari">Gecikecek</Rozet> : null}{s.bekleme === null ? null : <small>{s.bekleme}</small>}</span>
          </span>
        </div>
        <p className="tc-it-kimlik">
          <b>{s.parcaAd ?? s.parcaNo ?? 'Adsız parça'}</b>{s.parcaNo === null || s.parcaAd === null ? null : <span className="tc-it-mono">{s.parcaNo}</span>}
          <span>{[s.istasyonAd, s.makine].filter((x) => x !== null).join(' · ')}</span>
          {s.kisiler.length === 0 ? null : <span>{s.kisiler.map((k) => k.ad).join(', ')}</span>}
          <span>{planMetni(s.baslar, s.biter)}</span>
          <span>Termin {terminMetni(s.termin)}</span>
        </p>
        <div className="tc-ia-sayilar">
          <dl>{hucre('Giren', bu?.giren)}{hucre('Biten', s.biten, 'iyi')}{hucre('Hatalı', s.hatali, s.hatali > 0 ? 'hata' : undefined)}{hucre('Çıkan', bu?.cikan)}</dl>
          <svg className="tc-ia-cubuk" role="img" aria-label={`${sayi(s.hedef)} adedin ${sayi(s.biten)} adedi bitti, ${sayi(s.hatali)} hatalı`} preserveAspectRatio="none">
            <rect width="100%" height="100%" /><rect data-ton="iyi" width={pay(s.biten)} height="100%" /><rect data-ton="hata" x={pay(s.biten)} width={pay(s.hatali)} height="100%" />
          </svg>
          <p><strong>{sayi(s.kalan)} kaldı</strong>{(s.verilecek ?? 0) > 0 ? <span>{adetMetni(s.verilecek)} biten teslim bekliyor</span> : null}</p>
        </div>
        <p className="tc-ia-komsu"><span><small>Önce </small>{once === undefined ? 'İlk adım' : `OP ${String(once.opNo)} ${once.ad}`}</span><span><small>Sonra </small>{sonra === undefined ? 'Son adım' : `OP ${String(sonra.opNo)} ${sonra.ad}`}</span></p>
      </section>
      {s.eylemler.length === 0 ? null : <div className="tc-it-dugmeler">{s.eylemler.map((e, k) => <EylemDugmesi key={e} e={e} s={s} yap={yap} ana={k === 0} uzun={k === 0} />)}</div>}
      {s.hazirlik === null || s.hazirlik.length === 0 ? null : (
        <section className="tc-ia-bolum" aria-label="Hazırlık"><h3>Hazırlık</h3>
          <p className="tc-it-hazirlik">{s.hazirlik.map((h) => <span key={h.madde} data-ton={h.tamam === null ? undefined : h.tamam ? 'tamam' : 'hata'}><Simge ad={h.tamam === null ? 'help' : h.tamam ? 'check' : 'x'} boyut="k" />{h.madde}{h.tamam === null ? ' (bilinmiyor)' : ''}</span>)}</p>
        </section>
      )}
      {malzemeOkunur ? (
        <section className="tc-ia-bolum" aria-label="Malzemeler"><h3>Malzemeler</h3>
          {s.malzeme === null ? <UzakMalzeme s={s} oncekiOp={once?.opNo ?? null} /> : s.malzeme.durum === 'okunamadi' ? <DurumKutusu durum="hata" mesaj="İstasyonun stok yeri bulunamadı, malzeme okunamadı." /> : <Malzemeler satirlar={s.malzeme.satirlar} oncekiOp={once?.opNo ?? null} />}
        </section>
      ) : null}
      <section className="tc-ia-bolum" aria-label="Rota ve parça nerede"><h3>Rota ve parça nerede</h3>
        <ol className="tc-ia-rota">{rota.map((r) => {
          const duran = adimdaDuran(r);
          const burasi = r.isEmriId === s.isEmriId;
          return (
            <li key={r.isEmriId} data-durum={r.durum === 'tamam' ? 'bitti' : r.durum === 'bekliyor' ? 'sonra' : 'suruyor'} {...(burasi ? { 'aria-current': 'step' as const } : {})}>
              <span className="tc-ia-rota-no">{r.durum === 'tamam' ? <Simge ad="check" boyut="k" /> : null}{r.opNo}</span>
              <span className="tc-ia-rota-ad"><strong>{r.ad}</strong><small>{r.fason ? 'Fason' : [r.istasyon, r.makine].filter((x) => x !== null).join(' · ')}</small></span>
              <span className="tc-ia-rota-sayi"><b>{sayi(r.biten)}<small> / {adetMetni(r.hedef)}</small></b>{duran === null || duran === 0 ? null : <span className="tc-ia-yer"><Simge ad="box" boyut="k" /> {sayi(duran)} {burasi ? 'burada' : 'orada'}</span>}</span>
            </li>
          );
        })}</ol>
      </section>
    </article>
  );
}
