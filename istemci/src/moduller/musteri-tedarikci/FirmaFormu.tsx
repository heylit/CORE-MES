import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  BenzerFirma, Firma, FirmaCevabi, FirmaEkleGovdesi, FirmaGuncelleGovdesi, FirmaListesiCevabi, FirmaTuru, LogoCariSatiri, LogodanFirmaAlGovdesi, MusteriSinifi,
} from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { Dugme, Girdi, IsaretKutusu, Rozet, Secim, Simge, useBenzerFirmaOnayi, useBildirim, type BenzerFirmaSonucu, type VarOlanSecimi } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm, type AlanHatalari } from '../../ortak/veri/form.ts';
import { sorguMetni } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { FormPenceresi } from './FormPenceresi.tsx';
import { KonumGirisi } from './KonumGirisi.tsx';
import { LogoCariArama } from './LogoCariArama.tsx';
import { SINIF_SECENEKLERI, TUR_SECENEKLERI, adSade, sinifMi, turMu } from './gorunum.ts';
import { koordinatiDenetle } from './koordinat.ts';
import { cevabiYaz, eskiyseYenile, useKorumaliEkleme } from './yazma.ts';

interface Degerler {
  kod: string;
  kisaltma: string;
  ad: string;
  tur: FirmaTuru;
  musteriSinifi: MusteriSinifi | '';
  fason: boolean;
  ulkeKodu: string;
  vergiNo: string;
  vergiDairesi: string;
  paraBirimi: string;
  vadeGunu: string;
  telefon: string;
  ePosta: string;
  adres: string;
  ilce: string;
  il: string;
  postaKodu: string;
  enlem: string;
  boylam: string;
}

const metin = (d: string | null): string => d ?? '';
const bosYap = (m: string): string | null => (m.trim() === '' ? null : m.trim());

// 4612 a (Risk D1 notu 1): kısaltma değişince açılmış projeler eski önekte kalır; değişiklik geçer, uyarı alanın altında görünür.
function kisaltmaIpucu(kayitli: string | null, yeni: boolean, girilen: string): string {
  if (yeni) return 'Proje kodunun öneki (26-ASE-001). Boş bırakılırsa addan verilir.';
  const g = girilen.trim();
  if (kayitli !== null && g !== '' && g !== kayitli) {
    return `Kısaltma değişiyor: açılmış projeler ${kayitli} önekiyle kalır, yeni projeler ${g} önekiyle açılır.`;
  }
  return 'Proje kodunun öneki; değişince açılmış proje kodları değişmez.';
}

function ilkDegerler(firma: Firma | null, varsayilanTur: FirmaTuru, varsayilanFason: boolean): Degerler {
  return {
    kod: metin(firma?.kod ?? null),
    kisaltma: firma?.kisaltma ?? '',
    ad: firma?.ad ?? '',
    tur: firma?.tur ?? varsayilanTur,
    musteriSinifi: firma?.musteriSinifi ?? '',
    fason: firma?.fason ?? varsayilanFason,
    ulkeKodu: firma?.ulkeKodu ?? 'TR',
    vergiNo: metin(firma?.vergiNo ?? null),
    vergiDairesi: metin(firma?.vergiDairesi ?? null),
    paraBirimi: firma?.paraBirimi ?? 'TRY',
    vadeGunu: firma?.vadeGunu == null ? '' : String(firma.vadeGunu),
    telefon: metin(firma?.telefon ?? null),
    ePosta: metin(firma?.ePosta ?? null),
    adres: metin(firma?.adres ?? null),
    ilce: metin(firma?.ilce ?? null),
    il: metin(firma?.il ?? null),
    postaKodu: metin(firma?.postaKodu ?? null),
    enlem: firma?.enlem == null ? '' : String(firma.enlem),
    boylam: firma?.boylam == null ? '' : String(firma.boylam),
  };
}

