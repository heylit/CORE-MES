import { Belge, BelgeBasi, Imza } from '../Belge.tsx';
import { trd } from '../bicim.ts';
import type { Lot } from '../tipler.ts';
import type { KmVerisi } from '../veri.ts';
import { aqlMetni, bulunanlar, SINIFLAR, tedarikciAdi, type LotDegeri } from './hesap.ts';

// Lot kabul kaydı (KF-12); yazdırılan belge bugünkü düzende kalır (203 a).
export function LotBelgesi({ veri, l }: { veri: KmVerisi; l: LotDegeri }) {
  const b = bulunanlar(l);
  return (
    <Belge>
      <BelgeBasi veri={veri} kod="KF-12" ad="Numune alma planı ve lot kabul kaydı" />
      <table>
        <tbody>
          <tr><th>Kayıt no</th><td>{l.no}</td><th>Tarih</th><td>{trd(l.tarih)}</td></tr>
          <tr><th>Parça no / adı</th><td>{`${l.parcaNo ?? ''} ${l.parcaAdi ?? ''}`}</td><th>Lot / parti</th><td>{l.lotNo}</td></tr>
          <tr><th>Tedarikçi</th><td>{tedarikciAdi(veri.sup, l.tedarikci)}</td><th>Sipariş / iş emri</th><td>{l.siparis || l.emir}</td></tr>
          <tr><th>Parti büyüklüğü</th><td>{l.N}</td><th>Seviye / sıkılık</th><td>{`${l.seviye ?? ''} / ${l.siddet ?? ''}${l.yenidenSunum ? ' (yeniden sunum)' : ''}`}</td></tr>
        </tbody>
      </table>
      <table>
        <thead><tr><th>Sınıf</th><th>AQL</th><th>Kod</th><th>n</th><th>Ac</th><th>Re</th><th>Bulunan</th><th>Sonuç</th></tr></thead>
        <tbody>
          {SINIFLAR.map((c) => {
            const p: Partial<NonNullable<Lot['plan']>[string]> = l.plan?.[c] ?? {};
            const f = b[c];
            return (
              <tr key={c}>
                <td>{c}</td><td>{aqlMetni(p.aql ?? '')}</td><td>{p.kod}</td><td>{p.n}</td><td>{p.ac}</td><td>{p.re}</td><td>{f}</td>
                <td>{f != null && p.ac != null ? (f <= p.ac ? 'Kabul' : 'Ret') : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p><b>Lot kararı:</b> {l.karar}{l.not ? ` | ${l.not}` : ''}</p>
      <p className="small">Plan kaynağı: ISO 2859-1 / ANSI-ASQ Z1.4 tek örnekleme.</p>
      <Imza hazirlayan={l.muayeneci} />
    </Belge>
  );
}
