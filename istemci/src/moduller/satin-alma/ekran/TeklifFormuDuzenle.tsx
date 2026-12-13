import { useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { Dugme, Girdi, useBildirim } from '../../../ortak/arayuz/index.ts';
import { backend, S } from '../merkez/store.ts';
import { merkezAbone, merkezSurumu } from '../merkez/views.ts';
import type { RequestItem } from '../merkez/tipler.ts';

// 4441 a madde 6-7: Teklif Talep Formu penceresinde "Düzenle" ile açılan panel. Kalem başına istenen teslim günü ve forma özel açıklama
// kaydedilir (e-postaya eklenen PDF de basar); giriş, kapanış ve istenen bilgiler formun ayarındadır. Onaydaki, siparişi verilmiş ya da
// iptal edilmiş talepte alanlar salt okunurdur (sunucu da yazmaz).
const KILITLI = new Set(['approval', 'ordered', 'received', 'cancelled']);
type Satir = { teslim: string; aciklama: string };
const satirOf = (it: RequestItem): Satir => ({ teslim: it.formTeslim ?? '', aciklama: it.formAciklama ?? '' });

export function TeklifFormuDuzenle({ talepId }: { talepId: string }) {
  useSyncExternalStore(merkezAbone, merkezSurumu);
  const r = S.requests[talepId];
  const { bildir } = useBildirim();
  const [degisen, degisenYaz] = useState<Record<string, Satir>>({});
  const [bekliyor, bekliyorYaz] = useState(false);
  if (!r) return null;
  const kilitli = KILITLI.has(r.status);
  const deger = (it: RequestItem): Satir => degisen[it.id] ?? satirOf(it);
  const yaz = (it: RequestItem, d: Partial<Satir>) => { degisenYaz((x) => ({ ...x, [it.id]: { ...deger(it), ...d } })); };
  const farkli = (r.items ?? []).filter((it) => {
    const d = degisen[it.id];
    if (!d) return false;
    const o = satirOf(it);
    return d.teslim !== o.teslim || d.aciklama.trim() !== o.aciklama;
  });
  const kaydet = async () => {
    bekliyorYaz(true);
    const ok = await backend.formKalemleriYaz(talepId, farkli.map((it) => ({ kalemId: it.id, istenenTeslim: deger(it).teslim || null, aciklama: deger(it).aciklama.trim() })));
    bekliyorYaz(false);
    if (ok) { degisenYaz({}); bildir('tamam', 'Kalem bilgisi kaydedildi; form ve e-posta PDF\'i bununla basılır.'); }
  };
  return (
    <section id="sa-belge-duzenle" className="sa-belge-duzenle" aria-label="Formu düzenle">
      <h3 className="sa-belge-duzenle-baslik">Kalem bilgisi</h3>
      <p className="sa-belge-duzenle-not">
        {kilitli ? 'Talep onayda ya da siparişte: kalem bilgisi değişmez.' : 'İstenen teslim boşsa talebin ihtiyaç tarihi basılır. Kaydedilen bilgi e-postayla giden PDF\'e de basılır.'}
      </p>
      {(r.items ?? []).map((it, i) => (
        <fieldset key={it.id} className="sa-belge-duzenle-kalem" disabled={kilitli}>
          <legend>{`${String(i + 1)}. ${it.name}`}</legend>
          <Girdi etiket="İstenen teslim" type="date" value={deger(it).teslim} onChange={(e) => { yaz(it, { teslim: e.target.value }); }} />
          <Girdi etiket="Forma özel açıklama" maxLength={500} value={deger(it).aciklama} onChange={(e) => { yaz(it, { aciklama: e.target.value }); }} />
        </fieldset>
      ))}
      <p className="sa-belge-duzenle-not">
        Giriş, kapanış ve istenen bilgiler formun ayarındadır: <Link to="/ayarlar?sekme=formlar">Sistem Ayarları &gt; Formlar</Link>
      </p>
      {!kilitli && (
        <div className="sa-belge-duzenle-eylem">
          <Dugme tur="birincil" simge="check" yukleniyor={bekliyor} disabled={bekliyor || farkli.length === 0} onClick={() => { void kaydet(); }}>Kaydet</Dugme>
        </div>
      )}
    </section>
  );
}
