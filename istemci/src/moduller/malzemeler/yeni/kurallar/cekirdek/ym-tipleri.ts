// Yarı mamulün parça tipleri, onları çıkaran operasyonların sırasıyla: tip, stok kodundaki üç harfi ve o tipi veren operasyon kodları.
// Doğrultma, maskeleme, markalama, kalite kontrol ve paketleme parçayı yeni bir tipe çevirmez; öneri vermez. Kayıtlı kartlar tipi
// metniyle tutar: var olan metin ve kod değişmez (5784).
type Tip = readonly [ad: string, kod: string, operasyonlar?: string];
export const YM_TIP_GRUPLARI: readonly { ad: string; one?: boolean; tipler: readonly Tip[] }[] = [
  { ad: 'Kesim', tipler: [['Kesilmiş çubuk / kütük', 'CUB', 'TST'], ['Kesilmiş sac / blank', 'KES', 'LZR PLZ GYT SJT OKS ZMB']] },
  { ad: 'Şekillendirme', tipler: [['Bükülmüş sac parça', 'BUK', 'ABK SLB'], ['Bükülmüş boru / profil', 'BBR', 'BRB'], ['Preslenmiş parça', 'PRE', 'PRS']] },
  { ad: 'Talaşlı imalat', one: true, tipler: [
    ['Talaşlı işlenmiş parça', 'TAL'], ['Kaba tornalanmış parça', 'KTN'], ['Tornalanmış parça', 'TRN', 'TRN KTR'], ['Kaba frezelenmiş parça', 'KFZ'],
    ['Frezelenmiş parça', 'FRZ', 'FRZ KFR IMM'], ['Torna ve frezesi bitmiş parça', 'TFR'], ['Delinmiş / diş açılmış parça', 'DLK', 'DLM KLV'],
    ['Taşlanmış parça', 'TSL', 'TSL'], ['Erozyonla işlenmiş parça', 'ERZ', 'TEL DLE'], ['Honlanmış / leplenmiş parça', 'HON', 'HON']] },
  { ad: 'Kaynak', tipler: [['Kaynaklı konstrüksiyon', 'KYK', 'MAG TIG ELK PNT RBK KTS']] },
  { ad: 'Isıl işlem', tipler: [
    ['Isıl işlem görmüş parça', 'ISL', 'ISI'], ['Gerilimi giderilmiş parça', 'GGD', 'GGD'], ['Islah edilmiş parça', 'ISH', 'ISL'], ['Sementasyonlu parça', 'SMT', 'SMT'],
    ['İndüksiyonla sertleştirilmiş parça', 'IND', 'IND'], ['Nitrasyonlu parça', 'NIT', 'NIT']] },
  { ad: 'Yüzey', tipler: [
    ['Çapağı alınmış parça', 'CPK', 'CPK VBR'], ['Kumlanmış parça', 'KUM', 'KUM'], ['Yıkanmış / pasive edilmiş parça', 'PSV', 'YAG ASD PSV'], ['Parlatılmış parça', 'PLS', 'FIR PLS'],
    ['Yüzey işlemli / kaplanmış parça', 'KPL', 'GLV ZNK ZNN NKL KNK KRM FSF PVD TSP KPL'], ['Eloksallı parça', 'ELX', 'ELX SRT'], ['Boyalı parça', 'BOY', 'AST YBY TBY KTF EPX SKB FRN']] },
  { ad: 'Montaj', tipler: [['Montaj grubu', 'MON', 'MNT PRC CVT YPS PGM KBL']] },
  { ad: 'Dışarıdan / diğer', tipler: [
    ['Fasonda işlenmiş parça', 'FSN', 'FSN'], ['İşlenmiş döküm', 'DKM'], ['İşlenmiş dövme', 'DVM'], ['Plastik enjeksiyon parça', 'PLE'], ['Kompozit parça', 'KMP'], ['Diğer', 'GEN']] },
];
const TIPLER = YM_TIP_GRUPLARI.flatMap((g) => g.tipler);
export const YM_TIP: string[] = TIPLER.map(([ad]) => ad);
export const YM_GRUP: Record<string, string> = Object.fromEntries(TIPLER.map(([ad, kod]) => [ad, kod]));
export const operasyonunTipi = (kod: string): string | null => TIPLER.find(([, , ops]) => ops?.split(' ').includes(kod.trim().toUpperCase()))?.[0] ?? null;
