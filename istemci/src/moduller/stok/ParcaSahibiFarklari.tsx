// Stoktaki parça hangi işin (5247): ekranların bugünkü hesabı ile her hareketle yazılan kaydın gece karşılaştırması. Yalnız gösterir: kayıt daha hiçbir
// ekranda kullanılmıyor, bu yüzden buradaki fark stokta bir yanlışı göstermez ve düzeltilecek bir şey yoktur.
import { Link } from 'react-router-dom';
import type { ParcaSahibiFarki, ParcaSahibiHatasi, ParcaSahibiKapanisi, ParcaSahibiKarsilastirmasi, ParcaSahibiSinifi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Kart, Rozet, type Sutun } from '../../ortak/arayuz/index.ts';
import { miktarMetni, zamanMetni } from './gorunum.ts';
import { useStatuAdi } from './statu.ts';
import { StokIzgarasi } from './StokIzgarasi.tsx';
import './stok.css';

const SINIF_METNI: Readonly<Record<ParcaSahibiSinifi, string>> = {
  farkli: 'Nedeni bilinmiyor',
  eksi: 'Yanında başka işin eksisi var',
  belirsiz: 'Kayıtta kimin olduğu belli değil',
  sahipsiz: 'Ekranda sahipsiz, kayıtta işi belli',
  aile: 'Aynı işin partileri arasında',
  yer: 'Yalnız yeri farklı',
};
const KAPANIS_METNI: Readonly<Record<ParcaSahibiKapanisi, string>> = {
  kilit: 'aynı anda başka işlem vardı',
  hata: 'kayıt yazılamadı',
  silme: 'iş silindi',
  'eski-geri-alma': 'eski bir işlem geri alındı',
  acilmadi: 'ilk kez yazılacak',
};
const HATA_METNI: Readonly<Record<ParcaSahibiHatasi, string>> = {
  toplam: 'İşlerin payları toplamı stoktaki miktarı tutmuyor',
  hareket: 'Hareketlerden çıkan pay yazılı kayıtla aynı değil',
  issiz: 'Silinmiş bir işe yazılı parça var',
  hesap: 'Hesap tamamlanamadı',
};
// Gösterim sırası metinlerin sırasıdır.
const SINIFLAR = Object.keys(SINIF_METNI) as ParcaSahibiSinifi[], KAPANISLAR = Object.keys(KAPANIS_METNI) as ParcaSahibiKapanisi[];
const malzemeAdi = (f: { malzemeId: number; malzemeAd: string | null }): string => f.malzemeAd ?? `Kart ${String(f.malzemeId)}`;
const BASLIK = 'Stoktaki parça hangi işin';

