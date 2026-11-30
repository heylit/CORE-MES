import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { RfqAyrintisi, RfqEkleGovdesi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { BirimSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { AsamaSeridi, CokSatir, Dugme, DurumKutusu, FormPenceresi, Girdi, Kart, KlasorBaglantisi, OnayPenceresi, Rozet, Secim, Sekmeler, Tablo, panelKimligi, sekmeKimligi, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { FirmaKoduSecimi, kayitliKodIpucu, useFirmaKodlari } from '../../ortak/veri/firma-kodlari.tsx';
import { useForm, useHataOdagi, type AlanHatalari } from '../../ortak/veri/form.ts';
import { anahtarlar } from './anahtarlar.ts';
import type { SecilenFirma } from './FirmaSecici.tsx';
import { GonderimHatasi } from './GonderimHatasi.tsx';
import { BELIRSIZ_SAYI, belirsizSayi, bosYap, girdiMetni, miktarMetni, paraBirimiSecenekleri, sayiGirdisi, tarihMetni, zamanMetni } from './gorunum.ts';
import { KalemTanimi } from './KalemTanimi.tsx';
import { secilenKartMetni, type SecilenKart } from './MalzemeSecici.tsx';
import { MusteriArama } from './MusteriArama.tsx';
import { RfqBelgeleriKarti } from './RfqBelgeleri.tsx';
import { RfqToplantilariKarti, ToplantiAcBaglantisi } from './RfqToplantilari.tsx';
import { RfqFormKarti } from './RfqFormlari.tsx';
import { BekletPenceresi, DegerlendirmeKarti, GecisPenceresi, KararKarti, type Duzenleme } from './RfqDegerlendirme.tsx';
import { RFQ_ASAMALARI, RFQ_ASAMA_SEKMELERI, RFQ_DURUMU, gecmisAsamaUyarisi, rfqAcilisSekmesi, rfqDuzenlenir, rfqAsamaSekmesiMi, rfqSeridi, type RfqAsamaSekmesi } from './rfq-gorunum.ts';
import { SayfaBasligi } from './SayfaBasligi.tsx';
import { YerindeForm } from './YerindeForm.tsx';
import { eskiyseYenile, surumCakismasiMi, useKorumaliGonderim, useRfqDegerlendirir, useRfqYazar, useYazabilir, yazmaIletisi } from './yazma.ts';
import './siparisler.css';
import './rfq.css';

interface KalemDegeri { anahtar: number; id: number | null; kart: SecilenKart | null; tanim: string; miktar: string; birim: string; yillikAdet: string; partiMiktari: string }
interface Degerler {
  firma: SecilenFirma | null;
  musteriRfqNo: string;
  konu: string;
  ilgiliKisi: string;
  istenenTarih: string;
  sonTarih: string;
  paraBirimi: string;
  aciklama: string;
  kalemler: KalemDegeri[];
}

let kalemSayaci = 0;
const bosKalem = (): KalemDegeri => ({ anahtar: ++kalemSayaci, id: null, kart: null, tanim: '', miktar: '', birim: 'adet', yillikAdet: '', partiMiktari: '' });

function ilkDegerler(r: RfqAyrintisi | null): Degerler {
  if (r === null) return { firma: null, musteriRfqNo: '', konu: '', ilgiliKisi: '', istenenTarih: '', sonTarih: '', paraBirimi: 'TRY', aciklama: '', kalemler: [bosKalem()] };
  return {
    firma: { id: r.firmaId, ad: r.firmaAd ?? `Firma ${r.firmaId}` },
    musteriRfqNo: r.musteriRfqNo ?? '',
    konu: r.konu,
    ilgiliKisi: r.ilgiliKisi ?? '',
    istenenTarih: r.istenenTarih ?? '',
    sonTarih: r.sonTarih ?? '',
    paraBirimi: r.paraBirimi,
    aciklama: r.aciklama ?? '',
    kalemler: r.kalemler.map((k) => ({
      anahtar: ++kalemSayaci,
      id: k.id,
      kart: k.malzemeNo === null ? null : { no: k.malzemeNo, kod: k.malzemeKodu, ad: k.tanim, birim: k.birim, aciklamalar: [], yerlilikOrani: null },
      tanim: k.tanim,
      miktar: girdiMetni(k.miktar),
      birim: k.malzemeNo === null ? (k.birim ?? '') : '',
      yillikAdet: k.yillikAdet === null ? '' : girdiMetni(k.yillikAdet),
      partiMiktari: k.partiMiktari === null ? '' : girdiMetni(k.partiMiktari),
    })),
  };
}

function dogrula(d: Degerler): AlanHatalari {
  const hata: AlanHatalari = {};
  if (d.firma === null) hata['firma'] = 'Müşteri seçin.';
  if (d.musteriRfqNo.trim() === '') hata['musteriRfqNo'] = 'Müşteri RFQ numarası zorunlu.';
  if (d.konu.trim() === '') hata['konu'] = 'Konu zorunlu.';
  d.kalemler.forEach((k, i) => {
    if (k.kart === null && k.tanim.trim() === '') hata[`kalemler.${i}.tanim`] = 'Malzeme seçin ya da tanımı yazın.';
    if (k.miktar.trim() === '') hata[`kalemler.${i}.miktar`] = 'Miktar zorunlu.';
    else if (belirsizSayi(k.miktar)) hata[`kalemler.${i}.miktar`] = BELIRSIZ_SAYI;
    if (k.yillikAdet.trim() !== '' && belirsizSayi(k.yillikAdet)) hata[`kalemler.${i}.yillikAdet`] = BELIRSIZ_SAYI;
    if (k.partiMiktari.trim() !== '' && belirsizSayi(k.partiMiktari)) hata[`kalemler.${i}.partiMiktari`] = BELIRSIZ_SAYI;
  });
  return hata;
}

const alanEsle = (alan: string): string => (alan === 'firmaId' ? 'firma' : alan.replace(/^(kalemler\.\d+)\.malzemeNo$/, '$1.kart'));
const kalemAdi = (yol: string): string | null => { const i = /^kalemler\.(\d+)\./.exec(yol)?.[1]; return i === undefined ? null : `Kalem ${String(Number(i) + 1)}`; };

function govdeKur(d: Degerler) {
  return {
    firmaId: d.firma?.id ?? 0,
    musteriRfqNo: d.musteriRfqNo.trim(),
    konu: d.konu.trim(),
    ilgiliKisi: bosYap(d.ilgiliKisi),
    istenenTarih: d.istenenTarih === '' ? null : d.istenenTarih,
    sonTarih: d.sonTarih === '' ? null : d.sonTarih,
    paraBirimi: d.paraBirimi.trim().toUpperCase(),
    aciklama: bosYap(d.aciklama),
    kalemler: d.kalemler.map((k) => ({
      id: k.id,
      malzemeNo: k.kart?.no ?? null, tanim: k.tanim.trim() || (k.kart?.ad ?? ''), miktar: sayiGirdisi(k.miktar), birim: k.kart === null ? bosYap(k.birim) : null,
      yillikAdet: k.yillikAdet.trim() === '' ? null : sayiGirdisi(k.yillikAdet),
      partiMiktari: k.partiMiktari.trim() === '' ? null : sayiGirdisi(k.partiMiktari),
    })),
  } satisfies RfqEkleGovdesi;
}

function useRfq(id: number | null) {
  return useQuery({
    queryKey: anahtarlar.rfq(id ?? 0),
    queryFn: () => api.get<RfqAyrintisi>(`/siparisler/rfq/${String(id)}`),
    enabled: id !== null && Number.isInteger(id) && id > 0,
  });
}
const idOku = (ham: string | undefined): number | null => (ham === undefined ? null : Number(ham));

// 3829 dilim 2a: RFQ girişi (müşteri, konu, tarihler, kalemler). Belgeler RFQ klasöründedir (dilim 2b).
// Yeni RFQ kendi sayfasında açılır; kayıtlı RFQ'nun bilgileri ve kalemleri RFQ sekmesinde yerinde düzenlenir (4001-1 a, `kapat` verilir).
function Form({ rfq, kapat }: { rfq: RfqAyrintisi | null; kapat?: () => void }) {
  const gezin = useNavigate();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const ekle = useKorumaliGonderim();
  const [acilisSurumu] = useState(rfq?.surum ?? null);
  const birimler = useQuery({
    queryKey: anahtarlar.birimSecenekleri,
    queryFn: () => api.get<BirimSecenekleriCevabi>('/siparisler/birim-secenekleri'),
    staleTime: 5 * 60_000,
  });
  const { varsayilan: varsayilanFirmaKodu } = useFirmaKodlari();
  const [secilenFirmaKodu, firmaKoduYaz] = useState<string | null>(null);
  const firmaKodu = rfq === null ? (secilenFirmaKodu ?? varsayilanFirmaKodu) : rfq.firmaKodu;

  const form = useForm<Degerler, RfqAyrintisi>({
    ilk: ilkDegerler(rfq),
    dogrula,
    alanEsle,
    hataIletisi: 'RFQ kaydedilemedi.',
    kaydet: (d) => {
      const govde = govdeKur(d);
      if (rfq === null || acilisSurumu === null) return ekle<RfqAyrintisi>('/siparisler/rfq/ekle', firmaKodu === null ? govde : { ...govde, firmaKodu });
      return api.post<RfqAyrintisi>(`/siparisler/rfq/${String(rfq.id)}/guncelle`, { ...govde, surum: acilisSurumu });
    },
    basarili: (cevap) => {
      istemci.setQueryData(anahtarlar.rfq(cevap.id), cevap);
      void istemci.invalidateQueries({ queryKey: anahtarlar.rfqListeleri });
      bildir('tamam', rfq === null ? `${cevap.no} açıldı.` : `${cevap.no} güncellendi.`);
      if (kapat === undefined) void gezin(`/siparisler/rfq/${String(cevap.id)}`, { replace: true });
      else kapat();
    },
    hatada: (hata) => { if (rfq !== null) eskiyseYenile(istemci, anahtarlar.rfq(rfq.id), hata); },
  });
  const d = form.degerler;
  const kok = useRef<HTMLFormElement>(null);
  useHataOdagi(form.hataNo, kok);
  // Yapışkan çubukta yalnız sayı: hata listesi formun akışında durur, çubuk uzayıp alanları örtmez.
  const hataSayisi = Object.keys(form.hatalar).length;
  const kalemDegistir = (i: number, yama: Partial<KalemDegeri>) => form.degistir({ kalemler: d.kalemler.map((k, j) => (j === i ? { ...k, ...yama } : k)) });
  const birimSecenekleri = (secili: string) => {
    const liste = (birimler.data?.birimler ?? []).map((b) => ({ deger: b.kod, baslik: b.kod }));
    if (secili !== '' && !liste.some((b) => b.deger === secili)) liste.unshift({ deger: secili, baslik: secili });
    return liste;
  };
  const geriYol = rfq === null ? '/siparisler/rfq' : `/siparisler/rfq/${String(rfq.id)}`;

  const kartlar = (
    <>
        <Kart baslik="Müşteri ve konu">
          <div className="tc-sp-izgara">
            {rfq === null
              ? <MusteriArama deger={d.firma} degistir={(f) => form.degistir({ firma: f })} {...(form.hata('firma') === undefined ? {} : { hata: form.hata('firma') })} />
              : <Girdi etiket="Müşteri" value={d.firma?.ad ?? ''} readOnly ipucu="Açılmış RFQ'nun müşterisi değişmez; yanlışsa iptal edip yeniden açın." />}
            <Girdi etiket="Müşteri RFQ no" required maxLength={60} autoComplete="off" placeholder="Müşterideki numara" ipucu="Belge klasörünün adında da görünür." {...form.alan('musteriRfqNo')} />
            <Girdi etiket="Konu" required autoComplete="off" placeholder="Örnek: braket ailesi yıllık ihtiyaç" {...form.alan('konu')} />
            <Girdi etiket="İlgili kişi" autoComplete="off" placeholder="Müşteride RFQ'yu gönderen" {...form.alan('ilgiliKisi')} />
            <Girdi etiket="İstenen teslim tarihi" type="date" {...form.alan('istenenTarih')} />
            <Girdi etiket="Teklif son tarihi" type="date" {...form.alan('sonTarih')} />
            <Secim etiket="Para birimi" required secenekler={paraBirimiSecenekleri(d.paraBirimi)} {...form.alan('paraBirimi')} />
            <FirmaKoduSecimi deger={firmaKodu} degistir={firmaKoduYaz} kilitli={rfq !== null} {...(rfq === null ? {} : { ipucu: kayitliKodIpucu('RFQ', rfq.no, rfq.firmaKodu) })} />
          </div>
          <CokSatir etiket="Açıklama" placeholder="Müşterinin teknik isterleri, revizyon, malzeme, kaplama" {...form.alan('aciklama')} />
        </Kart>
        <Kart baslik="Kalemler" sag={<Dugme simge="plus" onClick={() => form.degistir({ kalemler: [...d.kalemler, bosKalem()] })}>Kalem ekle</Dugme>}>
          <ol className="tc-sp-kalemler">
            {d.kalemler.map((k, i) => (
              <li key={k.anahtar} className="tc-sp-kalem" aria-label={`Kalem ${i + 1}`}>
                <div className="tc-sp-kalem-ust">
                  <strong>{`Kalem ${i + 1}`}</strong>
                  {d.kalemler.length > 1 && <Dugme simge="trash" aria-label={`Kalem ${i + 1} sil`} onClick={() => form.degistir({ kalemler: d.kalemler.filter((_, j) => j !== i) })} />}
                </div>
                <div className="tc-sp-kalem-izgara tc-sp-rfq-kalem-izgara">
                  <KalemTanimi
                    etiket={k.kart === null ? `Kalem ${i + 1} tanım` : `Kalem ${i + 1} tanım (isteğe bağlı)`}
                    tanim={k.tanim}
                    tanimYaz={(t) => kalemDegistir(i, { tanim: t })}
                    kartAdi={k.kart?.ad ?? null}
                    sec={(kart) => kalemDegistir(i, { kart, tanim: kart.ad })}
                    {...(form.hata(`kalemler.${i}.tanim`) === undefined ? {} : { hata: form.hata(`kalemler.${i}.tanim`) })}
                  />
                  <Girdi
                    etiket={`Kalem ${i + 1} miktar`} required inputMode="decimal" autoComplete="off" value={k.miktar}
                    onChange={(o) => kalemDegistir(i, { miktar: o.target.value })}
                    {...(form.hata(`kalemler.${i}.miktar`) === undefined ? {} : { hata: form.hata(`kalemler.${i}.miktar`) })}
                  />
                  <Girdi
                    etiket={`Kalem ${i + 1} yıllık adet`} inputMode="decimal" autoComplete="off" value={k.yillikAdet} placeholder="Bilinmiyorsa boş"
                    onChange={(o) => kalemDegistir(i, { yillikAdet: o.target.value })}
                    {...(form.hata(`kalemler.${i}.yillikAdet`) === undefined ? {} : { hata: form.hata(`kalemler.${i}.yillikAdet`) })}
                  />
                  <Girdi
                    etiket={`Kalem ${i + 1} parti miktarı`} inputMode="decimal" autoComplete="off" value={k.partiMiktari} placeholder="Sipariş başına"
                    onChange={(o) => kalemDegistir(i, { partiMiktari: o.target.value })}
                    {...(form.hata(`kalemler.${i}.partiMiktari`) === undefined ? {} : { hata: form.hata(`kalemler.${i}.partiMiktari`) })}
                  />
                  {k.kart !== null
                    ? <Girdi etiket={`Kalem ${i + 1} birim`} readOnly value={k.kart.birim ?? '—'} ipucu="Kartın birimi" />
                    : (
                      <Secim
                        etiket={`Kalem ${i + 1} birim`} bosSecenek="Birim yok" secenekler={birimSecenekleri(k.birim)} value={k.birim}
                        onChange={(o) => kalemDegistir(i, { birim: o.target.value })}
                        {...(form.hata(`kalemler.${i}.birim`) === undefined ? {} : { hata: form.hata(`kalemler.${i}.birim`) })}
                      />
                    )}
                </div>
                <div className="tc-sp-kart-sec">
                  {k.kart !== null && <Dugme aria-label={`Kalem ${i + 1} kartını kaldır`} simge="x" onClick={() => kalemDegistir(i, { kart: null })} />}
                  <span className={form.hata(`kalemler.${i}.kart`) === undefined ? 'tc-sp-secili' : 'tc-sp-secili tc-sp-hata'} role={form.hata(`kalemler.${i}.kart`) === undefined ? undefined : 'alert'}>
                    {form.hata(`kalemler.${i}.kart`) ?? (k.kart === null ? 'Kartsız kalem: teklife dönüşünce de kart seçilebilir.' : secilenKartMetni(k.kart))}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </Kart>
    </>
  );
  if (kapat !== undefined && rfq !== null) {
    return (
      <YerindeForm baslik="RFQ bilgileri" form={form} vazgec={kapat} uyari={gecmisAsamaUyarisi(rfq, 'rfq')}>
        {kartlar}
        <GonderimHatasi form={form} etiket={kalemAdi} />
      </YerindeForm>
    );
  }
  return (
    <section className="tc-sp">
      <SayfaBasligi
        baslik="Yeni satış RFQ"
        alt="Müşterinin teklif isteği: müşteri, müşterinin RFQ numarası, konu, tarihler ve kalemler. Kendi RFQ numaramız kayıtta verilir."
        geriYol={geriYol}
        geriMetni="RFQ listesine dön"
      />
      <form ref={kok} className="tc-sp-form" onSubmit={form.gonder} noValidate aria-label="RFQ">
        {kartlar}
        <GonderimHatasi form={form} etiket={kalemAdi} />
        <div className="tc-sp-kademe-cubuk tc-sp-rfq-cubuk">
          <div className="tc-sp-alt-cubuk">
            {hataSayisi > 0 && <p className="tc-sp-rfq-cubuk-hata">{`${String(hataSayisi)} alanda eksik`}</p>}
            <Dugme tur="birincil" type="submit" simge="check" yukleniyor={form.gonderiliyor}>{rfq === null ? "RFQ'yu aç" : 'Kaydet'}</Dugme>
          </div>
        </div>
      </form>
    </section>
  );
}

const KALEM_SUTUNLARI: Sutun<RfqAyrintisi['kalemler'][number]>[] = [
  { anahtar: 'sira', baslik: '#', kirilmaz: true, hucre: (k) => String(k.sira) },
  {
    anahtar: 'tanim', baslik: 'Kalem',
    hucre: (k) => <span className="tc-sp-ad"><strong>{k.tanim}</strong>{k.malzemeKodu !== null && <span className="tc-sp-soluk mono">{k.malzemeKodu}</span>}</span>,
    csv: (k) => (k.malzemeKodu === null ? k.tanim : `${k.malzemeKodu} · ${k.tanim}`),
  },
  { anahtar: 'miktar', baslik: 'Miktar', kirilmaz: true, hucre: (k) => `${miktarMetni(k.miktar)}${k.birim === null ? '' : ` ${k.birim}`}` },
  { anahtar: 'yillik', baslik: 'Yıllık adet', kirilmaz: true, hucre: (k) => (k.yillikAdet === null ? '—' : miktarMetni(k.yillikAdet)) },
  { anahtar: 'parti', baslik: 'Parti', kirilmaz: true, hucre: (k) => (k.partiMiktari === null ? '—' : miktarMetni(k.partiMiktari)) },
];

function IptalPenceresi({ rfq, kapat }: { rfq: RfqAyrintisi; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const form = useForm<{ neden: string }, RfqAyrintisi>({
    ilk: { neden: '' },
    dogrula: (d): AlanHatalari => (d.neden.trim() === '' ? { neden: 'İptal nedeni zorunlu.' } : {}),
    hataIletisi: 'RFQ iptal edilemedi.',
    kaydet: (d) => api.post<RfqAyrintisi>(`/siparisler/rfq/${String(rfq.id)}/iptal`, { neden: d.neden.trim(), surum: rfq.surum }),
    basarili: (cevap) => {
      istemci.setQueryData(anahtarlar.rfq(cevap.id), cevap);
      void istemci.invalidateQueries({ queryKey: anahtarlar.rfqListeleri });
      bildir('tamam', `${cevap.no} iptal edildi.`);
      kapat();
    },
    hatada: (hata) => eskiyseYenile(istemci, anahtarlar.rfq(rfq.id), hata),
  });
  return (
    <FormPenceresi acik kapat={kapat} baslik={`${rfq.no} iptal`} form={form} kaydetMetni="RFQ'yu iptal et">
      <p className="tc-sp-ipucu">İptal edilen RFQ yeniden açılmaz ve düzenlenmez.</p>
      <CokSatir etiket="İptal nedeni" required placeholder="Örnek: müşteri projeyi erteledi" {...form.alan('neden')} />
    </FormPenceresi>
  );
}

// 3829 dilim 4a: GO'dan teklif açılır; müşteri, konu, istenen tarih, para birimi, kalemler ve açık sorular gelir, fiyat teklifte verilir.
function TeklifHazirlaPenceresi({ rfq, kapat }: { rfq: RfqAyrintisi; kapat: () => void }) {
  const gezin = useNavigate();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [hata, hataYaz] = useState<string | null>(null);
  const korumali = useKorumaliGonderim();
  const gonder = useMutation({
    mutationFn: () => korumali<RfqAyrintisi>(`/siparisler/rfq/${String(rfq.id)}/teklif-hazirla`, { surum: rfq.surum }),
    onSuccess: (cevap) => {
      istemci.setQueryData(anahtarlar.rfq(cevap.id), cevap);
      void istemci.invalidateQueries({ queryKey: anahtarlar.rfqListeleri });
      bildir('tamam', `${cevap.teklifNo ?? 'Teklif'} açıldı (${cevap.no}).`);
      kapat();
      if (cevap.teklifId !== null) void gezin(`/siparisler/teklifler/${String(cevap.teklifId)}/teklif-ver`);
    },
    onError: (h) => {
      hataYaz(yazmaIletisi(h, 'Teklif hazırlanamadı.'));
      if (surumCakismasiMi(h)) void istemci.invalidateQueries({ queryKey: anahtarlar.rfq(rfq.id) });
    },
  });
  return (
    <OnayPenceresi acik baslik="Teklif hazırla" onayMetni="Teklifi aç" yukleniyor={gonder.isPending} vazgec={kapat} onayla={() => gonder.mutate()}>
      <div className="tc-sp-yigin">
        <p>{`${rfq.no} için yeni teklif açılır: müşteri, konu, istenen teslim, para birimi ve ${String(rfq.kalemler.length)} kalem gelir.`}</p>
        {rfq.degerlendirme?.acikSorular != null && <p>Açık sorular teklif açıklamasına "Müşteriye açık sorular" başlığıyla eklenir.</p>}
        <p className="tc-sp-ipucu">Fiyat ve termin teklifte girilir. RFQ bundan sonra salt okunurdur.</p>
        {hata !== null && <p className="tc-sp-hata" role="alert">{hata}</p>}
      </div>
    </OnayPenceresi>
  );
}

type Pencere = 'iptal' | 'gonder' | 'beklet' | 'devam' | 'teklif';

type DuzenlenenKart = 'bilgi' | 'rfq-formu' | 'on-teknik' | 'go-no-go';

function Ayrinti({ rfq, bilgiDuzenle = false }: { rfq: RfqAyrintisi; bilgiDuzenle?: boolean }) {
  const gezin = useNavigate();
  const yazar = useRfqYazar();
  const degerlendirir = useRfqDegerlendirir();
  const teklifAcar = useYazabilir();
  const [pencere, pencereYaz] = useState<Pencere | null>(null);
  // 4001-1 a: kartlar yerinde düzenlenir; aynı anda tek kart (öteki kartların düzenle düğmesi bu sürede pasiftir).
  const [duzenlenen, duzenlenenYaz] = useState<DuzenlenenKart | null>(bilgiDuzenle && rfqDuzenlenir(rfq, 'rfq') ? 'bilgi' : null);
  const duzenleme = (ad: DuzenlenenKart): Duzenleme => ({
    acik: duzenlenen === ad,
    ac: duzenlenen === null ? () => duzenlenenYaz(ad) : null,
    kapat: () => {
      duzenlenenYaz(null);
      if (bilgiDuzenle) void gezin(`/siparisler/rfq/${String(rfq.id)}`, { replace: true });
    },
  });
  // Sekme adreste durur (?sekme=): bağlantı ve geri tuşu aynı sekmeyi açar; adreste yoksa RFQ'nun bulunduğu aşama.
  const [adres, adresYaz] = useSearchParams();
  const istenen = adres.get('sekme');
  const sekme: RfqAsamaSekmesi = rfqAsamaSekmesiMi(istenen) ? istenen : rfqAcilisSekmesi(rfq.durum, rfq.oncekiDurum);
  const sekmeSec = (s: RfqAsamaSekmesi) => { adresYaz((a) => { const y = new URLSearchParams(a); y.set('sekme', s); return y; }, { replace: true }); };
  const kapat = () => pencereYaz(null);
  const durum = RFQ_DURUMU[rfq.durum];
  const serit = rfqSeridi(rfq.durum, rfq.oncekiDurum);
  const iptalEdilir = yazar && rfq.durum !== 'teklife-dondu' && rfq.durum !== 'no-go' && rfq.durum !== 'iptal';
  const bekletilir = degerlendirir && (rfq.durum === 'degerlendirmede' || rfq.durum === 'karar-bekliyor');
  // Etiket durduğu ya da beklediği aşamanın altına yazılır (şerit aşama sırasına göre dizinlenir).
  const etiket = rfq.durum === 'iptal' ? 'İptal edildi' : rfq.durum === 'taslak' ? 'Taslak' : rfq.durum === 'beklemede' ? 'Beklemede' : null;
  const bilgi = etiket === null ? [] : [...Array<null>(serit.sira).fill(null), etiket];
  return (
    <section className="tc-sp tc-sp-rfq-sayfa">
      <SayfaBasligi
        baslik={`${rfq.no}: ${rfq.konu}`}
        alt={`${rfq.firmaAd ?? `Firma ${rfq.firmaId}`}${rfq.musteriRfqNo === null ? '' : ` · Müşteri RFQ ${rfq.musteriRfqNo}`} · Açılış ${zamanMetni(rfq.olusturma)}${rfq.olusturan === null ? '' : ` · ${rfq.olusturan}`}`}
        ek={<Rozet ton={durum.ton}>{durum.etiket}</Rozet>}
        geriYol="/siparisler/rfq"
        geriMetni="RFQ listesine dön"
      />
      <AsamaSeridi etiket="RFQ aşamaları" asamalar={RFQ_ASAMALARI} sira={serit.sira} durdu={serit.durdu} bilgi={bilgi} />
      {rfq.durum === 'iptal' && rfq.iptalNedeni !== null && <p className="tc-sp-bildirim" role="status">{`İptal nedeni: ${rfq.iptalNedeni}`}</p>}
      {rfq.durum === 'beklemede' && (
        <div className="tc-sp-bildirim tc-sp-rfq-bekleme" role="status">
          <span>{`Beklemede: ${rfq.beklemeNotu ?? ''}`}</span>
          {degerlendirir && <Dugme simge="play" onClick={() => pencereYaz('devam')}>Devam et</Dugme>}
        </div>
      )}
      {/* Her aşamada geçerli işlemler sekmenin üstünde: değerlendirici ön teknik sekmesinden de bekletir. */}
      <div className="tc-sp-islemler tc-sp-rfq-genel">
        {bekletilir && <Dugme simge="pause" onClick={() => pencereYaz('beklet')}>Beklet</Dugme>}
        {iptalEdilir && <Dugme simge="x" onClick={() => pencereYaz('iptal')}>İptal et</Dugme>}
        <ToplantiAcBaglantisi rfq={rfq} />
        <KlasorBaglantisi tur="rfq" id={rfq.id} />
      </div>
      <Sekmeler etiket="RFQ aşamaları sekmeleri" sekmeler={RFQ_ASAMA_SEKMELERI} secili={sekme} sec={sekmeSec} kimlik="tc-sp-rfq" />
      <div className="tc-sp-yigin" role="tabpanel" id={panelKimligi('tc-sp-rfq', sekme)} aria-labelledby={sekmeKimligi('tc-sp-rfq', sekme)}>
        {sekme === 'rfq' && (
          <>
            {duzenlenen === 'bilgi'
              ? <Form key={rfq.surum} rfq={rfq} kapat={duzenleme('bilgi').kapat} />
              : (
                <>
                  <Kart
                    baslik="RFQ bilgileri"
                    sag={(
                      <span className="tc-sp-islemler">
                        {yazar && rfqDuzenlenir(rfq, 'rfq') && <Dugme simge="edit" disabled={duzenlenen !== null} onClick={() => duzenlenenYaz('bilgi')}>Düzenle</Dugme>}
                        {yazar && rfq.durum === 'taslak' && <Dugme tur="birincil" simge="upload" disabled={duzenlenen !== null} onClick={() => pencereYaz('gonder')}>Değerlendirmeye gönder</Dugme>}
                      </span>
                    )}
                  >
                    <dl className="tc-sp-rfq-bilgi">
                      <div><dt>Müşteri</dt><dd>{rfq.firmaAd ?? `Firma ${rfq.firmaId}`}</dd></div>
                      <div><dt>Müşteri RFQ no</dt><dd>{rfq.musteriRfqNo ?? '—'}</dd></div>
                      <div><dt>İlgili kişi</dt><dd>{rfq.ilgiliKisi ?? '—'}</dd></div>
                      <div><dt>İstenen teslim</dt><dd>{tarihMetni(rfq.istenenTarih)}</dd></div>
                      <div><dt>Teklif son tarihi</dt><dd>{tarihMetni(rfq.sonTarih)}</dd></div>
                      <div><dt>Para birimi</dt><dd>{rfq.paraBirimi}</dd></div>
                    </dl>
                    {rfq.aciklama !== null && <p className="tc-sp-rfq-aciklama">{rfq.aciklama}</p>}
                  </Kart>
                  <Kart baslik="Kalemler">
                    <Tablo etiket="RFQ kalemleri" sutunlar={KALEM_SUTUNLARI} satirlar={rfq.kalemler} satirAnahtari={(k) => k.id} bosMesaj="Kalem yok." />
                  </Kart>
                </>
              )}
            <RfqFormKarti rfq={rfq} tur="rfq" yazilir={yazar && rfqDuzenlenir(rfq, 'rfq')} duzenle={duzenleme('rfq-formu')} />
            <RfqBelgeleriKarti rfq={rfq} />
            <RfqToplantilariKarti rfq={rfq} />
          </>
        )}
        {sekme === 'on-teknik' && (
          <>
            <DegerlendirmeKarti rfq={rfq} duzenle={duzenleme('on-teknik')} />
          </>
        )}
        {sekme === 'go-no-go' && (
          <>
            <KararKarti rfq={rfq} duzenle={duzenleme('go-no-go')} />
          </>
        )}
        {sekme === 'teklif' && (
          <Kart
            baslik="Teklif"
            sag={teklifAcar && rfq.durum === 'go' && <Dugme tur="birincil" simge="file" onClick={() => pencereYaz('teklif')}>Teklif hazırla</Dugme>}
          >
            {rfq.teklifId === null
              ? <p className="tc-sp-ipucu">{rfq.durum === 'go' ? 'GO verildi; teklif bu RFQ\'dan hazırlanır.' : 'GO kararından sonra açılır.'}</p>
              : (
                <dl className="tc-sp-rfq-bilgi">
                  <div><dt>Teklif</dt><dd><Link className="tc-sp-rfq-baglanti" to={`/siparisler/teklifler/${String(rfq.teklifId)}`}>{rfq.teklifNo}</Link></dd></div>
                  <div><dt>Belge izi</dt><dd>Teklifin her sürümünde hangi belge sürümüne dayandığı teklif sayfasındadır.</dd></div>
                </dl>
              )}
          </Kart>
        )}
      </div>
      {pencere === 'iptal' && <IptalPenceresi rfq={rfq} kapat={kapat} />}
      {pencere === 'beklet' && <BekletPenceresi rfq={rfq} kapat={kapat} />}
      {pencere === 'teklif' && <TeklifHazirlaPenceresi rfq={rfq} kapat={kapat} />}
      {pencere === 'gonder' && (
        <GecisPenceresi
          rfq={rfq} ad="degerlendirmeye-gonder" baslik="Değerlendirmeye gönder" dugme="Gönder" basari="değerlendirmeye gönderildi." kapat={kapat}
          govde={`${rfq.no} teknik ekibe gider; gönderildikten sonra RFQ bilgileri ve kalemleri düzenlenmez.`}
        />
      )}
      {pencere === 'devam' && (
        <GecisPenceresi
          rfq={rfq} ad="devam-et" baslik="Beklemeden çık" dugme="Devam et" basari="beklemeden çıktı." kapat={kapat}
          govde={`${rfq.no} beklemeye alındığı aşamaya döner.`}
        />
      )}
    </section>
  );
}

// /siparisler/rfq/yeni, /siparisler/rfq/:id ve /siparisler/rfq/:id/duzenle.
export function RfqKaydi({ duzenle = false }: { duzenle?: boolean }) {
  const id = idOku(useParams()['id']);
  const q = useRfq(id);
  if (id === null) return <Form rfq={null} />;
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'RFQ alınamadı')} yenile={() => { void q.refetch(); }} />;
  if (q.data === undefined) return <DurumKutusu durum="yukleniyor" mesaj="RFQ yükleniyor" />;
  // Eski düzenle adresi RFQ sekmesinde bilgileri yerinde açar (4001-1 a).
  if (duzenle && !rfqDuzenlenir(q.data, 'rfq')) return <DurumKutusu durum="bos" mesaj="Teklife dönmüş ya da iptal edilmiş RFQ düzenlenmez." />;
  return <Ayrinti rfq={q.data} bilgiDuzenle={duzenle} />;
}
