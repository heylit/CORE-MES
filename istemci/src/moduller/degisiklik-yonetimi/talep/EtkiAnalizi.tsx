import { useNavigate } from 'react-router-dom';
import { ETKI_DEGERI_ADLARI, KARAR_KODU_ADLARI, KARAR_MODU_ADLARI, type EtkiDegeri, type Sinif } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import type { EtkiAnalizi as Etki } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { miktarMetni, sayiMetni } from '#paylasilan/sevkiyat-is.ts';
import { Kart, Rozet, SayiKarti, Tablo, type Sutun } from '../../../ortak/arayuz/index.ts';
import { tarihMetni, tarihSaatMetni } from '../../../ortak/veri/zaman-metni.ts';
import { ModRozeti, malzemeMetni } from '../gosterim.tsx';

type EtkiEmri = NonNullable<Etki['emirler']>[number];

const FAI_METNI: Readonly<Record<Etki['fai'], string>> = {
  tam_ve_kismi: 'Yeni parça numarası için tam, revizyon için kısmi kontrol',
  kismi: 'Değişen karakteristikler için kısmi kontrol',
  gerekmez: 'Gerekmez',
};
// Kaynağı olmayan bölüm null gelir; boş dizi "etkilenen yok" demektir.
const BILINMIYOR = 'Bilinmiyor';
const ETKI_TONU = { yok: 'pasif', var: 'hata', bilinmiyor: 'uyari' } as const satisfies Record<EtkiDegeri, string>;
const EtkiDegeriRozeti = ({ deger }: { deger: EtkiDegeri | undefined }) => (deger === undefined ? <>{BILINMIYOR}</> : <Rozet ton={ETKI_TONU[deger]}>{ETKI_DEGERI_ADLARI[deger]}</Rozet>);
const parcaMetni = (m: Parameters<typeof malzemeMetni>[0], revizyon: string | null): string => `${malzemeMetni(m)}${revizyon ? ` rev ${revizyon}` : ''}`;
// Müşteri onayı yalnız Sınıf I'de sorulur; tasarım otoritesi kayıttan bilinmediğinde kurul onayından sonra istenir.
function musteriOnayi(etki: Etki, sinif: Sinif | null) {
  if (etki.musteriOnayiGerekir === false || (etki.musteriOnayiGerekir === null && sinif !== null && sinif !== 'D1')) return 'Gerekmez';
  return <Rozet ton="hata">{etki.musteriOnayiGerekir === null ? 'Kurul onayından sonra istenir' : 'Gerekli'}</Rozet>;
}

