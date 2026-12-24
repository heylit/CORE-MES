import { useState, type ReactNode } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  EPOSTA_ALT_BILGI_EN_UZUN, EPOSTA_ALT_SATIR_EN_UZUN, EPOSTA_BASLIK_EN_UZUN, EPOSTA_DUGME_EN_UZUN, EPOSTA_DUGME_RENKLERI, EPOSTA_DUGME_RENK_ADLARI, EPOSTA_SATIR_ADI_EN_UZUN, EPOSTA_UST_BANT_EN_UZUN, EPOSTA_VARSAYILAN_ALT_SATIR, type EpostaDugmeRengi, type EpostaDuzeni, EPOSTA_GOVDE_EN_UZUN, EPOSTA_KIP_ADLARI, EPOSTA_KONU_ADLARI,
  EPOSTA_KONU_EN_UZUN, EPOSTA_SABLON_AD_EN_UZUN, EPOSTA_SERITLERI, EPOSTA_SERIT_ADLARI, EPOSTA_SIMGELERI, EPOSTA_TABLO_ADLARI, EPOSTA_TABLO_ALANLARI,
  EPOSTA_VARSAYILAN_DUGME, EPOSTA_YER_TUTUCULARI, turKonusu, bilinmeyenYerTutucular, epostaOrnekDegerleri, sablonDoldur, type EpostaKonusu, type EpostaSablonIcerigi,
  type EpostaSeridi, type EpostaSimgesi, type EpostaSonucu, type EpostaTabloAlani, type EpostaYerTutucusu,
} from '#paylasilan/sozlesme/eposta-sabitleri.ts';
import { EPOSTA_OLAY_SABLONLARI, olaySablonluMu } from '#paylasilan/sozlesme/eposta-olay-sablonlari.ts';
import type {
  EpostaDefterCevabi, EpostaDefterSatiri, EpostaDenemeCevabi, EpostaDurumuCevabi, EpostaOzelSablonu, EpostaSablonlariCevabi, EpostaSablonu,
  EpostaSinamaCevabi, EpostaTetikleyicileriCevabi,
} from '#paylasilan/sozlesme/bildirim-eposta.ts';
import {
  CokSatir, Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, OnayPenceresi, Rozet, SayiKarti, Secim, Sekmeler, Simge, Tablo, useBildirim,
  type RozetTonu, type Sekme, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';
import { useKurumLogosu } from '../../ortak/veri/kurum-logosu.ts';
import { useKurallar } from './BildirimKurallari.tsx';
import type { AyarListesiEki } from './SistemAyarlari.tsx';
import { BelgeEpostasi } from './BelgeEpostasi.tsx';
import { useAyrilma } from './kaydedilmemis.tsx';
import { ANAHTAR, SIMGE } from './eposta-ortak.ts';
import { KurulumBilgisi } from './KurulumBilgisi.tsx';
import { ILK_OLAY, OlaySablonListesi, OlaySablonu } from './OlaySablonlari.tsx';
import './eposta.css';

// E-posta kanalı (ADR 0015, 3397): sunucu bağlantısı ortam değişkenindedir ve burada yalnız okunur; şablonlar, gönderim ayarları ve
// gönderim defteri buradadır; ekran Bildirim ayarlarının E-posta sekmesidir (3456). Olay başına e-posta ayarı Olaylar sekmesindedir. Uçlar `bildirim.eposta-yonet` ister.
type EpostaSekmesi = 'sablonlar' | 'belge' | 'sunucu' | 'defter';
const SEKMELER: readonly Sekme<EpostaSekmesi>[] = [
  { anahtar: 'sablonlar', baslik: 'Şablonlar', simge: 'edit' },
  // 4425: satın alma belgelerinin e-postası (kişi hesapları, belge şablonları).
  { anahtar: 'belge', baslik: 'Belge e-postası', simge: 'file' },
  { anahtar: 'sunucu', baslik: 'Sunucu', simge: 'mail' },
  { anahtar: 'defter', baslik: 'Gönderim defteri', simge: 'list' },
];

const SONUC_ADI: Record<EpostaSonucu, string> = { gonderildi: 'Gönderildi', gonderilemedi: 'Gönderilemedi', atlandi: 'Atlandı' };
const SONUC_TONU: Record<EpostaSonucu, RozetTonu> = { gonderildi: 'tamam', gonderilemedi: 'hata', atlandi: 'pasif' };
const YER_TUTUCU_ADI: Record<EpostaYerTutucusu, string> = {
  alici_adi: 'Alıcı adı', olay: 'Olay', kayit_no: 'Kayıt no', tarih: 'Tarih', gecikme_gunu: 'Gecikme günü', istasyon: 'İstasyon', kayit_baglantisi: 'Kayıt bağlantısı',
  onem: 'Önem', kademe: 'Kademe', kayit_basligi: 'Kayıt başlığı (toplantı)', zaman_araligi: 'Zaman (toplantı)', yer: 'Yer (toplantı)', duzenleyen: 'Düzenleyen (toplantı)',
  miktar: 'Miktar', son_tarih: 'İstenen tarih', oncelik: 'Öncelik', islem_yapan: 'İşlemi yapan', firma: 'Firma', bagli_kayit: 'Bağlı kayıt', sonuc: 'Sonuç',
};
const SIMGE_ADI: Record<EpostaSimgesi, string> = {
  cart: 'Sepet', 'clipboard-check': 'Onaylı liste', tag: 'Etiket', calendar: 'Takvim', route: 'Rota', clock: 'Saat', bell: 'Zil', alert: 'Uyarı',
};

const zaman = (deger: string) => new Date(deger).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

export function EpostaAyarlari({ gonderimAyarlari, belgeAyarlari }: { gonderimAyarlari: (ek: AyarListesiEki) => ReactNode; belgeAyarlari?: (ek: AyarListesiEki) => ReactNode }) {
  const [secili, setSecili] = useState<EpostaSekmesi>('sablonlar');
  const ayril = useAyrilma();
  return (
    <div className="tc-eposta">
      <Sekmeler etiket="E-posta" sekmeler={SEKMELER} secili={secili} sec={(s) => { ayril(() => { setSecili(s); }); }} />
      <div className="tc-ayar-bolum" role="tabpanel" aria-label={SEKMELER.find((s) => s.anahtar === secili)?.baslik}>
        {secili === 'sablonlar' && <EpostaSablonlari />}
        {secili === 'belge' && <BelgeEpostasi ayarlar={belgeAyarlari ?? (() => null)} />}
        {secili === 'sunucu' && <Sunucu gonderimAyarlari={gonderimAyarlari} />}
        {secili === 'defter' && <Defter />}
      </div>
    </div>
  );
}

// --- Sunucu -------------------------------------------------------------------------------------------------------------

function KilitliSatir({ baslik, deger, aciklama = 'Sunucunun ortam ayarındadır; buradan değişmez.' }: { baslik: string; deger: string | null; aciklama?: string }) {
  return (
    <li className="tc-ayar">
      <div className="tc-ayar-metin">
        <p className="tc-ayar-baslik">{baslik}</p>
        <p className="tc-ayar-aciklama">{aciklama}</p>
      </div>
      <p className="tc-eposta-kilitli"><Simge ad="lock" boyut="k" /> {deger ?? 'Tanımlı değil'}</p>
    </li>
  );
}

function Sunucu({ gonderimAyarlari }: { gonderimAyarlari: (ek: AyarListesiEki) => ReactNode }) {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const durum = useQuery({ queryKey: ANAHTAR.durum, queryFn: () => api.get<EpostaDurumuCevabi>('/bildirimler/eposta/durum') });
  const deneme = useMutation({
    mutationFn: () => api.post<EpostaDenemeCevabi>('/bildirimler/eposta/deneme', {}),
    onSuccess: (r) => {
      bildir(r.sonuc === 'gonderildi' ? 'tamam' : 'hata', r.sonuc === 'gonderildi' ? 'Deneme e-postası iş adresinize gönderildi.' : `Deneme e-postası gitmedi: ${r.neden ?? SONUC_ADI[r.sonuc]}`);
      void durum.refetch();
    },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Deneme e-postası gönderilemedi.')); },
  });
  const sina = useMutation({
    mutationFn: () => api.post<EpostaSinamaCevabi>('/bildirimler/eposta/sina', {}),
    onSuccess: (r) => { bildir(r.tamam ? 'tamam' : 'hata', r.tamam ? 'Posta sunucusuna bağlanıldı.' : `Bağlantı kurulamadı: ${r.neden ?? ''}`); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Bağlantı sınanamadı.')); },
  });

  if (durum.isPending) return <Kart baslik="Posta sunucusu"><DurumKutusu durum="yukleniyor" /></Kart>;
  if (durum.isError) {
    return (
      <Kart baslik="Posta sunucusu">
        <DurumKutusu durum="hata" mesaj={hataIletisi(durum.error, 'E-posta durumu alınamadı.')} yenile={() => { void durum.refetch(); }} />
      </Kart>
    );
  }
  const d = durum.data;
  const hazir = d.ortam === 'hazir';
  const rozet = !hazir ? <Rozet ton="pasif">Tanımsız</Rozet> : d.ayarAcik ? <Rozet ton="tamam">Açık</Rozet> : <Rozet ton="uyari">Kapalı</Rozet>;
  return (
    <>
      <Kart baslik="Posta sunucusu" sag={rozet}>
        {!hazir && (
          <p className="tc-ayar-aciklama">
            {EPOSTA_KIP_ADLARI[d.kip]} adresi sunucuda tanımlı değil; bilgi işlem tanımlar. Tanımlanana dek e-posta kuyruğa girmez ve gönderilmez. Sunucu türü aşağıdaki gönderim ayarlarından değişir.
          </p>
        )}
        {hazir && !d.ayarAcik && (
          <p className="tc-ayar-aciklama">Gönderim kapalıyken e-postalar kuyrukta bekler; açılınca sırayla gider.</p>
        )}
        <div className="tc-eposta-sayilar">
          <SayiKarti baslik="Kuyrukta" simge="clock" sayi={d.kuyrukta} />
          <SayiKarti baslik="Son 24 saatte giden" simge="mail" sayi={d.son24Gonderilen} />
          <SayiKarti baslik="Son 24 saatte hata" simge="alert" sayi={d.son24Hata} ton="hata" />
          <SayiKarti baslik="İş e-postası olmayan kişi" simge="users" sayi={d.epostasizKisi} ton="uyari" altMetin="İK kartında iş e-postası" />
        </div>
        <ul className="tc-ayarlar" aria-label="Sunucu bağlantısı">
          <KilitliSatir baslik="Sunucu türü" deger={EPOSTA_KIP_ADLARI[d.kip]} aciklama="Aşağıdaki gönderim ayarlarından seçilir; adresi bilgi işlem sunucuya yazar." />
          <KilitliSatir baslik="Sunucu adresi" deger={d.adres} />
          <KilitliSatir baslik="Güvenlik" deger={d.guvenlik === null ? null : d.guvenlik === 'yok' ? 'Şifresiz' : d.guvenlik.toUpperCase()} />
          <KilitliSatir baslik="İzinli alan adları" deger={d.alanAdlari.length === 0 ? null : d.alanAdlari.join(', ')} />
          <KilitliSatir baslik="Gönderen adres" deger={d.gonderen} />
        </ul>
        <p className="tc-ayar-aciklama">
          {d.sonGonderim === null ? 'Henüz e-posta gönderilmedi.' : `Son gönderim: ${zaman(d.sonGonderim)}`}
        </p>
        <div className="tc-eposta-eylemler">
          <Dugme simge="mail" disabled={!hazir} yukleniyor={deneme.isPending} onClick={() => { deneme.mutate(); }}>Kendime deneme gönder</Dugme>
          <Dugme simge="check" disabled={!hazir} yukleniyor={sina.isPending} onClick={() => { sina.mutate(); }}>Bağlantıyı sına</Dugme>
        </div>
        <KurulumBilgisi>
          Kurum içi sunucu ya da yerel aktarıcı adresi: TMIV2_POSTA_SUNUCUSU. Dış posta servisi adresi: TMIV2_POSTA_DIS_SUNUCUSU.
          Kişilerin posta hesabı şifreleme anahtarı: TMIV2_POSTA_HESAP_ANAHTARI.
        </KurulumBilgisi>
      </Kart>
      {gonderimAyarlari({
        // Açmak kuyruğu hemen gönderir; dış servise geçmek ve ayrıntıyı oradan göndermek içeriği firma dışına çıkarır: üçü de önce onay ister.
        onayMetni: (anahtar, deger) => {
          if (anahtar === 'bildirim.eposta' && deger === true) {
            return hazir
              ? `Gönderimi aç: kuyruktaki ${String(d.kuyrukta)} e-posta ${EPOSTA_KIP_ADLARI[d.kip]} üzerinden hemen gidecek.`
              : `Gönderimi aç: ${EPOSTA_KIP_ADLARI[d.kip]} adresi sunucuda tanımlanınca e-postalar gitmeye başlar.`;
          }
          if (anahtar === 'bildirim.eposta-kipi' && deger === 'dis-servis' && d.kip !== 'dis-servis') {
            return `E-postalar bundan sonra ${EPOSTA_KIP_ADLARI['dis-servis']} üzerinden, firma dışındaki sunucudan gidecek.${d.ayarAcik ? ` Gönderim açık; kuyruktaki ${String(d.kuyrukta)} e-posta da bu yoldan gider.` : ''}`;
          }
          if (anahtar === 'bildirim.eposta-dis-ayrinti' && deger === true) {
            return 'E-postalar dış posta servisinden giderken tedarikçi, müşteri ve malzeme adları firma dışındaki sunucudan geçecek.';
          }
          return null;
        },
        kaydedilince: () => { void istemci.invalidateQueries({ queryKey: ANAHTAR.durum }); },
      })}
    </>
  );
}

// --- Şablonlar ----------------------------------------------------------------------------------------------------------

// 3435-2 a: sistem şablonları (konu başına, silinmez, varsayılana döner) ve yöneticinin açtığı şablonlar. Olay şablonu tetikleyiciden seçer.
export type SablonSecimi = { tur: 'olay'; anahtar: string; ilk?: true } | { tur: 'sistem'; konu: EpostaKonusu } | { tur: 'ozel'; id: number } | { tur: 'yeni'; ad: string; icerik: EpostaSablonIcerigi };
const icerigi = (s: EpostaSablonu | EpostaOzelSablonu): EpostaSablonIcerigi => ({
  simge: s.simge, konuKalibi: s.konuKalibi, baslikKalibi: s.baslikKalibi, govde: s.govde, tabloAlanlari: s.tabloAlanlari,
  dugmeYazisi: s.dugmeYazisi, onayDugmesi: s.onayDugmesi, altBilgi: s.altBilgi, serit: s.serit, logo: s.logo, duzen: s.duzen,
});

export function EpostaSablonlari() {
  const liste = useQuery({ queryKey: ANAHTAR.sablonlar, queryFn: () => api.get<EpostaSablonlariCevabi>('/bildirimler/eposta/sablonlar') });
  const tetik = useQuery({ queryKey: ANAHTAR.tetikleyiciler, queryFn: () => api.get<EpostaTetikleyicileriCevabi>('/bildirimler/eposta/tetikleyiciler') });
  const kurallar = useKurallar(true);
  const [secim, setSecim] = useState<SablonSecimi>({ tur: 'olay', anahtar: ILK_OLAY, ilk: true });
  if (liste.isPending) return <Kart baslik="Şablonlar"><DurumKutusu durum="yukleniyor" /></Kart>;
  if (liste.isError) {
    return (
      <Kart baslik="Şablonlar">
        <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Şablonlar alınamadı.')} yenile={() => { void liste.refetch(); }} />
      </Kart>
    );
  }
  const { satirlar, ozel } = liste.data;
  const sistem = secim.tur === 'sistem' ? satirlar.find((s) => s.konu === secim.konu) : undefined;
  const ozelSablon = secim.tur === 'ozel' ? ozel.find((s) => s.id === secim.id) : undefined;
  const olaylar = tetik.data?.satirlar ?? [];
  const grupSayisi = ozelSablon ? (kurallar.data?.kurallar ?? []).filter((k) => k.epostaSablonId === ozelSablon.id).length : 0;
  const kullananlar = sistem ? olaylar.filter((o) => o.sablonId === null && o.konu === sistem.konu && !olaySablonluMu(o.tur))
    : ozelSablon ? olaylar.filter((o) => o.sablonId === ozelSablon.id) : [];
  const olay = kullananlar[0]?.baslik ?? 'Örnek olay';
  const kaynak = sistem ?? ozelSablon;
  const kopyala = () => {
    if (kaynak) setSecim({ tur: 'yeni', ad: `${'ad' in kaynak ? kaynak.ad : EPOSTA_KONU_ADLARI[kaynak.konu]} (kopya)`.slice(0, EPOSTA_SABLON_AD_EN_UZUN), icerik: icerigi(kaynak) });
  };
  const genel = satirlar.find((s) => s.konu === 'genel');
  const yeni = () => { if (genel) setSecim({ tur: 'yeni', ad: '', icerik: icerigi(genel) }); };
  const olaySecimi = secim.tur === 'olay' ? secim.anahtar : null;
  const secili = (s: SablonSecimi) => (s.tur === 'sistem' && secim.tur === 'sistem' && s.konu === secim.konu) || (s.tur === 'ozel' && secim.tur === 'ozel' && s.id === secim.id);
  return (
    <Kart
      baslik="Şablonlar"
      sag={(
        <div className="tc-eposta-eylemler">
          <Dugme simge="file" disabled={kaynak === undefined} onClick={kopyala}>Kopyala</Dugme>
          <Dugme simge="plus" disabled={genel === undefined} onClick={yeni}>Yeni şablon</Dugme>
        </div>
      )}
    >
      <p className="tc-ayar-aciklama">
        Her e-posta olayının şablonuyla gider; şablonu olmayan olay konusunun şablonunu kullanır. Fiyat hiçbir e-postaya yazılmaz; firma adı yalnız
        uygulamada görebilen kişiye gider.
      </p>
      <div className="tc-eposta-sablonlar">
        <div className="tc-eposta-sablon-gruplari">
          <OlaySablonListesi secili={olaySecimi} sec={(anahtar) => { setSecim({ tur: 'olay', anahtar }); }} olaylar={olaylar} />
          <h3 className="tc-eposta-liste-basligi">Konu şablonları ve kendi şablonların</h3>
          <ul className="tc-eposta-sablon-listesi" aria-label="Şablonlar">
            {satirlar.map((s) => (
              <li key={s.konu}>
                <button type="button" className="tc-eposta-sablon-secimi" aria-current={secili({ tur: 'sistem', konu: s.konu }) || undefined} onClick={() => { setSecim({ tur: 'sistem', konu: s.konu }); }}>
                  <Simge ad={SIMGE[s.simge]} boyut="k" />
                  <span>
                    <span className="tc-eposta-sablon-adi">{EPOSTA_KONU_ADLARI[s.konu]}</span>
                    <span className="tc-ayar-aciklama">Sistem şablonu · {s.olaySayisi} olay{s.surum === null ? '' : ' · değiştirildi'}</span>
                  </span>
                </button>
              </li>
            ))}
            {ozel.map((s) => (
              <li key={s.id}>
                <button type="button" className="tc-eposta-sablon-secimi" aria-current={secili({ tur: 'ozel', id: s.id }) || undefined} onClick={() => { setSecim({ tur: 'ozel', id: s.id }); }}>
                  <Simge ad={SIMGE[s.simge]} boyut="k" />
                  <span>
                    <span className="tc-eposta-sablon-adi">{s.ad}</span>
                    <span className="tc-ayar-aciklama">Yeni · {s.olaySayisi} olay</span>
                  </span>
                </button>
              </li>
            ))}
            {secim.tur === 'yeni' && (
              <li><span className="tc-eposta-sablon-secimi" aria-current><Simge ad="plus" boyut="k" /><span className="tc-eposta-sablon-adi">Yeni şablon</span></span></li>
            )}
          </ul>
        </div>
        {olaySecimi !== null && (
          <OlaySablonu key={olaySecimi} anahtar={olaySecimi} gosterilsin={secim.tur === 'olay' && secim.ilk !== true} olaylar={olaylar} ozel={ozel} ozeleGec={(id) => { setSecim({ tur: 'ozel', id }); }} />
        )}
        {sistem && (
          <SablonDuzenleyici
            key={`s:${sistem.konu}:${String(sistem.surum)}`}
            hedef={{ tur: 'sistem', konu: sistem.konu, surum: sistem.surum }}
            icerik={icerigi(sistem)}
            olay={olay}
            kullananlar={kullananlar.map((o) => o.baslik)} grupSayisi={grupSayisi}
            sonra={setSecim}
          />
        )}
        {ozelSablon && (
          <SablonDuzenleyici
            key={`o:${String(ozelSablon.id)}:${String(ozelSablon.surum)}`}
            hedef={{ tur: 'ozel', id: ozelSablon.id, ad: ozelSablon.ad, surum: ozelSablon.surum }}
            icerik={icerigi(ozelSablon)}
            olay={olay}
            kullananlar={kullananlar.map((o) => o.baslik)} grupSayisi={grupSayisi}
            sonra={setSecim}
          />
        )}
        {secim.tur === 'yeni' && (
          <SablonDuzenleyici key={`y:${secim.ad}`} hedef={{ tur: 'yeni', ad: secim.ad }} icerik={secim.icerik} olay={olay} kullananlar={[]} grupSayisi={0} sonra={setSecim} />
        )}
      </div>
    </Kart>
  );
}

type SablonHedefi = { tur: 'sistem'; konu: EpostaKonusu; surum: number | null } | { tur: 'ozel'; id: number; ad: string; surum: number } | { tur: 'yeni'; ad: string };

const SERIT_SINIFI: Record<Exclude<EpostaSeridi, 'yok'>, string> = {
  onem: 'tc-eposta-serit-onem', sari: 'tc-eposta-serit-sari', turuncu: 'tc-eposta-serit-turuncu', kirmizi: 'tc-eposta-serit-kirmizi',
  mavi: 'tc-eposta-serit-mavi', yesil: 'tc-eposta-serit-yesil',
};

function SablonDuzenleyici({ hedef, icerik, olay, kullananlar, grupSayisi, sonra }: {
  hedef: SablonHedefi; icerik: EpostaSablonIcerigi; olay: string; kullananlar: readonly string[]; grupSayisi: number; sonra: (s: SablonSecimi) => void;
}) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [ad, setAd] = useState(hedef.tur === 'sistem' ? '' : hedef.ad);
  const [simge, setSimge] = useState<EpostaSimgesi>(icerik.simge);
  const [serit, setSerit] = useState<EpostaSeridi>(icerik.serit);
  const [konuKalibi, setKonuKalibi] = useState(icerik.konuKalibi);
  const [baslikKalibi, setBaslikKalibi] = useState(icerik.baslikKalibi ?? '');
  const [govde, setGovde] = useState(icerik.govde);
  const [alanlar, setAlanlar] = useState<EpostaTabloAlani[]>(icerik.tabloAlanlari);
  const [dugmeYazisi, setDugmeYazisi] = useState(icerik.dugmeYazisi ?? '');
  const [onayDugmesi, setOnayDugmesi] = useState(icerik.onayDugmesi);
  const [altBilgi, setAltBilgi] = useState(icerik.altBilgi ?? '');
  const [logo, setLogo] = useState(icerik.logo);
  const [ustBant, setUstBant] = useState(icerik.duzen.ustBant ?? '');
  const [onemRozeti, setOnemRozeti] = useState(icerik.duzen.onemRozeti);
  const [altSatir, setAltSatir] = useState(icerik.duzen.altSatir ?? '');
  const [satirAdlari, setSatirAdlari] = useState<EpostaDuzeni['tabloAdlari']>(icerik.duzen.tabloAdlari);
  const [dugmeRengi, setDugmeRengi] = useState<EpostaDugmeRengi>(icerik.duzen.dugmeRengi);
  const kurumLogosu = useKurumLogosu();
  const [silinsin, setSilinsin] = useState(false);
  const govdesi = (varsayilan = false) => ({
    simge, konuKalibi, baslikKalibi, govde, tabloAlanlari: alanlar, dugmeYazisi, onayDugmesi, altBilgi, serit, logo,
    duzen: { ustBant, onemRozeti, altSatir, tabloAdlari: Object.fromEntries(alanlar.flatMap((a) => (satirAdlari[a]?.trim() ? [[a, satirAdlari[a]]] : []))), dugmeRengi },
    ...(varsayilan ? { varsayilan: true } : {}),
  });
  const basari = (guncel: EpostaSablonlariCevabi, mesaj: string, secim?: SablonSecimi) => {
    istemci.setQueryData(ANAHTAR.sablonlar, guncel);
    void istemci.invalidateQueries({ queryKey: ANAHTAR.tetikleyiciler });
    bildir('tamam', mesaj);
    if (secim) sonra(secim);
  };
  const hataVar = (h: unknown) => {
    bildir('hata', hataIletisi(h, 'Şablon kaydedilemedi.'));
    void istemci.invalidateQueries({ queryKey: ANAHTAR.sablonlar });
  };
  const yaz = useMutation({
    mutationFn: (varsayilan: boolean) => {
      if (hedef.tur === 'sistem') return api.post<EpostaSablonlariCevabi>(`/bildirimler/eposta/sablonlar/${hedef.konu}/degistir`, { ...govdesi(varsayilan), surum: hedef.surum });
      if (hedef.tur === 'ozel') return api.post<EpostaSablonlariCevabi>(`/bildirimler/eposta/ozel-sablonlar/${String(hedef.id)}/degistir`, { ad, ...govdesi(), surum: hedef.surum });
      return api.post<EpostaSablonlariCevabi>('/bildirimler/eposta/ozel-sablonlar/yeni', { ad, ...govdesi() });
    },
    onSuccess: (guncel, varsayilan) => {
      if (hedef.tur === 'yeni') {
        const acilan = guncel.ozel.find((o) => o.ad.trim().toLocaleLowerCase('tr') === ad.trim().toLocaleLowerCase('tr'));
        basari(guncel, 'Şablon açıldı.', acilan ? { tur: 'ozel', id: acilan.id } : undefined);
      } else basari(guncel, varsayilan ? 'Şablon varsayılana döndü.' : 'Şablon kaydedildi.');
    },
    onError: hataVar,
  });
  const sil = useMutation({
    mutationFn: () => (hedef.tur === 'ozel' ? api.post<EpostaSablonlariCevabi>(`/bildirimler/eposta/ozel-sablonlar/${String(hedef.id)}/sil`, { surum: hedef.surum }) : Promise.reject(new Error('Silinemez'))),
    onSuccess: (guncel) => { setSilinsin(false); basari(guncel, 'Şablon silindi; kullanan olaylar kendi şablonlarına döndü.', { tur: 'sistem', konu: 'genel' }); },
    onError: (h) => { setSilinsin(false); hataVar(h); },
  });
  const deneme = useMutation({
    mutationFn: () => api.post<EpostaDenemeCevabi>('/bildirimler/eposta/deneme', hedef.tur === 'ozel' ? { ozelSablonId: hedef.id } : { konu: hedef.tur === 'sistem' ? hedef.konu : 'genel' }),
    onSuccess: (r) => { bildir(r.sonuc === 'gonderildi' ? 'tamam' : 'hata', r.sonuc === 'gonderildi' ? 'Kayıtlı şablonla deneme e-postası gönderildi.' : `Deneme gitmedi: ${r.neden ?? SONUC_ADI[r.sonuc]}`); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Deneme e-postası gönderilemedi.')); },
  });
  const bilinmeyen = (m: string) => {
    const l = bilinmeyenYerTutucular(m);
    return l.length === 0 ? undefined : `Bilinmeyen alan: ${l.map((a) => `{${a}}`).join(', ')}`;
  };
  const hatalar = {
    ad: hedef.tur !== 'sistem' && ad.trim() === '' ? 'Şablon adı boş olamaz.' : undefined,
    konu: konuKalibi.trim() === '' ? 'Konu boş olamaz.' : bilinmeyen(konuKalibi),
    baslik: bilinmeyen(baslikKalibi),
    govde: govde.trim() === '' ? 'Gövde boş olamaz.' : bilinmeyen(govde),
    altBilgi: bilinmeyen(altBilgi),
    ustBant: bilinmeyen(ustBant),
    altSatir: bilinmeyen(altSatir),
  };
  const gecerli = Object.values(hatalar).every((h) => h === undefined);
  const ilk = { ad: hedef.tur === 'sistem' ? '' : hedef.ad, ...icerik, baslikKalibi: icerik.baslikKalibi ?? '', dugmeYazisi: icerik.dugmeYazisi ?? '', altBilgi: icerik.altBilgi ?? '' };
  const degisti = hedef.tur === 'yeni' || ad !== ilk.ad || simge !== ilk.simge || serit !== ilk.serit || konuKalibi !== ilk.konuKalibi || baslikKalibi !== ilk.baslikKalibi
    || govde !== ilk.govde || alanlar.join() !== ilk.tabloAlanlari.join() || dugmeYazisi !== ilk.dugmeYazisi || onayDugmesi !== ilk.onayDugmesi || altBilgi !== ilk.altBilgi || logo !== ilk.logo
    || ustBant !== (icerik.duzen.ustBant ?? '') || onemRozeti !== icerik.duzen.onemRozeti || altSatir !== (icerik.duzen.altSatir ?? '') || dugmeRengi !== icerik.duzen.dugmeRengi
    || alanlar.some((a) => (satirAdlari[a] ?? '') !== (icerik.duzen.tabloAdlari[a] ?? ''));
  const d = epostaOrnekDegerleri(olay, Date.now());
  const onizlemeKonu = sablonDoldur(konuKalibi, d).replace(/\s*·\s*$/, '').trim();
  const onizlemeBaslik = sablonDoldur(baslikKalibi, d).trim() || olay;
  const onizlemeAlt = sablonDoldur(altBilgi, d).trim() || 'Bu e-postayı kimin alacağını sistem yöneticin belirler.';
  const tablo = alanlar.flatMap((a) => (d[a] === null || d[a] === '' ? [] : [[satirAdlari[a]?.trim() || EPOSTA_TABLO_ADLARI[a], d[a]] as const]));
  const onizlemeUstBant = sablonDoldur(ustBant, d).trim() || 'CORE MES';
  const onizlemeAltSatir = altSatir.trim() === '' ? `${d.kayit_no ?? ''} · ${d.tarih ?? ''}` : sablonDoldur(altSatir, d).trim();
  const tasi = (a: EpostaTabloAlani, yon: -1 | 1) => {
    const i = alanlar.indexOf(a);
    const j = i + yon;
    if (j < 0 || j >= alanlar.length) return;
    const yeni = [...alanlar];
    [yeni[i], yeni[j]] = [yeni[j] as EpostaTabloAlani, yeni[i] as EpostaTabloAlani];
    setAlanlar(yeni);
  };
  const ekle = (y: EpostaYerTutucusu) => { setGovde(`${govde}{${y}}`); };
  return (
    <div className="tc-eposta-sablon">
      <div className="tc-eposta-form">
        {hedef.tur !== 'sistem' && (
          <Girdi etiket="Şablon adı" value={ad} maxLength={EPOSTA_SABLON_AD_EN_UZUN} hata={hatalar.ad} onChange={(o) => { setAd(o.target.value); }} />
        )}
        <div className="tc-eposta-simgeler" role="radiogroup" aria-label="E-posta simgesi">
          {EPOSTA_SIMGELERI.map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={simge === s}
              aria-label={SIMGE_ADI[s]}
              title={SIMGE_ADI[s]}
              className="tc-eposta-simge-secimi"
              onClick={() => { setSimge(s); }}
            >
              <Simge ad={SIMGE[s]} />
            </button>
          ))}
        </div>
        <Secim
          etiket="Renk şeridi"
          value={serit}
          secenekler={EPOSTA_SERITLERI.map((s) => ({ deger: s, baslik: EPOSTA_SERIT_ADLARI[s] }))}
          onChange={(o) => { setSerit(o.target.value as EpostaSeridi); }}
        />
        <Girdi etiket="Konu satırı" value={konuKalibi} maxLength={EPOSTA_KONU_EN_UZUN} hata={hatalar.konu} onChange={(o) => { setKonuKalibi(o.target.value); }} />
        <Girdi
          etiket="Başlık"
          value={baslikKalibi}
          maxLength={EPOSTA_BASLIK_EN_UZUN}
          hata={hatalar.baslik}
          ipucu="Boşsa olayın adı yazılır."
          onChange={(o) => { setBaslikKalibi(o.target.value); }}
        />
        <CokSatir
          etiket="Gövde"
          rows={7}
          value={govde}
          maxLength={EPOSTA_GOVDE_EN_UZUN}
          hata={hatalar.govde}
          ipucu={`${govde.length}/${EPOSTA_GOVDE_EN_UZUN}`}
          onChange={(o) => { setGovde(o.target.value); }}
        />
        <div className="tc-eposta-yer-tutucular" role="group" aria-label="Alan ekle">
          {EPOSTA_YER_TUTUCULARI.map((y) => (
            <Dugme key={y} simge="plus" onClick={() => { ekle(y); }}>{YER_TUTUCU_ADI[y]}</Dugme>
          ))}
        </div>
        <fieldset className="tc-eposta-grup">
          <legend>Bilgi tablosu</legend>
          <div className="tc-cagri-rolleri">
            {EPOSTA_TABLO_ALANLARI.map((a) => (
              <IsaretKutusu
                key={a}
                etiket={EPOSTA_TABLO_ADLARI[a]}
                checked={alanlar.includes(a)}
                onChange={(o) => { setAlanlar(o.target.checked ? [...alanlar, a] : alanlar.filter((x) => x !== a)); }}
              />
            ))}
          </div>
          {alanlar.length > 0 && (
            <ol className="tc-eposta-satirlar" aria-label="Tablo satırları">
              {alanlar.map((a, i) => (
                <li key={a} className="tc-eposta-satir-duzeni">
                  <Girdi
                    etiket={`Satır adı: ${EPOSTA_TABLO_ADLARI[a]}`}
                    value={satirAdlari[a] ?? ''}
                    maxLength={EPOSTA_SATIR_ADI_EN_UZUN}
                    ipucu={`Boşsa "${EPOSTA_TABLO_ADLARI[a]}".`}
                    onChange={(o) => { setSatirAdlari({ ...satirAdlari, [a]: o.target.value }); }}
                  />
                  <span className="tc-eposta-satir-tasi">
                    <Dugme simge="up" aria-label={`${EPOSTA_TABLO_ADLARI[a]} satırını yukarı al`} disabled={i === 0} onClick={() => { tasi(a, -1); }} />
                    <Dugme simge="down" aria-label={`${EPOSTA_TABLO_ADLARI[a]} satırını aşağı al`} disabled={i === alanlar.length - 1} onClick={() => { tasi(a, 1); }} />
                  </span>
                </li>
              ))}
            </ol>
          )}
        </fieldset>
        <fieldset className="tc-eposta-grup">
          <legend>Üst bant ve başlık satırı</legend>
          <Girdi
            etiket="Üst bant metni"
            value={ustBant}
            maxLength={EPOSTA_UST_BANT_EN_UZUN}
            hata={hatalar.ustBant}
            ipucu="Boşsa gönderen adı (Sistem Ayarları) yazılır."
            onChange={(o) => { setUstBant(o.target.value); }}
          />
          <IsaretKutusu etiket="Üst bantta önem rozeti (Bilgi, Uyarı, Acil)" checked={onemRozeti} onChange={(o) => { setOnemRozeti(o.target.checked); }} />
          <Girdi
            etiket="Başlık altı satırı"
            value={altSatir}
            maxLength={EPOSTA_ALT_SATIR_EN_UZUN}
            hata={hatalar.altSatir}
            ipucu={`Boşsa "${EPOSTA_VARSAYILAN_ALT_SATIR}".`}
            onChange={(o) => { setAltSatir(o.target.value); }}
          />
        </fieldset>
        <fieldset className="tc-eposta-grup">
          <legend>Düğmeler</legend>
          <Girdi
            etiket="Düğme yazısı"
            value={dugmeYazisi}
            maxLength={EPOSTA_DUGME_EN_UZUN}
            ipucu={`Boşsa "${EPOSTA_VARSAYILAN_DUGME}".`}
            onChange={(o) => { setDugmeYazisi(o.target.value); }}
          />
          <Secim
            etiket="Düğme rengi"
            value={dugmeRengi}
            secenekler={EPOSTA_DUGME_RENKLERI.map((r) => ({ deger: r, baslik: EPOSTA_DUGME_RENK_ADLARI[r] }))}
            onChange={(o) => { setDugmeRengi(o.target.value as EpostaDugmeRengi); }}
          />
          <IsaretKutusu etiket="Onay olaylarında Onayla / Reddet düğmesi" checked={onayDugmesi} onChange={(o) => { setOnayDugmesi(o.target.checked); }} />
        </fieldset>
        <IsaretKutusu etiket="Kurum logosunu üst bilgiye koy" checked={logo} onChange={(o) => { setLogo(o.target.checked); }} />
        {logo && kurumLogosu.data?.logo === null && (
          <p className="tc-ayar-aciklama">Kurum logosu yüklü değil; Sistem Ayarları &gt; Genel&apos;den yükleyin. Yüklenene dek e-posta logosuz gider.</p>
        )}
        <CokSatir
          etiket="Alt bilgi"
          rows={2}
          value={altBilgi}
          maxLength={EPOSTA_ALT_BILGI_EN_UZUN}
          hata={hatalar.altBilgi}
          ipucu="Boşsa sistemin cümlesi yazılır."
          onChange={(o) => { setAltBilgi(o.target.value); }}
        />
        <div className="tc-eposta-eylemler">
          {hedef.tur === 'sistem' && hedef.surum !== null && (
            <Dugme simge="rotate" disabled={yaz.isPending} onClick={() => { yaz.mutate(true); }}>Varsayılana dön</Dugme>
          )}
          {hedef.tur === 'ozel' && <Dugme simge="trash" tur="tehlike" disabled={yaz.isPending} onClick={() => { setSilinsin(true); }}>Sil</Dugme>}
          {hedef.tur === 'yeni' && <Dugme onClick={() => { sonra({ tur: 'sistem', konu: 'genel' }); }}>Vazgeç</Dugme>}
          {hedef.tur !== 'yeni' && (
            <Dugme simge="mail" disabled={degisti} yukleniyor={deneme.isPending} onClick={() => { deneme.mutate(); }}>Kendime deneme gönder</Dugme>
          )}
          <Dugme tur="birincil" simge="check" disabled={!degisti || !gecerli} yukleniyor={yaz.isPending} onClick={() => { yaz.mutate(false); }}>
            {hedef.tur === 'yeni' ? 'Şablonu aç' : 'Kaydet'}
          </Dugme>
        </div>
      </div>
      <section className="tc-eposta-onizleme" aria-label="Ön izleme">
        <p className="tc-eposta-onizleme-konu"><Simge ad="mail" boyut="k" /> {onizlemeKonu || olay}</p>
        <div className="tc-eposta-zarf" data-theme="light">
          <div className="tc-eposta-bant">
            {logo && kurumLogosu.data?.logo != null ? <img src={kurumLogosu.data.logo} alt="Kurum logosu" /> : <span>{onizlemeUstBant}</span>}
            {onemRozeti && <span className="tc-eposta-rozet" title="Örnek: gerçekte olayın önemine göre Bilgi, Uyarı ya da Acil">Uyarı</span>}
          </div>
          <div className={serit === 'yok' ? 'tc-eposta-serit-bosluk' : `tc-eposta-serit ${SERIT_SINIFI[serit]}`} />
          <div className="tc-eposta-ust">
            <span className="tc-eposta-simge"><Simge ad={SIMGE[simge]} /></span>
            <div>
              <p className="tc-eposta-baslik">{onizlemeBaslik}</p>
              <p className="tc-ayar-aciklama">{onizlemeAltSatir}</p>
            </div>
          </div>
          {sablonDoldur(govde, d).trim().split(/\n{2,}/).map((p, i) => <p key={i} className="tc-eposta-paragraf">{p}</p>)}
          {tablo.length > 0 && (
            <dl className="tc-eposta-tablo">
              {tablo.map(([a, v]) => (
                <div key={a}><dt>{a}</dt><dd>{v}</dd></div>
              ))}
            </dl>
          )}
          <div className="tc-eposta-dugmeler">
            <span className={`tc-eposta-dugme tc-eposta-dugme-${dugmeRengi}`}>{dugmeYazisi.trim() || EPOSTA_VARSAYILAN_DUGME}</span>
            {onayDugmesi && <span className="tc-eposta-dugme tc-eposta-dugme-ikincil" title="Yalnız onay olaylarında">Onayla</span>}
            {onayDugmesi && <span className="tc-eposta-dugme tc-eposta-dugme-ikincil" title="Yalnız ret olan onay olaylarında">Reddet</span>}
          </div>
          <p className="tc-eposta-alt">Bu e-posta CORE MES tarafından kurumunuz adına gönderildi. {onizlemeAlt}</p>
        </div>
        <p className="tc-ayar-aciklama">
          {hedef.tur === 'sistem' && EPOSTA_OLAY_SABLONLARI.some((o) => turKonusu(o.tur) === hedef.konu) && 'Bu konunun hazır olay şablonları logo, üst bant ve alt bilgiyi buradan alır. '}
          {kullananlar.length === 0 ? hedef.tur === 'sistem' ? 'Metnini kullanan olay yok.' : 'Bu şablonu kullanan olay yok. Olaya Olaylar sekmesinden atanır.' : `Bu şablonu kullanan olaylar: ${kullananlar.slice(0, 5).join(', ')}${kullananlar.length > 5 ? ` ve ${String(kullananlar.length - 5)} olay daha` : ''}.`}{grupSayisi > 0 ? ` ${String(grupSayisi)} alıcı grubu da bu şablonu seçmiş.` : ''}
        </p>
      </section>
      {silinsin && hedef.tur === 'ozel' && (
        <OnayPenceresi
          acik
          baslik={`${hedef.ad} silinsin mi?`}
          onayMetni="Sil"
          tehlikeli
          yukleniyor={sil.isPending}
          onayla={() => { sil.mutate(); }}
          vazgec={() => { setSilinsin(false); }}
        >
          <p>{`Bu şablonu kullanan ${String(kullananlar.length)} olay kendi şablonuna, yoksa konusunun şablonuna döner.${grupSayisi > 0 ? ` ${String(grupSayisi)} alıcı grubu da olayın şablonuna döner.` : ''}`}</p>
        </OnayPenceresi>
      )}
    </div>
  );
}

