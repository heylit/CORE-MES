import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BirimSecenekleriCevabi, SiparisBirimi, SiparisBirimleriCevabi, TeklifAyrintiCevabi, TeklifDuzenleGovdesi, TeklifEkleGovdesi, TeklifProjeSecenegi, TeklifProjeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { CokSatir, Dugme, FormBolumu, FormHucre, FormIzgara, Girdi, KalemTablosu, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { FirmaKoduSecimi, kayitliKodIpucu, useFirmaKodlari } from '../../ortak/veri/firma-kodlari.tsx';
import { useForm, useHataOdagi, type AlanHatalari } from '../../ortak/veri/form.ts';
import { anahtarlar } from './anahtarlar.ts';
import { girilenFiyat, satisBirimiKisa } from './satis-birimi.ts';
import { fiyatGirdisi, sonSurumKosullari } from './surum-kosullari.ts';
import type { SecilenFirma } from './FirmaSecici.tsx';
import { CubukHatasi, GonderimHatasi } from './GonderimHatasi.tsx';
import { bosYap, girdiMetni, miktarMetni, paraBirimiSecenekleri, paraMetni, sayiGirdisi, sayiHatasi, tutarMetni } from './gorunum.ts';
import { useKalemKlavyesi, useSatirYamasi } from './kalem-klavye.ts';
import { KalemEki } from './KalemEki.tsx';
import { YAPISTIRMA_IPUCU, fiyatHatasi, useKalemYapistirma } from './kalem-yapistir.ts';
import { KOD_BAGLANMADI, KalemKodu } from './KalemKodu.tsx';
import { KalemTanimi } from './KalemTanimi.tsx';
import { type SecilenKart } from './MalzemeSecici.tsx';
import { MusteriArama } from './MusteriArama.tsx';
import { odemeSecimi, type OdemeListeleri } from './odeme-kosulu.ts';
import { KosulAlanlari, kosulAlaniEsle, kosulGovdesi, kosulHatalari, type KosulDegerleri } from './TeklifKosullari.tsx';
import { eskiyseYenile, useKorumaliGonderim, yazmaIletisi } from './yazma.ts';

interface SatirDegeri {
  anahtar: number;
  // Kalem katalogdan seçilir; kartı henüz açılmamış parça tanımla girilir ve siparişe dönüşmeden kart seçilir.
  kart: SecilenKart | null;
  // Kod kutusuna yazılıp henüz karta çözülmemiş kod; null: kutu kartın kodunu gösterir.
  kod: string | null;
  // 5044: kayıtlı müşteri kodu; kart sonradan seçilince de kalır. `kodYok`: kutudaki kodun arandığı ve kartının bulunmadığı kesin hâli.
  musteriKodu: string;
  kodYok: string | null;
  tanim: string;
  // Kişinin yazdığı açıklama; kartınki yalnız yer tutucuda görünür, kaydedilmez.
  aciklama: string;
  miktar: string;
  // 3400-2: kartsız kalemin birimi; karta bağlı kalemde kartın birimi geçerlidir.
  birim: string;
  // 3400-3: kartta oran yoksa kalemde girilen yerlilik oranı (yüzde).
  yerlilik: string;
  // 4341: satış birimi; miktar bu birimde girilir.
  siparisBirimiId: number | null;
  // 4457: yeni teklifin tek formunda kalemin birim fiyatı (fiyat yetkisi olana); kayıtlı talepte kullanılmaz.
  birimFiyat: string;
  // 4612 a: kalemin projesi: '' teklifin projesi, 'yeni' kaleme ayrı yeni proje, ya da müşterinin bir projesinin numarası.
  proje: string;
}

// 4457: yeni teklifin tek formu talebi ve ilk sürümün koşullarını birlikte taşır; koşullar yalnız fiyat yetkisi olana çizilir.
interface Degerler extends KosulDegerleri {
  firma: SecilenFirma | null;
  baslik: string;
  paraBirimi: string;
  istenenTarih: string;
  aciklama: string;
  // 4612 a: teklifin projesi: '' yeni proje açılır (kod otomatik), ya da müşterinin bir projesi. Ad boşsa konu kullanılır.
  proje: string;
  projeAdi: string;
  satirlar: SatirDegeri[];
}

let satirSayaci = 0;
const VARSAYILAN_BIRIM = 'adet';
const bosSatir = (): SatirDegeri => ({ anahtar: ++satirSayaci, kart: null, kod: null, musteriKodu: '', kodYok: null, tanim: '', aciklama: '', miktar: '', birim: VARSAYILAN_BIRIM, yerlilik: '', siparisBirimiId: null, birimFiyat: '', proje: '' });
// Yeni teklifte KDV finansın oran listesi gelmeden yazılır (sipariş formundaki gibi); sürüm bu oranla verilir.
const VARSAYILAN_KDV = '20';

function ilkDegerler(t: TeklifAyrintiCevabi | null, odemeListeleri: OdemeListeleri | undefined): Degerler {
  const son = t?.surumler.at(-1);
  const kosul: KosulDegerleri = t !== null && son !== undefined && odemeListeleri !== undefined ? sonSurumKosullari(t, odemeListeleri) : {
    iskontoOrani: '0', kdvOrani: VARSAYILAN_KDV, teslimGun: '', terminTarihi: '', gecerlilik: '', musteriNotu: '', gerekce: '',
    odeme: odemeSecimi(null, odemeListeleri ?? { cesitler: [], yontemler: [] }),
  };
  if (t === null) return { firma: null, baslik: '', paraBirimi: 'TRY', istenenTarih: '', aciklama: '', proje: '', projeAdi: '', satirlar: [bosSatir()], ...kosul };
  const baslikProjesi = t.proje?.id ?? null;
  const fiyat = new Map((son?.fiyatlar ?? []).map((f) => [f.satirId, girilenFiyat(f)]));
  return {
    ...kosul,
    firma: { id: t.firmaId, ad: t.firmaAd ?? `Firma ${t.firmaId}` },
    baslik: t.baslik,
    paraBirimi: t.paraBirimi,
    istenenTarih: t.istenenTarih ?? '',
    aciklama: t.aciklama ?? '',
    proje: baslikProjesi === null ? '' : String(baslikProjesi),
    projeAdi: '',
    satirlar: t.satirlar.map((s) => ({
      anahtar: ++satirSayaci,
      kart: s.malzemeNo === null ? null : { no: s.malzemeNo, kod: s.malzemeKodu, ad: s.malzemeAdi ?? s.tanim, birim: s.birim, aciklamalar: s.aciklamalar, yerlilikOrani: null },
      kod: null,
      musteriKodu: s.musteriKodu ?? '',
      kodYok: null,
      tanim: s.tanim,
      aciklama: s.aciklama ?? '',
      miktar: girdiMetni(s.siparisBirimi?.miktar ?? s.miktar),
      birim: s.malzemeNo === null ? (s.birim ?? '') : '',
      yerlilik: s.yerlilikOrani === null ? '' : girdiMetni(s.yerlilikOrani),
      siparisBirimiId: s.siparisBirimi?.id ?? null,
      birimFiyat: fiyatGirdisi(fiyat.get(s.id)),
      proje: s.proje === null || s.proje === undefined || s.proje.id === baslikProjesi ? '' : String(s.proje.id),
    })),
  };
}

// 3400-2: liste Logo karşılığı tanımlı birimlerdir; hiçbirinin karşılığı yoksa (Logo kapalı kurulum) bütün aktif birimler.
// Kalemin kayıtlı birimi listede değilse yine gösterilir, seçim kaybolmaz.
type Birimler = BirimSecenekleriCevabi['birimler'] | undefined;
function birimSecenekleri(birimler: Birimler, secili: string) {
  const tum = birimler ?? [];
  const logolu = tum.filter((b) => b.logo !== null);
  const liste = (logolu.length > 0 ? logolu : tum).map((b) => ({ deger: b.kod, baslik: b.kod }));
  if (secili !== '' && !liste.some((b) => b.deger === secili)) liste.unshift({ deger: secili, baslik: secili });
  return liste;
}
function birimIpucu(birimler: Birimler, secili: string): string | undefined {
  const b = birimler?.find((x) => x.kod === secili);
  if (b === undefined) return undefined;
  return b.logo === null ? 'Logo karşılığı yok' : `Logo: ${b.logo}`;
}

// 4341: kalemin birimine (kartlıda kartın, kartsızda seçilen) uyan aktif satış birimleri; kayıtlı seçim pasif olsa da kalır.
const kucuk = (m: string | null | undefined): string => (m ?? '').toLocaleLowerCase('tr');
const kalemBirimi = (s: SatirDegeri): string => (s.kart !== null ? (s.kart.birim ?? '') : s.birim);
const uyanSatisBirimleri = (birimler: readonly SiparisBirimi[], s: SatirDegeri): SiparisBirimi[] =>
  kalemBirimi(s) === '' ? [] : birimler.filter((b) => kucuk(b.temelBirim) === kucuk(kalemBirimi(s)) && (b.aktif || b.id === s.siparisBirimiId));
// Etikette iç içe parantez olmasın: "Set (10)" -> "miktar (Set)".
const miktarEki = (b: SiparisBirimi | undefined): string => (b === undefined ? '' : ` (${satisBirimiKisa(b.ad)})`);
function karsilikMetni(s: SatirDegeri, b: SiparisBirimi | undefined): string | undefined {
  if (b === undefined) return undefined;
  const m = Number(sayiGirdisi(s.miktar));
  if (s.miktar.trim() === '' || !Number.isFinite(m)) return `1 ${b.ad} = ${miktarMetni(b.katsayi)} ${b.temelBirim}`;
  return `${miktarMetni(String(m))} ${b.ad} = ${miktarMetni(String(m * Number(b.katsayi)))} ${b.temelBirim}`;
}

// 4612 a: seçenekler müşterinin açık projeleridir; kayıtlı seçim (listeden düşmüş olsa da) kaybolmaz.
const projeMetni = (p: TeklifProjeSecenegi): string => `${p.kod} · ${p.ad}`;
function projeSecenekleri(liste: readonly TeklifProjeSecenegi[], kayitli: readonly (TeklifProjeSecenegi | null | undefined)[]) {
  const tum = [...liste];
  for (const p of kayitli) if (p !== null && p !== undefined && !tum.some((x) => x.id === p.id)) tum.unshift(p);
  return tum.map((p) => ({ deger: String(p.id), baslik: projeMetni(p) }));
}

// Sözleşmedeki sınırların istemci kopyası (istemci paylasilan'dan değer almaz); asıl denetim sunucudadır.
const ACIKLAMA_EN_COK = 400;
const MUSTERI_KODU_EN_COK = 60;
// Kartsız kalemin kodu ancak arama bitip kart bulunmayınca müşteri kodudur; süren, düşen ya da birden çok kart bulan arama kaydı durdurur.
const yazilanKodKartsiz = (s: SatirDegeri): boolean => s.kart === null && s.kod !== null && s.kod.trim() !== '' && s.kod.trim() === s.kodYok;
const kodBagsiz = (s: SatirDegeri): boolean => s.kod !== null && s.kod.trim() !== '' && !yazilanKodKartsiz(s);
const musteriKoduDegeri = (s: SatirDegeri): string => (s.kod === null ? s.musteriKodu : yazilanKodKartsiz(s) ? s.kod.trim() : '');

// Talep bilgileri ve kalemler birlikte denetlenir (3829: tek sayfa).
function dogrula(d: Degerler, fiyatli: boolean, odemeListeleri: OdemeListeleri | undefined): AlanHatalari {
  const hata: AlanHatalari = fiyatli && odemeListeleri !== undefined ? kosulHatalari(d, kalemFiyatlari(d), odemeListeleri) : {};
  if (d.firma === null) hata['firma'] = 'Firma seçin.';
  if (d.baslik.trim() === '') hata['baslik'] = 'Başlık zorunlu.';
  if (d.paraBirimi.trim() === '') hata['paraBirimi'] = 'Para birimi zorunlu.';
  d.satirlar.forEach((s, i) => {
    if (kodBagsiz(s)) hata[`satirlar.${i}.kart`] = KOD_BAGLANMADI;
    else if (musteriKoduDegeri(s).length > MUSTERI_KODU_EN_COK) hata[`satirlar.${i}.kart`] = `Müşteri kodu en çok ${String(MUSTERI_KODU_EN_COK)} karakter.`;
    if (s.aciklama.trim().length > ACIKLAMA_EN_COK) hata[`satirlar.${i}.aciklama`] = `En çok ${String(ACIKLAMA_EN_COK)} karakter.`;
    // Malzemeden seçilen kalemde tanım isteğe bağlıdır: boşsa kartın adı gider.
    if (s.kart === null && s.tanim.trim() === '') hata[`satirlar.${i}.tanim`] = 'Malzeme seçin ya da tanımı yazın.';
    if (s.miktar.trim() === '') hata[`satirlar.${i}.miktar`] = 'Miktar zorunlu.';
    else { const h = sayiHatasi(s.miktar); if (h !== undefined) hata[`satirlar.${i}.miktar`] = h; }
    if (s.yerlilik.trim() !== '' && !yerlilikGecerli(sayiGirdisi(s.yerlilik))) hata[`satirlar.${i}.yerlilikOrani`] = YERLILIK_HATASI;
    const fh = fiyatli ? fiyatHatasi(s.birimFiyat, d.paraBirimi) : undefined;
    if (fh !== undefined) hata[`satirlar.${i}.birimFiyat`] = fh;
  });
  return hata;
}

const YERLILIK_HATASI = 'Yerlilik oranı 0 ile 100 arasında, en çok iki ondalıklı olmalı.';
const yerlilikGecerli = (v: string): boolean => /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/.test(v);
// Kartın oranı geçerliyse kalem oranı gönderilmez (sunucu kartınkini yazar).
const karttanOran = (s: SatirDegeri): boolean => s.kart !== null && s.kart.yerlilikOrani !== null;

const alanEsle = (alan: string): string => (alan === 'firmaId' ? 'firma'
  : alan.startsWith('kosullar.') ? kosulAlaniEsle(alan.slice('kosullar.'.length))
    : alan.replace(/^(satirlar\.\d+)\.(malzemeNo|musteriKodu)$/, '$1.kart'));
const kalemAdi = (yol: string): string | null => { const i = /^satirlar\.(\d+)\./.exec(yol)?.[1]; return i === undefined ? null : `Kalem ${String(Number(i) + 1)}`; };

function govdeKur(d: Degerler) {
  return {
    firmaId: d.firma?.id ?? 0,
    baslik: d.baslik.trim(),
    paraBirimi: d.paraBirimi.trim().toUpperCase(),
    istenenTarih: d.istenenTarih === '' ? null : d.istenenTarih,
    aciklama: bosYap(d.aciklama),
    ...(d.proje === '' ? {} : { projeId: Number(d.proje) }),
    ...(d.projeAdi.trim() === '' ? {} : { projeAdi: d.projeAdi.trim() }),
    satirlar: d.satirlar.map((s) => ({
      malzemeNo: s.kart?.no ?? null, tanim: s.tanim.trim() || (s.kart?.ad ?? ''), miktar: sayiGirdisi(s.miktar),
      birim: s.kart === null ? bosYap(s.birim) : null,
      yerlilikOrani: karttanOran(s) ? null : bosYap(sayiGirdisi(s.yerlilik)),
      siparisBirimiId: s.siparisBirimiId,
      aciklama: bosYap(s.aciklama),
      musteriKodu: bosYap(musteriKoduDegeri(s)),
      ...(s.proje === 'yeni' ? { ayriProje: true } : s.proje === '' ? {} : { projeId: Number(s.proje) }),
    })),
  } satisfies TeklifEkleGovdesi;
}

// Yeni teklifte sürüm yalnız bütün kalemler fiyatlıysa verilir; eksikte talep açılır, fiyat teklifin sayfasında girilir.
const kalemFiyatlari = (d: Degerler): string[] => d.satirlar.map((s) => s.birimFiyat);
const fiyatsizSayisi = (d: Degerler): number => d.satirlar.filter((s) => s.birimFiyat.trim() === '').length;
const KARTSIZ = 'Kartsız kalem: siparişe dönüşmeden malzeme seçilir.';
const kalemTutari = (s: SatirDegeri): number | null => {
  const f = Number(sayiGirdisi(s.birimFiyat)); const m = Number(sayiGirdisi(s.miktar));
  return s.birimFiyat.trim() === '' || s.miktar.trim() === '' || !Number.isFinite(f) || !Number.isFinite(m) ? null : f * m;
};

// 4687: düzenlemede son sürüme göre değişenler; sayılar değer olarak karşılaştırılır (40 ile 40,0 aynıdır).
const BILGI_ALANLARI = ['tanim', 'birim', 'yerlilik', 'siparisBirimiId'] as const;
const KOSUL_SAYILARI = ['iskontoOrani', 'kdvOrani', 'teslimGun'] as const;
const KOSUL_METINLERI = ['terminTarihi', 'gecerlilik', 'musteriNotu'] as const;
const ayniDeger = (a: string, b: string): boolean => {
  const [x, y] = [sayiGirdisi(a), sayiGirdisi(b)];
  return x === y || (x !== '' && y !== '' && Number(x) === Number(y));
};
function degisenler(ilk: Degerler, d: Degerler): string[] {
  const once = new Map(ilk.satirlar.map((s) => [s.anahtar, s]));
  const kalan = new Set(d.satirlar.map((s) => s.anahtar));
  const say = (farkli: (e: SatirDegeri, y: SatirDegeri) => boolean): number =>
    d.satirlar.filter((y) => { const e = once.get(y.anahtar); return e !== undefined && farkli(e, y); }).length;
  const kosul = KOSUL_SAYILARI.some((a) => !ayniDeger(ilk[a], d[a])) || KOSUL_METINLERI.some((a) => ilk[a].trim() !== d[a].trim()) || JSON.stringify(ilk.odeme) !== JSON.stringify(d.odeme);
  const sayilar: [number, string][] = [
    [d.satirlar.filter((s) => !once.has(s.anahtar)).length, 'kalem eklendi'],
    [ilk.satirlar.filter((s) => !kalan.has(s.anahtar)).length, 'kalem çıkarıldı'],
    [say((e, y) => !ayniDeger(e.miktar, y.miktar)), 'kalemde miktar değişti'],
    [say((e, y) => !ayniDeger(e.birimFiyat, y.birimFiyat)), 'kalemde fiyat değişti'],
    [say((e, y) => (e.kart?.no ?? null) !== (y.kart?.no ?? null) || e.proje !== y.proje || e.aciklama.trim() !== y.aciklama.trim() || musteriKoduDegeri(e) !== musteriKoduDegeri(y) || BILGI_ALANLARI.some((a) => e[a] !== y[a])), 'kalemde bilgi değişti'],
  ];
  return [
    ...sayilar.flatMap(([n, m]) => (n === 0 ? [] : [`${String(n)} ${m}`])),
    ...(kosul ? ['koşullar değişti'] : []),
    ...(ilk.istenenTarih !== d.istenenTarih ? ['istenen tarih değişti'] : []),
    ...(ilk.aciklama.trim() !== d.aciklama.trim() ? ['açıklama değişti'] : []),
  ];
}

// Kaydın sonucu: açılan ya da güncellenen teklif; tek formda sürüm de verildiyse sürümlü hali. Sürüm sunucuda düşerse teklif açık kalır
// (aynı talep ikinci kez açılmasın diye form yeniden gönderilmez), neden bildirilir.
export interface TalepSonucu { teklif: TeklifAyrintiCevabi; surum: 'verildi' | 'yok' | { hata: string } }

interface Ozellikler {
  teklif: TeklifAyrintiCevabi | null;
  // 4457: fiyat yetkisi olan yeni teklifte fiyat ve koşulları aynı formda girer; olmayanın talebi burada biter ("Talebi aç").
  fiyatVerir: boolean;
  // Fiyat yetkisi olanın yeni teklif formu koşul alanları için ödeme listelerini ister.
  odemeListeleri?: OdemeListeleri | undefined;
  // Altında fiyat formu varsa çubuk yerinde durur; yapışkan çubuk fiyat formunundur.
  altindaFiyat: boolean;
  // Kaydedilmemiş talep değişikliği: fiyat formu sürüm vermeyi kilitler (sürüm kayıtlı talep üstüne verilir).
  kirliYaz: (kirli: boolean) => void;
  // Talep kaydedildi (açıldı ya da güncellendi): sayfa teklifin adresine geçer.
  kaydedildi: (sonuc: TalepSonucu) => void;
  // 4423: yeni teklif listenin sayfasında açıldıysa çubukta Vazgeç listeye döner.
  vazgec?: () => void;
}

// 3829 (A): talep bilgileri ve kalemler tek sayfada alt alta; talep yalnız ilk sürüm verilmeden düzenlenir (TKL-03).
// 4457: yeni teklif tek formdur: fiyat yetkisi olan kalem fiyatlarını ve koşulları da girer, "Teklifi kaydet" talebi açar ve bütün
// kalemler fiyatlıysa ilk sürümü verir (iki komut sırayla; sürüm düşerse teklif fiyat bekler).
export function TalepKademeleri({ teklif, fiyatVerir, odemeListeleri, altindaFiyat, kirliYaz, kaydedildi, vazgec }: Ozellikler) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const ekle = useKorumaliGonderim();
  const [acilisSurumu] = useState(teklif?.surum ?? null);
  const birimler = useQuery({
    queryKey: anahtarlar.birimSecenekleri,
    queryFn: () => api.get<BirimSecenekleriCevabi>('/siparisler/birim-secenekleri'),
    staleTime: 5 * 60_000,
  });
  const satisBirimleri = useQuery({ queryKey: anahtarlar.siparisBirimleri, queryFn: () => api.get<SiparisBirimleriCevabi>('/siparisler/siparis-birimleri') });
  const satisBirimiListesi = satisBirimleri.data?.birimler ?? [];
  // 3399 a: firma kodu numarayı belirler; yalnız açılışta seçilir, kayıtlı talepte değişmez.
  // Kod listesi boşsa (firma kodu kullanmayan kurulum) hücre de çizilmez; boş hücre Proje satırını kaydırmasın.
  const { varsayilan: varsayilanFirmaKodu, kodlar: firmaKodlari } = useFirmaKodlari();
  const [secilenFirmaKodu, firmaKoduYaz] = useState<string | null>(null);
  const firmaKodu = teklif === null ? (secilenFirmaKodu ?? varsayilanFirmaKodu) : teklif.firmaKodu;
  // 4687: verilmiş teklif aynı tek formda düzenlenir; kaydedince yeni sürüm olur.
  const verilmis = teklif !== null && teklif.surumler.length > 0;
  const fiyatli = (teklif === null || verilmis) && fiyatVerir && odemeListeleri !== undefined;
  const [ilk] = useState(() => ilkDegerler(teklif, odemeListeleri));

  const form = useForm<Degerler, TalepSonucu>({
    ilk,
    dogrula: (d) => dogrula(d, fiyatli, odemeListeleri),
    alanEsle,
    hataIletisi: verilmis ? 'Yeni sürüm verilemedi.' : 'Teklif talebi kaydedilemedi.',
    kaydet: async (d) => {
      const govde = govdeKur(d);
      if (verilmis && acilisSurumu !== null) {
        // Düzenleme ucunda plan taslağı alanı yoktur; tanınmayan alanla istek reddedilir.
        const { planTaslagi: _yok, ...kosullar } = kosulGovdesi(d, odemeListeleri ?? { cesitler: [], yontemler: [] });
        const verilen = await ekle<TeklifAyrintiCevabi>(`/siparisler/teklifler/${String(teklif.id)}/duzenle`, {
          surum: acilisSurumu, istenenTarih: govde.istenenTarih, aciklama: govde.aciklama,
          satirlar: govde.satirlar.map((s, i) => ({ ...s, birimFiyat: sayiGirdisi(d.satirlar[i]?.birimFiyat ?? '') })),
          kosullar,
        } satisfies TeklifDuzenleGovdesi);
        return { teklif: verilen, surum: 'verildi' };
      }
      if (teklif !== null && acilisSurumu !== null) {
        return { teklif: await api.post<TeklifAyrintiCevabi>(`/siparisler/teklifler/${String(teklif.id)}/guncelle`, { ...govde, surum: acilisSurumu }), surum: 'yok' };
      }
      const acilan = await ekle<TeklifAyrintiCevabi>('/siparisler/teklifler/ekle', firmaKodu === null ? govde : { ...govde, firmaKodu });
      if (!fiyatli || fiyatsizSayisi(d) > 0) return { teklif: acilan, surum: 'yok' };
      // Kalemler gönderilen sırayla açılır (sira); fiyat aynı sıradaki kaleme gider.
      const satirlar = [...acilan.satirlar].sort((a, b) => a.sira - b.sira);
      try {
        const verilen = await api.post<TeklifAyrintiCevabi>(`/siparisler/teklifler/${String(acilan.id)}/surum-ver`, {
          surum: acilan.surum,
          fiyatlar: satirlar.map((s, i) => ({ satirId: s.id, birimFiyat: sayiGirdisi(d.satirlar[i]?.birimFiyat ?? '') })),
          ...kosulGovdesi(d, odemeListeleri),
        });
        return { teklif: verilen, surum: 'verildi' };
      } catch (h) {
        return { teklif: acilan, surum: { hata: yazmaIletisi(h, 'Sürüm verilemedi.') } };
      }
    },
    basarili: (sonuc) => {
      const cevap = sonuc.teklif;
      istemci.setQueryData(anahtarlar.teklif(cevap.id), cevap);
      void istemci.invalidateQueries({ queryKey: anahtarlar.teklifListeleri });
      void istemci.invalidateQueries({ queryKey: anahtarlar.teklifProjeleri });
      if (verilmis) bildir('tamam', `Sürüm ${String(cevap.sonSurumNo ?? '')} ${cevap.durum === 'onay-bekliyor' ? 'onay bekliyor' : 'verildi'}.`);
      else if (teklif !== null) bildir('tamam', 'Teklif talebi güncellendi.');
      else if (sonuc.surum === 'verildi') bildir('tamam', cevap.durum === 'onay-bekliyor' ? `Teklif ${cevap.no} açıldı; sürüm 1 onay bekliyor.` : `Teklif ${cevap.no} açıldı, sürüm 1 verildi.`);
      else if (sonuc.surum === 'yok') bildir('tamam', fiyatli ? `Teklif ${cevap.no} açıldı; fiyatsız kalem olduğu için sürüm verilmedi.` : 'Teklif talebi açıldı.');
      else bildir('hata', `Teklif ${cevap.no} açıldı ama sürüm verilemedi: ${sonuc.surum.hata}`);
      kaydedildi(sonuc);
    },
    hatada: (hata) => { if (teklif !== null) eskiyseYenile(istemci, anahtarlar.teklif(teklif.id), hata); },
  });
  const d = form.degerler;
  const firmaId = d.firma?.id ?? null;
  const projeListesi = useQuery({
    queryKey: anahtarlar.teklifProjeSecenekleri(firmaId ?? 0),
    queryFn: () => api.get<TeklifProjeSecenekleriCevabi>(`/siparisler/teklifler/proje-secenekleri?firmaId=${String(firmaId)}`),
    enabled: firmaId !== null,
  });
  // Firma değişirse önceki müşterinin projeleri seçilemez: başlık ve kalemler yeni projeye döner.
  const kayitliProjeler = firmaId !== null && firmaId === teklif?.firmaId ? [teklif.proje, ...teklif.satirlar.map((s) => s.proje)] : [];
  const projeler = projeSecenekleri(projeListesi.data?.projeler ?? [], kayitliProjeler);
  const firmaSec = (f: SecilenFirma | null) => form.degistir({ firma: f, proje: f?.id === d.firma?.id ? d.proje : '', satirlar: f?.id === d.firma?.id ? d.satirlar : d.satirlar.map((s) => ({ ...s, proje: '' })) });
  const kok = useRef<HTMLFormElement>(null);
  useHataOdagi(form.hataNo, kok);
  // Gövde karşılaştırması: arama metni gibi gönderilmeyen alanlar kirli saydırmaz.
  const kirli = teklif !== null && JSON.stringify(govdeKur(d)) !== JSON.stringify(govdeKur(ilk));
  useEffect(() => { kirliYaz(kirli); }, [kirli]);

  const satirDegistir = useSatirYamasi(d.satirlar, (satirlar) => form.degistir({ satirlar }));
  // Tanımdan aranıp seçilince yazılan metin arama metnidir: kartın adı yazılır.
  // Kart değişince kalemin birimi de değişir; seçili satış birimi yeni birime uymayabilir, yeniden seçilir.
  // Koddan seçilince kişinin yazdığı tanım kalır; boşsa ya da önceki kartın adıysa yeni kartın adı yazılır.
  const kartSec = (i: number, kart: SecilenKart, koddan: boolean) => {
    const s = d.satirlar[i];
    const tanimKalir = koddan && s !== undefined && s.tanim.trim() !== '' && s.tanim.trim() !== s.kart?.ad;
    klavye.secildi(i);
    satirDegistir(i, { kart, kod: null, kodYok: null, siparisBirimiId: null, ...(tanimKalir ? {} : { tanim: kart.ad }) });
  };
  const bosMu = (i: number) => { const s = d.satirlar[i]; return s === undefined || (s.kart === null && (s.kod ?? '').trim() === '' && s.tanim.trim() === '' && s.miktar.trim() === ''); };
  const klavye = useKalemKlavyesi({
    adet: d.satirlar.length, kalemEkle: () => form.degistir({ satirlar: [...d.satirlar, bosSatir()] }),
    bosMu,
  });
  const yapistir = useKalemYapistirma({
    satirlar: d.satirlar, yaz: (satirlar) => form.degistir({ satirlar }), bosMu, paraBirimi: d.paraBirimi, yerlesti: klavye.miktaraOdakla,
    kur: (k) => ({ ...bosSatir(), kod: k.kod === '' ? null : k.kod, miktar: k.miktar, birimFiyat: fiyatli ? k.fiyat : '' }),
  });
  // Yeni teklif yoğun çizilir: girilecekler 1280 genişlikte tek ekranda.
  const yogun = teklif === null || verilmis;
  const birincil = verilmis ? `Sürüm ${String((teklif.sonSurumNo ?? 0) + 1)} olarak ver` : teklif !== null ? 'Talebi kaydet' : fiyatli ? 'Teklifi kaydet' : 'Talebi aç';
  const fiyatsiz = fiyatli ? fiyatsizSayisi(d) : 0;
  const tutarlar = d.satirlar.map(kalemTutari);
  const projeAdi = (deger: string) => (deger === 'yeni' ? 'Ayrı yeni proje' : projeler.find((p) => p.deger === deger)?.baslik ?? '—');
  const toplam = tutarlar.some((t) => t === null) ? null : tutarlar.reduce<number>((a, t) => a + (t ?? 0), 0);
  const iskonto = Number(sayiGirdisi(d.iskontoOrani) || '0');
  const net = toplam === null || !Number.isFinite(iskonto) ? null : toplam * (1 - iskonto / 100);
  const pb = d.paraBirimi.trim().toUpperCase();
  const degisen = verilmis ? degisenler(ilk, d) : [];
  const sonNo = String(teklif?.sonSurumNo ?? '');
  const degisenMetni = degisen.length === 0 ? `Sürüm ${sonNo} ile aynı.` : `${degisen.join(', ')}. Sürüm ${sonNo} kalemleri ve tutarıyla aynen kalır.`;
  // Fark penceresi KDV dahil toplamı yazar; düzenlemede çubuktaki tutarın hangisi olduğu okunmazsa iki sayı çelişiyor görünür.
  const kdvEki = verilmis ? ', KDV hariç' : '';

  return (
    <form ref={kok} className={yogun ? 'tc-sp-form tc-sp-form-yogun' : 'tc-sp-form'} onSubmit={form.gonder} noValidate aria-label={fiyatli ? 'Teklif' : 'Talep'}>
      <section id="teklif-musteri" className="tc-sp-bolum" aria-label="Müşteri ve konu">
        <FormBolumu baslik="Müşteri ve konu">
          <FormIzgara>
            <FormHucre genislik={yogun ? 'orta' : 'yarim'}>{verilmis ? <Girdi etiket="Müşteri" readOnly value={d.firma?.ad ?? ''} /> : <MusteriArama crm="teklif" deger={d.firma} degistir={firmaSec} {...(form.hata('firma') === undefined ? {} : { hata: form.hata('firma') })} />}</FormHucre>
            <FormHucre genislik={yogun ? 'orta' : 'yarim'}>{verilmis ? <Girdi etiket="Konu" readOnly value={d.baslik} /> : <Girdi etiket="Konu" required autoComplete="off" placeholder="Örnek: 2027 yılı braket ihtiyacı" {...form.alan('baslik')} />}</FormHucre>
            <FormHucre genislik="kisa"><Girdi etiket="İstenen teslim tarihi" type="date" {...form.alan('istenenTarih')} /></FormHucre>
            <FormHucre genislik="kisa">{verilmis ? <Girdi etiket="Para birimi" readOnly value={d.paraBirimi} /> : <Secim etiket="Para birimi" required secenekler={paraBirimiSecenekleri(d.paraBirimi)} {...form.alan('paraBirimi')} />}</FormHucre>
            {firmaKodlari.length > 0 && <FormHucre genislik="kisa"><FirmaKoduSecimi deger={firmaKodu} degistir={firmaKoduYaz} kilitli={teklif !== null} {...(teklif === null ? {} : { ipucu: kayitliKodIpucu('Teklif', teklif.no, teklif.firmaKodu) })} /></FormHucre>}
            {verilmis ? (
              <FormHucre genislik="orta"><Girdi etiket="Proje" readOnly value={teklif.proje === null || teklif.proje === undefined ? '—' : projeMetni(teklif.proje)} ipucu={`Teklifte "Projeyi değiştir"den değişir.`} /></FormHucre>
            ) : (
              <>
                <FormHucre genislik={yogun ? 'orta' : 'yarim'}>
                  <Secim
                    etiket="Proje" bosSecenek={teklif?.proje === null || teklif?.proje === undefined ? 'Yeni proje (kod otomatik)' : 'Yeni proje aç (kod otomatik)'}
                    secenekler={projeler} disabled={d.firma === null}
                    ipucu={d.firma === null ? 'Önce müşteri seçin.' : 'Teklif ve siparişi aynı projede tutulur.'}
                    {...form.alan('proje')}
                  />
                </FormHucre>
                <FormHucre genislik={yogun ? 'orta' : 'yarim'}><Girdi etiket="Proje adı" autoComplete="off" placeholder={d.proje === '' ? 'Boşsa konu yazılır' : 'Boşsa ad değişmez'} {...form.alan('projeAdi')} /></FormHucre>
              </>
            )}
            <FormHucre genislik="tam"><CokSatir etiket="Açıklama" rows={yogun ? 1 : 2} placeholder="Teknik resim revizyonu, malzeme, kaplama, teslim yeri" {...form.alan('aciklama')} /></FormHucre>
          </FormIzgara>
        </FormBolumu>
      </section>

      <section id="teklif-kalemler" className="tc-sp-bolum" aria-label="Kalemler">
        <FormBolumu baslik={`Kalemler · ${String(d.satirlar.length)} kalem`}>
          <div ref={klavye.kap} className="tc-spk tc-spk-tek" onKeyDown={klavye.tusa}>
          <KalemTablosu
            etiket="Kalem"
            sutunlar={[
              { anahtar: 'kod', baslik: 'Malzeme kodu', genislik: 'orta' },
              { anahtar: 'tanim', baslik: 'Ad ya da tanım', genislik: 'genis', zorunlu: true },
              { anahtar: 'aciklama', baslik: 'Açıklama', genislik: 'orta' },
              { anahtar: 'miktar', baslik: 'Miktar', genislik: 'kisa', zorunlu: true },
              { anahtar: 'birim', baslik: 'Birim', genislik: 'kisa' },
              ...(d.satirlar.some((s) => uyanSatisBirimleri(satisBirimiListesi, s).length > 0) ? [{ anahtar: 'satisBirimi', baslik: 'Satış birimi', genislik: 'kisa' as const }] : []),
              { anahtar: 'yerlilik', baslik: 'Yerlilik (%)', genislik: 'dar' },
              ...(fiyatli ? [{ anahtar: 'fiyat', baslik: `Birim fiyat (${pb})`, genislik: 'kisa' as const }] : []),
              { anahtar: 'proje', baslik: 'Proje', genislik: 'dar' },
              ...(fiyatli ? [{ anahtar: 'tutar', baslik: `Tutar (${pb})`, genislik: 'kisa' as const }] : []),
            ]}
            satirlar={d.satirlar}
            satirAnahtari={(s) => s.anahtar}
            ekle={{ metin: 'Kalem ekle', yap: klavye.ekle }}
            sil={(i) => form.degistir({ satirlar: d.satirlar.filter((_, j) => j !== i) })}
            silinir={() => d.satirlar.length > 1}
            altNot={(s) => (
              <KalemEki
                sigmazsa={[['tanim', s.tanim], ['aciklama', s.aciklama.trim() || (s.kart?.aciklamalar.join(' · ') ?? '')]]}
                notlar={[
                  ...(yazilanKodKartsiz(s) ? [`Kartı yok: ${musteriKoduDegeri(s)} müşteri kodu olarak kaydedilir`]
                    : musteriKoduDegeri(s) === '' ? [] : [`Müşteri kodu: ${musteriKoduDegeri(s)}`]),
                  ...(s.kart === null && s.tanim.trim() !== '' ? [KARTSIZ] : []),
                  ...(s.proje === '' ? [] : [`Proje: ${projeAdi(s.proje)}`]),
                ]}
              />
            )}
            hucre={(s, i, sutun) => {
              switch (sutun) {
                case 'kod': return (
                  <KalemKodu
                    etiket={`Kalem ${i + 1} malzeme kodu`} cokluYapistir={yapistir(i)}
                    kart={s.kart} yazilan={s.kod} yaz={(kod) => satirDegistir(i, { kod })} sec={(kart) => kartSec(i, kart, true)} ilerle={() => klavye.miktaraGec(i)}
                    kayitli={s.musteriKodu}
                    bulunamadi={(k) => { satirDegistir(i, { kodYok: k }); return true; }}
                    birak={() => satirDegistir(i, s.kart === null ? { kod: null, musteriKodu: '' } : { kart: null, kod: null, siparisBirimiId: null, birim: s.kart.birim ?? s.birim })}
                    {...(form.hata(`satirlar.${i}.kart`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.kart`) })}
                  />
                );
                case 'tanim': return (
                  <KalemTanimi
                    etiket={s.kart === null ? `Kalem ${i + 1} tanım` : `Kalem ${i + 1} tanım (isteğe bağlı)`}
                    tanim={s.tanim}
                    tanimYaz={(t) => satirDegistir(i, { tanim: t })}
                    kart={s.kart}
                    sec={(kart) => kartSec(i, kart, false)}
                    ilerle={() => klavye.miktaraGec(i)}
                    {...(form.hata(`satirlar.${i}.tanim`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.tanim`) })}
                  />
                );
                case 'aciklama': return (
                  <Girdi
                    etiket={`Kalem ${i + 1} açıklama`} autoComplete="off" value={s.aciklama}
                    placeholder={s.kart?.aciklamalar.join(' · ')} title={s.aciklama.trim() !== '' ? s.aciklama : s.kart?.aciklamalar.join(' · ')}
                    onChange={(o) => satirDegistir(i, { aciklama: o.target.value })}
                    {...(form.hata(`satirlar.${i}.aciklama`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.aciklama`) })}
                  />
                );
                case 'proje': return (
                  <Secim
                    etiket={`Kalem ${i + 1} proje`} bosSecenek="Aynı" disabled={d.firma === null}
                    title={s.proje === '' ? 'Teklifin projesi' : projeAdi(s.proje)}
                    secenekler={[{ deger: 'yeni', baslik: 'Ayrı yeni proje' }, ...projeler]}
                    value={s.proje}
                    onChange={(o) => satirDegistir(i, { proje: o.target.value })}
                    {...(form.hata(`satirlar.${i}.projeId`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.projeId`) })}
                  />
                );
                case 'miktar': {
                  const karsilik = s.siparisBirimiId === null ? undefined : karsilikMetni(s, satisBirimiListesi.find((b) => b.id === s.siparisBirimiId));
                  return (
                    <div className="tc-sp-kalem-miktar">
                      <Girdi
                        etiket={`Kalem ${i + 1} miktar${miktarEki(satisBirimiListesi.find((b) => b.id === s.siparisBirimiId))}`}
                        required inputMode="decimal" autoComplete="off" value={s.miktar}
                        onChange={(o) => satirDegistir(i, { miktar: o.target.value })}
                        {...(form.hata(`satirlar.${i}.miktar`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.miktar`) })}
                      />
                      {karsilik !== undefined && <span className="tc-sp-karsilik" role="status">{karsilik}</span>}
                    </div>
                  );
                }
                case 'birim': return s.kart !== null
                  ? <Girdi etiket={`Kalem ${i + 1} ${s.siparisBirimiId === null ? 'birim' : 'temel birim'}`} readOnly value={s.kart.birim ?? '—'} />
                  : (
                    <Secim
                      etiket={`Kalem ${i + 1} ${s.siparisBirimiId === null ? 'birim' : 'temel birim'}`}
                      disabled={s.siparisBirimiId !== null}
                      bosSecenek="Birim yok"
                      secenekler={birimSecenekleri(birimler.data?.birimler, s.birim)}
                      value={s.birim}
                      onChange={(o) => satirDegistir(i, { birim: o.target.value })}
                      {...(birimIpucu(birimler.data?.birimler, s.birim) === undefined ? {} : { ipucu: birimIpucu(birimler.data?.birimler, s.birim) })}
                      {...(form.hata(`satirlar.${i}.birim`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.birim`) })}
                    />
                  );
                case 'satisBirimi': return uyanSatisBirimleri(satisBirimiListesi, s).length === 0 ? null : (
                  <Secim
                    etiket={`Kalem ${i + 1} satış birimi`}
                    bosSecenek={`Yok (${kalemBirimi(s)})`}
                    secenekler={uyanSatisBirimleri(satisBirimiListesi, s).map((b) => ({ deger: String(b.id), baslik: b.ad }))}
                    value={s.siparisBirimiId === null ? '' : String(s.siparisBirimiId)}
                    onChange={(o) => satirDegistir(i, { siparisBirimiId: o.target.value === '' ? null : Number(o.target.value) })}
                    {...(form.hata(`satirlar.${i}.siparisBirimiId`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.siparisBirimiId`) })}
                  />
                );
                case 'yerlilik': return karttanOran(s)
                  ? <Girdi etiket={`Kalem ${i + 1} yerlilik (%)`} readOnly value={miktarMetni(s.kart?.yerlilikOrani ?? null)} ipucu="Karttan" />
                  : (
                    <Girdi
                      etiket={`Kalem ${i + 1} yerlilik (%)`} inputMode="decimal" autoComplete="off" placeholder="0-100" value={s.yerlilik}
                      onChange={(o) => satirDegistir(i, { yerlilik: o.target.value })}
                      {...(form.hata(`satirlar.${i}.yerlilikOrani`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.yerlilikOrani`) })}
                    />
                  );
                case 'fiyat': return (
                  <Girdi
                    etiket={`Kalem ${i + 1} birim fiyat (${pb})`} inputMode="decimal" autoComplete="off" value={s.birimFiyat}
                    onChange={(o) => satirDegistir(i, { birimFiyat: o.target.value })}
                    {...(form.hata(`satirlar.${i}.birimFiyat`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.birimFiyat`) })}
                  />
                );
                case 'tutar': return <span className="tc-sp-kalem-tutar">{tutarMetni(tutarlar[i]?.toFixed(2))}</span>;
                default: return null;
              }
            }}
          />
          <p className="tc-spk-ipucu">{`${YAPISTIRMA_IPUCU} Kalem açıklaması müşteri belgesine ve siparişe geçer.`}</p>
          </div>
        </FormBolumu>
      </section>

      {fiyatli && odemeListeleri !== undefined && (
        <section id="teklif-kosullar" className="tc-sp-bolum" aria-label="Koşullar">
          <FormBolumu baslik="Koşullar">
            <div className="tc-sp-izgara tc-sp-kosullar">
              <KosulAlanlari form={form} kdvOranlari={teklif?.kdvSecenekleri.oranlar ?? []} istenenTarih={d.istenenTarih === '' ? null : d.istenenTarih} fiyatlar={kalemFiyatlari(d)} odemeListeleri={odemeListeleri} />
            </div>
          </FormBolumu>
        </section>
      )}

      <GonderimHatasi form={form} cubuklu etiket={kalemAdi} />
      <div className={`tc-sp-kademe-cubuk${altindaFiyat ? ' tc-sp-cubuk-yerinde' : ''}${fiyatli ? ' tc-sp-cubuk-iki' : ''}${verilmis ? ' tc-sp-cubuk-duzenle' : ''}`}>
        <CubukHatasi form={form} />
        {verilmis && <p className="tc-sp-ipucu tc-sp-degisen" role="status" title={degisenMetni}>{degisenMetni}</p>}
        {kirli && !verilmis && <p className="tc-sp-ipucu" role="status">Talepte kaydedilmemiş değişiklik var; sürüm kayıtlı talep üstüne verilir.</p>}
        {fiyatsiz > 0 && <p className="tc-sp-ipucu" role="status">{verilmis ? `${String(fiyatsiz)} kalemin birim fiyatı yok; fiyat girilince sürüm verilir.` : `${String(fiyatsiz)} kalem fiyatsız: yalnız talep açılır.`}</p>}
        <div className="tc-sp-alt-cubuk">
          {fiyatli && (
            <dl className="tc-sp-cubuk-tutar" aria-label="Tutar">
              <div className="tc-sp-cubuk-ek"><dt>{`Teklif tutarı${kdvEki}`}</dt><dd>{toplam === null ? '—' : paraMetni(toplam.toFixed(2), pb)}</dd></div>
              <div><dt>{`İskontolu (%${miktarMetni(sayiGirdisi(d.iskontoOrani) || '0')}${kdvEki})`}</dt><dd>{net === null ? '—' : paraMetni(net.toFixed(2), pb)}</dd></div>
            </dl>
          )}
          {vazgec !== undefined && <Dugme onClick={vazgec} disabled={form.gonderiliyor}>Vazgeç</Dugme>}
          <Dugme tur={altindaFiyat ? 'ikincil' : 'birincil'} type="submit" simge="check" yukleniyor={form.gonderiliyor} disabled={verilmis && fiyatsiz > 0}>{birincil}</Dugme>
        </div>
      </div>
    </form>
  );
}
