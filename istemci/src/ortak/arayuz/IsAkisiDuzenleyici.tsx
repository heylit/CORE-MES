import { useId, useMemo, useState } from 'react';
import type { IsAkisiTanimi } from '#paylasilan/sozlesme/ayarlar.ts';
import { IS_AKISLARI, adimAdaylari, adimKur, akislariKur, tanimaCevir, type AdimAdayi, type IsAkisi } from '../rota/is-akislari.ts';
import { hataIletisi } from '../veri/api.ts';
import { useIsAkislariDegistir, useIsAkislariDurumu } from '../veri/is-akislari.ts';
import { Girdi } from './Alan.tsx';
import { DurumKutusu } from './DurumKutusu.tsx';
import { Dugme } from './Dugme.tsx';
import { Simge } from './Simge.tsx';

const EN_COK_AKIS = 12;
const EN_COK_ADIM = 12;
const ARAMA_SINIRI = 8;

const tasi = <T,>(liste: readonly T[], i: number, yon: -1 | 1): T[] => {
  const j = i + yon;
  if (j < 0 || j >= liste.length) return [...liste];
  const yeni = [...liste];
  [yeni[i], yeni[j]] = [yeni[j] as T, yeni[i] as T];
  return yeni;
};

const aramaMetni = (s: string): string => s.toLocaleLowerCase('tr');

// Kaydetmeden önce ekranda söylenen eksik ve eksiğin akışı (ekran oraya götürür); sunucu aynısını yine denetler.
export function taslakHatasi(akislar: readonly IsAkisi[]): { ileti: string; anahtar: string; adim?: number } | null {
  const adlar = new Set<string>();
  for (const a of akislar) {
    const ad = a.ad.trim();
    if (ad === '') return { ileti: 'Her akışın bir adı olmalı.', anahtar: a.anahtar };
    if (adlar.has(aramaMetni(ad))) return { ileti: `"${ad}" adında iki akış var.`, anahtar: a.anahtar };
    adlar.add(aramaMetni(ad));
    if (a.adimlar.length < 2) return { ileti: `"${ad}" akışında en az iki sayfa olmalı.`, anahtar: a.anahtar };
    const adsiz = a.adimlar.findIndex((d) => d.ad.trim() === '');
    if (adsiz >= 0) return { ileti: `"${ad}" akışında ${String(adsiz + 1)}. sayfanın adı boş.`, anahtar: a.anahtar, adim: adsiz };
  }
  return null;
}

const ayniTanim = (a: readonly IsAkisi[], b: readonly IsAkisi[]): boolean => JSON.stringify(tanimaCevir(a)) === JSON.stringify(tanimaCevir(b));
const adKimligi = (anahtar: string): string => `akis-ad-${anahtar}`;
const adimAdKimligi = (anahtar: string, sira: number): string => `akis-ad-${anahtar}-${String(sira)}`;

// Akış haritası düzenleme kipi (3874 a): yönetici akışları yerinde düzenler; liste bütün kaydedilir. Görünürlük değişmez:
// kişi yine yalnız açabildiği sayfaları görür.
export function IsAkisiDuzenleyici({ kapat }: { kapat: (kaydedildi: boolean) => void }) {
  const durum = useIsAkislariDurumu();
  if (durum.hata) return <DurumKutusu durum="hata" mesaj="Akışlar okunamadı." />;
  if (!durum.hazir) return <DurumKutusu durum="yukleniyor" />;
  return <Duzenleyici tanim={durum.tanim} kapat={kapat} />;
}

