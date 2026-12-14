import { Dugme, FormBolumu, FormHucre, FormIzgara, FormPenceresi, Girdi, IsaretKutusu, Secim } from '../../../ortak/arayuz/index.ts';
import { useForm } from '../../../ortak/veri/form.ts';
import { pasifEki } from '../merkez/calc.ts';
import { FIRMA_KARTLARI, S } from '../merkez/store.ts';
import type { PurchaseRequest, Supplier } from '../merkez/tipler.ts';
import { kartEslesmesi } from '../merkez/onayli-ekran.ts';
import { go, rfqSuggestions, tedarikcileriEkle } from '../merkez/ui.ts';
import { addDays, fmtDate, todayStr } from '../merkez/util.ts';
import './yeni-rfq.css';

// 4418 D8 (kullanıcı 19:54Z): Teklifler'de "Yeni RFQ" ayrı sayfa değil, pencere. Teklif istenmemiş taslak talep seçilir, tedarikçiler
// ve son cevap tarihi girilir; kayıt tedarikçileri ekler, teklif istemez (4450): form ya da e-posta talebin teklif tablosundan gider.
interface Degerler { talep: string; sonTarih: string; tedarikciler: string[] }

export const rfqAdaylari = (): PurchaseRequest[] =>
  Object.values(S.requests).filter((r) => r.status === 'draft' && (r.items ?? []).length > 0 && (r.rfqs ?? []).length === 0)
    .sort((a, b) => b.no.localeCompare(a.no, 'tr'));

const firmaEtiketi = (s: Supplier) => `${s.name}${pasifEki(s)}${s.status === 'suspended' ? ' (askıda)' : ''}`;

