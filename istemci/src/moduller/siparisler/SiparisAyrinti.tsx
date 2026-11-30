import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import type { SiparisAyrintisi, SiparisSatiri } from '#paylasilan/sozlesme/siparisler.ts';
import { EMIR_TURU_ADLARI } from '#paylasilan/sozlesme/emir-turleri.ts';
import { LogoBagi, CokSatir, Dugme, DurumKutusu, Kart, KilitliDeger, KilitliSutunNotu, KlasorBaglantisi, OnayPenceresi, Rozet, Tablo, YETKI_ADI, useBildirim, type Sutun, LogoRozeti, useLogoRozetleri } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BAGLI_ROZETI, SIPARIS_DURUMU, fiyatMetni, kalanGun, miktarMetni, paraMetni, tarihMetni, zamanMetni } from './gorunum.ts';
import { LogoCariHazirligi } from './LogoCariHazirligi.tsx';
import { SayfaBasligi } from './SayfaBasligi.tsx';
import { SiparisCarpani } from './SiparisCarpani.tsx';
import { SiparisProjeleri } from './SiparisProjeleri.tsx';
import { AsamaRozeti, SiparisAkisi, useSiparisAkisi } from './SiparisAkisi.tsx';
import { SiparisSurumleri } from './SiparisSurumleri.tsx';
import { SiparisTerminOnerileri } from './SiparisTerminOnerileri.tsx';
import { GeriAlmaUyarisi, SiparisOnayPenceresi } from './SiparisAcilisi.tsx';
import { KalemMetni } from './MalzemeSecici.tsx';
import { surumCakismasiMi, useFiyatGorur, useOnaylayabilir, useYazabilir, yazmaIletisi } from './yazma.ts';
import { useOnayOdagi } from './onay-odagi.ts';
import './siparisler.css';

type Komut = 'onayla' | 'kapat' | 'iptal' | 'onay-geri-al' | 'arsivle' | 'arsivden-cikar';

