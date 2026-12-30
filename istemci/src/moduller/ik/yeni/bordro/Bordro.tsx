import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { Fragment, useMemo, useState } from 'react';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Bant, Dugme, DurumKutusu, OnayPenceresi, Rozet, SayfaBasligi, Simge, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { AyrilmaSorusu } from '../../../../ortak/rota/ayrilma-uyarisi.tsx';
import { useAyrilmaUyarisi } from '../../../../ortak/rota/kaydedilmemis-is.ts';
import { useSayfaKomutlari, type SayfaKomutu } from '../../../../ortak/rota/sayfa-komutlari.ts';
import { adSoyad, para, paraKisa, tarih, YOK } from '../bicim.ts';
import type { IkEkranOzellikleri } from '../gorunumler.ts';
import { MOTOR_HAZIRLANIYOR, motorKur, type IkMotoru } from '../motor.ts';
import { KisiHucresi } from '../ortak/KisiHucresi.tsx';
import type { Departman, Personel } from '../tipler.ts';
import { ikAnahtarlari, useIkKomutu } from '../veri.ts';
import { BordroAdimlari, type BordroAdimi } from './BordroAdimlari.tsx';
import { DisaAktar } from './DisaAktar.tsx';
import { KisiBordrosu } from './KisiBordrosu.tsx';
import { useOrtaEkran } from './orta-ekran.ts';
import {
  ayBitmedi, ayMetni, ayinBekleyenleri, bordroDurumu, bordroToplami, farkNotlari, kesinlestirGorunur, kesinlestirmeKayitlari, onayDurumu, saatFarki, saatiKayittanAl, sayi, taslagaYaz, taslakGirdisi,
  taslakSil, taslakVar,
  type BordroAlani, type SaatAlani, type Taslak,
} from './kurallar.ts';
import {
  ayar, ayarSayisi, bordroHesapla, bordroluPersonel, donemde, donemTarihte, girdiler, otoGun, type BordroSonucu,
} from './motor-yuzu.ts';
import { AyYilSecici, Not, sayiMetni, useYaz, yuzde } from './parcalar.tsx';
import { TopluZam } from './TopluZam.tsx';

const AY_DESENI = /^\d{4}-(0[1-9]|1[0-2])$/;

// Bordro: ayın çalışanları kişi başına tek satır, girişler satırın penceresinde (4879), motorun tahmini ve kesinleştirme. Taslak ve kilit açma ekranda kalır; kayıt
// yalnız "Dönemi kesinleştir" ile sunucuya gider ve tutarları sunucu yeniden hesaplar (205 a).
export function Bordro(o: IkEkranOzellikleri) {
  const bugun = tesisGunu(Date.now());
  const [ay, ayYaz] = useState(o.kimlik && AY_DESENI.test(o.kimlik) ? o.kimlik : bugun.slice(0, 7));
  const [taslak, taslakYaz] = useState<Taslak>({});
  const [acikAylar, acikAylarYaz] = useState<ReadonlySet<string>>(new Set());
  const kayitlar = useMemo(() => [...o.depo.kayitlar.values()], [o.depo.kayitlar]);
  // Kesinleşen bordro yokmuş gibi: saatler devam kayıtlarının güncel halinden gelir.
  const bordrosuz = useMemo(() => motorKur(kayitlar.filter((k) => k.kind !== 'pay'), o.depo.ayarlar), [kayitlar, o.depo.ayarlar]);
  // Ekranın motoru taslağı ve kilidi açılmış ayı bilir; sayfanın ortak motoru bilmez.
  const motor = useMemo(() => {
    const taslaksiz = o.motor;
    if (taslaksiz === null) return null;
    return motorKur(kayitlar, o.depo.ayarlar, {
      draft: (a, p) => taslakGirdisi(taslak, a, p, () => {
        const personel = o.depo.al(p) as Personel | null;
        return personel && girdiler(taslaksiz, personel, Number(a.slice(0, 4)), Number(a.slice(5, 7)));
      }, () => {
        const personel = o.depo.al(p) as Personel | null;
        return personel && bordrosuz && girdiler(bordrosuz, personel, Number(a.slice(0, 4)), Number(a.slice(5, 7)));
      }),
      unlocked: (a) => acikAylar.has(a),
    });
  }, [o.motor, o.depo, kayitlar, bordrosuz, taslak, acikAylar]);
  if (motor === null) {
    return (
      <section className="tc-ikb">
        <SayfaBasligi baslik="Bordro" simge="lira" />
        <DurumKutusu durum="yukleniyor" mesaj={MOTOR_HAZIRLANIYOR} />
      </section>
    );
  }
  return <BordroTablosu o={o} m={motor} bordrosuz={bordrosuz} ay={ay} ayYaz={ayYaz} bugun={bugun} taslak={taslak} taslakYaz={taslakYaz} acikAylar={acikAylar} acikAylarYaz={acikAylarYaz} />;
}

