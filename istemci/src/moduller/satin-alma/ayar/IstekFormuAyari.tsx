import { useState } from 'react';
import type { TeklifIstekFormuIcerigi } from '#paylasilan/sozlesme/satin-alma.ts';
import { CokSatir, DurumKutusu, Dugme, Girdi, Kart, KayitHatasi } from '../../../ortak/arayuz/index.ts';
import { useKurumLogosu } from '../../../ortak/veri/kurum-logosu.ts';
import { antetBosMu, istekFormuHTML, teklifTalebiAyari } from '../merkez/istek-formu.ts';
import { BelgeKagidi } from '../ekran/BelgePenceresi.tsx';
import type { PurchaseRequest, Supplier } from '../merkez/tipler.ts';
import { useFormAyari } from './form-ayari.ts';
import '../merkez/styles.css';
import './istek-formu-ayari.css';

// Ön izlemenin örnek talebi ve tedarikçisi: uydurma veri; gerçek form teklif iste penceresinde basılır.
const ORNEK_TALEP = {
  no: 'ST-ORN-0001', title: 'ORN- mil işleme için çubuk malzeme', needDate: '2026-12-10',
  items: [
    { id: 'k1', name: 'ORN- Yuvarlak çubuk Ø50', spec: 'ORN- S235, 6000 mm', qty: 400, unit: 'kg' },
    { id: 'k2', name: 'ORN- Sac levha 10 mm', spec: '', qty: 8, unit: 'adet' },
  ],
} as unknown as PurchaseRequest;
const ORNEK_TEDARIKCI = { id: 'orn', name: 'ORN- Tedarikçi A', contact: 'ORN- Yetkili' } as unknown as Supplier;
const ORNEK_SON_TARIH = '2026-11-22';
const ALANLAR = '{TEDARIKCI} {YETKILI} {TALEP_NO} {KONU} {IHTIYAC} {SON_TARIH} {FIRMA}';

interface Taslak {
  baslik: string; giris: string; istenenler: string; kapanis: string; imza1: string; imza2: string; alt: string;
  dokNo: string; revTarihi: string; revNo: string; gizlilik: string; uyari: string; genelSartlar: string;
}
const maddeler = (m: string) => m.split('\n').map((x) => x.trim()).filter(Boolean);
const taslakOf = (i: TeklifIstekFormuIcerigi): Taslak => {
  const b = teklifTalebiAyari(i);
  return { baslik: i.baslik, giris: i.giris, istenenler: i.istenenler.join('\n'), kapanis: i.kapanis, imza1: i.imza1, imza2: i.imza2, alt: i.alt,
    dokNo: b.dokNo, revTarihi: b.revTarihi, revNo: b.revNo, gizlilik: b.gizlilik, uyari: b.uyari, genelSartlar: b.genelSartlar.join('\n') };
};
// Aynı şablon satırındaki öteki bölümler (Sipariş emri) olduğu gibi gider.
const icerikOf = (t: Taslak, onceki: TeklifIstekFormuIcerigi): TeklifIstekFormuIcerigi => ({
  ...onceki, baslik: t.baslik, giris: t.giris, istenenler: maddeler(t.istenenler), kapanis: t.kapanis, imza1: t.imza1, imza2: t.imza2, alt: t.alt,
  teklifTalebi: { dokNo: t.dokNo, revTarihi: t.revTarihi, revNo: t.revNo, gizlilik: t.gizlilik, uyari: t.uyari, genelSartlar: maddeler(t.genelSartlar) },
});

