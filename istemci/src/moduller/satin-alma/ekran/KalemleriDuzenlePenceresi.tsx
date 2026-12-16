import { FormBolumu, FormPenceresi, IsaretKutusu } from '../../../ortak/arayuz/index.ts';
import { useForm } from '../../../ortak/veri/form.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { istekKalemleriniYaz } from '../merkez/ui.ts';
import './yeni-rfq.css';

// 4508 D5: teklif tablosunda firmanın "Kalemleri düzenle"si. Teklifi gelmiş kalem işaretli ve kapalıdır (çıkarılamaz; sunucu da reddeder).
// Pencere firma için açılırken kurulur (ilk değer o anki istek).
export function KalemleriDuzenlePenceresi({ r, firmaId, ad, kapat }: { r: PurchaseRequest; firmaId: string; ad: string; kapat: () => void }) {
  const istek = r.rfqs?.find((x) => x.supplierId === firmaId);
  const kalemler = r.items ?? [];
  const q = (r.quotes ?? []).find((x) => x.supplierId === firmaId && x.source !== 'siparis');
  const teklifli = new Set(Object.entries(q?.prices ?? {}).flatMap(([k, p]) => (typeof p === 'number' ? [k] : [])));
  const form = useForm<{ secilen: string[] }, true>({
    ilk: { secilen: istek?.items ?? kalemler.map((k) => k.id) },
    dogrula: (d): Record<string, string> => (d.secilen.length ? {} : { secilen: 'En az bir kalem seçin.' }),
    kaydet: (d) => (istekKalemleriniYaz(r.id, firmaId, d.secilen) ? Promise.resolve(true as const) : Promise.reject(new Error('Kalemler kaydedilemedi.'))),
    basarili: () => { kapat(); },
    hataIletisi: 'Kalemler kaydedilemedi.',
  });
  const secilen = form.degerler.secilen;
  const isaretle = (k: string, acik: boolean) => { form.degistir({ secilen: kalemler.map((x) => x.id).filter((x) => (x === k ? acik : secilen.includes(x))) }); };
  const hata = form.hata('secilen');
  return (
    <FormPenceresi acik kapat={kapat} baslik={`Kalemleri düzenle · ${ad}`} form={form} kaydetMetni="Kalemleri kaydet">
      <FormBolumu baslik="İstenen kalemler" aciklama={istek?.sentAt
        ? 'Teklif isteği gönderildi; eklediğiniz kalem için formu ya da e-postayı yeniden gönderin.'
        : 'Bu tedarikçiden teklif istenecek kalemleri işaretleyin.'}>
        <div className="sa-kd-liste" role="group" aria-label="İstenen kalemler">
          {kalemler.map((k, i) => (
            <div key={k.id} className="sa-kd-satir">
              <IsaretKutusu etiket={`${String(i + 1)}. ${k.name}`} checked={secilen.includes(k.id)} disabled={teklifli.has(k.id)}
                onChange={(e) => { isaretle(k.id, e.target.checked); }} />
              {teklifli.has(k.id) && <small className="sa-yrfq-bos">Teklifi var; çıkarılamaz</small>}
            </div>
          ))}
        </div>
        {hata && <p className="sa-yrfq-hata" role="alert">{hata}</p>}
      </FormBolumu>
    </FormPenceresi>
  );
}
