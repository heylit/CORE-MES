import { useCallback, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import type { Akis, AkisCubugu, AkisSatiri, AkisVerisi } from '../../rota/mini-pano.ts';
import { abone, oku, yaz } from '../../veri/tercih-deposu.ts';
import { Simge } from '../Simge.tsx';
import { useBaskaPencere } from './baska-pencere.ts';
import { masaustuWidgetlari, type Dizilim } from './dizilim.ts';
import type { KaynakDurumu } from './kaynak-verisi.tsx';
import { Halkasi } from './SiradakiIs.tsx';
import { saatMetni } from './WidgetIcerik.tsx';

// Masaüstü penceresinin bölümleri (5699 D2): kişinin yetkisi olan canlı akışlar ve en sonda kendi seçtiği sayılar.
const SAYILAR = 'sayilar';
const bolumAnahtari = (kisiId: number) => `tmi-widget-bolum-${String(kisiId)}`;

// null: sayılar. Hatırlanan bölümün yetkisi kalktıysa kişinin ilk göreceği bölüm açılır.
export function bolumSec(kayit: string | null, { akislar, cizilen }: Pick<Dizilim, 'akislar' | 'cizilen'>): Akis | null {
  if (kayit === SAYILAR) return null;
  const secili = akislar.find((a) => a.anahtar === kayit);
  if (secili !== undefined) return secili;
  for (const w of masaustuWidgetlari(cizilen)) {
    const a = akislar.find((x) => x.widgetlar.includes(w.anahtar));
    if (a !== undefined) return a;
  }
  return null;
}
export const acilanBolum = (kisiId: number, dizilim: Pick<Dizilim, 'akislar' | 'cizilen'>): Akis | null => bolumSec(oku(bolumAnahtari(kisiId)), dizilim);

export function useBolum(kisiId: number, dizilim: Pick<Dizilim, 'akislar' | 'cizilen'>): [Akis | null, (anahtar: string | null) => void] {
  const anahtar = bolumAnahtari(kisiId);
  const kayit = useSyncExternalStore(abone, () => oku(anahtar));
  useBaskaPencere(anahtar);
  return [bolumSec(kayit, dizilim), useCallback((yeni: string | null) => { yaz(anahtar, yeni ?? SAYILAR); }, [anahtar])];
}

// Okuma düşünce son iyi satırlar durur, eskidiği yazılır.
export function useAkisVerileri() {
  const [veriler, verilerYaz] = useState<ReadonlyMap<string, AkisVerisi | null>>(() => new Map());
  const bildir = useCallback((anahtar: string, veri: AkisVerisi | null | undefined) => {
    if (veri === undefined) return;
    verilerYaz((onceki) => {
      const eski = onceki.get(anahtar);
      if ((veri === null && eski !== undefined) || JSON.stringify(eski) === JSON.stringify(veri)) return onceki;
      return new Map(onceki).set(anahtar, veri);
    });
  }, []);
  return { veriler, bildir };
}

export function BolumSecici({ akislar, acik, sec }: { akislar: readonly Akis[]; acik: Akis | null; sec: (anahtar: string | null) => void }) {
  const bolumler = [...akislar.map((a) => ({ anahtar: a.anahtar as string | null, ad: a.baslik, simge: a.simge })), { anahtar: null, ad: 'Sayılarım', simge: 'grid' as const }];
  return (
    <span className="tc-wg-ak-bolumler" role="group" aria-label="Bölümler">
      {bolumler.map((b) => {
        const basili = b.anahtar === (acik?.anahtar ?? null);
        return <button key={b.anahtar ?? SAYILAR} type="button" className="tc-wg-arac" aria-pressed={basili} aria-label={b.ad} title={b.ad} onClick={() => { sec(b.anahtar); }}><Simge ad={b.simge} boyut="k" />{basili && <span>{b.ad}</span>}</button>;
      })}
    </span>
  );
}

const yuzde = (n: number): string => `${n.toFixed(2)}%`;
// SVG yazının sığıp sığmadığını söylemez: rayın eni ve harfin payı stildekilerden kestirilir (rem).
const HARF_ENI = 0.47;
export const rayHarfi = (en: number, rem: number): number => Math.max(0, (en - Math.min(11 * rem, Math.max(6.5 * rem, en * 0.38)) - 3 * rem) / (HARF_ENI * rem));
// Kesik yazı yanlış okunur: sığmayan sözcük yazılmaz, numaranın yalnız son parçası bütün yazılır.
export function cubukYazisi({ yazi, no }: AkisCubugu, sigan: number): string | null {
  if (yazi.length <= sigan) return yazi === '' ? null : yazi;
  const son = `…${yazi.slice(yazi.lastIndexOf('-') + 1)}`;
  return no === true && son.length <= sigan ? son : null;
}
function Ray({ satir, veri, harf }: { satir: AkisSatiri; veri: AkisVerisi; harf: number }) {
  const yer = (an: number) => Math.max(0, Math.min(100, ((an - veri.bas) / (veri.son - veri.bas)) * 100));
  const cubuklar = satir.cubuklar.map((c) => ({ c, bas: yer(c.bas), en: yer(c.son) - yer(c.bas) })).filter((x) => x.en > 0);
  return (
    <svg className="tc-wg-ak-ray" aria-hidden="true" focusable="false">
      {cubuklar.map(({ c, bas, en }, i) => (
        <svg key={i} x={yuzde(bas)} width={yuzde(en)} height="100%" data-tur={c.tur}>
          <rect width="100%" height="100%" />
          {c.oran !== null && <rect className="tc-wg-ak-dolu" width={yuzde(c.oran)} height="100%" />}
        </svg>
      ))}
      <line x1={yuzde(yer(veri.simdi))} x2={yuzde(yer(veri.simdi))} y1="0" y2="100%" />
      {/* Yazılar "şimdi" çizgisinin üstündedir. */}
      {cubuklar.map(({ c, bas, en }, i) => { const yazi = cubukYazisi(c, (en / 100) * harf - 1); return yazi !== null && <text key={i} data-tur={c.tur} x={yuzde(bas)} dx="5" y="50%">{yazi}</text>; })}
    </svg>
  );
}

export function AkisSaatleri({ veri, gizli }: { veri: AkisVerisi; gizli?: boolean }) {
  return (
    <svg className="tc-wg-ak-saatler mono" aria-hidden="true" focusable="false" data-gizli={gizli || undefined}>
      {veri.isaretler.map((i) => <text key={i.an} x={yuzde(((i.an - veri.bas) / (veri.son - veri.bas)) * 100)} y="75%">{i.yazi}</text>)}
    </svg>
  );
}

const okumaHatasi = (okuma: KaynakDurumu | undefined): string | null => (okuma?.hata === true && okuma.saat > 0 ? `Yenilenemedi, son değer ${saatMetni(okuma.saat)}` : null);

export function AkisListesi({ akis, veri, okuma, secili, sec, harf }: {
  // harf: rayın bütün enine sığan harf sayısı.
  harf: number; akis: Akis; veri: AkisVerisi | null | undefined; okuma: KaynakDurumu | undefined; secili: string | undefined; sec: (anahtar: string | null) => void;
}) {
  const hata = okumaHatasi(okuma);
  return (
    <section className="tc-wg-akis" aria-label={akis.baslik} data-wg-blok="" data-wg-akar="">
      {!veri || veri.satirlar.length === 0 ? <p className="tc-wg-bos">{veri === undefined ? 'Okunuyor…' : veri === null ? 'Alınamadı. Bağlantı gelince kendiliğinden yenilenir.' : veri.bos}</p> : (
        <>
          <AkisSaatleri veri={veri} />
          <ul>
            {veri.satirlar.map((s) => (
              <li key={s.anahtar}>
                <button type="button" className="tc-wg-ak-satir" data-ton={s.ton} aria-pressed={s.anahtar === secili} title={`${s.ad}: ${s.baslik}`} onClick={() => { sec(s.anahtar === secili ? null : s.anahtar); }}>
                  <span><b>{s.ad}</b><small><Simge ad={s.simge} boyut="k" />{s.alt}</small></span>
                  <Ray satir={s} veri={veri} harf={harf} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {hata !== null && <p className="tc-wg-ms-eksik"><Simge ad="alert" boyut="k" />{hata}</p>}
    </section>
  );
}

// Basılan satır üst karta geçer. don yoksa kişinin iş kartı da yoktur, ilk satır onun yerindedir.
export function AkisKarti({ satir, don }: { satir: AkisSatiri; don: (() => void) | undefined }) {
  return (
    <section className="tc-wg-ms-kart" aria-label="Seçili satır" data-wg-blok="" data-ton={satir.ton}>
      <div className="tc-wg-ms-yuz">
        <div className="tc-wg-ms-orta" key={satir.anahtar}>
          <Halkasi simge={satir.simge} sayi={satir.sayi} oran={satir.oran} />
          <div>
            <p className="tc-wg-ms-etiket"><Simge ad={satir.simge} boyut="k" />{satir.ad}<span>{satir.alt}</span></p>
            <h3>{satir.baslik}</h3>
            {satir.not !== null && <p className="tc-wg-ms-not">{satir.not}</p>}
          </div>
        </div>
        <div className="tc-wg-ms-dugmeler">
          <Link className="tc-wg-ms-ana" to={satir.yol}>{satir.dugme}<Simge ad="forward" boyut="k" /></Link>
          {don !== undefined && <button type="button" className="tc-wg-ms-iki" onClick={don}><Simge ad="back" boyut="k" />İşe dön</button>}
        </div>
      </div>
    </section>
  );
}

export function AkisKucuk({ akis, veri, okuma }: { akis: Akis; veri: AkisVerisi | null | undefined; okuma: KaynakDurumu | undefined }) {
  const satir = veri?.satirlar[0];
  const kalan = (veri?.satirlar.length ?? 0) - 1;
  if (satir === undefined) {
    return <section className="tc-wg-ms-kucuk" aria-label={akis.baslik}><Halkasi simge={akis.simge} sayi={null} /><div><b>{veri === undefined ? 'Okunuyor…' : veri === null ? 'Alınamadı' : veri.bos}</b></div></section>;
  }
  return (
    <section className="tc-wg-ms-kucuk" aria-label={akis.baslik}>
      <Halkasi simge={satir.simge} sayi={satir.sayi} oran={satir.oran} />
      <div><b title={satir.baslik}>{satir.baslik}</b><small>{okumaHatasi(okuma) ?? `${satir.ad}, ${satir.alt}${kalan > 0 ? `, ${String(kalan)} satır daha` : ''}`}</small></div>
      <Link className="tc-wg-ms-ana" to={satir.yol} aria-label={`Aç: ${satir.baslik}`}>Aç</Link>
    </section>
  );
}
