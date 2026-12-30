import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { RfqAyrintisi, RfqEkleGovdesi, RfqListesiCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { BirimSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { CokSatir, FormBolumu, FormHucre, FormIzgara, FormKarti, GitBaglantisi, Girdi, KalemTablosu, KayitHatasi, OzetliForm, SayfaIciForm, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { useAcilisKaydi } from '../../ortak/veri/acilis-kaydi.ts';
import { api } from '../../ortak/veri/api.ts';
import { FirmaKoduSecimi, kayitliKodIpucu, useFirmaKodlari } from '../../ortak/veri/firma-kodlari.tsx';
import { useForm, type AlanHatalari } from '../../ortak/veri/form.ts';
import { anahtarlar } from './anahtarlar.ts';
import type { SecilenFirma } from './FirmaSecici.tsx';
import { GonderimHatasi } from './GonderimHatasi.tsx';
import { BELIRSIZ_SAYI, belirsizSayi, bosYap, bugun, girdiMetni, paraBirimiSecenekleri, sayiGirdisi, sayiHatasi } from './gorunum.ts';
import { useKalemKlavyesi, useSatirYamasi } from './kalem-klavye.ts';
import { KalemEki } from './KalemEki.tsx';
import { useKalemYapistirma } from './kalem-yapistir.ts';
import { KOD_BAGLANMADI, KalemKodu } from './KalemKodu.tsx';
import { KalemTanimi } from './KalemTanimi.tsx';
import { type SecilenKart } from './MalzemeSecici.tsx';
import { MusteriArama } from './MusteriArama.tsx';
import { rfqFormuOzeti } from './rfq-formu-ozeti.ts';
import { gecmisAsamaUyarisi } from './rfq-gorunum.ts';
import { SayfaBasligi } from './SayfaBasligi.tsx';
import { YerindeForm } from './YerindeForm.tsx';
import { eskiyseYenile, useKorumaliGonderim } from './yazma.ts';
import './siparisler.css';
import './rfq.css';

interface KalemDegeri { anahtar: number; id: number | null; kart: SecilenKart | null; kod: string | null; tanim: string; miktar: string; birim: string; yillikAdet: string; partiMiktari: string }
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
const bosKalem = (): KalemDegeri => ({ anahtar: ++kalemSayaci, id: null, kart: null, kod: null, tanim: '', miktar: '', birim: 'adet', yillikAdet: '', partiMiktari: '' });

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
      kod: null,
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
    if (k.kod !== null && k.kod.trim() !== '') hata[`kalemler.${i}.kart`] = KOD_BAGLANMADI;
    if (k.kart === null && k.tanim.trim() === '') hata[`kalemler.${i}.tanim`] = 'Malzeme seçin ya da tanımı yazın.';
    if (k.miktar.trim() === '') hata[`kalemler.${i}.miktar`] = 'Miktar zorunlu.';
    else { const h = sayiHatasi(k.miktar); if (h !== undefined) hata[`kalemler.${i}.miktar`] = h; }
    if (k.yillikAdet.trim() !== '' && belirsizSayi(k.yillikAdet)) hata[`kalemler.${i}.yillikAdet`] = BELIRSIZ_SAYI;
    if (k.partiMiktari.trim() !== '' && belirsizSayi(k.partiMiktari)) hata[`kalemler.${i}.partiMiktari`] = BELIRSIZ_SAYI;
  });
  return hata;
}

// Listenin bütününe verilen reddin kutusu yoktur; formun başında yazar.
const alanEsle = (alan: string): string | null => (alan === 'firmaId' ? 'firma' : alan === 'kalemler' ? null : alan.replace(/^(kalemler\.\d+)\.malzemeNo$/, '$1.kart'));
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

// Aynı müşterinin aynı numaralı başka RFQ'su. Kayıt engellenmez: müşteri numarayı yeniden kullanabilir. İptal edilen sayılmaz.
// Numara yazılırken her harfte aranmasın diye kısa bir süre beklenir.
function useAyniRfqlar(firmaId: number | null, musteriRfqNo: string, kendisi: number | null) {
  const yazilan = musteriRfqNo.trim();
  const [no, noYaz] = useState(yazilan);
  useEffect(() => { const s = setTimeout(() => noYaz(yazilan), 300); return () => clearTimeout(s); }, [yazilan]);
  const sorgu = { ara: no, sayfaBoyu: 50 };
  const cevap = useQuery({
    queryKey: anahtarlar.rfqListe(sorgu),
    queryFn: () => api.get<RfqListesiCevabi>(`/siparisler/rfq?ara=${encodeURIComponent(no)}&sayfaBoyu=50`),
    enabled: firmaId !== null && no !== '',
  });
  if (no !== yazilan || firmaId === null || no === '') return [];
  return (cevap.data?.satirlar ?? []).filter((r) => r.id !== kendisi && r.firmaId === firmaId && r.durum !== 'iptal' && kucukHarf(r.musteriRfqNo) === kucukHarf(no));
}
const kucukHarf = (m: string | null): string => (m ?? '').trim().toLocaleLowerCase('tr');
const GECMIS_TARIH = 'Tarih geçmiş; yanlış yazılmadıysa kaydedebilirsiniz.';

