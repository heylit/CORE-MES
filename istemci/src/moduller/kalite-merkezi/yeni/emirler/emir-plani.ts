import type { KmEmirAdimi, KmEmirKalitesi, KmEmirPlani, KmEmirPlaniGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KmNumuneKurali, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { toleransMetni } from '../../studyo/kontrol-plani.ts';
import { ilkParcaAcik, ilkParcaKarari, kurallarAyni, planEksigi, VARSAYILAN_AQL, yeniKimlik, type SecilenOlcu } from '../../studyo/numune-plani.ts';
import { sayiMetni } from '../bicim.ts';

// Emrin numune planı düzenleyicisinin saf kuralları.
type Hedef = KmEmirPlaniGovdesi['hedef'];
type Kurallar = readonly KmNumuneKurali[];

// Düzenleyici geçerli planla açılır: emrinki, yoksa parçanınki. Kalite adımında lot kuralı yazılmamışsa o an uygulanan kural gelir.
export function baslangicKurallari(adim: Pick<KmEmirAdimi, 'tur' | 'plan'>, plan: Pick<KmEmirPlani, 'emir' | 'parca'>): KmNumuneKurali[] {
  const kurallar = plan.emir?.kurallar ?? plan.parca?.kurallar ?? [];
  if (adim.tur !== 'kalite' || kurallar.some((k) => k.ne === 'aql')) return kurallar;
  return [...kurallar, { kimlik: yeniKimlik(), ne: 'aql', kim: ['kalite'], balonlar: 'hepsi', aql: adim.plan?.aql ?? VARSAYILAN_AQL }];
}
export const planDegisti = (hedef: Hedef, taslak: Kurallar, baslangic: Kurallar, plan: Pick<KmEmirPlani, 'emir' | 'parca'>): boolean =>
  !kurallarAyni(taslak, hedef === 'emir' ? plan.emir?.kurallar ?? baslangic : plan.parca?.kurallar ?? []);

// Emre özel plan bütün planın yerine geçer: kapılı ilk parça kuralı yoksa rotadaki seçim de geçmez. Zaten öyle olan planda yeniden sorulmaz.
export function ilkParcaKalkar(hedef: Hedef, tur: KmEmirAdimi['tur'], taslak: Kurallar, plan: Pick<KmEmirPlani, 'emir'>): boolean {
  if (tur !== 'uretim') return false;
  if (hedef === 'parca') return ilkParcaKarari(taslak) === false;
  const eski = plan.emir?.kurallar ?? null;
  return !ilkParcaAcik(taslak) && (eski === null || ilkParcaAcik(eski));
}

const aktifBalonlar = (veri: Pick<KmStudyoParcaCevabi, 'resimler'>) => veri.resimler.filter((r) => r.aktif).flatMap((r) => r.balonlar);
// Tek tek seçilebilen ölçüler: operasyonunkiler ve kuralda zaten adı geçenler. Kural ölçüyü numarasıyla anar; iki resimdeki aynı numara tek satırdır.
export function secilebilirOlculer(veri: Pick<KmStudyoParcaCevabi, 'resimler'>, operasyonun: readonly number[], kurallar: Kurallar): SecilenOlcu[] {
  const anilan = new Set(kurallar.flatMap((k) => (Array.isArray(k.balonlar) ? k.balonlar : [])));
  const olculer = new Map<number, SecilenOlcu>();
  for (const b of aktifBalonlar(veri).filter((x) => operasyonun.includes(x.id) || anilan.has(x.no))) {
    const metin = [b.nominal, toleransMetni(b).replaceAll('.', ',')].filter(Boolean).join(' · '), eski = olculer.get(b.no);
    olculer.set(b.no, { no: b.no, metin: eski === undefined ? metin : `${eski.metin} / ${metin}`, kritik: b.kritik || eski?.kritik === true });
  }
  return [...olculer.values()].sort((a, b) => a.no - b.no);
}
// Yeni resim revizyonunda karşılığı kalmamış ölçü numaraları.
export function resimdeOlmayan(veri: Pick<KmStudyoParcaCevabi, 'resimler'>, kurallar: Kurallar): number[] {
  const var_ = new Set(aktifBalonlar(veri).map((b) => b.no));
  return [...new Set(kurallar.flatMap((k) => (Array.isArray(k.balonlar) ? k.balonlar : [])))].filter((no) => !var_.has(no)).sort((a, b) => a - b);
}
export function kaydetEngeli(veri: Pick<KmStudyoParcaCevabi, 'resimler'>, taslak: Kurallar): string | null {
  const yok = resimdeOlmayan(veri, taslak);
  return planEksigi(taslak) ?? (yok.length > 0 ? `Ölçü ${yok.join(', ')} resimde yok; işaretini kaldırın.` : null);
}

export function hedefYazisi(hedef: Hedef, { emir, parcaYeri, etkilenen }: KmEmirPlani, adim: Pick<KmEmirAdimi, 'opNo' | 'terminalde'>): string {
  if (hedef === 'emir') {
    const sinir = parcaYeri === null ? ' Operasyon parçanın yürürlükteki rotasında olmadığı için parçaya yazılamaz.' : '';
    return `Parçanın planı ve öteki emirler değişmez.${adim.terminalde ? ' Terminaldeki iş yeni planı hemen alır.' : ''}${sinir}`;
  }
  return [
    etkilenen > 0 ? `Bu parçanın ${sayiMetni(etkilenen)} açık emri daha yeni plana geçer, ölçümü başlamış olanlar da.` : 'Başka açık emir etkilenmez.',
    'Terminale gönderilmiş işte ölçme sıklığı Hazırlık\'ta "Güncelle" denince değişir.',
    'Sonraki emirler bu planla açılır; kendi planı olan emirler değişmez.',
    ...(emir?.kurallar ? ['Bu emrin kendi planı kalkar.'] : []),
    ...(parcaYeri !== null && parcaYeri.opNo !== adim.opNo ? [`Parçanın bugünkü rotasında bu operasyon OP ${String(parcaYeri.opNo)}.`] : []),
  ].join(' ');
}

const EMIR_KILIDI: Readonly<Record<NonNullable<KmEmirKalitesi['kilit']>, string>> = { kapandi: 'Emir kapandı', iptal: 'Emir iptal edildi', partilerde: 'Plan partilerin kendi emrinde değişir' };
const ADIM_KILIDI: Readonly<Record<NonNullable<KmEmirAdimi['planKilidi']>, string>> = {
  ret: 'Reddedilen lot sonuçlanmadan plan değişmez', kararli: 'Lot kararı verildi, plan değişmez', bitti: 'Operasyon bitti, plan değişmez',
};
export const planKilitYazisi = (e: Pick<KmEmirKalitesi, 'kilit'>, a: Pick<KmEmirAdimi, 'planKilidi'>): string | null =>
  (e.kilit !== null ? EMIR_KILIDI[e.kilit] : a.planKilidi !== null ? ADIM_KILIDI[a.planKilidi] : null);
