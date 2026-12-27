import { useState } from 'react';
import { CokSatir, DurumKutusu, Dugme, Girdi, Kart, KayitHatasi } from '../../../ortak/arayuz/index.ts';
import { useKurumLogosu } from '../../../ortak/veri/kurum-logosu.ts';
import { siparisEmriAyari, siparisEmriHTML, type SiparisEmriAyari, type SiparisEmriGirdisi } from '../merkez/siparis-emri.ts';
import { BelgeKagidi } from '../ekran/BelgePenceresi.tsx';
import { SartnameFormuAyari } from './SartnameFormuAyari.tsx';
import { OnayFormuAyari } from './OnayFormuAyari.tsx';
import { useFormAyari } from './form-ayari.ts';
import '../merkez/styles.css';
import './istek-formu-ayari.css';

// Teklif isteme formuyla aynı şablon satırı (aynı uç ve sürüm); bu ekran yalnız siparisEmri bölümünü değiştirir, öteki alanlar olduğu gibi gider.
// Ön izlemenin örnek siparişi: uydurma veri (ORN-); gerçek belge Siparişler'deki PDF düğmesinden basılır.
const ORNEK: SiparisEmriGirdisi = {
  siparisNo: 'ORN-SP-0001', siparisTarihi: '2026-12-12', rfqNo: 'ORN-RFQ-0001', talepNo: 'ORN-ST-0001',
  tedarikci: { ad: 'ORN- Tedarikçi A', kod: '', eposta: 'teklif@orn.example' },
  veren: { kurum: 'ORN- Firma', birim: 'Satın Alma', hazirlayan: 'ORN- Satın almacı', eposta: '' },
  odeme: '60 gün vade', paraBirimi: 'TRY', teslimYeri: '', not: 'ORN- sipariş notu.',
  kalemler: [
    { ad: 'ORN- Yuvarlak çubuk Ø40', kod: 'ORN-MLZ-001 · Ø40 x 100', ek: [], miktar: 12, birim: 'adet', net: 150, teslim: '2027-01-15' },
    { ad: 'ORN- Hizmet', kod: '', ek: [], miktar: 1, birim: 'adet', net: 2500, teslim: '2027-01-20' },
  ],
  nakliye: null, digerMasraf: null, kdvOrani: 20, onaylayan: { ad: 'ORN- Onaycı', zaman: Date.UTC(2026, 11, 12, 11, 30) },
};

interface Taslak { dokNo: string; revTarihi: string; revNo: string; gizlilik: string; uyari: string; teslimYeri: string; kdvOrani: string; sartname: string; genelSartlar: string }
const taslakOf = (a: SiparisEmriAyari): Taslak => ({ ...a, genelSartlar: a.genelSartlar.join('\n') });
const ayarOf = (t: Taslak): SiparisEmriAyari => ({ ...t, kdvOrani: t.kdvOrani.trim().replace(',', '.'), genelSartlar: t.genelSartlar.split('\n').map((x) => x.trim()).filter(Boolean) });

