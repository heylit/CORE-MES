import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BirimSecenekleriCevabi, SiparisBirimi, SiparisBirimleriCevabi, TeklifAyrintiCevabi, TeklifEkleGovdesi } from '#paylasilan/sozlesme/siparisler.ts';
import { CokSatir, Dugme, FormBolumu, FormHucre, FormIzgara, Girdi, KalemTablosu, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { FirmaKoduSecimi, kayitliKodIpucu, useFirmaKodlari } from '../../ortak/veri/firma-kodlari.tsx';
import { useForm, useHataOdagi, type AlanHatalari } from '../../ortak/veri/form.ts';
import { anahtarlar } from './anahtarlar.ts';
import { satisBirimiKisa } from './satis-birimi.ts';
import type { SecilenFirma } from './FirmaSecici.tsx';
import { GonderimHatasi } from './GonderimHatasi.tsx';
import { BELIRSIZ_SAYI, belirsizSayi, bosYap, girdiMetni, miktarMetni, paraBirimiSecenekleri, sayiGirdisi } from './gorunum.ts';
import { KalemTanimi } from './KalemTanimi.tsx';
import { secilenKartMetni, type SecilenKart } from './MalzemeSecici.tsx';
import { MusteriArama } from './MusteriArama.tsx';
import { eskiyseYenile, useKorumaliGonderim, useTerminDener } from './yazma.ts';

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
}

interface Degerler {
  firma: SecilenFirma | null;
  baslik: string;
  paraBirimi: string;
  istenenTarih: string;
  aciklama: string;
  satirlar: SatirDegeri[];
}

let satirSayaci = 0;
const VARSAYILAN_BIRIM = 'adet';
const bosSatir = (): SatirDegeri => ({ anahtar: ++satirSayaci, kart: null, tanim: '', miktar: '', birim: VARSAYILAN_BIRIM, yerlilik: '', siparisBirimiId: null });

