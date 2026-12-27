import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  BenzerFirma, Firma, FirmaCevabi, FirmaEkleGovdesi, FirmaGuncelleGovdesi, FirmaListesiCevabi, FirmaSatiri, LogoCariAramaCevabi, LogoCariSatiri, LogodanFirmaAlGovdesi, MusteriSinifi,
  SiniflandirmaCevabi,
} from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import {
  AcilirBolum, Dugme, FormHucre, FormIzgara, Girdi, IsaretKutusu, Pencere, Rozet, Secim, useBenzerFirmaOnayi, useBildirim, useTelefon, type BenzerFirmaSonucu, type VarOlanSecimi,
} from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm, useHataOdagi, type AlanHatalari } from '../../ortak/veri/form.ts';
import { sorguMetni } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { KonumGirisi } from './KonumGirisi.tsx';
import { iliskiDegistir, iliskidenTur, iliskisi, type EksikAlan, type Iliski } from './firma-suzgeci.ts';
import { SINIF_ETIKETI, SINIF_SECENEKLERI, adSade, sinifMi } from './gorunum.ts';
import { koordinatiDenetle } from './koordinat.ts';
import { SiniflandirmaAlanlari, siniflandirmaDegisti, siniflandirmaGovdesi, siniflandirmaSecimi, type SiniflandirmaSecimi } from './Siniflandirma.tsx';
import { useSiniflandirmaSecenekleri } from './siniflandirma.ts';
import { ESKI_SURUM_ILETISI, cevabiYaz, eskiyseYenile, useKorumaliEkleme } from './yazma.ts';

