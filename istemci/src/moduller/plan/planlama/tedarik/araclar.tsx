import { Dugme, Pencere } from '../../../../ortak/arayuz/index.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { pdDenge, pdKat, sayi } from '../maliyet/kurallar.ts';
import { yazici } from '../maliyet/ortak.tsx';
import { fasonKararKaldirYaz } from '../maliyet/yazmalar.ts';
import { MalzemePlaniGorunumu } from '../malzeme/MalzemePlani.tsx';
import { OneCekme } from '../malzeme/OneCekme.tsx';
import { tedarikTerminiSatirlari } from '../malzeme/kurallar.ts';
import { TerminGirdisi } from '../malzeme/TedarikTermini.tsx';
import { isAdi } from '../ortak/emir-no.ts';
import { gunYaz } from '../siparis/kurallar.ts';
import type { TedarikVerisi } from './kanca.ts';
import { eksigiFarkli, fasonKararlari, miktarYaz } from './kurallar.ts';
import '../malzeme/malzeme.css';

// Üç nokta menüsünün pencereleri; yalnız açılınca yüklenir. Hesapları bugünkü ekranlarındır.
export type Arac = 'toplu' | 'one-cek' | 'gunler' | 'butce' | 'karar';
export const ARAC_ADI: Readonly<Record<Arac, string>> = {
  toplu: 'Toplu talep hazırla', 'one-cek': 'Öne çekme önerileri', gunler: 'Tedarikçi geliş günleri', butce: 'Malzeme bütçesi', karar: 'Fason kararları',
};

function Kararlar({ v, o }: { v: TedarikVerisi; o: PlanlamaEkranOzellikleri }) {
  const l = fasonKararlari(v.D); const { komut } = o;
  // Karar adımın kimliğiyle tutulur (iş.adım); işi plandan çıkmış karar da listede durur.
  const is = (id: string): string => v.D.siparisler.find((s) => id.startsWith(`${s.id}.`))?.id ?? id;
  return (
    <div className="tc-ypt-karar">
      <p>Yalnız rotasında "gerekirse fasona verilebilir" işaretli adımlar fasona gidebilir. Karar yoksa plan, önlenen gecikme bedeli fason ile içeride yapmanın farkından büyükse adımı fasona verir. Plan dengesi bu bedeli bugün ×{sayi(pdKat(pdDenge(v.D)), 2)} sayıyor.</p>
      {l.length === 0 ? <p className="tc-yp-soluk">Verilmiş müdür kararı yok.</p>
        : <ul className="tc-ypt-liste">{l.map((k) => (
          <li key={k.id}><b>{isAdi(v.emirNo, k.id, is(k.id))}</b><span>{k.disarida ? 'Fasona verilsin' : 'İçeride yapılsın'}{k.kim === '' ? '' : `, ${k.kim}`}</span>
            {komut !== null && <Dugme aria-label={`${isAdi(v.emirNo, k.id, is(k.id))} kararını kaldır`} onClick={() => { fasonKararKaldirYaz(yazici(komut), k.id); }}>Kararı kaldır</Dugme>}</li>
        ))}</ul>}
    </div>
  );
}

// Malzemenin tedarikçiden geleceği gün; Satın Alma'daki kayıtla aynıdır.
function GelisGunleri({ v, o, malzemeAc }: { v: TedarikVerisi; o: PlanlamaEkranOzellikleri; malzemeAc: (kod: string) => void }) {
  const { d, D } = v;
  if (d === null) return <p>Önce plan kurulmalı.</p>;
  const l = tedarikTerminiSatirlari(D, d.liste.flatMap((m) => m.alimlar));
  return (
    <div className="tc-ypt-karar">
      <p>Tedarikçinin söylediği günü girin; kutudan çıkınca kaydedilir. Plan malzemeyi o gün gelmiş sayar, gün girilmemişse gereken günde gelmiş sayar. Satın Alma'daki günle aynı kayıttır.</p>
      {l.length === 0 ? <p className="tc-yp-soluk">Satın alma gerektiren malzeme yok.</p>
        : <ul className="tc-ypt-liste">{l.map((x) => (
          <li key={x.kod}>
            <span><button type="button" className="tc-ypt-bag" onClick={() => { malzemeAc(x.kod); }}>{d.kod(x.kod)}</button><small>{d.ad(x.kod)}</small><small>{x.gerekli === null ? 'Bağlı iş yok' : `Gereken gün ${gunYaz(D, x.gerekli)}`}</small></span>
            {o.yetki.planYaz && x.malzemeNo !== null ? <TerminGirdisi key={`${x.kod}|${String(x.surum ?? 0)}|${x.termin ?? ''}`} x={x} kod={d.kod(x.kod)} yenile={o.yenile} />
              : <b>{x.termin === null ? 'girilmemiş' : x.termin.split('-').reverse().join('.')}</b>}
          </li>
        ))}</ul>}
    </div>
  );
}

export default function AracPenceresi({ arac, v, o, kapat, malzemeAc }: { arac: Arac; v: TedarikVerisi; o: PlanlamaEkranOzellikleri; kapat: () => void; malzemeAc: (kod: string) => void }) {
  const plan = (yalniz: 'matris' | 'butce') => (
    <MalzemePlaniGorunumu calisma={v.c} emirNo={v.emirNo} emirler={o.depo.durum?.emirler ?? o.depo.receteRotaKaydi} maliyetOku={o.yetki.maliyetOku} calismaSurumu={o.depo.calismaSurumu} talepler={v.talepler}
      terminYazar={o.yetki.planYaz} yenile={o.yenile} yalniz={yalniz} ayrintiGoster={malzemeAc} />
  );
  const farkli = v.d === null ? [] : eksigiFarkli(v.d);
  const adi = (kod: string): string => v.d?.ad(kod) ?? '';
  return (
    <Pencere acik kapat={kapat} baslik={ARAC_ADI[arac]} tur="yan">
      {arac === 'toplu' && farkli.length > 0 && <p className="tc-ypt-fark" role="note">{`Bu pencere yalnız başlamamış işleri sayar. Listedeki eksik başlamış işleri de sayar: ${farkli.slice(0, 3).map((m) => `${v.d?.kod(m.kod) ?? m.kod} ${v.d === null ? '' : miktarYaz(v.d, Math.ceil(m.eksik), m.kod)}`).join(', ')}${farkli.length > 3 ? ` ve ${String(farkli.length - 3)} malzeme daha` : ''}.`}</p>}
      {arac === 'toplu' ? plan('matris') : arac === 'butce' ? plan('butce')
        : arac === 'one-cek' ? <div className="tc-pyz"><OneCekme surum={o.depo.calismaSurumu} malzemeAdi={adi} pencerede={{ kod: (no) => v.d?.kod(no) ?? no, emirNo: v.emirNo }} /></div>
          : arac === 'karar' ? <Kararlar v={v} o={o} />
            : <GelisGunleri v={v} o={o} malzemeAc={malzemeAc} />}
    </Pencere>
  );
}
