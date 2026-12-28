import { useId, useState } from 'react';
import type { FasonMalzemeCevabi, FasonMalzemeKalemi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { ApiHatasi } from '../veri/api.ts';
import { Bant } from './Bant.tsx';
import { Dugme } from './Dugme.tsx';
import { sayiYaz } from './durum.ts';
import { Pencere } from './Pencere.tsx';
import './fason-malzemesi.css';

// 5464: ilk operasyonu fason olan işin malzemesi gönderirken stoktan düşülmemişse sunucu dönüşü yazmadan sorar (ONAY_GEREKLI, ayrıntı
// `fasonMalzemesi`). Dönüş yazan bütün ekranlar bu soruyu açar. Cevap kişinin gördüğü yer ve lotları taşır: yazılırken değiştiyse sunucu
// yeniden sorar. Seçim önceden işaretlenmez; ikisi de stoku değiştiren bir karardır.
export type SorulanMalzeme = FasonMalzemeKalemi['malzemeler'][number];
export type FasonMalzemeKararlari = Readonly<Record<string, FasonMalzemeCevabi['karar']>>;

export function fasonMalzemesiBilgisi(hata: unknown): FasonMalzemeKalemi[] | null {
  if (!(hata instanceof ApiHatasi) || hata.govde.kod !== 'ONAY_GEREKLI') return null;
  const l = (hata.govde as { ayrinti?: { fasonMalzemesi?: FasonMalzemeKalemi[] } }).ayrinti?.fasonMalzemesi;
  return Array.isArray(l) && l.length > 0 ? l : null;
}

export const malzemeAnahtari = (k: Pick<FasonMalzemeKalemi, 'satir'>, m: Pick<SorulanMalzeme, 'malzemeId'>): string => `${String(k.satir)}:${String(m.malzemeId)}`;

export const malzemeCevabi = (m: SorulanMalzeme, karar: FasonMalzemeCevabi['karar']): FasonMalzemeCevabi => ({
  malzemeId: m.malzemeId, karar,
  ...(karar === 'dussun' ? { satirlar: m.satirlar.map((s) => ({ konumId: s.konumId, partiId: s.partiId, kaliteDurumu: s.kaliteDurumu, miktar: s.miktar })) } : {}),
});
export const dusecekleriOnayla = (kalemler: readonly FasonMalzemeKalemi[]): FasonMalzemeCevabi[] => kalemler.flatMap((k) => k.malzemeler.map((m) => malzemeCevabi(m, 'dussun')));

// Yeniden sorulan malzemenin eski cevabı düşer, sorulmayanınki kalır.
const birlestir = (eski: readonly FasonMalzemeCevabi[] | undefined, kalemler: readonly FasonMalzemeKalemi[], kararlar: FasonMalzemeKararlari): FasonMalzemeCevabi[] => {
  const yeni = kalemler.flatMap((k) => k.malzemeler.flatMap((m) => { const karar = kararlar[malzemeAnahtari(k, m)]; return karar === undefined ? [] : [malzemeCevabi(m, karar)]; }));
  return [...(eski ?? []).filter((e) => !yeni.some((y) => y.malzemeId === Number(e.malzemeId))), ...yeni];
};

// Mal kabulde cevap dönüşün satırına, sonraki firmaya aktarımda gövdenin kendisine yazılır.
export function fasonMalzemesiniYanitla<G extends object>(govde: G, kalemler: readonly FasonMalzemeKalemi[], kararlar: FasonMalzemeKararlari): G {
  const { satirlar } = govde as Partial<MalKabulGovdesi>;
  if (satirlar === undefined) return { ...govde, malzemeler: birlestir((govde as { malzemeler?: FasonMalzemeCevabi[] }).malzemeler, kalemler, kararlar) };
  return {
    ...govde,
    satirlar: satirlar.map((s, i) => {
      const k = kalemler.filter((x) => x.satir === i);
      return s.fasonIsi === undefined || k.length === 0 ? s : { ...s, fasonIsi: { ...s.fasonIsi, malzemeler: birlestir(s.fasonIsi.malzemeler, k, kararlar) } };
    }),
  };
}

export const fasonMalzemesiYanitliMi = (govde: object): boolean => {
  const g = govde as Partial<MalKabulGovdesi> & { malzemeler?: unknown };
  return g.malzemeler !== undefined || (g.satirlar ?? []).some((s) => s.fasonIsi?.malzemeler !== undefined);
};

const miktarla = (miktar: string, birim: string | null): string => [sayiYaz(Number(miktar)), birim].filter(Boolean).join(' ');
const eksikVar = (m: SorulanMalzeme): boolean => Number(m.eksik) > 0;

// donuste: soru dönüş yazılırken soruldu; yazılmış dönüşün düzeltmesinde değil.
export function MalzemeYerleri({ m, donuste = false }: { m: SorulanMalzeme; donuste?: boolean }) {
  return (
    <>
      <ul className="tc-fason-malzemesi-yerler" aria-label="Düşülecek yerler">
        {m.satirlar.map((s) => (
          <li key={`${String(s.konumId)}:${String(s.partiId ?? '')}:${s.kaliteDurumu}`}>
            <span>{[s.konum, s.parti, s.kaliteDurumu === 'sartli' ? 'şartlı' : null].filter(Boolean).join(' · ')}</span><strong>{miktarla(s.miktar, m.birim)}</strong>
          </li>
        ))}
      </ul>
      {eksikVar(m) && <p className="tc-fason-malzemesi-eksik">{miktarla(m.eksik, m.birim)} stokta bulunamadı, bu kısım düşülmez.{donuste ? ' Dönüş yine kaydedilir.' : ''}</p>}
    </>
  );
}

const DEGISTI = 'Stok bu arada değişti';
function Malzeme({ m, karar, yenilendi, sec }: { m: SorulanMalzeme; karar: FasonMalzemeCevabi['karar'] | undefined; yenilendi: boolean; sec: (k: FasonMalzemeCevabi['karar']) => void }) {
  const ad = useId();
  return (
    <fieldset>
      <legend>{[m.kod, m.ad].filter(Boolean).join(' · ')}, {miktarla(m.gereken, m.birim)}</legend>
      {yenilendi && <Bant ton="uyari">{DEGISTI}; yerleri yeniden kontrol edip seçin.</Bant>}
      <label><input type="radio" name={ad} checked={karar === 'dussun'} onChange={() => { sec('dussun'); }} /><span><strong>Şimdi stoktan düşülsün</strong></span></label>
      <MalzemeYerleri m={m} donuste />
      <label><input type="radio" name={ad} checked={karar === 'dusuldu'} onChange={() => { sec('dusuldu'); }} /><span><strong>Zaten düşülmüş</strong><small>Elle ya da başka kayıtla düşüldü; malzeme stoğu değişmez.</small></span></label>
    </fieldset>
  );
}

// yenilenen: cevabı verilmişken yeniden sorulan malzemeler.
export function FasonMalzemesiSorulari({ kalemler, kararlar, yenilenen, sec }: {
  kalemler: readonly FasonMalzemeKalemi[]; kararlar: FasonMalzemeKararlari; yenilenen?: ReadonlySet<string>; sec: (anahtar: string, karar: FasonMalzemeCevabi['karar']) => void;
}) {
  return (
    <ul className="tc-fason-malzemesi">
      {kalemler.map((k) => (
        <li key={`${String(k.satir)}:${String(k.isEmriId)}`}>
          <p><strong>{k.emirNo} OP {k.opNo}</strong>{k.adet === null ? null : `, dönen ${String(k.adet)} adet`}</p>
          {k.malzemeler.map((m) => { const a = malzemeAnahtari(k, m); return <Malzeme key={a} m={m} karar={kararlar[a]} yenilendi={yenilenen?.has(a) === true} sec={(karar) => { sec(a, karar); }} />; })}
        </li>
      ))}
    </ul>
  );
}

export const secilmemisMalzeme = (kalemler: readonly FasonMalzemeKalemi[], kararlar: FasonMalzemeKararlari): number =>
  kalemler.reduce((t, k) => t + k.malzemeler.filter((m) => kararlar[malzemeAnahtari(k, m)] === undefined).length, 0);
// Pencerenin kaymayan alt bölümünde durur: soru uzun olsa da düğmenin neden kapalı olduğu ekrandadır.
export function MalzemeSecimiNedeni({ id, sayi }: { id?: string; sayi: number }) {
  return sayi === 0 ? null : <p id={id} className="tc-fason-malzemesi-neden" role="status">Kaydetmek için {sayi} malzemede seçim yapın.</p>;
}

function Sorular({ kalemler, yazilan, yenilendi = false, yukleniyor, onayla, vazgec }: { kalemler: readonly FasonMalzemeKalemi[]; yazilan?: string | undefined; yenilendi?: boolean; yukleniyor: boolean; onayla: (k: FasonMalzemeKararlari) => void; vazgec: () => void }) {
  const [kararlar, setKararlar] = useState<FasonMalzemeKararlari>({});
  const neden = useId();
  const sayi = secilmemisMalzeme(kalemler, kararlar), eksik = sayi > 0;
  return (
    <Pencere acik kapat={vazgec} baslik="Malzeme stoktan düşülsün mü?"
      alt={(
        <>
          <MalzemeSecimiNedeni id={neden} sayi={sayi} />
          <Dugme onClick={vazgec} disabled={yukleniyor} data-ilk-odak>Vazgeç</Dugme>
          <Dugme tur="birincil" onClick={() => { onayla(kararlar); }} yukleniyor={yukleniyor} disabled={eksik} {...(eksik ? { 'aria-describedby': neden } : {})}>Dönüşü kaydet</Dugme>
        </>
      )}>
      {yenilendi && <Bant ton="uyari" baslik={DEGISTI}>Dönüş kaydedilmedi. Yalnız yeri değişen malzeme yeniden soruluyor; yerleri kontrol edip seçin.</Bant>}
      {yazilan === undefined ? null : <p className="tc-fason-malzemesi-not">{yazilan} Dönüş henüz kaydedilmedi.</p>}
      <p className="tc-fason-malzemesi-not">Bu işin malzemesinin stoktan düşüldüğüne dair kayıt yok.</p>
      <FasonMalzemesiSorulari kalemler={kalemler} kararlar={kararlar} sec={(a, karar) => { setKararlar((e) => ({ ...e, [a]: karar })); }} />
    </Pencere>
  );
}

// Soru yenilendiğinde (stok araya girip değişti) seçimler boştan başlar: kişi yeni yerleri görerek seçer.
export function FasonMalzemesiPenceresi({ kalemler, ...o }: { kalemler: readonly FasonMalzemeKalemi[] | null; yazilan?: string | undefined; yenilendi?: boolean; yukleniyor: boolean; onayla: (k: FasonMalzemeKararlari) => void; vazgec: () => void }) {
  return kalemler === null ? null : <Sorular key={JSON.stringify(kalemler)} kalemler={kalemler} {...o} />;
}
