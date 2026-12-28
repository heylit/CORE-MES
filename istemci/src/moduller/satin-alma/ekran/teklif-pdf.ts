import { S, settings } from '../merkez/store.ts';
import type { TeklifSutunu } from '../merkez/teklif-sutunlari.ts';
import { istenmedi, teklifTaslagi } from '../merkez/teklif-yazimi.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import type { TopluSutun } from '../merkez/toplu-teklif.ts';
import { closeModal, openModal, toast } from '../merkez/ui.ts';
import { pdfOkuAc } from '../pdf-teklif/ekran.ts';
import { dosyaYukle } from '../../belge-merkezi/disari.ts';

/** PDF tekliften okunan değerler kaydedilmez: ait olduğu tedarikçinin koşullar penceresine taslak olarak gelir, kişi bakıp kaydeder. */
export function teklifPdfOku(r: PurchaseRequest, sutunlar: readonly TeklifSutunu[], ac: (anahtar: string, okunan: TopluSutun) => void): void {
  const ilkler = sutunlar.filter((s) => s.sira === 0);
  pdfOkuAc({
    r, firmalar: ilkler.map((s) => ({ id: s.firmaId, ad: s.ad, vergiNo: S.suppliers[s.firmaId]?.taxNo ?? '' })),
    openModal: (html) => { openModal(html, 'wide', true); }, closeModal, toast, dosyaYukle: (veri) => dosyaYukle(veri, () => {}),
    aktar: (a) => {
      const s = sutunlar.find((x) => x.firmaId === a.supplierId && x.q?.currency === a.currency) ?? ilkler.find((x) => x.firmaId === a.supplierId);
      if (!s) { toast('PDF’in tedarikçisi bu talepte yok; önce tedarikçiyi ekleyin.'); return; }
      const c = teklifTaslagi(s.q, s.firmaId, s.ad, settings());
      const prices = Object.fromEntries(Object.entries(a.prices).filter(([id]) => !istenmedi(r, s.firmaId, id)));
      ac(s.anahtar, {
        ...c, currency: a.currency, fxRate: a.currency === c.currency ? c.fxRate : null, discountPct: a.discountPct, payDays: a.payDays, shipping: a.shipping, deliveryIncluded: a.deliveryIncluded,
        leadDays: a.leadDays, prices, note: a.note, pdf: a.pdf, ...(a.date ? { date: a.date } : {}), ...(a.validUntil ? { validUntil: a.validUntil } : {}),
      });
    },
  });
}
