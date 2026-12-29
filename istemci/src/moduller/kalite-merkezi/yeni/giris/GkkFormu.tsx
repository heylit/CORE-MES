import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { KmGirisCevabi, KmGirisGkkGovdesi, KmGirisKararGovdesi, KmGirisKaydi, KmGkkKontrolu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { etiketMerkeziAdresi } from '#paylasilan/etiket-sabitleri.ts';
import { gkkIskeleti, gkkSablonlari, varsayilanGkkSablonu, type GkkSablonu } from '#paylasilan/gkk-sablonlari.ts';
import {
  Bant, CokSatir, DurumKutusu, Dugme, FormBolumu, FormEylemleri, FormHucre, FormIzgara, Girdi, GrupluSecim, IsaretKutusu, OnayPenceresi, Pencere, Rozet, Secim, Simge, useBildirim,
} from '../../../../ortak/arayuz/index.ts';
import { Kopyala } from '../../../../ortak/arayuz/Kopyala.tsx';
import { ApiHatasi, api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { YOK, zamanKisa } from '../bicim.ts';
import { SonIs, useAcilisKilidi, useKapatmaSorusu, useTekYazim, type PanelAkisi } from '../is-akisi.tsx';
import { yeniKimlik } from '../veri.ts';
import { GIRIS_ANAHTARI } from '../bugun/GirisKarari.tsx';
import type { Sablon } from '../tipler.ts';
import { IadeKararlari, IadeKarari } from './IadeKarari.tsx';
import { LotEtiketiDugmesi } from './LotEtiketiDugmesi.tsx';
import {
  Bilgi, KartBolumu, MaddeListesi, OlcumTablosu, SablonBolumu, SeriListesi, TalepBolumu, olcumSonucu, type GorunenBolum, type MaddeSonucu, type OlcumSatiri, type Seri,
} from './KontrolBolumleri.tsx';
import { YenisiBeklenir, yenisiAlani } from './YenisiBeklenir.tsx';
import {
  DURUM_ADI, DURUM_TONU, GIRIS_KAYITLARI_ANAHTARI, GKK_TURU_ADI, KARAR_ADI, SONUC_ADI, girisKaydiAnahtari, gkkSonucu, miktarMetni, olcumSinirHatasi, sonucMetni,
  type GkkSonucu,
} from './ortak.ts';

type Karar = KmGirisKararGovdesi['karar'];
export const gkkPdfAdresi = (id: number, bos: boolean): string => `/api/kalite-merkezi/giris/${String(id)}/pdf${bos ? '?bos=1' : ''}`;
type Ciddiyet = KmGirisKararGovdesi['ciddiyet'];

// 4477: siparişsiz ("diğer") girişte malı getiren tedarikçi olmayabilir; red getirene iadedir. Müşteri iadesinin kararı adetlidir
// (IadeKarari, 4892).
type RedYeri = Pick<KmGirisKaydi, 'siparisNo'>;
const redYeri = (k: RedYeri): string => (k.siparisNo === null ? 'getirene iade' : 'tedarikçiye iade');
export const kararSecenekleri = (k: RedYeri): { deger: Karar; baslik: string }[] => [
  { deger: 'red', baslik: `Red (${redYeri(k)})` }, { deger: 'kabul', baslik: 'Kabul (olduğu gibi)' }, { deger: 'sartli_kabul', baslik: 'Şartlı kabul' },
];
const kararSonucu = (karar: Karar, k: RedYeri): string =>
  ({ kabul: 'kabul edildi', sartli_kabul: 'şartlı kabul edildi', red: `${redYeri(k)} edildi` })[karar];
const CIDDIYETLER: readonly Ciddiyet[] = ['Kritik', 'Majör', 'Minör'];
const SONUC_SECENEKLERI = [
  { deger: 'kabul', baslik: 'Kabul', alt: 'Lotun tamamı serbest', simge: 'check' },
  { deger: 'kismi', baslik: 'Kısmi kabul', alt: 'Bir kısmı ret', simge: 'minus' },
  { deger: 'sartli', baslik: 'Şartlı kabul', alt: 'Şartla kullanılır', simge: 'alert' },
  { deger: 'ret', baslik: 'Ret', alt: 'Lotun tamamı iade', simge: 'x' },
] as const;
const IADE_SONUC_SECENEKLERI = [
  { deger: 'kabul', baslik: 'Sağlam', alt: 'Tamamı serbest stoğa', simge: 'check' },
  { deger: 'kismi', baslik: 'Bir kısmı hatalı', alt: 'Hatalı karar bekler', simge: 'minus' },
  { deger: 'ret', baslik: 'Tamamı hatalı', alt: 'Tamamı karar bekler', simge: 'x' },
] as const;
const SONUC_TONU = { kabul: 'tamam', kismi: 'uyari', sartli: 'uyari', ret: 'hata' } as const;
// Sözleşmedeki KM_GKK_OLCUM_SINIRI (istemci paylaşılanı yalnız tip olarak ithal eder).
const OLCUM_SINIRI = 40;
const MIKTAR = /^\d+(?:[.,]\d{1,3})?$/;
const sade = (m: string): string => m.trim().replace(',', '.');
const sayiMi = (m: string): boolean => MIKTAR.test(m.trim());
// Binde birlik hesap: kayan nokta toplamı 0,1 + 0,2 gibi değerlerde lot miktarını tutturamaz.
const binde = (m: string): number => Math.round(Number(sade(m)) * 1000);
const bakilmislar = (x: Record<string, MaddeSonucu>) => Object.fromEntries(Object.entries(x).filter(([, d]) => d !== 'bakilmadi'));
const bindenMetin = (b: number): string => String(b / 1000);

interface Ozellikler {
  id: number;
  // Formlar'daki şablon kayıtları (tpl); GKK şablonu bunlardan ve standart dört şablondan seçilir.
  sablonlar: readonly Sablon[];
  kapat: () => void;
  // Kalite işleri'nden açılınca form pencerededir; iş bitince sıradakine geçilir.
  bitti?: PanelAkisi['bitti'];
}

// 4892: iadenin asıl lotu kontrol edilen lot değildir; aynı lottan depoda duran parça da şüphelidir, kaliteci onu burada görür.
function IadeBilgisi({ b, birim }: { b: NonNullable<KmGirisKaydi['iadeBilgisi']>; birim: string }) {
  const depoda = b.asilLotEldeki !== null && Number(b.asilLotEldeki) > 0;
  return (
    <>
      <dl className="tc-km-gkk-bilgi" aria-label="İade bilgisi">
        <div><dt>İadeyi gönderen</dt><dd>{b.musteriAdi ?? YOK}</dd></div>
        <div><dt>İade nedeni</dt><dd>{b.neden}</dd></div>
        <div><dt>Sevk edildiği lot</dt><dd className="tc-km-gkk-mono">{b.asilLot ?? YOK}</dd></div>
        <div><dt>Sevk</dt><dd>{b.sevkZamani === null ? 'Sevk bulunamadı' : zamanKisa(b.sevkZamani)}</dd></div>
        <Bilgi ad="Sevk irsaliyesi" deger={b.irsaliyeNo} mono />
        <Bilgi ad="Sipariş" deger={b.siparisNo} mono />
        <Bilgi ad="Emir" deger={b.emirNo} mono />
        <Bilgi ad="Uygunsuzluk" deger={b.ncrNo} mono />
        {b.aciklama !== null && <div className="tc-km-gkk-bilgi-genis"><dt>İade açıklaması</dt><dd>{b.aciklama}</dd></div>}
      </dl>
      {depoda && <Bant ton="uyari" rol="status">Aynı lottan depoda {miktarMetni(b.asilLotEldeki!)} {birim} var; onları da kontrol edin.</Bant>}
    </>
  );
}

// 4645: form tek sütunlu kâğıt düzenindedir; bölümler numaralıdır ve PDF aynı sırayı izler. Ölçüm ayrı muayene değildir, formun açılır
// alanıdır (şablonda ölçü varsa açık gelir).
function AcilirFormBolumu({ no, baslik, aciklama, ilkAcik, children }: { no: number; baslik: string; aciklama: string; ilkAcik: boolean; children: ReactNode }) {
  return (
    <details className="tc-fbolum tc-km-gkk-acilir" open={ilkAcik} aria-label={baslik}>
      <summary className="tc-fbolum-ust">
        <span className="tc-fbolum-ad">
          <span className="tc-fbolum-baslik"><span className="tc-fbolum-no" aria-hidden="true">{no}</span>{baslik}<span className="tc-km-gkk-acilir-ok"><Simge ad="chev-right" boyut="k" /></span></span>
          <span className="tc-fbolum-aciklama">{aciklama}</span>
        </span>
      </summary>
      {children}
    </details>
  );
}

// 3117, 3118: GKK mal kabul satırına bağlı tam formdur. Kontrol listesi Formlar'daki GKK şablonundan gelir (kartın türünün
// varsayılanı, kayıttan önce başkası seçilebilir); kayıt şablonun o anki halini saklar. Sonuç (Kabul,
// Kısmi kabul, Şartlı kabul, Ret) miktar ve hatalının kararı olarak tek istekte yazılır; karar sonraya bırakılırsa hatalı Karar
// bekleyen'e düşer. Numara kayıtta verilir. Kapanan kayıt aynı formda salt okunur açılır. Başkası önce yazdıysa (409) form yenilenir.
export function GkkFormu({ id, sablonlar, kapat, bitti }: Ozellikler) {
  const panelde = bitti !== undefined;
  const kilitli = useAcilisKilidi();
  const tek = useTekYazim();
  const etiketBasar = (useOturum().data?.islemler ?? []).includes('sayfa.etiket-merkezi');
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const anahtar = girisKaydiAnahtari(id);
  const kayit = useQuery({ queryKey: anahtar, queryFn: () => api.get<KmGirisCevabi>(`/kalite-merkezi/giris/${String(id)}`) });
  const sablonListesi = useMemo(() => gkkSablonlari(sablonlar as readonly Record<string, unknown>[]), [sablonlar]);
  const [sablonKodu, sablonKoduYaz] = useState<string | null>(null);
  const [maddeler, maddelerYaz] = useState<Record<string, MaddeSonucu>>({});
  const [alanlar, alanlarYaz] = useState<Record<string, string>>({});
  const [eksikAlanlar, eksikAlanlarYaz] = useState<ReadonlySet<string>>(new Set());
  const [kartOlcum, kartOlcumYaz] = useState<Record<string, OlcumSatiri>>({});
  const [ekOlcum, ekOlcumYaz] = useState<OlcumSatiri[]>([]);
  const [islemler, islemlerYaz] = useState<Record<string, MaddeSonucu>>({});
  const [seriler, serilerYaz] = useState<Seri[]>([]);
  // 2754 a/a: karar seçimsiz açılır. 4877: sonuçta yalnız bütün kontroller uygunsa ve sertifika ekliyse Kabul önerilir; kişi yine kendisi kaydeder.
  const [secilen, sonucYaz] = useState<GkkSonucu | null>(null);
  const [sonucEksik, sonucEksikYaz] = useState(false);
  const [hataliGirdi, hataliGirdiYaz] = useState<string | null>(null);
  const [sonraKarar, sonraKararYaz] = useState(false);
  const [ciddiyet, ciddiyetYaz] = useState<Ciddiyet>('Majör');
  const [gerekce, gerekceYaz] = useState('');
  const [gkkNotu, gkkNotuYaz] = useState('');
  const [onay, onayYaz] = useState(false);
  const [karar, kararYaz] = useState<Karar | ''>('');
  const [kararEksik, kararEksikYaz] = useState(false);
  const [iadeYazili, iadeYaziliYaz] = useState(false);
  const [yenisi, yenisiYaz] = useState(true);

  const yenile = () => {
    void istemci.invalidateQueries({ queryKey: GIRIS_ANAHTARI });
    void istemci.invalidateQueries({ queryKey: GIRIS_KAYITLARI_ANAHTARI });
  };
  const bitir = async (c: KmGirisCevabi, ileti: string) => {
    if (bitti === undefined || (c.kayit.iadeKarari && c.kayit.durum === 'karar_bekliyor')) { bildir('tamam', ileti); cevapla(c); return; }
    void istemci.invalidateQueries({ queryKey: anahtar, refetchType: 'none' });
    void istemci.invalidateQueries({ queryKey: GIRIS_KAYITLARI_ANAHTARI });
    await bitti({ ileti, ...(c.kayit.durum === 'kapandi' && etiketBasar ? { ek: { metin: 'Etiketi bas', simge: 'printer' as const, yol: etiketMerkeziAdresi('lot', [c.kayit.partiId]) } } : {}) });
  };
  const cevapla = (c: KmGirisCevabi) => { istemci.setQueryData<KmGirisCevabi>(anahtar, c); yenile(); };
  const hata = (h: unknown, varsayilan: string) => {
    if (h instanceof ApiHatasi && h.durum === 409) {
      bildir('hata', hataIletisi(h, 'Bu GKK az önce yazıldı; form yenilendi.'));
      void istemci.invalidateQueries({ queryKey: anahtar });
      yenile();
      return;
    }
    bildir('hata', hataIletisi(h, varsayilan));
  };
  const gonder = <G,>(yol: string, govde: G) => tekrarKorumaliGonder((d) => api.post<KmGirisCevabi>(
    yol, govde, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
  ));
  const gkk = useMutation({
    mutationFn: (g: KmGirisGkkGovdesi) => gonder(`/kalite-merkezi/giris/${String(id)}/gkk`, g),
    onSuccess: (c) => {
      onayYaz(false);
      const s = gkkSonucu(c.kayit);
      return bitir(c, `${c.kayit.gkkNo === null ? c.kayit.malKabulNo : `${c.kayit.gkkNo} verildi`}: ${s === null ? `${miktarMetni(c.kayit.hataliMiktar)} hatalı karar bekliyor` : sonucMetni({ ...c.kayit, durum: 'kapandi' })}`);
    },
    onSettled: tek.birak,
    onError: (h) => { onayYaz(false); hata(h, 'Giriş kontrolü yazılamadı.'); },
  });
  const kararVer = useMutation({
    mutationFn: (g: KmGirisKararGovdesi) => gonder(`/kalite-merkezi/giris/${String(id)}/karar`, g),
    onSuccess: (c, g) => bitir(c, `${c.kayit.gkkNo ?? c.kayit.malKabulNo}: ${miktarMetni(c.kayit.hataliMiktar)} hatalı ${kararSonucu(g.karar, c.kayit)}, ${c.kayit.ncrNo ?? 'NCR'} açıldı`),
    onSettled: tek.birak,
    onError: (h) => { hata(h, 'Karar verilemedi.'); },
  });

  if (kayit.isPending || kayit.isError) {
    const durum = kayit.isPending ? <DurumKutusu durum="yukleniyor" /> : <DurumKutusu durum="hata" hata={kayit.error} yenile={() => { void kayit.refetch(); }} />;
    return panelde ? <GkkPenceresi baslik="Giriş kontrolü" yazildi={false} bekliyor={false} kapat={kapat} metin={null} eylemler={null}>{durum}</GkkPenceresi> : durum;
  }
  const { kayit: k, ayrinti: a } = kayit.data;
  const parca = k.gkkTuru === 'yari_mamul' || k.gkkTuru === 'mamul';
  const acik = k.durum === 'gkk_bekliyor';
  const kayitli = a.kontrol;
  const varsayilan = varsayilanGkkSablonu(sablonListesi, k.gkkTuru);
  const sablon: GkkSablonu | undefined = sablonListesi.find((x) => x.kod === sablonKodu) ?? varsayilan;
  const iskelet = sablon ? gkkIskeleti(sablon.dsl) : [];
  const anahtarOf = (b: number, i: number) => `${String(b)}_${String(i)}`;
  const bolumler: GorunenBolum[] = acik
    ? iskelet.map((b, bi) => ({
      baslik: b.baslik,
      maddeler: b.liste.map((m, mi) => ({ metin: m, sonuc: maddeler[anahtarOf(bi, mi)] ?? 'bakilmadi' })),
      alanlar: b.alanlar.map((x, ai) => ({ etiket: x.etiket, deger: alanlar[anahtarOf(bi, ai)] ?? '', tanim: x })),
    }))
    : (kayitli?.bolumler ?? []).map((b) => ({ ...b, alanlar: b.alanlar.map((x) => ({ ...x, tanim: null })) }));
  const bolumAcik = (ad: 'islem' | 'seri'): boolean => (acik
    ? sablon?.gkk[ad] ?? false
    : (ad === 'islem' ? (kayitli?.islemler.length ?? 0) : (kayitli?.seriler.length ?? 0)) > 0);
  const sablonSec = (kod: string) => { sablonKoduYaz(kod); maddelerYaz({}); alanlarYaz({}); eksikAlanlarYaz(new Set()); };
  const lot = binde(k.miktar);
  const lotMiktari = miktarMetni(k.miktar);
  const birim = k.birim ?? '';
  const bekliyor = gkk.isPending || kararVer.isPending;

  const islemSecimi: Record<string, MaddeSonucu> = acik ? islemler : Object.fromEntries((kayitli?.islemler ?? []).map((m) => [m.ad, m.sonuc]));
  const seriListesi = acik ? seriler : (kayitli?.seriler ?? []);
  const islemAdlari = acik ? a.islemler : (kayitli?.islemler ?? []).map((x) => x.ad);
  const kartSatiri = (o: { ad: string; deger: string }): OlcumSatiri => kartOlcum[`k:${o.ad}`]
    ?? { anahtar: `k:${o.ad}`, ad: o.ad, istenen: o.deger, alt: '', ust: '', olculen: '', sonuc: 'bakilmadi', kart: true };
  const olcumSatirlari: OlcumSatiri[] = acik
    ? [...a.olculer.map(kartSatiri), ...ekOlcum]
    : (kayitli?.olcumler ?? []).map((o, i) => ({
      anahtar: String(i), ad: o.ad, istenen: o.istenen ?? '', alt: o.alt ?? '', ust: o.ust ?? '', olculen: o.olculen ?? '', sonuc: o.sonuc ?? null, kart: false,
    }));
  const olcumYaz = (l: OlcumSatiri[]) => {
    kartOlcumYaz(Object.fromEntries(l.filter((x) => x.kart).map((x) => [x.anahtar, x])));
    ekOlcumYaz(l.filter((x) => !x.kart));
  };
  const olcumEkle = () => {
    ekOlcumYaz((l) => [...l, { anahtar: `e:${String(Date.now())}:${String(l.length)}`, ad: '', istenen: '', alt: '', ust: '', olculen: '', sonuc: 'bakilmadi', kart: false }]);
  };
  const doluOlcum = (o: OlcumSatiri) => [o.alt, o.ust, o.olculen].some((x) => x.trim() !== '');
  // Kart ölçüleri şablon ölçü istiyorsa ya da biri girildiyse kayda gider; eklenen satır adıyla gider.
  const yazilacakOlcumler = (s: GkkSablonu | undefined): OlcumSatiri[] => {
    const kartlar = olcumSatirlari.filter((o) => o.kart);
    return [...(s?.gkk.olcu || kartlar.some(doluOlcum) ? kartlar : []), ...olcumSatirlari.filter((o) => !o.kart && o.ad.trim() !== '')];
  };
  const olcumDisi = olcumSatirlari.filter((o) => olcumSonucu(o) === 'uygun_degil').length;
  const uygunDegil = bolumler.reduce((t, b) => t + b.maddeler.filter((m) => m.sonuc === 'uygun_degil').length, 0)
    + Object.values(islemSecimi).filter((d) => d === 'uygun_degil').length + olcumDisi;
  const bakilacak = acik ? [...bolumler.flatMap((b) => b.maddeler.map((m) => m.sonuc)), ...(sablon?.gkk.islem ? a.islemler.map((x) => islemler[x] ?? 'bakilmadi') : [])] : [];
  const kalan = bakilacak.filter((x) => x === 'bakilmadi').length;
  // Uygun değil denen madde önceden seçilmiş Kabul'ü bozar; kişi sonucu yeniden seçer.
  const maddeYaz = (d: MaddeSonucu) => { if (d === 'uygun_degil' && secilen === 'kabul') sonucYaz(null); };
  // Sertifika eklenmemişken sertifikayı soran madde toplu düğmeyle uygun olmaz; kişi kendisi işaretler.
  const topluIsaretlenir = (m: string): boolean => k.sertifikaVar || !m.toLocaleLowerCase('tr').includes('sertifika');
  const topluKalan = kalan - (acik ? bolumler.flatMap((b) => b.maddeler).filter((m) => m.sonuc === 'bakilmadi' && !topluIsaretlenir(m.metin)).length : 0);
  const kalaniUygun = () => {
    maddelerYaz((x) => ({ ...Object.fromEntries(iskelet.flatMap((b, bi) => b.liste.flatMap((m, mi) => (topluIsaretlenir(m) ? [[anahtarOf(bi, mi), 'uygun' as const] as const] : [])))), ...bakilmislar(x) }));
    if (sablon?.gkk.islem) islemlerYaz((x) => ({ ...Object.fromEntries(a.islemler.map((ad) => [ad, 'uygun' as const])), ...bakilmislar(x) }));
  };
  const hataliSeri = sablon?.gkk.seri ? seriler.filter((s) => s.hatali).length : 0;

  const iade = k.iade === true;
  // Şablon ölçü istiyorsa ölçülmemiş satır da bakılmamış maddedir.
  const olculmeyen = acik && sablon?.gkk.olcu ? olcumSatirlari.filter((o) => (olcumSonucu(o) ?? 'bakilmadi') === 'bakilmadi').length : 0;
  const kabulOnerilir = acik && !iade && k.sertifikaVar && bakilacak.length > 0 && kalan === 0 && olculmeyen === 0 && uygunDegil === 0 && hataliSeri === 0;
  const sonuc = secilen ?? (kabulOnerilir ? 'kabul' : null);
  // Hatalı (ret ya da şartlı) miktar: kişi yazana kadar hatalı seri sayısı, yoksa şartlıda lotun tamamı.
  const onerilenHatali = sonuc === 'sartli' ? (hataliSeri > 0 ? String(hataliSeri) : lotMiktari.replace(',', '.')) : hataliSeri > 0 ? String(hataliSeri) : '';
  const hataliMetni = sonuc === 'kabul' ? '0' : sonuc === 'ret' ? bindenMetin(lot) : (hataliGirdi ?? onerilenHatali);
  const hataliGecerli = sayiMi(hataliMetni);
  const hataliB = hataliGecerli ? binde(hataliMetni) : NaN;
  const kabulB = hataliGecerli ? lot - hataliB : NaN;
  const miktarHatasi = sonuc === 'kismi'
    ? (!hataliGecerli || hataliB <= 0 || hataliB >= lot ? `Ret miktarı 0'dan büyük, lot miktarından (${lotMiktari}) küçük olmalı.` : undefined)
    : sonuc === 'sartli'
      ? (!hataliGecerli || hataliB <= 0 || hataliB > lot ? `Şartlı miktar 0'dan büyük, en çok lot miktarı (${lotMiktari}) olmalı.` : undefined)
      : undefined;
  const kararli = !iade && sonuc !== null && sonuc !== 'kabul' && !(sonuc === 'kismi' && sonraKarar);
  const gerekceZorunlu = sonuc === 'sartli';
  const metinYa = (m: string): string | null => m.trim() || null;

  const kontrolGovdesi = (s: GkkSablonu): KmGkkKontrolu => ({
    sablon: { kod: s.kod, rev: s.rev, ad: s.ad },
    bolumler: bolumler.map((b) => ({ baslik: b.baslik, maddeler: b.maddeler, alanlar: b.alanlar.map((x) => ({ etiket: x.etiket, deger: x.deger.trim() })) })),
    olcumler: yazilacakOlcumler(s).map((o) => ({
      ad: o.ad.trim(), istenen: metinYa(o.istenen), olculen: metinYa(o.olculen), alt: metinYa(o.alt), ust: metinYa(o.ust), sonuc: olcumSonucu(o) ?? 'bakilmadi',
    })),
    islemler: s.gkk.islem ? a.islemler.map((x) => ({ ad: x, sonuc: islemler[x] ?? 'bakilmadi' })) : [],
    seriler: s.gkk.seri ? seriler : [],
  });
  const gkkKaydet = () => {
    const eksik = new Set(iskelet.flatMap((b, bi) => b.alanlar.flatMap((x, ai) => (x.zorunlu && (alanlar[anahtarOf(bi, ai)] ?? '').trim() === '' ? [anahtarOf(bi, ai)] : []))));
    eksikAlanlarYaz(eksik);
    if (eksik.size > 0) { bildir('hata', eksik.size === 1 ? 'Formdaki zorunlu alanı doldurun.' : `Formda ${String(eksik.size)} zorunlu alan boş.`); return; }
    if (olcumSatirlari.some((o) => !o.kart && o.ad.trim() === '' && (doluOlcum(o) || o.istenen.trim() !== ''))) { bildir('hata', 'Ölçümlerde karakteristik adı boş satır var.'); return; }
    if (olcumSatirlari.some((o) => olcumSinirHatasi(o) !== null)) { bildir('hata', 'Ölçümlerde sınırı hatalı satır var.'); return; }
    if (sonuc === null) { sonucEksikYaz(true); return; }
    if (miktarHatasi) { bildir('hata', miktarHatasi); return; }
    if (kararli && gerekceZorunlu && gerekce.trim() === '') { bildir('hata', 'Şartlı kabulde şart yazılır.'); return; }
    onayYaz(true);
  };
  const gkkGonder = () => {
    if (sonuc === null || !tek.al()) return;
    const kararGovdesi: KmGirisKararGovdesi | null = kararli
      ? { karar: sonuc === 'sartli' ? 'sartli_kabul' : 'red', ciddiyet, not: gerekce.trim() || null, ncrKimlik: yeniKimlik('ncr'),
        ...(sonuc === 'sartli' ? {} : yenisiAlani(k.iadeLotu, bindenMetin(hataliB), yenisi)) }
      : null;
    gkk.mutate({ kabul: bindenMetin(kabulB), hatali: bindenMetin(hataliB), not: gkkNotu.trim() || null, kontrol: sablon ? kontrolGovdesi(sablon) : null, karar: kararGovdesi });
  };
  const kararYazdir = () => {
    if (karar === '') { kararEksikYaz(true); return; }
    const n = gerekce.trim() || null;
    if (karar === 'sartli_kabul' && n === null) { bildir('hata', 'Şartlı kabulde şart yazılır.'); return; }
    if (!tek.al()) return;
    kararVer.mutate({ karar, ciddiyet, not: n, ncrKimlik: yeniKimlik('ncr'), ...(karar === 'red' ? yenisiAlani(k.iadeLotu, k.hataliMiktar ?? '0', yenisi) : {}) });
  };
  const ozet = sonuc === null ? '' : sonuc === 'kabul'
    ? `${lotMiktari} ${birim} kabul`
    : `${miktarMetni(bindenMetin(kabulB))} ${birim} kabul, ${miktarMetni(bindenMetin(hataliB))} ${birim} ${sonuc === 'sartli' ? 'şartlı kabul' : kararli ? 'ret (iade)' : 'hatalı, karar sonra'}`;
  const yenisiOzeti = kararli && sonuc !== 'sartli' && hataliGecerli ? yenisiAlani(k.iadeLotu, bindenMetin(hataliB), yenisi).yenisiBeklenir : undefined;
  const kayitliSonuc = gkkSonucu(k);
  let no = 0;
  const sira = () => { no += 1; return no; };
  const yazildi = (acik && (Object.keys(maddeler).length > 0 || Object.values(alanlar).some((x) => x.trim() !== '') || Object.values(kartOlcum).some(doluOlcum) || ekOlcum.length > 0
    || Object.keys(islemler).length > 0 || seriler.length > 0 || gkkNotu.trim() !== '' || secilen !== null || hataliGirdi !== null)) || gerekce.trim() !== '' || (!acik && k.durum === 'karar_bekliyor' && (karar !== '' || iadeYazili));
  const olcumAciklama = acik
    ? `${String(olcumSatirlari.length)} satır${olcumDisi > 0 ? `, ${String(olcumDisi)} uygun değil` : ''}. Kartın ölçüleri ve eklenen karakteristikler.`
    : olcumSatirlari.length === 0 ? 'Ölçüm girilmedi.' : `${String(olcumSatirlari.length)} ölçüm${olcumDisi > 0 ? `, ${String(olcumDisi)} uygun değil` : ''}.`;

  const eylemler = acik
    ? <Dugme tur={sonuc === 'ret' ? 'tehlike' : 'birincil'} simge="check" disabled={bekliyor || kilitli} yukleniyor={gkk.isPending} onClick={gkkKaydet}>GKK'yı kaydet</Dugme>
    : k.durum === 'karar_bekliyor' && !k.iadeKarari
      ? <Dugme tur={karar === 'red' ? 'tehlike' : 'birincil'} disabled={bekliyor || kilitli} yukleniyor={kararVer.isPending} onClick={kararYazdir}>Kararı yaz</Dugme>
      : k.durum === 'kapandi' && bitti !== undefined
        ? <Dugme tur="birincil" disabled={bekliyor} onClick={() => { void bitti({ ileti: `${k.gkkNo ?? k.malKabulNo}: girişi başkası bitirdi` }); }}>Sıradaki iş</Dugme>
        : null;
  const altMetin = !acik ? null : sonuc !== null ? `${ozet}.${kararli ? ' Uygunsuzluk kaydı açılır.' : ''}` : kalan > 0 ? `${String(kalan)} maddeye bakılmadı.` : olculmeyen > 0 ? `${String(olculmeyen)} ölçü girilmedi; sonucu siz seçin.` : 'Sonuç seçin.';
  const form = (
    <div className="tc-km-gkk-form">
      <div className="tc-km-gkk-form-ust">
        {!panelde && <Dugme tur="ikincil" simge="chev-left" onClick={kapat}>Listeye dön</Dugme>}
        {(!panelde || !acik) && <div className="tc-km-gkk-no" aria-label="GKK numarası">
          <small>GKK no</small>
          {k.gkkNo !== null
            ? <span className="tc-km-gkk-no-deger"><b className="tc-km-gkk-mono">{k.gkkNo}</b><Kopyala metin={k.gkkNo} etiket="GKK numarasını kopyala" /></span>
            : acik
              ? <span className="tc-km-gkk-hucre"><b>Kaydedince verilir</b><small>örnek {a.gkkNoBicimi}</small></span>
              : <b>Numarasız (eski kayıt)</b>}
        </div>}
        <div className="tc-km-gkk-kimlik">
          {/* 4588: ortak GKK formu; bekleyende boş (elle doldurulur), kayıttan sonra dolu. */}
          <a className="tc-dugme tc-dugme-ikincil tc-dugme-normal tc-km-gkk-etiket-dugme" href={gkkPdfAdresi(id, acik)} target="_blank" rel="noopener">
            <Simge ad="file" />{acik ? 'Boş form yazdır' : 'GKK formu (PDF)'}
          </a>
          <Rozet ton="bilgi">{GKK_TURU_ADI[k.gkkTuru]}</Rozet>
          <Rozet ton={DURUM_TONU[k.durum]}>{DURUM_ADI[k.durum]}</Rozet>
        </div>
      </div>

      <div className="tc-km-gkk-kagit">
        {!panelde && <header className="tc-km-gkk-kagit-ust">
          <h2 className="tc-km-gkk-kagit-baslik">Giriş Kalite Kontrol Formu</h2>
          <p className="tc-km-gkk-soluk">Mal kabul {k.malKabulNo} · {zamanKisa(k.zaman)}</p>
        </header>}

        <FormBolumu no={sira()} baslik="Giriş bilgileri">
          <dl className="tc-km-gkk-bilgi">
            <div className="tc-km-gkk-bilgi-genis"><dt>Malzeme</dt><dd><b className="tc-km-gkk-mono tc-km-gkk-kod">{k.malzemeKod ?? `#${String(k.malzemeId)}`}</b> {k.malzemeAd ?? YOK}</dd></div>
            <div><dt>Miktar</dt><dd>{lotMiktari} {birim}</dd></div>
            <div><dt>Lot</dt><dd className="tc-km-gkk-mono">{k.partiEtiketi ?? YOK}</dd></div>
            {k.iade !== true && <div><dt>Tedarikçi</dt><dd>{k.tedarikciAdi ?? YOK}</dd></div>}
            {k.iade !== true && <div><dt>Sipariş</dt><dd className="tc-km-gkk-mono">{k.siparisNo ?? YOK}</dd></div>}
            <Bilgi ad="Döküm no" deger={a.dokumNo} mono />
            <Bilgi ad="Tedarikçi parti no" deger={a.tedarikciPartiNo} mono />
            <Bilgi ad="Sertifika no" deger={a.sertifikaNo} mono />
            <div><dt>Sertifika</dt><dd>{k.sertifikaVar ? <Rozet ton="tamam">Eklenmiş</Rozet> : <Rozet ton="uyari">Eklenmemiş</Rozet>}</dd></div>
          </dl>
          {k.yenidenGiris && <Bant ton="uyari" rol="status">{k.yenidenGiris}</Bant>}
          {k.iadeBilgisi && <IadeBilgisi b={k.iadeBilgisi} birim={birim} />}
          <div className="tc-km-gkk-acilirlar">
            <TalepBolumu t={a.talep} siparissiz={k.siparisNo === null} iade={k.iade === true} />
            <KartBolumu a={a} parca={parca} />
          </div>
        </FormBolumu>

        <FormBolumu
          no={sira()} baslik="Kontrol listesi"
          aciklama={acik ? 'Her madde için Uygun, Uygun değil ya da Bakılmadı seçin.' : undefined}
        >
          {acik
            ? (
              <FormIzgara>
                <FormHucre genislik="yarim">
                  <Secim
                    etiket="Kontrol formu" value={sablon?.kod ?? ''} onChange={(e) => { sablonSec(e.target.value); }}
                    secenekler={sablonListesi.map((x) => ({ deger: x.kod, baslik: `${x.kod} ${x.ad} (rev ${x.rev})` }))}
                  />
                </FormHucre>
                <FormHucre genislik="yarim">
                  <p className="tc-km-gkk-soluk tc-km-gkk-hizali">
                    {sablon !== undefined && sablon.kod === varsayilan?.kod ? `${GKK_TURU_ADI[k.gkkTuru]} için varsayılan form. ` : ''}
                    Formlar Kalite Merkezi'nde Formlar sayfasında, Giriş kontrolü altında düzenlenir.
                  </p>
                </FormHucre>
              </FormIzgara>
            )
            : kayitli === null
              ? <p className="tc-km-gkk-soluk">Kontrol maddeleri girilmedi.</p>
              : <p><b className="tc-km-gkk-mono">{kayitli.sablon.kod}</b> rev {kayitli.sablon.rev || '00'} · {kayitli.sablon.ad}</p>}
          {acik && !k.sertifikaVar && !iade && <Bant ton="uyari" rol="note">Sertifika eklenmemiş; sertifika maddelerini ve sonucu kendiniz seçin.</Bant>}
          {topluKalan > 1 && <span><Dugme simge="check" onClick={kalaniUygun}>Kalan {topluKalan} maddeyi uygun işaretle</Dugme></span>}
          {bolumler.map((b, bi) => (
            <SablonBolumu
              key={`${String(bi)}-${b.baslik}`} b={b} kilitli={!acik}
              madde={(i, d) => { maddeYaz(d); maddelerYaz((x) => ({ ...x, [anahtarOf(bi, i)]: d })); }}
              alan={(i, d) => { alanlarYaz((x) => ({ ...x, [anahtarOf(bi, i)]: d })); }}
              eksik={(i) => eksikAlanlar.has(anahtarOf(bi, i)) && (alanlar[anahtarOf(bi, i)] ?? '').trim() === ''}
            />
          ))}
        </FormBolumu>

        <AcilirFormBolumu no={sira()} baslik="Ölçümler" aciklama={olcumAciklama} ilkAcik={acik ? (sablon?.gkk.olcu ?? false) : olcumSatirlari.length > 0}>
          <OlcumTablosu satirlar={olcumSatirlari} yaz={olcumYaz} ekle={olcumEkle} kilitli={!acik} sinir={OLCUM_SINIRI} />
        </AcilirFormBolumu>

        {bolumAcik('islem') && (
          <FormBolumu no={sira()} baslik="İşlemler" aciklama="Kartta yazılı operasyonların kontrolü.">
            <MaddeListesi
              anahtarlar={islemAdlari} baslikOf={(x) => x} bos="Kartta işlem (operasyon) yazılı değil."
              secim={islemSecimi} sec={(x, d) => { maddeYaz(d); islemlerYaz((y) => ({ ...y, [x]: d })); }} kilitli={!acik}
            />
          </FormBolumu>
        )}
        {bolumAcik('seri') && (
          <FormBolumu no={sira()} baslik={`Seri numaraları (${String(seriListesi.length)})`}>
            <SeriListesi seriler={seriListesi} yaz={serilerYaz} kilitli={!acik} />
          </FormBolumu>
        )}

        <FormBolumu no={sira()} baslik="Sonuç">
          {acik
            ? (
              <div className="tc-km-gkk-alanlar">
                <GrupluSecim
                  etiket="GKK sonucu" secili={sonuc} sec={(d) => { sonucYaz(d); sonucEksikYaz(false); }}
                  gruplar={[{ anahtar: 'sonuc', baslik: 'GKK sonucu', secenekler: iade ? IADE_SONUC_SECENEKLERI : SONUC_SECENEKLERI }]}
                />
                {sonucEksik && sonuc === null && <p className="tc-km-gkk-hata" role="alert">Sonuç seçin.</p>}
                {sonuc === 'kabul' && uygunDegil > 0 && (
                  <p className="tc-km-gkk-satir"><Rozet ton="uyari">Dikkat</Rozet> {String(uygunDegil)} madde uygun değil işaretli; yine de kabul yazılabilir.</p>
                )}
                {(sonuc === 'kismi' || sonuc === 'sartli') && (
                  <div className="tc-km-gkk-ikili">
                    <Girdi
                      etiket={sonuc === 'kismi' ? (iade || sonraKarar ? 'Hatalı' : 'Ret') : 'Şartlı'} inputMode="decimal" value={hataliMetni}
                      onChange={(e) => { hataliGirdiYaz(e.target.value); }} hata={miktarHatasi}
                    />
                    <div className="tc-km-gkk-hucre"><small>Kabul (kalan)</small><b>{Number.isNaN(kabulB) ? YOK : `${miktarMetni(bindenMetin(kabulB))} ${birim}`}</b></div>
                  </div>
                )}
                {sonuc === 'ret' && !iade && <p className="tc-km-gkk-soluk">Lotun tamamı ({lotMiktari} {birim}) ret; tedarikçiye iade çıkışı yazılır.</p>}
                {iade && (sonuc === 'ret' || sonuc === 'kismi') && <p className="tc-km-gkk-soluk">Hatalı adet karantinada kalır; kaydettikten sonra bu sayfada adet adet karar verilir.</p>}
                {sonuc === 'kismi' && !iade && (
                  <IsaretKutusu etiket="Hatalının kararını sonra ver (Karar bekleyen)" checked={sonraKarar} onChange={(e) => { sonraKararYaz(e.target.checked); }} />
                )}
                {kararli && sonuc !== 'sartli' && !miktarHatasi && <YenisiBeklenir lot={k.iadeLotu} hatali={bindenMetin(hataliB)} secili={yenisi} sec={yenisiYaz} />}
                {kararli && (
                  <FormIzgara>
                    <FormHucre genislik="orta">
                      <Secim etiket="Ciddiyet" value={ciddiyet} onChange={(e) => { ciddiyetYaz(e.target.value as Ciddiyet); }} secenekler={CIDDIYETLER.map((c) => ({ deger: c, baslik: c }))} />
                    </FormHucre>
                    <FormHucre genislik="tam">
                      <CokSatir
                        etiket={gerekceZorunlu ? 'Şart' : 'Gerekçe'} value={gerekce} maxLength={500} required={gerekceZorunlu}
                        onChange={(e) => { gerekceYaz(e.target.value); }}
                      />
                      <p className="tc-km-gkk-soluk">Hatalı kısım için aynı işlemde NCR açılır.</p>
                    </FormHucre>
                  </FormIzgara>
                )}
                <CokSatir etiket="GKK notu" value={gkkNotu} maxLength={500} onChange={(e) => { gkkNotuYaz(e.target.value); }} />
              </div>
            )
            : (
              <dl className="tc-km-gkk-bilgi">
                <div><dt>Sonuç</dt><dd>{kayitliSonuc === null ? <Rozet ton="hata">Karar bekliyor</Rozet> : <Rozet ton={SONUC_TONU[kayitliSonuc]}>{SONUC_ADI[kayitliSonuc]}</Rozet>}</dd></div>
                <div><dt>{iade ? 'İlk kontrolde sağlam' : 'Kabul'}</dt><dd>{miktarMetni(k.kabulMiktar)} {birim}</dd></div>
                <div><dt>{iade ? 'İlk kontrolde hatalı' : 'Hatalı'}</dt><dd>{miktarMetni(k.hataliMiktar)} {birim}</dd></div>
                <div><dt>GKK</dt><dd>{k.gkkKisiAd ?? YOK}, {zamanKisa(k.gkkZaman)}</dd></div>
                {k.karar === null && k.not && <div><dt>Not</dt><dd>{k.not}</dd></div>}
              </dl>
            )}
          {k.durum === 'kapandi' && (
            <div className="tc-km-gkk-etiket">
              <div className="tc-km-gkk-eylem"><LotEtiketiDugmesi partiId={k.partiId} lotNo={k.partiEtiketi} /></div>
            </div>
          )}
          {k.durum === 'karar_bekliyor' && <p className="tc-km-gkk-soluk">Etiket, hatalı lot için kalite kararı verilince basılır.</p>}
        </FormBolumu>

        {k.iadeKarari && k.iadeKarari.satirlar.length > 0 && (
          <FormBolumu no={sira()} baslik={k.durum === 'kapandi' ? 'Kalite kararı' : 'Verilen kararlar'} aciklama={k.ncrNo === null ? undefined : `Uygunsuzluk ${k.ncrNo}`}>
            <IadeKararlari iade={k.iadeKarari} birim={k.birim ?? 'adet'} />
          </FormBolumu>
        )}
        {k.durum === 'karar_bekliyor' && k.iadeKarari && <IadeKarari k={k} iade={k.iadeKarari} gonder={gonder} yazildi={bitir} hata={hata} ilkNo={sira} yazili={iadeYaziliYaz} />}

        {k.durum === 'karar_bekliyor' && !k.iadeKarari && (
          <FormBolumu no={sira()} baslik="Hatalı için kalite kararı" aciklama={`${miktarMetni(k.hataliMiktar)} ${birim} hatalı. Karar geri alınamaz; aynı işlemde NCR açılır.`}>
            <FormIzgara>
              <FormHucre genislik="orta">
                <Secim
                  etiket="Karar" value={karar} required bosSecenek="Seçiniz" hata={kararEksik && karar === '' ? 'Karar seçin.' : undefined}
                  onChange={(e) => { kararYaz(e.target.value as Karar | ''); }} secenekler={kararSecenekleri(k)}
                />
              </FormHucre>
              <FormHucre genislik="orta">
                <Secim etiket="Ciddiyet" value={ciddiyet} onChange={(e) => { ciddiyetYaz(e.target.value as Ciddiyet); }} secenekler={CIDDIYETLER.map((c) => ({ deger: c, baslik: c }))} />
              </FormHucre>
              <FormHucre genislik="tam">
                <CokSatir
                  etiket={karar === 'sartli_kabul' ? 'Şart' : 'Gerekçe'} value={gerekce} maxLength={500} required={karar === 'sartli_kabul'}
                  onChange={(e) => { gerekceYaz(e.target.value); }}
                />
              </FormHucre>
            </FormIzgara>
            {karar === 'red' && <p className="tc-km-gkk-soluk">{k.siparisNo === null ? 'Red, hatalı miktarı malı getirene iade çıkışıyla stoktan düşer.' : 'Red, hatalı miktarı tedarikçiye iade çıkışıyla stoktan düşer.'}</p>}
            {karar === 'red' && <YenisiBeklenir lot={k.iadeLotu} hatali={k.hataliMiktar ?? '0'} secili={yenisi} sec={yenisiYaz} />}
            {!panelde && <FormEylemleri>{eylemler}</FormEylemleri>}
          </FormBolumu>
        )}

        {k.durum === 'kapandi' && k.karar !== null && !(k.iadeKarari && k.iadeKarari.satirlar.length > 0) && (
          <FormBolumu no={sira()} baslik="Kalite kararı">
            <dl className="tc-km-gkk-bilgi">
              <div><dt>Karar</dt><dd>{KARAR_ADI[k.karar]}</dd></div>
              {k.yenisiBeklenir != null && <div><dt>Yenisi</dt><dd>{k.yenisiBeklenir ? 'Beklenir' : 'Beklenmez'}</dd></div>}
              <div><dt>NCR</dt><dd className="tc-km-gkk-mono">{k.ncrNo ?? YOK}</dd></div>
              <div><dt>Veren</dt><dd>{k.kararKisiAd ?? YOK}, {zamanKisa(k.kararZaman)}</dd></div>
              {k.not && <div><dt>{k.karar === 'sartli_kabul' ? 'Şart' : 'Gerekçe'}</dt><dd>{k.not}</dd></div>}
            </dl>
          </FormBolumu>
        )}

        {acik && !panelde && (
          <FormEylemleri>
            <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>
            {eylemler}
          </FormEylemleri>
        )}
      </div>

      <OnayPenceresi
        acik={onay} baslik="GKK'yı kaydet" onayMetni="Kaydet" yukleniyor={gkk.isPending}
        onayla={gkkGonder} vazgec={() => { onayYaz(false); }}
      >
        <p>
          {k.malKabulNo}, lot {k.partiEtiketi ?? YOK}: {sonuc === null ? '' : iade ? IADE_SONUC_SECENEKLERI.find((x) => x.deger === sonuc)?.baslik : SONUC_ADI[sonuc]}. {ozet}.
          {kararli ? ' NCR açılır.' : ''}{yenisiOzeti === undefined ? '' : yenisiOzeti ? ' Siparişte yenisi beklenir.' : ' Siparişte yenisi beklenmez.'} GKK numarası kayıtta verilir; GKK bir kez yazılır, geri alınmaz.
        </p>
      </OnayPenceresi>
    </div>
  );
  return panelde
    ? <GkkPenceresi baslik={`Giriş kontrolü · ${k.malKabulNo}`} yazildi={yazildi} bekliyor={bekliyor} kapat={kapat} metin={altMetin} eylemler={eylemler}>{form}</GkkPenceresi>
    : form;
}

function GkkPenceresi({ baslik, yazildi, bekliyor, kapat, metin, eylemler, children }: {
  baslik: string; yazildi: boolean; bekliyor: boolean; kapat: () => void; metin: string | null; eylemler: ReactNode; children: ReactNode;
}) {
  const cikis = useKapatmaSorusu(yazildi, kapat);
  return (
    <>
      <Pencere
        acik tur="yan" baslik={baslik} kapat={() => { if (!bekliyor) cikis.kapat(); }} yaziSorusu={false}
        alt={<>{metin !== null && <p className="tc-km1-panel-alt-metin" role="status">{metin}</p>}{eylemler ?? <Dugme onClick={cikis.kapat}>Kapat</Dugme>}</>}
      >
        <div className="tc-km1-panel"><SonIs yazildi={yazildi} />{children}</div>
      </Pencere>
      {cikis.soru}
    </>
  );
}
