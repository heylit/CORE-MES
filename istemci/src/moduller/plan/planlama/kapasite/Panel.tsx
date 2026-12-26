import { useMemo } from 'react';
import { Dugme } from '../../../../ortak/arayuz/index.ts';
import { planGuncel } from '../durum.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { kokpitteGoster } from '../kokpitte.ts';
import { ekMesaiTezgahiMi, gunYaz, mesaiAtamasi, mesaiBedeli, saatYaz, tl, type EkMesai } from '../maliyet/kurallar.ts';
import { yazici } from '../maliyet/ortak.tsx';
import { ekMesaiKaldirYaz } from '../maliyet/yazmalar.ts';
import { MesaiKazanci } from '../maliyet/asil/MesaiSayfasi.tsx';
import { Hal } from '../ortak/sayfa/Sayfa.tsx';
import { adimAdi, siparisRotasi, type PlanVerisi } from '../tipler.ts';
import type { KapasiteVerisi } from './kanca.ts';
import { acilabilirVardiyalar, doluKademesi, hucreIsleri, hucreKur, vardiyaAdi, type Boy, type KapasiteHucresi, type KapasiteSatiri } from './kurallar.ts';

function isinAdimi(D: PlanVerisi, id: string, job: string): string {
  const s = D.siparisler.find((x) => x.id === job); const rota = siparisRotasi(s, D.urunler.find((u) => u.id === s?.urun));
  const i = rota.findIndex((a) => id === `${job}.${a.k}` || id.startsWith(`${job}.${a.k}~`));
  return i < 0 ? '' : adimAdi(rota, i);
}
const bedelYazisi = (x: number | null): string => (x === null ? 'Mesai ücreti girilmemiş, bedel hesaplanamıyor' : `Bedeli ${tl(x)}`);

// Tezgâhın o günkü ek mesaisi: planlı olanlar kişileriyle, kapalı vardiyalar açma düğmesiyle.
function EkMesaiBolumu({ r, h, v, o }: { r: KapasiteSatiri; h: KapasiteHucresi; v: KapasiteVerisi; o: PlanlamaEkranOzellikleri }) {
  const { c, T, simdi } = v; const m = r.id; const gun = Math.round(h.a / 24); const yaz = yazici(o.komut); const yazar = o.komut !== null;
  const atama = useMemo(() => mesaiAtamasi(c).liste, [c]); const para = o.yetki.maliyetOku; const yer = `${r.ad} ${gunYaz(c.D, h.a)}`;
  const acilabilir = acilabilirVardiyalar(c, m, gun, simdi);
  const bedel = (e: EkMesai) => (para ? <p className="tc-yp-soluk">{bedelYazisi(mesaiBedeli(c, T, e))}</p> : null);
  return (
    <section className="tc-ypk-mesai">
      <h3>Ek mesai</h3>
      {h.ek.map(({ e, i }) => {
        const a = atama.find((x) => x.i === i);
        return (
          <div key={i} className="tc-ypk-ek">
            <p><b>{vardiyaAdi(e.vardiya).yalin} planlı</b></p>{bedel(e)}
            <p>{a === undefined || a.kisiler.length === 0 ? 'Gelecek kişi bulunamadı.' : `Gelecek kişi: ${a.kisiler.map((k) => k.ad).join(', ')}`}</p>
            {a !== undefined && a.ihlal.length > 0 && <p data-ton="hata">{a.ihlal.join('; ')}</p>}
            {yazar && <Dugme simge="trash" aria-label={`${yer} ${e.vardiya} ek mesaisini kaldır`} onClick={() => { ekMesaiKaldirYaz(yaz, i, `${yer} ${e.vardiya}`); }}>Ek mesaiyi kaldır</Dugme>}
          </div>
        );
      })}
      {acilabilir.length === 0 && h.ek.length === 0 && <p className="tc-yp-soluk">Bu gün açılabilecek kapalı vardiya yok.</p>}
      {acilabilir.map((x) => (
        <div key={x.id} className="tc-ypk-ek">
          <p>{vardiyaAdi(x.id).yalin} kapalı, {x.bas}-{x.bit}</p>{bedel({ m, gun, vardiya: x.id })}
          {yazar && <Dugme simge="plus" onClick={() => { yaz('Ek mesai eklendi', `${yer} ${x.id}`, (t) => { t.ekMesai = [...t.ekMesai, { m, gun, vardiya: x.id }]; }); }}>{`${vardiyaAdi(x.id).i} ek mesaiyle aç`}</Dugme>}
        </div>
      ))}
      <details><summary>Ek mesai ne zaman kazandırır?</summary><MesaiKazanci D={c.D} /></details>
    </section>
  );
}

