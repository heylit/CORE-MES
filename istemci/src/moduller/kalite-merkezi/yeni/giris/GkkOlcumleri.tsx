import { KALIBRASYON_UYARISI, aletAdi, numunePlaniMetni } from '#paylasilan/gkk-sonucu.ts';
import type { KmGkkKontrolu, KmGkkOlcumAleti } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { Dugme, Girdi, Secim } from '../../../../ortak/arayuz/index.ts';
import { AQL_DEGERLERI, SEVIYELER, aqlMetni, aqlPlani } from '../aql.ts';
import { YOK } from '../bicim.ts';
import { devDurumu } from '../kurallar.ts';
import type { Cihaz } from '../tipler.ts';
import { Ikili, SonucRozeti } from './Ikili.tsx';
import { olcumSonucu, type OlcumSatiri } from './KontrolBolumleri.tsx';
import { olcumSinirHatasi, olcumSinirSonucu } from './ortak.ts';

export interface GkkOlcumSatiri extends OlcumSatiri { alet: KmGkkOlcumAleti | null }
export interface Numune { seviye: string; aql: string; olculen: string }
type NumunePlani = NonNullable<KmGkkKontrolu['numunePlani']>;

// Kullanım dışı alet listeye girmez; kalibrasyonu geçmiş olan seçilebilir, satırda uyarı çıkar.
export const olcumAletleri = (cihazlar: readonly Cihaz[]): KmGkkOlcumAleti[] => cihazlar.flatMap((c) => {
  const d = devDurumu(c);
  if (c.kullanimDisi === true || d.metin === 'Kullanım dışı') return [];
  return [{ id: c._id, kod: (c.kod ?? '').slice(0, 40), ad: (c.ad ?? '').slice(0, 120), kalibrasyon: d.kullanilir ? 'gecerli' as const : d.metin === 'Süresi doldu' ? 'gecmis' as const : 'bilinmiyor' as const }];
}).sort((a, b) => aletAdi(a).localeCompare(aletAdi(b), 'tr', { numeric: true }));

// Tek adette, kesirli miktarda ve birimi adet olmayan girişte örnekleme planı yoktur; `adet` null gelir.
export const numunePlani = (adet: number | null, n: Numune) => (adet === null ? null : aqlPlani(adet, n.seviye, n.aql, 'Normal'));
export const olculenAdet = (n: Numune): number | null => (/^[1-9]\d{0,8}$/.test(n.olculen.trim()) ? Number(n.olculen) : null);
export const numuneHatasi = (n: Numune): boolean => n.olculen.trim() !== '' && olculenAdet(n) === null;
export function numuneGovdesi(adet: number | null, n: Numune): NumunePlani | null {
  const plan = numunePlani(adet, n), olculen = olculenAdet(n);
  if (plan === null) return olculen === null ? null : { seviye: '', aql: '', sikilik: '', planAdet: null, olculenAdet: olculen };
  return { seviye: n.seviye, aql: n.aql, sikilik: 'Normal', planAdet: plan.n, olculenAdet: olculen };
}
export function NumuneAlani({ adet, n, yaz, kayitli }: { adet: number | null; n: Numune; yaz: (n: Numune) => void; kayitli: NumunePlani | null | undefined }) {
  if (kayitli !== undefined) return kayitli === null ? null : <p className="tc-km-gkk-soluk">{numunePlaniMetni(kayitli)}</p>;
  const plan = numunePlani(adet, n), olculen = olculenAdet(n);
  const az = plan !== null && olculen !== null && olculen < plan.n;
  return (
    <div className="tc-km-gf-numune">
      {adet !== null && (
        <>
          <Secim etiket="Muayene seviyesi" value={n.seviye} onChange={(e) => { yaz({ ...n, seviye: e.target.value }); }} secenekler={SEVIYELER.map((s) => ({ deger: s, baslik: s }))} />
          <Secim etiket="AQL" value={n.aql} onChange={(e) => { yaz({ ...n, aql: e.target.value }); }} secenekler={[...new Set([...AQL_DEGERLERI, n.aql])].map((s) => ({ deger: s, baslik: aqlMetni(s) }))} />
        </>
      )}
      <Girdi
        etiket="Ölçülen adet" inputMode="numeric" value={n.olculen} placeholder={plan ? String(plan.n) : ''} onChange={(e) => { yaz({ ...n, olculen: e.target.value }); }}
        hata={numuneHatasi(n) ? 'Tam sayı yazın.' : undefined}
      />
      {adet !== null && (
        <p className={az ? 'tc-km-gf-uyari' : 'tc-km-gkk-soluk'} role="status">
          {plan === null ? 'Bu seçimle numune planı yok.' : az ? `Plan ${String(plan.n)} adet istiyor, ${String(olculen)} adet ölçüldü.` : `${String(adet)} adetten ${String(plan.n)} adet ölçülür; en çok ${String(plan.ac)} uygunsuz çıkarsa kabul edilir.`}
        </p>
      )}
    </div>
  );
}

