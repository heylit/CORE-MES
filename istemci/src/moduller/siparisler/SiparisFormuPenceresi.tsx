import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SiparisAyrintisi, SiparisFormuMetniCevabi, TeklifFormuCevabi, TeklifFormuIcerigi, TeklifFormuKurumu, TeklifFormuMetni } from '#paylasilan/sozlesme/siparisler.ts';
import { DurumKutusu, Dugme, Girdi, Kart, KayitHatasi, OnayPenceresi, Pencere, Rozet, Secim, Sekmeler, useBildirim } from '../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { useAcilisParcasi } from '../../ortak/veri/acilis-kaydi.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKurumLogosu } from '../../ortak/veri/kurum-logosu.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { eksikOzeti, useSiparisinLogoEksigi } from '../logo/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { formPdfIletisi, kayitKlasorunePdfYukle } from './form-pdf-kaydet.ts';
import { FormMetniAlanlari, SartAlanlari } from './FormMetniAlanlari.tsx';
import { FormOnizleme } from './FormOnizleme.tsx';
import { kayittanKagit } from './pdf-sutunu.tsx';
import { siparisDosyaAdi, siparisKagidi } from './siparis-pdf.ts';
import { logoVerisi } from './teklif-pdf.ts';
import { eskiyseYenile, useKorumaliGonderim, useYazabilir } from './yazma.ts';
import './teklif-formu.css';

interface Ozellikler { acik: boolean; kapat: () => void; siparis: SiparisAyrintisi; fiyatGorur: boolean }

const BOS_KURUM: TeklifFormuKurumu = { unvan: '', adres: '', telefon: '', eposta: '', vergi: '' };
const ayni = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const kopya = (m: TeklifFormuMetni): TeklifFormuMetni => ({ dil: m.dil, icerik: { ...m.icerik, sartlar: [...m.icerik.sartlar] } });
const SEKMELER = [{ anahtar: 'duzen', baslik: 'Düzenle', simge: 'edit' }, { anahtar: 'kagit', baslik: 'Ön izleme', simge: 'file' }] as const;