export function ParcaSahibiFarklari({ kayit }: { kayit: ParcaSahibiKarsilastirmasi }) {
  const statuAdi = useStatuAdi();
  if (kayit.zaman === null) return <Kart baslik={BASLIK}><DurumKutusu durum="bos" mesaj="Henüz karşılaştırılmadı. Her gece 02:00'den sonra karşılaştırılır." /></Kart>;
  const yeri = (f: ParcaSahibiFarki): string => [f.konumKod ?? '—', f.lotNo].filter(Boolean).join(' · ');
  const sutunlar: Sutun<ParcaSahibiFarki>[] = [
    {
      anahtar: 'malzeme', baslik: 'Malzeme', sabit: 'sol', kes: true, kartta: true, csv: (f) => [f.malzemeKod, malzemeAdi(f)].filter(Boolean).join(' '),
      hucre: (f) => <div><Link to={`/stok/malzemeler/${String(f.malzemeId)}`}>{malzemeAdi(f)}</Link>{f.malzemeKod !== null && <small className="tc-stok-karsi-alt tc-stok-mono">{f.malzemeKod}</small>}</div>,
    },
    { anahtar: 'ekranda', baslik: 'Ekranda', hizala: 'sag', kartta: true, siraDegeri: (f) => Number(f.ekranda), csv: (f) => f.ekranda, hucre: (f) => miktarMetni(f.ekranda) },
    { anahtar: 'kayitta', baslik: 'Kayıtta', hizala: 'sag', kartta: true, siraDegeri: (f) => Number(f.kayitta), csv: (f) => f.kayitta, hucre: (f) => miktarMetni(f.kayitta) },
    { anahtar: 'neden', baslik: 'Neden', kartta: true, hucre: (f) => SINIF_METNI[f.sinif] },
    { anahtar: 'is', baslik: 'İş', mono: true, kartta: true, csv: (f) => f.emirNo ?? 'Sahipsiz', hucre: (f) => (f.emirId === null ? 'Sahipsiz' : <Link to={`/uretim-emirleri/${String(f.emirId)}`}>{f.emirNo ?? String(f.emirId)}</Link>) },
    { anahtar: 'hal', baslik: 'Hâli', kartta: true, hucre: (f) => statuAdi(f.statuId) },
    { anahtar: 'yer', baslik: 'Yeri', kartta: true, mono: true, hucre: yeri },
  ];
  const kapali = KAPANISLAR.filter((k) => kayit.kapali[k] > 0), kapaliSayisi = kapali.reduce((t, k) => t + kayit.kapali[k], 0);
  const bilinen = kayit.bakilan - kayit.ayni - kayit.siniflar.farkli;
  return (
    <Kart baslik={`${BASLIK} · ${zamanMetni(kayit.zaman)}`}>
      <p className="tc-stok-not">Deneme kaydı: hiçbir ekranda kullanılmıyor, stokta düzeltilecek bir şey yok.</p>
      <div className="tc-stok-etiketler tc-stok-tablo-notu">
        {!kayit.guncel && <Rozet ton="uyari">Son gecenin karşılaştırması yapılamadı, sonuç eski</Rozet>}
        {kayit.hataSayisi > 0 && <Rozet ton="bilgi">{`${String(kayit.hataSayisi)} malzemenin kaydı tutarsız`}</Rozet>}
        {kayit.siniflar.farkli > 0 && <Rozet ton="bilgi">{`${String(kayit.siniflar.farkli)} satırda nedeni bilinmeyen fark var`}</Rozet>}
        {kayit.guncel && kayit.bakilan > 0 && kayit.hataSayisi === 0 && kayit.siniflar.farkli === 0 && <Rozet ton="tamam">Nedeni bilinmeyen fark yok</Rozet>}
      </div>
      <p className="tc-stok-not tc-stok-tablo-notu tc-stok-karsi-aciklama">
        {kayit.bakilan === 0 ? 'Karşılaştırılacak satır yok.' : `${String(kayit.bakilan)} stok satırına bakıldı: ${String(kayit.ayni)} aynı${bilinen > 0 ? `, ${String(bilinen)} nedeni bilinen fark` : ''}${kayit.siniflar.farkli > 0 ? `, ${String(kayit.siniflar.farkli)} nedeni bilinmeyen fark` : ''}.`}
        {kapaliSayisi > 0 && ` ${String(kapaliSayisi)} malzemeye bakılamadı.`}
      </p>
      {(kayit.farkSayisi > 0 || kayit.hataSayisi > 0 || kapaliSayisi > 0) && (
        <details className="tc-stok-kart-ayrinti tc-stok-is-hesapsiz">
          <summary>Ayrıntı</summary>
          <div className="tc-stok-kart-ayrinti-ic">
            {SINIFLAR.some((s) => kayit.siniflar[s] > 0) && <p className="tc-stok-is-neden">{SINIFLAR.filter((s) => kayit.siniflar[s] > 0).map((s) => `${SINIF_METNI[s]}: ${String(kayit.siniflar[s])} satır`).join('. ')}.</p>}
            {kapaliSayisi > 0 && (
              <p className="tc-stok-is-neden">
                Bakılamayan malzemeler: {kapali.map((k) => `${KAPANIS_METNI[k]} (${String(kayit.kapali[k])})`).join(', ')}. {kayit.acilamayan === null ? 'Kayıtları gece yeniden başlar.' : kayit.acilamayan === 0 ? 'Hepsinin kaydı bu gece yeniden başladı.' : `${String(kayit.acilamayan)} malzemenin kaydı başlatılamadı, yarın gece yeniden denenir.`}
              </p>
            )}
            {kayit.hatalar.map((h) => <p key={`${String(h.malzemeId)}-${h.neden}`} className="tc-stok-is-neden"><Link to={`/stok/malzemeler/${String(h.malzemeId)}`}>{malzemeAdi(h)}</Link>: {HATA_METNI[h.neden]}</p>)}
            {kayit.farkSayisi > kayit.farklar.length && <p className="tc-stok-not" role="note">Toplam {kayit.farkSayisi} farkın ilk {kayit.farklar.length} satırı gösteriliyor.</p>}
            {kayit.farklar.length > 0 && (
              <StokIzgarasi
                anahtar="stok:parca-sahibi-farklari" etiket="Parçanın işi farkları" sutunlar={sutunlar} satirlar={kayit.farklar} kip="kayit" bosMesaj="Fark yok."
                satirAnahtari={(f) => [f.malzemeId, f.statuId, f.konumId, f.partiId ?? 0, f.emirId ?? 0, f.sinif].join('-')}
              />
            )}
          </div>
        </details>
      )}
    </Kart>
  );
}
