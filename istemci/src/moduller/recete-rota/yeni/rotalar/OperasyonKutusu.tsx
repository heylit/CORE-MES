import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Menu, Simge, useAcilirKonum } from '../../../../ortak/arayuz/index.ts';
import { IstasyonlardaDuzenle } from '../kaynaklar/parcalar.tsx';
import { SURUKLE_TURU, surukleOp } from './surukle.ts';
import { hizliHata, hizliOzet } from './hizliYazi.ts';
import { adimAdi, adimDali, hizliAdim, hizliCozumle, hizliOneriler, serbestDal, sirali, yeniAdim, type Adim, type Operasyon } from './kurallar.ts';
import { tercihOku, tercihYaz, type RotaEkrani } from './ortak.tsx';
import { yeniKimlik } from './useRotaDuzeni.ts';

export interface EkleYeri { urunId: string; sonraId: string | null; dal?: string; katilir?: string }

// Eklenecek yerin kısa adı: kutunun yanındaki düğmede ve listenin başında okunur.
export function ekleYeriAdi(liste: readonly Adim[], yer: EkleYeri): string {
  if (liste.length === 0) return 'İlk adım';
  const katilan = yer.katilir === undefined ? undefined : liste.find((x) => x.id === yer.katilir);
  if (katilan) return `${adimAdi(katilan)} adımına katılan Dal ${yer.dal ?? ''}`;
  const sonra = yer.sonraId === null ? undefined : liste.find((x) => x.id === yer.sonraId);
  if (!sonra) return 'Rotanın başına';
  return yer.dal ? `${adimAdi(sonra)} ardından Dal ${yer.dal}` : `${adimAdi(sonra)} ardına`;
}

