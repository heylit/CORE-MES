import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import type { LogodakiSatirlarCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { SiparisAyrintisi, SiparisSatiri } from '#paylasilan/sozlesme/siparisler.ts';
import { EMIR_TURU_ADLARI } from '#paylasilan/sozlesme/emir-turleri.ts';
import {
  AsamaSeridi, BilgiListesi, GitBaglantisi, LogoBagi, LogodanIsareti, CokSatir, Dugme, DurumKutusu, Kart, KilitliDeger, KilitliSutunNotu, KlasorBaglantisi, OnayPenceresi, Rozet, SayfaBasligi as TamBaslik, Sekmeler, Tablo, YETKI_ADI, Bant,
  useBildirim, type MenuOgesi, type Sekme, type Sutun, useLogoRozetleri,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { SiparisinLogoEksikleri } from '../logo/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BAGLI_ROZETI, SIPARIS_DURUMU, fiyatMetni, kalanGun, miktarMetni, paraMetni, tarihMetni, terminMetni, zamanMetni } from './gorunum.ts';
import { LogoCariHazirligi } from './LogoCariHazirligi.tsx';
import { LogodakiSatirBilgisi } from './LogodakiSatir.tsx';
import { SiparisCrmUyarisi, SiparisLogoRozeti } from './MusteriCrm.tsx';
import { SiparisCarpani } from './SiparisCarpani.tsx';
import { SiparisProjeleri } from './SiparisProjeleri.tsx';
import { AkisTablosu, AsamaRozeti, KalemFazlasi, SEVKI_BILINMEYEN, SiparisFazlasi, adimlar, sevkiIzlenir, teslimatBiliniyor, useSiparisAkisi, type FazlaKalem } from './SiparisAkisi.tsx';
import { IadeRozetleri, iadeSayisi, iadeYerineGiden, sevkKalani, sevkiTamam } from './iade.tsx';
import { SiparisIadeleri } from './SiparisIadeleri.tsx';
import { IptalEngeli } from './IptalEngeli.tsx';
import { SiparisSurumleri, useSiparisSurumleri } from './SiparisSurumleri.tsx';
import { SiparisFormuPenceresi } from './SiparisFormuPenceresi.tsx';
import { SiparisTerminOnerileri } from './SiparisTerminOnerileri.tsx';
import { GeriAlmaUyarisi, KapanisEmirleri, SiparisOnayPenceresi, emirIptaliSorulurMu, useSiparisAcilisi } from './SiparisAcilisi.tsx';
import { KalemMetni } from './MalzemeSecici.tsx';
import { surumCakismasiMi, useFiyatGorur, useOnaylayabilir, useYazabilir, yazmaIletisi } from './yazma.ts';
import { useOnayOdagi } from './onay-odagi.ts';
import './siparisler.css';

// Sipariş içi bölümleri talep sayfası gibi sekmeli (4457).
type Bolum = 'kalemler' | 'uretim' | 'kosullar' | 'surumler' | 'projeler';
type Komut = 'onayla' | 'kapat' | 'iptal' | 'onay-geri-al' | 'arsivle' | 'arsivden-cikar';

const KOMUT_METNI: Record<Komut, { baslik: string; dugme: string; basari: string; govde: string }> = {
  onayla: { baslik: 'Siparişi onayla', dugme: 'Onayla', basari: 'Sipariş onaylandı.', govde: 'Onaylanınca satırlar ve tutarlar değişmez.' },
  // Kapatma işin bittiğini, iptal hiç yapılmayacağını söyler; ikisi de "pencereyi kapat / formdan vazgeç" ile karışmasın diye adları sonucu anar.
  kapat: {
    baslik: 'Siparişi tamamlandı olarak kapat', dugme: 'Tamamlandı olarak kapat', basari: 'Sipariş tamamlandı olarak kapandı.',
    govde: 'Teslimat ve fatura bittiyse ya da kalan gönderilmeyecekse kullanın. Sipariş satış raporlarında ve beklenen tahsilatta kalır; yeniden açılmaz.',
    // SIP-41 (3429-1 a): eksik varken gerekçe istenir; eksikleri sunucu hesaplar ve kapatmada yeniden denetler.
  },
  iptal: {
    baslik: 'Siparişi iptal et', dugme: 'Siparişi iptal et', basari: 'Sipariş iptal edildi.',
    govde: 'Sipariş yapılmayacaksa kullanın. Satış raporlarından ve beklenen tahsilattan çıkar; taslaktaki üretim emirleri iptal olur. Planlanmış, başlamış ya da malzeme bağlanmış emir varsa iptal edilemez, önce o emirleri kapatın. Yeniden açılmaz. Nedeni yazın.',
  },
  // 3425 a: kayıt silinmez; sipariş listeden kalkar, yalnız Arşiv sekmesinde görünür ve arşivden çıkarılır. Adı 3419'daki
  // kalıcı "Teklifi sil"den ayrılsın diye "Arşive kaldır"dır.
  arsivle: {
    baslik: 'Siparişi arşive kaldır', dugme: 'Arşive kaldır', basari: 'arşive kaldırıldı.',
    govde: 'Sipariş listesinden kalkar ve Arşiv sekmesine taşınır. Kayıt kalıcı silinmez: iptal nedeni, geçmiş ve Logo kaydı olduğu gibi kalır. İstediğinizde arşivden çıkarabilirsiniz.',
  },
  'arsivden-cikar': {
    baslik: 'Arşivden çıkar', dugme: 'Arşivden çıkar', basari: 'Sipariş arşivden çıkarıldı.', govde: '',
  },
  // SIP-19 (3254 a): onay geri alınır, sipariş taslağa döner; emre bağlı kalemde yalnız termin değişir.
  'onay-geri-al': {
    baslik: 'Onayı geri al', dugme: 'Onayı geri al', basari: 'Onay geri alındı; sipariş taslakta.',
    govde: 'Sipariş taslağa döner. Üretim emri, satın alma talebi ya da sevk işi açılmış kalemlerde yalnız termin değişir. Yeniden onaylanınca bağlı proje bitişi ve başlamamış emir teslimi yeni termine kayar. Nedeni yazın.',
  },
};
// 3773 b: onaylayamayan kişi taslağın kimde beklediğini görür; aynı taslak onaylayanın İşlerim listesine düşer (pano-kaynaklari.tsx).
export const ONAYLAYAN_BILGISI = 'Onaylayan: siparişleri onaylama yetkisi olan kişiler. Taslak onların Ana sayfa · İşlerim listesinde "Onay bekleyen sipariş" olarak görünür.';
const ONAY_GERI_YETKISIZ = 'Onayı geri almak için sipariş onay yetkisi gerekir (müdür, genel müdür).';
const GEREKCELI: ReadonlySet<Komut> = new Set(['iptal', 'onay-geri-al']);

// SIP-41: eksik listesi ve gerekçe. Eksikler okunamadıysa gerekçe alanı yine açıktır; kapatmada sunucu denetler.
function KapanisEksikleri({ siparisId, akis, neden, nedenYaz, iptalEt, iptalEtYaz }: { siparisId: number; iptalEt: boolean; iptalEtYaz: (v: boolean) => void; akis: ReturnType<typeof useSiparisAkisi>; neden: string; nedenYaz: (n: string) => void }) {
  const eksik = akis.data?.kapanisEksikleri;
  const acilis = useSiparisAcilisi(siparisId);
  const emirler = <KapanisEmirleri acilis={acilis} iptalEt={iptalEt} iptalEtYaz={iptalEtYaz} />;
  if (akis.data !== undefined && akis.data.kapanisEksikleri.length === 0) {
    const emirIptalOlmaz = acilis.isSuccess && (acilis.data.kapanis?.iptalOlacak ?? []).length === 0;
    const ozet = teslimatBiliniyor(akis.data)
      ? <p className="tc-sp-bildirim tc-sp-bildirim-tamam" role="status"><strong>Teslimat ve fatura tamam</strong>{emirIptalOlmaz && ' Sipariş doğrudan kapanır.'}</p>
      : <p className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status"><strong>Fatura tamam</strong> {SEVKI_BILINMEYEN}</p>;
    return <>{ozet}{emirler}</>;
  }
  return (
    <>
      {eksik === undefined ? (
        <p className="tc-sp-ipucu">{akis.isPending ? 'Eksikler okunuyor…' : 'Eksikler okunamadı; kapatırken sunucu denetler. Eksik varsa gerekçe yazın.'}</p>
      ) : (
        <div className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status">
          <strong>Kapanışta eksik var</strong>
          <ul className="tc-sp-kapanis-eksik">{eksik.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      {emirler}
      <CokSatir etiket="Kapanış gerekçesi" required={eksik !== undefined} value={neden} onChange={(o) => nedenYaz(o.target.value)} maxLength={500} />
    </>
  );
}

export function SiparisAyrinti() {
  const id = Number(useParams()['id']);
  const gezin = useNavigate();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const yazabilir = useYazabilir();
  const onaylayabilir = useOnaylayabilir();
  const fiyatGorur = useFiyatGorur();
  const [komut, komutYaz] = useState<Komut | null>(null);
  const [neden, nedenYaz] = useState('');
  const [emirIptal, emirIptalYaz] = useState(true);
  const [hata, hataYaz] = useState<string | null>(null);
  const [bolum, bolumYaz] = useState<Bolum>('kalemler');
  const [formAcik, formAcikYaz] = useState(false);

  const siparis = useQuery({
    queryKey: anahtarlar.siparis(id),
    queryFn: () => api.get<SiparisAyrintisi>(`/siparisler/${id}`),
    enabled: Number.isInteger(id) && id > 0,
  });
  useOnayOdagi(siparis.data !== undefined);
  const akis = useSiparisAkisi({ id, durum: siparis.data?.durum ?? 'taslak' });
  const surumler = useSiparisSurumleri({ id, durum: siparis.data?.durum ?? 'taslak' });
  const kapanisEksikleri = akis.data?.kapanisEksikleri ?? [];
  const gerekceli = (k: Komut): boolean => GEREKCELI.has(k) || (k === 'kapat' && neden.trim() !== '');

  const kapat = () => { komutYaz(null); nedenYaz(''); emirIptalYaz(true); hataYaz(null); };
  const gonder = useMutation({
    mutationFn: ({ k, surum }: { k: Komut; surum: number }) =>
      api.post<SiparisAyrintisi & { iptalEdilenEmirler?: string[] }>(`/siparisler/${id}/${k}`, {
        surum, ...(gerekceli(k) && { neden: neden.trim() }),
        ...(k === 'kapat' && { emirleriIptalEt: emirIptal && emirIptaliSorulurMu(istemci.getQueryData(anahtarlar.siparisAcilisi(id))) }),
      }),
    onSuccess: ({ iptalEdilenEmirler = [], ...cevap }, { k }) => {
      istemci.setQueryData(anahtarlar.siparis(id), cevap);
      void istemci.invalidateQueries({ queryKey: anahtarlar.siparisAkisi(id) });
      void istemci.invalidateQueries({ queryKey: anahtarlar.siparisListeleri });
      if (k === 'arsivle') {
        bildir('tamam', `${cevap.no} ${KOMUT_METNI.arsivle.basari}`);
        kapat();
        void gezin('/siparisler');
        return;
      }
      void istemci.invalidateQueries({ queryKey: anahtarlar.siparisAcilisi(id) });
      bildir('tamam', `${KOMUT_METNI[k].basari}${iptalEdilenEmirler.length === 0 ? '' : ` ${String(iptalEdilenEmirler.length)} üretim emri iptal oldu.`}`);
      kapat();
    },
    onError: (h) => {
      hataYaz(yazmaIletisi(h, 'İşlem yapılamadı.'));
      if (surumCakismasiMi(h)) void istemci.invalidateQueries({ queryKey: anahtarlar.siparis(id) });
    },
  });

  // 3344: Logo'ya gidiş rozeti başlıkta; nedeni rozetin ipucunda ve listede.
  const logo = useLogoRozetleri('satis-siparisi', Number.isSafeInteger(id) && id > 0 ? [id] : []);
  // 4635 D3: kalemlerin Logo'daki sevki; yalnız sipariş Logo'dayken sorulur.
  const logodaki = useQuery({
    queryKey: ['logo', 'rozet', 'siparis-satirlari', id], staleTime: 30_000, enabled: logo.durum(id)?.durum === 'logoda',
    queryFn: () => api.get<LogodakiSatirlarCevabi>(`/logo/satis-siparisleri/${String(id)}/logodaki-satirlar`),
  });
  if (siparis.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (siparis.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(siparis.error, 'Sipariş alınamadı')} yenile={() => { void siparis.refetch(); }} />;
  const s = siparis.data;
  const durum = SIPARIS_DURUMU[s.durum];
  const acik = s.durum === 'taslak' || s.durum === 'onayli';
  const kalan = acik && s.termin !== null ? kalanGun(s.termin) : null;

  const ayriProjeli = s.satirlar.some((m) => (m.proje?.id ?? null) !== (s.proje?.id ?? null));
  const tumSutunlar: Sutun<SiparisSatiri>[] = [
    // 224: emir açılırken satır bu numarayla seçilir.
    { anahtar: 'sira', baslik: 'No', mono: true, kirilmaz: true, hucre: (m) => m.sira },
    {
      anahtar: 'kod', baslik: 'Kod', mono: true, kirilmaz: true,
      // 3438 a: kartın revizyonu; yürürlükteki değilse işaretli. Gerekçe uzun olabilir, kırılan "Kalem" sütunundadır.
      hucre: (m) => (m.revizyon === null ? (m.malzemeKodu ?? `Kart ${m.malzemeNo}`) : (
        <span className="tc-sp-kalem-termin">
          {m.malzemeKodu ?? `Kart ${m.malzemeNo}`}
          {m.revizyon.yururlukte
            ? <Rozet ton="pasif" gorunum="cizgi">{m.revizyon.etiket ?? 'Revizyon'}</Rozet>
            : <Rozet ton="uyari" gorunum="cizgi">{`${m.revizyon.etiket ?? 'Revizyon'} yürürlükte değil`}</Rozet>}
        </span>
      )),
    },
    {
      anahtar: 'ad', baslik: 'Kalem',
      // 4515 (2 a): Logo'dan alınmış kartın onay uyarısı kalemde (onay bekliyor ya da reddedildi); dar hücrede satır kırılır.
      hucre: (m) => ((m.revizyon?.yururlukte === false && m.eskiRevizyonGerekcesi !== null) || (m.kartUyarisi ?? null) !== null ? (
        <span className="tc-sp-kalem-termin">
          <KalemMetni ad={m.malzemeAdi} aciklamalar={m.aciklamalar} />
          {m.revizyon?.yururlukte === false && m.eskiRevizyonGerekcesi !== null && <span className="tc-sp-ipucu">{`Eski revizyon gerekçesi: ${m.eskiRevizyonGerekcesi}`}</span>}
          {m.kartUyarisi != null && <span className="tc-sp-ipucu tc-sp-kart-uyari">{m.kartUyarisi}</span>}
        </span>
      ) : <KalemMetni ad={m.malzemeAdi} aciklamalar={m.aciklamalar} />),
    },
    // 3996 a: sipariş biriminde girilen kalem o birimle ve fiyatıyla yazılır; kartın birimindeki karşılığı altında.
    {
      anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true,
      hucre: (m) => (m.siparisBirimi === null ? `${miktarMetni(m.miktar)}${m.birim ? ` ${m.birim}` : ''}` : (
        <span className="tc-sp-birimli">
          <span>{`${miktarMetni(m.siparisBirimi.miktar)} ${m.siparisBirimi.ad}`}</span>
          <span className="tc-sp-ipucu">{`${miktarMetni(m.miktar)}${m.birim ? ` ${m.birim}` : ''}`}</span>
        </span>
      )),
    },
    { anahtar: 'fiyat', baslik: 'Birim fiyat', hizala: 'sag', kirilmaz: true, hucre: (m) => (m.siparisBirimi === null || m.siparisBirimi.birimFiyat === null
        ? fiyatMetni(m.siparisBirimi === null ? m.birimFiyat : null, s.paraBirimi)
        : `${fiyatMetni(m.siparisBirimi.birimFiyat, s.paraBirimi)} / ${m.siparisBirimi.ad}`) },
    // 3244 b: kalem termini hep tarihle görünür; siparişten geliyorsa işaretlidir, elle verildiyse "Elle".
    {
      anahtar: 'termin', baslik: 'Termin', kirilmaz: true,
      hucre: (m) => (
        <span className="tc-sp-kalem-termin">
          {terminMetni(m.termin ?? s.termin)}
          {m.termin === null && s.termin === null ? null : m.termin === null || m.termin === s.termin ? <Rozet ton="pasif" gorunum="cizgi">Sipariş termini</Rozet> : <Rozet ton="uyari" gorunum="cizgi">Elle</Rozet>}
          {m.emreBagli && <Rozet ton="bilgi" gorunum="cizgi">{BAGLI_ROZETI[m.karsilama]}</Rozet>}
        </span>
      ),
    },
    {
      anahtar: 'parti', baslik: 'Üretim çeşidi',
      hucre: (m) => (m.partiler.length === 0
        ? EMIR_TURU_ADLARI.seri
        : <span className="tc-sp-parti-cipleri">{m.partiler.map((p) => <Rozet key={p.id} ton="bilgi" gorunum="cizgi">{`${miktarMetni(p.adet)} ${EMIR_TURU_ADLARI[p.emirTuru]}`}</Rozet>)}</span>),
    },
    // 4612 a: kalem siparişin projesinden ayrı projedeyse sütun görünür.
    ...(ayriProjeli ? [{ anahtar: 'proje', baslik: 'Proje', kirilmaz: true, hucre: (m: SiparisSatiri) => <span className="mono">{m.proje?.kod ?? '—'}</span> }] : []),
    { anahtar: 'tutar', baslik: 'Tutar', hizala: 'sag', kirilmaz: true, hucre: (m) => paraMetni(m.tutar, s.paraBirimi) },
  ];
  const sutunlar = fiyatGorur ? tumSutunlar : tumSutunlar.filter((k) => k.anahtar !== 'fiyat' && k.anahtar !== 'tutar');
  const fiyatsizKalem = s.satirlar.filter((m) => m.birimFiyat === null).length;
  const sifirFiyatliKalem = s.satirlar.filter((m) => m.birimFiyat !== null && Number(m.birimFiyat) === 0).length;

  const duzenlenebilir = yazabilir && s.durum === 'taslak';
  const emreBagliVar = s.satirlar.some((m) => m.emreBagli);
  const arsivde = s.arsiv !== null;
  const firma = s.firmaAd ?? `Firma ${s.firmaId}`;
  // 4457 D5: durumun tek ana işi sağda; öteki işler "Diğer işlemler" menüsünde (talep sayfası gibi).
  const ana = arsivde
    ? (onaylayabilir ? { etiket: 'Arşivden çıkar', simge: 'rotate' as const, yap: () => gonder.mutate({ k: 'arsivden-cikar', surum: s.surum }), title: undefined } : null)
    : s.durum === 'taslak' ? (onaylayabilir ? { etiket: 'Onayla', simge: 'check' as const, yap: () => komutYaz('onayla'), title: undefined }
      : duzenlenebilir ? { etiket: 'Düzenle', simge: 'edit' as const, yap: () => { void gezin(`/siparisler/${s.id}/duzenle`); }, title: undefined } : null)
      : s.durum === 'onayli' && onaylayabilir ? { etiket: 'Tamamlandı olarak kapat', simge: 'flag' as const, yap: () => komutYaz('kapat'), title: 'Teslimat ve fatura bitti; sipariş tamamlandı sayılır' }
        : s.durum === 'iptal' && onaylayabilir ? { etiket: 'Arşive kaldır', simge: 'box' as const, yap: () => komutYaz('arsivle'), title: 'Listeden kaldırır; kayıt Arşiv sekmesinde kalır' } : null;
  const menu: MenuOgesi[] = arsivde ? [] : [
    ...(duzenlenebilir && onaylayabilir ? [{ anahtar: 'duzenle', baslik: 'Düzenle', simge: 'edit' as const, sec: () => { void gezin(`/siparisler/${s.id}/duzenle`); } }] : []),
    // SIP-40 (3427-4 a): onaylı sipariş taslağa dönmeden yeni sürümle düzenlenir; onayı geri almak kalem ve miktar içindir.
    ...(onaylayabilir && s.durum === 'onayli' ? [
      { anahtar: 'yeni-surum', baslik: 'Düzenle (yeni sürüm)', simge: 'edit' as const, sec: () => { void gezin(`/siparisler/${s.id}/yeni-surum`); } },
    ] : []),
    ...(onaylayabilir && acik ? [{ anahtar: 'iptal', baslik: 'Siparişi iptal et', simge: 'stop' as const, ton: 'tehlike' as const, sec: () => komutYaz('iptal') }] : []),
  ];

  // 4576 a: onayı geri almak menüde aranmasın, başlıkta görünür durur. Yetki müdürde kalır (SIP-19); yazan kullanıcı düğmeyi pasif
  // görür ve neden yetkisi olmadığını öğrenir, "geri alınamıyor" sanmaz.
  const geriAlGorunur = !arsivde && s.durum === 'onayli' && (onaylayabilir || yazabilir);
  const akisVeri = akis.data;
  const iptalEngelli = komut === 'iptal' && akisVeri != null && akisVeri.iptalEngeli !== null;
  const kapanisHazir = s.durum === 'onayli' && !arsivde && akisVeri?.fatura === 'tam' && akisVeri.kapanisEksikleri.length === 0;
  const akisKalemi = new Map((akisVeri?.kalemler ?? []).map((k) => [k.id, k]));
  // Sevki ölçülen kalem (kapanış eksikleriyle aynı kural): üretilen kart ya da stoktan / satın alınarak karşılanan kalem.
  const sevki = (m: SiparisSatiri) => {
    const k = s.durum === 'taslak' ? undefined : akisKalemi.get(m.id);
    return k === undefined || !sevkiIzlenir(k) ? null : k;
  };
  const birimli = (n: number, m: SiparisSatiri) => `${miktarMetni(String(n))}${m.birim ? ` ${m.birim}` : ''}`;
  const logoSatiri = new Map((logodaki.data?.satirlar ?? []).flatMap((x) => (x.satirId === null ? [] : [[x.satirId, x] as const])));
  const logodaFazla = (logodaki.data?.satirlar ?? []).filter((x) => x.satirId === null && !x.iptal);
  const logodakiHal = logodaki.data?.logodaki ?? null;
  // Esas sayı CORE'unkidir. Kalem başka birimle girildiyse iki sayı aynı birimde değildir, fark aranmaz.
  const logodakiSevk = (m: SiparisSatiri, coreSevk: number | null) =>
    logoSatiri.size > 0 && <LogodakiSatirBilgisi satir={logoSatiri.get(m.id) ?? null} coreSevk={m.siparisBirimi === null ? coreSevk : null} iadeYerine={iadeYerineGiden(akisKalemi.get(m.id)?.iade)} />;
  const sevkSutunlari: Sutun<SiparisSatiri>[] = [
    {
      anahtar: 'sevk', baslik: 'Sevk edilen', hizala: 'sag', kirilmaz: true,
      hucre: (m) => {
        const k = sevki(m);
        return k === null && logoSatiri.size === 0 ? null : (
          <span className="tc-sp-birimli">
            {k !== null && <span>{birimli(k.sevkEdilen, m)}</span>}
            {k !== null && k.yolda > 0 && <span className="tc-sp-ipucu">{`${miktarMetni(String(k.yolda))} yolda`}</span>}
            {k !== null && iadeSayisi(k.iade) !== null && <span className="tc-sp-ipucu">{iadeSayisi(k.iade)}</span>}
            {logodakiSevk(m, k?.sevkEdilen ?? null)}
          </span>
        );
      },
    },
    { anahtar: 'kalan', baslik: 'Kalan', hizala: 'sag', kirilmaz: true, hucre: (m) => { const k = sevki(m); return k === null ? null : birimli(sevkKalani(Number(m.miktar), k.sevkEdilen, k.iade), m); } },
  ];
  // 4827: siparişten fazla sevke alınan kalemler. Rozet kalem adının altındadır: ayrı sütun tabloyu masaüstünde kart kipine düşürür.
  const fazlalar = s.satirlar.flatMap((m): FazlaKalem[] => { const f = akisKalemi.get(m.id)?.fazla; return f == null ? [] : [{ satirId: m.id, ad: m.malzemeAdi ?? `Kalem ${String(m.sira)}`, ozet: f }]; });
  const kalemSutunlari = sutunlar.flatMap((k) => (k.anahtar === 'miktar' ? [k, ...sevkSutunlari] : k.anahtar !== 'ad' ? [k] : [{
    ...k, hucre: (m: SiparisSatiri) => {
      const [f, iade] = [fazlalar.find((x) => x.satirId === m.id), s.durum === 'onayli' ? akisKalemi.get(m.id)?.iade : undefined];
      return f === undefined && iade === undefined ? k.hucre(m) : <span className="tc-sp-kalem-termin">{k.hucre(m)}{f !== undefined && <KalemFazlasi f={f} />}{iade !== undefined && <span className="tc-sp-parti-cipleri"><IadeRozetleri iadeler={[iade]} /></span>}</span>;
    },
  }]));
  const sevkEdilenKalem = s.satirlar.filter((m) => { const k = sevki(m); return k !== null && sevkiTamam(Number(m.miktar), k.sevkEdilen, k.iade); }).length;
  const olculenKalem = s.satirlar.filter((m) => sevki(m) !== null).length;

  // Aşama şeridi: onaydan faturaya (sipariş akışının adımları). Taslakta sıradaki adım Onay'dır; üretilen kalem yoksa emir, plan ve
  // üretim gerekmez.
  const ASAMALAR = ['Onay', 'Emir', 'Plan', 'Üretim', 'Sevk', 'Fatura'] as const;
  const adim = akisVeri && s.durum !== 'taslak' ? adimlar(akisVeri) : null;
  const uretilenYok = akisVeri !== undefined && akisVeri.kalemler.every((k) => !k.uretilir);
  // Akış gelene kadar onaylıda Onay bitmiş sayılır; bütün adımlar tamsa şeritte sıradaki adım yoktur.
  const ilkEksik = adim === null ? -1 : adim.findIndex((a, i) => a.hal !== 'tam' && !(uretilenYok && i >= 1 && i <= 3));
  const seritSirasi = s.durum === 'kapandi' ? ASAMALAR.length : s.durum === 'taslak' ? 0 : adim === null ? 1 : ilkEksik === -1 ? ASAMALAR.length : ilkEksik;
  const seritBilgisi = adim === null ? [s.durum === 'taslak' ? 'Taslak' : null] : adim.map((a, i) => (uretilenYok && i >= 1 && i <= 3 ? null : a.deger));
  const emirSayisi = (akisVeri?.kalemler ?? []).reduce((t, k) => t + k.emirler.filter((e) => e.durum !== 'iptal' && e.ustKayit !== true).length, 0);
  const revSayisi = surumler.data?.revizyonlar.length;

  const sekmeler: Sekme<Bolum>[] = [
    { anahtar: 'kalemler', baslik: 'Kalemler', simge: 'list', sayi: s.satirlar.length },
    ...(s.durum !== 'taslak' ? [{ anahtar: 'uretim' as const, baslik: 'Üretim', simge: 'route' as const, ...(akisVeri ? { sayi: emirSayisi } : {}) }] : []),
    { anahtar: 'kosullar', baslik: 'Koşullar', simge: 'file' },
    ...(s.durum !== 'taslak' ? [{ anahtar: 'surumler' as const, baslik: 'Sürümler', simge: 'layers' as const, ...(revSayisi === undefined ? {} : { sayi: revSayisi + 1 }) }] : []),
    ...(s.durum === 'onayli' || s.durum === 'kapandi' ? [{ anahtar: 'projeler' as const, baslik: 'Proje ve emirler', simge: 'flag' as const }] : []),
  ];
  const secili = sekmeler.some((x) => x.anahtar === bolum) ? bolum : 'kalemler';
  const kilitli = <KilitliDeger yetki={YETKI_ADI.siparisFiyati} />;
  const logoda = logo.hazir || logo.hata ? logo.durum(id)?.durum === 'logoda' : null;

  return (
    <section className="tc-sp tc-sp-ic">
      <TamBaslik
        baslik={`${s.no} · ${firma}`}
        geri={{ etiket: 'Siparişlere dön', yap: () => { void gezin('/siparisler'); } }}
        alt={(
          <span className="tc-sp-ic-rozetler">
            {s.logodanAlindi === true && <LogodanIsareti />}
            <Rozet ton={durum.ton}>{durum.etiket}</Rozet>
            {s.durum === 'onayli' && <AsamaRozeti asama={akisVeri?.asama} terminRiski={akisVeri?.terminRiski} />}
            <SiparisFazlasi fazlalar={fazlalar} />
            {arsivde && <Rozet ton="pasif" gorunum="cizgi">Arşivde</Rozet>}
            {s.durum === 'taslak' && emreBagliVar && <Rozet ton="uyari" gorunum="cizgi">Onay geri alındı</Rozet>}
            {fiyatGorur && s.durum === 'taslak' && fiyatsizKalem > 0 && <Rozet ton="hata" gorunum="cizgi">{`${fiyatsizKalem} kalemin fiyatı yok`}</Rozet>}
            {fiyatGorur && s.durum === 'taslak' && sifirFiyatliKalem > 0 && <Rozet ton="uyari" gorunum="cizgi">{`${sifirFiyatliKalem} kalemin fiyatı 0`}</Rozet>}
            <SiparisLogoRozeti bilgi={logo.durum(id)} hata={logo.hata} firmaId={s.firmaId} siparisId={id} logoda={logoda} />
            <LogoCariHazirligi firmaId={s.firmaId} siparisId={id} logoda={logoda} crm={false} />
            <LogoBagi tur="satis-siparisi" id={id} bilgi={logo.durum(id)} />
            {s.topluYukleme === true && <Rozet ton="pasif">Excel'den yüklendi</Rozet>}
            {s.logoBaglanacak === true && logo.durum(id)?.durum !== 'logoda' && <Rozet ton="bilgi">Logo'ya bağlanacak</Rozet>}
          </span>
        )}
        eylemler={menu}
        ek={(
          <>
            <KlasorBaglantisi tur="siparis" id={s.id} />
            {/* Telefonda Sipariş formu yalnız simge kalır (ortak başlığın kuralı; ad erişilebilir adda ve ipucunda). Ana iş düğmesi ise
                yazılı kalır ve alt satırda tam genişlikte durur: "Tamamlandı olarak kapat" ile "Onayla" simgeden ayırt edilmiyordu. */}
            <Dugme simge="file" className="tc-sbaslik-birincil" title="Sipariş formu (ön izleme, düzenleme, PDF)" onClick={() => formAcikYaz(true)}><span className="tc-sbaslik-birincil-metin">Sipariş formu</span></Dugme>
            {geriAlGorunur && (
              <Dugme
                simge="rotate" className="tc-sbaslik-birincil tc-sp-geri-al" aria-disabled={onaylayabilir ? undefined : true}
                title={onaylayabilir ? 'Onayı gerekçeyle geri alır; sipariş taslağa döner' : ONAY_GERI_YETKISIZ}
                onClick={onaylayabilir ? () => komutYaz('onay-geri-al') : () => bildir('bilgi', ONAY_GERI_YETKISIZ)}
              >
                <span className="tc-sbaslik-birincil-metin">Onayı geri al</span>
              </Dugme>
            )}
            {ana !== null && (
              <Dugme tur="birincil" simge={ana.simge} className="tc-sp-ana" title={ana.title} yukleniyor={ana.etiket === 'Arşivden çıkar' && gonder.isPending}
                data-onay-eylemi={ana.etiket === 'Onayla' ? 'onayla' : undefined} onClick={ana.yap}>
                {ana.etiket}
              </Dugme>
            )}
          </>
        )}
      />
      <div className="tc-sp-ic-bilgi">
        <BilgiListesi satirlar={[
          ['Firma', firma],
          ['Müşteri sipariş no', s.musteriSiparisNo === null ? null : <span key="m" className="mono">{s.musteriSiparisNo}</span>],
          ['Proje', s.proje === null || s.proje === undefined ? null : <GitBaglantisi key="proje" to={`/projeler/${String(s.proje.id)}`}>{`${s.proje.kod} · ${s.proje.ad}`}</GitBaglantisi>],
          ['Sipariş tarihi', tarihMetni(s.siparisTarihi)],
          ['Termin', <span key="t">{terminMetni(s.termin)}{kalan && <span className={kalan.gecikti ? 'tc-sp-gecikme' : 'tc-sp-soluk'}> · {kalan.metin}</span>}</span>],
        ]} />
        <BilgiListesi satirlar={[
          ['Kalemler', `${s.satirlar.length} kalem${olculenKalem > 0 ? ` · ${sevkEdilenKalem} sevk edildi` : ''}`],
          ['Tutar (KDV dahil)', fiyatGorur ? paraMetni(s.genelToplam, s.paraBirimi) : kilitli],
          ['Ödeme', fiyatGorur ? [s.odemeKosulu, s.odemeVadesiGun === null ? null : `${s.odemeVadesiGun} gün vade`].filter(Boolean).join(' · ') || null : kilitli],
          ...(s.durum === 'iptal' ? [['İptal nedeni', s.iptalNedeni] as const]
            : arsivde && s.arsiv ? [['Arşivleyen', `${s.arsiv.kisi ?? '—'} · ${zamanMetni(s.arsiv.an)}`] as const]
              : [['Onay', s.onayZamani === null ? null : [s.onaylayan, zamanMetni(s.onayZamani)].filter(Boolean).join(' · ')] as const]),
        ]} />
      </div>
      {s.durum !== 'iptal' && !arsivde && <SiparisCrmUyarisi firmaId={s.firmaId} siparisId={id} logoda={logoda} />}
      {s.durum === 'taslak' && (
        <p className="tc-sp-ipucu" role="status">
          <strong>Taslak sipariş</strong>{' '}
          {emreBagliVar
            ? 'Üretim emri, satın alma talebi ya da sevk işi açılmış kalemlerde yalnız termin değişir; yeniden onaylanana kadar bu siparişten proje ya da emir açılmaz.'
            : 'Onaylanana kadar düzenlenebilir; onaydan sonra değişiklik yeni sürümle yapılır.'}
          {!onaylayabilir && <> {ONAYLAYAN_BILGISI}</>}
        </p>
      )}
      {s.durum === 'onayli' && !arsivde && logodakiHal?.hal === 'kapandi' && (
        <p className="tc-sp-ipucu" role="status"><strong>Logo'da kapandı</strong> Burada açık kalır; iş bittiyse "Tamamlandı olarak kapat" ile kapatılır.</p>
      )}
      {kapanisHazir && (
        <Bant ton="tamam" baslik={teslimatBiliniyor(akisVeri) ? 'Teslimat ve fatura tamam' : 'Fatura tamam'}>
          {!teslimatBiliniyor(akisVeri) && `${SEVKI_BILINMEYEN} `}
          {onaylayabilir ? 'Sipariş “Tamamlandı olarak kapat” ile kapatılabilir; o zamana kadar açık siparişlerde kalır.' : 'Siparişi, onay yetkisi olan kişi kapatır; o zamana kadar açık siparişlerde kalır.'}
        </Bant>
      )}
      {arsivde && s.arsiv && <p className="tc-sp-ipucu" role="status"><strong>Sipariş arşivde</strong> Listede yalnız Arşiv sekmesinde görünür.</p>}
      {s.durum === 'iptal'
        ? <p className="tc-sp-ipucu" role="status"><strong>Sipariş iptal edildi</strong> Kayıt yalnız okunur.</p>
        : akis.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(akis.error, 'Sipariş akışı alınamadı')} yenile={() => { void akis.refetch(); }} />
          : <AsamaSeridi etiket={`${s.no} aşamaları`} asamalar={ASAMALAR} sira={seritSirasi} bilgi={seritBilgisi} atlanan={uretilenYok ? [1, 2, 3] : []} />}
      {(() => {
        // Sekme gövdesi zemine düz yazı gibi dökülmesin: her bölüm başlıklı kartta durur (talep sayfasının kart dili).
        const kalemler = (
        <div className="tc-sp-yigin">
        <Kart baslik="Sipariş kalemleri" simge="list" sag={<GecmisDugmesi kayitlar={s.satirlar.map((m) => ({ tablo: 'siparisler_siparis_satiri', anahtar: { id: m.id } }))} />}>
        <div className="tc-sp-yigin">
          {!fiyatGorur && <KilitliSutunNotu ne="Birim fiyat ve tutar sütunları" yetki={YETKI_ADI.siparisFiyati} />}
          <Tablo etiket="Sipariş kalemleri" sutunlar={kalemSutunlari} satirlar={s.satirlar} satirAnahtari={(m) => m.id} bosMesaj="Satır yok." />
          {logodaki.isError && <p className="tc-sp-ipucu" role="status">Kalemlerin Logo'daki sevki okunamadı.</p>}
          {logodaFazla.length > 0 && (
            <p className="tc-sp-ipucu" role="status">{`Logo'da bu siparişin kalemleriyle eşleşmeyen ${String(logodaFazla.length)} satır var: ${logodaFazla.map((x) => x.kod ?? 'kodsuz').join(', ')}.`}</p>
          )}
          {/* 4763: Logo siparişinin eksiği yüzünden bu siparişe girmemiş satırları; taslağa kendiliğinden, onaylıya "Siparişe ekle" ile girer. */}
          <SiparisinLogoEksikleri tur="satis-siparisi" siparisId={s.id} durum={acik && !arsivde ? (s.durum === 'taslak' ? 'taslak' : 'onayli') : 'kapali'} onaylayabilir={onaylayabilir} />
          {!fiyatGorur ? (
            <dl className="tc-sp-toplamlar">
              <div className="tc-sp-genel"><dt>Genel toplam</dt><dd>{kilitli}</dd></div>
            </dl>
          ) : (
            <dl className="tc-sp-toplamlar">
              <div><dt>Ara toplam</dt><dd>{paraMetni(s.araToplam, s.paraBirimi)}</dd></div>
              <div><dt>{`KDV (%${miktarMetni(s.kdvOrani)})`}</dt><dd>{paraMetni(s.kdvTutari, s.paraBirimi)}</dd></div>
              <div className="tc-sp-genel"><dt>Genel toplam</dt><dd>{paraMetni(s.genelToplam, s.paraBirimi)}</dd></div>
            </dl>
          )}
        </div>
        </Kart>
        <SiparisIadeleri siparis={s} />
        </div>
        );
        const uretim = (
        <div className="tc-sp-yigin">
          {akis.isPending ? <DurumKutusu durum="yukleniyor" /> : akisVeri ? <Kart baslik="Kalemlerin üretim durumu" simge="route"><AkisTablosu akis={akisVeri} /></Kart> : null}
          <SiparisTerminOnerileri siparisId={s.id} />
          <SiparisCarpani siparis={s} />
        </div>
        );
        const kosullar = (
        <Kart baslik="Koşullar" simge="file">
        <div className="tc-sp-ic-bilgi">
          <BilgiListesi satirlar={[
            ['Para birimi', s.paraBirimi],
            ['KDV oranı', `%${miktarMetni(s.kdvOrani)}`],
            ['Ödeme koşulu', s.odemeKosulu],
            ['Ödeme vadesi', !fiyatGorur ? kilitli : s.odemeVadesiGun === null ? null : `${s.odemeVadesiGun} gün`],
          ]} />
          <BilgiListesi satirlar={[
            ['Gecikme cezası', !fiyatGorur ? kilitli : s.cezaOraniGun === null ? null : `%${miktarMetni(s.cezaOraniGun)} / gün`],
            ['Ceza tavanı', !fiyatGorur ? kilitli : s.cezaTavaniOrani === null ? null : `%${miktarMetni(s.cezaTavaniOrani)}`],
            ['Açıklama', s.aciklama],
          ]} />
        </div>
        </Kart>
        );
        const bolumler: Record<Bolum, ReactNode> = { kalemler, uretim, kosullar, surumler: <Kart baslik="Sürüm geçmişi" simge="layers"><SiparisSurumleri siparis={s} /></Kart>, projeler: <SiparisProjeleri siparis={s} /> };
        return (
          <>
            <Sekmeler etiket={`${s.no} bölümleri`} sekmeler={sekmeler} secili={secili} sec={bolumYaz} />
            <div className="tc-sp-sekme-govde">{bolumler[secili]}</div>
          </>
        );
      })()}

      {komut === 'onayla' && <SiparisOnayPenceresi siparis={s} kapat={kapat} />}
      {iptalEngelli && akisVeri !== undefined && <IptalEngeli no={s.no} akis={akisVeri} vazgec={kapat} tamamla={() => komutYaz('kapat')} />}
      {komut !== null && komut !== 'onayla' && komut !== 'arsivden-cikar' && !iptalEngelli && (
        <OnayPenceresi
          acik
          baslik={KOMUT_METNI[komut].baslik}
          onayMetni={KOMUT_METNI[komut].dugme}
          tehlikeli={GEREKCELI.has(komut)}
          yukleniyor={gonder.isPending}
          vazgec={kapat}
          onayla={() => {
            if (GEREKCELI.has(komut) && neden.trim() === '') { hataYaz(komut === 'iptal' ? 'İptal nedeni zorunlu.' : 'Onayı geri alma nedeni zorunlu.'); return; }
            if (komut === 'kapat' && kapanisEksikleri.length > 0 && neden.trim() === '') { hataYaz('Eksikle kapatmak için gerekçe zorunlu.'); return; }
            hataYaz(null);
            gonder.mutate({ k: komut, surum: s.surum });
          }}
        >
          <div className="tc-sp-yigin">
            <p>{`${s.no}: ${KOMUT_METNI[komut].govde}`}</p>
            {GEREKCELI.has(komut) && <GeriAlmaUyarisi siparisId={s.id} iptal={komut === 'iptal'} />}
            {GEREKCELI.has(komut) && (
              <CokSatir etiket={komut === 'iptal' ? 'İptal nedeni' : 'Geri alma nedeni'} required value={neden} onChange={(o) => nedenYaz(o.target.value)} maxLength={500} />
            )}
            {komut === 'kapat' && <KapanisEksikleri siparisId={id} akis={akis} neden={neden} nedenYaz={nedenYaz} iptalEt={emirIptal} iptalEtYaz={emirIptalYaz} />}
            {hata !== null && <p className="tc-sp-hata" role="alert">{hata}</p>}
          </div>
        </OnayPenceresi>
      )}
      {formAcik && <SiparisFormuPenceresi acik kapat={() => formAcikYaz(false)} siparis={s} fiyatGorur={fiyatGorur} />}
    </section>
  );
}