// Satır: kartın ölçüsü (ad ve istenen karttan) ya da elle eklenen özellik. Sınır ve ölçülen sayıysa sonuç sınırdan çıkar, değilse elle seçilir.
export function GkkOlcumTablosu({ satirlar, yaz, ekle, kilitli, sinir, aletler }: {
  satirlar: readonly GkkOlcumSatiri[]; yaz: (s: GkkOlcumSatiri[]) => void; ekle: () => void; kilitli: boolean; sinir: number; aletler: readonly KmGkkOlcumAleti[];
}) {
  if (kilitli && satirlar.length === 0) return <p className="tc-km-gkk-soluk">Ölçüm girilmedi.</p>;
  const degistir = (anahtar: string, d: Partial<GkkOlcumSatiri>) => { yaz(satirlar.map((x) => (x.anahtar === anahtar ? { ...x, ...d } : x))); };
  return (
    <>
      {satirlar.length === 0
        ? <p className="tc-km-gkk-soluk">Kartta ölçü yazılı değil. Ölçülecek özelliği ekleyin.</p>
        : (
          <div className="tc-km-gf-kaydir">
            <table className="tc-km-gf-tablo tc-km-gf-satirli tc-km-gf-olcum" aria-label="Ölçümler">
              <thead><tr>{['Özellik', 'İstenen', 'Alt sınır', 'Üst sınır', 'Ölçülen', 'Ölçü aleti', 'Sonuç'].map((x) => <th key={x} scope="col">{x}</th>)}</tr></thead>
              <tbody>
                {satirlar.map((o, i) => {
                  const ad = o.ad.trim() || `Satır ${String(i + 1)}`;
                  const sonuc = olcumSonucu(o);
                  const hata = kilitli ? null : olcumSinirHatasi(o);
                  const uyari = o.alet === null ? null : KALIBRASYON_UYARISI[o.alet.kalibrasyon];
                  const kutu = (k: 'istenen' | 'alt' | 'ust' | 'olculen', b: string, en: number) => (kilitli ? o[k].trim() || YOK
                    : <input className={k === 'olculen' ? 'tc-alan-kutu tc-km-gf-yazilir' : 'tc-alan-kutu'} aria-label={`${ad} ${b}`} maxLength={en} value={o[k]} onChange={(e) => { degistir(o.anahtar, { [k]: e.target.value }); }} />);
                  return (
                    <tr key={o.anahtar} data-sonuc={sonuc ?? undefined}>
                      <th scope="row">
                        {o.kart || kilitli ? o.ad : (
                          <span className="tc-km-gf-ekli">
                            <input className="tc-alan-kutu" aria-label={`Satır ${String(i + 1)} özellik`} maxLength={40} value={o.ad} onChange={(e) => { degistir(o.anahtar, { ad: e.target.value }); }} />
                            <Dugme tur="ikincil" simge="x" aria-label={`${ad} satırını çıkar`} onClick={() => { yaz(satirlar.filter((x) => x.anahtar !== o.anahtar)); }} />
                          </span>
                        )}
                      </th>
                      <td data-ad="İstenen">{o.kart ? o.istenen : kutu('istenen', 'istenen', 40)}</td>
                      <td data-ad="Alt sınır">{kutu('alt', 'alt sınır', 20)}</td>
                      <td data-ad="Üst sınır">{kutu('ust', 'üst sınır', 20)}{hata !== null && <small className="tc-km-gkk-hata" role="alert">{hata}</small>}</td>
                      <td data-ad="Ölçülen">{kutu('olculen', 'ölçülen', 40)}</td>
                      <td data-ad="Ölçü aleti">
                        {kilitli ? (o.alet === null ? YOK : aletAdi(o.alet)) : (
                          <select className="tc-alan-kutu" aria-label={`${ad} ölçü aleti`} value={o.alet?.id ?? ''} onChange={(e) => { degistir(o.anahtar, { alet: aletler.find((x) => x.id === e.target.value) ?? null }); }}>
                            <option value="">Seçin</option>{aletler.map((x) => <option key={x.id} value={x.id}>{aletAdi(x)}{x.kalibrasyon === 'gecmis' ? ' (kalibrasyonu geçmiş)' : ''}</option>)}
                          </select>
                        )}
                        {uyari !== null && <small className="tc-km-gf-uyari">{uyari}</small>}
                      </td>
                      <td data-ad="Sonuç">{kilitli || olcumSinirSonucu(o) !== null ? <SonucRozeti s={sonuc} /> : <Ikili sik etiket={`${ad} sonuç`} deger={sonuc ?? 'bakilmadi'} sec={(d) => { degistir(o.anahtar, { sonuc: d }); }} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      {!kilitli && <div><Dugme tur="ikincil" simge="plus" onClick={ekle} disabled={satirlar.length >= sinir}>Ölçü ekle</Dugme></div>}
    </>
  );
}