function Duzenleyici({ tanim, kapat }: { tanim: IsAkisiTanimi[] | null; kapat: (kaydedildi: boolean) => void }) {
  const [taslak, taslakYaz] = useState<readonly IsAkisi[]>(() => akislariKur(tanim));
  const [ekleyen, ekleyenYaz] = useState<string | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const degistir = useIsAkislariDegistir();
  const adaylar = useMemo(() => adimAdaylari(), []);

  const akisYaz = (anahtar: string, f: (a: IsAkisi) => IsAkisi) => { taslakYaz((o) => o.map((a) => (a.anahtar === anahtar ? f(a) : a))); };
  const gonder = (akislar: IsAkisiTanimi[] | null) => {
    hataYaz(null);
    degistir.mutate({ akislar, beklenen: tanim }, {
      onSuccess: () => { kapat(true); },
      onError: (e) => { hataYaz(hataIletisi(e, 'Akışlar kaydedilemedi.')); },
    });
  };
  const kaydet = () => {
    const eksik = taslakHatasi(taslak);
    if (eksik !== null) {
      hataYaz(eksik.ileti);
      const girdi = document.getElementById(eksik.adim === undefined ? adKimligi(eksik.anahtar) : adimAdKimligi(eksik.anahtar, eksik.adim));
      girdi?.scrollIntoView?.({ block: 'center' });
      girdi?.focus({ preventScroll: true });
      return;
    }
    // Varsayılana dönülüp dokunulmadıysa tanım silinir (kod güncellenince harita da güncellenir).
    gonder(ayniTanim(taslak, IS_AKISLARI) ? null : tanimaCevir(taslak).map((a) => ({ ...a, ad: a.ad.trim(), adimlar: a.adimlar.map((d) => ({ ...d, ad: d.ad.trim() })) })));
  };
  const yeniAkis = () => {
    const anahtar = `akis-${Date.now().toString(36)}`;
    taslakYaz((o) => [...o, { anahtar, ad: 'Yeni akış', simge: 'layers', adimlar: [] }]);
    ekleyenYaz(anahtar);
  };

  return (
    <div className="tc-akis-haritasi" data-duzenleniyor="">
      <div className="tc-akis-duzen-serit" role="region" aria-label="Düzenleme">
        <p><strong>Düzenleme kipi.</strong> <span className="tc-akis-duzen-aciklama">Kaydedince herkesin haritası değişir; kişi yine yalnız açabildiği sayfaları görür.</span></p>
        <div className="tc-akis-duzen-eylemler">
          <Dugme simge="plus" onClick={yeniAkis} disabled={taslak.length >= EN_COK_AKIS}>Yeni akış</Dugme>
          {/* Yalnız taslağı değiştirir; yazmak Kaydet'in işidir. */}
          <Dugme simge="rotate" onClick={() => { hataYaz(null); ekleyenYaz(null); taslakYaz(IS_AKISLARI); }} disabled={degistir.isPending || ayniTanim(taslak, IS_AKISLARI)}>Varsayılana dön</Dugme>
          <Dugme onClick={() => { kapat(false); }} disabled={degistir.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" onClick={kaydet} yukleniyor={degistir.isPending}>Kaydet</Dugme>
        </div>
        {hata !== null && <p className="tc-akis-duzen-hata" role="alert">{hata}</p>}
      </div>
      {taslak.map((a, i) => (
        <section key={a.anahtar} className="tc-akis-harita-akis tc-akis-duzen-akis" aria-label={`${a.ad || 'Adsız'} akışı`}>
          <div className="tc-akis-duzen-bas">
            <Simge ad={a.simge} />
            <input
              id={adKimligi(a.anahtar)} className="tc-alan-kutu tc-akis-duzen-ad" aria-label="Akış adı" value={a.ad} maxLength={40}
              onChange={(e) => { const ad = e.target.value; akisYaz(a.anahtar, (x) => ({ ...x, ad })); }}
            />
            <Dugme className="tc-akis-duzen-mini" simge="up" aria-label="Akışı yukarı al" disabled={i === 0} onClick={() => { taslakYaz((o) => tasi(o, i, -1)); }} />
            <Dugme className="tc-akis-duzen-mini" simge="down" aria-label="Akışı aşağı al" disabled={i === taslak.length - 1} onClick={() => { taslakYaz((o) => tasi(o, i, 1)); }} />
            <Dugme className="tc-akis-duzen-cikar" simge="trash" onClick={() => { taslakYaz((o) => o.filter((x) => x.anahtar !== a.anahtar)); }}>Akışı sil</Dugme>
          </div>
          <ol className="tc-akis-harita-adimlar">
            {a.adimlar.map((d, j) => (
              <li key={d.yol} className="tc-akis-harita-adim">
                <div className="tc-akis-duzen-adim">
                  <span className="tc-akis-harita-ust"><span className="mono">{j + 1}</span><Simge ad={d.simge} /></span>
                  {/* Eklenen sayfanın haritadaki adı sonradan da değişir; boş ad kaydetmede yakalanır. */}
                  <input
                    id={adimAdKimligi(a.anahtar, j)} className="tc-alan-kutu tc-akis-duzen-adim-ad" aria-label={`${String(j + 1)}. sayfanın haritadaki adı`}
                    value={d.ad} maxLength={30} title={d.ad}
                    onChange={(e) => { const ad = e.target.value; akisYaz(a.anahtar, (x) => ({ ...x, adimlar: x.adimlar.map((y, k) => (k === j ? { ...y, ad } : y)) })); }}
                  />
                  <span className="tc-akis-duzen-adim-eylem">
                    <Dugme className="tc-akis-duzen-mini" simge="chev-left" aria-label={`${d.ad}: öne al`} disabled={j === 0}
                      onClick={() => { akisYaz(a.anahtar, (x) => ({ ...x, adimlar: tasi(x.adimlar, j, -1) })); }} />
                    <Dugme className="tc-akis-duzen-mini" simge="chev-right" aria-label={`${d.ad}: sona al`} disabled={j === a.adimlar.length - 1}
                      onClick={() => { akisYaz(a.anahtar, (x) => ({ ...x, adimlar: tasi(x.adimlar, j, 1) })); }} />
                    <Dugme className="tc-akis-duzen-mini tc-akis-duzen-cikar" simge="trash" aria-label={`${d.ad}: çıkar`}
                      onClick={() => { akisYaz(a.anahtar, (x) => ({ ...x, adimlar: x.adimlar.filter((y) => y.yol !== d.yol) })); }} />
                  </span>
                </div>
              </li>
            ))}
            {a.adimlar.length < EN_COK_ADIM && ekleyen !== a.anahtar && (
              <li className="tc-akis-harita-adim">
                <button type="button" className="tc-akis-duzen-ekle" onClick={() => { ekleyenYaz(a.anahtar); }}>
                  <Simge ad="plus" /><span>Sayfa ekle</span>
                </button>
              </li>
            )}
          </ol>
          {ekleyen === a.anahtar && (
            <SayfaEkle
              adaylar={adaylar.filter((x) => !a.adimlar.some((d) => d.yol === x.yol))}
              vazgec={() => { ekleyenYaz(null); }}
              ekle={(x, ad) => {
                akisYaz(a.anahtar, (o) => ({ ...o, adimlar: [...o.adimlar, adimKur({ yol: x.yol, ad, simge: x.simge })] }));
                ekleyenYaz(null);
              }}
            />
          )}
        </section>
      ))}
    </div>
  );
}

function SayfaEkle({ adaylar, ekle, vazgec }: { adaylar: readonly AdimAdayi[]; ekle: (aday: AdimAdayi, ad: string) => void; vazgec: () => void }) {
  const [arama, aramaYaz] = useState('');
  const [secili, seciliYaz] = useState<AdimAdayi | null>(null);
  const [ad, adYaz] = useState('');
  const listeKimligi = useId();
  const bulunan = useMemo(() => {
    const a = aramaMetni(arama.trim());
    return (a === '' ? adaylar : adaylar.filter((x) => aramaMetni(`${x.baslik} ${x.yer}`).includes(a))).slice(0, ARAMA_SINIRI);
  }, [arama, adaylar]);
  return (
    <div className="tc-akis-duzen-secici" role="group" aria-label="Sayfa ekle">
      <Girdi etiket="Sayfa ara" value={arama} autoFocus onChange={(e) => { aramaYaz(e.target.value); }} aria-controls={listeKimligi} />
      <ul id={listeKimligi} className="tc-akis-duzen-adaylar" aria-label="Bulunan sayfalar">
        {bulunan.length === 0 && <li className="tc-akis-harita-bilgi">Bu adla sayfa yok</li>}
        {bulunan.map((x) => (
          <li key={x.yol}>
            <button type="button" aria-pressed={secili?.yol === x.yol} onClick={() => { seciliYaz(x); adYaz(x.baslik.slice(0, 30)); }}>
              <Simge ad={x.simge} /><span>{x.baslik}</span><small>{x.yer}</small>
            </button>
          </li>
        ))}
      </ul>
      {secili !== null && <Girdi etiket="Haritada görünecek ad" value={ad} maxLength={30} onChange={(e) => { adYaz(e.target.value); }} />}
      <div className="tc-akis-duzen-eylemler">
        <Dugme onClick={vazgec}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="plus" disabled={secili === null || ad.trim() === ''} onClick={() => { if (secili !== null) ekle(secili, ad.trim()); }}>Ekle</Dugme>
      </div>
    </div>
  );
}
