import { useState } from 'react';
import { Dugme, IsaretKutusu, Pencere, Simge } from '../../../ortak/arayuz/index.ts';
import { FIRMA_KARTLARI, S } from '../merkez/store.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { copyText, rfqEposta, rfqText, teklifIstendiIsaretle, toast } from '../merkez/ui.ts';
import { addDays, todayStr } from '../merkez/util.ts';

// 4442: belge e-postası kapalıyken teklif tablosundaki E-posta düğmesi bu taslağı açar (eski "Teklif al" panelinin taslağı):
// metin kopyalanır ya da kişinin kendi e-posta programında açılır. Hatırlatma, cevabı beklenen tedarikçiye ikinci yazıdır.
// 4450: programda açmak firmayı "soruldu" yapar; metni kopyalamak yapmaz (gönderilip gönderilmediği bilinmez).
export function EpostaTaslagiPenceresi({ r, firmaId, kapat }: { r: PurchaseRequest; firmaId: string | null; kapat: () => void }) {
  const [hatirlatma, hatirlatmaYaz] = useState(false);
  const istek = firmaId ? (r.rfqs ?? []).find((x) => x.supplierId === firmaId) : undefined;
  const sonGun = istek?.dueDate || addDays(todayStr(), 3);
  const e = firmaId ? rfqEposta(r, firmaId, sonGun) : null;
  // Hatırlatma metni ilk isteğin tarihini anar; konu ve gövde aynı biçimde ayrılır.
  const metin = firmaId && hatirlatma ? rfqText(r, firmaId, istek?.sentAt || todayStr(), true) : null;
  const satirlar = metin?.split('\n') ?? [];
  const konu = metin ? (satirlar[0] ?? '').replace(/^Konu: /, '') : e?.konu ?? '';
  const govde = metin ? satirlar.slice(2).join('\n') : e?.govde ?? '';
  const ad = firmaId ? S.suppliers[firmaId]?.name ?? FIRMA_KARTLARI.find((f) => f.id === firmaId)?.ad ?? '' : '';
  const posta = e?.alici ? `mailto:${encodeURIComponent(e.alici)}?subject=${encodeURIComponent(konu)}&body=${encodeURIComponent(govde)}` : null;
  return (
    <Pencere acik={firmaId !== null} kapat={() => { hatirlatmaYaz(false); kapat(); }} baslik={`Teklif isteme e-postası: ${ad}`} tur="yan"
      alt={(
        <>
          <Dugme simge="kopya" onClick={() => { void copyText(`Konu: ${konu}\n\n${govde}`).then(() => { toast('Metin kopyalandı.'); }); }}>Metni kopyala</Dugme>
          {posta && <a className="tc-dugme tc-dugme-birincil tc-dugme-normal" href={posta} onClick={() => { if (firmaId) teklifIstendiIsaretle(r.id, firmaId, 'e-posta'); }}><Simge ad="mail" />E-posta programında aç</a>}
        </>
      )}>
      <div className="sa-tt-taslak">
        <p className="sa-tt-not">{`Alıcı: ${e?.alici || 'e-posta adresi kayıtlı değil'}`}</p>
        {istek?.sentAt && <IsaretKutusu etiket="Hatırlatma metni (cevap bekleniyor)" checked={hatirlatma} onChange={(x) => { hatirlatmaYaz(x.target.checked); }} />}
        <p><b>{`Konu: ${konu}`}</b></p>
        <pre className="sa-tt-taslak-metin">{govde}</pre>
      </div>
    </Pencere>
  );
}
