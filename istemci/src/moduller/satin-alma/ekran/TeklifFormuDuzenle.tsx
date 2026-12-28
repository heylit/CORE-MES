import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { Dugme, Girdi } from '../../../ortak/arayuz/index.ts';
import { backend, S } from '../merkez/store.ts';
import { toast } from '../merkez/ui.ts';
import { merkezAbone, merkezSurumu } from '../merkez/views.ts';
import type { RequestItem } from '../merkez/tipler.ts';
import { fmtDate } from '../merkez/util.ts';

// 4441 a madde 6-7 ve D9 (kullanıcı 17:31Z madde 2): Teklif Talep Formu önce bu ön formla açılır ("Teklif detayları"); kalem başına
// istenen teslim günü ve forma özel açıklama kaydedilir (e-postaya eklenen PDF de basar), "Formu göster" kâğıda geçer. Giriş, kapanış ve
// istenen bilgiler formun ayarındadır. Onaydaki, siparişi verilmiş ya da iptal edilmiş talepte ön form açılmaz (sunucu da yazmaz).
const KILITLI = new Set(['approval', 'ordered', 'received', 'cancelled']);
type Satir = { teslim: string; aciklama: string };
const satirOf = (it: RequestItem): Satir => ({ teslim: it.formTeslim ?? '', aciklama: it.formAciklama ?? '' });

// Pencerenin alt çubuğundaki "Formu göster" bu formu gönderir: değişen kalem bilgisi önce kaydedilir, kayıt olursa kâğıda geçilir.
export const TEKLIF_DETAY_FORMU = 'sa-teklif-detay';

/** Ön form açılır mı: talep merkezde var ve kalem bilgisi yazılabilir durumda. */
export function teklifDetayiDuzenlenir(talepId: string): boolean {
  const r = S.requests[talepId];
  return r !== undefined && !KILITLI.has(r.status) && (r.items ?? []).length > 0;
}

/** Kalem bölümü talep merkezde varsa (kalemli) panelde görünür; kilitliyse alanlar kapalıdır. */
export function teklifKalemleriVar(talepId: string): boolean {
  return (S.requests[talepId]?.items ?? []).length > 0;
}
export function teklifFormuKilitli(talepId: string): boolean {
  const r = S.requests[talepId];
  return r !== undefined && KILITLI.has(r.status);
}
/** 4551: yan panel tek "Kaydet" ile kalem bilgisini de kaydeder; bölüm kendi kaydını ve değişen kalem sayısını panele bildirir. */
export interface KalemKaydi { degisen: number; kaydet: () => Promise<boolean> }

