import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import { ELLE_ENGEL_ADI } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import type { AcikSiparisSatirlariCevabi, AsimOnayi, FasonFazlasiKalemi, FasonIsleriCevabi, FasonMalzemeCevabi, FasonMalzemeKalemi, KabulAsimi, MalKabulCevabi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import type { FasonHareketiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import {
  Dugme, FasonFazlasiPenceresi, fasonFazlasiBilgisi, fasonFazlasiSonucu, fasonFazlasiniOnayla, fasonMalzemesiBilgisi, FasonMalzemesiPenceresi, fasonMalzemesiniYanitla, Rozet, Secim, useBildirim, type FormOzetSatiri,
} from '../../ortak/arayuz/index.ts';
import { sayiYaz } from '../../ortak/arayuz/durum.ts';
import { KabulAsimiPenceresi, kabulAsimiBilgisi } from '../../ortak/arayuz/KabulAsimi.tsx';
import { AgHatasi, ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { FasonFirmaAlani } from './FasonFirmaAlani.tsx';
import { fasonAdetleri, fasonFirmaHatasi, fasonSatiriHatalari, type FasonFirmaSecimi } from './fason-satiri.ts';
import { tasinamayanUyarisi } from './fason-uyari.ts';
import {
  BOS_TASLAK, adimBasligi, elleEngelleri, elleKomutGonder, emirSecenekBasligi, hatadanSonraKimlik, taslakGovdesi, taslakHatalari, yazilanEmir,
  type ElleEngelSatiri, type GirisAlani, type GirisTaslagi,
} from './uretim-akisi-giris.ts';
import { UretimAkisiAdimIsi, adimSayilmaz, fasonYetkileri } from './UretimAkisiAdimIsi.tsx';
import { UretimEkleFormu, type EkSoru } from './UretimEkleFormu.tsx';
import { uretimEkleOzeti } from './uretim-ekle-ozeti.ts';

// 5425: "Üretim ekle" formunun durumu ve yazması; alanları UretimEkleFormu.tsx çizer. Normal giriş terminal komutlarından geçer (4248 E1),
// fason adımında gidiş ve dönüş yazılır (4560), dış kontrol adımı yazılmaz (4394 D3).

type ElleEmri = ElleHareketSecenekleri['emirler'][number];
type ElleAdimi = ElleEmri['adimlar'][number];

export const useElleSecenekleri = (acik: boolean) => useQuery({
  queryKey: [...anahtarlar.hepsi, 'uretim-akisi', 'elle-hareket-secenekleri'] as const,
  queryFn: () => api.get<ElleHareketSecenekleri>('/adimli-emirler/elle-hareket/secenekler'),
  enabled: acik,
});

// 4394: adımın kalanı (giren - girilen); giren elle girişin aşım sınırıyla aynı hesaptır (sunucu). Fason ve dış kontrol adımında yoktur.
const adimKalani = (a: ElleAdimi | undefined): { giren: number; girilen: number; kalan: number } | null =>
  (a === undefined || adimSayilmaz(a) ? null : { giren: a.giren, girilen: a.girilen, kalan: Math.max(a.giren - a.girilen, 0) });

// Fasonun iki komutu (gidiş, dönüş) ayrı istek kimliği taşır; gidiş yazıldıysa ikinci Kaydet onu yeniden yazmaz.
// hizmet: işin birden çok açık hizmet sipariş satırı varsa seçilen. firma undefined iken siparişin kayıtlı tedarikçisi öneri olarak gelir.
// donusOnayi (4820, 4827): onaylı dönüşün cevabı yitirildiyse sonraki Kaydet aynı gövdeyi aynı kimlikle yineler; yeni gövde ikinci dönüş olurdu.
interface DonusOnayi { asimOnayi?: AsimOnayi[]; fazlalar?: readonly FasonFazlasiKalemi[]; malzemeler?: FasonMalzemeCevabi[] }
interface FasonDurumu { gidisKimligi: string; donusKimligi: string; gidisYazildi: boolean; hizmet: string; firma?: FasonFirmaSecimi | null; donusOnayi?: DonusOnayi | undefined }
const yeniFasonDurumu = (): FasonDurumu => ({ gidisKimligi: yeniIstekKimligi(), donusKimligi: yeniIstekKimligi(), gidisYazildi: false, hizmet: '' });

// kimlik: tekrar korumalı komutun istek kimliği; alan değişince ve kesin retten sonra yenilenir (4269).
// engeller: "Uyarıyla geç" engelleri (4275); onaylanınca aynı giriş engelOnayi ile gider.
interface Taslak { d: GirisTaslagi; kimlik: string; fason: FasonDurumu; ret: string | null; engeller: readonly ElleEngelSatiri[] | null }
const yeniTaslak = (on: Partial<GirisTaslagi>): Taslak => ({ d: { ...BOS_TASLAK, ...on }, kimlik: yeniIstekKimligi(), fason: yeniFasonDurumu(), ret: null, engeller: null });

const LISTEDE_YOK = 'Listede yok; listeden seçin';
const makineBasligi = (m: { kod: string; ad: string }) => (m.ad === m.kod ? m.kod : `${m.kod} ${m.ad}`);
const turEki = (a: ElleAdimi) => (a.tur === 'fason' ? ' · fason' : a.muayene === true ? ' · kaynağında muayene' : a.tur === 'dis-kontrol' ? ' · dış kontrol' : '');

// Firma yalnız gidişte gerekir; yazılı firma formda değişmez.
function firmaSatiri(f: NonNullable<ElleAdimi['fasonFirma']>, secim: FasonFirmaSecimi | null | undefined, hata: string | undefined): FormOzetSatiri {
  if (f.id !== null) return { ad: 'Firma', deger: f.ad ?? `#${String(f.id)}`, varsayilan: 'operasyondan', git: 'firma' };
  if (secim === undefined || secim === null) return { ad: 'Firma', deger: null, zorunlu: hata !== undefined, git: 'firma' };
  if (hata !== undefined) return { ad: 'Firma', deger: secim.ad, varsayilan: 'onay gerekir', git: 'firma' };
  return { ad: 'Firma', deger: secim.ad, git: 'firma', ...(secim.id === String(f.siparis?.firmaId ?? '') ? { varsayilan: 'siparişten' } : {}) };
}

export function UretimEkle({ on, kapat }: { on: Partial<GirisTaslagi>; kapat: () => void }) {
  const [t, setT] = useState<Taslak>(() => yeniTaslak(on));
  const [kaydediliyor, setKaydediliyor] = useState(false);
  // Durum yeniden çizimle gelir; aynı anda iki basış (Ctrl+Enter ve düğme) onu göremez.
  const mesgul = useRef(false);
  // Soruların onayı, basılan düğmenin ("Kaydet" ya da "Kaydet ve yeni") işini sürdürür.
  const [sonraYeni, setSonraYeni] = useState(false);
  // verilen: sorulan istekte zaten verilmiş onay; iki soru art arda gelirse ikincinin cevabı ilkini düşürmez.
  const [kabulAsimi, setKabulAsimi] = useState<{ asimlar: readonly KabulAsimi[]; verilen: DonusOnayi | undefined } | null>(null);
  const [malzemeSorusu, setMalzemeSorusu] = useState<{ kalemler: readonly FasonMalzemeKalemi[]; verilen: DonusOnayi | undefined } | null>(null);
  const [donusSorusu, setDonusSorusu] = useState<{ kalemler: readonly FasonFazlasiKalemi[]; verilen: DonusOnayi | undefined } | null>(null);
  const [aranan, setAranan] = useState('');
  const [kayitNo, setKayitNo] = useState(0);
  const yetki = useYetki();
  const bildirim = useBildirim();
  const istemci = useQueryClient();
  const secenekler = useElleSecenekleri(true);
  const sec = secenekler.data;

  const emirBul = (id: string) => sec?.emirler.find((e) => String(e.id) === id);
  const adimBul = (emirId: string, adimId: string) => emirBul(emirId)?.adimlar.find((a) => String(a.id) === adimId);
  // 4270: üreten, adımın istasyonunda çalışabilen operatörlerdir (sunucu süzer); adım seçilmeden bütün operatörler.
  const uretenler = (emirId: string, adimId: string) => {
    const izinli = adimBul(emirId, adimId)?.operatorIdleri;
    return (sec?.operatorler ?? []).filter((k) => izinli === undefined || izinli.includes(k.id)).map((k) => ({ deger: String(k.id), baslik: k.ad }));
  };
  const emir = emirBul(t.d.emir);
  const adim = adimBul(t.d.emir, t.d.adim);
  const fason = adim?.tur === 'fason';
  const sayilmaz = adimSayilmaz(adim) && !fason;
  const fasonYetkisi = fasonYetkileri(yetki);
  // Fason dönüşünün hizmet sipariş satırları (Mal kabul'deki liste).
  const hizmetler = (useQuery({
    queryKey: [...anahtarlar.hepsi, 'fason-donus', 'satirlar'] as const,
    queryFn: () => api.get<AcikSiparisSatirlariCevabi>('/stok/acik-siparis-satirlari'), enabled: fason,
  }).data?.satirlar ?? []).filter((x) => adim !== undefined && x.isEmriId === adim.id);

  const yaz = (a: GirisAlani, v: string) => {
    setT((o) => {
      const d = { ...o.d, [a]: v };
      let f = o.fason;
      if (a === 'emir') {
        const adimlar = emirBul(v)?.adimlar ?? [];
        // Tek adımlı emirde adım kendiliğinden seçilir (4270).
        d.adim = adimlar.length === 1 ? String(adimlar[0]!.id) : '';
      }
      if (a === 'emir' || a === 'adim') {
        // Boş makine adımın atanmış makinesidir (sunucu da öyle seçer). Üreten adımın listesinde değilse bırakılır; tek aday varsa seçilir (4270).
        d.makine = '';
        f = yeniFasonDurumu();
        const adaylar = uretenler(d.emir, d.adim);
        if (!adaylar.some((x) => x.deger === d.ureten)) d.ureten = '';
        if (d.ureten === '' && d.adim !== '' && adaylar.length === 1) d.ureten = adaylar[0]!.deger;
      }
      if (a === 'hurda' && Number(v === '' ? '0' : v) === 0) d.neden = '';
      return { d, kimlik: yeniIstekKimligi(), fason: f, ret: null, engeller: null };
    });
  };

  const hatalar = (): Partial<Record<GirisAlani, string>> => {
    if (fason) return fasonSatiriHatalari(t.d, adim.fason ?? { gonderilebilir: 0, gonderilen: 0, donen: 0 }, fasonYetkisi.gidis && !t.fason.gidisYazildi);
    if (sayilmaz) return {};
    const h = taslakHatalari(t.d, new Date());
    // Listeden "ekle" ile açılan form emri seçili getirir; seçenekler gelmeden operasyonun türü bilinmez, yanlış komut giderdi.
    if (sec === undefined && t.d.emir !== '') h.emir = secenekler.isError ? 'Emir listesi okunamadı' : 'Emir listesi okunuyor';
    // Emir ya da operasyon form açıkken bitip listeden düşebilir.
    else if (sec !== undefined && t.d.emir !== '' && emir === undefined) h.emir = LISTEDE_YOK;
    else if (emir !== undefined && t.d.adim !== '' && adim === undefined) h.adim = LISTEDE_YOK;
    return h;
  };
  const adetler = fason ? fasonAdetleri(t.d) : null;
  // Dönüş yazılacak ve işin birden çok açık hizmet satırı varken seçim zorunludur.
  const hizmetHatasi = adetler !== null && adetler.saglam + adetler.hurda > 0 && hizmetler.length > 1 && !hizmetler.some((x) => String(x.id) === t.fason.hizmet)
    ? 'Hizmet sipariş satırını seçin' : undefined;
  // 4668 D1: firması seçilmemiş adıma gidiş firmayla yazılır.
  const firmaHatasi = fason && adim.fasonFirma?.id === null && !t.fason.gidisYazildi ? fasonFirmaHatasi(adetler?.giden ?? 0, t.fason.firma ?? null) ?? undefined : undefined;

  // Önce gidiş (Fasona gönder), sonra dönüş (Mal kabul fason dönüşü; hizmet satırı yoksa siparişsiz, bağ Mal kabul'de kurulur: 4560 D3).
  // engelOnayi: gönderilebilir aşımında "Uyarıyla geç" onayı; kesin retten sonra gidişin kimliği yenilenir.
  // donusOnayi: dönüş hizmet siparişini aşıyorsa (4820), firmada görünenden çoksa (4827) ya da malzemesi stoktan düşülmemişse (5464) sunucu
  // yazmadan sorar; onay görülen sayılardır.
  const fasonYaz = async (e: ElleEmri, a: ElleAdimi, onay: boolean, donusOnayi?: DonusOnayi): Promise<void> => {
    const n = fasonAdetleri(t.d)!;
    let f = t.fason;
    const onaylanan = donusOnayi ?? f.donusOnayi;
    const tut = (x: FasonDurumu) => { f = x; setT((o) => ({ ...o, fason: x })); };
    if (n.giden > 0 && !f.gidisYazildi) {
      const secilen = f.firma ?? null;
      // Firma gidişle aynı işlemde yazılır (işaretsiz tedarikçi onayla işaretlenir).
      const firma = a.fasonFirma?.id === null && secilen !== null ? { firmaId: Number(secilen.id), ...(secilen.fason ? {} : { fasonIsaretle: secilen.isaretle }) } : {};
      const yol = `/adimli-emirler/${String(e.id)}/is-emirleri/${String(a.id)}/fason-gidis`;
      const c = await tekrarKorumaliGonder((d) => api.post<FasonHareketiCevabi>(yol, { adet: n.giden, engelOnayi: onay, ...firma }, d), { istekKimligi: f.gidisKimligi })
        .catch((h: unknown) => { tut({ ...f, gidisKimligi: hatadanSonraKimlik(h, f.gidisKimligi) }); throw h; });
      tut({ ...f, gidisYazildi: true });
      if ((c.tasinamayan ?? 0) > 0) bildirim.bildir('hata', tasinamayanUyarisi(e.no, c.tasinamayan!));
      if (c.uyari !== undefined) bildirim.bildir('uyari', c.uyari);
    }
    if (n.saglam + n.hurda === 0) return;
    try {
      const hizmet = hizmetler.length === 1 ? hizmetler[0] : hizmetler.find((x) => String(x.id) === f.hizmet);
      const is = (await api.get<FasonIsleriCevabi>(`/stok/fason-isleri?isEmriId=${String(a.id)}`)).isler.find((x) => x.isEmriId === a.id);
      if (is === undefined) throw new Error('Fason işi firmada görünmüyor; dönüş yazılamadı.');
      // Ret edilen parça ile hasarlı parça ayrı yazılır; bu formda tek "hurda" alanı vardır.
      if ((is.muayene?.ret ?? 0) > 0 && n.hurda > 0) throw new Error(`Firmada muayenede ret edilmiş ${String(is.muayene!.ret)} parça var. Ret edilen ile hasarlı parça ayrı yazılır; dönüşü Mal kabul ekranından girin.`);
      const govde: MalKabulGovdesi = {
        tur: 'satin_alma',
        satirlar: [{
          malzemeId: is.donenKart.malzemeId, miktar: String(n.saglam), parti: null, ...(hizmet === undefined ? {} : { siparisSatirId: hizmet.id }),
          fasonIsi: { isEmriId: a.id, ...(n.hurda > 0 ? { hasarAdet: n.hurda } : {}), ...(onaylanan?.malzemeler === undefined ? {} : { malzemeler: onaylanan.malzemeler }) }, ambalaj: null,
        }],
        ...(onaylanan?.asimOnayi ? { asimOnayi: onaylanan.asimOnayi } : {}),
      };
      const kabul = await tekrarKorumaliGonder((d) => api.post<MalKabulCevabi>('/stok/mal-kabul', onaylanan?.fazlalar === undefined ? govde : fasonFazlasiniOnayla(govde, onaylanan.fazlalar), d), { istekKimligi: f.donusKimligi })
        .catch((h: unknown) => { tut({ ...f, donusOnayi: yenidenDenenebilirMi(h) ? onaylanan : undefined }); throw h; });
      for (const u of kabul.uyarilar ?? []) bildirim.bildir('uyari', `${e.no}: ${u}`);
      const fazla = fasonFazlasiSonucu(kabul.fasonFazlalari);
      if (fazla !== null) bildirim.bildir('bilgi', fazla);
      if (hizmet === undefined) bildirim.bildir('bilgi', `${e.no}: dönüş yazıldı; hizmet sipariş bağı bekliyor (Mal kabul).`);
    } catch (h) {
      if (!f.gidisYazildi) throw h;
      throw new Error(`Gidiş yazıldı, dönüş yazılmadı: ${hataIletisi(h, 'dönüş yazılamadı.')}`, { cause: h });
    }
  };

  const kaydet = async (yeni: boolean, onay: { engel?: boolean; donus?: DonusOnayi } = {}): Promise<void> => {
    if (mesgul.current || sayilmaz) return;
    mesgul.current = true;
    setSonraYeni(yeni);
    setKaydediliyor(true);
    try {
      if (emir !== undefined && adim !== undefined && fason) {
        const verilen = onay.donus ?? t.fason.donusOnayi;
        try {
          await fasonYaz(emir, adim, onay.engel === true, onay.donus);
        } catch (h) {
          // Aşım ve fazla soruları asıl hatadadır; "Gidiş yazıldı" sarmalı nedeni taşır.
          const neden = h instanceof Error && h.cause !== undefined ? h.cause : h;
          const asimlar = kabulAsimiBilgisi(neden);
          const kalemler = fasonFazlasiBilgisi(neden);
          const malzemeler = fasonMalzemesiBilgisi(neden);
          if (asimlar !== null) setKabulAsimi({ asimlar, verilen });
          else if (kalemler !== null) setDonusSorusu({ kalemler, verilen });
          else if (malzemeler !== null) setMalzemeSorusu({ kalemler: malzemeler, verilen });
          throw h;
        }
        bildirim.bildir('tamam', 'Fason hareketi yazıldı.');
      } else {
        const g = taslakGovdesi(t.d, new Date());
        if (g === null) return;
        const c = await elleKomutGonder({ tur: 'hareket', emirId: g.emirId, govde: onay.engel === true ? { ...g.govde, engelOnayi: true } : g.govde }, t.kimlik);
        bildirim.bildir('tamam', 'Üretim girişi yazıldı.');
        if (c.uyari !== null) bildirim.bildir('bilgi', c.uyari);
      }
    } catch (h) {
      const ret = h instanceof ApiHatasi || h instanceof AgHatasi || !(h instanceof Error) ? hataIletisi(h, 'Kayıt yazılamadı.') : h.message;
      setT((o) => ({ ...o, ret, engeller: elleEngelleri(h), kimlik: hatadanSonraKimlik(h, o.kimlik) }));
      return;
    } finally {
      mesgul.current = false;
      setKaydediliyor(false);
    }
    if (yeni) {
      setT((o) => yeniTaslak({ emir: o.d.emir, adim: o.d.adim, ureten: o.d.ureten, makine: o.d.makine }));
      setKayitNo((n) => n + 1);
    } else kapat();
    void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
  };
  const formuKapat = () => {
    // Gidişi yazılmış, dönüşü yazılmamış form kapanırsa liste gidişi göstersin.
    if (t.fason.gidisYazildi) void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
    kapat();
  };

  const kalan = adimKalani(adim);
  // Yazılan numarayla aynı olan emir üste gelir: Enter ilk satırı seçer ve kısa numara başka emrin içinde de geçebilir (4809).
  const aynisi = yazilanEmir(aranan, sec?.emirler ?? []);
  const emirler = aynisi === undefined ? sec?.emirler ?? [] : [aynisi, ...(sec?.emirler ?? []).filter((e) => e !== aynisi)];
  const ekSorular: EkSoru[] = [];
  const fasonFirma = fason ? adim.fasonFirma ?? null : null;
  if (fasonFirma !== null) {
    ekSorular.push({
      anahtar: 'firma', hata: firmaHatasi, ozet: firmaSatiri(fasonFirma, t.fason.firma, firmaHatasi), ciz: (hata) => (
        <FasonFirmaAlani etiket="Firma" f={fasonFirma} secim={t.fason.firma} yazabilir={yetki.var('uretim-emirleri.duzenle')} hata={hata}
          sec={(x) => { setT((o) => ({ ...o, fason: { ...o.fason, firma: x } })); }} />
      ),
    });
  }
  if (hizmetler.length > 1) {
    const secili = hizmetler.find((x) => String(x.id) === t.fason.hizmet);
    ekSorular.push({
      ozet: { ad: 'Hizmet siparişi', deger: secili?.siparisNo ?? null, zorunlu: hizmetHatasi !== undefined, git: 'hizmet' },
      anahtar: 'hizmet', hata: hizmetHatasi, ciz: (hata) => (
        <Secim etiket="Dönüşün hizmet sipariş satırı" value={t.fason.hizmet} bosSecenek="Seçin" hata={hata}
          secenekler={hizmetler.map((x) => ({ deger: String(x.id), baslik: `${x.siparisNo} · ${x.tedarikciAdi} · kalan ${x.kalanMiktar} ${x.birim}` }))}
          onChange={(o) => { const hizmet = o.target.value; setT((y) => ({ ...y, fason: { ...y.fason, hizmet } })); }} />
      ),
    });
  }
  // Siparişten gelen öneri kişinin yazdığı bilgi sayılmaz; seçtiği firma ve hizmet satırı sayılır.
  const firmaSecildi = t.fason.firma != null && t.fason.firma.id !== String(fasonFirma?.siparis?.firmaId ?? '');
  const adimlar = (emir?.adimlar ?? []).map((a) => ({ deger: String(a.id), baslik: `${adimBasligi(a)}${turEki(a)}` }));
  const makineler = (adim?.makineler ?? []).map((m) => ({ deger: String(m.id), baslik: makineBasligi(m) }));
  const nedenler = (sec?.hurdaNedenleri ?? []).map((n) => ({ deger: String(n.id), baslik: n.ad }));
  const tur = fason ? 'fason' : sayilmaz ? 'sayilmaz' : 'uretim';
  const alanHatalari = hatalar(), adaylar = uretenler(t.d.emir, t.d.adim), atananMakine = String(adim?.makineId ?? '');
  const fasonGidis = fasonYetkisi.gidis && !t.fason.gidisYazildi;
  // Onay beklerken yazmanın tek yolu kutudaki "Onaylayıp yaz"dır; bir alan değişirse engel kalkar ve Kaydet açılır.
  const kapaliNedeni = sayilmaz ? 'Karar Kalite Merkezi\'nde girilir.' : t.engeller !== null ? 'Onay bekliyor.' : fason && !fasonGidis && !fasonYetkisi.donus ? 'Fason hareketi yazma yetkiniz yok.' : null;
  const gidisNotu = t.fason.gidisYazildi ? 'Gidiş yazıldı.' : undefined;
  return (
    <>
      <UretimEkleFormu
        d={t.d} hatalar={alanHatalari} ekSorular={ekSorular} yaz={yaz} kayitNo={kayitNo} kaydediliyor={kaydediliyor} ret={t.engeller === null ? t.ret : null}
        emirler={emirler.map((e) => ({ deger: String(e.id), baslik: emirSecenekBasligi(e) }))} emirAra={setAranan}
        adimlar={adimlar} uretenler={adaylar} makineler={makineler} nedenler={nedenler} atananMakine={atananMakine}
        tur={tur} fasonGidis={fasonGidis} fasonDonus={fasonYetkisi.donus} ekDolu={firmaSecildi || t.fason.hizmet !== ''} kapali={kapaliNedeni !== null}
        ozet={uretimEkleOzeti({
          d: t.d, hatalar: alanHatalari, tur, liste: sec !== undefined ? 'hazir' : secenekler.isError ? 'okunamadi' : 'okunuyor', emirNo: emir?.no ?? null,
          adimlar, uretenler: adaylar, makineler, nedenler, atananMakine, kalan: kalan?.kalan ?? null, gidisYazildi: t.fason.gidisYazildi, fasonGidis,
          ekSatirlar: ekSorular.map((x) => x.ozet), kapaliNedeni, simdi: new Date(),
        })}
        bilgi={emir === undefined || adim === undefined ? null : (
          <>
            {kalan !== null && (
              <p className="tc-ue-kalan">
                {kalan.giren === 0 ? 'Önceki operasyon parça vermedi.' : <>Giren {sayiYaz(kalan.giren)}, girilen {sayiYaz(kalan.girilen)}, <b>kalan {sayiYaz(kalan.kalan)}</b>.</>}
                {' '}Emir adedi {sayiYaz(emir.adet)}, {emir.siparis === null ? 'siparişsiz' : `sipariş adedi ${sayiYaz(Number(emir.siparis.adet))}`}.
              </p>
            )}
            <UretimAkisiAdimIsi emirId={emir.id} emirNo={emir.no} a={adim} />
          </>
        )}
        engel={t.engeller === null ? null : (
          <div className="tc-ua-taslak-onay" role="alert">
            <Rozet ton="uyari">Onay bekliyor</Rozet>
            <ul aria-label="Uyarıyla geçilecek engeller">{t.engeller.map((e) => <li key={`${e.kod}-${e.metin}`}><b>{ELLE_ENGEL_ADI[e.kod]}</b> {e.metin}</li>)}</ul>
            <Dugme tur="birincil" simge="check" disabled={kaydediliyor} onClick={() => { void kaydet(sonraYeni, { engel: true }); }}>Onaylayıp yaz</Dugme>
          </div>
        )}
        kaydet={(yeni) => { void kaydet(yeni); }} kapat={formuKapat} />
      <KabulAsimiPenceresi asimlar={kabulAsimi?.asimlar ?? null} yazilan={gidisNotu} yukleniyor={kaydediliyor} vazgec={() => { setKabulAsimi(null); }}
        onayla={(asimOnayi) => { const v = kabulAsimi?.verilen; setKabulAsimi(null); void kaydet(sonraYeni, { donus: { ...v, asimOnayi } }); }} />
      <FasonFazlasiPenceresi kalemler={donusSorusu?.kalemler ?? null} yazilan={gidisNotu} yukleniyor={kaydediliyor} vazgec={() => { setDonusSorusu(null); }}
        onayla={() => { if (donusSorusu === null) return; const { kalemler, verilen } = donusSorusu; setDonusSorusu(null); void kaydet(sonraYeni, { donus: { ...verilen, fazlalar: kalemler } }); }} />
      <FasonMalzemesiPenceresi kalemler={malzemeSorusu?.kalemler ?? null} yazilan={gidisNotu} yenilendi={malzemeSorusu?.verilen?.malzemeler !== undefined} yukleniyor={kaydediliyor} vazgec={() => { setMalzemeSorusu(null); }}
        onayla={(kararlar) => { if (malzemeSorusu === null) return; const { kalemler, verilen } = malzemeSorusu; setMalzemeSorusu(null); void kaydet(sonraYeni, { donus: fasonMalzemesiniYanitla(verilen ?? {}, kalemler, kararlar) }); }} />
    </>
  );
}
