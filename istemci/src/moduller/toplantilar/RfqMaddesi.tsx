import { useState } from 'react';
import type { Toplanti, ToplantiGundemMaddesi } from '#paylasilan/sozlesme/toplantilar.ts';
import { CokSatir, Dugme, Girdi, Rozet, Secim, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { rfqSecenegi } from './gosterim.ts';
import { useToplantiKomutu } from './komut.ts';

// 4057 a: RFQ'ya bağlı gündem maddesi. RFQ alanı toplantıda yerinde açılır ve RFQ'ya yazılır (tek giriş); tutanağa o maddenin notu düşer.
// Değerin kodu değil adı gösterilir (seçenek adları RFQ'dan gelir).

const TONLAR: Readonly<Record<string, RozetTonu>> = {
  uygun: 'tamam', yapilabilir: 'tamam', evet: 'tamam', risk: 'uyari', sartli: 'uyari', engel: 'hata', yapilamaz: 'hata', yok: 'pasif',
};
type Rfq = NonNullable<ToplantiGundemMaddesi['rfq']>;
const degerAdi = (r: Rfq): string | null => (r.deger === null ? null : rfqSecenegi(r)?.ad ?? r.deger);

export function RfqMaddesi({ t, m }: { t: Toplanti; m: ToplantiGundemMaddesi }) {
  const [acik, acikYaz] = useState(false);
  const [deger, degerYaz] = useState('');
  const [not, notYaz] = useState('');
  const [kaydedildi, kaydedildiYaz] = useState(false);
  // Formu açarken görülen değer; arada ekran yenilense de yazma bu görüntüyle denetlenir.
  const [beklenen, beklenenYaz] = useState<{ deger: string | null; not: string | null }>({ deger: null, not: null });
  const komut = useToplantiKomutu(t.id);
  if (m.rfqMadde === null) return null;
  const r = m.rfq;
  if (r === null) return <p className="tc-top-ipucu">RFQ alanı görünmüyor: RFQ'yu görme yetkin yok ya da bu madde RFQ'da artık yok.</p>;
  const ad = degerAdi(r);
  const ac = () => { beklenenYaz({ deger: r.deger, not: r.not }); degerYaz(rfqSecenegi(r)?.deger ?? r.deger ?? ''); notYaz(r.not ?? ''); kaydedildiYaz(false); komut.temizle(); acikYaz(true); };
  const kaydet = () => {
    komut.gonder(`/gundem/${String(m.sira)}/rfq-yaz`, { deger, not, beklenen }, undefined, () => { acikYaz(false); kaydedildiYaz(true); });
  };
  const etiket = `${r.etiket} · RFQ'ya yazılır`;
  return (
    <div className="tc-top-rfq" data-acik={acik ? '' : undefined}>
      {!acik && (
        <div className="tc-top-rfq-ust">
          <span className="tc-top-rfq-deger">
            {ad === null ? <span className="tc-top-soluk">RFQ'da boş</span> : <Rozet ton={TONLAR[rfqSecenegi(r)?.deger ?? ''] ?? 'bilgi'} gorunum="cizgi">{ad}</Rozet>}
            {r.not !== null && <span className="tc-top-rfq-not">{r.not}</span>}
          </span>
          {m.yazabilir && <Dugme simge="edit" aria-label={`${m.metin}: formda aç`} onClick={ac}>Formda aç</Dugme>}
        </div>
      )}
      {!acik && kaydedildi && <p className="tc-top-rfq-tamam" role="status">Kaydedildi · RFQ güncel</p>}
      {!acik && !m.yazabilir && t.durum === 'planlandi' && !r.yazilir && <p className="tc-top-ipucu">RFQ bu aşamada bu alanın değişmesine izin vermiyor.</p>}
      {acik && (
        <div className="tc-top-rfq-form">
          {r.secenekler.length > 0 ? (
            <Secim
              etiket={etiket} value={deger} bosSecenek="Boş" secenekler={r.secenekler.map((x) => ({ deger: x.deger, baslik: x.ad }))}
              onChange={(e) => degerYaz(e.target.value)} autoFocus
            />
          ) : <Girdi etiket={etiket} maxLength={500} value={deger} onChange={(e) => degerYaz(e.target.value)} autoFocus />}
          <CokSatir etiket="Not" rows={2} maxLength={500} value={not} onChange={(e) => notYaz(e.target.value)} />
          {komut.hata !== null && <p className="tc-top-hata" role="alert">{komut.hata}</p>}
          <span className="tc-top-grup">
            <Dugme onClick={() => acikYaz(false)}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="check" yukleniyor={komut.yukleniyor} onClick={kaydet}>RFQ'ya kaydet</Dugme>
          </span>
        </div>
      )}
    </div>
  );
}