// 4516 a (M2): sipariş formu penceresi, teklif formu penceresinin kalıbıyla. Ön izleme indirilecek PDF'in kendisidir; "Formu düzenle"
// yanda başlık, giriş, şartlar, imza ve alt bilgiyi açar, kâğıtla yan yana kayar. "Bu sipariş için kaydet" metni siparişe yazar,
// "Şablona sıfırla" kaydı kaldırır. Kalemler, fiyatlar ve koşullar siparişten gelir. İptal edilen siparişte metin değişmez.
// Şablonu göremeyen kişi (fiyat yetkisi yok) kayıtlı metinle, o da yoksa sabit düzenle basar.
export function SiparisFormuPenceresi({ acik, kapat, siparis, fiyatGorur }: Ozellikler) {
  const ayar = useQuery({
    queryKey: anahtarlar.siparisFormuAyari, queryFn: () => api.get<TeklifFormuCevabi>('/siparisler/siparis-formu'), enabled: acik && fiyatGorur,
  });
  const kayit = useQuery({
    queryKey: anahtarlar.siparisFormMetni(siparis.id),
    queryFn: () => api.get<SiparisFormuMetniCevabi>(`/siparisler/${String(siparis.id)}/form-metni`),
    enabled: acik,
    // Pencere her açılışta siparişin güncel metni ve sürümüyle başlar.
    staleTime: 0,
  });
  const logo = useKurumLogosu(acik);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const korumali = useKorumaliGonderim();
  const yetki = useYetki();
  const ortakDosyalarVar = yetki.var('sayfa.ortak-dosyalar') && fiyatGorur;
  const yazabilir = useYazabilir() && kayit.data?.degisir === true;

  const [sablonId, sablonIdYaz] = useState<number | null>(null);
  const [ilgili, ilgiliYaz] = useState('');
  const [taslak, taslakYaz] = useState<TeklifFormuMetni | null>(null);
  const [gorunum, gorunumYaz] = useState<'duzen' | 'kagit'>('kagit');
  const [duzenAcik, duzenAcikYaz] = useState(false);
  const [buyuk, buyukYaz] = useState(false);
  const [indiriliyor, indiriliyorYaz] = useState(false);
  const [kaydediliyor, kaydediliyorYaz] = useState(false);
  const [onay, onayYaz] = useState<'kapat' | 'sifirla' | null>(null);

  const sablonlar = ayar.data?.sablonlar ?? [];
  const sablon = sablonlar.find((s) => s.id === sablonId) ?? sablonlar.find((s) => s.varsayilan) ?? sablonlar[0] ?? null;
  const { kayit: metinKaydi, yeni: yeniMetin, al: metinAl } = useAcilisParcasi(kayit.data, (v) => v?.metin ?? null, taslak !== null);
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
      const cevap = await korumali<SiparisFormuMetniCevabi>(`/siparisler/${String(siparis.id)}/form-metni-kaydet`, { surum: metinKaydi.surum, metin: yeni });
      istemci.setQueryData(anahtarlar.siparisFormMetni(siparis.id), cevap);
      // Kayıt siparişin sürümünü ilerletir; sayfadaki komutlar yeni sürümle gitsin.
      await istemci.invalidateQueries({ queryKey: anahtarlar.siparis(siparis.id) });
      taslakYaz(null);
      bildir('tamam', iletisi);
    } catch (h) {
      hataYaz(hataIletisi(h, 'Form metni kaydedilemedi.'));
      eskiyseYenile(istemci, anahtarlar.siparisFormMetni(siparis.id), h);
    } finally {
      kaydediliyorYaz(false);
    }
  };
  const baslikBos = metin !== null && metin.icerik.baslik.trim() === '';
  useAyrilmaUyarisi('Sipariş formu', acik && kaydedilmedi);
  const kapatIste = () => { if (kaydedilmedi) onayYaz('kapat'); else kapat(); };

  // 4763: bir satırı Logo'da eksik kalan siparişin formu "EKSİK BELGE" ibaresiyle basılır.
  const eksik = eksikOzeti(useSiparisinLogoEksigi('satis-siparisi', siparis.id).data?.eksik?.ozet ?? null);
  const veri = useMemo(() => kayittanKagit(siparis, fiyatGorur, eksik), [siparis, fiyatGorur, eksik]);
  const kurum = ayar.data?.kurum ?? BOS_KURUM;
  const logoAdresi = logo.data?.logo ?? null;
  // Şablon yüklenirken kâğıt beklenir; şablonu göremeyen (403) beklemez.
  const sablonBekleniyor = fiyatGorur && ayar.isPending;
  const kagitVerisi = useMemo(
    () => (kayit.data === undefined || sablonBekleniyor ? null : siparisKagidi(veri, kurum, logoVerisi(logoAdresi), metin, ilgili)),
    [kayit.data, sablonBekleniyor, veri, kurum, logoAdresi, metin, ilgili],
  );

  const pdfAdi = siparisDosyaAdi(veri);
  const indir = async () => {
    if (kagitVerisi === null) return;
    indiriliyorYaz(true);
    try {
      const { formPdf, pdfDosyaAdi, pdfIndir } = await import('../../ortak/pdf/index.ts');
      const pdf = await formPdf(kagitVerisi);
      pdfIndir(pdf, pdfDosyaAdi(pdfAdi));
      // 4026: fiyatı görmeyenin fiyatsız PDF'i klasördeki sürümün üstüne yazılmaz.
      if (fiyatGorur) {
        kayitKlasorunePdfYukle('siparis', siparis.id, pdfAdi, () => Promise.resolve(pdf), ortakDosyalarVar).then(
          (s) => { const { ton, metin: ileti } = formPdfIletisi('Sipariş formunun', 'sipariş', s); bildir(ton, ileti); },
          (h: unknown) => { bildir('hata', `Sipariş formunun PDF'i Ortak Dosyalar'a eklenemedi: ${hataIletisi(h, 'bilinmeyen hata')}`); },
        );
      }
    } catch (h) {
      bildir('hata', `Sipariş formunun PDF'i üretilemedi: ${hataIletisi(h, 'bilinmeyen hata')}`);
    } finally {
      indiriliyorYaz(false);
    }
  };

  const duzenlenir = yazabilir && metin !== null;
  return (
    <Pencere
      acik={acik}
      kapat={kapatIste} yaziSorusu={false}
      baslik={`Sipariş formu · ${siparis.no}`}
      tur={duzenlenir ? 'tam' : 'yan'}
      genis
      alt={(
        <>
          <Dugme onClick={kapatIste}>Kapat</Dugme>
          {duzenlenir && (
            <Dugme tur={kaydedilmedi ? 'birincil' : 'ikincil'} simge="check" disabled={!kaydedilmedi || baslikBos} yukleniyor={kaydediliyor}
              onClick={() => { if (metin !== null) void metniYaz(metin, 'Form metni bu sipariş için kaydedildi.'); }}>
              Bu sipariş için kaydet
            </Dugme>
          )}
          <Dugme tur={duzenlenir && kaydedilmedi ? 'ikincil' : 'birincil'} simge="download" onClick={() => { void indir(); }} yukleniyor={indiriliyor} disabled={kagitVerisi === null}>
            PDF indir
          </Dugme>
        </>
      )}
    >
      <div className={duzenlenir ? 'tc-sp-yigin tc-tf-pencere-govde' : 'tc-sp-yigin'}>
        <KayitHatasi ileti={hata} yazilanDurur={kaydedilmedi} yenile={yeniMetin ? () => { metinAl(yeniMetin); taslakYaz(null); hataYaz(null); } : undefined} />
        <div className="tc-tf-arac">
          {sablonlar.length > 0 && (
            <Secim
              etiket="Şablon"
              secenekler={sablonlar.map((s) => ({ deger: String(s.id), baslik: s.varsayilan ? `${s.ad} (varsayılan)` : s.ad }))}
              value={sablon === null ? '' : String(sablon.id)}
              onChange={(o) => sablonSec(Number(o.target.value))}
            />
          )}
          <Girdi etiket="İlgili kişi" ipucu="İsteğe bağlı; kaydedilmez." autoComplete="off" maxLength={80} value={ilgili} onChange={(o) => ilgiliYaz(o.target.value)} />
        </div>
        {kayit.data?.degisir === false && <p className="tc-tf-ipucu" role="status">İptal edilen siparişin form metni değişmez; kayıtlı metinle basılır.</p>}
        {kayit.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(kayit.error, 'Form metni alınamadı')} yenile={() => { void kayit.refetch(); }} />}
        {ayar.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(ayar.error, 'Form şablonları alınamadı')} yenile={() => { void ayar.refetch(); }} />}
        {!kayit.isError && kagitVerisi === null && <DurumKutusu durum="yukleniyor" />}
        {kagitVerisi !== null && (
          <div className={duzenlenir && duzenAcik ? 'tc-tf-duzen tc-tf-pencere-duzen' : undefined} data-gorunum={gorunum}>
            {duzenlenir && duzenAcik && (
              <>
                <div className="tc-tf-pencere-sekme"><Sekmeler etiket="Form görünümü" sekmeler={SEKMELER} secili={gorunum} sec={gorunumYaz} /></div>
                <div className="tc-tf-sutun tc-tf-pencere-alanlar">
                  <Kart baslik="Metin" simge="edit">
                    {kayitli !== null && !kaydedilmedi && <p><Rozet ton="bilgi">Bu siparişe özel metin kayıtlı</Rozet></p>}
                    {kaydedilmedi && <p><Rozet ton="uyari">Kaydedilmedi</Rozet></p>}
                    <p className="tc-tf-ipucu">Kaydedince yalnız bu siparişin formu değişir. Bütün siparişler için: Sistem Ayarları › Belge ve numaralar › Sipariş formu. Kalem, fiyat ve koşullar siparişten gelir.</p>
                    <FormMetniAlanlari tur="siparis" icerik={metin.icerik} degistir={icerikYaz} />
                  </Kart>
                  <Kart baslik={`Şartlar (${String(metin.icerik.sartlar.length)})`} simge="list">
                    <SartAlanlari icerik={metin.icerik} degistir={icerikYaz} />
                  </Kart>
                  {(kayitli !== null || kaydedilmedi) && (
                    <div className="tc-tf-arac">
                      <Dugme simge="rotate" yukleniyor={kaydediliyor && kayitli !== null} onClick={() => onayYaz('sifirla')}>Şablona sıfırla</Dugme>
                    </div>
                  )}
                </div>
              </>
            )}
            <div className="tc-tf-onizleme tc-tf-sutun">
              <div className="tc-tf-buyut">
                {duzenlenir && (
                  <Dugme simge="edit" aria-expanded={duzenAcik} onClick={() => { duzenAcikYaz((d) => !d); gorunumYaz(duzenAcik ? 'kagit' : 'duzen'); }}>
                    {duzenAcik ? 'Düzenlemeyi kapat' : 'Formu düzenle'}
                  </Dugme>
                )}
                <Dugme simge={buyuk ? 'fit' : 'zin'} aria-pressed={buyuk} onClick={() => buyukYaz((b) => !b)}>{buyuk ? 'Sığdır' : 'Büyüt'}</Dugme>
              </div>
              <div className="tc-tf-kutu-olcek" data-buyuk={buyuk || undefined}>
                <FormOnizleme kagit={kagitVerisi} etiket={`Sipariş ${siparis.no} formunun ön izlemesi`} />
              </div>
              <p className="tc-tf-ipucu">{`Ön izleme indirilecek PDF’in kendisidir.${ortakDosyalarVar ? ' İndirince PDF, hakkınız varsa siparişin Ortak Dosyalar klasörüne de eklenir.' : ''}`}</p>
            </div>
          </div>
        )}
      </div>
      <OnayPenceresi
        acik={onay === 'kapat'}
        baslik="Kaydedilmemiş değişiklik var"
        onayMetni="Kaydetmeden kapat"
        tehlikeli
        onayla={() => { onayYaz(null); taslakYaz(null); kapat(); }}
        vazgec={() => onayYaz(null)}
      >
        <p>Bu siparişin formunda yaptığınız değişiklikler kaybolur.</p>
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
        <p>Bu siparişe özel metin silinir; form seçili şablonla basılır.</p>
      </OnayPenceresi>
    </Pencere>
  );
}
