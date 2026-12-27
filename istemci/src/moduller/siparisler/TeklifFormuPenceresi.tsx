import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  TeklifAyrintiCevabi, TeklifFormuCevabi, TeklifFormuIcerigi, TeklifFormuMetni, TeklifFormuVerisiCevabi, TeklifSurumuCevabi,
} from '#paylasilan/sozlesme/siparisler.ts';
import { DurumKutusu, Dugme, Girdi, Kart, KayitHatasi, OnayPenceresi, Pencere, Rozet, Secim, Sekmeler, useBildirim } from '../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { useAcilisParcasi } from '../../ortak/veri/acilis-kaydi.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKurumLogosu } from '../../ortak/veri/kurum-logosu.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { AlanPaneli } from './AlanPaneli.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { formPdfIletisi, kayitKlasorunePdfYukle } from './form-pdf-kaydet.ts';
import { FormMetniAlanlari, SartAlanlari } from './FormMetniAlanlari.tsx';
import { FormOnizleme } from './FormOnizleme.tsx';
import { FORM_SOZLERI, alanBasilir, alanEtiketi, kdvOraniOku, type FormVerisi } from './teklif-formu.ts';
import { teklifDosyaAdi, teklifKagidi } from './teklif-pdf.ts';
import { TeklifEpostasiPenceresi, type TeklifEpostasiIstegi } from './TeklifEpostasiPenceresi.tsx';
import { girilenFiyat, satisIskontolu } from './satis-birimi.ts';
import { surumKalemleri, surumVerilmez } from './surum-kosullari.ts';
import { eskiyseYenile, useKorumaliGonderim, useYazabilir } from './yazma.ts';
import './teklif-formu.css';

interface Ozellikler { acik: boolean; kapat: () => void; teklif: TeklifAyrintiCevabi; surum: TeklifSurumuCevabi }

const KDV_VARSAYILAN = '20';
const ayni = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const kopya = (m: TeklifFormuMetni): TeklifFormuMetni => ({ dil: m.dil, icerik: { ...m.icerik, sartlar: [...m.icerik.sartlar] } });
// 3794: gizlenince müşteriye giden formda eksik kalan ana sayılar; ön izlemenin altında sessizce yazılır.
const ANA_ALANLAR = ['sutunMiktar', 'sutunTutar', 'toplamGenel'] as const;
const SEKMELER = [{ anahtar: 'duzen', baslik: 'Düzenle', simge: 'edit' }, { anahtar: 'kagit', baslik: 'Ön izleme', simge: 'file' }] as const;

