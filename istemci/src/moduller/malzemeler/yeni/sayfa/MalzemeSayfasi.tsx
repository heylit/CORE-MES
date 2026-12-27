import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { adrestekiOnayEylemi, ONAY_EYLEMI_PARAMETRESI } from '#paylasilan/sozlesme/eposta-sabitleri.ts';
import { DurumKutusu, Dugme, OnayPenceresi, SayfaBasligi, Sekmeler, type MenuOgesi, type Sekme } from '../../../../ortak/arayuz/index.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { GecmisDugmesi } from '../../../denetim/disari.ts';
import { MalzemeDegisiklikleri } from '../../../degisiklik-yonetimi/disari.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { Birlestir } from '../katalog/Birlestir.tsx';
import { katalogaDonuluyor } from '../katalog/donus.ts';
import { useKartIslemleri } from '../katalog/kart-islemleri.ts';
import { KartAlternatifSekmesi, KartBilgisi, KartDosyalari, KartTeknik, teknikBolumuVar } from '../katalog/KartBilgisi.tsx';
import { LogoBolumu } from '../katalog/LogoBolumu.tsx';
import { resimliTur } from '../ortak/ResimAlani.tsx';
import { Revizyonlar } from '../katalog/paneller.tsx';
import { kategoriAdi, turAdi, turOf } from '../katalog/kategori.ts';
import { kimlikOf } from '../katalog/liste.ts';
import { SahaGorunumu } from '../katalog/Saha.tsx';
import * as K from '../kurallar/index.ts';
import { useKuralBaglami } from '../kurallar/index.ts';
import { ONAY } from '../sabitler/index.ts';
import { YENI_KOK, type EkranOzellikleri } from '../sekmeler.ts';
import { useStokOkur } from '../stok-miktari.tsx';
import { BilgiSeridi } from './BilgiSeridi.tsx';
import { useBirimSistemi } from '../tercihler.ts';
import type { KatalogKarti } from '../tipler.ts';
import { useKartlar, useKgFiyatlari } from '../veri.ts';
import type { KartKullanimAyrintisi } from '#paylasilan/sozlesme/malzemeler.ts';
import { BirimKilidiPenceresi, type BirimKilidi } from './BirimKilidi.tsx';
import { KullanimPenceresi } from './KullanimListesi.tsx';
import { SatisSekmesi, useSatisOkur } from './SatisSekmesi.tsx';
import { StokSekmesi } from './StokSekmesi.tsx';
import { UretimSekmesi, useRotaOkur } from './UretimSekmesi.tsx';
import './malzeme-sayfasi.css';

// Malzeme sayfası (3839 a, sekmeli tam sayfa): künye, eylemler ve her biri kendi modülünün ucundan, seçilince okunan sekmeler.
// 4520 a: eski tek uzun Kart sekmesi Genel, Teknik, Dosyalar ve Alternatifler'e bölündü; Genel'in adres anahtarı eski bağlantılar
// bozulmasın diye 'kart' kalır. Sonra Stok, Satış (3854), Üretim (rota) ve Değişiklikler (revizyon geçmişiyle).
export type SayfaSekmesi = 'kart' | 'teknik' | 'dosyalar' | 'alternatifler' | 'stok' | 'satis' | 'uretim' | 'degisiklik';

export const malzemeSayfasiYolu = (kimlik: string, sekme?: SayfaSekmesi): string =>
  `${YENI_KOK}/kart/${encodeURIComponent(kimlik)}${sekme && sekme !== 'kart' ? `?sekme=${sekme}` : ''}`;

type Pencere = { tur: 'saha' } | { tur: 'birlestir'; kimlikler: string[] } | { tur: 'sil' } | { tur: 'kullanim'; kullanim: KartKullanimAyrintisi }
  | { tur: 'birim'; kilit: BirimKilidi };

interface SekmeTanimi extends Sekme<SayfaSekmesi> {
  gorur: boolean;
  icerik: () => ReactNode;
}