// Yeni RFQ özetli formun kartlarında, kayıtlı RFQ'nun yerinde düzenlemesi kaydın kendi bölümlerinde çizilir.
function Bolum({ yeni, simge, baslik, not, children }: { yeni: boolean; simge: SimgeAdi; baslik: string; not?: string; children: ReactNode }) {
  return yeni ? <FormKarti simge={simge} baslik={baslik} not={not}>{children}</FormKarti> : <FormBolumu baslik={not === undefined ? baslik : `${baslik} · ${not}`}>{children}</FormBolumu>;
}

// 3829 dilim 2a: RFQ girişi (müşteri, konu, tarihler, kalemler). Belgeler RFQ klasöründedir (dilim 2b).
// Yeni RFQ kendi sayfasında açılır; kayıtlı RFQ'nun bilgileri ve kalemleri RFQ sekmesinde yerinde düzenlenir (4001-1 a, `kapat` verilir).
export function RfqGirisi({ rfq: canli, kapat }: { rfq: RfqAyrintisi | null; kapat?: () => void }) {
  const gezin = useNavigate();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const ekle = useKorumaliGonderim();
  const { kayit: rfq, yeni, al } = useAcilisKaydi(canli);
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
      if (rfq === null) return ekle<RfqAyrintisi>('/siparisler/rfq/ekle', firmaKodu === null ? govde : { ...govde, firmaKodu });
      return api.post<RfqAyrintisi>(`/siparisler/rfq/${String(rfq.id)}/guncelle`, { ...govde, surum: rfq.surum });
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
  const ayniRfqlar = useAyniRfqlar(d.firma?.id ?? null, d.musteriRfqNo, rfq?.id ?? null);
  // Kayıtlı RFQ'da tarih zamanla geçer; uyarı yalnız yeni yazılan tarihe çıkar.
  const gecmis = (alan: 'istenenTarih' | 'sonTarih') => (d[alan] !== '' && d[alan] < bugun() && d[alan] !== (rfq?.[alan] ?? '') ? { ipucu: GECMIS_TARIH } : {});
  const kalemDegistir = useSatirYamasi(d.kalemler, (kalemler) => form.degistir({ kalemler }));
  const kartSec = (i: number, kart: SecilenKart, koddan: boolean) => {
    const k = d.kalemler[i];
    const tanimKalir = koddan && k !== undefined && k.tanim.trim() !== '' && k.tanim.trim() !== k.kart?.ad;
    klavye.secildi(i);
    kalemDegistir(i, { kart, kod: null, ...(tanimKalir ? {} : { tanim: kart.ad }) });
  };
  const bosMu = (i: number) => { const s = d.kalemler[i]; return s === undefined || (s.kart === null && (s.kod ?? '').trim() === '' && s.tanim.trim() === '' && s.miktar.trim() === ''); };
  const klavye = useKalemKlavyesi({
    adet: d.kalemler.length, kalemEkle: () => form.degistir({ kalemler: [...d.kalemler, bosKalem()] }),
    bosMu,
  });
  const yapistir = useKalemYapistirma({
    satirlar: d.kalemler, yaz: (kalemler) => form.degistir({ kalemler }), bosMu, paraBirimi: d.paraBirimi, yerlesti: klavye.miktaraOdakla,
    kur: (k) => ({ ...bosKalem(), kod: k.kod === '' ? null : k.kod, miktar: k.miktar }),
  });
  const birimSecenekleri = (secili: string) => {
    const liste = (birimler.data?.birimler ?? []).map((b) => ({ deger: b.kod, baslik: b.kod }));
    if (secili !== '' && !liste.some((b) => b.deger === secili)) liste.unshift({ deger: secili, baslik: secili });
    return liste;
  };

  const kartlar = (
    <>
        <Bolum yeni={rfq === null} simge="building" baslik="Müşteri ve konu">
          <FormIzgara>
            <FormHucre genislik="yarim" git="musteri">
              {rfq === null
                ? <MusteriArama crm="rfq" deger={d.firma} degistir={(f) => form.degistir({ firma: f })} {...(form.hata('firma') === undefined ? {} : { hata: form.hata('firma') })} />
                : <Girdi etiket="Müşteri" value={d.firma?.ad ?? ''} readOnly ipucu="Açılmış RFQ'nun müşterisi değişmez; yanlışsa iptal edip yeniden açın." />}
            </FormHucre>
            <FormHucre genislik="kisa" git="musteri-no"><Girdi etiket="Müşteri RFQ no" required maxLength={60} autoComplete="off" placeholder="Müşterideki numara" ipucu="Belge klasörünün adında da görünür." {...form.alan('musteriRfqNo')} /></FormHucre>
            {ayniRfqlar.length > 0 && (
              <FormHucre genislik="tam">
                <div className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status">
                  <p><strong>Bu müşterinin aynı numaralı RFQ'su var.</strong> Aynı istekse ikinci kez açmayın.</p>
                  <div className="tc-sp-baglantilar">{ayniRfqlar.map((r) => <GitBaglantisi key={r.id} to={`/siparisler/rfq/${String(r.id)}`}>{r.no}</GitBaglantisi>)}</div>
                </div>
              </FormHucre>
            )}
            <FormHucre genislik="kisa"><Secim etiket="Para birimi" required secenekler={paraBirimiSecenekleri(d.paraBirimi)} {...form.alan('paraBirimi')} /></FormHucre>
            <FormHucre genislik="yarim" git="konu"><Girdi etiket="Konu" required autoComplete="off" placeholder="Örnek: braket ailesi yıllık ihtiyaç" {...form.alan('konu')} /></FormHucre>
            <FormHucre genislik="yarim"><Girdi etiket="İlgili kişi" autoComplete="off" placeholder="Müşteride RFQ'yu gönderen" {...form.alan('ilgiliKisi')} /></FormHucre>
            <FormHucre genislik="kisa" git="istenen-tarih"><Girdi etiket="İstenen teslim tarihi" type="date" {...gecmis('istenenTarih')} {...form.alan('istenenTarih')} /></FormHucre>
            <FormHucre genislik="kisa" git="son-tarih"><Girdi etiket="Teklif son tarihi" type="date" {...gecmis('sonTarih')} {...form.alan('sonTarih')} /></FormHucre>
            <FormHucre genislik="kisa"><FirmaKoduSecimi deger={firmaKodu} degistir={firmaKoduYaz} kilitli={rfq !== null} {...(rfq === null ? {} : { ipucu: kayitliKodIpucu('RFQ', rfq.no, rfq.firmaKodu) })} /></FormHucre>
            <FormHucre genislik="tam"><CokSatir etiket="Açıklama" rows={rfq === null ? 1 : 2} placeholder="Müşterinin teknik isterleri, revizyon, malzeme, kaplama" {...form.alan('aciklama')} /></FormHucre>
          </FormIzgara>
        </Bolum>
        <Bolum yeni={rfq === null} simge="list" baslik="Kalemler" not={`${String(d.kalemler.length)} kalem`}>
          {/* Ctrl+Enter kaydeder, Shift+Enter öncekine döner; ikisi formun tuşudur. */}
          <div ref={klavye.kap} className="tc-spk tc-spk-tek" data-git="kalemler" onKeyDown={(o) => { if (rfq !== null || (!o.ctrlKey && !o.metaKey && !o.shiftKey)) klavye.tusa(o); }}>
          <KalemTablosu
            etiket="Kalem"
            sutunlar={[
              { anahtar: 'kod', baslik: 'Malzeme kodu', genislik: 'orta' },
              { anahtar: 'tanim', baslik: 'Ad ya da tanım', genislik: 'genis', zorunlu: true },
              { anahtar: 'miktar', baslik: 'Miktar', genislik: 'kisa', zorunlu: true },
              { anahtar: 'yillikAdet', baslik: 'Yıllık adet', genislik: 'kisa' },
              { anahtar: 'partiMiktari', baslik: 'Parti miktarı', genislik: 'kisa' },
              { anahtar: 'birim', baslik: 'Birim', genislik: 'kisa' },
            ]}
            satirlar={d.kalemler}
            satirAnahtari={(k) => k.anahtar}
            ekle={{ metin: 'Kalem ekle', yap: klavye.ekle }}
            sil={(i) => form.degistir({ kalemler: d.kalemler.filter((_, j) => j !== i) })}
            silinir={() => d.kalemler.length > 1}
            altNot={(k) => <KalemEki sigmazsa={[['tanim', k.tanim]]} notlar={k.kart === null || k.kart.aciklamalar.length === 0 ? [] : [k.kart.aciklamalar.join(' · ')]} />}
            hucre={(k, i, sutun) => {
              const sayi = (alan: 'miktar' | 'yillikAdet' | 'partiMiktari', etiket: string, yer: string, zorunlu = false) => (
                <Girdi
                  etiket={`Kalem ${i + 1} ${etiket}`} required={zorunlu} inputMode="decimal" autoComplete="off" value={k[alan]} placeholder={yer}
                  onChange={(o) => kalemDegistir(i, { [alan]: o.target.value })}
                  {...(form.hata(`kalemler.${i}.${alan}`) === undefined ? {} : { hata: form.hata(`kalemler.${i}.${alan}`) })}
                />
              );
              switch (sutun) {
                case 'kod': return (
                  <KalemKodu
                    etiket={`Kalem ${i + 1} malzeme kodu`} cokluYapistir={yapistir(i)}
                    kart={k.kart} yazilan={k.kod} yaz={(kod) => kalemDegistir(i, { kod })} sec={(kart) => kartSec(i, kart, true)} ilerle={() => klavye.miktaraGec(i)}
                    birak={() => kalemDegistir(i, { kart: null, kod: null, birim: k.kart?.birim ?? k.birim })}
                    {...(form.hata(`kalemler.${i}.kart`) === undefined ? {} : { hata: form.hata(`kalemler.${i}.kart`) })}
                  />
                );
                case 'tanim': return (
                  <KalemTanimi
                    etiket={k.kart === null ? `Kalem ${i + 1} tanım` : `Kalem ${i + 1} tanım (isteğe bağlı)`}
                    tanim={k.tanim}
                    tanimYaz={(t) => kalemDegistir(i, { tanim: t })}
                    kart={k.kart}
                    sec={(kart) => kartSec(i, kart, false)}
                    ilerle={() => klavye.miktaraGec(i)}
                    {...(form.hata(`kalemler.${i}.tanim`) === undefined ? {} : { hata: form.hata(`kalemler.${i}.tanim`) })}
                  />
                );
                case 'miktar': return sayi('miktar', 'miktar', '', true);
                case 'yillikAdet': return sayi('yillikAdet', 'yıllık adet', 'Bilinmiyorsa boş');
                case 'partiMiktari': return sayi('partiMiktari', 'parti miktarı', 'Sipariş başına');
                case 'birim': return k.kart !== null
                  ? <Girdi etiket={`Kalem ${i + 1} birim`} readOnly value={k.kart.birim ?? '—'} />
                  : (
                    <Secim
                      etiket={`Kalem ${i + 1} birim`} bosSecenek="Birim yok" secenekler={birimSecenekleri(k.birim)} value={k.birim}
                      onChange={(o) => kalemDegistir(i, { birim: o.target.value })}
                      {...(form.hata(`kalemler.${i}.birim`) === undefined ? {} : { hata: form.hata(`kalemler.${i}.birim`) })}
                    />
                  );
                default: return null;
              }
            }}
          />
          <p className="tc-spk-ipucu">Excel'den satırları kod kutusuna yapıştırın: kod, miktar.</p>
          </div>
        </Bolum>
    </>
  );
  if (kapat !== undefined && rfq !== null) {
    return (
      <YerindeForm baslik="RFQ bilgileri" form={form} vazgec={kapat} uyari={gecmisAsamaUyarisi(rfq, 'rfq')} {...(yeni ? { yenile: () => { al(yeni); form.sifirla(ilkDegerler(yeni)); } } : {})}>
        {kartlar}
        <GonderimHatasi form={form} etiket={kalemAdi} cubuklu />
      </YerindeForm>
    );
  }
  const baslik = 'Yeni satış RFQ';
  const aciklama = 'Müşterinin teklif isteği: müşteri, müşterinin RFQ numarası, konu, tarihler ve kalemler. Kendi RFQ numaramız kayıtta verilir.';
  const govde = (
    <OzetliForm
      sayfada ozet={rfqFormuOzeti({ d, kalemSayisi: d.kalemler.length, hatalar: dogrula(d) })} kaydetAdi="RFQ'yu aç"
      gonder={() => { form.gonder(); }} {...(kapat === undefined ? {} : { vazgec: kapat })} suruyor={form.gonderiliyor} hataNo={form.hataNo}
    >
      <KayitHatasi ileti={form.genelHata} />
      {kartlar}
    </OzetliForm>
  );
  // 4423: yeni RFQ listenin sayfasında açılır (kapat verilir); eski adres listeye yönlenir.
  if (kapat !== undefined) return <SayfaIciForm baslik={baslik} alt={aciklama} kapat={kapat}>{govde}</SayfaIciForm>;
  return (
    <section className="tc-sp">
      <SayfaBasligi baslik={baslik} alt={aciklama} geriYol="/siparisler/rfq" geriMetni="RFQ listesine dön" />
      {govde}
    </section>
  );
}