// Teklif formu penceresi (3245 d): şablon seçilir (varsayılan önce gelir), ilgili kişi ve KDV oranı yazılır; ikisi saklanmaz.
// 3461: KDV oranı sürümün oranıyla açılır (oransız eski sürümde 20); pencerede değiştirilen oran yalnız o basıma girer.
// 3328: teklifi yazan, formun metnini (başlık, giriş, şartlar, imzalar, alt bilgi) yanındaki canlı kâğıtla bu teklif için değiştirir;
// "Bu teklif için kaydet" metni teklife yazar, "Şablona dön" kaydı kaldırır. Kaydetmeden de basılır: basım ekrandaki metinle olur.
// 4457: ön izleme ve "PDF indir" aynı PDF'tir (referans form düzeni, satın alma formlarıyla aynı çizici); düzenleme alanları kapalı gelir,
// "Formu düzenle" açar. 4026: indirilen PDF ve teklifin RFQ klasörüne (RFQ'suz teklifte müşteri klasörüne) kişinin
// kendi Ortak Dosyalar hakkıyla eklenir; hakkı yoksa basım yine olur.
export function TeklifFormuPenceresi({ acik, kapat, teklif, surum }: Ozellikler) {
  const ayar = useQuery({ queryKey: anahtarlar.teklifFormuAyari, queryFn: () => api.get<TeklifFormuCevabi>('/siparisler/teklif-formu'), enabled: acik });
  const logo = useKurumLogosu(acik);
  const [sablonId, sablonIdYaz] = useState<number | null>(null);
  const [ilgili, ilgiliYaz] = useState('');
  const surumKdv = surum.kdvOrani === null ? KDV_VARSAYILAN : String(Number(surum.kdvOrani)).replace('.', ',');
  const [kdvGirdi, kdvGirdiYaz] = useState(surumKdv);
  useEffect(() => { kdvGirdiYaz(surumKdv); }, [surumKdv]);
  const kdvOrani = kdvOraniOku(kdvGirdi);
  // Form müşteriye gider: sürümdeki orandan ayrılan oran sessiz kalmasın.
  const formKdvSapti = surum.kdvOrani !== null && kdvOrani !== null && Number(kdvOrani) !== Number(surum.kdvOrani);
  const sorgu = { surumNo: surum.surumNo, kdvOrani: kdvOrani ?? KDV_VARSAYILAN };
  const veri = useQuery({
    queryKey: anahtarlar.teklifFormuVerisi(teklif.id, sorgu),
    queryFn: () => api.get<TeklifFormuVerisiCevabi>(`/siparisler/teklifler/${String(teklif.id)}/form?surumNo=${String(sorgu.surumNo)}&kdvOrani=${encodeURIComponent(sorgu.kdvOrani)}`),
    enabled: acik && kdvOrani !== null,
    placeholderData: (onceki) => onceki,
    // Pencere her açılışta teklifin güncel metni ve sürümüyle başlar.
    staleTime: 0,
  });

  const sablonlar = ayar.data?.sablonlar ?? [];
  const sablon = sablonlar.find((s) => s.id === sablonId) ?? sablonlar.find((s) => s.varsayilan) ?? sablonlar[0] ?? null;
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const korumali = useKorumaliGonderim();
  // Kabul edilen, reddedilen ya da siparişe dönen teklifin basılı metni değişmez (sunucu da reddeder); kayıtlı metinle basılır.
  const yazabilir = useYazabilir() && teklif.durum !== 'kabul' && teklif.durum !== 'red' && teklif.durum !== 'siparis';
  const [taslak, taslakYaz] = useState<TeklifFormuMetni | null>(null);
  const [gorunum, gorunumYaz] = useState<'duzen' | 'kagit'>('kagit');
  const [duzenAcik, duzenAcikYaz] = useState(false);
  const [indiriliyor, indiriliyorYaz] = useState(false);
  const [eposta, epostaYaz] = useState<TeklifEpostasiIstegi | null>(null);
  const [epostaHazirlaniyor, epostaHazirlaniyorYaz] = useState(false);
  // 3794: dar ekranda küçülen kâğıt okunmazsa gerçek boyutta açılır, yana kaydırılır.
  const [buyuk, buyukYaz] = useState(false);
  const [kaydediliyor, kaydediliyorYaz] = useState(false);
  const [onay, onayYaz] = useState<'kapat' | 'sifirla' | null>(null);
  // Kayıtlı metin varsa o, yoksa seçilen şablon; şablon seçimi kayıtlı metnin yerine o şablonu taslak yapar.
  const { kayit: metinKaydi, yeni: yeniMetin, al: metinAl } = useAcilisParcasi(veri.data, (v) => v?.metin ?? null, taslak !== null);
  const [hata, hataYaz] = useState<string | null>(null);
  const kayitli = metinKaydi?.metin ?? null;
  const sablonMetni: TeklifFormuMetni | null = sablon === null ? null : { dil: sablon.dil, icerik: sablon.icerik };
  const taban = kayitli ?? sablonMetni;
  const metin = taslak ?? taban;
  const kaydedilmedi = taslak !== null && !ayni(taslak, taban);
  const icerikYaz = (p: Partial<TeklifFormuIcerigi>) => { if (metin !== null) taslakYaz({ dil: metin.dil, icerik: { ...kopya(metin).icerik, ...p } }); };
  const sablonSec = (id: number) => {
    sablonIdYaz(id);
    const s = sablonlar.find((x) => x.id === id);
    taslakYaz(s === undefined || kayitli === null ? null : kopya({ dil: s.dil, icerik: s.icerik }));
  };
  const metniYaz = async (yeni: TeklifFormuMetni | null, iletisi: string) => {
    if (metinKaydi === undefined) return;
    kaydediliyorYaz(true);
    hataYaz(null);
    try {
      const cevap = await korumali<TeklifAyrintiCevabi>(`/siparisler/teklifler/${String(teklif.id)}/form-metni-kaydet`, { surum: metinKaydi.surum, metin: yeni });
      istemci.setQueryData(anahtarlar.teklif(teklif.id), cevap);
      await istemci.invalidateQueries({ queryKey: ['siparisler', 'teklif', 'form', teklif.id] });
      taslakYaz(null);
      bildir('tamam', iletisi);
    } catch (h) {
      hataYaz(hataIletisi(h, 'Form metni kaydedilemedi.'));
      eskiyseYenile(istemci, ['siparisler', 'teklif', 'form', teklif.id], h);
      eskiyseYenile(istemci, anahtarlar.teklif(teklif.id), h);
    } finally {
      kaydediliyorYaz(false);
    }
  };
  const baslikBos = metin !== null && metin.icerik.baslik.trim() === '';
  useAyrilmaUyarisi('Teklif formu', acik && kaydedilmedi);
  const kapatIste = () => { if (kaydedilmedi) onayYaz('kapat'); else kapat(); };
  const gizliAna = metin === null ? [] : ANA_ALANLAR.filter((k) => !alanBasilir(metin.icerik, k)).map((k) => alanEtiketi(metin.icerik, k, metin.dil));
  const kayit = veri.data === undefined || metin === null ? undefined : {
    musteriUnvan: veri.data.musteri.ad, musteriAdres: veri.data.musteri.adres, musteriVergiDairesi: veri.data.musteri.vergiDairesi,
    musteriVergiNo: veri.data.musteri.vergiNo, teklifTur: FORM_SOZLERI[metin.dil].satisTeklifi, teklifKonu: teklif.baslik,
  };

  const onayBekler = surumVerilmez(teklif, surum);
  const formVerisi = useMemo<FormVerisi | null>(() => {
    if (!veri.data) return null;
    const fiyat = new Map(surum.fiyatlar.map((f) => [f.satirId, f]));
    return {
      no: teklif.no, surumNo: surum.surumNo, tarih: surum.olusturma, gecerlilik: surum.gecerlilik, baslik: teklif.baslik, paraBirimi: teklif.paraBirimi,
      teslimGun: surum.teslimGun, terminTarihi: surum.terminTarihi, odemeKosulu: surum.odemeKosulu, iskontoOrani: surum.iskontoOrani,
      satirlar: surumKalemleri(teklif, surum).map((s) => ({
        // 4341: satış birimli kalem müşteriye satış biriminde yazılır (miktar, birim, fiyat); tutar aynıdır.
        id: s.id, kod: s.malzemeKodu, ad: s.tanim, miktar: s.siparisBirimi?.miktar ?? s.miktar, birim: s.siparisBirimi?.ad ?? s.birim, yerlilik: s.yerlilikOrani,
        aciklama: s.aciklama ?? null, musteriKodu: s.musteriKodu ?? null,
        birimFiyat: girilenFiyat(fiyat.get(s.id)), iskontoluFiyat: satisIskontolu(fiyat.get(s.id)?.iskontoluFiyat ?? null, s), tutar: fiyat.get(s.id)?.tutar ?? null,
      })),
      musteri: veri.data.musteri, ilgili,
      onaylayan: surum.iskontoOnaylayan, onayBekler, hazirlayan: veri.data.hazirlayan, musteriReferansi: veri.data.musteriReferansi,
      toplam: {
        araToplam: veri.data.araToplam, iskontoTutari: veri.data.iskontoTutari, kdvHaric: veri.data.kdvHaric,
        kdvOrani: veri.data.kdvOrani, kdvTutari: veri.data.kdvTutari, genelToplam: veri.data.genelToplam,
      },
    };
  }, [veri.data, teklif, surum, ilgili, onayBekler]);

  // 4026 a: PDF fiyatlıdır; yalnız satış fiyatını gören yükler.
  const yetki = useYetki();
  const ortakDosyalarVar = yetki.var('sayfa.ortak-dosyalar') && yetki.var('siparisler.fiyat-oku');
  const kurum = ayar.data?.kurum;
  const logoAdresi = logo.data?.logo ?? null;
  // Kâğıt yalnız içeriği değişince yeniden kurulur (ön izleme her yeni kâğıtta yeniden çizer).
  const kagit = useMemo(() => {
    const dil = metin?.dil;
    const icerik = metin?.icerik;
    return dil === undefined || icerik === undefined || formVerisi === null || kurum === undefined ? null
      : teklifKagidi({ dil, icerik, kurum, veri: formVerisi, logo: logoAdresi });
  }, [metin?.dil, metin?.icerik, formVerisi, kurum, logoAdresi]);
  const pdfKaydet = (pdf: Uint8Array) => {
    if (formVerisi === null) return;
    const [tur, id, klasor] = teklif.rfqId === null ? ['firma', teklif.firmaId, 'müşteri'] as const : ['rfq', teklif.rfqId, 'RFQ'] as const;
    kayitKlasorunePdfYukle(tur, id, teklifDosyaAdi(formVerisi), () => Promise.resolve(pdf), ortakDosyalarVar).then(
      (s) => {
        if (s === 'kaydedildi' && teklif.rfqId !== null) void istemci.invalidateQueries({ queryKey: anahtarlar.rfqBelgeleri(teklif.rfqId) });
        const { ton, metin: ileti } = formPdfIletisi('Teklif formunun', klasor, s);
        bildir(ton, ileti);
      },
      (h: unknown) => { bildir('hata', `Teklif formunun PDF'i Ortak Dosyalar'a eklenemedi: ${hataIletisi(h, 'bilinmeyen hata')}`); },
    );
  };
  const indir = async () => {
    if (kagit === null) return;
    indiriliyorYaz(true);
    try {
      const { formPdf, pdfIndir } = await import('../../ortak/pdf/index.ts');
      const pdf = await formPdf(kagit);
      pdfIndir(pdf, `${teklif.no}-S${String(surum.surumNo)}.pdf`);
      pdfKaydet(pdf);
    } catch (h) {
      bildir('hata', `Teklif formunun PDF'i üretilemedi: ${hataIletisi(h, 'bilinmeyen hata')}`);
    } finally {
      indiriliyorYaz(false);
    }
  };

  // 4516 a: e-postanın eki ekrandaki formun PDF'idir (kaydedilmemiş metin dahil, PDF indir ile aynı).
  const epostaAc = async () => {
    if (kagit === null) return;
    epostaHazirlaniyorYaz(true);
    try {
      const { formPdf } = await import('../../ortak/pdf/index.ts');
      const pdf = await formPdf(kagit);
      epostaYaz({ teklifId: teklif.id, teklifNo: teklif.no, surumNo: surum.surumNo, pdf, pdfAdi: `${teklif.no}-S${String(surum.surumNo)}.pdf` });
    } catch (h) {
      bildir('hata', `Teklif formunun PDF'i üretilemedi: ${hataIletisi(h, 'bilinmeyen hata')}`);
    } finally {
      epostaHazirlaniyorYaz(false);
    }
  };

  const hazir = kagit !== null;

  return (
    <Pencere
      acik={acik}
      kapat={kapatIste} yaziSorusu={false}
      baslik={`Teklif formu · ${teklif.no} · Sürüm ${String(surum.surumNo)}`}
      tur={yazabilir ? 'tam' : 'yan'}
      genis
      alt={(
        <>
          <Dugme onClick={kapatIste}>Kapat</Dugme>
          {yazabilir && (
            <Dugme tur={kaydedilmedi ? 'birincil' : 'ikincil'} simge="check" disabled={!kaydedilmedi || baslikBos || metin === null} yukleniyor={kaydediliyor}
              onClick={() => { if (metin !== null) void metniYaz(metin, 'Form metni bu teklif için kaydedildi.'); }}>
              Bu teklif için kaydet
            </Dugme>
          )}
          {teklif.arsiv === null && !onayBekler && (
            <Dugme simge="mail" onClick={() => { void epostaAc(); }} yukleniyor={epostaHazirlaniyor} disabled={!hazir || veri.isFetching || kdvOrani === null}>E-posta</Dugme>
          )}
          <Dugme tur={yazabilir && kaydedilmedi ? 'ikincil' : 'birincil'} simge="download" onClick={() => { void indir(); }} yukleniyor={indiriliyor} disabled={!hazir || veri.isFetching || kdvOrani === null}>PDF indir</Dugme>
        </>
      )}
    >
      <div className={yazabilir ? 'tc-sp-yigin tc-tf-pencere-govde' : 'tc-sp-yigin'}>
        <KayitHatasi ileti={hata} yazilanDurur={kaydedilmedi} yenile={yeniMetin ? () => { metinAl(yeniMetin); taslakYaz(null); hataYaz(null); } : undefined} />
        <div className="tc-tf-arac">
          <Secim
            etiket="Şablon"
            secenekler={sablonlar.map((s) => ({ deger: String(s.id), baslik: s.varsayilan ? `${s.ad} (varsayılan)` : s.ad }))}
            value={sablon === null ? '' : String(sablon.id)}
            onChange={(o) => sablonSec(Number(o.target.value))}
            disabled={sablonlar.length === 0}
          />
          <Girdi etiket="İlgili kişi" ipucu="İsteğe bağlı; kaydedilmez." autoComplete="off" maxLength={80} value={ilgili} onChange={(o) => ilgiliYaz(o.target.value)} />
          <Girdi
            etiket="KDV oranı (%)"
            inputMode="decimal"
            autoComplete="off"
            value={kdvGirdi}
            {...(surum.kdvOrani === null || formKdvSapti ? {} : { ipucu: `Teklifte %${surumKdv}; burada değiştirmek teklifi değiştirmez.` })}
            onChange={(o) => kdvGirdiYaz(o.target.value)}
            hata={kdvOrani === null ? 'KDV oranı 0 ile 100 arasında, en çok iki ondalıklı bir sayıdır.' : undefined}
          />
        </div>
        {onayBekler && (
          <p className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status"><strong>Onay bekliyor.</strong> Bu sürüm onaylanmadan müşteriye verilmez; e-postayla gönderilmez, forma da bu yazılır.</p>
        )}
        {formKdvSapti && (
          <p className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status">{`Bu formda %${kdvGirdi.trim()} yazacak; teklif sürümünde %${surumKdv}.`}</p>
        )}
        {ayar.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(ayar.error, 'Form şablonları alınamadı')} yenile={() => { void ayar.refetch(); }} />}
        {veri.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(veri.error, 'Form verisi alınamadı')} yenile={() => { void veri.refetch(); }} />}
        {!ayar.isError && !veri.isError && kagit === null && <DurumKutusu durum="yukleniyor" />}
        {kagit !== null && metin !== null && (
          <div className={yazabilir && duzenAcik ? 'tc-tf-duzen tc-tf-pencere-duzen' : undefined} data-gorunum={gorunum}>
            {yazabilir && duzenAcik && (
              <>
                <div className="tc-tf-pencere-sekme"><Sekmeler etiket="Form görünümü" sekmeler={SEKMELER} secili={gorunum} sec={gorunumYaz} /></div>
                <div className="tc-tf-sutun tc-tf-pencere-alanlar">
                  <Kart baslik="Metin" simge="edit">
                    {kayitli !== null && !kaydedilmedi && <p><Rozet ton="bilgi">Bu teklife özel metin kayıtlı</Rozet></p>}
                    {kaydedilmedi && <p><Rozet ton="uyari">Kaydedilmedi</Rozet></p>}
                    <p className="tc-tf-ipucu">Kaydedince yalnız bu teklifin formu değişir. Bütün yeni teklifler için: Sistem Ayarları › Belge ve numaralar › Teklif formu. Kalem, fiyat ve koşullar tekliften gelir.</p>
                    <FormMetniAlanlari icerik={metin.icerik} degistir={icerikYaz} />
                  </Kart>
                  <Kart baslik="Alanlar" simge="layers">
                    <AlanPaneli icerik={metin.icerik} dil={metin.dil} degistir={icerikYaz} {...(kayit === undefined ? {} : { kayit })} />
                  </Kart>
                  <Kart baslik={`Şartlar (${String(metin.icerik.sartlar.length)})`} simge="list">
                    <SartAlanlari icerik={metin.icerik} degistir={icerikYaz} />
                  </Kart>
                  {(kayitli !== null || kaydedilmedi) && (
                    <div className="tc-tf-arac">
                      <Dugme simge="rotate" yukleniyor={kaydediliyor && kayitli !== null} onClick={() => onayYaz('sifirla')}>
                        Şablona sıfırla
                      </Dugme>
                    </div>
                  )}
                </div>
              </>
            )}
            <div className="tc-tf-onizleme tc-tf-sutun">
              <div className="tc-tf-buyut">
                {yazabilir && (
                  <Dugme simge="edit" aria-expanded={duzenAcik} onClick={() => { duzenAcikYaz((d) => !d); gorunumYaz(duzenAcik ? 'kagit' : 'duzen'); }}>
                    {duzenAcik ? 'Düzenlemeyi kapat' : 'Formu düzenle'}
                  </Dugme>
                )}
                <Dugme simge={buyuk ? 'fit' : 'zin'} aria-pressed={buyuk} onClick={() => buyukYaz((b) => !b)}>{buyuk ? 'Sığdır' : 'Büyüt'}</Dugme>
              </div>
              <div className="tc-tf-kutu-olcek" data-buyuk={buyuk || undefined}>
                <FormOnizleme kagit={kagit} etiket={`Teklif ${teklif.no} formunun ön izlemesi`} />
              </div>
              {gizliAna.length > 0 && <p className="tc-tf-sessiz-not" role="status">{`Gizli: ${gizliAna.join(', ')}. Form müşteriye bu hâliyle gider.`}</p>}
              <p className="tc-tf-ipucu">{`Ön izleme indirilecek PDF’in kendisidir.${ortakDosyalarVar ? ' İndirince PDF, hakkınız varsa Ortak Dosyalar’da Fiyatlı formlar’a da eklenir.' : ''}`}</p>
            </div>
          </div>
        )}
      </div>
      <OnayPenceresi
        acik={onay === 'kapat'}
        baslik="Kaydedilmemiş değişiklik var"
        onayMetni="Kaydetmeden kapat"
        tehlikeli
        onayla={() => { onayYaz(null); taslakYaz(null); hataYaz(null); kapat(); }}
        vazgec={() => onayYaz(null)}
      >
        <p>Bu teklifin formunda yaptığınız değişiklikler kaybolur.</p>
      </OnayPenceresi>
      <OnayPenceresi
        acik={onay === 'sifirla'}
        baslik="Şablona sıfırlansın mı?"
        onayMetni="Şablona sıfırla"
        tehlikeli
        yukleniyor={kaydediliyor}
        onayla={() => { onayYaz(null); if (kayitli === null) taslakYaz(null); else void metniYaz(null, 'Form şablona döndü.'); }}
        vazgec={() => onayYaz(null)}
      >
        <p>Bu teklife özel metin, alan etiketleri, gizlenen ve kaldırılan alanlar silinir; form seçili şablonla basılır.</p>
      </OnayPenceresi>
      <TeklifEpostasiPenceresi istek={eposta} kapat={() => { epostaYaz(null); }} />
    </Pencere>
  );
}