interface TabloOzellikleri {
  o: IkEkranOzellikleri; m: IkMotoru; bordrosuz: IkMotoru | null; ay: string; ayYaz: (a: string) => void; bugun: string;
  taslak: Taslak; taslakYaz: (t: Taslak) => void; acikAylar: ReadonlySet<string>; acikAylarYaz: (s: ReadonlySet<string>) => void;
}

interface Satir { p: Personel; s: BordroSonucu; notlar: string[] }

function BordroTablosu({ o, m, bordrosuz, ay, ayYaz, bugun, taslak, taslakYaz, acikAylar, acikAylarYaz }: TabloOzellikleri) {
  const komut = useIkKomutu();
  const sorgu = useQueryClient();
  const okunuyor = useIsFetching({ queryKey: ikAnahtarlari.veri }) > 0;
  const yaz = useYaz();
  const ortaEkran = useOrtaEkran();
  const [pencere, pencereYaz] = useState<'zam' | 'aktar' | 'kilit' | 'kesin' | null>(null);
  const [secili, seciliYaz] = useState<string | null>(null);
  // Pencere açılırken duran taslak: Vazgeç, X ve Esc buna döner.
  const [onceki, oncekiYaz] = useState<Taslak>({});
  const [yalnizFark, yalnizFarkYaz] = useState(false);
  const [gidis, gidisYaz] = useState<'devam' | 'izin' | null>(null);
  const departmanlar = o.depo.tur('dept');
  const depAdi = (id: string | undefined): string => departmanlar.find((d: Departman) => d.id === id)?.ad ?? YOK;

  const kisiler = bordroluPersonel(m, ay);
  const satirlar = kisiler.map((p) => [p, bordroHesapla(m, p, ay)] as const).filter((s): s is readonly [Personel, BordroSonucu] => s[1] !== null);
  const toplam = bordroToplami(satirlar.map(([, s]) => s));
  const kayit = (p: Personel) => o.depo.al(`pay_${p.id}_${ay}`);
  const kesin = kisiler.filter((p) => kayit(p)?.['snap']).length;
  const kilitAcik = acikAylar.has(ay);
  const degisti = taslakVar(taslak, ay);
  useAyrilmaUyarisi('Bordro değişiklikleri', Object.keys(taslak).length > 0);
  // Taslak yalnız bu ekrandadır: onay bekleyen kayda gidilince yazılanlar silinir, önce sorulur.
  const bekleyeneGit = (g: 'devam' | 'izin') => { if (g === 'devam') o.git('devam', ay); else o.git('izin'); };
  const sorarakGit = (g: 'devam' | 'izin') => { if (Object.keys(taslak).length > 0) gidisYaz(g); else bekleyeneGit(g); };
  const durum = bordroDurumu({ taslakVar: degisti, kilitAcik, kesin, toplam: kisiler.length });
  const donem = donemTarihte(m, `${ay}-01`);
  const onay = onayDurumu(kisiler.map((p) => kayit(p)).filter((k) => k !== null));
  const bugunAyar = (k: string) => sayi(ayar(m, k));
  const yazar = o.yetki.bordroKesinlestir;
  const kesinlestirilir = yazar && kesinlestirGorunur({ kesin, toplam: kisiler.length, kilitAcik, taslakVar: degisti });
  const engelliEksik = o.depo.tur('emp').some((p) => !p.cikisTarihi && p.engelDurumu && p.engelDurumu !== 'Yok')
    && !bugunAyar('engelliInd1') && !bugunAyar('engelliInd2') && !bugunAyar('engelliInd3');

  const alanDegisti = (p: Personel, alan: BordroAlani, deger: string) => {
    taslakYaz(taslagaYaz(taslak, ay, p.id, alan, deger));
  };
  const yenile = () => { void sorgu.invalidateQueries({ queryKey: ikAnahtarlari.veri }); };
  const kesinlestir = async () => {
    const kayitlarim = kesinlestirmeKayitlari(ay, satirlar);
    const tamam = await yaz(() => komut.bordroKesinlestir(kayitlarim),
      `${ayMetni(ay)} bordrosu kesinleşti (${kayitlarim.length} çalışan). Bu ay artık sonraki ücret ve parametre değişikliklerinden etkilenmez.`,
      'Bordro kesinleştirilemedi.');
    pencereYaz(null);
    if (!tamam) { yenile(); return; }
    taslakYaz(taslakSil(taslak, ay));
    const s = new Set(acikAylar); s.delete(ay); acikAylarYaz(s);
  };

  const kisiAc = (p: Personel) => { oncekiYaz(taslak); seciliYaz(p.id); };
  const zamYapar = o.yetki.ucretYaz && o.yetki.personelYaz;
  const komutlar: SayfaKomutu[] = [
    { anahtar: 'hesap', baslik: 'Brüt–net hesapla', simge: 'ruler', aciklama: null, sozcukler: ['brüt', 'net', 'hesap'], calistir: () => { o.git('hesap', 'brutnet'); } },
    ...(satirlar.length ? [{ anahtar: 'aktar', baslik: 'Bordroyu dışa aktar', simge: 'download' as const, aciklama: 'Bordro listesi, MUHSGK hazırlık listesi, muhasebe fişi.', sozcukler: ['muhsgk', 'fiş', 'csv', 'excel'], calistir: () => { pencereYaz('aktar'); } }] : []),
    ...(zamYapar ? [{ anahtar: 'zam', baslik: 'Toplu ücret güncelle', simge: 'lira' as const, aciklama: null, sozcukler: ['zam', 'ücret', 'toplu'], calistir: () => { pencereYaz('zam'); } }] : []),
    ...satirlar.map(([p]) => ({ anahtar: `pusula-${p.id}`, baslik: `${adSoyad(p)}: ${ayMetni(ay)} bordrosu`, simge: 'list' as const, aciklama: null, sozcukler: ['bordro', 'pusula', adSoyad(p)], calistir: () => { kisiAc(p); } })),
  ];
  useSayfaKomutlari('ik-bordro', komutlar);

  const durumRozeti = durum.tur === 'taslak-degisti' ? <Rozet ton="uyari">Kaydedilmemiş değişiklik var</Rozet>
    : durum.tur === 'duzeltme' ? <Rozet ton="uyari">Düzeltme modu: kesinleşmiş değerler yeniden hesaplanıyor</Rozet>
      : durum.tur === 'kesin' ? <Rozet ton="tamam"><Simge ad="lock" /> Kesinleşti</Rozet>
        : durum.tur === 'kismi' ? <Rozet ton="bilgi">{`${durum.kesin}/${durum.toplam} kesinleşti`}</Rozet>
          : <Rozet ton="pasif">Taslak</Rozet>;

  const oranlar = { sgkIsci: bugunAyar('sgkIsciOran'), issIsci: bugunAyar('issizlikIsciOran'), bes: bugunAyar('besOran'), sgkIsveren: bugunAyar('sgkIsverenOran'), issIsveren: bugunAyar('issizlikIsverenOran') };
  const ayParametresi = donemde(m, `${ay}-01`, () => ({
    asgari: ayarSayisi(m, 'asgariBrut'), tavan: ayarSayisi(m, 'sgkTavan'), isveren: ayarSayisi(m, 'sgkIsverenOran'), carpan: ayarSayisi(m, 'mesaiCarpan'), saat: ayarSayisi(m, 'aylikSaat'),
  }));

  const saatFarklari = new Map(!kesinlestirilir || !bordrosuz ? [] : satirlar.flatMap(([p, s]) => {
    const guncel = s.locked || !kayit(p) ? null : girdiler(bordrosuz, p, Number(ay.slice(0, 4)), Number(ay.slice(5, 7)));
    const fark = guncel && saatFarki(s.inp, guncel, taslak[ay]?.[p.id]);
    return fark ? [[p.id, fark] as const] : [];
  }));
  const guncelSaatleriAl = () => {
    let t = taslak;
    for (const [id, fark] of saatFarklari) for (const alan of Object.keys(fark)) t = saatiKayittanAl(t, ay, id, alan as SaatAlani);
    taslakYaz(t);
  };
  const saatNotlari = (id: string): string[] => {
    const f = saatFarklari.get(id);
    return [
      ...(f?.mesaiSaat === undefined ? [] : [`Kayıtta ${sayiMetni(f.mesaiSaat)} sa mesai`]),
      ...(f?.tatilSaat === undefined ? [] : [`Kayıtta ${sayiMetni(f.tatilSaat)} sa tatil`]),
    ];
  };
  const tum: Satir[] = satirlar.map(([p, s]) => ({ p, s, notlar: [...farkNotlari(s, otoGun(m, p, ay).why, taslak[ay]?.[p.id] !== undefined), ...saatNotlari(p.id)] }));
  const farkli = tum.filter((x) => x.notlar.length > 0);
  const acik = tum.find((x) => x.p.id === secili) ?? null;
  const bekleyen = ayinBekleyenleri(ay, satirlar.map(([p]) => p.id), o.depo.tur('att'), o.depo.tur('leave'));
  // Soru açıkken bekleyen çıkarsa soru düşer; gizlenip bekletilseydi onaydan sonra kendiliğinden açılırdı.
  if (pencere === 'kesin' && bekleyen.mesai > 0) pencereYaz(null);
  const tamKesin = durum.tur === 'kesin';
  const adimlar: BordroAdimi[] = [
    {
      anahtar: 'mesai', baslik: 'Mesai onayları', durum: bekleyen.mesai ? `${bekleyen.mesai} kayıt bekliyor` : 'Bekleyen yok', tamam: bekleyen.mesai === 0,
      eylem: bekleyen.mesai && !kesinlestirilir ? <Dugme aria-label="Bekleyen mesaileri aç" onClick={() => { sorarakGit('devam'); }}>Aç</Dugme> : null,
    },
    {
      anahtar: 'izin', baslik: 'İzinler', durum: bekleyen.izin ? `${bekleyen.izin} talep bekliyor` : 'Bekleyen yok', tamam: bekleyen.izin === 0,
      eylem: bekleyen.izin ? <Dugme aria-label="Bekleyen izinleri aç" onClick={() => { sorarakGit('izin'); }}>Aç</Dugme> : null,
    },
    {
      anahtar: 'fark', baslik: 'Bu ay farklı olanlar', durum: farkli.length ? `${farkli.length} çalışan` : 'Yok', tamam: true,
      eylem: farkli.length || yalnizFark ? <Dugme aria-pressed={yalnizFark} onClick={() => { yalnizFarkYaz(!yalnizFark); }}>{yalnizFark ? 'Hepsi' : 'Göster'}</Dugme> : null,
    },
    {
      anahtar: 'kesin', baslik: 'Kesinleştirme', tamam: tamKesin, eylem: null,
      durum: tamKesin ? (onay ? `Kesinleşti, ${onay.onaylayan.length}/${onay.toplam} çalışan onayladı` : 'Kesinleşti') : bekleyen.mesai ? 'Mesai onayı bekliyor' : ayBitmedi(ay, bugun) ? 'Ay daha bitmedi' : 'Hazır',
    },
  ];
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'ad', baslik: 'Çalışan', hucre: ({ p }) => <span className="tc-ikb-kisi"><KisiHucresi personel={p} alt={depAdi(p.departmanId)} /></span> },
    { anahtar: 'brut', baslik: 'Toplam brüt', hizala: 'sag', kirilmaz: true, hucre: ({ s }) => para(s.toplam) },
    // Dik tablette yer "Bu ay farklı olan"a kalır; kesintiler kişi penceresinde de yazar.
    ...(ortaEkran ? [] : [{ anahtar: 'kesinti', baslik: 'Vergi ve SGK', hizala: 'sag' as const, kirilmaz: true, hucre: ({ s }: Satir) => para(s.sgk + s.iss + s.gv + s.dv) }]),
    { anahtar: 'banka', baslik: 'Bankaya', hizala: 'sag', kirilmaz: true, kartta: true, hucre: ({ s }) => <b>{para(s.banka)}</b> },
    { anahtar: 'maliyet', baslik: 'Maliyet', hizala: 'sag', kirilmaz: true, kartta: true, hucre: ({ s }) => para(s.maliyet) },
    {
      anahtar: 'fark', baslik: 'Bu ay farklı olan', kartTamSatir: true, kartta: true,
      hucre: ({ notlar }) => (notlar.length ? <span className="tc-ikb-farklar">{notlar.map((n) => <Rozet key={n} ton="uyari">{n}</Rozet>)}</span> : YOK),
    },
  ];

  return (
    <section className="tc-ikb">
      <SayfaBasligi
        baslik={`${ayMetni(ay)} bordrosu`} simge="lira"
        alt={satirlar.length ? <span className="tc-ikb-ozet">{`${satirlar.length} çalışan, bankaya ödenecek ${paraKisa(toplam.net)}, işveren maliyeti ${paraKisa(toplam.mal)}.`}</span> : undefined}
        ek={yazar && degisti ? <Dugme simge="rotate" onClick={() => { taslakYaz(taslakSil(taslak, ay)); }}>Değişiklikleri geri al</Dugme> : undefined}
        eylemler={[
          ...(satirlar.length ? [{ anahtar: 'aktar', baslik: 'Dışa aktar', simge: 'download' as const, sec: () => { pencereYaz('aktar'); } }] : []),
          { anahtar: 'hesap', baslik: 'Brüt–net hesapla', simge: 'ruler' as const, sec: () => { o.git('hesap', 'brutnet'); } },
          ...(zamYapar ? [{ anahtar: 'zam', baslik: 'Toplu ücret güncelle', simge: 'lira' as const, sec: () => { pencereYaz('zam'); } }] : []),
          { anahtar: 'donem', baslik: `Parametre dönemi: ${donem.ad}`, simge: 'gear' as const, sec: () => { o.git('ayarlar', donem.id); } },
          ...(o.yetki.bordroKilitAc && kesin && !kilitAcik && !degisti ? [{ anahtar: 'kilit', baslik: 'Düzeltme için kilidi aç', simge: 'lock' as const, sec: () => { pencereYaz('kilit'); } }] : []),
        ]}
        birincil={kesinlestirilir
          ? { etiket: kesin ? 'Yeniden kesinleştir' : 'Dönemi kesinleştir', simge: 'check', pasif: !satirlar.length || komut.calisiyor || bekleyen.mesai > 0, yap: () => { yenile(); pencereYaz('kesin'); } }
          : undefined}
      />
      <div className="tc-ikb-arac">
        <AyYilSecici ay={ay} degistir={(a) => { ayYaz(a); pencereYaz(null); seciliYaz(null); yalnizFarkYaz(false); }} bugun={bugun} />
        {durumRozeti}
      </div>
      {kesinlestirilir && bekleyen.mesai > 0 && (
        <Bant ton="uyari" eylem={(
          <>
            <Dugme onClick={() => { sorarakGit('devam'); }}>Bekleyen mesaileri aç</Dugme>
            <Dugme simge="rotate" yukleniyor={okunuyor} onClick={yenile}>Yenile</Dugme>
          </>
        )}>
          {`${bekleyen.mesai} mesai kaydı onay bekliyor; ay kesinleşmez. Önce onaylanmalı ya da silinmeli.`}
        </Bant>
      )}
      {saatFarklari.size > 0 && (
        <Bant ton="uyari" eylem={<Dugme onClick={guncelSaatleriAl}>Güncel saatleri al</Dugme>}>
          {`${saatFarklari.size} çalışanın devam kaydındaki saat kesinleşen bordrodan farklı; tutarlar bordrodaki saatle duruyor.`}
        </Bant>
      )}
      {engelliEksik && <Bant ton="uyari">Engelli çalışanınız var ancak engellilik indirimi tutarları Ayarlar’da girilmemiş.</Bant>}

      {satirlar.length ? (
        <>
          <BordroAdimlari adimlar={adimlar} />
          <Tablo
            etiket={`${ayMetni(ay)} bordrosu`} sutunlar={sutunlar} satirlar={yalnizFark ? farkli : tum} satirAnahtari={(x) => x.p.id} kip="kayit"
            satirSec={(x) => { kisiAc(x.p); }} bosMesaj="Bu ay farklı olan çalışan yok."
          />
          <details className="tc-ikb-kutu">
            <summary>Ay toplamları</summary>
            <dl className="tc-ikb-dokum" aria-label="Ay toplamları">
              {([
                ['Aylık brüt', toplam.brut], ['Ek ödeme', toplam.ek], ['Fazla mesai ve tatil çalışması', toplam.mesai], ['Yemek ve yol', toplam.yan], ['Toplam brüt', toplam.toplam],
                ['SGK ve işsizlik (işçi)', toplam.kes], ['Gelir vergisi', toplam.gv], ['Damga vergisi', toplam.dv], ['Bankaya ödenecek', toplam.net],
                ['SGK teşviki', toplam.tes], ['İşveren maliyeti', toplam.mal],
              ] as const).map(([ad, tutar]) => <Fragment key={ad}><dt>{ad}</dt><dd>{para(tutar)}</dd></Fragment>)}
            </dl>
          </details>
        </>
      ) : (
        <DurumKutusu durum="bos" mesaj="Bu dönemde bordrolu çalışan yok. Seçilen ayda çalışan aktif personel bulunmuyor." />
      )}

      {onay && (
        <section className="tc-ikb-kutu" aria-label="Bordro onayı">
          <h3>Bordro onayı</h3>
          <p className="tc-ikb-kucuk">{`${onay.onaylayan.length}/${onay.toplam} çalışan bordrosunu onayladı.`}</p>
          {onay.onaylamayan.length
            ? <p className="tc-ikb-kucuk"><b>Onaylamayanlar:</b> {onay.onaylamayan.map((id) => adSoyad(o.depo.al(id) as Personel | null)).join(', ')}</p>
            : <p className="tc-ikb-kucuk">Kesinleşen bordroların hepsi onaylandı.</p>}
          {onay.onaylayan.length > 0 && (
            <details>
              <summary className="tc-ikb-kucuk">{`Onaylayanlar (${onay.onaylayan.length})`}</summary>
              <ul className="tc-ikb-satirlar">
                {onay.onaylayan.map((x) => <li key={x.empId}><span>{adSoyad(o.depo.al(x.empId) as Personel | null)}</span><span className="tc-ikb-soluk">{tarih(x.zaman)}</span></li>)}
              </ul>
            </details>
          )}
          <Not>Çalışan kesinleşen bordrosunu İK İşlemlerim, Bordrolarım ekranında “Gördüm, onaylıyorum” ile onaylar. Ay yeniden kesinleşirse önceki onay geçersiz olur ve çalışan yeniden onaylar.</Not>
        </section>
      )}

      <details className="tc-ikb-kutu">
        <summary>Hesap nasıl yapılıyor?</summary>
        <Not>
          Prim günü tam çalışılan ayda 30 sayılır; ay içinde işe giriş veya çıkış, onaylı ücretsiz izin
          {ayar(m, 'raporKesinti') === false ? '' : ' ve rapor'} günleri otomatik düşülür, nedeni satırda yazar. Ücret, SGK tavanı ve asgari ücret istisnası gün
          sayısına göre orantılanır.
        </Not>
        <Not>
          {`Parametreler (${donem.ad}): brüt asgari ücret ${para(ayParametresi.asgari)}, SGK tavanı ${para(ayParametresi.tavan)}, işveren SGK oranı ${yuzde(ayParametresi.isveren)} (teşvik öncesi), fazla mesai ${sayiMetni(ayParametresi.carpan)} kat, aylık ${sayiMetni(ayParametresi.saat)} saat. Kesinleşmiş satırlar, kesinleştirildikleri andaki değerleri gösterir.`}
        </Not>
      </details>
      <Not>Sonuçlar tahminîdir; resmî bordro için mali müşavirinizle doğrulayın.</Not>

      {acik && (
        <KisiBordrosu
          key={`${acik.p.id}-${ay}`} personel={acik.p} sonuc={acik.s} ay={ay} departman={depAdi(acik.p.departmanId)} oranlar={oranlar}
          yazilir={yazar && !acik.s.locked} eksikGunNedeni={otoGun(m, acik.p, ay).why.join(', ')}
          degistir={(alan, deger) => { alanDegisti(acik.p, alan, deger); }}
          tamam={() => { seciliYaz(null); }} vazgec={() => { taslakYaz(onceki); seciliYaz(null); }}
        />
      )}
      <AyrilmaSorusu adlar={gidis === null ? null : ['Bordro değişiklikleri']} gec={() => { if (gidis) bekleyeneGit(gidis); }} kal={() => { gidisYaz(null); }} />
      {pencere === 'zam' && <TopluZam o={o} m={m} bugun={bugun} kapat={() => { pencereYaz(null); }} />}
      {pencere === 'aktar' && <DisaAktar o={o} m={m} ay={ay} kapat={() => { pencereYaz(null); }} />}
      <OnayPenceresi
        acik={pencere === 'kesin'} baslik={`${ayMetni(ay)} bordrosu kesinleştirilsin mi?`} onayMetni={`${ayMetni(ay)} bordrosunu kesinleştir`}
        yukleniyor={komut.calisiyor || okunuyor} vazgec={() => { pencereYaz(null); }} onayla={() => { void kesinlestir(); }}
      >
        <div className="tc-ikb-yigin">
          {saatFarklari.size > 0 && <Bant ton="uyari">{`${saatFarklari.size} çalışanın devam kaydındaki saat bordrodan farklı; bu haliyle bordrodaki saat ödenir.`}</Bant>}
          {bekleyen.izin > 0 && <Bant ton="uyari">{`${bekleyen.izin} izin talebi onay bekliyor. Onaylanmadan kesinleşirse ücretsiz izin ve rapor günü bu bordrodan düşülmez.`}</Bant>}
          {ayBitmedi(ay, bugun) && <Bant ton="uyari">Bu ay daha bitmedi. Kesinleştikten sonra girilen izin, rapor ve mesai bu bordroya yansımaz.</Bant>}
          <p>{`${satirlar.length} çalışan, bankaya ödenecek ${para(toplam.net)}. Kesinleşen ay sonraki ücret ve parametre değişikliklerinden etkilenmez.`}</p>
        </div>
      </OnayPenceresi>
      <OnayPenceresi
        acik={pencere === 'kilit'} baslik="Kesinleşmiş bordro açılsın mı?" onayMetni="Kilidi aç"
        vazgec={() => { pencereYaz(null); }}
        onayla={() => { acikAylarYaz(new Set([...acikAylar, ay])); pencereYaz(null); }}
      >
        <p>Bu ay, güncel ücret ve dönem parametreleriyle yeniden hesaplanır ve düzenlenebilir olur. Yeniden kesinleştirene kadar kayıtlı değerler değişmez. Sonraki kesinleşmiş ayların kümülatif vergi matrahı otomatik güncellenmez; gerekiyorsa onları da sırayla düzeltin.</p>
      </OnayPenceresi>
    </section>
  );
}
