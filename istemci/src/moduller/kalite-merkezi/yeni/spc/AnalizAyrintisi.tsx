import { SayfaBasligi } from '../../../../ortak/arayuz/index.ts';
import { Belge, BelgeBasi, Imza } from '../Belge.tsx';
import { iki, rozetTonu, sayiMetni, trd, YOK } from '../bicim.ts';
import { bugun } from '../kurallar.ts';
import { useOnizleme } from '../Onizleme.tsx';
import type { KmVerisi } from '../veri.ts';
import { CizgiGrafigi, CubukGrafigi } from './Grafik.tsx';
import { dagilim, sinirDisiMi, type Analiz } from './hesap.ts';

const sinirMetni = (v: number | null): string => (v === null ? YOK : sayiMetni(v));
const donem = (a: Analiz): string => { const ilk = a.noktalar[0]?.t, son = a.noktalar.at(-1)?.t; return ilk && son ? `${trd(ilk)} – ${trd(son)}` : ''; };
const sinirDisi = (a: Analiz): number => a.noktalar.filter((p) => sinirDisiMi(p.v, a.lo, a.hi)).length;

function SpcBelgesi({ veri, a }: { veri: KmVerisi; a: Analiz }) {
  return (
    <Belge>
      <BelgeBasi veri={veri} kod="KF-SPC" ad="Süreç yeterlilik özeti" />
      <table>
        <tbody>
          <tr><th>Parça no / adı</th><td>{`${a.pn} ${a.pa}`}</td><th>Karakteristik</th><td>{a.ad}</td></tr>
          <tr><th>Nominal / tolerans</th><td>{`${a.nominal} (LSL ${sinirMetni(a.lo)}, USL ${sinirMetni(a.hi)})`}</td><th>Ölçüm sayısı</th><td>{a.st.n}</td></tr>
          <tr><th>Dönem</th><td>{donem(a)}</td><th>Hazırlanma</th><td>{trd(bugun())}</td></tr>
        </tbody>
      </table>
      <table>
        <thead><tr><th>Ortalama</th><th>σ kısa</th><th>σ toplam</th><th>Cp</th><th>Cpk</th><th>Pp</th><th>Ppk</th><th>Tolerans dışı</th><th>Kontrol altında</th></tr></thead>
        <tbody>
          <tr>
            <td>{sayiMetni(a.st.ort)}</td><td>{sayiMetni(a.st.sw)}</td><td>{sayiMetni(a.st.ss)}</td><td>{iki(a.cp)}</td><td><b>{iki(a.cpk)}</b></td>
            <td>{iki(a.pp)}</td><td>{iki(a.ppk)}</td><td>{sinirDisi(a)}</td><td>{a.st.kontrolde ? 'Evet' : 'Hayır'}</td>
          </tr>
        </tbody>
      </table>
      <h3>{`Sonuç: ${a.sonuc.metin}`}</h3>
      <ul>{a.notlar.map((t) => <li key={t}>{t}</li>)}</ul>
      <h3>Ölçümler</h3>
      <p className="small">{a.noktalar.map((p) => sayiMetni(p.v)).join('; ')}</p>
      <Imza />
    </Belge>
  );
}

