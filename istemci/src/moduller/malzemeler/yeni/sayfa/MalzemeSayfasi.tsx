import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { adrestekiOnayEylemi, ONAY_EYLEMI_PARAMETRESI } from '#paylasilan/sozlesme/eposta-sabitleri.ts';
import type { KartKullanimAyrintisi } from '#paylasilan/sozlesme/malzemeler.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { DurumKutusu, Kart, OnayPenceresi, Pencere, SayfaBasligi, Sekmeler, type MenuOgesi, type Sekme } from '../../../../ortak/arayuz/index.ts';
import { icerikBasinaKaydir } from '../../../../ortak/arayuz/icerik-basi.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { Birlestir } from '../katalog/Birlestir.tsx';
import { kartKomsulari, kartSayfasiAcik } from '../katalog/donus.ts';
import { useKartIslemleri } from '../katalog/kart-islemleri.ts';
import { KartAlternatifSekmesi, KartBilgisi, KartDosyalari, KartTeknik, teknikBolumuVar } from '../katalog/KartBilgisi.tsx';
import { LogoBolumu } from '../katalog/LogoBolumu.tsx';
import { kimlikOf, yerineOf } from '../katalog/liste.ts';
import { NedenKutusu, OnayPaneli } from '../katalog/paneller.tsx';
import { SahaGorunumu } from '../katalog/Saha.tsx';
import * as K from '../kurallar/index.ts';
import { useKuralBaglami } from '../kurallar/index.ts';
import { resimliTur } from '../ortak/ResimAlani.tsx';
import { YENI_KOK, type EkranOzellikleri } from '../sekmeler.ts';
import { bolumAdimi } from '../sihirbaz/acilis.ts';
import { useStokOkur } from '../stok-miktari.tsx';
import { useBirimSistemi } from '../tercihler.ts';
import type { KatalogKarti } from '../tipler.ts';
import { useKartlar, useKgFiyatlari } from '../veri.ts';
import { BirimKilidiPenceresi, type BirimKilidi } from './BirimKilidi.tsx';
import { DurumListeleri, DurumSayilari } from './DurumSayilari.tsx';
import { GecmisSekmesi } from './GecmisSekmesi.tsx';
import { useKartDurumu } from './kart-durumu.tsx';
import { ESKI_SEKMELER, malzemeSayfasiYolu, type KartGorunumu, type SayfaSekmesi } from './kart-gorunumu.ts';
import { KartBasligi } from './KartBasligi.tsx';
import { KullanimPenceresi } from './KullanimListesi.tsx';
import { EksikBilgi, Kunye, useSonAlis } from './Kunye.tsx';
import { useSatisVar } from './okumalar.ts';
import { SatisSekmesi, useSatisOkur } from './SatisSekmesi.tsx';
import { eksikAlanlar, eksikOzeti } from './sayilar.ts';
import { StokSekmesi } from './StokSekmesi.tsx';
import { UretimSekmesi, useUretimOkuma } from './UretimSekmesi.tsx';
import './malzeme-sayfasi.css';

type Pencere = { tur: 'saha' } | { tur: 'pasif' } | { tur: 'birlestir'; kimlikler: string[] } | { tur: 'sil' } | { tur: 'kullanim'; kullanim: KartKullanimAyrintisi }
  | { tur: 'birim'; kilit: BirimKilidi };

interface SekmeTanimi extends Sekme<SayfaSekmesi> {
  gorur: boolean;
  // false: kartın türünde ya da kaydında olmayan sekme, yetkisizlikten ayrı söylenir. undefined: henüz bilinmiyor. Verilmezse her kartta vardır.
  kartta?: boolean | undefined;
  icerik: () => ReactNode;
}

// Malzeme sayfası (3839 a): tek başlıkta çizim, ad, kimlik, sayılar ve sekmeler; her bilgi kendi modülünün ucundan okunur.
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
  useEffect(() => {
    kartSayfasiAcik(true);
    return () => { kartSayfasiAcik(false); };
  }, []);

  if (kartlarSorgusu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (kartlarSorgusu.isError) return <DurumKutusu durum="hata" yenile={() => void kartlarSorgusu.refetch()} />;
  if (!kart) {
    return (
      <section className="tc-ms" aria-label="Malzeme sayfası">
        <SayfaBasligi baslik="Malzeme bulunamadı" geri={{ etiket: 'Malzeme Kataloğu', yap: () => { void yonlendir(YENI_KOK); } }} />
        <DurumKutusu durum="bos" mesaj="Bu malzeme katalogda yok. Silinmiş olabilir; silinen kartlar Arşiv'dedir." />
      </section>
    );
  }
  return <Sayfa key={kart.kimlik} kart={kart} kartlar={kartlar} b={b} yetki={yetki} git={git} />;
}