function dogrula(d: Degerler): AlanHatalari {
  const hata: AlanHatalari = {};
  if (d.ad.trim() === '') hata['ad'] = 'Firma adı boş olamaz.';
  if (!/^[A-Za-z]{2}$/.test(d.ulkeKodu.trim())) hata['ulkeKodu'] = 'Ülke kodu iki harftir (TR gibi).';
  // Kodun listede olup olmadığına sunucu bakar (kart 1829, sözleşmedeki liste); istemci sözleşmeyi değer olarak ithal etmez.
  if (!/^[A-Za-z]{3}$/.test(d.paraBirimi.trim())) hata['paraBirimi'] = 'Para birimi üç harfli koddur (TRY gibi).';
  const vade = d.vadeGunu.trim();
  if (vade !== '' && (!/^\d+$/.test(vade) || Number(vade) > 365)) hata['vadeGunu'] = 'Vade günü 0 ile 365 arasındadır.';
  const eposta = d.ePosta.trim();
  if (eposta !== '' && !/^[^@\s]+@[^@\s]+$/.test(eposta)) hata['ePosta'] = 'E-posta biçimi geçersiz.';
  const k = koordinatiDenetle(d.enlem, d.boylam);
  if (k.enlem) hata['enlem'] = k.enlem;
  if (k.boylam) hata['boylam'] = k.boylam;
  return hata;
}

interface Ozellikler {
  // null: yeni firma.
  firma: Firma | null;
  // Yeni firmada menüden gelen tür öneri olarak seçili başlar.
  varsayilanTur?: FirmaTuru;
  varsayilanFason?: boolean;
  kapat: () => void;
  kaydedildi: (firma: Firma) => void;
  // Yeni firma Logo geçişinden (3343) bir cariyle açılırsa form öneriyle dolu başlar ve kayıt Logo'dan alma komutuyla gider.
  logodan?: LogoCariSatiri;
  // Aynı adlı firma sorulduğunda var olanı kullanma yolu; verilmezse yalnız gösterilir.
  varOlan?: VarOlanSecimi & { yap: (f: BenzerFirma) => void };
}

const oneriDegerleri = (o: LogoCariSatiri['oneri']): Partial<Degerler> => ({
  kod: o.kod, ad: o.ad, tur: o.tur, ulkeKodu: o.ulkeKodu, vergiNo: metin(o.vergiNo), vergiDairesi: metin(o.vergiDairesi), adres: metin(o.adres),
  ilce: metin(o.ilce), il: metin(o.il), postaKodu: metin(o.postaKodu), telefon: metin(o.telefon), ePosta: metin(o.ePosta),
});