// --- Gönderim defteri ---------------------------------------------------------------------------------------------------

function Defter() {
  const [sayfa, setSayfa] = useState(1);
  const [sonuc, setSonuc] = useState('');
  const [siralama, setSiralama] = useState<Siralama | null>(null);
  const liste = useQuery({
    queryKey: ANAHTAR.defter(sayfa, sonuc, siralama),
    queryFn: () => api.get<EpostaDefterCevabi>(`/bildirimler/eposta/defter?sayfa=${sayfa}${sonuc === '' ? '' : `&sonuc=${sonuc}`}${siralama === null ? '' : `&sirala=${siralama.alan}&yon=${siralama.yon}`}`),
    placeholderData: keepPreviousData,
  });
  const durum = useQuery({ queryKey: ANAHTAR.durum, queryFn: () => api.get<EpostaDurumuCevabi>('/bildirimler/eposta/durum') });
  const sutunlar: readonly Sutun<EpostaDefterSatiri>[] = [
    { anahtar: 'zaman', baslik: 'Zaman', sirala: true, kirilmaz: true, hucre: (s) => zaman(s.zaman), csv: (s) => s.zaman },
    { anahtar: 'kisi', baslik: 'Kişi', sirala: true, hucre: (s) => s.kisiAdi ?? '—' },
    { anahtar: 'olay', baslik: 'Olay', sirala: true, hucre: (s) => s.baslik },
    { anahtar: 'kayit', baslik: 'Kayıt no', sirala: true, mono: true, hucre: (s) => <span className="tc-eposta-kayit-no">{s.kayitNo ?? '—'}</span> },
    { anahtar: 'sonuc', baslik: 'Sonuç', sirala: true, hucre: (s) => <Rozet ton={SONUC_TONU[s.sonuc]}>{SONUC_ADI[s.sonuc]}</Rozet>, csv: (s) => SONUC_ADI[s.sonuc] },
    { anahtar: 'neden', baslik: 'Neden', hucre: (s) => s.neden ?? '' },
  ];
  return (
    <Kart baslik="Gönderim defteri" sag={durum.data && durum.data.kuyrukta > 0 ? <Rozet ton="bilgi">{durum.data.kuyrukta} kuyrukta</Rozet> : undefined}>
      <p className="tc-ayar-aciklama">Her gönderim denemesi buraya yazılır ve silinmez. Kuyruktaki e-posta gönderilince defterde görünür.</p>
      {liste.isError ? (
        <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Gönderim defteri alınamadı.')} yenile={() => { void liste.refetch(); }} />
      ) : (
        <Tablo
          etiket="Gönderim defteri"
          sutunlar={sutunlar}
          satirlar={liste.data?.satirlar ?? []}
          satirAnahtari={(s) => s.id}
          yukleniyor={liste.isPending}
          mesgul={liste.isPlaceholderData}
          siralama={siralama}
          siralamaDegistir={(s) => { setSiralama(s); setSayfa(1); }}
          bosMesaj="Henüz gönderim yok."
          arac={{
            suzgec: {
              etiket: 'Sonuç', secili: sonuc, sec: (d) => { setSonuc(d); setSayfa(1); },
              secenekler: [{ deger: '', baslik: 'Hepsi' }, ...(['gonderildi', 'gonderilemedi', 'atlandi'] as const).map((s) => ({ deger: s, baslik: SONUC_ADI[s] }))],
            },
          }}
          sayfalama={liste.data && { sayfa: liste.data.sayfa, sayfaBoyu: liste.data.sayfaBoyu, toplam: liste.data.toplam, degistir: setSayfa }}
        />
      )}
    </Kart>
  );
}
