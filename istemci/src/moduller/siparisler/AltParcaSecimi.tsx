import { kalemAltParcaKarari, type AltParcaKarari, type AltParcaSecimi, type KalemKarari } from '#paylasilan/alt-parca-karari.ts';
import type { SiparisAcilisiCevabi, SiparisAcilisiGovdesi, SiparisAcilisiSatiri } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import { EMIR_TURU_ADLARI } from '#paylasilan/sozlesme/emir-turleri.ts';
import { Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import './siparisler.css';

// 5666: açılacak emirlerin rotalı alt parçaları; kişi her parçaya "bu emirde üret" ya da "stoktan" der. Karar sunucuyla aynı kuraldan çıkar
// (paylasilan/alt-parca-karari.ts): bir seçim değişince altındaki parçalar ve sonraki kalemlere kalan stok da değişir.
type AltParcaliCevap = Pick<SiparisAcilisiCevabi, 'satirlar' | 'altParcaStogu'>;
export type AltParcaSecimleri = ReadonlyMap<string, AltParcaSecimi>;
const emirAnahtari = (s: SiparisAcilisiSatiri): string => `${String(s.kalemId)}/${String(s.partiId ?? 0)}`;
const anahtar = (s: SiparisAcilisiSatiri, malzemeNo: number): string => `${emirAnahtari(s)}/${String(malzemeNo)}`;

export const altParcalilar = (satirlar: readonly SiparisAcilisiSatiri[]): SiparisAcilisiSatiri[] => satirlar.filter((s) => (s.altParcalar?.dugumler.length ?? 0) > 0 && s.adet !== null);

export interface EmirKarari { satir: SiparisAcilisiSatiri; karar: KalemKarari }
export function altParcaKararlari(c: AltParcaliCevap, secimler: AltParcaSecimleri): EmirKarari[] {
  const serbest = new Map((c.altParcaStogu ?? []).map((x) => [x.malzemeNo, x.serbest]));
  return altParcalilar(c.satirlar).map((satir) => {
    const dugumler = satir.altParcalar!.dugumler;
    const kendi = new Map(dugumler.flatMap((d) => { const x = secimler.get(anahtar(satir, d.malzemeNo)); return x === undefined ? [] : [[d.malzemeNo, x] as const]; }));
    return { satir, karar: kalemAltParcaKarari(dugumler, satir.adet!, serbest, kendi) };
  });
}

// Yalnız kişinin dokunduğu parça gider; ötekini sunucu açılış anındaki stokla yeniden hesaplar.
export function secimGovdesi(c: AltParcaliCevap | undefined, secimler: AltParcaSecimleri): Pick<SiparisAcilisiGovdesi, 'altParcaSecimleri'> {
  const l = c === undefined ? [] : altParcalilar(c.satirlar).flatMap((s) => [...new Set(s.altParcalar!.dugumler.map((d) => d.malzemeNo))].flatMap((malzemeNo) => {
    const secim = secimler.get(anahtar(s, malzemeNo));
    return secim === undefined ? [] : [{ kalemId: s.kalemId, partiId: s.partiId, malzemeNo, secim }];
  }));
  return l.length === 0 ? {} : { altParcaSecimleri: l };
}

// Engelli parça stoktan karşılanırsa ötekiler yine bu emirde üretilebilir; üretilecek başka parça yoksa söylenecek yol da yoktur.
const cikisYolu = (k: KalemKarari): string => {
  const engelli = new Set(k.engeller.map((x) => x.malzemeNo));
  if (!k.parcalar.some((p) => p.uretilmez && !engelli.has(p.malzemeNo))) return '';
  return ` ${engelli.size > 1 ? 'Bu parçaları' : 'Bu parçayı'} "Stoktan" yaparsanız ötekiler bu emirde üretilir.`;
};

const sayi = (n: number): string => n.toLocaleString('tr-TR', { maximumFractionDigits: 3 });

export function AltParcaBolumu({ cevap, secimler, degistir, kilitli }: {
  cevap: AltParcaliCevap; secimler: AltParcaSecimleri; degistir: (s: AltParcaSecimleri) => void; kilitli: boolean;
}) {
  const kararlar = altParcaKararlari(cevap, secimler);
  const acilamayan = cevap.satirlar.filter((s) => s.altParcalar?.ileti != null);
  if (kararlar.length === 0 && acilamayan.length === 0) return null;
  const kartlar = new Map((cevap.altParcaStogu ?? []).map((x) => [x.malzemeNo, x]));
  const adi = (no: number): string => kartlar.get(no)?.kod ?? `Kart ${String(no)}`;
  return (
    <section className="tc-sp-altparca" aria-label="Alt parçalar">
      <div>
        <b>Alt parçalar</b>
        <p className="tc-sp-soluk">Serbest stok yetiyorsa stoktan, yetmiyorsa bu emirde üretilir. İsterseniz değiştirin. Alt parçasını da üreten emir sonradan elle bölünmez, birleştirilmez ve bir kısmı fasona gönderilmez.</p>
      </div>
      {acilamayan.map((s) => (
        <p key={emirAnahtari(s)} className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status">{`Kalem ${String(s.kalemSira)}: alt parçalar emre eklenemez (${s.altParcalar!.ileti!}). Emir yalnız ürünün kendi adımlarıyla açılır.`}</p>
      ))}
      {kararlar.map(({ satir, karar }) => {
        const baslik = `Kalem ${String(satir.kalemSira)} · ${satir.malzemeKodu ?? `Kart ${String(satir.malzemeNo)}`} · ${sayi(satir.adet!)} adet${satir.partiId === null ? '' : ` · ${EMIR_TURU_ADLARI[satir.emirTuru]}`}`;
        return (
          <div key={emirAnahtari(satir)} className="tc-sp-altparca-emir">
            <span className="tc-sp-altparca-baslik">{baslik}</span>
            <Tablo
              etiket={`${baslik} alt parçaları`}
              sutunlar={sutunlar(satir, karar, kartlar, kilitli, (no, secim) => { degistir(new Map(secimler).set(anahtar(satir, no), secim)); })}
              satirlar={karar.parcalar}
              satirAnahtari={(p) => p.malzemeNo}
              bosMesaj="Alt parça yok."
            />
            {karar.engeller.length > 0 && (
              <p className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status">
                {`${karar.engeller.map((x) => `${adi(x.malzemeNo)}: ${x.engel}`).join('; ')}. Bu emir yalnız ürünün kendi adımlarıyla açılır, alt parçaları stoktan beklenir.${cikisYolu(karar)}`}
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}

function sutunlar(
  satir: SiparisAcilisiSatiri, karar: KalemKarari, kartlar: ReadonlyMap<number, NonNullable<SiparisAcilisiCevabi['altParcaStogu']>[number]>, kilitli: boolean,
  sec: (malzemeNo: number, secim: AltParcaSecimi) => void,
): Sutun<AltParcaKarari>[] {
  const adi = (p: AltParcaKarari): string => kartlar.get(p.malzemeNo)?.kod ?? `Kart ${String(p.malzemeNo)}`;
  return [
    {
      anahtar: 'parca', baslik: 'Parça', sirala: false, hucre: (p) => (
        <span className="tc-sp-altparca-ad" data-kat={Math.min(p.katman, 4)}>
          <span className="tc-sp-mono">{adi(p)}</span>
          {kartlar.get(p.malzemeNo)?.ad != null && <span className="tc-sp-soluk">{kartlar.get(p.malzemeNo)!.ad}</span>}
        </span>
      ),
    },
    { anahtar: 'gereken', baslik: 'Gereken', hizala: 'sag', kirilmaz: true, sirala: false, hucre: (p) => (p.gereken === 0 ? '—' : sayi(p.gereken)) },
    {
      anahtar: 'serbest', baslik: 'Serbest stok', hizala: 'sag', sirala: false, hucre: (p) => {
        const bekleyen = kartlar.get(p.malzemeNo)?.bekleyen ?? 0;
        return (
          <span className="tc-sp-takvim-hucre">
            <span>{sayi(p.serbest)}</span>
            {bekleyen > 0 && <span className="tc-sp-soluk">{`öteki işler ${sayi(bekleyen)} bekliyor`}</span>}
          </span>
        );
      },
    },
    {
      anahtar: 'karsilama', baslik: 'Karşılama', sirala: false, kartTamSatir: true, hucre: (p) => (p.gereken === 0
        ? <span className="tc-sp-soluk">Üst parçası stoktan, gerekmiyor</span>
        : (
          <span className="tc-sp-altparca-secim">
            <select
              className="tc-alan-kutu" aria-label={`Kalem ${String(satir.kalemSira)} ${adi(p)} karşılama`} value={p.secim} disabled={kilitli}
              onChange={(e) => { sec(p.malzemeNo, e.target.value === 'stok' ? 'stok' : 'uret'); }}
            >
              <option value="uret">Bu emirde üret</option>
              <option value="stok">Stoktan</option>
            </select>
            {p.uretilmez && <Rozet ton="uyari">{karar.engeller.some((x) => x.malzemeNo === p.malzemeNo) ? 'Emre giremez' : 'Üretilmeyecek'}</Rozet>}
            {p.eksik > 0 && <Rozet ton="uyari">{`${sayi(p.eksik)} eksik`}</Rozet>}
          </span>
        )),
    },
  ];
}

// Onay ya da açılış geçti, uyarısı var: bildirim kısa durur, pencere sonuçları kişi kapatana kadar gösterir.
export function AcilisUyarilari({ baslik, uyarilar }: { baslik: string; uyarilar: readonly string[] }) {
  return (
    <div className="tc-sp-yigin">
      <p className="tc-sp-bildirim tc-sp-bildirim-tamam" role="status"><strong>{baslik}</strong></p>
      <div className="tc-sp-bildirim tc-sp-bildirim-uyari">
        <strong>Bakmanız gerekenler</strong>
        <ul className="tc-sp-bildirim-liste">{uyarilar.map((u) => <li key={u}>{u}</li>)}</ul>
      </div>
    </div>
  );
}
