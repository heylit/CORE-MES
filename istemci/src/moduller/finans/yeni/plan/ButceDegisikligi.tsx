import { useState, type ReactNode } from 'react';
import type { ButceGiderKalemi } from '#paylasilan/sozlesme/finans.ts';
import type { YilButcesiTuru } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { Dugme, Girdi, Pencere, Secim } from '../../../../ortak/arayuz/index.ts';
import { YOK } from '../bicim.ts';
import { AYLAR, birimNosu, birimTutarlari, GENEL, GIDER_KALEMLERI, hucreAnahtari, kalemAdi, kullanilaninAltinda, tutarMetni, tutarOku, uzunAy, type ButceFarki, type Hucre } from './yil-butcesi.ts';

// Onaylı bütçe geçerli kalırken üstüne açılan sürüm: açma penceresi ve onaylı bütçeden farkı.
type DegisiklikTuru = Exclude<YilButcesiTuru, 'ilk'>;
export const TUR: Record<DegisiklikTuru, { ad: string; ipucu: string }> = {
  revizyon: { ad: 'Ara dönem revizyonu', ipucu: 'Bütün tutarlar değişebilir.' },
  aktarim: { ad: 'Kalemler arası aktarım', ipucu: 'Tutar bir kalemden ötekine taşınır; her ayın toplamı aynı kalır.' },
  ek_odenek: { ad: 'Ek ödenek', ipucu: 'Gider ve yatırım tutarları yalnız artar, gelir değişmez.' },
};
export const degisiklikKapsami = (tur: DegisiklikTuru, baslangicAyi: number): string => `${TUR[tur].ad}, ${uzunAy(baslangicAyi)} ayından itibaren`;
export function DegisiklikPenceresi({ yil, enErken, bekliyor, kapat, ac }: { yil: number; enErken: number; bekliyor: boolean; kapat: () => void; ac: (tur: DegisiklikTuru, baslangicAyi: number) => void }) {
  const [tur, turYaz] = useState<DegisiklikTuru>('revizyon');
  const [ay, ayYaz] = useState(enErken);
  return (
    <Pencere acik kapat={kapat} baslik={`${yil} bütçesi değiştirilsin mi?`} alt={<><Dugme onClick={kapat} disabled={bekliyor}>Vazgeç</Dugme><Dugme tur="birincil" yukleniyor={bekliyor} onClick={() => ac(tur, ay)}>Yeni sürüm aç</Dugme></>}>
      <div className="tc-fc">
        <Secim etiket="Ne yapılacak" value={tur} ipucu={TUR[tur].ipucu} onChange={(e) => turYaz(e.target.value as DegisiklikTuru)} secenekler={Object.entries(TUR).map(([deger, t]) => ({ deger, baslik: t.ad }))} />
        <Secim etiket="Hangi aydan itibaren" value={String(ay)} ipucu="Önceki ayların tutarı değişmez." onChange={(e) => ayYaz(Number(e.target.value))} secenekler={AYLAR.filter((a) => a >= enErken).map((a) => ({ deger: String(a), baslik: uzunAy(a) }))} />
        <p>Onaylı tutarlar yeni sürüme kopyalanır. Yeni sürüm onaylanana kadar bugünkü bütçe geçerli kalır.</p>
      </div>
    </Pencere>
  );
}

