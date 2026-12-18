import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BirimSecenekleriCevabi, SiparisBirimi, SiparisBirimleriCevabi, TeklifAyrintiCevabi, TeklifEkleGovdesi, TeklifProjeSecenegi, TeklifProjeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { CokSatir, Dugme, FormBolumu, FormHucre, FormIzgara, Girdi, KalemTablosu, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { FirmaKoduSecimi, kayitliKodIpucu, useFirmaKodlari } from '../../ortak/veri/firma-kodlari.tsx';
import { useForm, useHataOdagi, type AlanHatalari } from '../../ortak/veri/form.ts';
import { anahtarlar } from './anahtarlar.ts';
import { satisBirimiKisa } from './satis-birimi.ts';
import type { SecilenFirma } from './FirmaSecici.tsx';
import { GonderimHatasi } from './GonderimHatasi.tsx';
import { BELIRSIZ_SAYI, belirsizSayi, bosYap, girdiMetni, miktarMetni, paraBirimiSecenekleri, paraMetni, sayiGirdisi } from './gorunum.ts';
import { KalemTanimi } from './KalemTanimi.tsx';
import { secilenKartMetni, type SecilenKart } from './MalzemeSecici.tsx';
import { MusteriArama } from './MusteriArama.tsx';
import { odemeSecimi, type OdemeListeleri } from './odeme-kosulu.ts';
import { KosulAlanlari, kosulGovdesi, kosulHatalari, type KosulDegerleri } from './TeklifKosullari.tsx';
import { eskiyseYenile, useKorumaliGonderim, yazmaIletisi } from './yazma.ts';

interface SatirDegeri {
  anahtar: number;
  // Kalem katalogdan seçilir; kartı henüz açılmamış parça tanımla girilir ve siparişe dönüşmeden kart seçilir.
  kart: SecilenKart | null;
  tanim: string;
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
const bosSatir = (): SatirDegeri => ({ anahtar: ++satirSayaci, kart: null, tanim: '', miktar: '', birim: VARSAYILAN_BIRIM, yerlilik: '', siparisBirimiId: null, birimFiyat: '', proje: '' });
// Yeni teklifte KDV finansın oran listesi gelmeden yazılır (sipariş formundaki gibi); sürüm bu oranla verilir.
const VARSAYILAN_KDV = '20';

function ilkDegerler(t: TeklifAyrintiCevabi | null, odemeListeleri: OdemeListeleri | undefined): Degerler {
  const kosul: KosulDegerleri = {
    iskontoOrani: '0', kdvOrani: VARSAYILAN_KDV, teslimGun: '', terminTarihi: '', gecerlilik: '', musteriNotu: '',
    odeme: odemeSecimi(null, odemeListeleri ?? { cesitler: [], yontemler: [] }),
  };
  if (t === null) return { firma: null, baslik: '', paraBirimi: 'TRY', istenenTarih: '', aciklama: '', proje: '', projeAdi: '', satirlar: [bosSatir()], ...kosul };
  const baslikProjesi = t.proje?.id ?? null;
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
      tanim: s.tanim,
      miktar: girdiMetni(s.siparisBirimi?.miktar ?? s.miktar),
      birim: s.malzemeNo === null ? (s.birim ?? '') : '',
      yerlilik: s.yerlilikOrani === null ? '' : girdiMetni(s.yerlilikOrani),
      siparisBirimiId: s.siparisBirimi?.id ?? null,
      birimFiyat: '',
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

// Talep bilgileri ve kalemler birlikte denetlenir (3829: tek sayfa).
function dogrula(d: Degerler, fiyatli: boolean, odemeListeleri: OdemeListeleri | undefined): AlanHatalari {
  const hata: AlanHatalari = fiyatli && odemeListeleri !== undefined ? kosulHatalari(d, odemeListeleri) : {};
  if (d.firma === null) hata['firma'] = 'Firma seçin.';
  if (d.baslik.trim() === '') hata['baslik'] = 'Başlık zorunlu.';
  if (d.paraBirimi.trim() === '') hata['paraBirimi'] = 'Para birimi zorunlu.';
  d.satirlar.forEach((s, i) => {
    // Malzemeden seçilen kalemde tanım isteğe bağlıdır: boşsa kartın adı gider.
    if (s.kart === null && s.tanim.trim() === '') hata[`satirlar.${i}.tanim`] = 'Malzeme seçin ya da tanımı yazın.';
    if (s.miktar.trim() === '') hata[`satirlar.${i}.miktar`] = 'Miktar zorunlu.';
    else if (belirsizSayi(s.miktar)) hata[`satirlar.${i}.miktar`] = BELIRSIZ_SAYI;
    if (s.yerlilik.trim() !== '' && !yerlilikGecerli(sayiGirdisi(s.yerlilik))) hata[`satirlar.${i}.yerlilikOrani`] = YERLILIK_HATASI;
    if (fiyatli && s.birimFiyat.trim() !== '' && belirsizSayi(s.birimFiyat)) hata[`satirlar.${i}.birimFiyat`] = BELIRSIZ_SAYI;
  });
  return hata;
}

const YERLILIK_HATASI = 'Yerlilik oranı 0 ile 100 arasında, en çok iki ondalıklı olmalı.';
const yerlilikGecerli = (v: string): boolean => /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/.test(v);
// Kartın oranı geçerliyse kalem oranı gönderilmez (sunucu kartınkini yazar).
const karttanOran = (s: SatirDegeri): boolean => s.kart !== null && s.kart.yerlilikOrani !== null;

const alanEsle = (alan: string): string => (alan === 'firmaId' ? 'firma' : alan.replace(/^(satirlar\.\d+)\.malzemeNo$/, '$1.kart'));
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
      ...(s.proje === 'yeni' ? { ayriProje: true } : s.proje === '' ? {} : { projeId: Number(s.proje) }),
    })),
  } satisfies TeklifEkleGovdesi;
}