const KOMUT_METNI: Record<Komut, { baslik: string; dugme: string; basari: string; govde: string }> = {
  onayla: { baslik: 'Siparişi onayla', dugme: 'Onayla', basari: 'Sipariş onaylandı.', govde: 'Onaylanınca satırlar ve tutarlar değişmez.' },
  // Kapatma işin bittiğini, iptal hiç yapılmayacağını söyler; ikisi de "pencereyi kapat / formdan vazgeç" ile karışmasın diye adları sonucu anar.
  kapat: {
    baslik: 'Siparişi tamamlandı olarak kapat', dugme: 'Tamamlandı olarak kapat', basari: 'Sipariş tamamlandı olarak kapandı.',
    govde: 'Teslimat ve fatura bittiyse kullanın. Sipariş satış raporlarında ve beklenen tahsilatta kalır; yeniden açılmaz.',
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
const GEREKCELI: ReadonlySet<Komut> = new Set(['iptal', 'onay-geri-al']);

// SIP-41: eksik listesi ve gerekçe. Eksikler okunamadıysa gerekçe alanı yine açıktır; kapatmada sunucu denetler.
function KapanisEksikleri({ akis, neden, nedenYaz }: { akis: ReturnType<typeof useSiparisAkisi>; neden: string; nedenYaz: (n: string) => void }) {
  const eksik = akis.data?.kapanisEksikleri;
  if (eksik !== undefined && eksik.length === 0) {
    return <p className="tc-sp-bildirim tc-sp-bildirim-tamam" role="status"><strong>Teslimat ve fatura tamam</strong> Sipariş doğrudan kapanır.</p>;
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
      <CokSatir etiket="Kapanış gerekçesi" required={eksik !== undefined} value={neden} onChange={(o) => nedenYaz(o.target.value)} maxLength={500} />
    </>
  );
}

function Ozellik({ ad, children }: { ad: string; children: ReactNode }) {
  return (
    <div className="tc-sp-ozellik">
      <dt>{ad}</dt>
      <dd>{children}</dd>
    </div>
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
  const [hata, hataYaz] = useState<string | null>(null);

  const siparis = useQuery({
    queryKey: anahtarlar.siparis(id),
    queryFn: () => api.get<SiparisAyrintisi>(`/siparisler/${id}`),
    enabled: Number.isInteger(id) && id > 0,
  });
  useOnayOdagi(siparis.data !== undefined);
  const akis = useSiparisAkisi({ id, durum: siparis.data?.durum ?? 'taslak' });
  const kapanisEksikleri = akis.data?.kapanisEksikleri ?? [];
  const gerekceli = (k: Komut): boolean => GEREKCELI.has(k) || (k === 'kapat' && neden.trim() !== '');

  const kapat = () => { komutYaz(null); nedenYaz(''); hataYaz(null); };
  const gonder = useMutation({
    mutationFn: ({ k, surum }: { k: Komut; surum: number }) =>
      api.post<SiparisAyrintisi>(`/siparisler/${id}/${k}`, gerekceli(k) ? { surum, neden: neden.trim() } : { surum }),
    onSuccess: (cevap, { k }) => {
      istemci.setQueryData(anahtarlar.siparis(id), cevap);
      void istemci.invalidateQueries({ queryKey: anahtarlar.siparisAkisi(id) });
      void istemci.invalidateQueries({ queryKey: anahtarlar.siparisListeleri });
      if (k === 'arsivle') {
        bildir('tamam', `${cevap.no} ${KOMUT_METNI.arsivle.basari}`);
        kapat();
        void gezin('/siparisler');
        return;
      }
      bildir('tamam', KOMUT_METNI[k].basari);
      kapat();
    },
    onError: (h) => {
      hataYaz(yazmaIletisi(h, 'İşlem yapılamadı.'));
      if (surumCakismasiMi(h)) void istemci.invalidateQueries({ queryKey: anahtarlar.siparis(id) });
    },
  });

  // 3344: Logo'ya gidiş rozeti başlıkta; nedeni rozetin ipucunda ve listede.
  const logo = useLogoRozetleri('satis-siparisi', Number.isSafeInteger(id) && id > 0 ? [id] : []);
  if (siparis.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (siparis.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(siparis.error, 'Sipariş alınamadı')} yenile={() => { void siparis.refetch(); }} />;
  const s = siparis.data;
  const durum = SIPARIS_DURUMU[s.durum];
  const acik = s.durum === 'taslak' || s.durum === 'onayli';
  const kalan = acik ? kalanGun(s.termin) : null;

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
      hucre: (m) => (m.revizyon?.yururlukte === false && m.eskiRevizyonGerekcesi !== null ? (
        <span className="tc-sp-kalem-termin">
          <KalemMetni ad={m.malzemeAdi} aciklamalar={m.aciklamalar} />
          <span className="tc-sp-ipucu">{`Eski revizyon gerekçesi: ${m.eskiRevizyonGerekcesi}`}</span>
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
          {tarihMetni(m.termin ?? s.termin)}
          {m.termin === null || m.termin === s.termin ? <Rozet ton="pasif" gorunum="cizgi">Sipariş termini</Rozet> : <Rozet ton="uyari" gorunum="cizgi">Elle</Rozet>}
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
    { anahtar: 'tutar', baslik: 'Tutar', hizala: 'sag', kirilmaz: true, hucre: (m) => paraMetni(m.tutar, s.paraBirimi) },
  ];
  const sutunlar = fiyatGorur ? tumSutunlar : tumSutunlar.filter((k) => k.anahtar !== 'fiyat' && k.anahtar !== 'tutar');
  const fiyatsizKalem = s.satirlar.filter((m) => m.birimFiyat === null).length;
  const sifirFiyatliKalem = s.satirlar.filter((m) => m.birimFiyat !== null && Number(m.birimFiyat) === 0).length;

  const duzenlenebilir = yazabilir && s.durum === 'taslak';
  const emreBagliVar = s.satirlar.some((m) => m.emreBagli);
  const arsivde = s.arsiv !== null;
  const islemler = arsivde ? (
    <>
      <KlasorBaglantisi tur="siparis" id={s.id} />
      {onaylayabilir && (
        <Dugme tur="birincil" simge="rotate" yukleniyor={gonder.isPending} onClick={() => gonder.mutate({ k: 'arsivden-cikar', surum: s.surum })}>Arşivden çıkar</Dugme>
      )}
    </>
  ) : (
    <>
      <KlasorBaglantisi tur="siparis" id={s.id} />
      {duzenlenebilir && <Dugme simge="edit" onClick={() => { void gezin(`/siparisler/${s.id}/duzenle`); }}>Düzenle</Dugme>}
      {onaylayabilir && s.durum === 'taslak' && <Dugme tur="birincil" simge="check" data-onay-eylemi="onayla" onClick={() => komutYaz('onayla')}>Onayla</Dugme>}
      {/* SIP-40 (3427-4 a): onaylı sipariş taslağa dönmeden yeni sürümle düzenlenir; onayı geri almak kalem ve miktar içindir. */}
      {onaylayabilir && s.durum === 'onayli' && <Dugme simge="edit" title="Fiyat, termin ve açıklama değişir; kayıt yeni sürüm olur" onClick={() => { void gezin(`/siparisler/${s.id}/yeni-surum`); }}>Düzenle</Dugme>}
      {onaylayabilir && s.durum === 'onayli' && <Dugme simge="rotate" onClick={() => komutYaz('onay-geri-al')}>Onayı geri al</Dugme>}
      {onaylayabilir && s.durum === 'onayli' && <Dugme tur="birincil" simge="flag" title="Teslimat ve fatura bitti; sipariş tamamlandı sayılır" onClick={() => komutYaz('kapat')}>Tamamlandı olarak kapat</Dugme>}
      {onaylayabilir && s.durum === 'iptal' && <Dugme simge="box" title="Listeden kaldırır; kayıt Arşiv sekmesinde kalır" onClick={() => komutYaz('arsivle')}>Arşive kaldır</Dugme>}
      {onaylayabilir && acik && <Dugme tur="tehlike" simge="stop" title="Sipariş yapılmayacak; raporlardan ve tahsilattan çıkar" onClick={() => komutYaz('iptal')}>Siparişi iptal et</Dugme>}
    </>
  );

  return (
    <section className="tc-sp">
      <SayfaBasligi
        baslik={s.no}
        alt={`${s.firmaAd ?? `Firma ${s.firmaId}`}, ${tarihMetni(s.siparisTarihi)} tarihli sipariş.`}
        ek={<><Rozet ton={durum.ton}>{durum.etiket}</Rozet>{s.durum === 'onayli' && <AsamaRozeti asama={akis.data?.asama} terminRiski={akis.data?.terminRiski} />}<LogoRozeti bilgi={logo.durum(id)} hata={logo.hata} baslik /><LogoCariHazirligi firmaId={s.firmaId} logoda={logo.hazir || logo.hata ? logo.durum(id)?.durum === 'logoda' : null} crm={false} /><LogoBagi tur="satis-siparisi" id={id} bilgi={logo.durum(id)} />{s.topluYukleme === true && <Rozet ton="pasif">Excel'den yüklendi</Rozet>}{s.logoBaglanacak === true && logo.durum(id)?.durum !== 'logoda' && <Rozet ton="bilgi">Logo'ya bağlanacak</Rozet>}</>}
        geriYol="/siparisler"
        geriMetni="Siparişlere dön"
        islemler={islemler}
      />

      {s.durum === 'taslak' && !emreBagliVar && (
        <p className="tc-sp-bildirim" role="status"><strong>Taslak sipariş</strong> Onaylanana kadar düzenlenebilir; onaylanınca satırlar değişmez.{!onaylayabilir && <> {ONAYLAYAN_BILGISI}</>}</p>
      )}
      {s.durum === 'taslak' && emreBagliVar && (
        <p className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status">
          <strong>Onay geri alındı</strong> Üretim emri, satın alma talebi ya da sevk işi açılmış kalemlerde yalnız termin değişir. Yeniden onaylanana kadar bu siparişten proje ya da emir açılmaz.{!onaylayabilir && <> {ONAYLAYAN_BILGISI}</>}
        </p>
      )}
      {fiyatGorur && s.durum === 'taslak' && sifirFiyatliKalem > 0 && (
        <p className="tc-sp-bildirim" role="status"><strong>{`${sifirFiyatliKalem} kalemin fiyatı 0`}</strong> Onaylamadan önce kalemin bedelsiz olduğunu doğrulayın.</p>
      )}
      {fiyatGorur && s.durum === 'taslak' && fiyatsizKalem > 0 && (
        <p className="tc-sp-bildirim tc-sp-bildirim-hata" role="status"><strong>{`${fiyatsizKalem} kalemin fiyatı yok`}</strong> Fiyatlar girilmeden sipariş onaylanamaz.</p>
      )}
      {s.durum === 'onayli' && (
        <p className="tc-sp-bildirim" role="status"><strong>Sipariş onaylandı</strong> {s.onayZamani === null ? '' : zamanMetni(s.onayZamani)}</p>
      )}
      {s.durum === 'kapandi' && <p className="tc-sp-bildirim" role="status"><strong>Sipariş tamamlandı olarak kapandı</strong></p>}
      {s.arsiv !== null && (
        <p className="tc-sp-bildirim" role="status">
          <strong>Sipariş arşivde</strong> {`${s.arsiv.kisi ?? '—'} · ${zamanMetni(s.arsiv.an)}. Listede yalnız Arşiv sekmesinde görünür.`}
        </p>
      )}
      {s.durum === 'iptal' && (
        <p className="tc-sp-bildirim tc-sp-bildirim-hata" role="status"><strong>Sipariş iptal edildi</strong> {s.iptalNedeni ?? ''}</p>
      )}

      <Kart baslik="Sipariş bilgileri">
        <dl className="tc-sp-ozellikler">
          <Ozellik ad="Firma">{s.firmaAd ?? `Firma ${s.firmaId}`}</Ozellik>
          <Ozellik ad="Müşteri sipariş no">{s.musteriSiparisNo ?? '—'}</Ozellik>
          <Ozellik ad="Sipariş tarihi">{tarihMetni(s.siparisTarihi)}</Ozellik>
          <Ozellik ad="Termin">
            {tarihMetni(s.termin)}
            {kalan && <span className={kalan.gecikti ? 'tc-sp-gecikme' : 'tc-sp-soluk'}> · {kalan.metin}</span>}
          </Ozellik>
          <Ozellik ad="Para birimi">{s.paraBirimi}</Ozellik>
          <Ozellik ad="KDV oranı">{`%${miktarMetni(s.kdvOrani)}`}</Ozellik>
          <Ozellik ad="Ödeme koşulu">{s.odemeKosulu ?? '—'}</Ozellik>
          <Ozellik ad="Ödeme vadesi">{!fiyatGorur ? <KilitliDeger yetki={YETKI_ADI.siparisFiyati} /> : s.odemeVadesiGun === null ? '—' : `${s.odemeVadesiGun} gün`}</Ozellik>
          <Ozellik ad="Gecikme cezası">{!fiyatGorur ? <KilitliDeger yetki={YETKI_ADI.siparisFiyati} /> : s.cezaOraniGun === null ? '—' : `%${miktarMetni(s.cezaOraniGun)} / gün`}</Ozellik>
          <Ozellik ad="Ceza tavanı">{!fiyatGorur ? <KilitliDeger yetki={YETKI_ADI.siparisFiyati} /> : s.cezaTavaniOrani === null ? '—' : `%${miktarMetni(s.cezaTavaniOrani)}`}</Ozellik>
          <Ozellik ad="Açıklama">{s.aciklama ?? '—'}</Ozellik>
        </dl>
      </Kart>

      <Kart
        baslik="Kalemler"
        sag={<GecmisDugmesi kayitlar={s.satirlar.map((m) => ({ tablo: 'siparisler_siparis_satiri', anahtar: { id: m.id } }))} />}
      >
        {!fiyatGorur && <KilitliSutunNotu ne="Birim fiyat ve tutar sütunları" yetki={YETKI_ADI.siparisFiyati} />}
        <Tablo etiket="Sipariş kalemleri" sutunlar={sutunlar} satirlar={s.satirlar} satirAnahtari={(m) => m.id} bosMesaj="Satır yok." />
        {!fiyatGorur ? (
          <dl className="tc-sp-toplamlar">
            <div className="tc-sp-genel"><dt>Genel toplam</dt><dd><KilitliDeger yetki={YETKI_ADI.siparisFiyati} /></dd></div>
          </dl>
        ) : (
          <dl className="tc-sp-toplamlar">
            <div><dt>Ara toplam</dt><dd>{paraMetni(s.araToplam, s.paraBirimi)}</dd></div>
            <div><dt>{`KDV (%${miktarMetni(s.kdvOrani)})`}</dt><dd>{paraMetni(s.kdvTutari, s.paraBirimi)}</dd></div>
            <div className="tc-sp-genel"><dt>Genel toplam</dt><dd>{paraMetni(s.genelToplam, s.paraBirimi)}</dd></div>
          </dl>
        )}
      </Kart>

      <SiparisSurumleri siparis={s} />

      <SiparisTerminOnerileri siparisId={s.id} />

      <SiparisAkisi siparis={s} />

      <SiparisCarpani siparis={s} />

      <SiparisProjeleri siparis={s} />

      {komut === 'onayla' && <SiparisOnayPenceresi siparis={s} kapat={kapat} />}
      {komut !== null && komut !== 'onayla' && komut !== 'arsivden-cikar' && (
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
            {komut === 'kapat' && <KapanisEksikleri akis={akis} neden={neden} nedenYaz={nedenYaz} />}
            {hata !== null && <p className="tc-sp-hata" role="alert">{hata}</p>}
          </div>
        </OnayPenceresi>
      )}
    </section>
  );
}
