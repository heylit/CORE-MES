import type { ReactNode } from 'react';
import { Dugme } from '../../../../ortak/arayuz/index.ts';
import type { MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import type { Siralama } from '../../../../ortak/veri/liste-durumu.ts';
import type { BirimSistemi } from '../tipler.ts';
import { GRUPLAMALAR, gruplamaMi, type Gruplama } from './kategori.ts';
import { SuzgecAcilir } from './UstSuzgecler.tsx';

interface Ozellikler {
  gorunumler: ReactNode;
  // Telefonda sütun başlığı yoktur; sıra buradan seçilir.
  siralama: { deger: Siralama | null; sec: (s: Siralama | null) => void } | null;
  gruplama: { deger: Gruplama; sec: (g: Gruplama) => void };
  // Telefonda liste karttır, sütun seçilmez.
  sutunlar: { secenekler: readonly { anahtar: string; baslik: string }[]; gizli: ReadonlySet<string>; degistir: (anahtar: string, gorunsun: boolean) => void; sifirla: () => void } | null;
  birim: { deger: BirimSistemi; sec: (b: BirimSistemi) => void };
  aktarma: readonly MenuOgesi[];
}

const SIRALAR: readonly { ad: string; sira: Siralama | null }[] = [
  { ad: 'Son güncellenen önce', sira: null },
  { ad: 'Ad, A-Z', sira: { alan: 'ad', yon: 'artan' } },
  { ad: 'Ad, Z-A', sira: { alan: 'ad', yon: 'azalan' } },
  { ad: 'Kod, A-Z', sira: { alan: 'malzeme', yon: 'artan' } },
  { ad: 'Kod, Z-A', sira: { alan: 'malzeme', yon: 'azalan' } },
  { ad: 'Onay durumu', sira: { alan: 'onay', yon: 'artan' } },
];
const ayniSira = (a: Siralama | null, z: Siralama | null) => a?.alan === z?.alan && a?.yon === z?.yon;

// 4715: her gün kullanılmayan liste işleri tek düğmede; liste üstünde yalnız arama, tür ve süzgeç kalır.
export function ListeAyarlari({ gorunumler, siralama, gruplama, sutunlar, birim, aktarma }: Ozellikler) {
  return (
    <SuzgecAcilir etiket="Diğer" ad="Liste ayarları" sagda kalici>
      <div className="tc-mk-ayarlar">
        <section>
          <h3>Kayıtlı görünümler</h3>
          {gorunumler}
        </section>
        {siralama && (
          <section>
            <h3>Sıra</h3>
            <select
              className="tc-alan-kutu" aria-label="Sırala" value={SIRALAR.findIndex((s) => ayniSira(s.sira, siralama.deger))}
              onChange={(o) => { siralama.sec(SIRALAR[Number(o.target.value)]?.sira ?? null); }}
            >
              {/* Masaüstünde kaydedilmiş görünüm başka sütuna göre sıralıyor olabilir. */}
              {!SIRALAR.some((s) => ayniSira(s.sira, siralama.deger)) && <option value={-1}>Kayıtlı sıra</option>}
              {SIRALAR.map((s, i) => <option key={s.ad} value={i}>{s.ad}</option>)}
            </select>
          </section>
        )}
        <section>
          <h3>Gruplama ve birim</h3>
          <div className="tc-mk-ayar-satir">
            <select className="tc-alan-kutu" aria-label="Grupla" value={gruplama.deger} onChange={(o) => { if (gruplamaMi(o.target.value)) gruplama.sec(o.target.value); }}>
              {GRUPLAMALAR.map((g) => <option key={g.deger} value={g.deger}>{g.ad}</option>)}
            </select>
            <div className="tc-myeni-araclar" role="group" aria-label="Birim sistemi">
              <button type="button" aria-pressed={birim.deger === 'met'} onClick={() => { birim.sec('met'); }}>mm, kg</button>
              <button type="button" aria-pressed={birim.deger === 'imp'} onClick={() => { birim.sec('imp'); }}>in, lb</button>
            </div>
          </div>
        </section>
        {sutunlar && (
          <section>
            <h3>Sütunlar</h3>
            <fieldset className="tc-mk-sutunlar">
              <legend className="tc-gizli-etiket">Görünen sütunlar</legend>
              {sutunlar.secenekler.map((s) => (
                <label key={s.anahtar} className="tc-isaret tc-mk-sutun">
                  <input type="checkbox" checked={!sutunlar.gizli.has(s.anahtar)} onChange={(o) => { sutunlar.degistir(s.anahtar, o.target.checked); }} />
                  <span>{s.baslik}</span>
                </label>
              ))}
            </fieldset>
            <button type="button" className="tc-mk-bag" onClick={sutunlar.sifirla}>Sütun düzenini sıfırla</button>
          </section>
        )}
        <section>
          <h3>Dışa ve içe aktarma</h3>
          <div className="tc-mk-ayar-satir">
            {aktarma.map((o) => <Dugme key={o.anahtar} simge={o.simge} disabled={o.pasif} title={o.pasif ? o.pasifNedeni : undefined} onClick={o.sec}>{o.baslik}</Dugme>)}
          </div>
        </section>
      </div>
    </SuzgecAcilir>
  );
}
