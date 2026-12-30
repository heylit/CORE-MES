import { useEffect, useMemo, useState } from 'react';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { Pencere } from '../../../../ortak/arayuz/Pencere.tsx';
import { SayfaBasligi } from '../../../../ortak/arayuz/SayfaBasligi.tsx';
import type { Sutun } from '../../../../ortak/arayuz/Tablo.tsx';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { AletTurleri, OlcuAletleri } from '../../../kalibrasyon/disari.ts';
import { trd, YOK } from '../bicim.ts';
import { Damga, KayitListesi } from '../KayitListesi.tsx';
import { devDurumu, periyotMetni, type CihazDurumu } from '../kurallar.ts';
import type { EkranOzellikleri, KmSayaci } from '../sekmeler.ts';
import type { Cihaz, Muayene } from '../tipler.ts';
import '../gostergeler/k4.css';

type Satir = Cihaz & { durum: CihazDurumu };
const DURUMLAR = ['Süresi doldu', 'Yaklaşıyor', 'Geçerli', 'Kullanım dışı', 'Kayıt yok'];

// Kalibrasyondan gelen geçmiş ve bu cihazla yapılan muayeneler. Belge eki burada yok (kaynak Kalibrasyon).
function CihazGecmisi({ cihaz, muayeneler, kapat }: { cihaz: Cihaz; muayeneler: readonly Muayene[]; kapat: () => void }) {
  const gecmis = [...(cihaz.gecmis ?? [])].sort((a, b) => (b.tarih ?? '').localeCompare(a.tarih ?? ''));
  const kullanan = muayeneler.filter((i) => (i.chars ?? []).some((c) => c.cihaz === cihaz._id));
  return (
    <Pencere acik kapat={kapat} baslik={`${cihaz.kod ?? ''} ${cihaz.ad ?? ''}`} tur="yan">
      <p>{cihaz.tip ?? ''} {cihaz.marka ?? ''} seri {cihaz.seri || YOK}, {cihaz.aralik ?? ''} / {cihaz.cozunurluk ?? ''}. İzlenebilirlik: {cihaz.izlenebilirlik || YOK}.</p>
      <div className="tc-km-tablo-kap">
        <table className="tc-km-tablo">
          <thead><tr><th>Tarih</th><th>Sonuç</th><th>Sertifika</th><th>Not</th></tr></thead>
          <tbody>
            {gecmis.length ? gecmis.map((x, i) => (
              <tr key={`${x.tarih ?? ''}-${i}`}>
                <td>{trd(x.tarih)}</td>
                <td><Damga ton={x.sonuc === 'Uygun' ? 'iyi' : 'kotu'}>{x.sonuc === 'Uygun' ? 'Uygun' : 'Uygun değil'}</Damga></td>
                <td>{x.sertifika ?? ''}</td><td>{x.not ?? ''}</td>
              </tr>
            )) : <tr><td colSpan={4} className="tc-km-soluk">Kayıt yok</td></tr>}
          </tbody>
        </table>
      </div>
      <p><b>Bu cihazla yapılan muayeneler ({kullanan.length})</b></p>
      <p className="tc-km-soluk">{kullanan.map((i) => i.no).join(', ') || 'Yok'}</p>
    </Pencere>
  );
}

type ListeOzellikleri = Pick<EkranOzellikleri, 'gecis' | 'gecisTamam'> & {
  cihazlar: readonly Cihaz[]; muayeneler: readonly Muayene[]; baslik: string; aciklama: string;
};

