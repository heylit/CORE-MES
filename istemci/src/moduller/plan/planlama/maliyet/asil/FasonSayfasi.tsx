import { Rozet } from '../../../../../ortak/arayuz/index.ts';
import type { PlanlamaCalismasi } from '../../tipler.ts';
import {
  disKontrolIsi, fasonDurumu, fasoncular, fasonTalasliMi, gunYaz, pdDenge, pdKat, planIsleri, sayi, tmAyar, zamanYaz,
  type FasonIsi, type IsTanimi,
} from '../kurallar.ts';
import { nesneMi } from '../yazmalar.ts';
import { AltNot, AsilKart, Kpi, Not } from './girdi.tsx';
import { TonRozeti } from '../ortak.tsx';
import { isAdi, type EmirNo } from '../../ortak/emir-no.ts';

// Fason planının "Tüm satırlar"ı: bugünkü sayfanın kartları (zu-yan-sayfalar sFasonPlani, zv-termin tmFasonKart). Öneriyi plan motoru
// hesaplar; kart görünür, düğmesi kapalıdır (357 b). Müdür kararını kaldırmak motor istemez.

const katYaz = (d: number): string => { const k = pdKat(d); return `×${sayi(k, k >= 10 ? 0 : 2)}`; };

export function FasonSayfasi({ c, I, L, emirNo = (j) => j }: { c: PlanlamaCalismasi; I: Map<string, IsTanimi> | null; L: FasonIsi[]; emirNo?: EmirNo }) {
  const D = c.D;
  const karar = nesneMi(D.fasonKarar) ? D.fasonKarar : {};
  const kl = Object.entries(karar);
  return (
    <>
      <PlanKarti emirNo={emirNo} c={c} I={I} karar={karar} />
      <AsilKart simge="target" baslik="Fason ne zaman kazandırır">
        {kl.length > 0 && (
          <>
            <Not><b>Müdür kararları</b></Not>
            <div className="tc-pyk-cipler">
              {kl.map(([id, x]) => {
                const k = nesneMi(x) ? x : {};
                return (
                  <span key={id} className="tc-pyk-cip">
                    {id} · {k.karar === 'kabul' ? 'fasonda' : 'içeride'} · {String(k.kim ?? '')}
                  </span>
                );
              })}
            </div>
          </>
        )}
        <Not>Yalnız rotada "gerekirse fasona verilebilir" işaretli adımlar talaşlı fasona gidebilir. Net kazanç = önlenen gecikme bedeli × plan dengesi çarpanı ({katYaz(pdDenge(D))}) − (fason − tezgâh ve ayar) maliyet farkı. Müdür kararı motora kısıt olarak girer: "Fasona ver" o adımı yalnız fasonda, "İçeride yap" yalnız tezgâhta planlatır. Karar yoksa motor tek TL toplamına göre kendisi seçer.</Not>
      </AsilKart>
      {I && <TerminKarti c={c} L={L} emirNo={emirNo} />}
    </>
  );
}

function PlanKarti({ c, I, karar, emirNo }: { c: PlanlamaCalismasi; I: Map<string, IsTanimi> | null; karar: Record<string, unknown>; emirNo: EmirNo }) {
  const D = c.D;
  if (!c.plan || !I) return <AsilKart simge="truck" baslik="Fason planı"><Not>Önce plan kurulmalı.</Not></AsilKart>;
  const fas = planIsleri(c).filter((r) => r.fas && !disKontrolIsi(D, r)).sort((a, b) => a.S - b.S);
  const FS = fasoncular(D);
  return (
    <AsilKart simge="truck" baslik="Fason planı">
      <Kpi l={[
        ['truck', 'Fason sevki', String(fas.length), `${String(fas.filter((r) => fasonTalasliMi(D, r)).length)} talaşlı`],
        ['lira', 'Fason maliyeti', 'müdürde', 'taşıma dahil'],
        ['flag', 'Müdür kararı', String(Object.keys(karar).length), 'kabul ya da red'],
      ]} />
      <div className="tc-tablo-kap">
        <table className="tc-tablo">
          <thead><tr><th>İş</th><th>Fasoncu</th><th>Çıkış</th><th>Dönüş</th><th>Tür</th></tr></thead>
          <tbody>
            {fas.length === 0 && <tr><td colSpan={5} className="tc-pyk-soluk">Fason sevki yok.</td></tr>}
            {fas.map((r) => {
              const o = I.get(r.id);
              const f = FS.find((x) => `@${x.id}` === r.m);
              return (
                <tr key={r.id}>
                  <td><b className="tc-pyk-mono">{isAdi(emirNo, r.id, r.job)}</b><AltNot>{o?.ad ?? ''} · {sayi(o?.adet ?? null, 0)} adet</AltNot></td>
                  <td>{f?.ad ?? r.m}</td>
                  <td>{zamanYaz(D, r.S)}</td>
                  <td>{zamanYaz(D, r.C)}</td>
                  <td>{fasonTalasliMi(D, r) ? (karar[r.id] !== undefined ? <Rozet ton="tamam">Müdür kabul etti</Rozet> : <Rozet ton="uyari">Plan seçti</Rozet>) : <Rozet ton="pasif">Rotada fason</Rozet>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </AsilKart>
  );
}

function TerminKarti({ c, L, emirNo }: { c: PlanlamaCalismasi; L: FasonIsi[]; emirNo: EmirNo }) {
  const D = c.D;
  const A = tmAyar(D);
  return (
    <AsilKart simge="truck" baslik="Fason dönüş terminleri">
      <div className="tc-tablo-kap">
        <table className="tc-tablo">
          <thead><tr><th>İş</th><th>Fasoncu</th><th>Durum</th><th>Çıkış</th><th>Gerekli dönüş</th><th>En geç</th><th>Dönüş termini</th><th>Planda dönüş</th></tr></thead>
          <tbody>
            {L.length === 0 && <tr><td colSpan={8} className="tc-pyk-soluk">Planda fason yok.</td></tr>}
            {L.map((x) => {
              const [d, ton] = fasonDurumu(x);
              return (
                <tr key={x.id} data-ton={ton === 'hata' ? 'hata' : undefined}>
                  <td><b className="tc-pyk-mono">{isAdi(emirNo, x.id, x.r.job)}</b><AltNot>{x.tanim?.ad ?? ''} · {sayi(x.tanim?.adet ?? null, 0)} adet</AltNot></td>
                  <td>{x.f?.ad ?? x.r.m}</td>
                  <td><TonRozeti ton={ton}>{d}</TonRozeti></td>
                  <td>{gunYaz(D, x.r.S)}</td>
                  <td>{gunYaz(D, x.ger)}</td>
                  <td>{gunYaz(D, x.enGec)}</td>
                  <td>
                    {gunYaz(D, x.T)}
                    <AltNot>referans {gunYaz(D, x.ref ?? x.tahmini)}</AltNot>
                  </td>
                  <td>{gunYaz(D, x.r.C)}<AltNot>{x.T === null ? 'referans terminden' : 'terminden'}</AltNot></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Not>Gerekli dönüş: işin sonraki adımının planlanan başlangıcı (son adımsa sipariş termini). En geç: siparişin terminini kaçırmadan dönebileceği son gün. Termin girilmeyen fasonda dönüş, fasoncunun süresi × katsayısından (fasoncunun kendi katsayısı, yoksa genel {sayi(A.katFas, 2)}){A.ekFas ? ` + 100 adet başına ${sayi(A.ekFas, 1)} gün` : ''} tahmin edilir; girilen termin kesin süredir ve plan onu kullanır.</Not>
    </AsilKart>
  );
}