export function KapasitePaneli({ r, h, boy, kisi, v, o, kaynakAc }: { r: KapasiteSatiri; h: KapasiteHucresi; boy: Boy; kisi: boolean; v: KapasiteVerisi; o: PlanlamaEkranOzellikleri; kaynakAc: (id: string, a: number) => void }) {
  const { c, T, simdi, adlar } = v; const D = c.D; const isler = hucreIsleri(r, h); const kd = h.yuzde === null ? null : doluKademesi(h.yuzde); const grup = r.tezgahlar.length > 1 || r.tezgahlar[0]?.id !== r.id;
  const tekTezgah = !grup && !kisi && boy === 'gun';
  // Ek mesai konusu yoksa hücreye basan kişi o günün işlerini arar; işler üste çıkar.
  const mesaiVar = tekTezgah && (h.ek.length > 0 || acilabilirVardiyalar(c, r.id, Math.round(h.a / 24), simdi).length > 0);
  const mesai = tekTezgah && <EkMesaiBolumu r={r} h={h} v={v} o={o} />;
  const isListesi = (
    <section>
      <h3>{boy === 'gun' ? 'Günün işleri' : 'Haftanın işleri'} ({isler.length})</h3>
      {isler.length === 0 ? <p className="tc-yp-soluk">Planlı iş yok.</p> : (
        <ul className="tc-ypt-liste tc-ypk-isler">{isler.map((x) => {
          const adim = isinAdimi(D, x.id, x.job); const bas = gunYaz(D, x.S), bit = gunYaz(D, x.C);
          return <li key={x.id}><span><button type="button" className="tc-ypt-bag" title="Kokpit bu siparişi seçili açar." onClick={() => { kokpitteGoster(o, x.job); }}>{adlar.emir(x.job)}</button><small>{[adim, grup ? adlar.kaynak(x.m) : ''].filter(Boolean).join(', ')}</small></span><span>{bas === bit ? bas : `${bas} – ${bit}`}</span></li>;
        })}</ul>
      )}
    </section>
  );
  return (
    <>
      <p><Hal ton={kd === null ? 'yok' : kd === 4 ? 'hata' : kd === 3 ? 'uyari' : 'tamam'}>{h.yuzde !== null ? `%${String(h.yuzde)} dolu` : h.plansiz ? 'Plan bu tarihe uzanmıyor' : 'Çalışma yok'}</Hal></p>
      {h.yuzde !== null && <p>{`${saatYaz(h.acik)} çalışmanın ${saatYaz(h.dolu)} kadarı dolu, ${saatYaz(Math.max(0, h.acik - h.dolu))} boş.`}</p>}
      {!planGuncel(c) && <p className="tc-yp-soluk">Plan güncellenince değişir.</p>}
      {grup && (
        <section><h3>{r.tezgahlar.every((t) => ekMesaiTezgahiMi(t.id)) ? 'Tezgâhlar' : r.tezgahlar.some((t) => ekMesaiTezgahiMi(t.id)) ? 'Tezgâhlar ve kişiler' : 'Kişiler'}</h3>
          <ul className="tc-ypt-liste">{r.tezgahlar.map((t) => {
            const y = hucreKur(T, [t], r.isler, [], h, simdi).yuzde;
            return <li key={t.id}><button type="button" className="tc-ypt-bag" onClick={() => { kaynakAc(t.id, h.a); }}>{adlar.kaynak(t.id)}</button><b>{y === null ? 'çalışma yok' : `%${String(y)}`}</b></li>;
          })}</ul>
        </section>
      )}
      {!grup && !kisi && boy === 'hafta' && <p className="tc-yp-soluk">Ek mesai 14 gün görünümünden, daha ileri günlere üç nokta menüsündeki Ek mesailer penceresinden açılır.</p>}
      {kisi && <p className="tc-yp-soluk">Kişinin fazla mesaisi Vardiya sayfasından girilir.</p>}
      {mesaiVar ? <>{mesai}{isListesi}</> : <>{isListesi}{mesai}</>}
    </>
  );
}