interface Degerler extends Iliski, SiniflandirmaSecimi {
  kod: string;
  kisaltma: string;
  ad: string;
  musteriSinifi: MusteriSinifi | '';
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

const YOK: Iliski = { musteri: false, tedarikci: false, fason: false };

function ilkDegerler(firma: Firma | null, iliski: Iliski, sinif: SiniflandirmaCevabi | null): Degerler {
  return {
    ...(firma === null ? iliski : iliskisi(firma)),
    ...siniflandirmaSecimi(sinif),
    kod: metin(firma?.kod ?? null),
    kisaltma: firma?.kisaltma ?? '',
    ad: firma?.ad ?? '',
    musteriSinifi: firma?.musteriSinifi ?? '',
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

function dogrula(d: Degerler, ilk: Degerler): AlanHatalari {
  const hata: AlanHatalari = {};
  if (d.ad.trim() === '') hata['ad'] = 'Firma adı boş olamaz.';
  if (iliskidenTur(d) === null) hata['musteri'] = 'En az birini seçin.';
  if (!/^[A-Za-z]{2}$/.test(d.ulkeKodu.trim())) hata['ulkeKodu'] = 'Ülke kodu iki harftir (TR gibi).';
  // Kodun listede olup olmadığına sunucu bakar (kart 1829, sözleşmedeki liste); istemci sözleşmeyi değer olarak ithal etmez.
  if (!/^[A-Za-z]{3}$/.test(d.paraBirimi.trim())) hata['paraBirimi'] = 'Para birimi üç harfli koddur (TRY gibi).';
  const vade = d.vadeGunu.trim();
  if (vade !== '' && (!/^\d+$/.test(vade) || Number(vade) > 365)) hata['vadeGunu'] = 'Vade günü 0 ile 365 arasındadır.';
  const eposta = d.ePosta.trim();
  if (eposta !== '' && !/^[^@\s]+@[^@\s]+$/.test(eposta)) hata['ePosta'] = 'E-posta biçimi geçersiz.';
  // Seçilen kategori sessizce atılmaz: tedarikçide sınıflandırma ancak faaliyet türüyle yazılır (4513).
  if (d.tedarikci && d.faaliyetTurleri.length === 0 && siniflandirmaDegisti(ilk, d)) hata['faaliyetTurleri'] = 'Tedarikçide en az bir faaliyet türü seçilir.';
  const k = koordinatiDenetle(d.enlem, d.boylam);
  if (k.enlem) hata['enlem'] = k.enlem;
  if (k.boylam) hata['boylam'] = k.boylam;
  return hata;
}

type VarOlan = VarOlanSecimi & { yap: (f: BenzerFirma) => void };

interface Ozellikler {
  // null: yeni firma.
  firma: Firma | null;
  // Düzenlemede kayıtlı sınıflandırma; null: okunamadı, form ona dokunmaz.
  sinif?: SiniflandirmaCevabi | null;
  // Yeni firmada açık süzgeçten gelen ilişki seçili başlar.
  varsayilan?: Iliski;
  ilkAd?: string;
  // "Tamamla" ile açılınca eksik alanların bölümleri açık gelir, imleç ilkine gider.
  odak?: readonly EksikAlan[];
  vazgec: () => void;
  // `yeniden`: "Kaydet, yenisini aç" ile kaydedildi.
  kaydedildi: (firma: Firma, yeniden: boolean) => void;
  // Yeni firma Logo geçişinden (3343) bir cariyle açılırsa form öneriyle dolu başlar ve kayıt Logo'dan alma komutuyla gider.
  logodan?: LogoCariSatiri;
  // Aynı adlı firma sorulduğunda var olanı kullanma yolu; verilmezse yalnız gösterilir.
  varOlan?: VarOlan | undefined;
  artArda?: boolean;
  // Pencerenin alt şeridi: düğmeler oraya çizilir ki uzun formda hep görünsünler.
  altYeri: HTMLElement | null;
}

const oneriDegerleri = (o: LogoCariSatiri['oneri']): Partial<Degerler> => ({
  kod: o.kod, ad: o.ad, ...iliskisi({ tur: o.tur, fason: false }), ulkeKodu: o.ulkeKodu, vergiNo: metin(o.vergiNo), vergiDairesi: metin(o.vergiDairesi), adres: metin(o.adres),
  ilce: metin(o.ilce), il: metin(o.il), postaKodu: metin(o.postaKodu), telefon: metin(o.telefon), ePosta: metin(o.ePosta),
});
const SINIF_ALANLARI = ['faaliyetTurleri', 'kategoriler', 'sektorler'] as const;

// Yeni firma ve düzenleme aynı formdur: üstte her gün gereken alanlar, kalanı kapalı bölümlerde. Kart düzenlemeyi kendi penceresinde açar.
export function FirmaFormGovdesi({ firma, sinif = null, varsayilan = YOK, ilkAd = '', odak = [], vazgec, kaydedildi, logodan, varOlan, artArda = false, altYeri }: Ozellikler) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const telefon = useTelefon();
  const ekle = useKorumaliEkleme();
  const benzer = useBenzerFirmaOnayi(varOlan);
  const kok = useRef<HTMLFormElement>(null);
  const yeniden = useRef(false);
  // Form açıldığındaki sürüm: sonradan yenilenen kart, başkasının değişikliğini görmeden ezmesin.
  // Kart ile sınıflandırma iki istekten gelir; arada kaydedildiyse eski olanın sürümü gider ve sunucu çakışmayı görür.
  const [acilisSurumu] = useState(firma === null ? null : Math.min(firma.surum, sinif?.surum ?? firma.surum));
  // Yeni firma Logo carisinden açılırsa kod ve Logo cari kodu Logo kodudur (2118-1 a); kayıt Logo'dan alma komutuyla gider.
  const [logoCari, logoCariYaz] = useState<LogoCariSatiri | null>(firma === null ? logodan ?? null : null);
  const [ilk] = useState<Degerler>(() => (firma === null && logodan
    ? { ...ilkDegerler(null, varsayilan, null), ...oneriDegerleri(logodan.oneri) }
    : { ...ilkDegerler(firma, varsayilan, sinif), ...(firma === null ? { ad: ilkAd } : {}) }));
  const agacVar = useSiniflandirmaSecenekleri().data?.agacVar === true;
  // Kayıtlı sınıflandırma ya da kategori listesi okunamadıysa seçim gösterilemez, gönderilmez; kayıttaki değişmez.
  const sinifYazilir = agacVar && (firma === null || sinif !== null);

  const form = useForm<Degerler, BenzerFirmaSonucu<FirmaCevabi>>({
    ilk,
    dogrula: (d) => dogrula(d, ilk),
    hataIletisi: 'Firma kaydedilemedi.',
    alanEsle: (alan) => (alan === 'tur' || alan === 'fason' ? 'musteri' : alan.startsWith('siniflandirma') ? 'kategoriler' : alan),
    kaydet: async (d) => {
      const k = koordinatiDenetle(d.enlem, d.boylam);
      const govde = {
        kod: bosYap(d.kod),
        // 4612 a: boşsa yeni firmada addan verilir, düzeltmede var olan kalır.
        kisaltma: bosYap(d.kisaltma),
        ad: d.ad.trim(),
        // Boş ilişki denetimde durur; tip için.
        tur: iliskidenTur(d) ?? 'musteri',
        fason: d.fason,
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
        // Tedarikçide plan bedeli yoktur; sınıf boş gider (MT-21).
        musteriSinifi: !d.musteri || d.musteriSinifi === '' ? null : d.musteriSinifi,
        ...(sinifYazilir && siniflandirmaDegisti(ilk, d) ? { siniflandirma: siniflandirmaGovdesi(d) } : {}),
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
      bildir('tamam', firma !== null ? 'Firma güncellendi.' : `${cevap.firma.ad} ${logoCari !== null ? 'Logo\'dan alındı.' : 'eklendi.'}`);
      kaydedildi(cevap.firma, yeniden.current);
    },
    hatada: (hata) => { if (firma !== null) eskiyseYenile(istemci, firma.id, hata); },
  });
  const kaydet = (tekrar: boolean) => { yeniden.current = tekrar; form.gonder(); };

  // Hatalı alan kapalı bölümdeyse bölüm önce açılır; odak (useHataOdagi) ancak görünen alana gider.
  useLayoutEffect(() => {
    if (form.hataNo === 0) return;
    for (const a of kok.current?.querySelectorAll('[aria-invalid="true"]') ?? []) a.closest('details')?.setAttribute('open', '');
  }, [form.hataNo]);
  useHataOdagi(form.hataNo, kok);
  // Form karttaki Düzenle'yle, Tamamla'yla ya da "yenisini aç" ile gelince imleç doğrudan yazılacak alandadır.
  useEffect(() => { (kok.current?.querySelector<HTMLElement>(`[name="${odak[0] ?? 'ad'}"]`) ?? kok.current?.querySelector<HTMLElement>('[name="ad"]'))?.focus(); }, []);

  const d = form.degerler;
  const iliskiYaz = (ad: keyof Iliski) => (o: { target: { checked: boolean } }) => { form.degistir(iliskiDegistir({ musteri: d.musteri, tedarikci: d.tedarikci, fason: d.fason }, ad, o.target.checked)); };
  const kayitli = useKayitliFirmalar(d.ad, firma?.id ?? null);
  const logoOnerisi = useLogoOnerisi(d.ad, firma === null && logoCari === null);
  // Kişinin seçtiği ilişki kalır: Logo'nun türü yalnız hiçbiri seçilmemişken öneridir.
  // Logo'da boş olan alan elle yazılanı silmez; yalnız önceki cariden gelip değişmeden kalan bilgi boşalır (iki cari karışmasın).
  const sonOneri = useRef<Partial<Degerler>>(logodan ? oneriDegerleri(logodan.oneri) : {});
  const bilgileriAl = (c: LogoCariSatiri) => {
    const oneri = oneriDegerleri(c.oneri);
    const alinan = Object.fromEntries((Object.keys(oneri) as (keyof Degerler)[]).filter((a) => oneri[a] !== '' || sonOneri.current[a] === d[a]).map((a) => [a, oneri[a]])) as Partial<Degerler>;
    sonOneri.current = oneri;
    form.degistir({ ...alinan, ...(iliskidenTur(d) === null ? {} : { musteri: d.musteri, tedarikci: d.tedarikci, fason: d.fason }) });
    logoCariYaz(c);
  };
  const oneriVar = firma === null && (kayitli.benzer.length > 0 || logoCari !== null || logoOnerisi.cariler.length > 0 || logoOnerisi.ileti !== null);
  const iliskiHatasi = form.hata('musteri');
  const sinifKaybi = firma?.musteriSinifi != null && !d.musteri && d.tedarikci ? firma.musteriSinifi : null;

  return (
    <>
      <form ref={kok} className="tc-mt-form" noValidate onSubmit={(o) => { o.preventDefault(); kaydet(false); }}>
        {form.genelHata !== null && <p className="tc-mt-hata" role="alert">{form.eskiSurum ? ESKI_SURUM_ILETISI : form.genelHata}</p>}
        <FormIzgara>
          <FormHucre genislik="yarim">
            <Girdi etiket="Firma adı" required autoComplete="off" {...form.alan('ad')}
              ipucu={kayitli.ayniAd.length > 0 ? `Bu adla kayıtlı firma var: ${kayitli.ayniAd.map((f) => f.kod ?? f.ad).join(', ')}` : firma === null ? 'Yazdıkça kayıtlı firmalar ve Logo carileri aranır.' : undefined} />
          </FormHucre>
          <FormHucre genislik="yarim">
            <fieldset className="tc-mt-iliski">
              <legend>Bizimle ilişkisi<span className="tc-alan-zorunlu" aria-hidden="true"> *</span></legend>
              <IsaretKutusu etiket="Müşteri" name="musteri" aria-invalid={iliskiHatasi !== undefined || undefined} checked={d.musteri} onChange={iliskiYaz('musteri')} />
              <IsaretKutusu etiket="Tedarikçi" checked={d.tedarikci} onChange={iliskiYaz('tedarikci')} />
              <IsaretKutusu etiket="Fason" checked={d.fason} onChange={iliskiYaz('fason')} />
              {iliskiHatasi !== undefined && <p role="alert" className="tc-mt-hata">{iliskiHatasi}</p>}
              {sinifKaybi !== null && <p role="status" className="tc-mt-iliski-not">Müşteri işareti kalktı: kaydedince müşteri sınıfı ({SINIF_ETIKETI[sinifKaybi]}) silinir.</p>}
            </fieldset>
          </FormHucre>
          {oneriVar && (
            <FormHucre genislik="tam">
              <div className="tc-mt-oneri" role="group" aria-label="Kayıtlı firma ve Logo önerileri">
                {kayitli.benzer.map((f) => (
                  <div key={f.id}>
                    <span><Rozet ton="uyari">Kayıtlı</Rozet> <strong>{f.ad}</strong> <span className="tc-mt-yok">{[f.kod, f.il, f.aktif ? null : 'pasif'].filter(Boolean).join(', ')}</span></span>
                    {varOlan && (varOlan.uygun?.(f) ?? true) && <Dugme aria-label={`${f.ad}: ${varOlan.etiket}`} onClick={() => { varOlan.yap(f); }}>{varOlan.etiket}</Dugme>}
                  </div>
                ))}
                {logoOnerisi.cariler.map((c) => (
                  <div key={c.logoKayitNo}>
                    <span><Rozet>Logo</Rozet> <strong>{c.ad ?? c.kod}</strong> <span className="tc-mt-yok">{[c.kod, c.il].filter(Boolean).join(', ')}</span></span>
                    {c.alinamaz !== null ? <span className="tc-mt-yok">{c.alinamaz}</span>
                      : c.eslesme !== null ? <span className="tc-mt-yok">Kayıtlı: {c.eslesme.kod ?? c.eslesme.ad}</span>
                        : <Dugme simge="download" aria-label={`${c.ad ?? c.kod}: Bilgileri al`} onClick={() => { bilgileriAl(c); }}>Bilgileri al</Dugme>}
                  </div>
                ))}
                {logoCari !== null && (
                  <div>
                    <span><Rozet ton="bilgi">Logo&apos;dan</Rozet> <span className="mono">{logoCari.kod}</span></span>
                    <Dugme simge="x" onClick={() => { logoCariYaz(null); form.degistir({ kod: '' }); }}>Logo bağını bırak</Dugme>
                  </div>
                )}
                {logoOnerisi.ileti !== null && <p className="tc-mt-yok" role="status">{logoOnerisi.ileti}</p>}
              </div>
            </FormHucre>
          )}
          <FormHucre genislik="kisa"><Girdi etiket="Vergi no" autoComplete="off" {...form.alan('vergiNo')} /></FormHucre>
          <FormHucre genislik="kisa"><Girdi etiket="Telefon" type="tel" autoComplete="off" {...form.alan('telefon')} /></FormHucre>
          <FormHucre genislik="kisa"><Girdi etiket="E-posta" type="email" autoComplete="off" {...form.alan('ePosta')} /></FormHucre>
          <FormHucre genislik="kisa"><Girdi etiket="İl" autoComplete="off" {...form.alan('il')} /></FormHucre>
        </FormIzgara>
        <div className="tc-mt-bolumler">
          <AcilirBolum baslik={d.tedarikci ? 'Ne yapar, ne satar' : 'Sektör'} simge="tool" ilkAcik={odak.includes('faaliyetTurleri')}>
            {firma !== null && sinif === null
              ? <p className="tc-mt-yok">Kayıtlı sınıflandırma okunamadı; bu kayıtta değişmez.</p>
              : <SiniflandirmaAlanlari secim={d} yaz={(y) => { form.degistir(y); }} mevcut={sinif} tedarikci={d.tedarikci} hata={(a) => form.hata(SINIF_ALANLARI.find((x) => x === a) ?? a)} />}
          </AcilirBolum>
          <AcilirBolum baslik="Adres ve konum" simge="pin" ilkAcik={odak.includes('adres')}>
            <FormIzgara>
              <FormHucre genislik="tam"><Girdi etiket="Adres" autoComplete="off" {...form.alan('adres')} /></FormHucre>
              <FormHucre genislik="yarim"><Girdi etiket="İlçe" autoComplete="off" {...form.alan('ilce')} /></FormHucre>
              <FormHucre genislik="yarim"><Girdi etiket="Posta kodu" autoComplete="off" {...form.alan('postaKodu')} /></FormHucre>
              <FormHucre genislik="tam">
                <KonumGirisi enlem={d.enlem} boylam={d.boylam} degistir={form.degistir} enlemHata={form.hata('enlem')} boylamHata={form.hata('boylam')} />
              </FormHucre>
            </FormIzgara>
          </AcilirBolum>
          <AcilirBolum baslik="Ticari bilgiler" simge="file">
            <FormIzgara>
              <FormHucre genislik="kisa"><Girdi etiket="Vergi dairesi" autoComplete="off" {...form.alan('vergiDairesi')} /></FormHucre>
              <FormHucre genislik="kisa"><Girdi etiket="Para birimi" maxLength={3} autoComplete="off" {...form.alan('paraBirimi')} /></FormHucre>
              <FormHucre genislik="kisa"><Girdi etiket="Vade günü" inputMode="numeric" autoComplete="off" {...form.alan('vadeGunu')} /></FormHucre>
              <FormHucre genislik="kisa"><Girdi etiket="Ülke kodu" maxLength={2} autoComplete="off" {...form.alan('ulkeKodu')} /></FormHucre>
              {d.musteri && (
                <FormHucre genislik="yarim">
                  <Secim etiket="Müşteri sınıfı" ipucu="Plan sırasını etkilemez; plana yalnız üretim emrinin önceliği girer." secenekler={SINIF_SECENEKLERI} bosSecenek="Sınıfsız"
                    value={d.musteriSinifi} onChange={(o) => { const s = o.target.value; form.degistir({ musteriSinifi: sinifMi(s) ? s : '' }); }} />
                </FormHucre>
              )}
            </FormIzgara>
          </AcilirBolum>
          <AcilirBolum baslik="Kod ve kısaltma" simge="edit" ilkAcik={logodan !== undefined}>
            <FormIzgara>
              <FormHucre genislik="yarim">
                <Girdi etiket="Kod" autoComplete="off" readOnly={logoCari !== null}
                  ipucu={logoCari !== null ? 'Logo cari kodu; değiştirilemez.' : firma === null ? 'Boş bırakılırsa kayıtta otomatik verilir.' : undefined} {...form.alan('kod')} />
              </FormHucre>
              <FormHucre genislik="yarim">
                <Girdi etiket="Kısaltma" autoComplete="off" maxLength={5} ipucu={kisaltmaIpucu(firma?.kisaltma ?? null, firma === null, d.kisaltma)} {...form.alan('kisaltma')}
                  onChange={(o) => { form.degistir({ kisaltma: o.target.value.toLocaleUpperCase('tr').replaceAll('İ', 'I') }); }} />
              </FormHucre>
            </FormIzgara>
          </AcilirBolum>
        </div>
        <button type="submit" hidden tabIndex={-1} aria-hidden="true" />
      </form>
      {altYeri !== null && createPortal(
        <>
          <Dugme onClick={vazgec} disabled={form.gonderiliyor}>Vazgeç</Dugme>
          {artArda && firma === null && !telefon && <Dugme simge="plus" disabled={form.gonderiliyor} onClick={() => { kaydet(true); }}>Kaydet, yenisini aç</Dugme>}
          <Dugme tur="birincil" simge="check" yukleniyor={form.gonderiliyor} onClick={() => { kaydet(false); }}>Kaydet</Dugme>
        </>, altYeri)}
      {benzer.pencere}
    </>
  );
}

// Yeni firma penceresi: firma listesinde ve öteki modüllerin firma aramasında (FirmaLogoParcalari) aynıdır.
export function FirmaFormu({ kapat, baslik = 'Yeni firma', varsayilan = YOK, ilkAd = '', kaydedildi, ...geri }: Pick<Ozellikler, 'varsayilan' | 'ilkAd' | 'logodan' | 'varOlan' | 'artArda'> & {
  kapat: () => void; baslik?: string; kaydedildi: (firma: Firma) => void;
}) {
  const [altYeri, altYeriYaz] = useState<HTMLElement | null>(null);
  // "Kaydet, yenisini aç" formu baştan kurar: alanlar boşalır, istek kimliği yenilenir, ilişki seçimi kalır.
  const [tur, turYaz] = useState({ no: 0, iliski: varsayilan });
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik={baslik} alt={<span ref={altYeriYaz} className="tc-mt-alt" />}>
      <FirmaFormGovdesi key={tur.no} {...geri} {...(tur.no > 0 ? { logodan: undefined } : {})} firma={null} varsayilan={tur.iliski} ilkAd={tur.no === 0 ? ilkAd : ''} vazgec={kapat} altYeri={altYeri}
        kaydedildi={(f, yeniden) => { if (yeniden) turYaz((t) => ({ no: t.no + 1, iliski: iliskisi(f) })); else kaydedildi(f); }} />
    </Pencere>
  );
}

const useGecikmeli = (m: string, ms: number): string => {
  const [son, sonYaz] = useState(m.trim());
  useEffect(() => { const s = setTimeout(() => { sonYaz(m.trim()); }, ms); return () => { clearTimeout(s); }; }, [m, ms]);
  return son;
};

// Aynı ad engel değildir (aynı adlı iki şube olabilir), yalnız uyarıdır: yazarken mevcut kartlar aranır, kendisi sayılmaz.
const AD_ARAMA_BEKLEMESI_MS = 400;
const AD_ARAMA_SATIRI = 20;
const ONERI_SAYISI = 3;
function useKayitliFirmalar(ad: string, kendisi: number | null): { ayniAd: FirmaSatiri[]; benzer: FirmaSatiri[] } {
  const aranan = useGecikmeli(ad, AD_ARAMA_BEKLEMESI_MS);
  const sorgu = { ara: aranan, sayfaBoyu: AD_ARAMA_SATIRI };
  const cevap = useQuery({
    queryKey: anahtarlar.liste(sorgu),
    queryFn: () => api.get<FirmaListesiCevabi>(`/musteri-tedarikci/firmalar${sorguMetni(sorgu)}`),
    enabled: aranan.length >= 2,
  });
  if (aranan.length < 2 || !cevap.data) return { ayniAd: [], benzer: [] };
  const hedef = adSade(aranan);
  const l = cevap.data.satirlar.filter((f) => f.id !== kendisi);
  return { ayniAd: l.filter((f) => adSade(f.ad) === hedef), benzer: aranan.length >= LOGO_EN_AZ ? l.slice(0, ONERI_SAYISI) : [] };
}

// Yeni firmanın adı yazılırken Logo'ya kendiliğinden bakılır. Form cevabı beklemez; Logo kapalıysa ya da doluysa tek satır yazar.
const LOGO_EN_AZ = 3;
const LOGO_BEKLEMESI_MS = 700;
function useLogoOnerisi(ad: string, etkin: boolean): { cariler: LogoCariSatiri[]; ileti: string | null } {
  const aranan = useGecikmeli(ad, LOGO_BEKLEMESI_MS);
  const acik = etkin && aranan.length >= LOGO_EN_AZ;
  const s = useQuery({
    queryKey: anahtarlar.logoCari(aranan),
    queryFn: () => api.get<LogoCariAramaCevabi>(`/musteri-tedarikci/logo-cari/ara?q=${encodeURIComponent(aranan)}`),
    enabled: acik,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: (q) => (q.state.data?.durum === 'tamam' ? 10 * 60_000 : 0),
  });
  if (!acik) return { cariler: [], ileti: null };
  if (s.isError) return { cariler: [], ileti: 'Logo\'ya bakılamadı.' };
  if (s.data === undefined) return { cariler: [], ileti: null };
  if (s.data.durum !== 'tamam') return { cariler: [], ileti: s.data.durum === 'mesgul' ? 'Logo meşgul; firmayı elle yazıp kaydedebilirsiniz.' : 'Logo\'ya bakılamadı.' };
  const { cariler } = s.data;
  return { cariler: cariler.slice(0, ONERI_SAYISI), ileti: cariler.length > ONERI_SAYISI ? `Logo'da ${String(cariler.length - ONERI_SAYISI)} cari daha var; adı uzatın.` : null };
}