// Kapatılmış departmandan aktarılır, ona aktarılmaz.
export interface Aktarma { kaynak: { birimNo: number | null; kalem: ButceGiderKalemi }; hedef: { birimNo: number | null; kalem: ButceGiderKalemi }; tutar: number; aylar: number[] }
export function AktarPenceresi({ hucreler, birimler, ilkAy, bekliyor, kapat, aktar }: {
  hucreler: readonly Hucre[]; birimler: readonly { no: number; ad: string; kapali: boolean }[]; ilkAy: number; bekliyor: boolean; kapat: () => void; aktar: (a: Aktarma) => void;
}) {
  const [kaynakBirim, kaynakBirimYaz] = useState(GENEL), [hedefBirim, hedefBirimYaz] = useState(GENEL);
  const [kaynakKalem, kaynakKalemYaz] = useState<ButceGiderKalemi | ''>(''), [hedefKalem, hedefKalemYaz] = useState<ButceGiderKalemi | ''>('');
  const [bas, basYaz] = useState(ilkAy), [bit, bitYaz] = useState(12);
  const [metin, metinYaz] = useState('');
  const aylar = AYLAR.filter((a) => a >= bas && a <= bit);
  const tutarlar = birimTutarlari(hucreler, kaynakBirim);
  const bakiye = kaynakKalem === '' ? null : aylar.reduce((t, a) => t + Math.round((tutarlar.get(hucreAnahtari(kaynakKalem, a)) ?? 0) * 100), 0) / 100;
  const tutar = tutarOku(metin);
  const ayni = kaynakKalem !== '' && kaynakKalem === hedefKalem && kaynakBirim === hedefBirim;
  const yetmez = typeof tutar === 'number' && bakiye !== null && tutar > bakiye;
  const hata = tutar === undefined ? 'Örnek: 12.500,50' : yetmez ? `Bu aylarda ${para(bakiye)} bütçe var.` : undefined;
  const hazir = kaynakKalem !== '' && hedefKalem !== '' && !ayni && typeof tutar === 'number' && tutar > 0 && !yetmez;
  const birimSecenekleri = (kapaliDahil: boolean) => [{ deger: GENEL, baslik: 'Şirket geneli' }, ...birimler.filter((b) => kapaliDahil || !b.kapali).map((b) => ({ deger: String(b.no), baslik: b.ad }))];
  const kalemler = [{ deger: '', baslik: 'Seçin' }, ...GIDER_KALEMLERI.map(([deger, baslik]) => ({ deger, baslik }))];
  const aySecenekleri = (ilk: number) => AYLAR.filter((a) => a >= ilk).map((a) => ({ deger: String(a), baslik: uzunAy(a) }));
  return (
    <Pencere
      acik kapat={kapat} baslik="Bütçe aktar"
      alt={<><Dugme onClick={kapat} disabled={bekliyor}>Vazgeç</Dugme><Dugme tur="birincil" yukleniyor={bekliyor} disabled={!hazir} onClick={() => { if (kaynakKalem !== '' && hedefKalem !== '' && typeof tutar === 'number') aktar({ kaynak: { birimNo: birimNosu(kaynakBirim), kalem: kaynakKalem }, hedef: { birimNo: birimNosu(hedefBirim), kalem: hedefKalem }, tutar, aylar }); }}>Aktar</Dugme></>}
    >
      <div className="tc-fc tc-fc-yb-aktar">
        <Secim etiket="Nereden, birim" value={kaynakBirim} onChange={(e) => kaynakBirimYaz(e.target.value)} secenekler={birimSecenekleri(true)} />
        <Secim etiket="Nereden, kalem" value={kaynakKalem} onChange={(e) => kaynakKalemYaz(e.target.value as ButceGiderKalemi | '')} secenekler={kalemler} />
        <Secim etiket="Nereye, birim" value={hedefBirim} onChange={(e) => hedefBirimYaz(e.target.value)} secenekler={birimSecenekleri(false)} />
        <Secim etiket="Nereye, kalem" value={hedefKalem} {...(ayni ? { hata: 'Aynı birim ve kaleme aktarılmaz.' } : {})} onChange={(e) => hedefKalemYaz(e.target.value as ButceGiderKalemi | '')} secenekler={kalemler} />
        <Secim etiket="İlk ay" value={String(bas)} onChange={(e) => { const a = Number(e.target.value); basYaz(a); if (bit < a) bitYaz(a); }} secenekler={aySecenekleri(ilkAy)} />
        <Secim etiket="Son ay" value={String(bit)} onChange={(e) => bitYaz(Number(e.target.value))} secenekler={aySecenekleri(bas)} />
        <Girdi etiket="Toplam tutar" inputMode="decimal" autoComplete="off" value={metin} {...(hata === undefined ? { ipucu: bakiye === null ? 'TL' : `Bu aylarda ${para(bakiye)} bütçe var; aylara bu oranda bölünür.` } : { hata })} onChange={(e) => metinYaz(e.target.value)} />
      </div>
    </Pencere>
  );
}

// Kuruşlu fark yuvarlanıp sıfır görünmesin.
const para = (t: number | null): string => (t === null ? YOK : `₺${tutarMetni(t)}`);
const farkMetni = (f: ButceFarki): ReactNode => {
  const fark = Math.round(((f.yeni ?? 0) - (f.eski ?? 0)) * 100) / 100;
  return fark === 0 ? 'yıl toplamı aynı, aylar değişti' : <span className="tc-fc-tutar">{fark > 0 ? '+' : '-'}{para(Math.abs(fark))}</span>;
};
export function NeDegisiyor({ farklar, birimAdi, oncekiNo }: { farklar: readonly ButceFarki[]; birimAdi: (no: number | null) => string; oncekiNo: number }) {
  return (
    <section className="tc-fc-yb-fark" aria-label="Ne değişiyor">
      <h4>Ne değişiyor</h4>
      {farklar.length === 0 ? <p className="tc-fy-not">Tutarlar sürüm {oncekiNo} ile aynı.</p> : (
        <ul className="tc-fc-satirlar">
          {farklar.map((f) => (
            <li key={`${f.birimNo ?? ''}:${f.kalem}`} className="tc-fc-satir">
              <span>
                {birimAdi(f.birimNo)}, {kalemAdi(f.kalem)}
                {kullanilaninAltinda(f) && <span className="tc-fc-yb-altinda">Kullanılan tutarın altında: {para(f.kullanilan!)} kullanıldı</span>}
              </span>
              <span className="tc-fc-iki-satir"><b className="tc-fc-tutar">{para(f.yeni)}</b><span className="tc-fc-yb-onceki">önce <span className="tc-fc-tutar">{para(f.eski)};</span> {farkMetni(f)}</span></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