export function MalzemeSayfasi({ ortam, yetki, git }: EkranOzellikleri) {
  const { kimlik = '' } = useParams();
  const kartlarSorgusu = useKartlar();
  const oturum = useOturum();
  const [birim] = useBirimSistemi();
  const kisiId = oturum.data?.id ?? 0;
  const kisiAd = oturum.data?.ad ?? '';
  const kisi = useMemo(() => ({ id: kisiId, ad: kisiAd }), [kisiId, kisiAd]);
  const kartlar = useMemo(() => kartlarSorgusu.data ?? [], [kartlarSorgusu.data]);
  const b = useKuralBaglami({ ortam, kartlar, kisi, birim, yetki });
  const kart = kartlar.find((k) => k.kimlik === kimlik);
  const yonlendir = useNavigate();
  const geri = { etiket: 'Malzeme Kataloğu', yap: () => { void yonlendir(`${YENI_KOK}${katalogaDonuluyor()}`); } };

  if (kartlarSorgusu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (kartlarSorgusu.isError) return <DurumKutusu durum="hata" yenile={() => void kartlarSorgusu.refetch()} />;
  if (!kart) {
    return (
      <section className="tc-ms" aria-label="Malzeme sayfası">
        <SayfaBasligi baslik="Malzeme bulunamadı" geri={geri} />
        <DurumKutusu durum="bos" mesaj="Bu malzeme katalogda yok. Silinmiş olabilir; silinen kartlar Arşiv'dedir." />
      </section>
    );
  }
  return <Sayfa key={kart.kimlik} kart={kart} kartlar={kartlar} b={b} yetki={yetki} git={git} geri={geri} />;
}

function Sayfa({ kart, kartlar, b, yetki, git, geri }: Pick<EkranOzellikleri, 'yetki' | 'git'> & {
  kart: KatalogKarti; kartlar: readonly KatalogKarti[]; b: ReturnType<typeof useKuralBaglami>; geri: { etiket: string; yap: () => void };
}) {
  const yonlendir = useNavigate();
  const [adres, adresYaz] = useSearchParams();
  const [pencere, pencereYaz] = useState<Pencere | null>(null);
  const islem = useKartIslemleri(b);
  const kgFiyatlari = useKgFiyatlari(kartlar, yetki.kgFiyatiOkur);
  const stokOkur = useStokOkur();
  const rotaOkur = useRotaOkur();
  const satisOkur = useSatisOkur();
  const oturum = useYetki();
  const dy = oturum.var('sayfa.degisiklik-yonetimi');
  const x = kart.kayit;
  const hizmet = x.tur === 'hizmet';
  const kilitli = K.pasifKilitli(x, b);
  const ac = (k: string) => { void yonlendir(malzemeSayfasiYolu(k)); };

  const stokGorur = !hizmet && stokOkur;
  const sekmeler: SekmeTanimi[] = [
    {
      anahtar: 'kart', baslik: 'Genel', simge: 'file', gorur: true,
      icerik: () => (
        <KartBilgisi
          kart={kart} kartlar={kartlar} yetki={yetki} b={b} git={git} kgFiyati={kgFiyatlari ? kgFiyatlari.get(kart.kimlik) ?? null : undefined}
          mesgul={islem.mesgul} ac={ac} onayIslemi={(k, i, n) => void islem.onayIslemi(k, i, n)} talepIslemi={(k, i, n) => { void islem.talepIslemi(k, i, n).then((kilit) => { if (kilit) pencereYaz({ tur: 'birim', kilit }); }); }}
          birlestir={(l) => pencereYaz({ tur: 'birlestir', kimlikler: l })} logoStokuBurada={!stokGorur}
        />
      ),
    },
    { anahtar: 'teknik', baslik: 'Teknik', simge: 'gauge', gorur: teknikBolumuVar(x, b), icerik: () => <KartTeknik kart={kart} b={b} yetki={yetki} git={git} /> },
    { anahtar: 'dosyalar', baslik: 'Dosyalar', simge: 'camera', gorur: resimliTur(x.tur), icerik: () => <KartDosyalari kart={kart} /> },
    {
      anahtar: 'alternatifler', baslik: 'Alternatifler', simge: 'layers', gorur: !hizmet,
      icerik: () => <KartAlternatifSekmesi kart={kart} kartlar={kartlar} yetki={yetki} b={b} git={git} ac={ac} />,
    },
    {
      anahtar: 'stok', baslik: 'Stok', simge: 'box', gorur: stokGorur,
      icerik: () => (
        <>
          <StokSekmesi malzemeId={kart.no} {...(x.com.kod ? { kod: x.com.kod } : {})} />
          {x.com.kod && <LogoBolumu kod={x.com.kod} birim={x.com.birim ?? ''} />}
        </>
      ),
    },
    { anahtar: 'satis', baslik: 'Satış', simge: 'cart', gorur: satisOkur, icerik: () => <SatisSekmesi malzemeNo={kart.no} /> },
    { anahtar: 'uretim', baslik: 'Üretim', simge: 'route', gorur: !hizmet && rotaOkur, icerik: () => <UretimSekmesi urunId={kart.no} /> },
    {
      anahtar: 'degisiklik', baslik: 'Değişiklikler', simge: 'clock', gorur: (!hizmet && dy) || !!x.rev?.length,
      icerik: () => <>{!hizmet && dy && <MalzemeDegisiklikleri malzemeId={kart.no} />}<Revizyonlar x={x} /></>,
    },
  ];
  const gorunen = sekmeler.filter((s) => s.gorur);
  const istenen = adres.get('sekme');
  const secili = gorunen.find((s) => s.anahtar === istenen) ?? gorunen[0]!;
  // Görmediği ya da olmayan sekmenin adresi Genel'e döner ve nedenini tek satırda söyler.
  const yonlenmeNedeni = istenen !== null && istenen !== secili.anahtar
    ? (sekmeler.some((s) => s.anahtar === istenen) ? 'Bu sekmeyi görme yetkin yok; Genel açıldı.' : 'Böyle bir sekme yok; Genel açıldı.')
    : null;
  const sekmeSec = (s: SayfaSekmesi) => adresYaz((a) => {
    const y = new URLSearchParams(a);
    if (s === 'kart') y.delete('sekme'); else y.set('sekme', s);
    return y;
  }, { replace: true });

  // E-postadaki Onayla / Reddet (3431 a): düğme görünür alana alınır; yalnız gerekçe penceresi açan Reddet odak alır (tek Enter onaylamasın).
  const eylem = adrestekiOnayEylemi(adres);
  useEffect(() => {
    if (eylem === null) return;
    const hedef = document.querySelector<HTMLElement>(`[data-onay-eylemi="${eylem}"]`);
    if (eylem === 'reddet') hedef?.focus();
    else if (hedef && typeof hedef.scrollIntoView === 'function') hedef.scrollIntoView({ block: 'center' });
    adresYaz((a) => { const y = new URLSearchParams(a); y.delete(ONAY_EYLEMI_PARAMETRESI); return y; }, { replace: true });
  }, [eylem, adresYaz]);

  const eylemler: MenuOgesi[] = [
    ...(!hizmet && yetki.etiketMerkezi ? [{ anahtar: 'etiket', baslik: "Etiket Merkezi'nde bas", simge: 'printer' as const, sec: () => { git.etiketMerkezi([kart.no]); } }] : []),
    { anahtar: 'saha', baslik: 'Saha görünümü', simge: 'scan', sec: () => pencereYaz({ tur: 'saha' }) },
    // Kartın kullanılıp kullanılmadığını ve kimin silebileceğini sunucu bilir (2114-1 a); ret iletisi bildirimde görünür.
    ...(yetki.yaz ? [{ anahtar: 'sil', baslik: 'Sil', simge: 'trash' as const, ton: 'tehlike' as const, sec: () => pencereYaz({ tur: 'sil' }) }] : []),
  ];
  const aile = kategoriAdi(x, b);
  const alt = [x.com.kod, turAdi(turOf(x), b), aile, ONAY[K.onayDurum(x, b)].ad].filter(Boolean).join(' · ');

  return (
    <section className="tc-ms" aria-label="Malzeme sayfası">
      <SayfaBasligi
        baslik={x.com.ad || x.com.kod || 'Malzeme'} simge="cube" geri={geri} alt={alt}
        {...(yetki.yaz && !kilitli ? { birincil: { etiket: 'Düzenle', simge: 'edit' as const, yap: () => git.yeniKart({ kart: kart.kimlik }) } } : {})}
        eylemler={eylemler}
        ek={(
          <>
          {!hizmet && oturum.var('sayfa.malzeme-izi') && (
            <Dugme simge="target" className="tc-ms-kopyala" aria-label="Malzeme 360" title="Malzeme 360" onClick={() => { void yonlendir(`/malzeme-izi/${String(kart.no)}`); }}>
              <span className="tc-ms-kopyala-metin">Malzeme 360</span>
            </Dugme>
          )}
          {yetki.yaz && (
            <Dugme simge="kopya" className="tc-ms-kopyala" aria-label="Kopyala" title="Kopyala" onClick={() => git.yeniKart({ kopya: kart.kimlik })}>
              <span className="tc-ms-kopyala-metin">Kopyala</span>
            </Dugme>
          )}
          <GecmisDugmesi kayitlar={[
            { tablo: 'malzeme_katalog_karti', anahtar: { kimlik: kart.kimlik } },
            // 3572 a: kartın alternatif setleri, set alanları ve elle seçilen kartlar.
            { tablo: 'malzeme_alternatif_seti', anahtar: { ana_no: kart.no } },
            { tablo: 'malzeme_alternatif_seti_niteligi', anahtar: { ana_no: kart.no } },
            { tablo: 'malzeme_secili_alternatif', anahtar: { ana_no: kart.no } },
          ]} />
          </>
        )}
      />
      <BilgiSeridi kart={kart} b={b} stokGorur={stokGorur} />
      {gorunen.length > 1 && <Sekmeler etiket="Malzeme sayfası" sekmeler={gorunen} secili={secili.anahtar} sec={sekmeSec} />}
      {yonlenmeNedeni && <p className="tc-ms-not" role="status">{yonlenmeNedeni}</p>}
      <div className="tc-ms-govde" role="tabpanel" aria-label={secili.baslik}>{secili.icerik()}</div>
      {pencere?.tur === 'saha' && (
        <SahaGorunumu
          kart={kart} b={b} yetki={yetki} kapat={() => pencereYaz(null)} ac={ac} tamFoy={() => { pencereYaz(null); sekmeSec('kart'); }}
          qr={() => { void yonlendir(`${YENI_KOK}?qr=1`); }} etiketMerkezi={() => { git.etiketMerkezi([kart.no]); }}
        />
      )}
      {pencere?.tur === 'birlestir' && (
        <Birlestir
          kartlar={pencere.kimlikler.map((k) => kartlar.find((c) => c.kimlik === k)).filter((k): k is KatalogKarti => !!k).map((k) => k.kayit)}
          b={b} mesgul={islem.kaydet.isPending} kapat={() => pencereYaz(null)}
          birlestir={(a, d, n) => { void islem.birlestir(a, d, n).then((ok) => { if (ok) { pencereYaz(null); ac(kimlikOf(a)); } }); }}
        />
      )}
      <OnayPenceresi
        acik={pencere?.tur === 'sil'}
        baslik={`${x.com.kod} silinsin mi?`}
        onayMetni="Sil"
        tehlikeli
        yukleniyor={islem.mesgul}
        vazgec={() => pencereYaz(null)}
        onayla={() => {
          void islem.sil(kart).then((r) => {
            pencereYaz(!r.tamam && r.kullanim !== null ? { tur: 'kullanim', kullanim: r.kullanim } : null);
            if (r.tamam) void yonlendir(YENI_KOK);
          });
        }}
      >
        <p>Kart katalogdan ve seçimlerden kalkar. Başka kayıtlarda kullanılan kart silinmez; onu pasife alın.</p>
        <p>Logo'ya gönderilmiş kart Logo'dan silinmez, Logo'da kullanım dışı bırakılır; o sürede TMI'de pasif bekler. Logo reddederse pasif kalır, nedeni Logo gönderimi sayfasında görünür. Logo bağlantısı ya da "Logo: silinen kartı Logo'da kullanım dışı bırakma" ayarı kapalıyken silinmez.</p>
      </OnayPenceresi>
      <KullanimPenceresi kod={x.com.kod} kullanim={pencere?.tur === 'kullanim' ? pencere.kullanim : null} kapat={() => pencereYaz(null)} />
      <BirimKilidiPenceresi kilit={pencere?.tur === 'birim' ? pencere.kilit : null} kapat={() => pencereYaz(null)} />
    </section>
  );
}
