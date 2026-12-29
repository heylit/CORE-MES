import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Adres, AdresKaldirGovdesi, Firma, FirmaAyrintiCevabi, FirmaCevabi, FirmaDurumGovdesi, FirmaKaydi, SiniflandirmaCevabi,
} from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import {
  Bant, BilgiListesi, Dugme, DurumKutusu, KlasorBaglantisi, Kopyala, Menu, OnayPenceresi, Pencere, Rozet, Sekmeler, Simge, Tablo, useBildirim, type BilgiSatiri, type MenuOgesi, type Sekme,
  type Sutun,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { gecmisAdresi } from '../denetim/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AdresFormu } from './AdresFormu.tsx';
import { FirmaKarnesi } from './FirmaKarnesi.tsx';
import { FirmaTeslimPerformansi } from './FirmaTeslimPerformansi.tsx';
import { FirmaFormGovdesi } from './FirmaFormu.tsx';
import { eksikBilgi, type EksikAlan } from './firma-suzgeci.ts';
import { firmaSekmeleri, useFirmaEkSutunlari } from './firma-yuvasi.ts';
import { ADRES_TURU_ETIKETI, LOGO_DURUMU, SINIF_ETIKETI } from './gorunum.ts';
import { IliskiRozetleri, PostaBagi, TelefonBagi } from './isaretler.tsx';
import { koordinatMetni } from './koordinat.ts';
import { LogoBaglaPenceresi } from './LogoBaglaPenceresi.tsx';
import { CrmSatiri, crmSorulur, useLogoCrm } from './logo-crm.tsx';
import { cevabiYaz, eskiyseYenile, useYazabilir, yazmaIletisi } from './yazma.ts';
import { SiniflandirmaOzeti } from './Siniflandirma.tsx';
import { useFirmaSiniflandirmasi, useSiniflandirmaSecenekleri } from './siniflandirma.ts';

function Konum({ enlem, boylam }: { enlem: number | null; boylam: number | null }) {
  const metin = koordinatMetni(enlem, boylam);
  return metin === null ? null : <span className="tc-mt-konum"><Simge ad="target" boyut="k" />{metin}</span>;
}

function Bolum({ baslik, sag, children }: { baslik: string; sag?: ReactNode; children: ReactNode }) {
  return (
    <section className="tc-mt-kbolum" aria-label={baslik}>
      <header><h3>{baslik}</h3>{sag}</header>
      {children}
    </section>
  );
}
// Boş kalan alan satır tutmaz; önemli eksikler üstteki "Eksik bilgi" satırında toplanır.
const dolu = (l: readonly BilgiSatiri[]): BilgiSatiri[] => l.filter(([, d]) => d !== null && d !== undefined && d !== '');
const kopyali = (m: string | null, etiket: string, icerik: ReactNode = m): ReactNode => (m === null || m === '' ? null : <span className="tc-mt-kopya">{icerik}<Kopyala metin={m} etiket={etiket} /></span>);
// Değerlendirme sütunları firmayı kimliğiyle tanır; kartta aynı sütunların hücreleri "Tedarikçi durumu" bölümünde yazılır.
const kaydi = (f: Firma): FirmaKaydi => ({
  id: f.id, kod: f.kod, ad: f.ad, tur: f.tur, fason: f.fason, vergiNo: f.vergiNo, il: f.il, aktif: f.aktif, logoCariKodu: f.logoCariKodu, logoKayitNo: f.logoKayitNo,
  telefon: f.telefon, ePosta: f.ePosta, musteriSinifi: f.musteriSinifi ?? null, eskiKodlar: [], kategoriler: [], sektorler: [],
});

type Acik =
  | { tur: 'adres'; adres: Adres | null }
  | { tur: 'kaldir'; adres: Adres }
  | { tur: 'pasif' }
  | { tur: 'logo' };

// Değerlendirme yalnız tedarikçi ya da iki yönlü firmada vardır (1259 c). 4524 D0: başka modülün sekmeleri (firma-yuvasi.ts) ardından gelir.
const KENDI_BOLUMLER: readonly Sekme<string>[] = [{ anahtar: 'kart', baslik: 'Genel', simge: 'file' }, { anahtar: 'karne', baslik: 'Değerlendirme', simge: 'chart' }];

// Listenin süzülmüş ve sıralanmış hâlinde firmanın yeri; `yer` 0: firma bu listede değil (süzgeç dışı), oklar basılmaz.
export interface FirmaSirasi { yer: number; toplam: number; git: (yon: -1 | 1) => void }

interface Ozellikler {
  id: number;
  // Az önce eklenen firmada konumsuzluğun sonucu söylenir; eski kartta noktanın elle açılıp açılmadığı burada bilinmez.
  yeniAcildi?: boolean;
  sira?: FirmaSirasi;
  kapat: () => void;
}

export function FirmaAyrinti({ id, yeniAcildi = false, sira, kapat }: Ozellikler) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const git = useNavigate();
  const yazabilir = useYazabilir();
  const [acik, acikYaz] = useState<Acik | null>(null);
  const [bolum, bolumYaz] = useState<string>('kart');
  const [form, formYaz] = useState<readonly EksikAlan[] | null>(null);
  const [altYeri, altYeriYaz] = useState<HTMLElement | null>(null);
  const govde = useRef<HTMLDivElement>(null);
  // Okla ya da genel aramayla öteki firmaya geçince pencere aynı kalır; açık form ve soru yeni firmaya taşınmaz (5295).
  const [oncekiId, oncekiIdYaz] = useState(id);
  if (id !== oncekiId) { oncekiIdYaz(id); acikYaz(null); formYaz(null); }
  const formAcik = form !== null;
  const oncekiForm = useRef(formAcik);
  // Kalkan formla ya da basılamaz olan okla odak boşa düşer ve Esc pencereyi kapatmaz; odak pencerede kalır.
  useEffect(() => {
    const pencere = govde.current?.closest<HTMLElement>('[role="dialog"]');
    const simdi = document.activeElement;
    const formKapandi = oncekiForm.current && !formAcik;
    oncekiForm.current = formAcik;
    const bosta = simdi === null || simdi === document.body || (simdi instanceof HTMLButtonElement && simdi.disabled);
    if (pencere && !formAcik && (formKapandi || bosta)) (pencere.querySelector<HTMLElement>('[data-duzenle]') ?? pencere).focus();
  }, [formAcik, id]);
  const islemler = useOturum().data?.islemler ?? [];
  const ayrinti = useQuery({
    queryKey: anahtarlar.ayrinti(id),
    queryFn: () => api.get<FirmaAyrintiCevabi>(`/musteri-tedarikci/firmalar/${id}`),
  });
  const firma: Firma | undefined = ayrinti.data?.firma;
  const sinif = useFirmaSiniflandirmasi(id);
  // Formun seçenekleri kart açıkken okunur: "Tamamla" ile açılan bölüm beklemeden gelir.
  useSiniflandirmaSecenekleri(yazabilir);
  const adresler = ayrinti.data?.adresler ?? [];

  const durumDegistir = useMutation({
    mutationFn: ({ f, islem }: { f: Firma; islem: 'pasif' | 'aktif' }) =>
      api.post<FirmaCevabi>(`/finans/firmalar/${f.id}/${islem}`, { surum: f.surum } satisfies FirmaDurumGovdesi),
    onSuccess: (cevap, { islem }) => {
      cevabiYaz(istemci, cevap);
      bildir('tamam', islem === 'pasif' ? 'Firma pasife alındı.' : 'Firma yeniden aktif yapıldı.');
    },
    onError: (hata, { f, islem }) => {
      eskiyseYenile(istemci, f.id, hata);
      bildir('hata', yazmaIletisi(hata, islem === 'pasif' ? 'Firma pasife alınamadı.' : 'Firma aktif yapılamadı.'));
    },
  });

  const adresKaldir = useMutation({
    mutationFn: ({ f, adres }: { f: Firma; adres: Adres }) =>
      api.post<FirmaAyrintiCevabi>(
        `/musteri-tedarikci/firmalar/${f.id}/adresler/${adres.id}/kaldir`,
        { surum: f.surum } satisfies AdresKaldirGovdesi,
      ),
    onSuccess: (cevap) => {
      cevabiYaz(istemci, cevap);
      bildir('tamam', 'Adres kaldırıldı.');
    },
    onError: (hata, { f }) => {
      eskiyseYenile(istemci, f.id, hata);
      bildir('hata', yazmaIletisi(hata, 'Adres kaldırılamadı.'));
    },
    onSettled: () => acikYaz(null),
  });

  const sutunlar: Sutun<Adres>[] = [
    { anahtar: 'tur', baslik: 'Tür', hucre: (a) => ADRES_TURU_ETIKETI[a.tur] },
    { anahtar: 'ad', baslik: 'Ad', hucre: (a) => a.ad },
    { anahtar: 'adres', baslik: 'Adres', hucre: (a) => a.adres },
    { anahtar: 'il', baslik: 'İl', hucre: (a) => a.il },
    { anahtar: 'konum', baslik: 'Koordinat', mono: true, hucre: (a) => <Konum enlem={a.enlem} boylam={a.boylam} /> },
  ];
  if (yazabilir) {
    sutunlar.push({
      anahtar: 'islem',
      baslik: 'İşlem',
      hizala: 'sag',
      kirilmaz: true,
      hucre: (a) => (
        <span className="tc-mt-satir-islem">
          <Dugme simge="edit" aria-label={`${a.ad} adresini düzenle`} title="Düzenle" onClick={() => acikYaz({ tur: 'adres', adres: a })} />
          <Dugme simge="trash" aria-label={`${a.ad} adresini kaldır`} title="Kaldır" onClick={() => acikYaz({ tur: 'kaldir', adres: a })} />
        </span>
      ),
    });
  }

  const logo = firma?.logoGonderimDurumu == null ? null : LOGO_DURUMU[firma.logoGonderimDurumu];
  const crmSor = firma !== undefined && crmSorulur(firma);
  const crm = useLogoCrm(crmSor && firma ? [firma.id] : []);
  const crmBilgisi = crmSor && firma ? crm.durum(firma.id) : null;
  const kapatAcik = () => acikYaz(null);
  const tedarikci = firma !== undefined && firma.tur !== 'musteri';
  const ekSutunlar = useFirmaEkSutunlari(tedarikci ? [kaydi(firma)] : [], islemler);
  const durumSatirlari = tedarikci ? ekSutunlar : [];
  const ekSekmeler = firma ? firmaSekmeleri(firma.tur, islemler) : [];
  const bolumler: readonly Sekme<string>[] = firma === undefined ? [] : [
    ...KENDI_BOLUMLER.filter((b) => b.anahtar === 'kart' || firma.tur !== 'musteri'),
    ...ekSekmeler.map((s) => ({ anahtar: s.anahtar, baslik: s.baslik, simge: s.simge })),
  ];
  // Seçili sekme bu firmada yoksa (müşteri kartı, yetki) Kart açılır.
  const seciliBolum = bolumler.some((b) => b.anahtar === bolum) ? bolum : 'kart';
  const EkSekme = ekSekmeler.find((s) => s.anahtar === seciliBolum)?.Ekran;

  // Alt şeritte oklar ve Düzenle durur: telefonda beş düğme ekranın dörtte birini tutuyordu.
  const digerIslemler: MenuOgesi[] = firma === undefined ? [] : [
    ...(yazabilir && firma.logoKayitNo === null ? [{ anahtar: 'logo', baslik: 'Logo\'ya bağla', simge: 'search' as const, sec: () => acikYaz({ tur: 'logo' }) }] : []),
    ...(yazabilir ? [firma.aktif
      ? { anahtar: 'pasif', baslik: 'Pasife al', simge: 'stop' as const, ton: 'tehlike' as const, pasif: durumDegistir.isPending, sec: () => acikYaz({ tur: 'pasif' }) }
      : { anahtar: 'aktif', baslik: 'Aktif yap', simge: 'check' as const, pasif: durumDegistir.isPending, sec: () => durumDegistir.mutate({ f: firma, islem: 'aktif' }) }] : []),
    ...(islemler.includes('denetim.oku') ? [{
      anahtar: 'gecmis', baslik: 'Geçmiş', simge: 'clock' as const,
      sec: () => {
        void git(gecmisAdresi([
          { tablo: 'musteri_tedarikci_firma', anahtar: { id: firma.id } },
          ...adresler.map((a) => ({ tablo: 'musteri_tedarikci_adres', anahtar: { id: a.id } })),
          // Anahtar kapsamayla eşleşir: firma_id kaldırılan satırları da getirir.
          { tablo: 'musteri_tedarikci_firma_kategorisi', anahtar: { firma_id: firma.id } },
          { tablo: 'musteri_tedarikci_firma_sektoru', anahtar: { firma_id: firma.id } },
        ]));
      },
    }] : []),
  ];
  // Konumu olan firmanın sevkiyat noktasını sunucu kayıtla birlikte açar.
  const noktasiz = yeniAcildi && firma !== undefined && firma.enlem === null && adresler.every((a) => a.enlem === null);

  const eksik = firma === undefined ? [] : eksikBilgi(firma, sinif.data?.faaliyetTurleri.length ?? null);
  const acikAdres = firma === undefined ? '' : [firma.adres, [firma.ilce, firma.il].filter(Boolean).join(' '), firma.postaKodu].filter(Boolean).join(', ');
  const duzenle = (alanlar: readonly EksikAlan[] = []) => { formYaz(alanlar); };

  return (
    <>
      <Pencere
        acik
        tur="yan"
        kapat={kapat}
        yaziSorusu={formAcik}
        baslik={firma === undefined ? 'Firma' : formAcik ? `Düzenle: ${firma.ad}` : firma.ad}
        alt={formAcik ? <span ref={altYeriYaz} className="tc-mt-alt" /> : (
          <>
            {sira && (
              <span className="tc-mt-gez">
                <Dugme simge="chev-left" aria-label="Önceki firma" title="Önceki firma" disabled={sira.yer <= 1} onClick={() => { sira.git(-1); }} />
                <span>{sira.yer > 0 ? `${String(sira.yer)} / ${String(sira.toplam)}` : ''}</span>
                <Dugme simge="chev-right" aria-label="Sonraki firma" title="Sonraki firma" disabled={sira.yer === 0 || sira.yer >= sira.toplam} onClick={() => { sira.git(1); }} />
              </span>
            )}
            {digerIslemler.length > 0 && <Menu etiket="Diğer işlemler" ipucu="Diğer işlemler" ogeler={digerIslemler} />}
            {yazabilir && firma && <Dugme tur="birincil" simge="edit" data-duzenle="" onClick={() => { duzenle(); }}>Düzenle</Dugme>}
          </>
        )}
      >
        <div ref={govde} className="tc-mt-kart">
          {ayrinti.isPending && <DurumKutusu durum="yukleniyor" />}
          {ayrinti.isError && (
            <DurumKutusu durum="hata" mesaj={hataIletisi(ayrinti.error, 'Firma alınamadı')} yenile={() => { void ayrinti.refetch(); }} />
          )}
          {firma && formAcik && (
            <DuzenlemeFormu key={firma.id} firma={firma} okunuyor={ayrinti.isFetching || sinif.isFetching} sinif={sinif.isError ? null : sinif.data ?? null} odak={form}
              altYeri={altYeri} bitti={() => { formYaz(null); }} />
          )}
          {firma && !formAcik && (
            <div className="tc-mt-kimlik">
              {firma.kod !== null && <span className="mono">{firma.kod}</span>}
              <IliskiRozetleri f={firma} />
              {!firma.aktif && <Rozet ton="pasif">Pasif</Rozet>}
              <span className="tc-mt-kimlik-sag"><KlasorBaglantisi tur="firma" id={firma.id} /></span>
            </div>
          )}
          {firma && !formAcik && bolumler.length > 1 && <Sekmeler etiket="Firma bölümleri" sekmeler={bolumler} secili={seciliBolum} sec={bolumYaz} />}
          {firma && !formAcik && seciliBolum === 'karne' && <FirmaKarnesi firmaId={firma.id} />}
          {firma && !formAcik && EkSekme && <EkSekme firmaId={firma.id} />}
          {firma && !formAcik && seciliBolum === 'kart' && (
            <div className="tc-mt-ayrinti">
              {noktasiz && (
                <p className="tc-mt-uyari" role="status">
                  <Simge ad="alert" boyut="k" />
                  <span>
                    Koordinat girilmediği için bu firmanın sevk noktası yok; ilk sevkte ya da alımda nokta istenir.{' '}
                    {islemler.includes('sevkiyat.tanim-yaz')
                      ? <Link to={`/sevkiyat/noktalar?yeni=1&firma=${firma.id}`}>Sevk noktası ekle</Link>
                      : 'Koordinat girilince nokta kendiliğinden açılır.'}
                  </span>
                </p>
              )}
              {eksik.length > 0 && (
                <Bant ton="uyari" rol="note">
                  <span className="tc-mt-eksik">
                    Eksik bilgi: {eksik.map((e) => e.ad).join(', ')}.
                    {yazabilir && <Dugme simge="edit" onClick={() => { duzenle(eksik.map((e) => e.alan)); }}>Tamamla</Dugme>}
                  </span>
                </Bant>
              )}
              <div className="tc-mt-iki">
                <Bolum baslik="İletişim">
                  <BilgiListesi satirlar={dolu([
                    ['Telefon', kopyali(firma.telefon, 'Telefonu kopyala', firma.telefon && <TelefonBagi no={firma.telefon} />)],
                    ['E-posta', kopyali(firma.ePosta, 'E-postayı kopyala', firma.ePosta && <PostaBagi adres={firma.ePosta} />)],
                    ['Merkez adresi', kopyali(acikAdres, 'Adresi kopyala')],
                    ['Konum', firma.enlem === null ? null : <Konum enlem={firma.enlem} boylam={firma.boylam} />],
                  ])} />
                  {!firma.telefon && !firma.ePosta && !acikAdres && firma.enlem === null && <p className="tc-mt-yok">Telefon, e-posta ve adres yazılmamış.</p>}
                </Bolum>
                <Bolum baslik="Ticari bilgiler">
                  <BilgiListesi satirlar={dolu([
                    ['Vergi no', kopyali(firma.vergiNo, 'Vergi numarasını kopyala', <span className="mono">{firma.vergiNo}</span>)],
                    ['Vergi dairesi', firma.vergiDairesi],
                    ['Para birimi', firma.paraBirimi],
                    ['Vade', firma.vadeGunu === null ? null : `${String(firma.vadeGunu)} gün`],
                    ['Müşteri sınıfı', firma.tur !== 'tedarikci' && firma.musteriSinifi ? SINIF_ETIKETI[firma.musteriSinifi] : null],
                    ['Ülke', firma.ulkeKodu],
                    ['Proje kısaltması', firma.kisaltma],
                    ['Eski kod', firma.eskiKod],
                    ['Logo', (
                      <span className="tc-mt-logo-bag">
                        {logo ? <Rozet ton={logo.ton}>{logo.etiket}</Rozet> : <Rozet ton={firma.logoKayitNo === null ? 'pasif' : 'tamam'}>{firma.logoKayitNo === null ? 'Bağlı değil' : 'Bağlı'}</Rozet>}
                        {firma.logoCariKodu && <span className="mono">{firma.logoCariKodu}</span>}
                      </span>
                    )],
                  ])} />
                  {(crmBilgisi?.durum === 'var' || firma.logoCrmKodu != null) && (
                    <dl className="tc-mt-ozellikler"><CrmSatiri bilgi={crmBilgisi} firma={firma} yazabilir={yazabilir} /></dl>
                  )}
                </Bolum>
                <Bolum baslik={tedarikci ? 'Ne yapar, ne satar' : 'Sektör'}
                  sag={yazabilir && <Dugme simge="edit" aria-label="Sınıflandırmayı düzenle" onClick={() => { duzenle(['faaliyetTurleri']); }}>Düzenle</Dugme>}>
                  <SiniflandirmaOzeti firmaId={firma.id} />
                </Bolum>
                {durumSatirlari.length > 0 && (
                  <Bolum baslik="Tedarikçi durumu">
                    <BilgiListesi satirlar={durumSatirlari.map((s) => [s.baslik, s.hucre(kaydi(firma))] as const)} />
                  </Bolum>
                )}
              </div>
              <Bolum baslik="Öteki adresler" sag={yazabilir && <Dugme simge="plus" onClick={() => acikYaz({ tur: 'adres', adres: null })}>Adres ekle</Dugme>}>
                {adresler.length === 0 ? <p className="tc-mt-yok">Merkezden başka adres yok.</p>
                  : <Tablo etiket="Adresler" sutunlar={sutunlar} satirlar={adresler} satirAnahtari={(a) => a.id} />}
              </Bolum>
              <FirmaTeslimPerformansi firma={firma} />
            </div>
          )}
        </div>
      </Pencere>
      {yazabilir && firma && acik?.tur === 'logo' && (
        <LogoBaglaPenceresi id={firma.id} kapat={kapatAcik} />
      )}
      {yazabilir && firma && acik?.tur === 'adres' && (
        <AdresFormu firmaId={firma.id} firmaAd={firma.ad} kartSurumu={firma.surum} adres={acik.adres} kapat={kapatAcik} />
      )}
      <OnayPenceresi
        acik={acik?.tur === 'kaldir'}
        baslik="Adres kaldırılsın mı?"
        onayMetni="Kaldır"
        tehlikeli
        yukleniyor={adresKaldir.isPending}
        vazgec={kapatAcik}
        onayla={() => { if (firma && acik?.tur === 'kaldir') adresKaldir.mutate({ f: firma, adres: acik.adres }); }}
      >
        <p>{acik?.tur === 'kaldir' ? `${acik.adres.ad} adresi kaldırılacak.` : ''}</p>
      </OnayPenceresi>
      <OnayPenceresi
        acik={acik?.tur === 'pasif'}
        baslik="Firma pasife alınsın mı?"
        onayMetni="Pasife al"
        tehlikeli
        yukleniyor={durumDegistir.isPending}
        vazgec={kapatAcik}
        onayla={() => {
          if (firma) durumDegistir.mutate({ f: firma, islem: 'pasif' }, { onSettled: kapatAcik });
        }}
      >
        <p>{firma?.ad} yeni kayıtlarda seçilemez. Finansta açık kaydı varsa pasife alınamaz.</p>
      </OnayPenceresi>
    </>
  );
}

// Form, kart ve sınıflandırma aynı sürümle okununca bir kez kurulur; sonradan yenilenen kart yazılanı ezmez, çakışmayı sunucu söyler.
function DuzenlemeFormu({ firma, sinif, okunuyor, odak, altYeri, bitti }: {
  firma: Firma; sinif: SiniflandirmaCevabi | null; okunuyor: boolean; odak: readonly EksikAlan[]; altYeri: HTMLElement | null; bitti: () => void;
}) {
  const [ilk, ilkYaz] = useState<{ firma: Firma; sinif: SiniflandirmaCevabi | null } | null>(null);
  if (ilk === null && !okunuyor) ilkYaz({ firma, sinif });
  if (ilk === null) return <DurumKutusu durum="yukleniyor" />;
  return <FirmaFormGovdesi firma={ilk.firma} sinif={ilk.sinif} odak={odak} altYeri={altYeri} vazgec={bitti} kaydedildi={bitti} />;
}
