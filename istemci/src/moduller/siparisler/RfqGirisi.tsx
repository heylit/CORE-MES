import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { RfqAyrintisi, RfqEkleGovdesi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { BirimSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { CokSatir, Dugme, Girdi, Kart, SayfaIciForm, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { FirmaKoduSecimi, kayitliKodIpucu, useFirmaKodlari } from '../../ortak/veri/firma-kodlari.tsx';
import { useForm, useHataOdagi, type AlanHatalari } from '../../ortak/veri/form.ts';
import { anahtarlar } from './anahtarlar.ts';
import type { SecilenFirma } from './FirmaSecici.tsx';
import { GonderimHatasi } from './GonderimHatasi.tsx';
import { BELIRSIZ_SAYI, belirsizSayi, bosYap, girdiMetni, paraBirimiSecenekleri, sayiGirdisi } from './gorunum.ts';
import { KalemTanimi } from './KalemTanimi.tsx';
import { secilenKartMetni, type SecilenKart } from './MalzemeSecici.tsx';
import { MusteriArama } from './MusteriArama.tsx';
import { gecmisAsamaUyarisi } from './rfq-gorunum.ts';
import { SayfaBasligi } from './SayfaBasligi.tsx';
import { YerindeForm } from './YerindeForm.tsx';
import { eskiyseYenile, useKorumaliGonderim } from './yazma.ts';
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

// 3829 dilim 2a: RFQ girişi (müşteri, konu, tarihler, kalemler). Belgeler RFQ klasöründedir (dilim 2b).
// Yeni RFQ kendi sayfasında açılır; kayıtlı RFQ'nun bilgileri ve kalemleri RFQ sekmesinde yerinde düzenlenir (4001-1 a, `kapat` verilir).
export function RfqGirisi({ rfq, kapat }: { rfq: RfqAyrintisi | null; kapat?: () => void }) {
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
      // Yerinde düzenleme kapanır; yeni RFQ (liste sayfasında açılsa da) kendi kaydına gider.
      if (kapat === undefined || rfq === null) void gezin(`/siparisler/rfq/${String(cevap.id)}`, { replace: true });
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
  const baslik = 'Yeni satış RFQ';
  const aciklama = 'Müşterinin teklif isteği: müşteri, müşterinin RFQ numarası, konu, tarihler ve kalemler. Kendi RFQ numaramız kayıtta verilir.';
  const govde = (
      <form ref={kok} className="tc-sp-form" onSubmit={form.gonder} noValidate aria-label="RFQ">
        {kartlar}
        <GonderimHatasi form={form} etiket={kalemAdi} />
        <div className="tc-sp-kademe-cubuk tc-sp-rfq-cubuk">
          <div className="tc-sp-alt-cubuk">
            {hataSayisi > 0 && <p className="tc-sp-rfq-cubuk-hata">{`${String(hataSayisi)} alanda eksik`}</p>}
            {kapat !== undefined && <Dugme onClick={kapat} disabled={form.gonderiliyor}>Vazgeç</Dugme>}
            <Dugme tur="birincil" type="submit" simge="check" yukleniyor={form.gonderiliyor}>{rfq === null ? "RFQ'yu aç" : 'Kaydet'}</Dugme>
          </div>
        </div>
      </form>
  );
  // 4423: yeni RFQ listenin sayfasında açılır (kapat verilir); eski adres listeye yönlenir.
  if (kapat !== undefined) return <SayfaIciForm baslik={baslik} alt={aciklama} kapat={kapat}>{govde}</SayfaIciForm>;
  return (
    <section className="tc-sp">
      <SayfaBasligi baslik={baslik} alt={aciklama} geriYol={geriYol} geriMetni="RFQ listesine dön" />
      {govde}
    </section>
  );
}
