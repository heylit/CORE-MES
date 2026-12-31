import { BilgiListesi, Rozet, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { AcikKayit, type AcikKayitDegeri } from '../AcikKayit.tsx';
import { AdimliForm, type FormVerisi, type KmAlan } from '../AdimliForm.tsx';
import { AQL_DEGERLERI, SEVIYELER, YUZDE_YUZ } from '../aql.ts';
import { Ekler } from '../Ekler.tsx';
import type { Lot } from '../tipler.ts';
import { useKmKomutu, type KmVerisi } from '../veri.ts';
import type { KmYetkisi } from '../yetki.ts';
import { aqlMetni, bulunanlar, lotEksikleri, lotKayitEngeli, lotSikiligi, lotTopla, planHucreleri, sikilikTonu, tedarikciAdi, type LotDegeri } from './hesap.ts';
import { LotBelgesi } from './LotBelgesi.tsx';
import { PlanTablosu } from './PlanTablosu.tsx';
import './lot.css';

// Form verisi uygulamanın serbest kayıt gövdesidir; lot alanları buradan okunur.
const lot = (d: FormVerisi): LotDegeri => d as LotDegeri;
const aqlSecenekleri = (liste: readonly string[]) => liste.map((a) => [a, aqlMetni(a)] as const);

// Numara, parça ve tedarikçi kaydın kimliğidir; sunucu değiştirmez, form sormaz.
const ALANLAR: KmAlan[] = [
  { k: 'tarih', etiket: 'Muayene tarihi', tur: 'tarih', zorunlu: true },
  { k: 'parcaAdi', etiket: 'Parça adı' },
  { k: 'lotNo', etiket: 'Lot / parti no' },
  { k: 'emir', etiket: 'İş emri / sipariş', liste: 'emir' },
  { k: 'N', etiket: 'Parti büyüklüğü (N)', tur: 'sayi', zorunlu: true, emirden: 'miktar' },
  { k: 'seviye', etiket: 'Muayene seviyesi', tur: 'secim', secenekler: SEVIYELER },
  { k: 'kr', etiket: 'Kritik', tur: 'secim', secenekler: aqlSecenekleri([YUZDE_YUZ, ...AQL_DEGERLERI]) },
  { k: 'mj', etiket: 'Majör AQL', tur: 'secim', secenekler: aqlSecenekleri(AQL_DEGERLERI) },
  { k: 'mn', etiket: 'Minör AQL', tur: 'secim', secenekler: aqlSecenekleri(AQL_DEGERLERI) },
  { k: 'muayeneci', etiket: 'Muayeneci', zorunlu: true, liste: 'kisi' },
  { k: 'bKr', etiket: 'Bulunan kritik', tur: 'sayi' },
  { k: 'bMj', etiket: 'Bulunan majör', tur: 'sayi' },
  { k: 'bMn', etiket: 'Bulunan minör', tur: 'sayi' },
  { k: 'not', etiket: 'Hata açıklaması / not', tur: 'cokSatir', genis: 'tam' },
];

function Plan({ d, kayit, sonucla }: { d: LotDegeri; kayit: Lot; sonucla?: boolean }) {
  const sikilik = lotSikiligi(kayit), karar = lotTopla(d, kayit).karar;
  return (
    <div className="tc-km2-lot-plan">
      {sonucla
        ? <p>Karşılaştırma {karar === 'Bekliyor' ? <span className="tc-km2-kucuk">Üç sayı girilince karar çıkar</span> : <Rozet ton={karar === 'Kabul' ? 'tamam' : 'hata'}>{karar ?? ''}</Rozet>}</p>
        : <p>Sıkılık: <Rozet ton={sikilikTonu(sikilik)}>{sikilik}</Rozet></p>}
      <PlanTablosu satirlar={planHucreleri(d.N, d.seviye, d, sikilik)} {...(sonucla ? { bulunan: bulunanlar(d) } : {})} />
    </div>
  );
}

interface Ozellikler { veri: KmVerisi; yetki: KmYetkisi; kayit: Lot; kapat: () => void; retOldu: (l: Lot) => void }

// Kararı yazılmadan kalmış eski lot kaydı bitirilir; yeni lot kararı emrin kalite sayfasından ya da terminalden verilir (5682).
export function LotFormu(p: Ozellikler) {
  return <AcikKayit veri={p.veri} kol="lot" acilan={p.kayit}>{(a) => (a.kayit === null ? null : <LotIcerigi {...p} acik={a} kayit={a.kayit} />)}</AcikKayit>;
}

function LotIcerigi({ veri, yetki, acik, kayit, kapat, retOldu }: Ozellikler & { acik: AcikKayitDegeri<Lot> }) {
  const komut = useKmKomutu();
  const { bildir } = useBildirim();
  return (
    <AdimliForm
      baslik={`${kayit.no ?? ''} kaydını tamamla`}
      alanlar={ALANLAR}
      ilk={kayit}
      gecmis={{ kol: 'lot', kimlik: kayit._id }}
      adimlar={[
        {
          baslik: 'Parti', alanlar: ['tarih', 'parcaAdi', 'lotNo', 'emir', 'N'],
          icerik: () => <BilgiListesi satirlar={[['Parça', kayit.parcaNo ?? null], ['Tedarikçi', tedarikciAdi(veri.sup, kayit.tedarikci)]]} />,
        },
        { baslik: 'Numune planı', alanlar: ['seviye', 'kr', 'mj', 'mn'], icerik: (d) => <Plan d={lot(d)} kayit={kayit} /> },
        {
          baslik: 'Sonuç', alanlar: ['bKr', 'bMj', 'bMn', 'muayeneci', 'not'],
          ipucu: 'Numunede bulunan uygun olmayan birim sayısını her sınıf için girin (yoksa 0).',
          icerik: (d) => (
            <>
              <Plan d={lot(d)} kayit={kayit} sonucla />
              <Ekler veri={veri} yetki={yetki} kol="lot" kimlik={kayit._id} no={kayit.no ?? ''} parcaNo={kayit.parcaNo ?? ''} tur="Malzeme sertifikası" />
            </>
          ),
        },
      ]}
      topla={(d) => lotTopla(lot(d), kayit)}
      denetle={(d) => lotEksikleri(lot(d))}
      sonuc={(h) => {
        const { karar } = lot(h);
        return <>Lot kararı: {karar === 'Bekliyor' ? <span className="tc-km2-kucuk">sayılar girilince</span> : <Rozet ton={karar === 'Kabul' ? 'tamam' : 'hata'}>{karar ?? ''}</Rozet>}</>;
      }}
      onizleme={(d) => <LotBelgesi veri={veri} l={lot(d)} />}
      kaydet={async (h) => {
        const engel = lotKayitEngeli(lot(h), kayit);
        if (engel) { bildir('hata', engel); return; }
        const d = lotTopla(lot(h), kayit);
        const l: Lot = { ...kayit, ...d, _id: kayit._id };
        await komut.kaydet('lot', l);
        kapat();
        if (d.karar === 'Ret') retOldu(l);
        else bildir('tamam', `Lot kaydedildi: ${d.karar ?? ''}`);
      }}
      kapat={kapat}
      yenile={acik.yenile}
    />
  );
}
