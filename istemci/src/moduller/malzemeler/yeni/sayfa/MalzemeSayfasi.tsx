import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { adrestekiOnayEylemi, ONAY_EYLEMI_PARAMETRESI } from '#paylasilan/sozlesme/eposta-sabitleri.ts';
import { DurumKutusu, Dugme, Kopyala, LogoRozeti, OnayPenceresi, Pencere, SayfaBasligi, Sekmeler, useLogoRozetleri, type MenuOgesi, type Sekme } from '../../../../ortak/arayuz/index.ts';
import { icerikBasinaKaydir } from '../../../../ortak/arayuz/icerik-basi.ts';
import { useTelefon } from '../../../../ortak/arayuz/telefon.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { gecmisAdresi, GecmisDugmesi } from '../../../denetim/disari.ts';
import { MalzemeDegisiklikleri } from '../../../degisiklik-yonetimi/disari.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { Birlestir } from '../katalog/Birlestir.tsx';
import { basilanOkuAl, kartKomsulari, katalogaDonuluyor, okaBasildi, type KartKomsulari, type OkYonu } from '../katalog/donus.ts';
import { useKartIslemleri } from '../katalog/kart-islemleri.ts';
import { KartAlternatifSekmesi, KartBilgisi, KartDosyalari, KartTeknik, teknikBolumuVar } from '../katalog/KartBilgisi.tsx';
import { LogoBolumu } from '../katalog/LogoBolumu.tsx';
import { resimliTur } from '../ortak/ResimAlani.tsx';
import { NedenKutusu, OnayPaneli, OnayRozeti, Revizyonlar } from '../katalog/paneller.tsx';
import { kategoriAdi, turAdi, turOf } from '../katalog/kategori.ts';
import { kimlikOf, yerineOf } from '../katalog/liste.ts';
import { SahaGorunumu } from '../katalog/Saha.tsx';
import * as K from '../kurallar/index.ts';
import { useKuralBaglami } from '../kurallar/index.ts';
import { YENI_KOK, type EkranOzellikleri } from '../sekmeler.ts';
import { useStokOkur } from '../stok-miktari.tsx';
import { bolumAdimi } from '../sihirbaz/acilis.ts';
import { AlisBolumu, EksikBilgi, GenelBolumleri, UrunKimligi, type KartGorunumu } from './GenelBolumleri.tsx';
import { eksikAlanlar, eksikOzeti } from './sayilar.ts';
import { SayiSeridi } from './SayiSeridi.tsx';
import { useBirimSistemi } from '../tercihler.ts';
import type { KatalogKarti } from '../tipler.ts';
import { useKartlar, useKgFiyatlari } from '../veri.ts';
import type { KayitSecimi } from '#paylasilan/sozlesme/denetim.ts';
import type { KartKullanimAyrintisi } from '#paylasilan/sozlesme/malzemeler.ts';
import { BirimKilidiPenceresi, type BirimKilidi } from './BirimKilidi.tsx';
import { KullanimPenceresi } from './KullanimListesi.tsx';
import { SatisSekmesi, useSatisOkur } from './SatisSekmesi.tsx';
import { StokSekmesi } from './StokSekmesi.tsx';
import { UretimSekmesi, useUretimOkuma } from './UretimSekmesi.tsx';
import './malzeme-sayfasi.css';

// Malzeme sayfası (3839 a, sekmeli tam sayfa): künye, eylemler ve her biri kendi modülünün ucundan, seçilince okunan sekmeler.
// 4520 a: eski tek uzun Kart sekmesi Genel, Teknik, Dosyalar ve Alternatifler'e bölündü; Genel'in adres anahtarı eski bağlantılar
// bozulmasın diye 'kart' kalır. Sıra en çok bakılandan aza: Genel, Stok ve ihtiyaç, Üretim, Satış (3854), sonra künye sekmeleri.
export type SayfaSekmesi = 'kart' | 'teknik' | 'dosyalar' | 'alternatifler' | 'stok' | 'satis' | 'uretim' | 'degisiklik';

export const malzemeSayfasiYolu = (kimlik: string, sekme?: SayfaSekmesi): string =>
  `${YENI_KOK}/kart/${encodeURIComponent(kimlik)}${sekme && sekme !== 'kart' ? `?sekme=${sekme}` : ''}`;

type Pencere = { tur: 'saha' } | { tur: 'pasif' } | { tur: 'birlestir'; kimlikler: string[] } | { tur: 'sil' } | { tur: 'kullanim'; kullanim: KartKullanimAyrintisi }
  | { tur: 'birim'; kilit: BirimKilidi };

