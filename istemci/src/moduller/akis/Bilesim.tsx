import { useState } from 'react';
import type { AdimOlcusu, EmirAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import { TARIHLER_TUTMUYOR, tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { adimParcalari, DAGILIM_ADLARI, type Parca, sureMetni, yuzdeMetni } from './gorunum.ts';

// 4079: akış süresinin infografiği. Çubuklar SVG'dir (genişlik veriden; ekran ölçü yazmaz), renkler bölüm sınıflarından.

// Parçalar 0-100 genişlikte yan yana; `olcek` (0-1) çubuğun ne kadarının dolacağı (adımlar arası karşılaştırma için).
export function SureCubugu({ parcalar, etiket, olcek = 1, vurgu = false, buyuk = false }: {
  parcalar: readonly Parca[]; etiket: string; olcek?: number; vurgu?: boolean; buyuk?: boolean;
}) {
  let x = 0;
  const genislik = Math.max(2, olcek * 100);
  return (
    <svg className={`tc-akis-cubuk${buyuk ? ' tc-akis-cubuk-buyuk' : ''}`} viewBox="0 0 100 10" preserveAspectRatio="none" role="img"
      aria-label={`${etiket}: ${parcalar.map((p) => `${DAGILIM_ADLARI[p.tur]} ${sureMetni(p.dk)}`).join(', ')}`}>
      {parcalar.map((p) => {
        const w = p.pay * genislik;
        const r = <rect key={p.tur} className={`tc-akis-bolum-${p.tur}`} x={x} width={w} y={0} height={10}><title>{`${DAGILIM_ADLARI[p.tur]}: ${sureMetni(p.dk)} (${yuzdeMetni(p.pay)})`}</title></rect>;
        x += w;
        return r;
      })}
      {vurgu && <rect className="tc-akis-cubuk-vurgu" x={0.3} y={0.5} width={genislik - 0.6} height={9} />}
    </svg>
  );
}

export function BilesimLejanti({ parcalar }: { parcalar: readonly Parca[] }) {
  return (
    <ul className="tc-akis-bilesim-lejant">
      {parcalar.map((p) => (
        <li key={p.tur} data-tur={p.tur}>
          <svg viewBox="0 0 10 6" aria-hidden="true"><rect className={`tc-akis-bolum-${p.tur}`} width={10} height={6} /></svg>
          <span>{DAGILIM_ADLARI[p.tur]}</span> <b>{sureMetni(p.dk)}</b> <small>{yuzdeMetni(p.pay)}</small>
        </li>
      ))}
    </ul>
  );
}

// Başlık bulgudur: işlemenin ve beklemenin (hammadde, adım ve sevk beklemesi) toplamdaki payı.
export function bilesimBasligi(parcalar: readonly Parca[]): string {
  if (parcalar.length === 0) return 'Bu emirde henüz ölçülen süre yok.';
  const pay = (turler: readonly string[]) => parcalar.filter((p) => turler.includes(p.tur)).reduce((t, p) => t + p.pay, 0);
  const toplam = parcalar.reduce((t, p) => t + p.dk, 0);
  return `Ölçülen ${sureMetni(toplam)}: işleme ${yuzdeMetni(pay(['isleme']))}, bekleme ${yuzdeMetni(pay(['hammadde', 'bekleme', 'sevk']))}`;
}

const DAMGALAR = [
  ['malKabul', 'Mal kabul'], ['uretimBasladi', 'Üretim başladı'], ['uretimBitti', 'Üretim bitti'], ['sevkeHazir', 'Sevke hazır'], ['sevk', 'Sevk'],
] as const;

// Kilometre taşları: beş damga ve aralarındaki ölçü; gelmemiş damga "bekleniyor".
export function KilometreTaslari({ a }: { a: EmirAkisiCevabi }) {
  const o = a.olculer;
  const aralar = [o.hammaddeBekleme, o.uretimAkis, null, o.sevkBekleme];
  return (
    <ol className="tc-akis-taslar" aria-label="Yolculuk">
      {DAMGALAR.map(([k, ad], i) => {
        const z = a.damgalar[k];
        const ara = i < aralar.length ? aralar[i] : undefined;
        return (
          <li key={k} className={z === null ? 'tc-akis-tas-yok' : undefined}>
            <b>{ad}</b>
            <span>{z === null ? 'bekleniyor' : tarihSaatMetni(z)}</span>
            {ara?.ters === true && <small className="tc-akis-tas-ara">{TARIHLER_TUTMUYOR}</small>}
            {ara !== undefined && ara !== null && ara.dk !== null && <small className="tc-akis-tas-ara">{sureMetni(ara.dk)}{ara.acik ? ' (sürüyor)' : ''}</small>}
          </li>
        );
      })}
    </ol>
  );
}

// Adım başına yığılmış çubuk; ölçek en uzun adımdır. Beklemesi en uzun adım işaretlenir; satıra basınca adımın sayıları açılır.
export function AdimCubuklari({ adimlar }: { adimlar: readonly AdimOlcusu[] }) {
  if (adimlar.length === 0) return <p className="tc-akis-not">Emirde adım yok.</p>;
  const olcu = adimlar.map((a) => ({ a, ...adimParcalari(a) }));
  const enUzun = Math.max(...olcu.map((x) => x.toplam));
  const darbogaz = adimlar.reduce<AdimOlcusu | null>((m, a) => (a.beklemeDk !== null && a.beklemeDk > 0 && (m === null || a.beklemeDk > (m.beklemeDk ?? 0)) ? a : m), null);
  return (
    <div className="tc-akis-oplar">
      {olcu.map(({ a, parcalar, toplam }) => (
        <AdimSatiri key={a.isEmriId} a={a} parcalar={parcalar} toplam={toplam} olcek={enUzun === 0 ? 0 : toplam / enUzun} darbo={darbogaz?.isEmriId === a.isEmriId} />
      ))}
      {darbogaz !== null && <p className="tc-akis-darbogaz">En uzun bekleme: OP{darbogaz.opNo} önünde {sureMetni(darbogaz.beklemeDk)}</p>}
    </div>
  );
}

// Sayılar yalnız açıkken çizilir: kapalı satır yalnız çubuktur.
function AdimSatiri({ a, parcalar, toplam, olcek, darbo }: { a: AdimOlcusu; parcalar: readonly Parca[]; toplam: number; olcek: number; darbo: boolean }) {
  const [acik, acikYaz] = useState(false);
  const yer = a.fason ? 'Fason' : a.istasyon ?? '–';
  return (
    <details className="tc-akis-op" data-darbogaz={darbo ? '' : undefined} open={acik} onToggle={(e) => { acikYaz(e.currentTarget.open); }}>
      <summary>
        <span className="tc-akis-op-ad"><b>OP{a.opNo}</b><small>{yer}</small></span>
        {parcalar.length === 0
          ? <span className="tc-akis-not">Zaman kaydı yok</span>
          : <SureCubugu parcalar={parcalar} etiket={`OP${String(a.opNo)}`} olcek={olcek} vurgu={darbo} />}
        <span className="tc-akis-op-top">{parcalar.length === 0 ? '–' : sureMetni(toplam)}</span>
      </summary>
      {acik && (
        <dl className="tc-akis-op-sayilar">
          <div><dt>Bekleme</dt><dd>{sureMetni(a.beklemeDk)}</dd></div>
          <div><dt>Hazırlık</dt><dd>{sureMetni(a.hazirlikDk)}</dd></div>
          <div><dt>{a.fason ? 'Fasonda' : 'İşleme'}</dt><dd>{sureMetni(a.fason ? a.fasonDk : a.islemeDk)}</dd></div>
          <div><dt>Duraklama</dt><dd>{sureMetni(a.duraklamaDk)}</dd></div>
          <div><dt>Duruş</dt><dd>{sureMetni(a.durusDk)}</dd></div>
          <div><dt>Sağlam</dt><dd>{a.saglamAdet}</dd></div>
          <div><dt>Çevrim / adet</dt><dd>{sureMetni(a.cevrimBirimDk)}</dd></div>
          <div><dt>Standart / adet</dt><dd>{sureMetni(a.standartBirimDk)}</dd></div>
        </dl>
      )}
    </details>
  );
}
