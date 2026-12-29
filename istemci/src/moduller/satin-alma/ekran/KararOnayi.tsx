import { useRef, useState, type ReactNode } from 'react';
import { CokSatir, Dugme, OnayPenceresi, Pencere } from '../../../ortak/arayuz/index.ts';
import { useTelefon } from '../../../ortak/arayuz/telefon.ts';
import { evaluate, odenecekNotlari, planCost } from '../merkez/calc.ts';
import { ayrilamazNedeni } from '../merkez/karar-matrisi.ts';
import { BASKA_ONAY_BEKLENIYOR, KENDI_ONAYI_METNI, kararFirmalari, kendiKarariMi } from '../merkez/karar-onayi.ts';
import { butceEngeli } from '../merkez/onay-butcesi.ts';
import { backend, S, settings } from '../merkez/store.ts';
import { kararAtamasi } from '../merkez/talep-ailesi.ts';
import { masrafUyarilari } from '../merkez/teklif-sutunlari.ts';
import type { FirmaSatiri } from '../merkez/teklif-listesi.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { eylemCalistir, kararaOnayVer, toast } from '../merkez/ui.ts';
import { money } from '../merkez/util.ts';
import { TeklifKarsilastirma } from './TeklifKarsilastirma.tsx';

/** Onay bekleyen kararın tablosu ve karar çubuğu: hepsi, bir kısmı ya da hiçbiri. İşareti kalkan kalem notla satın almaya döner, ötekiler onaylanır. */
export function KararOnayi({ r, firmalar, ayrintilar, uyarilar }: { r: PurchaseRequest; firmalar: readonly FirmaSatiri[]; ayrintilar?: ReactNode; uyarilar?: ReactNode }) {
  const telefon = useTelefon();
  const [isaretsiz, isaretsizYaz] = useState<ReadonlySet<string>>(new Set());
  const [not, notYaz] = useState('');
  const [notHatasi, notHatasiYaz] = useState(false);
  const notYeri = useRef<HTMLDivElement>(null);
  const [notPenceresi, notPenceresiYaz] = useState(false);
  const [kendiSorusu, kendiSorusuYaz] = useState(false);
  const [suruyor, suruyorYaz] = useState(false);
  const bolunur = r.items.length > 1 && ayrilamazNedeni(r) === null;
  const donen = bolunur ? r.items.filter((it) => isaretsiz.has(it.id)) : [], onaylanan = r.items.filter((it) => !donen.includes(it)), kismi = donen.length > 0;
  const plan = planCost({ ...r, items: onaylanan }, evaluate(r).all, kararAtamasi(r)), tutar = plan.odenecek;
  const tutarNotu = ['Ödenecek tutar, KDV hariç', ...odenecekNotlari(plan)].join('; ');
  const kendi = kendiKarariMi(r, S.me?.id), baskasiBekler = kendi && settings().dortGoz !== false, engel = butceEngeli(r);
  const notsuz = () => { if (not.trim()) return false; notHatasiYaz(true); if (telefon) notPenceresiYaz(true); else notYeri.current?.querySelector('textarea')?.focus(); return true; };
  const onayla = () => {
    kendiSorusuYaz(false);
    if (!kismi) { kararaOnayVer(r, 'onay', not); notPenceresiYaz(false); return; }
    suruyorYaz(true);
    void backend.kismiOnayVer(r.id, donen.map((it) => it.id), not.trim()).then((s) => {
      suruyorYaz(false);
      if (!s) return;
      notPenceresiYaz(false); isaretsizYaz(new Set()); notYaz('');
      toast(`${String(onaylanan.length)} kalem onaylandı; ${String(donen.length)} kalem ${s.ayrilanNo} numarasıyla satın almaya döndü`);
    });
  };
  const onayIste = () => { if (kismi && notsuz()) return; if (kendi) kendiSorusuYaz(true); else onayla(); };
  const reddet = () => { if (notsuz()) return; kararaOnayVer(r, 'ret', not); notPenceresiYaz(false); notYaz(''); };
  const notAdi = kismi ? 'Dönen kalemler için not (zorunlu)' : 'Not (ret için zorunlu)', notDegisti = (metin: string) => { notYaz(metin); notHatasiYaz(false); };
  // Çubukta hata kutunun adında yazar: çubuk büyüyüp tabloyu örtmesin.
  const notKutusu = telefon ? <CokSatir etiket={notAdi} rows={3} maxLength={500} value={not} hata={notHatasi ? 'Nedenini yazın.' : undefined} onChange={(e) => { notDegisti(e.target.value); }} />
    : <CokSatir etiket={notHatasi ? 'Nedenini yazın (zorunlu not)' : notAdi} rows={1} maxLength={500} value={not} aria-invalid={notHatasi || undefined} data-onay-eylemi="reddet" onChange={(e) => { notDegisti(e.target.value); }} />;
  const geriDugmeleri = <><Dugme simge="x" title={baskasiBekler ? 'Kendi kararınızı geri çekmek için reddedebilirsiniz; karar değerlendirmeye döner.' : undefined} onClick={reddet}>{r.items.length > 1 ? 'Hepsini reddet' : 'Reddet'}</Dugme>
    {!baskasiBekler && <Dugme simge="route" onClick={() => { notPenceresiYaz(false); eylemCalistir('oneri-penceresi'); }}>Öneriyle geri gönder</Dugme>}</>;
  const onayMetni = kismi ? `${String(onaylanan.length)} kalemi onayla` : r.items.length > 1 ? 'Hepsini onayla' : 'Onayla';
  return (
    <>
      <TeklifKarsilastirma r={r} rol="onaylayan" firmalar={firmalar} ayrintilar={ayrintilar} uyarilar={uyarilar} onay={bolunur && !baskasiBekler ? { disarida: isaretsiz, degistir: (id) => { const y = new Set(isaretsiz); if (!y.delete(id)) y.add(id); isaretsizYaz(y); } } : undefined}
        cubuk={
          <section className="tk-cubuk" aria-label="Onay">
            <div><b title={tutarNotu}>{`${String(onaylanan.length)}/${String(r.items.length)} kalem · `}<span className="tk-bolunmez">{money(tutar, 'TRY', 0)}</span></b>{telefon && <small>{tutarNotu}</small>}
              {(telefon || engel === null || kismi) && <small>{baskasiBekler ? BASKA_ONAY_BEKLENIYOR : kismi ? `${String(donen.length)} kalem satın almaya döner; ötekiler siparişe geçer.` : bolunur ? 'İşareti kalkan kalem notunuzla satın almaya döner.' : 'Karar onayınızı bekliyor.'}</small>}
              {telefon && masrafUyarilari(r).map((m) => <small key={m} data-uyari="">{m}</small>)}
              {engel !== null && <small data-uyari="" id="ap-butce-engeli" role="status">{engel}</small>}</div>
            {!telefon && <div className="tk-not-kutusu" ref={notYeri} data-hata={notHatasi ? '' : undefined}>{notKutusu}</div>}
            {telefon ? <Dugme data-onay-eylemi="reddet" onClick={() => { notPenceresiYaz(true); }}>Reddet…</Dugme> : geriDugmeleri}
            {!baskasiBekler && <Dugme tur="birincil" simge="check" id="ap-onayla" data-onay-eylemi="onayla" yukleniyor={suruyor} disabled={engel !== null || !onaylanan.length} aria-describedby={engel === null ? undefined : 'ap-butce-engeli'} onClick={onayIste}>{onayMetni}</Dugme>}
          </section>
        } />
      <Pencere acik={notPenceresi} kapat={() => { notPenceresiYaz(false); }} baslik={kismi ? `${String(donen.length)} kalem satın almaya döner` : 'Kararı geri çevir'} yaziSorusu={false}
        alt={kismi ? <Dugme tur="birincil" simge="check" yukleniyor={suruyor} disabled={engel !== null || !onaylanan.length} onClick={onayIste}>{onayMetni}</Dugme> : geriDugmeleri}>{notKutusu}</Pencere>
      <OnayPenceresi acik={kendiSorusu} baslik="Kendi kararınızı onaylıyor musunuz?" onayMetni={onayMetni} onayla={onayla} vazgec={() => { kendiSorusuYaz(false); }}>
        <p>{KENDI_ONAYI_METNI}</p>
        <p><b>{kararFirmalari(r)}</b>{` · ${money(tutar, 'TRY', 0)}`} <small>{tutarNotu}</small></p>
      </OnayPenceresi>
    </>
  );
}
