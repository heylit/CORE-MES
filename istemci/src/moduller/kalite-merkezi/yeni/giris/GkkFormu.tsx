import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { KmGirisCevabi, KmGirisGkkGovdesi, KmGirisKararGovdesi, KmGirisKaydi, KmGkkKontrolu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { etiketMerkeziAdresi } from '#paylasilan/etiket-sabitleri.ts';
import { adetMi, miktarBasliklari } from '#paylasilan/gkk-kunyesi.ts';
import { gkkIskeleti, gkkSablonlari, varsayilanGkkSablonu, type GkkSablonu } from '#paylasilan/gkk-sablonlari.ts';
import { Bant, CokSatir, DurumKutusu, Dugme, Girdi, IsaretKutusu, OnayPenceresi, Rozet, Secim, Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import type { VarsayilanAql } from '../aql.ts';
import { YOK, trd, zamanKisa } from '../bicim.ts';
import { useAcilisKilidi, useTekYazim, type PanelAkisi } from '../is-akisi.tsx';
import { useKararEtiketi } from '../karar-etiketi.tsx';
import { bugun } from '../kurallar.ts';
import { yeniKimlik } from '../veri.ts';
import { GIRIS_ANAHTARI } from '../bugun/GirisKarari.tsx';
import type { Cihaz, Sablon } from '../tipler.ts';
import { dogrulamaGovdesi, dogrulamaHalleri, dogrulamaHatasi, ilkDogrulama, kayittanDogrulama, type DogrulamaGirdisi } from './dogrulama.ts';
import { GelenMalzeme, GkkKimligi } from './GelenMalzeme.tsx';
import { GkkOlcumTablosu, NumuneAlani, numuneGovdesi, numuneHatasi, olcumAletleri, type GkkOlcumSatiri, type Numune } from './GkkOlcumleri.tsx';
import { GkkBolumu, GkkPenceresi, type GkkBolumOzeti } from './GkkPenceresi.tsx';
import { IadeKararlari, IadeKarari } from './IadeKarari.tsx';
import { LotEtiketiDugmesi } from './LotEtiketiDugmesi.tsx';
import type { MaddeSonucu } from './Ikili.tsx';
import { MaddeListesi, SablonBolumu, SeriListesi, olcumSonucu, type GorunenBolum, type Seri } from './KontrolBolumleri.tsx';
import { SahteParca } from './SahteParca.tsx';
import { YenisiBeklenir, yenisiAlani } from './YenisiBeklenir.tsx';
import { GIRIS_KAYITLARI_ANAHTARI, GKK_TURU_ADI, KARAR_ADI, SONUC_ADI, girisKaydiAnahtari, gkkSonucu, miktarMetni, olcumSinirHatasi, sonucMetni, type GkkSonucu } from './ortak.ts';
import './giris.css';
import './gkk-formu.css';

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
  { deger: 'kabul', baslik: 'Kabul', alt: 'Lotun tamamı serbest' },
  { deger: 'kismi', baslik: 'Kısmi kabul', alt: 'Bir kısmı ret' },
  { deger: 'sartli', baslik: 'Şartlı kabul', alt: 'Şartla kullanılır' },
  { deger: 'ret', baslik: 'Ret', alt: 'Lotun tamamı iade' },
] as const;
const IADE_SONUC_SECENEKLERI = [
  { deger: 'kabul', baslik: 'Sağlam', alt: 'Tamamı serbest stoğa' },
  { deger: 'kismi', baslik: 'Bir kısmı hatalı', alt: 'Hatalı karar bekler' },
  { deger: 'ret', baslik: 'Tamamı hatalı', alt: 'Tamamı karar bekler' },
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
  cihazlar: readonly Cihaz[];
  aql: VarsayilanAql;
  kapat: () => void;
  // Kalite işleri'nden açılınca iş bitince sıradakine geçilir.
  bitti?: PanelAkisi['bitti'];
}

// 3117, 3118: GKK mal kabul satırına bağlı tam formdur. Kontrol listesi Formlar'daki GKK şablonundan gelir (kartın türünün
// varsayılanı, kayıttan önce başkası seçilebilir); kayıt şablonun o anki halini saklar. Sonuç (Kabul,
// Kısmi kabul, Şartlı kabul, Ret) miktar ve hatalının kararı olarak tek istekte yazılır; karar sonraya bırakılırsa hatalı Karar
// bekleyen'e düşer. Numara kayıtta verilir. Kapanan kayıt aynı formda salt okunur açılır. Başkası önce yazdıysa (409) form yenilenir.
export function GkkFormu({ id, sablonlar, cihazlar, aql, kapat, bitti }: Ozellikler) {
  const kilitli = useAcilisKilidi();
  const tek = useTekYazim();
  const oturum = useOturum().data;
  const etiketBasar = (oturum?.islemler ?? []).includes('sayfa.etiket-merkezi');
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const etiket = useKararEtiketi();
  const [etiketBasildi, etiketBasildiYaz] = useState(false);
  const anahtar = girisKaydiAnahtari(id);
  const kayit = useQuery({ queryKey: anahtar, queryFn: () => api.get<KmGirisCevabi>(`/kalite-merkezi/giris/${String(id)}`) });
  const sablonListesi = useMemo(() => gkkSablonlari(sablonlar as readonly Record<string, unknown>[]), [sablonlar]);
  const [sablonKodu, sablonKoduYaz] = useState<string | null>(null);
  const [maddeler, maddelerYaz] = useState<Record<string, MaddeSonucu>>({});
  const [alanlar, alanlarYaz] = useState<Record<string, string>>({});
  const [eksikAlanlar, eksikAlanlarYaz] = useState<ReadonlySet<string>>(new Set());
  const [kartOlcum, kartOlcumYaz] = useState<Record<string, GkkOlcumSatiri>>({});
  const [ekOlcum, ekOlcumYaz] = useState<GkkOlcumSatiri[]>([]);
  const [olcumAcildi, olcumAcildiYaz] = useState(false);
  const [numuneYazilan, numuneYaz] = useState<Numune | null>(null);
  const aletler = useMemo(() => olcumAletleri(cihazlar), [cihazlar]);
  // null: kişi bölüme dokunmadı; son kabul edilen kontrolün sınırları gösterilir.
  const [dogrulamaYazilan, dogrulamaYaz] = useState<DogrulamaGirdisi | null>(null);
  const [dogrulamaEklendi, dogrulamaEklendiYaz] = useState(false);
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
    if (bitti === undefined || (c.kayit.iadeKarari && c.kayit.durum === 'karar_bekliyor')) { bildir('tamam', ileti); etiketBasildiYaz(false); etiket.bildirimle(c.etiketler, () => { etiketBasildiYaz(true); }); cevapla(c); return; }
    void istemci.invalidateQueries({ queryKey: anahtar, refetchType: 'none' });
    void istemci.invalidateQueries({ queryKey: GIRIS_KAYITLARI_ANAHTARI });
    const basilan = etiket.panele(c.etiketler);
    await bitti({ ileti, ...basilan, ...(basilan.dugme === undefined && c.kayit.durum === 'kapandi' && etiketBasar ? { ek: { metin: 'Etiketi bas', simge: 'printer' as const, yol: etiketMerkeziAdresi('lot', [c.kayit.partiId]) } } : {}) });
  };
  const cevapla = (c: KmGirisCevabi) => { istemci.setQueryData<KmGirisCevabi>(anahtar, c); yenile(); };
  const hata = (h: unknown, varsayilan: string) => {
    if (h instanceof ApiHatasi && h.durum === 409) {
      const ileti = hataIletisi(h, 'Bu GKK az önce yazıldı; form yenilendi.'), onceki = kayit.data?.kayit.durum;
      // Kaydı başkası ilerlettiyse form onun kaydıyla açılır; şablonu değişen açık formda yazılanlar durur.
      void istemci.invalidateQueries({ queryKey: anahtar }).then(() => {
        const silindi = istemci.getQueryData<KmGirisCevabi>(anahtar)?.kayit.durum !== onceki;
        if (silindi) { gerekceYaz(''); kararYaz(''); }
        bildir('hata', silindi ? `${ileti} Yazdıklarınız silindi, form kayıttaki haliyle açıldı.` : ileti);
      });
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
    return <GkkPenceresi baslik="Giriş kontrolü" yazildi={false} bekliyor={false} kapat={kapat}>{durum}</GkkPenceresi>;
  }
  const { kayit: k, ayrinti: a } = kayit.data;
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
  const kartSatiri = (o: { ad: string; deger: string }): GkkOlcumSatiri => kartOlcum[`k:${o.ad}`]
    ?? { anahtar: `k:${o.ad}`, ad: o.ad, istenen: o.deger, alt: '', ust: '', olculen: '', sonuc: 'bakilmadi', kart: true, alet: null };
  const olcumSatirlari: GkkOlcumSatiri[] = acik
    ? [...a.olculer.map(kartSatiri), ...ekOlcum]
    : (kayitli?.olcumler ?? []).map((o, i) => ({
      anahtar: String(i), ad: o.ad, istenen: o.istenen ?? '', alt: o.alt ?? '', ust: o.ust ?? '', olculen: o.olculen ?? '', sonuc: o.sonuc ?? null, kart: false, alet: o.alet ?? null,
    }));
  const olcumYaz = (l: GkkOlcumSatiri[]) => {
    kartOlcumYaz(Object.fromEntries(l.filter((x) => x.kart).map((x) => [x.anahtar, x])));
    ekOlcumYaz(l.filter((x) => !x.kart));
  };
  const olcumEkle = () => {
    ekOlcumYaz((l) => [...l, { anahtar: `e:${String(Date.now())}:${String(l.length)}`, ad: '', istenen: '', alt: '', ust: '', olculen: '', sonuc: 'bakilmadi', kart: false, alet: null }]);
  };
  const doluOlcum = (o: GkkOlcumSatiri) => [o.alt, o.ust, o.olculen].some((x) => x.trim() !== '') || o.alet !== null || o.sonuc !== 'bakilmadi';
  // Kart ölçüleri şablon ölçü istiyorsa ya da biri girildiyse kayda gider; eklenen satır adıyla gider.
  const yazilacakOlcumler = (s: GkkSablonu | undefined): GkkOlcumSatiri[] => {
    const kartlar = olcumSatirlari.filter((o) => o.kart);
    return [...(s?.gkk.olcu || kartlar.some(doluOlcum) ? kartlar : []), ...olcumSatirlari.filter((o) => !o.kart && o.ad.trim() !== '')];
  };
  const olcumDisi = olcumSatirlari.filter((o) => olcumSonucu(o) === 'uygun_degil').length;
  // Sahte parça kontrolü hammaddede gelir, öteki türlerde istenirse eklenir; boş bırakılan alan eksik sayılmaz.
  const dogrulamaGorunur = acik ? k.gkkTuru === 'hammadde' || dogrulamaEklendi : kayitli?.dogrulama != null;
  const dogrulama = acik ? dogrulamaYazilan ?? ilkDogrulama(a) : null;
  const kayitliDogrulama = kayitli?.dogrulama ? kayittanDogrulama(kayitli.dogrulama) : null;
  const dogrulamaHali = dogrulama ? dogrulamaHalleri(dogrulama) : kayitliDogrulama?.h;
  const dogrulamaSonuclari = dogrulamaGorunur && dogrulamaHali ? Object.values(dogrulamaHali).filter((x) => !x.istenmez).map((x) => x.sonuc) : [];
  const dogrulamaKalan = acik ? dogrulamaSonuclari.filter((x) => x === 'bakilmadi').length : 0;
  const dogrulamaDegil = dogrulamaSonuclari.filter((x) => x === 'uygun_degil').length;
  const maddeDegil = bolumler.reduce((t, b) => t + b.maddeler.filter((m) => m.sonuc === 'uygun_degil').length, 0);
  const islemDegil = Object.values(islemSecimi).filter((d) => d === 'uygun_degil').length;
  const uygunDegil = maddeDegil + islemDegil + olcumDisi + dogrulamaDegil;
  const maddeSonuclari = acik ? bolumler.flatMap((b) => b.maddeler.map((m) => m.sonuc)) : [];
  const islemSonuclari = acik && sablon?.gkk.islem ? a.islemler.map((x) => islemler[x] ?? 'bakilmadi') : [];
  const bakilacak = [...maddeSonuclari, ...islemSonuclari];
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
  const kabulOnerilir = acik && !iade && k.sertifikaVar && bakilacak.length > 0 && kalan === 0 && olculmeyen === 0 && dogrulamaKalan === 0 && uygunDegil === 0 && hataliSeri === 0;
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
  const basliklar = miktarBasliklari(k.birim);
  const planAdedi = adetMi(k.birim) && Number.isInteger(lot / 1000) && lot >= 2000 ? lot / 1000 : null;
  const numune: Numune = numuneYazilan ?? { seviye: aql.seviye, aql: aql.mj, olculen: '' };
  const olcumGorunur = !acik || (sablon?.gkk.olcu ?? false) || olcumAcildi;

  const kontrolGovdesi = (s: GkkSablonu): KmGkkKontrolu => {
    const plan = numuneYazilan !== null || olcumSatirlari.some(doluOlcum) ? numuneGovdesi(planAdedi, numune) : null;
    const d = dogrulamaGorunur && dogrulama ? dogrulamaGovdesi(dogrulama) : null;
    return {
      sablon: { kod: s.kod, rev: s.rev, ad: s.ad },
      bolumler: bolumler.map((b) => ({ baslik: b.baslik, maddeler: b.maddeler, alanlar: b.alanlar.map((x) => ({ etiket: x.etiket, deger: x.deger.trim() })) })),
      olcumler: yazilacakOlcumler(s).map((o) => ({
        ad: o.ad.trim(), istenen: metinYa(o.istenen), olculen: metinYa(o.olculen), alt: metinYa(o.alt), ust: metinYa(o.ust), sonuc: olcumSonucu(o) ?? 'bakilmadi', ...(o.alet ? { alet: o.alet } : {}),
      })),
      ...(plan ? { numunePlani: plan } : {}), ...(d ? { dogrulama: d } : {}),
      islemler: s.gkk.islem ? a.islemler.map((x) => ({ ad: x, sonuc: islemler[x] ?? 'bakilmadi' })) : [],
      seriler: s.gkk.seri ? seriler : [],
    };
  };
  const gkkKaydet = () => {
    const eksik = new Set(iskelet.flatMap((b, bi) => b.alanlar.flatMap((x, ai) => (x.zorunlu && (alanlar[anahtarOf(bi, ai)] ?? '').trim() === '' ? [anahtarOf(bi, ai)] : []))));
    eksikAlanlarYaz(eksik);
    if (eksik.size > 0) { bildir('hata', eksik.size === 1 ? 'Formdaki zorunlu alanı doldurun.' : `Formda ${String(eksik.size)} zorunlu alan boş.`); return; }
    if (olcumSatirlari.some((o) => !o.kart && o.ad.trim() === '' && (doluOlcum(o) || o.istenen.trim() !== ''))) { bildir('hata', 'Ölçümlerde özellik adı boş satır var.'); return; }
    if (olcumSatirlari.some((o) => olcumSinirHatasi(o) !== null)) { bildir('hata', 'Ölçümlerde sınırı hatalı satır var.'); return; }
    if (numuneHatasi(numune)) { bildir('hata', 'Ölçülen adet tam sayı olmalı.'); return; }
    const dHatasi = dogrulamaGorunur && dogrulama ? dogrulamaHatasi(dogrulama) : null;
    if (dHatasi !== null) { bildir('hata', dHatasi); return; }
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
  const yazildi = (acik && (Object.keys(maddeler).length > 0 || Object.values(alanlar).some((x) => x.trim() !== '') || Object.values(kartOlcum).some(doluOlcum) || ekOlcum.length > 0
    || Object.keys(islemler).length > 0 || seriler.length > 0 || numuneYazilan !== null || dogrulamaYazilan !== null || gkkNotu.trim() !== '' || secilen !== null || hataliGirdi !== null)) || gerekce.trim() !== '' || (!acik && k.durum === 'karar_bekliyor' && (karar !== '' || iadeYazili));
  const eylemler = acik
    ? <Dugme tur={sonuc === 'ret' ? 'tehlike' : 'birincil'} simge="check" disabled={bekliyor || kilitli} yukleniyor={gkk.isPending} onClick={gkkKaydet}>GKK'yı kaydet</Dugme>
    : k.durum === 'karar_bekliyor' && !k.iadeKarari
      ? <Dugme tur={karar === 'red' ? 'tehlike' : 'birincil'} disabled={bekliyor || kilitli} yukleniyor={kararVer.isPending} onClick={kararYazdir}>Kararı yaz</Dugme>
      : k.durum === 'kapandi' && bitti !== undefined
        ? <Dugme tur="birincil" disabled={bekliyor} onClick={() => { void bitti({ ileti: `${k.gkkNo ?? k.malKabulNo}: girişi başkası bitirdi` }); }}>Sıradaki iş</Dugme>
        : null;
  const verilenKararlar = k.iadeKarari && k.iadeKarari.satirlar.length > 0 ? k.iadeKarari : null;
  const iadeKarari = k.durum === 'karar_bekliyor' && k.iadeKarari ? k.iadeKarari : null;
  const kararIstenir = k.durum === 'karar_bekliyor' && !k.iadeKarari;
  const kararVerildi = k.durum === 'kapandi' && k.karar !== null && verilenKararlar === null;
  const verilenBasligi = k.durum === 'kapandi' ? 'Kalite kararı' : 'Verilen kararlar';
  const bolumOzetleri: GkkBolumOzeti[] = [
    { ad: 'Gelen malzeme' },
    { ad: 'Belge ve gözle kontrol', kalan: maddeSonuclari.filter((x) => x === 'bakilmadi').length, degil: maddeDegil },
    { ad: 'Ölçümler', kalan: olculmeyen + islemSonuclari.filter((x) => x === 'bakilmadi').length, degil: olcumDisi + islemDegil + (acik ? hataliSeri : seriListesi.filter((x) => x.hatali).length) },
    ...(dogrulamaGorunur ? [{ ad: 'Sahte parça kontrolü', kalan: dogrulamaKalan, degil: dogrulamaDegil }] : []),
    { ad: 'Sonuç', tamam: !acik || sonuc !== null },
    ...(verilenKararlar ? [{ ad: verilenBasligi }] : []),
    ...(kararIstenir || (iadeKarari && Number(iadeKarari.bekleyen) > 0) ? [{ ad: 'Hatalı için kalite kararı', tamam: false }] : []),
    ...(iadeKarari && Number(iadeKarari.yenidenIslenen) > 0 ? [{ ad: 'Yeniden kontrol', tamam: false }] : []),
    ...(kararVerildi ? [{ ad: 'Kalite kararı' }] : []),
  ];
  const noOf = (ad: string): number => bolumOzetleri.findIndex((b) => b.ad === ad) + 1;
  const toplamKalan = kalan + olculmeyen + dogrulamaKalan;
  const altMetin = !acik ? null : sonuc !== null ? `${ozet}.${kararli ? ' Uygunsuzluk kaydı açılır.' : ''}`
    : toplamKalan > 0 ? `${String(toplamKalan)} kontrole bakılmadı; sonucu siz seçin.` : 'Sonuç seçin.';
  const ilerleme = !acik ? null : toplamKalan > 0 ? `${String(toplamKalan)} kontrol kaldı` : uygunDegil > 0 ? `${String(uygunDegil)} uygun değil` : 'Bütün kontroller yapıldı';
  const adetHucresi = (baslik: string, deger: string) => <div className="tc-km-gf-adet"><small>{baslik}</small><b>{deger}</b></div>;
  const birimli = (b: number): string => (Number.isNaN(b) ? YOK : `${miktarMetni(bindenMetin(b))} ${birim}`.trim());
  const uygunsuzAdi = sonuc === 'sartli' ? (adetMi(k.birim) ? 'Şartlı adet' : 'Şartlı miktar') : basliklar.uygunsuz;
  const ciddiyetSecimi = <Secim etiket="Ciddiyet" value={ciddiyet} onChange={(e) => { ciddiyetYaz(e.target.value as Ciddiyet); }} secenekler={CIDDIYETLER.map((c) => ({ deger: c, baslik: c }))} />;

  return (
    <GkkPenceresi
      baslik={`Giriş kontrolü · ${k.malKabulNo}`} altBaslik={[`${k.malzemeKod ?? ''} ${k.malzemeAd ?? ''}`.trim(), `${lotMiktari} ${birim}`.trim(), k.tedarikciAdi].filter(Boolean).join(' · ')}
      yazildi={yazildi} bekliyor={bekliyor} kapat={kapat} metin={altMetin} eylemler={eylemler} bolumler={bolumOzetleri} ozet={ilerleme}
      belge={(
        // 4588: bekleyende boş (elle doldurulur), kayıttan sonra dolu.
        <a className="tc-dugme tc-dugme-ikincil tc-dugme-normal tc-km-gkk-etiket-dugme" href={gkkPdfAdresi(id, acik)} target="_blank" rel="noopener">
          <Simge ad={acik ? 'printer' : 'file'} />{acik ? 'Boş form' : 'GKK formu (PDF)'}
        </a>
      )}
    >
      <GkkBolumu no={noOf('Gelen malzeme')} baslik="Gelen malzeme" arac={<GkkKimligi c={kayit.data} />}><GelenMalzeme c={kayit.data} /></GkkBolumu>

      <GkkBolumu
        no={noOf('Belge ve gözle kontrol')} baslik="Belge ve gözle kontrol"
        arac={topluKalan > 1 && <Dugme tur="ikincil" simge="check" onClick={kalaniUygun}>Kalanı uygun</Dugme>}
      >
        {acik
          ? (
            <div className="tc-km-gf-sablon">
              <Secim
                etiket="Kontrol formu" value={sablon?.kod ?? ''} onChange={(e) => { sablonSec(e.target.value); }}
                secenekler={sablonListesi.map((x) => ({ deger: x.kod, baslik: `${x.kod} ${x.ad} (rev ${x.rev})` }))}
              />
              {sablon !== undefined && sablon.kod === varsayilan?.kod && <p className="tc-km-gkk-soluk">{GKK_TURU_ADI[k.gkkTuru]} için varsayılan form; Formlar sayfasında düzenlenir.</p>}
            </div>
          )
          : kayitli === null
            ? <p className="tc-km-gkk-soluk">Kontrol maddeleri girilmedi.</p>
            : <p className="tc-km-gkk-soluk"><b className="tc-km-gkk-mono">{kayitli.sablon.kod}</b> rev {kayitli.sablon.rev || '00'} · {kayitli.sablon.ad}</p>}
        {acik && !k.sertifikaVar && !iade && <Bant ton="uyari" rol="note">Sertifika eklenmemiş; sertifika maddelerini ve sonucu kendiniz seçin.</Bant>}
        <div className="tc-km-gf-maddeler">
          {bolumler.map((b, bi) => (
            <SablonBolumu
              key={`${String(bi)}-${b.baslik}`} b={b} kilitli={!acik}
              madde={(i, d) => { maddeYaz(d); maddelerYaz((x) => ({ ...x, [anahtarOf(bi, i)]: d })); }}
              alan={(i, d) => { alanlarYaz((x) => ({ ...x, [anahtarOf(bi, i)]: d })); }}
              eksik={(i) => eksikAlanlar.has(anahtarOf(bi, i)) && (alanlar[anahtarOf(bi, i)] ?? '').trim() === ''}
            />
          ))}
        </div>
      </GkkBolumu>

      <GkkBolumu no={noOf('Ölçümler')} baslik="Ölçümler">
        {olcumGorunur
          ? (
            <>
              <NumuneAlani adet={planAdedi} n={numune} yaz={numuneYaz} kayitli={acik ? undefined : kayitli?.numunePlani ?? null} />
              <GkkOlcumTablosu satirlar={olcumSatirlari} yaz={olcumYaz} ekle={olcumEkle} kilitli={!acik} sinir={OLCUM_SINIRI} aletler={aletler} />
            </>
          )
          : (
            <div className="tc-km-gkk-satir">
              <span className="tc-km-gkk-soluk">Bu formda ölçü istenmez.</span>
              <Dugme tur="ikincil" simge="plus" onClick={() => { olcumAcildiYaz(true); if (a.olculer.length === 0) olcumEkle(); }}>Ölçü ekle</Dugme>
            </div>
          )}
        {bolumAcik('islem') && (
          <section aria-label="İşlemler">
            <h4>İşlemler</h4>
            <MaddeListesi
              anahtarlar={islemAdlari} baslikOf={(x) => x} bos="Kartta işlem (operasyon) yazılı değil."
              secim={islemSecimi} sec={(x, d) => { maddeYaz(d); islemlerYaz((y) => ({ ...y, [x]: d })); }} kilitli={!acik}
            />
          </section>
        )}
        {bolumAcik('seri') && (
          <section aria-label="Seri numaraları">
            <h4>Seri numaraları ({String(seriListesi.length)})</h4>
            <SeriListesi seriler={seriListesi} yaz={serilerYaz} kilitli={!acik} />
          </section>
        )}
        {acik && !dogrulamaGorunur && <div><Dugme tur="ikincil" simge="plus" onClick={() => { dogrulamaEklendiYaz(true); }}>Sahte parça kontrolü ekle</Dugme></div>}
      </GkkBolumu>

      {dogrulamaGorunur && dogrulamaHali && (
        <GkkBolumu no={noOf('Sahte parça kontrolü')} baslik="Sahte parça kontrolü">
          <SahteParca
            d={dogrulama ?? kayitliDogrulama!.d} h={dogrulamaHali} yaz={dogrulamaYaz} kilitli={!acik} sertifikaNo={a.sertifikaNo}
            sinirKaynagi={acik && a.sonSinirlar ? a.sonSinirlar.gkkNo ?? 'önceki GKK' : null}
          />
        </GkkBolumu>
      )}

      <GkkBolumu no={noOf('Sonuç')} baslik="Sonuç">
        {acik
          ? (
            <>
              <div className="tc-km-gf-sonuclar" role="group" aria-label="GKK sonucu">
                {(iade ? IADE_SONUC_SECENEKLERI : SONUC_SECENEKLERI).map((s) => (
                  <button key={s.deger} type="button" data-sonuc={s.deger} aria-pressed={sonuc === s.deger} onClick={() => { sonucYaz(s.deger); sonucEksikYaz(false); }}><b>{s.baslik}</b><small>{s.alt}</small></button>
                ))}
              </div>
              {sonucEksik && sonuc === null && <p className="tc-km-gkk-hata" role="alert">Sonuç seçin.</p>}
              {sonuc === 'kabul' && uygunDegil > 0 && <Bant ton="uyari" rol="status">{String(uygunDegil)} madde uygun değil işaretli; yine de kabul yazılabilir.</Bant>}
              <div className="tc-km-gf-adetler">
                {adetHucresi(basliklar.gelen, birimli(lot))}
                {adetHucresi(basliklar.uygun, sonuc === null || miktarHatasi ? YOK : birimli(kabulB))}
                {sonuc === 'kismi' || sonuc === 'sartli'
                  ? <Girdi etiket={uygunsuzAdi} inputMode="decimal" required value={hataliMetni} onChange={(e) => { hataliGirdiYaz(e.target.value); }} hata={miktarHatasi} />
                  : adetHucresi(basliklar.uygunsuz, sonuc === null ? YOK : birimli(hataliB))}
                {adetHucresi('GKK yapan', oturum?.ad ?? YOK)}
                {adetHucresi('Tarih', trd(bugun()))}
              </div>
              {sonuc === 'ret' && !iade && <p className="tc-km-gkk-soluk">Lotun tamamı ({lotMiktari} {birim}) ret; tedarikçiye iade çıkışı yazılır.</p>}
              {iade && (sonuc === 'ret' || sonuc === 'kismi') && <p className="tc-km-gkk-soluk">Hatalı adet karantinada kalır; kaydettikten sonra bu sayfada adet adet karar verilir.</p>}
              {sonuc === 'kismi' && !iade && (
                <IsaretKutusu etiket="Hatalının kararını sonra ver (Karar bekleyen)" checked={sonraKarar} onChange={(e) => { sonraKararYaz(e.target.checked); }} />
              )}
              {kararli && sonuc !== 'sartli' && !miktarHatasi && <YenisiBeklenir lot={k.iadeLotu} hatali={bindenMetin(hataliB)} secili={yenisi} sec={yenisiYaz} />}
              <div className="tc-km-gf-notlar">
                {kararli && ciddiyetSecimi}
                {kararli && <CokSatir etiket={gerekceZorunlu ? 'Şart' : 'Gerekçe'} value={gerekce} rows={2} maxLength={500} required={gerekceZorunlu} onChange={(e) => { gerekceYaz(e.target.value); }} />}
                <CokSatir etiket="GKK notu" rows={2} value={gkkNotu} maxLength={500} onChange={(e) => { gkkNotuYaz(e.target.value); }} />
              </div>
              {kararli && <p className="tc-km-gkk-soluk">Hatalı kısım için aynı işlemde NCR açılır.</p>}
            </>
          )
          : (
            <dl className="tc-km-gf-kunye">
              <div><dt>Sonuç</dt><dd>{kayitliSonuc === null ? <Rozet ton="hata">Karar bekliyor</Rozet> : <Rozet ton={SONUC_TONU[kayitliSonuc]}>{SONUC_ADI[kayitliSonuc]}</Rozet>}</dd></div>
              <div><dt>{basliklar.gelen}</dt><dd>{lotMiktari} {birim}</dd></div>
              <div><dt>{iade ? 'İlk kontrolde sağlam' : basliklar.uygun}</dt><dd>{miktarMetni(k.kabulMiktar)} {birim}</dd></div>
              <div><dt>{iade ? 'İlk kontrolde hatalı' : basliklar.uygunsuz}</dt><dd>{miktarMetni(k.hataliMiktar)} {birim}</dd></div>
              <div><dt>GKK yapan</dt><dd>{k.gkkKisiAd ?? YOK}</dd></div>
              <div><dt>Tarih</dt><dd>{zamanKisa(k.gkkZaman)}</dd></div>
              {k.karar === null && k.not && <div className="tc-km-gf-genis"><dt>Not</dt><dd>{k.not}</dd></div>}
            </dl>
          )}
        {k.durum === 'kapandi' && <div className="tc-km-gkk-eylem"><LotEtiketiDugmesi partiId={k.partiId} lotNo={k.partiEtiketi} basildi={etiketBasildi} /></div>}
        {k.durum === 'karar_bekliyor' && <p className="tc-km-gkk-soluk">Hatalı kısmın etiketi kalite kararı verilince basılır.</p>}
      </GkkBolumu>

      {verilenKararlar && (
        <GkkBolumu no={noOf(verilenBasligi)} baslik={verilenBasligi} aciklama={k.ncrNo === null ? undefined : `Uygunsuzluk ${k.ncrNo}`}>
          <IadeKararlari iade={verilenKararlar} birim={k.birim ?? 'adet'} />
        </GkkBolumu>
      )}
      {iadeKarari && <IadeKarari k={k} iade={iadeKarari} gonder={gonder} yazildi={bitir} hata={hata} no={noOf} yazili={iadeYaziliYaz} />}

      {kararIstenir && (
        <GkkBolumu
          no={noOf('Hatalı için kalite kararı')} baslik="Hatalı için kalite kararı" aciklama={`${miktarMetni(k.hataliMiktar)} ${birim} hatalı. Karar geri alınamaz; aynı işlemde NCR açılır.`}
        >
          <div className="tc-km-gf-notlar">
            <Secim
              etiket="Karar" value={karar} required bosSecenek="Seçiniz" hata={kararEksik && karar === '' ? 'Karar seçin.' : undefined}
              onChange={(e) => { kararYaz(e.target.value as Karar | ''); }} secenekler={kararSecenekleri(k)}
            />
            {ciddiyetSecimi}
            <CokSatir etiket={karar === 'sartli_kabul' ? 'Şart' : 'Gerekçe'} rows={2} value={gerekce} maxLength={500} required={karar === 'sartli_kabul'} onChange={(e) => { gerekceYaz(e.target.value); }} />
          </div>
          {karar === 'red' && <p className="tc-km-gkk-soluk">{k.siparisNo === null ? 'Red, hatalı miktarı malı getirene iade çıkışıyla stoktan düşer.' : 'Red, hatalı miktarı tedarikçiye iade çıkışıyla stoktan düşer.'}</p>}
          {karar === 'red' && <YenisiBeklenir lot={k.iadeLotu} hatali={k.hataliMiktar ?? '0'} secili={yenisi} sec={yenisiYaz} />}
        </GkkBolumu>
      )}

      {kararVerildi && (
        <GkkBolumu no={noOf('Kalite kararı')} baslik="Kalite kararı">
          <dl className="tc-km-gf-kunye">
            <div><dt>Karar</dt><dd>{KARAR_ADI[k.karar!]}</dd></div>
            {k.yenisiBeklenir != null && <div><dt>Yenisi</dt><dd>{k.yenisiBeklenir ? 'Beklenir' : 'Beklenmez'}</dd></div>}
            <div><dt>NCR</dt><dd className="tc-km-gkk-mono">{k.ncrNo ?? YOK}</dd></div>
            <div><dt>Veren</dt><dd>{k.kararKisiAd ?? YOK}, {zamanKisa(k.kararZaman)}</dd></div>
            {k.not && <div className="tc-km-gf-genis"><dt>{k.karar === 'sartli_kabul' ? 'Şart' : 'Gerekçe'}</dt><dd>{k.not}</dd></div>}
          </dl>
        </GkkBolumu>
      )}

      <OnayPenceresi
        acik={onay} baslik="GKK'yı kaydet" onayMetni="Kaydet" yukleniyor={gkk.isPending}
        onayla={gkkGonder} vazgec={() => { onayYaz(false); }}
      >
        <p>
          {k.malKabulNo}, lot {k.partiEtiketi ?? YOK}: {sonuc === null ? '' : iade ? IADE_SONUC_SECENEKLERI.find((x) => x.deger === sonuc)?.baslik : SONUC_ADI[sonuc]}. {ozet}.
          {kararli ? ' NCR açılır.' : ''}{yenisiOzeti === undefined ? '' : yenisiOzeti ? ' Siparişte yenisi beklenir.' : ' Siparişte yenisi beklenmez.'} GKK numarası kayıtta verilir; GKK bir kez yazılır, geri alınmaz.
        </p>
      </OnayPenceresi>
    </GkkPenceresi>
  );
}
