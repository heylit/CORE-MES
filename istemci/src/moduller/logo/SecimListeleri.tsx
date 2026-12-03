import { useQuery } from '@tanstack/react-query';
import type { LogoSecimListeleriCevabi } from '#paylasilan/sozlesme/logo-ek.ts';
import { Kart, Rozet } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { tarihMetni, tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';

// 4172-2: Logo'dan aynalanan seçim listeleri ve günün kurları (yalnız okunur). Kurun dört değeri Logo'daki sırayla (RATES1..4) gösterilir:
// hangisinin alış, satış ya da efektif olduğu ölçülene kadar ad verilmez; ilk okumada Logo'nun günlük kur ekranıyla karşılaştırılır.
// Hiç okuma yoksa (anahtar kapalı ya da henüz okunmadı) bölüm çizilmez.
const LISTE_ADI: Readonly<Record<LogoSecimListeleriCevabi['okumalar'][number]['liste'], string>> = {
  'odeme-plani': 'Ödeme planı', 'masraf-merkezi': 'Masraf merkezi', doviz: 'Döviz', kur: 'Günlük kur', proje: 'Proje',
};
const SIRA = ['odeme-plani', 'masraf-merkezi', 'proje', 'doviz', 'kur'] as const;
const kur = (m: string | null): string => (m === null ? '—' : Number(m).toLocaleString('tr-TR', { maximumFractionDigits: 6 }));

export function SecimListeleri() {
  const q = useQuery({ queryKey: ['logo', 'secim-listeleri'], queryFn: () => api.get<LogoSecimListeleriCevabi>('/logo/secim-listeleri'), refetchInterval: 300_000 });
  const d = q.data;
  if (!d || d.okumalar.length === 0) return null;
  const okuma = new Map(d.okumalar.map((o) => [o.liste, o]));
  return (
    <Kart baslik="Seçim listeleri ve kurlar" simge="list" baslikEki={<Rozet ton="pasif" gorunum="cizgi">Logo'dan, yalnız okunur</Rozet>}>
      <ul className="tc-logo-sl-sayilar">
        {SIRA.map((l) => {
          const o = okuma.get(l);
          return (
            <li key={l}>
              <span>{LISTE_ADI[l]}</span>
              <b>{o ? o.sayi : '—'}</b>
              <small>{o ? tarihSaatMetni(o.sonOkuma) : 'okunmadı'}</small>
            </li>
          );
        })}
      </ul>
      {d.kurlar.length > 0 && (
        <div className="tc-logo-sl-kap">
          <table className="tc-logo-sl-kur">
            <thead><tr><th>Döviz</th><th>Tarih</th><th>Kur 1</th><th>Kur 2</th><th>Kur 3</th><th>Kur 4</th></tr></thead>
            <tbody>
              {d.kurlar.map((k) => (
                <tr key={k.dovizTuru}>
                  <td data-l="Döviz">{k.kod ?? `Tür ${String(k.dovizTuru)}`}</td>
                  <td data-l="Tarih">{tarihMetni(k.tarih)}</td>
                  {k.kurlar.map((v, i) => <td key={i} data-l={`Kur ${String(i + 1)}`}>{kur(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="tc-logo-tek-not">Kur 1-4, Logo'daki sırasıyla gösterilir; hangisinin alış, satış ya da efektif kur olduğu Logo'nun günlük kur ekranıyla karşılaştırılarak belirlenecek.</p>
    </Kart>
  );
}