// Seçilen karakteristiğin grafikleri, özeti ve raporu; değer yazılmaz.
export function AnalizAyrintisi({ veri, a, kaynak }: { veri: KmVerisi; a: Analiz; kaynak: string }) {
  const onizle = useOnizleme();
  const { st } = a;
  const x = a.noktalar.map((p) => p.v);
  const etiket = x.map((_, i) => String(i + 1));
  const kotu = new Set([...st.r1, ...st.r2]);
  const sabit = (v: number | null | undefined) => x.map(() => v ?? null);
  const kutular = dagilim(a);
  const disi = sinirDisi(a);
  const ozet: [string, string, string?][] = [
    [sayiMetni(st.ort), 'Ortalama'],
    [sayiMetni(st.sw), 'σ (kısa dönem)'],
    [iki(a.cp), 'Cp'],
    [iki(a.cpk), 'Cpk'],
    [iki(a.ppk), 'Ppk (uzun dönem)', rozetTonu(a.sonuc.ton)],
    [String(disi), 'Tolerans dışı', disi > 0 ? 'hata' : undefined],
    [st.n < 2 ? YOK : st.kontrolde ? 'Evet' : 'Hayır', 'Kontrol altında'],
  ];
  return (
    <section className="tc-km2-panel" aria-label={`${a.pn}: ${a.ad}`}>
      <SayfaBasligi
        baslik={`${a.pn}: ${a.ad}`} simge="chart"
        alt={[`LSL ${sinirMetni(a.lo)}, USL ${sinirMetni(a.hi)}`, `${String(st.n)} ölçüm`, donem(a), kaynak].filter(Boolean).join(' | ')}
        eylemler={[{ anahtar: 'rapor', baslik: 'Rapor', simge: 'printer', sec: () => { onizle(`SPC ${a.pn} ${a.ad}`, `SPC_${a.pn}`, <SpcBelgesi veri={veri} a={a} />); } }]}
      />
      <dl className="tc-km2-ozet">
        {ozet.map(([d, t, ton]) => <div key={t} data-ton={ton}><dd>{d}</dd><dt>{t}</dt></div>)}
      </dl>
      <div className="tc-km2-iki-sutun">
        <div>
          <h3 className="tc-km2-bolum">Bireysel değerler (I) grafiği</h3>
          <CizgiGrafigi
            etiket="Bireysel değerler grafiği" xEtiketleri={etiket} yBicim={sayiMetni} boy="uzun"
            ipucu={(i) => [`#${String(i + 1)}`, a.noktalar[i]?.t ? trd(a.noktalar[i].t) : null, a.noktalar[i]?.kaynak].filter(Boolean).join(' ')}
            seriler={[
              { ad: 'Ölçüm', degerler: x, renk: 'grafik', nokta: true, noktaRengi: (i) => (sinirDisiMi(x[i]!, a.lo, a.hi) || kotu.has(i) ? 'hata' : 'grafik') },
              { ad: 'Ortalama', degerler: sabit(st.ort), renk: 'tamam' },
              { ad: 'Kontrol sınırları (UCL / LCL)', degerler: sabit(st.ucl), renk: 'uyari', kesik: true },
              { ad: '_lcl', degerler: sabit(st.lcl), renk: 'uyari', kesik: true, gostergedeYok: true },
              ...(a.hi === null ? [] : [{ ad: a.lo === null ? 'Üst tolerans (USL)' : 'Tolerans (LSL / USL)', degerler: sabit(a.hi), renk: 'hata' as const }]),
              ...(a.lo === null ? [] : [{ ad: a.hi === null ? 'Alt tolerans (LSL)' : '_lsl', degerler: sabit(a.lo), renk: 'hata' as const, gostergedeYok: a.hi !== null }]),
            ]}
          />
        </div>
        <div>
          <h3 className="tc-km2-bolum">Dağılım ve tolerans</h3>
          <CubukGrafigi
            etiket="Dağılım ve tolerans" boy="uzun"
            xBaslik={`LSL ${sinirMetni(a.lo)}   nominal ${a.nominal}   USL ${sinirMetni(a.hi)}`}
            kategoriler={kutular.map((b) => sayiMetni((b.a + b.b) / 2))}
            seriler={[{ ad: 'Adet', degerler: kutular.map((b) => b.adet), renk: (i) => (kutular[i]?.disarida ? 'hata' : 'tamam') }]}
          />
        </div>
      </div>
      <h3 className="tc-km2-bolum">Hareketli aralık (MR) grafiği</h3>
      <CizgiGrafigi
        etiket="Hareketli aralık grafiği" xEtiketleri={etiket.slice(1)} yBicim={sayiMetni} boy="kisa" yMin={0} gostergeli={false}
        yMax={Math.max(st.mrUcl ?? 0, ...(st.mr ?? [0])) * 1.08 || 1}
        seriler={[
          { ad: 'MR', degerler: st.mr ?? [], renk: 'grafik', nokta: true },
          { ad: 'MR̄', degerler: (st.mr ?? []).map(() => st.mrOrt ?? null), renk: 'tamam' },
          { ad: 'UCL', degerler: (st.mr ?? []).map(() => st.mrUcl ?? null), renk: 'uyari', kesik: true },
        ]}
      />
      {a.notlar.length > 0 && (
        <>
          <h3 className="tc-km2-bolum">Değerlendirme</h3>
          <ul className="tc-km2-oneriler">{a.notlar.map((t) => <li key={t}>{t}</li>)}</ul>
        </>
      )}
      <p className="tc-km2-kucuk">
        Kontrol sınırları hareketli aralıktan (σ = MR̄ / 1,128) hesaplanır. Kural 1: 3σ dışındaki nokta; kural 2: ortalamanın aynı tarafında 8 ardışık nokta.
        Cp/Cpk kısa dönem, Pp/Ppk toplam standart sapmayla hesaplanır.
      </p>
    </section>
  );
}
