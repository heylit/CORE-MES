import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Adres, AdresKaldirGovdesi, Firma, FirmaAyrintiCevabi, FirmaCevabi, FirmaDurumGovdesi,
} from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import {
  Dugme, DurumKutusu, KlasorBaglantisi, Menu, OnayPenceresi, Pencere, Rozet, Sekmeler, Simge, Tablo, useBildirim, type MenuOgesi, type Sekme, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { gecmisAdresi } from '../denetim/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AdresFormu } from './AdresFormu.tsx';
import { FirmaKarnesi } from './FirmaKarnesi.tsx';
import { FirmaTeslimPerformansi } from './FirmaTeslimPerformansi.tsx';
import { FirmaFormu } from './FirmaFormu.tsx';
import { firmaSekmeleri } from './firma-yuvasi.ts';
import { ADRES_TURU_ETIKETI, LOGO_DURUMU, SINIF_ETIKETI, TUR_ETIKETI } from './gorunum.ts';
import { koordinatMetni } from './koordinat.ts';
import { LogoBaglaPenceresi } from './LogoBaglaPenceresi.tsx';
import { CrmSatiri, crmSorulur, useLogoCrm } from './logo-crm.tsx';
import { cevabiYaz, eskiyseYenile, useYazabilir, yazmaIletisi } from './yazma.ts';
import { SiniflandirmaBolumu } from './Siniflandirma.tsx';

function Satir({ etiket, children }: { etiket: string; children: ReactNode }) {
  const bos = children === null || children === undefined || children === '';
  return (
    <div className="tc-mt-ozellik">
      <dt>{etiket}</dt>
      <dd>{bos ? <span className="tc-mt-yok">yok</span> : children}</dd>
    </div>
  );
}

function Konum({ enlem, boylam }: { enlem: number | null; boylam: number | null }) {
  const metin = koordinatMetni(enlem, boylam);
  return metin === null ? null : <span className="tc-mt-konum"><Simge ad="target" boyut="k" />{metin}</span>;
}

type Acik =
  | { tur: 'firma' }
  | { tur: 'adres'; adres: Adres | null }
  | { tur: 'kaldir'; adres: Adres }
  | { tur: 'pasif' }
  | { tur: 'logo' };

// Değerlendirme yalnız tedarikçi ya da iki yönlü firmada vardır (1259 c). 4524 D0: başka modülün sekmeleri (firma-yuvasi.ts) ardından gelir.
const KENDI_BOLUMLER: readonly Sekme<string>[] = [{ anahtar: 'kart', baslik: 'Kart', simge: 'file' }, { anahtar: 'karne', baslik: 'Değerlendirme', simge: 'chart' }];

interface Ozellikler {
  id: number;
  // Az önce eklenen firmada konumsuzluğun sonucu söylenir; eski kartta noktanın elle açılıp açılmadığı burada bilinmez.
  yeniAcildi?: boolean;
  kapat: () => void;
}

export function FirmaAyrinti({ id, yeniAcildi = false, kapat }: Ozellikler) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const git = useNavigate();
  const yazabilir = useYazabilir();
  const [acik, acikYaz] = useState<Acik | null>(null);
  const [bolum, bolumYaz] = useState<string>('kart');
  const islemler = useOturum().data?.islemler ?? [];
  const ayrinti = useQuery({
    queryKey: anahtarlar.ayrinti(id),
    queryFn: () => api.get<FirmaAyrintiCevabi>(`/musteri-tedarikci/firmalar/${id}`),
  });
  const firma: Firma | undefined = ayrinti.data?.firma;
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
  const ekSekmeler = firma ? firmaSekmeleri(firma.tur, islemler) : [];
  const bolumler: readonly Sekme<string>[] = firma === undefined ? [] : [
    ...KENDI_BOLUMLER.filter((b) => b.anahtar === 'kart' || firma.tur !== 'musteri'),
    ...ekSekmeler.map((s) => ({ anahtar: s.anahtar, baslik: s.baslik, simge: s.simge })),
  ];
  // Seçili sekme bu firmada yoksa (müşteri kartı, yetki) Kart açılır.
  const seciliBolum = bolumler.some((b) => b.anahtar === bolum) ? bolum : 'kart';
  const EkSekme = ekSekmeler.find((s) => s.anahtar === seciliBolum)?.Ekran;

  // Alt şeritte yalnız Düzenle ve Kapat durur: telefonda beş düğme ekranın dörtte birini tutuyordu.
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

  return (
    <>
      <Pencere
        acik
        tur="yan"
        kapat={kapat}
        baslik={firma?.ad ?? 'Firma'}
        alt={(
          <>
            {yazabilir && firma && (
              <Dugme simge="edit" onClick={() => acikYaz({ tur: 'firma' })}>Düzenle</Dugme>
            )}
            {firma && <KlasorBaglantisi tur="firma" id={firma.id} />}
            {digerIslemler.length > 0 && <Menu etiket="Diğer işlemler" ipucu="Diğer işlemler" ogeler={digerIslemler} />}
            <Dugme onClick={kapat}>Kapat</Dugme>
          </>
        )}
      >
        {ayrinti.isPending && <DurumKutusu durum="yukleniyor" />}
        {ayrinti.isError && (
          <DurumKutusu durum="hata" mesaj={hataIletisi(ayrinti.error, 'Firma alınamadı')} yenile={() => { void ayrinti.refetch(); }} />
        )}
        {firma && bolumler.length > 1 && <Sekmeler etiket="Firma bölümleri" sekmeler={bolumler} secili={seciliBolum} sec={bolumYaz} />}
        {firma && seciliBolum === 'karne' && <FirmaKarnesi firmaId={firma.id} />}
        {firma && EkSekme && <EkSekme firmaId={firma.id} />}
        {firma && seciliBolum === 'kart' && (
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
            <div className="tc-mt-rozetler">
              <Rozet ton={firma.aktif ? 'tamam' : 'pasif'}>{firma.aktif ? 'Aktif' : 'Pasif'}</Rozet>
              <Rozet>{TUR_ETIKETI[firma.tur]}</Rozet>
              {firma.fason && <Rozet ton="uyari">Fason</Rozet>}
            </div>
            <FirmaTeslimPerformansi firma={firma} />
            <SiniflandirmaBolumu firmaId={firma.id} yazabilir={yazabilir} />
            <section aria-label="Firma kartı">
              <dl className="tc-mt-ozellikler">
                <Satir etiket="Kod">{firma.kod}</Satir>
                <Satir etiket="Kısaltma">{firma.kisaltma ?? null}</Satir>
                {firma.eskiKod != null && <Satir etiket="Eski kod">{firma.eskiKod}</Satir>}
                <Satir etiket="Tür">{TUR_ETIKETI[firma.tur]}</Satir>
                {firma.tur !== 'tedarikci' && (
                  <Satir etiket="Müşteri sınıfı">{firma.musteriSinifi ? SINIF_ETIKETI[firma.musteriSinifi] : null}</Satir>
                )}
                <Satir etiket="Ülke">{firma.ulkeKodu}</Satir>
                <Satir etiket="Vergi no">{firma.vergiNo}</Satir>
                <Satir etiket="Vergi dairesi">{firma.vergiDairesi}</Satir>
                <Satir etiket="Para birimi">{firma.paraBirimi}</Satir>
                <Satir etiket="Vade günü">{firma.vadeGunu === null ? null : String(firma.vadeGunu)}</Satir>
                <Satir etiket="Telefon">{firma.telefon}</Satir>
                <Satir etiket="E-posta">{firma.ePosta}</Satir>
                <Satir etiket="Logo cari kodu">{firma.logoCariKodu}</Satir>
                <Satir etiket="Logo durumu">{logo && <Rozet ton={logo.ton}>{logo.etiket}</Rozet>}</Satir>
                <CrmSatiri bilgi={crmBilgisi} firma={firma} yazabilir={yazabilir} />
              </dl>
            </section>
            <section aria-label="Merkez adresi">
              <h3 className="tc-mt-bolum-baslik">Merkez adresi</h3>
              <dl className="tc-mt-ozellikler">
                <Satir etiket="Adres">{firma.adres}</Satir>
                <Satir etiket="İlçe">{firma.ilce}</Satir>
                <Satir etiket="İl">{firma.il}</Satir>
                <Satir etiket="Posta kodu">{firma.postaKodu}</Satir>
                <Satir etiket="Enlem">{firma.enlem === null ? null : String(firma.enlem)}</Satir>
                <Satir etiket="Boylam">{firma.boylam === null ? null : String(firma.boylam)}</Satir>
              </dl>
            </section>
            <section aria-label="Adresler">
              <div className="tc-mt-bolum-ust">
                <h3 className="tc-mt-bolum-baslik">Adresler</h3>
                {yazabilir && <Dugme simge="plus" onClick={() => acikYaz({ tur: 'adres', adres: null })}>Adres ekle</Dugme>}
              </div>
              <Tablo etiket="Adresler" sutunlar={sutunlar} satirlar={adresler} satirAnahtari={(a) => a.id} bosMesaj="Kartın yanında başka adres yok." />
            </section>
          </div>
        )}
      </Pencere>
      {yazabilir && firma && acik?.tur === 'firma' && (
        <FirmaFormu firma={firma} kapat={kapatAcik} kaydedildi={kapatAcik} />
      )}
      {yazabilir && firma && acik?.tur === 'logo' && (
        <LogoBaglaPenceresi id={firma.id} kapat={kapatAcik} />
      )}
      {yazabilir && firma && acik?.tur === 'adres' && (
        <AdresFormu firmaId={firma.id} kartSurumu={firma.surum} adres={acik.adres} kapat={kapatAcik} />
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
