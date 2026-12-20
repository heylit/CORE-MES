import type { TalimatAdimiGirdisi } from '#paylasilan/sozlesme/rota.ts';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { MedyaSeridi, type MedyaOgesi } from './TalimatMedyaSeridi.tsx';
import './operator-onizlemesi.css';

// 4633: "Operatör ne görecek". Terminalin talimat listesi (arkon) üst katta olduğu için buradan çağrılamaz (ADR 0006);
// aynı gruplama ve madde düzeni burada salt okunur çizilir, medya şeridi ortaktır. Terminalde gruplar ya da etiketler
// değişirse bu görünüm de değişir.
const GRUPLAR = [
  { id: 'once', ad: 'Başlamadan önce', alt: 'Kurulum ve ilk kontrol' },
  { id: 'sira', ad: 'Üretim sırasında', alt: 'İş sürerken' },
  { id: 'son', ad: 'Bitince', alt: 'İş bittikten sonra' },
] as const;
const grubu = (a: Pick<TalimatAdimiGirdisi, 'asama'>) => (a.asama === 'on_hazirlik' || a.asama === 'hazirlik' ? 'once' : a.asama === 'bitis' ? 'son' : 'sira');
const TUR: Readonly<Record<'olcum' | 'foto' | 'secim', { ad: string; simge: SimgeAdi }>> = {
  olcum: { ad: 'Ölçüm', simge: 'ruler' }, foto: { ad: 'Fotoğraf', simge: 'camera' }, secim: { ad: 'Seçim', simge: 'list' },
};
const sayi = (n: number) => n.toLocaleString('tr-TR', { maximumFractionDigits: 4 });
const sinirMetni = (alt: number | null, ust: number | null, birim: string): string | null => {
  const b = birim ? ` ${birim}` : '';
  if (alt !== null && ust !== null) return `${sayi(alt)}–${sayi(ust)}${b}`;
  if (alt !== null) return `en az ${sayi(alt)}${b}`;
  if (ust !== null) return `en çok ${sayi(ust)}${b}`;
  return null;
};
const kontrolMetni = (k: TalimatAdimiGirdisi['kontrol']): { tur: keyof typeof TUR; metin: string } | null => {
  if (k.tur === 'olcum') return { tur: 'olcum', metin: [TUR.olcum.ad, k.ad, sinirMetni(k.alt, k.ust, k.birim)].filter(Boolean).join(' · ') };
  if (k.tur === 'foto' || k.tur === 'secim') return { tur: k.tur, metin: TUR[k.tur].ad };
  return null;
};

export type OnizlemeAdimi = Pick<TalimatAdimiGirdisi, 'baslik' | 'metin' | 'kontrol' | 'zorunlu' | 'asama'> & { medya: readonly MedyaOgesi[] };

export function OperatorOnizlemesi({ adimlar, adres }: { adimlar: readonly OnizlemeAdimi[]; adres: (ozet: string) => string }) {
  return (
    <div className="tc-sh-oo">
      <p className="tc-sh-oo-not">Terminaldeki talimat listesi böyle görünür; kaydedilmemiş değişiklikler de dahil. Maddeler burada işaretlenmez.</p>
      {GRUPLAR.map((g) => {
        const l = adimlar.map((a, i) => ({ a, no: i + 1 })).filter(({ a }) => grubu(a) === g.id);
        if (l.length === 0) return null;
        const zorunlu = l.filter(({ a }) => a.zorunlu).length;
        return (
          <section key={g.id} className="tc-sh-oo-grup" aria-label={g.ad}>
            <h3><Simge ad="down" boyut="k" /><b>{g.ad}</b><small>{g.alt}</small>{zorunlu > 0 ? <em>{zorunlu} zorunlu</em> : null}<span>{`0/${String(l.length)}`}</span></h3>
            <ol>
              {l.map(({ a, no }) => {
                const ad = a.baslik.trim() || `Adım ${String(no)}`;
                const k = kontrolMetni(a.kontrol);
                return (
                  <li key={no} className="tc-sh-oo-madde">
                    <span className="tc-sh-oo-kutu" aria-hidden="true" />
                    <span className="tc-sh-oo-metin">
                      <span className="tc-sh-oo-ad">{ad}</span>
                      {a.metin ? <small>{a.metin}</small> : null}
                      <MedyaSeridi ad={ad} medya={a.medya} adres={adres} />
                      {a.zorunlu || k ? (
                        <span className="tc-sh-oo-etiketler">
                          {a.zorunlu ? <em data-zorunlu="">Zorunlu</em> : null}
                          {k ? <em><Simge ad={TUR[k.tur].simge} boyut="k" />{k.metin}</em> : null}
                        </span>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