// Yeni teklifte sürüm yalnız bütün kalemler fiyatlıysa verilir; eksikte talep açılır, fiyat teklifin sayfasında girilir.
const fiyatsizSayisi = (d: Degerler): number => d.satirlar.filter((s) => s.birimFiyat.trim() === '').length;
const kalemTutari = (s: SatirDegeri): number | null => {
  const f = Number(sayiGirdisi(s.birimFiyat)); const m = Number(sayiGirdisi(s.miktar));
  return s.birimFiyat.trim() === '' || s.miktar.trim() === '' || !Number.isFinite(f) || !Number.isFinite(m) ? null : f * m;
};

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
  const fiyatli = teklif === null && fiyatVerir && odemeListeleri !== undefined;
  const [ilk] = useState(() => ilkDegerler(teklif, odemeListeleri));

  const form = useForm<Degerler, TalepSonucu>({
    ilk,
    dogrula: (d) => dogrula(d, fiyatli, odemeListeleri),
    alanEsle,
    hataIletisi: 'Teklif talebi kaydedilemedi.',
    kaydet: async (d) => {
      const govde = govdeKur(d);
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
      if (teklif !== null) bildir('tamam', 'Teklif talebi güncellendi.');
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

  const satirDegistir = (i: number, yama: Partial<SatirDegeri>) =>
    form.degistir({ satirlar: d.satirlar.map((s, j) => (j === i ? { ...s, ...yama } : s)) });
  // Tanımdan aranıp seçilince yazılan metin arama metnidir: kartın adı yazılır.
  // Kart değişince kalemin birimi de değişir; seçili satış birimi yeni birime uymayabilir, yeniden seçilir.
  const kartSec = (i: number, kart: SecilenKart) => satirDegistir(i, { kart, tanim: kart.ad, siparisBirimiId: null });
  // Yeni teklif yoğun çizilir: girilecekler 1280 genişlikte tek ekranda.
  const yogun = teklif === null;
  const birincil = teklif !== null ? 'Talebi kaydet' : fiyatli ? 'Teklifi kaydet' : 'Talebi aç';
  const fiyatsiz = fiyatli ? fiyatsizSayisi(d) : 0;
  const tutarlar = d.satirlar.map(kalemTutari);
  const toplam = tutarlar.some((t) => t === null) ? null : tutarlar.reduce<number>((a, t) => a + (t ?? 0), 0);
  const iskonto = Number(sayiGirdisi(d.iskontoOrani) || '0');
  const net = toplam === null || !Number.isFinite(iskonto) ? null : toplam * (1 - iskonto / 100);
  const pb = d.paraBirimi.trim().toUpperCase();

  return (
    <form ref={kok} className={yogun ? 'tc-sp-form tc-sp-form-yogun' : 'tc-sp-form'} onSubmit={form.gonder} noValidate aria-label={fiyatli ? 'Teklif' : 'Talep'}>
      <section id="teklif-musteri" className="tc-sp-bolum" aria-label="Müşteri ve konu">
        <FormBolumu baslik="Müşteri ve konu">
          <FormIzgara>
            <FormHucre genislik={yogun ? 'orta' : 'yarim'}><MusteriArama deger={d.firma} degistir={firmaSec} {...(form.hata('firma') === undefined ? {} : { hata: form.hata('firma') })} /></FormHucre>
            <FormHucre genislik={yogun ? 'orta' : 'yarim'}><Girdi etiket="Konu" required autoComplete="off" placeholder="Örnek: 2027 yılı braket ihtiyacı" {...form.alan('baslik')} /></FormHucre>
            <FormHucre genislik="kisa"><Girdi etiket="İstenen teslim tarihi" type="date" {...form.alan('istenenTarih')} /></FormHucre>
            <FormHucre genislik="kisa"><Secim etiket="Para birimi" required secenekler={paraBirimiSecenekleri(d.paraBirimi)} {...form.alan('paraBirimi')} /></FormHucre>
            {firmaKodlari.length > 0 && <FormHucre genislik="kisa"><FirmaKoduSecimi deger={firmaKodu} degistir={firmaKoduYaz} kilitli={teklif !== null} {...(teklif === null ? {} : { ipucu: kayitliKodIpucu('Teklif', teklif.no, teklif.firmaKodu) })} /></FormHucre>}
            <FormHucre genislik={yogun ? 'orta' : 'yarim'}>
              <Secim
                etiket="Proje" bosSecenek={teklif?.proje === null || teklif?.proje === undefined ? 'Yeni proje (kod otomatik)' : 'Yeni proje aç (kod otomatik)'}
                secenekler={projeler} disabled={d.firma === null}
                ipucu={d.firma === null ? 'Önce müşteri seçin.' : 'Teklif ve siparişi aynı projede tutulur.'}
                {...form.alan('proje')}
              />
            </FormHucre>
            <FormHucre genislik={yogun ? 'orta' : 'yarim'}><Girdi etiket="Proje adı" autoComplete="off" placeholder={d.proje === '' ? 'Boşsa konu yazılır' : 'Boşsa ad değişmez'} {...form.alan('projeAdi')} /></FormHucre>
            <FormHucre genislik="tam"><CokSatir etiket="Açıklama" rows={yogun ? 1 : 2} placeholder="Teknik resim revizyonu, malzeme, kaplama, teslim yeri" {...form.alan('aciklama')} /></FormHucre>
          </FormIzgara>
        </FormBolumu>
      </section>

      <section id="teklif-kalemler" className="tc-sp-bolum" aria-label="Kalemler">
        <FormBolumu baslik={`Kalemler · ${String(d.satirlar.length)} kalem`}>
          <KalemTablosu
            etiket="Kalem"
            sutunlar={[
              { anahtar: 'tanim', baslik: 'Tanım ya da malzeme kartı', genislik: 'genis', zorunlu: true },
              { anahtar: 'miktar', baslik: 'Miktar', genislik: 'kisa', zorunlu: true },
              { anahtar: 'birim', baslik: 'Birim', genislik: 'kisa' },
              ...(d.satirlar.some((s) => uyanSatisBirimleri(satisBirimiListesi, s).length > 0) ? [{ anahtar: 'satisBirimi', baslik: 'Satış birimi', genislik: 'kisa' as const }] : []),
              { anahtar: 'yerlilik', baslik: 'Yerlilik (%)', genislik: 'dar' },
              ...(fiyatli ? [{ anahtar: 'fiyat', baslik: `Birim fiyat (${pb})`, genislik: 'kisa' as const }, { anahtar: 'tutar', baslik: 'Tutar', genislik: 'kisa' as const }] : []),
            ]}
            satirlar={d.satirlar}
            satirAnahtari={(s) => s.anahtar}
            ekle={{ metin: 'Kalem ekle', yap: () => form.degistir({ satirlar: [...d.satirlar, bosSatir()] }) }}
            sil={(i) => form.degistir({ satirlar: d.satirlar.filter((_, j) => j !== i) })}
            silinir={() => d.satirlar.length > 1}
            hucre={(s, i, sutun) => {
              switch (sutun) {
                case 'tanim': return (
                  <div className="tc-sp-kalem-tanim">
                    <KalemTanimi
                      etiket={s.kart === null ? `Kalem ${i + 1} tanım` : `Kalem ${i + 1} tanım (isteğe bağlı)`}
                      tanim={s.tanim}
                      tanimYaz={(t) => satirDegistir(i, { tanim: t })}
                      kartAdi={s.kart?.ad ?? null}
                      sec={(kart) => kartSec(i, kart)}
                      {...(form.hata(`satirlar.${i}.tanim`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.tanim`) })}
                    />
                    <div className="tc-sp-kart-sec">
                      {s.kart !== null && <Dugme aria-label={`Kalem ${i + 1} kartını kaldır`} simge="x" onClick={() => satirDegistir(i, { kart: null, siparisBirimiId: null })} />}
                      <span className={form.hata(`satirlar.${i}.kart`) === undefined ? 'tc-sp-secili' : 'tc-sp-secili tc-sp-hata'} role={form.hata(`satirlar.${i}.kart`) === undefined ? undefined : 'alert'}>
                        {form.hata(`satirlar.${i}.kart`) ?? (s.kart === null ? 'Kartsız kalem: siparişe dönüşmeden malzeme seçilir.' : secilenKartMetni(s.kart))}
                      </span>
                    </div>
                    {/* 4612 a: kalemin projesi tanımın altında ikinci satır; ayrı sütunda 1280'de seçili değer okunmuyordu. */}
                    <div className="tc-sp-kalem-proje">
                      <span className="tc-sp-ipucu" aria-hidden="true">Proje</span>
                      <Secim
                        etiket={`Kalem ${i + 1} proje`} bosSecenek="Teklifin projesi" disabled={d.firma === null}
                        secenekler={[{ deger: 'yeni', baslik: 'Ayrı yeni proje' }, ...projeler]}
                        value={s.proje}
                        onChange={(o) => satirDegistir(i, { proje: o.target.value })}
                        {...(form.hata(`satirlar.${i}.projeId`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.projeId`) })}
                      />
                    </div>
                  </div>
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
                case 'tutar': return <span className="tc-sp-kalem-tutar">{tutarlar[i] === null || tutarlar[i] === undefined ? '—' : paraMetni(tutarlar[i].toFixed(2), pb)}</span>;
                default: return null;
              }
            }}
          />
        </FormBolumu>
      </section>

      {fiyatli && odemeListeleri !== undefined && (
        <section id="teklif-kosullar" className="tc-sp-bolum" aria-label="Koşullar">
          <FormBolumu baslik="Koşullar">
            <div className="tc-sp-izgara tc-sp-kosullar">
              <KosulAlanlari form={form} kdvOranlari={[]} istenenTarih={d.istenenTarih === '' ? null : d.istenenTarih} odemeListeleri={odemeListeleri} />
            </div>
          </FormBolumu>
        </section>
      )}

      <div className={`tc-sp-kademe-cubuk${altindaFiyat ? ' tc-sp-cubuk-yerinde' : ''}${fiyatli ? ' tc-sp-cubuk-iki' : ''}`}>
        <GonderimHatasi form={form} etiket={kalemAdi} />
        {kirli && <p className="tc-sp-ipucu" role="status">Talepte kaydedilmemiş değişiklik var; sürüm kayıtlı talep üstüne verilir.</p>}
        {fiyatsiz > 0 && <p className="tc-sp-ipucu" role="status">{`${String(fiyatsiz)} kalem fiyatsız: yalnız talep açılır.`}</p>}
        <div className="tc-sp-alt-cubuk">
          {fiyatli && (
            <dl className="tc-sp-cubuk-tutar" aria-label="Tutar">
              <div className="tc-sp-cubuk-ek"><dt>Teklif tutarı</dt><dd>{toplam === null ? '—' : paraMetni(toplam.toFixed(2), pb)}</dd></div>
              <div><dt>{`İskontolu (%${miktarMetni(sayiGirdisi(d.iskontoOrani) || '0')})`}</dt><dd>{net === null ? '—' : paraMetni(net.toFixed(2), pb)}</dd></div>
            </dl>
          )}
          {vazgec !== undefined && <Dugme onClick={vazgec} disabled={form.gonderiliyor}>Vazgeç</Dugme>}
          <Dugme tur={altindaFiyat ? 'ikincil' : 'birincil'} type="submit" simge="check" yukleniyor={form.gonderiliyor}>{birincil}</Dugme>
        </div>
      </div>
    </form>
  );
}