function SaltOkunurListe({ cihazlar, muayeneler, baslik, aciklama, gecis, gecisTamam }: ListeOzellikleri) {
  const [acik, acikYaz] = useState<string | null>(null);
  useEffect(() => {
    if (gecis?.ac && gecis.ac !== 'yeni') acikYaz(gecis.ac);
    if (gecis) gecisTamam();
  }, [gecis, gecisTamam]);
  const satirlar = useMemo<Satir[]>(
    () => cihazlar.map((d) => ({ ...d, durum: devDurumu(d) })).sort((a, b) => (a.durum.kalan ?? -1e9) - (b.durum.kalan ?? -1e9)),
    [cihazlar],
  );
  const secili = acik ? cihazlar.find((d) => d._id === acik) : undefined;

  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'kod', baslik: 'Cihaz', hucre: (d) => <><span className="mono">{d.kod}</span><span className="tc-km-iki">{d.ad}</span></>, csv: (d) => `${d.kod ?? ''} ${d.ad ?? ''}` },
    { anahtar: 'tip', baslik: 'Tip', hucre: (d) => <>{d.tip ?? ''}<span className="tc-km-iki">{d.aralik ?? ''}</span></>, csv: (d) => d.tip ?? '' },
    { anahtar: 'lokasyon', baslik: 'Lokasyon', hucre: (d) => d.lokasyon ?? '' },
    { anahtar: 'sonKal', baslik: 'Son kalibrasyon', kirilmaz: true, hucre: (d) => <>{trd(d.sonKal)}<span className="tc-km-iki">{periyotMetni(d)}</span></>, csv: (d) => d.sonKal ?? '' },
    { anahtar: 'sonraki', baslik: 'Sonraki', kirilmaz: true, hucre: (d) => trd(d.durum.sonraki), csv: (d) => d.durum.sonraki ?? '' },
    {
      anahtar: 'kalan', baslik: 'Kalan gün', hizala: 'sag', mono: true,
      hucre: (d) => <span className={d.durum.ton === 'kotu' ? 'tc-km4-kotu' : d.durum.ton === 'uyari' ? 'tc-km4-uyari' : ''}>{d.durum.kalan ?? YOK}</span>,
      csv: (d) => d.durum.kalan ?? '',
    },
    { anahtar: 'izlenebilirlik', baslik: 'İzlenebilirlik', hucre: (d) => <>{(d.izlenebilirlik ?? '').replace(' laboratuvar', '')}<span className="tc-km-iki">{d.sertifika ?? ''}</span></>, csv: (d) => d.izlenebilirlik ?? '' },
    { anahtar: 'durum', baslik: 'Durum', hucre: (d) => <Damga ton={d.durum.ton}>{d.durum.metin}</Damga>, csv: (d) => d.durum.metin },
    { anahtar: 'eylem', baslik: '', csv: false, hucre: (d) => <Dugme tur="ikincil" simge="clock" onClick={(o) => { o.stopPropagation(); acikYaz(d._id); }}>Geçmiş</Dugme> },
  ];

  return (
    <div className="tc-km4">
      <SayfaBasligi
        baslik={baslik}
        simge="ruler"
        alt={aciklama}
      />
      <KayitListesi<Satir>
        etiket={baslik}
        satirlar={satirlar}
        sutunlar={sutunlar}
        ara={(d) => [d.kod, d.ad, d.tip, d.seri, d.lokasyon].join(' ')}
        aramaYeri="Kod, ad, tip, seri no ara"
        suzgec={{ etiket: 'Durum', ilk: '', secenekler: [{ deger: '', baslik: 'Tüm durumlar' }, ...DURUMLAR.map((d) => ({ deger: d, baslik: d }))], uyar: (d, s) => d.durum.metin === s }}
        csv="olcum_cihazlari"
        ac={(d) => { acikYaz(d._id); }}
        bos="Henüz ölçü aleti yok."
      />
      {secili && <CihazGecmisi cihaz={secili} muayeneler={muayeneler} kapat={() => acikYaz(null)} />}
    </div>
  );
}

// Kaydı kalibrasyon modülü tutar: `sayfa.kalibrasyon` taşıyan kişi onun ekranında ekler, düzenler, kalibrasyon yazar; taşımayan salt okunur
// listeyi görür. Aletle eşleşmeyen eski cihaz o ekranda çıkmaz, altında ayrı listelenir.
export function Cihazlar({ veri, gecis, gecisTamam }: EkranOzellikleri) {
  const kayitGorur = useYetki().var('sayfa.kalibrasyon');
  const eskiler = useMemo(() => veri.dev.filter((d) => d.kalibrasyondaYok === true), [veri.dev]);
  if (!kayitGorur) {
    return (
      <SaltOkunurListe
        cihazlar={veri.dev} muayeneler={veri.insp} gecis={gecis} gecisTamam={gecisTamam} baslik="Ölçü aletleri"
        aciklama="Aletlerin periyodu, izlenebilirliği ve geçmişi. Kalibrasyonu geçersiz alet muayenede seçilemez."
      />
    );
  }
  return (
    <>
      <OlcuAletleri />
      {eskiler.length > 0 && (
        <SaltOkunurListe
          cihazlar={eskiler} muayeneler={veri.insp} gecis={gecis} gecisTamam={gecisTamam} baslik="Eski cihaz kayıtları"
          aciklama="Ölçü aletleri listesinde karşılığı bulunmayan eski kayıtlar; yalnız görüntülenir."
        />
      )}
    </>
  );
}

export const AletTurleriGorunumu = () => <AletTurleri />;

export const CihazlarSayaci: KmSayaci = (v) => {
  const d = v.dev.map((c) => devDurumu(c));
  return { n: d.filter((s) => s.ton === 'kotu' || s.ton === 'uyari').length, kotu: d.some((s) => s.ton === 'kotu') };
};