// Sistem Ayarları > Formlar > Sipariş emri formu (4418 D6). Boş alan belgede boş hücredir.
export function SiparisEmriAyari() {
  const logo = useKurumLogosu();
  const [taslak, taslakYaz] = useState<Taslak | null>(null);
  const { form, kayit, kaydet, kaydediyor, hata, hataYaz } = useFormAyari({
    bolum: siparisEmriAyari, taslakVar: taslak !== null, birak: () => { taslakYaz(null); }, basari: 'Sipariş emri formu kaydedildi.', hataMetni: 'Form kaydedilemedi; yeniden deneyin.',
  });
  if (form.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (form.isError) return <DurumKutusu durum="hata" mesaj="Sipariş emri formu alınamadı." yenile={() => { void form.refetch(); }} />;
  const c = kayit ?? form.data;
  const kayitli = siparisEmriAyari(c.icerik);
  const t = taslak ?? taslakOf(kayitli);
  const degisti = taslak !== null && JSON.stringify(ayarOf(taslak)) !== JSON.stringify(kayitli);
  const yaz = (ad: keyof Taslak) => (e: { target: { value: string } }) => { taslakYaz({ ...t, [ad]: e.target.value }); };
  const ornek = { ...ORNEK, veren: { ...ORNEK.veren, kurum: c.kurum.unvan || ORNEK.veren.kurum }, teslimYeri: t.teslimYeri };
  return (
    <>
    <div className="sa-ifa">
      <div className="sa-ifa-sol">
      <Kart baslik="Sipariş emri" simge="edit">
        <div className="sa-ifa-alanlar">
          <p className="sa-ifa-not">Siparişler sayfasındaki PDF düğmesi Satınalma Sipariş Emri'ni bu bilgilerle basar. Kalemler, fiyatlar ve onaylayan siparişten gelir;
            firma adı Belge ve numaralar &gt; Teklif formu'ndaki firma bilgisidir, logo Sistem Ayarları &gt; Firma bilgileri'ndeki kurum logosudur. Boş bırakılan alan belgede boş kalır.</p>
          <div className="sa-ifa-cift">
            <Girdi etiket="Doküman no" value={t.dokNo} maxLength={40} onChange={yaz('dokNo')} />
            <Girdi etiket="Gizlilik derecesi" value={t.gizlilik} maxLength={40} onChange={yaz('gizlilik')} />
          </div>
          <div className="sa-ifa-cift">
            <Girdi etiket="Revizyon tarihi" value={t.revTarihi} maxLength={20} onChange={yaz('revTarihi')} />
            <Girdi etiket="Revizyon no" value={t.revNo} maxLength={10} onChange={yaz('revNo')} />
          </div>
          <div className="sa-ifa-cift">
            <Girdi etiket="Teslim yeri" ipucu="Siparişte teslim yeri yazılmışsa o basılır." value={t.teslimYeri} maxLength={120} onChange={yaz('teslimYeri')} />
            <Girdi etiket="KDV oranı (%)" ipucu="Siparişte seçilen oran, yoksa finansın genel oranı basılır; bu alan yalnız ikisi de yoksa kullanılır." inputMode="decimal" value={t.kdvOrani} maxLength={5} onChange={yaz('kdvOrani')} />
          </div>
          <CokSatir etiket="Şartname atfı" ipucu="Genel şartlar kutusunun ilk cümlesi." rows={2} value={t.sartname} maxLength={300} onChange={yaz('sartname')} />
          <CokSatir etiket="Genel şartlar" ipucu="Her satır bir madde; en çok 10." rows={5} value={t.genelSartlar} onChange={yaz('genelSartlar')} />
          <Girdi etiket="Alt bilgi uyarısı" value={t.uyari} maxLength={300} onChange={yaz('uyari')} />
          <KayitHatasi {...hata} />
          <div className="sa-ifa-dugmeler">
            <Dugme tur="birincil" simge="check" disabled={!degisti} yukleniyor={kaydediyor} onClick={() => { kaydet({ siparisEmri: ayarOf(t) }); }}>Kaydet</Dugme>
            <Dugme disabled={taslak === null || kaydediyor} onClick={() => { taslakYaz(null); hataYaz(null); }}>Vazgeç</Dugme>
          </div>
        </div>
      </Kart>
      <OnayFormuAyari />
      </div>
      <div className="sa-ifa-sag">
        {logo.isSuccess && !logo.data.logo && <p className="sa-ifa-not" role="note">Kurum logosu yüklü değil; Sistem Ayarları &gt; Firma bilgileri'nden yükleyin. Yüklenince belgenin sol üstüne basılır.</p>}
        <BelgeKagidi html={siparisEmriHTML(ornek, ayarOf(t), logo.data?.logo ?? null)} etiket="Sipariş emrinin ön izlemesi" />
      </div>
    </div>
    <SartnameFormuAyari />
    </>
  );
}
