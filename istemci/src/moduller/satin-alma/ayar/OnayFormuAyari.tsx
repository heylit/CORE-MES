import { useState } from 'react';
import type { TeklifIstekFormuIcerigi } from '#paylasilan/sozlesme/satin-alma.ts';
import { Dugme, Girdi, Kart, KayitHatasi } from '../../../ortak/arayuz/index.ts';
import { useFormAyari } from './form-ayari.ts';

// Sipariş emri ve teklif isteme formuyla aynı şablon satırı (aynı uç ve sürüm); bu kart yalnız onayFormu bölümünü değiştirir.
type Alanlar = NonNullable<TeklifIstekFormuIcerigi['onayFormu']>;
const BOS: Alanlar = { dokNo: '', revTarihi: '', revNo: '' };

// 4454 D3: Satınalma Onay Formu'nun doküman no ve revizyonu. Gizlilik derecesi ve alt bilgi uyarısı Sipariş emri ile ortaktır.
export function OnayFormuAyari() {
  const [taslak, taslakYaz] = useState<Alanlar | null>(null);
  const { form, kayit, kaydet, kaydediyor, hata, hataYaz } = useFormAyari({
    bolum: (i) => i.onayFormu, taslakVar: taslak !== null, birak: () => { taslakYaz(null); }, basari: 'Onay formu kaydedildi.', hataMetni: 'Form kaydedilemedi; yeniden deneyin.',
  });
  if (!form.isSuccess) return null;
  const c = kayit ?? form.data;
  const kayitli = { ...BOS, ...(c.icerik.onayFormu ?? {}) };
  const t = taslak ?? kayitli;
  const temiz = { dokNo: t.dokNo.trim(), revTarihi: t.revTarihi.trim(), revNo: t.revNo.trim() };
  const degisti = taslak !== null && JSON.stringify(temiz) !== JSON.stringify(kayitli);
  const yaz = (ad: keyof Alanlar) => (e: { target: { value: string } }) => { taslakYaz({ ...t, [ad]: e.target.value }); };
  return (
    <Kart baslik="Onay formu" simge="edit">
      <div className="sa-ifa-alanlar">
        <p className="sa-ifa-not">Onaylar sayfasındaki Onay formu bu doküman no ve revizyonla basılır. Gizlilik derecesi, logo ve alt bilgi uyarısı
          Sipariş emri ile ortaktır. Boş bırakılan alan belgede boş kalır.</p>
        <Girdi etiket="Onay formu doküman no" value={t.dokNo} maxLength={40} onChange={yaz('dokNo')} />
        <div className="sa-ifa-cift">
          <Girdi etiket="Onay formu revizyon tarihi" value={t.revTarihi} maxLength={20} onChange={yaz('revTarihi')} />
          <Girdi etiket="Onay formu revizyon no" value={t.revNo} maxLength={10} onChange={yaz('revNo')} />
        </div>
        <KayitHatasi {...hata} />
        <div className="sa-ifa-dugmeler">
          <Dugme tur="birincil" simge="check" disabled={!degisti} yukleniyor={kaydediyor} onClick={() => { kaydet({ onayFormu: temiz }); }}>Onay formunu kaydet</Dugme>
          <Dugme disabled={taslak === null || kaydediyor} onClick={() => { taslakYaz(null); hataYaz(null); }}>Vazgeç</Dugme>
        </div>
      </div>
    </Kart>
  );
}
