import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { LogoDurumuCevabi, LogoGecisCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import type { LogoMalzemeAramaCevabi, LogoMalzemeAramaDurumuCevabi, LogoMalzemeEkleCevabi } from '#paylasilan/sozlesme/logo.ts';
import { Dugme, OnayPenceresi, Rozet, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useKorumaliKomut, useTekGonderim } from '../../../../ortak/veri/korumali-komut.ts';
import { zamanMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { TUR_ADLARI as LOGO_TUR_ADLARI } from '../../LogoGonderimi.tsx';
import { LOGO_GECIS_ANAHTARI, logoTurMetni, TekAlmaPenceresi, type Satir } from '../../LogoMalzemeGecisi.tsx';
import { LOGO_GELEN_ANAHTARI } from '../../LogodanGelenler.tsx';
import { MALZEMELER_YENI } from '../veri.ts';
import { LOGO_OTOMATIK_BEKLEME_MS } from '../../logo-secim.ts';
import { hizmetKartiYolu } from '../../../satin-alma/disari.ts';
import type { KatalogKarti } from '../tipler.ts';
import { logoHizmetininKarti, useLogoHizmetleri, type LogoHizmeti } from './logo-hizmet.ts';
import './katalog.css';

// 4463 (kart B): katalogda yazılan metin Logo'da da kendiliğinden aranır (yazma bitince); düğme yeniden aramak içindir. Yardımcı tek lisanslı,
// cevap 60 sn'ye kadar: sunucu önbellek, kuyruk ve kişi sınırı tutar, aşımda "meşgul" döner. Bulunan kartlar
// okunmuş kopyaya yazılır ve Logo geçişindeki satırla (tür, birim seti, CORE karşılığı) listenin üstündeki şeritte gösterilir.
// Alma ve bağlama Logo geçişindeki tek kart işlemleridir; Logo'ya yazılmaz. Malzeme cevabından sonra Logo'nun hizmet kartları da aranır ve
// aynı listede "Hizmet" olarak durur; hizmet kartı Logo'dan alınmaz, bilgileri dolu yeni kart açılır.

// Sunucudaki sınırlarla aynı (paylasilan/sozlesme/logo.ts LOGO_MALZEME_ARAMA_EN_AZ ve _SONUCU); istemci zod taşıyan dosyayı değer olarak ithal etmez.
const LOGO_MALZEME_ARAMA_EN_AZ = 3;
const LOGO_MALZEME_ARAMA_SONUCU = 20;

type Sonuc =
  | { tur: 'bulundu'; metin: string; zaman: Date; kayitlar: readonly number[]; dolu: boolean }
  | { tur: 'yok'; metin: string; ileti: string }
  | { tur: 'hata'; metin: string; ileti: string };

const sureMetni = (sn: number): string => `${Math.floor(sn / 60)}:${String(sn % 60).padStart(2, '0')}`;
// Köprünün sistem hata kodu (ECONNREFUSED gibi) kullanıcıya gösterilmez; neden metni kalır.
const kodsuz = (ileti: string): string => ileti.replace(/\s*\(([A-Z][A-Z0-9_]{2,})\)/g, '');

const KOD_CAKISMASI_ACIKLAMASI = "Bu kod CORE'da başka bir Logo kaydına bağlı kartta";

// 4654: `katalogdaVar` verilirse (katalog sayfası) katalogda eşleşen kart varken şerit tek satır gelir, liste aşağı itilmez;
// yoksa açık gelir. Yeni malzeme ilk adımı bunu vermez, şerit bugünkü gibi açık durur.
export function useKatalogLogoAramasi({ metin, yazabilir, kartlar, kartAc, katalogdaVar }: {
  metin: string; yazabilir: boolean; kartlar: readonly KatalogKarti[]; kartAc: (kimlik: string) => void; katalogdaVar?: boolean;
}): {
  dugme: ReactNode; serit: ReactNode; neden: string | null;
} {
  const istemci = useQueryClient();
  const yonlendir = useNavigate();
  const { bildir } = useBildirim();
  const [sonuc, sonucYaz] = useState<Sonuc | null>(null);
  // null: kendiliğinden (katalogda kart varsa kapalı); true/false: kişinin "Gizle" ya da "Göster" seçimi.
  const [gizli, gizliYaz] = useState<boolean | null>(null);
  const [baslangic, baslangicYaz] = useState<number | null>(null);
  const [gecen, gecenYaz] = useState(0);
  const [alinan, alinanYaz] = useState<Satir | null>(null);
  const [baglanan, baglananYaz] = useState<Satir | null>(null);
  const aranan = metin.trim();

  const durum = useQuery({
    queryKey: ['malzemeler', 'logo-arama-durumu'],
    enabled: yazabilir,
    queryFn: () => api.get<LogoMalzemeAramaDurumuCevabi>('/logo-gecisi/malzeme-arama-durumu'),
  });
  const logoDurumu = useQuery({
    queryKey: ['malzemeler', 'logo-durumu'],
    enabled: yazabilir && sonuc?.tur === 'bulundu',
    queryFn: () => api.get<LogoDurumuCevabi>('/malzeme-logo-durumu'),
  });
  const kayitlar = sonuc?.tur === 'bulundu' ? sonuc.kayitlar : [];
  const satirlar = useQuery({
    queryKey: [...LOGO_GECIS_ANAHTARI, 'katalog', kayitlar.join(',')],
    enabled: kayitlar.length > 0,
    queryFn: () => api.get<LogoGecisCevabi>(`/malzeme-logo-gecisi?${new URLSearchParams({ kayitlar: kayitlar.join(','), sayfa: '0' }).toString()}`),
  });

  const bitti = () => { baslangicYaz(null); gecenYaz(0); };
  const ekle = useKorumaliKomut({
    gonder: (o: { kartlar: number[]; metin: string }, deneme) => api.post<LogoMalzemeEkleCevabi>('/logo-gecisi/malzeme-ekle', { kartlar: o.kartlar }, deneme),
    onSuccess: (_c, o) => {
      bitti();
      sonucYaz({ tur: 'bulundu', metin: o.metin, zaman: new Date(), kayitlar: o.kartlar, dolu: o.kartlar.length >= LOGO_MALZEME_ARAMA_SONUCU });
      gizliYaz(null);
    },
    onError: (e, o) => { bitti(); sonucYaz({ tur: 'hata', metin: o.metin, ileti: hataIletisi(e, 'Logo\'da bulunan kartlar okunamadı') }); },
  });
  const ara = useTekGonderim({
    mutationFn: (q: string) => api.get<LogoMalzemeAramaCevabi>(`/logo-gecisi/malzeme-ara?${new URLSearchParams({ q }).toString()}`),
    onSuccess: (r, q) => {
      if (r.durum !== 'tamam') { bitti(); sonucYaz({ tur: 'hata', metin: q, ileti: r.ileti ?? 'Logo\'da aranamadı.' }); return; }
      if (r.kartlar.length === 0) { bitti(); sonucYaz({ tur: 'yok', metin: q, ileti: `"${q}" Logo'da da yok. Kod ya da adın bir parçasıyla deneyin.` }); return; }
      ekle.mutate({ kartlar: r.kartlar.map((k) => k.logoKayitNo), metin: q });
    },
    onError: (e, q) => { bitti(); sonucYaz({ tur: 'hata', metin: q, ileti: hataIletisi(e, 'Logo\'da aranamadı') }); },
  });
  const bekliyor = ara.isPending || ekle.isPending;
  const hizmet = useLogoHizmetleri(!bekliyor && (sonuc?.tur === 'bulundu' || sonuc?.tur === 'yok') ? sonuc.metin : null);
  const bulunan = kayitlar.length + hizmet.kartlar.length;
  const sayi = hizmet.kartlar.length === 0 ? `${kayitlar.length} kart` : [kayitlar.length > 0 ? `${kayitlar.length} malzeme` : null, `${hizmet.kartlar.length} hizmet kartı`].filter(Boolean).join(', ');
  const dolu = (sonuc?.tur === 'bulundu' && sonuc.dolu) || hizmet.kartlar.length >= LOGO_MALZEME_ARAMA_SONUCU;
  useEffect(() => {
    if (baslangic === null) return undefined;
    const z = setInterval(() => gecenYaz(Math.floor((Date.now() - baslangic) / 1000)), 1000);
    return () => clearInterval(z);
  }, [baslangic]);
  // Kendiliğinden arama aynı metni ikinci kez sormaz ("Gizle" sonucu siler ama metin aranmış sayılır).
  const sonAranan = useRef<string | null>(null);
  const basla = (q: string) => {
    if (bekliyor) return;
    sonAranan.current = q;
    baslangicYaz(Date.now());
    gecenYaz(0);
    gizliYaz(null);
    ara.mutate(q);
  };

  const logoAcik = durum.data?.acik === true;
  // 4654: metin silinir ya da 3 karakterin altına inerse eski sonuç kalkar; aynı metin yeniden yazılınca yeniden aranır.
  const kisa = aranan.length < LOGO_MALZEME_ARAMA_EN_AZ;
  useEffect(() => {
    if (!kisa || bekliyor) return;
    sonAranan.current = null;
    sonucYaz(null);
    gizliYaz(null);
  }, [kisa, bekliyor]);
  useEffect(() => {
    if (!yazabilir || !logoAcik || aranan.length < LOGO_MALZEME_ARAMA_EN_AZ) return undefined;
    if (bekliyor || sonAranan.current === aranan) return undefined;
    const z = setTimeout(() => basla(aranan), LOGO_OTOMATIK_BEKLEME_MS);
    return () => clearTimeout(z);
  }, [aranan, logoAcik, yazabilir, bekliyor, basla]);

  const yenile = async () => {
    await istemci.invalidateQueries({ queryKey: LOGO_GECIS_ANAHTARI });
    await istemci.invalidateQueries({ queryKey: LOGO_GELEN_ANAHTARI });
    await istemci.invalidateQueries({ queryKey: MALZEMELER_YENI });
  };
  const bagla = useTekGonderim({
    mutationFn: (k: Satir) => api.post(`/malzeme-logo-kartlari/${k.logoKayitNo}/bagla`, { surum: k.tmi?.surum }),
    onSuccess: async (_c, k) => {
      baglananYaz(null);
      bildir('tamam', `${k.kod} Logo kaydı ${k.tmi?.stokKodu ?? ''} kartına bağlandı.`);
      await yenile();
    },
    onError: (e) => { baglananYaz(null); bildir('hata', hataIletisi(e, 'Bağlanamadı')); },
  });

  if (!yazabilir) return { dugme: null, serit: null, neden: null };
  const neden = durum.data && !durum.data.acik ? durum.data.neden ?? 'Logo\'da arama kapalı.'
    : aranan.length < LOGO_MALZEME_ARAMA_EN_AZ ? `En az ${LOGO_MALZEME_ARAMA_EN_AZ} karakter yazın.` : null;

  const dugme = (
    <span className="tc-mk-logo-ara">
      <Dugme
        simge="search" disabled={neden !== null || durum.isPending} yukleniyor={bekliyor}
        onClick={() => basla(aranan)}
      >
        Logo'da da ara
      </Dugme>
      <span className="tc-mk-logo-not">{neden ?? `En çok ${LOGO_MALZEME_ARAMA_SONUCU} sonuç gösterilir.`}</span>
    </span>
  );

  const satirHucresi = (k: Satir): { rozet: ReactNode; eylem: ReactNode; not?: string } => {
    if (!k.aktif) return { rozet: <Rozet ton="pasif">Logo'da pasif</Rozet>, eylem: <span className="tc-mk-logo-not">Pasif kart alınmaz</span> };
    if (k.durum === 'bagli' && k.tmi) {
      return { rozet: <Rozet ton="tamam">CORE'da: {k.tmi.stokKodu}</Rozet>, eylem: <Dugme simge="next" onClick={() => kartAc(k.tmi!.kimlik)}>Kartı aç</Dugme> };
    }
    if (k.durum === 'kod-cakismasi') {
      return {
        rozet: <Rozet ton="hata">Kod çakışması</Rozet>,
        eylem: null,
        // Eylem sütunu genişlerse listenin bütün satırlarının sütunları kayar; not satırın altında tam genişlikte durur.
        not: KOD_CAKISMASI_ACIKLAMASI,
      };
    }
    const baglanir = k.durum === 'bagsiz' && k.tmi !== null && k.tmi.onayDurumu !== 'iptal';
    return {
      rozet: <Rozet ton="uyari">Bağlı değil</Rozet>,
      eylem: (
        <span className="tc-mk-logo-eylemler">
          {k.durum === 'yeni' && <Dugme simge="download" aria-label={`${k.kod} CORE'a al`} onClick={() => alinanYaz(k)}>CORE'a al</Dugme>}
          {baglanir && (
            <Dugme simge="tag" aria-label={`${k.kod} var olan karta bağla`} title={`Aynı kodlu ${k.tmi!.stokKodu} kartına bağlar`} onClick={() => baglananYaz(k)}>
              Var olan karta bağla
            </Dugme>
          )}
        </span>
      ),
    };
  };

  const hizmetSatiri = (h: LogoHizmeti): ReactNode => {
    const kart = logoHizmetininKarti(kartlar, h.kod);
    return (
      <li key={`hizmet-${h.logoKayitNo}`} className="tc-mk-logo-satir">
        <span className="tc-mk-logo-kod">{h.kod}<small>Logo kodu</small></span>
        <span>{h.ad ?? '—'}</span>
        <span>—<small>Birim seti</small></span>
        <span>Hizmet</span>
        <span>{kart ? <Rozet ton="tamam">CORE'da: {kart.kayit.com.kod}</Rozet> : h.coreda ? <Rozet ton="tamam">CORE'da</Rozet> : <Rozet ton="uyari">CORE'da yok</Rozet>}</span>
        <span>
          {kart ? <Dugme simge="next" onClick={() => kartAc(kart.kimlik)}>Kartı aç</Dugme>
            : !h.coreda && <Dugme simge="plus" aria-label={`${h.kod} için hizmet kartı aç`} onClick={() => void yonlendir(hizmetKartiYolu({ ad: h.ad ?? h.kod, logoKodu: h.kod }))}>Hizmet kartı aç</Dugme>}
        </span>
      </li>
    );
  };
  const hizmetNotu = hizmet.not === 'araniyor' ? <p className="tc-mk-logo-not">Logo hizmet kartlarında aranıyor…</p>
    : hizmet.not === 'hata' ? <p className="tc-mk-logo-not">Logo hizmet kartları aranamadı. <Dugme simge="rotate" onClick={hizmet.tekrar}>Hizmetlerde yeniden ara</Dugme></p> : null;

  let govde: ReactNode = null;
  if (bekliyor) {
    govde = (
      <>
        <div className="tc-mk-logo-bas"><strong>Logo'da aranıyor…</strong><Rozet ton="bilgi">Bekleniyor</Rozet></div>
        <p className="tc-mk-logo-not">Logo'dan cevap bekleniyor · <span aria-hidden="true">{sureMetni(gecen)}</span></p>
        <p className="tc-mk-logo-not">Logo yavaşsa 1 dakika sürebilir. Arama iptal edilemez; sayfada çalışmaya devam edebilirsiniz.</p>
      </>
    );
  } else if (sonuc?.tur === 'hata') {
    govde = (
      <>
        <div className="tc-mk-logo-bas"><strong>Aranamadı</strong><Rozet ton="hata">Hata</Rozet></div>
        <p className="tc-mk-logo-not" role="alert">{kodsuz(sonuc.ileti)}</p>
        <span className="tc-mk-logo-eylemler">
          <Dugme simge="rotate" onClick={() => basla(sonuc.metin)}>Tekrar dene</Dugme>
          <Dugme onClick={() => sonucYaz(null)}>Gizle</Dugme>
        </span>
        <p className="tc-mk-logo-not">Sürerse Sistem Merkezi &gt; Bakım &gt; Bağlantı izleme'de Logo yardımcısını deneyin.</p>
      </>
    );
  } else if (sonuc?.tur === 'yok' && bulunan === 0) {
    govde = hizmetNotu !== null ? (
      <>
        <div className="tc-mk-logo-bas"><strong>Logo'da malzeme kartı yok</strong><span className="tc-mk-logo-not">"{sonuc.metin}" için</span><Dugme onClick={() => sonucYaz(null)}>Gizle</Dugme></div>
        {hizmetNotu}
      </>
    ) : (
      <>
        <div className="tc-mk-logo-bas"><strong>Logo'da da bulunamadı</strong><Rozet ton="pasif">0 kart</Rozet><Dugme onClick={() => sonucYaz(null)}>Gizle</Dugme></div>
        <p className="tc-mk-logo-not">{sonuc.ileti}</p>
      </>
    );
  } else if (sonuc?.tur === 'bulundu' || sonuc?.tur === 'yok') {
    const liste = satirlar.data?.kartlar ?? [];
    govde = (
      <>
        <div className="tc-mk-logo-bas">
          <strong>Logo'da bulunanlar</strong>
          <span className="tc-mk-logo-not">{dolu && hizmet.kartlar.length === 0 ? 'İlk 20 kart' : sayi} · "{sonuc.metin}" için{sonuc.tur === 'bulundu' && `, ${zamanMetni(sonuc.zaman.toISOString())}`}</span>
          <Dugme onClick={() => gizliYaz(true)}>Gizle</Dugme>
        </div>
        {dolu && <p className="tc-mk-logo-not">Daha çok sonuç olabilir; aramayı daraltın.</p>}
        {satirlar.isError && <p className="tc-mk-logo-not" role="alert">{hataIletisi(satirlar.error, 'Bulunan kartlar okunamadı')}</p>}
        <ul className="tc-mk-logo-liste">
          {liste.map((k) => {
            const h = satirHucresi(k);
            return (
              <li key={k.logoKayitNo} className="tc-mk-logo-satir">
                <span className="tc-mk-logo-kod">{k.kod}<small>Logo kodu</small></span>
                <span>{k.ad ?? '—'}</span>
                <span>{k.birimSeti ?? '—'}<small>Birim seti</small></span>
                <span>{logoTurMetni(k.kartTuru, logoDurumu.data, LOGO_TUR_ADLARI) ?? '—'}</span>
                <span>{h.rozet}</span>
                <span>{h.eylem}</span>
                {h.not && <span className="tc-mk-logo-satir-not">{h.not}</span>}
              </li>
            );
          })}
          {hizmet.kartlar.map(hizmetSatiri)}
        </ul>
        {hizmetNotu}
      </>
    );
  }

  // 4654: kapalı şerit tek satırdır; hangi metin için arandığını yazar.
  const kapali = gizli ?? katalogdaVar === true;
  let tekSatir: ReactNode = null;
  if (bekliyor && katalogdaVar === true && gizli !== false) {
    tekSatir = <><span>Logo'da aranıyor… <span aria-hidden="true">{sureMetni(gecen)}</span></span></>;
  } else if (!bekliyor && sonuc !== null && bulunan > 0 && kapali) {
    tekSatir = (
      <>
        <span>Logo'da {dolu ? 'en az ' : ''}{sayi} bulundu <span className="tc-mk-logo-not">· "{sonuc.metin}" için</span></span>
        <Dugme aria-label={`Logo'da bulunanları göster (${bulunan})`} onClick={() => gizliYaz(false)}>Göster</Dugme>
      </>
    );
  } else if (!bekliyor && sonuc?.tur === 'yok' && kapali) {
    tekSatir = hizmetNotu ?? <span className="tc-mk-logo-not">Logo'da "{sonuc.metin}" için kart yok.</span>;
  } else if (!bekliyor && sonuc?.tur === 'hata' && katalogdaVar === true && gizli !== false) {
    tekSatir = (
      <>
        <strong>Aranamadı</strong>
        <span className="tc-mk-logo-not" role="alert">{kodsuz(sonuc.ileti)}</span>
        <Dugme simge="rotate" onClick={() => basla(sonuc.metin)}>Tekrar dene</Dugme>
      </>
    );
  }

  const serit = (
    <>
      <div className="tc-mk-logo-durum" aria-live="polite">
        {bekliyor ? 'Logo\'da aranıyor.' : bulunan > 0 ? `Logo'da ${sayi} bulundu.` : sonuc?.tur === 'yok' && hizmet.not === null ? 'Logo\'da da bulunamadı.' : ''}
      </div>
      {govde !== null && (tekSatir !== null
        ? <div className="tc-mk-logo-serit tc-mk-logo-tek" aria-busy={bekliyor}>{tekSatir}</div>
        : <section className="tc-mk-logo-serit" aria-label="Logo'da bulunanlar" aria-busy={bekliyor}>{govde}</section>)}
      {alinan && (
        <TekAlmaPenceresi
          satir={alinan} turAdlari={LOGO_TUR_ADLARI} karsiliklar={logoDurumu.data?.karsiliklar ?? []}
          kapat={() => alinanYaz(null)} alindi={yenile}
        />
      )}
      <OnayPenceresi
        acik={baglanan !== null}
        baslik="Aynı malzeme: kart Logo kaydına bağlansın mı?"
        onayMetni="Bağla"
        yukleniyor={bagla.isPending}
        onayla={() => { if (baglanan) bagla.mutate(baglanan); }}
        vazgec={() => baglananYaz(null)}
      >
        {baglanan && `${baglanan.tmi?.stokKodu ?? ''} kartı Logo'daki ${baglanan.kod} kaydına bağlanır; kart kodu değişmez, Logo'ya yazılmaz.`}
      </OnayPenceresi>
    </>
  );
  // 4520 a: yeni malzeme ilk adımı Logo kapalıyken nedeni yazar (karakter sınırı değil, kapalılık).
  const kapaliNeden = durum.data && !durum.data.acik ? durum.data.neden ?? 'Logo\'da arama kapalı.' : null;
  return { dugme, serit, neden: kapaliNeden };
}
