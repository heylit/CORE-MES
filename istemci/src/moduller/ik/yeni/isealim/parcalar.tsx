import type { ReactNode } from 'react';
import { Dugme, Rozet, Simge, type RozetTonu, type Secenek } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { adSoyad } from '../bicim.ts';
import { ikSabitleri, type IkMotoru } from '../motor.ts';
import type { Aday, Personel, Pozisyon } from '../tipler.ts';
import type { IkDeposu } from '../veri.ts';
import { puanMetni, satirlar, soruSetleri, type IlanKanali } from './kurallar.ts';
import './isealim.css';

export const bugun = (): string => tesisGunu(Date.now());
export const secenek = (t: string): Secenek => ({ deger: t, baslik: t });

/* ---------------- Ayarlardan gelen listeler ---------------- */

// Ayar değeri: motor varsa dönemin geçerli ayarı, yoksa kayıtlı ayar ya da motorun varsayılanı.
export function ayar(depo: IkDeposu, motor: IkMotoru | null, ad: string): unknown {
  if (motor) return motor.S()[ad];
  return depo.ayarlar[ad] ?? ikSabitleri()?.DEFAULT_SETTINGS[ad];
}
export const performansKriterleri = (depo: IkDeposu, motor: IkMotoru | null): string[] => satirlar(ayar(depo, motor, 'perfKriterler'));
export const mulakatKriterleri = (depo: IkDeposu, motor: IkMotoru | null): string[] => satirlar(ayar(depo, motor, 'mulakatKriterler'));
export function ilanKanallari(depo: IkDeposu, motor: IkMotoru | null): IlanKanali[] {
  const l = ayar(depo, motor, 'ilanKanallari');
  return (Array.isArray(l) ? l : []).filter((k): k is IlanKanali => typeof k === 'object' && k !== null && typeof (k as IlanKanali).id === 'string')
    .filter((k) => k.aktif !== false);
}
export const setler = (depo: IkDeposu) => soruSetleri(depo.ayarlar, ikSabitleri()?.QSETS ?? []);

// Aktif çalışan: çıkışı yok ya da çıkış tarihi gelmemiş (bugünkü `isActive`).
export const aktifMi = (p: Personel, gun: string): boolean => !p.cikisTarihi || p.cikisTarihi >= gun;
export const siraliPersonel = (l: readonly Personel[]): Personel[] => [...l].sort((a, b) => adSoyad(a).localeCompare(adSoyad(b), 'tr'));

/* ---------------- Görünüm parçaları ---------------- */

export interface BaslikDugmesi { anahtar: string; etiket: string; simge: SimgeAdi; yap: () => void; birincil?: boolean; tehlikeli?: boolean; pasif?: boolean }

// Bugünkü sayfa başlığı: ad ve açıklama solda, bütün düğmeler sağda görünür.
export function Baslik({ baslik, simge, alt, dugmeler, geri }: {
  baslik: ReactNode; simge: SimgeAdi; alt?: ReactNode; dugmeler: readonly BaslikDugmesi[]; geri?: { etiket: string; yap: () => void };
}) {
  return (
    <header className="tc-ika-baslik">
      <div className="tc-ika-baslik-bas">
        {geri && <Dugme simge="chev-left" onClick={geri.yap}>{geri.etiket}</Dugme>}
        <h2 className="tc-ika-baslik-ad"><Simge ad={simge} /><span>{baslik}</span></h2>
        {alt && <div className="tc-ika-baslik-alt">{alt}</div>}
      </div>
      {dugmeler.length > 0 && (
        <div className="tc-ika-eylemler">
          {dugmeler.map((d) => (
            <Dugme key={d.anahtar} tur={d.birincil ? 'birincil' : d.tehlikeli ? 'tehlike' : 'ikincil'} simge={d.simge} disabled={d.pasif} onClick={d.yap}>{d.etiket}</Dugme>
          ))}
        </div>
      )}
    </header>
  );
}

export function Bolum({ baslik, eylem, children }: { baslik: string; eylem?: ReactNode; children: ReactNode }) {
  return (
    <section className="tc-ika-kutu">
      <div className="tc-ika-kutu-bas"><h3>{baslik}</h3>{eylem}</div>
      {children}
    </section>
  );
}

export function Tanimlar({ satirlar: s }: { satirlar: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="tc-ika-tanim">
      {s.map(([e, d]) => <div key={e}><dt>{e}</dt><dd>{d ?? '—'}</dd></div>)}
    </dl>
  );
}

export const Not = ({ children }: { children: ReactNode }) => <p className="tc-ika-not">{children}</p>;

// Beş bölmeli puan göstergesi ve puan; puan yoksa çizgi.
export function Puan({ deger }: { deger: number | null }) {
  if (!deger) return <span className="tc-ika-soluk">—</span>;
  return (
    <span className="tc-ika-puan">
      <span className="tc-ika-olcek" role="img" aria-label={`${puanMetni(deger)} / 5`}>
        {[1, 2, 3, 4, 5].map((i) => <i key={i} data-dolu={deger >= i - 0.25 ? '' : undefined} />)}
      </span>
      <b>{puanMetni(deger)}</b>
    </span>
  );
}

// Yatay çubuk listesi (sonuç dağılımı, ortalamalar, kaynaklar).
export function Cubuklar({ satirlar: s, enCok }: { satirlar: readonly { etiket: string; deger: number; metin?: string }[]; enCok?: number }) {
  const ust = enCok ?? Math.max(1, ...s.map((x) => x.deger));
  if (s.length === 0) return <p className="tc-ika-soluk">Kayıt yok.</p>;
  return (
    <ul className="tc-ika-cubuklar">
      {s.map((x) => (
        <li key={x.etiket}>
          <span>{x.etiket}</span>
          <meter min={0} max={ust} value={x.deger} aria-label={x.etiket} />
          <b>{x.metin ?? String(x.deger)}</b>
        </li>
      ))}
    </ul>
  );
}

// Kanalın işveren paneli adresi yalnız metin olarak gösterilir; uygulama dış adrese bağlantı vermez (soru 1457 b).
export function KanalBaglantisi({ kanal }: { kanal: IlanKanali }) {
  if (!kanal.url) return null;
  return <span className="tc-ika-adres">{kanal.url}</span>;
}

export function OneriRozeti({ oneri }: { oneri: string | undefined }) {
  if (!oneri) return null;
  const c = ikSabitleri()?.REC_CLS[oneri];
  const ton: RozetTonu = c === 'ok' ? 'tamam' : c === 'warn' ? 'uyari' : c === 'bad' ? 'hata' : 'bilgi';
  return <Rozet ton={ton}>{oneri}</Rozet>;
}
export function AsamaRozeti({ asama }: { asama: string | undefined }) {
  const a = asama || 'Başvuru';
  const ton: RozetTonu = a === 'İşe alındı' ? 'tamam' : a === 'Reddedildi' ? 'hata' : a === 'Teklif' ? 'uyari' : 'bilgi';
  return <Rozet ton={ton}>{a}</Rozet>;
}

export interface FormBaglami { depo: IkDeposu; motor: IkMotoru | null }

export const adayBul = (depo: IkDeposu, id: string | null | undefined): Aday | null => {
  const k = id ? depo.al(id) : undefined;
  return k && k.kind === 'cand' ? (k as Aday) : null;
};
export const pozisyonBul = (depo: IkDeposu, id: string | null | undefined): Pozisyon | null => {
  const k = id ? depo.al(id) : undefined;
  return k && k.kind === 'job' ? (k as Pozisyon) : null;
};