const metin = (d: unknown): string => (typeof d === 'string' || typeof d === 'number' ? String(d) : '');

interface SekmeTanimi extends Sekme<SayfaSekmesi> {
  gorur: boolean;
  // Kartın türünde olmayan sekme; yetkisizlikten ayrı söylenir. Verilmezse her kartta vardır.
  kartta?: boolean;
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

function Oklar({ komsu, git }: { komsu: KartKomsulari; git: (kimlik: string) => void }) {
  const kutu = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const yon = basilanOkuAl();
    if (yon === null) return;
    // Uçtaki kartta basılan ok kapalıdır; odak öteki okta kalır.
    const bul = (y: OkYonu) => kutu.current?.querySelector<HTMLButtonElement>(`[data-yon="${y}"]:not(:disabled)`);
    (bul(yon) ?? bul(yon === 'onceki' ? 'sonraki' : 'onceki'))?.focus({ preventScroll: true });
  }, []);
  const ok = (yon: OkYonu, hedef: string | null, ad: string) => (
    <Dugme
      simge={yon === 'onceki' ? 'chev-left' : 'chev-right'} aria-label={ad} title={ad} data-yon={yon} disabled={hedef === null}
      onClick={() => { if (hedef !== null) { okaBasildi(yon); git(hedef); } }}
    />
  );
  return (
    <span className="tc-ms-oklar" ref={kutu}>
      {ok('onceki', komsu.onceki, 'Önceki kart')}
      <span>{`${komsu.sira.toLocaleString('tr-TR')} / ${komsu.toplam.toLocaleString('tr-TR')}`}</span>
      {ok('sonraki', komsu.sonraki, 'Sonraki kart')}
    </span>
  );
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
  const uretimOkur = useUretimOkuma();
  const satisOkur = useSatisOkur();
  const oturum = useYetki();
  const dy = oturum.var('sayfa.degisiklik-yonetimi');
  const izOkur = oturum.var('sayfa.malzeme-izi');
  const telefon = useTelefon();
  const logo = useLogoRozetleri('malzeme', [kart.no]);
  const x = kart.kayit;
  const hizmet = x.tur === 'hizmet';
  const kilitli = K.pasifKilitli(x, b);
  const ac = (k: string) => { void yonlendir(malzemeSayfasiYolu(k)); };

  const stokGorur = !hizmet && stokOkur;
  const izGorur = !hizmet && izOkur;
  const uretilen = x.tur === 'mamul' || x.tur === 'yarimamul';
  const durum = K.onayDurum(x, b);
  const g: KartGorunumu = {
    no: kart.no, kod: x.com.kod ?? '', birim: x.com.birim ?? '', uretilen, stokGorur, izGorur, stokAcar: oturum.var('sayfa.stok'),
    rotaGorur: uretilen && uretimOkur.rota, emirGorur: uretilen && uretimOkur.emir, siparisGorur: !hizmet && satisOkur,
    yerYazar: oturum.var('stok.malzeme-ayari'), bugun: tesisSaati(Date.now()).slice(0, 10), yol: (s) => malzemeSayfasiYolu(kart.kimlik, s),
  };
  const yazar = yetki.yaz && !kilitli;
  const eksik = durum === 'pasif' || yerineOf(x) ? eksikOzeti([], []) : eksikOzeti(eksikAlanlar(x), K.onayEksikleri(x, b));
  const tamamla = () => {
    const adim = eksik.ilk === null ? null : 'adim' in eksik.ilk ? eksik.ilk.adim : bolumAdimi(x, eksik.ilk.bolum, b);
    git.yeniKart({ kart: kart.kimlik, ...(adim === null ? {} : { bolum: String(adim) }) });
  };
  const komsu = kartKomsulari(kart.kimlik, (k) => kartlar.some((c) => c.kimlik === k));
  const sekmeler: SekmeTanimi[] = [
    {
      anahtar: 'kart', baslik: 'Genel', simge: 'file', gorur: true,
      icerik: () => (
        <KartBilgisi
          kart={kart} kartlar={kartlar} yetki={yetki} b={b} git={git} kgFiyati={kgFiyatlari ? kgFiyatlari.get(kart.kimlik) ?? null : undefined}
          mesgul={islem.mesgul} ac={ac} talepIslemi={(k, i, n) => { void islem.talepIslemi(k, i, n).then((kilit) => { if (kilit) pencereYaz({ tur: 'birim', kilit }); }); }}
          birlestir={(l) => pencereYaz({ tur: 'birlestir', kimlikler: l })} logoStokuBurada={!stokGorur}
          alis={izGorur && oturum.var('finans.oku') ? <AlisBolumu g={g} kgSatiri={!(yetki.kgFiyatiOkur && x.tur === 'hammadde')} /> : null}
          canli={(
            <>
              {uretilen && <UrunKimligi x={x} />}
              <EksikBilgi eksik={eksik} taslak={durum === 'taslak'} onayAkisi={b.genel.onayAkisi} tamamla={yazar ? tamamla : null} />
              {!hizmet && <GenelBolumleri g={g} satilan={uretilen || x.tur === 'ticari_mal'} resimNo={metin(x.g['resim'])} revizyon={metin(x.g['rev'])} />}
            </>
          )}
        />
      ),
    },
    {
      anahtar: 'stok', baslik: 'Stok ve ihtiyaç', simge: 'box', kartta: !hizmet, gorur: stokGorur || izGorur,
      icerik: () => (
        <>
          <StokSekmesi g={g} />
          {stokGorur && x.com.kod && <LogoBolumu kod={x.com.kod} birim={x.com.birim ?? ''} />}
        </>
      ),
    },
    { anahtar: 'uretim', baslik: 'Üretim', simge: 'route', kartta: !hizmet, gorur: uretimOkur.rota || uretimOkur.emir || uretimOkur.sop, icerik: () => <UretimSekmesi urunId={kart.no} /> },
    { anahtar: 'satis', baslik: 'Satış', simge: 'cart', gorur: satisOkur, icerik: () => <SatisSekmesi malzemeNo={kart.no} /> },
    { anahtar: 'teknik', baslik: 'Teknik', simge: 'gauge', kartta: teknikBolumuVar(x, b), gorur: true, icerik: () => <KartTeknik kart={kart} b={b} yetki={yetki} git={git} /> },
    { anahtar: 'dosyalar', baslik: 'Dosyalar', simge: 'camera', kartta: resimliTur(x.tur), gorur: true, icerik: () => <KartDosyalari kart={kart} /> },
    {
      anahtar: 'alternatifler', baslik: 'Alternatifler', simge: 'layers', kartta: !hizmet, gorur: true,
      icerik: () => <KartAlternatifSekmesi kart={kart} kartlar={kartlar} yetki={yetki} b={b} git={git} ac={ac} />,
    },
    {
      anahtar: 'degisiklik', baslik: 'Değişiklikler', simge: 'clock', gorur: (!hizmet && dy) || !!x.rev?.length,
      icerik: () => <>{!hizmet && dy && <MalzemeDegisiklikleri malzemeId={kart.no} />}<Revizyonlar x={x} /></>,
    },
  ];
  const gorunen = sekmeler.filter((s) => s.gorur && s.kartta !== false);
  const istenen = adres.get('sekme');
  const secili = gorunen.find((s) => s.anahtar === istenen) ?? gorunen[0]!;
  // Görmediği ya da olmayan sekmenin adresi Genel'e döner ve nedenini tek satırda söyler.
  const istenenSekme = sekmeler.find((s) => s.anahtar === istenen);
  const yonlenmeNedeni = istenen === null || istenen === secili.anahtar ? null
    : istenenSekme === undefined ? 'Böyle bir sekme yok; Genel açıldı.'
    : istenenSekme.kartta === false ? `Bu kartta ${istenenSekme.baslik} sekmesi yok; Genel açıldı.` : 'Bu sekmeyi görme yetkin yok; Genel açıldı.';
  const sekmeSec = (s: SayfaSekmesi) => adresYaz((a) => {
    const y = new URLSearchParams(a);
    if (s === 'kart') y.delete('sekme'); else y.set('sekme', s);
    return y;
  }, { replace: true });

  // Kaydırılmış listeden ya da önceki karttan gelince kart başından açılır; adresteki bölüme inişi o bölüm kendisi yapar.
  const ilkBolum = useRef(useLocation().hash);
  useEffect(() => { if (ilkBolum.current === '') icerikBasinaKaydir(); }, []);

  // E-postadaki Onayla / Reddet (3431 a): düğme görünür alana alınır; yalnız gerekçe penceresi açan Reddet odak alır (tek Enter onaylamasın).
  const eylem = adrestekiOnayEylemi(adres);
  useEffect(() => {
    if (eylem === null) return;
    const hedef = document.querySelector<HTMLElement>(`[data-onay-eylemi="${eylem}"]`);
    if (eylem === 'reddet') hedef?.focus();
    else if (hedef && typeof hedef.scrollIntoView === 'function') hedef.scrollIntoView({ block: 'center' });
    adresYaz((a) => { const y = new URLSearchParams(a); y.delete(ONAY_EYLEMI_PARAMETRESI); return y; }, { replace: true });
  }, [eylem, adresYaz]);

  // 3572 a: kartın alternatif setleri, set alanları ve elle seçilen kartlar da geçmişindedir.
  const gecmisKayitlari: KayitSecimi[] = [
    { tablo: 'malzeme_katalog_karti', anahtar: { kimlik: kart.kimlik } },
    { tablo: 'malzeme_alternatif_seti', anahtar: { ana_no: kart.no } },
    { tablo: 'malzeme_alternatif_seti_niteligi', anahtar: { ana_no: kart.no } },
    { tablo: 'malzeme_secili_alternatif', anahtar: { ana_no: kart.no } },
  ];
  const eylemler: MenuOgesi[] = [
    // Telefonda başlık satırına oklar, menü ve Düzenle sığar; Geçmiş menüye iner.
    ...(telefon && oturum.var('denetim.oku') ? [{ anahtar: 'gecmis', baslik: 'Geçmiş', simge: 'clock' as const, sec: () => { void yonlendir(gecmisAdresi(gecmisKayitlari)); } }] : []),
    ...(yetki.yaz ? [{ anahtar: 'kopyala', baslik: 'Kopyala', simge: 'kopya' as const, sec: () => { git.yeniKart({ kopya: kart.kimlik }); } }] : []),
    ...(!hizmet && yetki.etiketMerkezi ? [{ anahtar: 'etiket', baslik: "Etiket Merkezi'nde bas", simge: 'printer' as const, sec: () => { git.etiketMerkezi([kart.no]); } }] : []),
    { anahtar: 'saha', baslik: 'Saha görünümü', simge: 'scan', sec: () => pencereYaz({ tur: 'saha' }) },
    ...(durum === 'aktif' && yetki.yaz && yetki.onayla ? [{ anahtar: 'pasif', baslik: 'Pasife al', simge: 'stop' as const, sec: () => pencereYaz({ tur: 'pasif' }) }] : []),
    // Kartın kullanılıp kullanılmadığını ve kimin silebileceğini sunucu bilir (2114-1 a); ret iletisi bildirimde görünür.
    ...(yetki.yaz ? [{ anahtar: 'sil', baslik: 'Sil', simge: 'trash' as const, ton: 'tehlike' as const, sec: () => pencereYaz({ tur: 'sil' }) }] : []),
  ];
  const aile = kategoriAdi(x, b);
  const alt = (
    <span className="tc-ms-kimlik">
      <span className="tc-ms-kod"><span className="tc-ms-mono">{x.com.kod}</span>{x.com.kod && <Kopyala metin={x.com.kod} etiket="Stok kodunu kopyala" />}</span>
      {durum === 'aktif' && <OnayRozeti x={x} b={b} />}
      <LogoRozeti bilgi={logo.durum(kart.no)} hata={logo.hata} baslik />
      <span className="tc-ms-tur">{[turAdi(turOf(x), b), aile].filter(Boolean).join(', ')}</span>
    </span>
  );

  return (
    <section className="tc-ms" aria-label="Malzeme sayfası">
      <SayfaBasligi
        baslik={x.com.ad || x.com.kod || 'Malzeme'} simge="cube" geri={geri} alt={alt}
        {...(yazar ? { birincil: { etiket: 'Düzenle', simge: 'edit' as const, yap: () => git.yeniKart({ kart: kart.kimlik }) } } : {})}
        eylemler={eylemler}
        ek={(
          <>
            {komsu && <Oklar komsu={komsu} git={(k) => { void yonlendir(malzemeSayfasiYolu(k, secili.anahtar), { replace: true }); }} />}
            {!telefon && <GecmisDugmesi kayitlar={gecmisKayitlari} />}
          </>
        )}
      />
      {durum !== 'aktif' && <OnayPaneli x={x} yetki={yetki} b={b} mesgul={islem.mesgul} islem={(i, n) => void islem.onayIslemi(x, i, n)} />}
      <SayiSeridi g={g} />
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
      <Pencere acik={pencere?.tur === 'pasif'} baslik={`${x.com.kod} pasife alınsın mı?`} kapat={() => pencereYaz(null)}>
        <p>Pasif kart yeni kayıtlarda seçilmez; geçmiş belgeler ve hareketler değişmez.</p>
        <NedenKutusu red={false} mesgul={islem.mesgul} gonder={(n) => { void islem.onayIslemi(x, 'pasif', n).then(() => pencereYaz(null)); }} />
      </Pencere>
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