function Sayfa({ kart, kartlar, b, yetki, git }: Pick<EkranOzellikleri, 'yetki' | 'git'> & {
  kart: KatalogKarti; kartlar: readonly KatalogKarti[]; b: ReturnType<typeof useKuralBaglami>;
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
  const x = kart.kayit;
  const hizmet = x.tur === 'hizmet';
  const kilitli = K.pasifKilitli(x, b);
  const ac = (k: string) => { void yonlendir(malzemeSayfasiYolu(k)); };

  const stokGorur = !hizmet && stokOkur;
  const izGorur = !hizmet && izOkur;
  const uretilen = x.tur === 'mamul' || x.tur === 'yarimamul';
  const durum = K.onayDurum(x, b);
  const g: KartGorunumu = {
    no: kart.no, kod: x.com.kod ?? '', birim: x.com.birim ?? '', tur: x.tur, uretilen, stokGorur, izGorur, stokAcar: oturum.var('sayfa.stok'),
    rotaGorur: uretilen && uretimOkur.rota, emirGorur: uretilen && uretimOkur.emir, siparisGorur: !hizmet && satisOkur, alisGorur: izGorur && oturum.var('finans.oku'),
    yerYazar: oturum.var('stok.malzeme-ayari'), bugun: tesisSaati(Date.now()).slice(0, 10), yol: (s) => malzemeSayfasiYolu(kart.kimlik, s),
  };
  const durumu = useKartDurumu(g);
  const sonAlis = useSonAlis(g);
  const yazar = yetki.yaz && !kilitli;
  const eksikYaz = durum !== 'pasif' && !yerineOf(x);
  const eksik = eksikYaz ? eksikOzeti(eksikAlanlar(x), K.onayEksikleri(x, b)) : eksikOzeti([], []);
  const kartiAc = (adim: number | null) => { git.yeniKart({ kart: kart.kimlik, ...(adim === null ? {} : { bolum: String(adim) }) }); };
  const tamamla = () => { kartiAc(eksik.ilk === null ? null : 'adim' in eksik.ilk ? eksik.ilk.adim : bolumAdimi(x, eksik.ilk.bolum, b)); };
  const komsu = kartKomsulari(kart.kimlik, (k) => kartlar.some((c) => c.kimlik === k));
  const uretimGorur = uretilen && (uretimOkur.rota || uretimOkur.emir || uretimOkur.sop);
  // Hammadde, sarf, demirbaş ve hizmet satılmaz; yine de siparişi ya da teklifi varsa sekme kaybolmaz.
  const satilan = uretilen || x.tur === 'ticari_mal';
  const satisVar = useSatisVar(kart.no, satisOkur && !satilan);
  const sekmeler: SekmeTanimi[] = [
    {
      anahtar: 'ozet', baslik: 'Özet', simge: 'file', gorur: true,
      icerik: () => (
        <KartBilgisi
          kart={kart} kartlar={kartlar} yetki={yetki} b={b} mesgul={islem.mesgul} ac={ac}
          talepIslemi={(k, i, n) => { void islem.talepIslemi(k, i, n).then((kilit) => { if (kilit) pencereYaz({ tur: 'birim', kilit }); }); }}
          birlestir={(l) => pencereYaz({ tur: 'birlestir', kimlikler: l })} logoStokuBurada={!stokGorur}
        >
          <EksikBilgi eksik={eksik} kunyede={eksikAlanlar(x).map((e) => e.ad)} taslak={durum === 'taslak'} onayAkisi={b.genel.onayAkisi} tamamla={yazar ? tamamla : null} />
          <DurumListeleri d={durumu} />
          <Kart>
            <Kunye
              x={x} b={b} g={g} kgFiyati={kgFiyatlari ? kgFiyatlari.get(kart.kimlik) ?? null : undefined} fiyatKilitli={!yetki.kgFiyatiOkur} eksikYaz={eksikYaz && durum !== 'taslak'}
              sonAlisUstte={sonAlis !== null && durumu.hal !== 'gizli'} duzenle={yazar ? kartiAc : null}
            />
          </Kart>
        </KartBilgisi>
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
    {
      anahtar: 'islem', baslik: uretimGorur && satisOkur ? 'Üretim ve satış' : uretilen && !satisOkur ? 'Üretim' : 'Satış', simge: uretilen ? 'route' : 'cart',
      kartta: satilan || !satisOkur ? satilan : satisVar, gorur: uretimGorur || satisOkur,
      icerik: () => <>{uretimGorur && <UretimSekmesi urunId={kart.no} />}{satisOkur && <SatisSekmesi malzemeNo={kart.no} />}</>,
    },
    {
      anahtar: 'teknik', baslik: hizmet ? 'Teknik' : 'Teknik ve alternatifler', simge: 'gauge', kartta: !hizmet || teknikBolumuVar(x, b), gorur: true,
      icerik: () => <><KartTeknik kart={kart} b={b} yetki={yetki} git={git} /><KartAlternatifSekmesi kart={kart} kartlar={kartlar} yetki={yetki} b={b} git={git} ac={ac} /></>,
    },
    { anahtar: 'dosyalar', baslik: 'Dosyalar', simge: 'camera', kartta: resimliTur(x.tur), gorur: true, icerik: () => <KartDosyalari kart={kart} /> },
    {
      anahtar: 'gecmis', baslik: 'Geçmiş', simge: 'clock', gorur: true,
      icerik: () => <GecmisSekmesi kart={kart} g={g} degisiklikGorur={!hizmet && dy} denetimOkur={oturum.var('denetim.oku')} />,
    },
  ];
  const gorunen = sekmeler.filter((s) => s.gorur && !('kartta' in s && !s.kartta));
  const istenen = adres.get('sekme');
  const eski = istenen === null ? undefined : ESKI_SEKMELER[istenen];
  const istenenSekme = sekmeler.find((s) => s.anahtar === (eski?.sekme ?? istenen));
  const istenenAdi = eski?.ad ?? istenenSekme?.baslik ?? '';
  // Üretilmeyen kartta eski Üretim adresi Satış'a düşmez.
  const kartta = istenen === 'uretim' && !uretilen ? false : istenenSekme && 'kartta' in istenenSekme ? istenenSekme.kartta : true;
  // Birleşen sekmenin görülmeyen yarısı istenirse öteki yarı nedensiz açılmaz.
  const yarisiKapali = (istenen === 'uretim' && !uretimGorur) || (istenen === 'satis' && !satisOkur);
  const secili = (kartta && !yarisiKapali && gorunen.find((s) => s === istenenSekme)) || gorunen[0]!;
  // Görmediği ya da olmayan sekmenin adresi Özet'e döner ve nedenini tek satırda söyler; kaydı henüz okunan sekme için söylemez.
  const yonlenmeNedeni = istenen === null || secili === istenenSekme || kartta === undefined ? null
    : istenenSekme === undefined ? 'Böyle bir sekme yok; Özet açıldı.'
    : !kartta ? `Bu kartta ${istenenAdi} sekmesi yok; Özet açıldı.` : 'Bu sekmeyi görme yetkin yok; Özet açıldı.';
  const sekmeSec = (s: SayfaSekmesi) => adresYaz((a) => {
    const y = new URLSearchParams(a);
    if (s === 'ozet') y.delete('sekme'); else y.set('sekme', s);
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

  const eylemler: MenuOgesi[] = [
    ...(yetki.yaz ? [{ anahtar: 'kopyala', baslik: 'Kopyala', simge: 'kopya' as const, sec: () => { git.yeniKart({ kopya: kart.kimlik }); } }] : []),
    ...(!hizmet && yetki.etiketMerkezi ? [{ anahtar: 'etiket', baslik: "Etiket Merkezi'nde bas", simge: 'printer' as const, sec: () => { git.etiketMerkezi([kart.no]); } }] : []),
    { anahtar: 'saha', baslik: 'Saha görünümü', simge: 'scan', sec: () => pencereYaz({ tur: 'saha' }) },
    ...(durum === 'aktif' && yetki.yaz && yetki.onayla ? [{ anahtar: 'pasif', baslik: 'Pasife al', simge: 'stop' as const, sec: () => pencereYaz({ tur: 'pasif' }) }] : []),
    // Kartın kullanılıp kullanılmadığını ve kimin silebileceğini sunucu bilir (2114-1 a); ret iletisi bildirimde görünür.
    ...(yetki.yaz ? [{ anahtar: 'sil', baslik: 'Sil', simge: 'trash' as const, ton: 'tehlike' as const, sec: () => pencereYaz({ tur: 'sil' }) }] : []),
  ];
  return (
    <section className="tc-ms" aria-label="Malzeme sayfası">
      <KartBasligi
        x={x} b={b} g={g} komsu={komsu} kartaGit={(k) => { void yonlendir(malzemeSayfasiYolu(k, secili.anahtar), { replace: true }); }}
        duzenle={yazar ? () => { kartiAc(null); } : null} eylemler={eylemler} sayilar={<DurumSayilari d={durumu} sonAlis={sonAlis} birim={g.birim} />}
        sekmeler={<Sekmeler etiket="Malzeme sayfası" sekmeler={gorunen} secili={secili.anahtar} sec={sekmeSec} />}
      />
      {durum !== 'aktif' && <OnayPaneli x={x} yetki={yetki} b={b} mesgul={islem.mesgul} islem={(i, n) => void islem.onayIslemi(x, i, n)} />}
      {yonlenmeNedeni && <p className="tc-ms-not" role="status">{yonlenmeNedeni}</p>}
      <div className="tc-ms-govde" role="tabpanel" aria-label={secili.baslik}>{secili.icerik()}</div>
      {pencere?.tur === 'saha' && (
        <SahaGorunumu
          kart={kart} b={b} yetki={yetki} kapat={() => pencereYaz(null)} ac={ac} tamFoy={() => { pencereYaz(null); sekmeSec('ozet'); }}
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