// 4442: `talep` verilince pencere o talebe tedarikçi ekler (teklif tablosunun "Tedarikçi ekle"si): talep seçimi yok, teklif istenmiş
// firmalar listede yok, kayıttan sonra sayfa değişmez.
export function YeniRfqPenceresi({ acik, kapat, talep }: { acik: boolean; kapat: () => void; talep?: PurchaseRequest }) {
  const form = useForm<Degerler, string>({
    ilk: { talep: talep?.id ?? '', sonTarih: addDays(todayStr(), 3), tedarikciler: [] },
    dogrula: (d): Record<string, string> => ({
      ...(d.talep ? {} : { talep: 'Talep seçin.' }),
      ...(d.sonTarih === '' ? { sonTarih: 'Son cevap tarihini girin.' } : d.sonTarih < todayStr() ? { sonTarih: 'Son cevap tarihi bugünden önce olamaz.' } : {}),
      ...(d.tedarikciler.length ? {} : { tedarikciler: 'En az bir tedarikçi seçin.' }),
    }),
    kaydet: (d) => {
      const r = S.requests[d.talep];
      if (!r) return Promise.reject(new Error('Talep bulunamadı.'));
      tedarikcileriEkle(r, d.tedarikciler, d.sonTarih);
      return Promise.resolve(d.talep);
    },
    // Kaydedilen talebin teklif toplama sayfası açılır (Teklifler'den talebe girişle aynı).
    basarili: (id) => { kapat(); if (!talep) go('request', id, 'quotes'); },
    hataIletisi: 'Tedarikçiler eklenemedi.',
  });
  const adaylar = rfqAdaylari();
  const r = form.degerler.talep ? S.requests[form.degerler.talep] : undefined;
  const istendi = new Set([...(r?.rfqs ?? []).map((x) => x.supplierId), ...(r?.quotes ?? []).map((q) => q.supplierId)]);
  const oneri = r ? rfqSuggestions(r).map((o) => o.id).filter((id) => !istendi.has(id)) : [];
  const digerleri = Object.values(S.suppliers).filter((s) => !oneri.includes(s.id) && !istendi.has(s.id)).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const secili = new Set(form.degerler.tedarikciler);
  const isaretle = (id: string, acikMi: boolean) => {
    form.degistir({ tedarikciler: acikMi ? [...form.degerler.tedarikciler, id] : form.degerler.tedarikciler.filter((x) => x !== id) });
  };
  // 4466: kartında kalemin kategorisini beyan eden firmanın nedeni etikette düz metin; seçim engellenmez.
  const kartNedeni = (k: readonly string[] | undefined): string => { const e = r ? kartEslesmesi(r, k) : []; return e.length ? ` · Firma kartı: ${e.join(', ')}` : ''; };
  const kutu = (s: Supplier) => (
    <IsaretKutusu key={s.id} etiket={firmaEtiketi(s) + kartNedeni(s.kartKategorileri)} checked={secili.has(s.id)} onChange={(e) => { isaretle(s.id, e.target.checked); }} />
  );
  // Satın almada tedarikçi kaydı olmayan firma kartı da istenebilir (eski toplu tablonun "Firma kartlarından" grubu).
  // 4466: kalemin kategorisini kartında beyan edenler grubun üstünde (sıralama kararlı: aynı sınıfta gelen sıra korunur).
  const kartlar = (talep ? FIRMA_KARTLARI.filter((f) => !S.suppliers[f.id] && !istendi.has(f.id)) : [])
    .map((f) => ({ ...f, neden: kartNedeni(f.kartKategorileri) }))
    .sort((a, b) => Number(b.neden !== '') - Number(a.neden !== ''));
  const gun = form.degerler.sonTarih ? Math.round((Date.parse(form.degerler.sonTarih) - Date.parse(todayStr())) / 86_400_000) : null;
  const hata = form.hata('tedarikciler');
  return (
    <FormPenceresi acik={acik} kapat={kapat} baslik={talep ? `Tedarikçi ekle · ${talep.rfqNo ?? talep.no}` : 'Yeni RFQ'} form={form} kaydetMetni="Tedarikçileri ekle">
      <FormIzgara>
        {!talep && <FormHucre genislik="yarim">
          <Secim etiket="Talep" required bosSecenek="Talep seçin" {...form.alan('talep')}
            ipucu={adaylar.length ? 'Teklif istenmemiş taslak talepler.' : 'Teklif istenecek taslak talep yok; talebi Talepler sayfasında açın.'}
            onChange={(e) => { form.degistir({ talep: e.target.value, tedarikciler: [] }); }}
            secenekler={adaylar.map((a) => ({ deger: a.id, baslik: `${a.no} · ${a.title} (${String((a.items ?? []).length)} kalem)` }))} />
        </FormHucre>}
        <FormHucre genislik="kisa">
          <Girdi etiket="Son cevap tarihi" type="date" required min={todayStr()} {...form.alan('sonTarih')} />
        </FormHucre>
        <FormHucre genislik="kisa">
          <div className="sa-yrfq-gun" role="group" aria-label="Bugünden gün sayısı">
            {[2, 3].map((g) => <Dugme key={g} aria-pressed={gun === g} onClick={() => { form.degistir({ sonTarih: addDays(todayStr(), g) }); }}>{`+${String(g)} gün`}</Dugme>)}
            {gun !== null && gun >= 0 && <small>{`${String(gun)} gün · ${fmtDate(form.degerler.sonTarih)}`}</small>}
          </div>
        </FormHucre>
      </FormIzgara>
      <FormBolumu baslik="Tedarikçiler" aciklama={r ? 'Önerilenler bu kalemleri daha önce veren ya da kategorisi tutan firmalardır.' : 'Önce talebi seçin.'}>
        {r && (
          <div className="sa-yrfq" id="sa-yrfq-tedarikciler" role="group" aria-label="Tedarikçiler" aria-describedby={hata ? 'sa-yrfq-hata' : undefined}>
            {oneri.length > 0 && <><h4 className="sa-yrfq-ara">Önerilen</h4><div className="sa-yrfq-liste">{oneri.map((id) => S.suppliers[id]).filter((s): s is Supplier => s !== undefined).map(kutu)}</div></>}
            {digerleri.length > 0 && <>{oneri.length > 0 && <h4 className="sa-yrfq-ara">Diğer tedarikçiler</h4>}<div className="sa-yrfq-liste">{digerleri.map(kutu)}</div></>}
            {kartlar.length > 0 && <><h4 className="sa-yrfq-ara">Firma kartlarından</h4><div className="sa-yrfq-liste">{kartlar.map((f) => (
              <IsaretKutusu key={f.id} etiket={f.ad + f.neden} checked={secili.has(f.id)} onChange={(e) => { isaretle(f.id, e.target.checked); }} />
            ))}</div></>}
            {oneri.length + digerleri.length + kartlar.length === 0 && Object.keys(S.suppliers).length > 0 && <p className="sa-yrfq-bos">Listedeki bütün tedarikçiler eklendi.</p>}
            {Object.keys(S.suppliers).length === 0 && kartlar.length === 0 && <p className="sa-yrfq-bos">Satın almanın tedarikçi listesi boş; önce Tedarikçiler sayfasında ekleyin.</p>}
          </div>
        )}
        {hata && <p id="sa-yrfq-hata" className="sa-yrfq-hata" role="alert">{hata}</p>}
      </FormBolumu>
    </FormPenceresi>
  );
}