const SUTUNLAR: readonly Sutun<EtkiEmri>[] = [
  { anahtar: 'emir', baslik: 'Emir', hucre: (e) => e.emirNo, mono: true, kirilmaz: true },
  { anahtar: 'parca', baslik: 'Parça', hucre: (e) => parcaMetni(e.malzeme, e.revizyon), mono: true, kirilmaz: true },
  { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', hucre: (e) => sayiMetni(e.adet), mono: true, csv: (e) => e.adet },
  {
    anahtar: 'durum', baslik: 'Durum',
    hucre: (e) => <span className="tc-dy-satir-ic">{e.durum}{e.donmus === true && <Rozet ton="uyari" gorunum="cizgi">Donmuş plan</Rozet>}</span>,
    csv: (e) => e.durum,
  },
  {
    anahtar: 'oneri', baslik: 'Ön öneri',
    hucre: (e) => <div><strong>{KARAR_KODU_ADLARI[e.onerilenKod]}</strong><div className="tc-dy-kucuk tc-dy-soluk">{e.gerekce}</div><ModRozeti mod={e.mod} /></div>,
    csv: (e) => `${KARAR_KODU_ADLARI[e.onerilenKod]} (${KARAR_MODU_ADLARI[e.mod]})`,
  },
];

const toplam = (degerler: readonly (number | string)[]): number => degerler.reduce<number>((t, d) => t + Number(d), 0);

export function EtkiAnalizi({ etki, sinif }: { etki: Etki; sinif: Sinif | null }) {
  const gezin = useNavigate();
  return (
    <Kart baslik="Etki analizi" baslikEki={<span className="tc-dy-kucuk tc-dy-soluk">{tarihSaatMetni(etki.zaman)} itibarıyla</span>}>
      <div className="tc-dy-sayilar tc-dy-etki-sayilar">
        <SayiKarti baslik="Açık emir" simge="list" sayi={etki.emirler?.length ?? null} />
        <SayiKarti baslik="Uygunsuzluk kararı bekleyecek" simge="alert" sayi={etki.mrbAdayi} altMetin="Emir, stok ve yoldaki satır" ton="hata" />
        <SayiKarti baslik="Stoktaki adet" simge="box" sayi={etki.stok === null ? null : toplam(etki.stok.map((s) => s.miktar))} />
        <SayiKarti baslik="Yoldaki satın alma satırı" simge="truck" sayi={etki.siparisler?.length ?? null} />
      </div>
      <dl className="tc-dy-dl tc-dy-etki-dl">
        <dt>Maliyet etkisi</dt>
        <dd><EtkiDegeriRozeti deger={etki.maliyetEtkisi} /></dd>
        <dt>Teslimat etkisi</dt>
        <dd><EtkiDegeriRozeti deger={etki.teslimatEtkisi} /></dd>
        {etki.etkiNotu && <><dt>Etki açıklaması</dt><dd className="tc-dy-metin">{etki.etkiNotu}</dd></>}
        <dt>Kullanım yeri</dt>
        <dd>{etki.ustParcalar === null ? BILINMIYOR : etki.ustParcalar.length === 0 ? 'Üst montaj yok' : etki.ustParcalar.map(malzemeMetni).join(', ')}</dd>
        <dt>İlk parça kontrolü</dt>
        <dd>{FAI_METNI[etki.fai]}</dd>
        <dt>Müşteri onayı</dt>
        <dd>{musteriOnayi(etki, sinif)}</dd>
        <dt>Parçanın NC programları</dt>
        <dd>
          {etki.ncProgramlari === null ? BILINMIYOR : etki.ncProgramlari.length === 0 ? 'Yok' : (
            <span className="tc-dy-cipler">{etki.ncProgramlari.map((n) => <span key={n} className="tc-dy-cip">{n}</span>)}</span>
          )}
        </dd>
        <dt>Müşteriye sevk edilmiş parça</dt>
        <dd>{etki.sahada === null ? BILINMIYOR : etki.sahada.length === 0 ? 'Yok' : etki.sahada.map((s) => `${parcaMetni(s.malzeme, s.revizyon)}: ${s.adet} birim`).join(', ')}</dd>
        {etki.stok !== null && etki.stok.length > 0 && (
          <>
            <dt>Stok</dt>
            <dd>{etki.stok.map((s) => [parcaMetni(s.malzeme, s.revizyon), miktarMetni(s.miktar, null), s.lotNo ? `parti ${s.lotNo}` : null, s.yer].filter((m) => m !== null).join(', ')).join('; ')}</dd>
          </>
        )}
        {etki.siparisler !== undefined && etki.siparisler.length > 0 && (
          <>
            <dt>Yoldaki malzeme</dt>
            <dd>{etki.siparisler.map((x) => [`${x.siparisNo}: ${malzemeMetni(x.malzeme)}`, miktarMetni(x.kalanMiktar, x.birim), x.beklenenTeslim === null ? null : tarihMetni(x.beklenenTeslim)].filter((m) => m !== null).join(', ')).join('; ')}</dd>
          </>
        )}
      </dl>
      {etki.emirler === null ? <p className="tc-dy-soluk">Açık emirler: {BILINMIYOR}</p> : (
        <Tablo
          etiket="Etkilenen emirler" sutunlar={SUTUNLAR} satirlar={etki.emirler} satirAnahtari={(e) => e.uretimEmriId}
          satirSec={(e) => { void gezin(`/uretim-emirleri/${e.uretimEmriId}`); }} bosMesaj="Açık emir yok."
        />
      )}
      <p className="tc-dy-kucuk tc-dy-soluk">
        Ön öneriler geçerlilik henüz belirlenmeden hesaplandı. Değişiklik emri yayınlanırken seri veya tarih geçerliliğine göre yeniden hesaplanır.
      </p>
    </Kart>
  );
}