// gomulu (4551): yan paneldeki "Kalemler" bölümü; başlık, özet, ayar notu ve Kaydet panelde durur, form kâğıda geçmez (kâğıt hep yanda).
export function TeklifFormuDuzenle({ talepId, firmaId, formuGoster, kaydedildi, gomulu = false, kayitBildir }: {
  talepId: string; firmaId: number | null; formuGoster: () => void; kaydedildi?: () => void; gomulu?: boolean; kayitBildir?: (k: KalemKaydi | null) => void;
}) {
  useSyncExternalStore(merkezAbone, merkezSurumu);
  const r = S.requests[talepId];
  const [degisen, degisenYaz] = useState<Record<string, Satir>>({});
  const [bekliyor, bekliyorYaz] = useState(false);
  const kayitAnahtari = JSON.stringify(degisen);
  useEffect(() => () => { kayitBildir?.(null); }, [kayitBildir]);
  useEffect(() => {
    if (!r || !kayitBildir) return;
    kayitBildir({ degisen: farkliSay(r.items ?? [], degisen), kaydet: () => kalemleriYaz(talepId, r.items ?? [], degisen).then((ok) => { if (ok) { degisenYaz({}); kaydedildi?.(); } return ok; }) });
  }, [kayitAnahtari, r, kayitBildir, talepId, kaydedildi, degisen]);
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
    if (ok) { degisenYaz({}); kaydedildi?.(); toast('Kalem bilgisi kaydedildi; form ve e-posta PDF\'i bununla basılır.'); }
    return ok;
  };
  const devam = async () => { if (farkli.length === 0 || await kaydet()) formuGoster(); };
  const sid = firmaId === null ? null : String(firmaId);
  const istek = sid === null ? undefined : (r.rfqs ?? []).find((x) => x.supplierId === sid);
  const kalemler = (r.items ?? []).map((it, i) => (
    <fieldset key={it.id} className="sa-belge-duzenle-kalem" disabled={kilitli}>
      <legend>{`${String(i + 1)}. ${it.name}`}</legend>
      <Girdi etiket="İstenen teslim" type="date" value={deger(it).teslim} onChange={(e) => { yaz(it, { teslim: e.target.value }); }} />
      <Girdi etiket="Forma özel açıklama" maxLength={500} value={deger(it).aciklama} onChange={(e) => { yaz(it, { aciklama: e.target.value }); }} />
    </fieldset>
  ));
  const eylem = (
    <div className="sa-belge-duzenle-eylem">
      {!kilitli && <Dugme simge="check" yukleniyor={bekliyor} disabled={bekliyor || farkli.length === 0} onClick={() => { void kaydet(); }}>{gomulu ? 'Kalemleri kaydet' : 'Kaydet'}</Dugme>}
    </div>
  );
  if (gomulu) return <div className="sa-belge-panel-kalemler">{kalemler}</div>;
  return (
    <form id={TEKLIF_DETAY_FORMU} className="sa-belge-duzenle" aria-label="Teklif detayları" onSubmit={(e) => { e.preventDefault(); if (!bekliyor) void devam(); }}>
      <h3 className="sa-belge-duzenle-baslik">Teklif detayları</h3>
      <dl className="sa-belge-detay-ozet">
        <dt>Talep</dt><dd>{`${r.rfqNo || r.no} · ${r.title}`}</dd>
        {sid !== null && <><dt>Tedarikçi</dt><dd>{S.suppliers[sid]?.name ?? '–'}</dd></>}
        <dt>Son teklif tarihi</dt><dd>{fmtDate(istek?.dueDate)}</dd>
      </dl>
      <p className="sa-belge-duzenle-not">
        {kilitli ? 'Talep onayda ya da siparişte: kalem bilgisi değişmez.' : 'İstenen teslim boşsa talebin ihtiyaç tarihi basılır. Kaydedilen bilgi e-postayla giden PDF\'e de basılır.'}
      </p>
      {kalemler}
      <p className="sa-belge-duzenle-not">
        Giriş, kapanış ve istenen bilgiler formun ayarındadır: <Link to="/ayarlar?bolum=belge&konu=teklif-isteme-formu">Sistem Ayarları &gt; Belge ve numaralar</Link>
      </p>
      {eylem}
    </form>
  );
}

const farkliSatirlar = (items: readonly RequestItem[], degisen: Record<string, Satir>) => items.filter((it) => {
  const d = degisen[it.id];
  if (!d) return false;
  const o = satirOf(it);
  return d.teslim !== o.teslim || d.aciklama.trim() !== o.aciklama;
});
const farkliSay = (items: readonly RequestItem[], degisen: Record<string, Satir>) => farkliSatirlar(items, degisen).length;
function kalemleriYaz(talepId: string, items: readonly RequestItem[], degisen: Record<string, Satir>): Promise<boolean> {
  const f = farkliSatirlar(items, degisen);
  if (f.length === 0) return Promise.resolve(true);
  return backend.formKalemleriYaz(talepId, f.map((it) => ({ kalemId: it.id, istenenTeslim: degisen[it.id]!.teslim || null, aciklama: degisen[it.id]!.aciklama.trim() })));
}