// Kağıt merkezdeki teklif iste penceresiyle aynı işlevden basılır (her değer kaçışlı); ön izleme ile çıktı ayrışmasın diye tek kaynak.
// Sistem Ayarları > Formlar > Teklif isteme formu. Antet siparişlerin teklif formundaki firma bilgisidir (orada düzenlenir).
export function IstekFormuAyari() {
  const logo = useKurumLogosu();
  const [taslak, taslakYaz] = useState<Taslak | null>(null);
  const { form, kayit, kaydet, kaydediyor, hata, hataYaz } = useFormAyari({
    bolum: taslakOf, taslakVar: taslak !== null, birak: () => { taslakYaz(null); }, basari: 'Teklif isteme formu kaydedildi.', hataMetni: 'Form kaydedilemedi; yeniden deneyin.',
  });
  if (form.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (form.isError) return <DurumKutusu durum="hata" mesaj="Teklif isteme formu alınamadı." yenile={() => { void form.refetch(); }} />;
  const c = kayit ?? form.data;
  const t = taslak ?? taslakOf(c.icerik);
  const degisti = taslak !== null && JSON.stringify(taslak) !== JSON.stringify(taslakOf(c.icerik));
  const yaz = (ad: keyof Taslak) => (e: { target: { value: string } }) => { taslakYaz({ ...t, [ad]: e.target.value }); };
  return (
    <div className="sa-ifa">
      <Kart baslik="Form metni" simge="edit">
        <div className="sa-ifa-alanlar">
          <p className="sa-ifa-not">Talebin Teklif al adımında "Form hazırla (PDF)" bu metinle açılır; orada bir kerelik değiştirilebilir. Kalemler talepten gelir.
            Antet (firma adı, adres) Belge ve numaralar &gt; Teklif formu'ndaki firma bilgisidir; logo Sistem Ayarları &gt; Firma bilgileri'ndeki kurum logosudur. Kullanılabilen alanlar: {ALANLAR}. Değeri olmayan alanın geçtiği satır basılmaz.</p>
          <Girdi etiket="Başlık" value={t.baslik} maxLength={80} onChange={yaz('baslik')} />
          <CokSatir etiket="Giriş" rows={3} value={t.giris} maxLength={1000} onChange={yaz('giris')} />
          <CokSatir etiket="Teklifte istenen bilgiler" ipucu="Her satır bir madde; en çok 20." rows={7} value={t.istenenler} onChange={yaz('istenenler')} />
          <CokSatir etiket="Kapanış" rows={3} value={t.kapanis} maxLength={1000} onChange={yaz('kapanis')} />
          <div className="sa-ifa-cift">
            <Girdi etiket="İmza 1 başlığı" ipucu="Boşsa imza kutusu basılmaz." value={t.imza1} maxLength={60} onChange={yaz('imza1')} />
            <Girdi etiket="İmza 2 başlığı" value={t.imza2} maxLength={60} onChange={yaz('imza2')} />
          </div>
          <Girdi etiket="Alt bilgi" value={t.alt} maxLength={200} onChange={yaz('alt')} />
          <h3 className="sa-ifa-ara">Form bandı ve şartlar</h3>
          <div className="sa-ifa-cift">
            <Girdi etiket="Doküman no" value={t.dokNo} maxLength={40} onChange={yaz('dokNo')} />
            <Girdi etiket="Gizlilik derecesi" value={t.gizlilik} maxLength={40} onChange={yaz('gizlilik')} />
          </div>
          <div className="sa-ifa-cift">
            <Girdi etiket="Revizyon tarihi" value={t.revTarihi} maxLength={20} onChange={yaz('revTarihi')} />
            <Girdi etiket="Revizyon no" value={t.revNo} maxLength={10} onChange={yaz('revNo')} />
          </div>
          <CokSatir etiket="Genel şartlar" ipucu="Her satır bir madde; en çok 10." rows={5} value={t.genelSartlar} onChange={yaz('genelSartlar')} />
          <CokSatir etiket="Alt bilgi uyarısı" ipucu="Formun en altında, gizlilik derecesinin altında basılır; {FIRMA} kurumun unvanıyla dolar." rows={5} value={t.uyari} maxLength={600} onChange={yaz('uyari')} />
          <KayitHatasi {...hata} />
          <div className="sa-ifa-dugmeler">
            <Dugme tur="birincil" simge="check" disabled={!degisti} yukleniyor={kaydediyor} onClick={() => { kaydet(icerikOf(t, c.icerik)); }}>Kaydet</Dugme>
            <Dugme disabled={taslak === null || kaydediyor} onClick={() => { taslakYaz(null); hataYaz(null); }}>Vazgeç</Dugme>
          </div>
        </div>
      </Kart>
      <div className="sa-ifa-sag">
        {antetBosMu(c.kurum) && <p className="sa-ifa-not" role="note">Antet boş; boşken basılmaz. Firma adı ve adresi bu sayfadaki "Teklif formu" sekmesinde, Firma bilgileri bölümünde girilir.</p>}
        {logo.isSuccess && !logo.data.logo && <p className="sa-ifa-not" role="note">Kurum logosu yüklü değil; Sistem Ayarları &gt; Firma bilgileri'nden yükleyin. Yüklenince formun sol üstüne basılır.</p>}
        <BelgeKagidi html={istekFormuHTML(ORNEK_TALEP, ORNEK_TEDARIKCI, ORNEK_SON_TARIH, icerikOf(t, c.icerik), c.kurum, '', '2026-11-19', logo.data?.logo ?? null)} etiket="Formun ön izlemesi" />
      </div>
    </div>
  );
}