export function FirmaFormu({ firma, varsayilanTur = 'musteri', varsayilanFason = false, kapat, kaydedildi, logodan, varOlan }: Ozellikler) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const ekle = useKorumaliEkleme();
  const benzer = useBenzerFirmaOnayi(varOlan);
  // Form açıldığındaki sürüm: sonradan yenilenen kart, başkasının değişikliğini görmeden ezmesin.
  const [acilisSurumu] = useState(firma?.surum ?? null);
  // Yeni firma Logo carisinden açılırsa kod ve Logo cari kodu Logo kodudur (2118-1 a); kayıt Logo'dan alma komutuyla gider.
  const [logoAramasi, logoAramasiYaz] = useState(false);
  const [logoCari, logoCariYaz] = useState<LogoCariSatiri | null>(firma === null ? logodan ?? null : null);

  const form = useForm<Degerler, BenzerFirmaSonucu<FirmaCevabi>>({
    ilk: firma === null && logodan
      ? { ...ilkDegerler(null, varsayilanTur, varsayilanFason), ...oneriDegerleri(logodan.oneri) }
      : ilkDegerler(firma, varsayilanTur, varsayilanFason),
    dogrula,
    hataIletisi: 'Firma kaydedilemedi.',
    kaydet: async (d) => {
      const k = koordinatiDenetle(d.enlem, d.boylam);
      const govde = {
        kod: bosYap(d.kod),
        // 4612 a: boşsa yeni firmada addan verilir, düzeltmede var olan kalır.
        kisaltma: bosYap(d.kisaltma),
        ad: d.ad.trim(),
        tur: d.tur,
        // Fason yalnız tedarikçi ve ikisi türündedir (MT-20); müşteriye dönen formdaki gizli işaret gitmez.
        fason: d.tur !== 'musteri' && d.fason,
        ulkeKodu: d.ulkeKodu.trim().toUpperCase(),
        vergiNo: bosYap(d.vergiNo),
        vergiDairesi: bosYap(d.vergiDairesi),
        paraBirimi: d.paraBirimi.trim().toUpperCase(),
        vadeGunu: d.vadeGunu.trim() === '' ? null : Number(d.vadeGunu),
        adres: bosYap(d.adres),
        ilce: bosYap(d.ilce),
        il: bosYap(d.il),
        postaKodu: bosYap(d.postaKodu),
        enlem: k.deger?.enlem ?? null,
        boylam: k.deger?.boylam ?? null,
        telefon: bosYap(d.telefon),
        ePosta: bosYap(d.ePosta),
        // Logo alanını ekran yazmaz; kart olduğu gibi geri gönderilir ki güncelleme onu silmesin.
        logoCariKodu: firma?.logoCariKodu ?? null,
        // Tedarikçide plan bedeli yoktur; sınıf boş gider.
        musteriSinifi: d.tur === 'tedarikci' || d.musteriSinifi === '' ? null : d.musteriSinifi,
      } satisfies FirmaEkleGovdesi;
      if (firma === null && logoCari !== null) {
        return benzer.sor((benzerOnayi) => ekle<FirmaCevabi>('/musteri-tedarikci/logo-cari/al', { ...govde, logoKodu: logoCari.kod, benzerOnayi } satisfies LogodanFirmaAlGovdesi));
      }
      if (firma === null || acilisSurumu === null) return benzer.sor((benzerOnayi) => ekle<FirmaCevabi>('/musteri-tedarikci/firmalar/ekle', { ...govde, benzerOnayi } satisfies FirmaEkleGovdesi));
      return { yazilan: await api.post<FirmaCevabi>(
        `/musteri-tedarikci/firmalar/${firma.id}/guncelle`,
        { ...govde, surum: acilisSurumu } satisfies FirmaGuncelleGovdesi,
      ) };
    },
    basarili: (sonuc) => {
      if ('secilen' in sonuc) { varOlan?.yap(sonuc.secilen); return; }
      const cevap = sonuc.yazilan;
      cevabiYaz(istemci, cevap);
      bildir('tamam', firma !== null ? 'Firma güncellendi.' : logoCari !== null ? 'Firma Logo\'dan alındı.' : 'Firma eklendi.');
      kaydedildi(cevap.firma);
    },
    hatada: (hata) => { if (firma !== null) eskiyseYenile(istemci, firma.id, hata); },
  });

  const formaAl = (c: LogoCariSatiri) => {
    form.degistir(oneriDegerleri(c.oneri));
    logoCariYaz(c);
    logoAramasiYaz(false);
  };

  const d = form.degerler;
  const ayniAdlar = useAyniAdliFirmalar(d.ad, firma?.id ?? null);
  return (
    <>
    <FormPenceresi baslik={firma === null ? 'Yeni firma' : `Düzenle: ${firma.ad}`} kimlik="tc-mt-firma-form" kapat={kapat} form={form}>
      {firma === null && (
        <div className="tc-mt-logo-secili">
          {logoCari === null
            ? <span className="tc-mt-yok">Firma Logo'da kayıtlıysa oradan alın; kod Logo kodu olur.</span>
            : <Rozet ton="bilgi"><Simge ad="download" boyut="k" />Logo'dan: {logoCari.kod}</Rozet>}
          {logoCari === null
            ? <Dugme simge="search" onClick={() => logoAramasiYaz((a) => !a)}>{logoAramasi ? 'Aramayı kapat' : 'Logo\'dan ara'}</Dugme>
            : <Dugme simge="x" onClick={() => { logoCariYaz(null); form.degistir({ kod: '' }); }}>Logo bağını bırak</Dugme>}
        </div>
      )}
      {firma === null && logoAramasi && (
        <LogoCariArama hedef={null} formaAl={formaAl} baglandi={kaydedildi} />
      )}
      <section className="tc-mt-bolum" aria-label="Firma kartı">
        <div className="tc-mt-ikili">
          <Girdi
            etiket="Kod"
            autoComplete="off"
            readOnly={logoCari !== null}
            ipucu={logoCari !== null ? 'Logo cari kodu; değiştirilemez.' : firma === null ? 'Boş bırakılırsa kayıtta otomatik verilir.' : undefined}
            {...form.alan('kod')}
          />
          <Secim
            etiket="Tür"
            secenekler={TUR_SECENEKLERI}
            value={d.tur}
            onChange={(o) => { if (turMu(o.target.value)) form.degistir({ tur: o.target.value }); }}
          />
        </div>
        <Girdi
          etiket="Ad"
          required
          autoComplete="off"
          ipucu={ayniAdlar.length > 0 ? `Bu adla kayıtlı firma var: ${ayniAdlar.map((f) => f.kod ?? f.ad).join(', ')}` : undefined}
          {...form.alan('ad')}
        />
        <Girdi
          etiket="Kısaltma"
          autoComplete="off"
          maxLength={5}
          ipucu={kisaltmaIpucu(firma?.kisaltma ?? null, firma === null, d.kisaltma)}
          {...form.alan('kisaltma')}
          onChange={(o) => { form.degistir({ kisaltma: o.target.value.toLocaleUpperCase('tr').replaceAll('İ', 'I') }); }}
        />
        {d.tur !== 'tedarikci' && (
          <Secim
            etiket="Müşteri sınıfı"
            ipucu="Plan sırasını etkilemez; plana yalnız üretim emrinin önceliği girer."
            secenekler={SINIF_SECENEKLERI}
            bosSecenek="Sınıfsız"
            value={d.musteriSinifi}
            onChange={(o) => { const s = o.target.value; form.degistir({ musteriSinifi: sinifMi(s) ? s : '' }); }}
          />
        )}
        {d.tur !== 'musteri' && (
          <IsaretKutusu etiket="Fason firma" checked={d.fason} onChange={(o) => form.degistir({ fason: o.target.checked })} />
        )}
        <div className="tc-mt-ikili">
          <Girdi etiket="Vergi no" autoComplete="off" {...form.alan('vergiNo')} />
          <Girdi etiket="Vergi dairesi" autoComplete="off" {...form.alan('vergiDairesi')} />
        </div>
        <div className="tc-mt-uclu">
          <Girdi etiket="Ülke kodu" maxLength={2} autoComplete="off" {...form.alan('ulkeKodu')} />
          <Girdi etiket="Para birimi" maxLength={3} autoComplete="off" {...form.alan('paraBirimi')} />
          <Girdi etiket="Vade günü" inputMode="numeric" autoComplete="off" {...form.alan('vadeGunu')} />
        </div>
        <div className="tc-mt-ikili">
          <Girdi etiket="Telefon" type="tel" autoComplete="off" {...form.alan('telefon')} />
          <Girdi etiket="E-posta" type="email" autoComplete="off" {...form.alan('ePosta')} />
        </div>
      </section>
      <section className="tc-mt-bolum" aria-label="Merkez adresi">
        <h3 className="tc-mt-bolum-baslik">Merkez adresi</h3>
        <Girdi etiket="Adres" autoComplete="off" {...form.alan('adres')} />
        <div className="tc-mt-uclu">
          <Girdi etiket="İlçe" autoComplete="off" {...form.alan('ilce')} />
          <Girdi etiket="İl" autoComplete="off" {...form.alan('il')} />
          <Girdi etiket="Posta kodu" autoComplete="off" {...form.alan('postaKodu')} />
        </div>
        <KonumGirisi
          enlem={d.enlem}
          boylam={d.boylam}
          degistir={form.degistir}
          enlemHata={form.hata('enlem')}
          boylamHata={form.hata('boylam')}
        />
      </section>
    </FormPenceresi>
    {benzer.pencere}
    </>
  );
}

// Aynı ad engel değildir (aynı adlı iki şube olabilir), yalnız uyarıdır: yazarken mevcut kartlar aranır, kendisi sayılmaz.
const AD_ARAMA_BEKLEMESI_MS = 400;
const AD_ARAMA_SATIRI = 20;
function useAyniAdliFirmalar(ad: string, kendisi: number | null): { id: number; kod: string | null; ad: string }[] {
  const [aranan, arananYaz] = useState('');
  useEffect(() => {
    const sayac = setTimeout(() => arananYaz(ad.trim()), AD_ARAMA_BEKLEMESI_MS);
    return () => clearTimeout(sayac);
  }, [ad]);
  const sorgu = { ara: aranan, sayfaBoyu: AD_ARAMA_SATIRI };
  const cevap = useQuery({
    queryKey: anahtarlar.liste(sorgu),
    queryFn: () => api.get<FirmaListesiCevabi>(`/musteri-tedarikci/firmalar${sorguMetni(sorgu)}`),
    enabled: aranan.length >= 2,
  });
  if (aranan.length < 2 || !cevap.data) return [];
  const hedef = adSade(aranan);
  return cevap.data.satirlar.filter((f) => f.id !== kendisi && adSade(f.ad) === hedef);
}
