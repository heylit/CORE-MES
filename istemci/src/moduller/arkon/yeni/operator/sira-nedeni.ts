import { kuyrukSirasi, planReferanslari, type PlanliPaket } from '../../../../../../arkon/web/src/data/tmi-plan.ts';

// Sıradaki işlerin neden bu sırada olduğu; yalnız kayıttan okunur (Hazırlık'ın kuyruğu ve canlı plan). Sıralamaya girmeyen bir neden (aynı ayar,
// malzemesi hazır, termin) yazılmaz; bilinmiyorsa cümle yoktur.
export interface SiraNedeni { uzun: string; kisa: string }
interface KuyrukIsi { state: string; pkg?: PlanliPaket | null; empty?: boolean }

const GUN = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short' });
const SAAT = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
// Geçmiş saat "başlayacak" gibi okunmasın; başka günün saati günüyle yazılır ve dar sütunda tek satıra sığacak kadar kısadır.
function baslama(baslangic: string, simdi: number): string | null {
  const t = Date.parse(baslangic);
  if (Number.isNaN(t)) return null;
  if (t < simdi) return 'başlaması gecikti';
  return GUN.format(t) === GUN.format(simdi) ? `başlangıç ${SAAT.format(t)}` : `${GUN.format(t)} ${SAAT.format(t)} başlar`;
}

export function siraNedenleri<T extends KuyrukIsi>(isler: readonly T[], simdi: number): Map<T, SiraNedeni> {
  const acik = isler.filter((x) => !x.empty && x.state !== 'done' && x.pkg);
  const refler = planReferanslari(acik.map((x) => x.pkg!));
  const sonuc = new Map<T, SiraNedeni>();
  for (const x of acik) {
    const r = refler.get(x.pkg!);
    if (r === undefined) continue;
    const n = String(x.pkg!.tmi?.plan?.sira ?? '');
    const saat = x.state === 'queued' && r.saat !== null ? baslama(r.saat.baslangic, simdi) : null;
    switch (r.tur) {
      case 'ayni': sonuc.set(x, { uzun: [`Planda ${n}.`, saat].filter(Boolean).join(' · '), kisa: `Planda ${n}.` }); break;
      case 'yeni': sonuc.set(x, { uzun: `Plana yeni girdi (planda ${n}.)`, kisa: `Plana yeni girdi (${n}.)` }); break;
      case 'disi': {
        const metin = x.pkg!.tmi?.plan?.canli === true ? 'Sıra plandan gelmiyor' : 'Planda yok';
        sonuc.set(x, { uzun: kuyrukSirasi(x.pkg) === null ? metin : `${metin}; Hazırlık sıraladı`, kisa: metin });
        break;
      }
      case 'farkli': {
        const yon = r.metin.endsWith('öne alındı') ? 'öne' : 'geri';
        // Hazırlık'ın kuyruk kaydı yoksa sıranın kimden geldiği bilinmez, kişi yazılmaz.
        sonuc.set(x, { uzun: kuyrukSirasi(x.pkg) === null ? `Planda ${n}. · ${yon} alındı` : `Hazırlık ${yon} aldı (planda ${n}.)`, kisa: `Planda ${n}. · ${yon} alındı` });
        break;
      }
    }
  }
  return sonuc;
}