// Adım eklemenin hattaki tek yeri: yazınca arar ("FRZ 30 5" süresiyle, "ISI fason 5" dışarıda), boşken operasyonlar grubuyla durur;
// seçilen satır yanda yazan yere eklenir ya da hatta sürüklenir. Eklemeden sonra odak kutuda kalır, adımlar art arda yazılır.
// baskaParca: seçili adım ekrandaki hattın değilse (Eksikler listesinden gidilen alt parça) o parçanın kodu; yerin adında yazar.
export function OperasyonKutusu({ r, yer, baskaParca, odakIste, odaklandi, ekle }: {
  r: RotaEkrani; yer: EkleYeri; baskaParca: string | null; odakIste: boolean; odaklandi: () => void; ekle: (yeni: Adim, op: Operasyon) => boolean;
}) {
  const kimlik = useId();
  const [metin, setMetin] = useState('');
  const [etkin, setEtkin] = useState(-1);
  const [grup, setGrup] = useState<string | null>(null);
  // Liste operasyon grubuna ya da iş merkezine göre dizilir (1110 a); istasyonu olmayan operasyon "İstasyonsuz" grubundadır.
  const [merkezTercihi, setMerkezTercihi] = useState(() => tercihOku('palet-gruplama', 'grup') === 'merkez');
  const [acik, setAcik] = useState(false);
  const girdi = useRef<HTMLInputElement>(null);
  // Eklemeden sonra odak kutuya döner ama liste kapalı kalır; yazınca ya da dokununca açılır.
  const acmadan = useRef(false);
  const { capa, katman } = useAcilirKonum<HTMLDivElement, HTMLDivElement>(acik);
  const liste = sirali(r.duzen.adimlar(yer.urunId));
  const aktifler = [...r.duzen.h.op.values()].filter((o) => o.aktif);
  const c = hizliCozumle(metin);
  const araniyor = c.aranan !== '';
  const merkezi = (o: Operasyon) => r.duzen.h.isMerkezi.get(r.duzen.h.istasyon.get(o.stationId ?? '')?.wcId ?? '');
  // Hiçbir operasyonun iş merkezi yoksa gruplama seçimi bir şey değiştirmez; gösterilmez.
  const merkezVar = aktifler.some((o) => merkezi(o) !== undefined);
  const merkeze = merkezTercihi && merkezVar;
  const grupAnahtari = (o: Operasyon) => (merkeze ? merkezi(o)?.id ?? '' : o.group);
  const grupAdi = (o: Operasyon) => { const w = merkezi(o); return merkeze ? (w ? `${w.code} ${w.name}` : 'İstasyonsuz') : o.groupName || o.group || 'Grupsuz'; };
  const gruplar = [...new Map(aktifler.map((o) => [grupAnahtari(o), grupAdi(o)]))]
    .sort((a, b) => (merkeze ? Number(a[0] === '') - Number(b[0] === '') : 0) || a[1].localeCompare(b[1], 'tr'));
  const satirlar = araniyor ? hizliOneriler(aktifler, c.aranan, aktifler.length)
    : gruplar.filter(([g]) => grup === null || g === grup).flatMap(([g]) => aktifler.filter((o) => grupAnahtari(o) === g));
  const secili = satirlar[etkin];
  const hata = hizliHata(metin, c, satirlar.length);
  const parca = baskaParca ?? (r.secim?.tur === 'adimEkle' && liste.length === 0 ? r.duzen.h.malzeme.get(yer.urunId)?.code : undefined);
  const yerAdi = `${parca === undefined ? '' : `${parca}: `}${ekleYeriAdi(liste, yer)}`;

  useEffect(() => {
    if (!odakIste) return;
    girdi.current?.focus();
    setAcik(true);
    odaklandi();
  }, [odakIste, odaklandi]);

  // Yer değiştiren menü ve hattaki "+" kutuyu kendisi yeniden açar; onların dışına basınca liste kapanır.
  useEffect(() => {
    if (!acik) return undefined;
    const disari = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (capa.current?.contains(t) || katman.current?.contains(t)) return;
      setAcik(false);
    };
    document.addEventListener('pointerdown', disari);
    return () => { document.removeEventListener('pointerdown', disari); };
  }, [acik, capa, katman]);
  useLayoutEffect(() => {
    katman.current?.querySelector('[data-etkin="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [etkin, katman]);

  const yap = (op: Operasyon | undefined) => {
    if (!op || hata !== null) return;
    if (!ekle(araniyor ? hizliAdim(op, c, yeniKimlik()) : yeniAdim(op, yeniKimlik()), op)) return;
    setMetin(''); setEtkin(-1); setGrup(null); setAcik(false);
    acmadan.current = true;
    girdi.current?.focus();
    acmadan.current = false;
  };
  const vazgec = () => { setAcik(false); if (r.secim?.tur === 'adimEkle') r.sec(null); };
  const tus = (e: KeyboardEvent<HTMLInputElement>) => {
    // Kapalı ve boş kutuda Esc sayfanındır (tam ekrandan çıkış).
    if (e.key === 'Escape' && !acik && metin === '') return;
    if (e.key === 'Escape') { e.preventDefault(); if (metin === '') vazgec(); else { setMetin(''); setEtkin(-1); } }
    if (e.key === 'Enter') { e.preventDefault(); if (acik) yap(secili); else setAcik(true); }
    if (e.key === 'ArrowDown') { e.preventDefault(); setAcik(true); setEtkin(Math.min(etkin + 1, satirlar.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setEtkin(Math.max(etkin - 1, araniyor ? 0 : -1)); }
  };
  const nereye = (y: Omit<EkleYeri, 'urunId'>) => { r.sec({ tur: 'adimEkle', urunId: yer.urunId, ...y }); r.paletAc(); };
  const dayanak = liste.find((x) => x.id === (yer.katilir ?? yer.sonraId));
  const sira = dayanak ? liste.indexOf(dayanak) : -1;
  const yeniDal = serbestDal(liste);
  const dalEngeli = !dayanak ? 'Önce bir adım seç' : adimDali(dayanak) !== null ? 'Dal yalnız ana hattaki adımdan açılır'
    : yeniDal === null ? 'Sekiz dalın hepsi kullanılıyor' : null;
  const ayirmaEngeli = dalEngeli ?? (sira === liste.length - 1 ? 'Son adımdan dal ayrılmaz' : null);
  const son = [...liste].reverse().find((x) => adimDali(x) === null);
  return (
    <div className="tc-rr1-opk" role="group" aria-label="Operasyon ekleme">
      <div ref={capa} className="tc-rr1-opk-kutu">
        <Simge ad="search" boyut="k" />
        <input ref={girdi} role="combobox" autoComplete="off" enterKeyHint="done" aria-label="Operasyon ekle" aria-expanded={acik} aria-controls={`${kimlik}-liste`}
          aria-activedescendant={acik && secili ? `${kimlik}-${secili.id}` : undefined} aria-describedby={acik ? `${kimlik}-bilgi` : undefined}
          aria-invalid={hata !== null || undefined} placeholder="Operasyon ekle" value={metin}
          onChange={(e) => { setMetin(e.target.value); setEtkin(hizliCozumle(e.target.value).aranan === '' ? -1 : 0); setAcik(true); }}
          onFocus={() => { if (!acmadan.current) setAcik(true); }} onClick={() => { setAcik(true); }}
          onBlur={(e) => { if (e.relatedTarget && !katman.current?.contains(e.relatedTarget)) setAcik(false); }} onKeyDown={tus} />
      </div>
      {liste.length > 0 && (
        <Menu etiket={`Nereye eklensin: ${yerAdi}`} simge={null} metin={<span className="tc-rr1-opk-yer">{yerAdi}<Simge ad="chev-down" boyut="k" /></span>} ogeler={[
          ...(dayanak ? [{ anahtar: 'ardina', baslik: `${adimAdi(dayanak)} ardına`, simge: 'plus' as const, sec: () => { nereye({ sonraId: dayanak.id }); } }] : []),
          { anahtar: 'basa', baslik: 'Rotanın başına', simge: 'first', sec: () => { nereye({ sonraId: null }); } },
          ...(son && son !== dayanak ? [{ anahtar: 'sona', baslik: `Ana hattın sonuna (${adimAdi(son)} ardına)`, simge: 'last' as const, sec: () => { nereye({ sonraId: son.id }); } }] : []),
          { anahtar: 'ayir', baslik: dayanak ? `${adimAdi(dayanak)} ardından yeni dal ayır` : 'Yeni dal ayır', simge: 'route', pasif: ayirmaEngeli !== null, pasifNedeni: ayirmaEngeli ?? undefined,
            sec: () => { if (dayanak && yeniDal) nereye({ sonraId: dayanak.id, dal: yeniDal }); } },
          { anahtar: 'katil', baslik: dayanak ? `${adimAdi(dayanak)} adımına katılan yeni dal` : 'Adıma katılan yeni dal', simge: 'up', pasif: dalEngeli !== null, pasifNedeni: dalEngeli ?? undefined,
            sec: () => { if (dayanak && yeniDal) nereye({ sonraId: liste[sira - 1]?.id ?? null, dal: yeniDal, katilir: dayanak.id }); } },
        ]} />
      )}
      {acik && createPortal(
        <div ref={katman} className={`tc-acilir-katman tc-rr1-opl${r.surukleniyor ? ' tc-rr1-ekle-suruk' : ''}`} data-parca="operasyon-listesi"
          onDragEnd={(e) => { if (e.dataTransfer.dropEffect !== 'none') setAcik(false); }}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); girdi.current?.focus(); vazgec(); } if (e.key === 'Delete') e.stopPropagation(); }}>
          <p id={`${kimlik}-bilgi`} aria-live="polite" className={hata === null ? 'tc-rr1-opl-bilgi' : 'tc-rr1-opl-bilgi tc-rr1-hata'}>
            {hata ?? <><b>{yerAdi}</b>{araniyor && secili ? `: ${hizliOzet(secili, c)}` : ' eklenir. Süreyi de yazabilirsin: FRZ 30 5, dışarıda: ISI fason 5'}</>}
          </p>
          {yer.katilir !== undefined && <p className="tc-rr1-ipucu">Bu parça stoğa girecek ya da başka üründe de kullanılacaksa yarı mamul olarak açın.</p>}
          {!araniyor && merkezVar && (
            <span className="tc-rr1-seg" role="group" aria-label="Gruplama">
              {([[false, 'Operasyon grubu'], [true, 'İş merkezi']] as const).map(([x, ad]) => (
                <button key={ad} type="button" aria-pressed={merkeze === x} onClick={() => { setMerkezTercihi(x); tercihYaz('palet-gruplama', x ? 'merkez' : 'grup'); setGrup(null); setEtkin(-1); girdi.current?.focus(); }}>{ad}</button>
              ))}
            </span>
          )}
          {!araniyor && gruplar.length > 1 && (
            <div className="tc-rr1-opl-gruplar" role="group" aria-label={merkeze ? 'İş merkezi' : 'Operasyon grubu'}>
              {gruplar.map(([g, ad]) => (
                <button key={g} type="button" aria-pressed={grup === g} onClick={() => { setGrup(grup === g ? null : g); setEtkin(-1); girdi.current?.focus(); }}>{ad}</button>
              ))}
            </div>
          )}
          <ul id={`${kimlik}-liste`} role="listbox" aria-label="Operasyonlar">
            {satirlar.map((o, i) => {
              const ist = o.stationId ? r.duzen.h.istasyon.get(o.stationId) : undefined;
              return (
                <li key={o.id} id={`${kimlik}-${o.id}`} role="option" aria-selected={i === etkin} data-etkin={i === etkin} draggable
                  onDragStart={(e) => { e.dataTransfer.setData(SURUKLE_TURU, surukleOp(o.id)); e.dataTransfer.effectAllowed = 'copy'; r.surukleBasla(); }}
                  onDragEnd={r.surukleBitti} onClick={() => { yap(o); }}>
                  <b>{o.abbr ?? o.code}</b><span>{o.name}</span><small>{ist?.name ?? ''}</small>
                </li>
              );
            })}
          </ul>
          {aktifler.length === 0 && <p className="tc-rr1-ipucu">Katalogda operasyon yok.</p>}
          {satirlar.length === 0 && <IstasyonlardaDuzenle metin="Yeni operasyonu İstasyonlar'da tanımla" />}
        </div>, document.body)}
    </div>
  );
}