function ilkDegerler(t: TeklifAyrintiCevabi | null): Degerler {
  if (t === null) return { firma: null, baslik: '', paraBirimi: 'TRY', istenenTarih: '', aciklama: '', satirlar: [bosSatir()] };
  return {
    firma: { id: t.firmaId, ad: t.firmaAd ?? `Firma ${t.firmaId}` },
    baslik: t.baslik,
    paraBirimi: t.paraBirimi,
    istenenTarih: t.istenenTarih ?? '',
    aciklama: t.aciklama ?? '',
    satirlar: t.satirlar.map((s) => ({
      anahtar: ++satirSayaci,
      kart: s.malzemeNo === null ? null : { no: s.malzemeNo, kod: s.malzemeKodu, ad: s.malzemeAdi ?? s.tanim, birim: s.birim, aciklamalar: s.aciklamalar, yerlilikOrani: null },
      tanim: s.tanim,
      miktar: girdiMetni(s.siparisBirimi?.miktar ?? s.miktar),
      birim: s.malzemeNo === null ? (s.birim ?? '') : '',
      yerlilik: s.yerlilikOrani === null ? '' : girdiMetni(s.yerlilikOrani),
      siparisBirimiId: s.siparisBirimi?.id ?? null,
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

// Talep bilgileri ve kalemler birlikte denetlenir (3829: tek sayfa).
function dogrula(d: Degerler): AlanHatalari {
  const hata: AlanHatalari = {};
  if (d.firma === null) hata['firma'] = 'Firma seçin.';
  if (d.baslik.trim() === '') hata['baslik'] = 'Başlık zorunlu.';
  if (d.paraBirimi.trim() === '') hata['paraBirimi'] = 'Para birimi zorunlu.';
  d.satirlar.forEach((s, i) => {
    // Malzemeden seçilen kalemde tanım isteğe bağlıdır: boşsa kartın adı gider.
    if (s.kart === null && s.tanim.trim() === '') hata[`satirlar.${i}.tanim`] = 'Malzeme seçin ya da tanımı yazın.';
    if (s.miktar.trim() === '') hata[`satirlar.${i}.miktar`] = 'Miktar zorunlu.';
    else if (belirsizSayi(s.miktar)) hata[`satirlar.${i}.miktar`] = BELIRSIZ_SAYI;
    if (s.yerlilik.trim() !== '' && !yerlilikGecerli(sayiGirdisi(s.yerlilik))) hata[`satirlar.${i}.yerlilikOrani`] = YERLILIK_HATASI;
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
    satirlar: d.satirlar.map((s) => ({
      malzemeNo: s.kart?.no ?? null, tanim: s.tanim.trim() || (s.kart?.ad ?? ''), miktar: sayiGirdisi(s.miktar),
      birim: s.kart === null ? bosYap(s.birim) : null,
      yerlilikOrani: karttanOran(s) ? null : bosYap(sayiGirdisi(s.yerlilik)),
      siparisBirimiId: s.siparisBirimiId,
    })),
  } satisfies TeklifEkleGovdesi;
}

// Kayıttan sonra sayfanın gideceği yer: fiyat bölümü ya da açık plan denemesi.
export type TalepSonrasi = 'fiyat' | 'plan' | null;

interface Ozellikler {
  teklif: TeklifAyrintiCevabi | null;
  // Fiyat yetkisi olan kaydedince fiyat ve termine geçer; olmayanın talebi burada biter ("Talebi aç").
  fiyatVerir: boolean;
  // Altında fiyat formu varsa çubuk yerinde durur; yapışkan çubuk fiyat formunundur.
  altindaFiyat: boolean;
  // Kaydedilmemiş talep değişikliği: fiyat formu sürüm vermeyi kilitler (sürüm kayıtlı talep üstüne verilir).
  kirliYaz: (kirli: boolean) => void;
  // Talep kaydedildi (açıldı ya da güncellendi): sayfa teklifin adresine geçer.
  kaydedildi: (cevap: TeklifAyrintiCevabi, sonra: TalepSonrasi) => void;
  // 4423: yeni teklif listenin sayfasında açıldıysa çubukta Vazgeç listeye döner.
  vazgec?: () => void;
}

// 3829 (A): talep bilgileri ve kalemler tek sayfada alt alta; talep yalnız ilk sürüm verilmeden düzenlenir (TKL-03).
// Yeni talepte "Kaydet ve planda dene" talebi kaydedip plan denemesini açar: deneme kayıtlı talep ister.
export function TalepKademeleri({ teklif, fiyatVerir, altindaFiyat, kirliYaz, kaydedildi, vazgec }: Ozellikler) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const ekle = useKorumaliGonderim();
  const terminDener = useTerminDener();
  const [acilisSurumu] = useState(teklif?.surum ?? null);
  const birimler = useQuery({
    queryKey: anahtarlar.birimSecenekleri,
    queryFn: () => api.get<BirimSecenekleriCevabi>('/siparisler/birim-secenekleri'),
    staleTime: 5 * 60_000,
  });
  const satisBirimleri = useQuery({ queryKey: anahtarlar.siparisBirimleri, queryFn: () => api.get<SiparisBirimleriCevabi>('/siparisler/siparis-birimleri') });
  const satisBirimiListesi = satisBirimleri.data?.birimler ?? [];
  // 3399 a: firma kodu numarayı belirler; yalnız açılışta seçilir, kayıtlı talepte değişmez.
  const { varsayilan: varsayilanFirmaKodu } = useFirmaKodlari();
  const [secilenFirmaKodu, firmaKoduYaz] = useState<string | null>(null);
  const firmaKodu = teklif === null ? (secilenFirmaKodu ?? varsayilanFirmaKodu) : teklif.firmaKodu;
  const sonraRef = useRef<TalepSonrasi>(null);
  const [ilk] = useState(() => ilkDegerler(teklif));

  const form = useForm<Degerler, TeklifAyrintiCevabi>({
    ilk,
    dogrula,
    alanEsle,
    hataIletisi: 'Teklif talebi kaydedilemedi.',
    kaydet: (d) => {
      const govde = govdeKur(d);
      if (teklif === null || acilisSurumu === null) return ekle<TeklifAyrintiCevabi>('/siparisler/teklifler/ekle', firmaKodu === null ? govde : { ...govde, firmaKodu });
      return api.post<TeklifAyrintiCevabi>(`/siparisler/teklifler/${String(teklif.id)}/guncelle`, { ...govde, surum: acilisSurumu });
    },
    basarili: (cevap) => {
      istemci.setQueryData(anahtarlar.teklif(cevap.id), cevap);
      void istemci.invalidateQueries({ queryKey: anahtarlar.teklifListeleri });
      bildir('tamam', teklif === null ? 'Teklif talebi açıldı.' : 'Teklif talebi güncellendi.');
      kaydedildi(cevap, sonraRef.current);
    },
    hatada: (hata) => { if (teklif !== null) eskiyseYenile(istemci, anahtarlar.teklif(teklif.id), hata); },
  });
  const d = form.degerler;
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
  const gonder = (sonra: TalepSonrasi) => { sonraRef.current = sonra; form.gonder(); };
  const planOlur = teklif === null && fiyatVerir && terminDener && d.satirlar.some((s) => s.kart !== null);
  const birincil = teklif !== null ? 'Talebi kaydet' : fiyatVerir ? 'Kaydet, fiyata geç' : 'Talebi aç';

  return (
    <form ref={kok} className="tc-sp-form" onSubmit={(o) => { o.preventDefault(); gonder(teklif === null && fiyatVerir ? 'fiyat' : null); }} noValidate aria-label="Talep">
      <section id="teklif-musteri" className="tc-sp-bolum" aria-label="Müşteri ve konu">
        <FormBolumu baslik="Müşteri ve konu">
          <FormIzgara>
            <FormHucre genislik="yarim"><MusteriArama deger={d.firma} degistir={(f) => form.degistir({ firma: f })} {...(form.hata('firma') === undefined ? {} : { hata: form.hata('firma') })} /></FormHucre>
            <FormHucre genislik="yarim"><Girdi etiket="Konu" required autoComplete="off" placeholder="Örnek: 2027 yılı braket ihtiyacı" {...form.alan('baslik')} /></FormHucre>
            <FormHucre genislik="kisa"><Girdi etiket="İstenen teslim tarihi" type="date" {...form.alan('istenenTarih')} /></FormHucre>
            <FormHucre genislik="kisa"><Secim etiket="Para birimi" required secenekler={paraBirimiSecenekleri(d.paraBirimi)} {...form.alan('paraBirimi')} /></FormHucre>
            <FormHucre genislik="kisa"><FirmaKoduSecimi deger={firmaKodu} degistir={firmaKoduYaz} kilitli={teklif !== null} {...(teklif === null ? {} : { ipucu: kayitliKodIpucu('Teklif', teklif.no, teklif.firmaKodu) })} /></FormHucre>
            <FormHucre genislik="tam"><CokSatir etiket="Açıklama" rows={2} placeholder="Teknik resim revizyonu, malzeme, kaplama, teslim yeri" {...form.alan('aciklama')} /></FormHucre>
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
                default: return null;
              }
            }}
          />
        </FormBolumu>
      </section>

      <div className={altindaFiyat ? 'tc-sp-kademe-cubuk tc-sp-cubuk-yerinde' : 'tc-sp-kademe-cubuk'}>
        <GonderimHatasi form={form} etiket={kalemAdi} />
        {kirli && <p className="tc-sp-ipucu" role="status">Talepte kaydedilmemiş değişiklik var; sürüm kayıtlı talep üstüne verilir.</p>}
        <div className="tc-sp-alt-cubuk">
          {vazgec !== undefined && <Dugme onClick={vazgec} disabled={form.gonderiliyor}>Vazgeç</Dugme>}
          {planOlur && <Dugme simge="gantt" disabled={form.gonderiliyor} onClick={() => gonder('plan')}>Kaydet ve planda dene</Dugme>}
          <Dugme tur={altindaFiyat ? 'ikincil' : 'birincil'} type="submit" simge={teklif === null && fiyatVerir ? 'next' : 'check'} yukleniyor={form.gonderiliyor}>{birincil}</Dugme>
        </div>
      </div>
    </form>
  );
}
